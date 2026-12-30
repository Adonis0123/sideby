// WHY: ADR-0023. Read-only, and only `Local State` and the key names in `Local Storage/leveldb`: never Cookies, Login
// Data, IndexedDB or the Keychain, never a value, never the network. The Host-side ids are compared in memory and
// never leave this module. Chrome is started only through `DesktopDeps.exec`, so tests never start a real browser.
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, win32 } from 'node:path'
import { matchedOrigins, websiteDef } from '../families/browser.ts'
import type { Runtime } from '../runtime.ts'
import type { Account } from '../types.ts'
import { type BrowserConfig, editConfigBrowser } from './config.ts'
import { type DesktopDeps, depsFor, findApp } from './desktop-app.ts'
import { UserError } from './errors.ts'
import { cleanEmail } from './identity.ts'
import { localStorageKeys } from './leveldb-keys.ts'
import { askWindowsDirs, type WindowsDirs } from './windows-dirs.ts'

const OPEN = '/usr/bin/open'
export const CHROME = {
  title: 'Google Chrome',
  bundleId: 'com.google.Chrome',
  bundleNames: ['Google Chrome.app'],
}
export const CHROME_DOWNLOAD = 'https://www.google.com/chrome/'
const MAX_LOCAL_STATE = 16 * 1024 * 1024

export function chromeUserData(home: string): string {
  return join(home, 'Library', 'Application Support', 'Google', 'Chrome')
}

async function windowsDirs(deps: DesktopDeps, mount: string, problems: string[]): Promise<WindowsDirs> {
  const asked = await askWindowsDirs((file, args) => deps.exec(file, args), mount)
  if (asked) return asked
  const users = join(mount, 'c', 'Users')
  const withChrome: string[] = []
  for (const u of await readdir(users).catch(() => [] as string[])) {
    const st = await stat(
      join(users, u, 'AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Local State'),
    ).catch(() => null)
    if (st?.isFile()) withChrome.push(u)
  }
  if (withChrome.length > 1)
    problems.push(
      `several Windows users have Chrome data (${withChrome.join(', ')}) and cmd.exe did not say which is yours; check that WSL can run Windows programs (\`cmd.exe /c ver\`)`,
    )
  const only = withChrome.length === 1 ? withChrome[0] : undefined
  return {
    ...(only
      ? {
          localAppData: {
            win: `C:\\Users\\${only}\\AppData\\Local`,
            unix: join(users, only, 'AppData', 'Local'),
          },
        }
      : {}),
    programs: [],
  }
}

async function userDataFor(rt: Runtime, deps: DesktopDeps, problems: string[]): Promise<string | null> {
  if (deps.platform === 'darwin') return chromeUserData(rt.paths.home)
  if (!deps.wslMount) return null
  const win = await windowsDirs(deps, deps.wslMount, problems)
  return win.localAppData ? join(win.localAppData.unix, 'Google', 'Chrome', 'User Data') : null
}

// WHY: cmd.exe gives these a meaning even inside quotes.
const CMD_UNSAFE = /["%&|<>^\r\n]/

export interface BrowserProfile {
  dir: string
  name: string
  email?: string
  signIns: string[]
  changedAt?: string
}

export interface BrowserReport {
  enabled: boolean
  browser: string
  found: boolean
  profiles: BrowserProfile[]
  families: { matched: string[]; openOnly: string[] }
  sites: Record<string, string>
  choices: Record<string, string>
  /** WHY: `profiles` and `choices` are then empty because nothing is known, not because nothing was found. */
  unreadable?: 'denied' | 'failed'
  allowProgram?: string
  problems: string[]
}

interface ProfileEntry {
  dir: string
  name: string
  email?: string
}

class BrowserUnreadable extends UserError {
  readonly reason: 'denied' | 'failed'
  constructor(file: string, why: string, reason: 'denied' | 'failed') {
    super(
      reason === 'denied'
        ? `${file} could not be read: the system did not let this process open it (${why}); on macOS allow ${process.execPath} in System Settings > Privacy & Security > Full Disk Access, or run \`sideby browser\` in a terminal that may`
        : `${file} could not be read (${why}); open ${CHROME.title} once, then try again`,
      { code: 'browser-unreadable' },
    )
    this.reason = reason
  }
}

const errno = (e: unknown) => (e as NodeJS.ErrnoException | null)?.code ?? 'unknown error'
const unreadableFor = (file: string, e: unknown) =>
  new BrowserUnreadable(file, errno(e), ['EPERM', 'EACCES'].includes(errno(e)) ? 'denied' : 'failed')

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}$/

