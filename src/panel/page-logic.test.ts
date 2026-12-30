import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { inCase } from '../case-test-helpers.ts'
import { MESSAGES } from './i18n.ts'
import {
  AI_TASK_KINDS,
  bindingWindow,
  columnWindows,
  findSkills,
  formatLaunchArgs,
  handoffChangeOf,
  handoffTaskFacts,
  type LogicAccount,
  mdInline,
  messageChip,
  messageNews,
  messageToCheck,
  networkDiagnoseTaskFacts,
  networkTaskFacts,
  parseLaunchArgs,
  sendResultView,
  sortMenu,
  stripSecrets,
  taskPrompt,
  windowState,
} from './page-logic.ts'
import { PAGE_SCRIPT } from './page-script.ts'
import { pageStyles } from './page-styles.ts'

// Fake key prefixes, joined at run time so the source never holds a key-shaped string (leak-check).
const SK = 'sk' + '-'
const XAI = 'xai' + '-'

const NOW = Date.parse('2026-10-05T12:00:00Z')
const at = (h: number) => new Date(NOW + h * 3_600_000).toISOString()
const cases = (table: Record<string, () => unknown>) => async (): Promise<void> => {
  for (const [name, check] of Object.entries(table)) await inCase(name, check)
}

describe('page logic', () => {
  it(
    'levels a window by its thresholds, a weekly one by its own, and shows the limit that binds first',
    cases({
      'levels a window by the shared thresholds and treats a passed reset as empty': () => {
        const w = (u: number, h = 1) => ({ usedPercent: u, resetsAt: at(h) })
        assert.deepEqual(windowState(w(59.4), NOW, 60, 85), { pct: 59, passed: false, level: 'ok' })
        assert.equal(windowState(w(60), NOW, 60, 85).level, 'warn')
        assert.equal(windowState(w(85), NOW, 60, 85).level, 'fail')
        assert.deepEqual(windowState(w(97, -1), NOW, 60, 85), { pct: 0, passed: true, level: 'reset' })
        assert.deepEqual(windowState({ usedPercent: 0, resetsAt: '1970-01-01T00:00:00.000Z' }, NOW, 60, 85), {
          pct: 0,
          passed: false,
          level: 'ok',
        })
        assert.equal(windowState(w(140), NOW, 60, 85).pct, 100)
      },
      'levels a weekly window by its own, later thresholds when the page passes them (spec §3.26)': () => {
        const long = { warn: 85, fail: 95 }
        const w = (label: string, windowMinutes: number, u: number) => ({
          label,
          windowMinutes,
          usedPercent: u,
          resetsAt: at(1),
        })
        assert.equal(windowState(w('7d', 10080, 87), NOW, 60, 85, long).level, 'warn')
        assert.equal(windowState(w('7d', 10080, 84), NOW, 60, 85, long).level, 'ok')
        assert.equal(windowState(w('7d', 10080, 95), NOW, 60, 85, long).level, 'fail')
        assert.equal(windowState(w('5h', 300, 87), NOW, 60, 85, long).level, 'fail')
        assert.equal(
          windowState(w('7d', 10080, 87), NOW, 60, 85).level,
          'fail',
          'without long levels, one line',
        )
        // The window closest to its own red level binds: 7d 90% of 95 before 5h 80% of 85.
        assert.equal(bindingWindow([w('5h', 300, 80), w('7d', 10080, 90)], NOW, 60, 85, long)?.label, '7d')
        assert.equal(bindingWindow([w('5h', 300, 82), w('7d', 10080, 90)], NOW, 60, 85, long)?.label, '5h')
      },
      'shows the limit that binds first when one model group has several': () => {
        const w = (label: string, u: number, h = 1) => ({ label, usedPercent: u, resetsAt: at(h) })
        assert.equal(bindingWindow([w('7d', 56), w('5h', 100)], NOW, 60, 85)?.label, '5h')
        // A limit whose reset passed counts as empty, so the other one binds.
        assert.equal(bindingWindow([w('7d', 40), w('5h', 100, -1)], NOW, 60, 85)?.label, '7d')
        assert.equal(bindingWindow([w('5h', 30), w('7d', 30)], NOW, 60, 85)?.label, '5h')
        assert.equal(bindingWindow([], NOW, 60, 85), undefined)
        assert.deepEqual(
          columnWindows(
            [
              { name: 'Gemini Models', label: '7d', windowMinutes: 10080 },
              { name: 'Claude and GPT models', label: '5h', windowMinutes: 300 },
              { name: 'Gemini Models', label: '5h', windowMinutes: 300 },
            ],
            'Gemini Models',
          ).map((x) => x.label),
          ['5h', '7d'],
        )
        assert.deepEqual(
          columnWindows([{ label: '7d' }, { label: '5h' }], '5h').map((x) => x.label),
          ['5h'],
        )
      },
    }),
  )
})

describe('Auto Handoff helpers', () => {
  it('turns the form into only what changed; an empty order goes back to ranking by quota', () => {
    const s = {
      auto: false,
      sameFamily: false,
      prepareAt: 80,
      threshold: 95,
      waitIfResetWithinMinutes: 30,
      countdownSeconds: 10,
      families: { claude: { policy: 'order' as const, order: ['cc002'] } },
      adaptive: true,
      otherFamilies: false,
      familyOrder: [],
      api: false,
      crossOrganization: [],
    }
    const same = {
      auto: false,
      sameFamily: false,
      prepareAt: 80,
      threshold: 95,
      wait: 30,
      countdown: 10,
      orders: { claude: { policy: 'order', order: ['cc002'] } },
    }
    assert.deepEqual(handoffChangeOf(s, same), {})
    assert.deepEqual(
      handoffChangeOf(s, {
        ...same,
        auto: true,
        threshold: 90,
        orders: { claude: { policy: 'pressure', order: ['cc002'] } },
      }),
      {
        auto: true,
        threshold: 90,
        orders: [{ family: 'claude', order: [] }],
      },
    )
    assert.deepEqual(handoffChangeOf(s, { ...same, crossOrganization: ['codex:team'] }), {
      crossOrganization: ['codex:team'],
    })
  })
})

