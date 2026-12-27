// Asks Claude Code for a subscription Account's Quota (spec §3.26, ADR-0063): `claude -p /usage
// --no-session-persistence --output-format json` runs the local `/usage` command with the Account's own sign-in and
// starts no model turn (`num_turns` 0, `total_cost_usd` 0, `local_command` "usage"; tried with Claude Code 2.1.314
// on 2026-10-30). sideby never reads the sign-in and sends no request of its own. Of the answer's text only the
// `Current session:` and `Current week (...)` lines are read; everything else in it (request counts, sessions,
// skills, subagents, MCP servers) is never kept, logged or returned.
import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { FileMemo } from '../../core/file-memo.ts'
import { ownedFolder } from '../../core/fs-safe.ts'
import { mapLimit } from '../../core/live-sessions-procs.ts'
import { IN_USE_MS } from '../../core/quota-fetch.ts'
import { USAGE_DAYS } from '../../core/quota-levels.ts'
import { API_ACCOUNT_DETAIL } from '../../core/quota-store.ts'
import type { Account, QuotaFetch, QuotaFetchContext, QuotaResult, QuotaWindow } from '../../types.ts'
import { saysLoginExpired } from './login-events.ts'
import { TAIL_BYTES, tailLinesWith } from './session-files.ts'
import { claudeFileUsageTimestamps, listJsonl } from './usage.ts'

/**
 * Hooks off and no MCP servers: a quota check is no session, so the user's hooks (notifications, loggers) must not
 * run for it and no MCP server needs starting. `/usage` itself needs neither.
 */
export const CLAUDE_QUOTA_ARGS = [
  '-p',
  '/usage',
  '--no-session-persistence',
  '--output-format',
  'json',
  '--settings',
  '{"disableAllHooks":true}',
  '--strict-mcp-config',
] as const
/** Claude Code answers in about 4 s with a few KB; anything far larger is not its answer. */
const MAX_OUTPUT = 512 * 1024
export const QUOTA_FETCH_SOURCE = 'claude /usage'

const failed = (detail: string): QuotaResult => ({ status: 'unavailable', reason: 'fetch-failed', detail })
const UNRECOGNISED = 'Claude Code answered /usage in a form sideby does not recognise; update sideby'
/**
 * WHY: what the local `/usage` answers with when no subscription login is in effect: only the session cost summary,
 * these five lines and nothing else (ADR-0071, amendment of 2026-12-27; Claude Code 2.1.358). A folder billed
 * through an API key or the Console answers the same, so it tells a lost sign-in only beside an earlier good answer
 * of the same Account. A text with any other line, a `Current …` one included, is not this form; lines end in LF or
 * CRLF, one line end may follow the last, and no other line separator may stand inside a line.
 */
const REST = '[^\\n\\r\\u2028\\u2029]*'
const COST_SUMMARY = new RegExp(
  `^Estimated cost:${REST}\\nTotal duration \\(API\\):${REST}\\nTotal duration \\(wall\\):${REST}\\nTotal code changes:${REST}\\nUsage:${REST}$`,
)
const isCostSummary = (text: string): boolean =>
  COST_SUMMARY.test(text.replace(/\r\n/g, '\n').replace(/\n$/, ''))
/** WHY: a line of the cost summary anywhere in the text: beside Quota lines the answer is of no known form (ADR-0071). */
const SUMMARY_LINE = /^(?:Estimated cost|Total duration \((?:API|wall)\)|Total code changes|Usage):/m
/**
 * WHY: all the local `/usage` says with a stored login it could not use just now: offline, or one the server
 * rejected, which Claude Code then removes (same ADR and version). It is never a lost sign-in by itself.
 */
const NO_NUMBERS = /^You are currently using your subscription[^\n]*$/i

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const SESSION = { label: '5h', minutes: 300 }
const WEEK = { label: '7d', minutes: 7 * 24 * 60 }
/** A reset a little in the past still counts: the answer is a few seconds old when read. */
const PAST_SLACK_MS = 5 * 60_000