/**
 * WHY: nothing of `Local State` is kept but each profile's folder, display name and email. Throws
 * `BrowserUnreadable`, so no caller takes a failed read for "no browser users"; null is "no Chrome data".
 */
const localStateMemo = new Map<string, { sig: string; entries: ProfileEntry[] }>()

async function profileEntries(userData: string): Promise<ProfileEntry[] | null> {
  const file = join(userData, 'Local State')
  let text: string
  let sig: string
  try {
    const st = await stat(file)
    if (!st.isFile() || st.size > MAX_LOCAL_STATE)
      throw new BrowserUnreadable(file, 'not a readable file', 'failed')
    sig = `${st.ino}:${st.size}:${st.mtimeMs}`
    const hit = localStateMemo.get(file)
    if (hit?.sig === sig) return hit.entries
    text = await readFile(file, 'utf8')
  } catch (e) {
    if (e instanceof BrowserUnreadable) throw e
    if (errno(e) === 'ENOENT') return null
    throw unreadableFor(file, e)
  }
  let cache: unknown
  try {
    cache = (JSON.parse(text) as { profile?: { info_cache?: unknown } } | null)?.profile?.info_cache
  } catch {
    throw new BrowserUnreadable(file, 'not valid JSON', 'failed')
  }
  if (typeof cache !== 'object' || cache === null) return []
  const out: ProfileEntry[] = []
  for (const [dir, info] of Object.entries(cache)) {
    if (!/^[\w .-]{1,64}$/.test(dir) || dir.startsWith('.')) continue
    const n = (info as { name?: unknown } | null)?.name
    const name = typeof n === 'string' && n.trim() && !/\p{Cc}/u.test(n) ? n.trim().slice(0, 80) : dir
    const u = (info as { user_name?: unknown } | null)?.user_name
    const email = typeof u === 'string' && EMAIL.test(u.trim()) ? u.trim() : undefined
    out.push({ dir, name, ...(email ? { email } : {}) })
  }
  if (localStateMemo.size >= 8) localStateMemo.delete(localStateMemo.keys().next().value!)
  localStateMemo.set(file, { sig, entries: out })
  return out
}

const KEY_MEMO_MAX = 64
const PROFILE_CONCURRENCY = 6
type MemoKeys = {
  sig: string
  value: Awaited<ReturnType<typeof localStorageKeys>>
  lower: Map<string, string[]>
}
const keyMemo = new Map<string, MemoKeys>()

const isLevelDbData = (n: string) => n.endsWith('.ldb') || n.endsWith('.sst') || n.endsWith('.log')

async function profileKeys(dir: string, origins: readonly string[]): Promise<MemoKeys> {
  let sig = origins.join(',')
  try {
    // WHY: localStorageKeys reads only .ldb/.sst/.log files; statting only those in parallel cuts syscalls and avoids
    // cache misses from Chrome LOCK/LOG churn.
    const names = (await readdir(dir)).filter(isLevelDbData).sort()
    const stats = await Promise.all(names.map((n) => stat(join(dir, n)).catch(() => null)))
    for (let i = 0; i < names.length; i++) {
      const st = stats[i]
      if (st) sig += `|${names[i]}:${st.size}:${st.mtimeMs}:${st.ino}`
    }
  } catch (e) {
    return {
      sig,
      value: {
        keys: new Map<string, Set<string>>(),
        problems: errno(e) === 'ENOENT' ? [] : [`${dir} could not be read (${errno(e)})`],
      },
      lower: new Map(),
    }
  }
  const hit = keyMemo.get(dir)
  if (hit?.sig === sig) return hit
  const value = await localStorageKeys(dir, origins)
  const lower = new Map<string, string[]>()
  for (const [origin, set] of value.keys)
    lower.set(
      origin,
      [...set].map((k) => k.toLowerCase()),
    )
  const entry: MemoKeys = { sig, value, lower }
  if (keyMemo.size >= KEY_MEMO_MAX) keyMemo.delete(keyMemo.keys().next().value!)
  keyMemo.set(dir, entry)
  return entry
}

