/** WHY: the names Orca Chat gives the languages of a code block (Orca 1.4.323, MIT, code-fence-language-label.ts). */
const LANGS = new Map(
  `
ArkTS: arkts ets
Assembly: asm assembly
Astro: astro
Bash: bash
Batch: bat batch cmd
C: c h
C#: cs csharp
C++: c++ cc cpp cxx hpp
Clojure: clj clojure
CMake: cmake
CoffeeScript: coffee coffeescript
CSS: css
CSV: csv
CUE: cue
Dart: dart
Diff: diff patch
Dockerfile: docker dockerfile
dotenv: dotenv env
Elixir: elixir ex exs
Elm: elm
Emacs Lisp: elisp
Erlang: erl erlang
F#: fs fsharp
Fish: fish
Fortran: fortran
GLSL: glsl
Go: go
GraphQL: gql graphql
Groovy: groovy
Handlebars: handlebars hbs
Haskell: haskell hs
HCL: hcl
HLSL: hlsl
HTML: htm html
HTTP: http
INI: ini
Java: java
JavaScript: cjs javascript js mjs
Jinja: j2 jinja jinja2
JSON: json
JSON5: json5
JSONC: jsonc
JSONL: jsonl
JSX: jsx
Julia: jl julia
Kotlin: kotlin kt kts
LaTeX: latex
Less: less
Lisp: lisp
Lua: lua
Makefile: make makefile
Markdown: markdown md
MATLAB: matlab
MDX: mdx
Mermaid: mermaid
Nginx: nginx
Nim: nim
Nix: nix
Objective-C: objc objective-c
Objective-C++: objective-cpp
OCaml: ml ocaml
Odin: odin
Perl: perl pl
PHP: php
Plain text: plain plaintext text txt
PowerShell: powershell ps ps1 pwsh
Prisma: prisma
Properties: properties
Protobuf: proto protobuf
Pug: pug
Python: py python
R: r
RegExp: regex regexp
Ruby: rb ruby
Rust: rs rust
Sass: sass
Scala: scala
Scheme: scheme
SCSS: scss
Shell: sh shell shellscript zsh
Solidity: sol solidity
SQL: sql
Svelte: svelte
Swift: swift
Terraform: terraform tf
TeX: tex
TOML: toml
TSV: tsv
TSX: tsx
TypeScript: mts ts typescript
Typst: typst
Verilog: verilog
VHDL: vhdl
Vim Script: vim viml
Visual Basic: vb
Vue: vue
WebAssembly: wasm wat
WGSL: wgsl
XML: svg xml
YAML: yaml yml
Zig: zig
`
    .trim()
    .split('\n')
    .flatMap((line) => {
      const [name, words] = line.split(': ')
      return words.split(' ').map((word) => [word, name])
    }),
)

export function createCode(side) {
  const { mdBlockNode, el, text: t } = side.host
  const { icon } = side.kit
  const blockAt = (v, node) =>
    side.answer.blocksOf(v.source, v.growing)[v.blocks.findIndex((x) => x.node === node)]
  /** WHY: the code block of the shared Markdown says its buttons in words; Orca Chat shows them as icons. */
  function blockNode(v, b, full) {
    const whole = { ...b }
    const node = mdBlockNode(whole, [])
    if (b.type !== 'code') return node
    // WHY: what is shown can be some words behind; Copy gives the block as far as the answer has come.
    Object.defineProperty(whole, 'text', { get: full ?? (() => blockAt(v, node)?.text ?? b.text) })
    const [name, given] = node.querySelector('.code-bar').children
    name.textContent = LANGS.get(b.lang?.toLowerCase()) ?? b.lang ?? ''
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
        onclick: () => {
          side.transcript.holdStill()
          const on = node.classList.toggle('wraps')
          wrap.setAttribute('aria-pressed', String(on))
          wrap.title = on ? (t.unwrap ?? t.wrap) : t.wrap
          wrap.setAttribute('aria-label', wrap.title)
        },
      },
      icon('wrap', 14),
    )
    given.parentNode.insertBefore(wrap, given)
    return node
  }
  return { blockNode }
}
