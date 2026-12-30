// WHY: ADR-0163, spec §3.64 item 23. What a side question can take beside the record, by the session it is about: the text of
// a skill its Host offers there, and the files of its checkout. Only reads; no `git`, no link followed, and nothing of an
// Account's folder or sideby's own.
import { lstat, opendir, realpath } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { skillHostOf } from '../families/skill-hosts.ts'
import type { Runtime } from '../runtime.ts'
import { UserError } from './errors.ts'
import { readRegularFile } from './fs-safe.ts'
import { skillCalls } from './history.ts'
import { shellQuote } from './leaf-util.ts'
import { isInside } from './live-sessions-procs.ts'
import { expandUserPath } from './paths.ts'
import { fitMethod, type PromptMethod } from './sidechat-excerpt.ts'
import {
  isPlainPath,
  MAX_IMAGE_BYTES,
  MAX_NAME,
  MAX_PATH,
  pathFits,
  pathId,
  type SideFile,
  SideFiles,
} from './sidechat-files.ts'
import type { ListedSkill } from './skill-list.ts'
import { checkoutOf } from './skill-scopes.ts'

/** ADR-0163: the session asked about: its Account, and the folder it works in where sideby knows it. */
export interface SidePlace {
  account: string
  family: string
  cwd?: string
}

export const MAX_SKILLS = 1
const SKILL_BYTES = 512 * 1024
const HINT_CHARS = 200
const CALLS_MS = 300

const fail = (code: string, message: string, command?: string): UserError =>
  Object.assign(new UserError(message, { code }), command ? { command } : {})

export interface SideSkill {
  name: string
  /** ADR-0163: what the user types for it in that Host, as the menu shows it. */
  call: string
  hint?: string
  hintFrom?: 'file' | 'description'
  project?: true
}

export interface SideSkills {
  known: boolean
  skills: SideSkill[]
}

interface Offered {
  known: boolean
  /** ADR-0163: `folder` is the copy that describes the skill, the only one whose text may be taken. */
  rows: { skill: ListedSkill; call: string; folder: string; project: boolean }[]
  /** ADR-0163: skills whose SKILL.md is a link: not read, so not offered. */
  linked: string[]
}

/** ADR-0163: only what that Host offers its user there: not what is turned off, and not what only its AI can use. */
async function offered(rt: Runtime, at: SidePlace): Promise<Offered> {
  const account = (await rt.accounts()).find((a) => a.ref === at.account)
  if (!account) return { known: false, rows: [], linked: [] }
  const { home } = rt.paths
  const dir = at.cwd ?? home
  const list = await rt.skillList({ dir, account: at.account, all: true, noLinks: true })
  const own = skillHostOf(at.family)?.user({ home, account: account.dir }) ?? []
  const of = (skill: ListedSkill) => skill.families[at.family]
  return {
    known: list.families.some((f) => f.id === at.family && f.known),
    rows: list.skills.flatMap((skill) => {
      const h = of(skill)
      if (!h?.invocation || h.state === 'off' || h.state === 'missing') return []
      const folder = expandUserPath(skill.origins[0]!, home) ?? skill.origins[0]!
      return [{ skill, call: h.invocation, folder, project: !own.includes(dirname(folder)) }]
    }),
    linked: list.skills.filter((s) => of(s)?.why === 'link').map((s) => s.name),
  }
}

async function scores(rt: Runtime, names: readonly string[]): Promise<Record<string, { score: number }>> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), CALLS_MS)
  })
  const counted = await Promise.race([skillCalls(rt, names).catch(() => undefined), late])
  clearTimeout(timer)
  return counted?.calls ?? {}
}

/** ADR-0163: the skills to choose from for a question about this session, the ones it calls most first. */
export async function sideSkills(rt: Runtime, at: SidePlace): Promise<SideSkills> {
  const { known, rows } = await offered(rt, at)
  const used = rows.length
    ? await scores(
        rt,
        rows.map((r) => r.skill.name),
      )
    : {}
  const score = (r: (typeof rows)[number]) => used[r.skill.name]?.score ?? 0
  return {
    known,
    skills: rows
      .toSorted((a, b) => score(b) - score(a))
      .map(({ skill, call, project }) => {
        const hint = [...(skill.hint ?? '')]
        const short = hint.length > HINT_CHARS ? `${hint.slice(0, HINT_CHARS - 1).join('')}…` : skill.hint
        return {
          name: skill.name,
          call,
          ...(short ? { hint: short, hintFrom: skill.hintFrom } : {}),
          ...(project ? { project: true as const } : {}),
        }
      }),
  }
}

