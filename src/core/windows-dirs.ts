// Windows' own folders as WSL sees them (spec §3.24, §3.28, ADR-0119): one `cmd.exe` call names the current Windows
// user's `%LOCALAPPDATA%`, `%APPDATA%` and the Program Files folders, so sideby never guesses between the users under `C:\Users`.
import { join } from 'node:path'

export interface WindowsDir {
  win: string
  unix: string
}

export interface WindowsDirs {
  localAppData?: WindowsDir
  appData?: WindowsDir
  programs: WindowsDir[]
}

export type WindowsExec = (file: string, args: readonly string[]) => Promise<{ code: number; stdout: string }>

export function toUnix(win: string, mount: string): string | undefined {
  const m = /^([A-Za-z]):\\(.*)$/.exec(win.trim())
  if (!m) return undefined
  return join(mount, (m[1] as string).toLowerCase(), ...(m[2] as string).split('\\').filter(Boolean))
}

const memo = new Map<string, WindowsDirs>()

export async function askWindowsDirs(exec: WindowsExec, mount: string): Promise<WindowsDirs | null> {
  const hit = memo.get(mount)
  if (hit) return hit
  const r = await exec(join(mount, 'c', 'Windows', 'System32', 'cmd.exe'), [
    '/d',
    '/c',
    'echo %LOCALAPPDATA%^|%ProgramFiles%^|%ProgramFiles(x86)%^|%APPDATA%',
  ]).catch(() => null)
  const parts = r?.code === 0 ? r.stdout.trim().split('|') : []
  const dir = (win: string | undefined) => {
    const unix = win ? toUnix(win, mount) : undefined
    return win && unix ? { win: win.trim(), unix } : undefined
  }
  const local = dir(parts[0])
  if (!local) return null
  // WHY: fall back to sibling `AppData\Roaming` when a 3-field stub omits `%APPDATA%` (ADR-0119).
  const roaming =
    dir(parts[3]) ??
    (/\\AppData\\Local$/i.test(local.win)
      ? dir(local.win.replace(/\\AppData\\Local$/i, '\\AppData\\Roaming'))
      : undefined)
  const found: WindowsDirs = {
    localAppData: local,
    ...(roaming ? { appData: roaming } : {}),
    programs: [dir(parts[1]), dir(parts[2])].filter((d) => d !== undefined),
  }
  memo.set(mount, found)
  return found
}
