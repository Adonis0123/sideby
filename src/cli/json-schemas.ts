import { type TSchema, Type } from 'typebox'
import { ConfigSchema, HandoffSettingsSchema, UnattendedSlotSchema } from '../core/config.ts'

const Str = Type.String()
const MODE = Type.Union([Type.Literal('name-only'), Type.Literal('user-invocable-only'), Type.Literal('off')])
const RepoFilesPlanJson = (withRoot: boolean) =>
  Type.Object({
    ...(withRoot ? { root: Type.String({ description: 'The `repoSkills` entry, as written.' }) } : {}),
    family: Str,
    file: Type.String({ description: 'The file, relative to each checkout (`.agents/skills.json`).' }),
    main: Type.String({ description: "The repository's main checkout." }),
    applied: Type.Boolean({
      description:
        "Whether sideby's lines are in `.git/info/exclude`: then sideby keeps the files current when it starts the Host.",
    }),
    checkouts: Type.Array(
      Type.Object({
        checkout: Str,
        state: Type.Union(
          [
            Type.Literal('missing'),
            Type.Literal('current'),
            Type.Literal('stale'),
            Type.Literal('foreign'),
            Type.Literal('unsafe'),
          ],
          {
            description:
              "missing/stale: `apply` writes, updates or removes it; current: nothing to do; foreign: a file that is not sideby's; unsafe: a link or unreadable. sideby never touches foreign or unsafe.",
          },
        ),
        off: Type.Array(Str, { description: 'What sideby has the file turn off there; empty: no file.' }),
      }),
      { description: 'The main checkout first, then each linked worktree.' },
    ),
  })
const ReasonCode = Type.Union(
  ['local-build', 'npx', 'volta', 'not-writable', 'project', 'source', 'skill-in-git'].map((k) =>
    Type.Literal(k),
  ),
  { description: 'Why, as a code a page can say in its own language.' },
)
const Level = Type.Union([Type.Literal('ok'), Type.Literal('warn'), Type.Literal('fail')])
const Kind = Type.Union([Type.Literal('subscription'), Type.Literal('api')])
const Version = Type.Literal(1)
const NetworkProbeStatus = Type.Union([
  Type.Literal('available'),
  Type.Literal('unavailable'),
  Type.Literal('error'),
])

const SkillSteps = {
  nodes: Type.Array(
    Type.Object({
      label: Type.String({ description: 'What the user is doing (at most 60 characters).' }),
      scene: Type.Optional(Type.String({ description: 'The row of `scenes` it belongs to.' })),
      skills: Type.Array(Str, { description: 'Names of the skills to use there.' }),
    }),
  ),
}
const SkillBranch = Type.Object({
  branch: Str,
  steps: Type.Array(Type.Object({ step: Type.Number(), ...SkillSteps })),
})
const SkillBranchFile = Type.Object({
  branch: Type.Optional(Str),
  steps: Type.Array(Type.Object({ step: Type.Optional(Type.Number()), ...SkillSteps })),
})
const SkillGuide = {
  flowIntro: Type.Optional(Type.String({ description: 'One line on how to read the flow.' })),
  flow: Type.Optional(
    Type.Array(SkillBranch, { description: 'How the user works, step by step, in display order.' }),
  ),
  scenes: Type.Optional(
    Type.Array(Type.Object({ name: Str, skills: Type.Array(Str), note: Type.Optional(Str) }), {
      description: 'Kinds of work and the skills for each, in display order.',
    }),
  ),
}
const SkillWorkflowRow = Type.Object({
  id: Str,
  name: Str,
  own: Type.Boolean({ description: 'Yours, not one that comes with sideby.' }),
  skills: Type.Integer({ description: 'How many skills it holds here.' }),
})
const ManualBy = Type.Union([Type.Literal('own'), Type.Literal('user')], {
  description:
    'ADR-0143: only the user calls it: its SKILL.md says so (`own`, which wins), or config `manualSkills` does (`user`).',
})
const PendingDecision = Type.Object({
  id: Str,
  at: Type.String({ description: 'When it was kept; ISO.' }),
  kind: Type.Union([Type.Literal('question'), Type.Literal('permission'), Type.Literal('deferred')], {
    description:
      'question: the ask tool was refused; permission: a permission request Claude Code was about to show was refused; deferred: kept with `sideby unattended defer`.',
  }),
  family: Str,
  account: Type.Optional(Type.String({ description: 'The account the session ran as.' })),
  sessionId: Type.Optional(Str),
  cwd: Type.Optional(Str),
  agentId: Type.Optional(Type.String({ description: 'The subagent a permission request came from.' })),
  agentType: Type.Optional(Type.String({ description: 'Its type, such as `general-purpose`.' })),
  text: Type.String({
    description:
      'The question and its options, the tool and what it was to do, or the deferred text; at most 4000 characters.',
  }),
  waited: Type.Optional(
    Type.Integer({
      minimum: 1,
      description:
        'Minutes the question or permission prompt was on screen with nobody answering before the session went on without an answer (Answer Wait, ADR-0077). Absent when it was never shown.',
    }),
  ),
  doneAt: Type.Optional(Type.String({ description: 'When it was marked done; ISO.' })),
  seenAt: Type.Optional(
    Type.String({
      description:
        'When the user marked it seen as an urgent one (ADR-0125); ISO. It stays open and no longer counts in the urgent badge.',
    }),
  ),
  attachTo: Type.Optional(
    Type.String({
      description:
        'Only on a `deferred` one: the open Pending Decision of the same session, kept within the 15 minutes before it, that it most likely belongs to (ADR-0126). Display only; that record is not changed.',
    }),
  ),
})

const UrgentCategory = Type.Union(
  [
    Type.Literal('production'),
    Type.Literal('payment'),
    Type.Literal('deploy'),
    Type.Literal('send'),
    Type.Literal('merge'),
    Type.Literal('delete'),
  ],
  {
    description:
      'What an urgent Pending Decision waits for the user to allow (ADR-0125): a production change, a payment, a deploy or release, a message to send, a push or merge into a shared branch, or a delete. New values may be added.',
  },
)

const PendingRow = Type.Intersect([
  PendingDecision,
  Type.Object({
    project: Type.String({
      description:
        'The Project: the git repository of its folder (a worktree counts as its main repository; a folder that is gone counts as the repository of the nearest folder still there), else the folder itself; "" when it has no folder.',
    }),
    projectName: Type.String({
      description: 'The Project\'s short name, as Session History shows it; "" when it has no folder.',
    }),
    state: Type.Union([Type.Literal('open'), Type.Literal('replied'), Type.Literal('done')], {
      description:
        'done: marked done; replied: not marked, and the user typed in its session after it was kept (that does not tell whether it was finished); open: not marked, and nothing typed after it.',
    }),
    repliedAt: Type.Optional(
      Type.String({ description: 'With `replied`: when the user first typed in the session after it; ISO.' }),
    ),
    replyCheck: Type.Optional(
      Type.Union([Type.Literal('no-record'), Type.Literal('unsupported')], {
        description:
          'Why sideby could not tell whether the user typed in the session afterwards: its session record is gone, or sideby reads no session records of this Family. Only on an open one with a session id.',
      }),
    ),
    urgent: Type.Optional(UrgentCategory),
    card: Type.Optional(
      Type.String({
        description:
          'The id of the first record of the card this open one shares with other listed open ones (ADR-0126): the same session, each kept within 15 minutes of the one before, or linked by `attachTo`. Display only, worked out when listed; absent on one alone and on a done one.',
      }),
    ),
  }),
])

const PendingProject = Type.Object({
  project: Type.String({ description: 'The Project, as in each row; "" for those without a folder.' }),
  projectName: Type.String({ description: 'Its short name; "" for those without a folder.' }),
  open: Type.Integer({ description: 'Open ones nobody typed after.' }),
  replied: Type.Integer({ description: 'Open ones the user typed in their session after.' }),
  done: Type.Integer({ description: 'Done ones (only with --all).' }),
})

const hotkeyProps = {
  keys: Type.String({
    description: 'As config `menubar.hotkey` holds it, or the default: `opt+x`, `off`.',
  }),
  label: Type.String({ description: 'As macOS writes it, such as `⌥⌘S`; empty when off.' }),
  enabled: Type.Boolean(),
  isDefault: Type.Boolean(),
  registered: Type.Union([Type.Boolean(), Type.Null()], {
    description:
      'Whether the menu bar item could register it: false means another app or macOS holds it; null when it has not said yet or it is off.',
  }),
  problem: Type.Optional(
    Type.Object(
      { code: Str, message: Str },
      { description: 'A value config allows but a new choice would be refused for; it still works.' },
    ),
  ),
}
const MenubarHotkeyView = Type.Object(hotkeyProps)
const sortProps = {
  sort: Type.String({
    enum: ['order', 'room'],
    description:
      '`order`: pinned accounts, then the recommended one, then Display Order. `room`: pinned accounts, then the rest by available quota as `sideby next` ranks them.',
  }),
  isDefault: Type.Boolean({ description: 'True for `order`, the default.' }),
}

const loginItem = (current: string) =>
  Type.Object({
    schemaVersion: Version,
    supported: Type.Boolean({
      description: 'False on a system sideby cannot start at login yet; `reason` says so.',
    }),
    reason: Type.Optional(Str),
    state: Type.Union(
      ['off', 'on', 'stale', 'foreign'].map((k) => Type.Literal(k)),
      {
        description:
          '`stale`: the Node or sideby it starts no longer exists; `foreign`: a file at that path that sideby did not write.',
      },
    ),
    path: Str,
    mechanism: Type.Optional(
      Type.Union(
        ['launchd', 'xdg', 'wsl-startup'].map((k) => Type.Literal(k)),
        {
          description:
            'How it starts at login: a LaunchAgent (macOS), an XDG autostart entry (Linux desktop sessions), or a script in the Windows Startup folder (WSL). Absent when unsupported.',
        },
      ),
    ),
    programArguments: Type.Optional(Type.Array(Str)),
    current: Type.Boolean({ description: current }),
    missing: Type.Optional(Type.Array(Str)),
    action: Type.Optional(Type.Union([Type.Literal('on'), Type.Literal('off')])),
    changed: Type.Optional(Type.Boolean()),
    applied: Type.Optional(Type.Boolean()),
    content: Type.Optional(Type.String({ description: 'The file `on` writes.' })),
    commands: Type.Optional(Type.Array(Type.Array(Str))),
    loaded: Type.Optional(
      Type.Boolean({
        description:
          'After a change: launchd took it now. In a status of the menu bar item: launchd holds it now; false means it is on but not running until `sideby menubar on` or the next login.',
      }),
    ),
    note: Type.Optional(Str),
    hotkey: Type.Optional(MenubarHotkeyView),
    sort: Type.Optional(
      Type.String({
        enum: ['order', 'room'],
        description:
          "How the menu bar item lists each tool's accounts (config `menubar.sort`): `order` (default) or `room`, by available quota.",
      }),
    ),
    icon: Type.Optional(
      Type.Object(
        {
          visible: Type.Union([Type.Boolean(), Type.Null()], {
            description:
              'Whether macOS shows the menu bar icon right now: false when it sits behind « (the menu bar is full) or is covered; null when the item has not said in the last 15 minutes.',
          }),
        },
        { description: 'Only while the menu bar item is on.' },
      ),
    ),
  })

const Choice = Type.Object({ model: Type.Optional(Str), effort: Type.Optional(Str) })
const Shown = Type.Object({
  value: Str,
  from: Type.Union([Type.Literal('sideby'), Type.Literal('host'), Type.Literal('last')]),
})
const AppPlatform = Type.Union([Type.Literal('darwin'), Type.Literal('linux')])

const Account = Type.Object({
  family: Str,
  name: Str,
  ref: Str,
  dir: Str,
  isMain: Type.Boolean(),
  kind: Kind,
  secretFile: Type.Optional(Str),
})

const LoginProblemSchema = Type.Object(
  {
    kind: Type.Literal('expired'),
    since: Type.Optional(Str),
    message: Str,
    signedInAt: Type.Optional(
      Type.String({
        description:
          'When a sign-in sideby started finished after `since`, with nothing confirming it yet: the Panel says the sign-in finished and waits for confirmation.',
      }),
    ),
  },
  {
    description:
      "An Expired Login (ADR-0071): the account is signed in (`login` stays `logged-in`) but its host has reported that the login expired, with no later successful turn or quota answer. `since` is when the host reported it, `message` is sideby's own sentence. Absent when the login is not known to be expired; only Claude Code accounts are checked for now.",
  },
)

const AccountStatus = Type.Intersect([
  Account,
  Type.Object({
    familyTitle: Str,
    hostInstalled: Type.Boolean(),
    login: Type.Union([
      Type.Literal('logged-in'),
      Type.Literal('logged-out'),
      Type.Literal('unknown'),
      Type.Literal('not-needed'),
    ]),
    loginProblem: Type.Optional(LoginProblemSchema),
    model: Type.Optional(Str),
    identity: Type.Optional(
      Type.Object(
        { email: Type.Optional(Str), org: Type.Optional(Str) },
        {
          description:
            "Who the account is signed in as, from the host's login file: identity fields only, never a token (ADR-0003).",
        },
      ),
    ),
    sameLogin: Type.Optional(
      Type.Array(Str, {
        description:
          'The other accounts signed in as the same login (same family, email and organization), which share one quota (spec §3.21). Absent when there are none.',
      }),
    ),
    pinned: Type.Optional(
      Type.Literal(true, {
        description:
          'Pinned to the top of its family in the Panel and `sideby list` (spec §3.25). Display only; absent when not pinned.',
      }),
    ),
    hidden: Type.Optional(
      Type.Literal(true, {
        description:
          'Hidden from the Panel, the menu bar and the text of `sideby list` (spec §3.25). Display only; set by `sideby list`, absent when shown.',
      }),
    ),
    disabled: Type.Optional(
      Type.Literal(true, {
        description:
          'Paused from quota checks, picks, handoffs and launches (ADR-0095). Absent when enabled.',
      }),
    ),
    problems: Type.Optional(Type.Array(Str)),
    desktopApp: Type.Optional(
      Type.Object(
        { app: Str, installed: Type.Boolean(), running: Type.Boolean() },
        {
          description:
            "The family's desktop app for this account (macOS, subscription accounts of claude and codex): whether it is installed and whether this account's own window runs now. Open it with `sideby desktop <account>`.",
        },
      ),
    ),
  }),
])

const FamilyInfo = Type.Object({
  id: Str,
  title: Str,
  bin: Str,
  installUrl: Str,
  installCommand: Type.Optional(Str),
  installed: Type.Boolean(),
  brokenBin: Type.Optional(Str),
  plugin: Str,
  tuning: Type.Boolean(),
  settingsFile: Type.Optional(
    Type.String({
      description: "The Host's settings file `sideby edit` opens, relative to the account directory.",
    }),
  ),
  noApi: Type.Optional(
    Type.Literal(true, {
      description: 'The Family does not support proxy.env API key accounts (ADR-0090).',
    }),
  ),
  noHandoff: Type.Optional(
    Type.Literal(true, {
      description: 'The Family does not rank Accounts by Quota in Handoff or Pick Commands (ADR-0090).',
    }),
  ),
  pickGroup: Type.Optional(
    Type.String({
      description:
        'Primary model-group quota window ranked for this Family when its Quota has only per-group windows (ADR-0091).',
    }),
  ),
  defaultArgs: Type.Optional(
    Type.Array(Str, {
      description:
        'Default Host arguments configured for this Family (`families.<id>.args`, ADR-0097); absent when empty.',
    }),
  ),
  mainOnly: Type.Optional(
    Type.Literal(true, {
      description:
        'The Host keeps one sign-in per computer, so sideby knows only its Main Account and refuses to create others (ADR-0047).',
    }),
  ),
  layout: Type.Optional(
    Type.Object(
      { main: Str, account: Type.Optional(Str) },
      {
        description:
          'Relative to HOME, for example `.claude` and `.claude-<name>`. A Main-only Family has no `account`.',
      },
    ),
  ),
  hidden: Type.Optional(
    Type.Literal(true, {
      description:
        'Hidden from the Panel, the menu bar and the text of `sideby list` (spec §3.25). Display only; set by `sideby list`, absent when shown.',
    }),
  ),
  disabled: Type.Optional(
    Type.Literal(true, {
      description: 'Paused from quota checks, picks, handoffs and launches (ADR-0095). Absent when enabled.',
    }),
  ),
})

const ShareModeSchema = Type.Union(
  ['link', 'copy', 'link-or-copy', 'link-or-local', 'local', 'local-if-api', 'info', 'json-key'].map((m) =>
    Type.Literal(m),
  ),
)

const FamilyDetail = Type.Intersect([
  FamilyInfo,
  Type.Object({
    layout: Type.Object(
      { main: Str, account: Type.Optional(Str) },
      {
        description:
          'Relative to HOME, for example `.claude` and `.claude-<name>`. A Main-only Family has no `account`.',
      },
    ),
    selectVar: Type.Optional(
      Type.String({
        description:
          'Environment variable that selects a non-main Account directory. Left out for a Main-only Family or a Family using selectArgs.',
      }),
    ),
    selectArgs: Type.Optional(
      Type.Literal(true, {
        description:
          'The Family selects non-main Accounts with Host arguments instead of selectVar (ADR-0090).',
      }),
    ),
    login: Type.Object({
      args: Type.Union([Type.Array(Str), Type.Null()], {
        description: "Arguments of the Host's sign-in command; null when sign-in happens inside the Host.",
      }),
      hint: Str,
    }),
    quota: Type.Boolean(),
    usage: Type.Boolean(),
    quotaSetup: Type.Boolean({ description: 'Quota needs `sideby quota setup <family>` once.' }),
    shared: Type.Array(
      Type.Object({
        path: Str,
        mode: ShareModeSchema,
        key: Type.Optional(Str),
        mainPath: Type.Optional(Str),
        credential: Type.Optional(Type.Boolean()),
        noSymlink: Type.Optional(Type.Boolean()),
        source: Type.Union([Type.Literal('family'), Type.Literal('config')]),
        meaning: Type.String({
          description: 'What the item looks like in each Account, in one fixed sentence.',
        }),
      }),
    ),
  }),
])

const PluginError = Type.Object({ where: Str, message: Str })

const FindingParams = Type.Record(Type.String(), Type.Union([Type.String(), Type.Number()]), {
  description:
    'Names and counts the Panel puts into its own translated sentence for `code`; `form` picks a variant of it. The `message` says the same in English.',
})

const Finding = Type.Object({
  level: Level,
  account: Str,
  item: Str,
  code: Str,
  message: Str,
  hint: Type.Optional(Str),
  params: Type.Optional(FindingParams),
  source: Str,
  fixable: Type.Boolean(),
})

const QuotaWindow = Type.Object({
  label: Str,
  name: Type.Optional(
    Type.String({
      description:
        'The group of models this limit covers, when it covers only some (spec §3.26); it does not count toward Quota Pressure.',
    }),
  ),
  windowMinutes: Type.Number(),
  usedPercent: Type.Number(),
  resetsAt: Str,
  observedAt: Type.Optional(
    Type.String({
      description:
        "When this window was read, when that is not the quota's `observedAt` (a newer reading did not cover it); left out, it is as old as the quota.",
    }),
  ),
  source: Type.Optional(
    Type.String({ description: "Where this window was read from, when that is not the quota's `source`." }),
  ),
})

const LimitResets = Type.Object(
  {
    available: Type.Number({ description: 'How many the account can use now; 0 when its Host says none.' }),
    observedAt: Type.String({ description: 'When the count was read.' }),
    nextExpiresAt: Type.Optional(
      Type.String({
        description: 'When the next one to expire does; left out when that is not known for all of them.',
      }),
    ),
  },
  {
    description:
      "The Limit Resets the account holds: one-time credits from the vendor that restore quota before a window's own reset time (ADR-0072). Only from a Host that tells the count (Codex); left out when the Host cannot tell, which never means zero.",
  },
)

const Quota = Type.Union([
  Type.Object({
    status: Type.Literal('ok'),
    windows: Type.Array(QuotaWindow),
    observedAt: Str,
    source: Str,
    plan: Type.Optional(Str),
    limitResets: Type.Optional(LimitResets),
    from: Type.Optional(
      Type.String({
        description:
          'The account this reading was taken from, when it is another account of the same login (spec §3.21); observedAt is its time.',
      }),
    ),
    fetched: Type.Optional(
      Type.Boolean({
        description: 'This reading is the kept answer of a quota check that costs a request (spec §3.26).',
      }),
    ),
    fetchError: Type.Optional(
      Type.String({ description: 'Why the latest quota check failed, while this older reading is shown.' }),
    ),
  }),
  Type.Object({
    status: Type.Literal('unavailable'),
    reason: Type.String({
      description: 'not-enabled, no-session, unrecognized, no-source, api-account or fetch-failed.',
    }),
    detail: Type.Optional(Str),
  }),
])

const TuningModel = Type.Object({
  model: Str,
  calls: Type.Number(),
  contextWindow: Type.Number(),
  configured: Type.Union([Type.Number(), Type.Null()], {
    description: 'Configured threshold in tokens; null is the Host default.',
  }),
  effective: Type.Union([Type.Number(), Type.Null()]),
  compactions: Type.Object({
    total: Type.Number({
      description: 'All compactions, including those whose trigger the Host does not record.',
    }),
    auto: Type.Number(),
    manual: Type.Number(),
    idle: Type.Number({
      description:
        'Automatic compactions Claude Code did after the conversation sat idle; the size setting does not control them.',
    }),
    preTokensP50: Type.Union([Type.Number(), Type.Null()]),
    preTokensMax: Type.Union([Type.Number(), Type.Null()]),
  }),
  suggestion: Type.Union(
    [
      Type.Object({
        threshold: Type.Number(),
        savedPercent: Type.Union([Type.Number(), Type.Null()]),
        savedWeighted: Type.Union([Type.Number(), Type.Null()]),
      }),
      Type.Null(),
    ],
    { description: 'The estimated cheapest threshold; null when `reason` says why there is none.' },
  ),
  reason: Type.Union([
    Type.Literal('suggested'),
    Type.Literal('already-best'),
    Type.Literal('insufficient-calls'),
    Type.Literal('no-compactions'),
    Type.Literal('no-optimum'),
    Type.Literal('unknown-model'),
    Type.Literal('observe-only'),
  ]),
})

const Tuning = Type.Union([
  Type.Object({
    status: Type.Literal('ok'),
    days: Type.Number(),
    estimate: Type.Literal(true),
    models: Type.Array(TuningModel),
  }),
  Type.Object({ status: Type.Literal('unavailable'), reason: Str, detail: Type.Optional(Str) }),
])

const Usage = Type.Union([
  Type.Object({
    status: Type.Literal('ok'),
    days: Type.Number(),
    sessions: Type.Number(),
    inputTokens: Type.Number(),
    outputTokens: Type.Number(),
    cacheReadTokens: Type.Number(),
    cacheWriteTokens: Type.Number(),
    totalTokens: Type.Number(),
    daily: Type.Optional(
      Type.Array(Type.Object({ date: Str, totalTokens: Type.Number() }), {
        description: 'Tokens per local day (YYYY-MM-DD), oldest first, days without records as 0.',
      }),
    ),
    lastActivityAt: Type.Optional(Str),
    lastModel: Type.Optional(Str),
    lastEffort: Type.Optional(Str),
  }),
  Type.Object({ status: Type.Literal('unavailable'), reason: Str, detail: Type.Optional(Str) }),
])

const QuotaSetupPlan = Type.Object({
  status: Type.Union([Type.Literal('enabled'), Type.Literal('ready'), Type.Literal('blocked')]),
  file: Str,
  diff: Str,
  message: Str,
  upgrade: Type.Optional(
    Type.Boolean({
      description:
        'With `ready`: the setup is already on and only an addition from a newer sideby is missing (Claude: `statusLine.refreshInterval`).',
    }),
  ),
})

const ShellInitFiles = Type.Array(
  Type.Object({
    shell: Type.Union([Type.Literal('zsh'), Type.Literal('bash')]),
    path: Str,
    ok: Type.Boolean(),
    action: Type.Optional(Type.Union([Type.Literal('written'), Type.Literal('unchanged')])),
    message: Type.Optional(Str),
  }),
  { description: 'One entry per config `shellInitFile`, rewritten after the change.' },
)

const AppProfile = Type.Object(
  {
    ref: Type.String({ description: "`grok-bot:<name>`; `grok-bot:main` is the app's own default data." }),
    app: Type.String({ description: 'The app, for example `Grok Bot`.' }),
    name: Str,
    isMain: Type.Boolean(),
    appData: Type.Optional(
      Type.String({
        description: "This window's data folder; absent for the main one, which uses the app's default.",
      }),
    ),
    installed: Type.Boolean(),
    running: Type.Boolean({ description: "This window's own instance runs now." }),
    signedIn: Type.Optional(
      Type.Boolean({
        description:
          'What the app last wrote about its sign-in (it keeps the last value after the app quits); absent when unknown. Which account is signed in is not known.',
      }),
    ),
  },
  {
    description:
      'A window of a desktop app that signs in apart from every account (Grok Bot, ADR-0019). Open or create one with `sideby desktop grok-bot:<name>`.',
  },
)

const Notice = Type.Object(
  {
    update: Type.Optional(
      Type.Object({
        current: Str,
        latest: Str,
        command: Type.String({
          description: 'Run it after the user agrees: it shows the plan and exits 10; then --yes.',
        }),
        message: Str,
      }),
    ),
    skill: Type.Optional(
      Type.Object({
        installed: Type.Union([Str, Type.Null()], {
          description: "The skill's version; null when it has none.",
        }),
        current: Str,
        command: Type.String({
          description:
            '`sideby update`, which updates the skill with sideby: run it after the user agrees; it shows the plan and exits 10, then --yes.',
        }),
        message: Str,
      }),
    ),
  },
  { description: 'Not the answer to the task: mention it briefly afterwards and offer to update.' },
)

