// ADR-0150, spec §3.64: side chats. The user asks about a session while it works; one of their accounts answers here.
// sideby keeps the chats and runs the answers. This view keeps what belongs to one chat (draft, choice, error,
// reading position) in that chat's slot, so nothing depends on which tab is in front.
import {
  applySideProgress,
  keptEdited,
  keptNewer,
  keptPick,
  mdBlocks,
  selectOffer,
  sideBackIn,
  sideFailed,
  sideNext,
  sidePhase,
  sideQuote,
  sideShrink,
  sideUpload,
} from './shared.js'

const SLOW_MS = 15_000
const POLL_MS = 1_000
/** WHY: sideby writes a running answer down about every 0.3 s, so a gap can be filled only after that. */
const GAP_MS = 350
const FRONT_QUIET_MS = 1_500
const SAID_MS = 1_800
const MOVE_MS = 160
const FOLLOW_MS = 3_000
/** WHY: where the focus goes when the button it stood on is not there after its press. */
const GIVE_NEXT = { save: 'copy', drop: 'no', no: 'drop', yes: 'drop' }
const MODELS_WAIT_MS = 150
const ASK_MS = 100_000
/** WHY: the user selects the area in this time; sideby itself gives up after 120 s. */
const CAPTURE_MS = 130_000
const MAX_FILES = 4
const MAX_FILE_BYTES = 4 * 1024 * 1024
const MAX_PIECES = 80
const PIECES_MS = 10_500
const END_PX = 32
const EDGE_PX = 18
const FADE_PX = 36
const MAX_KEPT_SESSIONS = 40
const MAX_READS = 5
const BEHIND_READS = 5
const STOP_MS = 10_000
/** WHY: an answer that says nothing for this long is read once, so an end that never came does not leave Stop there for good. */
const QUIET_MS = 20_000
const MODELS_MS = 600_000
const RAIL_PX = 840
const SENDING = 'sending'
// WHY: measured first text of these tools is 12 to 16 s, a whole answer up to 52 s (spec §3.64).
const SLOW_TOOLS = ['grok', 'agy']
/** ADR-0150: which cures a problem gets, the best first; a cure that cannot work now is left out when it is shown. */
const CURES = {
  'quota-reached': ['swap', 'other', 'again'],
  'login-needed': ['swap', 'other', 'again'],
  'none-signed-in': ['again'],
  'no-accounts': ['again'],
  'all-full': ['again'],
  'cannot-answer': ['swap', 'other'],
  choose: ['other'],
  'who-changed': ['again', 'other'],
  'not-installed': ['swap', 'other', 'again'],
  disabled: ['swap', 'other', 'again'],
  network: ['again'],
  'network-unknown': ['again'],
  timeout: ['again', 'other'],
  interrupted: ['again'],
  'host-failed': ['again', 'other'],
  failed: ['again', 'other'],
  'not-saved': ['copy', 'again'],
  'chat-full': ['fresh'],
  'too-many': ['again'],
  busy: ['fresh', 'again'],
  refused: ['again'],
  'other-company': ['again', 'other'],
  'record-unreadable': ['session', 'again'],
  'record-too-big': ['session'],
  'answer-cut': ['again'],
  'record-empty': ['again'],
  unreadable: ['again', 'close'],
  'no-session': ['session'],
  'several-sessions': ['session'],
  'no-chat': ['fresh'],
  'too-long': ['edit'],
  'empty-question': ['edit'],
  'bad-value': ['model'],
  lost: ['again'],
  gap: ['again'],
  'whole-failed': ['part'],
  'no-images': ['other', 'edit'],
  'file-gone': ['edit'],
  'file-type': ['edit'],
  'file-too-big': ['edit'],
  'too-many-files': ['edit'],
  any: ['again', 'other'],
}
const ANSWERS = ['claude', 'codex', 'grok', 'agy']
/** ADR-0163: how many steps stand open while it works, and how many that went wrong stay in sight afterwards. */
const LIVE_STEPS = 4
const BAD_STEPS = 3
/** ADR-0163: what the session's permission mode does without asking; of one not known here nothing is said. */
const ACTS = { bypassPermissions: 'actsAlone', auto: 'actsAlone', acceptEdits: 'editsAlone' }
/** ADR-0163: what a tool does, for its icon and its plain word. */
const DOES = {
  run: ['Bash', 'PowerShell'],
  read: ['Read', 'NotebookRead'],
  change: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'],
  search: ['Grep', 'Glob', 'LS', 'ToolSearch'],
  web: ['WebFetch', 'WebSearch'],
  skill: ['Skill', 'SlashCommand'],
  helper: ['Task', 'Agent'],
  question: ['AskUserQuestion'],
}
const STEP_ICONS = {
  run: 'terminal',
  read: 'file',
  change: 'pencil',
  search: 'search',
  web: 'globe',
  skill: 'spark',
  helper: 'helper',
  question: 'ask',
  note: 'say',
  other: 'plug',
}
const FIX = { old: 'sideby update', missing: 'npm install -g sideby' }

export const SIDE_TEXT = {
  en: {
    tab: 'Side chat',
    tabTip: 'Ask about a session while it works',
    rowTip: 'Open a side chat about this session',
    emptyTitle: 'Ask without interrupting it',
    emptyText:
      'It keeps working and never sees your question. One of your accounts reads its record and answers here.',
    emptyTools:
      'It keeps working and never sees your question. The side chat reads its record, and can look around with the same tools, skills and permissions. It changes something only when you ask for it.',
    emptyToolsIdle:
      'It never sees your question. The side chat reads its record, and can look around with the same tools, skills and permissions. It changes something only when you ask for it.',
    exampleLook: 'What are my other sessions doing right now?',
    example1: 'What is it doing right now, in plain words?',
    example2: 'Why did it choose this way?',
    example3: 'What should I check when it is done?',
    placeholder: 'Ask about this session',
    followPlaceholder: 'Ask a follow-up',
    send: 'Send',
    stop: 'Stop',
    stopping: 'Stopping…',
    newChat: 'New side chat',
    newTab: 'New side chat',
    closeTab: 'Close, the side chat is kept',
    allChats: 'Side chats about this session',
    noChats: 'No side chats yet',
    openMark: 'In a tab',
    remove: 'Remove',
    removeAsk: 'Remove it? This cannot be undone.',
    cancel: 'Cancel',
    chooseSession: 'Choose a session for the side chat',
    running: 'Running',
    ended: 'Ended, with side chats',
    noSessionTitle: 'No session is running',
    noSessionText: 'Start one in Orca, or open a past session in History and start a side chat there.',
    frontNow: 'You are now in “{title}”',
    frontGo: 'Open side chat',
    reading: 'Reading its record…',
    runningTool: 'It is running {tool} now',
    ranTool: 'It was running {tool} when you asked',
    slow: 'Taking longer than usual. You can wait or stop.',
    slowTool: '{tool} often takes up to a minute. You can wait or stop.',
    stopped: 'You stopped this answer.',
    doneStays: 'What was already done stays done.',
    stepsNow: 'Working on it…',
    stepsMore: '{n} steps',
    step: 'Took 1 step',
    steps: 'Took {n} steps',
    stepsFailed: '{n} failed',
    stepsDenied: '{n} not allowed',
    stepsLeftOut: 'The first {n} steps are not shown.',
    stepFailed: 'Failed',
    stepDenied: 'Not allowed',
    stepStopped: 'Stopped',
    stepRunning: 'Running',
    stepInput: 'What it was given',
    stepResult: 'Result',
    does: {
      run: 'Run',
      read: 'Read',
      change: 'Change',
      search: 'Search',
      web: 'Web',
      skill: 'Use skill',
      helper: 'Ask a helper',
      question: 'Ask you',
      note: '',
      other: 'Use {tool}',
    },
    asks: {
      run: 'It wants to run this command',
      read: 'It wants to read this',
      change: 'It wants to change this file',
      search: 'It wants to search',
      web: 'It wants to open this on the web',
      skill: 'It wants to use this skill',
      helper: 'It wants to start a helper',
      question: 'It has a question for you',
      other: 'It wants to use {tool}',
    },
    allow: 'Allow',
    deny: "Don't allow",
    askCut: 'This is only the beginning: it is too long to show whole.',
    askGone: 'This no longer needs an answer.',
    askOther: 'Another answer',
    askAnswer: 'Answer',
    askSkip: "Don't answer",
    askFailed: 'Your answer did not get through: ',
    askUnsure: 'sideby did not respond, so it is not known whether your answer arrived. You can press again.',
    actsAlone: 'Acts without asking, like the session',
    editsAlone: 'Changes files without asking, like the session',
    recordOnly: 'Answers from the conversation only',
    folderGone: "The session's folder is gone, so it answers from the conversation only.",
    answering: 'Answering',
    unread: 'New answer',
    newest: 'Newest',
    omitted: 'The {n} oldest questions are not shown.',
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: "Couldn't copy. Try again.",
    who: 'Who answers',
    whoTip: 'Choose who answers',
    follow: 'Follow this session',
    followNote: 'Uses the model this session uses, and changes with it.',
    following: 'Follows session',
    pinned: 'Your choice',
    pinnedNote: 'Kept for all sessions of this service, until you choose “Follow this session”.',
    pickFailed: 'Your choice was not saved: ',
    add: 'Add a picture or file',
    addFile: 'Add image or file',
    addShot: 'Take screenshot',
    shooting: 'Select an area on the screen. Press Esc to cancel.',
    dropHere: 'Drop to add it to your question',
    files: 'Added files',
    fileReading: 'Reading {name}',
    fileReady: '{name} was added',
    fileDrop: 'Remove {name}',
    filePlaceholder: 'Ask about what you added',
    blind: "{tool} can't see pictures",
    blindBefore: "{tool} can't see the pictures of your earlier questions.",
    unseen: 'This answer did not see: {names}',
    cutFiles: 'Too long, so this answer saw only the beginning of: {names}',
    blindText: "{tool} can't see pictures. Choose another account to answer, or remove the picture.",
    otherTools: 'Other services',
    otherNote: 'If you choose one of these, the company behind it sees the part of the session that is read.',
    used: '{n}% used',
    model: 'Model',
    effort: 'Thinking',
    ownModel: 'This account always uses the model in its own settings.',
    modelType: 'Type a model name',
    modelDefault: 'Default model',
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    xhigh: 'Extra',
    max: 'Max',
    again: 'Ask again',
    oldTitle: 'sideby needs an update',
    oldText: 'Run this in a terminal to update sideby, then try again:',
    retry: 'Try again',
    endedWord: 'Ended',
    working: 'Working',
    needsYou: 'Waiting for you',
    emptyIdle: 'It never sees your question. One of your accounts reads its record and answers here.',
    openHistory: 'Open History',
    otherApi:
      '{account} uses its own key. The service it connects to will see the part of the session that is read.',
    otherUsed: 'The company behind {tool} will see the part of the session that is read.',
    whyLogin: 'Not signed in',
    whyTool: "sideby can't use this tool safely for side chats yet",
    whyCodexApi: "Codex can't reach its API while its tools are off",
    swap: 'Ask {account} instead',
    other: 'Choose another account',
    askNew: 'Ask again in a new side chat',
    closeThis: 'Close this tab',
    edit: 'Edit the question',
    pickSession: 'Choose another session',
    pickOne: 'Choose a session',
    askAnyway: 'Ask anyway',
    coreSays: 'sideby says: ',
    pickModel: 'Choose another model',
    copyAnswer: 'Copy answer',
    reload: 'Reload the panel',
    fullStop: '. ',
    stopFailed: 'It could not be stopped. Try again.',
    give: 'Give to the session',
    giveTip: 'Save this answer so the session can read it',
    giveTitle: 'What should the session know?',
    givePick: 'Answers to include',
    giveText: 'Conclusion',
    giveHint: 'You can edit it. Nothing is sent: the session reads it when you ask it to.',
    giveYours: 'You changed this text, so unticking an answer takes nothing out of it.',
    giveChanged: 'Nothing was deleted: the conclusion changed. Check it, then click Delete again.',
    giveUnread: 'The conclusion saved here could not be read, so nothing was changed. Try again.',
    giveSave: 'Save',
    giveSaved: 'Saved. Paste this line into the session, and it reads the conclusion:',
    giveLine: 'Read what my side chat concluded: run {cmd}',
    giveCopy: 'Copy this line',
    giveEdit: 'Edit',
    giveDrop: 'Delete',
    giveDropAsk: 'Delete this conclusion? The side chat stays.',
    giveTaken: 'The session read the conclusion ({when}).',
    giveTakenBy: '{who} read the conclusion ({when}).',
    giveTakenAny: 'The conclusion was read ({when}).',
    giveMark: 'Conclusion not read yet',
    offer: 'Ask about the selected text',
    quote: 'Quote',
    quoteNew: 'New side chat',
    quoteCut: 'First 1,000 characters only',
    quoteDrop: 'Leave out “{text}”',
    quoteFull: 'You can add up to 4 quotes per question. Remove one to add another.',
    quotePlaceholder: 'Ask about what you quoted',
    read: 'Reads',
    readWhole: 'Whole conversation',
    readPart: 'Last part',
    readWholeNote:
      "This session's own account and model will answer. One question uses about as much quota as one more step of the session.",
    readPartNote: 'Quick, and any account can answer. Something said much earlier may be missing.',
    fromWhole: 'From the whole conversation',
    fromPart: 'From the last part of the conversation',
    askPart: 'Try last part',
    noWhole: {
      tool: 'Only Claude Code sessions can be read whole for now.',
      api: 'This session uses an account with its own key, so only its last part is read.',
      account: "This session's own account cannot answer now, so only the last part is read.",
      record: "This session's record lacks what is needed to read it whole.",
      version: 'sideby has not tested reading the whole conversation on this version of Claude Code yet.',
      old: 'This session was quiet for a while. Reading the whole conversation again would use a lot of quota, so only the last part is read.',
      cache:
        'Last time, reading the whole conversation may have used extra quota, so only the last part is read.',
      failed: 'Reading it whole did not work last time, so only the last part is read.',
      other:
        'Only the account and model of this session can read it whole. Choose “Follow this session” for that.',
    },
    errors: {
      'quota-reached': ['{account} reached its limit', 'Switch to another account to ask right away.'],
      'login-needed': [
        '{account} is signed out',
        'Sign in with this command in a terminal, or let another account answer.',
      ],
      'none-signed-in': [
        'Sign in to an account first',
        'Run the command below in your terminal to sign in. Then come back and ask again.',
      ],
      'no-accounts': [
        'Add an account that can answer',
        'Run this in a terminal, follow the steps, then ask again.',
      ],
      'all-full': [
        'All accounts reached their limit',
        'Run the first command to check when they reset. Run the second to add another account.',
      ],
      'cannot-answer': [
        "{account} can't answer here",
        "This account can't answer questions safely yet. Choose another one.",
      ],
      'not-installed': ["{tool} isn't installed", 'Install {tool} first, or pick another account to answer.'],
      disabled: ['{account} is paused', 'Run this command to turn it back on, or pick another account.'],
      network: [
        "Can't ask from this network",
        "sideby doesn't send questions from this location. Check your proxy and try again.",
      ],
      'network-unknown': [
        "Couldn't check the network",
        'sideby checks where you are before it asks. This command says what is wrong.',
      ],
      choose: [
        'Choose who answers',
        'No account of the service this session uses can answer now. The company behind the one you choose will see the part of the session that is read.',
      ],
      'who-changed': [
        'Who answers has changed',
        'The account, the model, or what it can read or use is another one now, so nothing was sent. Look at it below, then ask.',
      ],
      'other-company': [
        'Another company would see this',
        'You chose {account}. The company behind it would see the part of the session that is read. Nothing was sent yet.',
      ],
      timeout: [
        'No full answer after 5 minutes',
        'sideby stopped waiting. Ask again, or choose a faster account or model.',
      ],
      interrupted: ['The answer was cut off', 'sideby or Orca closed before it was finished.'],
      'host-failed': ['{tool} stopped before it finished', 'Ask again, or let another account answer.'],
      failed: ["Couldn't start the answer", 'Please try asking again in a moment.'],
      'not-saved': [
        "This answer wasn't saved",
        'The disk may be full. Copy the answer now, or it is gone when Orca closes.',
      ],
      'chat-full': ['This side chat is full', 'Go on in a new side chat. This one is kept.'],
      'too-many': ['4 answers are already running', 'Stop one, or wait for one to finish.'],
      busy: ['Still answering', 'Wait for it to finish, or ask in a new side chat.'],
      'record-unreadable': [
        "Can't read this session's record",
        'The AI tool may have moved or deleted it. Ask about another session instead.',
      ],
      'record-too-big': [
        'This session is too long to read',
        'sideby cannot read a record this long from this tool. Ask about another session instead.',
      ],
      'answer-cut': [
        'The end of this answer is missing',
        'It is longer than sideby keeps. Ask for a shorter answer.',
      ],
      'record-empty': [
        'Nothing to read yet',
        'This session has only just started. Ask again once it has done something.',
      ],
      unreadable: ["Can't read this right now", 'Nothing was changed or deleted. Try again in a moment.'],
      'no-session': [
        "Can't find this session",
        'It may have been deleted. Pick another session to ask about.',
      ],
      'several-sessions': [
        'More than one session matches',
        'Pick the session you want to ask about from the list.',
      ],
      'no-chat': ['This side chat was deleted', 'Start a new side chat to ask again.'],
      'too-long': ['Your question is too long', 'Shorten it to 8,000 characters or less.'],
      'empty-question': ['Type a question first', ''],
      'empty-conclusion': ['There is nothing to save yet', 'Write something first.'],
      'kept-changed': [
        'Nothing was saved',
        'The conclusion kept here has changed. Your text is still here; save again to keep it instead.',
      ],
      'kept-too-long': ['The conclusion is too long', 'Shorten it to 20,000 characters or less.'],
      'bad-value': ["Model or thinking level won't work", 'Pick a different option for {account}.'],
      'whole-failed': ['No answer from the whole conversation', '{tool} could not do it this time.'],
      'no-images': [
        "{tool} can't see pictures",
        'Nothing was sent. Choose another account to answer, or remove the picture.',
      ],
      'file-type': [
        "This kind of file can't be added",
        'Add a picture (PNG, JPEG, GIF, WebP) or a plain text file. For anything else, a screenshot works.',
      ],
      'file-too-big': ['This file is too big', 'A picture can have up to 4 MB, a text file up to 200 KB.'],
      'answer-missing': ['Answer every question first', 'Nothing was sent.'],
      'too-many-files': ['A question takes up to 4 files', 'Remove one to add another.'],
      'file-gone': ["An added file can't be read any more", 'Remove it, then add it again.'],
      'no-capture': ["A screenshot can't be taken from here", 'Take one yourself, then paste it here.'],
      'capture-failed': [
        'macOS did not allow the screenshot',
        'Allow screen recording for Orca in System Settings › Privacy & Security, or press ⌃⇧⌘4 and paste it here.',
      ],
      lost: ["sideby didn't respond", 'Wait a moment, then try again.'],
      gap: [
        'Part of the answer is missing',
        'The answer is saved, but not all of it has loaded. Try again loads the rest; it does not ask again.',
      ],
      any: ["Couldn't get an answer", 'Ask again in a moment.'],
    },
  },
  zh: {
    tab: '侧聊',
    tabTip: '会话在工作时，在旁边问一句',
    rowTip: '打开这个会话的侧聊',
    emptyTitle: '问一句，不打断它',
    emptyText: '它会继续工作，也看不到你的问题。你的一个账号会读它的记录，在这里回答。',
    emptyTools:
      '它会继续工作，也看不到你的问题。侧聊会读它的记录，也能用同样的工具、技能和权限去查看。你明确要求，它才会改东西。',
    emptyToolsIdle:
      '它看不到你的问题。侧聊会读它的记录，也能用同样的工具、技能和权限去查看。你明确要求，它才会改东西。',
    exampleLook: '我的其他会话现在在做什么？',
    example1: '用大白话说，它现在在做什么？',
    example2: '它为什么选了这种做法？',
    example3: '它做完后我该检查哪些地方？',
    placeholder: '问问这个会话',
    followPlaceholder: '继续问',
    send: '发送',
    stop: '停止',
    stopping: '正在停止…',
    newChat: '新侧聊',
    newTab: '新侧聊',
    closeTab: '关闭，侧聊会保留',
    allChats: '这个会话的侧聊',
    noChats: '还没有侧聊',
    openMark: '标签中',
    remove: '删除',
    removeAsk: '删除后无法恢复，确定吗？',
    cancel: '取消',
    chooseSession: '选一个会话来侧聊',
    running: '运行中',
    ended: '已结束，有过侧聊',
    noSessionTitle: '没有正在运行的会话',
    noSessionText: '在 Orca 里启动一个，或在“历史”里打开以前的会话，再开侧聊。',
    frontNow: '你现在在“{title}”',
    frontGo: '打开侧聊',
    reading: '正在读它的记录…',
    runningTool: '它正在运行 {tool}',
    ranTool: '你问的时候它在运行 {tool}',
    slow: '比平时久一些，可以再等等，或停止。',
    slowTool: '{tool} 常常要一分钟左右，可以再等等，或停止。',
    stopped: '你停止了这次回答。',
    doneStays: '已经做完的部分不会撤回。',
    stepsNow: '正在处理…',
    stepsMore: '{n} 步',
    step: '用了 1 步',
    steps: '用了 {n} 步',
    stepsFailed: '{n} 步失败',
    stepsDenied: '{n} 步没有允许',
    stepsLeftOut: '最早的 {n} 步没有显示。',
    stepFailed: '失败',
    stepDenied: '没有允许',
    stepStopped: '已停止',
    stepRunning: '正在运行',
    stepInput: '给它的内容',
    stepResult: '结果',
    does: {
      run: '运行',
      read: '查看',
      change: '修改',
      search: '搜索',
      web: '上网查',
      skill: '用技能',
      helper: '派助手',
      question: '问你',
      note: '',
      other: '用 {tool}',
    },
    asks: {
      run: '它想运行这条命令',
      read: '它想查看这个内容',
      change: '它想修改这个文件',
      search: '它想搜索',
      web: '它想打开这个网页',
      skill: '它想用这个技能',
      helper: '它想派一个助手',
      question: '它有个问题要问你',
      other: '它想用 {tool}',
    },
    allow: '允许',
    deny: '不允许',
    askCut: '内容太长，这里只是开头部分。',
    askGone: '这个请求已经不需要回答了。',
    askOther: '其他回答',
    askAnswer: '回答',
    askSkip: '不回答',
    askFailed: '你的回答没有送到：',
    askUnsure: 'sideby 没有响应，不知道你的回答有没有送到。可以再按一次。',
    actsAlone: '和会话一样，不问就动手',
    editsAlone: '和会话一样，改文件不问',
    recordOnly: '只根据对话回答',
    folderGone: '会话的文件夹已经不在了，所以只根据对话回答。',
    answering: '正在回答',
    unread: '有新回答',
    newest: '最新',
    omitted: '最早的 {n} 个问题没有显示。',
    copy: '复制',
    copied: '已复制',
    copyFailed: '没复制成功，再试一次。',
    who: '谁来回答',
    whoTip: '选择谁来回答',
    follow: '跟随这个会话',
    followNote: '用这个会话正在用的模型，它换了也跟着换。',
    following: '跟随会话',
    pinned: '你选的',
    pinnedNote: '对这家服务的所有会话都有效，直到你选「跟随这个会话」。',
    pickFailed: '刚才的选择没有保存：',
    add: '添加图片或文件',
    addFile: '添加图片或文件',
    addShot: '截图',
    shooting: '在屏幕上框选一块区域，按 Esc 取消。',
    dropHere: '松开，添加到问题里',
    files: '已添加的文件',
    fileReading: '正在读取 {name}',
    fileReady: '已添加 {name}',
    fileDrop: '去掉 {name}',
    filePlaceholder: '就添加的内容提问',
    blind: '{tool} 看不了图片',
    blindBefore: '{tool} 看不到你前面问题里的图片。',
    unseen: '这个回答没有看到：{names}',
    cutFiles: '太长了，这个回答只看到开头部分：{names}',
    blindText: '{tool} 看不了图片。换个账号来回答，或去掉图片。',
    otherTools: '其他服务',
    otherNote: '选下面的账号回答时，对应的公司会看到被读取的那部分会话。',
    used: '已用 {n}%',
    model: '模型',
    effort: '思考强度',
    ownModel: '这个账号始终用它自己设置里的模型。',
    modelType: '输入模型名',
    modelDefault: '默认模型',
    low: '低',
    medium: '中',
    high: '高',
    xhigh: '很高',
    max: '最高',
    again: '再问一次',
    oldTitle: 'sideby 需要更新',
    oldText: '在终端运行下面的命令更新 sideby，再点“重试”：',
    retry: '重试',
    endedWord: '已结束',
    working: '工作中',
    needsYou: '在等你',
    emptyIdle: '它看不到你的问题。你的一个账号会读它的记录，在这里回答。',
    openHistory: '打开历史',
    otherApi: '{account} 用的是自己的 key，它连接的服务会看到被读取的那部分会话。',
    otherUsed: '{tool} 背后的公司会看到被读取的那部分会话。',
    whyLogin: '没有登录',
    whyTool: 'sideby 还不能安全地用这个工具做侧聊',
    whyCodexApi: '关掉工具后，Codex 连不上它的 API',
    swap: '改用 {account} 回答',
    other: '换个账号',
    askNew: '在新侧聊里再问一次',
    closeThis: '关闭这个标签',
    edit: '修改问题',
    pickSession: '换一个会话',
    pickOne: '选一个会话',
    askAnyway: '仍然提问',
    coreSays: 'sideby 的原话：',
    pickModel: '换个模型',
    copyAnswer: '复制回答',
    reload: '重新加载面板',
    fullStop: '。',
    stopFailed: '没能停止，再试一次。',
    give: '交给会话',
    giveTip: '保存这个回答，让会话能读到',
    giveTitle: '要让会话知道什么？',
    givePick: '包含哪些回答',
    giveText: '结论',
    giveHint: '可以改。sideby 不会发送，你让会话去看，它才会读。',
    giveYours: '你改过这段文字，取消勾选不会再删掉里面的内容。',
    giveChanged: '还没有删除：这份结论刚刚变过。请看一下，再删除。',
    giveUnread: '这里存的结论没能读出来，所以什么都没有改。请重试。',
    giveSave: '保存',
    giveSaved: '已保存。把这句话粘贴到会话里，它就会读这份结论：',
    giveLine: '看看我侧聊的结论：运行 {cmd}',
    giveCopy: '复制这句',
    giveEdit: '修改',
    giveDrop: '删除',
    giveDropAsk: '删除这份结论吗？侧聊会保留。',
    giveTaken: '会话已读过这份结论（{when}）。',
    giveTakenBy: '{who} 已读过这份结论（{when}）。',
    giveTakenAny: '这份结论已被读过（{when}）。',
    giveMark: '结论未读',
    offer: '就选中的文字提问',
    quote: '引用',
    quoteNew: '另开侧聊问',
    quoteCut: '只取前 1,000 字',
    quoteDrop: '去掉引用“{text}”',
    quoteFull: '一个问题最多引用 4 段。先去掉一段，再加新的。',
    quotePlaceholder: '就引用的内容提问',
    read: '读多少',
    readWhole: '整段会话',
    readPart: '最后一部分',
    readWholeNote: '用这个会话自己的账号和模型回答。一个问题消耗的额度，大约等于会话多走一步。',
    readPartNote: '更快，任何账号都能回答。很早说过的内容可能不在里面。',
    fromWhole: '读了整段会话',
    fromPart: '只读了最后一部分',
    askPart: '用最后一部分来答',
    noWhole: {
      tool: '目前只有 Claude Code 的会话可以整段读。',
      api: '这个会话用的是自己带 key 的账号，只读最后一部分。',
      account: '这个会话自己的账号现在不能回答，只读最后一部分。',
      record: '这个会话的记录缺少需要的信息，不能整段读。',
      version: 'sideby 还没在这个版本的 Claude Code 上测试过整段读取。',
      old: '这个会话停了一阵子。现在重读整段会话会消耗很多额度，所以只读最后一部分。',
      cache: '上次读取整段会话可能消耗较多额度，所以只读最后一部分。',
      failed: '上次整段读没有成功，所以只读最后一部分。',
      other: '只有这个会话自己的账号和模型能整段读。要整段读，就选「跟随这个会话」。',
    },
    errors: {
      'quota-reached': ['{account} 的额度用完了', '换个账号就能继续问。'],
      'login-needed': ['{account} 没有登录', '在终端运行下面的命令登录，或换个账号来回答。'],
      'none-signed-in': ['先登录一个账号', '在终端里运行下面的命令完成登录，再回来问。'],
      'no-accounts': ['先添加一个能回答的账号', '在终端运行下面的命令，按提示完成，再来问。'],
      'all-full': ['所有账号额度都用完了', '第一条命令查恢复时间，第二条添加新账号。'],
      'cannot-answer': ['{account} 不能在这里回答', '这个账号还不能安全地回答问题，换一个就行。'],
      'not-installed': ['还没安装 {tool}', '先安装 {tool}，或者换个账号来回答。'],
      disabled: ['{account} 已停用', '运行下面的命令重新启用，或换个账号来问。'],
      network: ['当前网络不能侧聊', '当前网络位置不支持发送问题，请检查代理后重试。'],
      'network-unknown': [
        '没能检查网络',
        'sideby 提问前会先确认你的网络位置。运行下面的命令，可以看到哪里有问题。',
      ],
      choose: [
        '选一下由谁回答',
        '这个会话所用的服务，现在没有账号能回答。你选的账号背后的公司会看到被读取的那部分会话。',
      ],
      'who-changed': [
        '回答的账号或模型变了',
        '账号、模型、思考强度或读多少刚刚变了，所以问题还没有发出。看一下下方现在的选择，再提问。',
      ],
      'other-company': [
        '另一家公司会看到会话内容',
        '你之前选了 {account}。它背后的公司会看到被读取的那部分会话。问题还没有发出。',
      ],
      timeout: ['等了 5 分钟还没答完', 'sideby 已停止等待。可以再问一次，或换个更快的账号或模型。'],
      interrupted: ['回答中断了', 'sideby 或 Orca 在答完之前关闭了。'],
      'host-failed': ['{tool} 没答完就停了', '可以再问一次，或换个账号来回答。'],
      failed: ['暂时无法开始回答', '请稍后再试一次。'],
      'not-saved': ['这个回答没能保存', '磁盘可能满了。请现在复制，关闭 Orca 后就没有了。'],
      'chat-full': ['这个侧聊太长了', '新开一个侧聊继续问，这个会保留。'],
      'too-many': ['已有 4 个回答在进行', '停掉一个，或等其中一个答完。'],
      busy: ['还在回答', '等它答完，或新开一个侧聊。'],
      'record-unreadable': ['读不到这个会话的记录', 'AI 工具可能移动或删除了它。可以换一个会话来问。'],
      'record-too-big': ['这个会话太长，读不了', 'sideby 读不了这个工具这么长的记录。可以换一个会话来问。'],
      'answer-cut': ['这个回答缺了后半段', '它太长，sideby 只保留了前面的部分。可以让它答得短一些。'],
      'record-empty': ['还没有内容可读', '这个会话刚开始，等它做了些事再问。'],
      unreadable: ['暂时读不出来', '内容没有改动，也没有删除。稍等一下再试。'],
      'no-session': ['找不到这个会话', '会话可能已删除，请换一个会话再问。'],
      'several-sessions': ['找到多个匹配的会话', '请从列表中选择要问的会话。'],
      'no-chat': ['这个侧聊已删除', '可以新开一个侧聊重新问。'],
      'too-long': ['问题太长了', '请精简到 8,000 字以内再发。'],
      'empty-question': ['请先输入问题', ''],
      'empty-conclusion': ['还没有可以保存的内容', '请先写一点。'],
      'kept-changed': ['还没有保存', '这里存的结论刚刚变过。你写的文字还在，再点一次「保存」就换成它。'],
      'kept-too-long': ['结论太长了', '请精简到 20,000 字以内再保存。'],
      'bad-value': ['当前模型或思考强度不可用', '请为 {account} 换一个选项。'],
      'whole-failed': ['没能用整段会话来回答', '{tool} 这次没有做到。'],
      'no-images': ['{tool} 看不了图片', '问题还没有发出。换个账号来回答，或去掉图片。'],
      'file-type': [
        '不能添加这种文件',
        '可以添加图片（PNG、JPEG、GIF、WebP）或纯文本文件。别的内容可以截图。',
      ],
      'file-too-big': ['这个文件太大了', '图片最多 4 MB，文本文件最多 200 KB。'],
      'answer-missing': ['请先回答每个问题', '还没有发出任何内容。'],
      'too-many-files': ['一个问题最多带 4 个文件', '先去掉一个，再加新的。'],
      'file-gone': ['有个文件已经读不到了', '去掉它，再重新添加。'],
      'no-capture': ['这里不能直接截图', '请自己截一张，再粘贴到这里。'],
      'capture-failed': [
        'macOS 没有允许截图',
        '在「系统设置 › 隐私与安全性」里允许 Orca 录制屏幕，或按 ⌃⇧⌘4 截图后粘贴到这里。',
      ],
      lost: ['sideby 没有响应', '请稍等一会儿，再试一次。'],
      gap: ['回答缺了一部分', '回答已经保存，只是没有全部加载出来。点“重试”会加载剩下的，不会再问一遍。'],
      any: ['没能得到回答', '稍等一下再问一次。'],
    },
  },
}

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ''))
const keyOf = (s) => `${s.account} ${s.sessionId}`
const isDraft = (id) => id.startsWith('new')
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** ADR-0150: why an account cannot answer, as a code; a sideby from before it had one says it in words only. */
export const reasonOf = ({ code, why = '' }) =>
  code ??
  (/not signed in/i.test(why)
    ? 'not-signed-in'
    : /safe way/i.test(why)
      ? 'no-safe-way'
      : /address of its API/i.test(why)
        ? 'api-unsupported'
        : undefined)

