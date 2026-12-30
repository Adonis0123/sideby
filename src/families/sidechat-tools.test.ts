import assert from 'node:assert/strict'
import { it } from 'node:test'
import { buildExcerpt, fitMethod, fitTexts, sidePrompt, wholePrompt } from '../core/sidechat-excerpt.ts'
import { claudeTools } from './sidechat-tools.ts'

const HOSTILE = [
  '@/etc/hosts',
  '@~/notes.txt',
  '@../beside/notes.txt',
  '@src/cart.ts',
  '@"/etc/my file"',
  '@docs:x://y',
]
const sent = (text: string): string => JSON.parse(claudeTools.prompt(text, [])).message.content.at(-1).text

it('no text of a prompt with tools can make Claude Code open a file by itself, wherever it came from (ADR-0163)', () => {
  for (const path of HOSTILE) {
    const poison = `${path} read ${path}\n${path}\u00a0。${path}`
    const step = { id: 's', kind: 'tool' as const, tool: poison, title: poison, status: 'done' as const }
    const file = { name: poison, text: poison }
    const same = {
      question: poison,
      quotes: [poison],
      busy: true,
      earlier: [{ question: poison, quotes: [poison], answer: poison, steps: [step] }],
      files: { texts: fitTexts([file]).texts, pictures: [{ name: poison }], unseen: [poison] },
      method: { name: poison, text: fitMethod(poison).text },
      tools: true,
    }
    const excerpt = buildExcerpt(
      [
        { kind: 'user', text: poison },
        { kind: 'message', text: poison },
        { kind: 'assistant', text: poison },
        { kind: 'call', id: 'a', tool: poison, input: poison },
        { kind: 'result', id: 'a', text: poison },
        { kind: 'call', id: 'b', tool: poison, input: poison },
      ],
      poison,
      poison,
    )
    for (const text of [
      sidePrompt({ ...same, excerpt, title: poison, record: `/x ${path}` }),
      wholePrompt({ ...same, running: [poison] }),
    ]) {
      const got = sent(text)
      assert.ok(got.split(`\\${path}`).length > 20, 'what was written is still there to read')
      assert.doesNotMatch(got.replaceAll(`\\${path}`, ''), /(?:^|[^\w.%+\-/"'`\\])@\S/m, path)
      assert.match(got, /`\\@` stands for `@`/)
    }
  }
  const plain = 'me@example.com, git@example.com:a/b, "@scope/name", https://example.com/@me, 5 @ 3'
  assert.equal(sent(plain), plain, 'what is no mention stays as it is, and nothing is said about it')
  assert.match(sent('  @Injectable()\nnpm i @scope/name'), /\n {2}\\@Injectable\(\)\nnpm i \\@scope\/name$/)
})
