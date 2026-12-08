import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Config } from '../core/config.ts'
import { writeFileAtomic } from '../core/fs-safe.ts'
import { expandUserPath } from '../core/paths.ts'
import type {
  FamilyDef,
  FamilyLimitReset,
  FamilyLogo,
  FamilyWebsite,
  HookEvent,
  HookFilter,
  HookHandler,
  Plugin,
  PluginApi,
  ProjectCategoriesDef,
} from '../types.ts'
import { HOOK_TIMEOUT_MS, HookAbort, type HookBus } from './bus.ts'

export interface PluginManifest {
  name: string
  version: string
  description?: string
  main?: string
  userConfig?: Record<string, { type?: string; default?: unknown; title?: string; description?: string }>
}

export interface LoadedPlugin {
  name: string
  version: string
  source: 'builtin' | string
  description?: string
  families: string[]
  config: Record<string, unknown>
}

export interface PluginLoadError {
  /** Plugin directory, or the plugin name when known. */
  where: string
  message: string
}

export interface BuiltinPlugin {
  plugin: Plugin
  version: string
  description: string
  /** Built-in Plugins that stay off unless the config enables them. */
  defaultEnabled: boolean
}

export interface LoadResult {
  plugins: LoadedPlugin[]
  errors: PluginLoadError[]
  families: Map<string, FamilyDef>
  familyOwner: Map<string, string>
  /** The first Plugin's Project Categories, and who registered it. */
  categories?: { def: ProjectCategoriesDef; owner: string }
}

function trustProblem(path: string, st: import('node:fs').Stats): string | null {
  const uid = process.getuid?.()
  if (uid !== undefined && st.uid !== uid) return `${path} is owned by another user`
  if ((st.mode & 0o022) !== 0) return `${path} is writable by group or others; run \`chmod go-w "${path}"\``
  return null
}

/** Rejects plugin files other users could have written: plugins run with the user's full permissions. */
export async function checkTrusted(path: string): Promise<string | null> {
  return trustProblem(path, await stat(path))
}

/**
 * checkTrusted for a directory and everything under it, at any depth; symlinks are judged by their
 * targets and each real directory is visited once, so a link cycle cannot loop forever.
 */
export async function checkTrustedTree(root: string, seen = new Set<string>()): Promise<string | null> {
  let st: import('node:fs').Stats
  try {
    st = await stat(root)
  } catch {
    return `${root} is missing or a dangling link`
  }
  const own = trustProblem(root, st)
  if (own) return own
  if (!st.isDirectory()) return null
  const real = await realpath(root)
  if (seen.has(real)) return null
  seen.add(real)
  const entries = (await readdir(root)).sort()
  // WHY: check sibling entries in parallel while preserving deterministic first-error ordering across sorted names.
  const results = await Promise.all(entries.map((e) => checkTrustedTree(join(root, e), seen)))
  return results.find((p) => p !== null) ?? null
}

/** SVG path data only: commands, numbers and separators, so a logo cannot carry markup or script. */
const LOGO_PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]+$/
const LOGO_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
export const MAX_LOGO_PATH = 20_000

