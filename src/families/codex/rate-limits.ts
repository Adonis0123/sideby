import { open } from 'node:fs/promises'
import { isPlainObject } from '../../core/leaf-util.ts'
import type { QuotaWindow } from '../../types.ts'

type Obj = Record<string, unknown>

export const isObj = isPlainObject
export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

const MAX_RESETS_AT_SECONDS = 1e11

export function windowLabel(minutes: number): string {
  if (minutes === 300) return '5h'
  if (minutes === 10080) return '7d'
  return `${minutes}m`
}

function quotaWindow(raw: unknown): QuotaWindow | null {
  if (!isObj(raw)) return null
  const { used_percent: used, window_minutes: minutes, resets_at: resets } = raw
  if (!isNum(used) || !isNum(minutes) || minutes <= 0) return null
  if (!isNum(resets) || resets <= 0 || resets >= MAX_RESETS_AT_SECONDS) return null
  return {
    label: windowLabel(minutes),
    windowMinutes: minutes,
    usedPercent: used,
    resetsAt: new Date(resets * 1000).toISOString(),
  }
}

export function rateLimits(payload: Obj): { windows: QuotaWindow[]; plan?: string } | null {
  const rl = payload.rate_limits
  if (!isObj(rl)) return null
  if (rl.limit_id !== undefined && rl.limit_id !== 'codex') return null
  const primary = quotaWindow(rl.primary)
  if (!primary) return null
  const windows = [primary]
  if (rl.secondary !== null && rl.secondary !== undefined) {
    const secondary = quotaWindow(rl.secondary)
    if (!secondary) return null
    windows.push(secondary)
  }
  return { windows, ...(typeof rl.plan_type === 'string' ? { plan: rl.plan_type } : {}) }
}

const TAIL_BYTES = 256 * 1024

export async function lastRateLimits(file: string): Promise<QuotaWindow[] | null> {
  let text: string
  try {
    const fh = await open(file, 'r')
    try {
      const { size } = await fh.stat()
      const start = Math.max(0, size - TAIL_BYTES)
      const buf = Buffer.alloc(size - start)
      await fh.read(buf, 0, buf.length, start)
      text = buf.toString('utf8')
      if (start > 0) text = text.slice(text.indexOf('\n') + 1)
    } finally {
      await fh.close()
    }
  } catch {
    return null
  }
  const lines = text.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!
    if (!line.includes('rate_limits')) continue
    let o: unknown
    try {
      o = JSON.parse(line)
    } catch {
      continue
    }
    if (!isObj(o) || !isObj(o.payload) || o.payload.type !== 'token_count') continue
    const rl = rateLimits(o.payload)
    if (rl) return rl.windows
  }
  return null
}
