// ADR-0144 (spec §3.66): `sideby merge` folds a duplicate Claude folder of the Main Account's login into the Main
// Account, so one login keeps one folder. Its session and memory files get a name in the Main Account
// (`merge-fold.ts`), whatever names the folder in sideby's config is pointed at the Main Account, and the folder, not
// touched until then, goes to the trash whole, the way `sideby remove` sends it (`remove.ts`). Nothing is deleted and
// no file of the Main Account is written over.

import { createHash } from 'node:crypto'
import type { Dirent, Stats } from 'node:fs'
import { readdir, readFile, readlink, stat, unlink } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { claudeJsonOf, LINKED } from '../families/claude/index.ts'
import type { Account } from '../types.ts'
import { resolveRef } from './accounts.ts'
import type { LiveRuns } from './claude-memory.ts'
import { mapConcurrent } from './claude-memory.ts'
import {
  aliasRefs,
  type Config,
  dropConfigAccount,
  loadConfig,
  type RepointedConfig,
  repointConfigAccount,
} from './config.ts'
import { appDataDir } from './desktop-app.ts'
import { UserError } from './errors.ts'
import { entryAt, fileMark, sameFile } from './fold-files.ts'
import { lstatOrNull, ownedFolder, realpathOrNull, writeFileAtomic } from './fs-safe.ts'
import { type ReleaseLock, takeFileLock } from './lock.ts'
import {
  changedSincePass,
  type FoldPass,
  FoldStop,
  foldPass,
  type Kept,
  memoryFile,
  noPass,
} from './merge-fold.ts'
import { planRemoveAccount, quotaCaches, type RemoveBlockCode, type RemoveDeps } from './remove.ts'

/**
 * ADR-0144: what a Claude Code folder keeps per session, so what a merge brings over (read from Claude Code 2.1.358 on
 * 2026-12-27; `todos` from earlier versions). Everything else stays in the folder and goes to the trash with it.
 */
export const MERGE_ENTRIES = ['projects', 'file-history', 'tasks', 'todos', 'plans', 'session-env'] as const

export type MergeBlockCode =
  | RemoveBlockCode
  | 'merge-family'
  | 'not-same-login'
  | 'live-unknown'
  | 'link'
  | 'unreadable'
  | 'memory-index'
  | 'same-folder'
  | 'other-disk'

export class MergeError extends UserError {
  /**
   * ADR-0144: for a merge that stopped, only what stopped it (a path and why), for a page with its own words. Its
   * code is `merge-incomplete` while the config still names the folder, and `merge-incomplete-switched` once the
   * short commands start the Main Account; the folder is still there in both.
   */
  readonly detail?: string
  constructor(code: string, message: string, detail?: string) {
    super(message, { code })
    this.name = 'MergeError'
    if (detail) this.detail = detail
  }
}

/**
 * ADR-0144: what in sideby's config names the folder and will name the Main Account instead: the short commands that
 * start it, config `ask.account`, its pin, its place in a Handoff Order, and `handoff.crossOrganization`, which lets an
 * Account take over from one of another organization.
 */
export interface MergeRepoint {
  aliases: string[]
  ask: boolean
  pinned: boolean
  handoff: boolean
  crossOrganization: boolean
}

/**
 * ADR-0144: the plan. `into` is the Main Account everything goes into; `sessions` counts the transcripts
 * (`projects/<project>/<id>.jsonl`) and `projects` the Projects that hold them; `memory` the memory files of its own
 * and how many Projects have some; `otherFiles` every other file it brings (subagent records, checkpoints, plans,
 * task lists); `configCleanup` what `sideby remove` cleans once the folder is gone. `ownSettings` names what it has of its
 * own (not links to shared settings, not caches) that a merge does not bring over; the result names it again. `blocked` says why it cannot be
 * done, with the link met (`path`) or the Live Sessions running (`count`). `fingerprint` stands for what the user is asked
 * to confirm: which folders, and what of sideby's config would change. A merge given it refuses once that is different.
 */
export interface MergePlan {
  ref: string
  family: string
  name: string
  dir: string
  into: string
  sessions: number
  projects: number
  memory: { projects: number; files: number }
  otherFiles: number
  repoint: MergeRepoint
  configCleanup: string[]
  ownSettings?: string[]
  appData?: string
  fingerprint?: string
  blocked?: { code: MergeBlockCode; message: string; path?: string; count?: number }
}

/**
 * ADR-0144: what a merge did. `moved` counts the files now in the Main Account under their own name, `sessions` the
 * transcripts among them, `sessionsThere` the transcripts it already held, `same` all files it already held with the
 * same content; `renamed` lists the
 * files kept beside a different file of the same name; `record` is the record of this merge in sideby's state folder.
 * `notCleaned` names what of `configCleanup` (or the `record`) could not be done after the folder had left.
 * `resumed` marks a merge that finished one an earlier run had to stop; its numbers are those of the whole merge.
 */
export interface MergeResult {
  ref: string
  family: string
  name: string
  dir: string
  into: string
  sessions: number
  sessionsThere: number
  moved: number
  renamed: { from: string; to: string }[]
  same: number
  memory: { projects: number; files: number }
  repointed: MergeRepoint
  configCleanup: string[]
  notCleaned?: string[]
  ownSettings?: string[]
  trashedTo: string
  appDataTrashedTo?: string
  record: string
  resumed?: boolean
}

