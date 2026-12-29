// Auto Handoff (spec §3.17, ADR-0010): `sideby run` stays the Host's parent. The Host's hooks write `ready.json`
// when the session should hand over; then sideby ends the Host, finishes the Brief, counts down, and starts the next
// Account in the same terminal with a new session that reads the Brief. Nothing here reads a credential.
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
import { aliasArgs } from './config.ts'
import { UserError } from './errors.ts'
import { lstatOrNull, realpathOrNull } from './fs-safe.ts'
import type { PickRecord } from './handoff.ts'
import { finishBrief } from './handoff-brief.ts'
import {
  briefPath,
  type ChainFile,
  chainDir,
  ensureChainDir,
  FILES,
  HANDOFF_ENV,
  type HandoffTrigger,
  newId,
  type PlanFile,
  type ReadyFile,
  readJsonFile,
  stillReady,
  stoppedBy,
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

/** How long the Host gets to exit after SIGTERM (time for its SessionEnd hooks) before sideby gives up. */
export const EXIT_GRACE_MS = 10_000
export const PLAN_REFRESH_MS = 60_000
const READY_POLL_MS = 1000
const READY_WATCH_FALLBACK_MS = 5000

export const hookCommand = (family: string) => (event: HandoffHookEvent) =>
  `sideby handoff-hook ${family} ${event}`

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

/** Accounts the decision left out and why (spec §3.21), as `; skipped claude:main (…)`, or ''. */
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

/** Resolves with the ready file once the hook writes one for `runId`; `stop()` ends the watch. */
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
    } catch {
      // polling alone still works
    }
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

/**
 * Counts down; resolves true when the person pressed Enter to cancel. On a terminal the line is rewritten in place,
 * elsewhere each second is a line of its own.
 */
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
      // Ctrl-C while counting down cancels as well.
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

/** Codex runs a hook only after the person trusted it in `/hooks`, once per Account; say so the first time. */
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
        // Read by the hook once the threshold is crossed, so it answers for that moment (spec §3.17 "选号" 1).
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
          ...(o.model ? { model: o.model } : {}),
          ...(o.chat ? { chat: true as const } : {}),
          ...(windows ? { windows } : {}),
          ...(o.chat?.startNote ? { startNote: o.chat.startNote } : {}),
        }
        // WHY: avoid atomic disk rewrites every 60 s when the handoff plan fields did not change.
        const key = JSON.stringify(body)
        if (key === lastKey) return
        const plan: PlanFile = { ...body, at: new Date().toISOString() }
        await writeJsonFile(join(dir, FILES.plan), plan)
        lastKey = key
      } catch {
        // the hook treats a missing plan as "do not interrupt"
      }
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
  const verifiedBrief = await safeChainBrief(o.dir, [o.brief, join(o.dir, `user-${o.runId}.md`)], ready.brief)
  const done = await finishBrief({
    target: o.brief,
    ready: { ...ready, ...(verifiedBrief ? { brief: verifiedBrief } : { brief: undefined }) },
    ...(assembled ? { assembled } : {}),
    ...(o.lateTurns ? { lateTurns: true } : {}),
    cwd: o.cwd,
  })
  return { done, verifiedId, verifiedTranscript }
}

interface Hop {
  ref: string
  /** The user's Host arguments for this hop (an Alias's arguments included for the first). */
  args: string[]
  prompt?: string
  /** Canonical task title for this hop's tab display (ADR-0121). */
  title?: string
  /** Safe short task title passed through `FamilyHandoff.titleArgs` (`--name`, ADR-0121). */
  launchTitle?: string
}

/**
 * Verifies a Brief path before reading it: must be a real regular file (never a symlink) inside the chain directory
 * and match one of this hop's expected Brief paths (`brief` or `user-<runId>.md`, ADR-0121).
 */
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

/** Reads the outgoing session's title from persistent Host files after exit (ADR-0121). */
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

/** A Launch's arguments without sideby's own Claude `--settings` (its session hooks), which would read as the user's. */
export function withoutNetwork(l: PreparedLaunch): string[] {
  return l.family.id === 'claude'
    ? withoutArgs(l.args, l.sessionHookArgs ?? l.networkArgs ?? [])
    : [...l.args]
}

/** Whether the `sideby` on PATH has the hook entry: an older install would fail every hook call. */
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

/** How long a Host stopped at its limit waits when its window's reset is unknown: the shortest Quota window. */
const LIMIT_WAIT_FALLBACK_MS = 5 * 60 * 60_000

/**
 * When a Host stopped at its limit continues by itself: the reset of the window that stopped it, or, without a future
 * one, `LIMIT_WAIT_FALLBACK_MS` from now (the hook also clears the file at the next finished turn).
 */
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

