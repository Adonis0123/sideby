// Urgent Pending Decisions (ADR-0125): fixed rules, one sentence at a time, in English and Chinese.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { urgentCategory } from './pending-urgent.ts'

describe('urgentCategory', () => {
  it('names the action an open decision asks the user to allow, and nothing else', () => {
    const cases: [string, string, string | undefined][] = [
      ['question', '要不要现在单独发一次 server 生产？', 'production'],
      ['question', 'Should I buy the bigger plan for this team?', 'payment'],
      ['deferred', 'Release v1.2.0 with pnpm release minor — publishing waits for the user.', 'deploy'],
      ['question', '需要你拍板：正文是否可以直接发给 Alex？', 'send'],
      ['deferred', '本地分支没推送，等你回「推」再做', 'merge'],
      ['question', '后台草稿疑似测试稿，需确认是否删除？', 'delete'],
      ['permission', 'Bash: git\n(Push the fix to origin main)', 'merge'],
      ['permission', 'Bash: git', undefined],
      ['question', 'I already pushed the fix. Should I deploy it to production now?', 'production'],
      ['deferred', '分支已部署 pre，待用户确认是否发飞书请 Sam 验收', 'send'],
      ['deferred', '待发：给 Sam 飞书私聊发修复卡片（PR #3 已合入 master）', 'send'],
      ['question', '报告：/tmp/runs/card-merge-01/report.md 已写好，要看吗？', undefined],
      ['question', '要不要按这三个提交来？`🔥 test: drop old checks`', undefined],
      ['question', 'PR #12 已合入 master，要不要我再看一眼日志？', undefined],
      ['question', '要不要我只做本地 commit（不 push）？', undefined],
      ['deferred', 'Deploy the docs site after the review.', undefined],
      ['deferred', '仅讨论：以后要不要每周自动发版？', undefined],
      ['question', 'test 还没部署，页面回验未做。\n要不要先看截图？', undefined],
    ]
    for (const [kind, text, want] of cases) assert.equal(urgentCategory({ kind, text }), want, text)
  })
})