const BOUNDARY = /[A-Za-z0-9]/

function keyHasIdLower(k: string, i0: string): boolean {
  for (let i = k.indexOf(i0); i >= 0; i = k.indexOf(i0, i + 1)) {
    const before = k[i - 1]
    const after = k[i + i0.length]
    if ((before === undefined || !BOUNDARY.test(before)) && (after === undefined || !BOUNDARY.test(after)))
      return true
  }
  return false
}

export function keyHasId(key: string, id: string): boolean {
  return keyHasIdLower(key.toLowerCase(), id.toLowerCase())
}

function eligible(rt: Runtime, accounts: readonly Account[]): Account[] {
  return accounts.filter((a) => a.kind !== 'api' && websiteDef(rt.families, a.family))
}

const MIN_SIGN_IN_ID = 8

export async function browserReport(rt: Runtime, accounts: readonly Account[]): Promise<BrowserReport> {
  const enabled = rt.config.browser?.signIns === true
  const list = eligible(rt, accounts)
  const fams = [...new Set(list.map((a) => a.family))]
  const families = {
    matched: fams.filter((f) => websiteDef(rt.families, f)?.match),
    openOnly: fams.filter((f) => !websiteDef(rt.families, f)?.match),
  }
  const sites = Object.fromEntries(fams.map((f) => [f, websiteDef(rt.families, f)?.url ?? '']))
  const base = { enabled, browser: CHROME.title, families, sites, choices: {} as Record<string, string> }
  if (!enabled) return { ...base, found: false, profiles: [], problems: [] }
  const problems: string[] = []
  const userData = await userDataFor(rt, depsFor(rt), problems)
  if (userData === null) return { ...base, found: false, profiles: [], problems }
  let entries: ProfileEntry[] | null
  try {
    entries = await profileEntries(userData)
  } catch (e) {
    if (!(e instanceof BrowserUnreadable)) throw e
    const program =
      e.reason === 'denied' && depsFor(rt).platform === 'darwin' ? { allowProgram: process.execPath } : {}
    return {
      ...base,
      found: true,
      unreadable: e.reason,
      ...program,
      profiles: [],
      problems: [...problems, e.message],
    }
  }
  if (entries === null) return { ...base, found: false, profiles: [], problems }
  const origins = matchedOrigins(rt.families)
  const [idReads, keyReads, emails] = await Promise.all([
    Promise.all(
      list.map(async (a) => {
        const m = websiteDef(rt.families, a.family)?.match
        if (!m) return null
        try {
          const id = await m.signInId(a)
          if (typeof id === 'string' && id.trim().length >= MIN_SIGN_IN_ID) {
            const trimmed = id.trim()
            return { ok: true as const, ref: a.ref, origin: m.origin, idLower: trimmed.toLowerCase() }
          }
          return null
        } catch {
          return {
            ok: false as const,
            problem: `${a.ref}: the ${a.family} family could not read its sign-in id`,
          }
        }
      }),
    ),
    (async () => {
      const results = new Array<MemoKeys>(entries.length)
      let next = 0
      await Promise.all(
        Array.from({ length: Math.min(PROFILE_CONCURRENCY, entries.length) }, async () => {
          while (next < entries.length) {
            const i = next++
            results[i] = await profileKeys(
              join(userData, entries[i]!.dir, 'Local Storage', 'leveldb'),
              origins,
            )
          }
        }),
      )
      return results
    })(),
    Promise.all(list.map((a) => loginEmail(rt, a))),
  ])
  const ids: { ref: string; origin: string; idLower: string }[] = []
  for (const r of idReads) {
    if (!r) continue
    if (r.ok) ids.push({ ref: r.ref, origin: r.origin, idLower: r.idLower })
    else problems.push(r.problem)
  }
  const read: { e: ProfileEntry; counts: number[]; changedAt?: string }[] = []
  for (let idx = 0; idx < entries.length; idx++) {
    const e = entries[idx]!
    const memo = keyReads[idx]!
    const r = memo.value
    for (const p of r.problems) problems.push(`${e.name}: ${p}`)
    const counts = ids.map(({ origin, idLower }) => {
      const keys = memo.lower.get(origin)
      if (!keys) return 0
      let n = 0
      for (const k of keys) if (keyHasIdLower(k, idLower)) n++
      return n
    })
    const changedAt = 'changedAt' in r && r.changedAt ? new Date(r.changedAt).toISOString() : undefined
    read.push({ e, counts, ...(changedAt ? { changedAt } : {}) })
  }
  // WHY: a site may leave a key behind after a sign-out, so a trace far weaker than the strongest is dropped.
  const bestOfId = ids.map((_, i) => Math.max(0, ...read.map((x) => x.counts[i] as number)))
  const profiles: BrowserProfile[] = read.map(({ e, counts, changedAt }) => {
    const bestOfSite = (origin: string) =>
      Math.max(0, ...ids.map((x, i) => (x.origin === origin ? (counts[i] as number) : 0)))
    const signIns = ids
      .filter((x, i) => {
        const n = counts[i] as number
        return n > 0 && n * 2 >= (bestOfId[i] as number) && n * 2 >= bestOfSite(x.origin)
      })
      .map((x) => x.ref)
    return {
      dir: e.dir,
      name: e.name,
      ...(e.email ? { email: e.email } : {}),
      signIns,
      ...(changedAt ? { changedAt } : {}),
    }
  })
  narrowByEmail(list, emails, profiles)
  const choices = applyChoices(rt, list, profiles, problems)
  profiles.sort((a, b) => (b.changedAt ?? '').localeCompare(a.changedAt ?? '') || a.dir.localeCompare(b.dir))
  return { ...base, choices, found: true, profiles, problems }
}

