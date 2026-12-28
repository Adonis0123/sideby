// WHY: ADR-0150, spec §3.64. Side chats: a question about a session, answered by a headless run of one of the user's own
// Hosts from that session's record. The process that asks runs the Host and writes the answer; any other reads it.
import { execFile, spawn } from 'node:child_process'
import { realpath, rm, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { claudeSays } from '../families/claude/mod.ts'
import { titleFromText } from '../families/shared/history-text.ts'
import { MODEL_NAME } from '../families/shared/model-args.ts'
import {
  type Answerer,
  type AnswerPart,
  answererOf,
  cannotAnswer,
  type RecordEntry,
  RecordTooBig,
  recordEntries,
  recordFile,
  recordsNamed,
  type SideModel,
  wholeFacts,
} from '../families/sidechat.ts'
import { sideQuote } from '../panel/sidechat-page.ts'
import type { Runtime } from '../runtime.ts'
import type { Account, Env, ModelChoice, QuotaResult } from '../types.ts'
import { pickTaskAccount } from './ask.ts'
import { callerAccount, callerSession } from './caller-session.ts'
import { isAccountDisabled } from './disabled.ts'
import { UserError } from './errors.ts'
import { historyRows } from './history.ts'
import { accountEnv, installHint, type PreparedLaunch, which } from './launch.ts'
import { accountLabels, type LiveSession, listLiveSessions } from './live-sessions.ts'
import type { LiveSessionDeps } from './live-sessions-procs.ts'
import { redactSecrets } from './probe.ts'
import { openWindows } from './quota-levels.ts'
import { readSecretFile } from './secret-file.ts'
import { selectSession } from './session-select.ts'
import { buildExcerpt, sidePrompt, wholePrompt } from './sidechat-excerpt.ts'
import {
  chatTitle,
  INTERRUPTED,
  isChatId,
  newId,
  type SideChat,
  type SideChoice,
  SidechatStore,
  type SideKept,
  type SidePrefs,
  type SideRead,
  type SideTurn,
} from './sidechat-store.ts'

export type { SideChat, SideKept, SideRead, SideTurn } from './sidechat-store.ts'

export const MAX_QUESTION = 8_000
export const MAX_QUOTES = 4
export const MAX_QUOTE = 1_000
export const MAX_ANSWERS = 4
export const MAX_KEPT = 20_000
const TAIL_BYTES = 8 * 1024 * 1024
const HEAD_BYTES = 2 * 1024 * 1024
const FLUSH_MS = 300
const ANSWER_TIMEOUT_MS = 5 * 60_000
const KILL_GRACE_MS = 3_000
const MAX_ANSWER_CHARS = 200_000
// WHY: ADR-0150: JSON takes up to 6 bytes for one character; the rest is the turn around the answer.
const ANSWER_BYTES = MAX_ANSWER_CHARS * 6 + 64 * 1024
const MODELS_FRESH_MS = 10 * 60_000

export interface SideTarget {
  account: string
  accountLabel: string
  family: string
  sessionId: string
  title: string
  transcript: string
  busy: boolean
}

export interface SideInput {
  question: string
  /** ADR-0150, §3.64 item 19: texts the user selected; they become part of the question, before the user's own words. */
  quotes?: readonly string[]
  chat?: string
  session?: string
  /** WHY: ADR-0150: only what a user typed may be the start of an id; one that was stored or listed is that session or none. */
  typed?: boolean
  sessionAccount?: string
  account?: string
  model?: string
  /** WHY: ADR-0150: '' asks for no effort, for a model that has none; left out, the remembered one is used. */
  effort?: string
  /** WHY: ADR-0150: false when the user did not choose these but was only shown them; nothing is then remembered. */
  remember?: boolean
  /** ADR-0156: how much of the session is read. `whole` that cannot be done now is answered as `part`, unless `expect` names it. */
  read?: SideRead
  /** WHY: ADR-0156: `read` is what stood on the screen; only true when the user chose it, or left out by who names it only then. */
  rememberRead?: boolean
  /**
   * WHY: ADR-0150: what the user saw when they asked. When anything given here is not what would be used, nothing starts
   * and the refusal carries what it is now. `service` and `source` are as `serviceName` writes them.
   */
  expect?: SideExpect
}

/** WHY: ADR-0150: whose service an Account is: `api <ref>` with its own key, else its Family; `? <ref>` when it is gone. */
export interface SideExpect {
  service?: string
  /** WHY: the service of the session's own Account: when that changes, another company sees the session. */
  source?: string
  account?: string
  model?: string
  effort?: string
  /** ADR-0156: with it, a fork that is no longer possible is refused instead of answered from the excerpt. */
  read?: SideRead
}

/** WHY: ADR-0150: another service than the session's own gets part of the session; `company` is not known behind an own key. */
export interface SideReceiver {
  account: string
  familyTitle: string
  api: boolean
  company?: string
}

export type SideEvent =
  | { type: 'start'; chat: SideChat; turn: SideTurn; receiver?: SideReceiver }
  /** WHY: The answer is what it was up to `at`, then `text`: an `at` below the end takes back what was written after it. */
  | { type: 'delta'; chat: string; turn: string; at: number; text: string }
  | { type: 'end'; chat: string; turn: SideTurn }

export interface HostRun {
  bin: string
  args: readonly string[]
  env: Env
  cwd: string
  input?: string
}

export type HostSpawn = (
  run: HostRun,
  on: { line: (line: string) => void; signal: AbortSignal },
) => Promise<{ code: number | null; stderr: string; missing?: boolean; cut?: boolean }>

export interface SideDeps {
  spawn?: HostSpawn
  /** WHY: Running sessions the caller already listed, so a question does not wait for a new listing. */
  live?: readonly LiveSession[]
  procs?: LiveSessionDeps
  /** WHY: ADR-0150: a caller that closes while a question is still being prepared must not start a Host. */
  signal?: AbortSignal
  timeoutMs?: number
  flushMs?: number
}

/** WHY: ADR-0150: `command` is the one that solves it, as a field, so no caller has to find it in the sentence. */
const fail = (code: string, message: string, command?: string, more: object = {}): UserError =>
  Object.assign(new UserError(message, { code }), command ? { command } : {}, more)

export const spawnAnswer: HostSpawn = (run, on) =>
  new Promise((resolve) => {
    if (on.signal.aborted) return resolve({ code: null, stderr: '' })
    const child = spawn(run.bin, [...run.args], {
      cwd: run.cwd,
      env: run.env as NodeJS.ProcessEnv,
      stdio: [run.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      detached: true,
    })
    let buf = ''
    let stderr = ''
    let missing = false
    let cut = false
    let killer: NodeJS.Timeout | undefined
    const kill = (sig: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, sig)
      } catch {
        child.kill(sig)
      }
    }
    const stop = () => {
      kill('SIGTERM')
      killer = setTimeout(() => {
        kill('SIGKILL')
        child.stdout?.destroy()
        child.stderr?.destroy()
      }, KILL_GRACE_MS)
    }
    on.signal.addEventListener('abort', stop, { once: true })
    child.stdout!.setEncoding('utf8').on('data', (d: string) => {
      buf += d
      const lines = buf.split('\n')
      buf = lines.pop()!
      for (const l of lines) on.line(l)
      if (buf.length > MAX_ANSWER_CHARS * 8) {
        buf = ''
        cut = true
      }
    })
    child.stderr!.setEncoding('utf8').on('data', (d: string) => {
      stderr = (stderr + d).slice(-8_000)
    })
    child.on('error', (err: NodeJS.ErrnoException) => {
      missing = err.code === 'ENOENT'
      if (child.pid === undefined) done(null)
    })
    child.stdin?.on('error', () => {}).end(run.input)
    let ended = false
    const done = (code: number | null) => {
      if (ended) return
      ended = true
      clearTimeout(killer)
      on.signal.removeEventListener('abort', stop)
      if (buf.trim()) on.line(buf)
      resolve({ code, stderr, ...(missing ? { missing } : {}), ...(cut ? { cut } : {}) })
    }
    child.on('close', done)
  })

