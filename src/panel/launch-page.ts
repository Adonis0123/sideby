// The confirmation page of an Orca Launch Link (spec §3.55, ADR-0114). Opening it starts nothing: only its button
// sends the POST, with the Panel token and a one-time confirmation the server issued for this page.
import { FAVICON_VERSION } from './page.ts'
import { pageStyles } from './page-styles.ts'
import type { ResolvedTheme } from './theme.ts'

export type LaunchPageLang = 'en' | 'zh'

export interface LaunchPageOptions {
  basePath: string
  nonce: string
  theme: ResolvedTheme
  lang: LaunchPageLang
  state: 'ok' | 'expired' | 'unknown'
  id?: string
  token?: string
  confirm?: string
  title?: string
  repo?: string
  agent?: string
  prompt?: string
  expiresAt?: number
}

const TEXT = {
  en: {
    page: 'Start in Orca',
    lead: 'Opening this link starts an agent in Orca with the prompt below, once; within 10 minutes it does not start a second one.',
    repo: 'Folder',
    agent: 'Agent',
    expires: 'Link valid until',
    prompt: 'Prompt',
    open: 'Open in Orca',
    again: 'Start another in Orca',
    starting: 'Starting in Orca…',
    started: 'Started in Orca and brought it to the front. You can close this page.',
    recent:
      'This link already started an agent in the last 10 minutes; nothing new was started. Press the button for another one.',
    as: ' Opened as: ',
    failed: 'Nothing was started.',
    expired: 'This link has expired. Ask for a new one; nothing was started.',
    unknown: 'This link is unknown on this computer: it was mistyped, made on another computer, or removed.',
    'bad-confirm': 'This confirmation is too old. Reload the page and press the button again.',
    'bad-token': 'The Panel restarted. Reload the page and press the button again.',
    'repo-gone': 'The folder no longer exists, so nothing was started.',
    'orca-unavailable': 'Orca is not running or did not answer. Open Orca and press the button again.',
    'orca-refused': 'Orca refused the launch:',
    network: 'The Panel did not answer. Check that it is still running, then reload this page.',
  },
  zh: {
    page: '在 Orca 里启动',
    lead: '打开这个链接就会在 Orca 里启动一个 agent，并带上下面的 prompt；10 分钟内重复打开不会再开第二个。',
    repo: '目录',
    agent: 'Agent',
    expires: '链接有效期至',
    prompt: 'Prompt',
    open: '在 Orca 打开',
    again: '再开一个',
    starting: '正在 Orca 里启动…',
    started: '已在 Orca 里打开并切到前面，可以关掉这个页面。',
    recent: '10 分钟内这个链接已经开过一个会话，这次没有再开。需要再开一个就按下面的按钮。',
    as: '打开方式：',
    failed: '没有启动任何东西。',
    expired: '这个链接已过期，请重新生成一个；没有启动任何东西。',
    unknown: '这台电脑上没有这个链接：可能链接抄错了、是在别的电脑上生成的，或已被删除。',
    'bad-confirm': '这次确认已失效。请刷新页面后再按一次按钮。',
    'bad-token': 'Panel 重启过了。请刷新页面后再按一次按钮。',
    'repo-gone': '目录已经不存在，所以没有启动。',
    'orca-unavailable': 'Orca 没在运行或没有回应。打开 Orca 后再按一次按钮。',
    'orca-refused': 'Orca 拒绝了这次启动：',
    network: 'Panel 没有回应。确认它还在运行，再刷新本页。',
  },
} as const

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

const STYLE = `
.launch { max-width: 760px; margin: 0 auto; padding: 32px var(--gutter) 48px; display: grid; gap: 16px; }
.launch h1 { font-size: 20px; font-weight: 600; }
.launch .card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 16px; display: grid; gap: 12px; }
.launch dl { display: grid; grid-template-columns: max-content 1fr; gap: 8px 16px; margin: 0; }
.launch dt { color: var(--muted); }
.launch dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.launch pre { margin: 0; max-height: 50vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--mono); font-size: 12px; line-height: 1.55; background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 12px; }
.launch .note { border-radius: var(--radius-md); padding: 10px 12px; border: 1px solid var(--border); opacity: 0; transition: opacity var(--duration-base) var(--ease-out); }
.launch .note.shown, .launch p.note.warn { opacity: 1; }
.launch .note[hidden] { display: none; }
.launch .note.ok { background: var(--ok-soft); border-color: var(--ok); }
.launch .note.fail { background: var(--fail-soft); border-color: var(--fail); }
.launch .note.warn { background: var(--warn-soft); border-color: var(--warn); }
.launch .actions { display: flex; gap: 12px; align-items: center; }
@media (prefers-reduced-motion: reduce) { .launch .note { transition: none; } }
`

