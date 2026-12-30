// WHY: ADR-0096 / Orca 1.4.290+ shared ACP server multiplexing proxy. Presents one stdio ACP server to Orca
// while lazily spawning and routing sessions across per-account `agy acp` backend processes.
import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import type { Config } from '../core/config.ts'
import { isAccountDisabled } from '../core/disabled.ts'
import { normalizeOrcaSessionId } from '../core/orca-chat.ts'
import { agyLaunchDirProblem } from '../families/agy/index.ts'
import type { Account, Env } from '../types.ts'
import type { Io } from './commands.ts'

export interface AcpBackendProcess {
  stdin: Writable
  stdout: Readable
  stderr?: Readable | null
  kill: (signal?: NodeJS.Signals) => void
  onExit: (cb: (code: number | null, signal: NodeJS.Signals | null) => void) => void
}

export type AcpBackendSpawner = (bin: string, args: readonly string[], env: Env) => AcpBackendProcess

interface JsonRpcMsg {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: unknown
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

interface PendingClientReq {
  clientId: string | number | null
  resolve?: (msg: JsonRpcMsg) => void
  reject?: (err: Error) => void
  forwardToClient: boolean
  onResult?: (result: unknown) => void
}

interface PendingBackendReq {
  backend: BackendHandle
  origId: string | number | null
}

interface BackendHandle {
  account: Account
  proc: AcpBackendProcess
  nextId: number
  pending: Map<number, PendingClientReq>
  closed: boolean
  ready: Promise<void>
}

export interface AgyAcpProxyOpts {
  realAgy: string
  rawArgs: readonly string[]
  baseEnv: Env
  io: Pick<Io, 'err'>
  clientIn?: Readable
  clientOut?: Writable
  spawnBackend?: AcpBackendSpawner
  loadContext: () => Promise<{ config: Config; accounts: Account[] }>
  buildLaunch: (
    account: Account,
    config: Config,
  ) =>
    | { args: string[]; checkArgs?: string[]; env: Env; validated?: boolean }
    | Promise<{ args: string[]; checkArgs?: string[]; env: Env; validated?: boolean }>
  checkAccountReady: (account: Account, config: Config) => Promise<string | null>
  pickAccountForNew: (
    accounts: readonly Account[],
    config: Config,
    activeCounts: ReadonlyMap<string, number>,
    cwd?: string,
  ) => Promise<{ ok: true; account: Account } | { ok: false; error: string }>
}

const RPC_SERVER_ERROR = -32000

export function defaultSpawnBackend(bin: string, args: readonly string[], env: Env): AcpBackendProcess {
  const child = spawn(bin, [...args], {
    env: env as NodeJS.ProcessEnv,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  return {
    stdin: child.stdin,
    stdout: child.stdout,
    stderr: child.stderr,
    kill: (sig) => {
      try {
        child.kill(sig)
      } catch {}
    },
    onExit: (cb) => {
      let fired = false
      const done = (code: number | null, signal: NodeJS.Signals | null) => {
        if (fired) return
        fired = true
        cb(code, signal)
      }
      child.once('error', () => done(127, null))
      child.once('exit', (code, signal) => done(code, signal))
    },
  }
}

function writeJsonLine(stream: Writable, msg: JsonRpcMsg): void {
  if (stream.destroyed || stream.writableEnded) return
  try {
    stream.write(`${JSON.stringify(msg)}\n`)
  } catch {}
}

function attachLineReader(stream: Readable, onLine: (line: string) => void): void {
  let buf = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk: string) => {
    buf += chunk
    for (;;) {
      const nl = buf.indexOf('\n')
      if (nl === -1) break
      const line = buf.slice(0, nl).replace(/\r$/, '').trim()
      buf = buf.slice(nl + 1)
      if (line) onLine(line)
    }
  })
  stream.on('end', () => {
    const rest = buf.replace(/\r$/, '').trim()
    buf = ''
    if (rest) onLine(rest)
  })
}

function paramSessionId(params: unknown): string | undefined {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return undefined
  const sid = (params as Record<string, unknown>).sessionId
  return typeof sid === 'string' && sid.length > 0 ? sid : undefined
}

/** WHY: locates which agy account directory owns an existing ACP conversation ID on disk so session/load routes accurately. */
export async function findAgyConversationOwner(
  accounts: readonly Account[],
  sessionId: string,
  opts: { filesOnly?: boolean } = {},
): Promise<Account | undefined> {
  const safeId = normalizeOrcaSessionId(sessionId)
  if (!safeId || safeId.includes('..')) return undefined
  const checks = await Promise.all(
    accounts.map(async (account) => {
      const timeOf = async (rel: string, file: boolean): Promise<number> => {
        const st = await stat(join(account.dir, rel)).catch(() => null)
        return st && st.isFile() === file ? st.mtimeMs : -1
      }
      const held = Math.max(
        await timeOf(join('conversations', `${safeId}.db`), true),
        await timeOf(join('conversations', `${safeId}.pb`), true),
      )
      if (held >= 0) return { account, file: true, mtimeMs: held }
      const brain = opts.filesOnly ? -1 : await timeOf(join('brain', safeId), false)
      return brain >= 0 ? { account, file: false, mtimeMs: brain } : null
    }),
  )
  let winner: { account: Account; file: boolean; mtimeMs: number } | undefined
  for (const hit of checks) {
    if (!hit) continue
    if (!winner || (hit.file === winner.file ? hit.mtimeMs > winner.mtimeMs : hit.file)) winner = hit
  }
  return winner?.account
}

export async function runAgyAcpProxy(opts: AgyAcpProxyOpts): Promise<number> {
  const clientIn = opts.clientIn ?? process.stdin
  const clientOut = opts.clientOut ?? process.stdout
  const spawnBackend = opts.spawnBackend ?? defaultSpawnBackend

  const backends = new Map<string, BackendHandle>()
  const sessionToAccount = new Map<string, string>()
  const activeSessions = new Map<string, Set<string>>()
  const pendingBackendReqs = new Map<string, PendingBackendReq>()
  let nextProxyReqId = 0
  let primaryRef: string | null = null
  let initParams: unknown
  let hasInitParams = false
  const savedAuthParams: unknown[] = []
  let shuttingDown = false

  const activeCounts = (): Map<string, number> => {
    const out = new Map<string, number>()
    for (const [ref, set] of activeSessions) {
      if (set.size > 0) out.set(ref, set.size)
    }
    return out
  }

  const trackSession = (sessionId: string, accountRef: string): void => {
    sessionToAccount.set(sessionId, accountRef)
    let set = activeSessions.get(accountRef)
    if (!set) {
      set = new Set()
      activeSessions.set(accountRef, set)
    }
    set.add(sessionId)
  }

  const untrackSession = (sessionId: string): void => {
    const ref = sessionToAccount.get(sessionId)
    if (ref) activeSessions.get(ref)?.delete(sessionId)
  }

  const sendClientError = (id: string | number | null | undefined, message: string): void => {
    if (id === undefined || shuttingDown) return
    writeJsonLine(clientOut, {
      jsonrpc: '2.0',
      id,
      error: { code: RPC_SERVER_ERROR, message },
    })
  }

  const sendBackendInternal = (
    backend: BackendHandle,
    method: string,
    params: unknown,
  ): Promise<JsonRpcMsg> => {
    if (backend.closed) {
      return Promise.reject(new Error(`sideby: agy backend (${backend.account.ref}) is closed`))
    }
    const id = ++backend.nextId
    return new Promise((resolve, reject) => {
      backend.pending.set(id, { clientId: null, forwardToClient: false, resolve, reject })
      writeJsonLine(backend.proc.stdin, {
        jsonrpc: '2.0',
        id,
        method,
        ...(params !== undefined ? { params } : {}),
      })
    })
  }

  const forwardClientRequest = (
    backend: BackendHandle,
    msg: JsonRpcMsg,
    onResult?: (result: unknown) => void,
  ): void => {
    if (backend.closed) {
      sendClientError(msg.id, `sideby: agy backend (${backend.account.ref}) is closed`)
      return
    }
    const id = ++backend.nextId
    backend.pending.set(id, {
      clientId: msg.id ?? null,
      forwardToClient: true,
      ...(onResult ? { onResult } : {}),
    })
    writeJsonLine(backend.proc.stdin, {
      jsonrpc: '2.0',
      id,
      method: msg.method,
      ...(msg.params !== undefined ? { params: msg.params } : {}),
    })
  }

  const handleBackendLine = (backend: BackendHandle, line: string): void => {
    let msg: JsonRpcMsg
    try {
      msg = JSON.parse(line) as JsonRpcMsg
    } catch {
      return
    }
    if (!msg || typeof msg !== 'object') return

    const hasId = msg.id !== undefined
    const hasMethod = typeof msg.method === 'string'

    if (hasId && !hasMethod) {
      const numId = typeof msg.id === 'number' ? msg.id : Number(msg.id)
      const pending = backend.pending.get(numId)
      if (!pending) return
      backend.pending.delete(numId)
      if (pending.onResult && msg.error === undefined) {
        try {
          pending.onResult(msg.result)
        } catch {}
      }
      if (pending.forwardToClient) {
        writeJsonLine(clientOut, {
          jsonrpc: '2.0',
          id: pending.clientId,
          ...(msg.error !== undefined ? { error: msg.error } : { result: msg.result }),
        })
      } else {
        pending.resolve?.(msg)
      }
      return
    }

    if (hasId && hasMethod) {
      const proxyId = `sideby-b-${++nextProxyReqId}`
      pendingBackendReqs.set(proxyId, { backend, origId: msg.id ?? null })
      writeJsonLine(clientOut, {
        jsonrpc: '2.0',
        id: proxyId,
        method: msg.method,
        ...(msg.params !== undefined ? { params: msg.params } : {}),
      })
      return
    }

    if (!hasId && hasMethod) {
      writeJsonLine(clientOut, msg)
    }
  }

  const startingBackends = new Map<string, Promise<BackendHandle>>()

  const startBackend = (
    account: Account,
    config: Config,
    replayHandshake: boolean,
  ): Promise<BackendHandle> => {
    const existing = backends.get(account.ref)
    if (existing && !existing.closed) return Promise.resolve(existing)
    const inflight = startingBackends.get(account.ref)
    if (inflight) return inflight
    const task = (async (): Promise<BackendHandle> => {
      if (shuttingDown) throw new Error('sideby: agy proxy closed')
      if (isAccountDisabled(account, config.disabled)) {
        throw new Error(
          `sideby: ${account.ref} is disabled; run \`sideby enable ${account.ref}\` to start Orca Chat.`,
        )
      }
      const launch = await opts.buildLaunch(account, config)
      if (shuttingDown) throw new Error('sideby: agy proxy closed')
      const again = backends.get(account.ref)
      if (again && !again.closed) return again
      if (!launch.validated) {
        const dirProblem = agyLaunchDirProblem(account, launch.checkArgs ?? launch.args)
        if (dirProblem) {
          throw new Error(`sideby: ${dirProblem}`)
        }
      }
      const proc = spawnBackend(opts.realAgy, launch.args, launch.env)
      const handle: BackendHandle = {
        account,
        proc,
        nextId: 0,
        pending: new Map(),
        closed: false,
        ready: Promise.resolve(),
      }

      proc.stderr?.on('data', (chunk: Buffer | string) => {
        const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
        if (text) opts.io.err(text.replace(/\n$/, ''))
      })
      attachLineReader(proc.stdout, (line) => handleBackendLine(handle, line))
      proc.onExit(() => {
        handle.closed = true
        if (backends.get(account.ref) === handle) backends.delete(account.ref)
        const errMsg = `sideby: agy backend (${account.ref}) exited unexpectedly`
        for (const [, p] of handle.pending) {
          if (p.forwardToClient) sendClientError(p.clientId, errMsg)
          else p.reject?.(new Error(errMsg))
        }
        handle.pending.clear()
        for (const [proxyId, req] of pendingBackendReqs) {
          if (req.backend === handle) pendingBackendReqs.delete(proxyId)
        }
      })

      if (replayHandshake) {
        handle.ready = (async () => {
          if (hasInitParams) {
            const res = await sendBackendInternal(handle, 'initialize', initParams)
            if (res.error) throw new Error(res.error.message || 'initialize failed')
          }
          for (const authParams of savedAuthParams) {
            const res = await sendBackendInternal(handle, 'authenticate', authParams)
            if (res.error) throw new Error(res.error.message || 'authenticate failed')
          }
        })().catch((err) => {
          handle.closed = true
          if (backends.get(account.ref) === handle) backends.delete(account.ref)
          handle.proc.kill('SIGTERM')
          throw err
        })
      }

      backends.set(account.ref, handle)
      return handle
    })().finally(() => {
      startingBackends.delete(account.ref)
    })
    startingBackends.set(account.ref, task)
    return task
  }

  const ensurePrimary = async (replayHandshake: boolean): Promise<BackendHandle> => {
    const { config, accounts } = await opts.loadContext()
    const preferred =
      (primaryRef
        ? accounts.find((a) => a.ref === primaryRef && !isAccountDisabled(a, config.disabled))
        : undefined) ??
      accounts.find((a) => a.isMain && !isAccountDisabled(a, config.disabled)) ??
      accounts.find((a) => !isAccountDisabled(a, config.disabled))
    if (!preferred) {
      throw new Error(
        accounts.length === 0
          ? 'sideby: no agy account is configured; run `sideby list` to check.'
          : 'sideby: all agy accounts are disabled; run `sideby enable agy` to check.',
      )
    }
    primaryRef = preferred.ref
    const backend = await startBackend(preferred, config, replayHandshake)
    await backend.ready
    return backend
  }

  const resolveExistingSessionBackend = async (sessionId: string | undefined): Promise<BackendHandle> => {
    if (sessionId) {
      const mappedRef = sessionToAccount.get(sessionId)
      const running = mappedRef ? backends.get(mappedRef) : undefined
      if (running && !running.closed) {
        await running.ready
        return running
      }
    }
    const { config, accounts } = await opts.loadContext()
    let targetAccount: Account | undefined
    if (sessionId) {
      const mappedRef = sessionToAccount.get(sessionId)
      if (mappedRef) {
        targetAccount = accounts.find((a) => a.ref === mappedRef)
      }
      if (!targetAccount) {
        targetAccount = await findAgyConversationOwner(accounts, sessionId)
      }
    }
    if (targetAccount) {
      const err = await opts.checkAccountReady(targetAccount, config)
      if (err) throw new Error(err)
      if (sessionId) trackSession(sessionId, targetAccount.ref)
      const backend = await startBackend(targetAccount, config, true)
      await backend.ready
      return backend
    }
    const primary = await ensurePrimary(true)
    if (sessionId) trackSession(sessionId, primary.account.ref)
    return primary
  }

  const handleClientRequest = async (msg: JsonRpcMsg): Promise<void> => {
    const method = msg.method!
    try {
      if (method === 'initialize') {
        initParams = msg.params
        hasInitParams = true
        const primary = await ensurePrimary(false)
        forwardClientRequest(primary, msg)
        return
      }

      if (method === 'authenticate') {
        savedAuthParams.push(msg.params)
        const primary = await ensurePrimary(false)
        const others = [...backends.values()].filter((b) => b !== primary && !b.closed)
        await Promise.allSettled(others.map((b) => sendBackendInternal(b, 'authenticate', msg.params)))
        forwardClientRequest(primary, msg)
        return
      }

      if (method === 'session/new') {
        const { config, accounts } = await opts.loadContext()
        const cwd =
          msg.params &&
          typeof msg.params === 'object' &&
          typeof (msg.params as { cwd?: unknown }).cwd === 'string'
            ? (msg.params as { cwd: string }).cwd
            : undefined
        const picked = await opts.pickAccountForNew(accounts, config, activeCounts(), cwd)
        if (!picked.ok) {
          sendClientError(msg.id, picked.error)
          return
        }
        const backend = await startBackend(picked.account, config, true)
        await backend.ready
        forwardClientRequest(backend, msg, (result) => {
          const sid = paramSessionId(result)
          if (sid) trackSession(sid, picked.account.ref)
        })
        return
      }

      if (method === 'session/load' || method === 'session/resume') {
        const sid = paramSessionId(msg.params)
        const backend = await resolveExistingSessionBackend(sid)
        forwardClientRequest(backend, msg, (result) => {
          const outSid = paramSessionId(result) ?? sid
          if (outSid) trackSession(outSid, backend.account.ref)
        })
        return
      }

      if (method === 'session/fork') {
        const sid = paramSessionId(msg.params)
        const backend = await resolveExistingSessionBackend(sid)
        forwardClientRequest(backend, msg, (result) => {
          const forkedSid = paramSessionId(result)
          if (forkedSid) trackSession(forkedSid, backend.account.ref)
        })
        return
      }

      if (method === 'session/list') {
        const primary = await ensurePrimary(true)
        const active = [...backends.values()].filter((b) => !b.closed)
        if (active.length <= 1) {
          forwardClientRequest(primary, msg)
          return
        }
        const results = await Promise.all(
          active.map(async (b) => {
            await b.ready
            return sendBackendInternal(b, 'session/list', msg.params).catch(() => null)
          }),
        )
        const merged: unknown[] = []
        let template: Record<string, unknown> | null = null
        for (const res of results) {
          if (!res || res.error || !res.result || typeof res.result !== 'object') continue
          const obj = res.result as Record<string, unknown>
          if (!template) template = { ...obj }
          if (Array.isArray(obj.sessions)) merged.push(...obj.sessions)
        }
        writeJsonLine(clientOut, {
          jsonrpc: '2.0',
          id: msg.id ?? null,
          result: template ? { ...template, sessions: merged } : { sessions: merged },
        })
        return
      }

      if (method === 'session/close') {
        const sid = paramSessionId(msg.params)
        const backend = await resolveExistingSessionBackend(sid)
        forwardClientRequest(backend, msg, () => {
          if (sid) untrackSession(sid)
        })
        return
      }

      const sid = paramSessionId(msg.params)
      const backend = sid ? await resolveExistingSessionBackend(sid) : await ensurePrimary(true)
      forwardClientRequest(backend, msg)
    } catch (err) {
      sendClientError(msg.id, err instanceof Error ? err.message : String(err))
    }
  }

  const handleClientNotification = async (msg: JsonRpcMsg): Promise<void> => {
    const sid = paramSessionId(msg.params)
    if (sid) {
      const ref = sessionToAccount.get(sid)
      const target = ref ? backends.get(ref) : primaryRef ? backends.get(primaryRef) : undefined
      if (target && !target.closed) writeJsonLine(target.proc.stdin, msg)
      return
    }
    for (const backend of backends.values()) {
      if (!backend.closed) writeJsonLine(backend.proc.stdin, msg)
    }
  }

  const handleClientLine = (line: string): void => {
    let msg: JsonRpcMsg
    try {
      msg = JSON.parse(line) as JsonRpcMsg
    } catch {
      return
    }
    if (!msg || typeof msg !== 'object') return

    const hasId = msg.id !== undefined
    const hasMethod = typeof msg.method === 'string'

    if (hasId && !hasMethod) {
      const key = String(msg.id)
      const req = pendingBackendReqs.get(key)
      if (!req) return
      pendingBackendReqs.delete(key)
      if (!req.backend.closed) {
        writeJsonLine(req.backend.proc.stdin, {
          jsonrpc: '2.0',
          id: req.origId,
          ...(msg.error !== undefined ? { error: msg.error } : { result: msg.result }),
        })
      }
      return
    }

    if (hasId && hasMethod) {
      void handleClientRequest(msg)
      return
    }

    if (!hasId && hasMethod) {
      void handleClientNotification(msg)
    }
  }

  return new Promise((resolve) => {
    const shutdown = (code: number, sig: NodeJS.Signals = 'SIGTERM') => {
      if (shuttingDown) return
      shuttingDown = true
      process.off('SIGINT', onSigint)
      process.off('SIGTERM', onSigterm)
      for (const backend of backends.values()) {
        try {
          backend.proc.stdin.end()
        } catch {
          // ignore
        }
        backend.proc.kill(sig)
      }
      resolve(code)
    }
    const onSigint = () => shutdown(130, 'SIGINT')
    const onSigterm = () => shutdown(143, 'SIGTERM')
    process.on('SIGINT', onSigint)
    process.on('SIGTERM', onSigterm)

    attachLineReader(clientIn, handleClientLine)
    clientIn.once('end', () => shutdown(0))
    clientIn.once('close', () => shutdown(0))
  })
}
