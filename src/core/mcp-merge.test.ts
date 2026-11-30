import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstat, open, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { createRuntime } from '../runtime.ts'
import { hasCodexSharedKeychainMcpRisk, mergeTomlMcpTable } from './toml-merge.ts'

describe('toml-merge', () => {
  it('merges managed mcp_servers entries, rejects unsafe TOML/auth conflicts, and preserves multiline strings', () => {
    const main = [
      'model = "main-model"',
      '',
      '[mcp_servers.kimi-cu]',
      'command = "/Applications/KimiCU.app/Contents/MacOS/kimi-cu"',
      'args = ["mcp", "-s", "user"]',
      'enabled = true',
      '',
      '[mcp_servers.deepwiki]',
      'url = "https://mcp.deepwiki.com/mcp"',
      'enabled = true',
      '',
      '[compat.claude]',
      'hooks = false',
      'mcps = false',
      '',
      '[compat.cursor]',
      'mcps = false',
      '',
    ].join('\n')

    const acc = [
      '# keep my comment',
      'developer_instructions = """',
      '[mcp_servers.kimi-cu]',
      'command = "fake-inside-string"',
      '"""',
      'model = "sub-model"',
      '',
      '[mcp_servers.kimi-cu]',
      'command = "/Applications/KimiCU.app/Contents/MacOS/kimi-cu"',
      'args = ["mcp"]',
      'startup_timeout_sec = 45',
      'enabled = true',
      '',
      '[mcp_servers.my-extra]',
      'command = "extra-mcp"',
      '',
      '[mcp_servers.deepwiki]',
      'url = "https://mcp.deepwiki.com/mcp"',
      'enabled = false',
      '',
      '[compat.claude]',
      'hooks = false',
      '',
    ].join('\n')

    const res = mergeTomlMcpTable(main, acc, 'mcp_servers', {
      syncFalseFlags: ['compat.claude.mcps', 'compat.cursor.mcps'],
    })
    assert.equal(res.changed, true)
    assert.deepEqual(res.updated.sort(), ['compat.claude.mcps', 'compat.cursor.mcps', 'kimi-cu'])
    assert.deepEqual(res.preserved, ['my-extra'])
    assert.match(res.nextText, /command = "fake-inside-string"/)
    assert.match(res.nextText, /model = "sub-model"/)
    assert.match(res.nextText, /startup_timeout_sec = 45/)
    assert.match(res.nextText, /\[mcp_servers\.deepwiki\][\s\S]*enabled = false/)
    assert.equal(
      mergeTomlMcpTable(main, res.nextText, 'mcp_servers', {
        syncFalseFlags: ['compat.claude.mcps', 'compat.cursor.mcps'],
      }).changed,
      false,
    )

    // Unsafe inline table and dotted keys fail closed without mutating
    const inlineTbl = mergeTomlMcpTable(
      main,
      'mcp_servers = { a = { url = "https://a.example" } }\n',
      'mcp_servers',
    )
    assert.equal(inlineTbl.changed, false)
    assert.ok(inlineTbl.unsafeReason)
    const dotted = mergeTomlMcpTable(main, 'compat.claude.mcps = true\n', 'mcp_servers', {
      syncFalseFlags: ['compat.claude.mcps'],
    })
    assert.equal(dotted.changed, false)
    assert.ok(dotted.unsafeReason)
    const spacedDotted = mergeTomlMcpTable(main, 'mcp_servers . tool . command = "x"\n', 'mcp_servers')
    assert.equal(spacedDotted.changed, false)
    assert.ok(spacedDotted.unsafeReason)
    const quotedDotted = mergeTomlMcpTable(main, '"mcp_servers".tool.command = "x"\n', 'mcp_servers')
    assert.equal(quotedDotted.changed, false)
    assert.ok(quotedDotted.unsafeReason)

    // Endpoint change with existing bearer_token_env_var (even matching) or env_http_headers reports authConflict
    const mainNewUrl =
      '[mcp_servers.svc]\nurl = "https://new.example/mcp"\nbearer_token_env_var = "OLD_TOK"\n'
    const accOldAuth =
      '[mcp_servers.svc]\nurl = "https://old.example/mcp"\nbearer_token_env_var = "OLD_TOK"\n'
    const authRes = mergeTomlMcpTable(mainNewUrl, accOldAuth, 'mcp_servers')
    assert.equal(authRes.changed, false)
    assert.deepEqual(authRes.authConflicts, ['svc'])
    const accEnvHdr =
      '[mcp_servers.svc]\nurl = "https://old.example/mcp"\nenv_http_headers = { Authorization = "TOK" }\n'
    const envHdrRes = mergeTomlMcpTable(
      '[mcp_servers.svc]\nurl = "https://new.example/mcp"\n',
      accEnvHdr,
      'mcp_servers',
    )
    assert.equal(envHdrRes.changed, false)
    assert.deepEqual(envHdrRes.authConflicts, ['svc'])

    // Bidirectional transport switch (stdio <-> HTTP) removes opposite-transport keys
    const toHttp = mergeTomlMcpTable(
      '[mcp_servers.tool]\nurl = "https://tool.example/mcp"\n',
      '[mcp_servers.tool]\ncommand = "npx"\nargs = ["-y", "tool"]\ntype = "stdio"\nstartup_timeout_sec = 30\n',
      'mcp_servers',
    )
    assert.equal(toHttp.changed, true)
    assert.match(toHttp.nextText, /url = "https:\/\/tool\.example\/mcp"/)
    assert.doesNotMatch(toHttp.nextText, /command =/)
    assert.doesNotMatch(toHttp.nextText, /args =/)
    assert.doesNotMatch(toHttp.nextText, /type = "stdio"/)
    assert.match(toHttp.nextText, /startup_timeout_sec = 30/)
    const toStdio = mergeTomlMcpTable(
      '[mcp_servers.tool]\ncommand = "tool-bin"\nargs = ["serve"]\n',
      '[mcp_servers.tool]\nurl = "https://tool.example/mcp"\ntype = "http"\nstartup_timeout_sec = 30\n',
      'mcp_servers',
    )
    assert.equal(toStdio.changed, true)
    assert.match(toStdio.nextText, /command = "tool-bin"/)
    assert.doesNotMatch(toStdio.nextText, /url =/)
    assert.doesNotMatch(toStdio.nextText, /type = "http"/)
    assert.match(toStdio.nextText, /startup_timeout_sec = 30/)

    // Codex Keychain risk check (standard table, inline table, and dotted key)
    const risky = '[mcp_servers.cloud_oauth]\nurl = "https://mcp.example.com/mcp"\n'
    assert.equal(hasCodexSharedKeychainMcpRisk(risky), true)
    assert.equal(hasCodexSharedKeychainMcpRisk(`mcp_oauth_credentials_store = "file"\n${risky}`), false)
    assert.equal(
      hasCodexSharedKeychainMcpRisk('mcp_servers.cloud_oauth.url = "https://mcp.example.com/mcp"\n'),
      true,
    )
    assert.equal(
      hasCodexSharedKeychainMcpRisk(
        'mcp_servers = { cloud_oauth = { url = "https://mcp.example.com/mcp" } }\n',
      ),
      true,
    )
    assert.equal(
      hasCodexSharedKeychainMcpRisk(
        'mcp_servers = { cloud_oauth = { "url" = "https://mcp.example.com/mcp" } }\n',
      ),
      true,
    )
    assert.equal(
      hasCodexSharedKeychainMcpRisk(
        'mcp_servers = { cloud_oauth = { url = "https://mcp.example.com/mcp" }, local = { command = "demo", "enabled" = false } }\n',
      ),
      true,
    )
    assert.equal(
      hasCodexSharedKeychainMcpRisk(
        'mcp_servers = { cloud_oauth = { url = "https://mcp.example.com/mcp", "enabled" = false } }\n',
      ),
      false,
    )
    assert.equal(hasCodexSharedKeychainMcpRisk('[mcp_servers.kimi-cu]\ncommand = "kimi-cu"\n'), false)

    // Round 3 F1..F4: Cookie header conflict, escaped table header, enabled_tools/env_http_headers copy, `#` inside string
    const cookieRes = mergeTomlMcpTable(
      '[mcp_servers.c]\nurl = "https://new.example/mcp"\n',
      '[mcp_servers.c]\nurl = "https://old.example/mcp"\nhttp_headers = { Cookie = "sid=1" }\n',
      'mcp_servers',
    )
    assert.equal(cookieRes.changed, false)
    assert.deepEqual(cookieRes.authConflicts, ['c'])

    const escTbl = mergeTomlMcpTable(
      '[mcp_servers.svc]\nurl = "https://new.example/mcp"\n',
      '[mcp_servers."\\u0073vc"]\nurl = "https://old.example/mcp"\n',
      'mcp_servers',
    )
    assert.equal(escTbl.changed, true)
    assert.equal((escTbl.nextText.match(/\[mcp_servers\./g) ?? []).length, 1)

    const wlRes = mergeTomlMcpTable(
      '[mcp_servers.wl]\nurl = "https://wl.example/mcp"\nenabled_tools = ["search"]\nenv_http_headers = { Authorization = "WL_TOK" }\n',
      'model = "x"\n',
      'mcp_servers',
    )
    assert.equal(wlRes.changed, true)
    assert.match(wlRes.nextText, /enabled_tools = \["search"\]/)
    assert.match(wlRes.nextText, /env_http_headers = \{ Authorization = "WL_TOK" \}/)

    const hashStr = mergeTomlMcpTable(
      '[mcp_servers.h]\ncommand = "bin"\nargs = ["service#new"]\n',
      '[mcp_servers.h]\ncommand = "bin"\nargs = ["service#old"]\n',
      'mcp_servers',
    )
    assert.equal(hashStr.changed, true)
    assert.match(hashStr.nextText, /service#new/)

    // Main-account explicit disable propagates to matching enabled subaccount entry (e.g. retiring native cloud_oauth)
    const disableProp = mergeTomlMcpTable(
      '[mcp_servers.cloud_oauth]\nurl = "https://mcp.example.com/mcp"\nenabled = false\n',
      '[mcp_servers.cloud_oauth]\nurl = "https://mcp.example.com/mcp"\nenabled = true\n',
      'mcp_servers',
    )
    assert.equal(disableProp.changed, true)
    assert.match(disableProp.nextText, /enabled = false/)
    assert.equal(
      mergeTomlMcpTable(
        '[mcp_servers.cloud_oauth]\nurl = "https://mcp.example.com/mcp"\nenabled = false\n',
        disableProp.nextText,
        'mcp_servers',
      ).changed,
      false,
    )
  })
})

describe('family-aware MCP merge in sideby doctor', () => {
  it('Claude preserves own prototype keys, extensions, local disables, and blocks endpoint auth carryover', async () => {
    await withFakeHome(async (h) => {
      await h.mkdir('.claude')
      await h.write(
        '.claude.json',
        JSON.stringify({
          user: 'main',
          mcpServers: {
            deepwiki: { type: 'http', url: 'https://mcp.deepwiki.com/mcp' },
            figma: { type: 'http', url: 'https://mcp.figma.com/mcp' },
          },
        }),
        0o600,
      )
      await h.mkdir('.claude-work')
      await h.write(
        '.claude-work/.claude.json',
        '{"user":"work","mcpServers":{"constructor":{"type":"stdio","command":"ctor-mcp"},"toString":{"type":"stdio","command":"ts-mcp"},"__proto__":{"type":"stdio","command":"proto-mcp"},"figma":{"type":"http","url":"https://mcp.figma.com/mcp","disabled":true,"customTimeout":99}}}\n',
        0o600,
      )
      const rt = await createRuntime({ env: h.env })
      await rt.doctor({ target: 'claude:work', fix: true })
      const raw = await readFile(h.path('.claude-work/.claude.json'), 'utf8')
      const merged = JSON.parse(raw)
      assert.equal(merged.user, 'work')
      assert.equal(merged.mcpServers.deepwiki.url, 'https://mcp.deepwiki.com/mcp')
      assert.equal(merged.mcpServers.figma.disabled, true)
      assert.equal(merged.mcpServers.figma.customTimeout, 99)
      assert.equal(Object.hasOwn(merged.mcpServers, 'constructor'), true)
      assert.equal(Object.hasOwn(merged.mcpServers, 'toString'), true)
      assert.match(raw, /"__proto__":\s*\{/)
      assert.equal((await stat(h.path('.claude-work/.claude.json'))).mode & 0o777, 0o600)

      // Endpoint change with existing Authorization header (even matching main) must fail with auth-conflict
      await h.write(
        '.claude.json',
        JSON.stringify({
          mcpServers: {
            api: { type: 'http', url: 'https://new.example/mcp', headers: { Authorization: 'Bearer fake' } },
          },
        }),
        0o600,
      )
      await h.write(
        '.claude-work/.claude.json',
        JSON.stringify({
          mcpServers: {
            api: { type: 'http', url: 'https://old.example/mcp', headers: { Authorization: 'Bearer fake' } },
          },
        }),
        0o600,
      )
      const conflictRep = await rt.doctor({ target: 'claude:work' })
      const cf = conflictRep.accounts[0]!.findings.find((x) => x.code === 'json-key.auth-conflict')
      assert.ok(cf && !cf.fixable)

      // Endpoint change with Cookie header must also report auth-conflict
      await h.write(
        '.claude.json',
        JSON.stringify({ mcpServers: { api: { type: 'http', url: 'https://new.example/mcp' } } }),
        0o600,
      )
      await h.write(
        '.claude-work/.claude.json',
        JSON.stringify({
          mcpServers: { api: { type: 'http', url: 'https://old.example/mcp', headers: { Cookie: 's=1' } } },
        }),
        0o600,
      )
      const cookieRep = await rt.doctor({ target: 'claude:work' })
      assert.ok(cookieRep.accounts[0]!.findings.find((x) => x.code === 'json-key.auth-conflict'))

      // Bidirectional transport switch removes stale opposite-transport keys
      await h.write(
        '.claude.json',
        JSON.stringify({ mcpServers: { sw: { type: 'http', url: 'https://sw.example/mcp' } } }),
        0o600,
      )
      await h.write(
        '.claude-work/.claude.json',
        JSON.stringify({
          mcpServers: { sw: { type: 'stdio', command: 'sw-bin', args: ['--run'], customKeep: 1 } },
        }),
        0o600,
      )
      await rt.doctor({ target: 'claude:work', fix: true })
      const swHttp = JSON.parse(await readFile(h.path('.claude-work/.claude.json'), 'utf8')).mcpServers.sw
      assert.equal(swHttp.url, 'https://sw.example/mcp')
      assert.equal(swHttp.command, undefined)
      assert.equal(swHttp.args, undefined)
      assert.equal(swHttp.customKeep, 1)

      await h.write(
        '.claude.json',
        JSON.stringify({ mcpServers: { sw: { command: 'sw-bin2', args: ['serve'] } } }),
        0o600,
      )
      await rt.doctor({ target: 'claude:work', fix: true })
      const swStdio = JSON.parse(await readFile(h.path('.claude-work/.claude.json'), 'utf8')).mcpServers.sw
      assert.equal(swStdio.command, 'sw-bin2')
      assert.equal(swStdio.url, undefined)
      assert.equal(swStdio.type, undefined)
      assert.equal(swStdio.customKeep, 1)
    })
  })

  it('Grok merges mcp_servers in real files and aborts fix on concurrent config save', async () => {
    await withFakeHome(async (h) => {
      await h.mkdir('.grok')
      await h.write(
        '.grok/config.toml',
        '[models]\ndefault = "main-grok"\n\n[mcp_servers.deepwiki]\nurl = "https://mcp.deepwiki.com/mcp"\nenabled = true\n\n[compat.claude]\nhooks = false\nmcps = false\n\n[compat.cursor]\nmcps = false\n',
      )
      await h.mkdir('.grok-001')
      const accPath = h.path('.grok-001/config.toml')
      await h.write(
        '.grok-001/config.toml',
        '[models]\ndefault = "sub-grok"\n\n[compat.claude]\nhooks = false\n',
      )

      const rt = await createRuntime({ env: h.env })
      const rep = await rt.doctor({ target: 'grok:001' })
      const finding = rep.accounts[0]!.findings.find((f) => f.item === 'config.toml')!
      assert.ok(finding.fixable && finding.fix)

      // Simulate concurrent save before fix runs -> fix must detect hash mismatch and keep new content
      await writeFile(accPath, '[models]\ndefault = "concurrent-save"\n\n[compat.claude]\nhooks = false\n')
      const res = await finding.fix()
      assert.equal(res.ok, false)
      assert.match(await readFile(accPath, 'utf8'), /concurrent-save/)

      // Re-running doctor --fix succeeds cleanly while keeping concurrent-save model and real file
      await rt.doctor({ target: 'grok:001', fix: true })
      assert.equal((await lstat(accPath)).isSymbolicLink(), false)
      const text = await readFile(accPath, 'utf8')
      assert.match(text, /default = "concurrent-save"/)
      assert.match(text, /\[mcp_servers\.deepwiki\]/)
      assert.match(text, /\[compat\.cursor\][\s\S]*mcps = false/)
    })
  })

  it('Codex preserves subscription symlink, warns on Keychain risk, and never hangs on FIFO config.toml', async () => {
    await withFakeHome(async (h) => {
      await h.mkdir('.codex')
      await h.write(
        '.codex/config.toml',
        'model = "gpt-5.4"\n\n[mcp_servers.cloud_oauth]\nurl = "https://mcp.example.com/mcp"\n',
      )
      await h.mkdir('.codex-002')
      await symlink(h.path('.codex/config.toml'), h.path('.codex-002/config.toml'))

      const rt = await createRuntime({ env: h.env })
      const rep = await rt.doctor({ target: 'codex:002' })
      const acc = rep.accounts.find((a) => a.ref === 'codex:002')!
      assert.equal(
        acc.findings.some((f) => f.item === 'config.toml' && f.level === 'fail'),
        false,
      )
      assert.equal(acc.findings.find((f) => f.code === 'codex.mcp-oauth-keyring-shared')?.level, 'warn')
      assert.equal(acc.findings.find((f) => f.code === 'codex.mcp-oauth-keyring-shared')?.fixable, false)
      assert.equal((await lstat(h.path('.codex-002/config.toml'))).isSymbolicLink(), true)
      await rm(h.path('.codex-002/config.toml'))

      // Physical Codex subaccount gets fixable mcp_oauth_credentials_store = "file" via doctor --fix
      await h.mkdir('.codex-phys')
      await h.write('.codex-phys/proxy.env', 'OPENAI_API_KEY=sk-test\n', 0o600)
      await h.write(
        '.codex-phys/config.toml',
        'model = "gpt-5.4"\n\n[mcp_servers.cloud_oauth]\nurl = "https://mcp.example.com/mcp"\n',
      )
      const physBefore = await rt.doctor({ target: 'codex:phys' })
      const physWarn = physBefore.accounts[0]!.findings.find(
        (f) => f.code === 'codex.mcp-oauth-keyring-shared',
      )
      assert.equal(physWarn?.fixable, true)
      await rt.doctor({ target: 'codex:phys', fix: true })
      const physText = await readFile(h.path('.codex-phys/config.toml'), 'utf8')
      assert.match(physText, /mcp_oauth_credentials_store = "file"/)
      const physAfter = await rt.doctor({ target: 'codex:phys' })
      assert.equal(
        physAfter.accounts[0]!.findings.some((f) => f.code === 'codex.mcp-oauth-keyring-shared'),
        false,
      )

      // FIFO guard: open writer end in non-blocking mode so plain readFile would hang forever
      await h.mkdir('.codex-fifo')
      await h.write('.codex-fifo/proxy.env', 'OPENAI_API_KEY=sk-test\n', 0o600)
      const fifo = h.path('.codex-fifo/config.toml')
      execFileSync('mkfifo', [fifo])
      const rw = await open(fifo, 'r+')
      try {
        const repFifo = await rt.doctor({ target: 'codex:fifo' })
        assert.ok(repFifo.accounts.some((a) => a.ref === 'codex:fifo'))
      } finally {
        await rw.close()
        await rm(fifo, { force: true })
      }
    })
  })
})
