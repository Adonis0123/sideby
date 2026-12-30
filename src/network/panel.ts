// WHY: Portal `kind: "panel"` entry for Network that serves GET routes immediately (~35ms cold) and lazy-loads
// runtime.ts + panel/handler.ts (~1.9s of accounts/doctor/family modules) only when a POST action runs.
import { createHash, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { FAVICON_SVG, ICON_SVG } from '../core/brand-mark.ts'
import { buildId, packageVersion } from '../core/version.ts'
import type { PanelHandler, PanelHandlerOptions } from '../panel/handler.ts'
import { resolveTheme } from '../panel/theme.ts'
import type { Runtime } from '../runtime.ts'
import { renderNetworkPage } from './page.ts'

export type NetworkPanelHandlerOptions = PanelHandlerOptions

const PANEL_VERSION = packageVersion()
const PANEL_LANGS = ['auto', 'en', 'zh'] as const
const STATIC_SVGS = {
  '/icon.svg': {
    body: Buffer.from(ICON_SVG, 'utf8'),
    etag: `"${createHash('sha256').update(ICON_SVG).digest('hex').slice(0, 16)}"`,
  },
  '/favicon.svg': {
    body: Buffer.from(FAVICON_SVG, 'utf8'),
    etag: `"${createHash('sha256').update(FAVICON_SVG).digest('hex').slice(0, 16)}"`,
  },
} as const
const NETWORK_GET_ROUTES = new Set([
  '/',
  '/index.html',
  '/favicon.svg',
  '/icon.svg',
  '/api/health',
  '/api/session',
])

function normalizeBase(p: string | undefined): string {
  if (!p || p === '/') return ''
  const withSlash = p.startsWith('/') ? p : `/${p}`
  return withSlash.replace(/\/+$/, '')
}

function resolveLang(lang: unknown): (typeof PANEL_LANGS)[number] {
  if (lang === undefined) return 'auto'
  const found = PANEL_LANGS.find((l) => l === lang)
  if (!found) throw new TypeError('panel lang must be "auto", "en" or "zh"')
  return found
}

function resolveBridge(name: 'ask' | 'open', value: unknown): void {
  if (value === undefined) return
  if (
    !value ||
    typeof value !== 'object' ||
    (value as { bridge?: unknown }).bridge !== 'postMessage' ||
    Object.keys(value).length !== 1
  )
    throw new TypeError(`panel ${name} must be { bridge: "postMessage" } or left out`)
}

function sendRawJson(res: ServerResponse, status: number, data: string): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(data)
}

export function createPanelHandler(options: NetworkPanelHandlerOptions): PanelHandler {
  const basePath = normalizeBase(options.basePath)
  const allowed = new Set(options.allowedHosts.map((h) => h.toLowerCase()))
  const version = options.version ?? PANEL_VERSION
  const build = buildId()
  const theme = resolveTheme(options.theme)
  const lang = resolveLang(options.lang)
  resolveBridge('ask', options.ask)
  resolveBridge('open', options.open)
  const token = randomBytes(32).toString('base64url')
  const healthJson = JSON.stringify({ app: 'sideby', version, build })
  const sessionJson = JSON.stringify({ token })

  let baseHandlerPromise: Promise<PanelHandler> | null = null

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    let reqUrl: URL
    try {
      reqUrl = new URL(req.url ?? '/', 'http://x')
    } catch {
      return false
    }
    const pathname = reqUrl.pathname
    if (basePath && pathname !== basePath && !pathname.startsWith(`${basePath}/`)) return false
    const sub = pathname.slice(basePath.length) || '/'
    const host = (req.headers.host ?? '').toLowerCase()
    if (!allowed.has(host)) {
      sendRawJson(res, 403, JSON.stringify({ error: 'host not allowed' }))
      return true
    }
    const method = req.method ?? 'GET'
    if (method === 'GET' || method === 'HEAD') {
      if (!NETWORK_GET_ROUTES.has(sub)) {
        sendRawJson(res, 404, JSON.stringify({ error: 'not found' }))
        return true
      }
      if (sub === '/' || sub === '/index.html') {
        const nonce = randomBytes(16).toString('base64')
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
          'content-security-policy': [
            "default-src 'none'",
            `script-src 'nonce-${nonce}'`,
            `style-src 'nonce-${nonce}'`,
            "connect-src 'self'",
            "img-src 'self' data:",
            "base-uri 'none'",
            "form-action 'none'",
            "frame-ancestors 'self'",
          ].join('; '),
        })
        res.end(
          method === 'HEAD' ? undefined : renderNetworkPage({ basePath, token, nonce, version, theme, lang }),
        )
        return true
      }
      if (sub === '/icon.svg' || sub === '/favicon.svg') {
        const asset = STATIC_SVGS[sub]
        if (req.headers['if-none-match'] === asset.etag) {
          res.writeHead(304, {
            etag: asset.etag,
            'cache-control': 'no-cache',
            'x-content-type-options': 'nosniff',
          })
          res.end()
          return true
        }
        res.writeHead(200, {
          'content-type': 'image/svg+xml; charset=utf-8',
          'cache-control': 'no-cache',
          etag: asset.etag,
          'x-content-type-options': 'nosniff',
        })
        res.end(method === 'HEAD' ? undefined : asset.body)
        return true
      }
      if (sub === '/api/health') {
        sendRawJson(res, 200, healthJson)
        return true
      }
      if (sub === '/api/session') {
        if (req.headers['sec-fetch-site'] === 'cross-site') {
          sendRawJson(res, 403, JSON.stringify({ error: 'origin not allowed' }))
          return true
        }
        sendRawJson(res, 200, sessionJson)
        return true
      }
    }
    if (method !== 'POST') {
      sendRawJson(res, 405, JSON.stringify({ error: 'method not allowed' }))
      return true
    }
    baseHandlerPromise ??= import('../panel/handler.ts').then((m) =>
      m.createPanelHandler({
        ...options,
        [m.PANEL_VIEW]: 'network',
        [m.PANEL_TOKEN]: token,
      } as PanelHandlerOptions),
    )
    return (await baseHandlerPromise)(req, res)
  }

  return Object.assign(handle, { token })
}

export async function createRuntime(
  opts?: Parameters<typeof import('../runtime.ts')['createRuntime']>[0],
): Promise<Runtime> {
  const mod = await import('../runtime.ts')
  return mod.createRuntime(opts)
}

export { renderNetworkPage } from './page.ts'
