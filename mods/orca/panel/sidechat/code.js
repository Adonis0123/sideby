const LANGS = {
  bash: 'Shell',
  css: 'CSS',
  diff: 'Diff',
  go: 'Go',
  html: 'HTML',
  java: 'Java',
  javascript: 'JavaScript',
  js: 'JavaScript',
  json: 'JSON',
  jsx: 'JSX',
  markdown: 'Markdown',
  md: 'Markdown',
  mjs: 'JavaScript',
  py: 'Python',
  python: 'Python',
  rb: 'Ruby',
  rs: 'Rust',
  rust: 'Rust',
  sh: 'Shell',
  shell: 'Shell',
  sql: 'SQL',
  swift: 'Swift',
  ts: 'TypeScript',
  tsx: 'TSX',
  typescript: 'TypeScript',
  yaml: 'YAML',
  yml: 'YAML',
  zsh: 'Shell',
}

export function createCode(side) {
  const { mdBlockNode, el, text: t } = side.host
  const { icon } = side.kit
  /** WHY: the code block of the shared Markdown says its buttons in words; Orca Chat shows them as icons. */
  function blockNode(v, b) {
    const whole = { ...b }
    const node = mdBlockNode(whole, [])
    if (b.type !== 'code') return node
    // WHY: what is shown can be some words behind; Copy gives the block as far as the answer has come.
    Object.defineProperty(whole, 'text', {
      get: () =>
        side.answer.blocksOf(v.source, v.growing)[v.blocks.findIndex((x) => x.node === node)]?.text ?? b.text,
    })
    const [name, given] = node.querySelector('.code-bar').children
    name.textContent = LANGS[b.lang?.toLowerCase()] ?? b.lang ?? ''
    // WHY: the button stays the shared one, with what it does when a copy fails; only its word becomes an icon.
    const label = given.textContent
    given.title = label
    given.setAttribute('aria-label', label)
    given.replaceChildren(icon('copy', 14))
    const wrap = el(
      'button',
      {
        class: 'code-copy',
        type: 'button',
        title: t.wrap,
        'aria-label': t.wrap,
        'aria-pressed': 'false',
        onclick: () => wrap.setAttribute('aria-pressed', String(node.classList.toggle('wraps'))),
      },
      icon('wrap', 14),
    )
    given.parentNode.insertBefore(wrap, given)
    return node
  }
  return { blockNode }
}
