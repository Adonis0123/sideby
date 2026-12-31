// WHY: in a normal window the sign-in page would reuse the login the browser already has (ADR-0123).
import { homedir } from 'node:os'
import { join } from 'node:path'
import { ownedFolder, statOrNull, writeFileAtomic } from './fs-safe.ts'

const BROWSERS: readonly { app: string; flag: string }[] = [
  { app: 'Google Chrome', flag: '--incognito' },
  { app: 'Microsoft Edge', flag: '--inprivate' },
  { app: 'Brave Browser', flag: '--incognito' },
  { app: 'Chromium', flag: '--incognito' },
  { app: 'Firefox', flag: '--private-window' },
]

export const PRIVATE_SIGN_IN_FAMILIES: ReadonlySet<string> = new Set(['claude'])

export interface PrivateBrowser {
  app: string
  flag: string
}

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

export function privateBrowserScript(b: PrivateBrowser): string {
  const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`
  return `#!/bin/sh\n# Written by sideby (ADR-0123): opens a sign-in link in a ${b.app} private window.\nexec /usr/bin/open -na ${q(b.app)} --args ${b.flag} "$1"\n`
}

export async function writePrivateBrowserScript(stateDir: string, b: PrivateBrowser): Promise<string> {
  const dir = await ownedFolder(stateDir, ['bin'], { create: true, private: true })
  if (!dir) throw new Error(`could not make ${join(stateDir, 'bin')}`)
  const path = join(dir, 'private-browser')
  await writeFileAtomic(path, privateBrowserScript(b), 0o700)
  return path
}
