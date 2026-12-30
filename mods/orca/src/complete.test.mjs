// ADR-0163, spec §3.64: where a `/`, `$` or `@` opens a menu, and what a pick writes (`orca plugin test mods/orca`).
import { assert, test } from 'orca/testing'
import {
  fileWord,
  matchPaths,
  matchSkills,
  rankName,
  tokenAt,
  tokenEnd,
} from '../panel/sidechat/features/complete/match.js'

const at = (text, dollar) => {
  const token = tokenAt(text.replace('|', ''), text.indexOf('|'), dollar)
  return token && `${token.sign} ${token.query} ${token.from}`
}

test('a menu opens at a word that begins with its sign, never inside a path, an address or a shell word', () => {
  for (const [text, found] of [
    ['/|', '/  0'],
    ['/sh|op', '/ sh 0'],
    ['please /sh|', '/ sh 7'],
    ['one\n/|', '/  4'],
    ['/skill:a/b|', '/ skill:a/b 0'],
    ['/评审|', '/ 评审 0'],
    ['/usr/|', null],
    ['see src/ca|', null],
    ['and/or|', null],
    ['/shop |', null],
    ['@|', '@  0'],
    ['read @src/ca|', '@ src/ca 5'],
    ['看看@图标@2x|', '@ 图标@2x 2'],
    ['（@a|', '@ a 1'],
    ['me@example.com|', null],
    ['@"my file.md" |', null],
    ['$re|', null],
    ['(@ca|', '@ ca 1'],
    ['read(@ca|', '@ ca 5'],
    ['see ["@ca|', '@ ca 6'],
    ['"/sh|', '/ sh 1'],
    ['({/sh|', '/ sh 2'],
    ['"john"@ca|', null],
    ['(me@ca|', null],
    ['(/usr/|', null],
    ['f(/sh|', null],
  ])
    assert.equal(at(text), found, text)
  for (const [text, found] of [
    ['$|', '$  0'],
    ['use $re|', '$ re 4'],
    ['$home|', '$ home 0'],
    ['$HOME|', null],
    ['$HOME/x|', null],
    ['$5|', null],
    ['$(pwd|', null],
    ['($re|', '$ re 1'],
    ['"$HOME"|', null],
    ['a$b|', null],
  ])
    assert.equal(at(text, true), found, text)
})

test('a pick takes the place of the whole word and keeps every other one', () => {
  const cut = (text, name) => {
    const caret = text.indexOf('|')
    const whole = text.replace('|', '')
    const { from, query } = tokenAt(whole, caret, true)
    return whole.slice(0, from) + whole.slice(tokenEnd(whole, caret, query, name))
  }
  assert.equal(cut('/sh|', 'shop-cart'), '')
  assert.equal(cut('please /sh| now', 'shop-cart'), 'please now')
  assert.equal(cut('/sh|op-cart the total', 'shop-cart'), 'the total')
  assert.equal(cut('/sh|总价对吗', 'shop-cart'), '总价对吗')
  assert.equal(cut('$sh|ell now', 'shop-cart'), 'now')
  assert.equal(cut('/sh|x, then', 'shop-cart'), ', then')
  assert.equal(cut('please /|fix it', 'shop-cart'), 'please fix it')
  const put = (text, path) => {
    const caret = text.indexOf('|')
    const whole = text.replace('|', '')
    const word = fileWord(whole, tokenAt(whole, caret), caret, path)
    return whole.slice(0, word.from) + word.text + whole.slice(word.to)
  }
  assert.equal(put('@ca| is it right?', 'src/cart.ts'), '@src/cart.ts is it right?')
  assert.equal(put('看看@ca|', 'src/cart.ts'), '看看 @src/cart.ts ')
  assert.equal(put('@my|', 'docs/my file.md'), '@"docs/my file.md" ')
  assert.equal(put('read @ca|rt.ts now', 'src/cart.ts'), 'read @src/cart.ts now')
  assert.equal(put('read @ca|st.ts now', 'src/cart.ts'), 'read @src/cart.ts now')
  assert.equal(put('看看@图|标.png对吗', 'docs/图标.png'), '看看 @docs/图标.png 对吗')
  assert.equal(put('read (@ca|) now', 'src/cart.ts'), 'read (@src/cart.ts ) now')
})

test('the lists are searched by name first, and `$` never by what a skill is about', () => {
  const skills = [
    { name: 'commit', hint: 'The change is ready' },
    { name: 'shop-cart', hint: 'How the cart and its commit work' },
  ]
  const names = (sign, query) => matchSkills(skills, sign, query).map((x) => x.name)
  assert.deepEqual(names('/', ''), ['commit', 'shop-cart'])
  assert.deepEqual(names('/', 'commit'), ['commit', 'shop-cart'])
  assert.deepEqual(names('$', 'commit'), ['commit'])
  assert.deepEqual(
    ['new', 'ne', 'ew', 'nw', 'fresh', 'x'].map((q) => rankName('new', 'A fresh one', q)),
    [0, 1, 2, 3, 4, -1],
  )
  const files = [{ path: 'src/Cart.ts' }, { path: 'docs/cafe\u0301.md' }]
  assert.deepEqual(matchPaths(files, 'cart'), [files[0]])
  assert.deepEqual(matchPaths(files, 'café'), [files[1]])
})