// WHY: a question asked from inside a session (a user's AI running sideby) must not look like that session to the
// Host's hooks: Orca would show the run in its tab and Auto Handoff would count it.
const INHERITED =
  /^(?:ORCA_|CODEX_COMPANION_|CODEX_THREAD|CODEX_SANDBOX|SIDEBY_(?:HANDOFF|LAUNCH|NETWORK|UNATTENDED|PROGRESS)|CLAUDE_CODE_(?:CHILD|ENTRYPOINT|EXECPATH|MESSAGING|SESSION|SSE|STARTER|PLUGIN_DIRS|ENABLE_EXPERIMENTAL_ADVISOR)|CLAUDE_(?:EFFORT|PID|PLUGIN)|CLAUDECODE$|AI_AGENT$)/

// WHY: ADR-0150: shared helpers pick from all Accounts; this lets them see only the ones a side question may use.
const only = (rt: Runtime, accounts: Account[]): Runtime =>
  Object.create(rt, { accounts: { value: async () => accounts } })

const store = (rt: Runtime) => new SidechatStore(rt.paths.stateDir)

async function runFolder(rt: Runtime): Promise<string> {
  // WHY: Hosts record the real path, and the lists recognise a side answer by it (families/side-run.ts).
  return realpath((await store(rt).folder('run', true))!)
}

const targetOf = (s: LiveSession): SideTarget | undefined =>
  s.transcript
    ? {
        account: s.account,
        accountLabel: s.accountLabel,
        family: s.family,
        sessionId: s.sessionId,
        title: s.title,
        transcript: s.transcript,
        busy: s.status === 'busy',
      }
    : undefined

/** ADR-0150: `typed`: the user typed this id, so it may be the start of one, or an Account; any other is that very one. */
export interface TargetOptions {
  typed?: boolean
  live?: readonly LiveSession[]
  procs?: LiveSessionDeps
}

export async function sideTarget(
  rt: Runtime,
  id: string,
  account: string | undefined,
  { typed = false, live, procs }: TargetOptions = {},
): Promise<SideTarget> {
  const several = (accounts: string[]) =>
    fail(
      'several-sessions',
      `Session ${id} is in several accounts (${accounts.join(', ')}); add \`--session-account <account>\` to choose one`,
    )
  const begins = (sessionId: string) => typed && id.length >= 8 && sessionId.startsWith(id)
  const one = (list: readonly LiveSession[]) => {
    const found = list.filter(
      (s) => (s.sessionId === id || begins(s.sessionId)) && (!account || s.account === account),
    )
    const accounts = [...new Set(found.map((s) => s.account))]
    if (accounts.length > 1 && new Set(found.map((s) => s.sessionId)).size === 1) throw several(accounts)
    return found.length === 1 ? targetOf(found[0]!) : undefined
  }
  const running = one(live ?? (await listLiveSessions(rt, {}, procs)).sessions)
  if (running) return running
  if (typed && !live && !account) {
    const t = await selectSession(rt, id, {
      next: { verb: 'ask about', command: (x) => `sideby sidechat ask ${x} "<question>"` },
      ...(procs ? { deps: procs } : {}),
    }).then(
      (r) => targetOf(r.session),
      (err: unknown) => {
        if (err instanceof UserError && err.code === 'several-sessions') throw err
        return undefined
      },
    )
    if (t) return t
  }
  type Found = { account: string; sessionId: string; path: string; title: string }
  const only = (found: Found[]): Found | undefined => {
    const ids = new Set(found.map((x) => x.sessionId))
    if (ids.size > 1)
      throw new UserError(
        `"${id}" matches ${ids.size} sessions (${[...ids].slice(0, 5).join(', ')}); give more of the id`,
      )
    const accounts = [...new Set(found.map((x) => x.account))]
    if (accounts.length > 1) throw several(accounts)
    return found[0]
  }
  // WHY: ADR-0150: the index is taken as it stands and a record it lacks is found by its file's name: bringing the index
  // up to date would read every record whole before the first bounded read.
  const rows: Found[] = []
  for (const r of (await historyRows(rt, id).catch(() => [])).sort((a, b) => b.updatedAt - a.updatedAt))
    if ((!account || r.account === account) && (await stat(r.path).catch(() => undefined))) rows.push(r)
  const accounts = await rt.accounts()
  let hit = only(rows.filter((r) => r.sessionId === id))
  if (!hit) {
    const files: Found[] = []
    const seen = new Set<string>()
    for (const a of accounts) {
      if (account && a.ref !== account) continue
      const wanted = (x: string) => x === id || begins(x)
      for (const x of await recordsNamed(a, rt.families, wanted).catch(() => [])) {
        // WHY: Accounts can share one folder of sessions; that is one record, not one in several Accounts.
        const real = await realpath(x.path).catch(() => x.path)
        if (seen.has(real)) continue
        seen.add(real)
        files.push({ ...x, account: a.ref, title: '' })
      }
    }
    const known = (x: Found) => rows.some((r) => r.sessionId === x.sessionId)
    hit =
      only(files.filter((x) => x.sessionId === id)) ??
      (typed ? only([...rows, ...files.filter((x) => !known(x))]) : undefined)
  }
  const a = hit && accounts.find((x) => x.ref === hit.account)
  if (!hit || !a)
    throw fail(
      'no-session',
      `sideby found no session ${id}; run \`sideby sessions\` or \`sideby history\` to find its id`,
    )
  return {
    account: a.ref,
    accountLabel: accountLabels(rt, accounts).get(a.ref) ?? a.ref,
    family: a.family,
    sessionId: hit.sessionId,
    title: hit.title,
    transcript: hit.path,
    busy: false,
  }
}

async function readRecord(rt: Runtime, t: SideTarget): Promise<{ entries: RecordEntry[]; first?: string }> {
  const unreadable = (err: unknown) =>
    fail(
      'record-unreadable',
      `sideby could not read this session's record (${(err as NodeJS.ErrnoException).code ?? 'unexpected content'}); the tool may have removed it. Run \`sideby history\` to see what is still there`,
    )
  try {
    const file = recordFile(t.family, t.transcript)
    const { size } = await stat(file)
    const start = Math.max(0, size - TAIL_BYTES)
    const entries: RecordEntry[] = []
    for await (const e of recordEntries(t.family, file, { start, bytes: TAIL_BYTES }, rt.families))
      entries.push(e)
    let first: string | undefined
    if (start > 0)
      for await (const e of recordEntries(t.family, file, { start: 0, bytes: HEAD_BYTES }, rt.families))
        if (e.kind === 'user') {
          first = e.text
          break
        }
    // WHY: judged last: one huge tool result can fill the whole tail while the request before it is there to read.
    if (!first && !entries.some((e) => e.kind !== 'result'))
      throw fail(
        'record-empty',
        'Nothing is written in this session yet, so there is nothing to answer from. Ask again once it has started',
      )
    return { entries, ...(first ? { first } : {}) }
  } catch (err) {
    if (err instanceof RecordTooBig)
      throw fail(
        'record-too-big',
        "This session's record is over 8 MB and its plugin can only read it whole, so sideby did not read it. Ask about a shorter session",
      )
    throw err instanceof UserError ? err : unreadable(err)
  }
}

