import { type PanelThemeTokens, type ResolvedTheme, resolveTheme, THEME_TOKENS } from './theme.ts'
import { BUILTIN_THEMES, DEFAULT_THEME_ID } from './themes.ts'
import { UI_CSS } from './ui-css.ts'

const DEFAULT_THEME = BUILTIN_THEMES.find((t) => t.id === DEFAULT_THEME_ID) as (typeof BUILTIN_THEMES)[number]
const colorDecls = (tokens: PanelThemeTokens) =>
  Object.entries(tokens)
    .map(([k, v]) => `${THEME_TOKENS[k as keyof PanelThemeTokens]}: ${v}`)
    .join('; ')

const DERIVED_COLORS = `
  --btn-text: var(--text); --btn-hover-text: var(--accent); --check: var(--focus);
  --selected: var(--accent-soft); --brand: var(--accent); --on-badge: #fff;
  --logo-bg: var(--surface-2); --logo-fg: #3f8fc4; /* design-system-ignore: the brand blue (ADR-0050); the painted mark keeps its own colours (ADR-0064) */ --logo-line: var(--border);
  --focus-outline: 2px solid var(--focus); --focus-ring: none;
  --scrim: color-mix(in srgb, var(--text) 40%, transparent);`
const LIGHT_TOKENS = `
  --font: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --font-size: 13px; --small: 12px; --control-size: 13px; --heading-size: 16px; --large: 16px; --title-size: 20px;
  --title-weight: 600; --heading-weight: 600; --strong-weight: 600; --button-weight: 500; --primary-weight: 500;
  --radius: 10px; --ctl-radius: 6px; --primary-radius: var(--radius-lg, 8px); --chip-radius: 999px; --ctl-h: 34px; --ctl-h-sm: 28px; --field-h: 36px;
  --content-width: 1180px; --gutter: 24px;${DERIVED_COLORS}
  --spark: oklch(from var(--primary) clamp(0.55, l, 0.62) c h); --spark-soft: oklch(from var(--primary) 0.83 calc(c * 0.6) h);
  ${colorDecls(DEFAULT_THEME.light)};
  --overlay-border: transparent;
  --shadow-popover: var(--float-shadow);
  --float-shadow: 0 10px 30px color-mix(in srgb, var(--text) 14%, transparent), 0 2px 6px color-mix(in srgb, var(--text) 6%, transparent);`
const DARK_TOKENS = `${DERIVED_COLORS}
  --scrim: rgba(0,0,0,.55); /* design-system-ignore: a dark page's dialog backdrop darkens it; the text color would wash it out */
  --spark: oklch(from var(--primary) clamp(0.7, l, 0.78) c h); --spark-soft: oklch(from var(--primary) 0.45 calc(c * 0.6) h);
  ${colorDecls(DEFAULT_THEME.dark)};
  --overlay-border: var(--border-strong);
  --shadow-popover: none;
  --float-shadow: 0 12px 32px rgba(0,0,0,.5), 0 2px 6px rgba(0,0,0,.3);` // design-system-ignore: a shadow on a dark page is black whatever the Theme

export function pageStyles(theme: ResolvedTheme = resolveTheme(undefined)): string {
  return tokenStyles(theme) + CSS
}

export function tokenStyles(theme: ResolvedTheme): string {
  const rule = (decls: string[], sel = ':root') => (decls.length ? `${sel} { ${decls.join('; ')}; }\n` : '')
  const scheme = theme.colorScheme === 'auto' ? 'light dark' : theme.colorScheme
  let css = `:root {${LIGHT_TOKENS}\n  color-scheme: ${scheme};\n}\n${rule(theme.light)}`
  if (theme.colorScheme === 'auto') {
    const sel = ':root:not([data-theme=light])'
    css += `@media (prefers-color-scheme: dark) {\n${sel} {${DARK_TOKENS}\n}\n${rule(theme.dark, sel)}}\n`
    css += `:root[data-theme=dark] {${DARK_TOKENS}\n  color-scheme: dark;\n}\n${rule(theme.dark, ':root[data-theme=dark]')}`
    css += ':root[data-theme=light] { color-scheme: light; }\n'
  } else if (theme.colorScheme === 'dark') css += `:root {${DARK_TOKENS}\n}\n${rule(theme.dark)}`
  return css
}

