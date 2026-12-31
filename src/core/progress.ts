import type { Env } from '../types.ts'
import { type Config, editConfigProgress } from './config.ts'
import { prefersChinese } from './leaf-util.ts'
import {
  PROGRESS_CHOICES,
  PROGRESS_DEFAULT,
  PROGRESS_PROMPT_TIMEOUT_S,
  PROGRESS_STOP_TIMEOUT_S,
  validEvery,
} from './progress-state.ts'
import { type SessionHookPart, sidebyHookCommand } from './session-hooks.ts'

export const PROGRESS_FAMILIES: readonly string[] = ['claude']

export function progressHookPart(): SessionHookPart {
  const command = (event: string) => sidebyHookCommand('progress-hook', 'claude', event)
  return {
    id: 'progress',
    claude: {
      Stop: [
        {
          hooks: [
            {
              type: 'command',
              command: command('Stop'),
              asyncRewake: true,
              timeout: PROGRESS_STOP_TIMEOUT_S,
            },
          ],
        },
      ],
      UserPromptSubmit: [
        {
          hooks: [
            {
              type: 'command',
              command: command('UserPromptSubmit'),
              async: true,
              timeout: PROGRESS_PROMPT_TIMEOUT_S,
            },
          ],
        },
      ],
    },
    codex: {},
  }
}

export function progressSettingsLine(env: Env): string {
  return prefersChinese(env)
    ? 'sideby：已经给了 `--settings`，这个会话没有进度提醒（它的 hook 要通过 `--settings` 加入）。'
    : 'sideby: `--settings` is already given, so this session gets no progress reminders (their hooks go in through `--settings`).'
}

export interface ProgressView {
  on: boolean
  every?: number
  defaultEvery: number
  choices: number[]
  families: string[]
}

export function progressView(config: Config): ProgressView {
  const every = config.progress?.every
  return {
    on: validEvery(every),
    ...(validEvery(every) ? { every } : {}),
    defaultEvery: PROGRESS_DEFAULT,
    choices: [...PROGRESS_CHOICES],
    families: [...PROGRESS_FAMILIES],
  }
}

export async function setProgress(
  configFile: string,
  every: number | undefined,
): Promise<{ changed: boolean; before?: number; after?: number; config: Config['progress'] }> {
  const r = await editConfigProgress(configFile, every)
  const before = r.before?.every
  const after = r.after?.every
  return {
    changed: r.changed,
    ...(validEvery(before) ? { before } : {}),
    ...(validEvery(after) ? { after } : {}),
    config: r.after,
  }
}
