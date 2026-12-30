// The Panel's `ask` option (ADR-0030): in a Portal that offers AI Tasks itself, the Panel hides its own "Let AI do
// it" button and every AI Task entry posts the task to the Portal instead of opening the Panel's dialog. Also the
// `ai-tasks.json` declaration the package ships, whose words must stay the Panel's.
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, it } from 'node:test'
import { runInNewContext } from 'node:vm'
import { withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import { createPanelHandler, type PanelHandlerOptions } from './handler.ts'
import { PAGE_SCRIPT } from './page-script.ts'

async function page(ask?: PanelHandlerOptions['ask']) {
  return withFakeHome(async (h) => {
    let handler: ReturnType<typeof createPanelHandler> | undefined
    const server = createServer((req, res) => {
      void handler!(req, res).then((done) => {
        if (!done) res.writeHead(404).end()
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const port = (server.address() as AddressInfo).port
    handler = createPanelHandler({
      runtime: () => createRuntime({ env: h.env }),
      allowedHosts: [`127.0.0.1:${port}`],
      ...(ask ? { ask } : {}),
    })
    try {
      return await new Promise<{ html: string; csp: string }>((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port, path: '/' }, (res) => {
          let html = ''
          res.on('data', (d: Buffer) => (html += d))
          res.on('end', () => resolve({ html, csp: String(res.headers['content-security-policy']) }))
        })
        req.on('error', reject)
        req.end()
      })
    } finally {
      await new Promise<void>((r) => {
        server.close(() => r())
        server.closeAllConnections()
      })
    }
  })
}

const boot = (html: string) =>
  JSON.parse(/<script type="application\/json" id="sideby-boot">(.*?)<\/script>/s.exec(html)![1]!)
const askButton = (html: string) => /<button id="ask-ai"[^>]*>/.exec(html)![0]

describe('Panel ask bridge', () => {
  it('tells the page about the bridge only with the option, never hides the button in the HTML, and refuses any other value', async () => {
    const plain = await page()
    const bridged = await page({ bridge: 'postMessage' })
    assert.ok(!askButton(plain.html).includes('hidden'))
    assert.equal(boot(plain.html).ask, null)
    // Regression: a Panel with the option opened on its own (not in a frame) must keep its "Let AI do it" button, so
    // the server cannot hide it; the page decides at load whether it sits in a frame.
    assert.ok(!askButton(bridged.html).includes('hidden'))
    assert.deepEqual(boot(bridged.html).ask, { bridge: 'postMessage' })
    // The CSP is the same either way, minus the per-response nonce.
    const noNonce = (csp: string) => csp.replace(/'nonce-[^']+'/g, "'nonce'")
    assert.equal(noNonce(bridged.csp), noNonce(plain.csp))
    assert.match(bridged.csp, /frame-ancestors 'self'/)
    for (const ask of [{ bridge: 'dialog' }, { bridge: 'postMessage', extra: 1 }, 'postMessage', null])
      assert.throws(
        () =>
          createPanelHandler({
            runtime: async () => {
              throw new Error('not used')
            },
            allowedHosts: ['127.0.0.1:1'],
            ask: ask as PanelHandlerOptions['ask'],
          }),
        TypeError,
      )
  })

  it('does not submit a fixed diagnosis when its delayed prompt check finishes after the dialog closes', async () => {
    const at = PAGE_SCRIPT.indexOf('  async function askOpen()')
    const src = PAGE_SCRIPT.slice(at, PAGE_SCRIPT.indexOf('\n\n  // Sign in:', at))
    let release!: (value: { prompt: string }) => void
    const pending = new Promise<{ prompt: string }>((resolve) => {
      release = resolve
    })
    const calls: string[] = []
    const ctx: Record<string, unknown> = {
      ak: { task: 'network-diagnose', prompt: 'same', busy: false },
      dlg: { kind: 'ask', el: { close: () => {} } },
      askUploadsDone: async () => {},
      renderAsk: () => {},
      askBody: () => ({ task: 'network-diagnose' }),
      api: async (path: string) => {
        calls.push(path)
        if (path === '/api/ask/prompt') return pending
        return { opened: true, terminal: 'orca', account: 'claude:main' }
      },
      toast: () => {},
      t: (key: string) => key,
      termName: (id: string) => id,
      copyText: () => {},
    }
    runInNewContext(`${src}; this.askOpen = askOpen`, ctx)
    const opening = (ctx.askOpen as () => Promise<void>)()
    await new Promise<void>((resolve) => setImmediate(resolve))
    assert.deepEqual(calls, ['/api/ask/prompt'])
    ;(ctx.dlg as { kind: string | null }).kind = null
    release({ prompt: 'same' })
    await opening
    assert.deepEqual(calls, ['/api/ask/prompt'], 'closing the dialog must cancel the confirmed submission')
  })
})
