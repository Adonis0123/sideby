import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import { checkSchema, sideby } from './cli-test-helpers.ts'

describe('family default launch arguments (ADR-0097)', () => {
  it('applies families.<id>.args before accountArgs and strips bypasses in checked AI Tasks', async () => {
    await withFakeHome(async (h) => {
      await h.write('.gemini/antigravity-cli/settings.json', '{}')
      await h.write('.gemini/antigravity-cli-002/settings.json', '{}')
      await h.write(
        '.config/sideby/config.json',
        JSON.stringify({
          agyMod: false,
          families: { agy: { args: ['--dangerously-skip-permissions', '--model', 'family-default'] } },
          accounts: { 'agy:002': { args: ['--model', 'acct-override'] } },
        }),
      )
      const rt = await createRuntime({ env: h.env })
      const mainLaunch = await rt.prepareLaunch('agy:main', ['--mode', 'plan'], 'run')
      assert.deepEqual(mainLaunch.args, [
        '--dangerously-skip-permissions',
        '--model',
        'family-default',
        '--mode',
        'plan',
      ])

      const subLaunch = await rt.prepareLaunch('agy:002', [], 'run')
      assert.deepEqual(subLaunch.args, [
        '--app_data_dir=antigravity-cli-002',
        '--dangerously-skip-permissions',
        '--model',
        'family-default',
        '--model',
        'acct-override',
      ])

      const aiTaskChecked = await rt.prepareLaunch('agy:main', [], 'run', { aiTask: true })
      assert.ok(!aiTaskChecked.args.includes('--dangerously-skip-permissions'))
      assert.deepEqual(aiTaskChecked.args, ['--model', 'family-default'])
    })
  })

  it('previews, writes, lists and clears via `sideby args` with schema-valid JSON', async () => {
    await withFakeHome(async (h) => {
      await h.write('.gemini/antigravity-cli/settings.json', '{}')

      const preview = await sideby(h, ['args', 'agy', '--json', '--', '--dangerously-skip-permissions'])
      assert.equal(preview.code, 10, `out=${preview.out} err=${preview.err}`)
      const previewJson = checkSchema('args', preview.out)
      assert.equal(previewJson.changed, true)
      assert.equal(previewJson.applied, false)
      assert.deepEqual(previewJson.after, ['--dangerously-skip-permissions'])

      const beforeApply = await sideby(h, ['args', 'agy', '--json'])
      assert.equal(beforeApply.code, 0)
      assert.deepEqual(
        (checkSchema('args', beforeApply.out) as { families: Array<{ args: string[] }> }).families[0]!.args,
        [],
      )

      const apply = await sideby(h, [
        'args',
        'agy',
        '--yes',
        '--json',
        '--',
        '--dangerously-skip-permissions',
      ])
      assert.equal(apply.code, 0)
      const applyJson = checkSchema('args', apply.out)
      assert.equal(applyJson.applied, true)
      assert.deepEqual(applyJson.args, ['--dangerously-skip-permissions'])

      const fam = await sideby(h, ['families', 'agy', '--json'])
      assert.equal(fam.code, 0)
      assert.deepEqual(
        (checkSchema('families', fam.out) as { families: Array<{ defaultArgs: string[] }> }).families[0]!
          .defaultArgs,
        ['--dangerously-skip-permissions'],
      )

      const clearPreview = await sideby(h, ['args', 'agy', '--clear', '--json'])
      assert.equal(clearPreview.code, 10)
      const clearApply = await sideby(h, ['args', 'agy', '--clear', '--yes', '--json'])
      assert.equal(clearApply.code, 0)
      assert.deepEqual(checkSchema('args', clearApply.out).args, [])

      // WHY: flags after `--` pass straight to the Host without altering sideby `--yes`/`--json` before `--` (ADR-0097 F10).
      const afterSep = await sideby(h, [
        'args',
        'agy',
        '--yes',
        '--json',
        '--',
        '--dangerously-skip-permissions',
        '--yes',
        '--json',
      ])
      assert.equal(afterSep.code, 0, afterSep.err)
      assert.deepEqual(checkSchema('args', afterSep.out).args, [
        '--dangerously-skip-permissions',
        '--yes',
        '--json',
      ])

      // WHY: preview command shell-quotes spaces and inline JSON so copy-paste applies identical arguments (ADR-0097 F14).
      const previewQuoted = await sideby(h, [
        'args',
        'agy',
        '--',
        '--add-dir',
        '/demo/My Project',
        '--settings={"a":"b\\\\c"}',
      ])
      assert.equal(previewQuoted.code, 10, previewQuoted.err)
      assert.ok(
        previewQuoted.out.includes(
          `sideby args agy --yes -- --add-dir '/demo/My Project' '--settings={"a":"b\\\\c"}'`,
        ),
        previewQuoted.out,
      )
    })
  })
})
