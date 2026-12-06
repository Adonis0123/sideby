// Orca Launch Links (spec §3.55, ADR-0114, ADR-0115): an action the user registered on this machine, opened later from
// a link (a chat card's button). The link carries only a random id; what it does stays in sideby's state folder: start
// an agent (folder, agent, prompt) or show an existing Orca terminal (its handle). Opening it shows a page; only the
// page's POST runs `orca agent launch` or `orca terminal switch`.
import { randomBytes } from 'node:crypto'
import { readdir, stat, unlink } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { DesktopDeps } from './desktop-app.ts'
import { UserError } from './errors.ts'
import { ownedFolder, readSmallFile, writeFileAtomic } from './fs-safe.ts'

export const LAUNCH_AGENTS: Readonly<Record<string, string>> = {
  claude: 'claude',
  codex: 'codex',
  grok: 'grok',
  pi: 'pi',
  agy: 'antigravity',
}
export const LAUNCH_DIR = 'orca-launch'
export const LAUNCH_ID = /^[A-Za-z0-9_-]{22}$/
export const MAX_PROMPT_BYTES = 32 * 1024
export const MAX_TITLE = 200
export const DEFAULT_TTL_DAYS = 7
export const MAX_TTL_DAYS = 30
const DAY = 86_400
const ADDRESS_FILE = 'panel-address.json'

interface LinkBase {
  version: 1
  id: string
  title?: string
  createdAt: number
  expiresAt: number
}

export interface LaunchLink extends LinkBase {
  action?: 'launch'
  repo: string
  agent: string
  prompt: string
  lastLaunchedAt?: number
}

/** ADR-0115: shows an Orca terminal that already runs; `worktree` and `terminalTitle` were read when it was made. */
export interface SwitchLink extends LinkBase {
  action: 'switch'
  terminal: string
  worktree?: string
  terminalTitle?: string
}

export type OrcaLink = LaunchLink | SwitchLink

export const TERMINAL_HANDLE = /^term_[A-Za-z0-9-]{1,80}$/

/** Seconds after a launch during which opening the same link again does not start a second agent. */
export const RELAUNCH_GUARD_SECONDS = 600

export function launchedRecently(link: LaunchLink, nowMs: number = Date.now()): boolean {
  return (
    typeof link.lastLaunchedAt === 'number' &&
    Math.floor(nowMs / 1000) - link.lastLaunchedAt < RELAUNCH_GUARD_SECONDS
  )
}

export async function markLaunched(
  stateDir: string,
  link: LaunchLink,
  nowMs: number = Date.now(),
): Promise<void> {
  const dir = await ownedFolder(stateDir, [LAUNCH_DIR], { create: false }).catch(() => null)
  if (!dir) return
  const next: LaunchLink = { ...link, lastLaunchedAt: Math.floor(nowMs / 1000) }
  await writeFileAtomic(join(dir, `${link.id}.json`), `${JSON.stringify(next)}\n`, 0o600)
}

export type LaunchLookup = { state: 'ok'; link: OrcaLink } | { state: 'expired' | 'unknown' }

export interface LaunchInput {
  repo: string
  agent?: string
  prompt: string
  title?: string
  ttlDays?: number
}

function checkAgent(agent: string): void {
  if (!Object.hasOwn(LAUNCH_AGENTS, agent))
    throw new UserError(`unknown agent "${agent}"; use one of ${Object.keys(LAUNCH_AGENTS).join(', ')}`, {
      code: 'unknown-agent',
    })
}

