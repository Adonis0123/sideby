import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { locate, readObject } from '../../core/claude-settings-file.ts'
import { writeFileAtomic } from '../../core/fs-safe.ts'
import type { FamilyHandoff } from '../../types.ts'
import { type ArgRules, carryArgs, hasOption, promptAfterDashes } from '../shared/handoff-args.ts'

export const CLAUDE_ARGS: ArgRules = {
  valued: [
    '--agent',
    '--agents',
    '--append-system-prompt',
    '--append-system-prompt-file',
    '--autocompact',
    '--debug-file',
    '--effort',
    '--environment',
    '--fallback-model',
    '--input-format',
    '--json-schema',
    '--max-budget-usd',
    '--model',
    '-n',
    '--name',
    '--output-format',
    '--permission-mode',
    '--permission-prompts',
    '--plugin-dir',
    '--plugin-url',
    '--remote-control-session-name-prefix',
    '--session-id',
    '--setting-sources',
    '--settings',
    '--system-prompt',
    '--system-prompt-file',
    '--system-prompt-snapshot',
  ],
  variadic: [
    '--add-dir',
    '--allowedTools',
    '--allowed-tools',
    '--betas',
    '--disallowedTools',
    '--disallowed-tools',
    '--file',
    '--mcp-config',
    '--tools',
  ],
  optional: [
    '--cloud',
    '-d',
    '--debug',
    '--from-pr',
    '--prompt-suggestions',
    '--remote-control',
    '-r',
    '--resume',
    '--teleport',
    '-w',
    '--worktree',
  ],
  drop: [
    '-r',
    '--resume',
    '-c',
    '--continue',
    '--fork-session',
    '--session-id',
    '--from-pr',
    '--teleport',
    '-n',
    '--name',
    '-p',
    '--print',
  ],
}

export const claudeHandoff: FamilyHandoff = {
  starts: ['quota', 'limit'],
  async hookArgs(command, stateDir) {
    const dir = join(stateDir, 'handoff')
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const hook = (event: Parameters<typeof command>[0]) => [
      { hooks: [{ type: 'command', command: command(event) }] },
    ]
    const settings = {
      hooks: {
        SessionStart: hook('SessionStart'),
        PostToolUse: hook('PostToolUse'),
        // ADR-0056: IdleWatch watches the Quota while the session waits on background work; 18000 s is five hours.
        Stop: [
          {
            hooks: [
              { type: 'command', command: command('Stop') },
              { type: 'command', command: command('IdleWatch'), asyncRewake: true, timeout: 18000 },
            ],
          },
        ],
        StopFailure: [
          {
            matcher: 'rate_limit|authentication_failed',
            hooks: [{ type: 'command', command: command('StopFailure') }],
          },
        ],
      },
    }
    const file = join(dir, 'claude-settings.json')
    await writeFileAtomic(file, `${JSON.stringify(settings, null, 2)}\n`, 0o600)
    return ['--settings', file]
  },
  // WHY: Claude Code 2.1.326 asks to trust an `--add-dir` folder it has not seen, so this is only the fallback
  // for `permissions.additionalDirectories` in sideby's `--settings` file.
  dirArgs: (dir) => ['--add-dir', dir],
  promptArgs: promptAfterDashes,
  // WHY: `--name=<title>` prevents a leading `-` in the task title from being parsed as another CLI flag (ADR-0121).
  titleArgs: (title) => (title.startsWith('-') ? [`--name=${title}`] : ['--name', title]),
  continueArgs: (args) => carryArgs(args, CLAUDE_ARGS),
  resumeArgs: (id) => ['--resume', id],
  async eligibility(args) {
    if (hasOption(args, ['-p', '--print']))
      return { start: false, receive: false, reason: 'a headless run (`-p`) has nobody to hand over to' }
    if (hasOption(args, ['--settings']))
      return {
        start: false,
        receive: true,
        reason: '`--settings` is already given, so sideby cannot add its hooks',
      }
    return { start: true, receive: true }
  },
  briefFromSession: async (account, session) => (await import('./brief.ts')).claudeBrief(account, session),
  // ADR-0018: Claude Code's default is true. Managed and project settings can set it too; sideby does not read them.
  async resumesAtReset(account) {
    const where = await locate(account)
    if (!where.exists) return true
    const read = await readObject(where.file)
    return 'error' in read || read.obj.autoContinueAtUsageLimit !== false
  },
}
