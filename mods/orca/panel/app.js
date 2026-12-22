// WHY: ADR-0129 unified Orca HTML panel client. Pure DOM construction (no innerHTML on transcript data),
// memory-only reader LRU cache, zero-redraw background polls, one-click Orca session jumping, and 1/2/3-column responsive workspace.
import {
  BUILTIN_LOGOS,
  categoryOrder,
  dateFormatter,
  foldToolCalls,
  highlightParts,
  historyEmpty,
  historyWhen,
  historyWhenNext,
  mdBlocks,
  mdInline,
} from './shared.js'

const orca = globalThis.orca
const ZH = /^zh\b/i.test(orca?.locale || navigator.language || '')
const PREFS_KEY = 'sideby.orcaPanel.prefs.v2'
const PAGE_SIZE = 40
const READER_CLIP = 3000
const READER_LRU_MAX = 16
const SEARCH_DEBOUNCE_MS = 120
const INDEX_POLL_MS = 2200
const AGE_TICK_MS = 15_000
const MAX_COLLAPSED = 100
const POPOVER_EXIT_MS = 115

const STR = ZH
  ? {
      history: '历史',
      running: '运行中',
      searchPh: '搜索提问、标题、分支、目录…',
      clearSearch: '清空搜索',
      here: '本工作区',
      scopeAll: '全部',
      scopeHere: '当前工作区',
      scopeHereShort: '本工作区',
      scopeAttn: '待处理',
      sinceToday: '今天',
      since7d: '近 7 天',
      since30d: '近 30 天',
      sinceAll: '全部时间',
      grpProject: '按项目',
      grpCategory: '按分类',
      grpDay: '按日期',
      grpFamily: '按 AI',
      grpAccount: '按账号',
      grpNone: '不分组',
      filter: '筛选',
      advFilter: '高级筛选',
      reset: '重置',
      allAi: '全部 AI',
      allAccounts: '全部账号',
      account: '账号',
      toolsOpt: '同时扫描工具输出（异步）',
      scriptsOpt: '包含脚本与 SDK 会话',
      rebuild: '重建索引',
      rebuilding: '已触发重建索引',
      sourcesSum: (a, s) => `已索引 ${a} 个账号，${s.toLocaleString()} 条`,
      allProjects: '全部项目',
      noCategory: '未分类',
      noProject: '未关联目录',
      other: '其他',
      dayToday: '今天',
      dayWeek: '最近 7 天',
      dayMonth: '最近 30 天',
      dayOlder: '更早',
      jump: '跳转 ↗',
      resume: '恢复',
      started: '已启动',
      opening: '打开中…',
      chat: 'Chat',
      copy: '复制',
      copyAi: '复制给 AI',
      copyCmd: '复制命令',
      copyId: '复制 ID',
      copyCode: '复制代码',
      viewConv: '预览记录',
      openChat: '在 Orca Chat 打开',
      openTerm: '在终端恢复',
      openOrcaTab: '跳转标签页 ↗',
      openOrcaWs: '切到工作区 ↗',
      switchedTab: '已切到 Orca 标签页',
      switchedWs: (name) => (name ? `已切到工作区 ${name}` : '已切到 Orca 工作区'),
      outsidePreview: '该会话运行在 Orca 外部，已打开只读预览',
      restart: '重启空闲会话',
      sendMsg: '发送消息…',
      more: '更多操作',
      back: '返回',
      findPh: '在当前对话中高亮关键词…',
      close: '关闭',
      loadEarlier: '加载更早消息',
      firstShown: '已显示最早消息',
      readOnly: '只读预览',
      showAll: '展开全文',
      preambleLabel: '编排指令头',
      preambleShow: '展开',
      preambleHide: '收起',
      you: '你',
      toolsRun: (n, list) => (list ? `调用了 ${n} 次工具：${list}` : `调用了 ${n} 次工具`),
      emptyReaderTitle: '选择任意会话预览对话',
      emptyReaderDesc: '用 ↑ / ↓ 切换，Enter 阅读，双击或 ⌘Enter 直接在 Orca 跳转或恢复',
      sleepingPreviewDesc: '这是一个休眠中的 Orca Chat 标签页，可以直接切到对应工作区唤醒，或复制引用给 AI。',
      liveHits: '运行中命中',
      histHits: '历史会话命中',
      liveAttn: '待处理',
      liveHere: '当前工作区',
      liveOther: '其他运行中工作区',
      liveSleeping: '休眠 Chat',
      needsYou: '待处理',
      working: '运行中',
      idle: '空闲',
      sleeping: '休眠',
      currentTag: '当前',
      outsideOrca: 'Orca 外部',
      dirGone: '目录已删',
      msgs: (n) => `${n} 条`,
      kids: (n) => `+${n} 子会话`,
      loadMore: '加载更多',
      widenAll: '搜全部时间',
      clearFilters: '清除筛选',
      tryTools: '同时扫工具输出',
      browseHistory: '浏览历史会话',
      noLiveTitle: '没有运行中的会话',
      noLiveDesc: '用 sideby run 启动 AI，或在 Orca 中新开 Chat 后会自动显示在这里。',
      noScopeTitle: '当前范围下没有运行中会话',
      noScopeDesc: '切回「全部」查看其他工作区的运行中会话。',
      showAllLive: '查看全部',
      noHistTitle: '没有匹配的历史会话',
      noHistDesc: '在任意 AI 里开始对话，或放宽时间范围与筛选条件即可看到历史会话。',
      noAccountsDesc: '还没有配置账号，请先运行 sideby new 或在 sideby 面板里添加账号。',
      indexingBar: (d, t) => (t ? `正在建立历史索引 ${d} / ${t}…` : '正在建立历史索引…'),
      toolsScanning: (d, t) => (t ? `正在扫描工具输出 ${d} / ${t}…` : '正在启动工具输出扫描…'),
      toolsDone: (n) => `扫描完成，命中 ${n} 条`,
      stop: '停止',
      refreshTip: '刷新会话',
      fullTip: '在 Orca 浏览器打开完整 sideby #sessions',
      fullOpened: '已在 Orca 浏览器打开完整 sideby 面板',
      agyHead: 'Antigravity 路由',
      agyAuto: 'Auto',
      agyAutoSub: (label) => (label ? `最高余量 → ${label}` : '最高余量'),
      agyNext: 'Next',
      agyHint: '原生 + New Chat 遵循默认路由，点右侧 + 仅本次单开',
      agyLaunchAutoTip: '按 Auto 新开空对话',
      agyLaunchOnceTip: (label) => `仅本次用 ${label} 新开对话`,
      agyLaunchedAuto: (label) => `已用 ${label} 新开对话，默认仍为 Auto`,
      agyLaunchedPinned: (label, def) => `已用 ${label} 新开对话，默认仍为 ${def}`,
      agyLaunchedSingle: (label) => `已用 ${label} 新开对话`,
      agySwitchAuto: '切回 Auto',
      agyPinnedLowMsg: (label, pct) =>
        pct !== null ? `当前固定账号 ${label} 余量仅剩 ${pct}%` : `当前固定账号 ${label} 余量告急`,
      agyPinnedLimitedMsg: (label) => `当前固定账号 ${label} 额度已耗尽`,
      agySetup: '需配置',
      agyConflict: '冲突',
      agySignedOut: '已登出',
      agyLimited: '已耗尽',
      agyStateOut: '登出',
      agyStateDis: '已禁用',
      agyStateLim: '受限',
      agyAutoTag: '新标签页标题自动加 [agy00x]',
      agyWarnConflict: 'Orca 原生 Antigravity 账号已开启，请先在 Settings → Accounts 关闭',
      agyWarnShim: '新建 Chat 需先运行 sideby orca setup --yes 并重启 Orca',
      agyWarnOut: '主账号 agy:main 在 Orca 中已登出，请运行 sideby login agy:main',
      agyWarnLimited: '所有 Antigravity 账号额度已耗尽，请等待重置或添加账号',
      agyUpdatedAt: (rel) => `${rel}更新`,
      agyUpdatedJustNow: '刚刚更新',
      agyNoQuota: '暂无配额记录',
      agyRefreshTip: '刷新 Antigravity 配额',
      agySettingsTip: '路由设置',
      agyRefreshed: '配额已更新',
      agyCooledDown: '刚刚已刷新，请稍后再试',
      agyResetsIn: (dur) => `${dur} 后重置`,
      agySwitchedDefault: (label) => `默认已切为 ${label}`,
      copySetup: '复制命令',
      copied: '已复制',
      retry: '重试',
      sendTitle: '发送消息',
      sendPh: '输入要发给该运行中会话的内容（⌘Enter 发送）…',
      sendBtn: '发送',
      sending: '发送中…',
      sendDelivered: '消息已送达目标会话',
      sendPasteCopied: '已复制粘贴行，请切到目标终端粘贴',
      restartConfirm: '确认重启该空闲会话？',
      restartGo: '立即重启',
      tagChat: (b) => `给标签页加上 [${b}]`,
      justNow: '刚刚',
      minAgo: (n) => `${n} 分钟前`,
      hAgo: (n) => `${n} 小时前`,
      dAgo: (n) => `${n} 天前`,
      shownOf: (a, b) => `已显示 ${a} / ${b.toLocaleString()} 条`,
      errLoad: '读取会话失败',
      manualCopy: '未能写入剪贴板，请手动复制',
    }
  : {
      history: 'History',
      running: 'Running',
      searchPh: 'Search prompts, titles, branches…',
      clearSearch: 'Clear search',
      here: 'Here',
      scopeAll: 'All',
      scopeHere: 'Workspace',
      scopeHereShort: 'Here',
      scopeAttn: 'Needs you',
      sinceToday: 'Today',
      since7d: '7 days',
      since30d: '30 days',
      sinceAll: 'All time',
      grpProject: 'By project',
      grpCategory: 'By category',
      grpDay: 'By date',
      grpFamily: 'By AI',
      grpAccount: 'By account',
      grpNone: 'Flat',
      filter: 'Filter',
      advFilter: 'Filters',
      reset: 'Reset',
      allAi: 'All AIs',
      allAccounts: 'All accounts',
      account: 'Account',
      toolsOpt: 'Also search tool output',
      scriptsOpt: 'Include scripts & SDK sessions',
      rebuild: 'Rebuild index',
      rebuilding: 'Rebuilding History Index…',
      sourcesSum: (a, s) => `${a} accounts, ${s.toLocaleString()} sessions`,
      allProjects: 'All projects',
      noCategory: 'Uncategorized',
      noProject: 'No folder',
      other: 'Other',
      dayToday: 'Today',
      dayWeek: 'Last 7 days',
      dayMonth: 'Last 30 days',
      dayOlder: 'Older',
      jump: 'Jump ↗',
      resume: 'Resume',
      started: 'Started',
      opening: 'Opening…',
      chat: 'Chat',
      copy: 'Copy',
      copyAi: 'Copy for AI',
      copyCmd: 'Copy command',
      copyId: 'Copy ID',
      copyCode: 'Copy',
      viewConv: 'Preview',
      openChat: 'Open in Orca Chat',
      openTerm: 'Resume in terminal',
      openOrcaTab: 'Jump to tab ↗',
      openOrcaWs: 'Switch workspace ↗',
      switchedTab: 'Switched to Orca tab',
      switchedWs: (name) => (name ? `Switched to worktree ${name}` : 'Switched to Orca workspace'),
      outsidePreview: 'Running outside Orca — opened read-only preview',
      restart: 'Restart idle session',
      sendMsg: 'Send message…',
      more: 'More actions',
      back: 'Back',
      findPh: 'Find in conversation…',
      close: 'Close',
      loadEarlier: 'Load earlier messages',
      firstShown: 'Start of conversation',
      readOnly: 'Read-only preview',
      showAll: 'Show full message',
      preambleLabel: 'Orchestration preamble',
      preambleShow: 'Show',
      preambleHide: 'Hide',
      you: 'You',
      toolsRun: (n, list) =>
        list ? `Ran ${n} tool${n === 1 ? '' : 's'}: ${list}` : `Ran ${n} tool${n === 1 ? '' : 's'}`,
      emptyReaderTitle: 'Select a session to read',
      emptyReaderDesc: 'Use ↑ / ↓ to move, Enter to read, double-click or ⌘Enter to Jump or Resume in Orca',
      sleepingPreviewDesc:
        'This Orca Chat tab is sleeping. Switch to its workspace to wake it, or copy its reference for another AI.',
      liveHits: 'Running matches',
      histHits: 'Past matches',
      liveAttn: 'Needs you',
      liveHere: 'Current workspace',
      liveOther: 'Other active workspaces',
      liveSleeping: 'Sleeping Chats',
      needsYou: 'Needs you',
      working: 'Working',
      idle: 'Idle',
      sleeping: 'Sleeping',
      currentTag: 'Current',
      outsideOrca: 'Outside Orca',
      dirGone: 'Folder gone',
      msgs: (n) => `${n} msgs`,
      kids: (n) => `+${n} sub`,
      loadMore: 'Load more',
      widenAll: 'Search all time',
      clearFilters: 'Clear filters',
      tryTools: 'Also search tool output',
      browseHistory: 'Browse history',
      noLiveTitle: 'No running sessions',
      noLiveDesc: 'Start an AI with sideby run, or open a Chat in Orca, and it shows up here.',
      noScopeTitle: 'No sessions in this view',
      noScopeDesc: 'Switch back to All to see active sessions across other workspaces.',
      showAllLive: 'Show all',
      noHistTitle: 'No matching past sessions',
      noHistDesc:
        'Start a session in any AI tool, or widen the time range and filters to browse past sessions here.',
      noAccountsDesc: 'No accounts configured yet. Run sideby new or open the sideby panel to add one.',
      indexingBar: (d, t) => (t ? `Building History Index ${d} / ${t}…` : 'Building History Index…'),
      toolsScanning: (d, t) => (t ? `Scanning tool output ${d} / ${t}…` : 'Starting tool output scan…'),
      toolsDone: (n) => `Scan finished, ${n} match${n === 1 ? '' : 'es'}`,
      stop: 'Stop',
      refreshTip: 'Refresh sessions',
      fullTip: 'Open full sideby #sessions in Orca browser',
      fullOpened: 'Opened full sideby #sessions in Orca browser',
      agyHead: 'Antigravity Chat',
      agyAuto: 'Auto',
      agyAutoSub: (label) => (label ? `Highest quota → ${label}` : 'Highest quota'),
      agyNext: 'Next',
      agyHint: 'Native + New Chat follows default; + opens once without changing it',
      agyLaunchAutoTip: 'Open new chat with Auto',
      agyLaunchOnceTip: (label) => `Open new chat with ${label} once`,
      agyLaunchedAuto: (label) => `Opened chat with ${label}, default stays Auto`,
      agyLaunchedPinned: (label, def) => `Opened chat with ${label}, default stays ${def}`,
      agyLaunchedSingle: (label) => `Opened chat with ${label}`,
      agySwitchAuto: 'Switch to Auto',
      agyPinnedLowMsg: (label, pct) =>
        pct !== null ? `Pinned ${label} is low (${pct}% left)` : `Pinned ${label} quota is low`,
      agyPinnedLimitedMsg: (label) => `Pinned ${label} is out of quota`,
      agySetup: 'Setup needed',
      agyConflict: 'Conflict',
      agySignedOut: 'Signed out',
      agyLimited: 'Limited',
      agyStateOut: 'Signed out',
      agyStateDis: 'Disabled',
      agyStateLim: 'Limited',
      agyAutoTag: 'Add [agy00x] to new tab titles',
      agyWarnConflict: 'Orca built-in Antigravity account is active; disable it in Settings → Accounts',
      agyWarnShim: 'Run sideby orca setup --yes and restart Orca to route new Chats',
      agyWarnOut: 'Main agy:main appears signed out in Orca; run sideby login agy:main',
      agyWarnLimited: 'All Antigravity accounts are out of quota; wait for reset or add an account',
      agyUpdatedAt: (rel) => `Updated ${rel}`,
      agyUpdatedJustNow: 'Updated just now',
      agyNoQuota: 'Quota not synced',
      agyRefreshTip: 'Refresh Antigravity quota',
      agySettingsTip: 'Routing settings',
      agyRefreshed: 'Quota updated',
      agyCooledDown: 'Refreshed moments ago',
      agyResetsIn: (dur) => `Resets ${dur}`,
      agySwitchedDefault: (label) => `Default switched to ${label}`,
      copySetup: 'Copy command',
      copied: 'Copied',
      retry: 'Try again',
      sendTitle: 'Send message',
      sendPh: 'Write a message for this running session (⌘Enter to send)…',
      sendBtn: 'Send',
      sending: 'Sending…',
      sendDelivered: 'Message delivered to session',
      sendPasteCopied: 'Copied paste line — paste it in the target terminal',
      restartConfirm: 'Restart this idle session?',
      restartGo: 'Restart now',
      tagChat: (b) => `Add [${b}] to tab title`,
      justNow: 'just now',
      minAgo: (n) => `${n}m ago`,
      hAgo: (n) => `${n}h ago`,
      dAgo: (n) => `${n}d ago`,
      shownOf: (a, b) => `Showing ${a} of ${b.toLocaleString()}`,
      errLoad: 'Could not load sessions',
      manualCopy: 'Clipboard unavailable — copy manually',
    }

const FAMILY_NAMES = {
  claude: 'Claude Code',
  codex: 'Codex',
  grok: 'Grok',
  agy: 'Antigravity',
  pi: 'pi',
}

const fmtDate = dateFormatter()
const SVG_NS = 'http://www.w3.org/2000/svg'

let explicitHostTheme = null

// WHY: Orca injects `--orca-background` into isolated frames and may toggle class/attribute or media query;
// measuring its rendered luminance guarantees dark mode never falls back to a white canvas (ADR-0129).
function detectThemeFromHost() {
  if (explicitHostTheme === 'dark' || explicitHostTheme === 'light') return explicitHostTheme
  const docEl = document.documentElement
  const attrTheme = (docEl.getAttribute('data-theme') || '').toLowerCase()
  if (attrTheme === 'dark' || docEl.classList.contains('dark')) return 'dark'
  if (attrTheme === 'light' || docEl.classList.contains('light')) return 'light'
  const rawBg = getComputedStyle(docEl).getPropertyValue('--orca-background').trim()
  if (rawBg) {
    const probe = document.createElement('span')
    probe.style.cssText = 'position:fixed;width:0;height:0;visibility:hidden;pointer-events:none;'
    probe.style.backgroundColor = rawBg
    document.body.appendChild(probe)
    const computed = getComputedStyle(probe).backgroundColor
    probe.remove()
    const m =
      /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(
        computed,
      )
    if (m && (m[4] === undefined || Number(m[4]) > 0.05)) {
      const lum = 0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])
      return lum < 128 ? 'dark' : 'light'
    }
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function syncTheme() {
  const next = detectThemeFromHost()
  if (document.documentElement.dataset.sbTheme !== next) {
    document.documentElement.dataset.sbTheme = next
  }
}

function normalizeFamily(raw, accountHint = '') {
  const f = String(raw ?? '')
    .trim()
    .toLowerCase()
  if (f === 'agy' || f === 'antigravity' || f.includes('antigravity')) return 'agy'
  if (f === 'claude' || f.includes('claude')) return 'claude'
  if (f === 'codex' || f.includes('codex') || f === 'openai') return 'codex'
  if (f === 'grok' || f.includes('grok')) return 'grok'
  if (f === 'pi' || f.startsWith('pi-')) return 'pi'
  const a = String(accountHint ?? '')
    .trim()
    .toLowerCase()
  if (/^(?:claude:|cc\d)/.test(a)) return 'claude'
  if (/^(?:codex:|codex\d)/.test(a)) return 'codex'
  if (/^(?:agy:|agy\d)/.test(a)) return 'agy'
  if (/^(?:grok:|grok\d)/.test(a)) return 'grok'
  if (/^pi:/.test(a)) return 'pi'
  return ''
}

