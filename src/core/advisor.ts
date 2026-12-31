// WHY: ADR-0074. The settings file may hold secrets: only the key and `env` entry handled here may reach an
// output, an error or the undo record. Gateways often reject the headers of experimental features, so API
// Accounts that share the file must get the removed variable back at launch (`claude.apiBetasOff`).
import { rm } from 'node:fs/promises'
import type { Account, Env, ReadContext } from '../types.ts'
import {
  isObj,
  type Json,
  type KeyResult,
  keyRecordPath,
  lockedSettingsChange,
  readKeyRecord,
  readSettingsGroups,
  type SettingsProblem,
  writeKeyRecord,
  writeSettingsKey,
} from './claude-settings-file.ts'
import { editConfigAdvisor, editConfigClaude } from './config.ts'
import { UserError } from './errors.ts'

export const ADVISOR_KEY = 'advisorModel'
export const ADVISOR_MODELS = ['fable', 'opus', 'sonnet'] as const
export type AdvisorModel = (typeof ADVISOR_MODELS)[number]
export type AdvisorChoice = AdvisorModel | 'off'
export const ADVISOR_CHOICES: readonly AdvisorChoice[] = [...ADVISOR_MODELS, 'off']
export const isAdvisorChoice = (v: unknown): v is AdvisorChoice =>
  typeof v === 'string' && (ADVISOR_CHOICES as readonly string[]).includes(v)

export const ADVISOR_UNLOCK_VAR = 'CLAUDE_CODE_ENABLE_EXPERIMENTAL_ADVISOR_TOOL'
export const BETAS_VAR = 'CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS'
export const ADVISOR_OFF_VARS = ['CLAUDE_CODE_DISABLE_ADVISOR_TOOL', BETAS_VAR] as const

const TITLE: Record<AdvisorModel, string> = { fable: 'Fable', opus: 'Opus', sonnet: 'Sonnet' }
const RECORDS = 'advisor'
const ENV_NOT_OBJECT =
  'settings.json has an `env` that is not a JSON object; fix it in the file, then try again'

export type AdvisorState = AdvisorModel | 'other' | 'off' | 'missing' | 'blocked'

export interface AdvisorGroup {
  file: string
  accounts: string[]
  state: AdvisorState
  model?: string
  betasOff?: true
  betasValue?: string
  apiAccounts?: string[]
  why?: SettingsProblem
  reason?: string
  undo: boolean
  undoApiBetas?: true
  undoModel?: string
  undoBetas?: string
}

export interface AdvisorStatus {
  groups: AdvisorGroup[]
  unlock: boolean
  apiBetasOff: boolean
  envOff?: string
}

export interface AdvisorConfigState {
  unlock: boolean
  apiBetasOff: boolean
}

export type AdvisorSeen = Pick<AdvisorGroup, 'file' | 'state' | 'model' | 'betasValue'>

function looksAsSeen(obj: Json, seen: AdvisorSeen): boolean {
  const now = stateOf(obj[ADVISOR_KEY])
  const betas = isObj(obj.env) ? obj.env[BETAS_VAR] : undefined
  const value = truthy(betas) ? JSON.stringify(betas) : undefined
  return now.state === seen.state && now.model === seen.model && value === seen.betasValue
}

const CHANGED_SINCE =
  'settings.json changed after sideby read it, so nothing was changed. Look again and try again.'

export interface AdvisorChange {
  ok: boolean
  results: KeyResult[]
  unlocked: boolean
  apiBetas?: boolean
  message: string
}

interface AdvisorRecord {
  file: string
  hadKey: boolean
  previous?: unknown
  index?: number
  wrote?: string
  removed?: true
  betas?: { previous: unknown; index: number }
  apiBetas?: { previous: boolean | null }
  at: string
}

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:@[\]-]{0,99}$/

