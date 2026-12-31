import { FIX, fill, leastUsed, reasonOf, serviceOf } from './rules.js'

/** ADR-0150: which cures a problem gets, the best first; a cure that cannot work now is left out when it is shown. */
const CURES = {
  'quota-reached': ['swap', 'other', 'again'],
  'login-needed': ['swap', 'other', 'again'],
  'none-signed-in': ['again'],
  'no-accounts': ['again'],
  'all-full': ['again'],
  'cannot-answer': ['swap', 'other'],
  choose: ['other'],
  'who-changed': ['again', 'other'],
  'not-installed': ['swap', 'other', 'again'],
  disabled: ['swap', 'other', 'again'],
  network: ['again'],
  'network-unknown': ['again'],
  timeout: ['again', 'other'],
  interrupted: ['again'],
  'host-failed': ['again', 'other'],
  failed: ['again', 'other'],
  'not-saved': ['copy', 'again'],
  'chat-full': ['fresh'],
  'too-many': ['again'],
  busy: ['fresh', 'again'],
  refused: ['again'],
  'other-company': ['again', 'other'],
  'record-unreadable': ['session', 'again'],
  'record-too-big': ['session'],
  'answer-cut': ['again'],
  'record-empty': ['again'],
  unreadable: ['again', 'close'],
  'no-session': ['session'],
  'several-sessions': ['session'],
  'no-chat': ['fresh'],
  'too-long': ['edit'],
  'empty-question': ['edit'],
  'bad-value': ['model'],
  lost: ['again'],
  gap: ['again'],
  'whole-failed': ['part'],
  'no-images': ['other', 'edit'],
  'file-gone': ['edit'],
  'file-type': ['edit'],
  'file-too-big': ['edit'],
  'too-many-files': ['edit'],
  any: ['again', 'other'],
}
const ANSWERS = ['claude', 'codex', 'grok', 'agy']

