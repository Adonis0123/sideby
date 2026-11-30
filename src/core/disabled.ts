// WHY: operational pause state for Families and Accounts (ADR-0095); stops polling, picks and launches while keeping history.

import type { Account } from '../types.ts'
import type { DisabledConfig } from './config.ts'
import { UserError } from './errors.ts'

export function isFamilyDisabled(family: string, disabled?: DisabledConfig): boolean {
  return Boolean(disabled?.families?.includes(family))
}

export function isAccountDisabled(
  account: Pick<Account, 'family' | 'name'> & { kind?: Account['kind'] },
  disabled?: DisabledConfig,
): boolean {
  if (disabled?.accounts?.[account.family]?.includes(account.name)) return true
  if (account.kind === 'api') return false
  if (isFamilyDisabled(account.family, disabled)) {
    return !disabled?.keep?.[account.family]?.includes(account.name)
  }
  return false
}

export function disabledLaunchError(
  account: Pick<Account, 'family' | 'ref'> & { name?: Account['name']; kind?: Account['kind'] },
  disabled?: DisabledConfig,
): UserError {
  // WHY: an individually disabled API account stays paused even across `sideby enable <family>`, so direct the error at the account (ADR-0095 F08).
  const accountListed =
    account.name !== undefined && Boolean(disabled?.accounts?.[account.family]?.includes(account.name))
  const target =
    account.kind === 'api' || accountListed
      ? account.ref
      : isFamilyDisabled(account.family, disabled)
        ? account.family
        : account.ref
  return new UserError(`${account.ref} is disabled; run \`sideby enable ${target}\` to use it again`, {
    code: 'disabled',
  })
}

export interface DisabledChangePlan {
  kind: 'family' | 'account'
  target: string
  disabled: boolean
  changed: boolean
  already: boolean
  next: DisabledConfig
  kept: string[]
}

/** WHY: computes the next `config.disabled` state for CLI and Panel without duplicating Same Login or keep rules (ADR-0095). */
export function planDisabledChange(opts: {
  current: DisabledConfig | undefined
  kind: 'family' | 'account'
  family: string
  target: string
  disable: boolean
  accountKind?: Account['kind']
  names?: readonly string[]
  apiNames?: readonly string[]
  keepNames?: readonly string[]
  all?: boolean
}): DisabledChangePlan {
  const cur = opts.current ?? {}
  const families = [...(cur.families ?? [])]
  const accounts = { ...(cur.accounts ?? {}) }
  const keep = { ...(cur.keep ?? {}) }

  if (opts.kind === 'family') {
    const fam = opts.family
    const wasDisabled = families.includes(fam)
    const nextFamilies = opts.disable
      ? wasDisabled
        ? families
        : [...families, fam]
      : families.filter((f) => f !== fam)
    // WHY: keep explicitly disabled API accounts paused across family disable/enable toggles (ADR-0095 F08).
    const keptDisabledApi = (accounts[fam] ?? []).filter((n) => opts.apiNames?.includes(n))
    if (keptDisabledApi.length) accounts[fam] = keptDisabledApi
    else delete accounts[fam]
    if (opts.disable) {
      if (opts.all) delete keep[fam]
      else if (opts.keepNames !== undefined) {
        const uniq = [...new Set(opts.keepNames)]
        if (uniq.length) keep[fam] = uniq
        else delete keep[fam]
      }
    } else {
      // WHY: keep list stays saved when enabling so a later one-click disable restores the same exceptions (ADR-0095).
    }
    const next: DisabledConfig = {
      ...(nextFamilies.length ? { families: nextFamilies } : {}),
      ...(Object.keys(accounts).length ? { accounts } : {}),
      ...(Object.keys(keep).length ? { keep } : {}),
    }
    const changed = JSON.stringify(cur) !== JSON.stringify(next)
    return {
      kind: 'family',
      target: opts.target,
      disabled: opts.disable,
      changed,
      already: opts.disable ? wasDisabled : !wasDisabled,
      next,
      kept: keep[fam] ?? [],
    }
  }

  const fam = opts.family
  const peerNames = [...new Set(opts.names ?? [])]
  const famOff = families.includes(fam)
  if (famOff && opts.accountKind !== 'api') {
    const curKeep = [...(keep[fam] ?? [])]
    const wasKept = peerNames.some((n) => curKeep.includes(n))
    const curAcc = [...(accounts[fam] ?? [])]
    const wasAccOff = peerNames.some((n) => curAcc.includes(n))
    const nextKeep = opts.disable
      ? curKeep.filter((n) => !peerNames.includes(n))
      : [...curKeep, ...peerNames.filter((n) => !curKeep.includes(n))]
    if (nextKeep.length) keep[fam] = nextKeep
    else delete keep[fam]
    // WHY: if an account was also explicitly listed in `disabled.accounts`, enabling it clears that entry too (ADR-0095 F06).
    if (!opts.disable) {
      const nextAcc = curAcc.filter((n) => !peerNames.includes(n))
      if (nextAcc.length) accounts[fam] = nextAcc
      else delete accounts[fam]
    }
    const next: DisabledConfig = {
      ...(families.length ? { families } : {}),
      ...(Object.keys(accounts).length ? { accounts } : {}),
      ...(Object.keys(keep).length ? { keep } : {}),
    }
    return {
      kind: 'account',
      target: opts.target,
      disabled: opts.disable,
      changed: JSON.stringify(cur) !== JSON.stringify(next),
      already: opts.disable ? !wasKept || wasAccOff : wasKept && !wasAccOff,
      next,
      kept: keep[fam] ?? [],
    }
  }

  const curAcc = [...(accounts[fam] ?? [])]
  const wasOff = peerNames.some((n) => curAcc.includes(n))
  const nextAcc = opts.disable
    ? [...curAcc, ...peerNames.filter((n) => !curAcc.includes(n))]
    : curAcc.filter((n) => !peerNames.includes(n))
  if (nextAcc.length) accounts[fam] = nextAcc
  else delete accounts[fam]
  const next: DisabledConfig = {
    ...(families.length ? { families } : {}),
    ...(Object.keys(accounts).length ? { accounts } : {}),
    ...(Object.keys(keep).length ? { keep } : {}),
  }
  return {
    kind: 'account',
    target: opts.target,
    disabled: opts.disable,
    changed: JSON.stringify(cur) !== JSON.stringify(next),
    already: opts.disable ? wasOff : !wasOff,
    next,
    kept: keep[fam] ?? [],
  }
}