describe('stripSecrets', () => {
  const random40 = 'q8Zr3kLm0vXy7TbN2wPc9HdJ4sGf1aEu6iOo5nRt'
  // Joined at run time so this file never holds a key-shaped string (leak-check).
  const akia = ['AK', 'IA', 'ABCDEFGHIJ012345'].join('')
  const asia = ['AS', 'IA', 'Z9Y8X7W6V5U4T3S2'].join('')
  const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'a'.repeat(43)].join('.')
  it(
    'removes key-shaped strings and URL userinfo, keeping the text around them',
    cases({
      'removes keys with a known prefix and long random strings': () => {
        const out = stripSecrets(
          `key ${SK}ant-api03-AbCdEfGh1234567890_xyz and ${XAI}0123456789abcdefABCD, also ${random40}.`,
        )
        assert.equal(out.text, 'key [key removed] and [key removed], also [key removed].')
        assert.equal(out.removed, true)
      },
      'keeps a variable name before its value and a key glued to Chinese text': () => {
        assert.equal(stripSecrets(`ANTHROPIC_API_KEY=${random40}`).text, 'ANTHROPIC_API_KEY=[key removed]')
        assert.equal(stripSecrets(`我的密钥是${SK}abcdefghij0123456789`).text, '我的密钥是[key removed]')
        for (const key of [
          'gsk_abcdefghij0123456789',
          'AIzaSyA1b2C3d4E5f6G7h8',
          'ghp_abcdefghij0123456789',
          'github_pat_11ABCDEFG0123456789',
        ])
          assert.equal(stripSecrets(key).text, '[key removed]', key)
      },
      'removes AWS access key ids, JWTs and sk-proj- keys, also inside URLs and query strings': () => {
        for (const key of [akia, asia, jwt, `${SK}proj-Ab12Cd34Ef56Gh78Ij90`, `${jwt.slice(0, -43)}`])
          assert.deepEqual(
            stripSecrets(`key ${key} end`),
            { text: 'key [key removed] end', removed: true },
            key,
          )
        assert.equal(
          stripSecrets(`https://bucket.example.com/x?AWSAccessKeyId=${akia}&Signature=abc`).text,
          'https://bucket.example.com/x?AWSAccessKeyId=[key removed]&Signature=abc',
        )
        assert.equal(
          stripSecrets(`https://app.example.com/cb?token=${jwt}`).text,
          'https://app.example.com/cb?token=[key removed]',
        )
        assert.equal(stripSecrets(`Authorization: Bearer ${jwt}`).text, 'Authorization: Bearer [key removed]')
        assert.equal(stripSecrets(`AWS_ACCESS_KEY_ID=${akia}`).text, 'AWS_ACCESS_KEY_ID=[key removed]')
      },
      'redacts URL userinfo together with its path, query and fragment': () => {
        assert.deepEqual(
          stripSecrets('Proxy http://user:password@127.0.0.1:10809/private?token=secret#frag, next'),
          {
            text: 'Proxy http://127.0.0.1:10809, next',
            removed: true,
          },
        )
      },
      'redacts scheme-less proxy userinfo together with its path, query and fragment': () => {
        assert.deepEqual(
          stripSecrets('Proxy user:password@127.0.0.1:10809/private?token=secret#frag, next'),
          {
            text: 'Proxy 127.0.0.1:10809, next',
            removed: true,
          },
        )
      },
    }),
  )
})

describe('taskPrompt', () => {
  it(
    'uses the text of the user verbatim as the free task, without key-shaped strings',
    cases({
      "uses the user's text as the free task, without key-shaped strings": () => {
        const text = `Use https://api.example.com/v1?ref=0123456789abcdef0123456789abcdef with key ${SK}ant-api03-AbCdEfGh1234567890`
        const out = taskPrompt({ task: 'free', text, lang: 'en' }, stripSecrets)
        assert.ok(
          out.startsWith(
            'What to do\nUse https://api.example.com/v1?ref=0123456789abcdef0123456789abcdef with key [key removed]\n\n',
          ),
        )
        assert.ok(!out.includes('sk-ant'))
        assert.ok(!out.includes('Pointers'))
      },
      'strips key-shaped strings from context too, and falls back to free for an unknown task': () => {
        const out = taskPrompt(
          { task: 'nope', context: { quotaReason: `got ${XAI}0123456789abcdefABCD back` }, lang: 'zh' },
          stripSecrets,
        )
        assert.ok(out.includes('- Quota reason: got [key removed] back'))
        assert.ok(out.startsWith('What to do\nAsk me what I want to do with sideby'))
      },
      "keeps the user's quotes, command substitution, backticks and newlines verbatim": () => {
        const text = `fix "it" and 'that'\n$(touch /tmp/x) \`id\`; rm y`
        const out = taskPrompt({ task: 'free', text, lang: 'en' }, stripSecrets)
        assert.ok(out.startsWith(`What to do\n${text}\n\n`))
      },
      'treats empty text as no text': () => {
        assert.equal(
          taskPrompt({ task: 'plugin', text: '   ', lang: 'en' }, stripSecrets),
          taskPrompt({ task: 'plugin', lang: 'en' }, stripSecrets),
        )
      },
    }),
  )
})