async function defaultChoice(rt: Runtime, a: Account): Promise<ModelChoice> {
  const defaults = answererOf(a.family)?.defaults ?? {}
  if (a.family !== 'codex') return defaults
  // WHY: Codex answers without the user's config.toml, so the model that file names is passed on.
  const mc = rt.families.get('codex')?.modelChoice
  const own = mc?.fromArgs(rt.config.accounts?.[a.ref]?.args ?? []).choice.model
  const model = own ?? (await mc?.configured(a).catch(() => ({}) as ModelChoice))?.model
  return { ...(model ? { model } : {}), ...defaults }
}

/** WHY: ADR-0150: for an API Account the model is only shown, never passed on. */
async function shownChoice(rt: Runtime, a: Account, choice: ModelChoice): Promise<ModelChoice> {
  if (a.kind !== 'api') return choice
  const model = await rt.families
    .get(a.family)
    ?.model?.(a)
    .catch(() => undefined)
  return model ? { model } : {}
}

async function choiceFor(
  rt: Runtime,
  a: Account,
  prefs: SidePrefs,
  input: ModelChoice,
): Promise<ModelChoice> {
  // WHY: an API Account's vendor may know neither the alias nor the effort; its Secret File names the model, whatever
  // was remembered.
  if (a.kind === 'api') return {}
  const kept = prefs.choices?.[a.ref] ?? {}
  const had = usableChoice(kept) ? kept : {}
  const base = await defaultChoice(rt, a)
  const model = input.model ?? had.model ?? base.model
  const own = Boolean(model && answererOf(a.family)?.effortInModel)
  const effort = own ? undefined : (input.effort ?? had.effort ?? base.effort)
  return { ...(model ? { model } : {}), ...(effort ? { effort } : {}) }
}

const NO_ACCOUNT = {
  'no-accounts': 'No account can answer yet: add one with `sideby new <family> --next`, then ask again',
  'none-signed-in':
    'No account that can answer is signed in: run `sideby list`, then `sideby login <account>`, and ask again',
  'all-full':
    'Every account that can answer has used its quota: `sideby quota` shows when it resets, or choose another account',
}

/** WHY: ADR-0150: the service that sees the session already. `known` is false when its Account is gone: whose it was cannot be told. */
export interface SideSource {
  ref: string
  family: string
  familyTitle: string
  api: boolean
  known: boolean
}

async function sourceOf(rt: Runtime, ref: string): Promise<SideSource> {
  // WHY: ADR-0150: from every Account, so a paused one still says which service it uses.
  const a = (await rt.accounts()).find((x) => x.ref === ref)
  const family = a?.family ?? ref.split(':')[0]!
  const familyTitle = rt.families.get(family)?.title ?? family
  return { ref, family, familyTitle, api: a?.kind === 'api', known: Boolean(a) }
}

type Service = Pick<SideSource, 'ref' | 'family' | 'api' | 'known'>

/** WHY: ADR-0150: an API Account is a service of its own, so nothing but itself is the same one. */
const sameService = (a: Account, s: Service): boolean =>
  s.known && (a.ref === s.ref || (a.family === s.family && a.kind !== 'api' && !s.api))

const serviceName = (s: Service): string => (!s.known ? `? ${s.ref}` : s.api ? `api ${s.ref}` : s.family)

const fullWindows = (quota: QuotaResult | undefined, now: Date) =>
  (openWindows(quota, now) ?? []).filter((w) => w.usedPercent >= 100)

async function pickAnswerer(rt: Runtime, source: Service, named: string | undefined, prefs: SidePrefs) {
  if (named) {
    const a = await rt.resolve(named)
    const why = cannotAnswer(a)
    if (why)
      throw fail(
        'cannot-answer',
        `${a.ref} cannot answer: ${why}. Choose one of \`sideby sidechat accounts\``,
      )
    const r = await pickTaskAccount(rt, { account: a.ref })
    if ('reason' in r)
      throw fail(
        'login-needed',
        `${a.ref} is not signed in: run \`sideby login ${a.ref}\`, then ask again`,
        `sideby login ${a.ref}`,
      )
    return r.account
  }
  const dis = rt.disabled()
  const all = (await rt.accounts()).filter((a) => !isAccountDisabled(a, dis) && !cannotAnswer(a))
  const now = rt.readContext().now
  const state = async (a: Account): Promise<'usable' | 'full' | 'signed-out'> => {
    if (a.kind === 'api') return 'usable'
    if ((await rt.status(a)).login === 'logged-out') return 'signed-out'
    const quota = await rt.quota(a, { fetch: 'never' }).catch(() => undefined)
    return fullWindows(quota, now).length ? 'full' : 'usable'
  }
  const mine = all.filter((a) => sameService(a, source))
  const last = mine.find((a) => a.ref === prefs.account) ?? (source.api ? mine[0] : undefined)
  if (last && (await state(last)) === 'usable') return last
  // WHY: ADR-0150: an Account set for AI Tasks is taken there whatever its quota; unasked, a used-up one cannot answer.
  const states = await Promise.all(mine.map(state))
  const room = mine.filter((_, i) => states[i] !== 'full')
  const r = room.length ? await pickTaskAccount(only(rt, room), { family: source.family }) : undefined
  if (r && 'account' in r) return r.account
  const others = await Promise.all(all.filter((a) => !mine.includes(a)).map(state))
  // WHY: ADR-0150: whoever is left is another service, and only the user may let it see the session.
  if (others.includes('usable'))
    throw fail(
      'cannot-answer',
      `No account of the service this session uses can answer now, and another company would see part of the session, so sideby chose none. Run \`sideby sidechat accounts --session-account ${source.ref || '<account>'}\`, then ask with \`--account <account>\``,
    )
  const reason = [...others, ...states].includes('full')
    ? 'all-full'
    : (r?.reason ?? (all.length ? 'none-signed-in' : 'no-accounts'))
  throw fail(reason, NO_ACCOUNT[reason])
}

// WHY: ADR-0150: a place is taken before the first await, so questions asked at once cannot pass the limit together.
const running = new Set<AbortController>()
const answering = new Map<string, AbortController>()
type StopReason = 'stopped' | 'timeout' | 'closed' | 'broke'
const stopRun = (ctrl: AbortController | undefined, why: StopReason) => ctrl?.abort(why)

const EFFORT = /^[a-z]{0,16}$/

const usableChoice = (c: ModelChoice): boolean =>
  (c.model === undefined || (typeof c.model === 'string' && MODEL_NAME.test(c.model))) &&
  (c.effort === undefined || (typeof c.effort === 'string' && EFFORT.test(c.effort)))

function checkChoice(input: ModelChoice & { read?: string }): void {
  if (input.read !== undefined && input.read !== 'whole' && input.read !== 'part')
    throw fail('bad-value', 'How much is read is `whole` or `part`')
  if (input.model !== undefined && !MODEL_NAME.test(input.model))
    throw fail(
      'bad-value',
      'A model name uses letters, digits and ._:/[]- only; pick one of `sideby sidechat models`',
    )
  if (input.effort !== undefined && !EFFORT.test(input.effort))
    throw fail('bad-value', 'An effort is one word such as low, medium or high')
}

