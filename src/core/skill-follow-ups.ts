// ADR-0136, spec §3.62: which skills a user calls after a session's first prompt, ranked, and which of them one session
// can use. Names, counts and times only, kept in memory while the process runs.
import { skillHostOf } from '../families/skill-hosts.ts'
import type { Runtime } from '../runtime.ts'
import type { FollowUps } from './history.ts'
import { liveKey } from './live-sessions.ts'
import { mapLimit } from './live-sessions-procs.ts'
import type { ListedSkill, SkillMoment } from './skill-list.ts'

/** ADR-0136: a call loses half its weight each time its session has been quiet for this many days. */
export const HALF_LIFE_DAYS = 30
export const MAX_CHIPS = 3

export interface RankedSkill {
  name: string
  count: number
  last: number
  /** ADR-0136: `callWeight` of each call, summed. */
  score: number
}

/** ADR-0136: 0.5 ^ (days since the call's session was last active / HALF_LIFE_DAYS). */
export const callWeight = (at: number, now: number): number =>
  0.5 ** (Math.max(0, now - at) / 86_400_000 / HALF_LIFE_DAYS)

export function rankFollowUps(
  sessions: Iterable<{ at: number; later: ReadonlyMap<string, number> }>,
  names: ReadonlySet<string>,
  now: number,
): RankedSkill[] {
  const by = new Map<string, RankedSkill>()
  for (const { at, later } of sessions) {
    const weight = callWeight(at, now)
    for (const [name, n] of later) {
      if (!names.has(name)) continue
      const r = by.get(name) ?? { name, count: 0, last: 0, score: 0 }
      by.set(name, {
        name,
        count: r.count + n,
        last: Math.max(r.last, at),
        score: r.score + n * weight,
      })
    }
  }
  return [...by.values()].sort((a, b) => b.score - a.score || b.count - a.count || (a.name < b.name ? -1 : 1))
}

export interface SkillChip {
  name: string
  call: string
  hint?: string
  count: number
  /** ADR-0136: how many skills rank above it, the same for a tie; skills never called come after all others. */
  rank: number
  moments?: SkillMoment[]
}

/** ADR-0136: the skills one Family can call, by the ranking: the first MAX_CHIPS, and as many tied to each moment. */
export function chipsFor(
  skills: readonly ListedSkill[],
  family: string,
  ranked: readonly RankedSkill[],
): SkillChip[] {
  const at = new Map(ranked.map((r, i) => [r.name, i]))
  const place = (s: ListedSkill) => at.get(s.name) ?? ranked.length
  const rank = (s: ListedSkill) => {
    const own = ranked[place(s)]
    return own ? ranked.findIndex((r) => r.score === own.score) : ranked.length
  }
  const usable = skills
    .filter((s) => {
      const f = s.families[family]
      return f?.invocation && f.state !== 'off' && f.state !== 'missing'
    })
    .filter((s) => at.has(s.name) || s.moments?.some((m) => m !== 'new-session'))
    .sort((a, b) => place(a) - place(b) || (a.name < b.name ? -1 : 1))
  const keep = new Set([
    ...usable.filter((s) => at.has(s.name)).slice(0, MAX_CHIPS),
    ...(['turn-finished', 'returned'] as const).flatMap((m) =>
      usable.filter((s) => s.moments?.includes(m)).slice(0, MAX_CHIPS),
    ),
  ])
  return usable
    .filter((s) => keep.has(s))
    .map((s) => ({
      name: s.name,
      call: s.families[family]!.invocation!,
      ...(s.hint ? { hint: s.hint } : {}),
      count: ranked[place(s)]?.count ?? 0,
      rank: rank(s),
      ...(s.moments ? { moments: s.moments } : {}),
    }))
}

/** ADR-0136: whether sideby can tell, on this Family's screen, that nothing is typed; without that it is sent nothing. */
export const takesSkills = (family: string): boolean => skillHostOf(family)?.box !== undefined

export interface SkillChips {
  known: boolean
  /** By `liveKey(account, dir)`. */
  chips: Record<string, SkillChip[]>
}

/** ADR-0136: the chips for sessions of these Accounts in these folders; each skill folder read once per place. */
export async function skillChips(
  rt: Runtime,
  places: readonly { account: string; dir: string }[],
  followUps: (names: readonly string[]) => Promise<FollowUps>,
): Promise<SkillChips> {
  const lists = await mapLimit([...places], 4, async (p) => {
    const list = await rt.skillList(p).catch(() => undefined)
    return { key: liveKey(p.account, p.dir), family: list?.family ?? '', skills: list?.skills ?? [] }
  })
  const names = new Set(lists.flatMap((l) => l.skills.map((s) => s.name)))
  const { known, ranked } = names.size ? await followUps([...names]) : { known: false, ranked: [] }
  return {
    known,
    chips: Object.fromEntries(
      lists.map((l) => [l.key, takesSkills(l.family) ? chipsFor(l.skills, l.family, ranked) : []]),
    ),
  }
}
