// WHY: ADR-0017. The settings file may hold secrets: nothing but `remoteControlAtStartup` may reach an
// output, an error or the undo record.
import type { Account, ReadContext } from '../types.ts'
import { readSettingsGroups, type SettingsProblem, settingsKey } from './claude-settings-file.ts'

export const RC_KEY = 'remoteControlAtStartup'
const rc = settingsKey(RC_KEY, 'remote-control', { legacyWrote: false })

export type RemoteControlState = 'on' | 'default' | 'off' | 'missing' | 'blocked'

export interface RemoteControlGroup {
  file: string
  accounts: string[]
  state: RemoteControlState
  why?: SettingsProblem
  reason?: string
  undo: boolean
}

export interface RemoteControlChange {
  ok: boolean
  results: { file: string; accounts: string[]; ok: boolean; message: string }[]
  message: string
}

function stateOf(v: unknown): RemoteControlState {
  return v === true ? 'on' : v === false ? 'off' : 'default'
}

export async function remoteControlGroups(
  accounts: readonly Account[],
  ctx: ReadContext,
): Promise<RemoteControlGroup[]> {
  const out: RemoteControlGroup[] = []
  for (const g of await readSettingsGroups(accounts)) {
    if ('why' in g)
      out.push({
        file: g.file,
        accounts: g.accounts,
        state: g.why === 'no-settings' ? 'missing' : 'blocked',
        why: g.why,
        reason: g.reason,
        undo: false,
      })
    else
      out.push({
        file: g.file,
        accounts: g.accounts,
        state: stateOf(g.obj[RC_KEY]),
        undo: await rc.undoable(ctx.stateDir, g.file, g.obj),
      })
  }
  return out
}

// WHY: copied into the Panel page with `toString()`, so it may use nothing outside its own body.
export function remoteControlTodo<G extends { state: string }>(groups: readonly G[], to: 'on' | 'off'): G[] {
  return groups.filter((g) => g.state === 'default' || g.state === (to === 'on' ? 'off' : 'on'))
}

export function remoteControlNothingToDo(
  action: 'on' | 'off' | 'undo',
  groups: readonly RemoteControlGroup[],
): RemoteControlChange {
  if (action === 'undo') return { ok: false, results: [], message: 'There is nothing from sideby to undo.' }
  if (!groups.length)
    return { ok: false, results: [], message: 'No Claude accounts found, so nothing was changed.' }
  const stuck = groups.find((g) => g.state === 'blocked' || (action === 'on' && g.state === 'missing'))
  return {
    ok: false,
    results: [],
    message: stuck
      ? `Nothing was changed: ${stuck.reason}`
      : action === 'on'
        ? 'Remote Control already starts by itself (already on, nothing changed).'
        : 'Remote Control already does not start by itself (already off, nothing changed).',
  }
}

export async function setRemoteControl(
  accounts: readonly Account[],
  ctx: ReadContext,
  to: boolean,
): Promise<RemoteControlChange> {
  const groups = await remoteControlGroups(accounts, ctx)
  const todo = remoteControlTodo(groups, to ? 'on' : 'off')
  if (todo.length === 0) return remoteControlNothingToDo(to ? 'on' : 'off', groups)
  const results = await rc.set(
    ctx.stateDir,
    todo,
    to,
    (v) => (v === to ? `It was turned ${to ? 'on' : 'off'} meanwhile; nothing changed.` : null),
    to ? 'Turned on.' : 'Turned off.',
  )
  const ok = results.every((r) => r.ok)
  return {
    ok,
    results,
    message: !ok
      ? 'Some files could not be changed; see each line.'
      : to
        ? 'Done. New sessions connect to claude.ai and the Claude app by themselves, where every device signed in to that account can read them; restart sessions that are already running.'
        : 'Done. New sessions no longer connect to claude.ai by themselves; restart sessions that are already running. You can still start it in a session with /remote-control.',
  }
}

export const turnRemoteControlOff = (accounts: readonly Account[], ctx: ReadContext) =>
  setRemoteControl(accounts, ctx, false)

export const turnRemoteControlOn = (accounts: readonly Account[], ctx: ReadContext) =>
  setRemoteControl(accounts, ctx, true)

export function groupsToUndo(groups: readonly RemoteControlGroup[]): RemoteControlGroup[] {
  return groups.filter((g) => g.undo)
}

export async function undoRemoteControlOff(
  accounts: readonly Account[],
  ctx: ReadContext,
): Promise<RemoteControlChange> {
  const todo = groupsToUndo(await remoteControlGroups(accounts, ctx))
  if (todo.length === 0) return remoteControlNothingToDo('undo', [])
  const results = await rc.undo(ctx.stateDir, todo)
  const ok = results.length > 0 && results.every((r) => r.ok)
  return {
    ok,
    results,
    message: ok
      ? 'Undone. New sessions go back to the previous setting.'
      : 'Some files could not be put back; see each line.',
  }
}
