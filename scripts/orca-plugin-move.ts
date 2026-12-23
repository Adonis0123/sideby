// ADR-0119: `pnpm local` moves the installed Orca plugin between sideby's own two folders, and Orca asks for a new
// approval for each move or added access. This maintainer script gives it; the product never passes `--approve`.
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

/** ADR-0119: the fingerprint to approve and the access it adds; null unless it is this plugin from `folders`. */
export function approvable(
  data: Json | undefined,
  folders: ReadonlySet<string>,
): { fingerprint: string; added: string[] } | null {
  const source = data?.source as Json | undefined
  const update = data?.update as { growth?: Json; repositoryMoved?: Json } | undefined
  const moved = update?.repositoryMoved
  const fingerprint = data?.approvalFingerprint
  if (
    data?.pluginKey !== ORCA_PLUGIN_KEY ||
    source?.kind !== 'local-path' ||
    !folders.has(String(source.path)) ||
    (moved && !(folders.has(String(moved.from)) && folders.has(String(moved.to)))) ||
    typeof fingerprint !== 'string' ||
    !/^ap1-[a-f0-9]{16,128}$/i.test(fingerprint)
  )
    return null
  const growth = update?.growth
  const items = [growth?.capabilities, growth?.contributions].flatMap((v) => (Array.isArray(v) ? v : []))
  const added = items.map((v) => (typeof v === 'string' ? v : [v?.kind, v?.name].filter(Boolean).join(' ')))
  if (growth?.execution) added.unshift(String(growth.execution))
  return { fingerprint, added: added.filter(Boolean) }
}

export async function moveOrcaPlugin(
  d: LocalDirs,
  active: string,
  env: Env = process.env,
  exec?: Exec,
): Promise<boolean> {
  const real = (p: string) => realpath(p).catch(() => p)
  // WHY: only the package folder may be a link (`pnpm local` makes one); a linked `mods/orca` could lead anywhere.
  const packages = [pkgDir(d), globalPkg(d)]
  const inside = (p: string) => join(p, 'mods', 'orca')
  const folders = new Set([...packages, ...(await Promise.all(packages.map(real)))].map(inside))
  const target = await real(inside(active))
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
  const ask = approvable((answer.error as { data?: Json } | undefined)?.data, folders)
  if (!ask) return false
  const second = await run([...install, '--approve', ask.fingerprint])
  const ok = second.code === 0 && parse(second.stdout).ok === true
  if (ok && ask.added.length) console.log(`The Orca plugin was given new access: ${ask.added.join(', ')}.`)
  return ok
}
