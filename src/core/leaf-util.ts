// WHY: zero-dependency leaf helpers shared across hooks, core modules and families without pulling in runtime.ts.
import type { Env } from '../types.ts'

/** ADR-0134: text a model reads is English, so it ends by saying which language the user is answered in. */
export const ANSWER_IN_USERS_LANGUAGE = 'Answer the user in the language they write in.'

/** The same for a session that starts from a brief: one sideby put together names no language, but quotes the user. */
export const ANSWER_IN_BRIEF_LANGUAGE = 'Answer the user in the language the brief names or quotes them in.'

export function prefersChinese(env: Env): boolean {
  return /^zh/i.test(env.LC_ALL || env.LC_MESSAGES || env.LANG || '')
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function singleQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`
}

export function shellQuote(arg: string): string {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : singleQuote(arg)
}

export type StreamInput = AsyncIterable<Uint8Array | string> | string

export interface ReadStreamOptions {
  maxBytes?: number
  onOverflow?: 'empty' | 'truncate'
  timeoutMs?: number
  partialOnError?: boolean
}

export async function readStreamBuffer(
  input: StreamInput | undefined,
  opts: ReadStreamOptions = {},
): Promise<Buffer> {
  if (input === undefined) return Buffer.alloc(0)
  if (typeof input === 'string') {
    const buf = Buffer.from(input, 'utf8')
    if (opts.maxBytes !== undefined && buf.length > opts.maxBytes) {
      return opts.onOverflow === 'truncate' ? buf.subarray(0, opts.maxBytes) : Buffer.alloc(0)
    }
    return buf
  }
  const read = (async () => {
    const chunks: Buffer[] = []
    let size = 0
    try {
      for await (const chunk of input) {
        const b = typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk)
        if (opts.maxBytes !== undefined) {
          if (opts.onOverflow === 'truncate') {
            const room = opts.maxBytes - size
            if (room <= 0) break
            chunks.push(b.length > room ? b.subarray(0, room) : b)
            size += b.length
            if (size >= opts.maxBytes) break
            continue
          }
          size += b.length
          if (size > opts.maxBytes) return Buffer.alloc(0)
        }
        chunks.push(b)
      }
    } catch (err) {
      if (!opts.partialOnError) throw err
    }
    return Buffer.concat(chunks)
  })()
  if (opts.timeoutMs === undefined) return read
  read.catch(() => {})
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<Buffer>((resolve) => {
    timer = setTimeout(() => {
      ;(input as { destroy?: () => unknown }).destroy?.()
      resolve(Buffer.alloc(0))
    }, opts.timeoutMs)
  })
  try {
    return await Promise.race([read, late])
  } finally {
    clearTimeout(timer)
  }
}

export async function readStreamText(
  input: StreamInput | undefined,
  opts: ReadStreamOptions = {},
): Promise<string> {
  if (input === undefined) return ''
  if (typeof input === 'string') {
    if (opts.maxBytes !== undefined && Buffer.byteLength(input) > opts.maxBytes) {
      return opts.onOverflow === 'truncate'
        ? Buffer.from(input, 'utf8').subarray(0, opts.maxBytes).toString('utf8')
        : ''
    }
    return input
  }
  return (await readStreamBuffer(input, opts)).toString('utf8')
}
