// WHY: ADR-0089, ADR-0177 explicit global hook setups for Antigravity CLI (`agy`). Because `agy --settings` never loads
// lifecycle hooks, sideby manages named top-level keys inside `~/.gemini/config/hooks.json`, each after its own user
// confirmation, preserving every other key, indentation, trailing newline and file mode.
import { randomUUID } from 'node:crypto'
import { link, mkdir, realpath, rm } from 'node:fs/promises'
import { join, sep } from 'node:path'
import type { Env, QuotaSetup, QuotaSetupPlan } from '../types.ts'
import { detectIndent, isObj, type Json, lockedSettingsChange } from './claude-settings-file.ts'
import { lstatOrNull, readRegularFile, sha256, writeFileAtomic, writeIfUnchanged } from './fs-safe.ts'
import { sidebyBinProblem } from './launch.ts'
import { tildify } from './paths.ts'

const MAX_BYTES = 5_000_000

const canonical = (v: unknown): string => JSON.stringify(v)

export interface AgyHookSpec {
  key: string
  entry: Json
  /** WHY: ADR-0089: earlier shapes of `entry` (canonical JSON) still upgrade and tear down. */
  earlier?: readonly string[]
  /** WHY: ADR-0177: the next three are parts of sentences: "<runs>, so …", "adds … in <file>, <brings>", "added … to <file>; <now>". */
  runs: string
  summary: string
  brings: string
  now: string
  undo: string
}

export const agyHooksFile = (home: string): string => join(home, '.gemini', 'config', 'hooks.json')

type ReadHooksResult =
  | { kind: 'missing' }
  | { kind: 'ok'; text: string; obj: Json; mode: number }
  | { kind: 'blocked'; reason: string }

/** WHY: verify every parent directory under HOME is a real directory, never a symlink (ADR-0089). */
async function checkParentDirs(home: string, create: boolean): Promise<string | null> {
  const realHome = await realpath(home).catch(() => null)
  if (!realHome) return 'HOME could not be resolved'
  let cur = realHome
  for (const seg of ['.gemini', 'config']) {
    const next = join(cur, seg)
    const lst = await lstatOrNull(next)
    if (!lst) {
      if (!create) return null
      try {
        await mkdir(next, { mode: 0o700 })
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') return `directory ${seg} could not be created`
      }
      const after = await lstatOrNull(next)
      if (!after || after.isSymbolicLink() || !after.isDirectory())
        return `parent directory ${seg} is a symbolic link or not a directory`
      cur = next
      continue
    }
    if (lst.isSymbolicLink()) return `parent directory ${seg} is a symbolic link`
    if (!lst.isDirectory()) return `parent path ${seg} is not a directory`
    cur = next
  }
  const realConfig = await realpath(cur).catch(() => null)
  if (!realConfig?.startsWith(`${realHome}${sep}`)) return 'parent directory resolves outside HOME'
  return null
}

/** WHY: open hooks.json once without following symlinks or blocking on FIFOs so type, size, mode and bytes share one fd (ADR-0089). */
async function readHooksFile(home: string, file: string): Promise<ReadHooksResult> {
  const parentErr = await checkParentDirs(home, false)
  if (parentErr) return { kind: 'blocked', reason: parentErr }
  const res = await readRegularFile(file, { maxBytes: MAX_BYTES, encoding: 'utf8' })
  if (!res.ok) {
    if (res.reason === 'missing') return { kind: 'missing' }
    if (res.reason === 'symlink') return { kind: 'blocked', reason: 'it is a symbolic link' }
    if (res.reason === 'not-file') return { kind: 'blocked', reason: 'it is not a regular file' }
    if (res.reason === 'too-large') return { kind: 'blocked', reason: 'it is too large to be a hooks file' }
    return { kind: 'blocked', reason: `it could not be read (${res.code ?? 'error'})` }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(res.data)
  } catch {
    return { kind: 'blocked', reason: 'it is not valid JSON' }
  }
  if (!isObj(parsed)) return { kind: 'blocked', reason: 'it is not a JSON object' }
  return { kind: 'ok', text: res.data, obj: parsed, mode: res.stat.mode & 0o777 }
}

