// ADR-0135, spec §3.61: the skills a session can use, Host by Host, each with a one-line hint and the text that calls
// it. Read-only and bounded: the folders in `families/skill-hosts.ts`, one level deep, only the frontmatter of each
// SKILL.md, the `exclude` list of the files the Host itself reads, and one optional hint file any tool may write
// (`<config dir>/skill-hints.json`). No network, no Host started, nothing written. One bad skill never ends the list.
import { type Dirent, constants as FS } from 'node:fs'
import { lstat, open, readdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { type SkillHostRow, type SkillPlaces, skillHostOf } from '../families/skill-hosts.ts'
import { UserError } from './errors.ts'
import { openRegularFile } from './fs-safe.ts'
import { isPlainObject } from './leaf-util.ts'
import { tildify } from './paths.ts'
import { hostModes, SKILL_DELIVERIES } from './skill-delivery.ts'
import { checkoutOf, type SessionSkills, SKILL_NAME } from './skill-scopes.ts'
import {
  HINT_WORKFLOW,
  offeredWorkflows,
  type SkillWorkflow,
  type SkillWorkflowRow,
  workflowRow,
} from './skill-workflows.ts'

export const SKILL_HINT_FILE = 'skill-hints.json'

const HEAD_BYTES = 64 * 1024
const HINT_FILE_BYTES = 1024 * 1024
const EXCLUDE_BYTES = 256 * 1024
const MAX_PER_FOLDER = 1000
const MAX_TEXT = 400
const MAX_SCENE = 60
const MAX_FLOW = { branches: 20, steps: 30, nodes: 40, scenes: 200, skills: 60 }
const MAX_UP = 40

export interface SkillFront {
  front: boolean
  name?: string
  description?: string
  manual: boolean
  aiOnly: boolean
}

const oneLine = (s: string, max = MAX_TEXT) => {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this removes.
  const flat = s.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat
}

function scalar(raw: string): string {
  const v = raw.trim()
  if (v.startsWith('"')) {
    const m = /^"((?:[^"\\]|\\.)*)"/s.exec(v)
    if (!m) return v.slice(1)
    try {
      return String(JSON.parse(`"${m[1]!.replace(/[\n\t]/g, ' ')}"`))
    } catch {
      return m[1]!.replace(/\\(.)/g, '$1')
    }
  }
  if (v.startsWith("'")) return (/^'((?:[^']|'')*)'/s.exec(v)?.[1] ?? v.slice(1)).replace(/''/g, "'")
  return v.replace(/(^|\s)#.*$/s, '').trim()
}

/**
 * ADR-0135: the few top-level keys the list needs, from the YAML forms skills use: plain, quoted, folded or literal
 * blocks, and values continued on indented lines. Anything else in the block is skipped, never an error.
 */
export function parseSkillFront(text: string): SkillFront {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (lines[0]?.trimEnd() !== '---') return { front: false, manual: false, aiOnly: false }
  const end = lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(l))
  const body = lines.slice(1, end < 0 ? undefined : end)
  const values = new Map<string, string>()
  for (let i = 0; i < body.length; i++) {
    const m = /^([A-Za-z][\w-]*):(?:\s+(.*))?$/.exec(body[i]!)
    if (!m) continue
    const more: string[] = []
    while (i + 1 < body.length && (/^\s+\S/.test(body[i + 1]!) || !body[i + 1]!.trim())) more.push(body[++i]!)
    const first = (m[2] ?? '').trim()
    values.set(
      m[1]!,
      /^[>|][+-]?\d?[+-]?\s*(#.*)?$/.test(first)
        ? more.map((l) => l.trim()).join(' ')
        : scalar([first, ...more.map((l) => l.trim())].filter(Boolean).join(' ')),
    )
  }
  const text1 = (k: string, max?: number) => oneLine(values.get(k) ?? '', max)
  const name = text1('name', 200)
  const description = text1('description')
  return {
    front: end > 0,
    ...(name ? { name } : {}),
    ...(description ? { description } : {}),
    manual: /^true$/i.test(text1('disable-model-invocation')),
    aiOnly: /^false$/i.test(text1('user-invocable')),
  }
}

/** ADR-0135: the moments of a session sideby can tell apart; a hint file ties a skill to them by these names. */
export const SKILL_MOMENTS = ['returned', 'turn-finished', 'new-session'] as const
export type SkillMoment = (typeof SKILL_MOMENTS)[number]

/** ADR-0135: one skill's entry in the hint file. */
export interface SkillHint {
  when?: string
  say?: string
  note?: string
  installedAt?: string
  scene?: string
  moments?: SkillMoment[]
}

export interface SkillFlowNode {
  label: string
  scene?: string
  skills: string[]
}

