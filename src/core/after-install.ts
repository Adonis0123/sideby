// What follows an install (spec §3.23, ADR-0024): new sideby code is on disk, and what records the old code follows
// it. An Update (`applyUpdate`) and a Local Build switch (`switchLocal`) share this one order:
//
//   1. local refreshes: the desktop app and the login item record the Node and entry they start;
//   2. the install lock is released;
//   3. the sideby skill: updated in place (still under the lock), or by the new code (`sideby update --skill --yes`,
//      waited for or started on its own), which takes the lock itself;
//   4. a running background Panel starts again from the new code, last: the new Panel stops the old one as soon as it
//      boots, and the old one may be the process running steps 1 to 3.
//
// Programs run through the machine the caller passes (update.ts's swappable `UpdateDeps`), so tests start nothing.
import type { Env } from '../types.ts'
import type { OrcaPluginRefreshResult } from './orca-plugin.ts'
import { SKILL_INSTALL, SKILL_UPDATE } from './skill-check.ts'
import type { SkillUpdatePlan, UpdateDeps } from './update.ts'

export const SKILL_SYNC = ['sideby', 'update', '--skill', '--yes'] as const

export async function runSkillUpdate(
  m: UpdateDeps,
  plan: SkillUpdatePlan | undefined,
  env: Env,
  onOutput?: (text: string) => void,
): Promise<{ ok: boolean; message: string } | null> {
  if (!plan?.outdated || !plan.canRun) return null
  const [file, ...args] = SKILL_UPDATE
  const r = await m
    .exec(file, args, { env, ...(onOutput ? { onOutput } : {}) })
    .catch((e: unknown) => ({ code: 1, output: e instanceof Error ? e.message : String(e) }))
  if (r.code !== 0)
    return { ok: false, message: `\`${plan.command}\` failed (exit ${r.code}); run it yourself to see why` }
  // WHY: the skills tool exits 0 when its record does not list the skill, though it changed nothing.
  if (/No installed skills found/i.test(r.output))
    return {
      ok: false,
      message: `the skills tool does not list the sideby skill as one it installed, so it updated nothing; run \`${SKILL_INSTALL}\` to install the current one`,
    }
  return { ok: true, message: 'updated the sideby skill' }
}

export interface AfterInstallOptions {
  home: string
  release: () => Promise<void>
  app?: boolean
  autostart?: () => Promise<boolean | undefined>
  skill?: { plan: SkillUpdatePlan | undefined } | 'by-name'
  skillSync?: 'wait' | 'background'
  panelPort?: () => Promise<number | null>
  orcaPlugin?: boolean
  packageDir?: string
  targetVersion?: string
  onOutput?: (text: string) => void
}

export interface AfterInstallResult {
  restartedPanel: boolean
  refreshedApp: boolean
  refreshedAutostart?: boolean
  orcaPluginStatus?: Exclude<OrcaPluginRefreshResult['status'], 'not-installed'>
  orcaPluginUpdated?: boolean
  orcaPluginMessage?: string
  orcaPluginApprovalCommand?: string
  orcaPluginApprovalDetails?: string
  skillUpdated?: boolean
  skillMessage?: string
  skillSynced?: boolean
  skillSyncStarted?: boolean
}

async function autostartByName(m: UpdateDeps, home: string, env: Env): Promise<boolean | undefined> {
  // Never created here: only a login item `sideby autostart on` wrote is refreshed (ADR-0029).
  const panel = (await m.autostartInstalled(home).catch(() => false))
    ? await m.refreshAutostart(env).catch(() => false)
    : undefined
  // The menu bar item's login item records the same Node and entry (ADR-0034); not reported, and never created here.
  if (await m.autostartInstalled(home, 'menubar').catch(() => false))
    await m.refreshAutostart(env, 'menubar').catch(() => false)
  return panel
}

export async function afterInstall(
  m: UpdateDeps,
  env: Env,
  o: AfterInstallOptions,
): Promise<AfterInstallResult> {
  let freed = false
  const release = async () => {
    if (freed) return
    freed = true
    await o.release().catch(() => {})
  }
  try {
    const refreshedApp =
      !!o.app &&
      (await m.appInstalled(o.home, env).catch(() => false)) &&
      (await m.refreshApp(env).catch(() => false))
    const refreshedAutostart = await (o.autostart ?? (() => autostartByName(m, o.home, env)))().catch(
      () => false,
    )
    if (
      m.orcaShimInstalled &&
      m.refreshOrcaShim &&
      (await m.orcaShimInstalled(o.home, env).catch(() => false))
    ) {
      await m.refreshOrcaShim(env).catch(() => false)
    }
    const orcaRes: OrcaPluginRefreshResult | undefined =
      o.orcaPlugin !== false && m.refreshOrcaPlugin
        ? await m
            .refreshOrcaPlugin(o.home, env, {
              ...(o.packageDir ? { packageDir: o.packageDir } : {}),
              ...(o.targetVersion ? { targetVersion: o.targetVersion } : {}),
            })
            .catch(
              (err: unknown): OrcaPluginRefreshResult => ({
                status: 'failed',
                message: err instanceof Error ? err.message : String(err),
              }),
            )
        : undefined
    const orcaFields: Partial<AfterInstallResult> =
      !orcaRes || orcaRes.status === 'not-installed'
        ? {}
        : {
            orcaPluginStatus: orcaRes.status,
            ...(orcaRes.status === 'updated'
              ? { orcaPluginUpdated: true }
              : orcaRes.status === 'up-to-date'
                ? {}
                : { orcaPluginUpdated: false }),
            ...(orcaRes.message ? { orcaPluginMessage: orcaRes.message } : {}),
            ...(orcaRes.command ? { orcaPluginApprovalCommand: orcaRes.command } : {}),
            ...(orcaRes.details ? { orcaPluginApprovalDetails: orcaRes.details } : {}),
          }
    const background = o.skillSync === 'background'
    const plan = o.skill && o.skill !== 'by-name' ? o.skill.plan : undefined
    const due = o.skill === 'by-name' || (!!plan?.outdated && plan.canRun)
    let skill: Partial<AfterInstallResult> = {}
    if (due && !background && plan) {
      const r = await runSkillUpdate(m, plan, env, o.onOutput)
      if (r) skill = { skillUpdated: r.ok, skillMessage: r.message }
    }
    await release()
    if (due && background)
      skill = {
        skillSyncStarted: await m.startDetached(SKILL_SYNC[0], SKILL_SYNC.slice(1), env).catch(() => false),
      }
    else if (due && !plan) {
      const u = await m
        .exec(SKILL_SYNC[0], SKILL_SYNC.slice(1), { env, ...(o.onOutput ? { onOutput: o.onOutput } : {}) })
        .catch(() => ({ code: 1, output: '' }))
      skill = { skillSynced: u.code === 0 }
    }
    const port = o.panelPort ? await o.panelPort().catch(() => null) : null
    const restartedPanel = port !== null && (await m.restartPanel(env, port).catch(() => false))
    return {
      restartedPanel,
      refreshedApp,
      ...(refreshedAutostart === undefined ? {} : { refreshedAutostart }),
      ...orcaFields,
      ...skill,
    }
  } finally {
    await release()
  }
}
