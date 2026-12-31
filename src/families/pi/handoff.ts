import type { FamilyHandoff } from '../../types.ts'
import { hasOption, promptAfterDashes } from '../shared/handoff-args.ts'

export const piHandoff: FamilyHandoff = {
  starts: [],
  promptArgs: promptAfterDashes,
  // WHY: pi 1.8's arg parser treats `--name=<val>` as an unknown flag when `<val>` starts with `-`, whereas `['--name', title]` takes any title (ADR-0121).
  titleArgs: (title) => ['--name', title],
  continueArgs: () => [],
  resumeArgs: (id) => ['--session', id],
  async eligibility(args) {
    if (hasOption(args, ['-p', '--print']))
      return { start: false, receive: false, reason: 'a headless run (`-p`) has nobody to hand over to' }
    return { start: false, receive: true }
  },
}
