/**
 * WHY: Where the finished part of a streamed Markdown text ends: after its last blank line outside a code fence. Every
 * block mdBlocks() makes ends at such a line, so only the text after it can still change its meaning.
 */
export function sideCut(text: string, from: number): number {
  let cut = from
  let fence = ''
  let at = from
  for (;;) {
    const end = text.indexOf('\n', at)
    if (end < 0) return cut
    const line = text.slice(at, end)
    if (fence) {
      if (line.trim().startsWith(fence)) fence = ''
    } else {
      const open = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
      if (open) fence = open[1]!
      else if (!line.trim()) cut = end + 1
    }
    at = end + 1
  }
}

export function sideTabs(
  chats: readonly { id: string; status?: string }[],
  kept: readonly string[] | undefined,
): string[] {
  const ids = new Set(chats.map((c) => c.id))
  const open = kept ? kept.filter((id) => ids.has(id)) : chats.slice(0, 1).map((c) => c.id)
  for (const c of chats) if (c.status === 'answering' && !open.includes(c.id)) open.push(c.id)
  return open
}

export function sideMark(
  side: { answering?: number; asking?: true; ended?: readonly { chat: string; turn: string }[] } | undefined,
  seen: Readonly<Record<string, string>>,
): 'asking' | 'busy' | 'new' | '' {
  // ADR-0163: an answer that waits for the user goes on only with them, so it comes before one that is being written.
  if (side?.asking) return 'asking'
  if (side?.answering) return 'busy'
  return side?.ended?.some((e) => seen[e.chat] !== e.turn) ? 'new' : ''
}

export function sideMerge(
  now: readonly { id: string; rev: number }[],
  then: Readonly<Record<string, number>>,
  got: readonly string[],
  closed: readonly string[],
): { take: string[]; add: string[]; drop: string[] } {
  const same = now.filter((x) => then[x.id] === x.rev).map((x) => x.id)
  return {
    take: same.filter((id) => got.includes(id)),
    add: got.filter((id) => !closed.includes(id) && !now.some((x) => x.id === id)),
    drop: same.filter((id) => !got.includes(id)),
  }
}

interface Service {
  ref: string
  family: string
  api?: boolean
  known?: boolean
}
interface Answers extends Service {
  canAnswer: boolean
}

export function sideCompany(x: Service): string {
  return x.known === false ? `? ${x.ref}` : x.api ? `api ${x.ref}` : x.family
}

export function sideAnswerer<A extends Answers, P extends { account: string }>(
  data: { accounts: readonly A[]; source: Service; next?: string },
  picks: ReadonlyMap<string, P>,
): { a: A; pick?: P } | null {
  const pick = picks.get(sideCompany(data.source))
  const chosen = data.accounts.find((x) => x.canAnswer && x.ref === pick?.account)
  if (chosen) return { a: chosen, pick }
  const a = data.accounts.find((x) => x.canAnswer && x.ref === data.next)
  return a ? { a } : null
}

export function sideRead(
  data: { whole?: { can: boolean }; read?: string },
  chosen: string,
  picked: boolean,
): 'whole' | 'part' {
  const want = chosen || (picked ? 'part' : data.read)
  return want === 'whole' && data.whole?.can ? 'whole' : 'part'
}

interface Shown {
  read?: string
  a: { ref: string; tools?: boolean }
  service: string
  source: string
  model: string
  effort: string
}

export function sideSame(shown: Shown | null, now: Shown): boolean {
  if (!shown) return now.service === now.source
  const all = (x: Shown) =>
    [x.a.ref, x.service, x.source, x.model, x.effort, x.read, x.a.tools === true].join('\n')
  return all(shown) === all(now)
}

export function sideJoin<
  T extends { id: string },
  X extends { id: string | null; turns: T[]; cursor: string },
>(
  tabs: readonly X[],
  tab: X,
  chat: string,
  turn: T,
): { twin: X | undefined; tabs: X[]; turns: T[]; cursor: string } {
  const twin = tabs.find((x) => x !== tab && x.id === chat)
  const from = twin ?? tab
  const had = from.turns.some((x) => x.id === turn.id)
  return {
    twin,
    tabs: tabs.includes(tab) ? tabs.filter((x) => x !== twin) : [...tabs],
    turns: had ? from.turns : [...from.turns, turn],
    cursor: had ? from.cursor : '',
  }
}

export function sideEffort(has: readonly string[], now: string): string {
  if (has.includes(now)) return now
  return has.includes('low') ? 'low' : (has[0] ?? '')
}

export function sideNumbers(titles: readonly string[]): number[] {
  return titles.map((x, i) =>
    titles.filter((y) => y === x).length > 1 ? titles.slice(0, i + 1).filter((y) => y === x).length : 0,
  )
}

export function sideQuote(text: string): { text: string; cut: boolean } {
  const all = text
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (all.length <= 1_000) return { text: all, cut: false }
  return { text: `${all.slice(0, 999).replace(/[\ud800-\udbff]$/, '')}…`, cut: true }
}

