// The Panel's `open` option and config `editor` (spec §3.30, ADR-0033 amendment): in a Portal that opens files itself,
// "Open settings.json" asks the server only where the real file is and posts that path to the Portal; on its own, the
// server opens the file with config `editor`. No test starts a program: every one goes through a fake `exec`.
import assert from 'node:assert/strict'
import { readFile, symlink } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import { createPanelHandler, type PanelHandlerOptions } from './handler.ts'

const SECRET = 'fake-key-never-shown'

async function withPanel(
  h: FakeHome,
  open: PanelHandlerOptions['open'] | undefined,
  fn: (p: {
    port: number
    calls: { cmd: string; args: readonly string[] }[]
    get: (path: string) => Promise<string>
    post: (path: string, body: unknown) => Promise<{ status: number; body: Record<string, unknown> }>
  }) => Promise<void>,
) {
  const calls: { cmd: string; args: readonly string[] }[] = []
  let handler: ReturnType<typeof createPanelHandler> | undefined
  const server = createServer((req, res) => {
    void handler!(req, res).then((done) => {
      if (!done) res.writeHead(404).end()
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  handler = createPanelHandler({
    runtime: () =>
      createRuntime({
        env: { ...h.env, PATH: h.bin },
        desktop: {
          platform: 'darwin',
          appDirs: [h.path('Applications')],
          exec: async (cmd, args) => {
            calls.push({ cmd, args })
            return { code: 0, stdout: '', stderr: '' }
          },
        },
      }),
    allowedHosts: [`127.0.0.1:${port}`],
    ...(open ? { open } : {}),
  })
  const send = (method: string, path: string, body?: string) =>
    new Promise<{ status: number; text: string }>((resolve, reject) => {
      const headers: Record<string, string> = { host: `127.0.0.1:${port}` }
      if (body !== undefined)
        Object.assign(headers, {
          'content-type': 'application/json',
          origin: `http://127.0.0.1:${port}`,
          'x-sideby-token': handler!.token,
        })
      const req = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
        let text = ''
        res.on('data', (d: Buffer) => (text += d))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }))
      })
      req.on('error', reject)
      req.end(body)
    })
  try {
    await fn({
      port,
      calls,
      get: async (path) => (await send('GET', path)).text,
      post: async (path, body) => {
        const r = await send('POST', path, JSON.stringify(body))
        return { status: r.status, body: JSON.parse(r.text || '{}') as Record<string, unknown> }
      },
    })
  } finally {
    await new Promise<void>((r) => {
      server.close(() => r())
      server.closeAllConnections()
    })
  }
}

async function seed(h: FakeHome) {
  await h.write('.claude/settings.json', JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: SECRET } }))
  await h.mkdir('.claude-work')
  await symlink(h.path('.claude/settings.json'), h.path('.claude-work/settings.json'))
}

describe('Panel open bridge', () => {
  it('answers the real path to the bridge and starts nothing; without it opens the file with config `editor`', async () => {
    await withFakeHome(async (h) => {
      await seed(h)
      await withPanel(h, { bridge: 'postMessage' }, async ({ post, calls }) => {
        const r = await post('/api/account/edit-settings', { account: 'claude:work', open: false })
        assert.equal(r.status, 200)
        assert.equal(r.body.realPath, h.path('.claude/settings.json'))
        assert.equal(r.body.path, '~/.claude-work/settings.json')
        assert.equal(r.body.target, '~/.claude/settings.json')
        assert.deepEqual(r.body.sharedWith, ['claude:main'])
        assert.equal(r.body.opened, false)
        assert.deepEqual(calls, [])
        assert.ok(!JSON.stringify(r.body).includes(SECRET))
        assert.equal(
          (await post('/api/account/edit-settings', { account: 'claude:work', open: 'no' })).status,
          400,
        )
        const opened = await post('/api/account/edit-settings', { account: 'claude:work' })
        assert.equal(opened.body.opened, true)
        assert.equal(opened.body.realPath, undefined)
        assert.deepEqual(calls, [{ cmd: '/usr/bin/open', args: ['-t', h.path('.claude/settings.json')] }])
      })
    })
    await withFakeHome(async (h) => {
      await seed(h)
      const cli = await h.write('Applications/Cursor.app/Contents/Resources/app/bin/cursor', '', 0o755)
      await withPanel(h, undefined, async ({ get, post, calls }) => {
        assert.equal(JSON.parse(await get('/api/state')).editor, 'system')
        const set = await post('/api/editor', { editor: 'cursor' })
        assert.deepEqual([set.status, set.body.editor], [200, 'cursor'])
        const config = h.path('.config/sideby/config.json')
        assert.equal(JSON.parse(await readFile(config, 'utf8')).editor, 'cursor')
        assert.equal(JSON.parse(await get('/api/state')).editor, 'cursor')
        const opened = await post('/api/account/edit-settings', { account: 'claude:main' })
        assert.equal(opened.body.editor, 'cursor')
        assert.deepEqual(calls, [
          { cmd: cli, args: ['--classic', h.path('.claude'), h.path('.claude/settings.json')] },
        ])
        for (const bad of [{ editor: 'notepad' }, {}, { editor: 3 }])
          assert.equal((await post('/api/editor', bad)).status, 400, JSON.stringify(bad))
        const back = await post('/api/editor', { editor: 'system' })
        assert.equal(back.body.editor, 'system')
        assert.equal(JSON.parse(await readFile(config, 'utf8')).editor, undefined)
      })
    })
  })
})
