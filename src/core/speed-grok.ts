// WHY: ADR-0109, spec §3.52. Grok Build reads `[ui.status_line]` only from each Account's own config.toml, so the
// output speed reaches Grok through one block sideby appends to that file after the user confirms it. No other byte
// of the file changes, and teardown takes back exactly that block while it is still there as written.
import { readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Env } from '../types.ts'
import { UserError } from './errors.ts'
import { lstatOrNull, sha256, writeIfUnchanged } from './fs-safe.ts'
import { sidebyBinProblem } from './launch.ts'
import { tildify } from './paths.ts'
import { tomlTableUse } from './toml-merge.ts'

export const SPEED_LINE_COMMAND = 'sideby speed-line grok'

/** `plain`: after a blank line, or alone in an empty file; `newline`: setup also ended the file's last line; `created`. */
export type SpeedBlockKind = 'plain' | 'newline' | 'created'

const NOTE: Record<SpeedBlockKind, string> = {
  plain: '',
  newline: ' It also ended the line above with a newline.',
  created: ' sideby created this file.',
}

/**
 * ADR-0109: the exact text setup appends; teardown finds it byte for byte. Its comment line also says what else setup
 * did (the newline it added, or that it made the file), so teardown gives every byte back without any record.
 */
export function speedBlock(kind: SpeedBlockKind): string {
  return `# Added by \`sideby speed setup grok\`: output speed in this status line. Undo with \`sideby speed teardown grok\`.${NOTE[kind]}
[ui.status_line]
type = "command"
command = "${SPEED_LINE_COMMAND}"
`
}

export const SPEED_BLOCK = speedBlock('plain')
const KINDS: SpeedBlockKind[] = ['plain', 'newline', 'created']

/** `on`: sideby's block is there; `off`: setup would add it; `taken`: the Account has its own status line. */
export type SpeedAccountStatus = 'on' | 'off' | 'taken' | 'blocked'

export interface SpeedAccountPlan {
  account: string
  file: string
  status: SpeedAccountStatus
  message: string
  /** The lines setup adds or teardown removes, never a line of the user's own. */
  diff?: string
}

export interface SpeedPlan {
  status: 'ready' | 'enabled' | 'blocked'
  message: string
  diff: string
  accounts: SpeedAccountPlan[]
}

export interface SpeedResult extends SpeedPlan {
  changed: boolean
  /** The Accounts this call changed: what an undo passes back to reverse only them. */
  accountsChanged: string[]
}

export interface SpeedGrokAccount {
  ref: string
  dir: string
  isMain: boolean
}

const lines = (text: string, mark: string) =>
  text
    .split('\n')
    .slice(0, -1)
    .map((l) => `${mark}${l}`)
    .join('\n')

const count = (text: string, part: string) => text.split(part).length - 1

/** Which of setup's blocks the text holds, once; `twice` when more than one is there. */
function findBlock(text: string): { kind: SpeedBlockKind; at: number } | 'twice' | null {
  const found = KINDS.flatMap((kind) => Array(count(text, speedBlock(kind))).fill(kind) as SpeedBlockKind[])
  if (found.length > 1) return 'twice'
  const kind = found[0]
  return kind ? { kind, at: text.indexOf(speedBlock(kind)) } : null
}

async function readConfig(file: string): Promise<{ text: string | null } | { error: string }> {
  const st = await lstatOrNull(file)
  if (!st) return { text: null }
  if (st.isSymbolicLink()) return { error: 'is a link; sideby does not write through links' }
  if (!st.isFile()) return { error: 'is not a regular file' }
  try {
    return { text: await readFile(file, 'utf8') }
  } catch (err) {
    return { error: `cannot be read (${(err as NodeJS.ErrnoException).code ?? 'error'})` }
  }
}

interface AccountWork {
  plan: SpeedAccountPlan
  path: string
  before?: string | null
  /** Setup: the new text. Teardown: the text without the block, or null to delete a file setup created. */
  after?: string | null
}

