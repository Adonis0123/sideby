// ADR-0119: `pnpm local` moves the installed Orca plugin between sideby's own two folders, and Orca asks for a new
// approval for each move. This maintainer script gives it for that move alone; the product never passes `--approve`.
import { realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { globalPkg, type LocalDirs, pkgDir } from '../src/core/local-build.ts'
import { ORCA_PLUGIN_KEY, resolveOrcaCli, runOrcaPluginUpdate } from '../src/core/orca-plugin.ts'
import type { Env } from '../src/types.ts'

type Exec = (args: string[]) => Promise<{ code: number; stdout: string }>
type Json = Record<string, unknown>

const parse = (text: string): Json => {
  try {
    return JSON.parse(text) as Json
  } catch {
    return {}
  }
}

/** ADR-0119: the fingerprint to approve, or null unless Orca reports a move between `folders` that grants nothing more. */
export function approvableMove(data: Json | undefined, folders: ReadonlySet<string>): string | null {
  const update = data?.update as { growth?: Json; repositoryMoved?: Json } | undefined
  const growth = update?.growth
  const moved = update?.repositoryMoved
  const none = (v: unknown) => Array.isArray(v) && v.length === 0
  const fp = data?.approvalFingerprint
  return data?.pluginKey === ORCA_PLUGIN_KEY &&
    growth?.execution === null &&
    none(growth.capabilities) &&
    none(growth.contributions) &&
    folders.has(String(moved?.from)) &&
    folders.has(String(moved?.to)) &&
    typeof fp === 'string' &&
    /^ap1-[a-f0-9]{16,128}$/i.test(fp)
    ? fp
    : null
}

export async function moveOrcaPlugin(
  d: LocalDirs,
  active: string,
  env: Env = process.env,
  exec?: Exec,
): Promise<boolean> {
  const real = (p: string) => realpath(p).catch(() => p)
  const target = await real(join(active, 'mods', 'orca'))
  const own = [pkgDir(d), globalPkg(d)].map((p) => join(p, 'mods', 'orca'))
  const folders = new Set([...own, ...(await Promise.all(own.map(real)))])
  if (!folders.has(target)) return false
  let run = exec
  if (!run) {
    const bin = await resolveOrcaCli(env)
    if (!bin) return false
    run = (args) => runOrcaPluginUpdate(bin, args, env)
  }
  const install = ['plugin', 'install', target, '--json']
  const first = await run(install)
  const answer = parse(first.stdout)
  if (first.code === 0) return answer.ok === true
  const fp = approvableMove((answer.error as { data?: Json } | undefined)?.data, folders)
  if (!fp) return false
  const second = await run([...install, '--approve', fp])
  return second.code === 0 && parse(second.stdout).ok === true
}