/** ADR-0163: what stands after the header; its settings are for a Host that runs the skill. */
function bodyOf(text: string): string {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const end =
    lines[0]?.trimEnd() === '---' ? lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(l)) : -1
  return end < 0 ? text : lines.slice(end + 1).join('\n')
}

/** ADR-0163: the skill of that name as it goes into the prompt, and whether only its beginning fit. */
export async function skillMethod(
  rt: Runtime,
  at: SidePlace,
  name: string,
): Promise<PromptMethod & { cut: boolean }> {
  const unreadable = (why: string) =>
    fail(
      'skill-unreadable',
      `sideby did not read the skill "${name}": ${why}. Ask without it, or choose another skill`,
    )
  const { rows, linked } = await offered(rt, at)
  const row = rows.find((r) => r.skill.name === name)
  if (!row && linked.includes(name)) throw unreadable('its SKILL.md is a link')
  if (!row) {
    const command = `sideby skills list --account ${at.account} --dir ${shellQuote(at.cwd ?? rt.paths.home)}`
    const shown = [...name.replace(/[\p{Cc}\p{Cf}]/gu, ' ')].slice(0, 80).join('')
    throw fail(
      'skill-gone',
      `The session has no skill "${shown}" that you can call there; choose one of \`${command}\`, or ask without it`,
      command,
    )
  }
  // WHY: ADR-0163: a skill's folder is often a link the user made; its SKILL.md in place of a link could name a login.
  const real = await realpath(row.folder).catch(() => undefined)
  const r = real
    ? await readRegularFile(join(real, 'SKILL.md'), { maxBytes: SKILL_BYTES, encoding: 'utf8' })
    : undefined
  if (!r?.ok)
    throw unreadable(
      r?.reason === 'symlink'
        ? 'its SKILL.md is a link'
        : r?.reason === 'too-large'
          ? 'its SKILL.md is over 512 KB'
          : 'its SKILL.md is not a file it can open',
    )
  const { text, cut } = fitMethod(bodyOf(r.data))
  if (!text || r.data.includes('\0')) throw unreadable('its SKILL.md has no text')
  return { name, text, cut }
}

const MAX_WALKED = 20_000
const MAX_FOUND = 20
const WALK_MS = 1_000
const WALK_FRESH_MS = 30_000
const MAX_ROOTS = 8
const SKIPPED = new Set(
  'node_modules dist build out target coverage vendor __pycache__ venv pods deriveddata'.split(' '),
)
const KEYS =
  /^(?:id_(?:rsa|dsa|ecdsa|ed25519)(?:[._-].*)?|auth\.json|credentials.*|secrets\..*|\.env.*|.*\.(?:pem|key|p12|pfx|env))$/i

const skipped = (folder: string) => folder.startsWith('.') || SKIPPED.has(folder.toLowerCase())

interface FileRoot {
  root: string
  /** ADR-0163: real paths nobody is given a file from. */
  closed: string[]
}

async function fileRoot(rt: Runtime, at: SidePlace): Promise<FileRoot> {
  const none = (why: string) =>
    fail('no-folder', `The files of this session cannot be listed: ${why}. Add a file by itself instead`)
  const real = at.cwd && (await realpath(at.cwd).catch(() => undefined))
  if (!real || !(await lstat(real).catch(() => undefined))?.isDirectory())
    throw none('its folder is not known or not there any more')
  const realOr = (p: string) => realpath(p).catch(() => p)
  const home = await realOr(rt.paths.home)
  const closed = await Promise.all(
    [...(await rt.accounts()).map((a) => a.dir), rt.paths.stateDir, rt.paths.configDir].map(realOr),
  )
  const within = (dir: string, path: string) => dir === path || isInside(dir, path)
  const open = (dir: string) => !within(dir, home) && !closed.some((c) => within(c, dir))
  if (!open(real)) throw none('it works in your home folder, or in a folder that holds logins')
  const checkout = await checkoutOf(real)
  return { root: checkout && open(checkout) ? checkout : real, closed }
}

interface Walked {
  files: { path: string; size: number; at: number }[]
  more: boolean
}

