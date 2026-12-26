// ADR-0139, spec §3.61: find a skill, click it, and its call is where the user types. One search box and one list; the
// worker looks what is in front and says in one word what happened, shown for a moment in the row that was clicked.
import {
  atom,
  Box,
  Button,
  Code,
  EmptyState,
  env,
  h,
  Input,
  List,
  ListItem,
  plugin,
  Row,
  read,
  Skeleton,
  Stack,
  set,
  Text,
  update,
} from 'orca'
import { findSkills, panelLang } from './shared.js'

/** WHY: "copied" is read at a glance; a reason takes longer. */
const SAID_MS = { copied: 3_000, paste: 3_000 }
const REASON_MS = 6_000
/** WHY: macOS takes two presses this close for one double click, and one press is one call. */
const DOUBLE_MS = 500
const FRONT_MS = 2_000
const RETRY_QUIET_MS = 200
const MOST_USED = 12
const TEXT = {
  en: {
    search: 'Search skills',
    paste: (key) => `Copied. Press ${key}.`,
    copied: (_, call) => `Copied ${call}`.trim(),
    'no-host': () => 'Copied. No AI found. Paste into an AI.',
    'waits-for-you': () => 'Copied. The AI is waiting. Answer first.',
    'screen-unreadable': () => 'Copied. No place to type. Paste later.',
    'in-progress': () => 'Copied. Terminal is busy. Click again.',
    'no-skill': () => "Copied. The AI doesn't have this skill.",
    'no-answer': () => 'Might be in the input. Check it first.',
    'not-copied': () => "Couldn't copy. Click again.",
    replaced: () => 'Replaced. Click to copy again.',
    otherForm: (call) => `Copy ${call} for another AI`,
    mostUsed: 'Most used',
    recent: 'Recently installed',
    hide: 'Hide',
    show: 'Show',
    less: 'Show less',
    auto: 'Auto',
    emptyTitle: 'No skills yet',
    emptyText: 'Ask your AI to write a skill, or add one with this command:',
    noMatchTitle: (q) => `No skills match “${q}”`,
    noMatchText: 'Try another word.',
    clear: 'Clear search',
    errorTitle: 'Could not load skills',
    errorText: 'sideby did not respond. Wait a moment, then click Try again.',
    'error old':
      'Your version of sideby is too old. Run the command below in a terminal to update it, then click Try again.',
    'error missing':
      'sideby was not found. Run the command below in a terminal to install it, then click Try again.',
    retry: 'Try again',
  },
  zh: {
    search: '搜索技能',
    paste: (key) => `已复制，按 ${key} 粘贴`,
    copied: (_, call) => `已复制 ${call}`.trim(),
    'no-host': () => '已复制，没找到 AI，请粘贴到 AI 里',
    'waits-for-you': () => '已复制，AI 在等你，先回复它',
    'screen-unreadable': () => '已复制，没找到输入框，请稍后粘贴',
    'in-progress': () => '已复制，终端正在输入，再点一次',
    'no-skill': () => '已复制，当前 AI 没有这个技能',
    'no-answer': () => '可能已填入，先看一下输入框',
    'not-copied': () => '复制失败，再点一次',
    replaced: () => '已被替换，点击重新复制',
    otherForm: (call) => `复制 ${call} 给其他 AI 用`,
    mostUsed: '最常用',
    recent: '最近安装',
    hide: '收起',
    show: '展开',
    less: '收起',
    auto: '自动',
    emptyTitle: '还没有技能',
    emptyText: '让 AI 写一个技能，或运行这条命令添加：',
    noMatchTitle: (q) => `没有找到“${q}”`,
    noMatchText: '换个词试试。',
    clear: '清空搜索',
    errorTitle: '无法加载技能',
    errorText: 'sideby 没有响应。请稍后再点击“重试”。',
    'error old': '已安装的 sideby 版本太旧了。请在终端里运行下面的命令更新，再点击“重试”。',
    'error missing': '没找到 sideby。请在终端里运行下面的命令安装，再点击“重试”。',
    retry: '重试',
  },
}
const FIX = { old: 'sideby update', missing: 'npm install -g sideby' }
const CJK = /[\u3400-\u9fff]/