describe('settings in config, start at login and Auto Handoff facts (spec §3.29)', () => {
  it(
    'lists the Auto Handoff facts by ref and puts them in the Task Prompt',
    cases({
      'lists the Auto Handoff facts by ref, never an email': () => {
        const settings = {
          auto: false,
          sameFamily: true,
          threshold: 90,
          prepareAt: 75,
          waitIfResetWithinMinutes: 30,
          countdownSeconds: 10,
          families: { claude: { policy: 'order', order: ['work', 'main'] } },
        }
        const future = new Date(Date.now() + 3600000).toISOString()
        const accounts: LogicAccount[] = [
          {
            family: 'claude',
            name: 'main',
            ref: 'claude:main',
            kind: 'subscription',
            login: 'logged-in',
            identity: { email: 'me@example.com' },
            quota: {
              status: 'ok',
              source: 'claude-tap',
              windows: [{ label: '5h', windowMinutes: 300, usedPercent: 41.6, resetsAt: future }],
            } as LogicAccount['quota'],
          },
          {
            family: 'claude',
            name: 'work',
            ref: 'claude:work',
            kind: 'subscription',
            login: 'logged-out',
            quota: { status: 'unavailable', reason: 'no-session' } as LogicAccount['quota'],
          },
          { family: 'claude', name: 'ds', ref: 'claude:ds', kind: 'api' },
        ]
        const facts = handoffTaskFacts(settings, ['claude'], accounts, Date.now(), {
          families: [{ family: 'claude', ready: false, problems: ['Claude reports no quota to sideby yet'] }],
          nextSteps: ['sideby handoff enable', 'sideby quota setup claude'],
        })
        assert.deepEqual(facts, [
          'auto: false',
          'sameFamily: true',
          'threshold: 90',
          'prepareAt: 75',
          'waitIfResetWithinMinutes: 30',
          'countdownSeconds: 10',
          'families that can start a handoff: claude',
          'order of claude: order [work, main]',
          'claude:main: quota from claude-tap, 42% used',
          'claude:work: no quota data (no-session), logged-out',
          'claude:ds: API account, no quota',
          'not ready, claude: Claude reports no quota to sideby yet',
          'next steps: sideby handoff enable; sideby quota setup claude',
        ])
        assert.ok(!facts.join('\n').includes('example.com'))
      },
      'puts the handoff facts in the Task Prompt with its own sentence and pointer': () => {
        for (const lang of ['en', 'zh']) {
          const p = taskPrompt(
            {
              task: 'handoff',
              context: { handoff: ['threshold: 90', `${SK}ant-api03-abcdefghijklmnopqrstu`] },
              lang,
            },
            stripSecrets,
          )
          assert.match(p, /sideby handoff status --json/)
          assert.match(p, /- threshold: 90/)
          assert.match(p, /sideby handoff enable/)
          assert.match(p, /sideby config set handoff\./)
          assert.ok(!p.includes('abcdefghijklmnopqrstu'), 'key-shaped context is removed')
        }
        assert.ok(AI_TASK_KINDS.includes('handoff'))
        // Network check (spec §3.35): the AI asks which countries, never picks the current one, and previews first.
        for (const lang of ['en', 'zh']) {
          const facts = networkTaskFacts({
            guard: false,
            allow: [],
            targets: [
              {
                url: 'https://api.anthropic.com/cdn-cgi/trace',
                status: 'not-checked',
                accounts: ['claude:work'],
              },
            ],
            accounts: [{ ref: 'claude:deepseek', skip: 'third-party' }],
          })
          const p = taskPrompt({ task: 'network', context: { network: facts }, lang }, stripSecrets)
          assert.match(p, /sideby network check --json/)
          assert.match(p, /sideby network allow/)
          assert.match(p, /--yes/)
          assert.match(p, /api\.anthropic\.com: not-checked \(claude:work\)/)
          assert.match(p, /claude:deepseek: not checked here \(third-party\)/)
        }
        // The fixed diagnostic task stays read-only and separate from network settings.
        for (const lang of ['en', 'zh']) {
          const facts = networkDiagnoseTaskFacts({
            checkedAt: '2026-11-23T01:00:00Z',
            system: {
              warp: { status: 'available', state: 'connected', networkHealthy: true },
              proxy: {
                status: 'available',
                pacEnabled: true,
                autoDiscoveryEnabled: true,
                protocols: [
                  { protocol: 'http', enabled: true, host: '127.0.0.1', port: 7897 },
                  { protocol: 'https', enabled: true, host: 'private-proxy.example.com', port: 8080 },
                  { protocol: 'socks', enabled: false },
                ],
                exceptionCount: 2,
              },
              dns: { status: 'available', nameservers: ['192.0.2.53', 'private-dns.example.com'] },
              route: { status: 'available', interface: 'en99', gateway: '192.0.2.1' },
            },
            localProxyCandidates: [
              {
                label: 'Clash mixed',
                protocol: 'HTTP / SOCKS',
                host: '127.0.0.1',
                port: 7897,
                reachable: true,
              },
            ],
            targets: [
              {
                url: 'https://api.anthropic.com/cdn-cgi/trace',
                proxy: 'socks5://127.0.0.1:10808',
                guardSupport: 'unsupported',
                listener: { host: '127.0.0.1', port: 10808, reachable: false, error: 'ECONNREFUSED' },
                guard: {
                  status: 'unknown',
                  checkedAt: '2026-11-23T00:59:00Z',
                  error: 'the connection was refused (is the proxy running?)',
                },
              },
            ],
          })
          const p = taskPrompt(
            {
              task: 'network-diagnose',
              text: 'Also check http://user:password@proxy.example.com:8080/private?token=secret#fragment',
              context: {
                account: 'claude:private',
                networkDiagnose: [
                  ...facts,
                  'raw http://user:password@127.0.0.1:10809/private?token=secret#fragment',
                  'scheme-less user:password@127.0.0.1:10810/private?token=secret#fragment',
                ],
                findings: [{ account: 'claude:private', message: 'unrelated health finding' }],
                quotaReason: 'unrelated quota reason',
                version: '9.9.9',
              },
              attachments: [{ path: '/tmp/unrelated-diagnostic.png', kind: 'image' }],
              lang,
            },
            stripSecrets,
          )
          assert.match(p, /sideby network diagnose --json/)
          assert.match(p, /socks5:\/\/127\.0\.0\.1:10808/)
          assert.match(p, /ECONNREFUSED/)
          assert.match(p, /HTTP CONNECT/)
          assert.match(p, /read-only/)
          assert.doesNotMatch(p, /network allow|--yes|pull request|npx skills add/)
          assert.doesNotMatch(p, /In my words|Also check|proxy\.example\.com/)
          assert.doesNotMatch(p, /user|password|private|token|secret|fragment|unrelated|9\.9\.9/)
          assert.doesNotMatch(p, /Attached files|unrelated-diagnostic/)
        }
        // An update that failed: the AI starts from `sideby update --json` with the Panel's error, and checks the proxy.
        for (const lang of ['en', 'zh']) {
          const p = taskPrompt(
            {
              task: 'update',
              context: { updateError: 'could not reach https://registry.npmjs.org (timed out)' },
              lang,
            },
            stripSecrets,
          )
          assert.match(p, /sideby update --json/)
          assert.match(p, /HTTPS_PROXY/)
          assert.match(p, /SIDEBY_UPDATE_REGISTRY/)
          assert.match(p, /registry\.npmjs\.org \(timed out\)/)
        }
        // "Can't see the icon?": the AI starts from the menu bar item's own state, in either language.
        for (const lang of ['en', 'zh']) {
          const p = taskPrompt({ task: 'menubar', lang }, stripSecrets)
          assert.match(p, /sideby menubar --json/)
          assert.match(p, /sideby menubar on --yes/)
          assert.match(p, /Bartender/)
        }
        // Every task but free has its own dialog line and title in both languages, or the dialog shows a raw key.
        for (const k of AI_TASK_KINDS.filter((x) => x !== 'free'))
          for (const key of [`ask.task.${k}`, `ask.title.${k}`])
            assert.ok(MESSAGES.en[key] && MESSAGES.zh[key], key)
      },
    }),
  )
})