export interface SkillFlowBranch {
  branch: string
  steps: { step: number; nodes: SkillFlowNode[] }[]
}

export interface SkillScene {
  name: string
  skills: string[]
  note?: string
}

/** ADR-0135: how the user works, in display order; a key is absent when it holds nothing. */
export interface SkillGuide {
  flowIntro?: string
  flow?: SkillFlowBranch[]
  scenes?: SkillScene[]
}

export interface SkillHints extends SkillGuide {
  flowName?: string
  state: 'missing' | 'read' | 'invalid'
  skills: Map<string, SkillHint>
  problem?: string
}

const text = (v: unknown, max?: number) => (typeof v === 'string' ? oneLine(v, max) : '')
const items = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max).filter(isPlainObject) : [])

function parseGuide(j: Record<string, unknown>): SkillGuide {
  const names = (v: unknown) =>
    Array.isArray(v)
      ? [...new Set(v.filter((x): x is string => typeof x === 'string' && SKILL_NAME.test(x)))].slice(
          0,
          MAX_FLOW.skills,
        )
      : []
  const flow = items(j.flow, MAX_FLOW.branches).map((b) => ({
    branch: text(b.branch, MAX_SCENE),
    steps: items(b.steps, MAX_FLOW.steps).map((s, i) => ({
      step: typeof s.step === 'number' && Number.isFinite(s.step) ? s.step : i + 1,
      nodes: items(s.nodes, MAX_FLOW.nodes).flatMap((n): SkillFlowNode[] => {
        const [label, scene] = [text(n.label, MAX_SCENE), text(n.scene, MAX_SCENE)]
        return label ? [{ label, ...(scene ? { scene } : {}), skills: names(n.skills) }] : []
      }),
    })),
  }))
  const scenes = items(j.scenes, MAX_FLOW.scenes).flatMap((s): SkillScene[] => {
    const [name, note] = [text(s.name, MAX_SCENE), text(s.note)]
    return name ? [{ name, skills: names(s.skills), ...(note ? { note } : {}) }] : []
  })
  const flowIntro = text(j.flowIntro)
  return { ...(flowIntro ? { flowIntro } : {}), flow, scenes }
}

/** ADR-0135: the guide with only the skills in `found` (a folder's name counts for its skill), and nothing left empty. */
export function guideOf(g: SkillGuide, found: ReadonlyMap<string, string>): SkillGuide {
  const named = <T extends { skills: string[] }>(x: T): T => ({
    ...x,
    skills: [...new Set(x.skills.flatMap((n) => found.get(n) ?? []))],
  })
  const some = (x: { skills: string[] }) => x.skills.length > 0
  const flow = (g.flow ?? [])
    .map((b) => ({
      ...b,
      steps: b.steps
        .map((s) => ({ ...s, nodes: s.nodes.map(named).filter(some) }))
        .filter((s) => s.nodes.length),
    }))
    .filter((b) => b.steps.length)
  const scenes = (g.scenes ?? []).map(named).filter(some)
  return {
    ...(flow.length ? { flow, ...(g.flowIntro ? { flowIntro: g.flowIntro } : {}) } : {}),
    ...(scenes.length ? { scenes } : {}),
  }
}

/**
 * ADR-0135: the hint file's text, checked key by key. Unknown keys and values of another type are skipped; a file that
 * is not JSON, is not `schemaVersion: 1` or has no `skills` object gives no hints and one problem.
 */
export function parseSkillHints(text: string): SkillHints {
  const bad = (why: string): SkillHints => ({ state: 'invalid', skills: new Map(), problem: why })
  let j: unknown
  try {
    j = JSON.parse(text)
  } catch {
    return bad('it is not valid JSON')
  }
  if (!isPlainObject(j)) return bad('it is not a JSON object')
  if (j.schemaVersion !== 1) return bad('its schemaVersion is not 1')
  if (!isPlainObject(j.skills)) return bad('it has no "skills" object')
  const skills = new Map<string, SkillHint>()
  for (const [name, v] of Object.entries(j.skills)) {
    if (!SKILL_NAME.test(name) || !isPlainObject(v)) continue
    const hint: SkillHint = {}
    for (const k of ['when', 'say', 'note'] as const) {
      const s = typeof v[k] === 'string' ? oneLine(v[k]) : ''
      if (s) hint[k] = s
    }
    const at = v.installedAt
    if (typeof at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(at) && Number.isFinite(Date.parse(at)))
      hint.installedAt = at
    const scene = typeof v.scene === 'string' ? oneLine(v.scene, MAX_SCENE) : ''
    if (scene) hint.scene = scene
    const moments = Array.isArray(v.moments)
      ? SKILL_MOMENTS.filter((m) => (v.moments as unknown[]).includes(m))
      : []
    if (moments.length) hint.moments = moments
    skills.set(name, hint)
  }
  const flowName = typeof j.flowName === 'string' ? oneLine(j.flowName, MAX_SCENE) : ''
  return { state: 'read', skills, ...(flowName ? { flowName } : {}), ...parseGuide(j) }
}

