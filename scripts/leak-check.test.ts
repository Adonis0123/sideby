import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

// WHY: under a git hook these name the real repository, and `git init` and `git add` here would write to it.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name]

const execFileAsync = promisify(execFile)
const SCRIPT = fileURLToPath(new URL('./leak-check.sh', import.meta.url))

async function runLeakCheck(
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ code: number; out: string; err: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('sh', [SCRIPT], { cwd, env })
    return { code: 0, out: stdout, err: stderr }
  } catch (e) {
    const err = e as { code?: number; stdout?: string; stderr?: string }
    return { code: typeof err.code === 'number' ? err.code : 1, out: err.stdout ?? '', err: err.stderr ?? '' }
  }
}

async function withTempGitRepo(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'sideby-leak-check-'))
  try {
    await execFileAsync('git', ['init', '-q'], { cwd: dir })
    await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

describe('scripts/leak-check.sh', () => {
  it('skips directory symlinks, catches leaks alongside them, and fails closed on scan errors', async () => {
    await withTempGitRepo(async (dir) => {
      await mkdir(join(dir, 'target'), { recursive: true })
      await writeFile(join(dir, 'target/ok.txt'), 'hello\n')
      await symlink('target', join(dir, 'dir-link'))
      await symlink('missing-target', join(dir, 'broken-link'))
      await execFileAsync('git', ['add', 'target/ok.txt', 'dir-link', 'broken-link'], { cwd: dir })

      const clean = await runLeakCheck(dir)
      assert.equal(clean.code, 0, clean.out + clean.err)
      assert.match(clean.out, /leak-check: clean/)

      const leakedPath = `/${'home'}/alice/project\n`
      await writeFile(join(dir, 'note.txt'), leakedPath)
      const found = await runLeakCheck(dir)
      assert.equal(found.code, 1, `expected exit 1, got ${found.code}: ${found.out}${found.err}`)
      assert.match(found.out, /note\.txt:1:/)
      assert.doesNotMatch(found.out, /leak-check: clean/)

      await rm(join(dir, 'note.txt'))
      const fakeBin = join(dir, '.fake-bin')
      await mkdir(fakeBin, { recursive: true })
      await writeFile(join(fakeBin, 'grep'), '#!/bin/sh\necho "grep: simulated failure" >&2\nexit 2\n')
      await chmod(join(fakeBin, 'grep'), 0o755)
      await writeFile(join(dir, '.gitignore'), '.fake-bin/\n')
      const failed = await runLeakCheck(dir, {
        ...process.env,
        PATH: `${fakeBin}:${process.env.PATH ?? ''}`,
      })
      assert.equal(failed.code, 2, `expected exit 2, got ${failed.code}: ${failed.out}${failed.err}`)
      assert.doesNotMatch(failed.out, /leak-check: clean/)

      await writeFile(join(dir, 'proxy.env'), 'KEY=1\n')
      const stray = await runLeakCheck(dir)
      assert.equal(stray.code, 2, stray.out + stray.err)
      assert.match(stray.err, /credential-shaped file/)
    })
  })
})