/**
 * ADR-0144: `main` is the Family's Main Account, when it has one; `liveRuns` the Account's Live Sessions read from
 * the Host's own records, or why sideby cannot tell.
 */
export interface MergeDeps extends RemoveDeps {
  main: Account | undefined
  liveRuns: () => Promise<LiveRuns>
  /** Whether the folder is a Same Login of the Main Account now, read again from both. */
  stillSameLogin: () => Promise<boolean>
  /** Every Account, to tell what a saved target such as a bare account name means. */
  accounts: readonly Account[]
  now: () => Date
  /** Pairs of files found to have the same content, kept from the first plan to the end (`merge-fold.ts`). */
  seen: Map<string, string>
  /** Internal, for tests: runs at each point of a merge where another program could write or sideby could be cut off. */
  step?: (at: 'planned' | 'linked' | 'folded' | 'switched' | 'checked', rel: string) => Promise<void>
}

/** ADR-0144: how `configCleanup` names the kept Quota readings (`remove.ts`). */
const QUOTA = 'quota cache'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** ADR-0144: a session's own transcript, `projects/<project>/<id>.jsonl`. */
const isSession = (rel: string): boolean => /^projects\/[^/]+\/[^/]+\.jsonl$/.test(rel)

const within = (a: string, b: string) => `${a}/`.startsWith(`${b}/`)

/** ADR-0144: how many sessions, memory files and other files a pass went through. */
function countOf(pass: FoldPass) {
  const all = [
    ...pass.placed,
    ...pass.same,
    ...pass.renamed.map((x) => x.from),
    ...pass.indexes.map((x) => x.path),
  ]
  const sessions = all.filter(isSession)
  const notes = all.map(memoryFile).filter((m) => m !== null)
  return {
    sessions: sessions.length,
    projects: new Set(sessions.map(dirname)).size,
    memory: { projects: new Set(notes.map((m) => m.project)).size, files: notes.length },
    otherFiles: all.length - sessions.length - notes.length,
  }
}

/**
 * ADR-0144: the entries to go through. One that both folders already share, because it is a link to the Main Account's
 * own, has nothing to bring over.
 */
async function entriesOf(own: string, mainReal: string): Promise<string[]> {
  const out: string[] = []
  const ownReal = await realpathOrNull(own)
  for (const entry of MERGE_ENTRIES) {
    const st = await entryAt(join(own, entry))
    if (!st) continue
    if (st.isSymbolicLink()) {
      const real = await realpathOrNull(join(own, entry))
      const shared = real && real === (await realpathOrNull(join(mainReal, entry)))
      if (shared && ownReal && !within(real, ownReal)) continue
    }
    out.push(entry)
  }
  return out
}

/** ADR-0144: a folder that would go to the trash, by its real path. */
interface Root {
  path: string
  st: Stats
}

/** ADR-0144: whether finding `p` goes through one of `roots` at any step, links on the way included. */
async function goesThrough(p: string, roots: readonly Root[]): Promise<boolean> {
  const steps = (x: string) => x.split('/').filter((part) => part && part !== '.')
  let todo = steps(resolve(p))
  let at = '/'
  for (let links = 0; todo.length; ) {
    const [part, ...rest] = todo
    todo = rest
    if (part === '..') {
      at = dirname(at)
      continue
    }
    const next = join(at, part!)
    const st = await lstatOrNull(next)
    // WHY: also by identity: where names ignore case, one folder has many spellings.
    if (roots.some((r) => within(next, r.path) || (st && sameFile(st, r.st)))) return true
    if (!st?.isSymbolicLink()) at = next
    else {
      if (++links > 40) return false
      const to = await readlink(next)
      if (isAbsolute(to)) at = '/'
      todo = [...steps(to), ...rest]
    }
  }
  return false
}

/** ADR-0144: what a user may have set up in an Account folder; usually links to the Main Account's. */
const SETTINGS: readonly string[] = [...LINKED, 'agents', 'rules', 'output-styles']

/**
 * ADR-0144: what Claude Code writes for itself in an Account folder and makes again (names seen with 2.1.358 on
 * 2026-12-28), and the sign-in and input history the plan already names.
 */
const ITS_OWN =
  /^(\.(claude\.json.*|credentials\.json|DS_Store|last-.*)|.*\.bak([.-].*)?|history\.jsonl|proxy\.env|cache|chrome|daemon(\.log)?|debug|ide|jobs|logs|sessions|shell-snapshots|statsig|telemetry|paste-cache|usage-data|(mcp-needs-auth-cache|policy-limits|remote-settings|stats-cache)\..*)$/

/**
 * ADR-0144: what the folder has of its own that a merge does not bring over (not links to shared settings), so that
 * only the trash has it afterwards.
 */
async function ownSettingsOf(dir: string): Promise<string[]> {
  const out: string[] = []
  for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (ITS_OWN.test(e.name) || (MERGE_ENTRIES as readonly string[]).includes(e.name)) continue
    const path = join(dir, e.name)
    if (e.isDirectory() ? (await readdir(path).catch(() => ['?'])).length : e.isFile()) out.push(e.name)
  }
  return out
}

/** WHY: only these stop a merge that is under way; a file Claude Code makes for itself meanwhile must not. */
const settingsIn = (names: readonly string[] = []) => names.filter((x) => SETTINGS.includes(x))

/** ADR-0144: how many entries sideby looks at for links before it says it cannot tell. */
const MAX_LOOKED_AT = 500_000