/** WHY: a folder may hold anything, a FIFO included: the first `max` bytes of a regular file, links followed unless `noLink`; `size` is the whole file's. */
async function readHead(path: string, max: number, noLink = false): Promise<{ text: string; size: number }> {
  const own = noLink ? await openRegularFile(path) : undefined
  if (own && !own.ok) throw own.error ?? Object.assign(new Error('not a file'), { code: 'EINVAL' })
  const fh = own?.handle ?? (await open(path, FS.O_RDONLY | (FS.O_NONBLOCK ?? 0)))
  try {
    const st = await fh.stat()
    if (!st.isFile()) throw Object.assign(new Error('not a file'), { code: 'EINVAL' })
    const buf = Buffer.alloc(Math.min(max, st.size))
    let n = 0
    while (n < buf.length) {
      const { bytesRead } = await fh.read(buf, n, buf.length - n, n)
      if (!bytesRead) break
      n += bytesRead
    }
    return { text: buf.toString('utf8', 0, n), size: st.size }
  } finally {
    await fh.close()
  }
}

const codeOf = (err: unknown) => (err as NodeJS.ErrnoException).code ?? 'error'
const gone = (err: unknown) => ['ENOENT', 'ENOTDIR'].includes(codeOf(err))

export async function readSkillHints(file: string): Promise<SkillHints> {
  const bad = (problem: string): SkillHints => ({ state: 'invalid', skills: new Map(), problem })
  try {
    const { text, size } = await readHead(file, HINT_FILE_BYTES)
    return size > HINT_FILE_BYTES ? bad('it is larger than 1 MB') : parseSkillHints(text)
  } catch (err) {
    return gone(err) ? { state: 'missing', skills: new Map() } : bad(`it could not be read (${codeOf(err)})`)
  }
}

const WORKFLOW_FILE = /^([a-z0-9][a-z0-9-]{0,39})\.json$/
const MAX_WORKFLOWS = 50

/** ADR-0141: the user's own workflows, one file each, by file name; a bad one is told and skipped. */
async function readWorkflows(dir: string, show: (p: string) => string, problems: string[]) {
  const names = await readdir(dir).catch((err) => {
    if (!gone(err)) problems.push(`${show(dir)} could not be read (${codeOf(err)})`)
    return [] as string[]
  })
  const files = names.filter((n) => WORKFLOW_FILE.test(n)).sort()
  const all = await Promise.all(
    files.slice(0, MAX_WORKFLOWS).map(async (file): Promise<SkillWorkflow | null> => {
      const bad = (why: string) => {
        problems.push(`${show(join(dir, file))} is not used: ${why}. Fix it or delete it`)
        return null
      }
      try {
        const { text: raw, size } = await readHead(join(dir, file), HINT_FILE_BYTES)
        if (size > HINT_FILE_BYTES) return bad('it is larger than 1 MB')
        const j: unknown = JSON.parse(raw)
        if (!isPlainObject(j) || j.schemaVersion !== 1) return bad('its schemaVersion is not 1')
        const { flow = [], flowIntro } = parseGuide(j)
        if (!flow.length) return bad('it has no "flow"')
        const id = WORKFLOW_FILE.exec(file)![1]!
        if (id === HINT_WORKFLOW)
          return bad(`"${id}" stands for the "flow" of skill-hints.json; give the file another name`)
        if (id === 'auto') return bad('"auto" stands for the one sideby picks; give the file another name')
        return {
          id,
          name: text(j.name, MAX_SCENE) || id,
          own: true,
          flow,
          ...(flowIntro ? { flowIntro } : {}),
        }
      } catch (err) {
        return bad(
          err instanceof SyntaxError ? 'it is not valid JSON' : `it could not be read (${codeOf(err)})`,
        )
      }
    }),
  )
  return all.filter((w): w is SkillWorkflow => w !== null)
}

interface Found extends SkillFront {
  folder: string
  call: string
  path: string
  real: string
  installedAt?: string
  /** ADR-0163: with `noLinks`: its SKILL.md is a link, so nothing of it was read. */
  linked?: true
}

