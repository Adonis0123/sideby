// WHY: rules about this repository that no type or biome rule can state. They run in `pnpm lint`, so a broken one shows
// before the tests start; each message says how to fix it (AGENTS.md).
import { importRules } from './repo-lint/imports.ts'
import type { Rule } from './repo-lint/repo.ts'
import { writerRules } from './repo-lint/writers.ts'

let failed = 0
let ran = 0
async function run(rules: readonly Rule[]): Promise<void> {
  for (const rule of rules) {
    ran++
    const found = await rule.find()
    if (!found.length) continue
    failed++
    console.error(`repo-lint ${rule.id}: ${rule.fix}\n${found.map((f) => `  ${f}`).join('\n')}`)
  }
}

// WHY: these two only read files. They run before the others load modules from src/, which a bad import can break.
await run([...importRules, ...writerRules])
if (!failed) {
  await run((await import('./repo-lint/code.ts')).codeRules)
  await run((await import('./repo-lint/panel.ts')).panelRules)
  await run((await import('./repo-lint/docs.ts')).docRules)
}
if (failed) process.exitCode = 1
else console.log(`repo-lint: ${ran} rules ok`)
