import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const ROOT = resolve(import.meta.dirname, '../..')

/** A rule returns one line per violation; `fix` tells the reader what to do about any of them. */
export interface Rule {
  id: string
  fix: string
  find(): string[] | Promise<string[]>
}

const cache = new Map<string, string>()

export function read(path: string): string {
  let text = cache.get(path)
  if (text === undefined) {
    text = readFileSync(join(ROOT, path), 'utf8')
    cache.set(path, text)
  }
  return text
}

export const exists = (path: string): boolean => existsSync(join(ROOT, path))

/** Every file git would publish, without links and files deleted in the working tree. */
export const FILES: readonly string[] = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 },
)
  .split('\0')
  .filter((f) => f && exists(f) && lstatSync(join(ROOT, f)).isFile())

const isTest = (f: string): boolean => /(\.test|-?test-helpers)\.ts$/.test(f)

export const TESTS: readonly string[] = FILES.filter((f) => /^(src|scripts|testing)\//.test(f) && isTest(f))

/** The modules sideby ships; the Panel's browser code is not among them. */
export const SOURCES: readonly string[] = FILES.filter(
  (f) => f.startsWith('src/') && f.endsWith('.ts') && !isTest(f) && !f.startsWith('src/panel/client/'),
)

/** The text without comments and string contents, line by line. */
export function codeOf(text: string): string {
  return text.replace(
    /\/\*[\s\S]*?\*\/|(?<![:'"`\\])\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g,
    (m) => m.replace(/[^\n]/g, ' '),
  )
}

export function hits(files: readonly string[], re: RegExp, text = (f: string) => read(f)): string[] {
  return files.flatMap((f) =>
    text(f)
      .split('\n')
      .flatMap((line, i) => (re.test(line) ? [`${f}:${i + 1}`] : [])),
  )
}

export const minus = <T>(a: Iterable<T>, b: Iterable<T>): T[] => {
  const known = new Set(b)
  return [...a].filter((x) => !known.has(x))
}

export const repeated = (list: readonly string[]): string[] => [
  ...new Set(list.filter((x, i) => list.indexOf(x) !== i)),
]
