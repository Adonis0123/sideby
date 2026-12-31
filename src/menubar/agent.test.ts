// The Menu Bar Item's LaunchAgent (spec §3.31, ADR-0034): the file sideby writes, its states and its undo. Every
// launchctl call goes to an injected exec; the real one never runs.
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { snapshot, withFakeHome } from '../../testing/index.ts'
import {
  type AutostartContext,
  applyAutostart,
  autostartStatus,
  PANEL_AGENT,
  parseProgramArguments,
  planAutostart,
  refreshAutostart,
} from '../core/autostart.ts'
import { MENUBAR_AGENT } from './agent.ts'
import { MENUBAR_SCRIPT } from './script.ts'

const LAUNCHER = { node: '/bin/sh', entry: '/usr/bin/env' }
const PLIST = 'Library/LaunchAgents/dev.sideby.menubar.plist'

const changes = (calls: string[][]) => calls.filter((c) => c[1] !== 'print')

function ctxFor(home: string, calls: string[][]): AutostartContext {
  const held = new Set<string>()
  return {
    home,
    sleep: async () => {},
    env: { PATH: '/opt/fake/bin:/usr/bin', XDG_STATE_HOME: '/fake/state' },
    platform: 'darwin',
    launcher: LAUNCHER,
    uid: 501,
    loginHome: home,
    exec: async (file, args) => {
      calls.push([file, ...args])
      const label = (args[1] ?? '').split('/').pop()!
      if (args[0] === 'print') return { code: held.has(label) ? 0 : 113, output: '' }
      if (args[0] === 'bootout') held.delete(label)
      if (args[0] === 'bootstrap')
        held.add(
          args[2]!
            .split('/')
            .pop()!
            .replace(/\.plist$/, ''),
        )
      return { code: 0, output: '' }
    },
  }
}

