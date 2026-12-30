import { openWindows } from '../../core/quota-levels.ts'
import { field, type HookReader } from '../../handoff/reader.ts'
import { lastRateLimits } from './rate-limits.ts'

export const codexHookReader: HookReader = {
  async windows(input, _env, now) {
    const file = field(input, 'transcript_path')
    if (!file) return null
    const windows = await lastRateLimits(file)
    return windows
      ? openWindows({ status: 'ok', windows, observedAt: now.toISOString(), source: file }, now)
      : null
  },
}
