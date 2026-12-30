import { readFileSync } from 'node:fs'

export const MARK_SIZES = [64, 128, 256, 1024] as const
export type MarkSize = (typeof MARK_SIZES)[number]

const cache = new Map<MarkSize, Buffer>()

export function markPng(size: MarkSize): Buffer {
  const hit = cache.get(size)
  if (hit) return hit
  const name = `assets/brand/sai-painted-${size}.png`
  for (const rel of ['../../', '../../../']) {
    try {
      const png = readFileSync(new URL(rel + name, import.meta.url))
      cache.set(size, png)
      return png
    } catch {}
  }
  throw new Error(`sideby: ${name} is missing from the package; reinstall sideby`)
}

export const markDataUri = (size: MarkSize): string =>
  `data:image/png;base64,${markPng(size).toString('base64')}`

export const MARK_TILE = '#e5f2fb'

export const MARK_INSET = 3 / 40

export const MARK_IMG = `<img src="${markDataUri(128)}" alt="" width="40" height="40" decoding="async">`

function markSvg(size: MarkSize): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="sideby">` +
    `<image href="${markDataUri(size)}" width="${size}" height="${size}"/></svg>`
  )
}

/** `<basePath>/icon.svg`: the mark on a transparent square, for a Portal's tab or menu (ADR-0006 amendment). */
export const ICON_SVG = markSvg(128)

export const FAVICON_SVG = markSvg(64)

export const MENUBAR_ICON_PNG = markPng(64).toString('base64')
