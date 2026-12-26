// ADR-0141, spec §3.61: the workflows the Skills lists can show, one at a time. The user's own come from the hint file's
// `flow` and from `<config dir>/workflows/<id>.json`; sideby's own only name public skill packs and the words skills are
// commonly named with, and are offered only where the skills found fill them.
import type { SkillFlowBranch, SkillGuide } from './skill-list.ts'

export interface SkillWorkflow {
  id: string
  name: string
  own: boolean
  flowIntro?: string
  flow: SkillFlowBranch[]
}

/** ADR-0141: what a client needs to offer one; `skills` counts those found, each once. */
export interface SkillWorkflowRow {
  id: string
  name: string
  own: boolean
  skills: number
}

/** ADR-0141: what `sideby skills workflow` says; `chosen` is config `skillWorkflow`, `current` what the folder shows. */
export interface SkillWorkflowChoice {
  workflows: SkillWorkflowRow[]
  current?: string
  chosen?: string
  to?: string
  previous?: string
  changed: boolean
  applied: boolean
}

export const HINT_WORKFLOW = 'mine'
const MIN_STEPS = 3

type Step = readonly [label: string, skills: string]
const words = (s: string) => s.split(' ').filter(Boolean)

/**
 * ADR-0141: step by step, the words of a skill's name that put it there. A word ending in `*` also stands for longer ones, and one
 * in `DOING` decides alone: `implement-spec` and `executing-plans` build, whatever they build from.
 */
const DOING = ['driven', 'executing', 'implement', 'implementing', 'implementation']
const COMMON: readonly Step[] = [
  ['Clarify', 'brainstorm* grill* clarify specify interview spec specs requirements'],
  ['Plan', 'plan plans planning autoplan tickets tasks roadmap'],
  ['Build', 'tdd driven executing implement* prototype build feature scaffold'],
  ['Fix a bug', 'debug* diagnos* bug bugs troubleshoot* investigate'],
  ['Review', 'review* critique'],
  ['Check it works', 'verif* qa e2e test testing tests'],
  ['Ship', 'commit commits push ship pr mr pull release publish deploy finishing'],
]

/** Read in each pack's own repository on 2026-12-26 (ADR-0141), where the order is its documentation's. */
const PACKS: readonly { id: string; name: string; steps: readonly Step[] }[] = [
  {
    id: 'superpowers',
    name: 'Superpowers',
    steps: [
      ['Clarify', 'brainstorming'],
      ['Plan', 'writing-plans'],
      ['Set up a worktree', 'using-git-worktrees'],
      ['Build', 'subagent-driven-development executing-plans test-driven-development'],
      ['Review', 'requesting-code-review'],
      ['Ship', 'finishing-a-development-branch'],
    ],
  },
  {
    id: 'matt-pocock',
    name: 'Matt Pocock',
    steps: [
      ['Clarify', 'grill-with-docs grill-me'],
      ['Write a spec', 'to-spec'],
      ['Split into tasks', 'to-tickets'],
      ['Build', 'implement implement-spec tdd'],
      ['Review', 'code-review'],
      ['Ship', 'pr'],
      ['Look back', 'retro'],
    ],
  },
  {
    id: 'spec-kit',
    name: 'Spec Kit',
    steps: [
      ['Write a spec', 'speckit-specify speckit-clarify'],
      ['Plan', 'speckit-plan speckit-checklist'],
      ['Split into tasks', 'speckit-tasks speckit-analyze'],
      ['Build', 'speckit-implement'],
      ['Check it works', 'speckit-converge'],
    ],
  },
  {
    id: 'gstack',
    name: 'gstack',
    steps: [
      ['Clarify', 'office-hours'],
      ['Plan', 'autoplan plan-ceo-review plan-eng-review'],
      ['Review', 'review'],
      ['Ship', 'gstack-ship ship'],
    ],
  },
  {
    id: 'compound-engineering',
    name: 'Compound Engineering',
    steps: [
      ['Clarify', 'ce-brainstorm ce-ideate'],
      ['Plan', 'ce-plan'],
      ['Build', 'ce-work'],
      ['Fix a bug', 'ce-debug'],
      ['Review', 'ce-code-review'],
      ['Ship', 'ce-commit-push-pr'],
      ['Look back', 'ce-compound'],
    ],
  },
]

const flowOf = (steps: readonly (readonly [string, string[]])[]): SkillFlowBranch[] => [
  {
    branch: 'Steps',
    steps: steps.map(([label, skills], i) => ({ step: i + 1, nodes: [{ label, skills }] })),
  },
]

/** ADR-0141: the skill's place is the step the last telling word of its name names: `test-driven-plan` is a plan. */
function commonFlow(names: readonly string[]): SkillFlowBranch[] {
  const at = new Map<number, string[]>()
  const tests = COMMON.map(([, w]) =>
    words(w).map((x) =>
      x.endsWith('*') ? (n: string) => n.startsWith(x.slice(0, -1)) : (n: string) => n === x,
    ),
  )
  for (const name of names) {
    const parts = name.toLowerCase().split(/[^a-z0-9]+/)
    const last =
      parts.find((n) => DOING.includes(n)) ?? parts.findLast((n) => tests.some((t) => t.some((f) => f(n))))
    if (!last) continue
    const i = tests.findIndex((t) => t.some((f) => f(last)))
    at.set(i, [...(at.get(i) ?? []), name])
  }
  return flowOf(COMMON.map(([label], i) => [label, at.get(i) ?? []]))
}

const filled = (flow: readonly SkillFlowBranch[]) => flow.reduce((n, b) => n + b.steps.length, 0)
const skillsIn = (flow: readonly SkillFlowBranch[]) =>
  new Set(flow.flatMap((b) => b.steps.flatMap((s) => s.nodes.flatMap((n) => n.skills)))).size

/**
 * ADR-0141: the workflows that hold something here, the user's own first. `only` keeps the skills found, as `guideOf`
 * does. A pack counts from half its steps, so one skill of a common name does not bring it.
 */
export function offeredWorkflows(
  own: readonly SkillWorkflow[],
  names: readonly string[],
  only: (g: SkillGuide) => SkillGuide,
): SkillWorkflow[] {
  const kept = (w: SkillWorkflow) => ({ ...w, flow: only({ flow: w.flow }).flow ?? [] })
  const mine = own.map(kept).filter((w) => w.flow.length)
  const taken = new Set(mine.map((w) => w.id))
  const common = kept({ id: 'common', name: 'Idea to ship', own: false, flow: commonFlow(names) })
  const packs = PACKS.flatMap((p) => {
    const w = kept({
      id: p.id,
      name: p.name,
      own: false,
      flow: flowOf(p.steps.map(([label, s]) => [label, words(s)])),
    })
    return filled(w.flow) * 2 >= p.steps.length ? [w] : []
  })
  return [...mine, ...[...packs, common].filter((w) => !taken.has(w.id) && filled(w.flow) >= MIN_STEPS)]
}

export const workflowRow = ({ id, name, own, flow }: SkillWorkflow): SkillWorkflowRow => ({
  id,
  name,
  own,
  skills: skillsIn(flow),
})
