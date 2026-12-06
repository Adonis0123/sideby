// WHY: surgical TOML section merger for multi-account MCP alignment (ADR-0007).
// Preserves comments, unrelated tables, unmanaged entries, extension fields, and local disables.

interface TomlSection {
  header: string[] | null
  isArray: boolean
  start: number
  end: number
}

interface ParsedEntry {
  name: string
  keys: Map<string, string>
  order: string[]
}

const ARRAY_HEADER_RE = /^\s*\[\[([^\]]+)\]\]\s*(?:#.*)?$/
const TABLE_HEADER_RE = /^\s*\[([^\]]+)\]\s*(?:#.*)?$/
// WHY: match any valid TOML key LHS including spaced or quoted dotted keys (e.g. `mcp_servers . tool`, `"mcp_servers".tool`).
const KEY_LINE_RE =
  /^(\s*)((?:(?:"(?:[^"\\]|\\.)*"|'[^']*'|[A-Za-z0-9_-]+)\s*\.\s*)*(?:"(?:[^"\\]|\\.)*"|'[^']*'|[A-Za-z0-9_-]+))\s*=\s*(.*)$/
const BARE_KEY_RE = /^[A-Za-z0-9_-]+$/

const SIMPLE_ESCAPES: Record<string, string> = {
  b: '\b',
  t: '\t',
  n: '\n',
  f: '\f',
  r: '\r',
  e: '\x1b',
  '"': '"',
  '\\': '\\',
}
const HEX_ESCAPES: Record<string, number> = { x: 2, u: 4, U: 8 }

/** A TOML basic string's body with its escapes decoded (TOML 1.0, plus 1.1's `\e` and `\xHH`); null if one is invalid. */
function decodeBasic(body: string): string | null {
  let out = ''
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!
    if (ch !== '\\') {
      out += ch
      continue
    }
    const e = body[++i] ?? ''
    const simple = SIMPLE_ESCAPES[e]
    if (simple !== undefined) {
      out += simple
      continue
    }
    const n = HEX_ESCAPES[e]
    const hex = n ? body.slice(i + 1, i + 1 + n) : ''
    if (!n || hex.length !== n || !/^[0-9A-Fa-f]+$/.test(hex)) return null
    const cp = Number.parseInt(hex, 16)
    if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return null
    out += String.fromCodePoint(cp)
    i += n
  }
  return out
}

/** One key or header segment without its quotes; null when a basic string holds an invalid escape. */
function decodeSegment(raw: string): string | null {
  const s = raw.trim()
  if (s.length >= 2 && s[0] === '"' && s.at(-1) === '"') return decodeBasic(s.slice(1, -1))
  if (s.length >= 2 && s[0] === "'" && s.at(-1) === "'") return s.slice(1, -1)
  return s
}

function decodeQuotedSegment(raw: string): string {
  return decodeSegment(raw) ?? raw.trim().slice(1, -1)
}

/** The dot-separated segments of a key or header, still quoted; a dot inside quotes does not split. */
function keySegments(raw: string): string[] {
  const parts: string[] = []
  let cur = ''
  let quote: string | null = null
  let escaped = false
  for (const ch of raw.trim()) {
    if (escaped) {
      cur += ch
      escaped = false
      continue
    }
    if (quote) {
      cur += ch
      if (ch === '\\' && quote === '"') {
        escaped = true
        continue
      }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
    } else if (ch === '.') {
      parts.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  parts.push(cur)
  return parts
}

function parseHeaderParts(raw: string): string[] {
  return keySegments(raw)
    .map(decodeQuotedSegment)
    .filter((seg) => seg.length > 0)
}

/** ADR-0109: like `parseHeaderParts`, but null when a segment is empty or cannot be decoded, so the caller fails closed. */
function strictKeyParts(raw: string): string[] | null {
  const out: string[] = []
  for (const seg of keySegments(raw)) {
    const v = seg.trim() ? decodeSegment(seg) : null
    if (v === null) return null
    out.push(v)
  }
  return out
}

function unquoteKey(raw: string): string {
  return decodeQuotedSegment(raw)
}

function formatSegment(seg: string): string {
  return BARE_KEY_RE.test(seg) ? seg : JSON.stringify(seg)
}

function scanMultilineState(line: string, state: '"""' | "'''" | null): '"""' | "'''" | null {
  let ml = state
  let single: '"' | "'" | null = null
  let i = 0
  while (i < line.length) {
    if (ml !== null) {
      if (ml === '"""') {
        if (line[i] === '\\') {
          i += 2
          continue
        }
        if (line.startsWith('"""', i)) {
          ml = null
          i += 3
          continue
        }
      } else if (line.startsWith("'''", i)) {
        ml = null
        i += 3
        continue
      }
      i++
      continue
    }
    if (single !== null) {
      if (single === '"' && line[i] === '\\') {
        i += 2
        continue
      }
      if (line[i] === single) single = null
      i++
      continue
    }
    const ch = line[i]
    if (ch === '#') break
    if (line.startsWith('"""', i)) {
      ml = '"""'
      i += 3
      continue
    }
    if (line.startsWith("'''", i)) {
      ml = "'''"
      i += 3
      continue
    }
    if (ch === '"' || ch === "'") single = ch
    i++
  }
  return ml
}

function splitSections(lines: string[]): TomlSection[] {
  const headers: { idx: number; parts: string[]; isArray: boolean }[] = []
  let ml: '"""' | "'''" | null = null
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]!
    if (ml === null) {
      const mArr = ARRAY_HEADER_RE.exec(ln)
      if (mArr) {
        headers.push({ idx: i, parts: parseHeaderParts(mArr[1]!), isArray: true })
        continue
      }
      const mTbl = TABLE_HEADER_RE.exec(ln)
      if (mTbl) {
        headers.push({ idx: i, parts: parseHeaderParts(mTbl[1]!), isArray: false })
        continue
      }
    }
    ml = scanMultilineState(ln, ml)
  }
  if (!headers.length) return [{ header: null, isArray: false, start: 0, end: lines.length }]
  const out: TomlSection[] = []
  if (headers[0]!.idx > 0) out.push({ header: null, isArray: false, start: 0, end: headers[0]!.idx })
  for (let i = 0; i < headers.length; i++) {
    const h = headers[i]!
    const end = i + 1 < headers.length ? headers[i + 1]!.idx : lines.length
    out.push({ header: h.parts, isArray: h.isArray, start: h.idx, end })
  }
  return out
}

function keySpanEnd(lines: string[], start: number, sectionEnd: number): number {
  return keySpan(lines, start, sectionEnd).end
}

function keySpan(lines: string[], start: number, sectionEnd: number): { end: number; closed: boolean } {
  let depth = 0
  let ml: '"""' | "'''" | null = null
  let i = start
  while (i < sectionEnd) {
    const ln = lines[i]!
    let single: '"' | "'" | null = null
    let idx = 0
    while (idx < ln.length) {
      if (ml !== null) {
        if (ml === '"""') {
          if (ln[idx] === '\\') {
            idx += 2
            continue
          }
          if (ln.startsWith('"""', idx)) {
            ml = null
            idx += 3
            continue
          }
        } else if (ln.startsWith("'''", idx)) {
          ml = null
          idx += 3
          continue
        }
        idx++
        continue
      }
      if (single !== null) {
        if (single === '"' && ln[idx] === '\\') {
          idx += 2
          continue
        }
        if (ln[idx] === single) single = null
        idx++
        continue
      }
      const ch = ln[idx]
      if (ch === '#') break
      if (ln.startsWith('"""', idx)) {
        ml = '"""'
        idx += 3
        continue
      }
      if (ln.startsWith("'''", idx)) {
        ml = "'''"
        idx += 3
        continue
      }
      if (ch === '"' || ch === "'") single = ch
      else if (ch === '[' || ch === '{') depth++
      else if (ch === ']' || ch === '}') depth = Math.max(0, depth - 1)
      idx++
    }
    i++
    if (depth === 0 && ml === null) return { end: i, closed: true }
  }
  return { end: i, closed: false }
}

function detectUnsafeConstructs(
  lines: string[],
  tableName: string,
  syncFalseFlags: readonly string[],
): string | null {
  const watchedPrefixes = new Set<string>([tableName])
  for (const dotted of syncFalseFlags) {
    const first = dotted.split('.')[0]
    if (first) watchedPrefixes.add(first)
  }
  for (const sec of splitSections(lines)) {
    let i = sec.header === null ? sec.start : sec.start + 1
    while (i < sec.end) {
      const m = KEY_LINE_RE.exec(lines[i]!)
      if (!m) {
        i++
        continue
      }
      const end = keySpanEnd(lines, i, sec.end)
      const rawKey = m[2]!
      const keyParts = parseHeaderParts(rawKey)
      const fullPath = [...(sec.header ?? []), ...keyParts]
      const rhs = lines
        .slice(i, end)
        .join('\n')
        .slice(lines.slice(i, end).join('\n').indexOf('=') + 1)
        .trim()
      if (fullPath.length >= 1 && watchedPrefixes.has(fullPath[0]!)) {
        if (rhs.startsWith('{') && fullPath.length <= 2) {
          return `${fullPath.join('.')} uses an inline table; cannot safely merge without rewriting TOML`
        }
        if (keyParts.length > 1) {
          return `${fullPath.join('.')} uses a dotted key; cannot safely merge without risking duplicate table headers`
        }
      }
      i = end
    }
  }
  return null
}

function extractEntries(lines: string[], tableName: string): Map<string, ParsedEntry> {
  const result = new Map<string, ParsedEntry>()
  for (const sec of splitSections(lines)) {
    if (sec.isArray || !sec.header || sec.header.length !== 2 || sec.header[0] !== tableName) continue
    const name = sec.header[1]!
    const keys = new Map<string, string>()
    const order: string[] = []
    let i = sec.start + 1
    while (i < sec.end) {
      const m = KEY_LINE_RE.exec(lines[i]!)
      if (m) {
        const end = keySpanEnd(lines, i, sec.end)
        const k = unquoteKey(m[2]!)
        const rawBlock = lines.slice(i, end).join('\n')
        const valText = rawBlock.slice(rawBlock.indexOf('=') + 1).trim()
        keys.set(k, valText)
        if (!order.includes(k)) order.push(k)
        i = end
        continue
      }
      i++
    }
    result.set(name, { name, keys, order })
  }
  return result
}

function hasNonEmptyTableVal(raw: string | undefined): boolean {
  if (!raw) return false
  const norm = normalizeVal(raw)
  return norm.length > 0 && norm !== '{}' && norm !== '{ }'
}

function hasNestedSubtable(lines: string[], tableName: string, entryName: string, re: RegExp): boolean {
  for (const sec of splitSections(lines)) {
    if (sec.isArray || !sec.header || sec.header.length < 3) continue
    if (sec.header[0] === tableName && sec.header[1] === entryName && re.test(sec.header[2]!)) {
      return true
    }
  }
  return false
}

function entryHasAuth(lines: string[], tableName: string, entry: ParsedEntry): boolean {
  if (entry.keys.has('bearer_token_env_var')) return true
  if (entry.keys.has('http_headers_helper')) return true
  if (hasNonEmptyTableVal(entry.keys.get('env_http_headers'))) return true
  // WHY: treat any custom HTTP header (including Cookie or vendor headers) as potential credentials on endpoint change.
  if (hasNonEmptyTableVal(entry.keys.get('http_headers'))) return true
  if (hasNonEmptyTableVal(entry.keys.get('headers'))) return true
  return hasNestedSubtable(lines, tableName, entry.name, /headers/i)
}

function stripTomlComment(line: string): string {
  let quote: '"' | "'" | null = null
  let escaped = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (escaped) {
      escaped = false
      continue
    }
    if (quote) {
      if (quote === '"' && ch === '\\') {
        escaped = true
        continue
      }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '#') return line.slice(0, i)
  }
  return line
}

function normalizeVal(raw: string): string {
  return raw
    .split('\n')
    .map((ln) => stripTomlComment(ln).trim())
    .join(' ')
    .trim()
}

function isFalseLiteral(raw: string | undefined): boolean {
  return raw !== undefined && normalizeVal(raw) === 'false'
}

function readSectionKey(lines: string[], headerPath: string[], key: string): string | undefined {
  const isTop = headerPath.length === 0
  for (const sec of splitSections(lines)) {
    if (sec.isArray) continue
    if (isTop) {
      if (sec.header !== null) continue
    } else {
      if (!sec.header || sec.header.length !== headerPath.length) continue
      if (!sec.header.every((p, idx) => p === headerPath[idx])) continue
    }
    let i = isTop ? sec.start : sec.start + 1
    while (i < sec.end) {
      const m = KEY_LINE_RE.exec(lines[i]!)
      if (m) {
        const end = keySpanEnd(lines, i, sec.end)
        if (unquoteKey(m[2]!) === key) {
          const rawBlock = lines.slice(i, end).join('\n')
          return rawBlock.slice(rawBlock.indexOf('=') + 1).trim()
        }
        i = end
        continue
      }
      i++
    }
  }
  return undefined
}

function patchSection(
  lines: string[],
  headerPath: string[],
  updates: Map<string, string>,
  removals?: ReadonlySet<string>,
): string[] {
  const sections = splitSections(lines)
  const match = sections.find(
    (s) =>
      !s.isArray &&
      s.header &&
      s.header.length === headerPath.length &&
      s.header.every((p, idx) => p === headerPath[idx]),
  )
  if (!match) {
    const out = [...lines]
    if (out.length && out.at(-1)!.trim() !== '') out.push('')
    out.push(`[${headerPath.map(formatSegment).join('.')}]`)
    for (const [k, v] of updates) out.push(`${formatSegment(k)} = ${v}`)
    return out
  }
  const body = lines.slice(match.start + 1, match.end)
  const nextBody: string[] = []
  const seen = new Set<string>()
  let i = 0
  while (i < body.length) {
    const m = KEY_LINE_RE.exec(body[i]!)
    if (m) {
      const end = keySpanEnd(body, i, body.length)
      const k = unquoteKey(m[2]!)
      if (removals?.has(k)) {
        i = end
        continue
      }
      if (updates.has(k)) {
        nextBody.push(`${m[1]}${formatSegment(k)} = ${updates.get(k)!}`)
        seen.add(k)
      } else {
        nextBody.push(...body.slice(i, end))
      }
      i = end
      continue
    }
    nextBody.push(body[i]!)
    i++
  }
  let trailing = 0
  while (trailing < nextBody.length && nextBody[nextBody.length - 1 - trailing]!.trim() === '') trailing++
  const insertAt = nextBody.length - trailing
  const additions: string[] = []
  for (const [k, v] of updates) {
    if (!seen.has(k)) additions.push(`${formatSegment(k)} = ${v}`)
  }
  return [
    ...lines.slice(0, match.start + 1),
    ...nextBody.slice(0, insertAt),
    ...additions,
    ...nextBody.slice(insertAt),
    ...lines.slice(match.end),
  ]
}

function hasDuplicateTableHeaders(lines: string[]): boolean {
  const seen = new Set<string>()
  for (const sec of splitSections(lines)) {
    if (sec.isArray || !sec.header) continue
    const key = sec.header.join('\0')
    if (seen.has(key)) return true
    seen.add(key)
  }
  return false
}

const STRUCTURAL_KEYS = new Set([
  'url',
  'command',
  'args',
  'type',
  'bearer_token_env_var',
  'env_vars',
  'env_http_headers',
  'enabled_tools',
  'disabled_tools',
])

export interface TomlMergeResult {
  changed: boolean
  nextText: string
  added: string[]
  updated: string[]
  preserved: string[]
  authConflicts: string[]
  unsafeReason?: string
}

export function mergeTomlMcpTable(
  mainText: string,
  accountText: string,
  tableName: string,
  options: { force?: boolean; syncFalseFlags?: readonly string[] } = {},
): TomlMergeResult {
  const mainLines = mainText.replace(/\r\n/g, '\n').split('\n')
  if (mainLines.length && mainLines.at(-1) === '') mainLines.pop()
  let accLines = accountText.replace(/\r\n/g, '\n').split('\n')
  if (accLines.length && accLines.at(-1) === '') accLines.pop()

  const flags = options.syncFalseFlags ?? []
  const unsafe =
    detectUnsafeConstructs(accLines, tableName, flags) ?? detectUnsafeConstructs(mainLines, tableName, flags)
  if (unsafe) {
    return {
      changed: false,
      nextText: accountText,
      added: [],
      updated: [],
      preserved: [],
      authConflicts: [],
      unsafeReason: unsafe,
    }
  }

  const mainEntries = extractEntries(mainLines, tableName)
  const accEntries = extractEntries(accLines, tableName)
  const added: string[] = []
  const updated: string[] = []
  const preserved: string[] = []
  const authConflicts: string[] = []

  for (const accName of accEntries.keys()) {
    if (!mainEntries.has(accName)) preserved.push(accName)
  }

  for (const [name, mainEntry] of mainEntries) {
    const mainDisabled = isFalseLiteral(mainEntry.keys.get('enabled'))
    const accEntry = accEntries.get(name)
    if (!accEntry) {
      if (mainDisabled) continue
      const mainHasLiteralSecrets =
        hasNonEmptyTableVal(mainEntry.keys.get('http_headers')) ||
        hasNonEmptyTableVal(mainEntry.keys.get('headers')) ||
        hasNonEmptyTableVal(mainEntry.keys.get('env')) ||
        mainEntry.keys.has('http_headers_helper') ||
        hasNestedSubtable(mainLines, tableName, name, /^(?:http_headers|headers|env)$/i)
      if (mainHasLiteralSecrets) {
        authConflicts.push(name)
        continue
      }
      const insert = new Map<string, string>()
      for (const k of mainEntry.order) {
        if (STRUCTURAL_KEYS.has(k) || k === 'enabled') insert.set(k, mainEntry.keys.get(k)!)
      }
      if (!insert.size) continue
      accLines = patchSection(accLines, [tableName, name], insert)
      added.push(name)
      continue
    }

    // WHY: propagate explicit main-account disables (e.g. retiring a native OAuth server after facade cutover)
    // to matching subaccount entries while still preserving subaccounts' own local disables.
    if (mainDisabled) {
      if (!isFalseLiteral(accEntry.keys.get('enabled'))) {
        accLines = patchSection(accLines, [tableName, name], new Map([['enabled', 'false']]))
        updated.push(name)
      }
      continue
    }

    if (isFalseLiteral(accEntry.keys.get('enabled')) && !options.force) continue

    const mainUrl = mainEntry.keys.get('url')
    const accUrl = accEntry.keys.get('url')
    const mainCmd = mainEntry.keys.get('command')
    const accCmd = accEntry.keys.get('command')
    const endpointChanged =
      (mainUrl !== undefined && accUrl !== undefined && normalizeVal(mainUrl) !== normalizeVal(accUrl)) ||
      (mainUrl !== undefined && accUrl === undefined && accCmd !== undefined) ||
      (mainCmd !== undefined && accCmd === undefined && accUrl !== undefined)
    if (endpointChanged && entryHasAuth(accLines, tableName, accEntry)) {
      authConflicts.push(name)
      continue
    }

    const removals = new Set<string>()
    const mainIsHttp = mainUrl !== undefined && mainCmd === undefined
    const mainIsStdio = mainCmd !== undefined && mainUrl === undefined
    if (mainIsHttp) {
      for (const k of ['command', 'args', 'env_vars']) {
        if (accEntry.keys.has(k) && !mainEntry.keys.has(k)) removals.add(k)
      }
      if (accEntry.keys.has('type') && !mainEntry.keys.has('type') && accCmd !== undefined)
        removals.add('type')
    } else if (mainIsStdio) {
      for (const k of ['url', 'bearer_token_env_var', 'http_headers', 'env_http_headers', 'headers']) {
        if (accEntry.keys.has(k) && !mainEntry.keys.has(k)) removals.add(k)
      }
      if (accEntry.keys.has('type') && !mainEntry.keys.has('type') && accUrl !== undefined)
        removals.add('type')
    }

    const diff = new Map<string, string>()
    for (const k of mainEntry.order) {
      if (!STRUCTURAL_KEYS.has(k)) continue
      const mv = mainEntry.keys.get(k)!
      const av = accEntry.keys.get(k)
      if (av === undefined || normalizeVal(av) !== normalizeVal(mv)) {
        diff.set(k, mv)
      }
    }
    if (diff.size > 0 || removals.size > 0) {
      accLines = patchSection(accLines, [tableName, name], diff, removals)
      updated.push(name)
    }
  }

  for (const dotted of flags) {
    const parts = dotted.split('.')
    if (parts.length < 2) continue
    const key = parts.at(-1)!
    const header = parts.slice(0, -1)
    if (
      isFalseLiteral(readSectionKey(mainLines, header, key)) &&
      !isFalseLiteral(readSectionKey(accLines, header, key))
    ) {
      accLines = patchSection(accLines, header, new Map([[key, 'false']]))
      updated.push(dotted)
    }
  }

  const changed = added.length > 0 || updated.length > 0
  if (changed && hasDuplicateTableHeaders(accLines)) {
    return {
      changed: false,
      nextText: accountText,
      added: [],
      updated: [],
      preserved,
      authConflicts,
      unsafeReason: 'candidate TOML would introduce duplicate table headers',
    }
  }
  const nextText = changed ? (accLines.length ? `${accLines.join('\n')}\n` : '') : accountText
  return { changed, nextText, added, updated, preserved, authConflicts }
}

export function setTomlTopLevelKey(
  tomlText: string,
  key: string,
  valueLiteral: string,
): { changed: boolean; nextText: string } {
  const lines = tomlText.replace(/\r\n/g, '\n').split('\n')
  if (lines.length && lines.at(-1) === '') lines.pop()
  const existing = readSectionKey(lines, [], key)
  if (existing !== undefined && normalizeVal(existing) === normalizeVal(valueLiteral)) {
    return { changed: false, nextText: tomlText }
  }
  const sections = splitSections(lines)
  const top = sections.find((s) => s.header === null)
  if (top) {
    const body = lines.slice(top.start, top.end)
    const nextBody: string[] = []
    let replaced = false
    let i = 0
    while (i < body.length) {
      const m = KEY_LINE_RE.exec(body[i]!)
      if (m) {
        const end = keySpanEnd(body, i, body.length)
        if (unquoteKey(m[2]!) === key) {
          nextBody.push(`${m[1]}${formatSegment(key)} = ${valueLiteral}`)
          replaced = true
          i = end
          continue
        }
        nextBody.push(...body.slice(i, end))
        i = end
        continue
      }
      nextBody.push(body[i]!)
      i++
    }
    if (!replaced) {
      let trailing = 0
      while (trailing < nextBody.length && nextBody[nextBody.length - 1 - trailing]!.trim() === '') trailing++
      const insertAt = nextBody.length - trailing
      nextBody.splice(insertAt, 0, `${formatSegment(key)} = ${valueLiteral}`)
    }
    const merged = [...nextBody, ...lines.slice(top.end)]
    return { changed: true, nextText: `${merged.join('\n')}\n` }
  }
  const merged = [`${formatSegment(key)} = ${valueLiteral}`, '', ...lines]
  return { changed: true, nextText: `${merged.join('\n')}\n` }
}

function extractInlineServerTables(fullPath: string[], rhs: string): string[] {
  if (!rhs.startsWith('{')) return []
  if (fullPath.length >= 2) return [rhs]
  // WHY: for `mcp_servers = { a = { ... }, b = { ... } }`, isolate each server's own `{ ... }` block
  // so `enabled = false` on a sibling server never masks an enabled remote HTTP server.
  const inner = rhs.slice(1, rhs.lastIndexOf('}'))
  const tables: string[] = []
  let depth = 0
  let quote: '"' | "'" | null = null
  let escaped = false
  let start = -1
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!
    if (escaped) {
      escaped = false
      continue
    }
    if (quote) {
      if (quote === '"' && ch === '\\') {
        escaped = true
        continue
      }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '{') {
      if (depth === 0) start = i
      depth++
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1)
      if (depth === 0 && start >= 0) {
        tables.push(inner.slice(start, i + 1))
        start = -1
      }
    }
  }
  return tables
}

