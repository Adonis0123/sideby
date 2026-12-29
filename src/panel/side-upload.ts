// biome-ignore-all lint/suspicious/noExplicitAny: values of the page, whose types this program does not load
// WHY: ADR-0161: how both panels take a file and hand it to sideby. Copied into each page as it stands, like
// `select-offer.ts`, so it uses only what a browser has and nothing from this module's scope.

type Any = any

/**
 * WHY: big ones are drawn smaller, since a Host does the same and each piece takes a request. Text
 * and pictures that cannot be drawn go as they are; sideby judges them.
 */
export async function sideShrink(file: Any): Promise<{ blob: Any; thumb: string }> {
  const g = globalThis as Any
  // WHY: a file can come without a type; whether it is a picture is seen by drawing it.
  if (/^text\//.test(file.type)) return { blob: file, thumb: '' }
  const pic = await g.createImageBitmap(file).catch(() => null)
  if (!pic) return { blob: file, thumb: '' }
  const draw = (edge: number, type: string, q?: number): Promise<Any> => {
    const k = Math.min(1, edge / Math.max(pic.width, pic.height))
    const c = g.document.createElement('canvas')
    c.width = Math.max(1, Math.round(pic.width * k))
    c.height = Math.max(1, Math.round(pic.height * k))
    const x = c.getContext('2d')
    if (type === 'image/jpeg') {
      x.fillStyle = '#fff'
      x.fillRect(0, 0, c.width, c.height)
    }
    x.drawImage(pic, 0, 0, c.width, c.height)
    return new Promise((done) => c.toBlob(done, type, q))
  }
  try {
    const small = await draw(192, 'image/png')
    const bytes = new Uint8Array(await small.arrayBuffer())
    let raw = ''
    for (const b of bytes) raw += String.fromCharCode(b)
    const thumb = `data:image/png;base64,${g.btoa(raw)}`
    const known = /^image\/(png|jpeg|gif|webp)$/.test(file.type)
    if (known && file.size <= 1_200_000 && Math.max(pic.width, pic.height) <= 2_000)
      return { blob: file, thumb }
    const png = await draw(2_000, 'image/png')
    return {
      blob: png && png.size <= 1_200_000 ? png : ((await draw(2_000, 'image/jpeg', 0.88)) ?? file),
      thumb,
    }
  } finally {
    pic.close?.()
  }
}

/**
 * ADR-0161: sends `blob` in pieces and gives sideby's answer to the last one. `on` hears how much is there, from
 * 0 to 1; `gone` says that the user took the file out, and nothing more is sent then.
 */
export async function sideUpload(
  blob: Any,
  name: string,
  send: (piece: Any) => Promise<Any>,
  on: (part: number) => void,
  gone: () => boolean,
): Promise<Any> {
  // WHY: 48 KiB at most in one piece, and base64 of a number that 3 divides has no padding inside.
  const PIECE = 45_000
  let id: string | undefined
  for (let at = 0; ; at += PIECE) {
    const bytes = new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer())
    let raw = ''
    for (const b of bytes) raw += String.fromCharCode(b)
    const last = at + PIECE >= blob.size
    const drop = async () => {
      if (id) await send({ id, drop: true }).catch(() => {})
      return null
    }
    if (gone()) return drop()
    const got = await send({ ...(id ? { id } : {}), at, name, last, data: (globalThis as Any).btoa(raw) })
    id = got.id
    if (gone()) return drop()
    on(last ? 1 : (at + PIECE) / blob.size)
    if (last) return got.file
  }
}