/** ADR-0144: what a folder held when it was read, by its mark, so it is read again only when it changed. */
export type LinkScan = Map<string, { mark: string; dirs: string[]; links: string[] }>

/**
 * ADR-0144: every link in the Main Account's folder. A folder of session data that is itself a link, or lies behind
 * one, is looked through too, each real folder once: what it holds is the Main Account's as well. With `known` from an
 * earlier look this takes a moment, so it can be the last thing before the trash.
 */
async function linksOf(mainReal: string, known: LinkScan): Promise<string[]> {
  const out = new Set<string>()
  const seen = new Set<string>()
  const sessionData = new Set(MERGE_ENTRIES.map((x) => join(mainReal, x)))
  let count = 0
  const read = async (dir: string, data: boolean) => {
    try {
      const mark = fileMark(await stat(dir))
      const had = known.get(dir)
      if (had?.mark === mark) return had
      const list = await readdir(dir, { withFileTypes: true })
      const of = (is: (e: Dirent) => boolean) => list.filter(is).map((e) => join(dir, e.name))
      const now = { mark, dirs: of((e) => e.isDirectory()), links: of((e) => e.isSymbolicLink()) }
      known.set(dir, now)
      count += list.length
      return now
    } catch (err) {
      const { code } = err as NodeJS.ErrnoException
      // WHY: a session may remove a folder at this moment; only session data must be readable.
      if (code === 'ENOENT' || code === 'ENOTDIR' || !(data || dir === mainReal)) return null
      throw err
    }
  }
  let todo = [{ dir: mainReal, data: false }]
  while (todo.length) {
    const next: typeof todo = []
    await mapConcurrent(todo, 32, async ({ dir, data }) => {
      // WHY: a folder met first as any folder is gone through again when it turns out to hold session data.
      const key = `${data} ${dir}`
      if (seen.has(key)) return
      seen.add(key)
      const has = await read(dir, data)
      if (count > MAX_LOOKED_AT)
        throw new FoldStop('unreadable', dir, `there are too many files behind ${dir}`)
      for (const path of has?.dirs ?? []) next.push({ dir: path, data: data || sessionData.has(path) })
      for (const path of has?.links ?? []) {
        out.add(path)
        const real = data || sessionData.has(path) ? await realpathOrNull(path) : null
        if (real && (await stat(real).catch(() => null))?.isDirectory()) next.push({ dir: real, data: true })
      }
    })
    todo = next
  }
  return [...out]
}

/**
 * ADR-0144: something that must stay but would go to the trash with the folder or its app data, or null: a part of the
 * Main Account (its sign-in file, anything in its folder), sideby's config, its state folder or a shell init file it
 * writes, that is found there or through there; or app data that is not a folder of its own.
 */
async function wouldLose(deps: MergeDeps, mainReal: string, known: LinkScan): Promise<string | null> {
  const appData = appDataDir(deps.home, deps.account)
  const app = await entryAt(appData)
  if (app && !app.isDirectory()) return appData
  const ownReal = await realpathOrNull(deps.account.dir)
  const appReal = app ? await realpathOrNull(appData) : null
  const apart = (a: string, b: string) => !within(a, b) && !within(b, a)
  if (appReal && (!apart(appReal, mainReal) || (ownReal && !apart(appReal, ownReal)))) return appData
  // WHY: read now, not once: the config may start to name a file in there while the merge runs.
  const { shellInitFile } = await loadConfig(deps.configFile)
  const kept = [
    deps.main!.dir,
    claudeJsonOf(deps.main!),
    deps.configFile,
    deps.stateDir,
    ...Object.values(shellInitFile ?? {}).map((f) => f.replace(/^~(?=\/)/, deps.home)),
  ]
  const roots: Root[] = []
  for (const path of [ownReal, appReal]) {
    const st = path === null ? null : await entryAt(path)
    if (st) roots.push({ path: path!, st })
  }
  const all = [...kept, ...(await linksOf(mainReal, known))]
  const found = await mapConcurrent(all, 32, (p) => goesThrough(p, roots))
  return all.find((_, i) => found[i]) ?? null
}

/** ADR-0144: tells a folder from a later one of the same name. */
// WHY: a file system may give a new folder the number of one that is gone, but not its time of birth too.
const idOf = (st: Stats) => `${st.dev}:${st.ino}:${st.birthtimeMs}`

/** ADR-0144: whether a saved target (a full ref or a bare account name) means this Account, as a start reads it. */
const meaning =
  (deps: Pick<MergeDeps, 'account' | 'accounts'>) =>
  (target: string): boolean => {
    try {
      return resolveRef(target, deps.accounts).ref === deps.account.ref
    } catch {
      return false
    }
  }

const repointOf = (was: RepointedConfig): MergeRepoint => ({
  aliases: Object.keys(was.aliases).sort(),
  ask: was.ask !== undefined,
  pinned: was.pinned !== undefined,
  handoff: was.handoff?.orders !== undefined,
  crossOrganization: was.handoff?.crossOrganization !== undefined,
})

