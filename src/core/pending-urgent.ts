// Urgent Pending Decisions (spec §3.37 "等你批准", ADR-0125): an open one that waits for the user's own go-ahead on
// something that leaves the computer or cannot be taken back. Decided by these fixed rules, never by a model, so the
// same text always gets the same answer. A leaf module (no imports): `unattended-hook` uses it.

export type UrgentCategory = 'production' | 'payment' | 'deploy' | 'send' | 'merge' | 'delete'
export const URGENT_CATEGORIES: readonly UrgentCategory[] = [
  'production',
  'payment',
  'deploy',
  'send',
  'merge',
  'delete',
]

const CATEGORY: Record<UrgentCategory, RegExp> = {
  production:
    /生产环境|线上环境|正式环境|生产库|线上库|生产数据|发(?:一次)?[^，。？?\n]{0,16}生产|\bproduction\b(?!-)|\bprod\b(?![-_])|\blive (?:database|environment|data)\b/i,
  payment:
    /付费|付款|支付|购买|充值|续费|扣费|订阅|\bpay(?:ment|ing)?\b|\bpurchase\b|\bbuy\b|\bbilling\b|\bcharge\b|\bsubscribe\b/i,
  deploy:
    /部署|上线|发版|发布(?!会)|\bdeploy|\brelease\b|\bpublish|pnpm release|npm version|打 ?tag|\bship (?:it|this)\b/i,
  send: /发给|发送|外发|发消息|发邮件|发飞书|飞书私聊|飞书群|群消息|发卡片|发群|回复给|转发|代发|私聊|群里|告知|通知(?!中心)|\bsend\b|\bemail\b|\bpost (?:it|this|to)\b|\breply to\b/i,
  merge:
    /合入|合进|[再就先]推(?!荐)|合并到|合到|[合进] ?(?:master|main|test)\b|推到|推送|\bpush\b|\bmerge|force-push/i,
  delete:
    /删除|删掉|删了|清空|清理掉|移除|丢弃|\bdelete\b|\bremove\b|\bdrop\b|\btrash\b|\bunpublish\b|\brm -rf?\b/i,
}

const ASKS =
  /拍板|[等待](?:你|您|用户|本人)|待确认|待(?:发|推|部署|合|删)|待\S{0,4}决定|需要?(?:你|用户|本人)|请你|由你|你(?:来)?决定|是否|要不要|可以吗|能不能|能否|确认|批准|同意|授权|待定|待决|再决定|waits? (?:for|on) (?:the user|you|approval)|needs? (?:the user|your)|\bapprov|\bconfirm|\bdecide|\bshould (?:I|we)\b|\bok to\b|[?？]\s*$/i

const DONE =
  /已(?:经)?(?:执行|部署|上线|发版|发布|合入|合并|推送|发送|发出|删除|删掉|完成|处理|付款|购买)|\b(?:already|has been|have been|was) (?:deployed|released|published|merged|pushed|sent|deleted|done|paid)\b/i

const FORBIDDEN =
  /禁止|严禁|不得|不许|不准|(?<!要)不要(?!求)|[不别]\s*(?:push|推送|发布|发版|部署|上线|合入|删除|发送|付款)|\bdo not\b|\bdon't\b|\bnever\b|\bmust not\b|\bwithout (?:push|deploy|send|merg)/i

const TALK =
  /仅讨论|只讨论|仅供参考|仅记录|只记录|随便聊|\bjust (?:a )?(?:thought|note|discussion)\b|\bFYI\b|\bfor discussion\b/i

/**
 * WHY: the text without what is not prose: code blocks and spans, links and paths, whose words ("merge" in a folder name,
 * "drop" in a commit title) say nothing about what the user is asked.
 */
function prose(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, ' ')
    .replace(/(^|[\s(（:：])(?:~|\.{1,2})?\/[^\s)）]+/g, '$1 ')
}

const sentences = (text: string): string[] => text.split(/(?<=[。！!？?；;\n])|(?<=[.!?])\s+(?=[A-Z])/)

// WHY: "已部署 pre，待用户确认是否发飞书" asks about the message, not the deploy: a clause that says an action was done
// or is forbidden is left out, and the rest of its sentence still counts.
const urgentIn = (sentence: string): UrgentCategory | undefined => {
  if (TALK.test(sentence)) return undefined
  const rest = sentence
    .split(/[，,、（）()：:]/)
    .filter((clause) => !DONE.test(clause) && !FORBIDDEN.test(clause))
    .join(' ')
  return URGENT_CATEGORIES.find((c) => CATEGORY[c].test(rest))
}

/**
 * ADR-0125: the category an open Pending Decision waits for the user to allow, or undefined when it is not urgent. A permission
 * request is one by itself; in a question or a deferred note, one sentence must name the action and ask the user (or
 * say it waits for them), and not say it was done already, is forbidden, or is only talk.
 */
export function urgentCategory(d: { kind: string; text: string }): UrgentCategory | undefined {
  const text = prose(d.text)
  if (d.kind === 'permission') return urgentIn(text)
  for (const s of sentences(text)) {
    if (!ASKS.test(s)) continue
    const c = urgentIn(s)
    if (c) return c
  }
  return undefined
}
