export interface ArgRules {
  valued: readonly string[]
  variadic?: readonly string[]
  optional?: readonly string[]
  drop: readonly string[]
}

export function carryArgs(args: readonly string[], rules: ArgRules): string[] {
  const kept: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '--') break
    if (!a.startsWith('-') || a === '-') continue
    const name = a.includes('=') ? a.slice(0, a.indexOf('=')) : a
    const inline = name !== a
    const drop = rules.drop.includes(name)
    const take: string[] = [a]
    if (!inline) {
      if (rules.valued.includes(name) && i + 1 < args.length) take.push(args[++i]!)
      else if (rules.variadic?.includes(name))
        while (i + 1 < args.length && !args[i + 1]!.startsWith('-')) take.push(args[++i]!)
      else if (rules.optional?.includes(name) && i + 1 < args.length && !args[i + 1]!.startsWith('-'))
        take.push(args[++i]!)
    }
    if (!drop) kept.push(...take)
  }
  return kept
}

export function hasOption(args: readonly string[], names: readonly string[]): boolean {
  for (const a of args) {
    if (a === '--') return false
    const name = a.includes('=') ? a.slice(0, a.indexOf('=')) : a
    if (names.includes(name)) return true
  }
  return false
}

export function optionValue(args: readonly string[], names: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '--') return undefined
    const eq = a.indexOf('=')
    if (eq > 0 && names.includes(a.slice(0, eq))) return a.slice(eq + 1)
    if (names.includes(a)) return args[i + 1]
  }
  return undefined
}

// WHY: without `--` an option that takes several values would swallow the prompt.
export const promptAfterDashes = (prompt: string): string[] => ['--', prompt]
