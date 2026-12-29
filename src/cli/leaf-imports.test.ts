import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const SRC_ROOT = fileURLToPath(new URL('..', import.meta.url))

type Token = { kind: 'ident' | 'string' | 'punct'; value: string }

const REGEX_PREV_KEYWORDS = new Set([
  'return',
  'throw',
  'case',
  'in',
  'of',
  'typeof',
  'void',
  'delete',
  'yield',
  'await',
  'else',
  'do',
])

const REGEX_PREV_PUNCT = new Set([
  '(',
  '[',
  '{',
  ',',
  ';',
  ':',
  '=',
  '!',
  '?',
  '&',
  '|',
  '^',
  '~',
  '+',
  '-',
  '*',
])

function tokenize(src: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  const canStartRegex = () => {
    const prev = tokens[tokens.length - 1]
    if (!prev) return true
    if (prev.kind === 'punct') return REGEX_PREV_PUNCT.has(prev.value)
    return prev.kind === 'ident' && REGEX_PREV_KEYWORDS.has(prev.value)
  }
  while (i < src.length) {
    const c = src[i]!
    const n = src[i + 1]
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') {
      i++
      continue
    }
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++
      continue
    }
    if (c === '/' && n === '*') {
      i += 2
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++
      i += 2
      continue
    }
    if (c === '/' && canStartRegex()) {
      let inClass = false
      i++
      while (i < src.length) {
        const r = src[i]!
        if (r === '\\') i += 2
        else if (r === '[') {
          inClass = true
          i++
        } else if (r === ']') {
          inClass = false
          i++
        } else if (r === '/' && !inClass) {
          i++
          break
        } else i++
      }
      while (i < src.length && /[a-z]/i.test(src[i]!)) i++
      tokens.push({ kind: 'punct', value: '/re/' })
      continue
    }
    if (c === "'" || c === '"') {
      const q = c
      let val = ''
      i++
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\' && i + 1 < src.length) {
          val += src[i + 1]!
          i += 2
        } else {
          val += src[i]!
          i++
        }
      }
      i++
      tokens.push({ kind: 'string', value: val })
      continue
    }
    if (c === '`') {
      let val = ''
      let hasExpr = false
      i++
      while (i < src.length && src[i] !== '`') {
        if (src[i] === '\\' && i + 1 < src.length) {
          val += src[i + 1]!
          i += 2
        } else if (src[i] === '$' && src[i + 1] === '{') {
          hasExpr = true
          let depth = 1
          i += 2
          while (i < src.length && depth > 0) {
            if (src[i] === '{') depth++
            else if (src[i] === '}') depth--
            i++
          }
        } else {
          val += src[i]!
          i++
        }
      }
      i++
      tokens.push(hasExpr ? { kind: 'punct', value: '`tpl`' } : { kind: 'string', value: val })
      continue
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1
      while (j < src.length && /[A-Za-z0-9_$]/.test(src[j]!)) j++
      tokens.push({ kind: 'ident', value: src.slice(i, j) })
      i = j
      continue
    }
    tokens.push({ kind: 'punct', value: c })
    i++
  }
  return tokens
}

export function extractRuntimeImports(src: string): { specifiers: string[]; dynamicExpr: boolean } {
  const tokens = tokenize(src)
  const specifiers: string[] = []
  let dynamicExpr = false

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!
    const prev = tokens[i - 1]
    const next = tokens[i + 1]
    if (prev?.kind === 'punct' && prev.value === '.') continue

    if (t.kind === 'ident' && t.value === 'import') {
      if (!next || (next.kind === 'punct' && next.value === '.')) continue
      if (next.kind === 'punct' && next.value === '(') {
        const arg = tokens[i + 2]
        const after = tokens[i + 3]
        if (arg?.kind === 'string' && after?.kind === 'punct' && (after.value === ')' || after.value === ','))
          specifiers.push(arg.value)
        else dynamicExpr = true
        continue
      }
      if (next.kind === 'string') {
        specifiers.push(next.value)
        continue
      }
      const next2 = tokens[i + 2]
      const isTypeOnly =
        next.kind === 'ident' &&
        next.value === 'type' &&
        next2 !== undefined &&
        !(next2.kind === 'ident' && next2.value === 'from') &&
        !(next2.kind === 'punct' && next2.value === ',')
      if (isTypeOnly) continue
      for (let j = i + 1; j < tokens.length - 1; j++) {
        const cur = tokens[j]!
        if (cur.kind === 'punct' && cur.value === ';') break
        if (cur.kind === 'ident' && cur.value === 'from' && tokens[j + 1]?.kind === 'string') {
          specifiers.push(tokens[j + 1]!.value)
          i = j + 1
          break
        }
      }
      continue
    }

    if (t.kind === 'ident' && t.value === 'export') {
      if (!next) continue
      if (next.kind === 'ident' && next.value === 'type') continue
      if (next.kind === 'punct' && (next.value === '*' || next.value === '{')) {
        let j = i + 1
        if (next.value === '{') {
          let depth = 1
          j++
          while (j < tokens.length && depth > 0) {
            if (tokens[j]!.kind === 'punct' && tokens[j]!.value === '{') depth++
            else if (tokens[j]!.kind === 'punct' && tokens[j]!.value === '}') depth--
            j++
          }
        } else {
          j++
          if (tokens[j]?.kind === 'ident' && tokens[j]!.value === 'as') j += 2
        }
        if (tokens[j]?.kind === 'ident' && tokens[j]!.value === 'from' && tokens[j + 1]?.kind === 'string') {
          specifiers.push(tokens[j + 1]!.value)
          i = j + 1
        }
      }
    }
  }
  return { specifiers, dynamicExpr }
}