export function hostProblem(
  said: string,
  label: string,
  title: string,
  ref = label,
): NonNullable<SideTurn['error']> {
  if (
    /usage limit|rate.?limit|hit your .{0,20}limit|quota|\b429\b|resource_exhausted|credit balance|out of credits/i.test(
      said,
    )
  )
    return {
      code: 'quota-reached',
      message: `${label} has reached its limit. Choose another account to answer, or ask again after it resets (\`sideby quota\`)`,
    }
  if (/not logged in|log ?in|sign ?in|unauthori[sz]ed|\b401\b|authenticat|token .{0,20}expired/i.test(said))
    return {
      code: 'login-needed',
      message: `${label} needs to sign in again: run \`sideby login ${label}\`, or choose another account to answer`,
      command: `sideby login ${ref}`,
    }
  const words = said.replace(/\s+/g, ' ').trim().slice(0, 300)
  return {
    code: 'host-failed',
    message: `${title} stopped without an answer${words ? ` (${words})` : ''}. Ask again, or choose another account or model`,
  }
}

const choiceNow = (a: Account, source: SideSource, shown: ModelChoice, read: SideRead): SideChoice => ({
  account: a.ref,
  service: serviceName({ ...a, api: a.kind === 'api', known: true }),
  source: serviceName(source),
  model: shown.model ?? '',
  effort: shown.effort ?? '',
  read,
})

function asSeen(seen: SideExpect | undefined, now: SideChoice): void {
  const all = ['service', 'source', 'account', 'model', 'effort', 'read'] as const
  if (all.every((k) => (seen?.[k] ?? now[k]) === now[k])) return
  const how = now.read === 'whole' ? 'the whole conversation' : 'the last part of the conversation'
  throw fail(
    'cannot-answer',
    `Nothing was asked: what would answer is not what you saw. It is ${[now.account, now.model, now.effort].filter(Boolean).join(', ')}, from ${how}, now; look at it, then ask again`,
    undefined,
    { choice: now },
  )
}

/** ADR-0156: why a fork cannot answer now. `old` and `cache`: it could, but would pay for the whole conversation again. */
export type WholeWhy = 'tool' | 'api' | 'account' | 'record' | 'version' | 'old' | 'cache' | 'failed'
export interface SideWhole {
  can: boolean
  why?: WholeWhy
  account: string
  model?: string
  effort?: string
}
const CACHE_MARGIN = 0.9

type WholeAbout = Pick<SideTarget, 'account' | 'sessionId' | 'transcript'>

/**
 * ADR-0156: whether the session's own Account can answer from a fork of it, by its own model. Reads only; starts at most
 * `--version`, of the program a prepared launch `run` is about to start, else of the one on PATH.
 */
async function wholeState(
  rt: Runtime,
  t: WholeAbout,
  run: { bin: string; env: Env } | undefined = undefined,
): Promise<SideWhole> {
  const a = (await rt.accounts()).find((x) => x.ref === t.account)
  const no = (why: WholeWhy, more: Partial<SideWhole> = {}) => ({
    can: false,
    why,
    account: t.account,
    ...more,
  })
  const whole = a && answererOf(a.family)?.whole
  if (!whole) return no('tool')
  if (a.kind === 'api') return no('api')
  const usable = async () => {
    if (isAccountDisabled(a, rt.disabled()) || (await rt.status(a)).login === 'logged-out') return false
    const quota = await rt.quota(a, { fetch: 'never' }).catch(() => undefined)
    return !fullWindows(quota, rt.readContext().now).length
  }
  if (!(await usable())) return no('account')
  const facts = await wholeFacts(t.transcript).catch(() => undefined)
  if (!facts || !MODEL_NAME.test(facts.model)) return no('record')
  const own = { model: facts.model, ...(facts.effort ? { effort: facts.effort } : {}) }
  const { bin: name, env } = run ?? { bin: rt.families.get(a.family)!.bin, env: rt.env }
  const bin = isAbsolute(name) ? name : await which(name, env)
  const installed = bin ? (await claudeSays(bin, env, rt.paths.stateDir))?.said : undefined
  if (!whole.tried(facts.version) || !whole.tried(installed)) return no('version')
  if (Date.now() - facts.at > facts.cacheMs * CACHE_MARGIN) return no('old', own)
  const last = (await store(rt).list({ account: t.account, sessionId: t.sessionId }))
    .flatMap((c) => c.turns.filter((x) => x.read === 'whole'))
    // WHY: one that was stopped, or refused before it started, shows neither that forks work here nor that they do not.
    .filter((x) => x.status === 'done' || x.error?.code === WHOLE_FAILED)
    .sort((x, y) => x.askedAt.localeCompare(y.askedAt))
    .at(-1)
  if (last?.error) return no('failed', own)
  const { inputTokens = 0, cachedTokens = 0 } = last?.usage ?? {}
  // WHY: a fork that read under half from the cache paid for the rest, so its request is not the session's own there. One
  // that does not say what it read proves nothing, and the next may cost as much.
  if (last && (!inputTokens || cachedTokens * 2 < inputTokens)) return no('cache', own)
  return { can: true, account: t.account, ...own }
}
const WHOLE_FAILED = 'whole-failed'

/** ADR-0156: unasked, a user who chose another Account or model before keeps that choice, which the excerpt can follow. */
const readUnasked = (prefs: SidePrefs, account: string): SideRead =>
  prefs.read ?? ((prefs.account && prefs.account !== account) || prefs.choices?.[account] ? 'part' : 'whole')

export interface Asked {
  chat: SideChat
  turn: SideTurn
  done: Promise<SideTurn>
}

const isTexts = (v: unknown): v is readonly string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string')

export async function askSide(
  rt: Runtime,
  input: SideInput,
  on: (ev: SideEvent) => void = () => {},
  deps: SideDeps = {},
): Promise<Asked> {
  const startedAt = Date.now()
  // WHY: ADR-0150: limits hold for what came, before anything is trimmed: what lies behind blanks must not go unseen.
  if (input.question.length > MAX_QUESTION)
    throw fail('too-long', `The question is over ${MAX_QUESTION} characters; shorten it`)
  const question = input.question.trim()
  const given: unknown = input.quotes ?? []
  if (!isTexts(given)) throw fail('bad-value', 'Quotes are a list of texts')
  if (given.length > MAX_QUOTES)
    throw fail('bad-value', `A question quotes at most ${MAX_QUOTES} texts; leave some out`)
  if (given.some((q) => q.length > MAX_QUOTE))
    throw fail('too-long', `A quote is over ${MAX_QUOTE} characters; shorten it`)
  if (!question) throw fail('empty-question', 'Type a question first')
  const quotes = given.map((q) => sideQuote(q).text).filter(Boolean)
  checkChoice(input)
  if (running.size >= MAX_ANSWERS)
    throw fail('too-many', `${MAX_ANSWERS} side questions are being answered; wait for one or stop it`)
  const ctrl = new AbortController()
  running.add(ctrl)
  const close = () => stopRun(ctrl, 'closed')
  if (deps.signal?.aborted) close()
  else deps.signal?.addEventListener('abort', close, { once: true })
  const release = () => {
    running.delete(ctrl)
    deps.signal?.removeEventListener('abort', close)
  }
  try {
    const asked = await beginSide(rt, { ...input, question, quotes }, { ctrl, startedAt }, on, deps)
    return { ...asked, done: asked.done.finally(release) }
  } catch (err) {
    release()
    throw err
  }
}

