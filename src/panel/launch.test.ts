import assert from 'node:assert/strict'
import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, it } from 'node:test'
import { asBuiltin, demoFamily, demoPlugin, seedDemoMain } from '../../testing/demo.ts'
import { withFakeHome } from '../../testing/index.ts'
import { createLaunchLink } from '../core/orca-launch-link.ts'
import { createRuntime } from '../runtime.ts'
import { createPanelHandler, LIVE_SESSIONS_SOURCE } from './handler.ts'
import type { OrcaDeps } from './orca.ts'

function call(
  port: number,
  path: string,
  method: string,
  headers: Record<string, string> = {},
  body?: object,
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, method, path, headers: { 'content-type': 'application/json', ...headers } },
      (res) => {
        let text = ''
        res.on('data', (d: Buffer) => (text += d))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }))
      },
    )
    req.on('error', reject)
    req.end(body ? JSON.stringify(body) : undefined)
  })
}

const close = (s: Server) =>
  new Promise<void>((r) => {
    s.close(() => r())
    s.closeAllConnections()
  })

describe('Orca Launch Link page', () => {
  it('shows the launch on GET without running it, and runs it only on a confirmed same-origin POST', async () => {
    await withFakeHome(async (h) => {
      await seedDemoMain(h.write)
      const runtime = () => createRuntime({ env: h.env, builtins: [asBuiltin(demoPlugin(demoFamily()))] })
      const rt = await runtime()
      const link = await createLaunchLink(rt.paths.stateDir, {
        repo: h.env.HOME!,
        prompt: 'Reply <b>OK</b>',
        title: 'Card task',
      })
      const calls: string[][] = []
      const orca: OrcaDeps = {
        run: async (args) => {
          calls.push(args)
          return { exitCode: 0, stdout: '{"ok":true,"result":{"outcome":{"kind":"terminal"}}}' }
        },
        envVar: async () => undefined,
      }
      let handler: ReturnType<typeof createPanelHandler> | undefined
      const server = createServer((req, res) => void handler!(req, res))
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
      const port = (server.address() as AddressInfo).port
      handler = createPanelHandler({
        runtime,
        allowedHosts: [`127.0.0.1:${port}`],
        lang: 'en',
        ...{ [LIVE_SESSIONS_SOURCE]: { orca } },
      })
      try {
        const page = await call(port, `/launch/${link.id}`, 'GET')
        assert.equal(page.status, 200)
        assert.ok(page.text.includes('Reply &lt;b&gt;OK&lt;/b&gt;'), 'the prompt is escaped')
        assert.ok(page.text.includes('Open in Orca'))
        assert.equal(calls.length, 0, 'a GET starts nothing')
        assert.equal((await call(port, `/launch/${'Z'.repeat(22)}`, 'GET')).status, 404)

        const confirm = /data-confirm="([^"]+)"/.exec(page.text)![1]!
        const origin = `http://127.0.0.1:${port}`
        const good = { origin, 'x-sideby-token': handler.token }
        const post = (headers: Record<string, string>, body: object) =>
          call(port, '/api/orca/launch', 'POST', headers, body)
        assert.equal((await post({ 'x-sideby-token': handler.token }, { id: link.id, confirm })).status, 403)
        assert.equal(
          (await post({ ...good, origin: 'http://evil.example' }, { id: link.id, confirm })).status,
          403,
        )
        assert.equal((await post({ origin }, { id: link.id, confirm })).status, 403)
        assert.equal((await post(good, { id: link.id, confirm: 'forged' })).status, 403)
        assert.equal(calls.length, 0, 'no refused POST reaches Orca')

        const ok = await post(good, { id: link.id, confirm })
        assert.equal(ok.status, 200, ok.text)
        const answer = JSON.parse(ok.text) as { launched: boolean; kind: string; next: string }
        assert.equal(answer.launched, true)
        assert.equal(answer.kind, 'terminal')
        assert.deepEqual(calls, [
          [
            'agent',
            'launch',
            '--agent',
            'claude',
            '--worktree',
            `path:${h.env.HOME}`,
            '--prompt=Reply <b>OK</b>',
            '--focus',
            '--json',
          ],
        ])
        assert.equal((await post(good, { id: link.id, confirm })).status, 403, 'a confirmation works once')
        const again = await post(good, { id: link.id, confirm: answer.next })
        assert.equal(again.status, 200, 'the link stays usable')
        const repeat = JSON.parse(again.text) as { launched: boolean; code: string; next: string }
        assert.deepEqual(
          [repeat.launched, repeat.code],
          [false, 'recent'],
          'a reopen within 10 minutes starts nothing',
        )
        assert.equal(calls.length, 1)
        const forced = await post(good, { id: link.id, confirm: repeat.next, force: true })
        assert.equal(JSON.parse(forced.text).launched, true, '"force" starts another on request')
        assert.equal(calls.length, 2)
      } finally {
        await close(server)
      }
    })
  })
})