/** The offset (ms) of `timeZone` from UTC at the instant `utc`. */
function zoneOffset(utc: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(utc))
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const wall = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour') % 24, n('minute'), n('second'))
  return wall - Math.floor(utc / 1000) * 1000
}

/** The instant a wall-clock time in `timeZone` names. */
function zonedInstant(y: number, mo: number, d: number, h: number, mi: number, timeZone: string): number {
  const wall = Date.UTC(y, mo, d, h, mi)
  let utc = wall - zoneOffset(wall, timeZone)
  utc = wall - zoneOffset(utc, timeZone)
  return utc
}

/** The calendar date of `now` in `timeZone`. */
function zonedDate(now: number, timeZone: string): { y: number; mo: number; d: number } {
  const local = new Date(now + zoneOffset(now, timeZone))
  return { y: local.getUTCFullYear(), mo: local.getUTCMonth(), d: local.getUTCDate() }
}

const RESET =
  /^resets (?:([A-Za-z]{3,9})\.? (\d{1,2})(?:,? (\d{4}))? at )?(\d{1,2})(?::(\d{2}))?\s?(am|pm) \(([A-Za-z0-9_+\-/]+)\)$/i

/**
 * The instant "resets Nov 2 at 4am (Asia/Singapore)" names: the first such time after now (a few minutes of slack)
 * within `minutes`, since Claude Code writes no year. A time without a date is today's or a later day's. Null when the
 * text does not parse, the time zone is unknown, or no such time falls in the window.
 */
export function resetInstant(text: string, now: number, minutes: number): number | null {
  const m = RESET.exec(text.trim())
  if (!m) return null
  const [, mon, day, year, hour = '', minute, ampm = '', timeZone = ''] = m
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
  } catch {
    return null
  }
  const h12 = Number(hour)
  const mi = minute === undefined ? 0 : Number(minute)
  if (h12 < 1 || h12 > 12 || mi > 59) return null
  const h = (h12 % 12) + (ampm.toLowerCase() === 'pm' ? 12 : 0)
  const fits = (t: number) => t >= now - PAST_SLACK_MS && t <= now + minutes * 60_000 + PAST_SLACK_MS
  const today = zonedDate(now, timeZone)
  const candidates: number[] = []
  if (mon !== undefined) {
    const mo = MONTHS.indexOf(mon.slice(0, 3).toLowerCase())
    const d = Number(day)
    if (mo < 0 || d < 1 || d > 31) return null
    for (const y of year ? [Number(year)] : [today.y - 1, today.y, today.y + 1]) {
      // A day the month does not have (Feb 30) rolls over in Date.UTC; such a time is not the one named.
      if (new Date(Date.UTC(y, mo, d)).getUTCDate() !== d) continue
      candidates.push(zonedInstant(y, mo, d, h, mi, timeZone))
    }
  } else {
    for (let i = -1; i <= Math.ceil(minutes / 1440) + 1; i++)
      candidates.push(zonedInstant(today.y, today.mo, today.d + i, h, mi, timeZone))
  }
  const ok = candidates.filter(fits).sort((a, b) => a - b)
  return ok[0] ?? null
}

const LINE = /^Current (session|week \(([^)\n]{1,60})\)):\s*(\d{1,3}(?:\.\d+)?)% used(?:\s*·\s*(.+))?$/

/**
 * The Quota in the text of Claude Code's `/usage` answer, or null when any `Current …` line does not parse (no
 * partial guess). `Current session` is the 5-hour window, `Current week (all models)` the weekly one, and a week for
 * one model (`Current week (Fable)`) a window named after it, which never counts toward Quota Pressure.
 */
