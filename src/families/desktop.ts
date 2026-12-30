// Desktop Apps of the built-in Families (spec §3.20, ADR-0015) and apps with App Profiles (ADR-0019). Internal on
// purpose: not part of the public FamilyDef, so plugin Families cannot declare one in v1.
import { claudeDesktop } from './claude/desktop.ts'
import { codexDesktop } from './codex/desktop.ts'
import { grokBot } from './grok/bot.ts'

export interface DesktopAppDef {
  family: string
  title: string
  bundleId: string
  bundleNames: readonly string[]
  installUrl: string
  openArgs(app: string, dir: string, appData: string): string[]
  clearVars: readonly string[]
  signInInApp: boolean
  sharedFiles: readonly { path: string; mainPath: string; key?: string }[]
}

const DESKTOP_APPS: ReadonlyMap<string, DesktopAppDef> = new Map(
  [claudeDesktop, codexDesktop].map((d) => [d.family, d]),
)

export function desktopDef(familyId: string): DesktopAppDef | undefined {
  return DESKTOP_APPS.get(familyId)
}

export interface ProfileAppDef {
  id: string
  title: string
  bundleId: string
  bundleNames: readonly string[]
  installUrl: string
  openArgs(app: string, appData: string): string[]
  clearVars: readonly string[]
  mainUserData: string
  statusFile: string
  relatedFamily: string
}

export const PROFILE_APPS: readonly ProfileAppDef[] = [grokBot]

export function profileAppFor(familyId: string): ProfileAppDef | undefined {
  return PROFILE_APPS.find((p) => p.relatedFamily === familyId)
}
