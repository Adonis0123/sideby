// WHY: ADR-0129: Orca Chat's Markdown grammar as one function for the Orca panel, which can load neither packages nor
// TypeScript: CommonMark, GFM with double-tilde strikethrough, emphasis that works beside Chinese and Japanese text, bare
// addresses that end where such prose goes on, list numbers as they were typed and GitHub callouts.
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { cjkFriendlyExtension } from 'micromark-extension-cjk-friendly'
import { gfmAutolinkLiteral } from 'micromark-extension-gfm-autolink-literal'
import { gfmFootnote } from 'micromark-extension-gfm-footnote'
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough'
import { gfmTable } from 'micromark-extension-gfm-table'
import { gfmTaskListItem } from 'micromark-extension-gfm-task-list-item'
import remend from 'remend'
import { keepTypedListItemNumber } from './orca/chat-list-item-numbers.ts'
import { forEachGitHubCallout } from './orca/github-callouts.ts'
import { remarkAutolinkLiteralProseBoundary } from './orca/remark-autolink-literal-prose-boundary.ts'

const always = [gfmFootnote(), gfmStrikethrough({ singleTilde: false }), gfmTaskListItem()]
const links = gfmAutolinkLiteral()
const tables = gfmTable()
// WHY: for `*` and `_` the extension given last is asked first.
const cjk = cjkFriendlyExtension()

const typed = { read: (item) => item.number, write: (item, number) => (item.number = number) }
const typedNumbers = {
  exit: {
    listItemValue(token) {
      const list = this.stack.at(-2)
      if (list?.type === 'list') keepTypedListItemNumber(list, Number(this.sliceSerialize(token)), typed)
    },
  },
}
const mdastExtensions = [gfmFromMarkdown(), typedNumbers]

function parse(text) {
  // WHY: trying an address at every word is most of the cost, so as in Orca it is tried only where one can be.
  const extensions = [
    ...(/@|https?:|www\./i.test(text) ? [links] : []),
    ...always,
    ...(/[|:]/.test(text) ? [tables] : []),
    cjk,
  ]
  return fromMarkdown(text, { extensions, mdastExtensions })
}
const endAddresses = remarkAutolinkLiteralProseBoundary.call({ parse })

/**
 * WHY: Markdown to an mdast tree, with `number` on list items and `callout` on quotes. Every address stays as written,
 * `javascript:` too, so whoever draws the tree decides what is a link.
 */
export function parseMarkdown(text) {
  const tree = parse(text)
  if (/https?:|www\./i.test(text)) endAddresses(tree, text)
  if (text.includes('[!')) forEachGitHubCallout(tree, (quote, kind) => (quote.callout = kind))
  return tree
}

/** WHY: as Orca Chat does: a mark whose other half is still on its way is closed for now, and a half link is its words. */
export const closeMarks = (text) => remend(text, { linkMode: 'text-only', katex: false, inlineKatex: false })