/** ADR-0144: why the folder may be in use, or null; whatever cannot be read counts as in use. */
async function inUse(deps: MergeDeps): Promise<{ code: MergeBlockCode; why: string; count?: number } | null> {
  let live: number
  try {
    const running = await deps.liveRuns()
    if ('unknown' in running) return { code: 'live-unknown', why: running.unknown }
    live = Math.max(running.runs.length, await deps.liveSessionCount())
  } catch (err) {
    return { code: 'live-unknown', why: (err as Error).message }
  }
  if (live > 0)
    return { code: 'live-sessions', why: `${deps.account.ref} has a session running`, count: live }
  try {
    if (await deps.desktopRunning())
      return { code: 'desktop-running', why: `the desktop app for ${deps.account.ref} is running` }
  } catch (err) {
    return { code: 'live-unknown', why: (err as Error).message }
  }
  return null
}

/** ADR-0144: what only describes the Account in sideby's config; a merge drops it only as the user saw it. */
const ownConfigOf = (config: Config, a: Pick<Account, 'family' | 'name' | 'ref'>): string =>
  JSON.stringify([
    config.display?.accounts?.[a.family]?.includes(a.name) ?? false,
    config.display?.hidden?.[a.family]?.includes(a.name) ?? false,
    config.accounts && Object.hasOwn(config.accounts, a.ref) ? config.accounts[a.ref] : null,
  ])

/** ADR-0144: the folders a plan was made for; the merge acts on these and on no later ones of the same names. */
interface Folders {
  own: Stats
  main: Stats
  app: Stats | null
  scan: LinkScan
}

/** ADR-0144: what a merge would do, and the reason it would not; reads only, writes nothing. */
export const planMergeAccount = async (deps: MergeDeps): Promise<MergePlan> => (await planOf(deps)).plan

async function planOf(deps: MergeDeps): Promise<{ plan: MergePlan; folders?: Folders }> {
  const { account, main, familyTitle, config } = deps
  const removal = await planRemoveAccount({
    ...deps,
    liveSessionCount: async () => 0,
    desktopRunning: async () => false,
  })
  const was = main
    ? await repointConfigAccount(deps.configFile, account, main, meaning(deps))
    : { aliases: {} }
  const repoint = repointOf(was)
  const base: MergePlan = {
    ref: account.ref,
    family: account.family,
    name: account.name,
    dir: account.dir,
    into: main?.ref ?? `${account.family}:main`,
    sessions: 0,
    projects: 0,
    memory: { projects: 0, files: 0 },
    otherFiles: 0,
    repoint,
    configCleanup: removal.configCleanup.filter(
      (c) =>
        !c.startsWith('aliases') &&
        c !== 'handoff' &&
        (c !== 'display' ||
          Boolean(config.display?.accounts?.[account.family]?.includes(account.name)) ||
          Boolean(config.display?.hidden?.[account.family]?.includes(account.name))),
    ),
    ...(removal.appData ? { appData: removal.appData } : {}),
  }
  const block = (code: MergeBlockCode, message: string, count?: number) => ({
    plan: { ...base, blocked: { code, message, ...(count ? { count } : {}) } },
  })

  if (account.family !== 'claude')
    return block(
      'merge-family',
      `sideby merge only works for Claude Code: sideby cannot merge ${familyTitle} history, so ${account.ref} was left unchanged. To give it its own quota, sign it in to another login with \`sideby login ${account.ref}\`. To remove the folder (it and its history go to the trash), run \`sideby remove ${account.ref}\`.`,
    )
  if (!main)
    return block(
      'missing-dir',
      `There is no main Claude Code folder yet for ${account.ref} to merge into. Start Claude Code once with \`claude\`, sign in to the same login, then run \`sideby merge ${account.ref}\` again.`,
    )
  if (account.isMain)
    return block(
      'main-account',
      `${account.ref} is the main account: duplicate folders merge into it, not the other way around. Run \`sideby merge\` with the duplicate folder instead (\`sideby list\` marks it with "= main").`,
    )
  if (removal.blocked?.code === 'missing-dir') return block('missing-dir', removal.blocked.message)
  if (!deps.sameLogin.includes(main.ref))
    return block(
      'not-same-login',
      `${account.ref} does not use the same login as ${main.ref}, so its sessions belong to another login and will not be moved. Run \`sideby list\` to check each folder's login. To remove this folder without merging (it goes to the trash), run \`sideby remove ${account.ref}\`.`,
    )
  if (removal.blocked) return block(removal.blocked.code, removal.blocked.message)

  const busy = await inUse(deps)
  if (busy?.code === 'live-unknown')
    return block(
      busy.code,
      `sideby cannot tell whether a session of ${account.ref} is running (${busy.why}), so it moved nothing. Run \`sideby merge ${account.ref}\` again in a moment.`,
    )
  if (busy?.code === 'live-sessions')
    return block(
      busy.code,
      `${account.ref} has ${plural(busy.count!, 'live session')} running. Close ${busy.count === 1 ? 'it' : 'them'} (\`sideby sessions\` lists them), then run \`sideby merge ${account.ref}\` again.`,
      busy.count,
    )
  if (busy)
    return block(
      busy.code,
      `The desktop app for ${account.ref} is running. Quit it, then run \`sideby merge ${account.ref}\` again.`,
    )

  const [mainReal, ownReal] = [await realpathOrNull(main.dir), await realpathOrNull(account.dir)]
  const [mainStat, ownStat] = [mainReal && (await entryAt(mainReal)), await entryAt(account.dir)]
  if (!mainReal || !mainStat || !ownReal || !ownStat)
    return block(
      'missing-dir',
      `${mainReal ? account.dir : main.dir} cannot be found; start ${main.ref} once, then run \`sideby merge ${account.ref}\` again.`,
    )
  if (within(mainReal, ownReal) || within(ownReal, mainReal) || sameFile(mainStat, ownStat))
    return block(
      'same-folder',
      `${main.dir} and ${account.dir} are the same folder, or one is inside the other, so there is nothing to merge and sideby left both unchanged. Make ${main.dir} a real folder of its own first, then run \`sideby merge ${account.ref}\` again.`,
    )
  if (mainStat.dev !== ownStat.dev)
    return block(
      'other-disk',
      `${account.dir} is on another disk than ${main.dir}. sideby merges two folders only when they are on the same disk, so it left both unchanged. Move the folder to the same disk, then run \`sideby merge ${account.ref}\` again.`,
    )
  // WHY: read before anything slow, so what is confirmed and what is merged are the same folders.
  let bad: { code: 'link' | 'unreadable' | 'memory-index'; path: string; why?: string }
  try {
    const scan: LinkScan = new Map()
    const app = removal.appData ? await entryAt(removal.appData) : null
    const ownSettings = await ownSettingsOf(account.dir)
    const lost = await wouldLose(deps, mainReal, scan)
    if (!lost) {
      const about = [
        idOf(ownStat),
        idOf(mainStat),
        app && idOf(app),
        was,
        base.configCleanup.filter((c) => c !== QUOTA),
        ownConfigOf(config, account),
        settingsIn(ownSettings),
      ]
      const fingerprint = createHash('sha256').update(JSON.stringify(about)).digest('hex').slice(0, 32)
      const pass = await foldPass({
        src: account.dir,
        dst: mainReal,
        entries: await entriesOf(account.dir, mainReal),
        account: account.name,
        apply: false,
        seen: deps.seen,
        still: async () => {},
      })
      const own = ownSettings.length ? { ownSettings } : {}
      return {
        plan: { ...base, ...countOf(pass), ...own, fingerprint },
        folders: { own: ownStat, main: mainStat, app, scan },
      }
    }
    bad = { code: 'link', path: lost }
  } catch (err) {
    const stop = err instanceof FoldStop ? err : null
    bad = {
      code: stop?.code === 'link' || stop?.code === 'memory-index' ? stop.code : 'unreadable',
      ...(stop ? { why: stop.message } : {}),
      path: stop?.path ?? (err as NodeJS.ErrnoException).path ?? account.dir,
    }
  }
  const again = `run \`sideby merge ${account.ref}\` again.`
  const say = {
    link: `${bad.path} is a link (a shortcut to another place) or something sideby does not expect there, so it left everything unchanged. Move it somewhere else, or replace it with a real file or folder, then ${again} What it points to is not touched.`,
    'memory-index': `sideby cannot add to a memory index of the main account, so it left everything unchanged: ${bad.why}. Then ${again}`,
    unreadable: bad.why
      ? `sideby left everything unchanged: ${bad.why}. Fix that, then ${again}`
      : `${bad.path} cannot be read, so sideby cannot tell what is in it and left everything unchanged. Make it readable for you, then ${again}`,
  }
  return { plan: { ...base, blocked: { code: bad.code, path: bad.path, message: say[bad.code] } } }
}

