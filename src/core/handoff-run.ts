import { execFile } from 'node:child_process'
import { watch } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { claudeTranscript, claudeTranscriptTitle } from '../families/claude/live-sessions.ts'
import { codexSessionTitle } from '../families/codex/live-sessions.ts'
import { grokSessionTitle } from '../families/grok/live-sessions.ts'
import { optionValue } from '../families/shared/handoff-args.ts'
import { HOOK_FAMILIES } from '../handoff/hook.ts'
import { firstPrompt, windowText } from '../handoff/messages.ts'
import type { Runtime } from '../runtime.ts'
import type { Account, Env, FamilyHandoff, HandoffHookEvent } from '../types.ts'
import { toldSince, writesBrief } from './brief-turn.ts'
import { aliasArgs } from './config.ts'
import { UserError } from './errors.ts'
import { lstatOrNull, realpathOrNull } from './fs-safe.ts'
import type { PickRecord } from './handoff.ts'
import { finishBrief } from './handoff-brief.ts'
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
  type HandoffTrigger,
  handOverWhenIdle,
  newId,
  type PlanFile,
  type ReadyFile,
  type RunState,
  readJsonFile,
  setOutcome,
  stillReady,
  stoppedBy,
  takeAsked,
  type WaitingFile,
  writeJsonFile,
} from './handoff-chain.ts'
import type { ChatRunOptions } from './handoff-chat.ts'
import { orcaClaudeChat } from './handoff-chat-mark.ts'
import type { HandoffDecision, UsedAccount } from './handoff-select.ts'
import { extractBriefTitle, resolveNextHandoffTitle } from './handoff-title.ts'
import {
  type ResumedHandoffInfo,
  resolveResumedHandoff,
  safeAccountTranscript,
  safeSessionId,
} from './handoff-title-lookup.ts'
import { continueCommands } from './history.ts'
import { beforeDashes, type PreparedLaunch, runHost, sidebyBinProblem, spawnHost } from './launch.ts'
import { isInside } from './live-sessions-procs.ts'
import { ORCA_NAME_MS } from './live-sessions-title.ts'
import { withoutArgs } from './network.ts'
import { orcaWorktreeName } from './orca-terminals.ts'
import { openWindows, quotaForModel, quotaPressure } from './quota-levels.ts'
import { withClaudeDirs, withClaudeSessionHooks } from './session-hooks.ts'

export interface HandoffIo {
  err(line: string): void
  stdin: NodeJS.ReadableStream & { isTTY?: boolean; setRawMode?: (on: boolean) => unknown }
}

export const EXIT_GRACE_MS = 10_000
export const START_FAILED_MS = 15_000
const OWN_COUNTDOWN_S = 5
/**
 * ADR-0174: a Host that ends with an error this soon after a handoff never took the task over. One that was told to end
 * (128 + SIGHUP, SIGINT or SIGTERM) did: the user closed it, or handed it on.
 */
export const startFailedBy = (code: number, startedAt: number): boolean =>
  ![0, 129, 130, 143].includes(code) && Date.now() - startedAt <= START_FAILED_MS
export const PLAN_REFRESH_MS = 60_000
const READY_POLL_MS = 1000
const READY_WATCH_FALLBACK_MS = 5000

export const hookCommand = (family: string) => (event: HandoffHookEvent) =>
  `sideby handoff-hook ${family} ${event}`

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

export function skippedText(d: HandoffDecision): string {
  if (d.kind === 'wait' || !d.skipped?.length) return ''
  return `; skipped ${d.skipped.map((x) => `${x.ref} (${x.reason})`).join(', ')}`
}

export function explain(d: HandoffDecision): string {
  if (d.kind === 'wait') return `the full window resets at ${clock(d.until)}, so waiting beats moving on`
  if (d.kind === 'none')
    return `${
      d.earliestReset
        ? `${d.reason}; ${d.earliestReset.ref} is back first, at ${clock(d.earliestReset.at)}`
        : d.reason
    }${skippedText(d)}`
  return `next: ${d.ref}${skippedText(d)}`
}

export function watchReady(dir: string, runId: string): { ready: Promise<ReadyFile>; stop(): void } {
  let stop = () => {}
  const ready = new Promise<ReadyFile>((resolve) => {
    const check = async () => {
      const r = await readJsonFile<ReadyFile>(join(dir, FILES.ready))
      if (r && r.runId === runId) {
        stop()
        resolve(r)
      }
    }
    let watcher: ReturnType<typeof watch> | undefined
    try {
      // WHY: ignore writes to sibling chain files (plan.json, run-*.json) so watchReady wakes only for ready.json.
      watcher = watch(dir, (_event, filename) => {
        if (!filename || filename === FILES.ready) void check()
      })
    } catch {}
    // WHY: fs.watch fires immediately on ready.json rename; keep a slower fallback timer when watching works.
    const timer = setInterval(() => void check(), watcher ? READY_WATCH_FALLBACK_MS : READY_POLL_MS)
    stop = () => {
      clearInterval(timer)
      watcher?.close()
    }
    void check()
  })
  return { ready, stop: () => stop() }
}

