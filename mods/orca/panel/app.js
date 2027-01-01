// WHY: ADR-0129 unified Orca HTML panel client. Pure DOM construction (no innerHTML on transcript data),
// memory-only reader LRU cache, zero-redraw background polls, one-click Orca session jumping, and 1/2/3-column responsive workspace.

import { createHandoverView, HANDOVER_TEXT, handoverItem } from './handover.js'
import {
  BUILTIN_LOGOS,
  categoryOrder,
  dateFormatter,
  foldToolCalls,
  groupRowId,
  groupWords,
  highlightParts,
  historyEmpty,
  historyWhen,
  historyWhenNext,
  mdBlocks,
  mdInline,
  panelLang,
  projectGroups,
  rowSkills,
  runningCount,
  sessionSaid,
} from './shared.js'
import { createSideView, SIDE_TEXT } from './sidechat.js'
import { createSkillsView } from './skills.js'
import { autoLine, createStartView, foldedNote, START_TEXT, startRow } from './start.js'

const orca = globalThis.orca
// ADR-0139: the panel speaks Orca's language; only an Orca that does not say it leaves this to the Panel's setting, kept
// from the last answer so the first frame has it, and then to the system.
const LANG_KEY = 'sideby.orcaPanel.lang'
const LOCALE_KEY = 'sideby.orcaPanel.locale'
const LOCALE_MS = 1000
const readKept = (key) => {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}
const writeKept = (key, value) => {
  try {
    localStorage.setItem(key, value)
  } catch {}
}
const savedLang = () => readKept(LANG_KEY)
/**
 * WHY: every text is chosen once, and until Orca's first message is in, `orca.locale` is the system's language. That
 * message also tells the theme, and the answer to any call comes after it, so one of the two says when it is in. Nothing
 * is drawn before; when it takes too long, the language Orca had last time is the best guess.
 */
const orcaSpoke = Promise.withResolvers()
const listens = orca?.on?.('theme', orcaSpoke.resolve)
let localeIn = !listens || orca.locale !== globalThis.navigator?.language
if (localeIn) orcaSpoke.resolve()
else orca.host.call('editor.readTypography').then(orcaSpoke.resolve, orcaSpoke.resolve)
const localeCame = orcaSpoke.promise.then(() => {
  localeIn = true
  if (listens) writeKept(LOCALE_KEY, orca.locale)
})
if (!localeIn) await Promise.race([localeCame, new Promise((r) => setTimeout(r, LOCALE_MS))])
const isZh = (saved) =>
  (orca?.locale
    ? panelLang('', '', (localeIn ? '' : readKept(LOCALE_KEY)) || orca.locale)
    : panelLang(saved, '', globalThis.navigator?.languages?.[0] ?? '')) === 'zh'
const ZH = isZh(savedLang())
document.documentElement.lang = ZH ? 'zh-CN' : 'en'
// WHY: only a kept language may start the page again, or it never ends.
void localeCame.then(() => {
  if (listens && readKept(LOCALE_KEY) === orca.locale && isZh(savedLang()) !== ZH) location.reload()
})
const PREFS_KEY = 'sideby.orcaPanel.prefs.v2'
const PAGE_SIZE = 40
const READER_CLIP = 3000
const READER_LRU_MAX = 16
const SEARCH_DEBOUNCE_MS = 120
const INDEX_POLL_MS = 2200
const AGE_TICK_MS = 15_000
const POPOVER_EXIT_MS = 115
const LIVE_HOLD_MS = 5 * 60_000
const FRONT_ASK_MS = 1_000
const FRONT_LOST_MS = 5_000
const KEPT_PREFS_MS = 800
const SIDEBY_URL = 'https://github.com/Adonis0123/sideby'
const INSTALL_COMMAND = 'npm install -g sideby'
const FIND_KEY = /mac/i.test(globalThis.navigator?.platform ?? '') ? '⌘F' : 'Ctrl+F'

const STR = ZH
  ? {
      skills: '技能',
      chipTip: (call, hint) => (hint ? `发送 ${call}：${hint}` : `发送 ${call}`),
      chipTo: (call, title) => `把 ${call} 发给 ${title}`,
      chipSending: (call) => `正在发送 ${call}…`,
      chipSent: (call) => `已发送 ${call}`,
      chipWhy: {
        ended: '没有发送：会话已结束',
        guessed: '没有发送：认不准是哪个会话，请自己输入',
        changed: '没有发送：会话有了新变化，先看一眼再发',
        'not-in-orca': '没有发送：它不在 Orca 终端里',
        'this-session': '没有发送：这是发起操作的会话',
        'shared-terminal': '没有发送：同一个终端里有两个会话',
        'not-supported': '没有发送：这个 AI 暂不支持',
        'no-skill': '没有发送：这个会话里没有这个 skill',
        busy: '没有发送：它正在工作',
        'waits-for-you': '没有发送：它在等你回答',
        'state-unknown': '没有发送：不确定它是否已完成，先看一眼',
        'input-not-empty': '没有发送：输入框里有没发出的字',
        'screen-unreadable': '没有发送：看不到输入框，先打开这个会话',
        'in-progress': '没有发送：正在往这个会话里输入',
        'send-failed': '没有发送：Orca 没有收下，打开会话再试',
        old: '没有发送：先更新 sideby，再重启 Orca',
        'no-answer': '可能已发送，先打开会话确认，别重复点',
        'not-started': '已填入但没有开始，打开会话按回车',
      },
      history: '历史',
      running: '运行中',
      searchPh: '搜索提问、标题、分支、目录…',
      clearSearch: '清空搜索',
      here: '本工作区',
      scopeAll: '全部',
      scopeHere: '当前工作区',
      scopeHereShort: '本工作区',
      scopeAttn: '待处理',
      closedChip: '最近关闭',
      closedShort: '已关闭',
      closedTip: '按关闭时间排列已关闭的会话，正在运行的不显示。',
      closedAt: (t) => `${t}关闭`,
      closedUnknown: '没有记录到关闭时间，这里是最后活动时间。',
      closedNoneTitle: '近 30 天没有关闭过会话',
      closedNoneDesc: '关闭的会话会出现在这里，可以重新打开。',
      closedNoMatch: '没有符合当前搜索或筛选的已关闭会话',
      sinceToday: '今天',
      since7d: '近 7 天',
      since30d: '近 30 天',
      sinceAll: '全部时间',
      timeRange: '时间范围',
      findIn: '在对话中查找',
      grpProject: '按项目',
      grpCategory: '按分类',
      grpDay: '按时间',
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
      noProject: '其他目录',
      noProjectTip: '临时目录，或已删除且找不到所属仓库的目录',
      showMore: (n) => `再显示 ${n} 条`,
      other: '其他',
      dayToday: '今天',
      dayYesterday: '昨天',
      dayWeek: '最近 7 天',
      dayMonth: '最近 30 天',
      dayOlder: '更早',
      jump: '跳转 ↗',
      resume: '恢复',
      reopen: '重新打开',
      reopenTip: '在 Orca 里重新打开这段对话，历史记录都在，可以直接接着聊。',
      reopened: (bot) => `已在 ${bot} 的标签栏里重新打开，历史记录都还在。`,
      reopenRefused: 'Orca 无法重新打开这段对话。请确认 Orca 已打开后重试，也可以在终端恢复。',
      justEnded: '这个会话已经结束',
      openErr: {
        group: '这个 Bot 是在群聊里说的，请从 Orca 左侧栏打开那个群',
        folder: 'Orca 只能从左侧栏打开这个文件夹',
        chat: 'Orca 没能打开这个 Bot 对话，请从 Orca 左侧栏打开',
      },
      started: '已启动',
      opening: '打开中…',
      chat: 'Chat',
      copy: '复制',
      copyAi: '复制给 AI',
      copyCmd: '复制恢复命令',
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
      sleepingPreviewDesc: '这个 Orca 对话正在休眠，打开后发一条消息就会醒来。',
      sleepingLast: '它最后说',
      liveHits: '运行中命中',
      histHits: '历史会话命中',
      liveAttn: '等你处理',
      liveNew: '新回复',
      newReply: '新回复',
      newWord: '新回复',
      next: '先看',
      nextTip: '先去等你处理的会话，没有就去下一条新回复（按 N 也行）',
      nothingNext: '现在没有等你处理的会话，也没有新回复',
      markAllRead: '全部已读',
      markRead: '标为已读',
      markUnread: '标为未读',
      markedRead: (n) => `已把 ${n} 条标为已读`,
      undo: '撤销',
      whyHost: '等你回答',
      whyDecision: '等你决定',
      whyUrgent: '等你批准',
      whyDeferred: '留给你处理',
      whyApprove: '有消息待批准',
      whyPaste: '有消息待粘贴',
      moreWaiting: (n) => `另有 ${n} 件`,
      liveHere: '当前工作区',
      liveOther: '其他工作区',
      liveSleeping: '休眠 Chat',
      grpStatus: '按状态',
      groupBy: '分组方式',
      foldAll: '全部收起',
      openAll: '全部展开',
      nNew: (n) => `${n} 条新回复`,
      nAsleep: (n) => `${n} 个已休眠的 Chat`,
      markGroup: (n) => `把这 ${n} 条新回复标为已读`,
      needsYou: '等你处理',
      working: '运行中',
      idle: '空闲',
      sleeping: '休眠',
      currentTag: '当前',
      nowTip: '你现在在 Orca 里看的就是它，点一下在列表里找到它',
      nowNoAi: '这个标签页里没有 AI',
      nowNew: '这个会话还没进列表',
      nowCutOff: 'Orca 没说这里打开的是哪个标签页',
      outsideOrca: 'Orca 外部',
      dirGone: '目录已删',
      msgs: (n) => `${n} 条`,
      kids: (n) => `+${n} 子会话`,
      loadMore: '加载更多',
      widenAll: '搜全部时间',
      clearFilters: '清除筛选',
      tryTools: '同时扫工具输出',
      browseHistory: '浏览历史会话',
      liveErrTitle: '暂时无法加载运行中的会话',
      noLiveTitle: '没有运行中的会话',
      noLiveDesc: '用 sideby run 启动 AI，或在 Orca 中新开 Chat 后会自动显示在这里。',
      noScopeTitle: '当前范围下没有运行中会话',
      noScopeDesc: '切回「全部」查看其他工作区的运行中会话。',
      showAllLive: '查看全部',
      noHistTitle: '没有匹配的历史会话',
      elsewhereTitle: '当前工作区不在 sideby 这一边',
      elsewhereDesc: '它在另一台机器或另一个 WSL 发行版上，这里没有它的历史会话。清除筛选可以看其他会话。',
      noHistDesc: '在任意 AI 里开始对话，或放宽时间范围与筛选条件即可看到历史会话。',
      noAccountsTitle: '还没找到 AI 工具',
      noAccountsDesc:
        '在这台电脑上用一次 Claude Code、Codex、Grok、pi 或 Antigravity，再按「刷新」，会话就会出现在这里。',
      indexingBar: (d, t) => (t ? `正在建立历史索引 ${d} / ${t}…` : '正在建立历史索引…'),
      toolsScanning: (d, t) => (t ? `正在扫描工具输出 ${d} / ${t}…` : '正在启动工具输出扫描…'),
      toolsDone: (n) => `扫描完成，命中 ${n} 条`,
      stop: '停止',
      refreshTip: '刷新会话',
      fullTip: '在 Orca 浏览器打开完整 sideby #sessions',
      fullOpened: '已在 Orca 浏览器打开完整 sideby 面板',
      agyAuto: 'Auto',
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
      twoCopies: '这个插件同时开了两份。打开 Orca 的「插件」页，关闭或移除 sideby Sessions (local)。',
      setupTitle: '先安装 sideby',
      setupWhat: 'sideby 是一个免费的命令行应用，让你的多个 AI 编程账号并排使用。这个面板显示它们的会话。',
      setupHow: '在终端里运行这条命令：',
      setupCopy: '复制安装命令',
      setupThen: '装好后按「刷新」。需要 Node.js 22.18 或更新版本。',
      setupRefresh: '刷新',
      setupChecking: '正在检查…',
      setupStill: '还是没找到 sideby。等安装跑完再刷新；如果刚装好 Node.js，先重启 Orca。',
      setupAbout: 'sideby 是什么？',
      sendTitle: '发送消息',
      sendPh: '输入要发给该运行中会话的内容（⌘Enter 发送）…',
      sendBtn: '发送',
      sending: '发送中…',
      sendDelivered: '消息已送达目标会话',
      sendPasteCopied: '已复制粘贴行，请切到目标终端粘贴',
      restartConfirm: '确认重启该空闲会话？',
      restartGo: '立即重启',
      tagChat: (b) => `给标签页加上 [${b}]`,
      rebind: '换个账号打开',
      rebindTip: '这个 Chat 的账号现在用不了，换一个账号继续',
      rebound: (b) => `已换成 ${b}，回到 Chat 重新发送消息即可`,
      rebindFailed: '没能换账号，请点刷新后再试',
      justNow: '刚刚',
      minAgo: (n) => `${n} 分钟前`,
      hAgo: (n) => `${n} 小时前`,
      dAgo: (n) => `${n} 天前`,
      shownOf: (a, b) => `已显示 ${a} / ${b.toLocaleString()} 条`,
      errLoad: '读取会话失败',
      manualCopy: '未能写入剪贴板，请手动复制',
    }
  : {
      skills: 'Skills',
      chipTip: (call, hint) => (hint ? `Sends ${call}: ${hint}` : `Sends ${call}`),
      chipTo: (call, title) => `Send ${call} to ${title}`,
      chipSending: (call) => `Sending ${call}…`,
      chipSent: (call) => `Sent ${call}`,
      chipWhy: {
        ended: 'Not sent: the session has ended',
        guessed: 'Not sent: sideby cannot tell which session this is',
        changed: 'Not sent: the session changed. Look at it first',
        'not-in-orca': 'Not sent: it is not in an Orca terminal',
        'this-session': 'Not sent: this session asked for it',
        'shared-terminal': 'Not sent: two sessions share its terminal',
        'not-supported': 'Not sent: this AI is not supported yet',
        'no-skill': 'Not sent: this session does not have the skill',
        busy: 'Not sent: it is working',
        'waits-for-you': 'Not sent: it waits for your answer',
        'state-unknown': 'Not sent: not sure it is done. Look at it first',
        'input-not-empty': 'Not sent: something is typed in its input',
        'screen-unreadable': 'Not sent: cannot see its input. Open it first',
        'in-progress': 'Not sent: something is being typed there now',
        'send-failed': 'Not sent: Orca did not take it. Open it and try again',
        old: 'Not sent: update sideby, then restart Orca',
        'no-answer': 'May have been sent. Check the session first',
        'not-started': 'Typed but not started. Open it and press Enter',
      },
      history: 'History',
      running: 'Running',
      searchPh: 'Search prompts, titles, branches…',
      clearSearch: 'Clear search',
      here: 'Here',
      scopeAll: 'All',
      scopeHere: 'Workspace',
      scopeHereShort: 'Here',
      scopeAttn: 'Needs you',
      closedChip: 'Recently closed',
      closedShort: 'Closed',
      closedTip: 'Closed sessions, the last one closed first. Running sessions are not shown.',
      closedAt: (t) => `Closed ${t}`,
      closedUnknown: 'When it closed was not recorded. This is its last activity.',
      closedNoneTitle: 'No sessions closed in the last 30 days',
      closedNoneDesc: 'Sessions you close show up here, so you can reopen them.',
      closedNoMatch: 'No closed session matches your search or filters',
      sinceToday: 'Today',
      since7d: '7 days',
      since30d: '30 days',
      sinceAll: 'All time',
      timeRange: 'Time range',
      findIn: 'Find in conversation',
      grpProject: 'By project',
      grpCategory: 'By category',
      grpDay: 'By time',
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
      noProject: 'Other folders',
      noProjectTip: 'Temporary folders, and removed folders whose repository is not known',
      showMore: (n) => `Show ${n} more`,
      other: 'Other',
      dayToday: 'Today',
      dayYesterday: 'Yesterday',
      dayWeek: 'Last 7 days',
      dayMonth: 'Last 30 days',
      dayOlder: 'Older',
      jump: 'Jump ↗',
      resume: 'Resume',
      reopen: 'Reopen',
      reopenTip: 'Reopen this chat in Orca with its full history so you can keep typing.',
      reopened: (bot) => `Reopened in ${bot}’s tab bar with its full history.`,
      reopenRefused:
        'Orca couldn’t reopen this chat. Make sure Orca is open and try again, or resume it in a terminal.',
      justEnded: 'This session has ended.',
      openErr: {},
      started: 'Started',
      opening: 'Opening…',
      chat: 'Chat',
      copy: 'Copy',
      copyAi: 'Copy for AI',
      copyCmd: 'Copy resume command',
      copyId: 'Copy ID',
      copyCode: 'Copy code',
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
      sleepingPreviewDesc: 'This Orca chat is asleep. Open it and send a message to wake it.',
      sleepingLast: 'It last said',
      liveHits: 'Running matches',
      histHits: 'Past matches',
      liveAttn: 'Needs you',
      liveNew: 'New replies',
      newReply: 'New reply',
      newWord: 'New',
      next: 'Next',
      nextTip: 'Go to the session that needs you, then to the next new reply (or press N)',
      nothingNext: 'No session needs you now, and there are no new replies',
      markAllRead: 'Mark all read',
      markRead: 'Mark as read',
      markUnread: 'Mark as unread',
      markedRead: (n) => `Marked ${n} as read`,
      undo: 'Undo',
      whyHost: 'Waiting for your answer',
      whyDecision: 'Needs a decision',
      whyUrgent: 'Needs your OK',
      whyDeferred: 'Left for you',
      whyApprove: 'Message to approve',
      whyPaste: 'Message to paste',
      moreWaiting: (n) => `+${n} more`,
      liveHere: 'Current workspace',
      liveOther: 'Other workspaces',
      liveSleeping: 'Sleeping Chats',
      grpStatus: 'By status',
      groupBy: 'Group by',
      foldAll: 'Collapse all',
      openAll: 'Expand all',
      nNew: (n) => `${n} new`,
      nAsleep: (n) => (n === 1 ? '1 sleeping chat' : `${n} sleeping chats`),
      markGroup: (n) => (n === 1 ? 'Mark 1 reply as read' : `Mark ${n} replies as read`),
      needsYou: 'Needs you',
      working: 'Working',
      idle: 'Idle',
      sleeping: 'Sleeping',
      currentTag: 'Current',
      nowTip: 'This is what you are looking at in Orca. Click to find it in the list',
      nowNoAi: 'No AI in this tab',
      nowNew: 'This session is not in the list yet',
      nowCutOff: 'Orca does not say which tab is open here',
      outsideOrca: 'Outside Orca',
      dirGone: 'Folder gone',
      msgs: (n) => `${n} msgs`,
      kids: (n) => `+${n} sub`,
      loadMore: 'Load more',
      widenAll: 'Search all time',
      clearFilters: 'Clear filters',
      tryTools: 'Also search tool output',
      browseHistory: 'Browse history',
      liveErrTitle: "Couldn't load running sessions",
      noLiveTitle: 'No running sessions',
      noLiveDesc: 'Start an AI with sideby run, or open a Chat in Orca, and it shows up here.',
      noScopeTitle: 'No sessions in this view',
      noScopeDesc: 'Switch back to All to see active sessions across other workspaces.',
      showAllLive: 'Show all',
      noHistTitle: 'No matching past sessions',
      elsewhereTitle: 'This workspace is somewhere else',
      elsewhereDesc:
        'It is on another machine or WSL distribution than sideby, so its past sessions are not here. Clear the filters to see the others.',
      noHistDesc:
        'Start a session in any AI tool, or widen the time range and filters to browse past sessions here.',
      noAccountsTitle: 'No AI tools found yet',
      noAccountsDesc:
        'Use Claude Code, Codex, Grok, pi or Antigravity once on this computer, then press Refresh. Its sessions show here.',
      indexingBar: (d, t) => (t ? `Building History Index ${d} / ${t}…` : 'Building History Index…'),
      toolsScanning: (d, t) => (t ? `Scanning tool output ${d} / ${t}…` : 'Starting tool output scan…'),
      toolsDone: (n) => `Scan finished, ${n} match${n === 1 ? '' : 'es'}`,
      stop: 'Stop',
      refreshTip: 'Refresh sessions',
      fullTip: 'Open full sideby #sessions in Orca browser',
      fullOpened: 'Opened full sideby #sessions in Orca browser',
      agyAuto: 'Auto',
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
      twoCopies:
        'Two copies of this plugin are on. Open Orca\'s Plugins page and switch off or remove "sideby Sessions (local)".',
      setupTitle: 'Install sideby to start',
      setupWhat:
        'sideby is a free command-line app that runs all your AI coding accounts side by side. This panel shows their sessions.',
      setupHow: 'Run this in a terminal:',
      setupCopy: 'Copy the install command',
      setupThen: 'Then press Refresh. It needs Node.js 22.18 or later.',
      setupRefresh: 'Refresh',
      setupChecking: 'Checking…',
      setupStill:
        'sideby is still not found. Let the install finish, then refresh again. If you have just installed Node.js, restart Orca first.',
      setupAbout: 'What is sideby?',
      sendTitle: 'Send message',
      sendPh: 'Write a message for this running session (⌘Enter to send)…',
      sendBtn: 'Send',
      sending: 'Sending…',
      sendDelivered: 'Message delivered to session',
      sendPasteCopied: 'Copied paste line — paste it in the target terminal',
      restartConfirm: 'Restart this idle session?',
      restartGo: 'Restart now',
      tagChat: (b) => `Add [${b}] to tab title`,
      rebind: 'Use another account',
      rebindTip: "This Chat's account cannot be used now. Go on with another one.",
      rebound: (b) => `Now opens with ${b}. Send your message in the Chat again.`,
      rebindFailed: 'The account was not changed. Press Refresh and try again.',
      justNow: 'just now',
      minAgo: (n) => `${n}m ago`,
      hAgo: (n) => `${n}h ago`,
      dAgo: (n) => `${n}d ago`,
      shownOf: (a, b) => `Showing ${a} of ${b.toLocaleString()}`,
      errLoad: 'Could not load sessions',
      manualCopy: 'Clipboard unavailable — copy manually',
    }

