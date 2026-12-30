import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

let cached: string | undefined

export function packageVersion(): string {
  if (cached) return cached
  for (const rel of ['../../package.json', '../../../package.json']) {
    try {
      const pkg = JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8')) as {
        name?: string
        version?: string
      }
      if (pkg.name === 'sideby' && pkg.version) {
        cached = pkg.version
        return cached
      }
    } catch {}
  }
  cached = '0.0.0'
  return cached
}

/**
 * WHY: the folder of the sideby package this code runs from (the checkout, or the folder above `dist/`): the first
 * candidate whose package.json is sideby's. A file shipped in the package is looked up only there, never in a folder
 * above it.
 */
export function packageRoot(): string | undefined {
  for (const rel of ['../../', '../../../']) {
    const dir = new URL(rel, import.meta.url)
    try {
      const pkg = JSON.parse(readFileSync(new URL('package.json', dir), 'utf8')) as { name?: string }
      if (pkg.name === 'sideby') return fileURLToPath(dir)
    } catch {
      // WHY: the next layout.
    }
  }
  return undefined
}

let cachedBuild: string | undefined

export function buildId(env: NodeJS.ProcessEnv = process.env): string {
  if (env.SIDEBY_BUILD_ID) return `${packageVersion()}+${env.SIDEBY_BUILD_ID}`
  if (cachedBuild) return cachedBuild
  let id = 'source'
  try {
    const data = JSON.parse(readFileSync(new URL('../../build.json', import.meta.url), 'utf8')) as {
      id?: unknown
    }
    if (typeof data.id === 'string' && data.id) id = data.id
  } catch {}
  cachedBuild = `${packageVersion()}+${id}`
  return cachedBuild
}

export interface LocalBuild {
  commit: string
  dirty: boolean
  builtAt: string
}

export function parseLocalBuild(data: unknown): LocalBuild | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  if (d.local !== true) return null
  return {
    commit: typeof d.commit === 'string' ? d.commit : '',
    dirty: d.dirty === true,
    builtAt: typeof d.builtAt === 'string' ? d.builtAt : '',
  }
}

let cachedLocal: LocalBuild | null | undefined

export function localBuild(): LocalBuild | null {
  if (cachedLocal !== undefined) return cachedLocal
  try {
    cachedLocal = parseLocalBuild(
      JSON.parse(readFileSync(new URL('../../build.json', import.meta.url), 'utf8')),
    )
  } catch {
    cachedLocal = null
  }
  return cachedLocal
}

type Parsed = { core: [number, number, number]; pre: string[] }
// WHY: only semver's own characters, so a registry's answer never carries a terminal escape into the notice.
const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/
export function parseVersion(v: string): Parsed | null {
  const m = VERSION.exec(v.trim())
  return m ? { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [] } : null
}

function comparePre(a: string, b: string): number {
  const na = /^\d+$/.test(a)
  const nb = /^\d+$/.test(b)
  if (na && nb) return Math.sign(Number(a) - Number(b))
  if (na !== nb) return na ? -1 : 1
  return a < b ? -1 : a > b ? 1 : 0
}

export function compareVersions(a: string, b: string): number | null {
  const pa = parseVersion(a)
  const pb = parseVersion(b)
  if (!pa || !pb) return null
  for (let i = 0; i < 3; i++) if (pa.core[i] !== pb.core[i]) return pa.core[i]! < pb.core[i]! ? -1 : 1
  if (!pa.pre.length || !pb.pre.length) return Math.sign(pb.pre.length - pa.pre.length)
  for (let i = 0; i < Math.min(pa.pre.length, pb.pre.length); i++) {
    const c = comparePre(pa.pre[i]!, pb.pre[i]!)
    if (c) return c
  }
  return Math.sign(pa.pre.length - pb.pre.length)
}
