// WHY: ADR-0150, spec §3.64. `sideby sidechat`: a question about a session, answered beside it.
import { tildify } from '../core/paths.ts'
import type { SideChat, SideTurn } from '../core/sidechat.ts'
import { createRuntime, type Runtime } from '../runtime.ts'
import { type ParsedArgs, UsageError } from './args.ts'
import { EXIT_PREVIEW, type Io, json } from './commands.ts'
import { c } from './format.ts'

const USAGE = `usage: sideby sidechat ask <session> "<question>"|- | list | show <chat> | stop <chat> [--turn <id>] | remove <chat> [--yes] | accounts | models <account>`

const flag = (a: ParsedArgs, name: string): string | undefined => {
  const v = a.flags.get(name)
  return typeof v === 'string' ? v : undefined
}

const sec = (ms: number | undefined) => (ms === undefined ? '' : `${(ms / 1000).toFixed(1)} s`)

function turnLine(t: SideTurn): string {
  const by = [t.accountLabel, t.model, t.effort].filter(Boolean).join(' · ')
  if (t.status === 'answering') return c.yellow(`still answering (${by})`)
  if (t.status === 'done') return c.dim(`${by} · ${sec(t.totalMs)}`)
  if (t.status === 'stopped') return c.yellow(`stopped (${by})`)
  return `${c.red('✗')} ${t.error?.message ?? 'no answer'}`
}

async function ask(a: ParsedArgs, words: string[], io: Io, rt: Runtime): Promise<number> {
  const { askSide, stopSide } = await import('../core/sidechat.ts')
  const chat = flag(a, 'chat')
  const [session, ...rest] = chat ? [undefined, ...words] : words
  let question = [...rest, ...a.rest].join(' ')
  if (question === '-') {
    const { readStreamText } = await import('../core/leaf-util.ts')
    question = await readStreamText(process.stdin, { maxBytes: 64 * 1024 })
  }
  if ((!chat && !session) || !question.trim()) throw new UsageError(USAGE)
  const asJson = a.flags.has('json')
  const line = (o: object) => io.out(JSON.stringify({ schemaVersion: 1, ...o }))
  const [account, model, effort] = [flag(a, 'account'), flag(a, 'model'), flag(a, 'effort')]
  const holder = flag(a, 'session-account')
  const sessionAccount = holder ? (await rt.resolve(holder)).ref : undefined
  const live = !asJson && process.stdout.isTTY === true
  let shown = 0
  const asked = await askSide(
    rt,
    {
      question,
      ...(chat ? { chat } : { session: session!, typed: true }),
      ...(sessionAccount ? { sessionAccount } : {}),
      ...(account ? { account } : {}),
      ...(model ? { model } : {}),
      ...(effort ? { effort } : {}),
    },
    (ev) => {
      if (asJson) line(ev)
      else if (ev.type === 'start') {
        const to = ev.receiver
        if (to)
          io.err(
            c.yellow(
              to.company
                ? `${to.company}, the company behind ${to.account} (${to.familyTitle}), receives part of this session.`
                : `${to.account} uses its own key: the service it connects to receives part of this session.`,
            ),
          )
        io.err(
          c.dim(
            `${ev.turn.accountLabel} answers from ${ev.chat.session.accountLabel}'s session "${ev.chat.session.title}"; that session is not interrupted. Ctrl-C stops the answer.`,
          ),
        )
      } else if (ev.type === 'delta' && live) {
        process.stdout.write(ev.at < shown ? `\n\n${ev.text}` : ev.text)
        shown = ev.at + ev.text.length
      }
    },
  )
  const stop = () => void stopSide(rt, asked.chat.id, asked.turn.id).catch(() => {})
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  try {
    const t = await asked.done
    if (asJson) return t.status === 'done' ? 0 : 1
    if (live) process.stdout.write('\n')
    else if (t.answer) io.out(t.answer)
    if (t.status !== 'done') {
      io.err(turnLine(t))
      return 1
    }
    io.err(c.dim(`${turnLine(t)}   ask more: sideby sidechat ask --chat ${asked.chat.id} "<question>"`))
    return 0
  } finally {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
  }
}