const SIDE = SIDE_TEXT[ZH ? 'zh' : 'en']
const START = START_TEXT[ZH ? 'zh' : 'en']
const HAND = HANDOVER_TEXT[ZH ? 'zh' : 'en']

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
  /^(?:\[conversation\s+context\s+carried\s+over|please\s+carry\s+out\s+this\s+task\s+from\s+my\s+orca\s+coordinator|you\s+are\s+working\s+inside\s+orca,\s+a\s+multi-agent\s+ide|#\s*never\s+use\s+a\s+local\s+question\s+prompt|your\s+coordinator(?:'s\s+orca\s+session\s+id|\s+receives\s+mail))/i

function cleanSnippet(raw) {
  if (typeof raw !== 'string') return ''
  let s = raw
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, ' ')
    .replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/gi, ' ')
    .replace(/<\/?(?:pasted_content|USER_REQUEST)[^>]*>/gi, ' ')
    .replace(/^\s*\[Orca sent this automation run\.[^\]]*\]/, ' ')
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

function bind(node, type, fn) {
  node._on ??= {}
  if (!(type in node._on)) node.addEventListener(type, (ev) => node._on[type]?.(ev))
  node._on[type] = fn
}

const sameKind = (a, b) =>
  a.nodeName === b.nodeName && a._key === b._key && (a.nodeType !== 1 || a.classList[0] === b.classList[0])

// ADR-0131: makes `old` show what `next` shows without leaving the page, so a press, hover, focus,
// selection or running transition on it survives a redraw. A control that does something else needs its own
// `key`, or a press or focus on the old one would act as the new one.
function morph(old, next) {
  if (old.nodeType !== 1) {
    if (old.data !== next.data) old.data = next.data
    return
  }
  for (const a of [...old.attributes]) if (!next.hasAttribute(a.name)) old.removeAttribute(a.name)
  for (const a of next.attributes) if (old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value)
  if (old.nodeName === 'INPUT' && old.value !== next.value) old.value = next.value
  for (const type of Object.keys(old._on || {})) if (!next._on?.[type]) old._on[type] = null
  for (const [type, fn] of Object.entries(next._on || {})) bind(old, type, fn)
  old._ageDue = 0
  old._sig = next._sig
  morphKids(old, [...next.childNodes])
}

function morphKids(box, kids) {
  let at = box.firstChild
  for (const kid of kids) {
    let hit = at
    while (hit && !sameKind(hit, kid)) hit = hit.nextSibling
    if (!hit) {
      box.insertBefore(kid, at)
      continue
    }
    while (at !== hit) {
      const gone = at
      at = at.nextSibling
      gone.remove()
    }
    at = hit.nextSibling
    morph(hit, kid)
  }
  while (at) {
    const gone = at
    at = at.nextSibling
    gone.remove()
  }
}

