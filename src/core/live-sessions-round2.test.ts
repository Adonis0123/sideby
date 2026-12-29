// Review round 2 of Live Sessions (spec §3.32): arguments that look like environment variables, a quoted prompt that
// starts with a subcommand's name, programs that ignore SIGTERM, an overall deadline, parallel `lsof`, and read
// errors below the session folder.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { envFromPs } from './live-sessions-procs.ts'

describe('environment, not arguments (macOS ps)', () => {
  const argv = 'codex exec ORCA_TERMINAL_HANDLE=term_other CODEX_HOME=/fake PATH=/bin HOME=/demo'

  it('reads only what follows the exact argv in the ps eww output, and nothing when it does not start with the argv', () => {
    {
      const eww = `${argv} PATH=/usr/bin:/bin HOME=/Users/me TERM=xterm-256color\n`
      assert.equal(envFromPs(`${argv}\n`, eww, 'ORCA_TERMINAL_HANDLE'), undefined)
      assert.equal(envFromPs(`${argv}\n`, eww, 'CODEX_HOME'), undefined)
      assert.equal(envFromPs(`${argv}\n`, eww, 'HOME'), '/Users/me')
      const spaced = `${argv} PATH=/bin CODEX_HOME=/tmp/My Accounts/.codex-team ORCA_TERMINAL_HANDLE=term_real\n`
      assert.equal(envFromPs(argv, spaced, 'CODEX_HOME'), '/tmp/My Accounts/.codex-team')
      assert.equal(envFromPs(argv, spaced, 'ORCA_TERMINAL_HANDLE'), 'term_real')
    }
    // The process changed between the two calls, or one output was cut off.
    assert.throws(
      () => envFromPs('codex resume', 'codex exec PATH=/bin CODEX_HOME=/x', 'CODEX_HOME'),
      /cannot be read/,
    )
    // No environment shown at all (another user's process).
    assert.throws(() => envFromPs(argv, `${argv}\n`, 'CODEX_HOME'), /cannot be read/)
  })
})