export async function createLaunchLink(
  stateDir: string,
  input: LaunchInput,
  nowMs: number = Date.now(),
): Promise<LaunchLink> {
  const agent = input.agent ?? 'claude'
  checkAgent(agent)
  if (!isAbsolute(input.repo))
    throw new UserError(`--repo must be an absolute folder path (got "${input.repo}")`)
  if (!(await stat(input.repo).catch(() => undefined))?.isDirectory())
    throw new UserError(`no folder at ${input.repo}; give the worktree's folder with --repo`, {
      code: 'no-repo',
    })
  if (!input.prompt.trim()) throw new UserError('the prompt file is empty; write the prompt into it first')
  if (Buffer.byteLength(input.prompt) > MAX_PROMPT_BYTES)
    throw new UserError(
      `the prompt is longer than ${MAX_PROMPT_BYTES / 1024} KB; shorten it or put the details in a file the prompt names`,
    )
  return storeLink(stateDir, { repo: input.repo, agent, prompt: input.prompt }, input, nowMs)
}

export interface SwitchInput {
  terminal: string
  title?: string
  ttlDays?: number
}

export type TerminalFacts = { gone: true } | { gone?: false; worktree?: string; title?: string }

/**
 * Asks Orca about the terminal; never throws. ADR-0115: a link is still made when Orca does not answer (it may be
 * starting), only without the worktree the page shows when the terminal is gone later.
 */
export async function readTerminalFacts(
  run: (args: string[]) => Promise<{ exitCode: number; stdout: string }>,
  terminal: string,
): Promise<TerminalFacts> {
  try {
    const answer = await run(['terminal', 'show', '--terminal', terminal, '--json'])
    const out = JSON.parse(answer.stdout) as {
      ok?: unknown
      error?: { code?: unknown }
      result?: { terminal?: { worktreePath?: unknown; title?: unknown } }
    } | null
    if (out?.ok !== true) return out?.error?.code === 'terminal_handle_stale' ? { gone: true } : {}
    const t = out.result?.terminal
    const worktree =
      typeof t?.worktreePath === 'string' && isAbsolute(t.worktreePath) ? t.worktreePath : undefined
    const title = short(t?.title)?.slice(0, MAX_TITLE)
    return { ...(worktree ? { worktree } : {}), ...(title ? { title } : {}) }
  } catch {
    return {}
  }
}

export async function createSwitchLink(
  stateDir: string,
  input: SwitchInput,
  facts: TerminalFacts,
  nowMs: number = Date.now(),
): Promise<SwitchLink> {
  if (!TERMINAL_HANDLE.test(input.terminal))
    throw new UserError(
      `"${input.terminal}" is not an Orca terminal handle; give one like term_<id> from \`orca terminal list\``,
      { code: 'bad-terminal' },
    )
  if (facts.gone)
    throw new UserError(`Orca has no terminal ${input.terminal}; it was closed. Nothing was made.`, {
      code: 'terminal-gone',
    })
  return storeLink(
    stateDir,
    {
      action: 'switch' as const,
      terminal: input.terminal,
      ...(facts.worktree ? { worktree: facts.worktree } : {}),
      ...(facts.title ? { terminalTitle: facts.title } : {}),
    },
    input,
    nowMs,
  )
}

async function storeLink<T extends Omit<LaunchLink, keyof LinkBase> | Omit<SwitchLink, keyof LinkBase>>(
  stateDir: string,
  fields: T,
  input: { title?: string; ttlDays?: number },
  nowMs: number,
): Promise<T & LinkBase> {
  const title = input.title?.trim()
  if (title && title.length > MAX_TITLE) throw new UserError(`--title is longer than ${MAX_TITLE} characters`)
  const ttlDays = input.ttlDays ?? DEFAULT_TTL_DAYS
  if (!Number.isInteger(ttlDays) || ttlDays < 1 || ttlDays > MAX_TTL_DAYS)
    throw new UserError(`--ttl-days must be a whole number from 1 to ${MAX_TTL_DAYS}`)
  const dir = await ownedFolder(stateDir, [LAUNCH_DIR], { create: true, private: true })
  if (!dir) throw new UserError(`cannot open ${join(stateDir, LAUNCH_DIR)}; check that it is your own folder`)
  const now = Math.floor(nowMs / 1000)
  await pruneLaunchLinks(dir, now)
  const link = {
    version: 1 as const,
    id: randomBytes(16).toString('base64url'),
    ...fields,
    ...(title ? { title } : {}),
    createdAt: now,
    expiresAt: now + ttlDays * DAY,
  } as T & LinkBase
  await writeFileAtomic(join(dir, `${link.id}.json`), `${JSON.stringify(link)}\n`, 0o600)
  return link
}

