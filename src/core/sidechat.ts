// WHY: ADR-0150, spec §3.64. Side chats: a question about a session, answered by a headless run of one of the user's own
// Hosts from that session's record. The process that asks runs the Host and writes the answer; any other reads it.
import { execFile, spawn } from 'node:child_process'
import { realpath, rm, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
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
  recordFolder,
  recordsNamed,
  type SideImage,
  type SideModel,
  type SideStage,
  sessionChoice,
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
import type { EgressAhead } from './network.ts'
import { redactSecrets } from './probe.ts'
import { openWindows } from './quota-levels.ts'
import { readSecretFile } from './secret-file.ts'
import { selectSession } from './session-select.ts'
import { MAX_DRAFTS_PER_SESSION, SideDrafts, type StoredDraft } from './sidechat-drafts.ts'
import { buildExcerpt, fitTexts, type PromptFiles, sidePrompt, wholePrompt } from './sidechat-excerpt.ts'
import {
  attachedName,
  isImage,
  MAX_FILES,
  type SideClaim,
  type SideFile,
  SideFiles,
} from './sidechat-files.ts'
import {
  MAX_SKILLS,
  type SidePlace,
  type SideProjectFiles,
  type SideSkills,
  sideFiles,
  sideSkills,
  skillMethod,
  takeProjectFile,
} from './sidechat-sources.ts'
import {
  chatTitle,
  INTERRUPTED,
  isChatId,
  newId,
  type SideChat,
  type SideChoice,
  SidechatStore,
  type SideKept,
  type SidePin,
  type SidePrefs,
  type SideRead,
  type SideTurn,
} from './sidechat-store.ts'

export type { SideFile } from './sidechat-files.ts'
export type { SideProjectFiles, SideSkills } from './sidechat-sources.ts'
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
// WHY: ADR-0129: an answer to Orca's panel has at most 1 MiB, and base64 adds a third.
const FILE_READ = 512 * 1024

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
  /** ADR-0161: a pin does not count for this question; remembered, it goes. */
  follow?: boolean
  /** ADR-0161: attached files, by the id `attachSide` gave; the name is what the user sees. */
  files?: readonly { id: string; name: string }[]
  /** ADR-0165: the skill the user chose for this question, by the name `sideSessionSkills` gives; never a path or a text. */
  skills?: readonly { name: string }[]
  /** ADR-0165: the draft this question was sent from (`saveSideDraft`); it goes once the question is taken. */
  draft?: string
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
  /**
   * WHY: The answer is what it was up to `at`, then `text`: an `at` below the end takes back what was written after it.
   * ADR-0165: with a `stage` nothing of it changed, `text` is '' and no text came yet.
   */
  | { type: 'delta'; chat: string; turn: string; at: number; text: string; stage?: SideStage }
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

const targetOf = (s: LiveSession): FoundSide | undefined =>
  s.transcript
    ? {
        target: {
          account: s.account,
          accountLabel: s.accountLabel,
          family: s.family,
          sessionId: s.sessionId,
          title: s.title,
          transcript: s.transcript,
          busy: s.status === 'busy',
        },
        ...(s.cwd ? { cwd: s.cwd } : {}),
      }
    : undefined

/** ADR-0150: `typed`: the user typed this id, so it may be the start of one, or an Account; any other is that very one. */
export interface TargetOptions {
  typed?: boolean
  live?: readonly LiveSession[]
  procs?: LiveSessionDeps
}

export const sideTarget = async (
  rt: Runtime,
  id: string,
  account: string | undefined,
  opts: TargetOptions = {},
): Promise<SideTarget> => (await findSide(rt, id, account, opts)).target

type FoundSide = { target: SideTarget; cwd?: string }

/** ADR-0165: a session that ended may be known by its record alone, which then says where it worked. */
async function placeOf(rt: Runtime, { target, cwd }: FoundSide): Promise<SidePlace> {
  const { account, family, sessionId, transcript } = target
  const a = cwd ? undefined : (await rt.accounts()).find((x) => x.ref === account)
  const dir = cwd ?? (a && (await recordFolder(a, sessionId, transcript)))
  return { account, family, ...(dir ? { cwd: dir } : {}) }
}

async function findSide(
  rt: Runtime,
  id: string,
  account: string | undefined,
  { typed = false, live, procs }: TargetOptions = {},
): Promise<FoundSide> {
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
  type Found = { account: string; sessionId: string; path: string; title: string; cwd?: string }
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
    target: {
      account: a.ref,
      accountLabel: accountLabels(rt, accounts).get(a.ref) ?? a.ref,
      family: a.family,
      sessionId: hit.sessionId,
      title: hit.title,
      transcript: hit.path,
      busy: false,
    },
    ...(hit.cwd ? { cwd: hit.cwd } : {}),
  }
}

