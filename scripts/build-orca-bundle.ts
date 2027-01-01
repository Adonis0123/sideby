// WHY: ADR-0129: Orca checks and reads every file of a panel on its own, so the page loads one script and one style sheet,
// built here from the sources beside them. Both are committed, since Orca's catalog builds nothing; `--check` fails when
// they are not what this script writes. After a merge conflict in one of them: run it again.
import { readFile, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build, type Plugin } from 'esbuild'
import { renderOrcaPanelShared } from './build-orca-panel.ts'

const ROOT = resolve(import.meta.dirname, '..')
const PANEL = resolve(ROOT, 'mods/orca/panel')
const HEAD = 'WHY: ADR-0129: built by scripts/build-orca-bundle.ts from the sources beside it; change those.'

/** WHY: their order decides which rule wins: a feature comes after the side chat's own styles, and last.css after all. */
const STYLES = [
  'style.css',
  'handover.css',
  'sidechat/css/base.css',
  'sidechat/css/tabs.css',
  'sidechat/css/thread.css',
  'sidechat/css/answer.css',
  'sidechat/css/rows.css',
  'sidechat/css/empty.css',
  'sidechat/css/tray.css',
  'sidechat/css/give.css',
  'sidechat/css/composer.css',
  'sidechat/css/menus.css',
  'sidechat/css/who.css',
  'sidechat/features/complete/style.css',
  'sidechat/features/keys/style.css',
  'sidechat/features/markdown/style.css',
  'sidechat/features/actions/style.css',
  'sidechat/features/find/style.css',
  'sidechat/features/queue/style.css',
  'sidechat/features/drafts/style.css',
  'sidechat/features/chats/style.css',
  'sidechat/features/look/style.css',
  'sidechat/features/tools/style.css',
  'sidechat/css/last.css',
]

const parts: Plugin = {
  name: 'parts',
  setup(b) {
    // WHY: the highlighter is read only once there is code to colour, and finds its WebAssembly file beside itself.
    b.onResolve({ filter: /\/vendor\/highlights\// }, ({ path, resolveDir }) => ({
      path: `./${relative(PANEL, resolve(resolveDir, path)).replaceAll('\\', '/')}`,
      external: true,
    }))
    // WHY: from its own source, so the bundle is right also where shared.js was not written anew yet.
    b.onLoad({ filter: /[\\/]panel[\\/]shared\.js$/ }, () => ({
      contents: renderOrcaPanelShared(),
      loader: 'js',
    }))
  },
}

export async function renderOrcaBundle(): Promise<Map<string, string>> {
  const { outputFiles } = await build({
    absWorkingDir: PANEL,
    entryPoints: ['app.js'],
    outfile: 'panel.js',
    bundle: true,
    write: false,
    format: 'esm',
    target: 'chrome130',
    charset: 'utf8',
    legalComments: 'inline',
    logLevel: 'warning',
    plugins: [parts],
  })
  const styles = await Promise.all(
    STYLES.map(async (file) => `/* ${file} */\n${(await readFile(join(PANEL, file), 'utf8')).trim()}\n`),
  )
  return new Map([
    ['panel.js', `// ${HEAD}\n${outputFiles[0]!.text}`],
    ['panel.css', `/* ${HEAD} */\n${styles.join('\n')}`],
  ])
}

/** WHY: `panel` can be the copy a Local Build makes; what comes back are the files that were not up to date there. */
export async function writeOrcaBundle(panel = PANEL, write = true): Promise<string[]> {
  const stale: string[] = []
  for (const [file, text] of await renderOrcaBundle()) {
    if ((await readFile(join(panel, file), 'utf8').catch(() => null)) === text) continue
    stale.push(file)
    if (write) await writeFile(join(panel, file), text)
  }
  return stale
}

async function main(): Promise<void> {
  const check = process.argv.includes('--check')
  const stale = await writeOrcaBundle(PANEL, !check)
  if (!check || !stale.length) return
  console.error(
    `mods/orca/panel/${stale.join(' and ')} is not built from the sources beside it; run \`node scripts/build-orca-bundle.ts\` and commit it with your change`,
  )
  process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main()