export const WHY: Record<ReadyFile['trigger'], string> = {
  threshold: 'its quota reached the hand-over level',
  limit: 'it hit its usage limit',
  login: 'its sign-in expired',
  manual: 'you asked to hand over',
}

function countdown(io: HandoffIo, seconds: number, to: string, from: string): Promise<boolean> {
  return new Promise((resolve) => {
    let left = seconds
    const raw = typeof io.stdin.setRawMode === 'function'
    const inPlace = process.stderr.isTTY === true
    const done = (cancelled: boolean) => {
      clearInterval(timer)
      io.stdin.off('data', onData)
      if (raw) io.stdin.setRawMode!(false)
      io.stdin.pause()
      if (inPlace) process.stderr.write('\n')
      resolve(cancelled)
    }
    const onData = (chunk: Buffer | string) => {
      const s = chunk.toString()
      if (s.includes('\r') || s.includes('\n')) done(true)
      else if (s.includes('\u0003')) done(true)
    }
    const tick = () => {
      const line = `sideby: starting ${to} in ${left}s; press Enter to stay in ${from}`
      if (inPlace) process.stderr.write(`\r${line}\x1b[K`)
      else io.err(line)
      if (left-- <= 0) done(false)
    }
    if (raw) io.stdin.setRawMode!(true)
    io.stdin.resume()
    io.stdin.on('data', onData)
    const timer = setInterval(tick, 1000)
    tick()
  })
}

async function codexTrustNotice(rt: Runtime, account: Account, io: HandoffIo): Promise<void> {
  const file = join(rt.paths.stateDir, 'handoff', 'codex-trust-notices.json')
  const seen = (await readJsonFile<{ refs?: string[] }>(file))?.refs ?? []
  if (seen.includes(account.ref)) return
  io.err(
    `sideby: Codex runs sideby's handoff hooks only after you trust them: in ${account.ref}, type /hooks and trust \`sideby handoff-hook\`. Until then this account will not hand over.`,
  )
  await ensureChainDir(join(rt.paths.stateDir, 'handoff'))
  await writeJsonFile(file, { refs: [...seen, account.ref] })
}

/**
 * WHY: writes run one after another, and none lands after `stop()`: a late one would carry
 * this run's id into the next hop's plan.json and silence its hook.
 */
export function planWriter(
  rt: Runtime,
  account: Account,
  used: readonly UsedAccount[],
  dir: string,
  o: {
    runId: string
    brief: string
    agentBrief: boolean
    model?: string
    /** An Orca Claude Chat (ADR-0157): the hook reads the Account's Quota from the plan. */
    chat?: { startNote?: string }
  },
) {
  const settings = rt.handoffSettings()
  let stopped = false
  let pending = Promise.resolve()
  let lastKey = ''
  const write = (fetch: 'never' | 'wait' = 'wait') => {
    pending = pending.then(async () => {
      try {
        const next = await rt.handoffDecision(account, used, {
          ahead: true,
          fetch,
          ...(o.model ? { model: o.model } : {}),
          ...(o.chat ? { chat: true } : {}),
        })
        // WHY: once the user turned it off, the hook must not ask the session to stop for a handoff that never comes.
        const d: HandoffDecision = rt.handoffSettings().auto
          ? next
          : { kind: 'none', reason: 'Auto Handoff is off' }
        const windows = o.chat
          ? openWindows(quotaForModel(await rt.quota(account, { fetch: 'never' }), o.model), new Date())
          : null
        if (stopped) return
        const body = {
          runId: o.runId,
          brief: o.brief,
          decision: d.kind,
          ...(d.kind === 'pick' ? { pick: d.ref } : {}),
          ...(d.kind === 'wait' ? { until: d.until } : {}),
          prepareAt: settings.prepareAt,
          threshold: settings.threshold,
          adaptive: settings.adaptive,
          ...(o.agentBrief ? {} : { agentBrief: false }),
          ...(account.kind === 'api' ? { apiAccount: true as const } : {}),
          acceptsTo: true as const,
          acceptsAsk: true as const,
          pid: process.pid,
          ...(o.model ? { model: o.model } : {}),
          ...(o.chat ? { chat: true as const } : {}),
          ...(windows ? { windows } : {}),
          ...(o.chat?.startNote ? { startNote: o.chat.startNote } : {}),
        }
        const key = JSON.stringify(body)
        if (key === lastKey) return
        const plan: PlanFile = { ...body, at: new Date().toISOString() }
        await writeJsonFile(join(dir, FILES.plan), plan)
        lastKey = key
      } catch {}
    })
    return pending
  }
  return {
    write,
    settled: () => pending,
    stop: () => {
      stopped = true
      return pending
    },
  }
}