// WHY: Orca keeps both for each workspace, so the panel opens with its rows and reads them again behind that.
const list = atom('list', null, { persist: 'workspace' })
const front = atom('front', '', { persist: 'workspace' })
const query = atom('')
const open = atom({})
const recentShut = atom('recentShut', false, { persist: 'plugin' })
const lang = atom('lang', '', { persist: 'plugin' })
/** The control pressed last and how many presses there were; and what rows say, each for a moment. */
const touched = atom({ id: '', n: 0 })
const said = atom({})

// WHY: a new key draws the pressed control anew, which takes the keyboard out of the panel at once: Orca then sends the
// next key to the Chat in front. The worker gives it to a terminal.
const keyOf = (id) => (read(touched).id === id ? `${id} ${read(touched).n}` : id)
const touch = (id) => update(touched, (p) => ({ id, n: p.n + 1 }))
const back = () => void plugin.request('skills.back').catch(() => {})
const tap = (id, run) => ({
  key: keyOf(id),
  onPress: () => {
    touch(id)
    run()
    back()
  },
})

function take({ family, language, ...got }) {
  if (family !== undefined && family !== read(front)) set(front, family)
  if (typeof language === 'string' && language !== read(lang)) set(lang, language)
  const had = read(list)
  // WHY: a list on the screen stays when a later read fails or could not count the use, and the same list draws
  // nothing again.
  if (had?.ok && (!got.ok || (had.ranked && !got.ranked))) return
  if (JSON.stringify(got) !== JSON.stringify(had)) set(list, got)
}
const load = (input) =>
  plugin
    .request('skills.list', input)
    .catch(() => ({ ok: false }))
    .then(take)

/** WHY: a retry that takes a moment shows the bars of a first load; one that fails at once must not flash them. */
const retry = () => {
  const slow = setTimeout(() => set(list, null), RETRY_QUIET_MS)
  void load({ again: true }).then(() => clearTimeout(slow))
}

const hush = new Map()
function tell(at, say, call = '') {
  clearTimeout(hush.get(at))
  if (!say && !read(said)[at]) return
  update(said, ({ [at]: _, ...rest }) => (say ? { ...rest, [at]: { say, call, since: Date.now() } } : rest))
  if (say)
    hush.set(
      at,
      setTimeout(() => tell(at), SAID_MS[say] ?? REASON_MS),
    )
}
// WHY: every click copies, so after a later one a row must not say "copied" any more. It says that the call is gone when
// there was no time to paste it; a word that something went wrong stays.
const STAYS = ['no-answer', 'not-copied', 'replaced']
const outdated = (say, since) =>
  !say || STAYS.includes(say) ? say : Date.now() - since < DOUBLE_MS ? 'replaced' : null

let last = { id: '', at: 0, busy: false }
async function ask(id, method, input, at, call = '') {
  touch(id)
  if (last.id === id && (last.busy || Date.now() - last.at < DOUBLE_MS)) {
    last.at = Date.now()
    return back()
  }
  for (const [row, { say, since }] of Object.entries(read(said)))
    if (row !== at && outdated(say, since) !== say) tell(row, outdated(say, since))
  const mine = { id, row: at, at: Date.now(), busy: true }
  last = mine
  const got = await plugin.request(method, input).catch(() => ({ say: 'no-answer' }))
  mine.busy = false
  if (got.family !== undefined) set(front, got.family)
  if (last === mine) tell(at, got.say, call)
  else if (last.row !== at) tell(at, outdated(got.say, Date.now()))
  return got
}

const enter = (s) =>
  ask('search', 'skills.use', { name: s.name }, `find ${s.name}`).then((got) => {
    if (got?.say === null) set(query, '')
  })

function formsOf(s) {
  const all = Object.entries(s.calls)
  const short = all.filter(([, c]) => !c.startsWith('/skill:'))
  const forms = short.length ? short : all
  const main = all.find(([id]) => id === read(front)) ?? forms.find(([, c]) => c[0] === '/') ?? forms[0]
  return { call: main[1], other: forms.find(([, c]) => c[0] !== main[1][0]) }
}

const card = (props, rows) => h(Box, { border: true, radius: 'md', padding: 'xs', ...props }, ...rows)

const firm = (props, text) => h(Box, { shrink: false }, h(Text, props, text))

