// Auto Handoff for an Orca Claude Chat (spec §3.17 "Orca 的 Claude Chat", ADR-0157). Orca talks to Claude Code over
// pipes and starts the Chat's process again, with the same session id, when a message arrives and none runs. So
// sideby ends the used-up Host between two turns, marks where the Chat goes on, wakes it through Orca's CLI and
// exits; the `sideby run` Orca starts next reads the mark. sideby never reads or writes the Chat's stdin.
import { spawn } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { firstPrompt, signInNote, windowText } from '../handoff/messages.ts'
import type { Runtime } from '../runtime.ts'
import type { Account, Env } from '../types.ts'
import { aliasArgs, familyArgsOf } from './config.ts'
import { isAccountDisabled } from './disabled.ts'
import { loginGone, type PickRecord } from './handoff.ts'
import {
  askAgain,
  briefPath,
  type ChainFile,
  chainDir,
  closeRun,
  dropRequest,
  ensureChainDir,
  FILES,
  HANDOFF_ENV,
  handOverWhenIdle,
  newId,
  type ReadyFile,
  readJsonFile,
  setOutcome,
  stillReady,
  stoppedBy,
  takeAsked,
  type WaitingFile,
  writeJsonFile,
} from './handoff-chain.ts'
import {
  type ChatMark,
  chatSessionArgs,
  type OrcaClaudeChat,
  orcaClaudeChat,
  readChatMark,
  writeChatMark,
} from './handoff-chat-mark.ts'
import {
  decide,
  EXIT_GRACE_MS,
  explain,
  type HandoffIo,
  hookCommand,
  hookEntryWorks,
  limitUntil,
  noteLoginLost,
  PLAN_REFRESH_MS,
  planWriter,
  START_FAILED_MS,
  type StatusNow,
  saveBrief,
  skippedText,
  startFailedBy,
  statusNow,
  WHY,
  watchReady,
  withoutNetwork,
  worksAgain,
} from './handoff-run.ts'
import { beforeDashes, runHost, sidebyBinProblem, spawnHost } from './launch.ts'
import { findOrcaBin, withoutOwnChat } from './orca-chat.ts'
import { openWindows, quotaForModel } from './quota-levels.ts'
import { withClaudeDirs, withClaudeHooks } from './session-hooks.ts'

export interface ChatRunOptions {
  exitGraceMs?: number
  aiTask?: boolean
  ignoreNetwork?: boolean
  unattended?: boolean
  wake?: typeof wakeChat
  settings?: Record<string, unknown>
  statusNow?: StatusNow
}

/** ADR-0157: how long the `result` of the turn that made the run ready may take; it follows its hooks at once. */
const RESULT_MS = 30_000
const FAILED_HOOK_MS = 5000

async function savedIn(rt: Runtime, account: Account, sessionId: string): Promise<boolean> {
  const at = await rt.families.get(account.family)?.sessionWrittenAt?.(account, sessionId)
  return at !== null && at !== undefined
}

/** ADR-0157: Where a Chat that was handed over starts, whatever Account Orca's command names; null for any other start. */
export async function routeOrcaChat(
  rt: Runtime,
  args: readonly string[],
): Promise<{ ref: string; args: string[] } | null> {
  const chat = orcaClaudeChat(rt.env, args)
  const mark = chat && (await readChatMark(rt.paths.stateDir, chat))
  if (!chat || !mark) return null
  const account = await rt.resolve(mark.account).catch(() => null)
  if (!account || isAccountDisabled(account, rt.config.disabled)) return null
  // WHY: an Account that became a paid one since its pick takes over only where the user allows that (ADR-0046).
  if (account.kind === 'api' && !rt.handoffSettings().api) return null
  return {
    ref: account.ref,
    args: chatSessionArgs(args, chat.sessionId, await savedIn(rt, account, chat.sessionId)),
  }
}

/** ADR-0158: Claude Code's answer to `initialize` when it has neither a sign-in nor a key (2.1.358). */
function startsWithoutLogin(l: string): boolean {
  if (!l.includes('"control_response"') || !l.includes('"tokenSource"')) return false
  try {
    const a = JSON.parse(l)?.response?.response?.account
    return a?.tokenSource === 'none' && (a.apiKeySource ?? 'none') === 'none'
  } catch {
    return false
  }
}

