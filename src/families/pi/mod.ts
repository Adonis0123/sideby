// WHY: sideby's pi extension (spec §3.32 step 3b, the pattern of ADR-0039 and ADR-0088): `mods/pi/speed.js` in the
// package, loaded for one run with pi's `-e <file>`, so nothing is written into the Account directory. The rules
// below follow pi 1.7.0's own parser (`dist/cli/args.js`, `dist/main.js`, read 2026-12-03).
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { packageRoot } from '../../core/version.ts'
import type { Env } from '../../types.ts'

/** WHY: only the file of the package this code runs from; a missing one means no `-e`, never a file elsewhere. */
export function piModFile(): string | undefined {
  const root = packageRoot()
  const file = root && join(root, 'mods', 'pi', 'speed.js')
  return file && existsSync(file) ? file : undefined
}

// WHY: pi takes a subcommand only from its first word (after it removes `--agent-dir <dir>`); `pi -e <file> list`
// would send "list" as a prompt.
const SUBCOMMANDS = new Set(['install', 'remove', 'uninstall', 'update', 'list', 'config', 'auth', 'mcp'])
// WHY: options after which pi has no terminal UI, or the user turned extensions off (`-ne`).
const STOP = new Set([
  '-p',
  '--print',
  '--export',
  '--list-models',
  '-h',
  '--help',
  '-v',
  '--version',
  '-ne',
  '--no-extensions',
])
// WHY: options whose next word pi always takes as their value, so it is never read as an option or a prompt.
const VALUED = new Set([
  '--provider',
  '--model',
  '--api-key',
  '--system-prompt',
  '--append-system-prompt',
  '--name',
  '-n',
  '--session',
  '--session-id',
  '--fork',
  '--session-dir',
  '--models',
  '--tools',
  '-t',
  '--exclude-tools',
  '-xt',
  '--thinking',
  '--skill',
  '--prompt-template',
  '--theme',
])
// WHY: pi rejects any other single-dash word ("Unknown option"), combined ones such as `-cp` included.
const SHORT = new Set(['-c', '-r', '-nt', '-nbt', '-ns', '-np', '-nc', '-a', '-na'])

function withoutAgentDir(args: readonly string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--') return [...out, ...args.slice(i)]
    if (args[i] === '--agent-dir') i++
    else out.push(args[i]!)
  }
  return out
}

/**
 * WHY: `args` with `-e <file>` in front for a session a person works in. Unchanged when the package has no file, when
 * pi gets no terminal on stdin and stdout (it then runs in print mode), when the terminal asks pi for a resume
 * command (`OSC7577_TOKEN`: pi drops that command for a session opened from another folder once `-e` is given), for
 * a subcommand, for any option in STOP or a mode other than `text`, for a word pi rejects, or when the file is passed.
 */
export function withPiMod(
  args: readonly string[],
  file: string | undefined,
  host: { tty: boolean; env: Env },
): string[] {
  const same = [...args]
  if (!file || !host.tty || host.env.OSC7577_TOKEN) return same
  const words = withoutAgentDir(args)
  if (SUBCOMMANDS.has(words[0] ?? '')) return same
  for (let i = 0; i < words.length; i++) {
    const a = words[i]!
    const next = words[i + 1]
    if (a === '--') break
    if (STOP.has(a)) return same
    if (a === '--mode' || a.startsWith('--mode=')) {
      const mode = a === '--mode' ? next : a.slice('--mode='.length)
      if (mode !== 'text') return same
      if (a === '--mode') i++
    } else if (a === '-e' || a === '--extension') {
      if (next === file) return same
      i++
    } else if (VALUED.has(a)) i++
    else if (a === '--use-theme' || a === '--tui-mode') {
      if (next !== undefined && !next.startsWith('-')) i++
    } else if (a.startsWith('--')) {
      // WHY: an option pi does not know (an extension's flag) takes the next word unless it looks like an option.
      if (next !== undefined && !next.startsWith('-') && !next.startsWith('@')) i++
    } else if (a.startsWith('-') && !SHORT.has(a)) return same
  }
  return ['-e', file, ...args]
}
