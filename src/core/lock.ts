import { readFileSync } from 'node:fs'
import { type FileHandle, open, readFile, rm, stat } from 'node:fs/promises'

export interface FileLockOptions {
  // WHY: an untouched lock is free even while its pid runs: a Portal can end the worker thread that held it.
  staleMs: number
  beatMs: number
  maxMs?: number
  writeGraceMs?: number
  alive?: (pid: number) => boolean
  now?: () => number
  wait?: { timeoutMs: number; pollMs: number }
}

export type ReleaseLock = () => Promise<void>

export function isZombieStat(line: string): boolean {
  return /\)\s+Z\s/.test(line.slice(line.lastIndexOf(')')))
}

export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
  try {
    return !isZombieStat(readFileSync(`/proc/${pid}/stat`, 'utf8'))
  } catch {
    return true // no /proc (macOS): signal 0 is the answer
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function takeFileLock(file: string, opts: FileLockOptions): Promise<ReleaseLock | null> {
  const now = opts.now ?? Date.now
  const deadline = opts.wait ? now() + opts.wait.timeoutMs : 0
  for (;;) {
    const release = await tryTake(file, opts, now)
    if (release || !opts.wait || now() >= deadline) return release
    await sleep(opts.wait.pollMs)
  }
}

async function tryTake(file: string, opts: FileLockOptions, now: () => number): Promise<ReleaseLock | null> {
  const alive = opts.alive ?? processAlive
  const grace = opts.writeGraceMs ?? opts.staleMs
  for (let attempt = 0; attempt < 2; attempt++) {
    const me = `${process.pid} ${now()}`
    try {
      const fh = await open(file, 'wx', 0o600)
      try {
        await fh.writeFile(me)
      } catch (err) {
        await fh.close().catch(() => {})
        throw err
      }
      return hold(file, fh, me, opts.beatMs)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
    // WHY: of two takers that both judged the lock stale, the slower would remove the faster one's new lock.
    const freed = await guarded(file, async () => {
      const text = await readFile(file, 'utf8').catch(() => null)
      if (text === null) return true
      const m = /^(\d+) (\d+)$/.exec(text)
      // WHY: a file's mtime follows the real clock, so its age must not use the injectable `now`.
      const sinceTouch = Date.now() - ((await stat(file).catch(() => null))?.mtimeMs ?? 0)
      const held = m
        ? alive(Number(m[1])) &&
          (opts.maxMs === undefined || now() - Number(m[2]) < opts.maxMs) &&
          sinceTouch < opts.staleMs
        : sinceTouch < grace
      if (held) return false
      await rm(file, { force: true })
      return true
    })
    if (!freed) return null
  }
  return null
}

const GUARD_STALE_MS = 5000

async function guarded(file: string, fn: () => Promise<boolean>): Promise<boolean> {
  const guard = `${file}.guard`
  for (let i = 0; i < 200; i++) {
    try {
      const fh = await open(guard, 'wx', 0o600)
      await fh.close()
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      const age = Date.now() - ((await stat(guard).catch(() => null))?.mtimeMs ?? Date.now())
      if (age > GUARD_STALE_MS) await rm(guard, { force: true })
      else await sleep(5)
      continue
    }
    try {
      return await fn()
    } finally {
      await rm(guard, { force: true })
    }
  }
  return false
}

function hold(file: string, fh: FileHandle, me: string, beatMs: number): ReleaseLock {
  const beat = setInterval(() => {
    const at = new Date()
    // WHY: through the handle, not the path: a holder taken over must not touch its successor's lock.
    fh.utimes(at, at).catch(() => {})
  }, beatMs)
  beat.unref()
  let released = false
  return async () => {
    if (released) return
    released = true
    clearInterval(beat)
    await fh.close().catch(() => {})
    const remove = async () => {
      if ((await readFile(file, 'utf8').catch(() => '')) === me) await rm(file, { force: true })
      return true
    }
    await guarded(file, remove).catch(() => false)
  }
}