interface Asked {
  id: string
  question: string
  answer: string
}

export function keptText(turns: readonly Asked[], ids: readonly string[]): string {
  const picked = turns.filter((x) => ids.includes(x.id) && x.answer.trim())
  if (picked.length < 2) return picked.map((x) => x.answer.trim()).join('')
  return picked.map((x) => `**${x.question.replace(/\s+/g, ' ').trim()}**\n\n${x.answer.trim()}`).join('\n\n')
}

export function keptEdited(text: string, turns: readonly Asked[], ids: readonly string[]): boolean {
  return text.trim() !== keptText(turns, ids)
}

export function keptNext(
  text: string,
  turns: readonly Asked[],
  was: readonly string[],
  now: readonly string[],
  put: readonly string[] = was,
  theirs = keptEdited(text, turns, was),
): string {
  if (!theirs) return keptText(turns, now)
  let out = text
  for (const x of turns) {
    const answer = x.answer.trim()
    if (!answer || was.includes(x.id) || !now.includes(x.id)) continue
    if (put.includes(x.id) && out.includes(answer)) continue
    const gap = !out.trim() ? '' : /\n[^\S\n]*\n[^\S\n]*$/.test(out) ? out : `${out.replace(/\n$/, '')}\n\n`
    out = `${gap}**${x.question.replace(/\s+/g, ' ').trim()}**\n\n${answer}`
  }
  return out
}

export function keptPick(
  draft: { text: string; turns: readonly string[]; put?: readonly string[]; edited?: boolean },
  turns: readonly Asked[],
  now: readonly string[],
): { text: string; turns: string[]; put: string[]; edited?: true } {
  const put = draft.put ?? draft.turns
  const theirs = Boolean(draft.edited) || keptEdited(draft.text, turns, draft.turns)
  return {
    text: keptNext(draft.text, turns, draft.turns, now, put, theirs),
    turns: [...now],
    put: theirs ? [...new Set([...put, ...now])] : [...now],
    ...(theirs ? { edited: true } : {}),
  }
}

interface Kept {
  kept?: { id: string; text?: string } | null
  keptRev?: number
}

export function keptNewer<K extends Kept>(
  was: K | undefined,
  now: K,
): { kept: K['kept'] | null; keptRev: number } {
  const [had, got] = [was?.keptRev ?? -1, now.keptRev ?? 0]
  const held = was?.kept
  if (got < had || (got === had && (held?.text !== undefined || !now.kept)))
    return { kept: held ?? null, keptRev: had }
  const text = now.kept?.text ?? (held && held.id === now.kept?.id ? held.text : undefined)
  return { kept: now.kept ? { ...now.kept, text } : null, keptRev: got }
}

export function sideFailed<T extends { id: string; error?: { code: string } }>(
  turns: readonly T[] | undefined,
  chose: string | undefined,
): T | null {
  const last = turns?.at(-1)
  return last?.error?.code === 'whole-failed' && last.id !== chose ? last : null
}

interface Draft<Q> {
  text: string
  quotes: Q[]
}

export function sideBackIn<Q extends { text: string }>(box: Draft<Q>, back: Draft<Q> | null): Draft<Q> {
  if (!back || box.text.trim()) return { text: box.text, quotes: box.quotes }
  const since = box.quotes.filter((x) => !back.quotes.some((y) => y.text === x.text))
  return { text: back.text, quotes: [...back.quotes, ...since].slice(0, 4) }
}

interface Row extends Answers {
  model?: string
  effort?: string
}
interface Pick {
  account: string
  model?: string
  effort?: string
}
interface Who<A> {
  accounts: readonly A[]
  source: Service
  follow?: Pick
  pin?: Pick
  whole?: { can: boolean; account: string; model?: string; effort?: string }
  read?: string
}

export function sideNext<A extends Row>(
  data: Who<A> | null | undefined,
  mine: { pin?: Pick | null; read?: string } = {},
  failed?: Pick | null,
): { a: A; pinned: boolean; fixed?: true; model: string; effort: string; read: 'whole' | 'part' } | null {
  if (!data) return null
  const find = (ref?: string) => data.accounts.find((x) => x.canAnswer && x.ref === ref)
  if (failed) {
    const a = find(failed.account)
    const { model = '', effort = '' } = failed
    return a ? { a, pinned: false, fixed: true, model, effort, read: 'part' } : null
  }
  const pin = mine.pin === undefined ? data.pin : mine.pin
  const held = pin ? find(pin.account) : undefined
  const a = held ?? find(data.follow?.account)
  if (!a) return null
  const from = held ? { model: pin!.model ?? a.model, effort: pin!.effort ?? a.effort } : data.follow!
  const own = a.api ? { model: a.model } : from
  const model = own.model ?? ''
  const { whole } = data
  const all =
    (mine.read ?? data.read) === 'whole' && whole?.can && whole.account === a.ref && whole.model === model
  return {
    a,
    pinned: Boolean(held),
    model,
    effort: ('effort' in own && own.effort) || '',
    read: all ? 'whole' : 'part',
  }
}
