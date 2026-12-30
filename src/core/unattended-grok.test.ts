// WHY: ADR-0104 writes a file into a Host directory (`~/.grok/hooks/`): preview first (exit 10), write only with
// `--yes`, refuse a file that is not sideby's, and teardown leaves the folder byte for byte as it was.
import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { diffSnapshots, snapshot, withFakeHome } from '../../testing/index.ts'
import { sideby } from '../cli/cli-test-helpers.ts'
import { grokUnattendedFileText } from './unattended-grok.ts'

describe('sideby unattended setup grok (ADR-0104)', () => {
  it('previews, writes with --yes, covers grok, and teardown restores the Grok folder', async () => {
    await withFakeHome(async (h) => {
      await h.write('.grok/hooks/notify.json', '{"hooks":{}}\n')
      const bin = h.path('bin')
      await mkdir(bin, { recursive: true })
      await writeFile(join(bin, 'sideby'), '#!/bin/sh\n')
      await chmod(join(bin, 'sideby'), 0o755)
      const env = { PATH: bin }
      const before = await snapshot(h.path('.grok'))

      const preview = await sideby(h, ['unattended', 'setup', 'grok', '--json'], env)
      assert.equal(preview.code, 10)
      assert.equal(JSON.parse(preview.out).plan.status, 'ready')
      assert.deepEqual(diffSnapshots(before, await snapshot(h.path('.grok'))), [])

      const applied = await sideby(h, ['unattended', 'setup', 'grok', '--yes', '--json'], env)
      assert.equal(applied.code, 0)
      assert.equal(
        await readFile(h.path('.grok/hooks/sideby-unattended.json'), 'utf8'),
        grokUnattendedFileText(),
      )
      const status = JSON.parse((await sideby(h, ['unattended', '--json'], env)).out)
      assert.equal(status.coverage.grok, 'covered')
      assert.equal(status.grokSetup.status, 'enabled')

      assert.equal((await sideby(h, ['unattended', 'teardown', 'grok', '--json'], env)).code, 0)
      assert.deepEqual(diffSnapshots(before, await snapshot(h.path('.grok'))), [])

      await h.write('.grok/hooks/sideby-unattended.json', '{"hooks":{"Stop":[]}}\n')
      const foreign = JSON.parse(
        (await sideby(h, ['unattended', 'setup', 'grok', '--yes', '--json'], env)).out,
      )
      assert.match(JSON.stringify(foreign), /is not sideby's/)
      assert.equal(
        await readFile(h.path('.grok/hooks/sideby-unattended.json'), 'utf8'),
        '{"hooks":{"Stop":[]}}\n',
      )
    })
  })

  it('reports Grok not covered when the hook file cannot be read or sideby left PATH', async () => {
    await withFakeHome(async (h) => {
      const bin = h.path('bin')
      await mkdir(bin, { recursive: true })
      await mkdir(h.path('.grok/hooks/sideby-unattended.json'), { recursive: true })
      const unreadable = await sideby(h, ['unattended', '--json'], { PATH: bin })
      assert.equal(unreadable.code, 0)
      const u = JSON.parse(unreadable.out)
      assert.deepEqual([u.grokSetup.status, u.coverage.grok], ['blocked', 'not-covered'])
      assert.match(u.grokSetup.message, /cannot be read \(EISDIR\)/)
      const undo = await sideby(h, ['unattended', 'teardown', 'grok', '--json'], { PATH: bin })
      assert.match(undo.out, /cannot be read/)

      await rm(h.path('.grok/hooks/sideby-unattended.json'), { recursive: true })
      await h.write('.grok/hooks/sideby-unattended.json', grokUnattendedFileText())
      const gone = JSON.parse((await sideby(h, ['unattended', '--json'], { PATH: bin })).out)
      assert.deepEqual([gone.grokSetup.status, gone.coverage.grok], ['blocked', 'not-covered'])
      assert.match(gone.grokSetup.message, /is in place, but sideby is not on PATH/)
    })
  })
})
