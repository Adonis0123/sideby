import { constants } from 'node:fs'
import { open, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { lstatOrNull, permBits, sha256, writeIfUnchanged } from '../../core/fs-safe.ts'
import { identityFromJsonFile, identityOf, jwtEmail } from '../../core/identity.ts'
import { hasCodexSharedKeychainMcpRisk, setTomlTopLevelKey } from '../../core/toml-merge.ts'
import type { Account, FamilyDef, LoginState, Plugin } from '../../types.ts'
import { BUILTIN_LOGOS } from '../logos.ts'
import { nestedFileWrittenAt, resumeSubcommandSession } from '../shared/sessions.ts'
import { topLevelTomlString } from '../shared/toml.ts'
import { codexHandoff } from './handoff.ts'
import { codexModelChoice } from './model.ts'
import { codexQuotaFetch, useCodexLimitReset } from './quota.ts'
import { readCodexQuota, readCodexUsage } from './rollout.ts'
import { readCodexTuning } from './tuning.ts'

const FILE_STORE_KEY = 'cli_auth_credentials_store'
const CODEX_BYPASS = ['--dangerously-bypass-approvals-and-sandbox', '--yolo']

async function readModel(account: Account): Promise<string | undefined> {
  try {
    return topLevelTomlString(await readFile(join(account.dir, 'config.toml'), 'utf8'), 'model')
  } catch {
    return undefined
  }
}

/** The email claim of `tokens.id_token` in auth.json; the token and every other claim are dropped. */
export function codexIdentity(account: Account) {
  return identityFromJsonFile(join(account.dir, 'auth.json'), (data) =>
    identityOf(jwtEmail((data as { tokens?: { id_token?: unknown } } | null)?.tokens?.id_token)),
  )
}

export const codexFamily: FamilyDef = {
  id: 'codex',
  title: 'Codex',
  logo: BUILTIN_LOGOS.codex,
  bin: 'codex',
  installUrl: 'https://github.com/openai/codex',
  selectVar: 'CODEX_HOME',
  layout: { main: '.codex', account: '.codex-<name>' },
  hijackVars: ['OPENAI_API_KEY', 'OPENAI_BASE_URL', 'CODEX_API_BASE_URL'],
  apiVars: ['OPENAI_BASE_URL', 'OPENAI_API_KEY'],
  secretVar: 'OPENAI_API_KEY',
  // `exec` refuses to run outside a git repo unless this flag is set (Codex 0.163.0 --help:
  // allow running outside a Git repository). The probe's cwd is a temp directory.
  probe: {
    args: ['exec', '--skip-git-repo-check', 'Reply with OK'],
    // `exec` reads its own `-m`; a `-m` before the subcommand does not reach it.
    model: {
      flags: ['-m', '--model'],
      args: (m) => ['exec', '--skip-git-repo-check', '-m', m, 'Reply with OK'],
    },
  },
  // `-i, --image <FILE>...` takes several values (Codex 0.163.0 --help); AI Tasks pass `--image=<path>`, one value
  // per flag, so the prompt after it stays a positional argument.
  imageArg: '--image',
  // An AI Task keeps Codex's approvals and sandbox (ADR-0031): the one flag that turns both off, and its `--yolo`
  // alias, are dropped before `--`. Codex has no mode that blocks only risky actions, so nothing is added.
  aiTaskArgs(args) {
    const end = args.indexOf('--')
    const options = end === -1 ? args : args.slice(0, end)
    return [...options.filter((a) => !CODEX_BYPASS.includes(a)), ...(end === -1 ? [] : args.slice(end))]
  },
  settingsFile: 'config.toml',
  sharedItems: [
    { path: 'AGENTS.md', mode: 'link' },
    { path: 'hooks.json', mode: 'link' },
    { path: 'plugins', mode: 'link' },
    { path: 'rules', mode: 'link' },
    { path: 'skills', mode: 'link' },
    { path: 'config.toml', mode: 'local-if-api', tomlMergeTable: 'mcp_servers' },
    { path: 'auth.json', mode: 'info', credential: true },
  ],
  login: {
    args: ['login'],
    hint: "Sign in with ChatGPT in the browser; the login is saved to this account's auth.json",
  },
  // A non-main Account keeps its login in its own auth.json instead of the shared OS keyring.
  defaultArgs(account, userArgs) {
    if (account.isMain || userArgs.some((a) => a.includes(FILE_STORE_KEY))) return []
    return ['-c', `${FILE_STORE_KEY}="file"`]
  },
  // `tui.terminal_title` takes only built-in items; an empty list leaves the title sideby set alone.
  keepTitle: { key: 'tui.terminal_title', args: ['-c', 'tui.terminal_title=[]'] },
  async loginState(account): Promise<LoginState> {
    try {
      return (await stat(join(account.dir, 'auth.json'))).isFile() ? 'logged-in' : 'unknown'
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'logged-out' : 'unknown'
    }
  },
  model: readModel,
  modelChoice: codexModelChoice,
  identity: codexIdentity,
  readQuota: (account) => readCodexQuota(account.dir),
  fetchQuota: codexQuotaFetch,
  // Spending a Limit Reset the Account holds, only after the user confirmed it (ADR-0072).
  limitReset: { use: useCodexLimitReset },
  readUsage: (account, ctx) => readCodexUsage(account.dir, ctx.now),
  readTuning: readCodexTuning,
  resumedSession: resumeSubcommandSession,
  sessionWrittenAt: (account, id) => nestedFileWrittenAt(join(account.dir, 'sessions'), `-${id}.jsonl`),
  handoff: codexHandoff,
}

async function readBoundedRegularFile(filePath: string, maxBytes = 262_144): Promise<string | undefined> {
  // WHY: O_NONBLOCK + isFile() prevents doctor.check from hanging on a FIFO while still following valid symlinks.
  const fh = await open(filePath, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const st = await fh.stat()
    if (!st.isFile()) return undefined
    const buf = Buffer.alloc(Math.min(st.size || maxBytes, maxBytes))
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0)
    return buf.subarray(0, bytesRead).toString('utf8')
  } finally {
    await fh.close()
  }
}

