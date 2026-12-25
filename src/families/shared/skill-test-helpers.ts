// ADR-0135: one marker skill per folder, so each Family's test says which folders its Host reads.
import type { FakeHome } from '../../../testing/index.ts'
import { createRuntime } from '../../runtime.ts'

export const skillText = (name: string, more = '') =>
  `---\nname: ${name}\ndescription: marker ${name}\n${more}---\nbody\n`

/** Writes `<folder>/<name>/SKILL.md` for each `[folder, name]`, in a HOME with a git checkout at `app`. */
export async function seedSkills(h: FakeHome, marks: readonly (readonly [string, string])[]): Promise<void> {
  await h.mkdir('app/.git')
  await h.mkdir('app/web')
  for (const [folder, name] of marks) await h.write(`${folder}/${name}/SKILL.md`, skillText(name))
}

/** What `family` loads in `app/web`, as `invocation`, in name order. */
export async function invocations(h: FakeHome, family: string, account?: string): Promise<string[]> {
  const rt = await createRuntime({ env: h.env })
  const r = await rt.skillList({ dir: h.path('app/web'), family, ...(account ? { account } : {}) })
  return r.skills
    .filter((s) => s.families[family]?.state === 'listed')
    .map((s) => s.families[family]?.invocation ?? '')
    .sort()
}
