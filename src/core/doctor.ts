import { readdir } from 'node:fs/promises'
import type { HookBus } from '../plugins/bus.ts'
import type {
  Account,
  CheckResult,
  FamilyDef,
  Finding,
  FindingParams,
  FixResult,
  LoginProblem,
} from '../types.ts'
import { looksLikeBackup, mainDirOf } from './accounts.ts'
import { lstatOrNull, permBits, statOrNull } from './fs-safe.ts'
import { inspectSecretFile } from './secret-file.ts'
import { checkItem, credentialModeFinding, itemPaths } from './share-modes.ts'
import { checkInstalledSkills } from './skill-check.ts'

export interface AccountReport {
  ref: string
  family: string
  name: string
  kind: Account['kind']
  dir: string
  shared: { ok: number; total: number }
  backups: number
  findings: Finding[]
}

export interface FixOutcome {
  account: string
  item: string
  code: string
  ok: boolean
  message: string
  params?: FindingParams
}

export interface DoctorReport {
  status: 'ok' | 'issues'
  accounts: AccountReport[]
  /** Findings that are not about one Account (for example a missing Main Account). */
  general: Finding[]
  fixes: FixOutcome[]
}

export interface DoctorInput {
  home: string
  families: ReadonlyMap<string, FamilyDef>
  accounts: readonly Account[]
  bus: HookBus
  force?: boolean
  /** This sideby's version: when set, installed sideby skills of the checked Families are compared with it. */
  skillVersion?: string
  /**
   * More core checks for an Account that is not the Main Account, merged after its Shared Items. They are not
   * counted in `shared`; a result's `fix` runs with the others under `--fix` and must stay within what it checked.
   */
  extraChecks?: (account: Account) => Promise<CheckResult[]>
  /** An Account's Expired Login (ADR-0071), for every Account, the Main Account too; a throw counts as none. */
  loginProblem?: (account: Account) => Promise<LoginProblem | undefined>
}

/** The warning for an Expired Login (ADR-0071): only a new sign-in fixes it, so `--fix` never touches it. */
export function loginExpiredFinding(account: Account, problem: LoginProblem): Finding {
  return {
    level: 'warn',
    account: account.ref,
    item: 'login',
    code: 'login.expired',
    message: `${account.ref}: its sign-in has expired${problem.since ? ` (reported ${problem.since})` : ''}`,
    hint: `sign in again with \`sideby login ${account.ref}\``,
    source: 'core',
    fixable: false,
  }
}

const BACKUP_ENTRY = /(\.bak|backup|\.tmp)/i
const BACKUP_DIRS = new Set(['backups', 'tmp', '.tmp'])

async function countBackups(dir: string): Promise<number> {
  try {
    return (await readdir(dir)).filter((e) => BACKUP_ENTRY.test(e) && !BACKUP_DIRS.has(e)).length
  } catch {
    return 0
  }
}

function toFinding(r: CheckResult, account: string, source: string): Finding {
  return { ...r, account, source, fixable: Boolean(r.fixable && r.fix) }
}

