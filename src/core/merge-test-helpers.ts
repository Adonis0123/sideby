// ADR-0144: the folders and runtimes the merge tests share.
import { readFile, symlink } from 'node:fs/promises'
import type { FakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import type { MergeDeps } from './merge.ts'

const login = (email: string) =>
  JSON.stringify({ oauthAccount: { emailAddress: email, organizationName: 'Example Team' } })

const HOUR_AGO = new Date(Date.now() - 3_600_000).toISOString()

/** WHY: one assistant line of 10 output tokens per message id, so Usage sums are easy to state. */
export const transcript = (session: string, ...ids: string[]) =>
  ids
    .map((id) =>
      JSON.stringify({
        type: 'assistant',
        timestamp: HOUR_AGO,
        sessionId: session,
        cwd: '/code/shop',
        message: {
          id,
          content: [{ type: 'text', text: 'ok' }],
          usage: { input_tokens: 0, output_tokens: 10 },
        },
      }),
    )
    .join('\n')

export const SHOP = 'projects/-code-shop'
export const BLOG = 'projects/-code-blog'

/** ADR-0144: a Main Account and `claude:001` signed in as the same login, each with sessions and memory of its own. */
export async function duplicate(h: FakeHome, email = 'me@example.com'): Promise<void> {
  await h.write('.claude.json', login('me@example.com'), 0o600)
  await h.write('.claude/settings.json', '{"main":true}')
  await h.write('.claude/CLAUDE.md', '# main rules\n')
  await h.write(`.claude/${SHOP}/s-main.jsonl`, transcript('s-main', 'msg_a'))
  await h.write(`.claude/${SHOP}/s-both.jsonl`, transcript('s-both', 'msg_b'))
  await h.write(`.claude/${SHOP}/s-same.jsonl`, transcript('s-same', 'msg_c'))
  await h.write(`.claude/${SHOP}/s-both/subagents/agent-2.jsonl`, transcript('s-both', 'msg_h'))
  await h.write(`.claude/${SHOP}/s-longer.jsonl`, transcript('s-longer', 'msg_j', 'msg_k'))
  await h.write(`.claude/${SHOP}/memory/MEMORY.md`, '- [a](a.md)\n')
  await h.write(`.claude/${SHOP}/memory/a.md`, 'main a\n')
  await h.write('.claude/plans/calm-river.md', 'main plan\n')

  await h.write('.claude-001/.claude.json', login(email), 0o600)
  await symlink(h.path('.claude/CLAUDE.md'), h.path('.claude-001/CLAUDE.md'))
  await symlink(h.path('.claude/settings.json'), h.path('.claude-001/settings.json'))
  await h.write('.claude-001/history.jsonl', '{"display":"hello"}\n')
  await h.write(`.claude-001/${SHOP}/s-own.jsonl`, transcript('s-own', 'msg_d'))
  await h.write(`.claude-001/${SHOP}/s-own/subagents/agent-1.jsonl`, transcript('s-own', 'msg_e'))
  await h.write(`.claude-001/${SHOP}/s-both.jsonl`, transcript('s-both', 'msg_b', 'msg_f'))
  await h.write(`.claude-001/${SHOP}/s-same.jsonl`, transcript('s-same', 'msg_c'))
  await h.write(`.claude-001/${SHOP}/s-both/subagents/agent-2.jsonl`, transcript('s-both', 'msg_h', 'msg_i'))
  await h.write(`.claude-001/${SHOP}/s-longer.jsonl`, transcript('s-longer', 'msg_j'))
  await h.write(`.claude-001/${SHOP}/memory/MEMORY.md`, '- [a](a.md)\n- [b](b.md)\n')
  await h.write(`.claude-001/${SHOP}/memory/a.md`, 'other a\n')
  await h.write(`.claude-001/${SHOP}/memory/b.md`, 'b\n')
  await h.write(`.claude-001/${BLOG}/s-blog.jsonl`, transcript('s-blog', 'msg_g'))
  await h.write(`.claude-001/${BLOG}/memory/MEMORY.md`, '- [n](n.md)\n')
  await h.write(`.claude-001/${BLOG}/memory/n.md`, 'n\n')
  await h.write('.claude-001/file-history/s-own/x@v1', 'checkpoint\n')
  await h.write('.claude-001/session-env/s-own/env', 'x=1\n')
  await h.write('.claude-001/plans/calm-river.md', 'other plan\n')
  await h.write('.claude-001/plans/quiet-hill.md', 'plan\n')
}

export const quiet = (
  h: FakeHome,
  live = 0,
  remove?: { trash?: MergeDeps['trash']; mergeStep?: MergeDeps['step'] },
) =>
  createRuntime({
    env: h.env,
    // WHY: no test may look at the programs and apps of the machine it runs on.
    desktop: { platform: 'linux' },
    ...(remove ? { remove } : {}),
    picks: { liveSessions: async () => new Map(live ? [['claude:001', live]] : []) },
    memory: { liveRuns: async () => ({ runs: [] }) },
  })

export const configOf = async (h: FakeHome) =>
  JSON.parse(await readFile(h.path('.config/sideby/config.json'), 'utf8').catch(() => '{}'))
