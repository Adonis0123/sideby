import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { type AutostartContext, defaultExec, launchctlNote } from '../core/autostart.ts'
import { editConfigPath, loadConfig } from '../core/config.ts'
import { UserError } from '../core/errors.ts'
import { writeFileAtomic } from '../core/fs-safe.ts'
import { MENUBAR_RELOAD } from './strings.ts'

// WHY: kept here so the CLI and the Panel handler do not load snapshot.ts, page-logic.ts and script.ts.
export type MenubarSort = 'order' | 'room'

export function menubarSort(value: string | undefined): MenubarSort {
  return value === 'room' ? 'room' : 'order'
}

export interface MenubarHotkey {
  keyCode: number
  modifiers: number
  label: string
}

export const DEFAULT_MENUBAR_HOTKEY = 'opt+x'

const KEY_CODES: Record<string, number> = {
  a: 0,
  s: 1,
  d: 2,
  f: 3,
  h: 4,
  g: 5,
  z: 6,
  x: 7,
  c: 8,
  v: 9,
  b: 11,
  q: 12,
  w: 13,
  e: 14,
  r: 15,
  y: 16,
  t: 17,
  '1': 18,
  '2': 19,
  '3': 20,
  '4': 21,
  '6': 22,
  '5': 23,
  '9': 25,
  '7': 26,
  '8': 28,
  '0': 29,
  o: 31,
  u: 32,
  i: 34,
  p: 35,
  l: 37,
  j: 38,
  k: 40,
  n: 45,
  m: 46,
}

const MODIFIERS = [
  ['ctrl', 4096, '⌃'],
  ['opt', 2048, '⌥'],
  ['shift', 512, '⇧'],
  ['cmd', 256, '⌘'],
] as const

export function menubarHotkey(value: string | undefined): MenubarHotkey | null {
  const parts = (value ?? DEFAULT_MENUBAR_HOTKEY).toLowerCase().split('+')
  const key = parts.pop()!
  const keyCode = KEY_CODES[key]
  if (keyCode === undefined || !parts.length) return null
  const mods = MODIFIERS.filter(([name]) => parts.includes(name))
  if (mods.length !== parts.length) return null
  return {
    keyCode,
    modifiers: mods.reduce((n, [, flag]) => n + flag, 0),
    label: mods.map(([, , sign]) => sign).join('') + key.toUpperCase(),
  }
}

// WHY: a fixed list, because `RegisterEventHotKey` accepts even combinations macOS already uses (macOS 27).
const RESERVED: Record<string, string> = {
  'cmd+q': 'quits the app in front',
  'cmd+w': 'closes the window in front',
  'cmd+h': 'hides the app in front',
  'cmd+m': 'minimizes the window in front',
  'cmd+c': 'copies',
  'cmd+v': 'pastes',
  'cmd+x': 'cuts',
  'cmd+z': 'undoes',
  'cmd+a': 'selects all',
  'cmd+s': 'saves',
  'shift+cmd+3': 'takes a screenshot',
  'shift+cmd+4': 'takes a screenshot',
  'shift+cmd+5': 'opens the screenshot tool',
  'opt+cmd+d': 'shows and hides the Dock',
  'opt+cmd+h': 'hides the other apps',
  'ctrl+cmd+q': 'locks the screen',
  'ctrl+cmd+f': 'turns full screen on and off',
}

const ORDER = ['ctrl', 'opt', 'shift', 'cmd'] as const

export type HotkeyProblemCode = 'hotkey.invalid' | 'hotkey.needs-modifier' | 'hotkey.reserved'

export type HotkeyCheck =
  | { ok: true; keys: string; hotkey: MenubarHotkey | null }
  | { ok: false; code: HotkeyProblemCode; message: string }

export function checkHotkey(value: string): HotkeyCheck {
  const v = value.trim().toLowerCase().replace(/\s+/g, '')
  if (v === 'off') return { ok: true, keys: 'off', hotkey: null }
  if (v === 'default' || v === DEFAULT_MENUBAR_HOTKEY)
    return { ok: true, keys: DEFAULT_MENUBAR_HOTKEY, hotkey: menubarHotkey(DEFAULT_MENUBAR_HOTKEY) }
  const parts = v.split('+').map((p) => (p === 'option' || p === 'alt' ? 'opt' : p === 'command' ? 'cmd' : p))
  const key = parts.pop() ?? ''
  const mods = ORDER.filter((m) => parts.includes(m))
  const keys = [...mods, key].join('+')
  const hotkey = parts.length && mods.length === parts.length ? menubarHotkey(keys) : null
  if (!hotkey)
    return {
      ok: false,
      code: 'hotkey.invalid',
      message: `"${value}" is not a shortcut sideby can use; write modifiers and one letter or digit, such as opt+x, or off`,
    }
  if (!mods.includes('cmd') && !mods.includes('ctrl') && !mods.includes('opt'))
    return {
      ok: false,
      code: 'hotkey.needs-modifier',
      message: `${hotkey.label} would fire while you type; add opt, cmd or ctrl, such as opt+${key}`,
    }
  const reserved = RESERVED[keys]
  if (reserved)
    return {
      ok: false,
      code: 'hotkey.reserved',
      message: `${hotkey.label} ${reserved} in macOS; pick another, such as ctrl+opt+${key}`,
    }
  return { ok: true, keys, hotkey }
}