async function beginSide(
  rt: Runtime,
  input: SideInput,
  { ctrl, startedAt }: { ctrl: AbortController; startedAt: number },
  on: (ev: SideEvent) => void,
  deps: SideDeps,
): Promise<Asked> {
  const { question, quotes = [] } = input
  const goOn = () => {
    if (ctrl.signal.aborted) throw fail(INTERRUPTED.code, INTERRUPTED.message)
  }
  goOn()
  const st = store(rt)
  const before = input.chat ? await getSide(rt, input.chat) : undefined
  if (before?.turns.at(-1)?.status === 'answering')
    throw fail('busy', 'This side chat is still answering; wait for it, stop it, or start another one')
  const id = before?.session.sessionId ?? input.session
  if (!id) throw fail('no-session', 'Choose the session to ask about; `sideby sessions` lists them')
  const target = await sideTarget(rt, id, before?.session.account ?? input.sessionAccount, {
    typed: !before && input.typed === true,
    ...(deps.live ? { live: deps.live } : {}),
    ...(deps.procs ? { procs: deps.procs } : {}),
  })
  const [record, prefs] = await Promise.all([readRecord(rt, target), st.prefs()])
  // WHY: ADR-0150: a record found by its name has no title yet; its first request is what Session History shows too.
  target.title ||=
    before?.session.title ||
    titleFromText(record.first ?? record.entries.flatMap((e) => (e.kind === 'user' ? [e.text] : []))[0] ?? '')
  const source = await sourceOf(rt, target.account)
  const named = input.account ? (await rt.resolve(input.account)).ref : undefined
  const chose = Boolean(input.account || input.model || input.effort)
  const wanted = input.read ?? (chose ? 'part' : readUnasked(prefs, target.account))
  const whole = wanted === 'whole' ? await wholeState(rt, target) : undefined
  const own =
    whole?.model !== undefined &&
    (named ?? whole.account) === whole.account &&
    (input.model ?? whole.model) === whole.model
  // WHY: ADR-0156: what lapsed since changes how much is read, never who answers; `asSeen` refuses it where the user saw more.
  const read: SideRead = own && whole.can ? 'whole' : 'part'
  const same = own && (whole.can || (input.read === 'whole' && whole.why !== 'failed'))
  const account = await pickAnswerer(rt, source, same ? whole.account : input.account, prefs)
  const effort = input.effort ?? whole?.effort
  const choice = same
    ? { model: whole.model, ...(effort ? { effort } : {}) }
    : await choiceFor(rt, account, prefs, input)
  if (input.effort && choice.model && !choice.effort && answererOf(account.family)?.effortInModel)
    throw fail(
      'bad-value',
      `The name of the model ${choice.model} already says its effort; choose another of \`sideby sidechat models ${account.ref}\`, and give no effort`,
    )
  const shown = await shownChoice(rt, account, choice)
  const now = choiceNow(account, source, shown, read)
  asSeen(input.expect, now)
  // WHY: ADR-0150: files another process may change say all of this, and saving a choice or preparing a launch takes time.
  const again = async () => {
    const a = await rt.resolve(account.ref)
    const next = await shownChoice(rt, a, same ? choice : await choiceFor(rt, a, await st.prefs(), input))
    asSeen(now, choiceNow(a, await sourceOf(rt, target.account), next, read))
  }
  if (account.kind === 'api' && (input.model || input.effort))
    throw fail(
      'bad-value',
      `${account.ref} is an API account and always uses the model in its own settings; ask without a model and effort`,
    )
  goOn()
  const keepRead = input.read && (input.rememberRead ?? input.remember !== false)
  // WHY: ADR-0156: a fork is always asked of the session's own Account and model, so that says nothing about the user's choice.
  const keepWho = !same && input.remember !== false && chose
  if (keepWho || keepRead)
    await st.updatePrefs((now) => {
      goOn()
      return {
        ...now,
        ...(keepRead ? { read: input.read } : {}),
        ...(keepWho && input.account ? { account: account.ref } : {}),
        ...(keepWho && (input.model || input.effort)
          ? {
              choices: {
                ...now.choices,
                [account.ref]: { ...choice, ...(input.effort === '' ? { effort: '' } : {}) },
              },
            }
          : {}),
      }
    })
  const excerpt = buildExcerpt(record.entries, [question, ...quotes].join('\n'), record.first)
  const prompts = { whole: '', part: '' }
  const askedAt = new Date(startedAt).toISOString()
  const { text: _text, ...from } = excerpt
  const turn: SideTurn = {
    id: newId(4),
    question,
    ...(quotes.length ? { quotes: [...quotes] } : {}),
    askedAt,
    account: account.ref,
    accountLabel: accountLabels(rt, await rt.accounts()).get(account.ref) ?? account.ref,
    ...shown,
    read,
    status: 'answering',
    answer: '',
    excerpt: read === 'whole' ? { ...from, entries: 0, leftOut: 0, matched: 0 } : from,
  }
  const chatId = before?.id ?? newId()
  const { transcript: _t, busy: _b, ...session } = target
  goOn()
  const begin = async (now: SideChat | undefined): Promise<SideChat> => {
    goOn()
    if (now?.turns.at(-1)?.status === 'answering')
      throw fail('busy', 'This side chat is still answering; wait for it, stop it, or start another one')
    if (before && !now) throw gone(chatId)
    await again()
    // WHY: ADR-0150: from the chat as the lock holds it: another question may have been answered meanwhile.
    const { busy, title } = target
    const earlier = (now?.turns ?? []).filter((t) => t.status === 'done')
    prompts.whole = wholePrompt({ question, quotes, busy, running: excerpt.running, earlier })
    prompts.part = sidePrompt({ question, quotes, excerpt, title, busy, earlier })
    await st.writeLive(chatId, { turn: turn.id, answer: '' })
    const base = now ?? {
      id: chatId,
      session,
      title: chatTitle(question),
      createdAt: askedAt,
      turns: [],
      keptRev: 0,
    }
    return { ...base, updatedAt: askedAt, turns: [...base.turns, turn] }
  }
  const chat = (await st.update(chatId, begin, ANSWER_BYTES).catch(async (err: unknown) => {
    await st.clearLive(chatId, turn.id).catch(() => {})
    throw err
  }))!
  if (!before) void st.prune(session).catch(() => {})
  answering.set(chatId, ctrl)
  const receiver = sameService(account, source)
    ? undefined
    : {
        account: account.ref,
        familyTitle: rt.families.get(account.family)!.title,
        api: account.kind === 'api',
        ...(account.kind === 'api' ? {} : { company: answererOf(account.family)!.company }),
      }
  on({ type: 'start', chat, turn: { ...turn }, ...(receiver ? { receiver } : {}) })
  // WHY: ADR-0156: only who did not say what they saw is answered from the excerpt when a fork lapses this late.
  const lapse = input.expect?.read ? { lapsed: () => asSeen(input.expect, { ...now, read: 'part' }) } : {}
  const done = answer(
    rt,
    {
      chatId,
      turn,
      account,
      choice,
      prompts,
      excerpt: from,
      startedAt,
      ctrl,
      again,
      about: target,
      ...lapse,
    },
    on,
    deps,
  ).finally(() => {
    if (answering.get(chatId) === ctrl) answering.delete(chatId)
  })
  return { chat, turn, done }
}