function reader(problems: string[], home: string, noLinks = false) {
  const roots = new Map<string, Promise<Found[]>>()
  const files = new Map<string, Promise<{ front: SkillFront; installedAt?: string }>>()

  async function readSkill(real: string, path: string) {
    let front: SkillFront = { front: false, manual: false, aiOnly: false }
    try {
      front = parseSkillFront((await readHead(join(real, 'SKILL.md'), HEAD_BYTES, noLinks)).text)
      if (!front.front)
        problems.push(
          `${tildify(path, home)}/SKILL.md has no complete "---" header, so it shows without a hint`,
        )
    } catch (err) {
      problems.push(`${tildify(path, home)}/SKILL.md could not be read (${codeOf(err)})`)
    }
    const st = await stat(real).catch(() => null)
    const ms = st ? st.birthtimeMs || st.mtimeMs : 0
    return { front, ...(ms > 0 ? { installedAt: new Date(ms).toISOString() } : {}) }
  }

  async function scan(root: string): Promise<Found[]> {
    let entries: Dirent[]
    try {
      entries = await readdir(root, { withFileTypes: true })
    } catch (err) {
      if (!gone(err)) problems.push(`${tildify(root, home)} could not be read (${codeOf(err)})`)
      return []
    }
    const named = entries
      .filter((e) => SKILL_NAME.test(e.name) && (e.isDirectory() || e.isSymbolicLink()))
      .sort((a, b) => (a.name < b.name ? -1 : 1))
    if (named.length > MAX_PER_FOLDER)
      problems.push(`${tildify(root, home)} holds over ${MAX_PER_FOLDER} folders; the rest are not shown`)
    const found = await Promise.all(
      named.slice(0, MAX_PER_FOLDER).map(async (e): Promise<Found | null> => {
        const path = join(root, e.name)
        let linked = false
        try {
          const st = await (noLinks ? lstat : stat)(join(path, 'SKILL.md'))
          linked = st.isSymbolicLink()
          if (!linked && !st.isFile()) return null
        } catch (err) {
          if (gone(err)) return null
        }
        const real = await realpath(path).catch(() => null)
        if (!real) return null
        if (linked)
          return {
            front: false,
            manual: false,
            aiOnly: false,
            folder: e.name,
            call: e.name,
            path,
            real,
            linked: true,
          }
        let file = files.get(real)
        if (!file) {
          file = readSkill(real, path)
          files.set(real, file)
        }
        const { front, installedAt } = await file
        return {
          ...front,
          folder: e.name,
          call: front.name && SKILL_NAME.test(front.name) ? front.name : e.name,
          path,
          real,
          ...(installedAt ? { installedAt } : {}),
        }
      }),
    )
    return found.filter((f): f is Found => f !== null)
  }

  return (root: string) => {
    let p = roots.get(root)
    if (!p) {
      p = scan(root)
      roots.set(root, p)
    }
    return p
  }
}

