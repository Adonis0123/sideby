export function takeFlag(
  args: readonly string[],
  names: readonly string[],
): { value?: string; rest: string[] } {
  const rest: string[] = []
  let value: string | undefined
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '--') {
      rest.push(...args.slice(i))
      break
    }
    const eq = names.find((n) => n.startsWith('--') && a.startsWith(`${n}=`))
    if (eq) {
      value = a.slice(eq.length + 1)
      continue
    }
    if (names.includes(a) && i + 1 < args.length) {
      value = args[++i]
      continue
    }
    rest.push(a)
  }
  return value === undefined ? { rest } : { value, rest }
}

export const MODEL_NAME = /^[A-Za-z0-9._:/[\]-]{1,100}$/
