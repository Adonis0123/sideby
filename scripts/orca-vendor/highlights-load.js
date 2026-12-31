// WHY: ADR-0129: the one door to the highlighter, which stays outside the panel's bundle. It stands beside the files it
// reads, so it finds them wherever the script that asks for it was put.
async function wasm() {
  const got = await fetch(new URL('./highlights.wasm', import.meta.url))
  if (!got.ok) throw new Error(String(got.status))
  return WebAssembly.compile(await got.arrayBuffer())
}

export async function load() {
  const [core, light, dark, module] = await Promise.all([
    import('./core.js'),
    import('./themes/light-plus.js'),
    import('./themes/dark-plus.js'),
    wasm(),
  ])
  core.init(module)
  return { core, light: light.default, dark: dark.default }
}
