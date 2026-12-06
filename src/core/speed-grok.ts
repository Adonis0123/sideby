// WHY: ADR-0109, ADR-0110, spec §3.52. Grok Build reads `[ui.status_line]` only from each Account's own config.toml,
// so the output speed reaches Grok through that file after the user confirms it: one block appended where there is
// no status line, or the user's own `command` line run inside sideby's where there is one. No other byte changes, and
// teardown takes back exactly what setup wrote while it is still there as written.
import { readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Env } from '../types.ts'
import { UserError } from './errors.ts'
import { lstatOrNull, sha256, writeIfUnchanged } from './fs-safe.ts'
import { sidebyBinProblem } from './launch.ts'
import { tildify } from './paths.ts'
import { tomlKeyAt, tomlKeyLine, tomlLineString, tomlTableUse } from './toml-merge.ts'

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

/**
 * ADR-0110: `builtin` Grok draws the row itself; `off` it is turned off (or has no `type = "command"`); `inline` it is
 * written as `status_line = { … }`; `multiline` its command spans lines; `empty` its command is blank.
 */
export type SpeedTakenReason = 'builtin' | 'off' | 'inline' | 'multiline' | 'empty'

/** `on`: the speed is there; `off`: setup would add it; `taken`: the Account's own status line cannot carry it. */
export type SpeedAccountStatus = 'on' | 'off' | 'taken' | 'blocked'