describe('menu bar LaunchAgent', () => {
  it('writes osascript with the whole script and this sideby, restarts only after a crash, and removes it', async () => {
    await withFakeHome(async (h) => {
      const calls: string[][] = []
      const ctx = ctxFor(h.home, calls)
      const plan = await planAutostart(ctx, 'on', MENUBAR_AGENT)
      assert.equal(plan.changed, true)
      const r = await applyAutostart(ctx, plan, MENUBAR_AGENT)
      assert.equal(r.loaded, true)
      const content = await readFile(h.path(PLIST), 'utf8')
      assert.equal((await stat(h.path(PLIST))).mode & 0o777, 0o644)
      assert.match(content, /Written by `sideby menubar`/)
      assert.match(content, /<key>KeepAlive<\/key>\s*<dict>\s*<key>SuccessfulExit<\/key>\s*<false\/>/)
      assert.doesNotMatch(content, /AbandonProcessGroup/)
      assert.match(content, /<key>ProcessType<\/key>\s*<string>Interactive<\/string>/)
      assert.match(
        content,
        /<key>EnvironmentVariables<\/key>\s*<dict>\s*<key>PATH<\/key>\s*<string>\/opt\/fake\/bin:\/usr\/bin<\/string>\s*<key>XDG_STATE_HOME<\/key>\s*<string>\/fake\/state<\/string>\s*<\/dict>/,
      )
      assert.doesNotMatch(content, /XDG_CONFIG_HOME/)
      assert.deepEqual(parseProgramArguments(content), [
        '/usr/bin/osascript',
        '-l',
        'JavaScript',
        '-e',
        MENUBAR_SCRIPT,
        LAUNCHER.node,
        LAUNCHER.entry,
      ])
      assert.deepEqual(changes(calls), [['launchctl', 'bootstrap', 'gui/501', h.path(PLIST)]])
      const status = await autostartStatus(ctx, MENUBAR_AGENT)
      assert.deepEqual([status.state, status.current], ['on', true])
      assert.equal((await autostartStatus(ctx, PANEL_AGENT)).state, 'off')
      assert.equal((await planAutostart(ctx, 'on', MENUBAR_AGENT)).changed, false)

      calls.length = 0
      let fileAtBootout: boolean | null = null
      const watching = {
        ...ctx,
        exec: async (file: string, args: readonly string[]) => {
          fileAtBootout = await stat(h.path(PLIST)).then(
            () => true,
            () => false,
          )
          return ctx.exec!(file, args)
        },
      }
      await applyAutostart(watching, await planAutostart(watching, 'off', MENUBAR_AGENT), MENUBAR_AGENT)
      assert.equal(fileAtBootout, false)
      assert.deepEqual(changes(calls), [['launchctl', 'bootout', 'gui/501/dev.sideby.menubar']])
      assert.equal((await autostartStatus(ctx, MENUBAR_AGENT)).state, 'off')
    })
  })

  it('loads it again when the file is in place but launchd let it go, and only asks launchd otherwise', async () => {
    await withFakeHome(async (h) => {
      const calls: string[][] = []
      const ctx = ctxFor(h.home, calls)
      await applyAutostart(ctx, await planAutostart(ctx, 'on', MENUBAR_AGENT), MENUBAR_AGENT)
      calls.length = 0
      const gone: AutostartContext = {
        ...ctx,
        exec: async (file, args) => {
          calls.push([file, ...args])
          return { code: args[0] === 'print' ? 113 : 0, output: '' }
        },
      }
      const s = await autostartStatus(gone, MENUBAR_AGENT)
      assert.deepEqual([s.state, s.loaded], ['on', false])
      assert.equal((await autostartStatus(ctx, MENUBAR_AGENT)).loaded, true)
      assert.equal((await autostartStatus(gone, PANEL_AGENT)).loaded, undefined)
      const plan = await planAutostart(gone, 'on', MENUBAR_AGENT)
      assert.equal(plan.changed, true)
      assert.deepEqual(plan.commands, [['launchctl', 'bootstrap', 'gui/501', h.path(PLIST)]])
      const before = await readFile(h.path(PLIST), 'utf8')
      const r = await applyAutostart(gone, plan, MENUBAR_AGENT)
      assert.equal(r.loaded, true)
      assert.equal(await readFile(h.path(PLIST), 'utf8'), before)
      assert.deepEqual(calls.at(-1), ['launchctl', 'bootstrap', 'gui/501', h.path(PLIST)])
      calls.length = 0
      const demo = { ...gone, loginHome: '/some/other/home' }
      assert.equal((await planAutostart(demo, 'on', MENUBAR_AGENT)).changed, false)
      assert.deepEqual(changes(calls), [])
    })
  })

  it('reports a moved sideby as stale, points it back on refresh, and never creates or replaces a foreign file', async () => {
    await withFakeHome(async (h) => {
      const calls: string[][] = []
      const moved = { ...ctxFor(h.home, calls), launcher: { node: '/bin/sh', entry: '/no/such/sideby' } }
      await applyAutostart(moved, await planAutostart(moved, 'on', MENUBAR_AGENT), MENUBAR_AGENT)
      const ctx = ctxFor(h.home, calls)
      const stale = await autostartStatus(ctx, MENUBAR_AGENT)
      assert.deepEqual([stale.state, stale.missing], ['stale', ['/no/such/sideby']])
      assert.equal((await refreshAutostart(ctx, MENUBAR_AGENT)).rewritten, true)
      assert.equal((await autostartStatus(ctx, MENUBAR_AGENT)).state, 'on')

      await withFakeHome(async (h2) => {
        const none = await refreshAutostart(ctxFor(h2.home, []), MENUBAR_AGENT)
        assert.deepEqual([none.rewritten, none.state], [false, 'off'])
        await h2.write(PLIST, '<plist/>\n', 0o644)
        const before = await snapshot(h2.home)
        const plan = await planAutostart(ctxFor(h2.home, []), 'on', MENUBAR_AGENT)
        assert.equal(plan.blocked?.code, 'foreign')
        assert.match(plan.blocked!.message, /sideby menubar on/)
        assert.deepEqual(await snapshot(h2.home), before)
      })
    })
  })
})

