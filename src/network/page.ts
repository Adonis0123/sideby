// WHY: sideby chrome around the reusable Network document without importing accounts' 1.4 MB page-script/i18n modules.
import { createHash } from 'node:crypto'
import { renderNetworkPage as renderPortalNetworkPage } from 'network-portal'
import { FAVICON_SVG } from '../core/brand-mark.ts'
import { pageStyles } from '../panel/page-styles.ts'
import { type ResolvedTheme, resolveTheme } from '../panel/theme.ts'

const FAVICON_VERSION = createHash('sha256').update(FAVICON_SVG).digest('hex').slice(0, 10)
const STYLE_CACHE_MAX = 8
const styleCache = new Map<string, string>()

function cachedStyles(theme: ResolvedTheme): string {
  const key = `${theme.colorScheme}\0${theme.header}\0${theme.light.join(';')}\0${theme.dark.join(';')}`
  const hit = styleCache.get(key)
  if (hit !== undefined) return hit
  const css = pageStyles(theme)
  if (styleCache.size >= STYLE_CACHE_MAX) styleCache.delete(styleCache.keys().next().value!)
  styleCache.set(key, css)
  return css
}

export interface NetworkPageOptions {
  basePath: string
  token: string
  nonce?: string
  version?: string
  theme?: ResolvedTheme
  lang?: 'auto' | 'en' | 'zh'
}

export function renderNetworkPage(opts: NetworkPageOptions): string {
  const theme = opts.theme ?? resolveTheme(undefined)
  // WHY: a Portal serves this page under /panel/; only the Host root favicon carries the current surface's Network icon.
  const favicon = `/favicon.svg?v=${FAVICON_VERSION}`
  return renderPortalNetworkPage({
    basePath: opts.basePath,
    token: opts.token,
    ...(opts.nonce ? { nonce: opts.nonce } : {}),
    ...(opts.version ? { version: opts.version } : {}),
    ...(opts.lang ? { lang: opts.lang } : {}),
    hostStyles: cachedStyles(theme),
    favicon,
    tokenHeader: 'x-sideby-token',
    footer: 'sideby',
    chrome: { title: 'Network', header: theme.header },
  })
}
