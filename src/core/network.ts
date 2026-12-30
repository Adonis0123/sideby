// Network Guard (spec §3.35, ADR-0053): which address each Account's Egress is checked at, the check before a
// Launch, and the hooks that keep checking inside a session sideby starts. The check itself and the shared settings
// file are network-portal/egress, through core/egress.ts (ADR-0099).
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  diagnoseNetwork,
  type ListenerProbe,
  type NetworkDiagnosis,
  type NetworkSystemDeps,
} from 'network-portal'
import type { Account, Env } from '../types.ts'
import {
  blockedByIp,
  blockMessage,
  cacheKey,
  configProblemMessage,
  type EgressEntry,
  type EgressStatus,
  FRESH_MS,
  fetchTrace,
  type GuardConfig,
  guardCacheDir,
  guardConfigPath,
  judge,
  NETWORK_ENV,
  normalizeIp,
  parseTrace,
  prefersChinese,
  readEntry,
  readGuardConfigWithDigest,
  readNetworkGuard,
  refresh,
  routeLabel,
  TRACE,
  type TraceFetcher,
  type Verdict,
  verdict,
  writeGuardConfig,
} from './egress.ts'
import { UserError } from './errors.ts'
import { writeFileAtomic } from './fs-safe.ts'
import { resolvePaths, tildify } from './paths.ts'
import { type SessionHookPart, sessionHookArgs, sidebyHookCommand, withClaudeHooks } from './session-hooks.ts'
import { inCi } from './update.ts'

export {
  type ListenerProbe,
  type NetworkCommandRunner,
  type NetworkDiagnoseTarget,
  type NetworkDiagnosis,
  type NetworkGuardFact,
  type NetworkGuardStatus,
  type NetworkLocalProxyCandidate,
  type NetworkProbeStatus,
  type NetworkProxyProtocol,
  type NetworkSystemDeps,
  type NetworkSystemInfo,
  probeListener,
  readNetworkSystem,
} from 'network-portal'

/** Families Network Guard covers in v1. */
export const GUARDED_FAMILIES = ['claude', 'codex'] as const

export { TRACE }

/** Where an Account's Egress is checked, or why it is not. */
export type NetworkTarget = { url: string } | { skip: 'not-covered' | 'third-party' | 'api' }

function officialHost(value: string | undefined, host: string): boolean {
  if (!value) return true
  try {
    return new URL(value).hostname.toLowerCase() === host
  } catch {
    return false
  }
}

/**
 * The trace address that takes the same route as a Subscription Account's model requests: the vendor's own API
 * domain; none for an endpoint set to a third party. API Accounts are never checked (ADR-0079).
 * `env` is the Launch environment.
 */
export function networkTarget(account: Pick<Account, 'family' | 'kind'>, env: Env): NetworkTarget {
  if (!(GUARDED_FAMILIES as readonly string[]).includes(account.family)) return { skip: 'not-covered' }
  if (account.kind === 'api') return { skip: 'api' }
  if (account.family === 'claude') {
    return officialHost(env.ANTHROPIC_BASE_URL, 'api.anthropic.com')
      ? { url: TRACE.anthropic }
      : { skip: 'third-party' }
  }
  return { url: TRACE.chatgpt }
}

/** sideby's own Network Guard folder: `Held` decisions and session settings files; the cache is shared (ADR-0099). */
export const networkDir = (stateDir: string) => join(stateDir, 'network')

/**
 * Network Guard decides Launches: switched on with a country allowed, or a settings file it cannot use (which refuses
 * them, ADR-0099), and not in CI (where it makes no request).
 */
export function guardOn(guard: GuardConfig, env: Env): boolean {
  return guard.state !== 'off' && !inCi(env)
}

/** The shared settings file for messages: `~/…` under HOME. */
const shownGuardFile = (env: Env) => tildify(guardConfigPath(env), resolvePaths(env).home)

export interface LaunchGuardResult {
  /** Variables `network-hook` reads, to add to the Host's environment. */
  env: Record<string, string>
  verdict: Verdict
}

/**
 * The check before a Launch (spec §3.35): throws a UserError that says what to do when the Egress is outside the
 * list or cannot be told, or the settings file cannot be used; returns what the session's hooks need, or null when
 * this Launch is not guarded. The settings are read on every call, so a long-lived caller (the Panel, an Auto Handoff
 * chain) follows each change.
 */