describe('send to a session (spec §3.32 step 2)', () => {
  it(
    'shows a delivered, held or paste-needed Message with its reason and hint',
    cases({
      'shows a delivered Message with the bypass note as a hint': () => {
        assert.deepEqual(sendResultView({ status: 'delivered', pasteText: 'Read /m.md' }, true), {
          kind: 'done',
          key: 'send.done',
          pasteText: 'Read /m.md',
          reason: '',
          hint: '',
          jump: false,
        })
        const bypass = sendResultView({ status: 'delivered', note: ' It must approve it first. ' }, false)
        assert.equal(bypass.hint, 'It must approve it first.')
        assert.equal(sendResultView({ status: 'read' }, false).key, 'send.read')
        // Held for approval in the target terminal (ADR-0045): its own headline, the note as the reason.
        assert.deepEqual(
          sendResultView(
            {
              status: 'delivered',
              needsApproval: true,
              note: ' Approve it there. ',
              pasteText: 'Read /m.md',
            },
            false,
          ),
          {
            kind: 'approve',
            key: 'send.approve',
            pasteText: 'Read /m.md',
            reason: 'Approve it there.',
            hint: '',
            jump: false,
          },
        )
      },
      'shows the line to paste, why, and the Orca tab only when there is one': () => {
        const paste = sendResultView(
          { status: 'paste-needed', pasteText: 'Read /m.md', note: 'Codex cannot receive it.' },
          true,
        )
        assert.deepEqual(paste, {
          kind: 'paste',
          key: 'send.paste',
          pasteText: 'Read /m.md',
          reason: 'Codex cannot receive it.',
          hint: '',
          jump: true,
        })
        assert.equal(sendResultView({ status: 'paste-needed', pasteText: 'Read /m.md' }, false).jump, false)
        assert.equal(
          sendResultView({ status: 'paste-needed' }, true).jump,
          false,
          'nothing to paste, no jump',
        )
        assert.equal(sendResultView({ status: 'stored', pasteText: 'Read /m.md' }, true).kind, 'stored')
      },
    }),
  )

  it('shows a Message that could not be confirmed as a warning, never as a paste to do (ADR-0065)', () => {
    const unknown = sendResultView(
      { status: 'unknown', pasteText: 'Read /m.md', note: ' It may still show up. ' },
      true,
    )
    assert.deepEqual(unknown, {
      kind: 'unknown',
      key: 'send.unknown',
      pasteText: 'Read /m.md',
      reason: 'It may still show up.',
      hint: '',
      jump: false,
    })
    // A status this page does not know is not taken as "stored" with its paste request.
    assert.equal(sendResultView({ status: 'later-status', pasteText: 'Read /m.md' }, true).kind, 'unknown')
    assert.deepEqual(messageChip('unknown'), { key: 'send.chip.unknown', tone: 'warn' })
    assert.equal(messageToCheck('unknown'), true)
    assert.equal(messageToCheck('paste-needed'), true)
    for (const st of ['delivered', 'read', 'stored', undefined]) assert.equal(messageToCheck(st), false)
    // Announced once: polling the same answer again says nothing more.
    const to = 'cc002 · knip cleanup · 61230c3d'
    const before = { s1: { id: 'a1', status: 'stored', to } }
    const after = { s1: { id: 'a1', status: 'unknown', to } }
    assert.deepEqual(messageNews(before, after), [
      { kind: 'unknown', sessionId: 's1', id: 'a1', to: 'cc002 · knip cleanup', from: '' },
    ])
    assert.deepEqual(messageNews(after, after), [])
    assert.deepEqual(messageNews(after, { s1: { id: 'a1', status: 'read', to } }), [
      { kind: 'read', sessionId: 's1', id: 'a1', to: 'cc002 · knip cleanup', from: '' },
    ])
    for (const lang of ['en', 'zh'] as const)
      for (const key of ['send.chip.unknown', 'send.unknown', 'send.unknownCaution', 'msgn.unknown'])
        assert.ok(MESSAGES[lang][key], `${key} ${lang}`)
    assert.equal(MESSAGES.en['send.chip.unknown'], 'Not confirmed')
    assert.equal(MESSAGES.zh['send.chip.unknown'], '未确认送达')
  })
})

