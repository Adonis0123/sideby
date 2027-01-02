// WHY: ADR-0177. Antigravity CLI runs this before each call to the model, so it imports only Node built-ins and leaf
// modules. It adds a note beside the user's message and never refuses anything: any problem means no note and exit 0.
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { readStreamText } from '../core/leaf-util.ts'
import { agyNote, skillCallsBehind } from './calls.ts'

const STDIN_MAX = 8 * 1024 * 1024
const STDIN_WAIT_MS = 2000
const MAX_CALLS = 8

interface HookInput {
  invocationNum?: unknown
  lastUserInput?: unknown
  cwd?: unknown
  workspacePaths?: unknown
  artifactDirectoryPath?: unknown
}

const isFile = (path: string): Promise<boolean> =>
  stat(path).then(
    (s) => s.isFile(),
    () => false,
  )
const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  )

/** WHY: ADR-0177: as the CLI does it, the project's own skill folders are those from `dir` up to the top of its checkout. */
async function projectFolders(dir: string): Promise<string[]> {
  const out: string[] = []
  for (let at = dir; ; ) {
    out.push(join(at, '.agents', 'skills'))
    if (await exists(join(at, '.git'))) return out
    const up = dirname(at)
    if (up === at) break
    at = up
  }
  // WHY: outside a checkout a folder further up is not this project's.
  return out.slice(0, 1)
}

/** WHY: ADR-0177: where Antigravity CLI finds skills (`families/skill-hosts.ts`), the session's own folder taken from the hook input. */
function userFolders(home: string, artifacts: string | undefined): string[] {
  const gemini = join(home, '.gemini')
  const account = artifacts ? dirname(dirname(artifacts)) : join(gemini, 'antigravity-cli')
  const base = dirname(account)
  return [
    ...new Set([
      join(base, 'config', 'skills'),
      join(account, 'skills'),
      join(base, 'skills'),
      join(gemini, 'config', 'skills'),
      join(gemini, 'skills'),
      join(home, '.agents', 'skills'),
    ]),
  ]
}

/** ADR-0177: the names the CLI's own `skills.json` beside a skill folder turns off; a broken one turns off none there. */
async function turnedOff(skills: string): Promise<string[]> {
  if (basename(skills) !== 'skills') return []
  try {
    const list = JSON.parse(await readFile(`${skills}.json`, 'utf8'))?.exclude
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

const folder = (v: unknown): string | undefined => (typeof v === 'string' && isAbsolute(v) ? v : undefined)

export async function agySkillNotes(input: HookInput, home: string): Promise<string[]> {
  // WHY: the same message is there again before every later step of its turn.
  if (Number(input.invocationNum) !== 0 || typeof input.lastUserInput !== 'string') return []
  const names = skillCallsBehind(input.lastUserInput).slice(0, MAX_CALLS)
  if (!names.length) return []
  const roots = Array.isArray(input.workspacePaths) ? input.workspacePaths : []
  const dirs = [...new Set([folder(input.cwd), ...roots.map(folder)].filter((d) => d !== undefined))]
  const folders = [
    ...userFolders(home, folder(input.artifactDirectoryPath)),
    ...(await Promise.all(dirs.map(projectFolders))).flat(),
  ]
  const off = new Set((await Promise.all(folders.map(turnedOff))).flat())
  const notes = await Promise.all(
    names.map(async (name) => {
      if (off.has(name)) return null
      const files = folders.map((f) => join(f, name, 'SKILL.md'))
      const at = (await Promise.all(files.map(isFile))).indexOf(true)
      return at < 0 ? null : agyNote(name, files[at]!)
    }),
  )
  return notes.filter((n) => n !== null)
}

export async function runSkillCallHook(
  argv: readonly string[],
  env: Record<string, string | undefined>,
  input: NodeJS.ReadableStream | string,
  out: { write(text: string): unknown },
): Promise<number> {
  if (argv[0] !== 'agy') return 0
  try {
    const text = await readStreamText(input, { maxBytes: STDIN_MAX, timeoutMs: STDIN_WAIT_MS })
    const notes = await agySkillNotes(JSON.parse(text) as HookInput, env.HOME || homedir())
    if (notes.length)
      out.write(JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: notes.join('\n') } }] }))
  } catch {
    // WHY: the message goes to the AI without the note, as it did before this hook.
  }
  return 0
}
