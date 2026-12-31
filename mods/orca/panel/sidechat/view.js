import { createAnswer } from './answer.js'
import { createAnswerer } from './answerer.js'
import { createAsking } from './asking.js'
import { createCode } from './code.js'
import { createComposer } from './composer.js'
import { createDraft } from './draft.js'
import { FEATURES } from './features.js'
import { createFiles } from './files.js'
import { createGive } from './give.js'
import { createHistory } from './history.js'
import { createKit } from './kit.js'
import { createMenus } from './menus.js'
import { createPlaces } from './places.js'
import { createProblems } from './problems.js'
import { createQuotes } from './quotes.js'
import { createRegistry } from './registry.js'
import { createSay } from './say.js'
import { createSessions } from './sessions.js'
import { createShell } from './shell.js'
import { createState } from './state.js'
import { createSync } from './sync.js'
import { createTabs } from './tabs.js'
import { createTranscript } from './transcript.js'
import { createWho } from './who.js'

export function createSideView({
  reading = () => null,
  openReading = () => {},
  sessionsRead = () => true,
  ...given
}) {
  const side = {
    ...createRegistry(),
    host: { ...given, reading, openReading, sessionsRead },
    now: {
      at: '',
      shown: false,
      trouble: null,
      looking: false,
      offer: null,
      open: null,
      seq: 0,
      /** WHY: ADR-0161: a read of the accounts that began before a choice was kept brings the one before it. */
      kepts: 0,
      /** WHY: how often the user went to a chat, also to the one already in front. */
      goes: 0,
      parting: false,
      listing: false,
      timer: null,
      /** WHY: the side chat the user was looking at up to now; what came to another one in the meantime is no news to unfold. */
      inView: null,
    },
  }
  side.state = createState(side)
  side.kit = createKit(side)
  side.menus = createMenus(side)
  side.tabs = createTabs(side)
  side.sessions = createSessions(side)
  side.answer = createAnswer(side)
  side.code = createCode(side)
  side.transcript = createTranscript(side)
  side.problems = createProblems(side)
  side.answerer = createAnswerer(side)
  side.give = createGive(side)
  side.draft = createDraft(side)
  side.quotes = createQuotes(side)
  side.files = createFiles(side)
  side.say = createSay(side)
  side.who = createWho(side)
  side.composer = createComposer(side)
  side.asking = createAsking(side)
  side.sync = createSync(side)
  side.places = createPlaces(side)
  side.history = createHistory(side)
  side.shell = createShell(side)
  // WHY: after every part a feature may call, and before the box is put together from what was added.
  for (const feature of FEATURES) feature(side)
  const { wide, tellBadge, wait } = side.state
  for (const x of ['composer', 'tabs', 'transcript', 'shell', 'files', 'places', 'menus']) side[x].wire()

  if (typeof ResizeObserver === 'function') {
    let was = false
    new ResizeObserver(() => {
      if (!side.now.shown || was === wide()) return
      was = wide()
      // WHY: only the list of sessions has another place when the panel is wide; the rest stays open while it changes size.
      if (side.now.open?.kind === 'subjects') side.menus.closePop()
      if (was) void side.sync.readEnded().then(side.sessions.drawRail)
      side.sessions.drawRail()
      side.tabs.drawOffer()
    }).observe(side.shell.node)
    // WHY: a sidebar made narrower, or a taller box below, must not push the end of the answer out of sight.
    new ResizeObserver(() => {
      if (side.transcript.thread._of?.stick)
        side.transcript.thread.scrollTop = side.transcript.thread.scrollHeight
      side.menus.placePop()
      side.tabs.follow(true)
    }).observe(side.transcript.thread)
  }

  const view = {
    node: side.shell.node,
    progress: side.sync.progress,
    lost(ids) {
      for (const id of ids) {
        side.sync.early.delete(id)
        side.sync.owed.add(id)
        void side.sync.load(id)
      }
    },
    sessionsChanged() {
      if (!side.now.shown || side.now.trouble) return
      side.tabs.drawBar()
      side.sessions.drawRail()
      void side.give.lookKept()
      if (!side.now.at && !side.now.looking) side.transcript.drawThread()
      if (side.now.open?.kind === 'subjects') side.menus.redraw(side.sessions.sessionLists())
    },
    show(row) {
      const first = !side.now.shown
      side.now.shown = true
      side.shell.node.hidden = false
      if (first && !side.now.at) side.now.looking = true
      // WHY: a hidden strip loses its place, so it is found again.
      if (first) side.tabs.strip._tab = null
      side.shell.draw()
      tellBadge()
      if (first && wide()) void side.sync.readEnded().then(side.sessions.drawRail)
      if (first) side.tell('shown')
      return row ? side.places.askAbout(row) : side.places.start()
    },
    hide() {
      side.now.shown = false
      side.quotes.offers.hide()
      side.quotes.light(null)
      side.menus.closePop()
      side.answer.settleAll(side.now.inView)
      side.now.inView = null
      side.shell.node.hidden = true
      tellBadge()
      clearTimeout(side.now.timer)
      side.now.timer = null
      side.tell('hidden')
    },
    /** WHY: an answer that came while this panel was closed is marked on the tab without opening it. */
    wake: () => (wait.size ? side.sync.readEnded() : null),
  }
  side.view = view
  return view
}
