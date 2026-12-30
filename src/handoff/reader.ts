import type { Env, QuotaWindow } from '../types.ts'

export type HookInput = Record<string, unknown>

export interface HookReader {
  windows?(input: HookInput, env: Env, now: Date): Promise<QuotaWindow[] | null>
  limitHit?(input: HookInput, pressure: number | null, threshold: number): boolean
  /** ADR-0158: whether a `StopFailure` proves the Account's sign-in is gone; any other refusal is not that. */
  loginLost?(input: HookInput, env: Env): boolean
}

export function field(input: HookInput, ...names: string[]): string | undefined {
  for (const n of names) {
    const v = input[n]
    if (typeof v === 'string') return v
  }
  return undefined
}