/** ADR-0157: finishes the Brief of a session that ended (or never started here), from what the hook named and its records. */
export async function saveBrief(
  h: FamilyHandoff,
  account: Account,
  ready: ReadyFile,
  o: { dir: string; brief: string; runId: string; cwd: string; lateTurns?: boolean },
) {
  const verifiedTranscript = await safeAccountTranscript(account, ready.transcriptPath)
  // WHY: when ready.json named a transcriptPath that failed validation (symlink or outside account dir), do not
  // fall back to ready.sessionId lest family readers open that same rejected path via ID lookup (ADR-0121).
  const transcriptRejected = Boolean(ready.transcriptPath && !verifiedTranscript)
  const verifiedId = !transcriptRejected && safeSessionId(ready.sessionId) ? ready.sessionId : undefined
  const assembled = await h
    .briefFromSession?.(account, {
      ...(verifiedId ? { id: verifiedId } : {}),
      ...(verifiedTranscript ? { transcriptPath: verifiedTranscript } : {}),
    })
    .catch(() => undefined)
  const state = await readJsonFile<RunState>(join(o.dir, FILES.run(o.runId)))
  // WHY: what lies at the run's path without being named can be about a request the user took back, or another task.
  const from = ready.id ? ready.briefAskedAt : (state?.since ?? '1970-01-01')
  const wrote = (await lstatOrNull(o.brief))?.mtimeMs ?? 0
  const mine = from !== undefined && wrote >= Math.max(Date.parse(from), Date.parse(state?.since ?? '') || 0)
  const verifiedBrief = await safeChainBrief(o.dir, [o.brief, join(o.dir, `user-${o.runId}.md`)], ready.brief)
  const done = await finishBrief({
    target: o.brief,
    ready: { ...ready, ...(verifiedBrief ? { brief: verifiedBrief } : { brief: undefined }) },
    ...(assembled ? { assembled } : {}),
    ...(mine ? {} : { ignoreTarget: true }),
    // WHY: a session stopped at its limit has worked on since it wrote one.
    ...(o.lateTurns || (!verifiedBrief && stoppedBy(ready.trigger)) ? { lateTurns: true } : {}),
    cwd: o.cwd,
  })
  return { done, verifiedId, verifiedTranscript }
}

interface Hop {
  ref: string
  args: string[]
  prompt?: string
  title?: string
  launchTitle?: string
}

/** WHY: a hook names the path, so only this hop's own Brief files are read, never through a symlink (ADR-0121). */
async function safeChainBrief(
  chainDirPath: string,
  allowed: readonly string[],
  candidate: string | undefined,
): Promise<string | undefined> {
  if (!candidate) return undefined
  const st = await lstatOrNull(candidate)
  if (!st || st.isSymbolicLink() || !st.isFile()) return undefined
  const [realDir, realFile] = await Promise.all([realpathOrNull(chainDirPath), realpathOrNull(candidate)])
  if (!realDir || !realFile || !isInside(realDir, realFile)) return undefined
  const allowedReal = await Promise.all(allowed.map((p) => realpathOrNull(p)))
  if (!allowedReal.some((p) => p === realFile)) return undefined
  return realFile
}

async function readOutgoingTitle(
  account: Account,
  hopArgs: readonly string[],
  verifiedId: string | undefined,
  verifiedTranscript: string | undefined,
  injectedTitle: string | undefined,
  cwd: string,
): Promise<{ userTitle?: string; hostTitle?: string }> {
  const argName =
    account.family === 'claude' || account.family === 'pi'
      ? optionValue(hopArgs, ['-n', '--name'])
      : undefined
  let userTitle: string | undefined
  let hostTitle: string | undefined
  if (account.family === 'claude') {
    const transcript =
      verifiedTranscript ??
      (verifiedId
        ? await safeAccountTranscript(account, claudeTranscript(account.dir, cwd, verifiedId))
        : undefined)
    if (transcript) {
      const t = await claudeTranscriptTitle(transcript, undefined, { raw: true }).catch(
        (): { title?: string; fromUser: boolean } => ({
          fromUser: false,
        }),
      )
      if (t.fromUser && t.title) userTitle = t.title
      else if (t.title) hostTitle = t.title
    }
  } else if (account.family === 'codex' && verifiedId) {
    hostTitle = await codexSessionTitle(account.dir, verifiedId).catch(() => undefined)
  } else if (account.family === 'grok' && verifiedId) {
    const g = await grokSessionTitle(account.dir, cwd, verifiedId, { raw: true }).catch(
      (): { title?: string; titleFrom?: 'user' | 'host' } => ({}),
    )
    if (g.titleFrom === 'user' && g.title) userTitle = g.title
    else if (g.title) hostTitle = g.title
  }
  const chosenUser = userTitle ?? argName
  // WHY: sideby's own `--name` injection writes Claude `custom-title`; an unchanged injected name is not a new `/rename` (ADR-0121).
  const effectiveUser = chosenUser && injectedTitle && chosenUser === injectedTitle ? undefined : chosenUser
  return {
    ...(effectiveUser ? { userTitle: effectiveUser } : {}),
    ...(hostTitle ? { hostTitle } : {}),
  }
}

export { beforeDashes }

export function withoutNetwork(l: PreparedLaunch): string[] {
  return l.family.id === 'claude'
    ? withoutArgs(l.args, l.sessionHookArgs ?? l.networkArgs ?? [])
    : [...l.args]
}