export const codexPlugin: Plugin = {
  name: 'codex',
  register(api) {
    api.family(codexFamily)
    api.on('doctor.check', { family: 'codex' }, async ({ account }) => {
      if (account.isMain) return []
      const cfgPath = join(account.dir, 'config.toml')
      let text: string | undefined
      try {
        text = await readBoundedRegularFile(cfgPath)
        if (!text || !hasCodexSharedKeychainMcpRisk(text)) return []
      } catch {
        return []
      }
      const lst = await lstatOrNull(cfgPath)
      const isRealFile = Boolean(lst?.isFile() && !lst.isSymbolicLink())
      if (isRealFile) {
        const beforeHash = sha256(Buffer.from(text, 'utf8'))
        const mode = lst ? permBits(lst) : 0o600
        return [
          {
            level: 'warn',
            item: 'config.toml#mcp_servers',
            code: 'codex.mcp-oauth-keyring-shared',
            message:
              'config.toml enables remote HTTP MCP servers without mcp_oauth_credentials_store = "file"; macOS Keychain ("Codex MCP Credentials") may be shared across CODEX_HOME accounts',
            hint: 'run `sideby doctor --fix` to set mcp_oauth_credentials_store = "file" on this account',
            fixable: true,
            fix: async () => {
              const curLst = await lstatOrNull(cfgPath)
              if (!curLst?.isFile() || curLst.isSymbolicLink()) {
                return { ok: false, message: 'config.toml is no longer a regular file; skipped' }
              }
              const patched = setTomlTopLevelKey(text, 'mcp_oauth_credentials_store', '"file"')
              if (!patched.changed)
                return { ok: true, message: 'mcp_oauth_credentials_store already set to "file"' }
              const ok = await writeIfUnchanged(cfgPath, beforeHash, patched.nextText, mode)
              return ok
                ? { ok: true, message: 'set mcp_oauth_credentials_store = "file" in config.toml' }
                : { ok: false, message: 'config.toml changed while updating; run doctor again' }
            },
          },
        ]
      }
      return [
        {
          level: 'warn',
          item: 'config.toml#mcp_servers',
          code: 'codex.mcp-oauth-keyring-shared',
          message:
            'config.toml enables remote HTTP MCP servers without mcp_oauth_credentials_store = "file"; macOS Keychain ("Codex MCP Credentials") may be shared across CODEX_HOME accounts',
          hint: 'verify per-account OAuth isolation in Codex, or route approved delegated OAuth servers through a Shared Auth Facade',
        },
      ]
    })
  },
}