/** Why a Family logo is unusable, or null when it is fine. The Panel draws it with DOM APIs, never as markup. */
export function logoProblem(logo: unknown): string | null {
  if (typeof logo !== 'object' || logo === null || Array.isArray(logo)) return 'logo must be an object'
  const { path, color, title, fillRule, gradients } = logo as Record<string, unknown>
  if (typeof path !== 'string' || !path.trim()) return 'logo.path must be a non-empty string'
  if (path.length > MAX_LOGO_PATH) return `logo.path is over ${MAX_LOGO_PATH} characters`
  if (!LOGO_PATH_RE.test(path))
    return 'logo.path may hold only SVG path commands, numbers, spaces, commas, dots, "+" and "-"'
  if (color !== undefined && (typeof color !== 'string' || !LOGO_COLOR_RE.test(color)))
    return 'logo.color must be a hex color such as #D97757'
  if (title !== undefined && (typeof title !== 'string' || title.length > 80))
    return 'logo.title must be a string of at most 80 characters'
  if (fillRule !== undefined && fillRule !== 'nonzero' && fillRule !== 'evenodd')
    return 'logo.fillRule must be "nonzero" or "evenodd"'
  if (gradients !== undefined) {
    if (!Array.isArray(gradients) || gradients.length > MAX_LOGO_GRADIENTS)
      return `logo.gradients must be a list of at most ${MAX_LOGO_GRADIENTS} washes`
    for (const g of gradients) {
      const { from, to, color: c } = (g ?? {}) as Record<string, unknown>
      if (!isLogoPoint(from) || !isLogoPoint(to))
        return 'each of logo.gradients needs `from` and `to` points such as [12, 2], numbers from -24 to 48'
      if (typeof c !== 'string' || !LOGO_COLOR_RE.test(c))
        return 'each of logo.gradients needs a hex `color` such as #3186FF'
    }
  }
  return null
}

const MAX_LOGO_GRADIENTS = 4
/** A point of a logo wash: two plain numbers near the 24x24 view box, so it reaches markup as nothing else. */
function isLogoPoint(p: unknown): boolean {
  return (
    Array.isArray(p) &&
    p.length === 2 &&
    p.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= -24 && n <= 48)
  )
}

// The url reaches `open` and, on WSL, `cmd.exe /c start`, so it holds no character a shell gives meaning to.
const WEBSITE_URL_RE =
  /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?:\/[A-Za-z0-9._~/-]*)?$/
const WEBSITE_ORIGIN_RE = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/

/** Why a Family website is unusable, or null when it is fine. */
export function websiteProblem(website: unknown): string | null {
  if (typeof website !== 'object' || website === null || Array.isArray(website))
    return 'website must be an object'
  const { url, match } = website as Record<string, unknown>
  if (typeof url !== 'string' || url.length > 200 || !WEBSITE_URL_RE.test(url))
    return 'website.url must be an https address such as https://example.com, with no query or fragment'
  if (match === undefined) return null
  if (typeof match !== 'object' || match === null || Array.isArray(match))
    return 'website.match must be { origin, signInId }'
  const { origin, signInId } = match as Record<string, unknown>
  if (typeof origin !== 'string' || !WEBSITE_ORIGIN_RE.test(origin))
    return 'website.match.origin must be an https origin such as https://example.com, with no path'
  if (typeof signInId !== 'function') return 'website.match.signInId must be a function'
  return null
}

/** Why a Family's `limitReset` is unusable (ADR-0072), or null when it is fine. */
export function limitResetProblem(limitReset: unknown): string | null {
  if (typeof limitReset !== 'object' || limitReset === null || Array.isArray(limitReset))
    return 'limitReset must be an object'
  const { use, vendorPage } = limitReset as Record<string, unknown>
  if (use === undefined && vendorPage === undefined) return 'limitReset needs use, vendorPage or both'
  if (use !== undefined && typeof use !== 'function') return 'limitReset.use must be a function'
  if (vendorPage !== undefined && (typeof vendorPage !== 'string' || !WEBSITE_URL_RE.test(vendorPage)))
    return 'limitReset.vendorPage must be an https address such as https://example.com/usage, with no query or fragment'
  return null
}

/** Only the known `limitReset` fields. */
function cleanLimitReset(r: FamilyLimitReset): FamilyLimitReset {
  return { ...(r.use ? { use: r.use } : {}), ...(r.vendorPage ? { vendorPage: r.vendorPage } : {}) }
}

/** Only the known website fields. */
function cleanWebsite(website: FamilyWebsite): FamilyWebsite {
  return {
    url: website.url,
    ...(website.match ? { match: { origin: website.match.origin, signInId: website.match.signInId } } : {}),
  }
}

