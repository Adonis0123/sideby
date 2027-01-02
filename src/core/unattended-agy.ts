// WHY: ADR-0089 Unattended Mode's own entry in Antigravity CLI's `hooks.json`.
import type { Env } from '../types.ts'
import { type AgyHookSetup, agyHookSetup } from './agy-hooks.ts'
import type { Json } from './claude-settings-file.ts'
import { tildify } from './paths.ts'

export { agyHooksFile } from './agy-hooks.ts'
export type AgyUnattendedSetup = AgyHookSetup

export const AGY_UNATTENDED_KEY = 'sideby-unattended'

/** The exact `sideby-unattended` entry written into `~/.gemini/config/hooks.json` (ADR-0089). */
export function agyUnattendedHookEntry(): Json {
  return {
    PreToolUse: [
      {
        matcher: 'ask_question',
        hooks: [
          {
            type: 'command',
            command: 'sideby unattended-hook agy PreToolUse',
            timeout: 10,
          },
        ],
      },
    ],
    Stop: [
      {
        type: 'command',
        command: 'sideby unattended-hook agy Stop',
        timeout: 10,
      },
    ],
  }
}

export interface AgyUnattendedSummary {
  status: 'enabled' | 'ready' | 'blocked'
  file: string
  message: string
}

/** The Unattended Mode entry for Antigravity CLI (spec §3.37, ADR-0089). */
export function agyUnattendedSetup(opts: { home: string; stateDir: string; env: Env }): AgyUnattendedSetup {
  return agyHookSetup(opts, {
    key: AGY_UNATTENDED_KEY,
    entry: agyUnattendedHookEntry(),
    runs: 'Antigravity CLI runs `sideby unattended-hook` before questions and when a turn ends',
    summary:
      'Adds one named entry ("sideby-unattended") to ~/.gemini/config/hooks.json so Unattended Mode covers questions in Antigravity CLI sessions.',
    brings: 'so Unattended Mode covers Antigravity CLI questions (every local agy session)',
    now: 'Antigravity CLI sessions are now covered while Unattended Mode is on',
    undo: 'sideby unattended teardown agy',
  })
}

/** Read-only summary of Antigravity CLI's Unattended Mode hook status for `sideby unattended` and the Panel (ADR-0089). */
export async function agyUnattendedStatus(opts: {
  home: string
  stateDir: string
  env: Env
}): Promise<AgyUnattendedSummary> {
  const p = await agyUnattendedSetup(opts).plan()
  return { status: p.status, file: tildify(p.file, opts.home), message: p.message }
}