export function usageQuota(text: string, now: number): QuotaWindow[] | null {
  const windows: QuotaWindow[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line.startsWith('Current ')) continue
    const m = LINE.exec(line)
    if (!m) return null
    const [, kind, model = '', pct, rest] = m
    // Claude Code 2.1.341 puts progress ("1h 55m of 5h", "day 7 of 7") before the reset; only the reset is read.
    const reset = rest
      ?.split('·')
      .map((s) => s.trim())
      .find((s) => /^resets /i.test(s))
    const used = Number(pct)
    if (!Number.isFinite(used) || used > 100) return null
    const all = kind === 'session' || model === 'all models'
    const w = kind === 'session' ? SESSION : WEEK
    if (!all && !/^[\w .\-+]+$/.test(model)) return null
    if (reset === undefined) {
      // A window nothing has used yet has no reset; there is nothing to show for it.
      if (used === 0) continue
      return null
    }
    const at = resetInstant(reset, now, w.minutes)
    if (at === null) return null
    windows.push({
      label: w.label,
      ...(all ? {} : { name: model.trim() }),
      windowMinutes: w.minutes,
      usedPercent: Math.round(used),
      resetsAt: new Date(at).toISOString(),
    })
  }
  return windows.some((w) => !w.name) ? windows : null
}

/**
 * The Quota in Claude Code's JSON answer, or why there is none (`kept`: `QuotaFetchContext.kept`, ADR-0071). Claude
 * Code's own words are only matched, never repeated: the text holds this computer's sessions, skills and MCP servers.
 */
export function claudeUsageAnswer(
  answer: unknown,
  account: Account,
  now: number,
  kept?: QuotaFetchContext['kept'],
): QuotaResult {
  if (typeof answer !== 'object' || answer === null) return failed(UNRECOGNISED)
  const a = answer as { result?: unknown; local_command?: unknown; is_error?: unknown; num_turns?: unknown }
  const text = typeof a.result === 'string' ? a.result : ''
  const local =
    a.local_command === 'usage' &&
    a.is_error !== true &&
    !(typeof a.num_turns === 'number' && a.num_turns > 0)
  const windows = local && !SUMMARY_LINE.test(text) ? usageQuota(text, now) : null
  if (windows)
    return { status: 'ok', windows, observedAt: new Date(now).toISOString(), source: QUOTA_FETCH_SOURCE }
  // A model turn is never read for sign-in words: its text may merely quote them (it is not a local /usage either).
  if (typeof a.num_turns === 'number' && a.num_turns > 0)
    return failed(
      'this Claude Code version cannot report quota through /usage; update Claude Code, then refresh',
    )
  // Only an answer with a known expiry phrase is an Expired Login (ADR-0071, Q10); a `/login` hint, "Not logged in" or
  // an API key problem alone is not. The cost summary beside an earlier good answer is one too (`COST_SUMMARY`).
  // Only Claude Code's own error result counts as an expiry by phrase.
  if (a.is_error === true && saysLoginExpired(text) && !/invalid api key/i.test(text))
    return {
      status: 'unavailable',
      reason: 'fetch-failed',
      detail: `Claude Code says the sign-in expired; run \`sideby login ${account.ref}\`, then refresh`,
      loginExpired: true,
    }
  if (/using your API key|API usage billing/i.test(text))
    // ADR-0071: `api-account` tells the core that an earlier good answer no longer shows a subscription here. It
    // is read before the `/login` hint, which such an answer may carry too.
    return { status: 'unavailable', reason: 'api-account', detail: API_ACCOUNT_DETAIL }
  if (/not logged in|please (?:run )?\/login|please log ?in/i.test(text))
    return failed(`Claude Code is not signed in; run \`sideby login ${account.ref}\`, then refresh`)
  if (!local)
    return failed(
      'this Claude Code version cannot report quota through /usage; update Claude Code, then refresh',
    )
  // WHY: a sign-in is judged gone only from an answer that is certainly the local `/usage` (ADR-0071): each of the
  // three fields present with exactly this value, and the text the cost summary alone. Any other form is a plain
  // failure below.
  const summaryOnly =
    a.local_command === 'usage' && a.is_error === false && a.num_turns === 0 && isCostSummary(text)
  if (summaryOnly) {
    if (!kept?.observedAt)
      return failed(
        `Claude Code reported no subscription quota for ${account.ref}: it is signed out, or billed through an API key or the Console; to use a subscription run \`sideby login ${account.ref}\`, then refresh`,
      )
    // ADR-0071: a repeat leaves the mark at the first time, so a later working turn can clear it; it then no
    // longer says the Account is signed out, which that turn may have disproved.
    if (kept.loginExpiredAt)
      return failed(
        `Claude Code still reports no subscription quota for ${account.ref}; if it is signed out, run \`sideby login ${account.ref}\`, then refresh`,
      )
    return {
      status: 'unavailable',
      reason: 'fetch-failed',
      detail: `Claude Code is signed out of ${account.ref}: it reported quota here before and now reports none; run \`sideby login ${account.ref}\`, then refresh`,
      loginExpired: true,
    }
  }
  if (NO_NUMBERS.test(text.trim()))
    return failed(
      'Claude Code gave no quota numbers this time (it may be offline); sideby asks again later, or refresh',
    )
  return failed(UNRECOGNISED)
}