const BOILERPLATE_HEAD =
  /^(?:please\s+carry\s+out\s+this\s+task\s+from\s+my\s+orca\s+coordinator|you\s+are\s+working\s+inside\s+orca,\s+a\s+multi-agent\s+ide|#\s*never\s+use\s+a\s+local\s+question\s+prompt|your\s+coordinator(?:'s\s+orca\s+session\s+id|\s+receives\s+mail))/i

function cleanSnippet(raw) {
  if (typeof raw !== 'string') return ''
  let s = raw
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, ' ')
    .replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/gi, ' ')
    .replace(/<\/?(?:pasted_content|USER_REQUEST)[^>]*>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!s || /^\/[a-z0-9_-]+$/i.test(s)) return ''
  const taskIdx = s.indexOf('=== TASK ===')
  if (taskIdx >= 0) {
    s = s.slice(taskIdx + '=== TASK ==='.length).trim()
  } else if (BOILERPLATE_HEAD.test(s)) {
    return ''
  }
  return s
}

function formatResetDuration(iso) {
  if (typeof iso !== 'string' || !iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const diff = ms - Date.now()
  if (diff <= 0) return ''
  if (diff < 60_000) return '1m'
  if (diff < 3_600_000) return `${Math.ceil(diff / 60_000)}m`
  if (diff < 86_400_000) return `${Math.max(1, Math.round(diff / 3_600_000))}h`
  return `${Math.max(1, Math.round(diff / 86_400_000))}d`
}

function quotaUpdatedLabel(iso) {
  if (typeof iso !== 'string' || !iso) return STR.agyNoQuota
  const rel = whenLabel(iso)
  if (!rel) return STR.agyNoQuota
  if (rel === STR.justNow) return STR.agyUpdatedJustNow
  return STR.agyUpdatedAt(rel)
}

function analyzeOrcaChat(oc) {
  const opts = Array.isArray(oc?.options) ? oc.options : []
  const autoOpt = opts.find((o) => o && o.value === 'auto') || null
  const accounts = opts.filter((o) => o && o.value !== 'auto')
  const count = Number(oc?.agyAccountCount) || accounts.length
  const single = count === 1
  const mode = !single && oc?.target?.mode === 'pinned' ? 'pinned' : 'auto'
  const isUnusable = (o) => Boolean(o.disabled || o.state === 'disabled' || o.state === 'signed-out')
  const isLimited = (o) => o.state === 'limited' || o.remainingPercent === 0
  const isLow = (o) =>
    o.state === 'low' ||
    isLimited(o) ||
    (typeof o.remainingPercent === 'number' && Number.isFinite(o.remainingPercent) && o.remainingPercent < 20)

  const allSignedOut =
    accounts.length > 0 &&
    accounts.every((o) => o.state === 'signed-out' || o.disabled || o.state === 'disabled') &&
    accounts.some((o) => o.state === 'signed-out')
  const allLimited =
    accounts.length > 0 &&
    accounts.every((o) => isLimited(o) || isUnusable(o)) &&
    accounts.some((o) => isLimited(o))

  const activeOpt = single
    ? accounts[0] || null
    : mode === 'pinned'
      ? accounts.find(
          (o) =>
            o.ref === oc?.target?.account ||
            o.value === oc?.target?.value ||
            o.ref === oc?.target?.resolvedAccount ||
            o.value === oc?.target?.resolvedAccount,
        ) || null
      : accounts.find((o) => o.autoPicked) ||
        accounts.find(
          (o) => o.ref === oc?.target?.resolvedAccount || o.value === oc?.target?.resolvedAccount,
        ) ||
        autoOpt

  const autoTargetOpt =
    accounts.find((o) => o.autoPicked) ||
    accounts.find((o) => o.ref === oc?.target?.resolvedAccount || o.value === oc?.target?.resolvedAccount) ||
    null

  let issue = null
  if (oc?.orcaManagedConflict) {
    issue = { kind: 'conflict', severity: 'warn', badge: STR.agyConflict, msg: STR.agyWarnConflict, cmd: '' }
  } else if (!oc?.shimActive && count > 1) {
    issue = {
      kind: 'shim',
      severity: 'warn',
      badge: STR.agySetup,
      msg: STR.agyWarnShim,
      cmd: 'sideby orca setup --yes',
    }
  } else if (oc?.chatAgySignedOut === true || allSignedOut) {
    issue = {
      kind: 'signed-out',
      severity: 'danger',
      badge: STR.agySignedOut,
      msg: STR.agyWarnOut,
      cmd: 'sideby login agy:main',
    }
  } else if (allLimited) {
    issue = {
      kind: 'limited',
      severity: 'danger',
      badge: STR.agyLimited,
      msg: STR.agyWarnLimited,
      cmd: '',
    }
  }

  const pinnedLow = !issue && mode === 'pinned' && activeOpt && isLow(activeOpt)
  const singleLow = !issue && single && activeOpt && isLow(activeOpt)
  const activeLimited = Boolean(activeOpt && isLimited(activeOpt))
  const sortedAccounts = [...accounts].sort((a, b) => {
    const rank = (o) => {
      if (o.disabled || o.state === 'disabled') return 4
      if (o.state === 'signed-out') return 3
      if (isLimited(o)) return 2
      if (typeof o.remainingPercent === 'number' && Number.isFinite(o.remainingPercent)) return 0
      return 1
    }
    const ra = rank(a)
    const rb = rank(b)
    if (ra !== rb) return ra - rb
    if (ra === 0) {
      const diff = (b.remainingPercent ?? -1) - (a.remainingPercent ?? -1)
      if (diff !== 0) return diff
    }
    return String(a.label || a.value).localeCompare(String(b.label || b.value))
  })

  return {
    autoOpt,
    accounts: sortedAccounts,
    count,
    single,
    mode,
    activeOpt,
    autoTargetOpt,
    issue,
    pinnedLow,
    singleLow,
    activeLimited,
    isLow,
    isLimited,
    isUnusable,
  }
}

function splitOrchestrationPreamble(raw) {
  if (typeof raw !== 'string') return { preamble: '', body: '' }
  const text = raw
    .replace(/\r\n?/g, '\n')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
    .replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/gi, '')
    .replace(/^\s*<USER_REQUEST>\s*/i, '')
    .replace(/\s*<\/USER_REQUEST>\s*$/i, '')
    .trim()
  const taskMarker = /\n?---+\s*\n=== TASK ===\s*\n?|=== TASK ===\s*\n?/
  const m = taskMarker.exec(text)
  if (m && m.index > 80) {
    const pre = text
      .slice(0, m.index)
      .replace(/<\/?pasted_content[^>]*>/gi, '')
      .trim()
    const body = text
      .slice(m.index + m[0].length)
      .replace(/<\/?pasted_content[^>]*>/gi, '')
      .trim()
    if (pre && body) return { preamble: pre, body }
  }
  const stripped = text.replace(/<\/?pasted_content[^>]*>/gi, '').trim()
  if (BOILERPLATE_HEAD.test(stripped) && stripped.length > 260) {
    return { preamble: stripped, body: '' }
  }
  return { preamble: '', body: stripped }
}

function el(tag, attrs, ...kids) {
  const node = document.createElement(tag)
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue
      if (k === 'class') node.className = v
      else if (k === 'text') node.textContent = String(v)
      else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v)
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v)
      else node.setAttribute(k, v === true ? '' : String(v))
    }
  }
  const append = (item) => {
    if (item === null || item === undefined || item === false) return
    if (Array.isArray(item)) {
      for (const sub of item) append(sub)
      return
    }
    node.append(item instanceof Node ? item : document.createTextNode(String(item)))
  }
  for (const kid of kids) append(kid)
  return node
}

