// Sets `metadata.version` in skills/sideby/SKILL.md and `version` in mods/orca/orca-plugin.json to the package
// version. npm runs it from the `version` script, so `npm version <x>` commits them together (ADR-0119).
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root = new URL('..', import.meta.url)
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8')) as { version: string }
const file = fileURLToPath(new URL('skills/sideby/SKILL.md', root))
const text = await readFile(file, 'utf8')
const next = text.replace(
  /^(metadata:[ \t]*\r?\n(?:[ \t]+.*\r?\n)*?[ \t]+version:[ \t]*)(['"]?)[^'"\s]*\2/m,
  `$1"${version}"`,
)
if (next === text && !text.includes(`version: "${version}"`)) {
  console.error(
    `sync-skill-version: no metadata.version in ${file}; add "metadata:\\n  version: \\"${version}\\"" to its frontmatter`,
  )
  process.exit(1)
}
await writeFile(file, next)
console.log(`skills/sideby/SKILL.md metadata.version = ${version}`)

const orcaFile = fileURLToPath(new URL('mods/orca/orca-plugin.json', root))
const orcaText = await readFile(orcaFile, 'utf8')
const orcaNext = orcaText.replace(/^([ \t]*"version":[ \t]*)"[^"]*"/m, `$1"${version}"`)
if (orcaNext === orcaText && !orcaText.includes(`"version": "${version}"`)) {
  console.error(`sync-skill-version: no "version" in ${orcaFile}`)
  process.exit(1)
}
await writeFile(orcaFile, orcaNext)
console.log(`mods/orca/orca-plugin.json version = ${version}`)
