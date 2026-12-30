import type { DesktopAppDef } from '../desktop.ts'

export const claudeDesktop: DesktopAppDef = {
  family: 'claude',
  title: 'Claude Desktop',
  bundleId: 'com.anthropic.claudefordesktop',
  bundleNames: ['Claude.app'],
  installUrl: 'https://claude.ai/download',
  openArgs: (app, dir, appData) => [
    '-n',
    '-a',
    app,
    '--env',
    `CLAUDE_CONFIG_DIR=${dir}`,
    '--args',
    `--user-data-dir=${appData}`,
  ],
  clearVars: ['CLAUDE_USER_DATA_DIR'],
  signInInApp: true,
  sharedFiles: [
    {
      path: 'claude_desktop_config.json',
      mainPath: 'Library/Application Support/Claude/claude_desktop_config.json',
      key: 'mcpServers',
    },
  ],
}
