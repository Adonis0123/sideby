import assert from 'node:assert/strict'
import { PassThrough, Readable } from 'node:stream'
import { describe, it } from 'node:test'
import {
  isPlainObject,
  prefersChinese,
  readStreamBuffer,
  readStreamText,
  shellQuote,
  singleQuote,
} from './leaf-util.ts'

describe('leaf-util', () => {
  it('covers prefersChinese, isPlainObject, quoting, and bounded/timed stream reading', async () => {
    assert.equal(prefersChinese({ LANG: 'zh_CN.UTF-8' }), true)
    assert.equal(prefersChinese({ LC_ALL: 'en_US.UTF-8', LANG: 'zh_CN.UTF-8' }), false)
    assert.equal(prefersChinese({}), false)

    assert.equal(isPlainObject({}), true)
    assert.equal(isPlainObject(null), false)
    assert.equal(isPlainObject([]), false)
    assert.equal(isPlainObject('x'), false)

    assert.equal(singleQuote("a'b"), `'a'\\''b'`)
    assert.equal(shellQuote('plain-1_2'), 'plain-1_2')
    assert.equal(shellQuote('has space'), `'has space'`)

    assert.equal(await readStreamText(undefined), '')
    assert.equal(await readStreamText('hello', { maxBytes: 3, onOverflow: 'empty' }), '')
    assert.equal(await readStreamText('hello', { maxBytes: 3, onOverflow: 'truncate' }), 'hel')

    const bigEmpty = await readStreamText(Readable.from([Buffer.from('ab'), Buffer.from('cd')]), {
      maxBytes: 3,
      onOverflow: 'empty',
    })
    assert.equal(bigEmpty, '')

    const bigTrunc = await readStreamBuffer(Readable.from([Buffer.from('ab'), Buffer.from('cdef')]), {
      maxBytes: 4,
      onOverflow: 'truncate',
    })
    assert.equal(bigTrunc.toString('utf8'), 'abcd')

    async function* failing() {
      yield Buffer.from('part')
      throw new Error('boom')
    }
    const partial = await readStreamText(failing(), { partialOnError: true })
    assert.equal(partial, 'part')

    const hung = new PassThrough()
    const timed = await readStreamText(hung, { maxBytes: 64, onOverflow: 'empty', timeoutMs: 25 })
    assert.equal(timed, '')
    assert.equal(hung.destroyed, true)
  })
})