async function loginEmail(rt: Runtime, account: Account): Promise<string | undefined> {
  try {
    return cleanEmail((await rt.families.get(account.family)?.identity?.(account))?.email)?.toLowerCase()
  } catch {
    return undefined
  }
}

function narrowByEmail(
  list: readonly Account[],
  emails: readonly (string | undefined)[],
  profiles: BrowserProfile[],
) {
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!
    const email = emails[i]
    if (!email) continue
    const same = (p: BrowserProfile) => p.email?.toLowerCase() === email
    const found = profiles.filter((p) => p.signIns.includes(a.ref))
    if (found.length > 1 && found.some(same)) {
      for (const p of found) if (!same(p)) p.signIns = p.signIns.filter((r) => r !== a.ref)
    } else if (!found.length) {
      const only = profiles.filter(same)
      if (only.length === 1) only[0]!.signIns.push(a.ref)
    }
  }
}

function applyChoices(
  rt: Runtime,
  list: readonly Account[],
  profiles: BrowserProfile[],
  problems: string[],
): Record<string, string> {
  const out: Record<string, string> = {}
  const chosen = rt.config.browser?.choices ?? {}
  for (const a of list) {
    const dir = chosen[a.ref]
    if (!dir) continue
    const p = profiles.find((x) => x.dir === dir)
    if (!p) {
      problems.push(
        `the browser user chosen for ${a.ref} (${dir}) is gone; finding it again (\`sideby browser set ${a.ref} --auto\` clears the choice)`,
      )
      continue
    }
    for (const x of profiles) x.signIns = x.signIns.filter((r) => r !== a.ref)
    p.signIns.push(a.ref)
    out[a.ref] = dir
  }
  return out
}

const FULL_DISK_ACCESS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles'

