// Sign in in a private window (ADR-0123, spec §3.21): `sideby login` points a Host that reads `BROWSER` at a script
// that opens the Host's own sign-in link in a private window, so the page does not reuse the browser's login.
import { homedir } from 'node:os'
import { join } from 'node:path'
import { ownedFolder, statOrNull, writeFileAtomic } from './fs-safe.ts'

/** The browsers tried, in order, with the flag that opens a private window. */
const BROWSERS: readonly { app: string; flag: string }[] = [
  { app: 'Google Chrome', flag: '--incognito' },
  { app: 'Microsoft Edge', flag: '--inprivate' },
  { app: 'Brave Browser', flag: '--incognito' },
  { app: 'Chromium', flag: '--incognito' },
  { app: 'Firefox', flag: '--private-window' },
]

/** Families whose sign-in hands its link to `BROWSER` (Claude Code 2.1.341, 2026-12-12). */
export const PRIVATE_SIGN_IN_FAMILIES: ReadonlySet<string> = new Set(['claude'])

export interface PrivateBrowser {
  app: string
  flag: string
}

/** The first browser of `BROWSERS` installed in /Applications or ~/Applications; undefined off macOS or with none. */
export async function findPrivateBrowser(
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): Promise<PrivateBrowser | undefined> {
  if (platform !== 'darwin') return undefined
  for (const b of BROWSERS)
    for (const dir of ['/Applications', join(home, 'Applications')])
      if ((await statOrNull(join(dir, `${b.app}.app`)))?.isDirectory()) return b
  return undefined
}

/** The script `BROWSER` names: it runs `open -na <app> --args <flag> <link>` and nothing else. */
export function privateBrowserScript(b: PrivateBrowser): string {
  const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`
  return `#!/bin/sh\n# Written by sideby (ADR-0123): opens a sign-in link in a ${b.app} private window.\nexec /usr/bin/open -na ${q(b.app)} --args ${b.flag} "$1"\n`
}

/**
 * Writes the script into `<stateDir>/bin` (folder 700, file 700) and returns its path. The folder must be a real
 * folder of the user (`ownedFolder`), so the script is never written through a link out of the state folder.
 */
export async function writePrivateBrowserScript(stateDir: string, b: PrivateBrowser): Promise<string> {
  const dir = await ownedFolder(stateDir, ['bin'], { create: true, private: true })
  if (!dir) throw new Error(`could not make ${join(stateDir, 'bin')}`)
  const path = join(dir, 'private-browser')
  await writeFileAtomic(path, privateBrowserScript(b), 0o700)
  return path
}
