// WHY: ADR-0165, spec §3.64 item 23. Questions typed and not sent, in `<state>/sidechat/drafts`: rule 9 at the top of
// `sidechat-store.ts`, which holds the lock for every write and removal here.
import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { UserError } from './errors.ts'
import { ownedFolder, readRegularFile, writeFileAtomic } from './fs-safe.ts'
import { isPlainObject } from './leaf-util.ts'

export interface StoredDraft {
  id: string
  chat?: string
  session: { account: string; sessionId: string }
  question: string
  quotes?: string[]
  files?: { id: string; name: string }[]
  skills?: { name: string }[]
  savedAt: string
  /**
   * ADR-0171: only of a question that waits. `queued`: the id its page gave it. What sideby itself read when it was
   * kept, and only then: `behind` the turn it waits for, `account` who answers and `service` whose service that is,
   * `tools` and `mode` what the answer may do.
   */
  queued?: string
  behind?: string
  account?: string
  service?: string
  tools?: boolean
  mode?: string
}

export const MAX_DRAFTS_PER_SESSION = 5
const MAX_DRAFTS = 200
const DRAFT_MS = 30 * 24 * 60 * 60_000
const LEFT_MS = 24 * 60 * 60_000
const MAX_BYTES = 1024 * 1024
const OWN = /^([a-f0-9]{16})\.json$/
const NEXT = /^([a-f0-9]{16})\.next\.json$/
const TEMP = /^\.[a-f0-9]{16}(?:\.next)?\.json\.sideby-[a-f0-9]{12}\.tmp$/
/** ADR-0171: `next`: the question that waits for the answer before it, in a file of its own beside the box's draft. */
const nameOf = (id: string, next = false) => `${id}${next ? '.next' : ''}.json`

const tooOld = (at: number) => Date.now() - at > DRAFT_MS

export const unreadable = (what: string): UserError =>
  new UserError(
    `sideby could not read what it saved for side chats (${what}), so it changed nothing. Try again in a moment; if it stays so, check the files in sidechat in sideby's state folder`,
    { code: 'unreadable' },
  )

const text = (v: unknown): v is string => typeof v === 'string'
const each = (v: unknown, ok: (x: unknown) => boolean) => v === undefined || (Array.isArray(v) && v.every(ok))
const has = (v: unknown, ...keys: string[]) => isPlainObject(v) && keys.every((k) => text(v[k]))

const isDraft = (v: unknown, id: string): v is StoredDraft =>
  isPlainObject(v) &&
  v.id === id &&
  (v.chat === undefined || v.chat === id) &&
  has(v, 'question') &&
  has(v.session, 'account', 'sessionId') &&
  text(v.savedAt) &&
  !Number.isNaN(Date.parse(v.savedAt)) &&
  each(v.quotes, text) &&
  each(v.files, (x) => has(x, 'id', 'name')) &&
  each(v.skills, (x) => has(x, 'name')) &&
  ['queued', 'behind', 'account', 'service', 'mode'].every((k) => v[k] === undefined || text(v[k])) &&
  (v.tools === undefined || typeof v.tools === 'boolean')

/** Whether two drafts hold the same, whenever and by whichever page they were saved. */
export const sameWords = (a: StoredDraft, b: StoredDraft): boolean =>
  isDeepStrictEqual(
    [a.question, a.quotes ?? [], a.files ?? [], a.skills ?? []],
    [b.question, b.quotes ?? [], b.files ?? [], b.skills ?? []],
  )

export class SideDrafts {
  readonly stateDir: string
  constructor(stateDir: string) {
    this.stateDir = stateDir
  }

  folder(create: boolean): Promise<string | null> {
    return ownedFolder(this.stateDir, ['sidechat', 'drafts'], { create, private: create })
  }

  private async ids(next = false): Promise<string[]> {
    const dir = await this.folder(false)
    return dir ? (await readdir(dir)).flatMap((n) => (next ? NEXT : OWN).exec(n)?.[1] ?? []) : []
  }

