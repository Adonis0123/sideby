// ADR-0152: keeps the root `orca-catalog.json`, which tells Orca's community catalog where the plugin is, on the version
// being released. An entry pins a commit and the hash of `mods/orca`, and no commit can name itself, so the `version`
// script of `npm version` commits the new version first and pins that commit; npm's own release commit, which the tag
// is on, then holds only this file.
import { execFileSync, spawnSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolveOrcaCli } from '../src/core/orca-plugin.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PLUGIN = 'mods/orca'
const CATALOG = 'orca-catalog.json'
const VERSIONED = ['package.json', 'skills/sideby/SKILL.md', `${PLUGIN}/orca-plugin.json`]
const ORCA_TIMEOUT_MS = 60_000

export interface ReleaseEntry {
  version: string
  commit: string
  contentHash: string
  minimumOrca: string
}
interface Catalog {
  plugins: { description: string; releases: ReleaseEntry[] }[]
}

/** ADR-0152: the catalog with `entry` first. An older release stays only for an Orca too old for a newer one. */
export function withRelease<T extends Catalog>(catalog: T, entry: ReleaseEntry, description: string): T {
  const [plugin, ...others] = catalog.plugins
  if (!plugin || others.length) throw new Error(`${CATALOG} must list exactly one plugin`)
  const older = plugin.releases.filter(
    (r) => r.minimumOrca !== entry.minimumOrca && r.version !== entry.version,
  )
  return { ...catalog, plugins: [{ ...plugin, description, releases: [entry, ...older] }] }
}

const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()

function orca(bin: string, args: string[]): Record<string, unknown> {
  const r = spawnSync(bin, ['plugin', ...args, '--json'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: ORCA_TIMEOUT_MS,
  })
  if (r.status !== 0)
    throw new Error(`\`orca plugin ${args.join(' ')}\` failed: ${(r.stdout || r.stderr || '').trim()}`)
  return JSON.parse(r.stdout) as Record<string, unknown>
}

async function main(argv: string[]): Promise<void> {
  const bin = await resolveOrcaCli(process.env, process.platform)
  if (!bin) throw new Error('the Orca CLI was not found; install Orca (https://orca.dev), then run it again')
  orca(bin, ['validate', PLUGIN])
  if (argv.includes('--check')) {
    orca(bin, ['validate', CATALOG])
    console.log(`${CATALOG} is valid`)
    return
  }
  const { version, description } = JSON.parse(
    await readFile(`${ROOT}/${PLUGIN}/orca-plugin.json`, 'utf8'),
  ) as { version: string; description: string }
  const before = await readFile(`${ROOT}/${CATALOG}`, 'utf8')
  git('add', ...VERSIONED)
  git('commit', '-q', '-m', `🔖 chore(release): prepare v${version}`, '--', ...VERSIONED)
  try {
    const answer = orca(bin, ['release-entry', PLUGIN]) as {
      entry?: ReleaseEntry
      result?: { entry?: ReleaseEntry }
    }
    const entry = answer.result?.entry ?? answer.entry
    if (entry?.version !== version || entry.commit !== git('rev-parse', 'HEAD'))
      throw new Error(`\`orca plugin release-entry\` did not describe v${version} at this commit`)
    const next = withRelease(JSON.parse(before) as Catalog, entry, description)
    await writeFile(`${ROOT}/${CATALOG}`, `${JSON.stringify(next, null, 2)}\n`)
    // WHY: `pnpm lint` checks this file's layout too.
    execFileSync('pnpm', ['exec', 'biome', 'format', '--write', CATALOG], { cwd: ROOT, stdio: 'ignore' })
    orca(bin, ['validate', CATALOG])
    git('add', CATALOG)
  } catch (err) {
    // WHY: a failed `npm version` leaves its changes uncommitted; this commit is ours and was never pushed.
    await writeFile(`${ROOT}/${CATALOG}`, before)
    git('reset', '-q', '--soft', 'HEAD~1')
    throw err
  }
  console.log(`${CATALOG} pins v${version} at ${git('rev-parse', '--short', 'HEAD')}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e: unknown) => {
    console.error(`orca-catalog: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  })
}
