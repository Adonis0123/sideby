# Side chat: where things are and how to add one

`../sidechat.js` is only the door: it exports what the panel and its tests import. `view.js` builds one view: every part (`createTabs`, `createComposer`, …) gets the same `side` object and is reached through it as `side.<part>`; what `app.js` passes in is `side.host`, and the few flags that several parts write are `side.now`. What belongs to one side chat (its draft, who answers, a problem, the reading place) is in the `s` of its tab, so nothing depends on which tab is in front. These files import nothing from a package, only each other by relative paths.

**After a change run `node scripts/build-orca-bundle.ts` in the root of the repository** (`pnpm build` does it too) and commit `../panel.js` and `../panel.css` with it: they are what the panel loads (ADR-0129), and `pnpm check` fails while they are not up to date. Never edit them; after a merge conflict in one, build again.

## A new feature

It lives in one folder, `features/<name>/`, and edits nothing else:

| File | What it holds |
| --- | --- |
| `index.js` | `export default function <name>(side) { … }`, run once for each view after all parts are there and before the box is put together |
| `text.js` | `export default { en: { … }, zh: { … } }`, the same keys in the same order; merged into `SIDE_TEXT`, so `side.host.text` has them. `errors` and `noWhole` are merged one level down. A key that is there already is refused |
| `style.css` | classes start with `f-<name>-` (those of `features/tools/` start with `c-`, as its tests know them). It comes after the side chat's own styles and before `css/last.css`, which turns motion off for users who ask for that |

`features.js`, `features-text.js` and `STYLES` in `scripts/build-orca-bundle.ts` name the folders. Only a feature with a new name adds a line to each of the three.

Keep state inside the function, never at module level: one page can hold two views. A message to the worker goes through `side.state.ask(method, params)`. After every `await`, check that what you started from is still in its place. Nothing that arrives late may write `s.draft`. Call what `side` has, never put something of a feature on it.

## The registry

- `side.add(place, part)` puts a part in a place. `id` is its name there and must be its own; `order` sorts (50 when left out). Today's parts stand at 10, 20, 30 and so on, Send's key and button and the time at 90.
- `side.all(place)` and `side.get(place, id)` read them. `side.on(moment, run)` hears a moment, `side.tell(moment, …)` says one. A listener that throws is logged and stops nothing.
- A place or a moment that is not listed here throws.

`s` is a tab's side chat, `a` who would answer (`null` when nobody), `turn` one question with its answer. `draw` runs often: it returns or changes nodes and starts nothing.

| Place | What it is | Part |
| --- | --- | --- |
| `item` | a kind of thing a question carries beside its words, as `s[id]`, a list | below |
| `ask` | a field of the request beside the words and the items | `{ id, order, of(s, typed, mine) }`; `id` is the field, and `undefined` sends none. Asked once, when the question is taken from the user; `typed` is true when it is what stood in the box, `mine` is the question on its way (`mine.quiet`: the id of the one from the card above the box, see `features/queue/`) |
| `tray` | a box above the question field | `{ id, order, at: 'over' \| 'box', node, draw(s, a) }`; `over` is above the frame of the box, `box` (as when left out) in it. `side.kit.fillBox(node, s, about, rows)` redraws and moves it only when `about` changed |
| `tool` | a control beside Send, or in the line under the box | `{ id, order, at: 'box' \| 'under', node, draw?(s, a) }` |
| `key` | a key pressed in the question field | `{ id, order, take(ev, s) }`; the first to return `true` has it. Not asked while an input method is composing. Enter sends at 90 |
| `strip` | a button at the end of the row of tabs, before the list of chats | `{ id, order, draw(sub) }`; `sub.on` is the tab in front. A button of `side.kit.iconButton` with a `key`, or nothing |
| `menu` | how `side.menus.openPop(id, rows, label, up)` places a popover | `{ id, over?(), under?(), align?: 'start' \| 'end', closed?() }`; `over` gives the button it stands above, `under` what it hangs from. The button that opens it needs `aria-haspopup="dialog"` and `side.menus.togglePop(id, open)`, or the press that should close it opens it again |
| `attach` | a row of the `+` menu; with one row the button does it at once | `{ id, order, icon, label, run(), off?(s) }` |
| `part` | a box of an answer that stays and is changed in place, so what the user opened, picked or typed in it stays (the steps of an answer, a request that waits for the user) | `{ id, order, at: 'before' \| 'after', make(), draw(s, made, turn, { phase, growing, isLast, want }) }`; `at` says on which side of the text. `make` is called once for each answer and returns an object with a `node`, where the part keeps what it knows; `draw` gets that same object. `want` is the request the answer waits with, or `null` |
| `row` | a line under an answer | `{ id, order, draw(s, turn, { phase, growing, isLast, want }) }`, a node with a `key`, or nothing |
| `act` | a button in the row of Copy | as `row` |
| `icon` | a shape for `side.kit.icon(id)` | `{ id, path }`, 24 by 24, drawn as a line |
| `problem` | what can be done about an error code; its words are `errors.<code>` in `text.js` | `{ id: code, cures: [names, the best first] }` |
| `cure` | a button of a problem | `{ id: name, make(s, err), asks? }`; `make` returns `[label, run]`, or nothing when it cannot help now. `asks`: it asks again, so it waits for files on their way |
| `keeper` | who keeps what a box holds, for words that move between the box and the card above it (`features/queue/`) | `{ id, leave(s), now(s), give(s), gave(s, ok) }`. `leave`: the empty box is about to be filled again. `now`: words of a card stand in it; resolves to true only when sideby answered that it keeps them and the box still holds the same, so only then may their other copy go. `give`: what the box holds is about to be given to be kept above it. `gave`: whether sideby took it |
| `holder` | questions beside the box that still name their files | `{ id, asks(s) }`, a list; a file one of them names is not deleted when it is taken out of the box |