/**
 * ADR-0144: the record of one merge, over all its passes and earlier runs. Paths are relative to the Main Account's folder; `from`
 * in `renamed` and `staged` (files that came from another place) is relative to the duplicate. `folder` tells the folder from a
 * later one of the same name; `placed`, `renamed` and `indexes` say what the Main Account got; `repointed` is what
 * sideby's config said before it was pointed at the Main Account, saved before the config is written.
 */
interface MergeRecord {
  version: 1
  at: string
  account: string
  into: string
  dir: string
  folder: string
  status: 'started' | 'stopped' | 'done'
  why?: string
  placed: string[]
  same: string[]
  renamed: Kept[]
  indexes: { path: string; lines: number }[]
  staged: Kept[]
  repointed: RepointedConfig
  configCleanup: string[]
  trashedTo?: string
  appDataTrashedTo?: string
}

/** ADR-0144: what the config said before the first run of a merge changed it, over what a later run found. */
const firstSaid = (first: RepointedConfig, later: RepointedConfig): RepointedConfig => {
  const crossOrganization = first.handoff?.crossOrganization ?? later.handoff?.crossOrganization
  const orders = { ...later.handoff?.orders, ...first.handoff?.orders }
  const handoff = {
    ...(crossOrganization ? { crossOrganization } : {}),
    ...(Object.keys(orders).length ? { orders } : {}),
  }
  return {
    ...later,
    ...first,
    aliases: { ...later.aliases, ...first.aliases },
    ...(Object.keys(handoff).length ? { handoff } : {}),
  }
}

type Dropped = NonNullable<RepointedConfig['dropped']>

const unionOf = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])]
const unionKept = (a: readonly Kept[], b: readonly Kept[]) => [
  ...new Map([...a, ...b].map((x) => [`${x.from}\n${x.to}`, x])).values(),
]

/** ADR-0144: what of `was` the config no longer says, so what a merge that stopped had already changed. */
const without = (was: MergeRepoint, now: MergeRepoint): MergeRepoint => ({
  aliases: was.aliases.filter((x) => !now.aliases.includes(x)),
  ask: was.ask && !now.ask,
  pinned: was.pinned && !now.pinned,
  handoff: was.handoff && !now.handoff,
  crossOrganization: was.crossOrganization && !now.crossOrganization,
})

