// WHY: the Panel's page script and its words are strings to the compiler, so nothing else notices a missing word or a
// function called out of scope before a person clicks.
import { isDeepStrictEqual } from 'node:util'
import { runInNewContext } from 'node:vm'
import { COMMON_ENTRIES, SEARCH_CATALOG } from '../../src/core/search-catalog.ts'
import { SKILL_INSTALL } from '../../src/core/skill-check.ts'
import { MENUBAR_STRINGS } from '../../src/menubar/strings.ts'
import { MESSAGES } from '../../src/panel/i18n.ts'
import { AI_TASK_KINDS } from '../../src/panel/page-logic.ts'
import { PAGE_SCRIPT } from '../../src/panel/page-script.ts'
import { minus, type Rule, read, repeated } from './repo.ts'

type Words = Record<string, string>

const holes = (s = ''): string =>
  [...s.matchAll(/\{\w+\}/g)]
    .map((m) => m[0])
    .sort()
    .join()

function pairGaps(en: Words, zh: Words): string[] {
  return [
    ...Object.keys(en)
      .filter((k) => !en[k]?.trim() || zh[k]?.trim() === '')
      .map((k) => `${k} is empty`),
    ...minus(Object.keys(en), Object.keys(zh)).map((k) => `${k} has no zh text`),
    ...minus(Object.keys(zh), Object.keys(en)).map((k) => `${k} has no en text`),
    ...Object.keys(en)
      .filter((k) => k in zh && holes(en[k]) !== holes(zh[k]))
      .map((k) => `${k}: placeholders differ (${holes(en[k])} and ${holes(zh[k])})`),
  ]
}

/** Keys the page builds from parts, which no search of the script can see. */
const BUILT = [
  ...['pressure', 'name', 'recent'].map((v) => `sort.${v}`),
  ...['system', 'light', 'dark'].map((v) => `set.theme.${v}`),
  ...['error', 'health-fail', 'signed-out', 'not-installed', 'quota-high', 'health-warn'].map(
    (v) => `need.${v}`,
  ),
  ...['until', 'back', 'next'].flatMap((v) => [`ua.${v}Today`, `ua.${v}Day`]),
  ...['slotNow', 'slotNext', '4h', '12h', 'time'].map((v) => `ua.choice.${v}`),
  ...['question', 'deferred', 'permission'].map((v) => `ua.kind.${v}`),
  ...['button', 'title', 'common', 'copied', 'open'].map((v) => `cmds.${v}`),
  'ai.ask.commands',
  'time.on',
]

