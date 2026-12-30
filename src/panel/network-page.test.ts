import assert from 'node:assert/strict'
import { createServer, request as httpRequest } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, it } from 'node:test'
import { runInNewContext } from 'node:vm'
import type { NetworkDiagnosis } from '../core/network.ts'
import { createPanelHandler as createNetworkHandler } from '../network/panel.ts'
import type { Runtime } from '../runtime.ts'
import { createPanelHandler, PANEL_VIEW, type PanelHandlerOptions } from './handler.ts'
import { PAGE_SCRIPT } from './page-script.ts'

const DIAGNOSIS: NetworkDiagnosis = {
  checkedAt: '2026-11-23T10:00:00.000Z',
  system: {
    warp: { status: 'unavailable', state: 'unknown' },
    proxy: {
      status: 'available',
      pacEnabled: false,
      autoDiscoveryEnabled: false,
      protocols: [
        { protocol: 'http', enabled: true, host: '127.0.0.1', port: 7890 },
        { protocol: 'https', enabled: false },
        { protocol: 'socks', enabled: false },
      ],
    },
    dns: { status: 'available', nameservers: ['192.0.2.53'] },
    route: { status: 'available', interface: 'en0', gateway: '192.0.2.1' },
  },
  localProxyCandidates: [
    { label: 'Clash mixed', protocol: 'HTTP / SOCKS', host: '127.0.0.1', port: 7897, reachable: false },
  ],
  targets: [
    {
      url: 'https://api.example.com',
      proxy: 'http://127.0.0.1:7890',
      guardSupport: 'http-connect',
      listener: { host: '127.0.0.1', port: 7890, reachable: true },
      guard: { status: 'ok', loc: 'US', checkedAt: '2026-11-23T09:00:00.000Z' },
    },
    {
      url: 'https://other.example.com',
      proxy: 'socks5://127.0.0.1:1080',
      guardSupport: 'unsupported',
      listener: null,
      guard: { status: 'not-checked' },
    },
  ],
}

function request(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: string,
): Promise<{ status: number; text: string; headers: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      let text = ''
      res.on('data', (d: Buffer) => (text += d))
      res.on('end', () =>
        resolve({ status: res.statusCode ?? 0, text, headers: res.headers as Record<string, unknown> }),
      )
    })
    req.on('error', reject)
    req.end(body)
  })
}

