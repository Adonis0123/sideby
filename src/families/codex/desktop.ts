import type { DesktopAppDef } from '../desktop.ts'

// WHY: the app replaces the path `--user-data-dir` sets, so CODEX_ELECTRON_USER_DATA_PATH has to go along.
export const codexDesktop: DesktopAppDef = {
  family: 'codex',
  title: 'Codex app',
  bundleId: 'com.openai.codex',
  bundleNames: ['ChatGPT.app', 'Codex.app'],
  installUrl: 'https://openai.com/codex/',
  openArgs: (app, dir, appData) => [
    '-n',
    '--env',
    `CODEX_HOME=${dir}`,
    '--env',
    `CODEX_ELECTRON_USER_DATA_PATH=${appData}`,
    app,
    '--args',
    `--user-data-dir=${appData}`,
  ],
  clearVars: ['CODEX_ELECTRON_USER_DATA_PATH'],
  signInInApp: false,
  sharedFiles: [],
}
