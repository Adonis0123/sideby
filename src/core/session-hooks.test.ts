// The command a Host runs for sideby's session hooks: this Node and this sideby by absolute path, through the path
// the process was started by when that leads to this sideby, so a session follows the copy installed there now.
import assert from 'node:assert/strict'
import { mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { withFakeHome } from '../../testing/index.ts'
import { createHookCommand, sidebyHookCommand } from './session-hooks.ts'

const main = fileURLToPath(new URL('../cli/main.ts', import.meta.url))
const q = (s: string) => `'${s}'`

test('a hook runs this sideby by its real path when the started-by path is another program or missing', () => {
  const want = `${q(process.execPath)} ${q(main)} network-hook claude PreToolUse`
  assert.equal(sidebyHookCommand('network-hook', 'claude', 'PreToolUse', undefined), want)
  assert.equal(
    sidebyHookCommand('network-hook', 'claude', 'PreToolUse', fileURLToPath(import.meta.url)),
    want,
  )
  assert.equal(sidebyHookCommand('network-hook', 'claude', 'PreToolUse', '/no/such/sideby'), want)
})

test('a hook keeps the linked path sideby was started by, so an update or a Local Build switch reaches it', async () => {
  await withFakeHome(async (h) => {
    // Like a global install: bin/sideby -> node_modules/sideby/... -> the package folder.
    const bin = h.path('bin')
    await mkdir(bin)
    const link = join(bin, 'sideby')
    await symlink(main, link)
    assert.equal(
      sidebyHookCommand('unattended-hook', 'codex', 'Stop', link),
      `${q(process.execPath)} ${q(link)} unattended-hook codex Stop`,
    )
  })
})

test('a long-running session still uses its started-by link after bin/sideby switches to another install, and falls back if repointed elsewhere or removed', async () => {
  await withFakeHome(async (h) => {
    const bin = h.path('bin')
    const newerPkg = h.path('npm/sideby')
    const newerMain = join(newerPkg, 'dist/src/cli/main.js')
    const otherBin = h.path('other/cli.js')
    await mkdir(bin, { recursive: true })
    await mkdir(join(newerPkg, 'dist/src/cli'), { recursive: true })
    await mkdir(h.path('other'), { recursive: true })
    await writeFile(
      join(newerPkg, 'package.json'),
      JSON.stringify({ name: 'sideby', bin: { sideby: 'dist/src/cli/main.js' } }),
    )
    await writeFile(newerMain, '// newer sideby install\n')
    await writeFile(otherBin, '// unrelated program\n')
    const link = join(bin, 'sideby')
    await symlink(main, link)

    const hookCommand = createHookCommand(link, main)
    await rm(link)
    await symlink(newerMain, link)
    assert.equal(
      hookCommand('network-hook', 'claude', 'PreToolUse'),
      `${q(process.execPath)} ${q(link)} network-hook claude PreToolUse`,
    )

    await rm(link)
    await symlink(otherBin, link)
    assert.equal(
      hookCommand('network-hook', 'claude', 'PreToolUse'),
      `${q(process.execPath)} ${q(main)} network-hook claude PreToolUse`,
    )

    await rm(link)
    await symlink(newerMain, link)
    await rm(newerMain)
    assert.equal(
      hookCommand('network-hook', 'claude', 'PreToolUse'),
      `${q(process.execPath)} ${q(main)} network-hook claude PreToolUse`,
    )
  })
})
