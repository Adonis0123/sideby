// ADR-0174: one choice from a short list in a terminal. Node's own key reader, so that no dependency is needed for it.
import { emitKeypressEvents } from 'node:readline'
import { stripVTControlCharacters } from 'node:util'
import { c } from './format.ts'

export interface PickItem<T> {
  value: T
  text: string
  disabled?: boolean
  notes?: readonly string[]
}

export interface PickIo {
  stdin: NodeJS.ReadStream
  stdout: NodeJS.WriteStream
}

export const canPick = (io: PickIo = process): boolean =>
  Boolean(io.stdin.isTTY && io.stdout.isTTY && typeof io.stdin.setRawMode === 'function')

const wide = (ch: string) =>
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/.test(ch)

/** WHY: a line that wraps would make the redraw go up too few lines. */
export function fitLine(text: string, columns: number): string {
  const plain = stripVTControlCharacters(text)
  let used = 0
  let out = ''
  for (const ch of plain) {
    used += wide(ch) ? 2 : 1
    if (used > columns - 1) return `${out}…`
    out += ch
  }
  return text
}

/** WHY: a note says what a pick risks, so it is never cut short. */
function wrapNote(text: string, columns: number): string[] {
  const lines: string[] = []
  for (const word of text.split(' ')) {
    const last = lines.at(-1)
    if (last !== undefined && last.length + word.length + 1 < columns)
      lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines
}

export function pick<T>(
  title: string,
  items: readonly PickItem<T>[],
  io: PickIo = process,
): Promise<T | undefined> {
  const { stdin, stdout } = io
  const open = items.flatMap((x, i) => (x.disabled ? [] : [i]))
  if (!open.length) return Promise.resolve(undefined)
  let at = open[0]!
  let drawn = 0
  const draw = () => {
    const columns = stdout.columns || 80
    const lines = [
      c.bold(title),
      ...items.map((x, i) =>
        x.disabled ? c.dim(`  ${x.text}`) : i === at ? c.cyan(`❯ ${x.text}`) : `  ${x.text}`,
      ),
      ...(items[at]!.notes ?? []).flatMap((n) => wrapNote(n, columns)).map((n) => c.yellow(n)),
      c.dim('↑↓ choose · Enter confirm · Esc cancel'),
    ].map((l) => fitLine(l, columns))
    stdout.write(`${drawn ? `\x1b[${drawn}A` : ''}${lines.map((l) => `\x1b[2K${l}\n`).join('')}\x1b[J`)
    drawn = lines.length
  }
  return new Promise((resolve) => {
    const wasRaw = stdin.isRaw === true
    const done = (value: T | undefined) => {
      stdin.off('keypress', onKey)
      stdin.setRawMode(wasRaw)
      stdin.pause()
      resolve(value)
    }
    const move = (by: number) => {
      at = open[(open.indexOf(at) + by + open.length) % open.length]!
      draw()
    }
    const onKey = (_s: string | undefined, key: { name?: string; ctrl?: boolean }) => {
      if (key.name === 'up' || key.name === 'k') move(-1)
      else if (key.name === 'down' || key.name === 'j') move(1)
      else if (key.name === 'return' || key.name === 'enter') done(items[at]!.value)
      else if (key.name === 'escape' || key.name === 'q' || (key.ctrl && key.name === 'c')) done(undefined)
    }
    emitKeypressEvents(stdin)
    stdin.setRawMode(true)
    stdin.resume()
    stdin.on('keypress', onKey)
    draw()
  })
}