const Display = Type.Object({
  families: Type.Optional(Type.Array(Str)),
  accounts: Type.Optional(Type.Record(Str, Type.Array(Str))),
  pinned: Type.Optional(Type.Record(Str, Type.Array(Str))),
  hiddenFamilies: Type.Optional(Type.Array(Str)),
  hidden: Type.Optional(Type.Record(Str, Type.Array(Str))),
})
const PinResult = Type.Object({
  schemaVersion: Version,
  ref: Str,
  pinned: Type.Boolean(),
  changed: Type.Boolean(),
  message: Str,
  display: Display,
})
const HideResult = Type.Object({
  schemaVersion: Version,
  target: Type.String({ description: 'The Family id or account ref that was hidden or shown again.' }),
  kind: Type.Union([Type.Literal('family'), Type.Literal('account')]),
  hidden: Type.Boolean(),
  changed: Type.Boolean(),
  message: Str,
  display: Display,
})
const DisabledState = Type.Object({
  families: Type.Optional(Type.Array(Str)),
  accounts: Type.Optional(Type.Record(Str, Type.Array(Str))),
  keep: Type.Optional(Type.Record(Str, Type.Array(Str))),
})
const DisableResult = Type.Object({
  schemaVersion: Version,
  target: Type.Optional(
    Type.String({ description: 'The Family id or account ref that was disabled or enabled.' }),
  ),
  kind: Type.Optional(Type.Union([Type.Literal('family'), Type.Literal('account')])),
  disabled: Type.Optional(Type.Boolean()),
  changed: Type.Optional(Type.Boolean()),
  kept: Type.Optional(Type.Array(Str)),
  message: Type.Optional(Str),
  config: DisabledState,
})
const Skipped = Type.Optional(Type.Array(Type.Object({ ref: Str, reason: Str })))
const HandoffSettingsOut = HandoffSettingsSchema
const Takeover = Type.Array(
  Type.Object({
    ref: Str,
    family: Str,
    starts: Type.Array(Type.Union([Type.Literal('quota'), Type.Literal('limit')])),
    decision: Type.Union([
      Type.Object({ kind: Type.Literal('pick'), ref: Str, skipped: Skipped }),
      Type.Object({ kind: Type.Literal('wait'), until: Str }),
      Type.Object({
        kind: Type.Literal('none'),
        reason: Str,
        earliestReset: Type.Optional(Type.Object({ ref: Str, at: Str })),
        skipped: Skipped,
      }),
    ]),
  }),
)
const Overview = Type.Object({
  settings: HandoffSettingsOut,
  takeover: Takeover,
  recent: Type.Array(
    Type.Object({
      from: Str,
      to: Str,
      at: Str,
      trigger: Type.Union([
        Type.Literal('threshold'),
        Type.Literal('limit'),
        Type.Literal('login'),
        Type.Literal('manual'),
        Type.Null(),
      ]),
      briefSource: Type.Union([
        Type.Literal('agent'),
        Type.Literal('sideby'),
        Type.Literal('user'),
        Type.Null(),
      ]),
    }),
  ),
})

const MenubarLevel = Type.Union(['ok', 'warn', 'fail', 'none'].map((k) => Type.Literal(k)))
const MenubarBar = Type.Union([
  Type.Object({
    label: Str,
    percent: Type.Number(),
    level: MenubarLevel,
    passed: Type.Optional(
      Type.Literal(true, {
        description:
          'The window is past its reset time and no newer reading has come: drawn grey with `–`, its level `none`.',
      }),
    ),
  }),
  Type.Null(),
])
const ResetParts = {
  resetLabel: Type.String({
    description:
      'The window of `reset` as the column headers name it (`5h`, `7d`); empty when the cell names none.',
  }),
  resetTime: Type.String({
    description:
      'When it resets (`in 4h 20m`, `tomorrow 4:59 PM`, `Wed 4:59 PM`, `Nov 11, 4:59 PM`), or what the cell says instead: every window is past its reset, refreshing, or refresh failed.',
  }),
}
const MenubarUnattended = Type.Object(
  {
    state: Type.Union([Type.Literal('asking'), Type.Literal('paused'), Type.Literal('unattended')]),
    headline: Str,
    detail: Str,
    checkedAt: Str,
    action: Type.Optional(
      Type.Object({
        kind: Type.Union([
          Type.Literal('on-4h'),
          Type.Literal('pause'),
          Type.Literal('resume'),
          Type.Literal('off'),
        ]),
        label: Str,
      }),
    ),
    pendingCount: Type.Integer({ minimum: 0 }),
    pendingPartial: Type.Optional(Type.Boolean()),
    pendingLabel: Type.Optional(Str),
    urgentCount: Type.Optional(
      Type.Integer({
        minimum: 0,
        description:
          'Urgent Pending Decisions (ADR-0125), from the Pending Summary, the number the Panel shows; absent while there is no summary yet.',
      }),
    ),
    urgentUnseen: Type.Optional(
      Type.Integer({ minimum: 0, description: 'Of those, the ones not marked seen.' }),
    ),
  },
  { description: 'Unattended Mode summary shown at the bottom of the Menu Bar item (ADR-0094).' },
)
const MenubarRow = Type.Object({
  ref: Str,
  label: Str,
  detail: Type.String({ description: 'The whole row as one line of text.' }),
  level: MenubarLevel,
  recommended: Type.Boolean({ description: 'The account `sideby next` would pick in this Family.' }),
  observedAt: Type.Union([Str, Type.Null()], { description: 'When the quota was observed, not checked.' }),
  stale: Type.Boolean({
    description: 'The quota is old, undated, or its last query failed; true when any window of the row is.',
  }),
  barsStale: Type.Optional(
    Type.Boolean({
      description:
        "Whether the account's own bars are old, when that differs from `stale` (a model group under them was read at another time); left out, `stale` stands for them.",
    }),
  ),
  tip: Type.String({
    description:
      "Hover text: when the numbers were read, each window's use and reset, and what a click does.",
  }),
  bars: Type.Union([Type.Tuple([MenubarBar, MenubarBar]), Type.Null()], {
    description:
      'The shorter window, then the longer one; a single window fills the second. Null without quota.',
  }),
  groups: Type.Union(
    [
      Type.Array(
        Type.Object({
          label: Str,
          bars: Type.Union([Type.Tuple([MenubarBar, MenubarBar]), Type.Null()]),
          reset: Str,
          ...ResetParts,
          tip: Str,
          stale: Type.Optional(
            Type.Boolean({
              description:
                "This group's numbers are old by their own read time; left out, the row's `stale` stands for it.",
            }),
          ),
        }),
      ),
      Type.Null(),
    ],
    {
      description:
        "A Host whose every limit covers one model group: a line per group under the account, each with its own bars; the account's `bars` are then null.",
    },
  ),
  reset: Type.String({
    description:
      'Which window resets and when, such as `7d · tomorrow 4:59 PM`: the window closest to its own red level (85% for 5 hours, 95% for longer windows); `resetLabel` and `resetTime` joined. Empty when nothing is used.',
  }),
  ...ResetParts,
  refreshing: Type.Optional(
    Type.Literal(true, {
      description:
        'A manual refresh is asking the Host for this account and has no answer yet (`--refreshing-since`).',
    }),
  ),
  refreshFailed: Type.Optional(
    Type.Literal(true, {
      description: 'This refresh asked the Host for this account and the answer failed.',
    }),
  ),
  checkFailed: Type.Optional(
    Type.Literal(true, {
      description: 'The last check of this account failed; `tip` says why and what to do.',
    }),
  ),
  note: Type.String({
    description: 'A no-quota explanation, or an old-reading warning beside the bars.',
  }),
  limitResets: Type.Optional(
    Type.String({
      description:
        'The Limit Resets the account holds, in words (`1 reset available`); left out for none or when the Host cannot tell.',
    }),
  ),
  useReset: Type.Optional(
    Type.Object(
      {
        title: Type.String({ description: 'The words of the line, such as `Use a reset…`.' }),
        tip: Type.String({ description: 'Its hover text: which page a click opens.' }),
      },
      {
        description:
          "A line under the account that leads to using a Limit Reset; a click runs `sideby menubar reset <account>`, which opens the Panel on that account's confirmation or the vendor's page and never uses one. Left out when nothing is offered.",
      },
    ),
  ),
  age: Type.Optional(
    Type.String({
      description:
        "How old the numbers are, in words (`read 25m ago`), once older than the Family's check interval or old; left out while they are current.",
    }),
  ),
})

const MessageReceipt = Type.Object({
  id: Type.String({
    description: 'Short id, also in the delivered text, so the target record shows when it was read.',
  }),
  to: Type.String({ description: "The target session's Session Label." }),
  toSessionId: Str,
  toAccount: Type.String({ description: 'The account ref that holds the target session.' }),
  from: Type.Optional(
    Type.String({ description: 'The Session Label of the session that sent it, when sideby could tell.' }),
  ),
  status: Type.Union(
    ['stored', 'delivered', 'read', 'paste-needed', 'unknown'].map((k) => Type.Literal(k)),
    {
      description:
        "stored: kept as a file only; delivered: the host's own channel took it; read: it shows in the target's record; paste-needed: the user pastes pasteText into the target; unknown: the channel was given it but never confirmed it (ADR-0065), so it may still arrive: check the target before sending or pasting again. unknown becomes read when the id shows in the target's record and never changes by itself otherwise.",
    },
  ),
  file: Type.String({ description: "The Message file (mode 600) in sideby's state folder." }),
  attachments: Type.Array(Str, { description: 'Screenshots copied next to the Message file.' }),
  pasteText: Type.String({ description: 'One line that tells the target AI to read the Message file.' }),
  note: Type.Optional(
    Type.String({
      description:
        'Why a paste is needed, that the target must approve it (bypass mode), or why the delivery could not be confirmed.',
    }),
  ),
  needsApproval: Type.Optional(
    Type.Boolean({
      description:
        'true while a delivered Message waits for the user to approve it in the target terminal (ADR-0045); dropped once it is read, and after 6 minutes unread the status becomes paste-needed.',
    }),
  ),
  sentAt: Str,
  handedOverFrom: Type.Optional(
    Type.String({
      description:
        'The session id that was named, when an Auto Handoff chain led from it to this target (ADR-0057).',
    }),
  ),
})

const IndexState = Type.Union(
  ['building', 'ready', 'off', 'unavailable'].map((k) => Type.Literal(k)),
  {
    description:
      '`building`: the History Index is still reading files (what is built answers already); `off`: config `history.index` is false or the index file could not be opened, so only titles and folders are searched; `unavailable`: this Node has no `node:sqlite`.',
  },
)
const IndexProgressCount = Type.Object(
  { done: Type.Integer(), total: Type.Integer() },
  { description: 'Files read in the current build of the History Index, and how many it has to read.' },
)
const HistorySource = Type.Object(
  {
    account: Str,
    accountLabel: Str,
    family: Str,
    sessions: Type.Integer({ description: 'Sessions stored for the account.' }),
    files: Type.Integer({ description: 'Session record files found.' }),
    failed: Type.Integer({ description: 'Record files that could not be read.' }),
    note: Type.Optional(
      Type.String({ description: 'Why the account has no sessions or could not be listed, in plain words.' }),
    ),
    reason: Type.Optional(
      Type.Union(
        [
          Type.Literal('empty'),
          Type.Literal('no-conversation'),
          Type.Literal('unreadable'),
          Type.Literal('unsupported'),
        ],
        {
          description:
            '`note` as a code: no record files, records without a conversation, a folder that could not be read, or a tool sideby reads no history for.',
        },
      ),
    ),
  },
  { description: 'How many sessions sideby read from one account.' },
)
const HistorySession = Type.Object({
  account: Type.String({ description: 'The Account ref, for example `claude:work`.' }),
  accountLabel: Type.String({ description: "The account's short command when it has one, else its ref." }),
  family: Str,
  sessionId: Type.String({ description: "The host's own session id." }),
  title: Type.String({
    description:
      "The Session Title: the name the user gave it, else the host's title, else the first prompt; may be empty.",
  }),
  titleFrom: Type.Union(['user', 'host', 'prompt', 'none'].map((k) => Type.Literal(k))),
  project: Type.String({
    description:
      'The Project: the git repository root of the working directory (worktrees folded in), else the folder.',
  }),
  projectName: Type.String({
    description: 'Its folder name, with the parent folder when two Projects share one.',
  }),
  cwd: Type.String({ description: 'The working directory the session ran in; may be empty.' }),
  cwdGone: Type.Optional(Type.Boolean({ description: 'True when that folder no longer exists.' })),
  branch: Type.Optional(Str),
  model: Type.Optional(Str),
  startedAt: Type.String({ description: 'ISO time; empty when the record gives none.' }),
  updatedAt: Type.String({ description: 'Last activity, ISO time; empty when the record gives none.' }),
  closedAt: Type.Optional(
    Type.String({
      description:
        'With --closed: when it was closed, ISO time; left out when sideby did not see it end (it is then placed by `updatedAt`).',
    }),
  ),
  botChat: Type.Optional(
    Type.Literal(true, {
      description:
        'It ran as a chat of an Orca bot, and `sideby history open` opens that same chat again (ADR-0175).',
    }),
  ),
  messages: Type.Integer({ description: 'Prompts plus replies.' }),
  script: Type.Boolean({ description: 'A Script Session: started by a script, an SDK or another agent.' }),
  parent: Type.Optional(
    Type.String({ description: 'For a subagent session: the session id that started it.' }),
  ),
  children: Type.Integer({ description: 'Subagent sessions it started.' }),
  preview: Type.Optional(
    Type.String({
      description: 'The first prompt on one line (at most 240 characters), when it says more than the title.',
    }),
  ),
  snippet: Type.Optional(
    Type.String({ description: 'Where the words matched, about 40 characters each side.' }),
  ),
  foundIn: Type.Optional(
    Type.Literal('tools', { description: '`tools` when the words matched only its tool output (--tools).' }),
  ),
  live: Type.Boolean({ description: 'True while the session is running.' }),
  transcript: Type.String({ description: "Path of the session's record." }),
  resumeCommand: Type.String({ description: 'The command that resumes it in the account that holds it.' }),
  continueCommand: Type.String({
    description:
      '`cd <cwd> && <resumeCommand>` (only the resume command when the folder is gone): continue it where it was.',
  }),
  reference: Type.String({
    description:
      'The Session Reference in English: one sentence that points another AI at the session and its record.',
  }),
  group: Type.Optional(
    Type.String({ description: 'With --group: the key of the group the session is listed under.' }),
  ),
})

const HistoryCategories = Type.Object(
  {
    label: Type.String({
      description: 'What the categories are called on screen; "Category" when the plugin gives none.',
    }),
    from: Type.String({ description: 'The plugin that sorts Projects into them.' }),
  },
  { description: 'Set when a plugin sorts Projects into Project Categories (ADR-0044).' },
)

const SpeedAccount = Type.Object({
  account: Type.String(),
  file: Type.String({ description: "The account's config.toml, with ~ for the home folder." }),
  status: Type.Union(
    [Type.Literal('on'), Type.Literal('off'), Type.Literal('taken'), Type.Literal('blocked')],
    {
      description:
        "on: the speed shows there; off: not yet (setup adds it); taken: the account's own status line is built in, turned off or an inline table, which sideby cannot add the speed to, so it is skipped; blocked: sideby cannot change the file safely (see message).",
    },
  ),
  message: Type.String(),
  kind: Type.Optional(
    Type.Union([Type.Literal('add'), Type.Literal('wrap')], {
      description:
        "add: sideby's own status line block; wrap: the account's own status line command keeps running inside sideby's, which adds the speed under its output (ADR-0110).",
    }),
  ),
  command: Type.Optional(
    Type.String({ description: "wrap: the account's own status line command, which keeps running." }),
  ),
  reason: Type.Optional(
    Type.Union(
      [
        Type.Literal('builtin'),
        Type.Literal('off'),
        Type.Literal('inline'),
        Type.Literal('multiline'),
        Type.Literal('empty'),
      ],
      {
        description:
          'taken: builtin (Grok draws the row itself), off (turned off, or no type = "command"), inline (status_line = { … }), multiline (the command spans lines) or empty (a blank command).',
      },
    ),
  ),
  diff: Type.Optional(Type.String()),
})

const SideReadJson = Type.Union([Type.Literal('whole'), Type.Literal('part')], {
  description: 'Answered from the whole conversation, or from the last part of it.',
})
const SidePinJson = Type.Object(
  {
    account: Str,
    service: Type.String({ description: "The account's own service when it was chosen." }),
    model: Type.Optional(Str),
    effort: Type.Optional(Str),
  },
  { description: 'Who the user chose to answer; without a model, that of the session or the default.' },
)
const SideStepJson = Type.Object(
  {
    id: Str,
    kind: Type.Union([Type.Literal('tool'), Type.Literal('note')]),
    tool: Type.Optional(Str),
    title: Type.String({ description: 'What it does in one line; for a note, the words themselves.' }),
    input: Type.Optional(Type.String({ description: 'What the tool was given, or its beginning.' })),
    result: Type.Optional(Type.String({ description: 'The beginning of what it gave.' })),
    status: Type.Union(
      ['running', 'done', 'failed', 'denied'].map((s) => Type.Literal(s)),
      { description: '`running` in an answer that ended: it did not come to its end.' },
    ),
  },
  {
    description:
      'One thing an answer did, or words it wrote before it went on (ADR-0163); what looks like a key is taken out.',
  },
)
const SideAskJson = Type.Object(
  {
    id: Str,
    kind: Type.Union([Type.Literal('tool'), Type.Literal('question')]),
    tool: Str,
    title: Str,
    input: Type.Optional(Type.String({ description: 'What the tool would be given.' })),
    reason: Type.Optional(Type.String({ description: "The tool's own word for why it asks." })),
    questions: Type.Optional(
      Type.Array(
        Type.Object({
          id: Str,
          question: Str,
          header: Type.Optional(Str),
          multiSelect: Type.Optional(Type.Boolean()),
          options: Type.Array(Type.Object({ id: Str, label: Str, description: Type.Optional(Str) })),
        }),
      ),
    ),
  },
  { description: 'What an answer waits for: a yes of the user, or their answers (ADR-0163).' },
)
const SideTurnJson = Type.Object({
  id: Str,
  question: Str,
  quotes: Type.Optional(Type.Array(Str, { description: 'What the user selected to ask about.' })),
  files: Type.Optional(
    Type.Array(
      Type.Object({ id: Str, name: Str, type: Str, size: Type.Integer({ description: 'Bytes.' }) }),
      { description: 'What the user attached; sideby keeps the files beside the side chat.' },
    ),
  ),
  unseen: Type.Optional(
    Type.Array(Str, { description: 'Attached files that this answer did not see, by name.' }),
  ),
  cut: Type.Optional(
    Type.Array(Str, { description: 'Text files of which this answer saw only the beginning.' }),
  ),
  skills: Type.Optional(
    Type.Array(
      Type.Object({
        name: Str,
        cut: Type.Optional(Type.Literal(true, { description: 'Only the beginning of its text was used.' })),
      }),
      { description: 'The skill the user chose for this question.' },
    ),
  ),
  askedAt: Str,
  account: Type.String({ description: 'The Account that answers.' }),
  accountLabel: Str,
  model: Type.Optional(Str),
  effort: Type.Optional(Str),
  status: Type.Union(['answering', 'done', 'stopped', 'failed'].map((s) => Type.Literal(s))),
  answer: Type.String({
    description:
      'Markdown; what was written so far when not `done`, and empty when it was to come from the whole conversation and did not end.',
  }),
  firstTextMs: Type.Optional(Type.Integer()),
  totalMs: Type.Optional(Type.Integer()),
  waitedMs: Type.Optional(
    Type.Integer({
      description: 'How much of `totalMs` it waited for the user to allow or to say something.',
    }),
  ),
  excerpt: Type.Optional(
    Type.Object(
      {
        entries: Type.Integer(),
        leftOut: Type.Integer(),
        matched: Type.Integer(),
        running: Type.Array(Str, { description: 'Tool calls without a result when the question was asked.' }),
      },
      { description: "What of the session's record it was answered from." },
    ),
  ),
  read: Type.Optional(SideReadJson),
  tools: Type.Optional(
    Type.Boolean({ description: 'This answer may use the tools of the session (ADR-0163).' }),
  ),
  mode: Type.Optional(
    Type.String({ description: 'With `tools`: the permission mode it runs in, such as default or plan.' }),
  ),
  toolsWhy: Type.Optional(
    Type.Literal('folder-gone', { description: 'No tools: the folder of the session is gone.' }),
  ),
  steps: Type.Optional(Type.Array(SideStepJson)),
  stepsLeftOut: Type.Optional(Type.Integer({ description: 'How many of the first steps are not kept.' })),
  ask: Type.Optional(SideAskJson),
  usage: Type.Optional(
    Type.Object({
      inputTokens: Type.Integer(),
      outputTokens: Type.Integer(),
      cachedTokens: Type.Optional(
        Type.Integer({
          description: 'With `read: whole` or `tools`: how many of the input tokens came from the cache.',
        }),
      ),
      cold: Type.Optional(
        Type.Boolean({ description: 'With `tools`: the first request found little in the cache.' }),
      ),
    }),
  ),
  error: Type.Optional(
    Type.Object({
      code: Str,
      message: Type.String({ description: 'Says what to do next.' }),
      command: Type.Optional(Type.String({ description: 'The command that solves it, where one does.' })),
      url: Type.Optional(
        Type.String({ description: 'With `not-installed`: the page that says how to install it.' }),
      ),
      choice: Type.Optional(
        Type.Object(
          {
            account: Str,
            service: Str,
            source: Str,
            model: Str,
            effort: Str,
            // WHY: ADR-0156: a refusal kept by an earlier version has none.
            read: Type.Optional(SideReadJson),
            tools: Type.Optional(Type.Boolean()),
          },
          { description: 'With `cannot-answer`: what would answer now, after it changed.' },
        ),
      ),
      broke: Type.Optional(
        Type.Literal(true, {
          description: 'With `whole-failed`: sideby ended the run because a tool was not refused.',
        }),
      ),
    }),
  ),
  queued: Type.Optional(
    Type.String({
      description: 'Asked from a question kept above the box in the Orca panel: the id it had there.',
    }),
  ),
})
const SideTakenJson = Type.Object({
  at: Str,
  account: Type.Optional(Str),
  accountLabel: Type.Optional(Str),
  sessionId: Type.Optional(Type.String({ description: 'Where its Host names the session to its commands.' })),
})
const SideKeptJson = Type.Object(
  {
    id: Str,
    text: Str,
    turns: Type.Array(Str, { description: 'The questions whose answers it came from.' }),
    savedAt: Str,
    taken: Type.Optional(SideTakenJson),
  },
  { description: 'What the user kept for a session to read (ADR-0155); with `taken` once one has.' },
)
const KeptRev = Type.Integer({
  description:
    'The revision of the conclusion as it is now; `--rev` takes it to replace or delete what was read.',
})
const SideChatJson = Type.Object(
  {
    id: Str,
    session: Type.Object(
      { account: Str, accountLabel: Str, family: Str, sessionId: Str, title: Str },
      { description: 'The session asked about.' },
    ),
    title: Type.String({ description: 'The start of the first question.' }),
    createdAt: Str,
    updatedAt: Str,
    turns: Type.Array(SideTurnJson),
    kept: Type.Optional(SideKeptJson),
    keptRev: Type.Integer({ description: 'Goes up with every change of `kept`; `--rev` takes it.' }),
    asking: Type.Optional(
      Type.Literal(true, { description: 'In a list: its answer waits for the user (ADR-0163).' }),
    ),
  },
  { description: 'A side chat (spec §3.64, ADR-0150).' },
)