/** WHY: copy own keys via null-prototype object so even a literal `"__proto__"` key survives teardown (ADR-0089). */
function withoutKey(obj: Json, drop: string): Json {
  const out = Object.create(null) as Json
  for (const [k, v] of Object.entries(obj))
    if (k !== drop)
      Object.defineProperty(out, k, { value: v, enumerable: true, configurable: true, writable: true })
  return out
}

/** ADR-0177: an entry is put in and taken out as text, so everything else in the file stays byte for byte. */
function entryText(text: string, key: string, value: unknown): { all: string; start: string } {
  const all = JSON.stringify({ [key]: value }, null, detectIndent(text)).slice(1, -1)
  const own = text.includes('\r\n') ? all.replaceAll('\n', '\r\n') : all
  return { all: own, start: own.trimEnd() }
}

const holds = (text: string, obj: Json): boolean => {
  try {
    return canonical(JSON.parse(text)) === canonical(obj)
  } catch {
    return false
  }
}

/** ADR-0177: where the members called `key` of the outermost object stand, whatever way the file is laid out. */
function memberSpans(text: string, key: string): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  let depth = 0
  let from = -1
  let mine = false
  for (const m of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],]/g)) {
    const t = m[0]
    if ((t === ',' || t === '}') && depth === 1) {
      if (mine) out.push({ from, to: text.slice(0, m.index).trimEnd().length })
      from = -1
      mine = false
    }
    if (t === '{' || t === '[') depth++
    else if (t === '}' || t === ']') depth--
    else if (depth === 1 && from < 0 && t !== ',') {
      from = m.index
      mine = JSON.parse(t) === key
    }
  }
  return out
}

// WHY: what is left of a file sideby made once its entries are out. Nobody writes it, so no record is needed to know it.
const MADE = '{\n}\n'

function withEntry(text: string, obj: Json, key: string, value: unknown): string | null {
  const { all, start } = entryText(text, key, value)
  const at = memberSpans(text, key)[0]
  const head = text.slice(0, text.lastIndexOf('}')).trimEnd()
  const next = at
    ? text.slice(0, at.from) + start.trimStart() + text.slice(at.to)
    : `${head}${head.endsWith('{') ? all : `,${start}`}${text.slice(head.length)}`
  return holds(next, { ...obj, [key]: value }) ? next : null
}

function withoutEntry(text: string, obj: Json, key: string): string | null {
  const at = memberSpans(text, key)[0]
  if (!at) return null
  const head = text.slice(0, at.from).trimEnd()
  const tail = text.slice(at.to)
  const next = head.endsWith(',')
    ? head.slice(0, -1) + tail
    : head + tail.replace(/^\s*,/.test(tail) ? /^\s*,/ : /^\r?\n/, '')
  return holds(next, withoutKey(obj, key)) ? next : null
}

/** WHY: made whole beside it and linked into place, so a create that fails leaves nothing and never takes another's. */
async function createWhole(file: string, body: string): Promise<{ failed?: string; left?: string }> {
  const tmp = `${file}.sideby-${randomUUID()}`
  let failed: string | undefined
  try {
    await writeFileAtomic(tmp, body, 0o600)
    await link(tmp, file)
  } catch (err) {
    failed = (err as NodeJS.ErrnoException).code ?? 'error'
  }
  // WHY: once linked the entry works, so a second name that stays is told, never taken for a failure.
  const left = await rm(tmp, { force: true }).then(
    () => undefined,
    () => tmp,
  )
  return { ...(failed ? { failed } : {}), ...(left ? { left } : {}) }
}