  async get(id: string, next = false): Promise<StoredDraft | undefined> {
    const dir = await this.folder(false)
    if (!dir) return undefined
    const r = await readRegularFile(join(dir, nameOf(id, next)), {
      maxBytes: MAX_BYTES,
      checkOwner: true,
      encoding: 'utf8',
    })
    if (!r.ok) {
      if (r.reason === 'missing') return undefined
      throw unreadable(r.code ?? r.reason)
    }
    let v: unknown
    try {
      v = JSON.parse(r.data)
    } catch {}
    if (!isDraft(v, id) || (next && v.chat !== id)) throw unreadable('unexpected content')
    return v
  }

  async put(draft: StoredDraft, next = false): Promise<void> {
    const dir = (await this.folder(true))!
    await writeFileAtomic(join(dir, nameOf(draft.id, next)), JSON.stringify(draft), 0o600)
  }

  async drop(id: string, next = false): Promise<void> {
    const dir = await this.folder(false)
    if (dir) await rm(join(dir, nameOf(id, next)), { force: true })
  }

  /** ADR-0165: as `get`, for who shows it: one over its age is not shown, whether or not a sweep came by. */
  async shown(id: string, next = false): Promise<StoredDraft | undefined> {
    const at = await this.changed(id, next)
    return at === undefined || tooOld(at) ? undefined : this.get(id, next)
  }

  /** ADR-0165: those of side chats not asked yet, the last changed first; one that cannot be read hides no other. */
  async unsent(session: StoredDraft['session']): Promise<StoredDraft[]> {
    const all = await Promise.all((await this.ids()).map((id) => this.shown(id).catch(() => undefined)))
    return all
      .filter((d): d is StoredDraft => Boolean(d))
      .filter(
        (d) => !d.chat && d.session.account === session.account && d.session.sessionId === session.sessionId,
      )
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  }

  /** WHY: throws when one draft cannot be read: it may name a file that then must stay. */
  async files(): Promise<Set<string>> {
    const all = await Promise.all([
      ...(await this.ids()).map((id) => this.get(id)),
      ...(await this.ids(true)).map((id) => this.get(id, true)),
    ])
    return new Set(all.flatMap((d) => d?.files ?? []).map((f) => f.id))
  }

  /**
   * ADR-0165: what goes by age and by count, by the time its file had when that was judged. The age is the file's own,
   * so one that cannot be read goes too in the end.
   */
  async over(session?: StoredDraft['session']): Promise<{ id: string; at: number }[]> {
    const dir = await this.folder(false)
    if (!dir) return []
    const all = await Promise.all(
      (await this.ids()).map(async (id) => ({ id, at: (await this.changed(id)) ?? Number.NaN })),
    )
    const newest = all.filter((x) => !Number.isNaN(x.at)).sort((a, b) => b.at - a.at)
    const extra = new Set(
      session ? (await this.unsent(session)).slice(MAX_DRAFTS_PER_SESSION).map((d) => d.id) : [],
    )
    return newest.filter((x, i) => i >= MAX_DRAFTS || tooOld(x.at) || extra.has(x.id))
  }

  async changed(id: string, next = false): Promise<number | undefined> {
    const dir = await this.folder(false)
    return dir ? (await stat(join(dir, nameOf(id, next))).catch(() => undefined))?.mtimeMs : undefined
  }

  /** ADR-0171: waiting questions over their age, by the time their file had when that was judged. */
  async overNext(): Promise<{ id: string; at: number }[]> {
    const all = await Promise.all(
      (await this.ids(true)).map(async (id) => ({ id, at: (await this.changed(id, true)) ?? Number.NaN })),
    )
    return all.filter((x) => tooOld(x.at))
  }

  /** WHY: a write cut off by a crash leaves its temporary file, with the user's words in it. */
  async dropLeft(): Promise<void> {
    const dir = await this.folder(false)
    if (!dir) return
    for (const n of (await readdir(dir)).filter((x) => TEMP.test(x))) {
      const at = await stat(join(dir, n)).catch(() => undefined)
      if (at && Date.now() - at.mtimeMs > LEFT_MS) await rm(join(dir, n), { force: true })
    }
  }

  /** ADR-0165: the ids of drafts that belong to a side chat. ADR-0171: a waiting question always does, by its name. */
  async ofChats(): Promise<string[]> {
    const all = await Promise.all((await this.ids()).map((id) => this.get(id).catch(() => undefined)))
    return [...new Set([...all.flatMap((d) => (d?.chat ? [d.id] : [])), ...(await this.ids(true))])]
  }
}
