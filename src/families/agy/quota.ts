// Asks Antigravity CLI for the Main Account's Quota (spec §3.26, ADR-0048): `agy -p /usage --output-format json` runs
// the `/usage` command with agy's own sign-in and starts no model turn (`num_turns` 0, every token count 0; tried with
// agy 1.4.4 on 2026-10-21). sideby never reads the sign-in and sends no request of its own.
//
// A background check must never open a browser (ADR-0082). When agy cannot refresh its sign-in, `-p` prints a sign-in
// link, runs `open <link>` (`xdg-open` on Linux), looked up on PATH, and waits 60 s for the sign-in (agy 1.5.14,
// 2026-11-23). agy has no BROWSER or NO_BROWSER variable; it skips the browser in an SSH session, but then gives no
// sign that it waits. So the check puts sideby's own `open` first on agy's PATH: it opens nothing and leaves a mark,
// and sideby stops agy at once and says to sign in again.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile, rm, stat } from 'node:fs/promises'
import { delimiter, dirname, join } from 'node:path'
import { ownedFolder, writeFileAtomic } from '../../core/fs-safe.ts'
import { mapLimit } from '../../core/live-sessions-procs.ts'
import { IN_USE_MS } from '../../core/quota-fetch.ts'
import type { Account, QuotaFetch, QuotaFetchContext, QuotaResult, QuotaWindow } from '../../types.ts'
import { AGY_FORCE_FILE_TOKEN_VAR, agySelectArgs } from './layout.ts'

// WHY: agy's own time limit, under sideby's, so agy stops itself and can still print why (ADR-0118).
export const AGY_QUOTA_ARGS = ['-p', '/usage', '--output-format', 'json', '--print-timeout', '12s'] as const
/** WHY: no self-update while a background check runs; agy 1.4.2+ needs the word `true` (ADR-0118). */
export const AGY_QUOTA_ENV = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } as const
/** WHY: one line per `agy --version` that spent a model turn on /usage; those versions are never asked again (ADR-0118). */
const SPENT_FILE = 'turn-spent'
const MAX_SPENT_VERSIONS = 20
const VERSION_TIMEOUT_MS = 5_000
const SPENT_DETAIL =
  'Antigravity CLI used a model turn to answer /usage, so sideby stopped asking it for the quota; update it (`agy update`) and sideby asks again once its version changes'
/** WHY: default primary model group ranked by `sideby next agy`, pick commands, and Panel recommendations (ADR-0091). */
export const AGY_DEFAULT_PICK_GROUP = 'Gemini Models'
/** WHY: detect upstream removal of `--app_data_dir` without storing or echoing raw stderr (ADR-0048, ADR-0090). */
const MAX_ERR_PROBE = 512
const UNSUPPORTED_APP_DIR = /flag provided but not defined|unknown flag|--app_data_dir|-app_data_dir/i
/** agy answers in about 6 s; anything far larger than its answer is not one. */
const MAX_OUTPUT = 256 * 1024
/** agy's own limit, under sideby's `FETCH_TIMEOUT_MS`, so agy is stopped here and has time to exit. */
export const AGY_QUOTA_TIMEOUT_MS = 15_000
/** After SIGTERM, how long agy gets to exit before SIGKILL. */
const KILL_AFTER_MS = 2_000
/** How often the check looks for the sign-in mark. */
const MARK_POLL_MS = 200
/** Names agy may run to open its sign-in page. */
// Linux and WSL builds of agy may also try sensible-browser.
const OPENERS = ['open', 'xdg-open', 'sensible-browser'] as const
/** Where sideby's `open` leaves its mark; set only for the quota check. */
const MARK_VAR = 'SIDEBY_AGY_SIGN_IN_MARK'
const OPENER = `#!/bin/sh
# sideby's Antigravity CLI quota check (ADR-0082): agy asked to open its sign-in page. Open nothing, keep nothing of
# the address, only leave the mark sideby looks for.
[ -n "$${MARK_VAR}" ] && : > "$${MARK_VAR}"
exit 0
`

const failed = (detail: string): QuotaResult => ({ status: 'unavailable', reason: 'fetch-failed', detail })

const WINDOWS: Record<string, { label: string; minutes: number }> = {
  '5h': { label: '5h', minutes: 300 },
  weekly: { label: '7d', minutes: 7 * 24 * 60 },
}

/**
 * The Quota in agy's JSON answer: one window per bucket, named after its model group, since each limit covers only
 * that group's models. Only group names, windows, percentages and reset times are kept.
 */
