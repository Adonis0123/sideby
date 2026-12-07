import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { panelLoaded, pollUntil } from './chrome.ts'

/** Runs a page expression against a stand-in `document`, as Runtime.evaluate would. */
const evaluateIn = (expression: string, document: unknown) =>
  new Function('document', `return (${expression})`)(document) as unknown

const panel = (lang: string, quota: string) => ({
  documentElement: { lang },
  querySelector: (sel: string) => (sel.includes('claude:work') ? { innerText: quota } : null),
})

describe('README media: waiting on the Panel', () => {
  it('is ready only once the Panel in the asked language shows a quota percentage, and does not throw before a document element exists', () => {
    const between = { documentElement: null, querySelector: () => null }
    assert.equal(evaluateIn(panelLoaded('en-US'), between), false, 'no document element, with a language')
    assert.equal(evaluateIn(panelLoaded(), between), false, 'no document element')
    assert.equal(evaluateIn(panelLoaded('zh-CN'), panel('en', '42%')), false, 'other language')
    assert.equal(evaluateIn(panelLoaded('zh-CN'), panel('zh-CN', '…')), false, 'no percentage yet')
    assert.equal(
      evaluateIn(panelLoaded('zh-CN'), panel('zh-CN', '42%')),
      true,
      'asked language with a percentage',
    )
    assert.equal(evaluateIn(panelLoaded(), panel('en', '7%')), true, 'any language with a percentage')
  })

  it('keeps polling past a check that throws, and gives up after its tries naming the last error', async () => {
    let calls = 0
    const r = await pollUntil(
      async () => {
        calls++
        if (calls < 3) throw new Error('Execution context was destroyed.')
        return true
      },
      { tries: 5, waitMs: 1 },
    )
    assert.deepEqual(r, { ok: true }, 'recovers')
    assert.equal(calls, 3, 'recovers')
    const failed = await pollUntil(
      async () => {
        throw new Error("Cannot read properties of null (reading 'lang')")
      },
      { tries: 3, waitMs: 1 },
    )
    assert.equal(failed.ok, false, 'gives up')
    assert.match(String(failed.ok === false && failed.lastError), /reading 'lang'/, 'gives up')
  })
})