export async function fetchClaudeQuota(account: Account, ctx: QuotaFetchContext): Promise<QuotaResult> {
  if (ctx.signal.aborted) return failed('the quota check was stopped; refresh to try again')
  if (account.kind === 'api') return failed('an API account has no subscription quota')
  // A folder of sideby's own, so Claude Code never starts in (or records) one of the user's projects.
  let cwd: string | null
  try {
    cwd = await ownedFolder(ctx.stateDir, ['quota', 'claude-run'], { create: true })
  } catch {
    cwd = null
  }
  if (!cwd)
    return failed(
      `sideby's folder ${join(ctx.stateDir, 'quota')} is not safe to use; check its owner and mode`,
    )
  const child = spawn('claude', [...CLAUDE_QUOTA_ARGS], {
    cwd,
    env: ctx.hostEnv,
    // stderr may name this computer's paths or settings: never read.
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  // Only this short-lived query process is ended, never a running Claude Code session.
  const stop = () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
  }
  ctx.signal.addEventListener('abort', stop, { once: true })
  try {
    return await new Promise<QuotaResult>((resolve) => {
      const chunks: Buffer[] = []
      let size = 0
      child.stdout.on('data', (b: Buffer) => {
        size += b.length
        if (size > MAX_OUTPUT) return stop()
        chunks.push(b)
      })
      child.on('error', (err: NodeJS.ErrnoException) =>
        resolve(
          failed(
            err.code === 'ENOENT'
              ? 'Claude Code is not installed or not on PATH; install it, then refresh'
              : `could not start Claude Code (${err.code ?? 'error'})`,
          ),
        ),
      )
      child.on('close', () => {
        if (ctx.signal.aborted) return resolve(failed('the quota check was stopped; refresh to try again'))
        if (size > MAX_OUTPUT) return resolve(failed(UNRECOGNISED))
        let answer: unknown
        try {
          answer = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        } catch {
          return resolve(failed('Claude Code exited without answering; sideby asks again later'))
        }
        resolve(claudeUsageAnswer(answer, account, ctx.now.getTime(), ctx.kept))
      })
    })
  } finally {
    ctx.signal.removeEventListener('abort', stop)
    stop()
  }
}

const DAY_MS = 86_400_000

interface ActivityEntry {
  complete: boolean
  past: number | null
  future?: number[]
}

const claudeActivityMemo = new FileMemo<ActivityEntry>()

function splitTimestamps(times: ArrayLike<number>, now: number): { past: number | null; future?: number[] } {
  let past = Number.NEGATIVE_INFINITY
  let future: number[] | undefined
  for (let i = 0; i < times.length; i++) {
    const t = times[i]!
    if (!Number.isFinite(t)) continue
    if (t <= now) {
      if (t > past) past = t
    } else {
      if (!future) future = []
      future.push(t)
    }
  }
  return { past: Number.isFinite(past) ? past : null, ...(future ? { future } : {}) }
}

function effectivePast(entry: ActivityEntry, now: number): number | null {
  let best = entry.past ?? Number.NEGATIVE_INFINITY
  if (entry.future) {
    for (const t of entry.future) if (t <= now && t > best) best = t
  }
  return Number.isFinite(best) ? best : null
}

function extractTailUsageTimestamps(lines: readonly string[]): number[] {
  const byKey = new Map<string, number>()
  for (let i = 0; i < lines.length; i++) {
    let row: {
      type?: unknown
      timestamp?: unknown
      requestId?: unknown
      message?: { id?: unknown; usage?: unknown }
    }
    try {
      row = JSON.parse(lines[i]!) as typeof row
    } catch {
      continue
    }
    if (row?.type !== 'assistant') continue
    const usage = row.message?.usage
    if (typeof usage !== 'object' || usage === null) continue
    const id = row.message?.id
    const key =
      typeof id === 'string' ? `i${id}` : typeof row.requestId === 'string' ? `r${row.requestId}` : `\0${i}`
    const at = typeof row.timestamp === 'string' ? Date.parse(row.timestamp) : Number.NaN
    byKey.set(key, at)
  }
  return [...byKey.values()]
}

/**
 * WHY: fast local Usage activity signal for `activeEveryMinutes` (ADR-0085, ADR-0092) that reads real assistant
 * usage timestamps from newest transcripts, ignores future timestamps just like Usage, and falls back to the
 * shared full-file Usage parser whenever a large (>256 KiB) non-usage tail hides recent activity.
 */
export async function claudeLastActivityAt(
  account: Pick<Account, 'dir'>,
  now = Date.now(),
): Promise<number | undefined> {
  const files = await listJsonl(join(account.dir, 'projects'))
  if (!files.length) return undefined
  const since = now - USAGE_DAYS * DAY_MS
  const statted = (
    await mapLimit(files, 64, async (file) => {
      const st = await stat(file).catch(() => null)
      return st?.isFile() && st.mtimeMs >= since ? { file, st } : null
    })
  )
    .filter((x): x is { file: string; st: import('node:fs').Stats } => x !== null)
    .sort((a, b) => b.st.mtimeMs - a.st.mtimeMs)
  if (!statted.length) return undefined
  const pass = claudeActivityMemo.pass(account.dir)
  let best = Number.NEGATIVE_INFINITY
  try {
    for (const { file, st } of statted) {
      // WHY: transcripts are sorted newest-first by mtime and `best` excludes future timestamps, so older mtime files cannot beat a verified active turn.
      if (Number.isFinite(best) && st.mtimeMs < best - 60_000) break
      const entry = await pass.get(file, st, async (): Promise<ActivityEntry> => {
        const tail = await tailLinesWith(file, '"usage"')
        const tailRes = splitTimestamps(extractTailUsageTimestamps(tail), now)
        if (st.size <= TAIL_BYTES) return { complete: true, ...tailRes }
        if (tailRes.past !== null && now - tailRes.past < IN_USE_MS) return { complete: false, ...tailRes }
        return { complete: true, ...splitTimestamps(await claudeFileUsageTimestamps(file), now) }
      })
      let at = effectivePast(entry, now)
      if (!entry.complete && (at === null || now - at >= IN_USE_MS)) {
        const full = splitTimestamps(await claudeFileUsageTimestamps(file), now)
        entry.complete = true
        entry.past = full.past
        entry.future = full.future
        at = effectivePast(entry, now)
      }
      if (at !== null && at > best) best = at
    }
  } finally {
    pass.done()
  }
  return Number.isFinite(best) ? best : undefined
}

export const claudeQuotaFetch: QuotaFetch = {
  everyMinutes: 15,
  // A long turn can fill the 5-hour window between two asks of 15 minutes (ADR-0085).
  activeEveryMinutes: 5,
  lastActivityAt: claudeLastActivityAt,
  summary:
    'Ask Claude Code for each account’s quota (its /usage command, no model turn) every 15 minutes, every 5 while the account is in use',
  fetch: fetchClaudeQuota,
}