export async function openDiskAccessSettings(rt: Runtime): Promise<{ opened: true }> {
  const deps = depsFor(rt)
  if (deps.platform !== 'darwin' || (await deps.exec(OPEN, [FULL_DISK_ACCESS_URL])).code !== 0)
    throw new UserError(
      'could not open System Settings; on a Mac open System Settings > Privacy & Security > Full Disk Access yourself',
      { code: 'open-failed' },
    )
  return { opened: true }
}

export interface BrowserOpenResult {
  ref: string
  url: string
  profile: { dir: string; name: string }
  command: string[]
}

export async function openInBrowser(
  rt: Runtime,
  account: Account,
  profile?: string,
): Promise<BrowserOpenResult> {
  const deps = depsFor(rt)
  if (deps.platform !== 'darwin' && !deps.wslMount)
    throw new UserError(
      `opening a browser user works on macOS and WSL only for now (this is ${deps.platform}); open ${websiteDef(rt.families, account.family)?.url ?? 'the website'} yourself`,
      { code: 'unsupported' },
    )
  const site = websiteDef(rt.families, account.family)
  if (!site || account.kind === 'api' || !eligible(rt, [account]).length)
    throw new UserError(
      `${account.ref} has no website to open; only subscription accounts of Claude, Codex, Grok and plugin families that set \`website\` do`,
      {
        code: 'no-website',
      },
    )
  const problems: string[] = []
  const launch = await chromeLauncher(deps, problems)
  if (!launch)
    throw new UserError(`${CHROME.title} is not installed; get it from ${CHROME_DOWNLOAD}`, {
      code: 'not-installed',
    })
  const entries = (await profileEntries(launch.userData ?? chromeUserData(rt.paths.home))) ?? []
  if (!entries.length)
    throw new UserError(`${CHROME.title} has no browser users yet; open it once, then try again`, {
      code: 'no-profiles',
    })
  let pick: ProfileEntry
  const chosen = entries.find((e) => e.dir === rt.config.browser?.choices?.[account.ref])
  if (profile) pick = findProfile(entries, profile)
  else if (chosen) pick = chosen
  else {
    const report = rt.config.browser?.signIns === true ? await browserReport(rt, [account]) : undefined
    const found = report?.profiles.filter((p) => p.signIns.includes(account.ref)) ?? []
    if (found.length !== 1) {
      const why = !site.match
        ? `${site.url.replace('https://', '')} keeps nothing sideby can compare, so name the browser user`
        : !report
          ? `finding it is off (turn it on with \`sideby browser --enable\`)`
          : found.length
            ? `${found.length} browser users signed in to ${account.ref}`
            : `no browser user signed in to ${account.ref}`
      const choices = (found.length ? found : entries).map((e) => `${e.name} (${e.dir})`).join(', ')
      throw new UserError(`${why}; pass --profile with one of: ${choices}`, { code: 'profile-needed' })
    }
    const only = entries.find((e) => e.dir === found[0]?.dir)
    if (!only)
      throw new UserError('that browser user is gone; run `sideby browser` again', {
        code: 'profile-unknown',
      })
    pick = only
  }
  const [cmd, ...args] = launch.command(`--profile-directory=${pick.dir}`, site.url)
  const r = await deps.exec(cmd as string, args)
  if (r.code !== 0)
    throw new UserError(
      `could not open ${CHROME.title}: ${launch.windows ? `cmd.exe exited with ${r.code}` : r.stderr.trim() || `open exited with ${r.code}`}; open it once by hand, then try again`,
      { code: 'open-failed' },
    )
  return {
    ref: account.ref,
    url: site.url,
    profile: { dir: pick.dir, name: pick.name },
    command: [cmd as string, ...args],
  }
}

export interface VendorPageOpen {
  ref: string
  url: string
  profile?: { dir: string; name: string }
  command: string[]
}

/**
 * WHY: ADR-0072. A Limit Reset is spent on this page, so a `profile` that cannot be opened is an error, never a silent
 * fall back to another browser, which may hold another login. Only the url the loader checked is opened.
 */