| Moment | Said with | When |
| --- | --- | --- |
| `shown`, `hidden` | – | the Side chat tab is opened, left |
| `opened` | `sub, got, was` | the side chats of a session were read for the first time, before they are drawn. `sub` is `{ session, tabs, on }`, `got` the answer of `list`, `was` the tabs of last time (`on` is `''` when one not asked yet was in front) or nothing |
| `loaded` | `s, got` | a side chat was read (`got` is the answer of `show`), before it is drawn |
| `tab` | `s` | another side chat is on screen |
| `typed` | `s` | the user changed the question field |
| `boxed` | `s` | what is in the box of `s` is not what it was, in words or items, whoever changed it, whichever tab is in front, and also while the Side chat is not on screen. A question being sent leaves the box empty: `s.sending` is set then, and what was in it comes back if sideby refuses it. What a listener of `opened` or `loaded` puts in is not said |
| `sent` | `s, turn, quiet` | sideby took the question; `quiet` is the id of the one from the card above the box, when it was that |
| `unsent` | `s, quiet` | a question on its way was taken back or refused, and `s.sending` is empty again; said at once, before anything else is read |
| `refused` | `s, error` | sideby refused a question; `error` is what the problem card shows (`error.quiet`: the id of the one from the card) |
| `closed` | `s` | the user closed a side chat that was not asked yet; its box is gone |
| `ended` | `chat, turn` | an answer ended, however it did; `turn` is undefined for a chat that was never opened here |
| `gone` | `s, sub` | the side chat of `s` was removed, here or elsewhere, and its tab is closed; `sub` is the session it was about. What stood in its box has moved by then (`side.draft.homeOf(s)`) |

### `item`

`id` is the field in the draft, in the request, in a stored turn and in an error, so all four agree. Everything a draft goes through (sent, refused, taken back, moved to another tab, asked again, closed) loops over the kinds. All but `id` and `sent` can be left out:

- `order`, `limit`, and `over`: fields set on `s` when a question that comes back brings more than `limit`
- `placeholder`: the words of the empty field while the draft holds some; the last kind that has any wins
- `fresh`: fields of `s` to set when the draft is emptied
- `toAsk(list)`, `fromAsk(list)`: from the draft to the question and back
- `toWire(list)`: what the request says. The worker and the bridge pass known fields only, so a new one must be let through there too
- `idsOf(list)`: what makes two lists the same
- `back(list, was)`: joins a refused question's list to what was added since
- `still(list, s)`: what of an old question may be asked again
- `waits(s)`: nothing is asked while it is true
- `dropped(s, x)`: one that goes with its closed tab
- `sent(list, s)`: its nodes in a question on screen

### The box

- `side.composer.box.caret()` is `{ from, to }`, the same twice with nothing selected. `side.composer.box.replace(from, to, text)` writes in the question field as the user would, so Undo takes it back, and `s.draft`, `typed` and `boxed` follow by themselves. `side.composer.input` is the field.
- `side.files.addPath(s, path)` adds a file of the session's project by its path as `files` lists it, with the limit, the chip and the words of an uploaded one. It answers whether the file is there in the end. `side.files.loadThumbs(s)` reads the small pictures of files that came back with a kept draft.
- `side.draft.inBox(s)` is what stands in the box and `side.draft.wireOf(…)` its items as a request says them. `side.draft.draftOf({ question, quotes, files, … })` is the way back: `Object.assign(s, …)`, only while `side.draft.untouched(s)`, and only for `opened` and `loaded`, or when the user pressed for it with an empty box (Edit on the card above the box, `features/queue/`).
- `side.places.freeTab(sub)` is an empty side chat of that session, a new tab when there is none; a second argument lists those not to use. `side.places.aboutOf(s)` is `{ session, sessionAccount }` for a request. `side.draft.homeOf(s)` is where the box of `s` is now, since a removed side chat's words move to another tab; `null` once it is gone.

### Steps and requests (ADR-0163)

- `turn.steps`, `turn.stepsLeftOut` and `turn.ask` follow the events by themselves (`rules.js`: `withStep`, `joinTurns`; `sync.js`: `put`, `took`). sideby says which steps are gone; nothing here counts them.
- `side.state.asking(id)` is what a side chat waits for, also of one that was never opened. `side.state.over` holds the requests that were answered or taken back, so a late read brings none of them back. After a change call `side.sync.told()`: it draws every place that says so (tab, session names, list, badge).
- What opens because the user pressed it calls `side.transcript.holdStill()` first, or the thread goes to its end and takes the line away from under the pointer.
- Titles, inputs, results and options come from the session, from pages and from files: put them in as text, never as markup.

### Menus and held keys

- A key that is held acts only where it was pressed: `menus.js` drops the repeats of Enter, Tab and Escape once a menu has opened or closed since. A feature needs no guard of its own.
- A list opened from the question field takes the focus. While it is open, Enter and Tab in the field go to it and never send.

### Settings

`side.state.save(name, value)` keeps a small choice of a feature with the panel's settings and `side.state.saved(name)` reads it. All settings of the panel together have 64 KiB, and past that none is saved. Never the words of a question: they would outlive a removed side chat (ADR-0150). `side.host.openLink(url)` opens a web address outside Orca.