export function hookEntryWorks(env: Env): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(
      'sideby',
      ['handoff-hook', '--check'],
      { env: env as NodeJS.ProcessEnv, timeout: 5000 },
      (err, out) => resolve(!err && String(out).trim() === 'ok'),
    )
  })
}

const LIMIT_WAIT_FALLBACK_MS = 5 * 60 * 60_000

export function limitUntil(ready: ReadyFile, now: Date = new Date()): string {
  // WHY: a sign-in has no reset: the session stands still until a turn works again, which clears the file (ADR-0158).
  if (ready.trigger === 'login') return new Date(now.getTime() + 365 * 86_400_000).toISOString()
  const at = ready.window ? Date.parse(ready.window.resetsAt) : Number.NaN
  return Number.isFinite(at) && at > now.getTime()
    ? new Date(at).toISOString()
    : new Date(now.getTime() + LIMIT_WAIT_FALLBACK_MS).toISOString()
}

/** ADR-0158: records that `account` lost its sign-in and reminds the user; neither may stop the handoff. */
export async function noteLoginLost(rt: Runtime, account: Account, at?: string): Promise<void> {
  await rt.loginLost(account, at ? new Date(at) : undefined).catch(() => {})
  await rt.remindLogin(account).catch(() => {})
}

export async function decide(
  rt: Runtime,
  account: Account,
  used: readonly UsedAccount[],
  to?: string,
  trigger: HandoffTrigger = 'threshold',
  model?: string,
  recorded?: (rec: PickRecord) => void,
  chat?: { fetch?: 'never' },
  asked: Pick<ReadyFile, 'byUser' | 'byAi' | 'loginLost'> = {},
): Promise<HandoffDecision> {
  try {
    return await rt.handoffDecision(account, used, {
      ...(to !== undefined ? { to } : {}),
      ...(trigger === 'manual' ? { manual: true } : {}),
      ...(asked.byUser ? { byUser: true } : {}),
      ...(asked.byAi ? { byAi: true } : {}),
      ...(trigger === 'login' || asked.loginLost ? { loginLost: true } : {}),
      ...(chat ? { chat: true, ...chat } : {}),
      ...(model ? { model } : {}),
      picks: recorded ? 'record' : 'read',
      ...(recorded ? { recorded } : {}),
    })
  } catch (err) {
    return { kind: 'none', reason: (err as Error).message }
  }
}

export type StatusNow = (rt: Runtime, account: Account, id: string) => Promise<string>

export const statusNow: StatusNow = async (rt, account, id) =>
  (await import('./session-handoff.ts')).statusNow(rt, account, id)

/**
 * ADR-0174: whether a turn or a question of the user's own runs in a session that was ready when their pick reached it.
 * A Host says a moment after its Stop hook that the turn is over, so one that still works is looked at again before it
 * counts. One that does not say what it does is ended only after such a Stop, never for a request made while it seemed
 * idle.
 */
export async function worksAgain(
  ready: ReadyFile,
  brief: string,
  look: () => Promise<string>,
): Promise<'no' | 'yes' | 'other-session'> {
  if (!ready.sessionId) return 'no'
  const cut = ready.cut && (await writesBrief(ready.transcriptPath, brief))
  for (let left = 6; ; left--) {
    const status = await look().catch(() => 'unknown')
    if (status === 'gone') return 'other-session'
    if (status === 'decision') return 'yes'
    if (cut) return 'no'
    if (status === 'unknown' && ready.halted && ready.recordSize !== undefined)
      return (await toldSince(ready.transcriptPath, ready.recordSize)) ? 'yes' : 'no'
    if (status === 'needs-you') return ready.held || ready.halted ? 'no' : 'yes'
    if (status !== 'busy' && !(status === 'unknown' && ready.now && !ready.halted)) return 'no'
    if (left <= 1) return 'yes'
    await new Promise((r) => setTimeout(r, 700))
  }
}