function svgIcon(name, size = 13) {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  const paths = {
    search: [
      ['circle', { cx: 11, cy: 11, r: 8 }],
      ['line', { x1: 21, y1: 21, x2: 16.65, y2: 16.65 }],
    ],
    clear: [
      ['line', { x1: 18, y1: 6, x2: 6, y2: 18 }],
      ['line', { x1: 6, y1: 6, x2: 18, y2: 18 }],
    ],
    refresh: [
      ['path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }],
      ['polyline', { points: '21 3 21 9 15 9' }],
    ],
    ext: [
      ['path', { d: 'M15 3h6v6' }],
      ['path', { d: 'M10 14 21 3' }],
      ['path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }],
    ],
    chevDown: [['polyline', { points: '6 9 12 15 18 9' }]],
    filter: [
      ['line', { x1: 4, y1: 6, x2: 20, y2: 6 }],
      ['line', { x1: 7, y1: 12, x2: 17, y2: 12 }],
      ['line', { x1: 10, y1: 18, x2: 14, y2: 18 }],
    ],
    copy: [
      ['rect', { x: 9, y: 9, width: 13, height: 13, rx: 2 }],
      ['path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }],
    ],
    check: [['polyline', { points: '20 6 9 17 4 12' }]],
    more: [
      ['circle', { cx: 12, cy: 12, r: 1 }],
      ['circle', { cx: 19, cy: 12, r: 1 }],
      ['circle', { cx: 5, cy: 12, r: 1 }],
    ],
    back: [['polyline', { points: '15 18 9 12 15 6' }]],
    eye: [
      ['path', { d: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z' }],
      ['circle', { cx: 12, cy: 12, r: 3 }],
    ],
    tag: [
      ['path', { d: 'M12 20h9' }],
      ['path', { d: 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z' }],
    ],
    pin: [
      ['path', { d: 'M12 17v5' }],
      [
        'path',
        {
          d: 'M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z',
        },
      ],
    ],
    plus: [
      ['line', { x1: 12, y1: 5, x2: 12, y2: 19 }],
      ['line', { x1: 5, y1: 12, x2: 19, y2: 12 }],
    ],
    settings: [
      ['circle', { cx: 12, cy: 12, r: 3 }],
      [
        'path',
        {
          d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
        },
      ],
    ],
    loader: [['path', { d: 'M21 12a9 9 0 1 1-6.219-8.56' }]],
  }
  for (const [tag, attrs] of paths[name] || []) {
    const child = document.createElementNS(SVG_NS, tag)
    for (const [k, v] of Object.entries(attrs)) child.setAttribute(k, String(v))
    svg.appendChild(child)
  }
  return svg
}

function familyBadge(family, accountHint = '') {
  const norm = normalizeFamily(family, accountHint)
  const wrap = el('span', { class: 'fam-icon', title: FAMILY_NAMES[norm] || norm || 'AI' })
  const logo = BUILTIN_LOGOS[norm]
  if (logo?.path) {
    const svg = document.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('width', '14')
    svg.setAttribute('height', '14')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('fill', logo.color || 'currentColor')
    if (logo.fillRule) svg.setAttribute('fill-rule', logo.fillRule)
    svg.setAttribute('aria-hidden', 'true')
    const p = document.createElementNS(SVG_NS, 'path')
    p.setAttribute('d', logo.path)
    svg.appendChild(p)
    wrap.appendChild(svg)
  } else {
    wrap.appendChild(el('span', { class: 'fam-fallback', text: (norm || family || 'A').slice(0, 1) }))
  }
  return wrap
}

function highlightNodes(text, words) {
  if (!words.length) return [text]
  return highlightParts(text, words).map((p) => (p.hit ? el('mark', { text: p.text }) : p.text))
}

function compactCount(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return ''
  if (n >= 1000 && root.clientWidth < 380) return `${(n / 1000).toFixed(1)}k`
  return n.toLocaleString()
}

function whenLabel(iso) {
  const w = historyWhen(iso, Date.now())
  if (!w) return ''
  if (w.key === 'time.justNow') return STR.justNow
  if (w.key === 'time.minAgo') return STR.minAgo(w.n)
  if (w.key === 'time.hAgo') return STR.hAgo(w.n)
  if (w.key === 'time.dAgo') return STR.dAgo(w.n)
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return ''
  const opts =
    d.getFullYear() === new Date().getFullYear()
      ? { month: 'short', day: 'numeric' }
      : { dateStyle: 'medium' }
  return fmtDate(d, ZH ? 'zh-CN' : 'en-US', opts)
}

function shortFolder(cwd) {
  if (!cwd) return ''
  const parts = cwd.replace(/\/+$/, '').split('/').filter(Boolean)
  const wt = parts.lastIndexOf('.worktrees')
  if (wt > 0 && parts.length > wt + 1) return `${parts[wt - 1]} / ${parts[parts.length - 1]}`
  return parts[parts.length - 1] ?? cwd
}

function loadPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')
    return {
      mode: raw.mode === 'live' ? 'live' : 'history',
      liveScope: ['all', 'here', 'attn'].includes(raw.liveScope) ? raw.liveScope : 'all',
      since: ['today', '7d', '30d', 'all'].includes(raw.since) ? raw.since : '30d',
      groupBy: ['project', 'category', 'day', 'family', 'account', 'none'].includes(raw.groupBy)
        ? raw.groupBy
        : 'project',
      onlyHere: raw.onlyHere === true,
      scripts: raw.scripts === true,
      collapsed: raw.collapsed && typeof raw.collapsed === 'object' ? raw.collapsed : {},
      catFold: raw.catFold && typeof raw.catFold === 'object' ? raw.catFold : {},
    }
  } catch {
    return {
      mode: 'history',
      liveScope: 'all',
      since: '30d',
      groupBy: 'project',
      onlyHere: false,
      scripts: false,
      collapsed: {},
      catFold: {},
    }
  }
}

const prefs = loadPrefs()
function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {}
}

const state = {
  mode: prefs.mode,
  liveScope: prefs.liveScope,
  query: '',
  since: prefs.since,
  groupBy: prefs.groupBy,
  family: '',
  account: '',
  project: '',
  category: '',
  onlyHere: prefs.onlyHere,
  scripts: prefs.scripts,
  tools: false,

  snapshot: {
    sessions: [],
    workspaceName: null,
    workspacePath: null,
    orcaChat: null,
    error: null,
    updatedAt: null,
  },
  meta: { families: [], accounts: [] },
  liveLoaded: false,
  refreshing: false,

  history: null,
  historyLoading: false,
  historyMore: false,
  historyError: null,
  historySeq: 0,

  projects: null,
  projectCategories: null,
  projectsSeq: 0,

  toolScan: null,

  selectedKey: null,
  readerTarget: null,
  readerOpen: false,
  readerLoading: false,
  readerData: null,
  readerError: null,
  readerSeq: 0,
  readerOpenMsgs: {},
  readerOpenPreambles: {},
  readerExpandedTools: {},
  readerFindOpen: false,
  readerFindText: '',
  listScrollTop: 0,

  openPopover: null,
  popoverAnchor: null,
  menuFocusIdx: -1,
  filterAcctOpen: false,
  agySettingsOpen: false,
  agyLaunchingKey: null,
  agyLaunchError: '',
  agyQuotaRefreshing: false,
  agyCmdCopied: false,
  pendingOpenAgyPicker: false,
  menuRow: null,
  sendTarget: null,
  restartTarget: null,
  manualCopy: null,

  copiedKey: null,
  busyKey: null,
  jumpingKey: null,
  pendingRedraw: false,
  lastDrawnListSig: '',
  lastDrawnHeadSig: '',
  lastDrawnProjSig: '',
}

// WHY: memory-only LRU cache makes switching between recently viewed sessions instant without persisting transcripts (ADR-0129).
const readerCache = new Map()
function putReaderCache(key, data) {
  readerCache.delete(key)
  readerCache.set(key, data)
  while (readerCache.size > READER_LRU_MAX) {
    readerCache.delete(readerCache.keys().next().value)
  }
}

const root = document.getElementById('app')
let els = null
let searchTimer = null
let indexPollTimer = null
let toastTimer = null
let popoverHideTimer = null
let agyTargetSeq = 0
const liveBySessionId = new Map()

function rebuildLiveIndex(sessions) {
  liveBySessionId.clear()
  for (const s of sessions || []) {
    if (!s?.sessionId) continue
    let list = liveBySessionId.get(s.sessionId)
    if (!list) {
      list = []
      liveBySessionId.set(s.sessionId, list)
    }
    list.push(s)
  }
}

// WHY: overlay live snapshot status and Orca jump targets onto History rows so `history.list` racing ahead of
// `bootstrap` never leaves running Orca sessions stuck as Resume (ADR-0129).
function matchLiveSession(row) {
  if (!row?.sessionId) return null
  const list = liveBySessionId.get(row.sessionId)
  if (!list?.length) return null
  const acct = row.account || ''
  const label = row.accountLabel || ''
  const exact = list.find(
    (s) =>
      (label && (s.account === label || s.accountBadge === label)) ||
      (acct && (s.account === acct || s.accountBadge === acct)),
  )
  if (exact) return exact
  if (list.length === 1 && !list[0].account) return list[0]
  return null
}

function canJumpTo(row) {
  return row.action === 'open' || (row.action === 'started' && Boolean(row.hasTab))
}

function resolveHistoryRow(row) {
  if (!row) return row
  const liveMatch = matchLiveSession(row)
  if (!liveMatch) return row
  // WHY: once a started session has been seen running, its row must offer Resume again after it ends.
  if (row.action === 'started') row.action = 'resume'
  const openKind = liveMatch.openKind || row.openKind || ''
  return {
    ...row,
    live: true,
    liveStatus: liveMatch.status || row.liveStatus || 'busy',
    ...(openKind ? { openKind } : {}),
    action: openKind ? 'open' : 'elsewhere',
  }
}

function isWide() {
  return root.clientWidth >= 560
}

function isLiveViewOnly() {
  return state.mode === 'live' && !state.query.trim()
}

function queryWords() {
  return state.query.trim().split(/\s+/).filter(Boolean)
}

function toast(msg) {
  if (!els?.toast) return
  els.toast.textContent = msg
  els.toast.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2200)
}

function activeCollapsedMap() {
  const by = effectiveGroupBy()
  if (!prefs.collapsed[by]) prefs.collapsed[by] = {}
  return prefs.collapsed[by]
}

function effectiveGroupBy() {
  if (state.project || state.onlyHere) return 'none'
  if (state.groupBy === 'category' && !state.projectCategories) return 'project'
  return state.groupBy
}

function collapsedKeysList() {
  const by = effectiveGroupBy()
  if (by === 'none') return []
  return Object.keys(prefs.collapsed[by] || {})
}

function effectiveProjectFilter() {
  if (state.onlyHere && state.snapshot.workspacePath) return state.snapshot.workspacePath
  return state.project
}

function matchesLive(s, words) {
  const liveOnly = isLiveViewOnly()
  if (liveOnly) {
    if (state.liveScope === 'here' && !s.inWorkspace) return false
    if (state.liveScope === 'attn' && s.status !== 'needs-you') return false
  } else {
    if (state.onlyHere && !s.inWorkspace) return false
    if (state.family && normalizeFamily(s.family, s.account) !== state.family) return false
    if (state.account && s.account && s.account !== state.account) return false
  }
  if (!words.length) return true
  const hay = [s.title, s.account, s.accountBadge, s.label, s.shortId, s.sessionId, s.cwd]
    .filter(Boolean)
    .join('\n')
    .toLowerCase()
  return words.every((w) => hay.includes(w.toLowerCase()))
}

function groupLabel(by, g) {
  if (by === 'day') {
    if (g.key === 'today') return STR.dayToday
    if (g.key === 'week') return STR.dayWeek
    if (g.key === 'month') return STR.dayMonth
    return STR.dayOlder
  }
  if (!g.key) return by === 'project' ? STR.noProject : by === 'category' ? STR.noCategory : STR.other
  return g.label || g.key
}

function updateSegThumb(instant = false) {
  if (!els?.seg || !els?.segThumb) return
  const active = state.mode === 'live' ? els.tabLive : els.tabHist
  if (!active) return
  if (instant) els.seg.classList.add('no-anim')
  const left = active.offsetLeft
  const width = active.offsetWidth
  if (width > 0) {
    els.segThumb.style.width = `${width}px`
    els.segThumb.style.transform = `translateX(${left}px)`
  }
  if (instant) {
    requestAnimationFrame(() => els?.seg?.classList.remove('no-anim'))
  }
}

function sinceOptions() {
  return [
    { value: 'today', label: STR.sinceToday },
    { value: '7d', label: STR.since7d },
    { value: '30d', label: STR.since30d },
    { value: 'all', label: STR.sinceAll },
  ]
}

function groupOptions() {
  const opts = [{ value: 'project', label: STR.grpProject }]
  if (state.projectCategories) {
    opts.push({ value: 'category', label: state.projectCategories.label || STR.grpCategory })
  }
  opts.push(
    { value: 'day', label: STR.grpDay },
    { value: 'family', label: STR.grpFamily },
    { value: 'account', label: STR.grpAccount },
    { value: 'none', label: STR.grpNone },
  )
  return opts
}

function selectSinceValue(val) {
  if (state.since === val) return
  state.since = val
  prefs.since = val
  savePrefs()
  renderFilters()
  void loadHistory(false)
  void loadProjects()
}

function selectGroupValue(val) {
  if (state.groupBy === val) return
  state.groupBy = val
  prefs.groupBy = val
  savePrefs()
  renderFilters()
  void loadHistory(false)
}

function buildShell() {
  const segThumb = el('span', { class: 'sb-seg-thumb', 'aria-hidden': 'true' })
  const tabHistCount = el('span', { class: 'sb-count' })
  const tabHist = el(
    'button',
    {
      class: 'sb-seg-btn',
      type: 'button',
      role: 'tab',
      onclick: () => setMode('history'),
    },
    STR.history,
    tabHistCount,
  )
  const tabLiveCount = el('span', { class: 'sb-count' })
  const tabAttnDot = el('span', { class: 'sb-attn-dot', hidden: true })
  const tabAttn = el('span', { class: 'sb-attn-pill', hidden: true })
  const tabLive = el(
    'button',
    {
      class: 'sb-seg-btn',
      type: 'button',
      role: 'tab',
      onclick: () => setMode('live'),
    },
    STR.running,
    tabLiveCount,
    tabAttnDot,
    tabAttn,
  )
  const seg = el('div', { class: 'sb-seg no-anim', role: 'tablist' }, segThumb, tabHist, tabLive)

  const agyDot = el('span', { class: 'status-dot warn', hidden: true })
  const agyPin = el('span', { class: 'agy-pill-pin', hidden: true }, svgIcon('pin', 12))
  const agyText = el('span', { class: 'agy-pill-text' })
  const agyPct = el('span', { class: 'agy-pill-pct', hidden: true })
  const agyChev = el('span', { class: 'agy-pill-chev', 'aria-hidden': 'true' }, svgIcon('chevDown', 12))
  const agyPill = el(
    'button',
    {
      class: 'agy-pill',
      type: 'button',
      hidden: true,
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      onclick: (ev) => {
        ev.stopPropagation()
        togglePopover('agy', ev.currentTarget)
      },
    },
    agyDot,
    agyPin,
    agyText,
    agyPct,
    agyChev,
  )

  const btnRefresh = el(
    'button',
    {
      class: 'ic-btn',
      type: 'button',
      title: STR.refreshTip,
      'aria-label': STR.refreshTip,
      onclick: () => void manualRefresh(),
    },
    svgIcon('refresh', 13.5),
  )
  const btnFull = el(
    'button',
    {
      class: 'ic-btn',
      type: 'button',
      title: STR.fullTip,
      'aria-label': STR.fullTip,
      onclick: () => void openFullPanel(),
    },
    svgIcon('ext', 13.5),
  )

  const head = el(
    'header',
    { class: 'sb-head' },
    seg,
    el('div', { class: 'sb-head-right' }, agyPill, btnRefresh, btnFull),
  )

  const warnStrip = el('div', { class: 'sb-strip warn', hidden: true })
  const indexStrip = el('div', { class: 'sb-strip info', hidden: true })
  const noticeStrip = el('div', { class: 'sb-strip err', hidden: true })

  const searchInput = el('input', {
    class: 'sb-search-input',
    type: 'search',
    placeholder: STR.searchPh,
    autocomplete: 'off',
    spellcheck: 'false',
    oninput: () => onSearchInput(searchInput.value),
  })
  const searchClear = el(
    'button',
    {
      class: 'search-clear',
      type: 'button',
      hidden: true,
      title: STR.clearSearch,
      'aria-label': STR.clearSearch,
      onclick: () => {
        searchInput.value = ''
        onSearchInput('')
        searchInput.focus()
      },
    },
    svgIcon('clear', 12),
  )
  const kbdSlash = el('span', { class: 'kbd-hint', text: '/' })
  const searchFilterBadge = el('span', { class: 'search-filter-badge', hidden: true })
  const searchFilterBtn = el(
    'button',
    {
      class: 'search-filter-btn',
      type: 'button',
      title: STR.advFilter,
      'aria-label': STR.advFilter,
      onclick: (ev) => {
        ev.stopPropagation()
        togglePopover('filter', ev.currentTarget)
      },
    },
    svgIcon('filter', 12.5),
    searchFilterBadge,
  )
  const searchBox = el(
    'div',
    { class: 'sb-search-box' },
    svgIcon('search', 13.5),
    searchInput,
    searchClear,
    kbdSlash,
    searchFilterBtn,
  )

  const scopeAllN = el('span', { class: 'scope-n' })
  const scopeAll = el(
    'button',
    {
      class: 'scope-pill',
      type: 'button',
      onclick: () => setLiveScope('all'),
    },
    STR.scopeAll,
    scopeAllN,
  )
  const scopeHereText = el('span', { text: STR.scopeHere })
  const scopeHereN = el('span', { class: 'scope-n' })
  const scopeHere = el(
    'button',
    {
      class: 'scope-pill',
      type: 'button',
      onclick: () => setLiveScope('here'),
    },
    scopeHereText,
    scopeHereN,
  )
  const scopeAttnN = el('span', { class: 'scope-n' })
  const scopeAttn = el(
    'button',
    {
      class: 'scope-pill warn-pill',
      type: 'button',
      hidden: true,
      onclick: () => setLiveScope('attn'),
    },
    STR.scopeAttn,
    scopeAttnN,
  )
  const liveFilters = el('div', { class: 'sb-filters', hidden: true }, scopeAll, scopeHere, scopeAttn)

  const chipHere = el('button', {
    class: 'f-chip here-chip',
    type: 'button',
    hidden: true,
    onclick: () => {
      state.onlyHere = !state.onlyHere
      prefs.onlyHere = state.onlyHere
      if (state.onlyHere) {
        state.project = ''
        state.category = ''
      }
      savePrefs()
      renderFilters()
      renderProjectsPane()
      void loadHistory(false)
      renderList(true)
    },
  })

  const sinceLabel = el('span', { class: 'f-menu-label', text: STR.since30d })
  const btnSince = el(
    'button',
    {
      class: 'f-chip f-menu-btn',
      type: 'button',
      'aria-label': 'Time range',
      'aria-haspopup': 'listbox',
      'aria-expanded': 'false',
      onclick: (ev) => {
        ev.stopPropagation()
        togglePopover('since', ev.currentTarget)
      },
    },
    sinceLabel,
    el('span', { class: 'f-menu-chev', 'aria-hidden': 'true' }, svgIcon('chevDown', 12)),
  )

  const groupLabelEl = el('span', { class: 'f-menu-label', text: STR.grpProject })
  const btnGroup = el(
    'button',
    {
      class: 'f-chip f-menu-btn',
      type: 'button',
      'aria-label': 'Group by',
      'aria-haspopup': 'listbox',
      'aria-expanded': 'false',
      onclick: (ev) => {
        ev.stopPropagation()
        togglePopover('group', ev.currentTarget)
      },
    },
    groupLabelEl,
    el('span', { class: 'f-menu-chev', 'aria-hidden': 'true' }, svgIcon('chevDown', 12)),
  )

  const activeFilterChip = el('button', {
    class: 'f-chip on',
    type: 'button',
    hidden: true,
    onclick: (ev) => {
      ev.stopPropagation()
      togglePopover('filter', els.searchFilterBtn)
    },
  })

  const histFilters = el('div', { class: 'sb-filters' }, chipHere, btnSince, btnGroup, activeFilterChip)

  const searchArea = el('div', { class: 'sb-search-area' }, searchBox, liveFilters, histFilters)

  const projPane = el('aside', { class: 'sb-proj-pane', 'aria-label': STR.allProjects })
  const listPane = el('main', { class: 'sb-list-pane', role: 'list' })
  const readerPane = el('section', { class: 'sb-reader-pane', 'aria-label': STR.viewConv })
  const body = el('div', { class: 'sb-body' }, projPane, listPane, readerPane)

  const popover = el('div', { class: 'popover', hidden: true })
  const toastEl = el('div', { class: 'sb-toast', role: 'status', 'aria-live': 'polite' })

  root.replaceChildren(head, warnStrip, indexStrip, noticeStrip, searchArea, body, popover, toastEl)

  listPane.addEventListener('scroll', () => {
    if (!state.readerOpen) state.listScrollTop = listPane.scrollTop
    maybeLoadMore()
  })

  els = {
    seg,
    segThumb,
    tabHist,
    tabHistCount,
    tabLive,
    tabLiveCount,
    tabAttnDot,
    tabAttn,
    agyPill,
    agyDot,
    agyPin,
    agyText,
    agyPct,
    agyChev,
    btnRefresh,
    btnFull,
    warnStrip,
    indexStrip,
    noticeStrip,
    searchInput,
    searchClear,
    kbdSlash,
    searchFilterBtn,
    searchFilterBadge,
    liveFilters,
    scopeAll,
    scopeAllN,
    scopeHere,
    scopeHereText,
    scopeHereN,
    scopeAttn,
    scopeAttnN,
    histFilters,
    chipHere,
    btnSince,
    sinceLabel,
    btnGroup,
    groupLabelEl,
    activeFilterChip,
    projPane,
    listPane,
    readerPane,
    body,
    popover,
    toast: toastEl,
  }
}

function setLiveScope(scope) {
  if (state.liveScope === scope) return
  state.liveScope = scope
  prefs.liveScope = scope
  savePrefs()
  renderFilters()
  renderList(true)
}

function setMode(mode) {
  if (state.mode === mode) return
  state.mode = mode
  prefs.mode = mode
  savePrefs()
  if (!isWide()) state.readerOpen = false
  closePopover()
  renderHeader()
  renderFilters()
  renderList(true)
  renderReader(false)
  if (mode === 'history' && !state.history && !state.historyLoading) {
    void loadHistory(false)
    void loadProjects()
  }
}

function onSearchInput(val) {
  state.query = val
  els.searchClear.hidden = !val
  els.kbdSlash.style.display = val ? 'none' : ''
  clearTimeout(searchTimer)
  renderFilters()
  renderList(true)
  searchTimer = setTimeout(() => {
    void loadHistory(false)
    if (state.tools && state.query.trim()) void startToolScan()
    else if (state.toolScan && !state.query.trim()) void stopToolScan()
  }, SEARCH_DEBOUNCE_MS)
}

function hasMoreHistory() {
  return Boolean(state.history && state.history.rows.length < state.history.total)
}

function maybeLoadMore() {
  if (!hasMoreHistory() || state.historyLoading || state.historyMore) return
  if (isLiveViewOnly()) return
  const p = els.listPane
  const remain = p.scrollHeight - p.scrollTop - p.clientHeight
  if (remain < 220) void loadHistory(true)
}

async function loadHistory(append) {
  if (append && (state.historyMore || !hasMoreHistory())) return
  const seq = append ? state.historySeq : ++state.historySeq
  if (append) state.historyMore = true
  else {
    state.historyLoading = true
    state.historyError = null
  }
  renderList(true)
  try {
    const project = effectiveProjectFilter()
    const group = effectiveGroupBy()
    const res = await orca.plugin.request('history.list', {
      ...(state.query.trim() ? { q: state.query.trim() } : {}),
      since: state.since,
      ...(state.family ? { family: state.family } : {}),
      ...(state.account ? { account: state.account } : {}),
      ...(project ? { project } : {}),
      ...(state.category ? { category: state.category } : {}),
      group,
      ...(collapsedKeysList().length ? { collapsed: collapsedKeysList() } : {}),
      ...(state.scripts ? { scripts: true } : {}),
      limit: PAGE_SIZE,
      offset: append && state.history ? state.history.rows.length : 0,
      append,
      lang: ZH ? 'zh' : 'en',
    })
    if (seq !== state.historySeq || res?.cancelled) return
    if (!res?.ok) {
      state.historyError = res?.error || STR.errLoad
      return
    }
    state.historyError = null
    const nextRows = Array.isArray(res.rows) ? res.rows : []
    if (append && state.history) {
      const seen = new Set(state.history.rows.map((r) => r.key))
      const merged = [...state.history.rows, ...nextRows.filter((r) => !seen.has(r.key))]
      state.history = { ...res, rows: merged, _group: group }
    } else {
      state.history = { ...res, rows: nextRows, _group: group }
    }
    scheduleIndexPoll()
    if (!state.selectedKey && state.mode === 'history' && state.history.rows.length && isWide()) {
      void selectAndRead(state.history.rows[0], false)
    }
  } catch (err) {
    if (seq !== state.historySeq) return
    state.historyError = err instanceof Error ? err.message : STR.errLoad
  } finally {
    if (seq === state.historySeq) {
      state.historyLoading = false
      state.historyMore = false
      renderHeader()
      renderIndexStrip()
      renderList(true)
    }
  }
}

function scheduleIndexPoll() {
  clearTimeout(indexPollTimer)
  if (state.history?.state === 'building') {
    indexPollTimer = setTimeout(() => {
      void loadHistory(false)
      void loadProjects()
    }, INDEX_POLL_MS)
  }
}

async function loadProjects() {
  const seq = ++state.projectsSeq
  try {
    const res = await orca.plugin.request('history.projects', {
      since: state.since,
      ...(state.family ? { family: state.family } : {}),
      ...(state.account ? { account: state.account } : {}),
      ...(state.scripts ? { scripts: true } : {}),
    })
    if (seq !== state.projectsSeq || !res?.ok) return
    state.projects = Array.isArray(res.projects) ? res.projects : []
    state.projectCategories = res.categories || null
    renderFilters()
    renderProjectsPane()
  } catch {}
}

async function startToolScan() {
  const q = state.query.trim()
  if (!q) return
  state.toolScan = { job: '', done: 0, total: 0, hits: [], finished: false }
  renderList(true)
  try {
    const skip = (state.history?.rows || []).map((r) => r.key).slice(0, 500)
    const project = effectiveProjectFilter()
    const res = await orca.plugin.request('history.tools.start', {
      q,
      since: state.since,
      ...(state.family ? { family: state.family } : {}),
      ...(state.account ? { account: state.account } : {}),
      ...(project ? { project } : {}),
      ...(state.category ? { category: state.category } : {}),
      ...(state.scripts ? { scripts: true } : {}),
      skip,
      lang: ZH ? 'zh' : 'en',
    })
    if (res?.ok && state.toolScan) state.toolScan.job = res.job || ''
    else if (state.toolScan) {
      state.toolScan.finished = true
      state.toolScan.error = res?.error || 'Tool scan failed.'
    }
  } catch (err) {
    if (state.toolScan) {
      state.toolScan.finished = true
      state.toolScan.error = err instanceof Error ? err.message : 'Tool scan failed.'
    }
  }
  renderList(true)
}

async function stopToolScan() {
  const job = state.toolScan?.job
  state.toolScan = null
  renderList(true)
  if (job) {
    try {
      await orca.plugin.request('history.tools.cancel', { job })
    } catch {}
  }
}

function syncRowClassesInPlace() {
  if (!els?.listPane) return
  for (const node of els.listPane.querySelectorAll('.s-row[data-key]')) {
    const k = node.getAttribute('data-key')
    node.classList.toggle('selected', k === state.selectedKey)
    node.classList.toggle('jumping', k === state.jumpingKey)
  }
}

async function selectAndRead(row, openNarrow) {
  const key = row.key || `${row.account || ''}\u0000${row.sessionId}`
  const sameRow = state.selectedKey === key && state.readerData && !state.readerError
  state.selectedKey = key
  state.readerTarget = row
  syncRowClassesInPlace()
  if (sameRow) {
    if (openNarrow && !state.readerOpen) {
      state.readerOpen = true
      renderReader(false)
    }
    return
  }
  state.readerFindOpen = false
  state.readerFindText = ''
  state.readerOpenMsgs = {}
  state.readerOpenPreambles = {}
  state.readerExpandedTools = {}
  state.readerError = null

  if (String(row.sessionId || '').startsWith('sleeping:')) {
    state.readerData = {
      session: { ...row, key, accountLabel: row.accountLabel || row.account, _sleeping: true },
      messages: [],
      total: 0,
    }
    state.readerLoading = false
    if (openNarrow) state.readerOpen = true
    renderReader(false)
    return
  }

  const cached = readerCache.get(key)
  if (cached) {
    state.readerData = cached
    state.readerLoading = false
    if (openNarrow) state.readerOpen = true
    renderReader(true)
    return
  }

  const seq = ++state.readerSeq
  state.readerLoading = true
  // WHY: in wide dual-pane mode show loading skeleton right away; in narrow mode wait for the first answer so it opens at final size (AGENTS.md).
  if (isWide()) {
    state.readerData = null
    renderReader(false)
  } else {
    state.busyKey = key
  }
  try {
    const res = await orca.plugin.request('history.show', {
      ...(row.key ? { key: row.key } : {}),
      sessionId: row.sessionId,
      ...(row.account ? { account: row.account } : {}),
      lang: ZH ? 'zh' : 'en',
    })
    if (seq !== state.readerSeq) return
    if (!res?.ok) {
      state.readerData = null
      state.readerError = res?.error || 'Could not open conversation.'
      if (openNarrow) toast(state.readerError)
      return
    }
    const mergedSession = {
      ...row,
      ...(res.session || {}),
      ...(row.openKind ? { openKind: row.openKind } : {}),
      ...(row._live ? { _live: true } : {}),
    }
    const data = {
      session: mergedSession,
      messages: res.messages || [],
      total: res.total || 0,
      before: res.before,
    }
    putReaderCache(key, data)
    state.readerData = data
    if (openNarrow) state.readerOpen = true
  } catch (err) {
    if (seq !== state.readerSeq) return
    state.readerData = null
    state.readerError = err instanceof Error ? err.message : 'Could not open conversation.'
    if (openNarrow) toast(state.readerError)
  } finally {
    if (seq === state.readerSeq) {
      state.readerLoading = false
      if (state.busyKey === key) state.busyKey = null
      syncRowClassesInPlace()
      renderReader(true)
    }
  }
}

async function loadEarlierMessages() {
  const d = state.readerData
  if (!d || d.before === undefined || state.readerLoading) return
  const seq = ++state.readerSeq
  const key = state.selectedKey
  const box = els.readerPane.querySelector('.reader-msgs')
  const fromEnd = box ? box.scrollHeight - box.scrollTop : 0
  state.readerLoading = true
  renderReader(false)
  try {
    const res = await orca.plugin.request('history.show', {
      key: d.session.key,
      sessionId: d.session.sessionId,
      account: d.session.account,
      before: d.before,
      lang: ZH ? 'zh' : 'en',
    })
    if (seq !== state.readerSeq || key !== state.selectedKey) return
    if (!res?.ok) {
      toast(res?.error || 'Failed to load earlier messages.')
      return
    }
    const merged = {
      ...d,
      messages: [...(res.messages || []), ...d.messages],
      before: res.before,
    }
    state.readerData = merged
    putReaderCache(key, merged)
  } catch (err) {
    if (seq !== state.readerSeq || key !== state.selectedKey) return
    toast(err instanceof Error ? err.message : 'Failed to load earlier messages.')
  } finally {
    if (seq === state.readerSeq && key === state.selectedKey) {
      state.readerLoading = false
      renderReader(false)
      const after = els.readerPane.querySelector('.reader-msgs')
      if (after) after.scrollTop = after.scrollHeight - fromEnd
    }
  }
}

async function manualRefresh() {
  if (state.refreshing) return
  state.refreshing = true
  els.btnRefresh.classList.add('spinning')
  readerCache.clear()
  try {
    const snap = await orca.plugin.request('sessions.refresh')
    applySnapshot(snap, true)
    await Promise.all([loadHistory(false), loadProjects()])
  } catch (err) {
    toast(err instanceof Error ? err.message : STR.errLoad)
  } finally {
    state.refreshing = false
    els.btnRefresh.classList.remove('spinning')
  }
}

async function openFullPanel() {
  try {
    const res = await orca.plugin.request('panel.openFull')
    if (!res?.ok) {
      toast(res?.error || 'Could not open full sideby panel.')
      return
    }
    if (res.openedIn === 'orca-tab') {
      toast(STR.fullOpened)
      return
    }
    if (res.url && orca?.shell?.openExternal) {
      const ext = await orca.shell.openExternal(res.url)
      if (ext?.opened) toast(STR.fullOpened)
    }
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Could not open full sideby panel.')
  }
}

async function doCopy(kind, row, as = 'reference') {
  try {
    const res =
      kind === 'live'
        ? await orca.plugin.request('sessions.copy', {
            sessionId: row.sessionId,
            as: as === 'id' ? 'id' : 'reference',
          })
        : await orca.plugin.request('history.copy', { key: row.key, as })
    if (!res?.ok) {
      toast(res?.error || 'Copy failed.')
      return
    }
    if (res.copied) {
      const ckey = `${kind}:${row.key || row.sessionId}`
      state.copiedKey = ckey
      renderList(true)
      renderReader(false)
      toast(STR.copied)
      setTimeout(() => {
        if (state.copiedKey === ckey) {
          state.copiedKey = null
          renderList(true)
          renderReader(false)
        }
      }, 1500)
      return
    }
    state.manualCopy = { title: STR.manualCopy, text: res.text || '' }
    openPopoverAt('manual', null)
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Copy failed.')
  }
}

async function doOpenLive(session) {
  const sessionId = typeof session === 'string' ? session : session?.sessionId
  if (!sessionId || state.busyKey) return
  const key = typeof session === 'object' ? `${session.account || ''}\u0000${sessionId}` : null
  state.busyKey = `open:${sessionId}`
  state.jumpingKey = key
  syncRowClassesInPlace()
  renderReader(false)
  try {
    const res = await orca.plugin.request('sessions.open', { sessionId })
    if (!res?.ok) {
      toast(res?.error || 'Could not switch in Orca.')
      return
    }
    const folder = typeof session === 'object' && session?.cwd ? shortFolder(session.cwd) : ''
    toast(res.kind === 'tab' ? STR.switchedTab : STR.switchedWs(folder))
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Could not switch in Orca.')
  } finally {
    state.busyKey = null
    setTimeout(() => {
      if (state.jumpingKey === key) {
        state.jumpingKey = null
        syncRowClassesInPlace()
      }
    }, 260)
    syncRowClassesInPlace()
    renderReader(false)
  }
}

async function doOpenOrResumeHistory(rawRow, surface) {
  const row = resolveHistoryRow(rawRow)
  if (!row || state.busyKey) return
  const isJump = !surface && row.action === 'open'
  state.busyKey = row.key
  if (isJump) state.jumpingKey = row.key
  syncRowClassesInPlace()
  renderList(true)
  renderReader(false)
  try {
    const res = isJump
      ? await orca.plugin.request('history.open', {
          key: row.key,
          sessionId: row.sessionId,
          ...(row.account ? { account: row.account } : {}),
        })
      : await orca.plugin.request('history.resume', {
          key: row.key,
          ...(surface ? { surface } : {}),
          lang: ZH ? 'zh' : 'en',
        })
    if (res?.ok) {
      if (isJump) {
        const folder = row.projectName || shortFolder(row.cwd)
        toast(res.kind === 'tab' ? STR.switchedTab : STR.switchedWs(folder))
      } else {
        if (rawRow.action === 'resume') rawRow.action = 'started'
        if (!res.switched) rawRow.hasTab = Boolean(res.hasTab)
        toast(res.switched ? STR.switchedTab : surface === 'chat' ? STR.openChat : STR.started)
      }
      return
    }
    if (res?.continueCommand) {
      state.manualCopy = { title: res.error || 'Could not resume in Orca', text: res.continueCommand }
      openPopoverAt('manual', null)
    } else {
      toast(res?.error || 'Could not open session.')
    }
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Could not open session.')
  } finally {
    state.busyKey = null
    if (isJump) {
      setTimeout(() => {
        if (state.jumpingKey === row.key) {
          state.jumpingKey = null
          syncRowClassesInPlace()
        }
      }, 260)
    }
    renderList(true)
    renderReader(false)
  }
}

async function doTagChat(tagKey) {
  try {
    const res = await orca.plugin.request('orca.tagChat', { tagKey })
    if (!res?.ok) toast(res?.error || 'Could not tag Chat.')
    else toast(`[${res.accountLabel}]`)
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Could not tag Chat.')
  }
}

function renderHeader() {
  const sessions = state.snapshot.sessions || []
  const needsCount = sessions.filter((s) => s.status === 'needs-you').length
  const histTotal = state.history?.total
  const oc = state.snapshot.orcaChat
  const compactHist = compactCount(histTotal)
  const agyInfo = oc?.supported ? analyzeOrcaChat(oc) : null
  const activePct =
    agyInfo?.activeOpt &&
    typeof agyInfo.activeOpt.remainingPercent === 'number' &&
    Number.isFinite(agyInfo.activeOpt.remainingPercent)
      ? Math.round(agyInfo.activeOpt.remainingPercent)
      : null
  const sig = JSON.stringify([
    state.mode,
    sessions.length,
    needsCount,
    compactHist,
    oc?.supported
      ? [
          oc.target?.mode,
          oc.target?.value,
          oc.target?.resolvedLabel,
          oc.shimActive,
          oc.orcaManagedConflict,
          oc.chatAgySignedOut,
          oc.agyAccountCount,
          agyInfo?.issue?.kind ?? null,
          agyInfo?.pinnedLow ?? false,
          agyInfo?.singleLow ?? false,
          agyInfo?.activeLimited ?? false,
          activePct,
        ]
      : null,
  ])
  if (sig === state.lastDrawnHeadSig) return
  state.lastDrawnHeadSig = sig

  els.tabHist.setAttribute('aria-selected', String(state.mode === 'history'))
  els.tabLive.setAttribute('aria-selected', String(state.mode === 'live'))
  els.tabHistCount.textContent = compactHist
  els.tabLiveCount.textContent = String(sessions.length)
  els.tabAttnDot.hidden = needsCount === 0
  els.tabAttnDot.title = `${STR.needsYou}: ${needsCount}`
  els.tabAttn.hidden = needsCount === 0
  els.tabAttn.textContent = String(needsCount)
  els.tabAttn.title = `${STR.needsYou}: ${needsCount}`

  const showAgy = Boolean(oc?.supported && agyInfo && agyInfo.count >= 1)
  els.agyPill.hidden = !showAgy
  if (showAgy && agyInfo) {
    const t = oc.target
    const resolved =
      (agyInfo.single ? agyInfo.activeOpt?.label : t?.resolvedLabel || agyInfo.activeOpt?.label) ||
      t?.resolvedAccount ||
      t?.account ||
      STR.agyAuto
    const hasAlert = Boolean(agyInfo.issue || agyInfo.pinnedLow || agyInfo.singleLow)
    const isDanger = Boolean(
      agyInfo.issue?.severity === 'danger' ||
        ((agyInfo.pinnedLow || agyInfo.singleLow) && agyInfo.activeLimited),
    )
    const isPinned = !agyInfo.single && agyInfo.mode === 'pinned'

    els.agyPill.classList.toggle('warn', hasAlert && !isDanger)
    els.agyPill.classList.toggle('danger', isDanger)
    els.agyPill.classList.toggle('pinned', isPinned && !hasAlert)
    els.agyPill.classList.toggle('single', agyInfo.single)

    els.agyDot.hidden = !hasAlert
    els.agyDot.className = `status-dot ${isDanger ? 'danger' : 'warn'}`
    els.agyPin.hidden = !isPinned || Boolean(agyInfo.issue)

    if (agyInfo.issue) {
      els.agyText.replaceChildren(document.createTextNode(agyInfo.issue.badge))
      els.agyPct.hidden = true
      els.agyPct.textContent = ''
    } else if (agyInfo.single) {
      els.agyText.replaceChildren(document.createTextNode(resolved))
      els.agyPct.hidden = activePct === null
      els.agyPct.textContent = activePct !== null ? `${activePct}%` : ''
    } else if (isPinned) {
      els.agyText.replaceChildren(document.createTextNode(resolved))
      els.agyPct.hidden = activePct === null
      els.agyPct.textContent = activePct !== null ? `${activePct}%` : ''
    } else {
      els.agyText.replaceChildren(
        el('span', { class: 'agy-pill-auto', text: STR.agyAuto }),
        el('span', { class: 'agy-pill-arrow', text: '→' }),
        el('span', { class: 'agy-pill-target', text: resolved }),
      )
      els.agyPct.hidden = activePct === null
      els.agyPct.textContent = activePct !== null ? `${activePct}%` : ''
    }

    const warn = Boolean(agyInfo.issue)
    els.warnStrip.hidden = !warn
    if (warn && agyInfo.issue) {
      const { msg, cmd } = agyInfo.issue
      els.warnStrip.replaceChildren(
        ...[
          el('span', { class: 'sb-strip-text', title: msg, text: msg }),
          cmd
            ? el('button', {
                class: 'sb-strip-btn',
                type: 'button',
                text: STR.copySetup,
                onclick: () => {
                  state.manualCopy = { title: msg, text: cmd }
                  openPopoverAt('manual', null)
                },
              })
            : null,
        ].filter(Boolean),
      )
    }
  } else {
    els.warnStrip.hidden = true
  }

  requestAnimationFrame(() => updateSegThumb(false))
}

function renderIndexStrip() {
  const h = state.history
  const building = h?.state === 'building'
  els.indexStrip.hidden = !building
  if (building) {
    const done = Number(h.progress?.done) || 0
    const total = Number(h.progress?.total) || 0
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 20
    els.indexStrip.replaceChildren(
      el('span', { text: STR.indexingBar(done, total) }),
      el(
        'div',
        { class: 'sb-prog-track' },
        el('div', { class: 'sb-prog-fill', style: { width: `${pct}%` } }),
      ),
    )
  }
  const err = state.snapshot.error
  els.noticeStrip.hidden = !err
  if (err) {
    els.noticeStrip.replaceChildren(
      el('span', { class: 'sb-strip-text', title: err, text: err }),
      el('button', {
        class: 'sb-strip-btn',
        type: 'button',
        text: STR.retry,
        onclick: () => void manualRefresh(),
      }),
    )
  }
}

function renderFilters() {
  const liveOnly = isLiveViewOnly()
  root.classList.toggle('mode-live', liveOnly)

  els.liveFilters.hidden = !liveOnly
  els.histFilters.hidden = liveOnly
  els.searchFilterBtn.hidden = liveOnly

  const sessions = state.snapshot.sessions || []
  const hereCount = sessions.filter((s) => s.inWorkspace).length
  const attnCount = sessions.filter((s) => s.status === 'needs-you').length
  if (state.liveScope === 'attn' && attnCount === 0) state.liveScope = 'all'

  els.scopeAllN.textContent = String(sessions.length)
  els.scopeAll.classList.toggle('on', state.liveScope === 'all')

  const ws = state.snapshot.workspaceName
  els.scopeHere.hidden = !ws && hereCount === 0
  els.scopeHereText.textContent = root.clientWidth < 400 ? STR.scopeHereShort : STR.scopeHere
  els.scopeHere.title = ws ? `${STR.scopeHere}: ${ws}` : STR.scopeHere
  els.scopeHereN.textContent = String(hereCount)
  els.scopeHere.classList.toggle('on', state.liveScope === 'here')

  els.scopeAttn.hidden = attnCount === 0
  els.scopeAttnN.textContent = String(attnCount)
  els.scopeAttn.classList.toggle('on', state.liveScope === 'attn')

  els.chipHere.hidden = !ws
  if (ws) {
    els.chipHere.textContent = STR.here
    els.chipHere.title = `${STR.scopeHere}: ${ws}`
    els.chipHere.classList.toggle('on', state.onlyHere)
  }
  const curSince = sinceOptions().find((o) => o.value === state.since) || sinceOptions()[2]
  els.sinceLabel.textContent = curSince.label
  els.btnSince.setAttribute('aria-expanded', String(state.openPopover === 'since'))

  const gOpts = groupOptions()
  const activeGroup = state.groupBy === 'category' && !state.projectCategories ? 'project' : state.groupBy
  const curGroup = gOpts.find((o) => o.value === activeGroup) || gOpts[0]
  els.groupLabelEl.textContent = curGroup.label
  els.btnGroup.setAttribute('aria-expanded', String(state.openPopover === 'group'))

  const activeParts = []
  if (state.family) activeParts.push(FAMILY_NAMES[state.family] || state.family)
  if (state.account) activeParts.push(state.account)
  if (state.tools) activeParts.push(ZH ? '工具输出' : 'Tools')
  if (state.scripts) activeParts.push(ZH ? '脚本' : 'Scripts')
  const activeCount = activeParts.length
  els.activeFilterChip.hidden = activeCount === 0
  if (activeCount > 0) {
    els.activeFilterChip.textContent =
      activeCount === 1 ? activeParts[0] : `${activeParts[0]} +${activeCount - 1}`
    els.activeFilterChip.title = activeParts.join(', ')
  }
  els.searchFilterBadge.hidden = activeCount === 0
  els.searchFilterBadge.textContent = String(activeCount)
  els.searchFilterBtn.classList.toggle('on', activeCount > 0)
}

function renderProjectsPane() {
  const list = state.projects
  const sig = JSON.stringify([
    list,
    state.projectCategories,
    state.project,
    state.category,
    state.onlyHere,
    prefs.catFold,
  ])
  if (sig === state.lastDrawnProjSig) return
  state.lastDrawnProjSig = sig
  if (!list) {
    els.projPane.replaceChildren()
    return
  }
  const total = list.reduce((n, p) => n + (Number(p.sessions) || 0), 0)
  const nodes = [
    el(
      'button',
      {
        class: `proj-item${!state.project && !state.category && !state.onlyHere ? ' active' : ''}`,
        type: 'button',
        onclick: () => {
          state.project = ''
          state.category = ''
          state.onlyHere = false
          prefs.onlyHere = false
          savePrefs()
          renderFilters()
          renderProjectsPane()
          void loadHistory(false)
        },
      },
      el('span', { class: 'proj-name', text: STR.allProjects }),
      el('span', { class: 'proj-n', text: String(total) }),
    ),
  ]

  const projBtn = (p) =>
    el(
      'button',
      {
        class: `proj-item${state.project === p.project ? ' active' : ''}`,
        type: 'button',
        title: p.project,
        onclick: () => {
          state.project = p.project
          state.category = ''
          state.onlyHere = false
          prefs.onlyHere = false
          savePrefs()
          renderFilters()
          renderProjectsPane()
          void loadHistory(false)
        },
      },
      el('span', { class: `proj-name${p.gone ? ' proj-gone' : ''}`, text: p.name }),
      el('span', { class: 'proj-n', text: String(p.sessions) }),
    )

  if (!state.projectCategories) {
    for (const p of list) nodes.push(projBtn(p))
  } else {
    const byCat = new Map()
    for (const p of list) {
      const c = p.category || ''
      if (!byCat.has(c)) byCat.set(c, [])
      byCat.get(c).push(p)
    }
    const order = categoryOrder([...byCat.keys()], [])
    for (const c of order) {
      const ps = byCat.get(c)
      const folded = Boolean(prefs.catFold[c])
      const sum = ps.reduce((n, x) => n + (Number(x.sessions) || 0), 0)
      nodes.push(
        el(
          'button',
          {
            class: 'proj-cat-btn',
            type: 'button',
            title: c || STR.noCategory,
            onclick: () => {
              prefs.catFold[c] = !folded
              savePrefs()
              renderProjectsPane()
            },
          },
          el('span', { class: 'proj-cat-name', text: `${folded ? '▸' : '▾'} ${c || STR.noCategory}` }),
          el('span', { class: 'proj-n', text: String(sum) }),
        ),
      )
      if (!folded) {
        for (const p of ps) nodes.push(projBtn(p))
      }
    }
  }
  els.projPane.replaceChildren(...nodes)
}

function statusSignal(status) {
  if (status === 'needs-you') return el('span', { class: 's-status-warn', text: STR.needsYou })
  if (status === 'busy') {
    return el('span', { class: 's-status-working' }, el('span', { class: 'status-dot working' }), STR.working)
  }
  if (status === 'sleeping') return el('span', { class: 's-status-quiet', text: STR.sleeping })
  return el('span', { class: 's-status-quiet', text: STR.idle })
}

function buildLiveRow(s, words, hideFolder) {
  const key = `${s.account || ''}\u0000${s.sessionId}`
  const selected = state.selectedKey === key
  const jumping = state.jumpingKey === key
  const copied = state.copiedKey === `live:${s.sessionId}`
  const busy = state.busyKey === `open:${s.sessionId}` || state.busyKey === key
  const isSleeping = String(s.sessionId || '').startsWith('sleeping:')
  const abnormalBinding =
    s.bindingState === 'bound-missing' ||
    s.bindingState === 'bound-disabled' ||
    s.bindingState === 'unbound' ||
    s.bindingState === 'pre-existing'
  const acctText = !abnormalBinding ? s.accountBadge || s.account : s.account
  const metaNodes = [
    acctText ? el('span', { class: 's-meta-acct', text: acctText }) : null,
    abnormalBinding && s.accountBadge
      ? el('span', {
          class: `s-badge ${s.bindingState === 'bound-missing' ? 'err' : s.bindingState === 'bound-disabled' ? 'warn' : 'neutral'}`,
          text: s.accountBadge,
        })
      : null,
    !hideFolder && s.cwd
      ? el('span', { class: 's-meta-proj', text: shortFolder(s.cwd), title: s.cwd })
      : null,
    s.isCurrent ? el('span', { class: 's-badge brand', text: STR.currentTag }) : null,
    !s.openKind && s.status !== 'sleeping'
      ? el('span', { class: 's-status-quiet', text: STR.outsideOrca })
      : null,
    statusSignal(s.status),
  ].filter(Boolean)

  const liveRowObj = { ...s, key, accountLabel: s.account, _live: true }
  const wide = isWide()

  const actions = el(
    'div',
    { class: 's-actions' },
    s.canTag && s.tagKey && s.accountBadge
      ? el(
          'button',
          {
            class: 'ic-btn act-ic',
            type: 'button',
            title: STR.tagChat(s.accountBadge),
            'aria-label': STR.tagChat(s.accountBadge),
            onclick: (ev) => {
              ev.stopPropagation()
              void doTagChat(s.tagKey)
            },
          },
          svgIcon('tag', 12),
        )
      : null,
    wide && s.openKind && !s.isCurrent
      ? el('button', {
          class: 'act-pill act-jump',
          type: 'button',
          disabled: busy,
          text: STR.jump,
          title: s.openKind === 'tab' ? STR.openOrcaTab : STR.openOrcaWs,
          onclick: (ev) => {
            ev.stopPropagation()
            void doOpenLive(s)
          },
        })
      : null,
    !wide && !isSleeping
      ? el(
          'button',
          {
            class: 'ic-btn act-ic',
            type: 'button',
            title: STR.viewConv,
            'aria-label': STR.viewConv,
            onclick: (ev) => {
              ev.stopPropagation()
              void selectAndRead(liveRowObj, true)
            },
          },
          svgIcon('eye', 12),
        )
      : null,
    el(
      'button',
      {
        class: `ic-btn act-ic${copied ? ' copied' : ''}`,
        type: 'button',
        title: copied ? STR.copied : STR.copyAi,
        'aria-label': copied ? STR.copied : STR.copyAi,
        onclick: (ev) => {
          ev.stopPropagation()
          void doCopy('live', s, 'reference')
        },
      },
      svgIcon(copied ? 'check' : 'copy', 12),
    ),
    el(
      'button',
      {
        class: 'ic-btn act-ic',
        type: 'button',
        title: STR.more,
        'aria-label': STR.more,
        onclick: (ev) => {
          ev.stopPropagation()
          openRowMenu({ kind: 'live', row: s }, ev.currentTarget)
        },
      },
      svgIcon('more', 12),
    ),
  )

  const jumpHint =
    s.openKind && !s.isCurrent ? el('span', { class: 's-jump-hint', 'aria-hidden': 'true', text: '↗' }) : null

  return el(
    'div',
    {
      class: `s-row is-live${selected ? ' selected' : ''}${jumping ? ' jumping' : ''}`,
      role: 'listitem',
      tabindex: '0',
      'data-key': key,
      onclick: () => {
        if (isWide()) {
          void selectAndRead(liveRowObj, false)
          return
        }
        if (s.openKind) {
          void doOpenLive(s)
        } else {
          toast(STR.outsidePreview)
          void selectAndRead(liveRowObj, true)
        }
      },
      ondblclick: () => {
        if (s.openKind) void doOpenLive(s)
      },
    },
    el(
      'div',
      { class: 's-top' },
      familyBadge(s.family, s.account),
      el(
        'span',
        { class: 's-title', title: s.title || s.label },
        ...highlightNodes(s.title || s.label, words),
      ),
      jumpHint,
      actions,
    ),
    el('div', { class: 's-meta' }, ...metaNodes),
  )
}

function buildHistoryRow(rawRow, words, hideProject) {
  const r = resolveHistoryRow(rawRow)
  const selected = state.selectedKey === r.key
  const jumping = state.jumpingKey === r.key
  const copied = state.copiedKey === `history:${r.key}`
  const busy = state.busyKey === r.key
  const canJump = canJumpTo(r)
  const wide = isWide()
  const metaNodes = [
    r.accountLabel ? el('span', { class: 's-meta-acct', text: r.accountLabel }) : null,
    r.live ? statusSignal(r.liveStatus || 'busy') : null,
    r.action === 'elsewhere' ? el('span', { class: 's-status-quiet', text: STR.outsideOrca }) : null,
    !hideProject && (r.projectName || r.cwd)
      ? el('span', {
          class: 's-meta-proj',
          text: r.projectName || shortFolder(r.cwd),
          title: r.cwd || r.project,
        })
      : null,
    r.branch ? el('span', { class: 's-branch', text: r.branch, title: r.branch }) : null,
    r.messages ? el('span', { class: 's-meta-num', text: STR.msgs(r.messages) }) : null,
    r.children ? el('span', { class: 's-meta-num', text: STR.kids(r.children) }) : null,
    r.cwdGone ? el('span', { class: 's-badge neutral', text: STR.dirGone }) : null,
  ].filter(Boolean)

  const primary = canJump
    ? el('button', {
        class: 'act-pill act-jump',
        type: 'button',
        disabled: busy,
        text: STR.jump,
        title: r.openKind === 'workspace' ? STR.openOrcaWs : STR.openOrcaTab,
        onclick: (ev) => {
          ev.stopPropagation()
          void doOpenOrResumeHistory(rawRow)
        },
      })
    : r.action === 'resume'
      ? el('button', {
          class: 'act-pill',
          type: 'button',
          disabled: busy,
          text: busy ? STR.opening : STR.resume,
          onclick: (ev) => {
            ev.stopPropagation()
            void doOpenOrResumeHistory(rawRow)
          },
        })
      : r.action === 'started'
        ? el('span', { class: 's-badge ok', text: STR.started })
        : null

  const previewBtn =
    canJump && !wide
      ? el(
          'button',
          {
            class: 'ic-btn act-ic',
            type: 'button',
            title: STR.viewConv,
            'aria-label': STR.viewConv,
            onclick: (ev) => {
              ev.stopPropagation()
              void selectAndRead(r, true)
            },
          },
          svgIcon('eye', 12),
        )
      : null

  const chatBtn =
    normalizeFamily(r.family, r.account) === 'agy' && !r.live
      ? el('button', {
          class: 'act-pill',
          type: 'button',
          disabled: busy,
          text: STR.chat,
          onclick: (ev) => {
            ev.stopPropagation()
            void doOpenOrResumeHistory(rawRow, 'chat')
          },
        })
      : null

  const copyBtn =
    canJump && !wide
      ? el(
          'button',
          {
            class: `ic-btn act-ic${copied ? ' copied' : ''}`,
            type: 'button',
            title: copied ? STR.copied : STR.copyAi,
            'aria-label': copied ? STR.copied : STR.copyAi,
            onclick: (ev) => {
              ev.stopPropagation()
              void doCopy('history', r, 'reference')
            },
          },
          svgIcon(copied ? 'check' : 'copy', 12),
        )
      : el('button', {
          class: `act-pill act-copy${copied ? ' copied' : ''}`,
          type: 'button',
          title: copied ? STR.copied : STR.copyAi,
          text: copied ? STR.copied : STR.copy,
          onclick: (ev) => {
            ev.stopPropagation()
            void doCopy('history', r, 'reference')
          },
        })

  const actions = el(
    'div',
    { class: 's-actions' },
    primary,
    previewBtn,
    chatBtn,
    copyBtn,
    el(
      'button',
      {
        class: 'ic-btn act-ic',
        type: 'button',
        title: STR.more,
        'aria-label': STR.more,
        onclick: (ev) => {
          ev.stopPropagation()
          openRowMenu({ kind: 'history', row: rawRow }, ev.currentTarget)
        },
      },
      svgIcon('more', 12),
    ),
  )

  const rawSnip = cleanSnippet(r.snippet || r.preview || '')
  const snip = rawSnip && rawSnip.toLowerCase() !== (r.title || '').trim().toLowerCase() ? rawSnip : ''
  const ageEl = r.updatedAt
    ? el('span', { class: 's-time', 'data-age': r.updatedAt, text: whenLabel(r.updatedAt) })
    : null
  const jumpHint = canJump ? el('span', { class: 's-jump-hint', 'aria-hidden': 'true', text: '↗' }) : null

  return el(
    'div',
    {
      class: `s-row${canJump ? ' is-jumpable' : ''}${selected ? ' selected' : ''}${jumping ? ' jumping' : ''}`,
      role: 'listitem',
      tabindex: '0',
      'data-key': r.key,
      onclick: () => {
        if (!isWide() && canJump) {
          void doOpenOrResumeHistory(rawRow)
          return
        }
        if (!isWide() && r.action === 'elsewhere') toast(STR.outsidePreview)
        void selectAndRead(r, !isWide())
      },
      ondblclick: () => {
        if (canJump || r.action === 'resume') void doOpenOrResumeHistory(rawRow)
      },
    },
    el(
      'div',
      { class: 's-top' },
      familyBadge(r.family, r.account || r.accountLabel),
      el('span', { class: 's-title', title: r.title }, ...highlightNodes(r.title, words)),
      ageEl,
      jumpHint,
      actions,
    ),
    el('div', { class: 's-meta' }, ...metaNodes),
    snip ? el('div', { class: 's-snip' }, ...highlightNodes(snip, words)) : null,
  )
}

function renderList(force = false) {
  if (state.openPopover && !force) {
    state.pendingRedraw = true
    return
  }
  state.pendingRedraw = false
  const words = queryWords()
  const hasQuery = words.length > 0
  const liveAll = (state.snapshot.sessions || []).filter((s) => matchesLive(s, words))
  const h = state.history
  const sig = JSON.stringify([
    state.mode,
    state.liveScope,
    state.query,
    state.onlyHere,
    state.since,
    state.groupBy,
    state.family,
    state.account,
    state.project,
    state.category,
    state.selectedKey,
    state.copiedKey,
    state.busyKey,
    state.jumpingKey,
    state.historyLoading,
    state.historyMore,
    state.historyError,
    state.liveLoaded,
    state.snapshot.updatedAt,
    isWide(),
    liveAll,
    h ? [h.total, h.state, h.rows, h.groups] : null,
    state.toolScan,
    prefs.collapsed,
  ])
  if (!force && sig === state.lastDrawnListSig) return
  state.lastDrawnListSig = sig

  const scrollKeep = els.listPane.scrollTop
  const nodes = []

  if (state.mode === 'live' && !hasQuery) {
    if (!state.liveLoaded && !liveAll.length) {
      for (let i = 0; i < 4; i++) {
        nodes.push(
          el(
            'div',
            { class: 'sk-row' },
            el('div', { class: 'sk-line', style: { width: '68%' } }),
            el('div', { class: 'sk-line', style: { width: '44%' } }),
          ),
        )
      }
      els.listPane.replaceChildren(...nodes)
      return
    }
    if (!liveAll.length) {
      const hasAny = (state.snapshot.sessions || []).length > 0
      els.listPane.replaceChildren(
        el(
          'div',
          { class: 'state-box' },
          el('div', { class: 'state-title', text: hasAny ? STR.noScopeTitle : STR.noLiveTitle }),
          el('div', { class: 'state-desc', text: hasAny ? STR.noScopeDesc : STR.noLiveDesc }),
          el(
            'div',
            { class: 'state-actions' },
            hasAny
              ? el('button', {
                  class: 'btn btn-primary',
                  type: 'button',
                  text: STR.showAllLive,
                  onclick: () => setLiveScope('all'),
                })
              : el('button', {
                  class: 'btn btn-primary',
                  type: 'button',
                  text: STR.browseHistory,
                  onclick: () => setMode('history'),
                }),
          ),
        ),
      )
      return
    }

    if (state.liveScope !== 'all') {
      for (const s of liveAll) nodes.push(buildLiveRow(s, words, state.liveScope === 'here'))
      els.listPane.replaceChildren(...nodes)
      els.listPane.scrollTop = scrollKeep
      return
    }

    // WHY: Default Running layout pins Needs you on top, expands active workspaces so there is no dead void,
    // and collapses Sleeping Chats by default (ADR-0129).
    const attnItems = liveAll.filter((s) => s.status === 'needs-you')
    const rest = liveAll.filter((s) => s.status !== 'needs-you')
    const hereItems = rest.filter((s) => s.inWorkspace && s.status !== 'sleeping')
    const otherActive = rest.filter((s) => !s.inWorkspace && s.status !== 'sleeping')
    const sleepingItems = rest.filter((s) => s.status === 'sleeping')

    const groups = [
      {
        key: 'live:attn',
        title: STR.liveAttn,
        sub: '',
        warn: true,
        hideFolder: false,
        defaultFold: false,
        items: attnItems,
      },
      {
        key: 'live:here',
        title: STR.liveHere,
        sub: state.snapshot.workspaceName || '',
        warn: false,
        hideFolder: true,
        defaultFold: false,
        items: hereItems,
      },
      {
        key: 'live:active',
        title: STR.liveOther,
        sub: '',
        warn: false,
        hideFolder: false,
        defaultFold: false,
        items: otherActive,
      },
      {
        key: 'live:sleeping',
        title: STR.liveSleeping,
        sub: '',
        warn: false,
        hideFolder: false,
        defaultFold: attnItems.length + hereItems.length + otherActive.length > 0,
        items: sleepingItems,
      },
    ].filter((g) => g.items.length > 0)

    for (const g of groups) {
      const stored = prefs.collapsed[g.key]
      const folded = stored === undefined ? g.defaultFold : Boolean(stored)
      nodes.push(
        el(
          'button',
          {
            class: `grp-head${g.warn ? ' grp-warn' : ''}`,
            type: 'button',
            'aria-expanded': String(!folded),
            onclick: () => {
              prefs.collapsed[g.key] = !folded
              savePrefs()
              renderList(true)
            },
          },
          el(
            'span',
            { class: 'grp-left' },
            el('span', { class: 'grp-chev' }, svgIcon('chevDown', 12)),
            el('span', { class: 'grp-title', text: g.title }),
            g.sub ? el('span', { class: 'grp-sub', text: g.sub }) : null,
          ),
          el('span', { class: 'sb-count', text: String(g.items.length) }),
        ),
      )
      if (!folded) {
        for (const s of g.items) nodes.push(buildLiveRow(s, words, g.hideFolder))
      }
    }
    els.listPane.replaceChildren(...nodes)
    els.listPane.scrollTop = scrollKeep
    return
  }

  const shownLiveKeys = new Set()
  const shownLiveSessions = []
  if (hasQuery && liveAll.length > 0) {
    nodes.push(
      el(
        'div',
        { class: 'sec-divider' },
        el('span', { text: STR.liveHits }),
        el('span', { class: 'sb-count', text: String(liveAll.length) }),
      ),
    )
    for (const s of liveAll) {
      shownLiveKeys.add(`${s.account || ''}\u0000${s.sessionId}`)
      shownLiveSessions.push(s)
      nodes.push(buildLiveRow(s, words, false))
    }
  }

  if (state.historyError) {
    nodes.push(
      el(
        'div',
        { class: 'err-card' },
        el('div', { class: 'err-title', text: STR.errLoad }),
        el('div', { class: 'err-desc', text: state.historyError }),
        el(
          'div',
          null,
          el('button', {
            class: 'btn btn-primary',
            type: 'button',
            text: STR.retry,
            onclick: () => void loadHistory(false),
          }),
        ),
      ),
    )
    els.listPane.replaceChildren(...nodes)
    return
  }

  if (!h && state.historyLoading) {
    for (let i = 0; i < 6; i++) {
      nodes.push(
        el(
          'div',
          { class: 'sk-row' },
          el('div', { class: 'sk-line', style: { width: `${55 + (i % 3) * 14}%` } }),
          el('div', { class: 'sk-line', style: { width: '40%' } }),
        ),
      )
    }
    els.listPane.replaceChildren(...nodes)
    return
  }

  const rows = (h?.rows || []).filter((r) => {
    if (shownLiveKeys.has(r.key)) return false
    if (!shownLiveSessions.length) return true
    const m = matchLiveSession(r)
    return !m || !shownLiveSessions.includes(m)
  })
  const groups = Array.isArray(h?.groups) ? h.groups : null
  const by = h?._group || effectiveGroupBy()

  const emptyInfo = h
    ? historyEmpty({
        q: state.query,
        since: state.since,
        state: h.state || 'ready',
        total: h.total || 0,
        tools: state.tools,
        project: effectiveProjectFilter() || state.category,
        accounts: (h.sources || []).length,
        stored: (h.sources || []).reduce((n, x) => n + (Number(x.sessions) || 0), 0),
      })
    : null

  if (emptyInfo && !groups?.length && shownLiveKeys.size === 0) {
    const acts = []
    if (emptyInfo.widen) {
      acts.push(
        el('button', {
          class: 'btn btn-primary',
          type: 'button',
          text: STR.widenAll,
          onclick: () => {
            state.since = 'all'
            prefs.since = 'all'
            savePrefs()
            renderFilters()
            void loadHistory(false)
            void loadProjects()
          },
        }),
      )
    }
    if (state.onlyHere || state.project || state.category || state.family || state.account) {
      acts.push(
        el('button', {
          class: 'btn',
          type: 'button',
          text: STR.clearFilters,
          onclick: () => resetFilters(),
        }),
      )
    }
    if (emptyInfo.tools && hasQuery) {
      acts.push(
        el('button', {
          class: 'btn',
          type: 'button',
          text: STR.tryTools,
          onclick: () => {
            state.tools = true
            renderFilters()
            void startToolScan()
          },
        }),
      )
    }
    nodes.push(
      el(
        'div',
        { class: 'state-box' },
        el('div', { class: 'state-title', text: STR.noHistTitle }),
        el('div', { class: 'state-desc', text: emptyInfo.accounts ? STR.noAccountsDesc : STR.noHistDesc }),
        acts.length ? el('div', { class: 'state-actions' }, ...acts) : null,
      ),
    )
  } else {
    if (hasQuery && rows.length > 0) {
      nodes.push(
        el(
          'div',
          { class: 'sec-divider' },
          el('span', { text: STR.histHits }),
          el('span', { class: 'sb-count', text: String(h?.total ?? rows.length) }),
        ),
      )
    }
    if (groups?.length && by !== 'none') {
      const byKey = new Map()
      for (const r of rows) {
        const k = r.group || ''
        if (!byKey.has(k)) byKey.set(k, [])
        byKey.get(k).push(r)
      }
      const allLoaded = !hasMoreHistory()
      let lastLoaded = -1
      groups.forEach((g, idx) => {
        if (byKey.has(g.key)) lastLoaded = idx
      })
      const matchedKeys = new Set()
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i]
        const list = byKey.get(g.key) || []
        if (!list.length && !(g.collapsed && (allLoaded || i < lastLoaded))) continue
        matchedKeys.add(g.key)
        const open = !g.collapsed
        nodes.push(
          el(
            'button',
            {
              class: 'grp-head',
              type: 'button',
              title: by === 'project' ? g.key : undefined,
              'aria-expanded': String(open),
              onclick: () => toggleHistoryGroup(g.key, open),
            },
            el(
              'span',
              { class: 'grp-left' },
              el('span', { class: 'grp-chev' }, svgIcon('chevDown', 12)),
              el('span', { class: 'grp-title', text: groupLabel(by, g) }),
            ),
            el('span', { class: 'sb-count', text: String(g.sessions) }),
          ),
        )
        if (open) {
          for (const r of list) nodes.push(buildHistoryRow(r, words, by === 'project'))
        }
      }
      for (const r of rows) {
        if (!matchedKeys.has(r.group || '')) nodes.push(buildHistoryRow(r, words, false))
      }
    } else {
      for (const r of rows) nodes.push(buildHistoryRow(r, words, Boolean(effectiveProjectFilter())))
    }
  }

  if (state.toolScan && hasQuery) {
    const ts = state.toolScan
    const toolNodes = [
      el(
        'div',
        { class: 'tool-head' },
        el('span', {
          text: ts.finished ? STR.toolsDone(ts.hits.length) : STR.toolsScanning(ts.done, ts.total),
        }),
        !ts.finished
          ? el('button', {
              class: 'btn btn-sm',
              type: 'button',
              text: STR.stop,
              onclick: () => void stopToolScan(),
            })
          : null,
      ),
    ]
    for (const hit of ts.hits) toolNodes.push(buildHistoryRow(hit, words, false))
    nodes.push(el('div', { class: 'tool-box' }, ...toolNodes))
  }

  if (h && h.total > 0) {
    const tailKids = [el('span', { text: STR.shownOf(h.rows.length, h.total) })]
    if (hasMoreHistory()) {
      tailKids.push(
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          disabled: state.historyMore,
          text: state.historyMore ? '…' : STR.loadMore,
          onclick: () => void loadHistory(true),
        }),
      )
    } else if (state.since !== 'all') {
      tailKids.push(
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          text: STR.widenAll,
          onclick: () => {
            state.since = 'all'
            prefs.since = 'all'
            savePrefs()
            renderFilters()
            void loadHistory(false)
            void loadProjects()
          },
        }),
      )
    }
    nodes.push(el('div', { class: 'list-tail' }, ...tailKids))
  }

  els.listPane.replaceChildren(...nodes)
  els.listPane.scrollTop = scrollKeep
}