async function answer(
  rt: Runtime,
  q: {
    chatId: string
    turn: SideTurn
    account: Account
    choice: ModelChoice
    prompts: Record<SideRead, string>
    /** ADR-0156: what the turn says it was answered from when a fork is no longer possible at the start. */
    excerpt: NonNullable<SideTurn['excerpt']>
    about: WholeAbout
    startedAt: number
    ctrl: AbortController
    again: () => Promise<void>
    lapsed?: () => void
  },
  on: (ev: SideEvent) => void,
  deps: SideDeps,
): Promise<SideTurn> {
  const st = store(rt)
  const { chatId, turn, account, ctrl } = q
  const answerer = answererOf(account.family)!
  const family = rt.families.get(account.family)!
  let whole: Answerer['whole']
  let text = ''
  let message: string | undefined
  let ended = false
  let cut = false
  let written = ''
  let firstTextMs: number | undefined
  let end: AnswerPart = {}
  const add = (part: AnswerPart) => {
    if (part.broke) {
      // WHY: ADR-0156: nothing of a run that could act is kept, also not on the screen.
      if (text) on({ type: 'delta', chat: chatId, turn: turn.id, at: 0, text: '' })
      text = ''
      return stopRun(ctrl, 'broke')
    }
    // WHY: A hook of the user can make the Host write its answer again; the last message is the answer.
    if (part.text && (ended || part.message !== message)) {
      text = ''
      ended = false
      cut = false
      message = part.message
    }
    if (part.ends) ended = true
    const all = part.text ? (part.whole && text ? `\n\n${part.text}` : part.text) : ''
    const piece = all.slice(0, MAX_ANSWER_CHARS - text.length)
    if (piece.length < all.length) cut = true
    if (piece) {
      firstTextMs ??= Date.now() - q.startedAt
      on({ type: 'delta', chat: chatId, turn: turn.id, at: text.length, text: piece })
      text += piece
    }
    if (part.done || part.error) end = part
    if (part.usage) end.usage = part.usage
  }
  const timeout = setTimeout(() => stopRun(ctrl, 'timeout'), deps.timeoutMs ?? ANSWER_TIMEOUT_MS)
  let flushing: Promise<void> | undefined
  const flush = async () => {
    if (await st.mustStop(chatId, turn.id)) stopRun(ctrl, 'stopped')
    if (written === text) return
    written = text
    await st.writeLive(chatId, { turn: turn.id, answer: text, ...(firstTextMs ? { firstTextMs } : {}) })
  }
  const tick = setInterval(() => {
    flushing ??= flush()
      .catch(() => {})
      .finally(() => {
        flushing = undefined
      })
  }, deps.flushMs ?? FLUSH_MS)
  let promptFile = ''
  let error: SideTurn['error']
  let launch: PreparedLaunch | undefined
  const interrupted = () => fail(INTERRUPTED.code, INTERRUPTED.message)
  const drop = async () => {
    await Promise.resolve(launch?.cleanup?.()).catch(() => {})
    launch = undefined
  }
  const startFrom = async (how: SideRead) => {
    whole = how === 'whole' ? answerer.whole : undefined
    const read = whole ? whole.reader() : answerer.part
    const prompt = q.prompts[how]
    if (!answerer.stdin) promptFile = await st.writePrompt(chatId, turn.id, prompt)
    const args = whole ? whole.args(q.about.transcript, q.choice) : answerer.args(q.choice, promptFile)
    const ready = await rt.prepareLaunch(account.ref, args, 'run', { sideAnswer: true })
    launch = ready
    const env: Env = { ...ready.env, ...answerer.env, SIDEBY_EVAL: '1' }
    for (const k of Object.keys(env)) if (INHERITED.test(k)) delete env[k]
    const cwd = await runFolder(rt)
    const start = () => {
      if (ctrl.signal.aborted) throw interrupted()
      return (deps.spawn ?? spawnAnswer)(
        {
          bin: ready.bin,
          args: ready.args,
          env,
          cwd,
          ...(answerer.stdin ? { input: prompt } : {}),
        },
        {
          signal: ctrl.signal,
          line: (l) => {
            if (ctrl.signal.aborted || !l.startsWith('{')) return
            let j: unknown
            try {
              j = JSON.parse(l)
            } catch {
              return
            }
            const part = read(j as Record<string, unknown>)
            if (part) add(part)
          },
        },
      )
    }
    const last = async () => {
      await q.again()
      if (!whole) return
      // WHY: ADR-0156: preparing takes time, and a fork that lapsed meanwhile pays for the whole conversation, or runs on a
      // version nobody tried.
      const now = await wholeState(rt, q.about, { bin: ready.bin, env })
      if (!now.can || now.model !== q.choice.model) throw LAPSED
    }
    return st.start(chatId, turn.id, last, start)
  }
  try {
    const started = await startFrom(turn.read ?? 'part').catch(async (err: unknown) => {
      if (err !== LAPSED) throw err
      await drop()
      q.lapsed?.()
      const real = { read: 'part' as const, excerpt: q.excerpt }
      Object.assign(turn, real)
      // WHY: ADR-0156: who reads the chat when this process is gone keeps what an excerpt answer wrote, and nothing of a fork.
      await st.update(
        chatId,
        (now) => now && { ...now, turns: now.turns.map((t) => (t.id === turn.id ? { ...t, ...real } : t)) },
      )
      return startFrom('part')
    })
    if (!started) {
      stopRun(ctrl, 'stopped')
      throw interrupted()
    }
    const r = await started.ended
    if (r.missing)
      error = {
        code: 'not-installed',
        message: `${family.title} is not installed; install it: ${installHint(family)}`,
        ...(family.installCommand ? { command: family.installCommand } : {}),
        url: family.installUrl,
      }
    else if (!end.done || !text.trim()) {
      const secrets = account.secretFile
        ? Object.values(await readSecretFile(account.secretFile, rt.env))
        : []
      const said = redactSecrets(end.error ?? r.stderr.trim().split('\n').slice(-3).join(' '), secrets)
      error = hostProblem(said, turn.accountLabel, family.title, account.ref)
      if (whole && error.code === 'host-failed') error = wholeFailed(family.title, 'did not answer', turn)
    } else if (cut || r.cut)
      error = whole
        ? wholeFailed(family.title, `wrote more than ${MAX_ANSWER_CHARS} characters`, turn)
        : {
            code: 'answer-cut',
            message: `The answer is over ${MAX_ANSWER_CHARS} characters, so its end is missing. Ask for a shorter one`,
          }
  } catch (err) {
    // WHY: A UserError says what to do (Network Guard, a paused account); anything else is named without its details.
    error =
      err instanceof UserError
        ? {
            code: err.code ?? 'refused',
            message: err.message,
            ...('choice' in err ? { choice: err.choice as SideChoice } : {}),
          }
        : {
            code: 'failed',
            message: `The answer could not be started (${(err as NodeJS.ErrnoException).code ?? 'unexpected error'}); ask again`,
          }
  } finally {
    clearTimeout(timeout)
    clearInterval(tick)
    await flushing
    if (promptFile) await rm(promptFile, { force: true }).catch(() => {})
    await drop()
  }
  const why = ctrl.signal.aborted ? (ctrl.signal.reason as StopReason) : undefined
  if (why === 'closed') error = INTERRUPTED
  if (why === 'broke') error = wholeFailed(family.title, 'did not refuse its tools as it should', turn)
  if (why === 'timeout')
    error = {
      code: 'timeout',
      message:
        'No complete answer after 5 minutes, so sideby stopped it. Ask again, or choose a faster account or model',
    }
  // WHY: ADR-0156: a fork that did not answer to the end keeps nothing, whatever ended it: not in the chat, not on the screen.
  if (whole && (error || why)) {
    if (text) on({ type: 'delta', chat: chatId, turn: turn.id, at: 0, text: '' })
    text = ''
    firstTextMs = undefined
  }
  let finished: SideTurn = {
    ...turn,
    status: why === 'stopped' ? 'stopped' : error ? 'failed' : 'done',
    answer: text,
    ...(firstTextMs === undefined ? {} : { firstTextMs }),
    totalMs: Date.now() - q.startedAt,
    ...(end.usage ? { usage: end.usage } : {}),
    ...(error && why !== 'stopped' ? { error } : {}),
  }
  const failed = await st.finish(chatId, finished)
  if (failed) {
    finished = {
      ...finished,
      status: 'failed',
      error: {
        code: 'not-saved',
        message: `sideby could not save this answer (${(failed as NodeJS.ErrnoException).code ?? (failed as Error).message}). Copy it now if you need it, then check that the disk has room`,
      },
    }
    await st.keepUnsaved(chatId, finished)
  }
  on({ type: 'end', chat: chatId, turn: finished })
  return finished
}