export async function runWithHandoff(
  rt: Runtime,
  ref: string,
  userArgs: readonly string[],
  io: HandoffIo,
  opts: {
    exitGraceMs?: number
    /** An AI Task (ADR-0031): every Account it hands over to starts without permission bypasses too. */
    aiTask?: boolean
    ignoreNetwork?: boolean
    unattended?: boolean
    wake?: ChatRunOptions['wake']
    statusNow?: StatusNow
  } = {},
): Promise<number | null> {
  const grace = opts.exitGraceMs ?? EXIT_GRACE_MS
  const settings = rt.handoffSettings()
  if (orcaClaudeChat(rt.env, userArgs)) {
    const { runChatWithHandoff } = await import('./handoff-chat.ts')
    return runChatWithHandoff(rt, ref, userArgs, io, opts)
  }
  if (!settings.auto) return null
  if (!io.stdin.isTTY) return null
  const launchOpts = {
    ...(opts.aiTask ? { aiTask: true } : {}),
    ...(opts.ignoreNetwork ? { ignoreNetwork: true } : {}),
    ...(opts.unattended ? { unattended: true } : {}),
  }
  const firstLaunch = await rt.prepareLaunch(ref, userArgs, 'run', launchOpts)
  const firstHandoff = firstLaunch.family.handoff
  if (!firstHandoff?.starts.length || !HOOK_FAMILIES.includes(firstLaunch.family.id)) return null
  const firstElig = await firstHandoff.eligibility(
    withoutNetwork(firstLaunch),
    firstLaunch.account,
    firstLaunch.env,
  )
  if (!firstElig.start) {
    if (firstElig.receive && firstElig.reason)
      io.err(`sideby: ${firstLaunch.account.ref} will not hand over: ${firstElig.reason}`)
    return null
  }
  const binProblem =
    (await sidebyBinProblem(rt.env, 'the Host runs `sideby handoff-hook` for Auto Handoff')) ??
    ((await hookEntryWorks(rt.env))
      ? null
      : 'the sideby on PATH is older than this one and has no `handoff-hook`; upgrade it with `npm i -g sideby`')
  if (binProblem) {
    io.err(`sideby: Auto Handoff is off for this run: ${binProblem}`)
    return null
  }

  const chain = newId()
  const dir = chainDir(rt.paths.stateDir, chain)
  await ensureChainDir(dir)
  const hops: ChainFile = { hops: [] }
  const own = rt.config.aliases?.[ref]
  let hop: Hop = { ref, args: [...aliasArgs(own), ...userArgs] }
  const firstResumedId = firstLaunch.family.resumedSession?.(withoutNetwork(firstLaunch))
  let n = 1
  const chainSettings = join(rt.paths.stateDir, 'handoff', 'chains', `${chain}-claude.json`)
  const chainWorktreeName: Promise<string | undefined> = rt.env.ORCA_TERMINAL_HANDLE
    ? import('../panel/orca.ts')
        .then((m) =>
          Promise.race([
            orcaWorktreeName(m.systemOrca(rt.env, { timeoutMs: ORCA_NAME_MS }), rt.env),
            new Promise<undefined>((r) => setTimeout(() => r(undefined), ORCA_NAME_MS).unref()),
          ]),
        )
        .catch(() => undefined)
    : Promise.resolve(undefined)
  // The Pick Record of the hop about to start (ADR-0083): taken back unless that Host really starts.
  let picked: PickRecord | undefined
  const dropPicked = async () => {
    const rec = picked
    picked = undefined
    if (rec) await rt.cancelPick(rec)
  }
  /** ADR-0174: the request that led to the Host now starting, and how to go back to the session it came from. */
  let asked: { id?: string; to: string; brief?: string; back?: string } | undefined
  const goBack = (x: NonNullable<typeof asked>) =>
    [x.brief && `the Brief is at ${x.brief}`, x.back && `go back to the earlier session with \`${x.back}\``]
      .filter(Boolean)
      .join('; ') || `start ${x.to} yourself`
  const started = (p: Parameters<typeof spawnHost>[0]) => {
    const host = spawnHost(p)
    const came = asked
    asked = undefined
    const at = Date.now()
    let saved: Promise<unknown> | undefined
    host.child.once('spawn', () => {
      picked = undefined
      saved = setOutcome(dir, came?.id, { state: 'done', to: came?.to })
    })
    if (!came) return host
    const exited = host.exited.then(async (code) => {
      if (!startFailedBy(code, at)) return code
      const detail = `${came.to} ended right after it started (exit ${code})`
      io.err(`sideby: ${detail}; ${goBack(came)}`)
      // WHY: both change one file, and the later news has to be the one that stays.
      await saved
      await setOutcome(dir, came.id, {
        state: 'failed',
        to: came.to,
        reason: 'ended-early',
        detail,
        ...(came.back ? { command: came.back } : {}),
      })
      return code
    })
    return { ...host, exited }
  }

  try {
    for (;;) {
      const launch: PreparedLaunch =
        n === 1 ? firstLaunch : await rt.prepareLaunch(hop.ref, hop.args, 'run', launchOpts)
      const account = launch.account
      const h = launch.family.handoff
      if (!h) {
        return await started(launch).exited
      }
      const elig = n === 1 ? firstElig : await h.eligibility(withoutNetwork(launch), account, launch.env)
      const canStart = h.starts.length > 0 && elig.start && HOOK_FAMILIES.includes(account.family)
      if (!canStart && elig.reason) io.err(`sideby: ${account.ref} will not hand over: ${elig.reason}`)

      const runId = newId()
      const brief = briefPath(dir, n, account.ref)
      const extra = [...(elig.args ?? [])]
      const env = { ...launch.env }
      const sessionArgs = launch.sessionHookArgs ?? launch.networkArgs ?? []
      const mergeNet = canStart && account.family === 'claude' && sessionArgs.length > 0
      let dirInSettings = false
      if (canStart) {
        const hookArgs = (await h.hookArgs?.(hookCommand(account.family), rt.paths.stateDir)) ?? []
        let settingsArgs = mergeNet ? await withClaudeSessionHooks(hookArgs, sessionArgs) : hookArgs
        // WHY: Claude Code 2.1.326 asks to trust a folder given by `--add-dir`, but not one in `--settings`.
        if (account.family === 'claude' && settingsArgs.includes('--settings')) {
          settingsArgs = await withClaudeDirs(settingsArgs, [dir], chainSettings)
          dirInSettings = true
        }
        extra.push(...settingsArgs)
        env[HANDOFF_ENV.run] = runId
        env[HANDOFF_ENV.family] = account.family
        env[HANDOFF_ENV.dir] = dir
        if (account.family === 'codex') await codexTrustNotice(rt, account, io)
      }
      if (!dirInSettings && elig.dirArgs !== false) extra.push(...(h.dirArgs?.(dir) ?? []))
      const injectedTitle = hop.launchTitle && h.titleArgs ? hop.launchTitle : undefined
      if (injectedTitle && h.titleArgs) extra.push(...h.titleArgs(injectedTitle))
      const args = beforeDashes(mergeNet ? withoutNetwork(launch) : launch.args, extra)
      if (hop.prompt) args.push(...h.promptArgs(hop.prompt))
      hops.hops.push({
        ref: account.ref,
        startedAt: new Date().toISOString(),
        ...(injectedTitle ? { runId, injectedTitle } : {}),
      })
      await writeJsonFile(join(dir, FILES.chain), hops)
      if (launch.notice) io.err(launch.notice)
      if (!canStart) {
        return await started({ ...launch, args, env, ...(hop.title ? { handoffTitle: hop.title } : {}) })
          .exited
      }

      const hopModel = rt.namedModel(account.family, h.continueArgs(hop.args))
      const plan = planWriter(rt, account, hops.hops, dir, {
        runId,
        brief,
        agentBrief: elig.agentBrief !== false,
        ...(hopModel ? { model: hopModel } : {}),
      })
      // WHY: asking a Host for its Quota can take 20 s, so the first plan uses what is kept and the ask follows the start.
      await plan.write('never')
      const host = started({ ...launch, args, env, ...(hop.title ? { handoffTitle: hop.title } : {}) })
      void plan.write()
      const refresh = setInterval(() => void plan.write(), PLAN_REFRESH_MS)
      const noLate = handOverWhenIdle(dir, runId, async () => {
        const id = (await readJsonFile<ReadyFile>(join(dir, FILES.request)))?.sessionId
        const status = id && (await (opts.statusNow ?? statusNow)(rt, account, id))
        return status === 'idle' || status === 'gone' ? status : 'other'
      })
      const exited = host.exited.then((code) => ({ kind: 'exit' as const, code }))
      // Nothing to move on to (or better to wait): leave the session alone, keep listening (the user may still ask to
      // move on while it waits, ADR-0018), and say why once it ends.
      let kept: HandoffDecision | undefined
      let outcome:
        | Awaited<typeof exited>
        | { kind: 'ready'; ready: ReadyFile; decision: Extract<HandoffDecision, { kind: 'pick' }> }
      for (;;) {
        const watcher = watchReady(dir, runId)
        const got = await Promise.race([
          exited,
          watcher.ready.then(async (ready) => ({
            kind: 'ready' as const,
            ready: await takeAsked(dir, ready),
          })),
        ])
        watcher.stop()
        if (got.kind === 'exit') {
          outcome = got
          break
        }
        // WHY: a refresh under way has marked its reset ask as made, so a pick beside it would read the older Quota.
        await plan.settled()
        if (got.ready.trigger === 'login' || got.ready.loginLost)
          await noteLoginLost(rt, account, got.ready.at)
        const d = await decide(
          rt,
          account,
          hops.hops,
          got.ready.to,
          got.ready.trigger,
          hopModel,
          (r) => {
            picked = r
          },
          undefined,
          got.ready,
        )
        if (d.kind === 'pick' && got.ready.id) {
          const { id, sessionId } = got.ready
          const works = await worksAgain(got.ready, brief, () =>
            (opts.statusNow ?? statusNow)(rt, account, sessionId!),
          )
          if (works !== 'no') {
            await dropPicked()
            if (works === 'yes') await askAgain(dir, got.ready)
            else await dropRequest(dir, 'session-changed', (r) => r.id === id)
            continue
          }
        }
        // WHY: a turn that worked, or another failure, came in while sideby picked: look again.
        if (!stillReady(dir, got.ready)) {
          await dropPicked()
          continue
        }
        if (d.kind === 'pick') {
          // The session is ready: end the Host, give it time to save, never kill it.
          // WHY: nothing is awaited since the look above, so a turn that works again is never cut off.
          host.child.kill('SIGTERM')
          await setOutcome(dir, got.ready.id, { state: 'starting', to: d.ref })
          outcome = { ...got, decision: d }
          break
        }
        await setOutcome(dir, got.ready.id, { state: 'refused', detail: explain(d) })
        // A session kept at its limit (or kept to wait) ends no turn until it continues, so a request would never be
        // picked up: `waiting.json` lets `handoff ready` hand over at once (ADR-0018). A `threshold` none is still in
        // its turns and gets none.
        const until =
          d.kind === 'wait' ? d.until : stoppedBy(got.ready.trigger) ? limitUntil(got.ready) : undefined
        if (until)
          await writeJsonFile(join(dir, FILES.waiting), {
            runId,
            until,
            at: new Date().toISOString(),
            trigger: got.ready.trigger,
          } satisfies WaitingFile)
        // WHY: a turn that worked before `waiting.json` was there could not clear it; a later one does.
        if (got.ready.trigger === 'login' && !stillReady(dir, got.ready)) {
          await rm(join(dir, FILES.waiting), { force: true })
          continue
        }
        await rm(join(dir, FILES.ready), { force: true })
        kept = d
      }
      clearInterval(refresh)
      noLate()
      await plan.stop()
      await rm(join(dir, FILES.waiting), { force: true })

      if (outcome.kind === 'exit') {
        await closeRun(dir, runId)
        await dropRequest(dir, 'session-ended', (r) => r.runId === runId)
        if (kept) io.err(`sideby: ${account.ref} did not hand over: ${explain(kept)}`)
        else await noteUnhandedHighQuota(rt, account, hops.hops, settings.threshold, io, hopModel)
        return outcome.code
      }
      const decision = outcome.decision

      const ended = await Promise.race([
        host.exited.then((code) => ({ code })),
        new Promise<null>((r) => setTimeout(() => r(null), grace).unref()),
      ])
      if (!ended) {
        await dropPicked()
        await setOutcome(dir, outcome.ready.id, {
          state: 'failed',
          reason: 'did-not-exit',
          detail: `${account.ref} did not exit, so nothing was handed over`,
        })
        io.err(
          `sideby: ${account.ref} did not exit within ${grace / 1000}s, so nothing was handed over; exit it yourself, then start the next account with \`sideby run ${decision.ref}\``,
        )
        return await host.exited
      }

      const ready = outcome.ready
      const cwd = process.cwd()
      // WHY: two Accounts can hold the same session id, and the command is also run from another folder.
      const backTo = (sessionId: string | undefined) =>
        sessionId && safeSessionId(sessionId)
          ? {
              back: continueCommands(rt, { family: account.family, account: account.ref, sessionId, cwd })
                .continueCommand,
            }
          : {}
      // WHY: the Host is over, so from here on whatever fails has to tell the user how to go on.
      asked = { ...(ready.id ? { id: ready.id } : {}), to: decision.ref, ...backTo(ready.sessionId) }
      const { done, verifiedId, verifiedTranscript } = await saveBrief(h, account, ready, {
        dir,
        brief,
        runId,
        cwd,
      })
      // WHY: when hop 1 resumed a previously handed-over session (via CLI `--resume` or in-TUI `/resume`),
      // inherit the prior chain title and keep `isFirstHop: false` so boilerplate auto-titles never propagate (ADR-0121).
      const outgoingResumedId =
        n === 1
          ? (verifiedId ??
            (!ready.sessionId || ready.sessionId === firstResumedId ? firstResumedId : undefined))
          : undefined
      const [prior, worktreeTitle] = await Promise.all([
        outgoingResumedId
          ? resolveResumedHandoff(rt.paths.stateDir, outgoingResumedId, () => rt.accounts(), cwd, {
              excludeChainDir: dir,
            }).catch((): ResumedHandoffInfo => ({ handedOver: false }))
          : Promise.resolve<ResumedHandoffInfo>({ handedOver: false }),
        chainWorktreeName,
      ])
      const effectiveInjected = injectedTitle ?? (n === 1 ? prior.injectedTitle : undefined)
      const outgoingTitle = await readOutgoingTitle(
        account,
        hop.args,
        verifiedId,
        verifiedTranscript,
        effectiveInjected,
        cwd,
      )
      const briefTitle = extractBriefTitle(done.rawHead)
      const chainTitle = hops.title ?? (n === 1 ? prior.title : undefined)
      const resolved = resolveNextHandoffTitle({
        isFirstHop: n === 1 && !prior.handedOver,
        ...outgoingTitle,
        ...(worktreeTitle ? { worktreeTitle } : {}),
        ...(chainTitle ? { chainTitle } : {}),
        ...(briefTitle ? { briefTitle } : {}),
      })
      if (resolved.blocked)
        io.err(
          'sideby: skipped a task title that looks like a credential prefix; kept a safe fallback or left it unset.',
        )
      if (resolved.title) hops.title = resolved.title
      else delete hops.title
      const last = hops.hops[hops.hops.length - 1]!
      Object.assign(last, {
        trigger: ready.trigger,
        briefSource: done.source,
        brief: done.path,
        ...(ready.window ? { window: ready.window } : {}),
      })
      await writeJsonFile(join(dir, FILES.chain), hops)
      await closeRun(dir, runId)
      await rm(join(dir, FILES.ready), { force: true })
      await rm(join(dir, FILES.request), { force: true })

      io.err(
        `sideby: ${account.ref} saved its session and is handing over because ${WHY[ready.trigger]}${ready.window ? ` (${windowText(ready.window)})` : ''}; next is ${decision.ref}${skippedText(decision)}. Brief: ${done.path}`,
      )
      // WHY: sideby cannot prove that the user clicked in `/handover`; here only their keyboard can say no (ADR-0174).
      const seconds = Math.max(settings.countdownSeconds, ready.byUser && ready.byAi ? OWN_COUNTDOWN_S : 0)
      if (seconds > 0 && (await countdown(io, seconds, decision.ref, account.ref))) {
        io.err(`sideby: staying in ${account.ref}`)
        await dropPicked()
        await setOutcome(dir, ready.id, { state: 'cancelled' })
        if (!ready.sessionId) {
          io.err(
            `sideby: the session id is unknown, so start ${account.ref} yourself; the Brief is at ${done.path}`,
          )
          return ended.code
        }
        const backArgs = [...h.continueArgs(hop.args), ...h.resumeArgs(ready.sessionId)]
        asked = undefined
        // WHY: here the user only took back what they had asked for; the session can be handed over again (ADR-0174).
        if (ready.id) {
          hop = { ref: account.ref, args: backArgs }
          n++
          continue
        }
        const back = await rt.prepareLaunch(account.ref, backArgs, 'run', launchOpts)
        const backElig = await h.eligibility(withoutNetwork(back), account, back.env)
        return await runHost({ ...back, args: beforeDashes(back.args, backElig.args ?? []) })
      }

      let next: Account
      try {
        next = await rt.resolve(decision.ref)
      } catch (err) {
        await dropPicked()
        await setOutcome(dir, ready.id, {
          state: 'failed',
          reason: 'cannot-start',
          brief: done.path,
          detail: `cannot start ${decision.ref}: ${(err as Error).message}`,
        })
        io.err(
          `sideby: cannot start ${decision.ref}: ${(err as Error).message}; the Brief is at ${done.path}`,
        )
        return ended.code
      }
      io.err(`sideby: handing over from ${account.ref} to ${next.ref}`)
      const backId = verifiedId ?? ready.sessionId
      asked = {
        ...(ready.id ? { id: ready.id } : {}),
        to: next.ref,
        brief: done.path,
        ...backTo(backId),
      }
      await setOutcome(dir, ready.id, { state: 'starting', brief: done.path })
      const nextHandoff = rt.families.get(next.family)?.handoff
      const argTitle = hops.title
      const usesTitleArgs = Boolean(argTitle && nextHandoff?.titleArgs)
      hop = {
        ref: next.ref,
        args: next.family === account.family ? h.continueArgs(hop.args) : [],
        prompt: firstPrompt(account.ref, done.path, ready.trigger, {
          ...(!usesTitleArgs && argTitle ? { taskTitle: argTitle } : {}),
          ...(ready.trigger === 'login' ? { signIn: [account.ref] } : {}),
        }),
        ...(hops.title ? { title: hops.title } : {}),
        ...(usesTitleArgs && argTitle ? { launchTitle: argTitle } : {}),
      }
      n++
    }
  } catch (err) {
    // WHY: the earlier Host has ended by now, so the user has to be told where the task is (ADR-0174).
    if (asked) {
      const detail = `${asked.to} could not be started: ${(err as Error).message}`
      io.err(`sideby: ${detail}; ${goBack(asked)}`)
      await setOutcome(dir, asked.id, {
        state: 'failed',
        to: asked.to,
        reason: 'cannot-start',
        detail,
        ...(asked.back ? { command: asked.back } : {}),
      })
    }
    throw err
  } finally {
    await dropPicked()
    // WHY: Claude Code reads it while a session runs, so it goes only once the chain's last Host is over.
    await rm(chainSettings, { force: true })
  }
}