/** WHY: render a minimal unified diff from the actual before/after file text so compact JSON rewrites are shown truthfully (ADR-0089). */
function diffLines(before: string | null, after: string, shown: string): string {
  const split = (s: string) => (s === '' ? [] : s.replace(/\n$/, '').split('\n'))
  const a = before === null ? [] : split(before)
  const b = split(after)
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++
  const ctx = 2
  const startA = Math.max(0, head - ctx)
  const endA = Math.min(a.length, a.length - tail + ctx)
  const endB = Math.min(b.length, b.length - tail + ctx)
  const oldCount = endA - startA
  const newCount = endB - startA
  const lines: string[] = [
    `--- ${before === null ? '/dev/null' : shown}`,
    `+++ ${shown}`,
    `@@ -${before === null ? 0 : startA + 1},${oldCount} +${startA + 1},${newCount} @@`,
  ]
  for (let i = startA; i < head; i++) lines.push(` ${a[i]}`)
  for (let i = head; i < a.length - tail; i++) lines.push(`-${a[i]}`)
  for (let i = head; i < b.length - tail; i++) lines.push(`+${b[i]}`)
  for (let i = a.length - tail; i < endA; i++) lines.push(` ${a[i]}`)
  return `${lines.join('\n')}\n`
}

/** WHY: ADR-0177: reads one file, so a list may ask each time. */
export async function hasAgyHook(home: string, env: Env, spec: AgyHookSpec): Promise<boolean> {
  const read = await readHooksFile(home, agyHooksFile(home))
  return (
    read.kind === 'ok' &&
    Object.hasOwn(read.obj, spec.key) &&
    canonical(read.obj[spec.key]) === canonical(spec.entry) &&
    (await sidebyBinProblem(env, spec.runs)) === null
  )
}

export type AgyTeardownResult = Awaited<ReturnType<QuotaSetup['teardown']>> & { changed?: boolean }
export type AgyApplyResult = QuotaSetupPlan & { changed?: boolean }

export interface AgyHookSetup {
  family: string
  summary: string
  plan(): Promise<QuotaSetupPlan>
  apply(): Promise<AgyApplyResult>
  teardown(): Promise<AgyTeardownResult>
}

