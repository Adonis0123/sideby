// Builds a throwaway HOME with realistic, fake accounts for screenshots and manual testing.
// Usage: node scripts/demo-home.ts <dir> [normal|empty|error|slow|resets|duplicate]
// `resets` is `normal` plus a Codex account that holds a Limit Reset and one whose quota check stopped answering, so
// its kept numbers are old (spec §3.26). `duplicate` is `normal` plus `claude:001`, a second folder signed in as the
// main account's login, for `sideby merge` (ADR-0144).
// Then:  HOME=<dir>/home XDG_CONFIG_HOME=<dir>/home/.config XDG_STATE_HOME=<dir>/home/.local/state \
//        PATH=<dir>/bin:$PATH node src/cli/main.ts ui
import { chmod, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createRuntime } from '../src/runtime.ts'

const [root, variant = 'normal'] = process.argv.slice(2)
if (!root || !['normal', 'empty', 'error', 'slow', 'resets', 'duplicate'].includes(variant)) {
  console.error('usage: node scripts/demo-home.ts <dir> [normal|empty|error|slow|resets|duplicate]')
  process.exit(2)
}
const home = join(root, 'home')
const bin = join(root, 'bin')
const MARKER = '.sideby-demo'
// Only ever delete a directory this script created: refuse anything else that is not empty.
const existing = await readdir(root).catch(() => [] as string[])
if (existing.length > 0 && !existing.includes(MARKER)) {
  console.error(`${root} is not empty and was not made by this script; pick a new directory`)
  process.exit(1)
}
await rm(root, { recursive: true, force: true })
await mkdir(root, { recursive: true })
await writeFile(join(root, MARKER), 'created by scripts/demo-home.ts\n')
await mkdir(home, { recursive: true })
await mkdir(bin, { recursive: true })

async function write(rel: string, data: string, mode = 0o644) {
  const p = join(home, rel)
  await mkdir(join(p, '..'), { recursive: true })
  await writeFile(p, data, { mode })
  await chmod(p, mode)
}

const now = Date.now()
const iso = (msFromNow: number) => new Date(now + msFromNow).toISOString()
const H = 3_600_000

await writeFile(join(bin, 'pi'), '#!/bin/sh\necho "demo host"\n', { mode: 0o755 })
// Claude Code answers sideby's quota check (`claude -p /usage`, ADR-0063) with the same fake numbers as the cached
// status line readings below, so the Panel shows them as it does with the real CLI.
await writeFile(
  join(bin, 'claude'),
  `#!${process.execPath}
if (process.argv[3] !== '/usage') { console.log('demo host'); process.exit(0) }
const work = /claude-work$/.test(process.env.CLAUDE_CONFIG_DIR || '')
const mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
const reset = (ms) => {
  const d = new Date(Math.ceil(ms / 3600000) * 3600000)
  const h = d.getUTCHours() % 12 || 12
  return 'resets ' + mon[d.getUTCMonth()] + ' ' + d.getUTCDate() + ' at ' + h + (d.getUTCHours() < 12 ? 'am' : 'pm') + ' (UTC)'
}
const result = [
  'Current session: ' + (work ? 23 : 35) + '% used · ' + reset(${Math.round(now + 1.8 * H)}),
  'Current week (all models): ' + (work ? 91 : 44) + '% used · ' + reset(${Math.round(now + 96 * H)}),
].join('\\n')
console.log(JSON.stringify({ type: 'result', is_error: false, num_turns: 0, total_cost_usd: 0, local_command: 'usage', result }))
`,
  { mode: 0o755 },
)
// The official Codex quota protocol, with demo numbers only (ADR-0038). In the `resets` variant it also answers the
// request that spends a Limit Reset (ADR-0072), keeping what it "spent" in `<dir>/codex-demo.json`, outside every
// Host directory. `<dir>/codex-consume-mode` chooses the answer: `reset` (default), `nothing`, `none` or `hang`.
await writeFile(
  join(bin, 'codex'),
  `#!${process.execPath}
const fs = require('node:fs')
if (!process.argv.includes('app-server')) { console.log('demo host'); process.exit(0) }
const team = /codex-team$/.test(process.env.CODEX_HOME || '')
const resets = ${variant === 'resets'}
// The \`resets\` variant: the team account's check gets no answer, and the main account holds one Limit Reset.
if (team && resets) process.exit(1)
const stateFile = ${JSON.stringify(join(root, 'codex-demo.json'))}
const modeFile = ${JSON.stringify(join(root, 'codex-consume-mode'))}
const H = 3600000
const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')) } catch { return { credits: resets ? 1 : 0, keys: [], resetAt: 0 } } }
const mode = () => { try { return fs.readFileSync(modeFile, 'utf8').trim() } catch { return 'reset' } }
function answer() {
  const st = readState()
  const credits = resets ? { rateLimitResetCredits: { availableCount: st.credits, credits: st.credits ? [{ id: 'demo-credit', grantedAt: ${Math.round((now - 24 * H) / 1000)}, expiresAt: ${Math.round((now + 60 * H) / 1000)}, resetType: 'codexRateLimits', status: 'available' }] : [] } } : {}
  const limits = st.resetAt
    ? { limitId: 'codex', planType: 'plus',
        primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: Math.round((st.resetAt + 5 * H) / 1000) },
        secondary: { usedPercent: 0, windowDurationMins: 10080, resetsAt: Math.round((st.resetAt + 168 * H) / 1000) } }
    : { limitId: 'codex', planType: 'plus',
        primary: { usedPercent: team ? 12 : 38, windowDurationMins: 300, resetsAt: ${Math.round((now + 2.5 * H) / 1000)} },
        secondary: { usedPercent: team ? 27 : 61, windowDurationMins: 10080, resetsAt: ${Math.round((now + 70 * H) / 1000)} } }
  return { rateLimits: limits, rateLimitsByLimitId: { codex: limits }, ...credits }
}
function consume(key) {
  const st = readState()
  if (st.keys.includes(key)) return 'alreadyRedeemed'
  const m = mode()
  if (m === 'none' || st.credits < 1) return 'noCredit'
  if (m === 'nothing' || st.resetAt) return 'nothingToReset'
  fs.writeFileSync(stateFile, JSON.stringify({ credits: st.credits - 1, keys: [...st.keys, key], resetAt: Date.now() }))
  return 'reset'
}
let buf = ''
process.stdin.on('data', d => {
  buf += d
  for (let i; (i = buf.indexOf('\\n')) >= 0; buf = buf.slice(i + 1)) {
    const req = JSON.parse(buf.slice(0, i))
    if (req.method === 'initialized') continue
    let result
    if (req.method === 'initialize') result = { userAgent: 'demo' }
    else if (req.method === 'account/rateLimitResetCredit/consume') {
      // \`hang\`: the request is taken and never answered, as when the answer is lost.
      if (mode() === 'hang') continue
      result = { outcome: consume(req.params.idempotencyKey) }
    } else result = answer()
    process.stdout.write(JSON.stringify({ id: req.id, result }) + '\\n')
  }
})
process.stdin.on('end', () => process.exit(0))
`,
  { mode: 0o755 },
)
// Grok answers sideby's quota check (`grok agent --no-leader stdio`, `_x.ai/billing`, spec §3.26) with fake numbers per
// account, so the Panel shows Grok quota as it does with the real CLI. Nothing here talks to xAI.
await writeFile(
  join(bin, 'grok'),
  `#!${process.execPath}
const args = process.argv.slice(2)
if (args[0] !== 'agent') { console.log('demo host'); process.exit(0) }
const pct = /grok-lab$/.test(process.env.GROK_HOME || '') ? 64 : 31
const day = 86400000
const start = new Date(Math.floor(Date.now() / day) * day - 2 * day)
const config = { creditUsagePercent: pct, currentPeriod: { type: 'USAGE_PERIOD_TYPE_WEEKLY', start: start.toISOString(), end: new Date(start.getTime() + 7 * day).toISOString() } }
let buf = ''
process.stdin.on('data', (d) => {
  buf += d
  for (let i; (i = buf.indexOf('\\n')) >= 0; buf = buf.slice(i + 1)) {
    const req = JSON.parse(buf.slice(0, i))
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { config, subscription_tier: 'SuperGrok' } }) + '\\n')
  }
})
process.stdin.on('end', () => process.exit(0))
`,
  { mode: 0o755 },
)