function el(tag, attrs, ...kids) {
  const node = document.createElement(tag)
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue
      if (k === 'class') node.className = v
      else if (k === 'text') node.textContent = String(v)
      else if (k === 'key') node._key = v
      else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v)
      else if (k.startsWith('on') && typeof v === 'function') bind(node, k.slice(2), v)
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
    foldAll: [
      ['polyline', { points: '7 20 12 15 17 20' }],
      ['polyline', { points: '7 4 12 9 17 4' }],
    ],
    openAll: [
      ['polyline', { points: '7 15 12 20 17 15' }],
      ['polyline', { points: '7 9 12 4 17 9' }],
    ],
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
    asks: [
      [
        'path',
        {
          d: 'M12 2.5c5.2 0 9.5 3.7 9.5 8.6s-4.3 8.6-9.5 8.6c-1 0-2-.1-2.9-.4L4 21.5l1-4.3c-1.6-1.6-2.5-3.7-2.5-6.1C2.5 6.2 6.8 2.5 12 2.5z',
          fill: 'currentColor',
          stroke: 'none',
        },
      ],
      ['path', { class: 'asks-mark', d: 'M9.6 8.9a2.5 2.5 0 1 1 3.5 2.4c-.7.4-1.1.8-1.1 1.6M12 15.6v.01' }],
    ],
    ask: [
      ['path', { d: 'M21 11.5a8.4 8.4 0 0 1-12.2 7.5L3 21l2-5.8A8.4 8.4 0 1 1 21 11.5Z' }],
      ['path', { d: 'M9.9 9.2a2.2 2.2 0 0 1 4.2.8c0 1.4-2.1 1.7-2.1 3' }],
      ['path', { d: 'M12 15.8h.01' }],
    ],
    clock: [
      ['circle', { cx: 12, cy: 12, r: 9 }],
      ['polyline', { points: '12 7 12 12 15.5 14' }],
    ],
    trash: [
      ['path', { d: 'M4 7h16' }],
      ['path', { d: 'M9 7V4h6v3' }],
      ['path', { d: 'M6 7l1 13h10l1-13' }],
    ],
    send: [
      ['path', { d: 'M12 19V5' }],
      ['polyline', { points: '6 11 12 5 18 11' }],
    ],
    image: [
      ['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }],
      ['circle', { cx: 8.5, cy: 9.5, r: 1.5 }],
      ['path', { d: 'M21 16l-5-5L5 20' }],
    ],
    file: [
      ['path', { d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z' }],
      ['path', { d: 'M14 3v5h5' }],
    ],
    pencil: [
      ['path', { d: 'M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z' }],
      ['path', { d: 'M14.5 6.5l3 3' }],
    ],
    globe: [
      ['circle', { cx: 12, cy: 12, r: 9 }],
      ['path', { d: 'M3 12h18M12 3c5 5.4 5 12.6 0 18M12 3c-5 5.4-5 12.6 0 18' }],
    ],
    spark: [['path', { d: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z' }]],
    helper: [
      ['circle', { cx: 9, cy: 8, r: 3.5 }],
      ['path', { d: 'M3 20c0-3.6 2.7-6 6-6s6 2.4 6 6M18 8v6M15 11h6' }],
    ],
    plug: [['path', { d: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4' }]],
    say: [['path', { d: 'M21 14a2 2 0 0 1-2 2H8l-5 4V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }]],
    camera: [
      [
        'path',
        {
          d: 'M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2',
        },
      ],
      ['circle', { cx: 12, cy: 12, r: 3 }],
    ],
    stop: [['rect', { x: 7, y: 7, width: 10, height: 10, rx: 1.5, fill: 'currentColor' }]],
    terminal: [
      ['polyline', { points: '4 17 10 11 4 5' }],
      ['line', { x1: 12, y1: 19, x2: 20, y2: 19 }],
    ],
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

/** ADR-0150: ids and nothing else; an older copy also kept the beginning of every question. */
const sideTabsOf = (tabs) =>
  Object.fromEntries(
    Object.entries(tabs && typeof tabs === 'object' ? tabs : {}).map(([session, x]) => [
      session,
      { tabs: Array.isArray(x?.tabs) ? x.tabs.map(String) : [], on: String(x?.on ?? '') },
    ]),
  )

function loadPrefs(held) {
  try {
    const raw = JSON.parse(held || '{}')
    return {
      mode: raw.mode === 'live' ? 'live' : 'history',
      /** ADR-0140, ADR-0150: the tab that covers the session lists, if any; `skills` is how an older copy kept it. */
      tab: ['', 'skills', 'side'].includes(raw.tab) ? raw.tab : raw.skills === true ? 'skills' : '',
      /** ADR-0150: ids only: the side chats open as tabs by session, and those whose answer was not looked at yet. */
      sideTabs: sideTabsOf(raw.sideTabs),
      sideWait: Array.isArray(raw.sideWait) ? raw.sideWait.slice(-100) : [],
      /** ADR-0150: small choices of a side chat's features, by feature; absent until one is made. */
      sideMore: raw.sideMore && typeof raw.sideMore === 'object' ? raw.sideMore : undefined,
      /** ADR-0153: the AI the New session menu was left on. */
      startAi: typeof raw.startAi === 'string' ? raw.startAi : '',
      /** ADR-0141: which parts of the Skills list are open, by part, and the names used most last time. */
      skillsOpen: Object.fromEntries(
        Object.entries(raw.skillsOpen ?? {}).filter(([, open]) => typeof open === 'boolean'),
      ),
      skillsUsed: Array.isArray(raw.skillsUsed) ? raw.skillsUsed : [],
      /** Whether rows had follow-up skills last time: then a line is kept for them before they are read. */
      chips: raw.chips !== false,
      liveScope: ['all', 'here', 'attn', 'new'].includes(raw.liveScope) ? raw.liveScope : 'all',
      liveBy: raw.liveBy === 'status' ? 'status' : 'project',
      since: ['today', '7d', '30d', 'all'].includes(raw.since) ? raw.since : '30d',
      // WHY: before `view` 2 every saved setting stored the old default, project, also for a user who never chose it.
      groupBy:
        ['project', 'category', 'day', 'family', 'account', 'none'].includes(raw.groupBy) &&
        (raw.view === 2 || raw.groupBy !== 'project')
          ? raw.groupBy
          : 'day',
      view: 2,
      onlyHere: raw.onlyHere === true,
      scripts: raw.scripts === true,
      collapsed: raw.collapsed && typeof raw.collapsed === 'object' ? raw.collapsed : {},
      catFold: raw.catFold && typeof raw.catFold === 'object' ? raw.catFold : {},
    }
  } catch {
    return {
      mode: 'history',
      tab: '',
      sideTabs: {},
      sideWait: [],
      startAi: '',
      skillsOpen: {},
      skillsUsed: [],
      chips: true,
      liveScope: 'all',
      liveBy: 'project',
      since: '30d',
      groupBy: 'day',
      view: 2,
      onlyHere: false,
      scripts: false,
      collapsed: {},
      catFold: {},
    }
  }
}

// ADR-0152: a copy from Orca's catalog starts with an empty storage; the worker has what the copy before it kept.
const heldPrefs = () => {
  try {
    return localStorage.getItem(PREFS_KEY) ?? ''
  } catch {
    return ''
  }
}
let held = heldPrefs()
/** WHY: until one copy was read, what is here are defaults, which must not take the place of the user's settings. */
let prefsKnown = Boolean(held)
if (!held) {
  const late = new Promise((r) => setTimeout(r, KEPT_PREFS_MS))
  const got = await Promise.race([
    Promise.resolve()
      .then(() => orca.plugin.request('prefs.load'))
      .catch(() => undefined),
    late,
  ])
  prefsKnown = Boolean(got && !got.error)
  if (got?.prefs) {
    held = JSON.stringify(got.prefs)
    try {
      localStorage.setItem(PREFS_KEY, held)
    } catch {}
  }
}
const prefs = loadPrefs(held)
const keepPrefs = () => {
  // WHY: Orca refuses a request in which any value is `undefined`, as an absent setting is here.
  void orca.plugin.request('prefs.save', { prefs: JSON.parse(JSON.stringify(prefs)) }).catch(() => {})
}
function savePrefs() {
  if (!prefsKnown) return
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {}
  keepPrefs()
}

if (held.includes('"names"')) savePrefs()

const state = {
  mode: prefs.mode,
  /** ADR-0140: the Skills or the Side Chat view covers the session lists; `mode` keeps the one below it. */
  tab: prefs.tab,
  rowsMovedAt: -1e9,
  liveScope: prefs.liveScope,
  /** ADR-0154: how Running is grouped; the order on screen and which groups began folded, held while the list is open. */
  liveBy: prefs.liveBy,
  liveShown: [],
  liveFold: new Map(),
  liveHeads: [],
  /** ADR-0172: the tab in front in Orca, and the group each row stands in, to find that row. */
  front: null,
  frontAsked: false,
  frontAgain: false,
  frontOld: false,
  frontLost: 0,
  liveIn: new Map(),
  touchedAt: 0,
  scopeFold: {},
  asleepOpen: new Set(),
  query: '',
  since: prefs.since,
  groupBy: prefs.groupBy,
  family: '',
  account: '',
  project: '',
  category: '',
  onlyHere: prefs.onlyHere,
  closed: false,
  scripts: prefs.scripts,
  tools: false,

  snapshot: {
    sessions: [],
    workspaceName: null,
    workspacePath: null,
    project: '',
    orcaChat: null,
    error: null,
    missing: false,
    updatedAt: null,
  },
  meta: { families: [], accounts: [] },
  liveLoaded: false,
  liveKnown: false,
  refreshing: false,
  setupTried: false,

  history: null,
  historyLoading: false,
  historyMore: false,
  historyError: null,
  historySeq: 0,

  projects: null,
  projectCategories: null,
  projectsSeq: 0,

  toolScan: null,
  toolSeq: 0,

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
  pressing: false,
  keepLoading: false,
  moreAfterKeep: false,
  readerSlow: false,
  groupBusy: new Set(),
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
  // ADR-0133: known to have ended after the running list on screen was read.
  if (row._endedAt >= state.snapshot.updatedAt) return null
  const list = liveBySessionId.get(row.sessionId)
  if (!list?.length) return null
  const acct = row.account || ''
  const label = row.accountLabel || ''
  if (row.seenRef) return list.find((s) => s.seenRef === row.seenRef) || null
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
  if (!row || row._ended) return row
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

// A reply read since this list was opened keeps its place, so a click never moves the row under the pointer (ADR-0130).
const readHere = new Set()
const replyKey = (s) => `${s.seenRef} ${s.sessionId} ${s.lastReply?.at || ''}`
const isNewReply = (s) =>
  s.status !== 'needs-you' &&
  s.status !== 'busy' &&
  (s.unread === true || (s.unread === false && readHere.has(replyKey(s))))
const SEEN_BATCH = 200

// ADR-0130: `list` holds the replies as they were on screen, so one that came since stays new.
async function markReplies(list, { undo = false, all = false } = {}) {
  const hit = list.filter((s) => s.lastReply?.at && s.unread === !undo)
  if (!hit.length) return
  const paint = (rows, unread) => {
    const keys = new Set(rows.map(replyKey))
    for (const s of state.snapshot.sessions) if (keys.has(replyKey(s))) s.unread = unread
    renderHeader()
    renderFilters()
    renderList()
  }
  if (all) for (const s of list) readHere.delete(replyKey(s))
  else for (const s of hit) readHere[undo ? 'delete' : 'add'](replyKey(s))
  const shown = hit.map((s) => ({ ...s }))
  paint(shown, undo)
  const done = []
  let error = ''
  for (let i = 0; i < shown.length && !error; i += SEEN_BATCH) {
    const part = shown.slice(i, i + SEEN_BATCH)
    const res = await orca.plugin
      .request('sessions.seen', {
        items: part.map((s) => ({ ref: s.seenRef, sessionId: s.sessionId, at: s.lastReply.at })),
        ...(undo ? { undo: true } : {}),
      })
      .catch((err) => ({ ok: false, error: err instanceof Error ? err.message : STR.errLoad }))
    if (res?.ok) done.push(...part)
    else error = res?.error || STR.errLoad
  }
  if (error) paint(shown.slice(done.length), !undo)
  if (error && !(all && done.length)) toast(error)
  else if (all) {
    toast([STR.markedRead(done.length), error].filter(Boolean).join(ZH ? '。' : '. '), {
      text: STR.undo,
      run: () =>
        void markReplies(
          done.map((s) => ({ ...s, unread: false })),
          { undo: true },
        ),
    })
  }
}

function toast(msg, action) {
  if (!els?.toast) return
  els.toast.replaceChildren(
    el('span', { class: 'sb-toast-text', text: msg }),
    ...(action
      ? [
          el('button', {
            class: 'sb-toast-btn',
            type: 'button',
            text: action.text,
            onclick: () => {
              els.toast.classList.remove('show')
              action.run()
            },
          }),
        ]
      : []),
  )
  els.toast.classList.toggle('has-action', Boolean(action))
  els.toast.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(
    () => els.toast.classList.remove('show'),
    action ? 6000 : Math.min(6000, 2200 + Math.max(0, msg.length - 40) * 60),
  )
}

// WHY: kept for this visit only. A fold remembered for good hid a busy project behind one line (ADR-0131).
const histFold = { project: new Set(['']) }
const histOpen = {}
const keysOf = (by, map) => {
  map[by] ||= new Set()
  return map[by]
}
const PER_GROUP = 3
const MAX_LIMIT = 500

function effectiveGroupBy() {
  if (state.closed) return 'day'
  if (state.project || state.onlyHere) return 'none'
  if (state.groupBy === 'category' && !state.projectCategories) return 'day'
  return state.groupBy
}

function effectiveProjectFilter() {
  if (state.onlyHere && state.snapshot.workspacePath) return state.snapshot.workspacePath
  return state.project
}

/** ADR-0160: what "Here" stands for, so a list read for another workspace is read again. */
const hereKey = () =>
  JSON.stringify([state.onlyHere, effectiveProjectFilter(), state.snapshot.workspaceElsewhere === true])

function matchesLive(s, words) {
  const liveOnly = isLiveViewOnly()
  if (liveOnly) {
    if (state.liveScope === 'here' && !s.inWorkspace) return false
    if (state.liveScope === 'attn' && s.status !== 'needs-you') return false
    if (state.liveScope === 'new' && !isNewReply(s)) return false
  } else {
    if (state.onlyHere && !s.inWorkspace) return false
    if (state.family && normalizeFamily(s.family, s.account) !== state.family) return false
    if (state.account && s.account && s.account !== state.account) return false
  }
  if (!words.length) return true
  const hay = [
    s.title,
    s.place,
    s.projectName,
    s.account,
    s.accountBadge,
    s.label,
    s.shortId,
    s.sessionId,
    s.cwd,
  ]
    .filter(Boolean)
    .join('\n')
    .toLowerCase()
  return words.every((w) => hay.includes(w.toLowerCase()))
}

function groupLabel(by, g) {
  if (by === 'day') {
    if (g.key === 'today') return STR.dayToday
    if (g.key === 'yesterday') return STR.dayYesterday
    if (g.key === 'week') return STR.dayWeek
    if (g.key === 'month') return STR.dayMonth
    return STR.dayOlder
  }
  if (!g.key) return by === 'project' ? STR.noProject : by === 'category' ? STR.noCategory : STR.other
  return g.label || g.key
}

function updateSegThumb(instant = false) {
  if (!els?.seg || !els?.segThumb) return
  const covers = { skills: els.tabSkills, side: els.tabSide }
  const active = covers[state.tab] ?? (state.mode === 'live' ? els.tabLive : els.tabHist)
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
  const opts = [
    { value: 'day', label: STR.grpDay },
    { value: 'project', label: STR.grpProject },
  ]
  if (state.projectCategories) {
    opts.push({ value: 'category', label: state.projectCategories.label || STR.grpCategory })
  }
  opts.push(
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

function reloadClosed() {
  if (!state.closed) return
  void loadHistory(false, { keep: true })
  void loadProjects()
  if (state.toolScan) void startToolScan()
}

function setClosed(on) {
  if (state.closed === on) return
  state.closed = on
  closePopover()
  if (state.toolScan) void stopToolScan()
  els.listPane.scrollTop = 0
  renderFilters()
  void loadHistory(false)
  void loadProjects()
  if (state.tools && state.query.trim()) void startToolScan()
}

const liveGroupOptions = () => [
  { value: 'project', label: STR.grpProject },
  { value: 'status', label: STR.grpStatus },
]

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
  const tabSkills = el(
    'button',
    { class: 'sb-seg-btn', type: 'button', role: 'tab', onclick: () => openSkills() },
    STR.skills,
  )
  const tabSideDot = el('span', { class: 'sb-side-dot', hidden: true })
  const tabSide = el(
    'button',
    { class: 'sb-seg-btn', type: 'button', role: 'tab', title: SIDE.tabTip, onclick: () => openSide() },
    SIDE.tab,
    tabSideDot,
  )
  const seg = el(
    'div',
    { class: 'sb-seg no-anim', role: 'tablist' },
    segThumb,
    tabHist,
    tabLive,
    tabSkills,
    tabSide,
  )

  const agyLogo = el('span', { class: 'start-pill-logo' })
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
    agyLogo,
    agyDot,
    agyPin,
    agyText,
    agyPct,
    agyChev,
  )

  const btnRefresh = el(
    'button',
    {
      class: 'ic-btn sb-refresh',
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
  // ADR-0160: the plugin switches no other plugin off, so it says how to. The note folds in and out, so the list
  // under it never jumps.
  const copiesStrip = el(
    'div',
    { class: 'sb-fold' },
    el('div', { class: 'sb-fold-in' }, el('div', { class: 'sb-strip warn', role: 'status' }, STR.twoCopies)),
  )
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
  const scopeNewN = el('span', { class: 'scope-n' })
  const scopeNew = el(
    'button',
    { class: 'scope-pill', type: 'button', hidden: true, onclick: () => setLiveScope('new') },
    STR.liveNew,
    scopeNewN,
  )
  const btnFoldAll = el('button', {
    class: 'ic-btn',
    type: 'button',
    onclick: () => foldAllLive(),
  })
  const liveByLabel = el('span', { class: 'f-menu-label' })
  const btnLiveBy = el(
    'button',
    {
      class: 'f-chip f-menu-btn',
      type: 'button',
      'aria-label': STR.groupBy,
      title: STR.groupBy,
      'aria-haspopup': 'listbox',
      'aria-expanded': 'false',
      onclick: (ev) => {
        ev.stopPropagation()
        togglePopover('group', ev.currentTarget)
      },
    },
    liveByLabel,
    el('span', { class: 'f-menu-chev', 'aria-hidden': 'true' }, svgIcon('chevDown', 12)),
  )
  const liveFilters = el(
    'div',
    { class: 'sb-filters live-filters', hidden: true },
    scopeAll,
    scopeAttn,
    scopeNew,
    scopeHere,
    el('span', { class: 'live-tools' }, btnFoldAll, btnLiveBy),
  )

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

  const chipClosed = el('button', {
    class: 'f-chip',
    type: 'button',
    title: STR.closedTip,
    onclick: () => setClosed(!state.closed),
  })

  const sinceLabel = el('span', { class: 'f-menu-label', text: STR.since30d })
  const btnSince = el(
    'button',
    {
      class: 'f-chip f-menu-btn',
      type: 'button',
      'aria-label': STR.timeRange,
      title: STR.timeRange,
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

  const groupLabelEl = el('span', { class: 'f-menu-label', text: STR.grpDay })
  const btnGroup = el(
    'button',
    {
      class: 'f-chip f-menu-btn',
      type: 'button',
      'aria-label': STR.groupBy,
      title: STR.groupBy,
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

  const histFilters = el(
    'div',
    { class: 'sb-filters' },
    chipHere,
    chipClosed,
    btnSince,
    btnGroup,
    activeFilterChip,
  )

  const nextBar = el('button', {
    class: 'next-bar',
    type: 'button',
    title: STR.nextTip,
    onclick: () => goNext(),
  })
  const nowBar = el('button', {
    class: 'now-bar',
    type: 'button',
    title: STR.nowTip,
    onclick: () => showFrontRow(),
  })
  const searchArea = el(
    'div',
    { class: 'sb-search-area' },
    searchBox,
    liveFilters,
    histFilters,
    nowBar,
    nextBar,
  )

  const projPane = el('aside', { class: 'sb-proj-pane', 'aria-label': STR.allProjects })
  const listPane = el('main', { class: 'sb-list-pane', role: 'list' })
  const readerPane = el('section', { class: 'sb-reader-pane', 'aria-label': STR.viewConv })
  const body = el('div', { class: 'sb-body' }, projPane, listPane, readerPane)

  const popover = el('div', { class: 'popover', hidden: true })
  const toastEl = el('div', { class: 'sb-toast', role: 'status', 'aria-live': 'polite' })

  skills ??= createSkillsView({
    el,
    svgIcon,
    morph,
    request: (name, params) => orca.plugin.request(name, params),
    insertSkill: orca?.host?.has?.('chat.insertInput')
      ? (skill) => orca.host.call('chat.insertInput', { skill })
      : null,
    zh: ZH,
    opened: (key, open) => {
      if (open !== undefined) {
        prefs.skillsOpen[key] = open
        savePrefs()
      }
      return prefs.skillsOpen[key]
    },
    mostUsed: (names) => {
      if (names && names.join() !== prefs.skillsUsed.join()) {
        prefs.skillsUsed = names
        savePrefs()
      }
      return prefs.skillsUsed
    },
  })
  start ??= createStartView({
    el,
    svgIcon,
    logo: {
      mark: (id) => familyBadge(id),
      title: (id) => FAMILY_NAMES[id] ?? start.family(id)?.title ?? id,
    },
    request: (name, params) => orca.plugin.request(name, params),
    text: START,
    until: formatResetDuration,
    popup: toast,
    close: () => state.openPopover === 'agy' && closePopover(false, true),
    isOpen: () => state.openPopover === 'agy',
    busyElsewhere: () => Boolean(state.agyLaunchingKey),
    where: () => ({
      ...(state.snapshot.workspacePath ? { cwd: state.snapshot.workspacePath } : {}),
      ...(state.snapshot.workspaceId ? { id: state.snapshot.workspaceId } : {}),
    }),
    takeChat: (orcaChat) => {
      const same = JSON.stringify(state.snapshot.orcaChat) === JSON.stringify(orcaChat)
      state.snapshot.orcaChat = orcaChat
      return !same
    },
    kept: () => prefs.startAi,
    keep: (id) => {
      prefs.startAi = id
      savePrefs()
    },
    redraw: ({ moved = false } = {}) => {
      renderHeader()
      if (state.openPopover === 'agy') redrawStart(moved)
    },
  })
  hand ??= createHandoverView({
    el,
    text: HAND,
    gap: ZH ? '' : ' ',
    request: (name, params) => orca.plugin.request(name, params),
    badge: (family) => familyBadge(family),
    name: (family) => FAMILY_NAMES[family] ?? family,
    until: formatResetDuration,
    popup: toast,
    copy: (text) => void copyPlainText(text, STR.copyCmd),
    open: () => openPopoverAt('handover', null),
    close: () => state.openPopover === 'handover' && closePopover(false, true),
    redraw: () => state.openPopover === 'handover' && redrawHandover(),
    changed: () => renderList(),
    jump: (row) => void (row.openKind ? doOpenLive(row) : toast(STR.outsidePreview)),
    restart: (row) => {
      state.restartTarget = row
      openPopoverAt('restart', null)
    },
    addAccount: () => void orca.plugin.request('panel.openFull'),
  })
  side ??= createSideView({
    el,
    svgIcon,
    morph,
    mdBlockNode,
    familyBadge,
    familyName: (family) => FAMILY_NAMES[family] ?? family,
    request: (name, params, timeoutMs) => orca.plugin.request(name, params, timeoutMs ? { timeoutMs } : {}),
    copyText: async (text) =>
      (await orca.plugin.request('clipboard.copy', { text }).catch(() => null))?.copied === true,
    text: SIDE,
    kept: () => ({
      tabs: prefs.sideTabs,
      wait: prefs.sideWait,
      more: prefs.sideMore,
    }),
    keep: ({ tabs, wait, more }) => {
      if (
        JSON.stringify([tabs, wait, more]) ===
        JSON.stringify([prefs.sideTabs, prefs.sideWait, prefs.sideMore])
      )
        return
      prefs.sideTabs = tabs
      prefs.sideWait = wait
      prefs.sideMore = more
      savePrefs()
    },
    sessions: () => state.snapshot.sessions,
    // WHY: a list that could not be read says nothing of a session that is not in it.
    sessionsRead: (well = false) => (well ? state.liveKnown : state.liveLoaded),
    openHistory: () => setMode('history'),
    openLink: (href) => {
      if (/^(https?:\/\/|mailto:)/i.test(href)) void orca?.shell?.openExternal?.(href)
    },
    // ADR-0150, §3.64 item 19: the conversation in the reader can be quoted too.
    reading: (at) => {
      const box = at?.closest('.reader-msgs')
      return box && askable(state.readerData?.session) && state.readerData.session.account
        ? { box, host: els.body, view: box }
        : null
    },
    openReading: (then) => {
      const read = state.readerData?.session
      if (!read) return
      const s = read._live ? read : resolveHistoryRow(read)
      closePopover()
      showTab('side')
      renderHeader()
      then(s)
    },
    whenLabel,
    badge: ({ busy = false, fresh = false, waits = false }) => {
      els.tabSideDot.hidden = !busy && !fresh
      els.tabSideDot.classList.toggle('busy', busy && !fresh)
      els.tabSideDot.title = waits ? SIDE.needsYou : fresh ? SIDE.unread : SIDE.answering
    },
  })
  const setup = el('main', { class: 'sb-setup', hidden: true })
  root.replaceChildren(
    head,
    copiesStrip,
    warnStrip,
    indexStrip,
    noticeStrip,
    searchArea,
    body,
    skills.node,
    side.node,
    setup,
    popover,
    toastEl,
  )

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
    tabSkills,
    tabSide,
    tabSideDot,
    searchArea,
    agyPill,
    agyLogo,
    agyDot,
    agyPin,
    agyText,
    agyPct,
    agyChev,
    btnRefresh,
    btnFull,
    copiesStrip,
    warnStrip,
    indexStrip,
    noticeStrip,
    setup,
    searchInput,
    searchClear,
    kbdSlash,
    searchFilterBtn,
    searchFilterBadge,
    nextBar,
    nowBar,
    liveFilters,
    scopeAll,
    scopeAllN,
    scopeHere,
    scopeHereText,
    scopeHereN,
    scopeAttn,
    scopeAttnN,
    scopeNew,
    scopeNewN,
    histFilters,
    chipHere,
    chipClosed,
    btnSince,
    sinceLabel,
    btnGroup,
    groupLabelEl,
    btnFoldAll,
    btnLiveBy,
    liveByLabel,
    activeFilterChip,
    projPane,
    listPane,
    readerPane,
    body,
    popover,
    toast: toastEl,
  }
}

/** ADR-0154: the next draw orders and folds Running anew; until then nothing in it moves by itself. */
function freshLive() {
  readHere.clear()
  state.liveShown = []
  state.liveFold.clear()
  state.scopeFold = {}
  state.asleepOpen.clear()
}

function setLiveBy(by) {
  if (state.liveBy === by) return
  freshLive()
  state.liveBy = by
  prefs.liveBy = by
  savePrefs()
  renderFilters()
  els.listPane.scrollTop = 0
  renderList(true, true)
}

function setLiveScope(scope) {
  if (state.liveScope === scope) return
  freshLive()
  state.liveScope = scope
  prefs.liveScope = scope
  savePrefs()
  renderFilters()
  renderList(true)
}

let skills = null
let side = null
let start = null
let hand = null
const agyErrorShown = { text: '' }

/** ADR-0140, ADR-0150: covers the session lists with the Skills or the Side Chat view, or shows them again (''). */
function showTab(tab) {
  state.tab = tab
  prefs.tab = tab
  savePrefs()
  root.classList.toggle('mode-skills', tab === 'skills')
  root.classList.toggle('mode-side', tab === 'side')
  if (tab === 'skills') skills.show()
  else skills.hide()
  if (tab !== 'side') side.hide()
}

/** ADR-0150: `row` is the session the user asks about; without one it is the AI in front in Orca. */
function openSide(row) {
  closePopover()
  if (state.tab !== 'side') {
    showTab('side')
    renderHeader()
  }
  void side.show(row)
}
const askable = (row) => Boolean(row?.sessionId) && !row.sessionId.startsWith('sleeping:')

/** ADR-0140: `search` is the shortcut, which puts the keyboard into the search box where Orca lets the panel have it. */
function openSkills(search = false) {
  if (state.tab !== 'skills') {
    closePopover()
    showTab('skills')
    renderHeader()
  }
  if (search) skills.focusSearch()
}

function setMode(mode) {
  const back = state.tab
  if (back) showTab('')
  if (state.mode === mode) {
    if (back) {
      renderHeader()
      askFront()
    }
    return
  }
  freshLive()
  state.mode = mode
  prefs.mode = mode
  savePrefs()
  if (!isWide()) state.readerOpen = false
  closePopover()
  renderHeader()
  renderFilters()
  renderList(true)
  renderReader(false)
  askFront()
  if (mode === 'history' && !state.history && !state.historyLoading) {
    void loadHistory(false)
    void loadProjects()
  } else if (mode === 'history') reloadClosed()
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

// ADR-0131: `total` counts only the listed rows, without folded groups and those behind "Show N more".
const historyCount = (h) =>
  h?.groups?.length ? h.groups.reduce((n, g) => n + (Number(g.sessions) || 0), 0) : h?.total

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

// ADR-0131: `keep`: as many rows as are on screen, drawn over them, so a group that folds or grows moves nothing else.
const filterKey = () =>
  JSON.stringify([
    state.query.trim(),
    state.since,
    state.family,
    state.account,
    effectiveProjectFilter(),
    state.category,
    effectiveGroupBy(),
    state.scripts,
    state.closed,
  ])

async function loadHistory(append, { keep = false, need = 0 } = {}) {
  if (append && (state.historyMore || !hasMoreHistory())) return false
  // WHY: after a fold whose answer never came, the rows are not the first ones of any one list, so none can follow them.
  if (append && !state.keepLoading && state.history._patched)
    return loadHistory(false, { keep: true, need: PAGE_SIZE })
  if (append && state.keepLoading) {
    state.moreAfterKeep = true
    return false
  }
  const seq = append ? state.historySeq : ++state.historySeq
  const [askedAt, ranThen] = [Date.now(), state.runningIds]
  if (append) state.historyMore = true
  else {
    state.historyLoading = !keep
    state.keepLoading = keep
    state.historyError = null
  }
  if (!keep) {
    if (!append) foldedRows.clear()
    renderList(true)
  }
  let failed = false
  try {
    const _filter = filterKey()
    const project = effectiveProjectFilter()
    if (!append) state.hereAsked = hereKey()
    const group = effectiveGroupBy()
    const folded = [...keysOf(group, histFold)]
    const query = {
      ...(state.query.trim() ? { q: state.query.trim() } : {}),
      ...(state.closed ? { closed: true, since: '30d' } : { since: state.since }),
      ...(state.family ? { family: state.family } : {}),
      ...(state.account ? { account: state.account } : {}),
      ...(project ? { project } : {}),
      ...(state.onlyHere ? { here: true } : {}),
      ...(state.category ? { category: state.category } : {}),
      group,
      ...(folded.length ? { collapsed: folded } : {}),
      ...(group === 'project' ? { perGroup: PER_GROUP, expanded: [...keysOf(group, histOpen)] } : {}),
      ...(state.scripts ? { scripts: true } : {}),
    }
    const ask = (limit, offset, more) =>
      orca.plugin.request('history.list', { ...query, limit, offset, append: more })
    const want = keep ? Math.max(PAGE_SIZE, (state.history?.rows.length || 0) + need) : PAGE_SIZE
    const from = append && state.history ? state.history.rows.length : 0
    let res = await ask(Math.min(want, MAX_LIMIT), from, append)
    while (keep && seq === state.historySeq && res?.ok && res.rows?.length < Math.min(want, res.total || 0)) {
      const next = await ask(Math.min(want - res.rows.length, MAX_LIMIT), res.rows.length, true)
      if (!next?.ok) res = next
      else if (!next.rows?.length) break
      else res = { ...next, rows: [...res.rows, ...next.rows] }
    }
    if (seq !== state.historySeq || res?.cancelled) return
    if (!res?.ok) {
      failed = true
      if (keep) toast(res?.error || STR.errLoad)
      else state.historyError = res?.error || STR.errLoad
      return true
    }
    state.historyError = null
    const nextRows = Array.isArray(res.rows) ? res.rows : []
    if (query.closed) for (const r of nextRows) r._endedAt = askedAt
    if (append && state.history) {
      const seen = new Set(state.history.rows.map((r) => r.key))
      const merged = [...state.history.rows, ...nextRows.filter((r) => !seen.has(r.key))]
      state.history = { ...res, rows: merged, _group: group, _filter }
    } else {
      state.history = { ...res, rows: nextRows, _group: group, _filter }
    }
    scheduleIndexPoll()
    if (!state.selectedKey && state.mode === 'history' && state.history.rows.length && isWide()) {
      void selectAndRead(state.history.rows[0], false)
    }
  } catch (err) {
    if (seq !== state.historySeq) return
    failed = true
    if (keep) toast(err instanceof Error ? err.message : STR.errLoad)
    else state.historyError = err instanceof Error ? err.message : STR.errLoad
  } finally {
    if (seq === state.historySeq) {
      const by = effectiveGroupBy()
      for (const k of state.groupBusy)
        if (!state.history?.rows.some((r) => (r.group || '') === k)) keysOf(by, histFold).add(k)
      state.groupBusy.clear()
      for (const [k, had] of growing)
        if ((state.history?.rows || []).filter((r) => (r.group || '') === k).length <= had)
          keysOf(by, histOpen).delete(k)
      growing.clear()
      state.keepLoading = false
      state.historyLoading = false
      state.historyMore = false
      renderHeader()
      renderIndexStrip()
      renderList(true, keep)
      if (state.moreAfterKeep && !append) {
        state.moreAfterKeep = false
        if (!failed) void loadHistory(true)
      }
    }
  }
  // ADR-0133: a session ended or ran again while this was on its way.
  if (!failed && seq === state.historySeq && ranThen !== state.runningIds) reloadClosed()
  return seq === state.historySeq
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
      ...(state.closed ? { closed: true, since: '30d' } : { since: state.since }),
      ...(state.family ? { family: state.family } : {}),
      ...(state.account ? { account: state.account } : {}),
      ...(state.scripts ? { scripts: true } : {}),
    })
    if (seq !== state.projectsSeq || !res?.ok) return
    state.projects = Array.isArray(res.projects) ? res.projects : []
    const by = effectiveGroupBy()
    state.projectCategories = res.categories || null
    renderFilters()
    renderProjectsPane()
    if ((state.history || state.historyLoading) && effectiveGroupBy() !== by) void loadHistory(false)
  } catch {}
}

async function startToolScan() {
  const q = state.query.trim()
  if (!q) return
  const tag = ++state.toolSeq
  state.toolScan = { job: '', done: 0, total: 0, hits: [], finished: false, askedAt: Date.now() }
  renderList(true)
  try {
    const skip = (state.history?.rows || []).map((r) => r.key).slice(0, 500)
    const project = effectiveProjectFilter()
    const res = await orca.plugin.request('history.tools.start', {
      q,
      ...(state.closed ? { closed: true, since: '30d' } : { since: state.since }),
      ...(state.family ? { family: state.family } : {}),
      ...(state.account ? { account: state.account } : {}),
      ...(project ? { project } : {}),
      ...(state.onlyHere ? { here: true } : {}),
      ...(state.category ? { category: state.category } : {}),
      ...(state.scripts ? { scripts: true } : {}),
      skip,
      tag,
    })
    if (tag !== state.toolSeq) return
    if (res?.ok && state.toolScan) state.toolScan.job = res.job || ''
    else if (state.toolScan) {
      state.toolScan.finished = true
      state.toolScan.error = res?.error || 'Tool scan failed.'
    }
  } catch (err) {
    if (tag !== state.toolSeq) return
    if (state.toolScan) {
      state.toolScan.finished = true
      state.toolScan.error = err instanceof Error ? err.message : 'Tool scan failed.'
    }
  }
  renderList(true)
}

async function stopToolScan() {
  const job = state.toolScan?.job
  state.toolSeq++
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

// ADR-0130: drops the read under way, with the busy mark it holds, so its late answer changes nothing.
function dropRead() {
  state.readerSeq++
  state.readerLoading = false
  if (state.readerHoldsBusy) state.busyKey = null
  state.readerHoldsBusy = false
  state.readerBusy = null
}

// ADR-0130: `byUser`: the user opened it, so its reply is read once the conversation that holds it is on screen.
async function selectAndRead(row, openNarrow, byUser = false) {
  const key = row.key || `${row.account || ''}\u0000${row.sessionId}`
  const match = row._live ? row : matchLiveSession(row)
  const live = match ? { ...match } : null
  const replyAt = live?.lastReply?.at || ''
  const ref = live?.seenRef || row.seenRef || ''
  const holdsReply = (d) => d?.key === key && d.ref === ref && (!replyAt || d.replyAt === replyAt)
  const read = () => {
    if (byUser && live) void markReplies([live])
  }
  const again = state.readerData?.key === key && !state.readerError
  const sameRow = again && holdsReply(state.readerData)
  state.selectedKey = key
  state.readerTarget = row
  syncRowClassesInPlace()
  if (sameRow) {
    if (state.readerBusy) dropRead()
    syncRowClassesInPlace()
    if (openNarrow && !state.readerOpen) {
      state.readerOpen = true
      renderReader(false)
    }
    read()
    return
  }
  state.readerFindOpen = false
  state.readerFindText = ''
  state.readerOpenMsgs = {}
  state.readerOpenPreambles = {}
  state.readerExpandedTools = {}
  state.readerError = null
  dropRead()

  if (String(row.sessionId || '').startsWith('sleeping:')) {
    state.readerData = {
      key,
      session: { ...row, key, accountLabel: row.accountLabel || row.account, _sleeping: true },
      messages: [],
      total: 0,
    }
    state.readerLoading = false
    if (openNarrow) state.readerOpen = true
    renderReader(false)
    if (live?.lastReply) read()
    return
  }

  const cached = readerCache.get(key)
  if (cached && holdsReply(cached)) {
    state.readerData = cached
    state.readerLoading = false
    if (openNarrow) state.readerOpen = true
    renderReader(true)
    read()
    return
  }

  const seq = state.readerSeq
  state.readerBusy = key
  state.readerLoading = true
  // WHY: in wide dual-pane mode show loading skeleton right away; in narrow mode wait for the first answer so it opens at final size (AGENTS.md).
  if (isWide()) {
    if (!again) state.readerData = null
    state.readerSlow = false
    // WHY: most answers come sooner than this, so what is on screen changes once, with no skeleton in between.
    setTimeout(() => {
      if (seq !== state.readerSeq || !state.readerLoading) return
      state.readerSlow = true
      renderReader(false)
    }, 180)
  } else if (!state.busyKey) {
    state.busyKey = key
    state.readerHoldsBusy = true
  }
  try {
    const res = await orca.plugin.request('history.show', {
      ...(row.key ? { key: row.key } : {}),
      sessionId: row.sessionId,
      ...(row.account ? { account: row.account } : {}),
      ...(ref ? { ref } : {}),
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
    const messages = res.messages || []
    const shown =
      replyAt && messages.some((m) => m.role === 'assistant' && Date.parse(m.at) >= Date.parse(replyAt))
    const data = {
      key,
      ref,
      session: mergedSession,
      messages,
      total: res.total || 0,
      before: res.before,
      ...(shown ? { replyAt } : {}),
    }
    putReaderCache(key, data)
    state.readerData = data
    if (openNarrow) state.readerOpen = true
    if (shown) read()
  } catch (err) {
    if (seq !== state.readerSeq) return
    state.readerData = null
    state.readerError = err instanceof Error ? err.message : 'Could not open conversation.'
    if (openNarrow) toast(state.readerError)
  } finally {
    if (seq === state.readerSeq) {
      state.readerLoading = false
      state.readerBusy = null
      if (state.readerHoldsBusy) state.busyKey = null
      state.readerHoldsBusy = false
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
      ...(d.ref ? { ref: d.ref } : {}),
      before: d.before,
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
  const { missing } = state.snapshot
  if (missing) renderSetup()
  else if (state.tab === 'skills') void skills.refresh()
  else if (state.tab === 'side') void side.show()
  try {
    const snap = await orca.plugin.request('sessions.refresh')
    freshLive()
    state.setupTried = missing && snap?.missing === true
    applySnapshot(snap, true)
    if (!missing) await Promise.all([loadHistory(false), loadProjects()])
  } catch (err) {
    toast(err instanceof Error ? err.message : STR.errLoad)
  } finally {
    state.refreshing = false
    els.btnRefresh.classList.remove('spinning')
    if (missing) renderSetup()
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
            ...(row.seenRef ? { ref: row.seenRef } : {}),
            as,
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

/** ADR-0159: the worker marks what it opened as read; the row stays under the pointer when that comes back. */
function keepPlace(s) {
  if (s?.unread) readHere.add(replyKey(s))
}

/** ADR-0159: the row "Next" goes to, as the worker says, so the panel and the status bar go to the same one. */
function nextRow() {
  const { next, sessions } = state.snapshot
  return next ? sessions.find((s) => s.sessionId === next.sessionId && s.seenRef === next.ref) : undefined
}

/** ADR-0172: the session of the tab in front in Orca; known only where it is asked about, and none when two rows fit. */
function frontRow() {
  const at = state.mode === 'live' && state.front?.row
  if (!at) return undefined
  const found = (state.snapshot.sessions || []).filter(
    (s) => s.sessionId === at.sessionId && (s.seenRef || '') === (at.ref || ''),
  )
  return found.length === 1 ? found[0] : undefined
}
const isFront = (s) => s === frontRow()
const watchesFront = () =>
  state.mode === 'live' &&
  !state.tab &&
  !document.hidden &&
  !state.snapshot.missing &&
  !(state.closed && state.query.trim()) &&
  !(state.readerOpen && !isWide())

/**
 * ADR-0172: Orca tells a plugin nothing when another tab comes to the front, so Running asks while it is on screen. One
 * question at a time: what comes meanwhile asks once more after it, a `tick` is left out, and after a `jump` the answer
 * under way is of the tab before it.
 */
function askFront(why = '') {
  if (why === 'jump') state.frontOld = state.frontAsked
  if (!watchesFront()) return
  if (state.frontAsked) {
    if (why !== 'tick') state.frontAgain = true
    return
  }
  state.frontAsked = true
  const done = (got) => {
    const { frontAgain: again, frontOld: old } = state
    Object.assign(state, { frontAsked: false, frontAgain: false, frontOld: false })
    state.frontLost = got?.kind ? 0 : state.frontLost + 1
    // WHY: one lost answer is a worker that starts again; after more, the last one may name a tab the user has left.
    const now = got?.kind ? got : state.frontLost >= 3 ? { row: null, kind: 'other', cutOff: true } : null
    if (now && !old && watchesFront() && JSON.stringify(now) !== JSON.stringify(state.front)) {
      state.front = now
      renderNow(isLiveViewOnly())
      renderList(false, true)
    }
    if (again) askFront()
  }
  orca.plugin.request('sessions.front', {}, { timeoutMs: FRONT_LOST_MS }).then(done, () => done(null))
}

/** ADR-0172: brings the row of the tab in front into view; it moves the list only because the user asked. */
function showFrontRow() {
  const s = frontRow()
  if (!s) return
  if (!matchesLive(s, [])) setLiveScope('all')
  const at = state.liveIn.get(groupRowId(s))
  if (at?.folded) {
    if (state.liveBy === 'project') setLiveFold(at.key, false)
    else {
      prefs.collapsed[at.key] = false
      savePrefs()
    }
  }
  renderList(true, true)
  const row = findRowEl(`${s.account || ''}\u0000${s.sessionId}`)
  if (!row) return
  row.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' })
  row.focus({ preventScroll: true })
}

function goNext() {
  const s = nextRow()
  if (!s) {
    toast(STR.nothingNext)
    return
  }
  if (state.busyKey) return
  if (s.openKind) {
    void doOpenLive(s)
    return
  }
  toast(STR.outsidePreview)
  void orca.plugin.request('sessions.pass', { sessionId: s.sessionId, ref: s.seenRef }).catch(() => {})
  const key = `${s.account || ''}\u0000${s.sessionId}`
  void selectAndRead({ ...s, key, accountLabel: s.account, _live: true }, true, true)
}

// ADR-0132: a session that ended is one click from running again, wherever that was noticed.
function offerResume(row) {
  toast(STR.justEnded, {
    text: STR.resume,
    run: () => void doOpenOrResumeHistory({ ...row, live: false, action: 'resume', _ended: true }),
  })
}

async function doOpenLive(session) {
  const sessionId = typeof session === 'string' ? session : session?.sessionId
  if (!sessionId || state.busyKey) return
  const key = typeof session === 'object' ? `${session.account || ''}\u0000${sessionId}` : null
  const target = typeof session === 'object' ? { ...session } : null
  state.busyKey = `open:${sessionId}`
  state.jumpingKey = key
  // WHY: Orca shows the other tab before it answers the jump.
  state.frontOld = state.frontAsked
  keepPlace(target)
  syncRowClassesInPlace()
  renderReader(false)
  try {
    const res = await orca.plugin.request('sessions.open', {
      sessionId,
      ...(session.seenRef ? { ref: session.seenRef } : {}),
    })
    if (res?.code === 'ended') {
      offerResume({ ...target, sessionId, key: res.key })
      return
    }
    if (!res?.ok) {
      toast(STR.openErr[res?.code] || res?.error || 'Could not switch in Orca.')
      return
    }
    const folder = typeof session === 'object' && session?.cwd ? shortFolder(session.cwd) : ''
    toast(res.kind === 'tab' ? STR.switchedTab : STR.switchedWs(folder))
    askFront('jump')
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

// ADR-0131: `jumpOnly`: the control said Jump, so it must not start a session that ended since it was drawn.
async function doOpenOrResumeHistory(rawRow, surface, jumpOnly = false) {
  const row = resolveHistoryRow(rawRow)
  if (!row || state.busyKey) return
  // ADR-0132: a row that lost its tab still asks the worker, which looks again before it says "ended".
  const isJump = !surface && (jumpOnly || row.action === 'open')
  const match = isJump ? matchLiveSession(row) : null
  const target = match ? { ...match } : null
  state.busyKey = row.key
  // WHY: a button left in the last message could not act while this runs.
  els.toast?.classList.remove('show')
  if (isJump) state.jumpingKey = row.key
  state.frontOld = state.frontAsked
  keepPlace(target)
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
      } else if (res.bot) {
        toast(STR.reopened(res.bot))
      } else {
        // WHY: a button kept from an earlier draw holds that draw's row, not the one the list shows now.
        const lists = [state.history?.rows, state.toolScan?.hits, ...foldedRows.values(), [rawRow]]
        for (const r of new Set(lists.flatMap((l) => l || []).filter((x) => x.key === rawRow.key))) {
          if (r.action === 'resume' && !r.botChat) r.action = 'started'
          if (!res.switched) r.hasTab = Boolean(res.hasTab)
        }
        const place = row.projectName || shortFolder(row.cwd)
        toast(
          res.switched
            ? res.kind === 'workspace'
              ? STR.switchedWs(place)
              : STR.switchedTab
            : surface === 'chat'
              ? STR.openChat
              : STR.started,
        )
      }
      askFront('jump')
      return
    }
    if (res?.code === 'ended') {
      offerResume({ ...rawRow, key: res.key })
      return
    }
    if (res?.code === 'orca-refused') {
      toast(STR.reopenRefused, {
        text: STR.openTerm,
        run: () => void doOpenOrResumeHistory(rawRow, 'terminal'),
      })
      return
    }
    if (res?.continueCommand) {
      state.manualCopy = { title: res.error || 'Could not resume in Orca', text: res.continueCommand }
      openPopoverAt('manual', null)
    } else {
      toast(STR.openErr[res?.code] || res?.error || 'Could not open session.')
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

async function doRebindChat(row) {
  if (state.busyKey) return
  state.busyKey = `rebind:${row.sessionId}`
  renderList(true)
  try {
    const res = await orca.plugin.request('orca.rebindChat', { sessionId: row.sessionId })
    toast(res?.ok ? STR.rebound(res.accountLabel) : res?.error || STR.rebindFailed)
  } catch {
    toast(STR.rebindFailed)
  } finally {
    state.busyKey = null
    renderList(true)
  }
}

async function copyPlainText(text, fallbackTitle, anchor = null) {
  if (!text) return false
  let copied = false
  try {
    const res = await orca.plugin.request('clipboard.copy', { text })
    copied = Boolean(res?.ok && res?.copied)
  } catch {}
  if (!copied && typeof navigator?.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text)
      copied = true
    } catch {}
  }
  if (!copied && fallbackTitle) {
    state.manualCopy = { title: fallbackTitle, text }
    openPopoverAt('manual', anchor)
  }
  return copied
}

function renderHeader() {
  const sessions = state.snapshot.sessions || []
  const needsCount = sessions.filter((s) => s.status === 'needs-you').length
  const newCount = sessions.filter((s) => s.unread).length
  const running = runningCount(sessions)
  const histTotal = historyCount(state.history)
  const oc = state.snapshot.orcaChat
  const compactHist = compactCount(histTotal)
  const agyInfo = oc?.supported ? analyzeOrcaChat(oc) : null
  const activePct =
    agyInfo?.activeOpt &&
    typeof agyInfo.activeOpt.remainingPercent === 'number' &&
    Number.isFinite(agyInfo.activeOpt.remainingPercent)
      ? Math.round(agyInfo.activeOpt.remainingPercent)
      : null
  const agyChat = Boolean(oc?.supported && agyInfo && agyInfo.count >= 1)
  const startAi = start.current(agyChat)
  const sig = JSON.stringify([
    startAi,
    start.failed(),
    start.settled(),
    start.reading(),
    start.family(startAi)?.auto,
    start.family(startAi)?.accounts[0],
    state.mode,
    state.tab,
    running,
    needsCount,
    newCount,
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

  els.tabHist.setAttribute('aria-selected', String(!state.tab && state.mode === 'history'))
  els.tabLive.setAttribute('aria-selected', String(!state.tab && state.mode === 'live'))
  els.tabSkills.setAttribute('aria-selected', String(state.tab === 'skills'))
  els.tabSide.setAttribute('aria-selected', String(state.tab === 'side'))
  els.tabHistCount.textContent = compactHist
  els.tabLiveCount.textContent = String(running)
  const badge = needsCount || newCount
  const badgeTip = [
    needsCount ? `${STR.needsYou}: ${needsCount}` : '',
    newCount ? `${STR.liveNew}: ${newCount}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  for (const n of [els.tabAttnDot, els.tabAttn]) {
    n.hidden = badge === 0
    n.title = badgeTip
    n.classList.toggle('is-new', needsCount === 0)
  }
  els.tabAttn.textContent = String(badge)

  els.agyPill.hidden = !start.settled() || (!startAi && !start.failed() && !start.reading())
  const pinned = startAi === 'agy' && agyChat && oc.target?.mode === 'pinned'
  const next =
    (!pinned && start.family(startAi)?.auto?.label) || (startAi === 'agy' && oc?.target?.resolvedLabel)
  els.agyPill.title = next ? `${START.title} · ${next}` : START.title
  els.agyPill.setAttribute('aria-label', els.agyPill.title)
  if (els.agyLogo.dataset.ai !== startAi) {
    els.agyLogo.dataset.ai = startAi
    els.agyLogo.replaceChildren(...(startAi ? [familyBadge(startAi)] : []))
  }
  if (startAi !== 'agy' || !agyChat) renderStartPill(start.family(startAi))
  if (agyChat && agyInfo) {
    if (startAi === 'agy') renderAgyPill(oc, agyInfo, activePct)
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
                onclick: async (ev) => {
                  ev.stopPropagation()
                  const btn = ev.currentTarget
                  const copied = await copyPlainText(cmd, msg, btn)
                  if (copied) {
                    toast(STR.copied)
                    if (btn) {
                      btn.textContent = STR.copied
                      setTimeout(() => {
                        if (btn.isConnected) btn.textContent = STR.copySetup
                      }, 1400)
                    }
                  }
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

function renderAgyPill(oc, agyInfo, optPct) {
  const t = oc.target
  const known = !agyInfo.single && agyInfo.mode === 'auto' ? start.family('agy') : null
  const activePct = known?.auto
    ? (known.accounts.find((a) => a.ref === known.auto.ref)?.leftPercent ?? null)
    : optPct
  const resolved =
    known?.auto?.label ||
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
}

/** ADR-0153: the button shows the account Auto would start, or that this AI has none now. */
function renderStartPill(family) {
  els.agyPill.classList.remove('danger', 'pinned')
  els.agyPill.classList.toggle(
    'warn',
    Boolean(family && !family.auto && family.accounts.some((a) => a.state !== 'api')),
  )
  els.agyPill.classList.remove('single')
  els.agyDot.hidden = true
  els.agyPin.hidden = true
  els.agyText.replaceChildren(
    el('span', { class: 'agy-pill-target', text: family?.auto?.label ?? START.title }),
  )
  const left = family?.accounts.find((a) => a.ref === family.auto?.ref)?.leftPercent
  els.agyPct.hidden = left === undefined
  els.agyPct.textContent = left === undefined ? '' : `${left}%`
}

/** ADR-0152: the first screen of a user who has the plugin and not sideby. It covers every tab. */
function renderSetup() {
  const { missing } = state.snapshot
  root.classList.toggle('mode-setup', missing)
  els.setup.hidden = !missing
  if (!missing) {
    state.setupTried = false
    return
  }
  if (!els.setup.firstChild) {
    const copy = el(
      'button',
      {
        class: 'btn setup-copy',
        type: 'button',
        title: STR.setupCopy,
        'aria-label': STR.setupCopy,
        onclick: async () => {
          if (!(await copyPlainText(INSTALL_COMMAND, STR.setupCopy, copy))) return
          copy.classList.add('done')
          copy.replaceChildren(svgIcon('check'))
          els.setupSay.textContent = STR.copied
          setTimeout(() => {
            copy.classList.remove('done')
            copy.replaceChildren(svgIcon('copy'))
            els.setupSay.textContent = ''
          }, 1600)
        },
      },
      svgIcon('copy'),
    )
    els.setupStill = el('p', { class: 'setup-p setup-still', role: 'status' })
    els.setupGo = el('button', {
      class: 'btn btn-primary setup-go',
      type: 'button',
      onclick: () => void manualRefresh(),
    })
    els.setupSay = el('span', { class: 'setup-say', role: 'status' })
    els.setup.append(
      el(
        'div',
        { class: 'setup-card' },
        el('h1', { class: 'setup-title', text: STR.setupTitle }),
        el('p', { class: 'setup-p setup-what', text: STR.setupWhat }),
        el('p', { class: 'setup-p setup-how', text: STR.setupHow }),
        el('div', { class: 'setup-cmd' }, el('code', { class: 'setup-code', text: INSTALL_COMMAND }), copy),
        el('p', { class: 'setup-p setup-then', text: STR.setupThen }),
        el(
          'div',
          { class: 'setup-actions' },
          els.setupGo,
          el('button', {
            class: 'setup-about',
            type: 'button',
            text: STR.setupAbout,
            onclick: () => void orca?.shell?.openExternal?.(SIDEBY_URL),
          }),
        ),
        els.setupStill,
        els.setupSay,
      ),
    )
  }
  els.setupGo.textContent = state.refreshing ? STR.setupChecking : STR.setupRefresh
  els.setupGo.setAttribute('aria-busy', String(state.refreshing))
  const still = state.setupTried && !state.refreshing ? STR.setupStill : ''
  if (still || !state.refreshing) els.setupStill.textContent = still
  els.setupStill.classList.toggle('dim', state.refreshing)
}

let copiesKnown = false
function renderIndexStrip() {
  const h = state.history
  const building = h?.state === 'building'
  const two = Boolean(state.snapshot.twoCopies)
  if (state.liveLoaded && !copiesKnown) {
    // WHY: a panel that opens with the note has it at once; it folds only when it comes or goes later.
    copiesKnown = true
    els.copiesStrip.classList.add('at-once')
    els.copiesStrip.classList.toggle('open', two)
    void els.copiesStrip.offsetHeight
    els.copiesStrip.classList.remove('at-once')
  } else els.copiesStrip.classList.toggle('open', two)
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
  const err = state.snapshot.missing ? null : state.snapshot.error
  els.noticeStrip.hidden = !err
  if (err) {
    morphKids(els.noticeStrip, [
      el('span', { class: 'sb-strip-text', title: err, text: err }),
      el('button', {
        class: 'sb-strip-btn',
        type: 'button',
        text: STR.retry,
        onclick: () => void manualRefresh(),
      }),
    ])
  }
}

/** ADR-0172: one line that names the session the user looks at in Orca, also while its row is folded away or filtered out. */
function renderNow(liveOnly) {
  const bar = els.nowBar
  bar.hidden = !liveOnly || !state.snapshot.sessions.length
  const s = frontRow()
  const { front } = state
  const title = s
    ? s.title || s.label
    : !front
      ? ''
      : front.cutOff
        ? STR.nowCutOff
        : front.ai || front.kind === 'chat' || front.row
          ? STR.nowNew
          : STR.nowNoAi
  const where = s ? (s.bot ? s.place : livePlace(s, false)) : front?.workspace || ''
  const place = where === title ? '' : where
  const sig = JSON.stringify([Boolean(s), title, place, s?.family, s?.account])
  if (bar._sig === sig) return
  bar._sig = sig
  bar.disabled = !s
  bar.classList.toggle('is-none', !s)
  bar.replaceChildren(
    ...[
      el('span', { class: 'now-word', text: STR.currentTag }),
      s ? familyBadge(s.family, s.account) : null,
      el('span', { class: 'next-title', text: title }),
      place ? el('span', { class: 'next-why', text: place }) : null,
    ].filter(Boolean),
  )
  bar.setAttribute('aria-label', [`${STR.currentTag}: ${title}`, place].filter(Boolean).join(', '))
  bar.title = [title, place, s ? STR.nowTip : ''].filter(Boolean).join('\n')
}

/** ADR-0159: one line that names where the user is needed next, or says that nothing waits, so the list never moves. */
function renderNext(liveOnly) {
  const s = nextRow()
  els.nextBar.hidden = !liveOnly || !state.snapshot.sessions.length
  els.nextBar.disabled = !s
  els.nextBar.classList.toggle('is-clear', !s)
  if (!s) {
    if (els.nextBar._sig === '') return
    els.nextBar._sig = ''
    els.nextBar.classList.remove('is-needs')
    els.nextBar.removeAttribute('aria-label')
    els.nextBar.title = STR.nextTip
    els.nextBar.replaceChildren(
      svgIcon('check', 12),
      el('span', { class: 'next-title', text: STR.nothingNext }),
    )
    return
  }
  const needs = s.status === 'needs-you'
  const why = [needs ? whyText(s) : STR.newReply, s.bot ? s.place : s.projectName].filter(Boolean)
  const title = s.title || s.label
  const sig = JSON.stringify([needs, title, why])
  if (els.nextBar._sig === sig) return
  els.nextBar._sig = sig
  els.nextBar.classList.toggle('is-needs', needs)
  els.nextBar.replaceChildren(
    el('span', { class: 'next-word', text: STR.next }),
    stateGlyph(needs ? 'needs' : 'new'),
    el('span', { class: 'next-title', text: title }),
    el('span', { class: 'next-why', text: why.join(' · ') }),
    el('kbd', { class: 'next-key', 'aria-hidden': 'true', text: 'N' }),
  )
  els.nextBar.setAttribute('aria-label', `${STR.next}: ${title}, ${why.join(', ')}`)
  // WHY: a narrow panel has no room for the reason on the line.
  els.nextBar.title = `${title}\n${why.join(' · ')}\n${STR.nextTip}`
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
  const newCount = sessions.filter((s) => s.unread).length
  const byProject = state.liveBy === 'project'
  // WHY: the project in front is already the first group.
  if (byProject && state.liveScope === 'here') state.liveScope = 'all'
  if (state.liveScope === 'attn' && attnCount === 0) state.liveScope = 'all'
  if (state.liveScope === 'new' && !sessions.some(isNewReply)) state.liveScope = 'all'
  els.scopeNew.hidden = newCount === 0 && state.liveScope !== 'new'
  els.scopeNewN.textContent = String(newCount)
  els.scopeNew.classList.toggle('on', state.liveScope === 'new')

  els.scopeAllN.textContent = String(runningCount(sessions))
  els.scopeAll.classList.toggle('on', state.liveScope === 'all')

  const ws = state.snapshot.workspaceName
  els.scopeHere.hidden = byProject || (!ws && hereCount === 0)
  els.scopeHereText.textContent = root.clientWidth < 400 ? STR.scopeHereShort : STR.scopeHere
  els.scopeHere.title = ws ? `${STR.scopeHere}: ${ws}` : STR.scopeHere
  els.scopeHereN.textContent = String(hereCount)
  els.scopeHere.classList.toggle('on', state.liveScope === 'here')

  els.scopeAttn.hidden = attnCount === 0
  els.scopeAttnN.textContent = String(attnCount)
  els.scopeAttn.classList.toggle('on', state.liveScope === 'attn')

  els.liveByLabel.textContent = byProject ? STR.grpProject : STR.grpStatus
  renderNow(liveOnly)
  renderNext(liveOnly)

  els.chipHere.hidden = !ws
  if (ws) {
    els.chipHere.textContent = STR.here
    els.chipHere.title = `${STR.scopeHere}: ${ws}`
    els.chipHere.classList.toggle('on', state.onlyHere)
  }
  els.chipClosed.textContent = root.clientWidth < 400 ? STR.closedShort : STR.closedChip
  els.chipClosed.classList.toggle('on', state.closed)
  els.chipClosed.setAttribute('aria-pressed', String(state.closed))
  // ADR-0133: closed sessions have one order and 30 days, so a saved "Today" never hides one.
  els.btnSince.hidden = state.closed
  els.btnGroup.hidden = state.closed
  const curSince = sinceOptions().find((o) => o.value === state.since) || sinceOptions()[2]
  els.sinceLabel.textContent = curSince.label
  els.btnSince.setAttribute('aria-expanded', String(state.openPopover === 'since'))

  const gOpts = groupOptions()
  const activeGroup = state.groupBy === 'category' && !state.projectCategories ? 'day' : state.groupBy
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
        key: 'all',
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
        key: `project:${p.project}`,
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
            key: `category:${c}`,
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
  morphKids(els.projPane, nodes)
}

function whyText(s) {
  if (s.reason === 'host-waits') return STR.whyHost
  if (s.reason === 'message-to-approve') return STR.whyApprove
  if (s.reason === 'message-to-paste') return STR.whyPaste
  if (s.waitingFor?.urgent) return STR.whyUrgent
  if (s.waitingFor?.kind === 'deferred') return STR.whyDeferred
  if (s.reason === 'pending-decision') return STR.whyDecision
  return STR.needsYou
}

/** ADR-0159: a state is told by its shape as well as its color: a bubble that asks, a full dot, a turning ring. */
function stateGlyph(state) {
  // WHY: "needs you" and "working" are words in the row; the word for a new reply goes away under the row's buttons.
  const said = state === 'new' ? { role: 'img', 'aria-label': STR.newReply } : { 'aria-hidden': 'true' }
  const glyph = el('span', { class: `state-glyph ${state}`, ...said })
  if (state === 'needs') glyph.append(svgIcon('asks', 13))
  return glyph
}

const glyphOf = (s) =>
  s.status === 'needs-you' ? 'needs' : s.status === 'busy' ? 'busy' : s.unread ? 'new' : 'quiet'

function statusSignal(s, { glyph = false } = {}) {
  const status = s.status
  if (status === 'needs-you') return el('span', { class: 's-status-warn', text: whyText(s) })
  // ADR-0130: the age beside the title says when a new reply came; hosts that give no state (Codex, Grok, pi) are not called idle.
  if (status === 'unknown' || isNewReply(s)) return null
  if (status === 'busy') {
    return el('span', { class: 's-status-working' }, glyph ? stateGlyph('busy') : null, STR.working)
  }
  if (status === 'sleeping') return el('span', { class: 's-status-quiet', text: STR.sleeping })
  return el('span', { class: 's-status-quiet', text: STR.idle })
}

const CHIP_NOTE_MS = 6_000
const ROWS_SETTLE_MS = 350
// ADR-0136: by session and reply: the skills its row offers stay the same while that reply waits, so none moves under
// the pointer, and what came of a click stays until the session goes on.
const chipRows = new Map()
const chipSent = new Map()
const chipKey = (s) => `${s.seenRef} ${s.sessionId} ${s.lastReply?.at ?? ''}`

function pruneChips(sessions) {
  const waiting = new Set(sessions.filter((s) => s.waits).map(chipKey))
  for (const k of [...chipRows.keys()]) if (!waiting.has(k)) chipRows.delete(k)
  // WHY: a list that lacks the row (sideby just failed) says nothing about it, and an unclear send stays with its reply
  // even when the row stops waiting for a moment; otherwise the skill would be offered a second time.
  const now = new Map(sessions.map((s) => [`${s.seenRef} ${s.sessionId}`, s]))
  for (const [k, e] of [...chipSent]) {
    const s = now.get(e.row)
    if (s && (chipKey(s) !== k || (!s.waits && !(e.unclear && s.lastReply?.at)))) chipSent.delete(k)
  }
  while (chipSent.size > 200) chipSent.delete(chipSent.keys().next().value)
  const read = sessions.filter((s) => s.waits && s.skills)
  const some = read.some((s) => s.skills.length)
  if (read.length && prefs.chips !== some) {
    prefs.chips = some
    savePrefs()
  }
}

async function sendChip(s, c) {
  const key = chipKey(s)
  if (chipSent.has(key)) return
  const row = `${s.seenRef} ${s.sessionId}`
  const show = (entry) => {
    if (entry) chipSent.set(key, { ...entry, row })
    else chipSent.delete(key)
    renderList()
  }
  show({ text: STR.chipSending(c.call), tone: '' })
  const res = await orca.plugin
    .request('skills.send', {
      name: c.name,
      sessionId: s.sessionId,
      ref: s.seenRef,
      since: s.lastReply?.at ?? '',
    })
    .catch(() => null)
  const outcome = res?.outcome ?? 'unconfirmed'
  if (outcome === 'sent') return show({ text: STR.chipSent(c.call), tone: 'ok' })
  // WHY: only where nothing was typed may the row offer it again.
  const unclear = outcome !== 'skipped' && outcome !== 'failed'
  const text = STR.chipWhy[res?.reason] ?? STR.chipWhy[unclear ? 'no-answer' : 'send-failed']
  show({ text, tone: 'warn', unclear })
  if (!unclear) setTimeout(() => chipSent.get(key)?.text === text && show(null), CHIP_NOTE_MS)
}

function chipLine(s) {
  if (!s.waits) return null
  const key = chipKey(s)
  const note = chipSent.get(key)
  if (note)
    return el(
      'div',
      { class: 's-chips' },
      el('span', { key: 'note', class: `s-chip-note ${note.tone}`, role: 'status', text: note.text }),
    )
  if (!chipRows.has(key) && s.skills?.length) chipRows.set(key, rowSkills(s.skills, s.waits))
  const chips = chipRows.get(key) ?? (s.skills ? [] : undefined)
  if (chips ? !chips.length : !prefs.chips) return null
  return el(
    'div',
    { class: 's-chips' },
    ...(chips ?? []).map((c) =>
      el('button', {
        key: `chip ${c.name}`,
        class: 's-chip',
        type: 'button',
        title: STR.chipTip(c.call, c.hint),
        'aria-label': STR.chipTo(c.call, s.title || s.label),
        text: c.name,
        onclick: (ev) => {
          ev.stopPropagation()
          // WHY: rows move when a session starts to work, so the second click of a double click, or one right after a
          // move, could land on another session.
          if (ev.detail > 1 || performance.now() - state.rowsMovedAt < ROWS_SETTLE_MS) return
          void sendChip(s, c)
        },
        ondblclick: (ev) => ev.stopPropagation(),
      }),
    ),
  )
}

const askButton = (row) =>
  el(
    'button',
    {
      key: 'ask',
      class: 'ic-btn act-ic act-ask',
      type: 'button',
      title: SIDE.rowTip,
      'aria-label': SIDE.rowTip,
      onclick: (ev) => {
        ev.stopPropagation()
        openSide(row)
      },
    },
    svgIcon('ask', 13),
  )

/** ADR-0154: where a row works: its Project unless the heading says it, then its workspace where that has a name of its own. */
function livePlace(s, inProject) {
  if (s.bot) return s.place && s.place !== s.title ? s.place : ''
  const name = s.projectName || ''
  const own = s.place || (s.cwd && s.cwd !== s.project ? shortFolder(s.cwd).split(' / ').pop() : '')
  return [inProject ? '' : name, own === name ? '' : own].filter(Boolean).join(' / ')
}

function buildLiveRow(s, words, inProject) {
  const key = `${s.account || ''}\u0000${s.sessionId}`
  const selected = state.selectedKey === key
  const jumping = state.jumpingKey === key
  const copied = state.copiedKey === `live:${s.sessionId}`
  const busy = state.busyKey === `open:${s.sessionId}` || state.busyKey === key
  const front = state.front ? isFront(s) : s.isCurrent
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
    s.bot && !inProject ? el('span', { class: 's-badge neutral', text: 'Bot' }) : null,
    livePlace(s, inProject)
      ? el('span', { class: 's-meta-proj', text: livePlace(s, inProject), title: s.cwd })
      : null,
    !s.openKind && s.status !== 'sleeping'
      ? el('span', { class: 's-status-quiet', text: STR.outsideOrca })
      : null,
    statusSignal(s),
    s.waitingFor?.more
      ? el('span', { class: 's-status-quiet', text: STR.moreWaiting(s.waitingFor.more) })
      : null,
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
            key: 'tagChat',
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
    wide && s.openKind && !front
      ? el('button', {
          key: 'jump',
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
    askable(s) ? askButton(s) : null,
    !wide && !isSleeping
      ? el(
          'button',
          {
            key: 'viewConv',
            class: 'ic-btn act-ic',
            type: 'button',
            title: STR.viewConv,
            'aria-label': STR.viewConv,
            onclick: (ev) => {
              ev.stopPropagation()
              void selectAndRead(liveRowObj, true, true)
            },
          },
          svgIcon('eye', 12),
        )
      : null,
    el(
      'button',
      {
        key: 'copyIcon',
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
        key: 'more',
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

  const attention = s.status === 'needs-you' || isNewReply(s)
  const said = sessionSaid(s)
  const age = said?.at ? el('span', { class: 's-time', 'data-age': said.at, text: whenLabel(said.at) }) : null
  const fresh = s.unread ? el('span', { class: 's-new', 'aria-hidden': 'true', text: STR.newWord }) : null
  const jumpHint =
    !age && s.openKind && !front
      ? el('span', { class: 's-jump-hint', 'aria-hidden': 'true', text: '↗' })
      : null

  return el(
    'div',
    {
      class: `s-row is-live${selected ? ' selected' : ''}${jumping ? ' jumping' : ''}${s.unread ? ' unread' : ''}${front ? ' is-front' : ''}`,
      role: 'listitem',
      ...(front ? { 'aria-current': 'true' } : {}),
      tabindex: '0',
      'data-key': key,
      onclick: () => {
        if (isWide()) {
          void selectAndRead(liveRowObj, false, true)
          return
        }
        if (s.openKind) {
          void doOpenLive(s)
        } else {
          toast(STR.outsidePreview)
          void selectAndRead(liveRowObj, true, true)
        }
      },
      ondblclick: () => {
        if (s.openKind) void doOpenLive(s)
      },
    },
    el(
      'div',
      { class: 's-top' },
      stateGlyph(glyphOf(s)),
      familyBadge(s.family, s.account),
      el(
        'span',
        { class: 's-title', title: s.title || s.label },
        ...highlightNodes(s.title || s.label, words),
      ),
      front ? el('span', { class: 's-badge s-front', text: STR.currentTag }) : null,
      fresh,
      age,
      jumpHint,
      actions,
    ),
    said?.text
      ? el('div', { class: `s-said${attention ? '' : ' one-line'}`, title: said.text, text: said.text })
      : null,
    el('div', { class: 's-meta' }, ...metaNodes),
    s.canRebind
      ? el(
          'div',
          { class: 's-rebind' },
          el('button', {
            key: 'rebind',
            class: 'act-pill act-rebind',
            type: 'button',
            disabled: Boolean(state.busyKey?.startsWith('rebind:')),
            text: STR.rebind,
            title: STR.rebindTip,
            onclick: (ev) => {
              ev.stopPropagation()
              void doRebindChat(s)
            },
          }),
        )
      : null,
    hand?.rowLine(s) ?? null,
    chipLine(s),
  )
}

const placeText = (r, hideProject) =>
  [hideProject ? '' : r.projectName || shortFolder(r.cwd), r.branch].filter(Boolean).join(' / ')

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
    r.live ? statusSignal(matchLiveSession(r) || { status: r.liveStatus || 'busy' }, { glyph: true }) : null,
    r.action === 'elsewhere' ? el('span', { class: 's-status-quiet', text: STR.outsideOrca }) : null,
    placeText(r, hideProject)
      ? el('span', {
          class: 's-meta-proj',
          text: placeText(r, hideProject),
          title: [r.cwd || r.project, r.branch].filter(Boolean).join('\n'),
        })
      : null,
    r.messages ? el('span', { class: 's-meta-num', text: STR.msgs(r.messages) }) : null,
    r.children ? el('span', { class: 's-meta-num', text: STR.kids(r.children) }) : null,
    r.cwdGone ? el('span', { class: 's-meta-num', text: STR.dirGone }) : null,
  ].filter(Boolean)

  const primary = canJump
    ? el('button', {
        key: 'jump',
        class: 'act-pill act-jump',
        type: 'button',
        disabled: busy,
        text: STR.jump,
        title: r.openKind === 'workspace' ? STR.openOrcaWs : STR.openOrcaTab,
        onclick: (ev) => {
          ev.stopPropagation()
          void doOpenOrResumeHistory(rawRow, undefined, true)
        },
      })
    : r.action === 'resume'
      ? el('button', {
          key: 'resume',
          class: 'act-pill',
          type: 'button',
          disabled: busy,
          text: busy ? STR.opening : r.botChat ? STR.reopen : STR.resume,
          title: r.botChat ? STR.reopenTip : undefined,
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
            key: 'viewConv',
            class: 'ic-btn act-ic',
            type: 'button',
            title: STR.viewConv,
            'aria-label': STR.viewConv,
            onclick: (ev) => {
              ev.stopPropagation()
              void selectAndRead(r, true, true)
            },
          },
          svgIcon('eye', 12),
        )
      : null

  const chatBtn =
    normalizeFamily(r.family, r.account) === 'agy' && !r.live && !r.botChat
      ? el('button', {
          key: 'chat',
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
            key: 'copyIcon',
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
          key: 'copy',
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
        key: 'more',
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
  const at = r.closedAt || r.updatedAt
  const ageEl = at
    ? el('span', {
        class: 's-time',
        'data-age': at,
        'data-closed': r.closedAt ? '' : undefined,
        title: state.closed && !r.closedAt ? STR.closedUnknown : undefined,
        text: r.closedAt ? STR.closedAt(whenLabel(at)) : whenLabel(at),
      })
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
          void doOpenOrResumeHistory(rawRow, undefined, true)
          return
        }
        if (!isWide() && r.action === 'elsewhere') toast(STR.outsidePreview)
        void selectAndRead(r, !isWide(), true)
      },
      ondblclick: () => {
        if (canJump || r.action === 'resume') void doOpenOrResumeHistory(rawRow, undefined, canJump)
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

function renderList(force = false, ease = false) {
  const key = document.activeElement?.closest?.('.s-row')?.getAttribute('data-key')
  drawList(force, ease)
  syncFoldAll()
  if (key && !els.listPane.contains(document.activeElement)) {
    // WHY: a key holds a NUL, which CSS.escape rewrites, so a selector never matches it.
    findRowEl(key)?.focus({ preventScroll: true })
  }
}

function findRowEl(key) {
  return [...els.listPane.querySelectorAll('.s-row')].find((n) => n.getAttribute('data-key') === key)
}

// ADR-0131: rows keep their node by key. `hold` keeps the row under the pointer, or else the first in view, where it is when a background
// refresh adds or drops rows above it, at the top of the list too when it waited for a press (`held`); `ease` fades in rows that were not there.
function putList(nodes, { ease = false, hold = false, held = false } = {}) {
  const pane = els.listPane
  const keyOf = (n) => n._key || n.getAttribute('data-key') || n.className
  const scroll = pane.scrollTop
  const have = new Map()
  for (const n of pane.children) {
    const k = keyOf(n)
    if (!have.has(k)) have.set(k, [])
    have.get(k).push(n)
  }
  const fresh = []
  const want = nodes.map((n) => {
    const old = have.get(keyOf(n))?.shift()
    if (old && old.nodeName === n.nodeName) return [old, n]
    fresh.push(n)
    return [n, null]
  })
  const staying = new Set(want.map(([n]) => n))
  let mark = null
  // WHY: also at the top of the list, where rows above the heading under the pointer may grow by a reply.
  const heading = hold ? pane.querySelector('.grp-line:hover') : null
  if (heading && staying.has(heading)) mark = heading
  else if (hold && (scroll > 0 || held)) {
    const edge = pane.getBoundingClientRect().top
    const rows = [...pane.children].filter((n) => staying.has(n) && n.classList.contains('s-row'))
    mark =
      rows.find((n) => n.matches('.s-row:hover')) || rows.find((n) => n.getBoundingClientRect().bottom > edge)
  }
  const markTop = mark?.getBoundingClientRect().top
  const rowsWere = [...pane.children].filter((n) => n.classList.contains('s-row'))
  const topsWere = new Map(rowsWere.map((n) => [n, n.getBoundingClientRect().top]))
  for (const n of [...pane.children]) if (!staying.has(n)) n.remove()
  let at = pane.firstChild
  for (const [n, next] of want) {
    if (n === at) at = at.nextSibling
    else pane.insertBefore(n, at)
    if (next && next !== n) morph(n, next)
  }
  const rowsNow = want.map(([n]) => n).filter((n) => n.classList.contains('s-row'))
  if (pane.scrollTop !== scroll) pane.scrollTop = scroll
  if (mark) {
    const moved = mark.getBoundingClientRect().top - markTop
    if (moved) pane.scrollTop += moved
  }
  // WHY: also when a row above only grew or shrank by a line: a press may then land on another session's skill.
  if (
    rowsWere.length !== rowsNow.length ||
    rowsNow.some((n, i) => n !== rowsWere[i] || Math.abs(n.getBoundingClientRect().top - topsWere.get(n)) > 1)
  )
    state.rowsMovedAt = performance.now()
  if (ease) easeIn(fresh)
}

// ADR-0131: a row that would come out the same is the one on the page, not built again. The signature holds
// everything the row shows and its handlers use.
function historyRow(r, words, hideProject, onPage) {
  const live = matchLiveSession(r)
  const now = [state.selectedKey, state.jumpingKey, state.busyKey].map((k) => k === r.key)
  const sig = JSON.stringify([
    r,
    live,
    live && isNewReply(live),
    now,
    state.copiedKey === `history:${r.key}`,
    words,
    hideProject,
    isWide(),
    whenLabel(r.updatedAt),
  ])
  const old = onPage.get(r.key)
  if (old?._sig === sig) return old
  const row = buildHistoryRow(r, words, hideProject)
  row._sig = sig
  return row
}

/** ADR-0154: folds are remembered for the whole list; one narrowed to some sessions opens in full each time. */
const liveFolds = () => (state.liveScope === 'all' ? prefs.collapsed : state.scopeFold)
const MAX_PROJECT_FOLDS = 100

function setLiveFold(key, folded) {
  const folds = liveFolds()
  delete folds[key]
  folds[key] = folded
  const onScreen = new Set(state.liveHeads.map((h) => h.key))
  const kept = Object.keys(folds).filter((k) => k.startsWith('project:') && !onScreen.has(k))
  for (const k of kept.slice(0, -MAX_PROJECT_FOLDS)) delete folds[k]
  if (folds === prefs.collapsed) savePrefs()
}

function toggleLive(key, folded) {
  setLiveFold(key, folded)
  foldList(key, folded)
}

function foldAllLive() {
  const folded = state.liveHeads.some((h) => !h.folded)
  for (const h of state.liveHeads) setLiveFold(h.key, folded)
  els.listPane.scrollTop = 0
  renderList(true, true)
}

function syncFoldAll() {
  const any = state.liveHeads.some((h) => !h.folded)
  const label = any ? STR.foldAll : STR.openAll
  els.btnFoldAll.hidden = state.liveHeads.length < 2
  if (els.btnFoldAll.title === label) return
  els.btnFoldAll.title = label
  els.btnFoldAll.setAttribute('aria-label', label)
  els.btnFoldAll.replaceChildren(svgIcon(any ? 'foldAll' : 'openAll', 13))
}

function projectHead(g, folded) {
  const { name, marks } = groupWords(g, ZH ? 'zh' : 'en')
  // WHY: a session can work in another project than the workspace it is shown in, and only one heading may say Current.
  const here = frontRow() ? [...g.rows, ...g.asleep].some(isFront) : g.here
  const head = el(
    'button',
    {
      class: `grp-head grp-proj${here ? ' grp-here' : ''}`,
      type: 'button',
      title: g.kind === 'project' ? g.key.slice('project:'.length) : undefined,
      'data-group': g.key,
      'aria-expanded': String(!folded),
      'aria-label': [name, here ? STR.currentTag : '', ...marks.map((m) => m.text)]
        .filter(Boolean)
        .join(', '),
      onclick: () => toggleLive(g.key, !folded),
    },
    el(
      'span',
      { class: 'grp-left' },
      el('span', { class: 'grp-chev' }, svgIcon('chevDown', 12)),
      el('span', { class: 'grp-title', text: name }),
      here ? el('span', { class: 's-badge brand', text: STR.currentTag }) : null,
    ),
    el(
      'span',
      { class: 'grp-marks' },
      // WHY: the most pressing one stands at the right edge, where the headings line up.
      ...marks
        .toReversed()
        .map((m) => el('span', { key: m.kind, class: `grp-mark ${m.kind}`, text: m.text })),
    ),
  )
  const line = el(
    'div',
    { class: 'grp-line grp-proj-line' },
    head,
    g.fresh
      ? el(
          'button',
          {
            key: 'read',
            class: 'ic-btn grp-read',
            type: 'button',
            title: STR.markGroup(g.fresh),
            'aria-label': `${STR.markGroup(g.fresh)}: ${name}`,
            onclick: () => void markReplies(g.rows, { all: true }),
          },
          svgIcon('check', 13),
        )
      : null,
  )
  line._key = g.key
  return line
}

/** ADR-0154: on top of the New replies filter. It marks what is on screen; a reply that came since stays new. */
function newTally(list) {
  const n = state.liveScope === 'new' ? list.filter((s) => s.unread).length : 0
  if (!n) return []
  return [
    el(
      'div',
      { class: 'grp-line grp-tally', key: 'tally' },
      el('span', { text: STR.nNew(n) }),
      el('button', {
        class: 'grp-act',
        type: 'button',
        text: STR.markAllRead,
        onclick: () => void markReplies(list, { all: true }),
      }),
    ),
  ]
}

function projectNodes(list, words) {
  const groups = projectGroups(list, { here: state.snapshot.project, shown: state.liveShown })
  const nodes = newTally(list)
  state.liveHeads = groups.map((g) => {
    if (!state.liveFold.has(g.key)) state.liveFold.set(g.key, state.liveScope === 'all' && !g.open)
    return { key: g.key, folded: liveFolds()[g.key] ?? state.liveFold.get(g.key) }
  })
  // WHY: rows of a folded group are not on screen, so nothing has to keep its place there.
  state.liveShown = groups.flatMap((g, i) => [
    g.key,
    ...(state.liveHeads[i].folded ? [] : g.rows.map(groupRowId)),
  ])
  for (const [i, g] of groups.entries()) {
    const { folded } = state.liveHeads[i]
    for (const s of [...g.rows, ...g.asleep]) state.liveIn.set(groupRowId(s), { key: g.key, folded })
    nodes.push(projectHead(g, folded))
    if (folded) continue
    const inProject = g.kind !== 'asleep'
    for (const s of g.rows) nodes.push(buildLiveRow(s, words, inProject))
    const open = g.kind === 'asleep' || !g.rows.length || state.asleepOpen.has(g.key)
    // ADR-0166, ADR-0172: the Chat in front stays in sight while it sleeps, also with its way out when it cannot start.
    // WHY: one that shows already keeps its place.
    const stuck =
      g.kind === 'asleep' ? [] : g.asleep.filter((s) => (!open && isFront(s)) || (s.canRebind && s.isCurrent))
    for (const s of stuck) nodes.push(buildLiveRow(s, words, inProject))
    const asleep = g.asleep.filter((s) => !stuck.includes(s))
    if (!asleep.length) continue
    if (g.kind !== 'asleep' && g.rows.length) {
      const more = el(
        'button',
        {
          class: 'grp-more grp-asleep',
          type: 'button',
          'aria-expanded': String(open),
          onclick: () => {
            state.asleepOpen[open ? 'delete' : 'add'](g.key)
            foldList(`asleep:${g.key}`, open)
          },
        },
        el('span', { class: 'grp-chev' }, svgIcon('chevDown', 11)),
        STR.nAsleep(asleep.length),
      )
      more._key = `asleep:${g.key}`
      nodes.push(more)
    }
    if (open) for (const s of asleep) nodes.push(buildLiveRow(s, words, inProject))
  }
  return nodes
}

function drawList(force, ease = false) {
  if (state.pressing || (state.openPopover && !force)) {
    state.pendingRedraw = true
    return
  }
  const late = state.pendingRedraw
  state.pendingRedraw = false
  const words = queryWords()
  const hasQuery = words.length > 0
  const shownSessions = state.snapshot.sessions || []
  const liveAll = shownSessions.filter((s) => matchesLive(s, words))
  const h = state.history
  const sig = JSON.stringify([
    state.mode,
    state.liveScope,
    state.liveBy,
    state.snapshot.project,
    state.query,
    state.onlyHere,
    state.closed,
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
    state.snapshot.workspaceName,
    state.snapshot.sessions,
    Boolean(state.front),
    state.front?.row,
    state.snapshot.error,
    [...chipSent],
    hand?.key(),
    isWide(),
    h ? [h.total, h.state, h.rows, h.groups] : null,
    state.toolScan,
    prefs.collapsed,
    [...state.groupBusy],
  ])
  if (!force && sig === state.lastDrawnListSig) return
  state.lastDrawnListSig = sig

  const how = { ease, hold: !force || late, held: late }
  const onPage = new Map([...els.listPane.children].map((n) => [n.getAttribute('data-key'), n]))
  // ADR-0174: a session that was handed over and did not start in the next account has no row to say so.
  const lead = state.mode === 'live' && !hasQuery ? (hand?.notices(shownSessions) ?? []) : []
  const nodes = [...lead]
  state.liveHeads = []
  state.liveIn.clear()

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
      putList(nodes, how)
      return
    }
    if (!liveAll.length) {
      const hasAny = (state.snapshot.sessions || []).length > 0
      const failed = !hasAny && Boolean(state.snapshot.error)
      putList(
        [
          ...lead,
          el(
            'div',
            { class: 'state-box' },
            el('div', {
              class: 'state-title',
              text: hasAny ? STR.noScopeTitle : failed ? STR.liveErrTitle : STR.noLiveTitle,
            }),
            failed
              ? null
              : el('div', { class: 'state-desc', text: hasAny ? STR.noScopeDesc : STR.noLiveDesc }),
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
        ],
        how,
      )
      return
    }

    if (state.liveBy === 'project') {
      putList([...lead, ...projectNodes(liveAll, words)], how)
      return
    }

    if (state.liveScope !== 'all') {
      nodes.push(...newTally(liveAll))
      for (const s of liveAll) nodes.push(buildLiveRow(s, words, false))
      putList(nodes, how)
      return
    }

    // WHY: Default Running layout pins Needs you and then what works right now on top (ADR-0130), expands active workspaces so there is no dead void,
    // and collapses Sleeping Chats by default (ADR-0129).
    const newest = (a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0)
    const attnItems = liveAll
      .filter((s) => s.status === 'needs-you')
      .sort(
        (a, b) =>
          Number(Boolean(b.waitingFor?.urgent)) - Number(Boolean(a.waitingFor?.urgent)) ||
          newest(a.waitingFor || a.lastReply || {}, b.waitingFor || b.lastReply || {}),
      )
    const newItems = liveAll.filter(isNewReply).sort((a, b) => newest(a.lastReply, b.lastReply))
    const busyItems = liveAll.filter((s) => s.status === 'busy')
    const rest = liveAll.filter((s) => s.status !== 'needs-you' && s.status !== 'busy' && !isNewReply(s))
    const hereItems = rest.filter((s) => s.inWorkspace && s.status !== 'sleeping')
    const otherActive = rest.filter((s) => !s.inWorkspace && s.status !== 'sleeping')
    const sleepingItems = rest.filter((s) => s.status === 'sleeping')

    const groups = [
      {
        key: 'live:attn',
        title: STR.liveAttn,
        sub: '',
        warn: true,
        defaultFold: false,
        items: attnItems,
      },
      {
        key: 'live:busy',
        title: STR.working,
        sub: '',
        warn: false,
        defaultFold: false,
        items: busyItems,
      },
      {
        key: 'live:new',
        title: STR.liveNew,
        sub: '',
        warn: false,
        defaultFold: false,
        items: newItems,
        count: newItems.filter((s) => s.unread).length,
        action: newItems.some((s) => s.unread)
          ? { text: STR.markAllRead, run: () => void markReplies(shownSessions, { all: true }) }
          : null,
      },
      {
        key: 'live:here',
        title: STR.liveHere,
        sub: state.snapshot.workspaceName || '',
        warn: false,
        defaultFold: false,
        items: hereItems,
      },
      {
        key: 'live:active',
        title: STR.liveOther,
        sub: '',
        warn: false,
        defaultFold: false,
        items: otherActive,
      },
      {
        key: 'live:sleeping',
        title: STR.liveSleeping,
        sub: '',
        warn: false,
        defaultFold:
          attnItems.length + busyItems.length + newItems.length + hereItems.length + otherActive.length > 0,
        items: sleepingItems,
      },
    ].filter((g) => g.items.length > 0)

    state.liveHeads = groups.map((g) => ({
      key: g.key,
      folded: prefs.collapsed[g.key] === undefined ? g.defaultFold : Boolean(prefs.collapsed[g.key]),
    }))
    for (const g of groups) {
      const stored = prefs.collapsed[g.key]
      const folded = stored === undefined ? g.defaultFold : Boolean(stored)
      for (const s of g.items) state.liveIn.set(groupRowId(s), { key: g.key, folded })
      const head = el(
        'button',
        {
          class: `grp-head${g.warn ? ' grp-warn' : ''}${g.action ? ' has-action' : ''}`,
          type: 'button',
          'aria-expanded': String(!folded),
          onclick: () => {
            prefs.collapsed[g.key] = !folded
            savePrefs()
            foldList(g.key, !folded)
          },
        },
        el(
          'span',
          { class: 'grp-left' },
          el('span', { class: 'grp-chev' }, svgIcon('chevDown', 12)),
          el('span', { class: 'grp-title', text: g.title }),
          g.sub ? el('span', { class: 'grp-sub', text: g.sub }) : null,
        ),
        el('span', { class: 'sb-count', text: String(g.count ?? g.items.length) }),
      )
      const line = g.action
        ? el(
            'div',
            { class: 'grp-line' },
            head,
            el('button', { class: 'grp-act', type: 'button', text: g.action.text, onclick: g.action.run }),
          )
        : head
      line._key = g.key
      nodes.push(line)
      if (!folded) {
        for (const s of g.items) nodes.push(buildLiveRow(s, words, false))
      }
    }
    putList(nodes, how)
    return
  }

  const shownLiveKeys = new Set()
  const shownLiveSessions = []
  if (hasQuery && liveAll.length > 0 && !state.closed) {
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
    putList(nodes, how)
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
    putList(nodes, how)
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

  const elsewhere = h?.elsewhere === true
  const emptyInfo = elsewhere
    ? { widen: false, tools: false }
    : h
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
    const filtered = Boolean(
      hasQuery || state.onlyHere || state.project || state.category || state.family || state.account,
    )
    if (emptyInfo.widen && !state.closed) {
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
    if (emptyInfo.accounts) {
      acts.push(
        el('button', {
          class: 'btn btn-primary',
          type: 'button',
          text: STR.setupRefresh,
          onclick: () => void manualRefresh(),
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
        el('div', {
          class: 'state-title',
          text: elsewhere
            ? STR.elsewhereTitle
            : emptyInfo.accounts
              ? STR.noAccountsTitle
              : !state.closed
                ? STR.noHistTitle
                : filtered
                  ? STR.closedNoMatch
                  : STR.closedNoneTitle,
        }),
        el('div', {
          class: 'state-desc',
          text: elsewhere
            ? STR.elsewhereDesc
            : emptyInfo.accounts
              ? STR.noAccountsDesc
              : state.closed
                ? STR.closedNoneDesc
                : STR.noHistDesc,
        }),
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
          el('span', { class: 'sb-count', text: String(historyCount(h) ?? rows.length) }),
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
      // ADR-0131: rows also shown under Running above are left out here, yet were part of the 3 the server sent.
      const loaded = new Map()
      for (const r of h.rows) loaded.set(r.group || '', (loaded.get(r.group || '') || 0) + 1)
      const allLoaded = !hasMoreHistory()
      let lastLoaded = -1
      groups.forEach((g, idx) => {
        if (loaded.has(g.key)) lastLoaded = idx
      })
      const matchedKeys = new Set()
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i]
        const list = byKey.get(g.key) || []
        const open = !keysOf(by, histFold).has(g.key)
        const got = loaded.get(g.key) || 0
        const hidden = g.sessions - got
        const cut = by === 'project' && !keysOf(by, histOpen).has(g.key) && got >= PER_GROUP && hidden > 0
        if (
          !list.length &&
          !(open && cut) &&
          !state.groupBusy.has(g.key) &&
          !(!open && (allLoaded || i <= lastLoaded))
        )
          continue
        matchedKeys.add(g.key)
        const head = el(
          'button',
          {
            class: 'grp-head',
            type: 'button',
            title: by === 'project' ? g.key || STR.noProjectTip : undefined,
            'data-group': g.key,
            'aria-expanded': String(open),
            onclick: () => toggleHistoryGroup(by, g, open),
          },
          el(
            'span',
            { class: 'grp-left' },
            el('span', { class: 'grp-chev' }, svgIcon('chevDown', 12)),
            el('span', { class: 'grp-title', text: groupLabel(by, g) }),
          ),
          el(
            'span',
            { class: 'grp-right' },
            by === 'project' ? el('span', { class: 'grp-when', text: whenLabel(g.updatedAt) }) : null,
            el('span', { class: 'sb-count', text: String(g.sessions) }),
          ),
        )
        head._key = `head:${g.key}`
        nodes.push(head)
        if (!open) continue
        for (const r of list) nodes.push(historyRow(r, words, by === 'project' && Boolean(g.key), onPage))
        if (hidden > 0 && (cut || state.groupBusy.has(g.key))) {
          const more = el('button', {
            class: 'grp-more',
            type: 'button',
            'data-more': g.key,
            disabled: state.groupBusy.has(g.key),
            text: state.groupBusy.has(g.key) ? '…' : STR.showMore(hidden),
            onclick: () => growHistoryGroup(by, g, got),
          })
          more._key = `more:${g.key}`
          nodes.push(more)
        }
      }
      for (const r of rows) {
        if (!matchedKeys.has(r.group || '')) nodes.push(historyRow(r, words, false, onPage))
      }
    } else {
      for (const r of rows) nodes.push(historyRow(r, words, Boolean(effectiveProjectFilter()), onPage))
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
    const tailKids = [el('span', { text: STR.shownOf(h.rows.length, historyCount(h)) })]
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
    } else if (state.since !== 'all' && !state.closed) {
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

  putList(nodes, how)
}

// ADR-0131: redraws after a group folds or opens: its header stays put, new rows fade in, what follows slides up.
function foldList(key, closing) {
  const pane = els.listPane
  const find = () => [...pane.children].find((n) => n._key === key)
  const head = find()
  const top = head?.getBoundingClientRect().top
  const kids = [...pane.children]
  const next = closing
    ? kids.slice(kids.indexOf(head) + 1).find((n) => !n.matches('.s-row, .grp-more'))
    : null
  const nextTop = next?.getBoundingClientRect().top
  renderList(true, true)
  const now = find()
  if (now && top !== undefined) {
    const moved = now.getBoundingClientRect().top - top
    if (moved) pane.scrollTop += moved
  }
  if (next?.isConnected) closeGap(next, nextTop)
}

// ADR-0131: rows of a folded group, so opening it again shows them at once.
const foldedRows = new Map()
// ADR-0131: groups being shown in full, with the rows each had, so one that could not be read offers it again.
const growing = new Map()

function toggleHistoryGroup(by, g, isOpen) {
  const fold = keysOf(by, histFold)
  const current = state.history?._filter === filterKey()
  const id = g.key
  const rows = state.history?.rows || []
  const mine = rows.filter((r) => (r.group || '') === g.key)
  const kept = current ? foldedRows.get(id) : undefined
  if (isOpen) {
    fold.add(g.key)
    if (mine.length && current) foldedRows.set(id, mine)
  } else {
    fold.delete(g.key)
    if (!mine.length && kept) {
      const cut = by === 'project' && !keysOf(by, histOpen).has(g.key)
      const total = state.history.total + (cut ? Math.min(PER_GROUP, g.sessions) : g.sessions)
      state.history = { ...state.history, rows: [...rows, ...kept], total }
    }
  }
  if (state.history) state.history = { ...state.history, _patched: true }
  const known = mine.length > 0 || Boolean(kept)
  if (!isOpen && !known) state.groupBusy.add(g.key)
  foldList(`head:${g.key}`, isOpen)
  void loadHistory(false, { keep: true, need: isOpen || known ? 0 : Math.min(g.sessions, PAGE_SIZE) })
}

async function growHistoryGroup(by, g, had) {
  const byKeyboard = document.activeElement?.matches('.grp-more:focus-visible')
  keysOf(by, histOpen).add(g.key)
  state.groupBusy.add(g.key)
  growing.set(g.key, had)
  renderList(true)
  if (!(await loadHistory(false, { keep: true, need: g.sessions - had }))) return
  const rows = (state.history?.rows || []).filter((r) => (r.group || '') === g.key)
  if (rows.length <= had || !byKeyboard) return
  rows
    .slice(had)
    .map((r) => findRowEl(r.key))
    .find(Boolean)
    ?.focus({ preventScroll: true })
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const EASE = { duration: 160, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }

// ADR-0131: only opacity and transform move, never a height, so nothing under the pointer shifts while rows come in.
function easeIn(nodes) {
  if (calm()) return
  const edge = els.listPane.getBoundingClientRect()
  const seen = nodes.slice(0, 40).filter((n) => {
    const box = n.getBoundingClientRect()
    return box.bottom > edge.top && box.top < edge.bottom
  })
  for (const n of seen) n.animate([{ opacity: 0 }, { opacity: 1 }], EASE)
}

// ADR-0131: what followed a folded group slides up into its place.
function closeGap(first, from) {
  if (calm()) return
  const { bottom } = els.listPane.getBoundingClientRect()
  const to = first.getBoundingClientRect().top
  const gap = Math.min(from, bottom) - to
  if (gap <= 1) return
  for (let n = first; n && n.getBoundingClientRect().top < bottom + gap; n = n.nextElementSibling)
    n.animate([{ transform: `translateY(${gap}px)` }, { transform: 'none' }], EASE)
}

function resetFilters() {
  state.family = ''
  state.account = ''
  state.project = ''
  state.category = ''
  state.onlyHere = false
  state.closed = false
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

const mdBlockNodes = (text, findWords) => mdBlocks(text).map((b) => mdBlockNode(b, findWords))

function mdBlockNode(b, findWords) {
  if (b.type === 'code') {
    const copyBtn = el('button', {
      class: 'code-copy',
      type: 'button',
      text: STR.copyCode,
      onclick: async (ev) => {
        ev.stopPropagation()
        if (await copyPlainText(b.text, b.lang || 'Code', null)) toast(STR.copied)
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
}

function buildReaderPrimaryCta(rawSession, compact = false) {
  const s = rawSession._live ? rawSession : resolveHistoryRow(rawSession)
  const liveMatch = matchLiveSession(s)
  const openKind = s.openKind || liveMatch?.openKind
  const busy = state.busyKey === s.key || state.busyKey === `open:${s.sessionId}`
  if (openKind) {
    return el('button', {
      key: 'jump',
      class: `btn btn-primary${compact ? ' btn-sm' : ''}`,
      type: 'button',
      disabled: busy,
      text: compact ? STR.jump : openKind === 'tab' ? STR.openOrcaTab : STR.openOrcaWs,
      onclick: () =>
        void (s._live ? doOpenLive(liveMatch || s) : doOpenOrResumeHistory(rawSession, undefined, true)),
    })
  }
  if (canJumpTo(s)) {
    return el('button', {
      key: 'jump',
      class: `btn btn-primary${compact ? ' btn-sm' : ''}`,
      type: 'button',
      disabled: busy,
      text: compact ? STR.jump : STR.openOrcaTab,
      onclick: () => void doOpenOrResumeHistory(rawSession, undefined, true),
    })
  }
  if (s.action === 'resume') {
    return el('button', {
      key: 'resume',
      class: `btn btn-primary${compact ? ' btn-sm' : ''}`,
      type: 'button',
      disabled: busy,
      text: busy ? STR.opening : s.botChat ? STR.reopen : compact ? STR.resume : STR.openTerm,
      title: s.botChat ? STR.reopenTip : undefined,
      onclick: () => void doOpenOrResumeHistory(rawSession),
    })
  }
  return null
}

function renderReader(scrollToBottom = false) {
  els.body.classList.toggle('reader-open', state.readerOpen)
  root.classList.toggle('in-reader', state.readerOpen)

  if (state.readerLoading && !state.readerData) {
    if (!state.readerSlow) return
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
                  onclick: () => void selectAndRead(state.readerTarget, state.readerOpen, true),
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
              title: `${STR.findIn} (${FIND_KEY})`,
              'aria-label': STR.findIn,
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
        s.lastReply?.text
          ? el(
              'div',
              { class: 'sleeping-said' },
              el('b', { text: STR.sleepingLast }),
              el('div', { class: 'sleeping-text', text: s.lastReply.text }),
            )
          : null,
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
    normFam === 'agy' && !s.live && !s._live && !s.botChat
      ? el('button', {
          key: 'chat',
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
      askable(s) && s.account
        ? el(
            'button',
            {
              key: 'ask',
              class: 'btn btn-ask',
              type: 'button',
              title: SIDE.rowTip,
              onclick: () => openSide(s),
            },
            svgIcon('ask', 13),
            SIDE.tab,
          )
        : null,
      el('button', {
        class: 'btn btn-copy-locked',
        type: 'button',
        text: copiedRef ? STR.copied : STR.copyAi,
        onclick: () => void doCopy(copyKind, s, 'reference'),
      }),
      copyKind === 'history' || s.canResume
        ? el('button', {
            key: 'copyCmd',
            class: 'btn',
            type: 'button',
            text: STR.copyCmd,
            onclick: () => void doCopy(copyKind, s, copyKind === 'live' ? 'resume' : 'continue'),
          })
        : null,
      chatBtn,
      primary,
    ),
  )

  const prevScroll = els.readerPane.querySelector('.reader-msgs')?.scrollTop || 0
  for (const n of [head, findBar, msgsBox, foot]) n._key = d.key
  morphKids(els.readerPane, [head, findBar, msgsBox, foot])
  const box = els.readerPane.querySelector('.reader-msgs')
  const goal = scrollToBottom ? box.scrollHeight : prevScroll
  if (box.scrollTop !== goal) box.scrollTop = goal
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
  hand?.closed()
  els.btnSince?.setAttribute('aria-expanded', 'false')
  els.btnGroup?.setAttribute('aria-expanded', 'false')
  els.btnLiveBy?.setAttribute('aria-expanded', 'false')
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
    agyErrorShown.text = ''
    state.agyCmdCopied = false
    start.opened()
  }
  els.btnSince?.setAttribute('aria-expanded', String(kind === 'since'))
  els.btnGroup?.setAttribute('aria-expanded', String(kind === 'group'))
  els.btnLiveBy?.setAttribute('aria-expanded', String(kind === 'group'))
  els.agyPill?.setAttribute('aria-expanded', String(kind === 'agy'))

  const isSelectMenu = kind === 'since' || kind === 'group'
  const isAgy = kind === 'agy'
  const isHand = kind === 'handover'
  els.popover.classList.toggle('pop-menu', isSelectMenu)
  els.popover.classList.toggle('pop-agy', isAgy)
  if (isSelectMenu) els.popover.setAttribute('role', 'listbox')
  else if (isAgy || isHand) els.popover.setAttribute('role', 'dialog')
  else els.popover.removeAttribute('role')

  const pRect = root.getBoundingClientRect()
  const width = isSelectMenu ? 172 : isAgy || isHand ? 314 : kind === 'menu' ? 206 : 270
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
  if (state.agyLaunchingKey || start.launching() || start.workspace().none) return
  // WHY: sideby then ranks, checks the workspace and cancels as for every other AI; an older one has only the Chat call.
  if (!start.legacy()) {
    void start.open(accountValue === 'auto' ? 'agy' : accountValue, fallbackLabel)
    return
  }
  state.agyLaunchingKey = accountValue
  state.agyLaunchError = ''
  if (state.openPopover === 'agy') renderPopover()
  const asked = start.asking()
  try {
    // WHY: the folder shown here is of the last list; the worker asks Orca which workspace is in front now (ADR-0160).
    const res = await orca.plugin.request('orca.launchChat', { account: accountValue, here: true })
    if (start.answered(asked, res)) {
      if (state.openPopover !== 'agy') toast(res.detail)
      return
    }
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
    if (state.openPopover === 'agy') closePopover(false, true)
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
    await start.read(true)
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
  start.show('agy')
  renderHeader()
  if (state.openPopover === 'agy') {
    renderPopover()
    els.popover.querySelector('.agy-kb-box')?.focus({ preventScroll: true })
    return
  }
  openPopoverAt('agy', els.agyPill)
}

function focusStartRow(idx) {
  state.menuFocusIdx = idx
  syncPopoverOptionFocus()
}

const MENU_ROW_LOST = -2

/** ADR-0153: the New session menu: its AIs, then the rows of the one chosen. */
function renderStartPopover() {
  const held = els.popover.querySelector('.agy-row.kb-focus')?.getAttribute('data-agy-val')
  const scrolled = els.popover.querySelector('.agy-list')?.scrollTop ?? 0
  drawStartPopover()
  if (held) {
    const row = [...els.popover.querySelectorAll('.agy-row[data-agy-idx]')].find(
      (r) => r.getAttribute('data-agy-val') === held,
    )
    // WHY: a row that can no longer start must not hand Enter to whichever row took its place.
    state.menuFocusIdx = row ? Number(row.getAttribute('data-agy-idx')) : MENU_ROW_LOST
    syncPopoverOptionFocus()
  }
  const list = els.popover.querySelector('.agy-list')
  if (list && scrolled) list.scrollTop = scrolled
}

function drawStartPopover() {
  const oc = state.snapshot.orcaChat
  const agyChat = Boolean(oc?.supported && analyzeOrcaChat(oc).count >= 1)
  const id = start.current(agyChat)
  const parts = id === 'agy' && agyChat ? agyParts() : null
  const head = el(
    'div',
    { class: 'agy-head' },
    el('span', { class: 'agy-head-title', text: START.title }),
    start.strip(agyChat),
  )
  if (parts) {
    els.popover.replaceChildren(head, ...parts)
    return
  }
  const family = start.family(id)
  if (state.menuFocusIdx === -1) state.menuFocusIdx = 0
  const nodes = start.body(id, { kb: state.menuFocusIdx, onHover: focusStartRow })
  els.popover.replaceChildren(
    head,
    ...nodes,
    ...(family
      ? [
          el('div', { class: 'agy-sep' }),
          el(
            'div',
            { class: 'agy-foot' },
            startFreshness(family.observedAt, {
              busy: start.refreshing() === id,
              spin: start.checking(id),
              tip: START.refreshTip(FAMILY_NAMES[id] ?? family.title),
              run: () => void start.refresh(id),
            }),
          ),
        ]
      : []),
  )
}

function startFreshness(at, { busy, spin, tip, run }) {
  return el(
    'div',
    { class: 'agy-foot-left' },
    el('span', { class: 'agy-updated', text: quotaUpdatedLabel(at) }),
    el(
      'button',
      {
        class: `agy-foot-btn${busy || spin ? ' spinning' : ''}`,
        type: 'button',
        disabled: busy,
        title: tip,
        'aria-label': tip,
        onclick: (ev) => {
          ev.stopPropagation()
          run()
        },
      },
      svgIcon('refresh', 12.5),
    ),
  )
}

/** WHY: a choice redraws the list it stands in, and the keyboard has to stay on it. */
function redrawHandover() {
  const box = els.popover
  const before = box.offsetHeight
  const at = document.activeElement?.closest?.('.hand-opt')?.getAttribute('data-to')
  const inside = box.contains(document.activeElement) || document.activeElement === document.body
  renderPopover()
  if (at) box.querySelector(`.hand-opt[data-to="${CSS.escape(at)}"] input`)?.focus({ preventScroll: true })
  else if (inside) hand.focus(box)
  const after = box.offsetHeight
  if (before === after || !box.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    return
  box.animate([{ height: `${before}px` }, { height: `${after}px` }], { duration: 160, easing: 'ease-out' })
}

function redrawStart(moved) {
  const box = els.popover
  const before = box.offsetHeight
  const hadFocus = box.contains(document.activeElement)
  if (moved) {
    state.menuFocusIdx = -1
    box.querySelector('.agy-row.kb-focus')?.classList.remove('kb-focus')
  }
  renderPopover()
  if (hadFocus) box.querySelector('.agy-kb-box')?.focus({ preventScroll: true })
  const after = box.offsetHeight
  if (before === after || !box.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    return
  box.animate([{ height: `${before}px` }, { height: `${after}px` }], { duration: 160, easing: 'ease-out' })
}

/** ADR-0153: Antigravity's own list; its rows also set the default account of Orca's New Chat button. */
function agyParts() {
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

  if (state.menuFocusIdx === -1 || state.menuFocusIdx >= kbItems.length) {
    const activeIdx = kbItems.findIndex((it) => it.value === curVal)
    state.menuFocusIdx = activeIdx >= 0 ? activeIdx : kbItems.length ? 0 : -1
  }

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
                const copied = await copyPlainText(copyCmd, info.issue.msg, null)
                if (copied) {
                  toast(STR.copied)
                  state.agyCmdCopied = true
                  renderPopover()
                  setTimeout(() => {
                    if (state.agyCmdCopied) {
                      state.agyCmdCopied = false
                      if (state.openPopover === 'agy') renderPopover()
                    }
                  }, 1400)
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

  if (start.failed()) banners.push(start.failNote())
  const reasons = [
    start.problemNote(),
    foldedNote(el, agyErrorShown, state.agyLaunchError, (said, live) =>
      el(
        'div',
        { class: 'agy-banner danger agy-err-banner', role: live ? 'alert' : null },
        el('div', { class: 'agy-banner-msg', text: said }),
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
    ),
  ]
  banners.push(...reasons.filter(Boolean))

  const launchBusy = Boolean(state.agyLaunchingKey || start.launching() || state.agyQuotaRefreshing)
  // WHY: a ranking that could not be read again may name an account that is used up by now.
  const known = start.failed() ? undefined : start.family('agy')
  const { none, told } = start.workspace()
  const folder = !none
  const runs = new Map((known?.accounts ?? []).map((a) => [a.ref, a.running]))
  let kbCursor = 0
  let autoRow = null
  if (!info.single) {
    const idx = kbCursor++
    const active = info.mode === 'auto'
    const canLaunchAuto = known
      ? Boolean(known.auto) && folder
      : Boolean(
          folder &&
            start.legacy() &&
            info.autoTargetOpt &&
            !info.isUnusable(info.autoTargetOpt) &&
            !info.isLimited(info.autoTargetOpt),
        )
    const target = known ? known.auto?.label : info.autoTargetOpt?.label || oc?.target?.resolvedLabel || ''
    autoRow = startRow(el, svgIcon, {
      auto: true,
      check: true,
      idx,
      kb: idx === state.menuFocusIdx,
      active,
      value: 'auto',
      label: target ? `${STR.agyAuto} → ${target}` : STR.agyAuto,
      sub: known ? autoLine(START, known, formatResetDuration) : '',
      busy: launchBusy,
      canLaunch: canLaunchAuto,
      launching: state.agyLaunchingKey === 'auto' || start.launching() === 'agy',
      plusTip: STR.agyLaunchAutoTip,
      onHover: focusStartRow,
      onPick: () => void selectAgyDefault('auto', STR.agyAuto),
      onPlus: () => void launchAgyOnce('auto', target || STR.agyAuto),
    })
  }

  const accountNodes = info.accounts.map((o) => {
    const val = o.ref || o.value
    const unusable = info.isUnusable(o)
    const limited = info.isLimited(o)
    const low = info.isLow(o)
    const idx = unusable ? -1 : kbCursor++
    const active = info.single ? true : info.mode === 'pinned' && (o.value === curVal || o.ref === curVal)
    const pct =
      typeof o.remainingPercent === 'number' && Number.isFinite(o.remainingPercent)
        ? Math.max(0, Math.min(100, Math.round(o.remainingPercent)))
        : null
    const backAt = limited ? known?.accounts.find((a) => a.ref === val && a.state === 'full')?.resetsAt : null
    const resetDur = formatResetDuration(backAt || o.resetsAt)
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
    const rowTitleParts = [o.label]
    if (pct !== null) rowTitleParts.push(`${pct}%`)
    if (stateWord) rowTitleParts.push(stateWord)
    if (resetText) rowTitleParts.push(resetText)

    return startRow(el, svgIcon, {
      check: true,
      idx,
      kb: idx >= 0 && idx === state.menuFocusIdx,
      active,
      value: val,
      label: o.label,
      tag: (known ? known.auto?.ref === val : o.autoPicked) && !info.single ? STR.agyNext : '',
      sub: runs.get(val) ? START.running(runs.get(val)) : '',
      unusable,
      limited,
      pct,
      tone: barTone,
      word: stateWord,
      reset: showInlineReset ? resetText : '',
      tip: rowTitleParts.join(' '),
      busy: launchBusy,
      canLaunch: !unusable && !limited && folder,
      launching: state.agyLaunchingKey === val || start.launching() === val,
      action:
        o.state === 'signed-out' && !o.disabled && known
          ? { text: START.signIn, run: () => void start.signIn(val) }
          : null,
      plusTip: STR.agyLaunchOnceTip(o.label),
      onHover: focusStartRow,
      onPick: () => {
        if (!unusable && !info.single) void selectAgyDefault(val, o.label)
      },
      onPlus: () => void launchAgyOnce(val, o.label),
    })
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
    startFreshness(oc?.quotaUpdatedAt, {
      busy: state.agyQuotaRefreshing,
      spin: start.checking('agy'),
      tip: STR.agyRefreshTip,
      run: () => void refreshAgyQuota(),
    }),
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
    { class: 'agy-kb-box', tabindex: '-1', role: 'listbox', 'aria-label': START.title },
    autoRow,
    autoRow ? el('div', { class: 'agy-sep' }) : null,
    el('div', { class: 'agy-list' }, ...accountNodes),
  )

  return [
    ...banners,
    kbBox,
    el('div', {
      class: told ? 'agy-hint told' : 'agy-hint',
      role: told ? 'alert' : null,
      text: folder ? STR.agyHint : START.noWorkspace,
    }),
    el('div', { class: 'agy-sep' }),
    foot,
    settingsWrap,
  ]
}

function renderPopover() {
  const kind = state.openPopover
  if (!kind) return

  if (kind === 'since') {
    renderSelectMenu(sinceOptions(), state.since, selectSinceValue)
    return
  }

  if (kind === 'group' && isLiveViewOnly()) {
    renderSelectMenu(liveGroupOptions(), state.liveBy, setLiveBy)
    return
  }

  if (kind === 'group') {
    const activeGroup = state.groupBy === 'category' && !state.projectCategories ? 'day' : state.groupBy
    renderSelectMenu(groupOptions(), activeGroup, selectGroupValue)
    return
  }

  if (kind === 'agy') {
    renderStartPopover()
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
              true,
            )
          },
        }),
      )
    }
    if (askable(row)) {
      items.push(
        el('button', { class: 'pop-opt', type: 'button', text: SIDE.rowTip, onclick: () => openSide(row) }),
      )
    }
    if (rowKind === 'history') {
      if (row.botChat && row.action === 'resume') {
        items.push(
          el('button', {
            class: 'pop-opt',
            type: 'button',
            text: STR.reopen,
            onclick: () => {
              closePopover()
              void doOpenOrResumeHistory(rawRow)
            },
          }),
        )
      } else if (normalizeFamily(row.family, row.account) === 'agy' && !row.live) {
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
              void doOpenOrResumeHistory(rawRow, undefined, true)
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
      if (typeof row.unread === 'boolean') {
        items.push(
          el('button', {
            class: 'pop-opt',
            type: 'button',
            text: row.unread ? STR.markRead : STR.markUnread,
            onclick: () => {
              closePopover()
              void markReplies([row], { undo: !row.unread })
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
      const family = normalizeFamily(row.family, row.account)
      const over = handoverItem(HAND, row, family, FAMILY_NAMES[family] ?? family)
      if (over)
        items.push(
          el('div', { class: 'pop-sep' }),
          el(
            'button',
            {
              class: 'pop-opt pop-hand',
              type: 'button',
              disabled: Boolean(over.off),
              onclick: () => hand.open({ ...row, family }),
            },
            el('span', {}, over.text, over.off ? el('small', { text: over.off }) : null),
          ),
        )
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
      if (row.canResume) {
        items.push(
          el('button', {
            class: 'pop-opt',
            type: 'button',
            text: STR.copyCmd,
            onclick: () => {
              closePopover()
              void doCopy('live', row, 'resume')
            },
          }),
        )
      }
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

  if (kind === 'handover') {
    els.popover.replaceChildren(...hand.view().filter(Boolean))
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
  const wasMissing = state.snapshot.missing
  const wasHere = state.snapshot.project
  const nextWsPath =
    'workspacePath' in snapshot ? snapshot.workspacePath || null : state.snapshot.workspacePath || null
  state.snapshot = {
    sessions: Array.isArray(snapshot.sessions) ? snapshot.sessions : [],
    workspaceName: snapshot.workspaceName || null,
    workspacePath: nextWsPath,
    workspaceId: ('workspaceId' in snapshot ? snapshot.workspaceId : state.snapshot.workspaceId) || null,
    workspaceElsewhere: snapshot.workspaceElsewhere === true,
    project: snapshot.project || '',
    next: snapshot.next || null,
    // WHY: one failed listing must not turn the open Antigravity list into another one under the pointer.
    orcaChat: (snapshot.error && state.snapshot.orcaChat) || snapshot.orcaChat || null,
    error: snapshot.error || null,
    missing: snapshot.missing === true,
    twoCopies: snapshot.twoCopies === true,
    updatedAt: snapshot.updatedAt || Date.now(),
  }
  if (start.moved(nextWsPath, state.snapshot.workspaceId)) state.agyLaunchError = ''
  // ADR-0154: the user moved to another project, so that one opens; a fold they chose stays.
  if (wasHere !== state.snapshot.project)
    for (const p of [wasHere, state.snapshot.project]) state.liveFold.delete(`project:${p}`)
  pruneChips(state.snapshot.sessions)
  const running = state.snapshot.sessions.map((s) => `${s.seenRef || s.account} ${s.sessionId}`)
  const ranThen = state.runningIds
  state.runningIds = running.sort().join()
  rebuildLiveIndex(state.snapshot.sessions)
  state.liveLoaded = true
  state.liveKnown ||= !snapshot.error
  if (ranThen !== state.runningIds && state.mode === 'history' && !state.historyLoading && !state.keepLoading)
    reloadClosed()
  renderSetup()
  if (state.onlyHere && state.hereAsked && state.hereAsked !== hereKey()) {
    // WHY: its hits are of the workspace before this one, and more of them may be on their way.
    if (state.toolScan) void stopToolScan()
    void loadHistory(false)
  }
  if (wasMissing && !state.snapshot.missing) {
    void loadHistory(false)
    void loadProjects()
    void start.read(true)
    if (state.tab === 'skills') void skills.refresh()
    if (state.tab === 'side') void side.show()
  }
  renderHeader()
  renderIndexStrip()
  renderFilters()
  // ADR-0154: the held order is for someone who is using the list; left alone, it follows what matters now.
  if (performance.now() - state.touchedAt > LIVE_HOLD_MS) state.liveShown = []
  renderList(force)
  if (!document.hidden && !state.snapshot.missing) start.keepFresh()
  askFront()
  const menuKey = JSON.stringify([
    state.snapshot.orcaChat,
    state.snapshot.workspacePath,
    state.snapshot.workspaceId,
  ])
  const menuSame = menuKey === state.startMenuKey
  state.startMenuKey = menuKey
  if (state.openPopover === 'agy') {
    if (menuSame) return afterSnapshot()
    const hadFocus = els.popover.contains(document.activeElement)
    renderPopover()
    if (hadFocus) els.popover.querySelector('.agy-kb-box')?.focus({ preventScroll: true })
  } else if (state.pendingOpenAgyPicker && state.snapshot.orcaChat?.supported) {
    openAgyPickerFromBar()
  }
  afterSnapshot()
}

function afterSnapshot() {
  if (state.readerData && !state.readerLoading) renderReader(false)
  side.sessionsChanged()
}

function tickAges() {
  const now = Date.now()
  for (const node of els.listPane.querySelectorAll('[data-age]')) {
    const due = node._ageDue
    if (due && now < due) continue
    const iso = node.getAttribute('data-age')
    const next = node.hasAttribute('data-closed') ? STR.closedAt(whenLabel(iso)) : whenLabel(iso)
    if (node.textContent !== next) node.textContent = next
    node._ageDue = historyWhenNext(iso, now)
  }
}

// ADR-0131: a redraw under a held button could move the row away and lose the click, so it waits for the release.
function wirePress() {
  for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown'])
    root.addEventListener(type, () => (state.touchedAt = performance.now()), { passive: true })
  const release = () => {
    if (!state.pressing) return
    state.pressing = false
    setTimeout(() => {
      if (state.pendingRedraw && !state.pressing && !state.openPopover) renderList(true)
    })
  }
  els.listPane.addEventListener('pointerdown', (ev) => {
    if (ev.button === 0 && ev.target.closest('.s-row, button')) state.pressing = true
  })
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, release, true)
  window.addEventListener('blur', release)
  window.addEventListener('pointermove', (ev) => ev.buttons || release(), true)
}

function wireGlobalEvents() {
  wirePress()
  document.addEventListener('click', (ev) => {
    if (
      state.openPopover &&
      // WHY: a menu item that opens the next popover is off the page by now, and the path still says where it was.
      !ev.composedPath().includes(els.popover) &&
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
      if (state.openPopover) closePopover()
      if (state.tab === 'skills') {
        skills.focusSearch()
        return
      }
      if (state.tab) setMode(state.mode)
      if (state.readerOpen && !isWide()) {
        state.readerOpen = false
        renderReader(false)
      }
      els.searchInput.focus()
      return
    }
    if (state.tab && !state.openPopover) return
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
          const cur = state.menuFocusIdx < 0 ? (ev.key === 'ArrowDown' ? -1 : 0) : state.menuFocusIdx
          state.menuFocusIdx = (cur + (ev.key === 'ArrowDown' ? 1 : -1) + rowEls.length) % rowEls.length
          syncPopoverOptionFocus()
          return
        }
        const onControl =
          els.popover.contains(document.activeElement) && document.activeElement?.closest('button, input')
        if (ev.key === 'Enter' && !onControl && !inField) {
          ev.preventDefault()
          const picked = rowEls[state.menuFocusIdx]
          if (!picked) return
          if (ev.metaKey || ev.ctrlKey || ev.shiftKey) picked.querySelector('.agy-plus-btn')?.click()
          else picked.click()
          return
        }
      }
      // WHY: the rows of the page below have shortcuts of their own, which are not for a key pressed in this menu.
      return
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

    // WHY: the session lists under another tab keep their selection, and no key may open or resume one unseen.
    if (state.tab || inField || ev.target?.closest?.('.s-chip')) return
    if (ev.key.toLowerCase() === 'n' && !ev.metaKey && !ev.ctrlKey && !ev.altKey && isLiveViewOnly()) {
      ev.preventDefault()
      goNext()
      return
    }

    const head = ev.target?.closest?.('.grp-head[data-group]')
    if (head && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
      ev.preventDefault()
      if ((head.getAttribute('aria-expanded') === 'true') === (ev.key === 'ArrowLeft')) head.click()
      return
    }
    const rowEls = [...els.listPane.querySelectorAll('.s-row[data-key]')]
    if (!rowEls.length) return
    const keys = rowEls.map((n) => n.getAttribute('data-key'))
    const idx = keys.indexOf(state.selectedKey)
    // WHY: Enter belongs to the button that has the focus; the arrows hand it back to the list.
    if (ev.key === 'Enter' && ev.target?.closest?.('button')) return
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault()
      ev.target?.closest?.('button')?.blur()
      const nextIdx =
        ev.key === 'ArrowDown' ? Math.min(keys.length - 1, idx + 1) : Math.max(0, idx <= 0 ? 0 : idx - 1)
      const nextKey = keys[nextIdx]
      state.selectedKey = nextKey
      syncRowClassesInPlace()
      rowEls[nextIdx]?.scrollIntoView({ block: 'nearest' })
      if (isWide()) {
        const r = findRowByKey(nextKey)
        if (r) void selectAndRead(r, false, true)
      }
    } else if (ev.key === 'Enter' && idx >= 0) {
      ev.preventDefault()
      const r = findRowByKey(state.selectedKey)
      if (!r) return
      if (ev.metaKey || ev.ctrlKey) {
        if (r._live) {
          if (r.openKind) void doOpenLive(r)
          else {
            toast(STR.outsidePreview)
            void selectAndRead(r, true, true)
          }
        } else {
          void doOpenOrResumeHistory(r)
        }
      } else if (!isWide() && ((r._live && r.openKind) || (!r._live && canJumpTo(r)))) {
        if (r._live) void doOpenLive(r)
        else void doOpenOrResumeHistory(r)
      } else {
        void selectAndRead(r, true, true)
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
  if (state.tab) showTab(state.tab)
  if (state.tab === 'side') void side.show()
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
    orca.plugin.on('sessions.updated', (snap) => {
      applySnapshot(snap)
      hand?.follow()
    })
    void hand?.look()
    orca.plugin.on('agy.openPicker', () => openAgyPickerFromBar())
    orca.plugin.on('skills.open', () => openSkills(true))
    orca.plugin.on('skills.list', (list) => skills.take(list))
    orca.plugin.on('sidechat.progress', (ev) => side.progress(ev))
    orca.plugin.on('sidechat.lost', (ev) => side.lost(ev.chats))
    orca.plugin.on('history.tools', (ev) => {
      if (ev.tag !== undefined && ev.tag !== state.toolSeq) return
      if (!state.toolScan || (state.toolScan.job && ev.job && state.toolScan.job !== ev.job)) return
      const { askedAt } = state.toolScan
      if (state.closed) for (const r of ev.hits || []) r._endedAt = askedAt
      state.toolScan = {
        askedAt,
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
  setInterval(() => askFront('tick'), FRONT_ASK_MS)
  root.addEventListener('pointerenter', () => askFront())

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

  if (held) keepPrefs()

  // WHY: load bootstrap, first history page, and project sidebar concurrently so the panel paints in one burst (ADR-0129).
  const bootP = orca.plugin
    .request('bootstrap')
    .then((res) => {
      if (res?.meta) {
        state.meta = res.meta
        const lang = res.meta.language
        if (typeof lang === 'string' && lang !== savedLang()) {
          writeKept(LANG_KEY, lang)
          // WHY: every text is chosen once, at the start; only a kept setting may start the page again, or it never ends.
          if (savedLang() === lang && isZh(lang) !== ZH) location.reload()
        }
      }
      if (res?.workspacePath) state.snapshot.workspacePath = res.workspacePath
      start.moved(state.snapshot.workspacePath, state.snapshot.workspaceId)
      if (res?.snapshot) applySnapshot(res.snapshot, true)
      if (res?.openAgyPicker) openAgyPickerFromBar()
      void start.read()
      if (res?.openSkills) openSkills(true)
      void side.wake()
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
      side.sessionsChanged()
    })

  // WHY: grouping by the user's own categories is known only once they are read; listing first would draw by time.
  const listed =
    state.groupBy === 'category'
      ? loadProjects().then(() => loadHistory(false))
      : Promise.all([loadHistory(false), loadProjects()])
  await Promise.all([bootP, listed])
}

void init()