/** ADR-0163: `found` fills up as it goes, so what is there when the time is over is the answer. */
async function search({ root, closed }: FileRoot, found: Walked, over: () => boolean): Promise<void> {
  let left = MAX_WALKED
  const dirs = ['']
  let ended = false
  const stop = () => {
    if (over()) ended = true
    if (ended) found.more = true
    return ended
  }
  const list = async (dir: string): Promise<string[]> => {
    const files: string[] = []
    for await (const e of await opendir(join(root, dir), { bufferSize: 256 })) {
      if (left <= 0) ended = true
      if (stop()) break
      left--
      const path = dir ? `${dir}/${e.name}` : e.name
      if (e.isDirectory()) {
        if (!skipped(e.name) && !closed.includes(join(root, path))) dirs.push(path)
      } else if (e.isFile() && !e.name.startsWith('.') && !KEYS.test(e.name) && isPlainPath(path)) {
        if (pathFits(path)) files.push(path)
        else found.more = true
      }
    }
    return files
  }
  while (dirs.length && !stop()) {
    const read = await Promise.all(dirs.splice(0, 32).map((d) => list(d).catch(() => [])))
    const names = read.flat()
    for (let i = 0; i < names.length && !over(); i += 256) {
      const part = names.slice(i, i + 256)
      const stats = await Promise.all(part.map((p) => lstat(join(root, p)).catch(() => undefined)))
      for (const [k, st] of stats.entries())
        if (st?.isFile() && st.size <= MAX_IMAGE_BYTES)
          found.files.push({ path: part[k]!, size: st.size, at: st.mtimeMs })
    }
    stop()
  }
}

async function walk(r: FileRoot): Promise<Walked> {
  const found: Walked = { files: [], more: false }
  const until = performance.now() + WALK_MS
  let timer: NodeJS.Timeout | undefined
  // WHY: a disk that does not answer never gets to the next look at the clock.
  const late = new Promise<true>((resolve) => {
    timer = setTimeout(() => resolve(true), WALK_MS)
  })
  const cut = await Promise.race([search(r, found, () => performance.now() > until), late])
  clearTimeout(timer)
  return { files: [...found.files], more: found.more || cut === true }
}

const walks = new Map<string, { at: number; got: Promise<Walked> }>()

/** ADR-0163: the user types letter by letter, so one walk answers for a while. */
function walked(r: FileRoot): Promise<Walked> {
  const key = [r.root, ...r.closed].join('\0')
  const hit = walks.get(key)
  if (hit && Date.now() - hit.at < WALK_FRESH_MS) return hit.got
  const got = walk(r)
  walks.delete(key)
  walks.set(key, { at: Date.now(), got })
  if (walks.size > MAX_ROOTS) walks.delete(walks.keys().next().value!)
  return got
}

/** ADR-0163: by the file's name, then by its path; of equals the one changed last first. */
export function matchFiles(files: Walked['files'], q: string): Walked['files'] {
  // WHY: macOS can give a name in decomposed letters, which no keyboard types.
  const plain = (s: string) => s.normalize('NFC').toLowerCase()
  const words = plain(q).split(/\s+/).filter(Boolean)
  const rank = (path: string): number => {
    const [all, name] = [plain(path), plain(basename(path))]
    if (words.every((w) => name.includes(w))) return name.startsWith(words[0] ?? '') ? 0 : 1
    return words.every((w) => all.includes(w)) ? 2 : 3
  }
  return files
    .map((f) => ({ f, rank: rank(f.path) }))
    .filter((x) => x.rank < 3)
    .sort((a, b) => a.rank - b.rank || b.f.at - a.f.at)
    .map((x) => x.f)
}

export interface SideProjectFiles {
  files: { path: string; size: number }[]
  more?: true
}

export async function sideFiles(rt: Runtime, at: SidePlace, q = ''): Promise<SideProjectFiles> {
  const { files, more } = await walked(await fileRoot(rt, at))
  return {
    files: matchFiles(files, q.slice(0, 200))
      .slice(0, MAX_FOUND)
      .map(({ path, size }) => ({ path, size })),
    ...(more ? { more: true as const } : {}),
  }
}

/** ADR-0163: a file as `sideFiles` names it, looked at again by the same rules and copied for a question. */
export async function takeProjectFile(rt: Runtime, at: SidePlace, name: string): Promise<SideFile> {
  const { root, closed } = await fileRoot(rt, at)
  const gone = () =>
    fail('file-gone', 'This is not a file of the project any more; choose another, or add it by itself')
  if (!isPlainPath(name)) throw gone()
  if (!pathFits(name))
    throw fail(
      'path-too-long',
      `sideby takes a file from the list when its name has at most ${MAX_NAME} characters and its path in the project ${MAX_PATH}. Add this one by itself`,
    )
  const path = join(root, name)
  if (KEYS.test(basename(name)) || closed.some((c) => c === path || isInside(c, path)))
    throw fail(
      'file-private',
      'This file looks like it holds keys, so sideby does not take it from the list. Add it by itself if you mean to',
    )
  const real = await realpath(path).catch(() => undefined)
  const folders = name.split('/').slice(0, -1)
  if (!real || relative(root, real) !== name || folders.some(skipped) || basename(name).startsWith('.'))
    throw gone()
  return new SideFiles(rt.paths.stateDir).take(pathId(name), path, name, { under: root })
}