const CSS = `
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--bg); color: var(--text); font-family: var(--font); font-size: 13px; line-height: 1.5; font-variant-numeric: tabular-nums; }
[hidden] { display: none !important; }
.top-in, .wrap { max-width: var(--content-width); margin: 0 auto; }
.top-in { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 28px var(--gutter) 0; }
.top-in { flex-wrap: wrap; row-gap: 12px; }
.top-in > .top-actions { margin-left: auto; flex-wrap: wrap; justify-content: flex-end; }
.wrap { padding: 20px var(--gutter) 40px; }
.header-bar .top { background: var(--surface); border-bottom: 1px solid var(--border); }
.header-bar .top-in { min-height: 84px; padding: 16px var(--gutter); }
.header-bar .wrap { padding-top: 20px; }
h1, h2, h3 { margin: 0; letter-spacing: -0.01em; }
h2 { font-size: 16px; font-weight: 600; }
b, strong { font-weight: 600; }
p { margin: 0; }
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
code, .mono { font-family: var(--mono); font-size: 12px; }
.muted { color: var(--muted); }
.faint { color: var(--faint); }
.small { font-size: 12px; }
.sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.sep { color: var(--faint); margin: 0 8px; }
.brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
.brand h1 { font-size: 20px; font-weight: 600; line-height: 1.3; letter-spacing: -0.02em; }
.tagline { color: var(--muted); font-size: 13px; }
#updated { display: inline-flex; align-items: center; gap: 8px; }
#updated.is-live::before, #updated.is-stale::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--ok-bar); }
#updated.is-stale::before { background: var(--warn-bar); }
.title-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ver-pill { display: inline-flex; align-items: center; gap: 4px; padding: 0 8px; border: 1px solid var(--border); border-radius: var(--radius-pill); background: var(--surface); color: var(--muted); font-family: var(--mono); font-size: 11px; font-weight: 500; line-height: 18px; cursor: pointer; white-space: nowrap; }
.ver-pill:hover:not(:disabled), .ver-pill[aria-expanded="true"] { color: var(--on-primary); border-color: var(--primary-hover-border); background: var(--primary-hover); }
.ver-pill.has-update:hover:not(:disabled), .ver-pill.has-update[aria-expanded="true"] { color: var(--accent); border-color: var(--accent); background: var(--active); }
.ver-pill:disabled { cursor: default; }
.ver-pill:focus-visible { outline: var(--focus-outline); outline-offset: 2px; }
.ver-pill.has-update { color: var(--accent); border-color: var(--accent); background: var(--accent-soft); }
.ver-pill.has-update::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
.logo { display: inline-flex; flex: none; width: 40px; height: 40px; border-radius: var(--radius-xl); background: var(--logo-bg); box-shadow: inset 0 0 0 1px var(--logo-line); }
.logo img { display: block; width: 100%; height: 100%; padding: 4px; box-sizing: border-box; object-fit: contain; }
.top-actions { display: flex; align-items: center; gap: 8px; }
.section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
.section-head > div:first-child { min-width: 0; }
.block { margin-bottom: 24px; }
.ic { width: 15px; height: 15px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

.theme-head { margin: 12px 0 8px; color: var(--muted); font-size: 12px; }
.theme-head b { color: var(--text); font-weight: 600; }
.theme-dots { display: flex; flex-wrap: wrap; gap: 12px; margin: 0 0 20px; padding: 4px; }
.theme-dot { position: relative; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 50%; background: var(--dot); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 18%, transparent); cursor: pointer; transition: transform var(--duration-fast); }
.theme-dot:hover:not(:disabled) { transform: scale(1.08); }
.theme-dot[aria-checked=true] { outline: 2px solid var(--dot); outline-offset: 2px; cursor: default; }
.theme-dot[aria-checked=true]::after { content: "✓"; position: absolute; inset: 0; display: grid; place-items: center; color: var(--on-primary); font-size: 14px; font-weight: 600; }
.theme-dot:disabled:not([aria-checked=true]) { opacity: .6; cursor: default; }
.theme-dot:focus-visible { outline: var(--focus-outline); outline-offset: 3px; }
.theme-dot[aria-checked=true]:focus-visible { outline: 2px solid var(--focus); }
.theme-status { display: flex; align-items: center; gap: 8px; margin: 0 auto 0 0; min-width: 0; color: var(--muted); }
.theme-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin: 8px 0; }
.theme-label { font-weight: 600; }
.theme-row input[type=color] { width: 40px; height: 30px; padding: 4px; border: 1px solid var(--border-strong); border-radius: var(--radius-md); background: var(--surface); cursor: pointer; }
.theme-files { margin-top: 16px; display: grid; gap: 8px; }
.theme-file { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 0; border-top: 1px solid var(--border); }
.theme-file-name { display: flex; flex-direction: column; min-width: 0; }
.theme-bad { color: var(--fail); }
.theme-fade, .theme-fade * { transition: background-color var(--duration-base) var(--ease-out), color var(--duration-base) var(--ease-out), border-color var(--duration-base) var(--ease-out), fill var(--duration-base) var(--ease-out) !important; }
@media (prefers-reduced-motion: reduce) { .theme-fade, .theme-fade * { transition: none !important; } }
.summary[hidden], #checkup[hidden] { display: none; }
.summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); margin-bottom: 20px; overflow: hidden; }
.stat { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; min-width: 0; padding: 16px 20px; border-left: 1px solid var(--border); text-align: left; }
.stat:first-child { border-left: 0; }
.stat-text { min-width: 0; }
.stat-label { color: var(--muted); font-size: 12px; display: flex; align-items: center; gap: 8px; }
.stat-value { font-size: 20px; font-weight: 600; letter-spacing: -0.02em; line-height: 1.35; white-space: nowrap; }
.stat-sub { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.stat-btn { font: inherit; color: inherit; background: none; border: 0; border-left: 1px solid var(--border); cursor: pointer; transition: background-color var(--duration-fast); }
.stat-btn:hover { background: var(--hover); }
.stat-btn[aria-pressed=true] { background: var(--selected); color: var(--brand); }
.stat-warn .stat-value { color: var(--warn); }
.stat-ok .stat-value { color: var(--ok); }
.stat-pick { grid-column: 1 / -1; align-items: center; min-height: 56px; padding: 12px 20px; border-bottom: 1px solid var(--border); }
.stat-pick + .stat { border-left: 0; }
.stat-pick .stat-text { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 16px; }
.stat-pick .stat-value { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.stat-acct .stat-value { font-family: var(--mono); font-size: 18px; letter-spacing: 0; }
.stat-pick .stat-act { align-self: center; display: inline-flex; align-items: center; gap: 6px; font-weight: 500; }
.sk-pick { height: 24px; width: 45%; }
.label-tip { display: inline-flex; align-items: center; gap: 8px; }

.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
.search { position: relative; flex: 1 1 160px; min-width: 120px; display: block; }
.search-ic { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); color: var(--faint); pointer-events: none; }
.search .search-input { padding-left: 36px; padding-right: 36px; height: var(--ctl-h); }
.kbd { position: absolute; right: 9px; top: 50%; transform: translateY(-50%); font-family: var(--mono); font-size: 11px; line-height: 16px; color: var(--muted); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 0 4px; pointer-events: none; }
.search:focus-within .kbd, .search input:not(:placeholder-shown) ~ .kbd { display: none; }
.tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.tb-select { width: auto; height: var(--ctl-h); font-size: 13px; }
.select-wrap .ui-menu-item[data-action] { padding-left: 28px; }
.select-wrap .ui-menu-item[data-action] > svg { position: absolute; left: 8px; width: 14px; height: 14px; color: inherit; }
.seg { display: inline-flex; align-items: center; gap: 4px; height: var(--ctl-h); padding: 4px; border: 1px solid var(--border-strong); border-radius: var(--radius-md); background: var(--surface); }
.seg-btn { display: inline-flex; align-items: center; gap: 4px; height: 100%; padding: 0 12px; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--muted); font: inherit; font-size: 13px; cursor: pointer; }
.seg-btn:hover { color: var(--text); }
.seg-btn:disabled { opacity: .5; cursor: default; }
.seg-btn[aria-selected=true] { background: var(--selected); color: var(--brand); font-weight: 500; }
.pages { margin: 0 0 16px; }
.row-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.tune-confirm { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--border); padding-top: 12px; }
.pk-row { display: flex; flex-direction: column; gap: 8px; padding: 12px 0; border-top: 1px solid var(--border); }
.pk-row p { margin: 0; }
.tune-confirm ul { margin: 0; padding-left: 20px; }
.tune-undo { margin: 0; }
.tune-details { margin-top: 4px; }
.tune-details summary { cursor: pointer; color: var(--muted); font-size: 12px; }
.tune-detail { border-left: 2px solid var(--border); padding: 4px 0 4px 12px; margin: 8px 0; display: flex; flex-direction: column; gap: 4px; }
.tune-setting { display: flex; flex-direction: column; gap: 8px; border: 1px dashed var(--border-strong); border-radius: var(--radius-md); padding: 12px 12px; }
.tune-acct { display: flex; flex-direction: column; gap: 8px; margin: 20px 0; }
.tune-acct-head { display: flex; align-items: center; gap: 8px; }
.seg-btn[aria-pressed=true] { background: var(--selected); color: var(--brand); font-weight: 500; }
.seg-btn:focus-visible { outline: var(--focus-outline); outline-offset: 1px; box-shadow: var(--focus-ring); }
.acct-head { margin-bottom: 12px; justify-content: flex-start; column-gap: 16px; }
.acct-head h2 { display: flex; align-items: baseline; gap: 12px; }
#acct-count { font-weight: 400; }

.group { margin-bottom: 16px; min-width: 0; }
.group-list { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); }
.group-head { display: flex; align-items: center; gap: 12px; padding: 8px 12px 8px 8px; min-height: 48px; flex-wrap: wrap; }
.group-cards .group-head { padding: 0 0 8px; min-height: 0; }
.group-toggle { display: inline-flex; align-items: center; gap: 8px; min-width: 0; padding: 4px 8px 4px 4px; border: 0; border-radius: var(--radius-md); background: none; color: var(--text); font: inherit; cursor: pointer; }
.group-toggle:hover { background: var(--hover); }
.group-toggle:focus-visible { outline: var(--focus-outline); outline-offset: 1px; box-shadow: var(--focus-ring); }
.chev { color: var(--faint); transition: transform var(--duration-fast); }
.group-toggle[aria-expanded=true] .chev { transform: rotate(90deg); }
.group-title { font-weight: 600; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.group-count { color: var(--muted); font-size: 12px; background: var(--surface-2); border-radius: var(--radius-pill); padding: 0 8px; line-height: 20px; }
.group-meta { margin-left: auto; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; max-width: 100%; }
.pick-btn { max-width: 100%; min-width: 0; gap: 6px; }
.pick-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.pick-cmd { flex: none; }
.group-quota { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }

/* List rows: identity, one column per quota window, last used, menu; a click opens the details (model, tokens,
   Health) under them. Every column but the first has a fixed width, so the rows of all groups line up under the
   same column titles. --qn is the number of quota columns; the page sets it on #accounts. */
#accounts { --qn: 2; --q-w: 176px; --l-w: 92px; --m-w: 92px; --col-gap: 28px; --id-min: 220px; }
.row, .col-head { display: grid; grid-template-columns: minmax(var(--id-min), 1fr) minmax(0, calc(var(--qn) * var(--q-w) + (var(--qn) - 1) * var(--col-gap))) var(--l-w) var(--m-w); column-gap: var(--col-gap); align-items: center; min-width: 0; }
.row { grid-template-areas: "id quota last more" "detail detail detail detail" "notes notes notes notes"; padding: 12px 12px 12px 16px; border-top: 1px solid var(--border); transition: background-color var(--duration-fast); }
.rows .row:hover { background: color-mix(in srgb, var(--hover) 55%, transparent); }
.row:first-child { border-top: 0; }
.row:last-child { border-radius: 0 0 var(--radius-xl) var(--radius-xl); }
.row-error .ident-name .name { color: var(--fail); }
.row { position: relative; }
.att-tag { font-weight: 500; }
.att-tag .dot { width: 6px; height: 6px; }
.more-opts { display: flex; flex-direction: column; gap: 12px; }
.more-opts > summary { cursor: pointer; color: var(--muted); font-size: 13px; }
.more-opts[open] > summary { margin-bottom: 4px; }
.tune-custom > summary { cursor: pointer; color: var(--muted); font-size: 13px; margin: 4px 0; }
.ai-asks { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ai-ask { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 12px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); color: var(--text); font: inherit; text-align: left; cursor: pointer; }
.ai-ask:hover { border-color: var(--btn-hover-border); color: var(--accent); }
.ai-ask .ic { width: 14px; height: 14px; color: var(--muted); flex: none; }
.arrange-text .link-btn { margin-left: 8px; }
/* Under the bars: how old the numbers are (once that matters) and the Limit Resets the account holds. One that
   appears after the first paint fades in once (.q-new), so it does not snap. */
.q-foot { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 12px; color: var(--muted); font-size: 11px; }
.q-asof, .q-resets { display: inline-flex; align-items: center; gap: 4px; }
.q-asof .ic, .q-resets .ic { width: 11px; height: 11px; }
.q-reset-btn { height: 22px; padding: 0 8px; gap: 4px; font-size: 11px; }
.q-reset-btn .ic, .q-reset-btn .spin { width: 11px; height: 11px; }
.q-reset { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 2px 10px; min-width: 0; max-width: 100%; }
.q-reset-go { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; white-space: nowrap; }
.q-reset-go .ic, .q-reset-go .spin { width: 11px; height: 11px; }
.q-reset-in { font-size: 11px; }
.quota.is-resetting .bar > span, .rs-win.is-busy .bar > span { animation: rs-wait 1.2s var(--ease-out) infinite alternate; }
@keyframes rs-wait { from { opacity: 1; } to { opacity: .45; } }
.rs-body { gap: 12px; }
.rs-acct { font-size: 13px; }
.rs-peers { margin-top: 2px; color: var(--muted); font-size: 12px; }
.rs-wins { display: flex; flex-direction: column; gap: 10px; transition: opacity var(--duration-base) var(--ease-out); }
.rs-wins.is-reading { opacity: .6; }
.rs-win { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: baseline; column-gap: 12px; font-size: 13px; }
.rs-win-name { font-weight: 600; }
.rs-win-pct { font-variant-numeric: tabular-nums; font-weight: 600; }
.rs-win.lvl-warn .rs-win-pct { color: var(--warn); } .rs-win.lvl-fail .rs-win-pct { color: var(--fail); }
.rs-win-reset { color: var(--muted); font-size: 12px; min-width: 132px; text-align: right; }
.rs-win .bar { grid-column: 1 / -1; }
.rs-stock { display: flex; align-items: center; gap: 6px; color: var(--muted); font-size: 12px; min-height: 18px; }
.rs-stock .ic { width: 12px; height: 12px; flex: none; }
.rs-stock .spin { margin-right: 4px; }
.rs-slot { min-height: 76px; display: flex; }
.rs-msg { margin: 0; flex: 1; align-items: flex-start; line-height: 1.5; }
.rs-msg .spin { margin-top: 3px; }
.note-ok { background: var(--ok-soft, var(--surface-2)); color: var(--ok, var(--text)); }
.rs-pick { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.rs-pick-btn { width: 100%; display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-md, 8px); background: var(--surface); color: var(--text); font: inherit; text-align: left; cursor: pointer; transition: border-color var(--duration-fast) var(--ease-out), background var(--duration-fast) var(--ease-out); }
.rs-pick-btn:hover { border-color: var(--btn-hover-border); background: var(--surface-2); }
.rs-pick-btn:focus-visible { outline: var(--focus-outline); outline-offset: 2px; }
.rs-pick-main { flex: 1; min-width: 0; }
.rs-pick-sub { display: block; color: var(--muted); font-size: 12px; }
.rs-pick-go { width: 14px; height: 14px; color: var(--muted); flex: none; }
.q-new { animation: chip-in var(--duration-base) var(--ease-out); }
@media (prefers-reduced-motion: reduce) { .q-new, .quota.is-resetting .bar > span, .rs-win.is-busy .bar > span { animation: none; } .rs-wins, .rs-pick-btn { transition: none; } }
.stat-act { align-self: flex-end; color: var(--accent); font-size: 12px; white-space: nowrap; }
.next-why { margin: 0 0 12px; max-width: 280px; line-height: 1.5; }
.next-cmd { display: block; margin-top: 8px; color: var(--muted); font-size: 11px; }
.login-mark { display: inline-flex; flex: none; color: var(--muted); cursor: help; }
.login-mark .ic { width: 13px; height: 13px; }
.exp-badge { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; flex: none; max-width: 100%; }
.login-detail { flex-direction: column; gap: 8px; }
.login-detail .rd-note { margin: 0; }
.login-detail > .rd-browser { flex-direction: row; align-items: center; gap: 16px; }
.login-detail > .rd-browser > .rd-label { flex: none; width: 68px; }
.login-dirs { display: grid; grid-template-columns: minmax(120px, 1fr) auto var(--l-w) minmax(0, 1.4fr) auto auto auto auto; column-gap: 16px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); }
.login-dir { grid-column: 1 / -1; display: grid; grid-template-columns: subgrid; align-items: center; padding: 8px 8px 8px 12px; }
.login-dir > * { justify-self: start; min-width: 0; }
.login-dir + .login-dir { border-top: 1px solid var(--border); }
.login-dir .ld-name { display: flex; align-items: center; gap: 8px; min-width: 0; }
.login-dir .ld-name .name { font-weight: 600; }
.login-dir .usage { justify-content: flex-start; }
.login-dir .btn .ic { width: 13px; height: 13px; }
.login-dir .ld-links { display: inline-flex; flex-direction: column; align-items: flex-start; gap: 2px; }
.mg-body { min-height: 236px; }
.mg-list { display: flex; flex-direction: column; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); }
.mg-dup { padding: 8px 12px; }
.mg-dup + .mg-dup { border-top: 1px solid var(--border); }
.mg-dup-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mg-dup-head .name { font-weight: 600; }
.mg-dup-head .mg-go { margin-left: auto; }
.mg-dup p { margin: 4px 0 0; }
.arrange-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; padding: 8px 12px 8px 16px; border: 1px solid var(--primary-border); border-radius: var(--radius-xl); background: var(--accent-soft); color: var(--text); }
.arrange-text { display: inline-flex; align-items: center; gap: 8px; }
.arrange-text .ic { width: 14px; height: 14px; color: var(--accent); }
.arrange-actions { display: inline-flex; align-items: center; gap: 12px; }
.row.row-arrange { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 12px 8px 8px; }
.row-arrange .ident { flex: 1; }
.row-arrange.is-pinned { background: color-mix(in srgb, var(--accent-soft) 60%, transparent); }
.arrange-tools { display: inline-flex; align-items: center; gap: 4px; }
.arrange-tools .icon-btn { width: 28px; height: 28px; }
.arrange-tools .icon-btn .ic { width: 14px; height: 14px; }
.arrange-tools .pin-btn { min-width: 96px; margin-left: 8px; justify-content: center; }
.pin-btn[aria-disabled="true"] { color: var(--faint); cursor: not-allowed; }
.drag-handle { width: 20px; height: 28px; color: var(--muted); cursor: grab; }
.drag-handle:hover { color: var(--accent); }
.drag-handle .ic { width: 14px; height: 14px; }
.drag-handle:active { cursor: grabbing; }
.group-head > .drag-handle { margin-right: -8px; }
.is-dragging { opacity: .45; }
.drop-before { box-shadow: inset 0 2px 0 var(--accent); }
.drop-after { box-shadow: inset 0 -2px 0 var(--accent); }
.menu-head { padding: 8px 12px 4px; color: var(--muted); font-size: 11px; font-weight: 600; }
.row-toggle { width: 28px; height: 28px; margin: -4px -8px -4px -8px; }
.fold-hit { cursor: pointer; }
.fold-hit .row-detail { cursor: auto; }
.fold-hit:hover .row-toggle { background: var(--hover); color: var(--text); }
.row-toggle[aria-expanded=true] .chev { transform: rotate(90deg); }
.row-toggle[aria-expanded=true]:not(:hover) { background: transparent; color: var(--muted); }
.fold-hit:hover .row-toggle[aria-expanded=true] { background: var(--hover); color: var(--text); }
/* The details under a row's name (a Same Login's after a dashed line). Their left edge is the name's: the open arrow (--ctl-h-sm,
   less its 16px of negative margins), 12px, the 26px mark, 12px and the pin's 20px. */
.row-detail { grid-area: detail; display: flex; flex-wrap: wrap; gap: 12px 36px; margin: 12px 0 4px calc(var(--ctl-h-sm) + 54px); padding-top: 12px; border-top: 1px dashed var(--border); cursor: default; }
.rd-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
/* An open account's details sit in one bordered panel under the name: four cells side by side (how it runs, its web
   sign-in, tokens, health), each a label above its value, with the same widths in every row. Without browser
   sign-ins (rd-nobr) there are three. Medium and narrow widths make it two by two; phones put one detail on each line,
   its label in front. */
.row-detail:not(.login-detail) { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, .7fr); grid-template-areas: "run br use hl"; gap: 0; align-items: stretch; margin-bottom: 4px; padding: 0; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-2); }
.row-detail.rd-nobr:not(.login-detail) { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, .7fr); grid-template-areas: "run use hl"; }
.row-detail:not(.login-detail) > .rd-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; padding: 12px 16px; }
.row-detail > .rd-run { grid-area: run; } .row-detail > .rd-browser { grid-area: br; }
.row-detail > .rd-usage { grid-area: use; } .row-detail > .rd-health { grid-area: hl; }
.row-detail:not(.login-detail) > .rd-item:not(.rd-run) { border-left: 1px solid var(--border); }
.row-detail .rd-val, .row-detail:not(.login-detail) .br-line { min-width: 0; min-height: 22px; display: flex; align-items: center; gap: 4px 12px; }
.row-detail:not(.login-detail) .br-line { flex-wrap: nowrap; }
.row-detail:not(.login-detail) .br-line > * { flex: none; }
.row-detail:not(.login-detail) .br-btn { flex: 0 1 auto; }
.rd-none { color: var(--faint); }
.row-detail .usage { gap: 12px; }
.row-detail .u-text { flex-direction: row; align-items: baseline; gap: 8px; }
.row-detail .spark { height: 18px; }
:where(:root[data-width=medium], :root[data-width=narrow]) .row-detail:not(.login-detail) { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-areas: "run br" "use hl"; }
:where(:root[data-width=medium], :root[data-width=narrow]) .row-detail.rd-nobr:not(.login-detail) { grid-template-areas: "run run" "use hl"; }
:where(:root[data-width=medium], :root[data-width=narrow]) .row-detail:not(.login-detail) > :is(.rd-usage, .rd-health) { border-top: 1px solid var(--border); }
:where(:root[data-width=medium], :root[data-width=narrow]) .row-detail:not(.login-detail) > .rd-usage { border-left: 0; }
:where(:root[data-width=phone]) .row-detail:not(.login-detail) { grid-template-columns: minmax(0, 1fr); grid-template-areas: "run" "br" "use" "hl"; }
:where(:root[data-width=phone]) .row-detail.rd-nobr:not(.login-detail) { grid-template-areas: "run" "use" "hl"; }
:where(:root[data-width=phone]) .row-detail:not(.login-detail) > .rd-item { flex-direction: row; align-items: center; gap: 12px; padding: 8px 12px; }
:where(:root[data-width=phone]) .row-detail:not(.login-detail) > .rd-item:not(.rd-run) { border-left: 0; border-top: 1px solid var(--border); }
:where(:root[data-width=phone]) .row-detail:not(.login-detail) > .rd-item > .rd-label { flex: none; width: 96px; }
:where(:root[data-width=phone]) .row-detail:not(.login-detail) > .rd-item > :not(.rd-label) { flex: 1; }
:where(:root[data-width=phone]) .row-detail:not(.login-detail) .br-line { flex-wrap: wrap; }
:where(:root[data-width=phone]) .row-detail:not(.login-detail) .usage { flex-wrap: wrap; row-gap: 4px; }
.rd-label { color: var(--faint); font-size: 12px; font-weight: 600; white-space: nowrap; }
.rd-note { color: var(--muted); font-size: 12px; }
.row-detail .ident-sub { margin-top: 0; }
.att-dot { flex: none; }
.col-head { position: sticky; top: 0; z-index: 2; padding: 8px 12px 8px 16px; border-top: 1px solid var(--border); background: var(--surface); color: var(--faint); font-size: 12px; font-weight: 600; line-height: 1.3; white-space: nowrap; }
.col-head > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.col-head .quota > span { overflow: hidden; text-overflow: ellipsis; }
.ident { grid-area: id; display: flex; align-items: center; gap: 12px; min-width: 0; }
.ident-text { min-width: 0; flex: 1; position: relative; padding-left: 20px; overflow: hidden; }
.ident-text .pin-slot, .ident-text .pin-mark { position: absolute; left: 0; top: 2px; margin: 0; }
.ident-name { display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; row-gap: 4px; }
.ident-name .name { font-weight: 600; font-size: 13px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.ident-status { flex: 0 0 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.ident-status .tag { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.ident-name .alias { color: var(--muted); font-family: var(--mono); font-size: 12px; white-space: nowrap; }
.ident-name .aliases { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-family: var(--mono); font-size: 12px; }
.ident-name .aliases .alias + .alias { margin-left: 8px; }
.ident-email { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 0; }
.email-btn, .model-btn { all: unset; cursor: pointer; border-radius: var(--radius-sm); }
.model-btn:hover { color: var(--text); text-decoration: underline dotted; }
.model-btn:focus-visible { outline: var(--focus-outline); outline-offset: 2px; }
.model-set { color: var(--accent); }
.md-now { display: flex; flex-direction: column; gap: 4px; }
.br-line { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; min-width: 0; }
.br-acts { display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
.br-list { list-style: none; margin: 0 0 12px; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.br-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 12px; border: 1px solid var(--border); border-radius: var(--radius-md); }
.email-btn:hover { color: var(--text); text-decoration: underline dotted; }
.ident-email .email-btn { display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; vertical-align: bottom; }
.email-btn:focus-visible { outline: var(--focus-outline); outline-offset: 2px; }
.br-btn { display: inline-flex; align-items: center; gap: 4px; color: var(--muted); font-size: 12px; max-width: 100%; min-width: 0; }
.br-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.br-btn:hover { color: var(--text); text-decoration: underline dotted; }
.br-ico { width: 12px; height: 12px; flex: none; }
.ident-email + .ident-sub { color: var(--faint); margin-top: 0; }
.tools .tb-icon { width: var(--ctl-h); height: var(--ctl-h); border-color: var(--border-strong); background: var(--surface); }
.tools .tb-icon:hover { background: var(--hover); }
.tools .tb-icon[aria-pressed=true] { background: var(--selected); color: var(--brand); }
.display-panel { display: flex; flex-direction: column; gap: 12px; min-width: 240px; }
.dp-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.dp-label { color: var(--muted); font-size: 12px; }
.dp-check { justify-content: flex-start; gap: 8px; cursor: pointer; font-size: 12px; }
.ident-sub { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 0; }
.plan { text-transform: capitalize; }
.row > .quota { grid-area: quota; }
.row > .last { grid-area: last; }
.ident-meta { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.ident-meta > :first-child { min-width: 0; }
.last-inline { display: none; }
.row > .row-end { grid-area: more; display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
.row-run { width: 28px; height: 28px; color: var(--muted); }
.row-run .ic { width: 15px; height: 15px; }
.row-run:hover { color: var(--accent); }
.row-run.is-off, .row-run.is-off:hover { color: var(--faint); background: transparent; cursor: not-allowed; }
.row-desk.is-open { color: var(--accent); }
.card-head > .row-end { display: flex; align-items: center; gap: 4px; margin-left: auto; }
.pin-mark { display: inline-flex; flex: none; margin-right: -4px; color: var(--faint); }
.pin-mark .ic { width: 12px; height: 12px; }
/* The pin before the name (spec §3.27): always there when pinned; a fainter one on hover or focus in the row
   otherwise. The slot keeps its width either way, so the name never moves. */
.pin-slot { display: inline-grid; place-items: center; flex: none; width: 16px; height: 16px; margin: 0 -4px 0 -4px; padding: 0; border: 0; border-radius: var(--radius-sm); background: none; color: var(--faint); cursor: pointer; opacity: 0; }
.pin-slot .ic { width: 12px; height: 12px; }
.pin-slot.is-on { opacity: 1; }
.row:hover .pin-slot:not(.is-on), .row:focus-within .pin-slot:not(.is-on), .card:hover .pin-slot:not(.is-on), .card:focus-within .pin-slot:not(.is-on) { opacity: .5; }
.pin-slot:hover, .pin-slot:focus-visible { opacity: 1 !important; color: var(--accent); background: var(--hover); outline: none; }
.ctx-anchor { position: fixed; width: 0; height: 0; pointer-events: none; }
.row-notes { grid-area: notes; display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }

/* Quota meters: percent and countdown over a bar colored by level (core/quota-levels.ts: warn at 60%, fail at 85% used;
   long windows warn at 85%, fail at 95%). */
.quota { display: grid; grid-template-columns: repeat(var(--qr, var(--qn)), minmax(0, 1fr)); column-gap: var(--col-gap); row-gap: 4px; min-width: 0; }
.row > .quota { grid-template-columns: repeat(var(--qn), minmax(0, 1fr)); }
.meter { min-width: 0; }
.meter-stack { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.ms-head { color: var(--muted); font-size: 12px; font-weight: 600; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.m-win { color: var(--muted); font-size: 11px; font-weight: 600; min-width: 18px; font-variant-numeric: tabular-nums; }
.meter-sub .m-top { gap: 2px 6px; }
.meter-sub .m-pct { font-size: 12px; }
.meter-sub .m-reset { font-size: 11px; }
.meter-sub .bar { height: 4px; margin-top: 3px; }
.m-top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; font-size: 12px; line-height: 1.35; white-space: nowrap; min-width: 0; }
.m-label { color: var(--muted); font-weight: 600; }
.m-pct { font-weight: 600; font-size: 13px; font-variant-numeric: tabular-nums; }
.m-unit { color: var(--faint); font-weight: 400; font-size: 12px; }
.m-reset { margin-left: auto; color: var(--faint); font-size: 12px; font-variant-numeric: tabular-nums; }
.m-passed { color: var(--muted); }
.m-none { color: var(--faint); }
.bar { height: 6px; border-radius: var(--radius-pill); background: var(--track); overflow: hidden; margin-top: 4px; }
.bar > span { display: block; height: 100%; min-width: 0; border-radius: inherit; background: var(--ok-bar); transition: width var(--duration-slow) var(--ease-out); }
.lvl-warn .bar > span { background: var(--warn-bar); } .lvl-warn .m-pct { color: var(--warn); }
.lvl-fail .bar > span { background: var(--fail-bar); } .lvl-fail .m-pct { color: var(--fail); }
.lvl-reset .m-pct { color: var(--muted); }
.q-note { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--muted); font-size: 12px; }
.link-btn { padding: 0; border: 0; background: none; color: var(--accent); font: inherit; font-weight: 600; cursor: pointer; }
.link-btn.small { font-size: 12px; }
.link-btn:hover:not(:disabled) { text-decoration: underline; }
.link-btn:disabled { color: var(--faint); cursor: not-allowed; }
.foot .link-btn { color: inherit; font-weight: inherit; }
.update-btn { border-color: var(--accent); color: var(--accent); }
.link-btn:focus-visible { outline: var(--focus-outline); outline-offset: 2px; border-radius: var(--radius-sm); }

/* Usage: total over cache hits, with the 7 day bars beside both lines. In the wide list the bars sit at the column's
   right edge, so they line up down the column whatever the totals. */
.usage { display: flex; align-items: center; gap: 12px; min-width: 0; }
.rows .usage { justify-content: space-between; }
.u-text { display: flex; flex-direction: column; gap: 0; min-width: 0; }
.u-num { font-weight: 600; font-size: 13px; line-height: 1.3; white-space: nowrap; font-variant-numeric: tabular-nums; }
.u-unit { color: var(--faint); font-weight: 400; font-size: 12px; }
.rows .u-unit { display: none; }
.u-sub, .u-note { color: var(--faint); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.u-note { font-size: 12px; color: var(--muted); white-space: normal; }
.spark { display: inline-flex; align-items: flex-end; gap: 4px; height: 26px; flex: none; }
.spark i { display: flex; align-items: flex-end; width: 5px; height: 100%; }
.spark b { display: block; width: 100%; min-height: 4px; border-radius: var(--radius-sm); background: color-mix(in srgb, var(--accent) 32%, var(--surface)); transition: background-color var(--duration-fast); }
.spark i.zero b { height: 2px; min-height: 0; background: color-mix(in srgb, var(--faint) 30%, transparent); }
.spark i.today b { background: var(--accent); }
.spark i:not(.zero):hover b { background: color-mix(in srgb, var(--accent) 70%, var(--surface)); }
.spark i.today:hover b { background: var(--accent); }
/* Where relative colors work, both shades keep the accent's hue at a set lightness and a floor on chroma, so a dark or
   muted accent still gives a clear light tint for past days and a vivid bar for today. */
@supports (color: oklch(from red l c h)) {
  .spark b { background: var(--spark-soft); }
  .spark i.today:not(.zero) b, .spark i:not(.zero):hover b { background: var(--spark); }
}
.spark-lg { height: 36px; gap: 4px; }
.spark-lg i { width: 7px; }
.spark-lg b { border-radius: var(--radius-sm); }
.last { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.health { font-size: 12px; line-height: 20px; padding: 0 8px 0 8px; gap: 4px; max-width: 100%; }
.health .dot { width: 6px; height: 6px; }

.rows .m-label, .rows .m-unit, .rows .ms-head { display: none; }

.badge { flex: none; display: inline-grid; place-items: center; width: 34px; height: 34px; border-radius: var(--radius-xl); color: var(--on-badge); font-weight: 600; font-size: 12px; letter-spacing: .02em; }
.badge-logo { background: var(--surface-2); border: 1px solid var(--border); color: var(--text); }
.badge svg { display: block; width: 20px; height: 20px; fill: currentColor; }
.badge-sm { width: 26px; height: 26px; border-radius: var(--radius-md); font-size: 11px; }
.badge-sm svg { width: 16px; height: 16px; }
.badge svg.ic { fill: none; stroke: currentColor; }
.badge-xs { width: 16px; height: 16px; border-radius: var(--radius-sm); border: 0; background: none; }
.badge-xs svg { width: 13px; height: 13px; }
.chip { display: inline-flex; align-items: center; gap: 4px; padding: 0 8px; border-radius: var(--radius-pill); background: var(--surface-2); border: 1px solid var(--border); color: var(--muted); font: inherit; font-size: 12px; line-height: 20px; white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.chip-sm { font-size: 11px; line-height: 16px; padding: 0 8px; }
.chip-btn { cursor: pointer; transition: filter var(--duration-fast), border-color var(--duration-fast); }
.chip-btn:hover { border-color: var(--border-strong); filter: brightness(.97); }
.chip-btn:focus-visible { outline: var(--focus-outline); outline-offset: 2px; box-shadow: var(--focus-ring); }
.chip-accent { background: var(--accent-soft); border-color: transparent; color: var(--accent); }
.chip-ok { background: var(--ok-soft); border-color: transparent; color: var(--ok); }
.chip-warn { background: var(--warn-soft); border-color: transparent; color: var(--warn); }
.chip-fail { background: var(--fail-soft); border-color: transparent; color: var(--fail); }
.chip .badge-xs { margin-left: -4px; }
.tag { display: inline-flex; align-items: center; gap: 4px; height: 18px; padding: 0 8px; border: 0; border-radius: var(--radius-sm); background: var(--surface-2); color: var(--muted); font: inherit; font-size: 11px; font-weight: 600; line-height: 1; white-space: nowrap; }
.tag-alias { font-family: var(--mono); font-weight: 400; }
.tag-warn { background: var(--warn-soft); color: var(--warn); }
.tag-fail { background: var(--fail-soft); color: var(--fail); }
.tag-ok { background: var(--ok-soft); color: var(--ok); }
.tag .dot { width: 6px; height: 6px; }
.tag-btn { cursor: pointer; transition: filter var(--duration-fast); }
.tag-btn:hover { filter: brightness(.96); }
.tag-btn:focus-visible { outline: var(--focus-outline); outline-offset: 2px; }
.group-wait { display: inline-flex; align-items: center; gap: 8px; color: var(--muted); font-size: 12px; }
.pulse { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); flex: none; animation: pulse 1.4s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .3; } }
.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--faint); flex: none; }
.dot-ok { background: var(--ok-bar); } .dot-fail { background: var(--fail-bar); } .dot-warn { background: var(--warn-bar); }
.title-logo { display: flex; align-items: center; gap: 8px; min-width: 0; }

.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; }
.panel, .card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); }
.panel { padding: 20px; }
/* A card (spec §3.27, 2026-10-20): one left edge for everything. The head is the mark, the name and the menu; under it
   who it is and when it was last used, how it runs, its quota (label and percent, bar, reset, one under the other, so
   two windows line up), its Chrome sign-in as one line, and a foot with tokens and the row's own buttons. */
.card { padding: 20px; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.m-short { display: none; }
.card .m-full { display: none; } .card .m-short { display: inline; }
.card .ident-sub { font-size: 12px; color: var(--faint); }
.card-error { border-color: var(--fail); }
.card-head { position: relative; display: flex; align-items: center; gap: 8px; min-width: 0; }
/* A card's pin is a small badge on the corner of its mark, so it belongs to the account and the name keeps its place
   on every card, pinned or not. Unpinned, it shows only while the card is hovered, as a way to pin it. */
.card-head .pin-slot, .card-head .pin-mark { position: absolute; left: 17px; top: -6px; z-index: 1; display: inline-grid; place-items: center; width: 16px; height: 16px; margin: 0; border-radius: 50%; background: var(--surface); box-shadow: 0 0 0 1px var(--border-strong); color: var(--muted); }
.card-head .pin-slot .ic, .card-head .pin-mark .ic { width: 11px; height: 11px; }
.card-head .pin-slot.is-on, .card-head .pin-mark { color: var(--accent); background: var(--accent-soft); box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 55%, var(--surface)); }
.card-head .pin-slot:hover, .card-head .pin-slot:focus-visible { background: var(--accent-soft); color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.card-head > .ident-name { flex: 1; min-width: 0; flex-wrap: nowrap; }
.card-head .ident-status { flex: none; max-width: 100%; }
.card-head > .row-end { margin-left: auto; }
.card-id { display: flex; flex-direction: column; gap: 4px; margin-top: -8px; min-width: 0; }
.card-dirs { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 4px; color: var(--muted); font-size: 12px; }
.card-dirs .tag-dir { gap: 8px; color: var(--text); }
.card-dirs .tag-dir .alias { color: var(--muted); font-family: var(--mono); font-weight: 400; }
.card .last-inline { display: flex; flex: none; gap: 8px; color: var(--muted); font-size: 12px; white-space: nowrap; margin-top: 0; }
.card .last-inline::before { content: "·"; color: var(--faint); }
.card .quota { gap: 12px 24px; }
.card .meter { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: baseline; column-gap: 8px; row-gap: 4px; }
.card .m-top { display: contents; }
.card .m-label, .card .m-win { grid-area: 1 / 1; white-space: nowrap; }
.card .m-pct { grid-area: 1 / 2; white-space: nowrap; }
.card .bar { grid-area: 2 / 1 / 3 / 3; height: 6px; }
.card .meter-sub .bar { height: 4px; }
.card .m-reset { grid-area: 3 / 1 / 4 / 3; margin-left: 0; }
.card .m-none { grid-area: 1 / 2; }
.card-br { display: flex; align-items: center; gap: 8px; min-width: 0; }
.card-br > .br-btn { flex: 0 1 auto; color: var(--accent); }
.card-br > :not(.br-btn) { flex: none; }
.br-none { display: inline-flex; align-items: center; gap: 4px; color: var(--faint); font-size: 12px; }
.card-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; border-top: 1px solid var(--border); padding-top: 16px; margin-top: auto; min-width: 0; }
.card-side { display: flex; align-items: center; gap: 4px; flex: none; }
.card .row-notes { margin: 0; }

/* Buttons: .btn is the secondary (outlined) variant; .btn-primary is the one main action of a block; .btn-ghost is a
   quiet action such as Close. Two sizes: default (--ctl-h) for block actions, .btn-sm (--ctl-h-sm) inside cards, notes
   and banners. .icon-btn is a square ghost button for icons. */
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: var(--ctl-h); padding: 0 16px; border-radius: var(--radius-md); border: 1px solid var(--border-strong); background: var(--surface); color: var(--btn-text); font: inherit; font-size: 13px; font-weight: 500; line-height: 1; cursor: pointer; white-space: nowrap; text-decoration: none; user-select: none; transition: background-color var(--duration-fast), border-color var(--duration-fast), color var(--duration-fast); }
a.btn:hover { text-decoration: none; }
.btn:hover:not(:disabled) { background: var(--hover); border-color: var(--btn-hover-border); color: var(--btn-hover-text); }
.btn:active:not(:disabled) { background: var(--active); }
.btn-primary { background: var(--primary); border-color: var(--primary-border); color: var(--on-primary); font-weight: 500; border-radius: var(--primary-radius, var(--radius-lg, 8px)); }
.btn-primary:hover:not(:disabled) { background: var(--primary-hover); border-color: var(--primary-hover-border); color: var(--on-primary); }
.btn-primary:active:not(:disabled) { background: var(--primary-active); border-color: var(--primary-hover-border); }
.btn-ghost { border-color: transparent; background: transparent; color: var(--muted); }
.btn-ghost:hover:not(:disabled) { border-color: transparent; color: var(--text); }
.btn-sm { height: var(--ctl-h-sm); padding: 0 12px; font-size: 12px; }
.btn svg { width: 15px; height: 15px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.btn:disabled { background: var(--surface-2); border-color: var(--border); color: var(--faint); cursor: not-allowed; }
.btn-ghost:disabled { background: transparent; border-color: transparent; }
.btn-danger { border-color: var(--fail); color: var(--fail); }
.btn-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--fail) 10%, transparent); border-color: var(--fail); color: var(--fail); }
.menu-item-danger:not(:disabled) { color: var(--fail); }
.menu-item-danger:not(:disabled):hover, .menu-item-danger:not(:disabled):focus-visible { background: color-mix(in srgb, var(--fail) 10%, transparent); color: var(--fail); }
.rm-list { display: flex; flex-direction: column; gap: 6px; margin: 10px 0; }
.rm-row { display: flex; gap: 10px; align-items: baseline; font-size: 13px; }
.rm-k { color: var(--muted); flex: 0 0 auto; }
.btn[aria-busy=true]:disabled { cursor: progress; color: var(--muted); }
.btn-primary[aria-busy=true]:disabled { background: var(--primary); border-color: var(--primary-border); color: var(--on-primary); opacity: .85; }
.is-spinning svg { animation: spin .8s linear infinite; }
.icon-btn { display: inline-grid; place-items: center; width: var(--ctl-h-sm); height: var(--ctl-h-sm); padding: 0; border: 1px solid transparent; border-radius: var(--radius-md); background: transparent; color: var(--muted); cursor: pointer; font: inherit; }
.icon-btn:hover:not(:disabled), .icon-btn[aria-expanded=true] { background: var(--hover); color: var(--text); }
.more .ic { stroke-width: 3.2; width: 17px; height: 17px; }
.icon-btn:disabled { color: var(--faint); cursor: not-allowed; }
.top-actions .icon-btn { width: var(--ctl-h); height: var(--ctl-h); border-color: var(--border-strong); background: var(--surface); }
.top-actions .icon-btn:hover { background: var(--hover); }
.repo-link svg { width: 17px; height: 17px; fill: currentColor; }
.btn:focus-visible, .icon-btn:focus-visible, input:focus-visible, :where(.select-btn):focus-visible, a:focus-visible, .stat-btn:focus-visible { outline: var(--focus-outline); outline-offset: 2px; box-shadow: var(--focus-ring); }
.btn:focus-visible { border-color: var(--focus); }
.note a, .banner a { color: inherit; text-decoration: underline; text-underline-offset: 2px; font-weight: 600; }

.note { background: var(--surface-2); border-radius: var(--radius-sm); padding: 8px 12px; font-size: 13px; color: var(--muted); display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; }
.note b { color: inherit; }
.note-read .read-why { overflow-wrap: anywhere; }
.note-fail { background: var(--fail-soft); color: var(--fail); }
.note-warn { background: var(--warn-soft); color: var(--warn); }
.note-line { flex-basis: 100%; min-width: 0; overflow-wrap: anywhere; }
.note-cmd { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.error-note { justify-content: space-between; gap: 12px; }
.error-note > span { min-width: 0; overflow-wrap: anywhere; }
.error-note > .note-sub { flex-basis: 100%; color: var(--text); }
.banner { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 12px 16px; border-radius: var(--radius-lg); margin-bottom: 12px; border: 1px solid var(--border); background: var(--surface); }
.banner > div { min-width: 0; }
.banner > div:not(.banner-actions) { flex: 1 1 260px; }
.banner-quiet { padding: 8px 16px; background: transparent; border-style: dashed; }
.banner-fail { background: var(--fail-soft); border-color: transparent; color: var(--fail); }
.banner-warn { background: var(--warn-soft); border-color: transparent; color: var(--warn); }
.banner ul { margin: 8px 0 0; padding-left: 20px; }
.net-countries { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0 4px; }
.net-cty { display: inline-flex; align-items: center; gap: 4px; height: var(--ctl-h-sm); padding: 0 12px; border: 1px solid var(--border-strong); border-radius: var(--radius-pill); background: var(--surface); color: var(--text); font: inherit; font-size: 13px; cursor: pointer; transition: background-color var(--duration-fast) var(--ease-out), border-color var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out); }
.net-cty:hover { background: var(--hover); }
.net-cty[aria-pressed=true] { background: var(--selected); border-color: transparent; color: var(--brand); font-weight: 500; }
.net-cty .chip { margin-left: 4px; }
@media (prefers-reduced-motion: reduce) { .net-cty { transition: none; } }
.rc-list { list-style: none; margin: 12px 0; padding: 0; display: grid; gap: 8px; }
.rc-row { padding: 8px 12px; border: 1px solid var(--border); border-radius: var(--radius-lg); display: grid; gap: 4px; }
.rc-row code { word-break: break-all; }
.banner-actions { display: flex; flex-wrap: wrap; gap: 8px; flex: 0 1 auto; }
.hp-rules { list-style: none; margin: 0; padding: 0; counter-reset: hp-rule; display: flex; flex-direction: column; }
.hp-rules > li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 16px; padding: 12px 0; border-bottom: 1px solid var(--border); }
.hp-rules > li:last-child { border-bottom: 0; }
.hp-rule-text::before { counter-increment: hp-rule; content: counter(hp-rule) '. '; color: var(--muted); font-variant-numeric: tabular-nums; }
.hp-rule-ctl { display: flex; align-items: center; gap: 8px; justify-self: end; }
.hp-rule-ctl:empty { display: none; }
.hp-rule-below { grid-column: 1 / -1; margin-top: 8px; }
.hp-rule-sub { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.hp-rules .seg { height: var(--ctl-h-sm); }
.hp-rules .seg-btn[aria-pressed=true] { background: var(--selected); color: var(--brand); }
.hp-on-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.hp-on-row > p { margin: 0; }
.hp-ai-order { margin: 0; }
.hp-ai-order li .title-logo { min-width: 150px; }
.ah-cross { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 8px 12px; }
.ah-fam > summary { cursor: pointer; }
.hp-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.hp-steps li { display: flex; gap: 8px; }
.hp-steps li::before { content: '•'; color: var(--muted); }
.hp-steps li > div { flex: 1; min-width: 0; }
.hp-rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.hp-rows li { display: grid; grid-template-columns: minmax(0, 16rem) 7rem minmax(0, 1fr); align-items: center; column-gap: 16px; padding: 8px 0; border-bottom: 1px solid var(--border); }
.hp-rows li:last-child { border-bottom: 0; }
.hp-rows .num { font-variant-numeric: tabular-nums; }
.hp-rows li > .num { text-align: end; }
.hp-recent li { grid-template-columns: minmax(0, 1fr) max-content minmax(0, 12rem); }
.hp-recent li > .num { white-space: nowrap; }
#handoff-page > * + * { margin-top: 12px; }
#handoff-page > h3 { margin-top: 28px; }
#handoff-page > h3 + * { margin-top: 8px; }
:where(:root[data-width=narrow], :root[data-width=phone]) {
  .hp-rows li { grid-template-columns: minmax(0, 1fr) auto; row-gap: 4px; }
  .hp-rows li > :last-child { grid-column: 1 / -1; }
  .hp-rules > li { grid-template-columns: minmax(0, 1fr); row-gap: 8px; }
  .hp-rule-ctl { justify-self: start; }
  .hp-rule-sub { justify-content: flex-start; }
  .hp-rows li > .num { text-align: start; }
}
#sessions-page > * + * { margin-top: 12px; }
.sess-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; column-gap: 12px; padding: 12px 12px 12px 16px; border-top: 1px solid var(--border); transition: background-color var(--duration-fast); }
.sess-row:first-child { border-top: 0; border-radius: var(--radius-xl) var(--radius-xl) 0 0; }
.sess-row:last-child { border-radius: 0 0 var(--radius-xl) var(--radius-xl); }
.sess-row:only-child { border-radius: var(--radius-xl); }
.sess-needs-you { background: var(--warn-soft); }
.sess-main { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.sess-label { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.sess-label > * { flex: none; }
.sess-title { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sess-id { color: var(--muted); }
.sess-said { margin: 0; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.sess-unread .sess-title { font-weight: 600; }
.sess-sub { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; min-width: 0; }
.sess-status { display: inline-flex; align-items: center; gap: 8px; }
.sess-needs-you .sess-status { color: var(--warn); font-weight: 600; }
.sess-needs-you .sess-dot { background: var(--warn-bar); box-shadow: 0 0 0 3px color-mix(in srgb, var(--warn-bar) 25%, transparent); }
.sess-busy .sess-dot { box-sizing: border-box; width: 10px; height: 10px; background: transparent; border: 1.5px solid var(--border-strong); border-top-color: var(--muted); animation: spin 1.1s linear infinite; }
.sess-unread .sess-dot { width: 9px; height: 9px; background: var(--accent); }
.sess-fresh { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
/* ADR-0174: how far a hand-over got, under its row, or above the list when the row is gone. */
.sess-over { grid-column: 2 / -1; display: grid; grid-template-rows: 1fr; min-width: 0; }
.over-in { min-height: 0; min-width: 0; overflow: hidden; margin: 0 -4px -4px; padding: 0 4px 4px; }
.over-body { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; margin-top: 8px; }
.over-body.note { gap: 8px 12px; }
.over-say { min-width: 0; overflow-wrap: anywhere; }
.over-body.note .over-say { flex: 1 1 260px; }
.over-title { color: var(--text); }
.sess-over.is-new { animation: over-in var(--duration-base) var(--ease-out); }
.sess-over.is-leaving { animation: over-out var(--duration-base) var(--ease-out) forwards; pointer-events: none; }
@keyframes over-in { from { grid-template-rows: 0fr; opacity: 0; } }
@keyframes over-out { to { grid-template-rows: 0fr; opacity: 0; } }
.over-spin { flex: none; box-sizing: border-box; width: 12px; height: 12px; border-radius: 50%; border: 1.5px solid var(--border-strong); border-top-color: var(--accent); animation: spin 1.1s linear infinite; }
.over-what { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.over-list { display: flex; flex-direction: column; gap: 2px; margin: 0 -8px; }
.over-opt { display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto; align-items: center; gap: 12px; min-height: 48px; padding: 4px 8px; border-radius: var(--radius-md); cursor: pointer; transition: background-color var(--duration-fast); }
.over-opt input { margin: 0; accent-color: var(--primary); }
.over-opt input:focus-visible { outline: none; box-shadow: none; }
.over-opt:hover { background: var(--hover); }
.over-opt:has(input:checked) { background: var(--selected); }
.over-opt:has(input:focus-visible) { outline: var(--focus-outline); outline-offset: -2px; }
.over-opt.is-off { cursor: not-allowed; opacity: .6; }
.over-opt.is-off:hover, .over-opt:has(.sk):hover { background: none; }
.over-opt .fam-title { font-size: 13px; }
.over-room { width: 96px; text-align: right; color: var(--muted); font-variant-numeric: tabular-nums; }
.over-room .bar { display: block; }
.over-opt > .sk-title { grid-column: 3; width: 45%; }
.over-more { align-self: flex-start; }
.over-notes { position: sticky; bottom: -16px; display: flex; flex-direction: column; gap: 8px; margin-bottom: -16px; padding: 4px 0 16px; background: var(--surface); }
.over-note { display: block; }
.over-note p + p { margin-top: 4px; }
.sess-next { max-width: min(100%, 420px); }
.sess-next-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sess-next.is-needs { background: var(--warn-soft); border-color: var(--warn-bar); color: var(--warn); }
.sess-unknown .sess-dot { background: transparent; border: 1px solid var(--faint); }
.sess-cwd { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sess-guessed, .sess-from { cursor: help; }
.sess-run { flex: 0 1 auto; min-width: 0; max-width: 24em; }
.sess-run-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.sess-run-more { flex: none; font-weight: 600; }
.sess-age { white-space: nowrap; }
.sess-actions { display: flex; align-items: center; gap: 4px; }
.sess-copy { min-width: 8.5em; justify-content: center; transition: background-color var(--duration-fast), border-color var(--duration-fast), color var(--duration-fast); }
.sess-copy.is-copied { background: var(--ok-soft); border-color: transparent; color: var(--ok); }
.sess-copy .ic { width: 14px; height: 14px; }
.sess-copy-text { display: block; width: 100%; box-sizing: border-box; margin-top: 8px; padding: 8px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-2); color: var(--text); resize: none; }
.pop-sess-copy { width: min(440px, calc(100vw - 16px)); }
.sess-send .ic { width: 14px; height: 14px; }
.sess-msg { flex: none; animation: chip-in var(--duration-base) var(--ease-out); }
.sess-msg-paste { display: inline-flex; align-items: center; gap: 4px; border: 0; font: inherit; cursor: pointer; }
.sess-msg-paste .ic { width: 11px; height: 11px; transform: rotate(90deg); }
.sess-msg-paste:hover { filter: brightness(.96); }
@keyframes chip-in { from { opacity: 0; } to { opacity: 1; } }
.sess-row.flash { animation: flash-row var(--duration-slow) var(--ease-in) backwards; animation-delay: 2.2s; }
.seg-badge { display: inline-grid; place-items: center; min-width: 16px; height: 16px; margin-left: 8px; padding: 0 4px; border-radius: var(--radius-lg); background: var(--warn-soft); color: var(--warn); font-size: 11px; font-weight: 600; line-height: 1; animation: chip-in var(--duration-base) var(--ease-out); }
.send-go { min-width: 8.5em; justify-content: center; }
.popover.pop-sess-paste { width: min(420px, calc(100vw - 24px)); }
.pop-actions { display: flex; justify-content: flex-end; }
.note-ok { background: var(--ok-soft); color: var(--ok); }
.note-ok .ic { flex: none; width: 16px; height: 16px; }
.send-line { display: grid; gap: 8px; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-2); }
.send-line-text { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; color: var(--text); }
.send-line-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.ah-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: end; }
.tune-model { border: 1px solid var(--border); border-radius: var(--radius-md); padding: 12px 12px; display: flex; flex-direction: column; gap: 8px; }
.tune-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.tune-vals { display: flex; gap: 24px; }
.tune-num { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
.tune-best { color: var(--ok); }
.ah-fam { border: 1px solid var(--border); border-radius: var(--radius-md); padding: 12px 12px; display: flex; flex-direction: column; gap: 8px; }
.ah-fam-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ah-order { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ah-order li { display: flex; align-items: center; gap: 8px; }
.ah-order li .mono { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.ah-add { display: flex; gap: 8px; }
.ah-steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; }
.disabled-why { color: var(--muted); font-size: 12px; margin-top: 12px; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
.spin { display: inline-block; width: 14px; height: 14px; border-radius: 50%; background: conic-gradient(from 0deg, transparent 0 8%, color-mix(in srgb, currentColor 18%, transparent) 30%, currentColor); -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 1.75px), black calc(100% - 1.5px)); mask: radial-gradient(farthest-side, transparent calc(100% - 1.75px), black calc(100% - 1.5px)); animation: spin .75s linear infinite; vertical-align: -2px; flex: none; } /* the mask only reads alpha: black is fully opaque, not a paint color */
@keyframes spin { to { transform: rotate(360deg); } }
.copy { display: flex; align-items: center; gap: 8px; max-width: 100%; min-width: 0; }
.copy code { background: var(--surface-2); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 4px 8px; overflow-x: auto; white-space: nowrap; color: var(--text); min-width: 0; }

.diff { margin: 0; max-height: 260px; overflow: auto; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 12px 0; font-family: var(--mono); font-size: 12px; line-height: 1.55; }
.diff span { display: block; padding: 0 12px; white-space: pre; }
.diff .add { background: var(--ok-soft); color: var(--ok); } .diff .del { background: var(--fail-soft); color: var(--fail); } .diff .hunk { color: var(--faint); }
.diff-wrap span { white-space: pre-wrap; overflow-wrap: anywhere; }
.set-row > .chip { flex-shrink: 0; white-space: nowrap; }
.filter-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; padding: 8px 12px; margin-bottom: 4px; border-radius: var(--radius-md); background: var(--surface-2); }
.findings { list-style: none; margin: 12px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.more-findings { margin-top: 12px; }
.finding { display: flex; gap: 12px; padding: 12px 12px; border: 1px solid var(--border); border-radius: var(--radius-md); }
.finding .dot { margin-top: 8px; }
.finding.lvl-fail .dot { background: var(--fail-bar); } .finding.lvl-warn .dot { background: var(--warn-bar); }
.finding-body { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.finding-top { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.hint { color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
.all-good { display: flex; align-items: center; gap: 12px; margin-top: 12px; padding: 12px 16px; border-radius: var(--radius-md); background: var(--ok-soft); }
.check-icon { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--ok); color: var(--surface); font-weight: 600; flex: none; }
.warn-icon { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--warn); color: var(--surface); font-weight: 600; flex: none; }
.fix-result { margin-top: 12px; padding: 12px 12px; border-radius: var(--radius-md); font-size: 13px; }
.fix-result.is-ok { background: var(--ok-soft); color: var(--ok); } .fix-result.is-warn { background: var(--warn-soft); color: var(--warn); }
.fix-result ul { margin: 8px 0 0; padding-left: 20px; }

.form { display: flex; flex-direction: column; gap: 16px; }
.field { display: flex; flex-direction: column; gap: 8px; border: 0; padding: 0; margin: 0; min-width: 0; }
.field > span:not(.select-wrap), .field > legend { font-weight: 600; font-size: 12px; padding: 0; margin-bottom: 8px; }
.field > span:not(.select-wrap) { margin-bottom: 0; }
input[type=text], input[type=search], input[type=number], :where(.select-btn) { height: var(--field-h); border-radius: var(--radius-md); border: 1px solid var(--border-strong); background-color: var(--surface); color: var(--text); font: inherit; padding: 0 12px; width: 100%; transition: border-color var(--duration-fast), box-shadow var(--duration-fast); }
input[type=search] { -webkit-appearance: none; appearance: none; }
input[type=search]::-webkit-search-cancel-button { -webkit-appearance: none; }
input::placeholder { color: var(--faint); }
input[type=text]:hover:not(:disabled), input[type=number]:hover:not(:disabled), input[type=search]:hover, :where(.select-btn):hover:not(:disabled) { border-color: var(--btn-hover-border); }
input[type=text]:focus, input[type=search]:focus, :where(.select-btn):focus { border-color: var(--focus); }
input[type=text]:disabled, :where(.select-btn):disabled { background-color: var(--surface-2); color: var(--faint); cursor: not-allowed; }
input.invalid { border-color: var(--fail); }
input[type=password] { height: var(--field-h); border-radius: var(--radius-md); border: 1px solid var(--border-strong); background-color: var(--surface); color: var(--text); font: inherit; padding: 0 12px; width: 100%; }
textarea.ask-text { min-height: 64px; resize: vertical; border-radius: var(--radius-md); border: 1px solid var(--border-strong); background-color: var(--surface); color: var(--text); font: inherit; padding: 8px 12px; width: 100%; line-height: 1.45; }
input[type=password]:focus, textarea.ask-text:focus { border-color: var(--focus); }
textarea.ask-text:focus-visible, input[type=password]:focus-visible { outline: var(--focus-outline); outline-offset: 2px; box-shadow: var(--focus-ring); }
textarea::placeholder { color: var(--faint); }
.ask-prompt { margin: 0; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-2); color: var(--text); white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; font-family: var(--mono); font-size: 12px; line-height: 1.55; }
.ask-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.ask-chips .chip { font: inherit; font-size: 12px; text-align: left; white-space: normal; }
.ask-attach-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.ask-files-wrap { display: grid; gap: 8px; }
.ask-files-wrap:empty { display: none; }
.ask-files { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
.ask-file { position: relative; display: grid; gap: 4px; width: 104px; padding: 4px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); }
.ask-file.is-error { border-color: var(--fail); } .ask-file.is-error .ask-file-face { color: var(--fail); }
.ask-file-img, .ask-file-face { width: 94px; height: 64px; border-radius: var(--radius-sm); }
.ask-file-img { object-fit: cover; display: block; }
.ask-file-face { display: grid; place-items: center; align-content: center; gap: 4px; background: var(--surface-2); color: var(--muted); }
.ask-file-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ask-file-x { position: absolute; top: 2px; right: 2px; width: 22px; height: 22px; background: var(--surface); }
.ask-file-retry { position: absolute; top: 2px; right: 26px; width: 22px; height: 22px; background: var(--surface); }
.dialog.drop-on { outline: 2px dashed var(--focus); outline-offset: -6px; }
.ask-pick {display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
.ask-setup .link-btn { display: inline-flex; align-items: center; gap: 8px; }
.ask-setup .ic { width: 14px; height: 14px; }
.fam-other { background: transparent; color: inherit; font: inherit; text-align: left; border-style: dashed; }
.q-ask { margin-left: 8px; }
/* A picker (selectMenu in page-script.ts) is a field-like button that opens the component library's single-choice
   menu. It draws its chevron with two gradient strokes (the CSP allows no external images), so it follows the text
   color in both schemes and on hover. Its wrapper adds no box, so the button sits where a select would, and :where()
   keeps these rules as weak as the select's element selector, so .tb-select and .hk-select still set its width. */
.select-wrap { display: contents; }
:where(.select-btn) { --chevron: var(--muted); appearance: none; padding-right: 32px; cursor: pointer; display: flex; align-items: center; text-align: left; white-space: nowrap; overflow: hidden;
  background-image: linear-gradient(45deg, transparent calc(50% - .8px), var(--chevron) calc(50% - .8px) calc(50% + .8px), transparent calc(50% + .8px)), linear-gradient(-45deg, transparent calc(50% - .8px), var(--chevron) calc(50% - .8px) calc(50% + .8px), transparent calc(50% + .8px));
  background-position: right 16px center, right 11px center; background-size: 5px 5px; background-repeat: no-repeat; }
:where(.select-btn):is(:hover, :focus) { --chevron: var(--text); }
.select-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.select-btn.is-placeholder .select-text { color: var(--muted); }
/* The menu's roles from the Panel's tokens (a Theme recolors it like the rest): the checked item is the soft accent
   fill with accent text, like every selected item here. */
.ui-menu { --background: var(--bg); --foreground: var(--text); --popover: var(--surface); --popover-foreground: var(--text);
  --muted-foreground: var(--muted); --accent: var(--selected); --accent-foreground: var(--brand);
  --accent-hover: color-mix(in srgb, var(--brand) 10%, var(--selected)); --accent-active: color-mix(in srgb, var(--brand) 16%, var(--selected));
  --ring: var(--focus); --disabled-foreground: var(--faint); --danger: var(--fail-bar); --danger-text: var(--fail); --danger-soft: var(--fail-soft);
  --danger-soft-hover: color-mix(in srgb, var(--fail-bar) 24%, transparent);
  font-weight: 400; }
${UI_CSS}
/* A long picker menu (the accounts of Auto handoff) fits neither below nor above its button; the library's flips then
   give up and the menu covers the button. Here each side is an option whose height is capped to the room on that side
   (less the 4px margins), and the side with more room wins; a menu that fits below still opens below. */
@supports (position-area: block-end) {
  @position-try --select-below { position-area: block-end span-inline-end; max-height: calc(100% - 8px); }
  @position-try --select-above { position-area: block-start span-inline-end; max-height: calc(100% - 8px); }
  .select-wrap > .ui-menu[popover] { position-try-fallbacks: --select-below, --select-above, --select-below flip-inline, --select-above flip-inline; position-try-order: most-height; }
}
.check-row { display: flex; align-items: flex-start; gap: 8px; }
.check-row .check { flex: 1; }
.check-row .tip { margin-top: 12px; }
/* A field that belongs to a choice above it (the Vendor under "API key"): it grows in when the choice is made and
   folds away when it is undone, instead of snapping the dialog. */
.reveal { display: grid; grid-template-rows: 0fr; opacity: 0; visibility: hidden; transition: grid-template-rows var(--duration-base) var(--ease-out), opacity var(--duration-base) var(--ease-out), visibility 0s .18s; }
.reveal.is-open { grid-template-rows: 1fr; opacity: 1; visibility: visible; transition: grid-template-rows var(--duration-base) var(--ease-out), opacity var(--duration-base) var(--ease-out); }
.reveal > .reveal-in { min-height: 0; overflow: hidden; margin: 0 -4px; padding: 0 4px 4px; }
.reveal > .reveal-in > .field { padding-top: 12px; }
@media (prefers-reduced-motion: reduce) { .reveal, .reveal.is-open { transition: none; } }
.check { display: flex; gap: 12px; align-items: flex-start; cursor: pointer; padding: 12px 12px; border: 1px solid var(--border); border-radius: var(--radius-md); transition: border-color var(--duration-fast), background-color var(--duration-fast); }
.check:hover { border-color: var(--btn-hover-border); }
.check:has(input:checked) { background: var(--selected); border-color: transparent; color: var(--text); }
.check input { width: 16px; height: 16px; margin: 4px 0 0; flex: none; accent-color: var(--check); cursor: pointer; }
.check span { display: flex; flex-direction: column; gap: 4px; }
.check b { font-size: 12px; }
.field-error { color: var(--fail); font-size: 12px; }
.field-hint { color: var(--muted); font-size: 12px; }
.field-hint:empty { display: none; }
.field-error:empty { display: none; }
.field-error.field-note { color: var(--muted); }
.app-row { display: flex; align-items: center; gap: 12px; padding: 12px 12px 12px 16px; border-top: 1px solid var(--border); min-width: 0; }
.app-row:first-child { border-top: 0; }
.app-row > .ident { flex: 1; }
.app-actions { flex: none; justify-content: flex-end; }
.app-gap { flex: none; width: calc(var(--ctl-h-sm) - 16px); }
.app-foot { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px 12px; border-top: 1px solid var(--border); }
.app-foot > .btn { align-self: flex-start; }
.app-new { display: flex; gap: 8px; align-items: center; max-width: 420px; }
.app-new input { height: var(--ctl-h-sm); flex: 1; min-width: 0; }
.fam-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
.fam-card { position: relative; display: flex; align-items: center; gap: 12px; padding: 8px 12px; border: 1px solid var(--border); border-radius: var(--radius-md); cursor: pointer; min-width: 0; transition: border-color var(--duration-fast), background-color var(--duration-fast); }
.fam-card:hover { border-color: var(--btn-hover-border); }
.fam-card:has(input:checked) { border-color: transparent; background: var(--selected); color: var(--text); }
.fam-card:has(input:focus-visible) { outline: var(--focus-outline); outline-offset: 2px; }
.fam-card.is-off { cursor: not-allowed; opacity: .6; }
.fam-card.is-off:hover { border-color: var(--border); }
.fam-text { display: flex; flex-direction: column; min-width: 0; }
.fam-title { font-weight: 600; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fam-sub { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.preview { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 16px; margin: 0; padding: 12px 12px; border-radius: var(--radius-md); background: var(--surface-2); font-size: 12px; }
.preview dt { color: var(--muted); }
.preview dd { margin: 0; overflow-wrap: anywhere; color: var(--text); }
.preview.is-draft dd { color: var(--faint); }
.created { display: flex; flex-direction: column; gap: 12px; }
.created-head { display: flex; align-items: center; gap: 12px; }
.steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; }
.steps li::marker { color: var(--faint); }
.steps li { min-width: 0; }
.steps li > span:not(.copy) { display: block; margin-bottom: 4px; }

.dialog { padding: 0; border: 1px solid var(--border); border-radius: var(--radius-xl); background: var(--surface); color: var(--text); width: min(560px, calc(100vw - 24px)); max-height: calc(100vh - 48px); box-shadow: var(--float-shadow); }
.dialog[open] { display: flex; }
.dialog::backdrop { background: var(--scrim); }
/* The dialog box takes focus when it opens (showModal) but is not a control: no ring around it. Any other focusable
   element without its own rule gets the Theme's focus ring, never the browser's default blue. */
.dialog:focus, .dialog:focus-visible { outline: none; }
:where(:focus-visible) { outline: var(--focus-outline); outline-offset: 2px; }
.dlg-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 20px 4px; }
.dlg-head h2 { font-size: 16px; }
.dlg-body { padding: 12px 20px 16px; overflow: auto; display: flex; flex-direction: column; gap: 12px; }
.dlg-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 20px; border-top: 1px solid var(--border); background: var(--surface-2); border-radius: 0 0 var(--radius-xl) var(--radius-xl); }

.menu { position: fixed; z-index: 40; min-width: 230px; max-width: min(380px, calc(100vw - 16px)); padding: 4px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); box-shadow: var(--float-shadow); overflow-y: auto; overscroll-behavior: contain; }
.menu-item { display: flex; align-items: center; gap: 12px; width: 100%; height: 32px; padding: 0 12px; border: 0; border-radius: var(--radius-sm); background: none; color: var(--text); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.menu-item .ic { flex: none; color: var(--muted); }
.menu-item:hover:not(:disabled), .menu-item:focus-visible { background: var(--hover); outline: none; }
.menu-item:disabled { color: var(--faint); cursor: not-allowed; }
.menu-label { flex: none; white-space: nowrap; }
.menu-hint { min-width: 0; margin-left: auto; padding-left: 12px; color: var(--faint); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.menu-sep { height: 1px; margin: 4px 8px; background: var(--border); }
.menu-sub > .ic:last-child { margin-left: 8px; color: var(--faint); }
.menu-sub > .menu-label + .ic:last-child { margin-left: auto; }
.menu-item:has(.menu-two) { height: auto; min-height: 32px; padding-top: 6px; padding-bottom: 6px; }
.menu-two { flex: 1; min-width: 0; white-space: normal; }
.menu-two small { display: block; color: var(--muted); font-size: 11px; line-height: 1.4; }
/* A menu that scrolls fades at the edge that has more: a strip that stays at that edge inside the scroll, so the menu
   keeps its border and shadow. */
.menu.more-above::before, .menu.more-below::after { content: ""; position: sticky; display: block; height: 24px; margin: 0 -4px; pointer-events: none; z-index: 1; }
.menu.more-above::before { top: -4px; margin-bottom: -24px; background: linear-gradient(var(--surface), transparent); }
.menu.more-below::after { bottom: -4px; margin-top: -24px; background: linear-gradient(transparent, var(--surface)); }
.popover { width: 280px; padding: 12px 16px; display: flex; flex-direction: column; gap: 8px; }
.popover p { margin: 0; }
.popover-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.popover-foot { padding-top: 8px; border-top: 1px solid var(--border); }
.set-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.set-label { color: var(--muted); font-size: 13px; white-space: nowrap; }
.set-row .seg { height: var(--ctl-h-sm); }
.set-check { align-items: flex-start; }
.set-text { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.set-hint { color: var(--faint); font-size: 12px; max-width: 260px; }
.set-link { margin: 0 -8px; width: calc(100% + 16px); }
.set-link .chip { margin-left: auto; }
.pop-settings { width: 340px; }
.set-group { display: flex; flex-direction: column; gap: 8px; }
.set-check .set-label { white-space: normal; }
.set-stack { flex-direction: column; align-items: flex-start; gap: 8px; }
.set-stack .seg { flex-wrap: wrap; height: auto; max-width: 100%; }
.set-stack .seg-btn { height: calc(var(--ctl-h-sm) - 10px); white-space: nowrap; }
.set-stack .seg { max-width: 100%; overflow-x: auto; }
.set-link .menu-label { flex: 1 1 auto; min-width: 0; white-space: normal; line-height: 1.3; }
.set-link { height: auto; min-height: 32px; padding-top: 8px; padding-bottom: 8px; }
.set-link .chip { flex: none; }
.set-group-title { color: var(--faint); font-size: 11px; font-weight: 600; letter-spacing: .02em; }
.popover .set-sep { margin: 0 -16px; }
.set-hint .link-btn { font-size: 12px; }
.set-help { margin: 8px 0 0; padding-left: 16px; display: grid; gap: 4px; }
.note-fail-text { color: var(--fail); }
.hk-field { flex: none; display: flex; align-items: center; gap: 12px; }
.hk-select { flex: none; width: auto; min-width: 150px; }
.hk-custom { display: flex; justify-content: flex-end; margin-top: 8px; }
.note-warn-line { display: block; margin-top: 4px; color: var(--warn); }
.hk-rec { min-width: 140px; padding: 8px 12px; border: 1px solid var(--border-strong); border-radius: var(--radius-lg); background: var(--surface); color: var(--text); font-family: var(--mono); font-size: 13px; line-height: 18px; text-align: center; cursor: pointer; }
.hk-rec:hover:not(:disabled) { border-color: var(--accent); }
.hk-rec:focus-visible { outline: var(--focus-outline); outline-offset: 2px; }
.hk-rec.unset { color: var(--faint); font-family: var(--font); }
.hk-rec.recording { border-color: var(--accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 22%, transparent); color: var(--accent); font-family: var(--font); }
.hk-rec.taken { border-color: var(--fail); color: var(--fail); }
.mb-help-title { margin: 16px 0 4px; font-size: 13px; font-weight: 600; }
.as-details { margin-top: 8px; }
.as-details summary { color: var(--muted); font-size: 12px; cursor: pointer; }
.as-details[open] summary { margin-bottom: 8px; }
.set-more { margin: 4px -16px -12px; width: calc(100% + 28px); height: 40px; padding: 0 16px 0 16px; border-top: 1px solid var(--border); border-radius: 0 0 var(--radius-xl) var(--radius-xl); }
.set-more .ic { margin-left: auto; }
.dialog.dialog-wide { width: min(760px, calc(100vw - 24px)); }
.set-dialog { display: grid; grid-template-columns: 168px minmax(0, 1fr); gap: 0 24px; min-height: 380px; }
.set-nav { display: flex; flex-direction: column; gap: 4px; padding-right: 16px; border-right: 1px solid var(--border); }
.set-tab { all: unset; box-sizing: border-box; display: flex; align-items: center; min-height: 32px; padding: 8px 12px; border-radius: var(--radius-md); color: var(--muted); font-size: 13px; cursor: pointer; }
.set-tab:hover { background: var(--hover); color: var(--text); }
.set-tab[aria-selected=true] { background: var(--selected); color: var(--brand); font-weight: 500; }
.set-tab:focus-visible { outline: var(--focus-outline); outline-offset: 1px; }
.set-pane { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.set-pane-title { margin: 4px 0 0; font-size: 14px; font-weight: 600; }
.set-foot { margin: -8px 0 4px; color: var(--muted); font-size: 12px; line-height: 1.5; }
.set-dialog .set-hint { max-width: none; }
.set-dialog .set-link { margin: 0 -12px; width: calc(100% + 20px); }
/* Progress updates (spec §3.42): the interval grows in under the switch while it is on. Folded, it takes no room: the
   group's gap above it is taken back and given inside instead. */
.set-group > .reveal[data-key=pr-every] { margin-top: -8px; }
.reveal[data-key=pr-every] > .reveal-in > .pr-every { padding-top: 8px; }
.pr-notes { margin: 4px 0 0; padding-left: 16px; display: grid; gap: 4px; color: var(--muted); font-size: 12px; line-height: 1.5; }
.mm-folded { margin: 12px 0 0; }
.pr-every .seg-btn { white-space: nowrap; }
:where(:root[data-width=phone]) .pr-every { flex-direction: column; align-items: flex-start; gap: 8px; }
:where(:root[data-width=phone]) .pr-every .seg { max-width: 100%; }
:where(:root[data-width=phone]) .pr-every .seg-btn { padding: 0 8px; }
:where(:root[data-width=narrow], :root[data-width=phone]) {
  .set-dialog { grid-template-columns: minmax(0, 1fr); gap: 16px; min-height: 0; }
  .set-nav { flex-direction: row; overflow-x: auto; padding: 0 0 8px; border-right: 0; border-bottom: 1px solid var(--border); }
  .set-tab { flex: none; white-space: nowrap; }
}
.as-code { display: block; margin: -4px 0 4px; padding: 8px 12px; border-radius: var(--radius-md); background: var(--hover); font-family: var(--mono); font-size: 12px; overflow-wrap: anywhere; }
.set-dot { background: var(--warn-bar); }
.tip { display: inline-flex; position: relative; vertical-align: middle; }
.tip-btn { display: inline-grid; place-items: center; width: 16px; height: 16px; padding: 0; border: 1px solid var(--border-strong); border-radius: 50%; background: var(--surface); color: var(--muted); font-family: var(--font); font-size: 11px; font-weight: 600; line-height: 1; cursor: help; }
.tip-btn:hover, .tip.is-open .tip-btn { color: var(--text); border-color: var(--muted); }
.tip-btn:focus-visible { outline: var(--focus-outline); outline-offset: 2px; }
.tip-body { display: none; position: fixed; z-index: 60; width: max-content; max-width: min(280px, calc(100vw - 16px)); padding: 8px 12px; border-radius: var(--radius-md); background: var(--text); color: var(--bg); font-size: 12px; font-weight: 400; line-height: 1.45; letter-spacing: 0; box-shadow: var(--float-shadow); pointer-events: none; text-align: left; white-space: normal; }
.tip.is-open .tip-body, .tip-float.is-shown { display: block; }
.toasts { position: fixed; inset: auto 0 20px 0; margin: 0 auto; padding: 0; border: 0; background: none; color: inherit; overflow: visible; z-index: 50; display: flex; flex-direction: column; align-items: stretch; gap: 8px; width: max-content; max-width: calc(100vw - 24px); pointer-events: none; }
:root:has(.dialog[open] .sc) .toasts { inset: 12px 0 auto 0; }
.toast { pointer-events: auto; display: flex; align-items: center; gap: 12px; max-width: min(460px, calc(100vw - 24px)); min-height: 40px; padding: 8px 8px 8px 16px; border-radius: var(--radius-lg); background: var(--surface); color: var(--text); border: 1px solid var(--border); box-shadow: var(--float-shadow); font-size: 13px; animation: toast-in var(--duration-base) var(--ease-out); }
.toast-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--ok); }
.toast-fail .toast-dot { background: var(--fail); } .toast-accent .toast-dot { background: var(--accent); } .toast-plain .toast-dot { background: var(--faint); } .toast-info .toast-dot { background: var(--warn); }
.toast-text { min-width: 0; overflow-wrap: anywhere; }
.toast-action { flex: none; height: 28px; padding: 0 12px; border: 1px solid var(--border-strong); border-radius: var(--radius-md); background: var(--surface); color: var(--text); font: inherit; font-weight: 500; cursor: pointer; }
.toast-action:hover { background: var(--hover); }
.toast-x { flex: none; display: inline-grid; place-items: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: var(--radius-md); background: none; color: var(--faint); cursor: pointer; }
.toast-x:hover { color: var(--text); background: var(--hover); }
.toast-x .ic { width: 13px; height: 13px; }
.toast.bump { animation: toast-bump var(--duration-slow) var(--ease-out); }
@keyframes toast-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes toast-bump { 50% { transform: scale(1.03); } }
.conn { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); z-index: 55; display: flex; align-items: center; gap: 8px; max-width: calc(100vw - 24px); padding: 8px 16px; border-radius: var(--radius-pill); background: var(--warn-soft); color: var(--warn); border: 1px solid var(--border); box-shadow: var(--float-shadow); font-size: 13px; font-weight: 600; }

.empty { text-align: center; padding: 36px 20px; background: var(--surface); border: 1px dashed var(--border-strong); border-radius: var(--radius-xl); display: flex; flex-direction: column; align-items: center; gap: 12px; }
.empty-sm { padding: 28px 20px; }
#accounts > .empty { margin-bottom: 12px; }
.empty-fail { border-color: var(--fail); border-style: solid; background: var(--fail-soft); color: var(--fail); }
.empty h3 { font-size: 16px; font-weight: 600; }
.empty p { max-width: 520px; overflow-wrap: anywhere; }
.host-list { list-style: none; padding: 0; margin: 4px 0; display: flex; flex-direction: column; gap: 8px; min-width: min(360px, 100%); text-align: left; }
.host-list li { display: flex; align-items: center; gap: 12px; padding: 8px 12px; border: 1px solid var(--border); border-radius: var(--radius-md); }
.host-list li > span:nth-child(2) { flex: 1; font-weight: 600; }
.sk { display: block; border-radius: var(--radius-md); background: linear-gradient(90deg, var(--surface-2) 25%, var(--track) 50%, var(--surface-2) 75%); background-size: 200% 100%; animation: shimmer 1.3s ease-in-out infinite; }
.sk-row { display: flex; align-items: center; gap: 12px; padding: 16px 16px; border-top: 1px solid var(--border); }
.sk-row:first-child { border-top: 0; }
.sk-badge { width: 26px; height: 26px; border-radius: var(--radius-md); flex: none; }
.sk-title { height: 12px; width: 22%; }
.sk-bar { height: 8px; flex: 1; max-width: 160px; margin-left: auto; }
.sk-line { height: 12px; margin: 8px 0; }
.sk-stat { height: 47px; margin: 8px 0; }
.w50 { width: 50%; } .w70 { width: 70%; }
@keyframes shimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
.view-in > * { animation: view-in var(--duration-base) var(--ease-out) both; }
@keyframes view-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
.menu { animation: float-in var(--duration-fast) var(--ease-out); transform-origin: top right; }
.menu.float-out { animation: float-out var(--duration-fast) var(--ease-in) forwards; }
@keyframes float-in { from { opacity: 0; transform: translateY(-4px) scale(.98); } }
@keyframes float-out { to { opacity: 0; transform: translateY(-2px) scale(.99); } }
.dialog[open] { animation: dialog-in var(--duration-base) var(--ease-out); }
.dialog[open]::backdrop { animation: backdrop-in var(--duration-base) var(--ease-out); }
@keyframes dialog-in { from { opacity: 0; transform: translateY(6px) scale(.985); } }
@keyframes backdrop-in { from { opacity: 0; } }
.enter { animation: grow-in var(--duration-slow) var(--ease-out) backwards; overflow: hidden; }
.fade-in { animation: fade-in var(--duration-base) var(--ease-out) backwards; }
@keyframes fade-in { from { opacity: 0; } }
@keyframes grow-in { from { opacity: 0; max-height: 0; } to { opacity: 1; max-height: 160px; } }
.row.flash { animation: flash-row var(--duration-slow) var(--ease-in) backwards; animation-delay: 2.2s; }
.card.flash { animation: flash-card var(--duration-slow) var(--ease-in) backwards; animation-delay: 2.2s; }
@keyframes flash-row { from { background: var(--accent-soft); } to { background: transparent; } }
@keyframes flash-card { from { box-shadow: 0 0 0 2px var(--accent), var(--shadow); } to { box-shadow: 0 0 0 2px transparent, var(--shadow); } }
.checkup { margin-top: 8px; }
.foot { margin-top: 28px; text-align: center; }

/* The narrow-screen layouts hang on the root's data-width (page-logic.ts widthTier: up to 1100px medium, 760 narrow,
   560 phone) rather than on media queries, so the page script can change them once a sliding width settles, inside a
   View Transition. :where() keeps each rule's specificity what it was inside a media query. */
:where(:root[data-width=medium], :root[data-width=narrow], :root[data-width=phone]) {
  .col-head { display: none; }
  .app-row { flex-wrap: wrap; }
  .app-actions { width: 100%; justify-content: flex-start; }
  /* No column titles here, so the last use sits right after the name and email, on the email's line, and the
     menu stays on the name's line; the quota windows share the full width below. */
  .row { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "id more" "quota quota" "detail detail" "notes notes"; row-gap: 8px; }
  .row-detail { margin-left: 0; }

  .row > .quota { grid-template-columns: repeat(var(--qr, var(--qn)), minmax(0, 1fr)); }
  .rows .m-label, .rows .m-unit, .rows .u-unit { display: inline; }
  .rows .ms-head { display: block; }
  .rows .usage { justify-content: flex-start; }
  .row > .last { display: none; }
  .last-inline { display: flex; flex: none; gap: 8px; color: var(--muted); font-size: 12px; white-space: nowrap; margin-top: 0; }
  .last-inline::before { content: "·"; color: var(--faint); }
  .row > .row-end { align-self: start; margin-top: -4px; }
}
:where(:root[data-width=narrow], :root[data-width=phone]) {
  .toolbar > .btn-primary { width: var(--ctl-h); padding: 0; justify-content: center; }
  .toolbar > .btn-primary > span { display: none; }
  .summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .stat:nth-child(4) { border-left: 0; }
  .stat:nth-child(n+4) { border-top: 1px solid var(--border); }
}
:root[data-width=phone] { --gutter: 14px; }
:where(:root[data-width=phone]) {
  .top-in { padding: 16px var(--gutter) 0; }
  .header-bar .top-in { min-height: 0; padding: 12px var(--gutter); }
  .update-btn span { display: none; }
  .wrap { padding: 16px var(--gutter) 32px; }
  .hide-sm { display: none; }
  .tagline { display: none; }
  .brand .logo { width: 34px; height: 34px; }
  .brand h1 { font-size: 16px; }
  .banner > div:not(.banner-actions) { flex-basis: 100%; }
  .stat { padding: 12px 12px; align-items: flex-start; flex-direction: column; gap: 8px; }
  .stat-value { font-size: 16px; }
  .stat-sub { white-space: normal; }
  .spark-lg { display: none; }
  .search { flex-basis: 100%; }
  .tools { width: 100%; }
  .tools .tb-select { flex: 1 1 140px; min-width: 0; }
  .toolbar > .btn-primary { flex: 1; width: auto; padding: 0 16px; }
  .toolbar > .btn-primary > span { display: inline; }
  .row { padding: 12px 12px; grid-template-columns: minmax(0, 1fr) auto auto; grid-template-areas: "id last more" "quota quota quota" "detail detail detail" "notes notes notes"; }
  .row > .last { display: block; justify-self: end; }
  .last-inline { display: none; }
  .row > .row-end { align-self: center; margin-top: 0; }
  /* A phone keeps only the menu at a row's end, so the name and email keep their room; opening the desktop app and
     copying the start command are the first items of that menu. */
  .row > .row-end > .row-run { display: none; }
  #accounts { --col-gap: 14px; }
  .row > .quota { grid-template-columns: 1fr; row-gap: 12px; max-width: none; }
  .stat:nth-child(2), .stat:nth-child(4) { display: none; }
  .stat:nth-child(3) { border-left: 0; }
  .stat:nth-child(5) { border-left: 1px solid var(--border); border-top: 0; }
  .stat-pick { flex-direction: row; align-items: center; padding: 12px 12px; }
  .row-end .icon-btn { width: 36px; height: 36px; }
  .sess-row { grid-template-columns: auto minmax(0, 1fr); row-gap: 12px; }
  .sess-actions { grid-column: 2; }
  .sess-row > .sess-over { margin-top: -12px; }
  .login-dirs { grid-template-columns: minmax(0, 1fr); }
  .login-dir { grid-template-columns: minmax(0, 1fr) auto auto; column-gap: 16px; row-gap: 8px; }
  .login-dir .usage, .login-dir .health { display: none; }
  .login-dir .ld-other { grid-column: 1 / -1; order: 1; }
  .login-dir .ld-links { flex-direction: row; gap: 16px; }
  .grid { grid-template-columns: 1fr; }
  .panel { padding: 16px; }
  .dlg-head { padding: 16px 16px 4px; } .dlg-body { padding: 12px 16px 16px; } .dlg-foot { padding: 12px 16px; flex-wrap: wrap; }
}
/* A change of layout band runs as a short View Transition (page-script.ts followWidth): each block below moves and
   resizes to its new place while its old and new look cross-fade; the rest of the page cross-fades as one. It runs
   for --duration-slow with --ease-out (quick start, soft landing). */
::view-transition-group(*) { animation-duration: var(--duration-slow); animation-timing-function: var(--ease-out); }
/* Old and new looks keep their own size (pinned top left) instead of stretching to the moving box, so text never
   grows or shrinks on the way. */
::view-transition-old(*), ::view-transition-new(*) { animation-duration: var(--duration-slow); height: 100%; object-fit: none; object-position: left top; }
.vt-width :is(.top-in, .summary, .stat, .section-head, .toolbar, .group-list, .group-head, .row) { view-transition-name: match-element; }
/* Session History (spec §3.33): the toolbar, then the projects on the left and the sessions on the right. The list
   keeps the projects in view while it scrolls; at narrow widths the projects become one
   scrolling row above the list (the narrow and phone widths). */
.sess-mode { flex: none; }
.hist-bar { align-items: center; }
.hist-search { flex: 1 1 240px; }
.hist-checks { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; }
.hist-display { margin-left: auto; }
.pop-hist-display { width: 240px; }
.hist-opts { display: flex; flex-direction: column; gap: 0; margin: 0 -8px; }
.hist-opt { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px; border: 0; border-radius: var(--radius-md); background: transparent; color: var(--text); font: inherit; font-size: 12px; text-align: left; cursor: pointer; transition: background-color var(--duration-fast); }
.hist-opt:hover { background: var(--hover); }
.hist-opt[aria-pressed=true] { font-weight: 500; }
.hist-opt:focus-visible { outline: var(--focus-outline); outline-offset: 1px; box-shadow: var(--focus-ring); }
.hist-opt-ck { flex: none; display: inline-flex; width: 14px; color: var(--accent); }
.hist-opt-ck .ic { width: 14px; height: 14px; }
.hist-group { display: flex; flex-direction: column; gap: 4px; }
.hist-group + .hist-group { margin-top: 12px; }
.hist-group.is-folded + .hist-group.is-folded { margin-top: 0; }
.live-mark { flex: none; font-weight: 500; color: var(--muted); font-variant-numeric: tabular-nums; }
.live-mark.is-fresh { color: var(--accent); font-weight: 600; }
.live-mark.is-needs { color: var(--warn); font-weight: 600; }
.hist-ghead { display: flex; align-items: center; min-width: 0; padding-left: 16px; }
.hist-gtoggle { max-width: 100%; padding: 4px 8px 4px 4px; font-size: 12px; font-weight: 600; }
.hist-gtitle { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hist-gtoggle .spin { width: 12px; height: 12px; }
.hist-catgrp { display: flex; flex-direction: column; margin-top: 8px; }
.hist-cathead { display: flex; align-items: center; min-width: 0; }
.hist-cathead > .hist-proj { padding-left: 8px; }
.hist-cathead .chev { flex: none; width: 12px; height: 12px; }
.hist-cathead [aria-expanded=true] .chev { transform: rotate(90deg); }
.hist-catbody { display: grid; grid-template-rows: 1fr; transition: grid-template-rows var(--duration-base) var(--ease-out), opacity var(--duration-base) var(--ease-out); }
.hist-catbody > .hist-catps { min-height: 0; overflow: hidden; display: flex; flex-direction: column; gap: 0; padding-top: 0; }
.hist-catgrp.is-folded .hist-catbody { grid-template-rows: 0fr; opacity: 0; visibility: hidden; transition: grid-template-rows var(--duration-base) var(--ease-out), opacity var(--duration-base) var(--ease-out), visibility 0s .18s; }
.hist-cat { color: var(--text); font-weight: 600; }
.hist-catps .hist-proj { padding-left: 24px; }
.hist-check { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); cursor: pointer; white-space: nowrap; }
.hist-check input { margin: 0; accent-color: var(--accent); }
.hist-check:hover { color: var(--text); }
.hist-grid { display: grid; grid-template-columns: minmax(150px, 210px) minmax(0, 1fr); gap: 16px; align-items: start; }
.hist-none .hist-bar, .hist-none .hist-side { display: none; }
.hist-none .hist-grid { grid-template-columns: minmax(0, 1fr); }
.hist-side { position: sticky; top: 12px; display: flex; flex-direction: column; gap: 8px; min-width: 0; max-height: calc(100vh - 160px); overflow: auto; padding-right: 4px; }
:is(.hist-side, .hv-msgs, .diff, .dlg-body, .menu) { scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent; }
.hist-side:not(:hover, :focus-within) { scrollbar-color: transparent transparent; }
.hist-side-h { margin: 0 0 4px 12px; font-size: 12px; font-weight: 400; color: var(--muted); }
.hist-projs { display: flex; flex-direction: column; gap: 0; }
.hist-proj { display: flex; align-items: center; gap: 8px; width: 100%; padding: 4px 12px; border: 0; border-radius: var(--radius-md); background: transparent; color: var(--muted); font: inherit; font-size: 12px; text-align: left; cursor: pointer; transition: background-color var(--duration-fast), color var(--duration-fast); }
.hist-proj:hover { background: var(--hover); color: var(--text); }
.hist-proj[aria-pressed=true] { background: var(--selected); color: var(--brand); font-weight: 500; }
.hist-proj:focus-visible { outline: var(--focus-outline); outline-offset: 1px; box-shadow: var(--focus-ring); }
.hist-proj-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hist-proj-gone { flex: none; display: inline-flex; color: var(--faint); }
.hist-proj-gone .ic { width: 12px; height: 12px; }
.hist-proj-n { flex: none; color: var(--muted); font-size: 12px; font-weight: 400; }
.hist-sk { width: 70%; margin: 8px 12px; }
.hist-main { min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.hist-status { display: flex; flex-direction: column; gap: 8px; }
.hist-status:empty { display: none; }
.hist-count { margin: 0; }
.hist-list { transition: opacity var(--duration-fast); }
.hist-list.is-loading { opacity: .6; }
.hist-list.swap-in { animation: hist-swap var(--duration-base) var(--ease-out); }
@keyframes hist-swap { from { opacity: .6; } }
.hist-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: start; column-gap: 12px; padding: 12px 12px 12px 16px; border-top: 1px solid var(--border); transition: background-color var(--duration-fast); }
/* In a long list, rows out of view are not laid out until they come near it, so it folds and scrolls without stalls;
   a short list lays out every row at once, so nothing moves when a guessed height is replaced by the real one. */
.hist-list.is-long .hist-row { content-visibility: auto; contain-intrinsic-size: auto 92px; }
.hist-row:first-child { border-top: 0; border-radius: var(--radius-xl) var(--radius-xl) 0 0; }
.hist-row:last-child { border-radius: 0 0 var(--radius-xl) var(--radius-xl); }
.hist-row:only-child { border-radius: var(--radius-xl); }
.hist-row:hover { background: var(--hover); cursor: pointer; }
.hist-row > .badge { margin-top: 0; }
.hist-body { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.hist-line { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.hist-open { flex: 0 1 auto; min-width: 0; padding: 0; border: 0; background: none; color: var(--text); font: inherit; font-weight: 600; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; border-radius: var(--radius-sm); }
.hist-open:hover { text-decoration: underline; text-underline-offset: 2px; }
.hist-open:focus-visible { outline: var(--focus-outline); outline-offset: 2px; box-shadow: var(--focus-ring); }
.hist-open[aria-busy=true] { cursor: progress; opacity: .7; }
.hist-view[aria-busy=true] { cursor: progress; color: var(--muted); }
.hist-view[aria-busy=true] .ic { display: none; }
.hist-live { flex: none; display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--ok); }
.hist-live .hist-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--ok-bar); }
.hist-meta { min-width: 0; overflow: hidden; padding: 4px; margin: -4px; }
.hist-mi-wrap { display: flex; flex-wrap: wrap; align-items: center; row-gap: 4px; margin-left: -16px; }
.hist-mi { display: inline-flex; align-items: center; min-width: 0; max-width: 100%; }
.hist-mi::before { content: '·'; flex: none; width: 14px; text-align: center; opacity: .7; }
.hist-meta b { color: var(--text); font-weight: 500; }
.hist-pname, .hist-branch { min-width: 0; max-width: 18em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hist-age { white-space: nowrap; }
.hist-snip { color: var(--muted); font-size: 12px; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
.hist mark, .hv-msgs mark, .skp-list mark { background: var(--accent-soft); color: var(--text); border-radius: var(--radius-sm); padding: 0 0; }
.hist-cont, .hist-chat { justify-content: center; transition: background-color var(--duration-fast), border-color var(--duration-fast), color var(--duration-fast); }
.hist-cont { min-width: 6.5em; }
.hist-cont.is-copied { background: var(--ok-soft); border-color: transparent; color: var(--ok); }
.hist-cont .ic, .hist-chat .ic { width: 14px; height: 14px; }
.hist-tail { display: flex; justify-content: center; }
.hist-tail:empty { display: none; }
.hist-tail p { margin: 0; }
.hist-empty p { margin: 0 0 12px; }
.hist-ways { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.hist-toolbox { display: flex; flex-direction: column; gap: 8px; }
.hist-toolbox:empty { display: none; }
.hist-toolbox > p { margin: 0; }
.hist-tool-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.hist-tool-head h3 { margin: 0; font-size: 13px; }
.hist-tool-prog { display: inline-flex; align-items: center; }
.hist-sources-box { margin-top: 20px; }
.hist-sources summary { cursor: pointer; font-size: 12px; color: var(--muted); width: fit-content; border-radius: var(--radius-sm); }
.hist-sources summary:hover { color: var(--text); }
.hist-sources summary:focus-visible { outline: var(--focus-outline); outline-offset: 2px; box-shadow: var(--focus-ring); }
.hist-src { width: 100%; margin-top: 8px; border-collapse: collapse; font-size: 12px; }
.hist-src th { text-align: left; font-weight: 600; color: var(--muted); padding: 4px 8px; border-bottom: 1px solid var(--border); }
.hist-src td { padding: 4px 8px; border-bottom: 1px solid var(--border); vertical-align: top; }
.hist-src .num { text-align: right; white-space: nowrap; }
.hist-clear { margin: 12px 0 0; }
.hv-meta { margin: 0 0 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.hv-msgs { max-height: min(60vh, 560px); overflow: auto; display: flex; flex-direction: column; gap: 12px; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-2); }
.hv-msgs:focus-visible { outline: var(--focus-outline); outline-offset: 2px; box-shadow: var(--focus-ring); }
.hv-earlier { align-self: center; }
.hv-start { margin: 0; text-align: center; }
.hv-msg { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border-radius: var(--radius-sm); background: var(--surface); border: 1px solid var(--border); max-width: 92%; }
.hv-user { align-self: flex-end; background: var(--accent-soft); border-color: transparent; }
.hv-who { display: flex; gap: 8px; align-items: baseline; }
.hv-text { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; line-height: 1.55; }
.hv-all { align-self: flex-start; }
.hv-md { white-space: normal; }
.hv-md > * { margin: 0; }
.hv-md > * + * { margin-top: 8px; }
.hv-md p, .hv-md li, .hv-md blockquote { white-space: pre-wrap; }
.hv-md .hv-h { font-weight: 600; }
.hv-md :is(ul, ol) { padding-left: 20px; }
.hv-md blockquote { padding-left: 12px; border-left: 2px solid var(--border); color: var(--muted); }
.hv-md hr { border: 0; border-top: 1px solid var(--border); }
.hv-md :not(pre) > code { background: var(--surface-2); border-radius: var(--radius-sm); padding: 0 4px; }
.hv-md a { color: var(--accent); }
.hv-code { background: var(--surface-2); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 8px 8px; overflow-x: auto; white-space: pre; font-size: 12px; line-height: 1.5; }
.hv-table { overflow-x: auto; max-width: 100%; }
.hv-table table { border-collapse: collapse; font-size: 12px; }
.hv-table :is(th, td) { border: 1px solid var(--border); padding: 4px 8px; text-align: left; vertical-align: top; }
.hv-table th { background: var(--surface-2); font-weight: 600; white-space: nowrap; }
.hv-tools { display: flex; align-items: center; gap: 8px; padding: 0 4px; }
.hv-tools .ic { flex: none; width: 13px; height: 13px; }
/* The reader with a side chat beside the conversation (spec §3.64, ADR-0150): one fixed size, so nothing in it moves the
   window; where two columns do not fit, the side chat lies over the conversation. */
.dialog.dialog-split { width: min(1240px, calc(100vw - 48px)); height: min(860px, calc(100vh - 48px)); overflow: hidden; }
.dialog.dialog-split[open] { transition: none; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, clamp(380px, 38%, 460px)); grid-template-rows: auto minmax(0, 1fr) auto; }
.dialog-split > .dlg-head { grid-column: 1 / -1; padding-bottom: 12px; border-bottom: 1px solid var(--border); }
.dialog-split > .dlg-head h2 { min-width: 0; }
.dialog-split > .hv-conv { grid-area: 2 / 1; overflow: hidden; }
.dialog-split > .hv-conv > .hv-msgs { flex: 1; max-height: none; }
.dialog-split > .dlg-foot { grid-area: 3 / 1; border-radius: 0 0 0 var(--radius-xl); flex-wrap: wrap; }
.dialog-split .hv-ask { display: none; }
.hv-msgs > .sk-line { flex: none; }
.sc { position: relative; grid-area: 2 / 2 / 4; min-width: 0; min-height: 0; display: flex; flex-direction: column; border-left: 1px solid var(--border); background: var(--surface); border-radius: 0 0 var(--radius-xl) 0; }
.sc-head { display: flex; align-items: center; gap: 4px; padding: 8px 12px 0 16px; }
.sc-head h3 { flex: 1; margin: 0; font-size: 14px; font-weight: 600; }
.sc-back { display: none; }
.sc-back .ic { transform: rotate(180deg); }
.sc-tabs { flex: none; display: flex; gap: 4px; min-height: calc(var(--ctl-h-sm) + 8px); margin: 4px 16px 0; padding-bottom: 8px; overflow-x: auto; scrollbar-width: none; overscroll-behavior-x: contain; scroll-snap-type: x mandatory; position: relative; }
.sc-body { border-top: 1px solid var(--border); }
.sc-tab { box-sizing: border-box; flex: 0 0 calc((100% - 8px) / 3); scroll-snap-align: start; min-width: 0; display: flex; align-items: center; height: var(--ctl-h-sm); border-radius: var(--radius-md); color: var(--muted); transition: background-color var(--duration-fast), color var(--duration-fast); }
.sc-tab:only-child { flex-basis: min(100%, 280px); }
.sc-tab:first-child:nth-last-child(2), .sc-tab:first-child:nth-last-child(2) + .sc-tab { flex-basis: calc((100% - 4px) / 2); }
.sc-tab.enter { animation: fade-in var(--duration-base) var(--ease-out) backwards; }
.sc-tab:hover { background: var(--hover); color: var(--text); }
.sc-tab.is-on { background: var(--selected); color: var(--brand); font-weight: 500; }
.sc-tab-go { flex: 1; min-width: 0; height: 100%; display: flex; align-items: center; gap: 8px; padding: 0 8px; border: 0; border-radius: var(--radius-md); background: none; color: inherit; font: inherit; font-size: 12px; cursor: pointer; }
.sc-tab-t { min-width: 0; line-height: 1.45; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-tab .spin, .sc-tab-n { flex: none; }
.sc-x { flex: none; width: 24px; height: 24px; margin-right: 2px; color: inherit; }
.sc-tab:not(.is-on) .sc-x { display: none; }
.sc-x .ic { width: 12px; height: 12px; }
.sc-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--accent); }
.sc-said { display: grid; gap: 4px; }
.sc-cmd { align-self: stretch; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.sc-cmd code { box-sizing: border-box; width: 100%; padding: 8px 12px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); color: var(--text); font-family: var(--mono); font-size: 12px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.sc-runs { align-self: stretch; margin: 0; padding: 0; list-style: none; display: grid; gap: 4px; }
.sc-runs li { display: flex; align-items: center; gap: 8px; }
.sc-runs li > span { flex: 1; }
.sc-runs .btn { flex: none; }
.sc-part { margin: 0; }
.sc-part { flex-basis: 100%; }
.more.has-side { position: relative; }
.sc-dot.is-failed { background: var(--warn); }
.sc-body, .sc-view, .sc-scroll { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.sc-pad { display: grid; gap: 12px; padding: 16px; }
.sc-log { flex: 1; min-height: 0; overflow-y: auto; padding: 16px; scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent; }
.sc-log:focus-visible { outline-offset: -2px; }
.sc-empty { display: grid; gap: 12px; }
.sc-empty[hidden] { display: none; }
.sc-empty h3 { margin: 0; font-size: 14px; font-weight: 600; }
.sc-empty p { margin: 0; line-height: 1.55; }
.sc-empty .ask-chips { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.sc-list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; }
.sc-turn { min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.sc-q { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; line-height: 1.55; }
.sc-now { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 12px; }
.sc-now:empty, .sc-md:empty, .sc-note:empty { display: none; }
.sc-now > * { animation: fade-in var(--duration-base) var(--ease-out) backwards; }
.sc-now .ic { flex: none; width: 13px; height: 13px; }
.sc-md { contain: layout style; }
.sc-did, .sc-ask-box { min-width: 0; margin-bottom: -12px; }
.sc-did { transition: margin-bottom 160ms ease-out; }
.sc-did:has(li, button) { margin-bottom: -4px; }
.sc-steps-head, .sc-steps > li, .sc-ask-box { display: flow-root; }
.sc-steps { margin: 0; padding: 0; list-style: none; }
.sc-step-go { box-sizing: border-box; width: calc(100% + 8px); margin: 0 -4px; min-height: 28px; display: flex; align-items: center; gap: 8px; padding: 0 4px; border: 0; border-radius: var(--radius-md); background: none; color: var(--text); font: inherit; font-size: 12px; text-align: left; }
button.sc-step-go { cursor: pointer; transition: background-color var(--duration-fast); }
button.sc-step-go:hover { background: var(--hover); }
button.sc-step-go:focus-visible { outline-offset: -2px; }
.sc-step-go .ic { flex: none; width: 13px; height: 13px; color: var(--muted); }
.sc-step-go > .ic, .sc-steps-all .ic { width: 11px; height: 11px; transition: transform var(--duration-fast); }
.sc-step-go[aria-expanded=true] > .ic { transform: rotate(90deg); }
.sc-steps-all { color: var(--muted); }
.sc-steps-all > .ic { margin: 0 1px; }
.sc-step-ic { flex: none; width: 13px; height: 13px; display: grid; place-items: center; }
.sc-step-w { flex: none; max-width: 60%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-step-t { flex: 1; color: var(--muted); }
.sc-step-bad { flex: none; }
.sc-step-bad, .sc-step-go.is-bad .sc-step-ic .ic { color: var(--warn); }
.sc-step-note { margin: 4px 4px 4px 21px; color: var(--muted); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.sc-step-left { margin: 4px 4px 4px 21px; }
.sc-step-in { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; margin: 4px 4px 12px 21px; }
.sc-step-in b { font-weight: 500; }
.sc-step-in pre, .sc-ask pre { box-sizing: border-box; margin: 0; padding: 8px 12px; max-height: 180px; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); color: var(--text); font-family: var(--mono); font-size: 12px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.sc-step-in pre + b { margin-top: 4px; }
.sc-ask { display: flex; flex-direction: column; gap: 12px; margin: 4px 0 12px; padding: 12px; border: 1px solid var(--border-strong); border-radius: var(--radius-lg); background: var(--surface-2); font-size: 13px; line-height: 1.5; }
.sc-ask p { margin: 0; overflow-wrap: anywhere; }
.sc-ask > b { display: flex; align-items: center; gap: 8px; font-weight: 600; }
.sc-ask > b > span { min-width: 0; overflow-wrap: anywhere; }
.sc-ask > b .ic { flex: none; width: 14px; height: 14px; }
.sc-ask-bad { color: var(--warn); }
.sc-ask-q { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.sc-ask-opts { display: grid; gap: 4px; }
.sc-ask-opt { height: auto; min-height: var(--ctl-h); flex-direction: column; align-items: flex-start; justify-content: center; gap: 0; padding: 6px 12px; line-height: 1.4; text-align: left; white-space: normal; overflow-wrap: anywhere; }
.sc-ask-opt .small { font-weight: 400; }
.sc-ask-opt[aria-pressed=true], .sc-ask-opt[aria-pressed=true]:hover:not(:disabled) { border-color: var(--brand); background: var(--selected); color: var(--brand); }
.sc-ask-own { width: 100%; box-sizing: border-box; }
.sc-asks { flex: none; width: 16px; height: 16px; display: grid; place-items: center; border-radius: 50%; background: var(--primary); color: var(--on-primary); font-size: 11px; font-weight: 600; line-height: 1; animation: fade-in var(--duration-base) var(--ease-out); }
.sc-acts-how { margin: 0; }
.sc-md > .hv-h { font-size: 14px; }
.sc-md > * + .hv-h { margin-top: 16px; }
.sc-foot { min-height: var(--ctl-h-sm); display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.sc-foot > .sc-acts:last-child { margin-left: auto; }
.sc-wait { min-height: var(--ctl-h-sm); display: inline-flex; align-items: center; gap: 8px; }
.sc-slow { flex-basis: 100%; margin: 0; }
.sc-meta { flex: 1 1 auto; min-width: 0; }
.sc-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.sc-why code { font-size: 12px; }
.sc-why { flex: 1 1 100%; box-sizing: border-box; min-width: 0; max-width: 100%; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; overflow-wrap: anywhere; }
.sc-jump { position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%); box-shadow: var(--float-shadow); animation: fade-in var(--duration-base) var(--ease-out); }
.sc-jump:not(:disabled):active { transform: translateX(-50%) scale(.97); }
.sc-jump[hidden] { display: none; }
.sc-jump .ic { transform: rotate(90deg); }
.sc-compose { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 12px 16px; border-top: 1px solid var(--border); }
/* WHY: the gap under the box is part of its height, and what follows gives its own gap back, so a box that opens or closes never adds or drops a gap in one step. */
.sc-give-box { display: flow-root; }
.sc-give-box:empty { display: none; }
.sc-give-box:not(:empty) + .sc-note:not(:empty), .sc-give-box:not(:empty) + .sc-note:empty + .sc-box { margin-top: -8px; }
.sc-give { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; margin-bottom: 8px; padding: 12px; border-radius: var(--radius-lg); background: var(--surface-2); font-size: 13px; line-height: 1.5; }
.sc-give > p { margin: 0; }
.sc-give > b { font-weight: 600; }
.sc-give.is-taken { flex-direction: row; flex-wrap: wrap; align-items: center; padding: 4px 4px 4px 12px; color: var(--muted); font-size: 12px; }
.sc-give-said { flex: 1 1 160px; display: flex; align-items: center; gap: 8px; }
.sc-give-said .ic { flex: none; width: 13px; height: 13px; }
.sc-give-line { box-sizing: border-box; width: 100%; padding: 8px 12px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); font-family: var(--mono); font-size: 12px; overflow-wrap: anywhere; user-select: all; }
.sc-give-text { box-sizing: border-box; width: 100%; min-height: 96px; max-height: min(260px, 32vh); padding: 8px 12px; border: 1px solid var(--border-strong); border-radius: var(--radius-md); background: var(--surface); color: var(--text); font: inherit; resize: none; field-sizing: content; }
.sc-give-picks { align-self: stretch; display: grid; gap: 4px; max-height: 108px; overflow-y: auto; }
.sc-give-pick { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 24px; cursor: pointer; }
.sc-give-pick input { flex: none; margin: 0; }
.sc-box { display: flex; flex-direction: column; border: 1px solid var(--border-strong); border-radius: var(--radius-lg); background: var(--surface); transition: border-color var(--duration-fast); }
.sc-box:focus-within { border-color: var(--focus); }
.sc-quotes:empty { display: none; }
.sc-quotes { display: grid; align-content: start; gap: 4px; padding: 8px 8px 0; }
.sc-quotes > p { margin: 0; padding: 0 4px; }
.sc-quote { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 28px; padding-left: 8px; border-left: 2px solid var(--accent); border-radius: 2px var(--radius-sm) var(--radius-sm) 2px; background: var(--surface-2); font-size: 12px; }
.sc-quote > .sc-tab-t { flex: 1; }
.sc-quote > .small { flex: none; }
.sc-quoted { margin-bottom: 8px; padding-left: 8px; border-left: 2px solid var(--border-strong); color: var(--muted); font-size: 12px; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; }
::highlight(sc-quote) { background-color: color-mix(in srgb, var(--accent) 24%, transparent); }
.sc-turn :is(.sc-now, .sc-foot), .hv-msgs :is(.hv-who, .hv-tools, .hv-earlier, .hv-start, .hv-all) { user-select: none; }
.hv-conv { position: relative; }
.sc-offer { position: absolute; z-index: 3; display: flex; gap: 2px; margin: 0; padding: 4px; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface); box-shadow: var(--float-shadow); white-space: nowrap; user-select: none; opacity: 0; visibility: hidden; transition: opacity 120ms var(--ease-out), visibility 120ms; }
.sc-offer.on { opacity: 1; visibility: visible; }
.sc-input { display: block; box-sizing: border-box; width: 100%; min-height: 56px; max-height: 168px; padding: 8px 12px; border: 0; background: none; color: var(--text); font: inherit; font-size: 13px; line-height: 1.55; resize: none; field-sizing: content; }
.sc-input:focus, .sc-input:focus-visible { outline: none; box-shadow: none; }
.sc-input::placeholder { color: var(--muted); }
.sc-pics, .sc-seen { display: grid; margin-bottom: -8px; }
.sc-pics > *, .sc-seen > * { margin: 0 0 8px; }
.sc-files-box { display: grid; grid-template-columns: minmax(0, 1fr); }
.sc-files-box > * { margin: 8px 8px 0; }
.sc-files-box > p { margin-inline: 12px; line-height: 1.5; }
.sc-files-box > .sc-file-note { color: var(--warn); overflow-wrap: anywhere; }
.sc-files { display: flex; gap: 8px; min-width: 0; padding: 0; list-style: none; }
.sc-file { position: relative; flex: 0 1 176px; box-sizing: border-box; min-width: 0; display: flex; align-items: center; gap: 8px; height: 50px; padding-right: 8px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); color: var(--text); font-size: 12px; overflow: hidden; }
.sc-file.is-pic { flex: none; gap: 0; }
.sc-file:has(> .sc-x) { padding-right: 0; }
.sc-file:has(> .sc-x):not(.is-pic) { min-width: 82px; }
.sc-file:has(> .sc-x):not(.is-pic) > .sc-file-face { width: 32px; }
.sc-file > .sc-tab-t { flex: 1; }
.sc-file > .sc-x { width: 28px; height: 48px; margin: 0; border-radius: 0; color: var(--muted); }
.sc-file > .sc-x:focus-visible { outline-offset: -2px; box-shadow: none; }
.sc-file.enter { animation: fade-in var(--duration-base) var(--ease-out) backwards; }
.sc-file-face { flex: none; width: 48px; height: 48px; display: grid; place-items: center; background: var(--surface-2); color: var(--muted); }
.sc-file-img { display: block; width: 48px; height: 48px; object-fit: cover; transition: opacity var(--duration-base) var(--ease-out); }
.sc-file-face > * { grid-area: 1 / 1; }
.is-reading .sc-file-img { opacity: .4; }
.sc-file-bar { position: absolute; left: 0; bottom: 0; height: 2px; width: 0; background: var(--accent); opacity: 0; transition: width var(--duration-base) linear, opacity var(--duration-base) var(--ease-out); }
.is-reading > .sc-file-bar { opacity: 1; }
.sc-q > .sc-files { flex-wrap: wrap; margin: 0 0 8px; white-space: normal; }
.sc-drop { position: absolute; inset: 8px; z-index: 4; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; border: 2px dashed var(--focus); border-radius: var(--radius-lg); background: color-mix(in srgb, var(--surface) 92%, transparent); color: var(--text); font-size: 13px; font-weight: 500; pointer-events: none; opacity: 0; visibility: hidden; transition: opacity 120ms var(--ease-out), visibility 120ms; }
.sc-drop .ic { width: 20px; height: 20px; }
.sc.is-drop > .sc-drop { opacity: 1; visibility: visible; }
.sc-bar { display: flex; align-items: center; gap: 4px; padding: 4px; }
.sc-bar > .sc-plus { flex: none; width: 32px; height: 36px; }
.sc-who { flex: 0 1 auto; min-width: 0; height: 36px; margin-right: auto; padding: 0 8px; font-weight: 400; }
.sc-who-t { min-width: 0; display: grid; text-align: left; }
.sc-how { color: var(--muted); font-size: 11px; font-weight: 400; }
.sc-who > .ic { flex: none; width: 11px; height: 11px; transform: rotate(90deg); }
.sc-go { flex: none; min-width: 80px; }
.sc-square { width: 10px; height: 10px; border-radius: 2px; background: currentColor; }
.sc-keys { margin: 0; }
.is-answering .sc-keys { visibility: hidden; }
.popover.pop-sc-who { width: min(340px, calc(100vw - 24px)); }
.popover.pop-sc-past { width: min(360px, calc(100vw - 24px)); }
.sc-accts, .sc-past { display: flex; flex-direction: column; margin: 0 -8px; max-height: 320px; overflow-y: auto; }
.sc-vendor { padding: 8px 12px 4px; line-height: 1.45; }
.sc-acct { flex: none; height: auto; min-height: 32px; padding: 4px 12px; gap: 8px; }
.sc-acct[aria-pressed=true] { background: var(--selected); color: var(--brand); font-weight: 500; }
.sc-acct.sc-follow { width: calc(100% + 16px); height: 44px; margin: 0 -8px; }
.sc-follow > .sc-who-t { flex: 1; }
.sc-or { margin: 4px 0 0; }
.sc-acct .sc-acct-why { margin-left: auto; font-weight: 400; text-align: right; }
.sc-models { min-height: 88px; display: flex; flex-direction: column; gap: 8px; padding-top: 12px; border-top: 1px solid var(--border); }
.sc-field { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: var(--ctl-h); }
.sc-field > span { flex: none; }
.sc-read { display: flex; flex-direction: column; gap: 4px; padding-top: 12px; border-top: 1px solid var(--border); }
.sc-read > p { margin: 0; min-height: 4.5em; line-height: 1.5; }
.sc-name { min-width: 0; width: 180px; }
.sc-past-row { flex: none; display: flex; align-items: center; gap: 4px; min-height: 36px; padding-right: 8px; }
.sc-past-row.is-asking { gap: 8px; padding: 4px 12px; }
.sc-past-row.is-asking > span { flex: 1; }
.sc-past-go { flex: 1; min-width: 0; justify-content: space-between; }
.sc-past-go > .small { flex: none; }
.sess-ask-btn .ic { width: 14px; height: 14px; }
.sc-empty .chip-btn { min-height: 28px; transition: opacity var(--duration-fast), filter var(--duration-fast), border-color var(--duration-fast); }
.sc-empty .chip-btn:disabled { opacity: .5; cursor: not-allowed; filter: none; }
.dialog.dialog-beside { --at-left: 24px; --at-top: 24px; --at-width: 760px; --at-height: 600px; --sc-room: 320px; margin: 0; left: var(--at-left); top: var(--at-top); right: auto; bottom: auto; width: calc(var(--at-width) + var(--sc-room)); height: var(--at-height); max-height: none; overflow: hidden; }
.dialog.dialog-beside[open] { display: grid; transition: none; grid-template-columns: calc(var(--at-width) - 2px) minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto; }
.dialog-beside > .dlg-head { grid-area: 1 / 1; }
.dialog-beside > .hv-conv { grid-area: 2 / 1; }
.dialog-beside > .dlg-foot { grid-area: 3 / 1; border-radius: 0 0 0 var(--radius-xl); }
.dialog-beside > .sc { grid-area: 1 / 2 / 4; border-radius: 0 var(--radius-xl) var(--radius-xl) 0; }
.dialog-beside .hv-ask { visibility: hidden; }
.dialog.dialog-beside.is-over { width: var(--at-width); }
.dialog.dialog-beside.is-over[open] { grid-template-columns: minmax(0, 1fr); }
.dialog-beside.is-over > .sc { grid-area: 2 / 1 / 4; border-left: 0; border-radius: 0 0 var(--radius-xl) var(--radius-xl); }
.dialog-beside.is-over .sc-back { display: inline-grid; }
.dialog-beside.is-over .hv-ask { visibility: visible; }
.dialog-beside.is-over.side-on > :is(.hv-conv, .dlg-foot) { visibility: hidden; }
.dialog-beside.is-over:not(.side-on) > .sc { display: none; }
.sc-in { animation: fade-in 180ms var(--ease-out) backwards; }
:where(:root[data-width=narrow], :root[data-width=phone]) {
  .dialog.dialog-split { width: calc(100vw - 24px); height: calc(100dvh - 24px); max-height: none; }
  .dialog.dialog-split[open] { grid-template-columns: minmax(0, 1fr); }
  .dialog-split .hv-ask { display: inline-flex; }
  .sc { grid-area: 2 / 1 / 4; border-left: 0; border-radius: 0 0 var(--radius-xl) var(--radius-xl); }
  .sc-back { display: inline-grid; }
  .dialog-split.side-on > :is(.hv-conv, .dlg-foot) { visibility: hidden; }
  .dialog-split:not(.side-on) > .sc { display: none; }
}
:where(:root[data-width=phone]) {
  .sess-ask-btn { display: none; }
  .more.has-side::after { content: ''; position: absolute; top: 0; right: 0; width: 8px; height: 8px; border-radius: 50%; background: var(--accent); }
  .sc-keys { display: none; }
  .sc-input, .sc-give-text { font-size: 16px; }
  .sc-give-pick { min-height: 40px; }
  .sc-quote { min-height: 36px; }
  button.sc-step-go { min-height: 40px; }
  .sc-ask .btn { min-height: 40px; }
  .sc-ask-own { font-size: 16px; min-height: 40px; }
  .sc-bar > .sc-plus { width: 40px; height: 40px; }
  .sc-who { height: 40px; padding: 0 4px; }
  .sc-who > :first-child:not(.sc-who-t) { display: none; }
  .sc-go { min-width: 72px; }
  .sc-files { flex-wrap: wrap; gap: 4px; }
  .sc-file:has(> .sc-x):not(.is-pic) { flex-basis: 120px; }
  .sc-file > .sc-x { width: 24px; height: 48px; }
  .sc { --ctl-h-sm: 40px; }
  .sc-head { padding: 4px 8px 0; }
  .sc-tabs { margin-inline: 8px; }
  .sc-x { width: 36px; height: 36px; margin-right: 0; }
  .sc-empty .chip-btn { min-height: 40px; padding-inline: 14px; }
  .sc-acct, .sc-past-row { min-height: 40px; }
}
:where(:root[data-width=narrow], :root[data-width=phone]) .hist-grid { grid-template-columns: minmax(0, 1fr); }
:where(:root[data-width=narrow], :root[data-width=phone]) .hist-side { position: static; max-height: none; flex-direction: row; align-items: center; overflow-x: auto; }
:where(:root[data-width=narrow], :root[data-width=phone]) .hist-side-h { display: none; }
:where(:root[data-width=narrow], :root[data-width=phone]) .hist-projs { flex-direction: row; align-items: center; gap: 4px; }
:where(:root[data-width=narrow], :root[data-width=phone]) .hist-catbody > .hist-catps { flex-direction: row; overflow: visible; }
:where(:root[data-width=narrow], :root[data-width=phone]) .hist-proj { width: auto; flex: none; max-width: 16em; }
:where(:root[data-width=narrow], :root[data-width=phone]) :is(.hist-catgrp, .hist-catps) { flex-direction: row; display: flex; gap: 4px; margin-top: 0; }
:where(:root[data-width=narrow], :root[data-width=phone]) .hist-catps .hist-proj { padding-left: 12px; }
:where(:root[data-width=narrow], :root[data-width=phone]) .hist-cathead { display: none; }
:where(:root[data-width=narrow], :root[data-width=phone]) .hist-catbody { display: contents; }
:where(:root[data-width=narrow], :root[data-width=phone]) .hist-catgrp.is-folded .hist-catbody { opacity: 1; visibility: visible; }
:where(:root[data-width=narrow], :root[data-width=phone]) .hist-row { grid-template-columns: auto minmax(0, 1fr); row-gap: 8px; }
:where(:root[data-width=narrow], :root[data-width=phone]) .hist-row .sess-actions { grid-column: 2; }
/* Small motions (2026-10-20): every state change of a control eases over 120 ms, a press shrinks it a little, and what
   appears or goes away fades. Only opacity and transform move, so nothing reflows. */
.icon-btn, .seg-btn, .menu-item, .set-tab, .link-btn, .email-btn { transition: background-color var(--duration-fast), color var(--duration-fast), border-color var(--duration-fast), transform var(--duration-fast); }
.tag-btn { transition: filter var(--duration-fast), transform var(--duration-fast); }
.btn { transition: background-color var(--duration-fast), border-color var(--duration-fast), color var(--duration-fast), transform var(--duration-fast); }
.chip-btn { transition: filter var(--duration-fast), border-color var(--duration-fast), transform var(--duration-fast); }
:is(.btn, .icon-btn, .seg-btn, .set-tab, .chip-btn):not(.drag-handle):active:not(:disabled) { transform: scale(.97); }
.set-link .ic { transition: transform var(--duration-fast); }
.set-link:hover .ic { transform: translateX(2px); }
.icon-btn.row-run.is-done { color: var(--ok); }
.row-run.is-done .ic { animation: pop-in var(--duration-base) var(--ease-out); }
@keyframes pop-in { from { opacity: 0; transform: scale(.6); } }
.tip.is-open .tip-body, .tip-float.is-shown { animation: tip-in var(--duration-fast) var(--ease-out); }
@keyframes tip-in { from { opacity: 0; transform: translateY(2px); } }
.toast.toast-out { box-sizing: border-box; overflow: hidden; animation: toast-out var(--duration-fast) var(--ease-in) forwards; }
@keyframes toast-out { to { opacity: 0; height: 0; min-height: 0; padding-top: 0; padding-bottom: 0; margin-top: -8px; border-width: 0; } }
.set-pane.view-in { animation: view-in var(--duration-base) var(--ease-out) both; }
.set-pane.view-in > * { animation: none; }
/* A dialog closes at once (the page takes clicks again) and only its picture fades out: the browser keeps it in the top
   layer for the transition. Browsers without overlay transitions just close it. */
.dialog, .dialog::backdrop { transition: opacity var(--duration-fast) var(--ease-in), transform var(--duration-fast) var(--ease-in), overlay var(--duration-fast) var(--ease-in) allow-discrete, display var(--duration-fast) var(--ease-in) allow-discrete; }
.dialog[open] { transition: width var(--duration-slow) var(--ease-out); }
/* While it fades out it is no longer modal. Its column layout must not depend on [open], or the content would turn
   into a row mid-fade; the geometry below matches the modal one for engines that drop the modal styles there. */
.dialog { position: fixed; inset: 0; margin: auto; height: fit-content; max-width: none; overflow: auto; flex-direction: column; }
.dialog.dialog-top { margin-top: 96px; max-height: calc(100vh - 120px); }
.dialog:not([open]) { opacity: 0; transform: translateY(4px) scale(.985); pointer-events: none; }
.dialog:not([open])::backdrop { opacity: 0; }
/* Page tabs (2026-10-21): underline tabs across the content width, as GitHub and Vercel draw them. The selected page
   is in full text color with its mark in the accent and a 2px accent line under it; the others are muted. Each label
   reserves its bold width, so picking a tab never moves the ones after it. */
.pages { margin: 4px 0 24px; }
.skp-flow-slot{display:contents}
.skp-flow{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.skp-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.skp-chips .chip b { color: var(--text); font-variant-numeric: tabular-nums; }
.skp-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; interpolate-size: allow-keywords; }
.skp-group > summary { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 16px; cursor: pointer; list-style: none; border-radius: var(--radius-xl); }
.skp-group > summary::-webkit-details-marker { display: none; }
.skp-group > summary:hover { background: var(--hover); }
.skp-group > summary:focus-visible { outline: var(--focus-outline); outline-offset: 2px; box-shadow: var(--focus-ring); }
.skp-group > summary .ic { flex: none; color: var(--muted); transition: transform var(--duration-fast); }
.skp-group[open] > summary .ic { transform: rotate(90deg); }
.skp-group[open] > summary .skp-names { visibility: hidden; }
.skp-title { flex: none; max-width: 70%; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skp-names { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skp-group::details-content { block-size: 0; overflow: clip; transition: block-size .16s var(--ease-out, ease-out), content-visibility .16s allow-discrete; }
.skp-group[open]::details-content { block-size: auto; }
.skp-rows { list-style: none; margin: 0; padding: 0; }
.skp-row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: start; gap: 0 16px; padding: 12px 16px; border-top: 1px solid var(--border); }
.skp-main { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.skp-name { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; overflow-wrap: anywhere; }
.skp-new { background: var(--accent-soft, var(--surface-2)); color: var(--accent); }
.skp-hint, .skp-say { margin: 0; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
.skp-hint { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.skp-say { font-size: 12px; }
.skp-say .link-btn { text-align: left; font-size: 12px; }
.skp-calls { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; max-width: 320px; }
.skp-calls .chip { min-height: 24px; color: var(--text); }
.skp-calls .chip .ic { width: 12px; height: 12px; color: var(--muted); }
.skp-call { overflow: hidden; text-overflow: ellipsis; }
.skp-eye { width: 28px; height: 28px; margin: -4px -4px 0 -8px; }
span.skp-eye { display: grid; place-items: center; color: var(--faint); }
.skp-tip { margin: 0; padding: 0 16px 12px 40px; color: var(--muted); font-size: 13px; }
.skp-tip .ic { width: 16px; height: 16px; vertical-align: -3px; }
.skp-tip .link-btn { font-size: 13px; }
.skp-ask { grid-column: 1 / -1; }
.skp-ask > .reveal-in { padding-bottom: 0; }
.skp-ask-box { margin-top: 12px; padding: 12px; border-radius: var(--radius-md); background: var(--surface-2); font-size: 13px; }
.skp-ask-box p { margin: 0 0 4px; overflow-wrap: anywhere; }
.skp-ask-box .btn-row { display: flex; gap: 8px; margin-top: 12px; }
.skp-row.off .skp-name b, .skp-row.off .skp-hint { color: var(--faint); }
.skp-empty { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.skp-empty p { margin: 0; }
.skp-error:not(:empty) { margin-bottom: 12px; }
.skp-any { display: grid; grid-template-rows: 0fr; visibility: hidden; transition: grid-template-rows 160ms, visibility 160ms; }
.skp-any.open { grid-template-rows: 1fr; visibility: inherit; }
.skp-any > div { min-height: 0; overflow: hidden; }
.skp-any .skp-ask-box { margin: 0 0 12px; }
:where(:root[data-width=narrow], :root[data-width=phone]) .skp-row { grid-template-columns: minmax(0, 1fr) auto; }
:where(:root[data-width=narrow], :root[data-width=phone]) .skp-row .skp-eye { grid-area: 1 / 2; }
:where(:root[data-width=narrow], :root[data-width=phone]) .skp-tip { padding-left: 16px; }
:where(:root[data-width=narrow], :root[data-width=phone]) .skp-calls { grid-column: 1 / -1; margin-top: 4px; justify-content: flex-start; max-width: none; }
.tabs { display: flex; align-items: flex-end; gap: 4px; border-bottom: 1px solid var(--border); overflow-x: auto; scrollbar-width: none; }
.tab { position: relative; isolation: isolate; display: inline-flex; align-items: center; gap: 8px; flex: none; height: 44px; padding: 0 12px; border: 0; background: none; color: var(--muted); font: inherit; font-size: 13px; font-weight: 500; white-space: nowrap; cursor: pointer; transition: color var(--duration-fast); }
.tab::before { content: ""; position: absolute; inset: 8px 4px 8px; z-index: -1; border-radius: var(--radius-md); background: var(--hover); opacity: 0; transition: opacity var(--duration-fast); }
.tab:hover { color: var(--text); }
.tab:hover::before { opacity: 1; }
.tab .ic { width: 16px; height: 16px; color: currentColor; transition: color var(--duration-fast); }
.tab-label { display: inline-grid; }
.tab-label::after { content: attr(data-label); height: 0; overflow: hidden; visibility: hidden; font-weight: 600; }
.tab[aria-selected=true] { color: var(--brand); font-weight: 500; }
.tab[aria-selected=true]::after { content: ""; position: absolute; left: 10px; right: 10px; bottom: 0; height: 2px; border-radius: var(--radius-sm) var(--radius-sm) 0 0; background: var(--accent); animation: tab-line var(--duration-slow) var(--ease-out); }
@keyframes tab-line { from { opacity: 0; transform: scaleX(.3); } }
.tab:focus-visible { outline: var(--focus-outline); outline-offset: -5px; border-radius: var(--radius-md); }
.tab-count { min-width: 20px; padding: 0 8px; border-radius: var(--radius-pill); background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--border); color: var(--muted); font-size: 12px; font-weight: 500; line-height: 18px; text-align: center; }
.tab[aria-selected=true] .tab-count { background: var(--selected); box-shadow: none; color: var(--brand); }
.tab-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--ok-bar); box-shadow: 0 0 0 3px var(--ok-soft); }
.tab .seg-badge { margin-left: 0; }
.tab .spin { width: 16px; height: 16px; }

/* Pages other than Accounts open the same way: a title with its actions on the right, one line saying what the page
   is for, then the content in surfaces. A section inside a page has a small heading with more room above than below. */
.page > .section-head { margin-bottom: 4px; min-height: var(--ctl-h); }
.page > .section-head h2 { font-size: 20px; letter-spacing: -0.015em; }
.page > .section-head + p { margin-bottom: 20px; max-width: 860px; color: var(--muted); font-size: 13px; line-height: 1.6; }
.page-sec { margin: 28px 0 12px; font-size: 13px; font-weight: 600; color: var(--text); }
.page-sec-head { display: flex; flex-direction: column; gap: 4px; margin: 28px 0 12px; }
.page-sec-head .page-sec { margin: 0; }

/* Auto Handoff's status card: its mark, on or off in words, what that means, and the one action that changes it. On,
   it takes a green edge and tint, so the state reads before the words. */
.hp-status { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 16px; padding: 20px 20px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); transition: background-color var(--duration-slow), border-color var(--duration-slow); }
.hp-status-ic { display: grid; place-items: center; width: 42px; height: 42px; border-radius: var(--radius-xl); background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--border); color: var(--muted); }
.hp-status-ic .ic { width: 20px; height: 20px; }
.hp-status-text { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.hp-status-text b { font-size: 16px; font-weight: 600; }
.hp-status-text p { font-size: 13px; line-height: 1.55; }
.hp-status.is-on { border-color: color-mix(in srgb, var(--ok-bar) 40%, var(--border)); background: color-mix(in srgb, var(--ok-soft) 55%, var(--surface)); }
.hp-status.is-on .hp-status-ic { background: var(--ok-soft); box-shadow: none; color: var(--ok); }
.hp-status + :not(.page-sec-head, .page-sec) { margin-top: 12px; }
.page .hp-rules, .page .hp-rows { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); }
.page .hp-rules > li { padding: 12px 16px; min-height: 52px; }
.page .hp-rows li { padding: 12px 16px; }
.hp-rule-text::before { color: var(--faint); }
:where(:root[data-width=narrow], :root[data-width=phone]) .hp-status { grid-template-columns: auto minmax(0, 1fr); }
:where(:root[data-width=narrow], :root[data-width=phone]) .hp-status > :is(.btn, .ua-status-actions) { grid-column: 1 / -1; justify-self: start; }

/* Context tuning on its page: one surface per settings file. Now, the suggestion and what it saves are one strip like
   the Accounts summary; the per-account details sit in the card's foot. */
.tg-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.tg-stats { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); background: var(--surface-2); border: 1px solid var(--border); border-radius: var(--radius-md); overflow: hidden; }
.tg-stat { min-width: 0; padding: 12px 16px; border-left: 1px solid var(--border); }
.tg-stat:first-child { border-left: 0; }
.tg-stats .tune-num { font-size: 20px; font-weight: 600; letter-spacing: -0.02em; line-height: 1.35; white-space: nowrap; }
#tuning-page .tune-acct { gap: 0; margin: 0 0 16px; overflow: hidden; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); }
#tuning-page .tune-group { gap: 12px; padding: 20px 20px; border: 0; border-radius: 0; }
#tuning-page .tune-acct > .tune-details { margin: 0; padding: 12px 20px; border-top: 1px solid var(--border); background: var(--surface-2); }
#tuning-page .tune-acct > .tune-details:first-child { border-top: 0; }
#tuning-page .tune-acct > .tune-details[open] > summary { margin-bottom: 8px; }
:where(:root[data-width=phone]) .tg-stats { grid-auto-flow: row; }
:where(:root[data-width=phone]) .tg-stat { border-left: 0; border-top: 1px solid var(--border); }
:where(:root[data-width=phone]) .tg-stat:first-child { border-top: 0; }

.hidden-bar { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 12px 0 4px; animation: chip-in var(--duration-base) var(--ease-out); }
.hidden-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--fail); flex: none; }
.hidden-chip .ic { width: 12px; height: 12px; }
.ident-name .hidden-chip { margin-left: 4px; }
.group.is-hidden .group-title, .row.is-hidden .name { color: var(--muted); }
.hide-btn .ic { width: 16px; height: 16px; }
.hide-btn.is-on { color: var(--muted); }
.hide-btn:disabled { opacity: .4; cursor: not-allowed; }
.disabled-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 8px 12px; margin-bottom: 12px; border: 1px solid var(--border); border-radius: var(--radius-xl); background: color-mix(in srgb, var(--surface-2) 65%, var(--surface)); animation: chip-in var(--duration-base) var(--ease-out); }
.disabled-bar-title { display: inline-flex; align-items: center; gap: 6px; padding-left: 2px; font-size: 12px; font-weight: 500; color: var(--muted); white-space: nowrap; }
.disabled-bar-title .ic { width: 13px; height: 13px; color: var(--warn-bar); }
.disabled-bar-items { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.disabled-item { display: inline-flex; align-items: center; gap: 6px; min-height: 28px; max-width: 100%; padding: 2px 3px 2px 9px; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface); font-size: 12px; line-height: 1.3; }
.disabled-item.is-readonly { padding-right: 9px; }
.disabled-item .badge-xs { margin-left: -2px; }
.disabled-item-name { font-weight: 500; color: var(--text); white-space: nowrap; }
.disabled-item-meta { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); white-space: nowrap; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.disabled-item-meta::before { content: "·"; color: var(--faint); flex: none; }
.disabled-resume { display: inline-flex; align-items: center; gap: 4px; flex: none; height: 22px; padding: 0 8px; margin-left: 2px; border: 0; border-radius: calc(var(--radius-lg) - 3px); background: var(--accent-soft); color: var(--accent); font: inherit; font-size: 12px; font-weight: 500; line-height: 1; cursor: pointer; white-space: nowrap; transition: background-color var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out); }
.disabled-resume .ic { width: 11px; height: 11px; }
.disabled-resume:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 18%, var(--surface)); }
.disabled-resume:active:not(:disabled) { background: color-mix(in srgb, var(--accent) 24%, var(--surface)); transform: scale(.97); }
.disabled-resume:focus-visible { outline: var(--focus-outline); outline-offset: 1px; box-shadow: var(--focus-ring); }
.disabled-resume:disabled { opacity: .55; cursor: progress; transform: none; }
:where(:root[data-width=phone]) .disabled-item { flex-wrap: wrap; row-gap: 4px; }
:where(:root[data-width=phone]) .disabled-resume { height: 26px; padding: 0 10px; }

/* Unattended Mode (spec §3.37): the status card (green while on, amber while paused), the chooser under it, the
   Schedule's rows of day chips and times, and what sessions left for the user, grouped by session. Parts that come
   and go are animated from the script (uaPatch); these rules only lay them out. */
.ua-badge { gap: 8px; border-color: color-mix(in srgb, var(--ok-bar) 45%, var(--border-strong)); background: color-mix(in srgb, var(--ok-soft) 70%, var(--surface)); color: var(--ok); }
.ua-badge .ic { width: 15px; height: 15px; }
.ua-badge:hover { border-color: var(--ok-bar); }
.ua-badge.is-calm { border-color: var(--border-strong); background: var(--surface-2); color: var(--muted); }
.ua-badge.is-calm:hover { border-color: var(--btn-hover-border); color: var(--text); }
.ua-badge.is-paused { border-color: color-mix(in srgb, var(--warn-bar) 45%, var(--border-strong)); background: color-mix(in srgb, var(--warn-soft) 65%, var(--surface)); color: var(--warn); }
.ua-badge.is-paused:hover { border-color: var(--warn-bar); }
.ua-status.is-paused { border-color: color-mix(in srgb, var(--warn-bar) 40%, var(--border)); background: color-mix(in srgb, var(--warn-soft) 50%, var(--surface)); }
.ua-status.is-paused .hp-status-ic { background: var(--warn-soft); box-shadow: none; color: var(--warn); }
.ua-status-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.ua-toggle-card { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px 16px; margin: 12px 0; padding: 14px 16px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); }
.ua-toggle-copy { flex: 1 1 260px; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ua-toggle-copy b { font-size: 14px; font-weight: 600; }
.ua-toggle-copy p { margin: 0; }
.ua-ask-prompt { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; margin: 0 0 12px; padding: 10px 14px; border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--border)); border-radius: var(--radius-lg); background: var(--accent-soft); }
.ua-ask-prompt span { font-size: 13px; }
.ua-status-rest { font-weight: 500; color: var(--text); }
.ua-chooser { max-width: 560px; margin-top: 12px; padding: 16px 16px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); }
.ua-chooser-title { font-weight: 600; margin-bottom: 8px; }
.ua-opts { display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px; }
.ua-opt { display: flex; align-items: center; gap: 12px; min-height: 40px; padding: 4px 12px; border-radius: var(--radius-sm); cursor: pointer; transition: background-color var(--duration-fast); }
.ua-opt:hover { background: var(--hover); }
.ua-opt.is-on { background: var(--accent-soft); }
.ua-radio { display: inline-flex; align-items: center; gap: 12px; padding: 0; border: 0; background: none; color: var(--text); font: inherit; cursor: pointer; min-width: 9.5em; text-align: left; }
.ua-radio:focus-visible { outline: var(--focus-outline); outline-offset: 3px; border-radius: var(--radius-sm); }
.ua-dot { flex: none; width: 16px; height: 16px; border-radius: 50%; border: 1.5px solid var(--border-strong); background: var(--surface); transition: border-color var(--duration-fast), box-shadow var(--duration-fast); }
.ua-radio[aria-checked=true] .ua-dot { border-color: var(--accent); box-shadow: inset 0 0 0 3.5px var(--surface), inset 0 0 0 8px var(--accent); }
.ua-when { margin-left: auto; font-size: 13px; white-space: nowrap; font-variant-numeric: tabular-nums; }
input.ua-time { width: 4.6em; height: var(--ctl-h-sm); padding: 0 8px; border: 1px solid var(--border-strong); border-radius: var(--radius-md); background: var(--surface); color: var(--text); font: inherit; font-size: 13px; font-variant-numeric: tabular-nums; text-align: center; transition: border-color var(--duration-fast), box-shadow var(--duration-fast); }
input.ua-time:hover:not(:disabled) { border-color: var(--btn-hover-border); }
input.ua-time:focus { border-color: var(--focus); outline: none; box-shadow: var(--focus-ring); }
input.ua-time:invalid { border-color: var(--fail); }
input.ua-time:disabled { background: var(--surface-2); color: var(--faint); }
input.ua-time::placeholder { color: var(--faint); }
.ua-slots, .ua-cover, .ua-items { list-style: none; margin: 0; padding: 0; }
.ua-slots { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); }
.ua-slot { display: flex; align-items: center; flex-wrap: wrap; gap: 12px 16px; padding: 12px 12px 12px 16px; border-top: 1px solid var(--border); }
.ua-slot:first-child { border-top: 0; }
.ua-slot-name { min-width: 7em; font-weight: 600; }
.ua-days { display: inline-flex; gap: 4px; }
.ua-day { display: inline-grid; place-items: center; min-width: 30px; height: 30px; padding: 0 8px; border: 1px solid var(--border-strong); border-radius: var(--radius-pill); background: var(--surface); color: var(--muted); font: inherit; font-size: 12px; cursor: pointer; transition: background-color var(--duration-fast), border-color var(--duration-fast), color var(--duration-fast); }
.ua-day:hover:not(:disabled) { border-color: var(--btn-hover-border); color: var(--text); }
.ua-day[aria-pressed=true] { background: var(--selected); border-color: transparent; color: var(--brand); font-weight: 500; }
.ua-day:disabled { cursor: default; }
.ua-day[aria-pressed=false]:disabled { opacity: .5; }
.ua-day:focus-visible { outline: var(--focus-outline); outline-offset: 1px; box-shadow: var(--focus-ring); }
.ua-times { display: inline-flex; align-items: center; gap: 8px; }
.ua-dash { color: var(--muted); }
.ua-night { animation: fade-in var(--duration-base) var(--ease-out); }
.ua-del { margin-left: auto; }
.ua-del .ic { width: 15px; height: 15px; }
.ua-add-row { margin-top: 12px; }
.ua-empty { gap: 8px; }
.ua-empty .ic, .ua-first .ic { width: 15px; height: 15px; flex: none; }
.ua-first { margin-top: 12px; }
#unattended-page > .note:not(.ua-first, .ua-empty) { margin-bottom: 12px; }
.ua-sec-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.ua-sec-row .tab-count { margin-left: 4px; vertical-align: 1px; }
.ua-groups { display: flex; flex-direction: column; }
.ua-proj { margin-bottom: 20px; }
.ua-proj-head { display: flex; align-items: center; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; margin-bottom: 8px; }
.ua-proj-who { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 12px; min-width: 0; }
.ua-proj-name { display: inline-flex; align-items: center; gap: 8px; margin: 0; font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.ua-proj-name .ic { width: 15px; height: 15px; flex: none; color: var(--muted); }
.ua-proj-sessions > .ua-group:last-child { margin-bottom: 0; }
.ua-fold { margin-top: 8px; }
.ua-fold-btn { margin-left: -4px; font-size: 13px; color: var(--muted); }
.ua-fold-btn:hover { color: var(--text); }
.ua-fold-btn .chev { width: 12px; height: 12px; }
.ua-fold-body { margin-top: 8px; }
.ua-fold-note { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; margin: 0 0 8px; }
.ua-fold-note p { margin: 0; }
.ua-done-fold { margin-top: 0; }
.ua-done-list { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); }
.ua-urgent { margin: 20px 0 8px; scroll-margin-top: 16px; }
.ua-urgent-list { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); }
.ua-urgent-item { transition: opacity var(--duration-fast) var(--ease-out); }
.ua-urgent-item.is-seen { opacity: .62; }
.ua-urgent-item.is-seen:hover, .ua-urgent-item.is-seen:focus-within { opacity: 1; }
@media (prefers-reduced-motion: reduce) { .ua-urgent-item { transition: none; } }
.ua-item-meta { flex-wrap: wrap; }
.ua-group { margin-bottom: 12px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); }
.ua-group-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 12px 12px 16px; background: var(--surface-2); border-bottom: 1px solid var(--border); border-radius: var(--radius-xl) var(--radius-xl) 0 0; }
.ua-group-who { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 12px; min-width: 0; }
.ua-cwd { font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
.ua-item { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 16px; padding: 12px 12px 12px 16px; border-top: 1px solid var(--border); }
.ua-item:first-child { border-top: 0; }
.ua-card { border-top: 1px solid var(--border); }
.ua-card:first-child { border-top: 0; }
.ua-card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px 0 16px; }
.ua-card-items { margin: 4px 12px 10px 16px; border-left: 2px solid var(--border); }
.ua-card-items .ua-item { padding-left: 14px; }
.ua-item-meta { display: flex; align-items: center; gap: 8px; grid-column: 1; }
.ua-text { grid-column: 1; margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.55; }
.ua-text.is-clamped { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 5; overflow: hidden; }
.ua-item-actions { grid-column: 2; grid-row: 1 / span 2; display: flex; align-items: flex-start; gap: 12px; }
.ua-cover { display: flex; flex-direction: column; gap: 8px; font-size: 13px; color: var(--muted); }
.ua-cover li::before { content: "·"; margin-right: 8px; color: var(--faint); }
.ua-cover-row { display: flex; align-items: baseline; flex-wrap: wrap; gap: 6px 8px; }
.ua-cover-row::before { margin-right: 0; }
.ua-cover-row .btn { margin-left: 4px; }
.ua-agy-preview { max-width: 720px; margin-top: 10px; padding: 14px 16px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); display: flex; flex-direction: column; gap: 10px; }
.ua-agy-preview .diff { margin: 0; max-height: 220px; overflow: auto; }
.ua-here-list { list-style: none; margin: 0; padding: 0; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); }
.ua-here-row { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; padding: 12px 16px; border-top: 1px solid var(--border); }
.ua-here-row:first-child { border-top: 0; }
.ua-here-hint { gap: 8px; margin-top: 12px; }
/* Answer Wait (ADR-0077): the label, then a row of choices that wraps under it on a narrow page; on a phone the
   choices make a grid of three, so "Never" is never hidden behind a sideways scroll. */
.ua-wait { justify-content: flex-start; flex-wrap: wrap; gap: 8px 16px; padding: 12px 16px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl); box-shadow: var(--shadow); }
.ua-wait .seg { max-width: 100%; }
.ua-wait .seg-btn { white-space: nowrap; }
:where(:root[data-width=phone]) .ua-wait .seg { display: grid; grid-template-columns: repeat(3, 1fr); width: 100%; height: auto; }
:where(:root[data-width=phone]) .ua-wait .seg-btn { justify-content: center; height: calc(var(--ctl-h-sm) - 4px); padding: 0 8px; }
.ua-here-hint .ic { width: 15px; height: 15px; flex: none; }
:where(:root[data-width=narrow], :root[data-width=phone]) .ua-item { grid-template-columns: minmax(0, 1fr); }
:where(:root[data-width=narrow], :root[data-width=phone]) .ua-item-actions { grid-column: 1; grid-row: auto; }
:where(:root[data-width=phone]) .ua-del { margin-left: 0; }
:where(:root[data-width=phone]) .ua-badge span { display: none; }
@media (prefers-reduced-motion: reduce) { .ua-opt, .ua-dot, .ua-day, input.ua-time { transition: none; } .ua-night { animation: none; } }

.kbd-inline { font-family: var(--mono); font-size: 11px; line-height: 16px; color: var(--muted); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 0 4px; margin-left: 4px; }
.dialog.dialog-pal { width: min(620px, calc(100vw - 24px)); flex-direction: column; }
.pal-head { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--border); }
.pal-ic { flex: none; color: var(--muted); }
.dialog .pal-input, .dialog .pal-input:focus, .dialog .pal-input:focus-visible { flex: 1; min-width: 0; height: 32px; padding: 0; border: 0; box-shadow: none; outline: none; background: none; color: var(--text); font: inherit; font-size: 16px; outline: none; }
.pal-input::-webkit-search-cancel-button { display: none; }
.pal-list { overflow-y: auto; overscroll-behavior: contain; padding: 8px; display: flex; flex-direction: column; gap: 0; max-height: min(56vh, 460px); }
.pal-group { padding: 8px 12px 4px; font-size: 11px; font-weight: 600; color: var(--muted); }
.pal-opt { display: flex; align-items: center; gap: 12px; min-height: 38px; padding: 4px 12px; border-radius: var(--radius-sm); color: var(--text); cursor: pointer; transition: background-color var(--duration-fast) var(--ease-out); }
.pal-opt[aria-selected=true] { background: var(--selected); color: var(--text); }
.pal-opt[aria-disabled=true] { color: var(--faint); cursor: not-allowed; }
.pal-kind { flex: none; min-width: 52px; font-size: 11px; line-height: 18px; color: var(--muted); border: 1px solid var(--border); border-radius: var(--radius-pill); padding: 0 8px; text-align: center; }
.pal-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.pal-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pal-also { font-size: 11px; color: var(--muted); }
.pal-where { flex: none; max-width: 42%; font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pal-opt mark { background: var(--accent-soft); color: inherit; border-radius: var(--radius-sm); padding: 0 0; }
.pal-more .pal-main, .pal-hist .pal-title, .pal-ai .pal-title { color: var(--accent); }
.pal-hist { margin-top: 4px; }
.pal-none { padding: 16px 12px 4px; margin: 0; }
.pal-foot { padding: 8px 16px; border-top: 1px solid var(--border); background: var(--surface-2); border-radius: 0 0 var(--radius-xl) var(--radius-xl); }
[data-width=narrow] .pal-where, [data-width=narrow] .pal-foot { display: none; }
.dialog.dialog-cmds { width: min(760px, calc(100vw - 24px)); flex-direction: column; }
.cmd-list { overflow-y: auto; overscroll-behavior: contain; padding: 4px 8px 12px; height: min(62vh, 560px); }
.cmd-intro { margin: 8px 12px 4px; }
.cmd-rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.cmd-row { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border-top: 1px solid var(--border); }
.cmd-row:first-child { border-top: 0; }
.cmd-line, .cmd-ex { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cmd-usage { flex: 1; min-width: 0; color: var(--text); font-weight: 600; overflow-wrap: anywhere; }
.cmd-desc { color: var(--muted); font-size: 12px; }
.cmd-ex { font-size: 12px; color: var(--muted); }
.cmd-ex code { min-width: 0; color: var(--text); background: var(--surface-2); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 0 8px; overflow-wrap: anywhere; }
.cmd-ex-label { flex: none; }
.cmd-open { flex: none; font-size: 12px; }
.cmd-copy { flex: none; }
.cmd-copy.is-done { color: var(--ok); }
.cmd-none { padding: 16px 12px; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.cmd-none p { margin: 0; }
.cmd-none .link-btn { display: inline-flex; align-items: center; gap: 4px; }
.find-flash { animation: find-flash var(--duration-slow) var(--ease-in) backwards; animation-delay: 1s; border-radius: var(--radius-md); }
@keyframes find-flash { from { box-shadow: 0 0 0 6px var(--accent-soft); background: var(--accent-soft); } to { box-shadow: 0 0 0 6px transparent; background: transparent; } }
.orca-card-slot { display: block; margin-bottom: 16px; transition: opacity 150ms var(--ease-out); }
.orca-card-slot:empty { display: none; margin-bottom: 0; }
.orca-card { padding: 16px 20px; gap: 12px; transition: opacity 150ms var(--ease-out), border-color 150ms var(--ease-out); }
.orca-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.orca-head h3 { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; }
.orca-head-actions { margin-left: auto; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.orca-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; transition: opacity 150ms var(--ease-out); }
.orca-select-wrap { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.orca-select { width: auto; min-width: 210px; max-width: 100%; }
.orca-card .note { flex-wrap: nowrap; align-items: center; }
.orca-card .note .ic { flex: none; }
.orca-note-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.orca-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; min-width: 0; }
.orca-meta code { min-width: 0; overflow-wrap: anywhere; word-break: break-word; }
.orca-pre { margin: 8px 0 0; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-2); font-family: var(--mono); font-size: 12px; line-height: 18px; overflow-x: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
.orca-manual { margin-top: 2px; min-width: 0; max-width: 100%; }
.orca-manual > summary { cursor: pointer; color: var(--muted); font-size: 12px; user-select: none; list-style: none; display: inline-flex; align-items: center; gap: 4px; }
.orca-manual > summary::-webkit-details-marker { display: none; }
.orca-manual > summary:hover { color: var(--text); }
.orca-manual > .copy, .orca-manual > div { margin-top: 8px; }
.orca-grants { display: flex; flex-direction: column; gap: 8px; min-width: 0; max-width: 100%; margin: 10px 0; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-2); }
.orca-grant-row { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.orca-grant-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; font-size: 13px; }
.orca-grant-head code, .orca-grants code { font-size: 12px; min-width: 0; max-width: 100%; overflow-wrap: anywhere; word-break: break-word; }
.orca-grant-desc { color: var(--muted); font-size: 12px; line-height: 17px; min-width: 0; overflow-wrap: anywhere; word-break: break-word; }
.orca-plugin-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
@media (prefers-reduced-motion: reduce) { .find-flash { animation: none; } .pal-opt, .orca-card-slot, .orca-card, .orca-row { transition: none; } }
@media (prefers-reduced-motion: reduce) {
  .sk, .spin, .hidden-bar, .disabled-bar, .is-spinning svg, .toast, .toast.bump, .toast.toast-out, .view-in > *, .set-pane.view-in, .row.flash, .sess-row.flash, .sess-msg, .seg-badge, .card.flash, .pulse, .sess-busy .sess-dot, .over-spin, .sess-over.is-new, .sess-over.is-leaving, .menu, .menu.float-out, .dialog[open], .dialog[open]::backdrop, .enter, .fade-in, .hist-list.swap-in, .tip-body, .tip-float, .row-run.is-done .ic, .tab[aria-selected=true]::after { animation: none; }
  .skp-group::details-content { transition: none; }
  .skp-group > summary .ic, .bar > span, .chev, .row, .sess-row, .over-opt, .sess-copy, .hist-row, .hist-cont, .hist-proj, .hist-catbody, .hist-opt, .hist-list, .icon-btn, .seg-btn, .menu-item, .set-tab, .link-btn, .tag-btn, .email-btn, .btn, .chip-btn, .disabled-resume, .set-link .ic, .dialog, .dialog[open], .dialog::backdrop, .tab, .tab::before, .tab .ic, .hp-status { transition: none; }
  .sc-tab.enter, .sc-file.enter, .sc-now > *, .sc-jump, .sc-in, .sc-asks { animation: none; }
  .sc-tab, .sc-box, .sc-offer, .sc-drop, .sc-file-img, .sc-file-bar, .sc-did, button.sc-step-go, .sc-step-go .ic { transition: none; }
  .btn.sc-jump:active:not(:disabled) { transform: translateX(-50%); }
  :is(.btn, .icon-btn, .seg-btn, .set-tab, .chip-btn, .disabled-resume):active:not(:disabled), .set-link:hover .ic, .dialog:not([open]) { transform: none; }
}
`