/**
 * The decision, or `none` with the reason when sideby cannot tell (an account removed mid-chain, say). Counts the Live
 * Sessions into the ranking (ADR-0083); `record` when the handoff starts its pick, so a Pick Record is written.
 */
export async function decide(
  rt: Runtime,
  account: Account,
  used: readonly UsedAccount[],
  to?: string,
  trigger: HandoffTrigger = 'threshold',
  model?: string,
  /** Set when the handoff starts its pick: a Pick Record is written and given here. */
  recorded?: (rec: PickRecord) => void,
  chat?: { fetch?: 'never' },
): Promise<HandoffDecision> {
  try {
    return await rt.handoffDecision(account, used, {
      ...(to !== undefined ? { to } : {}),
      ...(trigger === 'manual' ? { manual: true } : {}),
      ...(trigger === 'login' ? { loginLost: true } : {}),
      ...(chat ? { chat: true, ...chat } : {}),
      ...(model ? { model } : {}),
      picks: recorded ? 'record' : 'read',
      ...(recorded ? { recorded } : {}),
    })
  } catch (err) {
    return { kind: 'none', reason: (err as Error).message }
  }
}

/**
 * Runs `ref` with Auto Handoff when the config, the Family, the run and the terminal allow it, and returns the exit
 * code of the last Host; null when Auto Handoff does not apply and the caller should run the Host as usual.
 */
