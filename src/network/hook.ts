// Entry for `sideby network-hook <family> <event>` (spec §3.35, ADR-0053). A Host runs it before every prompt and tool
// call in a session sideby started with Network Guard on, so it imports only Node built-ins and leaf modules: never
// the Runtime, a Family index or core/accounts.ts. Unlike `handoff-hook` it exists to stop the Host: exit 2 with the
// reason on stderr blocks the prompt or the tool call; anything it cannot tell blocks too, after asking again for up to
// about 30 seconds. A prompt the Host made itself (a background task's notification) is not sent again once blocked,
// so Claude Code also runs the `Held` entry in the background: it keeps such a prompt in memory while the exit is not
// allowed, and wakes the session with it (exit 2) once a new check passes.
import { spawn } from 'node:child_process'
import { lstat, readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import {
  blockMessage,
  type CheckMoment,
  configProblemMessage,
  guardCacheDir,
  guardConfigPath,
  inCi,
  judge,
  NETWORK_ENV,
  prefersChinese,
  readNetworkGuard,
  refresh,
  routeLabel,
  type Sleep,
  type TraceFetcher,
  verdict,
} from '../core/egress.ts'
import { ownedFolder, readSmallFile, sha256, writeFileAtomic } from '../core/fs-safe.ts'
import { ANSWER_IN_USERS_LANGUAGE, readStreamText } from '../core/leaf-util.ts'
import { resolvePaths, tildify } from '../core/paths.ts'
import { HELD_CLOSE, HELD_OPEN, hookWakeUp, hostMade } from '../core/prompt-origin.ts'

export const NETWORK_HOOK_COMMAND = 'sideby network-hook'

const MOMENTS: Record<string, CheckMoment> = { UserPromptSubmit: 'prompt', PreToolUse: 'tool' }

type Env = Record<string, string | undefined>

export interface NetworkHookDeps {
  fetcher?: TraceFetcher
  now?: () => Date
  print?: string
  sleep?: Sleep
  background?: (family: string, env: Env) => void
  input?: AsyncIterable<string | Uint8Array> | string
  parentGone?: () => boolean
  inputWaitMs?: number
}

const STDIN_MAX = 1024 * 1024
const STDIN_WAIT_MS = 5000
export const HELD_DELAYS_MS = [15_000, 30_000] as const
export const HELD_EVERY_MS = 60_000
export const HELD_BUDGET_MS = 5 * 3600_000 - 120_000
const DECISION_WAIT_MS = 65_000
const DECISION_POLL_MS = 200
const DECISION_KEPT_MS = 3600_000
const HELD_MAX_CHARS = 8000

type Decision = 'ok' | 'blocked'

function readInput(input: NetworkHookDeps['input'], waitMs = STDIN_WAIT_MS): Promise<string> {
  return readStreamText(input, { maxBytes: STDIN_MAX, onOverflow: 'empty', timeoutMs: waitMs })
}

async function hostMadePrompt(
  input: NetworkHookDeps['input'],
  waitMs?: number,
): Promise<{ id: string; prompt: string } | undefined> {
  try {
    const v = JSON.parse(await readInput(input, waitMs)) as { prompt?: unknown; prompt_id?: unknown } | null
    if (!v || typeof v.prompt !== 'string' || typeof v.prompt_id !== 'string' || !v.prompt_id)
      return undefined
    return hostMade(v.prompt) ? { id: v.prompt_id, prompt: v.prompt } : undefined
  } catch {
    return undefined
  }
}

const decisionName = (id: string) => sha256(id).slice(0, 32)

async function keepDecision(dir: string, id: string, decision: Decision, now: number): Promise<void> {
  try {
    const folder = (await ownedFolder(dir, ['held'], { create: true, private: true }))!
    for (const name of await readdir(folder)) {
      const st = await lstat(join(folder, name)).catch(() => null)
      if (st && now - st.mtimeMs > DECISION_KEPT_MS) await unlink(join(folder, name)).catch(() => {})
    }
    await writeFileAtomic(join(folder, decisionName(id)), decision, 0o600)
  } catch {}
}

async function takeDecision(dir: string, id: string): Promise<Decision | undefined> {
  try {
    const folder = await ownedFolder(dir, ['held'], { create: false })
    if (!folder) return undefined
    const file = join(folder, decisionName(id))
    const text = await readSmallFile(file, 16)
    if (text === undefined) return undefined
    await unlink(file).catch(() => {})
    return text === 'ok' ? 'ok' : 'blocked'
  } catch {
    return undefined
  }
}

function heldMessage(prompt: string): string {
  const from = prompt.indexOf(HELD_OPEN)
  const to = prompt.lastIndexOf(HELD_CLOSE)
  const inner = hookWakeUp(prompt) && from !== -1 && to > from
  const whole = (inner ? prompt.slice(from + HELD_OPEN.length, to) : prompt).trim()
  const text = whole.slice(0, HELD_MAX_CHARS)
  const cut = whole.length > HELD_MAX_CHARS ? `\n(The message was cut at ${HELD_MAX_CHARS} characters.)` : ''
  const why = `sideby's Network Guard held back a message Claude Code made itself (such as a background task's result) while this network's exit was not allowed or could not be told. It can go through now. ${ANSWER_IN_USERS_LANGUAGE} The message as it was:`
  return `${why}\n${HELD_OPEN}\n${text}\n${HELD_CLOSE}${cut}\n`
}

function startRefresh(family: string, env: Env): void {
  try {
    const entry = process.argv[1]
    if (!entry) return
    const child = spawn(process.execPath, [...process.execArgv, entry, 'network-hook', family, 'Refresh'], {
      detached: true,
      stdio: 'ignore',
      env: env as NodeJS.ProcessEnv,
    })
    child.on('error', () => {})
    child.unref()
  } catch {}
}

export async function runNetworkHook(
  argv: readonly string[],
  env: Env,
  err: { write(s: string): unknown },
  deps: NetworkHookDeps = {},
): Promise<number> {
  const [family = '', event = ''] = argv
  const url = env[NETWORK_ENV.url]
  const dir = env[NETWORK_ENV.dir]
  if (!url || !dir) return 0
  if (inCi(env)) return 0
  // The switch and the list as the shared settings file says now (ADR-0099), so turning the check off or allowing a
  // country in the Panel or with `sideby network` reaches sessions already running. ADR-0099 amendment: a file that
  // cannot be read, or has a newer format, blocks as "cannot tell"; a typo in it never opens the check.
  const current = await readNetworkGuard(env)
  const off = current.state === 'off'
  if (off && event !== 'Held') return 0
  const allow = current.state === 'on' ? current.allow : []
  const allowIp = current.state === 'on' ? current.allowIp : []
  const common = {
    url,
    env,
    dir: guardCacheDir(env),
    ...(deps.fetcher ? { fetcher: deps.fetcher } : {}),
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.print ? { print: deps.print } : {}),
  }
  if (event === 'Refresh') {
    await refresh(common)
    return 0
  }
  const clock = () => (deps.now?.() ?? new Date()).getTime()
  if (event === 'Held') {
    const made = await hostMadePrompt(deps.input, deps.inputWaitMs)
    if (!made) return 0
    const sleep = deps.sleep ?? delay
    const asked = clock()
    let decision: Decision | undefined
    while (true) {
      decision = await takeDecision(dir, made.id)
      if (decision || clock() - asked >= DECISION_WAIT_MS) break
      await sleep(DECISION_POLL_MS)
    }
    if (decision !== 'blocked') return 0
    const deliver = () => {
      err.write(heldMessage(made.prompt))
      return 2
    }
    if (off) return deliver()
    const parentGone = deps.parentGone ?? (() => process.ppid === 1)
    for (let i = 0; ; i++) {
      const wait = HELD_DELAYS_MS[i] ?? HELD_EVERY_MS
      if (clock() - asked + wait > HELD_BUDGET_MS) return 0
      await sleep(wait)
      if (parentGone()) return 0
      const now = await readNetworkGuard(env)
      if (now.state === 'off') return deliver()
      // ADR-0099 and its amendment: a newer format or a file that cannot be read cannot tell, so the message stays
      // held and nothing is asked.
      if (now.state !== 'on') continue
      if (judge((await refresh(common)).entry, now.allow, now.allowIp) === 'ok') return deliver()
    }
  }
  const moment = MOMENTS[event]
  if (!moment) return 0
  // ADR-0134: the user reads why a prompt was blocked; the model reads why a tool call was, so that is English.
  const zh = moment !== 'tool' && prefersChinese(env)
  const block = (why: string) =>
    err.write(moment === 'tool' ? `${why} Tell the user in the language they write in.\n` : `${why}\n`)
  const made = event === 'UserPromptSubmit' ? await hostMadePrompt(deps.input, deps.inputWaitMs) : undefined
  const decided = async (d: Decision) => {
    if (made) await keepDecision(dir, made.id, d, clock())
  }
  if (current.state === 'newer' || current.state === 'unreadable') {
    await decided('blocked')
    const file = tildify(guardConfigPath(env), resolvePaths(env).home)
    block(configProblemMessage(current, file, { at: moment, zh }))
    return 2
  }
  try {
    const v = await verdict({
      ...common,
      allow,
      allowIp,
      moment,
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
      background: () => (deps.background ?? startRefresh)(family, env),
    })
    if (v.status === 'ok') {
      await decided('ok')
      return 0
    }
    await decided('blocked')
    block(
      blockMessage(v, allow, {
        ref: env.SIDEBY_LABEL || env.SIDEBY_ACCOUNT,
        at: moment,
        zh,
        proxy: routeLabel(url, env),
        allowIp,
      }),
    )
    return 2
  } catch {
    await decided('blocked')
    block(
      zh
        ? `已拦截：sideby 的网络检查出错，没能确认网络出口。本次检查使用${routeLabel(url, env) === 'direct' ? '直连（direct）' : `代理 \`${routeLabel(url, env)}\``}。重新发送试试；旧会话可能要重开才能继承新的代理环境；一直出错就运行 \`sideby network diagnose\`。`
        : `Blocked: sideby's network check failed and could not tell this network's exit. This check used ${routeLabel(url, env) === 'direct' ? 'a direct connection (direct)' : `proxy \`${routeLabel(url, env)}\``}. Try again; an older session may need restarting to inherit a changed proxy environment; if it keeps failing, run \`sideby network diagnose\`.`,
    )
    return 2
  }
}