function Skill(s, at, t, r, { label, day, more, current, line = s.hint } = {}) {
  const { call, other } = formsOf(s)
  const now = read(said)[at]
  const word = now ? (t[now.say] ?? t['no-answer'])(r.paste, now.call) : ''
  const about = !r.zh && CJK.test(line ?? '') ? (s.description ?? line) : line
  const top = [
    h(Text, { size: 'sm', weight: 'medium', truncate: true }, call),
    s.auto ? firm({ size: 'xs', muted: true }, t.auto) : null,
  ]
  return h(
    Row,
    { key: at, gap: 'xs', align: 'center' },
    h(
      Box,
      { grow: true, minWidth: 0 },
      // WHY: Orca draws a ListItem only inside a List, and no button inside one, so each row is a list of its own.
      h(
        List,
        null,
        h(
          ListItem,
          {
            key: keyOf(`use ${at}`),
            current,
            onPress: () => ask(`use ${at}`, 'skills.use', { name: s.name }, at),
          },
          label
            ? h(
                Row,
                { gap: 'sm' },
                // WHY: the name of the step stays whole beside a call; beside a message it gives way first, and never all of it.
                h(
                  Box,
                  { shrink: Boolean(word), minWidth: 0 },
                  h(Text, { size: 'sm', weight: 'medium', truncate: true }, label),
                ),
                word
                  ? h(Box, { shrink: false, maxWidth: '75%' }, h(Text, { size: 'xs', truncate: true }, word))
                  : h(Text, { size: 'sm', muted: true, truncate: true }, call),
              )
            : h(
                Stack,
                { gap: 'none' },
                h(
                  Row,
                  { gap: 'sm', justify: 'between' },
                  h(Row, { gap: 'sm' }, ...top),
                  day ? firm({ size: 'xs', muted: true }, day) : null,
                ),
                h(Text, { size: 'xs', muted: !word, truncate: true }, word || about || ' '),
              ),
        ),
      ),
    ),
    more ?? null,
    // WHY: on nearly every row, so it is quieter than any button Orca draws; the list's name reads it out.
    other
      ? h(
          Box,
          { shrink: false },
          h(
            List,
            { label: t.otherForm(other[1]) },
            h(
              ListItem,
              {
                key: keyOf(`other ${at}`),
                onPress: () =>
                  ask(`other ${at}`, 'skills.copy', { name: s.name, family: other[0] }, at, other[1]),
              },
              h(Text, { size: 'xs', muted: true }, other[1].startsWith('/skill:') ? '/skill:' : other[1][0]),
            ),
          ),
        )
      : null,
  )
}

function Step(names, node, at, t, r) {
  const all = node.skills.map((k) => names.get(k)).filter(Boolean)
  const [first, ...rest] = all
  if (!first) return []
  const shown = read(open)[at] === true
  // WHY: skills of one step often share their short line, and then only the longer one tells them apart.
  const own = (s) => s.description && (!r.zh || CJK.test(s.description))
  const line = (s) => (own(s) && all.some((x) => x !== s && x.hint === s.hint) ? s.description : s.hint)
  const more = rest.length
    ? h(
        Button,
        {
          ...tap(`more ${at}`, () => update(open, (o) => ({ ...o, [at]: !shown }))),
          size: 'xs',
          variant: 'ghost',
        },
        shown ? t.less : `+${rest.length}`,
      )
    : null
  return [
    Skill(first, at, t, r, { label: node.label, more }),
    ...(shown ? rest.map((s) => Skill(s, `${at} ${s.name}`, t, r, { line: line(s) })) : []),
  ]
}

function Flow(names, t, r) {
  return r.flow.map((b, bi) => {
    const numbered = b.steps.length > 1
    return h(
      Stack,
      { key: `flow ${bi}`, gap: 'xs' },
      h(Text, { size: 'xs', muted: true }, b.branch),
      h(
        Box,
        { border: true, radius: 'md', padding: 'xs', gap: 'xs' },
        ...b.steps.map((nodes, si) => {
          const lines = nodes.flatMap((n, ni) => Step(names, n, `${bi} ${si} ${ni}`, t, r))
          if (!numbered) return h(Stack, { key: si, gap: 'none' }, ...lines)
          return h(
            Row,
            { key: si, gap: 'xs', align: 'start' },
            h(
              Box,
              { width: 20, shrink: false, paddingY: 'sm', align: 'center' },
              h(Text, { size: 'xs', muted: true }, String(si + 1)),
            ),
            h(Box, { grow: true, minWidth: 0 }, ...lines),
          )
        }),
      ),
    )
  })
}