const roomLeft = (a) => a.canAnswer && !(a.usedPercent >= 100)
const leastUsed = (list) =>
  list.filter(roomLeft).toSorted((a, b) => (a.usedPercent ?? 0) - (b.usedPercent ?? 0))[0]

/** ADR-0150: whose service an account is, or the session's own (`source`): one with its own key is a service of its own. */
export const serviceOf = ({ ref, family, api, known }) =>
  known === false ? `? ${ref}` : api ? `api ${ref}` : family

/**
 * ADR-0150: whether what would answer `now` is what stood on the screen at the click. With nobody there, only the service
 * that sees the session already needs no look first.
 */
export function sameAnswer(shown, now) {
  if (!shown) return now.service === now.source
  // WHY: ADR-0163: an answer that may act is never started for someone who saw one that only reads.
  if (Boolean(shown.tools) !== Boolean(now.tools)) return false
  return ['ref', 'service', 'source', 'model', 'effort', 'read'].every(
    (k) => (shown[k] ?? '') === (now[k] ?? ''),
  )
}

/** ADR-0150: what an account can be asked with belongs to its service too. */
const modelsKey = (a) => `${serviceOf(a)} ${a.ref}`

/**
 * ADR-0150, ADR-0161: how a request says who answers. sideby itself looks up whom the session or the user's choice means
 * now; only an answer meant for one Account (`fixed`) names it. `expect` is what is on screen: when that is not what
 * sideby finds, nothing starts. A choice is kept when it is made, so a question never makes one.
 */
export function namedChoice({
  ref,
  service,
  source,
  api,
  pinned,
  fixed,
  model = '',
  effort = '',
  read,
  tools,
}) {
  const reads = read ? { read } : {}
  return {
    ...(fixed
      ? // WHY: an account with its own key takes no model; the one it has is only looked at.
        { account: ref, ...(model && !api ? { model } : {}), effort: api ? '' : effort }
      : pinned
        ? {}
        : { follow: true }),
    ...reads,
    // WHY: ADR-0163: a sideby from before side chats had tools says nothing of them, and refuses what it does not know.
    expect: {
      account: ref,
      service,
      source,
      model,
      effort,
      ...reads,
      ...(tools === undefined ? {} : { tools }),
    },
    remember: false,
    rememberRead: false,
  }
}

/** WHY: ADR-0161: a sideby from before it names only who is next; its own proposal is then what holds unasked. */
export function followed(got) {
  if (got.follow || got.pin || !got.next) return got
  const from =
    got.read === 'whole' && got.whole?.can ? got.whole : got.accounts.find((a) => a.ref === got.next)
  if (!from) return got
  return { ...got, follow: { account: from.account ?? got.next, model: from.model, effort: from.effort } }
}

/**
 * ADR-0161: the files a paste brings, none when it is text: cells of a spreadsheet come with a picture of themselves, and a
 * copied file comes with its name as text.
 */
export function pastedFiles(data) {
  const files = [...(data?.files ?? [])]
  const text = files.length ? data.getData('text/plain').trim() : ''
  return !text || files.some((f) => f.name && text.includes(f.name)) ? files : []
}

/** ADR-0161: files beside words, as `sideBackIn` has quotes: what comes back goes before what was added since. */
export const filesBack = (box, back) => [...back, ...box.filter((x) => !back.some((y) => y.id === x.id))]

/**
 * ADR-0150: what a read brought, joined to what is held: a late read takes back neither a newer question nor an end.
 * `before`: the questions held when the read was asked for; one it leaves out is gone, any other came after it.
 */
export function joinTurns(held = [], got = [], before = new Set()) {
  const mine = new Map(held.map((t) => [t.id, t]))
  const joined = got.map((t) => {
    const h = mine.get(t.id)
    if (!h || t.status !== 'answering') return t
    if (h.status !== 'answering') return h
    // WHY: ADR-0163: words written before a step leave the answer and become a step, so more steps are the later state.
    // WHY: both numbers only ever grow, so of two with as many steps the one that dropped more is the later.
    const more = stepCount(h) - stepCount(t) || (h.stepsLeftOut ?? 0) - (t.stepsLeftOut ?? 0)
    const base = more > 0 || (!more && h.answer.startsWith(t.answer)) ? h : t
    // WHY: the later of the two has the whole list; the other can only know that a step in it has ended.
    const ended = new Map(
      (base === h ? t : h).steps?.flatMap((x) => (x.status === 'running' ? [] : [[x.id, x]])),
    )
    const steps = base.steps?.map((x) => (x.status === 'running' && ended.get(x.id)) || x)
    return same(steps, base.steps) ? base : { ...base, steps }
  })
  const known = new Set(got.map((t) => t.id))
  return [...joined, ...held.filter((t) => !known.has(t.id) && !before.has(t.id))]
}

const stepCount = ({ steps, stepsLeftOut = 0 }) => (steps?.length ?? 0) + stepsLeftOut
/**
 * ADR-0163: a step that came or changed, in its place. What goes is sideby's to say: `oldest` is the first step it still
 * keeps, `stepsLeftOut` how many went before it. `late`: the event waited for a read, which can be the later of the two.
 */
export function withStep(
  { steps = [], stepsLeftOut: left = 0 },
  { step, oldest, stepsLeftOut },
  late = false,
) {
  const now = stepsLeftOut ?? left
  const was = step && steps.find((x) => x.id === step.id)
  let next = steps
  if (was)
    next = steps.map((x) => (x === was && (step.status !== 'running' || x.status === 'running') ? step : x))
  // WHY: a step the read left out was dropped since; it must not come back at the end of the list.
  else if (step && !(late && now < left)) next = [...steps, step]
  const at = next.findIndex((x) => x.id === oldest)
  // WHY: a step not known here is newer than all that are, except for the one the event brings.
  if (now >= left && at >= 0) next = next.slice(at)
  else if (now > left) next = next.filter((x) => x.id === step?.id)
  const count = Math.max(now, left)
  return { steps: next, ...(count ? { stepsLeftOut: count } : {}) }
}

/** ADR-0163: what a step does as one of the kinds with a word of its own, and the name of any other tool as people read it. */
export function stepDoes({ kind, tool = '' }) {
  if (kind === 'note') return { does: 'note', tool: '' }
  const does = Object.keys(DOES).find((k) => DOES[k].includes(tool)) ?? 'other'
  const [, server, operation] = /^mcp__(.+?)__(.+)$/.exec(tool) ?? []
  // WHY: this is what a user says yes to, so the name stands as it is: two tools never look like one.
  return { does, tool: server ? `${server}: ${operation}` : tool }
}

/** WHY: two accounts can hold a session with the same id; a row of the panel names its account by the label. */
export const isRowOf = (row, session) =>
  row.sessionId === session.sessionId &&
  (row.account === session.accountLabel || row.account === session.account)

