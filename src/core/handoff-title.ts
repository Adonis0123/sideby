// Task title helpers for Auto Handoff chains and unified title display (spec §3.17, §3.32, §3.33, ADR-0121).
// Pure module: zero imports, so leaf consumers can share the exact same structural rules without natural-language regexes.

/** Maximum display length of a task title carried across a Handoff chain or passed as a launch name. */
export const HANDOFF_TITLE_MAX = 80

/** Provenance of a Live Session's title at the family-reader boundary (ADR-0121). */
export type LiveTitleSource = 'user' | 'host' | 'fallback'

/** Strips ASCII control characters (`< 0x20` and `0x7f`) so terminal escape sequences cannot be ended early. */
export function stripControlChars(raw: string): string {
  return [...raw].filter((ch) => ch >= ' ' && ch !== '\x7f').join('')
}

/** Collapses control characters and whitespace into one line without clipping (for pre-clip safety checks). */
function normalizeTitleLine(raw: string | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined
  const one = stripControlChars(raw.replace(/[\r\n\t]+/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
  return one || undefined
}

/**
 * Strips control characters, collapses whitespace to one line, and clips to `max` Unicode code points.
 * Returns undefined when nothing readable remains.
 */
export function cleanHandoffTitle(raw: string | undefined, max = HANDOFF_TITLE_MAX): string | undefined {
  const one = normalizeTitleLine(raw)
  if (!one) return undefined
  const chars = [...one]
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : one
}

// WHY: match sideby's exact generated Auto Handoff firstPrompt sentence (`... by sideby because ... Read ... first`)
// so normal user prompts like "by sideby-side review" are never hidden from Session History previews (ADR-0121).
const BOILERPLATE_PROMPT =
  /^(?:Task:\s+[^\r\n]+\.\s+)?This task was handed over from \S+ by sideby because [^\r\n]+\. Read [^\r\n]+ first\b/

/** True when `text` is sideby's own Auto Handoff first prompt (spec §3.17, ADR-0121). */
export function isHandoffBoilerplatePrompt(text: string | undefined): boolean {
  if (typeof text !== 'string') return false
  return BOILERPLATE_PROMPT.test(text.trim())
}

/** Extracts the first column-0 top-level `# ` H1 heading within the opening 3 non-comment, non-blockquote Markdown blocks. */
export function extractBriefTitle(markdown: string | undefined): string | undefined {
  if (typeof markdown !== 'string' || !markdown.trim()) return undefined
  let blocks = 0
  let inBlock = false
  let inComment = false
  let fence: { ch: string; len: number } | undefined
  for (const rawLine of markdown.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (inComment) {
      if (trimmed.includes('-->')) inComment = false
      continue
    }
    if (fence) {
      const close = new RegExp(`^ {0,3}${fence.ch}{${fence.len},}[ \\t]*$`)
      if (close.test(rawLine)) fence = undefined
      continue
    }
    if (!trimmed) {
      inBlock = false
      continue
    }
    if (trimmed.startsWith('<!--')) {
      inBlock = false
      if (!trimmed.includes('-->')) inComment = true
      continue
    }
    const openFence = /^ {0,3}(`{3,}|~{3,})/.exec(rawLine)
    if (openFence) {
      inBlock = false
      fence = { ch: openFence[1]![0]!, len: openFence[1]!.length }
      continue
    }
    if (rawLine.startsWith('>')) {
      inBlock = false
      continue
    }
    // Indented lines (code blocks or list continuations) are skipped without consuming the block budget.
    if (/^[ \t]/.test(rawLine)) continue
    const heading = /^# (?!#)(.+)$/.exec(rawLine)
    if (heading) {
      if (blocks + 1 > 3) break
      return normalizeTitleLine(heading[1]!.replace(/\s+#+\s*$/, ''))
    }
    if (!inBlock) {
      blocks++
      inBlock = true
      if (blocks >= 3) break
    }
  }
  return undefined
}

// WHY: high-precision credential prefixes only (no generic words like "Bearer" or KEY=VALUE), checked before clipping
// and after any non-identifier punctuation boundary (`/`, `?`, `=`, quotes, whitespace) so real task titles pass while
// unmistakable token prefixes never enter chain records, OSC 0 or `ps` (ADR-0121).
const SECRET_PREFIX_RE =
  /(?:^|[^A-Za-z0-9_-])(?:sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9_]{8,}|AKIA[0-9A-Z]{12,}|AIza[0-9A-Za-z_-]{16,}|xox[bpas]-[0-9A-Za-z-]{8,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|-----BEGIN\b)/

/**
 * Checks the unclipped single-line form of `raw` for high-precision credential prefixes, then clips to 80 code points.
 * Returns `{ blocked: true }` when a credential prefix is found so callers reject it and warn explicitly.
 */
export function safeArgTitle(raw: string | undefined): { title?: string; blocked?: boolean } {
  const full = normalizeTitleLine(raw)
  if (!full) return {}
  if (SECRET_PREFIX_RE.test(full)) return { blocked: true }
  return { title: cleanHandoffTitle(full) }
}

export interface ResolveHandoffTitleInput {
  /** True only for the chain's opening hop (before any boilerplate handoff prompt ran). */
  isFirstHop: boolean
  userTitle?: string
  worktreeTitle?: string
  chainTitle?: string
  hostTitle?: string
  briefTitle?: string
}

/**
 * Resolves the canonical task title for the next hop in strict structural priority:
 * user rename > Orca CLI worktree > earlier chain title > first-hop Host auto-title > Brief H1 (ADR-0121).
 * Rejects any candidate containing a high-precision credential prefix before clipping and falls back to the next safe one.
 */
export function resolveNextHandoffTitle(input: ResolveHandoffTitleInput): {
  title?: string
  blocked?: boolean
} {
  const candidates = [
    input.userTitle,
    input.worktreeTitle,
    input.chainTitle,
    input.isFirstHop ? input.hostTitle : undefined,
    input.briefTitle,
  ]
  let blocked = false
  for (const c of candidates) {
    const checked = safeArgTitle(c)
    if (checked.blocked) {
      blocked = true
      continue
    }
    if (checked.title) return blocked ? { title: checked.title, blocked: true } : { title: checked.title }
  }
  return blocked ? { blocked: true } : {}
}

export interface DisplayTitleInput {
  title?: string
  titleFrom?: LiveTitleSource
  worktreeTitle?: string
  chainTitle?: string
}

/**
 * Single display-title rule shared by tab watching and live sessions (ADR-0105, ADR-0121):
 * explicit user rename > Orca CLI worktree > Handoff chain title > current title.
 */
export function pickDisplayTitle(input: DisplayTitleInput): string {
  if (input.titleFrom === 'user' && input.title) return input.title
  if (input.worktreeTitle) return input.worktreeTitle
  if (input.chainTitle) return input.chainTitle
  return input.title ?? ''
}