async function planAccount(a: SpeedGrokAccount, home: string): Promise<AccountWork> {
  const path = join(a.dir, 'config.toml')
  const file = tildify(path, home)
  const base = { account: a.ref, file }
  const blocked = (message: string): AccountWork => ({ path, plan: { ...base, status: 'blocked', message } })
  const read = await readConfig(path)
  if ('error' in read) return blocked(`${file} ${read.error}`)
  const text = read.text
  if (text === null && !a.isMain)
    return blocked(
      `${file} does not exist yet; run \`sideby doctor grok --fix\` so it gets the Main Account's settings, then run setup again`,
    )
  const found = text === null ? null : findBlock(text)
  if (found === 'twice') return blocked(`${file} has sideby's status line block twice; delete one`)
  if (found) return { path, plan: { ...base, status: 'on', message: `shows the speed (${file})` } }
  const use = tomlTableUse(text ?? '', ['ui', 'status_line'])
  if (use.use === 'defined')
    return {
      path,
      plan: {
        ...base,
        status: 'taken',
        message: `${file} already has its own status line, and Grok shows only one, so this account keeps it and shows no speed; to show the speed there instead, delete the [ui.status_line] section from it and run \`sideby speed setup grok\` again`,
      },
    }
  if (use.use === 'unsafe') return blocked(`sideby cannot add a status line to ${file} safely: ${use.reason}`)
  const kind: SpeedBlockKind = text === null ? 'created' : text && !text.endsWith('\n') ? 'newline' : 'plain'
  const sep = kind === 'newline' ? '\n\n' : text ? '\n' : ''
  const after = `${text ?? ''}${sep}${speedBlock(kind)}`
  // WHY: the scan must find the block it is about to write, or the file is not what the scan thinks it is.
  if (tomlTableUse(after, ['ui', 'status_line']).use !== 'defined')
    return blocked(`sideby cannot add a status line to ${file} safely`)
  const head =
    text === null ? `--- /dev/null\n+++ ${file}\n` : `--- ${file}\n+++ ${file}\n@@ end of file @@\n`
  const blank = sep ? '+\n' : ''
  return {
    path,
    before: text,
    after,
    plan: {
      ...base,
      status: 'off',
      message:
        text === null
          ? `creates ${file} with only the status line`
          : `adds the status line at the end of ${file}`,
      diff: `${head}${blank}${lines(speedBlock(kind), '+')}\n`,
    },
  }
}

async function teardownAccount(a: SpeedGrokAccount, home: string): Promise<AccountWork> {
  const path = join(a.dir, 'config.toml')
  const file = tildify(path, home)
  const base = { account: a.ref, file }
  const blocked = (message: string): AccountWork => ({ path, plan: { ...base, status: 'blocked', message } })
  const read = await readConfig(path)
  if ('error' in read) return blocked(`${file} ${read.error}`)
  const text = read.text ?? ''
  const found = findBlock(text)
  if (found === 'twice')
    return blocked(`${file} has sideby's status line block twice; delete one, then run teardown again`)
  if (!found)
    return text.includes(SPEED_LINE_COMMAND)
      ? blocked(
          `the status line sideby added to ${file} was changed, so sideby leaves it; delete its [ui.status_line] section yourself`,
        )
      : { path, plan: { ...base, status: 'off', message: `nothing to undo in ${file}` } }
  const block = speedBlock(found.kind)
  const rest = text.slice(found.at + block.length)
  // WHY: TOML puts a key written below the block into [ui.status_line]; taking the block out would move it into the
  // table above, so teardown waits until the block ends the file or a table header follows it.
  const next = rest.split(/\r?\n/).find((l) => l.trim() !== '' && !l.trim().startsWith('#'))
  if (next !== undefined && !next.trim().startsWith('['))
    return blocked(
      `${file} has settings below the status line sideby added, which Grok reads as part of it; move them above sideby's comment line or under their own [table], then run \`sideby speed teardown grok\` again`,
    )
  const before = text.slice(0, found.at)
  const sep =
    found.kind === 'newline' && before.endsWith('\n\n')
      ? '\n\n'
      : found.at > 0 && before.endsWith('\n\n')
        ? '\n'
        : ''
  const restored = `${before.slice(0, before.length - sep.length)}${rest}`
  const drop = found.kind === 'created' && restored === ''
  return {
    path,
    before: text,
    after: drop ? null : restored,
    plan: {
      ...base,
      status: 'on',
      message: drop
        ? `deletes ${file}, which setup created`
        : `removes the status line sideby added to ${file}`,
      diff: `--- ${file}\n+++ ${drop ? '/dev/null' : file}\n${sep ? '-\n' : ''}${lines(block, '-')}\n`,
    },
  }
}

const many = (ps: readonly SpeedAccountPlan[]) =>
  ps.length === 1 ? ps[0]!.file : `${ps.length} Grok accounts`

