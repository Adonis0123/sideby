export class UserError extends Error {
  readonly code?: string
  constructor(message: string, opts: { code?: string } = {}) {
    super(message)
    if (opts.code) this.code = opts.code
  }
}