export async function openVendorPage(
  rt: Runtime,
  account: Account,
  profile?: string,
): Promise<VendorPageOpen> {
  const url = account.kind === 'api' ? undefined : rt.families.get(account.family)?.limitReset?.vendorPage
  if (!url)
    throw new UserError(`${account.ref} has no page for limit resets; check the vendor's own usage page`, {
      code: 'no-limit-reset',
    })
  const deps = depsFor(rt)
  const run = async (cmd: string, args: readonly string[]) => (await deps.exec(cmd, args)).code === 0
  const canPick = deps.platform === 'darwin' || Boolean(deps.wslMount)
  if (profile) {
    if (!canPick)
      throw new UserError(
        `opening a browser user works on macOS and WSL only for now (this is ${deps.platform}); open ${url} yourself`,
        { code: 'unsupported' },
      )
    const problems: string[] = []
    const launch = await chromeLauncher(deps, problems)
    if (!launch)
      throw new UserError(
        `${CHROME.title} is not installed; get it from ${CHROME_DOWNLOAD}, or open ${url} yourself`,
        { code: 'not-installed' },
      )
    const entries = (await profileEntries(launch.userData ?? chromeUserData(rt.paths.home))) ?? []
    if (!entries.length)
      throw new UserError(`${CHROME.title} has no browser users yet; open it once, then try again`, {
        code: 'no-profiles',
      })
    const pick = findProfile(entries, profile)
    const [cmd, ...args] = launch.command(`--profile-directory=${pick.dir}`, url)
    if (!(await run(cmd as string, args)))
      throw new UserError(`could not open ${CHROME.title}; open ${url} yourself`, { code: 'open-failed' })
    return {
      ref: account.ref,
      url,
      profile: { dir: pick.dir, name: pick.name },
      command: [cmd as string, ...args],
    }
  }
  const chosen = rt.config.browser?.choices?.[account.ref]
  const findIt = rt.config.browser?.signIns === true
  if (canPick && (chosen || findIt)) {
    const problems: string[] = []
    const launch = await chromeLauncher(deps, problems).catch(() => null)
    const entries = launch
      ? ((await profileEntries(launch.userData ?? chromeUserData(rt.paths.home)).catch(() => null)) ?? [])
      : []
    let pick = chosen ? entries.find((e) => e.dir === chosen) : undefined
    if (launch && !pick && findIt) {
      const found = (await browserReport(rt, [account]).catch(() => undefined))?.profiles.filter((p) =>
        p.signIns.includes(account.ref),
      )
      if (found?.length === 1) pick = entries.find((e) => e.dir === found[0]?.dir)
    }
    if (launch && pick) {
      const [cmd, ...args] = launch.command(`--profile-directory=${pick.dir}`, url)
      if (await run(cmd as string, args))
        return {
          ref: account.ref,
          url,
          profile: { dir: pick.dir, name: pick.name },
          command: [cmd as string, ...args],
        }
    }
  }
  const command = deps.platform === 'darwin' ? [OPEN, url] : ['xdg-open', url]
  if (!(await run(command[0] as string, command.slice(1))))
    throw new UserError(`could not open a browser; open ${url} yourself`, { code: 'open-failed' })
  return { ref: account.ref, url, command }
}

function findProfile(entries: readonly ProfileEntry[], profile: string): ProfileEntry {
  const byDir = entries.find((e) => e.dir === profile)
  if (byDir) return byDir
  const p = profile.toLowerCase()
  const byName = entries.filter((e) => e.name.toLowerCase() === p)
  if (!byName.length) byName.push(...entries.filter((e) => e.email?.toLowerCase() === p))
  if (byName.length > 1)
    throw new UserError(
      `several browser users are named "${profile}"; pass the folder instead: ${byName.map((e) => e.dir).join(', ')}`,
      { code: 'profile-ambiguous' },
    )
  if (!byName[0])
    throw new UserError(
      `no browser user "${profile}"; choose one of: ${entries.map((e) => `${e.name} (${e.dir})`).join(', ')}`,
      { code: 'profile-unknown' },
    )
  return byName[0]
}

