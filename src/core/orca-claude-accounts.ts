// The Claude accounts Orca keeps itself (spec §3.17 "Orca 的 Claude Chat", ADR-0157). Orca can move a chat between
// them at a limit, and so does Auto Handoff, so the user is told when both may act on one chat.
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { runBounded } from '../panel/orca.ts'
import type { Runtime } from '../runtime.ts'
import type { Env } from '../types.ts'
import { findOrcaBin } from './orca-chat.ts'

const KEEP_MS = 5 * 60_000
const KEEP_FAILED_MS = 60_000
// WHY: the page and the command wait for this, so finding `orca` and a child that ignores SIGTERM count too.
const WAIT_MS = 2000
const LIMITS = { timeoutMs: 1400, graceMs: 100 }
// WHY: what decides which Orca, and which of its profiles, answers.
const WHICH_ORCA = ['PATH', 'HOME', 'XDG_CONFIG_HOME', 'ORCA_USER_DATA_PATH', 'ORCA_ENVIRONMENT']

const kept = new Map<string, { until: number; count: Promise<number> }>()

async function ask(env: Env, run: typeof runBounded): Promise<number> {
  const began = performance.now()
  const bin = await findOrcaBin(env)
  if (!bin) return 0
  const left = WAIT_MS - (performance.now() - began)
  if (left < LIMITS.timeoutMs + LIMITS.graceMs) throw new Error('Orca was found too late to ask it')
  const args = ['account', 'list', '--agent', 'claude', '--json']
  const { exitCode, stdout } = await run(bin, args, env, LIMITS)
  const answer = JSON.parse(stdout)
  const accounts = answer?.result?.accounts
  const listed = Array.isArray(accounts) && accounts.every((a) => typeof a?.id === 'string' && a.id)
  if (exitCode !== 0 || answer?.ok !== true || !listed) throw new Error('Orca did not list its accounts')
  return accounts.length
}

/**
 * How many Claude accounts Orca keeps, 0 where Auto Handoff would not meet them or Orca does not say. ADR-0157: Orca's
 * CLI does not tell whether its "Switch accounts automatically" is on, and sideby does not read Orca's own files.
 */
export async function orcaClaudeAccounts(
  rt: Runtime,
  { now = Date.now(), run = runBounded } = {},
): Promise<number> {
  const s = rt.handoffSettings()
  if (!s.auto || !s.sameFamily) return 0
  if (!(await stat(join(rt.paths.home, '.orca')).catch(() => null))?.isDirectory()) return 0
  const key = JSON.stringify([rt.paths.home, ...WHICH_ORCA.map((k) => rt.env[k] ?? '')])
  const hit = kept.get(key)
  if (hit && now < hit.until) return hit.count
  const entry = { until: now + KEEP_MS, count: Promise.resolve(0) }
  const late = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('Orca did not answer in time')), WAIT_MS).unref()
  })
  entry.count = Promise.race([ask(rt.env, run), late]).catch(() => {
    entry.until = now + KEEP_FAILED_MS
    return 0
  })
  kept.set(key, entry)
  return entry.count
}