export interface SideAbout {
  session: string
  sessionAccount?: string
}
type SeenLive = Pick<SideDeps, 'live' | 'procs'>

/** ADR-0165: the session asked about, by its id and Account as sideby gave them. */
const placeAt = async (rt: Runtime, about: SideAbout, deps: SeenLive) =>
  placeOf(rt, await findSide(rt, about.session, about.sessionAccount, deps))

/** ADR-0165: the skills the user can choose from for a question about this session. */
export async function sideSessionSkills(
  rt: Runtime,
  about: SideAbout,
  deps: SeenLive = {},
): Promise<SideSkills> {
  // WHY: its Account may be gone; that is no error, there is only nothing to choose from.
  if (about.sessionAccount && !(await rt.accounts()).some((a) => a.ref === about.sessionAccount))
    return { known: false, skills: [] }
  return sideSkills(rt, await placeAt(rt, about, deps))
}

/** ADR-0165: at most 20 files of the session's project that fit `q`. */
export const sideSessionFiles = async (
  rt: Runtime,
  about: SideAbout & { q?: string },
  deps: SeenLive = {},
): Promise<SideProjectFiles> => sideFiles(rt, await placeAt(rt, about, deps), about.q)

/** ADR-0165: one of them as an attached file, known by its path inside the project. */
export async function attachSidePath(
  rt: Runtime,
  about: SideAbout & { path: string },
  deps: SeenLive = {},
): Promise<Required<SidePiece>> {
  const file = await takeProjectFile(rt, await placeAt(rt, about, deps), about.path)
  return { id: file.id, size: file.size, file }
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

/**
 * ADR-0161: what an Account is asked with when nobody chose a model: the session's own (`own`) where the same service
 * answers, else the defaults.
 */
async function baseChoice(
  rt: Runtime,
  a: Account,
  source?: Service,
  own: ModelChoice = {},
): Promise<ModelChoice> {
  // WHY: an API Account's vendor may know neither the alias nor the effort; its Secret File names the model.
  if (a.kind === 'api') return {}
  const base = await defaultChoice(rt, a)
  return source && own.model && sameService(a, source) ? { ...base, ...own } : base
}

/** WHY: ADR-0161: the session's effort goes with its model; another model starts from the default. An effort of '' is none. */
function pickedChoice(a: Account, base: ModelChoice, pick: ModelChoice): ModelChoice {
  if (a.kind === 'api') return {}
  const { defaults, effortInModel } = answererOf(a.family)!
  const model = pick.model ?? base.model
  const effort =
    model && effortInModel
      ? undefined
      : (pick.effort ?? (model === base.model ? base.effort : defaults.effort))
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

const serviceOf = (a: Account): string => serviceName({ ...a, api: a.kind === 'api', known: true })

const fullWindows = (quota: QuotaResult | undefined, now: Date) =>
  (openWindows(quota, now) ?? []).filter((w) => w.usedPercent >= 100)

async function answerState(rt: Runtime, a: Account): Promise<'usable' | 'full' | 'signed-out'> {
  if (a.kind === 'api') return 'usable'
  if ((await rt.status(a)).login === 'logged-out') return 'signed-out'
  const quota = await rt.quota(a, { fetch: 'never' }).catch(() => undefined)
  return fullWindows(quota, rt.readContext().now).length ? 'full' : 'usable'
}

/** ADR-0161: who the user wants to answer about sessions of this service, while that Account can and is what it was. */
async function pinFor(
  rt: Runtime,
  prefs: SidePrefs,
  source: Service,
): Promise<{ a: Account; pin: SidePin } | undefined> {
  const pin = prefs.pins?.[serviceName(source)]
  if (!pin || !usableChoice(pin)) return undefined
  const a = (await rt.accounts()).find((x) => x.ref === pin.account)
  if (!a || isAccountDisabled(a, rt.disabled()) || cannotAnswer(a) || serviceOf(a) !== pin.service)
    return undefined
  if ((await answerState(rt, a)) !== 'usable') return undefined
  const { effort: _said, ...plain } = pin
  return { a, pin: pin.model && answererOf(a.family)!.effortInModel ? plain : pin }
}

async function pickAnswerer(rt: Runtime, source: Service, named?: string): Promise<Account> {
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
  const state = (a: Account) => answerState(rt, a)
  const mine = all.filter((a) => sameService(a, source))
  // WHY: ADR-0161: the session's own Account has read it already, so it answers first.
  const own = mine.find((a) => a.ref === source.ref)
  const known = own && (own.kind === 'api' || (await rt.status(own)).login === 'logged-in')
  if (known && (await state(own)) === 'usable') return own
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
  service: serviceOf(a),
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
    // WHY: ADR-0165: a skill makes a model try tools until its turns are used up, which says nothing about forks either.
    .filter((x) => x.status === 'done' || (x.error?.code === WHOLE_FAILED && (!x.skills || x.error.broke)))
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

export interface Asked {
  chat: SideChat
  turn: SideTurn
  done: Promise<SideTurn>
}

const isTexts = (v: unknown): v is readonly string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string')

const isAttached = (v: unknown): v is readonly { id: string; name: string }[] =>
  Array.isArray(v) && v.every((x) => typeof x?.id === 'string' && typeof x.name === 'string')

const isNames = (v: unknown): v is readonly { name: string }[] =>
  Array.isArray(v) && v.every((x) => typeof x?.name === 'string' && x.name !== '')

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
  const files: unknown = input.files ?? []
  if (!isAttached(files)) throw fail('bad-value', 'Files are a list of an id and a name each')
  if (files.length > MAX_FILES) throw tooMany()
  const skills: unknown = input.skills ?? []
  if (!isNames(skills)) throw fail('bad-value', 'Skills are a list of a name each')
  if (skills.length > MAX_SKILLS)
    throw fail('too-many-skills', 'A question takes one skill; leave the others out')
  if (input.draft !== undefined && !isChatId(input.draft))
    throw fail('bad-value', 'A draft is named by the id sideby gave it')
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
  const about = await findSide(rt, id, before?.session.account ?? input.sessionAccount, {
    typed: !before && input.typed === true,
    ...(deps.live ? { live: deps.live } : {}),
    ...(deps.procs ? { procs: deps.procs } : {}),
  })
  const { target } = about
  const chosen = input.skills?.[0]?.name
  // WHY: spec §3.64 item 23: who answers is what the user saw, or the question is refused, so its network check can begin
  // beside the record. Never for a skill that is not there, and never twice: any other Account is refused by `asSeen`.
  const seen = input.expect?.account
  const ready = async () => {
    const method = chosen === undefined ? undefined : await skillMethod(rt, await placeOf(rt, about), chosen)
    const sure = seen && (!input.account || input.account === seen) && !ctrl.signal.aborted
    return { method, early: sure ? rt.egressAhead?.(seen) : undefined }
  }
  const [record, prefs, { method, early }] = await Promise.all([readRecord(rt, target), st.prefs(), ready()])
  // WHY: ADR-0150: a record found by its name has no title yet; its first request is what Session History shows too.
  target.title ||=
    before?.session.title ||
    titleFromText(record.first ?? record.entries.flatMap((e) => (e.kind === 'user' ? [e.text] : []))[0] ?? '')
  const source = await sourceOf(rt, target.account)
  const named = input.account ? (await rt.resolve(input.account)).ref : undefined
  const chose = Boolean(input.account || input.model || input.effort)
  const own = await sessionChoice(target.family, target.transcript).catch(() => ({}))
  const held = input.follow ? undefined : await pinFor(rt, prefs, source)
  const pin = held && (named ?? held.a.ref) === held.a.ref ? held : undefined
  const account = pin?.a ?? (await pickAnswerer(rt, source, named))
  const base = await baseChoice(rt, account, source, own)
  const given = {
    ...(input.model ? { model: input.model } : {}),
    ...(input.effort === undefined ? {} : { effort: input.effort }),
  }
  const pick = input.model ? given : { model: pin?.pin.model, effort: pin?.pin.effort, ...given }
  const choice = pickedChoice(account, base, pick)
  // WHY: ADR-0156: a fork is only cheap with the session's own Account and model; whoever else answers reads the last part.
  const whole =
    (input.read ?? prefs.read ?? 'whole') === 'whole' && account.ref === target.account
      ? await wholeState(rt, target)
      : undefined
  const read: SideRead = whole?.can && choice.model === whole.model ? 'whole' : 'part'
  if (input.effort && choice.model && !choice.effort && answererOf(account.family)?.effortInModel)
    throw effortSaid(account, choice.model)
  const shown = await shownChoice(rt, account, choice)
  const now = choiceNow(account, source, shown, read)
  asSeen(input.expect, now)
  // WHY: ADR-0150: files another process may change say all of this, and saving a choice or preparing a launch takes time.
  const again = async () => {
    const a = await rt.resolve(account.ref)
    // WHY: ADR-0161: the session may have changed its model since; one who saw what answers must not get the old one, and
    // one who did not say what they saw is answered as it was when they asked.
    const newer = !input.expect ? own : await sessionChoice(target.family, target.transcript).catch(() => own)
    const next = await shownChoice(rt, a, pickedChoice(a, await baseChoice(rt, a, source, newer), pick))
    asSeen(now, choiceNow(a, await sourceOf(rt, target.account), next, read))
  }
  if (account.kind === 'api' && (input.model || input.effort)) throw ownModel(account)
  goOn()
  const egress = early ?? rt.egressAhead?.(account.ref)
  const files = new SideFiles(rt.paths.stateDir)
  const attached = await files.look(input.files ?? [], before?.id)
  const { pictures } = answererOf(account.family)!
  if (!pictures && attached.some((f) => isImage(f.type)))
    throw fail(
      'no-images',
      `${rt.families.get(account.family)!.title} cannot take pictures in a side question. Choose another account to answer, or leave the picture out`,
    )
  const keepRead = input.read && (input.rememberRead ?? input.remember !== false)
  const keepWho = input.remember !== false && (chose || input.follow)
  if (keepWho || keepRead)
    await st.updatePrefs((now) => {
      goOn()
      const kept = keepRead ? withRead(now, input.read!) : now
      return keepWho
        ? withPin(
            kept,
            source,
            chose ? { a: account, ...(input.model ? {} : pin?.pin), ...given } : undefined,
          )
        : kept
    })
  const excerpt = buildExcerpt(record.entries, [question, ...quotes].join('\n'), record.first)
  const prompts = { whole: '', part: '' }
  const askedAt = new Date(startedAt).toISOString()
  const { text: _text, ...from } = excerpt
  const turn: SideTurn = {
    id: newId(4),
    question,
    ...(quotes.length ? { quotes: [...quotes] } : {}),
    ...(attached.length ? { files: attached } : {}),
    ...(method ? { skills: [{ name: method.name, ...(method.cut ? { cut: true as const } : {}) }] } : {}),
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
  let images: SideImage[] = []
  const taken: SideClaim[] = []
  const begin = async (now: SideChat | undefined): Promise<SideChat> => {
    goOn()
    if (now?.turns.at(-1)?.status === 'answering')
      throw fail('busy', 'This side chat is still answering; wait for it, stop it, or start another one')
    if (before && !now) throw gone(chatId)
    await again()
    // WHY: ADR-0150: from the chat as the lock holds it: another question may have been answered meanwhile.
    const { busy, title } = target
    const earlier = (now?.turns ?? []).filter((t) => t.status === 'done')
    await files.claim(attached, chatId, taken)
    const given = await promptFiles(files, chatId, attached, earlier, Boolean(pictures))
    images = given.images
    if (given.files.unseen.length) turn.unseen = given.files.unseen
    if (given.cut.length) turn.cut = given.cut
    const same = { question, quotes, busy, earlier, files: given.files, ...(method ? { method } : {}) }
    prompts.whole = wholePrompt({ ...same, running: excerpt.running })
    prompts.part = sidePrompt({ ...same, excerpt, title })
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
  const chat = (await st
    .update(chatId, begin, ANSWER_BYTES, () => files.release(taken))
    .catch(async (err: unknown) => {
      await st.clearLive(chatId, turn.id).catch(() => {})
      throw err
    }))!
  if (!before) void st.prune(session).catch(() => {})
  answering.set(chatId, ctrl)
  // WHY: ADR-0165: a partial text saved while the user typed goes too, but not one that is about something newer.
  const inBox = [question, quotes, attached.map((f) => f.id), input.skills?.map((s) => s.name) ?? []]
  const undrafted = st
    .takeDraft(
      { session, ...(before ? { chat: chatId } : {}), ...(input.draft ? { named: input.draft } : {}) },
      (d) =>
        (input.draft !== undefined && Date.parse(d.savedAt) <= startedAt) ||
        isDeepStrictEqual(inBox, [
          d.question.trim(),
          (d.quotes ?? []).map((q) => sideQuote(q).text).filter(Boolean),
          (d.files ?? []).map((f) => f.id),
          (d.skills ?? []).map((s) => s.name),
        ]),
    )
    .catch(() => {})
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
      images,
      excerpt: from,
      startedAt,
      ctrl,
      again,
      about: target,
      ...(egress ? { egress } : {}),
      ...lapse,
    },
    on,
    deps,
  ).finally(() => {
    if (answering.get(chatId) === ctrl) answering.delete(chatId)
  })
  // WHY: ADR-0165: a list read right after this must not show the draft; the Host need not wait for that.
  done.catch(() => {})
  await undrafted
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
    images: readonly SideImage[]
    /** ADR-0156: what the turn says it was answered from when a fork is no longer possible at the start. */
    excerpt: NonNullable<SideTurn['excerpt']>
    about: WholeAbout
    egress?: EgressAhead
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
  let stage: SideStage = 'starting'
  const say = (next: SideStage) => {
    stage = next
    on({ type: 'delta', chat: chatId, turn: turn.id, at: 0, text: '', stage })
  }
  /** ADR-0165: only forward, and nothing once there is text. */
  const reach = (next: SideStage | undefined) => {
    if (next && firstTextMs === undefined && STAGES.indexOf(next) > STAGES.indexOf(stage)) say(next)
  }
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
    const pictures = q.images.length ? answerer.pictures : undefined
    const prompt = pictures?.prompt?.(q.prompts[how], q.images) ?? q.prompts[how]
    if (!answerer.stdin)
      promptFile = await st.writePrompt(chatId, turn.id, prompt, pictures?.prompt ? 'json' : 'txt')
    const [first, ...rest] = whole
      ? whole.args(q.about.transcript, q.choice)
      : answerer.args(q.choice, promptFile)
    const args = [first!, ...(pictures?.args(q.images) ?? []), ...rest]
    const ready = await rt.prepareLaunch(account.ref, args, 'run', {
      sideAnswer: true,
      ...(q.egress ? { egress: q.egress } : {}),
    })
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
            // WHY: ADR-0165: a fork says by itself when its hooks reported; before that nothing of it is told.
            if (!whole && !part?.text && !part?.done && !part?.error) reach('waiting')
            reach(part?.stage)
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
      say('starting')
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
  if (why === 'broke')
    error = { ...wholeFailed(family.title, 'did not refuse its tools as it should', turn), broke: true }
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
const STAGES: readonly SideStage[] = ['starting', 'waiting', 'thinking']

/** ADR-0161: the files of this question, then those of earlier ones, newest first, inside the limits of one question. */
async function promptFiles(
  files: SideFiles,
  chat: string,
  now: readonly SideFile[],
  earlier: readonly SideTurn[],
  canSee: boolean,
): Promise<{ images: SideImage[]; files: PromptFiles & { unseen: string[] }; cut: string[] }> {
  const old = [...earlier].reverse().flatMap((t) => t.files ?? [])
  const fresh = new Set(now.map((f) => f.id))
  const all = [...now, ...old.filter((f, i) => !fresh.has(f.id) && old.findIndex((x) => x.id === f.id) === i)]
  const got = await files.read(all.filter((f) => canSee || !isImage(f.type)).slice(0, MAX_FILES), chat)
  if (now.some((f) => !got.some((x) => x.file === f)))
    throw fail('file-gone', 'An attached file is not there any more; attach it again')
  const told = (f: SideFile) => ({ name: f.name, ...(fresh.has(f.id) ? {} : { earlier: true }) })
  const images = got.filter((x) => isImage(x.type))
  const fit = fitTexts(
    got.filter((x) => !isImage(x.type)).map((x) => ({ ...told(x.file), text: x.data.toString('utf8') })),
  )
  return {
    images,
    cut: fit.cut,
    files: {
      texts: fit.texts,
      pictures: images.map((x) => told(x.file)),
      unseen: [...all.filter((f) => !got.some((x) => x.file === f)).map((f) => f.name), ...fit.out],
    },
  }
}

const withRead = ({ read: _was, ...prefs }: SidePrefs, read: SideRead): SidePrefs =>
  read === 'part' ? { ...prefs, read } : prefs

/** ADR-0161: only what the user chose is kept: a pin without a model goes on following the session's. */
function withPin(prefs: SidePrefs, source: Service, pick?: ModelChoice & { a: Account }): SidePrefs {
  const { [serviceName(source)]: _was, ...pins } = prefs.pins ?? {}
  if (!pick) return { ...prefs, pins }
  const { a, model, effort } = pick
  const pin: SidePin = {
    account: a.ref,
    service: serviceOf(a),
    ...(model && a.kind !== 'api' ? { model } : {}),
    ...(effort === undefined || a.kind === 'api' ? {} : { effort }),
  }
  return { ...prefs, pins: { ...pins, [serviceName(source)]: pin } }
}

/** ADR-0161: a choice is kept when it is made. `for` is the Account of the session; without `account` its session is followed. */
export async function chooseSide(
  rt: Runtime,
  input: {
    for: string
    follow?: boolean
    account?: string
    model?: string
    effort?: string
    read?: SideRead
  },
): Promise<{ pin?: SidePin; read?: 'part' }> {
  checkChoice(input)
  const source = await sourceOf(rt, input.for)
  const a = input.account ? await rt.resolve(input.account) : undefined
  if (!a && (input.model || input.effort))
    throw fail('bad-value', 'Name the account together with its model and effort')
  if (!a && !input.follow && !input.read)
    throw fail('bad-value', 'Choose an account to answer, or `--follow` to follow the session')
  const why = a && cannotAnswer(a)
  if (why) throw fail('cannot-answer', `${a.ref} cannot answer: ${why}`)
  if (a?.kind === 'api' && (input.model || input.effort)) throw ownModel(a)
  if (a && input.model && input.effort && answererOf(a.family)!.effortInModel)
    throw effortSaid(a, input.model)
  let now: SidePrefs = {}
  await store(rt).updatePrefs((was) => {
    const kept = input.read ? withRead(was, input.read) : was
    now =
      a || input.follow ? withPin(kept, source, a && { a, model: input.model, effort: input.effort }) : kept
    return now
  })
  const pin = now.pins?.[serviceName(source)]
  return { ...(pin ? { pin } : {}), ...(now.read ? { read: now.read } : {}) }
}

const effortSaid = (a: Account, model: string) =>
  fail(
    'bad-value',
    `The name of the model ${model} already says its effort; choose another of \`sideby sidechat models ${a.ref}\`, and give no effort`,
  )

const tooMany = () => fail('too-many-files', `A question takes at most ${MAX_FILES} files; leave some out`)

const ownModel = (a: Account) =>
  fail(
    'bad-value',
    `${a.ref} is an API account and always uses the model in its own settings; choose it without a model and effort`,
  )

export type SidePiece = { id: string; size: number; file?: SideFile }
/** ADR-0161: a file on its way to a question, piece by piece: Orca and the web Panel carry 64 KiB at once. */
export async function attachSide(
  rt: Runtime,
  input: { id?: string; at?: number; data: string; name: string; last?: boolean },
): Promise<SidePiece> {
  const { id = newId(), at = 0, name } = input
  if (typeof input.data !== 'string' || typeof name !== 'string' || !name)
    throw fail('bad-value', 'A piece of a file has `data` (base64) and a `name`')
  const data = Buffer.from(input.data, 'base64')
  const file = await new SideFiles(rt.paths.stateDir).piece(id, at, data, name, input.last === true)
  return { id, size: at + data.length, ...(file ? { file } : {}) }
}

/** ADR-0161: all of them, or none is kept. */
export async function takeSideFiles(rt: Runtime, paths: readonly string[]): Promise<SideFile[]> {
  if (paths.length > MAX_FILES) throw tooMany()
  const got: SideFile[] = []
  try {
    for (const path of paths) got.push(await new SideFiles(rt.paths.stateDir).take(newId(), path))
    return got
  } catch (err) {
    for (const f of got) await detachSide(rt, f.id)
    throw err
  }
}

/** ADR-0161: only for a click of the user; `cancelled` when they selected nothing. */
export async function captureSide(rt: Runtime): Promise<{ file: SideFile } | { cancelled: true }> {
  const file = await new SideFiles(rt.paths.stateDir).capture(newId())
  return file ? { file } : { cancelled: true }
}

/** ADR-0161: a file that was not sent goes at once when the user takes it out. */
export const detachSide = (rt: Runtime, id: string): Promise<void> =>
  new SideFiles(rt.paths.stateDir).drop({ id })

export const MAX_DRAFT = 12_000

/** ADR-0165: a question typed and not sent, as the user finds it again. */
export interface SideDraft {
  id: string
  /** ADR-0165: absent for a side chat not asked yet. */
  chat?: string
  question: string
  quotes?: string[]
  files?: SideFile[]
  /** ADR-0165: the names of attached files that are not there any more. */
  lost?: string[]
  skills?: { name: string }[]
  savedAt: string
}

export interface SideDraftInput {
  id?: string
  chat?: string
  session?: string
  sessionAccount?: string
  question: string
  quotes?: readonly string[]
  files?: readonly { id: string; name: string }[]
  skills?: readonly { name: string }[]
}

/** ADR-0165: all of what is in the box, as it stands; with nothing in it the draft goes. */
export async function saveSideDraft(
  rt: Runtime,
  input: SideDraftInput,
): Promise<{ id?: string; kept: boolean }> {
  const bad = (what: string) => fail('bad-value', `This draft was not kept: ${what}`)
  const { question, quotes = [], files = [], skills = [], chat } = input
  if (typeof question !== 'string') throw bad('its question is a text')
  if (question.length > MAX_DRAFT)
    throw fail(
      'draft-too-long',
      `A text over ${MAX_DRAFT} characters is not kept until it is sent; shorten it. What was kept before stays`,
    )
  if (!isTexts(quotes) || quotes.length > MAX_QUOTES || quotes.some((q) => q.length > MAX_QUOTE))
    throw bad(`it quotes at most ${MAX_QUOTES} texts of ${MAX_QUOTE} characters`)
  if (!isAttached(files) || files.length > MAX_FILES || !files.every((f) => isChatId(f.id)))
    throw bad(`its files are at most ${MAX_FILES}, with an id and a name each`)
  if (!isNames(skills) || skills.length > MAX_SKILLS) throw bad('it names at most one skill')
  if (chat !== undefined && !isChatId(chat)) throw gone(chat)
  if (input.id !== undefined && !isChatId(input.id)) throw bad('its id is not one sideby gave')
  const st = store(rt)
  const given = chat ?? input.id
  if (!question.trim() && !quotes.length && !files.length && !skills.length) {
    if (given) await st.clearDraft(given)
    return { ...(given ? { id: given } : {}), kept: false }
  }
  const [account, sessionId] = [input.sessionAccount, input.session]
  if (!account || !sessionId) throw bad('it needs the session it is about, and its account')
  const id = given ?? newId()
  const draft: StoredDraft = {
    id,
    ...(chat ? { chat } : {}),
    session: { account, sessionId },
    question,
    ...(quotes.length ? { quotes: [...quotes] } : {}),
    ...(files.length ? { files: files.map((f) => ({ id: f.id, name: attachedName(f) })) } : {}),
    ...(skills.length ? { skills: skills.map((s) => ({ name: s.name.slice(0, 200) })) } : {}),
    savedAt: new Date().toISOString(),
  }
  if (!(await st.saveDraft(draft))) throw gone(id)
  return { id, kept: true }
}

async function shownDraft(rt: Runtime, { session: _s, files, ...draft }: StoredDraft): Promise<SideDraft> {
  const kept = new SideFiles(rt.paths.stateDir)
  const seen = await Promise.all(
    (files ?? []).map((f) =>
      kept.look([f], draft.chat).then(
        ([x]) => x,
        () => undefined,
      ),
    ),
  )
  const there = seen.filter((f): f is SideFile => Boolean(f))
  const lost = (files ?? []).flatMap((f, i) => (seen[i] ? [] : [f.name]))
  return { ...draft, ...(there.length ? { files: there } : {}), ...(lost.length ? { lost } : {}) }
}

/** ADR-0165: those of side chats about this session that were not asked yet. */
export async function listSideDrafts(
  rt: Runtime,
  session: { account: string; sessionId: string },
): Promise<SideDraft[]> {
  const all = await new SideDrafts(rt.paths.stateDir).unsent(session)
  return Promise.all(all.slice(0, MAX_DRAFTS_PER_SESSION).map((d) => shownDraft(rt, d)))
}

/** ADR-0165: what waits in the box of this side chat; one that cannot be read must not hide the chat. */
export async function sideDraftOf(rt: Runtime, chat: string): Promise<SideDraft | undefined> {
  const draft = await new SideDrafts(rt.paths.stateDir).shown(chat).catch(() => undefined)
  return draft && shownDraft(rt, draft)
}

export const readSideFile = (rt: Runtime, id: string, chat = '', at = 0, bytes = FILE_READ) =>
  new SideFiles(rt.paths.stateDir).part(id, chat, at, Math.min(Math.max(1, bytes), FILE_READ))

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
  /** ADR-0161: only `false`: its Host can take no pictures. */
  images?: false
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
  /** ADR-0161: only with `for`: the user's own choice, while it holds; absent, the session is followed. */
  pin?: SidePin
  /** ADR-0161: who answers when the session is followed. */
  follow?: { account: string; model?: string; effort?: string }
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
  const own = target ? await sessionChoice(target.family, target.transcript).catch(() => ({})) : {}
  const service: Service = source ?? { ref: '', family: about.family || 'claude', api: false, known: true }
  const held = await pinFor(rt, prefs, service)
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
          ...(answererOf(a.family)!.pictures ? {} : { images: false as const }),
          ...(await shownChoice(
            rt,
            a,
            pickedChoice(a, await baseChoice(rt, a, service, own), held?.a.ref === a.ref ? held.pin : {}),
          )),
        }
      }),
  )
  const whole = target && (await wholeState(rt, target))
  const got: SideAccounts = {
    accounts,
    ...(source ? { source } : {}),
    ...(source && held ? { pin: held.pin } : {}),
    ...(whole ? { whole } : {}),
  }
  // WHY: ADR-0161: how much is read depends on who answers: only the session's own Account and model can read all.
  const reads = (a?: { ref: string; model?: string }): { read?: SideRead } | undefined =>
    whole && {
      read:
        whole.can && a?.ref === whole.account && a.model === whole.model ? (prefs.read ?? 'whole') : 'part',
    }
  const pinned = held && accounts.find((x) => x.ref === held.a.ref)
  try {
    const a = await pickAnswerer(rt, service)
    const { model, effort } = await shownChoice(rt, a, await baseChoice(rt, a, service, own))
    got.follow = { account: a.ref, ...(model ? { model } : {}), ...(effort ? { effort } : {}) }
    return { ...got, next: held?.a.ref ?? a.ref, ...reads(pinned ?? { ref: a.ref, model }) }
  } catch (err) {
    if (!(err instanceof UserError)) throw err
    if (held) return { ...got, next: held.a.ref, ...reads(pinned) }
    return { ...got, ...reads(), reason: { code: err.code ?? 'failed', message: err.message } }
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
    ...(await shownChoice(rt, a, await baseChoice(rt, a))),
  }
  if (a.kind === 'api') return { ...base, models: base.model ? [{ id: base.model }] : [] }
  const { listModels } = answerer
  const aliases = answerer.models.map((id) => ({ id }))
  if (!listModels) return { ...base, models: aliases }
  const none = (problem: string) =>
    aliases.length ? { ...base, models: aliases } : { ...base, models: [], problem }
  const key = `${rt.paths.stateDir}\0${a.ref}`
  const hit = modelsMemo.get(key)
  if (hit && Date.now() - hit.at < MODELS_FRESH_MS) return { ...base, models: hit.models }
  if (!(await which(f.bin, rt.env))) return none(`${f.title} is not installed; install it: ${installHint(f)}`)
  const env = { ...accountEnv(f, a, rt.env), ...listModels.env }
  for (const k of Object.keys(env)) if (INHERITED.test(k)) delete env[k]
  const cwd = await runFolder(rt)
  const args = [...(a.isMain ? [] : (f.selectArgs?.(a) ?? [])), ...listModels.args]
  const out = await new Promise<string | undefined>((resolve) => {
    const child = execFile(
      f.bin,
      args,
      {
        cwd,
        env: env as NodeJS.ProcessEnv,
        timeout: listModels.timeoutMs ?? 15_000,
        signal,
        maxBuffer: 32 * 1024 * 1024,
      },
      (err, stdout) => resolve(err ? undefined : stdout),
    )
    if (listModels.input !== undefined) child.stdin?.on('error', () => {}).end(listModels.input)
  })
  let models: SideModel[] = []
  try {
    if (out) models = listModels.parse(out).filter((m) => MODEL_NAME.test(m.id))
  } catch {}
  if (!models.length) return none(`${f.title} did not list its models; type a name, or leave it as it is`)
  modelsMemo.set(key, { at: Date.now(), models })
  return { ...base, models }
}