export function agyQuota(answer: unknown, observedAt: string): QuotaResult | null {
  if (typeof answer !== 'object' || answer === null) return null
  const a = answer as { status?: unknown; error?: unknown; command?: { data?: { groups?: unknown } } }
  if (a.status !== 'SUCCESS') return null
  const groups = a.command?.data?.groups
  if (!Array.isArray(groups)) return null
  const windows: QuotaWindow[] = []
  let unmetered = 0
  for (const g of groups) {
    const name = typeof g?.name === 'string' ? g.name.slice(0, 60) : undefined
    if (!name || !Array.isArray(g.buckets)) continue
    for (const b of g.buckets) {
      // WHY: a disabled bucket is not metered; drawing it as unused would invent room beside a full one (ADR-0118).
      if (b?.disabled === true) {
        unmetered++
        continue
      }
      const w = WINDOWS[b?.window]
      const left = b?.remaining_fraction
      if (!w || typeof left !== 'number' || !Number.isFinite(left)) continue
      const resets = typeof b.reset_time === 'string' ? Date.parse(b.reset_time) : Number.NaN
      if (!Number.isFinite(resets)) continue
      windows.push({
        label: w.label,
        name,
        windowMinutes: w.minutes,
        usedPercent: Math.round(Math.min(1, Math.max(0, 1 - left)) * 100),
        resetsAt: new Date(resets).toISOString(),
      })
    }
  }
  return windows.length || unmetered ? { status: 'ok', windows, observedAt, source: 'agy /usage' } : null
}

/** Whether agy spent a model turn on the answer, which `/usage` must never do (ADR-0118). */
export function agySpentTurn(answer: unknown): boolean {
  if (typeof answer !== 'object' || answer === null) return false
  const a = answer as { num_turns?: unknown; usage?: unknown }
  if (typeof a.num_turns === 'number' && a.num_turns > 0) return true
  const usage = typeof a.usage === 'object' && a.usage !== null ? Object.values(a.usage) : []
  return usage.some((n) => typeof n === 'number' && n > 0)
}

/** `agy --version`, cut short; null when agy gives none within `VERSION_TIMEOUT_MS`. */
function agyVersion(env: NodeJS.ProcessEnv, cwd: string): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn('agy', ['--version'], { cwd, env, stdio: ['ignore', 'pipe', 'ignore'] })
    let out = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      resolve(null)
    }, VERSION_TIMEOUT_MS)
    child.stdout?.on('data', (b: Buffer) => {
      if (out.length < 200) out += b.toString('utf8')
    })
    child.on('error', () => {
      clearTimeout(timer)
      resolve(null)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const v = out.trim().slice(0, 120)
      resolve(code === 0 && v ? v : null)
    })
  })
}

/** Writes the versions that spent a turn, newest last, keeping at most `MAX_SPENT_VERSIONS`; false when it could not. */
async function writeSpent(file: string, versions: Set<string>): Promise<boolean> {
  const lines = [...versions].slice(-MAX_SPENT_VERSIONS)
  return writeFileAtomic(file, lines.length ? `${lines.join('\n')}\n` : '', 0o600).catch(() => false)
}

/** Why agy's answer gave no Quota, and what to do. agy's own words are only matched, never repeated. */
function errorDetail(account: Account, answer: unknown): string {
  const { status, error } = (answer ?? {}) as { status?: unknown; error?: unknown }
  if (status === 'SUCCESS')
    return 'Antigravity CLI answered in a form sideby does not recognise; update sideby'
  if (typeof error === 'string' && /auth/i.test(error))
    return `Antigravity CLI is not signed in; run \`sideby login ${account.ref}\` and sign in with Google`
  return 'Antigravity CLI could not report the quota; sideby asks again later, or start agy once'
}

const needsSignIn = (account: Account): QuotaResult => ({
  status: 'unavailable',
  reason: 'fetch-failed',
  detail: `Antigravity CLI needs a new sign-in; run \`sideby login ${account.ref}\` and sign in with Google`,
  loginExpired: true,
})

/** sideby's folder for the check, with its `open` in `bin`; null when it is not safe to use. */
async function checkFolder(stateDir: string): Promise<{ dir: string; bin: string } | null> {
  try {
    const dir = await ownedFolder(stateDir, ['quota', 'agy-run'], { create: true })
    const bin = await ownedFolder(stateDir, ['quota', 'agy-run', 'bin'], { create: true })
    if (!dir || !bin) return null
    for (const name of OPENERS) {
      const p = join(bin, name)
      // agy looks openers up on PATH and skips files that are not executable, so the mode matters too.
      const same = (await readFile(p, 'utf8').catch(() => null)) === OPENER
      const mode = (await stat(p).catch(() => null))?.mode
      if (!same || mode === undefined || (mode & 0o777) !== 0o700) await writeFileAtomic(p, OPENER, 0o700)
    }
    return { dir, bin }
  } catch {
    return null
  }
}