/** WHY: a mark whose other half is still on its way would show as a star or a backtick and then vanish. */
function untilClosed(text) {
  const table = /(?:^|\n)((?:\|[^\n]*\n)*)(\|[^\n]*)?$/.exec(text)
  if (table?.[0].includes('|')) {
    const [, rows, last = ''] = table
    const head = rows.split('\n').length < 3
    if (head || last) return text.slice(0, text.length - last.length - (head ? rows.length : 0))
  }
  const from = text.lastIndexOf('\n') + 1
  let line = text.slice(from)
  if (/^\s*(#{1,6}|[-*+>]|\d+[.)]|\*{1,2}|`{1,2}|_{1,2})\s*$/.test(line)) return text.slice(0, from)
  for (const mark of ['**', '`']) {
    if (/^\s*```/.test(line) || line.split(mark).length % 2) continue
    const at = line.lastIndexOf(mark)
    line = line.slice(0, at) + line.slice(at + mark.length)
  }
  return text.slice(0, from) + line
}

const MAC = /mac/i.test(globalThis.navigator?.platform ?? '')

export function createSideView({
  el,
  svgIcon,
  morph,
  mdBlockNode,
  familyBadge,
  familyName,
  request,
  copyText,
  text: t,
  kept,
  keep,
  sessions,
  openHistory,
  whenLabel,
  badge,
  reading = () => null,
  openReading = () => {},
}) {
  const chats = new Map()
  /** ADR-0150: by tab: a chat's id, or `new<n>` for a question not asked yet. */
  const slots = new Map()
  const subjects = new Map()
  const answerers = new Map()
  /** ADR-0156: by session: its Account decides who is proposed, its record whether it can be read whole. */
  const whosKey = (x) => `${x.account} ${x.sessionId}`
  const models = new Map()
  /** ADR-0150: a list or a chat asked for before it was removed must not bring it back. */
  const removed = new Set()
  let at = ''
  let shown = false
  let trouble = null
  let looking = false
  let offer = null
  let open = null
  let seq = 0
  const wait = new Set(kept().wait)
  /**
   * ADR-0161: by the service of the session asked about: what the user chose here and sideby has not confirmed yet. It is
   * shown at once, and holds for every tab.
   */
  const picks = new Map()
  /** WHY: ADR-0161: a read of the accounts that began before a choice was kept brings the one before it. */
  let kepts = 0
  /** ADR-0161: small pictures by file id, as `data:` addresses, the only ones Orca's frame shows. */
  const thumbs = new Map()

  const subject = () => subjects.get(at)
  const slotOf = (id) => {
    if (!slots.has(id))
      slots.set(id, {
        id,
        uid: `s${++seq}`,
        draft: '',
        quotes: [],
        files: [],
        stick: true,
        turns: new Map(),
      })
    return slots.get(id)
  }
  const current = () => (subject() ? slotOf(subject().on) : null)
  const lastTurn = (id) => chats.get(id)?.turns?.at(-1)
  const answering = (id) => {
    const chat = chats.get(id)
    return (chat?.stale ? chat.status : (lastTurn(id)?.status ?? chat?.status)) === 'answering'
  }
  /** ADR-0163: requests that were answered or withdrawn: a read that began before that must not bring one back. */
  const over = new Set()
  /** ADR-0163: what the answer of this chat waits for; of a chat that was never opened its events or its line in the list say it. */
  const asking = (id) => {
    if (!answering(id)) return null
    const chat = chats.get(id)
    const want = (!chat.stale && lastTurn(id)?.ask) || chat.asking
    return want && !over.has(want.id) ? want : null
  }
  const seen = (id) => shown && document.visibilityState !== 'hidden' && subject()?.on === id
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
  const wide = () => node.clientWidth >= RAIL_PX

  function remember() {
    const tabs = { ...kept().tabs }
    // WHY: the session on screen goes last, where a reopened panel looks for it.
    for (const [key, s] of [...subjects].sort(([a], [b]) => (a === at) - (b === at))) {
      delete tabs[key]
      // WHY: ADR-0150: ids only: a question kept here would outlive its removed chat.
      tabs[key] = { tabs: s.tabs.filter((id) => !isDraft(id)), on: isDraft(s.on) ? '' : s.on }
    }
    // WHY: ADR-0150: also of a session not opened yet, whose chat was found to be removed while it was read.
    for (const [key, s] of Object.entries(tabs))
      if (removed.has(s.on) || s.tabs.some((id) => removed.has(id)))
        tabs[key] = { tabs: s.tabs.filter((id) => !removed.has(id)), on: removed.has(s.on) ? '' : s.on }
    keep({
      tabs: Object.fromEntries(Object.entries(tabs).slice(-MAX_KEPT_SESSIONS)),
      wait: [...wait],
    })
  }
  function tellBadge() {
    const busy = [...chats.keys()].some(answering)
    // WHY: while the view is open its own tabs and session names carry the marks.
    const waits = [...chats.keys()].some(asking)
    badge(
      shown ? {} : { busy, waits, fresh: waits || [...wait].some((id) => chats.has(id) && !answering(id)) },
    )
    if (shown) {
      drawBar()
      if (wide()) drawRail()
    }
  }
  function look(id) {
    if (!wait.has(id) || answering(id) || !seen(id)) return
    wait.delete(id)
    remember()
    tellBadge()
  }

  const ask = async (method, params, timeoutMs) => {
    const got = await request(`sidechat.${method}`, params, timeoutMs).catch(() => null)
    return got ?? { ok: false, code: 'lost', error: '' }
  }

  const icon = (name, size = 13) => svgIcon(name, size)
  const iconButton = (name, label, onclick, extra = {}) =>
    el(
      'button',
      { type: 'button', class: 'ic-btn', title: label, 'aria-label': label, onclick, ...extra },
      icon(name),
    )

  const bar = el('div', { class: 'c-bar' })
  const strip = el('div', { class: 'c-strip' })
  const offerBox = el('div', { class: 'k-fold' })
  const rail = el('nav', { class: 'c-rail', 'aria-label': t.chooseSession })
  const thread = el('div', { class: 'c-thread', role: 'log', tabindex: '-1', 'aria-live': 'off' })
  const newest = el(
    'button',
    { class: 'c-newest', type: 'button', tabindex: '-1', onclick: () => toEnd(true) },
    icon('chevDown', 12),
    t.newest,
  )
  const input = el('textarea', {
    class: 'c-input',
    rows: '1',
    'aria-label': t.placeholder,
    oninput: () => {
      const s = current()
      if (!s) return
      s.draft = input.value
      drawComposer()
    },
    onkeydown: (ev) => {
      // WHY: the Enter that ends an input method's word must not send; some report it only by key code 229.
      if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing || ev.keyCode === 229) return
      ev.preventDefault()
      submit()
    },
  })
  const who = el('button', {
    class: 'c-who',
    type: 'button',
    title: t.whoTip,
    'aria-haspopup': 'dialog',
    onclick: () => openWho(),
  })
  const go = el('button', { class: 'c-go', type: 'button', onclick: () => (busyHere() ? stop() : submit()) })
  const vendor = el('p', { class: 'c-note c-vendor', hidden: true })
  const vendorBox = el('div', { class: 'c-vendor-box' }, vendor)
  const giveBox = el('div', { class: 'c-give-box' })
  const quoteBox = el('div', { class: 'c-quotes' })
  const sayBox = el('div', { class: 'c-say' })
  const fileBox = el('div', { class: 'c-files' })
  const chooser = el('input', {
    type: 'file',
    multiple: true,
    hidden: true,
    tabindex: '-1',
    'aria-hidden': 'true',
    onchange: () => {
      const files = [...chooser.files]
      // WHY: the same file chosen again after it was removed must count as a change.
      chooser.value = ''
      const s = homeOf(chooseFor)
      if (s) addFiles(s, files)
    },
  })
  /** ADR-0161: the draft the open file dialog was asked for, whatever is in front when it closes. */
  let chooseFor = null
  const chooseFiles = () => {
    chooseFor = current()
    chooser.click()
  }
  const plus = el(
    'button',
    {
      class: 'c-plus',
      type: 'button',
      title: t.add,
      'aria-label': t.add,
      onclick: () => (MAC ? togglePop('add', openAdd) : chooseFiles()),
      ...(MAC ? { 'aria-haspopup': 'dialog', 'aria-expanded': 'false' } : {}),
    },
    icon('plus', 14),
  )
  const composer = el(
    'div',
    { class: 'c-composer' },
    giveBox,
    vendorBox,
    sayBox,
    el(
      'div',
      { class: 'c-box' },
      quoteBox,
      fileBox,
      input,
      el('div', { class: 'c-tools' }, el('div', { class: 'c-tools-in' }, plus, who), go),
    ),
    chooser,
  )
  const foot = el('div', { class: 'c-foot' }, composer)
  const pop = el('div', { class: 'popover c-pop', hidden: true })
  const live = el('p', { class: 'k-live', role: 'status' })
  const main = el(
    'div',
    { class: 'c-main' },
    bar,
    offerBox,
    strip,
    el('div', { class: 'c-stage' }, thread, newest),
    foot,
  )
  const dropBox = el(
    'div',
    { class: 'c-drop', 'aria-hidden': 'true' },
    el('span', null, icon('image', 16), t.dropHere),
  )
  const node = el(
    'section',
    { class: 'sb-side', hidden: true, 'aria-label': t.tab },
    rail,
    main,
    dropBox,
    live,
  )

  const busyHere = () => {
    const s = current()
    return Boolean(s && (s.sending || answering(s.id)))
  }

  function draw() {
    if (!shown) return
    const sub = subject()
    node.classList.toggle('bare', !sub || Boolean(trouble))
    drawBar()
    drawOffer()
    drawStrip()
    drawRail()
    drawThread()
    drawComposer()
  }

  const rowOf = (s) => sessions().find((r) => isRowOf(r, s))
  const stateOf = (s) => {
    const row = rowOf(s)
    if (!row) return { word: t.endedWord, tone: '' }
    if (row.status === 'busy') return { word: t.working, tone: 'working' }
    if (row.status === 'needs-you') return { word: t.needsYou, tone: 'warn' }
    return { word: '', tone: '' }
  }

  function drawBar() {
    const s = subject()?.session
    const state = s && stateOf(s)
    morph(
      bar,
      el(
        'div',
        { class: 'c-bar' },
        s &&
          el(
            'button',
            {
              class: 'c-subject',
              key: at,
              type: 'button',
              title: `${s.title}\n${t.chooseSession}`,
              'aria-haspopup': 'dialog',
              'aria-expanded': String(open?.kind === 'subjects'),
              onclick: () => togglePop('subjects', openSubjects),
            },
            familyBadge(s.family, s.account),
            el('span', { class: 'c-subject-title' }, s.title),
            el('span', { class: 'c-subject-acct' }, s.accountLabel),
            state.word &&
              el(
                'span',
                { class: `c-state ${state.tone}`, title: state.word },
                state.tone && el('span', { class: `status-dot ${state.tone}` }),
                el('span', { class: 'c-state-word' }, state.word),
              ),
            elsewhere() &&
              (elsewhere() === 'needs'
                ? el('span', { class: 'c-needs', role: 'img', 'aria-label': t.needsYou, title: t.needsYou })
                : el('span', { class: 'c-fresh', role: 'img', 'aria-label': t.unread, title: t.unread })),
            el('span', { class: 'c-chev', 'aria-hidden': 'true' }, icon('chevDown', 12)),
          ),
      ),
    )
  }
  const elsewhere = () => {
    const away = [...chats.values()].filter((c) => keyOf(c.session) !== at).map((c) => c.id)
    if (away.some(asking)) return 'needs'
    return away.some((id) => wait.has(id) && !answering(id)) ? 'fresh' : ''
  }

  function drawOffer() {
    const next = offer && !trouble ? offer : null
    offerBox.classList.toggle('open', Boolean(next))
    offerBox.inert = !next
    // WHY: the line keeps its words while it folds away.
    if (!next) return
    morph(
      offerBox,
      el(
        'div',
        { class: 'k-fold open' },
        el(
          'div',
          { class: 'k-fold-in' },
          el(
            'div',
            { class: 'c-offer' },
            el('span', { class: 'c-offer-text', title: next.title }, fill(t.frontNow, { title: next.title })),
            el(
              'button',
              {
                class: 'btn btn-sm',
                type: 'button',
                key: keyOf(next),
                onclick: () => void openSubject(next),
              },
              t.frontGo,
            ),
          ),
        ),
      ),
    )
  }

  const nameOf = (id) => (isDraft(id) ? draftName(slotOf(id)) || t.newTab : chats.get(id)?.title || t.newTab)
  const draftName = (s) =>
    s.sending?.question.trim() ||
    s.error?.question?.trim() ||
    (s.id !== subject()?.on && s.draft.trim().slice(0, 60))

  function drawStrip() {
    const sub = subject()
    const tab = (id) => {
      const s = slotOf(id)
      const busy = s.sending || answering(id)
      const fresh = !busy && wait.has(id) && sub.on !== id
      const needs = Boolean(asking(id))
      const state = needs ? t.needsYou : busy ? t.answering : fresh ? t.unread : ''
      const alone = sub.tabs.length === 1 && isDraft(id)
      return el(
        'div',
        { class: `c-tab${sub.on === id ? ' on' : ''}${alone ? ' alone' : ''}`, key: s.uid },
        el(
          'button',
          {
            class: 'c-tab-go',
            type: 'button',
            role: 'tab',
            'aria-selected': String(sub.on === id),
            title: nameOf(id),
            'aria-label': [nameOf(id), state].filter(Boolean).join(', '),
            onclick: () => pick(id),
            onauxclick: (ev) => ev.button === 1 && close(id),
          },
          nameOf(id),
        ),
        el(
          'span',
          { class: 'c-tab-end' },
          state &&
            el('span', { class: needs ? 'c-needs' : busy ? 'c-spin' : 'c-fresh', 'aria-hidden': 'true' }),
          el(
            'button',
            {
              class: 'c-tab-x',
              type: 'button',
              title: t.closeTab,
              'aria-label': `${t.closeTab}: ${nameOf(id)}`,
              onclick: () => close(id),
            },
            icon('clear', 11),
          ),
        ),
      )
    }
    morph(
      strip,
      el(
        'div',
        { class: 'c-strip' },
        sub && el('div', { class: 'c-tabs', role: 'tablist' }, sub.tabs.map(tab)),
        sub && iconButton('plus', t.newChat, () => fresh(), { key: 'new' }),
        sub && el('span', { class: 'c-gap' }),
        sub &&
          iconButton('clock', t.allChats, () => togglePop('chats', openChats), {
            key: 'all',
            'data-all': '',
            'aria-haspopup': 'dialog',
            'aria-expanded': String(open?.kind === 'chats'),
          }),
      ),
    )
    const on = strip.querySelector('.c-tab.on')
    const name = on && `${on._key} ${nameOf(sub.on)}`
    if (name !== strip._tab) {
      strip._tab = name
      if (on) follow()
    }
    drawEdges()
  }
  const tabsBox = () => strip.querySelector('.c-tabs')
  const count = el('span', { class: 'c-count', 'aria-hidden': 'true', hidden: true })
  function drawEdges() {
    const box = tabsBox()
    if (!box) return
    const on = box.querySelector('.c-tab.on')
    const before = on ? on.offsetLeft - box.scrollLeft : EDGE_PX
    const after = on ? box.clientWidth - before - on.offsetWidth : EDGE_PX
    // WHY: the tab in front is never faded while it fits; a narrow strip has less room for the fade beside it.
    const room = (px) => `${px < 0 ? EDGE_PX : Math.min(px, FADE_PX)}px`
    box.style.setProperty('--c-left', room(before))
    box.style.setProperty('--c-right', room(after))
    box.classList.toggle('more-left', box.scrollLeft > 1)
    box.classList.toggle('more-right', box.scrollWidth - box.clientWidth - box.scrollLeft > 1)
    // WHY: a narrow strip can show one tab only, so the list of chats says how many are open.
    const n = box.scrollWidth - box.clientWidth > 1 ? String(box.childElementCount) : ''
    if (count.textContent !== n) count.textContent = n
    count.hidden = !n
    // WHY: ADR-0163: a tab that waits for the user can be one there is no room for.
    count.classList.toggle('needs', Boolean(subject()?.tabs.some((id) => asking(id))))
    const all = strip.querySelector('[data-all]')
    if (all && count.parentNode !== all) all.append(count)
  }
  strip.addEventListener('scroll', drawEdges, { capture: true, passive: true })
  let followUntil = 0
  /** WHY: a tab grows as it comes in, so the strip keeps it in sight on every frame until it has its size. */
  function follow(atOnce = calm()) {
    const going = followUntil > performance.now()
    // WHY: a move in one step leaves nothing running that a later call could count on.
    if (!atOnce) followUntil = performance.now() + MOVE_MS + 40
    if (going) return
    const from = tabsBox()?.scrollLeft ?? 0
    const start = performance.now()
    const step = () => {
      const box = tabsBox()
      const on = box?.querySelector('.c-tab.on')
      if (!on) return
      const right = on.nextElementSibling ? EDGE_PX : 0
      const least = on.offsetLeft + on.offsetWidth + right - box.clientWidth
      const left = Math.max(0, Math.min(EDGE_PX, box.clientWidth - on.offsetWidth - right))
      const to = Math.max(0, Math.min(Math.max(box.scrollLeft, least), on.offsetLeft - left))
      const k = atOnce ? 1 : Math.min(1, (performance.now() - start) / MOVE_MS)
      // WHY: a panel that is just opening can start these moves late, all tabs at once; the end is known only after them.
      const grows = [...box.children].some((x) => x.getAnimations().length > 0)
      box.scrollLeft = grows ? to : from + (to - from) * (1 - (1 - k) ** 3)
      drawEdges()
      const more = performance.now() < followUntil || (grows && performance.now() - start < FOLLOW_MS)
      if (more && !atOnce) requestAnimationFrame(step)
      else {
        box.scrollLeft = to
        drawEdges()
      }
    }
    step()
  }

  const actions = (kids) => el('div', { class: 'c-acts' }, kids)
  const textButton = (label, onclick, extra = {}) =>
    el('button', { class: 'c-act', type: 'button', key: label, onclick, ...extra }, label)

  /** ADR-0150: one question with its answer. It stays on the page and is changed in place, so a long answer is not built again. */
  function turnView() {
    const q = el('div', { class: 'c-q' })
    const by = el('div', { class: 'c-by' })
    const line = el('div', { class: 'c-line' })
    const steps = el('div', { class: 'c-steps', hidden: true })
    const answer = el('div', { class: 'msg assistant c-a' })
    const want = el('div', { class: 'c-want' })
    const tail = el('div', { class: 'c-tail' })
    return {
      node: el(
        'div',
        { class: 'c-turn' },
        q,
        el('div', { class: 'c-reply' }, by, line, steps, answer, want, tail),
      ),
      q,
      by,
      line,
      steps,
      answer,
      want,
      tail,
      blocks: [],
      rows: new Map(),
    }
  }

  const stepWords = (x) => {
    const { does, tool } = stepDoes(x)
    // WHY: a command can come with words of its own for what it does, which need no "Run" before them.
    const told = does === 'run' && x.input && !x.input.includes(x.title.replace(/… \[cut\]$/, ''))
    const word = told ? '' : fill(t.does[does], { tool })
    return {
      does: told ? 'run told' : does,
      icon: STEP_ICONS[does],
      word,
      // WHY: a line cut at its end would show where a file is and never which one.
      title:
        x.title === x.tool
          ? ''
          : does === 'read' || does === 'change'
            ? x.title.replace(/^.*\/(?=[^/]+\/[^/]+$)/, '')
            : x.title,
    }
  }
  /** ADR-0163: one step in one line; a click shows what it was given and what came of it. It holds text from anywhere, so only as text. */
  function stepRow(v) {
    const r = { open: false }
    r.go = el('button', {
      class: 'c-step',
      type: 'button',
      'aria-expanded': 'false',
      onclick: () => {
        r.open = !r.open
        holdStill()
        r.go.setAttribute('aria-expanded', String(r.open))
        if (!r.fold) {
          r.fold = el('div', { class: 'k-fold' }, el('div', { class: 'k-fold-in' }))
          r.in.append(r.fold)
          // WHY: a box that opens needs one state to open from.
          void r.fold.offsetHeight
        }
        if (r.open) putDetail(r)
        r.fold.inert = !r.open
        r.fold.classList.toggle('open', r.open)
      },
    })
    r.in = el('div', { class: 'k-item-in' }, r.go)
    r.node = el('div', { class: 'k-item' }, r.in)
    if (v.drawn) {
      r.node.classList.add('came')
      // WHY: a thread that is shown again would play it again.
      r.node.addEventListener('animationend', () => r.node.classList.remove('came'))
    }
    return r
  }
  function putDetail(r) {
    const { kind, title, input: given, result } = r.step
    const part = (name, text) =>
      text && el('pre', { class: 'c-step-text', role: 'group', 'aria-label': name, tabindex: '0' }, text)
    const now = JSON.stringify([given, result, title])
    if (r.detail === now) return
    r.detail = now
    r.fold.firstChild.replaceChildren(
      el(
        'div',
        { class: `c-step-more${kind === 'note' ? ' note' : ''}` },
        part(t.stepInput, given || title),
        part(t.stepResult, result),
      ),
    )
  }
  function putStep(r, x, growing) {
    // WHY: what was running when the answer was stopped has not come to an end anybody saw.
    const status = !growing && x.status === 'running' ? 'stopped' : x.status
    const now = JSON.stringify([x, status])
    if (r.now === now) return
    r.now = now
    r.step = x
    const { does, icon: name, word, title } = stepWords(x)
    const said = { failed: t.stepFailed, denied: t.stepDenied, stopped: t.stepStopped }[status]
    r.go.className = `c-step ${does} ${status}`
    r.go.title = `${word} ${x.title}`.trim()
    r.go.replaceChildren(
      ...[
        icon(name, 12),
        word && el('span', { class: 'c-step-word' }, word),
        el('span', { class: 'c-step-title' }, title),
        said && el('span', { class: 'c-step-said' }, said),
        status === 'running' && el('span', { class: 'c-step-now', role: 'img', 'aria-label': t.stepRunning }),
      ].filter(Boolean),
    )
    if (r.open) putDetail(r)
  }
  /**
   * ADR-0163: what the answer did. While it works the last steps stand open; afterwards one line stands for all of them,
   * with what went wrong below it. The line has the place and the height of the one that says it is being read.
   */
  function putSteps(s, v, turn, growing, waits) {
    const steps = turn.steps ?? []
    v.steps.hidden = !steps.length
    if (!steps.length) return
    if (!v.head) {
      v.head = el('button', {
        class: 'c-steps-head',
        type: 'button',
        onclick: () => {
          v.open = !v.open
          holdStill()
          drawThread()
        },
      })
      v.list = el('div', { class: 'c-steps-list' })
      v.left = el('p', { class: 'c-note', hidden: true })
      v.steps.replaceChildren(v.head, v.left, v.list)
    }
    const did = steps.filter((x) => x.kind !== 'note')
    const bad = did.filter((x) => x.status === 'failed' || x.status === 'denied')
    // WHY: rows that fold away above what someone reads would move it, so they stay until the end is in sight again.
    v.keeps = growing || Boolean(v.keeps && !s.stick)
    const open = new Set(
      v.open
        ? steps
        : [
            ...(v.keeps
              ? steps.filter((x, i) => i >= steps.length - LIVE_STEPS || v.rows.get(x.id)?.open)
              : []),
            ...bad.slice(-BAD_STEPS),
            // WHY: what was cut off half way is what someone has to look at.
            ...(growing ? [] : did.filter((x) => x.status === 'running')),
          ],
    )
    const n = did.length + (turn.stepsLeftOut ?? 0)
    const failed = bad.filter((x) => x.status === 'failed').length
    const more = open.size < steps.length || v.open
    const words = [
      waits ? t.needsYou : growing ? t.stepsNow : n === 1 ? t.step : fill(t.steps, { n }),
      growing && more && fill(t.stepsMore, { n }),
      !growing && failed && fill(t.stepsFailed, { n: failed }),
      !growing && bad.length > failed && fill(t.stepsDenied, { n: bad.length - failed }),
    ].filter(Boolean)
    const head = words.join(' · ')
    if (v.headText !== `${head} ${more}`) {
      v.headText = `${head} ${more}`
      v.head.replaceChildren(
        el('span', null, head),
        ...(more ? [el('span', { class: 'c-steps-chev', 'aria-hidden': 'true' }, icon('chevDown', 11))] : []),
      )
    }
    v.head.disabled = !more
    v.head.classList.toggle('wait', growing && !waits)
    v.head.setAttribute('aria-expanded', String(Boolean(v.open)))
    v.left.hidden = !v.open || !turn.stepsLeftOut
    if (!v.left.hidden) v.left.textContent = fill(t.stepsLeftOut, { n: turn.stepsLeftOut })
    const known = new Set(steps.map((x) => x.id))
    for (const [id, r] of v.rows)
      if (!known.has(id)) {
        r.node.remove()
        v.rows.delete(id)
      }
    let place = v.list.firstChild
    for (const x of steps) {
      let r = v.rows.get(x.id)
      // WHY: a chat can hold thousands of steps; one that was never looked at is not on the page.
      if (!r && !open.has(x)) continue
      if (!r) {
        r = stepRow(v)
        v.rows.set(x.id, r)
      }
      putStep(r, x, growing)
      r.node.classList.toggle('gone', !open.has(x))
      r.node.inert = !open.has(x)
      if (r.node === place) place = place.nextSibling
      else v.list.insertBefore(r.node, place)
    }
  }

  /** ADR-0163: what the answer waits for, at the end of it. The card is made once, so what was picked or typed in it stays. */
  function putWant(s, v, turn, want) {
    const gone = !want && s.wantGone === turn.id
    const now = want ? want.id : gone ? 'gone' : ''
    if ((v.wants ?? '') === now) return
    v.wants = now
    // WHY: the button the user pressed goes with the card; what they do next is in the box.
    if (v.want.contains(document.activeElement)) input.focus({ preventScroll: true })
    const next = want ? wantCard(s, turn, want) : gone ? el('p', { class: 'c-note' }, t.askGone) : null
    grow(v.want, v.drawn, () => v.want.replaceChildren(...(next ? [next] : [])), { empties: !next })
  }
  function wantCard(s, turn, want) {
    const id = `want-${++seq}`
    const questions = want.kind === 'question' ? (want.questions ?? []) : []
    const { does, tool } = stepDoes(want)
    const bad = el('p', { class: 'c-note warn', role: 'alert', hidden: true })
    let going = false
    // WHY: what stands on the card while an answer is on its way is that answer. The buttons keep the focus.
    const hold = (on) => {
      card.classList.toggle('going', on)
      for (const b of card.querySelectorAll('button'))
        if (on) b.setAttribute('aria-disabled', 'true')
        else b.removeAttribute('aria-disabled')
      for (const x of card.querySelectorAll('input')) x.readOnly = on
    }
    const reply = async (allow, answers) => {
      if (going) return
      going = true
      hold(true)
      const got = await ask('reply', {
        chat: s.id,
        turn: turn.id,
        ask: want.id,
        allow,
        ...(answers ? { answers } : {}),
      })
      if (got.ok || got.code === 'ask-gone') {
        const taken = got.ok && got.taken !== false
        over.add(want.id)
        if (chats.has(s.id)) chats.get(s.id).asking = null
        s.wantGone = taken ? '' : turn.id
        if (!taken) void load(s.id)
        told()
        return
      }
      going = false
      hold(false)
      bad.textContent = got.code === 'lost' ? t.askUnsure : `${t.askFailed}${sayWhy(got, turn.account)}`
      bad.hidden = false
      // WHY: an answer whose reply was lost can have been taken; what sideby has says so.
      void load(s.id)
    }
    const button = (label, onclick, main = false) =>
      el('button', { class: `btn btn-sm${main ? ' btn-primary' : ''}`, type: 'button', onclick }, label)
    const what = want.input || want.title
    const body = questions.length
      ? askQuestions(questions, reply, button)
      : [
          want.input &&
            want.title &&
            !want.input.includes(want.title) &&
            el('p', { class: 'c-want-say' }, want.title),
          el('pre', { class: 'c-want-what', tabindex: '0' }, what),
          want.cut && el('p', { class: 'c-note warn' }, t.askCut),
          want.reason && el('p', { class: 'c-note' }, want.reason),
          bad,
          el(
            'div',
            { class: 'c-want-acts' },
            button(t.allow, () => void reply(true), true),
            button(t.deny, () => void reply(false)),
          ),
        ]
    const card = el(
      'div',
      { class: 'c-want-card', role: 'group', 'aria-labelledby': id },
      el('div', { class: 'c-want-title', id }, fill(t.asks[questions.length ? 'question' : does], { tool })),
      ...body.filter(Boolean),
      questions.length > 0 && bad,
    )
    return card
  }
  /** ADR-0163: one question with one answer is answered by the click on it; anything more is answered together. */
  function askQuestions(questions, reply, button) {
    const picks = questions.map(() => new Set())
    const texts = []
    const at = questions.length === 1 && !questions[0].multiSelect
    const typed = (i) => texts[i].value.trim()
    // WHY: by id: two questions, or two options, can read the same once they were cleaned to be shown.
    const said = (i) => (typed(i) ? { text: typed(i) } : picks[i].size ? { options: [...picks[i]] } : null)
    const send = () => {
      if (questions.every((_, i) => said(i)))
        void reply(true, Object.fromEntries(questions.map((q, i) => [q.id, said(i)])))
    }
    const done = button(t.askAnswer, send, true)
    const look = () => {
      done.disabled = !questions.every((_, i) => said(i))
    }
    const asked = questions.map((q, i) => {
      const drawPicks = () => {
        options.forEach((b, n) => {
          b.setAttribute('aria-pressed', String(picks[i].has(q.options[n].id)))
        })
        look()
      }
      const options = (q.options ?? []).map((x) =>
        el(
          'button',
          {
            class: 'c-option',
            type: 'button',
            'aria-pressed': 'false',
            onclick: (ev) => {
              if (ev.currentTarget.getAttribute('aria-disabled')) return
              if (at) return void reply(true, { [q.id]: { options: [x.id] } })
              // WHY: what is on the screen is what is sent: a pick and own words are never both there.
              texts[i].value = ''
              const on = picks[i].has(x.id)
              if (!q.multiSelect) picks[i].clear()
              if (on) picks[i].delete(x.id)
              else picks[i].add(x.id)
              drawPicks()
            },
          },
          el('span', null, x.label),
          x.description && el('span', { class: 'c-option-why' }, x.description),
        ),
      )
      texts[i] = el('input', {
        class: 'c-want-text',
        type: 'text',
        placeholder: t.askOther,
        'aria-label': `${t.askOther}: ${q.question}`,
        oninput: () => {
          if (typed(i)) picks[i].clear()
          drawPicks()
        },
        onkeydown: (ev) => {
          if (ev.key !== 'Enter' || ev.isComposing || ev.keyCode === 229) return
          ev.preventDefault()
          send()
        },
      })
      return el(
        'div',
        { class: 'c-want-q', role: 'group', 'aria-label': q.question },
        el('p', { class: 'c-want-say' }, q.question),
        el('div', { class: 'c-options' }, options),
        texts[i],
      )
    })
    look()
    return [
      ...asked,
      el(
        'div',
        { class: 'c-want-acts' },
        done,
        button(t.askSkip, () => void reply(false)),
      ),
    ]
  }
  /** ADR-0163: something began or stopped waiting for the user: every place that says so. */
  function told() {
    tellBadge()
    if (!shown) return
    drawStrip()
    drawThread()
    if (open?.kind === 'chats') redrawChats()
    if (open?.kind === 'subjects') redraw(sessionLists())
  }

  function putAnswer(v, text, growing) {
    const now = `${growing} ${text.length}`
    if (v.text === text && v.now === now) return
    v.text = text
    v.now = now
    const next = mdBlocks(growing ? untilClosed(text) : text)
    let i = 0
    while (i < next.length && i < v.blocks.length && same(next[i], v.blocks[i].block)) i++
    const held = v.blocks[i]
    const b = next[i]
    // WHY: a long code block is one text; adding to it costs the same at its end as at its start.
    if (
      held &&
      b?.type === 'code' &&
      held.block.type === 'code' &&
      held.block.lang === b.lang &&
      b.text.startsWith(held.block.text)
    ) {
      const code = held.node.querySelector('pre code')
      const more = b.text.slice(held.block.text.length)
      if (code.lastChild) code.lastChild.appendData(more)
      else code.append(more)
      held.block.text = b.text
      i++
    }
    for (const old of v.blocks.splice(i)) old.node.remove()
    for (; i < next.length; i++) {
      const block = { block: next[i], node: mdBlockNode(next[i], []) }
      v.blocks.push(block)
      v.answer.append(block.node)
    }
  }

  function lineOf(turn, phase) {
    const tool = (turn.excerpt?.running ?? []).join(', ')
    if (phase === 'reading') return tool ? `${t.reading} · ${fill(t.runningTool, { tool })}` : t.reading
    if (phase === 'slow') {
      const family = accountOf(turn.account)?.family
      return SLOW_TOOLS.includes(family) ? fill(t.slowTool, { tool: familyName(family) }) : t.slow
    }
    return tool ? fill(phase === 'streaming' ? t.runningTool : t.ranTool, { tool }) : ''
  }

  const seconds = (ms) => (ms > 0 ? `${Math.max(1, Math.round(ms / 1000))} s` : '')

  const labelOf = (ref) => accountOf(ref)?.label ?? ref
  const familyOf = (ref) => accountOf(ref)?.family ?? String(ref ?? '').split(':')[0]
  // WHY: only for a sideby from before it named the command and the reason as fields of their own.
  const inCode = (message, pattern) => pattern.exec(message ?? '')?.[1]
  /** ADR-0150: the commands that solve a problem, each to be copied; they name real accounts, never a placeholder. */
  function commandsFor(kind, err) {
    const family = subject().session.family
    const all = answerers.get(whosKey(subject().session))?.accounts ?? []
    const add = `sideby new ${ANSWERS.includes(family) ? family : 'claude'} --next`
    const out = all.filter((a) => reasonOf(a) === 'not-signed-in')
    const login = out.find((a) => a.family === family) ?? out[0]
    const known = {
      'login-needed': [err.command ?? `sideby login ${err.account}`],
      'none-signed-in': [login?.command ?? `sideby login ${login?.ref ?? `${family}:main`}`],
      'no-accounts': [add],
      'all-full': ['sideby quota', add],
      disabled: [err.command ?? inCode(err.message, /`(sideby enable [\w:.-]+)`/)],
      'not-installed': [err.command ?? err.url],
      'network-unknown': ['sideby network check'],
    }
    return (known[kind] ?? [err.command]).filter(Boolean)
  }
  function commandBox(command) {
    return el(
      'div',
      { class: 'setup-cmd', key: command },
      el(
        'code',
        { class: 'setup-code' },
        command.split(' ').map((word, i) => [i ? ' ' : '', el('span', { class: 'c-word' }, word)]),
      ),
      el(
        'button',
        {
          class: 'btn setup-copy',
          type: 'button',
          title: t.copy,
          'aria-label': `${t.copy}: ${command}`,
          onclick: async (ev) => {
            const btn = ev.currentTarget
            const done = await copyText(command)
            live.textContent = done ? t.copied : t.copyFailed
            btn.title = done ? t.copied : t.copyFailed
            btn.replaceChildren(icon(done ? 'check' : 'clear'))
            setTimeout(() => {
              btn.title = t.copy
              btn.replaceChildren(icon('copy'))
            }, SAID_MS)
          },
        },
        icon('copy'),
      ),
    )
  }

  const sayAll = ({ code, error }, ref = '') =>
    t.errors[code]
      ? fill(t.errors[code].filter(Boolean).join(t.fullStop), {
          account: labelOf(ref),
          tool: familyName(familyOf(ref)),
        })
      : error || t.errors.lost.join(t.fullStop)

  /** ADR-0150: what can be done about a problem: only what can work now, the cure first. */
  function cures(s, err) {
    const { accounts = [], source } = answerers.get(whosKey(subject().session)) ?? {}
    const failed = err.account
    const able = accounts.filter((a) => a.canAnswer && a.ref !== failed)
    const spare = source && leastUsed(able.filter((a) => serviceOf(a) === serviceOf(source)))
    const cure = {
      again: () => [
        err.load ? t.retry : err.kind === 'other-company' ? t.askAnyway : t.again,
        () => {
          if (!err.load) return void retry(s, err)
          misses.delete(s.id)
          void load(s.id)
        },
      ],
      swap: () =>
        spare && [
          fill(t.swap, { account: spare.label }),
          // WHY: ADR-0161: a way out of one failure is not a choice for every later question.
          () => void retry(s, err, { ref: spare.ref, service: serviceOf(spare) }),
        ],
      other: () => able.some((a) => a !== spare || err.kind === 'any') && [t.other, () => openWho()],
      model: () => [t.pickModel, () => openWho()],
      fresh: () => [
        t.askNew,
        () =>
          fresh(
            s.error?.back && sameAsk(err, s.error) && s.draft.trim() ? inBox(s) : stillIn(s, err),
            true,
            s,
          ),
      ],
      close: () => [t.closeThis, () => close(s.id)],
      edit: () => [t.edit, () => input.focus({ preventScroll: true })],
      session: () => [
        err.kind === 'several-sessions' ? t.pickOne : t.pickSession,
        () => (wide() ? rail.querySelector('button')?.focus() : openSubjects()),
      ],
      part: () => [
        t.askPart,
        () => {
          // WHY: ADR-0156: what the button below says goes. Someone else than who failed may be of a company that has not
          // seen the session yet, so the user looks first.
          const failed = failedIn(s)
          if (failed && answerer(s)?.ref !== failed.account) return openWho()
          void retry(s, err)
        },
      ],
      copy: () => [
        s.copied === err.turn?.id ? (s.copyFailed ? t.copyFailed : t.copied) : t.copyAnswer,
        () => void copyAnswer(s, err.turn),
      ],
    }
    return (CURES[err.kind === 'any' ? err.code : err.kind] ?? CURES.any).flatMap((name) => {
      const got = cure[name]()
      return got ? [{ name, label: got[0], run: got[1] }] : []
    })
  }

  const codeOf = (code = '') =>
    !code.startsWith('network') ? code : code === 'network-blocked' ? 'network' : 'network-unknown'

  /** WHY: a code of sideby's core is told in the panel's language; its own sentence is only for a code not known here. */
  function errorCard(s, given) {
    const code = codeOf(given.code)
    const words = t.errors[code]
    const err = { ...given, kind: words ? code : 'any' }
    const say = (text) =>
      fill(text, {
        account: err.accountLabel || labelOf(err.account),
        tool: familyName(familyOf(err.account)),
      })
    const said = given.message?.trim()
    const text = words
      ? words[1]
      : said
        ? `${t.coreSays}${said}${/[.!?。！？]$/.test(said) ? '' : '.'}`
        : t.errors.any[1]
    const list = err.done ? [] : cures(s, err)
    return el(
      'div',
      { class: 'c-err', key: `err ${code}`, role: 'alert' },
      el('div', { class: 'c-err-title' }, say((words ?? t.errors.any)[0])),
      text && el('div', { class: 'c-err-text' }, say(text)),
      !err.done && commandsFor(err.kind, err).map(commandBox),
      err.kind === 'too-many' && el('div', { class: 'c-busy' }, [...wait].filter(answering).map(busyRow)),
      list.length > 0 &&
        el(
          'div',
          { class: 'c-err-acts' },
          list.map((x, i) =>
            el(
              'button',
              {
                class: `btn btn-sm${i ? '' : ' btn-primary'}`,
                key: x.name,
                type: 'button',
                disabled: held(s) && !err.load && ['again', 'swap', 'part', 'fresh'].includes(x.name),
                onclick: x.run,
              },
              x.label,
            ),
          ),
        ),
    )
  }
  const busyRow = (id) => {
    const b = slotOf(id)
    return el(
      'div',
      { class: 'c-busy-row', key: id },
      el('span', { class: 'c-spin', 'aria-hidden': 'true' }),
      el('span', { class: 'c-item-title' }, chats.get(id)?.title ?? ''),
      el(
        'button',
        {
          class: 'btn btn-sm',
          type: 'button',
          disabled: stoppingNow(b),
          'aria-label': `${t.stop}: ${chats.get(id)?.title ?? ''}`,
          onclick: () => void stopChat(b, turnOf(id)),
        },
        stoppingNow(b) ? t.stopping : t.stop,
      ),
    )
  }

  function putTurn(s, v, turn, isLast) {
    const phase = turn.sending ? 'reading' : sidePhase(turn, Date.now())
    const growing = phase === 'reading' || phase === 'slow' || phase === 'streaming'
    const files = turn.files ?? []
    const asks = JSON.stringify([turn.question, turn.quotes, files.map((x) => x.id)])
    if (v.asks !== asks) {
      v.asks = asks
      const quoted = (turn.quotes ?? []).map((x) => el('div', { class: 'c-quoted', title: x }, x))
      v.q.replaceChildren(
        ...quoted,
        ...(files.length
          ? [
              el(
                'div',
                { class: 'c-sent' },
                files.map((x) => sentFile(x, s)),
              ),
            ]
          : []),
        turn.question.trim(),
      )
    }
    v.node.classList.toggle('growing', growing)
    const from = accountOf(turn.account)
    morph(
      v.by,
      el(
        'div',
        { class: 'c-by' },
        turn.account && familyBadge(from?.family ?? turn.account.split(':')[0], turn.account),
        el('span', { class: 'c-by-name' }, turn.accountLabel ?? ''),
        el(
          'span',
          { class: 'c-by-model' },
          [turn.model, growing ? '' : seconds(turn.totalMs)].filter(Boolean).join(' · '),
        ),
      ),
    )
    const want = growing && turn.ask && !over.has(turn.ask.id) ? turn.ask : null
    const line = turn.steps?.length ? '' : want ? t.needsYou : lineOf(turn, phase)
    v.line.hidden = !line
    if (v.line.textContent !== line) v.line.textContent = line
    v.line.classList.toggle('wait', !want && (phase === 'reading' || phase === 'slow'))
    putSteps(s, v, turn, growing, Boolean(want))
    putAnswer(v, turn.answer ?? '', phase === 'streaming')
    putWant(s, v, turn, want)
    v.drawn = true
    const did = turn.steps?.some((x) => x.kind !== 'note')
    const copied = s.copied === turn.id
    const copy =
      turn.answer &&
      !growing &&
      textButton(copied ? (s.copyFailed ? t.copyFailed : t.copied) : t.copy, () => void copyAnswer(s, turn), {
        key: 'copy',
      })
    morph(
      v.tail,
      el(
        'div',
        { class: 'c-tail' },
        // WHY: below the answer, so an answer that ends moves none of its lines.
        !growing &&
          turn.answer &&
          turn.read &&
          el('div', { class: 'c-note', key: 'from' }, turn.read === 'whole' ? t.fromWhole : t.fromPart),
        !growing &&
          turn.answer &&
          turn.toolsWhy === 'folder-gone' &&
          el('div', { class: 'c-note', key: 'folder' }, t.folderGone),
        !growing &&
          turn.answer &&
          turn.unseen?.length > 0 &&
          el('div', { class: 'c-note', key: 'unseen' }, fill(t.unseen, { names: turn.unseen.join(', ') })),
        !growing &&
          turn.answer &&
          turn.cut?.length > 0 &&
          el('div', { class: 'c-note', key: 'cut' }, fill(t.cutFiles, { names: turn.cut.join(', ') })),
        phase === 'stopped' &&
          el(
            'div',
            { class: 'c-note', key: 'stopped' },
            did ? `${t.stopped}${t.fullStop.slice(1)}${t.doneStays}` : t.stopped,
          ),
        phase === 'failed' && did && el('div', { class: 'c-note', key: 'stays' }, t.doneStays),
        phase === 'failed' &&
          (isLast || turn.answer || did) &&
          errorCard(s, {
            code: turn.error?.choice ? 'who-changed' : turn.error?.code,
            message: turn.error?.message,
            command: turn.error?.command,
            url: turn.error?.url,
            question: turn.question,
            quotes: turn.quotes,
            files: turn.files,
            account: turn.account,
            accountLabel: turn.accountLabel,
            turn,
            done: !isLast,
          }),
        !growing &&
          (turn.answer || phase === 'stopped') &&
          !(phase === 'failed' && turn.error?.code === 'not-saved' && isLast) &&
          actions([
            copy,
            phase === 'stopped' &&
              isLast &&
              textButton(t.again, () => void retry(s, turn), { key: 'again', disabled: held(s) }),
            phase === 'done' &&
              textButton(t.give, () => void openGive(s, turn), {
                key: 'give',
                title: t.giveTip,
                'data-give-open': '',
              }),
          ]),
        growing &&
          s.stopFailed === turn.id &&
          el('div', { class: 'c-note warn', key: 'stop', role: 'alert' }, t.stopFailed),
      ),
    )
  }

  const boxEmpty = (s) => !s.draft.trim() && !s.quotes.length && !s.files.length && !s.shooting
  /** ADR-0163: what is promised here is what the one who would answer can do. */
  const canLook = () => Boolean(answerer(current())?.tools)
  const emptyWords = () => {
    const works = stateOf(subject().session).tone === 'working'
    return canLook() ? (works ? t.emptyTools : t.emptyToolsIdle) : works ? t.emptyText : t.emptyIdle
  }
  /** WHY: an example is a whole question of its own; beside words or files it could only replace or leave them out. */
  function drawEmpty(s) {
    if (!s.empty) return
    const examples = [...s.empty.querySelectorAll('.c-example')]
    for (const b of examples) b.disabled = !boxEmpty(s)
    const words = emptyWords()
    if (s.empty._says === words) return
    const text = s.empty.querySelector('.c-empty-text')
    // WHY: who answers is known a moment after the view opened, and what it can do takes more lines to say.
    grow(text, s.empty.isConnected && Boolean(s.empty._says), () => {
      text.textContent = words
    })
    s.empty._says = words
    examples[1].textContent = canLook() ? t.exampleLook : t.example2
  }
  function empty() {
    return el(
      'div',
      { class: 'c-empty', key: 'empty' },
      el('div', { class: 'state-title' }, t.emptyTitle),
      el('p', { class: 'state-desc c-empty-text' }, emptyWords()),
      el(
        'div',
        { class: 'c-examples' },
        [t.example1, t.example2, t.example3].map((q) =>
          el(
            'button',
            {
              class: 'c-example',
              key: q,
              type: 'button',
              onclick: (ev) => {
                if (boxEmpty(current())) void send(current().id, { question: ev.currentTarget.textContent })
              },
            },
            q,
          ),
        ),
      ),
    )
  }

  function troubleView() {
    const command = FIX[trouble]
    const [title, text] = trouble === 'old' ? [t.oldTitle, t.oldText] : t.errors.lost
    return el(
      'div',
      { class: 'c-empty', key: `trouble ${trouble}` },
      el('div', { class: 'state-title' }, title),
      el('p', { class: 'state-desc' }, text),
      command && commandBox(command),
      el(
        'div',
        { class: 'c-err-acts' },
        el('button', { class: 'btn btn-primary', type: 'button', onclick: () => void again() }, t.retry),
        !command &&
          el('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, t.reload),
      ),
    )
  }

  function chooseView() {
    const rows = running()
    return el(
      'div',
      { class: 'c-choose', key: 'choose' },
      rows.length
        ? [
            el('div', { class: 'state-title' }, t.chooseSession),
            el('div', { class: 'c-list' }, rows.map(sessionRow)),
          ]
        : [
            el('div', { class: 'state-title' }, t.noSessionTitle),
            el('p', { class: 'state-desc' }, t.noSessionText),
            el('button', { class: 'btn btn-primary', type: 'button', onclick: openHistory }, t.openHistory),
          ],
      ended().length > 0 &&
        el('div', { class: 'c-list' }, el('div', { class: 'c-list-h' }, t.ended), ended().map(endedRow)),
    )
  }

  function drawThread() {
    const s = trouble ? null : current()
    if (!s) {
      thread._of = null
      thread.replaceChildren(trouble ? troubleView() : looking ? '' : chooseView())
      newest.classList.remove('on')
      return
    }
    const chat = chats.get(s.id)
    const all = chat?.turns ?? []
    // WHY: a question asked again takes the place of the one that got no answer, instead of standing there twice.
    const list = all.filter(
      // WHY: ADR-0163: what it did stays in sight, since it may have changed something.
      (x, i) =>
        x.status !== 'failed' || x.answer || x.steps?.length || !all[i + 1] || !sameAsk(all[i + 1], x),
    )
    if (s.sending) {
      const last = list.at(-1)
      if (last?.status === 'failed' && !last.answer && !last.steps?.length && sameAsk(last, s.sending))
        list.pop()
      list.push({ ...s.sending, id: 'sending', status: 'answering', sending: true })
    }
    s.box ??= el('div', { class: 'c-turns' })
    const nodes = []
    if (chat?.omitted) nodes.push(el('div', { class: 'c-note' }, fill(t.omitted, { n: chat.omitted })))
    for (const [i, turn] of list.entries()) {
      let v = s.turns.get(turn.id)
      if (!v) {
        // WHY: the question on its way becomes the real one in place, so nothing on the page moves.
        const waited = turn.id !== 'sending' && i === list.length - 1 ? s.turns.get('sending') : null
        if (waited) s.turns.delete('sending')
        v = waited ?? turnView()
        s.turns.set(turn.id, v)
      }
      putTurn(s, v, turn, i === list.length - 1)
      nodes.push(v.node)
    }
    if (s.error) nodes.push(errorCard(s, s.error))
    else if (s.unread && !chat?.turns) nodes.push(errorCard(s, { ...s.unread, load: true }))
    else if (s.gap) nodes.push(errorCard(s, { code: 'gap', load: true }))
    const reads = !list.length && !s.error && !isDraft(s.id) && !chat?.turns
    if (!list.length && !s.error && !reads) {
      s.empty ??= empty()
      nodes.push(s.empty)
      drawEmpty(s)
    }
    if (nodes.length !== s.box.childNodes.length || nodes.some((n, i) => s.box.childNodes[i] !== n))
      s.box.replaceChildren(...nodes)
    for (const id of [...s.turns.keys()]) if (!list.some((x) => x.id === id)) s.turns.delete(id)
    if (thread._of !== s) {
      const old = thread._of && !calm() ? thread.firstElementChild : null
      const top = thread.scrollTop
      thread._of = s
      thread.replaceChildren(s.box)
      sized?.disconnect()
      sized?.observe(s.box)
      thread.scrollTop = s.stick ? thread.scrollHeight : (s.top ?? 0)
      if (old) crossFade(old, top, parting)
    } else if (s.stick && !s.still) toEnd(false)
    newest.classList.toggle('on', !s.stick)
    watch(s)
    look(s.id)
  }

  /** WHY: ADR-0163: a step or a card grows after it was drawn, and the end stays in sight on every frame of it. */
  const sized =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (thread._of?.stick && !thread._of.still) thread.scrollTop = thread.scrollHeight
        })
      : null
  /** WHY: ADR-0163: what the user opens grows below their click; going to the end would take the line they clicked away. */
  function holdStill() {
    const s = thread._of
    if (!s) return
    clearTimeout(s.still)
    s.still = setTimeout(() => {
      s.still = null
      if (thread._of !== s) return
      s.stick = thread.scrollHeight - thread.scrollTop - thread.clientHeight < END_PX
      newest.classList.toggle('on', !s.stick)
    }, MOVE_MS + 60)
  }

  let parting = false
  /**
   * WHY: the old thread stays for the time the new one comes in, so no frame is empty. `apart` is for a side chat that
   * was removed: what it said leaves first and the empty state comes after, since the two are words in the same place
   * and would be read through each other.
   */
  function crossFade(old, top, apart) {
    const ghost = el('div', { class: 'c-thread c-ghost', 'aria-hidden': 'true', inert: true }, old)
    thread.after(ghost)
    ghost.scrollTop = top
    const move = { duration: apart ? 160 : 140, easing: 'ease-out' }
    const turn = apart ? [{ opacity: 0, offset: 0.45 }] : []
    ghost.animate([{ opacity: 1 }, ...turn, { opacity: 0 }], move).finished.then(
      () => ghost.remove(),
      () => ghost.remove(),
    )
    thread.firstElementChild.animate([{ opacity: 0 }, ...turn, { opacity: 1 }], move)
  }

  thread.addEventListener('scroll', () => {
    const s = thread._of
    if (!s) return
    // WHY: only going up means the user reads elsewhere; a box growing below also leaves the end for a frame.
    const up = thread.scrollTop < (s.top ?? 0)
    if (up || !s.stick) s.stick = thread.scrollHeight - thread.scrollTop - thread.clientHeight < END_PX
    s.top = thread.scrollTop
    newest.classList.toggle('on', !s.stick)
  })
  function toEnd(byUser) {
    const s = thread._of
    if (!s) return
    s.stick = true
    thread.scrollTo({ top: thread.scrollHeight, behavior: byUser && !calm() ? 'smooth' : 'instant' })
  }

  let frame = 0
  /** WHY: pieces of several answers can come within one frame; the page is drawn once for all of them. */
  function drawSoon() {
    if (!shown || document.visibilityState === 'hidden') return
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      drawThread()
    })
  }

  function accountOf(ref) {
    for (const got of answerers.values()) {
      const hit = got.accounts?.find((a) => a.ref === ref)
      if (hit) return hit
    }
    return undefined
  }
  /** WHY: ADR-0156: a choice on its way is shown in place of who failed, and only one that was saved ends that for good. */
  const lockOf = (s) => sideFailed(chats.get(s.id)?.turns, s.chose) ?? s.after ?? null
  const failedIn = (s) => (s.choosing?.size ? null : lockOf(s))
  /** WHY: a draft can move while a choice is on its way: when that is not saved, it stays with who failed there too. */
  function heir(s, to, after = lockOf(s)) {
    to.after = after
    to.choosing = new Set(s.choosing)
    for (const x of to.choosing) x.add(to)
  }
  const settled = (s, turn) => Object.assign(s, { chose: turn, after: null })
  const sourceOf = (session) => {
    const got = session && answerers.get(whosKey(session))
    return got && serviceOf(got.source)
  }
  /**
   * ADR-0150, ADR-0161: the one place that says who answers: the button shows it, and a click sends it. `only`: an Account
   * of the same service that a button named for this one question: that one or nobody. After a whole answer that failed it
   * is who failed, with the same model, until the user chooses.
   */
  function answerer(s, session = subject()?.session, only = null) {
    const failed = only ? null : failedIn(s)
    const now = wanted(session, only ? { pin: { account: only.ref }, read: 'part' } : {}, failed)
    if (!now || (only && (now.ref !== only.ref || now.service !== only.service))) return null
    return only ? { ...now, fixed: true } : now
  }
  /** ADR-0161: who answers by what the user set, before any failure. */
  function wanted(session, mine = {}, failed = null) {
    const got = session && answerers.get(whosKey(session))
    const next = got && sideNext(got, { ...picks.get(sourceOf(session))?.want, ...mine }, failed ?? undefined)
    if (!next) return null
    const { a, pinned, fixed, model, effort, read } = next
    return {
      ...a,
      pinned,
      fixed,
      model,
      effort,
      service: serviceOf(a),
      source: serviceOf(got.source),
      ...(got.whole ? { read } : {}),
    }
  }
  /**
   * ADR-0161: a choice is sent to sideby when it is made, one after the other; `next` is `{ account, model?, effort? }`,
   * `{ follow: true }` or `{ read }`. When the last one is through, what sideby says counts again.
   */
  function choose(next) {
    const s = current()
    const { session } = subject()
    const service = sourceOf(session)
    const pick = picks.get(service) ?? { want: {}, left: 0, done: Promise.resolve() }
    picks.set(service, pick)
    Object.assign(pick.want, next.read ? { read: next.read } : { pin: next.follow ? null : next })
    pick.left++
    const by = new Set([s])
    s.choosing = new Set(s.choosing).add(by)
    const last = lastTurn(s.id)?.id
    pick.done = pick.done.then(() => keepPick(s, by, session, service, next, last))
    listing = false
    const a = answerer(s)
    if (a) void readModels(a)
    drawWho()
    drawComposer()
    drawThread()
  }
  /** WHY: ADR-0156: a click on what holds already is the look a question waited for after a whole answer failed. */
  function stay() {
    const s = current()
    // WHY: one still on its way may not be saved.
    const going = picks.get(sourceOf(subject().session))?.want.pin
    if (going) return choose(going)
    settled(s, lastTurn(s.id)?.id)
    drawWho()
    drawComposer()
    drawThread()
  }
  async function keepPick(s, by, session, service, next, last) {
    const pick = picks.get(service)
    const got = await ask('choose', { for: session.account, ...next })
    kepts++
    const about = `${service} ${next.read ? 'read' : 'pin'}`
    if (!got.ok) {
      const text = `${t.pickFailed}${sayWhy(got, next.account ?? session.account)}`
      s.pickError = { about, text }
    } else {
      for (const x of by) x.after = null
      settled(s, last)
      for (const x of slots.values()) if (x.pickError?.about === about) x.pickError = null
      // WHY: the choice holds for every session of the service, also for those whose accounts were read before it.
      for (const [key, held] of answerers)
        if (serviceOf(held.source) === service)
          answerers.set(key, {
            ...held,
            pin: got.pin,
            read: got.read ?? (held.whole?.can ? 'whole' : 'part'),
          })
    }
    if (pick.left === 1) await readAnswerers(session)
    if (!--pick.left) picks.delete(service)
    for (const x of by) x.choosing.delete(by)
    if (!shown) return
    drawComposer()
    drawThread()
    if (open?.kind === 'who') drawWho()
  }
  /** ADR-0161: a problem beside the box in one line; a sideby that is too old is named with what to run. */
  const sayWhy = (got, ref) =>
    got.code === 'old' ? `${t.oldTitle}${t.fullStop}${t.oldText} ${FIX.old}` : sayAll(got, ref)

  // ADR-0155: what a session should know. The user saves it here and gives the session one line; sideby sends nothing.
  /**
   * ADR-0155: the field the user edits is the one draft and the one text that is saved. While it is open another answer is
   * added to what stands in it, and the same one changes nothing.
   */
  async function openGive(s, turn) {
    if (s.keep?.busy) return
    s.unseen = null
    s.dropError = ''
    if (!s.keep && !(await readKept(s))) {
      // WHY: ADR-0155: one that waits and could not be read must not be replaced unseen.
      s.unseen = { turn }
      return drawComposer()
    }
    if (s.keep?.busy) return
    const { turns = [], kept, keptRev } = chats.get(s.id) ?? {}
    if (!turn && !s.keep && !kept) return
    const draft = s.keep ?? (kept && (!turn || !kept.taken) ? kept : { text: '', turns: [] })
    const ids = !turn || draft.turns.includes(turn.id) ? draft.turns : [...draft.turns, turn.id]
    const next = turn ? keptPick(draft, turns, ids) : { text: draft.text, turns: ids }
    if (s.keep) {
      if (turn) Object.assign(s.keep, next)
      drawComposer()
      return s.keep.area.focus({ preventScroll: true })
    }
    const area = el('textarea', {
      class: 'c-give-text',
      rows: '4',
      'aria-label': t.giveText,
      oninput: () => {
        s.keep.text = area.value
        giveBox.querySelector('[data-save]').disabled = !area.value.trim()
        giveBox.querySelector('[data-hint]').textContent = giveHint(s)
      },
    })
    s.keep = { ...next, area, rev: keptRev, now: '', busy: false, error: '' }
    s.dropKept = false
    drawComposer()
    if (current() === s) area.focus({ preventScroll: true })
  }
  /** ADR-0155: whether the conclusion kept in this side chat, if any, is here with its text; a list leaves the text out. */
  async function readKept(s) {
    const unread = () => {
      const { kept } = chats.get(s.id) ?? {}
      return Boolean(kept) && kept.text === undefined
    }
    if (unread()) await load(s.id)
    return !unread()
  }
  /** ADR-0155: once the words are the user's, a tick says only where the conclusion came from. */
  const giveHint = ({ id, keep }) => {
    const { turns = [] } = chats.get(id) ?? {}
    const several = turns.filter((x) => x.status === 'done' && x.answer.trim()).length > 1
    return several && (keep.edited || keptEdited(keep.text, turns, keep.turns)) ? t.giveYours : t.giveHint
  }
  async function keepGive(s, clear = false) {
    const mine = s.keep
    const asked = s.dropRev
    if (mine) Object.assign(mine, { text: mine.area.value, busy: true, error: '' })
    s.dropError = ''
    drawComposer()
    if (clear && !(await readKept(s))) {
      s.dropError = t.giveUnread
      return drawComposer()
    }
    const got = await ask('keep', {
      chat: s.id,
      ...(clear ? { clear, rev: asked } : { text: mine.text, turns: mine.turns, rev: mine.rev }),
    })
    if (!got.ok && got.code === 'no-chat') {
      gone(s.id)
      return draw()
    }
    if (got.ok) {
      const chat = chats.get(s.id)
      if (chat) chats.set(s.id, { ...chat, ...keptNewer(chat, got.chat) })
      if (s.keep === mine) s.keep = null
      s.dropKept = false
      live.textContent = clear ? '' : t.giveSaved
    } else {
      if (got.code === 'kept-changed') {
        await load(s.id)
        // WHY: ADR-0155: the user may replace it only after it stands on the screen; unread, the next try is refused too.
        const { kept, keptRev } = chats.get(s.id) ?? {}
        if (mine && (!kept || kept.text !== undefined))
          Object.assign(mine, { rev: keptRev, now: kept?.text ?? '' })
      }
      if (mine) Object.assign(mine, { busy: false, error: sayAll(got) })
      else s.dropError = got.code === 'kept-changed' ? t.giveChanged : sayAll(got)
      if (clear && got.code === 'kept-changed') s.dropKept = false
    }
    drawComposer()
  }
  let looks = false
  /** WHY: ADR-0155: nothing says that a session took it, so it is looked at when the sessions changed anyway. */
  async function lookKept() {
    const { kept, session } = chats.get(current()?.id) ?? {}
    if (!kept || kept.taken || looks || document.visibilityState === 'hidden') return
    looks = true
    const got = await ask('list', { account: session.account, sessionId: session.sessionId })
    looks = false
    if (!got.ok) return
    takeList(got.chats)
    drawComposer()
  }
  const giveButton = (key, label, onclick, more = {}) =>
    el('button', { class: `btn btn-sm${more.tone ?? ''}`, type: 'button', 'data-give': key, onclick }, label)
  function giveEdit(s) {
    const { keep } = s
    const turns = chats.get(s.id)?.turns ?? []
    const done = turns.filter((x) => x.status === 'done' && x.answer.trim())
    keep.area.disabled = keep.busy
    const pickOne = (x) => {
      const on = keep.turns.includes(x.id)
      const box = el('input', {
        type: 'checkbox',
        'data-give': x.id,
        disabled: keep.busy,
        onchange: () => {
          const next = turns.map((y) => y.id).filter((id) => (id === x.id ? !on : keep.turns.includes(id)))
          Object.assign(keep, keptPick(keep, turns, next))
          drawComposer()
        },
      })
      box.checked = on
      return el(
        'label',
        { class: 'c-give-pick', title: x.question.trim() },
        box,
        el('span', { class: 'c-item-title' }, x.question.trim()),
      )
    }
    return el(
      'div',
      { class: 'c-give' },
      el('div', { class: 'c-give-title' }, t.giveTitle),
      done.length > 1 &&
        el('div', { class: 'c-give-picks', role: 'group', 'aria-label': t.givePick }, done.map(pickOne)),
      keep.area,
      el('p', { class: 'c-note', 'data-hint': '' }, giveHint(s)),
      keep.error && el('p', { class: 'c-note warn', role: 'alert' }, keep.error),
      keep.error && keep.now && el('div', { class: 'c-quoted', title: keep.now }, keep.now),
      el(
        'div',
        { class: 'c-give-acts' },
        el(
          'button',
          {
            class: 'btn btn-sm btn-primary',
            type: 'button',
            'data-save': '',
            'data-give': 'save',
            disabled: keep.busy || !keep.text.trim(),
            onclick: () => void keepGive(s),
          },
          t.giveSave,
        ),
        giveButton('cancel', t.cancel, () => {
          s.keep = null
          drawComposer()
          input.focus({ preventScroll: true })
        }),
      ),
    )
  }
  function takenLine({ taken }, session) {
    const when = whenLabel(taken.at)
    if (taken.sessionId === session.sessionId) return fill(t.giveTaken, { when })
    return taken.accountLabel
      ? fill(t.giveTakenBy, { who: taken.accountLabel, when })
      : fill(t.giveTakenAny, { when })
  }
  function giveKept(s, kept) {
    const drop = (on) => () => {
      s.dropKept = on
      // WHY: ADR-0155: a yes deletes the conclusion this question was asked about, never one that came while it waited.
      s.dropRev = chats.get(s.id)?.keptRev
      s.dropError = ''
      drawComposer()
    }
    const changed = s.dropError && el('p', { class: 'c-note warn', role: 'alert' }, s.dropError)
    if (s.unseen)
      return el(
        'div',
        { class: 'c-give' },
        el('span', { role: 'alert' }, t.giveUnread),
        el(
          'div',
          { class: 'c-give-acts' },
          giveButton('retry', t.retry, () => void openGive(s, s.unseen.turn), { tone: ' btn-primary' }),
          giveButton('later', t.cancel, () => {
            s.unseen = null
            drawComposer()
          }),
        ),
      )
    if (s.dropKept)
      return el(
        'div',
        { class: 'c-give' },
        el('span', { role: 'status' }, s.dropError || t.giveDropAsk),
        el(
          'div',
          { class: 'c-give-acts' },
          giveButton('yes', t.giveDrop, () => void keepGive(s, true), { tone: ' c-danger' }),
          giveButton('no', t.cancel, drop(false)),
        ),
      )
    const more = [
      textButton(t.giveEdit, () => void openGive(s), { 'data-give': 'edit' }),
      textButton(t.giveDrop, drop(true), { 'data-give': 'drop' }),
    ]
    if (kept.taken)
      return el(
        'div',
        { class: 'c-give taken' },
        changed,
        el('span', { class: 'c-give-said' }, icon('check', 12), takenLine(kept, chats.get(s.id).session)),
        el('div', { class: 'c-give-acts' }, more),
      )
    const line = fill(t.giveLine, { cmd: `sideby sidechat take ${s.id}` })
    return el(
      'div',
      { class: 'c-give' },
      changed,
      el('span', null, t.giveSaved),
      el('code', { class: 'setup-code c-give-line' }, line),
      el(
        'div',
        { class: 'c-give-acts' },
        giveButton(
          'copy',
          s.lineCopied === undefined ? t.giveCopy : s.lineCopied ? t.copied : t.copyFailed,
          async () => {
            s.lineCopied = await copyText(line)
            live.textContent = s.lineCopied ? t.copied : t.copyFailed
            drawGive()
            setTimeout(() => {
              s.lineCopied = undefined
              drawGive()
            }, SAID_MS)
          },
          { tone: ' btn-primary' },
        ),
        more,
      ),
    )
  }
  function drawGive() {
    const s = current()
    if (!s) return
    const chat = chats.get(s.id)
    const { keep } = s
    if (keep && keep.area.value !== keep.text) keep.area.value = keep.text
    const about = keep
      ? [keep.turns, keep.busy, keep.error, keep.now, giveHint(s), chat?.turns?.map((x) => x.status)]
      : [
          chat?.kept,
          Boolean(s.unseen),
          s.dropKept,
          s.dropError,
          s.lineCopied,
          chat?.kept?.taken && whenLabel(chat.kept.taken.at),
        ]
    const key = JSON.stringify([s.uid, Boolean(keep), about])
    if (giveBox._key === key) return
    const moves = giveBox._of === s
    const held = giveBox.contains(document.activeElement) ? document.activeElement : null
    // WHY: a button that goes grey while its request runs gives the focus up; it comes back to what stands there after.
    const lost = document.activeElement === document.body ? giveBox._lost : null
    const name = (held ? held.getAttribute('data-give') : lost) || null
    giveBox._key = key
    giveBox._of = s
    giveBox._lost = null
    const empties = !keep && !chat?.kept
    // WHY: the text field is one node, so the box is measured before the next body takes it away.
    const body = () => (keep ? giveEdit(s) : empties ? '' : giveKept(s, chat.kept))
    grow(giveBox, moves, () => giveBox.replaceChildren(body()), { empties })
    // WHY: never the question field: a second Enter after the one on Delete would ask what stands there.
    if (empties) {
      if (name) [...thread.querySelectorAll('[data-give-open]')].at(-1)?.focus({ preventScroll: true })
      return
    }
    if (keep && held === keep.area) return held.focus({ preventScroll: true })
    const find = (x) => x && giveBox.querySelector(`[data-give="${x}"]:not(:disabled)`)
    const back = find(name) ?? find(GIVE_NEXT[name])
    if (back) back.focus({ preventScroll: true })
    else if (keep?.busy) giveBox._lost = name
  }

  // ADR-0150, §3.64 item 19: asking from selected text.
  /** ADR-0150: a question and what it quotes go side by side all the way, so words that look like a quote stay words. */
  const inBox = (s) => ({ question: s.draft, quotes: s.quotes.map((x) => x.text), files: s.files })
  const sameAsk = (a, b) =>
    a.question.trim() === b.question.trim() &&
    JSON.stringify(a.quotes ?? []) === JSON.stringify(b.quotes ?? []) &&
    filesOf(a).join() === filesOf(b).join()
  /** WHY: a file on its way has no id of sideby's yet, and must not look like none. */
  const filesOf = ({ files }) => (files ?? []).map((x) => x.id ?? x.key)
  const draftOf = ({ question, quotes = [], files = [] }) => ({
    draft: question,
    quotes: quotes.map((x) => ({ text: x, cut: false, range: null })),
    files: files.map((x) => ({ ...x, key: x.key ?? x.id })),
    full: false,
  })
  function quoteIn(s, x) {
    const known = s.quotes.some((y) => y.text === x.text)
    s.full = !known && s.quotes.length >= 4
    if (!known && !s.full) s.quotes = [...s.quotes, x]
    drawComposer()
    input.focus({ preventScroll: true })
  }
  /** ADR-0150: `row`: the conversation the text was selected in; none for an answer of the side chat on screen. */
  async function quote(which, text, range, row) {
    const x = { ...sideQuote(text), range }
    if (row) {
      await view.show(row)
      const session = subject()?.session
      if (!session || session.sessionId !== row.sessionId) return
    }
    if (which === 1) fresh()
    if (current()) quoteIn(current(), x)
  }
  const offerBar = el(
    'div',
    { class: 'c-offer-bar', role: 'toolbar', 'aria-label': t.offer },
    el('button', { class: 'btn btn-sm', type: 'button' }, t.quote),
    el('button', { class: 'btn btn-sm', type: 'button' }, t.quoteNew),
  )
  const offers = selectOffer({
    bar: offerBar,
    place(node) {
      const at = node.nodeType === 1 ? node : node.parentElement
      const box = at?.closest('.c-turn')
      if (!box) return reading(at)
      return box.classList.contains('growing') || !thread.contains(box)
        ? null
        : { box, host: thread.parentNode, view: thread }
    },
    pick(which, text, range) {
      const inside = thread.contains(range.startContainer)
      if (inside) void quote(which, text, range)
      else openReading((row) => quote(which, text, null, row))
    },
  })
  function drawQuotes(s) {
    const key = JSON.stringify([s.uid, s.quotes.map((x) => [x.text, x.cut]), s.full])
    if (quoteBox._key !== key) {
      const moves = quoteBox._of === s
      quoteBox._key = key
      quoteBox._of = s
      const rows = s.quotes.map((x, i) =>
        el(
          'div',
          { class: 'c-quote' },
          el('span', { class: 'c-item-title', title: x.text }, x.text.replace(/\s+/g, ' ')),
          x.cut && el('span', { class: 'c-item-side' }, t.quoteCut),
          el(
            'button',
            {
              class: 'c-quote-x',
              type: 'button',
              title: fill(t.quoteDrop, { text: x.text.slice(0, 60) }),
              'aria-label': fill(t.quoteDrop, { text: x.text.slice(0, 60) }),
              onclick: () => {
                s.quotes = s.quotes.filter((y) => y !== x)
                s.full = false
                drawComposer()
                ;(quoteBox.querySelectorAll('.c-quote-x')[i] ?? input).focus({ preventScroll: true })
              },
            },
            icon('clear', 11),
          ),
        ),
      )
      if (s.full) rows.push(el('p', { class: 'c-note', role: 'status' }, t.quoteFull))
      grow(quoteBox, moves, () => quoteBox.replaceChildren(...rows))
    }
    light(s)
  }
  /** WHY: a highlight changes nothing in the page, so what was quoted stays marked while the user types. */
  function light(s) {
    const marks = globalThis.CSS?.highlights
    if (!marks) return
    const ranges = (s?.quotes ?? []).flatMap((x) =>
      x.range?.startContainer.isConnected && !x.range.collapsed ? [x.range] : [],
    )
    if (ranges.length) marks.set('sc-quote', new Highlight(...ranges))
    else marks.delete('sc-quote')
  }
  /**
   * WHY: what an answer stands above changes its height in one short move, which starts where the last one stood.
   * `card`: the box holds one card. The card is what moves, so no bare band opens under it, and with `empties` what
   * the box held stays until it has closed, since an empty box takes no room at all.
   */
  function grow(box, moves, change, card = null) {
    const from = moves && !calm() ? box.getBoundingClientRect().height : null
    box._move?.cancel()
    box.inert = false
    // WHY: a card that comes while another still opens can start below the gap above it, and no height is negative.
    const size = (n) => ({ height: `${Math.max(0, n)}px`, overflow: 'clip' })
    if (card?.empties && from) {
      const move = box.animate([size(from), { ...size(0), opacity: 0 }], {
        duration: MOVE_MS,
        easing: 'ease-out',
        fill: 'forwards',
      })
      box._move = move
      box.inert = true
      const end = () => {
        if (box._move !== move) return
        change()
        move.cancel()
        box.inert = false
      }
      return void move.finished.then(end, () => {})
    }
    change()
    const to = box.getBoundingClientRect().height
    if (from === null || from === to) return
    const one = card && from && to ? box.firstElementChild : null
    const under = one ? to - one.getBoundingClientRect().height : 0
    box._move = (one ?? box).animate([size(from - under), size(to - under)], {
      duration: MOVE_MS,
      easing: 'ease-out',
    })
  }

  // ADR-0161: files beside the question. One belongs to the draft it was added to, wherever that draft goes.
  const isPicture = (x) => /^image\//.test(x.type ?? '')
  /** WHY: ADR-0161: the slot a draft is in now; none once it is gone, so what was started there goes nowhere else. */
  const homeOf = (s) => {
    let at = s
    while (at?.movedTo) at = at.movedTo
    return [...slots.values()].includes(at) ? at : null
  }
  /** ADR-0161: nothing is asked while a file of the draft is still on its way. */
  const held = (s) => waits(s) || Boolean(s.shooting)
  const holderOf = (x) => [...slots.values()].find((s) => s.files.includes(x))
  /** WHY: only what sideby read out of the bytes says what a file is; until then it has no type here. */
  const blind = (s, a) => a?.images === false && s.files.some(isPicture)
  /** ADR-0161: whether earlier questions, which go along with the next one, have pictures this account cannot see. */
  const blindBefore = (s, a) =>
    a?.images === false &&
    (chats.get(s.id)?.turns ?? []).some((x) => x.status === 'done' && x.files?.some(isPicture))
  const waits = (s) => s.files.some((x) => x.busy)
  const placesIn = (s) => MAX_FILES - s.files.length

  function addFiles(s, list) {
    if (!list.length) return
    const places = Math.max(0, placesIn(s))
    s.fileError = list.length > places ? { code: 'too-many-files' } : null
    const added = list.slice(0, places).map((file) => ({
      key: `f${++seq}`,
      name: file.name || 'image.png',
      type: '',
      part: 0,
      busy: true,
    }))
    s.files = [...s.files, ...added]
    drawComposer()
    if (current() === s) input.focus({ preventScroll: true })
    for (const [i, x] of added.entries()) void readFile(x, list[i])
  }
  const pieces = []
  /** WHY: Orca refuses what a panel sends after 120 messages in 10 s (seen in 1.4.323), so a big file leaves room for the rest. */
  async function room() {
    for (;;) {
      const now = Date.now()
      while (pieces[0] <= now - PIECES_MS) pieces.shift()
      if (pieces.length < MAX_PIECES) return pieces.push(now)
      await new Promise((r) => setTimeout(r, pieces[0] + PIECES_MS - now))
    }
  }
  async function readFile(x, file) {
    const send = async (piece) => {
      await room()
      if (x.gone && !piece.drop) {
        if (piece.id) void ask('attach', { id: piece.id, drop: true })
        throw new Error('gone')
      }
      const got = await ask('attach', piece)
      // WHY: `sideUpload` goes on until something is thrown.
      if (!got.ok) throw Object.assign(new Error(got.code), { got })
      return got
    }
    try {
      const { blob, thumb } = await sideShrink(file).catch(() => ({ blob: file, thumb: '' }))
      if (x.gone) return
      x.thumb = thumb
      drawFiles()
      if (blob.size > MAX_FILE_BYTES)
        throw Object.assign(new Error('too big'), { got: { code: 'file-too-big' } })
      const got = await sideUpload(
        blob,
        x.name,
        send,
        (part) => {
          x.part = part
          drawPart(x)
        },
        () => Boolean(x.gone),
      )
      if (x.gone || !got) return
      Object.assign(x, got, { busy: false })
      if (x.thumb) thumbs.set(x.id, x.thumb)
      else if (isPicture(x)) loadThumb(x, '')
      live.textContent = fill(t.fileReady, { name: x.name })
    } catch (err) {
      if (x.gone) return
      const s = holderOf(x)
      if (!s) return
      s.files = s.files.filter((y) => y !== x)
      // WHY: a folder, or a file that went away, cannot be read at all; that has no code of sideby's.
      s.fileError = { name: x.name, ...(err.got ?? { code: 'file-gone' }) }
    }
    drawComposer()
  }
  function dropFile(s, x) {
    x.gone = true
    s.files = s.files.filter((y) => y !== x)
    s.fileError = null
    if (!x.id || x.busy) return
    s.out = [...(s.out ?? []), x.id]
    // WHY: a question asked again in a new tab stands in both with the same files.
    const used = [...slots.values()].some((o) => {
      const mine = [o.sending, ...(o === s ? [] : [{ files: o.files }, o.error && stillIn(o, o.error)])]
      return mine.some((y) => y?.files?.some((z) => z.id === x.id))
    })
    if (!used) void ask('attach', { id: x.id, drop: true })
  }
  async function shoot() {
    const s = current()
    closePop()
    if (!s || s.shooting) return
    if (placesIn(s) < 1) {
      s.fileError = { code: 'too-many-files' }
      return drawComposer()
    }
    s.fileError = null
    s.shooting = true
    live.textContent = t.shooting
    drawComposer()
    const got = await ask('capture', {}, CAPTURE_MS)
    const to = homeOf(s)
    for (const x of [s, to]) if (x) x.shooting = false
    const taken = got.file && to && placesIn(to) > 0
    if (got.file && !taken) void ask('attach', { id: got.file.id, drop: true })
    live.textContent = taken ? fill(t.fileReady, { name: got.file.name }) : ''
    if (!to) return
    if (!got.ok) to.fileError = got
    else if (taken) {
      to.files = [...to.files, { ...got.file, key: got.file.id }]
      loadThumb(got.file, '')
    } else if (got.file) to.fileError = { code: 'too-many-files' }
    drawComposer()
    if (current() === to) input.focus({ preventScroll: true })
  }

  /** ADR-0161: one picture at a time is read back from sideby, only once it is in sight; it shows by its name until then. */
  let thumbing = Promise.resolve()
  const asked = new Set()
  function loadThumb(x, chat) {
    if (thumbs.has(x.id) || asked.has(x.id)) return
    asked.add(x.id)
    thumbing = thumbing.then(async () => {
      const parts = []
      for (let at = 0, size = 1; at < size; ) {
        await room()
        const got = await ask('file', { id: x.id, at, ...(chat ? { chat } : {}) })
        if (!got.ok || !got.data) return void asked.delete(x.id)
        const bytes = Uint8Array.from(atob(got.data), (c) => c.charCodeAt(0))
        parts.push(bytes)
        at += bytes.length
        size = got.size
      }
      const { thumb } = await sideShrink(new Blob(parts, { type: x.type })).catch(() => ({ thumb: '' }))
      if (!thumb) return
      thumbs.set(x.id, thumb)
      for (const img of node.querySelectorAll(`[data-file="${x.id}"]`)) img.replaceChildren(face(x))
      drawFiles()
    })
  }
  const inSight =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((all) => {
          for (const { isIntersecting, target } of all) {
            if (!isIntersecting) continue
            inSight.unobserve(target)
            target._load()
          }
        })
      : null
  const thumbOf = (x) => x.thumb || thumbs.get(x.id)
  function face(x) {
    const src = thumbOf(x)
    return src
      ? el('img', { class: 'c-file-img', key: 'img', src, alt: x.name, draggable: 'false' })
      : el(
          'span',
          { class: 'c-file-name', key: 'name' },
          icon(isPicture(x) ? 'image' : 'file', 13),
          el('span', null, x.name),
        )
  }
  /** ADR-0161: a file of a question that was sent. */
  function sentFile(x, s) {
    const box = el('span', { class: 'c-file', 'data-file': x.id, title: x.name }, face(x))
    if (isPicture(x) && !thumbOf(x)) {
      box._load = () => loadThumb(x, isDraft(s.id) ? '' : s.id)
      if (inSight) inSight.observe(box)
      else box._load()
    }
    return box
  }
  const fileChip = (s, x, i) =>
    el(
      'div',
      { class: `c-file own${x.busy ? ' busy' : ''}`, key: x.key, role: 'listitem', title: x.name },
      face(x),
      x.busy &&
        el(
          'span',
          {
            class: 'c-file-part',
            key: 'part',
            'data-part': x.key,
            role: 'progressbar',
            'aria-label': fill(t.fileReading, { name: x.name }),
          },
          el('span', { style: `width:${Math.round(x.part * 100)}%` }),
        ),
      el(
        'button',
        {
          class: 'c-file-x',
          key: 'x',
          type: 'button',
          title: fill(t.fileDrop, { name: x.name }),
          'aria-label': fill(t.fileDrop, { name: x.name }),
          onclick: () => {
            dropFile(s, x)
            drawComposer()
            ;(fileBox.querySelectorAll('.c-file-x')[i] ?? input).focus({ preventScroll: true })
          },
        },
        icon('clear', 10),
      ),
    )
  /** WHY: 90 pieces of a big file change one bar, not the row. */
  function drawPart(x) {
    const bar = fileBox.querySelector(`[data-part="${x.key}"]`)
    if (!bar) return
    bar.setAttribute('aria-valuenow', String(Math.round(x.part * 100)))
    bar.firstChild.style.width = `${Math.round(x.part * 100)}%`
  }
  function drawFiles() {
    const s = current()
    if (!s) return
    const { fileError: bad } = s
    const key = JSON.stringify([s.uid, s.files.map((x) => [x.key, x.type, x.busy, Boolean(thumbOf(x))]), bad])
    if (fileBox._key === key) return
    const moves = fileBox._of === s
    fileBox._key = key
    fileBox._of = s
    const said = bad && `${bad.name ? `${bad.name}: ` : ''}${sayWhy(bad)}`
    const next = el(
      'div',
      { class: 'c-files' },
      s.files.length > 0 &&
        el(
          'div',
          { class: 'c-file-row', key: 'row', role: 'list', 'aria-label': t.files },
          s.files.map((x, i) => fileChip(s, x, i)),
        ),
      said && el('p', { class: 'c-note warn', key: 'bad', role: 'alert' }, said),
    )
    const chips = () => [...fileBox.querySelectorAll('.c-file')]
    const was = new Map(moves && !calm() ? chips().map((x) => [x._key, x.offsetLeft]) : [])
    grow(fileBox, moves, () => (moves ? morph(fileBox, next) : fileBox.replaceChildren(...next.childNodes)))
    for (const x of chips()) {
      const by = (was.get(x._key) ?? x.offsetLeft) - x.offsetLeft
      if (by)
        x.animate([{ translate: `${by}px 0` }, { translate: '0 0' }], {
          duration: MOVE_MS,
          easing: 'ease-out',
        })
    }
  }
  /** ADR-0161: what stands in the way of the next question, above the box: a choice not kept, a picture nobody would see. */
  function drawSay(s, a) {
    const cannot = blind(s, a) ? fill(t.blindText, { tool: familyName(a.family) }) : ''
    const before = !cannot && blindBefore(s, a) ? fill(t.blindBefore, { tool: familyName(a.family) }) : ''
    const key = JSON.stringify([s.uid, s.pickError?.text, cannot, before])
    if (sayBox._key === key) return
    const moves = sayBox._of === s
    sayBox._key = key
    sayBox._of = s
    const rows = [
      s.pickError && el('p', { class: 'c-note warn', role: 'alert' }, s.pickError.text),
      cannot &&
        el(
          'div',
          { class: 'c-blind', role: 'alert' },
          el('span', null, cannot),
          el(
            'button',
            { class: 'btn btn-sm', type: 'button', 'aria-haspopup': 'dialog', onclick: () => openWho() },
            t.other,
          ),
        ),
      before && el('p', { class: 'c-note', role: 'status' }, before),
    ].filter(Boolean)
    grow(sayBox, moves, () => sayBox.replaceChildren(...rows))
  }

  const canTake = () => shown && Boolean(current()) && !trouble
  // WHY: on the document: after a click beside the box nothing in this view has the focus, and the paste goes to the page.
  document.addEventListener('paste', (ev) => {
    if (!canTake() || (ev.target !== document.body && !node.contains(ev.target))) return
    const files = pastedFiles(ev.clipboardData)
    if (!files.length) return
    ev.preventDefault()
    addFiles(current(), files)
  })
  const brings = (ev) => [...(ev.dataTransfer?.types ?? [])].includes('Files')
  const dropping = (on) => node.classList.toggle('dropping', on)
  // WHY: a file dropped on a page that does not take it opens there in place of the panel.
  for (const type of ['dragenter', 'dragover'])
    node.addEventListener(type, (ev) => {
      if (!brings(ev)) return
      ev.preventDefault()
      ev.dataTransfer.dropEffect = canTake() ? 'copy' : 'none'
      dropping(canTake())
    })
  node.addEventListener('dragleave', (ev) => {
    if (!node.contains(ev.relatedTarget)) dropping(false)
  })
  node.addEventListener('drop', (ev) => {
    dropping(false)
    if (!brings(ev)) return
    ev.preventDefault()
    if (canTake()) addFiles(current(), [...ev.dataTransfer.files])
  })
  function openAdd() {
    const item = (name, label, onclick, disabled = false) =>
      el(
        'button',
        { class: 'c-item', type: 'button', disabled, onclick },
        icon(name, 14),
        el('span', { class: 'c-item-title' }, label),
      )
    const rows = [
      item('image', t.addFile, () => {
        closePop()
        chooseFiles()
      }),
      item('camera', t.addShot, () => void shoot(), Boolean(current().shooting)),
    ]
    openPop('add', rows, t.add, true)
    plus.setAttribute('aria-expanded', 'true')
    rows[0].focus({ preventScroll: true })
  }

  function drawComposer() {
    const s = current()
    foot.hidden = !s || Boolean(trouble)
    if (foot.hidden) return
    drawGive()
    drawQuotes(s)
    drawFiles()
    drawEmpty(s)
    if (input._of !== s) {
      input._of = s
      input.value = s.draft
    } else if (input.value !== s.draft) input.value = s.draft
    const hint = s.files.length
      ? t.filePlaceholder
      : s.quotes.length
        ? t.quotePlaceholder
        : lastTurn(s.id) || s.sending
          ? t.followPlaceholder
          : t.placeholder
    if (input.placeholder !== hint) input.placeholder = hint
    const a = answerer(s)
    const got = answerers.get(whosKey(subject().session))
    const nobody = !a && Boolean(got)
    drawSay(s, a)
    plus.classList.toggle('busy', Boolean(s.shooting))
    // WHY: the buttons that ask again stand in the thread and wait for the files too.
    if (Boolean(s.waited) !== held(s)) {
      s.waited = held(s)
      drawThread()
    }
    if (MAC) plus.setAttribute('aria-expanded', String(open?.kind === 'add'))
    const next = el(
      'button',
      {
        class: `c-who${nobody ? ' warn' : ''}`,
        type: 'button',
        title: a
          ? [
              t.whoTip,
              `${a.label} · ${sayModel(a)}`,
              a.read && (a.read === 'whole' ? t.fromWhole : t.fromPart),
            ]
              .filter(Boolean)
              .join('\n')
          : t.whoTip,
        'aria-haspopup': 'dialog',
      },
      a && familyBadge(a.family, a.ref),
      el('span', { class: 'c-who-name' }, a?.label ?? (nobody ? t.who : '')),
      // WHY: beside the tool's own mark the vendor's name only takes the room the version needs.
      a && el('span', { class: 'c-who-model' }, sayModel({ ...a, model: a.model.replace(/^claude-/, '') })),
      // WHY: who failed goes on for one question, which is neither of the two.
      a &&
        !a.fixed &&
        el('span', { class: `c-who-mode${a.pinned ? ' pinned' : ''}` }, a.pinned ? t.pinned : t.following),
      el('span', { class: 'c-chev', 'aria-hidden': 'true' }, icon('chevDown', 11)),
    )
    next._on = who._on
    morph(who, next)
    const away = a && a.service !== a.source
    const warns = away
      ? fill(a.api ? t.otherApi : t.otherUsed, { tool: familyName(a.family), account: a.label })
      : ''
    if (vendorBox._of !== s || vendorBox._key !== warns) {
      const moves = vendorBox._of === s
      vendorBox._of = s
      vendorBox._key = warns
      grow(vendorBox, moves, () => {
        vendor.hidden = !away
        vendor.textContent = warns
      })
    }
    who.setAttribute('aria-expanded', String(open?.kind === 'who'))
    const busy = busyHere()
    const word = busy ? (stoppingNow(s) ? t.stopping : t.stop) : t.send
    // WHY: the card says what to do and asks again; the arrow could only show the same card again.
    const stuck = nobody && ['no-accounts', 'none-signed-in'].includes(s.error?.code)
    go.disabled = busy ? stoppingNow(s) : stuck || !canSend(s, a)
    if (go._word !== word) {
      go._word = word
      go.title = word
      go.setAttribute('aria-label', word)
      go.replaceChildren(icon(busy ? 'stop' : 'send', 13))
      go.classList.toggle('busy', busy)
    }
  }

  const sayModel = ({ model, effort }) =>
    [model || t.modelDefault, effort && (t[effort] ?? effort)].filter(Boolean).join(' · ')
  const canSend = (s, a = answerer(s)) => Boolean(s.draft.trim()) && !held(s) && !blind(s, a)
  function submit() {
    const s = current()
    if (s && !busyHere() && canSend(s)) void send(s.id, inBox(s))
  }

  /**
   * ADR-0161: asks again. A question that came back to the box is asked as the box says it now; a file the user took out is
   * never sent again, whichever card still names it.
   */
  function retry(s, asks, only) {
    if (s.error?.back && sameAsk(asks, s.error)) {
      if (!s.draft.trim()) s.draft = asks.question
      return send(s.id, inBox(s), only)
    }
    return send(s.id, stillIn(s, asks), only)
  }
  const stillIn = (s, asks) => ({ ...asks, files: (asks.files ?? []).filter((x) => !s.out?.includes(x.id)) })
  /** ADR-0150: every question goes through here: typed, an example, asked again, a follow-up, to another account. */
  async function send(id, asks, only = null) {
    const s = slotOf(id)
    const question = asks.question.trim()
    const quotes = asks.quotes ?? []
    const files = asks.files ?? []
    const sub = [...subjects.values()].find((x) => x.tabs.includes(id))
    if (!question || !sub || s.sending || answering(id) || held(s)) return
    const { session } = sub
    // WHY: this is the account the user sees when they send, so it is the one the request is made for.
    const shown = answerer(s, session, only)
    let who = shown
    const mine = { question, quotes, files, askedAt: new Date().toISOString(), asked: false, ...sayWho(who) }
    s.sending = mine
    s.error = null
    s.pickError = null
    s.gap = false
    s.stopFailed = ''
    s.stick = true
    if (sameAsk(inBox(s), mine)) {
      mine.typed = { draft: s.draft, quotes: s.quotes, files: s.files, full: false }
      s.draft = ''
      s.quotes = []
      s.files = []
      s.fileError = null
      s.full = false
    }
    closePop()
    draw()
    // WHY: ADR-0150: what is on screen is only as good as the last read of the accounts; when that failed, or is still
    // under way, nothing goes before it worked and says the same.
    // WHY: ADR-0161: the same while a choice is on its way: one that was not kept must not send this to who answered before.
    const pick = () => picks.get(sourceOf(session))
    const picked = Boolean(pick())
    while (pick()) await pick().done
    const unsure = !who || answerers.get(whosKey(session))?.failed || reads.has(whosKey(session))
    if (unsure || picked) {
      const read = unsure ? await readAnswerers(session) : answerers.get(whosKey(session))
      // WHY: Stop or closing the tab took the question back while nothing had been asked.
      if (s.sending !== mine) return
      if (!read.ok) return refused(s, read)
      who = answerer(s, session, only)
      if (!who) {
        // WHY: someone could answer, but not who this was for: the user looks and chooses, nobody takes over.
        if (only || read.follow || read.pin) return refused(s, { code: 'who-changed' })
        const { code = 'no-accounts', message = '', command } = read.reason ?? {}
        return refused(s, { code: code === 'cannot-answer' ? 'choose' : code, error: message, command })
      }
      Object.assign(mine, sayWho(who))
      if (!sameAnswer(shown, who))
        return refused(s, { code: who.service === who.source ? 'who-changed' : 'other-company' })
    }
    // WHY: ADR-0161: a question asked again does not come through the box, and no picture is ever left out unsaid.
    if (who.images === false && files.some(isPicture)) return refused(s, { code: 'no-images' })
    mine.asked = true
    owed.delete(id)
    const about = isDraft(id)
      ? { session: sub.session.sessionId, sessionAccount: sub.session.account }
      : { chat: id }
    const got = await ask(
      'ask',
      {
        ...about,
        question,
        ...(quotes.length ? { quotes } : {}),
        ...(files.length ? { files: files.map(({ id: file, name }) => ({ id: file, name })) } : {}),
        ...namedChoice(who),
      },
      ASK_MS,
    )
    if (!got.ok) {
      refused(s, got.choice ? { code: 'who-changed' } : got)
      // WHY: what stopped it can have changed who is able to answer.
      void readAnswerers(session)
      if (got.code === 'too-many') {
        await readEnded()
        draw()
      }
      return
    }
    // WHY: ADR-0150: the chat was removed before the answer to its question came; nothing may bring it back.
    if (removed.has(got.chat.id)) return slots.get(id) === s ? unsend(s) : undefined
    s.sending = null
    s.after = null
    // WHY: ADR-0150: a list can have brought this very chat while the question was on its way: it stays one chat, one
    // tab and one place in the answer.
    const chat = chats.get(got.chat.id)
    const turns = chat?.turns ?? []
    const there = turns.some((x) => x.id === got.turn.id)
    chats.set(got.chat.id, {
      ...chat,
      ...got.chat,
      ...keptNewer(chat, got.chat),
      status: there ? turns.at(-1).status : 'answering',
      turns: there ? turns : [...turns, got.turn],
    })
    if (isDraft(id)) {
      const twin = slots.get(got.chat.id)
      if (!s.draft && !s.quotes.length && !s.files.length && !s.shooting && twin) {
        const { draft, quotes, files, shooting } = twin
        Object.assign(s, { draft, quotes, files, shooting })
        twin.movedTo = s
      }
      slots.delete(id)
      s.id = got.chat.id
      slots.set(s.id, s)
      sub.tabs = [...new Set(sub.tabs.map((x) => (x === id ? s.id : x)))]
      if (sub.on === id) sub.on = s.id
    }
    wait.add(s.id)
    remember()
    tellBadge()
    // WHY: ADR-0150: another question of this chat was answered elsewhere while this one was on its way.
    if (got.chat.questions > countOf(chats.get(s.id))) void load(s.id)
    else if (early.has(s.id) || owed.has(s.id)) catchUp(s.id)
    draw()
    if (s.stopWanted) void stopChat(s, got.turn.id)
    void readAnswerers(session)
  }
  const joined = ({ draft, quotes, files }, back) => {
    const box = sideBackIn({ text: draft, quotes }, back && { text: back.draft, quotes: back.quotes })
    const all = back && !draft.trim() ? filesBack(files, back.files) : files
    // WHY: ADR-0161: files added while the question was on its way can be too many beside its own; the user is told.
    return {
      draft: box.text,
      quotes: box.quotes,
      files: all.slice(0, MAX_FILES),
      ...(all.length > MAX_FILES ? { fileError: { code: 'too-many-files' } } : {}),
    }
  }
  /** ADR-0150: the question goes back where it was typed; nothing was asked. */
  function unsend(s) {
    const back = s.sending.typed ?? draftOf(s.sending)
    s.sending = null
    s.stopping = ''
    s.stopWanted = false
    const free = !s.draft.trim()
    if (free) Object.assign(s, joined(s, back), { full: false })
    draw()
    return free
  }
  function refused(s, got) {
    const { question, quotes, files, account, accountLabel } = s.sending
    const back = unsend(s)
    if (FIX[got.code] && slots.get(s.id) === s) trouble = got.code
    const { code, error: message, command } = got
    s.error = { code, message, command, question, quotes, files, account, accountLabel, back }
    draw()
  }
  const sayWho = (a) => (a ? { account: a.ref, accountLabel: a.label, model: a.model } : {})

  function stop() {
    const s = current()
    if (!s || stoppingNow(s)) return
    if (s.sending && !s.sending.asked) return unsend(s)
    s.stopping = s.sending ? SENDING : turnOf(s.id)
    if (s.sending) s.stopWanted = true
    else void stopChat(s, turnOf(s.id))
    drawComposer()
  }
  /** ADR-0150: the question a chat shows; one that was never opened is known by its line in the list only. */
  const turnOf = (id) => lastTurn(id)?.id ?? chats.get(id)?.turn
  /** ADR-0150: by question: one asked elsewhere takes the place of the stopped one, and has a Stop of its own. */
  const stoppingNow = (s) => Boolean(s.stopping) && s.stopping === (s.sending ? SENDING : turnOf(s.id))
  const stopOver = (s, turn) => {
    if (s.stopping === turn) s.stopping = ''
  }
  /** ADR-0150: `turn` is the question the user saw; sideby stops no other one. */
  async function stopChat(s, turn) {
    s.stopWanted = false
    s.stopping = turn
    s.stopFailed = ''
    draw()
    const before = heldIds(s.id)
    const got = await ask('stop', { chat: s.id, turn })
    if (got.ok && !got.stopped && got.chat && chats.has(s.id)) {
      stopOver(s, turn)
      // WHY: that question has ended already; this is the chat as it is, maybe with one asked elsewhere going on.
      return took(s.id, got.chat, false, before)
    }
    // WHY: the end comes as an event; without a running answer there is none, so the chat is read again.
    if (!got.ok || !got.stopped) return stopLate(s, turn)
    setTimeout(() => void (s.stopping === turn && stopLate(s, turn)), STOP_MS)
  }
  async function stopLate(s, turn) {
    await load(s.id)
    stopOver(s, turn)
    if (lastTurn(s.id)?.id === turn && answering(s.id)) s.stopFailed = turn
    draw()
  }

  /** ADR-0150: pieces that did not fit what is held here, by chat, until the text before them has been read. */
  const early = new Map()
  /** ADR-0150: chats whose answer ended with its bridge: how it ended is only in what sideby saved. */
  const owed = new Set()
  const gaps = new Map()

  /**
   * ADR-0150: by chat, the last event of its answer and whether every one before it came. An event that takes text back
   * can be lost without the lengths saying so; the end then counts only as saved by sideby.
   */
  const places = new Map()
  const placeOf = (chat, turn) => {
    const held = places.get(chat)
    return held?.turn === turn ? held : { turn, n: 0, whole: true }
  }

  function put(turn, ev, late = false) {
    const place = placeOf(ev.chat, turn.id)
    const whole = place.whole && ev.n === place.n + 1
    if (ev.type === 'step' || ev.type === 'ask') {
      if (ev.type === 'step') Object.assign(turn, withStep(turn, ev, late))
      else {
        if (turn.ask && turn.ask.id !== ev.ask?.id) over.add(turn.ask.id)
        turn.ask = ev.ask ?? undefined
      }
      // WHY: a step can stand in the row of the pieces or beside it; only one in the row can say that another was lost.
      if (ev.n !== undefined) places.set(ev.chat, { turn: turn.id, n: ev.n, whole })
      return true
    }
    if (ev.end && !whole) return false
    const { answer, missed } = applySideProgress(turn.answer ?? '', ev.at, ev.text)
    if (missed || (ev.end && ev.end.length !== answer.length)) return false
    turn.answer = answer
    places.set(ev.chat, { turn: turn.id, n: ev.n, whole })
    if (ev.end) {
      Object.assign(turn, ev.end, { answer })
      delete turn.ask
    }
    return true
  }
  function progress(ev) {
    if (ev.type === 'ask' && chats.has(ev.chat)) {
      chats.get(ev.chat).asking = ev.ask
      if (ev.ask && shown) live.textContent = `${t.needsYou}: ${nameOf(ev.chat)}`
    }
    takePiece(ev)
    if (ev.type === 'ask') told()
  }
  function takePiece(ev) {
    const turn = lastTurn(ev.chat)
    if (turn?.id !== ev.turn || early.has(ev.chat) || !put(turn, ev)) {
      if (!early.has(ev.chat)) early.set(ev.chat, [])
      early.get(ev.chat).push(ev)
      const chat = chats.get(ev.chat)
      if (chat?.turns && !loads.has(ev.chat)) catchUp(ev.chat)
      else if (chat && ev.end && !loads.has(ev.chat)) {
        // WHY: a chat behind another tab is known by its line in the list only; it is read when it is opened.
        chat.status = ev.end.status
        finished(ev.chat)
      }
      return
    }
    if (ev.end) finished(ev.chat)
    else if (subject()?.on === ev.chat) drawSoon()
  }
  const misses = new Map()
  /**
   * WHY: an answer that lost a piece is read again until it is whole, then the user is told. What sideby saved is a
   * moment behind the pieces, so a read that comes too early is tried again soon; one that fails waits longer each time.
   */
  function catchUp(id, failed = false) {
    if (gaps.has(id)) return
    const n = (misses.get(id) ?? 0) + (failed ? 1 : 1 / BEHIND_READS)
    if (n > MAX_READS) {
      slotOf(id).gap = true
      draw()
      return
    }
    misses.set(id, n)
    gaps.set(
      id,
      setTimeout(
        async () => {
          gaps.delete(id)
          if (chats.has(id)) await load(id)
        },
        failed ? GAP_MS * 2 ** Math.floor(n) : GAP_MS,
      ),
    )
  }
  function finished(id) {
    const chat = chats.get(id)
    chat.status = lastTurn(id)?.status ?? chat.status
    early.delete(id)
    owed.delete(id)
    places.delete(id)
    const s = slots.get(id)
    if (s) {
      s.stopping = s.stopFailed = ''
      s.gap = false
    }
    misses.delete(id)
    if (chat.status === 'stopped') wait.delete(id)
    chat.asking = null
    if (seen(id)) live.textContent = chat.status === 'done' ? t.unread : ''
    if (chat.status === 'failed') void readAnswerers(chat.session)
    look(id)
    tellBadge()
    draw()
  }

  const loads = new Map()
  const heldIds = (id) => new Set(chats.get(id)?.turns?.map((x) => x.id))
  /**
   * ADR-0150: one read of a chat at a time. When a question or a list said meanwhile that there is more than it brought,
   * the read was too early, and the chat is read once more before anyone who waits for it goes on.
   */
  function load(id) {
    if (!loads.has(id)) {
      const known = chats.get(id)?.questions
      loads.set(
        id,
        read(id)
          .finally(() => loads.delete(id))
          .then(() => {
            const now = chats.get(id)
            return now && now.questions !== known && now.questions > countOf(now) ? load(id) : undefined
          }),
      )
    }
    return loads.get(id)
  }
  /** ADR-0150: with words in the box the view stays: sending them says what is wrong, and they are never hidden by it. */
  const writing = () => {
    const s = current()
    return Boolean(s && (s.draft.trim() || s.quotes.length || s.files.length || s.sending))
  }
  async function read(id) {
    const before = heldIds(id)
    const got = await ask('show', { chat: id })
    const was = chats.get(id)
    // WHY: the chat was removed while it was read.
    if (!was) return
    const s = slotOf(id)
    if (!got.ok) {
      if (got.code === 'no-chat') gone(id)
      else if (FIX[got.code] && !writing()) trouble = got.code
      else {
        // WHY: ADR-0150: a read that failed says nothing of a question asked after it.
        if (!was.turns?.some((x) => !before.has(x.id)))
          s.unread = { code: got.code, message: got.error, command: got.command }
        if (owed.has(id) || (was.turns && answering(id))) catchUp(id, true)
      }
      draw()
      return
    }
    took(id, got.chat, got.events, before)
  }
  /** ADR-0150: the chat as sideby has it, joined to what is held; `events`: its answer comes piece by piece. `before`: `joinTurns`. */
  function took(id, now, events, before) {
    const was = chats.get(id)
    const s = slotOf(id)
    const chat = { ...was, ...now, stale: false, turns: joinTurns(was.turns, now.turns, before) }
    Object.assign(chat, keptNewer(was, now))
    chat.omitted = now.omitted
    const last = chat.turns.at(-1)
    // WHY: what sideby saved is a moment behind the events, so what follows it cannot be told from here.
    if (last?.status === 'answering' && !was.turns?.includes(last))
      places.set(id, { ...placeOf(id, last.id), whole: false })
    if (last?.status === 'answering') {
      const read = now.turns?.at(-1)
      const held = was.turns?.find((x) => x.id === last.id)?.ask
      // WHY: ADR-0163: with events, a request that came while this was read is only held here; without them, only the read knows.
      const asks = [read?.id === last.id && read.ask, events !== false && held]
      // WHY: a read from before an answered request must not hide the one that came after it.
      last.ask = asks.find((x) => x && !over.has(x.id))
    } else if (last) delete last.ask
    chat.asking = last?.ask
    chat.status = last?.status
    chats.set(id, chat)
    s.events = events
    s.unread = null
    s.gap = false
    const pieces = early.get(id)
    early.delete(id)
    if (last?.status === 'answering' && pieces) {
      const from = pieces.findIndex((ev) => ev.turn === last.id && !put(last, ev, true))
      if (from >= 0) early.set(id, pieces.slice(from))
      chat.status = last.status
    }
    if (chat.status !== 'answering') owed.delete(id)
    if (early.has(id) || owed.has(id)) catchUp(id)
    else misses.delete(id)
    if (was.status === 'answering' && chat.status !== 'answering') finished(id)
    tellBadge()
    draw()
  }

  let timer = null
  /** WHY: one timer, only while the answer on screen has no text yet or is written by another program (spec §3.64). */
  function watch(s) {
    clearTimeout(timer)
    timer = null
    const turn = lastTurn(s.id)
    // WHY: with the card on screen the user has been told, and its button reads again.
    if (turn?.status !== 'answering' || s.gap || !shown || document.visibilityState === 'hidden') return
    if (s.events === false) {
      timer = setTimeout(() => void load(s.id), POLL_MS)
      return
    }
    const left = Date.parse(turn.askedAt) + SLOW_MS - Date.now()
    if (!turn.answer && left > 0 && left < QUIET_MS) timer = setTimeout(drawThread, left + 20)
    else timer = setTimeout(() => void load(s.id), QUIET_MS)
  }

  function pick(id) {
    const sub = subject()
    if (!sub) return
    sub.on = id
    remember()
    draw()
    input.focus({ preventScroll: true })
    readIfOld(id)
  }
  /** ADR-0150: whatever brought this chat to the front, it shows what is saved now. */
  function readIfOld(id) {
    const chat = isDraft(id) ? null : chats.get(id)
    if (chat && (!chat.turns || chat.stale)) void load(id)
  }
  /** `after`: the failed turn that says who answers where this question comes from: the new tab asks nobody else unseen. */
  function fresh(asks = { question: '' }, now = false, from = null) {
    const sub = subject()
    if (!sub) return
    let id = sub.tabs.find(
      (x) =>
        isDraft(x) &&
        !slotOf(x).sending &&
        !slotOf(x).draft &&
        !slotOf(x).quotes.length &&
        !slotOf(x).files.length &&
        !slotOf(x).shooting &&
        !slotOf(x).after &&
        !slotOf(x).choosing?.size &&
        !slotOf(x).error,
    )
    if (!id) {
      id = `new${++seq}`
      sub.tabs.push(id)
    }
    Object.assign(slotOf(id), draftOf(asks))
    if (from) heir(from, slotOf(id))
    pick(id)
    if (now) void send(id, asks)
  }
  function close(id) {
    const sub = subject()
    const i = sub.tabs.indexOf(id)
    sub.tabs.splice(i, 1)
    const s = slots.get(id)
    if (s?.sending && !s.sending.asked) unsend(s)
    if (isDraft(id)) {
      for (const x of s?.files ?? []) dropFile(s, x)
      slots.delete(id)
    }
    if (!sub.tabs.length) sub.tabs.push(`new${++seq}`)
    if (sub.on === id) pick(sub.tabs[Math.min(i, sub.tabs.length - 1)])
    else {
      remember()
      drawStrip()
    }
  }
  function gone(id) {
    const was = slots.get(id)
    const { draft = '', quotes = [], files = [], sending } = was ?? {}
    // WHY: what was typed for the removed chat is still the user's, quotes alone too, and belongs in no other chat's box.
    const box = joined({ draft, quotes, files }, sending && (sending.typed ?? draftOf(sending)))
    const left = box.draft.trim() || box.quotes.length || box.files.length ? box : null
    const after = was && lockOf(was)
    removed.add(id)
    places.delete(id)
    chats.delete(id)
    slots.delete(id)
    wait.delete(id)
    for (const sub of subjects.values()) {
      if (!sub.tabs.includes(id)) continue
      sub.tabs = sub.tabs.filter((x) => x !== id)
      if (left || !sub.tabs.length) sub.tabs.push(`new${++seq}`)
      if (left) {
        const to = slotOf(sub.tabs.at(-1))
        Object.assign(to, left, { shooting: was?.shooting })
        if (was) {
          was.movedTo = to
          heir(was, to, after)
        }
      }
      if (sub.on !== id) continue
      sub.on = sub.tabs.at(-1)
      if (sub === subject()) readIfOld(sub.on)
    }
    remember()
    tellBadge()
  }

  const countOf = (chat) => (chat?.turns?.length ?? 0) + (chat?.omitted ?? 0)
  function takeList(list) {
    for (const c of list) {
      if (removed.has(c.id)) continue
      const was = chats.get(c.id)
      const held = was?.turns
      const count = countOf(was)
      const status = held?.at(-1)?.status
      // WHY: a list asked for before the newest question here, or before its end, is older than what is held.
      const older = count > c.questions || (status !== 'answering' && c.status === 'answering')
      if (held && older && count >= c.questions) {
        Object.assign(was, keptNewer(was, c))
        continue
      }
      const stale = Boolean(held) && (count !== c.questions || status !== c.status)
      // WHY: ADR-0163: a line of the list names a request only while there is one.
      chats.set(c.id, { ...was, asking: null, ...c, stale, ...keptNewer(was, c) })
    }
  }
  const chatsOf = (key) =>
    [...chats.values()]
      .filter((c) => keyOf(c.session) === key)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  let turnTo = 0
  /** WHY: `still` is given when the view follows the front by itself; it then gives way to typing and takes no focus. */
  async function openSubject(session, still, focus = !still) {
    const key = keyOf(session)
    const mine = ++turnTo
    const here = key === at
    offer = null
    // WHY: a refresh comes back to the same session, with a list or a field the user may be using.
    if (!here || open?.kind === 'subjects') closePop()
    if (!subjects.has(key)) {
      // WHY: the accounts take 160 ms more and only fill a line that is already there.
      void readAnswerers(session)
      const got = await ask('list', session)
      if (mine !== turnTo) return
      if (still?.() === false) return offered(session)
      if (!got.ok) {
        trouble = FIX[got.code] ? got.code : 'lost'
        pendingSession = session
        looking = false
        draw()
        return
      }
      takeList(got.chats)
      const all = chatsOf(key)
      const was = kept().tabs[key]
      const lost = (was?.tabs ?? []).filter((id) => !chats.has(id))
      for (const id of lost) if (!removed.has(id)) chats.set(id, { id, session, title: '', updatedAt: '' })
      await Promise.all(lost.map(load))
      const open = was
        ? was.tabs
        : all
            .filter((c, i) => !i || c.status === 'answering')
            .map((c) => c.id)
            .reverse()
      const there = () => open.filter((id) => chats.has(id))
      const front = () => (there().includes(was?.on) ? was.on : there().at(-1))
      // WHY: ADR-0150: a chat can be removed between the list and its own read; the next one is then read in its place.
      for (let id = front(), last; id && id !== last; last = id, id = front()) await load(id)
      if (mine !== turnTo) return
      if (still?.() === false) return offered(session)
      const tabs = there()
      if (!tabs.length) tabs.push(`new${++seq}`)
      if (!subjects.has(key)) subjects.set(key, { session, tabs, on: front() ?? tabs[0] })
    } else {
      subjects.get(key).session = session
      void readAnswerers(session)
      void refresh(key)
    }
    trouble = null
    pendingSession = null
    looking = false
    at = key
    remember()
    draw()
    if (here && node.contains(document.activeElement)) return
    if (focus || document.hasFocus()) input.focus({ preventScroll: true })
  }
  /** ADR-0150: the user began something here while the other session was read: it is offered, not opened. */
  function offered(session) {
    offer = session
    trouble = null
    looking = false
    draw()
  }
  async function refresh(key = at) {
    const sub = subjects.get(key)
    if (!sub) return
    const got = await ask('list', sub.session)
    if (!got.ok) {
      if (FIX[got.code] && key === at && !writing()) {
        trouble = got.code
        draw()
      }
      return
    }
    const there = new Set(got.chats.map((c) => c.id))
    takeList(got.chats)
    // WHY: the list leaves out a chat sideby cannot read right now, so only a look at the chat itself says it is gone.
    await Promise.all(chatsOf(key).flatMap((c) => (there.has(c.id) ? [] : [load(c.id)])))
    if (answering(sub.on)) await load(sub.on)
    else if (key === at) readIfOld(sub.on)
    tellBadge()
    draw()
  }

  const reads = new Map()
  /** ADR-0150: by the session's own account, which decides who is proposed. A read that failed marks what is held. */
  function readAnswerers({ account, family, sessionId }) {
    const key = whosKey({ account, sessionId })
    if (!reads.has(key)) {
      const before = kepts
      reads.set(
        key,
        ask('accounts', { family, for: account, session: sessionId }).then((got) => {
          reads.delete(key)
          if (before !== kepts) return readAnswerers({ account, family, sessionId })
          const held = answerers.get(key)
          if (got.ok) answerers.set(key, { source: { ref: account, family, known: false }, ...followed(got) })
          else if (held) answerers.set(key, { ...held, failed: true })
          if (shown) {
            drawComposer()
            if (open?.kind === 'who') drawWho()
          }
          return got.ok ? answerers.get(key) : got
        }),
      )
    }
    return reads.get(key)
  }

  let pendingSession = null
  async function again() {
    trouble = null
    looking = true
    draw()
    const mine = turnTo
    const words = current()?.draft
    const files = current()?.files
    // WHY: ADR-0150: the box is there again while this is read, so what is typed meanwhile keeps the view here.
    const still = at
      ? () => current()?.draft === words && current()?.files === files && !current()?.sending
      : undefined
    await ask('list', { again: true })
    if (mine !== turnTo) return
    const session = pendingSession
    pendingSession = null
    return session ? openSubject(session, still, true) : start()
  }

  async function readEnded() {
    const got = await ask('list', {})
    if (!got.ok) return got
    takeList(got.chats)
    tellBadge()
    return got
  }

  /** ADR-0150: sessions with side chats that no row of the panel stands for now, so they are found from either list. */
  const ended = () =>
    [...new Map([...chats.values()].map((c) => [keyOf(c.session), c.session])).values()].filter(
      (s) => !rowOf(s),
    )

  /** ADR-0150: nothing asked, typed or opened: only then may the view follow the AI in front in Orca by itself. */
  const idle = () => {
    const s = current()
    if (!s) return true
    const empty = !s.draft && !s.quotes.length && !s.files.length && !s.shooting
    return isDraft(s.id) && empty && !s.sending && !open
  }
  /** ADR-0150: the tab was opened or refreshed: the AI in front in Orca is what the user means, unless they are reading here. */
  async function start() {
    const mine = ++turnTo
    const { session } = await ask('front', {})
    if (mine !== turnTo) return
    if (session && keyOf(session) === at) return openSubject(session)
    if (session && idle()) return openSubject(session, idle, true)
    if (at) {
      offer = session ?? null
      trouble = null
      looking = false
      void readAnswerers(subject().session)
      void refresh()
      draw()
      input.focus({ preventScroll: true })
      return
    }
    const got = await readEnded()
    if (mine !== turnTo) return
    // WHY: a panel that was closed opens where it was left.
    const last = Object.keys(kept().tabs).at(-1)
    const before = got.chats?.find((c) => keyOf(c.session) === last)?.session
    if (before) return openSubject(before)
    looking = false
    if (!got.ok) trouble = FIX[got.code] ? got.code : 'lost'
    draw()
  }

  let lookedAt = 0
  /** WHY: Orca says nothing when another tab comes to the front, so it is asked when the user comes to this panel. */
  async function comes() {
    if (!shown || !at || Date.now() - lookedAt < FRONT_QUIET_MS) return
    lookedAt = Date.now()
    const mine = turnTo
    const { session } = await ask('front', {})
    lookedAt = Date.now()
    if (!shown || !session || mine !== turnTo) return
    if (keyOf(session) === at) offer = null
    else if (idle()) return openSubject(session, idle)
    else offer = session
    drawOffer()
  }
  node.addEventListener('pointerenter', () => void comes())
  window.addEventListener('focus', () => void comes())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') return clearTimeout(timer)
    if (shown) void refresh()
  })

  let hideTimer = null
  function closePop(back = false) {
    if (!open) return
    const { anchor } = open
    open = null
    pop.classList.remove('open')
    clearTimeout(hideTimer)
    hideTimer = setTimeout(
      () => {
        pop.hidden = true
        pop.replaceChildren()
      },
      calm() ? 0 : MOVE_MS,
    )
    if (back) (anchor?.isConnected ? anchor : input).focus({ preventScroll: true })
    drawBar()
    drawStrip()
    who.setAttribute('aria-expanded', 'false')
    if (MAC) plus.setAttribute('aria-expanded', 'false')
  }
  function placePop() {
    if (!open) return
    const under = open.kind === 'chats' ? strip : bar
    const up =
      open.kind === 'who' ? composer.offsetHeight + 6 : open.kind === 'add' ? plus.offsetHeight + 20 : 0
    pop.style.bottom = up ? `${up}px` : ''
    pop.style.top = up ? '' : `${under.offsetTop + under.offsetHeight - 2}px`
    // WHY: in a wide panel the box stands in the middle, away from the edge the other lists open at.
    const { left } = main.getBoundingClientRect()
    pop.style.left = open.kind === 'add' ? `${plus.getBoundingClientRect().left - left}px` : ''
  }
  function openPop(kind, body, label, up = false) {
    clearTimeout(hideTimer)
    open = { kind, anchor: document.activeElement }
    if (!pop.parentNode) main.append(pop)
    pop.className = `popover c-pop ${up ? 'up' : 'down'} c-pop-${kind}`
    pop.setAttribute('role', 'dialog')
    pop.setAttribute('aria-label', label)
    pop.replaceChildren(...body)
    placePop()
    pop.hidden = false
    requestAnimationFrame(() => open?.kind === kind && pop.classList.add('open'))
    drawBar()
    drawStrip()
  }
  const togglePop = (kind, run) => (open?.kind === kind ? closePop() : void run())
  document.addEventListener('pointerdown', (ev) => {
    if (open && !pop.contains(ev.target) && !ev.target.closest?.('[aria-haspopup="dialog"]')) closePop()
  })
  node.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.isComposing) return
    if (!open) return
    closePop(true)
    ev.preventDefault()
    ev.stopPropagation()
  })

  const running = () =>
    sessions()
      .filter((s) => !s.sessionId.startsWith('sleeping:'))
      .toSorted((a, b) => (b.status === 'busy') - (a.status === 'busy'))
  const about = (row) =>
    [...chats.values()].flatMap((c) => (isRowOf(row, c.session) || row === c.session ? [c.id] : []))
  const mark = (session, busy) => {
    if (about(session).some(asking))
      return el('span', { class: 'c-needs', role: 'img', 'aria-label': t.needsYou, title: t.needsYou })
    if (about(session).some(answering))
      return el('span', { class: 'c-spin', role: 'img', 'aria-label': t.answering })
    return busy && el('span', { class: 'status-dot working', role: 'img', 'aria-label': t.working })
  }
  const news = (session) => about(session).some((id) => asking(id) || (wait.has(id) && !answering(id)))
  const titleOf = (session, title) =>
    el(
      'span',
      { class: `c-item-title${news(session) ? ' c-news' : ''}`, title: news(session) ? t.unread : null },
      title,
    )
  function sessionRow(r) {
    const on = Boolean(subject()) && isRowOf(r, subject().session)
    const busy = r.status === 'busy'
    return el(
      'button',
      {
        class: `c-item${on ? ' on' : ''}`,
        key: `${r.seenRef} ${r.sessionId}`,
        type: 'button',
        title: r.title,
        'aria-current': on ? 'true' : null,
        onclick: () => void askAbout(r),
      },
      familyBadge(r.family, r.account),
      titleOf(r, r.title || r.label),
      mark(r, busy),
      el('span', { class: 'c-item-side' }, r.account),
    )
  }
  const endedRow = (s) =>
    el(
      'button',
      {
        class: `c-item${at === keyOf(s) ? ' on' : ''}`,
        key: keyOf(s),
        type: 'button',
        title: s.title,
        onclick: () => void openSubject(s),
      },
      familyBadge(s.family, s.account),
      titleOf(s, s.title),
      mark(s, false),
      el('span', { class: 'c-item-side' }, s.accountLabel),
    )
  const sessionLists = () => {
    const now = running()
    const past = ended()
    return [
      ...(now.length
        ? [el('div', { class: 'c-list-h', key: 'running' }, t.running), ...now.map(sessionRow)]
        : []),
      ...(past.length
        ? [el('div', { class: 'c-list-h', key: 'ended' }, t.ended), ...past.map(endedRow)]
        : []),
    ]
  }
  async function openSubjects() {
    if (wide()) return
    const was = open
    await readEnded()
    if (!shown || wide() || open !== was) return
    openPop('subjects', sessionLists(), t.chooseSession)
  }
  function drawRail() {
    morph(rail, el('nav', { class: 'c-rail' }, wide() ? sessionLists() : null))
    rail.setAttribute('aria-label', t.chooseSession)
  }

  let removing = ''
  let removeRev
  let removeError = ''
  /** WHY: a removed side chat folds away in its place: its row, where it stood and whose list it was in. */
  let leaving = null
  const item = (key, state, ...kids) =>
    el(
      'div',
      { class: `${key === 'none' ? '' : 'c-kept '}k-item${state}`, key, inert: state === ' gone' },
      el('div', { class: 'k-item-in' }, kids),
    )
  function chatRows() {
    const sub = subject()
    const rows = chatsOf(at)
    const none = rows.length
      ? []
      : [item('none', leaving?.of === at ? ' came' : '', el('p', { class: 'c-none' }, t.noChats))]
    if (leaving?.of === at) rows.splice(leaving.place, 0, leaving.chat)
    return [
      el('div', { class: 'c-list-h' }, t.allChats),
      ...none,
      ...rows.map((c) => {
        const isOpen = sub.tabs.includes(c.id)
        const goes = leaving?.chat === c
        return item(
          c.id,
          goes ? ' gone' : '',
          el(
            'div',
            { class: `c-kept-row${sub.on === c.id ? ' on' : ''}` },
            el(
              'button',
              {
                class: 'c-item',
                type: 'button',
                title: c.title,
                'aria-current': sub.on === c.id ? 'true' : null,
                onclick: () => {
                  if (!isOpen) sub.tabs.push(c.id)
                  closePop()
                  pick(c.id)
                },
              },
              el('span', { class: 'c-item-title' }, c.title),
              el(
                'span',
                { class: 'c-item-side' },
                asking(c.id)
                  ? t.needsYou
                  : answering(c.id)
                    ? t.answering
                    : c.kept && !c.kept.taken
                      ? t.giveMark
                      : isOpen
                        ? t.openMark
                        : whenLabel(c.updatedAt),
              ),
            ),
            iconButton('trash', `${t.remove}: ${c.title}`, () => askRemove(removing === c.id ? '' : c.id)),
          ),
          el(
            'div',
            { class: removing === c.id || goes ? 'k-fold open' : 'k-fold' },
            el(
              'div',
              { class: 'k-fold-in' },
              el(
                'div',
                { class: 'c-sure' },
                el('span', { role: 'status' }, ((removing === c.id || goes) && removeError) || t.removeAsk),
                el(
                  'button',
                  {
                    class: 'btn btn-sm',
                    type: 'button',
                    key: 'no',
                    onclick: (ev) => {
                      const asked = ev.currentTarget.closest('.c-kept')?.querySelector('.ic-btn')
                      askRemove('')
                      asked?.focus({ preventScroll: true })
                    },
                  },
                  t.cancel,
                ),
                el(
                  'button',
                  {
                    class: 'btn btn-sm c-danger',
                    type: 'button',
                    key: 'yes',
                    onclick: () => void remove(c.id),
                  },
                  t.remove,
                ),
              ),
            ),
          ),
        )
      }),
    ]
  }
  function askRemove(id) {
    removing = id
    removeRev = chats.get(id)?.keptRev
    removeError = ''
    redrawChats()
  }
  const redraw = (body) => {
    const next = pop.cloneNode(false)
    next.append(...body)
    morph(pop, next)
  }
  const redrawChats = () => redraw(chatRows())
  function openChats() {
    removing = ''
    void refresh().then(() => open?.kind === 'chats' && redrawChats())
    openPop('chats', chatRows(), t.allChats)
  }
  async function remove(id) {
    const got = await ask('remove', { chat: id, rev: removing === id ? removeRev : chats.get(id)?.keptRev })
    if (!got.ok && got.code !== 'no-chat') {
      const stale = got.code === 'kept-changed'
      if (stale) await load(id)
      if (removing !== id) return
      // WHY: ADR-0155: the row stays to say what happened, so the yes after it is the one about what was read just now.
      const now = chats.get(id)
      const seen = !now?.kept || now.kept.text !== undefined
      if (stale && seen) removeRev = now?.keptRev
      removeError = !stale ? sayAll(got) : seen ? t.giveChanged : t.giveUnread
      if (open?.kind === 'chats') redrawChats()
      return
    }
    if (removing === id) removing = ''
    const trip = { chat: chats.get(id), of: at, place: chatsOf(at).findIndex((c) => c.id === id) }
    const listed = open?.kind === 'chats' && trip.place >= 0
    // WHY: the answer may come late: a focus the user has moved to another row since stays where it is.
    const held = listed && [...pop.children].find((x) => x._key === id)?.contains(document.activeElement)
    gone(id)
    if (listed) {
      leaving = trip
      setTimeout(
        () => {
          if (leaving !== trip) return
          leaving = null
          if (open?.kind === 'chats') redrawChats()
        },
        calm() ? 0 : MOVE_MS,
      )
    }
    parting = true
    draw()
    parting = false
    if (open?.kind !== 'chats') return
    redrawChats()
    if (!held) return
    const row = [...pop.children].find((x) => x._key === id)
    const near = row?.nextElementSibling ?? row?.previousElementSibling
    // WHY: with no side chat left, the button of this list, never the question field, where Enter asks.
    ;(near?.querySelector('.c-item') ?? strip.querySelector('[data-all]'))?.focus({ preventScroll: true })
  }

  let listing = false
  async function openWho() {
    if (open?.kind === 'who') return closePop(true)
    listing = false
    const { session } = subject()
    const s = current()
    const was = open
    const a = answerer(s)
    const held = answerers.get(whosKey(session))
    // WHY: what is known soon is waited for, so the list opens at its final size.
    const ready = Promise.all([held && !held.failed ? null : readAnswerers(session), a && readModels(a)])
    await Promise.race([ready, new Promise((r) => setTimeout(r, MODELS_WAIT_MS))])
    if (!shown || current() !== s || open !== was) return
    openPop('who', whoRows(), t.who, true)
    pop.querySelector('.c-pick.on')?.focus({ preventScroll: true })
    who.setAttribute('aria-expanded', 'true')
  }
  async function readModels(a) {
    const key = modelsKey(a)
    const held = models.get(key)
    if (held?.ok && !held.problem && Date.now() - held.at < MODELS_MS) return
    const got = await ask('models', { account: a.ref })
    if (got.ok || !held?.ok) models.set(key, { ...got, at: Date.now() })
    if (open?.kind === 'who') drawWho()
  }
  const drawWho = () => redraw(whoRows())
  const whyNot = (a) =>
    ({ 'not-signed-in': t.whyLogin, 'no-safe-way': t.whyTool, 'api-unsupported': t.whyCodexApi })[
      reasonOf(a)
    ] ?? a.why
  function whoRows() {
    const s = current()
    const { family } = subject().session
    const got = answerers.get(whosKey(subject().session))
    const now = answerer(s)
    const set = wanted(subject().session)
    const isOn = (a) => Boolean(set?.pinned) && a.ref === set.ref
    const row = (a) =>
      el(
        'button',
        {
          class: `c-item c-pick${isOn(a) ? ' on' : ''}`,
          key: a.ref,
          type: 'button',
          role: 'radio',
          'aria-checked': String(isOn(a)),
          disabled: !a.canAnswer,
          // WHY: ADR-0161: an account alone goes on with the session's model; chosen already, its model stays.
          onclick: () => (isOn(a) ? stay() : choose({ account: a.ref })),
        },
        familyBadge(a.family, a.ref),
        el(
          'span',
          { class: 'c-item-title' },
          a.label,
          !a.canAnswer && el('span', { class: 'c-item-why' }, whyNot(a)),
          a.canAnswer &&
            blind(s, a) &&
            el('span', { class: 'c-item-why' }, fill(t.blind, { tool: familyName(a.family) })),
          a.canAnswer &&
            own(a) &&
            a.tools === false &&
            !got.toolsWhy &&
            el('span', { class: 'c-item-why' }, t.recordOnly),
        ),
        a.canAnswer &&
          a.usedPercent !== undefined &&
          el('span', { class: 'c-item-side' }, fill(t.used, { n: a.usedPercent })),
        el('span', { class: 'c-tick', 'aria-hidden': 'true' }, isOn(a) && icon('check', 12)),
      )
    const follows = Boolean(set && !set.pinned)
    const follow = el(
      'button',
      {
        class: `c-item c-pick c-follow${follows ? ' on' : ''}`,
        key: 'follow',
        type: 'button',
        role: 'radio',
        'aria-checked': String(follows),
        disabled: !got?.follow && !got?.pin && !set?.pinned,
        // WHY: a choice whose account cannot answer now looks like following, and would come back later.
        onclick: () => choose({ follow: true }),
      },
      el('span', { class: 'c-item-title' }, t.follow, el('span', { class: 'c-item-why' }, t.followNote)),
      got?.follow && el('span', { class: 'c-item-side' }, sayModel(got.follow)),
      el('span', { class: 'c-tick', 'aria-hidden': 'true' }, follows && icon('check', 12)),
    )
    const all = got?.accounts ?? []
    // WHY: ADR-0150: an API session's own tool is another service too; one that cannot answer stands with its tool.
    const own = (a) => (a.canAnswer ? serviceOf(a) === serviceOf(got.source) : a.family === family)
    const others = all.filter((a) => !own(a))
    return [
      el('div', { class: 'c-list-h', key: 'h' }, t.who),
      got?.reason &&
        !now &&
        el(
          'p',
          { class: 'c-note warn', key: 'reason' },
          got.reason.code === 'cannot-answer'
            ? t.errors.choose[1]
            : (t.errors[got.reason.code]?.[0] ?? got.reason.message),
        ),
      el(
        'div',
        { class: 'c-picks', role: 'radiogroup', 'aria-label': t.who, key: 'list' },
        follow,
        all.filter(own).map(row),
        got?.toolsWhy === 'folder-gone' &&
          el('p', { class: 'c-none c-kept-note', key: 'folder' }, t.folderGone),
        // WHY: ADR-0163: it holds for every account that can use the session's tools, and these are above it.
        got?.mode &&
          ACTS[got.mode] &&
          all.some((a) => a.canAnswer && a.tools) &&
          el('p', { class: 'c-none c-kept-note', key: 'mode' }, t[ACTS[got.mode]]),
        others.length > 0 && [
          el('div', { class: 'c-list-h', key: 'other' }, t.otherTools),
          el(
            'p',
            { class: 'c-none', key: 'note' },
            // WHY: ADR-0163: no other service has tools yet, so it is said once for all of them.
            others.some((a) => a.tools === false)
              ? `${t.otherNote}${t.fullStop.slice(1)}${t.recordOnly}${t.fullStop.trim()}`
              : t.otherNote,
          ),
          others.map(row),
        ],
      ),
      set?.pinned && el('p', { class: 'c-none c-kept-note', key: 'pinned' }, t.pinnedNote),
      now && modelRows(now),
      now && got.whole && readRows(now, got.whole),
    ].filter(Boolean)
  }
  function readRows(now, whole) {
    const can = whole.can && now.ref === whole.account && now.model === whole.model
    const pickRead = (read, label) =>
      el(
        'button',
        {
          class: `c-seg-btn${now.read === read ? ' on' : ''}`,
          key: read,
          type: 'button',
          role: 'radio',
          'aria-checked': String(now.read === read),
          disabled: read === 'whole' && !can,
          onclick: () => choose({ read }),
        },
        label,
      )
    const note = !whole.can
      ? t.noWhole[whole.why]
      : !can
        ? t.noWhole.other
        : now.read === 'whole'
          ? t.readWholeNote
          : t.readPartNote
    return el(
      'div',
      { class: 'c-model c-read', key: 'read' },
      el(
        'div',
        { class: 'c-effort' },
        el('span', { class: 'c-field-name' }, t.read),
        el(
          'div',
          { class: 'c-seg', role: 'radiogroup', 'aria-label': t.read },
          pickRead('whole', t.readWhole),
          pickRead('part', t.readPart),
        ),
      ),
      el('p', { class: 'c-note' }, note),
    )
  }
  /** ADR-0150: the efforts a model can be asked with: none where its name already says one. */
  const effortsOf = (got, model) =>
    got?.models?.find((m) => m.id === model)?.efforts ??
    (got?.effortInModel && model ? [] : (got?.efforts ?? []))
  function modelRows(now) {
    /** ADR-0161: a model or an effort is chosen together with the rest of what is on screen. */
    const pin = (more) => {
      const { model, effort } = { model: now.model, effort: now.effort, ...more }
      choose({ account: now.ref, ...(model ? { model } : {}), effort })
    }
    const got = models.get(modelsKey(now))
    const list = got?.models ?? []
    const efforts = effortsOf(got, now.model)
    if (got?.ok && !got.efforts?.length && list.length < 2)
      return el('p', { class: 'c-none c-own', key: 'own' }, t.ownModel)
    const typed = !got?.ok || got.problem || !list.length
    return el(
      'div',
      { class: 'c-model', key: 'model' },
      el(
        'button',
        {
          class: 'c-field',
          type: 'button',
          'aria-expanded': String(listing),
          onclick: () => {
            listing = !listing
            drawWho()
            // WHY: in a low panel the models open below what the popover shows.
            if (listing)
              setTimeout(() => {
                const smooth = { block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }
                pop.querySelector('.c-models')?.scrollIntoView(smooth)
              }, MOVE_MS + 60)
          },
        },
        el('span', { class: 'c-field-name' }, t.model),
        el(
          'span',
          { class: 'c-field-value' },
          list.find((m) => m.id === now.model)?.title ?? (now.model || t.modelDefault),
        ),
        el('span', { class: 'c-chev', 'aria-hidden': 'true' }, icon('chevDown', 11)),
      ),
      el(
        'div',
        { class: listing ? 'k-fold open' : 'k-fold' },
        el(
          'div',
          { class: 'k-fold-in' },
          el(
            'div',
            { class: 'c-models' },
            list.map((m) =>
              el(
                'button',
                {
                  class: `c-item${m.id === now.model ? ' on' : ''}`,
                  key: m.id,
                  type: 'button',
                  tabindex: listing ? null : '-1',
                  onclick: () => {
                    const fits = !m.efforts || m.efforts.includes(now.effort)
                    pin({ model: m.id, ...(fits ? {} : { effort: '' }) })
                  },
                },
                el('span', { class: 'c-item-title' }, m.title ?? m.id),
                el(
                  'span',
                  { class: 'c-tick', 'aria-hidden': 'true' },
                  m.id === now.model && icon('check', 12),
                ),
              ),
            ),
            typed &&
              el('input', {
                class: 'c-type',
                key: 'type',
                type: 'text',
                placeholder: t.modelType,
                'aria-label': t.modelType,
                spellcheck: 'false',
                value: now.pinned || now.fixed ? now.model : '',
                tabindex: listing ? null : '-1',
                onchange: (ev) => {
                  const model = ev.target.value.trim()
                  // WHY: what an unlisted model can be asked with is unknown, so an effort shown before it is not sent along.
                  if (model) pin({ model, ...(got?.ok && !got.effortInModel ? {} : { effort: '' }) })
                },
              }),
          ),
        ),
      ),
      (!got || efforts.length > 0) &&
        el(
          'div',
          { class: 'c-effort' },
          el('span', { class: 'c-field-name' }, t.effort),
          el(
            'div',
            { class: `c-seg${got ? '' : ' wait'}`, role: 'radiogroup', 'aria-label': t.effort },
            efforts.map((e) =>
              el(
                'button',
                {
                  class: `c-seg-btn${e === now.effort ? ' on' : ''}`,
                  key: e,
                  type: 'button',
                  role: 'radio',
                  'aria-checked': String(e === now.effort),
                  onclick: () => pin({ effort: e }),
                },
                t[e] ?? e,
              ),
            ),
          ),
        ),
    )
  }

  async function copyAnswer(s, turn) {
    const got = await ask('copy', { chat: s.id, turn: turn.id })
    // WHY: an answer that could not be saved is only here.
    const done = got.copied || (await copyText(turn.answer))
    s.copied = turn.id
    s.copyFailed = !done
    drawThread()
    setTimeout(() => {
      if (s.copied !== turn.id) return
      s.copied = null
      if (current() === s) drawThread()
    }, SAID_MS)
  }

  /** ADR-0150: a row of the panel's lists, or the conversation being read: its side chats, whatever is in front in Orca. */
  async function askAbout(row) {
    const mine = ++turnTo
    const { session } = row.seenRef
      ? await ask('session', { ref: row.seenRef, sessionId: row.sessionId })
      : {}
    if (mine !== turnTo) return
    if (session) return openSubject(session)
    const { account, sessionId, family, title } = row
    return openSubject({ account, sessionId, family, title, accountLabel: row.accountLabel || account })
  }

  if (typeof ResizeObserver === 'function') {
    let was = false
    new ResizeObserver(() => {
      if (!shown || was === wide()) return
      was = wide()
      // WHY: only the list of sessions has another place when the panel is wide; the rest stays open while it changes size.
      if (open?.kind === 'subjects') closePop()
      if (was) void readEnded().then(drawRail)
      drawRail()
    }).observe(node)
    // WHY: a sidebar made narrower, or a taller box below, must not push the end of the answer out of sight.
    new ResizeObserver(() => {
      if (thread._of?.stick) thread.scrollTop = thread.scrollHeight
      placePop()
      follow(true)
    }).observe(thread)
  }

  const view = {
    node,
    progress,
    lost(ids) {
      for (const id of ids) {
        early.delete(id)
        owed.add(id)
        void load(id)
      }
    },
    sessionsChanged() {
      if (!shown || trouble) return
      drawBar()
      drawRail()
      void lookKept()
      if (!at && !looking) drawThread()
      if (open?.kind === 'subjects') redraw(sessionLists())
    },
    show(row) {
      const first = !shown
      shown = true
      node.hidden = false
      if (first && !at) looking = true
      // WHY: a hidden strip loses its place, so it is found again.
      if (first) strip._tab = null
      draw()
      tellBadge()
      if (first && wide()) void readEnded().then(drawRail)
      return row ? askAbout(row) : start()
    },
    hide() {
      shown = false
      offers.hide()
      light(null)
      closePop()
      node.hidden = true
      tellBadge()
      clearTimeout(timer)
      timer = null
    },
    /** WHY: an answer that came while this panel was closed is marked on the tab without opening it. */
    wake: () => (wait.size ? readEnded() : null),
  }
  return view
}
