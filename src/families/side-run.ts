import { sep } from 'node:path'

/** ADR-0150: the folder under sideby's state folder every side answer runs in; it is how such a run is recognised. */
export const SIDE_RUN_PARTS = ['sidechat', 'run'] as const
const SIDE_RUN_END = `${sep}${['sideby', ...SIDE_RUN_PARTS].join(sep)}`

export const isSideRun = (cwd: string | undefined): boolean => cwd?.endsWith(SIDE_RUN_END) === true