const LAPSED = Symbol('lapsed')

/** ADR-0156: names who was asked, so that asking again stays with that Account and model. */
const wholeFailed = (title: string, what: string, turn: SideTurn): NonNullable<SideTurn['error']> => ({
  code: WHOLE_FAILED,
  message: `${title} ${what} when it was asked from the whole conversation, so sideby kept nothing of it. Ask again from the last part of the conversation (\`--read part --account ${turn.account}${turn.model ? ` --model ${turn.model}` : ''}\`)`,
})

const gone = (id: string) =>
  fail('no-chat', `There is no side chat ${id}; run \`sideby sidechat list\` to see the ones kept`)

export async function getSide(rt: Runtime, id: string): Promise<SideChat> {
  const chat = isChatId(id) ? await store(rt).get(id) : undefined
  if (!chat) throw gone(id)
  return chat
}

export async function listSide(
  rt: Runtime,
  session?: { account: string; sessionId: string },
): Promise<SideChat[]> {
  return store(rt).list(session)
}

/** WHY: ADR-0150: `turn` is the question the user sees; when it is not the one being answered, nothing stops. */
export async function stopSide(
  rt: Runtime,
  id: string,
  turn?: string,
): Promise<{ stopped: true } | { stopped: false; chat: SideChat }> {
  const chat = isChatId(id) ? await store(rt).stop(id, turn) : undefined
  if (!chat) throw gone(id)
  return chat === 'stopped' ? { stopped: true } : { stopped: false, chat }
}

/** ADR-0155: whoever changes or deletes a conclusion names the revision they read; with none kept there is nothing to lose. */
const readKept = (chat: SideChat, rev: number | undefined): boolean =>
  rev === undefined ? !chat.kept : rev === chat.keptRev
const keptChanged = (id: string) =>
  fail(
    'kept-changed',
    `Nothing was changed: this side chat has a conclusion that is not the one you read. Look at it with \`sideby sidechat keep ${id}\`, which also says how to go on`,
  )

export async function removeSide(rt: Runtime, id: string, rev?: number): Promise<SideChat> {
  const chat = await store(rt).remove(id, (now) => readKept(now, rev))
  if (chat === 'gone') throw gone(id)
  if (chat === 'kept') throw keptChanged(id)
  stopRun(answering.get(id), 'stopped')
  return chat
}

/** ADR-0155: a conclusion as it is kept. Shown and saved go through this one, so a preview promises nothing saving refuses. */
export function keptWords(given: string): string {
  if (given.length > MAX_KEPT)
    throw fail('kept-too-long', `A conclusion has at most ${MAX_KEPT} characters; shorten it`)
  const text = given.trim()
  if (!text) throw fail('empty-conclusion', 'There is nothing to keep; write or choose something first')
  return text
}

/** ADR-0155: `text` is what the user saw and saved; without one the conclusion goes. `rev` is the one they read. */
export async function keepSide(
  rt: Runtime,
  id: string,
  kept?: { text: string; turns?: readonly string[] },
  rev?: number,
): Promise<SideChat> {
  const text = kept && keptWords(kept.text)
  const named: unknown = kept?.turns ?? []
  if (!isTexts(named)) throw fail('bad-value', 'The answers of a conclusion are a list of ids')
  // WHY: `update` makes the folder it works in; a chat that is not there must leave no trace.
  await getSide(rt, id)
  const chat = await store(rt).update(id, (now) => {
    if (!now) throw gone(id)
    if (!readKept(now, rev)) throw keptChanged(id)
    const { kept: _was, ...was } = now
    const rest = { ...was, keptRev: now.keptRev + 1 }
    if (!text) return rest
    const turns = named.filter((t) => now.turns.some((x) => x.id === t))
    return { ...rest, kept: { id: newId(4), text, turns, savedAt: new Date().toISOString() } }
  })
  return chat!
}

/** ADR-0155: `text` is there for the first reader, and for one who asks for it `again`. */
export interface SideTaken {
  chat: string
  title: string
  session: SideChat['session']
  savedAt: string
  taken: NonNullable<SideKept['taken']>
  already: boolean
  text?: string
}

/** ADR-0155: one that could not be read; it was not marked, so `command` still gets it. */
export interface SideRetry {
  chat: string
  title: string
  code: string
  error: string
  command: string
}

const nothingKept = (message: string, code = 'nothing-kept') => fail(code, message)

async function takeOne(rt: Runtime, id: string, again: boolean): Promise<SideTaken> {
  const sessionId = callerSession(rt.env)
  const account = callerAccount(rt.env)
  const accountLabel = account && accountLabels(rt, await rt.accounts()).get(account)
  const by = {
    at: new Date().toISOString(),
    ...(account ? { account } : {}),
    ...(accountLabel ? { accountLabel } : {}),
    ...(sessionId ? { sessionId } : {}),
  }
  let got: SideTaken | undefined
  await getSide(rt, id)
  // WHY: ADR-0155: looked at and marked in one hold of the chat's lock, so of two readers only one gets the text.
  await store(rt).update(id, (now) => {
    if (!now) throw gone(id)
    const { kept } = now
    if (!kept)
      throw nothingKept(
        `The side chat "${now.title}" has no conclusion to take. Its user keeps one with "Give to the session" in the Panel, or \`sideby sidechat keep ${id}\``,
      )
    const taken = kept.taken ?? by
    const { savedAt } = kept
    const { title, session } = now
    const already = Boolean(kept.taken)
    const text = !already || again ? { text: kept.text } : {}
    got = { chat: id, title, session, savedAt, taken, already, ...text }
    return kept.taken ? undefined : { ...now, keptRev: now.keptRev + 1, kept: { ...kept, taken } }
  })
  return got!
}

const takeRow = (c: SideChat) =>
  `  sideby sidechat take ${c.id}  "${c.title}" (about ${c.session.accountLabel}: ${c.session.title})`

/**
 * ADR-0155: without `chat`: what was kept from side chats about the session that runs the command. A session is its Account
 * and its id, since a record copied to another Account keeps the id.
 */
export async function takeSide(
  rt: Runtime,
  { chat, again = false }: { chat?: string; again?: boolean } = {},
): Promise<{ conclusions: SideTaken[]; retry: SideRetry[] }> {
  if (chat) return { conclusions: [await takeOne(rt, chat, again)], retry: [] }
  const all = (await listSide(rt)).filter((c) => c.kept)
  const newest = all.toSorted((a, b) => b.kept!.savedAt.localeCompare(a.kept!.savedAt))
  const sessionId = callerSession(rt.env)
  const account = callerAccount(rt.env)
  const mine = newest.filter(
    (c) => c.session.sessionId === sessionId && (!account || c.session.account === account),
  )
  if (new Set(mine.map((c) => c.session.account)).size > 1)
    throw nothingKept(
      `Conclusions were kept about sessions of this id in several accounts, and sideby cannot tell which account this one runs in. Add the side chat:\n${mine.map(takeRow).join('\n')}`,
      'which-chat',
    )
  const waiting = mine.filter((c) => !c.kept!.taken)
  const found = waiting.length ? waiting : mine.slice(0, 1)
  if (found.length) {
    const conclusions: SideTaken[] = []
    const retry: SideRetry[] = []
    let first: unknown
    // WHY: ADR-0155: each is marked by itself, so what one gave must not be lost to an error of another.
    for (const c of found)
      await takeOne(rt, c.id, again).then(
        (x) => conclusions.push(x),
        (err: unknown) => {
          first ??= err
          const known = err instanceof UserError
          retry.push({
            chat: c.id,
            title: c.title,
            code: (known && err.code) || 'failed',
            error: known
              ? err.message
              : `This conclusion could not be read (${(err as NodeJS.ErrnoException).code ?? 'unexpected error'}); try again`,
            command: `sideby sidechat take ${c.id}`,
          })
        },
      )
    if (!conclusions.length) throw first
    return { conclusions, retry }
  }
  const others = newest.filter((c) => !c.kept!.taken).slice(0, 5)
  if (!others.length)
    throw nothingKept(
      'No side chat has a conclusion waiting. Its user keeps one with "Give to the session" in the Panel, or `sideby sidechat keep <chat>`',
    )
  throw nothingKept(
    `${sessionId ? 'No conclusion was kept about this session' : 'sideby cannot tell which session asks'}. Waiting, by side chat:\n${others.map(takeRow).join('\n')}\nTake one only when it is the one the user means`,
    'which-chat',
  )
}

