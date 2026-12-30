import { readFile, realpath, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { FamilyDef, Finding } from '../types.ts'
import { mainDirOf } from './accounts.ts'
import { tildify } from './paths.ts'
import { compareVersions } from './version.ts'

export const SKILL_SOURCE = 'Adonis0123/sideby'
export const REPO_URL = `https://github.com/${SKILL_SOURCE}`
export const SKILL_INSTALL = `npx skills add ${SKILL_SOURCE} -g`
export const SKILL_UPDATE_SHOWN = 'npx skills update sideby -g'

export async function gitRootOf(dir: string): Promise<string | null> {
  for (let d = dir; ; d = dirname(d)) {
    try {
      await stat(join(d, '.git'))
      return d
    } catch {}
    if (dirname(d) === d) return null
  }
}

export async function installedBySkillsTool(dir: string): Promise<boolean> {
  try {
    const lock = JSON.parse(await readFile(join(dirname(dirname(dir)), '.skill-lock.json'), 'utf8')) as {
      skills?: Record<string, { source?: unknown } | undefined>
    }
    const source = lock.skills?.sideby?.source
    return typeof source === 'string' && source.toLowerCase() === SKILL_SOURCE.toLowerCase()
  } catch {
    return false
  }
}

export async function skillOwnerRepo(dir: string): Promise<string | null> {
  const repo = await gitRootOf(dir)
  return repo && !(await installedBySkillsTool(dir)) ? repo : null
}

export function skillVersionOf(text: string): string | null {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1]
  const meta = front && /^metadata:[ \t]*\r?\n((?:[ \t]+.*(?:\r?\n|$))*)/m.exec(front)?.[1]
  return (meta && /^[ \t]+version:[ \t]*['"]?([^'"\s]+)/m.exec(meta)?.[1]) || null
}

export async function installedSkillVersions(home: string): Promise<(string | null)[]> {
  return (await installedSkills(home)).map((s) => s.version)
}

export async function installedSkills(home: string): Promise<{ dir: string; version: string | null }[]> {
  const seen = new Set<string>()
  const out: { dir: string; version: string | null }[] = []
  for (const dir of [join(home, '.agents', 'skills'), join(home, '.claude', 'skills')]) {
    try {
      const real = await realpath(join(dir, 'sideby', 'SKILL.md'))
      if (seen.has(real)) continue
      seen.add(real)
      out.push({ dir: dirname(real), version: skillVersionOf(await readFile(real, 'utf8')) })
    } catch {}
  }
  return out
}

export const skillIsBehind = (installed: string | null, target: string): boolean =>
  installed !== target && compareVersions(installed ?? '', target) !== 1

export const SKILL_UPDATE = ['npx', '-y', 'skills', 'update', 'sideby', '-g', '-y'] as const

export async function checkInstalledSkills(
  home: string,
  families: readonly FamilyDef[],
  version: string,
): Promise<Finding[]> {
  const places = families.flatMap((f) => [
    { family: f, path: join(mainDirOf(f, home), 'skills', 'sideby', 'SKILL.md') },
    ...(f.id === 'codex' ? [{ family: f, path: join(home, '.agents', 'skills', 'sideby', 'SKILL.md') }] : []),
  ])
  const seen = new Set<string>()
  const out: Finding[] = []
  for (const { family, path } of places) {
    let real: string
    let text: string
    try {
      real = await realpath(path)
      if (seen.has(`${family.id}\0${real}`)) continue
      text = await readFile(real, 'utf8')
    } catch {
      continue
    }
    seen.add(`${family.id}\0${real}`)
    const found = skillVersionOf(text)
    if (!skillIsBehind(found, version)) continue
    const where = tildify(path, home)
    const repo = await skillOwnerRepo(dirname(real))
    out.push({
      level: 'warn',
      account: `${family.id}:main`,
      item: where,
      code: 'skill.outdated',
      message: `the sideby skill at ${where} is ${found ? `for sideby ${found}` : 'from before skills had a version'}; this sideby is ${version}`,
      hint: repo
        ? `it lives in the git repository ${tildify(repo, home)}: update it where that repository comes from (\`${SKILL_UPDATE_SHOWN}\` there), so agents learn this version's commands`
        : `run \`sideby update\`, which updates the skill too (or \`${SKILL_INSTALL}\` by hand), so agents learn this version's commands`,
      source: 'core',
      fixable: false,
    })
  }
  return out
}
