// ADR-0158: a sign-in that ended is told once, however many processes notice it, and again only after it worked.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { remindLogin } from './login-reminder.ts'

describe('remindLogin', () => {
  it('shows one notification for each time the sign-in ended', async () => {
    await withFakeHome(async (h) => {
      const said: string[] = []
      const start = Date.now()
      const remind = (workedAt: string, env = {}, hours = 0) =>
        remindLogin({
          env,
          stateDir: h.path('state'),
          ref: 'claude:work',
          workedAt,
          now: start + hours * 3_600_000,
          notify: (_, body) => said.push(body) > 0,
        })
      const first = '2026-12-29T01:00:00.000Z'
      await Promise.all([remind(first), remind(first), remind(first)])
      await remind(first)
      assert.equal(said.length, 1)
      assert.match(said[0]!, /sideby login claude:work/)
      await remind('2026-12-30T01:00:00.000Z', { CI: '1' }, 2)
      assert.equal(said.length, 1)
      await remind('2026-12-29T01:00:05.000Z')
      assert.equal(said.length, 1, 'another time for the same ending')
      await remind('2026-12-30T01:00:00.000Z', {}, 2)
      assert.equal(said.length, 2)
      await remind(first, {}, 4)
      assert.equal(said.length, 2, 'a reader with an older time stays quiet')
      const third = { env: {}, stateDir: h.path('state'), ref: 'claude:lab', notify: () => false }
      const now = Date.now()
      assert.equal(await remindLogin({ ...third, now }), false)
      const works = { ...third, notify: () => true }
      assert.equal(await remindLogin({ ...works, now: now + 60_000 }), false, 'not every minute')
      assert.equal(await remindLogin({ ...works, now: now + 3_600_000 }), true)
    })
  })
})