export function closeSide(): void {
  for (const c of running) stopRun(c, 'closed')
}

export interface SideAccount {
  ref: string
  label: string
  family: string
  familyTitle: string
  canAnswer: boolean
  why?: string
  code?: 'not-signed-in' | 'no-safe-way' | 'api-unsupported'
  /** WHY: ADR-0150: what to run so that it can answer, where one command does it. */
  command?: string
  /** WHY: ADR-0150: it uses its own key and address, so the text goes to the service set up there. */
  api?: true
  usedPercent?: number
  /** WHY: Only while a window is used up: when the Account can be used again. */
  fullUntil?: string
  model?: string
  effort?: string
}

export interface SideAccounts {
  accounts: SideAccount[]
  /** WHY: ADR-0150: only with `for`: the service that sees the session already. */
  source?: SideSource
  /** WHY: ADR-0150: who answers unasked: always of the same service as the session. */
  next?: string
  reason?: { code: string; message: string }
  /** ADR-0156: only with `session`: whether a fork can answer now, and how much is read when the user does not say. */
  whole?: SideWhole
  read?: SideRead
}

/** WHY: ADR-0150: `for` is the session's Account. Without it the answer is as for a subscription Account of `family`. */
export async function sideAccounts(
  rt: Runtime,
  about: { family?: string; for?: string; session?: string } = {},
  deps: Pick<SideDeps, 'live' | 'procs'> = {},
): Promise<SideAccounts> {
  const { session } = about
  const target = session ? await sideTarget(rt, session, about.for, deps).catch(() => undefined) : undefined
  const source = about.for ? await sourceOf(rt, about.for) : undefined
  const [all, prefs] = await Promise.all([rt.accounts(), store(rt).prefs()])
  const labels = accountLabels(rt, all)
  const dis = rt.disabled()
  const now = rt.readContext().now
  const accounts = await Promise.all(
    all
      .filter((a) => !isAccountDisabled(a, dis))
      .map(async (a): Promise<SideAccount> => {
        const f = rt.families.get(a.family)!
        const base = {
          ref: a.ref,
          label: labels.get(a.ref) ?? a.ref,
          family: a.family,
          familyTitle: f.title,
          ...(a.kind === 'api' ? { api: true as const } : {}),
        }
        const never = cannotAnswer(a)
        if (never)
          return {
            ...base,
            canAnswer: false,
            why: never,
            code: answererOf(a.family) ? 'api-unsupported' : 'no-safe-way',
          }
        if (a.kind !== 'api' && (await rt.status(a)).login === 'logged-out')
          return {
            ...base,
            canAnswer: false,
            why: 'not signed in',
            code: 'not-signed-in',
            command: `sideby login ${a.ref}`,
          }
        const quota =
          a.kind === 'api' ? undefined : await rt.quota(a, { fetch: 'never' }).catch(() => undefined)
        const used = (openWindows(quota, now) ?? []).map((w) => w.usedPercent)
        const full = fullWindows(quota, now).map((w) => Date.parse(w.resetsAt))
        const until = full.length ? Math.max(...full) : Number.NaN
        return {
          ...base,
          canAnswer: true,
          ...(used.length ? { usedPercent: Math.round(Math.max(...used)) } : {}),
          ...(Number.isFinite(until) ? { fullUntil: new Date(until).toISOString() } : {}),
          ...(await shownChoice(rt, a, await choiceFor(rt, a, prefs, {}))),
        }
      }),
  )
  const whole = target && (await wholeState(rt, target))
  const read: SideRead | undefined = whole && (whole.can ? readUnasked(prefs, whole.account) : 'part')
  const got = { accounts, ...(source ? { source } : {}), ...(whole ? { whole, read } : {}) }
  const service = source ?? { ref: '', family: about.family || 'claude', api: false, known: true }
  try {
    return { ...got, next: (await pickAnswerer(rt, service, undefined, prefs)).ref }
  } catch (err) {
    if (!(err instanceof UserError)) throw err
    return { ...got, reason: { code: err.code ?? 'failed', message: err.message } }
  }
}

export interface SideModels {
  account: string
  models: SideModel[]
  efforts: string[]
  model?: string
  effort?: string
  /** WHY: ADR-0150: with a model there is no effort to choose: its name says it. */
  effortInModel?: true
  problem?: string
}

const modelsMemo = new Map<string, { at: number; models: SideModel[] }>()

export async function sideModels(rt: Runtime, ref: string, signal?: AbortSignal): Promise<SideModels> {
  const a = await rt.resolve(ref)
  const answerer = answererOf(a.family)
  const why = cannotAnswer(a)
  if (!answerer || why) throw fail('cannot-answer', `${a.ref} cannot answer: ${why}`)
  const f = rt.families.get(a.family)!
  const base = {
    account: a.ref,
    efforts: a.kind === 'api' ? [] : [...answerer.efforts],
    ...(a.kind !== 'api' && answerer.effortInModel ? { effortInModel: true as const } : {}),
    ...(await shownChoice(rt, a, await choiceFor(rt, a, await store(rt).prefs(), {}))),
  }
  if (a.kind === 'api') return { ...base, models: base.model ? [{ id: base.model }] : [] }
  if (!answerer.listModels) return { ...base, models: answerer.models.map((id) => ({ id })) }
  const key = `${rt.paths.stateDir}\0${a.ref}`
  const hit = modelsMemo.get(key)
  if (hit && Date.now() - hit.at < MODELS_FRESH_MS) return { ...base, models: hit.models }
  if (!(await which(f.bin, rt.env)))
    return { ...base, models: [], problem: `${f.title} is not installed; install it: ${installHint(f)}` }
  const env = accountEnv(f, a, rt.env)
  for (const k of Object.keys(env)) if (INHERITED.test(k)) delete env[k]
  const cwd = await runFolder(rt)
  const args = [...(a.isMain ? [] : (f.selectArgs?.(a) ?? [])), ...answerer.listModels.args]
  const out = await new Promise<string | undefined>((resolve) => {
    execFile(
      f.bin,
      args,
      { cwd, env: env as NodeJS.ProcessEnv, timeout: 15_000, signal, maxBuffer: 32 * 1024 * 1024 },
      (err, stdout) => resolve(err ? undefined : stdout),
    )
  })
  let models: SideModel[] = []
  try {
    if (out) models = answerer.listModels.parse(out).filter((m) => MODEL_NAME.test(m.id))
  } catch {}
  if (!models.length)
    return {
      ...base,
      models,
      problem: `${f.title} did not list its models; type a name, or leave it as it is`,
    }
  modelsMemo.set(key, { at: Date.now(), models })
  return { ...base, models }
}