interface FastPathEntry {
  entry: string
  mustReach: string
  allowed: readonly string[]
  allowedPackages?: readonly string[]
}

const FAST_PATH_ENTRIES: readonly FastPathEntry[] = [
  {
    entry: 'quota/statusline-tap.ts',
    mustReach: 'families/claude/quota-cache.ts',
    allowed: [
      'quota/statusline-tap.ts',
      'families/claude/quota-cache.ts',
      'families/claude/layout.ts',
      'core/account-name.ts',
      'core/fs-safe.ts',
      'core/leaf-util.ts',
      'core/paths.ts',
    ],
  },
  {
    entry: 'agy/statusline.ts',
    mustReach: 'core/fs-safe.ts',
    allowed: ['agy/statusline.ts', 'core/fs-safe.ts', 'core/leaf-util.ts', 'core/paths.ts'],
  },
  {
    entry: 'handoff/hook.ts',
    mustReach: 'families/claude/quota-cache.ts',
    allowed: [
      'handoff/hook.ts',
      'handoff/levels.ts',
      'handoff/messages.ts',
      'handoff/reader.ts',
      'families/claude/handoff-hook.ts',
      'families/claude/login-text.ts',
      'families/claude/quota-cache.ts',
      'families/claude/layout.ts',
      'families/codex/handoff-hook.ts',
      'families/codex/rate-limits.ts',
      'families/grok/handoff-hook.ts',
      'families/grok/quota-log.ts',
      'core/account-name.ts',
      'core/file-memo.ts',
      'core/fs-safe.ts',
      'core/handoff-chain.ts',
      'core/leaf-util.ts',
      'core/lock.ts',
      'core/paths.ts',
      'core/progress-state.ts',
      'core/quota-levels.ts',
      'core/quota-store.ts',
    ],
  },
  {
    entry: 'network/hook.ts',
    mustReach: 'core/egress.ts',
    allowed: [
      'network/hook.ts',
      'core/egress.ts',
      'core/fs-safe.ts',
      'core/leaf-util.ts',
      'core/paths.ts',
      'core/prompt-origin.ts',
    ],
    allowedPackages: ['network-portal/egress'],
  },
  {
    entry: 'unattended/hook.ts',
    mustReach: 'core/unattended-state.ts',
    allowed: [
      'unattended/hook.ts',
      'core/desktop-presence.ts',
      'core/unattended-state.ts',
      'core/unattended-pending.ts',
      'core/pending-summary.ts',
      'core/pending-urgent.ts',
      'core/unattended-retry.ts',
      'core/unattended-attended.ts',
      'core/unattended-wait.ts',
      'core/prompt-origin.ts',
      'core/fs-safe.ts',
      'core/leaf-util.ts',
      'core/lock.ts',
      'core/paths.ts',
    ],
  },
  {
    entry: 'speed/grok-line.ts',
    mustReach: 'core/fs-safe.ts',
    allowed: ['speed/grok-line.ts', 'core/fs-safe.ts', 'core/leaf-util.ts', 'core/paths.ts'],
  },
  {
    entry: 'progress/hook.ts',
    mustReach: 'core/progress-state.ts',
    allowed: [
      'progress/hook.ts',
      'core/desktop-presence.ts',
      'core/progress-state.ts',
      'core/prompt-origin.ts',
      'core/handoff-chain.ts',
      'core/unattended-attended.ts',
      'core/unattended-state.ts',
      'core/fs-safe.ts',
      'core/leaf-util.ts',
      'core/lock.ts',
      'core/paths.ts',
    ],
  },
]

