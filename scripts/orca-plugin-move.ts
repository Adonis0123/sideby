// ADR-0119: `pnpm local` moves the installed Orca plugin between sideby's own two folders, and Orca asks for a new
// approval for each move or added access. This maintainer script gives it; the product never passes `--approve`.
import { realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { globalPkg, type LocalDirs, pkgDir } from '../src/core/local-build.ts'
import {
  linuxToWslUnc,
  ORCA_PLUGIN_KEY,
  readInstalledOrcaPlugin,
  resolveOrcaCli,
  resolveWslDistro,
  resolveWslMount,
  runOrcaPluginUpdate,
  wslUncToLinux,
} from '../src/core/orca-plugin.ts'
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

const matchesFolder = (raw: unknown, folders: ReadonlySet<string>, distro?: string): boolean => {
  const s = String(raw)
  if (folders.has(s)) return true
  const unix = wslUncToLinux(s, distro)
  return Boolean(unix && folders.has(unix))
}

/** ADR-0119: the fingerprint to approve and the access it adds; null unless it is this plugin from `folders`. */
export function approvable(
  data: Json | undefined,
  folders: ReadonlySet<string>,
  distro?: string,
): { fingerprint: string; added: string[] } | null {
  const source = data?.source as Json | undefined
  const update = data?.update as { growth?: Json; repositoryMoved?: Json } | undefined
  const moved = update?.repositoryMoved
  const fingerprint = data?.approvalFingerprint
  if (
    data?.pluginKey !== ORCA_PLUGIN_KEY ||
    source?.kind !== 'local-path' ||
    !matchesFolder(source.path, folders, distro) ||
    (moved && !(matchesFolder(moved.from, folders, distro) && matchesFolder(moved.to, folders, distro))) ||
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
  opts: { home?: string; windowsFromWsl?: boolean; wslDistro?: string; wslMount?: string | null } = {},
): Promise<boolean> {
  const real = (p: string) => realpath(p).catch(() => p)
  // WHY: only the package folder may be a link (`pnpm local` makes one); a linked `mods/orca` could lead anywhere.
  const packages = [pkgDir(d), globalPkg(d)]
  const inside = (p: string) => join(p, 'mods', 'orca')
  const folders = new Set([...packages, ...(await Promise.all(packages.map(real)))].map(inside))
  const target = await real(inside(active))
  if (!folders.has(target)) return false
  const home = opts.home ?? env.HOME
  // ADR-0152: Orca keeps a catalog copy up to date, and a folder install beside it would be a second one.
  if (home && (await readInstalledOrcaPlugin(home, env).catch(() => null))?.catalog) return false
  const windowsFromWsl =
    opts.windowsFromWsl ??
    (home
      ? await readInstalledOrcaPlugin(home, env, process.platform, {
          ...(opts.wslMount !== undefined ? { wslMount: opts.wslMount } : {}),
        })
          .then((i) => i.host === 'windows-wsl')
          .catch(() => false)
      : false)
  const distro = windowsFromWsl
    ? await resolveWslDistro(env, { ...(opts.wslDistro ? { wslDistro: opts.wslDistro } : {}) })
    : undefined
  if (windowsFromWsl && !distro) return false
  const installTarget = windowsFromWsl && distro ? linuxToWslUnc(target, distro) : target
  let run = exec
  if (!run) {
    const mount =
      windowsFromWsl && home
        ? resolveWslMount(home, env, process.platform, {
            ...(opts.wslMount !== undefined ? { wslMount: opts.wslMount } : {}),
          })
        : undefined
    const bin = await resolveOrcaCli(env, process.platform, {
      windowsFromWsl,
      ...(mount ? { wslMount: mount } : {}),
    })
    if (!bin) return false
    run = (args) => runOrcaPluginUpdate(bin, args, env, { windowsFromWsl })
  }
  const install = ['plugin', 'install', installTarget, '--json']
  const first = await run(install)
  const answer = parse(first.stdout)
  if (first.code === 0) return answer.ok === true
  const ask = approvable((answer.error as { data?: Json } | undefined)?.data, folders, distro)
  if (!ask) return false
  const second = await run([...install, '--approve', ask.fingerprint])
  const ok = second.code === 0 && parse(second.stdout).ok === true
  if (ok && ask.added.length) console.log(`The Orca plugin was given new access: ${ask.added.join(', ')}.`)
  return ok
}
