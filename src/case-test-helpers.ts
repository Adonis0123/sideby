// WHY: a merged test runs several former tests as cases; prefixing the case name keeps a failure as easy to place as before.
export async function inCase(name: string, run: () => unknown): Promise<void> {
  try {
    await run()
  } catch (e) {
    if (e instanceof Error) e.message = `${name}: ${e.message}`
    throw e
  }
}