describe('mdInline', () => {
  it(
    'reads code, bold, italic and web links, keeping code inside bold and other links as text',
    cases({
      'keeps code inside bold for the page to read again': () => {
        assert.deepEqual(mdInline('**use `a.png`**'), [{ t: 'b', text: 'use `a.png`' }])
        assert.deepEqual(mdInline('use `a.png`'), [
          { t: 'text', text: 'use ' },
          { t: 'code', text: 'a.png' },
        ])
      },
      'reads code, bold, italic and web links, and leaves other links as text': () => {
        assert.deepEqual(
          mdInline('run `x*y` **now** *then* [docs](https://example.com) [no](javascript:alert(1))'),
          [
            { t: 'text', text: 'run ' },
            { t: 'code', text: 'x*y' },
            { t: 'text', text: ' ' },
            { t: 'b', text: 'now' },
            { t: 'text', text: ' ' },
            { t: 'i', text: 'then' },
            { t: 'text', text: ' ' },
            { t: 'a', text: 'docs', href: 'https://example.com' },
            { t: 'text', text: ' [no](javascript:alert(1))' },
          ],
        )
      },
    }),
  )
})

describe('sortMenu', () => {
  const SORTS = ['pressure', 'name', 'recent', 'manual']

  it('has every word it names in both languages', () => {
    for (const lang of ['en', 'zh'] as const) {
      const keys = sortMenu(SORTS, 'manual', false, false).flatMap((e) =>
        e.kind === 'separator' ? [] : e.kind === 'choice' && e.meta ? [e.key, e.meta] : [e.key],
      )
      for (const k of [...keys, 'sort.button', 'fargs.err.unclosedQuote', 'fargs.err.trailingEscape']) {
        assert.ok(MESSAGES[lang][k], `${lang} ${k}`)
      }
    }
    // WHY: inline JSON with quotes, backslashes, whitespace, and empty strings round-trips losslessly; broken input is rejected (ADR-0097 F11).
    const sampleArgs = ['--settings={"a":"b\\\\c"}', '--flag', 'hello world', '']
    const formatted = formatLaunchArgs(sampleArgs)
    assert.deepEqual(parseLaunchArgs(formatted), { ok: true, args: sampleArgs })
    assert.deepEqual(parseLaunchArgs('--flag "unclosed'), { ok: false, error: 'unclosed-quote' })
    assert.deepEqual(parseLaunchArgs("--flag 'unclosed"), { ok: false, error: 'unclosed-quote' })
    assert.deepEqual(parseLaunchArgs('--flag \\'), { ok: false, error: 'trailing-escape' })
    assert.deepEqual(parseLaunchArgs('"--flag\\'), { ok: false, error: 'trailing-escape' })
  })
})

