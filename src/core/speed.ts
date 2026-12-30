import type { SpeedAccountPlan, SpeedPlan } from './speed-grok.ts'

export type SpeedHostStatus = 'on' | 'off' | 'partly' | 'unsupported'

export interface SpeedHost {
  family: string
  title: string
  status: SpeedHostStatus
  how: string
  accounts?: SpeedAccountPlan[]
  problem?: string
}

export interface SpeedOverview {
  hosts: SpeedHost[]
}

const ORDER = ['claude', 'pi', 'grok', 'codex', 'agy']

export async function speedOverview(opts: {
  families: readonly { id: string; title: string }[]
  claudeMod: boolean
  piMod: boolean
  grokPlan: () => Promise<SpeedPlan>
}): Promise<SpeedOverview> {
  const hosts: SpeedHost[] = []
  const known = [...opts.families].sort(
    (a, b) => (ORDER.indexOf(a.id) + 1 || 99) - (ORDER.indexOf(b.id) + 1 || 99),
  )
  for (const f of known) {
    const base = { family: f.id, title: f.title }
    if (f.id === 'claude' || f.id === 'pi') {
      const on = f.id === 'claude' ? opts.claudeMod : opts.piMod
      const key = f.id === 'claude' ? 'claudeMod' : 'piMod'
      hosts.push({
        ...base,
        status: on ? 'on' : 'off',
        how: on
          ? `sessions sideby starts show it (${f.id === 'claude' ? 'on the band above the prompt' : "in pi's footer"})`
          : `turned off; turn it on with \`sideby config set ${key} true --yes\``,
      })
    } else if (f.id === 'grok') {
      const plan = await opts.grokPlan()
      const on = plan.accounts.filter((a) => a.status === 'on').length
      const off = plan.accounts.filter((a) => a.status === 'off').length
      // WHY: `taken` and `blocked` Accounts are nothing setup left undone, so they never count as `partly`.
      const status: SpeedHostStatus = !on ? 'off' : off ? 'partly' : 'on'
      hosts.push({
        ...base,
        status,
        how:
          status === 'on'
            ? on === plan.accounts.length
              ? 'every session shows it in the status line under the prompt'
              : 'sessions show it in the status line under the prompt; each account below says where it does not'
            : plan.status === 'ready'
              ? status === 'partly'
                ? 'set up in some accounts; `sideby speed setup grok` adds it to the others'
                : 'not set up; `sideby speed setup grok` shows the change first'
              : plan.message,
        accounts: plan.accounts.map(({ diff: _diff, ...a }) => a),
        ...(plan.status === 'blocked' &&
        plan.accounts.some((a) => a.status !== 'blocked' && a.status !== 'taken')
          ? { problem: plan.message }
          : {}),
      })
    } else if (f.id === 'codex') {
      hosts.push({
        ...base,
        status: 'unsupported',
        how: "not yet: sideby has no way to add the speed to Codex's status line",
      })
    } else if (f.id === 'agy') {
      hosts.push({
        ...base,
        status: 'unsupported',
        how: 'not possible: what Antigravity CLI gives its status line has no token counts',
      })
    }
  }
  return { hosts }
}