export async function fetchAgyQuota(
  account: Account,
  ctx: QuotaFetchContext,
  opts: { timeoutMs?: number; killAfterMs?: number } = {},
): Promise<QuotaResult> {
  if (ctx.signal.aborted) return failed('the quota check was stopped')
  const folder = await checkFolder(ctx.stateDir)
  // Without sideby's `open` first on PATH, agy could open a browser: it is not asked.
  if (!folder)
    return failed(
      `sideby's folder ${join(ctx.stateDir, 'quota')} is not safe to use; check its owner and mode`,
    )
  if (ctx.signal.aborted) return failed('the quota check was stopped')
  const mark = join(folder.dir, `sign-in-${randomBytes(8).toString('hex')}`)
  const env = {
    ...ctx.hostEnv,
    ...(account.isMain ? {} : { [AGY_FORCE_FILE_TOKEN_VAR]: '1' }),
    PATH: [folder.bin, ctx.hostEnv.PATH].filter(Boolean).join(delimiter),
    ...AGY_QUOTA_ENV,
    [MARK_VAR]: mark,
  }
  const spentFile = join(folder.dir, SPENT_FILE)
  let fromFile: string[]
  try {
    fromFile = (await readFile(spentFile, 'utf8'))
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT')
      return failed(`sideby cannot read ${spentFile}; check its owner and mode, then refresh`)
    fromFile = []
  }
  const spent = new Set(fromFile)
  // WHY: the version is read before /usage, so a turn is charged to the binary that ran it, never to a later one.
  const version = await agyVersion(env, folder.dir)
  if (version === null)
    return failed('Antigravity CLI did not report its version (`agy --version`); sideby asks again later')
  if (spent.has(version)) return failed(SPENT_DETAIL)
  // WHY: the guard must be writable before a request that could spend a turn leaves, or nothing would stop the next one.
  if (!(await writeSpent(spentFile, spent)))
    return failed(`sideby cannot write ${spentFile}; check its owner and mode, then refresh`)
  if (ctx.signal.aborted) return failed('the quota check was stopped')
  const child = spawn('agy', [...(ctx.hostArgs ?? agySelectArgs(account)), ...AGY_QUOTA_ARGS], {
    cwd: folder.dir,
    env,
    // WHY: stderr may carry a sign-in link (never stored or shown, ADR-0048); inspect at most 512 B for removed-flag errors (ADR-0090).
    stdio: ['ignore', 'pipe', account.isMain ? 'ignore' : 'pipe'],
  })
  const alive = () => child.exitCode === null && child.signalCode === null
  let killTimer: NodeJS.Timeout | undefined
  // SIGTERM lets agy print its answer and exit (it does within a second); SIGKILL if it does not.
  const stop = () => {
    if (!alive()) return
    child.kill('SIGTERM')
    killTimer ??= setTimeout(() => alive() && child.kill('SIGKILL'), opts.killAfterMs ?? KILL_AFTER_MS)
  }
  let signIn = false
  let timedOut = false
  const poll = setInterval(() => {
    if (!signIn && existsSync(mark)) {
      signIn = true
      stop()
    }
  }, MARK_POLL_MS)
  const deadline = setTimeout(() => {
    timedOut = true
    stop()
  }, opts.timeoutMs ?? AGY_QUOTA_TIMEOUT_MS)
  ctx.signal.addEventListener('abort', stop, { once: true })
  try {
    return await new Promise<QuotaResult>((resolve) => {
      const chunks: Buffer[] = []
      let size = 0
      const errChunks: Buffer[] = []
      let errSize = 0
      child.stdout?.on('data', (b: Buffer) => {
        size += b.length
        if (size > MAX_OUTPUT) return stop()
        chunks.push(b)
      })
      child.stderr?.on('data', (b: Buffer) => {
        const room = MAX_ERR_PROBE - errSize
        if (room <= 0) return
        errChunks.push(b.length > room ? b.subarray(0, room) : b)
        errSize += Math.min(b.length, room)
      })
      child.on('error', (err: NodeJS.ErrnoException) =>
        resolve(
          failed(
            err.code === 'ENOENT'
              ? 'Antigravity CLI is not installed or not on PATH; install it, then refresh'
              : `could not start Antigravity CLI (${err.code ?? 'error'})`,
          ),
        ),
      )
      const done = () => {
        // A process agy started may still hold the output open; let go of it so sideby itself can exit.
        child.stdout?.destroy()
        child.stderr?.destroy()
        const unsupportedFlag =
          !account.isMain && UNSUPPORTED_APP_DIR.test(Buffer.concat(errChunks).toString('utf8'))
        errChunks.length = 0
        if (signIn || existsSync(mark)) return resolve(needsSignIn(account))
        if (ctx.signal.aborted) return resolve(failed('the quota check was stopped'))
        let answer: unknown
        try {
          answer = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        } catch {
          answer = undefined
        }
        const quota = answer === undefined ? null : agyQuota(answer, ctx.now.toISOString())
        if (agySpentTurn(answer)) {
          void writeSpent(spentFile, new Set([...spent, version])).then((saved) =>
            resolve(
              saved
                ? (quota ?? failed(SPENT_DETAIL))
                : failed(
                    `${SPENT_DETAIL}. sideby could not save this in ${spentFile}; check its owner and mode`,
                  ),
            ),
          )
          return
        }
        if (quota) return resolve(quota)
        if (unsupportedFlag && answer === undefined)
          return resolve(
            failed(
              'This version of Antigravity CLI no longer accepts --app_data_dir for extra accounts; update sideby or use agy:main',
            ),
          )
        if (timedOut)
          return resolve(
            failed(
              `Antigravity CLI gave no answer within ${Math.round((opts.timeoutMs ?? AGY_QUOTA_TIMEOUT_MS) / 1000)} seconds; sideby asks again later`,
            ),
          )
        if (answer === undefined)
          return resolve(failed('Antigravity CLI exited without answering; sideby asks again later'))
        resolve(failed(errorDetail(account, answer)))
      }
      child.on('close', done)
      // A process agy started may keep its output open after agy ended: answer anyway.
      child.on('exit', () => setTimeout(done, 1_000).unref())
    })
  } finally {
    clearInterval(poll)
    clearTimeout(deadline)
    ctx.signal.removeEventListener('abort', stop)
    stop()
    if (killTimer && !alive()) clearTimeout(killTimer)
    await rm(mark, { force: true }).catch(() => {})
  }
}

