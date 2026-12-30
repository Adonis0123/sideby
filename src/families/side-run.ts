import { randomUUID } from 'node:crypto'
import { sep } from 'node:path'

/** ADR-0150: the folder under sideby's state folder a side answer without tools runs in; it is how such a run is recognised. */
export const SIDE_RUN_PARTS = ['sidechat', 'run'] as const
const SIDE_RUN_END = `${sep}${['sideby', ...SIDE_RUN_PARTS].join(sep)}`
// WHY: ADR-0163: a run with tools works in the session's folder, so its session id says what it is. The id carries that
// itself: every sideby process that lists sessions knows it at once, also after the one that answers is gone.
const SIDE_ID = '51dec4a7'

export const sideRunId = (): string => `${SIDE_ID}${randomUUID().slice(SIDE_ID.length)}`

export const isSideRun = (cwd: string | undefined, sessionId = ''): boolean =>
  cwd?.endsWith(SIDE_RUN_END) === true || sessionId.startsWith(`${SIDE_ID}-`)
