// Pure helpers of the Side Chat view (spec §3.64, ADR-0150), copied into the page script like page-logic.ts.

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
  side: { answering?: number; ended?: readonly { chat: string; turn: string }[] } | undefined,
  seen: Readonly<Record<string, string>>,
): 'busy' | 'new' | '' {
  if (side?.answering) return 'busy'
  return side?.ended?.some((e) => seen[e.chat] !== e.turn) ? 'new' : ''
}

/**
 * WHY: What a list may change on the page: only the tabs that are as they were when it was asked for. A question asked
 * or a tab closed since then is newer than the list.
 */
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

/** WHY: ADR-0150: an Account with its own key belongs to the service set up there, whatever its tool is. */
export function sideCompany(x: Service): string {
  return x.known === false ? `? ${x.ref}` : x.api ? `api ${x.ref}` : x.family
}

/** WHY: ADR-0150: who answers: the user's choice for this very service, else sideby's proposal, else nobody. */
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

interface Shown {
  a: { ref: string }
  service: string
  source: string
  model: string
  effort: string
}

/**
 * WHY: ADR-0150: whether what would answer `now` is what stood on the screen at the click. With nobody there, only the
 * service that sees the session already needs no look first.
 */
export function sideSame(shown: Shown | null, now: Shown): boolean {
  if (!shown) return now.service === now.source
  const all = (x: Shown) => [x.a.ref, x.service, x.source, x.model, x.effort].join('\n')
  return all(shown) === all(now)
}

/** WHY: ADR-0150: one tab and one place in the answer per chat: a list can bring a chat before `ask` names it. */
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

/** WHY: A model is only ever asked with an effort it has: the one in use, else its lowest, else none. */
export function sideEffort(has: readonly string[], now: string): string {
  if (has.includes(now)) return now
  return has.includes('low') ? 'low' : (has[0] ?? '')
}

/** WHY: Two questions with the same words get a number, in the order of their tabs. */
export function sideNumbers(titles: readonly string[]): number[] {
  return titles.map((x, i) =>
    titles.filter((y) => y === x).length > 1 ? titles.slice(0, i + 1).filter((y) => y === x).length : 0,
  )
}
