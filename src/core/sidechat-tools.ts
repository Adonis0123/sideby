// WHY: ADR-0163, spec §3.64 item 22. What a side answer with tools did, as it is kept and shown, and what it waits for:
// one question to the user at a time, answered once, by whichever process the user is looking at.
import type { HostAsk, HostReply, ToolStep } from '../families/sidechat-tools.ts'
import { AT, CUT, cut, oneLine, withoutKeys } from './sidechat-excerpt.ts'
import type { SideAsk, SideReply, SideStep } from './sidechat-store.ts'

export const STEPS = {
  kept: 200,
  title: 200,
  note: 1_000,
  input: 2_000,
  result: 1_000,
  chars: 160_000,
} as const
const ASKED = { title: 200, input: 20_000, reason: 1_000, words: 2_000 } as const

// WHY: ADR-0163: what a tool gave comes from anywhere, and a control character can move the cursor of a terminal.
const plain = (s: string) => s.replace(/[^\P{Cc}\n\t]/gu, '')
const clean = (s: string, max: number) => cut(plain(s), max - CUT.length)
const line = (s: string, max: number) => clean(oneLine(s.slice(0, max * 8)), max)

const size = (x: SideStep) =>
  x.title.length + (x.tool?.length ?? 0) + (x.input?.length ?? 0) + (x.result?.length ?? 0)

/** ADR-0163: the steps of one answer, cleaned and inside their limits: of too many, the first go. */
export class SideActs {
  steps: SideStep[] = []
  leftOut = 0
  private notes = 0
  private readonly went = new Set<string>()

  put(x: ToolStep): SideStep | undefined {
    const had = this.steps.find((s) => s.id === x.id)
    if (this.went.has(x.id) || (!had && !x.tool)) return undefined
    const { tool = 'tool', title, input, result, status } = x
    const denied = had?.status === 'denied' || status === 'denied'
    return this.keep({
      ...(had ?? { id: x.id, kind: 'tool', tool: line(tool, 120), title: tool }),
      ...(title ? { title: line(title, STEPS.title) } : {}),
      ...(input ? { input: clean(input, STEPS.input) } : {}),
      // WHY: with a no, the result is only sideby's own word for it.
      ...(result && !denied ? { result: clean(result, STEPS.result) } : {}),
      status: denied ? 'denied' : status,
    })
  }

  note(text: string): SideStep | undefined {
    return this.keep({ id: `n${++this.notes}`, kind: 'note', title: clean(text, STEPS.note), status: 'done' })
  }

  /** WHY: a side chat is one file and goes through Orca in one frame. Nothing when the step is one of those that went. */
  private keep(step: SideStep): SideStep | undefined {
    const at = this.steps.findIndex((x) => x.id === step.id)
    const all = at < 0 ? [...this.steps, step] : this.steps.with(at, step)
    let chars = all.reduce((n, x) => n + size(x), 0)
    let from = 0
    for (; all.length - from > STEPS.kept || chars > STEPS.chars; from++) {
      chars -= size(all[from]!)
      this.went.add(all[from]!.id)
    }
    this.steps = from ? all.slice(from) : all
    this.leftOut += from
    return this.went.has(step.id) ? undefined : step
  }
}

/** WHY: Orca takes 1 MiB in one frame; an ask of this size fits beside all that has to go with it. */
const ASK_BYTES = 200_000
const bytes = (x: SideAsk) => Buffer.byteLength(JSON.stringify(x), 'utf8')

/**
 * WHY: ADR-0163: why the user cannot be asked this. What they decide must reach the Host as they meant it, and the Host
 * knows a question by its text and an option by its label; of several, it gets the labels in one line.
 */
