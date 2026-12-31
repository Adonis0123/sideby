// Asks the Grok CLI for an Account's Quota (spec §3.26, ADR-0025, ADR-0124): Grok Build 2.0+ answers
// `grok usage --json` directly, avoiding cold-starts of the deprecated `grok agent --no-leader stdio` daemon.
// Older Grok Builds that reject `usage --json` fall back to the ACP extension method `_x.ai/billing`.
// sideby never reads the token and never sends a request of its own; no session is started.
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
import { stripVTControlCharacters } from 'node:util'
import type { Account, QuotaFetch, QuotaFetchContext, QuotaResult } from '../../types.ts'
import { grokQuota, grokUsageQuota } from './quota-log.ts'

export const GROK_QUOTA_ARGS = ['agent', '--no-leader', 'stdio'] as const
export const GROK_BILLING_METHOD = '_x.ai/billing'
const EXIT_GRACE_MS = 10_000

const RETRY_MS = 1500
const METHOD_NOT_FOUND = -32601
/** `grok usage --json` is not supported by this Grok version; fall back to `_x.ai/billing` (ADR-0025). */
const NO_USAGE = Symbol('no-usage')
export const GROK_USAGE_ARGS = ['usage', '--json'] as const
const USAGE_TIMEOUT_MS = 15_000
const KILL_GRACE_MS = 5_000
const AUTH_REQUIRED = -32000
/**
 * WHY: older Grok Builds lack the `usage` subcommand and fail CLI parsing before starting a daemon (clap's
 * `unexpected argument '--json'` or `unrecognized subcommand 'usage'`). Matching line-by-line with horizontal
 * whitespace and binding the rejected token to `--json` or `usage` prevents cross-line `Usage:` headings,
 * OS/runtime errors (e.g. `Invalid argument (os error 22)`), and unrelated flags from falling back.
 */