export async function guardLaunch(opts: {
  account: Account
  env: Env
  stateDir: string
  label?: string
  fetcher?: TraceFetcher
  now?: () => Date
  print?: string
}): Promise<LaunchGuardResult | null> {
  if (inCi(opts.env)) return null
  // ADR-0079: an Account that is never checked is never stopped by a settings file either.
  const target = networkTarget(opts.account, opts.env)
  if (!('url' in target)) return null
  const guard = await readNetworkGuard(opts.env, { migrate: true })
  if (guard.state === 'off') return null
  const ref = opts.label || opts.account.ref
  const zh = prefersChinese(opts.env)
  if (guard.state !== 'on')
    throw new UserError(configProblemMessage(guard, shownGuardFile(opts.env), { at: 'launch', zh, ref }), {
      code: 'network-unknown',
    })
  const { allow, allowIp } = guard
  const dir = networkDir(opts.stateDir)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const v = await verdict({
    url: target.url,
    env: opts.env,
    allow,
    allowIp,
    dir: guardCacheDir(opts.env),
    moment: 'launch',
    ...(opts.fetcher ? { fetcher: opts.fetcher } : {}),
    ...(opts.now ? { now: opts.now } : {}),
    ...(opts.print ? { print: opts.print } : {}),
  })
  if (v.status !== 'ok')
    throw new UserError(
      blockMessage(v, allow, { ref, at: 'launch', zh, proxy: routeLabel(target.url, opts.env), allowIp }),
      { code: v.status === 'blocked' ? 'network-blocked' : 'network-unknown' },
    )
  return {
    env: {
      [NETWORK_ENV.url]: target.url,
      [NETWORK_ENV.allow]: allow.join(','),
      [NETWORK_ENV.dir]: dir,
    },
    verdict: v,
  }
}

/** WHY: spec §3.64 item 23: a check begun before the Launch it is for was prepared; that Launch waits for `ended` and asks with `fetcher`. */
export interface EgressAhead {
  ended: Promise<unknown>
  fetcher: TraceFetcher
}

/**
 * WHY: spec §3.64 item 23: `check` is the Launch's own check, begun early. The Launch still decides by itself, with the settings and the
 * route it has then; only the answer over the same route is not asked for twice. It stays in memory until then.
 */
export function egressAhead(
  ask: TraceFetcher,
  check: (fetcher: TraceFetcher) => Promise<unknown>,
): EgressAhead {
  const asked = new Map<string, { at: number; got: Promise<string> }>()
  const fetcher: TraceFetcher = (url, env, ...more) => {
    const key = cacheKey(url, env)
    const hit = asked.get(key)
    if (hit && Date.now() - hit.at < FRESH_MS) return hit.got
    const got = ask(url, env, ...more)
    asked.set(key, { at: Date.now(), got })
    return got
  }
  return { ended: check(fetcher).catch(() => {}), fetcher }
}

/** The line a Launch prints when the check saw the address change (a notice, never a block). */
export function ipChangedLine(v: Verdict, env: Env): string | undefined {
  if (!v.ipChanged) return undefined
  return prefersChinese(env)
    ? 'sideby：网络出口 IP 和上次不同（国家没变，没有拦截）。'
    : 'sideby: the network exit address changed since the last check (same country, nothing blocked).'
}

const hookCommand = (family: string, event: string) => sidebyHookCommand('network-hook', family, event)
const HOOK_EVENTS = ['UserPromptSubmit', 'PreToolUse'] as const

/**
 * Seconds Claude Code waits for `network-hook`. Its own default for `UserPromptSubmit` is 30, and a hook that runs out
 * of time lets the prompt through; the check may ask again for up to `RETRY_BUDGET_MS`, so it gets twice that.
 * Codex's default (600 seconds) is already long enough.
 */
export const CLAUDE_NETWORK_HOOK_TIMEOUT_S = 60

/**
 * Seconds the background `Held` entry may wait for the exit to be allowed again (5 hours, as Auto Handoff's
 * `IdleWatch`, ADR-0056). `network-hook` ends by itself a little earlier (`HELD_BUDGET_MS`).
 */
export const CLAUDE_NETWORK_HELD_TIMEOUT_S = 18_000

/**
 * Claude Code `hooks` entries for Network Guard, to put in a `--settings` file (alone or with Auto Handoff's). Next
 * to the check before a prompt runs `Held` in the background (`asyncRewake`): a prompt Claude Code made itself (a
 * background task's notification) is not sent again once blocked, so `Held` keeps it and wakes the session with it
 * when the exit is allowed again (spec §3.35). Codex has no such hook, and gets none.
 */
