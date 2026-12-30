import { lstat, readFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { type FileMemo, type MemoDump, persistedMemos } from './file-memo.ts'
import { ownedFolder, writeFileAtomic } from './fs-safe.ts'

const FORMAT = 1
const SHARED_TARGET = ''
const SAFE_SHARD_NAME = /^[a-z0-9._-]+$/i
export const SAVE_INTERVAL_MS = 60_000
export const SAVE_DELAY_MS = 2_000

interface CacheFile {
  format: number
  memos: Record<string, { version: number; data: MemoDump }>
}

interface ShardFile {
  format: number
  version: number
  data: MemoDump
}

export function memoCachePath(stateDir: string, name?: string): string {
  if (name !== undefined && SAFE_SHARD_NAME.test(name))
    return join(stateDir, 'cache', 'file-memo-3', `${name}.json`)
  return join(stateDir, 'cache', 'file-memo-3.json')
}

export interface MemoStore {
  ready(names?: readonly string[]): Promise<void>
  saveSoon(names?: readonly string[]): void
  save(names?: readonly string[]): Promise<void>
}

const stores = new Map<string, { store: MemoStore; close(): Promise<void> }>()

function targetOf(name: string, memo: FileMemo<unknown>): string {
  return memo.persist?.shard && SAFE_SHARD_NAME.test(name) ? name : SHARED_TARGET
}

export function memoStore(
  stateDir: string,
  now: () => number = Date.now,
  delayMs = SAVE_DELAY_MS,
): MemoStore {
  const known = stores.get(stateDir)
  if (known) return known.store
  const cacheDirParts = ['cache'] as const
  const shardDirParts = ['cache', 'file-memo-3'] as const
  const sharedFile = memoCachePath(stateDir)
  const loaded = new Map<string, Promise<void>>()
  const writing = new Map<string, Promise<void>>()
  const lastWrite = new Map<string, number>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  let closed = false

  const readOwnedJson = async (folderParts: readonly string[], file: string): Promise<unknown> => {
    // WHY: verify cache and shard directories are real user-owned directories (never symlinks) before reading persisted memos.
    const dir = await ownedFolder(stateDir, folderParts, { create: false })
    if (!dir) return null
    const st = await lstat(file)
    const uid = process.getuid?.()
    if (!st.isFile() || (uid !== undefined && st.uid !== uid)) return null
    return JSON.parse(await readFile(file, 'utf8'))
  }

  const readShared = async (): Promise<CacheFile['memos'] | null> => {
    try {
      const data = (await readOwnedJson(cacheDirParts, sharedFile)) as Partial<CacheFile> | null
      return data?.format === FORMAT && data.memos && typeof data.memos === 'object' ? data.memos : null
    } catch {
      return null
    }
  }

  /** WHY: reads one per-memo shard file independently so unrelated readers never parse heavy memos. */
  const readShard = async (name: string): Promise<ShardFile | null> => {
    try {
      const data = (await readOwnedJson(
        shardDirParts,
        memoCachePath(stateDir, name),
      )) as Partial<ShardFile> | null
      return data?.format === FORMAT &&
        typeof data.version === 'number' &&
        data.data &&
        typeof data.data === 'object'
        ? (data as ShardFile)
        : null
    } catch {
      return null
    }
  }

  const loadTarget = (target: string): Promise<void> => {
    let p = loaded.get(target)
    if (p) return p
    p = (async () => {
      try {
        if (target === SHARED_TARGET) {
          const memos = await readShared()
          if (!memos) return
          for (const [name, memo] of persistedMemos) {
            if (targetOf(name, memo) !== SHARED_TARGET) continue
            const saved = memos[name]
            if (
              saved &&
              saved.version === memo.persist?.version &&
              saved.data &&
              typeof saved.data === 'object'
            )
              memo.restore(saved.data)
          }
          return
        }
        const memo = persistedMemos.get(target)
        if (!memo) return
        const saved = await readShard(target)
        if (saved && saved.version === memo.persist?.version) memo.restore(saved.data)
      } catch {}
    })()
    loaded.set(target, p)
    return p
  }

  const selectedTargets = (names?: readonly string[], onlyDirty = false): Set<string> => {
    const out = new Set<string>()
    if (names) {
      for (const name of names) {
        const memo = persistedMemos.get(name)
        if (!memo || (onlyDirty && !memo.dirty)) continue
        out.add(targetOf(name, memo))
      }
      return out
    }
    for (const [name, memo] of persistedMemos) {
      if (onlyDirty && !memo.dirty) continue
      out.add(targetOf(name, memo))
    }
    return out
  }

  const writeTarget = async (target: string) => {
    if (closed) return
    if (target !== SHARED_TARGET) {
      const memo = persistedMemos.get(target)
      if (!memo?.dirty) return
      lastWrite.set(target, now())
      // WHY: merge only this process's fresh reads into the file, so old parses never replace newer ones.
      const scopes = memo.takeFresh()
      const version = memo.persist?.version ?? 0
      const saved = await readShard(target)
      const data: MemoDump = saved?.version === version ? { ...saved.data } : {}
      Object.assign(data, scopes)
      try {
        // WHY: validate cache and shard directories are real user-owned directories before atomic shard writes.
        await ownedFolder(stateDir, shardDirParts, { create: true })
        await writeFileAtomic(
          memoCachePath(stateDir, target),
          JSON.stringify({ format: FORMAT, version, data }),
        )
      } catch {}
      return
    }
    const sharedMemos = [...persistedMemos].filter(([name, memo]) => targetOf(name, memo) === SHARED_TARGET)
    if (!sharedMemos.some(([, m]) => m.dirty)) return
    lastWrite.set(SHARED_TARGET, now())
    const fresh = sharedMemos.map(([name, memo]) => [name, memo, memo.takeFresh()] as const)
    const out: CacheFile = { format: FORMAT, memos: { ...(await readShared()) } }
    for (const [name, memo, scopes] of fresh) {
      const version = memo.persist?.version ?? 0
      const saved = out.memos[name]
      const data: MemoDump =
        saved?.version === version && saved.data && typeof saved.data === 'object' ? { ...saved.data } : {}
      Object.assign(data, scopes)
      out.memos[name] = { version, data }
    }
    try {
      await ownedFolder(stateDir, cacheDirParts, { create: true })
      await writeFileAtomic(sharedFile, JSON.stringify(out))
    } catch {
      // WHY: best-effort cache persistence; a write failure only means a colder next start.
    }
  }

  const saveTarget = async (target: string) => {
    await loadTarget(target)
    while (writing.has(target)) await writing.get(target)
    const p = writeTarget(target).finally(() => {
      if (writing.get(target) === p) writing.delete(target)
    })
    writing.set(target, p)
    await p
  }

  const store: MemoStore = {
    async ready(names) {
      const targets = selectedTargets(names, false)
      if (targets.size === 0) return
      if (targets.size === 1) {
        const [only] = targets
        return loadTarget(only!)
      }
      await Promise.all([...targets].map(loadTarget))
    },
    async save(names) {
      const targets = selectedTargets(names, true)
      if (targets.size === 0) return
      await Promise.all([...targets].map(saveTarget))
    },
    saveSoon(names) {
      if (closed) return
      const targets = selectedTargets(names, true)
      for (const target of targets) {
        const prev = timers.get(target)
        if (prev) clearTimeout(prev)
        const wait = Math.max(
          delayMs,
          (lastWrite.get(target) ?? Number.NEGATIVE_INFINITY) + SAVE_INTERVAL_MS - now(),
        )
        const timer = setTimeout(() => {
          timers.delete(target)
          void saveTarget(target)
        }, wait)
        timer.unref?.()
        timers.set(target, timer)
      }
    },
  }
  const close = async () => {
    closed = true
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
    while (writing.size > 0) await Promise.all([...writing.values()])
  }
  stores.set(stateDir, { store, close })
  return store
}

export function resetMemoStores(): void {
  for (const { close } of stores.values()) void close()
  stores.clear()
}

/** WHY: for tests; a pending write under `dir` would recreate it after the test removed it. */
export async function closeMemoStores(dir: string): Promise<void> {
  const prefix = dir.endsWith(sep) ? dir : dir + sep
  for (const [stateDir, { close }] of stores)
    if (stateDir.startsWith(prefix)) {
      stores.delete(stateDir)
      await close()
    }
}
