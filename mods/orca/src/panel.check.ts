// ADR-0088: scenarios for `orca plugin check mods/orca` covering empty, populated, and error states.
import { defineCheck } from 'orca/testing'

export default defineCheck({
  empty: {
    requests: {
      'sessions.list': () => ({
        sessions: [],
        workspaceName: 'demo-repo',
        error: null,
        updatedAt: 1_700_000_000_000,
      }),
    },
  },
  populated: {
    requests: {
      'sessions.list': () => ({
        sessions: [
          {
            label: 'agy002 · Fix login · 61230c3d',
            account: 'agy002',
            title: 'Fix login',
            shortId: '61230c3d',
            sessionId: '61230c3d-1111-4111-8111-111111111111',
            reference:
              "agy:002's session 61230c3d (Fix login), working directory /work/demo-repo. Read its record for the context.",
            status: 'busy',
            cwd: '/work/demo-repo',
            startedFrom: 'orca',
            guessed: false,
            isCurrent: true,
            inWorkspace: true,
            accountBadge: 'agy002',
            bindingState: 'bound',
            canTag: true,
            tagKey: '61230c3d-1111-4111-8111-111111111111',
          },
          {
            label: 'claude:work · Release notes · a4b5c6d7',
            account: 'claude:work',
            title: 'Release notes',
            shortId: 'a4b5c6d7',
            sessionId: 'a4b5c6d7-2222-4222-8222-222222222222',
            reference:
              "claude:work's session a4b5c6d7 (Release notes), working directory /work/demo-repo. Read its record for the context.",
            status: 'needs-you',
            cwd: '/work/demo-repo',
            startedFrom: 'orca',
            guessed: false,
            isCurrent: false,
            inWorkspace: true,
          },
          {
            label: 'agy:main · Older thread · 77665544',
            account: 'agy:main',
            title: 'Older thread',
            shortId: '77665544',
            sessionId: 'sleeping:77665544:cdef',
            reference: '',
            status: 'sleeping',
            cwd: '/work/demo-repo',
            startedFrom: 'orca',
            guessed: false,
            isCurrent: false,
            inWorkspace: true,
            accountBadge: 'Pre-existing',
            bindingState: 'pre-existing',
          },
        ],
        workspaceName: 'demo-repo',
        orcaChat: {
          supported: true,
          target: {
            mode: 'pinned',
            value: 'agy:002',
            account: 'agy:002',
            resolvedAccount: 'agy:002',
            resolvedLabel: 'agy002',
          },
          options: [
            { value: 'auto', label: 'Auto (highest quota)' },
            { value: 'agy:main', label: 'agy:main', ref: 'agy:main', quotaSummary: '75% left' },
            { value: 'agy:002', label: 'agy002', ref: 'agy:002', quotaSummary: '95% left' },
          ],
          shimActive: true,
          orcaManagedConflict: false,
          chatAgySignedOut: false,
          agyAccountCount: 2,
        },
        error: null,
        updatedAt: 1_700_000_000_000,
      }),
    },
  },
  error: {
    requests: {
      'sessions.list': () => ({
        sessions: [],
        workspaceName: 'demo-repo',
        error: 'Could not run sideby. Make sure sideby is installed and on PATH, then press Refresh.',
        updatedAt: 1_700_000_000_000,
      }),
    },
  },
})