export function claudeNetworkHooks(): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {}
  for (const e of HOOK_EVENTS)
    out[e] = [
      {
        hooks: [
          { type: 'command', command: hookCommand('claude', e), timeout: CLAUDE_NETWORK_HOOK_TIMEOUT_S },
          ...(e === 'UserPromptSubmit'
            ? [
                {
                  type: 'command',
                  command: hookCommand('claude', 'Held'),
                  asyncRewake: true,
                  timeout: CLAUDE_NETWORK_HELD_TIMEOUT_S,
                },
              ]
            : []),
        ],
      },
    ]
  return out
}

/** The file holding Network Guard's Claude hooks alone. */
export const claudeNetworkSettings = (stateDir: string) => join(networkDir(stateDir), 'claude-settings.json')

/** Network Guard's session hooks (spec §3.35), to combine with others through `sessionHookArgs`. */
export function networkHookPart(): SessionHookPart {
  return {
    id: 'network',
    claude: claudeNetworkHooks(),
    codex: Object.fromEntries(
      HOOK_EVENTS.map((e) => [e, [`{hooks=[{type="command",command="${hookCommand('codex', e)}"}]}`]]),
    ),
  }
}

/**
 * Host arguments that add Network Guard's hooks alone to a session: Claude through a `--settings` file sideby writes,
 * Codex through `-c hooks.*`. Nothing is written into a Host directory.
 */
export async function networkHookArgs(family: string, stateDir: string): Promise<string[]> {
  return sessionHookArgs(family, stateDir, [networkHookPart()])
}

/** The line a Claude Launch prints when the user's own `--settings` leaves no room for the session hooks. */
export function networkSettingsLine(env: Env): string {
  return prefersChinese(env)
    ? 'sideby：已经给了 `--settings`，这个会话里不会每条消息前检查网络（启动前已检查）。'
    : 'sideby: `--settings` is already given, so this session is not checked before each prompt (it was checked before starting).'
}

/** Once per Codex Account: Codex runs the hooks only after the user trusts them in `/hooks`. */
export async function codexNetworkTrustLine(
  stateDir: string,
  ref: string,
  env: Env,
): Promise<string | undefined> {
  const file = join(networkDir(stateDir), 'codex-trust-notices.json')
  let seen: string[] = []
  try {
    const v = JSON.parse(await readFile(file, 'utf8')) as { refs?: unknown }
    if (Array.isArray(v.refs)) seen = v.refs.filter((r): r is string => typeof r === 'string')
  } catch {
    // first notice
  }
  if (seen.includes(ref)) return undefined
  try {
    await writeFileAtomic(file, `${JSON.stringify({ refs: [...seen, ref] })}\n`, 0o600)
  } catch {
    // shown again next time
  }
  return prefersChinese(env)
    ? `sideby：Codex 要先信任 hook 才会在会话中检查网络：在 ${ref} 里输入 /hooks，信任 \`network-hook\`。之前只在启动前检查。`
    : `sideby: Codex checks the network inside a session only after you trust the hook: in ${ref}, type /hooks and trust \`network-hook\`. Until then it is checked only before starting.`
}

/**
 * Auto Handoff's Claude hook arguments with Network Guard's hooks added to its `--settings` file, written as a new
 * file next to Network Guard's own (Claude Code takes one `--settings`).
 */
export async function withClaudeNetworkHooks(
  hookArgs: readonly string[],
  stateDir: string,
): Promise<string[]> {
  return withClaudeHooks(
    hookArgs,
    claudeNetworkHooks(),
    join(networkDir(stateDir), 'claude-settings-handoff.json'),
  )
}

/** `args` without one run of arguments sideby added (Auto Handoff merges its session hooks into its own file). */
export function withoutArgs(args: readonly string[], drop: readonly string[]): string[] {
  if (!drop.length) return [...args]
  for (let i = 0; i + drop.length <= args.length; i++) {
    if (drop.every((d, j) => args[i + j] === d)) return [...args.slice(0, i), ...args.slice(i + drop.length)]
  }
  return [...args]
}

/**
 * Where one Account is checked, or why not: an API Account (`api`), or an endpoint set to a third party.
 * `at-launch` is never given (API Accounts are not checked, ADR-0079); it stays in the type for `--json` readers.
 */