function showChat(chat: SideChat, io: Io): void {
  io.out(`${c.bold(chat.title)}  ${c.dim(`about ${chat.session.accountLabel} · ${chat.session.title}`)}`)
  for (const t of chat.turns) {
    io.out('')
    io.out(`${c.bold('?')} ${t.question}`)
    if (t.answer) io.out(t.answer)
    io.out(turnLine(t))
  }
}

export async function cmdSidechat(a: ParsedArgs, io: Io, runtime?: Runtime): Promise<number> {
  const [sub, ...words] = a.positionals
  const asJson = a.flags.has('json')
  const rt = runtime ?? (await createRuntime())
  if (sub === 'ask') return ask(a, words, io, rt)
  const core = await import('../core/sidechat.ts')
  const [id] = words
  switch (sub) {
    case undefined:
    case 'list': {
      const session = flag(a, 'session')
      const holder = flag(a, 'session-account')
      const target = session
        ? await core.sideTarget(rt, session, holder ? (await rt.resolve(holder)).ref : undefined, {
            typed: true,
          })
        : undefined
      const chats = await core.listSide(rt, target)
      if (asJson) json(io, { chats })
      else if (!chats.length)
        io.out(
          'No side chats yet. Ask about a session without interrupting it: sideby sidechat ask <session> "what is it doing?" (`sideby sessions` lists them)',
        )
      else
        for (const x of chats)
          io.out(
            `${x.id}  ${x.title}  ${c.dim(`${x.session.accountLabel} · ${x.session.title} · ${x.turns.length} question(s)`)}`,
          )
      return 0
    }
    case 'show': {
      if (!id) throw new UsageError(USAGE)
      const chat = await core.getSide(rt, id)
      if (asJson) json(io, { chat })
      else showChat(chat, io)
      return 0
    }
    case 'stop': {
      if (!id) throw new UsageError(USAGE)
      const r = await core.stopSide(rt, id, flag(a, 'turn'))
      if (asJson) json(io, { ...r })
      else if (r.stopped) io.out('Stopping; what was written so far is kept.')
      else {
        const last = r.chat.turns.at(-1)
        io.out(
          last?.status === 'answering'
            ? `Nothing was stopped: this side chat now answers another question, "${last.question}" (--turn ${last.id}).`
            : 'Nothing is being answered there.',
        )
      }
      return 0
    }
    case 'remove': {
      if (!id) throw new UsageError(USAGE)
      const apply = a.flags.has('yes')
      const chat = apply ? await core.removeSide(rt, id) : await core.getSide(rt, id)
      if (asJson) json(io, { chat: chat.id, title: chat.title, questions: chat.turns.length, applied: apply })
      else
        io.out(
          apply
            ? `Deleted the side chat "${chat.title}".`
            : `This deletes the side chat "${chat.title}" (${chat.turns.length} question(s)) and cannot be undone. Add --yes to do it.`,
        )
      return apply ? 0 : EXIT_PREVIEW
    }
    case 'accounts': {
      const [family, holder] = [flag(a, 'family'), flag(a, 'session-account')]
      const r = await core.sideAccounts(rt, {
        ...(family ? { family } : {}),
        // WHY: ADR-0150: a session's Account may be gone; its full name is then all there is.
        ...(holder ? { for: holder.includes(':') ? holder : (await rt.resolve(holder)).ref } : {}),
      })
      if (asJson) json(io, { ...r })
      else {
        for (const x of r.accounts)
          io.out(
            `${x.ref === r.next ? c.green('→') : ' '} ${x.label.padEnd(12)} ${x.canAnswer ? [x.familyTitle, x.model, x.effort, x.usedPercent === undefined ? '' : `${x.usedPercent}% used`].filter(Boolean).join(' · ') : c.dim(`cannot answer: ${x.why}`)}`,
          )
        if (r.reason) io.err(r.reason.message)
      }
      return 0
    }
    case 'models': {
      if (!id) throw new UsageError(USAGE)
      const r = await core.sideModels(rt, id)
      if (asJson) json(io, { ...r })
      else {
        for (const m of r.models)
          io.out(`${m.id === r.model ? c.green('→') : ' '} ${m.id}${m.title ? c.dim(`  ${m.title}`) : ''}`)
        if (r.efforts.length) io.out(c.dim(`Effort: ${r.efforts.join(', ')}`))
        if (r.problem) io.err(tildify(r.problem, rt.paths.home))
      }
      return 0
    }
    default:
      throw new UsageError(USAGE)
  }
}