export function hasCodexSharedKeychainMcpRisk(tomlText: string): boolean {
  const lines = tomlText.replace(/\r\n/g, '\n').split('\n')
  const store = readSectionKey(lines, [], 'mcp_oauth_credentials_store')
  if (store && normalizeVal(store).replace(/^["']|["']$/g, '') === 'file') return false
  const entries = extractEntries(lines, 'mcp_servers')
  for (const entry of entries.values()) {
    if (isFalseLiteral(entry.keys.get('enabled'))) continue
    const url = entry.keys.get('url')
    if (url && /^["']https?:\/\//i.test(url.trim())) return true
  }
  // WHY: also detect remote MCP endpoints defined via inline tables or dotted keys under mcp_servers.
  for (const sec of splitSections(lines)) {
    let i = sec.header === null ? sec.start : sec.start + 1
    while (i < sec.end) {
      const m = KEY_LINE_RE.exec(lines[i]!)
      if (!m) {
        i++
        continue
      }
      const end = keySpanEnd(lines, i, sec.end)
      const fullPath = [...(sec.header ?? []), ...parseHeaderParts(m[2]!)]
      const rhs = lines
        .slice(i, end)
        .join('\n')
        .slice(lines.slice(i, end).join('\n').indexOf('=') + 1)
        .trim()
      if (fullPath[0] === 'mcp_servers') {
        if (fullPath.at(-1) === 'url' && /^["']https?:\/\//i.test(rhs)) return true
        for (const tbl of extractInlineServerTables(fullPath, rhs)) {
          if (
            /(?:^|[{,\s])["']?url["']?\s*=\s*["']https?:\/\//i.test(tbl) &&
            !/(?:^|[{,\s])["']?enabled["']?\s*=\s*false(?:\s*[,}]|$)/i.test(tbl)
          ) {
            return true
          }
        }
      }
      i = end
    }
  }
  return false
}

const startsWithPath = (a: readonly string[], b: readonly string[]) =>
  a.length >= b.length && b.every((part, i) => a[i] === part)

type TomlEvent =
  | { kind: 'header'; parts: string[]; isArray: boolean }
  | { kind: 'key'; full: string[]; line: number; end: number; value: string }
  | { kind: 'unsafe'; reason: string }

/** ADR-0109: headers and keys of a TOML file in order, ending at the first line this scanner cannot classify. */
function* scanToml(lines: readonly string[]): Generator<TomlEvent> {
  let header: string[] = []
  let i = 0
  while (i < lines.length) {
    const ln = lines[i]!
    const trimmed = ln.trim()
    if (trimmed === '' || trimmed.startsWith('#')) {
      i++
      continue
    }
    const arrayHead = ARRAY_HEADER_RE.exec(ln)
    const head = arrayHead ?? TABLE_HEADER_RE.exec(ln)
    if (head) {
      const parts = strictKeyParts(head[1]!)
      if (!parts)
        return yield { kind: 'unsafe', reason: `line ${i + 1} is a table header sideby cannot read` }
      yield { kind: 'header', parts, isArray: arrayHead !== null }
      header = parts
      i++
      continue
    }
    const m = KEY_LINE_RE.exec(ln)
    if (!m)
      return yield { kind: 'unsafe', reason: `line ${i + 1} is not a key or a table header sideby can read` }
    const span = keySpan(lines as string[], i, lines.length)
    if (!span.closed) return yield { kind: 'unsafe', reason: `the value on line ${i + 1} never ends` }
    const key = strictKeyParts(m[2]!)
    if (!key) return yield { kind: 'unsafe', reason: `line ${i + 1} has a key sideby cannot read` }
    yield { kind: 'key', full: [...header, ...key], line: i, end: span.end, value: m[3]! }
    i = span.end
  }
}

/**
 * ADR-0109: whether a TOML file already uses the table at `path` before sideby appends `[path]` to its end: `defined`
 * when a table, subtable, key or inline value sits at or under it; `unsafe` with the reason when appending could break
 * the file (a parent set inline or as an array of tables, a line this scanner cannot read, a value that never closes).
 * A scanner, not a parser: whatever it cannot classify is `unsafe`.
 */
export function tomlTableUse(
  text: string,
  path: readonly string[],
): { use: 'absent' | 'defined' } | { use: 'unsafe'; reason: string } {
  const lines = text.split(/\r?\n/)
  for (const e of scanToml(lines)) {
    if (e.kind === 'unsafe') return { use: 'unsafe', reason: e.reason }
    if (e.kind === 'header') {
      if (startsWithPath(e.parts, path)) return { use: 'defined' }
      if (e.isArray && startsWithPath(path, e.parts))
        return { use: 'unsafe', reason: `${e.parts.join('.')} is an array of tables` }
      continue
    }
    if (startsWithPath(e.full, path)) return { use: 'defined' }
    if (startsWithPath(path, e.full)) {
      const value = lines.slice(e.line, e.end).join('\n')
      return new RegExp(`\\b${path[e.full.length]}\\b`).test(value)
        ? { use: 'defined' }
        : {
            use: 'unsafe',
            reason: `${e.full.join('.')} is set inline, so a [${path.join('.')}] table cannot be added`,
          }
    }
  }
  return { use: 'absent' }
}

/**
 * ADR-0110: where the key at `path` is written: `line` with its 0-based line index (its value on that line, as
 * written), `inline` when a parent of it is a value (an inline table), `none`, or `unsafe` as in `tomlTableUse`.
 */
export function tomlKeyAt(
  text: string,
  path: readonly string[],
):
  | { at: 'line'; line: number; end: number; value: string }
  | { at: 'inline' | 'none' }
  | { at: 'unsafe'; reason: string } {
  for (const e of scanToml(text.split(/\r?\n/))) {
    if (e.kind === 'unsafe') return { at: 'unsafe', reason: e.reason }
    if (e.kind !== 'key') continue
    if (e.full.length === path.length && startsWithPath(e.full, path))
      return { at: 'line', line: e.line, end: e.end, value: e.value }
    if (e.full.length < path.length && startsWithPath(path, e.full)) return { at: 'inline' }
  }
  return { at: 'none' }
}

/** ADR-0110: a key line's indent and key as written, or null when the line is not `key = value`. */
export function tomlKeyLine(line: string): { indent: string; key: string } | null {
  const m = KEY_LINE_RE.exec(line)
  return m ? { indent: m[1]!, key: m[2]! } : null
}

/**
 * ADR-0110: the text of a one-line basic or literal string value (what follows `=`), with only blanks or a comment
 * after it; null for anything else, a multi-line string included.
 */
export function tomlLineString(value: string): string | null {
  const v = value.trimStart()
  let body: string | null = null
  let rest = ''
  if (v.startsWith('"') && !v.startsWith('"""')) {
    let i = 1
    while (i < v.length && v[i] !== '"') i += v[i] === '\\' ? 2 : 1
    if (i >= v.length) return null
    body = decodeBasic(v.slice(1, i))
    rest = v.slice(i + 1)
  } else if (v.startsWith("'") && !v.startsWith("'''")) {
    const end = v.indexOf("'", 1)
    if (end < 0) return null
    body = v.slice(1, end)
    rest = v.slice(end + 1)
  }
  return body !== null && /^\s*(?:#.*)?$/.test(rest) ? body : null
}