export function turnWatcher(onResult: (ok: boolean) => void, onNoLogin?: () => void) {
  const decoder = new StringDecoder('utf8')
  let rest = ''
  let open = false
  let ended: number[] = []
  let quota: { at: number; out: boolean } | undefined
  let failedAt = 0
  let changed: (() => void)[] = []
  const line = (l: string) => {
    if (onNoLogin && startsWithoutLogin(l)) onNoLogin()
    let type = /^\{"type":"(\w+)"/.exec(l)?.[1]
    let ok = true
    let out = false
    if (type === 'result' || (!type && l.includes('"type":"result"'))) {
      try {
        const v = JSON.parse(l) as { type?: string; is_error?: boolean; api_error?: unknown }
        type = v.type
        ok = v.is_error !== true
        out = !ok && String(v.api_error).startsWith('usage_limit_reached')
      } catch {
        return
      }
    }
    if (type === 'result') {
      open = false
      const at = Date.now()
      ended = [...ended.slice(-49), at]
      if (ok || out) quota = { at, out }
      if (!ok) failedAt = at
      onResult(ok)
    } else if (
      (type === 'user' || type === 'assistant' || type === 'stream_event') &&
      // WHY: a background subagent speaks between turns too.
      !/"parent_tool_use_id":"/.test(l)
    )
      open = true
  }
  const since = (iso: string) => ended.filter((at) => at >= Date.parse(iso))
  return {
    read(chunk: Buffer) {
      const lines = (rest + decoder.write(chunk)).split('\n')
      rest = lines.pop()!
      for (const l of lines) line(l)
      const wake = changed
      changed = []
      for (const f of wake) f()
    },
    endedSince: (iso: string) => since(iso).length,
    running: () => open,
    recoveredSince: (iso: string) => quota !== undefined && !quota.out && quota.at >= Date.parse(iso),
    failedAt: () => failedAt,
    outAt: () => (quota?.out ? new Date(quota.at).toISOString() : undefined),
    /**
     * WHY: resolves once the turn that began before `iso` has given its `result` (waited for `resultMs` at most) and
     * no later turn runs, judged after a whole chunk: one chunk can end a turn and begin the next.
     */
    async settled(iso: string, resultMs: number) {
      const until = Date.now() + resultMs
      // WHY: for a failed turn Claude Code prints the `result` just before its hook runs, else after it (2.1.358).
      const given = () => since(iso).length > 0 || failedAt >= Date.parse(iso) - FAILED_HOOK_MS
      while (open || (!given() && Date.now() < until)) {
        if (open && !given() && Date.now() >= until) return
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 1000)
          timer.unref()
          changed.push(() => {
            clearTimeout(timer)
            resolve()
          })
        })
      }
    },
  }
}

/** ADR-0158: what the next Account's session starts from: the Brief it has to read, and a sign-in to tell the user of. */
function handOver(p: ChatMark['pending'], signIn: readonly string[] = []): string {
  if (p) return firstPrompt(p.from, p.brief, p.trigger, { signIn })
  return signIn.length ? `sideby: ${signInNote(signIn)}` : ''
}

/** ADR-0157: Claude Code reads the last `--settings`. */
function settingsArg(args: readonly string[]): string | undefined {
  let value: string | undefined
  for (let i = 0; i < args.length && args[i] !== '--'; i++) {
    if (args[i] === '--settings') value = args[++i] ?? ''
    else if (args[i]!.startsWith('--settings=')) value = args[i]!.slice('--settings='.length)
  }
  return value
}