function stateOf(v: unknown): { state: AdvisorState; model?: string } {
  if (v === undefined) return { state: 'off' }
  if (typeof v !== 'string') return { state: 'other' }
  const text = v.trim()
  if (!text) return { state: 'off' }
  const alias = text.toLowerCase()
  if ((ADVISOR_MODELS as readonly string[]).includes(alias)) return { state: alias as AdvisorModel }
  return MODEL_ID.test(text) ? { state: 'other', model: text } : { state: 'other' }
}

function truthy(v: unknown): boolean {
  if (v === true) return true
  return typeof v === 'string' && ['1', 'true', 'yes', 'on'].includes(v.trim().toLowerCase())
}

export function advisorOffVar(env: Env): string | undefined {
  return ADVISOR_OFF_VARS.find((v) => truthy(env[v]))
}

export function unlockAdvisorEnv(env: Env, familyId: string, account: Pick<Account, 'kind'>): boolean {
  if (familyId !== 'claude' || account.kind === 'api') return false
  if (advisorOffVar(env) || env[ADVISOR_UNLOCK_VAR] !== undefined) return false
  env[ADVISOR_UNLOCK_VAR] = '1'
  return true
}

export function apiBetasEnv(env: Env, familyId: string, account: Pick<Account, 'kind'>): boolean {
  if (familyId !== 'claude' || account.kind !== 'api' || env[BETAS_VAR] !== undefined) return false
  env[BETAS_VAR] = '1'
  return true
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function holds(obj: Json, r: AdvisorRecord): boolean {
  return r.removed ? !Object.hasOwn(obj, ADVISOR_KEY) : same(obj[ADVISOR_KEY], r.wrote)
}

async function readRecord(stateDir: string, file: string): Promise<AdvisorRecord | null> {
  const r = await readKeyRecord(stateDir, RECORDS, file)
  if (!r || typeof r.hadKey !== 'boolean') return null
  if (r.removed !== true && typeof r.wrote !== 'string') return null
  const api = r.apiBetas as { previous?: unknown } | undefined
  if (api !== undefined && !(isObj(api) && (api.previous === null || typeof api.previous === 'boolean')))
    delete r.apiBetas
  return r as unknown as AdvisorRecord
}

function undoParts(
  obj: Json,
  r: AdvisorRecord,
): Pick<AdvisorGroup, 'undoApiBetas' | 'undoModel' | 'undoBetas'> {
  const model = r.removed ? r.hadKey : !(r.hadKey && same(r.previous, r.wrote))
  const env = obj.env
  const betas = r.betas !== undefined && (env === undefined || (isObj(env) && !Object.hasOwn(env, BETAS_VAR)))
  return {
    ...(r.apiBetas ? { undoApiBetas: true as const } : {}),
    ...(model ? { undoModel: r.hadKey ? JSON.stringify(r.previous) : 'removed' } : {}),
    ...(betas ? { undoBetas: JSON.stringify(r.betas?.previous) } : {}),
  }
}

function insertAt(obj: Json, key: string, value: unknown, index?: number): Json {
  const entries: [string, unknown][] = Object.entries(obj).filter(([k]) => k !== key)
  entries.splice(Math.min(index ?? entries.length, entries.length), 0, [key, value])
  return Object.fromEntries(entries)
}

export async function advisorGroups(accounts: readonly Account[], ctx: ReadContext): Promise<AdvisorGroup[]> {
  const claude = accounts.filter((a) => a.family === 'claude')
  const api = new Set(claude.filter((a) => a.kind === 'api').map((a) => a.ref))
  const out: AdvisorGroup[] = []
  for (const g of await readSettingsGroups(claude)) {
    const subs = g.accounts.filter((ref) => !api.has(ref))
    if (!subs.length) continue
    const apiAccounts = g.accounts.filter((ref) => api.has(ref))
    const base = { file: g.file, accounts: subs, ...(apiAccounts.length ? { apiAccounts } : {}) }
    if ('why' in g)
      out.push({
        ...base,
        state: g.why === 'no-settings' ? 'missing' : 'blocked',
        why: g.why,
        reason: g.reason,
        undo: false,
      })
    else if (g.obj.env !== undefined && !isObj(g.obj.env))
      out.push({ ...base, state: 'blocked', why: 'unsafe', reason: ENV_NOT_OBJECT, undo: false })
    else {
      const betas = isObj(g.obj.env) ? g.obj.env[BETAS_VAR] : undefined
      const record = await readRecord(ctx.stateDir, g.file)
      const undo = record !== null && holds(g.obj, record)
      out.push({
        ...base,
        ...stateOf(g.obj[ADVISOR_KEY]),
        ...(truthy(betas) ? { betasOff: true as const, betasValue: JSON.stringify(betas) } : {}),
        undo,
        ...(undo ? undoParts(g.obj, record) : {}),
      })
    }
  }
  return out
}

export async function advisorStatus(
  accounts: readonly Account[],
  ctx: ReadContext,
  cfg: AdvisorConfigState,
): Promise<AdvisorStatus> {
  const envOff = advisorOffVar(ctx.env)
  return {
    groups: await advisorGroups(accounts, ctx),
    unlock: cfg.unlock,
    apiBetasOff: cfg.apiBetasOff,
    ...(envOff ? { envOff } : {}),
  }
}

export function checkAdvisorAccount(account: Account): Account {
  if (account.family !== 'claude')
    throw new UserError(
      `${account.ref} is not a Claude Code account; the advisor is a Claude Code feature. Pick a Claude account, or leave out --account for all of them`,
    )
  if (account.kind === 'api')
    throw new UserError(
      `${account.ref} is an API account, and the advisor needs a Claude login. Pick a Claude subscription account, or leave out --account for all of them`,
    )
  return account
}

export function advisorScope<G extends { accounts: readonly string[] }>(
  groups: readonly G[],
  account?: string,
): G[] {
  return account ? groups.filter((g) => g.accounts.includes(account)) : [...groups]
}

// WHY: copied into the Panel page with `toString()`, so it may use nothing outside its own body.
export function advisorPending<
  G extends { state: string; betasOff?: boolean; apiAccounts?: readonly string[] },
>(
  groups: readonly G[],
  to: string,
  cfg: { unlock: boolean; apiBetasOff: boolean },
): { todo: G[]; unlocks: boolean; apiBetas: boolean } {
  const todo = groups.filter(
    (g) =>
      g.state !== 'missing' &&
      g.state !== 'blocked' &&
      (g.state !== to || (to !== 'off' && g.betasOff === true)),
  )
  const unlocks = to !== 'off' && !cfg.unlock && (todo.length > 0 || groups.some((g) => g.state === to))
  const apiBetas =
    to !== 'off' &&
    !cfg.apiBetasOff &&
    todo.some((g) => g.betasOff === true && (g.apiAccounts?.length ?? 0) > 0)
  return { todo, unlocks, apiBetas }
}

export function advisorPlan<G extends { state: string; betasOff?: boolean; apiAccounts?: readonly string[] }>(
  scope: readonly G[],
  to: AdvisorChoice,
  cfg: AdvisorConfigState,
): { todo: G[]; betas: G[]; apiAccounts: string[]; skipped: G[]; unlock: boolean; apiBetas: boolean } {
  const { todo, unlocks, apiBetas } = advisorPending(scope, to, cfg)
  const betas = to === 'off' ? [] : todo.filter((g) => g.betasOff === true)
  return {
    todo,
    betas,
    apiAccounts: betas.flatMap((g) => g.apiAccounts ?? []),
    skipped: scope.filter((g) => g.state === 'missing' || g.state === 'blocked'),
    unlock: unlocks,
    apiBetas,
  }
}

export function advisorNothingToDo(
  action: AdvisorChoice | 'undo',
  scope: readonly AdvisorGroup[],
): AdvisorChange {
  const none = (message: string): AdvisorChange => ({ ok: false, results: [], unlocked: false, message })
  if (action === 'undo') return none('There is nothing from sideby to undo.')
  if (!scope.length)
    return none(
      'No Claude subscription accounts found, so nothing was changed. The advisor needs a Claude login; API accounts cannot use it.',
    )
  const stuck = scope.find((g) => g.state === 'blocked' || g.state === 'missing')
  if (!scope.some((g) => g.state === action)) return none(`Nothing was changed: ${stuck?.reason}`)
  const already =
    action === 'off'
      ? 'The advisor is already off (nothing changed).'
      : `The advisor is already ${TITLE[action]} and sideby already unlocks it at launch (nothing changed).`
  return none(stuck ? `${already} ${stuck.accounts.join(', ')} cannot be changed: ${stuck.reason}.` : already)
}

function doneMessage(to: AdvisorChoice, betas: boolean, api: string[]): string {
  if (to === 'off')
    return 'Done. New sessions no longer ask an advisor; restart sessions that are already running.'
  return [
    `Done. Sessions sideby starts ask ${TITLE[to]} for advice at key moments, which uses more quota; restart sessions that are already running.`,
    betas ? `Removing ${BETAS_VAR} also turned Claude Code's other experimental features back on.` : '',
    api.length
      ? `API accounts ${api.join(', ')} still get ${BETAS_VAR}=1 from sideby when it starts them (config claude.apiBetasOff), so their gateway keeps working.`
      : '',
    'Sessions started with plain `claude` get it only where Anthropic has turned the advisor on. If a session says "Advisor unavailable", Anthropic has not enabled it for that account.',
  ]
    .filter(Boolean)
    .join(' ')
}

async function restoreApiBetas(configFile: string, previous: boolean | null): Promise<boolean> {
  const r = await editConfigClaude(configFile, (c) => {
    if (c.apiBetasOff !== true) return null
    const { apiBetasOff: _drop, ...rest } = c
    if (previous !== null) return { ...rest, apiBetasOff: previous }
    return Object.keys(rest).length ? rest : undefined
  })
  return r.changed
}

async function writeGroup(
  stateDir: string,
  g: AdvisorGroup,
  to: AdvisorChoice,
  apiBetas?: { previous: boolean | null },
  seen: AdvisorSeen = g,
): Promise<KeyResult & { betas: boolean; api: boolean }> {
  const dropBetas = to !== 'off'
  const box: { record?: AdvisorRecord } = {}
  const failed = await lockedSettingsChange(stateDir, g.file, async () => {
    const failed = await writeSettingsKey(
      g.file,
      (obj) => {
        const r: AdvisorRecord = {
          file: g.file,
          hadKey: Object.hasOwn(obj, ADVISOR_KEY),
          at: new Date().toISOString(),
        }
        if (r.hadKey) r.previous = obj[ADVISOR_KEY]
        if (to === 'off') {
          r.removed = true
          if (r.hadKey) r.index = Object.keys(obj).indexOf(ADVISOR_KEY)
          delete obj[ADVISOR_KEY]
        } else {
          r.wrote = to
          obj[ADVISOR_KEY] = to
        }
        const env = obj.env
        if (dropBetas && isObj(env) && truthy(env[BETAS_VAR])) {
          r.betas = { previous: env[BETAS_VAR], index: Object.keys(env).indexOf(BETAS_VAR) }
          obj.env = Object.fromEntries(Object.entries(env).filter(([k]) => k !== BETAS_VAR))
          if (apiBetas && g.apiAccounts?.length) r.apiBetas = apiBetas
        }
        box.record = r
        return obj
      },
      (obj) => {
        if (obj.env !== undefined && !isObj(obj.env)) return `${ENV_NOT_OBJECT}.`
        const betas = dropBetas && isObj(obj.env) && truthy(obj.env[BETAS_VAR])
        if (stateOf(obj[ADVISOR_KEY]).state === to && !betas)
          return 'It was set that way meanwhile; nothing changed.'
        return looksAsSeen(obj, seen) ? null : CHANGED_SINCE
      },
    )
    if (!failed && box.record) await writeKeyRecord(stateDir, RECORDS, g.file, box.record)
    return failed
  })
  const betas = !failed && box.record?.betas !== undefined
  const done = (to === 'off' ? 'Turned off.' : `Set to ${to}.`) + (betas ? ` Removed env.${BETAS_VAR}.` : '')
  return {
    file: g.file,
    accounts: g.accounts,
    ok: !failed,
    message: failed ?? done,
    betas,
    api: betas && box.record?.apiBetas !== undefined,
  }
}

export async function setAdvisor(
  accounts: readonly Account[],
  ctx: ReadContext,
  to: AdvisorChoice,
  opts: AdvisorConfigState & {
    configFile: string
    account?: string
    seen?: readonly AdvisorSeen[]
  },
): Promise<AdvisorChange> {
  const scope = advisorScope(await advisorGroups(accounts, ctx), opts.account)
  const plan = advisorPlan(scope, to, opts)
  if (!plan.todo.length && !plan.unlock) return advisorNothingToDo(to, scope)
  let apiPrev: { previous: boolean | null } | undefined
  if (plan.apiBetas) {
    try {
      const r = await editConfigClaude(opts.configFile, (c) => ({ ...c, apiBetasOff: true }))
      if (r.changed)
        apiPrev = { previous: typeof r.before?.apiBetasOff === 'boolean' ? r.before.apiBetasOff : null }
    } catch (err) {
      return {
        ok: false,
        results: [],
        unlocked: false,
        message: `Nothing was changed: sideby could not turn on config claude.apiBetasOff, which keeps ${BETAS_VAR} for ${plan.apiAccounts.join(', ')}: ${(err as Error).message}`,
      }
    }
  }
  const written: Awaited<ReturnType<typeof writeGroup>>[] = []
  for (const g of plan.todo) {
    const seen = opts.seen ? opts.seen.find((s) => s.file === g.file) : g
    if (seen) written.push(await writeGroup(ctx.stateDir, g, to, apiPrev, seen))
    else
      written.push({
        file: g.file,
        accounts: g.accounts,
        ok: false,
        message: CHANGED_SINCE,
        betas: false,
        api: false,
      })
  }
  const results: KeyResult[] = written.map(({ betas: _b, api: _a, ...r }) => r)
  const apiOn = apiPrev !== undefined && written.some((r) => r.api)
  if (apiPrev && !apiOn) await restoreApiBetas(opts.configFile, apiPrev.previous).catch(() => false)
  let ok = results.every((r) => r.ok)
  let unlocked = false
  let unlockFailed = ''
  if (plan.unlock && (!results.length || results.some((r) => r.ok))) {
    try {
      unlocked = (await editConfigAdvisor(opts.configFile, (c) => ({ ...c, unlock: true }))).changed
    } catch (err) {
      ok = false
      unlockFailed = (err as Error).message
    }
  }
  const api = written
    .filter((r) => r.betas)
    .flatMap((r) => scope.find((g) => g.file === r.file)?.apiAccounts ?? [])
  return {
    ok,
    results,
    unlocked,
    ...(apiOn ? { apiBetas: true } : {}),
    message: unlockFailed
      ? `The settings were changed, but sideby could not turn on unlocking at launch: ${unlockFailed}. Then run \`sideby advisor unlock on\`.`
      : !ok
        ? 'Some files could not be changed; see each line.'
        : doneMessage(
            to,
            written.some((r) => r.betas),
            api,
          ),
  }
}

export function advisorGroupsToUndo(groups: readonly AdvisorGroup[]): AdvisorGroup[] {
  return groups.filter((g) => g.undo)
}

export async function undoAdvisor(
  accounts: readonly Account[],
  ctx: ReadContext,
  opts: AdvisorConfigState & { configFile: string },
): Promise<AdvisorChange> {
  const groups = await advisorGroups(accounts, ctx)
  const todo = advisorGroupsToUndo(groups)
  if (todo.length === 0) return advisorNothingToDo('undo', [])
  const results: KeyResult[] = []
  let apiPrev: boolean | null | undefined
  let apiBack = true
  for (const g of todo) {
    const box: { record?: AdvisorRecord } = {}
    let back = false
    const failed = await lockedSettingsChange(ctx.stateDir, g.file, async () => {
      const record = await readRecord(ctx.stateDir, g.file)
      if (!record) return null
      box.record = record
      const failed = await writeSettingsKey(
        g.file,
        (obj) => {
          let out = obj
          if (record.removed) {
            if (record.hadKey) out = insertAt(out, ADVISOR_KEY, record.previous, record.index)
          } else if (record.hadKey) out[ADVISOR_KEY] = record.previous
          else delete out[ADVISOR_KEY]
          const b = record.betas
          if (b) {
            if (out.env === undefined) out.env = { [BETAS_VAR]: b.previous }
            else if (isObj(out.env) && !Object.hasOwn(out.env, BETAS_VAR))
              out.env = insertAt(out.env, BETAS_VAR, b.previous, b.index)
          }
          back = isObj(out.env) && truthy(out.env[BETAS_VAR])
          return out
        },
        (obj) =>
          holds(obj, record) ? null : 'The setting was changed after sideby set it, so it was left alone.',
      )
      if (!failed) await rm(keyRecordPath(ctx.stateDir, RECORDS, g.file), { force: true })
      return failed
    })
    const record = box.record
    if (!record && !failed) continue
    if (!record) apiBack = false
    if (record?.apiBetas) {
      apiPrev ??= record.apiBetas.previous
      if (failed || !back) apiBack = false
    }
    results.push({ file: g.file, accounts: g.accounts, ok: !failed, message: failed ?? 'Put back.' })
  }
  for (const g of groups)
    if (g.apiAccounts?.length && !todo.includes(g) && (await readRecord(ctx.stateDir, g.file))?.apiBetas)
      apiBack = false
  let apiOff = false
  if (apiPrev !== undefined && apiBack)
    apiOff = await restoreApiBetas(opts.configFile, apiPrev).catch(() => false)
  const ok = results.length > 0 && results.every((r) => r.ok)
  return {
    ok,
    results,
    unlocked: false,
    ...(apiOff ? { apiBetas: false } : {}),
    message: [
      ok
        ? 'Undone. New sessions go back to the previous advisor setting.'
        : 'Some files could not be put back; see each line.',
      apiOff
        ? `sideby no longer adds ${BETAS_VAR} for API accounts; the settings file sets it for them again.`
        : apiPrev !== undefined
          ? `API accounts still get ${BETAS_VAR} from sideby, because a file they use still lacks it. \`sideby config set claude.apiBetasOff false\` stops that.`
          : '',
      ok && opts.unlock
        ? 'sideby still unlocks /advisor at launch; `sideby advisor unlock off` stops that.'
        : '',
    ]
      .filter(Boolean)
      .join(' '),
  }
}

export async function setAdvisorUnlock(
  configFile: string,
  on: boolean,
): Promise<{ ok: boolean; unlock: boolean; message: string }> {
  const r = await editConfigAdvisor(configFile, (c) => {
    if (on) return { ...c, unlock: true }
    const { unlock: _drop, ...rest } = c
    return Object.keys(rest).length ? rest : undefined
  })
  if (!r.changed)
    return {
      ok: false,
      unlock: on,
      message: on
        ? 'sideby already unlocks /advisor at launch (nothing changed).'
        : 'sideby already leaves /advisor to Claude Code (nothing changed).',
    }
  return {
    ok: true,
    unlock: on,
    message: on
      ? 'Done. Claude sessions sideby starts now offer /advisor; restart sessions that are already running.'
      : 'Done. sideby no longer unlocks /advisor; Claude Code shows it only where Anthropic has turned it on. Restart sessions that are already running.',
  }
}