async function serve(view: 'accounts' | 'network' | 'network-base' = 'network') {
  const calls = { diagnose: 0, online: 0 }
  const runtime = {
    config: {},
    networkDiagnose: async () => {
      calls.diagnose++
      return DIAGNOSIS
    },
    networkStatus: async () => {
      calls.online++
      throw new Error('online trace must not run')
    },
  } as unknown as Runtime
  let handler: ReturnType<typeof createPanelHandler> | undefined
  const server = createServer((req, res) => {
    void handler!(req, res).then((done) => {
      if (!done) res.writeHead(404).end()
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  const host = `127.0.0.1:${port}`
  const options = { runtime, allowedHosts: [host] } as unknown as PanelHandlerOptions
  handler =
    view === 'network'
      ? createNetworkHandler(options)
      : createPanelHandler({
          ...options,
          [PANEL_VIEW]: view === 'network-base' ? 'network' : view,
        } as PanelHandlerOptions)
  const good = {
    host,
    origin: `http://${host}`,
    'x-sideby-token': handler.token,
    'content-type': 'application/json',
  }
  const post = (path: string, body: unknown = {}, headers = good) =>
    request(port, 'POST', path, headers, JSON.stringify(body))
  const close = () =>
    new Promise<void>((r) => {
      server.close(() => r())
      server.closeAllConnections()
    })
  return { port, host, good, post, calls, close }
}

describe('network Panel routes', () => {
  it('serves the Portal-loadable page with sideby chrome and only the routes it needs, apart from the accounts view', async () => {
    const s = await serve()
    try {
      const page = await request(s.port, 'GET', '/', { host: s.host })
      assert.equal(page.status, 200)
      assert.match(page.text, /<h1>Network<\/h1>/)
      assert.match(page.text, /<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg\?v=[a-f0-9]+">/)
      assert.match(page.text, /<img src="\/favicon\.svg\?v=[a-f0-9]+" alt="">/)
      assert.doesNotMatch(page.text, /\/panel\/favicon\.svg/)
      assert.match(page.text, /"tokenHeader":"x-sideby-token"/)
      assert.match(page.text, /<footer class="foot muted small">sideby<\/footer>/)
      assert.doesNotMatch(page.text, /id="accounts"/)
      assert.match(String(page.headers['content-security-policy']), /default-src 'none'/)
      for (const path of ['/index.html', '/favicon.svg', '/icon.svg', '/api/health', '/api/session'])
        assert.equal((await request(s.port, 'GET', path, { host: s.host })).status, 200, path)
      for (const path of ['/api/state', '/api/themes', '/api/autostart'])
        assert.equal((await request(s.port, 'GET', path, { host: s.host })).status, 404, path)
      for (const path of ['/api/state', '/api/network/settings', '/api/panel/settings', '/api/ask/attach'])
        assert.equal((await s.post(path)).status, 404, path)
      const diagnosed = await s.post('/api/network/diagnose')
      assert.equal(diagnosed.status, 200)
      assert.deepEqual(JSON.parse(diagnosed.text), DIAGNOSIS)
      assert.equal(s.calls.diagnose, 1)
      assert.equal(s.calls.online, 0)
    } finally {
      await s.close()
    }
    const accounts = await serve('accounts')
    try {
      assert.equal((await request(accounts.port, 'GET', '/', { host: accounts.host })).status, 200)
      assert.notEqual(
        (await request(accounts.port, 'GET', '/api/state', { host: accounts.host })).status,
        404,
        'the accounts view mounts its state',
      )
    } finally {
      await accounts.close()
    }
    const panel = await import('../network/panel.ts')
    assert.equal(typeof panel.createPanelHandler, 'function')
    assert.equal(typeof panel.createRuntime, 'function')
  })

  it('keeps Host, Origin and token checks on allowed routes', async () => {
    const s = await serve()
    try {
      assert.equal((await request(s.port, 'GET', '/', { host: 'evil.test' })).status, 403)
      assert.equal(
        (await request(s.port, 'GET', '/api/session', { host: s.host, 'sec-fetch-site': 'cross-site' }))
          .status,
        403,
      )
      assert.equal(
        (await s.post('/api/network/diagnose', {}, { ...s.good, origin: 'http://evil.test' })).status,
        403,
      )
      assert.equal(
        (await s.post('/api/network/diagnose', {}, { ...s.good, 'x-sideby-token': 'wrong' })).status,
        403,
      )
      assert.equal(s.calls.diagnose, 0)
      // WHY: the Network entry answers GET itself to load fast, so its checks must stay the Panel's own.
      const base = await serve('network-base')
      const seen = async (p: typeof s, method: string, path: string, headers: Record<string, string>) => {
        const { date: _, ...sent } = (await request(p.port, method, path, headers)).headers
        const { status, text } = await request(p.port, method, path, headers)
        const plain = (x: string) =>
          x.replaceAll(p.good['x-sideby-token'], 'T').replace(/nonce(-|=")[\w+/=]+/g, 'nonce$1N')
        return { status, text: plain(text), sent: plain(JSON.stringify(sent)) }
      }
      const extras: Record<string, string>[] = [{}, { host: 'evil.test' }, { 'sec-fetch-site': 'cross-site' }]
      try {
        for (const method of ['GET', 'HEAD', 'PUT', 'POST'])
          for (const path of [
            '/',
            '/index.html',
            '/icon.svg',
            '/favicon.svg',
            '/api/health',
            '/api/session',
            '/x',
          ])
            for (const extra of extras)
              assert.deepEqual(
                await seen(s, method, path, { host: s.host, ...extra }),
                await seen(base, method, path, { host: base.host, ...extra }),
                `${method} ${path} ${JSON.stringify(extra)}`,
              )
      } finally {
        await base.close()
      }
    } finally {
      await s.close()
    }
  })
})

describe('accounts Network dialog integration', () => {
  it('sends what to add or remove, so a stale dialog never puts back an address removed elsewhere (ADR-0099 amendment)', async () => {
    const at = PAGE_SCRIPT.indexOf('  let netIpPending = 0')
    const end = PAGE_SCRIPT.indexOf('\n  function netIpRows()', at)
    assert.ok(at >= 0 && end > at)
    let server = ['198.51.100.9']
    const bodies: string[] = []
    const undo: (() => void)[] = []
    const ctx: Record<string, unknown> = {
      net: { allowIp: ['198.51.100.9', '203.0.113.7'], exits: null },
      dlg: { kind: 'net' },
      api: async (_path: string, body: { allowIpAdd?: string[]; allowIpRemove?: string[] }) => {
        bodies.push(JSON.stringify(body))
        const before = [...server]
        if (body.allowIpAdd) server = [...server, ...body.allowIpAdd.filter((x) => !server.includes(x))]
        if (body.allowIpRemove) server = server.filter((x) => !body.allowIpRemove!.includes(x))
        return { before: { allowIp: before }, after: { allowIp: [...server] } }
      },
      load: async () => {},
      netState: () => ({ allowIp: server }),
      renderNet: () => {},
      toast: (_text: string, o: { action?: { run: () => void } }) => {
        if (o.action) undo.push(o.action.run)
      },
      t: (key: string) => key,
    }
    runInNewContext(
      `let netSaving = Promise.resolve(); ${PAGE_SCRIPT.slice(at, end)}; this.add = netIpAdd; this.wait = () => netSaving`,
      ctx,
    )
    const input = { value: '203.0.113.60' }
    ;(ctx.add as (e: unknown) => void)({ preventDefault() {}, currentTarget: { elements: { ip: input } } })
    await (ctx.wait as () => Promise<void>)()
    assert.deepEqual(server, ['198.51.100.9', '203.0.113.60'])
    assert.equal(undo.length, 1)
    undo[0]!()
    await (ctx.wait as () => Promise<void>)()
    assert.deepEqual(server, ['198.51.100.9'])
    assert.deepEqual(bodies, [
      JSON.stringify({ confirm: true, allowIpAdd: ['203.0.113.60'] }),
      JSON.stringify({ confirm: true, allowIpRemove: ['203.0.113.60'] }),
    ])
  })
})
