// Themes (spec §3.34, ADR-0050): Theme Files are data checked like a Portal Theme, colors pass contrast, and switching
// writes only `panel.colorTheme` and can be undone.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { loadConfig } from './config.ts'
import { resolvePaths } from './paths.ts'
import { checkThemeData, removeThemeFile, saveThemeFile, undoTheme, useTheme } from './themes.ts'

describe('Theme Files', () => {
  it('accepts base, accent and known tokens, ignores unknown keys, and refuses unsafe values', () => {
    const ok = checkThemeData({
      schemaVersion: 1,
      name: 'Mine',
      base: 'leaf',
      accent: '#2F7FBF',
      light: { bg: '#ffffff', glow: '#fff' },
      extra: 1,
    })
    assert.deepEqual(ok.problems, [])
    assert.equal(ok.theme?.accent, '#2f7fbf')
    assert.deepEqual(ok.theme?.light, { bg: '#ffffff' })
    assert.equal(ok.warnings.length, 2)
    const bad = checkThemeData({
      schemaVersion: 2,
      name: '',
      base: 'ocean',
      accent: 'blue',
      dark: { bg: 'red; } body { x' },
    })
    assert.equal(bad.theme, undefined)
    assert.equal(bad.problems.length, 5)
    assert.match(bad.problems.join('\n'), /dark\.bg may hold only/)
  })
})

describe('switching Themes', () => {
  it('writes only panel.colorTheme, undoes only what it wrote, and removing the Theme in use goes back to Teal', async () => {
    await withFakeHome(async (h) => {
      const paths = resolvePaths(h.env)
      await mkdir(paths.configDir, { recursive: true })
      await writeFile(
        paths.configFile,
        JSON.stringify({ panel: { theme: 'dark' }, aliases: { cc: 'claude:main' } }),
      )
      assert.deepEqual(await useTheme(paths, 'codex'), { before: 'default', after: 'codex', changed: true })
      const cfg = await loadConfig(paths.configFile)
      assert.deepEqual(cfg.panel, { theme: 'dark', colorTheme: 'codex' })
      assert.deepEqual(cfg.aliases, { cc: 'claude:main' })
      assert.deepEqual(await undoTheme(paths), { before: 'codex', after: 'default' })
      assert.deepEqual((await loadConfig(paths.configFile)).panel, { theme: 'dark' })
      // Teal picked by name is kept (inside a Portal it wins over the Portal's colors); "default" drops the choice.
      await useTheme(paths, 'teal')
      assert.equal((await loadConfig(paths.configFile)).panel?.colorTheme, 'teal')
      assert.deepEqual(await useTheme(paths, 'default'), { before: 'teal', after: 'default', changed: true })
      assert.deepEqual((await loadConfig(paths.configFile)).panel, { theme: 'dark' })
      assert.deepEqual(await undoTheme(paths), { before: 'default', after: 'teal' })
      await assert.rejects(undoTheme(paths), /nothing to undo/)

      await useTheme(paths, 'codex')
      await useTheme(paths, 'teal')
      // Changed elsewhere since the last switch: undo refuses rather than overwrite it.
      await writeFile(paths.configFile, JSON.stringify({ panel: { colorTheme: 'codex' } }))
      await assert.rejects(undoTheme(paths), /changed since/)

      await saveThemeFile(paths, 'mine', { schemaVersion: 1, name: 'Mine', accent: '#cc3366' })
      await useTheme(paths, 'mine')
      const removed = await removeThemeFile(paths, 'mine')
      assert.equal(removed.wasActive, true)
      assert.equal((await loadConfig(paths.configFile)).panel?.colorTheme, undefined)
      await assert.rejects(useTheme(paths, 'mine'), /no Theme named mine/)
      await assert.rejects(removeThemeFile(paths, 'teal'), /Built-in Themes cannot be removed/)
      for (const id of ['codex', 'default', 'leaf'])
        await assert.rejects(
          saveThemeFile(paths, id, { schemaVersion: 1, name: 'x' }),
          /cannot be a Theme name/,
        )
      assert.match(await readFile(paths.configFile, 'utf8'), /\n$/)
    })
  })
})