/** Only the known logo fields, so nothing else a Plugin put on the object reaches the Panel. */
function cleanLogo(logo: FamilyLogo): FamilyLogo {
  return {
    path: logo.path,
    ...(logo.color ? { color: logo.color } : {}),
    ...(logo.title ? { title: logo.title } : {}),
    ...(logo.fillRule ? { fillRule: logo.fillRule } : {}),
    ...(logo.gradients?.length
      ? {
          gradients: logo.gradients.map((g) => ({
            from: [g.from[0], g.from[1]] as [number, number],
            to: [g.to[0], g.to[1]] as [number, number],
            color: g.color,
          })),
        }
      : {}),
  }
}

function settingsFor(config: Config, name: string, manifest?: PluginManifest): Record<string, unknown> {
  const defaults: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(manifest?.userConfig ?? {})) if ('default' in v) defaults[k] = v.default
  return { ...defaults, ...(config.plugins?.[name] ?? {}) }
}

async function register(
  plugin: Plugin,
  bus: HookBus,
  result: LoadResult,
  source: string,
  settings: Record<string, unknown>,
): Promise<string[]> {
  if (!plugin || typeof plugin.name !== 'string' || typeof plugin.register !== 'function')
    throw new Error(`${source}: default export must be { name, register(api) }`)
  // Stage everything the Plugin registers; commit only after register() succeeds, so a Plugin that fails
  // halfway leaves no Family and no hook behind.
  const stagedFamilies: FamilyDef[] = []
  const stagedHooks: (() => void)[] = []
  const stagedErrors: string[] = []
  let stagedCategories: ProjectCategoriesDef | undefined
  const api: PluginApi = {
    projectCategories(def: ProjectCategoriesDef) {
      if (!def || typeof def.categoriesOf !== 'function')
        throw new Error('projectCategories needs a categoriesOf(projects) function')
      if (result.categories || stagedCategories) {
        stagedErrors.push(
          `project categories already come from ${result.categories?.owner ?? plugin.name}; this one is not used`,
        )
        return
      }
      stagedCategories = {
        categoriesOf: def.categoriesOf,
        ...(typeof def.label === 'string' && def.label.trim()
          ? { label: def.label.trim().slice(0, 40) }
          : {}),
      }
    },
    family(def: FamilyDef) {
      // The id becomes part of account refs and shell function names.
      if (!/^[a-z][a-z0-9-]{0,31}$/.test(def.id))
        throw new Error(
          `family id "${def.id}" must be lowercase letters, digits or "-", starting with a letter`,
        )
      const owner = result.familyOwner.get(def.id)
      if (owner) throw new Error(`family ${def.id} is already provided by ${owner}`)
      if (stagedFamilies.some((f) => f.id === def.id)) throw new Error(`family ${def.id} is registered twice`)
      const shape = mainOnlyProblem(def)
      if (shape) throw new Error(`family ${def.id}: ${shape}`)
      // A bad logo or website costs only that field: the Family still loads.
      let clean: FamilyDef = def
      if (def.logo !== undefined) {
        const problem = logoProblem(def.logo)
        if (problem) {
          stagedErrors.push(`family ${def.id}: ${problem}; showing its initials instead`)
          const { logo: _dropped, ...rest } = clean
          clean = rest
        } else clean = { ...clean, logo: cleanLogo(def.logo) }
      }
      if (def.website !== undefined) {
        const problem = websiteProblem(def.website)
        if (problem) {
          stagedErrors.push(`family ${def.id}: ${problem}; it has no "Open in browser" until this is fixed`)
          const { website: _dropped, ...rest } = clean
          clean = rest
        } else clean = { ...clean, website: cleanWebsite(def.website) }
      }
      if (def.limitReset !== undefined) {
        const problem = limitResetProblem(def.limitReset)
        if (problem) {
          stagedErrors.push(`family ${def.id}: ${problem}; it offers no Limit Reset until this is fixed`)
          const { limitReset: _dropped, ...rest } = clean
          clean = rest
        } else clean = { ...clean, limitReset: cleanLimitReset(def.limitReset) }
      }
      if (def.history !== undefined) {
        const h = def.history as unknown as Record<string, unknown> | null
        const need = ['list', 'parse', 'messages', 'resumeArgs'].filter((k) => typeof h?.[k] !== 'function')
        const opt = ['toolText', 'titles'].filter((k) => h?.[k] !== undefined && typeof h[k] !== 'function')
        if (need.length || opt.length) {
          stagedErrors.push(
            `family ${def.id}: history needs ${[...need, ...opt].join(', ')} as functions; it has no Session History until this is fixed`,
          )
          const { history: _dropped, ...rest } = clean
          clean = rest
        }
      }
      stagedFamilies.push(clean)
    },
    on<E extends HookEvent>(event: E, a: HookFilter | HookHandler<E>, b?: HookHandler<E>) {
      const [filter, handler] = typeof a === 'function' ? [{}, a] : [a, b!]
      if (!Object.hasOwn(HOOK_TIMEOUT_MS, event)) throw new Error(`unknown hook event ${event}`)
      // Each hook sees its own Plugin's settings; env and args stay shared so mutations reach the Launch.
      const withConfig = ((ctx: { config: Record<string, unknown> }) =>
        handler({ ...ctx, config: settings } as never)) as HookHandler<E>
      stagedHooks.push(() => bus.add(plugin.name, event, filter, withConfig))
    },
    abort: (message: string) => new HookAbort(message),
    fs: {
      async writeFileAtomic(path, data, mode) {
        await writeFileAtomic(path, data, mode)
      },
    },
  }
  await plugin.register(api)
  for (const def of stagedFamilies) {
    result.families.set(def.id, def)
    result.familyOwner.set(def.id, plugin.name)
  }
  for (const add of stagedHooks) add()
  if (stagedCategories) result.categories = { def: stagedCategories, owner: plugin.name }
  for (const message of stagedErrors) result.errors.push({ where: plugin.name, message })
  return stagedFamilies.map((f) => f.id)
}

