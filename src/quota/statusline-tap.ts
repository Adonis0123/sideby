import { spawn } from 'node:child_process'
import { constants } from 'node:os'
import { readStreamBuffer } from '../core/leaf-util.ts'
import {
  accountNameFromEnv,
  type ClaudeQuotaCache,
  cacheStateDir,
  mergeQuotaCache,
  parseRateLimits,
  readQuotaCache,
  writeQuotaCache,
} from '../families/claude/quota-cache.ts'
import type { Env } from '../types.ts'

export const TAP_COMMAND = 'sideby statusline-tap'
export const ORIG_FLAG = '--orig-b64'

export function defaultLine(cache: ClaudeQuotaCache | null): string {
  return (cache?.windows ?? []).map((w) => `${w.label} ${Math.round(w.usedPercent)}%`).join(' · ')
}

function originalCommand(argv: readonly string[]): string | null {
  let b64: string | undefined
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a === ORIG_FLAG) b64 = argv[i + 1]
    else if (a.startsWith(`${ORIG_FLAG}=`)) b64 = a.slice(ORIG_FLAG.length + 1)
  }
  if (!b64) return null
  const cmd = Buffer.from(b64, 'base64').toString('utf8')
  return cmd.trim() ? cmd : null
}

function readAll(stream: AsyncIterable<Uint8Array | string>): Promise<Buffer> {
  return readStreamBuffer(stream, { partialOnError: true })
}

function runOriginal(
  cmd: string,
  input: Buffer,
  env: Env,
  stdout: NodeJS.WritableStream,
  stderr: NodeJS.WritableStream,
): Promise<number> {
  return new Promise((done) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn('/bin/sh', ['-c', cmd], {
        env: env as NodeJS.ProcessEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
    } catch (err) {
      stderr.write(`sideby statusline-tap: ${(err as Error).message}\n`)
      done(127)
      return
    }
    child.stdout!.pipe(stdout, { end: false })
    child.stderr!.pipe(stderr, { end: false })
    // WHY: the original command may exit without reading stdin (EPIPE); that is not an error.
    child.stdin!.on('error', () => {})
    child.stdin!.end(input)
    child.on('error', (err) => {
      stderr.write(`sideby statusline-tap: ${err.message}\n`)
      done(127)
    })
    child.on('close', (code, signal) => {
      if (code !== null) done(code)
      else done(128 + ((signal && constants.signals[signal]) || 0))
    })
  })
}

export async function runStatuslineTap(
  argv: string[],
  env: Env,
  stdin: AsyncIterable<Uint8Array | string>,
  stdout: NodeJS.WritableStream,
  stderr: NodeJS.WritableStream = process.stderr,
): Promise<number> {
  const cmd = originalCommand(argv)
  let input: Buffer = Buffer.alloc(0)
  try {
    input = await readAll(stdin)
  } catch {}
  let cache: ClaudeQuotaCache | null = null
  const record = (async () => {
    try {
      cache = parseRateLimits(input.toString('utf8'), new Date())
      const name = accountNameFromEnv(env)
      if (!cache || !name) return
      // WHY: sessions of one Account share this cache; an idle one must not put back older numbers.
      const stateDir = cacheStateDir(env)
      const prev = await readQuotaCache(stateDir, name).catch(() => null)
      const merged = mergeQuotaCache(prev?.status === 'ok' ? prev : null, cache)
      if (!merged) {
        if (prev?.status === 'ok') cache = { ...cache, observedAt: prev.observedAt, windows: prev.windows }
        return
      }
      cache = merged
      await writeQuotaCache(stateDir, name, merged)
    } catch {}
  })()
  if (cmd === null) {
    await record
    stdout.write(`${defaultLine(cache)}\n`)
    return 0
  }
  const [code] = await Promise.all([runOriginal(cmd, input, env, stdout, stderr), record])
  return code
}
