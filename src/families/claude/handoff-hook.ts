import { openWindows } from '../../core/quota-levels.ts'
import { field, type HookReader } from '../../handoff/reader.ts'
import { saysLoginLost } from './login-text.ts'
import { accountNameFromEnv, cacheStateDir, readQuotaCache } from './quota-cache.ts'

// WHY: in Claude Code's messages "rate limit" is a passing throttle, not a used-up window.
const USED_UP =
  /usage[ _]limit|(?<!rate )limit reached|out of (?:extra )?usage|hit your [\w -]{0,24}(?<!rate )limit/i

export const claudeHookReader: HookReader = {
  async windows(_input, env, now) {
    const name = accountNameFromEnv(env)
    if (!name) return null
    try {
      const cache = await readQuotaCache(cacheStateDir(env), name)
      if (cache.status !== 'ok') return null
      return openWindows({ ...cache, source: 'statusline' }, now)
    } catch {
      return null
    }
  },
  limitHit(input, pressure, threshold) {
    if (field(input, 'error') !== 'rate_limit') return false
    if (pressure !== null && pressure >= threshold) return true
    const text = `${field(input, 'error_details', 'errorDetails') ?? ''} ${field(input, 'last_assistant_message', 'lastAssistantMessage') ?? ''}`
    return USED_UP.test(text)
  },
  loginLost(input, env) {
    if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN) return false
    if (field(input, 'error') !== 'authentication_failed') return false
    return saysLoginLost(
      field(input, 'error_details', 'errorDetails') ?? '',
      field(input, 'last_assistant_message', 'lastAssistantMessage') ?? '',
    )
  },
}
