import { findSkills } from '../../../shared.js'

/** WHY: what opens a menu, and where, is what opens one in Orca Chat (Orca 1.4.323), but a path at the start is no `/`. */
const SLASH = /(?:^|\s)["'([{]*\/(skill:\S*|[^\s/]*)$/
const DOLLAR = /(?:^|\s)["'([{]*\$(\S*)$/
const NAME = /^[\p{L}\p{M}\p{N}_:-]*/u
const ASCII_NAME = /^[\w:-]*/
const SHELL = new Set('PATH HOME USER SHELL PWD TMPDIR TEMP TMP LANG TERM XDG_CONFIG_HOME'.split(' '))
/** WHY: Chinese or Japanese is written without spaces, so a word can begin after such a sign too, and end before one. */
const WIDE =
  '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}ー，。！？、：；（）【】《》「」『』“”‘’…—'
/** WHY: one inside a word is an address, also behind a quote that ends a name; no address has a bracket there. */
const AT = new RegExp(`(?<=^|[${WIDE}([{]|(?:^|[${WIDE}([{])["']+)@`, 'u')
const REST = new RegExp(`^[^\\s${WIDE}]*`, 'u')
const CLOSERS = /[)\]}>"'.,:;!?]+$/

function dollarQuery(before) {
  const query = DOLLAR.exec(before)?.[1]
  if (!query) return query
  const name = NAME.exec(query)[0]
  if (!name || name === '_' || /^[-\d]/.test(name)) return undefined
  return SHELL.has(ASCII_NAME.exec(query)[0]) ? undefined : query
}

export function tokenAt(text, caret, dollar = false) {
  const before = text.slice(0, caret)
  const as = (sign, query) => ({ sign, query, from: caret - query.length - 1 })
  const slash = SLASH.exec(before)?.[1]
  if (slash !== undefined) return as('/', slash)
  const skill = dollar ? dollarQuery(before) : undefined
  if (skill !== undefined) return as('$', skill)
  const run = /\S*$/.exec(before)[0]
  const at = run.search(AT)
  return at < 0 ? null : as('@', run.slice(at + 1))
}

const plain = (text) => text.normalize('NFC').toLowerCase()
/** WHY: one space goes along, or two would be left where the word stood. */
const spaceAt = (text, at) => at + (text[at] === ' ' ? 1 : 0)

/**
 * WHY: a pick takes the place of the whole word the caret is in, or its end would stay behind as a word. Chinese prose
 * that follows without a space is no part of it, nor is a bracket that closes; and behind a sign just typed stands a
 * word the user wrote before, unless `name` has it.
 */
export function tokenEnd(text, caret, query, name) {
  const run = /^\S*/.exec(text.slice(caret))[0]
  const has = (n) => plain(name).includes(plain(query + run.slice(0, n)))
  const word = REST.exec(run)[0].replace(CLOSERS, '').length
  let own = query || has(word) ? Math.min(run.length, Math.max(word, name.length)) : 0
  while (own > word && !has(own)) own--
  return spaceAt(text, caret + own)
}

/** ADR-0165: what stands in the question for a file. Orca Chat puts a path with a space or an `@` in quotes too. */
export function fileWord(text, { from, query }, caret, path) {
  const lead = from > 0 && !/[\s([{"'（【《「『“‘]/.test(text[from - 1]) ? ' ' : ''
  const word = /[\s@]|^'/.test(path) ? `@"${path}"` : `@${path}`
  return { from, to: tokenEnd(text, caret, query, path), text: `${lead}${word} ` }
}

/** WHY: `$` looks at names alone, as in Orca Chat, so a word for the shell finds no skill by what it is about. */
export const matchSkills = (skills, sign, query) =>
  sign === '$'
    ? findSkills(
        skills.map((of) => ({ name: of.name, of })),
        query,
      ).map((x) => x.of)
    : findSkills(skills, sign + query)

/** WHY: until sideby has answered for the new letters, what it gave for the ones before is looked through by its own rule. */
export const matchPaths = (files, query) => {
  const words = plain(query).split(/\s+/).filter(Boolean)
  return files.filter((x) => words.every((w) => plain(x.path).includes(w)))
}

/** WHY: 0 is the best and below 0 is no match; as in Orca Chat, letters in their order are enough. */
export function rankName(name, about, query) {
  const [own, word] = [plain(name), plain(query)]
  if (own === word) return 0
  if (own.startsWith(word)) return 1
  if (own.includes(word)) return 2
  let at = 0
  for (const sign of own) if (sign === word[at]) at++
  if (at === word.length) return 3
  return plain(about).includes(word) ? 4 : -1
}