async function checkAccount(input: DoctorInput, family: FamilyDef, account: Account): Promise<AccountReport> {
  const findings: Finding[] = []
  let okCount = 0
  let total = 0
  const mainDir = mainDirOf(family, input.home)
  const items = [...family.sharedItems]

  // WHY: run per-item filesystem checks, extra checks, login status, secret mode, plugin hooks, and backup count concurrently while preserving finding order.
  const [primaryFindings, extraFindings, expired, secretState, pluginResults, backups] = await Promise.all([
    !account.isMain
      ? Promise.all(
          items.map((item) => {
            const { mainPath, accountPath } = itemPaths(input.home, mainDir, account.dir, item)
            return checkItem({
              account,
              item,
              mainPath,
              accountPath,
              accountDir: account.dir,
              force: Boolean(input.force),
            })
          }),
        )
      : Promise.all(
          items
            .filter((i) => i.credential)
            .map(async (item) => {
              const credName = item.mainPath ?? item.path
              const { mainPath } = itemPaths(input.home, mainDir, account.dir, item)
              const st = await lstatOrNull(mainPath)
              return { item, credName, mainPath, st }
            }),
        ),
    !account.isMain && input.extraChecks
      ? Promise.resolve()
          .then(() => input.extraChecks!(account))
          .then(
            (rs) => (rs ?? []).filter((r) => r.level !== 'ok').map((r) => toFinding(r, account.ref, 'core')),
            (e) => [
              {
                level: 'warn' as const,
                account: account.ref,
                item: 'extra',
                code: 'extra-check.error',
                message: `could not finish an extra check of ${account.ref}: ${e instanceof Error ? e.message : String(e)}`,
                hint: 'run sideby doctor again; if it keeps failing, check that the folder it names is readable',
                fixable: false,
                source: 'core',
              },
            ],
          )
      : Promise.resolve([] as Finding[]),
    input.loginProblem ? input.loginProblem(account).catch(() => undefined) : Promise.resolve(undefined),
    account.secretFile ? inspectSecretFile(account.secretFile) : Promise.resolve(undefined),
    input.bus.runIsolated('doctor.check', family.id, {
      account,
      family,
      config: {},
    }),
    countBackups(account.dir),
  ])

  if (!account.isMain) {
    for (const res of primaryFindings as Awaited<ReturnType<typeof checkItem>>[]) {
      if (res.counted) {
        total++
        if (res.results[0]?.level === 'ok') okCount++
      }
      for (const r of res.results) if (r.level !== 'ok') findings.push(toFinding(r, account.ref, 'core'))
    }
    findings.push(...extraFindings)
    if (looksLikeBackup(account.name))
      findings.push({
        level: 'warn',
        account: account.ref,
        item: 'name',
        code: 'name.backup-like',
        message: `${account.ref} looks like a backup, not an account`,
        hint: `if it is a backup, add "${account.ref}" to "ignore" in the sideby config`,
        source: 'core',
        fixable: false,
      })
  } else {
    // The Main Account is the source of sharing; only its credential files are checked.
    for (const { item, credName, mainPath, st } of primaryFindings as {
      item: (typeof items)[number]
      credName: string
      mainPath: string
      st: Awaited<ReturnType<typeof lstatOrNull>>
    }[]) {
      if (item.noSymlink && st?.isSymbolicLink())
        findings.push(
          toFinding(
            {
              level: 'fail',
              item: credName,
              code: 'symlink-forbidden',
              message: `${credName} must not be a link`,
              hint: `replace the link with a regular credential file for ${account.ref}`,
            },
            account.ref,
            'core',
          ),
        )
      else if (st && !st.isSymbolicLink() && !st.isFile())
        findings.push(
          toFinding(
            {
              level: 'fail',
              item: credName,
              code: 'credential.not-file',
              message: `${credName} must be a regular file`,
              hint: `move it aside and sign in again for ${account.ref}`,
            },
            account.ref,
            'core',
          ),
        )
      else if (st?.isFile() && permBits(st) !== 0o600)
        findings.push(toFinding(credentialModeFinding(credName, mainPath, permBits(st)), account.ref, 'core'))
    }
  }

  if (expired?.kind === 'expired') findings.push(loginExpiredFinding(account, expired))

  if (account.secretFile && secretState) {
    if (secretState.kind === 'not-file')
      findings.push({
        level: 'fail',
        account: account.ref,
        item: 'proxy.env',
        code: 'secret.not-file',
        message: 'proxy.env must be a regular file, not a link or directory',
        source: 'core',
        fixable: false,
      })
    else if (secretState.kind === 'mode')
      findings.push(
        toFinding(
          credentialModeFinding('proxy.env', account.secretFile, secretState.mode),
          account.ref,
          'core',
        ),
      )
  }

  for (const r of pluginResults) {
    if (r.error) {
      findings.push({
        level: 'fail',
        account: account.ref,
        item: 'plugin',
        code: 'plugin.error',
        message: r.error.message,
        source: r.plugin,
        fixable: false,
      })
      continue
    }
    const results = r.result ?? []
    if (!Array.isArray(results)) {
      findings.push({
        level: 'fail',
        account: account.ref,
        item: 'plugin',
        code: 'plugin.error',
        message: `[${r.plugin}] doctor.check must return an array of findings`,
        source: r.plugin,
        fixable: false,
      })
      continue
    }
    for (const c of results) if (c?.level !== 'ok') findings.push(toFinding(c, account.ref, r.plugin))
  }

  return {
    ref: account.ref,
    family: account.family,
    name: account.name,
    kind: account.kind,
    dir: account.dir,
    shared: { ok: okCount, total },
    backups,
    findings,
  }
}

export async function runDoctor(input: DoctorInput): Promise<DoctorReport> {
  const active = [...input.families.values()]
    .map((family) => ({ family, list: input.accounts.filter((a) => a.family === family.id) }))
    .filter((entry) => entry.list.length > 0)

  // WHY: check every family's missing-main state, accounts, and installed skills in parallel while preserving deterministic output order.
  const [familyResults, skillFindings] = await Promise.all([
    Promise.all(
      active.map(async ({ family, list }) => {
        const [missingMain, checkedAccounts] = await Promise.all([
          !list.some((a) => a.isMain)
            ? statOrNull(mainDirOf(family, input.home)).then((st) =>
                st?.isDirectory()
                  ? null
                  : ({
                      level: 'fail' as const,
                      account: `${family.id}:main`,
                      item: 'main',
                      code: 'main.missing',
                      message: `${family.title} has accounts but no main account directory to share from`,
                      hint: `run ${family.bin} once so it creates its default directory`,
                      source: 'core',
                      fixable: false,
                    } satisfies Finding),
              )
            : Promise.resolve(null),
          Promise.all(list.map((account) => checkAccount(input, family, account))),
        ])
        return { missingMain, checkedAccounts }
      }),
    ),
    input.skillVersion
      ? checkInstalledSkills(
          input.home,
          active.map((x) => x.family),
          input.skillVersion,
        )
      : Promise.resolve([] as Finding[]),
  ])

  const general: Finding[] = []
  const accounts: AccountReport[] = []
  for (const r of familyResults) {
    if (r.missingMain) general.push(r.missingMain)
    accounts.push(...r.checkedAccounts)
  }
  general.push(...skillFindings)
  const failed = [...general, ...accounts.flatMap((a) => a.findings)].some((f) => f.level === 'fail')
  return { status: failed ? 'issues' : 'ok', accounts, general, fixes: [] }
}

/** Applies every fixable Finding once, in order; one failing fix never stops the others. */
export async function applyFixes(report: DoctorReport): Promise<FixOutcome[]> {
  const out: FixOutcome[] = []
  for (const f of report.accounts.flatMap((a) => a.findings)) {
    if (!f.fixable || !f.fix) continue
    let res: FixResult
    try {
      res = await f.fix()
    } catch (err) {
      res = { ok: false, message: (err as Error).message }
    }
    out.push({ account: f.account, item: f.item, code: f.code, ...res })
  }
  return out
}
