import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { UserError } from '../core/errors.ts'
import { pluginIdProblem, scaffoldPlugin } from './scaffold.ts'

describe('scaffoldPlugin', () => {
  it('refuses an existing directory and bad ids before writing', async () => {
    await withFakeHome(async (h) => {
      const dir = h.path('plugins')
      await scaffoldPlugin({ id: 'my-tool', dir })
      await assert.rejects(scaffoldPlugin({ id: 'my-tool', dir }), (err: unknown) => {
        assert.ok(err instanceof UserError)
        assert.equal(err.code, 'plugin-exists')
        assert.match(err.message, /sideby plugins check my-tool/)
        return true
      })
      for (const id of ['', 'MyTool', '1tool', 'a/b', '../x', 'a'.repeat(33), 'my_tool']) {
        assert.ok(pluginIdProblem(id), id)
        await assert.rejects(scaffoldPlugin({ id, dir }), (err: unknown) => {
          assert.ok(err instanceof UserError)
          assert.equal(err.code, 'plugin-id-invalid')
          return true
        })
      }
      assert.equal(pluginIdProblem('mytool'), null)
    })
  })
})