async function givenSettings(args: readonly string[]): Promise<Record<string, unknown> | null | undefined> {
  const value = settingsArg(args)
  if (value === undefined) return undefined
  try {
    const v = JSON.parse(value.trimStart().startsWith('{') ? value : await readFile(value, 'utf8'))
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

const BAD_SETTINGS = 'its `--settings` cannot be read'

function withoutSettings(args: readonly string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--') return [...out, ...args.slice(i)]
    if (args[i] === '--settings') i++
    else if (!args[i]!.startsWith('--settings=')) out.push(args[i]!)
  }
  return out
}

// WHY: sent once: a reply that fails may still be a message that arrived, and Orca tries a start itself.
const WAKE = `( i=0; while kill -0 "$1" 2>/dev/null && [ $i -lt 150 ]; do sleep 0.2; i=$((i+1)); done
out=$2; shift 2; "$@" >"$out" 2>&1 ) </dev/null >/dev/null 2>&1 &`

/**
 * Sends `text` to the Chat once this process has ended, so that Orca starts it again.
 * WHY: Orca ends everything under the Chat's process with it, found by parent and by `ORCA_PROVIDER_TREE`, so the
 * sender gets another parent and loses that variable; the Chat's own identity goes too, or the Chat would write to itself.
 */
export async function wakeChat(
  env: Env,
  chat: OrcaClaudeChat,
  text: string,
  receipt: string,
): Promise<boolean> {
  const orca = env.ORCA_CLI_COMMAND || (await findOrcaBin(env))
  if (!orca) return false
  const to = `orca_session_id:${chat.orcaSessionId}`
  const args = [String(process.pid), receipt, orca, 'agent', 'send', to, text, '--json']
  return new Promise((resolve) => {
    const sh = spawn('/bin/sh', ['-c', WAKE, 'sideby-wake', ...args], {
      detached: true,
      stdio: 'ignore',
      env: withoutOwnChat(env),
    })
    sh.once('error', () => resolve(false))
    sh.once('exit', (code) => resolve(code === 0))
  })
}

export async function runChatWithHandoff(
  rt: Runtime,
  ref: string,
  given: readonly string[],
  io: HandoffIo,
  opts: ChatRunOptions = {},
): Promise<number | null> {
  // WHY: the next Account keeps the short command's own arguments, and its model decides which Quota counts.
  const userArgs = [...aliasArgs(rt.config.aliases?.[ref]), ...given]
  const chat = orcaClaudeChat(rt.env, userArgs)
  if (!chat) return null
  const account = await rt.resolve(ref)
  const h = rt.families.get(account.family)?.handoff
  if (account.family !== 'claude' || !h?.hookArgs) return null
  const launchOpts = {
    ...(opts.aiTask ? { aiTask: true } : {}),
    ...(opts.ignoreNetwork ? { ignoreNetwork: true } : {}),
    ...(opts.unattended ? { unattended: true } : {}),
  }
  const read = await readChatMark(rt.paths.stateDir, chat)
  const mark = read?.account === account.ref ? read : null
  const chain = mark?.chain ?? newId()
  const dir = chainDir(rt.paths.stateDir, chain)
  /** ADR-0174: the Chat stays with this Account, and its next message starts it again. */
  const startFailed = (reason: 'ended-early' | 'cannot-start', detail: string) =>
    setOutcome(dir, mark?.pending?.ask, { state: 'failed', to: account.ref, reason, detail, next: 'message' })
  /** WHY: null lets the caller start it as usual, which says nothing to a user who waits for this Account to take over. */
  const plain = async (): Promise<number | null> => {
    const ask = mark?.pending?.ask
    if (!ask) return null
    let late: NodeJS.Timeout | undefined
    try {
      const launch = await rt.prepareLaunch(account.ref, userArgs, 'run', launchOpts)
      const at = Date.now()
      const works = () => setOutcome(dir, ask, { state: 'done', to: account.ref })
      late = setTimeout(() => void works(), START_FAILED_MS)
      const code = await runHost(launch)
      if (startFailedBy(code, at))
        await startFailed('ended-early', `${account.ref} ended right after it started (exit ${code})`)
      else await works()
      return code
    } catch (err) {
      await startFailed('cannot-start', `${account.ref} could not be started: ${(err as Error).message}`)
      throw err
    } finally {
      clearTimeout(late)
    }
  }
  if (!rt.handoffSettings().auto) return plain()
  const off = (why: string) => {
    io.err(`sideby: Auto Handoff is off for this chat: ${why}`)
    return plain()
  }
  const configured = [
    ...familyArgsOf(rt.config, account.family),
    ...(rt.config.accounts?.[account.ref]?.args ?? []),
  ]
  const asked = [...configured, ...userArgs]
  const had = opts.settings ?? (await givenSettings(asked))
  if (had === null) return off(BAD_SETTINGS)
  const settingsTyped = withoutSettings(userArgs).length < userArgs.length
  const binProblem = await sidebyBinProblem(rt.env, 'the Host runs `sideby handoff-hook` for Auto Handoff')
  if (binProblem) return off(binProblem)
  if (!(await hookEntryWorks(rt.env)))
    return off('the sideby on PATH is older than this one; upgrade it with `npm i -g sideby`')

  await ensureChainDir(dir)
  const hops = (await readJsonFile<ChainFile>(join(dir, FILES.chain))) ?? { hops: [] }
  const last = hops.hops.at(-1)
  // WHY: Orca also starts a Chat's process again without a Handoff: that is the same hop.
  if (last?.ref !== account.ref || last.trigger)
    hops.hops.push({ ref: account.ref, startedAt: new Date().toISOString() })
  await writeJsonFile(join(dir, FILES.chain), hops)
  // WHY: What an earlier process of this Chat left behind belongs to its run.
  await dropRequest(dir, 'session-ended')
  await rm(join(dir, FILES.waiting), { force: true })

  const runId = newId()
  const brief = briefPath(dir, hops.hops.length, account.ref)
  const model = rt.namedModel(account.family, h.continueArgs(userArgs))
  let picked: PickRecord | undefined
  const recorded = (rec: PickRecord) => {
    picked = rec
  }
  const pick = (r: ReadyFile, fetch?: 'never') =>
    decide(
      rt,
      account,
      hops.hops,
      r.to,
      r.trigger,
      model,
      recorded,
      {
        ...(fetch ? { fetch } : {}),
      },
      // WHY: a Chat has no countdown in which the user could stay, so a pick an AI may have made keeps every rule.
      r.byAi ? { ...r, byUser: undefined } : r,
    )
  const dropPicked = async () => {
    const rec = picked
    picked = undefined
    if (rec) await rt.cancelPick(rec)
  }
  const wakeId = newId()
  let marks = Promise.resolve()
  const saveMark = (m: ChatMark) => {
    marks = marks.then(() => writeChatMark(rt.paths.stateDir, chat, m))
    return marks
  }
  /** ADR-0158: the Accounts this Chat left that still need a sign-in now; one made while it waited is not asked for again. */
  const toSignIn = async (): Promise<string[]> => {
    const out: string[] = []
    for (const ref of new Set([...(mark?.signIn ?? []), account.ref])) {
      const a = await rt.resolve(ref).catch(() => null)
      if (a && loginGone(await rt.loginProblem(a).catch(() => undefined))) out.push(ref)
    }
    return out
  }
  /** ADR-0157: Saves the Brief and marks the next Account; gives the message the next session starts from. */
  const moveTo = async (to: string, ready: ReadyFile, lateTurns = false): Promise<string> => {
    const hop = hops.hops.at(-1)!
    let pending = mark?.pending
    // WHY: what the user asked for is not over when the Account they chose cannot start: it goes along to the next one.
    const ask = ready.id ?? pending?.ask
    if (pending) pending = { from: pending.from, brief: pending.brief, trigger: pending.trigger }
    else {
      const cwd = process.cwd()
      const { done } = await saveBrief(h, account, ready, { dir, brief, runId, cwd, lateTurns })
      pending = { from: account.ref, brief: done.path, trigger: ready.trigger }
      hop.briefSource = done.source
    }
    Object.assign(hop, {
      trigger: ready.trigger,
      brief: pending.brief,
      ...(ready.window ? { window: ready.window } : {}),
    })
    await writeJsonFile(join(dir, FILES.chain), hops)
    const { sessionId } = chat
    const signIn = await toSignIn()
    await saveMark({
      version: 1,
      sessionId,
      account: to,
      chain,
      cwd: process.cwd(),
      ...(signIn.length ? { signIn } : {}),
      pending: { ...pending, wake: wakeId, ...(ask ? { ask } : {}) },
    })
    // WHY: The next session starts from the mark, so its pick counts.
    picked = undefined
    const why = `${WHY[ready.trigger]}${ready.window ? ` (${windowText(ready.window)})` : ''}`
    io.err(
      `sideby: handing this chat over from ${account.ref} to ${to} because ${why}. Brief: ${pending.brief}`,
    )
    return handOver(pending, signIn)
  }

  /** ADR-0174: nothing was marked, so the Chat goes on in this Account with its next message. */
  const notMoved = (to: string, ask: string | undefined) => async (err: unknown) => {
    const detail = `the hand-over to ${to} could not be saved: ${(err as Error).message}`
    await setOutcome(dir, ask, {
      state: 'failed',
      to: account.ref,
      reason: 'cannot-start',
      next: 'message',
      detail,
    })
    throw err
  }

  /** ADR-0158: a Chat without a turn yet has nothing to hand over: only the Account it starts in changes. */
  const startIn = async (to: string) => {
    Object.assign(hops.hops.at(-1)!, { trigger: 'login' })
    await writeJsonFile(join(dir, FILES.chain), hops)
    const at = { sessionId: chat.sessionId, account: to, chain, cwd: process.cwd() }
    await saveMark({ version: 1, ...at, signIn: await toSignIn() })
    picked = undefined
    io.err(`sideby: starting this chat in ${to}, because the sign-in of ${account.ref} expired`)
  }

  const chainSettings = join(rt.paths.stateDir, 'handoff', 'chains', `${chain}-claude.json`)
  let starting = false
  let noLate = () => {}
  try {
    // WHY: a Chat opened in an Account that cannot work goes on in the next one at once: nobody is there to move it, and
    // Orca drops the message when the Host says it has no sign-in (ADR-0157, ADR-0158).
    const login = await rt.status(account).catch(() => undefined)
    const signedOut = login?.login === 'logged-out' || loginGone(login?.loginProblem)
    const begun = Boolean(mark?.pending) || (await savedIn(rt, account, chat.sessionId))
    if (signedOut) {
      if (!loginGone(login?.loginProblem)) await rt.loginLost(account).catch(() => {})
      void rt.remindLogin(account).catch(() => {})
    }
    if (signedOut || begun) {
      const now = new Date()
      const kept = quotaForModel(await rt.quota(account, { fetch: 'never' }), model)
      const full = signedOut
        ? undefined
        : openWindows(kept, now)
            ?.filter((w) => w.usedPercent >= 100)
            .sort((a, b) => Date.parse(b.resetsAt) - Date.parse(a.resetsAt))[0]
      if (signedOut || full) {
        const window = full && { label: full.label, usedPercent: full.usedPercent, resetsAt: full.resetsAt }
        const { sessionId } = chat
        const trigger = signedOut ? 'login' : 'limit'
        const ready: ReadyFile = {
          runId,
          at: now.toISOString(),
          trigger,
          sessionId,
          ...(window && { window }),
        }
        const d = await pick(ready)
        if (d.kind === 'pick') {
          if (begun) await moveTo(d.ref, ready)
          else await startIn(d.ref)
          const next = await routeOrcaChat(rt, userArgs)
          if (next) {
            const code = await runChatWithHandoff(rt, next.ref, next.args, io, {
              ...opts,
              ...(settingsTyped && had ? { settings: had } : {}),
            })
            // WHY: null means "start it as usual", and the caller would start the Account that cannot work.
            return code ?? (await runHost(await rt.prepareLaunch(next.ref, next.args, 'run', launchOpts)))
          }
        } else if (signedOut)
          io.err(
            `sideby: ${account.ref} needs a new sign-in (\`sideby login ${account.ref}\`): ${explain(d)}`,
          )
      }
    }

    starting = true
    const launch = await rt.prepareLaunch(account.ref, userArgs, 'run', launchOpts)
    const own = withoutNetwork(launch)
    const elig = await h.eligibility(withoutSettings(own), account, launch.env)
    if (!elig.start) return plain()
    // WHY: a Plugin's `launch.before` may have changed or removed them; what was read before counts only where the same
    // file is gone since.
    const now = await givenSettings(own)
    if (now === null && settingsArg(own) !== settingsArg(asked)) return off(BAD_SETTINGS)
    const given = now === null ? had : now
    const base = given
      ? ['--settings', JSON.stringify(given)]
      : (launch.sessionHookArgs ?? launch.networkArgs ?? [])
    const hookFile = (await h.hookArgs(hookCommand(account.family), rt.paths.stateDir))[1]!
    const { hooks } = JSON.parse(await readFile(hookFile, 'utf8'))
    const settings = await withClaudeDirs(
      await withClaudeHooks(base, hooks, chainSettings),
      [dir],
      chainSettings,
    )
    const env = {
      ...launch.env,
      [HANDOFF_ENV.run]: runId,
      [HANDOFF_ENV.family]: account.family,
      [HANDOFF_ENV.dir]: dir,
    }
    if (launch.notice) io.err(launch.notice)
    const startNote = mark && handOver(mark.pending, mark.signIn)
    const plan = planWriter(rt, account, hops.hops, dir, {
      runId,
      brief,
      agentBrief: elig.agentBrief !== false,
      ...(model ? { model } : {}),
      chat: startNote ? { startNote } : {},
    })
    await plan.write('never')

    const turns = turnWatcher(
      (ok) => {
        if (!ok || !(mark?.pending || mark?.signIn)) return
        delete mark.pending
        delete mark.signIn
        void saveMark({ ...mark }).catch(() => {})
      },
      account.kind === 'api' ? undefined : () => void noteLoginLost(rt, account),
    )
    const args = beforeDashes(withoutSettings(own), settings)
    const host = spawnHost({ ...launch, args, env }, (chunk) => turns.read(chunk))
    starting = false
    // WHY: until the first line of an answer the Host's output shows no turn, so its own status counts beside it; where
    // it has none, only the end of a turn hands over.
    const doing = async () => {
      if (turns.running()) return 'busy'
      const status = await (opts.statusNow ?? statusNow)(rt, account, chat.sessionId).catch(() => 'unknown')
      if (turns.running()) return 'busy'
      return status === 'gone' ? 'unknown' : status
    }
    noLate = handOverWhenIdle(dir, runId, async () => ((await doing()) === 'idle' ? 'idle' : 'other'))
    const startedAt = Date.now()
    let told: Promise<unknown> | undefined
    void plan.write()
    host.child.once('spawn', () => {
      if (!mark?.pending || mark.pending.started) return
      told = setOutcome(dir, mark.pending.ask, { state: 'done', to: account.ref })
      mark.pending.started = true
      void saveMark({ ...mark }).catch(() => {})
    })
    // WHY: Orca took the message, but nothing runs: without the receipt the Chat is listed as not started.
    host.child.once('error', () => {
      if (!mark?.pending) return
      void startFailed('cannot-start', `${account.ref} could not be started`)
      delete mark.pending.wake
      void saveMark({ ...mark }).catch(() => {})
    })
    let stuck: ReadyFile | undefined
    const refresh = setInterval(async () => {
      void plan.write()
      if (stuck && turns.recoveredSince(stuck.at)) {
        stuck = undefined
        await rm(join(dir, FILES.waiting), { force: true })
      }
      // WHY: stopped at the limit, and nobody could take over or its hook's file was cleared with an earlier limit: look
      // again, since nothing else would.
      const at = turns.outAt() ?? (stuck && !turns.recoveredSince(stuck.at) ? stuck.at : undefined)
      if (!at || turns.running() || (await readJsonFile(join(dir, FILES.ready)))) return
      const lost = stuck?.trigger === 'login' ? stuck : undefined
      const again: ReadyFile =
        lost && lost.at >= (turns.outAt() ?? '')
          ? lost
          : { runId, trigger: 'limit', sessionId: chat.sessionId, ...(lost ? {} : stuck), at }
      await writeJsonFile(join(dir, FILES.ready), again).catch(() => {})
    }, PLAN_REFRESH_MS)
    const exited = host.exited.then(async (code) => {
      // WHY: `pending` goes with the first turn that works, so here the new Account has answered nothing yet.
      if (told && mark?.pending && startFailedBy(code, startedAt)) {
        await told
        await startFailed('ended-early', `${account.ref} ended right after it started (exit ${code})`)
        delete mark.pending.started
        await saveMark({ ...mark }).catch(() => {})
      }
      return { code }
    })
    try {
      for (;;) {
        const watcher = watchReady(dir, runId)
        const got = await Promise.race([
          exited,
          watcher.ready.then(async (r) => ({ ready: await takeAsked(dir, r) })),
        ])
        watcher.stop()
        if ('code' in got) {
          await plan.stop()
          await closeRun(dir, runId)
          // WHY: a Host that ended by itself (Orca closed the Chat, say) is not woken, but the Chat goes on in the next
          // Account when it is opened again.
          const found = await readJsonFile<ReadyFile>(join(dir, FILES.ready))
          const left = found && (await takeAsked(dir, found))
          if (left?.runId !== runId || (stoppedBy(left.trigger) && turns.recoveredSince(left.at))) {
            await dropRequest(dir, 'session-ended', (r) => r.runId === runId)
            return got.code
          }
          if (left.trigger === 'login' || left.loginLost) await noteLoginLost(rt, account, left.at)
          const d = await pick(left, 'never')
          if (d.kind === 'pick') {
            await moveTo(d.ref, left).catch(notMoved(d.ref, left.id))
            await setOutcome(dir, left.id, { state: 'starting', to: d.ref })
          } else await setOutcome(dir, left.id, { state: 'refused', detail: explain(d) })
          return got.code
        }
        const { ready } = got
        // WHY: the hook may have written a later limit since; that one is still to be looked at.
        const clear = async () => {
          const now = await readJsonFile<ReadyFile>(join(dir, FILES.ready))
          if (!now || now.at === ready.at) await rm(join(dir, FILES.ready), { force: true })
        }
        await plan.settled()
        // WHY: the Stop hook runs before the turn's `result` is out, and Orca may have sent a queued message since;
        // ending the Host inside a turn would lose both. A look repeated at the limit has no result to wait for.
        // Nor has a request made while no turn ran (ADR-0174).
        const noResult = ready.at === stuck?.at || ready.now
        await Promise.race([turns.settled(ready.at, noResult ? 0 : RESULT_MS), exited])
        const recovered = () => stoppedBy(ready.trigger) && turns.recoveredSince(ready.at)
        if (recovered()) {
          stuck = undefined
          await clear()
          continue
        }
        // WHY: dated by the failure itself: a look repeated for it must not outdate a sign-in made since.
        if (ready.trigger === 'login' || ready.loginLost) await noteLoginLost(rt, account, ready.at)
        const failed = turns.failedAt()
        const d = await pick(ready)
        if (d.kind !== 'pick') {
          await setOutcome(dir, ready.id, { state: 'refused', detail: explain(d) })
          if (!stuck) io.err(`sideby: ${account.ref} did not hand over: ${explain(d)}`)
          await clear()
          if (stoppedBy(ready.trigger) && !recovered()) {
            stuck = ready
            const body = { runId, until: limitUntil(ready), at: new Date().toISOString() }
            const waitingChat = { account: account.ref, sessionId: chat.sessionId, cwd: process.cwd() }
            const waiting: WaitingFile = { ...body, trigger: ready.trigger, chat: waitingChat }
            await writeJsonFile(join(dir, FILES.waiting), waiting)
          }
          continue
        }
        const works = ready.id ? await worksAgain(ready, brief, doing) : 'no'
        // WHY: nothing is awaited between this look and SIGTERM. A turn that began, a session that works again or a Host
        // that ended while sideby picked goes through the loop once more.
        const again = works !== 'no' || (turns.running() && !ready.cut)
        if (
          again ||
          recovered() ||
          // Another failure came in: its hook says in a moment what it was (ADR-0158).
          turns.failedAt() !== failed ||
          !stillReady(dir, ready) ||
          !host.child.kill('SIGTERM')
        ) {
          await dropPicked()
          if (again && ready.id) await askAgain(dir, ready)
          continue
        }
        await setOutcome(dir, ready.id, { state: 'starting', to: d.ref })
        const ended = await Promise.race([
          exited,
          new Promise<null>((r) => setTimeout(() => r(null), opts.exitGraceMs ?? EXIT_GRACE_MS).unref()),
        ])
        if (!ended) {
          await dropPicked()
          const detail = `${account.ref} did not exit, so nothing was handed over`
          await setOutcome(dir, ready.id, { state: 'failed', reason: 'did-not-exit', detail })
          io.err(`sideby: ${detail}`)
          return await host.exited
        }
        await plan.stop()
        await closeRun(dir, runId)
        const text = await moveTo(
          d.ref,
          ready,
          // WHY: a Brief finished before the limit does not say what was done since.
          stoppedBy(ready.trigger) || turns.endedSince(ready.at) > 1,
        ).catch(notMoved(d.ref, ready.id))
        const skipped = skippedText(d)
        if (skipped) io.err(`sideby: ${skipped.slice(2)}`)
        if (!(await (opts.wake ?? wakeChat)(rt.env, chat, text, join(dir, FILES.wake(wakeId))))) {
          const detail = `${d.ref} takes over when you send any message in this chat`
          await setOutcome(dir, ready.id, { state: 'failed', to: d.ref, reason: 'send-message', detail })
          io.err('sideby: Orca could not be asked to go on; send any message in this chat to continue')
        }
        return ended.code
      }
    } finally {
      clearInterval(refresh)
      await marks.catch(() => {})
      await plan.stop()
      await rm(join(dir, FILES.waiting), { force: true })
    }
  } catch (err) {
    if (starting)
      await startFailed('cannot-start', `${account.ref} could not be started: ${(err as Error).message}`)
    throw err
  } finally {
    noLate()
    await dropPicked()
    await rm(chainSettings, { force: true })
  }
}
