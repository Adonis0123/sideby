import { lstat, mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  type CheckMoment,
  GUARD_CONFIG_VERSION,
  type GuardConfig,
  guardConfigPath,
  readGuardConfig,
  writeFileAtomic,
} from 'network-portal/egress'
import { resolvePaths } from './paths.ts'

export * from 'network-portal/egress'

type Env = Record<string, string | undefined>

export const NETWORK_ENV = {
  url: 'SIDEBY_NETWORK_URL',
  /** ADR-0099: read only by the hook of an older sideby. */
  allow: 'SIDEBY_NETWORK_ALLOW',
  dir: 'SIDEBY_NETWORK_DIR',
} as const

/** ADR-0099: config `network` of an older sideby, read without the schema since `network-hook` must stay a leaf. */
async function oldNetworkSetting(
  configFile: string,
): Promise<{ guard: boolean; allow: string[] } | undefined> {
  let config: unknown
  try {
    config = JSON.parse(await readFile(configFile, 'utf8'))
  } catch {
    return undefined
  }
  const section = config && typeof config === 'object' ? (config as { network?: unknown }).network : undefined
  if (!section || typeof section !== 'object' || Array.isArray(section)) return undefined
  const net = section as { guard?: unknown; allow?: unknown }
  const allow = Array.isArray(net.allow)
    ? [...new Set(net.allow.filter((c): c is string => typeof c === 'string' && /^[A-Z]{2}$/.test(c)))]
    : []
  return { guard: net.guard === true && allow.length > 0, allow }
}

/**
 * ADR-0099: lstat, since a missing file and one that says off read the same. Only ENOENT is missing: any other error
 * (EACCES on the folder) reads as present, so the read that follows reports the file unreadable instead of off.
 */
const present = async (file: string) => {
  try {
    await lstat(file)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== 'ENOENT'
  }
}

export const migratedMarkPath = (env: Env): string =>
  join(resolvePaths(env).stateDir, 'network', 'config-migrated')

/**
 * ADR-0099: once the mark is there nothing is read, so a deleted file means off and the old section never comes back.
 * When the file cannot be written, the setting still counts for this run and the missing mark makes the next one retry.
 */
export async function migrateNetworkConfig(
  configFile: string,
  guardFile: string,
  markFile: string,
): Promise<GuardConfig | undefined> {
  if (await present(markFile)) return undefined
  // ADR-0099: a mark that cannot be written only means the next run looks again.
  const mark = async () => {
    try {
      await mkdir(dirname(markFile), { recursive: true, mode: 0o700 })
      await writeFileAtomic(markFile, `${new Date().toISOString()}\n`, 0o600)
    } catch {}
  }
  if (await present(guardFile)) {
    await mark()
    return undefined
  }
  const old = await oldNetworkSetting(configFile)
  if (!old) return undefined
  const moved: GuardConfig = { state: old.guard ? 'on' : 'off', allow: old.allow, allowIp: [] }
  const body = { version: GUARD_CONFIG_VERSION, guard: old.guard, allow: old.allow }
  try {
    await mkdir(dirname(guardFile), { recursive: true, mode: 0o700 })
    // ADR-0099: another writer (the Panel, another sideby) may have created the file since: theirs stays.
    const wrote = await writeFileAtomic(
      guardFile,
      `${JSON.stringify(body, null, 2)}\n`,
      0o600,
      async () => !(await present(guardFile)),
    )
    await mark()
    return wrote ? moved : undefined
  } catch {
    return moved
  }
}

/**
 * ADR-0099: without `migrate` nothing is written, and a section not moved yet reads as it would be moved, so a preview
 * and `network-hook` see the same settings as a Launch.
 */
export async function readNetworkGuard(env: Env, opts: { migrate?: boolean } = {}): Promise<GuardConfig> {
  const file = guardConfigPath(env)
  const markFile = migratedMarkPath(env)
  const configFile = resolvePaths(env).configFile
  if (opts.migrate) return (await migrateNetworkConfig(configFile, file, markFile)) ?? readGuardConfig(file)
  if ((await present(markFile)) || (await present(file))) return readGuardConfig(file)
  const old = await oldNetworkSetting(configFile)
  return old
    ? { state: old.guard ? 'on' : 'off', allow: old.allow, allowIp: [] }
    : { state: 'off', allow: [], allowIp: [] }
}

export function configProblemMessage(
  g: Extract<GuardConfig, { state: 'newer' | 'unreadable' }>,
  file: string,
  opts: { at: CheckMoment; zh: boolean; ref?: string },
): string {
  const skip = `sideby run ${opts.ref || '<account>'} --ignore-network`
  if (opts.zh) {
    const next = { launch: '再启动', prompt: '重新发送这条消息', tool: '让它继续' }[opts.at]
    const what =
      g.state === 'newer'
        ? `已拦截：网络检查的设置文件 \`${file}\` 是更新的格式（版本 ${g.version}），这个 sideby 读不懂，没法判断网络出口是否允许。升级 sideby（\`sideby update\`）后${next}。`
        : `已拦截：网络检查的设置文件 \`${file}\` 读不了（${g.reason}），没法判断网络出口是否允许。${g.allowIp ? '删掉 allowIp 里不是 IP 的值（`sideby network ip remove <值> --yes`，或 `sideby network ip clear --yes`）' : '修好这个文件或把它移走'}，然后${next}。`
    return opts.at === 'launch' ? `${what}临时跳过：\`${skip}\`。` : what
  }
  const next = { launch: 'start again', prompt: 'send the message again', tool: 'let it continue' }[opts.at]
  const what =
    g.state === 'newer'
      ? `Blocked: Network Guard's settings file \`${file}\` has a newer format (version ${g.version}) than this sideby understands, so it cannot tell whether this network's exit is allowed. Update sideby (\`sideby update\`), then ${next}.`
      : `Blocked: Network Guard's settings file \`${file}\` cannot be read (${g.reason}), so sideby cannot tell whether this network's exit is allowed. ${g.allowIp ? 'Take the values that are not IP addresses out of allowIp (`sideby network ip remove <value> --yes`, or `sideby network ip clear --yes`)' : 'Fix the file or move it away'}, then ${next}.`
  return opts.at === 'launch' ? `${what} To skip once: \`${skip}\`.` : what
}