async function candidateDirs(
  config: Config,
  userPluginsDir: string,
  home: string,
  errors: PluginLoadError[],
) {
  const dirs: string[] = []
  let entries: string[] = []
  try {
    entries = (await readdir(userPluginsDir)).sort()
  } catch {
    // no user plugins directory
  }
  for (const e of entries) {
    if (e.startsWith('.')) continue
    const p = join(userPluginsDir, e)
    try {
      if ((await stat(p)).isDirectory()) dirs.push(p)
    } catch (err) {
      errors.push({
        where: p,
        message: `cannot read plugin directory: ${(err as NodeJS.ErrnoException).code ?? 'error'}`,
      })
    }
  }
  for (const raw of config.pluginDirs ?? []) {
    const p = expandUserPath(raw, home)
    if (!p) errors.push({ where: raw, message: 'pluginDirs entries must be absolute or start with ~/' })
    else dirs.push(p)
  }
  return dirs
}

export async function loadPlugins(opts: {
  builtins: BuiltinPlugin[]
  config: Config
  bus: HookBus
  userPluginsDir: string
  home: string
}): Promise<LoadResult> {
  const result: LoadResult = { plugins: [], errors: [], families: new Map(), familyOwner: new Map() }
  const seen = new Set<string>()

  for (const b of opts.builtins) {
    const settings = settingsFor(opts.config, b.plugin.name)
    const enabled = settings.enabled === undefined ? b.defaultEnabled : settings.enabled === true
    if (!enabled) continue
    try {
      const families = await register(b.plugin, opts.bus, result, 'builtin', settings)
      seen.add(b.plugin.name)
      result.plugins.push({
        name: b.plugin.name,
        version: b.version,
        source: 'builtin',
        description: b.description,
        families,
        config: settings,
      })
    } catch (err) {
      result.errors.push({ where: b.plugin.name, message: (err as Error).message })
    }
  }

  // WHY: check manifests and trust trees in parallel, then enforce name dedupe before importing and registering in deterministic order.
  const dirs = await candidateDirs(opts.config, opts.userPluginsDir, opts.home, result.errors)
  type PreparedPlugin =
    | { kind: 'skip' }
    | { kind: 'error'; dir: string; message: string }
    | {
        kind: 'ready'
        dir: string
        manifest: PluginManifest
        settings: Record<string, unknown>
        entry: string
      }
  const prepared: PreparedPlugin[] = await Promise.all(
    dirs.map(async (dir): Promise<PreparedPlugin> => {
      try {
        const manifestPath = join(dir, 'plugin.json')
        const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as PluginManifest
        if (typeof manifest.name !== 'string' || !manifest.name) throw new Error('plugin.json needs a "name"')
        const settings = settingsFor(opts.config, manifest.name, manifest)
        if (settings.enabled === false) return { kind: 'skip' }
        const entry = join(dir, manifest.main ?? 'index.ts')
        // The entry can import any file next to it, so every file in the plugin directory must be trusted,
        // and the entry itself must be one of those files (`main: "../x.ts"` must not escape the check).
        const [problem, dirReal, entryReal] = await Promise.all([
          checkTrustedTree(dir),
          realpath(dir).catch(() => null),
          realpath(entry).catch(() => null),
        ])
        if (problem) throw new Error(`not loaded: ${problem}`)
        if (!entryReal || !dirReal) throw new Error(`not loaded: entry ${entry} is missing`)
        if (!entryReal.startsWith(`${dirReal}${sep}`))
          throw new Error(`not loaded: entry ${entry} is outside the plugin directory`)
        return { kind: 'ready', dir, manifest, settings, entry }
      } catch (err) {
        return { kind: 'error', dir, message: (err as Error).message }
      }
    }),
  )
  for (const item of prepared) {
    if (item.kind === 'skip') continue
    if (item.kind === 'error') {
      result.errors.push({ where: item.dir, message: item.message })
      continue
    }
    try {
      if (seen.has(item.manifest.name))
        throw new Error(`a plugin named ${item.manifest.name} is already loaded`)
      const mod = (await import(pathToFileURL(item.entry).href)) as { default?: Plugin }
      if (!mod.default) throw new Error(`${item.entry} has no default export`)
      if (mod.default.name !== item.manifest.name)
        throw new Error(
          `plugin.json name ${item.manifest.name} does not match the exported name ${mod.default.name}`,
        )
      const families = await register(mod.default, opts.bus, result, item.dir, item.settings)
      seen.add(item.manifest.name)
      result.plugins.push({
        name: item.manifest.name,
        version: item.manifest.version ?? '0.0.0',
        source: item.dir,
        ...(item.manifest.description ? { description: item.manifest.description } : {}),
        families,
        config: item.settings,
      })
    } catch (err) {
      result.errors.push({ where: item.dir, message: (err as Error).message })
    }
  }
  return result
}

/**
 * What is wrong with how a FamilyDef says where its Accounts live (ADR-0047, ADR-0090): either `layout.account` with
 * `selectVar` and/or `selectArgs`, or `mainOnly: true` with `selectVar`, `selectArgs`, `selectEnv` and `layout.account`
 * left out. undefined when it is right.
 */
export function mainOnlyProblem(def: {
  mainOnly?: unknown
  selectVar?: unknown
  selectArgs?: unknown
  selectEnv?: unknown
  layout?: { account?: unknown } | unknown
}): string | undefined {
  const layout = (typeof def.layout === 'object' && def.layout !== null ? def.layout : {}) as {
    account?: unknown
  }
  const hasSelect = def.selectVar !== undefined || def.selectArgs !== undefined || def.selectEnv !== undefined
  const hasAccount = layout.account !== undefined
  if (def.mainOnly === undefined) return undefined
  if (def.mainOnly !== true) return 'mainOnly must be true or left out'
  if (hasSelect || hasAccount)
    return 'a Main-only Family (mainOnly: true) must leave out selectVar, selectArgs, selectEnv and layout.account'
  return undefined
}
