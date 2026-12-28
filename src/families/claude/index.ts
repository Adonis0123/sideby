// Built-in Family Plugin for Claude Code (spec §3.4, checked against Claude Code 2.1.289).

import { readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { FileMemo } from '../../core/file-memo.ts'
import { identityFromJsonFile, identityOf } from '../../core/identity.ts'
import { readSecretFile } from '../../core/secret-file.ts'
import { claudeStatusline } from '../../quota/claude-statusline.ts'
import type { Account, FamilyDef, LoginState, Plugin, SharedItemDef } from '../../types.ts'
import { BUILTIN_LOGOS } from '../logos.ts'
import {
  dirWrittenAt,
  groupedEntryWrittenAt,
  resumeFlagSession,
  withoutResumeFlag,
} from '../shared/sessions.ts'
import { claudeAiTaskArgs } from './ai-task.ts'
import { claudeHandoff } from './handoff.ts'
import { CLAUDE_LAYOUT } from './layout.ts'
import { readClaudeLoginEvents } from './login-events.ts'
import { claudeModelChoice } from './model.ts'
import { readClaudeQuota } from './quota.ts'
import { claudeQuotaFetch } from './quota-fetch.ts'
import { readClaudeTuning } from './tuning.ts'
import { readClaudeUsage } from './usage.ts'

/** ADR-0144: what a user sets up in an Account folder; `sideby new` links each to the Main Account's. */
export const LINKED = [
  'settings.json',
  'settings.local.json',
  'skills',
  'commands',
  'plugins',
  'hooks',
  'themes',
  'keybindings.json',
  'CLAUDE.md',
]

/** The Main Account keeps `.claude.json` in HOME; other Accounts keep it inside their directory. */
export function claudeJsonOf(account: Account): string {
  return account.isMain ? join(dirname(account.dir), '.claude.json') : join(account.dir, '.claude.json')
}

const loginMemo = new FileMemo<LoginState>()

/** Only checks whether `oauthAccount` is present; the parsed content is dropped immediately. */
async function loginState(account: Account): Promise<LoginState> {
  const file = claudeJsonOf(account)
  const st = await stat(file).catch(() => null)
  if (!st?.isFile()) return 'unknown'
  const pass = loginMemo.pass(file)
  try {
    return await pass.get(file, st, async () => {
      let parsed: unknown
      try {
        parsed = JSON.parse(await readFile(file, 'utf8'))
      } catch {
        return 'unknown'
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return 'unknown'
      return (parsed as Record<string, unknown>).oauthAccount != null ? 'logged-in' : 'logged-out'
    })
  } finally {
    pass.done()
  }
}

/**
 * `oauthAccount.emailAddress` and `organizationName` from `.claude.json`; nothing else is kept. The organization a
 * personal sign-in gets by default ("<name>'s Organization") says nothing new, so it is left out.
 */
export function claudeIdentity(account: Account) {
  return identityFromJsonFile(claudeJsonOf(account), (data) => {
    const o = (data as { oauthAccount?: { emailAddress?: unknown; organizationName?: unknown } } | null)
      ?.oauthAccount
    if (typeof o !== 'object' || o === null) return undefined
    const org =
      typeof o.organizationName === 'string' && !/'s Organization$/.test(o.organizationName)
        ? o.organizationName
        : undefined
    return identityOf(o.emailAddress, org)
  })
}

async function model(account: Account): Promise<string | undefined> {
  if (account.kind === 'api') {
    if (!account.secretFile) return undefined
    try {
      return (await readSecretFile(account.secretFile)).ANTHROPIC_MODEL || undefined
    } catch {
      return undefined
    }
  }
  try {
    const s = JSON.parse(await readFile(join(account.dir, 'settings.json'), 'utf8')) as { model?: unknown }
    return typeof s?.model === 'string' && s.model ? s.model : undefined
  } catch {
    return undefined
  }
}

export const claudeFamily: FamilyDef = {
  id: 'claude',
  title: 'Claude Code',
  logo: BUILTIN_LOGOS.claude,
  bin: 'claude',
  installUrl: 'https://code.claude.com/docs/en/setup',
  selectVar: 'CLAUDE_CONFIG_DIR',
  layout: CLAUDE_LAYOUT,
  // `plugins` alone is too generic: claude-code-router keeps `~/.claude-code-router/plugins`.
  markers: [
    '.claude.json',
    'settings.json',
    'settings.local.json',
    'skills',
    'commands',
    'hooks',
    'themes',
    'CLAUDE.md',
    'projects',
  ],
  hijackVars: [
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'ANTHROPIC_BASE_URL',
    'ANTHROPIC_MODEL',
    'ANTHROPIC_SMALL_FAST_MODEL',
    'ANTHROPIC_DEFAULT_HAIKU_MODEL',
    'ANTHROPIC_DEFAULT_SONNET_MODEL',
    'ANTHROPIC_DEFAULT_OPUS_MODEL',
  ],
  apiVars: ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_MODEL'],
  secretVar: 'ANTHROPIC_AUTH_TOKEN',
  // `-p` is one non-interactive prompt (Claude Code 2.1.301 --help, 2026-10-17).
  probe: {
    args: ['-p', 'Reply with OK'],
    model: { flags: ['--model'], args: (m) => ['--model', m, '-p', 'Reply with OK'] },
  },
  aiTaskArgs: claudeAiTaskArgs,
  settingsFile: 'settings.json',
  sharedItems: [
    ...LINKED.map((path): SharedItemDef => ({ path, mode: 'link' })),
    {
      path: '.claude.json',
      mode: 'json-key',
      key: 'mcpServers',
      mergeEntries: true,
      keepExtraEntries: true,
      mainPath: '.claude.json',
      credential: true,
    },
  ],
  login: {
    args: ['auth', 'login'],
    hint: 'Opens the browser to sign this account in to Claude (`claude auth login`).',
  },
  loginState,
  // An Expired Login (ADR-0071): the transcripts' own records, never a token or `expiresAt`.
  readLoginEvents: readClaudeLoginEvents,
  model,
  modelChoice: claudeModelChoice,
  identity: claudeIdentity,
  readQuota: readClaudeQuota,
  // Newer of the two shows: the status line's reading while a session runs, else the `/usage` answer (ADR-0063).
  fetchQuota: claudeQuotaFetch,
  readUsage: readClaudeUsage,
  readTuning: readClaudeTuning,
  quotaSetup: claudeStatusline,
  // Claude Code cannot spend a Limit Reset or tell how many an Account holds: only the vendor's page can (ADR-0072).
  limitReset: { vendorPage: 'https://claude.ai/settings/usage' },
  resumedSession: resumeFlagSession,
  sessionWrittenAt: (account, id) =>
    groupedEntryWrittenAt(join(account.dir, 'projects'), `${id}.jsonl`, 'file'),
  // Claude Code makes this directory for SessionStart hooks before the first message is saved (ADR-0009).
  sessionStartedAt: (account, id) => dirWrittenAt(join(account.dir, 'session-env', id)),
  withoutResume: withoutResumeFlag,
  handoff: claudeHandoff,
}

export const claudePlugin: Plugin = {
  name: 'claude',
  register(api) {
    api.family(claudeFamily)
  },
}