// WHY: a link expired less than a day ago is kept so its page says "expired" rather than "unknown".
async function pruneLaunchLinks(dir: string, now: number): Promise<void> {
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const id = name.endsWith('.json') ? name.slice(0, -5) : ''
    if (!LAUNCH_ID.test(id)) continue
    const found = await readLaunchFile(dir, id)
    if (found && found.expiresAt + DAY < now) await unlink(join(dir, name)).catch(() => {})
  }
}

const optString = (v: unknown) => v === undefined || typeof v === 'string'

async function readLaunchFile(dir: string, id: string): Promise<OrcaLink | undefined> {
  try {
    const text = await readSmallFile(join(dir, `${id}.json`), MAX_PROMPT_BYTES * 2)
    if (text === undefined) return undefined
    const v = JSON.parse(text) as Record<string, unknown> | null
    if (
      v?.version !== 1 ||
      v.id !== id ||
      typeof v.createdAt !== 'number' ||
      typeof v.expiresAt !== 'number' ||
      !optString(v.title)
    )
      return undefined
    if (v.action === 'switch')
      return typeof v.terminal === 'string' &&
        TERMINAL_HANDLE.test(v.terminal) &&
        optString(v.worktree) &&
        optString(v.terminalTitle)
        ? (v as unknown as SwitchLink)
        : undefined
    if (
      (v.action !== undefined && v.action !== 'launch') ||
      typeof v.repo !== 'string' ||
      typeof v.prompt !== 'string' ||
      typeof v.agent !== 'string' ||
      !Object.hasOwn(LAUNCH_AGENTS, v.agent) ||
      (v.lastLaunchedAt !== undefined && typeof v.lastLaunchedAt !== 'number')
    )
      return undefined
    return v as unknown as LaunchLink
  } catch {
    return undefined
  }
}

export async function readLaunchLink(
  stateDir: string,
  id: string,
  nowMs: number = Date.now(),
): Promise<LaunchLookup> {
  if (!LAUNCH_ID.test(id)) return { state: 'unknown' }
  const dir = await ownedFolder(stateDir, [LAUNCH_DIR], { create: false }).catch(() => null)
  const link = dir ? await readLaunchFile(dir, id) : undefined
  if (!link) return { state: 'unknown' }
  return Math.floor(nowMs / 1000) >= link.expiresAt ? { state: 'expired' } : { state: 'ok', link }
}

// WHY: `--prompt=` keeps a prompt that starts with "-" from reading as an Orca flag.
export function launchArgs(link: Pick<LaunchLink, 'agent' | 'repo' | 'prompt'>): string[] {
  checkAgent(link.agent)
  return [
    'agent',
    'launch',
    '--agent',
    LAUNCH_AGENTS[link.agent]!,
    '--worktree',
    `path:${link.repo}`,
    `--prompt=${link.prompt}`,
    '--focus',
    '--json',
  ]
}

export interface LaunchResult {
  launched: true
  kind?: string
  detail?: string
}

const short = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim().slice(0, 500) : undefined)

