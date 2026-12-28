// Messages between Sessions (spec §3.32 step 2, ADR-0040): text and screenshots one Session sends another. A Message
// is kept as a file in sideby's state directory before any delivery, so it is never lost; it is then delivered
// through the Host's own channel where it has one, or handed to the user to paste.
import { randomBytes } from 'node:crypto'
import { type FileHandle, lstat, readdir } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { isPlainAgyId } from '../agy/statusline.ts'
import { orcaIsolatedTranscriptRoot } from '../families/agy/layout.ts'
import { tailLinesWith } from '../families/claude/session-files.ts'
import { isCodexDaemon } from '../families/codex/live-sessions.ts'
import { DELIVERERS, type Delivery } from '../families/messaging.ts'
import type { Runtime } from '../runtime.ts'
import type { Account, Env } from '../types.ts'
import { UserError } from './errors.ts'
import { openRegularFile, ownedFolder, UnsafeFolderError, writeFileAtomic } from './fs-safe.ts'
import { ANSWER_IN_USERS_LANGUAGE } from './leaf-util.ts'
import { type LiveSession, listLiveSessions } from './live-sessions.ts'
import {
  type LiveSessionDeps,
  mapLimit,
  type ProcessInfo,
  processView,
  systemDeps,
} from './live-sessions-procs.ts'
import {
  normalizeOrcaSessionId,
  ORCA_AGENT_SESSION_VAR,
  ORCA_SESSION_PREFIX,
  type OrcaAgentListRunner,
  type OrcaSendRunner,
} from './orca-chat.ts'
import { selectSession } from './session-select.ts'

/**
 * stored: kept as a file only; delivered: the Host's channel accepted it; read: the target Session shows it;
 * paste-needed: the user must paste `pasteText` into the target; unknown: the channel was given it but never said
 * whether it took it, so it may still show up (ADR-0065): check the target before sending again.
 */
export type MessageStatus = 'stored' | 'delivered' | 'read' | 'paste-needed' | 'unknown'

export interface MessageReceipt {
  /** Short id, also written into the delivered text so it can be found in the target's record. */
  id: string
  /** The target Session's Session Label. */
  to: string
  toSessionId: string
  /** The Account ref that holds the target Session. */
  toAccount: string
  /** Sender's Session Label when sideby could tell which Session sent it. */
  from?: string
  status: MessageStatus
  /** Where the Message file is. */
  file: string
  /** Copied screenshots next to the Message file. */
  attachments: string[]
  /** One line the user pastes into the target when status is paste-needed (else the same line, for reference). */
  pasteText: string
  /** Plain-language note: why paste is needed, or that the target must approve it (bypass mode). */
  note?: string
  /** Delivered, but the target shows it only once the user approves it in its terminal (ADR-0045). */
  needsApproval?: boolean
  sentAt: string
  /** The session id the sender named, when an Auto Handoff chain led from it to this target (ADR-0057). */
  handedOverFrom?: string
}

export interface SendOptions {
  text: string
  /** Paths of images to attach (copied into the Message's folder). */
  images?: readonly string[]
  /** Sender Session id when known (the CLI detects it from its parent Host process). */
  fromSessionId?: string
  /** The user sends it (the Panel): no sender Session is looked for, so it carries no Reply line. */
  fromUser?: boolean
}

/** What sending touches on the machine; tests replace each part. */
export interface MessageDeps {
  /** The programs Live Sessions are read with (`ps`, `lsof`). */
  procs?: LiveSessionDeps
  /** Folders a Claude message socket's `cc-socks` may sit in; `socketRoots(rt.env)` when left out. */
  tempRoots?: readonly string[]
  /** The user a socket must belong to; the current user when left out. */
  uid?: number
  /** The process whose parents are searched for the sending Session; this process when left out. */
  selfPid?: number
  /** How a line reaches a socket; `verify` runs after connecting and before writing. */
  write?: (
    path: string,
    line: string,
    timeoutMs: number,
    verify: () => Promise<string | null>,
  ) => Promise<void>
  timeoutMs?: number
  /** Grace period before SIGKILL after timeout in tests (ADR-0088). */
  killGraceMs?: number
  /** How `codex <args>` runs for Codex delivery; resolves to its exit code. */
  runCodex?: (args: readonly string[], env: NodeJS.ProcessEnv, timeoutMs: number) => Promise<number>
  /** How `orca orchestration send` runs for agy Orca Chat delivery in tests (ADR-0088). */
  runOrcaSend?: OrcaSendRunner
  /** How `orca agent list --json` runs for agy delivery verification in tests (ADR-0088). */
  orcaAgents?: OrcaAgentListRunner
  /** Live Orca terminal handles for sender verification in tests (ADR-0088). */
  orcaHandles?: () => Promise<Set<string>>
  /** The wait between delivery tries; a real timer when left out. */
  sleep?: (ms: number) => Promise<void>
}