const UNSUPPORTED_USAGE_PATTERNS = [
  /(?:unexpected|unknown|invalid|unrecognized)[ \t]+(?:subcommand|command)(?::[ \t]*|[ \t]+)(?:['"`]usage['"`](?:$|[ \t.,:;)])|usage(?:$|[ \t.,;)]))/i,
  /(?:unexpected|unknown|invalid|unrecognized)[ \t]+(?:argument|flag|option)(?::[ \t]*|[ \t]+)(?:['"`]--json['"`](?:$|[ \t.,:;)])|--json(?:$|[ \t.,;)]))/i,
  /(?:unexpected|unknown|unrecognized)[ \t]+argument(?::[ \t]*|[ \t]+)['"`]usage['"`](?:$|[ \t.,:;)])/i,
  /found[ \t]+argument[ \t]+['"`]?(?:--json|usage)['"`]?[ \t]+which[ \t]+wasn't[ \t]+expected/i,
  /subcommand[ \t]+['"`]?usage['"`]?[ \t]+wasn't[ \t]+recognized/i,
] as const

type FailedQuota = Extract<QuotaResult, { status: 'unavailable' }>

const failed = (detail: string): FailedQuota => ({ status: 'unavailable', reason: 'fetch-failed', detail })

function hasUnsupportedUsageStderr(err: string): boolean {
  return stripVTControlCharacters(err)
    .split(/\r?\n/)
    .some((line) => UNSUPPORTED_USAGE_PATTERNS.some((re) => re.test(line)))
}

function isJsonContainer(text: string): boolean {
  if (!text.startsWith('{') && !text.startsWith('[')) return false
  try {
    const parsed = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null
  } catch {
    return false
  }
}

function isHelpOrEmptyStdout(out: string): boolean {
  const clean = stripVTControlCharacters(out).trim()
  if (!clean) return true
  if (isJsonContainer(clean)) return false
  const lines = clean.split(/\r?\n/)
  if (
    lines.some((line) => {
      const t = line.trim()
      return t.startsWith('{') || isJsonContainer(t) || /^\[(?:$|["{[\d-]|(?:true|false|null)\b)/.test(t)
    })
  )
    return false
  return lines.some((line) => /^usage:[ \t]+\S/i.test(line.trim()))
}

function isUnsupportedUsage(code: number | null, out: string, err: string, hasJson: boolean): boolean {
  if (code === 0) return !out.trim() && !err.trim()
  if (code === null || hasJson) return false
  return hasUnsupportedUsageStderr(err) && isHelpOrEmptyStdout(out)
}

/** WHY: Grok's grok.com text means an API-key login, which has no subscription Quota: not an expired login. */
const mentionsGrokCom = (error: { data?: unknown; message?: unknown }): boolean =>
  `${typeof error.data === 'string' ? error.data : ''} ${typeof error.message === 'string' ? error.message : ''}`.includes(
    'grok.com',
  )

function errorDetail(account: Account, error: { code?: unknown; data?: unknown; message?: unknown }): string {
  if (error.code === METHOD_NOT_FOUND)
    return 'this Grok version cannot report the quota; update Grok, then refresh'
  if (error.code === AUTH_REQUIRED) {
    if (mentionsGrokCom(error))
      return 'this account is signed in with an API key, which has no subscription quota'
    return `Grok's sign-in for this account has expired; run \`sideby login ${account.ref}\``
  }
  return `Grok could not get the quota from xAI (error ${typeof error.code === 'number' ? error.code : 'unknown'}); sideby asks again later, or start Grok in this account once`
}

async function askBilling(account: Account, ctx: QuotaFetchContext): Promise<QuotaResult> {
  if (ctx.signal.aborted) return failed('the quota check was stopped')
  const child = spawn('grok', [...GROK_QUOTA_ARGS], {
    cwd: tmpdir(),
    env: { ...ctx.hostEnv, GROK_DISABLE_AUTOUPDATER: '1' },
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  const stop = () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
  }
  const finish = () => {
    child.stdin.end()
    const timer = setTimeout(stop, EXIT_GRACE_MS)
    timer.unref()
    child.once('exit', () => clearTimeout(timer))
    child.unref()
  }
  ctx.signal.addEventListener('abort', stop, { once: true })
  try {
    return await new Promise<QuotaResult>((resolve) => {
      const lines = createInterface({ input: child.stdout })
      let done = false
      const settle = (r: QuotaResult) => {
        if (done) return
        done = true
        lines.close()
        resolve(r)
      }
      child.on('error', (err: NodeJS.ErrnoException) =>
        settle(
          failed(
            err.code === 'ENOENT'
              ? 'Grok is not installed or not on PATH; install it, then refresh'
              : `could not start Grok (${err.code ?? 'error'})`,
          ),
        ),
      )
      // WHY: `close`, not `exit`: it comes after the last stdout line, so a last-moment answer counts.
      child.on('close', () => settle(failed('Grok exited without answering; sideby asks again later')))
      ctx.signal.addEventListener('abort', () => settle(failed('the quota check was stopped')), {
        once: true,
      })
      child.stdin.on('error', () => {})
      let id = 1
      const ask = () =>
        child.stdin.write(
          `${JSON.stringify({ jsonrpc: '2.0', id, method: GROK_BILLING_METHOD, params: {} })}\n`,
        )
      lines.on('line', (line) => {
        let msg: { id?: unknown; result?: unknown; error?: unknown }
        try {
          msg = JSON.parse(line)
        } catch {
          return
        }
        if (msg?.id !== id) return
        if (msg.error && typeof msg.error === 'object') {
          const error = msg.error as Record<string, unknown>
          const signIn = error.code === AUTH_REQUIRED && !mentionsGrokCom(error)
          // A login whose token just expired fails once: Grok sends the old token and refreshes it as it starts
          // (seen 2026-10-17), so the same process is asked once more after a moment. A sign-in request is asked
          // again too, so one passing -32000 never marks the login expired (ADR-0071).
          if (id === 1 && error.code !== METHOD_NOT_FOUND && (error.code !== AUTH_REQUIRED || signIn)) {
            id = 2
            setTimeout(() => {
              if (!done) ask()
            }, RETRY_MS).unref()
            return
          }
          const r = failed(errorDetail(account, error))
          // Grok asked twice for a sign-in while auth.json is still there: its login expired (ADR-0071; Grok Build
          // 1.0.98, 2026-12-03).
          settle(signIn ? { ...r, loginExpired: true } : r)
          return
        }
        const q = grokQuota(msg.result, ctx.now.toISOString(), 'grok agent')
        settle(q ?? failed('Grok answered in a form sideby does not recognise; update sideby'))
      })
      ask()
    })
  } finally {
    ctx.signal.removeEventListener('abort', stop)
    finish()
  }
}

/**
 * Grok Build 2.0's own `grok usage --json` (ADR-0124): Grok asks for the plan's usage with its own login; sideby keeps
 * only the numbers, the reset time and the plan. Grok's stderr is matched, never repeated.
 */
function askUsage(account: Account, ctx: QuotaFetchContext): Promise<QuotaResult | typeof NO_USAGE> {
  if (ctx.signal.aborted) return Promise.resolve(failed('the quota check was stopped'))
  return new Promise<QuotaResult | typeof NO_USAGE>((resolve) => {
    const child = spawn('grok', [...GROK_USAGE_ARGS], {
      cwd: tmpdir(),
      env: { ...ctx.hostEnv, GROK_DISABLE_AUTOUPDATER: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    let err = ''
    let done = false
    const settle = (r: QuotaResult | typeof NO_USAGE) => {
      if (done) return
      done = true
      clearTimeout(timer)
      ctx.signal.removeEventListener('abort', stop)
      resolve(r)
    }
    const end = () => {
      if (child.exitCode !== null || child.signalCode !== null) return
      child.kill('SIGTERM')
      const kill = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      }, KILL_GRACE_MS)
      kill.unref()
      child.once('exit', () => clearTimeout(kill))
    }
    const stop = () => {
      end()
      settle(failed('the quota check was stopped'))
    }
    const timer = setTimeout(() => {
      end()
      settle(failed('Grok took too long to report the quota; sideby asks again later'))
    }, USAGE_TIMEOUT_MS)
    timer.unref()
    ctx.signal.addEventListener('abort', stop, { once: true })
    child.stdout.on('data', (d: Buffer) => {
      if (out.length < 64_000) out += d
    })
    child.stderr.on('data', (d: Buffer) => {
      if (err.length < 8_000) err += d
    })
    child.on('error', (e: NodeJS.ErrnoException) =>
      settle(
        failed(
          e.code === 'ENOENT'
            ? 'Grok is not installed or not on PATH; install it, then refresh'
            : `could not start Grok (${e.code ?? 'error'})`,
        ),
      ),
    )
    child.on('close', (code) => {
      let answer: unknown
      try {
        answer = JSON.parse(out)
      } catch {}
      const q =
        answer === undefined || code !== 0
          ? null
          : grokUsageQuota(answer, ctx.now.toISOString(), 'grok usage')
      if (q) return settle(q)
      if (/not signed in/i.test(err))
        return settle(failed(`Grok is not signed in for this account; run \`sideby login ${account.ref}\``))
      if (/managed by your team/i.test(out + err))
        return settle({
          status: 'unavailable',
          reason: 'fetch-failed',
          detail: "this account's usage limits are managed by its team",
        })
      if (isUnsupportedUsage(code, out, err, answer !== undefined)) return settle(NO_USAGE)
      settle(
        failed(
          code === 0 && out.trim()
            ? 'Grok answered in a form sideby does not recognise; update sideby'
            : 'Grok could not report the quota; sideby asks again later, or start Grok in this account once',
        ),
      )
    })
  })
}

export async function fetchGrokQuota(account: Account, ctx: QuotaFetchContext): Promise<QuotaResult> {
  const r = await askUsage(account, ctx)
  return r === NO_USAGE ? askBilling(account, ctx) : r
}

export const grokQuotaFetch: QuotaFetch = {
  everyMinutes: 15,
  summary: "Grok asks xAI for each account's weekly or monthly quota, at most every 15 minutes",
  fetch: fetchGrokQuota,
}
