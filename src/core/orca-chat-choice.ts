// WHY: ADR-0166 what a launch asked of one Orca Chat (its Account, and that it is an AI Task), kept under the Chat's id
// from the first start until Antigravity accepts a session, so a start that failed is tried again as it was asked.
import { lstat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ownedFolder, readRegularFile, sha256, writeFileAtomic } from './fs-safe.ts'
import { normalizeOrcaSessionId } from './orca-chat.ts'

const FOLDER = ['orca-chat', 'choices']
const MAX_BYTES = 1024
const ACCOUNT_REF = /^agy:[a-z0-9][a-z0-9-]*$/

export interface OrcaChatChoice {
  /** ADR-0166: absent when the Chat may be an AI Task and its Account could not be told. */
  account?: string
  aiTask: boolean
  /** ADR-0166: which folder `account` was: one made again under the same name is another Account. */
  accountGen?: string
  /** ADR-0166: read from signs by the shim, not said by the launcher. */
  guess?: true
}

async function fileOf(stateDir: string, orcaSessionId: string, create: boolean): Promise<string | null> {
  const id = normalizeOrcaSessionId(orcaSessionId)
  const dir = id ? await ownedFolder(stateDir, FOLDER, { create, private: true }) : null
  return id && dir ? join(dir, `${sha256(id)}.json`) : null
}

/** WHY: with `ifAbsent` a guess never replaces what the launcher wrote; false when a choice was already there. */
export async function writeOrcaChatChoice(
  stateDir: string,
  orcaSessionId: string,
  choice: OrcaChatChoice,
  opts: { ifAbsent?: boolean } = {},
): Promise<boolean> {
  const file = await fileOf(stateDir, orcaSessionId, true)
  if (!file || (choice.account !== undefined && !ACCOUNT_REF.test(choice.account)))
    throw new Error('cannot keep what this Orca Chat was opened with')
  const data = `${JSON.stringify({ version: 1, ...choice })}\n`
  if (!opts.ifAbsent) return writeFileAtomic(file, data, 0o600)
  try {
    await writeFile(file, data, { flag: 'wx', mode: 0o600 })
    return true
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw err
  }
}

async function missing(file: string): Promise<boolean> {
  try {
    await lstat(file)
    return false
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return true
    throw err
  }
}

/** WHY: `'unreadable'` is not "none": the Chat may be an AI Task, so it must not start as if nothing was asked. */
export async function readOrcaChatChoice(
  stateDir: string,
  orcaSessionId: string,
): Promise<OrcaChatChoice | 'unreadable' | null> {
  try {
    const id = normalizeOrcaSessionId(orcaSessionId)
    if (!id) return null
    const file = join(stateDir, ...FOLDER, `${sha256(id)}.json`)
    if (await missing(file)) return null
    if (!(await fileOf(stateDir, orcaSessionId, false))) return 'unreadable'
    const res = await readRegularFile(file, {
      maxBytes: MAX_BYTES,
      checkOwner: true,
      privateMode: true,
      encoding: 'utf8',
    })
    if (!res.ok) return (await missing(file)) ? null : 'unreadable'
    const o = JSON.parse(res.data) as Record<string, unknown> | null
    const { account, accountGen, aiTask } = o ?? {}
    if (o?.version !== 1 || typeof aiTask !== 'boolean') return 'unreadable'
    if (account !== undefined && !(typeof account === 'string' && ACCOUNT_REF.test(account)))
      return 'unreadable'
    return {
      ...(account ? { account } : {}),
      aiTask,
      ...(typeof accountGen === 'string' ? { accountGen } : {}),
      ...(o.guess === true ? { guess: true } : {}),
    }
  } catch {
    return 'unreadable'
  }
}

export async function dropOrcaChatChoice(stateDir: string, orcaSessionId: string): Promise<void> {
  const file = await fileOf(stateDir, orcaSessionId, false).catch(() => null)
  if (file) await unlink(file).catch(() => {})
}