export interface DisabledUndoPatch {
  family: string
  familyAction: 'none' | 'add' | 'remove'
  addAccounts: string[]
  removeAccounts: string[]
  addKeep: string[]
  removeKeep: string[]
}

/**
 * WHY: captures only what one `disabled` change added/removed so Panel Undo restores prior explicit disables
 * without clobbering concurrent changes to other families or accounts (ADR-0095 F05).
 */
export function buildDisabledUndoPatch(
  family: string,
  before: DisabledConfig | undefined,
  after: DisabledConfig | undefined,
): DisabledUndoPatch {
  const bFam = Boolean(before?.families?.includes(family))
  const aFam = Boolean(after?.families?.includes(family))
  const familyAction = bFam === aFam ? 'none' : bFam ? 'add' : 'remove'
  const bAcc = before?.accounts?.[family] ?? []
  const aAcc = after?.accounts?.[family] ?? []
  const bKeep = before?.keep?.[family] ?? []
  const aKeep = after?.keep?.[family] ?? []
  return {
    family,
    familyAction,
    addAccounts: bAcc.filter((n) => !aAcc.includes(n)),
    removeAccounts: aAcc.filter((n) => !bAcc.includes(n)),
    addKeep: bKeep.filter((n) => !aKeep.includes(n)),
    removeKeep: aKeep.filter((n) => !bKeep.includes(n)),
  }
}

export function applyDisabledUndoPatch(
  current: DisabledConfig | undefined,
  patch: DisabledUndoPatch,
): DisabledConfig {
  const fam = patch.family
  const cur = current ?? {}
  let families = [...(cur.families ?? [])]
  if (patch.familyAction === 'add' && !families.includes(fam)) families.push(fam)
  else if (patch.familyAction === 'remove') families = families.filter((f) => f !== fam)

  const accounts = { ...(cur.accounts ?? {}) }
  const nextAcc = [
    ...(accounts[fam] ?? []).filter((n) => !patch.removeAccounts.includes(n)),
    ...patch.addAccounts.filter((n) => !(accounts[fam] ?? []).includes(n)),
  ]
  if (nextAcc.length) accounts[fam] = nextAcc
  else delete accounts[fam]

  const keep = { ...(cur.keep ?? {}) }
  const nextKeep = [
    ...(keep[fam] ?? []).filter((n) => !patch.removeKeep.includes(n)),
    ...patch.addKeep.filter((n) => !(keep[fam] ?? []).includes(n)),
  ]
  if (nextKeep.length) keep[fam] = nextKeep
  else delete keep[fam]

  return {
    ...(families.length ? { families } : {}),
    ...(Object.keys(accounts).length ? { accounts } : {}),
    ...(Object.keys(keep).length ? { keep } : {}),
  }
}
