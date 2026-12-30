// WHY: ADR-0129: an Orca panel can load only plain files of its own plugin, so the libraries an answer is drawn with are
// put in `mods/orca/panel/vendor/` from the versions package.json pins: a library that runs as it is gets copied, one that
// needs its packages gets bundled. `--check` fails when the folder is not what this script writes.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { build } from 'esbuild'

const ROOT = resolve(import.meta.dirname, '..')
const OUT = resolve(ROOT, 'mods/orca/panel/vendor')
const ORCA = 'Orca v1.4.323 (https://github.com/stablyai/orca)'

const COPIED = [
  {
    name: '@pierre/highlights',
    to: 'highlights',
    files: {
      'dist/core.js': 'core.js',
      'dist/highlighter.js': 'highlighter.js',
      'dist/live.js': 'live.js',
      'dist/tokens.js': 'tokens.js',
      'dist/theme.js': 'theme.js',
      'dist/ansi.js': 'ansi.js',
      'dist/languages.js': 'languages.js',
      'dist/token-types.js': 'token-types.js',
      'dist/themes/light-plus.js': 'themes/light-plus.js',
      'dist/themes/dark-plus.js': 'themes/dark-plus.js',
      'dist/highlights.wasm': 'highlights.wasm',
      'LICENSE.md': 'LICENSE.md',
      'NOTICE.md': 'NOTICE.md',
    },
  },
]

type Package = { name: string; version: string; license?: string }
const readPackage = async (dir: string): Promise<Package> =>
  JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))

async function copied(out: Map<string, Uint8Array>): Promise<void> {
  for (const { name, to, files } of COPIED) {
    const dir = join(ROOT, 'node_modules', name)
    const { version } = await readPackage(dir)
    for (const [from, file] of Object.entries(files))
      out.set(`${to}/${file}`, await readFile(join(dir, from)))
    out.set(`${to}/VERSION`, Buffer.from(`${name} ${version}\n`))
  }
  out.set('highlights/load.js', await readFile(join(ROOT, 'scripts/orca-vendor/highlights-load.js')))
}

async function licences(inputs: string[]): Promise<string> {
  const dirs = new Set<string>()
  for (const file of inputs) {
    const dir = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(file)?.[0]
    if (dir) dirs.add(dir)
  }
  const texts = new Map<string, string[]>()
  const add = (text: string, who: string) => texts.set(text, [...(texts.get(text) ?? []), who])
  for (const dir of dirs) {
    const { name, version, license } = await readPackage(join(ROOT, dir))
    const file = (await readdir(join(ROOT, dir))).find((x) => /^licen[cs]e/i.test(x))
    const text = file
      ? await readFile(join(ROOT, dir, file), 'utf8')
      : `${license} (no licence file in the package)`
    add(text.trim(), `${name} ${version} (${license})`)
  }
  const mine = inputs.filter((x) => x.startsWith('scripts/orca-vendor/orca/')).map((x) => x.split('/').at(-1))
  add(
    (await readFile(join(ROOT, 'scripts/orca-vendor/orca/LICENSE'), 'utf8')).trim(),
    `${ORCA}: ${mine.toSorted().join(', ')}`,
  )
  const parts = [...texts].map(([text, who]) => `${who.toSorted().join('\n')}\n\n${text}\n`)
  return parts.toSorted().join(`\n${'-'.repeat(72)}\n\n`)
}

async function bundled(out: Map<string, Uint8Array>): Promise<void> {
  const { outputFiles, metafile } = await build({
    absWorkingDir: ROOT,
    entryPoints: ['scripts/orca-vendor/markdown-entry.js'],
    outfile: 'markdown.js',
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    // WHY: the browser build of one package calls `document` on import, and the plugin's tests have none.
    conditions: ['worker'],
    charset: 'utf8',
    legalComments: 'inline',
    target: 'chrome130',
    logLevel: 'warning',
  })
  const code = outputFiles[0]!.text.replaceAll(/^(\/\/ )node_modules\/\.pnpm\/[^/]+\//gm, '$1')
  const used = Object.entries(Object.values(metafile.outputs)[0]!.inputs)
  const inputs = used.filter(([, x]) => x.bytesInOutput > 0).map(([file]) => file)
  const head =
    '// WHY: ADR-0129: built by scripts/build-orca-vendor.ts from scripts/orca-vendor/. Licences: LICENSES.txt.\n'
  out.set('markdown/markdown.js', Buffer.from(head + code))
  out.set('markdown/LICENSES.txt', Buffer.from(await licences(inputs)))
}

async function main(): Promise<void> {
  const next = new Map<string, Uint8Array>()
  await copied(next)
  await bundled(next)
  const there = await readdir(OUT, { recursive: true, withFileTypes: true }).catch(() => [])
  const held = there.filter((x) => x.isFile()).map((x) => relative(OUT, join(x.parentPath, x.name)))
  const extra = held.filter((x) => !next.has(x))
  const stale: string[] = []
  for (const [file, bytes] of next) {
    const now = await readFile(join(OUT, file)).catch(() => null)
    if (!now || Buffer.compare(now, bytes)) stale.push(file)
  }
  if (process.argv.includes('--check')) {
    if (!stale.length && !extra.length) return
    console.error(
      `mods/orca/panel/vendor is out of date (${[...stale, ...extra].join(', ')}); run \`pnpm install --frozen-lockfile && node scripts/build-orca-vendor.ts\``,
    )
    process.exitCode = 1
    return
  }
  for (const file of extra) await rm(join(OUT, file))
  for (const file of stale) {
    await mkdir(dirname(join(OUT, file)), { recursive: true })
    await writeFile(join(OUT, file), next.get(file)!)
  }
}

await main()
