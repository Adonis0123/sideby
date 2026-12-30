// WHY: ADR-0163: stands beside a side run with tools, since such a run goes on acting when sideby is gone: Claude Code
// finishes its turn after its input closed. Its own input is open for as long as sideby lives; when that ends without
// `done`, it ends the run. It asks nothing, waits for one event and runs for one question.
import { SideRunProcesses } from './sidechat-end.ts'

const GRACE_MS = 3_000
const [root = '', mark = ''] = process.argv.slice(2)
const run = new SideRunProcesses(Number(root), mark)
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => {})
// WHY: the run's process is remembered with its start before anything is asked, so a pid used again is not taken for it.
// Without a list of processes nothing could be ended for certain, and the run is then not asked anything.
if (!(await run.look())) process.exit(1)
process.stdin.on('data', (d) => {
  if (String(d).includes('done')) process.exit(0)
})
process.stdin.on('end', () => void run.end(GRACE_MS).finally(() => process.exit(0)))
process.stdout.write('ready\n')
