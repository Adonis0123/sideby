import assert from 'node:assert/strict'
import { lstat, mkdir, readdir, readFile, readlink, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { type FakeHome, withFakeHome } from '../../testing/index.ts'
import type { Account, ReadContext } from '../types.ts'
import { applyTune, planTuneApply, readTuneSettings, tuneUndoInfo, undoTune } from './tuning-apply.ts'

const MARKER = 'not-a-secret-marker-only-for-this-test'

const acct = (h: FakeHome, name: string): Account => ({
  family: 'claude',
  name,
  ref: `claude:${name}`,
  dir: h.path(name === 'main' ? '.claude' : `.claude-${name}`),
  isMain: name === 'main',
  kind: 'subscription',
})

const ctx = (h: FakeHome): ReadContext => ({
  home: h.home,
  now: new Date(),
  stateDir: h.path('.local/state/sideby'),
  env: h.env,
})

const read = (p: string) => readFile(p, 'utf8')

describe('applying a tuning suggestion', () => {
  it('writes only its key: creates settings.json when there is none, keeps other keys, indentation, newline and mode', async () => {
    await withFakeHome(async (h) => {
      const a = acct(h, 'work')
      await mkdir(a.dir, { recursive: true })
      const plan = await planTuneApply(a, 160_000, [a])
      assert.deepEqual([plan.status, plan.creates, plan.current], ['ready', true, null], 'new file')
      const r = await applyTune(a, 160_000, [a], ctx(h))
      assert.equal(r.ok, true, 'new file')
      assert.deepEqual(
        JSON.parse(await read(join(a.dir, 'settings.json'))),
        { autoCompactWindow: 160_000 },
        'new file',
      )
      assert.equal((await stat(join(a.dir, 'settings.json'))).mode & 0o777, 0o600, 'new file')
      assert.equal((await tuneUndoInfo(a, ctx(h)))?.applied, 160_000, 'new file')
      assert.equal((await undoTune(a, ctx(h))).ok, true, 'new file')
      await assert.rejects(stat(join(a.dir, 'settings.json')))
      assert.equal(await tuneUndoInfo(a, ctx(h)), null, 'new file')
    })
    await withFakeHome(async (h) => {
      const a = acct(h, 'work')
      const text = `{\n    "env": { "SOME_SETTING": "${MARKER}" },\n    "model": "x"\n}\n`
      await h.write('.claude-work/settings.json', text, 0o644)
      const r = await applyTune(a, 120_000, [a], ctx(h))
      assert.equal(r.ok, true, 'existing file')
      const after = await read(join(a.dir, 'settings.json'))
      const expected = { ...JSON.parse(text), autoCompactWindow: 120_000 }
      assert.equal(after, `${JSON.stringify(expected, null, 4)}\n`, 'existing file')
      assert.equal((await stat(join(a.dir, 'settings.json'))).mode & 0o777, 0o644, 'existing file')
      // Nothing of the other keys reaches the plan, the message or the undo record.
      assert.ok(!JSON.stringify(r).includes(MARKER), 'existing file')
      const dir = h.path('.local/state/sideby/tune')
      for (const f of await readdir(dir)) assert.ok(!(await read(join(dir, f))).includes(MARKER))
    })
  })

  it('undo goes back to the value before the first apply, and leaves a setting the user changed since', async () => {
    await withFakeHome(async (h) => {
      const a = acct(h, 'work')
      await h.write('.claude-work/settings.json', '{"autoCompactWindow":200000}\n')
      await applyTune(a, 100_000, [a], ctx(h))
      assert.equal(
        JSON.parse(await read(join(a.dir, 'settings.json'))).autoCompactWindow,
        100_000,
        'one apply',
      )
      assert.equal((await undoTune(a, ctx(h))).ok, true, 'one apply')
      assert.equal(
        JSON.parse(await read(join(a.dir, 'settings.json'))).autoCompactWindow,
        200_000,
        'one apply',
      )

      await applyTune(a, 100_000, [a], ctx(h))
      await writeFile(join(a.dir, 'settings.json'), '{"autoCompactWindow":150000}\n')
      const refused = await undoTune(a, ctx(h))
      assert.equal(refused.ok, false, 'one apply')
      assert.match(refused.message, /changed after/, 'one apply')
      assert.equal(
        JSON.parse(await read(join(a.dir, 'settings.json'))).autoCompactWindow,
        150_000,
        'one apply',
      )
      assert.equal(await tuneUndoInfo(a, ctx(h)), null, 'one apply')
    })
    await withFakeHome(async (h) => {
      const a = acct(h, 'work')
      await h.write('.claude-work/settings.json', '{"autoCompactWindow":200000}\n')
      await applyTune(a, 100_000, [a], ctx(h))
      await applyTune(a, 120_000, [a], ctx(h))
      assert.equal((await undoTune(a, ctx(h))).ok, true, 'two applies')
      assert.equal(
        JSON.parse(await read(join(a.dir, 'settings.json'))).autoCompactWindow,
        200_000,
        'two applies',
      )
      // Over a value the user set in between, the record starts again from that value.
      await applyTune(a, 100_000, [a], ctx(h))
      await writeFile(join(a.dir, 'settings.json'), '{"autoCompactWindow":150000}\n')
      await applyTune(a, 110_000, [a], ctx(h))
      await undoTune(a, ctx(h))
      assert.equal(
        JSON.parse(await read(join(a.dir, 'settings.json'))).autoCompactWindow,
        150_000,
        'two applies',
      )
    })
  })

  it('goes back to the default by removing the key, and says unchanged when there is nothing to do', async () => {
    await withFakeHome(async (h) => {
      const a = acct(h, 'work')
      await h.write('.claude-work/settings.json', '{"theme":"dark","autoCompactWindow":200000}\n')
      const plan = await planTuneApply(a, null, [a])
      assert.deepEqual([plan.status, plan.current, plan.next], ['ready', 200_000, null], 'remove key')
      assert.equal((await applyTune(a, null, [a], ctx(h))).ok, true, 'remove key')
      assert.deepEqual(JSON.parse(await read(join(a.dir, 'settings.json'))), { theme: 'dark' }, 'remove key')
      assert.equal((await tuneUndoInfo(a, ctx(h)))?.applied, null, 'remove key')
      assert.equal((await planTuneApply(a, null, [a])).status, 'unchanged', 'remove key')
      assert.equal((await undoTune(a, ctx(h))).ok, true, 'remove key')
      assert.deepEqual(JSON.parse(await read(join(a.dir, 'settings.json'))), {
        theme: 'dark',
        autoCompactWindow: 200_000,
      })
      // No file at all: nothing to remove.
      const b = acct(h, 'none')
      await mkdir(b.dir, { recursive: true })
      assert.equal((await planTuneApply(b, null, [b])).status, 'unchanged', 'remove key')
    })
    await withFakeHome(async (h) => {
      const a = acct(h, 'work')
      await h.write('.claude-work/settings.json', '{"autoCompactWindow":160000}\n')
      const r = await applyTune(a, 160_000, [a], ctx(h))
      assert.deepEqual([r.ok, r.plan.status], [true, 'unchanged'], 'already set')
    })
  })

  it('writes a linked settings.json at its real file, names every account that shares it, however its path is spelled', async () => {
    await withFakeHome(async (h) => {
      const main = acct(h, 'main')
      const a = acct(h, 'work')
      const b = acct(h, 'extra')
      await h.write('.claude/settings.json', '{"theme":"dark"}\n')
      for (const x of [a, b]) {
        await mkdir(x.dir, { recursive: true })
        await symlink(join(main.dir, 'settings.json'), join(x.dir, 'settings.json'))
      }
      const plan = await planTuneApply(a, 110_000, [main, a, b])
      assert.deepEqual(
        [plan.link, plan.affected],
        [true, ['claude:work', 'claude:main', 'claude:extra']],
        'linked file',
      )
      const r = await applyTune(a, 110_000, [main, a, b], ctx(h))
      assert.equal(r.ok, true, 'linked file')
      assert.deepEqual(JSON.parse(await read(join(main.dir, 'settings.json'))), {
        theme: 'dark',
        autoCompactWindow: 110_000,
      })
      assert.equal((await lstat(join(a.dir, 'settings.json'))).isSymbolicLink(), true, 'linked file')
      assert.equal(
        await readlink(join(a.dir, 'settings.json')),
        join(main.dir, 'settings.json'),
        'linked file',
      )
      assert.equal((await undoTune(a, ctx(h))).ok, true, 'linked file')
      assert.deepEqual(
        JSON.parse(await read(join(main.dir, 'settings.json'))),
        { theme: 'dark' },
        'linked file',
      )
    })
    await withFakeHome(async (h) => {
      const real = h.path('.claude')
      await mkdir(real, { recursive: true })
      await writeFile(join(real, 'settings.json'), '{}\n')
      await symlink(h.home, h.path('via-link'))
      const main: Account = { ...acct(h, 'main'), dir: h.path('via-link', '.claude') }
      const a = acct(h, 'work')
      await mkdir(a.dir, { recursive: true })
      await symlink(join(real, 'settings.json'), join(a.dir, 'settings.json'))
      const plan = await planTuneApply(a, 110_000, [main, a])
      assert.deepEqual(plan.affected, ['claude:work', 'claude:main'], 'other spelling')
      await applyTune(a, 110_000, [main, a], ctx(h))
      assert.equal((await tuneUndoInfo(main, ctx(h)))?.applied, 110_000, 'other spelling')
    })
  })

  it('refuses, writing nothing, a settings.json that is not usable or a value that is not a whole number of tokens in range', async () => {
    await withFakeHome(async (h) => {
      const a = acct(h, 'work')
      for (const bad of ['{ not json', '[1, 2]', `"${MARKER}"`]) {
        await h.write('.claude-work/settings.json', bad)
        const r = await applyTune(a, 100_000, [a], ctx(h))
        assert.equal(r.ok, false, `bad file: ${bad}`)
        assert.equal(r.plan.status, 'blocked')
        assert.ok(!JSON.stringify(r).includes(MARKER), 'bad file')
        assert.equal(await read(join(a.dir, 'settings.json')), bad, 'bad file')
      }
      await symlink(h.path('nowhere.json'), h.path('.claude-work/broken.json'))
      await h.write('.claude-extra/placeholder', '')
      await symlink(h.path('nowhere.json'), h.path('.claude-extra/settings.json'))
      const broken = await planTuneApply(acct(h, 'extra'), 100_000, [])
      assert.equal(broken.status, 'blocked')
    })
    await withFakeHome(async (h) => {
      const a = acct(h, 'work')
      for (const v of [0, -5, 1.5, 9_999, 99_999, 1_000_001, 2_000_001, Number.NaN])
        await assert.rejects(planTuneApply(a, v, [a]), /not a usable size/, String(v))
    })
  })

  it('lists the sizes models save for themselves, reading only those numbers', async () => {
    await withFakeHome(async (h) => {
      const a = acct(h, 'work')
      await h.write(
        '.claude-work/settings.json',
        JSON.stringify({
          modelSettings: {
            'claude-opus-5-5': { autoCompactWindow: 300_000, other: MARKER },
            'claude-haiku-5-5': { autoCompactWindow: 'auto' },
            plain: { other: MARKER },
          },
          env: { SOME_SETTING: MARKER },
        }),
      )
      const plan = await planTuneApply(a, 150_000, [a])
      assert.deepEqual(plan.overrides, [{ model: 'claude-opus-5-5', value: 300_000 }])
      assert.ok(!JSON.stringify(plan).includes(MARKER))
      const settings = await readTuneSettings(a)
      assert.deepEqual(settings, { current: null, overrides: [{ model: 'claude-opus-5-5', value: 300_000 }] })
    })
  })
})