function toggleHistoryGroup(groupKey, isOpen) {
  const fold = activeCollapsedMap()
  if (isOpen) {
    const keys = Object.keys(fold)
    if (keys.length >= MAX_COLLAPSED) delete fold[keys[0]]
    fold[groupKey] = true
  } else {
    delete fold[groupKey]
  }
  savePrefs()
  void loadHistory(false)
}

function resetFilters() {
  state.family = ''
  state.account = ''
  state.project = ''
  state.category = ''
  state.onlyHere = false
  state.scripts = false
  state.tools = false
  state.since = '30d'
  prefs.onlyHere = false
  prefs.scripts = false
  prefs.since = '30d'
  savePrefs()
  void stopToolScan()
  renderFilters()
  renderProjectsPane()
  void loadHistory(false)
  void loadProjects()
}

function mdInlineNodes(text, findWords) {
  const out = []
  for (const part of mdInline(text)) {
    if (part.t === 'text') out.push(...highlightNodes(part.text, findWords))
    else if (part.t === 'code') out.push(el('code', null, ...highlightNodes(part.text, findWords)))
    else if (part.t === 'b') out.push(el('strong', null, ...mdInlineNodes(part.text, findWords)))
    else if (part.t === 'i') out.push(el('em', null, ...mdInlineNodes(part.text, findWords)))
    else if (part.t === 'a') {
      out.push(
        el('a', {
          text: part.text,
          title: part.href,
          onclick: (ev) => {
            ev.preventDefault()
            if (part.href && orca?.shell?.openExternal) void orca.shell.openExternal(part.href)
          },
        }),
      )
    }
  }
  return out
}

