// The Menu Bar Item's shortcut (spec §3.31): which combinations a user may pick, what the Panel and CLI show about the
// last registration, and how a change reaches a running menu bar item. launchctl goes to an injected exec.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { readHotkeyState, setMenubarHotkey, writeHotkeyState } from './hotkey.ts'

describe('setMenubarHotkey', () => {
  it('writes config, restarts a running menu bar item, and keeps the registration state', async () => {
    await withFakeHome(async (h) => {
      const calls: string[][] = []
      const ctx = {
        home: h.home,
        loginHome: h.home,
        platform: 'darwin' as const,
        uid: 501,
        exec: async (file: string, args: readonly string[]) => {
          calls.push([file, ...args])
          return { code: 0, output: '' }
        },
      }
      const configFile = h.path('.config/sideby/config.json')
      const stateDir = h.path('.local/state/sideby')
      await writeHotkeyState(stateDir, { label: '⌃⌘K', registered: true, at: '2026-10-20T00:00:00.000Z' })
      const r = await setMenubarHotkey({ configFile, stateDir, value: 'ctrl+cmd+k', ctx })
      assert.deepEqual([r.changed, r.nudged, r.hotkey.registered], [true, true, true])
      // The running item is told through a distributed notification, not restarted.
      const [file, ...args] = calls.at(-1)!
      assert.deepEqual([file, args[0], args[1]], ['/usr/bin/osascript', '-l', 'JavaScript'])
      assert.match(args[3]!, /postNotificationName[\s\S]*dev\.sideby\.menubar\.reload/)
      assert.ok(!calls.some((c) => c.includes('kickstart')))
      assert.equal(JSON.parse(await readFile(configFile, 'utf8')).menubar.hotkey, 'ctrl+cmd+k')
      calls.length = 0
      assert.equal(
        (await setMenubarHotkey({ configFile, stateDir, value: 'ctrl+cmd+k', ctx })).changed,
        false,
      )
      assert.deepEqual(calls, [])
      await assert.rejects(setMenubarHotkey({ configFile, stateDir, value: 'cmd+w', ctx }), {
        code: 'hotkey.reserved',
      })
      assert.equal((await readHotkeyState(stateDir))?.label, '⌃⌘K')
    })
  })
})