function Idle(names, t, r) {
  const used = r.skills.filter((s) => s.used)
  const guide = r.flow.length > 0
  if (!guide && !used.length)
    return card(
      { key: 'all' },
      r.skills.map((s) => Skill(s, `all ${s.name}`, t, r)),
    )
  const shut = read(recentShut)
  const recent = r.recent.map((k) => names.get(k)).filter(Boolean)
  return [
    ...(guide
      ? [
          r.flowIntro ? h(Text, { key: 'intro', size: 'xs', muted: true }, r.flowIntro) : null,
          ...Flow(names, t, r),
        ]
      : [
          h(
            Stack,
            { key: 'used', gap: 'xs' },
            h(Text, { size: 'sm', weight: 'semibold' }, t.mostUsed),
            card(
              {},
              used.slice(0, MOST_USED).map((s) => Skill(s, `used ${s.name}`, t, r)),
            ),
          ),
        ]),
    recent.length
      ? h(
          Stack,
          { key: 'recent', gap: 'xs' },
          h(
            Row,
            { justify: 'between', align: 'center' },
            h(Text, { size: 'sm', weight: 'semibold' }, t.recent),
            h(
              Button,
              { ...tap('recent', () => update(recentShut, (v) => !v)), size: 'xs', variant: 'ghost' },
              shut ? t.show : t.hide,
            ),
          ),
          shut
            ? null
            : card(
                {},
                recent.map((s) => Skill(s, `recent ${s.name}`, t, r, { day: r.day(s.installedAt) })),
              ),
        )
      : null,
  ]
}

function body(r, t, found, q) {
  if (!r) return h(Skeleton, { lines: 8 })
  if (!r.ok)
    return h(
      EmptyState,
      { title: t.errorTitle, description: t[`error ${r.why}`] ?? t.errorText },
      FIX[r.why] ? h(Code, null, FIX[r.why]) : null,
      h(Button, tap('again', retry), t.retry),
    )
  if (!r.skills.length)
    return h(
      EmptyState,
      { title: t.emptyTitle, description: t.emptyText },
      h(Code, null, 'npx skills add <owner/repo> -g'),
    )
  if (!q) return Idle(new Map(r.skills.map((s) => [s.name, s])), t, r)
  if (found.length)
    return card(
      { key: 'found' },
      found.map((s, i) => Skill(s, `find ${s.name}`, t, r, { current: i === 0 })),
    )
  return h(
    EmptyState,
    { title: t.noMatchTitle(q), description: t.noMatchText },
    h(
      Button,
      tap('clear', () => set(query, '')),
      t.clear,
    ),
  )
}

const dayOf = (locale) => {
  const form = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
  return (iso) => {
    const [y, m, d] = (iso ?? '').slice(0, 10).split('-').map(Number)
    return d ? form.format(new Date(y, m - 1, d)) : ''
  }
}

export default function Skills() {
  const got = read(list)
  const zh = panelLang(read(lang), '', env.locale) === 'zh'
  const t = TEXT[zh ? 'zh' : 'en']
  const r = got && { ...got, zh, day: dayOf(zh ? 'zh-CN' : 'en-US') }
  const q = read(query).trim()
  const found = r?.ok && q ? findSkills(r.skills, q) : []
  const first = found[0]
  return h(
    Box,
    { direction: 'column', gap: 'sm', height: '100%' },
    h(Input, {
      key: keyOf('search'),
      type: 'search',
      label: t.search,
      labelHidden: true,
      // WHY: the language is known with the first answer; until then the box says nothing in the wrong one.
      placeholder: r || read(lang) ? t.search : '',
      value: read(query),
      onChange: (v) => set(query, v),
      onSubmit: () => first && enter(first),
    }),
    h(Box, { direction: 'column', gap: 'md', grow: true, scroll: 'y', minHeight: 0 }, body(r, t, found, q)),
  )
}

export function setup({ visible }) {
  plugin.on('skills.list', take)
  // WHY: Orca kept a failed answer too, and what it says may be long mended.
  if (read(list)?.ok === false) set(list, null)
  void load()
  // WHY: Orca tells a plugin nothing when another tab comes to the front, and the row shows that AI's form of the call.
  const timer = setInterval(async () => {
    if (!read(visible)) return
    const got = await plugin.request('skills.front').catch(() => null)
    if (got && read(front) !== got.family) set(front, got.family)
  }, FRONT_MS)
  return () => clearInterval(timer)
}