export interface HotkeyState {
  label: string
  registered: boolean
  at: string
}

export interface IconState {
  visible: boolean
  at: string
}

export interface MenubarState {
  hotkey?: HotkeyState
  icon?: IconState
}

const stateFile = (stateDir: string) => join(stateDir, 'menubar.json')

export async function readMenubarState(stateDir: string): Promise<MenubarState> {
  try {
    const v = JSON.parse(await readFile(stateFile(stateDir), 'utf8')) as MenubarState
    const h = v.hotkey
    const i = v.icon
    return {
      ...(h && typeof h.label === 'string' && typeof h.registered === 'boolean' ? { hotkey: h } : {}),
      ...(i && typeof i.visible === 'boolean' && typeof i.at === 'string' ? { icon: i } : {}),
    }
  } catch {
    return {}
  }
}

export async function writeMenubarState(stateDir: string, patch: MenubarState): Promise<void> {
  const next = { ...(await readMenubarState(stateDir)), ...patch }
  await mkdir(stateDir, { recursive: true, mode: 0o700 })
  await writeFileAtomic(stateFile(stateDir), `${JSON.stringify(next, null, 2)}\n`)
}

export async function readHotkeyState(stateDir: string): Promise<HotkeyState | null> {
  return (await readMenubarState(stateDir)).hotkey ?? null
}

export function writeHotkeyState(stateDir: string, state: HotkeyState): Promise<void> {
  return writeMenubarState(stateDir, { hotkey: state })
}

export function iconView(state: IconState | undefined, now: Date): { visible: boolean | null } {
  const fresh = state && now.getTime() - Date.parse(state.at) < 15 * 60_000
  return { visible: fresh ? state.visible : null }
}

export async function nudgeMenubar(ctx: AutostartContext): Promise<boolean> {
  if ((ctx.platform ?? process.platform) !== 'darwin' || launchctlNote(ctx)) return false
  const post = `ObjC.import('Foundation'); $.NSDistributedNotificationCenter.defaultCenter.postNotificationNameObjectUserInfoDeliverImmediately($('${MENUBAR_RELOAD}'), $(), $(), true); ''`
  const r = await (ctx.exec ?? defaultExec)('/usr/bin/osascript', ['-l', 'JavaScript', '-e', post])
  return r.code === 0
}

export interface HotkeyView {
  keys: string
  label: string
  enabled: boolean
  isDefault: boolean
  registered: boolean | null
  problem?: { code: HotkeyProblemCode; message: string }
}

export function hotkeyView(configured: string | undefined, state: HotkeyState | null): HotkeyView {
  const keys = configured ?? DEFAULT_MENUBAR_HOTKEY
  const hotkey = menubarHotkey(keys)
  const label = hotkey?.label ?? ''
  const check = keys === 'off' ? null : checkHotkey(keys)
  return {
    keys,
    label,
    enabled: hotkey !== null,
    isDefault: keys === DEFAULT_MENUBAR_HOTKEY,
    registered: hotkey && state && state.label === label ? state.registered : null,
    ...(check && !check.ok ? { problem: { code: check.code, message: check.message } } : {}),
  }
}

export const MENU_BAR_SETTINGS_URL = 'x-apple.systempreferences:com.apple.ControlCenter-Settings.extension'

export async function openMenuBarSettings(ctx: AutostartContext): Promise<boolean> {
  if ((ctx.platform ?? process.platform) !== 'darwin') return false
  const r = await (ctx.exec ?? defaultExec)('/usr/bin/open', [MENU_BAR_SETTINGS_URL])
  return r.code === 0
}

export async function setMenubarHotkey(opts: {
  configFile: string
  stateDir: string
  value: string
  ctx: AutostartContext
}): Promise<{ changed: boolean; nudged: boolean; hotkey: HotkeyView }> {
  const check = checkHotkey(opts.value)
  if (!check.ok) throw new UserError(check.message, { code: check.code })
  const next = check.keys === DEFAULT_MENUBAR_HOTKEY ? undefined : check.keys
  const r = await editConfigPath(opts.configFile, 'menubar.hotkey', next)
  const nudged = r.changed ? await nudgeMenubar(opts.ctx) : false
  const config = await loadConfig(opts.configFile)
  return {
    changed: r.changed,
    nudged,
    hotkey: hotkeyView(config.menubar?.hotkey, await readHotkeyState(opts.stateDir)),
  }
}

export interface SortView {
  sort: MenubarSort
  isDefault: boolean
}

export function sortView(configured: string | undefined): SortView {
  const sort = menubarSort(configured)
  return { sort, isDefault: sort === 'order' }
}

export async function setMenubarSort(opts: {
  configFile: string
  value: string
  ctx: AutostartContext
}): Promise<{ changed: boolean; nudged: boolean } & SortView> {
  const v = opts.value.trim().toLowerCase()
  if (v !== 'order' && v !== 'room' && v !== 'default')
    throw new UserError(
      `"${opts.value}" is not an account order; use room (by available quota) or order (the default)`,
      { code: 'sort.invalid' },
    )
  const r = await editConfigPath(opts.configFile, 'menubar.sort', v === 'room' ? 'room' : undefined)
  const nudged = r.changed ? await nudgeMenubar(opts.ctx) : false
  return { changed: r.changed, nudged, ...sortView((await loadConfig(opts.configFile)).menubar?.sort) }
}