const OPT_X = { keyCode: 7, modifiers: 2048, label: '⌥X' }

// WHY: Carbon as measured on macOS 27.2.1: options 0 returns 0 whoever holds the key; options 1 is refused with -9878
// when another process holds it exclusively; a second registration in the same process always is.
function hotkeyScript(description?: string) {
  const mac = {
    other: null as 'exclusive' | 'ordinary' | null,
    stuck: false,
    failedReads: 0,
    calls: [] as string[],
  }
  const held = new Map<number, number>()
  let last = 0
  const $ = {
    NSMutableData: {
      dataWithLength: () => {
        const buf = {
          mutableBytes: {},
          hex: '0000000000000000',
          get description() {
            if (Number(`0x${buf.hex}`) && mac.failedReads-- > 0) return ''
            return description ?? `{length = 8, bytes = 0x${buf.hex}}`
          },
        }
        buf.mutableBytes = buf
        return buf
      },
    },
    NSEvent: { addLocalMonitorForEventsMatchingMaskHandler: () => ({}) },
    GetApplicationEventTarget: () => null,
    RegisterEventHotKey: (...a: unknown[]) => {
      mac.calls.push(`register ${a[4]}`)
      if (held.size || (a[4] === 1 && mac.other === 'exclusive')) return -9878
      held.set(++last, a[4] as number)
      ;(a[5] as { hex: string }).hex = `${last.toString(16).padStart(2, '0')}00000000000000`
      return 0
    },
    UnregisterEventHotKey: (ref: number) => {
      mac.calls.push('unregister')
      return !mac.stuck && held.delete(ref) ? 0 : -9879
    },
  }
  const code = MENUBAR_SCRIPT.slice(
    MENUBAR_SCRIPT.indexOf('  var hotkeyWant = null'),
    MENUBAR_SCRIPT.indexOf('  function closeItem('),
  )
  const script = new Function(
    '$',
    'ObjC',
    `${code}
    return {
      hotkey,
      report: hotkeyReport,
      status: () => hotkeyStatus,
      open() { menuOpen = true; unregisterHotkey() },
      close() { menuOpen = false; registerHotkey() },
    }`,
  )($, { bindFunction: () => {}, unwrap: (v: unknown) => v }) as {
    hotkey(h: typeof OPT_X | null): void
    report(): string
    status(): string
    open(): void
    close(): void
  }
  return { ...script, mac, held: () => [...held.values()] }
}