export function renderLaunchPage(o: LaunchPageOptions): string {
  const t = TEXT[o.lang]
  const head = `<!doctype html>
<html lang="${o.lang === 'zh' ? 'zh-CN' : 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${esc(o.title ? `${o.title} · ${t.page}` : t.page)}</title>
<link rel="icon" href="${esc(o.basePath)}/favicon.svg?v=${FAVICON_VERSION}">
<style nonce="${esc(o.nonce)}">${pageStyles(o.theme)}${STYLE}</style>
</head>
<body>
<main class="launch">
<h1>${esc(o.title || t.page)}</h1>
`
  if (o.state !== 'ok')
    return `${head}<p class="note warn" role="alert">${esc(o.state === 'expired' ? t.expired : t.unknown)}</p>
</main>
</body>
</html>`
  const expires = new Date((o.expiresAt ?? 0) * 1000).toLocaleString(o.lang === 'zh' ? 'zh-CN' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  const messages = JSON.stringify(t).replace(/</g, '\\u003c')
  return `${head}<p class="muted">${esc(t.lead)}</p>
<section class="card">
<dl>
<dt>${esc(t.repo)}</dt><dd><code>${esc(o.repo ?? '')}</code></dd>
<dt>${esc(t.agent)}</dt><dd>${esc(o.agent ?? '')}</dd>
<dt>${esc(t.expires)}</dt><dd>${esc(expires)}</dd>
</dl>
<div class="muted small">${esc(t.prompt)}</div>
<pre>${esc(o.prompt ?? '')}</pre>
</section>
<div class="actions">
<button type="button" class="btn btn-primary" id="go" data-id="${esc(o.id ?? '')}" data-confirm="${esc(o.confirm ?? '')}">${esc(t.open)}</button>
</div>
<p class="note" id="result" role="status" aria-live="polite" hidden></p>
</main>
<script nonce="${esc(o.nonce)}">
(() => {
  const T = ${messages};
  const TOKEN = ${JSON.stringify(o.token ?? '')};
  const URL_ = ${JSON.stringify(`${o.basePath}/api/orca/launch`)};
  const go = document.getElementById('go');
  const out = document.getElementById('result');
  const show = (kind, text) => {
    out.className = 'note ' + kind;
    out.textContent = text;
    out.hidden = false;
    requestAnimationFrame(() => out.classList.add('shown'));
  };
  const start = async (force) => {
    go.disabled = true;
    go.textContent = T.starting;
    let r, body = {};
    try {
      r = await fetch(URL_, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-sideby-token': TOKEN },
        body: JSON.stringify({ id: go.dataset.id, confirm: go.dataset.confirm, force }),
      });
      body = await r.json().catch(() => ({}));
    } catch {
      show('fail', T.network);
      go.textContent = T.open;
      go.disabled = false;
      return;
    }
    if (typeof body.next === 'string') go.dataset.confirm = body.next;
    if (r.ok && body.launched) {
      show('ok', T.started + (body.kind ? T.as + body.kind : ''));
      go.textContent = T.again;
    } else if (r.ok && body.code === 'recent') {
      show('warn', T.recent);
      go.textContent = T.again;
    } else {
      const code = body.code;
      const known = code && Object.prototype.hasOwnProperty.call(T, code) ? T[code] : '';
      const detail = code === 'orca-refused' || !known ? ' ' + (body.error || '') : '';
      show('fail', (known || T.failed) + detail);
      go.textContent = T.open;
    }
    go.disabled = false;
  };
  go.addEventListener('click', () => start(true));
  // Opening the link from the card is the request: start once without a second click.
  start(false);
})();
</script>
</body>
</html>`
}
