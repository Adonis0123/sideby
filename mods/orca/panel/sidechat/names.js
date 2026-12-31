/**
 * WHY: a vendor's own name (`sonnet`) or one with its version (`claude-opus-5-6`). Anything else, `o3` and a name
 * someone gave to a model of theirs among them, is known by how it is written.
 */
const VENDORS = /^[a-z]+(-(?=.*\d)[a-z0-9.-]+)?(\[\d+[km]\])?$/

/**
 * WHY: ported from Orca 1.4.323 (`src/shared/agent-session/options/model-catalog/model-id-label.ts`), MIT License,
 * Copyright (c) 2026 Lovecast Inc.; its text is in `../vendor/markdown/LICENSES.txt`.
 *
 * WHY: a model that no list names is called as Orca Chat 1.4.323 calls it, by a rule, so a new one needs no change here:
 * `claude-opus-5-6` is Opus 5.6. Numbers of two digits only are a date (`preview-10-20`) and stay apart. OpenAI's own
 * names keep their dashes (GPT-6.2-Sol), and so do these.
 */
export function modelName(id) {
  if (!VENDORS.test(id)) return id
  const words = id
    .replace(/(^|-)([a-z]+-)((?:[1-9]\d|\d)(?:-(?:[1-9]\d|\d))+)(?=$|[-[])/g, (all, start, name, version) =>
      /^\d\d(?:-\d\d)+$/.test(version) ? all : `${start}${name}${version.replaceAll('-', '.')}`,
    )
    .replace(/\[(\d+[km])\]$/, (_, size) => ` (${size.toUpperCase()} context)`)
    .split('-')
    .filter(Boolean)
    .map((x) => (x.length <= 3 && /^\d/.test(x) ? x.toUpperCase() : x[0].toUpperCase() + x.slice(1)))
  if (words[0] === 'Gpt') return ['GPT', ...words.slice(1)].join('-')
  return words
    .join(' ')
    .replace(/^Claude (?=[a-z])/i, '')
    .replace(/^Deepseek/, 'DeepSeek')
}