/** A Codex auth.json whose id_token carries fake email and ChatGPT user id claims (no real token, no signature). */
function codexAuth(email: string, userId: string): string {
  const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const claims = { email, 'https://api.openai.com/auth': { chatgpt_user_id: userId } }
  return JSON.stringify({
    tokens: { id_token: `${part({ alg: 'none' })}.${part(claims)}.demo`, access_token: 'demo' },
  })
}

// Fake ids that tie the demo accounts to the fake Chrome browser users below (spec §3.24).
const CLAUDE_MAIN_ID = '00000000-0000-4000-8000-00000000c1a1'
const CLAUDE_WORK_ID = '00000000-0000-4000-8000-00000000c1a2'
const CODEX_MAIN_ID = 'user-DemoMain00000001'

/**
 * A Chrome Local Storage `.log` holding the given key names (one WriteBatch, values empty), enough for the reader in
 * core/leveldb-keys.ts. Checksums are left zero; the reader does not check them.
 */
function chromeLog(origin: string, names: string[]): Buffer {
  const varint = (n: number) => {
    const out: number[] = []
    for (; n >= 0x80; n >>>= 7) out.push((n & 0x7f) | 0x80)
    out.push(n)
    return out
  }
  const body: number[] = [1, 0, 0, 0, 0, 0, 0, 0, names.length, 0, 0, 0]
  for (const n of names) {
    const key = Buffer.from(`_${origin}\u0000\u0001${n}`, 'latin1')
    body.push(1, ...varint(key.length), ...key, 1, 1)
  }
  return Buffer.from([0, 0, 0, 0, body.length & 0xff, body.length >> 8, 1, ...body])
}

