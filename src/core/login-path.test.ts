// Host PATH for a Panel started outside a terminal: read from the login shell, robust to rc-file noise.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { withFakeHome } from '../../testing/index.ts'
import { loginShellPath } from './login-path.ts'

describe('login shell PATH', () => {
  it('merges the PATH the login shell prints between the markers, ignoring rc noise, also when the shell then hangs', async () => {
    await withFakeHome(async (h) => {
      // A fake shell: rc noise on stdout and stderr, then runs the script with a PATH it extends, then more noise.
      const shell = await h.write(
        'fake-shell',
        `#!/bin/sh
echo "Welcome! PATH=/not/this"
echo "rc warning" >&2
PATH="${h.home}/.local/bin:/opt/fake/bin:$PATH"; export PATH
/bin/sh -c "$2"
echo "bye"
`,
        0o755,
      )
      const r = await loginShellPath({ ...h.env, PATH: '/usr/bin:/bin' }, { shell })
      assert.equal(r.source, 'login-shell')
      assert.equal(r.path, `${h.home}/.local/bin:/opt/fake/bin:/usr/bin:/bin`)
    })
    await withFakeHome(async (h) => {
      const hang = await h.write(
        'hang-shell',
        '#!/bin/sh\nPATH="/opt/x/bin:$PATH"; export PATH\n/bin/sh -c "$2"\nsleep 30\n',
        0o755,
      )
      const r = await loginShellPath({ ...h.env, PATH: '/usr/bin' }, { shell: hang, timeoutMs: 3_000 })
      assert.equal(r.source, 'login-shell')
      assert.equal(r.path, '/opt/x/bin:/usr/bin')
    })
  })
})