async function noteUnhandedHighQuota(
  rt: Runtime,
  account: Account,
  used: readonly UsedAccount[],
  threshold: number,
  io: HandoffIo,
  model?: string,
): Promise<void> {
  try {
    const pressure = quotaPressure(quotaForModel(await rt.quota(account), model), new Date())
    if (pressure === null || pressure < threshold) return
    const d = await rt.handoffDecision(account, used, model ? { model } : {})
    if (d.kind !== 'pick')
      io.err(`sideby: ${account.ref} is at ${Math.round(pressure)}%; no Auto Handoff: ${explain(d)}`)
  } catch {}
}

export async function readyDecision(rt: Runtime, env: Env, to?: string): Promise<HandoffDecision | null> {
  const dir = env[HANDOFF_ENV.dir]
  const ref = env.SIDEBY_ACCOUNT
  if (!env[HANDOFF_ENV.run] || !dir || !ref) return null
  const file = await readJsonFile<PlanFile>(join(dir, FILES.plan))
  const plan = file?.runId === env[HANDOFF_ENV.run] ? file : undefined
  if (to !== undefined) {
    if (plan && !plan.acceptsTo)
      throw new UserError(
        `this session was started by an older sideby, which cannot hand over to a named account; exit it and start ${to} yourself (\`sideby run ${to}\`), or run \`sideby handoff ready\` without --to`,
        { code: 'parent-too-old' },
      )
  }
  const account = await rt.resolve(ref)
  const chain = await readJsonFile<ChainFile>(join(dir, FILES.chain))
  const chat = plan?.chat ? {} : undefined
  return decide(rt, account, chain?.hops ?? [account.ref], to, 'manual', plan?.model, undefined, chat)
}