describe('menu bar script', () => {
  it('says taken when another app holds the shortcut exclusively, and keeps only an ordinary registration', () => {
    const probed = ['register 1', 'unregister', 'register 0']
    for (const [other, status, held, calls] of [
      ['exclusive', 'taken', [], ['register 1']],
      ['ordinary', 'ok', [0], probed],
      [null, 'ok', [0], probed],
    ] as const) {
      const m = hotkeyScript()
      m.mac.other = other
      m.hotkey(OPT_X)
      assert.deepEqual([m.status(), m.held(), m.mac.calls], [status, held, calls], `other app: ${other}`)
      m.mac.other = null
      m.hotkey(OPT_X)
      assert.deepEqual([m.status(), m.held()], ['ok', [0]], `gone: ${other}`)
    }
  })

  it('tries again to let go of an exclusive hold macOS did not release, and registers nothing until then', () => {
    const m = hotkeyScript()
    m.mac.stuck = true
    m.hotkey(OPT_X)
    m.hotkey(OPT_X)
    assert.deepEqual([m.status(), m.held()], ['', [1]])
    assert.deepEqual(m.mac.calls, ['register 1', 'unregister', 'unregister', 'unregister'])
    m.mac.stuck = false
    m.hotkey(null)
    assert.deepEqual([m.status(), m.held()], ['', []])
    const once = hotkeyScript()
    once.mac.failedReads = 1
    once.hotkey(OPT_X)
    assert.deepEqual([once.status(), once.held()], ['', [1]])
    once.hotkey(OPT_X)
    assert.deepEqual([once.status(), once.held()], ['ok', [0]])
    once.hotkey(null)
    assert.deepEqual(once.held(), [])
    const unreadable = hotkeyScript('<01000000 00000000>')
    unreadable.hotkey(OPT_X)
    assert.deepEqual([unreadable.status(), unreadable.mac.calls], ['', []])
  })

  it('reports nothing about a shortcut chosen while the menu is open until it has tried it', () => {
    const m = hotkeyScript()
    m.mac.other = 'exclusive'
    m.hotkey(OPT_X)
    assert.equal(m.report(), 'taken ⌥X')
    m.open()
    m.mac.other = null
    m.hotkey({ keyCode: 6, modifiers: 2048, label: '⌥Z' })
    assert.equal(m.report(), '')
    m.close()
    assert.equal(m.report(), 'ok ⌥Z')
  })

  it('runs only sideby commands and reads only its own snapshot file', () => {
    const commands = [...MENUBAR_SCRIPT.matchAll(/act\(\[([^\]]*)\]\)|sideby\(\[([^\]]*)\]/g)].map(
      (m) => (m[1] ?? m[2])!,
    )
    assert.deepEqual(commands.sort(), [
      "'menubar', 'off', '--yes'",
      "'menubar', 'reset', ref",
      "'menubar', 'snapshot', '--json', '--cached', '--lang', lang",
      "'menubar', 'snapshot', '--json', '--cached', '--unattended-only', '--lang', lang",
      "'menubar', 'snapshot', '--json', '--lang', lang",
      "'menubar', 'start', ref",
      "'ui', '--background'",
      "'ui', '--background', '--page', 'unattended'",
      "'ui', '--background', '--page', 'urgent'",
      "'unattended', 'off'",
      "'unattended', 'on', '--for', '4h'",
      "'unattended', 'pause'",
      "'unattended', 'pause', 'off'",
    ])
    // "Use a reset…" only opens a page (ADR-0072): the menu never runs the command that uses one, and the one
    // account is asked again only by a snapshot started after the menu was opened anew.
    assert.doesNotMatch(MENUBAR_SCRIPT, /'quota'|'--operation'/)
    assert.equal([...MENUBAR_SCRIPT.matchAll(/'--yes'/g)].length, 1, 'only `menubar off --yes`')
    assert.match(MENUBAR_SCRIPT, /ask \? \['--ask', ask\] : \[\]/)
    assert.match(MENUBAR_SCRIPT, /var ask = !force && askDue \? askNext : ''/)
    assert.match(MENUBAR_SCRIPT, /if \(askNext\) \{ askDue = true;/)
    assert.match(MENUBAR_SCRIPT, /\.concat\(manual \? \['--refreshing-since', refreshSince\] : \[\]\)/)
    assert.equal([...MENUBAR_SCRIPT.matchAll(/stringWithContentsOfFile/g)].length, 1)
    assert.doesNotMatch(MENUBAR_SCRIPT, /\/bin\/sh|doShellScript|\$\{/)
    assert.doesNotMatch(MENUBAR_SCRIPT, /[!=]==\s*\$\.NS\w+/)
    assert.match(MENUBAR_SCRIPT, /popUpMenuPositioningItemAtLocationInView\(\$\(\), at, \$\(\)\)/)
    const modals = [...MENUBAR_SCRIPT.matchAll(/\.runModal\b/g)].length
    assert.ok(modals > 0)
    assert.equal(
      [...MENUBAR_SCRIPT.matchAll(/pauseKeys\(\);[\s\S]{0,160}?\.runModal;[\s\S]{0,80}?resumeKeys\(\);/g)]
        .length,
      modals,
    )
  })
})
