import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')

export function manifestText(manifest: unknown): string {
  return execFileSync(
    join(root, 'node_modules/.bin/biome'),
    ['format', '--stdin-file-path=docs/assets/manifest.json'],
    { cwd: root, input: `${JSON.stringify(manifest, null, 2)}\n`, encoding: 'utf8' },
  )
}