function mdBlockNodes(text, findWords) {
  return mdBlocks(text).map((b) => {
    if (b.type === 'code') {
      const copyBtn = el('button', {
        class: 'code-copy',
        type: 'button',
        text: STR.copyCode,
        onclick: () => {
          state.manualCopy = { title: b.lang || 'Code', text: b.text }
          if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(b.text).then(
              () => toast(STR.copied),
              () => openPopoverAt('manual', null),
            )
          } else {
            openPopoverAt('manual', null)
          }
        },
      })
      return el(
        'div',
        { class: 'code-wrap' },
        el('div', { class: 'code-bar' }, el('span', { text: b.lang || 'code' }), copyBtn),
        el('pre', null, el('code', null, ...highlightNodes(b.text, findWords))),
      )
    }
    if (b.type === 'h') return el('div', { class: 'msg-h' }, ...mdInlineNodes(b.text, findWords))
    if (b.type === 'hr') return el('hr')
    if (b.type === 'quote') return el('blockquote', null, ...mdInlineNodes(b.text, findWords))
    if (b.type === 'list') {
      return el(
        b.ordered ? 'ol' : 'ul',
        null,
        ...b.items.map((it) => el('li', null, ...mdInlineNodes(it, findWords))),
      )
    }
    if (b.type === 'table') {
      return el(
        'div',
        { class: 'md-table-wrap' },
        el(
          'table',
          { class: 'md-table' },
          el(
            'thead',
            null,
            el(
              'tr',
              null,
              ...b.head.map((c, i) =>
                el(
                  'th',
                  { style: b.align[i] ? { textAlign: b.align[i] } : null },
                  ...mdInlineNodes(c, findWords),
                ),
              ),
            ),
          ),
          el(
            'tbody',
            null,
            ...b.rows.map((r) =>
              el(
                'tr',
                null,
                ...r.map((c, i) =>
                  el(
                    'td',
                    { style: b.align[i] ? { textAlign: b.align[i] } : null },
                    ...mdInlineNodes(c, findWords),
                  ),
                ),
              ),
            ),
          ),
        ),
      )
    }
    return el('p', null, ...mdInlineNodes(b.text, findWords))
  })
}

