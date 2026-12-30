// WHY: ADR-0096 tests for Orca agy shim PATH setup/teardown, POSIX sh fast-paths, conflict parsing, tagging, and shell-init `agy` routing.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { promisify } from 'node:util'
import { withFakeHome } from '../../testing/index.ts'
import type { Env } from '../types.ts'
import {
  applyOrcaSetup,
  applyOrcaTeardown,
  checkOrcaShimStatus,
  findRealAgyBin,
  formatTaggedChatTitle,
  inspectOrcaAntigravity,
  invalidateOrcaShimCaches,
  orcaProfileBlock,
  orcaProfileFile,
  orcaShimDir,
  orcaShimPath,
  orcaShimScript,
  parseOrcaAntigravityInspect,
  planOrcaSetup,
  planOrcaTeardown,
  refreshInstalledOrcaShim,
} from './orca-shim.ts'
import { shellInitScript } from './shell-init.ts'

const runFile = promisify(execFile)

describe('orca shim, shell routing, and Chat title helpers (ADR-0096)', () => {
  it('writes .zlogin/bash profiles, upgrades older marker blocks, reverts byte-for-byte, and checks PATH precedence', async () => {
    await withFakeHome(async (h) => {
      const zshEnv: Env = { ...h.env, SHELL: '/bin/zsh', ZDOTDIR: h.path('.zdot') }
      await h.mkdir('.zdot')
      const profile = await orcaProfileFile('zsh', h.path(''), zshEnv)
      assert.equal(profile, h.path('.zdot/.zlogin'))

      const orig = '# existing login line\nexport FOO=bar\n'
      await h.write('.zdot/.zlogin', orig)
      // WHY: older shim block with middle-of-PATH check should be detected as outdated and upgraded cleanly.
      const legacyBlock = `# >>> sideby orca-shim >>>\ncase ":\${PATH-}:" in *":${orcaShimDir(h.path(''), zshEnv)}:"*) ;; esac\n# <<< sideby orca-shim <<<\n`
      await h.write('.zdot/.zlogin', `${orig}\n${legacyBlock}`)
      const planOutdated = await planOrcaSetup({
        home: h.path(''),
        env: zshEnv,
        probeLoginPath: async () => zshEnv.PATH ?? '',
      })
      assert.equal(planOutdated.changed, true)

      const applied = await applyOrcaSetup({ home: h.path(''), env: zshEnv })
      assert.equal(applied.shimWritten, true)
      assert.equal(applied.profileResult.status, 'added')

      // WHY: POSIX prefix check must move shimDir back to front when .zshrc prepended ~/.local/bin ahead of an inherited shimDir.
      const shimDir = orcaShimDir(h.path(''), zshEnv)
      const block = orcaProfileBlock(h.path(''), zshEnv)
      const shRes = await runFile('/bin/sh', [
        '-c',
        `PATH="/usr/local/bin:${shimDir}:/usr/bin"; eval "$1"; printf "%s" "$PATH"`,
        '_',
        block,
      ])
      assert.ok(shRes.stdout.startsWith(`${shimDir}:`), `expected shimDir first, got: ${shRes.stdout}`)
      const shAlready = await runFile('/bin/sh', [
        '-c',
        `PATH="${shimDir}:/usr/bin"; eval "$1"; printf "%s" "$PATH"`,
        '_',
        block,
      ])
      assert.equal(shAlready.stdout, `${shimDir}:/usr/bin`)

      // WHY: /_npx/ invocations must refuse before touching disk.
      await assert.rejects(
        () => applyOrcaSetup({ home: h.path(''), env: zshEnv, entryPath: '/tmp/.npm/_npx/123/sideby.js' }),
        /npx cache/,
      )

      // WHY: teardown restores the pre-existing profile byte-for-byte.
      const tdPlan = await planOrcaTeardown({
        home: h.path(''),
        env: zshEnv,
        nonMainBoundCount: 2,
        probeLoginPath: async () => `${shimDir}:${zshEnv.PATH}`,
      })
      assert.equal(tdPlan.changed, true)
      assert.equal(tdPlan.nonMainBoundCount, 2)
      await applyOrcaTeardown({ home: h.path(''), env: zshEnv })
      assert.equal(await readFile(profile, 'utf8'), orig)
      assert.equal(await findRealAgyBin(zshEnv, h.path('')), null)

      // WHY: bash chooses existing .bash_profile over .profile, and checkOrcaShimStatus spots shadowed, missing-PATH, probe-failed, and verified precedence (ADR-0096 F04, F07).
      const bashEnv = { ...h.env, SHELL: '/bin/bash' }
      const bashProfile = h.path('.bash_profile')
      await h.write('.bash_profile', '# bash\n')
      assert.equal(await orcaProfileFile('bash', h.path(''), bashEnv), bashProfile)
      await applyOrcaSetup({ home: h.path(''), env: bashEnv })
      await writeFile(join(h.bin, 'agy'), '#!/bin/sh\necho real\n', { mode: 0o755 })
      const shadowStatus = await checkOrcaShimStatus({
        home: h.path(''),
        env: bashEnv,
        probeLoginPath: async () => `${h.bin}:${orcaShimDir(h.path(''), bashEnv)}`,
      })
      assert.equal(shadowStatus.shadowed, true)
      assert.equal(shadowStatus.shadowedBy, join(h.bin, 'agy'))
      assert.equal(shadowStatus.probeStatus, 'shadowed')
      assert.equal(shadowStatus.active, false)

      const missingPathStatus = await checkOrcaShimStatus({
        home: h.path(''),
        env: bashEnv,
        probeLoginPath: async () => '/usr/bin:/bin',
      })
      assert.equal(missingPathStatus.probeStatus, 'missing-from-path')
      assert.equal(missingPathStatus.active, false)

      const failedProbeStatus = await checkOrcaShimStatus({
        home: h.path(''),
        env: bashEnv,
        probeLoginPath: async () => null,
      })
      assert.equal(failedProbeStatus.probeStatus, 'probe-failed')
      assert.equal(failedProbeStatus.active, false)

      const verifiedStatus = await checkOrcaShimStatus({
        home: h.path(''),
        env: bashEnv,
        probeLoginPath: async () => `${orcaShimDir(h.path(''), bashEnv)}:/usr/bin`,
      })
      assert.equal(verifiedStatus.probeStatus, 'verified')
      assert.equal(verifiedStatus.active, true)

      // WHY: a legacy v1 shim on disk stays recognized as installed for teardown, reports shimValid=false/active=false
      // so stale installs are not shown as Ready, and upgrades cleanly via refreshInstalledOrcaShim without touching profiles.
      const bashShimFile = orcaShimPath(h.path(''), bashEnv)
      await writeFile(bashShimFile, '#!/bin/sh\n# sideby orca-shim v1\necho old\n', { mode: 0o755 })
      const legacyStatus = await checkOrcaShimStatus({
        home: h.path(''),
        env: bashEnv,
        probeLoginPath: async () => `${orcaShimDir(h.path(''), bashEnv)}:/usr/bin`,
      })
      assert.equal(legacyStatus.installed, true)
      assert.equal(legacyStatus.shimValid, false)
      assert.equal(legacyStatus.active, false)
      const profileBeforeRefresh = await readFile(bashProfile, 'utf8')
      assert.equal(await refreshInstalledOrcaShim(h.path(''), bashEnv), true)
      assert.equal(await readFile(bashProfile, 'utf8'), profileBeforeRefresh)
      assert.equal(await refreshInstalledOrcaShim(h.path(''), bashEnv), false)
      const refreshedStatus = await checkOrcaShimStatus({
        home: h.path(''),
        env: bashEnv,
        probeLoginPath: async () => `${orcaShimDir(h.path(''), bashEnv)}:/usr/bin`,
      })
      assert.equal(refreshedStatus.shimValid, true)
      assert.equal(refreshedStatus.active, true)
      assert.equal(await refreshInstalledOrcaShim(h.path(''), zshEnv), false)

      // WHY: passing an explicit installed `entryPath` (as `pnpm local` does) must resolve to the global `sideby` bin
      // on PATH rather than baking a live checkout source path into the shim (ADR-0096).
      const builtEntry = h.path('pkg/dist/main.js')
      await h.write('pkg/dist/main.js', '#!/usr/bin/env node\n', 0o755)
      const globalSideby = join(h.bin, 'sideby')
      await symlink(builtEntry, globalSideby)
      await writeFile(bashShimFile, '#!/bin/sh\n# sideby orca-shim v1\necho old\n', { mode: 0o755 })
      assert.equal(await refreshInstalledOrcaShim(h.path(''), bashEnv, { entryPath: builtEntry }), true)
      const rewrittenShim = await readFile(bashShimFile, 'utf8')
      assert.ok(rewrittenShim.includes(`exec '${globalSideby}' agy-shim -- "$@"`))
      assert.equal(rewrittenShim.includes(builtEntry), false)

      // WHY: verify probeCache avoids re-running login shell on repeat reads, invalidates on rc edits or TTL, and still detects new shadowing binaries (ADR-0096).
      const stateDir = h.path('.local/state/sideby')
      let probeCalls = 0
      let fakeNow = 1_000_000
      const cachedProbe = async () => {
        probeCalls++
        return `${orcaShimDir(h.path(''), bashEnv)}:/usr/bin`
      }
      const c1 = await checkOrcaShimStatus({
        home: h.path(''),
        env: bashEnv,
        probeLoginPath: cachedProbe,
        probeCache: { stateDir, ttlMs: 60_000, now: () => fakeNow },
      })
      const c2 = await checkOrcaShimStatus({
        home: h.path(''),
        env: bashEnv,
        probeLoginPath: cachedProbe,
        probeCache: { stateDir, ttlMs: 60_000, now: () => fakeNow + 5_000 },
      })
      assert.equal(c1.active, true)
      assert.equal(c2.active, true)
      assert.equal(probeCalls, 1)
      await writeFile(h.path('.bashrc'), '# edited\n', { mode: 0o644 })
      await checkOrcaShimStatus({
        home: h.path(''),
        env: bashEnv,
        probeLoginPath: cachedProbe,
        probeCache: { stateDir, ttlMs: 60_000, now: () => fakeNow + 6_000 },
      })
      assert.equal(probeCalls, 2)
      fakeNow += 120_000
      await checkOrcaShimStatus({
        home: h.path(''),
        env: bashEnv,
        probeLoginPath: cachedProbe,
        probeCache: { stateDir, ttlMs: 60_000, now: () => fakeNow },
      })
      assert.equal(probeCalls, 3)

      // WHY: verify findRealAgyBin accepts large executables without full-file reads and inspectOrcaAntigravity caches only non-identifying fields (ADR-0096).
      const bigBin = join(h.bin, 'agy')
      await writeFile(bigBin, Buffer.alloc(96 * 1024, 0x41), { mode: 0o755 })
      assert.equal(await findRealAgyBin(bashEnv, h.path('')), bigBin)
      let inspectCalls = 0
      const inspectDeps = {
        findBin: async () => '/usr/local/bin/orca',
        run: async () => {
          inspectCalls++
          return {
            exitCode: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                accounts: [{ id: 'secret-id-1' }],
                activeAccountId: 'secret-id-1',
                selectedAccountId: 'secret-id-1',
                chatAgySignedOut: false,
                chatUsesAgy: true,
              },
            }),
          }
        },
        cache: { stateDir, ttlMs: 60_000, now: () => fakeNow },
      }
      const ins1 = await inspectOrcaAntigravity(bashEnv, inspectDeps)
      const ins2 = await inspectOrcaAntigravity(bashEnv, inspectDeps)
      assert.equal(ins1.orcaManagedConflict, true)
      assert.equal(ins2.orcaManagedConflict, true)
      assert.equal(ins2.activeAccountId, null)
      assert.equal(inspectCalls, 1)
      const cacheText = await readFile(join(stateDir, 'orca-chat/inspect-cache.json'), 'utf8')
      assert.equal(cacheText.includes('secret-id-1'), false)
      await invalidateOrcaShimCaches(stateDir)
      await inspectOrcaAntigravity(bashEnv, inspectDeps)
      assert.equal(inspectCalls, 2)

      // WHY: setup and teardown must refuse and preserve bytes verbatim if a user edited inside the marker block (ADR-0096 F04).
      const bashText = await readFile(bashProfile, 'utf8')
      const editedBash = bashText.replace(
        '# <<< sideby orca-shim <<<',
        'export KEEP_USER_SETTING=1\n# <<< sideby orca-shim <<<',
      )
      await writeFile(bashProfile, editedBash, { mode: 0o644 })
      await assert.rejects(
        () => applyOrcaSetup({ home: h.path(''), env: bashEnv }),
        (err: { code?: string }) => err.code === 'profile-modified',
      )
      assert.equal(await readFile(bashProfile, 'utf8'), editedBash)
      await assert.rejects(
        () => applyOrcaTeardown({ home: h.path(''), env: bashEnv }),
        (err: { code?: string }) => err.code === 'profile-modified',
      )
      assert.equal(await readFile(bashProfile, 'utf8'), editedBash)

      // WHY: appending another statement on the generated `case` line itself must also refuse and stay untouched (ADR-0096 F04).
      const sameLineBash = bashText.replace(';; esac', ';; esac; export KEEP_USER_SETTING=1')
      assert.notEqual(sameLineBash, bashText)
      await writeFile(bashProfile, sameLineBash, { mode: 0o644 })
      await assert.rejects(
        () => applyOrcaSetup({ home: h.path(''), env: bashEnv }),
        (err: { code?: string }) => err.code === 'profile-modified',
      )
      assert.equal(await readFile(bashProfile, 'utf8'), sameLineBash)
      await assert.rejects(
        () => applyOrcaTeardown({ home: h.path(''), env: bashEnv }),
        (err: { code?: string }) => err.code === 'profile-modified',
      )
      assert.equal(await readFile(bashProfile, 'utf8'), sameLineBash)
    })
  })

  it('fast-paths non-Chat calls and explicit dir flags directly to real agy, parses Orca accounts, and formats tags', async () => {
    await withFakeHome(async (h) => {
      const shimDir = orcaShimDir(h.path(''), h.env)
      await h.mkdir('.local/share/sideby/shims')
      const logFile = h.path('calls.log')
      const realAgy = join(h.bin, 'agy')
      await writeFile(
        realAgy,
        `#!/bin/sh\nprintf "REAL:%s:%s:%s\\n" "\${SIDEBY_AGY_SHIM_ACTIVE:-}" "\${AGY_CLI_FORCE_FILE_TOKEN_STORAGE:-}" "$*" >> "${logFile}"\n`,
        { mode: 0o755 },
      )
      const fakeSideby = h.path('fake-sideby.sh')
      await writeFile(fakeSideby, `#!/bin/sh\nprintf "SHIM:%s\\n" "$*" >> "${logFile}"\n`, { mode: 0o755 })
      const shimFile = orcaShimPath(h.path(''), h.env)
      await writeFile(shimFile, orcaShimScript(h.path(''), h.env, [fakeSideby]), { mode: 0o755 })
      await chmod(shimFile, 0o755)
      const testEnv = { ...h.env, PATH: `${shimDir}:${h.bin}:/usr/bin:/bin` }

      await runFile(shimFile, ['--version'], { env: testEnv })
      await runFile(shimFile, ['acp'], { env: testEnv })
      await runFile(shimFile, ['acp'], { env: { ...testEnv, ORCA_STRUCTURED_SESSION: '1' } })
      await runFile(shimFile, ['--', 'acp'], { env: { ...testEnv, ORCA_STRUCTURED_SESSION: '1' } })
      await runFile(shimFile, ['acp', '--app_data_dir', '/tmp/custom'], {
        env: { ...testEnv, ORCA_STRUCTURED_SESSION: '1' },
      })
      await runFile(shimFile, ['-r', 'prev', '--model', 'm1', 'acp'], {
        env: { ...testEnv, ORCA_STRUCTURED_SESSION: '1' },
      })
      // WHY: Orca 1.4.299+ passes per-chat isolated `--gemini-dir` + `--app-data-dir .../orca/agy-sessions/<id>`,
      // which must reach `sideby agy-shim` while custom non-slot dir overrides still fast-path to real `agy`.
      await runFile(
        shimFile,
        [
          'acp',
          '--dangerously-skip-permissions',
          '--gemini-dir',
          h.path('.gemini'),
          '--app-data-dir',
          '../Library/Application Support/orca/agy-sessions/slot001',
        ],
        { env: { ...testEnv, ORCA_STRUCTURED_SESSION: '1' } },
      )
      await runFile(
        shimFile,
        [
          'acp',
          `--gemini-dir=${h.path('.gemini')}`,
          '--app-data-dir=../Library/Application Support/orca/agy-sessions/slot002',
        ],
        { env: { ...testEnv, ORCA_STRUCTURED_SESSION: '1' } },
      )
      await runFile(shimFile, ['acp', '--gemini-dir', '/tmp/custom'], {
        env: { ...testEnv, ORCA_STRUCTURED_SESSION: '1' },
      })
      const inherited = { ...testEnv, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1', SIDEBY_AGY_SHIM_ACTIVE: '1' }
      await runFile(shimFile, ['-p', '--app_data_dir'], { env: inherited })
      await runFile(shimFile, ['--app_data_dir=antigravity-cli-work', '-p', 'hi'], { env: inherited })

      const lines = (await readFile(logFile, 'utf8')).trim().split('\n')
      assert.deepEqual(lines, [
        'REAL:1::--version',
        'REAL:1::acp',
        'SHIM:agy-shim -- acp',
        'REAL:1::-- acp',
        'REAL:1::acp --app_data_dir /tmp/custom',
        'SHIM:agy-shim -- -r prev --model m1 acp',
        `SHIM:agy-shim -- acp --dangerously-skip-permissions --gemini-dir ${h.path('.gemini')} --app-data-dir ../Library/Application Support/orca/agy-sessions/slot001`,
        `SHIM:agy-shim -- acp --gemini-dir=${h.path('.gemini')} --app-data-dir=../Library/Application Support/orca/agy-sessions/slot002`,
        'REAL:1::acp --gemini-dir /tmp/custom',
        'REAL:1::-p --app_data_dir',
        'REAL:1:1:--app_data_dir=antigravity-cli-work -p hi',
      ])

      const inspectWithSelected = (selectedAccountId: string | null) =>
        parseOrcaAntigravityInspect(
          {
            exitCode: 0,
            stdout: JSON.stringify({
              ok: true,
              result: {
                accounts: [{ id: 'a1' }],
                activeAccountId: 'a1',
                selectedAccountId,
                chatAgySignedOut: false,
                chatUsesAgy: true,
              },
            }),
          },
          true,
        )
      const savedOnly = inspectWithSelected(null)
      assert.equal(savedOnly.managedActive, false)
      assert.equal(savedOnly.orcaManagedConflict, false)
      assert.equal(savedOnly.accountsCount, 1)
      const conflict = inspectWithSelected('a1')
      assert.equal(conflict.orcaManagedConflict, true)
      assert.equal(conflict.managedActive, true)
      assert.equal(conflict.chatAgySignedOut, false)

      assert.equal(formatTaggedChatTitle('Antigravity Chat', 'agy002').ok, false)
      assert.deepEqual(formatTaggedChatTitle('Fix login', 'agy002'), {
        ok: true,
        title: '[agy002] Fix login',
        changed: true,
      })
      assert.deepEqual(formatTaggedChatTitle('[agy:main] Fix login', 'agy002'), {
        ok: true,
        title: '[agy002] Fix login',
        changed: true,
      })
      assert.deepEqual(formatTaggedChatTitle('[agy002] Fix login', 'agy002'), {
        ok: true,
        title: '[agy002] Fix login',
        changed: false,
      })
    })
  })

  it('generates bare `agy` resume routing in shell-init when resumeRouting is enabled', () => {
    const zsh = shellInitScript(
      [
        { ref: 'agy:main', family: 'agy', name: 'main', isMain: true, dir: '/tmp/a1', kind: 'subscription' },
        { ref: 'agy:002', family: 'agy', name: '002', isMain: false, dir: '/tmp/a2', kind: 'subscription' },
      ],
      {},
      [
        {
          family: 'agy',
          bin: 'agy',
          selectEnvVar: 'AGY_CLI_FORCE_FILE_TOKEN_STORAGE',
          selectFlags: ['--app_data_dir', '-app_data_dir', '--gemini_dir', '-gemini_dir'],
          extraPatterns: ['--conversation=', '-r='],
        },
      ],
    )
    assert.match(zsh, /function agy \{/)
    assert.match(zsh, /AGY_CLI_FORCE_FILE_TOKEN_STORAGE/)
    assert.match(zsh, /--app_data_dir/)
    assert.match(zsh, /--conversation=/)
    assert.match(zsh, /command sideby resume 'agy' -- "\$@"/)
  })
})
