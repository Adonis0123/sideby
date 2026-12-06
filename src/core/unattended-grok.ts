// WHY: ADR-0104. Interactive Grok Build takes hooks only from files under `~/.grok/hooks/` (ADR-0058, ADR-0010), so
// Unattended Mode reaches Grok through one file sideby adds after the user confirms it, the way `handoff setup grok`
// adds `sideby-handoff.json`. Teardown removes it only while it is still exactly what setup wrote.
import { mkdir, readFile, rm, rmdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Env, QuotaSetupPlan } from '../types.ts'
import { writeFileAtomic } from './fs-safe.ts'
import { sidebyBinProblem } from './launch.ts'
import { tildify } from './paths.ts'
import type { AgyUnattendedSetup, AgyUnattendedSummary } from './unattended-agy.ts'

export const GROK_UNATTENDED_FILE = 'sideby-unattended.json'

const command = (event: string) => `sideby unattended-hook grok ${event}`

/** The whole file setup writes: Grok's ask tool refused while Unattended Mode is on, and a turn that ends on a question kept going once. */
export function grokUnattendedFileText(): string {
  const hooks = {
    hooks: {
      PreToolUse: [
        { matcher: 'ask_user_question', hooks: [{ type: 'command', command: command('PreToolUse') }] },
      ],
      Stop: [{ hooks: [{ type: 'command', command: command('Stop') }] }],
    },
  }
  return `${JSON.stringify(hooks, null, 2)}\n`
}

export const grokUnattendedFile = (home: string): string => join(home, '.grok', 'hooks', GROK_UNATTENDED_FILE)

/** The file's text, `null` when it is missing, or the error code that kept it from being read. */
async function readHookFile(path: string): Promise<{ text: string | null } | { error: string }> {
  try {
    return { text: await readFile(path, 'utf8') }
  } catch (err) {
    const code = err instanceof Error && 'code' in err && typeof err.code === 'string' ? err.code : 'error'
    return code === 'ENOENT' ? { text: null } : { error: code }
  }
}

/** Plan, apply and teardown for Grok Build's Unattended Mode hook file (spec §3.37, ADR-0104). */
export function grokUnattendedSetup(opts: {
  home: string
  env: Env
  accountDir?: string
}): AgyUnattendedSetup {
  const file = opts.accountDir
    ? join(opts.accountDir, 'hooks', GROK_UNATTENDED_FILE)
    : grokUnattendedFile(opts.home)
  const shown = tildify(file, opts.home)
  const want = grokUnattendedFileText()
  const plan = async (): Promise<QuotaSetupPlan> => {
    const read = await readHookFile(file)
    if ('error' in read)
      return {
        status: 'blocked',
        file,
        diff: '',
        message: `${shown} cannot be read (${read.error}); fix it and retry`,
      }
    const have = read.text
    const problem = await sidebyBinProblem(
      opts.env,
      'Grok runs `sideby unattended-hook` when its model asks you something',
    )
    // Checked also when the file is in place, so `coverage.grok` stays truthful once `sideby` leaves PATH.
    if (have === want)
      return problem
        ? { status: 'blocked', file, diff: '', message: `${shown} is in place, but ${problem}` }
        : { status: 'enabled', file, diff: '', message: `already set up in ${shown}` }
    if (have !== null)
      return {
        status: 'blocked',
        file,
        diff: '',
        message: `${shown} exists and is not sideby's; move it away and retry`,
      }
    if (problem) return { status: 'blocked', file, diff: '', message: problem }
    const added = want
      .trimEnd()
      .split('\n')
      .map((l) => `+${l}`)
      .join('\n')
    return {
      status: 'ready',
      file,
      diff: `--- /dev/null\n+++ ${shown}\n${added}\n`,
      message: `adds ${shown} so Unattended Mode refuses Grok's questions and keeps a turn that ends on a question going, in every Grok session of the Main Account; then run \`sideby doctor grok --fix\` to copy it to your other Grok accounts; undo with \`sideby unattended teardown grok\``,
    }
  }
  return {
    family: 'grok',
    summary:
      'Adds one sideby hook file to ~/.grok/hooks so Unattended Mode covers questions in Grok Build sessions.',
    plan,
    async apply() {
      const p = await plan()
      if (p.status !== 'ready') return { ...p, changed: false }
      await mkdir(join(opts.home, '.grok', 'hooks'), { recursive: true })
      await writeFileAtomic(file, want, 0o644)
      return { ...p, status: 'enabled', changed: true }
    },
    async teardown() {
      const read = await readHookFile(file)
      if ('error' in read)
        return {
          ok: false,
          message: `${shown} cannot be read (${read.error}); fix it and retry`,
          changed: false,
        }
      const have = read.text
      if (have === null)
        return { ok: true, message: `${shown} is not there; nothing to undo`, changed: false }
      if (have !== want)
        return {
          ok: false,
          message: `${shown} changed since setup; delete it yourself if you no longer want it`,
          changed: false,
        }
      await rm(file)
      // Setup may have made the folder; an empty one goes too, so the Main Account is back as it was.
      await rmdir(join(opts.home, '.grok', 'hooks')).catch(() => {})
      return {
        ok: true,
        message: `removed ${shown}; copies in other Grok accounts (hooks/${GROK_UNATTENDED_FILE}) stay until you delete them`,
        changed: true,
      }
    },
  }
}

/** Read-only summary for `sideby unattended` and the Panel (ADR-0104). */
export async function grokUnattendedStatus(opts: { home: string; env: Env }): Promise<AgyUnattendedSummary> {
  const p = await grokUnattendedSetup(opts).plan()
  return { status: p.status, file: tildify(p.file, opts.home), message: p.message }
}