const wordsOf = (q: { question: string; options: { label: string }[] }) => [
  q.question,
  ...q.options.map((o) => o.label),
]
function unclear(host: HostAsk): string | undefined {
  const all = host.questions
  if (!all) return undefined
  const twice = (texts: string[]) => new Set(texts).size < texts.length
  const words = all.flatMap(wordsOf)
  if (!all.length || words.some((x) => !plain(x).trim()))
    return 'A question or an option has no text, so the user was not asked. Ask again with words for each.'
  if (twice(all.map((q) => q.question)))
    return 'Two of these questions have the same text, so their answers could not be told apart and the user was not asked. Ask again with different words for each question.'
  const parts = (q: (typeof all)[number]) =>
    q.options.flatMap((o) => (q.multiSelect ? o.label.split(JOINED) : o.label))
  if (all.some((q) => twice(parts(q))))
    return 'Two options of one question could not be told apart in the answer, so the user was not asked. Ask again with different labels, without a comma in them.'
  return undefined
}

/**
 * WHY: ADR-0163: the user decides on this text, so nothing in it goes unsaid. What cannot be seen, or turns text around, is
 * written out, and a key or the password of an address leaves its mark. No `AT` can be in the text when it is put there.
 */
const seen = (s: string) =>
  withoutKeys(
    s
      .replace(/[^\P{C}\n\t]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`)
      .replace(/(:\/\/+)[^\s/?#]+@/g, '$1[key removed]@')
      .replace(/(?<![A-Za-z0-9_@])[^:@\s/]{1,512}:[^@\s/]{1,512}@(?=[A-Za-z0-9.[-])/g, '[key removed]@')
      .replaceAll('@', AT),
  ).replaceAll(AT, '@')

/** ADR-0163: what the user is shown: all of what they say yes to, with secrets marked as removed. */
function shownAsk(host: HostAsk, id: string): SideAsk {
  return {
    id,
    kind: host.questions ? 'question' : 'tool',
    tool: line(seen(host.tool), 120),
    title: line(seen(host.title), ASKED.title),
    ...(host.questions
      ? {
          // WHY: ids, as two that differ can look the same once they are cleaned.
          questions: host.questions.map((q, i) => ({
            ...q,
            id: `q${i + 1}`,
            question: clean(seen(q.question), ASKED.words),
            ...(q.header ? { header: line(seen(q.header), ASKED.title) } : {}),
            options: q.options.map((o, j) => ({
              id: `o${j + 1}`,
              label: line(seen(o.label), ASKED.title),
              ...(o.description ? { description: clean(seen(o.description), ASKED.words) } : {}),
            })),
          })),
        }
      : { input: seen(host.shown) }),
    ...(host.reason ? { reason: clean(seen(host.reason), ASKED.reason) } : {}),
  }
}

/** WHY: ADR-0163: the user answered what they were shown, which may be cleaned or cut; the Host knows its own words only. */
function toHost(host: HostAsk, ask: SideAsk, { allow, answers }: SideReply): HostReply {
  if (!allow || !host.questions) return { allow }
  const own = host.questions.map((q, i) => {
    const shown = ask.questions![i]!
    const { options = [], text } = answers?.[shown.id] ?? {}
    const picked = shown.options.flatMap((o, j) => (options.includes(o.id) ? [q.options[j]!.label] : []))
    return [q.question, text?.trim() || picked.join(JOINED)] as const
  })
  // WHY: `replySide` lets no question through unanswered; should one come all the same, it is no yes.
  return own.every(([, said]) => said) ? { allow, answers: Object.fromEntries(own) } : { allow: false }
}

const JOINED = ', '
const NOBODY =
  'Nobody can be asked here, so the answer is no. Go on without it, and tell the user what you could not do.'
/** WHY: ADR-0163: a reply given in time may still be on its way to the disk; one given later is refused there. */
const LATE_MS = 2_000
const TIMES_UP = 'The user did not answer in time, so the answer is no.'
const UNREAD = 'The answer of the user could not be read, so it counts as no.'
const TOO_LONG =
  'This is too long to be shown to the user in full, so they were not asked and the answer is no. Ask for less at once.'

interface AsksOptions {
  /** ADR-0163: false where nobody can answer: every ask is then a no at once. */
  open: boolean
  waitMs: number
  /** ADR-0163: how long an ask may wait for a disk that cannot be read or written. */
  unsureMs: number
  newId(): string
  answer(host: HostAsk, r: HostReply): void
  /** ADR-0163: puts what is waited for (`SideAsks.ask`) where every process sees it. */
  write(): Promise<void>
  /** WHY: undefined is "there is none"; when that is not certain it throws. */
  replied(ask: string): Promise<SideReply | undefined>
  /** WHY: time is up: what came in time after all, or nothing, and from then on no reply counts. */
  expire(ask: string): Promise<SideReply | undefined>
  /** WHY: called after it was written, so that a reply can already be given. */
  on(ask: SideAsk | null): void
  /** WHY: the time of the run stands still while the user is asked. */
  waiting(on: boolean): void
}

/** ADR-0163: every request for a yes of one run, one after the other. Call each method inside the run's own row of writes. */
export class SideAsks {
  private readonly queue: { host: HostAsk; ask: SideAsk }[] = []
  /** `unsure`: since when it cannot be told whether the user has replied. */
  private now: { host: HostAsk; ask: SideAsk; until: number; unsure?: number } | undefined
  private closed = false
  private readonly o: AsksOptions
  constructor(o: AsksOptions) {
    this.o = o
  }

  get ask(): SideAsk | undefined {
    return this.now?.ask
  }

  /** ADR-0163: until when a reply counts. */
  get until(): number | undefined {
    return this.now?.until
  }

  async add(host: HostAsk): Promise<void> {
    if (this.closed) return
    if (!this.o.open) return this.o.answer(host, { allow: false, why: NOBODY })
    // WHY: the user says yes to all of it or is not asked: only the description of an option may be cut, and says so. The
    // length comes first, as cleaning a very long text takes long.
    const why = unclear(host) ?? (!host.questions && host.shown.length > ASKED.input ? TOO_LONG : undefined)
    if (why) return this.o.answer(host, { allow: false, why })
    const ask = shownAsk(host, this.o.newId())
    if (bytes(ask) > ASK_BYTES)
      for (const o of ask.questions?.flatMap((q) => q.options) ?? []) if (o.description) o.description = CUT
    if (bytes(ask) > ASK_BYTES || ask.questions?.flatMap(wordsOf).some((x) => x.endsWith(CUT)))
      return this.o.answer(host, { allow: false, why: TOO_LONG })
    this.queue.push({ host, ask })
    if (!this.now) await this.next()
  }

  async withdraw(id: string): Promise<void> {
    const at = this.queue.findIndex((x) => x.host.id === id)
    if (at >= 0) this.queue.splice(at, 1)
    if (this.now?.host.id === id) await this.next()
  }

  async look(): Promise<void> {
    if (!this.now) return
    const { host, ask, until } = this.now
    let r: SideReply | undefined
    try {
      r = await this.o.replied(ask.id)
      if (!r && Date.now() <= until + Math.min(this.o.waitMs, LATE_MS)) {
        this.now.unsure = undefined
        return
      }
      r ??= await this.o.expire(ask.id)
    } catch {
      // WHY: the user may have replied, or still can, so it is looked at again; but a broken disk must not hold the run up.
      this.now.unsure ??= Date.now()
      if (Date.now() - this.now.unsure < this.o.unsureMs) return
    }
    const why = this.now.unsure ? UNREAD : TIMES_UP
    this.o.answer(host, r ? toHost(host, ask, r) : { allow: false, why })
    await this.next()
  }

  /** The run is over: nothing is waited for any more. WHY: no no was said, so the step stays as one that was cut off. */
  close(): void {
    this.closed = true
    this.queue.length = 0
    if (this.now) this.o.on(null)
    this.now = undefined
  }

  private async next(): Promise<void> {
    const had = Boolean(this.now)
    const first = this.queue.shift()
    const host = first?.host
    this.now = first && { ...first, until: Date.now() + this.o.waitMs }
    this.o.waiting(Boolean(first))
    try {
      await this.o.write()
    } catch {
      // WHY: an ask nobody can see must not hold the run up: it counts as a no.
      if (host) {
        this.o.answer(host, { allow: false, why: NOBODY })
        return this.next()
      }
    }
    if (host || had) this.o.on(this.now?.ask ?? null)
  }
}