export interface NetworkAccountRow {
  ref: string
  url?: string
  skip?: 'not-covered' | 'third-party' | 'at-launch' | 'api'
}

export interface NetworkTargetStatus {
  url: string
  /** Accounts checked at this address. */
  accounts: string[]
  status: EgressStatus | 'not-checked'
  loc?: string
  checkedAt?: string
  error?: string
  /** The address changed in the last day. */
  ipChanged: boolean
  /** ADR-0099 amendment: blocked because the address is not in `allowIp` while the country is allowed. */
  blockedByIp: boolean
}

/** The address each checked Account's requests take, with the environment of the first Account checked there. */
async function checkedTargets(
  accounts: readonly Account[],
  envFor: (account: Account) => Promise<Env>,
  fallback: Env,
): Promise<{ byUrl: Map<string, { accounts: string[]; env: Env }>; rows: NetworkAccountRow[] }> {
  const byUrl = new Map<string, { accounts: string[]; env: Env }>()
  const rows: NetworkAccountRow[] = []
  for (const a of accounts) {
    if (!(GUARDED_FAMILIES as readonly string[]).includes(a.family)) continue
    // API Accounts are never checked (ADR-0079), and their Secret File is not read for this.
    if (a.kind === 'api') {
      rows.push({ ref: a.ref, skip: 'api' })
      continue
    }
    let env: Env
    try {
      env = await envFor(a)
    } catch {
      env = fallback
    }
    const t = networkTarget(a, env)
    if ('url' in t) {
      const got = byUrl.get(t.url) ?? { accounts: [], env }
      got.accounts.push(a.ref)
      byUrl.set(t.url, got)
      rows.push({ ref: a.ref, url: t.url })
    } else rows.push({ ref: a.ref, skip: t.skip })
  }
  return { byUrl, rows }
}

/**
 * What `sideby network` and the Panel show (spec §3.35): the shared settings file and what it says, per address the
 * newest cached result, and per Account where it is checked or why not. Reads only the cache; `check` asks every
 * address now. A settings file that cannot be used is reported (`problem`), never thrown.
 */
export async function networkOverview(opts: {
  accounts: readonly Account[]
  env: Env
  envFor: (account: Account) => Promise<Env>
  check?: boolean
  fetcher?: TraceFetcher
  now?: () => Date
  print?: string
}): Promise<{
  guard: boolean
  allow: string[]
  /** ADR-0099 amendment: the exit addresses allowed besides the country; empty means any. */
  allowIp: string[]
  active: boolean
  ci: boolean
  file: string
  problem?: { state: 'newer' | 'unreadable'; reason: string }
  targets: NetworkTargetStatus[]
  accounts: NetworkAccountRow[]
}> {
  const guard = await readNetworkGuard(opts.env)
  const usable = guard.state === 'on' || guard.state === 'off'
  const allow = usable ? guard.allow : []
  const allowIp = usable ? guard.allowIp : []
  const dir = guardCacheDir(opts.env)
  const { byUrl, rows: accounts } = await checkedTargets(opts.accounts, opts.envFor, opts.env)
  const now = (opts.now?.() ?? new Date()).getTime()
  const targets: NetworkTargetStatus[] = []
  for (const [url, { accounts: refs, env }] of byUrl) {
    let entry: EgressEntry | null
    if (opts.check) {
      entry = (
        await refresh({
          url,
          env,
          dir,
          ...(opts.fetcher ? { fetcher: opts.fetcher } : {}),
          ...(opts.now ? { now: opts.now } : {}),
          ...(opts.print ? { print: opts.print } : {}),
        })
      ).entry
    } else entry = await readEntry(dir, cacheKey(url, env))
    const changed = entry?.ipChangedAt ? now - Date.parse(entry.ipChangedAt) < 24 * 3600_000 : false
    targets.push({
      url,
      accounts: refs,
      status: entry ? judge(entry, allow, allowIp) : 'not-checked',
      ...(entry?.loc ? { loc: entry.loc } : {}),
      ...(entry ? { checkedAt: entry.checkedAt } : {}),
      ...(entry?.error ? { error: entry.error } : {}),
      ipChanged: changed,
      blockedByIp: entry ? blockedByIp(entry, allow, allowIp) : false,
    })
  }
  const ci = inCi(opts.env)
  return {
    guard: guard.state === 'on',
    allow,
    allowIp,
    active: guard.state === 'on' && !ci,
    ci,
    file: guardConfigPath(opts.env),
    ...(guard.state === 'newer'
      ? { problem: { state: 'newer' as const, reason: `version ${guard.version}` } }
      : guard.state === 'unreadable'
        ? { problem: { state: 'unreadable' as const, reason: guard.reason } }
        : {}),
    targets,
    accounts,
  }
}