function missingWords(): string[] {
  const used = new Set(BUILT)
  for (const m of PAGE_SCRIPT.matchAll(/\bt[nx]?\('([a-zA-Z.-]+)'/g)) used.add(m[1] ?? '')
  for (const m of PAGE_SCRIPT.matchAll(/'((?:hist|hv)\.[a-zA-Z.0-9]*[a-zA-Z0-9])'/g)) used.add(m[1] ?? '')
  for (const m of PAGE_SCRIPT.matchAll(/\btip\('(\w+)'\)/g))
    used.add(`tip.${m[1]}.term`).add(`tip.${m[1]}.body`)
  const en: Words = MESSAGES.en
  const out = [...used].filter(
    (k) => !k.endsWith('.') && !(k in en) && !(`${k}.one` in en && `${k}.other` in en),
  )
  for (const lang of ['en', 'zh'] as const)
    if ((MESSAGES[lang] as Words)['ua.days']?.split(',').length !== 7)
      out.push(`ua.days (${lang}) is not 7 days`)
  return out
}

function scopeGaps(): string[] {
  const head = "(() => {\n  'use strict'\n"
  if (!PAGE_SCRIPT.startsWith(head)) throw new Error('PAGE_SCRIPT no longer starts with its strict wrapper')
  // WHY: function declarations are hoisted, so a probe on the first line sees every top-level one; it returns before
  // the rest of the script, which needs a real page, can run.
  const probe =
    'globalThis.inScope = (n) => { try { return typeof eval(n) === "function" } catch { return false } }; return\n'
  const ctx: { inScope?: (name: string) => boolean } = {}
  runInNewContext(head + probe + PAGE_SCRIPT.slice(head.length), ctx)
  const called = [
    ...PAGE_SCRIPT.matchAll(/^ {2}\S.*addEventListener\('[a-z]+', ([A-Za-z_$][\w$]*)\)/gm),
    ...PAGE_SCRIPT.matchAll(/^ {2}\S.*addEventListener\('[a-z]+', \([^)]*\) => \{? *([A-Za-z_$][\w$]*)\(/gm),
  ].map((m) => m[1] ?? '')
  const names = [...PAGE_SCRIPT.matchAll(/^ {2}(?:async )?function\*? ?([A-Za-z_$][\w$]*)\(/gm)].map(
    (m) => m[1] ?? '',
  )
  const aliasCalls = [...PAGE_SCRIPT.matchAll(/aliasText\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)].map(
    (m) => m[1] ?? '',
  )
  if (called.length < 6 || names.length < 50 || aliasCalls.length < 2)
    throw new Error('the page script is laid out differently; update scripts/repo-lint/panel.ts')
  return [
    ...called
      .filter((n) => !ctx.inScope?.(n))
      .map((n) => `a top-level listener calls ${n}, not in the top scope`),
    ...repeated(names).map((n) => `${n} is declared twice in the top scope; the later one wins`),
    ...aliasCalls
      .filter((a) => !a.includes(','))
      .map((a) => `aliasText(${a}) misses the list of short commands`),
    ...(/addEventListener\('message', \(e\) => \{\n\s+if \(!portalRefresh\(e, window\)\) return/.test(
      PAGE_SCRIPT,
    )
      ? []
      : ['the message listener does not check portalRefresh(e, window) first']),
  ]
}

function catalogGaps(): string[] {
  const ids = SEARCH_CATALOG.map((e) => e.id)
  const out = [
    ...repeated(ids).map((id) => `duplicate id ${id}`),
    ...minus<string>(COMMON_ENTRIES, ids).map((id) => `the common entry ${id} is not in the catalog`),
  ]
  const from = PAGE_SCRIPT.indexOf('const PALETTE_ACTIONS = {')
  const actions = PAGE_SCRIPT.slice(from, PAGE_SCRIPT.indexOf('\n  }\n', from))
  const row = (name: string) => new RegExp(`fm\\(\\s*'${name}',`).test(PAGE_SCRIPT)
  for (const e of SEARCH_CATALOG) {
    if (!e.title.en || !e.title.zh || !e.panel.en || !e.panel.zh) out.push(`${e.id}: a text is empty`)
    if (!['page', 'setting', 'action'].includes(e.kind) || !e.id.startsWith(`${e.kind}.`))
      out.push(`${e.id}: the id does not start with its kind`)
    if (e.cliCommand && !/^sideby [a-z-]+/.test(e.cliCommand))
      out.push(`${e.id}: cliCommand is not a sideby command`)
    const t = e.target
    if ('page' in t) {
      if (t.page !== 'accounts' && !PAGE_SCRIPT.includes(`'#${t.page}'`))
        out.push(`${e.id}: no page ${t.page}`)
    } else if ('settings' in t) {
      if (!new RegExp(`\\{\\s*id: '${t.settings}',\\s*title:`).test(PAGE_SCRIPT))
        out.push(`${e.id}: no settings section ${t.settings}`)
      if (!row(t.find)) out.push(`${e.id}: no settings row fm('${t.find}', …)`)
    } else if ('display' in t) {
      if (!row(t.display)) out.push(`${e.id}: no Display row fm('${t.display}', …)`)
    } else if (!new RegExp(`^ {4}'?${t.action}'?: \\{\\s*run: `, 'm').test(actions))
      out.push(`${e.id}: PALETTE_ACTIONS has no ${t.action}`)
  }
  return out
}

function presetGaps(): string[] {
  const words = (key: string) => ({ en: (MESSAGES.en as Words)[key], zh: (MESSAGES.zh as Words)[key] })
  // `free` is the Portal's own button; every other AI Task is a native preset.
  const presets = AI_TASK_KINDS.filter((t) => t !== 'free').map((id) => ({
    id,
    native: true,
    title: words(`ask.title.${id}`),
    placeholder: words(`ask.ph.${id}`),
    examples: [1, 2, 3].map((n) => words(`ask.ex.${id}.${n}`)).filter((e) => e.en),
  }))
  const accounts = {
    skill: 'sideby',
    skillInstall: SKILL_INSTALL,
    cwd: 'engine',
    contribute: { repo: 'https://github.com/Adonis0123/sideby', guide: 'CONTRIBUTING.md' },
    presets,
  }
  const have = JSON.parse(read('ai-tasks.json')) as typeof want
  const want = { version: 1, tools: { accounts } }
  if (isDeepStrictEqual(have, want)) return []
  const stale = presets.filter((p, i) => !isDeepStrictEqual(have.tools?.accounts?.presets?.[i], p))
  return stale.length
    ? stale.map((p) => `the preset ${p.id} is stale`)
    : ['a field outside the presets is stale']
}

export const panelRules: Rule[] = [
  {
    id: 'panel-words',
    fix: 'Give both languages in src/panel/i18n.ts the same keys and the same {placeholders}.',
    find: () => pairGaps(MESSAGES.en, MESSAGES.zh),
  },
  {
    id: 'panel-words-used',
    fix: 'Add the key the page asks for to src/panel/i18n.ts, or correct the key.',
    find: missingWords,
  },
  {
    id: 'menubar-words',
    fix: 'Give both languages in MENUBAR_STRINGS the same keys and the same {placeholders}.',
    find: () => pairGaps(MENUBAR_STRINGS.en, MENUBAR_STRINGS.zh),
  },
  { id: 'page-script', fix: 'Fix it in src/panel/client/main.ts.', find: scopeGaps },
  {
    id: 'search-catalog',
    fix: 'Fix the entry in src/core/search-catalog.ts, or mark the row in the page with fm().',
    find: catalogGaps,
  },
  {
    id: 'ai-tasks-json',
    fix: "Copy the Panel's words (ask.title.*, ask.ph.*, ask.ex.* in src/panel/i18n.ts) into ai-tasks.json; Portals show them.",
    find: presetGaps,
  },
]
