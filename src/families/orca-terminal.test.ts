// WHY: ADR-0103 tests for delivering to a Grok Build session through the Orca terminal it runs in, and the pastes
// that stay when the terminal is shared, unknown to Orca, or the sender is not a verified Orca terminal.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import type { LiveSessionDeps, ProcessInfo } from '../core/live-sessions-procs.ts'
import { type MessageDeps, sendMessage } from '../core/messages.ts'
import { ORCA_HANDLE_VAR } from '../panel/orca.ts'
import { createRuntime } from '../runtime.ts'

const START = Date.UTC(2026, 11, 3, 9, 0, 0)
const ID_G = '01a14d11-4444-4444-8444-444444444444'
const ID_G2 = '02b25e22-5555-4555-8555-555555555555'
const TARGET = 'term_11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SENDER = 'term_22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

async function grokIn(h: FakeHome, handles: Record<number, string>): Promise<LiveSessionDeps> {
  await h.mkdir('.grok/skills')
  await h.write(
    '.grok/active_sessions.json',
    JSON.stringify([{ session_id: ID_G, pid: 555, pid_start: START * 1000, cwd: '/work/g' }]),
  )
  const list: ProcessInfo[] = [{ pid: 555, ppid: 1, startMs: START, command: 'grok' }]
  return {
    processes: async () => list,
    envVar: async (pid, name) => (name === ORCA_HANDLE_VAR ? handles[pid] : undefined),
    openFiles: async () => [],
  }
}

describe('sideby send to a Grok Build session in an Orca terminal (ADR-0103)', () => {
  it('sends the Message to the terminal handle from the verified sender and keeps what Orca says it waits on', async () => {
    await withFakeHome(async (h) => {
      const procs = await grokIn(h, { 555: TARGET })
      const rt = await createRuntime({ env: { ...h.env, [ORCA_HANDLE_VAR]: SENDER } })
      let args: readonly string[] = []
      let body = ''
      let bodyFile = ''
      const deps: MessageDeps = {
        procs,
        selfPid: 999_999,
        orcaHandles: async () => new Set([TARGET, SENDER]),
        runOrcaSend: async (a) => {
          args = a
          bodyFile = a[a.indexOf('--body-file') + 1] ?? ''
          body = await readFile(bodyFile, 'utf8')
          const message = `Queued. ${TARGET} has not settled at its prompt; delivery waits until it does.`
          return {
            exitCode: 0,
            stdout: JSON.stringify({
              ok: true,
              result: { warnings: [{ code: 'recipient_delivery_held', recipient: TARGET, message }] },
            }),
          }
        },
      }
      const r = await sendMessage(rt, 'grok:main', { text: 'Build passed' }, deps)
      assert.equal(r.status, 'delivered')
      assert.match(r.note ?? '', /recipient_delivery_held\): Queued\. .* has not settled at its prompt/)
      const at = (flag: string) => args[args.indexOf(flag) + 1]
      assert.deepEqual([at('--to'), at('--from'), at('--type')], [TARGET, SENDER, 'handoff'])
      assert.match(body, new RegExp(`^# sideby message ${r.id}|sideby message ${r.id}`))
      assert.match(body, /Build passed/)
      assert.equal(existsSync(bodyFile), false)
    })
  })

  it('asks for a paste when Orca does not list the terminal, the Panel sends, or the sender is that terminal', async () => {
    await withFakeHome(async (h) => {
      let sends = 0
      const runOrcaSend: MessageDeps['runOrcaSend'] = async () => {
        sends++
        return { exitCode: 0, stdout: '{"ok":true}' }
      }
      const procs = await grokIn(h, { 555: TARGET })
      const rt = await createRuntime({ env: { ...h.env, [ORCA_HANDLE_VAR]: SENDER } })
      const base = { procs, selfPid: 999_999, runOrcaSend }

      const unlisted = await sendMessage(
        rt,
        'grok:main',
        { text: 'x' },
        {
          ...base,
          orcaHandles: async () => new Set([SENDER]),
        },
      )
      assert.equal(unlisted.status, 'paste-needed')
      assert.match(unlisted.note ?? '', /^Grok Build cannot receive messages directly yet; paste the line/)

      const panel = await sendMessage(
        rt,
        'grok:main',
        { text: 'x', fromUser: true },
        {
          ...base,
          orcaHandles: async () => new Set([TARGET, SENDER]),
        },
      )
      assert.equal(panel.status, 'paste-needed')
      assert.match(panel.note ?? '', /Panel cannot go through Orca yet/)

      const self = await createRuntime({ env: { ...h.env, [ORCA_HANDLE_VAR]: TARGET } })
      const same = await sendMessage(
        self,
        'grok:main',
        { text: 'x' },
        {
          ...base,
          orcaHandles: async () => new Set([TARGET]),
        },
      )
      assert.equal(same.status, 'paste-needed')
      assert.match(same.note ?? '', /runs in the terminal this message comes from/)
      assert.equal(sends, 0)
    })
  })

  it('asks for a paste when another listed session runs in the same Orca terminal', async () => {
    await withFakeHome(async (h) => {
      await grokIn(h, {})
      await h.write(
        '.grok/active_sessions.json',
        JSON.stringify([
          { session_id: ID_G, pid: 555, pid_start: START * 1000, cwd: '/work/g' },
          { session_id: ID_G2, pid: 556, pid_start: START * 1000, cwd: '/work/h' },
        ]),
      )
      const list: ProcessInfo[] = [
        { pid: 555, ppid: 1, startMs: START, command: 'grok' },
        { pid: 556, ppid: 1, startMs: START, command: 'grok' },
      ]
      let sends = 0
      const r = await sendMessage(
        await createRuntime({ env: { ...h.env, [ORCA_HANDLE_VAR]: SENDER } }),
        ID_G,
        { text: 'x' },
        {
          procs: {
            processes: async () => list,
            envVar: async (_pid, name) => (name === ORCA_HANDLE_VAR ? TARGET : undefined),
            openFiles: async () => [],
          },
          selfPid: 999_999,
          orcaHandles: async () => new Set([TARGET, SENDER]),
          runOrcaSend: async () => {
            sends++
            return { exitCode: 0, stdout: '{"ok":true}' }
          },
        },
      )
      assert.equal(r.status, 'paste-needed')
      assert.match(r.note ?? '', /another session runs in the same Orca terminal/)
      assert.equal(sends, 0)
    })
  })
})