// WHY: these check how the page script is wired, by its source, where no exported function can be called without a
// browser. One table: a failure names the feature, and `body` fails when a function it names is gone, so a renamed
// function cannot make a `doesNotMatch` pass by itself.
describe('page wiring', () => {
  const body = (name: string) => {
    const at = PAGE_SCRIPT.indexOf(`  function ${name}(`)
    assert.ok(at >= 0, name)
    return PAGE_SCRIPT.slice(at, PAGE_SCRIPT.indexOf('\n  function ', at + 10))
  }
  const fn = body
  const WIRING: [string, () => void][] = [
    [
      'puts the grip on group heads and on arrange-mode rows only, not on ordinary rows',
      () => {
        assert.match(body('group'), /dragHandle\('family'/)
        assert.match(body('group'), /ui\.order\.units\[fam\]/)
        assert.match(body('arrangeRow'), /dragHandle\('account'/)
        assert.doesNotMatch(body('row'), /dragHandle/)
        assert.doesNotMatch(body('loginRow'), /dragHandle/)
        assert.match(body('dragHandle'), /!ui\.arrange\) return null/)
        assert.doesNotMatch(body('appRow'), /dragHandle/)
      },
    ],
    [
      'keeps pins in the menu and the arrange mode, and puts the pin before the name, not at its end',
      () => {
        assert.doesNotMatch(PAGE_SCRIPT, /pinButton|row-pin/)
        for (const name of ['row', 'loginRow', 'card']) assert.doesNotMatch(body(name), /pin/i)
        // The slot before the name (spec §3.27, 2026-10-18): a button that pins or unpins; read-only, the mark only.
        assert.match(body('nameLine'), /pinSlot\(a\),\s*h\(\s*'span',\s*\{\s*class: 'name'/)
        assert.match(body('pinSlot'), /if \(BOOT\.readOnly\) return pinMark\(a\)/)
        assert.match(body('pinSlot'), /t\(on \? 'pin\.unpin' : 'pin\.pin'\)/)
        assert.match(body('pinSlot'), /e\.stopPropagation\(\)\s+togglePin\(a\)/)
        assert.match(body('arrangeRow'), /pinMark\(a\),\s*h\(\s*'span',\s*\{\s*class: 'name'/)
        assert.match(body('pinMark'), /isPinned\(a\)[\s\S]*'aria-label': t\('pin\.mark'\)/)
        assert.match(body('pinItem'), /togglePin\(a\)/)
        assert.match(body('accountMenu'), /\[\s*pinItem\(a\)/)
        assert.match(body('loginMenu'), /accountMenu\(ms\[0\], anchor, ms\.slice\(1\)\)/)
        // A Same Login row lists the shared actions once; each other directory is one item that opens its own actions.
        assert.match(
          body('accountMenu'),
          /sub:\s*\[\s*up,\s*'-',\s*\{ header: [\s\S]*\.\.\.dirItems\(m\),\s*\.\.\.dirTools\(m\)/,
        )
        assert.match(body('accountMenu'), /t\('menu\.groupOtherDirs'\)/)
        assert.match(body('arrangeRow'), /togglePin\(a\)/)
        assert.match(body('arrangeRow'), /t\('pin\.full'/)
      },
    ],
    [
      'opens the arrange mode from Settings too, not only from the sort menu',
      () => {
        assert.match(body('settingsSections'), /out\.push\('order'\)/)
        assert.match(body('settingsGroups'), /t\('set\.order'\)[\s\S]*startArrange\(\)/)
      },
    ],
    [
      'never switches the sort to my order behind the user, only the arrange mode does',
      () => {
        assert.doesNotMatch(body('moveUnit'), /prefs\.sort/)
        assert.match(body('startArrange'), /prefs\.sort = 'manual'/)
      },
    ],
    [
      'puts pinned accounts first in every sort',
      () => {
        assert.match(
          PAGE_SCRIPT,
          /withPinned\(sortAccounts\(list, prefs\.sort, now, accountOrder\(fam\)\), pinnedOf\(fam\)\)/,
        )
      },
    ],
    [
      'caps its height with menuPlacement and lets it scroll inside without closing',
      () => {
        assert.match(body('placeFloat'), /menuPlacement\(/)
        assert.match(body('placeFloat'), /'max-height', p\.maxHeight/)
        assert.match(
          PAGE_SCRIPT,
          /addEventListener\(\s*'scroll',\s*\(e\) => \{\s*if \(menu\.el && !menu\.el\.contains\(e\.target\)\) placeFloat\(\)\s*\}/,
        )
        assert.doesNotMatch(PAGE_SCRIPT, /addEventListener\('scroll', \(\) => closeMenu\(\)/)
        assert.match(pageStyles(), /\.menu \{[^}]*overflow-y: auto; overscroll-behavior: contain;/)
      },
    ],
    [
      'explains Suggested on click instead of copying a command without a word',
      () => {
        assert.match(body('nextTag'), /openPopover\(/)
        assert.doesNotMatch(body('nextTag'), /addEventListener\('click', \(\) => copyText/)
      },
    ],
    [
      'keeps the colour of old quota and says its age in words',
      () => {
        assert.match(body('quotaBlock'), /q-asof/)
        assert.doesNotMatch(body('meter'), /m-asof/)
      },
    ],
    [
      'puts the start command on the row, and groups the menu by open, copy and manage',
      () => {
        assert.match(body('row'), /runButton\(a\)/)
        assert.match(body('accountMenu'), /menu\.groupOpen[\s\S]*menu\.groupCopy[\s\S]*menu\.groupManage/)
      },
    ],
    [
      'shows only the empty state when there is no account: no summary, no health check',
      () => {
        assert.match(body('renderPageChrome'), /none && id !== 'accounts-page'/)
      },
    ],
    [
      'lets the user choose which directory names a Same Login row, through the Display Order',
      () => {
        assert.match(body('loginMembers'), /accountOrder\(members\[0\]\.family\)/)
        assert.match(body('loginDetail'), /showLoginAs\(ms, m\)/)
        assert.match(body('showLoginAs'), /next\.accounts\[m\.family\] = names/)
      },
    ],
    [
      'puts desktop app groups (Grok Bot) in the Display Order, draggable like the tools',
      () => {
        assert.match(body('familyOrder'), /appIds\(\)/)
        assert.match(body('appGroup'), /dragHandle\('family', id, id, app\)/)
        assert.match(body('appGroup'), /appArrangeRow\(p, id\)/)
        assert.match(body('appArrangeRow'), /dragHandle\('account', id, p\.name, name\)/)
      },
    ],
    [
      'points to the sideby skill from Settings, the arrange bar and the empty state',
      () => {
        assert.match(body('settingsSections'), /out\.push\('ai'\)/)
        assert.match(body('arrangeBar'), /openAsk\(/)
        assert.match(body('emptyState'), /openAsk\(\{ task: 'account'/)
        assert.match(body('askYourself'), /BOOT\.skillInstall/)
      },
    ],
    [
      'leaves Escape to a menu or popover that already took it',
      () => {
        assert.match(PAGE_SCRIPT, /e\.key !== 'Escape'\s*\|\|\s*e\.defaultPrevented\s*\|\|\s*!ui\.arrange/)
      },
    ],
    [
      'are one row with the quota once, and list each directory when opened (ADR-0026)',
      () => {
        const at = PAGE_SCRIPT.indexOf('  function loginRow(')
        const loginRow = PAGE_SCRIPT.slice(at, PAGE_SCRIPT.indexOf('\n  function ', at + 10))
        assert.equal((loginRow.match(/quotaBlock\(/g) || []).length, 1)
        assert.match(loginRow, /lastUsed\(newestOf\(ms\)\)/)
        assert.match(loginRow, /loginDetail\(ms\)/)
        assert.doesNotMatch(PAGE_SCRIPT, /function sharedQuota\(/)
      },
    ],
    [
      'opens the row menu on a right-click and from the keyboard, and leaves inputs, links and buttons alone (spec §3.27)',
      () => {
        const fn = (name: string) => {
          const at = PAGE_SCRIPT.indexOf(`  function ${name}(`)
          assert.ok(at >= 0, name)
          return PAGE_SCRIPT.slice(at, PAGE_SCRIPT.indexOf('\n  function ', at + 10))
        }
        assert.match(
          fn('onContextMenu'),
          /e\.target\.closest\('input, textarea, select, a, button, \[contenteditable\], \.tip'\)\s*\)\s*return/,
        )
        assert.match(
          fn('onContextMenu'),
          /e\.preventDefault\(\)\n\s+openContextMenu\(target, e\.clientX, e\.clientY/,
        )
        assert.match(fn('onMenuKey'), /e\.key !== 'ContextMenu' && !\(e\.key === 'F10' && e\.shiftKey\)/)
        assert.match(fn('row'), /\(anchor\) => accountMenu\(a, anchor\),?\s*\)/)
        assert.match(fn('loginRow'), /\(anchor\) => loginMenu\(ms, anchor\),?\s*\)/)
        assert.match(fn('card'), /\(anchor\) => accountMenu\(a, anchor\),?\s*\)/)
        // Placed like the "…" menu, to the left of the point near the right edge; Escape returns focus.
        assert.match(
          fn('openContextMenu'),
          /menu\.align = x \+ menu\.el\.offsetWidth \+ 8 > window\.innerWidth \? 'end' : 'start'/,
        )
        assert.match(fn('closeMenu'), /const back = menu\.returnTo \|\| menu\.anchor/)
        assert.match(PAGE_SCRIPT, /document\.addEventListener\('contextmenu', onContextMenu\)/)
      },
    ],
    [
      'orders the settings sections as the spec says and keeps the popover short',
      () => {
        const at = PAGE_SCRIPT.indexOf('  function settingsGroups(')
        const groups = PAGE_SCRIPT.slice(at, PAGE_SCRIPT.indexOf('\n  function ', at + 10))
        const order = [
          'set.g.general',
          'set.g.menubar',
          'set.g.accounts',
          'set.g.quota',
          'ah.button',
          'set.g.ai',
        ].map((k) => groups.indexOf(`t('${k}')`))
        assert.ok(
          order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1]!)),
          String(order),
        )
        const pop = PAGE_SCRIPT.slice(
          PAGE_SCRIPT.indexOf('  function settingsPop('),
          PAGE_SCRIPT.indexOf('  function openSettingsDialog('),
        )
        assert.match(
          pop,
          /lookRows\(\)[\s\S]*ahLink\(leave\)[\s\S]*aiLink\(leave\)[\s\S]*openSettingsDialog\(\)/,
        )
        assert.doesNotMatch(pop, /autostartRow|setCheck|quotaChecks/)
      },
    ],
    [
      'shows a Same Login as one card, as the list shows it as one row',
      () => {
        assert.match(
          PAGE_SCRIPT,
          /loginClusters\(list\)\.map\(\(x\) =>\s*\(?Array\.isArray\(x\) \? loginCard\(x, now, cols\) : card\(x, now, cols\)\)?,?\s*\)/,
        )
        const body = fn('loginCard')
        assert.equal((body.match(/quotaBlock\(/g) || []).length, 1)
        assert.match(body, /mergeUsage\(ms\.map\(\(m\) => m\.usage\)\)/)
        assert.match(body, /loginMenu\(ms, anchor\)/)
        assert.match(body, /deskButton\(a, ms\)/)
      },
    ],
    [
      'offers the settings file for a read error only when the error names it',
      () => {
        assert.match(PAGE_SCRIPT, /a\.error\.includes\(family\(a\.family\)\.settingsFile\) \? item : null/)
      },
    ],
    [
      'marks a Same Login with its link but keeps its own badge, and leaves health to the label after the name',
      () => {
        // The fake peers only name the directories: statusBadge must not see them, or isNext() would mark every card.
        assert.match(fn('card'), /nameLine\(a, null, \{ linked: peers \}\)/)
        assert.match(fn('nameLine'), /loginMark\(o\.linked \|\| members\)[\s\S]*statusBadge\(a, members\)/)
        assert.match(
          fn('card'),
          /usageBlock\(a\),\s*h\('div', \{ class: 'card-side' \}, deskButton\(a\), runButton\(a\)\)/,
        )
        assert.doesNotMatch(fn('card'), /healthChip/)
      },
    ],
    [
      'makes a health label open the account findings, and leaves the quota label as text',
      () => {
        assert.match(fn('attentionWord'), /reason !== 'quota-high'[\s\S]*filterHealth\(subject\.ref\)/)
      },
    ],
    [
      'shows a session count when the records have no token totals',
      () => {
        const body = fn('usageBlock')
        assert.match(body, /!u\.totalTokens && u\.sessions > 0/)
        assert.match(body, /t\('usage\.noTokenCounts'\)/)
        assert.match(body, /t\('usage\.noTokens'/)
      },
    ],
    [
      'offers every AI Task entry of spec §3.28 and keeps the copy fallbacks',
      () => {
        const asyncBody = (name: string) => {
          const at = PAGE_SCRIPT.indexOf(`  async function ${name}(`)
          assert.ok(at >= 0, name)
          return PAGE_SCRIPT.slice(at, PAGE_SCRIPT.indexOf('\n  function ', at + 10))
        }
        // Settings: the general box, a plugin and the terminal choice (the last one only where it can be saved).
        assert.match(body('aiLink'), /t\('ai\.title'\)[\s\S]*openAsk\(\)/)
        assert.match(body('settingsGroups'), /task: 'plugin'/)
        assert.match(
          body('settingsGroups'),
          /if \(!BOOT\.readOnly\) general\.push\((?:fm\('terminal', )?link\(t\('term\.title'\)/,
        )
        // Auto Handoff: Let AI tune it, with the handoff facts (spec §3.29).
        assert.match(
          body('askHandoff'),
          /task: 'handoff',[\s\S]*context: \{[\s\S]*handoff: handoffTaskFacts\(/,
        )
        assert.match(body('renderHandoffPage'), /onclick: askHandoff/)
        assert.match(body('renderHandoff'), /onclick: askHandoff/)
        // Health check: Let AI fix it with those findings; the read-only Panel keeps Copy for AI.
        assert.match(body('renderCheckup'), /prompt && BOOT\.readOnly\s*\?[\s\S]*fix\.copyAi/)
        assert.match(
          body('renderCheckup'),
          /prompt && !BOOT\.readOnly\s*\?[\s\S]*task: 'fix',\s*context: \{ findings: taskFindings\(forAi\(findings\)\)/,
        )
        // Quota cell, new-account dialog (Let AI set it up, Other tool…).
        assert.match(body('askWhy'), /quotaAskable\(q\.reason\)/)
        assert.match(body('askWhy'), /task: 'quota'/)
        assert.match(body('renderCreate'), /task: 'host'/)
        assert.match(body('renderCreate'), /task: 'account'/)
        // Sign in opens the terminal and copies the command when it cannot; read-only copies at once.
        assert.match(asyncBody('signIn'), /if \(BOOT\.readOnly\) \{\s+copyText\(cmd\)\s+return\s+\}/)
        assert.match(asyncBody('signIn'), /api\('\/api\/login'/)
        assert.match(asyncBody('signIn'), /await copyText\(cmd, cmd\)/)
        // The dialog copies the prompt when no account can run it or the Panel is read-only.
        assert.match(
          body('renderAsk'),
          /const canOpen = !BOOT\.readOnly && !ak\.loading && !ak\.error && ak\.account/,
        )
        assert.match(asyncBody('askCopyPrompt'), /api\('\/api\/ask\/prompt'/)
        // The key never stays in the page state: it is read from the field when saving.
        assert.match(asyncBody('keySave'), /const value = ky\.els\.value\.value/)
        assert.doesNotMatch(asyncBody('keySave'), /ky\.value =/)
        assert.match(body('renderKey'), /type: 'password'/)
      },
    ],
  ]
  it('wires each Panel feature as its spec says', () => {
    const failed: string[] = []
    for (const [feature, check] of WIRING)
      try {
        check()
      } catch (e) {
        failed.push(`${feature}: ${(e as Error).message}`)
      }
    assert.deepEqual(failed, [])
  })
})

describe('skills (ADR-0135)', () => {
  const on = { state: 'listed', invocation: '/x' }
  const row = (name: string, more = {}) => ({ name, families: { claude: on }, ...more })

  it('finds skills by the whole query: name, scene or step, text, then a guess (ADR-0139)', () => {
    const said = [
      row('b', { hint: 'After a 审查' }),
      row('code-review', { tags: ['审查'] }),
      row('review', { note: 'Never twice' }),
    ]
    const find = (q: string) => findSkills(said, q).map((s) => s.name)
    assert.deepEqual(find(''), ['b', 'code-review', 'review'], 'the order of the list')
    assert.deepEqual(find('/Review'), ['review', 'code-review'])
    assert.deepEqual(find('审查'), ['code-review', 'b'])
    assert.deepEqual(find('review twice'), ['review'])
    assert.deepEqual(find('nothing'), [])

    const more = [
      row('commit', { hint: 'Save the change', description: 'Never pushes. Use before a push.' }),
      row('commit-push', { hint: 'Save and send' }),
      row('open-code-review', { hint: 'With a tool' }),
      row('code-review', { hint: 'Look for bugs' }),
      row('review', { hint: 'Read it once' }),
      row('create-app', { hint: 'Start an app' }),
      row('web_perf', { hint: 'Page speed', description: 'Measures Lighthouse scores' }),
      row('codebase', { hint: 'Draw a map' }),
    ]
    const best = (q: string) => findSkills(more, q).map((s) => s.name)
    assert.deepEqual(best('review zzz'), [], 'every word has to match, also behind an exact name')
    assert.deepEqual(best('commit push'), ['commit-push', 'commit'], 'the whole name before its first word')
    assert.deepEqual(best('/commit_push')[0], 'commit-push')
    assert.deepEqual(best('web-perf'), ['web_perf'])
    assert.deepEqual(best('lighthouse'), ['web_perf'], 'the description is found under a hint of the user')
    assert.deepEqual(best('ighthouse'), [], 'and from the start of a word')
    assert.deepEqual(best('codereview'), ['code-review', 'open-code-review'])
    assert.deepEqual(best('codeb'), ['codebase'])
    assert.deepEqual(best('cr'), ['create-app', 'code-review'], 'initials come after what is written so')
    for (const q of ['/', '(', '- /']) assert.deepEqual(best(q), best(''), 'signs alone look for nothing yet')
    assert.deepEqual(best('/skill:commit'), best('commit'), 'a call as another AI writes it')

    const names = [
      row('delegate', { description: 'Weighs a second opinion' }),
      row('describe', { hint: 'Tells' }),
      row('skill:gate-keeper'),
      row('goal-gate', { hint: 'Describe it', hintFrom: 'description', description: 'Describe it' }),
      row('safe_gate', { tags: ['Opinion'] }),
      row('code-review'),
    ]
    const by = (q: string) => findSkills(names, q).map((s) => s.name)
    assert.deepEqual(
      by('gate'),
      ['skill:gate-keeper', 'goal-gate', 'safe_gate', 'delegate'],
      'words, then inside',
    )
    assert.deepEqual(by('gate opinion'), ['safe_gate', 'delegate'])
    assert.deepEqual(
      by('cr'),
      ['code-review', 'describe', 'goal-gate'].slice(0, 2),
      'before the middle of a word',
    )
    assert.deepEqual(by('escribe'), ['describe'], 'a description shown as the short text is still one')
    assert.deepEqual(by('reveiw'), ['code-review'], 'a slip, where nothing else fits')
    assert.deepEqual(by('delegat gats'), [], 'short words have no slips')
  })
})