if (variant !== 'empty') {
  // Claude: main + a work subscription + a DeepSeek API account.
  await write('.claude/settings.json', '{\n  "model": "opus"\n}\n')
  // ADR-0135: skills for `sideby skills list`: shared ones, one of Claude Code's own, one of Codex's own, one the shop
  // project ships, one only the user calls, and a hint file that covers some of them.
  const skill = (rel: string, name: string, description: string, more = '') =>
    write(
      `${rel}/${name}/SKILL.md`,
      `---\nname: ${name}\ndescription: ${description}\n${more}---\n\n# ${name}\n`,
    )
  await skill('.claude/skills', 'review', 'Review the current change for bugs before you commit it.')
  await skill(
    '.claude/skills',
    'catch-up',
    'Sum up what changed in this session and what still needs an answer.',
  )
  await skill('.agents/skills', 'plan', 'Turn a rough idea into steps, with the open questions first.')
  await skill('.agents/skills', 'debug', 'Find the cause of a failing test before changing any code.')
  await skill('.agents/skills', 'release-notes', 'Write release notes from the commits since the last tag.')
  await skill('.agents/skills', 'deploy', 'Deploy the app to staging.', 'disable-model-invocation: true\n')
  await skill('.agents/skills', 'explain', 'Explain how a part of the code works, with a picture.')
  await skill('.agents/skills', 'commit', 'Commit the change with a clear message.')
  await skill('.agents/skills', 'write-docs', 'Write or tidy a page of the docs in plain words.')
  await skill('.codex/skills', 'sql-check', 'Check SQL migrations for locks and missing indexes.')
  for (const n of ['plan', 'debug', 'release-notes', 'deploy', 'explain', 'commit', 'write-docs'])
    await symlink(join(home, '.agents/skills', n), join(home, '.claude/skills', n))
  const dayBefore = (ago: number) => iso(-ago * H).slice(0, 10)
  const hints = {
    review: {
      when: 'You changed code and want bugs found before you commit',
      scene: 'Check and ship',
      moments: ['turn-finished'],
      installedAt: dayBefore(24 * 90),
    },
    'catch-up': {
      when: 'You were away and want to know what changed and what waits for you',
      say: 'catch-up',
      scene: 'Read and understand',
      moments: ['returned'],
      installedAt: dayBefore(48),
    },
    plan: {
      when: 'The task is still vague and you want to think it through first',
      say: 'plan a coupon field for the checkout',
      scene: 'Think first',
      moments: ['new-session'],
      installedAt: dayBefore(24 * 60),
    },
    deploy: {
      when: 'A change is merged and should go to staging',
      say: 'deploy the shop app',
      note: 'Asks before it touches production',
      scene: 'Check and ship',
      installedAt: dayBefore(24),
    },
    'release-notes': {
      when: 'Right before you publish a new version',
      scene: 'Check and ship',
      installedAt: dayBefore(72),
    },
    explain: {
      when: 'You want to know how something works before you change it',
      say: '“How does the checkout work out the total?”',
      note: 'For why it was built that way, ask for the commit that added it',
      scene: 'Read and understand',
      installedAt: dayBefore(24 * 9),
    },
    debug: { when: 'A test fails or something broke', scene: 'Fix a bug', installedAt: dayBefore(24 * 20) },
    commit: { when: 'The change is ready to commit', scene: 'Check and ship' },
  }
  const guide = {
    flowIntro: 'Do you change code? Then go from top to bottom.',
    flow: [
      {
        branch: 'You change code',
        steps: [
          { step: 1, nodes: [{ label: 'Get clear first', scene: 'Think first', skills: ['plan'] }] },
          {
            step: 2,
            nodes: [
              { label: 'Fix a bug', scene: 'Fix a bug', skills: ['debug'] },
              { label: 'Change the database', scene: 'Fix a bug', skills: ['sql-check'] },
            ],
          },
          { step: 3, nodes: [{ label: 'Look for bugs', scene: 'Check and ship', skills: ['review'] }] },
          {
            step: 4,
            nodes: [
              {
                label: 'Ship it',
                scene: 'Check and ship',
                skills: ['review', 'commit', 'deploy', 'release-notes'],
              },
            ],
          },
        ],
      },
      {
        branch: 'You do not change code',
        steps: [
          {
            step: 1,
            nodes: [
              {
                label: 'Understand something',
                scene: 'Read and understand',
                skills: ['explain', 'catch-up'],
              },
              { label: 'Write', scene: 'Write docs', skills: ['write-docs'] },
            ],
          },
        ],
      },
    ],
    scenes: [
      { name: 'Think first', skills: ['plan'], note: 'When the task is still vague' },
      {
        name: 'Fix a bug',
        skills: ['debug', 'sql-check'],
        note: 'Find the cause before you change anything',
      },
      {
        name: 'Check and ship',
        skills: ['review', 'commit', 'deploy', 'release-notes'],
        note: 'Look for bugs before you commit',
      },
      { name: 'Read and understand', skills: ['explain', 'catch-up'] },
      { name: 'Write docs', skills: ['write-docs'] },
    ],
  }
  await write(
    '.config/sideby/skill-hints.json',
    `${JSON.stringify({ schemaVersion: 1, skills: hints, ...guide }, null, 2)}\n`,
  )
  await write('.claude/CLAUDE.md', '# My rules\n')
  await write(
    '.claude.json',
    JSON.stringify({
      oauthAccount: {
        emailAddress: 'me@example.com',
        organizationName: "me@example.com's Organization",
        accountUuid: CLAUDE_MAIN_ID,
      },
      mcpServers: { github: { command: 'gh-mcp' } },
    }),
    0o600,
  )
  // Codex, Grok and pi main accounts.
  await write('.codex/config.toml', 'model = "gpt-5.5"\n')
  await write('.codex/AGENTS.md', '# My rules\n')
  await mkdir(join(home, '.codex/skills'), { recursive: true })
  await write('.codex/auth.json', codexAuth('me@example.com', CODEX_MAIN_ID), 0o600)
  await write('.grok/config.toml', 'model = "grok-code"\n')
  await mkdir(join(home, '.grok/skills'), { recursive: true })
  await mkdir(join(home, '.grok/hooks'), { recursive: true })
  await write('.grok/hooks/notify.sh', '#!/bin/sh\n', 0o755)
  await write(
    '.grok/auth.json',
    JSON.stringify({ 'https://auth.x.ai::00000000-demo': { email: 'me@example.com', access_token: 'demo' } }),
    0o600,
  )
  await write('.pi/agent/AGENTS.md', '# My rules\n')
  await write('.pi/agent/auth.json', '{}', 0o600)
  await write('.pi/agent/settings.json', '{"defaultProvider":"glm","defaultModel":"glm-5"}')

  const rt = await createRuntime({ env: { HOME: home, PATH: `${bin}:/usr/bin:/bin` } })
  await rt.createAccount('claude', 'work')
  await rt.createAccount('claude', 'deepseek', { api: true })
  await rt.createAccount('codex', 'team')
  await rt.createAccount('grok', 'lab')
  await write(
    '.grok-lab/auth.json',
    JSON.stringify({ 'https://auth.x.ai::00000000-lab': { email: 'lab@example.com', access_token: 'demo' } }),
    0o600,
  )
  // Short commands, so the Panel shows them next to the account names as people really use it.
  await rt.addAlias('ccw', 'claude:work')
  await rt.addAlias('ccd', 'claude:deepseek')
  await rt.addAlias('cxt', 'codex:team')
  await write(
    '.claude-work/.claude.json',
    JSON.stringify({
      oauthAccount: {
        emailAddress: 'work@example.com',
        organizationName: 'Example Team',
        accountUuid: CLAUDE_WORK_ID,
      },
      mcpServers: { github: { command: 'gh-mcp' } },
    }),
    0o600,
  )
  await write(
    '.claude-deepseek/proxy.env',
    'ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic\nANTHROPIC_AUTH_TOKEN=demo\nANTHROPIC_MODEL=deepseek-v4\n',
    0o600,
  )
  await write('.codex-team/auth.json', codexAuth('team@example.com', 'user-DemoTeam00000002'), 0o600)

  // Chrome with three browser users, for "Open in browser" (spec §3.24). Finding sign-ins stays off, as for a new
  // user; turn it on in the Panel to see Personal and Work matched.
  const chrome = 'Library/Application Support/Google/Chrome'
  await write(
    `${chrome}/Local State`,
    JSON.stringify({
      profile: {
        info_cache: {
          Default: { name: 'Personal' },
          'Profile 1': { name: 'Work' },
          'Profile 2': { name: 'School' },
        },
      },
    }),
  )
  const ls = (dir: string) => join(home, chrome, dir, 'Local Storage/leveldb')
  for (const dir of ['Default', 'Profile 1', 'Profile 2']) await mkdir(ls(dir), { recursive: true })
  await writeFile(
    join(ls('Default'), '000003.log'),
    Buffer.concat([
      chromeLog('https://claude.ai', [`persisted.ccd-session-presets.${CLAUDE_MAIN_ID}.demo-org`]),
      chromeLog('https://chatgpt.com', [`cache/${CODEX_MAIN_ID}/demo-workspace/models`]),
    ]),
  )
  await writeFile(
    join(ls('Profile 1'), '000003.log'),
    chromeLog('https://claude.ai', [`frame-design-systems:demo-org:${CLAUDE_WORK_ID}`]),
  )
  await writeFile(join(ls('Profile 2'), '000003.log'), chromeLog('https://claude.ai', ['theme']))
  // A fixable issue for the health section: Grok refuses linked hooks.
  await rm(join(home, '.grok-lab/hooks'), { recursive: true, force: true })
  await symlink(join(home, '.grok/hooks'), join(home, '.grok-lab/hooks'))

  // Usage: Claude session records and Codex rollouts.
  const claudeTurn = (id: string, at: number, input: number, output: number, cache: number) =>
    JSON.stringify({
      type: 'assistant',
      timestamp: iso(-at),
      sessionId: `s-${id.slice(0, 2)}`,
      message: {
        id,
        usage: {
          input_tokens: input,
          output_tokens: output,
          cache_read_input_tokens: cache,
          cache_creation_input_tokens: 2_000,
        },
      },
    })
  await write(
    '.claude/projects/demo/a.jsonl',
    [
      claudeTurn('m1', 2 * H, 52_000, 9_100, 4_100_000),
      claudeTurn('m2', 26 * H, 31_000, 6_400, 2_800_000),
    ].join('\n'),
  )
  await write(
    '.claude-work/projects/demo/b.jsonl',
    [
      claudeTurn('w1', 1 * H, 88_000, 15_200, 9_600_000),
      claudeTurn('w2', 50 * H, 61_000, 12_000, 7_300_000),
    ].join('\n'),
  )
  // Context tuning (spec §3.18): one long Claude session that compacted twice, and a Codex rollout that compacted once.
  const tuneRows: string[] = []
  for (let i = 0; i < 400; i++) {
    const at = 3 * H - i * 20_000
    if (i > 0 && i % 190 === 0)
      tuneRows.push(
        JSON.stringify({
          type: 'system',
          subtype: 'compact_boundary',
          timestamp: iso(-at),
          sessionId: 's-tune',
          compactMetadata: { trigger: 'auto', preTokens: 190_000, postTokens: 20_000 },
        }),
      )
    tuneRows.push(
      JSON.stringify({
        type: 'assistant',
        timestamp: iso(-at),
        sessionId: 's-tune',
        message: {
          id: `tune-${i}`,
          model: 'claude-opus-5-5',
          usage: {
            input_tokens: 10,
            output_tokens: 300,
            cache_read_input_tokens: 19_000 + (i % 190) * 900,
            cache_creation_input_tokens: 900,
            cache_creation: { ephemeral_5m_input_tokens: 900, ephemeral_1h_input_tokens: 0 },
          },
        },
      }),
    )
  }
  await write('.claude/projects/demo/tune.jsonl', tuneRows.join('\n'))
  const tuneCodex = (kind: string, at: number, payload: object) =>
    JSON.stringify({ timestamp: iso(-at), type: kind, payload })
  const codexCount = (at: number, input: number) =>
    tuneCodex('event_msg', at, {
      type: 'token_count',
      info: { last_token_usage: { input_tokens: input }, model_context_window: 258_400 },
    })
  await write(
    `.codex/sessions/${new Date(now).toISOString().slice(0, 10).replace(/-/g, '/')}/rollout-demo-tune.jsonl`,
    [
      tuneCodex('turn_context', 2 * H, { model: 'gpt-demo' }),
      codexCount(2 * H - 1000, 120_000),
      codexCount(2 * H - 2000, 232_000),
      tuneCodex('compacted', 2 * H - 3000, { message: 'summary' }),
      codexCount(2 * H - 4000, 36_000),
    ].join('\n'),
  )
  const rollout = (at: number, five: number, seven: number) =>
    JSON.stringify({
      timestamp: iso(-at),
      type: 'event_msg',
      payload: {
        type: 'token_count',
        info: {
          total_token_usage: {
            input_tokens: 820_000,
            cached_input_tokens: 610_000,
            output_tokens: 41_000,
            total_tokens: 861_000,
          },
        },
        rate_limits: {
          primary: { used_percent: five, window_minutes: 300, resets_at: Math.round((now + 2.5 * H) / 1000) },
          secondary: {
            used_percent: seven,
            window_minutes: 10080,
            resets_at: Math.round((now + 70 * H) / 1000),
          },
          plan_type: 'plus',
        },
      },
    })
  const day = new Date(now).toISOString().slice(0, 10).replace(/-/g, '/')
  await write(`.codex/sessions/${day}/rollout-demo-1.jsonl`, rollout(0.4 * H, 38, 61))
  await write(`.codex-team/sessions/${day}/rollout-demo-2.jsonl`, rollout(3 * H, 12, 27))

  // Session History (spec §3.33): a few past conversations in two projects, one of them in a folder that is gone.
  // Codex's rollout sits days back, so the quota above still comes from today's files.
  const shop = join(home, 'code/shop')
  await mkdir(join(shop, '.git'), { recursive: true })
  await mkdir(join(shop, 'web'), { recursive: true })
  await skill(
    'code/shop/.claude/skills',
    'shop-cart',
    'How the shop cart works. Use when a change touches the cart.',
  )
  await mkdir(join(home, 'code/blog'), { recursive: true })
  const D = 24 * H
  const lines = (recs: object[]) => `${recs.map((r) => JSON.stringify(r)).join('\n')}\n`
  const claudeTalk = (
    sid: string,
    cwd: string,
    branch: string,
    startAgo: number,
    turns: [string, string][],
  ) =>
    lines(
      turns.flatMap(([q, a], i) => [
        {
          type: 'user',
          sessionId: sid,
          cwd,
          gitBranch: branch,
          entrypoint: 'cli',
          timestamp: iso(-startAgo + i * 240_000),
          message: { role: 'user', content: q },
        },
        {
          type: 'assistant',
          sessionId: sid,
          timestamp: iso(-startAgo + i * 240_000 + 60_000),
          message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: a }] },
        },
      ]),
    )
  await write(
    '.claude/projects/-code-shop/4c1d101f-0000-4000-8000-000000000101.jsonl',
    claudeTalk('4c1d101f-0000-4000-8000-000000000101', shop, 'feat/login', 6 * D, [
      [
        'Redesign the login page: one column, bigger buttons, and show the error under the field.',
        'Done. The form is one column, buttons are 44 px tall, and errors show under each field.',
      ],
      [
        'Also remember the email after a failed sign-in.',
        'The email field now keeps its value after a failed sign-in.',
      ],
    ]),
  )
  await write(
    '.claude/projects/-code-shop/4c1d102f-0000-4000-8000-000000000102.jsonl',
    claudeTalk('4c1d102f-0000-4000-8000-000000000102', join(shop, 'web'), 'main', 0.5 * H, [
      [
        'Why does checkout take 3 seconds on the first load?',
        'The product images are not cached. I added a cache header and lazy loading below the fold.',
      ],
    ]),
  )
  await write(
    '.claude-work/projects/-code-blog/4c1d103f-0000-4000-8000-000000000103.jsonl',
    claudeTalk('4c1d103f-0000-4000-8000-000000000103', join(home, 'code/blog'), 'main', 2 * D, [
      ['Write an RSS feed for the blog.', 'Added /feed.xml with the 20 newest posts.'],
    ]),
  )
  await write(
    '.claude/projects/-code-old-app/4c1d104f-0000-4000-8000-000000000104.jsonl',
    claudeTalk('4c1d104f-0000-4000-8000-000000000104', join(home, 'code/old-app'), 'main', 40 * D, [
      ['Move the old app to the new API.', 'All calls now use /v2; the old client is removed.'],
    ]),
  )
  await write(
    `.pi/agent/sessions/--code-blog--/2026-demo_4c1d401f-0000-4000-8000-000000000401.jsonl`,
    lines([
      {
        type: 'session',
        id: '4c1d401f-0000-4000-8000-000000000401',
        cwd: join(home, 'code/blog'),
        timestamp: iso(-9 * D),
      },
      {
        type: 'message',
        timestamp: iso(-9 * D + 60_000),
        message: { role: 'user', content: [{ type: 'text', text: 'Fix the broken links in old posts.' }] },
      },
      {
        type: 'message',
        timestamp: iso(-9 * D + 120_000),
        message: {
          role: 'assistant',
          model: 'pi-demo',
          content: [
            {
              type: 'text',
              text: 'Fixed 12 links; 3 pages no longer exist, so those links now point to the archive.',
            },
          ],
        },
      },
    ]),
  )
  const codexDay = new Date(now - 3 * D).toISOString().slice(0, 10).replace(/-/g, '/')
  const codexAt = (i: number) => iso(-3 * D + i * 60_000)
  await write(
    `.codex/sessions/${codexDay}/rollout-demo-history-4c1d201f-0000-4000-8000-000000000201.jsonl`,
    lines([
      {
        timestamp: codexAt(0),
        type: 'session_meta',
        payload: {
          id: '4c1d201f-0000-4000-8000-000000000201',
          cwd: shop,
          source: 'cli',
          originator: 'codex_cli_rs',
          git: { branch: 'fix/cart' },
        },
      },
      { timestamp: codexAt(0), type: 'turn_context', payload: { model: 'gpt-demo' } },
      {
        timestamp: codexAt(1),
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: 'The cart total is wrong when a coupon and free shipping are both used.',
            },
          ],
        },
      },
      {
        timestamp: codexAt(2),
        type: 'response_item',
        payload: { type: 'function_call', name: 'shell', arguments: '{}' },
      },
      {
        timestamp: codexAt(3),
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: 'Fixed: the coupon was applied after shipping. Added a test for both together.',
            },
          ],
        },
      },
    ]),
  )
  await write(
    `.grok/sessions/${encodeURIComponent(join(home, 'code/blog'))}/4c1d301f-0000-4000-8000-000000000301/summary.json`,
    JSON.stringify({
      generated_title: 'Dark mode for the blog',
      git_root_dir: join(home, 'code/blog'),
      head_branch: 'main',
      current_model_id: 'grok-code',
      created_at: iso(-26 * H),
      last_active_at: iso(-25 * H),
    }),
  )
  await write(
    `.grok/sessions/${encodeURIComponent(join(home, 'code/blog'))}/4c1d301f-0000-4000-8000-000000000301/chat_history.jsonl`,
    lines([
      { type: 'user', timestamp: iso(-26 * H), content: 'Add a dark mode that follows the system setting.' },
      {
        type: 'assistant',
        timestamp: iso(-25 * H),
        content: 'Added prefers-color-scheme styles and a toggle in the header.',
      },
    ]),
  )

  // Unattended Mode's Pending Decisions (spec §3.37), grouped by Project on the Unattended page: in `shop` (one session
  // in the repository, where the user replied later, and one in a worktree that folds into it, where only sideby's and
  // Claude Code's own notes came after), in `blog` (nobody came back), one kept outside any session, and one in `blog`
  // marked done half an hour ago, for the done list and its Reopen.
  const checkout = join(home, 'code/shop-worktrees/checkout-fix')
  await mkdir(checkout, { recursive: true })
  await writeFile(join(checkout, '.git'), `gitdir: ${join(shop, '.git/worktrees/checkout-fix')}\n`)
  const night = {
    shop: '4c1d105f-0000-4000-8000-000000000105',
    checkout: '4c1d106f-0000-4000-8000-000000000106',
    blog: '4c1d107f-0000-4000-8000-000000000107',
  }
  const blog = join(home, 'code/blog')
  const turn = (
    sid: string,
    cwd: string,
    ago: number,
    role: 'user' | 'assistant',
    text: string,
    extra: Record<string, unknown> = {},
  ) => ({
    type: role,
    sessionId: sid,
    cwd,
    gitBranch: 'main',
    entrypoint: 'cli',
    timestamp: iso(-ago),
    ...(role === 'user' ? { origin: { kind: 'human' } } : {}),
    ...extra,
    message:
      role === 'user'
        ? { role, content: text }
        : { role, model: 'claude-opus-5-5', content: [{ type: 'text', text }] },
  })
  await write(
    `.claude/projects/-code-shop/${night.shop}.jsonl`,
    lines([
      turn(night.shop, shop, 10 * H, 'user', 'Get the new checkout ready to ship.'),
      turn(
        night.shop,
        shop,
        9 * H,
        'assistant',
        'It is ready. Ship it tonight, or wait for the payment review?',
      ),
      turn(night.shop, shop, 7.5 * H, 'user', 'Wait for the payment review, then ship it tomorrow.'),
      turn(night.shop, shop, 7.4 * H, 'assistant', 'Understood: it waits for the review.'),
    ]),
  )
  await write(
    `.claude-work/projects/-code-shop-worktrees-checkout-fix/${night.checkout}.jsonl`,
    lines([
      turn(
        night.checkout,
        checkout,
        6 * H,
        'user',
        'Fix the cart total when a coupon and free shipping meet.',
      ),
      turn(
        night.checkout,
        checkout,
        5 * H,
        'assistant',
        'Fixed, with a test. The old legacy-cart branch can go.',
      ),
      // Only notes came after: sideby's own (Claude Code keeps it as meta) and a background task's.
      turn(night.checkout, checkout, 4.9 * H, 'user', 'Stop hook feedback: Nobody is here to answer.', {
        isMeta: true,
        origin: undefined,
      }),
      turn(night.checkout, checkout, 4.5 * H, 'user', '<task-notification>Build done</task-notification>', {
        origin: { kind: 'task-notification' },
      }),
    ]),
  )
  await write(
    `.claude-work/projects/-code-blog/${night.blog}.jsonl`,
    lines([
      turn(night.blog, blog, 3.5 * H, 'user', 'Write a post that announces the RSS feed.'),
      turn(
        night.blog,
        blog,
        3 * H,
        'assistant',
        'The post is written. Publish it now, or keep it as a draft?',
      ),
    ]),
  )
  // ADR-0150: one Side Chat about the blog session, for the reader on the Sessions page.
  const sideDir = '.local/state/sideby/sidechat/chats'
  const sideChat = '5ade0c4a00000001'
  const sideTurn = (id: string, ago: number, question: string, answer: string) => ({
    id,
    question,
    askedAt: iso(-ago),
    account: 'claude:main',
    accountLabel: 'claude:main',
    model: 'sonnet',
    effort: 'low',
    status: 'done',
    answer,
    firstTextMs: 2300,
    totalMs: 4600,
    excerpt: { entries: 2, leftOut: 0, matched: 0, running: [] },
    usage: { inputTokens: 3552, outputTokens: 96 },
  })
  await write(
    `${sideDir}/${sideChat}.json`,
    JSON.stringify({
      id: sideChat,
      session: {
        account: 'claude:work',
        accountLabel: 'ccw',
        family: 'claude',
        sessionId: night.blog,
        title: 'Write a post that announces the RSS feed.',
      },
      title: 'What is left to do?',
      createdAt: iso(-2.9 * H),
      updatedAt: iso(-2.8 * H),
      turns: [
        sideTurn(
          'a1b2c3d4',
          2.9 * H,
          'What is left to do?',
          'The post is **written but not published**. The session asked you one thing:\n\n- Publish it now, or\n- keep it as a draft',
        ),
        sideTurn(
          'a1b2c3d5',
          2.8 * H,
          'Does the post say where the feed is?',
          'The record does not show the text of the post, so I cannot tell.',
        ),
      ],
    }),
    0o600,
  )
  for (const dir of ['.local/state/sideby', '.local/state/sideby/sidechat', sideDir])
    await chmod(join(home, dir), 0o700)
  const pendingDir = '.local/state/sideby/unattended/pending'
  let n = 0
  const decide = async (ago: number, d: Record<string, unknown>) => {
    const at = now - ago
    const id = `${at.toString(36)}-${(0xa0b0c0 + n++).toString(16)}`
    await write(
      `${pendingDir}/${id}.json`,
      `${JSON.stringify({ id, at: new Date(at).toISOString(), ...d })}\n`,
      0o600,
    )
    return id
  }
  const claudeAt = (account: string, sessionId: string, cwd: string) => ({
    family: 'claude',
    account,
    sessionId,
    cwd,
  })
  await decide(9 * H, {
    kind: 'question',
    ...claudeAt('claude:main', night.shop, shop),
    text: 'Ship the new checkout tonight, or wait for the payment review?\n- Wait for the review (recommended)\n- Ship tonight',
  })
  await decide(8.5 * H, {
    kind: 'permission',
    ...claudeAt('claude:main', night.shop, shop),
    text: 'Bash: rm (Remove the old build folder)',
  })
  await decide(5 * H, {
    kind: 'deferred',
    ...claudeAt('claude:work', night.checkout, checkout),
    text: 'Deleting the old `legacy-cart` branch is left for the user.',
  })
  const publishQuestion = await decide(3 * H, {
    kind: 'question',
    ...claudeAt('claude:work', night.blog, blog),
    text: 'Publish the RSS post now, or keep it as a draft until Monday?\n- Keep it as a draft (recommended)\n- Publish now',
  })
  // ADR-0126: the same matter left undone seconds after the refused question, attached to it: one card of two.
  await decide(3 * H - 7000, {
    kind: 'deferred',
    ...claudeAt('claude:work', night.blog, blog),
    text: 'Publishing the RSS post is left for the user; it stays a draft.',
    attachTo: publishQuestion,
  })
  await decide(2.5 * H, {
    kind: 'question',
    ...claudeAt('claude:work', night.blog, blog),
    text: 'Want me to also add a JSON feed?',
    waited: 10,
  })
  await decide(1 * H, {
    kind: 'deferred',
    family: 'unknown',
    text: 'Renew the staging certificate before Friday.',
  })
  await decide(4 * H, {
    kind: 'deferred',
    ...claudeAt('claude:work', night.blog, blog),
    text: 'Moving the old drafts into `drafts/archive` is left for the user.',
    doneAt: iso(-0.5 * H),
  })
  for (const dir of ['.local/state/sideby', '.local/state/sideby/unattended', pendingDir])
    await chmod(join(home, dir), 0o700)

  // Claude quota as the status line wrapper would have cached it.
  const cache = (five: number, seven: number, at: number) =>
    JSON.stringify({
      observedAt: iso(-at),
      windows: [
        { label: '5h', windowMinutes: 300, usedPercent: five, resetsAt: iso(1.8 * H) },
        { label: '7d', windowMinutes: 10080, usedPercent: seven, resetsAt: iso(96 * H) },
      ],
    })
  // `resets`: the team account's last good answer is three hours old, and its Host stopped answering since.
  if (variant === 'resets')
    await write(
      '.local/state/sideby/quota/codex/team.fetched.json',
      `${JSON.stringify({
        version: 1,
        attemptedAt: iso(-3 * H),
        quota: {
          status: 'ok',
          windows: [
            { label: '5h', windowMinutes: 300, usedPercent: 12, resetsAt: iso(2.5 * H) },
            { label: '7d', windowMinutes: 10080, usedPercent: 27, resetsAt: iso(70 * H) },
          ],
          observedAt: iso(-3 * H),
          source: 'codex app-server account/rateLimits/read',
          plan: 'plus',
        },
      })}\n`,
      0o600,
    )
  await write('.local/state/sideby/quota/claude/main.json', cache(35, 44, 0.2 * H))
  await write('.local/state/sideby/quota/claude/work.json', cache(23, 91, 1.1 * H))
  const wrapped = JSON.stringify(
    { model: 'opus', statusLine: { type: 'command', command: 'sideby statusline-tap' } },
    null,
    2,
  )
  await write('.claude/settings.json', `${wrapped}\n`)

  if (variant === 'duplicate') {
    // ADR-0144: a second Claude folder signed in as the main account's login, with sessions, memory, a short command,
    // a pin and a place in the handoff order of its own, so a merge has something of each kind to move or point at main.
    await rt.createAccount('claude', '001')
    await rt.addAlias('cc001', 'claude:001')
    await write(
      '.claude-001/.claude.json',
      JSON.stringify({
        oauthAccount: {
          emailAddress: 'me@example.com',
          organizationName: "me@example.com's Organization",
          accountUuid: CLAUDE_MAIN_ID,
        },
      }),
      0o600,
    )
    const turn = (session: string, id: string, at: number, text: string) =>
      [
        JSON.stringify({
          type: 'user',
          timestamp: iso(-at - 0.01 * H),
          sessionId: session,
          cwd: '/code/shop',
          message: { role: 'user', content: text },
        }),
        JSON.stringify({
          type: 'assistant',
          timestamp: iso(-at),
          sessionId: session,
          cwd: '/code/shop',
          message: {
            id,
            model: 'claude-opus-5-5',
            content: [{ type: 'text', text: 'Done.' }],
            usage: { input_tokens: 12_000, output_tokens: 2_400, cache_read_input_tokens: 900_000 },
          },
        }),
      ].join('\n')
    const refund = '4c1da01f-0000-4000-8000-000000000a01'
    const search = '4c1da02f-0000-4000-8000-000000000a02'
    await write(
      `.claude-001/projects/-code-shop/${refund}.jsonl`,
      turn(refund, 'd1', 3 * H, 'Add a refund button'),
    )
    await write(
      `.claude-001/projects/-code-shop/${refund}/subagents/agent-a1.jsonl`,
      turn(refund, 'd2', 2.9 * H, 'Find the order model'),
    )
    await write(
      `.claude-001/projects/-code-docs/${search}.jsonl`,
      turn(search, 'd3', 30 * H, 'Fix the search box'),
    )
    await write('.claude-001/projects/-code-shop/memory/MEMORY.md', '- [Refunds](refunds.md)\n')
    await write(
      '.claude-001/projects/-code-shop/memory/refunds.md',
      'Refunds go through the orders service.\n',
    )
    await write(`.claude-001/file-history/${refund}/checkout.ts@v1`, 'export const total = 0\n')
    await write(`.claude-001/session-env/${refund}/hook-env`, '')
    await write('.claude-001/history.jsonl', `${JSON.stringify({ display: 'Add a refund button' })}\n`)
    await write('.local/state/sideby/quota/claude/001.json', cache(35, 44, 3 * H))
    const configFile = join(home, '.config/sideby/config.json')
    const config = JSON.parse(await readFile(configFile, 'utf8'))
    config.display = { ...config.display, pinned: { ...config.display?.pinned, claude: ['001'] } }
    config.handoff = {
      ...config.handoff,
      families: { claude: { policy: 'order', order: ['claude:001', 'claude:work'] } },
    }
    await writeFile(configFile, `${JSON.stringify(config, null, 2)}\n`)
  }

  if (variant === 'error' || variant === 'slow') {
    // A local plugin Family that fails (error) or answers slowly (slow), to show those Panel states.
    const dir = '.config/sideby/plugins/demo-states'
    await write(`${dir}/plugin.json`, JSON.stringify({ name: 'demo-states', version: '1.0.0' }))
    await write(
      `${dir}/index.ts`,
      `export default {
  name: 'demo-states',
  register(api) {
    api.family({
      id: 'lab', title: 'Lab CLI', bin: 'lab', installUrl: 'https://example.invalid/lab', selectVar: 'LAB_HOME',
      layout: { main: '.lab', account: '.lab-<name>' }, hijackVars: [], apiVars: [], sharedItems: [],
      login: { args: ['login'], hint: '' },
      async model() { ${variant === 'error' ? "throw new Error('settings.json is not valid JSON')" : "await new Promise((r) => setTimeout(r, 6000)); return 'lab-1'"} },
    })
  },
}
`,
    )
    await chmod(join(home, '.config/sideby/plugins'), 0o755)
    await chmod(join(home, dir), 0o755)
    await mkdir(join(home, '.lab'), { recursive: true })
  }
}
const envs = `HOME=${home} XDG_CONFIG_HOME=${home}/.config XDG_STATE_HOME=${home}/.local/state PATH=${bin}:$PATH`
console.log(`demo HOME (${variant}): ${home}\nstart: ${envs} node src/cli/main.ts ui`)