/** Plan, apply and teardown of the Grok status line block across the Grok Accounts, or only the ones named (spec §3.52). */
export function speedGrokSetup(opts: {
  home: string
  env: Env
  accounts: () => Promise<SpeedGrokAccount[]>
}) {
  const summary =
    "Adds a status line to each Grok Account's config.toml that shows the output speed of every finished turn. Nothing else in the files changes; teardown takes the lines back out."
  // `only`: account refs, so an undo reverses just the Accounts the step it undoes changed.
  const pick = async (only?: readonly string[]) => {
    const all = await opts.accounts()
    if (!only?.length) return all
    const unknown = only.filter((r) => !all.some((a) => a.ref === r))
    if (unknown.length)
      throw new UserError(
        `no Grok account ${unknown.join(', ')}; the Grok accounts are ${all.map((a) => a.ref).join(', ') || 'none'}`,
        { code: 'bad-value' },
      )
    return all.filter((a) => only.includes(a.ref))
  }
  const plan = async (only?: readonly string[]): Promise<{ plan: SpeedPlan; work: AccountWork[] }> => {
    const ws = await Promise.all((await pick(only)).map((a) => planAccount(a, opts.home)))
    const accounts = ws.map((w) => w.plan)
    const todo = accounts.filter((p) => p.status === 'off')
    const on = accounts.filter((p) => p.status === 'on')
    const result = (status: SpeedPlan['status'], message: string, diff = '') => ({
      work: ws,
      plan: { status, message, diff, accounts },
    })
    if (!accounts.length)
      return result('blocked', 'no Grok account found; add one with `sideby new grok <name>`')
    const problem =
      todo.length || on.length
        ? await sidebyBinProblem(opts.env, 'Grok runs `sideby speed-line grok` for its status line')
        : null
    if (problem) return result('blocked', problem)
    if (todo.length)
      return result(
        'ready',
        `adds a status line that shows the output speed to ${many(todo)}; Grok shows it after it restarts; undo with \`sideby speed teardown grok\``,
        todo.map((p) => p.diff).join('\n'),
      )
    if (on.length) return result('enabled', `already set up in ${many(on)}`)
    return result('blocked', 'no Grok account can take the status line; see each account')
  }
  const teardownPlan = async (
    only?: readonly string[],
  ): Promise<{ plan: SpeedPlan; work: AccountWork[] }> => {
    const ws = await Promise.all((await pick(only)).map((a) => teardownAccount(a, opts.home)))
    const accounts = ws.map((w) => w.plan)
    const todo = accounts.filter((p) => p.status === 'on')
    const stuck = accounts.filter((p) => p.status === 'blocked')
    const plan: SpeedPlan = todo.length
      ? {
          status: 'ready',
          message: `removes the status line sideby added to ${many(todo)}`,
          diff: todo.map((p) => p.diff).join('\n'),
          accounts,
        }
      : stuck.length
        ? { status: 'blocked', message: stuck.map((p) => p.message).join('; '), diff: '', accounts }
        : {
            status: 'enabled',
            message: 'nothing to undo: no Grok account has the status line sideby adds',
            diff: '',
            accounts,
          }
    return { plan, work: ws }
  }
  /** Writes each Account marked `from`; a file that changed since it was read is left alone and named. */
  const write = async (ws: AccountWork[], from: SpeedAccountStatus, to: SpeedAccountStatus, said: string) => {
    const changed: string[] = []
    const failed: string[] = []
    for (const w of ws) {
      if (w.plan.status !== from || w.after === undefined) continue
      const hash = w.before === null || w.before === undefined ? null : sha256(w.before)
      let ok: boolean
      if (w.after === null) {
        ok = sha256(await readFile(w.path).catch(() => Buffer.alloc(0))) === hash
        if (ok) await rm(w.path)
      } else {
        const mode = w.before === null ? 0o600 : (await stat(w.path)).mode & 0o777
        ok = await writeIfUnchanged(w.path, hash, w.after, mode)
      }
      if (!ok) {
        failed.push(w.plan.file)
        continue
      }
      w.plan = { ...w.plan, status: to, message: `${said} (${w.plan.file})` }
      changed.push(w.plan.account)
    }
    return { changed, failed }
  }
  const done = (
    ws: AccountWork[],
    r: { changed: string[]; failed: string[] },
    verb: string,
    ok: string,
  ): SpeedResult => {
    const accounts = ws.map((w) => w.plan)
    const stuck = verb === 'teardown' ? accounts.filter((p) => p.status === 'blocked') : []
    const base = { diff: '', accounts, changed: r.changed.length > 0, accountsChanged: r.changed }
    if (r.failed.length || stuck.length)
      return {
        ...base,
        status: 'blocked',
        message: [
          ...r.failed.map(
            (f) => `${f} changed while sideby was writing; nothing was written there, run ${verb} again`,
          ),
          ...stuck.map((p) => p.message),
        ].join('; '),
      }
    return { ...base, status: 'enabled', message: ok }
  }

  return {
    summary,
    async plan(only?: readonly string[]): Promise<SpeedPlan> {
      return (await plan(only)).plan
    },
    /** Writes the block into every Account the plan marks `off`; the others stay as they are. */
    async apply(only?: readonly string[]): Promise<SpeedResult> {
      const p = await plan(only)
      if (p.plan.status !== 'ready') return { ...p.plan, changed: false, accountsChanged: [] }
      const r = await write(p.work, 'off', 'on', 'shows the speed')
      return done(
        p.work,
        r,
        'setup',
        'set up; restart Grok to see the speed under its prompt; undo with `sideby speed teardown grok`',
      )
    },
    async teardownPlan(only?: readonly string[]): Promise<SpeedPlan> {
      return (await teardownPlan(only)).plan
    },
    async teardown(only?: readonly string[]): Promise<SpeedResult> {
      const p = await teardownPlan(only)
      const r = await write(p.work, 'on', 'off', 'removed')
      return done(
        p.work,
        r,
        'teardown',
        r.changed.length
          ? 'removed; Grok stops showing the speed after it restarts'
          : 'nothing to undo: no Grok account has the status line sideby adds',
      )
    },
  }
}

export type SpeedGrokSetup = ReturnType<typeof speedGrokSetup>
