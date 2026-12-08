// The process helpers of Live Sessions (spec §3.32): reading one variable from `ps eww`, the directory check, and
// which processes `ps` is asked for.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import {
  headerFields,
  isInside,
  parseLsofByPid,
  parseLstart,
  parsePs,
  parsePsByPid,
  runsHost,
  systemDeps,
} from './live-sessions-procs.ts'

describe('process helpers', () => {
  it('tells a directory from its neighbour, and reads ps and lsof lines', () => {
    const procStart = 'Tue Oct 20 02:14:43 2026'
    const start = Date.UTC(2026, 9, 20, 2, 14, 43)
    assert.equal(parseLstart(procStart), start, 'ps lines and Claude Code procStart are read in UTC')
    assert.ok(Number.isNaN(parseLstart('yesterday')))
    assert.deepEqual(parsePs(`  111     1 ${procStart}     claude --resume x\nbad line\n`), [
      { pid: 111, ppid: 1, startMs: start, command: 'claude --resume x' },
    ])
    assert.equal(isInside('/h/.codex/sessions', '/h/.codex/sessions/2026/r.jsonl'), true)
    assert.equal(isInside('/h/.codex/sessions/', '/h/.codex/sessions-backup/r.jsonl'), false)
    assert.equal(isInside('/h/.codex/sessions', '/h/.codex/sessions'), false)
    assert.equal(isInside('/h/.codex/sessions', '/h/.codex/sessions/../auth.json'), false)
    assert.deepEqual(
      parsePsByPid('  12 agy acp\n 345 codex --foo\n'),
      new Map([
        [12, 'agy acp'],
        [345, 'codex --foo'],
      ]),
    )
    assert.deepEqual(
      parseLsofByPid('p12\nfcwd\nn/tmp/a\nn->0x1\np34\nn/tmp/b\nn/tmp/c\n'),
      new Map([
        [12, ['/tmp/a']],
        [34, ['/tmp/b', '/tmp/c']],
      ]),
    )
    assert.equal(runsHost('/opt/bin/codex --flag value', 'codex'), true)
    assert.equal(runsHost('node /usr/local/bin/pi.mjs --session x', 'pi'), true)
    assert.equal(runsHost('  codex', 'codex'), false)
    assert.deepEqual(
      headerFields('{"payload":{"id":"s1","cwd":"/w/a","timestamp":"2026-10-20T00:00:00Z"}}\n', [
        'id',
        'cwd',
        'timestamp',
      ]),
      { id: 's1', cwd: '/w/a', timestamp: '2026-10-20T00:00:00Z' },
    )
    assert.deepEqual(headerFields('{"id":"s2","cwd":"/w/b","tail":"cut', ['id', 'cwd']), {
      id: 's2',
      cwd: '/w/b',
    })
  })

  it("asks ps for this user's processes only", async () => {
    await withFakeHome(async (h) => {
      const log = join(h.bin, 'ps.args')
      await writeFile(
        join(h.bin, 'ps'),
        `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');
const pIdx = args.indexOf('-p');
if (pIdx !== -1) {
  const pids = args[pIdx + 1].split(',');
  const eww = args[0] === 'eww';
  const withPid = args.includes('pid=,command=');
  const lines = [];
  for (const pid of pids) {
    if (pid === '99') continue;
    const cmd = 'agy acp';
    const body = eww ? cmd + ' PATH=/bin FOO=val' + pid + ' BAR=b' + pid : cmd;
    lines.push(withPid ? pid + ' ' + body : body);
  }
  if (!lines.length) process.exit(1);
  process.stdout.write(lines.join('\\n') + '\\n');
}
`,
        { mode: 0o755 },
      )
      const lsofLog = join(h.bin, 'lsof.args')
      await writeFile(
        join(h.bin, 'lsof'),
        `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(lsofLog)}, JSON.stringify(args) + '\\n');
const pIdx = args.indexOf('-p');
const pids = pIdx !== -1 ? args[pIdx + 1].split(',') : [];
const out = pids.map((p) => 'p' + p + '\\nn/tmp/file-' + p).join('\\n') + '\\n';
process.stdout.write(out);
`,
        { mode: 0o755 },
      )
      const deps = systemDeps({ PATH: h.bin })
      await deps.processes()
      const firstArgs = JSON.parse((await readFile(log, 'utf8')).trim().split('\n')[0]!) as string[]
      assert.deepEqual(firstArgs.slice(0, 2), ['-U', String(process.getuid!())])
      assert.ok(!firstArgs.includes('-A'))

      if (process.platform !== 'linux') {
        // WHY: concurrent multi-var lookups for the same PID coalesce into one `ps` pair; on macOS small PID sets
        // use single-PID `-p <pid>` (O(1) KERN_PROC_PID) rather than multi-PID `-p p1,p2` (O(N) KERN_PROC_ALL).
        const [f1, b1, f2, b2] = await Promise.all([
          deps.envVar(10, 'FOO'),
          deps.envVar(10, 'BAR'),
          deps.envVar(20, 'FOO'),
          deps.envVar(20, 'BAR'),
        ])
        assert.deepEqual([f1, b1, f2, b2], ['val10', 'b10', 'val20', 'b20'])
        const psCalls = (await readFile(log, 'utf8')).trim().split('\n')
        assert.equal(psCalls.length, process.platform === 'darwin' ? 5 : 3)

        // WHY: a missing PID inside a batch falls back and still rejects rather than returning undefined.
        const [okVal, missingErr] = await Promise.all([
          deps.envVar(10, 'FOO'),
          deps.envVar(99, 'FOO').then(
            () => 'resolved',
            () => 'rejected',
          ),
        ])
        assert.equal(okVal, 'val10')
        assert.equal(missingErr, 'rejected')
      }

      // WHY: concurrent openFiles calls coalesce into a single batched `lsof -n -P -Fpn -p ...` spawn.
      const [files10, files20] = await Promise.all([deps.openFiles(10), deps.openFiles(20)])
      assert.deepEqual(files10, ['/tmp/file-10'])
      assert.deepEqual(files20, ['/tmp/file-20'])
      const lsofCalls = (await readFile(lsofLog, 'utf8')).trim().split('\n')
      assert.equal(lsofCalls.length, 1)
    })
  })
})
