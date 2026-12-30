// Desktop Presence probe tests (spec §3.37, ADR-0094).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  HOOK_PRESENCE_TIMEOUT_MS,
  hasLocalDesktopPresence,
  parseMacRootConsole,
  probeDesktopPresence,
} from './desktop-presence.ts'

const rootSample = (
  opts: {
    uid?: number
    onConsole?: string
    loginDone?: string
    rootLocked?: string
    sessionLocked?: string
  } = {},
) => {
  const uid = opts.uid ?? 501
  const onConsole = opts.onConsole ?? 'Yes'
  const loginDone = opts.loginDone ?? 'Yes'
  const rootLocked = opts.rootLocked ?? 'No'
  const sessionLocked = opts.sessionLocked ? `,"CGSSessionScreenIsLocked"=${opts.sessionLocked}` : ''
  return [
    '+-o Root  <class IORegistryEntry, id 0x100000100, retain 31>',
    '  {',
    `    "IOConsoleLocked" = ${rootLocked}`,
    `    "IOConsoleUsers" = ({"kCGSSessionUserIDKey"=${uid},"kCGSSessionOnConsoleKey"=${onConsole},"kCGSessionLoginDoneKey"=${loginDone}${sessionLocked}})`,
    '  }',
  ].join('\n')
}

const hidSample = (seconds: number) =>
  [
    '+-o IOHIDSystem  <class IOHIDSystem, id 0x100000370, registered, matched, active>',
    '  {',
    `    "HIDIdleTime" = ${Math.floor(seconds * 1_000_000_000)}`,
    '  }',
  ].join('\n')

describe('Desktop Presence parsers and probe (ADR-0094)', () => {
  it('parses IOConsoleUsers ownership and lock flags safely', () => {
    assert.deepEqual(parseMacRootConsole(rootSample(), 501), { owned: true, locked: false })
    assert.deepEqual(parseMacRootConsole(rootSample({ rootLocked: 'Yes' }), 501), {
      owned: true,
      locked: true,
    })
    assert.deepEqual(parseMacRootConsole(rootSample({ sessionLocked: 'Yes' }), 501), {
      owned: true,
      locked: true,
    })
    assert.deepEqual(parseMacRootConsole(rootSample({ uid: 502 }), 501), { owned: false, locked: false })
    assert.deepEqual(parseMacRootConsole(rootSample({ onConsole: 'No' }), 501), {
      owned: false,
      locked: false,
    })
    assert.deepEqual(parseMacRootConsole(rootSample({ loginDone: 'No' }), 501), {
      owned: false,
      locked: false,
    })
  })

  it('answers unknown with a reason: not-local without spawning ioreg, probe-blocked on EPERM, probe-failed on timeouts', async () => {
    let calls = 0
    const exec = async () => {
      calls++
      return { stdout: '' }
    }
    assert.equal(hasLocalDesktopPresence({ SSH_CONNECTION: '1 2 3 4' }, 'darwin'), false)
    assert.equal(hasLocalDesktopPresence({ CI: 'true' }, 'darwin'), false)
    assert.equal(hasLocalDesktopPresence({ SIDEBY_NO_DESKTOP_PRESENCE: '1' }, 'darwin'), false)
    assert.equal(hasLocalDesktopPresence({}, 'linux'), false)
    const ssh = await probeDesktopPresence({
      env: { SSH_TTY: '/dev/ttys001' },
      platform: 'darwin',
      uid: 501,
      exec,
    })
    assert.equal(ssh.state, 'unknown')
    assert.equal(ssh.reason, 'not-local')
    assert.equal(ssh.source, 'none')
    assert.equal(calls, 0)
    const cached = await probeDesktopPresence({
      env: { SSH_CLIENT: '1.2.3.4' },
      platform: 'darwin',
      uid: 501,
      now: new Date(2026, 10, 29, 20, 0, 0),
      cacheMs: 5000,
    })
    assert.equal(cached.reason, 'not-local', 'cacheMs without mock exec')

    assert.ok(HOOK_PRESENCE_TIMEOUT_MS >= 100)
    const blocked = await probeDesktopPresence({
      env: {},
      platform: 'darwin',
      uid: 501,
      exec: async () => {
        throw Object.assign(new Error('Operation not permitted'), { code: 'EPERM' })
      },
    })
    assert.deepEqual([blocked.state, blocked.reason], ['unknown', 'probe-blocked'])

    const timedOut = await probeDesktopPresence({
      env: {},
      platform: 'darwin',
      uid: 501,
      timeoutMs: 15,
      exec: (_file, _args, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        }),
    })
    assert.deepEqual([timedOut.state, timedOut.reason, timedOut.source], ['unknown', 'probe-failed', 'macos'])
    assert.equal(timedOut.locked, undefined)

    const rootFailed = await probeDesktopPresence({
      env: {},
      platform: 'darwin',
      uid: 501,
      exec: async (_file, args) => {
        if (args.includes('Root')) throw new Error('root unavailable')
        return { stdout: hidSample(12) }
      },
    })
    assert.deepEqual(
      [rootFailed.state, rootFailed.reason, rootFailed.locked],
      ['unknown', 'probe-failed', undefined],
    )

    const hidFailedOnly = await probeDesktopPresence({
      env: {},
      platform: 'darwin',
      uid: 501,
      exec: async (_file, args) => {
        if (args.includes('Root')) return { stdout: rootSample() }
        throw new Error('hid unavailable')
      },
    })
    assert.deepEqual(
      [hidFailedOnly.state, hidFailedOnly.reason, hidFailedOnly.locked],
      ['unknown', 'probe-failed', false],
    )
  })
})
