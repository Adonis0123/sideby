// Login Key readers (ADR-0028), internal: not part of FamilyDef, so plugin authors never see or provide one.
import type { Account } from '../types.ts'
import { codexLoginKey } from './codex/login-key.ts'
import { grokLoginKey } from './grok/login-key.ts'

export const LOGIN_KEY_READERS: ReadonlyMap<string, (account: Account) => Promise<string | undefined>> =
  new Map([
    ['codex', codexLoginKey],
    ['grok', grokLoginKey],
  ])
