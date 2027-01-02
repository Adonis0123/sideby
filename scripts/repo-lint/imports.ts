// WHY: a tokenizer, not a regex, so a type-only import, a comment or a string that looks like an import never counts.
import { posix } from 'node:path'
import { minus, type Rule, read } from './repo.ts'

const MAIN = 'src/cli/main.ts'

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

/** What a Host starts on every turn, before the Node check: leaf modules only. */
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
      'core/errors.ts',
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
    entry: 'skill-call/hook.ts',
    mustReach: 'core/leaf-util.ts',
    allowed: ['skill-call/hook.ts', 'skill-call/calls.ts', 'core/leaf-util.ts'],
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
      'core/errors.ts',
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

function fastPaths(): string[] {
  const main = read(MAIN)
  const start = main.indexOf('export async function main(')
  const end = main.indexOf('if (nodeTooOld())', start)
  if (start < 0 || end < start) throw new Error(`the fast-path section of ${MAIN} was not found`)
  const early = extractRuntimeImports(main.slice(start, end))
  const found = early.specifiers.map((s) => posix.join('cli', s))
  const known = FAST_PATH_ENTRIES.map((e) => e.entry)
  const out = [
    ...minus(found, known).map((f) => `${f} runs before the Node check but is not in FAST_PATH_ENTRIES`),
    ...minus(known, found).map((f) => `${f} is in FAST_PATH_ENTRIES but ${MAIN} no longer runs it early`),
  ]
  if (early.dynamicExpr) out.push(`${MAIN} has an import() without a literal name before the Node check`)
  for (const e of FAST_PATH_ENTRIES) {
    const seen = new Set<string>()
    const walk = (f: string): void => {
      if (seen.has(f)) return
      seen.add(f)
      const { specifiers, dynamicExpr } = extractRuntimeImports(read(`src/${f}`))
      if (dynamicExpr) out.push(`${e.entry}: ${f} has an import() without a literal name`)
      for (const s of specifiers) {
        if (s.startsWith('.')) walk(posix.join(posix.dirname(f), s))
        else if (!s.startsWith('node:') && !e.allowedPackages?.includes(s))
          out.push(`${e.entry}: ${f} imports the package ${s}`)
      }
    }
    walk(e.entry)
    if (!seen.has(e.mustReach)) out.push(`${e.entry}: the walk did not reach ${e.mustReach}`)
    for (const f of seen)
      if (FORBIDDEN(f)) out.push(`${e.entry}: reaches ${f}, which is never allowed`)
      else if (!e.allowed.includes(f)) out.push(`${e.entry}: reaches ${f}`)
  }
  return out
}

export const importRules: Rule[] = [
  {
    id: 'fast-path-imports',
    fix: 'A hook or status line entry runs on every turn, so it loads leaf modules only. Move what it needs into a leaf module, or add a leaf module to FAST_PATH_ENTRIES in scripts/repo-lint/imports.ts.',
    find: fastPaths,
  },
]