// WHY: never retried on its own; a lost answer may still have started the agent (ADR-0114).
export async function runLaunch(
  run: (args: string[]) => Promise<{ exitCode: number; stdout: string }>,
  link: LaunchLink,
): Promise<LaunchResult> {
  if (!(await stat(link.repo).catch(() => undefined))?.isDirectory())
    throw new UserError(`The folder ${link.repo} no longer exists; nothing was started.`, {
      code: 'repo-gone',
    })
  let answer: { exitCode: number; stdout: string }
  try {
    answer = await run(launchArgs(link))
  } catch {
    throw new UserError('Orca is not running or did not answer. Open Orca and try again.', {
      code: 'orca-unavailable',
    })
  }
  let out: {
    ok?: unknown
    error?: { message?: unknown }
    result?: { outcome?: { kind?: unknown }; receipt?: { detail?: unknown } }
  } | null = null
  try {
    out = JSON.parse(answer.stdout)
  } catch {}
  if (answer.exitCode !== 0 || out?.ok !== true)
    throw new UserError(
      short(out?.error?.message) ?? 'Orca did not confirm the launch. Look in Orca before trying again.',
      { code: 'orca-refused' },
    )
  const kind = short(out.result?.outcome?.kind)
  const detail = short(out.result?.receipt?.detail)
  return { launched: true, ...(kind ? { kind } : {}), ...(detail ? { detail } : {}) }
}

export const ORCA_BUNDLE_ID = 'com.stablyai.orca'

export async function orcaToFront(deps: Pick<DesktopDeps, 'platform' | 'exec'>): Promise<boolean> {
  if (deps.platform !== 'darwin') return false
  return (await deps.exec('/usr/bin/open', ['-b', ORCA_BUNDLE_ID])).code === 0
}

export interface SwitchResult {
  switched: true
  front: boolean
}

// WHY: `orca terminal switch` shows the tab but leaves another app in front (Orca 1.4.291, macOS, 2026-12-06).
export async function runSwitch(
  run: (args: string[]) => Promise<{ exitCode: number; stdout: string }>,
  front: () => Promise<boolean>,
  link: SwitchLink,
): Promise<SwitchResult> {
  let answer: { exitCode: number; stdout: string }
  try {
    answer = await run(['terminal', 'switch', '--terminal', link.terminal, '--json'])
  } catch {
    throw new UserError('Orca is not running or did not answer. Open Orca and try again.', {
      code: 'orca-unavailable',
    })
  }
  let out: { ok?: unknown; error?: { code?: unknown; message?: unknown } } | null = null
  try {
    out = JSON.parse(answer.stdout)
  } catch {}
  if (out?.error?.code === 'terminal_handle_stale')
    throw new UserError(
      `This terminal has been closed${link.worktree ? `; it was in ${link.worktree}` : ''}.`,
      { code: 'terminal-gone' },
    )
  if (answer.exitCode !== 0 || out?.ok !== true)
    throw new UserError(short(out?.error?.message) ?? 'Orca did not confirm the switch. Look in Orca.', {
      code: 'orca-refused',
    })
  return { switched: true, front: await front().catch(() => false) }
}

export function panelAddressProblem(url: string): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return 'not a full address'
  }
  const host = u.hostname.toLowerCase()
  const loopback =
    host === '127.0.0.1' || host === '[::1]' || host === 'localhost' || host.endsWith('.localhost')
  if (u.protocol !== 'http:' || !loopback || u.search || u.hash || u.username || u.password)
    return 'not an http address on this machine'
  return null
}

// ADR-0114: sideby does not know a Portal's page names, so links point where the Panel was last opened.
export async function recordPanelAddress(stateDir: string, url: string): Promise<void> {
  if (panelAddressProblem(url)) return
  if ((await readPanelAddress(stateDir)) === url) return
  const dir = await ownedFolder(stateDir, [], { create: true })
  if (dir) await writeFileAtomic(join(dir, ADDRESS_FILE), `${JSON.stringify({ url })}\n`, 0o600)
}

export async function readPanelAddress(stateDir: string): Promise<string | undefined> {
  try {
    const text = await readSmallFile(join(stateDir, ADDRESS_FILE), 4096)
    if (text === undefined) return undefined
    const url = (JSON.parse(text) as { url?: unknown } | null)?.url
    return typeof url === 'string' && !panelAddressProblem(url) ? url.replace(/\/+$/, '') : undefined
  } catch {
    return undefined
  }
}