const any = (r: MergeRepoint) => r.aliases.length > 0 || r.ask || r.pinned || r.handoff || r.crossOrganization

/** ADR-0144: the newest record of this very folder when that merge stopped or was cut off before the folder left. */
async function stoppedBefore(folder: string, suffix: string, id: string): Promise<MergeRecord | null> {
  const last = (await readdir(folder).catch(() => []))
    // WHY: an Account name may itself end like another's record; before the suffix there is only the time.
    .filter((n) => n.endsWith(suffix) && /^[\dTZ-]+$/.test(n.slice(0, -suffix.length)))
    .sort()
    .at(-1)
  if (!last) return null
  try {
    const rec = JSON.parse(await readFile(join(folder, last), 'utf8')) as MergeRecord
    return rec.status !== 'done' && !rec.trashedTo && rec.folder === id ? rec : null
  } catch {
    return null
  }
}

/**
 * ADR-0144: two merges into one Main Account take turns, in any process: both would write its memory indexes and
 * sideby's config. Everything a merge reads must be read after this.
 */
export async function takeMergeLock(stateDir: string): Promise<ReleaseLock> {
  const folder = await ownedFolder(stateDir, ['merges'], { create: true, private: true })
  const release =
    folder &&
    (await takeFileLock(join(folder, 'merge.lock'), {
      staleMs: 60_000,
      beatMs: 5_000,
      wait: { timeoutMs: 30_000, pollMs: 100 },
    }))
  if (release) return release
  throw new MergeError(
    'merge-busy',
    folder
      ? 'Another merge is still running, so nothing was changed. Wait until it is done, then run `sideby merge` again.'
      : `sideby's state folder (${stateDir}) cannot be used, so nothing was changed. Make it a folder only you can write to, then run \`sideby merge\` again.`,
  )
}

/** ADR-0144: what the user confirmed is no longer what the merge would do. */
export const changedSince = (ref: string) =>
  new MergeError(
    'merge-changed',
    `Something changed since you saw the plan (a folder, or what sideby's config names), so nothing was changed. Run \`sideby merge ${ref}\` to see the plan as it is now.`,
  )

/** ADR-0144: how often a merge goes through the folder before it says that files keep changing. */
const MAX_PASSES = 5

/**
 * ADR-0144: does the merge. Until the folder goes to the trash, nothing in it is changed, so a merge that stops
 * anywhere can simply be run again: what already has its place is found there. `settle` goes through the folder until
 * a pass has nothing left to do; it runs before the config changes and again before each thing goes to the trash,
 * and each time the folder must be the same one, with the same login, and idle.
 */