export function createProblems(side) {
  const { text: t, familyName, el } = side.host
  const { subject, answerers, whosKey, wide, wait, answering, slotOf, chats } = side.state
  const { icon, commandBox } = side.kit

  const labelOf = (ref) => side.answerer.accountOf(ref)?.label ?? ref
  const familyOf = (ref) => side.answerer.accountOf(ref)?.family ?? String(ref ?? '').split(':')[0]
  // WHY: only for a sideby from before it named the command and the reason as fields of their own.
  const inCode = (message, pattern) => pattern.exec(message ?? '')?.[1]
  /** ADR-0150: the commands that solve a problem, each to be copied; they name real accounts, never a placeholder. */
  function commandsFor(kind, err) {
    const family = subject().session.family
    const all = answerers.get(whosKey(subject().session))?.accounts ?? []
    const add = `sideby new ${ANSWERS.includes(family) ? family : 'claude'} --next`
    const out = all.filter((a) => reasonOf(a) === 'not-signed-in')
    const login = out.find((a) => a.family === family) ?? out[0]
    const known = {
      'login-needed': [err.command ?? `sideby login ${err.account}`],
      'none-signed-in': [login?.command ?? `sideby login ${login?.ref ?? `${family}:main`}`],
      'no-accounts': [add],
      'all-full': ['sideby quota', add],
      disabled: [err.command ?? inCode(err.message, /`(sideby enable [\w:.-]+)`/)],
      'not-installed': [err.command ?? err.url],
      'network-unknown': ['sideby network check'],
    }
    return (known[kind] ?? [err.command]).filter(Boolean)
  }

  const sayAll = ({ code, error }, ref = '') =>
    t.errors[code]
      ? fill(t.errors[code].filter(Boolean).join(t.fullStop), {
          account: labelOf(ref),
          tool: familyName(familyOf(ref)),
        })
      : error || t.errors.lost.join(t.fullStop)

  /** ADR-0150: what can be done about a problem: only what can work now, the cure first. */
  function cures(s, err) {
    const { accounts = [], source } = answerers.get(whosKey(subject().session)) ?? {}
    const failed = err.account
    const able = accounts.filter((a) => a.canAnswer && a.ref !== failed)
    const spare = source && leastUsed(able.filter((a) => serviceOf(a) === serviceOf(source)))
    const cure = {
      again: () => [
        err.load ? t.retry : err.kind === 'other-company' ? t.askAnyway : t.again,
        () => {
          if (!err.load) return void side.asking.retry(s, err)
          side.sync.misses.delete(s.id)
          void side.sync.load(s.id)
        },
      ],
      swap: () =>
        spare && [
          fill(t.swap, { account: spare.label }),
          // WHY: ADR-0161: a way out of one failure is not a choice for every later question.
          () => void side.asking.retry(s, err, { ref: spare.ref, service: serviceOf(spare) }),
        ],
      other: () => able.some((a) => a !== spare || err.kind === 'any') && [t.other, () => side.who.openWho()],
      model: () => [t.pickModel, () => side.who.openWho()],
      fresh: () => [
        t.askNew,
        () =>
          side.places.fresh(
            s.error?.back && side.draft.sameAsk(err, s.error) && s.draft.trim()
              ? side.draft.inBox(s)
              : side.draft.stillIn(s, err),
            true,
            s,
          ),
      ],
      close: () => [t.closeThis, () => side.places.close(s.id)],
      edit: () => [t.edit, () => side.composer.input.focus({ preventScroll: true })],
      session: () => [
        err.kind === 'several-sessions' ? t.pickOne : t.pickSession,
        () => (wide() ? side.sessions.rail.querySelector('button')?.focus() : side.sessions.openSubjects()),
      ],
      part: () => [
        t.askPart,
        () => {
          // WHY: ADR-0156: what the button below says goes. Someone else than who failed may be of a company that has not
          // seen the session yet, so the user looks first.
          const failed = side.answerer.failedIn(s)
          if (failed && side.answerer.answerer(s)?.ref !== failed.account) return side.who.openWho()
          void side.asking.retry(s, err)
        },
      ],
      copy: () => [
        s.copied === err.turn?.id ? (s.copyFailed ? t.copyFailed : t.copied) : t.copyAnswer,
        () => void side.transcript.copyAnswer(s, err.turn),
      ],
    }
    const code = err.kind === 'any' ? err.code : err.kind
    return (CURES[code] ?? side.get('problem', code)?.cures ?? CURES.any).flatMap((name) => {
      // WHY: ADR-0171: a question from the card above the box is not in the box; its card edits it.
      if (err.quiet && name === 'edit') return []
      const got = (cure[name] ?? (() => side.get('cure', name)?.make(s, err)))()
      return got ? [{ name, label: got[0], run: got[1] }] : []
    })
  }

  const codeOf = (code = '') =>
    !code.startsWith('network') ? code : code === 'network-blocked' ? 'network' : 'network-unknown'

  /** ADR-0150: what is another one now, of two answers as `answerer` or sideby says them; nothing where one is not known. */
  function sayChanges(was, now, only = ['account', 'model', 'effort', 'read', 'tools']) {
    const by = (x) => x?.ref ?? x?.account
    if (!by(was) || !by(now)) return []
    const name = {
      account: (x) => labelOf(by(x)),
      model: (x) => side.who.nameBy(by(x), x.model) || t.modelDefault,
      effort: (x) => side.who.sayEffort(x.effort),
    }
    const same = (k) => (k === 'account' ? by(was) === by(now) : (was[k] || '') === (now[k] || ''))
    const said = {
      read: () => was.read && t.changed[now.read],
      tools: () => now.tools !== undefined && t.changed[now.tools ? 'tools' : 'noTools'],
    }
    return only.flatMap((k) => {
      if (same(k)) return []
      const names = name[k] && [was, now].map(name[k])
      // WHY: two models can have one name (`opus` and the version it stands for); then only their ids tell them apart.
      const [a, b] = names?.[0] === names?.[1] && k === 'model' ? [was.model, now.model] : (names ?? [])
      const word = k === 'model' && !now.model ? 'ownModel' : k
      const text = names ? fill(t.changed[word], { was: a, now: b }) : said[k]()
      return text ? [text] : []
    })
  }

  /** WHY: a code of sideby's core is told in the panel's language; its own sentence is only for a code not known here. */
  function errorCard(s, given) {
    const code = codeOf(given.code)
    const words = t.errors[code]
    const err = { ...given, kind: words ? code : 'any' }
    const say = (text) =>
      fill(text, {
        account: err.accountLabel || labelOf(err.account),
        tool: familyName(familyOf(err.account)),
      })
    const said = given.message?.trim()
    const changes = code === 'who-changed' ? sayChanges(given.was, given.choice) : []
    const text = changes.length
      ? [...changes, t.changedSo].join(t.fullStop)
      : words
        ? words[1]
        : said
          ? `${t.coreSays}${said}${/[.!?。！？]$/.test(said) ? '' : '.'}`
          : t.errors.any[1]
    const list = err.done ? [] : cures(s, err)
    return el(
      'div',
      { class: 'c-err', key: `err ${code}`, role: 'alert' },
      el(
        'div',
        { class: 'c-err-title' },
        icon('alert', 16),
        el('span', null, say((words ?? t.errors.any)[0])),
      ),
      text && el('div', { class: 'c-err-text' }, say(text)),
      !err.done && commandsFor(err.kind, err).map(commandBox),
      err.kind === 'too-many' && el('div', { class: 'c-busy' }, [...wait].filter(answering).map(busyRow)),
      list.length > 0 &&
        el(
          'div',
          { class: 'c-err-acts' },
          list.map((x, i) =>
            el(
              'button',
              {
                class: `btn btn-sm${i ? '' : ' btn-primary'}`,
                key: x.name,
                type: 'button',
                disabled:
                  side.draft.held(s) &&
                  !err.load &&
                  (['again', 'swap', 'part', 'fresh'].includes(x.name) || side.get('cure', x.name)?.asks),
                onclick: x.run,
              },
              x.label,
            ),
          ),
        ),
    )
  }
  const busyRow = (id) => {
    const b = slotOf(id)
    return el(
      'div',
      { class: 'c-busy-row', key: id },
      el('span', { class: 'c-spin', 'aria-hidden': 'true' }),
      el('span', { class: 'c-item-title' }, chats.get(id)?.title ?? ''),
      el(
        'button',
        {
          class: 'btn btn-sm',
          type: 'button',
          disabled: side.asking.stoppingNow(b),
          'aria-label': `${t.stop}: ${chats.get(id)?.title ?? ''}`,
          onclick: () => void side.asking.stopChat(b, side.asking.turnOf(id)),
        },
        side.asking.stoppingNow(b) ? t.stopping : t.stop,
      ),
    )
  }
  /** ADR-0161: a problem beside the box in one line; a sideby that is too old is named with what to run. */
  const sayWhy = (got, ref) =>
    got.code === 'old' ? `${t.oldTitle}${t.fullStop}${t.oldText} ${FIX.old}` : sayAll(got, ref)
  return { errorCard, sayWhy, sayAll, sayChanges }
}