export const OUTPUT_SCHEMAS: Record<string, TSchema> = {
  pin: PinResult,
  unpin: PinResult,
  order: Type.Object({
    schemaVersion: Version,
    display: Display,
    families: Type.Array(
      Type.Object({
        family: Str,
        hidden: Type.Boolean(),
        accounts: Type.Array(
          Type.Object({ name: Str, ref: Str, pinned: Type.Boolean(), hidden: Type.Boolean() }),
        ),
      }),
    ),
  }),
  hide: HideResult,
  unhide: HideResult,
  disable: DisableResult,
  enable: DisableResult,
  'quota-check': Type.Object({
    schemaVersion: Version,
    family: Str,
    on: Type.Boolean(),
    changed: Type.Boolean(),
  }),
  'update-auto': Type.Object({ schemaVersion: Version, auto: Type.Boolean(), changed: Type.Boolean() }),
  local: Type.Object(
    {
      schemaVersion: Version,
      running: Type.Union([Type.Literal('local'), Type.Literal('npm'), Type.Null()], {
        description:
          'What the global sideby runs: the Local Build, an npm package, or neither (not an npm global install).',
      }),
      local: Type.Union(
        [Type.Object({ commit: Str, dirty: Type.Boolean(), builtAt: Str, version: Str }), Type.Null()],
        {
          description: 'The newest Local Build, the one `on` switches to; null when `pnpm local` never ran.',
        },
      ),
      kept: Type.Union([Str, Type.Null()], {
        description: 'The npm package version kept aside while a Local Build runs.',
      }),
      to: Type.Optional(Type.Union([Type.Literal('local'), Type.Literal('npm')])),
      switched: Type.Boolean({
        description: 'A switch ran and succeeded; false for status, a preview (exit 10) or a failure.',
      }),
      blocked: Type.Optional(Type.String({ description: 'Why the switch cannot run, with what to do.' })),
      message: Type.Optional(Str),
      restartedPanel: Type.Optional(Type.Boolean()),
      orcaPluginStatus: Type.Optional(
        Type.Union(
          ['updated', 'up-to-date', 'source-moved', 'approval-required', 'failed'].map((s) =>
            Type.Literal(s),
          ),
        ),
      ),
      orcaPluginUpdated: Type.Optional(Type.Boolean()),
      orcaPluginMessage: Type.Optional(Str),
      orcaPluginApprovalCommand: Type.Optional(Str),
      orcaPluginApprovalDetails: Type.Optional(Str),
      skillSynced: Type.Optional(
        Type.Boolean({
          description:
            'Back on npm, `sideby update --skill --yes` brought the sideby skill to that version (true) or failed (false).',
        }),
      ),
    },
    { title: 'sideby local --json' },
  ),
  list: Type.Object(
    {
      schemaVersion: Version,
      families: Type.Array(FamilyInfo),
      accounts: Type.Array(AccountStatus),
      appProfiles: Type.Optional(
        Type.Array(AppProfile, {
          description:
            'Grok Bot windows (macOS, when Grok Bot is installed or has windows), the main one first. Not accounts.',
        }),
      ),
      pluginErrors: Type.Array(PluginError),
    },
    { title: 'sideby list --json' },
  ),
  doctor: Type.Object(
    {
      schemaVersion: Version,
      status: Type.Union([Type.Literal('ok'), Type.Literal('issues')]),
      accounts: Type.Array(
        Type.Object({
          ref: Str,
          family: Str,
          name: Str,
          kind: Kind,
          dir: Str,
          shared: Type.Object({ ok: Type.Number(), total: Type.Number() }),
          backups: Type.Number(),
          findings: Type.Array(Finding),
        }),
      ),
      general: Type.Array(Finding),
      fixes: Type.Array(
        Type.Object({
          account: Str,
          item: Str,
          code: Str,
          ok: Type.Boolean(),
          message: Str,
          params: Type.Optional(FindingParams),
        }),
      ),
    },
    { title: 'sideby doctor --json' },
  ),
  'tune-change': Type.Object(
    {
      schemaVersion: Version,
      account: Str,
      action: Type.Union([Type.Literal('apply'), Type.Literal('undo')]),
      applied: Type.Boolean({ description: 'True once the change was written (or undone).' }),
      plan: Type.Optional(
        Type.Object({
          status: Type.Union([Type.Literal('ready'), Type.Literal('unchanged'), Type.Literal('blocked')]),
          file: Str,
          link: Type.Boolean(),
          affected: Type.Array(Str),
          current: Type.Union([Type.Number(), Type.Null()]),
          next: Type.Union([Type.Number(), Type.Null()]),
          creates: Type.Boolean(),
          overrides: Type.Optional(Type.Array(Type.Object({ model: Str, value: Type.Number() }))),
          reason: Type.Optional(Str),
        }),
      ),
      message: Type.Optional(Str),
    },
    { title: 'sideby tune apply|undo --json' },
  ),
  'remote-control': Type.Object(
    {
      schemaVersion: Version,
      action: Type.Union([
        Type.Literal('status'),
        Type.Literal('on'),
        Type.Literal('off'),
        Type.Literal('undo'),
      ]),
      applied: Type.Optional(Type.Boolean({ description: 'True once the change was written (or undone).' })),
      groups: Type.Optional(
        Type.Array(
          Type.Object({
            file: Str,
            accounts: Type.Array(Str, { description: 'Claude accounts whose settings.json is this file.' }),
            state: Type.Union(
              [
                Type.Literal('on'),
                Type.Literal('default'),
                Type.Literal('off'),
                Type.Literal('missing'),
                Type.Literal('blocked'),
              ],
              {
                description:
                  'on: remoteControlAtStartup is true; default: not set; off: false; missing: no settings.json; blocked: cannot be changed safely (see reason).',
              },
            ),
            reason: Type.Optional(Str),
            undo: Type.Boolean({
              description: 'sideby turned it off here and can put the earlier value back.',
            }),
          }),
          { description: 'For status, every file; for a preview, the files that would change.' },
        ),
      ),
      results: Type.Optional(
        Type.Array(Type.Object({ file: Str, accounts: Type.Array(Str), ok: Type.Boolean(), message: Str })),
      ),
      message: Type.Optional(Str),
    },
    { title: 'sideby remote-control [off|undo] --json' },
  ),
  advisor: Type.Object(
    {
      schemaVersion: Version,
      action: Type.Union([
        Type.Literal('status'),
        Type.Literal('set'),
        Type.Literal('undo'),
        Type.Literal('unlock'),
      ]),
      to: Type.Optional(
        Type.Union(
          [
            Type.Literal('fable'),
            Type.Literal('opus'),
            Type.Literal('sonnet'),
            Type.Literal('off'),
            Type.Literal('on'),
          ],
          { description: 'For set: the model chosen, or off. For unlock: on or off.' },
        ),
      ),
      applied: Type.Optional(Type.Boolean({ description: 'True once the change was written (or undone).' })),
      groups: Type.Optional(
        Type.Array(
          Type.Object({
            file: Str,
            accounts: Type.Array(Str, {
              description: 'Claude subscription accounts whose settings.json is this file.',
            }),
            state: Type.Union(
              [
                Type.Literal('fable'),
                Type.Literal('opus'),
                Type.Literal('sonnet'),
                Type.Literal('other'),
                Type.Literal('off'),
                Type.Literal('missing'),
                Type.Literal('blocked'),
              ],
              {
                description:
                  'fable, opus, sonnet: advisorModel names that model; other: another value (see model); off: not set or empty; missing: no settings.json; blocked: cannot be changed safely (see reason).',
              },
            ),
            model: Type.Optional(Str),
            betasOff: Type.Optional(
              Type.Literal(true, {
                description:
                  "The file's env sets CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS to a true value, which turns off Claude Code's experimental features, the advisor among them. Choosing a model removes it.",
              }),
            ),
            betasValue: Type.Optional(
              Type.String({ description: 'That value as JSON, such as "1"; only with betasOff.' }),
            ),
            apiAccounts: Type.Optional(
              Type.Array(Str, {
                description:
                  'Claude API accounts that use this same file. Where the variable is removed, config claude.apiBetasOff gives it to them at launch instead.',
              }),
            ),
            why: Type.Optional(
              Type.Union([Type.Literal('no-settings'), Type.Literal('broken-link'), Type.Literal('unsafe')]),
            ),
            reason: Type.Optional(Str),
            undo: Type.Boolean({ description: 'sideby changed it here and can put the earlier value back.' }),
            undoApiBetas: Type.Optional(
              Type.Literal(true, {
                description:
                  'With undo: that change turned config claude.apiBetasOff on for this file, and undo puts it back.',
              }),
            ),
          }),
          { description: 'For status, every file; for a preview, the files that would change.' },
        ),
      ),
      skipped: Type.Optional(
        Type.Array(
          Type.Object({ file: Str, accounts: Type.Array(Str), state: Str, reason: Type.Optional(Str) }),
          {
            description:
              'For a preview: files of the scope sideby cannot change (no settings.json, or unsafe).',
          },
        ),
      ),
      unlock: Type.Optional(
        Type.Boolean({
          description:
            'Config advisor.unlock: sessions sideby starts for Claude subscription accounts get CLAUDE_CODE_ENABLE_EXPERIMENTAL_ADVISOR_TOOL=1.',
        }),
      ),
      unlocks: Type.Optional(
        Type.Boolean({ description: 'For a preview: the change also turns advisor.unlock on.' }),
      ),
      removesBetas: Type.Optional(
        Type.Boolean({
          description:
            'For a preview of a model: the listed groups with betasOff also lose env.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS in the same write.',
        }),
      ),
      unlocked: Type.Optional(Type.Boolean({ description: 'This change turned advisor.unlock on.' })),
      apiBetasOff: Type.Optional(
        Type.Boolean({
          description:
            'Config claude.apiBetasOff: Claude API accounts sideby starts get CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1 (a value in their proxy.env or the environment wins). After a change, its new value.',
        }),
      ),
      apiAccounts: Type.Optional(
        Type.Array(Str, {
          description:
            'For a preview of a model: API accounts whose settings file loses the variable; they keep it through claude.apiBetasOff.',
        }),
      ),
      apiBetasOn: Type.Optional(
        Type.Boolean({
          description: 'For a preview of a model: the change also turns claude.apiBetasOff on.',
        }),
      ),
      apiBetasBack: Type.Optional(
        Type.Boolean({
          description: 'For a preview of undo: claude.apiBetasOff also goes back to its earlier value.',
        }),
      ),
      envOff: Type.Optional(
        Type.String({
          description: 'A variable in the environment that makes Claude Code hide the advisor.',
        }),
      ),
      results: Type.Optional(
        Type.Array(Type.Object({ file: Str, accounts: Type.Array(Str), ok: Type.Boolean(), message: Str })),
      ),
      message: Type.Optional(Str),
    },
    { title: 'sideby advisor [fable|opus|sonnet|off|undo|unlock on|off] --json' },
  ),
  model: Type.Object(
    {
      schemaVersion: Version,
      account: Str,
      family: Str,
      settable: Type.Boolean({
        description: 'Whether sideby can set the model and effort for this account.',
      }),
      reason: Type.Optional(Str),
      efforts: Type.Array(Str),
      models: Type.Array(Str, { description: 'Model names to offer; any other name may be given.' }),
      sideby: Choice,
      host: Choice,
      last: Choice,
      model: Type.Optional(Shown),
      effort: Type.Optional(Shown),
      change: Type.Optional(
        Type.Object({
          changed: Type.Boolean(),
          applied: Type.Boolean(),
          file: Str,
          diff: Str,
          args: Type.Array(Str, { description: 'The account arguments in the config after the change.' }),
        }),
      ),
    },
    { title: 'sideby model --json' },
  ),
  tune: Type.Object(
    {
      schemaVersion: Version,
      accounts: Type.Array(Type.Object({ ref: Str, family: Str, tuning: Tuning })),
    },
    { title: 'sideby tune --json' },
  ),
  quota: Type.Object(
    {
      schemaVersion: Version,
      accounts: Type.Array(Type.Object({ ref: Str, kind: Kind, quota: Quota, usage: Usage })),
    },
    { title: 'sideby quota --json' },
  ),
  next: Type.Object(
    {
      schemaVersion: Version,
      family: Str,
      from: Type.Optional(
        Type.String({
          description:
            'The account `sideby next` runs in (SIDEBY_ACCOUNT, set by sideby for the sessions it starts), when it belongs to this family.',
        }),
      ),
      pick: Type.Union([Str, Type.Null()], {
        description: 'The recommended account; null when none can be used now (exit code 1).',
      }),
      accounts: Type.Array(
        Type.Object({
          ref: Str,
          kind: Kind,
          state: Type.Union(
            [
              Type.Literal('ready'),
              Type.Literal('unknown'),
              Type.Literal('api'),
              Type.Literal('full'),
              Type.Literal('logged-out'),
            ],
            {
              description:
                'ready and unknown can be picked; api only with --include-api; logged-out never. full (a window at or past its own Takeover Limit: 5-hour windows the handoff threshold - 10, windows longer than a day the threshold) only as a Last Resort: when no subscription account is ready or unknown, the one with the lowest limitUse and no window used up, and `tight` is set.',
            },
          ),
          pressure: Type.Union([Type.Number(), Type.Null()], {
            description: 'Used percent of the fullest window not reset yet; null without quota.',
          }),
          limitUse: Type.Union([Type.Number(), Type.Null()], {
            description:
              'Limit Use: the percent of its own Takeover Limit that the closest window has used (a weekly 87% under 95 is 91.6); null without quota. Ready accounts rank by the room it leaves per running session, (100 - limitUse) / (liveSessions + 1), highest first; a Last Resort by it, lowest first.',
          }),
          liveSessions: Type.Number({
            description:
              "The Live Sessions of the account's Same Login group, plus Pick Records: starts sideby made in the last 2 minutes that have not shown up as a Live Session yet (ADR-0083).",
          }),
          expiring: Type.Optional(
            Type.Object(
              {
                label: Type.String({ description: 'Such as `7d`.' }),
                usedPercent: Type.Number({ description: 'Rounded.' }),
                resetsAt: Str,
              },
              {
                description:
                  'For ready: its counted weekly (or longer) window that resets within 24 hours; such an account ranks before every other ready one, since that room is lost at the reset (ADR-0083).',
              },
            ),
          ),
          window: Type.Optional(
            Type.Object(
              {
                label: Type.String({ description: 'Such as `5h` or `7d`.' }),
                usedPercent: Type.Number({ description: 'Rounded.' }),
                limit: Type.Number({ description: "This window's Takeover Limit in percent." }),
              },
              { description: 'The window closest to its own Takeover Limit; absent when none is open.' },
            ),
          ),
          windows: Type.Optional(
            Type.Array(
              Type.Object({
                label: Type.String({ description: 'Such as `5h` or `7d`.' }),
                usedPercent: Type.Number({ description: 'Rounded; what is left is 100 minus it.' }),
                resetsAt: Str,
              }),
              {
                description:
                  'Every counted window that has not reset yet: the ones for all models and, when the start names a model, the one of that model (label such as `Fable 7d`), so a caller can show what the pick has left; absent when none is open.',
              },
            ),
          ),
          modelSpent: Type.Optional(
            Type.String({
              description:
                'When the start names no model: a model (such as `Fable`) whose own window is at its limit in this account. The account ranks after the ones where every model has room, and can still be picked.',
            }),
          ),
          modelFull: Type.Optional(
            Type.String({
              description:
                'For full: the model named by the host arguments (`-- --model <m>`), when only the window of that model makes it full; another model could still start there.',
            }),
          ),
          resetsAt: Type.Optional(
            Type.String({
              description:
                'For full: when it is usable again. With a window used up, when those windows reset; otherwise when every window is under its Takeover Limit again.',
            }),
          ),
          observedAt: Type.Optional(
            Type.String({ description: "When the account's quota was recorded (its last session)." }),
          ),
          quotaFrom: Type.Optional(
            Type.String({
              description:
                'The account the quota was read from, when it is another account of the same login.',
            }),
          ),
          sameLoginAs: Type.Optional(
            Type.String({
              description:
                'The current account (`from`), when this one is signed in as the same login: it shares that quota and is never picked.',
            }),
          ),
          skip: Type.Optional(
            Type.Object(
              {
                reason: Type.Literal('login-expired'),
                command: Type.String({ description: 'The command that fixes it: `sideby login <account>`.' }),
              },
              {
                description:
                  'Set when the account is never picked for a reason its state does not show: `login-expired`, its sign-in expired (ADR-0071).',
              },
            ),
          ),
        }),
        { description: 'Every account of the family, best first.' },
      ),
      hasQuota: Type.Boolean({
        description:
          'False when no account has quota data: the pick is then a guess, and `sideby next` does not start it (exit 1).',
      }),
      tight: Type.Optional(
        Type.Object(
          {
            limit: Type.Number({
              description: 'The Takeover Limit of 5-hour windows in percent (handoff threshold - 10).',
            }),
            longLimit: Type.Number({
              description:
                'The Takeover Limit of windows longer than a day in percent (the handoff threshold).',
            }),
          },
          {
            description:
              'Set when the pick is a Last Resort: every subscription account has a window at or past its Takeover Limit, and the pick is the one with the lowest limitUse and no window used up.',
          },
        ),
      ),
      earliestReset: Type.Optional(
        Type.Object(
          { ref: Str, at: Str },
          {
            description:
              'Set when nothing can be picked and some accounts are full (every one has a window used up): the first to come back.',
          },
        ),
      ),
      reason: Type.Optional(
        Type.Union([Type.Literal('expiring'), Type.Literal('room')], {
          description:
            'Why a ready pick goes first (ADR-0083): expiring, its weekly room resets within 24 hours; room, it has the most room per running session.',
        }),
      ),
    },
    { title: 'sideby next --json' },
  ),
  'quota-setup': Type.Object(
    { schemaVersion: Version, family: Str, applied: Type.Boolean(), plan: QuotaSetupPlan },
    { title: 'sideby quota setup --json' },
  ),
  'quota-reset': Type.Object(
    {
      schemaVersion: Version,
      account: Type.String({ description: 'The account the command named.' }),
      confirmationRequired: Type.Optional(
        Type.Boolean({
          description:
            'Only without `--yes` (the plan; nothing was spent). True: show the plan to the user and, after a yes, run again with `--yes --operation <operationId>` (exit 10). False: it cannot be used now, see `blocked` (exit 1).',
        }),
      ),
      operationId: Type.Optional(
        Type.String({
          description:
            'The operation: in a plan, the one to confirm; in a result, the one that ran. One operation sends one idempotency key, however often it is retried.',
        }),
      ),
      via: Type.Optional(
        Type.String({
          description: 'The account whose Host sends the request (the first signed-in one of the login).',
        }),
      ),
      sameLogin: Type.Optional(
        Type.Array(Str, {
          description:
            'The other accounts signed in as the same login; a limit reset applies to all of them.',
        }),
      ),
      unresolved: Type.Optional(
        Type.Literal(true, {
          description:
            'In a plan: an earlier attempt for this login got no final answer; confirming asks the Host again with that same request.',
        }),
      ),
      quota: Type.Optional(Quota),
      limitResets: Type.Optional(LimitResets),
      expectedAfter: Type.Optional(
        Type.Number({ description: 'In a plan: the count expected after one is used; not a promise.' }),
      ),
      canUse: Type.Optional(Type.Boolean()),
      blocked: Type.Optional(
        Type.String({ description: 'In a plan that cannot be confirmed: why, and what to do.' }),
      ),
      outcome: Type.Optional(
        Type.Union(
          ['reset', 'nothing-to-reset', 'none-left', 'already-done', 'open-vendor-page'].map((k) =>
            Type.Literal(k),
          ),
          {
            description:
              'With `--yes`: `reset` (one was used), `already-done` (this operation had already used one; nothing more was spent), `nothing-to-reset` or `none-left` (nothing was spent; exit 1). `open-vendor-page`: this Host cannot use one from the command line; `url` is the page where it is used (Claude Code).',
          },
        ),
      ),
      resumed: Type.Optional(
        Type.Literal(true, { description: 'This run finished an earlier attempt with its own key.' }),
      ),
      replayed: Type.Optional(
        Type.Literal(true, {
          description:
            'The outcome was already known for this operation; no request to use one was sent now. `quota` is read again when the kept numbers are from before the spend.',
        }),
      ),
      quotaPending: Type.Optional(
        Type.Literal(true, {
          description:
            'One was used, but the quota could not be read afterwards; the numbers on show are still old.',
        }),
      ),
      url: Type.Optional(Type.String({ description: "With `open-vendor-page`: the vendor's page." })),
      opened: Type.Optional(Type.Boolean({ description: 'Whether `--open` opened the page.' })),
      profile: Type.Optional(
        Type.Object({ dir: Str, name: Str }, { description: 'The browser user the page was opened in.' }),
      ),
      identity: Type.Optional(
        Type.Object(
          { email: Str, org: Type.Optional(Str) },
          { description: 'Who the account is signed in as; the page must be signed in as the same login.' },
        ),
      ),
      tight: Type.Optional(
        Type.Array(
          Type.Object({ label: Str, name: Type.Optional(Str), usedPercent: Type.Number(), resetsAt: Str }),
          { description: 'With `open-vendor-page`: the windows at their warning level now.' },
        ),
      ),
      message: Type.String({ description: 'What happened or what confirming does, in plain words.' }),
    },
    { title: 'sideby quota reset --json' },
  ),
  'handoff-status': Type.Object(
    {
      schemaVersion: Version,
      overview: Type.Optional(Overview),
      apiUndecided: Type.Optional(
        Type.Boolean({
          description:
            'Auto Handoff was on with API accounts before they became opt-in (ADR-0046): ask the user once whether they may take over, then set handoff.api.',
        }),
      ),
      auto: Type.Boolean(),
      sameFamily: Type.Boolean(),
      prepareAt: Type.Number(),
      threshold: Type.Number(),
      sideby: Type.Object({ ok: Type.Boolean(), problem: Type.Optional(Str) }),
      families: Type.Array(
        Type.Object({
          family: Str,
          starts: Type.Array(Type.Union([Type.Literal('quota'), Type.Literal('limit')])),
          ready: Type.Boolean(),
          problems: Type.Array(Str),
          notes: Type.Array(Str),
          order: Type.Object({
            policy: Type.Union([Type.Literal('pressure'), Type.Literal('order')]),
            order: Type.Array(Str),
            unknown: Type.Array(Str),
          }),
        }),
      ),
      chats: Type.Array(
        Type.Object({
          state: Type.Union([Type.Literal('waiting'), Type.Literal('not-started')], {
            description:
              'waiting: an Orca Claude Chat is at its limit, or its sign-in is gone (`reason`), and goes on by itself once another Claude account can take over. not-started: it was handed over but Orca did not start it again; any message in it does.',
          }),
          account: Str,
          reason: Type.Optional(
            Type.Literal('login', {
              description: 'It waits because the sign-in of `account` is gone, not because of a limit.',
            }),
          ),
          from: Type.Optional(Str),
          sessionId: Str,
          project: Type.Optional(Str),
        }),
      ),
      orcaClaudeAccounts: Type.Optional(
        Type.Integer({
          minimum: 1,
          description:
            'How many Claude accounts Orca keeps itself, given only while sideby may move Orca Claude Chats. If "Switch accounts automatically" is on in Orca, which sideby cannot see, both may act on one chat at a limit.',
        }),
      ),
      nextSteps: Type.Array(Str),
    },
    { title: 'sideby handoff status --json' },
  ),
  ...Object.fromEntries(
    (['enable', 'disable'] as const).map((sub) => [
      `handoff-${sub}`,
      Type.Object(
        {
          schemaVersion: Version,
          applied: Type.Boolean(),
          file: Str,
          diff: Str,
          settings: HandoffSettingsOut,
          nextSteps: Type.Array(Str),
        },
        { title: `sideby handoff ${sub} --json` },
      ),
    ]),
  ),
  'handoff-rules': Type.Object(
    {
      schemaVersion: Version,
      auto: Type.Boolean(),
      rules: Type.Array(
        Type.Object({
          id: Type.Union(
            (
              [
                'when',
                'windows',
                'takeover',
                'wait',
                'sameFamily',
                'otherFamilies',
                'api',
                'organization',
                'order',
                'countdown',
              ] as const
            ).map((id) => Type.Literal(id)),
          ),
          params: Type.Record(Str, Type.Unknown(), {
            description: 'What the sentence needs, such as numbers.',
          }),
          settings: Type.Array(Str, {
            description: 'The `handoff` config keys that change it; empty when fixed.',
          }),
          text: Type.String({ description: 'The rule in plain English.' }),
        }),
      ),
      apiUndecided: Type.Boolean({
        description:
          'Auto Handoff was on with API accounts before they became opt-in (ADR-0046): ask the user once, then set handoff.api.',
      }),
      takeover: Takeover,
    },
    { title: 'sideby handoff rules --json' },
  ),
  'handoff-ready': Type.Object(
    {
      schemaVersion: Version,
      requested: Type.Literal(true),
      next: Type.Optional(Str),
      brief: Type.Optional(Str),
      now: Type.Optional(Type.Literal(true)),
    },
    { title: 'sideby handoff ready --json' },
  ),
  'handoff-setup': Type.Object(
    { schemaVersion: Version, family: Str, applied: Type.Boolean(), plan: QuotaSetupPlan },
    { title: 'sideby handoff setup --json' },
  ),
  'handoff-teardown': Type.Object(
    { schemaVersion: Version, family: Str, ok: Type.Boolean(), message: Str, diff: Type.Optional(Str) },
    { title: 'sideby handoff teardown --json' },
  ),
  'quota-teardown': Type.Object(
    { schemaVersion: Version, family: Str, ok: Type.Boolean(), message: Str, diff: Type.Optional(Str) },
    { title: 'sideby quota teardown --json' },
  ),
  new: Type.Object(
    {
      schemaVersion: Version,
      ok: Type.Boolean(),
      account: Account,
      steps: Type.Array(
        Type.Object({ item: Str, action: Str, ok: Type.Boolean(), message: Type.Optional(Str) }),
      ),
      hookErrors: Type.Array(Type.Object({ plugin: Str, message: Str })),
      nextSteps: Type.Array(Str),
      alias: Type.Optional(
        Type.Object(
          { name: Str, added: Type.Boolean(), message: Type.Optional(Str) },
          { description: 'The `--alias` short command; `added: false` means the Account exists without it.' },
        ),
      ),
      shellInitFiles: Type.Optional(ShellInitFiles),
      suggestion: Type.Optional(
        Type.Object(
          {
            name: Str,
            alias: Type.Optional(Str),
            aliasProblem: Type.Optional(Str),
            aliasHint: Type.Optional(Str),
          },
          {
            description:
              'Only with `--next` or `--vendor`: the name, the short command suggested for it (the existing pattern, `cc008`, for a subscription account; the prefix and the vendor, `cc-ds`, for an API account with `--vendor`), why that short command was left out (`aliasProblem`), or, when none was suggested, how to get one (`aliasHint`, such as an API account without `--vendor`).',
          },
        ),
      ),
      pickCommandOffer: Type.Optional(
        Type.Object(
          { name: Str, command: Str, shadows: Type.Optional(Str) },
          {
            description:
              'Set once, when this is the Family’s second subscription account and it has no pick command: the command that adds one.',
          },
        ),
      ),
    },
    { title: 'sideby new --json' },
  ),
  alias: Type.Object(
    {
      schemaVersion: Version,
      ok: Type.Boolean({ description: 'False when a config `shellInitFile` was not rewritten.' }),
      alias: Str,
      status: Type.Union(
        [
          Type.Literal('added'),
          Type.Literal('exists'),
          Type.Literal('removed'),
          Type.Literal('absent'),
          Type.Literal('confirm'),
          Type.Literal('renamed'),
        ],
        {
          description:
            '`confirm` (exit 10): the pick command would hide a command on PATH, so nothing was written; run again with `--yes`. `renamed` (`alias rename`): `alias` is the new name.',
        },
      ),
      renamedFrom: Type.Optional(Type.String({ description: 'The old name, for `renamed`.' })),
      kind: Type.Optional(
        Type.Union([Type.Literal('account'), Type.Literal('pick')], {
          description: '`pick` for a Pick Command (`--pick`), `account` for a short command of one Account.',
        }),
      ),
      account: Type.Optional(Str),
      args: Type.Optional(Type.Array(Str, { description: 'Host arguments `sideby run <alias>` adds.' })),
      family: Type.Optional(Type.String({ description: 'The Family a Pick Command picks in.' })),
      shadows: Type.Optional(
        Type.String({
          description: 'The command on PATH this Pick Command hides in the shell, such as /usr/bin/cc.',
        }),
      ),
      shellInitFiles: Type.Optional(ShellInitFiles),
    },
    { title: 'sideby alias add|rm --json' },
  ),
  'shell-init-setup': Type.Object(
    {
      schemaVersion: Version,
      shell: Type.Union([Type.Literal('zsh'), Type.Literal('bash')]),
      rc: Type.String({ description: 'The rc file, with ~ for the home folder.' }),
      status: Type.Union(
        [
          Type.Literal('loaded'),
          Type.Literal('confirm'),
          Type.Literal('added'),
          Type.Literal('removed'),
          Type.Literal('not-added'),
        ],
        {
          description:
            '`loaded`: new terminals already load the short commands. `confirm` (exit 10): nothing written; `block` is what --yes appends. `not-added`: --undo found no line sideby added.',
        },
      ),
      block: Type.Optional(Type.String()),
    },
    { title: 'sideby shell-init setup --json' },
  ),
  'alias-list': Type.Object(
    {
      schemaVersion: Version,
      shortCommands: Type.Array(
        Type.Object({
          name: Str,
          kind: Type.Union([Type.Literal('account'), Type.Literal('pick')]),
          account: Type.Optional(
            Type.String({ description: 'The Account a short command of kind `account` starts.' }),
          ),
          args: Type.Optional(Type.Array(Str)),
          family: Type.Optional(Type.String({ description: 'The Family a Pick Command picks in.' })),
        }),
      ),
    },
    { title: 'sideby alias list --json' },
  ),
  plugins: Type.Object(
    {
      schemaVersion: Version,
      plugins: Type.Array(
        Type.Object({
          name: Str,
          version: Str,
          source: Str,
          description: Type.Optional(Str),
          families: Type.Array(Str),
          configKeys: Type.Array(Str),
        }),
      ),
      errors: Type.Array(PluginError),
    },
    { title: 'sideby plugins --json' },
  ),
  families: Type.Object(
    { schemaVersion: Version, families: Type.Array(FamilyDetail) },
    { title: 'sideby families --json' },
  ),
  commands: Type.Object(
    {
      schemaVersion: Version,
      results: Type.Array(
        Type.Object({
          id: Str,
          kind: Type.String({
            description: "'page', 'setting' or 'action'; an open set, so tolerate others.",
          }),
          title: Str,
          panel: Type.String({
            description: 'Where it lives in the Panel, such as "Settings → General → Language".',
          }),
          cliCommand: Type.Union([Str, Type.Null()]),
        }),
      ),
    },
    { title: 'sideby commands --json' },
  ),
  'commands-list': Type.Object(
    {
      schemaVersion: Version,
      common: Type.Array(Str, { description: 'Ids of the common commands, most common first.' }),
      groups: Type.Array(
        Type.Object({
          id: Type.String({ description: "A task group such as 'accounts' or 'quota'; an open set." }),
          title: Str,
          commands: Type.Array(
            Type.Object({
              id: Type.String({ description: "Stable, such as 'run' or 'handoff.enable'." }),
              usage: Type.String({ description: 'The command line as `sideby --help` shows it.' }),
              description: Str,
              example: Type.Union([Str, Type.Null()]),
              featureId: Type.Union([Str, Type.Null()], {
                description: 'The `sideby commands <words>` result id of its place in the Panel, or null.',
              }),
              panel: Type.Union([Str, Type.Null()], {
                description: 'Where it lives in the Panel, such as "Settings → General → Language", or null.',
              }),
            }),
          ),
        }),
      ),
    },
    { title: 'sideby commands --json (no words): the Command List' },
  ),
  'app-install': Type.Object(
    {
      schemaVersion: Version,
      platform: AppPlatform,
      path: Str,
      files: Type.Array(Str),
      mode: Type.Union([Type.Literal('panel'), Type.Literal('url')]),
      url: Type.Optional(Str),
      node: Str,
      entry: Str,
      updated: Type.Boolean(),
      hints: Type.Array(Str),
    },
    { title: 'sideby app install --json' },
  ),
  'app-uninstall': Type.Object(
    {
      schemaVersion: Version,
      platform: AppPlatform,
      removed: Type.Array(Str),
      skipped: Type.Array(Type.Object({ path: Str, reason: Str })),
    },
    { title: 'sideby app uninstall --json' },
  ),
  desktop: Type.Object(
    {
      schemaVersion: Version,
      ref: Str,
      family: Type.String({ description: 'The family, or `grok-bot` for a Grok Bot window.' }),
      app: Type.String({ description: 'The desktop app, for example `Claude Desktop`.' }),
      appPath: Str,
      action: Type.Union(
        [Type.Literal('started'), Type.Literal('focused'), Type.Literal('already-running')],
        {
          description:
            '`started`: a new window for this account; `focused`: its running window was brought to the front; `already-running`: it runs but could not be brought to the front.',
        },
      ),
      appData: Type.Optional(
        Type.String({
          description:
            "This account's app data folder; absent for the main account, which uses the app's default.",
        }),
      ),
      createdAppData: Type.Boolean(),
      linked: Type.Array(Str, {
        description:
          "Files linked into a new app data folder from the main account's (claude_desktop_config.json).",
      }),
      command: Type.Optional(Type.Array(Str, { description: 'The `open` command sideby ran.' })),
      notices: Type.Array(Str),
    },
    { title: 'sideby desktop --json' },
  ),
  sessions: Type.Object(
    {
      schemaVersion: Version,
      sessions: Type.Array(
        Type.Object({
          account: Type.String({ description: 'The Account ref, for example `claude:002`.' }),
          accountLabel: Type.String({
            description:
              "The account's short name: its short command when it has one (`cc002`), else its ref.",
          }),
          family: Str,
          sessionId: Type.String({ description: "The host's own session id." }),
          handedOverFrom: Type.Optional(
            Type.Array(Str, {
              description:
                "When an Auto Handoff chain led to this session: the earlier hops' session ids, oldest first (ADR-0057).",
            }),
          ),
          title: Type.String({
            description:
              "The session's display title: the host's own title, the Handoff chain title for a handed-over session, or its working directory name when none is available; may be empty.",
          }),
          titleFrom: Type.Optional(
            Type.Union(
              ['user', 'host', 'fallback'].map((k) => Type.Literal(k)),
              {
                description:
                  'Where `title` came from: an explicit user rename (`user`), a Host auto-title (`host`), or a folder/derived fallback (`fallback`); omitted when replaced by a Handoff chain title (ADR-0121).',
              },
            ),
          ),
          label: Type.String({
            description: 'The Session Label: `<accountLabel> · <title> · <first 8 of sessionId>`.',
          }),
          status: Type.Union(
            ['needs-you', 'busy', 'idle', 'unknown'].map((k) => Type.Literal(k)),
            {
              description:
                "`needs-you`: the user has to act on it (`reason` says why); `busy` and `idle` as the host says; `unknown` where the host does not say. The first matching row of spec §3.32 step 1's status table.",
            },
          ),
          reason: Type.Optional(
            Type.Union(
              ['host-waits', 'pending-decision', 'message-to-approve', 'message-to-paste'].map((k) =>
                Type.Literal(k),
              ),
              {
                description:
                  'Only with `needs-you`: the host waits for a permission or an answer; an open Pending Decision names the session (`sideby unattended pending`); a Message to it waits for the user to approve it in its terminal; or a Message to it waits to be pasted (`sideby messages`). New values may be added.',
              },
            ),
          ),
          waitingFor: Type.Optional(
            Type.Object(
              {
                id: Str,
                kind: Type.String({ description: '`question`, `permission` or `deferred`.' }),
                text: Type.String({ description: 'What it asks, as plain text of at most 240 characters.' }),
                at: Type.String({ description: 'When it was asked.' }),
                urgent: Type.Optional(
                  Type.String({
                    description: 'What it wants the user to allow, as in `unattended pending`.',
                  }),
                ),
                more: Type.Optional(
                  Type.Integer({ description: 'How many more open Pending Decisions the session has.' }),
                ),
              },
              {
                description:
                  'Only with reason `pending-decision`: the open Pending Decision it waits on, an urgent one first, else the newest (ADR-0130). One the user already answered in the session does not count.',
              },
            ),
          ),
          lastReply: Type.Optional(
            Type.Object(
              { text: Str, at: Type.Optional(Str) },
              {
                description:
                  'The start of its last reply, as plain text of at most 240 characters, and when it came (ADR-0130).',
              },
            ),
          ),
          unread: Type.Optional(
            Type.Boolean({
              description:
                "Only when that reply ended a turn within the last 7 days and is the user's to read (not a script's or a Run's): true while new, false once read (`sideby sessions seen`, or looked at in Orca, ADR-0159). Only for a session something says is idle: its host (Claude Code, Antigravity CLI), or Orca for any session in one of its terminals.",
            }),
          ),
          cwd: Type.Optional(Str),
          project: Type.Optional(
            Type.String({
              description:
                "The Project it works in: its git repository's folder (a worktree counts as its repository), else its working directory (ADR-0154).",
            }),
          ),
          projectName: Type.Optional(
            Type.String({
              description:
                "The Project's short name, with parent folders where two listed Projects share one.",
            }),
          ),
          bot: Type.Optional(
            Type.String({
              description: 'Set for a session in the folder of an Orca bot: that folder’s name.',
            }),
          ),
          pid: Type.Optional(Type.Integer({ description: 'The host process running it.' })),
          startedAt: Type.Optional(Str),
          updatedAt: Type.Optional(Type.String({ description: 'Its most recent activity.' })),
          guessed: Type.Boolean({
            description:
              "True when sideby could not tie a running program to the session and took the account's newest one (Codex, pi).",
          }),
          transcript: Type.Optional(Type.String({ description: "Path of the session's record." })),
          startedFrom: Type.Optional(
            Type.String({
              description:
                "Started From: the app the session was started from, as the host's own record says (Claude Code's `entrypoint`, or `orca` for agy running in an Orca terminal or Chat). `orca`, `claude-desktop`, `script` (`claude -p`, scripts, the Agent SDK) or the host's value with only letters, digits and `._-`, at most 24 characters. Left out for a plain terminal and for hosts that do not say (Codex, Grok, pi).",
            }),
          ),
          orcaSessionId: Type.Optional(
            Type.String({
              description:
                'Orca Chat session id of a session that runs in a local Orca Chat: `agy acp` (ADR-0088) and Claude Code (ADR-0130). Exposed by CLI `sideby sessions --json` only; omitted by the browser Panel.',
            }),
          ),
          hostStatus: Type.Optional(
            Type.Union(
              [
                Type.Literal('needs-you'),
                Type.Literal('busy'),
                Type.Literal('idle'),
                Type.Literal('unknown'),
              ],
              {
                description:
                  "The host's own status, only where something sideby keeps (a Pending Decision, a Message) changed `status` (ADR-0112).",
              },
            ),
          ),
          orcaTerminal: Type.Optional(
            Type.String({
              description:
                "The handle (`term_<uuid>`) of the live Orca terminal the session runs in, from its process's ORCA_TERMINAL_HANDLE and confirmed in Orca's own terminal list (ADR-0101). Exposed by CLI `sideby sessions --json` only; never on a Panel page.",
            }),
          ),
          reference: Type.String({
            description:
              'The Session Reference in English: one sentence that points another AI at the session and its record.',
          }),
          resumeCommand: Type.String({
            description: 'The command that resumes it in the account that holds it.',
          }),
          run: Type.Optional(
            Type.Object(
              {
                title: Type.String({ description: "The Run's title." }),
                laneTitle: Type.Optional(
                  Type.String({ description: 'The part of the Run this session does.' }),
                ),
                role: Type.Optional(
                  Type.String({
                    description: 'Its role in the Run, for example coordinator, write or review.',
                  }),
                ),
                board: Type.String({
                  description: "The Run Board, a static HTML file in the orchestrator's state folder.",
                }),
                url: Type.String({
                  description: '`file://<board>`, with `#lane-<id>` for the part this session does.',
                }),
                others: Type.Optional(
                  Type.Array(
                    Type.Object({
                      title: Str,
                      laneTitle: Type.Optional(Str),
                      role: Type.Optional(Str),
                      board: Str,
                    }),
                    { description: 'Other Runs the session also works for, after this one (by role).' },
                  ),
                ),
              },
              {
                description:
                  "The Run of a local orchestrator this session works for, from the orchestrator's Session Index (spec §3.32 step 2b); only when the index lists the session and its board file checks out. With several, the first by role (coordinator, write, review, research, other).",
              },
            ),
          ),
        }),
        { description: 'Running sessions, those that need the user first, then by most recent activity.' },
      ),
      groups: Type.Optional(
        Type.Array(
          Type.Object({
            kind: Type.Union([Type.Literal('project'), Type.Literal('bots'), Type.Literal('asleep')]),
            name: Type.String({ description: 'The heading, as every list shows it.' }),
            project: Type.Optional(Type.String({ description: "The Project's path; only with `project`." })),
            here: Type.Boolean({ description: 'The Project of the folder the command runs in.' }),
            needsYou: Type.Integer(),
            newReplies: Type.Integer(),
            working: Type.Integer(),
            sessions: Type.Array(Str, { description: 'Session ids, in the order shown.' }),
          }),
          {
            description:
              'Only with `--group project`: the sessions project by project, the Project the command runs in first, then the ones with the most that needs the user; sessions of Orca bots share the kind `bots` (ADR-0154). `sessions` is in the same order.',
          },
        ),
      ),
      problems: Type.Array(Str, {
        description: 'An account or family that could not be read, and what to do; never aborts the listing.',
      }),
    },
    { title: 'sideby sessions --json' },
  ),
  'sessions-handoff': Type.Object(
    {
      schemaVersion: Version,
      sessionId: Str,
      state: Type.Union(
        [
          Type.Literal('planned'),
          Type.Literal('requested'),
          Type.Literal('cancelled'),
          Type.Literal('not-asked'),
        ],
        {
          description:
            'planned: nothing was done, see choices and problem; requested: the session hands over, see when; cancelled: a request was taken back; not-asked: there was none to take back.',
        },
      ),
      from: Type.Optional(Str),
      to: Type.Optional(Str),
      id: Type.Optional(Type.String({ description: 'The id of the request.' })),
      when: Type.Optional(
        Type.String({
          description:
            'now: the session ends at once; turn-end: when the turn it works on ends; brief: once it has written its Brief; next-turn: after its next turn, since sideby cannot see whether one runs (tell the user to write anything there if it is idle); next-message: an Antigravity Chat that moved and goes on with what the user says next.',
        }),
      ),
      brief: Type.Optional(
        Type.String({
          description:
            'session: it writes the Brief itself; sideby: put together from its records; none: Orca gives the new account the conversation (agy-chat).',
        }),
      ),
      title: Type.Optional(Str),
      family: Type.Optional(Str),
      fromLabel: Type.Optional(Str),
      place: Type.Optional(
        Type.String({
          description:
            'terminal; chat for an Orca Claude Chat, which stays the same Chat; agy-chat for an Orca Antigravity Chat, which changes its account in place.',
        }),
      ),
      auto: Type.Optional(Type.String({ description: 'What the Handoff Rules would pick now.' })),
      choices: Type.Optional(
        Type.Array(
          Type.Object({
            ref: Str,
            label: Str,
            family: Str,
            kind: Str,
            ok: Type.Boolean(),
            reason: Type.Optional(
              Type.String({
                description: 'Why it cannot take over: same-login, expired, signed-out, full, not-installed.',
              }),
            ),
            detail: Type.Optional(Str),
            usedPercent: Type.Optional(Type.Number()),
            resetsAt: Type.Optional(Str),
            organization: Type.Optional(Str),
            warnings: Type.Array(
              Type.String({
                description:
                  'What to tell the user before they pick it: same-ai, other-organization, paid. An AI may pick such an account only where the Handoff Rules allow it.',
              }),
            ),
          }),
        ),
      ),
      problem: Type.Optional(
        Type.Object({
          code: Type.String({
            description:
              'auto-handoff-off, not-started-by-sideby, run-ended, older-sideby, cannot-hand-over, waiting-for-answer, no-account, all-full; for a Chat also working, chat-setup, orca-chooses, cannot-tell.',
          }),
          detail: Str,
          command: Type.Optional(Str),
          resetsAt: Type.Optional(Str),
          ref: Type.Optional(Str),
        }),
      ),
      pending: Type.Optional(
        Type.Object(
          { id: Str, at: Str, state: Str, from: Str, to: Type.Optional(Str) },
          { additionalProperties: true, description: 'A request for this session that is still under way.' },
        ),
      ),
      asks: Type.Optional(
        Type.Boolean({
          description:
            'True: it asks the user something while it writes its Brief, and waits for the answer.',
        }),
      ),
      run: Type.Optional(Type.String({ description: 'The run this plan is about.' })),
    },
    { title: 'sideby sessions handoff --json' },
  ),
  'sessions-restart': Type.Object(
    {
      schemaVersion: Version,
      dryRun: Type.Boolean({ description: 'True with --dry-run: only the plan, exit 0.' }),
      applied: Type.Boolean({ description: 'True with --yes: the planned sessions were restarted.' }),
      sessions: Type.Array(
        Type.Object({
          sessionId: Str,
          label: Str,
          account: Str,
          family: Str,
          outcome: Type.Union(
            [
              Type.Literal('planned'),
              Type.Literal('skipped'),
              Type.Literal('restarted'),
              Type.Literal('unconfirmed'),
              Type.Literal('failed'),
            ],
            {
              description:
                'planned: will restart (preview); skipped: a check failed, see reason; restarted: back with the same id on newPid; unconfirmed: the line was typed but the session did not show in time; failed: see reason.',
            },
          ),
          reason: Type.Optional(
            Type.String({
              description:
                'Why it was skipped or failed: not-supported, guessed, not-in-orca, shared-terminal, this-session, busy, waits-for-you, message-waiting, not-from-shell, args-unclear, screen-unreadable, input-not-empty, background-work, changed, send-failed, did-not-exit, disabled, in-progress, shell-busy, resume-not-sent (spec §3.54).',
            }),
          ),
          detail: Type.Optional(
            Type.String({ description: 'What the reason means and what to do, in plain words.' }),
          ),
          command: Type.Optional(
            Type.String({
              description:
                'Planned: the line typed into its Orca terminal after /exit. Skipped: the line to run by hand after ending it. shell-busy and resume-not-sent: the line to run in its tab now.',
            }),
          ),
          pid: Type.Optional(Type.Integer()),
          newPid: Type.Optional(Type.Integer({ description: 'The process of the restarted session.' })),
        }),
      ),
    },
    { title: 'sideby sessions restart --json' },
  ),
  'sessions-seen': Type.Object(
    {
      schemaVersion: Version,
      undo: Type.Boolean({ description: 'True with --undo: the replies are new again.' }),
      marked: Type.Array(Type.Object({ account: Str, sessionId: Str }), {
        description: 'The sessions whose reply changed; empty when none had to.',
      }),
      problems: Type.Array(Str, {
        description: 'Accounts that could not be read; their sessions were not looked at.',
      }),
    },
    { title: 'sideby sessions seen --json' },
  ),
  'sessions-next': Type.Object(
    {
      schemaVersion: Version,
      next: Type.Union(
        [
          Type.Object({
            account: Str,
            sessionId: Str,
            label: Str,
            why: Type.Union([Type.Literal('needs-you'), Type.Literal('new-reply')]),
          }),
          Type.Null(),
        ],
        { description: 'The session Orca now shows; null when nothing needs the user and no reply is new.' },
      ),
      focused: Type.Optional(
        Type.Union([Type.Literal('tab'), Type.Literal('workspace')], {
          description: 'What Orca shows of it, as in `sessions open`.',
        }),
      ),
      left: Type.Integer({ description: 'How many others need the user or have a new reply.' }),
      problems: Type.Array(Str, { description: 'Accounts that could not be read.' }),
    },
    { title: 'sideby sessions next --json' },
  ),
  'sessions-open': Type.Object(
    {
      schemaVersion: Version,
      focused: Type.Union([Type.Literal('tab'), Type.Literal('workspace')], {
        description:
          'tab: Orca now shows the terminal tab the session runs in. workspace: its tab could not be found, so Orca shows the workspace its folder belongs to. A session outside Orca is an error (code not-in-orca) instead.',
      }),
      workspace: Type.Optional(
        Type.String({
          description: 'With focused workspace: the Orca workspace opened, with the home folder as ~.',
        }),
      ),
      sessionId: Str,
      label: Type.String({ description: 'The Session Label of the session brought to the front.' }),
      handedOverFrom: Type.Optional(
        Type.String({
          description:
            'The session id that was named, when an Auto Handoff chain led from it to this session (ADR-0057).',
        }),
      ),
    },
    { title: 'sideby sessions open --json' },
  ),
  'sessions-open-run': Type.Object(
    {
      schemaVersion: Version,
      opened: Type.Literal(true, {
        description: 'The Run Board was handed to the default program; a failure is an error instead.',
      }),
      board: Type.String({ description: 'The Run Board file opened, with the home folder as ~.' }),
      sessionId: Str,
      label: Type.String({ description: 'The Session Label of the session whose run report was opened.' }),
      handedOverFrom: Type.Optional(
        Type.String({
          description:
            'The session id that was named, when an Auto Handoff chain led from it to this session (ADR-0057).',
        }),
      ),
    },
    { title: 'sideby sessions open-run --json' },
  ),
  'sessions-copy': Type.Object(
    {
      schemaVersion: Version,
      copied: Type.Boolean({
        description:
          'Whether the text went onto the clipboard; false when no clipboard program is installed.',
      }),
      as: Type.Union([Type.Literal('reference'), Type.Literal('id'), Type.Literal('resume')]),
      text: Type.String({ description: 'The text copied, also when it could not be.' }),
      sessionId: Str,
      label: Type.String({ description: 'The Session Label of the session copied.' }),
      handedOverFrom: Type.Optional(
        Type.String({
          description:
            'The session id that was named, when an Auto Handoff chain led from it to this session (ADR-0057).',
        }),
      ),
    },
    { title: 'sideby sessions copy --json' },
  ),
  history: Type.Object(
    {
      schemaVersion: Version,
      sessions: Type.Array(HistorySession, {
        description:
          'Sessions best match first (relevance times recency), or newest first without words; subagent sessions are counted in their parent. Matches found only in tool output (--tools) come last.',
      }),
      total: Type.Integer({
        description: 'All matching sessions; more than `sessions` when --limit or --offset cut the list.',
      }),
      index: Type.Object({ state: IndexState, progress: IndexProgressCount }),
      sources: Type.Array(HistorySource),
      problems: Type.Array(Str, {
        description: 'An account or file that could not be read, and what to do; never aborts the listing.',
      }),
      groups: Type.Optional(
        Type.Array(
          Type.Object({
            key: Type.String({
              description:
                'The Project path, category name, Account ref, Family id or day (`today`, `yesterday`, `week`, `month`, `older`); empty for sessions without one, which by project are those whose project folder no longer exists ("Other folders", ADR-0131).',
            }),
            label: Str,
            sessions: Type.Integer({ description: 'Matching sessions in the group, collapsed or not.' }),
            updatedAt: Str,
            collapsed: Type.Optional(
              Type.Boolean({
                description: 'True when its sessions were left out of `sessions` (folded in the Panel).',
              }),
            ),
          }),
          {
            description:
              'With --group (not `none`): every group of the matches, best first and the one without a key last; days in time order.',
          },
        ),
      ),
      categories: Type.Optional(HistoryCategories),
      toolOutputMore: Type.Optional(
        Type.Literal(true, {
          description:
            'With --tools: more sessions matched in tool output than the page holds; a larger --limit lists them.',
        }),
      ),
    },
    { title: 'sideby history --json' },
  ),
  'history-show': Type.Object(
    {
      schemaVersion: Version,
      session: HistorySession,
      messages: Type.Array(
        Type.Object({
          n: Type.Integer({ description: 'Position in the session, from 1.' }),
          role: Type.Union([Type.Literal('user'), Type.Literal('assistant'), Type.Literal('tool')]),
          text: Type.String({
            description: 'For `tool`: only the tool name; its input and output are never shown.',
          }),
          at: Type.Optional(Str),
          tool: Type.Optional(Str),
        }),
        { description: 'Oldest first: the newest --limit (default 200) before --before.' },
      ),
      before: Type.Optional(
        Type.Integer({
          description: 'Pass as --before for the messages before these; absent at the first message.',
        }),
      ),
    },
    { title: 'sideby history show --json' },
  ),
  'history-projects': Type.Object(
    {
      schemaVersion: Version,
      projects: Type.Array(
        Type.Object({
          project: Type.String({ description: 'The Project path; empty for sessions without a folder.' }),
          name: Str,
          sessions: Type.Integer({ description: 'Top-level sessions, Script Sessions not counted.' }),
          updatedAt: Str,
          gone: Type.Optional(
            Type.Boolean({ description: 'True when every session ran in a folder that is gone.' }),
          ),
          category: Type.Optional(
            Type.String({ description: 'Its Project Category, when a plugin sorts Projects into them.' }),
          ),
        }),
        { description: 'Most recent activity first.' },
      ),
      categories: Type.Optional(HistoryCategories),
    },
    { title: 'sideby history projects --json' },
  ),
  'history-index': Type.Object(
    {
      schemaVersion: Version,
      enabled: Type.Boolean({ description: 'False under config `history.index: false`.' }),
      path: Type.String({ description: "The History Index file (mode 600) in sideby's state folder." }),
      state: IndexState,
      progress: IndexProgressCount,
      files: Type.Integer({ description: 'Session record files known.' }),
      sessions: Type.Integer({ description: 'Sessions stored, subagent sessions included.' }),
      bytes: Type.Integer({ description: 'Size of the index file and its journal; 0 when off.' }),
      sources: Type.Array(HistorySource),
      cleared: Type.Optional(
        Type.Boolean({ description: 'With --clear: whether there was a file to delete.' }),
      ),
    },
    { title: 'sideby history index --json' },
  ),
  'sidechat-ask': Type.Union(
    [
      Type.Object({
        schemaVersion: Version,
        type: Type.Literal('start'),
        chat: SideChatJson,
        turn: SideTurnJson,
        receiver: Type.Optional(
          Type.Object(
            {
              account: Str,
              familyTitle: Str,
              api: Type.Boolean({ description: 'It uses its own key and address.' }),
              company: Type.Optional(Type.String({ description: 'Absent for an account with its own key.' })),
            },
            {
              description:
                "Only when another service than the session's own answers: who receives part of the session.",
            },
          ),
        ),
      }),
      Type.Object({
        schemaVersion: Version,
        type: Type.Literal('delta'),
        chat: Str,
        turn: Str,
        at: Type.Integer({ description: 'The answer is what it was up to here, then `text`.' }),
        text: Str,
        stage: Type.Optional(
          Type.Union(
            ['starting', 'waiting', 'thinking'].map((s) => Type.Literal(s)),
            {
              description:
                'No text yet, and `text` is empty: `waiting` the tool runs, `thinking` its model thinks, `starting` it is started again for the last part of the conversation.',
            },
          ),
        ),
      }),
      Type.Object({
        schemaVersion: Version,
        type: Type.Literal('step'),
        chat: Str,
        turn: Str,
        step: Type.Optional(SideStepJson),
        oldest: Type.Optional(
          Type.String({
            description: 'The first step still kept; those before it went. Absent when none is kept.',
          }),
        ),
        stepsLeftOut: Type.Integer({ description: 'How many of the first steps went so far.' }),
      }),
      Type.Object({ schemaVersion: Version, type: Type.Literal('end'), chat: Str, turn: SideTurnJson }),
    ],
    { title: 'sideby sidechat ask --json (one object per line)' },
  ),
  'sidechat-list': Type.Object(
    { schemaVersion: Version, chats: Type.Array(SideChatJson, { description: 'The last used first.' }) },
    { title: 'sideby sidechat list --json' },
  ),
  'sidechat-show': Type.Object(
    { schemaVersion: Version, chat: SideChatJson },
    { title: 'sideby sidechat show --json' },
  ),
  'sidechat-reply': Type.Object(
    {
      schemaVersion: Version,
      chat: Str,
      turn: Str,
      ask: SideAskJson,
      taken: Type.Boolean(),
      allow: Type.Optional(Type.Boolean({ description: 'With `taken`: what was answered.' })),
      code: Type.Optional(
        Type.Literal('needs-user', {
          description: 'Nothing was taken: only a person at a terminal, or in a panel, can say yes.',
        }),
      ),
    },
    { title: 'sideby sidechat reply --json' },
  ),
  'sidechat-stop': Type.Object(
    {
      schemaVersion: Version,
      stopped: Type.Boolean({
        description: 'False: nothing, or another question than --turn, was being answered.',
      }),
      chat: Type.Optional(SideChatJson),
    },
    { title: 'sideby sidechat stop --json' },
  ),
  'sidechat-remove': Type.Object(
    {
      schemaVersion: Version,
      chat: Str,
      title: Str,
      questions: Type.Integer(),
      applied: Type.Boolean(),
      rev: KeptRev,
    },
    { title: 'sideby sidechat remove --json' },
  ),
  'sidechat-keep': Type.Object(
    {
      schemaVersion: Version,
      chat: Str,
      applied: Type.Boolean(),
      cleared: Type.Optional(Type.Literal(true, { description: 'With --clear.' })),
      text: Type.Optional(Type.String({ description: 'What is kept, or would be with --yes.' })),
      line: Type.Optional(Type.String({ description: 'What to tell the session so that it reads it.' })),
      kept: Type.Optional(SideKeptJson),
      rev: KeptRev,
    },
    { title: 'sideby sidechat keep --json' },
  ),
  'sidechat-take': Type.Object(
    {
      schemaVersion: Version,
      note: Type.String({ description: 'What a conclusion is: something to consider, not an instruction.' }),
      conclusions: Type.Array(
        Type.Object({
          chat: Str,
          title: Str,
          session: SideChatJson.properties.session,
          savedAt: Str,
          taken: SideTakenJson,
          already: Type.Boolean({ description: 'It was taken before, so `text` comes only with --again.' }),
          text: Type.Optional(Str),
        }),
      ),
      retry: Type.Optional(
        Type.Array(Type.Object({ chat: Str, title: Str, code: Str, error: Str, command: Str }), {
          description:
            'Conclusions that could not be read now; they were not marked, so `command` still gets them.',
        }),
      ),
    },
    { title: 'sideby sidechat take --json' },
  ),
  'sidechat-accounts': Type.Object(
    {
      schemaVersion: Version,
      accounts: Type.Array(
        Type.Object({
          ref: Str,
          label: Str,
          family: Str,
          familyTitle: Str,
          canAnswer: Type.Boolean(),
          tools: Type.Boolean({
            description:
              'Its answer can use the tools of the session (ADR-0163): Claude Code, for a session of its own service.',
          }),
          why: Type.Optional(Type.String({ description: 'Why it cannot answer.' })),
          code: Type.Optional(
            Type.String({ description: '`why` as a code: not-signed-in, no-safe-way or api-unsupported.' }),
          ),
          command: Type.Optional(
            Type.String({ description: 'The command after which it can answer, where one does it.' }),
          ),
          api: Type.Optional(Type.Boolean({ description: 'It uses its own key and address.' })),
          fullUntil: Type.Optional(
            Type.String({ description: 'While its quota is used up: when it can be used again.' }),
          ),
          images: Type.Optional(
            Type.Literal(false, { description: 'Its tool can take no pictures in a side question.' }),
          ),
          usedPercent: Type.Optional(Type.Integer()),
          model: Type.Optional(Str),
          effort: Type.Optional(Str),
        }),
      ),
      mode: Type.Optional(
        Type.String({ description: 'With --session: its permission mode, which an answer with tools gets.' }),
      ),
      toolsWhy: Type.Optional(
        Type.Literal('folder-gone', { description: 'No tools: the folder of the session is gone.' }),
      ),
      pin: Type.Optional(SidePinJson),
      follow: Type.Optional(
        Type.Object(
          { account: Str, model: Type.Optional(Str), effort: Type.Optional(Str) },
          { description: 'Who answers when the session is followed, which is so while there is no `pin`.' },
        ),
      ),
      source: Type.Optional(
        Type.Object(
          {
            ref: Str,
            family: Str,
            familyTitle: Str,
            api: Type.Boolean({ description: 'It uses its own key and address.' }),
            known: Type.Boolean({
              description: 'False when the Account is gone, so its service is not known.',
            }),
          },
          { description: 'With --session-account: the service that sees the session already.' },
        ),
      ),
      next: Type.Optional(
        Type.String({
          description:
            'The Account the next question goes to: the `pin`, else one of the same service as the session. Absent when the user has to choose.',
        }),
      ),
      reason: Type.Optional(Type.Object({ code: Str, message: Str })),
      whole: Type.Optional(
        Type.Object(
          {
            can: Type.Boolean(),
            why: Type.Optional(
              Type.String({
                description:
                  'Why not: tool, api, account, record, version, old (quiet for longer than its prompt cache lasts), cache (the last one had to pay for all of it) or failed.',
              }),
            ),
            account: Str,
            model: Type.Optional(Str),
            effort: Type.Optional(Str),
          },
          {
            description:
              'With --session: whether the whole conversation can be read now (ADR-0156), and who then answers.',
          },
        ),
      ),
      read: Type.Optional(SideReadJson),
    },
    { title: 'sideby sidechat accounts --json' },
  ),
  'sidechat-use': Type.Object(
    {
      schemaVersion: Version,
      for: Type.String({ description: 'The Account whose service of sessions this is for.' }),
      pin: Type.Optional(SidePinJson),
      follow: Type.Optional(Type.Literal(true, { description: 'The session is followed.' })),
    },
    { title: 'sideby sidechat use --json' },
  ),
  'sidechat-models': Type.Object(
    {
      schemaVersion: Version,
      account: Str,
      models: Type.Array(
        Type.Object({
          id: Str,
          title: Type.Optional(Str),
          efforts: Type.Optional(Type.Array(Str)),
        }),
      ),
      efforts: Type.Array(Str, { description: 'For a model that names none; empty: no effort setting.' }),
      model: Type.Optional(Str),
      effort: Type.Optional(Str),
      effortInModel: Type.Optional(
        Type.Literal(true, { description: 'A model name already says the effort: give none with a model.' }),
      ),
      problem: Type.Optional(Str),
    },
    { title: 'sideby sidechat models --json' },
  ),
  send: Type.Object(
    {
      schemaVersion: Version,
      message: MessageReceipt,
      copied: Type.Boolean({
        description:
          'Whether pasteText went onto the clipboard; only tried when status is paste-needed, false otherwise.',
      }),
    },
    { title: 'sideby send --json' },
  ),
  messages: Type.Object(
    {
      schemaVersion: Version,
      messages: Type.Array(MessageReceipt, {
        description: 'Messages sideby kept, newest first (20 unless --limit says otherwise).',
      }),
    },
    { title: 'sideby messages --json' },
  ),
  'messages-inbound': Type.Object(
    {
      schemaVersion: Version,
      action: Type.Union([Type.Literal('status'), Type.Literal('accept'), Type.Literal('undo')]),
      applied: Type.Optional(Type.Boolean({ description: 'True once the change was written (or undone).' })),
      groups: Type.Optional(
        Type.Array(
          Type.Object({
            file: Str,
            accounts: Type.Array(Str, { description: 'Claude accounts whose settings.json is this file.' }),
            state: Type.Union(
              ['accept', 'hold', 'refuse', 'default', 'other', 'missing', 'blocked'].map((k) =>
                Type.Literal(k),
              ),
              {
                description:
                  'crossSessionInbound is accept, hold or refuse; default: not set (bypass sessions hold messages); other: a value sideby does not know; missing: no settings.json; blocked: cannot be changed safely (see reason).',
              },
            ),
            reason: Type.Optional(Str),
            undo: Type.Boolean({ description: 'sideby set it here and can put the earlier value back.' }),
            change: Type.Optional(
              Type.Object(
                {
                  key: Type.Literal('crossSessionInbound'),
                  from: Type.Union([Str, Type.Null()], { description: 'Its value now; null: not set.' }),
                  to: Type.Literal('accept'),
                },
                { description: 'In an accept preview: the one key this file gets and its new value.' },
              ),
            ),
          }),
          { description: 'For status, every file; for a preview, the files that would change.' },
        ),
      ),
      leftAlone: Type.Optional(
        Type.Array(
          Type.Object({
            file: Str,
            accounts: Type.Array(Str),
            state: Str,
            reason: Type.Optional(Str),
            undo: Type.Boolean(),
          }),
          {
            description:
              'In a preview: the files accept never changes (refuse, an unknown value, blocked, no settings.json), each with its reason.',
          },
        ),
      ),
      results: Type.Optional(
        Type.Array(Type.Object({ file: Str, accounts: Type.Array(Str), ok: Type.Boolean(), message: Str })),
      ),
      message: Type.Optional(Str),
    },
    { title: 'sideby messages inbound [accept|undo] --json' },
  ),
  edit: Type.Object(
    {
      schemaVersion: Version,
      ref: Str,
      family: Str,
      file: Type.String({
        description: 'The settings file as the family names it, such as `settings.json`.',
      }),
      path: Type.String({ description: 'The file inside the account directory.' }),
      target: Type.Optional(
        Type.String({ description: 'Where the file really is; only when `path` is a link.' }),
      ),
      sharedWith: Type.Array(Str, {
        description:
          'Other accounts of the family whose settings file is this same file, so a change applies to them too.',
      }),
      opened: Type.Boolean({ description: 'False with --path, which only says where the file is.' }),
      command: Type.Optional(
        Type.Array(Str, { description: 'The program and arguments that opened the file.' }),
      ),
      editor: Type.Optional(
        Type.String({
          description:
            'What opened it: `system` (the default program) or the editor from config `editor` or `--with`.',
        }),
      ),
    },
    { title: 'sideby edit --json' },
  ),
  'desktop-remove': Type.Object(
    {
      schemaVersion: Version,
      ref: Str,
      app: Str,
      appData: Type.String({ description: 'The folder that is (or would be) deleted.' }),
      removed: Type.Boolean({
        description: 'False when only the plan was shown; run again with --yes (exit 10).',
      }),
    },
    { title: 'sideby desktop grok-bot:<name> --remove --json' },
  ),
  network: Type.Object(
    {
      schemaVersion: Version,
      guard: Type.Boolean({
        description: 'Network Guard is switched on with a country allowed (`guard` in the settings file).',
      }),
      allow: Type.Array(Str, {
        description: 'Allowed countries (ISO 3166-1 alpha-2), `allow` in the settings file.',
      }),
      allowIp: Type.Array(Str, {
        description:
          'Allowed exit IP addresses, `allowIp` in the settings file: while on, a request passes only when its country is allowed and, when this is not empty, its exit address is one of these. Empty: any address.',
      }),
      active: Type.Boolean({
        description: 'It checks Launches now: switched on, a country allowed, and not in CI.',
      }),
      ci: Type.Boolean({ description: 'Running in CI, where it makes no request and checks nothing.' }),
      file: Type.Optional(
        Type.String({
          description:
            'The settings file, shared with other Network Guard tools (ADR-0099): `$XDG_CONFIG_HOME/network-guard/config.json`, default `~/.config/network-guard/config.json`.',
        }),
      ),
      problem: Type.Optional(
        Type.Object(
          {
            state: Type.Union([Type.Literal('newer'), Type.Literal('unreadable')]),
            reason: Type.String(),
          },
          {
            description:
              'The settings file cannot be used: newer (a format this sideby does not know; update sideby) or unreadable. Claude and Codex subscription Launches are refused meanwhile, and `guard` and `allow` read off.',
          },
        ),
      ),
      targets: Type.Array(
        Type.Object({
          url: Type.String({ description: 'The `/cdn-cgi/trace` address asked.' }),
          accounts: Type.Array(Str, { description: 'Refs of the accounts checked at this address.' }),
          status: Type.Union(
            [
              Type.Literal('ok'),
              Type.Literal('blocked'),
              Type.Literal('unknown'),
              Type.Literal('not-checked'),
            ],
            {
              description:
                'ok: the country is allowed; blocked: it is not; unknown: the last check could not tell (it blocks); not-checked: no result yet.',
            },
          ),
          loc: Type.Optional(
            Type.String({ description: 'The country the vendor sees, from the newest result.' }),
          ),
          checkedAt: Type.Optional(Type.String({ description: 'When the newest result was asked (ISO).' })),
          error: Type.Optional(Type.String({ description: 'Why the newest check could not tell.' })),
          ipChanged: Type.Boolean({
            description: 'The exit address changed in the last day (a notice only).',
          }),
          blockedByIp: Type.Boolean({
            description: 'Blocked because the exit address is not in `allowIp` while the country is allowed.',
          }),
        }),
      ),
      accounts: Type.Array(
        Type.Object({
          ref: Str,
          url: Type.Optional(Type.String({ description: 'The address this account is checked at.' })),
          skip: Type.Optional(
            Type.Union(
              [
                Type.Literal('not-covered'),
                Type.Literal('third-party'),
                Type.Literal('at-launch'),
                Type.Literal('api'),
              ],
              {
                description:
                  'api: an API account, never checked; third-party: an endpoint set to a third party, not checked; at-launch: no longer given.',
              },
            ),
          ),
        }),
      ),
    },
    { title: 'sideby network [check] --json' },
  ),
  'network-diagnose': Type.Object(
    {
      schemaVersion: Version,
      checkedAt: Type.String({
        description: 'When this offline diagnosis ran (ISO), not the Guard cache time.',
      }),
      platform: Type.Optional(
        Type.Union([Type.Literal('darwin'), Type.Literal('linux'), Type.Literal('other')], {
          description: 'Which system reader ran. On linux the system proxy reports error not-applicable.',
        }),
      ),
      system: Type.Object({
        warp: Type.Object({
          status: NetworkProbeStatus,
          state: Type.Union([
            Type.Literal('connected'),
            Type.Literal('disconnected'),
            Type.Literal('unknown'),
          ]),
          networkHealthy: Type.Optional(Type.Boolean()),
          error: Type.Optional(Str),
        }),
        proxy: Type.Object({
          status: NetworkProbeStatus,
          pacEnabled: Type.Boolean(),
          autoDiscoveryEnabled: Type.Boolean(),
          protocols: Type.Array(
            Type.Object({
              protocol: Type.Union([Type.Literal('http'), Type.Literal('https'), Type.Literal('socks')]),
              enabled: Type.Boolean(),
              host: Type.Optional(
                Type.String({ description: 'Loopback only; every other host is redacted.' }),
              ),
              port: Type.Optional(Type.Integer()),
            }),
          ),
          exceptionCount: Type.Optional(Type.Integer()),
          error: Type.Optional(Str),
        }),
        dns: Type.Object({
          status: NetworkProbeStatus,
          nameservers: Type.Array(Str),
          error: Type.Optional(Str),
        }),
        route: Type.Object({
          status: NetworkProbeStatus,
          interface: Type.Optional(Str),
          gateway: Type.Optional(Str),
          error: Type.Optional(Str),
        }),
      }),
      localProxyCandidates: Type.Array(
        Type.Object({
          label: Type.String({
            description: 'The common configuration for this port, not an identified process.',
          }),
          protocol: Str,
          host: Str,
          port: Type.Integer(),
          reachable: Type.Boolean({ description: 'TCP connect only; not proof of upstream connectivity.' }),
          error: Type.Optional(Str),
          processProxy: Type.Optional(
            Type.Union([Type.Literal('HTTPS_PROXY'), Type.Literal('ALL_PROXY')], {
              description: 'This 127.0.0.1 port is the one the process proxy variable names.',
            }),
          ),
        }),
      ),
      targets: Type.Array(
        Type.Object({
          url: Type.String({
            description: 'The Guard trace address whose cached result is shown; it is not requested.',
          }),
          proxy: Type.String({
            description: 'Selected proxy reduced to scheme, hostname and port, or direct/invalid.',
          }),
          guardSupport: Type.Union(
            [
              Type.Literal('direct'),
              Type.Literal('http-connect'),
              Type.Literal('unsupported'),
              Type.Literal('invalid'),
            ],
            { description: 'Guard supports direct and HTTP CONNECT; SOCKS/HTTPS proxies are unsupported.' },
          ),
          listener: Type.Union(
            [
              Type.Null(),
              Type.Object({
                host: Str,
                port: Type.Integer(),
                reachable: Type.Boolean({
                  description: 'TCP connect only; not proof that the proxy protocol works.',
                }),
                error: Type.Optional(Str),
              }),
            ],
            {
              description:
                'Local loopback TCP listener only; null for direct, remote or invalid proxies, and non-HTTP proxies without an explicit port.',
            },
          ),
          guard: Type.Object({
            status: Type.Union([
              Type.Literal('ok'),
              Type.Literal('blocked'),
              Type.Literal('unknown'),
              Type.Literal('not-checked'),
            ]),
            loc: Type.Optional(Str),
            checkedAt: Type.Optional(Type.String({ description: 'When the cached Guard check ran (ISO).' })),
            error: Type.Optional(Str),
          }),
        }),
      ),
    },
    { title: 'sideby network diagnose --json' },
  ),
  'network-set': Type.Object(
    {
      schemaVersion: Version,
      changed: Type.Boolean(),
      applied: Type.Boolean({
        description: 'False when only the change was shown; run again with --yes (exit 10).',
      }),
      file: Type.String({
        description: 'The settings file changed (ADR-0099: the shared Network Guard file).',
      }),
      before: Type.Object({ guard: Type.Boolean(), allow: Type.Array(Str), allowIp: Type.Array(Str) }),
      after: Type.Object({ guard: Type.Boolean(), allow: Type.Array(Str), allowIp: Type.Array(Str) }),
      exits: Type.Optional(
        Type.Array(
          Type.Object({
            url: Type.String({ description: 'The `/cdn-cgi/trace` address asked.' }),
            ip: Type.Optional(Type.String({ description: 'The exit address it saw now.' })),
            loc: Type.Optional(Type.String({ description: 'The country it saw now.' })),
            error: Type.Optional(Type.String({ description: 'Why it could not tell.' })),
          }),
          {
            description:
              '`ip lock` only: what each trace address saw now; every address found is added (two when the proxy sends the vendors through different nodes).',
          },
        ),
      ),
    },
    { title: 'sideby network on|off|allow|ip lock|add|remove|clear --json' },
  ),
  'network-ip': Type.Object(
    {
      schemaVersion: Version,
      allowIp: Type.Array(Str, {
        description: 'Allowed exit IP addresses (`allowIp` in the settings file); empty: any address.',
      }),
      guard: Type.Boolean({ description: 'Network Guard is switched on; the list applies only then.' }),
      active: Type.Boolean({ description: 'It checks Launches now: on and not in CI.' }),
      file: Type.String({ description: 'The shared settings file.' }),
      problem: Type.Optional(
        Type.Object({
          state: Type.Union([Type.Literal('newer'), Type.Literal('unreadable')]),
          reason: Type.String(),
        }),
      ),
    },
    { title: 'sideby network ip --json' },
  ),
  unattended: Type.Object(
    {
      schemaVersion: Version,
      on: Type.Boolean({ description: 'Unattended Mode is on now.' }),
      reason: Type.Union(
        [
          Type.Literal('slot'),
          Type.Literal('manual'),
          Type.Literal('session'),
          Type.Literal('paused'),
          Type.Literal('off'),
        ],
        {
          description:
            'slot: a Slot of the Schedule turned it on; manual: the user did; session: only this session, started with --unattended; paused: off until the current Slot ends; off.',
        },
      ),
      until: Type.Optional(
        Type.String({
          description:
            'When it turns off (on), or when the pause ends (paused); ISO. Absent for a session alone, and when the Schedule covers every hour (on with no end, or paused until `on`).',
        }),
      ),
      slot: Type.Optional(
        Type.String({ description: 'The Slot it is in: its name, or its days and times when it has none.' }),
      ),
      slotNumber: Type.Optional(
        Type.Integer({ description: 'That Slot’s number in `schedule`, from 1.', minimum: 1 }),
      ),
      next: Type.Optional(
        Type.Object(
          {
            at: Type.String({ description: 'ISO.' }),
            slot: Str,
            slotNumber: Type.Optional(Type.Integer({ minimum: 1 })),
          },
          { description: 'The next time a Slot turns it on by itself.' },
        ),
      ),
      configured: Type.Boolean({
        description:
          'The config has an `unattended` section, so sideby adds its hook to the Claude and Codex sessions it starts.',
      }),
      schedule: Type.Array(UnattendedSlotSchema, {
        description: 'Config `unattended.schedule`, numbered from 1.',
      }),
      answerWait: Type.Union([Type.Integer({ minimum: 1, maximum: 120 }), Type.Null()], {
        description:
          'Answer Wait (ADR-0077): minutes a question or permission prompt shown in a Claude session sideby started waits for a person before, with Unattended Mode on, the session goes on without an answer. null: never. 10 when config `unattended.answerWait` is not set. Change it with `sideby unattended wait <minutes>|off`.',
      }),
      askWhileHere: Type.Boolean({
        description:
          'When true, Schedule Slots ask normally while the local macOS graphical console has recent activity (ADR-0094).',
      }),
      askWhileHerePrompt: Type.Optional(
        Type.Boolean({
          description:
            'Present and true when an existing non-empty Schedule has not yet recorded an explicit `askWhileHere` choice on a local desktop (ADR-0094).',
        }),
      ),
      whenAway: Type.Object(
        {
          enabled: Type.Boolean(),
          idleMinutes: Type.Integer({ minimum: 1 }),
        },
        {
          description:
            'Whether Unattended Mode turns on automatically outside a Slot when the local macOS screen has been locked for 5 minutes or idle for `idleMinutes` (ADR-0094, ADR-0100).',
        },
      ),
      presence: Type.Object(
        {
          state: Type.Union([Type.Literal('here'), Type.Literal('away'), Type.Literal('unknown')]),
          reason: Type.Union([
            Type.Literal('active'),
            Type.Literal('locked'),
            Type.Literal('locked-briefly'),
            Type.Literal('idle'),
            Type.Literal('not-local'),
            Type.Literal('probe-blocked'),
            Type.Literal('probe-failed'),
          ]),
          source: Type.Union([Type.Literal('macos'), Type.Literal('none')]),
          checkedAt: Str,
          idleSeconds: Type.Optional(Type.Integer({ minimum: 0 })),
          locked: Type.Optional(Type.Boolean()),
        },
        { description: 'Local Desktop Presence probe reading used to interpret policy (ADR-0094).' },
      ),
      effective: Type.Object(
        {
          state: Type.Union([Type.Literal('asking'), Type.Literal('paused'), Type.Literal('unattended')]),
          askNormally: Type.Boolean(),
          reason: Type.Union([
            Type.Literal('manual'),
            Type.Literal('session'),
            Type.Literal('slot'),
            Type.Literal('slot-locked'),
            Type.Literal('slot-idle'),
            Type.Literal('here-in-slot'),
            Type.Literal('probe-failed'),
            Type.Literal('paused'),
            Type.Literal('away-locked'),
            Type.Literal('away-idle'),
            Type.Literal('off'),
          ]),
          until: Type.Optional(Str),
        },
        {
          description:
            'Effective unattended outcome combining Unattended Policy and Desktop Presence (`ADR-0094`), keeping manual `until` separate from overlapping later Slots.',
        },
      ),
      pending: Type.Integer({ description: 'Open Pending Decisions (`sideby unattended pending`).' }),
      attended: Type.Array(
        Type.Object({
          sessionId: Str,
          family: Str,
          account: Type.Optional(Str),
          cwd: Type.Optional(Str),
          since: Type.String({
            format: 'date-time',
            description: 'When someone first typed into it after it last stopped counting.',
          }),
          until: Type.String({
            format: 'date-time',
            description: '30 minutes after the last prompt someone typed into it.',
          }),
        }),
        {
          description:
            'Attended Sessions (ADR-0075): Claude sessions sideby started that someone typed into within the last 30 minutes. They ask as usual while the mode stays on for every other session. Latest `until` first. Read-only: only a prompt typed into the session sets it.',
        },
      ),
      coverage: Type.Record(
        Str,
        Type.Union([Type.Literal('covered'), Type.Literal('needs-trust'), Type.Literal('not-covered')]),
        {
          description:
            'Per family: covered (sessions get the hook), needs-trust (Codex runs it once the user trusts it in /hooks), not-covered (no hook sideby can add, not yet set up for agy or grok, or the feature was never used).',
        },
      ),
      agySetup: Type.Optional(
        Type.Object(
          {
            status: Type.Union([Type.Literal('enabled'), Type.Literal('ready'), Type.Literal('blocked')]),
            file: Str,
            message: Str,
          },
          {
            description:
              'Antigravity CLI global hooks.json status (ADR-0089): enabled once `sideby unattended setup agy --yes` added `sideby-unattended`, ready when it can be added, blocked with what to fix.',
          },
        ),
      ),
      grokSetup: Type.Optional(
        Type.Object(
          {
            status: Type.Union([Type.Literal('enabled'), Type.Literal('ready'), Type.Literal('blocked')]),
            file: Str,
            message: Str,
          },
          {
            description:
              'Grok Build hook file status (ADR-0104): enabled once `sideby unattended setup grok --yes` added `~/.grok/hooks/sideby-unattended.json`, ready when it can be added, blocked with what to fix.',
          },
        ),
      ),
      slotEnd: Type.Optional(
        Type.String({
          description:
            'When `on --slot-end` would end: the end of the current or next Slot, when that is within 72 hours; ISO.',
        }),
      ),
      manual: Type.Optional(
        Type.Object(
          {
            mode: Type.Union([Type.Literal('on'), Type.Literal('pause')]),
            until: Type.Optional(
              Type.String({
                description:
                  'ISO. Absent only for a pause made while the Schedule covers every hour: it lasts until `on`.',
              }),
            ),
            at: Type.String({ description: 'When the user chose it; ISO.' }),
          },
          { description: 'The manual state in effect now: on until, or paused until.' },
        ),
      ),
      problem: Type.Optional(
        Type.String({
          description:
            'Why sideby cannot keep its state: `<state>/unattended` is a link, someone else’s, or writable by others. Says what to do.',
        }),
      ),
      changed: Type.Optional(
        Type.Boolean({ description: 'Set by on, off, schedule and wait changes: whether anything changed.' }),
      ),
      undo: Type.Optional(
        Type.String({ description: 'The command that puts back what the change replaced.' }),
      ),
    },
    { title: 'sideby unattended [on|off|schedule …|wait …] --json' },
  ),
  'unattended-setup': Type.Object(
    { schemaVersion: Version, family: Str, applied: Type.Boolean(), plan: QuotaSetupPlan },
    { title: 'sideby unattended setup --json' },
  ),
  'unattended-teardown': Type.Object(
    { schemaVersion: Version, family: Str, ok: Type.Boolean(), message: Str, diff: Type.Optional(Str) },
    { title: 'sideby unattended teardown --json' },
  ),
  'unattended-pending': Type.Object(
    {
      schemaVersion: Version,
      pending: Type.Array(PendingRow, {
        description:
          "Open Pending Decisions, oldest first; with --all the done ones too; with --project only that Project's.",
      }),
      projects: Type.Array(PendingProject, {
        description:
          'Each Project with a listed one, as the Panel orders them: those with an open one first (the newest open one first), then the rest by their newest one, the one without a folder last.',
      }),
      done: Type.Optional(
        Type.Array(Str, {
          description: '`pending done`: the ids this call marked done (not ones done already).',
        }),
      ),
      reopened: Type.Optional(
        Type.Array(Str, {
          description: '`pending reopen`: the ids this call opened again (not ones open already).',
        }),
      ),
      seen: Type.Optional(
        Type.Array(Str, { description: '`pending seen`: the ids this call marked seen (they stay open).' }),
      ),
      unseen: Type.Optional(
        Type.Array(Str, {
          description: '`pending seen --undo`: the ids this call counts as not seen again.',
        }),
      ),
      urgent: Type.Optional(
        Type.Object(
          {
            total: Type.Integer({
              minimum: 0,
              description: 'Urgent ones (with --project, in that Project).',
            }),
            unseen: Type.Integer({ minimum: 0, description: 'Urgent ones not marked seen.' }),
          },
          {
            description:
              'The urgent Pending Decisions (ADR-0125): open, nothing typed in their session since, and waiting for the user to allow an action. With --urgent, `pending` lists only them.',
          },
        ),
      ),
    },
    {
      title:
        'sideby unattended pending [--project <name>] [done <id>|--ids|--all|--replied] [reopen <id>|--ids] --json',
    },
  ),
  'unattended-defer': Type.Object(
    {
      schemaVersion: Version,
      decision: PendingDecision,
      attachTo: Type.Optional(
        Type.String({
          description:
            "The open Pending Decision of the same session, kept within the last 15 minutes, that this one is attached to (the record's own `attachTo`, ADR-0126).",
        }),
      ),
      eval: Type.Optional(
        Type.Literal(true, {
          description:
            'SIDEBY_EVAL=1: an eval run, so nothing was kept; `decision` is what would have been, with an empty id (ADR-0126).',
        }),
      ),
    },
    { title: 'sideby unattended defer "<text>" --json' },
  ),
  progress: Type.Object(
    {
      schemaVersion: Version,
      action: Type.Union([Type.Literal('status'), Type.Literal('on'), Type.Literal('off')]),
      on: Type.Boolean({
        description:
          'Progress Reminders are on: a Claude session sideby starts that waits on background work tells the user every `every` minutes what it waits for (spec §3.42).',
      }),
      every: Type.Optional(
        Type.Integer({
          description: 'Minutes between reminders, config `progress.every`; absent while off.',
        }),
      ),
      defaultEvery: Type.Optional(
        Type.Integer({ description: 'What `on` picks without --every (status only).' }),
      ),
      choices: Type.Optional(
        Type.Array(Type.Integer(), { description: 'The intervals the Panel offers (status only).' }),
      ),
      families: Type.Optional(
        Type.Array(Str, {
          description:
            'Families whose sessions get reminders (status only); Codex has no hook that can wake a session.',
        }),
      ),
      changed: Type.Optional(Type.Boolean({ description: 'on and off: whether the config changed.' })),
      before: Type.Optional(
        Type.Integer({ description: 'on and off: the interval before, when it was on.' }),
      ),
      undo: Type.Optional(
        Type.String({ description: 'on and off: the command that puts back what was there.' }),
      ),
      message: Type.Optional(Type.String({ description: 'on and off: one line for the user.' })),
    },
    { title: 'sideby progress [on|off] --json' },
  ),
  trust: Type.Object(
    {
      schemaVersion: Version,
      action: Type.Literal('status'),
      on: Type.Boolean({
        description:
          'Config `claude.carryTrust` (spec §3.43): before sideby starts an interactive Claude session, an account that does not trust the folder gets the trust another Claude account already gave it.',
      }),
      carried: Type.Array(
        Type.Object({
          account: Type.String({ description: 'The account that got the trust mark.' }),
          path: Type.String({ description: 'The folder the mark is for, as sideby wrote it.' }),
          from: Type.String({ description: 'The account whose trust was copied.' }),
          at: Type.String({ description: 'When (ISO time).' }),
        }),
        { description: 'The marks sideby copied and `sideby trust undo` can take back, oldest first.' },
      ),
      dir: Type.Optional(
        Type.String({
          description: 'The folder asked about (its real path); only while on. Nothing is read while off.',
        }),
      ),
      root: Type.Optional(
        Type.Object(
          {
            kind: Type.Union([Type.Literal('git'), Type.Literal('folder'), Type.Literal('unclear')], {
              description:
                '`git`: trust is kept for the main checkout `path`; `folder`: the folder or a parent counts; `unclear`: sideby cannot tell from the files and copies nothing.',
            }),
            path: Type.Optional(Type.String()),
            why: Type.Optional(Type.String({ description: 'With `unclear`: why.' })),
          },
          { description: 'Where Claude Code looks trust up for the folder; only while on.' },
        ),
      ),
      accounts: Type.Optional(
        Type.Array(
          Type.Object({
            ref: Str,
            trusts: Type.Optional(
              Type.Boolean({
                description:
                  'Whether this account trusts the folder; absent when sideby cannot tell (`problem`).',
              }),
            ),
            problem: Type.Optional(
              Type.String({ description: 'Why its .claude.json cannot be read; names the path only.' }),
            ),
            carryFrom: Type.Optional(
              Type.String({ description: 'Starting this account here copies the trust of this account.' }),
            ),
          }),
          { description: 'Each Claude account and its trust of the folder (booleans only); only while on.' },
        ),
      ),
    },
    { title: 'sideby trust [--dir <path>] --json' },
  ),
  speed: Type.Object(
    {
      schemaVersion: Version,
      hosts: Type.Array(
        Type.Object({
          family: Type.String(),
          title: Type.String(),
          status: Type.Union(
            [Type.Literal('on'), Type.Literal('off'), Type.Literal('partly'), Type.Literal('unsupported')],
            {
              description:
                'on: sessions show the output speed (Grok: every account setup can change has it; one that keeps its own status line shows no speed); off: they could, once turned on or set up; partly: some Grok accounts have it and setup can add it to the others; unsupported: this AI cannot show it yet.',
            },
          ),
          how: Type.String({ description: 'Where it shows, or what to do next.' }),
          accounts: Type.Optional(
            Type.Array(SpeedAccount, { description: "Grok Build: each account's status line." }),
          ),
          problem: Type.Optional(
            Type.String({
              description: 'Grok Build: why setup cannot run now, such as sideby missing from PATH.',
            }),
          ),
        }),
        { description: 'Each AI you have an account of (spec §3.52, ADR-0109).' },
      ),
    },
    { title: 'sideby speed --json' },
  ),
  // ADR-0135: not an output: the optional file any tool may write for sideby to read.
  'skill-hints': Type.Object(
    {
      schemaVersion: Version,
      skills: Type.Record(
        Type.String({ pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' }),
        Type.Object({
          when: Type.Optional(
            Type.String({
              description: "One line on when to use it; shown in place of the skill's description.",
            }),
          ),
          say: Type.Optional(Type.String({ description: 'An example of what to type.' })),
          note: Type.Optional(Type.String({ description: 'Anything else worth knowing.' })),
          installedAt: Type.Optional(
            Type.String({
              pattern: '^\\d{4}-\\d{2}-\\d{2}$',
              description: 'When it was added, in place of the date of its folder.',
            }),
          ),
          scene: Type.Optional(
            Type.String({
              description: 'What kind of work it is for (at most 60 characters).',
            }),
          ),
          moments: Type.Optional(
            Type.Array(Str, {
              description:
                'When it fits: `turn-finished`, `returned` (the reply waited over 15 minutes) or `new-session`. Orca offers it on a session that waits, after the skills the user calls most. Unknown values are skipped.',
            }),
          ),
        }),
        { description: "By skill name (the SKILL.md's `name`, else its folder's name)." },
      ),
      flowName: Type.Optional(
        Type.String({ description: 'What to call the flow among the workflows (at most 60 characters).' }),
      ),
      ...SkillGuide,
      flow: Type.Optional(
        Type.Array(SkillBranchFile, { description: 'How the user works, step by step, in display order.' }),
      ),
    },
    {
      title: '<config dir>/skill-hints.json',
      description:
        'ADR-0135, spec §3.61: an optional hint file for `sideby skills list`, which any tool (or you) may write; sideby only reads it. Unknown keys are skipped, texts are cut at 400 characters, and a file over 1 MB or not of this shape is not used.',
    },
  ),
  'skills-workflow': Type.Object(
    {
      schemaVersion: Version,
      action: Type.Literal('workflow'),
      workflows: Type.Array(SkillWorkflowRow, {
        description: 'Those that hold a skill found here, yours first.',
      }),
      current: Type.Optional(Type.String({ description: 'The one shown in this folder.' })),
      chosen: Type.Optional(Type.String({ description: 'config `skillWorkflow`; absent, sideby picks.' })),
      to: Type.Optional(Type.String({ description: 'The id asked for, or `auto`.' })),
      previous: Type.Optional(Type.String({ description: 'What was chosen before, or `auto`.' })),
      changed: Type.Boolean(),
      applied: Type.Boolean(),
    },
    { title: 'sideby skills workflow --json' },
  ),
  'skills-manual': Type.Object(
    {
      schemaVersion: Version,
      action: Type.Literal('manual'),
      chosen: Type.Array(Str, { description: 'config `manualSkills` as it is now.' }),
      skills: Type.Array(
        Type.Object({
          name: Str,
          manualBy: ManualBy,
          hides: Type.Record(Str, Type.Boolean(), {
            description: 'By Family id, each Host that loads it: whether its AI does not see it.',
          }),
        }),
        { description: 'Every manual skill found in the folder.' },
      ),
      notHere: Type.Array(Str, {
        description: 'Names in `chosen` with no skill in the folder; ignored there.',
      }),
      names: Type.Optional(
        Type.Array(Str, { description: 'The skills asked for, as `skills list` names them.' }),
      ),
      off: Type.Optional(Type.Boolean({ description: '`--off`: the AI may use them too.' })),
      changes: Type.Optional(Type.Array(Str, { description: 'Those of `names` that change, or changed.' })),
      changesInfo: Type.Optional(
        Type.Array(
          Type.Object({
            name: Str,
            hides: Type.Record(Str, Type.Boolean(), {
              description:
                'By Family id, each Host that loads it: whether its AI does not see it after the change.',
            }),
          }),
          { description: 'What the change does to each of `changes`, a preview too.' },
        ),
      ),
      changed: Type.Boolean(),
      applied: Type.Boolean(),
    },
    { title: 'sideby skills manual --json' },
  ),
  'skills-anywhere': Type.Object(
    {
      schemaVersion: Version,
      action: Type.Literal('anywhere'),
      anywhere: Type.Object(
        { claude: Type.Boolean(), agy: Type.Boolean() },
        {
          description:
            'Per AI, whether a skill named behind other text in an Orca Chat runs (ADR-0177). claude: Orca started a Claude Chat through sideby in the last 30 days. agy: `sideby skills anywhere setup agy --yes` added its hook.',
        },
      ),
    },
    { title: 'sideby skills anywhere --json' },
  ),
  'skills-anywhere-setup': Type.Object(
    { schemaVersion: Version, family: Str, applied: Type.Boolean(), plan: QuotaSetupPlan },
    { title: 'sideby skills anywhere setup --json' },
  ),
  'skills-anywhere-teardown': Type.Object(
    { schemaVersion: Version, family: Str, ok: Type.Boolean(), message: Str, diff: Type.Optional(Str) },
    { title: 'sideby skills anywhere teardown --json' },
  ),
  'skill-workflow': Type.Object(
    {
      schemaVersion: Version,
      name: Type.Optional(
        Type.String({ description: 'What to call it (at most 60 characters); without it, its id.' }),
      ),
      flowIntro: SkillGuide.flowIntro,
      flow: Type.Array(SkillBranchFile, { minItems: 1, description: 'The steps, in display order.' }),
    },
    {
      title: '<config dir>/workflows/<id>.json',
      description:
        'ADR-0141, spec §3.61: a workflow of your own, one file each, which you or any tool may write; sideby only reads it. The file name (lowercase letters, digits and dashes; not `auto` or `mine`) is its id.',
    },
  ),
  'skills-list': Type.Object(
    {
      schemaVersion: Version,
      action: Type.Literal('list'),
      family: Type.Optional(
        Type.String({ description: 'The one Family asked for (`--family`, or that of `--account`).' }),
      ),
      dir: Type.Object({
        path: Str,
        checkout: Type.Optional(
          Type.String({
            description: 'The git checkout the folder lies in; its skill folders are read too.',
          }),
        ),
      }),
      families: Type.Array(
        Type.Object({
          id: Str,
          title: Str,
          account: Type.String({ description: 'The Account whose folders were read.' }),
          known: Type.Boolean({
            description: "False when sideby does not know where this Host keeps skills (a plugin's Family).",
          }),
          lookedIn: Type.Array(Str, { description: 'The folders this Host reads, missing ones included.' }),
          invocation: Type.Optional(
            Type.String({ description: 'What a user types there, with `<name>` for the name.' }),
          ),
        }),
      ),
      skills: Type.Array(
        Type.Object({
          name: Str,
          hint: Type.Optional(Type.String({ description: 'One line on when to use it.' })),
          hintFrom: Type.Optional(
            Type.Union([Type.Literal('file'), Type.Literal('description')], {
              description: "The hint file's `when`, or the skill's own description.",
            }),
          ),
          description: Type.Optional(
            Type.String({
              description: "The skill's own description, only where `hint` is the hint file's.",
            }),
          ),
          say: Type.Optional(Type.String({ description: 'An example of what to type (hint file).' })),
          note: Type.Optional(Str),
          installedAt: Type.Optional(
            Type.String({ description: 'A day (hint file) or when the folder was made (ISO time).' }),
          ),
          installedFrom: Type.Optional(
            Type.Union([Type.Literal('file'), Type.Literal('folder')], {
              description: "Where `installedAt` comes from: the hint file, or the folder's own date.",
            }),
          ),
          scene: Type.Optional(Type.String({ description: 'What kind of work it is for (hint file).' })),
          moments: Type.Optional(
            Type.Array(Type.Union(['returned', 'turn-finished', 'new-session'].map((k) => Type.Literal(k))), {
              description: 'When to suggest it (hint file).',
            }),
          ),
          manual: Type.Boolean({ description: 'Its SKILL.md says only the user calls it.' }),
          manualBy: Type.Optional(ManualBy),
          aiOnly: Type.Boolean({ description: 'Its SKILL.md says only the AI calls it.' }),
          inProject: Type.Boolean({ description: 'Found in a folder of the project.' }),
          origins: Type.Array(Str, { description: 'Every folder it was found in; the first describes it.' }),
          families: Type.Record(
            Str,
            Type.Object({
              state: Type.Union(
                ['listed', 'name-only', 'on-demand', 'off', 'missing'].map((k) => Type.Literal(k)),
                {
                  description:
                    '`listed` as usual; `name-only` without its description; `on-demand`: hidden from the AI, a user still calls it; `off` in the folder; `missing`: this Host does not load it. Skill Scopes and `repoSkills` count only in sessions sideby starts.',
                },
              ),
              why: Type.Optional(
                Type.Union(
                  ['folders', 'header', 'scope', 'repo', 'excluded', 'manual'].map((k) => Type.Literal(k)),
                  {
                    description:
                      'Why it is not `listed`: `folders`: in none this Host reads; `header`: its SKILL.md lacks the header or description this Host needs; `scope`: a Skill Scope; `repo`: config `repoSkills`; `excluded`: an `exclude` list the Host reads; `manual`: config `manualSkills`.',
                  },
                ),
              ),
              invocation: Type.Optional(
                Type.String({ description: 'What the user types there; absent when that would do nothing.' }),
              ),
              say: Type.Optional(Type.String({ description: "The hint file's example as typed there." })),
              manual: Type.Optional(
                Type.Literal(true, { description: 'This Host waits for the user to call it.' }),
              ),
              hides: Type.Optional(
                Type.Boolean({
                  description:
                    'Only with `manualBy`: whether the AI there does not see it (config `manualSkills`: in sessions sideby starts).',
                }),
              ),
            }),
            { description: 'By Family id, each known Host in `families`.' },
          ),
        }),
        { description: 'Newest first. With one Family asked for, only what it loads (`off` ones included).' },
      ),
      total: Type.Integer({ description: 'How many there are before `--limit`.' }),
      workflow: Type.Optional(Type.String({ description: 'The workflow `flow` is of (ADR-0141).' })),
      workflows: Type.Optional(
        Type.Array(SkillWorkflowRow, { description: 'All that can be chosen here, yours first.' }),
      ),
      ...SkillGuide,
      usageKnown: Type.Optional(
        Type.Boolean({
          description:
            'With `--untried`: false when there is no Session History to look in; `skills` is then empty.',
        }),
      ),
      elsewhere: Type.Integer({
        description: 'With one Family asked for: how many more skills only other Hosts load.',
      }),
      hintFile: Type.Object({
        path: Str,
        state: Type.Union(['missing', 'read', 'invalid'].map((k) => Type.Literal(k))),
      }),
      problems: Type.Array(Str, {
        description: 'Files or folders that could not be read; the rest is listed.',
      }),
    },
    {
      title:
        'sideby skills list [--dir <path>] [--family <id>] [--account <a>] [--untried] [--limit <n>] --json',
      description: 'ADR-0135, spec §3.61: the skills a session in the folder can use, Host by Host.',
    },
  ),
  'skills-apply': Type.Object(
    {
      schemaVersion: Version,
      action: Type.Union([Type.Literal('apply'), Type.Literal('off')]),
      applied: Type.Boolean({
        description: 'True when files were changed; false when only shown (exit 10) or nothing to do.',
      }),
      changed: Type.Boolean({ description: 'Whether there is (or was) anything to change.' }),
      plans: Type.Array(RepoFilesPlanJson(false), {
        description: 'Each Host that reads a skill file from the checkouts, after the change when applied.',
      }),
      written: Type.Array(Str, { description: 'Checkouts whose file sideby wrote.' }),
      removed: Type.Array(Str, { description: 'Checkouts whose file sideby removed.' }),
      failed: Type.Array(
        Type.Object({ checkout: Str, error: Type.String({ description: 'What failed and what to do.' }) }),
        {
          description: 'Checkouts sideby could not change (then exit 1); the others were still changed.',
        },
      ),
      error: Type.Optional(Type.String({ description: 'Set with exit 1: what failed and what to do.' })),
      code: Type.Optional(Type.Literal('write-failed')),
    },
    { title: 'sideby skills apply [--dir <path>] [--off] [--yes] --json' },
  ),
  'speed-setup': Type.Object(
    {
      schemaVersion: Version,
      action: Type.Union([Type.Literal('setup'), Type.Literal('teardown')]),
      family: Type.String(),
      applied: Type.Boolean({
        description:
          'True when files were changed; false when only the change was shown (exit 10) or nothing could be.',
      }),
      plan: Type.Object({
        status: Type.Union([Type.Literal('ready'), Type.Literal('enabled'), Type.Literal('blocked')], {
          description:
            'ready: there is something to change (shown in diff); enabled: nothing left to do; blocked: see message and each account.',
        }),
        message: Type.String(),
        diff: Type.String({ description: 'The lines added or removed per file; never a line of your own.' }),
        accounts: Type.Array(SpeedAccount),
        changed: Type.Optional(Type.Boolean()),
        accountsChanged: Type.Optional(
          Type.Array(Type.String(), {
            description:
              'After --yes: the accounts this call changed. Passing them to the opposite command undoes only them.',
          }),
        ),
      }),
    },
    { title: 'sideby speed setup|teardown grok [<account>...] --json' },
  ),
  'trust-set': Type.Object(
    {
      schemaVersion: Version,
      action: Type.Union([Type.Literal('on'), Type.Literal('off')]),
      on: Type.Boolean({ description: 'Whether config `claude.carryTrust` is on now.' }),
      changed: Type.Boolean(),
      applied: Type.Boolean({
        description: 'False when only the change was shown; run again with --yes (exit 10).',
      }),
      before: Type.Boolean(),
      after: Type.Boolean(),
      file: Type.String({ description: 'The config file changed.' }),
    },
    { title: 'sideby trust on|off --json' },
  ),
  'trust-undo': Type.Object(
    {
      schemaVersion: Version,
      action: Type.Literal('undo'),
      applied: Type.Boolean({
        description: 'False when only shown (exit 10 when something would be taken back); true with --yes.',
      }),
      items: Type.Array(
        Type.Object({
          id: Type.String({ description: 'The carry record; the Panel confirms only the ids it showed.' }),
          account: Str,
          path: Type.String({ description: 'The folder the mark is for.' }),
          from: Type.String({ description: 'The account whose trust was copied.' }),
          at: Type.String({ description: 'When it was copied (ISO time).' }),
          status: Type.Union(
            [
              Type.Literal('undo'),
              Type.Literal('undone'),
              Type.Literal('changed'),
              Type.Literal('gone'),
              Type.Literal('blocked'),
              Type.Literal('busy'),
            ],
            {
              description:
                '`undo`: would be taken back; `undone`: taken back; `changed`: the mark changed since sideby wrote it, left alone; `gone`: the file is gone; `blocked`/`busy`: not changed (`why`), kept for another try.',
            },
          ),
          why: Type.Optional(Type.String()),
        }),
      ),
    },
    { title: 'sideby trust undo --json' },
  ),
  memory: Type.Object(
    {
      schemaVersion: Version,
      action: Type.Literal('status'),
      on: Type.Boolean({
        description:
          "Config `claude.shareMemory` (spec §3.44): Claude sessions sideby starts in other accounts read and write the main account's memory for their project, and `sideby doctor --fix` moves memory an account wrote on its own into the main account.",
      }),
      main: Type.String({ description: "The main account's folder that holds every project's memory." }),
      folded: Type.Array(
        Type.Object({
          account: Type.String({ description: 'The account the memory came from.' }),
          project: Type.String({ description: 'The project folder name under projects/.' }),
          files: Type.Number({ description: 'How many files reached the main account.' }),
          at: Type.String({ description: 'When (ISO time).' }),
        }),
        { description: 'What `sideby doctor --fix` moved into the main account, oldest first.' },
      ),
      dir: Type.Optional(
        Type.Object(
          {
            path: Type.String({ description: 'The folder asked about (its real path).' }),
            name: Type.Optional(Type.String({ description: 'Its project folder name under projects/.' })),
            memory: Type.Optional(
              Type.String({ description: 'Where its memory goes for every Claude account sideby starts.' }),
            ),
            why: Type.Optional(
              Type.String({ description: 'Why sideby cannot tell; such a session keeps its own memory.' }),
            ),
          },
          { description: 'Where the memory of the folder asked about goes; only while on.' },
        ),
      ),
      projects: Type.Optional(
        Type.Array(
          Type.Object({
            name: Type.String({ description: 'The project folder name under projects/.' }),
            main: Type.Number({ description: "Files in the main account's memory folder for it." }),
            pending: Type.Array(Type.Object({ account: Str, files: Type.Number() }), {
              description:
                'Accounts that keep memory of their own for it: what `sideby doctor --fix` would move.',
            }),
            folded: Type.Array(Type.Object({ account: Str, files: Type.Number() }), {
              description: 'Files `sideby doctor --fix` already moved in, per account.',
            }),
          }),
          {
            description:
              'Each project with memory in the main account or in an account of its own; only while on. Nothing is read while off.',
          },
        ),
      ),
    },
    { title: 'sideby memory [--dir <path>] --json' },
  ),
  merge: Type.Object(
    {
      schemaVersion: Version,
      action: Type.Literal('merge'),
      merged: Type.Boolean({
        description: 'False when only the plan was shown; run again with --yes (exit 10).',
      }),
      ref: Type.String({ description: 'The duplicate folder, as an Account ref.' }),
      family: Str,
      name: Str,
      dir: Type.String({ description: 'The folder that is merged and then moved to the trash.' }),
      into: Type.String({ description: 'The main account everything goes into.' }),
      sessions: Type.Number({
        description:
          'Session transcripts of the folder; after the merge, those now in the main account under their own name.',
      }),
      sessionsThere: Type.Optional(
        Type.Number({ description: 'Sessions the main account already had; after the merge.' }),
      ),
      projects: Type.Optional(
        Type.Number({ description: 'Projects that hold those sessions; in the plan.' }),
      ),
      memory: Type.Object(
        { projects: Type.Number(), files: Type.Number() },
        { description: 'Memory files of its own, and how many projects have some.' },
      ),
      otherFiles: Type.Optional(
        Type.Number({
          description:
            'Other session files it brings over (subagent records, checkpoints, plans); in the plan.',
        }),
      ),
      repoint: Type.Optional(
        Type.Object(
          {
            aliases: Type.Array(Str, { description: 'Short commands that will start the main account.' }),
            ask: Type.Boolean({ description: 'Config `ask.account` names the folder.' }),
            pinned: Type.Boolean(),
            handoff: Type.Boolean({ description: 'A handoff order names it.' }),
            crossOrganization: Type.Boolean({
              description:
                '`handoff.crossOrganization` names it: the main account may then take over from an account of another organization.',
            }),
          },
          { description: 'What in the config names the folder and will name the main account; in the plan.' },
        ),
      ),
      repointed: Type.Optional(
        Type.Object(
          {
            aliases: Type.Array(Str),
            ask: Type.Boolean(),
            pinned: Type.Boolean(),
            handoff: Type.Boolean(),
            crossOrganization: Type.Boolean(),
          },
          { description: 'What now names the main account; after the merge.' },
        ),
      ),
      configCleanup: Type.Array(Str, {
        description:
          'Config entries and caches removed with the folder: `display`, `accounts.<ref>`, `quota cache`.',
      }),
      ownSettings: Type.Optional(
        Type.Array(Str, {
          description:
            'What the folder has of its own (not links to shared settings, not caches) that is not brought over; only the trash has it afterwards.',
        }),
      ),
      fingerprint: Type.Optional(
        Type.String({
          description:
            'Stands for the folders and settings the plan is about; it changes when they do. In the plan.',
        }),
      ),
      notCleaned: Type.Optional(
        Type.Array(Str, {
          description:
            'What could not be cleaned up after the folder had left (as in `configCleanup`, or `record`); the merge itself is done.',
        }),
      ),
      appData: Type.Optional(
        Type.String({ description: 'Desktop app data that goes to the trash too; in the plan.' }),
      ),
      next: Type.Optional(Type.String({ description: 'The command that does it; in the plan.' })),
      moved: Type.Optional(
        Type.Number({ description: 'Files now in the main account under their own name.' }),
      ),
      renamed: Type.Optional(
        Type.Array(Type.Object({ from: Str, to: Str }), {
          description:
            'Files kept without replacing a different file of the same name in the main account, as paths inside the account folders: a transcript goes to `merged-from-<account>/` in its project folder, any other file is kept as `<name>.<account>.<ext>`.',
        }),
      ),
      same: Type.Optional(
        Type.Number({ description: 'Files the main account already held with the same content.' }),
      ),
      trashedTo: Type.Optional(
        Type.String({
          description:
            'Where the folder went, still complete. Putting it back restores the folder; what the main account got and the changed config stay with the main account.',
        }),
      ),
      appDataTrashedTo: Type.Optional(Type.String({ description: 'Where its desktop app data went.' })),
      record: Type.Optional(
        Type.String({
          description:
            "The record of this merge in sideby's state folder: what the main account got and what was changed in the config.",
        }),
      ),
      resumed: Type.Optional(
        Type.Boolean({
          description:
            'This run finished a merge an earlier run had to stop; its numbers are those of the whole merge.',
        }),
      ),
      shellInitFiles: Type.Optional(ShellInitFiles),
    },
    { title: 'sideby merge <account> [--yes] --json' },
  ),
  'memory-set': Type.Object(
    {
      schemaVersion: Version,
      action: Type.Union([Type.Literal('on'), Type.Literal('off')]),
      on: Type.Boolean({ description: 'Whether config `claude.shareMemory` is on now.' }),
      changed: Type.Boolean(),
      applied: Type.Boolean({
        description: 'False when only the change was shown; run again with --yes (exit 10).',
      }),
      before: Type.Boolean(),
      after: Type.Boolean(),
      file: Type.String({ description: 'The config file changed.' }),
    },
    { title: 'sideby memory on|off --json' },
  ),
  skills: Type.Object(
    {
      schemaVersion: Version,
      action: Type.Literal('status'),
      scopes: Type.Array(
        Type.Object({
          name: Str,
          paths: Type.Array(Str, { description: 'As written in config `skillScopes`: absolute or `~/`.' }),
          skills: Type.Array(Str),
        }),
        { description: 'Config `skillScopes` (spec §3.49), in order; empty when none is set.' },
      ),
      repoSkills: Type.Array(
        Type.Object({
          root: Type.String({ description: 'As written in config `repoSkills`: absolute or `~/`.' }),
          others: Type.Union(
            [Type.Literal('user-invocable-only'), Type.Literal('name-only'), Type.Literal('off')],
            { description: 'How Claude Code lists the on-demand skills (Codex turns them off).' },
          ),
          kept: Type.Integer({
            description: "How many skills the root's own checkout ships that `keep` lists.",
          }),
          onDemand: Type.Array(Str, {
            description: "The skills the root's own checkout ships outside `keep`, sorted.",
          }),
          collapse: Type.Record(
            Str,
            Type.Union([Type.Literal('name-only'), Type.Literal('user-invocable-only'), Type.Literal('off')]),
            {
              description:
                "The entry's `collapse` as written (spec §3.51, ADR-0108): skills listed less in this repository's sessions, each at its mode; empty when it has none.",
            },
          ),
          keptCollapsed: Type.Integer({
            description: 'How many of the `kept` skills `collapse` names (listed less after all; ADR-0108).',
          }),
          why: Type.Optional(
            Type.String({
              description: 'Why its skill folders were not read (then `kept` is 0 and `onDemand` empty).',
            }),
          ),
        }),
        { description: 'Config `repoSkills` (spec §3.50, ADR-0107), in order; empty when none is set.' },
      ),
      manualSkills: Type.Array(Str, {
        description: 'Config `manualSkills` (spec §3.63, ADR-0143): the skills only the user calls.',
      }),
      repoFiles: Type.Array(RepoFilesPlanJson(true), {
        description:
          'ADR-0120: for each `repoSkills` root that is a git repository, each Host that reads a skill file from the checkouts (Antigravity CLI) and that file in each checkout.',
      }),
      families: Type.Array(Str, {
        description: 'The families whose sessions a skill scope changes (`claude`, `codex`).',
      }),
      dir: Type.Object(
        {
          path: Type.String({ description: 'The folder asked about (`--dir`, default the current one).' }),
          project: Type.Optional(
            Type.String({ description: "The git repository's main checkout the folder belongs to." }),
          ),
          hidden: Type.Array(Str, {
            description: 'Skills a Claude Code or Codex session sideby starts there does not see, sorted.',
          }),
          scopes: Type.Optional(Type.Array(Str, { description: 'The scopes those skills come from.' })),
          why: Type.Optional(Type.String({ description: 'Why every skill stays visible there.' })),
          repo: Type.Optional(
            Type.Object(
              {
                root: Type.String({
                  description: 'The `repoSkills` entry that names the project, as written.',
                }),
                checkout: Type.String({
                  description: "The checkout whose skill folders were listed (a worktree's own).",
                }),
                others: Type.Union([
                  Type.Literal('user-invocable-only'),
                  Type.Literal('name-only'),
                  Type.Literal('off'),
                ]),
                onDemand: Type.Array(Str, {
                  description:
                    'Skills a session there gets at `others`, sorted; ones in `hidden` are not repeated.',
                }),
                collapse: Type.Record(
                  Str,
                  Type.Union([
                    Type.Literal('name-only'),
                    Type.Literal('user-invocable-only'),
                    Type.Literal('off'),
                  ]),
                  { description: "The entry's `collapse` as written (ADR-0108)." },
                ),
              },
              {
                description:
                  'Present when a `repoSkills` entry names the project and its skill folders were read.',
              },
            ),
          ),
          overrides: Type.Record(
            Str,
            Type.Union([Type.Literal('name-only'), Type.Literal('user-invocable-only'), Type.Literal('off')]),
            {
              description:
                "Claude Code's `skillOverrides` a session sideby starts there gets: `hidden` at `off`, on-demand skills at `others`, `collapse` at its modes, `manual` at `user-invocable-only`, the strictest winning (ADR-0108, ADR-0143).",
            },
          ),
          manual: Type.Array(Str, {
            description:
              'Those of `overrides` that are there because of config `manualSkills`, by folder name, sorted; found in the folders a session of the main Claude account reads.',
          }),
          codexOff: Type.Array(Str, {
            description:
              'Skills a Codex session sideby starts there gets as `enabled=false`, sorted: every one of `overrides` but a name-only skill the checkout does not ship (ADR-0108) and what only `manualSkills` asks for (ADR-0143).',
          }),
          hosts: Type.Array(
            Type.Object({
              family: Str,
              via: Type.Union([Type.Literal('session'), Type.Literal('repo-file')], {
                description:
                  '`session`: an option sideby adds to sessions it starts; `repo-file`: a file in the checkout (`sideby skills apply`).',
              }),
              between: Type.Array(MODE, {
                description: 'The modes the Host has between on and off; a missing one becomes `off`.',
              }),
              modes: Type.Record(Str, MODE, { description: 'What the Host gets there, sorted by skill.' }),
            }),
            { description: 'ADR-0120: each Host sideby changes skills for, and what it gets in the folder.' },
          ),
        },
        { description: 'What a session sideby starts in the folder hides.' },
      ),
    },
    { title: 'sideby skills [--dir <path>] --json' },
  ),
  browser: Type.Object(
    {
      schemaVersion: Version,
      enabled: Type.Boolean({
        description:
          'config `browser.signIns`. When false nothing of the browser was read and `profiles` is empty.',
      }),
      browser: Type.String({ description: 'The browser read, `Google Chrome`.' }),
      found: Type.Boolean({ description: "Chrome's user data folder exists on this Mac." }),
      profiles: Type.Array(
        Type.Object({
          dir: Type.String({ description: "The browser user's folder, such as `Default` or `Profile 7`." }),
          name: Type.String({ description: 'The name Chrome shows; it may be an email.' }),
          email: Type.Optional(
            Type.String({ description: 'The Google account this browser user is signed in to Chrome with.' }),
          ),
          signIns: Type.Array(Str, {
            description:
              "Refs of the accounts this browser user signed in to on the vendor's website, as far as its local data shows; it may be left over from before a sign-out. When several browser users show one account, only those whose Google account is the account's login email are kept; an account found nowhere gets the one browser user whose Google account is its login email. A user's choice replaces all of this.",
          }),
          changedAt: Type.Optional(
            Type.String({ description: 'When its Local Storage last changed (ISO 8601).' }),
          ),
        }),
        { description: 'Most recently changed first.' },
      ),
      families: Type.Object({
        matched: Type.Array(Str, {
          description:
            'Families whose accounts can be matched (claude, codex, and plugin families whose `website` has `match`).',
        }),
        openOnly: Type.Array(Str, {
          description: 'Families that can only be opened in a browser user given with --profile (grok).',
        }),
      }),
      sites: Type.Record(Str, Str, {
        description: 'Family → the https address its accounts open, for the families above.',
      }),
      choices: Type.Record(Str, Str, {
        description:
          "Account ref → the folder of the browser user the user chose for it (`sideby browser set`); such an account is in that profile's `signIns` alone. A choice whose folder is gone is left out and named in `problems`.",
      }),
      unreadable: Type.Optional(
        Type.Union([Type.Literal('denied'), Type.Literal('failed')], {
          description:
            'Chrome has data here but sideby could not read it: `denied` when the system refused this process, else `failed`. `profiles` and `choices` are then empty because nothing is known; `problems` says what to do.',
        }),
      ),
      allowProgram: Type.Optional(
        Type.String({
          description: 'The program to allow under Full Disk Access; only where macOS refused it.',
        }),
      ),
      problems: Type.Array(Str),
    },
    { title: 'sideby browser --json' },
  ),
  'browser-set': Type.Object(
    {
      schemaVersion: Version,
      ref: Str,
      profile: Type.Union([Type.Object({ dir: Str, name: Str }), Type.Null()], {
        description: 'The browser user now chosen, or null with --auto (sideby finds it again by itself).',
      }),
      changed: Type.Boolean({ description: 'False when config already said so.' }),
    },
    { title: 'sideby browser set --json' },
  ),
  'browser-switch': Type.Object(
    {
      schemaVersion: Version,
      enabled: Type.Boolean({ description: 'The value asked for.' }),
      changed: Type.Boolean(),
      applied: Type.Boolean({
        description: 'False when only the change was shown; run again with --yes (exit 10).',
      }),
      file: Type.String({ description: 'The config file.' }),
      reads: Type.Array(Str, { description: 'What sideby reads while it is on, all on this computer.' }),
    },
    { title: 'sideby browser --enable|--disable --json' },
  ),
  'browser-open': Type.Object(
    {
      schemaVersion: Version,
      ref: Str,
      url: Str,
      profile: Type.Object({ dir: Str, name: Str }),
      command: Type.Array(Str, { description: 'The `open` command sideby ran.' }),
    },
    { title: 'sideby browser open --json' },
  ),
  update: Type.Object(
    {
      schemaVersion: Version,
      current: Type.String({ description: 'The running sideby version.' }),
      latest: Type.String({ description: 'The `latest` version on the npm registry.' }),
      available: Type.Boolean({ description: '`latest` is newer than `current`.' }),
      method: Type.Object({
        kind: Type.Union(
          ['npm', 'pnpm', 'bun', 'volta', 'npx', 'project', 'source', 'local'].map((k) => Type.Literal(k)),
          { description: 'How this copy was installed.' },
        ),
        canUpdate: Type.Boolean({ description: 'sideby can run the Update itself.' }),
        reason: Type.Optional(Type.String({ description: 'Why it cannot.' })),
        reasonCode: Type.Optional(ReasonCode),
        reasonAt: Type.Optional(
          Type.String({ description: 'The folders that are not writable (`not-writable`).' }),
        ),
      }),
      command: Type.String({
        description: 'What an Update runs, or what to run by hand when `canRun` is false.',
      }),
      canRun: Type.Boolean(),
      releaseNotes: Type.String({ description: 'The release notes of `latest`.' }),
      updated: Type.Boolean({
        description: 'False when only the plan was shown (exit 10 with --yes still to add) or nothing to do.',
      }),
      message: Type.Optional(Type.String()),
      restartedPanel: Type.Optional(
        Type.Boolean({
          description: 'A background Panel was running and starts again with the new version.',
        }),
      ),
      refreshedApp: Type.Optional(
        Type.Boolean({
          description:
            'The desktop app (`sideby app install`) was installed and was written again by the new version.',
        }),
      ),
      refreshedAutostart: Type.Optional(
        Type.Boolean({
          description:
            'A login item (`sideby autostart on`) was installed and now starts the new version (false: that failed). Absent without one.',
        }),
      ),
      orcaPluginUpdate: Type.Optional(
        Type.Object(
          {
            installed: Type.Union([Str, Type.Null()]),
            target: Str,
            outdated: Type.Boolean(),
            command: Str,
            canRun: Type.Boolean(),
            sourceMoved: Type.Optional(Type.Boolean()),
            reason: Type.Optional(Str),
          },
          {
            description:
              'The installed Orca `local.sideby-sessions` plugin plan; absent when not installed (ADR-0119).',
          },
        ),
      ),
      orcaPluginStatus: Type.Optional(
        Type.Union(
          ['updated', 'up-to-date', 'source-moved', 'approval-required', 'failed'].map((s) =>
            Type.Literal(s),
          ),
        ),
      ),
      orcaPluginUpdated: Type.Optional(
        Type.Boolean({
          description:
            'An installed Orca `local.sideby-sessions` plugin was refreshed too (true) or needed approval / failed (false). Absent when not installed or already up to date.',
        }),
      ),
      orcaPluginMessage: Type.Optional(
        Type.String({
          description: 'Outcome of refreshing an installed Orca `local.sideby-sessions` plugin (ADR-0119).',
        }),
      ),
      orcaPluginApprovalCommand: Type.Optional(
        Type.String({
          description:
            'Exact `orca plugin update ... --approve ...` or reinstall command when Orca requires explicit approval (ADR-0119).',
        }),
      ),
      orcaPluginApprovalDetails: Type.Optional(
        Type.String({
          description:
            'Permissions, source-path changes, and approval reason reported by Orca before the user approves (ADR-0119).',
        }),
      ),
      skill: Type.Optional(
        Type.String({ description: 'The command that installs the sideby skill by hand.' }),
      ),
      skillUpdate: Type.Optional(
        Type.Object(
          {
            installed: Type.Array(Type.Union([Str, Type.Null()]), {
              description: 'Versions of the installed sideby skills; null for one without a version.',
            }),
            outdated: Type.Boolean({
              description: 'Some installed skill is for another version than sideby will run.',
            }),
            command: Str,
            canRun: Type.Boolean({
              description: 'False when sideby leaves the skill alone (see reason): give the user command.',
            }),
            reason: Type.Optional(Str),
            reasonCode: Type.Optional(ReasonCode),
            reasonAt: Type.Optional(
              Type.String({ description: 'The git repository that owns the skill (`skill-in-git`).' }),
            ),
          },
          {
            description:
              'The installed sideby skill, which the Update brings along; absent when none is installed.',
          },
        ),
      ),
      skillUpdated: Type.Optional(
        Type.Boolean({
          description: 'The skill was updated too (true) or that failed (false); absent when not tried.',
        }),
      ),
      skillMessage: Type.Optional(
        Type.String({
          description:
            'Set with `skillUpdated` after an Update: when it is false, why the skill update failed and what to run instead; when true, that the skill was updated.',
        }),
      ),
      output: Type.Optional(Type.String({ description: 'What the failed install command printed.' })),
    },
    { title: 'sideby update --json' },
  ),
  error: Type.Object(
    {
      schemaVersion: Version,
      error: Type.String({ description: 'What went wrong and what to do next.' }),
      code: Type.String({
        description:
          '`usage` for a malformed command line (exit 2), a reason such as `no-quota-source` or `alias-invalid`, or `error`.',
      }),
      reason: Type.Optional(
        Type.String({
          description:
            'Same as `code`, for a refused Task Spec (`sideby ask --spec -`): `spec-invalid`, `spec-too-large`, `bad-cwd`, or `spec-version` (exit 2: update sideby).',
        }),
      ),
      operationId: Type.Optional(
        Type.String({
          description:
            'Only from `sideby quota reset`: the operation this failure belongs to. With `code: outcome-unknown` the Host gave no final answer; run `sideby quota reset <account> --yes --operation <operationId>` to ask again with the same request, which cannot use a second limit reset. With `code: outcome-not-saved` the Host answered (`error` says what) but sideby could not record it; run the same command once the file `error` names can be written.',
        }),
      ),
    },
    { title: 'sideby error --json' },
  ),
  ask: Type.Object({
    schemaVersion: Version,
    task: Type.Union([Str, Type.Null()]),
    account: Type.Union([Str, Type.Null()]),
    terminal: Type.Union([Str, Type.Null()]),
    surface: Type.Optional(Type.Union([Type.Literal('chat'), Type.Literal('terminal')])),
    opened: Type.Boolean(),
    command: Type.Union([Str, Type.Null()]),
    orcaSessionId: Type.Optional(Str),
    removedSecrets: Type.Boolean(),
    reason: Type.Optional(
      Type.String({
        enum: [
          'no-accounts',
          'none-signed-in',
          'all-full',
          'not-installed',
          'automation-denied',
          'npx-cache',
          'unsafe-path',
          'orca-managed-conflict',
          'orca-shim-inactive',
          'failed',
          'unsupported-platform',
        ],
        description: 'Why nothing opened (only when `opened` is false); `detail` says what to do next.',
      }),
    ),
    detail: Type.Optional(Type.String({ description: 'What to do next, for a person.' })),
    prompt: Type.Optional(Str),
    attachments: Type.Array(
      Type.Object({
        path: Type.String({ description: 'Absolute path of the copy saved for the task.' }),
        kind: Type.String({ enum: ['image', 'video'] }),
        bytes: Type.Integer({ minimum: 0 }),
      }),
      { description: 'Files given with `--attach`, in order; empty without any.' },
    ),
  }),
  'ask-print': Type.Object(
    {
      schemaVersion: Version,
      prompt: Type.String({
        description: 'The Task Prompt the Host would get, attachments section included.',
      }),
      removedSecrets: Type.Boolean({ description: 'Whether key-shaped text was taken out of the prompt.' }),
    },
    { title: 'sideby ask --spec - --print --json' },
  ),
  'ask-choices': Type.Object(
    {
      schemaVersion: Version,
      account: Type.Union([Str, Type.Null()], {
        description: 'The Account an AI Task would use now; null when none can be picked (see `reason`).',
      }),
      accounts: Type.Array(
        Type.Object({
          ref: Str,
          label: Type.String({ description: 'What to show for it, as the Panel does.' }),
          signedIn: Type.Boolean({ description: 'False for a Subscription Account that is signed out.' }),
        }),
        {
          description:
            'Signed-in Subscription Accounts, then API Accounts, then signed-out ones; each by ref.',
        },
      ),
      terminal: Type.String({ description: 'The terminal a task opens: the preferred one, else the guess.' }),
      terminals: Type.Array(Type.Object({ id: Str, label: Str }), {
        description: 'The supported terminals installed here.',
      }),
      orcaSurface: Type.Optional(
        Type.Union([Type.Literal('chat'), Type.Literal('terminal')], {
          description: 'How Orca opens Antigravity CLI (agy) AI Tasks by default: chat or terminal.',
        }),
      ),
      reason: Type.Union([Type.String({ enum: ['no-accounts', 'none-signed-in', 'all-full'] }), Type.Null()]),
      detail: Type.Union([Type.String({ description: 'What to do next, for a person.' }), Type.Null()]),
    },
    { title: 'sideby ask --choices --json' },
  ),
  'ask-permissions': Type.Object(
    {
      schemaVersion: Version,
      permissions: Type.String({
        enum: ['checked', 'account'],
        description:
          "Config `ask.permissions` now (ADR-0070): `checked` (the default) keeps the Host's permission checks on in AI Tasks; `account` starts them with the Account's own arguments, as `sideby run` does.",
      }),
      file: Type.String({ description: 'The config file, with `~` for the home folder.' }),
      changed: Type.Optional(Type.Boolean({ description: 'With a value: the setting would change.' })),
      applied: Type.Optional(
        Type.Boolean({
          description: 'False when only the change was shown; run again with --yes (exit 10).',
        }),
      ),
      before: Type.Optional(Type.String({ enum: ['checked', 'account'] })),
      after: Type.Optional(Type.String({ enum: ['checked', 'account'] })),
    },
    { title: 'sideby ask --permissions [checked|account] [--yes] --json' },
  ),
  terminal: Type.Object({
    schemaVersion: Version,
    preferred: Type.Union([Str, Type.Null()]),
    guess: Type.Object({ id: Str, source: Type.String({ enum: ['config', 'env', 'default'] }) }),
    orcaSurface: Type.Optional(Type.Union([Type.Literal('chat'), Type.Literal('terminal')])),
    installed: Type.Array(
      Type.Object({ id: Str, appPath: Type.Optional(Str), executable: Type.Optional(Str) }),
    ),
    terminals: Type.Array(Type.Object({ id: Str, name: Str, installed: Type.Boolean() })),
  }),
  key: Type.Object({
    schemaVersion: Version,
    account: Str,
    var: Str,
    written: Type.Literal(true),
    path: Str,
  }),
  try: Type.Object({
    schemaVersion: Version,
    account: Str,
    model: Type.Optional(Type.String({ description: 'The model `--model` chose, when given.' })),
    confirmed: Type.Boolean(),
    command: Type.Optional(Type.Array(Str)),
    ok: Type.Optional(Type.Boolean()),
    exitCode: Type.Optional(Type.Union([Type.Integer(), Type.Null()])),
    output: Type.Optional(Str),
    timedOut: Type.Optional(Type.Boolean()),
  }),
  'plugins-new': Type.Object({ schemaVersion: Version, dir: Str, files: Type.Array(Str) }),
  'plugins-check': Type.Object({
    schemaVersion: Version,
    ok: Type.Boolean(),
    plugin: Type.Optional(Str),
    families: Type.Array(Str),
    problems: Type.Array(Type.Object({ code: Str, message: Str, fix: Str })),
  }),
  autostart: loginItem('The login item starts this sideby with this Node.'),
  menubar: loginItem('The menu bar item runs this sideby with this Node.'),
  'menubar-snapshot': Type.Union(
    [
      Type.Object({
        schemaVersion: Version,
        title: Type.String({
          description:
            'The words next to the icon, such as `Codex 62%`, once the tightest tool reaches its warning level (60% of a 5-hour window, 85% of a longer one); empty otherwise.',
        }),
        level: Type.Union(['ok', 'warn', 'fail', 'none'].map((k) => Type.Literal(k))),
        tooltip: Str,
        updatedAt: Type.String({ description: 'When this snapshot was made (ISO).' }),
        lang: Type.Union([Type.Literal('en'), Type.Literal('zh')]),
        card: Type.Union(
          [
            Type.Object({
              status: Str,
              detail: Str,
              level: Type.Union(['ok', 'warn', 'fail', 'none'].map((k) => Type.Literal(k))),
            }),
            Type.Null(),
          ],
          {
            description:
              'The card at the top of the menu: a bold status and a line naming the account; null without quota data.',
          },
        ),
        hotkey: Type.Union(
          [Type.Object({ keyCode: Type.Number(), modifiers: Type.Number(), label: Str }), Type.Null()],
          {
            description:
              'The shortcut that opens the menu (config `menubar.hotkey`): a macOS key code and Carbon modifiers.',
          },
        ),
        headline: Type.String({
          description:
            'The grey first line of the menu: which account the title belongs to; empty without quota data.',
        }),
        sections: Type.Array(
          Type.Object({
            family: Str,
            title: Str,
            logo: Type.Union([
              Type.Object({
                path: Str,
                fillRule: Type.Optional(Type.String({ enum: ['nonzero', 'evenodd'] })),
                color: Type.Optional(
                  Type.String({ description: 'Brand colour; without one the mark follows the text colour.' }),
                ),
                gradients: Type.Optional(
                  Type.Array(
                    Type.Object({
                      from: Type.Tuple([Type.Number(), Type.Number()]),
                      to: Type.Tuple([Type.Number(), Type.Number()]),
                      color: Str,
                    }),
                    {
                      description:
                        'Colour washes over a multicoloured mark: each fades from `color` at `from` to clear at `to`.',
                    },
                  ),
                ),
              }),
              Type.Null(),
            ]),
            columns: Type.Tuple([Type.Union([Str, Type.Null()]), Type.Union([Str, Type.Null()])], {
              description: 'The window names over the two bar columns, such as `5h` and `7d`.',
            }),
            rows: Type.Array(MenubarRow, {
              description:
                'Pinned accounts first; then, with config `menubar.sort` `order` (default), the recommended account and Display Order, or with `room`, the Handoff ranking (usable, no quota data, over the limit, used up).',
            }),
            more: Type.Union([Type.Object({ title: Str, rows: Type.Array(MenubarRow) }), Type.Null()], {
              description: 'API key and signed-out accounts behind one submenu; null when there are none.',
            }),
          }),
          { description: 'One per Family with accounts, in Display Order.' },
        ),
        unattended: Type.Optional(MenubarUnattended),
        labels: Type.Record(Str, Str, { description: 'Footer words; `{n}` in `updatedMinutes` is minutes.' }),
      }),
      Type.Object({
        schemaVersion: Version,
        updatedAt: Type.String({ description: 'When this snapshot was made (ISO).' }),
        lang: Type.Union([Type.Literal('en'), Type.Literal('zh')]),
        unattended: MenubarUnattended,
      }),
    ],
    { title: 'sideby menubar snapshot --json' },
  ),
  'menubar-hotkey': Type.Union([
    Type.Object({ schemaVersion: Version, ...hotkeyProps }),
    Type.Object({
      schemaVersion: Version,
      changed: Type.Boolean(),
      nudged: Type.Boolean({
        description:
          'A running menu bar item was told (a macOS distributed notification); it takes the new shortcut within seconds, without a restart.',
      }),
      hotkey: MenubarHotkeyView,
    }),
  ]),
  'menubar-sort': Type.Union([
    Type.Object({ schemaVersion: Version, ...sortProps }),
    Type.Object({
      schemaVersion: Version,
      changed: Type.Boolean(),
      nudged: Type.Boolean({
        description:
          'A running menu bar item was told (a macOS distributed notification); it shows the new order within seconds.',
      }),
      ...sortProps,
    }),
  ]),
  'menubar-start': Type.Object({
    schemaVersion: Version,
    task: Str,
    account: Str,
    terminal: Str,
    opened: Type.Boolean(),
    command: Type.String({
      description: 'The command the terminal runs; paste it into a terminal when `opened` is false.',
    }),
    reason: Type.Optional(
      Type.String({
        enum: [
          'not-installed',
          'automation-denied',
          'npx-cache',
          'unsafe-path',
          'failed',
          'unsupported-platform',
        ],
      }),
    ),
    detail: Type.Optional(Type.String({ description: 'What to do next, for a person.' })),
  }),
  'menubar-reset': Type.Object({
    schemaVersion: Version,
    account: Str,
    url: Type.String({
      description:
        "The page that was opened: the Panel on this account's limit reset confirmation, or the vendor's page where a limit reset is used. Opening it uses nothing.",
    }),
    opened: Type.Boolean(),
    profile: Type.Optional(
      Type.String({ description: 'The Browser Profile it opened in, when not the default browser.' }),
    ),
  }),
  'config-get': Type.Object({
    schemaVersion: Version,
    file: Type.Optional(Str),
    keys: Type.Optional(
      Type.Array(
        Type.Object({
          key: Type.String({ description: 'Dot path; `<…>` marks a part you fill in.' }),
          meaning: Str,
          takes: Str,
          value: Type.Optional(Type.Unknown()),
          entries: Type.Optional(Type.Array(Type.Object({ key: Str, value: Type.Unknown() }))),
        }),
      ),
    ),
    key: Type.Optional(Str),
    set: Type.Optional(Type.Boolean()),
    value: Type.Optional(Type.Unknown()),
    meaning: Type.Optional(Str),
    takes: Type.Optional(Str),
  }),
  theme: Type.Object({
    schemaVersion: Version,
    folder: Type.String({ description: 'Where Theme Files go, with ~ for the home folder.' }),
    themes: Type.Array(
      Type.Object({
        id: Type.String({ description: 'The name to pass to `sideby theme use`.' }),
        name: Str,
        source: Type.Union([Type.Literal('builtin'), Type.Literal('file')]),
        path: Type.Optional(Str),
        active: Type.Boolean(),
        problems: Type.Array(Str, { description: 'Why the Theme cannot be used; empty when it can.' }),
        warnings: Type.Array(Str, { description: 'Keys of the file that were ignored.' }),
      }),
    ),
  }),
  'theme-use': Type.Object({ schemaVersion: Version, before: Str, after: Str, changed: Type.Boolean() }),
  'theme-check': Type.Object({
    schemaVersion: Version,
    id: Str,
    ok: Type.Boolean({ description: 'Every pair passes; the command exits 1 otherwise.' }),
    pairs: Type.Array(
      Type.Object({
        mode: Type.Union([Type.Literal('light'), Type.Literal('dark')]),
        fg: Str,
        bg: Str,
        ratio: Type.Optional(
          Type.Number({ description: 'WCAG 2 contrast; missing when a value is not #rrggbb.' }),
        ),
        min: Type.Number(),
        ok: Type.Boolean(),
        suggest: Type.Optional(Type.String({ description: 'A value for fg that passes.' })),
      }),
    ),
    warnings: Type.Array(Str),
  }),
  'theme-preview': Type.Object({
    schemaVersion: Version,
    opened: Type.Boolean(),
    url: Type.Optional(Str),
    hint: Type.Optional(Str),
  }),
  'theme-import': Type.Object({
    schemaVersion: Version,
    id: Str,
    path: Str,
    replaced: Type.Boolean(),
    exists: Type.Optional(
      Type.Boolean({ description: 'A Theme File of that name exists; rerun with --yes to replace it.' }),
    ),
  }),
  'theme-export': Type.Object({
    schemaVersion: Version,
    id: Str,
    out: Type.Optional(Str),
    theme: Type.Optional(Type.Unknown({ description: 'The Theme File, when no --out was given.' })),
  }),
  'theme-remove': Type.Object({
    schemaVersion: Version,
    id: Str,
    removed: Type.Boolean(),
    wasActive: Type.Optional(Type.Boolean()),
  }),
  'config-set': Type.Object({
    schemaVersion: Version,
    action: Type.Union([Type.Literal('set'), Type.Literal('unset')]),
    key: Str,
    file: Str,
    changed: Type.Boolean(),
    applied: Type.Boolean(),
    before: Type.Optional(Type.Unknown()),
    after: Type.Optional(Type.Unknown()),
  }),
  'orca-status': Type.Object(
    {
      schemaVersion: Version,
      shim: Type.Object({
        installed: Type.Boolean(),
        shimPath: Str,
        shimDir: Str,
        shimValid: Type.Boolean(),
        profileShell: Type.Union([Type.Literal('zsh'), Type.Literal('bash')]),
        profileFile: Str,
        profileAdded: Type.Boolean(),
        profileLoaded: Type.Boolean(),
        profileModified: Type.Boolean(),
        realAgyPath: Type.Union([Str, Type.Null()]),
        shadowed: Type.Boolean(),
        shadowedBy: Type.Union([Str, Type.Null()]),
        probeStatus: Type.Union([
          Type.Literal('verified'),
          Type.Literal('missing-from-path'),
          Type.Literal('shadowed'),
          Type.Literal('probe-failed'),
          Type.Literal('not-checked'),
        ]),
        active: Type.Boolean(),
        sidebyBin: Str,
      }),
      orca: Type.Object({
        orcaInstalled: Type.Boolean(),
        accountsCount: Type.Integer(),
        activeAccountId: Type.Union([Str, Type.Null()]),
        selectedAccountId: Type.Union([Str, Type.Null()]),
        orcaManagedConflict: Type.Union([Type.Boolean(), Type.Null()]),
        managedActive: Type.Boolean(),
        chatAgySignedOut: Type.Union([Type.Boolean(), Type.Null()]),
        chatUsesAgy: Type.Union([Type.Boolean(), Type.Null()]),
      }),
      plugin: Type.Optional(
        Type.Object({
          installed: Type.Boolean(),
          version: Type.Optional(Type.Union([Str, Type.Null()])),
          outdated: Type.Boolean(),
          sourceMoved: Type.Optional(Type.Boolean()),
          orcaAvailable: Type.Optional(Type.Boolean()),
          installCommand: Type.Optional(Str),
          updateCommand: Type.Optional(Str),
        }),
      ),
      target: Type.Object({
        mode: Type.Union([Type.Literal('auto'), Type.Literal('pinned')]),
        value: Str,
        account: Type.Optional(Str),
        resolvedAccount: Type.Optional(Str),
        resolvedLabel: Type.Optional(Str),
      }),
      options: Type.Array(
        Type.Object({
          value: Str,
          label: Str,
          ref: Type.Optional(Str),
          disabled: Type.Optional(Type.Boolean()),
          quotaSummary: Type.Optional(Str),
          remainingPercent: Type.Optional(Type.Number()),
          resetsAt: Type.Optional(Str),
          quotaObservedAt: Type.Optional(Str),
          state: Type.Optional(
            Type.Union([
              Type.Literal('ok'),
              Type.Literal('low'),
              Type.Literal('limited'),
              Type.Literal('signed-out'),
              Type.Literal('disabled'),
              Type.Literal('unknown'),
            ]),
          ),
          autoPicked: Type.Optional(Type.Boolean()),
        }),
      ),
      autoTag: Type.Boolean(),
      fillChat: Type.Boolean({ description: 'config `orca.fillChat`, no longer used (ADR-0160).' }),
      surface: Type.Union([Type.Literal('chat'), Type.Literal('terminal')]),
      agyAccountCount: Type.Integer(),
      nonMainBoundCount: Type.Integer(),
    },
    { title: 'sideby orca status --json' },
  ),
  'orca-plugin': Type.Object(
    {
      schemaVersion: Version,
      action: Type.Union([
        Type.Literal('status'),
        Type.Literal('install'),
        Type.Literal('update'),
        Type.Literal('uninstall'),
        Type.Literal('open'),
      ]),
      applied: Type.Optional(Type.Boolean()),
      status: Type.Optional(Str),
      installed: Type.Optional(Type.Boolean()),
      version: Type.Optional(Type.Union([Str, Type.Null()])),
      currentVersion: Type.Optional(Str),
      targetVersion: Type.Optional(Str),
      outdated: Type.Optional(Type.Boolean()),
      sourceMoved: Type.Optional(Type.Boolean()),
      orcaAvailable: Type.Optional(Type.Boolean()),
      alreadyInstalled: Type.Optional(Type.Boolean()),
      opened: Type.Optional(Type.Boolean()),
      installCommand: Type.Optional(Str),
      updateCommand: Type.Optional(Str),
      command: Type.Optional(Str),
      approveCommand: Type.Optional(Str),
      details: Type.Optional(Str),
      message: Type.Optional(Str),
      catalog: Type.Optional(
        Type.Boolean({ description: "Installed from Orca's plugin catalog (ADR-0152)" }),
      ),
      catalogNoAnswer: Type.Optional(
        Type.Literal(true, {
          description: 'Orca could not read its catalog; this is the copy in the package',
        }),
      ),
      oldCopy: Type.Optional(Type.Object({ version: Type.Union([Str, Type.Null()]) })),
      replaces: Type.Optional(
        Type.Object({
          version: Type.Union([Str, Type.Null()]),
          keepsView: Type.Optional(Type.Boolean()),
        }),
      ),
      approval: Type.Optional(
        Type.Object({
          pluginKey: Type.Optional(Str),
          version: Type.Optional(Str),
          sourcePath: Type.Optional(Str),
          approvalFingerprint: Type.Optional(Str),
          grants: Type.Optional(
            Type.Object({
              execution: Type.Optional(Str),
              executionDescription: Type.Optional(Str),
              capabilities: Type.Array(
                Type.Object({
                  kind: Str,
                  description: Type.Optional(Str),
                }),
              ),
              contributions: Type.Optional(
                Type.Array(
                  Type.Object({
                    kind: Str,
                    name: Str,
                    detail: Type.Optional(Str),
                  }),
                ),
              ),
            }),
          ),
          growth: Type.Optional(
            Type.Object({
              execution: Type.Optional(Str),
              capabilities: Type.Optional(Type.Array(Str)),
              contributions: Type.Optional(Type.Array(Str)),
            }),
          ),
          repositoryMoved: Type.Optional(Type.Object({ from: Str, to: Str })),
          why: Type.Optional(Str),
          details: Type.Optional(Str),
        }),
      ),
    },
    { title: 'sideby orca plugin --json' },
  ),
  'orca-setup': Type.Object(
    {
      schemaVersion: Version,
      changed: Type.Boolean(),
      applied: Type.Boolean(),
      shimPath: Str,
      profileFile: Str,
      profileShell: Type.Union([Type.Literal('zsh'), Type.Literal('bash')]),
      block: Type.Optional(Str),
      realAgyPath: Type.Optional(Type.Union([Str, Type.Null()])),
      shimWritten: Type.Optional(Type.Boolean()),
      profileStatus: Type.Optional(
        Type.Union([Type.Literal('added'), Type.Literal('removed'), Type.Literal('unchanged')]),
      ),
      alreadyActive: Type.Optional(Type.Boolean()),
      probeStatus: Type.Optional(
        Type.Union([
          Type.Literal('verified'),
          Type.Literal('missing-from-path'),
          Type.Literal('shadowed'),
          Type.Literal('probe-failed'),
          Type.Literal('not-checked'),
        ]),
      ),
      shadowedBy: Type.Optional(Type.Union([Str, Type.Null()])),
      importedLegacy: Type.Optional(Type.Integer()),
      snapshottedChats: Type.Optional(Type.Integer()),
    },
    { title: 'sideby orca setup --json' },
  ),
  'orca-teardown': Type.Object(
    {
      schemaVersion: Version,
      changed: Type.Boolean(),
      applied: Type.Boolean(),
      shimPath: Str,
      profileFile: Str,
      shimExists: Type.Optional(Type.Boolean()),
      profileAdded: Type.Optional(Type.Boolean()),
      profileModified: Type.Optional(Type.Boolean()),
      shimRemoved: Type.Optional(Type.Boolean()),
      profileStatus: Type.Optional(
        Type.Union([Type.Literal('added'), Type.Literal('removed'), Type.Literal('unchanged')]),
      ),
      nonMainBoundCount: Type.Integer(),
    },
    { title: 'sideby orca teardown --json' },
  ),
  'orca-target': Type.Object(
    {
      schemaVersion: Version,
      target: Type.Union([
        Str,
        Type.Object({
          mode: Type.Union([Type.Literal('auto'), Type.Literal('pinned')]),
          value: Str,
          account: Type.Optional(Str),
          resolvedAccount: Type.Optional(Str),
          resolvedLabel: Type.Optional(Str),
        }),
      ]),
      current: Type.Optional(Str),
      previous: Type.Optional(Str),
      changed: Type.Boolean(),
      applied: Type.Boolean(),
      resolvedRef: Type.Optional(Str),
      label: Type.Optional(Str),
      options: Type.Optional(
        Type.Array(
          Type.Object({
            value: Str,
            label: Str,
            ref: Type.Optional(Str),
            disabled: Type.Optional(Type.Boolean()),
            quotaSummary: Type.Optional(Str),
            remainingPercent: Type.Optional(Type.Number()),
            resetsAt: Type.Optional(Str),
            quotaObservedAt: Type.Optional(Str),
            state: Type.Optional(
              Type.Union([
                Type.Literal('ok'),
                Type.Literal('low'),
                Type.Literal('limited'),
                Type.Literal('signed-out'),
                Type.Literal('disabled'),
                Type.Literal('unknown'),
              ]),
            ),
            autoPicked: Type.Optional(Type.Boolean()),
          }),
        ),
      ),
    },
    { title: 'sideby orca target --json' },
  ),
  'orca-fill-chat': Type.Object(
    {
      schemaVersion: Version,
      fillChat: Type.Boolean(),
      current: Type.Optional(Type.Boolean()),
      previous: Type.Optional(Type.Boolean()),
      changed: Type.Boolean(),
      applied: Type.Boolean(),
    },
    { title: 'sideby orca fill-chat --json' },
  ),
  'orca-auto-tag': Type.Object(
    {
      schemaVersion: Version,
      autoTag: Type.Boolean(),
      current: Type.Optional(Type.Boolean()),
      previous: Type.Optional(Type.Boolean()),
      changed: Type.Boolean(),
      applied: Type.Boolean(),
    },
    { title: 'sideby orca auto-tag --json' },
  ),
  'orca-surface': Type.Object(
    {
      schemaVersion: Version,
      surface: Type.Union([Type.Literal('chat'), Type.Literal('terminal')]),
      current: Type.Optional(Type.Union([Type.Literal('chat'), Type.Literal('terminal')])),
      previous: Type.Optional(Type.Union([Type.Literal('chat'), Type.Literal('terminal')])),
      changed: Type.Boolean(),
      applied: Type.Boolean(),
    },
    { title: 'sideby orca surface --json' },
  ),
  'orca-launch-link': Type.Object(
    {
      schemaVersion: Version,
      url: Type.String({
        description:
          'The link to open: a page in the Panel where it was last opened (a Portal page or `sideby ui`), ending in /launch/<id>. The GET runs nothing; the page then starts the agent or switches Orca to the terminal.',
      }),
      id: Type.String({
        description:
          'The random id of the link (128 bits, base64url); the prompt or terminal handle is not in the link.',
      }),
      action: Type.Optional(
        Type.Union([Type.Literal('launch'), Type.Literal('switch')], {
          description:
            '`launch` starts an agent with the prompt (`--repo`); `switch` shows a running Orca terminal (`--switch-terminal`, ADR-0115).',
        }),
      ),
      expiresAt: Type.Integer({ description: 'When the link stops working, in Unix seconds.' }),
    },
    { title: 'sideby orca launch-link --json' },
  ),
  'orca-open': Type.Object(
    {
      schemaVersion: Version,
      repo: Type.String({
        description: 'The repository folder registered in Orca, with ~ for the home folder.',
      }),
      name: Str,
      command: Type.String({
        description: 'The line typed (or, with --dry-run, to be typed) into the new terminal.',
      }),
      dryRun: Type.Boolean(),
      worktree: Type.Optional(
        Type.String({ description: 'The new worktree folder, with ~ for the home folder.' }),
      ),
      terminal: Type.Optional(
        Type.String({ description: 'The Orca handle of the terminal the line went to.' }),
      ),
      title: Type.Optional(
        Type.String({ description: 'The display name Orca confirmed before the session started (--title).' }),
      ),
      family: Str,
      pick: Type.Optional(
        Type.String({ description: 'For a family: the account `sideby next` would start now.' }),
      ),
      opened: Type.Object(
        {
          limit: Type.Integer({ description: 'config orca.openLimit (default 3); 0 means no limit.' }),
          worktrees: Type.Array(Type.Object({ name: Str, worktree: Str, at: Str }), {
            description:
              'Worktrees this command made that Orca still lists, oldest first; after a real open it includes the new one.',
          }),
        },
        { description: 'The limit on worktrees sideby orca open made that are in Orca at once (ADR-0111).' },
      ),
    },
    { title: 'sideby orca open --json' },
  ),
  'orca-open-here': Type.Object(
    {
      schemaVersion: Version,
      dryRun: Type.Boolean(),
      ok: Type.Optional(Type.Literal(true)),
      account: Type.Optional(Type.String({ description: 'The account the new session runs in.' })),
      accountLabel: Type.Optional(Str),
      family: Type.Optional(Str),
      opened: Type.Optional(Type.Union([Type.Literal('terminal'), Type.Literal('chat')])),
      why: Type.Optional(
        Type.String({
          description: 'For a family: why this account was picked, as in `families[].auto.why`.',
        }),
      ),
      families: Type.Optional(
        Type.Array(
          Type.Object({
            family: Str,
            title: Str,
            opens: Type.Union([Type.Literal('terminal'), Type.Literal('chat')]),
            auto: Type.Union([
              Type.Null(),
              Type.Object({
                ref: Str,
                label: Str,
                why: Type.String({
                  description:
                    '`expiring` (its weekly or monthly quota resets within a day), `most-room`, `tight` (every account is past its limit), `others-full` or `no-quota-data`.',
                }),
                resetsAt: Type.Optional(Str),
              }),
            ]),
            back: Type.Optional(
              Type.Object(
                { ref: Str, label: Str, at: Str },
                { description: 'With `auto` null and every account used up: the first to come back.' },
              ),
            ),
            accounts: Type.Array(
              Type.Object({
                ref: Str,
                label: Str,
                state: Type.String({
                  description: '`ok`, `low`, `full`, `unknown`, `signed-out` or `api` (pay per use).',
                }),
                leftPercent: Type.Optional(
                  Type.Number({ description: 'Left of its fullest open quota window.' }),
                ),
                window: Type.Optional(Str),
                resetsAt: Type.Optional(Str),
                running: Type.Optional(Type.Integer({ description: 'Live sessions of its login.' })),
                sharedWith: Type.Optional(
                  Type.Array(Str, {
                    description: 'Other accounts of the same login, which share its quota.',
                  }),
                ),
                modelSpent: Type.Optional(Str),
                command: Type.Optional(
                  Type.String({ description: 'The command that signs a signed-out account in.' }),
                ),
              }),
            ),
            observedAt: Type.Optional(Str),
          }),
          { description: 'With --dry-run: what each AI would start, from kept quota answers only.' },
        ),
      ),
    },
    { title: 'sideby orca open --here --json' },
  ),
  'history-open': Type.Object(
    {
      schemaVersion: Version,
      sessionId: Str,
      account: Str,
      family: Str,
      terminal: Str,
      surface: Type.Union([Type.Literal('chat'), Type.Literal('terminal')]),
      opened: Type.Boolean(),
      continueCommand: Str,
      command: Type.Optional(Type.Union([Str, Type.Null()])),
      orcaSessionId: Type.Optional(Str),
      orcaTerminal: Type.Optional(Str),
      worktreeFallback: Type.Optional(Type.Boolean()),
      bot: Type.Optional(
        Type.String({
          description:
            'The Orca bot whose own chat was opened again, with its history; nothing new started (ADR-0175).',
        }),
      ),
      reason: Type.Optional(
        Type.String({
          enum: [
            'no-accounts',
            'none-signed-in',
            'all-full',
            'not-installed',
            'automation-denied',
            'npx-cache',
            'unsafe-path',
            'orca-managed-conflict',
            'orca-shim-inactive',
            'failed',
            'unsupported-platform',
          ],
        }),
      ),
      detail: Type.Optional(Str),
    },
    { title: 'sideby history open --json' },
  ),
  'orca-rebind': Type.Object(
    {
      schemaVersion: Version,
      previous: Type.Optional(Str),
      account: Str,
      accountLabel: Str,
      changed: Type.Boolean(),
      applied: Type.Boolean(),
    },
    { title: 'sideby orca rebind --json' },
  ),
  'orca-tag': Type.Object(
    {
      schemaVersion: Version,
      account: Str,
      accountLabel: Str,
      currentTitle: Type.Optional(Str),
      nextTitle: Type.Optional(Str),
      title: Type.Optional(Str),
      changed: Type.Boolean(),
      applied: Type.Boolean(),
    },
    { title: 'sideby orca tag --json' },
  ),
  'orca-chats': Type.Object(
    {
      schemaVersion: Version,
      bindings: Type.Array(
        Type.Object({
          found: Type.Boolean(),
          state: Type.Union([
            Type.Literal('bound'),
            Type.Literal('pre-existing'),
            Type.Literal('unbound'),
            Type.Literal('bound-disabled'),
            Type.Literal('bound-missing'),
            Type.Literal('unreadable'),
          ]),
          account: Type.Optional(Str),
          accountLabel: Type.Optional(Str),
          disabled: Type.Optional(Type.Boolean()),
          missingReason: Type.Optional(Type.Union([Type.Literal('removed'), Type.Literal('recreated')])),
          canTag: Type.Boolean(),
        }),
      ),
      target: Type.Object({
        mode: Type.Union([Type.Literal('auto'), Type.Literal('pinned')]),
        value: Str,
        account: Type.Optional(Str),
        resolvedAccount: Type.Optional(Str),
        resolvedLabel: Type.Optional(Str),
      }),
      options: Type.Array(
        Type.Object({
          value: Str,
          label: Str,
          ref: Type.Optional(Str),
          disabled: Type.Optional(Type.Boolean()),
          quotaSummary: Type.Optional(Str),
          remainingPercent: Type.Optional(Type.Number()),
          resetsAt: Type.Optional(Str),
          quotaObservedAt: Type.Optional(Str),
          state: Type.Optional(
            Type.Union([
              Type.Literal('ok'),
              Type.Literal('low'),
              Type.Literal('limited'),
              Type.Literal('signed-out'),
              Type.Literal('disabled'),
              Type.Literal('unknown'),
            ]),
          ),
          autoPicked: Type.Optional(Type.Boolean()),
        }),
      ),
      autoTag: Type.Boolean(),
      shimActive: Type.Boolean(),
      orcaManagedConflict: Type.Union([Type.Boolean(), Type.Null()]),
      chatAgySignedOut: Type.Union([Type.Boolean(), Type.Null()]),
      agyAccountCount: Type.Integer(),
      quotaUpdatedAt: Type.Optional(Str),
    },
    { title: 'sideby orca chats --json' },
  ),
  args: Type.Object(
    {
      schemaVersion: Version,
      families: Type.Optional(
        Type.Array(
          Type.Object({
            family: Str,
            title: Str,
            args: Type.Array(Str),
          }),
          { description: 'Present when listing/reading (`sideby args [family] --json`).' },
        ),
      ),
      family: Type.Optional(Str),
      title: Type.Optional(Str),
      before: Type.Optional(Type.Array(Str)),
      after: Type.Optional(Type.Array(Str)),
      args: Type.Optional(Type.Array(Str)),
      changed: Type.Optional(Type.Boolean()),
      applied: Type.Optional(Type.Boolean()),
      file: Str,
    },
    { title: 'sideby args [family] [--yes] [--json] [-- <host args...>|--clear]' },
  ),
  config: ConfigSchema,
}
for (const [name, schema] of Object.entries(OUTPUT_SCHEMAS)) {
  const props = (schema as { properties?: Record<string, TSchema> }).properties
  if (name !== 'config' && props) props._notice = Type.Optional(Notice)
}
