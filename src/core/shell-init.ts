import { createHash } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Account } from '../types.ts'
import { ALIAS_NAME, aliasProblem, RESERVED_ALIASES } from './config.ts'
import { realpathOrNull, statOrNull, writeFileAtomic } from './fs-safe.ts'
import { singleQuote as quote } from './leaf-util.ts'
import { expandUserPath } from './paths.ts'

export const SHELLS = ['zsh', 'bash'] as const
export type Shell = (typeof SHELLS)[number]

export const SHELL_INIT_HEADER =
  '# sideby shell-init: one function per account, plus aliases from the sideby config'

export interface ResumeRouteFunction {
  family: string
  bin: string
  selectVar?: string
  selectEnvVar?: string
  selectFlags?: readonly string[]
  extraPatterns?: readonly string[]
}

const SHELL_VAR = /^[A-Za-z_][A-Za-z0-9_]*$/

const SESSION_ID_GLOB = '????????-????-????-????-????????????'

function resumeRouteFunction(r: ResumeRouteFunction): string | null {
  if (!ALIAS_NAME.test(r.bin) || RESERVED_ALIASES.has(r.bin)) return null
  const envVar = r.selectVar ?? r.selectEnvVar
  if (!envVar || !SHELL_VAR.test(envVar)) return null
  const id = SESSION_ID_GLOB
  const patterns = [id, `--resume=${id}`, ...(r.extraPatterns ?? []).map((p) => `${p}${id}`)].join('|')
  const flagCases = (r.selectFlags ?? []).flatMap((f) => [f, `${f}=*`]).join('|')
  const flagSkip = flagCases
    ? ` for a in "$@"; do case $a in ${flagCases}) command ${r.bin} "$@"; return;; esac; done;`
    : ''
  return [
    `function ${r.bin} { local a; if [ -z "\${${envVar}-}" ]; then${flagSkip} for a in "$@"; do case $a in ${patterns})`,
    ` command sideby resume ${quote(r.family)} -- "$@"; return;; esac; done; fi; command ${r.bin} "$@"; }`,
  ].join('')
}

function functionLines(
  accounts: readonly Account[],
  aliases: Readonly<Record<string, unknown>> | undefined,
  routes: readonly ResumeRouteFunction[],
): { lines: string[]; names: string[] } {
  const lines: string[] = []
  const names: string[] = []
  for (const acc of accounts) {
    const name = `sideby-${acc.family}-${acc.name}`
    lines.push(`${name}() { command sideby run ${quote(acc.ref)} -- "$@"; }`)
    names.push(name)
  }
  // WHY: `function name {`, never `name() {`: zsh expands a user's alias of that name there and fails.
  for (const alias of Object.keys(aliases ?? {}))
    if (!aliasProblem(alias)) {
      lines.push(`function ${alias} { command sideby run ${quote(alias)} -- "$@"; }`)
      names.push(alias)
    }
  for (const r of routes) {
    const fn = aliases && Object.hasOwn(aliases, r.bin) ? null : resumeRouteFunction(r)
    if (fn) {
      lines.push(fn)
      names.push(r.bin)
    }
  }
  return { lines, names }
}

export function shellInitGeneration(
  accounts: readonly Account[],
  aliases: Readonly<Record<string, unknown>> | undefined,
  routes: readonly ResumeRouteFunction[] = [],
): string {
  const { lines } = functionLines(accounts, aliases, routes)
  return createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 12)
}

export interface ShellInitReload {
  shell: Shell
  stampFile: string
}

function reloadHook(r: ShellInitReload, gen: string, names: readonly string[]): string[] {
  const hook =
    r.shell === 'zsh'
      ? 'autoload -Uz add-zsh-hook 2>/dev/null && add-zsh-hook precmd __sideby_reload'
      : `case ";\${PROMPT_COMMAND-};" in *";__sideby_reload;"*) ;; *) PROMPT_COMMAND="__sideby_reload\${PROMPT_COMMAND:+;$PROMPT_COMMAND}";; esac`
  return [
    `__sideby_gen=${quote(gen)}; __sideby_seen=${quote(gen)}; __sideby_fns=${quote(names.join(' '))}`,
    [
      `__sideby_reload() { local g f; { read -r g < ${quote(r.stampFile)}; } 2>/dev/null || return 0;`,
      ` [ -z "$g" ] || [ "$g" = "$__sideby_gen" ] || [ "$g" = "$__sideby_seen" ] && return 0;`,
      ` __sideby_seen=$g; for f in ${r.shell === 'zsh' ? `\${=__sideby_fns}` : '$__sideby_fns'}; do unset -f "$f" 2>/dev/null; done;`,
      ` eval "$(command sideby shell-init ${r.shell} 2>/dev/null)"; __sideby_seen=$g; }`,
    ].join(''),
    hook,
  ]
}

export function shellInitScript(
  accounts: readonly Account[],
  aliases: Readonly<Record<string, unknown>> | undefined,
  routes: readonly ResumeRouteFunction[] = [],
  reload?: ShellInitReload,
): string {
  const { lines, names } = functionLines(accounts, aliases, routes)
  const out = [SHELL_INIT_HEADER, ...lines]
  if (reload) out.push(...reloadHook(reload, shellInitGeneration(accounts, aliases, routes), names))
  return `${out.join('\n')}\n`
}

export const shellInitStampFile = (stateDir: string) => join(stateDir, 'shell-init.stamp')

export async function writeShellInitStamp(stampFile: string, gen: string): Promise<void> {
  await mkdir(dirname(stampFile), { recursive: true })
  const current = await readFile(stampFile, 'utf8').catch(() => null)
  if (current === `${gen}\n`) return
  await writeFileAtomic(stampFile, `${gen}\n`, 0o644)
}

export interface ShellInitWrite {
  shell: Shell
  path: string
  ok: boolean
  action?: 'written' | 'unchanged'
  message?: string
}

export async function writeShellInitFile(
  shell: Shell,
  configured: string,
  home: string,
  content: string,
): Promise<ShellInitWrite> {
  const base = { shell, path: configured }
  const expanded = expandUserPath(configured, home)
  if (!expanded)
    return { ...base, ok: false, message: `shellInitFile.${shell} must be an absolute or ~/ path` }
  try {
    const target = (await realpathOrNull(expanded)) ?? expanded
    const st = await statOrNull(target)
    if (st && !st.isFile()) return { ...base, ok: false, message: `${configured} is not a regular file` }
    if (st) {
      const current = await readFile(target, 'utf8')
      if (current === content) return { ...base, ok: true, action: 'unchanged' }
      if (current.trim() && !current.startsWith(SHELL_INIT_HEADER))
        return {
          ...base,
          ok: false,
          message: `${configured} was not written by sideby shell-init; move it aside or point shellInitFile.${shell} at another file`,
        }
    } else await mkdir(dirname(target), { recursive: true })
    await writeFileAtomic(target, content, st ? st.mode & 0o777 : 0o644)
    return { ...base, ok: true, action: 'written' }
  } catch (err) {
    return { ...base, ok: false, message: `cannot write ${configured}: ${(err as Error).message}` }
  }
}