/** Plan, apply and teardown for one entry in Antigravity CLI's global `hooks.json` (spec §3.37, ADR-0089, ADR-0177). */
export function agyHookSetup(
  opts: { home: string; stateDir: string; env: Env },
  spec: AgyHookSpec,
): AgyHookSetup {
  const file = agyHooksFile(opts.home)
  const shown = tildify(file, opts.home)
  const { key, entry, earlier = [] } = spec
  const blocked = (message: string) => ({ status: 'blocked' as const, file, diff: '', message })

  const read = async (): Promise<ReadHooksResult> => {
    const r = await readHooksFile(opts.home, file)
    return r.kind === 'ok' && memberSpans(r.text, key).length > 1
      ? { kind: 'blocked', reason: `it has "${key}" more than once` }
      : r
  }

  /** WHY: the plan and the write judge what they read by the same rule, the write again under the lock. */
  const judge = async (r: ReadHooksResult): Promise<{ plan: QuotaSetupPlan; next?: string }> => {
    if (r.kind === 'blocked')
      return { plan: blocked(`${shown} cannot be changed safely (${r.reason}); fix it and retry`) }
    const problem = await sidebyBinProblem(opts.env, spec.runs)
    const there = r.kind === 'ok' && Object.hasOwn(r.obj, key)
    if (there && canonical(r.obj[key]) === canonical(entry))
      return {
        plan: problem
          ? blocked(`${shown} has "${key}", but ${problem}`)
          : { status: 'enabled', file, diff: '', message: `already set up in ${shown}` },
      }
    if (there && !earlier.includes(canonical(r.obj[key])))
      return {
        plan: blocked(
          `${shown} already has a "${key}" entry not written by sideby; remove or rename it and retry`,
        ),
      }
    if (problem) return { plan: blocked(problem) }
    // WHY: once entries are out it could not be told from a file sideby made, and teardown would delete it.
    if (r.kind === 'ok' && r.text === MADE)
      return { plan: blocked(`${shown} is empty; delete it and retry, and sideby makes a new one`) }
    const next = r.kind === 'ok' ? withEntry(r.text, r.obj, key, entry) : withEntry(MADE, {}, key, entry)
    if (next === null)
      return {
        plan: blocked(`sideby cannot tell where its entry goes in ${shown}; lay it out anew and retry`),
      }
    // WHY: sideby reads no larger file, so a larger one could not be undone.
    if (Buffer.byteLength(next) > MAX_BYTES)
      return {
        plan: blocked(
          `${shown} would be too large with this entry; take out what you no longer need and retry`,
        ),
      }
    return {
      next,
      plan: {
        status: 'ready',
        file,
        diff: diffLines(r.kind === 'ok' ? r.text : null, next, shown),
        ...(there ? { upgrade: true } : {}),
        message: `${there ? 'updates' : 'adds'} "${key}" in ${shown} ${spec.brings}; undo any time with \`${spec.undo}\``,
      },
    }
  }

  const add = async (): Promise<AgyApplyResult> => {
    const r = await read()
    const { plan, next } = await judge(r)
    if (next === undefined) return { ...plan, changed: false }
    let alsoLeft = ''
    if (r.kind === 'ok') {
      if (!(await writeIfUnchanged(file, sha256(r.text), next, r.mode)))
        return {
          ...blocked(`${shown} changed while sideby was writing, so nothing was changed; try again`),
          changed: false,
        }
    } else {
      const dirErr = await checkParentDirs(opts.home, true)
      if (dirErr)
        return {
          ...blocked(`${shown} cannot be created safely (${dirErr}); fix it and retry`),
          changed: false,
        }
      const { failed, left } = await createWhole(file, next)
      if (left) alsoLeft = `; ${tildify(left, opts.home)} could not be removed, so delete it`
      if (failed)
        return {
          ...blocked(
            (failed === 'EEXIST'
              ? `${shown} was created while sideby was writing, so nothing was overwritten; try again`
              : `${shown} could not be created (${failed}); try again`) + alsoLeft,
          ),
          changed: false,
        }
    }
    return {
      ...plan,
      status: 'enabled',
      changed: true,
      message: `added "${key}" to ${shown}; ${spec.now}${alsoLeft}`,
    }
  }

  const remove = async (): Promise<AgyTeardownResult> => {
    const no = (message: string) => ({ ok: false, changed: false, message })
    const r = await read()
    if (r.kind === 'missing')
      return { ok: true, changed: false, message: `already removed (${shown} does not exist)` }
    if (r.kind === 'blocked')
      return no(`${shown} cannot be changed safely (${r.reason}); remove "${key}" by hand`)
    if (!Object.hasOwn(r.obj, key))
      return { ok: true, changed: false, message: `already removed (no "${key}" in ${shown})` }
    if (![canonical(entry), ...earlier].includes(canonical(r.obj[key])))
      return no(
        `"${key}" in ${shown} was changed outside sideby; remove it by hand so nothing of yours is lost`,
      )
    const next = withoutEntry(r.text, r.obj, key)
    if (next === null) return no(`sideby cannot tell where "${key}" ends in ${shown}; remove it by hand`)
    // WHY: both, so a file of the user that another program laid out like this is kept, if empty.
    if (next === MADE && r.text === withEntry(MADE, {}, key, r.obj[key])) {
      // WHY: re-read right before unlink so a concurrent save from `agy /hooks` is never deleted (ADR-0089).
      const again = await read()
      if (again.kind !== 'ok' || again.text !== r.text)
        return no(`${shown} changed while sideby was removing its entry, so nothing was deleted; try again`)
      await rm(file, { force: true })
      return { ok: true, changed: true, message: `removed ${shown} (it held only "${key}")` }
    }
    if (!(await writeIfUnchanged(file, sha256(r.text), next, r.mode)))
      return no(`${shown} changed while sideby was writing, so nothing was changed; try again`)
    return { ok: true, changed: true, message: `removed "${key}" from ${shown}` }
  }

  const locked = async <T>(run: () => Promise<T>, failed: (message: string) => T): Promise<T> => {
    let out: T | undefined
    const lockErr = await lockedSettingsChange(opts.stateDir, file, async () => {
      out = await run()
      return null
    })
    return lockErr || out === undefined ? failed(lockErr ?? 'nothing was changed; try again') : out
  }

  return {
    family: 'agy',
    summary: spec.summary,
    plan: async () => (await judge(await read())).plan,
    async apply() {
      const first = (await judge(await read())).plan
      if (first.status !== 'ready') return { ...first, changed: false }
      return locked(add, (message) => ({ ...blocked(message), changed: false }))
    },
    teardown: () => locked(remove, (message) => ({ ok: false, changed: false, message })),
  }
}