const AGY_ACTIVITY_PATHS = [
  'conversation_summaries.db',
  'conversation_summaries.db-wal',
  'conversations',
] as const

/** WHY: agy -p /usage touches only logs/cache; conversation files update only on real turns, giving a zero-cost activity signal (ADR-0092). */
export async function agyLastActivityAt(
  account: Pick<Account, 'dir'> & { isMain?: boolean },
): Promise<number | undefined> {
  const own = await newestMtime(AGY_ACTIVITY_PATHS.map((p) => join(account.dir, p)))
  if (!account.isMain || (own !== undefined && Date.now() - own < IN_USE_MS)) return own
  const slots = await orcaSlotActivityAt(dirname(dirname(account.dir)))
  return own === undefined || (slots !== undefined && slots > own) ? slots : own
}

async function newestMtime(files: readonly string[]): Promise<number | undefined> {
  let newest: number | undefined
  await mapLimit(files, 64, async (file) => {
    const at = (await stat(file).catch(() => null))?.mtimeMs
    if (at !== undefined && (newest === undefined || at > newest)) newest = at
  })
  return newest
}

/**
 * WHY: ADR-0164 an Orca Chat of the Main Account keeps its conversation in Orca's own `agy-sessions/<id>`, not in the
 * Account's folder, so the Account looked idle while its Chats used it up. Only modification times are read.
 */
async function orcaSlotActivityAt(home: string): Promise<number | undefined> {
  const orca =
    process.platform === 'darwin'
      ? join(home, 'Library', 'Application Support', 'orca')
      : process.platform === 'win32'
        ? join(home, 'AppData', 'Roaming', 'orca')
        : join(home, '.config', 'orca')
  const root = join(orca, 'agy-sessions')
  const slots = await readdir(root).catch(() => [] as string[])
  return newestMtime(slots.flatMap((id) => AGY_ACTIVITY_PATHS.map((p) => join(root, id, p))))
}

export const agyQuotaFetch: QuotaFetch = {
  // WHY: ADR-0164 a 5-hour window went from 59% to used up between two asks 30 to 45 minutes apart.
  everyMinutes: 15,
  activeEveryMinutes: 5,
  jitterMinutes: 5,
  onlyWhenActive: true,
  serialGapMs: 3_000,
  lastActivityAt: agyLastActivityAt,
  summary:
    'Antigravity CLI asks Google for its quota only after local activity (every 5 minutes while the account is in use, one account at a time) or on refresh',
  fetch: fetchAgyQuota,
}
