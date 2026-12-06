// Every user-facing command is also something an AI assistant can do for the user (AGENTS.md, "User experience
// first"): the shipped skill must name it, so a feature never exists only as a command nobody's AI knows about.
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { CLI_COMMANDS } from '../core/cli-commands.ts'
import { BUILTIN_PLUGINS } from '../families/index.ts'
import type { FamilyDef, PluginApi } from '../types.ts'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))

/** Entries sideby runs itself, never a person or their AI: the background Update Check and agy helpers (ADR-0088, ADR-0096). */
const INTERNAL = new Set(['update-check', 'agy-statusline', 'agy-title', 'agy-shim'])

async function skillText(): Promise<string> {
  const dir = join(ROOT, 'skills/sideby')
  const files = ['SKILL.md', ...(await readdir(join(dir, 'references'))).map((f) => `references/${f}`)]
  return (await Promise.all(files.map((f) => readFile(join(dir, f), 'utf8')))).join('\n')
}

test('the shipped skill names every command `sideby` dispatches', async () => {
  const main = await readFile(join(ROOT, 'src/cli/main.ts'), 'utf8')
  const commands = [...main.matchAll(/^ {4}case '([a-z-]+)':/gm)].map((m) => m[1]!)
  assert.ok(commands.length > 20, 'the command switch in src/cli/main.ts was not found')
  const skill = await skillText()
  const missing = commands.filter((c) => !INTERNAL.has(c) && !new RegExp(`\\bsideby ${c}\\b`).test(skill))
  assert.deepEqual(
    missing,
    [],
    `Add each command to skills/sideby/: a routing row in SKILL.md and its use in the matching references/*.md (or, for an entry only sideby itself runs, to INTERNAL in this test): ${missing.join(', ')}`,
  )
})

test('llms.txt names every command `sideby` dispatches', async () => {
  const main = await readFile(join(ROOT, 'src/cli/main.ts'), 'utf8')
  const commands = [...main.matchAll(/^ {4}case '([a-z-]+)':/gm)].map((m) => m[1]!)
  const llms = await readFile(join(ROOT, 'llms.txt'), 'utf8')
  const missing = commands.filter(
    (c) => !INTERNAL.has(c) && !new RegExp(`\\bsideby (?:[a-z-]+\\|)*${c}\\b`).test(llms),
  )
  assert.deepEqual(
    missing,
    [],
    `Describe each command in llms.txt as \`sideby <command> …\`: ${missing.join(', ')}`,
  )
})

test('commands that wait for --yes exit with EXIT_PREVIEW, never a bare 10', async () => {
  const src = await readFile(join(ROOT, 'src/cli/commands.ts'), 'utf8')
  const bare = src
    .split('\n')
    .flatMap((l, i) => (/return 10\b|\? 10 :/.test(l) ? [`commands.ts:${i + 1}`] : []))
  assert.deepEqual(bare, [], `Return EXIT_PREVIEW instead of 10: ${bare.join(', ')}`)
})

test('SKILL.md, COMMAND_HELP and CLI_COMMANDS list every built-in family', async () => {
  const families: { id: string; mainDir: string }[] = []
  for (const b of BUILTIN_PLUGINS) {
    if (!b.defaultEnabled) continue
    b.plugin.register({
      family(def: FamilyDef) {
        families.push({ id: def.id, mainDir: def.layout.main })
      },
      on() {},
    } as unknown as PluginApi)
  }
  assert.ok(families.length >= 5)
  const skill = await readFile(join(ROOT, 'skills/sideby/SKILL.md'), 'utf8')
  const frontmatter = skill.slice(0, skill.indexOf('\n---', 3))
  const intro = skill.slice(skill.indexOf('\n# sideby'), skill.indexOf('\n## Hard rules'))
  const familiesLine = skill.split('\n').find((l) => l.includes('Families:')) ?? ''
  const main = await readFile(join(ROOT, 'src/cli/main.ts'), 'utf8')
  const newHelp = main.slice(main.indexOf('  new: `'), main.indexOf('  alias: `'))
  const newCmd = CLI_COMMANDS.find((c) => c.id === 'new')!
  for (const { id, mainDir } of families) {
    const re = new RegExp(`\\b${id}\\b`, 'i')
    assert.match(frontmatter, re, `skills/sideby/SKILL.md frontmatter misses family ${id}`)
    assert.ok(intro.includes(`~/${mainDir}`), `skills/sideby/SKILL.md intro misses ~/${mainDir} (${id})`)
    assert.match(familiesLine, re, `skills/sideby/SKILL.md Families line misses ${id}`)
    assert.match(newHelp, re, `COMMAND_HELP.new in src/cli/main.ts misses family ${id}`)
    assert.match(newCmd.help, re, `CLI_COMMANDS new help misses family ${id}`)
  }
})

test('docs/agents/map.md lists every non-test file in src/core/', async () => {
  const map = await readFile(join(ROOT, 'docs/agents/map.md'), 'utf8')
  const files = (await readdir(join(ROOT, 'src/core')))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .sort()
  const missing = files.filter(
    (f) => !new RegExp(`(?:^|[\\s\`/(,])${f.replace('.', '\\.')}(?:$|[\\s\`/),:;])`).test(map),
  )
  assert.deepEqual(missing, [], `Add each src/core/ file to docs/agents/map.md: ${missing.join(', ')}`)
})
