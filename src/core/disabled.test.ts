import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { fakeHost, withFakeHome } from '../../testing/index.ts'
import { checkSchema, codexMain, sideby } from '../cli/cli-test-helpers.ts'
import { createRuntime } from '../runtime.ts'
import { CLI_COMMANDS } from './cli-commands.ts'
import {
  applyDisabledUndoPatch,
  buildDisabledUndoPatch,
  isAccountDisabled,
  isFamilyDisabled,
  planDisabledChange,
} from './disabled.ts'

describe('Disabled families and accounts (ADR-0095)', () => {
  it('plans family disable with keep exceptions and restores keep across enable/disable toggles', () => {
    const first = planDisabledChange({
      current: {},
      kind: 'family',
      family: 'claude',
      target: 'claude',
      disable: true,
      keepNames: ['ds', 'glm'],
    })
    assert.deepEqual(first.next, { families: ['claude'], keep: { claude: ['ds', 'glm'] } })
    assert.equal(isFamilyDisabled('claude', first.next), true)
    assert.equal(isAccountDisabled({ family: 'claude', name: 'main' }, first.next), true)
    assert.equal(isAccountDisabled({ family: 'claude', name: 'ds' }, first.next), false)

    const enabled = planDisabledChange({
      current: first.next,
      kind: 'family',
      family: 'claude',
      target: 'claude',
      disable: false,
    })
    assert.deepEqual(enabled.next, { keep: { claude: ['ds', 'glm'] } })
    assert.equal(isFamilyDisabled('claude', enabled.next), false)
    assert.equal(isAccountDisabled({ family: 'claude', name: 'main' }, enabled.next), false)

    const reDisabled = planDisabledChange({
      current: enabled.next,
      kind: 'family',
      family: 'claude',
      target: 'claude',
      disable: true,
    })
    assert.deepEqual(reDisabled.next, { families: ['claude'], keep: { claude: ['ds', 'glm'] } })
    assert.deepEqual(reDisabled.kept, ['ds', 'glm'])

    const cleared = planDisabledChange({
      current: reDisabled.next,
      kind: 'family',
      family: 'claude',
      target: 'claude',
      disable: true,
      all: true,
    })
    assert.deepEqual(cleared.next, { families: ['claude'] })
    assert.equal(isAccountDisabled({ family: 'claude', name: 'ds' }, cleared.next), true)
    // API accounts stay active automatically when only the family subscriptions are paused.
    assert.equal(isAccountDisabled({ family: 'claude', name: '009', kind: 'api' }, cleared.next), false)
    assert.equal(
      isAccountDisabled({ family: 'claude', name: '009', kind: 'api' }, { accounts: { claude: ['009'] } }),
      true,
    )
  })

  it('keeps API accounts runnable automatically when disabling a family without --keep', async () => {
    await withFakeHome(async (h) => {
      await h.write('.claude/settings.json', '{}')
      await h.write(
        '.claude.json',
        JSON.stringify({ oauthAccount: { emailAddress: 'main@example.com' } }),
        0o600,
      )
      await h.write('.claude-work/settings.json', '{}')
      await h.write(
        '.claude-work/.claude.json',
        JSON.stringify({ oauthAccount: { emailAddress: 'work@example.com' } }),
        0o600,
      )
      await h.write('.claude-deepseek/settings.json', '{}')
      await h.write('.claude-deepseek/proxy.env', 'ANTHROPIC_BASE_URL=https://api.example.com\n', 0o600)
      await fakeHost(h, 'claude')
      await h.write('.config/sideby/config.json', JSON.stringify({ aliases: { relay: 'claude:deepseek' } }))

      const dis = await sideby(h, ['disable', 'claude', '--json'])
      assert.equal(dis.code, 0, dis.out)
      const out = checkSchema('disable', dis.out) as { kept: string[]; config: { families?: string[] } }
      assert.deepEqual(out.config.families, ['claude'])

      const listText = await sideby(h, ['list'])
      assert.equal(listText.code, 0)
      assert.doesNotMatch(listText.out, /claude:main|claude:work/)
      assert.match(listText.out, /claude:deepseek/)

      const rt = await createRuntime({ env: h.env })
      const apiLaunch = await rt.prepareLaunch('relay', ['--version'], 'run')
      assert.equal(apiLaunch.account.ref, 'claude:deepseek')
      await assert.rejects(
        () => rt.prepareLaunch('claude:work', ['--version'], 'run'),
        /sideby enable claude/,
      )
    })
  })

  it('toggles same-login peers together when disabling a single account', () => {
    const off = planDisabledChange({
      current: {},
      kind: 'account',
      family: 'claude',
      target: 'claude:work',
      disable: true,
      names: ['main', 'work'],
    })
    assert.deepEqual(off.next, { accounts: { claude: ['main', 'work'] } })
    assert.equal(isAccountDisabled({ family: 'claude', name: 'main' }, off.next), true)
    assert.equal(isAccountDisabled({ family: 'claude', name: 'other' }, off.next), false)

    const on = planDisabledChange({
      current: off.next,
      kind: 'account',
      family: 'claude',
      target: 'claude:main',
      disable: false,
      names: ['main', 'work'],
    })
    assert.deepEqual(on.next, {})
  })

  it('pauses quota checks, next, ask choices and run while keeping API exceptions and session history', async () => {
    await withFakeHome(async (h) => {
      await h.write('.claude/settings.json', '{}')
      await h.write(
        '.claude.json',
        JSON.stringify({ oauthAccount: { emailAddress: 'main@example.com' } }),
        0o600,
      )
      await h.write('.claude-work/settings.json', '{}')
      await h.write(
        '.claude-work/.claude.json',
        JSON.stringify({ oauthAccount: { emailAddress: 'work@example.com' } }),
        0o600,
      )
      await h.write('.claude-deepseek/settings.json', '{}')
      await h.write('.claude-deepseek/proxy.env', 'ANTHROPIC_BASE_URL=https://api.example.com\n', 0o600)
      await h.write(
        '.claude-work/projects/-tmp-demo/sess-11111111-1111-4111-8111-111111111111.jsonl',
        `${JSON.stringify({
          type: 'user',
          cwd: h.home,
          timestamp: '2026-11-29T10:00:00Z',
          message: { role: 'user', content: 'remember paused history check' },
        })}\n`,
      )
      await fakeHost(h, 'claude')
      await codexMain(h)
      await fakeHost(h, 'codex')
      await h.write('.config/sideby/config.json', JSON.stringify({ aliases: { relay: 'claude:deepseek' } }))

      const dis = await sideby(h, ['disable', 'claude', '--keep', 'relay', '--json'])
      assert.equal(dis.code, 0, dis.out)
      const disOut = checkSchema('disable', dis.out) as { kept: string[]; config: Record<string, unknown> }
      assert.deepEqual(disOut.kept, ['deepseek'])

      const status = await sideby(h, ['disable', '--json'])
      assert.equal(status.code, 0, status.out)
      checkSchema('disable', status.out)

      const listText = await sideby(h, ['list'])
      assert.equal(listText.code, 0)
      assert.doesNotMatch(listText.out, /claude:main|claude:work/)
      assert.match(listText.out, /claude:deepseek/)
      assert.match(listText.out, /2 disabled; sideby list --all/)

      const listAll = await sideby(h, ['list', '--all'])
      assert.match(listAll.out, /claude:work.*\(disabled\)/)

      const choices = checkSchema('ask-choices', (await sideby(h, ['ask', '--choices', '--json'])).out) as {
        accounts: { ref: string }[]
      }
      const choiceRefs = choices.accounts.map((a) => a.ref)
      assert.equal(choiceRefs.includes('claude:main'), false)
      assert.equal(choiceRefs.includes('claude:work'), false)
      assert.equal(choiceRefs.includes('claude:deepseek'), true)
      assert.equal(choiceRefs.includes('codex:main'), true)

      const blockedRun = await sideby(h, ['run', 'claude:work'])
      assert.equal(blockedRun.code, 1)
      assert.match(blockedRun.err, /sideby enable claude/)

      const blockedNext = await sideby(h, ['next', 'claude', '--dry-run'])
      assert.equal(blockedNext.code, 1)
      assert.match(blockedNext.err, /sideby enable claude/)

      const rt = await createRuntime({ env: h.env })
      const q = await rt.quota((await rt.accounts()).find((a) => a.ref === 'claude:work')!)
      assert.deepEqual(q, {
        status: 'unavailable',
        reason: 'not-enabled',
        detail: 'claude:work is disabled',
      })
      const keptLaunch = await rt.prepareLaunch('relay', ['--version'], 'run')
      assert.equal(keptLaunch.account.ref, 'claude:deepseek')

      const hist = await sideby(h, ['history', '--json'])
      assert.equal(hist.code, 0, hist.out)
      assert.match(hist.out, /sess-11111111/)

      const en = await sideby(h, ['enable', 'claude', '--json'])
      assert.equal(en.code, 0, en.out)
      checkSchema('enable', en.out)
      const cfg = JSON.parse(await readFile(h.path('.config/sideby/config.json'), 'utf8'))
      assert.deepEqual(cfg.disabled, { keep: { claude: ['deepseek'] } })
    })
  })

  it('keeps disabled API accounts blocked across family disable, preserves concurrent disables, and reloads disabled state in handoffDecision (ADR-0095 F08-F10)', async () => {
    await withFakeHome(async (h) => {
      await h.write('.claude/settings.json', '{}')
      await h.write(
        '.claude.json',
        JSON.stringify({ oauthAccount: { emailAddress: 'main@example.com' } }),
        0o600,
      )
      await h.write('.claude-relay/settings.json', '{}')
      await h.write('.claude-relay/proxy.env', 'ANTHROPIC_BASE_URL=https://api.example.com\n', 0o600)
      await h.write('.claude-glm/settings.json', '{}')
      await h.write('.claude-glm/proxy.env', 'ANTHROPIC_BASE_URL=https://glm.example.com\n', 0o600)
      await fakeHost(h, 'claude')
      await codexMain(h)
      await fakeHost(h, 'codex')
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({ handoff: { auto: true, sameFamily: true } }),
      )

      // F08: disabling claude family after disabling claude:relay must keep claude:relay blocked while claude:glm stays runnable.
      assert.equal((await sideby(h, ['disable', 'claude:relay', '--json'])).code, 0)
      assert.equal((await sideby(h, ['disable', 'claude', '--json'])).code, 0)
      const rt = await createRuntime({ env: h.env })
      await assert.rejects(
        () => rt.prepareLaunch('claude:relay', ['--version'], 'run'),
        /sideby enable claude:relay/,
      )
      const glmLaunch = await rt.prepareLaunch('claude:glm', ['--version'], 'run')
      assert.equal(glmLaunch.account.ref, 'claude:glm')
      assert.equal((await sideby(h, ['enable', 'claude', '--json'])).code, 0)
      await assert.rejects(
        () => rt.prepareLaunch('claude:relay', ['--version'], 'run'),
        /sideby enable claude:relay/,
      )

      // F09: two parallel runtime updates from the same initial state must both survive.
      await writeFile(
        h.path('.config/sideby/config.json'),
        JSON.stringify({ handoff: { auto: true, sameFamily: true } }),
      )
      const rtA = await createRuntime({ env: h.env })
      const rtB = await createRuntime({ env: h.env })
      await Promise.all([
        rtA.setDisabled(
          (cur) =>
            planDisabledChange({
              current: cur,
              kind: 'family',
              family: 'claude',
              target: 'claude',
              disable: true,
            }).next,
        ),
        rtB.setDisabled(
          (cur) =>
            planDisabledChange({
              current: cur,
              kind: 'family',
              family: 'codex',
              target: 'codex',
              disable: true,
            }).next,
        ),
      ])
      const merged = JSON.parse(await readFile(h.path('.config/sideby/config.json'), 'utf8'))
      assert.deepEqual(merged.disabled?.families?.sort(), ['claude', 'codex'])

      // F10: handoffDecision reloads disabled state written by another process before picking a takeover target.
      await writeFile(
        h.path('.config/sideby/config.json'),
        JSON.stringify({ handoff: { auto: true, sameFamily: true } }),
      )
      const rtChain = await createRuntime({ env: h.env })
      const accounts = await rtChain.accounts()
      const origin = accounts.find((a) => a.ref === 'claude:main')!
      await writeFile(
        h.path('.config/sideby/config.json'),
        JSON.stringify({
          handoff: { auto: true, sameFamily: true },
          disabled: { accounts: { claude: ['glm'] }, families: ['codex'] },
        }),
      )
      const d = await rtChain.handoffDecision(origin, [], { to: 'claude:glm', manual: true })
      assert.equal(d.kind, 'none')
      assert.match(d.reason, /disabled/)

      // WHY: F05 delta undo preserves previously disabled accounts AND concurrent changes; F06 clears explicit disabled.accounts when enabling.
      const beforePauseAll = { accounts: { claude: ['work'] } }
      const pauseAll = planDisabledChange({
        current: beforePauseAll,
        kind: 'family',
        family: 'claude',
        target: 'claude',
        disable: true,
        apiNames: [],
      })
      const undoPatch = buildDisabledUndoPatch('claude', beforePauseAll, pauseAll.next)
      const afterConcurrent = { families: ['claude', 'codex'], accounts: { codex: ['002'] } }
      const restored = applyDisabledUndoPatch(afterConcurrent, undoPatch)
      assert.deepEqual(restored, {
        families: ['codex'],
        accounts: { claude: ['work'], codex: ['002'] },
      })
      assert.equal(isAccountDisabled({ family: 'claude', name: 'work' }, restored), true)
      assert.equal(isAccountDisabled({ family: 'claude', name: 'main' }, restored), false)

      await writeFile(
        h.path('.config/sideby/config.json'),
        JSON.stringify({
          disabled: { families: ['claude'], accounts: { claude: ['main'] } },
        }),
      )
      assert.equal((await sideby(h, ['enable', 'claude:main', '--json'])).code, 0)
      const enabledCfg = JSON.parse(await readFile(h.path('.config/sideby/config.json'), 'utf8')) as {
        disabled?: {
          families?: string[]
          accounts?: Record<string, string[]>
          keep?: Record<string, string[]>
        }
      }
      assert.equal(isAccountDisabled({ family: 'claude', name: 'main' }, enabledCfg.disabled), false)
      assert.deepEqual(enabledCfg.disabled?.families, ['claude'])
      assert.equal(enabledCfg.disabled?.accounts, undefined)
    })
  })

  it('documents --keep for subscription accounts and automatic API retention in disable help', async () => {
    await withFakeHome(async (h) => {
      assert.equal(
        isAccountDisabled({ family: 'claude', name: 'relay', kind: 'api' }, { families: ['claude'] }),
        false,
      )
      assert.equal(
        isAccountDisabled(
          { family: 'claude', name: 'work', kind: 'subscription' },
          { families: ['claude'], keep: { claude: ['work'] } },
        ),
        false,
      )
      const help = await sideby(h, ['disable', '--help'])
      assert.equal(help.code, 0)
      assert.doesNotMatch(help.out, /--keep[^\n]*\bAPI\b/i)
      assert.match(help.out, /--keep[^\n]*subscription/i)
      assert.match(help.out, /API accounts stay/i)

      const entry = CLI_COMMANDS.find((c) => c.id === 'disable')
      assert.ok(entry)
      assert.doesNotMatch(entry.summary.en, /--keep[^\n]*\bAPI\b/i)
      assert.doesNotMatch(entry.summary.zh, /保留\s*API/)
      assert.doesNotMatch(entry.example ?? '', /:api\b/)
    })
  })
})