/** ADR-0135: the names an `exclude` file turns off. A missing file turns off none; a broken one is what the Host ignores. */
async function readExclude(file: string): Promise<string[]> {
  try {
    const { text, size } = await readHead(file, EXCLUDE_BYTES)
    const j: unknown = size > EXCLUDE_BYTES ? null : JSON.parse(text)
    const ex = isPlainObject(j) ? j.exclude : null
    return Array.isArray(ex) ? ex.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** ADR-0135: the session's folder and every folder above it up to its checkout's root; outside a checkout only the folder. */
async function foldersUp(folder: string): Promise<{ checkout?: string; dirs: string[] }> {
  const real = await realpath(folder).catch(() => folder)
  const checkout = await checkoutOf(real)
  if (!checkout) return { dirs: [real] }
  const dirs: string[] = []
  for (let d = real; dirs.length < MAX_UP; d = dirname(d)) {
    dirs.push(d)
    if (d === checkout || dirname(d) === d) break
  }
  return { checkout, dirs: dirs.includes(checkout) ? dirs : [...dirs, checkout] }
}

/**
 * ADR-0135: how one Host treats one skill in the folder. `listed`: as usual; `name-only`: listed without its
 * description; `on-demand`: the AI does not see it, a user still calls it; `off`: turned off there; `missing`: this
 * Host does not load it.
 */
export type SkillState = 'listed' | 'name-only' | 'on-demand' | 'off' | 'missing'

/** ADR-0135: why a skill is not listed as usual: not in a folder the Host reads, no header or description, a Skill Scope, `repoSkills`, the Host's own `exclude`, or (ADR-0143) config `manualSkills`. */
export type SkillWhy = 'folders' | 'header' | 'scope' | 'repo' | 'excluded' | 'manual'

/** ADR-0143: whether config `manualSkills` names a skill: by what the lists call it, or by its folder. */
const namedIn = (names: ReadonlySet<string>, f: { call: string; folder: string }) =>
  names.has(f.call) || names.has(f.folder)

/**
 * ADR-0143: the folder names of the skills in `names` that a Family loads in `dir`, sorted. Claude Code 2.1.358 takes
 * `skillOverrides` by folder name only, so a skill named otherwise in its header is looked up; one not there is left out.
 */
export async function skillFoldersNamed(
  family: string,
  names: readonly string[],
  o: SkillPlaces & { dir: string; noLinks?: boolean },
): Promise<string[]> {
  const row = skillHostOf(family)
  if (!row || !names.length) return []
  const { dirs } = await foldersUp(o.dir)
  const roots = [...row.user(o), ...dirs.flatMap((d) => row.project.map((p) => join(d, p)))]
  const found = await Promise.all([...new Set(roots)].map(reader([], o.home, o.noLinks)))
  const wanted = new Set(names)
  return [
    ...new Set(
      found
        .flat()
        .filter((f) => namedIn(wanted, f))
        .map((f) => f.folder),
    ),
  ].sort()
}

export interface SkillInHost {
  state: SkillState
  /** ADR-0163: `link` only with `noLinks`: its SKILL.md is a link, so whether the Host loads it was not looked up. */
  why?: SkillWhy | 'link'
  /** ADR-0135: what the user types there; absent when typing it would do nothing. */
  invocation?: string
  say?: string
  /** The Host leaves it to the user to call it (`disable-model-invocation`), where the Host follows that key. */
  manual?: true
  /** ADR-0143: for a manual skill this Host loads, whether its AI really does not see it. */
  hides?: boolean
}

export interface ListedSkill {
  name: string
  hint?: string
  hintFrom?: 'file' | 'description'
  /** ADR-0139: the skill's own description, only where `hint` is the hint file's line. */
  description?: string
  say?: string
  note?: string
  installedAt?: string
  /** ADR-0135: whether the hint file gives that day, or only the date of the folder is known. */
  installedFrom?: 'file' | 'folder'
  scene?: string
  moments?: SkillMoment[]
  manual: boolean
  /** ADR-0143: only the user calls it: its SKILL.md says so (`own`, which wins), or config `manualSkills` does. */
  manualBy?: 'own' | 'user'
  aiOnly: boolean
  inProject: boolean
  /** ADR-0163: every copy found, first the one that describes the row: with a Host asked about, one it loads. */
  origins: string[]
  families: Record<string, SkillInHost>
}

export interface SkillListFamily {
  id: string
  title: string
  account: string
  known: boolean
  lookedIn: string[]
  invocation?: string
}

export interface SkillList extends SkillGuide {
  /** ADR-0141: the workflow `flow` is of, and all that can be chosen here; absent without any. */
  workflow?: string
  workflows?: SkillWorkflowRow[]
  family?: string
  dir: { path: string; checkout?: string }
  families: SkillListFamily[]
  skills: ListedSkill[]
  elsewhere: number
  hintFile: { path: string; state: SkillHints['state'] }
  problems: string[]
}

export interface SkillListInput {
  home: string
  configDir: string
  dir: string
  hosts: readonly { id: string; title: string; account: string; accountDir: string }[]
  /** The one Host asked about: its copy describes a row, and without `all` only what it loads is listed. */
  only?: string
  all?: boolean
  /** ADR-0163: a SKILL.md that is a link is not opened, and no Host has that copy (`missing`, `link`). */
  noLinks?: boolean
  /** ADR-0141: config `skillWorkflow`. */
  workflow?: string
  /** ADR-0143: config `manualSkills`; `session` already holds what it does to the Hosts. */
  manual?: readonly string[]
  session: SessionSkills
}

const MODE_STATE = { off: 'off', 'user-invocable-only': 'on-demand', 'name-only': 'name-only' } as const

function inHost(row: SkillHostRow, f: Found, excluded: ReadonlySet<string>, s: SessionSkills): SkillInHost {
  if (f.linked) return { state: 'missing', why: 'link' }
  if ((row.needs && !f.front) || (row.needs === 'description' && !f.description))
    return { state: 'missing', why: 'header' }
  const manual = row.honours.manual && f.manual ? { manual: true as const } : {}
  if (excluded.has(f.folder)) return { state: 'off', why: 'excluded' }
  const d = SKILL_DELIVERIES.find((x) => x.family === row.family)
  // WHY: a repo-file Host is judged by the exclude files it really reads, never by what sideby would write there.
  const modes = d?.via === 'session' ? hostModes(s, d) : {}
  // ADR-0143: a Host that cannot hide a skill and leave it to the user gets nothing from the manual list.
  const byUser = d?.between.includes('user-invocable-only') ? s.manual : []
  // WHY: a manual skill is keyed by its folder, so the same word as another skill's name says nothing about that one.
  const key = [f.folder, f.call].find(
    (k) => Object.hasOwn(modes, k) && (k === f.folder || !byUser.includes(k)),
  )
  const call = row.honours.hidden && f.aiOnly ? {} : { invocation: row.invoke(f.call) }
  if (key === undefined) return { state: 'listed', ...call, ...manual }
  const scoped = s.scope.status === 'hide' && s.scope.skills.includes(key)
  const state = MODE_STATE[modes[key]!]
  const why = byUser.includes(key) ? 'manual' : scoped ? 'scope' : 'repo'
  return { state, why, ...(state === 'off' ? {} : call), ...manual }
}

/**
 * ADR-0135: the example `say` as typed in one Host: its own call first, whichever way the file wrote the name. A plain
 * sentence stays one where the AI starts the skill by itself.
 */
export function sayLine(invocation: string, name: string, say: string, byItself = false): string {
  const bare = say.replace(/^(?:\/skill:|[/$])/, '')
  const named = bare === name || bare.startsWith(`${name} `)
  if (byItself && !named && bare === say) return say.replace(/^(?:「(.+)」|“(.+)”|"(.+)")$/, '$1$2$3')
  return `${invocation} ${named ? bare.slice(name.length + 1) : say}`.trimEnd()
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

const byDay = (a: ListedSkill, b: ListedSkill) => byText(b.installedAt ?? '', a.installedAt ?? '')

/**
 * ADR-0135: every skill the Hosts in `hosts` load in `dir`, one row per name (first found describes it), with each
 * Host's own state and call text. With `only`, the skills that Host loads, turned-off ones included and marked.
 */
export async function listSkills(o: SkillListInput): Promise<SkillList> {
  const problems: string[] = []
  const scan = reader(problems, o.home, o.noLinks)
  const show = (p: string) => tildify(p, o.home)
  const hintPath = join(o.configDir, SKILL_HINT_FILE)
  const [{ checkout, dirs }, hints, files] = await Promise.all([
    foldersUp(o.dir),
    readSkillHints(hintPath),
    readWorkflows(join(o.configDir, 'workflows'), show, problems),
  ])
  if (hints.problem)
    problems.push(
      `${show(hintPath)} is not used: ${hints.problem}. Fix it or delete it; skills show their own descriptions meanwhile`,
    )

  const rows = new Map<
    string,
    { first: Found; all: Found[]; project: boolean; in: Map<string, SkillInHost> }
  >()
  const families: SkillListFamily[] = []
  // WHY: the asked Host goes first, so the row describes the copy that Host loads.
  const hosts = [...o.hosts].sort((a, b) => Number(b.id === o.only) - Number(a.id === o.only))
  for (const h of hosts) {
    const row = skillHostOf(h.id)
    if (!row) {
      families.push({ id: h.id, title: h.title, account: h.account, known: false, lookedIn: [] })
      continue
    }
    const places: SkillPlaces = { home: o.home, account: h.accountDir }
    const user = row.user(places)
    const project = [
      ...(row.here ?? []).map((p) => join(dirs[0]!, p)),
      ...dirs.flatMap((d) => row.project.map((p) => join(d, p))),
    ].filter((p) => !user.includes(p))
    const [off, inUser, inProject] = await Promise.all([
      row.excludes
        ? Promise.all(
            [...row.excludes.user(places), ...dirs.map((d) => join(d, row.excludes!.project))].map(
              readExclude,
            ),
          )
        : [],
      Promise.all(user.map(scan)),
      Promise.all(project.map(scan)),
    ])
    const excluded = new Set(off.flat())
    const add = (f: Found, fromProject: boolean) => {
      const state = inHost(row, f, excluded, o.session)
      const r = rows.get(f.call) ?? { first: f, all: [], project: false, in: new Map<string, SkillInHost>() }
      if (!r.all.some((x) => x.path === f.path)) r.all.push(f)
      r.project ||= fromProject
      const had = r.in.get(h.id)
      // WHY: a Host that loads two copies of one name still has it when either copy works.
      if (!had || (had.state === 'missing' && state.state !== 'missing')) {
        r.in.set(h.id, state)
        // WHY: ADR-0163: a copy the asked Host does not load must not describe, or stand for, the one it does.
        if (had && h.id === o.only) {
          r.first = f
          r.all = [f, ...r.all.filter((x) => x.path !== f.path)]
        }
      }
      rows.set(f.call, r)
    }
    for (const f of inUser.flat()) add(f, false)
    for (const f of inProject.flat()) add(f, true)
    families.push({
      id: h.id,
      title: h.title,
      account: h.account,
      known: true,
      lookedIn: [...user, ...new Set(project)].map(show),
      invocation: row.invoke('<name>'),
    })
  }

  const chosen = new Set(o.manual)
  const all = [...rows].map(([name, r]): ListedSkill => {
    const manualBy = r.first.manual ? 'own' : r.all.some((f) => namedIn(chosen, f)) ? 'user' : undefined
    const hint = hints.skills.get(name) ?? hints.skills.get(r.first.folder)
    const text = hint?.when ?? r.first.description
    const at = hint?.installedAt ?? r.first.installedAt
    return {
      name,
      ...(text ? { hint: text, hintFrom: hint?.when ? 'file' : 'description' } : {}),
      ...(hint?.when && r.first.description ? { description: r.first.description } : {}),
      ...(hint?.say ? { say: hint.say } : {}),
      ...(hint?.note ? { note: hint.note } : {}),
      ...(at ? { installedAt: at, installedFrom: hint?.installedAt ? 'file' : 'folder' } : {}),
      ...(hint?.scene ? { scene: hint.scene } : {}),
      ...(hint?.moments ? { moments: hint.moments } : {}),
      manual: r.first.manual,
      ...(manualBy ? { manualBy } : {}),
      aiOnly: r.first.aiOnly,
      inProject: r.project,
      origins: r.all.map((f) => show(f.path)),
      families: Object.fromEntries(
        families
          .filter((f) => f.known)
          .map((f): [string, SkillInHost] => {
            const h: SkillInHost = { ...(r.in.get(f.id) ?? { state: 'missing', why: 'folders' }) }
            if (manualBy && h.state !== 'missing')
              h.hides = h.manual === true || h.state === 'on-demand' || h.state === 'off'
            return [
              f.id,
              h.invocation && hint?.say
                ? {
                    ...h,
                    say: sayLine(h.invocation, name, hint.say, !r.first.manual && h.state === 'listed'),
                  }
                : h,
            ]
          }),
      ),
    }
  })
  const skills =
    o.only && !o.all ? all.filter((s) => (s.families[o.only!]?.state ?? 'missing') !== 'missing') : all
  const shown = new Set(skills.map((s) => s.name))
  // WHY: skills added on one day keep the order of the hint file, which is the order its writer shows them in.
  const at = new Map([...hints.skills.keys()].map((k, i) => [k, i]))
  const place = (s: ListedSkill) => at.get(s.name) ?? at.size
  const found = new Map(
    [...rows].flatMap(([name, r]) =>
      shown.has(name) ? [...r.all.map((f) => [f.folder, name] as const), [name, name] as const] : [],
    ),
  )
  const { flow: hintFlow = [], flowIntro, scenes } = hints
  const own: SkillWorkflow[] = [
    ...(hintFlow.length
      ? [
          {
            id: HINT_WORKFLOW,
            name: hints.flowName ?? 'My workflow',
            own: true,
            flow: hintFlow,
            ...(flowIntro ? { flowIntro } : {}),
          },
        ]
      : []),
    ...files,
  ]
  // ADR-0141: a step holds only what can be called here, or a workflow would count and show empty steps.
  const usable = new Set(
    skills
      .filter((s) =>
        Object.entries(s.families).some(
          ([id, f]) =>
            (o.all || !o.only || id === o.only) && f.invocation && f.state !== 'off' && f.state !== 'missing',
        ),
      )
      .map((s) => s.name),
  )
  const callable = new Map([...found].filter(([, name]) => usable.has(name)))
  const offered = offeredWorkflows(own, [...usable], (g) => guideOf(g, callable))
  // WHY: a chosen workflow may hold nothing in this folder and be right in the next, so the choice itself stays.
  const current = offered.find((w) => w.id === o.workflow) ?? offered[0]
  return {
    ...(o.only ? { family: o.only } : {}),
    dir: { path: show(o.dir), ...(checkout ? { checkout: show(checkout) } : {}) },
    families: o.hosts.flatMap((h) => families.filter((f) => f.id === h.id)),
    skills: skills.sort((a, b) => byDay(a, b) || place(a) - place(b) || byText(a.name, b.name)),
    ...guideOf({ ...(scenes ? { scenes } : {}) }, found),
    ...(current
      ? {
          workflow: current.id,
          workflows: offered.map(workflowRow),
          flow: current.flow,
          ...(current.flowIntro ? { flowIntro: current.flowIntro } : {}),
        }
      : {}),
    elsewhere: all.length - skills.length,
    hintFile: { path: show(hintPath), state: hints.state },
    problems,
  }
}

export interface ManualSkillsOptions {
  dir: string
  names?: readonly string[]
  /** ADR-0143: moves them back, so the AI may use them too. */
  off?: boolean
  account?: string
  apply?: boolean
  /** ADR-0143: an undo; the names were checked when they were changed, and may be of another folder. */
  restore?: boolean
}

/** ADR-0143: what `sideby skills manual --json` says; `chosen` is config `manualSkills` after the call. */
export interface ManualSkills {
  chosen: string[]
  skills: { name: string; manualBy: 'own' | 'user'; hides: Record<string, boolean> }[]
  /** ADR-0143: chosen, with no such skill in the folder: kept, and ignored there. */
  notHere: string[]
  names?: string[]
  off?: boolean
  changes?: string[]
  /** ADR-0143: for each of `changes`, the Hosts that load it and whether the AI there does not see it once it is made. */
  changesInfo?: { name: string; hides: Record<string, boolean> }[]
  changed: boolean
  applied: boolean
}

export interface ManualSkillsDeps {
  list(): Promise<SkillList>
  chosen(): Promise<readonly string[]>
  save(edit: (current: readonly string[]) => string[]): Promise<unknown>
}

/** ADR-0143: every word config `manualSkills` may name a listed skill by. */
const wordsOf = (s: ListedSkill) => [s.name, ...s.origins.map((p) => basename(p))]

function view(list: SkillList, chosen: readonly string[]) {
  const here = new Set(list.skills.flatMap(wordsOf))
  return {
    chosen: [...chosen],
    skills: list.skills.flatMap((s) =>
      s.manualBy
        ? [
            {
              name: s.name,
              manualBy: s.manualBy,
              hides: Object.fromEntries(
                Object.entries(s.families).flatMap(([id, h]) =>
                  h.hides === undefined ? [] : [[id, h.hides] as const],
                ),
              ),
            },
          ]
        : [],
    ),
    notHere: chosen.filter((n) => !here.has(n)),
  }
}

/** ADR-0143: `hides` as it is once `s` is manual, or with `off` no longer the user's choice; told before it is saved. */
function hidesThen(s: ListedSkill, off: boolean): Record<string, boolean> {
  return Object.fromEntries(
    Object.entries(s.families).flatMap(([id, h]) => {
      if (h.state === 'missing') return []
      const d = SKILL_DELIVERIES.find((x) => x.family === id)
      const set = (h.state === 'on-demand' || h.state === 'off') && h.why !== 'manual'
      const can = d?.via === 'session' && d.between.includes('user-invocable-only')
      return [[id, h.manual === true || set || (!off && can)] as const]
    }),
  )
}

export async function manualSkills(d: ManualSkillsDeps, o: ManualSkillsOptions): Promise<ManualSkills> {
  const [list, chosen] = [await d.list(), await d.chosen()]
  const asked = [...new Set((o.names ?? []).map((n) => n.trim().replace(/^(?:\/skill:|[/$])/, '')))]
  if (!asked.length) return { ...view(list, chosen), changed: false, applied: false }
  const off = o.off === true

  const picks = asked.map((n) => {
    const s = list.skills.find((x) => x.name === n) ?? list.skills.find((x) => wordsOf(x).includes(n))
    const pick = { name: s?.name ?? n, words: s ? wordsOf(s) : [n], own: s?.manualBy === 'own' }
    const kept = chosen.some((c) => pick.words.includes(c))
    if (o.restore) return pick
    if (!s && !(off && kept))
      throw new UserError(
        `There is no skill "${n}" in ${list.dir.path}. \`sideby skills list\` shows the names; for a skill of another project, add --dir <its folder>.`,
        { code: 'not-found' },
      )
    if (off && pick.own && !kept)
      throw new UserError(
        `"${pick.name}" is only for your own calls because its SKILL.md says so (disable-model-invocation: true), and sideby does not edit skills. Remove that line there if the AI should use it too.`,
        { code: 'manual-own' },
      )
    if (!off && s?.aiOnly)
      throw new UserError(
        `Only the AI can use "${pick.name}": its SKILL.md says user-invocable: false. Hidden from the AI too, nobody could use it. Remove that line there first.`,
        { code: 'ai-only' },
      )
    return pick
  })

  const changing = (current: readonly string[]) =>
    picks.filter((p) => {
      const kept = current.some((c) => p.words.includes(c))
      return off ? kept : !kept && (o.restore || !p.own)
    })
  const names = [...new Set(picks.map((p) => p.name))]
  const plan = [...new Set(changing(chosen).map((p) => p.name))]
  const told = (changes: string[]) => ({
    names,
    off,
    changes,
    changesInfo: changes.map((name) => {
      const s = list.skills.find((x) => x.name === name)
      return { name, hides: s ? hidesThen(s, off) : {} }
    }),
  })
  if (!plan.length || !o.apply)
    return { ...view(list, chosen), ...told(plan), changed: plan.length > 0, applied: false }

  let changes: string[] = []
  await d.save((current) => {
    // WHY: another client may have changed the list since the plan, so only what this write changes is told.
    const now = changing(current)
    changes = [...new Set(now.map((p) => p.name))]
    const gone = new Set(now.flatMap((p) => p.words))
    return off ? current.filter((c) => !gone.has(c)) : [...current, ...changes]
  })
  const done = changes.length > 0
  return { ...view(await d.list(), await d.chosen()), ...told(changes), changed: done, applied: done }
}
