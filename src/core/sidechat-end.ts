// WHY: ADR-0163: ends everything a side run started. Node built-ins only: the watcher (`sidechat-guard.ts`) loads this
// and nothing else, once for each run.
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'

/** WHY: ADR-0163: what a run starts inherits it, also what left the run's process tree. */
export const SIDE_RUN_ENV = 'SIDEBY_SIDE_RUN'
const POLL_MS = 50
const PS_MS = 3_000
const LIST_MS = 60_000

interface Proc {
  pid: number
  ppid: number
  start: string
}

/** WHY: undefined when it could not be asked, which is never "there is none". */
type Ps = (args: string[]) => Promise<string | undefined>
const systemPs: Ps = (args) =>
  new Promise((resolve) => {
    const env = { PATH: process.env.PATH, TZ: 'UTC', LC_ALL: 'C' } as unknown as NodeJS.ProcessEnv
    // WHY: `ps` ends with 1 when none of the pids it was asked for is there any more.
    execFile('ps', args, { env, timeout: PS_MS, maxBuffer: 64 * 1024 * 1024 }, (err, out) =>
      resolve(err && err.code !== 1 ? undefined : (out ?? '')),
    )
  })

type Signal = (pid: number, sig: NodeJS.Signals | 0) => boolean
const systemSignal: Signal = (pid, sig) => {
  try {
    process.kill(pid, sig)
    return true
  } catch {
    return false
  }
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * ADR-0163: the processes of one run: the one sideby started (`root`), what came from it, and what carries its mark. A
 * process is known by its pid and its start, so a pid that was given to another program is not signalled. Where the system
 * does not list its processes any more, those of the last list are; what a list showed gone is out for good. A program of
 * macOS itself hides its environment, so one that also left the tree cannot be told from the user's own, and stays.
 */
export class SideRunProcesses {
  private readonly seen = new Map<number, string>()
  /** WHY: when the first process began; undefined until a list was read, as only then its pid alone stands for it. */
  private from: string | undefined
  readonly root: number
  readonly mark: string
  private readonly ps: Ps
  private readonly signal: Signal
  private listed = 0
  private row: Promise<unknown> = Promise.resolve()
  constructor(root: number, mark: string, ps: Ps = systemPs, signal: Signal = systemSignal) {
    this.root = root
    this.mark = mark
    this.ps = ps
    this.signal = signal
  }

  private async processes(): Promise<Proc[] | undefined> {
    for (let i = 0; i < 2; i++) {
      if (i) await pause(POLL_MS)
      const all = ((await this.ps(['-axo', 'pid=,ppid=,lstart='])) ?? '').split('\n').flatMap((line) => {
        const m = /^\s*(\d+)\s+(\d+)\s+(\S.*?)\s*$/.exec(line)
        return m ? [{ pid: Number(m[1]), ppid: Number(m[2]), start: m[3]! }] : []
      })
      if (all.length) return all
    }
    return undefined
  }

  /** WHY: only the mark is looked for; nothing else of another process's environment is kept or shown. */
  private async marked(pids: number[]): Promise<number[] | undefined> {
    const wanted = `${SIDE_RUN_ENV}=${this.mark}`
    if (process.platform === 'linux') {
      const has = async (pid: number) =>
        (await readFile(`/proc/${pid}/environ`, 'latin1').catch(() => '')).split('\0').includes(wanted)
      const got = await Promise.all(pids.map(has))
      return pids.filter((_, i) => got[i])
    }
    if (!pids.length) return []
    return (await this.ps(['-Eww', '-o', 'pid=,command=', '-p', pids.join(',')]))
      ?.split('\n')
      .flatMap((line) => (` ${line} `.includes(` ${wanted} `) ? [Number.parseInt(line, 10)] : []))
  }

  /** WHY: one look after the other: one that began earlier and ends later would bring back what a newer list showed gone. */
  private inRow<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.row.then(fn)
    this.row = next.catch(() => {})
    return next
  }

  /**
   * WHY: what loses its parent leaves the tree, so whoever ends the run looks while the tree is still whole. Undefined when
   * the system did not say: what was found until then is remembered all the same.
   */
  look(): Promise<number[] | undefined> {
    return this.inRow(() => this.scan())
  }

  /** What of the run this list still holds. WHY: a pid that is gone, or has another start, can be the user's own program. */
  private still(all: Proc[]): Set<number> {
    this.listed = Date.now()
    const mine = new Set(all.filter((p) => this.seen.get(p.pid) === p.start).map((p) => p.pid))
    for (const pid of this.seen.keys()) if (!mine.has(pid)) this.seen.delete(pid)
    return mine
  }

  /** What of the run a list holds, with what came from it. WHY: the first list that can be read may be the one it is ended by. */
  private tree(all: Proc[], more: readonly number[] = []): Set<number> {
    if (this.from === undefined) {
      this.from = all.find((p) => p.pid === this.root)?.start ?? ''
      if (this.from) this.seen.set(this.root, this.from)
    }
    const mine = this.still(all)
    for (const pid of more) mine.add(pid)
    const children = new Map<number, number[]>()
    for (const p of all) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p.pid])
    for (const pid of mine) for (const child of children.get(pid) ?? []) mine.add(child)
    mine.delete(process.pid)
    for (const p of all) if (mine.has(p.pid)) this.seen.set(p.pid, p.start)
    return mine
  }

  private async scan(): Promise<number[] | undefined> {
    const all = await this.processes()
    if (!all) return undefined
    const mine = this.tree(all)
    const since = Date.parse(`${this.from} UTC`)
    const others = all.filter(
      (p) => !mine.has(p.pid) && p.pid !== process.pid && !(Date.parse(`${p.start} UTC`) < since),
    )
    const own = await this.marked(others.map((p) => p.pid))
    return own && [...this.tree(all, own)]
  }

  /**
   * WHY: ADR-0163: where the system does not say what is there, what the last list held of the run is reached, and its group
   * only while the process that leads it was among that: the number can lead another group afterwards. Of an old list only
   * that first process is sure, as whoever calls this ends the run when it goes; any other number may have a new owner.
   */
  private async send(sig: NodeJS.Signals): Promise<number[]> {
    // WHY: looking for the mark takes a while, in which a number can get a new owner, so the list is read once more.
    const sure = await this.scan()
    const all = await this.processes()
    const mine = all && [...this.tree(all)]
    const found = sure && mine
    const old = Date.now() - this.listed > LIST_MS
    const known = this.listed ? [...this.seen.keys()].filter((x) => !old || x === this.root) : [this.root]
    const pids = found ?? known
    if (!found && known.includes(this.root)) this.signal(-this.root, sig)
    for (const pid of pids) this.signal(pid, sig)
    return pids
  }

  /** ADR-0163: ends all of it, in `graceMs` and a few looks at most. */
  async end(graceMs: number): Promise<void> {
    let left = await this.inRow(() => this.send('SIGTERM'))
    const alive = () => left.some((pid) => this.signal(pid, 0))
    if (!left.length) return
    const until = Date.now() + graceMs
    while (Date.now() < until && alive()) await pause(POLL_MS)
    // WHY: what was just started when the others were ended is found by the next look only.
    for (let i = 0; i < 3; i++) {
      left = await this.inRow(() => this.send('SIGKILL'))
      await pause(POLL_MS)
      if (!alive()) return
    }
  }
}
