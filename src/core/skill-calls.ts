// ADR-0177: a skill called by name anywhere in a message. Claude Code runs it there only in a terminal and Antigravity
// CLI only at the start, so sideby tells the AI beside the message: through its Claude Code mod, and through a hook of
// Antigravity CLI that the user adds here.
import { join } from 'node:path'
import type { Env } from '../types.ts'
import { type AgyHookSetup, agyHookSetup, hasAgyHook } from './agy-hooks.ts'
import { ownedFolder, readRegularFile, writeFileAtomic } from './fs-safe.ts'
import { orcaClaudeChat } from './handoff-chat-mark.ts'

export const AGY_SKILLS_KEY = 'sideby-skills'
export const SKILL_CALL_FAMILIES = ['claude', 'agy'] as const

const AGY_SPEC = {
  key: AGY_SKILLS_KEY,
  entry: {
    PreInvocation: [{ type: 'command', command: 'sideby skill-hook agy PreInvocation', timeout: 5 }],
  },
  runs: 'Antigravity CLI runs `sideby skill-hook` when you send a message',
  summary:
    'Adds one named entry ("sideby-skills") to ~/.gemini/config/hooks.json. When a message names a skill behind other text, sideby tells Antigravity CLI where that skill is. Your message stays as you wrote it, and sideby keeps none of it.',
  brings: 'so a skill you name anywhere in a message runs in Antigravity CLI (every local agy session)',
  now: 'a skill you name anywhere in a message now runs in Antigravity CLI',
  undo: 'sideby skills anywhere teardown agy',
}

export const agySkillCallsSetup = (opts: { home: string; stateDir: string; env: Env }): AgyHookSetup =>
  agyHookSetup(opts, AGY_SPEC)

const MARK = ['orca-chat', 'claude-skill-calls'] as const
const MARK_DAYS = 30
const DAY_MS = 86_400_000

/**
 * Notes that Orca starts its Claude Chats through sideby, with the mod that adds the note.
 * WHY: Orca does not say how it starts a Chat, and a new Chat has no process to look at.
 */
export async function markClaudeChat(
  stateDir: string,
  env: Env,
  args: readonly string[],
  now: Date,
): Promise<void> {
  if (!orcaClaudeChat(env, args)) return
  try {
    const dir = await ownedFolder(stateDir, [MARK[0]], { create: true, private: true })
    const at = await markedAt(stateDir)
    if (dir && (at === null || Math.abs(now.getTime() - at) >= DAY_MS))
      await writeFileAtomic(join(dir, MARK[1]), now.toISOString(), 0o600)
  } catch {
    // WHY: without the mark the list only says to put the skill first.
  }
}

async function markedAt(stateDir: string): Promise<number | null> {
  const dir = await ownedFolder(stateDir, [MARK[0]], { create: false }).catch(() => null)
  if (!dir) return null
  const r = await readRegularFile(join(dir, MARK[1]), { maxBytes: 64, encoding: 'utf8' })
  const at = r.ok ? Date.parse(r.data) : Number.NaN
  return Number.isNaN(at) ? null : at
}

async function claudeChatMarked(stateDir: string, now: Date): Promise<boolean> {
  const at = await markedAt(stateDir)
  return at !== null && now.getTime() - at < MARK_DAYS * DAY_MS
}

/** ADR-0177: per AI, whether a skill named behind other text in a Chat runs; an AI that needs nothing of sideby is not named. */
export async function skillCallsAnywhere(o: {
  home: string
  stateDir: string
  env: Env
  claudeMod: boolean
  now: Date
}): Promise<Record<(typeof SKILL_CALL_FAMILIES)[number], boolean>> {
  const [claude, agy] = await Promise.all([
    o.claudeMod && claudeChatMarked(o.stateDir, o.now),
    hasAgyHook(o.home, o.env, AGY_SPEC).catch(() => false),
  ])
  return { claude, agy }
}