export type NetworkOverview = Awaited<ReturnType<typeof networkOverview>>

/** One trace address and the exit address it sees now, in clear; `error` when it could not tell. */
export interface NetworkExit {
  url: string
  ip?: string
  loc?: string
  error?: string
}

/**
 * ADR-0099 amendment: the exit address each vendor sees now, for `sideby network ip lock` and the Panel's "Add
 * current IP". Both trace addresses are asked, since a proxy may send them through different nodes, each with the
 * environment its Accounts are checked with (the process's when none is), so a locked address is the one the check
 * will see. The answers refresh the shared cache, which still keeps only a hash of the address.
 */
export async function networkExits(opts: {
  accounts: readonly Account[]
  env: Env
  envFor: (account: Account) => Promise<Env>
  fetcher?: TraceFetcher
  now?: () => Date
  print?: string
}): Promise<NetworkExit[]> {
  const { byUrl } = await checkedTargets(opts.accounts, opts.envFor, opts.env)
  const dir = guardCacheDir(opts.env)
  return Promise.all(
    [TRACE.anthropic, TRACE.chatgpt].map(async (url): Promise<NetworkExit> => {
      let text = ''
      const fetcher: TraceFetcher = async (...args) => {
        text = await (opts.fetcher ?? fetchTrace)(...args)
        return text
      }
      const { entry } = await refresh({
        url,
        env: byUrl.get(url)?.env ?? opts.env,
        dir,
        fetcher,
        ...(opts.now ? { now: opts.now } : {}),
        ...(opts.print ? { print: opts.print } : {}),
      })
      const ip = normalizeIp(parseTrace(text).ip)
      const error = ip ? entry.error : (entry.error ?? 'the answer named no address')
      return {
        url,
        ...(ip ? { ip } : {}),
        ...(entry.loc ? { loc: entry.loc } : {}),
        ...(error ? { error } : {}),
      }
    }),
  )
}

/**
 * The addresses `ip lock` adds: each one a trace address saw, once. Refused when none answered, so nothing is written
 * from a check that could not tell.
 */
export function lockIps(exits: readonly NetworkExit[]): string[] {
  const found = [...new Set(exits.flatMap((x) => (x.ip ? [x.ip] : [])))]
  if (!found.length)
    throw new UserError(
      `Could not find the current exit IP (${exits.map((x) => `${new URL(x.url).hostname}: ${x.error ?? 'no answer'}`).join('; ')}); nothing was changed. Check that the proxy is on, then run \`sideby network ip lock\` again.`,
      { code: 'network-unknown' },
    )
  return found
}

/** The package owns generic probes; sideby supplies only its accounts and cached Guard state. */
export async function networkDiagnose(
  opts: Parameters<typeof networkOverview>[0] & { probe?: ListenerProbe; system?: NetworkSystemDeps },
): Promise<NetworkDiagnosis> {
  const overview = await networkOverview({ ...opts, check: false })
  const diagnosis = await diagnoseNetwork({
    env: opts.env,
    targets: overview.targets.map((target) => ({
      url: target.url,
      guard: {
        status: target.status,
        ...(target.loc ? { loc: target.loc } : {}),
        ...(target.checkedAt ? { checkedAt: target.checkedAt } : {}),
        ...(target.error ? { error: target.error } : {}),
      },
    })),
    ...(opts.now ? { now: opts.now } : {}),
    ...(opts.probe ? { probe: opts.probe } : {}),
    ...(opts.system ? { system: opts.system } : {}),
  })
  // The generic package exposes origins only; sideby v1 keeps the exact Guard trace URLs its CLI callers correlate.
  const traceUrls = new Map(overview.targets.map((target) => [new URL(target.url).origin, target.url]))
  return {
    ...diagnosis,
    targets: diagnosis.targets.map((target) => ({ ...target, url: traceUrls.get(target.url) ?? target.url })),
  }
}

