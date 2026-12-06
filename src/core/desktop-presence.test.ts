// Desktop Presence probe tests (spec §3.37, ADR-0094).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  AWAY_IDLE_SECONDS,
  HOOK_PRESENCE_TIMEOUT_MS,
  hasLocalDesktopPresence,
  LOCK_GRACE_SECONDS,
  parseMacHidIdleSeconds,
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
  it('parses HIDIdleTime nanoseconds into whole seconds', () => {
    assert.equal(parseMacHidIdleSeconds(hidSample(612)), 612)
    assert.equal(parseMacHidIdleSeconds('no idle time here'), undefined)
  })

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

  it('classifies SSH, WSL, CI and non-darwin environments as not-local without spawning ioreg', async () => {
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
  })

  it('returns probe-blocked on EPERM and probe-failed on timeouts', async () => {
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

  it('resolves locked even if idle probe times out, and distinguishes active vs idle', async () => {
    const lockedFast = await probeDesktopPresence({
      env: {},
      platform: 'darwin',
      uid: 501,
      timeoutMs: 25,
      exec: async (_file, args, signal) => {
        if (args.includes('Root')) return { stdout: rootSample({ rootLocked: 'Yes' }) }
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })
      },
    })
    assert.equal(lockedFast.state, 'away')
    assert.equal(lockedFast.reason, 'locked')
    assert.equal(lockedFast.locked, true)

    const active = await probeDesktopPresence({
      env: {},
      platform: 'darwin',
      uid: 501,
      exec: async (_file, args) => ({ stdout: args.includes('Root') ? rootSample() : hidSample(45) }),
    })
    assert.deepEqual([active.state, active.reason, active.idleSeconds], ['here', 'active', 45])

    const idle = await probeDesktopPresence({
      env: {},
      platform: 'darwin',
      uid: 501,
      exec: async (_file, args) => ({
        stdout: args.includes('Root') ? rootSample() : hidSample(AWAY_IDLE_SECONDS),
      }),
    })
    assert.deepEqual([idle.state, idle.reason, idle.idleSeconds], ['away', 'idle', AWAY_IDLE_SECONDS])
  })

  it('does not count a lock held under the grace as away (ADR-0100)', async () => {
    const lockedFor = (seconds: number) =>
      probeDesktopPresence({
        env: {},
        platform: 'darwin',
        uid: 501,
        exec: async (_file, args) => ({
          stdout: args.includes('Root') ? rootSample({ rootLocked: 'Yes' }) : hidSample(seconds),
        }),
      })
    const brief = await lockedFor(11)
    assert.deepEqual([brief.state, brief.reason, brief.locked], ['here', 'locked-briefly', true])
    const long = await lockedFor(LOCK_GRACE_SECONDS)
    assert.deepEqual([long.state, long.reason, long.locked], ['away', 'locked', true])
  })

  it('reuses cached readings within 5 seconds when opted into cacheMs without mock exec', async () => {
    const base = new Date(2026, 10, 29, 20, 0, 0)
    const cached = await probeDesktopPresence({
      env: { SSH_CLIENT: '1.2.3.4' },
      platform: 'darwin',
      uid: 501,
      now: base,
      cacheMs: 5000,
    })
    assert.equal(cached.reason, 'not-local')
  })
})