function buildReaderPrimaryCta(rawSession, compact = false) {
  const s = rawSession._live ? rawSession : resolveHistoryRow(rawSession)
  const liveMatch = matchLiveSession(s)
  const openKind = s.openKind || liveMatch?.openKind
  const busy = state.busyKey === s.key || state.busyKey === `open:${s.sessionId}`
  if (openKind) {
    return el('button', {
      class: `btn btn-primary${compact ? ' btn-sm' : ''}`,
      type: 'button',
      disabled: busy,
      text: compact ? STR.jump : openKind === 'tab' ? STR.openOrcaTab : STR.openOrcaWs,
      onclick: () => void (s._live ? doOpenLive(liveMatch || s) : doOpenOrResumeHistory(rawSession)),
    })
  }
  if (canJumpTo(s)) {
    return el('button', {
      class: `btn btn-primary${compact ? ' btn-sm' : ''}`,
      type: 'button',
      disabled: busy,
      text: compact ? STR.jump : STR.openOrcaTab,
      onclick: () => void doOpenOrResumeHistory(rawSession),
    })
  }
  if (s.action === 'resume') {
    return el('button', {
      class: `btn btn-primary${compact ? ' btn-sm' : ''}`,
      type: 'button',
      disabled: busy,
      text: busy ? STR.opening : compact ? STR.resume : STR.openTerm,
      onclick: () => void doOpenOrResumeHistory(rawSession),
    })
  }
  return null
}

function renderReader(scrollToBottom = false) {
  els.body.classList.toggle('reader-open', state.readerOpen)
  root.classList.toggle('in-reader', state.readerOpen)

  if (state.readerLoading && !state.readerData) {
    els.readerPane.replaceChildren(
      el(
        'div',
        { style: { padding: '14px' } },
        el('div', { class: 'sk-line', style: { width: '70%', marginBottom: '10px' } }),
        el('div', { class: 'sk-line', style: { width: '92%', marginBottom: '8px' } }),
        el('div', { class: 'sk-line', style: { width: '80%' } }),
      ),
    )
    return
  }

  const d = state.readerData
  if (!d) {
    if (state.readerError) {
      els.readerPane.replaceChildren(
        el(
          'div',
          { class: 'err-card' },
          el('div', { class: 'err-title', text: STR.errLoad }),
          el('div', { class: 'err-desc', text: state.readerError }),
          el(
            'div',
            { style: { display: 'flex', gap: '6px' } },
            !isWide()
              ? el('button', {
                  class: 'btn',
                  type: 'button',
                  text: STR.back,
                  onclick: () => {
                    state.readerOpen = false
                    renderReader(false)
                  },
                })
              : null,
            state.readerTarget
              ? el('button', {
                  class: 'btn btn-primary',
                  type: 'button',
                  text: STR.retry,
                  onclick: () => void selectAndRead(state.readerTarget, state.readerOpen),
                })
              : null,
          ),
        ),
      )
      return
    }
    els.readerPane.replaceChildren(
      el(
        'div',
        { class: 'reader-empty' },
        el('div', { class: 'state-title', text: STR.emptyReaderTitle }),
        el('div', { class: 'state-desc', text: STR.emptyReaderDesc }),
      ),
    )
    return
  }

  const s = d.session._live ? d.session : resolveHistoryRow(d.session)
  const normFam = normalizeFamily(s.family, s.account || s.accountLabel)
  const findWords = (state.readerFindOpen ? state.readerFindText : state.query)
    .trim()
    .split(/\s+/)
    .filter(Boolean)

  const metaParts = [
    s.accountLabel || s.account
      ? el('span', { class: 's-meta-acct', text: s.accountLabel || s.account })
      : null,
    s.projectName || s.cwd ? el('span', { text: s.projectName || shortFolder(s.cwd) }) : null,
    s.branch ? el('span', { class: 's-branch', text: s.branch, title: s.branch }) : null,
    s.model ? el('span', { class: 's-branch', text: s.model, title: s.model }) : null,
    d.total ? el('span', { class: 's-meta-num', text: STR.msgs(d.total) }) : null,
    s.updatedAt ? el('span', { class: 's-meta-num', text: whenLabel(s.updatedAt) }) : null,
  ].filter(Boolean)

  const head = el(
    'div',
    { class: 'reader-head' },
    el(
      'div',
      { class: 'reader-head-row' },
      el(
        'button',
        {
          class: 'reader-back',
          type: 'button',
          onclick: () => {
            state.readerOpen = false
            renderReader(false)
            els.listPane.scrollTop = state.listScrollTop
          },
        },
        svgIcon('back', 12),
        STR.back,
      ),
      familyBadge(normFam, s.account || s.accountLabel),
      el('span', { class: 'reader-title', title: s.title, text: s.title }),
      !s._sleeping
        ? el(
            'button',
            {
              class: `ic-btn${state.readerFindOpen ? ' active' : ''}`,
              type: 'button',
              title: 'Find (⌘F)',
              'aria-label': 'Find in conversation',
              onclick: () => {
                state.readerFindOpen = !state.readerFindOpen
                renderReader(false)
                if (state.readerFindOpen) els.readerPane.querySelector('.reader-find input')?.focus()
              },
            },
            svgIcon('search', 13),
          )
        : null,
    ),
    el('div', { class: 'reader-meta' }, ...metaParts),
  )

  if (s._sleeping) {
    const primary = buildReaderPrimaryCta(s, false)
    const copyKind = 'live'
    const copied = state.copiedKey === `${copyKind}:${s.sessionId}`
    els.readerPane.replaceChildren(
      head,
      el(
        'div',
        { class: 'reader-empty' },
        el('div', { class: 'state-title', text: s.title }),
        el('div', { class: 'state-desc', text: STR.sleepingPreviewDesc }),
        el(
          'div',
          { class: 'state-actions' },
          primary,
          el('button', {
            class: 'btn btn-copy-locked',
            type: 'button',
            text: copied ? STR.copied : STR.copyAi,
            onclick: () => void doCopy('live', s, 'reference'),
          }),
        ),
      ),
    )
    return
  }

  const folded = foldToolCalls(d.messages || [])

  const findInput = el('input', {
    placeholder: STR.findPh,
    value: state.readerFindText,
    oninput: (ev) => {
      state.readerFindText = ev.target.value
      const pos = ev.target.selectionStart
      renderReader(false)
      const inp = els.readerPane.querySelector('.reader-find input')
      if (inp) {
        inp.focus()
        inp.setSelectionRange(pos, pos)
      }
    },
  })
  const findBar = el(
    'div',
    { class: 'reader-find', hidden: !state.readerFindOpen },
    findInput,
    el('button', {
      class: 'btn btn-sm',
      type: 'button',
      text: STR.close,
      onclick: () => {
        state.readerFindOpen = false
        state.readerFindText = ''
        renderReader(false)
      },
    }),
  )

  const msgNodes = []
  if (d.before !== undefined) {
    msgNodes.push(
      el('button', {
        class: 'load-earlier',
        type: 'button',
        disabled: state.readerLoading,
        text: state.readerLoading ? '…' : STR.loadEarlier,
        onclick: () => void loadEarlierMessages(),
      }),
    )
  } else {
    msgNodes.push(
      el('div', {
        style: { textAlign: 'center', fontSize: '11px', color: 'var(--sb-subtle-fg)' },
        text: STR.firstShown,
      }),
    )
  }

  for (const m of folded) {
    if (m.role === 'tools') {
      const tkey = `${s.key}:${m.n}`
      const exp = Boolean(state.readerExpandedTools[tkey])
      const cleanTools = m.tools.filter((x) => typeof x === 'string' && x.trim())
      const unique = [...new Set(cleanTools)]
      const summary = unique.length ? unique.slice(0, 5).join(', ') + (unique.length > 5 ? ', …' : '') : ''
      msgNodes.push(
        el(
          'div',
          {
            class: 'tools-fold',
            onclick: () => {
              state.readerExpandedTools[tkey] = !exp
              renderReader(false)
            },
          },
          el('div', { text: `${exp ? '▾' : '▸'} ${STR.toolsRun(m.tools.length, summary)}` }),
          exp && cleanTools.length
            ? el(
                'div',
                { class: 'tools-fold-detail' },
                ...cleanTools.map((t) => el('div', { text: `$ ${t}` })),
              )
            : null,
        ),
      )
      continue
    }

    let preambleBlock = null
    let rawBody = m.text
    if (m.role === 'user') {
      const split = splitOrchestrationPreamble(m.text)
      if (split.preamble) {
        const openPre = Boolean(state.readerOpenPreambles[m.n])
        preambleBlock = el(
          'div',
          { class: 'preamble-box' },
          el(
            'button',
            {
              class: 'preamble-toggle',
              type: 'button',
              onclick: () => {
                const prev = els.readerPane.querySelector('.reader-msgs')?.scrollTop || 0
                state.readerOpenPreambles[m.n] = !openPre
                renderReader(false)
                const cur = els.readerPane.querySelector('.reader-msgs')
                if (cur) cur.scrollTop = prev
              },
            },
            el('span', { text: `${openPre ? '▾' : '▸'} ${STR.preambleLabel}` }),
            el('span', { text: openPre ? STR.preambleHide : STR.preambleShow }),
          ),
          openPre ? el('div', { class: 'preamble-body', text: split.preamble }) : null,
        )
        rawBody = split.body
      }
    }

    const long = rawBody.length > READER_CLIP && !state.readerOpenMsgs[m.n]
    const shownText = long ? `${rawBody.slice(0, READER_CLIP)}…` : rawBody
    if (!shownText && !preambleBlock) continue
    msgNodes.push(
      el(
        'div',
        { class: `msg ${m.role === 'user' ? 'user' : 'assistant'}` },
        el(
          'div',
          { class: 'msg-who' },
          el('b', { text: m.role === 'user' ? STR.you : FAMILY_NAMES[normFam] || 'AI' }),
          m.at ? el('span', { class: 's-meta-num', text: whenLabel(m.at) }) : null,
        ),
        preambleBlock,
        shownText
          ? m.role === 'user'
            ? el('div', null, ...highlightNodes(shownText, findWords))
            : el('div', null, ...mdBlockNodes(shownText, findWords))
          : null,
        long
          ? el('button', {
              class: 'btn btn-sm',
              type: 'button',
              style: { marginTop: '6px' },
              text: STR.showAll,
              onclick: () => {
                const prev = els.readerPane.querySelector('.reader-msgs')?.scrollTop || 0
                state.readerOpenMsgs[m.n] = true
                renderReader(false)
                const cur = els.readerPane.querySelector('.reader-msgs')
                if (cur) cur.scrollTop = prev
              },
            })
          : null,
      ),
    )
  }

  const msgsBox = el('div', { class: 'reader-msgs', tabindex: '0' }, ...msgNodes)
  const busy = state.busyKey === s.key || state.busyKey === `open:${s.sessionId}`
  const primary = buildReaderPrimaryCta(s, false)
  const chatBtn =
    normFam === 'agy' && !s.live && !s._live
      ? el('button', {
          class: 'btn',
          type: 'button',
          disabled: busy,
          text: STR.openChat,
          onclick: () => void doOpenOrResumeHistory(s, 'chat'),
        })
      : null

  const copyKind = s._live && !s.action ? 'live' : 'history'
  const copiedRef = state.copiedKey === `${copyKind}:${copyKind === 'live' ? s.sessionId : s.key}`

  const foot = el(
    'div',
    { class: 'reader-foot' },
    el('span', { class: 'foot-note', text: STR.readOnly }),
    el(
      'div',
      { class: 'foot-btns' },
      el('button', {
        class: 'btn btn-copy-locked',
        type: 'button',
        text: copiedRef ? STR.copied : STR.copyAi,
        onclick: () => void doCopy(copyKind, s, 'reference'),
      }),
      copyKind === 'history'
        ? el('button', {
            class: 'btn',
            type: 'button',
            text: STR.copyCmd,
            onclick: () => void doCopy('history', s, 'continue'),
          })
        : null,
      chatBtn,
      primary,
    ),
  )

  const prevScroll = els.readerPane.querySelector('.reader-msgs')?.scrollTop || 0
  els.readerPane.replaceChildren(head, findBar, msgsBox, foot)
  if (scrollToBottom) msgsBox.scrollTop = msgsBox.scrollHeight
  else msgsBox.scrollTop = prevScroll
}

function closePopover(immediate = false, restoreFocus = false) {
  if (!state.openPopover && els.popover.hidden) return
  const prevAnchor = state.popoverAnchor
  state.openPopover = null
  state.popoverAnchor = null
  state.menuFocusIdx = -1
  state.filterAcctOpen = false
  state.agyLaunchError = ''
  state.agyCmdCopied = false
  state.menuRow = null
  state.sendTarget = null
  state.restartTarget = null
  els.btnSince?.setAttribute('aria-expanded', 'false')
  els.btnGroup?.setAttribute('aria-expanded', 'false')
  els.agyPill?.setAttribute('aria-expanded', 'false')
  clearTimeout(popoverHideTimer)
  els.popover.classList.remove('open')
  const finish = () => {
    if (state.openPopover) return
    els.popover.hidden = true
    els.popover.classList.remove('pop-menu', 'pop-agy')
    els.popover.removeAttribute('role')
    els.popover.replaceChildren()
    if (state.pendingRedraw) renderList(true)
  }
  if (immediate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    finish()
  } else {
    popoverHideTimer = setTimeout(finish, POPOVER_EXIT_MS)
  }
  if (restoreFocus && prevAnchor && typeof prevAnchor.focus === 'function') prevAnchor.focus()
}

function togglePopover(kind, anchor) {
  if (state.openPopover === kind) {
    closePopover()
    return
  }
  openPopoverAt(kind, anchor)
}

function openRowMenu(item, anchor) {
  state.menuRow = item
  openPopoverAt('menu', anchor)
}

function openPopoverAt(kind, anchor) {
  clearTimeout(popoverHideTimer)
  state.openPopover = kind
  state.popoverAnchor = anchor || null
  state.menuFocusIdx = -1
  if (kind !== 'filter') state.filterAcctOpen = false
  if (kind === 'agy') {
    state.agyLaunchError = ''
    state.agyCmdCopied = false
  }
  els.btnSince?.setAttribute('aria-expanded', String(kind === 'since'))
  els.btnGroup?.setAttribute('aria-expanded', String(kind === 'group'))
  els.agyPill?.setAttribute('aria-expanded', String(kind === 'agy'))

  const isSelectMenu = kind === 'since' || kind === 'group'
  const isAgy = kind === 'agy'
  els.popover.classList.toggle('pop-menu', isSelectMenu)
  els.popover.classList.toggle('pop-agy', isAgy)
  if (isSelectMenu) els.popover.setAttribute('role', 'listbox')
  else if (isAgy) els.popover.setAttribute('role', 'dialog')
  else els.popover.removeAttribute('role')

  const pRect = root.getBoundingClientRect()
  const width = isSelectMenu ? 172 : isAgy ? 314 : kind === 'menu' ? 206 : 270
  let top = 44
  let origin = isSelectMenu ? 'top left' : 'top right'

  if (isSelectMenu && anchor && typeof anchor.getBoundingClientRect === 'function') {
    const aRect = anchor.getBoundingClientRect()
    const below = aRect.bottom - pRect.top + 5
    const menuH = 176
    if (pRect.height - below < menuH && aRect.top - pRect.top > menuH) {
      top = Math.max(42, aRect.top - pRect.top - menuH)
      origin = 'bottom left'
    } else {
      top = Math.min(below, Math.max(42, pRect.height - menuH))
      origin = 'top left'
    }
    const maxW = Math.min(width, Math.max(140, pRect.width - 16))
    const left = Math.max(8, Math.min(aRect.left - pRect.left, pRect.width - maxW - 8))
    els.popover.style.left = `${Math.round(left)}px`
    els.popover.style.right = 'auto'
    els.popover.style.width = `${Math.round(maxW)}px`
  } else {
    const clampedW = Math.min(width, Math.max(180, pRect.width - 16))
    let right = 8
    if (anchor && typeof anchor.getBoundingClientRect === 'function') {
      const aRect = anchor.getBoundingClientRect()
      const below = aRect.bottom - pRect.top + 5
      const spaceBelow = pRect.height - below
      const estH = isAgy ? 220 : 180
      if (!isAgy && spaceBelow < estH && aRect.top - pRect.top > estH) {
        top = Math.max(42, aRect.top - pRect.top - estH)
        origin = 'bottom right'
      } else {
        top = isAgy ? Math.max(42, below) : Math.min(below, Math.max(42, pRect.height - estH))
        origin = 'top right'
      }
      if (isAgy) {
        const desiredRight = pRect.right - aRect.right
        right = Math.max(8, Math.min(Math.max(8, pRect.width - clampedW - 8), desiredRight))
      } else {
        right = Math.max(8, Math.min(pRect.width - clampedW - 8, pRect.right - aRect.right))
        if (aRect.left - pRect.left < pRect.width * 0.4) {
          origin = origin.replace('right', 'left')
        }
      }
    }
    els.popover.style.left = 'auto'
    els.popover.style.right = `${Math.round(Math.max(8, right))}px`
    els.popover.style.width = `${Math.round(clampedW)}px`
  }

  els.popover.style.top = `${Math.round(top)}px`
  els.popover.style.transformOrigin = origin
  els.popover.hidden = false
  renderPopover()
  if (isAgy) {
    const kbBox = els.popover.querySelector('.agy-kb-box')
    kbBox?.focus({ preventScroll: true })
  }
  // WHY: force frame separation so CSS opacity/scale entrance runs smoothly and can be interrupted cleanly (ADR-0129).
  requestAnimationFrame(() => {
    if (state.openPopover === kind) els.popover.classList.add('open')
  })
}

function renderSelectMenu(opts, currentValue, onPick) {
  if (state.menuFocusIdx < 0 || state.menuFocusIdx >= opts.length) {
    state.menuFocusIdx = Math.max(
      0,
      opts.findIndex((o) => o.value === currentValue),
    )
  }
  els.popover.replaceChildren(
    ...opts.map((o, i) => {
      const active = o.value === currentValue
      const kb = i === state.menuFocusIdx
      return el(
        'button',
        {
          class: `pop-opt${active ? ' active' : ''}${kb ? ' kb-focus' : ''}`,
          type: 'button',
          role: 'option',
          'aria-selected': String(active),
          'data-opt-idx': String(i),
          onmouseenter: () => {
            state.menuFocusIdx = i
            syncPopoverOptionFocus()
          },
          onclick: () => {
            onPick(o.value)
            closePopover(false, true)
          },
        },
        el('span', { text: o.label }),
        active ? el('span', { class: 'pop-check', 'aria-hidden': 'true' }, svgIcon('check', 12)) : null,
      )
    }),
  )
}