export async function applyMergeAccount(deps: MergeDeps, confirmed?: string): Promise<MergeResult> {
  const { plan, folders } = await planOf(deps)
  if (plan.blocked) throw new MergeError(plan.blocked.code, plan.blocked.message)
  const { account, stateDir } = deps
  await deps.step?.('planned', '')
  if (confirmed !== undefined && plan.fingerprint !== confirmed) throw changedSince(account.ref)
  const main = deps.main!
  const mainReal = (await realpathOrNull(main.dir))!
  const { own, main: mainOwn, scan } = folders!
  const appData = appDataDir(deps.home, account)
  let appOwn = folders!.app
  const same = (now: Stats | null, was: Stats | null) => (was ? Boolean(now && sameFile(now, was)) : !now)
  const now = await Promise.all([account.dir, mainReal, appData].map(entryAt))
  if (![own, mainOwn, appOwn].every((was, i) => same(now[i]!, was))) throw changedSince(account.ref)
  const ownConfig = ownConfigOf(deps.config, account)

  const folder = await ownedFolder(stateDir, ['merges'], { create: true, private: true })
  if (!folder)
    throw new MergeError(
      'merge-incomplete',
      `sideby's state folder (${stateDir}) cannot be used, so nothing was changed. Make it a folder only you can write to, then run \`sideby merge ${account.ref}\` again.`,
    )
  const stamp = deps.now().toISOString().replace(/[:.]/g, '-')
  const suffix = `-${account.family}-${account.name.replace(/[^A-Za-z0-9._-]/g, '-')}.json`
  const id = idOf(own)
  const earlier = await stoppedBefore(folder, suffix, id)
  const recordFile = join(folder, `${stamp}${suffix}`)
  const configNames = async () =>
    repointOf(await repointConfigAccount(deps.configFile, account, main, meaning(deps)))
  const record: MergeRecord = {
    version: 1,
    at: deps.now().toISOString(),
    account: account.ref,
    into: main.ref,
    dir: account.dir,
    folder: id,
    status: 'started',
    placed: earlier?.placed ?? [],
    same: earlier?.same ?? [],
    renamed: earlier?.renamed ?? [],
    staged: earlier?.staged ?? [],
    // WHY: what earlier runs did and the config said before them stays on record, however often a merge stops.
    indexes: earlier?.indexes ?? [],
    repointed: earlier?.repointed ?? { aliases: {} },
    ...(earlier?.appDataTrashedTo ? { appDataTrashedTo: earlier.appDataTrashedTo } : {}),
    configCleanup: [],
  }
  const save = () => writeFileAtomic(recordFile, `${JSON.stringify(record, null, 2)}\n`, 0o600)
  let pass = noPass()
  let last = pass
  let wrote = false
  /** Puts what the pass did on record; one that did not finish counts too. */
  const note = () => {
    record.placed = unionOf(record.placed, pass.placed)
    record.same = unionOf(record.same, pass.same)
    record.renamed = unionKept(record.renamed, pass.renamed)
    record.staged = unionKept(record.staged, pass.staged)
    const lines = new Map(record.indexes.map((x) => [x.path, x.lines]))
    for (const x of pass.indexes) lines.set(x.path, x.lines + (lines.get(x.path) ?? 0))
    record.indexes = [...lines].map(([path, n]) => ({ path, lines: n }))
    last = pass
    pass = noPass()
  }
  /** ADR-0144: what of all this merge set out to change names the Main Account now; the user may have changed some since. */
  const switchedNow = async (): Promise<MergeRepoint> => {
    const config = await loadConfig(deps.configFile)
    const left = without(repointOf(record.repointed), await configNames())
    const aliases = aliasRefs(config.aliases)
    const isMain = (target: string | undefined) => {
      try {
        return target !== undefined && resolveRef(target, deps.accounts, aliases).ref === main.ref
      } catch {
        return false
      }
    }
    return {
      aliases: left.aliases.filter((x) => isMain(aliases[x])),
      ask: left.ask && isMain(config.ask?.account),
      pinned: left.pinned && Boolean(config.display?.pinned?.[main.family]?.includes(main.name)),
      handoff:
        left.handoff && Object.values(config.handoff?.families ?? {}).some((f) => f.order?.some(isMain)),
      crossOrganization: left.crossOrganization && Boolean(config.handoff?.crossOrganization?.some(isMain)),
    }
  }
  const stop = async (reason: string): Promise<never> => {
    const here = await entryAt(account.dir).catch(() => null)
    const there = Boolean(here && sameFile(here, own))
    const all = repointOf(record.repointed)
    const none = repointOf({ aliases: {} })
    const now = await switchedNow().catch(() => (wrote ? all : none))
    const names = await configNames().catch(() => all)
    const switched = any(now)
    const others = all.aliases.filter((x) => !now.aliases.includes(x) && !names.aliases.includes(x))
    const why = [
      reason.replace(/\.$/, ''),
      others.length
        ? `${others.join(', ')} no longer ${others.length === 1 ? 'starts' : 'start'} ${main.ref}`
        : '',
      record.appDataTrashedTo
        ? `Its desktop app data already went to ${record.appDataTrashedTo}; put it back from there if you need it before you merge again`
        : '',
    ]
      .filter(Boolean)
      .join('. ')
    note()
    record.status = 'stopped'
    record.why = why
    await save().catch(() => {})
    const changed = switched
      ? `The short commands and settings sideby changed use ${main.ref}`
      : 'No short command and no setting was changed'
    if (!there)
      throw new MergeError(
        'merge-incomplete-gone',
        `${why}. The folder that was being merged is no longer at ${account.dir}, or cannot be looked at. ${changed}. Find out where that folder went (look in the trash too) before you merge ${account.ref} again.`,
        why,
      )
    throw new MergeError(
      switched ? 'merge-incomplete-switched' : 'merge-incomplete',
      `${why}. ${account.dir} is still there with everything in it. ${changed}. Fix that, then run \`sideby merge ${account.ref} --yes\` again to finish. Until then Usage may count its sessions for both accounts.`,
      why,
    )
  }
  const loginMarks = async () => {
    const files = await Promise.all([main, account].map((a) => stat(claudeJsonOf(a)).catch(() => null)))
    return files.map((st) => (st ? fileMark(st) : '')).join(' ')
  }
  let checkedLogin = ''
  /** ADR-0144: the same two folders and the same login. The sign-in files are read again only when one of them changed. */
  const still = async () => {
    const now = await entryAt(account.dir)
    if (!now?.isDirectory() || !sameFile(now, own))
      await stop(`${account.dir} was replaced by another folder meanwhile`)
    const into = await entryAt(mainReal)
    if ((await realpathOrNull(main.dir)) !== mainReal || !into || !sameFile(into, mainOwn))
      await stop(`${main.dir} was replaced by another folder meanwhile`)
    const marks = await loginMarks()
    if (marks === checkedLogin) return
    const sameLogin = () => deps.stillSameLogin().catch(() => false)
    // WHY: a sign-in file may be read just as it is being written; one more look tells that from another login.
    if (!(await sameLogin()) && !(await new Promise((r) => setTimeout(r, 200)).then(sameLogin)))
      await stop(`${account.ref} no longer uses the same login as ${main.ref}, or its login cannot be read`)
    checkedLogin = marks
  }
  /** ADR-0144: `still`, with the login read again whatever its files say, and the app data as it was. */
  const ready = async () => {
    checkedLogin = ''
    await still()
    const now = await entryAt(appData)
    if (appOwn ? !now?.isDirectory() || !sameFile(now, appOwn) : now)
      await stop(`Its desktop app data (${appData}) was replaced or made meanwhile`)
  }
  const changing = (path?: string) =>
    stop(path ? `${path} keeps changing` : `Files in ${account.dir} or ${main.dir} keep changing`)
  /** Goes through the folder until a pass has nothing left to do; answers the entries it went through. */
  const fold = async (): Promise<string[]> => {
    for (let n = 0; n < MAX_PASSES; n++) {
      await ready()
      const entries = await entriesOf(account.dir, mainReal)
      await foldPass(
        {
          src: account.dir,
          dst: mainReal,
          entries,
          account: account.name,
          apply: true,
          seen: deps.seen,
          still,
          linked: async (rel) => deps.step?.('linked', rel),
        },
        pass,
      )
      note()
      if (last.created) continue
      await save()
      return entries
    }
    return changing()
  }
  /** ADR-0144: nothing that must stay is in what would go, and the config and the folder's own settings are as planned. */
  const nothingLost = async (): Promise<void> => {
    const lost = await wouldLose(deps, mainReal, scan)
    if (lost) await stop(`${lost} is in what would go to the trash, or is found through it`)
    if (wrote && any(await configNames()))
      await stop(`sideby's config was changed meanwhile and names ${account.ref} again`)
    if (ownConfigOf(await loadConfig(deps.configFile), account) !== ownConfig)
      await stop(`The settings of ${account.ref} in sideby's config were changed meanwhile`)
    const added = settingsIn(await ownSettingsOf(account.dir)).filter((x) => !plan.ownSettings?.includes(x))
    if (added.length)
      await stop(
        `${account.dir} got settings of its own meanwhile (${added.join(', ')}), which a merge leaves out`,
      )
  }
  const settle = async (): Promise<void> => {
    let path: string | undefined
    for (let n = 0; n < MAX_PASSES; n++) {
      const entries = await fold()
      await nothingLost()
      // WHY: last of the slow checks, so a session that starts while they run is still met.
      const busy = await inUse(deps)
      if (busy)
        await stop(
          busy.code === 'live-unknown'
            ? `sideby cannot tell whether a session of ${account.ref} is running (${busy.why})`
            : `${busy.why} now; close it first`,
        )
      await deps.step?.('checked', '')
      await ready()
      // WHY: once more, now that it is quick: finding out whether a session runs may have taken seconds.
      await nothingLost()
      const now = await entriesOf(account.dir, mainReal)
      path = await changedSincePass(last)
      if (now.join() === entries.join() && path === undefined) return
    }
    await changing(path)
  }

  try {
    await save()
    await fold()
    await deps.step?.('folded', '')
    await settle()
    await repointConfigAccount(deps.configFile, account, main, meaning(deps), async (was) => {
      if (any(without(repointOf(was), plan.repoint)))
        await stop(`sideby's config was changed meanwhile and names ${account.ref} in more places`)
      record.repointed = firstSaid(record.repointed, was)
      await save()
    })
    wrote = true
    await deps.step?.('switched', '')
    await settle()
    if (plan.appData) {
      const gone = await deps.trash(plan.appData)
      if (!gone.ok)
        await stop(`Its desktop app data (${plan.appData}) could not be moved to the trash: ${gone.why}`)
      else record.appDataTrashedTo = gone.to
      appOwn = null
      await save()
      await deps.step?.('switched', 'app-data')
      await settle()
    }
    const gone = await deps.trash(account.dir)
    if (!gone.ok) await stop(`${account.dir} could not be moved to the trash: ${gone.why}`)
    else record.trashedTo = gone.to
  } catch (err) {
    if (err instanceof MergeError) throw err
    await stop((err as Error).message)
  }
  // WHY: the folder is gone, so nothing after this may fail the merge: there is no Account left to run it for again.
  record.status = 'done'
  // WHY: an Account made here again since then is a new one: its settings and readings are not this merge's to clean.
  const gone = async () => !(await entryAt(account.dir).catch(() => own))
  const dropped = await dropConfigAccount(
    deps.configFile,
    account,
    async (config) => ownConfigOf(config, account) === ownConfig && (await gone()),
  ).catch(() => ({}) as Dropped)
  if (Object.keys(dropped).length) record.repointed.dropped = dropped
  if (dropped.accounts || dropped.hidden) record.configCleanup.push('display')
  if (dropped.settings) record.configCleanup.push(`accounts.${account.ref}`)
  const caches = await quotaCaches(stateDir, account)
  for (const f of caches) if (await gone()) await unlink(f).catch(() => {})
  if (caches.length && !(await quotaCaches(stateDir, account)).length) record.configCleanup.push(QUOTA)
  const notCleaned = plan.configCleanup.filter((x) => !record.configCleanup.includes(x))
  const left = `accounts.${account.ref}`
  const config = await loadConfig(deps.configFile).catch(() => null)
  if (config?.accounts?.[account.ref] && !notCleaned.includes(left) && (await gone())) notCleaned.push(left)
  await save().catch(() => notCleaned.push('record'))

  return {
    ref: account.ref,
    family: account.family,
    name: account.name,
    dir: account.dir,
    into: main.ref,
    sessions: last.placed.filter(isSession).length,
    sessionsThere: last.same.filter(isSession).length,
    moved: last.placed.length,
    renamed: last.renamed,
    same: last.same.length,
    memory: countOf(last).memory,
    repointed: await switchedNow().catch(() => repointOf(record.repointed)),
    configCleanup: record.configCleanup,
    ...(notCleaned.length ? { notCleaned } : {}),
    ...(plan.ownSettings ? { ownSettings: plan.ownSettings } : {}),
    trashedTo: record.trashedTo!,
    ...(record.appDataTrashedTo ? { appDataTrashedTo: record.appDataTrashedTo } : {}),
    record: recordFile,
    ...(earlier ? { resumed: true } : {}),
  }
}
