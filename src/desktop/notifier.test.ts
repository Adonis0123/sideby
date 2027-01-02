import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import type { Runner } from './app.ts'
import { notifyFromApp } from './notifier.ts'

it('a notification on macOS comes from an app whose click opens the Panel, built once', async () => {
  await withFakeHome(async (h) => {
    const calls: string[] = []
    let compiles = true
    const run: Runner = async (cmd, args) => {
      calls.push([cmd.split('/').at(-1), ...args].join(' '))
      if (!cmd.endsWith('osacompile')) return true
      const contents = join(args[args.indexOf('-o') + 1]!, 'Contents')
      await mkdir(join(contents, 'Resources'), { recursive: true })
      await writeFile(join(contents, 'Info.plist'), '<string>sideby-notifier-1</string>')
      return compiles
    }
    const stateDir = h.path('.local/state/sideby')
    const o = { env: h.env, stateDir, title: 'claude:work', body: 'text', run, realHome: h.home }

    assert.equal(await notifyFromApp({ ...o, realHome: '/Users/someone' }), false)
    assert.equal(calls.length, 0)

    compiles = false
    assert.equal(await notifyFromApp(o), false)
    assert.deepEqual(await readdir(join(stateDir, 'notifier')), [])

    compiles = true
    calls.length = 0
    assert.deepEqual(await Promise.all([notifyFromApp(o), notifyFromApp(o)]), [true, true])
    assert.equal(calls.filter((c) => c.startsWith('osacompile')).length, 1)
    const open = `open -n -g ${stateDir}/notifier/sideby.app --args --notify claude:work text`
    assert.equal(calls.at(-1), open)
    assert.match(
      await readFile(join(stateDir, 'notifier', 'open-panel'), 'utf8'),
      /"\$NODE" "\$ENTRY" ui --background/,
    )

    calls.length = 0
    assert.equal(await notifyFromApp(o), true)
    assert.deepEqual(calls, [open])
  })
})