function syncPopoverOptionFocus() {
  for (const node of els.popover.querySelectorAll('.pop-opt[data-opt-idx], .agy-row[data-agy-idx]')) {
    const idx = Number(node.getAttribute('data-opt-idx') ?? node.getAttribute('data-agy-idx'))
    node.classList.toggle('kb-focus', idx === state.menuFocusIdx)
    if (idx === state.menuFocusIdx) node.scrollIntoView({ block: 'nearest' })
  }
}

async function selectAgyDefault(value, label, keepOpen = false) {
  const seq = ++agyTargetSeq
  const res = await orca.plugin.request('orca.setTarget', { value }).catch((err) => ({
    ok: false,
    error: err instanceof Error ? err.message : 'Failed to update default account.',
  }))
  if (seq !== agyTargetSeq) return
  if (!res?.ok) {
    toast(res?.error || 'Failed to update default account.')
    return
  }
  toast(STR.agySwitchedDefault(label))
  if (!keepOpen) closePopover(false, true)
}

async function launchAgyOnce(accountValue, fallbackLabel) {
  if (state.agyLaunchingKey) return
  state.agyLaunchingKey = accountValue
  state.agyLaunchError = ''
  if (state.openPopover === 'agy') renderPopover()
  try {
    const res = await orca.plugin.request('orca.launchChat', {
      account: accountValue,
      ...(state.snapshot.workspacePath ? { cwd: state.snapshot.workspacePath } : {}),
      ...(state.snapshot.workspaceName ? { workspaceName: state.snapshot.workspaceName } : {}),
    })
    if (!res?.ok) {
      state.agyLaunchError = res?.detail || res?.error || 'Could not open Antigravity Chat in Orca.'
      if (state.openPopover === 'agy') renderPopover()
      else toast(state.agyLaunchError)
      return
    }
    const oc = state.snapshot.orcaChat
    const label = res.accountLabel || fallbackLabel || accountValue
    const single = (oc?.agyAccountCount || 0) === 1
    const msg = single
      ? STR.agyLaunchedSingle(label)
      : res.defaultMode === 'pinned'
        ? STR.agyLaunchedPinned(label, res.defaultLabel || oc?.target?.resolvedLabel || label)
        : STR.agyLaunchedAuto(label)
    closePopover(false, true)
    toast(msg)
  } catch (err) {
    state.agyLaunchError = err instanceof Error ? err.message : 'Could not open Antigravity Chat in Orca.'
    if (state.openPopover === 'agy') renderPopover()
    else toast(state.agyLaunchError)
  } finally {
    state.agyLaunchingKey = null
    if (state.openPopover === 'agy') renderPopover()
  }
}

async function refreshAgyQuota() {
  if (state.agyQuotaRefreshing) return
  state.agyQuotaRefreshing = true
  if (state.openPopover === 'agy') renderPopover()
  try {
    const res = await orca.plugin.request('orca.refreshQuota')
    if (!res?.ok) {
      toast(res?.error || 'Could not refresh Antigravity quota.')
      return
    }
    if (res.orcaChat) {
      state.snapshot.orcaChat = res.orcaChat
      renderHeader()
    }
    toast(res.cooledDown ? STR.agyCooledDown : STR.agyRefreshed)
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Could not refresh Antigravity quota.')
  } finally {
    state.agyQuotaRefreshing = false
    if (state.openPopover === 'agy') renderPopover()
  }
}

function openAgyPickerFromBar() {
  const oc = state.snapshot.orcaChat
  if (!oc?.supported || (oc.agyAccountCount || 0) < 1) {
    state.pendingOpenAgyPicker = true
    return
  }
  state.pendingOpenAgyPicker = false
  if (state.openPopover === 'agy') {
    els.popover.querySelector('.agy-kb-box')?.focus({ preventScroll: true })
    return
  }
  openPopoverAt('agy', els.agyPill)
}

function renderAgyPopover() {
  const oc = state.snapshot.orcaChat
  const info = analyzeOrcaChat(oc)
  const curVal = info.single
    ? info.accounts[0]?.value || ''
    : info.mode === 'pinned'
      ? oc?.target?.value
      : 'auto'

  const kbItems = []
  if (!info.single) kbItems.push({ kind: 'auto', value: 'auto', label: STR.agyAuto, canLaunch: !info.issue })
  for (const o of info.accounts) {
    const unusable = info.isUnusable(o)
    if (!unusable) {
      kbItems.push({
        kind: 'account',
        value: o.ref || o.value,
        label: o.label,
        canLaunch: !unusable && !info.isLimited(o) && !info.issue,
      })
    }
  }

  if (state.menuFocusIdx < 0 || state.menuFocusIdx >= kbItems.length) {
    const activeIdx = kbItems.findIndex((it) => it.value === curVal)
    state.menuFocusIdx = activeIdx >= 0 ? activeIdx : kbItems.length ? 0 : -1
  }

  const head = el(
    'div',
    { class: 'agy-head' },
    el('span', { class: 'agy-head-title', text: STR.agyHead }),
    info.issue
      ? el('span', { class: `agy-alert-pill ${info.issue.severity}`, text: info.issue.badge })
      : null,
  )

  const banners = []
  if (info.issue) {
    const copyCmd = info.issue.cmd
    banners.push(
      el(
        'div',
        { class: `agy-banner ${info.issue.severity}` },
        el('div', { class: 'agy-banner-msg', text: info.issue.msg }),
        copyCmd
          ? el('button', {
              class: 'btn btn-sm btn-copy-locked agy-banner-btn',
              type: 'button',
              text: state.agyCmdCopied ? STR.copied : STR.copySetup,
              onclick: async (ev) => {
                ev.stopPropagation()
                let copied = false
                try {
                  await navigator.clipboard?.writeText(copyCmd)
                  copied = true
                } catch {}
                if (copied) {
                  state.agyCmdCopied = true
                  renderPopover()
                  setTimeout(() => {
                    if (state.agyCmdCopied) {
                      state.agyCmdCopied = false
                      if (state.openPopover === 'agy') renderPopover()
                    }
                  }, 1400)
                } else {
                  state.manualCopy = { title: info.issue.msg, text: copyCmd }
                  openPopoverAt('manual', null)
                }
              },
            })
          : null,
      ),
    )
  } else if (info.pinnedLow && info.activeOpt) {
    const pct =
      typeof info.activeOpt.remainingPercent === 'number' && Number.isFinite(info.activeOpt.remainingPercent)
        ? Math.round(info.activeOpt.remainingPercent)
        : null
    const lowMsg = info.isLimited(info.activeOpt)
      ? STR.agyPinnedLimitedMsg(info.activeOpt.label)
      : STR.agyPinnedLowMsg(info.activeOpt.label, pct)
    banners.push(
      el(
        'div',
        { class: 'agy-banner warn' },
        el('div', { class: 'agy-banner-msg', text: lowMsg }),
        el('button', {
          class: 'btn btn-sm agy-banner-btn',
          type: 'button',
          text: STR.agySwitchAuto,
          onclick: (ev) => {
            ev.stopPropagation()
            void selectAgyDefault('auto', STR.agyAuto, true)
          },
        }),
      ),
    )
  }

  if (state.agyLaunchError) {
    banners.push(
      el(
        'div',
        { class: 'agy-banner danger agy-err-banner', role: 'alert' },
        el('div', { class: 'agy-banner-msg', text: state.agyLaunchError }),
        el(
          'button',
          {
            class: 'agy-banner-close',
            type: 'button',
            'aria-label': STR.close,
            onclick: (ev) => {
              ev.stopPropagation()
              state.agyLaunchError = ''
              renderPopover()
            },
          },
          svgIcon('clear', 12),
        ),
      ),
    )
  }

  let kbCursor = 0
  let autoRow = null
  if (!info.single) {
    const idx = kbCursor++
    const active = info.mode === 'auto'
    const kb = idx === state.menuFocusIdx
    const launching = state.agyLaunchingKey === 'auto'
    const canLaunchAuto = Boolean(
      info.autoTargetOpt && !info.isUnusable(info.autoTargetOpt) && !info.isLimited(info.autoTargetOpt),
    )
    const autoSub = STR.agyAutoSub(info.autoTargetOpt?.label || oc?.target?.resolvedLabel || '')
    autoRow = el(
      'div',
      {
        class: `agy-row agy-auto-row${active ? ' active' : ''}${kb ? ' kb-focus' : ''}`,
        role: 'option',
        'aria-selected': String(active),
        'data-agy-idx': String(idx),
        'data-agy-val': 'auto',
        'data-agy-label': STR.agyAuto,
        onmouseenter: () => {
          state.menuFocusIdx = idx
          syncPopoverOptionFocus()
        },
        onclick: () => void selectAgyDefault('auto', STR.agyAuto),
      },
      el(
        'div',
        { class: 'agy-row-main' },
        el('span', { class: 'agy-name', text: STR.agyAuto }),
        el('span', { class: 'agy-auto-sub', text: autoSub }),
      ),
      el(
        'div',
        { class: 'agy-row-ops' },
        el(
          'span',
          { class: 'agy-check-slot', 'aria-hidden': 'true' },
          active ? svgIcon('check', 12.5) : null,
        ),
        el(
          'button',
          {
            class: `agy-plus-btn${launching ? ' spinning' : ''}`,
            type: 'button',
            disabled: Boolean(state.agyLaunchingKey) || !canLaunchAuto,
            title: STR.agyLaunchAutoTip,
            'aria-label': STR.agyLaunchAutoTip,
            onclick: (ev) => {
              ev.stopPropagation()
              void launchAgyOnce('auto', info.autoTargetOpt?.label || STR.agyAuto)
            },
          },
          svgIcon(launching ? 'loader' : 'plus', 13),
        ),
      ),
    )
  }

  const accountNodes = info.accounts.map((o) => {
    const val = o.ref || o.value
    const unusable = info.isUnusable(o)
    const limited = info.isLimited(o)
    const low = info.isLow(o)
    const idx = unusable ? -1 : kbCursor++
    const active = info.single ? true : info.mode === 'pinned' && (o.value === curVal || o.ref === curVal)
    const kb = idx >= 0 && idx === state.menuFocusIdx
    const pct =
      typeof o.remainingPercent === 'number' && Number.isFinite(o.remainingPercent)
        ? Math.max(0, Math.min(100, Math.round(o.remainingPercent)))
        : null
    const resetDur = formatResetDuration(o.resetsAt)
    const resetText = resetDur ? STR.agyResetsIn(resetDur) : ''
    const showInlineReset = Boolean(resetText && (low || limited) && !unusable)
    const stateWord =
      o.disabled || o.state === 'disabled'
        ? STR.agyStateDis
        : o.state === 'signed-out'
          ? STR.agyStateOut
          : limited && pct === null
            ? STR.agyStateLim
            : ''
    const barTone = limited || pct === 0 ? 'danger' : low ? 'warn' : 'ok'
    const launching = state.agyLaunchingKey === val
    const canLaunch = !unusable && !limited
    const rowTitleParts = [o.label]
    if (pct !== null) rowTitleParts.push(`${pct}%`)
    if (stateWord) rowTitleParts.push(stateWord)
    if (resetText) rowTitleParts.push(resetText)

    return el(
      'div',
      {
        class: `agy-row${active ? ' active' : ''}${kb ? ' kb-focus' : ''}${unusable ? ' is-disabled' : ''}${limited && !unusable ? ' is-limited' : ''}`,
        role: 'option',
        'aria-selected': String(active),
        'aria-disabled': unusable ? 'true' : null,
        'data-agy-idx': idx >= 0 ? String(idx) : null,
        'data-agy-val': val,
        'data-agy-label': o.label,
        title: rowTitleParts.join(' '),
        onmouseenter: () => {
          if (idx >= 0) {
            state.menuFocusIdx = idx
            syncPopoverOptionFocus()
          }
        },
        onclick: () => {
          if (unusable || info.single) return
          void selectAgyDefault(val, o.label)
        },
      },
      el(
        'div',
        { class: 'agy-row-main' },
        el('span', { class: 'agy-name', text: o.label }),
        o.autoPicked && !info.single ? el('span', { class: 'agy-next-tag', text: STR.agyNext }) : null,
      ),
      el(
        'div',
        { class: 'agy-row-data' },
        showInlineReset
          ? el('span', { class: `agy-reset${limited ? ' danger' : ''}`, text: resetText })
          : null,
        stateWord
          ? el('span', { class: 'agy-state-word', text: stateWord })
          : [
              pct !== null
                ? el(
                    'span',
                    { class: 'agy-bar', 'aria-hidden': 'true' },
                    el('span', { class: `agy-bar-fill ${barTone}`, style: { width: `${pct}%` } }),
                  )
                : el('span', { class: 'agy-bar is-empty', 'aria-hidden': 'true' }),
              el('span', {
                class: `agy-pct${limited || pct === 0 ? ' danger' : low ? ' warn' : ''}`,
                text: pct !== null ? `${pct}%` : '—',
              }),
            ],
      ),
      el(
        'div',
        { class: 'agy-row-ops' },
        el(
          'span',
          { class: 'agy-check-slot', 'aria-hidden': 'true' },
          active ? svgIcon('check', 12.5) : null,
        ),
        el(
          'button',
          {
            class: `agy-plus-btn${launching ? ' spinning' : ''}`,
            type: 'button',
            disabled: Boolean(state.agyLaunchingKey) || !canLaunch,
            title: STR.agyLaunchOnceTip(o.label),
            'aria-label': STR.agyLaunchOnceTip(o.label),
            onclick: (ev) => {
              ev.stopPropagation()
              void launchAgyOnce(val, o.label)
            },
          },
          svgIcon(launching ? 'loader' : 'plus', 13),
        ),
      ),
    )
  })

  const chk = el('input', {
    class: 'sb-switch-input',
    type: 'checkbox',
    checked: Boolean(oc?.autoTag),
    onchange: async () => {
      const res = await orca.plugin.request('orca.setAutoTag', { enabled: chk.checked })
      if (!res?.ok) {
        chk.checked = !chk.checked
        toast(res?.error || 'Failed to update auto-tag.')
      }
    },
  })

  const foot = el(
    'div',
    { class: 'agy-foot' },
    el(
      'div',
      { class: 'agy-foot-left' },
      el('span', { class: 'agy-updated', text: quotaUpdatedLabel(oc?.quotaUpdatedAt) }),
      el(
        'button',
        {
          class: `agy-foot-btn${state.agyQuotaRefreshing ? ' spinning' : ''}`,
          type: 'button',
          disabled: state.agyQuotaRefreshing,
          title: STR.agyRefreshTip,
          'aria-label': STR.agyRefreshTip,
          onclick: (ev) => {
            ev.stopPropagation()
            void refreshAgyQuota()
          },
        },
        svgIcon('refresh', 12.5),
      ),
    ),
    el(
      'button',
      {
        class: `agy-foot-btn${state.agySettingsOpen ? ' active' : ''}`,
        type: 'button',
        title: STR.agySettingsTip,
        'aria-label': STR.agySettingsTip,
        'aria-expanded': String(state.agySettingsOpen),
        onclick: (ev) => {
          ev.stopPropagation()
          state.agySettingsOpen = !state.agySettingsOpen
          const wrap = els.popover.querySelector('.agy-settings-wrap')
          if (wrap) {
            wrap.classList.toggle('open', state.agySettingsOpen)
            ev.currentTarget.classList.toggle('active', state.agySettingsOpen)
            ev.currentTarget.setAttribute('aria-expanded', String(state.agySettingsOpen))
          } else {
            renderPopover()
          }
        },
      },
      svgIcon('settings', 13),
    ),
  )

  const settingsWrap = el(
    'div',
    { class: `agy-settings-wrap${state.agySettingsOpen ? ' open' : ''}` },
    el(
      'div',
      { class: 'agy-settings-inner' },
      el(
        'label',
        { class: 'agy-setting-row' },
        el('span', { class: 'agy-setting-label', text: STR.agyAutoTag }),
        el('span', { class: 'sb-switch' }, chk, el('span', { class: 'sb-switch-track' })),
      ),
    ),
  )

  const kbBox = el(
    'div',
    { class: 'agy-kb-box', tabindex: '-1', role: 'listbox', 'aria-label': STR.agyHead },
    autoRow,
    autoRow ? el('div', { class: 'agy-sep' }) : null,
    el('div', { class: 'agy-list' }, ...accountNodes),
  )

  els.popover.replaceChildren(
    head,
    ...banners,
    kbBox,
    el('div', { class: 'agy-hint', text: STR.agyHint }),
    el('div', { class: 'agy-sep' }),
    foot,
    settingsWrap,
  )
}