export interface NetworkChange {
  guard?: boolean
  allow?: string[]
  /** ADR-0099 amendment: addresses added to or taken out of `allowIp`, or the whole list (`set`; `[]` clears it). */
  allowIp?: { add: string[] } | { remove: string[] } | { set: string[] }
}

/** ADR-0099 amendment: the most exit addresses `allowIp` takes, the same as the coco-skills plugin's settings page. */
export const MAX_ALLOW_IP = 20

const notAnIp = (raw: string) =>
  new UserError(
    `"${raw}" is not an IP address; give one such as 203.0.113.7 or 2001:db8::7, or run \`sideby network ip lock\` to add the current one.`,
    { code: 'network-bad-ip' },
  )

/** Exit addresses as the settings file keeps them: one spelling each (`normalizeIp`), each once, in the order given. */
export function normalizeIps(ips: readonly string[]): string[] {
  const out: string[] = []
  for (const raw of ips) {
    const ip = normalizeIp(raw)
    if (!ip) throw notAnIp(raw)
    if (!out.includes(ip)) out.push(ip)
  }
  return out
}

/**
 * The values under `allowIp` in the file that are not addresses (the whole value when it is not a list), as written.
 * The parsed config drops them while the check is off, so turning it on, or taking one out, needs the file itself.
 */
async function badAllowIp(file: string): Promise<string[]> {
  let raw: unknown
  try {
    raw = (JSON.parse(await readFile(file, 'utf8')) as { allowIp?: unknown } | null)?.allowIp
  } catch {
    return []
  }
  if (raw === undefined) return []
  const shown = (x: unknown) => (typeof x === 'string' ? x : JSON.stringify(x))
  if (!Array.isArray(raw)) return [shown(raw)]
  return raw.filter((x) => normalizeIp(x) === undefined).map(shown)
}

/** `allowIp` after `change`, worked out again from each read of the file so a retry never drops another writer's. */
function nextAllowIp(current: string[], change: NetworkChange['allowIp'], ips: string[]): string[] {
  if (!change) return current
  if ('set' in change) return ips
  if ('add' in change) return [...current, ...ips.filter((ip) => !current.includes(ip))]
  return current.filter((ip) => !ips.includes(ip))
}

/** Country codes as config keeps them: upper case, two letters, each once, in the order given. */
export function normalizeAllow(codes: readonly string[]): string[] {
  const out: string[] = []
  for (const raw of codes) {
    const c = raw.trim().toUpperCase()
    if (!/^[A-Z]{2}$/.test(c))
      throw new UserError(
        `"${raw}" is not a country code; use two letters such as US or JP (ISO 3166-1 alpha-2).`,
        { code: 'network-bad-country' },
      )
    if (!out.includes(c)) out.push(c)
  }
  return out
}

/**
 * `sideby network on|off|allow|ip` and the Panel's network check (spec §3.35): changes the shared settings file
 * (ADR-0099), shown first (`apply: false`, which writes nothing) and written with `apply`. Turning it on with no allowed
 * country is refused, and so is a file this sideby cannot read or would downgrade. The write goes through only over the
 * bytes it was computed from; when someone changed the file meanwhile it reads again and tries once more, then refuses,
 * so `applied` always describes what the file now says.
 */