/** How many times a delivery whose channel failed in a way that may pass is tried, the first time included. */
export const DELIVERY_TRIES = 3
/** The wait before the second try; each next one waits twice as long, at most `DELIVERY_RETRY_MAX_MS`. */
export const DELIVERY_RETRY_FIRST_MS = 2_000
export const DELIVERY_RETRY_MAX_MS = 60_000

/** The wait before try `n` (2-based: the first try does not wait). */
export const deliveryRetryDelay = (n: number): number =>
  Math.min(DELIVERY_RETRY_MAX_MS, DELIVERY_RETRY_FIRST_MS * 2 ** Math.max(0, n - 2))

/** The largest screenshot sideby copies. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024

/** What the receipt file next to a Message holds: the receipt and where to look for the read receipt. */
interface Stored extends MessageReceipt {
  transcript?: string
}

const IMAGE_TYPES: [string, (b: Buffer) => boolean][] = [
  ['png', (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['jpg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['gif', (b) => b.subarray(0, 4).toString('latin1') === 'GIF8'],
  [
    'webp',
    (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  ],
]

/** The image type of a file's first bytes (`png`, `jpg`, `gif`, `webp`), or null. */
export function imageType(head: Buffer): string | null {
  return IMAGE_TYPES.find(([, is]) => is(head))?.[0] ?? null
}

const badImage = (message: string) => new UserError(message, { code: 'bad-image' })
const notImage = (p: string) =>
  badImage(
    `${p} is not a PNG, JPEG, GIF or WebP image. Attach a screenshot in one of those formats, or mention the file path in your message`,
  )
const tooLarge = (p: string) => badImage(`${p} is over 20 MB. Crop it or pick a smaller screenshot`)

interface OpenImage {
  path: string
  fh: FileHandle
}

/**
 * Opens each image (a regular file, not a link) and checks its type and size before anything is written. The handles
 * stay open, so what is copied later is the file that was checked; the caller closes them.
 */
async function openImages(paths: readonly string[]): Promise<OpenImage[]> {
  const out: OpenImage[] = []
  try {
    for (const p of paths) {
      const opened = await openRegularFile(resolve(p), { maxBytes: MAX_IMAGE_BYTES })
      if (!opened.ok) {
        if (opened.reason === 'symlink')
          throw badImage(`${p} is a symlink. Pass the path to the screenshot file itself`)
        if (opened.reason === 'not-file')
          throw badImage(`${p} is not a regular file. Pass the path to a screenshot`)
        if (opened.reason === 'too-large') throw tooLarge(p)
        throw badImage(
          `sideby cannot read ${p}; check the path and that the file is readable, then send again`,
        )
      }
      const { handle: fh } = opened
      out.push({ path: p, fh })
      const head = Buffer.alloc(16)
      await fh.read(head, 0, 16, 0)
      if (!imageType(head)) throw notImage(p)
    }
  } catch (err) {
    await Promise.all(out.map((i) => i.fh.close().catch(() => {})))
    throw err
  }
  return out
}

/**
 * Reads an opened image from its start, never more than the limit allows, and tells its type again from the bytes
 * read: a file that grew or changed since it was checked is refused.
 */
async function readImage(img: OpenImage): Promise<{ bytes: Buffer; type: string }> {
  const chunks: Buffer[] = []
  let size = 0
  let pos = 0
  for (;;) {
    const buf = Buffer.alloc(1024 * 1024)
    const { bytesRead } = await img.fh.read(buf, 0, buf.length, pos)
    if (!bytesRead) break
    pos += bytesRead
    size += bytesRead
    if (size > MAX_IMAGE_BYTES) throw tooLarge(img.path)
    chunks.push(buf.subarray(0, bytesRead))
  }
  const bytes = Buffer.concat(chunks)
  const type = imageType(bytes.subarray(0, 16))
  if (!type) throw notImage(img.path)
  return { bytes, type }
}

const messagesDir = (stateDir: string) => join(stateDir, 'messages')

/** A folder name for a session id: the id itself when it is plain, else its hex; never `.`, `..` or a separator. */
export const safeName = (id: string): string =>
  /^[A-Za-z0-9_-][\w.-]*$/.test(id) && id.length <= 128 ? id : Buffer.from(id).toString('hex').slice(0, 128)

const isSafeName = (name: string) => /^[A-Za-z0-9_-][\w.-]*$/.test(name) && name.length <= 128

function unsafeFolder(path: string): UserError {
  return new UserError(
    `sideby cannot save messages in ${path}: it must be a real folder you own that nobody else can write to. Move or delete ${path}, then send again`,
    { code: 'messages-unsafe' },
  )
}

/**
 * Checks `<state>/messages/<sub…>` one folder at a time: each must be a real folder (not a link) of the current
 * user that group and others cannot write. A missing one is made (mode 700) when `create` is set, else the answer is
 * null. Only a folder sideby made here gets its mode set. Every Message path goes through this first.
 */
export async function messageFolder(
  stateDir: string,
  sub: readonly string[],
  create: boolean,
): Promise<string | null> {
  for (const part of sub) if (!isSafeName(part)) throw unsafeFolder(join(messagesDir(stateDir), part))
  try {
    return await ownedFolder(stateDir, ['messages', ...sub], { create })
  } catch (err) {
    if (err instanceof UnsafeFolderError) throw unsafeFolder(err.path)
    throw err
  }
}

/** The Live Session whose Host process is a parent of `pid` (the Session `sideby send` runs inside), if any. */
export function senderSession(
  pid: number,
  procs: readonly ProcessInfo[],
  sessions: readonly LiveSession[],
): LiveSession | undefined {
  const byPid = new Map(procs.map((p) => [p.pid, p]))
  const seen = new Set<number>()
  let cur = byPid.get(pid)?.ppid
  while (cur !== undefined && cur > 1 && !seen.has(cur)) {
    seen.add(cur)
    const s = sessions.find((x) => x.pid === cur)
    if (s) return s
    cur = byPid.get(cur)?.ppid
  }
  return undefined
}

function isAncestorPid(
  above: number | undefined,
  pid: number | undefined,
  procs: readonly ProcessInfo[],
): boolean {
  if (above === undefined || pid === undefined) return false
  const byPid = new Map(procs.map((p) => [p.pid, p]))
  const seen = new Set<number>()
  let cur = byPid.get(pid)?.ppid
  while (cur !== undefined && cur > 1 && !seen.has(cur)) {
    if (cur === above) return true
    seen.add(cur)
    cur = byPid.get(cur)?.ppid
  }
  return false
}

/** Whether a shared Codex daemon is an ancestor of `pid` nearer than any listed session's Host (ADR-0127). */
export function underCodexDaemonPid(
  pid: number,
  procs: readonly ProcessInfo[],
  sessions: readonly LiveSession[],
): boolean {
  const byPid = new Map(procs.map((p) => [p.pid, p]))
  const seen = new Set<number>()
  let cur = byPid.get(pid)?.ppid
  while (cur !== undefined && cur > 1 && !seen.has(cur)) {
    seen.add(cur)
    if (isCodexDaemon(byPid.get(cur)?.command ?? '')) return true
    if (sessions.some((s) => s.pid === cur)) return false
    cur = byPid.get(cur)?.ppid
  }
  return false
}

/**
 * WHY: ADR-0088 sender resolution combines parent-PID walk with caller `ANTIGRAVITY_CONVERSATION_ID` and
 * `ORCA_AGENT_SESSION_ID` fallback against verified non-guessed Live Sessions, failing closed on contradiction.
 */
export function resolveSenderSession(
  pid: number,
  procs: readonly ProcessInfo[],
  sessions: readonly LiveSession[],
  env: Env,
): { from?: LiveSession; conflict: boolean } {
  if (underCodexDaemonPid(pid, procs, sessions)) {
    // WHY: ADR-0127, ADR-0128. Under a shared Codex daemon the parent walk and the Orca variables are the first TUI's;
    // only the `CODEX_THREAD_ID` Codex gives each command it runs names the thread that ran it.
    const codexThread = env.CODEX_THREAD_ID?.trim()
    const byThread = codexThread
      ? sessions.filter((s) => s.family === 'codex' && !s.guessed && s.sessionId === codexThread)
      : []
    return byThread.length === 1 ? { from: byThread[0]!, conflict: false } : { conflict: false }
  }
  const pidMatch = senderSession(pid, procs, sessions)
  const rawConv = env.ANTIGRAVITY_CONVERSATION_ID?.trim()
  const envConvId = isPlainAgyId(rawConv) ? rawConv : undefined
  const envOrcaId = normalizeOrcaSessionId(env[ORCA_AGENT_SESSION_VAR])
  const convMatches = envConvId ? sessions.filter((s) => !s.guessed && s.sessionId === envConvId) : []
  const orcaMatches = envOrcaId ? sessions.filter((s) => !s.guessed && s.orcaSessionId === envOrcaId) : []

  if (pidMatch) {
    if (envConvId && pidMatch.sessionId !== envConvId) return { conflict: true }
    if (envOrcaId && pidMatch.orcaSessionId && pidMatch.orcaSessionId !== envOrcaId) return { conflict: true }
    if (envOrcaId && orcaMatches.length === 1 && orcaMatches[0]!.sessionId !== pidMatch.sessionId) {
      // WHY: ADR-0130. A session started inside an Orca Chat inherits the chat's id; the nearer process is the sender.
      const inside = !pidMatch.orcaSessionId && isAncestorPid(orcaMatches[0]!.pid, pidMatch.pid, procs)
      return inside ? { from: pidMatch, conflict: false } : { conflict: true }
    }
    return { from: pidMatch, conflict: false }
  }

  if (envConvId && envOrcaId) {
    if (convMatches.length === 1 && orcaMatches.length === 1) {
      return convMatches[0]!.sessionId === orcaMatches[0]!.sessionId
        ? { from: convMatches[0]!, conflict: false }
        : { conflict: true }
    }
    if (convMatches.length === 1) {
      const m = convMatches[0]!
      if (m.orcaSessionId && m.orcaSessionId !== envOrcaId) return { conflict: true }
      if (m.startedFrom !== 'orca') return { conflict: true }
      return { from: m, conflict: false }
    }
    if (orcaMatches.length === 1 && orcaMatches[0]!.sessionId !== envConvId) return { conflict: true }
    return { conflict: false }
  }

  if (envConvId && convMatches.length === 1) return { from: convMatches[0]!, conflict: false }
  if (envOrcaId && orcaMatches.length === 1) {
    const m = orcaMatches[0]!
    // WHY: ADR-0130. Claude Code names itself to what it runs; another name is a session inside the chat, already gone.
    const own = env.CLAUDE_CODE_SESSION_ID?.trim()
    if (m.family === 'claude' && own && own !== m.sessionId) return { conflict: false }
    return { from: m, conflict: false }
  }
  return { conflict: false }
}

/** WHY: an AI's own commands carry one of these, so a sender sideby cannot name is not taken for the user. */
const AI_VARS = [
  'SIDEBY_ACCOUNT',
  'CLAUDECODE',
  'CLAUDE_CODE_SESSION_ID',
  'CODEX_THREAD_ID',
  'ANTIGRAVITY_CONVERSATION_ID',
  ORCA_AGENT_SESSION_VAR,
] as const

const runByAi = (env: Env): boolean => AI_VARS.some((name) => Boolean(env[name]?.trim()))

/** The line the user pastes into the target (and keeps for reference when it was delivered); English (ADR-0134). */
export function pasteLine(id: string, file: string, screenshots: number): string {
  return `Read the message sideby kept for you at ${file} (sideby message ${id})${screenshots ? ' and the screenshots it lists' : ''}. ${ANSWER_IN_USERS_LANGUAGE}`
}

/** The line that tells the receiving AI how to answer a sender sideby identified: `sideby send <its full id>`. */
export const replyLine = (senderSessionId: string): string => `Reply: sideby send ${senderSessionId} "<text>"`

/**
 * The text a Claude session receives: who sent it, the text, one line per screenshot so it can read them, then the
 * Reply line when the sender is a Session sideby identified.
 */
export function deliveredText(
  id: string,
  from: string | undefined,
  text: string,
  attachments: readonly string[],
  reply?: string,
  unknownSender = false,
) {
  const head = `sideby message ${id} from ${from ?? `${unknownSender ? 'an unknown session' : 'the user'} via sideby`}`
  return [
    head,
    ...(text ? [text] : []),
    ...attachments.map((a) => `Screenshot: ${a}`),
    ...(reply ? [reply] : []),
  ].join('\n')
}

function messageFile(
  r: MessageReceipt,
  text: string,
  reply: string | undefined,
  unknownSender: boolean,
): string {
  const lines = [
    `# sideby message ${r.id}`,
    '',
    `From: ${r.from ?? (unknownSender ? 'an unknown session' : 'the user')}`,
    `To: ${r.to}`,
    `Sent: ${r.sentAt}`,
    '',
    text,
  ]
  if (r.attachments.length) lines.push('', 'Screenshots:', ...r.attachments.map((a) => `- ${a}`))
  if (reply) lines.push('', reply)
  return `${lines.join('\n')}\n`
}

const NO_CHANNEL: Record<string, string> = {
  grok: 'Grok Build cannot receive messages directly yet',
  pi: 'pi cannot receive messages directly yet',
}

/** Sends `opts` to the Live Session `target` names (an Account ref/alias with one Live Session, or a session id or its first 8 chars). */
export async function sendMessage(
  rt: Runtime,
  target: string,
  opts: SendOptions,
  deps: MessageDeps = {},
): Promise<MessageReceipt> {
  const text = opts.text.trim()
  const paths = opts.images ?? []
  if (!text && !paths.length)
    throw new UserError('the message is empty; write a message or attach a screenshot', {
      code: 'empty',
    })
  const images = await openImages(paths)
  try {
    return await sendOpened(
      rt,
      target,
      { text, images, fromSessionId: opts.fromSessionId, fromUser: opts.fromUser === true },
      deps,
    )
  } finally {
    await Promise.all(images.map((i) => i.fh.close().catch(() => {})))
  }
}

async function sendOpened(
  rt: Runtime,
  target: string,
  opts: {
    text: string
    images: OpenImage[]
    fromSessionId: string | undefined
    fromUser: boolean
  },
  deps: MessageDeps,
): Promise<MessageReceipt> {
  const { text } = opts
  const procDeps = deps.procs ?? systemDeps(rt.env)
  const listDeps =
    deps.orcaAgents && !procDeps.orcaAgents ? { ...procDeps, orcaAgents: deps.orcaAgents } : procDeps
  const {
    session: to,
    listed,
    handedOverFrom,
    processes: allProcs,
    targetProcStart,
  } = await selectSession(rt, target, {
    next: { verb: 'send to', command: (id) => `sideby send ${id} "<text>"` },
    deps: listDeps,
  })
  let from: LiveSession | undefined
  let senderConflict = false
  if (opts.fromUser) from = undefined
  else if (opts.fromSessionId) from = listed.sessions.find((s) => s.sessionId === opts.fromSessionId)
  else {
    const resolved = resolveSenderSession(deps.selfPid ?? process.pid, allProcs, listed.sessions, rt.env)
    from = resolved.from
    senderConflict = resolved.conflict
  }
  const unknownSender =
    !from && !opts.fromUser && (senderConflict || Boolean(opts.fromSessionId) || runByAi(rt.env))
  if (from?.sessionId === to.sessionId)
    throw new UserError(`you are already in ${to.label}; pick another session to send to`, {
      code: 'same-session',
    })
  // Read every screenshot before anything is written, so a refused one leaves nothing behind.
  const copies = []
  for (const img of opts.images) copies.push(await readImage(img))

  // Keep the Message first, so nothing is lost whatever happens next.
  const id = randomBytes(4).toString('hex')
  const sentAt = rt.readContext().now.toISOString()
  const dir = (await messageFolder(rt.readContext().stateDir, [safeName(to.sessionId)], true)) as string
  const stem = `${sentAt.slice(0, 19).replace(/:/g, '-')}Z-${id}`
  const file = join(dir, `${stem}.md`)
  const attachments: string[] = []
  for (const [i, c] of copies.entries()) {
    const dest = join(dir, `${stem}-${i + 1}.${c.type}`)
    await writeFileAtomic(dest, c.bytes, 0o600)
    attachments.push(dest)
  }
  const receipt: Stored = {
    id,
    to: to.label,
    toSessionId: to.sessionId,
    toAccount: to.account,
    ...(from ? { from: from.label } : {}),
    status: 'stored',
    file,
    attachments,
    pasteText: pasteLine(id, file, attachments.length),
    sentAt,
    ...(to.transcript ? { transcript: to.transcript } : {}),
  }
  // Only a sender sideby knows exactly gets a way to answer: a guessed one may be the wrong session.
  const reply = from && !from.guessed ? replyLine(from.sessionId) : undefined
  await writeFileAtomic(file, messageFile(receipt, text, reply, unknownSender), 0o600)

  // From here on the Message is safe: whatever goes wrong, the user gets the line to paste.
  try {
    await saveReceipt(receipt)
  } catch (err) {
    // Without a receipt sideby could not follow it later, so it does not deliver it; the Message file is kept.
    receipt.status = 'paste-needed'
    receipt.note = `sideby saved the message file, but could not save its status (${(err as NodeJS.ErrnoException).code ?? (err as Error).message}). Paste the line into the session's tab`
    return { ...publicReceipt(receipt), ...(handedOverFrom ? { handedOverFrom } : {}) }
  }
  let result: Delivery
  try {
    const acct = (await rt.accounts()).find((a) => a.ref === to.account)
    result = await deliverWithRetry(
      () =>
        deliver(rt, to, acct, receipt, text, reply, listDeps, deps, {
          from,
          fromUser: opts.fromUser,
          senderConflict,
          unknownSender,
          targetProcStart,
          listed: listed.sessions,
        }),
      to,
      listDeps,
      deps,
    )
  } catch (err) {
    result = {
      status: 'paste-needed',
      note: `sideby could not deliver it (${(err as NodeJS.ErrnoException).code ?? (err as Error).message}); paste the line into its tab`,
    }
  }
  const { retry: _retry, ...outcome } = result
  Object.assign(receipt, outcome)
  try {
    await saveReceipt(receipt)
  } catch (err) {
    // The Message file is kept; only its status could not be recorded. Still hand the user what to do.
    const why = (err as NodeJS.ErrnoException).code ?? (err as Error).message
    if (receipt.status === 'delivered') receipt.note = `sideby could not save the message status (${why})`
    else
      receipt.note = `${receipt.note ?? 'paste the line into its tab'} (sideby also could not save the message status: ${why})`
  }
  return { ...publicReceipt(receipt), ...(handedOverFrom ? { handedOverFrom } : {}) }
}

/**
 * Delivers, and tries again while the channel failed in a way that may pass and took nothing (`retry`, never after a
 * write that may have reached the session, ADR-0065): up to `DELIVERY_TRIES` times, 2 s, then 4 s apart, and not once
 * the target's process is gone. Every try runs every check again (settings, session record, socket owner and folder).
 * The last failure is the result, its note saying how many tries were made.
 */
async function deliverWithRetry(
  once: () => Promise<Delivery>,
  to: LiveSession,
  procDeps: LiveSessionDeps,
  deps: MessageDeps,
): Promise<Delivery> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  let result = await once()
  let tries = 1
  while (result.retry && result.status === 'paste-needed' && tries < DELIVERY_TRIES) {
    if (to.pid === undefined) break
    const gone = await processView(procDeps)
      .get(to.pid)
      .then(
        (p) => !p,
        () => false,
      )
    if (gone) break
    tries++
    await sleep(deliveryRetryDelay(tries))
    result = await once()
  }
  if (result.retry && result.status === 'paste-needed' && tries > 1 && result.note)
    result = { ...result, note: result.note.replace(/\); paste /, `; tried ${tries} times); paste `) }
  return result
}

async function deliver(
  rt: Runtime,
  to: LiveSession,
  acct: Account | undefined,
  r: Stored,
  text: string,
  reply: string | undefined,
  procDeps: LiveSessionDeps,
  deps: MessageDeps,
  meta: {
    from?: LiveSession
    fromUser: boolean
    senderConflict: boolean
    unknownSender: boolean
    targetProcStart?: number
    listed?: readonly LiveSession[]
  },
): Promise<Delivery> {
  if (meta.senderConflict)
    return {
      status: 'paste-needed',
      note: 'sideby could not verify which session sent this message; paste the line into its tab',
    }
  if (to.guessed)
    return {
      status: 'paste-needed',
      note: `sideby could not tell which ${to.accountLabel} session is running (picked the newest one). Paste the line into the right tab`,
    }
  if (!acct)
    return {
      status: 'paste-needed',
      note: `account ${to.account} was not found. Paste the line into its terminal tab`,
    }
  const family = DELIVERERS[to.family]
  if (!family || to.pid === undefined)
    return {
      status: 'paste-needed',
      note: `${NO_CHANNEL[to.family] ?? `${rt.families.get(to.family)?.title ?? to.family} cannot receive messages directly`}; paste the line into its terminal tab`,
    }
  const pid = to.pid
  return family({
    rt,
    to,
    pid,
    acct,
    messageId: r.id,
    ...(meta.from ? { from: meta.from } : {}),
    fromUser: meta.fromUser,
    senderConflict: meta.senderConflict,
    ...(meta.targetProcStart !== undefined ? { targetProcStart: meta.targetProcStart } : {}),
    ...(meta.listed ? { listed: meta.listed } : {}),
    text: deliveredText(r.id, r.from, text, r.attachments, reply, meta.unknownSender),
    pasteText: r.pasteText,
    // A fresh look at the processes: the screenshots were copied since the listing, and the session may have ended.
    procs: processView(procDeps),
    ended: () =>
      processView(procDeps)
        .get(pid)
        .then(
          (p) => !p,
          () => false,
        ),
    deps,
  })
}

function publicReceipt(s: Stored): MessageReceipt {
  const { transcript: _t, ...r } = s
  return r
}

const receiptPath = (file: string) => file.replace(/\.md$/, '.json')

// WHY: memoize parsed receipts and transcript tail checks by inode/size/mtime so repeated live-session and Panel polls stay sub-10ms across hundreds of message folders.
const MESSAGE_DIR_MEMO_MAX = 4096
const MESSAGE_FILE_MEMO_MAX = 4096
const MESSAGE_DIR_STABLE_MS = 60_000
const MESSAGE_READ_CONCURRENCY = 32
const RECEIPT_SEEN_MEMO_MAX = 1024
const RECEIPT_NEGATIVE_TTL_MS = 30_000
const RECEIPT_MAX_BYTES = 256 * 1024
const messageDirMemo = new Map<string, { sig: string; receipts: readonly { r: Stored; path: string }[] }>()
const messageFileMemo = new Map<string, { sig: string; value: Stored | null }>()
const receiptSeenMemo = new Map<string, { sig: string; seen: boolean; at: number }>()

function setBounded<K, V>(map: Map<K, V>, key: K, value: V, max: number): void {
  if (map.size >= max && !map.has(key)) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  map.set(key, value)
}

async function saveReceipt(r: Stored, path = receiptPath(r.file)): Promise<void> {
  await writeFileAtomic(path, `${JSON.stringify(r, null, 2)}\n`, 0o600)
  messageDirMemo.delete(dirname(path))
  messageFileMemo.delete(path)
}

/** The statuses whose Message may still show in the target's record, so it is looked for there. */
const READ_CHECKED: ReadonlySet<MessageStatus> = new Set(['delivered', 'paste-needed', 'unknown'])

/** How long after sending a held Message counts as dropped: Claude Code's five minutes plus one of margin. */
export const APPROVAL_EXPIRED_MS = 6 * 60_000

const STATUSES: readonly string[] = ['stored', 'delivered', 'read', 'paste-needed', 'unknown']
const optStr = (v: unknown) => v === undefined || typeof v === 'string'

/**
 * The receipt at `path` in the Message folder `dir`, when every field has its type and its Message and screenshots
 * are files of that folder named after the receipt; anything else is skipped as not sideby's.
 */
function validReceipt(raw: unknown, dir: string, path: string): Stored | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const strs = ['id', 'to', 'toSessionId', 'toAccount', 'file', 'pasteText', 'sentAt']
  if (!strs.every((k) => typeof r[k] === 'string')) return null
  if (!optStr(r.from) || !optStr(r.note) || !optStr(r.transcript)) return null
  if (r.needsApproval !== undefined && typeof r.needsApproval !== 'boolean') return null
  if (typeof r.status !== 'string' || !STATUSES.includes(r.status)) return null
  if (!Array.isArray(r.attachments) || !r.attachments.every((a) => typeof a === 'string')) return null
  if (!/^[0-9a-f]{8}$/.test(r.id as string) || Number.isNaN(Date.parse(r.sentAt as string))) return null
  const stem = basename(path, '.json')
  if (r.file !== join(dir, `${stem}.md`)) return null
  if (!(r.attachments as string[]).every((a) => dirname(a) === dir && basename(a).startsWith(`${stem}-`)))
    return null
  if (typeof r.transcript === 'string' && !r.transcript.endsWith('.jsonl')) return null
  return r as unknown as Stored
}

/**
 * Messages sideby kept, newest first, with their current status (re-checks `delivered`, `paste-needed` and `unknown`
 * for `read`; an `unknown` one never turns into anything else by itself, ADR-0065). A `read` found
 * is saved into the receipt unless `persist` is false (a read-only Panel only computes it).
 */
export async function listMessages(
  rt: Runtime,
  opts: { to?: string; limit?: number; persist?: boolean; deps?: LiveSessionDeps } = {},
): Promise<MessageReceipt[]> {
  const stateDir = rt.readContext().stateDir
  const root = await messageFolder(stateDir, [], false)
  if (!root) return []
  const names = await readdir(root)
  const scanNow = Date.now()
  const safeNames = names.filter(isSafeName)
  const perDir = await mapLimit(safeNames, MESSAGE_READ_CONCURRENCY, async (d) => {
    let dir: string | null
    try {
      // WHY: preserve full ownedFolder verification per folder in parallel so a swapped messages root can never redirect reads.
      dir = await messageFolder(stateDir, [d], false)
    } catch {
      return [] as readonly { r: Stored; path: string }[]
    }
    if (!dir) return [] as readonly { r: Stored; path: string }[]
    const dirSt = await lstat(dir).catch(() => null)
    if (!dirSt?.isDirectory()) {
      messageDirMemo.delete(dir)
      return [] as readonly { r: Stored; path: string }[]
    }
    const dirSig = `${dirSt.dev}:${dirSt.ino}:${dirSt.mtimeMs}:${dirSt.ctimeMs}`
    const dirHit = messageDirMemo.get(dir)
    if (dirHit?.sig === dirSig && scanNow - dirSt.mtimeMs > MESSAGE_DIR_STABLE_MS) return dirHit.receipts
    let files: string[]
    try {
      files = await readdir(dir)
    } catch {
      return [] as readonly { r: Stored; path: string }[]
    }
    const found: { r: Stored; path: string }[] = []
    let partial = false
    for (const f of files) {
      if (!f.endsWith('.json')) continue
      const path = join(dir, f)
      try {
        const st = await lstat(path)
        if (!st.isFile()) {
          messageFileMemo.delete(path)
          continue
        }
        const fSig = `${st.dev}:${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`
        const fHit = messageFileMemo.get(path)
        if (fHit?.sig === fSig) {
          if (fHit.value) found.push({ r: fHit.value, path })
          continue
        }
        const opened = await openRegularFile(path, { maxBytes: RECEIPT_MAX_BYTES, checkOwner: true })
        if (!opened.ok) {
          messageFileMemo.delete(path)
          if (opened.reason === 'error') partial = true
          continue
        }
        let text: string
        try {
          text = await opened.handle.readFile({ encoding: 'utf8' })
        } finally {
          await opened.handle.close().catch(() => {})
        }
        const r = validReceipt(JSON.parse(text), dir, path)
        setBounded(messageFileMemo, path, { sig: fSig, value: r }, MESSAGE_FILE_MEMO_MAX)
        if (r) found.push({ r, path })
      } catch {
        // WHY: skip directory memoization when any receipt failed to read so transient errors recover on the next scan.
        partial = true
      }
    }
    if (!partial) setBounded(messageDirMemo, dir, { sig: dirSig, receipts: found }, MESSAGE_DIR_MEMO_MAX)
    return found
  })
  const all = perDir.flat()
  let list = all
  if (opts.to) {
    const t = opts.to
    if (t.startsWith(ORCA_SESSION_PREFIX)) {
      // WHY: ADR-0088 resolves a live session for `messages --to` ONLY on an explicit `orca_session_id:<id>` alias.
      const orcaId = t.slice(ORCA_SESSION_PREFIX.length)
      const listed = orcaId ? await listLiveSessions(rt, {}, opts.deps) : { sessions: [] }
      const matched = orcaId ? listed.sessions.find((s) => s.orcaSessionId === orcaId) : undefined
      list = matched ? all.filter(({ r }) => r.toSessionId === matched.sessionId) : []
    } else {
      let ref: string | undefined
      try {
        ref = (await rt.resolve(t)).ref
      } catch {
        // a session id
      }
      list = all.filter(
        ({ r }) =>
          r.toSessionId === t || (t.length >= 8 && r.toSessionId.startsWith(t)) || r.toAccount === ref,
      )
    }
  }
  list.sort((a, b) => b.r.sentAt.localeCompare(a.r.sentAt))
  // WHY: clone the top slice before status checks so cached receipt objects are never mutated when persist is false.
  const top = list.slice(0, opts.limit ?? 20).map(({ r, path }) => ({
    r: { ...r, attachments: [...r.attachments] } as Stored,
    path,
  }))
  const now = rt.readContext().now.getTime()
  await mapLimit(top, 16, async ({ r, path }) => {
    if (!READ_CHECKED.has(r.status) || !r.transcript) return
    // WHY: re-verify Orca isolated transcript roots at read time so swapped parent symlinks cannot redirect receipt reads (ADR-0088).
    const isoCheck = orcaIsolatedTranscriptRoot(r.transcript, rt.env)
    if (isoCheck.isolated && !isoCheck.safeRoot) return
    let seen = false
    let readFailed = false
    if (isoCheck.isolated) {
      try {
        seen =
          (
            await tailLinesWith(r.transcript, `sideby message ${r.id}`, {
              safeRoot: isoCheck.safeRoot!,
              onOpenFail: (reason) => {
                if (reason === 'error') readFailed = true
              },
            })
          ).length > 0
      } catch {
        readFailed = true
      }
    } else {
      const st = await lstat(r.transcript).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') readFailed = true
        return null
      })
      if (st && !st.isSymbolicLink() && st.isFile()) {
        const key = `${r.transcript}\0${r.id}`
        const sig = `${st.dev}:${st.ino}:${st.size}:${st.mtimeMs}`
        const hit = receiptSeenMemo.get(key)
        const nowMs = Date.now()
        if (hit?.sig === sig && (hit.seen || nowMs - hit.at < RECEIPT_NEGATIVE_TTL_MS)) {
          seen = hit.seen
        } else {
          // WHY: cache only successful transcript reads so transient open/read I/O errors never stick as unread or expire approval.
          try {
            seen =
              (
                await tailLinesWith(r.transcript, `sideby message ${r.id}`, {
                  onOpenFail: (reason) => {
                    if (reason === 'error') readFailed = true
                  },
                })
              ).length > 0
            if (!readFailed) setBounded(receiptSeenMemo, key, { sig, seen, at: nowMs }, RECEIPT_SEEN_MEMO_MAX)
          } catch {
            readFailed = true
            seen = false
          }
        }
      }
    }
    let changed = false
    if (seen) {
      r.status = 'read'
      delete r.needsApproval
      changed = true
    } else if (
      !readFailed &&
      r.status === 'delivered' &&
      r.needsApproval &&
      now - Date.parse(r.sentAt) > APPROVAL_EXPIRED_MS
    ) {
      // Claude Code drops a held Message after about five minutes (ADR-0045): the user pastes it instead.
      r.status = 'paste-needed'
      delete r.needsApproval
      r.note = `${r.to} did not show it: nobody approved it within 5 minutes, so the session dropped it. Paste the line into its tab`
      changed = true
    }
    if (changed && opts.persist !== false) {
      const checkedDir = await messageFolder(stateDir, [basename(dirname(path))], false).catch(() => null)
      if (checkedDir === dirname(path)) await saveReceipt(r, path).catch(() => {})
    }
  })
  return top.map(({ r }) => publicReceipt(r))
}