export async function runWithHandoff(
  rt: Runtime,
  ref: string,
  userArgs: readonly string[],
  io: HandoffIo,
  opts: {
    /** For tests: how long the Host gets to exit after SIGTERM. */
    exitGraceMs?: number
    /** An AI Task (ADR-0031): every Account it hands over to starts without permission bypasses too. */
    aiTask?: boolean
    /** `--ignore-network` (spec §3.35): no Launch of this run is checked. */
    ignoreNetwork?: boolean
    /** `--unattended` (spec §3.37): every Launch of this run is unattended, whatever the Schedule says. */
    unattended?: boolean
    wake?: ChatRunOptions['wake']
  } = {},
): Promise<number | null> {
  const grace = opts.exitGraceMs ?? EXIT_GRACE_MS
  const settings = rt.handoffSettings()
  if (!settings.auto) return null
  if (orcaClaudeChat(rt.env, userArgs)) {
    const { runChatWithHandoff } = await import('./handoff-chat.ts')
    return runChatWithHandoff(rt, ref, userArgs, io, opts)
  }
  if (!io.stdin.isTTY) return null
  const launchOpts = {
    ...(opts.aiTask ? { aiTask: true } : {}),
    ...(opts.ignoreNetwork ? { ignoreNetwork: true } : {}),
    ...(opts.unattended ? { unattended: true } : {}),
  }
  const firstLaunch = await rt.prepareLaunch(ref, userArgs, 'run', launchOpts)
  const firstHandoff = firstLaunch.family.handoff
  // Only built-in Families have a hook reader (spec §3.17); a Plugin Family can only take over.
  if (!firstHandoff?.starts.length || !HOOK_FAMILIES.includes(firstLaunch.family.id)) return null
  const firstElig = await firstHandoff.eligibility(
    withoutNetwork(firstLaunch),
    firstLaunch.account,
    firstLaunch.env,
  )
  if (!firstElig.start) {
    // A headless run is simply not part of it; an interactive one that cannot start says why.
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
  // The chain's hops so far, also what `selectNext` leaves out: each records the window that made it hand over.
  const hops: ChainFile = { hops: [] }
  const own = rt.config.aliases?.[ref]
  let hop: Hop = { ref, args: [...aliasArgs(own), ...userArgs] }
  const firstResumedId = firstLaunch.family.resumedSession?.(withoutNetwork(firstLaunch))
  let n = 1
  const chainSettings = join(rt.paths.stateDir, 'handoff', 'chains', `${chain}-claude.json`)
  // WHY: resolve Orca CLI task worktree name once per chain (ADR-0105, ADR-0121) without spawning Orca outside Orca.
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
  // The record is kept once the Host process exists; a Host that cannot start (ENOENT) leaves it to `dropPicked`.
  const started = (p: Parameters<typeof spawnHost>[0]) => {
    const host = spawnHost(p)
    host.child.once('spawn', () => {
      picked = undefined
    })
    return host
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
      // Claude takes one `--settings`: sideby's session hooks (Network Guard §3.35, Unattended Mode §3.37) go into Auto
      // Handoff's file.
      const sessionArgs = launch.sessionHookArgs ?? launch.networkArgs ?? []
      const mergeNet = canStart && account.family === 'claude' && sessionArgs.length > 0
      let dirInSettings = false
      if (canStart) {
        const hookArgs = (await h.hookArgs?.(hookCommand(account.family), rt.paths.stateDir)) ?? []
        let settingsArgs = mergeNet ? await withClaudeSessionHooks(hookArgs, sessionArgs) : hookArgs
        // Claude Code 2.1.326 asks to trust a folder given by `--add-dir`; one in sideby's `--settings` file needs no
        // question. The file is the chain's own, outside the chain directory the session may write to.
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
      // Where sideby cannot add to `--settings` (the user gave their own), Claude Code asks to trust the folder.
      if (!dirInSettings && elig.dirArgs !== false) extra.push(...(h.dirArgs?.(dir) ?? []))
      const injectedTitle = hop.launchTitle && h.titleArgs ? hop.launchTitle : undefined
      if (injectedTitle && h.titleArgs) extra.push(...h.titleArgs(injectedTitle))
      const args = beforeDashes(mergeNet ? withoutNetwork(launch) : launch.args, extra)
      // Later hops carry no `--` of their own (continueArgs drops it), so the prompt goes after a fresh one.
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
          watcher.ready.then((ready) => ({ kind: 'ready' as const, ready })),
        ])
        watcher.stop()
        if (got.kind === 'exit') {
          outcome = got
          break
        }
        // WHY: a refresh under way has marked its reset ask as made, so a pick beside it would read the older Quota.
        await plan.settled()
        if (got.ready.trigger === 'login') await noteLoginLost(rt, account, got.ready.at)
        const d = await decide(rt, account, hops.hops, got.ready.to, got.ready.trigger, hopModel, (r) => {
          picked = r
        })
        // WHY: a turn that worked, or another failure, came in while sideby picked: look again.
        if (stoppedBy(got.ready.trigger) && !stillReady(dir, got.ready)) {
          await dropPicked()
          continue
        }
        if (d.kind === 'pick') {
          // The session is ready: end the Host, give it time to save, never kill it.
          // WHY: nothing is awaited since the look above, so a turn that works again is never cut off.
          host.child.kill('SIGTERM')
          outcome = { ...got, decision: d }
          break
        }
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
      await plan.stop()
      await rm(join(dir, FILES.waiting), { force: true })

      if (outcome.kind === 'exit') {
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
        // Nothing starts, so the pick's record is taken back (ADR-0083).
        await dropPicked()
        io.err(
          `sideby: ${account.ref} did not exit within ${grace / 1000}s, so nothing was handed over; exit it yourself, then start the next account with \`sideby run ${decision.ref}\``,
        )
        return await host.exited
      }

      const ready = outcome.ready
      const cwd = process.cwd()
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
      await rm(join(dir, FILES.ready), { force: true })
      await rm(join(dir, FILES.request), { force: true })

      io.err(
        `sideby: ${account.ref} saved its session and is handing over because ${WHY[ready.trigger]}${ready.window ? ` (${windowText(ready.window)})` : ''}; next is ${decision.ref}${skippedText(decision)}. Brief: ${done.path}`,
      )
      if (
        settings.countdownSeconds > 0 &&
        (await countdown(io, settings.countdownSeconds, decision.ref, account.ref))
      ) {
        io.err(`sideby: staying in ${account.ref}`)
        await dropPicked()
        if (!ready.sessionId) {
          io.err(
            `sideby: the session id is unknown, so start ${account.ref} yourself; the Brief is at ${done.path}`,
          )
          return ended.code
        }
        const backArgs = [...h.continueArgs(hop.args), ...h.resumeArgs(ready.sessionId)]
        const back = await rt.prepareLaunch(account.ref, backArgs, 'run', launchOpts)
        // The same per-Account arguments as before (Grok's leader socket), without sideby's hooks.
        const backElig = await h.eligibility(withoutNetwork(back), account, back.env)
        return await runHost({ ...back, args: beforeDashes(back.args, backElig.args ?? []) })
      }

      let next: Account
      try {
        next = await rt.resolve(decision.ref)
      } catch (err) {
        await dropPicked()
        io.err(
          `sideby: cannot start ${decision.ref}: ${(err as Error).message}; the Brief is at ${done.path}`,
        )
        return ended.code
      }
      io.err(`sideby: handing over from ${account.ref} to ${next.ref}`)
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
  } finally {
    // A pick whose Host never started (its launch failed, say) does not count for the next pick.
    await dropPicked()
    // Read by Claude Code while a session runs, so it goes only once the chain's last Host is over.
    await rm(chainSettings, { force: true })
  }
}

/** After a session ended on its own: when its Quota passed the threshold but nothing could take over, say why. */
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
  } catch {
    // a note only
  }
}

/**
 * For `sideby handoff ready`: where a Handoff from the session running under `env` would go now, using the chain's
 * Accounts so far (or to `to` only); null when `env` is not a run sideby started with Auto Handoff.
 */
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