export async function setNetwork(
  env: Env,
  change: NetworkChange,
  opts: { apply: boolean; write?: typeof writeGuardConfig },
): Promise<{
  changed: boolean
  applied: boolean
  file: string
  before: { guard: boolean; allow: string[]; allowIp: string[] }
  after: { guard: boolean; allow: string[]; allowIp: string[] }
}> {
  const allow = change.allow ? normalizeAllow(change.allow) : undefined
  const ipChange = change.allowIp
  const given = ipChange
    ? 'set' in ipChange
      ? ipChange.set
      : 'add' in ipChange
        ? ipChange.add
        : ipChange.remove
    : []
  // `remove` also takes a value that is not an address, to take a typo out of the file; it is checked per read below.
  const removing = Boolean(ipChange && 'remove' in ipChange)
  const ips = removing ? [...new Set(given.flatMap((x) => normalizeIp(x) ?? []))] : normalizeIps(given)
  const typos = removing ? given.filter((x) => normalizeIp(x) === undefined) : []
  const file = guardConfigPath(env)
  const shown = shownGuardFile(env)
  // ADR-0099: only a write moves config `network`; a preview reads it as it would be moved.
  if (opts.apply) await readNetworkGuard(env, { migrate: true })
  for (let attempt = 1; ; attempt++) {
    const read = opts.apply
      ? await readGuardConfigWithDigest(file)
      : { config: await readNetworkGuard(env), digest: undefined }
    const cur = read.config
    if (cur.state === 'newer')
      throw new UserError(
        `${shown} has a newer format (version ${cur.version}) than this sideby understands, and writing it would undo that; update sideby with \`sideby update\`, then try again.`,
        { code: 'network-config' },
      )
    // ADR-0099 amendment: a list with a value that is not an address, while on, can still be repaired or turned off.
    const badList = cur.state === 'unreadable' && cur.allow !== undefined && cur.allowIp !== undefined
    if (cur.state === 'unreadable' && !(badList && (ipChange || change.guard === false)))
      throw new UserError(
        badList
          ? `${shown} has values under allowIp that are not IP addresses; take them out with \`sideby network ip remove <value> --yes\` (or \`sideby network ip clear --yes\`), or turn the check off, then try again.`
          : `${shown} cannot be read (${cur.reason}); fix the file or move it away, then try again.`,
        { code: 'network-config' },
      )
    const bad = await badAllowIp(file)
    const unknown = typos.filter((x) => !bad.includes(x))
    if (unknown.length) throw notAnIp(unknown[0]!)
    const before =
      cur.state === 'unreadable'
        ? { guard: (cur.allow ?? []).length > 0, allow: cur.allow ?? [], allowIp: cur.allowIp ?? [] }
        : { guard: cur.state === 'on', allow: cur.allow, allowIp: cur.allowIp }
    const after = {
      guard: change.guard ?? before.guard,
      allow: allow ?? before.allow,
      allowIp: nextAllowIp(before.allowIp, ipChange, ips),
    }
    // Refused before anything is written.
    if (after.guard && !after.allow.length)
      throw new UserError(
        change.guard
          ? 'Choose the countries first: `sideby network allow US JP` (the countries your requests may leave from), then `sideby network on`.'
          : 'Network checking is on, so at least one country must stay allowed; turn it off first with `sideby network off`.',
        { code: 'network-allow-empty' },
      )
    // Writing the list drops every value that is not an address, so an IP change with such values always writes.
    const ipChanged = after.allowIp.join(',') !== before.allowIp.join(',') || Boolean(ipChange && bad.length)
    if (after.guard && !ipChange && bad.length)
      throw new UserError(
        `${shown} has ${bad.map((x) => `"${x}"`).join(', ')} under allowIp, which ${bad.length > 1 ? 'are' : 'is'} not an IP address; with the check on, every Claude and Codex start would be refused. Take ${bad.length > 1 ? 'them' : 'it'} out with \`sideby network ip remove <value> --yes\` (or \`sideby network ip clear --yes\`), then turn the check on.`,
        { code: 'network-bad-ip' },
      )
    // ADR-0099 amendment: over the limit a change may only take addresses away, so an overfull file can still shrink.
    if (after.allowIp.length > MAX_ALLOW_IP && after.allowIp.some((ip) => !before.allowIp.includes(ip)))
      throw new UserError(
        `at most ${MAX_ALLOW_IP} exit IPs can be allowed, and this would make ${after.allowIp.length}; remove some first with \`sideby network ip remove <ip> --yes\`.`,
        { code: 'network-ip-limit' },
      )
    const changed =
      ipChanged || after.guard !== before.guard || after.allow.join(',') !== before.allow.join(',')
    if (!opts.apply || !changed) return { changed, applied: false, file, before, after }
    let wrote: 'written' | 'conflict'
    try {
      // ADR-0099 amendment: `allowIp` is written only when it changes, so other changes keep the file's list as it is.
      const body = {
        guard: after.guard,
        allow: after.allow,
        ...(ipChanged ? { allowIp: after.allowIp } : {}),
      }
      wrote = await (opts.write ?? writeGuardConfig)(file, body, { expect: read.digest })
    } catch (err) {
      throw new UserError(
        `could not write ${shown}: ${(err as Error).message.split(file).join(shown)}; check that the file and its folder are yours, then try again.`,
        { code: 'network-config' },
      )
    }
    if (wrote === 'written') return { changed, applied: true, file, before, after }
    if (attempt >= 2)
      throw new UserError(
        `${shown} kept changing while sideby was writing it, so nothing was changed; check what changes it, then try again.`,
        { code: 'network-conflict' },
      )
  }
}
