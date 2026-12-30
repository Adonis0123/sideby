import { type FSWatcher, watch } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'

export interface WatchDir {
  dir: string
  recursive: boolean
  match: { test(name: string): boolean }
  gapMs: number
}

export interface ChangeAnswer {
  seq: number
  changed: boolean
  watching: boolean
}

export const GATHER_MS = 300
export const HOLD_MS = 25_000
export const IDLE_MS = 40_000
const RESCAN_MS = 60_000
const QUOTA_GAP_MS = 5000
const OWN = new Set(['asking', 'claude-run', 'limit-reset'])

export function stateQuotaDir(stateDir: string): WatchDir {
  return {
    dir: join(stateDir, 'quota'),
    recursive: true,
    match: {
      test: (name) => {
        if (!name.endsWith('.json')) return false
        const parts = name.split(/[\\/]/)
        const base = parts[parts.length - 1] ?? ''
        return !base.startsWith('.') && !OWN.has(parts[0] ?? '')
      },
    },
    gapMs: QUOTA_GAP_MS,
  }
}

interface Timers {
  now(): number
  set(fn: () => void, ms: number): unknown
  clear(t: unknown): void
}
const realTimers: Timers = {
  now: () => Date.now(),
  set: (fn, ms) => setTimeout(fn, ms).unref(),
  clear: (t) => clearTimeout(t as NodeJS.Timeout),
}

export function changeClock(fire: () => void, timers: Timers = realTimers) {
  let last = Number.NEGATIVE_INFINITY
  let due: number | null = null
  let timer: unknown
  return {
    poke(gapMs: number): void {
      const at = timers.now()
      const want = Math.max(at + GATHER_MS, last + gapMs)
      if (due !== null && due <= want) return
      if (due !== null) timers.clear(timer)
      due = want
      timer = timers.set(() => {
        due = null
        last = timers.now()
        fire()
      }, want - at)
    },
    stop(): void {
      if (due !== null) timers.clear(timer)
      due = null
    },
  }
}

const isDir = (p: string) =>
  stat(p).then(
    (s) => s.isDirectory(),
    () => false,
  )

export function createChangeFeed(opts: { dirs: () => Promise<WatchDir[]>; onChange?: () => void }) {
  let seq = 0
  const waiters = new Set<() => void>()
  const watchers = new Map<string, FSWatcher>()
  let lastScan = 0
  let scanning: Promise<void> | null = null
  let idle: NodeJS.Timeout | undefined
  const clock = changeClock(() => {
    seq++
    opts.onChange?.()
    for (const done of [...waiters]) done()
  })

  function clearIdle(): void {
    if (idle) clearTimeout(idle)
    idle = undefined
  }

  function armIdle(): void {
    clearIdle()
    if (waiters.size || !watchers.size) return
    idle = setTimeout(() => {
      idle = undefined
      if (!waiters.size) closeAll()
    }, IDLE_MS).unref()
  }

  function closeAll(): void {
    for (const w of watchers.values()) w.close()
    watchers.clear()
    clock.stop()
    lastScan = 0
    clearIdle()
  }

  async function scan(): Promise<void> {
    lastScan = Date.now()
    const dirs = await opts.dirs().catch(() => [] as WatchDir[])
    const want = new Map(dirs.map((d) => [`${d.recursive ? 'r' : 'f'}\0${d.dir}`, d]))
    for (const [key, w] of watchers)
      if (!want.has(key)) {
        w.close()
        watchers.delete(key)
      }
    const missing = [...want.entries()].filter(([key]) => !watchers.has(key))
    const exists = await Promise.all(missing.map(([, d]) => isDir(d.dir)))
    for (let i = 0; i < missing.length; i++) {
      if (!exists[i]) continue
      const [key, d] = missing[i]!
      if (watchers.has(key)) continue
      try {
        const w = watch(d.dir, { recursive: d.recursive, persistent: false }, (_event, name) => {
          if (name === null || d.match.test(String(name))) clock.poke(d.gapMs)
        })
        // WHY: unhandled, a watcher's error would end the process, a Portal's worker with it.
        w.on('error', () => {
          w.close()
          if (watchers.get(key) === w) watchers.delete(key)
        })
        watchers.set(key, w)
      } catch {}
    }
    if (!waiters.size) armIdle()
  }

  async function ensure(): Promise<void> {
    clearIdle()
    const first = !lastScan
    if (!scanning && (first || Date.now() - lastScan > RESCAN_MS))
      scanning = scan().finally(() => {
        scanning = null
      })
    if (scanning && (first || !watchers.size)) await scanning
  }

  return {
    async wait(since: number | null, gone: Promise<unknown>): Promise<ChangeAnswer> {
      await ensure()
      const now = (): ChangeAnswer => ({
        seq,
        changed: since !== null && since !== seq,
        watching: watchers.size > 0,
      })
      if (since === null || since !== seq || !watchers.size) {
        armIdle()
        return now()
      }
      return new Promise((resolve) => {
        let settled = false
        const done = () => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          waiters.delete(done)
          armIdle()
          resolve(now())
        }
        const timer = setTimeout(done, HOLD_MS).unref()
        waiters.add(done)
        void gone.then(done, done)
      })
    },
    close: closeAll,
  }
}