export interface SpeedAccountPlan {
  account: string
  file: string
  status: SpeedAccountStatus
  message: string
  /** `add`: sideby's own status line block; `wrap`: the user's own status line command, run inside sideby's. */
  kind?: 'add' | 'wrap'
  /** `wrap`: the user's own status line command, which keeps running. */
  command?: string
  /** `taken`: why the Account's own status line cannot carry the speed. */
  reason?: SpeedTakenReason
  /** The lines setup adds or teardown removes; of the user's own lines, only the status line command it wraps. */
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

/**
 * ADR-0110: the comment line setup puts above the `command` line it wraps. The new line carries the user's own line
 * and command as base64 JSON, so teardown puts the line back byte for byte without any record.
 */
export const WRAP_NOTE =
  '# Added by `sideby speed setup grok`: your status line command runs inside the next line, which adds the output speed under it. Undo with `sideby speed teardown grok`.'

interface WrapOriginal {
  line: string
  command: string
}

/** The two lines setup writes in place of the user's `command` line, joined by the file's own line break. */
export function wrapLines(orig: WrapOriginal, eol: string): string | null {
  const k = tomlKeyLine(orig.line)
  if (!k) return null
  const b64 = Buffer.from(JSON.stringify(orig)).toString('base64')
  return `${k.indent}${WRAP_NOTE}${eol}${k.indent}${k.key} = "${SPEED_LINE_COMMAND} --orig-b64 ${b64}"`
}

function decodeWrap(b64: string | undefined): WrapOriginal | null {
  try {
    const j = JSON.parse(Buffer.from(b64 ?? '', 'base64').toString('utf8')) as Record<string, unknown>
    return typeof j.line === 'string' && typeof j.command === 'string' && !/[\r\n]/.test(j.line)
      ? { line: j.line, command: j.command }
      : null
  } catch {
    return null
  }
}

/** Where the line starting at `start` ends, without its line break, and that break. */
function lineFrom(text: string, start: number): { end: number; eol: string } {
  const nl = text.indexOf('\n', start)
  if (nl < 0) return { end: text.length, eol: '' }
  const end = nl > start && text[nl - 1] === '\r' ? nl - 1 : nl
  return { end, eol: text.slice(end, nl + 1) }
}

/** The wrap setup wrote, once and as written; `changed` (with the user's line when it can be read) otherwise. */
function findWrap(
  text: string,
): { start: number; end: number; orig: WrapOriginal } | { changed: WrapOriginal | null } | 'twice' | null {
  const n = count(text, WRAP_NOTE)
  if (n > 1) return 'twice'
  if (!n) return null
  const at = text.indexOf(WRAP_NOTE)
  const start = text.lastIndexOf('\n', at - 1) + 1
  const note = lineFrom(text, at)
  if (!note.eol) return { changed: null }
  const next = note.end + note.eol.length
  const { end } = lineFrom(text, next)
  const orig = decodeWrap(/--orig-b64 ([A-Za-z0-9+/=]+)"/.exec(text.slice(next, end))?.[1])
  if (!orig) return { changed: null }
  return wrapLines(orig, note.eol) === text.slice(start, end) ? { start, end, orig } : { changed: orig }
}

const wrapChanged = (file: string, orig: WrapOriginal | null) =>
  `the status line sideby changed in ${file} was edited since, so sideby leaves it${orig ? `; to undo it by hand, replace sideby's comment line and the line under it with your own: ${orig.line}` : ''}`

/**
 * ADR-0110: what setup does with an Account whose `config.toml` already defines `ui.status_line`: wrap its one-line
 * `command`, leave it (`taken`, with why), or nothing to do because the command already is the speed line.
 */
function wrapPlan(
  text: string,
  file: string,
):
  | { taken: string; reason: SpeedTakenReason }
  | { blocked: string }
  | { on: string }
  | { after: string; diff: string; command: string } {
  const type = tomlKeyAt(text, ['ui', 'status_line', 'type'])
  const cmd = tomlKeyAt(text, ['ui', 'status_line', 'command'])
  for (const k of [type, cmd])
    if (k.at === 'unsafe')
      return { blocked: `sideby cannot read the status line in ${file} safely: ${k.reason}` }
  const again = 'and run `sideby speed setup grok` again'
  const taken = (reason: SpeedTakenReason, why: string) => ({ reason, taken: `${why} ${again}` })
  if (type.at === 'inline' || cmd.at === 'inline')
    return taken(
      'inline',
      `${file} writes its status line on one line (status_line = { … }), which sideby cannot change safely, so this account shows no speed; to show it, write the status line as a [ui.status_line] table`,
    )
  const t = type.at === 'line' ? tomlLineString(type.value) : null
  if (t === 'builtin')
    return taken(
      'builtin',
      `${file} uses Grok's own built-in status line, which Grok draws itself and sideby cannot add to, so this account shows no speed; to show it instead (the built-in items go away), delete the [ui.status_line] section from it`,
    )
  if (t !== 'command')
    return taken(
      'off',
      `${file} has its status line turned off${t ? ` (type = "${t}")` : ' (no type = "command")'}, so this account shows no speed; to show it, delete the [ui.status_line] section from it`,
    )
  const command = cmd.at === 'line' ? tomlLineString(cmd.value) : null
  if (cmd.at === 'line' && command !== null && !command.trim())
    return taken(
      'empty',
      `the status line in ${file} has an empty command, so there is nothing to run and this account shows no speed; to show it, delete the [ui.status_line] section from it`,
    )
  if (cmd.at !== 'line' || command === null)
    return taken(
      'multiline',
      `the status line command in ${file} is not written on one line, which sideby cannot change safely, so this account shows no speed; to show it, put the command on one line`,
    )
  if (command.trim().startsWith(SPEED_LINE_COMMAND))
    return { on: `already runs \`${SPEED_LINE_COMMAND}\` (${file})` }
  let start = 0
  for (let i = 0; i < cmd.line; i++) start = text.indexOf('\n', start) + 1
  const { end, eol } = lineFrom(text, start)
  const orig = { line: text.slice(start, end), command }
  const wrapped = wrapLines(orig, eol || '\n')
  const after = wrapped === null ? null : `${text.slice(0, start)}${wrapped}${text.slice(end)}`
  const check = after === null ? null : findWrap(after)
  // WHY: the scan must find the wrap it is about to write, or the file is not what the scan thinks it is.
  if (!after || !check || check === 'twice' || 'changed' in check || check.orig.line !== orig.line)
    return { blocked: `sideby cannot change the status line in ${file} safely` }
  return {
    after,
    command,
    diff: `--- ${file}\n+++ ${file}\n@@ [ui.status_line]: your command keeps running, inside sideby's @@\n-${orig.line}\n${lines(`${wrapped}\n`.replace(/\r/g, ''), '+')}\n`,
  }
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
  if (found)
    return { path, plan: { ...base, status: 'on', kind: 'add', message: `shows the speed (${file})` } }
  const wrap = text === null ? null : findWrap(text)
  if (wrap === 'twice') return blocked(`${file} has sideby's status line comment twice; delete one`)
  if (wrap && 'changed' in wrap) return blocked(wrapChanged(file, wrap.changed))
  if (wrap)
    return {
      path,
      plan: {
        ...base,
        status: 'on',
        kind: 'wrap',
        command: wrap.orig.command,
        message: `shows the speed under your own status line (${file})`,
      },
    }
  const use = tomlTableUse(text ?? '', ['ui', 'status_line'])
  if (use.use === 'defined') {
    const w = wrapPlan(text ?? '', file)
    if ('taken' in w) return { path, plan: { ...base, status: 'taken', reason: w.reason, message: w.taken } }
    if ('blocked' in w) return blocked(w.blocked)
    if ('on' in w) return { path, plan: { ...base, status: 'on', kind: 'add', message: w.on } }
    return {
      path,
      before: text,
      after: w.after,
      plan: {
        ...base,
        status: 'off',
        kind: 'wrap',
        command: w.command,
        message: `keeps your own status line command in ${file} and adds the speed under its output`,
        diff: w.diff,
      },
    }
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
      kind: 'add',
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
  const wrap = findWrap(text)
  if (wrap === 'twice')
    return blocked(`${file} has sideby's status line comment twice; delete one, then run teardown again`)
  if (wrap && 'changed' in wrap) return blocked(wrapChanged(file, wrap.changed))
  if (wrap) {
    const added = text.slice(wrap.start, wrap.end).replace(/\r/g, '')
    return {
      path,
      before: text,
      after: `${text.slice(0, wrap.start)}${wrap.orig.line}${text.slice(wrap.end)}`,
      plan: {
        ...base,
        status: 'on',
        kind: 'wrap',
        message: `puts your own status line command back in ${file}`,
        diff: `--- ${file}\n+++ ${file}\n@@ [ui.status_line] @@\n${lines(`${added}\n`, '-')}\n+${wrap.orig.line}\n`,
      },
    }
  }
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
      kind: 'add',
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
    "Adds the output speed of every finished turn to each Grok Account's status line: a status line of its own in config.toml where there is none, or under the output of the status line command the account already has, which keeps running. Nothing else in the files changes; teardown puts them back."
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
        `adds the output speed to the status line of ${many(todo)}; Grok shows it after it restarts; undo with \`sideby speed teardown grok\``,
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
      const own =
        w.plan.kind !== 'wrap'
          ? said
          : to === 'on'
            ? 'shows the speed under your own status line'
            : 'your own status line command is back'
      w.plan = { ...w.plan, status: to, message: `${own} (${w.plan.file})` }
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
