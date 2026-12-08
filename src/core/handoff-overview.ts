// What the Panel's Auto Handoff page shows (spec §3.17 "页面与一键开启"): where each account's work would go next and
// the last hand-overs. Reads only; from the chain files it takes the accounts, times and triggers, never a Brief.
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { HOOK_FAMILIES } from '../handoff/hook.ts'
import { RUNTIME_HANDOFF_BATCH, type Runtime } from '../runtime.ts'
import type { HandoffSettings } from './config.ts'
import { isAccountDisabled } from './disabled.ts'
import { type ChainFile, FILES, type HandoffTrigger, readJsonFile } from './handoff-chain.ts'
import type { HandoffDecision } from './handoff-select.ts'

const SCAN_CHAINS = 40
const RECENT = 5

export interface RecentHandoff {
  from: string
  to: string
  /** When the next account started. */
  at: string
  trigger: HandoffTrigger | null
  briefSource: 'agent' | 'sideby' | 'user' | null
}

export interface HandoffOverview {
  settings: HandoffSettings
  /** Where each subscription account of a Family that can start a hand-over would send its work; empty while off. */
  takeover: { ref: string; family: string; starts: ('quota' | 'limit')[]; decision: HandoffDecision }[]
  recent: RecentHandoff[]
}

/** The latest hand-overs, newest first: a hop that ended with a trigger and was followed by another hop. */
export async function readRecentHandoffs(stateDir: string, limit = RECENT): Promise<RecentHandoff[]> {
  const root = join(stateDir, 'handoffs')
  const names = await readdir(root).catch(() => [] as string[])
  const dirs = (
    await Promise.all(
      names.map(async (n) => ({ n, t: (await stat(join(root, n)).catch(() => null))?.mtimeMs ?? 0 })),
    )
  )
    .sort((a, b) => b.t - a.t)
    .slice(0, SCAN_CHAINS)
  // WHY: read the newest chain files in parallel instead of sequentially awaiting up to 40 JSON reads.
  const chains = await Promise.all(dirs.map(({ n }) => readJsonFile<ChainFile>(join(root, n, FILES.chain))))
  const out: RecentHandoff[] = []
  for (const chain of chains) {
    const hops = Array.isArray(chain?.hops) ? chain.hops : []
    for (let i = 0; i + 1 < hops.length; i++) {
      const from = hops[i]!
      const to = hops[i + 1]!
      if (
        typeof from.ref !== 'string' ||
        typeof to.ref !== 'string' ||
        !Number.isFinite(Date.parse(to.startedAt))
      )
        continue
      out.push({
        from: from.ref,
        to: to.ref,
        at: to.startedAt,
        trigger: from.trigger ?? null,
        briefSource: from.briefSource ?? null,
      })
    }
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, limit)
}

/** `always`: also while Auto Handoff is off, to show what turning it on would do (the Handoff Rules). */
export async function handoffOverview(
  rt: Runtime,
  opts: { always?: boolean } = {},
): Promise<HandoffOverview> {
  const settings = rt.handoffSettings()
  const recent = await readRecentHandoffs(rt.paths.stateDir)
  if (!settings.auto && !opts.always) return { settings, takeover: [], recent }
  const starters = new Set(
    [...rt.families.values()]
      .filter((f) => f.handoff?.starts.length && HOOK_FAMILIES.includes(f.id))
      .map((f) => f.id),
  )
  const dis = rt.disabled()
  const subs = (await rt.accounts()).filter(
    (a) => starters.has(a.family) && a.kind === 'subscription' && !isAccountDisabled(a, dis),
  )
  const batch = RUNTIME_HANDOFF_BATCH.get(rt)
  // WHY: compute the shared account/quota/login candidate snapshot once for all starter accounts instead of O(N^2) handoffDecision calls.
  if (batch && subs.length > 1) {
    const decisions = await batch(subs)
    const takeover = subs.map((a, i) => ({
      ref: a.ref,
      family: a.family,
      starts: [...(rt.families.get(a.family)?.handoff?.starts ?? [])],
      decision: decisions[i]!,
    }))
    return { settings, takeover, recent }
  }
  const takeover = await Promise.all(
    subs.map(async (a) => {
      let decision: HandoffDecision
      try {
        decision = await rt.handoffDecision(a, [a.ref], { ahead: true })
      } catch (err) {
        decision = { kind: 'none', reason: (err as Error).message }
      }
      return {
        ref: a.ref,
        family: a.family,
        starts: [...(rt.families.get(a.family)?.handoff?.starts ?? [])],
        decision,
      }
    }),
  )
  return { settings, takeover, recent }
}
