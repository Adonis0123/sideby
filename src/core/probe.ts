import { spawn } from 'node:child_process'
import { HookBus } from '../plugins/bus.ts'
import type { Account, Env, FamilyDef } from '../types.ts'
import { UserError } from './errors.ts'
import { type PreparedLaunch, prepareLaunch } from './launch.ts'
import { readSecretFile } from './secret-file.ts'

export const PROBE_TIMEOUT_MS = 60_000

export const PROBE_OUTPUT_MAX_BYTES = 2048

export interface ProbeSpawnRequest {
  bin: string
  args: readonly string[]
  env: Env
  cwd: string
  timeoutMs: number
  stdin: 'ignore'
}

export interface ProbeSpawnResult {
  exitCode: number | null
  stdout: string
  stderr: string
  timedOut: boolean
}

export interface ProbeDeps {
  family: FamilyDef
  baseEnv: Env
  cwd: string
  spawn: (req: ProbeSpawnRequest) => Promise<ProbeSpawnResult>
  accountArgs?: readonly string[]
  label?: string
  bus?: HookBus
  launch?: PreparedLaunch
  timeoutMs?: number
}

export interface ProbeResult {
  ok: boolean
  exitCode: number | null
  output: string
  timedOut: boolean
}

export async function runProbe(account: Account, deps: ProbeDeps): Promise<ProbeResult> {
  const probe = deps.family.probe
  if (!probe)
    throw new UserError(
      `This tool cannot be tried. Start ${account.ref} with \`sideby run ${account.ref}\` and send one short message instead.`,
      { code: 'no-probe' },
    )
  const prepared =
    deps.launch ??
    (await prepareLaunch({
      account,
      family: deps.family,
      baseEnv: deps.baseEnv,
      accountArgs: deps.accountArgs ?? [],
      userArgs: probe.args,
      command: 'run',
      bus: deps.bus ?? new HookBus(),
      ...(deps.label ? { label: deps.label } : {}),
    }))
  const secrets = account.secretFile
    ? Object.values(await readSecretFile(account.secretFile, deps.baseEnv))
    : []
  const spawned = await deps.spawn({
    bin: prepared.bin,
    args: prepared.args,
    env: prepared.env,
    cwd: deps.cwd,
    timeoutMs: deps.timeoutMs ?? PROBE_TIMEOUT_MS,
    stdin: 'ignore',
  })
  // WHY: redact before the cut, or part of a secret that straddles it stays readable.
  const output = clip(redactSecrets(spawned.stdout + spawned.stderr, secrets), PROBE_OUTPUT_MAX_BYTES)
  return {
    ok: spawned.exitCode === 0 && !spawned.timedOut,
    exitCode: spawned.exitCode,
    output,
    timedOut: spawned.timedOut,
  }
}

const SPAWN_KEEP = 65536

export function spawnProbe(request: ProbeSpawnRequest): Promise<ProbeSpawnResult> {
  return new Promise((resolve) => {
    const child = spawn(request.bin, [...request.args], {
      cwd: request.cwd,
      env: request.env as NodeJS.ProcessEnv,
      stdio: [request.stdin, 'pipe', 'pipe'],
      detached: true,
    })
    let stdout = '',
      stderr = '',
      timedOut = false,
      done = false
    const finish = (result: ProbeSpawnResult) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(result)
    }
    const timer = setTimeout(() => {
      timedOut = true
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
      child.stdout.destroy()
      child.stderr.destroy()
      if (child.exitCode !== null || child.signalCode !== null)
        finish({ exitCode: null, stdout, stderr, timedOut })
    }, request.timeoutMs)
    child.stdout.on('data', (d) => {
      if (stdout.length < SPAWN_KEEP) stdout += d.toString()
    })
    child.stderr.on('data', (d) => {
      if (stderr.length < SPAWN_KEEP) stderr += d.toString()
    })
    child.on('error', () =>
      finish({
        exitCode: 1,
        stdout: '',
        stderr: 'Could not start the Host; check its installation and run `sideby try` again.',
        timedOut: false,
      }),
    )
    child.on('exit', () => {
      if (timedOut) finish({ exitCode: null, stdout, stderr, timedOut })
    })
    child.on('close', (exitCode) => finish({ exitCode, stdout, stderr, timedOut }))
  })
}

export function redactSecrets(text: string, values: readonly string[]): string {
  // WHY: longest first, or replacing a secret contained in a longer one leaves the rest of that one readable.
  const needles = [...new Set(values.filter((v) => v.length >= 4))].sort((a, b) => b.length - a.length)
  let out = text
  for (const needle of needles) out = out.split(needle).join('***')
  return out
}

function clip(text: string, max: number): string {
  const buf = Buffer.from(text, 'utf8')
  if (buf.length <= max) return text
  let n = max
  while (n > 0 && (buf[n]! & 0xc0) === 0x80) n--
  return buf.subarray(0, n).toString('utf8')
}