export interface BrowserChoice {
  ref: string
  profile: { dir: string; name: string } | null
  changed: boolean
}

export async function setBrowserChoice(
  rt: Runtime,
  account: Account,
  profile: string | null,
): Promise<BrowserChoice> {
  if (!websiteDef(rt.families, account.family) || account.kind === 'api' || !eligible(rt, [account]).length)
    throw new UserError(
      `${account.ref} has no website; only subscription accounts of Claude, Codex, Grok and plugin families that set \`website\` have a browser user`,
      { code: 'no-website' },
    )
  let pick: ProfileEntry | undefined
  if (profile !== null) {
    const problems: string[] = []
    const deps = depsFor(rt)
    const userData =
      deps.platform === 'darwin' || deps.wslMount ? await userDataFor(rt, deps, problems) : null
    const entries = userData ? ((await profileEntries(userData)) ?? []) : []
    if (!entries.length)
      throw new UserError(
        `${CHROME.title} has no browser users on this computer yet; open it once, then try again`,
        {
          code: 'no-profiles',
        },
      )
    pick = findProfile(entries, profile)
  }
  const r = await editConfigBrowser(rt.paths.configFile, (cur) => {
    const choices = { ...cur.choices }
    if (pick) choices[account.ref] = pick.dir
    else delete choices[account.ref]
    const next: BrowserConfig = { ...cur, choices }
    if (!Object.keys(choices).length) delete next.choices
    return next
  })
  rt.config.browser = r.after
  return { ref: account.ref, profile: pick ? { dir: pick.dir, name: pick.name } : null, changed: r.changed }
}

interface ChromeLauncher {
  userData?: string
  windows: boolean
  command(...chromeArgs: string[]): string[]
}

async function chromeLauncher(deps: DesktopDeps, problems: string[]): Promise<ChromeLauncher | null> {
  if (deps.platform === 'darwin') {
    const app = await findApp(CHROME, deps, { spotlight: true })
    return app && { windows: false, command: (...a) => [OPEN, '-na', app.path, '--args', ...a] }
  }
  const mount = deps.wslMount as string
  const win = await windowsDirs(deps, mount, problems)
  const local = win.localAppData
  if (!local) return null
  for (const d of [...win.programs, local]) {
    const exe = join(d.unix, 'Google', 'Chrome', 'Application', 'chrome.exe')
    if (!(await stat(exe).catch(() => null))?.isFile()) continue
    const winExe = win32.join(d.win, 'Google', 'Chrome', 'Application', 'chrome.exe')
    if (CMD_UNSAFE.test(winExe)) continue
    const cmd = join(mount, 'c', 'Windows', 'System32', 'cmd.exe')
    return {
      userData: join(local.unix, 'Google', 'Chrome', 'User Data'),
      windows: true,
      command: (...a) => [cmd, '/d', '/c', 'start', '', winExe, ...a],
    }
  }
  return null
}

export const BROWSER_READS = [
  "the name of each Google Chrome browser user and the Google account email it uses in Chrome (from Chrome's Local State)",
  'the key names claude.ai, chatgpt.com, grok.com and the websites of plugin tools that declare one keep in each browser user’s Local Storage, never their values',
  'the account id in each Claude, Codex and Grok login file, and the one a plugin tool reads from its own, only to compare; it is never shown or saved',
] as const

export interface BrowserSwitch {
  enabled: boolean
  changed: boolean
  applied: boolean
  file: string
  reads: readonly string[]
}

export async function setBrowserSignIns(
  rt: Runtime,
  on: boolean,
  opts: { apply: boolean },
): Promise<BrowserSwitch> {
  const r = await editConfigBrowser(
    rt.paths.configFile,
    (cur) => {
      const next: BrowserConfig = { ...cur }
      if (on) next.signIns = true
      else delete next.signIns
      return next
    },
    { dryRun: !opts.apply },
  )
  return {
    enabled: on,
    changed: r.changed,
    applied: opts.apply && r.changed,
    file: rt.paths.configFile,
    reads: BROWSER_READS,
  }
}