function renderPopover() {
  const kind = state.openPopover
  if (!kind) return

  if (kind === 'since') {
    renderSelectMenu(sinceOptions(), state.since, selectSinceValue)
    return
  }

  if (kind === 'group') {
    const activeGroup = state.groupBy === 'category' && !state.projectCategories ? 'project' : state.groupBy
    renderSelectMenu(groupOptions(), activeGroup, selectGroupValue)
    return
  }

  if (kind === 'agy') {
    renderAgyPopover()
    return
  }

  if (kind === 'filter') {
    const families = state.meta.families.length
      ? state.meta.families
      : Object.entries(FAMILY_NAMES).map(([id, title]) => ({ id, title }))
    const famChips = [
      el('button', {
        class: `f-chip${!state.family ? ' on' : ''}`,
        type: 'button',
        text: STR.allAi,
        onclick: () => {
          state.family = ''
          state.account = ''
          renderFilters()
          renderPopover()
          void loadHistory(false)
          void loadProjects()
        },
      }),
      ...families.map((f) =>
        el(
          'button',
          {
            class: `f-chip${state.family === f.id ? ' on' : ''}`,
            type: 'button',
            onclick: () => {
              state.family = state.family === f.id ? '' : f.id
              state.account = ''
              renderFilters()
              renderPopover()
              void loadHistory(false)
              void loadProjects()
            },
          },
          familyBadge(f.id),
          f.title,
        ),
      ),
    ]
    const accts = state.meta.accounts.filter((a) => !state.family || a.family === state.family)
    const acctOptions = [
      { value: '', label: STR.allAccounts },
      ...accts.map((a) => ({ value: a.ref, label: a.label === a.ref ? a.ref : `${a.label} (${a.ref})` })),
    ]
    const curAcct = acctOptions.find((o) => o.value === state.account) || acctOptions[0]
    const acctBtn = el(
      'button',
      {
        class: 'f-chip f-menu-btn f-menu-block',
        type: 'button',
        'aria-haspopup': 'listbox',
        'aria-expanded': String(state.filterAcctOpen),
        onclick: () => {
          state.filterAcctOpen = !state.filterAcctOpen
          state.menuFocusIdx = state.filterAcctOpen
            ? Math.max(
                0,
                acctOptions.findIndex((o) => o.value === state.account),
              )
            : -1
          renderPopover()
        },
      },
      el('span', { class: 'f-menu-label', text: curAcct.label }),
      el('span', { class: 'f-menu-chev', 'aria-hidden': 'true' }, svgIcon('chevDown', 12)),
    )
    const acctList = state.filterAcctOpen
      ? el(
          'div',
          { class: 'pop-inline-list', role: 'listbox', 'aria-label': STR.account },
          ...acctOptions.map((o, i) => {
            const active = o.value === state.account
            const kb = i === state.menuFocusIdx
            return el(
              'button',
              {
                class: `pop-opt${active ? ' active' : ''}${kb ? ' kb-focus' : ''}`,
                type: 'button',
                role: 'option',
                'aria-selected': String(active),
                'data-opt-idx': String(i),
                onmouseenter: () => {
                  state.menuFocusIdx = i
                  syncPopoverOptionFocus()
                },
                onclick: () => {
                  state.account = o.value
                  state.filterAcctOpen = false
                  state.menuFocusIdx = -1
                  renderFilters()
                  renderPopover()
                  void loadHistory(false)
                  void loadProjects()
                },
              },
              el('span', { text: o.label }),
              active ? el('span', { class: 'pop-check', 'aria-hidden': 'true' }, svgIcon('check', 12)) : null,
            )
          }),
        )
      : null

    const chkTools = el('input', {
      type: 'checkbox',
      checked: state.tools,
      onchange: () => {
        state.tools = chkTools.checked
        renderFilters()
        if (state.tools && state.query.trim()) void startToolScan()
        else void stopToolScan()
      },
    })
    const chkScripts = el('input', {
      type: 'checkbox',
      checked: state.scripts,
      onchange: () => {
        state.scripts = chkScripts.checked
        prefs.scripts = state.scripts
        savePrefs()
        renderFilters()
        void loadHistory(false)
        void loadProjects()
      },
    })
    const srcs = state.history?.sources || []
    const srcSessions = srcs.reduce((n, x) => n + (Number(x.sessions) || 0), 0)

    els.popover.replaceChildren(
      el(
        'div',
        { class: 'pop-h' },
        el('span', { text: STR.advFilter }),
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          text: STR.reset,
          onclick: () => {
            resetFilters()
            closePopover()
          },
        }),
      ),
      el('div', { class: 'pop-sub', text: 'AI' }),
      el('div', { class: 'pop-chips' }, ...famChips),
      accts.length > 1 ? el('div', { class: 'pop-sep' }) : null,
      accts.length > 1 ? el('div', { class: 'pop-sub', text: STR.account }) : null,
      accts.length > 1 ? acctBtn : null,
      accts.length > 1 ? acctList : null,
      el('div', { class: 'pop-sep' }),
      el(
        'label',
        { class: 'pop-row', style: { cursor: 'pointer' } },
        el('span', { text: STR.toolsOpt }),
        chkTools,
      ),
      el(
        'label',
        { class: 'pop-row', style: { cursor: 'pointer' } },
        el('span', { text: STR.scriptsOpt }),
        chkScripts,
      ),
      el('div', { class: 'pop-sep' }),
      el(
        'div',
        { class: 'pop-row' },
        el('span', { class: 'pop-sub', text: srcs.length ? STR.sourcesSum(srcs.length, srcSessions) : '' }),
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          text: STR.rebuild,
          onclick: async () => {
            closePopover()
            const res = await orca.plugin.request('history.index.clear')
            if (res?.ok) {
              toast(STR.rebuilding)
              void loadHistory(false)
            } else {
              toast(res?.error || 'Could not rebuild index.')
            }
          },
        }),
      ),
    )
    return
  }

  if (kind === 'menu' && state.menuRow) {
    const { kind: rowKind, row: rawRow } = state.menuRow
    const row = rowKind === 'history' ? resolveHistoryRow(rawRow) : rawRow
    const items = []
    if (rowKind === 'history' || !String(row.sessionId || '').startsWith('sleeping:')) {
      items.push(
        el('button', {
          class: 'pop-opt',
          type: 'button',
          text: STR.viewConv,
          onclick: () => {
            closePopover()
            void selectAndRead(
              rowKind === 'history'
                ? row
                : {
                    ...row,
                    key: `${row.account || ''}\u0000${row.sessionId}`,
                    accountLabel: row.account,
                    _live: true,
                  },
              true,
            )
          },
        }),
      )
    }
    if (rowKind === 'history') {
      if (normalizeFamily(row.family, row.account) === 'agy' && !row.live) {
        items.push(
          el('button', {
            class: 'pop-opt',
            type: 'button',
            text: STR.openChat,
            onclick: () => {
              closePopover()
              void doOpenOrResumeHistory(row, 'chat')
            },
          }),
        )
      }
      if (canJumpTo(row)) {
        items.push(
          el('button', {
            class: 'pop-opt',
            type: 'button',
            text: row.openKind === 'workspace' ? STR.openOrcaWs : STR.openOrcaTab,
            onclick: () => {
              closePopover()
              void doOpenOrResumeHistory(rawRow)
            },
          }),
        )
      } else if (row.action === 'resume') {
        items.push(
          el('button', {
            class: 'pop-opt',
            type: 'button',
            text: STR.openTerm,
            onclick: () => {
              closePopover()
              void doOpenOrResumeHistory(rawRow, 'terminal')
            },
          }),
        )
      }
      items.push(
        el('button', {
          class: 'pop-opt',
          type: 'button',
          text: STR.copyCmd,
          onclick: () => {
            closePopover()
            void doCopy('history', row, 'continue')
          },
        }),
      )
      items.push(el('div', { class: 'pop-sep' }))
      items.push(
        el('button', {
          class: 'pop-opt',
          type: 'button',
          text: STR.copyAi,
          onclick: () => {
            closePopover()
            void doCopy('history', row, 'reference')
          },
        }),
      )
      items.push(
        el('button', {
          class: 'pop-opt',
          type: 'button',
          text: `${STR.copyId} (${row.sessionId.slice(0, 8)})`,
          onclick: () => {
            closePopover()
            void doCopy('history', row, 'id')
          },
        }),
      )
    } else {
      if (row.openKind && !row.isCurrent) {
        items.push(
          el('button', {
            class: 'pop-opt',
            type: 'button',
            text: row.openKind === 'tab' ? STR.openOrcaTab : STR.openOrcaWs,
            onclick: () => {
              closePopover()
              void doOpenLive(row)
            },
          }),
        )
      }
      if (!String(row.sessionId || '').startsWith('sleeping:')) {
        items.push(
          el('button', {
            class: 'pop-opt',
            type: 'button',
            text: STR.sendMsg,
            onclick: () => {
              state.sendTarget = row
              openPopoverAt('send', null)
            },
          }),
        )
        if (normalizeFamily(row.family, row.account) === 'claude' && row.status === 'idle') {
          items.push(
            el('button', {
              class: 'pop-opt',
              type: 'button',
              text: STR.restart,
              onclick: () => {
                state.restartTarget = row
                openPopoverAt('restart', null)
              },
            }),
          )
        }
      }
      items.push(el('div', { class: 'pop-sep' }))
      items.push(
        el('button', {
          class: 'pop-opt',
          type: 'button',
          text: STR.copyAi,
          onclick: () => {
            closePopover()
            void doCopy('live', row, 'reference')
          },
        }),
      )
      items.push(
        el('button', {
          class: 'pop-opt',
          type: 'button',
          text: `${STR.copyId} (${(row.shortId || row.sessionId).slice(0, 8)})`,
          onclick: () => {
            closePopover()
            void doCopy('live', row, 'id')
          },
        }),
      )
    }
    els.popover.replaceChildren(...items)
    return
  }

  if (kind === 'send' && state.sendTarget) {
    const target = state.sendTarget
    const ta = el('textarea', { class: 'pop-textarea', placeholder: STR.sendPh })
    const btn = el('button', { class: 'btn btn-primary', type: 'button', text: STR.sendBtn })
    const send = async () => {
      const text = ta.value.trim()
      if (!text) return
      btn.disabled = true
      btn.textContent = STR.sending
      try {
        const res = await orca.plugin.request('sessions.send', {
          sessionId: target.sessionId,
          text,
          lang: ZH ? 'zh' : 'en',
        })
        if (!res?.ok) {
          toast(res?.error || 'Failed to send message.')
          btn.disabled = false
          btn.textContent = STR.sendBtn
          return
        }
        closePopover()
        if (res.pasteLine && !res.copied) {
          state.manualCopy = { title: res.note || STR.manualCopy, text: res.pasteLine }
          openPopoverAt('manual', null)
        } else {
          toast(res.pasteLine ? STR.sendPasteCopied : STR.sendDelivered)
        }
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Failed to send message.')
        btn.disabled = false
        btn.textContent = STR.sendBtn
      }
    }
    btn.addEventListener('click', () => void send())
    ta.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) {
        ev.preventDefault()
        void send()
      }
    })
    els.popover.replaceChildren(
      el(
        'div',
        { class: 'pop-h' },
        el('span', { text: `${STR.sendTitle} (${target.account})` }),
        el('button', { class: 'btn btn-sm', type: 'button', text: STR.close, onclick: () => closePopover() }),
      ),
      ta,
      el('div', { class: 'pop-row', style: { marginTop: '6px', justifyContent: 'flex-end' } }, btn),
    )
    ta.focus()
    return
  }

  if (kind === 'restart' && state.restartTarget) {
    const target = state.restartTarget
    const go = el('button', {
      class: 'btn btn-primary',
      type: 'button',
      text: STR.restartGo,
      onclick: async () => {
        go.disabled = true
        const res = await orca.plugin.request('sessions.restart', {
          sessionId: target.sessionId,
          account: target.account,
          apply: true,
        })
        closePopover()
        if (!res?.ok) toast(res?.error || 'Could not restart session.')
        else if (res.command) {
          state.manualCopy = { title: res.reason || 'Run manually in terminal', text: res.command }
          openPopoverAt('manual', null)
        } else toast(res.outcome || 'Restarted')
      },
    })
    els.popover.replaceChildren(
      el(
        'div',
        { class: 'pop-h' },
        el('span', { text: STR.restart }),
        el('button', { class: 'btn btn-sm', type: 'button', text: STR.close, onclick: () => closePopover() }),
      ),
      el('div', {
        class: 'pop-sub',
        text: `${STR.restartConfirm} (${target.account} ${target.title || target.shortId})`,
      }),
      el('div', { class: 'pop-row', style: { marginTop: '8px', justifyContent: 'flex-end' } }, go),
    )
    return
  }

  if (kind === 'manual' && state.manualCopy) {
    els.popover.replaceChildren(
      el(
        'div',
        { class: 'pop-h' },
        el('span', { text: state.manualCopy.title }),
        el('button', { class: 'btn btn-sm', type: 'button', text: STR.close, onclick: () => closePopover() }),
      ),
      el('pre', { class: 'pop-code', text: state.manualCopy.text }),
    )
  }
}

function applySnapshot(snapshot, force = false) {
  if (!snapshot) return
  state.snapshot = {
    sessions: Array.isArray(snapshot.sessions) ? snapshot.sessions : [],
    workspaceName: snapshot.workspaceName || null,
    workspacePath: snapshot.workspacePath || state.snapshot.workspacePath || null,
    orcaChat: snapshot.orcaChat || null,
    error: snapshot.error || null,
    updatedAt: snapshot.updatedAt || Date.now(),
  }
  rebuildLiveIndex(state.snapshot.sessions)
  state.liveLoaded = true
  renderHeader()
  renderIndexStrip()
  renderFilters()
  renderList(force)
  if (state.openPopover === 'agy') {
    const hadFocus = els.popover.contains(document.activeElement)
    renderPopover()
    if (hadFocus) els.popover.querySelector('.agy-kb-box')?.focus({ preventScroll: true })
  } else if (state.pendingOpenAgyPicker && state.snapshot.orcaChat?.supported) {
    openAgyPickerFromBar()
  }
  if (state.readerData && !state.readerLoading) renderReader(false)
}

function tickAges() {
  const now = Date.now()
  for (const node of els.listPane.querySelectorAll('[data-age]')) {
    const due = node._ageDue
    if (due && now < due) continue
    const iso = node.getAttribute('data-age')
    const next = whenLabel(iso)
    if (node.textContent !== next) node.textContent = next
    node._ageDue = historyWhenNext(iso, now)
  }
}

function wireGlobalEvents() {
  document.addEventListener('click', (ev) => {
    if (
      state.openPopover &&
      !ev.target.closest('.popover, .agy-pill, .ic-btn, .f-chip, .search-filter-btn')
    ) {
      closePopover()
    }
  })

  document.addEventListener('keydown', (ev) => {
    if (ev.isComposing) return
    const tag = document.activeElement?.tagName
    const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
    if ((ev.key === '/' && !inField) || ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k')) {
      ev.preventDefault()
      if (state.readerOpen && !isWide()) {
        state.readerOpen = false
        renderReader(false)
      }
      els.searchInput.focus()
      return
    }
    if (
      (ev.metaKey || ev.ctrlKey) &&
      ev.key.toLowerCase() === 'f' &&
      (state.readerOpen || isWide()) &&
      state.readerData
    ) {
      ev.preventDefault()
      state.readerFindOpen = true
      renderReader(false)
      els.readerPane.querySelector('.reader-find input')?.focus()
      return
    }
    if (ev.key === 'Escape') {
      if (state.openPopover === 'filter' && state.filterAcctOpen) {
        ev.preventDefault()
        state.filterAcctOpen = false
        state.menuFocusIdx = -1
        renderPopover()
        return
      }
      if (state.openPopover) {
        ev.preventDefault()
        closePopover(true, true)
        return
      }
      if (state.readerFindOpen) {
        state.readerFindOpen = false
        state.readerFindText = ''
        renderReader(false)
        return
      }
      if (state.readerOpen && !isWide()) {
        state.readerOpen = false
        renderReader(false)
        els.listPane.scrollTop = state.listScrollTop
        return
      }
      if (state.query) {
        state.query = ''
        els.searchInput.value = ''
        els.searchClear.hidden = true
        els.kbdSlash.style.display = ''
        renderFilters()
        void loadHistory(false)
        renderList(true)
      }
      return
    }
    if (state.openPopover === 'agy') {
      const rowEls = [...els.popover.querySelectorAll('.agy-row[data-agy-idx]')]
      if (rowEls.length) {
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault()
          const cur = Math.max(state.menuFocusIdx, 0)
          state.menuFocusIdx =
            ev.key === 'ArrowDown' ? (cur + 1) % rowEls.length : (cur - 1 + rowEls.length) % rowEls.length
          syncPopoverOptionFocus()
          return
        }
        if (ev.key === 'Enter') {
          ev.preventDefault()
          const picked = rowEls[Math.max(state.menuFocusIdx, 0)]
          if (!picked) return
          const val = picked.getAttribute('data-agy-val')
          const label = picked.getAttribute('data-agy-label') || val
          if (ev.metaKey || ev.ctrlKey || ev.shiftKey) {
            const plusBtn = picked.querySelector('.agy-plus-btn')
            if (plusBtn && !plusBtn.disabled && val) void launchAgyOnce(val, label)
          } else {
            picked.click()
          }
          return
        }
      }
    }
    if (
      state.openPopover === 'since' ||
      state.openPopover === 'group' ||
      (state.openPopover === 'filter' && state.filterAcctOpen)
    ) {
      const optEls = [...els.popover.querySelectorAll('.pop-opt[data-opt-idx]')]
      if (optEls.length) {
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault()
          const cur = Math.max(state.menuFocusIdx, 0)
          state.menuFocusIdx =
            ev.key === 'ArrowDown' ? (cur + 1) % optEls.length : (cur - 1 + optEls.length) % optEls.length
          syncPopoverOptionFocus()
          return
        }
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault()
          const picked = optEls[Math.max(state.menuFocusIdx, 0)]
          picked?.click()
          return
        }
      }
    }

    if (inField) return

    const rowEls = [...els.listPane.querySelectorAll('.s-row[data-key]')]
    if (!rowEls.length) return
    const keys = rowEls.map((n) => n.getAttribute('data-key'))
    const idx = keys.indexOf(state.selectedKey)
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault()
      const nextIdx =
        ev.key === 'ArrowDown' ? Math.min(keys.length - 1, idx + 1) : Math.max(0, idx <= 0 ? 0 : idx - 1)
      const nextKey = keys[nextIdx]
      state.selectedKey = nextKey
      syncRowClassesInPlace()
      const targetEl = els.listPane.querySelector(`.s-row[data-key="${CSS.escape(nextKey)}"]`)
      targetEl?.scrollIntoView({ block: 'nearest' })
      if (isWide()) {
        const r = findRowByKey(nextKey)
        if (r) void selectAndRead(r, false)
      }
    } else if (ev.key === 'Enter' && state.selectedKey) {
      ev.preventDefault()
      const r = findRowByKey(state.selectedKey)
      if (!r) return
      if (ev.metaKey || ev.ctrlKey) {
        if (r._live) {
          if (r.openKind) void doOpenLive(r)
          else {
            toast(STR.outsidePreview)
            void selectAndRead(r, true)
          }
        } else {
          void doOpenOrResumeHistory(r)
        }
      } else if (!isWide() && ((r._live && r.openKind) || (!r._live && canJumpTo(r)))) {
        if (r._live) void doOpenLive(r)
        else void doOpenOrResumeHistory(r)
      } else {
        void selectAndRead(r, true)
      }
    } else if (
      (ev.metaKey || ev.ctrlKey) &&
      ev.key.toLowerCase() === 'c' &&
      !String(window.getSelection() || '') &&
      state.selectedKey
    ) {
      const r = findRowByKey(state.selectedKey)
      if (!r) return
      ev.preventDefault()
      void doCopy(r._live ? 'live' : 'history', r, 'reference')
    }
  })
}

function findRowByKey(key) {
  const hr = (state.history?.rows || []).find((r) => r.key === key)
  if (hr) return resolveHistoryRow(hr)
  const hit = (state.toolScan?.hits || []).find((r) => r.key === key)
  if (hit) return resolveHistoryRow(hit)
  const ls = (state.snapshot.sessions || []).find((s) => `${s.account || ''}\u0000${s.sessionId}` === key)
  return ls ? { ...ls, key, accountLabel: ls.account, _live: true } : null
}

async function init() {
  syncTheme()
  buildShell()
  wireGlobalEvents()
  renderHeader()
  renderFilters()
  renderReader(false)
  requestAnimationFrame(() => updateSegThumb(true))

  if (typeof MutationObserver === 'function') {
    const mo = new MutationObserver(() => syncTheme())
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme'],
    })
  }
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
  if (mq?.addEventListener) mq.addEventListener('change', () => syncTheme())

  if (orca?.on) {
    orca.on('theme', (t) => {
      if (t?.colorScheme === 'dark' || t?.colorScheme === 'light') {
        explicitHostTheme = t.colorScheme
        document.documentElement.classList.toggle('dark', t.colorScheme === 'dark')
        document.documentElement.classList.toggle('light', t.colorScheme !== 'dark')
        syncTheme()
      }
    })
  }
  if (orca?.plugin?.on) {
    orca.plugin.on('sessions.updated', (snap) => applySnapshot(snap))
    orca.plugin.on('agy.openPicker', () => openAgyPickerFromBar())
    orca.plugin.on('history.tools', (ev) => {
      if (!state.toolScan || (state.toolScan.job && ev.job && state.toolScan.job !== ev.job)) return
      state.toolScan = {
        job: ev.job || state.toolScan.job,
        done: ev.done || 0,
        total: ev.total || 0,
        hits: Array.isArray(ev.hits) ? ev.hits : [],
        finished: Boolean(ev.finished),
        error: ev.error,
      }
      renderList(true)
    })
  }

  setInterval(tickAges, AGE_TICK_MS)

  if (typeof ResizeObserver === 'function') {
    let wasWide = isWide()
    const ro = new ResizeObserver(() => {
      const nowWide = isWide()
      updateSegThumb(true)
      renderFilters()
      renderHeader()
      if (nowWide !== wasWide) {
        renderList(true)
      }
      if (nowWide && !wasWide && !state.selectedKey && !state.readerData) {
        const first =
          state.mode === 'history'
            ? state.history?.rows?.[0]
            : (state.snapshot.sessions || []).find(
                (s) => !String(s.sessionId || '').startsWith('sleeping:'),
              ) || state.snapshot.sessions?.[0]
        if (first) {
          void selectAndRead(
            first.key
              ? first
              : {
                  ...first,
                  key: `${first.account || ''}\u0000${first.sessionId}`,
                  accountLabel: first.account,
                  _live: true,
                },
            false,
          )
        }
      }
      wasWide = nowWide
    })
    ro.observe(root)
  }

  // WHY: load bootstrap, first history page, and project sidebar concurrently so the panel paints in one burst (ADR-0129).
  const bootP = orca.plugin
    .request('bootstrap')
    .then((res) => {
      if (res?.meta) state.meta = res.meta
      if (res?.workspacePath) state.snapshot.workspacePath = res.workspacePath
      if (res?.snapshot) applySnapshot(res.snapshot, true)
      if (res?.openAgyPicker) openAgyPickerFromBar()
      if (isWide() && state.mode === 'live' && !state.selectedKey && state.snapshot.sessions.length) {
        const first =
          state.snapshot.sessions.find((s) => s.status === 'needs-you') ||
          state.snapshot.sessions.find((s) => s.inWorkspace) ||
          state.snapshot.sessions[0]
        if (first) {
          void selectAndRead(
            {
              ...first,
              key: `${first.account || ''}\u0000${first.sessionId}`,
              accountLabel: first.account,
              _live: true,
            },
            false,
          )
        }
      }
    })
    .catch((err) => {
      state.snapshot.error = err instanceof Error ? err.message : STR.errLoad
      state.liveLoaded = true
      renderIndexStrip()
      renderList(true)
    })

  await Promise.all([bootP, loadHistory(false), loadProjects()])
}

void init()