const FORBIDDEN = (rel: string) =>
  rel === 'runtime.ts' ||
  rel === 'core/accounts.ts' ||
  rel === 'core/quota-fetch.ts' ||
  /^families\/[^/]+\/index\.ts$/.test(rel)

describe('fast-path leaf imports', () => {
  it('extracts static imports, re-exports, and dynamic imports while ignoring type-only, comments, and strings', () => {
    const sample = `
      import a from './a.ts'
      import './side.ts'
      import type { T } from './type-only.ts'
      import type DefaultT from './type-default.ts'
      export { x } from './reexport.ts'
      export * from './star.ts'
      export * as ns from './ns.ts'
      export type { U } from './export-type.ts'
      // import './commented.ts'
      /* export * from './block-commented.ts' */
      const msg = "import('./in-string.ts')"
      const re = /import\\('\\.\\/in-regex\\.ts'\\)/
      const url = import.meta.url
      const dyn = await import('./dynamic.ts')
    `
    const res = extractRuntimeImports(sample)
    assert.equal(res.dynamicExpr, false)
    assert.deepEqual(res.specifiers, [
      './a.ts',
      './side.ts',
      './reexport.ts',
      './star.ts',
      './ns.ts',
      './dynamic.ts',
    ])

    const nonLiteral = extractRuntimeImports('const m = await import(specifier)')
    assert.equal(nonLiteral.dynamicExpr, true)
  })

  it('covers every pre-Node-check fast-path entry in src/cli/main.ts and keeps all 7 leaf-only', async () => {
    const mainSrc = await readFile(join(SRC_ROOT, 'cli/main.ts'), 'utf8')
    const mainStart = mainSrc.indexOf('export async function main(')
    const nodeCheck = mainSrc.indexOf('if (nodeTooOld())', mainStart)
    assert.ok(mainStart > 0 && nodeCheck > mainStart, 'fast-path section in src/cli/main.ts not found')
    const fastBlock = mainSrc.slice(mainStart, nodeCheck)
    const mainEntries = extractRuntimeImports(fastBlock)
      .specifiers.map((s) => relative(SRC_ROOT, resolve(join(SRC_ROOT, 'cli'), s)).replaceAll('\\', '/'))
      .sort()
    assert.deepEqual(
      mainEntries,
      FAST_PATH_ENTRIES.map((e) => e.entry).sort(),
      'Every pre-Node-check fast-path entry in src/cli/main.ts must be in FAST_PATH_ENTRIES',
    )

    for (const spec of FAST_PATH_ENTRIES) {
      const seen = new Set<string>()
      const packages = new Set<string>()
      const dynamicFiles: string[] = []
      const walk = async (absFile: string) => {
        const rel = relative(SRC_ROOT, absFile).replaceAll('\\', '/')
        if (seen.has(rel)) return
        seen.add(rel)
        const text = await readFile(absFile, 'utf8')
        const { specifiers, dynamicExpr } = extractRuntimeImports(text)
        if (dynamicExpr) dynamicFiles.push(rel)
        for (const s of specifiers) {
          if (s.startsWith('./') || s.startsWith('../')) {
            await walk(resolve(dirname(absFile), s))
          } else if (!s.startsWith('node:')) {
            packages.add(s)
          }
        }
      }
      await walk(join(SRC_ROOT, spec.entry))
      assert.ok(seen.has(spec.mustReach), `${spec.entry}: walk did not reach ${spec.mustReach}`)
      const forbidden = [...seen].filter(FORBIDDEN)
      assert.deepEqual(forbidden, [], `${spec.entry}: forbidden modules reached: ${forbidden.join(', ')}`)
      const allowed = new Set(spec.allowed)
      const unexpected = [...seen].filter((f) => !allowed.has(f))
      assert.deepEqual(unexpected, [], `${spec.entry}: unexpected modules reached: ${unexpected.join(', ')}`)
      assert.deepEqual(
        dynamicFiles,
        [],
        `${spec.entry}: dynamic non-literal import() in ${dynamicFiles.join(', ')}`,
      )
      const allowedPkgs = new Set(spec.allowedPackages ?? [])
      const unexpectedPkgs = [...packages].filter((p) => !allowedPkgs.has(p))
      assert.deepEqual(
        unexpectedPkgs,
        [],
        `${spec.entry}: unexpected package imports: ${unexpectedPkgs.join(', ')}`,
      )
    }
  })
})
