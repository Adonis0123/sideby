// WHY: ADR-0109. The speed is pure arithmetic over Grok's status line input and its log's phase lines; these pin the
// timing rules (writing phases only, fail closed) and that the entry stays a leaf Grok can run several times a second.
import assert from 'node:assert/strict'
import { chmod, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { withFakeHome } from '../../testing/index.ts'
import { endNotLogged, type PhaseLine, runSpeedLine, step, streamingMs, turnSpeed } from './grok-line.ts'

const T0 = Date.parse('2026-12-03T15:06:35.827Z')
const SID = '0190aaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee'
const move = (at: string, from: string, to: string, elapsedMs: number): PhaseLine => ({
  at: Date.parse(at),
  kind: 'transition',
  from,
  to,
  elapsedMs,
})

/** ADR-0109: a turn as Grok Build 2.0.9 logged it: hooks, waiting for the first token, thinking, then the answer. */
const TURN: PhaseLine[] = [
  move('2026-12-03T15:06:36.168Z', 'waiting_model', 'waiting_hooks', 360),
  move('2026-12-03T15:06:39.995Z', 'waiting_hooks', 'waiting_model', 4162),
  move('2026-12-03T15:06:44.007Z', 'waiting_model', 'thinking', 4012),
  move('2026-12-03T15:06:48.257Z', 'thinking', 'responding', 4249),
  { at: Date.parse('2026-12-03T15:06:57.460Z'), kind: 'complete' },
]

describe('speed line timing (ADR-0109)', () => {
  it("counts only the turn's writing phases and its tokens from the turn's first input", () => {
    let s = step({}, { sessionId: SID, out: 100 }).next
    s = step(s, { sessionId: SID, turn: T0, out: 120 }).next
    assert.equal(step(s, { sessionId: SID, turn: T0, out: 120 }).ended, undefined)
    const r = step(s, { sessionId: SID, out: 959 })
    assert.deepEqual(r.ended, { turn: T0, tokens: 839 })
    assert.equal(streamingMs(TURN), 4249 + 9203)
    assert.equal(turnSpeed(839, streamingMs(TURN)), 62)
    // WHY: a phase still open ends at `turn.complete`; before that line is logged, at the end the caller estimates
    // from when the turn was last seen running. A tool call's own writing counts, the tool does not.
    const tools = [
      move('2026-12-03T15:06:36.000Z', 'waiting_model', 'thinking', 300),
      move('2026-12-03T15:06:40.000Z', 'thinking', 'writing_tool_call', 4000),
      move('2026-12-03T15:06:41.000Z', 'writing_tool_call', 'tool_running', 1000),
      move('2026-12-03T15:06:49.000Z', 'tool_running', 'waiting_model', 8000),
      move('2026-12-03T15:06:50.000Z', 'waiting_model', 'responding', 1000),
    ]
    assert.equal(streamingMs(tools), null)
    assert.equal(streamingMs(tools, undefined, Date.parse('2026-12-03T15:06:55.000Z')), 4000 + 1000 + 5000)
    assert.equal(endNotLogged(tools), true)
    const done: PhaseLine = { at: Date.parse('2026-12-03T15:06:55.000Z'), kind: 'complete' }
    assert.equal(streamingMs([...tools, done]), 4000 + 1000 + 5000)
    assert.equal(endNotLogged([...tools, done]), false)
  })

  it('keeps the last value when a turn cannot be timed honestly', () => {
    assert.equal(streamingMs(TURN.slice(1)), null, 'the first line must leave waiting_model')
    assert.equal(streamingMs(TURN, T0), 4249 + 9203)
    assert.equal(streamingMs(TURN, T0 - 10_000), null, 'a read that did not reach the start of the turn')
    assert.equal(
      streamingMs([...TURN.slice(0, 3), move('2026-12-03T15:06:50.000Z', 'thinking', 'dreaming', 1)]),
      null,
    )
    assert.equal(streamingMs([...TURN, { at: T0 + 30_000, kind: 'failure' }]), null)
    const sub = move('2026-12-03T15:06:50.000Z', 'thinking', 'waiting_subagent', 1000)
    assert.equal(
      streamingMs([...TURN.slice(0, 3), sub]),
      null,
      "a subagent's tokens are in the parent's count",
    )
    assert.equal(streamingMs([]), null)
    assert.equal(turnSpeed(49, 10_000), undefined)
    assert.equal(turnSpeed(800, 499), undefined)
    assert.equal(turnSpeed(-5, 10_000), undefined, 'a resumed session whose count went down')
    const kept = step({ turn: T0, base: 930, speed: 41 }, { sessionId: SID, out: 959 })
    assert.equal(turnSpeed(kept.ended!.tokens, 2000), undefined)
    assert.equal(kept.next.speed, 41)
  })
})

describe('sideby speed-line grok', () => {
  it('prints the placeholder, then the speed from this session’s lines in a log longer than one read', async () => {
    await withFakeHome(async (h) => {
      const line = (ts: string, sid: string, msg: string, ctx: object) =>
        `${JSON.stringify({ ts, src: 'grok-pager', lvl: 'debug', sid, msg, ctx })}\n`
      const filler = line('2026-12-03T15:06:40.000Z', 'other', 'tool.output', {
        text: 'x'.repeat(300),
      }).repeat(1200)
      await h.write(
        '.grok-work/logs/unified.jsonl',
        line('2026-12-03T15:06:30.000Z', SID, 'turn.complete', {}) +
          line('2026-12-03T15:06:36.168Z', SID, 'turn.phase_transition', {
            from: 'waiting_model',
            to: 'thinking',
            phase_elapsed_ms: 341,
          }) +
          filler +
          line('2026-12-03T15:06:45.000Z', '0190ffff-0000-7000-8000-000000000000', 'turn.phase_transition', {
            from: 'thinking',
            to: 'responding',
            phase_elapsed_ms: 99_999,
          }) +
          line('2026-12-03T15:06:48.168Z', SID, 'turn.phase_transition', {
            from: 'thinking',
            to: 'responding',
            phase_elapsed_ms: 12_000,
          }) +
          line('2026-12-03T15:06:52.168Z', SID, 'turn.complete', {}),
      )
      const env = { ...h.env, GROK_HOME: h.path('.grok-work'), LANG: 'en_US.UTF-8' }
      const run = async (input: object) => {
        let out = ''
        const sink = new Writable({
          write(c, _e, done) {
            out += String(c)
            done()
          },
        })
        assert.equal(await runSpeedLine(['grok'], env, Readable.from([JSON.stringify(input)]), sink), 0)
        return out
      }
      const start = {
        session_id: SID,
        turn: { started_at_ms: T0 },
        context_window: { session_output_tokens: 0 },
      }
      assert.equal(await run(start), '\x1b[2m– tokens/s\x1b[0m\n')
      const file = h.path('.local/state/sideby/speed/grok', `${SID}.json`)
      const written = (await stat(file)).mtimeMs
      assert.equal(await run(start), '\x1b[2m– tokens/s\x1b[0m\n')
      assert.equal((await stat(file)).mtimeMs, written, 'an unchanged input writes nothing')
      assert.equal(
        await run({ session_id: SID, context_window: { session_output_tokens: 1280 } }),
        '\x1b[2m80 tokens/s\x1b[0m\n',
      )
      assert.equal((await stat(file)).mode & 0o777, 0o600)
      assert.equal(await run({ session_id: '../escape', context_window: {} }), '\x1b[2m– tokens/s\x1b[0m\n')
    })
  })

  it("runs the account's own status line command: its output byte for byte, then the speed, within the limit", async () => {
    await withFakeHome(async (h) => {
      // WHY: ADR-0110. What Grok would have shown stays as it was, also when the command fails or is too slow.
      const theirs = Buffer.from('mine \x1b[32m✓\x1b[0m\nsecond line\n')
      await writeFile(h.path('out.txt'), theirs)
      const env = { ...h.env, GROK_HOME: h.path('.grok'), LANG: 'en_US.UTF-8', SCRIPTS: h.path('my dir') }
      const run = async (command: string, input = '{"session_id":"s1"}\n', limit = 2000, code = 0) => {
        const chunks: Buffer[] = []
        const sink = new Writable({
          write(c, _e, done) {
            chunks.push(Buffer.from(c))
            done()
          },
        })
        const b64 = Buffer.from(JSON.stringify({ line: 'command = "x"', command })).toString('base64')
        const argv = ['grok', '--orig-b64', b64]
        assert.equal(await runSpeedLine(argv, env, Readable.from([input]), sink, Date.now, limit), code)
        return Buffer.concat(chunks)
      }
      const speed = '\x1b[2m– tokens/s\x1b[0m\n'
      assert.deepEqual(await run(`cat '${h.path('out.txt')}'`), Buffer.concat([theirs, Buffer.from(speed)]))
      assert.equal(
        String(await run('cat', '{"session_id":"s1","x":1}\n')),
        `{"session_id":"s1","x":1}\n${speed}`,
      )
      assert.equal(
        String(await run("printf '1\\n2\\n3\\n4\\n5\\n'")),
        '1\n2\n3\n4\n5 \x1b[2m· – tokens/s\x1b[0m\n',
      )
      // WHY: of more than five lines Grok shows four and `… N more`; the speed stays on a line it shows.
      assert.equal(
        String(await run("printf '1\\n2\\n3\\n4\\n5\\n6\\n'")),
        '1\n2\n3\n4 \x1b[2m· – tokens/s\x1b[0m\n5\n6\n',
      )
      assert.equal(String(await run("printf 'mine\\n'; exit 3")), `mine\n${speed}`)
      assert.equal(String(await run('exit 4')), `[status line: exit 4]\n${speed}`)
      // WHY: Grok keeps the last row when a timer run fails, so such a failure must reach Grok as one.
      assert.equal(
        String(await run('exit 4', '{"session_id":"s1","trigger":"refresh_interval"}\n', 2000, 1)),
        '',
      )
      // WHY: a command that names an executable file runs it directly, as Grok does, even with a space in its path.
      await h.write('my dir/row.sh', "#!/bin/sh\nprintf 'row\\n'\n")
      await chmod(h.path('my dir/row.sh'), 0o755)
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a shell variable as written in Grok's config.toml
      for (const named of [h.path('my dir/row.sh'), '$SCRIPTS/row.sh', '${SCRIPTS}/row.sh'])
        assert.equal(String(await run(named)), `row\n${speed}`, named)
      // WHY: the run ends when the command exits; a job it left holding stdout must not keep the row waiting.
      const u = Date.now()
      assert.equal(String(await run("printf 'bg\\n'; /bin/sleep 5 & exit 0")), `bg\n${speed}`)
      assert.ok(Date.now() - u < 1500, 'a background job does not hold the row')
      const t = Date.now()
      assert.equal(
        String(await run("printf 'early\\n'; exec /bin/sleep 5", undefined, 300)),
        `early\n${speed}`,
      )
      assert.ok(Date.now() - t < 3000, 'a slow command is stopped at the limit')
    })
  })

  it('reaches only leaf modules: never the Runtime, a Family index or core/accounts.ts', async () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
    const seen = new Set<string>()
    const walk = async (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      const text = await readFile(file, 'utf8')
      for (const m of text.matchAll(/^import (?!type )[^'"]*['"](\.{1,2}\/[^'"]+)['"]/gm))
        await walk(resolve(dirname(file), m[1]!))
    }
    await walk(join(root, 'speed/grok-line.ts'))
    assert.ok(seen.has(join(root, 'core/fs-safe.ts')), 'the walk follows imports')
    const bad = [...seen]
      .map((f) => relative(root, f))
      .filter((f) => !['speed/grok-line.ts', 'core/fs-safe.ts', 'core/paths.ts'].includes(f))
    assert.deepEqual(bad, [])
  })
})
