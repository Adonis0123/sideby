// WHY: ADR-0166 what a launch asked of one Orca Chat (its Account, and that it is an AI Task), kept under the Chat's id
// from the first start until Antigravity accepts a session, so a start that failed is tried again as it was asked.
import { readdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { ownedFolder, readRegularFile, sha256, writeFileAtomic } from './fs-safe.ts'
import { normalizeOrcaSessionId } from './orca-chat.ts'

const FOLDER = ['orca-chat', 'choices']
const KEEP_MS = 30 * 24 * 60 * 60_000
const MAX_BYTES = 1024
const ACCOUNT_REF = /^agy:[a-z0-9][a-z0-9-]*$/

export interface OrcaChatChoice {
  /** ADR-0166: absent when the Chat may be an AI Task and its Account could not be told. */
  account?: string
  aiTask: boolean
}

const fileName = (orcaSessionId: string): string | null => {
  const id = normalizeOrcaSessionId(orcaSessionId)
  return id ? `${sha256(id)}.json` : null
}

export async function writeOrcaChatChoice(
  stateDir: string,
  orcaSessionId: string,
  choice: OrcaChatChoice,
): Promise<void> {
  const name = fileName(orcaSessionId)
  if (!name || (choice.account !== undefined && !ACCOUNT_REF.test(choice.account)))
    throw new Error('invalid Orca Chat choice')
  const dir = await ownedFolder(stateDir, FOLDER, { create: true, private: true })
  if (!dir) throw new Error('cannot open the private Orca Chat choice folder')
  for (const old of await readdir(dir)) {
    const file = join(dir, old)
    const st = await stat(file).catch(() => null)
    if (st && Date.now() - st.mtimeMs > KEEP_MS) await unlink(file).catch(() => {})
  }
  const { account, aiTask } = choice
  const body = { version: 1, ...(account ? { account } : {}), aiTask }
  await writeFileAtomic(join(dir, name), `${JSON.stringify(body)}\n`, 0o600)
}

export async function readOrcaChatChoice(
  stateDir: string,
  orcaSessionId: string,
): Promise<OrcaChatChoice | null> {
  const name = fileName(orcaSessionId)
  const dir =
    name && (await ownedFolder(stateDir, FOLDER, { create: false, private: true }).catch(() => null))
  if (!name || !dir) return null
  const res = await readRegularFile(join(dir, name), {
    maxBytes: MAX_BYTES,
    checkOwner: true,
    privateMode: true,
    encoding: 'utf8',
  })
  if (!res.ok) return null
  try {
    const o = JSON.parse(res.data) as { version?: unknown; account?: unknown; aiTask?: unknown } | null
    if (o?.version !== 1) return null
    return {
      ...(typeof o.account === 'string' && ACCOUNT_REF.test(o.account) ? { account: o.account } : {}),
      aiTask: o.aiTask === true,
    }
  } catch {
    return null
  }
}

export async function dropOrcaChatChoice(stateDir: string, orcaSessionId: string): Promise<void> {
  const name = fileName(orcaSessionId)
  const dir =
    name && (await ownedFolder(stateDir, FOLDER, { create: false, private: true }).catch(() => null))
  if (name && dir) await unlink(join(dir, name)).catch(() => {})
}
