// WHY: ADR-0129: built by scripts/build-orca-bundle.ts from the sources beside it; change those.
// handover.js
var HANDOVER_TEXT = {
  zh: {
    item: "交给另一个 AI…",
    itemChat: "换个账号继续…",
    cannot: (ai) => `${ai} 的会话还不能交接`,
    title: "交给另一个 AI",
    titleChat: "换个账号继续",
    loading: "正在看哪些账号能接手…",
    retry: "重试",
    failed: "没能读到账号，请重试",
    old: "请先更新 sideby，再重启 Orca",
    auto: "自动选",
    autoNow: (label) => `现在选 ${label}`,
    left: (n) => `剩 ${n}%`,
    used: "已用完",
    back: (when) => `${when} 后恢复`,
    paid: "按次付费",
    otherOrg: "另一个组织",
    reason: {
      "same-login": "和当前账号是同一个登录，共用额度",
      expired: "登录已过期，请先重新登录",
      "signed-out": "还没登录",
      "not-installed": "没有安装",
      "cannot-take-over": "不能接手任务"
    },
    warn: {
      "same-ai": "同一家 AI 之间换号，供应商可能当作绕过限额，风险由你承担。",
      "other-organization": (org) => `它登录的是另一个组织${org ? `（${org}）` : ""}，交接说明会带到那边。`,
      paid: "按次付费，sideby 不限制花费。",
      conversation: (label) => `这个聊天之前的内容会一起带给 ${label}。它自己在后台跑着的命令会停掉。`
    },
    sameChat: "还在这个聊天里继续，只能换其他 Claude 账号。",
    goesOn: "换好后它会自己接着做。",
    nextMessage: "换好后，你的下一条消息由新账号回答。如果它是额度用完才停的，会自己接着做。",
    turnEnd: "它正在工作，会在这一轮结束后交接。",
    apiFold: (n) => `显示按次付费的 API 账号（${n}）`,
    go: (label) => `交给 ${label}`,
    goChat: (label) => `换到 ${label}`,
    cancel: "取消",
    close: "关闭",
    problem: {
      "auto-handoff-off": "要先打开自动接力。打开后新启动的会话才能交接。",
      "not-started-by-sideby": "这个会话不是由 sideby 带着自动接力启动的，换不了。下次用 sideby 启动就可以。",
      "run-ended": "带着这个会话的 `sideby run` 已经退出，没法交接了。先结束会话，再用复制的命令恢复它。",
      "older-sideby": "这个会话是旧版 sideby 启动的，重启一次就能交接。",
      "cannot-hand-over": "这种会话还不能由 sideby 交接。可以用 Orca 聊天里的「Hand off to agent」。",
      "waiting-for-answer": "它在等你回答。先回答，再交接。",
      "no-account": "还没有别的账号能接手。",
      "no-account-chat": "还没有别的账号能接着这个聊天。",
      "all-full": "现在没有账号能接手，原会话不会动。",
      working: "它正在工作。等这一轮结束，再换账号。",
      "cannot-tell": "暂时看不出它是不是在工作，请稍后再试。",
      "chat-setup": "要先让 sideby 管理 Orca 里的 Antigravity 聊天账号，然后重启 Orca。",
      "orca-chooses": "现在由 Orca 自己选 Antigravity 账号，请在 Orca 的账号设置里换。"
    },
    firstBack: (label, when) => `最早是 ${label}，${when} 后恢复。`,
    act: {
      "waiting-for-answer": "去回答",
      "older-sideby": "重启会话",
      "no-account": "添加账号",
      "auto-handoff-off": "复制开启命令",
      "not-started-by-sideby": "复制启动命令",
      "run-ended": "复制恢复命令",
      "chat-setup": "复制设置命令",
      working: "再看一次",
      "cannot-tell": "再看一次"
    },
    state: {
      requested: (to) => `这一轮结束后交给 ${to}`,
      nextTurn: (to) => `下一轮结束后交给 ${to}。它停着的话，随便发一句就行。`,
      asks: "它有件事要你确认，确认后就继续交接。",
      writing: (to) => `正在写交接说明，然后交给 ${to}`,
      starting: (to) => `正在启动 ${to}`,
      done: (from) => `从 ${from} 接过来`,
      refused: (to) => `没有交给 ${to}`,
      failed: (to) => `${to} 没能接手，任务没丢`,
      cancelled: "已取消，留在原账号"
    },
    why: {
      "ended-early": "它一打开就退出了。",
      "cannot-start": "它没能启动。",
      "did-not-exit": "原会话没有退出，所以没有交接。",
      "send-message": "在聊天里发任意一条消息，它就会接着做。",
      "next-message": "你的下一条消息由它回答。",
      refused: "它现在不能接手了，请选别的账号。",
      "session-ended": "会话先结束了，没有交接。",
      "session-changed": "那个终端已经换成别的会话，没有交接。",
      again: "在聊天里发任意一条消息，会再试一次。"
    },
    changed: "这个会话刚刚有变化，请再看一次。",
    undo: "取消",
    skip: "不等了，用简短说明",
    backCommand: "复制回到原会话的命令",
    hide: "知道了"
  },
  en: {
    item: "Hand over to…",
    itemChat: "Use another account…",
    cannot: (ai) => `${ai} sessions can't be handed over yet`,
    title: "Hand over to another AI",
    titleChat: "Go on with another account",
    loading: "Checking which accounts can take over…",
    retry: "Try again",
    failed: "Couldn't load the accounts. Try again.",
    old: "Update sideby first, then restart Orca",
    auto: "Automatic",
    autoNow: (label) => `now ${label}`,
    left: (n) => `${n}% left`,
    used: "Used up",
    back: (when) => `back in ${when}`,
    paid: "Pay per request",
    otherOrg: "another organization",
    reason: {
      "same-login": "Same login as this account, so the same quota",
      expired: "Sign-in expired, sign in again first",
      "signed-out": "Not signed in",
      "not-installed": "Not installed",
      "cannot-take-over": "Can't take over a task"
    },
    warn: {
      "same-ai": "Moving between accounts of one AI can look like getting around a limit. That risk is yours.",
      "other-organization": (org) => `It is signed in to another organization${org ? ` (${org})` : ""}. The handoff brief goes there.`,
      paid: "You pay per request. sideby does not limit the cost.",
      conversation: (label) => `${label} gets what was said in this chat so far. Commands the chat still runs in the background stop.`
    },
    sameChat: "It goes on in this chat, so only other Claude accounts can take over.",
    goesOn: "It goes on by itself once it is moved.",
    nextMessage: "The new account answers your next message. If a used-up quota stopped this chat, it goes on by itself.",
    turnEnd: "It is working now and hands over when this turn ends.",
    apiFold: (n) => `Show pay-per-request API accounts (${n})`,
    go: (label) => `Hand over to ${label}`,
    goChat: (label) => `Switch to ${label}`,
    cancel: "Cancel",
    close: "Close",
    problem: {
      "auto-handoff-off": "Turn on Auto Handoff first. Sessions you start after that can be handed over.",
      "not-started-by-sideby": "sideby didn't start this session with Auto Handoff, so it can't be handed over. The next one you start with sideby can.",
      "run-ended": "The `sideby run` beside this session has ended, so nothing can hand it over. End the session, then resume it with the copied command.",
      "older-sideby": "An older sideby started this session. Restart it once, then hand it over.",
      "cannot-hand-over": `sideby can't hand over this kind of session yet. In the chat, use Orca's own "Hand off to agent".`,
      "waiting-for-answer": "It waits for your answer. Answer first, then hand it over.",
      "no-account": "There is no other account that can take over.",
      "no-account-chat": "There is no other account this chat can go on with.",
      "all-full": "No account can take over now. This session stays as it is.",
      working: "It is working now. Change its account when this turn ends.",
      "cannot-tell": "sideby can't tell whether it is working right now. Try again in a moment.",
      "chat-setup": "Let sideby choose the account of Antigravity chats in Orca first, then restart Orca.",
      "orca-chooses": "Orca chooses the Antigravity account itself now. Change it in Orca's account settings."
    },
    firstBack: (label, when) => `${label} is back first, in ${when}.`,
    act: {
      "waiting-for-answer": "Answer it",
      "older-sideby": "Restart session",
      "no-account": "Add an account",
      "auto-handoff-off": "Copy the command",
      "chat-setup": "Copy the command",
      working: "Check again",
      "cannot-tell": "Check again",
      "not-started-by-sideby": "Copy the command",
      "run-ended": "Copy the command"
    },
    state: {
      requested: (to) => `Goes to ${to} when this turn ends`,
      nextTurn: (to) => `Goes to ${to} after its next turn. If it is idle, write anything there.`,
      asks: "It asks you something first. Answer it and the hand-over goes on.",
      writing: (to) => `Writing the brief, then ${to} takes over`,
      starting: (to) => `Starting ${to}`,
      done: (from) => `Taken over from ${from}`,
      refused: (to) => `Not handed over to ${to}`,
      failed: (to) => `${to} did not take over. Your task is safe.`,
      cancelled: "Cancelled. It stays in its account."
    },
    why: {
      "ended-early": "It ended right after it started.",
      "cannot-start": "It could not be started.",
      "did-not-exit": "The session did not exit, so nothing was handed over.",
      "send-message": "Send any message in this chat and it goes on.",
      "next-message": "It answers your next message.",
      refused: "It can't take over any more. Pick another account.",
      "session-ended": "The session ended first, so nothing was handed over.",
      "session-changed": "That terminal is in another session now, so nothing was handed over.",
      again: "Send any message in this chat to try again."
    },
    changed: "This session just changed. Check again.",
    undo: "Cancel",
    skip: "Don't wait, use a short brief",
    backCommand: "Copy the command that goes back",
    hide: "Got it"
  }
};
var OPEN = /* @__PURE__ */ new Set(["requested", "writing", "starting"]);
var STARTS = /* @__PURE__ */ new Set(["claude", "codex", "grok"]);
var LOOK_MS = 1500;
var LATER_MS = 5e3;
var SOON_MS = 6e4;
var LOOK_FOR_MS = 30 * 6e4;
var STARTED_MS = 2e4;
function handoverItem(text4, row, family, name) {
  if (family === "agy" && row.chat) return { text: text4.itemChat };
  if (String(row.sessionId || "").startsWith("sleeping:")) return null;
  if (!STARTS.has(family)) return { text: text4.item, off: text4.cannot(name) };
  return { text: family === "claude" && row.chat ? text4.itemChat : text4.item };
}
function handoverNotes(text4, plan, picked) {
  const notes = [];
  const c = plan.choices.find((x2) => x2.ref === (picked === "auto" ? plan.auto : picked));
  if (plan.place === "agy-chat" && c) notes.push({ warn: true, text: text4.warn.conversation(c.label) });
  if (c)
    for (const w2 of c.warnings ?? []) {
      if (picked === "auto" && plan.place !== "agy-chat" && w2 !== "paid") continue;
      const say = text4.warn[w2];
      if (say) notes.push({ warn: true, text: typeof say === "function" ? say(c.organization) : say });
    }
  if (plan.place === "chat") notes.push({ text: text4.sameChat });
  if (plan.place === "agy-chat") notes.push({ text: plan.continues ? text4.goesOn : text4.nextMessage });
  if (plan.when === "turn-end") notes.push({ text: text4.turnEnd });
  return notes;
}
function outcomeFor(outcomes, row, hidden = /* @__PURE__ */ new Set()) {
  const own3 = outcomes.find((o) => o.sessionId === row.sessionId && !hidden.has(o.id));
  if (own3) return own3;
  const from = new Set(row.handedOverFrom ?? []);
  return outcomes.find((o) => o.state === "done" && from.has(o.sessionId) && !hidden.has(o.id));
}
function createHandoverView(o) {
  const { el: el2, text: T2, request } = o;
  let row = null;
  let plan = null;
  let error = "";
  let picked = "";
  let showApi = false;
  let busy = false;
  let asked = 0;
  let outcomes = [];
  let timer = 0;
  let since = 0;
  let looked = 0;
  const hidden = /* @__PURE__ */ new Set();
  const label = (ref) => plan?.choices.find((c) => c.ref === ref)?.label ?? ref;
  const when = (iso) => o.until(iso);
  const young = (x2) => x2.state === "done" && Date.now() - Date.parse(x2.at) < STARTED_MS;
  const problemOf = (res) => res?.old ? T2.old : res?.code === "changed" ? T2.changed : res?.code === "no-pick" ? T2.why.refused : T2.why[res?.code === "did-not-exit" ? res.code : ""] ?? T2.problem[res?.code] ?? (res?.error || T2.failed);
  async function load2() {
    const mine = ++asked;
    plan = null;
    error = "";
    o.redraw();
    const res = await request("handoff.plan", { sessionId: row.sessionId }).catch(() => null);
    if (mine !== asked || !row) return;
    if (!res?.ok) error = problemOf(res);
    else {
      plan = res.plan;
      const first = plan.choices.find((c) => c.ok && c.kind !== "api")?.ref ?? "";
      picked = plan.auto && plan.place !== "agy-chat" ? "auto" : plan.auto ?? first;
      if (plan.pending) void look2();
    }
    o.redraw();
  }
  function open(next) {
    row = next;
    showApi = false;
    busy = false;
    o.open();
    void load2();
  }
  function closed() {
    asked++;
    row = null;
    plan = null;
  }
  async function send(params) {
    busy = true;
    o.redraw();
    const target = row;
    const seen = { ...plan.from ? { from: plan.from } : {}, ...plan.run ? { run: plan.run } : {} };
    const res = await request("handoff.request", { sessionId: target.sessionId, ...seen, ...params }).catch(
      () => null
    );
    busy = false;
    if (!res?.ok) {
      if (res?.code === "already-asked" && row) return load2();
      error = problemOf(res);
      plan = null;
      return o.redraw();
    }
    o.close();
    since = Date.now();
    await look2();
  }
  async function look2() {
    clearTimeout(timer);
    timer = 0;
    looked = Date.now();
    const res = await request("handoff.outcomes").catch(() => null);
    if (res?.ok) {
      const next = Array.isArray(res.outcomes) ? res.outcomes : [];
      const moved = JSON.stringify(next) !== JSON.stringify(outcomes);
      outcomes = next;
      if (moved) o.changed();
    }
    if (!outcomes.some((x2) => OPEN.has(x2.state) || young(x2))) {
      if (since) o.changed();
      since = 0;
      return;
    }
    since ||= Date.now();
    const age = Date.now() - since;
    if (age < LOOK_FOR_MS) timer = setTimeout(() => void look2(), age < SOON_MS ? LOOK_MS : LATER_MS);
  }
  async function act(name, x2) {
    const res = await request(name, {
      sessionId: x2.sessionId,
      ask: x2.id,
      ...name === "handoff.request" ? { now: true } : {}
    }).catch(() => null);
    if (!res?.ok) o.popup(problemOf(res));
    await look2();
  }
  const button = (words2, onclick, kind = "") => el2("button", {
    class: `btn btn-sm${kind}`,
    type: "button",
    text: words2,
    disabled: busy,
    onclick: (ev) => {
      ev.stopPropagation();
      onclick();
    }
  });
  const head = () => el2(
    "div",
    { class: "pop-h" },
    el2("span", { text: (plan ? plan.place !== "terminal" : row.chat) ? T2.titleChat : T2.title })
  );
  const about = () => el2("div", {
    class: "hand-about",
    text: [row.title || row.shortId, row.accountLabel || row.account].join(" · ")
  });
  const foot = (...kids) => footWith([], ...kids);
  const footWith = (notes, ...kids) => el2(
    "div",
    { class: "hand-foot" },
    ...notes,
    button(T2.cancel, () => o.close()),
    ...kids
  );
  function choice(value, c, first) {
    const auto = value === "auto";
    const under = auto ? T2.autoNow(c.label) : c.reason === "full" ? c.resetsAt ? T2.back(when(c.resetsAt)) : "" : c.reason ? T2.reason[c.reason] : [o.name(c.family), c.warnings?.includes("other-organization") && T2.otherOrg].filter(Boolean).join(" · ");
    const left = c.usedPercent === void 0 || c.kind === "api" ? null : Math.max(0, 100 - c.usedPercent);
    return el2(
      "label",
      { class: `hand-opt${c.ok ? "" : " off"}`, "data-to": value },
      el2("input", {
        type: "radio",
        name: "hand-to",
        checked: picked === value,
        disabled: !c.ok || busy,
        ...first ? { "data-first": "" } : {},
        onchange: () => {
          picked = value;
          o.redraw();
        }
      }),
      o.badge(c.family),
      el2(
        "span",
        { class: "hand-who" },
        el2("b", { text: auto ? T2.auto : c.label }),
        under ? el2("span", { text: under }) : null
      ),
      c.kind === "api" ? el2("span", { class: "hand-room", text: c.ok ? T2.paid : "" }) : left === null ? null : el2(
        "span",
        { class: `hand-room${left < 30 ? " low" : ""}` },
        el2("span", { text: c.reason === "full" ? T2.used : T2.left(left) }),
        el2("i", {}, el2("i", { style: { width: `${c.reason === "full" ? 0 : left}%` } }))
      )
    );
  }
  function problemAction(p) {
    const words2 = T2.act[p.code];
    if (!words2) return null;
    const copies = ["auto-handoff-off", "not-started-by-sideby", "run-ended", "chat-setup"].includes(p.code);
    if (p.code === "working" || p.code === "cannot-tell")
      return button(words2, () => void load2(), " btn-primary");
    return button(
      words2,
      () => {
        const target = row;
        o.close();
        if (copies) o.copy(p.command);
        else if (p.code === "no-account") o.addAccount();
        else if (p.code === "older-sideby") o.restart(target);
        else o.jump(target);
      },
      " btn-primary"
    );
  }
  function view() {
    if (!row) return [];
    if (error)
      return [
        head(),
        about(),
        el2("div", { class: "hand-note warn", role: "alert", text: error }),
        foot(button(T2.retry, () => void load2(), " btn-primary"))
      ];
    if (!plan)
      return [head(), about(), el2("div", { class: "hand-note", role: "status", text: T2.loading }), foot()];
    if (plan.pending)
      return [
        head(),
        about(),
        el2("div", {
          class: "hand-note",
          text: stateWords(plan.pending, plan.asks)
        }),
        el2(
          "div",
          { class: "hand-foot" },
          button(T2.close, () => o.close())
        )
      ];
    const p = plan.problem;
    const api = plan.choices.filter((c) => c.kind === "api");
    const subs = plan.choices.filter((c) => c.kind !== "api");
    const say = p && (T2.problem[p.code === "no-account" && plan.place !== "terminal" ? "no-account-chat" : p.code] ?? p.detail);
    const auto = plan.place !== "agy-chat" && plan.choices.find((c) => c.ref === plan.auto);
    const notes = p ? [] : handoverNotes(T2, plan, picked);
    const to = plan.choices.find((c) => c.ref === (picked === "auto" ? plan.auto : picked) && c.ok);
    const said = [true, false].map((warn) => {
      const lines = notes.filter((n) => Boolean(n.warn) === warn).map((n) => el2("div", { text: n.text }));
      return lines.length ? el2("div", { class: `hand-note${warn ? " warn" : ""}` }, ...lines) : null;
    });
    return [
      head(),
      about(),
      say ? el2("div", {
        class: "hand-note warn",
        role: "status",
        text: [say, p.resetsAt && T2.firstBack(label(p.ref), when(p.resetsAt))].filter(Boolean).join(o.gap)
      }) : null,
      plan.choices.length ? el2(
        "div",
        { class: "hand-list", role: "radiogroup", "aria-label": T2.title },
        auto ? choice("auto", auto, true) : null,
        ...subs.map((c, i) => choice(c.ref, c, !auto && i === 0)),
        ...showApi ? api.map((c) => choice(c.ref, c, false)) : []
      ) : null,
      api.length && !showApi ? el2("button", {
        class: "hand-more",
        type: "button",
        text: T2.apiFold(api.length),
        onclick: () => {
          showApi = true;
          o.redraw();
        }
      }) : null,
      footWith(
        said,
        p && !to ? problemAction(p) : el2("button", {
          class: "btn btn-sm btn-primary",
          type: "button",
          disabled: !to || busy,
          text: to ? (plan.place === "terminal" ? T2.go : T2.goChat)(to.label) : T2.title,
          onclick: () => void send({ to: picked === "auto" ? "auto" : to.ref })
        })
      )
    ];
  }
  function stateWords(x2, asks) {
    if (x2.state === "cancelled") return T2.state.cancelled;
    if (asks && x2.state === "writing") return T2.state.asks;
    const key = x2.state === "requested" && x2.waits === "next-turn" ? "nextTurn" : x2.state;
    return T2.state[key](x2.state === "done" ? x2.fromLabel ?? x2.from : x2.toLabel ?? x2.to ?? "");
  }
  function line(x2, inList, r) {
    const words2 = stateWords(x2, r?.status === "needs-you");
    const done = !OPEN.has(x2.state);
    return el2(
      "div",
      {
        class: `s-hand ${x2.state}${inList ? " in-list" : ""}`,
        key: `hand-${x2.id}`,
        role: x2.state === "failed" || x2.state === "refused" ? "alert" : "status",
        onclick: (ev) => ev.stopPropagation()
      },
      OPEN.has(x2.state) ? el2("i", { class: "hand-spin", "aria-hidden": "true" }) : null,
      el2(
        "span",
        { class: "hand-say" },
        inList && x2.title ? el2("b", { text: x2.title }) : null,
        el2("span", { text: words2 }),
        x2.state === "done" && x2.next === "message" ? el2("span", { text: T2.why["next-message"] }) : null,
        x2.state === "failed" || x2.state === "refused" ? el2("span", {
          title: x2.detail,
          text: T2.why[x2.reason ?? (x2.state === "refused" ? "refused" : "")] ?? x2.detail
        }) : null,
        x2.state === "failed" && x2.next === "message" ? el2("span", { text: T2.why.again }) : null
      ),
      el2(
        "span",
        { class: "hand-acts" },
        x2.state === "requested" || x2.state === "writing" ? button(T2.undo, () => void act("handoff.cancel", x2)) : null,
        x2.state === "writing" ? button(T2.skip, () => void act("handoff.request", x2)) : null,
        x2.state === "failed" && x2.command ? button(T2.backCommand, () => o.copy(x2.command), " btn-primary") : null,
        done && x2.state !== "done" ? button(T2.hide, () => {
          hidden.add(x2.id);
          o.changed();
        }) : null
      )
    );
  }
  return {
    open,
    closed,
    view,
    look: look2,
    /** WHY: a hand-over can begin or go on without this sidebar, so each new list is a moment to look, at most one in 5 s. */
    follow() {
      const left = LATER_MS - (Date.now() - looked);
      if (left <= 0) void look2();
      else if (!timer) timer = setTimeout(() => void look2(), left);
    },
    focus: (pop) => pop.querySelector("input:checked, input[data-first], .btn-primary, .btn")?.focus(),
    rowLine(r) {
      const x2 = outcomeFor(outcomes, r, hidden);
      return x2 ? line(x2, false, r) : null;
    },
    key: () => outcomes.map((x2) => `${x2.id} ${x2.sessionId} ${x2.state} ${x2.waits} ${hidden.has(x2.id)} ${young(x2)}`).join(),
    /** WHY: an Antigravity Chat stays in its row while it moves, so a finished move needs no card of its own. */
    notices(rows) {
      const shown = new Set(rows.flatMap((r) => [r.sessionId, ...r.handedOverFrom ?? []]));
      return outcomes.filter((x2) => !hidden.has(x2.id) && !shown.has(x2.sessionId)).filter(
        (x2) => x2.state === "failed" || x2.state === "starting" && !x2.ofChat || young(x2) && !x2.next && !x2.ofChat
      ).map((x2) => line(x2.state === "done" ? { ...x2, state: "starting" } : x2, true));
    }
  };
}

// shared.js
function updatedAge(ms) {
  const m = Number.isFinite(ms) ? Math.floor(ms / 6e4) : 0;
  if (m < 1) return { key: "time.justNow" };
  if (m < 60) return { key: "time.minAgo", n: m };
  const h2 = Math.floor(m / 60);
  if (h2 < 24) return { key: "time.hAgo", n: h2 };
  return { key: "time.dAgo", n: Math.floor(h2 / 24) };
}
function categoryOrder(seen, saved) {
  const has = new Set(seen);
  const out = [];
  for (const c of [...saved, ...seen]) if (c && has.has(c) && !out.includes(c)) out.push(c);
  if (has.has("")) out.push("");
  return out;
}
function historyWhen(iso, now) {
  const ts = Date.parse(iso || "");
  if (!Number.isFinite(ts)) return null;
  const ms = Math.max(0, now - ts);
  if (ms < 7 * 864e5) return updatedAge(ms);
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  return { key: "time.on", date: d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) };
}
function historyWhenNext(iso, now) {
  const ts = Date.parse(iso || "");
  if (!Number.isFinite(ts)) return Number.POSITIVE_INFINITY;
  const ms = Math.max(0, now - ts);
  if (ms < 7 * 864e5) {
    const step = ms < 36e5 ? 6e4 : ms < 864e5 ? 36e5 : 864e5;
    return ts + (Math.floor(ms / step) + 1) * step;
  }
  return new Date(new Date(now).getFullYear() + 1, 0, 1).getTime();
}
function dateFormatter() {
  const made = /* @__PURE__ */ new Map();
  return (date, locale, options) => {
    const key = `${locale} ${JSON.stringify(options)}`;
    let f = made.get(key);
    if (!f) {
      f = new Intl.DateTimeFormat(locale, options);
      made.set(key, f);
    }
    return f.format(date);
  };
}
function findSkills(list2, query) {
  const plain3 = (text4) => text4.toLowerCase().replace(/[\s_:-]+/g, " ").trim();
  const words2 = plain3(query.replace(/(^|\s)(?:\/skill:|[/$])/gi, "$1")).split(" ").filter((w2) => /[\p{L}\p{N}]/u.test(w2));
  if (!words2.length) return [...list2];
  const whole = words2.join(" ");
  const joined = words2.join("");
  const starts = words2.map((w2) => {
    const safe = w2.replace(/[^\p{L}\p{N}]/gu, "\\$&");
    return new RegExp(/^[a-z0-9]/.test(w2) ? `(?<![a-z0-9])${safe}` : safe);
  });
  const rank = (s) => {
    const name = plain3(s.name);
    if (name === whole) return 0;
    const parts = name.split(" ");
    if (parts.join("") === joined) return 1;
    if (name.startsWith(whole)) return 2;
    const inside = words2.some((w2, i) => name.includes(w2) && !starts[i].test(name)) ? 0.5 : 0;
    if (words2.every((w2) => name.includes(w2)) && !inside) return 3;
    if (parts.length > 1 && parts.map((p) => p[0]).join("") === joined) return 3.2;
    const own3 = s.hintFrom === "description";
    const texts = [name, [s.scene, ...s.tags ?? []].join("\n"), [own3 ? "" : s.hint, s.note].join("\n")];
    for (let n = 1; n <= texts.length; n++) {
      const said2 = texts.slice(0, n).join("\n").toLowerCase();
      if (words2.every((w2) => said2.includes(w2))) return 2 + n + inside;
    }
    const said = texts.join("\n").toLowerCase();
    const about = `${s.description ?? ""}
${own3 ? s.hint : ""}`.toLowerCase();
    if (words2.every((w2, i) => said.includes(w2) || starts[i].test(about))) return 6 + inside;
    return joined.length > 2 && parts.some((_2, i) => parts.slice(i).join("").startsWith(joined)) ? 7 : -1;
  };
  const found = list2.map((s) => ({ s, at: rank(s) })).filter((x2) => x2.at >= 0).sort((a, b) => a.at - b.at).map((x2) => x2.s);
  if (found.length) return found;
  const slip = (a, b) => {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    const [x2, y2] = [a.slice(i), b.slice(i)];
    const swapped = x2[0] === y2[1] && x2[1] === y2[0] && x2.slice(2) === y2.slice(2);
    return x2.slice(1) === y2 || x2 === y2.slice(1) || x2.slice(1) === y2.slice(1) || swapped;
  };
  const near = (w2, part) => part.startsWith(w2) || w2.length > 4 && [-1, 0, 1].some((n) => slip(w2, part.slice(0, w2.length + n)));
  return list2.filter(
    (s) => words2.every(
      (w2) => plain3(s.name).split(" ").some((part) => near(w2, part))
    )
  );
}
function highlightParts(text4, words2) {
  const low = text4.toLowerCase();
  const marks = [];
  for (const w2 of words2) {
    const lw = w2.toLowerCase();
    if (!lw) continue;
    for (let at2 = low.indexOf(lw); at2 >= 0; at2 = low.indexOf(lw, at2 + lw.length))
      marks.push([at2, at2 + lw.length]);
  }
  marks.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out = [];
  let pos = 0;
  for (const [from, to] of marks) {
    if (to <= pos) continue;
    const start2 = Math.max(from, pos);
    if (start2 > pos) out.push({ text: text4.slice(pos, start2), hit: false });
    out.push({ text: text4.slice(start2, to), hit: true });
    pos = to;
  }
  if (pos < text4.length) out.push({ text: text4.slice(pos), hit: false });
  return out;
}
function historyEmpty(v2) {
  if (v2.total > 0) return null;
  const searching = v2.q.trim() !== "";
  const widen = v2.since !== "all";
  if (v2.state === "building") return { key: "hist.emptyBuilding", widen: false, tools: false };
  if (v2.unreadable) return { key: "hist.emptyUnreadable", widen: false, tools: false };
  if (v2.accounts === 0) return { key: "hist.emptyNoAccounts", widen: false, tools: false, accounts: true };
  if (v2.stored === 0 && !searching) return { key: "hist.emptyNone", widen: false, tools: false };
  if (searching && v2.project)
    return { key: "hist.emptyMatchProject", widen, tools: !v2.tools, everywhere: true };
  if (searching) return { key: "hist.emptyMatch", widen, tools: !v2.tools };
  if (v2.project) return { key: "hist.emptyProject", widen, tools: false };
  return { key: widen ? "hist.emptySince" : "hist.emptyNone", widen, tools: false };
}
function foldToolCalls(messages) {
  const out = [];
  for (const m of messages) {
    const last = out[out.length - 1];
    if (m.role !== "tool") out.push(m);
    else if (last && last.role === "tools") last.tools.push(m.tool || m.text);
    else
      out.push(
        m.at ? { role: "tools", tools: [m.tool || m.text], n: m.n, at: m.at } : { role: "tools", tools: [m.tool || m.text], n: m.n }
      );
  }
  return out;
}
function mdBlocks(text4) {
  const lines = text4.replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  const cells = (line) => {
    let s = line.trim();
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
    return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
  };
  const isRule = (line) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line) && line.includes("-");
  const listItem = (line) => /^\s{0,3}([-*+]|\d{1,9}[.)])\s+(.*)$/.exec(line);
  let para = [];
  const flush = () => {
    if (para.length) out.push({ type: "p", text: para.join("\n") });
    para = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s{0,3}(`{3,}|~{3,})\s*([\w+-]*)/.exec(line);
    if (fence) {
      flush();
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      out.push({ type: "code", lang: fence[2] || "", text: body.join("\n") });
      continue;
    }
    if (!line.trim()) {
      flush();
      i++;
      continue;
    }
    const head = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (head) {
      flush();
      out.push({ type: "h", level: head[1].length, text: head[2] });
      i++;
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      out.push({ type: "hr" });
      i++;
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && isRule(lines[i + 1])) {
      const headCells = cells(line);
      const align = cells(lines[i + 1]).map(
        (c) => c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : c.startsWith(":") ? "left" : ""
      );
      if (align.length === headCells.length) {
        flush();
        const rows = [];
        i += 2;
        while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
          const r = cells(lines[i++]);
          rows.push(headCells.map((_2, k2) => r[k2] ?? ""));
        }
        out.push({ type: "table", head: headCells, align, rows });
        continue;
      }
    }
    if (/^\s{0,3}>/.test(line)) {
      flush();
      const body = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i]))
        body.push(lines[i++].replace(/^\s{0,3}>\s?/, ""));
      out.push({ type: "quote", text: body.join("\n") });
      continue;
    }
    const item = listItem(line);
    if (item && (!para.length || !/\d/.test(item[1]) || /^1\D/.test(item[1]))) {
      flush();
      const ordered = /\d/.test(item[1]);
      const items = [];
      while (i < lines.length) {
        const m = listItem(lines[i]);
        if (m && /\d/.test(m[1]) === ordered) items.push(m[2]);
        else if (items.length && lines[i].trim() && /^\s{2,}/.test(lines[i]))
          items[items.length - 1] += "\n" + lines[i].trim();
        else break;
        i++;
      }
      out.push({ type: "list", ordered, items });
      continue;
    }
    para.push(line);
    i++;
  }
  flush();
  return out;
}
function mdInline(text4) {
  const out = [];
  const re2 = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|\*([^*\s][^*\n]*?)\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let last = 0;
  for (const m of text4.matchAll(re2)) {
    if (m.index > last) out.push({ t: "text", text: text4.slice(last, m.index) });
    if (m[1]) out.push({ t: "code", text: m[2].trim() || m[2] });
    else if (m[3] || m[4]) out.push({ t: "b", text: m[3] || m[4] });
    else if (m[5]) out.push({ t: "i", text: m[5] });
    else out.push({ t: "a", text: m[6], href: m[7] });
    last = m.index + m[0].length;
  }
  if (last < text4.length) out.push({ t: "text", text: text4.slice(last) });
  return out;
}
function panelLang(host, saved, browser) {
  if (host === "en" || host === "zh") return host;
  if (saved === "en" || saved === "zh") return saved;
  return /^zh/i.test(browser || "") ? "zh" : "en";
}
function projectGroups(list2, opts = {}) {
  const at2 = new Map((opts.shown ?? []).map((k2, i) => [k2, i]));
  const stateOf = (s) => s.status === "needs-you" ? "needs" : s.status === "busy" ? "busy" : s.unread ? "fresh" : "idle";
  const rank = { needs: 0, fresh: 1, busy: 2, idle: 3 };
  const quiet = (s) => s.status === "sleeping" && !s.unread && !at2.has(groupRowId(s));
  const groups = /* @__PURE__ */ new Map();
  const add = (s, kind, key, name) => {
    const g2 = groups.get(key) ?? {
      key,
      kind,
      name,
      here: kind === "project" && Boolean(opts.here) && s.project === opts.here,
      rows: [],
      asleep: [],
      needs: 0,
      fresh: 0,
      busy: 0,
      idle: 0,
      open: false
    };
    groups.set(key, g2);
    if (quiet(s)) g2.asleep.push(s);
    else {
      g2.rows.push(s);
      g2[stateOf(s)]++;
    }
  };
  const awake = new Set(
    list2.filter((s) => !s.bot && (!quiet(s) || at2.has(`project:${s.project || ""}`))).map((s) => s.project || "")
  );
  const said = (s) => Date.parse(s.waitingFor?.at || (s.status === "busy" ? "" : s.lastReply?.at) || "") || 0;
  const newest = (a, b) => said(b) - said(a) || (Date.parse(b.startedAt || "") || 0) - (Date.parse(a.startedAt || "") || 0);
  for (const s of list2) {
    if (s.bot) add(s, "bots", "bots", "");
    else if (awake.has(s.project || "")) add(s, "project", `project:${s.project || ""}`, s.projectName || "");
    else add(s, "asleep", "asleep", "");
  }
  const last = { project: 0, bots: 1, asleep: 2 };
  const out = [...groups.values()].sort(
    (a, b) => last[a.kind] - last[b.kind] || Number(b.here) - Number(a.here) || (at2.get(a.key) ?? at2.size) - (at2.get(b.key) ?? at2.size) || b.needs - a.needs || b.fresh - a.fresh || b.busy - a.busy
  );
  const few = out.reduce((n, g2) => n + (g2.kind === "asleep" ? 0 : g2.rows.length || g2.asleep.length), 0) <= 12;
  for (const g2 of out) {
    g2.open = g2.kind !== "asleep" ? few || g2.here || g2.needs > 0 : out.length === 1;
    g2.rows.sort((a, b) => {
      const [x2, y2] = [at2.get(groupRowId(a)), at2.get(groupRowId(b))];
      return Number(b.status === "needs-you") - Number(a.status === "needs-you") || Number(x2 !== void 0) - Number(y2 !== void 0) || (x2 ?? 0) - (y2 ?? 0) || rank[stateOf(a)] - rank[stateOf(b)] || newest(a, b);
    });
    g2.asleep.sort(newest);
  }
  return out;
}
function groupRowId(s) {
  return `${s.account || ""} ${s.sessionId}`;
}
function groupWords(g2, lang) {
  const zh = lang === "zh";
  const name = g2.kind === "bots" ? zh ? "Orca bot" : "Orca bots" : g2.kind === "asleep" ? zh ? "其他项目的休眠 Chat" : "Sleeping in other projects" : g2.name || (zh ? "无文件夹" : "No folder");
  const asleep = g2.asleep.length;
  const quiet = !g2.needs && !g2.fresh && !g2.busy;
  const marks = [
    {
      kind: "needs",
      n: g2.needs,
      text: zh ? `${g2.needs} 个在等你` : `${g2.needs} need${g2.needs === 1 ? "s" : ""} you`
    },
    { kind: "fresh", n: g2.fresh, text: zh ? `${g2.fresh} 条新回复` : `${g2.fresh} new` },
    { kind: "busy", n: g2.busy, text: zh ? `${g2.busy} 个运行中` : `${g2.busy} working` },
    { kind: "idle", n: quiet ? g2.idle : 0, text: zh ? `${g2.idle} 个空闲` : `${g2.idle} idle` },
    {
      kind: "idle",
      n: quiet && !g2.idle ? asleep : 0,
      text: zh ? `${asleep} 个已休眠` : `${asleep} asleep`
    }
  ];
  return { name, marks: marks.filter((m) => m.n > 0) };
}
function runningCount(list2) {
  return list2.filter((s) => s.status !== "sleeping" || s.unread).length;
}
function sessionSaid(s) {
  if (s.waitingFor) return s.waitingFor;
  return s.status !== "busy" && s.lastReply ? s.lastReply : null;
}
function rowSkills(skills2, moment, max = 3) {
  const tied = (c) => Number(Boolean(moment && c.moments?.includes(moment)));
  return (skills2 ?? []).filter((c) => c.count || tied(c)).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || tied(b) - tied(a)).slice(0, max);
}
function applySideProgress(held2, at2, text4) {
  if (!(at2 >= 0) || at2 > held2.length) return { answer: held2, missed: true };
  return { answer: held2.slice(0, at2) + text4, missed: false };
}
function sidePhase(turn, now) {
  if (turn.status === "done" || turn.status === "stopped" || turn.status === "failed") return turn.status;
  if (turn.answer) return "streaming";
  const asked = Date.parse(turn.askedAt || "");
  return Number.isFinite(asked) && now - asked >= 15e3 ? "slow" : "reading";
}
function keptText(turns, ids) {
  const picked = turns.filter((x2) => ids.includes(x2.id) && x2.answer.trim());
  if (picked.length < 2) return picked.map((x2) => x2.answer.trim()).join("");
  return picked.map((x2) => `**${x2.question.replace(/\s+/g, " ").trim()}**

${x2.answer.trim()}`).join("\n\n");
}
function keptEdited(text4, turns, ids) {
  return text4.trim() !== keptText(turns, ids);
}
function keptNext(text4, turns, was, now, put = was, theirs = keptEdited(text4, turns, was)) {
  if (!theirs) return keptText(turns, now);
  let out = text4;
  for (const x2 of turns) {
    const answer = x2.answer.trim();
    if (!answer || was.includes(x2.id) || !now.includes(x2.id)) continue;
    if (put.includes(x2.id) && out.includes(answer)) continue;
    const gap = !out.trim() ? "" : /\n[^\S\n]*\n[^\S\n]*$/.test(out) ? out : `${out.replace(/\n$/, "")}

`;
    out = `${gap}**${x2.question.replace(/\s+/g, " ").trim()}**

${answer}`;
  }
  return out;
}
function keptPick(draft, turns, now) {
  const put = draft.put ?? draft.turns;
  const theirs = Boolean(draft.edited) || keptEdited(draft.text, turns, draft.turns);
  return {
    text: keptNext(draft.text, turns, draft.turns, now, put, theirs),
    turns: [...now],
    put: theirs ? [.../* @__PURE__ */ new Set([...put, ...now])] : [...now],
    ...theirs ? { edited: true } : {}
  };
}
function keptNewer(was, now) {
  const [had, got] = [was?.keptRev ?? -1, now.keptRev ?? 0];
  const held2 = was?.kept;
  if (got < had || got === had && (held2?.text !== void 0 || !now.kept))
    return { kept: held2 ?? null, keptRev: had };
  const text4 = now.kept?.text ?? (held2 && held2.id === now.kept?.id ? held2.text : void 0);
  return { kept: now.kept ? { ...now.kept, text: text4 } : null, keptRev: got };
}
function sideFailed(turns, chose) {
  const last = turns?.at(-1);
  return last?.error?.code === "whole-failed" && last.id !== chose ? last : null;
}
function sideBackIn(box, back) {
  if (!back || box.text.trim()) return { text: box.text, quotes: box.quotes };
  const since = box.quotes.filter((x2) => !back.quotes.some((y2) => y2.text === x2.text));
  return { text: back.text, quotes: [...back.quotes, ...since].slice(0, 4) };
}
function sideQuote(text4) {
  const all2 = text4.replace(/\r\n?/g, "\n").replace(/[^\S\n]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (all2.length <= 1e3) return { text: all2, cut: false };
  return { text: `${all2.slice(0, 999).replace(/[\ud800-\udbff]$/, "")}…`, cut: true };
}
function sideNext(data, mine = {}, failed) {
  if (!data) return null;
  const find2 = (ref) => data.accounts.find((x2) => x2.canAnswer && x2.ref === ref);
  if (failed) {
    const a2 = find2(failed.account);
    const { model: model2 = "", effort = "" } = failed;
    return a2 ? { a: a2, pinned: false, fixed: true, model: model2, effort, read: "part" } : null;
  }
  const pin = mine.pin === void 0 ? data.pin : mine.pin;
  const held2 = pin ? find2(pin.account) : void 0;
  const a = held2 ?? find2(data.follow?.account);
  if (!a) return null;
  const from = held2 ? { model: pin.model ?? a.model, effort: pin.effort ?? a.effort } : data.follow;
  const own3 = a.api ? { model: a.model } : from;
  const model = own3.model ?? "";
  const { whole } = data;
  const all2 = (mine.read ?? data.read) === "whole" && whole?.can && whole.account === a.ref && whole.model === model;
  return {
    a,
    pinned: Boolean(held2),
    model,
    effort: "effort" in own3 && own3.effort || "",
    read: all2 ? "whole" : "part"
  };
}
async function sideShrink(file) {
  const g2 = globalThis;
  if (/^text\//.test(file.type)) return { blob: file, thumb: "" };
  const pic = await g2.createImageBitmap(file).catch(() => null);
  if (!pic) return { blob: file, thumb: "" };
  const draw = (edge, type, q2) => {
    const k2 = Math.min(1, edge / Math.max(pic.width, pic.height));
    const c = g2.document.createElement("canvas");
    c.width = Math.max(1, Math.round(pic.width * k2));
    c.height = Math.max(1, Math.round(pic.height * k2));
    const x2 = c.getContext("2d");
    if (type === "image/jpeg") {
      x2.fillStyle = "#fff";
      x2.fillRect(0, 0, c.width, c.height);
    }
    x2.drawImage(pic, 0, 0, c.width, c.height);
    return new Promise((done) => c.toBlob(done, type, q2));
  };
  try {
    const small = await draw(192, "image/png");
    const bytes = new Uint8Array(await small.arrayBuffer());
    let raw = "";
    for (const b of bytes) raw += String.fromCharCode(b);
    const thumb = `data:image/png;base64,${g2.btoa(raw)}`;
    const known = /^image\/(png|jpeg|gif|webp)$/.test(file.type);
    if (known && file.size <= 12e5 && Math.max(pic.width, pic.height) <= 2e3)
      return { blob: file, thumb };
    const png = await draw(2e3, "image/png");
    return {
      blob: png && png.size <= 12e5 ? png : await draw(2e3, "image/jpeg", 0.88) ?? file,
      thumb
    };
  } finally {
    pic.close?.();
  }
}
async function sideUpload(blob, name, send, on2, gone) {
  const PIECE2 = 45e3;
  let id;
  for (let at2 = 0; ; at2 += PIECE2) {
    const bytes = new Uint8Array(await blob.slice(at2, at2 + PIECE2).arrayBuffer());
    let raw = "";
    for (const b of bytes) raw += String.fromCharCode(b);
    const last = at2 + PIECE2 >= blob.size;
    const drop = async () => {
      if (id) await send({ id, drop: true }).catch(() => {
      });
      return null;
    };
    if (gone()) return drop();
    const got = await send({ ...id ? { id } : {}, at: at2, name, last, data: globalThis.btoa(raw) });
    id = got.id;
    if (gone()) return drop();
    on2(last ? 1 : (at2 + PIECE2) / blob.size);
    if (last) return got.file;
  }
}
function selectOffer(opts) {
  const { bar, place, pick } = opts;
  const buttons = Array.from(bar.children);
  let on2 = null;
  let pressed = null;
  let back = null;
  let timer;
  let gone;
  let down = false;
  const touch = () => matchMedia("(pointer: coarse)").matches;
  const hide = () => {
    if (!on2) return;
    on2 = null;
    bar.classList.remove("on");
    bar.inert = true;
    clearTimeout(gone);
    gone = setTimeout(() => bar.remove(), 140);
  };
  const put = () => {
    if (!on2) return;
    const view = on2.view.getBoundingClientRect();
    const host = on2.host.getBoundingClientRect();
    const rects = Array.from(on2.range.getClientRects()).filter(
      (r) => r.width > 0 && r.bottom > view.top && r.top < view.bottom
    );
    if (!rects.length) return bar.classList.remove("on");
    if (bar.parentNode !== on2.host) on2.host.append(bar);
    clearTimeout(gone);
    const [wide, high] = [bar.offsetWidth, bar.offsetHeight];
    const above = { line: rects[0], top: rects[0].top - high - 6 };
    const below = { line: rects.at(-1), top: rects.at(-1).bottom + (touch() ? 24 : 6) };
    const fits = (x2) => x2.top >= view.top + 4 && x2.top + high <= view.bottom - 4;
    const at2 = (touch() ? [below, above] : [above, below]).find(fits);
    const { line } = at2 ?? below;
    const left = Math.min(line.left + (line.width - wide) / 2, view.right - wide - 4);
    bar.style.left = `${Math.max(left, view.left + 4) - host.left}px`;
    bar.style.top = `${(at2 ? at2.top : view.bottom - high - 8) - host.top}px`;
    bar.inert = false;
    bar.classList.add("on");
  };
  const toText = (range, text4) => {
    const bare = (x2) => x2.replace(/\s+/g, "");
    const said = bare(text4);
    const [end, offset] = [range.endContainer, range.endOffset];
    const walk = document.createTreeWalker(range.commonAncestorContainer, 4);
    const nodes = [];
    for (let n = walk.currentNode; n; n = walk.nextNode())
      if (n.nodeType === 3 && range.intersectsNode(n)) nodes.push(n);
    for (const n of nodes.reverse()) {
      const upTo = n === end ? offset : n.length;
      const part = bare(n.data.slice(n === range.startContainer ? range.startOffset : 0, upTo));
      if (part && said.endsWith(part)) return range.setEnd(n, upTo);
    }
  };
  const read2 = () => {
    if (pressed || bar.contains(document.activeElement)) return;
    const sel = document.getSelection();
    if (!sel?.rangeCount || sel.isCollapsed) return hide();
    const range = sel.getRangeAt(0).cloneRange();
    const from = place(range.startContainer);
    const text4 = sel.toString().trim();
    if (!from || !text4) return hide();
    toText(range, text4);
    if (!from.box.contains(range.endContainer) && place(range.endContainer)?.host !== from.host) return hide();
    on2 = { ...from, range, text: text4 };
    put();
  };
  const soon = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(read2, ms);
  };
  document.addEventListener("selectionchange", () => {
    if (!down) soon(touch() ? 250 : 80);
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (bar.contains(e.target)) {
        pressed = on2;
        return;
      }
      pressed = null;
      down = e.pointerType === "mouse";
      if (down) hide();
    },
    true
  );
  for (const name of ["pointerup", "pointercancel"])
    document.addEventListener(
      name,
      () => {
        if (!down) return;
        down = false;
        soon(0);
      },
      true
    );
  let frame = 0;
  document.addEventListener(
    "scroll",
    () => {
      if (!on2 || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        put();
      });
    },
    { capture: true, passive: true }
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (!on2 || e.isComposing) return;
      const here = document.activeElement;
      const i = buttons.indexOf(here);
      if (e.key === "Escape") {
        if (i >= 0) back?.focus?.({ preventScroll: true });
        hide();
      } else if (e.key === "Tab" && !e.shiftKey && i < 0 && bar.classList.contains("on")) {
        if (here !== document.body && !on2.host.contains(here) && !here?.contains(on2.box)) return;
        back = here;
        buttons[0].focus({ preventScroll: true });
      } else if (i >= 0 && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        buttons[(i + 1) % buttons.length].focus({ preventScroll: true });
      } else return;
      e.preventDefault();
      e.stopPropagation();
    },
    true
  );
  bar.addEventListener("mousedown", (e) => e.preventDefault());
  buttons.forEach((b, i) => {
    b.addEventListener("click", () => {
      const x2 = pressed ?? on2;
      pressed = null;
      back = null;
      if (!x2) return;
      hide();
      pick(i, x2.text, x2.range);
    });
  });
  return { hide };
}
var BUILTIN_LOGOS = {
  "claude": {
    "title": "Claude",
    "color": "#D97757",
    "path": "m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z"
  },
  "codex": {
    "title": "OpenAI",
    "path": "M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"
  },
  "grok": {
    "title": "Grok",
    "fillRule": "evenodd",
    "path": "M9.27 15.29l7.978-5.897c.391-.29.95-.177 1.137.272.98 2.369.542 5.215-1.41 7.169-1.951 1.954-4.667 2.382-7.149 1.406l-2.711 1.257c3.889 2.661 8.611 2.003 11.562-.953 2.341-2.344 3.066-5.539 2.388-8.42l.006.007c-.983-4.232.242-5.924 2.75-9.383.06-.082.12-.164.179-.248l-3.301 3.305v-.01L9.267 15.292M7.623 16.723c-2.792-2.67-2.31-6.801.071-9.184 1.761-1.763 4.647-2.483 7.166-1.425l2.705-1.25a7.808 7.808 0 00-1.829-1A8.975 8.975 0 005.984 5.83c-2.533 2.536-3.33 6.436-1.962 9.764 1.022 2.487-.653 4.246-2.34 6.022-.599.63-1.199 1.259-1.682 1.925l7.62-6.815"
  },
  "pi": {
    "title": "pi",
    "path": "M0 0v24h6v-6h6v-6H6V6h6v6h6V0Zm18 12v12h6V12Z"
  },
  "agy": {
    "title": "Antigravity",
    "color": "#3186FF",
    "gradients": [
      {
        "from": [
          4,
          8
        ],
        "to": [
          10,
          15
        ],
        "color": "#00B95C"
      },
      {
        "from": [
          8,
          2
        ],
        "to": [
          12,
          8
        ],
        "color": "#FFE432"
      },
      {
        "from": [
          18,
          2
        ],
        "to": [
          14,
          10
        ],
        "color": "#FC413D"
      }
    ],
    "path": "M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z"
  }
};

// sidechat/rules.js
var FIX = { old: "sideby update", missing: "npm install -g sideby" };
var SAID_MS = 1800;
var MOVE_MS = 160;
var MAC = /mac/i.test(globalThis.navigator?.platform ?? "");
var CLOSE_KEY = MAC ? { says: "⇧⌘W", aria: "Meta+Shift+W" } : { says: "Ctrl+Shift+W", aria: "Control+Shift+W" };
var isCloseKey = (ev) => (MAC ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey) && ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === "w";
var fill = (text4, values) => text4.replace(/\{(\w+)\}/g, (_2, k2) => String(values[k2] ?? ""));
var keyOf = (s) => `${s.account} ${s.sessionId}`;
var isDraft = (id) => id.startsWith("new");
var same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
var reasonOf = ({ code: code2, why = "" }) => code2 ?? (/not signed in/i.test(why) ? "not-signed-in" : /safe way/i.test(why) ? "no-safe-way" : /address of its API/i.test(why) ? "api-unsupported" : void 0);
var roomLeft = (a) => a.canAnswer && !(a.usedPercent >= 100);
var leastUsed = (list2) => list2.filter(roomLeft).toSorted((a, b) => (a.usedPercent ?? 0) - (b.usedPercent ?? 0))[0];
var serviceOf = ({ ref, family, api, known }) => known === false ? `? ${ref}` : api ? `api ${ref}` : family;
function sameAnswer(shown, now) {
  if (!shown) return now.service === now.source;
  if (Boolean(shown.tools) !== Boolean(now.tools)) return false;
  return ["ref", "service", "source", "model", "effort", "read"].every(
    (k2) => (shown[k2] ?? "") === (now[k2] ?? "")
  );
}
var modelsKey = (a) => `${serviceOf(a)} ${a.ref}`;
function namedChoice({
  ref,
  service,
  source,
  api,
  pinned,
  fixed,
  model = "",
  effort = "",
  read: read2,
  tools: tools2
}) {
  const reads = read2 ? { read: read2 } : {};
  return {
    ...fixed ? (
      // WHY: an account with its own key takes no model; the one it has is only looked at.
      { account: ref, ...model && !api ? { model } : {}, effort: api ? "" : effort }
    ) : pinned ? {} : { follow: true },
    ...reads,
    // WHY: ADR-0163: a sideby from before side chats had tools says nothing of them, and refuses what it does not know.
    expect: {
      account: ref,
      service,
      source,
      model,
      effort,
      ...reads,
      ...tools2 === void 0 ? {} : { tools: tools2 }
    },
    remember: false,
    rememberRead: false
  };
}
function followed(got) {
  if (got.follow || got.pin || !got.next) return got;
  const from = got.read === "whole" && got.whole?.can ? got.whole : got.accounts.find((a) => a.ref === got.next);
  if (!from) return got;
  return { ...got, follow: { account: from.account ?? got.next, model: from.model, effort: from.effort } };
}
function pastedFiles(data) {
  const files = [...data?.files ?? []];
  const text4 = files.length ? data.getData("text/plain").trim() : "";
  return !text4 || files.some((f) => f.name && text4.includes(f.name)) ? files : [];
}
var filesBack = (box, back) => [...back, ...box.filter((x2) => !back.some((y2) => y2.id === x2.id))];
function joinTurns(held2 = [], got = [], before = /* @__PURE__ */ new Set()) {
  const mine = new Map(held2.map((t) => [t.id, t]));
  const joined = got.map((t) => {
    const h2 = mine.get(t.id);
    if (!h2 || t.status !== "answering") return t;
    if (h2.status !== "answering") return h2;
    const more = stepCount(h2) - stepCount(t) || (h2.stepsLeftOut ?? 0) - (t.stepsLeftOut ?? 0);
    const base = more > 0 || !more && h2.answer.startsWith(t.answer) ? h2 : t;
    const ended = new Map(
      (base === h2 ? t : h2).steps?.flatMap((x2) => x2.status === "running" ? [] : [[x2.id, x2]])
    );
    const steps = base.steps?.map((x2) => x2.status === "running" && ended.get(x2.id) || x2);
    return same(steps, base.steps) ? base : { ...base, steps };
  });
  const known = new Set(got.map((t) => t.id));
  return [...joined, ...held2.filter((t) => !known.has(t.id) && !before.has(t.id))];
}
var waitedOf = ({ waitedMs = 0, waitsAt }) => waitedMs + (waitsAt === void 0 ? 0 : performance.now() - waitsAt);
function putWait(turn, open) {
  if (Boolean(open) === (turn.waitsAt !== void 0)) return;
  turn.waitedMs = waitedOf(turn);
  turn.waitsAt = open ? performance.now() : void 0;
}
var didThings = (turn) => Boolean(turn.steps?.some((x2) => x2.kind !== "note"));
var stepCount = ({ steps, stepsLeftOut = 0 }) => (steps?.length ?? 0) + stepsLeftOut;
function withStep({ steps = [], stepsLeftOut: left = 0 }, { step, oldest, stepsLeftOut }, late = false) {
  const now = stepsLeftOut ?? left;
  const was = step && steps.find((x2) => x2.id === step.id);
  let next = steps;
  if (was)
    next = steps.map((x2) => x2 === was && (step.status !== "running" || x2.status === "running") ? step : x2);
  else if (step && !(late && now < left)) next = [...steps, step];
  const at2 = next.findIndex((x2) => x2.id === oldest);
  if (now >= left && at2 >= 0) next = next.slice(at2);
  else if (now > left) next = next.filter((x2) => x2.id === step?.id);
  const count = Math.max(now, left);
  return { steps: next, ...count ? { stepsLeftOut: count } : {} };
}
var DOES = {
  run: ["Bash", "PowerShell"],
  read: ["Read", "NotebookRead"],
  change: ["Edit", "Write", "MultiEdit", "NotebookEdit"],
  search: ["Grep", "Glob", "LS", "ToolSearch"],
  web: ["WebFetch", "WebSearch"],
  skill: ["Skill", "SlashCommand"],
  helper: ["Task", "Agent"],
  question: ["AskUserQuestion"]
};
function stepDoes({ kind, tool = "" }) {
  if (kind === "note") return { does: "note", tool: "" };
  const does = Object.keys(DOES).find((k2) => DOES[k2].includes(tool)) ?? "other";
  const [, server, operation] = /^mcp__(.+?)__(.+)$/.exec(tool) ?? [];
  return { does, tool: server ? `${server}: ${operation}` : tool };
}
var isRowOf = (row, session) => row.sessionId === session.sessionId && (row.account === session.accountLabel || row.account === session.account);

// sidechat/features/actions/text.js
var text_default = {
  en: {
    sendingTo: "Sending to {tool}…",
    sendingNow: "Sending your question…",
    waitingFor: "Waiting for {tool}…",
    waitingNow: "Waiting for the answer…",
    workingFor: "Working for {time}",
    workedFor: "Worked for {time}",
    stoppedAfter: "Stopped after {time}",
    failedAfter: "Failed after {time}",
    lastedSeconds: "{s}s",
    lastedMinutes: "{m}m {s}s",
    lastedHours: "{h}h {m}m {s}s",
    yesterday: "Yesterday {time}",
    toTop: "Scroll to the start of this answer"
  },
  zh: {
    sendingTo: "正在发送给 {tool}…",
    sendingNow: "正在发送你的问题…",
    waitingFor: "正在等待 {tool}…",
    waitingNow: "正在等待回答…",
    workingFor: "已工作 {time}",
    workedFor: "工作了 {time}",
    stoppedAfter: "{time}后停止",
    failedAfter: "{time}后失败",
    lastedSeconds: "{s} 秒",
    lastedMinutes: "{m} 分 {s} 秒",
    lastedHours: "{h} 小时 {m} 分 {s} 秒",
    yesterday: "昨天 {time}",
    toTop: "回到这条回答的开头"
  }
};

// sidechat/features/chats/text.js
var text_default2 = { en: {}, zh: {} };

// sidechat/features/complete/text.js
var text_default3 = {
  en: {
    completeHere: "This side chat",
    completeSkills: "Skills",
    completeFiles: "Project files",
    completeNew: "Start a new side chat",
    completeChats: "Show all side chats",
    completeModel: "Choose who answers and which model",
    completeProject: "Project",
    completeLooking: "Looking for skills…",
    completeNone: "This session has no skills. Skills that come with a plugin are not listed. See the Skills tab to add one.",
    completeUnknown: "sideby doesn't know where {tool} keeps its skills, so none are listed.",
    completeNoName: "Nothing here has that name. Enter sends it as plain text.",
    completeNoSkill: "No skill has that name. Enter sends it as plain text.",
    completeOldSkills: "Update sideby to use skills here",
    completeOldFiles: "Update sideby to add files with @",
    completeCopy: "Copy the command {command}",
    completeCopied: "Copied. Run it in a terminal, then restart Orca.",
    completeSkillsLost: "Couldn't load skills.",
    completeFilesLost: "Couldn't load files.",
    completeLookingFiles: "Looking for files…",
    completeNoFiles: "No files to add in this project. Use + to add one from anywhere.",
    completeNoFile: "No matching file. Folders are not listed. Use + to add a file from anywhere.",
    completeMore: "Only some of the project files are listed. Use + to add others.",
    completeOn: "Skill {name} added to this question",
    completeSkill: "Skill: {name}",
    completeDrop: "Remove the skill {name}",
    completeHint: "Say what it should do",
    completeCut: "The skill {name} is too long, so only its beginning was used.",
    completeWithout: "Ask without the skill"
  },
  zh: {
    completeHere: "这个侧聊",
    completeSkills: "技能",
    completeFiles: "项目文件",
    completeNew: "新开一个侧聊",
    completeChats: "查看全部侧聊",
    completeModel: "选择谁来回答、用哪个模型",
    completeProject: "项目",
    completeLooking: "正在找技能…",
    completeNone: "这个会话没有技能。插件自带的技能不在列表里。怎么添加，看「技能」页。",
    completeUnknown: "sideby 不知道 {tool} 把技能放在哪里，所以列不出来。",
    completeNoName: "没有叫这个名字的。按 Enter 会当普通文字发出去。",
    completeNoSkill: "没有叫这个名字的技能。按 Enter 会当普通文字发出去。",
    completeOldSkills: "更新 sideby 才能在这里用技能",
    completeOldFiles: "更新 sideby 才能用 @ 添加文件",
    completeCopy: "复制命令 {command}",
    completeCopied: "已复制。在终端运行，然后重启 Orca。",
    completeSkillsLost: "无法加载技能。",
    completeFilesLost: "无法加载文件。",
    completeLookingFiles: "正在找文件…",
    completeNoFiles: "这个项目里没有可以添加的文件。用 + 可以添加任意位置的文件。",
    completeNoFile: "没有匹配的文件。这里不列文件夹。用 + 可以添加任意位置的文件。",
    completeMore: "只列出了一部分项目文件。其他文件可以用 + 添加。",
    completeOn: "已给这个问题加上技能 {name}",
    completeSkill: "技能：{name}",
    completeDrop: "去掉技能 {name}",
    completeHint: "说说要它做什么",
    completeCut: "技能 {name} 太长，只用了它的开头。",
    completeWithout: "不带技能再问一次"
  }
};

// sidechat/features/drafts/text.js
var text_default4 = {
  en: {
    draftAnd: ", ",
    draftLost: "No longer there, so not attached: {names}. Add it again if you need it."
  },
  zh: { draftAnd: "、", draftLost: "这些文件已经不在了，没有附上：{names}。需要的话请重新添加。" }
};

// sidechat/features/find/text.js
var text_default5 = {
  en: {
    find: "Find in chat",
    findBefore: "Previous match",
    findNext: "Next match",
    findClose: "Close",
    findNone: "No results",
    findNoneShown: "No results in the questions shown"
  },
  zh: {
    find: "在侧聊中查找",
    findBefore: "上一个结果",
    findNext: "下一个结果",
    findClose: "关闭",
    findNone: "没有找到",
    findNoneShown: "已显示的问题里没有找到"
  }
};

// sidechat/features/keys/text.js
var text_default6 = { en: {}, zh: {} };

// sidechat/features/look/text.js
var text_default7 = {
  en: {
    effortWord: { none: "None", off: "Off", minimal: "Minimal", ultra: "Ultra", persistent: "Persistent" },
    effortShort: { minimal: "Min", medium: "Med", xhigh: "XHigh" },
    followShort: "Always the model this session is using.",
    keptShort: "Your choice is kept",
    keptNote: "An account you choose is kept for all sessions of this service, until you choose “Follow this session”."
  },
  zh: {
    effortWord: { none: "无", off: "关闭", minimal: "最低", ultra: "极限", persistent: "持续" },
    effortShort: { minimal: "最低", medium: "中", xhigh: "很高" },
    followShort: "始终用会话当前的模型。",
    keptShort: "已记住你的选择",
    keptNote: "选好的账号会一直用在这家服务的所有会话上，直到你选「跟随这个会话」。"
  }
};

// sidechat/features/markdown/text.js
var text_default8 = {
  en: {
    unwrap: "Disable line wrap",
    callouts: { note: "Note", tip: "Tip", important: "Important", warning: "Warning", caution: "Caution" }
  },
  zh: {
    unwrap: "关闭自动换行",
    callouts: { note: "备注", tip: "提示", important: "重要", warning: "警告", caution: "注意" }
  }
};

// sidechat/features/queue/text.js
var text_default9 = {
  en: {
    queueAsk: "Ask next",
    queueAskTip: "Save this question, then press Send after this answer",
    queueLabel: "Your next question",
    queueWaits: "Saved. Send it after this answer",
    queueReady: "Not sent yet. Press Send",
    queueGoing: "Sending…",
    queueRefused: "Not sent. See the reason above",
    queueSend: "Send",
    queueEdit: "Edit",
    queueDrop: "Remove",
    queueEditBusy: "Send or clear your text first",
    queueOne: "Only one question can be saved. Send it after this answer, or remove it.",
    queueFull: "This side chat already has a saved question. Send, edit or remove it first.",
    queueUnkept: "sideby could not save this question. It is still in the box. Try again in a moment.",
    queueQuote: "1 quote",
    queueQuotes: "{n} quotes",
    queueSaid: {
      kept: "Your question is saved. You can send it after this answer.",
      ready: "The answer has ended. You can send your question.",
      sent: "Your question was sent",
      refused: "Your question was not sent"
    },
    errors: {
      "asked-already": [
        "This question was already sent",
        "It was sent from here or another window. Look for it in this side chat."
      ]
    }
  },
  zh: {
    queueAsk: "接着问",
    queueAskTip: "先留着问题，回答结束后点「发送」",
    queueLabel: "你的下一个问题",
    queueWaits: "已留好，回答结束后可以发送",
    queueReady: "还没发出，请点「发送」",
    queueGoing: "正在发送…",
    queueRefused: "没有发出，原因见上方",
    queueSend: "发送",
    queueEdit: "编辑",
    queueDrop: "删除",
    queueEditBusy: "先发出或清空输入框里的内容",
    queueOne: "这里只能留一个问题。等回答结束后发送它，或点「删除」。",
    queueFull: "这个侧聊里已留着另一个问题，请先发送、编辑或删除它。",
    queueUnkept: "sideby 没能保存这个问题，内容还在输入框里。请稍后再试。",
    queueQuote: "1 段引用",
    queueQuotes: "{n} 段引用",
    queueSaid: {
      kept: "问题已留好，回答结束后可以发送。",
      ready: "回答已结束，可以发送你的问题了。",
      sent: "问题已发出",
      refused: "问题没有发出"
    },
    errors: {
      "asked-already": ["这个问题已经发送过了", "已从这里或另一个窗口发出，可以在这个侧聊里查看。"]
    }
  }
};

// sidechat/features/tools/text.js
var text_default10 = {
  en: {
    emptyTools: "It keeps working and never sees your question. The side chat reads its record, and can look around with the same tools, skills and permissions. It changes something only when you ask for it.",
    emptyToolsIdle: "It never sees your question. The side chat reads its record, and can look around with the same tools, skills and permissions. It changes something only when you ask for it.",
    exampleLook: "What are my other sessions doing right now?",
    doneStays: "What was already done stays done.",
    stepsNow: "Working on it…",
    stepsMore: "{n} steps",
    step: "Took 1 step",
    steps: "Took {n} steps",
    stepsFailed: "{n} failed",
    stepsDenied: "{n} not allowed",
    stepsLeftOut: "The first {n} steps are not shown.",
    stepFailed: "Failed",
    stepDenied: "Not allowed",
    stepStopped: "Stopped",
    stepRunning: "Running",
    stepInput: "What it was given",
    stepResult: "Result",
    does: {
      run: "Run",
      read: "Read",
      change: "Change",
      search: "Search",
      web: "Web",
      skill: "Use skill",
      helper: "Ask a helper",
      question: "Ask you",
      note: "",
      other: "Use {tool}"
    },
    asks: {
      run: "It wants to run this command",
      read: "It wants to read this",
      change: "It wants to change this file",
      search: "It wants to search",
      web: "It wants to open this on the web",
      skill: "It wants to use this skill",
      helper: "It wants to start a helper",
      question: "It has a question for you",
      other: "It wants to use {tool}"
    },
    allow: "Allow",
    deny: "Don't allow",
    askCut: "This is only the beginning: it is too long to show whole.",
    askGone: "This no longer needs an answer.",
    askOther: "Another answer",
    askAnswer: "Answer",
    askSkip: "Don't answer",
    askFailed: "Your answer did not get through: ",
    askUnsure: "sideby did not respond, so it is not known whether your answer arrived. You can press again.",
    actsAlone: "Acts without asking, like the session",
    editsAlone: "Changes files without asking, like the session",
    recordOnly: "Answers from the conversation only",
    folderGone: "The session's folder is gone, so it answers from the conversation only.",
    errors: { "answer-missing": ["Answer every question first", "Nothing was sent."] }
  },
  zh: {
    emptyTools: "它会继续工作，也看不到你的问题。侧聊会读它的记录，也能用同样的工具、技能和权限去查看。你明确要求，它才会改东西。",
    emptyToolsIdle: "它看不到你的问题。侧聊会读它的记录，也能用同样的工具、技能和权限去查看。你明确要求，它才会改东西。",
    exampleLook: "我的其他会话现在在做什么？",
    doneStays: "已经做完的部分不会撤回。",
    stepsNow: "正在处理…",
    stepsMore: "{n} 步",
    step: "用了 1 步",
    steps: "用了 {n} 步",
    stepsFailed: "{n} 步失败",
    stepsDenied: "{n} 步没有允许",
    stepsLeftOut: "最早的 {n} 步没有显示。",
    stepFailed: "失败",
    stepDenied: "没有允许",
    stepStopped: "已停止",
    stepRunning: "正在运行",
    stepInput: "给它的内容",
    stepResult: "结果",
    does: {
      run: "运行",
      read: "查看",
      change: "修改",
      search: "搜索",
      web: "上网查",
      skill: "用技能",
      helper: "派助手",
      question: "问你",
      note: "",
      other: "用 {tool}"
    },
    asks: {
      run: "它想运行这条命令",
      read: "它想查看这个内容",
      change: "它想修改这个文件",
      search: "它想搜索",
      web: "它想打开这个网页",
      skill: "它想用这个技能",
      helper: "它想派一个助手",
      question: "它有个问题要问你",
      other: "它想用 {tool}"
    },
    allow: "允许",
    deny: "不允许",
    askCut: "内容太长，这里只是开头部分。",
    askGone: "这个请求已经不需要回答了。",
    askOther: "其他回答",
    askAnswer: "回答",
    askSkip: "不回答",
    askFailed: "你的回答没有送到：",
    askUnsure: "sideby 没有响应，不知道你的回答有没有送到。可以再按一次。",
    actsAlone: "和会话一样，不问就动手",
    editsAlone: "和会话一样，改文件不问",
    recordOnly: "只根据对话回答",
    folderGone: "会话的文件夹已经不在了，所以只根据对话回答。",
    errors: { "answer-missing": ["请先回答每个问题", "还没有发出任何内容。"] }
  }
};

// sidechat/features-text.js
var FEATURE_TEXT = { complete: text_default3, keys: text_default6, markdown: text_default8, actions: text_default, find: text_default5, queue: text_default9, drafts: text_default4, chats: text_default2, look: text_default7, tools: text_default10 };

// sidechat/text.js
var SIDE_TEXT = {
  en: {
    tab: "Side chat",
    tabTip: "Ask about a session while it works",
    rowTip: "Open a side chat about this session",
    emptyTitle: "Ask without interrupting it",
    emptyText: "It keeps working and never sees your question. One of your accounts reads its record and answers here.",
    example1: "What is it doing right now, in plain words?",
    example2: "Why did it choose this way?",
    example3: "What should I check when it is done?",
    placeholder: "Ask about this session, / for skills, @ for files",
    followPlaceholder: "Ask a follow-up, / for skills, @ for files",
    send: "Send",
    stop: "Stop",
    stopping: "Stopping…",
    newChat: "New side chat",
    newTab: "New side chat",
    closeTab: "Close, the side chat is kept",
    allChats: "Side chats about this session",
    noChats: "No side chats yet",
    openMark: "In a tab",
    remove: "Remove",
    removeAsk: "Remove it? This cannot be undone.",
    cancel: "Cancel",
    chooseSession: "Choose a session for the side chat",
    looking: "Looking for your sessions…",
    running: "Running",
    ended: "Ended, with side chats",
    noSessionTitle: "No session is running",
    noSessionText: "Start one in Orca, or open a past session in History and start a side chat there.",
    frontNow: "You are now in “{title}”",
    frontGo: "Open side chat",
    frontUnsure: "sideby cannot tell which session is in front. You are asking about “{title}”.",
    frontPick: "Choose session",
    unsureTitle: "sideby does not know the session in front yet",
    unsureText: "Send a message in it, then press Refresh sessions above. You can also choose another session, or open this one in History.",
    runningTool: "It is running {tool} now",
    ranTool: "It was running {tool} when you asked",
    startingTool: "Starting {tool}…",
    startingNow: "Starting…",
    thinkingNow: "Thinking…",
    slow: "Taking longer than usual. You can wait or stop.",
    slowTool: "{tool} often takes up to a minute. You can wait or stop.",
    stopped: "You stopped this answer.",
    answering: "Answering",
    stillBusy: "Still answering. Your text is kept: send it afterwards.",
    unread: "New answer",
    newest: "Newest",
    omitted: "The {n} oldest questions are not shown.",
    copy: "Copy",
    copyQuestion: "Copy question",
    wrap: "Wrap lines",
    copied: "Copied",
    copyFailed: "Couldn't copy. Try again.",
    who: "Who answers",
    whoTip: "Choose who answers",
    follow: "Follow this session",
    followNote: "Uses the model this session uses, and changes with it.",
    following: "Follows session",
    pinned: "Your choice",
    pinnedNote: "Kept for all sessions of this service, until you choose “Follow this session”.",
    pickFailed: "Your choice was not saved: ",
    changed: {
      account: "The account is now {now}, it was {was}",
      model: "The model is now {now}, it was {was}",
      ownModel: "It now uses the account's own default model, it was {was}",
      effort: "Thinking is now {now}, it was {was}",
      part: "It now reads only the last part of the conversation",
      whole: "It now reads the whole conversation",
      tools: "It can now use tools",
      noTools: "It can no longer use tools"
    },
    changedSo: "Nothing was sent. Look at it below, then ask again.",
    add: "Add a picture or file",
    addFile: "Add image or file",
    addShot: "Take screenshot",
    shooting: "Select an area on the screen. Press Esc to cancel.",
    dropHere: "Drop to add it to your question",
    files: "Added files",
    fileReading: "Reading {name}",
    fileReady: "{name} was added",
    fileDrop: "Remove {name}",
    filePlaceholder: "Ask about what you added",
    tooBigAsk: "Put its path in your question instead, and the side chat opens it itself.",
    tooBigPart: "Add a shorter part of it, or a screenshot.",
    tooBigCut: "Add a shorter part of it.",
    blind: "{tool} can't see pictures",
    blindBefore: "{tool} can't see the pictures of your earlier questions.",
    unseen: "This answer did not see: {names}",
    cutFiles: "Too long, so this answer saw only the beginning of: {names}",
    blindText: "{tool} can't see pictures. Choose another account to answer, or remove the picture.",
    otherTools: "Other services",
    otherNote: "If you choose one of these, the company behind it sees the part of the session that is read.",
    used: "{n}% used",
    model: "Model",
    effort: "Thinking",
    ownModel: "This account always uses the model in its own settings.",
    modelType: "Type a model name",
    modelDefault: "Default model",
    effortDefault: "Default",
    low: "Low",
    medium: "Medium",
    high: "High",
    xhigh: "Extra",
    max: "Max",
    again: "Ask again",
    oldTitle: "sideby needs an update",
    oldText: "Run this in a terminal to update sideby, then try again:",
    retry: "Try again",
    endedWord: "Ended",
    working: "Working",
    needsYou: "Waiting for you",
    emptyIdle: "It never sees your question. One of your accounts reads its record and answers here.",
    openHistory: "Open History",
    otherApi: "{account} uses its own key. The service it connects to will see the part of the session that is read.",
    otherUsed: "The company behind {tool} will see the part of the session that is read.",
    whyLogin: "Not signed in",
    whyTool: "sideby can't use this tool safely for side chats yet",
    whyCodexApi: "Codex can't reach its API while its tools are off",
    swap: "Ask {account} instead",
    other: "Choose another account",
    askNew: "Ask again in a new side chat",
    closeThis: "Close this tab",
    edit: "Edit the question",
    pickSession: "Choose another session",
    pickOne: "Choose a session",
    askAnyway: "Ask anyway",
    coreSays: "sideby says: ",
    pickModel: "Choose another model",
    copyAnswer: "Copy answer",
    reload: "Reload the panel",
    fullStop: ". ",
    stopFailed: "It could not be stopped. Try again.",
    give: "Give to the session",
    giveTip: "Save this answer so the session can read it",
    giveTitle: "What should the session know?",
    givePick: "Answers to include",
    giveText: "Conclusion",
    giveHint: "You can edit it. Nothing is sent: the session reads it when you ask it to.",
    giveYours: "You changed this text, so unticking an answer takes nothing out of it.",
    giveChanged: "Nothing was deleted: the conclusion changed. Check it, then click Delete again.",
    giveUnread: "The conclusion saved here could not be read, so nothing was changed. Try again.",
    giveSave: "Save",
    giveSaved: "Saved. Paste this line into the session, and it reads the conclusion:",
    giveLine: "Read what my side chat concluded: run {cmd}",
    giveCopy: "Copy this line",
    giveEdit: "Edit",
    giveDrop: "Delete",
    giveDropAsk: "Delete this conclusion? The side chat stays.",
    giveTaken: "The session read the conclusion ({when}).",
    giveTakenBy: "{who} read the conclusion ({when}).",
    giveTakenAny: "The conclusion was read ({when}).",
    giveMark: "Conclusion not read yet",
    offer: "Ask about the selected text",
    quote: "Quote",
    quoteNew: "New side chat",
    quoteCut: "First 1,000 characters only",
    quoteDrop: "Leave out “{text}”",
    quoteFull: "You can add up to 4 quotes per question. Remove one to add another.",
    quotePlaceholder: "Ask about what you quoted",
    read: "Reads",
    readWhole: "Whole conversation",
    readPart: "Last part",
    readWholeNote: "This session's own account and model will answer. One question uses about as much quota as one more step of the session.",
    readPartNote: "Quick, and any account can answer. Something said much earlier may be missing.",
    fromWhole: "From the whole conversation",
    fromPart: "From the last part of the conversation",
    askPart: "Try last part",
    noWhole: {
      tool: "Only Claude Code sessions can be read whole for now.",
      api: "This session uses an account with its own key, so only its last part is read.",
      account: "This session's own account cannot answer now, so only the last part is read.",
      record: "This session's record lacks what is needed to read it whole.",
      version: "sideby has not tested reading the whole conversation on this version of Claude Code yet.",
      old: "This session was quiet for a while. Reading the whole conversation again would use a lot of quota, so only the last part is read.",
      cache: "Last time, reading the whole conversation may have used extra quota, so only the last part is read.",
      failed: "Reading it whole did not work last time, so only the last part is read.",
      other: "Only the account and model of this session can read it whole. Choose “Follow this session” for that."
    },
    errors: {
      "quota-reached": ["{account} reached its limit", "Switch to another account to ask right away."],
      "login-needed": [
        "{account} is signed out",
        "Sign in with this command in a terminal, or let another account answer."
      ],
      "none-signed-in": [
        "Sign in to an account first",
        "Run the command below in your terminal to sign in. Then come back and ask again."
      ],
      "no-accounts": [
        "Add an account that can answer",
        "Run this in a terminal, follow the steps, then ask again."
      ],
      "all-full": [
        "All accounts reached their limit",
        "Run the first command to check when they reset. Run the second to add another account."
      ],
      "cannot-answer": [
        "{account} can't answer here",
        "This account can't answer questions safely yet. Choose another one."
      ],
      "not-installed": ["{tool} isn't installed", "Install {tool} first, or pick another account to answer."],
      disabled: ["{account} is paused", "Run this command to turn it back on, or pick another account."],
      network: [
        "Can't ask from this network",
        "sideby doesn't send questions from this location. Check your proxy and try again."
      ],
      "network-unknown": [
        "Couldn't check the network",
        "sideby checks where you are before it asks. This command says what is wrong."
      ],
      choose: [
        "Choose who answers",
        "No account of the service this session uses can answer now. The company behind the one you choose will see the part of the session that is read."
      ],
      "who-changed": [
        "Who answers has changed",
        "The account, the model, or what it can read or use is another one now, so nothing was sent. Look at it below, then ask."
      ],
      "other-company": [
        "Another company would see this",
        "You chose {account}. The company behind it would see the part of the session that is read. Nothing was sent yet."
      ],
      timeout: [
        "No full answer after 5 minutes",
        "sideby stopped waiting. Ask again, or choose a faster account or model."
      ],
      interrupted: ["The answer was cut off", "sideby or Orca closed before it was finished."],
      "host-failed": ["{tool} stopped before it finished", "Ask again, or let another account answer."],
      failed: ["Couldn't start the answer", "Please try asking again in a moment."],
      "not-saved": [
        "This answer wasn't saved",
        "The disk may be full. Copy the answer now, or it is gone when Orca closes."
      ],
      "chat-full": ["This side chat is full", "Go on in a new side chat. This one is kept."],
      "too-many": ["4 answers are already running", "Stop one, or wait for one to finish."],
      busy: ["Still answering", "Wait for it to finish, or ask in a new side chat."],
      "record-unreadable": [
        "Can't read this session's record",
        "The AI tool may have moved or deleted it. Ask about another session instead."
      ],
      "record-too-big": [
        "This session is too long to read",
        "sideby cannot read a record this long from this tool. Ask about another session instead."
      ],
      "answer-cut": [
        "The end of this answer is missing",
        "It is longer than sideby keeps. Ask for a shorter answer."
      ],
      "record-empty": [
        "Nothing to read yet",
        "This session has only just started. Ask again once it has done something."
      ],
      unreadable: ["Can't read this right now", "Nothing was changed or deleted. Try again in a moment."],
      "no-session": [
        "Can't find this session",
        "It may have been deleted. Pick another session to ask about."
      ],
      "several-sessions": [
        "More than one session matches",
        "Pick the session you want to ask about from the list."
      ],
      "no-chat": ["This side chat was deleted", "Start a new side chat to ask again."],
      "too-long": ["Your question is too long", "Shorten it to 8,000 characters or less."],
      "empty-question": ["Type a question first", ""],
      "empty-conclusion": ["There is nothing to save yet", "Write something first."],
      "kept-changed": [
        "Nothing was saved",
        "The conclusion kept here has changed. Your text is still here; save again to keep it instead."
      ],
      "kept-too-long": ["The conclusion is too long", "Shorten it to 20,000 characters or less."],
      "bad-value": ["Model or thinking level won't work", "Pick a different option for {account}."],
      "whole-failed": ["No answer from the whole conversation", "{tool} could not do it this time."],
      "no-images": [
        "{tool} can't see pictures",
        "Nothing was sent. Choose another account to answer, or remove the picture."
      ],
      "file-type": [
        "This kind of file can't be added",
        "Add a picture (PNG, JPEG, GIF, WebP) or a plain text file. For anything else, a screenshot works."
      ],
      "file-too-big": ["This file is too big", "A picture can have up to 4 MB, a text file up to 200 KB."],
      "too-many-files": ["A question takes up to 4 files", "Remove one to add another."],
      "file-gone": ["An added file can't be read any more", "Remove it, then add it again."],
      "file-not-there": [
        "Couldn't read this file, so it was not added",
        "It may have been moved or deleted."
      ],
      "path-too-long": ["The path of this file is too long to add it from the list", "Use + to add it."],
      "file-private": [
        "This file may contain passwords or keys, so it was not added",
        "If you are sure it is safe, use + to add it."
      ],
      "no-folder": ["Can't list the files of this session's folder", "Use + to add a file."],
      "skill-gone": [
        "This skill isn't available here any more",
        "Remove it from your question, or pick another one."
      ],
      "skill-unreadable": ["Couldn't read this skill", "Remove it from your question, or pick another one."],
      "too-many-skills": ["A question can have only one skill", "Remove one to add another."],
      "draft-too-long": [
        "This text is too long to send or to keep",
        "What you write now is lost when the panel closes. A question can have up to 8,000 characters."
      ],
      "no-capture": ["A screenshot can't be taken from here", "Take one yourself, then paste it here."],
      "capture-failed": [
        "macOS did not allow the screenshot",
        "Allow screen recording for Orca in System Settings › Privacy & Security, or press ⌃⇧⌘4 and paste it here."
      ],
      lost: ["sideby didn't respond", "Wait a moment, then try again."],
      gap: [
        "Part of the answer is missing",
        "The answer is saved, but not all of it has loaded. Try again loads the rest; it does not ask again."
      ],
      any: ["Couldn't get an answer", "Ask again in a moment."]
    }
  },
  zh: {
    tab: "侧聊",
    tabTip: "会话在工作时，在旁边问一句",
    rowTip: "打开这个会话的侧聊",
    emptyTitle: "问一句，不打断它",
    emptyText: "它会继续工作，也看不到你的问题。你的一个账号会读它的记录，在这里回答。",
    example1: "用大白话说，它现在在做什么？",
    example2: "它为什么选了这种做法？",
    example3: "它做完后我该检查哪些地方？",
    placeholder: "问问这个会话，/ 用技能，@ 加文件",
    followPlaceholder: "继续问，/ 用技能，@ 加文件",
    send: "发送",
    stop: "停止",
    stopping: "正在停止…",
    newChat: "新侧聊",
    newTab: "新侧聊",
    closeTab: "关闭，侧聊会保留",
    allChats: "这个会话的侧聊",
    noChats: "还没有侧聊",
    openMark: "已打开",
    remove: "删除",
    removeAsk: "删除后无法恢复，确定吗？",
    cancel: "取消",
    chooseSession: "选一个会话来侧聊",
    looking: "正在找你的会话…",
    running: "运行中",
    ended: "已结束，有过侧聊",
    noSessionTitle: "没有正在运行的会话",
    noSessionText: "在 Orca 里启动一个，或在「历史」里打开以前的会话，再开侧聊。",
    frontNow: "你现在在「{title}」",
    frontGo: "打开侧聊",
    frontUnsure: "sideby 认不出前面是哪个会话。你现在问的是「{title}」。",
    frontPick: "选会话",
    unsureTitle: "sideby 还不认识前面这个会话",
    unsureText: "在里面发一条消息，再点上面的「刷新会话」。也可以另选一个会话，或在「历史」里打开它。",
    runningTool: "它正在运行 {tool}",
    ranTool: "你问的时候它在运行 {tool}",
    startingTool: "正在启动 {tool}…",
    startingNow: "正在启动…",
    thinkingNow: "正在想…",
    slow: "比平时久一些，可以再等等，或停止。",
    slowTool: "{tool} 常常要一分钟左右，可以再等等，或停止。",
    stopped: "你停止了这次回答。",
    answering: "正在回答",
    stillBusy: "还在回答。你写的会留着，答完再发。",
    unread: "有新回答",
    newest: "最新",
    omitted: "最早的 {n} 个问题没有显示。",
    copy: "复制",
    copyQuestion: "复制问题",
    wrap: "自动换行",
    copied: "已复制",
    copyFailed: "没复制成功，再试一次。",
    who: "谁来回答",
    whoTip: "选择谁来回答",
    follow: "跟随这个会话",
    followNote: "用会话当前的模型，会跟着换。",
    following: "跟随会话",
    pinned: "你选的",
    pinnedNote: "对这家服务的所有会话都有效，直到你选「跟随这个会话」。",
    pickFailed: "刚才的选择没有保存：",
    changed: {
      account: "账号现在是 {now}，之前是 {was}",
      model: "模型现在是 {now}，之前是 {was}",
      ownModel: "现在用这个账号默认的模型，之前是 {was}",
      effort: "思考强度现在是「{now}」，之前是「{was}」",
      part: "现在只读会话的最后一部分",
      whole: "现在读整段会话",
      tools: "现在能用工具了",
      noTools: "现在不能用工具了"
    },
    changedSo: "问题还没有发出。看一下下方现在的选择，再提问。",
    add: "添加图片或文件",
    addFile: "添加图片或文件",
    addShot: "截图",
    shooting: "在屏幕上框选一块区域，按 Esc 取消。",
    dropHere: "松开，添加到问题里",
    files: "已添加的文件",
    fileReading: "正在读取 {name}",
    fileReady: "已添加 {name}",
    fileDrop: "去掉 {name}",
    filePlaceholder: "就添加的内容提问",
    tooBigAsk: "可以把它的路径写进问题，侧聊会自己打开它。",
    tooBigPart: "可以只添加其中一段，或截一张图。",
    tooBigCut: "可以只添加其中一段。",
    blind: "{tool} 看不了图片",
    blindBefore: "{tool} 看不到你前面问题里的图片。",
    unseen: "这个回答没有看到：{names}",
    cutFiles: "太长了，这个回答只看到开头部分：{names}",
    blindText: "{tool} 看不了图片。换个账号来回答，或去掉图片。",
    otherTools: "其他服务",
    otherNote: "选下面的账号回答时，对应的公司会看到被读取的那部分会话。",
    used: "已用 {n}%",
    model: "模型",
    effort: "思考强度",
    ownModel: "这个账号始终用它自己设置里的模型。",
    modelType: "输入模型名",
    modelDefault: "默认模型",
    effortDefault: "默认",
    low: "低",
    medium: "中",
    high: "高",
    xhigh: "很高",
    max: "最高",
    again: "再问一次",
    oldTitle: "sideby 需要更新",
    oldText: "在终端运行下面的命令更新 sideby，再点「重试」：",
    retry: "重试",
    endedWord: "已结束",
    working: "工作中",
    needsYou: "在等你",
    emptyIdle: "它看不到你的问题。你的一个账号会读它的记录，在这里回答。",
    openHistory: "打开历史",
    otherApi: "{account} 用的是自己的 key，它连接的服务会看到被读取的那部分会话。",
    otherUsed: "{tool} 背后的公司会看到被读取的那部分会话。",
    whyLogin: "没有登录",
    whyTool: "sideby 还不能安全地用这个工具做侧聊",
    whyCodexApi: "关掉工具后，Codex 连不上它的 API",
    swap: "改用 {account} 回答",
    other: "换个账号",
    askNew: "在新侧聊里再问一次",
    closeThis: "关闭这个标签",
    edit: "修改问题",
    pickSession: "换一个会话",
    pickOne: "选一个会话",
    askAnyway: "仍然提问",
    coreSays: "sideby 的原话：",
    pickModel: "换个模型",
    copyAnswer: "复制回答",
    reload: "重新加载面板",
    fullStop: "。",
    stopFailed: "没能停止，再试一次。",
    give: "交给会话",
    giveTip: "保存这个回答，让会话能读到",
    giveTitle: "要让会话知道什么？",
    givePick: "包含哪些回答",
    giveText: "结论",
    giveHint: "可以改。sideby 不会发送，你让会话去看，它才会读。",
    giveYours: "你改过这段文字，取消勾选不会再删掉里面的内容。",
    giveChanged: "还没有删除：这份结论刚刚变过。请看一下，再删除。",
    giveUnread: "这里存的结论没能读出来，所以什么都没有改。请重试。",
    giveSave: "保存",
    giveSaved: "已保存。把这句话粘贴到会话里，它就会读这份结论：",
    giveLine: "看看我侧聊的结论：运行 {cmd}",
    giveCopy: "复制这句",
    giveEdit: "修改",
    giveDrop: "删除",
    giveDropAsk: "删除这份结论吗？侧聊会保留。",
    giveTaken: "会话已读过这份结论（{when}）。",
    giveTakenBy: "{who} 已读过这份结论（{when}）。",
    giveTakenAny: "这份结论已被读过（{when}）。",
    giveMark: "结论未读",
    offer: "就选中的文字提问",
    quote: "引用",
    quoteNew: "另开侧聊问",
    quoteCut: "只取前 1,000 字",
    quoteDrop: "去掉引用「{text}」",
    quoteFull: "一个问题最多引用 4 段。先去掉一段，再加新的。",
    quotePlaceholder: "就引用的内容提问",
    read: "读多少",
    readWhole: "整段会话",
    readPart: "最后一部分",
    readWholeNote: "用这个会话自己的账号和模型回答。一个问题消耗的额度，大约等于会话多走一步。",
    readPartNote: "更快，任何账号都能回答。很早说过的内容可能不在里面。",
    fromWhole: "读了整段会话",
    fromPart: "只读了最后一部分",
    askPart: "用最后一部分来答",
    noWhole: {
      tool: "目前只有 Claude Code 的会话可以整段读。",
      api: "这个会话用的是自己带 key 的账号，只读最后一部分。",
      account: "这个会话自己的账号现在不能回答，只读最后一部分。",
      record: "这个会话的记录缺少需要的信息，不能整段读。",
      version: "sideby 还没在这个版本的 Claude Code 上测试过整段读取。",
      old: "这个会话停了一阵子。现在重读整段会话会消耗很多额度，所以只读最后一部分。",
      cache: "上次读取整段会话可能消耗较多额度，所以只读最后一部分。",
      failed: "上次整段读没有成功，所以只读最后一部分。",
      other: "只有这个会话自己的账号和模型能整段读。要整段读，就选「跟随这个会话」。"
    },
    errors: {
      "quota-reached": ["{account} 的额度用完了", "换个账号就能继续问。"],
      "login-needed": ["{account} 没有登录", "在终端运行下面的命令登录，或换个账号来回答。"],
      "none-signed-in": ["先登录一个账号", "在终端里运行下面的命令完成登录，再回来问。"],
      "no-accounts": ["先添加一个能回答的账号", "在终端运行下面的命令，按提示完成，再来问。"],
      "all-full": ["所有账号额度都用完了", "第一条命令查恢复时间，第二条添加新账号。"],
      "cannot-answer": ["{account} 不能在这里回答", "这个账号还不能安全地回答问题，换一个就行。"],
      "not-installed": ["还没安装 {tool}", "先安装 {tool}，或者换个账号来回答。"],
      disabled: ["{account} 已停用", "运行下面的命令重新启用，或换个账号来问。"],
      network: ["当前网络不能侧聊", "当前网络位置不支持发送问题，请检查代理后重试。"],
      "network-unknown": [
        "没能检查网络",
        "sideby 提问前会先确认你的网络位置。运行下面的命令，可以看到哪里有问题。"
      ],
      choose: [
        "选一下由谁回答",
        "这个会话所用的服务，现在没有账号能回答。你选的账号背后的公司会看到被读取的那部分会话。"
      ],
      "who-changed": [
        "回答的账号或模型变了",
        "账号、模型、思考强度或读多少刚刚变了，所以问题还没有发出。看一下下方现在的选择，再提问。"
      ],
      "other-company": [
        "另一家公司会看到会话内容",
        "你之前选了 {account}。它背后的公司会看到被读取的那部分会话。问题还没有发出。"
      ],
      timeout: ["等了 5 分钟还没答完", "sideby 已停止等待。可以再问一次，或换个更快的账号或模型。"],
      interrupted: ["回答中断了", "sideby 或 Orca 在答完之前关闭了。"],
      "host-failed": ["{tool} 没答完就停了", "可以再问一次，或换个账号来回答。"],
      failed: ["暂时无法开始回答", "请稍后再试一次。"],
      "not-saved": ["这个回答没能保存", "磁盘可能满了。请现在复制，关闭 Orca 后就没有了。"],
      "chat-full": ["这个侧聊太长了", "新开一个侧聊继续问，这个会保留。"],
      "too-many": ["已有 4 个回答在进行", "停掉一个，或等其中一个答完。"],
      busy: ["还在回答", "等它答完，或新开一个侧聊。"],
      "record-unreadable": ["读不到这个会话的记录", "AI 工具可能移动或删除了它。可以换一个会话来问。"],
      "record-too-big": ["这个会话太长，读不了", "sideby 读不了这个工具这么长的记录。可以换一个会话来问。"],
      "answer-cut": ["这个回答缺了后半段", "它太长，sideby 只保留了前面的部分。可以让它答得短一些。"],
      "record-empty": ["还没有内容可读", "这个会话刚开始，等它做了些事再问。"],
      unreadable: ["暂时读不出来", "内容没有改动，也没有删除。稍等一下再试。"],
      "no-session": ["找不到这个会话", "会话可能已删除，请换一个会话再问。"],
      "several-sessions": ["找到多个匹配的会话", "请从列表中选择要问的会话。"],
      "no-chat": ["这个侧聊已删除", "可以新开一个侧聊重新问。"],
      "too-long": ["问题太长了", "请精简到 8,000 字以内再发。"],
      "empty-question": ["请先输入问题", ""],
      "empty-conclusion": ["还没有可以保存的内容", "请先写一点。"],
      "kept-changed": ["还没有保存", "这里存的结论刚刚变过。你写的文字还在，再点一次「保存」就换成它。"],
      "kept-too-long": ["结论太长了", "请精简到 20,000 字以内再保存。"],
      "bad-value": ["当前模型或思考强度不可用", "请为 {account} 换一个选项。"],
      "whole-failed": ["没能用整段会话来回答", "{tool} 这次没有做到。"],
      "no-images": ["{tool} 看不了图片", "问题还没有发出。换个账号来回答，或去掉图片。"],
      "file-type": [
        "不能添加这种文件",
        "可以添加图片（PNG、JPEG、GIF、WebP）或纯文本文件。别的内容可以截图。"
      ],
      "file-too-big": ["这个文件太大了", "图片最多 4 MB，文本文件最多 200 KB。"],
      "too-many-files": ["一个问题最多带 4 个文件", "先去掉一个，再加新的。"],
      "file-gone": ["有个文件已经读不到了", "去掉它，再重新添加。"],
      "file-not-there": ["读不到这个文件，所以没有添加", "它可能已经移动或删除。"],
      "path-too-long": ["这个文件的路径太长，不能从列表里添加", "可以用 + 添加它。"],
      "file-private": ["这个文件里可能有密码或密钥，所以没有添加", "如果确认安全，可以用 + 添加。"],
      "no-folder": ["列不出这个会话文件夹里的文件", "可以用 + 添加文件。"],
      "skill-gone": ["这个技能在这里不能用了", "把它从问题里去掉，或换一个。"],
      "skill-unreadable": ["读不到这个技能", "把它从问题里去掉，或换一个。"],
      "too-many-skills": ["一个问题只能带一个技能", "先去掉一个，再加新的。"],
      "draft-too-long": [
        "这段文字太长，不能发送，也不会保存",
        "关闭面板后，新写的内容会丢失。一个问题最多 8,000 字。"
      ],
      "no-capture": ["这里不能直接截图", "请自己截一张，再粘贴到这里。"],
      "capture-failed": [
        "macOS 没有允许截图",
        "在「系统设置 › 隐私与安全性」里允许 Orca 录制屏幕，或按 ⌃⇧⌘4 截图后粘贴到这里。"
      ],
      lost: ["sideby 没有响应", "请稍等一会儿，再试一次。"],
      gap: ["回答缺了一部分", "回答已经保存，只是没有全部加载出来。点「重试」会加载剩下的，不会再问一遍。"],
      any: ["没能得到回答", "稍等一下再问一次。"]
    }
  }
};
function addWords(all2, more, feature) {
  for (const [key, words2] of Object.entries(more)) {
    const group = typeof words2 === "object" && !Array.isArray(words2);
    if (group && all2[key]) addWords(all2[key], words2, feature);
    else if (key in all2) throw new Error(`side chat: the text "${key}" of ${feature} is there already`);
    else all2[key] = words2;
  }
}
for (const [feature, words2] of Object.entries(FEATURE_TEXT))
  for (const lang of ["en", "zh"]) addWords(SIDE_TEXT[lang], words2[lang], feature);

// sidechat/answer.js
function fenceAtEnd(text4) {
  let fence = "";
  let inside = false;
  for (const line of text4.split("\n")) {
    inside = Boolean(fence);
    if (!fence) fence = /^\s*(`{3,}|~{3,})/.exec(line)?.[1] ?? "";
    else if (line.trim().startsWith(fence)) fence = "";
  }
  return inside || fence ? fence : void 0;
}
function untilClosed(text4) {
  const from = text4.lastIndexOf("\n") + 1;
  const fence = fenceAtEnd(text4);
  const mark = text4.slice(from).trim();
  if (fence !== void 0) return mark && fence.startsWith(mark) ? text4.slice(0, from) : text4;
  const table = /(?:^|\n)((?:\|[^\n]*\n)*)(\|[^\n]*)?$/.exec(text4);
  if (table?.[0].includes("|")) {
    const [, rows, last = ""] = table;
    const head = rows.split("\n").length < 3;
    if (head || last) return text4.slice(0, text4.length - last.length - (head ? rows.length : 0));
  }
  let line = text4.slice(from);
  if (/^\s*(#{1,6}|[-*+>]|\d+[.)]|\*{1,2}|`{1,2}|_{1,2})\s*$/.test(line)) return text4.slice(0, from);
  for (const mark2 of ["`", "**"]) {
    if (line.replace(/`[^`]*`/g, "").split(mark2).length % 2) continue;
    const at2 = line.lastIndexOf(mark2);
    line = line.slice(at2 + mark2.length).trim() ? line.trimEnd() + mark2 : line.slice(0, at2);
  }
  return text4.slice(0, from) + line;
}
var COMES = ["c-word-in", "c-chip-in"];
var REVEAL_MS = 350;
var REVEAL_STEP_MS = 60;
var FADE_MS = 300;
var ENDS_WORD = /[\s\u2e80-\ud7ff\uf900-\uffef]/;
function wordEnd(text4, at2) {
  let end = Math.floor(at2);
  while (end < text4.length && !ENDS_WORD.test(text4[end])) end++;
  if (end < text4.length) return end;
  end = Math.floor(at2);
  while (end > 0 && !ENDS_WORD.test(text4[end - 1])) end--;
  return end;
}
function createAnswer(side2) {
  const { el: el2 } = side2.host;
  const { calm: calm2 } = side2.state;
  function takeAnswer(v2, text4, growing2, atOnce) {
    const now = performance.now();
    const from = v2.source;
    v2.source = text4;
    v2.growing = growing2;
    if (from === void 0 || atOnce || calm2() || !text4.startsWith(from)) {
      settle(v2);
      v2.shown = text4.length;
    } else if (text4.length > from.length) v2.arrivals.push({ from: from.length, to: text4.length, at: now });
    if (v2.shown < text4.length) return step(v2);
    draw(v2, text4, growing2);
    if (from !== text4 || atOnce) v2.length = v2.answer.textContent.length;
  }
  function settle(v2) {
    v2.arrivals = [];
    v2.drawn = [];
    for (const x2 of COMES.flatMap((c) => [...v2.answer.querySelectorAll(`.${c}`)]))
      x2.classList.remove(...COMES);
  }
  const settleAll = (s) => s?.turns.forEach(settle);
  function step(v2) {
    const now = performance.now();
    if (v2.stepping && now - v2.stepped < Math.max(REVEAL_STEP_MS, v2.pace ?? 0)) return;
    v2.stepped = now;
    let at2 = v2.arrivals[0]?.from ?? v2.source.length;
    let due = v2.shown;
    for (const x2 of v2.arrivals) {
      const part = Math.min(1, (now - x2.at) / REVEAL_MS);
      at2 += (x2.to - x2.from) * part;
      if (part === 1) due = Math.max(due, x2.to);
    }
    v2.arrivals = v2.arrivals.filter((x2) => x2.at + REVEAL_MS > now);
    const still = calm2();
    if (still) settle(v2);
    const shown = v2.arrivals.length ? Math.max(due, wordEnd(v2.source, at2)) : v2.source.length;
    if (shown > v2.shown) {
      v2.shown = shown;
      const all2 = shown === v2.source.length;
      draw(v2, v2.source.slice(0, shown), v2.growing || !all2, !still);
      if (still) v2.length = v2.answer.textContent.length;
      else fade(v2, now);
      side2.transcript.followEnd();
    }
    const behind = v2.shown < v2.source.length;
    if (!behind) side2.transcript.drawSoon();
    if (!behind || v2.stepping) return;
    v2.stepping = true;
    const tick = () => {
      if (v2.shown >= v2.source.length) v2.stepping = false;
      else {
        step(v2);
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  }
  function fade(v2, now) {
    const total = v2.answer.textContent.length;
    v2.drawn = v2.drawn.filter((x2) => now - x2.at < FADE_MS);
    v2.drawn.push({ at: now, from: Math.min(v2.length, total) });
    v2.length = total;
    const walk = document.createTreeWalker(v2.answer, NodeFilter.SHOW_TEXT);
    const fresh = [];
    let start2 = total;
    for (let n = walk.lastChild(); n && start2 > v2.drawn[0].from; n = walk.previousNode()) {
      start2 -= n.length;
      fresh.push([n, start2]);
    }
    for (const [text4, at2] of fresh) {
      if (text4.parentElement.closest(".code-wrap, .c-word-in")) continue;
      const whole = text4.parentElement.closest("a, code");
      for (const x2 of v2.drawn.toReversed()) {
        const cut = x2.from - at2;
        if (cut >= text4.length) continue;
        let word = whole;
        if (!whole) {
          const part = cut > 0 ? text4.splitText(cut) : text4;
          word = el2("span", { class: "c-word-in" });
          part.replaceWith(word);
          word.append(part);
        } else whole.classList.add("c-chip-in");
        word.style.animationDelay = `${Math.round(x2.at - now)}ms`;
        if (cut <= 0) break;
      }
    }
  }
  const blocksOf = (text4, growing2) => mdBlocks(growing2 ? untilClosed(text4) : text4);
  function putAnswer(v2, text4, growing2) {
    const now = `${growing2} ${text4.length}`;
    if (v2.text === text4 && v2.now === now) return;
    v2.text = text4;
    v2.now = now;
    const next = blocksOf(text4, growing2);
    let i = 0;
    while (i < next.length && i < v2.blocks.length && same(next[i], v2.blocks[i].block)) i++;
    const held2 = v2.blocks[i];
    const b = next[i];
    if (held2 && b?.type === "code" && held2.block.type === "code" && held2.block.lang === b.lang) {
      const code2 = held2.node.querySelector("pre code");
      const more = b.text.startsWith(held2.block.text) && b.text.slice(held2.block.text.length);
      if (more === false) code2.textContent = b.text;
      else if (code2.lastChild) code2.lastChild.appendData(more);
      else code2.append(more);
      held2.block.text = b.text;
      i++;
    }
    for (const old of v2.blocks.splice(i)) old.node.remove();
    for (; i < next.length; i++) {
      const block = { block: next[i], node: side2.code.blockNode(v2, next[i]) };
      v2.blocks.push(block);
      v2.answer.append(block.node);
    }
  }
  let draw = putAnswer;
  const drawWith = (its) => {
    draw = its;
  };
  return { blocksOf, takeAnswer, settleAll, drawWith };
}

// sidechat/answerer.js
var MODELS_MS = 6e5;
function createAnswerer(side2) {
  const { text: t } = side2.host;
  const { answerers, chats: chats2, whosKey, subject, picks, current, lastTurn, ask, slots, models } = side2.state;
  function accountOf(ref) {
    for (const got of answerers.values()) {
      const hit = got.accounts?.find((a) => a.ref === ref);
      if (hit) return hit;
    }
    return void 0;
  }
  const lockOf = (s) => sideFailed(chats2.get(s.id)?.turns, s.chose) ?? s.after ?? null;
  const failedIn = (s) => s.choosing?.size ? null : lockOf(s);
  function heir(s, to, after = lockOf(s)) {
    to.after = after;
    to.choosing = new Set(s.choosing);
    for (const x2 of to.choosing) x2.add(to);
  }
  const settled = (s, turn) => Object.assign(s, { chose: turn, after: null });
  const sourceOf2 = (session) => {
    const got = session && answerers.get(whosKey(session));
    return got && serviceOf(got.source);
  };
  function answerer(s, session = subject()?.session, only = null) {
    const failed = only ? null : failedIn(s);
    const now = wanted(session, only ? { pin: { account: only.ref }, read: "part" } : {}, failed);
    if (!now || only && (now.ref !== only.ref || now.service !== only.service)) return null;
    return only ? { ...now, fixed: true } : now;
  }
  function wanted(session, mine = {}, failed = null) {
    const got = session && answerers.get(whosKey(session));
    const next = got && sideNext(got, { ...picks.get(sourceOf2(session))?.want, ...mine }, failed ?? void 0);
    if (!next) return null;
    const { a, pinned, fixed, model, effort, read: read2 } = next;
    return {
      ...a,
      pinned,
      fixed,
      model,
      effort,
      service: serviceOf(a),
      source: serviceOf(got.source),
      ...got.whole ? { read: read2 } : {}
    };
  }
  const switched = /* @__PURE__ */ new Map();
  function choose(next) {
    const s = current();
    s.pickSaid = null;
    const { session } = subject();
    const service = sourceOf2(session);
    if (!next.read) switched.delete(service);
    const pick = picks.get(service) ?? { want: {}, left: 0, done: Promise.resolve() };
    picks.set(service, pick);
    Object.assign(pick.want, next.read ? { read: next.read } : { pin: next.follow ? null : next });
    pick.left++;
    const by = /* @__PURE__ */ new Set([s]);
    s.choosing = new Set(s.choosing).add(by);
    const last = lastTurn(s.id)?.id;
    pick.done = pick.done.then(() => keepPick(s, by, session, service, next, last));
    side2.now.listing = false;
    const a = answerer(s);
    if (a) void readModels(a);
    side2.who.drawWho();
    side2.composer.drawComposer();
    side2.transcript.drawThread();
  }
  function chooseAccount(a) {
    const { session } = subject();
    const service = sourceOf2(session);
    const s = current();
    const from = switched.get(service)?.from ?? answerer(s);
    choose({ account: a.ref });
    switched.set(service, { from, s, session });
  }
  function saySwitch(service) {
    const { from, s, session } = switched.get(service) ?? {};
    if (!from || picks.has(service)) return;
    switched.delete(service);
    if (!answerers.get(whosKey(session))?.failed) s.pickSaid = { from, now: answerer(s, session) };
  }
  function stay() {
    const s = current();
    const going = picks.get(sourceOf2(subject().session))?.want.pin;
    if (going) return choose(going);
    settled(s, lastTurn(s.id)?.id);
    side2.who.drawWho();
    side2.composer.drawComposer();
    side2.transcript.drawThread();
  }
  async function keepPick(s, by, session, service, next, last) {
    const pick = picks.get(service);
    const got = await ask("choose", { for: session.account, ...next });
    side2.now.kepts++;
    const about = `${service} ${next.read ? "read" : "pin"}`;
    if (!got.ok) {
      const text4 = `${t.pickFailed}${side2.problems.sayWhy(got, next.account ?? session.account)}`;
      s.pickError = { about, text: text4 };
    } else {
      for (const x2 of by) x2.after = null;
      settled(s, last);
      for (const x2 of slots.values()) if (x2.pickError?.about === about) x2.pickError = null;
      for (const [key, held2] of answerers)
        if (serviceOf(held2.source) === service)
          answerers.set(key, {
            ...held2,
            pin: got.pin,
            read: got.read ?? (held2.whole?.can ? "whole" : "part")
          });
    }
    if (pick.left === 1) await readAnswerers(session);
    if (!--pick.left) picks.delete(service);
    for (const x2 of by) x2.choosing.delete(by);
    saySwitch(service);
    if (!side2.now.shown) return;
    side2.composer.drawComposer();
    side2.transcript.drawThread();
    if (side2.now.open?.kind === "who") side2.who.drawWho();
  }
  const sayModel = ({ model, effort }) => [model || t.modelDefault, effort && (t[effort] ?? effort)].filter(Boolean).join(" · ");
  const sayWho = (a) => a ? { account: a.ref, accountLabel: a.label, model: a.model } : {};
  const reads = /* @__PURE__ */ new Map();
  function readAnswerers({ account, family, sessionId }) {
    const key = whosKey({ account, sessionId });
    if (!reads.has(key)) {
      const before = side2.now.kepts;
      reads.set(
        key,
        ask("accounts", { family, for: account, session: sessionId }).then((got) => {
          reads.delete(key);
          if (before !== side2.now.kepts) return readAnswerers({ account, family, sessionId });
          const held2 = answerers.get(key);
          if (got.ok) answerers.set(key, { source: { ref: account, family, known: false }, ...followed(got) });
          else if (held2) answerers.set(key, { ...held2, failed: true });
          if (side2.now.shown) {
            side2.composer.drawComposer();
            if (side2.now.open?.kind === "who") side2.who.drawWho();
          }
          return got.ok ? answerers.get(key) : got;
        })
      );
    }
    return reads.get(key);
  }
  async function readModels(a) {
    const key = modelsKey(a);
    const held2 = models.get(key);
    if (held2?.ok && !held2.problem && Date.now() - held2.at < MODELS_MS) return;
    const got = await ask("models", { account: a.ref });
    if (got.ok || !held2?.ok) models.set(key, { ...got, at: Date.now() });
    if (side2.now.open?.kind === "who") side2.who.drawWho();
  }
  side2.on("typed", (s) => {
    if (!s.pickSaid) return;
    s.pickSaid = null;
    side2.composer.drawComposer();
  });
  return {
    chooseAccount,
    accountOf,
    failedIn,
    answerer,
    sayModel,
    sayWho,
    sourceOf: sourceOf2,
    reads,
    readAnswerers,
    heir,
    lockOf,
    readModels,
    wanted,
    stay,
    choose
  };
}

// sidechat/asking.js
var ASK_MS = 1e5;
var SENDING = "sending";
var STOP_MS = 1e4;
function createAsking(side2) {
  const {
    current,
    answering,
    slotOf,
    subjects,
    picks,
    answerers,
    whosKey,
    ask,
    removed,
    slots,
    chats: chats2,
    wait,
    remember,
    tellBadge,
    lastTurn
  } = side2.state;
  const busyHere = () => {
    const s = current();
    return Boolean(s && (s.sending || answering(s.id)));
  };
  function retry(s, asks, only) {
    if (s.error?.back && side2.draft.sameAsk(asks, s.error)) {
      if (!s.draft.trim()) s.draft = asks.question;
      return send(s.id, side2.draft.inBox(s), only);
    }
    return send(s.id, side2.draft.stillIn(s, asks), only, asks.quiet ?? false);
  }
  async function send(id, asks, only = null, quiet = false) {
    const s = slotOf(id);
    const question = asks.question.trim();
    const items = side2.draft.itemsOf(asks);
    const sub = [...subjects.values()].find((x2) => x2.tabs.includes(id));
    if (!question || !sub || s.sending || answering(id) || !quiet && side2.draft.held(s)) return;
    const { session } = sub;
    const shown = side2.answerer.answerer(s, session, only);
    let who = shown;
    const mine = {
      question,
      ...items,
      askedAt: (/* @__PURE__ */ new Date()).toISOString(),
      asked: false,
      ...side2.answerer.sayWho(who),
      ...quiet ? { quiet } : {}
    };
    s.sending = mine;
    s.error = null;
    s.pickError = null;
    s.pickSaid = null;
    s.gap = false;
    s.stopFailed = "";
    s.stick = true;
    if (!quiet && side2.draft.sameAsk(side2.draft.inBox(s), mine)) {
      mine.typed = side2.draft.take(s);
    }
    const more = side2.all("ask").flatMap((x2) => {
      const value = x2.of(s, Boolean(mine.typed), mine);
      return value === void 0 ? [] : [[x2.id, value]];
    });
    side2.menus.closePop();
    side2.shell.draw();
    const pick = () => picks.get(side2.answerer.sourceOf(session));
    const picked = Boolean(pick());
    while (pick()) await pick().done;
    const unsure = !who || answerers.get(whosKey(session))?.failed || side2.answerer.reads.has(whosKey(session));
    if (unsure || picked) {
      const read2 = unsure ? await side2.answerer.readAnswerers(session) : answerers.get(whosKey(session));
      if (s.sending !== mine) return;
      if (!read2.ok) return refused(s, read2);
      who = side2.answerer.answerer(s, session, only);
      if (!who) {
        if (only || read2.follow || read2.pin) return refused(s, { code: "who-changed" });
        const { code: code2 = "no-accounts", message = "", command } = read2.reason ?? {};
        return refused(s, { code: code2 === "cannot-answer" ? "choose" : code2, error: message, command });
      }
      Object.assign(mine, side2.answerer.sayWho(who));
      if (!sameAnswer(shown, who))
        return refused(s, {
          code: who.service === who.source ? "who-changed" : "other-company",
          was: shown,
          choice: who
        });
    }
    if (who.images === false && items.files.some(side2.draft.isPicture))
      return refused(s, { code: "no-images" });
    mine.asked = true;
    side2.sync.owed.delete(id);
    const about = isDraft(id) ? { session: sub.session.sessionId, sessionAccount: sub.session.account } : { chat: id };
    const got = await ask(
      "ask",
      {
        ...about,
        question,
        ...side2.draft.wireOf(items),
        ...Object.fromEntries(more),
        ...namedChoice(who)
      },
      ASK_MS
    );
    if (!got.ok) {
      refused(s, got.choice ? { code: "who-changed", was: who, choice: got.choice } : got);
      void side2.answerer.readAnswerers(session);
      if (got.code === "too-many") {
        await side2.sync.readEnded();
        side2.shell.draw();
      }
      return;
    }
    if (removed.has(got.chat.id)) return slots.get(id) === s ? unsend(s) : void 0;
    s.sending = null;
    s.after = null;
    const chat = chats2.get(got.chat.id);
    const turns = chat?.turns ?? [];
    const there = turns.some((x2) => x2.id === got.turn.id);
    side2.sync.putStage(there ? turns.find((x2) => x2.id === got.turn.id) : got.turn, got.stage);
    chats2.set(got.chat.id, {
      ...chat,
      ...got.chat,
      ...keptNewer(chat, got.chat),
      status: there ? turns.at(-1).status : "answering",
      turns: there ? turns : [...turns, got.turn]
    });
    if (isDraft(id)) {
      const twin = slots.get(got.chat.id);
      if (twin && side2.draft.untouched(s)) {
        const { draft, shooting } = twin;
        Object.assign(s, { draft, ...side2.draft.itemsOf(twin), shooting });
        twin.movedTo = s;
      }
      slots.delete(id);
      s.id = got.chat.id;
      slots.set(s.id, s);
      sub.tabs = [...new Set(sub.tabs.map((x2) => x2 === id ? s.id : x2))];
      if (sub.on === id) sub.on = s.id;
    }
    wait.add(s.id);
    remember();
    tellBadge();
    if (got.chat.questions > side2.sync.countOf(chats2.get(s.id))) void side2.sync.load(s.id);
    else if (side2.sync.early.has(s.id) || side2.sync.owed.has(s.id)) side2.sync.catchUp(s.id);
    side2.shell.draw();
    side2.tell("sent", s, got.turn, mine.quiet);
    if (s.stopWanted) void stopChat(s, got.turn.id);
    void side2.answerer.readAnswerers(session);
  }
  function unsend(s) {
    const { quiet } = s.sending;
    const back = s.sending.typed ?? side2.draft.draftOf(s.sending);
    s.sending = null;
    s.stopping = "";
    s.stopWanted = false;
    const free = !quiet && !s.draft.trim();
    if (free) Object.assign(s, side2.draft.joined(s, back), { full: false });
    side2.tell("unsent", s, quiet);
    side2.shell.draw();
    return free;
  }
  function refused(s, got) {
    const { question, account, accountLabel, quiet } = s.sending;
    const items = side2.draft.itemsOf(s.sending);
    const back = unsend(s);
    if (FIX[got.code] && slots.get(s.id) === s) side2.now.trouble = got.code;
    const { code: code2, error: message, command, was, choice } = got;
    s.error = { code: code2, message, command, was, choice, question, ...items, account, accountLabel, back };
    if (quiet) s.error.quiet = quiet;
    side2.tell("refused", s, s.error);
    side2.shell.draw();
  }
  function stop() {
    const s = current();
    if (!s || stoppingNow(s)) return;
    if (s.sending && !s.sending.asked) return unsend(s);
    s.stopping = s.sending ? SENDING : turnOf(s.id);
    if (s.sending) s.stopWanted = true;
    else void stopChat(s, turnOf(s.id));
    side2.composer.drawComposer();
  }
  const turnOf = (id) => lastTurn(id)?.id ?? chats2.get(id)?.turn;
  const stoppingNow = (s) => Boolean(s.stopping) && s.stopping === (s.sending ? SENDING : turnOf(s.id));
  const stopOver = (s, turn) => {
    if (s.stopping === turn) s.stopping = "";
  };
  async function stopChat(s, turn) {
    s.stopWanted = false;
    s.stopping = turn;
    s.stopFailed = "";
    side2.shell.draw();
    const before = side2.sync.heldIds(s.id);
    const got = await ask("stop", { chat: s.id, turn });
    if (got.ok && !got.stopped && got.chat && chats2.has(s.id)) {
      stopOver(s, turn);
      return side2.sync.took(s.id, got.chat, false, before);
    }
    if (!got.ok || !got.stopped) return stopLate(s, turn);
    setTimeout(() => void (s.stopping === turn && stopLate(s, turn)), STOP_MS);
  }
  async function stopLate(s, turn) {
    await side2.sync.load(s.id);
    stopOver(s, turn);
    if (lastTurn(s.id)?.id === turn && answering(s.id)) s.stopFailed = turn;
    side2.shell.draw();
  }
  return { busyHere, stop, retry, stoppingNow, stopChat, turnOf, send, unsend };
}

// sidechat/code.js
var LANGS = new Map(
  `
ArkTS: arkts ets
Assembly: asm assembly
Astro: astro
Bash: bash
Batch: bat batch cmd
C: c h
C#: cs csharp
C++: c++ cc cpp cxx hpp
Clojure: clj clojure
CMake: cmake
CoffeeScript: coffee coffeescript
CSS: css
CSV: csv
CUE: cue
Dart: dart
Diff: diff patch
Dockerfile: docker dockerfile
dotenv: dotenv env
Elixir: elixir ex exs
Elm: elm
Emacs Lisp: elisp
Erlang: erl erlang
F#: fs fsharp
Fish: fish
Fortran: fortran
GLSL: glsl
Go: go
GraphQL: gql graphql
Groovy: groovy
Handlebars: handlebars hbs
Haskell: haskell hs
HCL: hcl
HLSL: hlsl
HTML: htm html
HTTP: http
INI: ini
Java: java
JavaScript: cjs javascript js mjs
Jinja: j2 jinja jinja2
JSON: json
JSON5: json5
JSONC: jsonc
JSONL: jsonl
JSX: jsx
Julia: jl julia
Kotlin: kotlin kt kts
LaTeX: latex
Less: less
Lisp: lisp
Lua: lua
Makefile: make makefile
Markdown: markdown md
MATLAB: matlab
MDX: mdx
Mermaid: mermaid
Nginx: nginx
Nim: nim
Nix: nix
Objective-C: objc objective-c
Objective-C++: objective-cpp
OCaml: ml ocaml
Odin: odin
Perl: perl pl
PHP: php
Plain text: plain plaintext text txt
PowerShell: powershell ps ps1 pwsh
Prisma: prisma
Properties: properties
Protobuf: proto protobuf
Pug: pug
Python: py python
R: r
RegExp: regex regexp
Ruby: rb ruby
Rust: rs rust
Sass: sass
Scala: scala
Scheme: scheme
SCSS: scss
Shell: sh shell shellscript zsh
Solidity: sol solidity
SQL: sql
Svelte: svelte
Swift: swift
Terraform: terraform tf
TeX: tex
TOML: toml
TSV: tsv
TSX: tsx
TypeScript: mts ts typescript
Typst: typst
Verilog: verilog
VHDL: vhdl
Vim Script: vim viml
Visual Basic: vb
Vue: vue
WebAssembly: wasm wat
WGSL: wgsl
XML: svg xml
YAML: yaml yml
Zig: zig
`.trim().split("\n").flatMap((line) => {
    const [name, words2] = line.split(": ");
    return words2.split(" ").map((word) => [word, name]);
  })
);
function createCode(side2) {
  const { mdBlockNode: mdBlockNode2, el: el2, text: t } = side2.host;
  const { icon } = side2.kit;
  const blockAt = (v2, node2) => side2.answer.blocksOf(v2.source, v2.growing)[v2.blocks.findIndex((x2) => x2.node === node2)];
  function blockNode(v2, b, full) {
    const whole = { ...b };
    const node2 = mdBlockNode2(whole, []);
    if (b.type !== "code") return node2;
    Object.defineProperty(whole, "text", { get: full ?? (() => blockAt(v2, node2)?.text ?? b.text) });
    const [name, given] = node2.querySelector(".code-bar").children;
    name.textContent = LANGS.get(b.lang?.toLowerCase()) ?? b.lang ?? "";
    const label = given.textContent;
    given.title = label;
    given.setAttribute("aria-label", label);
    given.replaceChildren(icon("copy", 14));
    const wrap = el2(
      "button",
      {
        class: "code-copy",
        type: "button",
        title: t.wrap,
        "aria-label": t.wrap,
        "aria-pressed": "false",
        onclick: () => {
          side2.transcript.holdStill();
          const on2 = node2.classList.toggle("wraps");
          wrap.setAttribute("aria-pressed", String(on2));
          wrap.title = on2 ? t.unwrap ?? t.wrap : t.wrap;
          wrap.setAttribute("aria-label", wrap.title);
        }
      },
      icon("wrap", 14)
    );
    given.parentNode.insertBefore(wrap, given);
    return node2;
  }
  return { blockNode };
}

// sidechat/composer.js
function createComposer(side2) {
  const { el: el2, text: t, familyBadge: familyBadge2, morph: morph2 } = side2.host;
  const { current, lastTurn, answerers, whosKey, subject } = side2.state;
  const { icon, unseen } = side2.kit;
  const input = el2("textarea", {
    class: "c-input",
    rows: "1",
    "aria-label": t.placeholder,
    oninput: () => {
      const s = current();
      if (!s) return;
      s.draft = input.value;
      drawComposer();
      side2.tell("typed", s);
    },
    onkeydown: (ev) => {
      if (ev.isComposing || ev.keyCode === 229) return;
      side2.all("key").find((x2) => x2.take(ev, current()));
    }
  });
  const who = el2("button", {
    class: "c-who",
    type: "button",
    title: t.whoTip,
    "aria-haspopup": "dialog",
    onclick: () => side2.who.openWho()
  });
  const whose = el2("button", {
    class: "c-whose",
    type: "button",
    title: t.whoTip,
    "aria-haspopup": "dialog",
    onclick: () => side2.who.openWho()
  });
  const go = el2("button", {
    class: "c-go",
    type: "button",
    onclick: () => side2.asking.busyHere() ? side2.asking.stop() : submit()
  });
  const plus = el2(
    "button",
    {
      class: "c-plus",
      type: "button",
      title: t.add,
      "aria-label": t.add,
      onclick: () => choices() ? side2.menus.togglePop("add", side2.files.openAdd) : side2.files.chooseFiles()
    },
    icon("plus", 16)
  );
  const box = {
    caret: () => ({ from: input.selectionStart, to: input.selectionEnd }),
    replace(from, to, text4) {
      if (from === to && !text4) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(from, to);
      if (document.execCommand(text4 ? "insertText" : "delete", false, text4)) return;
      input.setRangeText(text4, from, to, "end");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  };
  const otherField = (x2) => x2 !== input && (x2?.tagName === "TEXTAREA" || x2?.tagName === "INPUT" && x2.getAttribute("type") === "text");
  function takeFocus() {
    const at2 = document.activeElement;
    if (!side2.shell.node.contains(at2) || !otherField(at2)) input.focus({ preventScroll: true });
  }
  const choices = () => side2.all("attach").length > 1;
  const node2 = el2("div", { class: "c-composer" });
  side2.add("key", {
    id: "send",
    order: 90,
    take(ev) {
      if (ev.key !== "Enter" || ev.shiftKey) return false;
      ev.preventDefault();
      if (ev.repeat) return true;
      const s = current();
      if (!side2.asking.busyHere()) submit();
      else if (s.draft.trim()) {
        s.early = true;
        drawComposer();
      }
      return true;
    }
  });
  side2.add("tool", { id: "plus", order: 10, node: plus });
  side2.add("tool", { id: "who", order: 20, node: who });
  side2.add("tool", { id: "go", order: 90, node: go });
  side2.add("tool", { id: "whose", order: 10, at: "under", node: whose });
  side2.add("menu", { id: "who", over: () => who, align: "end", closed: () => tellWho(false) });
  side2.add("menu", {
    id: "add",
    over: () => plus,
    align: "start",
    closed: () => choices() && plus.setAttribute("aria-expanded", "false")
  });
  function wire() {
    const nodes = (place, at2) => side2.all(place).flatMap((x2) => (x2.at ?? "box") === at2 ? [x2.node] : []);
    if (choices()) {
      plus.setAttribute("aria-haspopup", "dialog");
      plus.setAttribute("aria-expanded", "false");
    }
    node2.append(
      el2("div", { class: "c-over" }, nodes("tray", "over")),
      el2(
        "div",
        { class: "c-box" },
        nodes("tray", "box"),
        input,
        el2("div", { class: "c-tools" }, nodes("tool", "box"))
      ),
      el2("div", { class: "c-under" }, nodes("tool", "under")),
      side2.files.chooser
    );
  }
  function drawComposer() {
    side2.draft.tellBoxed();
    const s = current();
    side2.shell.foot.hidden = !s || Boolean(side2.now.trouble);
    if (side2.shell.foot.hidden) return;
    const a = side2.answerer.answerer(s);
    for (const x2 of side2.all("tray")) x2.draw(s, a);
    side2.transcript.drawEmpty(s);
    if (input._of !== s) {
      input._of = s;
      input.value = s.draft;
    } else if (input.value !== s.draft) input.value = s.draft;
    const hint = side2.draft.placeholder(s) ?? (lastTurn(s.id) || s.sending ? t.followPlaceholder : t.placeholder);
    if (input.placeholder !== hint) input.placeholder = hint;
    const got = answerers.get(whosKey(subject().session));
    const nobody = !a && Boolean(got);
    plus.classList.toggle("busy", Boolean(s.shooting));
    if (Boolean(s.waited) !== side2.draft.held(s)) {
      s.waited = side2.draft.held(s);
      side2.transcript.drawThread();
    }
    if (choices()) plus.setAttribute("aria-expanded", String(side2.now.open?.kind === "add"));
    const next = el2(
      "button",
      {
        class: `c-who${nobody ? " warn" : ""}`,
        type: "button",
        title: a ? [
          t.whoTip,
          `${a.label} · ${side2.answerer.sayModel(a)}`,
          a.read && (a.read === "whole" ? t.fromWhole : t.fromPart)
        ].filter(Boolean).join("\n") : t.whoTip,
        "aria-haspopup": "dialog"
      },
      a && familyBadge2(a.family, a.ref),
      a && unseen(`${a.label} `),
      // WHY: beside the tool's own mark the vendor's name only takes the room the version needs.
      el2("span", { class: "c-who-name" }, a ? side2.who.nameOf(a) || t.modelDefault : nobody ? t.who : ""),
      a?.effort && [unseen(" · "), el2("span", { class: "c-who-model" }, side2.who.shortEffort(a.effort))],
      a && !a.fixed && unseen(` ${a.pinned ? t.pinned : t.following}`),
      el2("span", { class: "c-chev", "aria-hidden": "true" }, icon("chevDown", 12))
    );
    next._on = who._on;
    morph2(who, next);
    const under = el2(
      "button",
      {
        class: "c-whose",
        type: "button",
        title: who.title,
        "aria-haspopup": "dialog",
        "aria-expanded": String(side2.now.open?.kind === "who"),
        disabled: !a
      },
      a && icon("user", 12),
      a && el2("span", { class: "c-whose-name" }, a.label),
      // WHY: who failed goes on for one question, which is neither of the two.
      a && !a.fixed && el2("span", { class: "c-whose-mode" }, a.pinned ? t.pinned : t.following)
    );
    under._on = whose._on;
    morph2(whose, under);
    who.setAttribute("aria-expanded", String(side2.now.open?.kind === "who"));
    const busy = side2.asking.busyHere();
    const word = busy ? side2.asking.stoppingNow(s) ? t.stopping : t.stop : t.send;
    const stuck = nobody && ["no-accounts", "none-signed-in"].includes(s.error?.code);
    go.disabled = busy ? side2.asking.stoppingNow(s) : stuck || !canSend(s, a);
    if (go._word !== word) {
      go._word = word;
      go.title = word;
      go.setAttribute("aria-label", word);
      go.replaceChildren(icon(busy ? "square" : "up", busy ? 14 : 16));
      go.classList.toggle("busy", busy);
    }
    for (const x2 of side2.all("tool")) x2.draw?.(s, a);
  }
  const canSend = (s, a = side2.answerer.answerer(s)) => Boolean(s.draft.trim()) && !side2.draft.held(s) && !side2.say.blind(s, a);
  function submit() {
    const s = current();
    if (s && !side2.asking.busyHere() && canSend(s)) void side2.asking.send(s.id, side2.draft.inBox(s));
  }
  const tellWho = (on2) => {
    for (const button of [who, whose]) button.setAttribute("aria-expanded", String(on2));
  };
  return { node: node2, drawComposer, input, box, otherField, takeFocus, plus, tellWho, who, wire };
}

// sidechat/draft.js
function createDraft(side2) {
  const { slots } = side2.state;
  const kinds = () => side2.all("item");
  const itemsOf = (from) => Object.fromEntries(kinds().map((k2) => [k2.id, from?.[k2.id] ?? []]));
  const hasItems = (s) => kinds().some((k2) => s[k2.id].length > 0);
  const asIs = (list2) => list2;
  const boxEmpty = (s) => !s.draft.trim() && !hasItems(s) && !s.shooting;
  const untouched = (s) => !s.draft && !hasItems(s) && !s.shooting;
  const placeholder = (s) => kinds().findLast((k2) => k2.placeholder && s[k2.id].length)?.placeholder;
  const inBox = (s) => ({
    question: s.draft,
    ...Object.fromEntries(kinds().map((k2) => [k2.id, (k2.toAsk ?? asIs)(s[k2.id])]))
  });
  const idsOf = (k2, asks) => JSON.stringify((k2.idsOf ?? asIs)(asks[k2.id] ?? []));
  const sameAsk = (a, b) => a.question.trim() === b.question.trim() && kinds().every((k2) => idsOf(k2, a) === idsOf(k2, b));
  const askKey = (asks) => JSON.stringify([asks.question, ...kinds().map((k2) => idsOf(k2, asks))]);
  const boxKey = (s) => askKey(inBox(s));
  const emptyKey = () => askKey({ question: "" });
  const known = (s) => {
    s.boxed = boxKey(s);
  };
  function tellBoxed() {
    for (const s of [...slots.values()]) {
      if ((s.boxed ?? emptyKey()) === boxKey(s)) continue;
      known(s);
      side2.tell("boxed", s);
    }
  }
  const leftAs = (s) => {
    const was = s && [s.draft, ...kinds().map((k2) => s[k2.id])];
    return (now) => was ? [now?.draft, ...kinds().map((k2) => now?.[k2.id])].every((x2, i) => x2 === was[i]) : !now;
  };
  const wireOf = (asks) => Object.fromEntries(
    kinds().flatMap((k2) => asks[k2.id]?.length ? [[k2.id, (k2.toWire ?? asIs)(asks[k2.id])]] : [])
  );
  const draftOf = (asks) => ({
    draft: asks.question,
    ...Object.fromEntries(kinds().map((k2) => [k2.id, (k2.fromAsk ?? asIs)(asks[k2.id] ?? [])])),
    full: false
  });
  const take = (s) => {
    const box = { draft: s.draft, ...itemsOf(s), full: false };
    Object.assign(s, { draft: "", ...itemsOf() }, ...kinds().map((k2) => k2.fresh));
    return box;
  };
  const isPicture = (x2) => /^image\//.test(x2.type ?? "");
  const homeOf = (s) => {
    let at2 = s;
    while (at2?.movedTo) at2 = at2.movedTo;
    return [...slots.values()].includes(at2) ? at2 : null;
  };
  const held2 = (s) => kinds().some((k2) => k2.waits?.(s));
  const holderOf = (x2) => [...slots.values()].find((s) => s.files.includes(x2));
  const stillIn = (s, asks) => asks.quiet ? asks : {
    ...asks,
    ...Object.fromEntries(kinds().map((k2) => [k2.id, (k2.still ?? asIs)(asks[k2.id] ?? [], s)]))
  };
  const joined = (box, back) => {
    const free = Boolean(back) && !box.draft.trim();
    const out = { draft: free ? back.draft : box.draft };
    for (const k2 of kinds()) {
      const mine = box[k2.id];
      const all2 = free ? (k2.back ?? ((x2, y2) => [...y2, ...x2]))(mine, back[k2.id] ?? []) : mine;
      out[k2.id] = all2.slice(0, k2.limit);
      if (all2.length > k2.limit) Object.assign(out, k2.over);
    }
    return out;
  };
  return {
    askKey,
    boxEmpty,
    draftOf,
    hasItems,
    held: held2,
    holderOf,
    homeOf,
    inBox,
    isPicture,
    itemsOf,
    joined,
    known,
    leftAs,
    placeholder,
    sameAsk,
    stillIn,
    take,
    tellBoxed,
    untouched,
    wireOf
  };
}

// sidechat/features/actions/index.js
function actions(side2) {
  const { text: t } = side2.host;
  const { thread } = side2.transcript;
  function toStart(s, turn) {
    const reply = s.turns.get(turn.id)?.node.querySelector(".c-reply");
    if (!reply) return;
    const last = thread.scrollHeight - thread.clientHeight;
    const start2 = thread.scrollTop + reply.getBoundingClientRect().top - thread.getBoundingClientRect().top - 8;
    const top = Math.min(start2, last);
    if (Math.abs(top - thread.scrollTop) < 1) return;
    s.stick = false;
    thread.scrollTo({ top, behavior: side2.state.calm() ? "instant" : "smooth" });
  }
  side2.add("act", {
    id: "top",
    order: 60,
    draw: (s, turn) => turn.answer && side2.kit.iconAct("up", t.toTop, () => toStart(s, turn), { key: "top" })
  });
}

// sidechat/features/chats/index.js
function chats(_side) {
}

// sidechat/features/complete/item.js
var words = (name) => name.split(/[-_]/).filter(Boolean).map((x2) => x2[0].toUpperCase() + x2.slice(1)).join(" ");
function labelOf(name) {
  const own3 = name.replace(/^skill:/, "");
  const cut = own3.indexOf(":");
  return cut > 0 ? `${words(own3.slice(cut + 1))} (${words(own3.slice(0, cut))})` : words(own3) || name;
}
function skillItem(side2, known) {
  const { el: el2, text: t } = side2.host;
  const { icon, fillBox } = side2.kit;
  const { input, box, drawComposer } = side2.composer;
  const node2 = el2("div", { class: "f-complete-box" });
  const named = (list2) => list2.map(({ name }) => ({ name }));
  const pill = (name) => [
    icon("skill", 12),
    el2("span", { class: "c-unseen" }, fill(t.completeSkill, { name: labelOf(name) })),
    el2("span", { class: "f-complete-pill-name", "aria-hidden": "true" }, labelOf(name))
  ];
  const tip = (name) => [name, known(name)?.hint].filter(Boolean).join("\n");
  function drop(s) {
    s.skills = [];
    drawComposer();
    input.focus({ preventScroll: true });
  }
  side2.add("item", {
    id: "skills",
    order: 40,
    limit: 1,
    placeholder: t.completeHint,
    toAsk: named,
    fromAsk: named,
    toWire: named,
    still: named,
    idsOf: (list2) => list2.map((x2) => x2.name),
    // WHY: the one chosen since the question left is the newer choice.
    back: (list2, was) => list2.length ? list2 : was,
    sent: (list2) => list2.map((x2) => el2("div", { class: "f-complete-pill", title: x2.name }, pill(x2.name)))
  });
  side2.add("tray", {
    id: "skills",
    order: 40,
    node: node2,
    draw: (s) => fillBox(
      node2,
      s,
      s.skills.map((x2) => tip(x2.name)),
      () => s.skills.map(({ name }) => {
        const label = fill(t.completeDrop, { name });
        return el2(
          "div",
          { class: "f-complete-pill", title: tip(name) },
          pill(name),
          el2(
            "button",
            {
              class: "f-complete-x",
              type: "button",
              title: label,
              "aria-label": label,
              onclick: () => drop(s)
            },
            icon("clear", 12)
          )
        );
      })
    )
  });
  side2.add("row", {
    id: "skill-cut",
    order: 5,
    draw: (_2, turn) => {
      const cut = turn.skills?.find((x2) => x2.cut);
      return cut && el2("p", { class: "c-note", key: "skill-cut" }, fill(t.completeCut, { name: cut.name }));
    }
  });
  side2.add("key", {
    id: "skills",
    order: 20,
    take(ev, s) {
      const { to } = box.caret();
      if (ev.key !== "Backspace" || ev.repeat || to !== 0 || !s?.skills.length) return false;
      ev.preventDefault();
      drop(s);
      return true;
    }
  });
  for (const id of ["skill-gone", "skill-unreadable"])
    side2.add("problem", { id, cures: ["without-skill", "edit"] });
  side2.add("cure", {
    id: "without-skill",
    asks: true,
    make: (s, err) => [
      t.completeWithout,
      () => {
        if (s.error?.back && side2.draft.sameAsk(err, s.error)) s.error.skills = s.skills = [];
        void side2.asking.retry(s, { ...err, skills: [] });
        side2.composer.takeFocus();
      }
    ]
  });
}

// sidechat/features/complete/match.js
var SLASH = /(?:^|\s)["'([{]*\/(skill:\S*|[^\s/]*)$/;
var DOLLAR = /(?:^|\s)["'([{]*\$(\S*)$/;
var NAME = /^[\p{L}\p{M}\p{N}_:-]*/u;
var ASCII_NAME = /^[\w:-]*/;
var SHELL = new Set("PATH HOME USER SHELL PWD TMPDIR TEMP TMP LANG TERM XDG_CONFIG_HOME".split(" "));
var WIDE = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}ー，。！？、：；（）【】《》「」『』“”‘’…—";
var AT = new RegExp(`(?<=^|[${WIDE}([{]|(?:^|[${WIDE}([{])["']+)@`, "u");
var REST = new RegExp(`^[^\\s${WIDE}]*`, "u");
var CLOSERS = /[)\]}>"'.,:;!?]+$/;
function dollarQuery(before) {
  const query = DOLLAR.exec(before)?.[1];
  if (!query) return query;
  const name = NAME.exec(query)[0];
  if (!name || name === "_" || /^[-\d]/.test(name)) return void 0;
  return SHELL.has(ASCII_NAME.exec(query)[0]) ? void 0 : query;
}
function tokenAt(text4, caret, dollar = false) {
  const before = text4.slice(0, caret);
  const as = (sign, query) => ({ sign, query, from: caret - query.length - 1 });
  const slash = SLASH.exec(before)?.[1];
  if (slash !== void 0) return as("/", slash);
  const skill = dollar ? dollarQuery(before) : void 0;
  if (skill !== void 0) return as("$", skill);
  const run = /\S*$/.exec(before)[0];
  const at2 = run.search(AT);
  return at2 < 0 ? null : as("@", run.slice(at2 + 1));
}
var plain = (text4) => text4.normalize("NFC").toLowerCase();
var spaceAt = (text4, at2) => at2 + (text4[at2] === " " ? 1 : 0);
function tokenEnd(text4, caret, query, name) {
  const run = /^\S*/.exec(text4.slice(caret))[0];
  const has = (n) => plain(name).includes(plain(query + run.slice(0, n)));
  const word = REST.exec(run)[0].replace(CLOSERS, "").length;
  let own3 = query || has(word) ? Math.min(run.length, Math.max(word, name.length)) : 0;
  while (own3 > word && !has(own3)) own3--;
  return spaceAt(text4, caret + own3);
}
function fileWord(text4, { from, query }, caret, path2) {
  const lead = from > 0 && !/[\s([{"'（【《「『“‘]/.test(text4[from - 1]) ? " " : "";
  const word = /[\s@]|^'/.test(path2) ? `@"${path2}"` : `@${path2}`;
  return { from, to: tokenEnd(text4, caret, query, path2), text: `${lead}${word} ` };
}
var matchSkills = (skills2, sign, query) => sign === "$" ? findSkills(
  skills2.map((of) => ({ name: of.name, of })),
  query
).map((x2) => x2.of) : findSkills(skills2, sign + query);
var matchPaths = (files, query) => {
  const words2 = plain(query).split(/\s+/).filter(Boolean);
  return files.filter((x2) => words2.every((w2) => plain(x2.path).includes(w2)));
};
function rankName(name, about, query) {
  const [own3, word] = [plain(name), plain(query)];
  if (own3 === word) return 0;
  if (own3.startsWith(word)) return 1;
  if (own3.includes(word)) return 2;
  let at2 = 0;
  for (const sign of own3) if (sign === word[at2]) at2++;
  if (at2 === word.length) return 3;
  return plain(about).includes(word) ? 4 : -1;
}

// sidechat/features/complete/index.js
var SKILLS_MS = 6e4;
var TYPING_MS = 120;
var FINAL = ["old", "no-folder"];
var MAX_QUERY = 200;
var AGAIN_MS = 150;
function complete(side2) {
  const { el: el2, text: t, familyName, copyText } = side2.host;
  const { current, subject, ask, whosKey } = side2.state;
  const { icon, live } = side2.kit;
  const { input, box } = side2.composer;
  skillItem(side2, (name) => skillsOf.get(hereKey2())?.got?.skills?.find((x2) => x2.name === name));
  const listId = `f-complete-${Math.random().toString(36).slice(2, 9)}`;
  const list2 = el2("div", { class: "f-complete-list", id: listId, role: "listbox" });
  let now = null;
  const closedFor = /* @__PURE__ */ new WeakMap();
  let looked = "";
  let composing = false;
  const isOpen = () => Boolean(now) && side2.now.open?.kind === "complete";
  const hereKey2 = () => subject() ? whosKey(subject().session) : "";
  const skillsOf = /* @__PURE__ */ new Map();
  function readSkills(always2, stale = false) {
    const { session } = subject();
    const key = whosKey(session);
    const held2 = skillsOf.get(key) ?? { at: 0, got: null, going: false };
    skillsOf.set(key, held2);
    const known = Date.now() - held2.at < SKILLS_MS && (held2.got?.ok || !always2);
    if (held2.going || known && !stale) return held2;
    held2.going = true;
    if (!held2.got?.ok) held2.got = null;
    const about = { session: session.sessionId, sessionAccount: session.account };
    void ask("skills", about).then((got) => {
      Object.assign(held2, { going: false, at: Date.now() });
      if (got.ok || !held2.got?.ok) held2.got = got;
      if (got.ok) held2.rows = got.skills.map(skillRow);
      if (isOpen() && now.sign !== "@" && hereKey2() === key) draw();
    });
    return held2;
  }
  const row = (id, run, ...kids) => ({
    id,
    run,
    node: el2(
      "div",
      {
        class: "f-complete-row",
        role: "option",
        // WHY: the question field keeps the focus, or the word being completed would be left.
        onpointerdown: (ev) => ev.pointerType !== "touch" && ev.preventDefault(),
        onmousedown: (ev) => ev.preventDefault(),
        onclick: () => take(now?.rows.find((x2) => x2.id === id))
      },
      kids
    )
  });
  const words2 = (name, about) => el2(
    "span",
    { class: "f-complete-words" },
    el2("span", { class: "f-complete-name" }, name),
    about && el2("span", { class: "f-complete-about" }, about)
  );
  const todo = (label) => el2("span", { class: "f-complete-do" }, label);
  const skillRow = (x2) => {
    const mark2 = x2.project && el2("span", { class: "f-complete-mark" }, t.completeProject);
    const made = row(
      `skill ${x2.name}`,
      () => takeSkill(x2.name),
      icon("skill", 14),
      words2(x2.call, x2.hint),
      mark2
    );
    made.node.title = [x2.call, x2.hint].filter(Boolean).join("\n");
    return { ...x2, about: x2.hint, ...made };
  };
  const fileRow = (x2) => {
    const cut = x2.path.lastIndexOf("/") + 1;
    const made = row(
      `file ${x2.path}`,
      () => takeFile(x2.path),
      icon("file", 14),
      el2(
        "span",
        { class: "f-complete-path" },
        el2("span", { class: "f-complete-file" }, x2.path.slice(cut)),
        cut > 0 && el2("span", { class: "f-complete-dir" }, el2("bdi", null, x2.path.slice(0, cut)))
      )
    );
    made.node.title = x2.path;
    return made;
  };
  let listed = null;
  let opening = null;
  const leave = () => opening = null;
  const hasKeys = () => opening || Boolean(listed && side2.now.open === listed);
  function toList() {
    const { pop } = side2.menus;
    const row2 = pop.querySelector('.c-item[aria-current="true"]') ?? pop.querySelector("button");
    (row2 ?? side2.tabs.strip.querySelector("[data-all]"))?.focus({ preventScroll: true });
  }
  async function openList(run) {
    const mine = {};
    opening = mine;
    const { goes } = side2.now;
    const still = () => opening === mine && side2.now.goes === goes;
    let wanted = false;
    try {
      await run(still);
    } finally {
      wanted = still();
      if (opening === mine) opening = null;
    }
    if (!wanted) return;
    listed = side2.now.open;
    if (listed && document.activeElement === input) toList();
  }
  const act = (name, about, run) => Object.assign(
    row(
      `act ${name}`,
      () => {
        takeOut(name);
        run();
      },
      words2(`/${name}`, about)
    ),
    { name, about }
  );
  const acts = [
    act("new", t.completeNew, () => side2.places.fresh()),
    act("chats", t.completeChats, () => void openList(side2.history.openChats)),
    act("model", t.completeModel, () => {
      const later = new Promise((r) => setTimeout(r, AGAIN_MS));
      void openList((still) => later.then(() => still() && side2.who.openWho(still)));
    })
  ];
  const again = () => {
    if (now.sign === "@") askFiles();
    else readSkills(true);
    now.again = true;
    draw();
  };
  const retry = row("retry", again, todo(t.retry));
  const update = row("update", async () => {
    const done = await copyText(FIX.old);
    live.textContent = done ? t.copied : t.copyFailed;
    update.node.replaceChildren(todo(done ? t.completeCopied : t.copyFailed));
  });
  function takeOut(name) {
    const { s, from, query } = now;
    const to = tokenEnd(s.draft, box.caret().to, query, name);
    shut();
    box.replace(from, to, "");
  }
  function takeSkill(name) {
    now.s.skills = [{ name }];
    takeOut(name);
    live.textContent = fill(t.completeOn, { name });
  }
  const isThere = (s, path2) => s.files.some((x2) => x2.path === path2 || path2.includes("/") && x2.name === path2);
  function takeFile(path2) {
    const { s } = now;
    const word = fileWord(s.draft, now, box.caret().to, path2);
    const there = isThere(s, path2);
    const fits = there || s.files.length < side2.get("item", "files").limit;
    if (!fits) dismiss();
    shut();
    if (fits) box.replace(word.from, word.to, word.text);
    void side2.files.addPath(s, path2);
  }
  function take(x2) {
    if (x2 && isOpen() && !composing) x2.run();
  }
  function askFiles() {
    const mine = now;
    const { query } = mine;
    clearTimeout(mine.later);
    if (FINAL.includes(mine.got?.code)) return;
    const known = mine.known.get(query);
    if (known) {
      mine.got = known;
      return;
    }
    const send = async () => {
      const got = await ask("files", {
        ...side2.places.aboutOf(mine.s),
        ...query ? { q: query.slice(0, MAX_QUERY) } : {}
      });
      const said2 = { query, ...got, rows: got.files?.map(fileRow) };
      if (got.ok) mine.known.set(query, said2);
      if (mine !== now || !isOpen()) return;
      if (mine.query !== query && (mine.got?.ok || !got.ok)) return;
      mine.got = said2;
      draw();
    };
    if (!mine.asked) void send();
    else mine.later = setTimeout(() => void send(), TYPING_MS);
    mine.asked = true;
    if (mine.got && !mine.got.ok) mine.got = null;
  }
  function said() {
    const lost = (got2, words3) => got2.code === "old" ? { say: words3.old, fix: update } : got2.code === "no-folder" ? { say: side2.problems.sayWhy(got2) } : { say: words3.lost, fix: retry };
    if (now.sign === "@") {
      const { got: got2, query: query2 } = now;
      if (!got2) return { groups: [], wait: t.completeLookingFiles };
      if (!got2.ok) return { groups: [], ...lost(got2, { old: t.completeOldFiles, lost: t.completeFilesLost }) };
      const late = got2.query !== query2;
      const fit = late ? new Set(matchPaths(got2.files, query2)) : null;
      const rows2 = got2.rows.filter((_2, i) => !fit || fit.has(got2.files[i]));
      if (!rows2.length && late) return { groups: [], wait: t.completeLookingFiles };
      const none = query2 ? t.completeNoFile : t.completeNoFiles;
      return { groups: [["", rows2]], say: got2.more ? t.completeMore : rows2.length ? "" : none };
    }
    const { query, sign } = now;
    const { got, rows = [] } = skillsOf.get(hereKey2()) ?? {};
    const mine = sign === "/" ? acts.filter((x2) => rankName(x2.name, x2.about, query) >= 0) : [];
    const groups = [[t.completeHere, mine]];
    if (!got) return { groups, title: t.completeSkills, wait: t.completeLooking };
    const more = { groups, title: t.completeSkills };
    if (!got.ok) return { ...more, ...lost(got, { old: t.completeOldSkills, lost: t.completeSkillsLost }) };
    if (!got.known)
      return { ...more, say: fill(t.completeUnknown, { tool: familyName(subject().session.family) }) };
    if (!rows.length) return { ...more, say: t.completeNone };
    const fits = matchSkills(rows, sign, query);
    if (fits.length) groups.push([t.completeSkills, fits]);
    return {
      groups,
      say: fits.length || mine.length ? "" : sign === "$" ? t.completeNoSkill : t.completeNoName
    };
  }
  function draw() {
    const was = now.rows?.[now.at];
    const { groups, title, wait, say, fix } = said();
    const kids = [];
    const rows = [];
    const heading = (word2) => el2("div", { class: "f-complete-h", role: "presentation" }, word2);
    for (const [word2, part] of groups) {
      if (!part.length) continue;
      if (word2 && now.sign !== "$") kids.push(heading(word2));
      for (const x2 of part) kids.push(x2.node);
      rows.push(...part);
    }
    if ((wait || say) && title && now.sign !== "$") kids.push(heading(title));
    if (wait || say)
      kids.push(
        el2(
          "div",
          { class: "f-complete-say", role: "presentation" },
          wait && el2("span", { class: "c-spin", "aria-hidden": "true" }),
          el2("span", null, wait || say)
        )
      );
    if (fix) {
      kids.push(fix.node);
      rows.push(fix);
    }
    list2.replaceChildren(...kids);
    for (const [i, x2] of rows.entries()) x2.node.id = `${listId}-${i}`;
    Object.assign(now, { rows, waits: Boolean(wait) });
    const word = wait || say || "";
    if (now.word !== word) live.textContent = word;
    now.word = word;
    const kept = now.moved ? rows.findIndex((x2) => x2.id === was?.id) : -1;
    now.again &&= Boolean(wait);
    mark(kept >= 0 ? kept : now.again ? -1 : best(rows, wait));
  }
  function best(rows, wait) {
    if (now.sign === "@" || !now.query) return 0;
    const fits = rows.map((x2) => x2.name ? rankName(x2.name, x2.about ?? "", now.query) : -1);
    const top = Math.min(...fits.filter((n) => n >= 0));
    return wait && !(top <= 1) ? -1 : Math.max(0, fits.indexOf(top));
  }
  function mark(i) {
    now.at = i;
    for (const [n, x2] of now.rows.entries()) {
      x2.node.classList.toggle("on", n === i);
      x2.node.setAttribute("aria-selected", String(n === i));
    }
    const node2 = now.rows[i]?.node;
    if (node2) input.setAttribute("aria-activedescendant", node2.id);
    else input.removeAttribute("aria-activedescendant");
    if (i <= 0 || !node2) list2.scrollTop = 0;
    else {
      const { offsetTop: top, offsetHeight: height } = node2;
      list2.scrollTop = Math.max(top + height + 4 - list2.clientHeight, Math.min(top - 4, list2.scrollTop));
    }
  }
  function open() {
    const label = now.sign === "@" ? t.completeFiles : t.completeSkills;
    list2.setAttribute("aria-label", label);
    list2.style.height = "";
    const { query } = now;
    const known = now.sign !== "@" && skillsOf.get(hereKey2())?.got?.ok;
    if (known) now.query = "";
    draw();
    side2.menus.openPop("complete", [list2], label, true);
    list2.style.height = known ? `${list2.offsetHeight}px` : "";
    list2.classList.toggle("whole", !known);
    if (known && query) {
      now.query = query;
      draw();
    } else mark(now.at);
    for (const [name, value] of Object.entries({
      role: "combobox",
      "aria-autocomplete": "list",
      "aria-haspopup": "listbox",
      "aria-expanded": "true",
      "aria-controls": listId
    }))
      input.setAttribute(name, value);
  }
  const shut = () => isOpen() && side2.menus.closePop();
  function closed() {
    if (!now) return;
    clearTimeout(now.later);
    if (live.textContent === now.word) live.textContent = "";
    now = null;
    looked = "";
    for (const name of [
      "role",
      "aria-autocomplete",
      "aria-haspopup",
      "aria-expanded",
      "aria-controls",
      "aria-activedescendant"
    ])
      input.removeAttribute(name);
  }
  const wordAt = (s, from) => /^\S*/.exec(s.draft.slice(from))[0];
  function dismiss() {
    closedFor.set(now.s, { key: now.key, word: wordAt(now.s, now.from) });
  }
  function isClosed(s, key, from, typed2) {
    const was = closedFor.get(s);
    if (!was) return false;
    const word = key && wordAt(s, from);
    if (key && (was.word === word || typed2 && was.key === key)) {
      closedFor.set(s, { key, word });
      return true;
    }
    if (typed2 && !s.draft.includes(was.word)) closedFor.delete(s);
    return false;
  }
  function look2(typed2 = false) {
    const s = current();
    const { from, to } = box.caret();
    if (composing || !s || !Number.isInteger(to)) return;
    looked = `${s.uid} ${from} ${to} ${s.draft}`;
    const token = from === to ? tokenAt(s.draft, to, side2.state.subject().session.family === "codex") : null;
    const key = token && `${token.sign}${token.from}`;
    const going = isOpen() && now.s === s && now.key === key;
    const closed2 = !going && isClosed(s, key, token?.from, typed2);
    const done = token?.sign === "@" && isThere(s, token.query);
    if (!token || closed2 || done || isShellWord(token)) return void shut();
    if (going) {
      if (now.query === token.query) return;
      Object.assign(now, token, { moved: false });
      if (token.sign === "@") askFiles();
      return draw();
    }
    if (isOpen()) side2.menus.closePop();
    now = { ...token, key, s, rows: [], at: 0, moved: false, known: /* @__PURE__ */ new Map() };
    if (token.sign === "@") askFiles();
    else readSkills(true, /^skill-/.test(s.error?.code ?? ""));
    update.node.replaceChildren(todo(fill(t.completeCopy, { command: FIX.old })));
    open();
  }
  const isShellWord = ({ sign, query }) => {
    const { got, rows } = skillsOf.get(hereKey2()) ?? {};
    return sign === "$" && Boolean(query && got?.ok && got.known) && !matchSkills(rows, sign, query).length;
  };
  const caretMoved = () => {
    const s = current();
    const { from, to } = box.caret();
    if (s && looked !== `${s.uid} ${from} ${to} ${s.draft}`) look2();
  };
  side2.add("icon", {
    id: "skill",
    path: "M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73zM12 22V12M3.29 7 12 12l8.71-5M7.5 4.27l9 5.15"
  });
  side2.add("menu", { id: "complete", over: () => input.closest(".c-box"), closed });
  side2.add("key", {
    id: "complete",
    order: 10,
    take(ev) {
      if (opening && ev.key === "Escape") {
        leave();
        ev.preventDefault();
        ev.stopPropagation();
        return true;
      }
      if (hasKeys() && (ev.key === "Enter" || ev.key === "Tab")) {
        ev.preventDefault();
        if (!opening) toList();
        return true;
      }
      if (!isOpen()) return false;
      const { rows, at: at2, waits } = now;
      const by = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
      const picks = (ev.key === "Enter" || ev.key === "Tab") && !ev.shiftKey;
      if (ev.key === "Escape") {
        dismiss();
        shut();
      } else if (by && rows.length) {
        now.moved = true;
        mark((Math.max(at2, by < 0 ? 0 : -1) + by + rows.length) % rows.length);
      } else if (picks && rows.length) take(rows[at2]);
      else if (!picks || !waits) return false;
      ev.preventDefault();
      ev.stopPropagation();
      return true;
    }
  });
  side2.on("typed", () => {
    if (opening) leave();
    else if (hasKeys()) side2.menus.closePop();
    look2(true);
  });
  side2.on("tab", () => {
    leave();
    shut();
  });
  side2.on("boxed", (s) => !s.draft && closedFor.delete(s));
  input.addEventListener("compositionstart", () => composing = true);
  input.addEventListener("compositionend", () => {
    composing = false;
    look2(true);
  });
  input.addEventListener("focus", () => subject() && readSkills(false));
  input.addEventListener("blur", () => {
    composing = false;
    if (document.activeElement !== input) shut();
  });
  input.addEventListener("keyup", caretMoved);
  input.addEventListener("click", caretMoved);
  input.addEventListener("pointerdown", (ev) => isOpen() && ev.stopPropagation());
}

// sidechat/features/drafts/when.js
var SETTLE_MS = 500;
var LONGEST_MS = 2e3;
var MAX_CHARS = 12e3;
var dueIn = (now, first) => Math.max(0, Math.min(SETTLE_MS, first + LONGEST_MS - now));
var EMPTY = { question: "" };
var tooLong = (body) => body.question.length > MAX_CHARS;
var nothingIn = (body) => !body.question.trim() && !Object.values(body).some((x2) => Array.isArray(x2) && x2.length);
var ASKED = "asked";
var LOST = "lost";
var wantOf = (body, { asked, lost } = {}) => !nothingIn(body) ? JSON.stringify(body) : asked ? ASKED : lost ? LOST : "";

// sidechat/features/drafts/index.js
function drafts(side2) {
  const { el: el2, text: t } = side2.host;
  const { ask, chats: chats2, current, removed, slots } = side2.state;
  const records = /* @__PURE__ */ new Map();
  const ids = /* @__PURE__ */ new WeakMap();
  const read2 = /* @__PURE__ */ new WeakSet();
  let off = true;
  const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((x2) => x2.toString(16).padStart(2, "0")).join("");
  const idOf = (s) => isDraft(s.id) ? ids.get(s) : s.id;
  function recordOf(s) {
    const own3 = isDraft(s.id);
    if (own3 && !ids.has(s)) ids.set(s, newId());
    const id = idOf(s);
    if (!records.has(id))
      records.set(id, {
        id,
        s: own3 ? s : null,
        sent: "",
        first: 0,
        timer: null,
        lost: null,
        long: false,
        back: null,
        given: null
      });
    return records.get(id);
  }
  function holderOf(d) {
    const s = d.s ?? slots.get(d.id);
    return s && slots.get(s.id) === s && idOf(s) === d.id ? s : null;
  }
  function bodyOf(s) {
    const asks = side2.draft.inBox(s);
    return {
      question: asks.question,
      ...side2.draft.wireOf({ ...asks, files: asks.files.filter((x2) => x2.id) })
    };
  }
  function holds(d) {
    const s = holderOf(d);
    if (!s) return { s, body: EMPTY, want: "" };
    const body = bodyOf(s);
    return { s, body, want: wantOf(body, { asked: s.sending?.typed && d.sent !== "", lost: d.lost }) };
  }
  function later(d) {
    d.first ||= Date.now();
    clearTimeout(d.timer);
    d.timer = setTimeout(() => void put(d), dueIn(Date.now(), d.first));
  }
  async function put(d, now = false) {
    clearTimeout(d.timer);
    d.first = 0;
    if (off || removed.has(d.id)) return;
    const { s, body, want } = holds(d);
    d.long = tooLong(body);
    if (s && s === current()) draw(s);
    if (d.back && d.back.want !== want) {
      if (d.back.is === "asked" && want === "") return;
      d.back = null;
    }
    if (want === d.sent || d.long || d.given === want || d.back && d.back.is !== "new") return;
    if (s?.sending?.typed && !now) return later(d);
    const some = ![ASKED, LOST, ""].includes(want);
    const about = some && aboutOf(s);
    if (some && !about) return;
    d.sent = want;
    const { back } = d;
    if (back) back.is = "asked";
    const got = await ask("draft", {
      ...d.s ? { id: d.id } : { chat: d.id },
      ...about,
      ...some ? body : EMPTY,
      ...back ? { yields: true } : {}
    });
    const yes = got.ok && (got.kept || !some);
    if (back) {
      back.is = got.ok ? "stays" : "new";
      if (d.back === back && yes) d.back = null;
      else if (d.back === back) d.sent = "";
      if (holds(d).want !== want) later(d);
    }
    if (got.ok) return yes;
    if (got.code === "old") off = true;
    if (d.sent === want) d.sent = null;
    d.long = got.code === "draft-too-long";
    if (s && s === current()) draw(s);
  }
  function aboutOf(s) {
    const kept = chats2.get(s.id)?.session;
    return side2.places.aboutOf(s) ?? (kept && { session: kept.sessionId, sessionAccount: kept.account });
  }
  const flush = () => {
    for (const d of records.values()) void put(d, true);
  };
  side2.add("keeper", {
    id: "drafts",
    leave: (s) => void put(recordOf(s), true),
    async now(s) {
      const d = recordOf(s);
      const { want } = holds(d);
      Object.assign(d, { back: { want, is: "new" }, sent: "" });
      return await put(d, true) === true && d.sent === want && holds(d).want === want;
    },
    give(s) {
      const d = recordOf(s);
      void put(d, true);
      d.given = holds(d).want;
    },
    gave(s, ok3) {
      const d = recordOf(s);
      if (ok3 && (d.sent === d.given || d.sent === null)) Object.assign(d, { sent: "", back: null });
      d.given = null;
      later(d);
    }
  });
  function restore(draft, slot) {
    const box = side2.draft.draftOf(draft);
    if (!box.draft && !side2.draft.hasItems(box) && !draft.lost?.length) return null;
    const s = slot();
    Object.assign(s, box);
    if (isDraft(s.id)) ids.set(s, draft.id);
    const d = recordOf(s);
    d.lost = draft.lost?.length ? draft.lost : null;
    d.sent = holds(d).want;
    side2.files.loadThumbs(s);
    return s;
  }
  side2.on("opened", (sub, got, was) => {
    off = !Array.isArray(got.drafts);
    const back = [];
    for (const draft of (got.drafts ?? []).toReversed()) {
      const s = restore(draft, () => side2.places.freeTab(sub, back));
      if (s) back.push(s);
    }
    if (back.length && (was?.on === "" || isDraft(sub.on))) sub.on = back.at(-1).id;
  });
  side2.on("loaded", (s, got) => {
    if (read2.has(s)) return;
    read2.add(s);
    if (!got.draft) return;
    if (side2.draft.untouched(s) && !s.sending && restore(got.draft, () => s)) return;
    const d = recordOf(s);
    if (d.sent === "") d.sent = null;
  });
  side2.on("boxed", (s) => {
    if (off) return;
    const d = recordOf(s);
    if (side2.draft.boxEmpty(s)) Object.assign(d, { lost: null, long: false });
    later(d);
  });
  side2.on("closed", (s) => {
    const d = records.get(ids.get(s));
    if (d) void put(d);
  });
  side2.add("ask", {
    id: "draft",
    of(s, typed2) {
      if (off || !typed2) return void 0;
      const d = recordOf(s);
      if (d.back) Object.assign(d, { back: null, sent: "" });
      if (d.sent === "") return void 0;
      d.sent = ASKED;
      return d.id;
    }
  });
  side2.on("sent", (s) => {
    read2.add(s);
    if (off) return;
    for (const d of [records.get(ids.get(s)), recordOf(s)]) {
      if (!d) continue;
      if (d.sent === ASKED) d.sent = "";
      void put(d);
    }
  });
  side2.on("tab", flush);
  side2.on("hidden", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
  window.addEventListener("pagehide", flush);
  window.addEventListener("blur", flush);
  const node2 = el2("div", { class: "f-drafts-says" });
  function draw(s) {
    const d = records.get(idOf(s));
    const [title, line] = t.errors["draft-too-long"];
    side2.kit.fillBox(node2, s, [Boolean(d?.long), d?.lost ?? []], () => [
      d?.long && el2("p", { class: "c-note warn", role: "status" }, `${title}${t.fullStop}${line}`),
      d?.lost?.length && el2(
        "p",
        { class: "c-note", role: "status" },
        fill(t.draftLost, { names: d.lost.map((x2) => x2.split("/").at(-1)).join(t.draftAnd) })
      )
    ]);
  }
  side2.add("tray", { id: "drafts", order: 40, node: node2, draw });
}

// sidechat/features/find/match.js
var SINGLE = /[\u2018\u2019\u201a\u201b\u2032\u2035\u2039\u203a\uff07]/g;
var DOUBLE = /[\u201c\u201d\u201e\u201f\u2033\u2036\u00ab\u00bb\uff02]/g;
var plain2 = (text4) => text4.replace(SINGLE, "'").replace(DOUBLE, '"').toLowerCase().replaceAll("ς", "σ");
function fold(text4) {
  const whole = plain2(text4);
  if (whole.length === text4.length) return { text: whole };
  const from = [];
  const to = [];
  let out = "";
  let at2 = 0;
  for (const sign of text4) {
    const low = plain2(sign);
    for (let i = 0; i < low.length; i++) {
      from.push(at2);
      to.push(at2 + sign.length);
    }
    out += low;
    at2 += sign.length;
  }
  return { text: out, from, to };
}
var wordOf = (typed2) => typed2.trim() ? plain2(typed2) : "";
function placesOf({ text: text4, from, to }, word) {
  const out = [];
  if (!word) return out;
  for (let i = text4.indexOf(word); i >= 0; i = text4.indexOf(word, i + word.length))
    out.push([from ? from[i] : i, to ? to[i + word.length - 1] : i + word.length]);
  return out;
}

// sidechat/features/find/index.js
var BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, dt, dd, div";
var CHROME = 'button, .code-bar, .c-unseen, [hidden], [aria-hidden="true"]';
var SAID = ".c-q, .c-a";
var GROWS_MS = 120;
var ALL = "sc-find";
var ONE = "sc-find-on";
var FADE_PX = 24;
function find(side2) {
  const { el: el2, text: t } = side2.host;
  const { thread } = side2.transcript;
  const { icon, iconButton } = side2.kit;
  side2.add("icon", { id: "find-before", path: "m18 15-6-6-6 6" });
  side2.add("icon", { id: "find-next", path: "m6 9 6 6 6-6" });
  side2.add("icon", { id: "find-close", path: "M18 6 6 18M6 6l12 12" });
  const isOpen = () => bar.classList.contains("on");
  const tellOpen = () => side2.tabs.strip.querySelector(".f-find-open")?.setAttribute("aria-expanded", String(isOpen()));
  side2.add("strip", {
    id: "find",
    order: 10,
    draw: (sub) => !isDraft(sub.on) && iconButton("search", t.find, () => isOpen() ? close() : open(), {
      key: "find",
      class: "ic-btn f-find-open",
      title: `${t.find} (${MAC ? "⌘F" : "Ctrl+F"})`,
      "aria-keyshortcuts": MAC ? "Meta+F" : "Control+F",
      "aria-expanded": String(isOpen()),
      // WHY: the focus stays where it was, so closing the bar gives it back to the question field.
      onmousedown: (ev) => ev.preventDefault()
    })
  });
  const kept = /* @__PURE__ */ new WeakMap();
  let now = null;
  let found = [];
  let on2 = -1;
  let holding = /* @__PURE__ */ new Set();
  let asked = "";
  let back = null;
  let later = null;
  let watch = null;
  let size = null;
  const marks = {};
  const input = el2("input", {
    class: "f-find-input",
    type: "text",
    placeholder: t.find,
    "aria-label": t.find,
    autocomplete: "off",
    spellcheck: "false",
    oninput: (ev) => !ev.isComposing && typed2(),
    oncompositionend: () => typed2(),
    onkeydown: (ev) => {
      if (ev.isComposing || ev.keyCode === 229) return;
      const by = { Enter: ev.shiftKey ? -1 : 1, ArrowUp: -1, ArrowDown: 1 }[ev.key];
      if (!by) return;
      ev.preventDefault();
      go(by);
    }
  });
  const count = el2("span", { class: "f-find-count", "aria-live": "polite" });
  const button = (name, label, onclick) => el2(
    "button",
    { class: "f-find-btn", type: "button", title: label, "aria-label": label, onclick },
    icon(name, 12)
  );
  const before = button("find-before", t.findBefore, () => go(-1));
  const next = button("find-next", t.findNext, () => go(1));
  const line = () => el2("span", { class: "f-find-line" });
  const bar = el2(
    "div",
    {
      class: "f-find-bar",
      role: "search",
      inert: true,
      onmousedown: (ev) => {
        if (ev.target.closest("button, input")) return;
        ev.preventDefault();
        input.focus();
      }
    },
    input,
    count,
    line(),
    before,
    next,
    line(),
    button("find-close", t.findClose, () => close())
  );
  thread.parentNode.append(bar);
  let read2 = /* @__PURE__ */ new WeakMap();
  function textOf(part) {
    if (read2.has(part)) return read2.get(part);
    const walk = document.createTreeWalker(
      part,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      (x2) => x2.nodeType === 1 && x2.matches(CHROME) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    );
    const nodes = [];
    let text4 = "";
    let block = null;
    for (let x2 = walk.nextNode(); x2; x2 = walk.nextNode()) {
      if (x2.nodeType === 1) {
        if (x2.tagName === "BR") text4 += " ";
        continue;
      }
      const its = x2.parentElement.closest(BLOCKS);
      if (block && its !== block) text4 += "\n";
      block = its;
      nodes.push({ node: x2, at: text4.length });
      text4 += x2.data;
    }
    const got = { nodes, ...fold(text4) };
    read2.set(part, got);
    return got;
  }
  const partsOf = (root2) => root2.classList.contains("c-a") && root2.children.length ? [...root2.children] : [root2];
  function partOf(node2) {
    const at2 = node2.nodeType === 1 ? node2 : node2.parentElement;
    const root2 = at2?.closest(SAID);
    if (!root2?.classList.contains("c-a")) return root2 ?? null;
    let x2 = at2;
    while (x2 !== root2 && x2.parentElement !== root2) x2 = x2.parentElement;
    return x2;
  }
  const ruler = document.createRange?.();
  function placeIn(part, [start2, end]) {
    const { nodes } = part;
    let i = part.i ?? 0;
    while (i + 1 < nodes.length && nodes[i + 1].at <= start2) i++;
    part.i = i;
    let j2 = i;
    while (j2 + 1 < nodes.length && nodes[j2 + 1].at < end) j2++;
    const offset = ({ node: node2, at: at2 }, to) => Math.max(0, Math.min(to - at2, node2.length));
    return new StaticRange({
      startContainer: nodes[i].node,
      startOffset: offset(nodes[i], start2),
      endContainer: nodes[j2].node,
      endOffset: offset(nodes[j2], end)
    });
  }
  function rectOf({ place }) {
    ruler.setStart(place.startContainer, place.startOffset);
    ruler.setEnd(place.endContainer, place.endOffset);
    return ruler.getBoundingClientRect();
  }
  function paint(name, list2, priority) {
    const all2 = globalThis.CSS?.highlights;
    if (!all2) return;
    if (all2.get(name) === marks[name]) all2.delete(name);
    if (!list2.length) return;
    const mark = new Highlight();
    for (const x2 of list2) mark.add(x2.place);
    mark.priority = priority;
    marks[name] = mark;
    all2.set(name, mark);
  }
  let painted = 0;
  function paintNear() {
    const { top, bottom, height } = thread.getBoundingClientRect();
    const near = /* @__PURE__ */ new Map();
    for (const { part } of found) {
      if (near.has(part)) continue;
      const b = part.getBoundingClientRect();
      near.set(part, b.bottom > top - height && b.top < bottom + height);
    }
    painted = thread.scrollTop;
    paint(
      ALL,
      found.filter((x2) => near.get(x2.part)),
      1
    );
  }
  const moved = () => {
    if (found.length && Math.abs(thread.scrollTop - painted) > thread.clientHeight / 2) paintNear();
  };
  const paintOne = () => paint(ONE, found[on2] ? [found[on2]] : [], 2);
  function search2(word, fresh) {
    const was = found[on2];
    found = [];
    holding = /* @__PURE__ */ new Set();
    for (const root2 of word ? thread.querySelectorAll(SAID) : [])
      for (const [n, part] of partsOf(root2).entries()) {
        const text4 = textOf(part);
        text4.i = 0;
        for (const at2 of placesOf(text4, word)) {
          found.push({ root: root2, n, at: at2[0], part, place: placeIn(text4, at2) });
          holding.add(part);
        }
      }
    if (found.some((x2) => x2.root !== x2.part || x2.root.firstElementChild)) found = found.filter(shows);
    on2 = !fresh && was?.root.isConnected ? sameAs(was) : firstSeen();
    asked = word;
  }
  function shows(x2) {
    const cut = x2.place.startContainer.parentElement.closest(".c-quoted");
    return !cut || rectOf(x2).top < cut.getBoundingClientRect().bottom;
  }
  function sameAs(was) {
    const there = found.findIndex(
      (x2) => x2.root === was.root && (x2.n > was.n || x2.n === was.n && x2.at >= was.at)
    );
    if (there >= 0) return there;
    const after = found.findIndex((x2) => was.root.compareDocumentPosition(x2.root) & 4);
    return after >= 0 ? after : found.length - 1;
  }
  const view = () => {
    const b = thread.getBoundingClientRect();
    return { top: b.top, bottom: b.bottom - FADE_PX };
  };
  const under = (r, b) => r.left < b.right && r.right > b.left;
  function seen(r) {
    const v2 = view();
    const b = bar.getBoundingClientRect();
    return r.top >= v2.top && r.bottom <= v2.bottom && !(under(r, b) && r.top < b.bottom);
  }
  function firstSeen() {
    const v2 = view();
    const gone = /* @__PURE__ */ new Map();
    let below = -1;
    for (const [i, x2] of found.entries()) {
      if (!gone.has(x2.part)) gone.set(x2.part, x2.part.getBoundingClientRect().bottom < v2.top);
      if (gone.get(x2.part)) continue;
      const r = rectOf(x2);
      if (r.bottom < v2.top) continue;
      if (seen(r)) return i;
      if (below < 0 && r.top >= v2.top) below = i;
      if (r.top > v2.bottom) break;
    }
    return below < 0 ? found.length - 1 : below;
  }
  function bring() {
    const x2 = found[on2];
    if (!x2) return;
    for (let box = x2.place.startContainer.parentElement; box !== x2.root; box = box.parentElement) {
      if (box.scrollWidth <= box.clientWidth || !/auto|scroll/.test(getComputedStyle(box).overflowX)) continue;
      const r2 = rectOf(x2);
      const b2 = box.getBoundingClientRect();
      if (r2.left < b2.left || r2.right > b2.right) box.scrollLeft += (r2.left + r2.right - b2.left - b2.right) / 2;
    }
    const r = rectOf(x2);
    if (seen(r)) return;
    const v2 = view();
    const b = bar.getBoundingClientRect();
    const middle = ((under(r, b) ? Math.max(v2.top, b.bottom) : v2.top) + v2.bottom) / 2;
    const last = thread.scrollHeight - thread.clientHeight;
    const top = Math.min(Math.max(thread.scrollTop + (r.top + r.bottom) / 2 - middle, 0), last);
    if (Math.abs(top - thread.scrollTop) < 1) return;
    now.stick = false;
    thread.scrollTop = top;
    moved();
  }
  function draw() {
    const cut = side2.state.chats.get(now?.id)?.omitted;
    const none = asked && !found.length;
    const words2 = none ? cut ? t.findNoneShown : t.findNone : `${on2 + 1}/${found.length}`;
    if (count._words !== words2) {
      count._words = words2;
      count.title = none ? words2 : "";
      count.replaceChildren(
        ...none && cut ? [el2("span", { class: "f-find-long" }, words2), el2("span", { class: "f-find-short" }, t.findNone)] : [words2]
      );
    }
    before.disabled = next.disabled = !found.length;
    paintOne();
  }
  function again(fresh = false) {
    clearTimeout(later);
    later = null;
    search2(wordOf(input.value), fresh);
    paintNear();
    draw();
  }
  function typed2() {
    kept.get(now).word = input.value;
    again(true);
    bring();
  }
  function go(by) {
    if (!found.length) return;
    on2 = (on2 + by + found.length) % found.length;
    draw();
    bring();
  }
  function changed(list2) {
    if (thread._of !== now) return follow();
    let soon = false;
    let at2 = false;
    for (const x2 of list2) {
      const part = partOf(x2.target);
      if (!part && !x2.target.matches?.(".c-turns")) continue;
      read2.delete(part);
      at2 ||= holding.has(part) || [...x2.removedNodes].some(holds);
      soon = true;
    }
    if (at2) again();
    else if (soon) later ??= setTimeout(again, GROWS_MS);
  }
  const holds = (x2) => holding.has(x2) || x2.nodeType === 1 && found.some((y2) => x2.contains(y2.part));
  function show() {
    bar.classList.add("on");
    bar.inert = false;
    tellOpen();
    if (typeof MutationObserver !== "function") return;
    watch ??= new MutationObserver(changed);
    watch.observe(thread, { subtree: true, childList: true, characterData: true });
    if (typeof ResizeObserver !== "function") return;
    size ??= new ResizeObserver(() => found.length && paintNear());
    size.observe(thread);
  }
  function hide() {
    bar.classList.remove("on");
    bar.inert = true;
    tellOpen();
    watch?.disconnect();
    size?.disconnect();
    clearTimeout(later);
    later = null;
    found = [];
    on2 = -1;
    holding = /* @__PURE__ */ new Set();
    read2 = /* @__PURE__ */ new WeakMap();
    paint(ALL, [], 1);
    paintOne();
  }
  function follow() {
    const held2 = bar.contains(document.activeElement);
    now = thread._of ?? null;
    back = null;
    hide();
    if (now && kept.get(now)?.open) {
      input.value = kept.get(now).word;
      show();
      again(true);
    } else if (held2) side2.composer.input.focus({ preventScroll: true });
  }
  function open() {
    if (side2.now.open) side2.menus.closePop(true);
    const from = document.activeElement;
    if (now !== thread._of) follow();
    const was = kept.get(now);
    if (!was?.open) {
      back = from;
      kept.set(now, { open: true, word: was?.word ?? "" });
      input.value = was?.word ?? "";
      show();
      again(true);
      bring();
    }
    input.focus({ preventScroll: true });
    input.select();
  }
  function close() {
    const at2 = document.activeElement;
    const held2 = !at2 || at2 === document.body || bar.contains(at2);
    kept.get(now).open = false;
    hide();
    if (!held2) return;
    const there = back?.isConnected && side2.shell.node.contains(back) && !back.closest("[hidden], [inert]");
    (there ? back : side2.composer.input).focus({ preventScroll: true });
    back = null;
  }
  thread.addEventListener("scroll", moved, { passive: true });
  side2.on("tab", () => {
    if (now !== thread._of) follow();
  });
  document.addEventListener(
    "keydown",
    (ev) => {
      if (!side2.now.shown || ev.defaultPrevented || ev.isComposing || ev.keyCode === 229) return;
      const at2 = ev.target;
      if (at2 !== document.body && !side2.shell.node.contains(at2)) return;
      const chord = (MAC ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey) && !ev.altKey && !ev.shiftKey;
      if (chord && ev.key.toLowerCase() === "f" && thread._of) {
        ev.preventDefault();
        ev.stopPropagation();
        if (!ev.repeat) open();
      } else if (ev.key === "Escape" && isOpen()) {
        const opens = at2.getAttribute?.("aria-expanded") === "true" && !at2.classList.contains("f-find-open");
        if (side2.now.open || opens) return;
        ev.preventDefault();
        ev.stopPropagation();
        close();
      }
    },
    true
  );
}

// sidechat/features/keys/index.js
function keys(side2) {
  document.addEventListener(
    "keydown",
    (ev) => {
      if (!side2.now.shown || ev.defaultPrevented || ev.isComposing || ev.keyCode === 229) return;
      const at2 = ev.target;
      if (at2 !== document.body && !side2.shell.node.contains(at2)) return;
      if (!isCloseKey(ev)) return;
      const sub = side2.state.subject();
      if (!sub || side2.now.trouble || sub.tabs.length === 1 && isDraft(sub.on)) return;
      if (side2.now.open || at2.getAttribute?.("aria-expanded") === "true") return;
      ev.preventDefault();
      ev.stopPropagation();
      if (!ev.repeat) side2.places.close(sub.on);
    },
    true
  );
}

// sidechat/features/look/index.js
function look(_side) {
}

// vendor/markdown/markdown.js
var __defProp = Object.defineProperty;
var __export = (target, all2) => {
  for (var name in all2)
    __defProp(target, name, { get: all2[name], enumerable: true });
};
var emptyOptions = {};
function toString(value, options) {
  const settings = options || emptyOptions;
  const includeImageAlt = typeof settings.includeImageAlt === "boolean" ? settings.includeImageAlt : true;
  const includeHtml = typeof settings.includeHtml === "boolean" ? settings.includeHtml : true;
  return one(value, includeImageAlt, includeHtml);
}
function one(value, includeImageAlt, includeHtml) {
  if (node(value)) {
    if ("value" in value) {
      return value.type === "html" && !includeHtml ? "" : value.value;
    }
    if (includeImageAlt && "alt" in value && value.alt) {
      return value.alt;
    }
    if ("children" in value) {
      return all(value.children, includeImageAlt, includeHtml);
    }
  }
  if (Array.isArray(value)) {
    return all(value, includeImageAlt, includeHtml);
  }
  return "";
}
function all(values, includeImageAlt, includeHtml) {
  const result = [];
  let index2 = -1;
  while (++index2 < values.length) {
    result[index2] = one(values[index2], includeImageAlt, includeHtml);
  }
  return result.join("");
}
function node(value) {
  return Boolean(value && typeof value === "object");
}
var characterEntities = {
  AElig: "Æ",
  AMP: "&",
  Aacute: "Á",
  Abreve: "Ă",
  Acirc: "Â",
  Acy: "А",
  Afr: "𝔄",
  Agrave: "À",
  Alpha: "Α",
  Amacr: "Ā",
  And: "⩓",
  Aogon: "Ą",
  Aopf: "𝔸",
  ApplyFunction: "⁡",
  Aring: "Å",
  Ascr: "𝒜",
  Assign: "≔",
  Atilde: "Ã",
  Auml: "Ä",
  Backslash: "∖",
  Barv: "⫧",
  Barwed: "⌆",
  Bcy: "Б",
  Because: "∵",
  Bernoullis: "ℬ",
  Beta: "Β",
  Bfr: "𝔅",
  Bopf: "𝔹",
  Breve: "˘",
  Bscr: "ℬ",
  Bumpeq: "≎",
  CHcy: "Ч",
  COPY: "©",
  Cacute: "Ć",
  Cap: "⋒",
  CapitalDifferentialD: "ⅅ",
  Cayleys: "ℭ",
  Ccaron: "Č",
  Ccedil: "Ç",
  Ccirc: "Ĉ",
  Cconint: "∰",
  Cdot: "Ċ",
  Cedilla: "¸",
  CenterDot: "·",
  Cfr: "ℭ",
  Chi: "Χ",
  CircleDot: "⊙",
  CircleMinus: "⊖",
  CirclePlus: "⊕",
  CircleTimes: "⊗",
  ClockwiseContourIntegral: "∲",
  CloseCurlyDoubleQuote: "”",
  CloseCurlyQuote: "’",
  Colon: "∷",
  Colone: "⩴",
  Congruent: "≡",
  Conint: "∯",
  ContourIntegral: "∮",
  Copf: "ℂ",
  Coproduct: "∐",
  CounterClockwiseContourIntegral: "∳",
  Cross: "⨯",
  Cscr: "𝒞",
  Cup: "⋓",
  CupCap: "≍",
  DD: "ⅅ",
  DDotrahd: "⤑",
  DJcy: "Ђ",
  DScy: "Ѕ",
  DZcy: "Џ",
  Dagger: "‡",
  Darr: "↡",
  Dashv: "⫤",
  Dcaron: "Ď",
  Dcy: "Д",
  Del: "∇",
  Delta: "Δ",
  Dfr: "𝔇",
  DiacriticalAcute: "´",
  DiacriticalDot: "˙",
  DiacriticalDoubleAcute: "˝",
  DiacriticalGrave: "`",
  DiacriticalTilde: "˜",
  Diamond: "⋄",
  DifferentialD: "ⅆ",
  Dopf: "𝔻",
  Dot: "¨",
  DotDot: "⃜",
  DotEqual: "≐",
  DoubleContourIntegral: "∯",
  DoubleDot: "¨",
  DoubleDownArrow: "⇓",
  DoubleLeftArrow: "⇐",
  DoubleLeftRightArrow: "⇔",
  DoubleLeftTee: "⫤",
  DoubleLongLeftArrow: "⟸",
  DoubleLongLeftRightArrow: "⟺",
  DoubleLongRightArrow: "⟹",
  DoubleRightArrow: "⇒",
  DoubleRightTee: "⊨",
  DoubleUpArrow: "⇑",
  DoubleUpDownArrow: "⇕",
  DoubleVerticalBar: "∥",
  DownArrow: "↓",
  DownArrowBar: "⤓",
  DownArrowUpArrow: "⇵",
  DownBreve: "̑",
  DownLeftRightVector: "⥐",
  DownLeftTeeVector: "⥞",
  DownLeftVector: "↽",
  DownLeftVectorBar: "⥖",
  DownRightTeeVector: "⥟",
  DownRightVector: "⇁",
  DownRightVectorBar: "⥗",
  DownTee: "⊤",
  DownTeeArrow: "↧",
  Downarrow: "⇓",
  Dscr: "𝒟",
  Dstrok: "Đ",
  ENG: "Ŋ",
  ETH: "Ð",
  Eacute: "É",
  Ecaron: "Ě",
  Ecirc: "Ê",
  Ecy: "Э",
  Edot: "Ė",
  Efr: "𝔈",
  Egrave: "È",
  Element: "∈",
  Emacr: "Ē",
  EmptySmallSquare: "◻",
  EmptyVerySmallSquare: "▫",
  Eogon: "Ę",
  Eopf: "𝔼",
  Epsilon: "Ε",
  Equal: "⩵",
  EqualTilde: "≂",
  Equilibrium: "⇌",
  Escr: "ℰ",
  Esim: "⩳",
  Eta: "Η",
  Euml: "Ë",
  Exists: "∃",
  ExponentialE: "ⅇ",
  Fcy: "Ф",
  Ffr: "𝔉",
  FilledSmallSquare: "◼",
  FilledVerySmallSquare: "▪",
  Fopf: "𝔽",
  ForAll: "∀",
  Fouriertrf: "ℱ",
  Fscr: "ℱ",
  GJcy: "Ѓ",
  GT: ">",
  Gamma: "Γ",
  Gammad: "Ϝ",
  Gbreve: "Ğ",
  Gcedil: "Ģ",
  Gcirc: "Ĝ",
  Gcy: "Г",
  Gdot: "Ġ",
  Gfr: "𝔊",
  Gg: "⋙",
  Gopf: "𝔾",
  GreaterEqual: "≥",
  GreaterEqualLess: "⋛",
  GreaterFullEqual: "≧",
  GreaterGreater: "⪢",
  GreaterLess: "≷",
  GreaterSlantEqual: "⩾",
  GreaterTilde: "≳",
  Gscr: "𝒢",
  Gt: "≫",
  HARDcy: "Ъ",
  Hacek: "ˇ",
  Hat: "^",
  Hcirc: "Ĥ",
  Hfr: "ℌ",
  HilbertSpace: "ℋ",
  Hopf: "ℍ",
  HorizontalLine: "─",
  Hscr: "ℋ",
  Hstrok: "Ħ",
  HumpDownHump: "≎",
  HumpEqual: "≏",
  IEcy: "Е",
  IJlig: "Ĳ",
  IOcy: "Ё",
  Iacute: "Í",
  Icirc: "Î",
  Icy: "И",
  Idot: "İ",
  Ifr: "ℑ",
  Igrave: "Ì",
  Im: "ℑ",
  Imacr: "Ī",
  ImaginaryI: "ⅈ",
  Implies: "⇒",
  Int: "∬",
  Integral: "∫",
  Intersection: "⋂",
  InvisibleComma: "⁣",
  InvisibleTimes: "⁢",
  Iogon: "Į",
  Iopf: "𝕀",
  Iota: "Ι",
  Iscr: "ℐ",
  Itilde: "Ĩ",
  Iukcy: "І",
  Iuml: "Ï",
  Jcirc: "Ĵ",
  Jcy: "Й",
  Jfr: "𝔍",
  Jopf: "𝕁",
  Jscr: "𝒥",
  Jsercy: "Ј",
  Jukcy: "Є",
  KHcy: "Х",
  KJcy: "Ќ",
  Kappa: "Κ",
  Kcedil: "Ķ",
  Kcy: "К",
  Kfr: "𝔎",
  Kopf: "𝕂",
  Kscr: "𝒦",
  LJcy: "Љ",
  LT: "<",
  Lacute: "Ĺ",
  Lambda: "Λ",
  Lang: "⟪",
  Laplacetrf: "ℒ",
  Larr: "↞",
  Lcaron: "Ľ",
  Lcedil: "Ļ",
  Lcy: "Л",
  LeftAngleBracket: "⟨",
  LeftArrow: "←",
  LeftArrowBar: "⇤",
  LeftArrowRightArrow: "⇆",
  LeftCeiling: "⌈",
  LeftDoubleBracket: "⟦",
  LeftDownTeeVector: "⥡",
  LeftDownVector: "⇃",
  LeftDownVectorBar: "⥙",
  LeftFloor: "⌊",
  LeftRightArrow: "↔",
  LeftRightVector: "⥎",
  LeftTee: "⊣",
  LeftTeeArrow: "↤",
  LeftTeeVector: "⥚",
  LeftTriangle: "⊲",
  LeftTriangleBar: "⧏",
  LeftTriangleEqual: "⊴",
  LeftUpDownVector: "⥑",
  LeftUpTeeVector: "⥠",
  LeftUpVector: "↿",
  LeftUpVectorBar: "⥘",
  LeftVector: "↼",
  LeftVectorBar: "⥒",
  Leftarrow: "⇐",
  Leftrightarrow: "⇔",
  LessEqualGreater: "⋚",
  LessFullEqual: "≦",
  LessGreater: "≶",
  LessLess: "⪡",
  LessSlantEqual: "⩽",
  LessTilde: "≲",
  Lfr: "𝔏",
  Ll: "⋘",
  Lleftarrow: "⇚",
  Lmidot: "Ŀ",
  LongLeftArrow: "⟵",
  LongLeftRightArrow: "⟷",
  LongRightArrow: "⟶",
  Longleftarrow: "⟸",
  Longleftrightarrow: "⟺",
  Longrightarrow: "⟹",
  Lopf: "𝕃",
  LowerLeftArrow: "↙",
  LowerRightArrow: "↘",
  Lscr: "ℒ",
  Lsh: "↰",
  Lstrok: "Ł",
  Lt: "≪",
  Map: "⤅",
  Mcy: "М",
  MediumSpace: " ",
  Mellintrf: "ℳ",
  Mfr: "𝔐",
  MinusPlus: "∓",
  Mopf: "𝕄",
  Mscr: "ℳ",
  Mu: "Μ",
  NJcy: "Њ",
  Nacute: "Ń",
  Ncaron: "Ň",
  Ncedil: "Ņ",
  Ncy: "Н",
  NegativeMediumSpace: "​",
  NegativeThickSpace: "​",
  NegativeThinSpace: "​",
  NegativeVeryThinSpace: "​",
  NestedGreaterGreater: "≫",
  NestedLessLess: "≪",
  NewLine: "\n",
  Nfr: "𝔑",
  NoBreak: "⁠",
  NonBreakingSpace: " ",
  Nopf: "ℕ",
  Not: "⫬",
  NotCongruent: "≢",
  NotCupCap: "≭",
  NotDoubleVerticalBar: "∦",
  NotElement: "∉",
  NotEqual: "≠",
  NotEqualTilde: "≂̸",
  NotExists: "∄",
  NotGreater: "≯",
  NotGreaterEqual: "≱",
  NotGreaterFullEqual: "≧̸",
  NotGreaterGreater: "≫̸",
  NotGreaterLess: "≹",
  NotGreaterSlantEqual: "⩾̸",
  NotGreaterTilde: "≵",
  NotHumpDownHump: "≎̸",
  NotHumpEqual: "≏̸",
  NotLeftTriangle: "⋪",
  NotLeftTriangleBar: "⧏̸",
  NotLeftTriangleEqual: "⋬",
  NotLess: "≮",
  NotLessEqual: "≰",
  NotLessGreater: "≸",
  NotLessLess: "≪̸",
  NotLessSlantEqual: "⩽̸",
  NotLessTilde: "≴",
  NotNestedGreaterGreater: "⪢̸",
  NotNestedLessLess: "⪡̸",
  NotPrecedes: "⊀",
  NotPrecedesEqual: "⪯̸",
  NotPrecedesSlantEqual: "⋠",
  NotReverseElement: "∌",
  NotRightTriangle: "⋫",
  NotRightTriangleBar: "⧐̸",
  NotRightTriangleEqual: "⋭",
  NotSquareSubset: "⊏̸",
  NotSquareSubsetEqual: "⋢",
  NotSquareSuperset: "⊐̸",
  NotSquareSupersetEqual: "⋣",
  NotSubset: "⊂⃒",
  NotSubsetEqual: "⊈",
  NotSucceeds: "⊁",
  NotSucceedsEqual: "⪰̸",
  NotSucceedsSlantEqual: "⋡",
  NotSucceedsTilde: "≿̸",
  NotSuperset: "⊃⃒",
  NotSupersetEqual: "⊉",
  NotTilde: "≁",
  NotTildeEqual: "≄",
  NotTildeFullEqual: "≇",
  NotTildeTilde: "≉",
  NotVerticalBar: "∤",
  Nscr: "𝒩",
  Ntilde: "Ñ",
  Nu: "Ν",
  OElig: "Œ",
  Oacute: "Ó",
  Ocirc: "Ô",
  Ocy: "О",
  Odblac: "Ő",
  Ofr: "𝔒",
  Ograve: "Ò",
  Omacr: "Ō",
  Omega: "Ω",
  Omicron: "Ο",
  Oopf: "𝕆",
  OpenCurlyDoubleQuote: "“",
  OpenCurlyQuote: "‘",
  Or: "⩔",
  Oscr: "𝒪",
  Oslash: "Ø",
  Otilde: "Õ",
  Otimes: "⨷",
  Ouml: "Ö",
  OverBar: "‾",
  OverBrace: "⏞",
  OverBracket: "⎴",
  OverParenthesis: "⏜",
  PartialD: "∂",
  Pcy: "П",
  Pfr: "𝔓",
  Phi: "Φ",
  Pi: "Π",
  PlusMinus: "±",
  Poincareplane: "ℌ",
  Popf: "ℙ",
  Pr: "⪻",
  Precedes: "≺",
  PrecedesEqual: "⪯",
  PrecedesSlantEqual: "≼",
  PrecedesTilde: "≾",
  Prime: "″",
  Product: "∏",
  Proportion: "∷",
  Proportional: "∝",
  Pscr: "𝒫",
  Psi: "Ψ",
  QUOT: '"',
  Qfr: "𝔔",
  Qopf: "ℚ",
  Qscr: "𝒬",
  RBarr: "⤐",
  REG: "®",
  Racute: "Ŕ",
  Rang: "⟫",
  Rarr: "↠",
  Rarrtl: "⤖",
  Rcaron: "Ř",
  Rcedil: "Ŗ",
  Rcy: "Р",
  Re: "ℜ",
  ReverseElement: "∋",
  ReverseEquilibrium: "⇋",
  ReverseUpEquilibrium: "⥯",
  Rfr: "ℜ",
  Rho: "Ρ",
  RightAngleBracket: "⟩",
  RightArrow: "→",
  RightArrowBar: "⇥",
  RightArrowLeftArrow: "⇄",
  RightCeiling: "⌉",
  RightDoubleBracket: "⟧",
  RightDownTeeVector: "⥝",
  RightDownVector: "⇂",
  RightDownVectorBar: "⥕",
  RightFloor: "⌋",
  RightTee: "⊢",
  RightTeeArrow: "↦",
  RightTeeVector: "⥛",
  RightTriangle: "⊳",
  RightTriangleBar: "⧐",
  RightTriangleEqual: "⊵",
  RightUpDownVector: "⥏",
  RightUpTeeVector: "⥜",
  RightUpVector: "↾",
  RightUpVectorBar: "⥔",
  RightVector: "⇀",
  RightVectorBar: "⥓",
  Rightarrow: "⇒",
  Ropf: "ℝ",
  RoundImplies: "⥰",
  Rrightarrow: "⇛",
  Rscr: "ℛ",
  Rsh: "↱",
  RuleDelayed: "⧴",
  SHCHcy: "Щ",
  SHcy: "Ш",
  SOFTcy: "Ь",
  Sacute: "Ś",
  Sc: "⪼",
  Scaron: "Š",
  Scedil: "Ş",
  Scirc: "Ŝ",
  Scy: "С",
  Sfr: "𝔖",
  ShortDownArrow: "↓",
  ShortLeftArrow: "←",
  ShortRightArrow: "→",
  ShortUpArrow: "↑",
  Sigma: "Σ",
  SmallCircle: "∘",
  Sopf: "𝕊",
  Sqrt: "√",
  Square: "□",
  SquareIntersection: "⊓",
  SquareSubset: "⊏",
  SquareSubsetEqual: "⊑",
  SquareSuperset: "⊐",
  SquareSupersetEqual: "⊒",
  SquareUnion: "⊔",
  Sscr: "𝒮",
  Star: "⋆",
  Sub: "⋐",
  Subset: "⋐",
  SubsetEqual: "⊆",
  Succeeds: "≻",
  SucceedsEqual: "⪰",
  SucceedsSlantEqual: "≽",
  SucceedsTilde: "≿",
  SuchThat: "∋",
  Sum: "∑",
  Sup: "⋑",
  Superset: "⊃",
  SupersetEqual: "⊇",
  Supset: "⋑",
  THORN: "Þ",
  TRADE: "™",
  TSHcy: "Ћ",
  TScy: "Ц",
  Tab: "	",
  Tau: "Τ",
  Tcaron: "Ť",
  Tcedil: "Ţ",
  Tcy: "Т",
  Tfr: "𝔗",
  Therefore: "∴",
  Theta: "Θ",
  ThickSpace: "  ",
  ThinSpace: " ",
  Tilde: "∼",
  TildeEqual: "≃",
  TildeFullEqual: "≅",
  TildeTilde: "≈",
  Topf: "𝕋",
  TripleDot: "⃛",
  Tscr: "𝒯",
  Tstrok: "Ŧ",
  Uacute: "Ú",
  Uarr: "↟",
  Uarrocir: "⥉",
  Ubrcy: "Ў",
  Ubreve: "Ŭ",
  Ucirc: "Û",
  Ucy: "У",
  Udblac: "Ű",
  Ufr: "𝔘",
  Ugrave: "Ù",
  Umacr: "Ū",
  UnderBar: "_",
  UnderBrace: "⏟",
  UnderBracket: "⎵",
  UnderParenthesis: "⏝",
  Union: "⋃",
  UnionPlus: "⊎",
  Uogon: "Ų",
  Uopf: "𝕌",
  UpArrow: "↑",
  UpArrowBar: "⤒",
  UpArrowDownArrow: "⇅",
  UpDownArrow: "↕",
  UpEquilibrium: "⥮",
  UpTee: "⊥",
  UpTeeArrow: "↥",
  Uparrow: "⇑",
  Updownarrow: "⇕",
  UpperLeftArrow: "↖",
  UpperRightArrow: "↗",
  Upsi: "ϒ",
  Upsilon: "Υ",
  Uring: "Ů",
  Uscr: "𝒰",
  Utilde: "Ũ",
  Uuml: "Ü",
  VDash: "⊫",
  Vbar: "⫫",
  Vcy: "В",
  Vdash: "⊩",
  Vdashl: "⫦",
  Vee: "⋁",
  Verbar: "‖",
  Vert: "‖",
  VerticalBar: "∣",
  VerticalLine: "|",
  VerticalSeparator: "❘",
  VerticalTilde: "≀",
  VeryThinSpace: " ",
  Vfr: "𝔙",
  Vopf: "𝕍",
  Vscr: "𝒱",
  Vvdash: "⊪",
  Wcirc: "Ŵ",
  Wedge: "⋀",
  Wfr: "𝔚",
  Wopf: "𝕎",
  Wscr: "𝒲",
  Xfr: "𝔛",
  Xi: "Ξ",
  Xopf: "𝕏",
  Xscr: "𝒳",
  YAcy: "Я",
  YIcy: "Ї",
  YUcy: "Ю",
  Yacute: "Ý",
  Ycirc: "Ŷ",
  Ycy: "Ы",
  Yfr: "𝔜",
  Yopf: "𝕐",
  Yscr: "𝒴",
  Yuml: "Ÿ",
  ZHcy: "Ж",
  Zacute: "Ź",
  Zcaron: "Ž",
  Zcy: "З",
  Zdot: "Ż",
  ZeroWidthSpace: "​",
  Zeta: "Ζ",
  Zfr: "ℨ",
  Zopf: "ℤ",
  Zscr: "𝒵",
  aacute: "á",
  abreve: "ă",
  ac: "∾",
  acE: "∾̳",
  acd: "∿",
  acirc: "â",
  acute: "´",
  acy: "а",
  aelig: "æ",
  af: "⁡",
  afr: "𝔞",
  agrave: "à",
  alefsym: "ℵ",
  aleph: "ℵ",
  alpha: "α",
  amacr: "ā",
  amalg: "⨿",
  amp: "&",
  and: "∧",
  andand: "⩕",
  andd: "⩜",
  andslope: "⩘",
  andv: "⩚",
  ang: "∠",
  ange: "⦤",
  angle: "∠",
  angmsd: "∡",
  angmsdaa: "⦨",
  angmsdab: "⦩",
  angmsdac: "⦪",
  angmsdad: "⦫",
  angmsdae: "⦬",
  angmsdaf: "⦭",
  angmsdag: "⦮",
  angmsdah: "⦯",
  angrt: "∟",
  angrtvb: "⊾",
  angrtvbd: "⦝",
  angsph: "∢",
  angst: "Å",
  angzarr: "⍼",
  aogon: "ą",
  aopf: "𝕒",
  ap: "≈",
  apE: "⩰",
  apacir: "⩯",
  ape: "≊",
  apid: "≋",
  apos: "'",
  approx: "≈",
  approxeq: "≊",
  aring: "å",
  ascr: "𝒶",
  ast: "*",
  asymp: "≈",
  asympeq: "≍",
  atilde: "ã",
  auml: "ä",
  awconint: "∳",
  awint: "⨑",
  bNot: "⫭",
  backcong: "≌",
  backepsilon: "϶",
  backprime: "‵",
  backsim: "∽",
  backsimeq: "⋍",
  barvee: "⊽",
  barwed: "⌅",
  barwedge: "⌅",
  bbrk: "⎵",
  bbrktbrk: "⎶",
  bcong: "≌",
  bcy: "б",
  bdquo: "„",
  becaus: "∵",
  because: "∵",
  bemptyv: "⦰",
  bepsi: "϶",
  bernou: "ℬ",
  beta: "β",
  beth: "ℶ",
  between: "≬",
  bfr: "𝔟",
  bigcap: "⋂",
  bigcirc: "◯",
  bigcup: "⋃",
  bigodot: "⨀",
  bigoplus: "⨁",
  bigotimes: "⨂",
  bigsqcup: "⨆",
  bigstar: "★",
  bigtriangledown: "▽",
  bigtriangleup: "△",
  biguplus: "⨄",
  bigvee: "⋁",
  bigwedge: "⋀",
  bkarow: "⤍",
  blacklozenge: "⧫",
  blacksquare: "▪",
  blacktriangle: "▴",
  blacktriangledown: "▾",
  blacktriangleleft: "◂",
  blacktriangleright: "▸",
  blank: "␣",
  blk12: "▒",
  blk14: "░",
  blk34: "▓",
  block: "█",
  bne: "=⃥",
  bnequiv: "≡⃥",
  bnot: "⌐",
  bopf: "𝕓",
  bot: "⊥",
  bottom: "⊥",
  bowtie: "⋈",
  boxDL: "╗",
  boxDR: "╔",
  boxDl: "╖",
  boxDr: "╓",
  boxH: "═",
  boxHD: "╦",
  boxHU: "╩",
  boxHd: "╤",
  boxHu: "╧",
  boxUL: "╝",
  boxUR: "╚",
  boxUl: "╜",
  boxUr: "╙",
  boxV: "║",
  boxVH: "╬",
  boxVL: "╣",
  boxVR: "╠",
  boxVh: "╫",
  boxVl: "╢",
  boxVr: "╟",
  boxbox: "⧉",
  boxdL: "╕",
  boxdR: "╒",
  boxdl: "┐",
  boxdr: "┌",
  boxh: "─",
  boxhD: "╥",
  boxhU: "╨",
  boxhd: "┬",
  boxhu: "┴",
  boxminus: "⊟",
  boxplus: "⊞",
  boxtimes: "⊠",
  boxuL: "╛",
  boxuR: "╘",
  boxul: "┘",
  boxur: "└",
  boxv: "│",
  boxvH: "╪",
  boxvL: "╡",
  boxvR: "╞",
  boxvh: "┼",
  boxvl: "┤",
  boxvr: "├",
  bprime: "‵",
  breve: "˘",
  brvbar: "¦",
  bscr: "𝒷",
  bsemi: "⁏",
  bsim: "∽",
  bsime: "⋍",
  bsol: "\\",
  bsolb: "⧅",
  bsolhsub: "⟈",
  bull: "•",
  bullet: "•",
  bump: "≎",
  bumpE: "⪮",
  bumpe: "≏",
  bumpeq: "≏",
  cacute: "ć",
  cap: "∩",
  capand: "⩄",
  capbrcup: "⩉",
  capcap: "⩋",
  capcup: "⩇",
  capdot: "⩀",
  caps: "∩︀",
  caret: "⁁",
  caron: "ˇ",
  ccaps: "⩍",
  ccaron: "č",
  ccedil: "ç",
  ccirc: "ĉ",
  ccups: "⩌",
  ccupssm: "⩐",
  cdot: "ċ",
  cedil: "¸",
  cemptyv: "⦲",
  cent: "¢",
  centerdot: "·",
  cfr: "𝔠",
  chcy: "ч",
  check: "✓",
  checkmark: "✓",
  chi: "χ",
  cir: "○",
  cirE: "⧃",
  circ: "ˆ",
  circeq: "≗",
  circlearrowleft: "↺",
  circlearrowright: "↻",
  circledR: "®",
  circledS: "Ⓢ",
  circledast: "⊛",
  circledcirc: "⊚",
  circleddash: "⊝",
  cire: "≗",
  cirfnint: "⨐",
  cirmid: "⫯",
  cirscir: "⧂",
  clubs: "♣",
  clubsuit: "♣",
  colon: ":",
  colone: "≔",
  coloneq: "≔",
  comma: ",",
  commat: "@",
  comp: "∁",
  compfn: "∘",
  complement: "∁",
  complexes: "ℂ",
  cong: "≅",
  congdot: "⩭",
  conint: "∮",
  copf: "𝕔",
  coprod: "∐",
  copy: "©",
  copysr: "℗",
  crarr: "↵",
  cross: "✗",
  cscr: "𝒸",
  csub: "⫏",
  csube: "⫑",
  csup: "⫐",
  csupe: "⫒",
  ctdot: "⋯",
  cudarrl: "⤸",
  cudarrr: "⤵",
  cuepr: "⋞",
  cuesc: "⋟",
  cularr: "↶",
  cularrp: "⤽",
  cup: "∪",
  cupbrcap: "⩈",
  cupcap: "⩆",
  cupcup: "⩊",
  cupdot: "⊍",
  cupor: "⩅",
  cups: "∪︀",
  curarr: "↷",
  curarrm: "⤼",
  curlyeqprec: "⋞",
  curlyeqsucc: "⋟",
  curlyvee: "⋎",
  curlywedge: "⋏",
  curren: "¤",
  curvearrowleft: "↶",
  curvearrowright: "↷",
  cuvee: "⋎",
  cuwed: "⋏",
  cwconint: "∲",
  cwint: "∱",
  cylcty: "⌭",
  dArr: "⇓",
  dHar: "⥥",
  dagger: "†",
  daleth: "ℸ",
  darr: "↓",
  dash: "‐",
  dashv: "⊣",
  dbkarow: "⤏",
  dblac: "˝",
  dcaron: "ď",
  dcy: "д",
  dd: "ⅆ",
  ddagger: "‡",
  ddarr: "⇊",
  ddotseq: "⩷",
  deg: "°",
  delta: "δ",
  demptyv: "⦱",
  dfisht: "⥿",
  dfr: "𝔡",
  dharl: "⇃",
  dharr: "⇂",
  diam: "⋄",
  diamond: "⋄",
  diamondsuit: "♦",
  diams: "♦",
  die: "¨",
  digamma: "ϝ",
  disin: "⋲",
  div: "÷",
  divide: "÷",
  divideontimes: "⋇",
  divonx: "⋇",
  djcy: "ђ",
  dlcorn: "⌞",
  dlcrop: "⌍",
  dollar: "$",
  dopf: "𝕕",
  dot: "˙",
  doteq: "≐",
  doteqdot: "≑",
  dotminus: "∸",
  dotplus: "∔",
  dotsquare: "⊡",
  doublebarwedge: "⌆",
  downarrow: "↓",
  downdownarrows: "⇊",
  downharpoonleft: "⇃",
  downharpoonright: "⇂",
  drbkarow: "⤐",
  drcorn: "⌟",
  drcrop: "⌌",
  dscr: "𝒹",
  dscy: "ѕ",
  dsol: "⧶",
  dstrok: "đ",
  dtdot: "⋱",
  dtri: "▿",
  dtrif: "▾",
  duarr: "⇵",
  duhar: "⥯",
  dwangle: "⦦",
  dzcy: "џ",
  dzigrarr: "⟿",
  eDDot: "⩷",
  eDot: "≑",
  eacute: "é",
  easter: "⩮",
  ecaron: "ě",
  ecir: "≖",
  ecirc: "ê",
  ecolon: "≕",
  ecy: "э",
  edot: "ė",
  ee: "ⅇ",
  efDot: "≒",
  efr: "𝔢",
  eg: "⪚",
  egrave: "è",
  egs: "⪖",
  egsdot: "⪘",
  el: "⪙",
  elinters: "⏧",
  ell: "ℓ",
  els: "⪕",
  elsdot: "⪗",
  emacr: "ē",
  empty: "∅",
  emptyset: "∅",
  emptyv: "∅",
  emsp13: " ",
  emsp14: " ",
  emsp: " ",
  eng: "ŋ",
  ensp: " ",
  eogon: "ę",
  eopf: "𝕖",
  epar: "⋕",
  eparsl: "⧣",
  eplus: "⩱",
  epsi: "ε",
  epsilon: "ε",
  epsiv: "ϵ",
  eqcirc: "≖",
  eqcolon: "≕",
  eqsim: "≂",
  eqslantgtr: "⪖",
  eqslantless: "⪕",
  equals: "=",
  equest: "≟",
  equiv: "≡",
  equivDD: "⩸",
  eqvparsl: "⧥",
  erDot: "≓",
  erarr: "⥱",
  escr: "ℯ",
  esdot: "≐",
  esim: "≂",
  eta: "η",
  eth: "ð",
  euml: "ë",
  euro: "€",
  excl: "!",
  exist: "∃",
  expectation: "ℰ",
  exponentiale: "ⅇ",
  fallingdotseq: "≒",
  fcy: "ф",
  female: "♀",
  ffilig: "ﬃ",
  fflig: "ﬀ",
  ffllig: "ﬄ",
  ffr: "𝔣",
  filig: "ﬁ",
  fjlig: "fj",
  flat: "♭",
  fllig: "ﬂ",
  fltns: "▱",
  fnof: "ƒ",
  fopf: "𝕗",
  forall: "∀",
  fork: "⋔",
  forkv: "⫙",
  fpartint: "⨍",
  frac12: "½",
  frac13: "⅓",
  frac14: "¼",
  frac15: "⅕",
  frac16: "⅙",
  frac18: "⅛",
  frac23: "⅔",
  frac25: "⅖",
  frac34: "¾",
  frac35: "⅗",
  frac38: "⅜",
  frac45: "⅘",
  frac56: "⅚",
  frac58: "⅝",
  frac78: "⅞",
  frasl: "⁄",
  frown: "⌢",
  fscr: "𝒻",
  gE: "≧",
  gEl: "⪌",
  gacute: "ǵ",
  gamma: "γ",
  gammad: "ϝ",
  gap: "⪆",
  gbreve: "ğ",
  gcirc: "ĝ",
  gcy: "г",
  gdot: "ġ",
  ge: "≥",
  gel: "⋛",
  geq: "≥",
  geqq: "≧",
  geqslant: "⩾",
  ges: "⩾",
  gescc: "⪩",
  gesdot: "⪀",
  gesdoto: "⪂",
  gesdotol: "⪄",
  gesl: "⋛︀",
  gesles: "⪔",
  gfr: "𝔤",
  gg: "≫",
  ggg: "⋙",
  gimel: "ℷ",
  gjcy: "ѓ",
  gl: "≷",
  glE: "⪒",
  gla: "⪥",
  glj: "⪤",
  gnE: "≩",
  gnap: "⪊",
  gnapprox: "⪊",
  gne: "⪈",
  gneq: "⪈",
  gneqq: "≩",
  gnsim: "⋧",
  gopf: "𝕘",
  grave: "`",
  gscr: "ℊ",
  gsim: "≳",
  gsime: "⪎",
  gsiml: "⪐",
  gt: ">",
  gtcc: "⪧",
  gtcir: "⩺",
  gtdot: "⋗",
  gtlPar: "⦕",
  gtquest: "⩼",
  gtrapprox: "⪆",
  gtrarr: "⥸",
  gtrdot: "⋗",
  gtreqless: "⋛",
  gtreqqless: "⪌",
  gtrless: "≷",
  gtrsim: "≳",
  gvertneqq: "≩︀",
  gvnE: "≩︀",
  hArr: "⇔",
  hairsp: " ",
  half: "½",
  hamilt: "ℋ",
  hardcy: "ъ",
  harr: "↔",
  harrcir: "⥈",
  harrw: "↭",
  hbar: "ℏ",
  hcirc: "ĥ",
  hearts: "♥",
  heartsuit: "♥",
  hellip: "…",
  hercon: "⊹",
  hfr: "𝔥",
  hksearow: "⤥",
  hkswarow: "⤦",
  hoarr: "⇿",
  homtht: "∻",
  hookleftarrow: "↩",
  hookrightarrow: "↪",
  hopf: "𝕙",
  horbar: "―",
  hscr: "𝒽",
  hslash: "ℏ",
  hstrok: "ħ",
  hybull: "⁃",
  hyphen: "‐",
  iacute: "í",
  ic: "⁣",
  icirc: "î",
  icy: "и",
  iecy: "е",
  iexcl: "¡",
  iff: "⇔",
  ifr: "𝔦",
  igrave: "ì",
  ii: "ⅈ",
  iiiint: "⨌",
  iiint: "∭",
  iinfin: "⧜",
  iiota: "℩",
  ijlig: "ĳ",
  imacr: "ī",
  image: "ℑ",
  imagline: "ℐ",
  imagpart: "ℑ",
  imath: "ı",
  imof: "⊷",
  imped: "Ƶ",
  in: "∈",
  incare: "℅",
  infin: "∞",
  infintie: "⧝",
  inodot: "ı",
  int: "∫",
  intcal: "⊺",
  integers: "ℤ",
  intercal: "⊺",
  intlarhk: "⨗",
  intprod: "⨼",
  iocy: "ё",
  iogon: "į",
  iopf: "𝕚",
  iota: "ι",
  iprod: "⨼",
  iquest: "¿",
  iscr: "𝒾",
  isin: "∈",
  isinE: "⋹",
  isindot: "⋵",
  isins: "⋴",
  isinsv: "⋳",
  isinv: "∈",
  it: "⁢",
  itilde: "ĩ",
  iukcy: "і",
  iuml: "ï",
  jcirc: "ĵ",
  jcy: "й",
  jfr: "𝔧",
  jmath: "ȷ",
  jopf: "𝕛",
  jscr: "𝒿",
  jsercy: "ј",
  jukcy: "є",
  kappa: "κ",
  kappav: "ϰ",
  kcedil: "ķ",
  kcy: "к",
  kfr: "𝔨",
  kgreen: "ĸ",
  khcy: "х",
  kjcy: "ќ",
  kopf: "𝕜",
  kscr: "𝓀",
  lAarr: "⇚",
  lArr: "⇐",
  lAtail: "⤛",
  lBarr: "⤎",
  lE: "≦",
  lEg: "⪋",
  lHar: "⥢",
  lacute: "ĺ",
  laemptyv: "⦴",
  lagran: "ℒ",
  lambda: "λ",
  lang: "⟨",
  langd: "⦑",
  langle: "⟨",
  lap: "⪅",
  laquo: "«",
  larr: "←",
  larrb: "⇤",
  larrbfs: "⤟",
  larrfs: "⤝",
  larrhk: "↩",
  larrlp: "↫",
  larrpl: "⤹",
  larrsim: "⥳",
  larrtl: "↢",
  lat: "⪫",
  latail: "⤙",
  late: "⪭",
  lates: "⪭︀",
  lbarr: "⤌",
  lbbrk: "❲",
  lbrace: "{",
  lbrack: "[",
  lbrke: "⦋",
  lbrksld: "⦏",
  lbrkslu: "⦍",
  lcaron: "ľ",
  lcedil: "ļ",
  lceil: "⌈",
  lcub: "{",
  lcy: "л",
  ldca: "⤶",
  ldquo: "“",
  ldquor: "„",
  ldrdhar: "⥧",
  ldrushar: "⥋",
  ldsh: "↲",
  le: "≤",
  leftarrow: "←",
  leftarrowtail: "↢",
  leftharpoondown: "↽",
  leftharpoonup: "↼",
  leftleftarrows: "⇇",
  leftrightarrow: "↔",
  leftrightarrows: "⇆",
  leftrightharpoons: "⇋",
  leftrightsquigarrow: "↭",
  leftthreetimes: "⋋",
  leg: "⋚",
  leq: "≤",
  leqq: "≦",
  leqslant: "⩽",
  les: "⩽",
  lescc: "⪨",
  lesdot: "⩿",
  lesdoto: "⪁",
  lesdotor: "⪃",
  lesg: "⋚︀",
  lesges: "⪓",
  lessapprox: "⪅",
  lessdot: "⋖",
  lesseqgtr: "⋚",
  lesseqqgtr: "⪋",
  lessgtr: "≶",
  lesssim: "≲",
  lfisht: "⥼",
  lfloor: "⌊",
  lfr: "𝔩",
  lg: "≶",
  lgE: "⪑",
  lhard: "↽",
  lharu: "↼",
  lharul: "⥪",
  lhblk: "▄",
  ljcy: "љ",
  ll: "≪",
  llarr: "⇇",
  llcorner: "⌞",
  llhard: "⥫",
  lltri: "◺",
  lmidot: "ŀ",
  lmoust: "⎰",
  lmoustache: "⎰",
  lnE: "≨",
  lnap: "⪉",
  lnapprox: "⪉",
  lne: "⪇",
  lneq: "⪇",
  lneqq: "≨",
  lnsim: "⋦",
  loang: "⟬",
  loarr: "⇽",
  lobrk: "⟦",
  longleftarrow: "⟵",
  longleftrightarrow: "⟷",
  longmapsto: "⟼",
  longrightarrow: "⟶",
  looparrowleft: "↫",
  looparrowright: "↬",
  lopar: "⦅",
  lopf: "𝕝",
  loplus: "⨭",
  lotimes: "⨴",
  lowast: "∗",
  lowbar: "_",
  loz: "◊",
  lozenge: "◊",
  lozf: "⧫",
  lpar: "(",
  lparlt: "⦓",
  lrarr: "⇆",
  lrcorner: "⌟",
  lrhar: "⇋",
  lrhard: "⥭",
  lrm: "‎",
  lrtri: "⊿",
  lsaquo: "‹",
  lscr: "𝓁",
  lsh: "↰",
  lsim: "≲",
  lsime: "⪍",
  lsimg: "⪏",
  lsqb: "[",
  lsquo: "‘",
  lsquor: "‚",
  lstrok: "ł",
  lt: "<",
  ltcc: "⪦",
  ltcir: "⩹",
  ltdot: "⋖",
  lthree: "⋋",
  ltimes: "⋉",
  ltlarr: "⥶",
  ltquest: "⩻",
  ltrPar: "⦖",
  ltri: "◃",
  ltrie: "⊴",
  ltrif: "◂",
  lurdshar: "⥊",
  luruhar: "⥦",
  lvertneqq: "≨︀",
  lvnE: "≨︀",
  mDDot: "∺",
  macr: "¯",
  male: "♂",
  malt: "✠",
  maltese: "✠",
  map: "↦",
  mapsto: "↦",
  mapstodown: "↧",
  mapstoleft: "↤",
  mapstoup: "↥",
  marker: "▮",
  mcomma: "⨩",
  mcy: "м",
  mdash: "—",
  measuredangle: "∡",
  mfr: "𝔪",
  mho: "℧",
  micro: "µ",
  mid: "∣",
  midast: "*",
  midcir: "⫰",
  middot: "·",
  minus: "−",
  minusb: "⊟",
  minusd: "∸",
  minusdu: "⨪",
  mlcp: "⫛",
  mldr: "…",
  mnplus: "∓",
  models: "⊧",
  mopf: "𝕞",
  mp: "∓",
  mscr: "𝓂",
  mstpos: "∾",
  mu: "μ",
  multimap: "⊸",
  mumap: "⊸",
  nGg: "⋙̸",
  nGt: "≫⃒",
  nGtv: "≫̸",
  nLeftarrow: "⇍",
  nLeftrightarrow: "⇎",
  nLl: "⋘̸",
  nLt: "≪⃒",
  nLtv: "≪̸",
  nRightarrow: "⇏",
  nVDash: "⊯",
  nVdash: "⊮",
  nabla: "∇",
  nacute: "ń",
  nang: "∠⃒",
  nap: "≉",
  napE: "⩰̸",
  napid: "≋̸",
  napos: "ŉ",
  napprox: "≉",
  natur: "♮",
  natural: "♮",
  naturals: "ℕ",
  nbsp: " ",
  nbump: "≎̸",
  nbumpe: "≏̸",
  ncap: "⩃",
  ncaron: "ň",
  ncedil: "ņ",
  ncong: "≇",
  ncongdot: "⩭̸",
  ncup: "⩂",
  ncy: "н",
  ndash: "–",
  ne: "≠",
  neArr: "⇗",
  nearhk: "⤤",
  nearr: "↗",
  nearrow: "↗",
  nedot: "≐̸",
  nequiv: "≢",
  nesear: "⤨",
  nesim: "≂̸",
  nexist: "∄",
  nexists: "∄",
  nfr: "𝔫",
  ngE: "≧̸",
  nge: "≱",
  ngeq: "≱",
  ngeqq: "≧̸",
  ngeqslant: "⩾̸",
  nges: "⩾̸",
  ngsim: "≵",
  ngt: "≯",
  ngtr: "≯",
  nhArr: "⇎",
  nharr: "↮",
  nhpar: "⫲",
  ni: "∋",
  nis: "⋼",
  nisd: "⋺",
  niv: "∋",
  njcy: "њ",
  nlArr: "⇍",
  nlE: "≦̸",
  nlarr: "↚",
  nldr: "‥",
  nle: "≰",
  nleftarrow: "↚",
  nleftrightarrow: "↮",
  nleq: "≰",
  nleqq: "≦̸",
  nleqslant: "⩽̸",
  nles: "⩽̸",
  nless: "≮",
  nlsim: "≴",
  nlt: "≮",
  nltri: "⋪",
  nltrie: "⋬",
  nmid: "∤",
  nopf: "𝕟",
  not: "¬",
  notin: "∉",
  notinE: "⋹̸",
  notindot: "⋵̸",
  notinva: "∉",
  notinvb: "⋷",
  notinvc: "⋶",
  notni: "∌",
  notniva: "∌",
  notnivb: "⋾",
  notnivc: "⋽",
  npar: "∦",
  nparallel: "∦",
  nparsl: "⫽⃥",
  npart: "∂̸",
  npolint: "⨔",
  npr: "⊀",
  nprcue: "⋠",
  npre: "⪯̸",
  nprec: "⊀",
  npreceq: "⪯̸",
  nrArr: "⇏",
  nrarr: "↛",
  nrarrc: "⤳̸",
  nrarrw: "↝̸",
  nrightarrow: "↛",
  nrtri: "⋫",
  nrtrie: "⋭",
  nsc: "⊁",
  nsccue: "⋡",
  nsce: "⪰̸",
  nscr: "𝓃",
  nshortmid: "∤",
  nshortparallel: "∦",
  nsim: "≁",
  nsime: "≄",
  nsimeq: "≄",
  nsmid: "∤",
  nspar: "∦",
  nsqsube: "⋢",
  nsqsupe: "⋣",
  nsub: "⊄",
  nsubE: "⫅̸",
  nsube: "⊈",
  nsubset: "⊂⃒",
  nsubseteq: "⊈",
  nsubseteqq: "⫅̸",
  nsucc: "⊁",
  nsucceq: "⪰̸",
  nsup: "⊅",
  nsupE: "⫆̸",
  nsupe: "⊉",
  nsupset: "⊃⃒",
  nsupseteq: "⊉",
  nsupseteqq: "⫆̸",
  ntgl: "≹",
  ntilde: "ñ",
  ntlg: "≸",
  ntriangleleft: "⋪",
  ntrianglelefteq: "⋬",
  ntriangleright: "⋫",
  ntrianglerighteq: "⋭",
  nu: "ν",
  num: "#",
  numero: "№",
  numsp: " ",
  nvDash: "⊭",
  nvHarr: "⤄",
  nvap: "≍⃒",
  nvdash: "⊬",
  nvge: "≥⃒",
  nvgt: ">⃒",
  nvinfin: "⧞",
  nvlArr: "⤂",
  nvle: "≤⃒",
  nvlt: "<⃒",
  nvltrie: "⊴⃒",
  nvrArr: "⤃",
  nvrtrie: "⊵⃒",
  nvsim: "∼⃒",
  nwArr: "⇖",
  nwarhk: "⤣",
  nwarr: "↖",
  nwarrow: "↖",
  nwnear: "⤧",
  oS: "Ⓢ",
  oacute: "ó",
  oast: "⊛",
  ocir: "⊚",
  ocirc: "ô",
  ocy: "о",
  odash: "⊝",
  odblac: "ő",
  odiv: "⨸",
  odot: "⊙",
  odsold: "⦼",
  oelig: "œ",
  ofcir: "⦿",
  ofr: "𝔬",
  ogon: "˛",
  ograve: "ò",
  ogt: "⧁",
  ohbar: "⦵",
  ohm: "Ω",
  oint: "∮",
  olarr: "↺",
  olcir: "⦾",
  olcross: "⦻",
  oline: "‾",
  olt: "⧀",
  omacr: "ō",
  omega: "ω",
  omicron: "ο",
  omid: "⦶",
  ominus: "⊖",
  oopf: "𝕠",
  opar: "⦷",
  operp: "⦹",
  oplus: "⊕",
  or: "∨",
  orarr: "↻",
  ord: "⩝",
  order: "ℴ",
  orderof: "ℴ",
  ordf: "ª",
  ordm: "º",
  origof: "⊶",
  oror: "⩖",
  orslope: "⩗",
  orv: "⩛",
  oscr: "ℴ",
  oslash: "ø",
  osol: "⊘",
  otilde: "õ",
  otimes: "⊗",
  otimesas: "⨶",
  ouml: "ö",
  ovbar: "⌽",
  par: "∥",
  para: "¶",
  parallel: "∥",
  parsim: "⫳",
  parsl: "⫽",
  part: "∂",
  pcy: "п",
  percnt: "%",
  period: ".",
  permil: "‰",
  perp: "⊥",
  pertenk: "‱",
  pfr: "𝔭",
  phi: "φ",
  phiv: "ϕ",
  phmmat: "ℳ",
  phone: "☎",
  pi: "π",
  pitchfork: "⋔",
  piv: "ϖ",
  planck: "ℏ",
  planckh: "ℎ",
  plankv: "ℏ",
  plus: "+",
  plusacir: "⨣",
  plusb: "⊞",
  pluscir: "⨢",
  plusdo: "∔",
  plusdu: "⨥",
  pluse: "⩲",
  plusmn: "±",
  plussim: "⨦",
  plustwo: "⨧",
  pm: "±",
  pointint: "⨕",
  popf: "𝕡",
  pound: "£",
  pr: "≺",
  prE: "⪳",
  prap: "⪷",
  prcue: "≼",
  pre: "⪯",
  prec: "≺",
  precapprox: "⪷",
  preccurlyeq: "≼",
  preceq: "⪯",
  precnapprox: "⪹",
  precneqq: "⪵",
  precnsim: "⋨",
  precsim: "≾",
  prime: "′",
  primes: "ℙ",
  prnE: "⪵",
  prnap: "⪹",
  prnsim: "⋨",
  prod: "∏",
  profalar: "⌮",
  profline: "⌒",
  profsurf: "⌓",
  prop: "∝",
  propto: "∝",
  prsim: "≾",
  prurel: "⊰",
  pscr: "𝓅",
  psi: "ψ",
  puncsp: " ",
  qfr: "𝔮",
  qint: "⨌",
  qopf: "𝕢",
  qprime: "⁗",
  qscr: "𝓆",
  quaternions: "ℍ",
  quatint: "⨖",
  quest: "?",
  questeq: "≟",
  quot: '"',
  rAarr: "⇛",
  rArr: "⇒",
  rAtail: "⤜",
  rBarr: "⤏",
  rHar: "⥤",
  race: "∽̱",
  racute: "ŕ",
  radic: "√",
  raemptyv: "⦳",
  rang: "⟩",
  rangd: "⦒",
  range: "⦥",
  rangle: "⟩",
  raquo: "»",
  rarr: "→",
  rarrap: "⥵",
  rarrb: "⇥",
  rarrbfs: "⤠",
  rarrc: "⤳",
  rarrfs: "⤞",
  rarrhk: "↪",
  rarrlp: "↬",
  rarrpl: "⥅",
  rarrsim: "⥴",
  rarrtl: "↣",
  rarrw: "↝",
  ratail: "⤚",
  ratio: "∶",
  rationals: "ℚ",
  rbarr: "⤍",
  rbbrk: "❳",
  rbrace: "}",
  rbrack: "]",
  rbrke: "⦌",
  rbrksld: "⦎",
  rbrkslu: "⦐",
  rcaron: "ř",
  rcedil: "ŗ",
  rceil: "⌉",
  rcub: "}",
  rcy: "р",
  rdca: "⤷",
  rdldhar: "⥩",
  rdquo: "”",
  rdquor: "”",
  rdsh: "↳",
  real: "ℜ",
  realine: "ℛ",
  realpart: "ℜ",
  reals: "ℝ",
  rect: "▭",
  reg: "®",
  rfisht: "⥽",
  rfloor: "⌋",
  rfr: "𝔯",
  rhard: "⇁",
  rharu: "⇀",
  rharul: "⥬",
  rho: "ρ",
  rhov: "ϱ",
  rightarrow: "→",
  rightarrowtail: "↣",
  rightharpoondown: "⇁",
  rightharpoonup: "⇀",
  rightleftarrows: "⇄",
  rightleftharpoons: "⇌",
  rightrightarrows: "⇉",
  rightsquigarrow: "↝",
  rightthreetimes: "⋌",
  ring: "˚",
  risingdotseq: "≓",
  rlarr: "⇄",
  rlhar: "⇌",
  rlm: "‏",
  rmoust: "⎱",
  rmoustache: "⎱",
  rnmid: "⫮",
  roang: "⟭",
  roarr: "⇾",
  robrk: "⟧",
  ropar: "⦆",
  ropf: "𝕣",
  roplus: "⨮",
  rotimes: "⨵",
  rpar: ")",
  rpargt: "⦔",
  rppolint: "⨒",
  rrarr: "⇉",
  rsaquo: "›",
  rscr: "𝓇",
  rsh: "↱",
  rsqb: "]",
  rsquo: "’",
  rsquor: "’",
  rthree: "⋌",
  rtimes: "⋊",
  rtri: "▹",
  rtrie: "⊵",
  rtrif: "▸",
  rtriltri: "⧎",
  ruluhar: "⥨",
  rx: "℞",
  sacute: "ś",
  sbquo: "‚",
  sc: "≻",
  scE: "⪴",
  scap: "⪸",
  scaron: "š",
  sccue: "≽",
  sce: "⪰",
  scedil: "ş",
  scirc: "ŝ",
  scnE: "⪶",
  scnap: "⪺",
  scnsim: "⋩",
  scpolint: "⨓",
  scsim: "≿",
  scy: "с",
  sdot: "⋅",
  sdotb: "⊡",
  sdote: "⩦",
  seArr: "⇘",
  searhk: "⤥",
  searr: "↘",
  searrow: "↘",
  sect: "§",
  semi: ";",
  seswar: "⤩",
  setminus: "∖",
  setmn: "∖",
  sext: "✶",
  sfr: "𝔰",
  sfrown: "⌢",
  sharp: "♯",
  shchcy: "щ",
  shcy: "ш",
  shortmid: "∣",
  shortparallel: "∥",
  shy: "­",
  sigma: "σ",
  sigmaf: "ς",
  sigmav: "ς",
  sim: "∼",
  simdot: "⩪",
  sime: "≃",
  simeq: "≃",
  simg: "⪞",
  simgE: "⪠",
  siml: "⪝",
  simlE: "⪟",
  simne: "≆",
  simplus: "⨤",
  simrarr: "⥲",
  slarr: "←",
  smallsetminus: "∖",
  smashp: "⨳",
  smeparsl: "⧤",
  smid: "∣",
  smile: "⌣",
  smt: "⪪",
  smte: "⪬",
  smtes: "⪬︀",
  softcy: "ь",
  sol: "/",
  solb: "⧄",
  solbar: "⌿",
  sopf: "𝕤",
  spades: "♠",
  spadesuit: "♠",
  spar: "∥",
  sqcap: "⊓",
  sqcaps: "⊓︀",
  sqcup: "⊔",
  sqcups: "⊔︀",
  sqsub: "⊏",
  sqsube: "⊑",
  sqsubset: "⊏",
  sqsubseteq: "⊑",
  sqsup: "⊐",
  sqsupe: "⊒",
  sqsupset: "⊐",
  sqsupseteq: "⊒",
  squ: "□",
  square: "□",
  squarf: "▪",
  squf: "▪",
  srarr: "→",
  sscr: "𝓈",
  ssetmn: "∖",
  ssmile: "⌣",
  sstarf: "⋆",
  star: "☆",
  starf: "★",
  straightepsilon: "ϵ",
  straightphi: "ϕ",
  strns: "¯",
  sub: "⊂",
  subE: "⫅",
  subdot: "⪽",
  sube: "⊆",
  subedot: "⫃",
  submult: "⫁",
  subnE: "⫋",
  subne: "⊊",
  subplus: "⪿",
  subrarr: "⥹",
  subset: "⊂",
  subseteq: "⊆",
  subseteqq: "⫅",
  subsetneq: "⊊",
  subsetneqq: "⫋",
  subsim: "⫇",
  subsub: "⫕",
  subsup: "⫓",
  succ: "≻",
  succapprox: "⪸",
  succcurlyeq: "≽",
  succeq: "⪰",
  succnapprox: "⪺",
  succneqq: "⪶",
  succnsim: "⋩",
  succsim: "≿",
  sum: "∑",
  sung: "♪",
  sup1: "¹",
  sup2: "²",
  sup3: "³",
  sup: "⊃",
  supE: "⫆",
  supdot: "⪾",
  supdsub: "⫘",
  supe: "⊇",
  supedot: "⫄",
  suphsol: "⟉",
  suphsub: "⫗",
  suplarr: "⥻",
  supmult: "⫂",
  supnE: "⫌",
  supne: "⊋",
  supplus: "⫀",
  supset: "⊃",
  supseteq: "⊇",
  supseteqq: "⫆",
  supsetneq: "⊋",
  supsetneqq: "⫌",
  supsim: "⫈",
  supsub: "⫔",
  supsup: "⫖",
  swArr: "⇙",
  swarhk: "⤦",
  swarr: "↙",
  swarrow: "↙",
  swnwar: "⤪",
  szlig: "ß",
  target: "⌖",
  tau: "τ",
  tbrk: "⎴",
  tcaron: "ť",
  tcedil: "ţ",
  tcy: "т",
  tdot: "⃛",
  telrec: "⌕",
  tfr: "𝔱",
  there4: "∴",
  therefore: "∴",
  theta: "θ",
  thetasym: "ϑ",
  thetav: "ϑ",
  thickapprox: "≈",
  thicksim: "∼",
  thinsp: " ",
  thkap: "≈",
  thksim: "∼",
  thorn: "þ",
  tilde: "˜",
  times: "×",
  timesb: "⊠",
  timesbar: "⨱",
  timesd: "⨰",
  tint: "∭",
  toea: "⤨",
  top: "⊤",
  topbot: "⌶",
  topcir: "⫱",
  topf: "𝕥",
  topfork: "⫚",
  tosa: "⤩",
  tprime: "‴",
  trade: "™",
  triangle: "▵",
  triangledown: "▿",
  triangleleft: "◃",
  trianglelefteq: "⊴",
  triangleq: "≜",
  triangleright: "▹",
  trianglerighteq: "⊵",
  tridot: "◬",
  trie: "≜",
  triminus: "⨺",
  triplus: "⨹",
  trisb: "⧍",
  tritime: "⨻",
  trpezium: "⏢",
  tscr: "𝓉",
  tscy: "ц",
  tshcy: "ћ",
  tstrok: "ŧ",
  twixt: "≬",
  twoheadleftarrow: "↞",
  twoheadrightarrow: "↠",
  uArr: "⇑",
  uHar: "⥣",
  uacute: "ú",
  uarr: "↑",
  ubrcy: "ў",
  ubreve: "ŭ",
  ucirc: "û",
  ucy: "у",
  udarr: "⇅",
  udblac: "ű",
  udhar: "⥮",
  ufisht: "⥾",
  ufr: "𝔲",
  ugrave: "ù",
  uharl: "↿",
  uharr: "↾",
  uhblk: "▀",
  ulcorn: "⌜",
  ulcorner: "⌜",
  ulcrop: "⌏",
  ultri: "◸",
  umacr: "ū",
  uml: "¨",
  uogon: "ų",
  uopf: "𝕦",
  uparrow: "↑",
  updownarrow: "↕",
  upharpoonleft: "↿",
  upharpoonright: "↾",
  uplus: "⊎",
  upsi: "υ",
  upsih: "ϒ",
  upsilon: "υ",
  upuparrows: "⇈",
  urcorn: "⌝",
  urcorner: "⌝",
  urcrop: "⌎",
  uring: "ů",
  urtri: "◹",
  uscr: "𝓊",
  utdot: "⋰",
  utilde: "ũ",
  utri: "▵",
  utrif: "▴",
  uuarr: "⇈",
  uuml: "ü",
  uwangle: "⦧",
  vArr: "⇕",
  vBar: "⫨",
  vBarv: "⫩",
  vDash: "⊨",
  vangrt: "⦜",
  varepsilon: "ϵ",
  varkappa: "ϰ",
  varnothing: "∅",
  varphi: "ϕ",
  varpi: "ϖ",
  varpropto: "∝",
  varr: "↕",
  varrho: "ϱ",
  varsigma: "ς",
  varsubsetneq: "⊊︀",
  varsubsetneqq: "⫋︀",
  varsupsetneq: "⊋︀",
  varsupsetneqq: "⫌︀",
  vartheta: "ϑ",
  vartriangleleft: "⊲",
  vartriangleright: "⊳",
  vcy: "в",
  vdash: "⊢",
  vee: "∨",
  veebar: "⊻",
  veeeq: "≚",
  vellip: "⋮",
  verbar: "|",
  vert: "|",
  vfr: "𝔳",
  vltri: "⊲",
  vnsub: "⊂⃒",
  vnsup: "⊃⃒",
  vopf: "𝕧",
  vprop: "∝",
  vrtri: "⊳",
  vscr: "𝓋",
  vsubnE: "⫋︀",
  vsubne: "⊊︀",
  vsupnE: "⫌︀",
  vsupne: "⊋︀",
  vzigzag: "⦚",
  wcirc: "ŵ",
  wedbar: "⩟",
  wedge: "∧",
  wedgeq: "≙",
  weierp: "℘",
  wfr: "𝔴",
  wopf: "𝕨",
  wp: "℘",
  wr: "≀",
  wreath: "≀",
  wscr: "𝓌",
  xcap: "⋂",
  xcirc: "◯",
  xcup: "⋃",
  xdtri: "▽",
  xfr: "𝔵",
  xhArr: "⟺",
  xharr: "⟷",
  xi: "ξ",
  xlArr: "⟸",
  xlarr: "⟵",
  xmap: "⟼",
  xnis: "⋻",
  xodot: "⨀",
  xopf: "𝕩",
  xoplus: "⨁",
  xotime: "⨂",
  xrArr: "⟹",
  xrarr: "⟶",
  xscr: "𝓍",
  xsqcup: "⨆",
  xuplus: "⨄",
  xutri: "△",
  xvee: "⋁",
  xwedge: "⋀",
  yacute: "ý",
  yacy: "я",
  ycirc: "ŷ",
  ycy: "ы",
  yen: "¥",
  yfr: "𝔶",
  yicy: "ї",
  yopf: "𝕪",
  yscr: "𝓎",
  yucy: "ю",
  yuml: "ÿ",
  zacute: "ź",
  zcaron: "ž",
  zcy: "з",
  zdot: "ż",
  zeetrf: "ℨ",
  zeta: "ζ",
  zfr: "𝔷",
  zhcy: "ж",
  zigrarr: "⇝",
  zopf: "𝕫",
  zscr: "𝓏",
  zwj: "‍",
  zwnj: "‌"
};
var own = {}.hasOwnProperty;
function decodeNamedCharacterReference(value) {
  return own.call(characterEntities, value) ? characterEntities[value] : false;
}
function splice(list2, start2, remove, items) {
  const end = list2.length;
  let chunkStart = 0;
  let parameters;
  if (start2 < 0) {
    start2 = -start2 > end ? 0 : end + start2;
  } else {
    start2 = start2 > end ? end : start2;
  }
  remove = remove > 0 ? remove : 0;
  if (items.length < 1e4) {
    parameters = Array.from(items);
    parameters.unshift(start2, remove);
    list2.splice(...parameters);
  } else {
    if (remove) list2.splice(start2, remove);
    while (chunkStart < items.length) {
      parameters = items.slice(chunkStart, chunkStart + 1e4);
      parameters.unshift(start2, 0);
      list2.splice(...parameters);
      chunkStart += 1e4;
      start2 += 1e4;
    }
  }
}
function push(list2, items) {
  if (list2.length > 0) {
    splice(list2, list2.length, 0, items);
    return list2;
  }
  return items;
}
var hasOwnProperty = {}.hasOwnProperty;
function combineExtensions(extensions) {
  const all2 = {};
  let index2 = -1;
  while (++index2 < extensions.length) {
    syntaxExtension(all2, extensions[index2]);
  }
  return all2;
}
function syntaxExtension(all2, extension2) {
  let hook;
  for (hook in extension2) {
    const maybe = hasOwnProperty.call(all2, hook) ? all2[hook] : void 0;
    const left = maybe || (all2[hook] = {});
    const right = extension2[hook];
    let code2;
    if (right) {
      for (code2 in right) {
        if (!hasOwnProperty.call(left, code2)) left[code2] = [];
        const value = right[code2];
        constructs(
          // @ts-expect-error Looks like a list.
          left[code2],
          Array.isArray(value) ? value : value ? [value] : []
        );
      }
    }
  }
}
function constructs(existing, list2) {
  let index2 = -1;
  const before = [];
  while (++index2 < list2.length) {
    ;
    (list2[index2].add === "after" ? existing : before).push(list2[index2]);
  }
  splice(existing, 0, 0, before);
}
function decodeNumericCharacterReference(value, base) {
  const code2 = Number.parseInt(value, base);
  if (
    // C0 except for HT, LF, FF, CR, space.
    code2 < 9 || code2 === 11 || code2 > 13 && code2 < 32 || // Control character (DEL) of C0, and C1 controls.
    code2 > 126 && code2 < 160 || // Lone high surrogates and low surrogates.
    code2 > 55295 && code2 < 57344 || // Noncharacters.
    code2 > 64975 && code2 < 65008 || /* eslint-disable no-bitwise */
    (code2 & 65535) === 65535 || (code2 & 65535) === 65534 || /* eslint-enable no-bitwise */
    // Out of range
    code2 > 1114111
  ) {
    return "�";
  }
  return String.fromCodePoint(code2);
}
function normalizeIdentifier(value) {
  return value.replace(/[\t\n\r ]+/g, " ").replace(/^ | $/g, "").toLowerCase().toUpperCase();
}
var asciiAlpha = regexCheck(/[A-Za-z]/);
var asciiAlphanumeric = regexCheck(/[\dA-Za-z]/);
var asciiAtext = regexCheck(/[#-'*+\--9=?A-Z^-~]/);
function asciiControl(code2) {
  return (
    // Special whitespace codes (which have negative values), C0 and Control
    // character DEL
    code2 !== null && (code2 < 32 || code2 === 127)
  );
}
var asciiDigit = regexCheck(/\d/);
var asciiHexDigit = regexCheck(/[\dA-Fa-f]/);
var asciiPunctuation = regexCheck(/[!-/:-@[-`{-~]/);
function markdownLineEnding(code2) {
  return code2 !== null && code2 < -2;
}
function markdownLineEndingOrSpace(code2) {
  return code2 !== null && (code2 < 0 || code2 === 32);
}
function markdownSpace(code2) {
  return code2 === -2 || code2 === -1 || code2 === 32;
}
var unicodePunctuation = regexCheck(new RegExp("\\p{P}|\\p{S}", "u"));
var unicodeWhitespace = regexCheck(/\s/);
function regexCheck(regex) {
  return check;
  function check(code2) {
    return code2 !== null && code2 > -1 && regex.test(String.fromCharCode(code2));
  }
}
function factorySpace(effects, ok3, type, max) {
  const limit = max ? max - 1 : Infinity;
  let size = 0;
  return start2;
  function start2(code2) {
    if (markdownSpace(code2)) {
      effects.enter(type);
      return prefix(code2);
    }
    return ok3(code2);
  }
  function prefix(code2) {
    if (markdownSpace(code2) && size++ < limit) {
      effects.consume(code2);
      return prefix;
    }
    effects.exit(type);
    return ok3(code2);
  }
}
function factorySpaceMinMax(effects, ok3, nok, type, min, max) {
  let size = 0;
  return start2;
  function start2(code2) {
    if (max > 0 && markdownSpace(code2)) {
      effects.enter(type);
      return prefix(code2);
    }
    return after(code2);
  }
  function prefix(code2) {
    if (markdownSpace(code2) && size < max) {
      effects.consume(code2);
      size++;
      return prefix;
    }
    effects.exit(type);
    return after(code2);
  }
  function after(code2) {
    return size >= min ? ok3(code2) : nok(code2);
  }
}
var content = {
  tokenize: initializeContent
};
function initializeContent(effects) {
  const contentStart = effects.attempt(this.parser.constructs.contentInitial, afterContentStartConstruct, paragraphInitial);
  let previous3;
  return contentStart;
  function afterContentStartConstruct(code2) {
    if (code2 === null) {
      effects.consume(code2);
      return;
    }
    effects.enter("lineEnding");
    effects.consume(code2);
    effects.exit("lineEnding");
    return factorySpace(effects, contentStart, "linePrefix");
  }
  function paragraphInitial(code2) {
    effects.enter("paragraph");
    return lineStart(code2);
  }
  function lineStart(code2) {
    const token = effects.enter("chunkText", {
      contentType: "text",
      previous: previous3
    });
    if (previous3) {
      previous3.next = token;
    }
    previous3 = token;
    return data(code2);
  }
  function data(code2) {
    if (code2 === null) {
      effects.exit("chunkText");
      effects.exit("paragraph");
      effects.consume(code2);
      return;
    }
    if (markdownLineEnding(code2)) {
      effects.consume(code2);
      effects.exit("chunkText");
      return lineStart;
    }
    effects.consume(code2);
    return data;
  }
}
var EditMap = class {
  /**
   * Create a new edit map.
   *
   * @returns
   *   New instance.
   */
  constructor() {
    this.index = /* @__PURE__ */ new Map();
    this.map = [];
  }
  /**
   * Create an edit: a remove and/or add at a certain place.
   *
   * @param {number} index
   *   Index at which to apply the edit.
   * @param {number} remove
   *   Count of items to remove at the index.
   * @param {Array<Event>} add
   *   Items to add at the index.
   * @returns {undefined}
   *   Nothing.
   */
  add(index2, remove, add) {
    addImplementation(this, index2, remove, add, false);
  }
  /**
   * Create an edit: but insert `add` before existing additions, instead of
   * after them.
   *
   * @param {number} index
   *   Index at which to apply the edit.
   * @param {number} remove
   *   Count of items to remove at the index.
   * @param {Array<Event>} add
   *   Items to add at the index.
   * @returns {undefined}
   *   Nothing.
   */
  addBefore(index2, remove, add) {
    addImplementation(this, index2, remove, add, true);
  }
  /**
   * Done, change the events.
   *
   * @param {Array<Event>} events
   *   List of events to apply the edits to.
   * @returns {undefined}
   *   Nothing.
   */
  consume(events) {
    this.map.sort(function(a, b) {
      return a[0] - b[0];
    });
    if (this.map.length === 0) {
      return;
    }
    let index2 = this.map.length;
    const vecs = [];
    while (index2 > 0) {
      index2 -= 1;
      vecs.push(events.slice(this.map[index2][0] + this.map[index2][1]), this.map[index2][2]);
      events.length = this.map[index2][0];
    }
    vecs.push(events.slice());
    events.length = 0;
    let slice = vecs.pop();
    while (slice) {
      for (const element of slice) {
        events.push(element);
      }
      slice = vecs.pop();
    }
    this.map.length = 0;
    this.index.clear();
  }
};
function addImplementation(editMap, at2, remove, add, before) {
  if (remove === 0 && add.length === 0) {
    return;
  }
  const existing = editMap.index.get(at2);
  if (existing) {
    existing[1] += remove;
    if (before) {
      add.push(...existing[2]);
      existing[2] = add;
    } else {
      existing[2].push(...add);
    }
    return;
  }
  const change = [at2, remove, add];
  editMap.map.push(change);
  editMap.index.set(at2, change);
}
var document2 = {
  tokenize: initializeDocument
};
var containerConstruct = {
  tokenize: tokenizeContainer
};
function initializeDocument(effects) {
  const self = this;
  const stack = [];
  let continued = 0;
  let childFlow;
  let childToken;
  let lineStartOffset;
  return start2;
  function start2(code2) {
    if (continued < stack.length) {
      const item = stack[continued];
      self.containerState = item[1];
      return effects.attempt(item[0].continuation, documentContinue, checkNewContainers)(code2);
    }
    return checkNewContainers(code2);
  }
  function documentContinue(code2) {
    continued++;
    if (self.containerState._closeFlow) {
      self.containerState._closeFlow = void 0;
      if (childFlow) {
        closeFlow();
      }
      const indexBeforeExits = self.events.length;
      let indexBeforeFlow = indexBeforeExits;
      let point3;
      while (indexBeforeFlow--) {
        if (self.events[indexBeforeFlow][0] === "exit" && self.events[indexBeforeFlow][1].type === "chunkFlow") {
          point3 = self.events[indexBeforeFlow][1].end;
          break;
        }
      }
      exitContainers(continued);
      let index2 = indexBeforeExits;
      while (index2 < self.events.length) {
        self.events[index2][1].end = {
          ...point3
        };
        index2++;
      }
      const editMap = new EditMap();
      editMap.add(indexBeforeFlow + 1, 0, self.events.slice(indexBeforeExits));
      editMap.add(indexBeforeExits, index2 - indexBeforeExits, []);
      editMap.consume(self.events);
      return checkNewContainers(code2);
    }
    return start2(code2);
  }
  function checkNewContainers(code2) {
    if (continued === stack.length) {
      if (!childFlow) {
        return documentContinued(code2);
      }
      if (childFlow.currentConstruct && childFlow.currentConstruct.concrete) {
        return flowStart(code2);
      }
      self.interrupt = Boolean(childFlow.currentConstruct && !childFlow._gfmTableDynamicInterruptHack);
    }
    self.containerState = {};
    return effects.check(containerConstruct, thereIsANewContainer, thereIsNoNewContainer)(code2);
  }
  function thereIsANewContainer(code2) {
    if (childFlow) {
      closeFlow();
    }
    exitContainers(continued);
    return documentContinued(code2);
  }
  function thereIsNoNewContainer(code2) {
    self.parser.lazy[self.now().line] = continued !== stack.length;
    lineStartOffset = self.now().offset;
    return flowStart(code2);
  }
  function documentContinued(code2) {
    self.containerState = {};
    return effects.attempt(containerConstruct, containerContinue, flowStart)(code2);
  }
  function containerContinue(code2) {
    continued++;
    stack.push([self.currentConstruct, self.containerState]);
    return documentContinued(code2);
  }
  function flowStart(code2) {
    if (code2 === null) {
      if (childFlow) {
        closeFlow();
      }
      exitContainers(0);
      effects.consume(code2);
      return;
    }
    childFlow = childFlow || self.parser.flow(self.now());
    effects.enter("chunkFlow", {
      _tokenizer: childFlow,
      contentType: "flow",
      previous: childToken
    });
    return flowContinue(code2);
  }
  function flowContinue(code2) {
    if (code2 === null) {
      writeToChild(effects.exit("chunkFlow"), true);
      exitContainers(0);
      effects.consume(code2);
      return;
    }
    if (markdownLineEnding(code2)) {
      effects.consume(code2);
      writeToChild(effects.exit("chunkFlow"));
      continued = 0;
      self.interrupt = void 0;
      return start2;
    }
    effects.consume(code2);
    return flowContinue;
  }
  function writeToChild(token, endOfFile) {
    const stream = self.sliceStream(token);
    if (endOfFile) {
      stream.push(null);
    }
    token.previous = childToken;
    if (childToken) {
      childToken.next = token;
    }
    childToken = token;
    childFlow.defineSkip(token.start);
    childFlow.write(stream);
    if (self.parser.lazy[token.start.line]) {
      let index2 = childFlow.events.length;
      while (index2--) {
        if (
          // The token starts before the line ending…
          childFlow.events[index2][1].start.offset < lineStartOffset && // …and either is not ended yet…
          (!childFlow.events[index2][1].end || // …or ends after it.
          childFlow.events[index2][1].end.offset > lineStartOffset)
        ) {
          return;
        }
      }
      const indexBeforeExits = self.events.length;
      let indexBeforeFlow = indexBeforeExits;
      let seen;
      let point3;
      while (indexBeforeFlow--) {
        if (self.events[indexBeforeFlow][0] === "exit" && self.events[indexBeforeFlow][1].type === "chunkFlow") {
          if (seen) {
            point3 = self.events[indexBeforeFlow][1].end;
            break;
          }
          seen = true;
        }
      }
      exitContainers(continued);
      index2 = indexBeforeExits;
      while (index2 < self.events.length) {
        self.events[index2][1].end = {
          ...point3
        };
        index2++;
      }
      const editMap = new EditMap();
      editMap.add(indexBeforeFlow + 1, 0, self.events.slice(indexBeforeExits));
      editMap.add(indexBeforeExits, index2 - indexBeforeExits, []);
      editMap.consume(self.events);
    }
  }
  function exitContainers(size) {
    let index2 = stack.length;
    while (index2-- > size) {
      const entry = stack[index2];
      self.containerState = entry[1];
      entry[0].exit.call(self, effects);
    }
    stack.length = size;
  }
  function closeFlow() {
    childFlow.write([null]);
    childToken = void 0;
    childFlow = void 0;
    self.containerState._closeFlow = void 0;
  }
}
function tokenizeContainer(effects, ok3, nok) {
  return factorySpace(effects, effects.attempt(this.parser.constructs.document, ok3, nok), "linePrefix", this.parser.constructs.disable.null.includes("codeIndented") ? void 0 : 4);
}
function classifyCharacter(code2) {
  if (code2 === null || markdownLineEndingOrSpace(code2) || unicodeWhitespace(code2)) {
    return 1;
  }
  if (unicodePunctuation(code2)) {
    return 2;
  }
}
function resolveAll(constructs2, events, context) {
  const called = [];
  let index2 = -1;
  while (++index2 < constructs2.length) {
    const resolve = constructs2[index2].resolveAll;
    if (resolve && !called.includes(resolve)) {
      events = resolve(events, context);
      called.push(resolve);
    }
  }
  return events;
}
var attention = {
  name: "attention",
  resolveAll: resolveAllAttention,
  tokenize: tokenizeAttention
};
function resolveAllAttention(events, context) {
  let index2 = -1;
  let nextEvents;
  while (++index2 < events.length) {
    if (events[index2][0] === "enter" && events[index2][1].type === "attentionSequence" && events[index2][1]._close) {
      let open = index2;
      while (open--) {
        if (events[open][0] === "exit" && events[open][1].type === "attentionSequence" && events[open][1]._open && // If the markers are the same:
        context.sliceSerialize(events[open][1]).charCodeAt(0) === context.sliceSerialize(events[index2][1]).charCodeAt(0)) {
          if ((events[open][1]._close || events[index2][1]._open) && (events[index2][1].end.offset - events[index2][1].start.offset) % 3 && !((events[open][1].end.offset - events[open][1].start.offset + events[index2][1].end.offset - events[index2][1].start.offset) % 3)) {
            continue;
          }
          const use = events[open][1].end.offset - events[open][1].start.offset > 1 && events[index2][1].end.offset - events[index2][1].start.offset > 1 ? 2 : 1;
          const start2 = {
            ...events[open][1].end
          };
          const end = {
            ...events[index2][1].start
          };
          movePoint(start2, -use);
          movePoint(end, use);
          const openingSequence = {
            type: use > 1 ? "strongSequence" : "emphasisSequence",
            start: start2,
            end: {
              ...events[open][1].end
            }
          };
          const closingSequence = {
            type: use > 1 ? "strongSequence" : "emphasisSequence",
            start: {
              ...events[index2][1].start
            },
            end
          };
          const text4 = {
            type: use > 1 ? "strongText" : "emphasisText",
            start: {
              ...events[open][1].end
            },
            end: {
              ...events[index2][1].start
            }
          };
          const group = {
            type: use > 1 ? "strong" : "emphasis",
            start: {
              ...openingSequence.start
            },
            end: {
              ...closingSequence.end
            }
          };
          events[open][1].end = {
            ...openingSequence.start
          };
          events[index2][1].start = {
            ...closingSequence.end
          };
          nextEvents = [];
          if (events[open][1].end.offset - events[open][1].start.offset) {
            nextEvents = push(nextEvents, [["enter", events[open][1], context], ["exit", events[open][1], context]]);
          }
          nextEvents = push(nextEvents, [["enter", group, context], ["enter", openingSequence, context], ["exit", openingSequence, context], ["enter", text4, context]]);
          nextEvents = push(nextEvents, resolveAll(context.parser.constructs.insideSpan.null, events.slice(open + 1, index2), context));
          nextEvents = push(nextEvents, [["exit", text4, context], ["enter", closingSequence, context], ["exit", closingSequence, context], ["exit", group, context]]);
          let offset = 0;
          if (events[index2][1].end.offset - events[index2][1].start.offset) {
            offset = 2;
            nextEvents = push(nextEvents, [["enter", events[index2][1], context], ["exit", events[index2][1], context]]);
          }
          splice(events, open - 1, index2 - open + 3, nextEvents);
          index2 = open + nextEvents.length - offset - 2;
          break;
        }
      }
    }
  }
  index2 = -1;
  while (++index2 < events.length) {
    if (events[index2][1].type === "attentionSequence") {
      events[index2][1].type = "data";
    }
  }
  return events;
}
function tokenizeAttention(effects, ok3) {
  const attentionMarkers2 = this.parser.constructs.attentionMarkers.null;
  const previous3 = this.previous;
  const before = classifyCharacter(previous3);
  let marker;
  return start2;
  function start2(code2) {
    marker = code2;
    effects.enter("attentionSequence");
    return inside(code2);
  }
  function inside(code2) {
    if (code2 === marker) {
      effects.consume(code2);
      return inside;
    }
    const token = effects.exit("attentionSequence");
    const after = classifyCharacter(code2);
    const open = !after || after === 2 && before || attentionMarkers2.includes(code2) && code2 !== 42 && code2 !== 95;
    const close = !before || before === 2 && after || attentionMarkers2.includes(previous3) && previous3 !== 42 && previous3 !== 95;
    token._open = Boolean(marker === 42 ? open : open && (before || !close));
    token._close = Boolean(marker === 42 ? close : close && (after || !open));
    return ok3(code2);
  }
}
function movePoint(point3, offset) {
  point3.column += offset;
  point3.offset += offset;
  point3._bufferIndex += offset;
}
var autolink = {
  name: "autolink",
  tokenize: tokenizeAutolink
};
function tokenizeAutolink(effects, ok3, nok) {
  let size = 0;
  return start2;
  function start2(code2) {
    effects.enter("autolink");
    effects.enter("autolinkMarker");
    effects.consume(code2);
    effects.exit("autolinkMarker");
    effects.enter("autolinkProtocol");
    return open;
  }
  function open(code2) {
    if (asciiAlpha(code2)) {
      effects.consume(code2);
      return schemeOrEmailAtext;
    }
    if (code2 === 64) {
      return nok(code2);
    }
    return emailAtext(code2);
  }
  function schemeOrEmailAtext(code2) {
    if (code2 === 43 || code2 === 45 || code2 === 46 || asciiAlphanumeric(code2)) {
      size = 1;
      return schemeInsideOrEmailAtext(code2);
    }
    return emailAtext(code2);
  }
  function schemeInsideOrEmailAtext(code2) {
    if (code2 === 58) {
      effects.consume(code2);
      size = 0;
      return urlInside;
    }
    if ((code2 === 43 || code2 === 45 || code2 === 46 || asciiAlphanumeric(code2)) && size++ < 32) {
      effects.consume(code2);
      return schemeInsideOrEmailAtext;
    }
    size = 0;
    return emailAtext(code2);
  }
  function urlInside(code2) {
    if (code2 === 62) {
      effects.exit("autolinkProtocol");
      effects.enter("autolinkMarker");
      effects.consume(code2);
      effects.exit("autolinkMarker");
      effects.exit("autolink");
      return ok3;
    }
    if (code2 === null || code2 === 32 || code2 === 60 || asciiControl(code2)) {
      return nok(code2);
    }
    effects.consume(code2);
    return urlInside;
  }
  function emailAtext(code2) {
    if (code2 === 64) {
      effects.consume(code2);
      return emailAtSignOrDot;
    }
    if (asciiAtext(code2)) {
      effects.consume(code2);
      return emailAtext;
    }
    return nok(code2);
  }
  function emailAtSignOrDot(code2) {
    return asciiAlphanumeric(code2) ? emailLabel(code2) : nok(code2);
  }
  function emailLabel(code2) {
    if (code2 === 46) {
      effects.consume(code2);
      size = 0;
      return emailAtSignOrDot;
    }
    if (code2 === 62) {
      effects.exit("autolinkProtocol").type = "autolinkEmail";
      effects.enter("autolinkMarker");
      effects.consume(code2);
      effects.exit("autolinkMarker");
      effects.exit("autolink");
      return ok3;
    }
    return emailValue(code2);
  }
  function emailValue(code2) {
    if ((code2 === 45 || asciiAlphanumeric(code2)) && size++ < 63) {
      const next = code2 === 45 ? emailValue : emailLabel;
      effects.consume(code2);
      return next;
    }
    return nok(code2);
  }
}
var blankLine = {
  partial: true,
  tokenize: tokenizeBlankLine
};
function tokenizeBlankLine(effects, ok3, nok) {
  return start2;
  function start2(code2) {
    return markdownSpace(code2) ? factorySpace(effects, after, "linePrefix")(code2) : after(code2);
  }
  function after(code2) {
    return code2 === null || markdownLineEnding(code2) ? ok3(code2) : nok(code2);
  }
}
var blockQuote = {
  continuation: {
    tokenize: tokenizeBlockQuoteContinuation
  },
  exit,
  name: "blockQuote",
  tokenize: tokenizeBlockQuoteStart
};
function tokenizeBlockQuoteStart(effects, ok3, nok) {
  const self = this;
  return start2;
  function start2(code2) {
    if (code2 === 62) {
      const state2 = self.containerState;
      if (!state2.open) {
        effects.enter("blockQuote", {
          _container: true
        });
        state2.open = true;
      }
      effects.enter("blockQuotePrefix");
      effects.enter("blockQuoteMarker");
      effects.consume(code2);
      effects.exit("blockQuoteMarker");
      return after;
    }
    return nok(code2);
  }
  function after(code2) {
    if (markdownSpace(code2)) {
      effects.enter("blockQuotePrefixWhitespace");
      effects.consume(code2);
      effects.exit("blockQuotePrefixWhitespace");
      effects.exit("blockQuotePrefix");
      return ok3;
    }
    effects.exit("blockQuotePrefix");
    return ok3(code2);
  }
}
function tokenizeBlockQuoteContinuation(effects, ok3, nok) {
  const self = this;
  return contStart;
  function contStart(code2) {
    if (markdownSpace(code2)) {
      return factorySpace(effects, contBefore, "linePrefix", self.parser.constructs.disable.null.includes("codeIndented") ? void 0 : 4)(code2);
    }
    return contBefore(code2);
  }
  function contBefore(code2) {
    return effects.attempt(blockQuote, ok3, nok)(code2);
  }
}
function exit(effects) {
  effects.exit("blockQuote");
}
var characterEscape = {
  name: "characterEscape",
  tokenize: tokenizeCharacterEscape
};
function tokenizeCharacterEscape(effects, ok3, nok) {
  return start2;
  function start2(code2) {
    effects.enter("characterEscape");
    effects.enter("escapeMarker");
    effects.consume(code2);
    effects.exit("escapeMarker");
    return inside;
  }
  function inside(code2) {
    if (asciiPunctuation(code2)) {
      effects.enter("characterEscapeValue");
      effects.consume(code2);
      effects.exit("characterEscapeValue");
      effects.exit("characterEscape");
      return ok3;
    }
    return nok(code2);
  }
}
var characterReference = {
  name: "characterReference",
  tokenize: tokenizeCharacterReference
};
function tokenizeCharacterReference(effects, ok3, nok) {
  const self = this;
  let size = 0;
  let max;
  let test;
  return start2;
  function start2(code2) {
    effects.enter("characterReference");
    effects.enter("characterReferenceMarker");
    effects.consume(code2);
    effects.exit("characterReferenceMarker");
    return open;
  }
  function open(code2) {
    if (code2 === 35) {
      effects.enter("characterReferenceMarkerNumeric");
      effects.consume(code2);
      effects.exit("characterReferenceMarkerNumeric");
      return numeric;
    }
    effects.enter("characterReferenceValue");
    max = 31;
    test = asciiAlphanumeric;
    return value(code2);
  }
  function numeric(code2) {
    if (code2 === 88 || code2 === 120) {
      effects.enter("characterReferenceMarkerHexadecimal");
      effects.consume(code2);
      effects.exit("characterReferenceMarkerHexadecimal");
      effects.enter("characterReferenceValue");
      max = 6;
      test = asciiHexDigit;
      return value;
    }
    effects.enter("characterReferenceValue");
    max = 7;
    test = asciiDigit;
    return value(code2);
  }
  function value(code2) {
    if (code2 === 59 && size) {
      const token = effects.exit("characterReferenceValue");
      if (test === asciiAlphanumeric && !decodeNamedCharacterReference(self.sliceSerialize(token))) {
        return nok(code2);
      }
      effects.enter("characterReferenceMarker");
      effects.consume(code2);
      effects.exit("characterReferenceMarker");
      effects.exit("characterReference");
      return ok3;
    }
    if (test(code2) && size++ < max) {
      effects.consume(code2);
      return value;
    }
    return nok(code2);
  }
}
var nonLazyContinuation = {
  partial: true,
  tokenize: tokenizeNonLazyContinuation
};
function tokenizeNonLazyContinuation(effects, ok3, nok) {
  const self = this;
  return start2;
  function start2(code2) {
    if (code2 === null) {
      return nok(code2);
    }
    effects.enter("lineEnding");
    effects.consume(code2);
    effects.exit("lineEnding");
    return after;
  }
  function after(code2) {
    return self.parser.lazy[self.now().line] ? nok(code2) : ok3(code2);
  }
}
var codeFenced = {
  concrete: true,
  name: "codeFenced",
  tokenize: tokenizeCodeFenced
};
function tokenizeCodeFenced(effects, ok3, nok) {
  const self = this;
  const closeStart = {
    partial: true,
    tokenize: tokenizeCloseStart
  };
  let initialPrefix = 0;
  let sizeOpen = 0;
  let marker;
  return start2;
  function start2(code2) {
    return beforeSequenceOpen(code2);
  }
  function beforeSequenceOpen(code2) {
    const tail = self.events[self.events.length - 1];
    initialPrefix = tail && tail[1].type === "linePrefix" ? tail[2].sliceSerialize(tail[1], true).length : 0;
    marker = code2;
    effects.enter("codeFenced");
    effects.enter("codeFencedFence");
    effects.enter("codeFencedFenceSequence");
    return sequenceOpen(code2);
  }
  function sequenceOpen(code2) {
    if (code2 === marker) {
      sizeOpen++;
      effects.consume(code2);
      return sequenceOpen;
    }
    if (sizeOpen < 3) {
      return nok(code2);
    }
    effects.exit("codeFencedFenceSequence");
    return markdownSpace(code2) ? factorySpace(effects, infoBefore, "whitespace")(code2) : infoBefore(code2);
  }
  function infoBefore(code2) {
    if (code2 === null || markdownLineEnding(code2)) {
      effects.exit("codeFencedFence");
      return self.interrupt ? ok3(code2) : effects.check(nonLazyContinuation, atNonLazyBreak, after)(code2);
    }
    effects.enter("codeFencedFenceInfo");
    effects.enter("chunkString", {
      contentType: "string"
    });
    return info(code2);
  }
  function info(code2) {
    if (code2 === null || markdownLineEnding(code2)) {
      effects.exit("chunkString");
      effects.exit("codeFencedFenceInfo");
      return infoBefore(code2);
    }
    if (markdownSpace(code2)) {
      effects.exit("chunkString");
      effects.exit("codeFencedFenceInfo");
      return factorySpace(effects, metaBefore, "whitespace")(code2);
    }
    if (code2 === 96 && code2 === marker) {
      return nok(code2);
    }
    effects.consume(code2);
    return info;
  }
  function metaBefore(code2) {
    if (code2 === null || markdownLineEnding(code2)) {
      return infoBefore(code2);
    }
    effects.enter("codeFencedFenceMeta");
    effects.enter("chunkString", {
      contentType: "string"
    });
    return meta(code2);
  }
  function meta(code2) {
    if (code2 === null || markdownLineEnding(code2)) {
      effects.exit("chunkString");
      effects.exit("codeFencedFenceMeta");
      return infoBefore(code2);
    }
    if (code2 === 96 && code2 === marker) {
      return nok(code2);
    }
    effects.consume(code2);
    return meta;
  }
  function atNonLazyBreak(code2) {
    return effects.attempt(closeStart, after, contentBefore)(code2);
  }
  function contentBefore(code2) {
    effects.enter("lineEnding");
    effects.consume(code2);
    effects.exit("lineEnding");
    return contentStart;
  }
  function contentStart(code2) {
    return initialPrefix > 0 && markdownSpace(code2) ? factorySpace(effects, beforeContentChunk, "linePrefix", initialPrefix + 1)(code2) : beforeContentChunk(code2);
  }
  function beforeContentChunk(code2) {
    if (code2 === null || markdownLineEnding(code2)) {
      return effects.check(nonLazyContinuation, atNonLazyBreak, after)(code2);
    }
    effects.enter("codeFlowValue");
    return contentChunk(code2);
  }
  function contentChunk(code2) {
    if (code2 === null || markdownLineEnding(code2)) {
      effects.exit("codeFlowValue");
      return beforeContentChunk(code2);
    }
    effects.consume(code2);
    return contentChunk;
  }
  function after(code2) {
    effects.exit("codeFenced");
    return ok3(code2);
  }
  function tokenizeCloseStart(effects2, ok4, nok2) {
    let size = 0;
    return startBefore;
    function startBefore(code2) {
      effects2.enter("lineEnding");
      effects2.consume(code2);
      effects2.exit("lineEnding");
      return start22;
    }
    function start22(code2) {
      effects2.enter("codeFencedFence");
      return markdownSpace(code2) ? factorySpace(effects2, beforeSequenceClose, "linePrefix", self.parser.constructs.disable.null.includes("codeIndented") ? void 0 : 4)(code2) : beforeSequenceClose(code2);
    }
    function beforeSequenceClose(code2) {
      if (code2 === marker) {
        effects2.enter("codeFencedFenceSequence");
        return sequenceClose(code2);
      }
      return nok2(code2);
    }
    function sequenceClose(code2) {
      if (code2 === marker) {
        size++;
        effects2.consume(code2);
        return sequenceClose;
      }
      if (size >= sizeOpen) {
        effects2.exit("codeFencedFenceSequence");
        return markdownSpace(code2) ? factorySpace(effects2, sequenceCloseAfter, "whitespace")(code2) : sequenceCloseAfter(code2);
      }
      return nok2(code2);
    }
    function sequenceCloseAfter(code2) {
      if (code2 === null || markdownLineEnding(code2)) {
        effects2.exit("codeFencedFence");
        return ok4(code2);
      }
      return nok2(code2);
    }
  }
}
var codeIndented = {
  name: "codeIndented",
  tokenize: tokenizeCodeIndented
};
var furtherStart = {
  partial: true,
  tokenize: tokenizeFurtherStart
};
function tokenizeCodeIndented(effects, ok3, nok) {
  return start2;
  function start2(code2) {
    effects.enter("codeIndented");
    return factorySpaceMinMax(effects, atBreak, nok, "linePrefix", 4, 4)(code2);
  }
  function atBreak(code2) {
    if (code2 === null) {
      return after(code2);
    }
    if (markdownLineEnding(code2)) {
      return effects.attempt(furtherStart, atBreak, after)(code2);
    }
    effects.enter("codeFlowValue");
    return inside(code2);
  }
  function inside(code2) {
    if (code2 === null || markdownLineEnding(code2)) {
      effects.exit("codeFlowValue");
      return atBreak(code2);
    }
    effects.consume(code2);
    return inside;
  }
  function after(code2) {
    effects.exit("codeIndented");
    return ok3(code2);
  }
}
function tokenizeFurtherStart(effects, ok3, nok) {
  const self = this;
  return furtherStart2;
  function furtherStart2(code2) {
    if (self.parser.lazy[self.now().line]) {
      return nok(code2);
    }
    if (markdownLineEnding(code2)) {
      effects.enter("lineEnding");
      effects.consume(code2);
      effects.exit("lineEnding");
      return furtherStart2;
    }
    return factorySpaceMinMax(effects, ok3, onNotEnoughPrefix, "linePrefix", 4, 4)(code2);
  }
  function onNotEnoughPrefix(code2) {
    return markdownLineEnding(code2) ? furtherStart2(code2) : nok(code2);
  }
}
var codeText = {
  name: "codeText",
  previous,
  resolve: resolveCodeText,
  tokenize: tokenizeCodeText
};
function resolveCodeText(events) {
  let tailExitIndex = events.length - 4;
  let headEnterIndex = 3;
  let index2;
  let enter;
  if ((events[headEnterIndex][1].type === "lineEnding" || events[headEnterIndex][1].type === "space") && (events[tailExitIndex][1].type === "lineEnding" || events[tailExitIndex][1].type === "space")) {
    index2 = headEnterIndex;
    while (++index2 < tailExitIndex) {
      if (events[index2][1].type === "codeTextData") {
        events[headEnterIndex][1].type = "codeTextPadding";
        events[tailExitIndex][1].type = "codeTextPadding";
        headEnterIndex += 2;
        tailExitIndex -= 2;
        break;
      }
    }
  }
  index2 = headEnterIndex - 1;
  tailExitIndex++;
  while (++index2 <= tailExitIndex) {
    if (enter === void 0) {
      if (index2 !== tailExitIndex && events[index2][1].type !== "lineEnding") {
        enter = index2;
      }
    } else if (index2 === tailExitIndex || events[index2][1].type === "lineEnding") {
      events[enter][1].type = "codeTextData";
      if (index2 !== enter + 2) {
        events[enter][1].end = events[index2 - 1][1].end;
        events.splice(enter + 2, index2 - enter - 2);
        tailExitIndex -= index2 - enter - 2;
        index2 = enter + 2;
      }
      enter = void 0;
    }
  }
  return events;
}
function previous(code2) {
  return code2 !== 96 || this.events[this.events.length - 1][1].type === "characterEscape";
}
function tokenizeCodeText(effects, ok3, nok) {
  const self = this;
  let sizeOpen = 0;
  let size;
  let token;
  return start2;
  function start2(code2) {
    effects.enter("codeText");
    effects.enter("codeTextSequence");
    return sequenceOpen(code2);
  }
  function sequenceOpen(code2) {
    if (code2 === 96) {
      effects.consume(code2);
      sizeOpen++;
      return sequenceOpen;
    }
    effects.exit("codeTextSequence");
    return between(code2);
  }
  function between(code2) {
    if (code2 === null) {
      return nok(code2);
    }
    if (code2 === 32) {
      effects.enter("space");
      effects.consume(code2);
      effects.exit("space");
      return between;
    }
    if (code2 === 96) {
      token = effects.enter("codeTextSequence");
      size = 0;
      return sequenceClose(code2);
    }
    if (markdownLineEnding(code2)) {
      effects.enter("lineEnding");
      effects.consume(code2);
      effects.exit("lineEnding");
      return between;
    }
    effects.enter("codeTextData");
    return data(code2);
  }
  function data(code2) {
    if (code2 === null || code2 === 32 || code2 === 96 || markdownLineEnding(code2)) {
      effects.exit("codeTextData");
      return between(code2);
    }
    effects.consume(code2);
    return data;
  }
  function sequenceClose(code2) {
    if (code2 === 96) {
      effects.consume(code2);
      size++;
      return sequenceClose;
    }
    if (size === sizeOpen) {
      effects.exit("codeTextSequence");
      effects.exit("codeText");
      return ok3(code2);
    }
    token.type = "codeTextData";
    return data(code2);
  }
}
var SpliceBuffer = class {
  /**
   * @param {ReadonlyArray<T> | null | undefined} [initial]
   *   Initial items (optional).
   * @returns
   *   Splice buffer.
   */
  constructor(initial) {
    this.left = initial ? [...initial] : [];
    this.right = [];
  }
  /**
   * Array access;
   * does not move the cursor.
   *
   * @param {number} index
   *   Index.
   * @return {T}
   *   Item.
   */
  get(index2) {
    if (index2 < 0 || index2 >= this.left.length + this.right.length) {
      throw new RangeError("Cannot access index `" + index2 + "` in a splice buffer of size `" + (this.left.length + this.right.length) + "`");
    }
    if (index2 < this.left.length) return this.left[index2];
    return this.right[this.right.length - index2 + this.left.length - 1];
  }
  /**
   * The length of the splice buffer, one greater than the largest index in the
   * array.
   */
  get length() {
    return this.left.length + this.right.length;
  }
  /**
   * Remove and return `list[0]`;
   * moves the cursor to `0`.
   *
   * @returns {T | undefined}
   *   Item, optional.
   */
  shift() {
    this.setCursor(0);
    return this.right.pop();
  }
  /**
   * Slice the buffer to get an array;
   * does not move the cursor.
   *
   * @param {number} start
   *   Start.
   * @param {number | null | undefined} [end]
   *   End (optional).
   * @returns {Array<T>}
   *   Array of items.
   */
  slice(start2, end) {
    const stop = end === null || end === void 0 ? Number.POSITIVE_INFINITY : end;
    if (stop < this.left.length) {
      return this.left.slice(start2, stop);
    }
    if (start2 > this.left.length) {
      return this.right.slice(this.right.length - stop + this.left.length, this.right.length - start2 + this.left.length).reverse();
    }
    return this.left.slice(start2).concat(this.right.slice(this.right.length - stop + this.left.length).reverse());
  }
  /**
   * Mimics the behavior of Array.prototype.splice() except for the change of
   * interface necessary to avoid segfaults when patching in very large arrays.
   *
   * This operation moves cursor is moved to `start` and results in the cursor
   * placed after any inserted items.
   *
   * @param {number} start
   *   Start;
   *   zero-based index at which to start changing the array;
   *   negative numbers count backwards from the end of the array and values
   *   that are out-of bounds are clamped to the appropriate end of the array.
   * @param {number | null | undefined} [deleteCount=0]
   *   Delete count (default: `0`);
   *   maximum number of elements to delete, starting from start.
   * @param {Array<T> | null | undefined} [items=[]]
   *   Items to include in place of the deleted items (default: `[]`).
   * @return {Array<T>}
   *   Any removed items.
   */
  splice(start2, deleteCount, items) {
    const count = deleteCount || 0;
    this.setCursor(Math.trunc(start2));
    const removed = this.right.splice(this.right.length - count, Number.POSITIVE_INFINITY);
    if (items) chunkedPush(this.left, items);
    return removed.reverse();
  }
  /**
   * Remove and return the highest-numbered item in the array, so
   * `list[list.length - 1]`;
   * Moves the cursor to `length`.
   *
   * @returns {T | undefined}
   *   Item, optional.
   */
  pop() {
    this.setCursor(Number.POSITIVE_INFINITY);
    return this.left.pop();
  }
  /**
   * Inserts a single item to the high-numbered side of the array;
   * moves the cursor to `length`.
   *
   * @param {T} item
   *   Item.
   * @returns {undefined}
   *   Nothing.
   */
  push(item) {
    this.setCursor(Number.POSITIVE_INFINITY);
    this.left.push(item);
  }
  /**
   * Inserts many items to the high-numbered side of the array.
   * Moves the cursor to `length`.
   *
   * @param {Array<T>} items
   *   Items.
   * @returns {undefined}
   *   Nothing.
   */
  pushMany(items) {
    this.setCursor(Number.POSITIVE_INFINITY);
    chunkedPush(this.left, items);
  }
  /**
   * Inserts a single item to the low-numbered side of the array;
   * Moves the cursor to `0`.
   *
   * @param {T} item
   *   Item.
   * @returns {undefined}
   *   Nothing.
   */
  unshift(item) {
    this.setCursor(0);
    this.right.push(item);
  }
  /**
   * Inserts many items to the low-numbered side of the array;
   * moves the cursor to `0`.
   *
   * @param {Array<T>} items
   *   Items.
   * @returns {undefined}
   *   Nothing.
   */
  unshiftMany(items) {
    this.setCursor(0);
    chunkedPush(this.right, items.reverse());
  }
  /**
   * Move the cursor to a specific position in the array. Requires
   * time proportional to the distance moved.
   *
   * If `n < 0`, the cursor will end up at the beginning.
   * If `n > length`, the cursor will end up at the end.
   *
   * @param {number} n
   *   Position.
   * @return {undefined}
   *   Nothing.
   */
  setCursor(n) {
    if (n === this.left.length || n > this.left.length && this.right.length === 0 || n < 0 && this.left.length === 0) return;
    if (n < this.left.length) {
      const removed = this.left.splice(n, Number.POSITIVE_INFINITY);
      chunkedPush(this.right, removed.reverse());
    } else {
      const removed = this.right.splice(this.left.length + this.right.length - n, Number.POSITIVE_INFINITY);
      chunkedPush(this.left, removed.reverse());
    }
  }
};
function chunkedPush(list2, right) {
  let chunkStart = 0;
  if (right.length < 1e4) {
    list2.push(...right);
  } else {
    while (chunkStart < right.length) {
      list2.push(...right.slice(chunkStart, chunkStart + 1e4));
      chunkStart += 1e4;
    }
  }
}
function subtokenize(eventsArray) {
  const jumps = {};
  let index2 = -1;
  let event;
  let lineIndex;
  let otherIndex;
  let otherEvent;
  let parameters;
  let subevents;
  let more;
  const events = new SpliceBuffer(eventsArray);
  while (++index2 < events.length) {
    while (index2 in jumps) {
      index2 = jumps[index2];
    }
    event = events.get(index2);
    if (index2 && event[1].type === "chunkFlow" && events.get(index2 - 1)[1].type === "listItemPrefix") {
      subevents = event[1]._tokenizer.events;
      otherIndex = 0;
      if (otherIndex < subevents.length && subevents[otherIndex][1].type === "lineEndingBlank") {
        otherIndex += 2;
      }
      if (otherIndex < subevents.length && subevents[otherIndex][1].type === "content") {
        while (++otherIndex < subevents.length) {
          if (subevents[otherIndex][1].type === "content") {
            break;
          }
          if (subevents[otherIndex][1].type === "chunkText") {
            subevents[otherIndex][1]._isInFirstContentOfListItem = true;
            otherIndex++;
          }
        }
      }
    }
    if (event[0] === "enter") {
      if (event[1].contentType) {
        Object.assign(jumps, subcontent(events, index2));
        index2 = jumps[index2];
        more = true;
      }
    } else if (event[1]._container) {
      otherIndex = index2;
      lineIndex = void 0;
      while (otherIndex--) {
        otherEvent = events.get(otherIndex);
        if (otherEvent[1].type === "lineEnding" || otherEvent[1].type === "lineEndingBlank") {
          if (otherEvent[0] === "enter") {
            if (lineIndex) {
              events.get(lineIndex)[1].type = "lineEndingBlank";
            }
            otherEvent[1].type = "lineEnding";
            lineIndex = otherIndex;
          }
        } else if (otherEvent[1].type === "linePrefix" || otherEvent[1].type === "listItemIndent") {
        } else {
          break;
        }
      }
      if (lineIndex) {
        event[1].end = {
          ...events.get(lineIndex)[1].start
        };
        parameters = events.slice(lineIndex, index2);
        parameters.unshift(event);
        events.splice(lineIndex, index2 - lineIndex + 1, parameters);
      }
    }
  }
  splice(eventsArray, 0, Number.POSITIVE_INFINITY, events.slice(0));
  return !more;
}
function subcontent(events, eventIndex) {
  const token = events.get(eventIndex)[1];
  const context = events.get(eventIndex)[2];
  let startPosition = eventIndex - 1;
  const startPositions = [];
  let tokenizer = token._tokenizer;
  if (!tokenizer) {
    tokenizer = context.parser[token.contentType](token.start);
    if (token._contentTypeTextTrailing) {
      tokenizer._contentTypeTextTrailing = true;
    }
  }
  const childEvents = tokenizer.events;
  const jumps = [];
  const gaps = {};
  let stream;
  let previous3;
  let index2 = -1;
  let current = token;
  let adjust = 0;
  let start2 = 0;
  const breaks = [start2];
  while (current) {
    while (events.get(++startPosition)[1] !== current) {
    }
    startPositions.push(startPosition);
    if (!current._tokenizer) {
      stream = context.sliceStream(current);
      if (!current.next) {
        stream.push(null);
      }
      if (previous3) {
        tokenizer.defineSkip(current.start);
      }
      if (current._isInFirstContentOfListItem) {
        tokenizer._gfmTasklistFirstContentOfListItem = true;
      }
      tokenizer.write(stream);
      if (current._isInFirstContentOfListItem) {
        tokenizer._gfmTasklistFirstContentOfListItem = void 0;
      }
    }
    previous3 = current;
    current = current.next;
  }
  current = token;
  while (++index2 < childEvents.length) {
    if (
      // Find a void token that includes a break.
      childEvents[index2][0] === "exit" && childEvents[index2 - 1][0] === "enter" && childEvents[index2][1].type === childEvents[index2 - 1][1].type && childEvents[index2][1].start.line !== childEvents[index2][1].end.line
    ) {
      start2 = index2 + 1;
      breaks.push(start2);
      current._tokenizer = void 0;
      current.previous = void 0;
      current = current.next;
    }
  }
  tokenizer.events = [];
  if (current) {
    current._tokenizer = void 0;
    current.previous = void 0;
  } else {
    breaks.pop();
  }
  index2 = breaks.length;
  while (index2--) {
    const slice = childEvents.slice(breaks[index2], breaks[index2 + 1]);
    const start22 = startPositions.pop();
    jumps.push([start22, start22 + slice.length - 1]);
    events.splice(start22, 2, slice);
  }
  jumps.reverse();
  index2 = -1;
  while (++index2 < jumps.length) {
    gaps[adjust + jumps[index2][0]] = adjust + jumps[index2][1];
    adjust += jumps[index2][1] - jumps[index2][0] - 1;
  }
  return gaps;
}
var content2 = {
  resolve: resolveContent,
  tokenize: tokenizeContent
};
var continuationConstruct = {
  partial: true,
  tokenize: tokenizeContinuation
};
function resolveContent(events) {
  subtokenize(events);
  return events;
}
function tokenizeContent(effects, ok3) {
  let previous3;
  return chunkStart;
  function chunkStart(code2) {
    effects.enter("content");
    previous3 = effects.enter("chunkContent", {
      contentType: "content"
    });
    return chunkInside(code2);
  }
  function chunkInside(code2) {
    if (code2 === null) {
      return contentEnd(code2);
    }
    if (markdownLineEnding(code2)) {
      return effects.check(continuationConstruct, contentContinue, contentEnd)(code2);
    }
    effects.consume(code2);
    return chunkInside;
  }
  function contentEnd(code2) {
    effects.exit("chunkContent");
    effects.exit("content");
    return ok3(code2);
  }
  function contentContinue(code2) {
    effects.consume(code2);
    effects.exit("chunkContent");
    previous3.next = effects.enter("chunkContent", {
      contentType: "content",
      previous: previous3
    });
    previous3 = previous3.next;
    return chunkInside;
  }
}
function tokenizeContinuation(effects, ok3, nok) {
  const self = this;
  return startLookahead;
  function startLookahead(code2) {
    effects.exit("chunkContent");
    effects.enter("lineEnding");
    effects.consume(code2);
    effects.exit("lineEnding");
    return factorySpace(effects, prefixed, "linePrefix");
  }
  function prefixed(code2) {
    if (code2 === null || markdownLineEnding(code2)) {
      return nok(code2);
    }
    const tail = self.events[self.events.length - 1];
    if (!self.parser.constructs.disable.null.includes("codeIndented") && tail && tail[1].type === "linePrefix" && tail[2].sliceSerialize(tail[1], true).length >= 4) {
      return ok3(code2);
    }
    return effects.interrupt(self.parser.constructs.flow, nok, ok3)(code2);
  }
}
function factoryDestination(effects, ok3, nok, type, literalType, literalMarkerType, rawType, stringType, max) {
  const limit = max || Number.POSITIVE_INFINITY;
  let balance = 0;
  return start2;
  function start2(code2) {
    if (code2 === 60) {
      effects.enter(type);
      effects.enter(literalType);
      effects.enter(literalMarkerType);
      effects.consume(code2);
      effects.exit(literalMarkerType);
      return enclosedBefore;
    }
    if (code2 === null || code2 === 32 || code2 === 41 || asciiControl(code2)) {
      return nok(code2);
    }
    effects.enter(type);
    effects.enter(rawType);
    effects.enter(stringType);
    effects.enter("chunkString", {
      contentType: "string"
    });
    return raw(code2);
  }
  function enclosedBefore(code2) {
    if (code2 === 62) {
      effects.enter(literalMarkerType);
      effects.consume(code2);
      effects.exit(literalMarkerType);
      effects.exit(literalType);
      effects.exit(type);
      return ok3;
    }
    effects.enter(stringType);
    effects.enter("chunkString", {
      contentType: "string"
    });
    return enclosed(code2);
  }
  function enclosed(code2) {
    if (code2 === 62) {
      effects.exit("chunkString");
      effects.exit(stringType);
      return enclosedBefore(code2);
    }
    if (code2 === null || code2 === 60 || markdownLineEnding(code2)) {
      return nok(code2);
    }
    effects.consume(code2);
    return code2 === 92 ? enclosedEscape : enclosed;
  }
  function enclosedEscape(code2) {
    if (code2 === 60 || code2 === 62 || code2 === 92) {
      effects.consume(code2);
      return enclosed;
    }
    return enclosed(code2);
  }
  function raw(code2) {
    if (!balance && (code2 === null || code2 === 41 || markdownLineEndingOrSpace(code2))) {
      effects.exit("chunkString");
      effects.exit(stringType);
      effects.exit(rawType);
      effects.exit(type);
      return ok3(code2);
    }
    if (balance < limit && code2 === 40) {
      effects.consume(code2);
      balance++;
      return raw;
    }
    if (code2 === 41) {
      effects.consume(code2);
      balance--;
      return raw;
    }
    if (code2 === null || code2 === 32 || code2 === 40 || asciiControl(code2)) {
      return nok(code2);
    }
    effects.consume(code2);
    return code2 === 92 ? rawEscape : raw;
  }
  function rawEscape(code2) {
    if (code2 === 40 || code2 === 41 || code2 === 92) {
      effects.consume(code2);
      return raw;
    }
    return raw(code2);
  }
}
function factoryLabel(effects, ok3, nok, type, markerType, stringType) {
  const self = this;
  let size = 0;
  let seen;
  return start2;
  function start2(code2) {
    effects.enter(type);
    effects.enter(markerType);
    effects.consume(code2);
    effects.exit(markerType);
    effects.enter(stringType);
    return atBreak;
  }
  function atBreak(code2) {
    if (size > 999 || code2 === null || code2 === 91 || code2 === 93 && !seen || // To do: remove in the future once we’ve switched from
    // `micromark-extension-footnote` to `micromark-extension-gfm-footnote`,
    // which doesn’t need this.
    // Hidden footnotes hook.
    /* c8 ignore next 3 */
    code2 === 94 && !size && "_hiddenFootnoteSupport" in self.parser.constructs) {
      return nok(code2);
    }
    if (code2 === 93) {
      effects.exit(stringType);
      effects.enter(markerType);
      effects.consume(code2);
      effects.exit(markerType);
      effects.exit(type);
      return ok3;
    }
    if (markdownLineEnding(code2)) {
      effects.enter("lineEnding");
      effects.consume(code2);
      effects.exit("lineEnding");
      return atBreak;
    }
    effects.enter("chunkString", {
      contentType: "string"
    });
    return labelInside(code2);
  }
  function labelInside(code2) {
    if (code2 === null || code2 === 91 || code2 === 93 || markdownLineEnding(code2) || size++ > 999) {
      effects.exit("chunkString");
      return atBreak(code2);
    }
    effects.consume(code2);
    if (!seen) seen = !markdownSpace(code2);
    return code2 === 92 ? labelEscape : labelInside;
  }
  function labelEscape(code2) {
    if (code2 === 91 || code2 === 92 || code2 === 93) {
      effects.consume(code2);
      size++;
      return labelInside;
    }
    return labelInside(code2);
  }
}
function factoryTitle(effects, ok3, nok, type, markerType, stringType) {
  let marker;
  return start2;
  function start2(code2) {
    if (code2 === 34 || code2 === 39 || code2 === 40) {
      effects.enter(type);
      effects.enter(markerType);
      effects.consume(code2);
      effects.exit(markerType);
      marker = code2 === 40 ? 41 : code2;
      return begin;
    }
    return nok(code2);
  }
  function begin(code2) {
    if (code2 === marker) {
      effects.enter(markerType);
      effects.consume(code2);
      effects.exit(markerType);
      effects.exit(type);
      return ok3;
    }
    effects.enter(stringType);
    return atBreak(code2);
  }
  function atBreak(code2) {
    if (code2 === marker) {
      effects.exit(stringType);
      return begin(marker);
    }
    if (code2 === null) {
      return nok(code2);
    }
    if (markdownLineEnding(code2)) {
      effects.enter("lineEnding");
      effects.consume(code2);
      effects.exit("lineEnding");
      return factorySpace(effects, atBreak, "linePrefix");
    }
    effects.enter("chunkString", {
      contentType: "string"
    });
    return inside(code2);
  }
  function inside(code2) {
    if (code2 === marker || code2 === null || markdownLineEnding(code2)) {
      effects.exit("chunkString");
      return atBreak(code2);
    }
    effects.consume(code2);
    return code2 === 92 ? escape : inside;
  }
  function escape(code2) {
    if (code2 === marker || code2 === 92) {
      effects.consume(code2);
      return inside;
    }
    return inside(code2);
  }
}
function factoryWhitespace(effects, ok3) {
  let seen;
  return start2;
  function start2(code2) {
    if (markdownLineEnding(code2)) {
      effects.enter("lineEnding");
      effects.consume(code2);
      effects.exit("lineEnding");
      seen = true;
      return start2;
    }
    if (markdownSpace(code2)) {
      return factorySpace(effects, start2, seen ? "linePrefix" : "lineSuffix")(code2);
    }
    return ok3(code2);
  }
}
var definition = {
  name: "definition",
  tokenize: tokenizeDefinition
};
var titleBefore = {
  partial: true,
  tokenize: tokenizeTitleBefore
};
function tokenizeDefinition(effects, ok3, nok) {
  const self = this;
  let identifier;
  return start2;
  function start2(code2) {
    effects.enter("definition");
    return before(code2);
  }
  function before(code2) {
    return factoryLabel.call(
      self,
      effects,
      labelAfter,
      // Note: we don’t need to reset the way `markdown-rs` does.
      nok,
      "definitionLabel",
      "definitionLabelMarker",
      "definitionLabelString"
    )(code2);
  }
  function labelAfter(code2) {
    identifier = normalizeIdentifier(self.sliceSerialize(self.events[self.events.length - 1][1]).slice(1, -1));
    if (code2 === 58) {
      effects.enter("definitionMarker");
      effects.consume(code2);
      effects.exit("definitionMarker");
      return markerAfter;
    }
    return nok(code2);
  }
  function markerAfter(code2) {
    return markdownLineEndingOrSpace(code2) ? factoryWhitespace(effects, destinationBefore)(code2) : destinationBefore(code2);
  }
  function destinationBefore(code2) {
    return factoryDestination(
      effects,
      destinationAfter,
      // Note: we don’t need to reset the way `markdown-rs` does.
      nok,
      "definitionDestination",
      "definitionDestinationLiteral",
      "definitionDestinationLiteralMarker",
      "definitionDestinationRaw",
      "definitionDestinationString"
    )(code2);
  }
  function destinationAfter(code2) {
    return effects.attempt(titleBefore, after, after)(code2);
  }
  function after(code2) {
    return markdownSpace(code2) ? factorySpace(effects, afterWhitespace, "whitespace")(code2) : afterWhitespace(code2);
  }
  function afterWhitespace(code2) {
    if (code2 === null || markdownLineEnding(code2)) {
      effects.exit("definition");
      self.parser.defined.push(identifier);
      return ok3(code2);
    }
    return nok(code2);
  }
}
function tokenizeTitleBefore(effects, ok3, nok) {
  return titleBefore2;
  function titleBefore2(code2) {
    return markdownLineEndingOrSpace(code2) ? factoryWhitespace(effects, beforeMarker)(code2) : nok(code2);
  }
  function beforeMarker(code2) {
    return factoryTitle(effects, titleAfter, nok, "definitionTitle", "definitionTitleMarker", "definitionTitleString")(code2);
  }
  function titleAfter(code2) {
    return markdownSpace(code2) ? factorySpace(effects, titleAfterOptionalWhitespace, "whitespace")(code2) : titleAfterOptionalWhitespace(code2);
  }
  function titleAfterOptionalWhitespace(code2) {
    return code2 === null || markdownLineEnding(code2) ? ok3(code2) : nok(code2);
  }
}
var hardBreakEscape = {
  name: "hardBreakEscape",
  tokenize: tokenizeHardBreakEscape
};
function tokenizeHardBreakEscape(effects, ok3, nok) {
  return start2;
  function start2(code2) {
    effects.enter("hardBreakEscape");
    effects.consume(code2);
    return after;
  }
  function after(code2) {
    if (markdownLineEnding(code2)) {
      effects.exit("hardBreakEscape");
      return ok3(code2);
    }
    return nok(code2);
  }
}
var headingAtx = {
  name: "headingAtx",
  resolve: resolveHeadingAtx,
  tokenize: tokenizeHeadingAtx
};
function resolveHeadingAtx(events, context) {
  let contentEnd = events.length - 2;
  let contentStart = 3;
  if (events[contentStart][1].type === "whitespace") {
    contentStart += 2;
  }
  if (contentEnd - 2 > contentStart && events[contentEnd][1].type === "whitespace") {
    contentEnd -= 2;
  }
  if (events[contentEnd][1].type === "atxHeadingSequence" && (contentStart === contentEnd - 1 || contentEnd - 4 > contentStart && events[contentEnd - 2][1].type === "whitespace")) {
    contentEnd -= contentStart + 1 === contentEnd ? 2 : 4;
  }
  if (contentEnd > contentStart) {
    const content3 = {
      type: "atxHeadingText",
      start: events[contentStart][1].start,
      end: events[contentEnd][1].end
    };
    const text4 = {
      type: "chunkText",
      start: events[contentStart][1].start,
      end: events[contentEnd][1].end,
      contentType: "text"
    };
    splice(events, contentStart, contentEnd - contentStart + 1, [["enter", content3, context], ["enter", text4, context], ["exit", text4, context], ["exit", content3, context]]);
  }
  return events;
}
function tokenizeHeadingAtx(effects, ok3, nok) {
  let size = 0;
  return start2;
  function start2(code2) {
    effects.enter("atxHeading");
    return before(code2);
  }
  function before(code2) {
    effects.enter("atxHeadingSequence");
    return sequenceOpen(code2);
  }
  function sequenceOpen(code2) {
    if (code2 === 35 && size++ < 6) {
      effects.consume(code2);
      return sequenceOpen;
    }
    if (code2 === null || markdownLineEndingOrSpace(code2)) {
      effects.exit("atxHeadingSequence");
      return atBreak(code2);
    }
    return nok(code2);
  }
  function atBreak(code2) {
    if (code2 === 35) {
      effects.enter("atxHeadingSequence");
      return sequenceFurther(code2);
    }
    if (code2 === null || markdownLineEnding(code2)) {
      effects.exit("atxHeading");
      return ok3(code2);
    }
    if (markdownSpace(code2)) {
      return factorySpace(effects, atBreak, "whitespace")(code2);
    }
    effects.enter("atxHeadingText");
    return data(code2);
  }
  function sequenceFurther(code2) {
    if (code2 === 35) {
      effects.consume(code2);
      return sequenceFurther;
    }
    effects.exit("atxHeadingSequence");
    return atBreak(code2);
  }
  function data(code2) {
    if (code2 === null || code2 === 35 || markdownLineEndingOrSpace(code2)) {
      effects.exit("atxHeadingText");
      return atBreak(code2);
    }
    effects.consume(code2);
    return data;
  }
}
var htmlBlockNames = [
  "address",
  "article",
  "aside",
  "base",
  "basefont",
  "blockquote",
  "body",
  "caption",
  "center",
  "col",
  "colgroup",
  "dd",
  "details",
  "dialog",
  "dir",
  "div",
  "dl",
  "dt",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "frame",
  "frameset",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "head",
  "header",
  "hr",
  "html",
  "iframe",
  "legend",
  "li",
  "link",
  "main",
  "menu",
  "menuitem",
  "nav",
  "noframes",
  "ol",
  "optgroup",
  "option",
  "p",
  "param",
  "search",
  "section",
  "summary",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "title",
  "tr",
  "track",
  "ul"
];
var htmlRawNames = ["pre", "script", "style", "textarea"];
var htmlFlow = {
  concrete: true,
  name: "htmlFlow",
  resolveTo: resolveToHtmlFlow,
  tokenize: tokenizeHtmlFlow
};
var blankLineBefore = {
  partial: true,
  tokenize: tokenizeBlankLineBefore
};
function resolveToHtmlFlow(events) {
  let index2 = events.length;
  while (index2--) {
    if (events[index2][0] === "enter" && events[index2][1].type === "htmlFlow") {
      break;
    }
  }
  if (index2 > 1 && events[index2 - 2][1].type === "linePrefix") {
    events[index2][1].start = events[index2 - 2][1].start;
    events[index2 + 1][1].start = events[index2 - 2][1].start;
    events.splice(index2 - 2, 2);
  }
  return events;
}
function tokenizeHtmlFlow(effects, ok3, nok) {
  const self = this;
  let marker;
  let closingTag;
  let buffer;
  let index2;
  let markerB;
  return start2;
  function start2(code2) {
    return before(code2);
  }
  function before(code2) {
    effects.enter("htmlFlow");
    effects.enter("htmlFlowData");
    effects.consume(code2);
    return open;
  }
  function open(code2) {
    if (code2 === 33) {
      effects.consume(code2);
      return declarationOpen;
    }
    if (code2 === 47) {
      effects.consume(code2);
      closingTag = true;
      return tagCloseStart;
    }
    if (code2 === 63) {
      effects.consume(code2);
      marker = 3;
      return self.interrupt ? ok3 : continuationDeclarationInside;
    }
    if (asciiAlpha(code2)) {
      effects.consume(code2);
      buffer = String.fromCharCode(code2);
      return tagName;
    }
    return nok(code2);
  }
  function declarationOpen(code2) {
    if (code2 === 45) {
      effects.consume(code2);
      marker = 2;
      return commentOpenInside;
    }
    if (code2 === 91) {
      effects.consume(code2);
      marker = 5;
      index2 = 0;
      return cdataOpenInside;
    }
    if (asciiAlpha(code2)) {
      effects.consume(code2);
      marker = 4;
      return self.interrupt ? ok3 : continuationDeclarationInside;
    }
    return nok(code2);
  }
  function commentOpenInside(code2) {
    if (code2 === 45) {
      effects.consume(code2);
      return self.interrupt ? ok3 : continuationDeclarationInside;
    }
    return nok(code2);
  }
  function cdataOpenInside(code2) {
    const value = "CDATA[";
    if (code2 === value.charCodeAt(index2++)) {
      effects.consume(code2);
      if (index2 === value.length) {
        return self.interrupt ? ok3 : continuation;
      }
      return cdataOpenInside;
    }
    return nok(code2);
  }
  function tagCloseStart(code2) {
    if (asciiAlpha(code2)) {
      effects.consume(code2);
      buffer = String.fromCharCode(code2);
      return tagName;
    }
    return nok(code2);
  }
  function tagName(code2) {
    if (code2 === null || code2 === 47 || code2 === 62 || markdownLineEndingOrSpace(code2)) {
      const slash = code2 === 47;
      const name = buffer.toLowerCase();
      if (!slash && !closingTag && htmlRawNames.includes(name)) {
        marker = 1;
        return self.interrupt ? ok3(code2) : continuation(code2);
      }
      if (htmlBlockNames.includes(buffer.toLowerCase())) {
        marker = 6;
        if (slash) {
          effects.consume(code2);
          return basicSelfClosing;
        }
        return self.interrupt ? ok3(code2) : continuation(code2);
      }
      marker = 7;
      return self.interrupt && !self.parser.lazy[self.now().line] ? nok(code2) : closingTag ? completeClosingTagAfter(code2) : completeAttributeNameBefore(code2);
    }
    if (code2 === 45 || asciiAlphanumeric(code2)) {
      effects.consume(code2);
      buffer += String.fromCharCode(code2);
      return tagName;
    }
    return nok(code2);
  }
  function basicSelfClosing(code2) {
    if (code2 === 62) {
      effects.consume(code2);
      return self.interrupt ? ok3 : continuation;
    }
    return nok(code2);
  }
  function completeClosingTagAfter(code2) {
    if (markdownSpace(code2)) {
      effects.consume(code2);
      return completeClosingTagAfter;
    }
    return completeEnd(code2);
  }
  function completeAttributeNameBefore(code2) {
    if (code2 === 47) {
      effects.consume(code2);
      return completeEnd;
    }
    if (code2 === 58 || code2 === 95 || asciiAlpha(code2)) {
      effects.consume(code2);
      return completeAttributeName;
    }
    if (markdownSpace(code2)) {
      effects.consume(code2);
      return completeAttributeNameBefore;
    }
    return completeEnd(code2);
  }
  function completeAttributeName(code2) {
    if (code2 === 45 || code2 === 46 || code2 === 58 || code2 === 95 || asciiAlphanumeric(code2)) {
      effects.consume(code2);
      return completeAttributeName;
    }
    return completeAttributeNameAfter(code2);
  }
  function completeAttributeNameAfter(code2) {
    if (code2 === 61) {
      effects.consume(code2);
      return completeAttributeValueBefore;
    }
    if (markdownSpace(code2)) {
      effects.consume(code2);
      return completeAttributeNameAfter;
    }
    return completeAttributeNameBefore(code2);
  }
  function completeAttributeValueBefore(code2) {
    if (code2 === null || code2 === 60 || code2 === 61 || code2 === 62 || code2 === 96) {
      return nok(code2);
    }
    if (code2 === 34 || code2 === 39) {
      effects.consume(code2);
      markerB = code2;
      return completeAttributeValueQuoted;
    }
    if (markdownSpace(code2)) {
      effects.consume(code2);
      return completeAttributeValueBefore;
    }
    return completeAttributeValueUnquoted(code2);
  }
  function completeAttributeValueQuoted(code2) {
    if (code2 === markerB) {
      effects.consume(code2);
      markerB = null;
      return completeAttributeValueQuotedAfter;
    }
    if (code2 === null || markdownLineEnding(code2)) {
      return nok(code2);
    }
    effects.consume(code2);
    return completeAttributeValueQuoted;
  }
  function completeAttributeValueUnquoted(code2) {
    if (code2 === null || code2 === 34 || code2 === 39 || code2 === 47 || code2 === 60 || code2 === 61 || code2 === 62 || code2 === 96 || markdownLineEndingOrSpace(code2)) {
      return completeAttributeNameAfter(code2);
    }
    effects.consume(code2);
    return completeAttributeValueUnquoted;
  }
  function completeAttributeValueQuotedAfter(code2) {
    if (code2 === 47 || code2 === 62 || markdownSpace(code2)) {
      return completeAttributeNameBefore(code2);
    }
    return nok(code2);
  }
  function completeEnd(code2) {
    if (code2 === 62) {
      effects.consume(code2);
      return completeAfter;
    }
    return nok(code2);
  }
  function completeAfter(code2) {
    if (code2 === null || markdownLineEnding(code2)) {
      return continuation(code2);
    }
    if (markdownSpace(code2)) {
      effects.consume(code2);
      return completeAfter;
    }
    return nok(code2);
  }
  function continuation(code2) {
    if (code2 === 45 && marker === 2) {
      effects.consume(code2);
      return continuationCommentInside;
    }
    if (code2 === 60 && marker === 1) {
      effects.consume(code2);
      return continuationRawTagOpen;
    }
    if (code2 === 62 && marker === 4) {
      effects.consume(code2);
      return continuationClose;
    }
    if (code2 === 63 && marker === 3) {
      effects.consume(code2);
      return continuationDeclarationInside;
    }
    if (code2 === 93 && marker === 5) {
      effects.consume(code2);
      return continuationCdataInside;
    }
    if (markdownLineEnding(code2) && (marker === 6 || marker === 7)) {
      effects.exit("htmlFlowData");
      return effects.check(blankLineBefore, continuationAfter, continuationStart)(code2);
    }
    if (code2 === null || markdownLineEnding(code2)) {
      effects.exit("htmlFlowData");
      return continuationStart(code2);
    }
    effects.consume(code2);
    return continuation;
  }
  function continuationStart(code2) {
    return effects.check(nonLazyContinuation, continuationStartNonLazy, continuationAfter)(code2);
  }
  function continuationStartNonLazy(code2) {
    effects.enter("lineEnding");
    effects.consume(code2);
    effects.exit("lineEnding");
    return continuationBefore;
  }
  function continuationBefore(code2) {
    if (code2 === null || markdownLineEnding(code2)) {
      return continuationStart(code2);
    }
    effects.enter("htmlFlowData");
    return continuation(code2);
  }
  function continuationCommentInside(code2) {
    if (code2 === 45) {
      effects.consume(code2);
      return continuationDeclarationInside;
    }
    return continuation(code2);
  }
  function continuationRawTagOpen(code2) {
    if (code2 === 47) {
      effects.consume(code2);
      buffer = "";
      return continuationRawEndTag;
    }
    return continuation(code2);
  }
  function continuationRawEndTag(code2) {
    if (code2 === 62) {
      const name = buffer.toLowerCase();
      if (htmlRawNames.includes(name)) {
        effects.consume(code2);
        return continuationClose;
      }
      return continuation(code2);
    }
    if (asciiAlpha(code2) && buffer.length < 8) {
      effects.consume(code2);
      buffer += String.fromCharCode(code2);
      return continuationRawEndTag;
    }
    return continuation(code2);
  }
  function continuationCdataInside(code2) {
    if (code2 === 93) {
      effects.consume(code2);
      return continuationDeclarationInside;
    }
    return continuation(code2);
  }
  function continuationDeclarationInside(code2) {
    if (code2 === 62) {
      effects.consume(code2);
      return continuationClose;
    }
    if (code2 === 45 && marker === 2) {
      effects.consume(code2);
      return continuationDeclarationInside;
    }
    return continuation(code2);
  }
  function continuationClose(code2) {
    if (code2 === null || markdownLineEnding(code2)) {
      effects.exit("htmlFlowData");
      return continuationAfter(code2);
    }
    effects.consume(code2);
    return continuationClose;
  }
  function continuationAfter(code2) {
    effects.exit("htmlFlow");
    return ok3(code2);
  }
}
function tokenizeBlankLineBefore(effects, ok3, nok) {
  return start2;
  function start2(code2) {
    effects.enter("lineEnding");
    effects.consume(code2);
    effects.exit("lineEnding");
    return effects.attempt(blankLine, ok3, nok);
  }
}
var htmlText = {
  name: "htmlText",
  tokenize: tokenizeHtmlText
};
function tokenizeHtmlText(effects, ok3, nok) {
  const self = this;
  let marker;
  let index2;
  let returnState;
  return start2;
  function start2(code2) {
    effects.enter("htmlText");
    effects.enter("htmlTextData");
    effects.consume(code2);
    return open;
  }
  function open(code2) {
    if (code2 === 33) {
      effects.consume(code2);
      return declarationOpen;
    }
    if (code2 === 47) {
      effects.consume(code2);
      return tagCloseStart;
    }
    if (code2 === 63) {
      effects.consume(code2);
      return instruction;
    }
    if (asciiAlpha(code2)) {
      effects.consume(code2);
      return tagOpen;
    }
    return nok(code2);
  }
  function declarationOpen(code2) {
    if (code2 === 45) {
      effects.consume(code2);
      return commentOpenInside;
    }
    if (code2 === 91) {
      effects.consume(code2);
      index2 = 0;
      return cdataOpenInside;
    }
    if (asciiAlpha(code2)) {
      effects.consume(code2);
      return declaration;
    }
    return nok(code2);
  }
  function commentOpenInside(code2) {
    if (code2 === 45) {
      effects.consume(code2);
      return commentEnd;
    }
    return nok(code2);
  }
  function comment(code2) {
    if (code2 === null) {
      return nok(code2);
    }
    if (code2 === 45) {
      effects.consume(code2);
      return commentClose;
    }
    if (markdownLineEnding(code2)) {
      returnState = comment;
      return lineEndingBefore(code2);
    }
    effects.consume(code2);
    return comment;
  }
  function commentClose(code2) {
    if (code2 === 45) {
      effects.consume(code2);
      return commentEnd;
    }
    return comment(code2);
  }
  function commentEnd(code2) {
    return code2 === 62 ? end(code2) : code2 === 45 ? commentClose(code2) : comment(code2);
  }
  function cdataOpenInside(code2) {
    const value = "CDATA[";
    if (code2 === value.charCodeAt(index2++)) {
      effects.consume(code2);
      return index2 === value.length ? cdata : cdataOpenInside;
    }
    return nok(code2);
  }
  function cdata(code2) {
    if (code2 === null) {
      return nok(code2);
    }
    if (code2 === 93) {
      effects.consume(code2);
      return cdataClose;
    }
    if (markdownLineEnding(code2)) {
      returnState = cdata;
      return lineEndingBefore(code2);
    }
    effects.consume(code2);
    return cdata;
  }
  function cdataClose(code2) {
    if (code2 === 93) {
      effects.consume(code2);
      return cdataEnd;
    }
    return cdata(code2);
  }
  function cdataEnd(code2) {
    if (code2 === 62) {
      return end(code2);
    }
    if (code2 === 93) {
      effects.consume(code2);
      return cdataEnd;
    }
    return cdata(code2);
  }
  function declaration(code2) {
    if (code2 === null || code2 === 62) {
      return end(code2);
    }
    if (markdownLineEnding(code2)) {
      returnState = declaration;
      return lineEndingBefore(code2);
    }
    effects.consume(code2);
    return declaration;
  }
  function instruction(code2) {
    if (code2 === null) {
      return nok(code2);
    }
    if (code2 === 63) {
      effects.consume(code2);
      return instructionClose;
    }
    if (markdownLineEnding(code2)) {
      returnState = instruction;
      return lineEndingBefore(code2);
    }
    effects.consume(code2);
    return instruction;
  }
  function instructionClose(code2) {
    return code2 === 62 ? end(code2) : instruction(code2);
  }
  function tagCloseStart(code2) {
    if (asciiAlpha(code2)) {
      effects.consume(code2);
      return tagClose;
    }
    return nok(code2);
  }
  function tagClose(code2) {
    if (code2 === 45 || asciiAlphanumeric(code2)) {
      effects.consume(code2);
      return tagClose;
    }
    return tagCloseBetween(code2);
  }
  function tagCloseBetween(code2) {
    if (markdownLineEnding(code2)) {
      returnState = tagCloseBetween;
      return lineEndingBefore(code2);
    }
    if (markdownSpace(code2)) {
      effects.consume(code2);
      return tagCloseBetween;
    }
    return end(code2);
  }
  function tagOpen(code2) {
    if (code2 === 45 || asciiAlphanumeric(code2)) {
      effects.consume(code2);
      return tagOpen;
    }
    if (code2 === 47 || code2 === 62 || markdownLineEndingOrSpace(code2)) {
      return tagOpenBetween(code2);
    }
    return nok(code2);
  }
  function tagOpenBetween(code2) {
    if (code2 === 47) {
      effects.consume(code2);
      return end;
    }
    if (code2 === 58 || code2 === 95 || asciiAlpha(code2)) {
      effects.consume(code2);
      return tagOpenAttributeName;
    }
    if (markdownLineEnding(code2)) {
      returnState = tagOpenBetween;
      return lineEndingBefore(code2);
    }
    if (markdownSpace(code2)) {
      effects.consume(code2);
      return tagOpenBetween;
    }
    return end(code2);
  }
  function tagOpenAttributeName(code2) {
    if (code2 === 45 || code2 === 46 || code2 === 58 || code2 === 95 || asciiAlphanumeric(code2)) {
      effects.consume(code2);
      return tagOpenAttributeName;
    }
    return tagOpenAttributeNameAfter(code2);
  }
  function tagOpenAttributeNameAfter(code2) {
    if (code2 === 61) {
      effects.consume(code2);
      return tagOpenAttributeValueBefore;
    }
    if (markdownLineEnding(code2)) {
      returnState = tagOpenAttributeNameAfter;
      return lineEndingBefore(code2);
    }
    if (markdownSpace(code2)) {
      effects.consume(code2);
      return tagOpenAttributeNameAfter;
    }
    return tagOpenBetween(code2);
  }
  function tagOpenAttributeValueBefore(code2) {
    if (code2 === null || code2 === 60 || code2 === 61 || code2 === 62 || code2 === 96) {
      return nok(code2);
    }
    if (code2 === 34 || code2 === 39) {
      effects.consume(code2);
      marker = code2;
      return tagOpenAttributeValueQuoted;
    }
    if (markdownLineEnding(code2)) {
      returnState = tagOpenAttributeValueBefore;
      return lineEndingBefore(code2);
    }
    if (markdownSpace(code2)) {
      effects.consume(code2);
      return tagOpenAttributeValueBefore;
    }
    effects.consume(code2);
    return tagOpenAttributeValueUnquoted;
  }
  function tagOpenAttributeValueQuoted(code2) {
    if (code2 === marker) {
      effects.consume(code2);
      marker = void 0;
      return tagOpenAttributeValueQuotedAfter;
    }
    if (code2 === null) {
      return nok(code2);
    }
    if (markdownLineEnding(code2)) {
      returnState = tagOpenAttributeValueQuoted;
      return lineEndingBefore(code2);
    }
    effects.consume(code2);
    return tagOpenAttributeValueQuoted;
  }
  function tagOpenAttributeValueUnquoted(code2) {
    if (code2 === null || code2 === 34 || code2 === 39 || code2 === 60 || code2 === 61 || code2 === 96) {
      return nok(code2);
    }
    if (code2 === 47 || code2 === 62 || markdownLineEndingOrSpace(code2)) {
      return tagOpenBetween(code2);
    }
    effects.consume(code2);
    return tagOpenAttributeValueUnquoted;
  }
  function tagOpenAttributeValueQuotedAfter(code2) {
    if (code2 === 47 || code2 === 62 || markdownLineEndingOrSpace(code2)) {
      return tagOpenBetween(code2);
    }
    return nok(code2);
  }
  function end(code2) {
    if (code2 === 62) {
      effects.consume(code2);
      effects.exit("htmlTextData");
      effects.exit("htmlText");
      return ok3;
    }
    return nok(code2);
  }
  function lineEndingBefore(code2) {
    effects.exit("htmlTextData");
    effects.enter("lineEnding");
    effects.consume(code2);
    effects.exit("lineEnding");
    return lineEndingAfter;
  }
  function lineEndingAfter(code2) {
    return markdownSpace(code2) ? factorySpace(effects, lineEndingAfterPrefix, "linePrefix", self.parser.constructs.disable.null.includes("codeIndented") ? void 0 : 4)(code2) : lineEndingAfterPrefix(code2);
  }
  function lineEndingAfterPrefix(code2) {
    effects.enter("htmlTextData");
    return returnState(code2);
  }
}
var labelEnd = {
  name: "labelEnd",
  resolveAll: resolveAllLabelEnd,
  resolveTo: resolveToLabelEnd,
  tokenize: tokenizeLabelEnd
};
var resourceConstruct = {
  tokenize: tokenizeResource
};
var referenceFullConstruct = {
  tokenize: tokenizeReferenceFull
};
var referenceCollapsedConstruct = {
  tokenize: tokenizeReferenceCollapsed
};
function resolveAllLabelEnd(events) {
  let index2 = -1;
  const newEvents = [];
  while (++index2 < events.length) {
    const token = events[index2][1];
    newEvents.push(events[index2]);
    if (token.type === "labelImage" || token.type === "labelLink" || token.type === "labelEnd") {
      const offset = token.type === "labelImage" ? 4 : 2;
      token.type = "data";
      index2 += offset;
    }
  }
  if (events.length !== newEvents.length) {
    splice(events, 0, events.length, newEvents);
  }
  return events;
}
function resolveToLabelEnd(events, context) {
  let index2 = events.length;
  let offset = 0;
  let open;
  let close;
  let media;
  while (index2--) {
    const token = events[index2][1];
    if (open) {
      if (token.type === "link" || token.type === "labelLink" && token._inactive) {
        break;
      }
      if (events[index2][0] === "enter" && token.type === "labelLink") {
        token._inactive = true;
      }
    } else if (close) {
      if (events[index2][0] === "enter" && (token.type === "labelImage" || token.type === "labelLink") && !token._balanced) {
        open = index2;
        if (token.type !== "labelLink") {
          offset = 2;
          break;
        }
      }
    } else if (token.type === "labelEnd") {
      close = index2;
    }
  }
  const group = {
    type: events[open][1].type === "labelLink" ? "link" : "image",
    start: {
      ...events[open][1].start
    },
    end: {
      ...events[events.length - 1][1].end
    }
  };
  const label = {
    type: "label",
    start: {
      ...events[open][1].start
    },
    end: {
      ...events[close][1].end
    }
  };
  const text4 = {
    type: "labelText",
    start: {
      ...events[open + offset + 2][1].end
    },
    end: {
      ...events[close - 2][1].start
    }
  };
  media = [["enter", group, context], ["enter", label, context]];
  media = push(media, events.slice(open + 1, open + offset + 3));
  media = push(media, [["enter", text4, context]]);
  media = push(media, resolveAll(context.parser.constructs.insideSpan.null, events.slice(open + offset + 4, close - 3), context));
  media = push(media, [["exit", text4, context], events[close - 2], events[close - 1], ["exit", label, context]]);
  media = push(media, events.slice(close + 1));
  media = push(media, [["exit", group, context]]);
  splice(events, open, events.length, media);
  return events;
}
function tokenizeLabelEnd(effects, ok3, nok) {
  const self = this;
  const labelStarts = self._labelStarts;
  let labelStart;
  let defined;
  if (labelStarts) {
    while (labelStarts.length > 0 && labelStarts[labelStarts.length - 1]._balanced) {
      labelStarts.pop();
    }
    labelStart = labelStarts[labelStarts.length - 1];
  }
  return start2;
  function start2(code2) {
    if (!labelStart) {
      return nok(code2);
    }
    if (labelStart._inactive) {
      return labelEndNok(code2);
    }
    defined = self.parser.defined.includes(normalizeIdentifier(self.sliceSerialize({
      start: labelStart.end,
      end: self.now()
    })));
    effects.enter("labelEnd");
    effects.enter("labelMarker");
    effects.consume(code2);
    effects.exit("labelMarker");
    effects.exit("labelEnd");
    return after;
  }
  function after(code2) {
    if (code2 === 40) {
      return effects.attempt(resourceConstruct, labelEndOk, defined ? labelEndOk : labelEndNok)(code2);
    }
    if (code2 === 91) {
      return effects.attempt(referenceFullConstruct, labelEndOk, defined ? referenceNotFull : labelEndNok)(code2);
    }
    return defined ? labelEndOk(code2) : labelEndNok(code2);
  }
  function referenceNotFull(code2) {
    return effects.attempt(referenceCollapsedConstruct, labelEndOk, labelEndNok)(code2);
  }
  function labelEndOk(code2) {
    labelStarts.pop();
    return ok3(code2);
  }
  function labelEndNok(code2) {
    labelStart._balanced = true;
    return nok(code2);
  }
}
function tokenizeResource(effects, ok3, nok) {
  return resourceStart;
  function resourceStart(code2) {
    effects.enter("resource");
    effects.enter("resourceMarker");
    effects.consume(code2);
    effects.exit("resourceMarker");
    return resourceBefore;
  }
  function resourceBefore(code2) {
    return markdownLineEndingOrSpace(code2) ? factoryWhitespace(effects, resourceOpen)(code2) : resourceOpen(code2);
  }
  function resourceOpen(code2) {
    if (code2 === 41) {
      return resourceEnd(code2);
    }
    return factoryDestination(effects, resourceDestinationAfter, resourceDestinationMissing, "resourceDestination", "resourceDestinationLiteral", "resourceDestinationLiteralMarker", "resourceDestinationRaw", "resourceDestinationString", 32)(code2);
  }
  function resourceDestinationAfter(code2) {
    return markdownLineEndingOrSpace(code2) ? factoryWhitespace(effects, resourceBetween)(code2) : resourceEnd(code2);
  }
  function resourceDestinationMissing(code2) {
    return nok(code2);
  }
  function resourceBetween(code2) {
    if (code2 === 34 || code2 === 39 || code2 === 40) {
      return factoryTitle(effects, resourceTitleAfter, nok, "resourceTitle", "resourceTitleMarker", "resourceTitleString")(code2);
    }
    return resourceEnd(code2);
  }
  function resourceTitleAfter(code2) {
    return markdownLineEndingOrSpace(code2) ? factoryWhitespace(effects, resourceEnd)(code2) : resourceEnd(code2);
  }
  function resourceEnd(code2) {
    if (code2 === 41) {
      effects.enter("resourceMarker");
      effects.consume(code2);
      effects.exit("resourceMarker");
      effects.exit("resource");
      return ok3;
    }
    return nok(code2);
  }
}
function tokenizeReferenceFull(effects, ok3, nok) {
  const self = this;
  return referenceFull;
  function referenceFull(code2) {
    return factoryLabel.call(self, effects, referenceFullAfter, referenceFullMissing, "reference", "referenceMarker", "referenceString")(code2);
  }
  function referenceFullAfter(code2) {
    return self.parser.defined.includes(normalizeIdentifier(self.sliceSerialize(self.events[self.events.length - 1][1]).slice(1, -1))) ? ok3(code2) : nok(code2);
  }
  function referenceFullMissing(code2) {
    return nok(code2);
  }
}
function tokenizeReferenceCollapsed(effects, ok3, nok) {
  return referenceCollapsedStart;
  function referenceCollapsedStart(code2) {
    effects.enter("reference");
    effects.enter("referenceMarker");
    effects.consume(code2);
    effects.exit("referenceMarker");
    return referenceCollapsedOpen;
  }
  function referenceCollapsedOpen(code2) {
    if (code2 === 93) {
      effects.enter("referenceMarker");
      effects.consume(code2);
      effects.exit("referenceMarker");
      effects.exit("reference");
      return ok3;
    }
    return nok(code2);
  }
}
var labelStartImage = {
  name: "labelStartImage",
  resolveAll: labelEnd.resolveAll,
  tokenize: tokenizeLabelStartImage
};
function tokenizeLabelStartImage(effects, ok3, nok) {
  const self = this;
  let labelImage;
  return start2;
  function start2(code2) {
    effects.enter("labelImage");
    effects.enter("labelImageMarker");
    effects.consume(code2);
    effects.exit("labelImageMarker");
    return open;
  }
  function open(code2) {
    if (code2 === 91) {
      effects.enter("labelMarker");
      effects.consume(code2);
      effects.exit("labelMarker");
      labelImage = effects.exit("labelImage");
      return after;
    }
    return nok(code2);
  }
  function after(code2) {
    if (code2 === 94 && "_hiddenFootnoteSupport" in self.parser.constructs) {
      return nok(code2);
    }
    self._labelStarts = self._labelStarts || [];
    self._labelStarts.push(labelImage);
    return ok3(code2);
  }
}
var labelStartLink = {
  name: "labelStartLink",
  resolveAll: labelEnd.resolveAll,
  tokenize: tokenizeLabelStartLink
};
function tokenizeLabelStartLink(effects, ok3, nok) {
  const self = this;
  let labelLink;
  return start2;
  function start2(code2) {
    effects.enter("labelLink");
    effects.enter("labelMarker");
    effects.consume(code2);
    effects.exit("labelMarker");
    labelLink = effects.exit("labelLink");
    return after;
  }
  function after(code2) {
    if (code2 === 94 && "_hiddenFootnoteSupport" in self.parser.constructs) {
      return nok(code2);
    }
    self._labelStarts = self._labelStarts || [];
    self._labelStarts.push(labelLink);
    return ok3(code2);
  }
}
var lineEnding = {
  name: "lineEnding",
  tokenize: tokenizeLineEnding
};
function tokenizeLineEnding(effects, ok3) {
  return start2;
  function start2(code2) {
    effects.enter("lineEnding");
    effects.consume(code2);
    effects.exit("lineEnding");
    return factorySpace(effects, ok3, "linePrefix");
  }
}
var thematicBreak = {
  name: "thematicBreak",
  tokenize: tokenizeThematicBreak
};
function tokenizeThematicBreak(effects, ok3, nok) {
  let size = 0;
  let marker;
  return start2;
  function start2(code2) {
    effects.enter("thematicBreak");
    return before(code2);
  }
  function before(code2) {
    marker = code2;
    return atBreak(code2);
  }
  function atBreak(code2) {
    if (code2 === marker) {
      effects.enter("thematicBreakSequence");
      return sequence(code2);
    }
    if (size >= 3 && (code2 === null || markdownLineEnding(code2))) {
      effects.exit("thematicBreak");
      return ok3(code2);
    }
    return nok(code2);
  }
  function sequence(code2) {
    if (code2 === marker) {
      effects.consume(code2);
      size++;
      return sequence;
    }
    effects.exit("thematicBreakSequence");
    return markdownSpace(code2) ? factorySpace(effects, atBreak, "whitespace")(code2) : atBreak(code2);
  }
}
var list = {
  continuation: {
    tokenize: tokenizeListContinuation
  },
  exit: tokenizeListEnd,
  name: "list",
  tokenize: tokenizeListStart
};
var listItemPrefixWhitespaceConstruct = {
  partial: true,
  tokenize: tokenizeListItemPrefixWhitespace
};
var indentConstruct = {
  partial: true,
  tokenize: tokenizeIndent
};
function tokenizeListStart(effects, ok3, nok) {
  const self = this;
  const tail = self.events[self.events.length - 1];
  let initialSize = tail && tail[1].type === "linePrefix" ? tail[2].sliceSerialize(tail[1], true).length : 0;
  let size = 0;
  return start2;
  function start2(code2) {
    const kind = self.containerState.type || (code2 === 42 || code2 === 43 || code2 === 45 ? "listUnordered" : "listOrdered");
    if (kind === "listUnordered" ? !self.containerState.marker || code2 === self.containerState.marker : asciiDigit(code2)) {
      if (!self.containerState.type) {
        self.containerState.type = kind;
        effects.enter(kind, {
          _container: true
        });
      }
      if (kind === "listUnordered") {
        effects.enter("listItemPrefix");
        return code2 === 42 || code2 === 45 ? effects.check(thematicBreak, nok, atMarker)(code2) : atMarker(code2);
      }
      if (!self.interrupt || code2 === 49) {
        effects.enter("listItemPrefix");
        effects.enter("listItemValue");
        return inside(code2);
      }
    }
    return nok(code2);
  }
  function inside(code2) {
    if (asciiDigit(code2) && ++size < 10) {
      effects.consume(code2);
      return inside;
    }
    if ((!self.interrupt || size < 2) && (self.containerState.marker ? code2 === self.containerState.marker : code2 === 41 || code2 === 46)) {
      effects.exit("listItemValue");
      return atMarker(code2);
    }
    return nok(code2);
  }
  function atMarker(code2) {
    effects.enter("listItemMarker");
    effects.consume(code2);
    effects.exit("listItemMarker");
    self.containerState.marker = self.containerState.marker || code2;
    return effects.check(
      blankLine,
      // Can’t be empty when interrupting.
      self.interrupt ? nok : onBlank,
      effects.attempt(listItemPrefixWhitespaceConstruct, endOfPrefix, otherPrefix)
    );
  }
  function onBlank(code2) {
    self.containerState.initialBlankLine = true;
    initialSize++;
    return endOfPrefix(code2);
  }
  function otherPrefix(code2) {
    if (markdownSpace(code2)) {
      effects.enter("listItemPrefixWhitespace");
      effects.consume(code2);
      effects.exit("listItemPrefixWhitespace");
      return endOfPrefix;
    }
    return nok(code2);
  }
  function endOfPrefix(code2) {
    self.containerState.size = initialSize + self.sliceSerialize(effects.exit("listItemPrefix"), true).length;
    return ok3(code2);
  }
}
function tokenizeListContinuation(effects, ok3, nok) {
  const self = this;
  self.containerState._closeFlow = void 0;
  return effects.check(blankLine, onBlank, notBlank);
  function onBlank(code2) {
    self.containerState.furtherBlankLines = self.containerState.furtherBlankLines || self.containerState.initialBlankLine;
    return factorySpace(effects, ok3, "listItemIndent", self.containerState.size + 1)(code2);
  }
  function notBlank(code2) {
    if (self.containerState.furtherBlankLines || !markdownSpace(code2)) {
      self.containerState.furtherBlankLines = void 0;
      self.containerState.initialBlankLine = void 0;
      return notInCurrentItem(code2);
    }
    self.containerState.furtherBlankLines = void 0;
    self.containerState.initialBlankLine = void 0;
    return effects.attempt(indentConstruct, ok3, notInCurrentItem)(code2);
  }
  function notInCurrentItem(code2) {
    self.containerState._closeFlow = true;
    self.interrupt = void 0;
    return factorySpace(effects, effects.attempt(list, ok3, nok), "linePrefix", self.parser.constructs.disable.null.includes("codeIndented") ? void 0 : 4)(code2);
  }
}
function tokenizeIndent(effects, ok3, nok) {
  const self = this;
  return factorySpace(effects, afterPrefix, "listItemIndent", self.containerState.size + 1);
  function afterPrefix(code2) {
    const tail = self.events[self.events.length - 1];
    return tail && tail[1].type === "listItemIndent" && tail[2].sliceSerialize(tail[1], true).length === self.containerState.size ? ok3(code2) : nok(code2);
  }
}
function tokenizeListEnd(effects) {
  effects.exit(this.containerState.type);
}
function tokenizeListItemPrefixWhitespace(effects, ok3, nok) {
  const self = this;
  return factorySpace(effects, afterPrefix, "listItemPrefixWhitespace", self.parser.constructs.disable.null.includes("codeIndented") ? void 0 : 4 + 1);
  function afterPrefix(code2) {
    const tail = self.events[self.events.length - 1];
    return !markdownSpace(code2) && tail && tail[1].type === "listItemPrefixWhitespace" ? ok3(code2) : nok(code2);
  }
}
var setextUnderline = {
  name: "setextUnderline",
  resolveTo: resolveToSetextUnderline,
  tokenize: tokenizeSetextUnderline
};
function resolveToSetextUnderline(events, context) {
  const editMap = new EditMap();
  let index2 = events.length;
  let content3;
  let text4;
  let definition2;
  while (index2--) {
    if (events[index2][0] === "enter") {
      if (events[index2][1].type === "content") {
        content3 = index2;
        break;
      }
      if (events[index2][1].type === "paragraph") {
        text4 = index2;
      }
    } else {
      if (events[index2][1].type === "content") {
        editMap.add(index2, 1, []);
      }
      if (!definition2 && events[index2][1].type === "definition") {
        definition2 = index2;
      }
    }
  }
  const heading = {
    type: "setextHeading",
    start: {
      ...events[content3][1].start
    },
    end: {
      ...events[events.length - 1][1].end
    }
  };
  events[text4][1].type = "setextHeadingText";
  if (definition2) {
    editMap.add(text4, 0, [["enter", heading, context]]);
    editMap.add(definition2 + 1, 0, [["exit", events[content3][1], context]]);
    events[content3][1].end = {
      ...events[definition2][1].end
    };
  } else {
    events[content3][1] = heading;
  }
  editMap.add(events.length, 0, [["exit", heading, context]]);
  editMap.consume(events);
  return events;
}
function tokenizeSetextUnderline(effects, ok3, nok) {
  const self = this;
  let marker;
  return start2;
  function start2(code2) {
    let index2 = self.events.length;
    let paragraph;
    while (index2--) {
      if (self.events[index2][1].type !== "lineEnding" && self.events[index2][1].type !== "linePrefix" && self.events[index2][1].type !== "content") {
        paragraph = self.events[index2][1].type === "paragraph";
        break;
      }
    }
    if (!self.parser.lazy[self.now().line] && (self.interrupt || paragraph)) {
      effects.enter("setextHeadingLine");
      marker = code2;
      return before(code2);
    }
    return nok(code2);
  }
  function before(code2) {
    effects.enter("setextHeadingLineSequence");
    return inside(code2);
  }
  function inside(code2) {
    if (code2 === marker) {
      effects.consume(code2);
      return inside;
    }
    effects.exit("setextHeadingLineSequence");
    return markdownSpace(code2) ? factorySpace(effects, after, "lineSuffix")(code2) : after(code2);
  }
  function after(code2) {
    if (code2 === null || markdownLineEnding(code2)) {
      effects.exit("setextHeadingLine");
      return ok3(code2);
    }
    return nok(code2);
  }
}
var flow = {
  tokenize: initializeFlow
};
function initializeFlow(effects) {
  const self = this;
  const initial = effects.attempt(
    // Try to parse a blank line.
    blankLine,
    atBlankEnding,
    // Try to parse initial flow (essentially, only code).
    effects.attempt(this.parser.constructs.flowInitial, afterConstruct, factorySpace(effects, effects.attempt(this.parser.constructs.flow, afterConstruct, effects.attempt(content2, afterConstruct)), "linePrefix"))
  );
  return initial;
  function atBlankEnding(code2) {
    if (code2 === null) {
      effects.consume(code2);
      return;
    }
    effects.enter("lineEndingBlank");
    effects.consume(code2);
    effects.exit("lineEndingBlank");
    self.currentConstruct = void 0;
    return initial;
  }
  function afterConstruct(code2) {
    if (code2 === null) {
      effects.consume(code2);
      return;
    }
    effects.enter("lineEnding");
    effects.consume(code2);
    effects.exit("lineEnding");
    self.currentConstruct = void 0;
    return initial;
  }
}
var resolver = {
  resolveAll: createResolver()
};
var string = initializeFactory("string");
var text = initializeFactory("text");
function initializeFactory(field) {
  return {
    resolveAll: createResolver(field === "text" ? resolveAllLineSuffixes : void 0),
    tokenize: initializeText
  };
  function initializeText(effects) {
    const self = this;
    const constructs2 = this.parser.constructs[field];
    const text4 = effects.attempt(constructs2, start2, notText);
    return start2;
    function start2(code2) {
      return atBreak(code2) ? text4(code2) : notText(code2);
    }
    function notText(code2) {
      if (code2 === null) {
        effects.consume(code2);
        return;
      }
      effects.enter("data");
      effects.consume(code2);
      return data;
    }
    function data(code2) {
      if (atBreak(code2)) {
        effects.exit("data");
        return text4(code2);
      }
      effects.consume(code2);
      return data;
    }
    function atBreak(code2) {
      if (code2 === null) {
        return true;
      }
      const list2 = constructs2[code2];
      let index2 = -1;
      if (list2) {
        while (++index2 < list2.length) {
          const item = list2[index2];
          if (!item.previous || item.previous.call(self, self.previous)) {
            return true;
          }
        }
      }
      return false;
    }
  }
}
function createResolver(extraResolver) {
  return resolveAllText;
  function resolveAllText(events, context) {
    let index2 = -1;
    let enter;
    while (++index2 <= events.length) {
      if (enter === void 0) {
        if (events[index2] && events[index2][1].type === "data") {
          enter = index2;
          index2++;
        }
      } else if (!events[index2] || events[index2][1].type !== "data") {
        if (index2 !== enter + 2) {
          events[enter][1].end = events[index2 - 1][1].end;
          events.splice(enter + 2, index2 - enter - 2);
          index2 = enter + 2;
        }
        enter = void 0;
      }
    }
    return extraResolver ? extraResolver(events, context) : events;
  }
}
function resolveAllLineSuffixes(events, context) {
  const editMap = new EditMap();
  let eventIndex = 0;
  while (++eventIndex <= events.length) {
    if ((eventIndex === events.length || events[eventIndex][1].type === "lineEnding") && events[eventIndex - 1][1].type === "data") {
      const data = events[eventIndex - 1][1];
      const chunks = context.sliceStream(data);
      let index2 = chunks.length;
      let bufferIndex = -1;
      let size = 0;
      let tabs;
      while (index2--) {
        const chunk = chunks[index2];
        if (typeof chunk === "string") {
          bufferIndex = chunk.length;
          while (chunk.charCodeAt(bufferIndex - 1) === 32) {
            size++;
            bufferIndex--;
          }
          if (bufferIndex) {
            break;
          }
          bufferIndex = -1;
        } else if (chunk === -2) {
          tabs = true;
          size++;
        } else if (chunk === -1) {
        } else {
          index2++;
          break;
        }
      }
      if (context._contentTypeTextTrailing && eventIndex === events.length) {
        size = 0;
      }
      if (size) {
        const token = {
          type: eventIndex === events.length || tabs || size < 2 ? "lineSuffix" : "hardBreakTrailing",
          start: {
            _bufferIndex: index2 ? bufferIndex : data.start._bufferIndex + bufferIndex,
            _index: data.start._index + index2,
            line: data.end.line,
            column: data.end.column - size,
            offset: data.end.offset - size
          },
          end: {
            ...data.end
          }
        };
        data.end = {
          ...token.start
        };
        if (data.start.offset === data.end.offset) {
          Object.assign(data, token);
        } else {
          editMap.add(eventIndex, 0, [["enter", token, context], ["exit", token, context]]);
        }
      }
      eventIndex++;
    }
  }
  editMap.consume(events);
  return events;
}
var constructs_exports = {};
__export(constructs_exports, {
  attentionMarkers: () => attentionMarkers,
  contentInitial: () => contentInitial,
  disable: () => disable,
  document: () => document22,
  flow: () => flow2,
  flowInitial: () => flowInitial,
  insideSpan: () => insideSpan,
  string: () => string2,
  text: () => text2
});
var document22 = {
  [42]: list,
  [43]: list,
  [45]: list,
  [48]: list,
  [49]: list,
  [50]: list,
  [51]: list,
  [52]: list,
  [53]: list,
  [54]: list,
  [55]: list,
  [56]: list,
  [57]: list,
  [62]: blockQuote
};
var contentInitial = {
  [91]: definition
};
var flowInitial = {
  [-2]: codeIndented,
  [-1]: codeIndented,
  [32]: codeIndented
};
var flow2 = {
  [35]: headingAtx,
  [42]: thematicBreak,
  [45]: [setextUnderline, thematicBreak],
  [60]: htmlFlow,
  [61]: setextUnderline,
  [95]: thematicBreak,
  [96]: codeFenced,
  [126]: codeFenced
};
var string2 = {
  [38]: characterReference,
  [92]: characterEscape
};
var text2 = {
  [-5]: lineEnding,
  [-4]: lineEnding,
  [-3]: lineEnding,
  [33]: labelStartImage,
  [38]: characterReference,
  [42]: attention,
  [60]: [autolink, htmlText],
  [91]: labelStartLink,
  [92]: [hardBreakEscape, characterEscape],
  [93]: labelEnd,
  [95]: attention,
  [96]: codeText
};
var insideSpan = {
  null: [attention, resolver]
};
var attentionMarkers = {
  null: [42, 95]
};
var disable = {
  null: []
};
function createTokenizer(parser, initialize, from) {
  let point3 = {
    _bufferIndex: -1,
    _index: 0,
    line: from && from.line || 1,
    column: from && from.column || 1,
    offset: from && from.offset || 0
  };
  const columnStart = {};
  const resolveAllConstructs = [];
  let chunks = [];
  let stack = [];
  let consumed = true;
  const effects = {
    attempt: constructFactory(onsuccessfulconstruct),
    check: constructFactory(onsuccessfulcheck),
    consume,
    enter,
    exit: exit3,
    interrupt: constructFactory(onsuccessfulcheck, {
      interrupt: true
    })
  };
  const context = {
    code: null,
    containerState: {},
    defineSkip,
    events: [],
    now,
    parser,
    previous: null,
    sliceSerialize,
    sliceStream,
    write
  };
  let state2 = initialize.tokenize.call(context, effects);
  let expectedCode;
  if (initialize.resolveAll) {
    resolveAllConstructs.push(initialize);
  }
  return context;
  function write(slice) {
    chunks = push(chunks, slice);
    main();
    if (chunks[chunks.length - 1] !== null) {
      return [];
    }
    addResult(initialize, 0);
    context.events = resolveAll(resolveAllConstructs, context.events, context);
    return context.events;
  }
  function sliceSerialize(token, expandTabs) {
    return serializeChunks(sliceStream(token), expandTabs);
  }
  function sliceStream(token) {
    return sliceChunks(chunks, token);
  }
  function now() {
    const {
      _bufferIndex,
      _index,
      line,
      column,
      offset
    } = point3;
    return {
      _bufferIndex,
      _index,
      line,
      column,
      offset
    };
  }
  function defineSkip(value) {
    columnStart[value.line] = value.column;
    accountForPotentialSkip();
  }
  function main() {
    while (point3._index < chunks.length) {
      const chunk = chunks[point3._index];
      if (typeof chunk === "string") {
        const chunkIndex = point3._index;
        if (point3._bufferIndex < 0) {
          point3._bufferIndex = 0;
        }
        while (point3._index === chunkIndex && point3._bufferIndex < chunk.length) {
          go(chunk.charCodeAt(point3._bufferIndex));
        }
      } else {
        go(chunk);
      }
    }
  }
  function go(code2) {
    consumed = void 0;
    expectedCode = code2;
    state2 = state2(code2);
  }
  function consume(code2) {
    if (markdownLineEnding(code2)) {
      point3.line++;
      point3.column = 1;
      point3.offset += code2 === -3 ? 2 : 1;
      accountForPotentialSkip();
    } else if (code2 !== -1) {
      point3.column++;
      point3.offset++;
    }
    if (point3._bufferIndex < 0) {
      point3._index++;
    } else {
      point3._bufferIndex++;
      if (point3._bufferIndex === // Points w/ non-negative `_bufferIndex` reference
      // strings.
      /** @type {string} */
      chunks[point3._index].length) {
        point3._bufferIndex = -1;
        point3._index++;
      }
    }
    context.previous = code2;
    consumed = true;
  }
  function enter(type, fields) {
    const token = fields || {};
    token.type = type;
    token.start = now();
    context.events.push(["enter", token, context]);
    stack.push(token);
    return token;
  }
  function exit3(type) {
    const token = stack.pop();
    token.end = now();
    context.events.push(["exit", token, context]);
    return token;
  }
  function onsuccessfulconstruct(construct, info) {
    addResult(construct, info.from);
  }
  function onsuccessfulcheck(_2, info) {
    info.restore();
  }
  function constructFactory(onreturn, fields) {
    return hook;
    function hook(constructs2, returnState, bogusState) {
      let listOfConstructs;
      let constructIndex;
      let currentConstruct;
      let info;
      return Array.isArray(constructs2) ? (
        /* c8 ignore next 1 */
        handleListOfConstructs(constructs2)
      ) : "tokenize" in constructs2 ? (
        // Looks like a construct.
        handleListOfConstructs([
          /** @type {Construct} */
          constructs2
        ])
      ) : handleMapOfConstructs(constructs2);
      function handleMapOfConstructs(map) {
        return start2;
        function start2(code2) {
          const left = code2 !== null && map[code2];
          const all2 = code2 !== null && map.null;
          const list2 = [
            // To do: add more extension tests.
            /* c8 ignore next 2 */
            ...Array.isArray(left) ? left : left ? [left] : [],
            ...Array.isArray(all2) ? all2 : all2 ? [all2] : []
          ];
          return handleListOfConstructs(list2)(code2);
        }
      }
      function handleListOfConstructs(list2) {
        listOfConstructs = list2;
        constructIndex = 0;
        if (list2.length === 0) {
          return bogusState;
        }
        return handleConstruct(list2[constructIndex]);
      }
      function handleConstruct(construct) {
        return start2;
        function start2(code2) {
          info = store();
          currentConstruct = construct;
          if (!construct.partial) {
            context.currentConstruct = construct;
          }
          if (construct.name && context.parser.constructs.disable.null.includes(construct.name)) {
            return nok(code2);
          }
          return construct.tokenize.call(
            // If we do have fields, create an object w/ `context` as its
            // prototype.
            // This allows a “live binding”, which is needed for `interrupt`.
            fields ? Object.assign(Object.create(context), fields) : context,
            effects,
            ok3,
            nok
          )(code2);
        }
      }
      function ok3(code2) {
        consumed = true;
        onreturn(currentConstruct, info);
        return returnState;
      }
      function nok(code2) {
        consumed = true;
        info.restore();
        if (++constructIndex < listOfConstructs.length) {
          return handleConstruct(listOfConstructs[constructIndex]);
        }
        return bogusState;
      }
    }
  }
  function addResult(construct, from2) {
    if (construct.resolveAll && !resolveAllConstructs.includes(construct)) {
      resolveAllConstructs.push(construct);
    }
    if (construct.resolve) {
      splice(context.events, from2, context.events.length - from2, construct.resolve(context.events.slice(from2), context));
    }
    if (construct.resolveTo) {
      context.events = construct.resolveTo(context.events, context);
    }
  }
  function store() {
    const startPoint = now();
    const startPrevious = context.previous;
    const startCurrentConstruct = context.currentConstruct;
    const startEventsIndex = context.events.length;
    const startStack = Array.from(stack);
    return {
      from: startEventsIndex,
      restore
    };
    function restore() {
      point3 = startPoint;
      context.previous = startPrevious;
      context.currentConstruct = startCurrentConstruct;
      context.events.length = startEventsIndex;
      stack = startStack;
      accountForPotentialSkip();
    }
  }
  function accountForPotentialSkip() {
    if (point3.line in columnStart && point3.column < 2) {
      point3.column = columnStart[point3.line];
      point3.offset += columnStart[point3.line] - 1;
    }
  }
}
function sliceChunks(chunks, token) {
  const startIndex = token.start._index;
  const startBufferIndex = token.start._bufferIndex;
  const endIndex = token.end._index;
  const endBufferIndex = token.end._bufferIndex;
  let view;
  if (startIndex === endIndex) {
    view = [chunks[startIndex].slice(startBufferIndex, endBufferIndex)];
  } else {
    view = chunks.slice(startIndex, endIndex);
    if (startBufferIndex > -1) {
      const head = view[0];
      if (typeof head === "string") {
        view[0] = head.slice(startBufferIndex);
      } else {
        view.shift();
      }
    }
    if (endBufferIndex > 0) {
      view.push(chunks[endIndex].slice(0, endBufferIndex));
    }
  }
  return view;
}
function serializeChunks(chunks, expandTabs) {
  let index2 = -1;
  const result = [];
  let atTab;
  while (++index2 < chunks.length) {
    const chunk = chunks[index2];
    let value;
    if (typeof chunk === "string") {
      value = chunk;
    } else {
      switch (chunk) {
        case -5: {
          value = "\r";
          break;
        }
        case -4: {
          value = "\n";
          break;
        }
        case -3: {
          value = "\r\n";
          break;
        }
        case -2: {
          value = expandTabs ? " " : "	";
          break;
        }
        case -1: {
          if (!expandTabs && atTab) {
            continue;
          }
          value = " ";
          break;
        }
        default: {
          value = String.fromCharCode(chunk);
        }
      }
    }
    atTab = chunk === -2;
    result.push(value);
  }
  return result.join("");
}
function parse(options) {
  const settings = options || {};
  const constructs2 = (
    /** @type {FullNormalizedExtension} */
    combineExtensions([constructs_exports, ...settings.extensions || []])
  );
  const parser = {
    constructs: constructs2,
    content: create(content),
    defined: [],
    document: create(document2),
    flow: create(flow),
    lazy: {},
    string: create(string),
    text: create(text)
  };
  return parser;
  function create(initial) {
    return creator;
    function creator(from) {
      return createTokenizer(parser, initial, from);
    }
  }
}
function postprocess(events) {
  while (!subtokenize(events)) {
  }
  return events;
}
var search = /[\0\t\n\r]/g;
function preprocess() {
  let column = 1;
  let buffer = "";
  let start2 = true;
  let atCarriageReturn;
  return preprocessor;
  function preprocessor(value, encoding, end) {
    value = buffer + (typeof value === "string" ? value.toString() : new TextDecoder(encoding || void 0).decode(value));
    const chunks = [];
    let startPosition = 0;
    buffer = "";
    if (start2) {
      if (value.charCodeAt(0) === 65279) {
        startPosition++;
      }
      start2 = void 0;
    }
    while (startPosition < value.length) {
      search.lastIndex = startPosition;
      const match = search.exec(value);
      const endPosition = match && match.index !== void 0 ? match.index : value.length;
      const code2 = value.charCodeAt(endPosition);
      if (!match) {
        buffer = value.slice(startPosition);
        break;
      }
      if (code2 === 10 && startPosition === endPosition && atCarriageReturn) {
        chunks.push(-3);
        atCarriageReturn = void 0;
      } else {
        if (atCarriageReturn) {
          chunks.push(-5);
          atCarriageReturn = void 0;
        }
        if (startPosition < endPosition) {
          chunks.push(value.slice(startPosition, endPosition));
          column += endPosition - startPosition;
        }
        switch (code2) {
          case 0: {
            chunks.push(65533);
            column++;
            break;
          }
          case 9: {
            const next = Math.ceil(column / 4) * 4;
            chunks.push(-2);
            while (column++ < next) {
              chunks.push(-1);
            }
            break;
          }
          case 10: {
            chunks.push(-4);
            column = 1;
            break;
          }
          default: {
            atCarriageReturn = true;
            column = 1;
          }
        }
      }
      startPosition = endPosition + 1;
    }
    if (end) {
      if (atCarriageReturn) {
        chunks.push(-5);
      }
      if (buffer) {
        chunks.push(buffer);
      }
      chunks.push(null);
    }
    return chunks;
  }
}
var characterEscapeOrReference = /\\([!-/:-@[-`{-~])|&(#(?:\d{1,7}|x[\da-f]{1,6})|[\da-z]{1,31});/gi;
function decodeString(value) {
  return value.replace(characterEscapeOrReference, decode);
}
function decode($0, $1, $2) {
  if ($1) {
    return $1;
  }
  const head = $2.charCodeAt(0);
  if (head === 35) {
    const head2 = $2.charCodeAt(1);
    const hex = head2 === 120 || head2 === 88;
    return decodeNumericCharacterReference($2.slice(hex ? 2 : 1), hex ? 16 : 10);
  }
  return decodeNamedCharacterReference($2) || $0;
}
function stringifyPosition(value) {
  if (!value || typeof value !== "object") {
    return "";
  }
  if ("position" in value || "type" in value) {
    return position(value.position);
  }
  if ("start" in value || "end" in value) {
    return position(value);
  }
  if ("line" in value || "column" in value) {
    return point(value);
  }
  return "";
}
function point(point3) {
  return index(point3 && point3.line) + ":" + index(point3 && point3.column);
}
function position(pos) {
  return point(pos && pos.start) + "-" + point(pos && pos.end);
}
function index(value) {
  return value && typeof value === "number" ? value : 1;
}
var own2 = {}.hasOwnProperty;
function fromMarkdown(value, encoding, options) {
  if (encoding && typeof encoding === "object") {
    options = encoding;
    encoding = void 0;
  }
  return compiler(options)(postprocess(parse(options).document().write(preprocess()(value, encoding, true))));
}
function compiler(options) {
  const config = {
    afterExit: [],
    beforeEnter: [],
    transforms: [],
    canContainEols: ["emphasis", "fragment", "heading", "paragraph", "strong"],
    enter: {
      autolink: opener(link),
      autolinkProtocol: onenterdata,
      autolinkEmail: onenterdata,
      atxHeading: opener(heading),
      blockQuote: opener(blockQuote2),
      characterEscape: onenterdata,
      characterReference: onenterdata,
      codeFenced: opener(codeFlow),
      codeFencedFenceInfo: buffer,
      codeFencedFenceMeta: buffer,
      codeIndented: opener(codeFlow, buffer),
      codeText: opener(codeText2, buffer),
      codeTextData: onenterdata,
      data: onenterdata,
      codeFlowValue: onenterdata,
      definition: opener(definition2),
      definitionDestinationString: buffer,
      definitionLabelString: buffer,
      definitionTitleString: buffer,
      emphasis: opener(emphasis),
      hardBreakEscape: opener(hardBreak),
      hardBreakTrailing: opener(hardBreak),
      htmlFlow: opener(html, buffer),
      htmlFlowData: onenterdata,
      htmlText: opener(html, buffer),
      htmlTextData: onenterdata,
      image: opener(image),
      label: buffer,
      link: opener(link),
      listItem: opener(listItem),
      listItemValue: onenterlistitemvalue,
      listOrdered: opener(list2, onenterlistordered),
      listUnordered: opener(list2),
      paragraph: opener(paragraph),
      reference: onenterreference,
      referenceString: buffer,
      resourceDestinationString: buffer,
      resourceTitleString: buffer,
      setextHeading: opener(heading),
      strong: opener(strong),
      thematicBreak: opener(thematicBreak2)
    },
    exit: {
      atxHeading: closer(),
      atxHeadingSequence: onexitatxheadingsequence,
      autolink: closer(),
      autolinkEmail: onexitautolinkemail,
      autolinkProtocol: onexitautolinkprotocol,
      blockQuote: closer(),
      characterEscapeValue: onexitdata,
      characterReferenceMarkerHexadecimal: onexitcharacterreferencemarker,
      characterReferenceMarkerNumeric: onexitcharacterreferencemarker,
      characterReferenceValue: onexitcharacterreferencevalue,
      characterReference: onexitcharacterreference,
      codeFenced: closer(onexitcodefenced),
      codeFencedFence: onexitcodefencedfence,
      codeFencedFenceInfo: onexitcodefencedfenceinfo,
      codeFencedFenceMeta: onexitcodefencedfencemeta,
      codeFlowValue: onexitdata,
      codeIndented: closer(onexitcodeindented),
      codeText: closer(onexitcodetext),
      codeTextData: onexitdata,
      data: onexitdata,
      definition: closer(),
      definitionDestinationString: onexitdefinitiondestinationstring,
      definitionLabelString: onexitdefinitionlabelstring,
      definitionTitleString: onexitdefinitiontitlestring,
      emphasis: closer(),
      hardBreakEscape: closer(onexithardbreak),
      hardBreakTrailing: closer(onexithardbreak),
      htmlFlow: closer(onexithtmlflow),
      htmlFlowData: onexitdata,
      htmlText: closer(onexithtmltext),
      htmlTextData: onexitdata,
      image: closer(onexitimage),
      label: onexitlabel,
      labelText: onexitlabeltext,
      lineEnding: onexitlineending,
      link: closer(onexitlink),
      listItem: closer(),
      listOrdered: closer(),
      listUnordered: closer(),
      paragraph: closer(),
      referenceString: onexitreferencestring,
      resourceDestinationString: onexitresourcedestinationstring,
      resourceTitleString: onexitresourcetitlestring,
      resource: onexitresource,
      setextHeading: closer(onexitsetextheading),
      setextHeadingLineSequence: onexitsetextheadinglinesequence,
      setextHeadingText: onexitsetextheadingtext,
      strong: closer(),
      thematicBreak: closer()
    }
  };
  configure(config, (options || {}).mdastExtensions || []);
  const data = {};
  return compile;
  function compile(events) {
    let tree = {
      type: "root",
      children: [],
      position: void 0
    };
    const context = {
      stack: [tree],
      tokenStack: [],
      config,
      enter,
      exit: exit3,
      buffer,
      resume,
      data
    };
    const listStack = [];
    const prepared = [];
    let index2 = -1;
    while (++index2 < events.length) {
      prepared.push(events[index2]);
      if (events[index2][1].type === "listOrdered" || events[index2][1].type === "listUnordered") {
        if (events[index2][0] === "enter") {
          listStack.push(prepared.length - 1);
        } else {
          const tail = listStack.pop();
          prepareList(prepared, tail);
        }
      }
    }
    events = prepared;
    index2 = -1;
    while (++index2 < events.length) {
      const handler = config[events[index2][0]];
      if (events[index2][0] === "enter" && config.beforeEnter.length > 0) {
        callListeners(config.beforeEnter, {
          ...context,
          sliceSerialize: events[index2][2].sliceSerialize
        }, events[index2][1]);
      }
      if (own2.call(handler, events[index2][1].type)) {
        handler[events[index2][1].type].call({
          ...context,
          sliceSerialize: events[index2][2].sliceSerialize
        }, events[index2][1]);
      }
      if (events[index2][0] === "exit" && config.afterExit.length > 0) {
        callListeners(config.afterExit, {
          ...context,
          sliceSerialize: events[index2][2].sliceSerialize
        }, events[index2][1]);
      }
    }
    if (context.tokenStack.length > 0) {
      const tail = context.tokenStack[context.tokenStack.length - 1];
      const handler = tail[1] || defaultOnError;
      handler.call(context, void 0, tail[0]);
    }
    tree.position = {
      start: point2(events.length > 0 ? events[0][1].start : {
        line: 1,
        column: 1,
        offset: 0
      }),
      end: point2(events.length > 0 ? events[events.length - 2][1].end : {
        line: 1,
        column: 1,
        offset: 0
      })
    };
    index2 = -1;
    while (++index2 < config.transforms.length) {
      tree = config.transforms[index2](tree) || tree;
    }
    return tree;
  }
  function callListeners(listeners, context, token) {
    let index2 = -1;
    while (++index2 < listeners.length) {
      listeners[index2].call(context, token);
    }
  }
  function prepareList(events, start2) {
    const end = events.length - 1;
    let index2 = start2 - 1;
    let containerBalance = -1;
    let listSpread = false;
    let listItem2;
    let lineIndex;
    let firstBlankLineIndex;
    let atMarker;
    const insertions = [];
    while (++index2 <= end) {
      const event = events[index2];
      switch (event[1].type) {
        case "listUnordered":
        case "listOrdered":
        case "blockQuote": {
          if (event[0] === "enter") {
            containerBalance++;
          } else {
            containerBalance--;
          }
          atMarker = void 0;
          break;
        }
        case "lineEndingBlank": {
          if (event[0] === "enter") {
            if (listItem2 && !atMarker && !containerBalance && !firstBlankLineIndex) {
              firstBlankLineIndex = index2;
            }
            atMarker = void 0;
          }
          break;
        }
        case "linePrefix":
        case "listItemValue":
        case "listItemMarker":
        case "listItemPrefix":
        case "listItemPrefixWhitespace": {
          break;
        }
        default: {
          atMarker = void 0;
        }
      }
      if (!containerBalance && event[0] === "enter" && event[1].type === "listItemPrefix" || containerBalance === -1 && event[0] === "exit" && (event[1].type === "listUnordered" || event[1].type === "listOrdered")) {
        if (listItem2) {
          let tailIndex = index2;
          lineIndex = void 0;
          while (tailIndex--) {
            const tailEvent = events[tailIndex];
            if (tailEvent[1].type === "lineEnding" || tailEvent[1].type === "lineEndingBlank") {
              if (tailEvent[0] === "exit") continue;
              if (lineIndex) {
                events[lineIndex][1].type = "lineEndingBlank";
                listSpread = true;
              }
              tailEvent[1].type = "lineEnding";
              lineIndex = tailIndex;
            } else if (tailEvent[1].type === "linePrefix" || tailEvent[1].type === "blockQuotePrefix" || tailEvent[1].type === "blockQuotePrefixWhitespace" || tailEvent[1].type === "blockQuoteMarker" || tailEvent[1].type === "listItemIndent") {
            } else {
              break;
            }
          }
          if (firstBlankLineIndex && (!lineIndex || firstBlankLineIndex < lineIndex)) {
            listItem2._spread = true;
          }
          listItem2.end = Object.assign({}, lineIndex ? events[lineIndex][1].start : event[1].end);
          insertions.push({
            at: lineIndex || index2,
            event: ["exit", listItem2, event[2]]
          });
        }
        if (event[1].type === "listItemPrefix") {
          const item = {
            type: "listItem",
            _spread: false,
            start: Object.assign({}, event[1].start),
            // @ts-expect-error: we’ll add `end` in a second.
            end: void 0
          };
          listItem2 = item;
          insertions.push({
            at: index2,
            event: ["enter", item, event[2]]
          });
          firstBlankLineIndex = void 0;
          atMarker = true;
        }
      }
    }
    const listEvents = events.splice(start2);
    let insertion = 0;
    index2 = -1;
    while (++index2 < listEvents.length) {
      while (insertion < insertions.length && insertions[insertion].at === start2 + index2) {
        events.push(insertions[insertion++].event);
      }
      events.push(listEvents[index2]);
    }
    events[start2][1]._spread = listSpread;
  }
  function opener(create, and) {
    return open;
    function open(token) {
      enter.call(this, create(token), token);
      if (and) and.call(this, token);
    }
  }
  function buffer() {
    this.stack.push({
      type: "fragment",
      children: []
    });
  }
  function enter(node2, token, errorHandler) {
    const parent = this.stack[this.stack.length - 1];
    const siblings = parent.children;
    siblings.push(node2);
    this.stack.push(node2);
    this.tokenStack.push([token, errorHandler || void 0]);
    node2.position = {
      start: point2(token.start),
      // @ts-expect-error: `end` will be patched later.
      end: void 0
    };
  }
  function closer(and) {
    return close;
    function close(token) {
      if (and) and.call(this, token);
      exit3.call(this, token);
    }
  }
  function exit3(token, onExitError) {
    const node2 = this.stack.pop();
    const open = this.tokenStack.pop();
    if (!open) {
      throw new Error("Cannot close `" + token.type + "` (" + stringifyPosition({
        start: token.start,
        end: token.end
      }) + "): it’s not open");
    }
    if (open[0].type !== token.type) {
      if (onExitError) {
        onExitError.call(this, token, open[0]);
      } else {
        const handler = open[1] || defaultOnError;
        handler.call(this, token, open[0]);
      }
    }
    node2.position.end = point2(token.end);
  }
  function resume() {
    return toString(this.stack.pop());
  }
  function onenterlistordered() {
    this.data.expectingFirstListItemValue = true;
  }
  function onenterlistitemvalue(token) {
    if (this.data.expectingFirstListItemValue) {
      const ancestor = this.stack[this.stack.length - 2];
      ancestor.start = Number.parseInt(this.sliceSerialize(token), 10);
      this.data.expectingFirstListItemValue = void 0;
    }
  }
  function onexitcodefencedfenceinfo() {
    const data2 = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    node2.lang = data2;
  }
  function onexitcodefencedfencemeta() {
    const data2 = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    node2.meta = data2;
  }
  function onexitcodefencedfence() {
    if (this.data.flowCodeInside) return;
    this.buffer();
    this.data.flowCodeInside = true;
  }
  function onexitcodefenced() {
    const data2 = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    node2.value = data2.replace(/^(\r?\n|\r)|(\r?\n|\r)$/g, "");
    this.data.flowCodeInside = void 0;
  }
  function onexitcodeindented() {
    const data2 = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    node2.value = data2.replace(/(\r?\n|\r)$/g, "");
  }
  function onexitdefinitionlabelstring(token) {
    const label = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    node2.label = label;
    node2.identifier = normalizeIdentifier(this.sliceSerialize(token)).toLowerCase();
  }
  function onexitdefinitiontitlestring() {
    const data2 = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    node2.title = data2;
  }
  function onexitdefinitiondestinationstring() {
    const data2 = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    node2.url = data2;
  }
  function onexitatxheadingsequence(token) {
    const node2 = this.stack[this.stack.length - 1];
    if (!node2.depth) {
      const depth = this.sliceSerialize(token).length;
      node2.depth = depth;
    }
  }
  function onexitsetextheadingtext() {
    this.data.setextHeadingSlurpLineEnding = true;
  }
  function onexitsetextheadinglinesequence(token) {
    const node2 = this.stack[this.stack.length - 1];
    node2.depth = this.sliceSerialize(token).codePointAt(0) === 61 ? 1 : 2;
  }
  function onexitsetextheading() {
    this.data.setextHeadingSlurpLineEnding = void 0;
  }
  function onenterdata(token) {
    const node2 = this.stack[this.stack.length - 1];
    const siblings = node2.children;
    let tail = siblings[siblings.length - 1];
    if (!tail || tail.type !== "text") {
      tail = text4();
      tail.position = {
        start: point2(token.start),
        // @ts-expect-error: we’ll add `end` later.
        end: void 0
      };
      siblings.push(tail);
    }
    this.stack.push(tail);
  }
  function onexitdata(token) {
    const tail = this.stack.pop();
    tail.value += this.sliceSerialize(token);
    tail.position.end = point2(token.end);
  }
  function onexitlineending(token) {
    const context = this.stack[this.stack.length - 1];
    if (this.data.atHardBreak) {
      const tail = context.children[context.children.length - 1];
      tail.position.end = point2(token.end);
      this.data.atHardBreak = void 0;
      return;
    }
    if (!this.data.setextHeadingSlurpLineEnding && config.canContainEols.includes(context.type)) {
      onenterdata.call(this, token);
      onexitdata.call(this, token);
    }
  }
  function onexithardbreak() {
    this.data.atHardBreak = true;
  }
  function onexithtmlflow() {
    const data2 = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    node2.value = data2;
  }
  function onexithtmltext() {
    const data2 = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    node2.value = data2;
  }
  function onexitcodetext() {
    const data2 = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    node2.value = data2;
  }
  function onexitlink() {
    const node2 = this.stack[this.stack.length - 1];
    if (this.data.inReference) {
      const referenceType = this.data.referenceType || "shortcut";
      node2.type += "Reference";
      node2.referenceType = referenceType;
      delete node2.url;
      delete node2.title;
    } else {
      delete node2.identifier;
      delete node2.label;
    }
    this.data.referenceType = void 0;
  }
  function onexitimage() {
    const node2 = this.stack[this.stack.length - 1];
    if (this.data.inReference) {
      const referenceType = this.data.referenceType || "shortcut";
      node2.type += "Reference";
      node2.referenceType = referenceType;
      delete node2.url;
      delete node2.title;
    } else {
      delete node2.identifier;
      delete node2.label;
    }
    this.data.referenceType = void 0;
  }
  function onexitlabeltext(token) {
    const string3 = this.sliceSerialize(token);
    const ancestor = this.stack[this.stack.length - 2];
    ancestor.label = decodeString(string3);
    ancestor.identifier = normalizeIdentifier(string3).toLowerCase();
  }
  function onexitlabel() {
    const fragment = this.stack[this.stack.length - 1];
    const value = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    this.data.inReference = true;
    if (node2.type === "link") {
      const children = fragment.children;
      node2.children = children;
    } else {
      node2.alt = value;
    }
  }
  function onexitresourcedestinationstring() {
    const data2 = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    node2.url = data2;
  }
  function onexitresourcetitlestring() {
    const data2 = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    node2.title = data2;
  }
  function onexitresource() {
    this.data.inReference = void 0;
  }
  function onenterreference() {
    this.data.referenceType = "collapsed";
  }
  function onexitreferencestring(token) {
    const label = this.resume();
    const node2 = this.stack[this.stack.length - 1];
    node2.label = label;
    node2.identifier = normalizeIdentifier(this.sliceSerialize(token)).toLowerCase();
    this.data.referenceType = "full";
  }
  function onexitcharacterreferencemarker(token) {
    this.data.characterReferenceType = token.type;
  }
  function onexitcharacterreferencevalue(token) {
    const data2 = this.sliceSerialize(token);
    const type = this.data.characterReferenceType;
    let value;
    if (type) {
      value = decodeNumericCharacterReference(data2, type === "characterReferenceMarkerNumeric" ? 10 : 16);
      this.data.characterReferenceType = void 0;
    } else {
      const result = decodeNamedCharacterReference(data2);
      value = result;
    }
    const tail = this.stack[this.stack.length - 1];
    tail.value += value;
  }
  function onexitcharacterreference(token) {
    const tail = this.stack.pop();
    tail.position.end = point2(token.end);
  }
  function onexitautolinkprotocol(token) {
    onexitdata.call(this, token);
    const node2 = this.stack[this.stack.length - 1];
    node2.url = this.sliceSerialize(token);
  }
  function onexitautolinkemail(token) {
    onexitdata.call(this, token);
    const node2 = this.stack[this.stack.length - 1];
    node2.url = "mailto:" + this.sliceSerialize(token);
  }
  function blockQuote2() {
    return {
      type: "blockquote",
      children: [],
      position: void 0
    };
  }
  function codeFlow() {
    return {
      type: "code",
      lang: null,
      meta: null,
      value: "",
      position: void 0
    };
  }
  function codeText2() {
    return {
      type: "inlineCode",
      value: "",
      position: void 0
    };
  }
  function definition2() {
    return {
      type: "definition",
      identifier: "",
      label: null,
      title: null,
      url: "",
      position: void 0
    };
  }
  function emphasis() {
    return {
      type: "emphasis",
      children: [],
      position: void 0
    };
  }
  function heading() {
    return {
      type: "heading",
      // @ts-expect-error `depth` will be set later.
      depth: 0,
      children: [],
      position: void 0
    };
  }
  function hardBreak() {
    return {
      type: "break",
      position: void 0
    };
  }
  function html() {
    return {
      type: "html",
      value: "",
      position: void 0
    };
  }
  function image() {
    return {
      type: "image",
      title: null,
      url: "",
      alt: null,
      position: void 0
    };
  }
  function link() {
    return {
      type: "link",
      title: null,
      url: "",
      children: [],
      position: void 0
    };
  }
  function list2(token) {
    return {
      type: "list",
      ordered: token.type === "listOrdered",
      start: null,
      spread: token._spread,
      children: [],
      position: void 0
    };
  }
  function listItem(token) {
    return {
      type: "listItem",
      spread: token._spread,
      checked: null,
      children: [],
      position: void 0
    };
  }
  function paragraph() {
    return {
      type: "paragraph",
      children: [],
      position: void 0
    };
  }
  function strong() {
    return {
      type: "strong",
      children: [],
      position: void 0
    };
  }
  function text4() {
    return {
      type: "text",
      value: "",
      position: void 0
    };
  }
  function thematicBreak2() {
    return {
      type: "thematicBreak",
      position: void 0
    };
  }
}
function point2(d) {
  return {
    line: d.line,
    column: d.column,
    offset: d.offset
  };
}
function configure(combined, extensions) {
  let index2 = -1;
  while (++index2 < extensions.length) {
    const value = extensions[index2];
    if (Array.isArray(value)) {
      configure(combined, value);
    } else {
      extension(combined, value);
    }
  }
}
function extension(combined, extension2) {
  let key;
  for (key in extension2) {
    if (own2.call(extension2, key)) {
      switch (key) {
        case "canContainEols": {
          const right = extension2[key];
          if (right) {
            combined[key].push(...right);
          }
          break;
        }
        case "transforms": {
          const right = extension2[key];
          if (right) {
            combined[key].push(...right);
          }
          break;
        }
        case "afterExit":
        case "beforeEnter": {
          const right = extension2[key];
          if (right) {
            combined[key].push(right);
          }
          break;
        }
        case "enter":
        case "exit": {
          const right = extension2[key];
          if (right) {
            Object.assign(combined[key], right);
          }
          break;
        }
      }
    }
  }
}
function defaultOnError(left, right) {
  if (left) {
    throw new Error("Cannot close `" + left.type + "` (" + stringifyPosition({
      start: left.start,
      end: left.end
    }) + "): a different token (`" + right.type + "`, " + stringifyPosition({
      start: right.start,
      end: right.end
    }) + ") is open");
  }
  throw new Error("Cannot close document, a token (`" + right.type + "`, " + stringifyPosition({
    start: right.start,
    end: right.end
  }) + ") is still open");
}
function ccount(value, character) {
  const source = String(value);
  if (typeof character !== "string") {
    throw new TypeError("Expected character");
  }
  let count = 0;
  let index2 = source.indexOf(character);
  while (index2 !== -1) {
    count++;
    index2 = source.indexOf(character, index2 + character.length);
  }
  return count;
}
function ok() {
}
function escapeStringRegexp(string3) {
  if (typeof string3 !== "string") {
    throw new TypeError("Expected a string");
  }
  return string3.replace(/[|\\{}()[\]^$+*?.]/g, "\\$&").replace(/-/g, "\\x2d");
}
var convert = (
  // Note: overloads in JSDoc can’t yet use different `@template`s.
  /**
   * @type {(
   *   (<Condition extends string>(test: Condition) => (node: unknown, index?: number | null | undefined, parent?: Parent | null | undefined, context?: unknown) => node is Node & {type: Condition}) &
   *   (<Condition extends Props>(test: Condition) => (node: unknown, index?: number | null | undefined, parent?: Parent | null | undefined, context?: unknown) => node is Node & Condition) &
   *   (<Condition extends TestFunction>(test: Condition) => (node: unknown, index?: number | null | undefined, parent?: Parent | null | undefined, context?: unknown) => node is Node & Predicate<Condition, Node>) &
   *   ((test?: null | undefined) => (node?: unknown, index?: number | null | undefined, parent?: Parent | null | undefined, context?: unknown) => node is Node) &
   *   ((test?: Test) => Check)
   * )}
   */
  /**
   * @param {Test} [test]
   * @returns {Check}
   */
  (function(test) {
    if (test === null || test === void 0) {
      return ok2;
    }
    if (typeof test === "function") {
      return castFactory(test);
    }
    if (typeof test === "object") {
      return Array.isArray(test) ? anyFactory(test) : (
        // Cast because `ReadonlyArray` goes into the above but `isArray`
        // narrows to `Array`.
        propertiesFactory(
          /** @type {Props} */
          test
        )
      );
    }
    if (typeof test === "string") {
      return typeFactory(test);
    }
    throw new Error("Expected function, string, or object as test");
  })
);
function anyFactory(tests) {
  const checks = [];
  let index2 = -1;
  while (++index2 < tests.length) {
    checks[index2] = convert(tests[index2]);
  }
  return castFactory(any);
  function any(...parameters) {
    let index3 = -1;
    while (++index3 < checks.length) {
      if (checks[index3].apply(this, parameters)) return true;
    }
    return false;
  }
}
function propertiesFactory(check) {
  const checkAsRecord = (
    /** @type {Record<string, unknown>} */
    check
  );
  return castFactory(all2);
  function all2(node2) {
    const nodeAsRecord = (
      /** @type {Record<string, unknown>} */
      /** @type {unknown} */
      node2
    );
    let key;
    for (key in check) {
      if (nodeAsRecord[key] !== checkAsRecord[key]) return false;
    }
    return true;
  }
}
function typeFactory(check) {
  return castFactory(type);
  function type(node2) {
    return node2 && node2.type === check;
  }
}
function castFactory(testFunction) {
  return check;
  function check(value, index2, parent) {
    return Boolean(
      looksLikeANode(value) && testFunction.call(
        this,
        value,
        typeof index2 === "number" ? index2 : void 0,
        parent || void 0
      )
    );
  }
}
function ok2() {
  return true;
}
function looksLikeANode(value) {
  return value !== null && typeof value === "object" && "type" in value;
}
function color(d) {
  return d;
}
var empty = [];
var CONTINUE = true;
var EXIT = false;
var SKIP = "skip";
function visitParents(tree, testOrEnterOrVisitors, enterOrVisitorsOrReverse, reverse) {
  if (!tree || typeof tree !== "object") {
    throw new Error("Unexpected value `" + tree + "` for `tree`, expected node");
  }
  let preorder = true;
  let check;
  let visitors;
  let enter;
  let exit3;
  if (typeof enterOrVisitorsOrReverse === "function" || enterOrVisitorsOrReverse && typeof enterOrVisitorsOrReverse === "object") {
    check = /** @type {Test} */
    testOrEnterOrVisitors;
    visitors = enterOrVisitorsOrReverse;
    if (reverse) preorder = false;
  } else {
    visitors = /** @type {Visitors | Visitor} */
    testOrEnterOrVisitors;
    if (enterOrVisitorsOrReverse) preorder = false;
  }
  if (typeof visitors === "function") {
    enter = visitors;
  } else if (visitors && typeof visitors === "object") {
    if (visitors.enter === null || visitors.enter === void 0) {
    } else if (typeof visitors.enter === "function") {
      enter = visitors.enter;
    } else {
      throw new Error(
        "Unexpected value `" + visitors.enter + "` for `visitors.enter`, expected optional visitor"
      );
    }
    if (typeof visitors.exit === "function") {
      exit3 = visitors.exit;
    } else {
      throw new Error(
        "Unexpected value `" + visitors.exit + "` for `visitors.exit`, expected visitor (pass a visitor directly if you only want an enter visitor)"
      );
    }
  } else {
    throw new Error(
      "Unexpected value `" + visitors + "` for `enter` or `visitors`, expected visitor or object with visitors"
    );
  }
  const is2 = convert(check);
  const step = preorder ? 1 : -1;
  factory(tree, void 0, [])();
  function factory(node2, index2, parents) {
    const value = (
      /** @type {Record<string, unknown>} */
      node2 && typeof node2 === "object" ? node2 : {}
    );
    if (typeof value.type === "string") {
      const name = (
        // `hast`
        typeof value.tagName === "string" ? value.tagName : (
          // `xast`
          typeof value.name === "string" ? value.name : void 0
        )
      );
      Object.defineProperty(visit, "name", {
        value: "node (" + color(node2.type + (name ? "<" + name + ">" : "")) + ")"
      });
    }
    return visit;
    function visit() {
      const matches = !check || is2(node2, index2, parents[parents.length - 1] || void 0);
      let result = empty;
      if (enter && matches) {
        result = toResult(enter(node2, parents, index2));
        if (result[0] === EXIT) {
          return result;
        }
      }
      if ("children" in node2 && node2.children) {
        const nodeAsParent = (
          /** @type {UnistParent} */
          node2
        );
        if (nodeAsParent.children && result[0] !== SKIP) {
          let offset = (preorder ? -1 : nodeAsParent.children.length) + step;
          const grandparents = [...parents, nodeAsParent];
          while (offset > -1 && offset < nodeAsParent.children.length) {
            const child = nodeAsParent.children[offset];
            const subresult = factory(child, offset, grandparents)();
            if (subresult[0] === EXIT) {
              return subresult;
            }
            offset = typeof subresult[1] === "number" ? subresult[1] : offset + step;
          }
        }
      }
      if (exit3 && matches) {
        const exitResult = toResult(exit3(node2, parents, index2));
        if (exitResult[0] === SKIP) {
          throw new Error(
            "Unexpected value `" + exitResult[0] + "` from `exit`, expected `CONTINUE`, `EXIT`, index, or nothing"
          );
        }
        if (exitResult[0] === EXIT || typeof exitResult[1] === "number") {
          return exitResult;
        }
      }
      return result;
    }
  }
}
function toResult(value) {
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value === "number") {
    return [CONTINUE, value];
  }
  return value === null || value === void 0 ? empty : [value];
}
function findAndReplace(tree, list2, options) {
  const settings = options || {};
  const ignored = convert(settings.ignore || []);
  const pairs = toPairs(list2);
  let pairIndex = -1;
  while (++pairIndex < pairs.length) {
    visitParents(tree, visitor);
  }
  function visitor(node2, parents, index2) {
    if (node2.type === "text" && typeof index2 === "number") {
      return handler(node2, parents, index2);
    }
    if (ignored(node2, index2, parents[parents.length - 1])) return SKIP;
  }
  function handler(node2, parents, index2) {
    const parent = parents[parents.length - 1];
    const find2 = pairs[pairIndex][0];
    const replace2 = pairs[pairIndex][1];
    let start2 = 0;
    let change = false;
    let nodes = [];
    find2.lastIndex = 0;
    let match = find2.exec(node2.value);
    while (match) {
      const position2 = match.index;
      const matchObject = {
        index: match.index,
        input: match.input,
        stack: [...parents, node2]
      };
      let value = replace2(...match, matchObject);
      if (typeof value === "string") {
        value = value.length > 0 ? { type: "text", value } : void 0;
      }
      if (value !== false) {
        if (start2 !== position2) {
          add({ type: "text", value: node2.value.slice(start2, position2) });
        }
        if (Array.isArray(value)) {
          for (const child of value) add(child);
        } else if (value) {
          add(value);
        }
        start2 = position2 + match[0].length;
        change = true;
      }
      if (value === false || match[0].length === 0) {
        const code2 = node2.value.codePointAt(position2) || 0;
        find2.lastIndex = position2 + (/[uv]/.test(find2.flags) && code2 > 65535 ? 2 : 1);
      }
      if (!find2.global) {
        break;
      }
      match = find2.exec(node2.value);
    }
    if (change) {
      if (start2 < node2.value.length) {
        add({ type: "text", value: node2.value.slice(start2) });
      }
      parent.children.splice(index2, 1, ...nodes);
    } else {
      nodes = [node2];
    }
    return index2 + nodes.length;
    function add(child) {
      const previous3 = nodes[nodes.length - 1];
      if (previous3 && previous3.type === "text" && child.type === "text") {
        previous3.value += child.value;
      } else {
        nodes.push(child);
      }
    }
  }
}
function toPairs(tupleOrList) {
  if (!Array.isArray(tupleOrList)) {
    throw new TypeError("Expected find and replace tuple or list of tuples");
  }
  const result = [];
  const list2 = !tupleOrList[0] || Array.isArray(tupleOrList[0]) ? (
    /** @type {FindAndReplaceList} */
    tupleOrList
  ) : [
    /** @type {FindAndReplaceTuple} */
    tupleOrList
  ];
  let index2 = -1;
  while (++index2 < list2.length) {
    const tuple = list2[index2];
    result.push([toExpression(tuple[0]), toFunction(tuple[1])]);
  }
  return result;
}
function toExpression(find2) {
  return typeof find2 === "string" ? new RegExp(escapeStringRegexp(find2), "g") : find2;
}
function toFunction(replace2) {
  return typeof replace2 === "function" ? replace2 : function() {
    return replace2;
  };
}
function gfmAutolinkLiteralFromMarkdown() {
  return {
    transforms: [transformGfmAutolinkLiterals],
    enter: {
      literalAutolink: enterLiteralAutolink,
      literalAutolinkEmail: enterLiteralAutolinkValue,
      literalAutolinkHttp: enterLiteralAutolinkValue,
      literalAutolinkWww: enterLiteralAutolinkValue
    },
    exit: {
      literalAutolink: exitLiteralAutolink,
      literalAutolinkEmail: exitLiteralAutolinkEmail,
      literalAutolinkHttp: exitLiteralAutolinkHttp,
      literalAutolinkWww: exitLiteralAutolinkWww
    }
  };
}
function enterLiteralAutolink(token) {
  this.enter(
    { type: "link", title: null, url: "", children: [], position: void 0 },
    token
  );
}
function enterLiteralAutolinkValue(token) {
  this.config.enter.autolinkProtocol.call(this, token);
}
function exitLiteralAutolinkHttp(token) {
  this.config.exit.autolinkProtocol.call(this, token);
}
function exitLiteralAutolinkWww(token) {
  this.config.exit.data.call(this, token);
  const node2 = this.stack[this.stack.length - 1];
  ok(node2.type === "link");
  node2.url = "http://" + this.sliceSerialize(token);
}
function exitLiteralAutolinkEmail(token) {
  this.config.exit.autolinkEmail.call(this, token);
}
function exitLiteralAutolink(token) {
  this.exit(token);
}
function transformGfmAutolinkLiterals(tree) {
  findAndReplace(
    tree,
    [
      [
        /(?<![\da-z])(https?:\/\/|www(?=\.))([\w-]*\.[\w\-.]*)([^\t\n\r ]*)/gi,
        findUrl
      ],
      [
        /(?<![\w+\-.@])xmpp:([\w+\-.]+)@([\w-]+(?:\.[\w-]+)+)(\/(?:[\w\-/]|\.(?=[\dA-Za-z]))*)?/g,
        findXmpp
      ],
      [/(?<![\w+\-.@])mailto:([\w+\-.]+)@([\w-]+(?:\.[\w-]+)+)/g, findMailto],
      [
        /(?<![\w+\-.]|(?:^|[^\d@A-Za-z])(?:mailto|xmpp):)([\w+\-.]+)@([\w-]+(?:\.[\w-]+)+)/g,
        findEmail
      ]
    ],
    { ignore: ["link", "linkReference"] }
  );
}
function findUrl(_2, protocol, domain2, path2, match) {
  if (!previous2(match)) {
    return false;
  }
  let prefix = "";
  if (/^w/i.test(protocol)) {
    domain2 = protocol + domain2;
    protocol = "";
    prefix = "http://";
  }
  if (unicodePunctuation(domain2.charCodeAt(0)) || !isCorrectDomain(domain2)) {
    return false;
  }
  const parts = splitUrl(domain2 + path2);
  const result = {
    type: "link",
    title: null,
    url: prefix + protocol + parts[0],
    children: [{ type: "text", value: protocol + parts[0], position: void 0 }],
    position: void 0
  };
  if (parts[1]) {
    return [result, { type: "text", value: parts[1], position: void 0 }];
  }
  return result;
}
function findEmail(_2, atext, label) {
  if (/[\d\-_]$/.test(label)) {
    return false;
  }
  return {
    type: "link",
    title: null,
    url: "mailto:" + atext + "@" + label,
    children: [{ type: "text", value: atext + "@" + label, position: void 0 }],
    position: void 0
  };
}
function findMailto(_2, atext, label) {
  if (/[\d\-_]$/.test(label)) {
    return false;
  }
  const value = "mailto:" + atext + "@" + label;
  return {
    type: "link",
    title: null,
    url: value,
    children: [{ type: "text", value, position: void 0 }],
    position: void 0
  };
}
function findXmpp(matchValue, atext, label, resource, match) {
  if (/[\d\-_]$/.test(label) || resource && (!/[A-Za-z]$/.test(resource) || match.input.charAt(match.index + matchValue.length) === "@")) {
    return false;
  }
  const value = "xmpp:" + atext + "@" + label + (resource || "");
  return {
    type: "link",
    title: null,
    url: value,
    children: [{ type: "text", value, position: void 0 }],
    position: void 0
  };
}
function isCorrectDomain(domain2) {
  const parts = domain2.split(".");
  if (parts.length < 2 || parts[parts.length - 1] && (/_/.test(parts[parts.length - 1]) || !/[\dA-Za-z]/.test(parts[parts.length - 1])) || parts[parts.length - 2] && (/_/.test(parts[parts.length - 2]) || !/[\dA-Za-z]/.test(parts[parts.length - 2]))) {
    return false;
  }
  return true;
}
function splitUrl(url) {
  let index2 = url.length;
  while (index2 > 0) {
    const code2 = url.charCodeAt(index2 - 1);
    if (code2 === 33 || code2 === 34 || code2 === 38 || code2 === 39 || code2 === 41 || code2 === 44 || code2 === 46 || code2 === 58 || code2 === 59 || code2 === 60 || code2 === 62 || code2 === 63 || code2 === 93 || code2 === 125) {
      index2--;
    } else {
      break;
    }
  }
  if (index2 === url.length) {
    return [url, void 0];
  }
  let trail2 = url.slice(index2);
  url = url.slice(0, index2);
  let closingParenIndex = trail2.indexOf(")");
  const openingParens = ccount(url, "(");
  let closingParens = ccount(url, ")");
  while (closingParenIndex !== -1 && openingParens > closingParens) {
    url += trail2.slice(0, closingParenIndex + 1);
    trail2 = trail2.slice(closingParenIndex + 1);
    closingParenIndex = trail2.indexOf(")");
    closingParens++;
  }
  return [url, trail2];
}
function previous2(match) {
  const code2 = match.input.charCodeAt(match.index - 1);
  return match.index === 0 || unicodeWhitespace(code2) || unicodePunctuation(code2);
}
footnoteReference.peek = footnoteReferencePeek;
function enterFootnoteCallString() {
  this.buffer();
}
function enterFootnoteCall(token) {
  this.enter({ type: "footnoteReference", identifier: "", label: "" }, token);
}
function enterFootnoteDefinitionLabelString() {
  this.buffer();
}
function enterFootnoteDefinition(token) {
  this.enter(
    { type: "footnoteDefinition", identifier: "", label: "", children: [] },
    token
  );
}
function exitFootnoteCallString(token) {
  const label = this.resume();
  const node2 = this.stack[this.stack.length - 1];
  ok(node2.type === "footnoteReference");
  node2.identifier = normalizeIdentifier(
    this.sliceSerialize(token)
  ).toLowerCase();
  node2.label = label;
}
function exitFootnoteCall(token) {
  this.exit(token);
}
function exitFootnoteDefinitionLabelString(token) {
  const label = this.resume();
  const node2 = this.stack[this.stack.length - 1];
  ok(node2.type === "footnoteDefinition");
  node2.identifier = normalizeIdentifier(
    this.sliceSerialize(token)
  ).toLowerCase();
  node2.label = label;
}
function exitFootnoteDefinition(token) {
  this.exit(token);
}
function footnoteReferencePeek() {
  return "[";
}
function footnoteReference(node2, _2, state2, info) {
  const tracker = state2.createTracker(info);
  let value = tracker.move("[^");
  const exit3 = state2.enter("footnoteReference");
  const subexit = state2.enter("reference");
  value += tracker.move(
    state2.safe(state2.associationId(node2), { after: "]", before: value })
  );
  subexit();
  exit3();
  value += tracker.move("]");
  return value;
}
function gfmFootnoteFromMarkdown() {
  return {
    enter: {
      gfmFootnoteCallString: enterFootnoteCallString,
      gfmFootnoteCall: enterFootnoteCall,
      gfmFootnoteDefinitionLabelString: enterFootnoteDefinitionLabelString,
      gfmFootnoteDefinition: enterFootnoteDefinition
    },
    exit: {
      gfmFootnoteCallString: exitFootnoteCallString,
      gfmFootnoteCall: exitFootnoteCall,
      gfmFootnoteDefinitionLabelString: exitFootnoteDefinitionLabelString,
      gfmFootnoteDefinition: exitFootnoteDefinition
    }
  };
}
handleDelete.attention = attentionDelete;
handleDelete.peek = peekDelete;
function gfmStrikethroughFromMarkdown() {
  return {
    canContainEols: ["delete"],
    enter: { strikethrough: enterStrikethrough },
    exit: { strikethrough: exitStrikethrough }
  };
}
function enterStrikethrough(token) {
  this.enter({ type: "delete", children: [], position: void 0 }, token);
}
function exitStrikethrough(token) {
  this.exit(token);
}
function handleDelete(node2, _2, state2, info) {
  const tracker = state2.createTracker(info);
  const sequence = state2.stack.includes("strikethrough") ? "~" : "~~";
  const exit3 = state2.enter("strikethrough");
  let value = tracker.move(sequence);
  value += state2.containerPhrasing(node2, {
    ...tracker.current(),
    before: value,
    after: "~"
  });
  value += tracker.move(sequence);
  exit3();
  return value;
}
function attentionDelete() {
  return { construct: "strikethrough", markers: ["~"], sizes: [2, 1] };
}
function peekDelete() {
  return "~";
}
function gfmTableFromMarkdown() {
  return {
    enter: {
      table: enterTable,
      tableData: enterCell,
      tableHeader: enterCell,
      tableRow: enterRow
    },
    exit: {
      codeText: exitCodeText,
      table: exitTable,
      tableData: exit2,
      tableHeader: exit2,
      tableRow: exit2
    }
  };
}
function enterTable(token) {
  const align = token._align;
  ok(align, "expected `_align` on table");
  this.enter(
    {
      type: "table",
      align: align.map(function(d) {
        return d === "none" ? null : d;
      }),
      children: [],
      position: void 0
    },
    token
  );
  this.data.inTable = true;
}
function exitTable(token) {
  this.exit(token);
  this.data.inTable = void 0;
}
function enterRow(token) {
  this.enter({ type: "tableRow", children: [], position: void 0 }, token);
}
function exit2(token) {
  this.exit(token);
}
function enterCell(token) {
  this.enter({ type: "tableCell", children: [], position: void 0 }, token);
}
function exitCodeText(token) {
  let value = this.resume();
  if (this.data.inTable) {
    value = value.replace(/\\([\\|])/g, replace);
  }
  const node2 = this.stack[this.stack.length - 1];
  ok(node2.type === "inlineCode");
  node2.value = value;
  this.exit(token);
}
function replace($0, $1) {
  return $1 === "|" ? $1 : $0;
}
function gfmTaskListItemFromMarkdown() {
  return {
    exit: {
      taskListCheckValueChecked: exitCheck,
      taskListCheckValueUnchecked: exitCheck,
      paragraph: exitParagraphWithTaskListItem
    }
  };
}
function exitCheck(token) {
  const node2 = this.stack[this.stack.length - 2];
  ok(node2.type === "listItem");
  node2.checked = token.type === "taskListCheckValueChecked";
}
function exitParagraphWithTaskListItem(token) {
  const parent = this.stack[this.stack.length - 2];
  if (parent && parent.type === "listItem" && typeof parent.checked === "boolean") {
    const node2 = this.stack[this.stack.length - 1];
    ok(node2.type === "paragraph");
    const head = node2.children[0];
    if (head && head.type === "text") {
      const siblings = parent.children;
      let index2 = -1;
      let firstParagraph;
      while (++index2 < siblings.length) {
        const sibling = siblings[index2];
        if (sibling.type === "paragraph") {
          firstParagraph = sibling;
          break;
        }
      }
      if (firstParagraph === node2) {
        head.value = head.value.slice(1);
        if (head.value.length === 0) {
          node2.children.shift();
        } else if (node2.position && head.position && typeof head.position.start.offset === "number") {
          head.position.start.column++;
          head.position.start.offset++;
          node2.position.start = { ...head.position.start };
        }
      }
    }
  }
  this.exit(token);
}
function gfmFromMarkdown() {
  return [
    gfmAutolinkLiteralFromMarkdown(),
    gfmFootnoteFromMarkdown(),
    gfmStrikethroughFromMarkdown(),
    gfmTableFromMarkdown(),
    gfmTaskListItemFromMarkdown()
  ];
}
var codes = (
  /** @type {const} */
  {
    carriageReturn: -5,
    lineFeed: -4,
    carriageReturnLineFeed: -3,
    horizontalTab: -2,
    virtualSpace: -1,
    eof: null,
    nul: 0,
    soh: 1,
    stx: 2,
    etx: 3,
    eot: 4,
    enq: 5,
    ack: 6,
    bel: 7,
    bs: 8,
    ht: 9,
    // `\t`
    lf: 10,
    // `\n`
    vt: 11,
    // `\v`
    ff: 12,
    // `\f`
    cr: 13,
    // `\r`
    so: 14,
    si: 15,
    dle: 16,
    dc1: 17,
    dc2: 18,
    dc3: 19,
    dc4: 20,
    nak: 21,
    syn: 22,
    etb: 23,
    can: 24,
    em: 25,
    sub: 26,
    esc: 27,
    fs: 28,
    gs: 29,
    rs: 30,
    us: 31,
    space: 32,
    exclamationMark: 33,
    // `!`
    quotationMark: 34,
    // `"`
    numberSign: 35,
    // `#`
    dollarSign: 36,
    // `$`
    percentSign: 37,
    // `%`
    ampersand: 38,
    // `&`
    apostrophe: 39,
    // `'`
    leftParenthesis: 40,
    // `(`
    rightParenthesis: 41,
    // `)`
    asterisk: 42,
    // `*`
    plusSign: 43,
    // `+`
    comma: 44,
    // `,`
    dash: 45,
    // `-`
    dot: 46,
    // `.`
    slash: 47,
    // `/`
    digit0: 48,
    // `0`
    digit1: 49,
    // `1`
    digit2: 50,
    // `2`
    digit3: 51,
    // `3`
    digit4: 52,
    // `4`
    digit5: 53,
    // `5`
    digit6: 54,
    // `6`
    digit7: 55,
    // `7`
    digit8: 56,
    // `8`
    digit9: 57,
    // `9`
    colon: 58,
    // `:`
    semicolon: 59,
    // `;`
    lessThan: 60,
    // `<`
    equalsTo: 61,
    // `=`
    greaterThan: 62,
    // `>`
    questionMark: 63,
    // `?`
    atSign: 64,
    // `@`
    uppercaseA: 65,
    // `A`
    uppercaseB: 66,
    // `B`
    uppercaseC: 67,
    // `C`
    uppercaseD: 68,
    // `D`
    uppercaseE: 69,
    // `E`
    uppercaseF: 70,
    // `F`
    uppercaseG: 71,
    // `G`
    uppercaseH: 72,
    // `H`
    uppercaseI: 73,
    // `I`
    uppercaseJ: 74,
    // `J`
    uppercaseK: 75,
    // `K`
    uppercaseL: 76,
    // `L`
    uppercaseM: 77,
    // `M`
    uppercaseN: 78,
    // `N`
    uppercaseO: 79,
    // `O`
    uppercaseP: 80,
    // `P`
    uppercaseQ: 81,
    // `Q`
    uppercaseR: 82,
    // `R`
    uppercaseS: 83,
    // `S`
    uppercaseT: 84,
    // `T`
    uppercaseU: 85,
    // `U`
    uppercaseV: 86,
    // `V`
    uppercaseW: 87,
    // `W`
    uppercaseX: 88,
    // `X`
    uppercaseY: 89,
    // `Y`
    uppercaseZ: 90,
    // `Z`
    leftSquareBracket: 91,
    // `[`
    backslash: 92,
    // `\`
    rightSquareBracket: 93,
    // `]`
    caret: 94,
    // `^`
    underscore: 95,
    // `_`
    graveAccent: 96,
    // `` ` ``
    lowercaseA: 97,
    // `a`
    lowercaseB: 98,
    // `b`
    lowercaseC: 99,
    // `c`
    lowercaseD: 100,
    // `d`
    lowercaseE: 101,
    // `e`
    lowercaseF: 102,
    // `f`
    lowercaseG: 103,
    // `g`
    lowercaseH: 104,
    // `h`
    lowercaseI: 105,
    // `i`
    lowercaseJ: 106,
    // `j`
    lowercaseK: 107,
    // `k`
    lowercaseL: 108,
    // `l`
    lowercaseM: 109,
    // `m`
    lowercaseN: 110,
    // `n`
    lowercaseO: 111,
    // `o`
    lowercaseP: 112,
    // `p`
    lowercaseQ: 113,
    // `q`
    lowercaseR: 114,
    // `r`
    lowercaseS: 115,
    // `s`
    lowercaseT: 116,
    // `t`
    lowercaseU: 117,
    // `u`
    lowercaseV: 118,
    // `v`
    lowercaseW: 119,
    // `w`
    lowercaseX: 120,
    // `x`
    lowercaseY: 121,
    // `y`
    lowercaseZ: 122,
    // `z`
    leftCurlyBrace: 123,
    // `{`
    verticalBar: 124,
    // `|`
    rightCurlyBrace: 125,
    // `}`
    tilde: 126,
    // `~`
    del: 127,
    // Unicode Specials block.
    byteOrderMarker: 65279,
    // Unicode Specials block.
    replacementCharacter: 65533
    // `�`
  }
);
var constants = (
  /** @type {const} */
  {
    attentionSideAfter: 2,
    // Symbol to mark an attention sequence as after content: `a*`
    attentionSideBefore: 1,
    // Symbol to mark an attention sequence as before content: `*a`
    atxHeadingOpeningFenceSizeMax: 6,
    // 6 number signs is fine, 7 isn’t.
    autolinkDomainSizeMax: 63,
    // 63 characters is fine, 64 is too many.
    autolinkSchemeSizeMax: 32,
    // 32 characters is fine, 33 is too many.
    cdataOpeningString: "CDATA[",
    // And preceded by `<![`.
    characterGroupPunctuation: 2,
    // Symbol used to indicate a character is punctuation
    characterGroupWhitespace: 1,
    // Symbol used to indicate a character is whitespace
    characterReferenceDecimalSizeMax: 7,
    // `&#9999999;`.
    characterReferenceHexadecimalSizeMax: 6,
    // `&#xff9999;`.
    characterReferenceNamedSizeMax: 31,
    // `&CounterClockwiseContourIntegral;`.
    codeFencedSequenceSizeMin: 3,
    // At least 3 ticks or tildes are needed.
    contentTypeContent: "content",
    contentTypeDocument: "document",
    contentTypeFlow: "flow",
    contentTypeString: "string",
    contentTypeText: "text",
    hardBreakPrefixSizeMin: 2,
    // At least 2 trailing spaces are needed.
    htmlBasic: 6,
    // Symbol for `<div`
    htmlCdata: 5,
    // Symbol for `<![CDATA[]]>`
    htmlComment: 2,
    // Symbol for `<!---->`
    htmlComplete: 7,
    // Symbol for `<x>`
    htmlDeclaration: 4,
    // Symbol for `<!doctype>`
    htmlInstruction: 3,
    // Symbol for `<?php?>`
    htmlRawSizeMax: 8,
    // Length of `textarea`.
    htmlRaw: 1,
    // Symbol for `<script>`
    linkResourceDestinationBalanceMax: 32,
    // See: <https://spec.commonmark.org/0.30/#link-destination>, <https://github.com/remarkjs/react-markdown/issues/658#issuecomment-984345577>
    linkReferenceSizeMax: 999,
    // See: <https://spec.commonmark.org/0.30/#link-label>
    listItemValueSizeMax: 10,
    // See: <https://spec.commonmark.org/0.30/#ordered-list-marker>
    numericBaseDecimal: 10,
    numericBaseHexadecimal: 16,
    tabSize: 4,
    // Tabs have a hard-coded size of 4, per CommonMark.
    thematicBreakMarkerCountMin: 3,
    // At least 3 asterisks, dashes, or underscores are needed.
    v8MaxSafeChunkSize: 1e4
    // V8 (and potentially others) have problems injecting giant arrays into other arrays, hence we operate in chunks.
  }
);
var types = (
  /** @type {const} */
  {
    // Generic type for data, such as in a title, a destination, etc.
    data: "data",
    // Generic type for syntactic whitespace (tabs, virtual spaces, spaces).
    // Such as, between a fenced code fence and an info string.
    whitespace: "whitespace",
    // Generic type for line endings (line feed, carriage return, carriage return +
    // line feed).
    lineEnding: "lineEnding",
    // A line ending, but ending a blank line.
    lineEndingBlank: "lineEndingBlank",
    // Generic type for whitespace (tabs, virtual spaces, spaces) at the start of a
    // line.
    linePrefix: "linePrefix",
    // Generic type for whitespace (tabs, virtual spaces, spaces) at the end of a
    // line.
    lineSuffix: "lineSuffix",
    // Whole ATX heading:
    //
    // ```markdown
    // #
    // ## Alpha
    // ### Bravo ###
    // ```
    //
    // Includes `atxHeadingSequence`, `whitespace`, `atxHeadingText`.
    atxHeading: "atxHeading",
    // Sequence of number signs in an ATX heading (`###`).
    atxHeadingSequence: "atxHeadingSequence",
    // Content in an ATX heading (`alpha`).
    // Includes text.
    atxHeadingText: "atxHeadingText",
    // Whole autolink (`<https://example.com>` or `<admin@example.com>`)
    // Includes `autolinkMarker` and `autolinkProtocol` or `autolinkEmail`.
    autolink: "autolink",
    // Email autolink w/o markers (`admin@example.com`)
    autolinkEmail: "autolinkEmail",
    // Marker around an `autolinkProtocol` or `autolinkEmail` (`<` or `>`).
    autolinkMarker: "autolinkMarker",
    // Protocol autolink w/o markers (`https://example.com`)
    autolinkProtocol: "autolinkProtocol",
    // A whole character escape (`\-`).
    // Includes `escapeMarker` and `characterEscapeValue`.
    characterEscape: "characterEscape",
    // The escaped character (`-`).
    characterEscapeValue: "characterEscapeValue",
    // A whole character reference (`&amp;`, `&#8800;`, or `&#x1D306;`).
    // Includes `characterReferenceMarker`, an optional
    // `characterReferenceMarkerNumeric`, in which case an optional
    // `characterReferenceMarkerHexadecimal`, and a `characterReferenceValue`.
    characterReference: "characterReference",
    // The start or end marker (`&` or `;`).
    characterReferenceMarker: "characterReferenceMarker",
    // Mark reference as numeric (`#`).
    characterReferenceMarkerNumeric: "characterReferenceMarkerNumeric",
    // Mark reference as numeric (`x` or `X`).
    characterReferenceMarkerHexadecimal: "characterReferenceMarkerHexadecimal",
    // Value of character reference w/o markers (`amp`, `8800`, or `1D306`).
    characterReferenceValue: "characterReferenceValue",
    // Whole fenced code:
    //
    // ````markdown
    // ```js
    // alert(1)
    // ```
    // ````
    codeFenced: "codeFenced",
    // A fenced code fence, including whitespace, sequence, info, and meta
    // (` ```js `).
    codeFencedFence: "codeFencedFence",
    // Sequence of grave accent or tilde characters (` ``` `) in a fence.
    codeFencedFenceSequence: "codeFencedFenceSequence",
    // Info word (`js`) in a fence.
    // Includes string.
    codeFencedFenceInfo: "codeFencedFenceInfo",
    // Meta words (`highlight="1"`) in a fence.
    // Includes string.
    codeFencedFenceMeta: "codeFencedFenceMeta",
    // A line of code.
    codeFlowValue: "codeFlowValue",
    // Whole indented code:
    //
    // ```markdown
    //     alert(1)
    // ```
    //
    // Includes `lineEnding`, `linePrefix`, and `codeFlowValue`.
    codeIndented: "codeIndented",
    // A text code (``` `alpha` ```).
    // Includes `codeTextSequence`, `codeTextData`, `lineEnding`, and can include
    // `codeTextPadding`.
    codeText: "codeText",
    codeTextData: "codeTextData",
    // A space or line ending right after or before a tick.
    codeTextPadding: "codeTextPadding",
    // A text code fence (` `` `).
    codeTextSequence: "codeTextSequence",
    // Whole content:
    //
    // ```markdown
    // [a]: b
    // c
    // =
    // d
    // ```
    //
    // Includes `paragraph` and `definition`.
    content: "content",
    // Whole definition:
    //
    // ```markdown
    // [micromark]: https://github.com/micromark/micromark
    // ```
    //
    // Includes `definitionLabel`, `definitionMarker`, `whitespace`,
    // `definitionDestination`, and optionally `lineEnding` and `definitionTitle`.
    definition: "definition",
    // Destination of a definition (`https://github.com/micromark/micromark` or
    // `<https://github.com/micromark/micromark>`).
    // Includes `definitionDestinationLiteral` or `definitionDestinationRaw`.
    definitionDestination: "definitionDestination",
    // Enclosed destination of a definition
    // (`<https://github.com/micromark/micromark>`).
    // Includes `definitionDestinationLiteralMarker` and optionally
    // `definitionDestinationString`.
    definitionDestinationLiteral: "definitionDestinationLiteral",
    // Markers of an enclosed definition destination (`<` or `>`).
    definitionDestinationLiteralMarker: "definitionDestinationLiteralMarker",
    // Unenclosed destination of a definition
    // (`https://github.com/micromark/micromark`).
    // Includes `definitionDestinationString`.
    definitionDestinationRaw: "definitionDestinationRaw",
    // Text in an destination (`https://github.com/micromark/micromark`).
    // Includes string.
    definitionDestinationString: "definitionDestinationString",
    // Label of a definition (`[micromark]`).
    // Includes `definitionLabelMarker` and `definitionLabelString`.
    definitionLabel: "definitionLabel",
    // Markers of a definition label (`[` or `]`).
    definitionLabelMarker: "definitionLabelMarker",
    // Value of a definition label (`micromark`).
    // Includes string.
    definitionLabelString: "definitionLabelString",
    // Marker between a label and a destination (`:`).
    definitionMarker: "definitionMarker",
    // Title of a definition (`"x"`, `'y'`, or `(z)`).
    // Includes `definitionTitleMarker` and optionally `definitionTitleString`.
    definitionTitle: "definitionTitle",
    // Marker around a title of a definition (`"`, `'`, `(`, or `)`).
    definitionTitleMarker: "definitionTitleMarker",
    // Data without markers in a title (`z`).
    // Includes string.
    definitionTitleString: "definitionTitleString",
    // Emphasis (`*alpha*`).
    // Includes `emphasisSequence` and `emphasisText`.
    emphasis: "emphasis",
    // Sequence of emphasis markers (`*` or `_`).
    emphasisSequence: "emphasisSequence",
    // Emphasis text (`alpha`).
    // Includes text.
    emphasisText: "emphasisText",
    // The character escape marker (`\`).
    escapeMarker: "escapeMarker",
    // A hard break created with a backslash (`\\n`).
    // Note: does not include the line ending.
    hardBreakEscape: "hardBreakEscape",
    // A hard break created with trailing spaces (`  \n`).
    // Does not include the line ending.
    hardBreakTrailing: "hardBreakTrailing",
    // Flow HTML:
    //
    // ```markdown
    // <div
    // ```
    //
    // Inlcudes `lineEnding`, `htmlFlowData`.
    htmlFlow: "htmlFlow",
    htmlFlowData: "htmlFlowData",
    // HTML in text (the tag in `a <i> b`).
    // Includes `lineEnding`, `htmlTextData`.
    htmlText: "htmlText",
    htmlTextData: "htmlTextData",
    // Whole image (`![alpha](bravo)`, `![alpha][bravo]`, `![alpha][]`, or
    // `![alpha]`).
    // Includes `label` and an optional `resource` or `reference`.
    image: "image",
    // Whole link label (`[*alpha*]`).
    // Includes `labelLink` or `labelImage`, `labelText`, and `labelEnd`.
    label: "label",
    // Text in an label (`*alpha*`).
    // Includes text.
    labelText: "labelText",
    // Start a link label (`[`).
    // Includes a `labelMarker`.
    labelLink: "labelLink",
    // Start an image label (`![`).
    // Includes `labelImageMarker` and `labelMarker`.
    labelImage: "labelImage",
    // Marker of a label (`[` or `]`).
    labelMarker: "labelMarker",
    // Marker to start an image (`!`).
    labelImageMarker: "labelImageMarker",
    // End a label (`]`).
    // Includes `labelMarker`.
    labelEnd: "labelEnd",
    // Whole link (`[alpha](bravo)`, `[alpha][bravo]`, `[alpha][]`, or `[alpha]`).
    // Includes `label` and an optional `resource` or `reference`.
    link: "link",
    // Whole paragraph:
    //
    // ```markdown
    // alpha
    // bravo.
    // ```
    //
    // Includes text.
    paragraph: "paragraph",
    // A reference (`[alpha]` or `[]`).
    // Includes `referenceMarker` and an optional `referenceString`.
    reference: "reference",
    // A reference marker (`[` or `]`).
    referenceMarker: "referenceMarker",
    // Reference text (`alpha`).
    // Includes string.
    referenceString: "referenceString",
    // A resource (`(https://example.com "alpha")`).
    // Includes `resourceMarker`, an optional `resourceDestination` with an optional
    // `whitespace` and `resourceTitle`.
    resource: "resource",
    // A resource destination (`https://example.com`).
    // Includes `resourceDestinationLiteral` or `resourceDestinationRaw`.
    resourceDestination: "resourceDestination",
    // A literal resource destination (`<https://example.com>`).
    // Includes `resourceDestinationLiteralMarker` and optionally
    // `resourceDestinationString`.
    resourceDestinationLiteral: "resourceDestinationLiteral",
    // A resource destination marker (`<` or `>`).
    resourceDestinationLiteralMarker: "resourceDestinationLiteralMarker",
    // A raw resource destination (`https://example.com`).
    // Includes `resourceDestinationString`.
    resourceDestinationRaw: "resourceDestinationRaw",
    // Resource destination text (`https://example.com`).
    // Includes string.
    resourceDestinationString: "resourceDestinationString",
    // A resource marker (`(` or `)`).
    resourceMarker: "resourceMarker",
    // A resource title (`"alpha"`, `'alpha'`, or `(alpha)`).
    // Includes `resourceTitleMarker` and optionally `resourceTitleString`.
    resourceTitle: "resourceTitle",
    // A resource title marker (`"`, `'`, `(`, or `)`).
    resourceTitleMarker: "resourceTitleMarker",
    // Resource destination title (`alpha`).
    // Includes string.
    resourceTitleString: "resourceTitleString",
    // Whole setext heading:
    //
    // ```markdown
    // alpha
    // bravo
    // =====
    // ```
    //
    // Includes `setextHeadingText`, `lineEnding`, `linePrefix`, and
    // `setextHeadingLine`.
    setextHeading: "setextHeading",
    // Content in a setext heading (`alpha\nbravo`).
    // Includes text.
    setextHeadingText: "setextHeadingText",
    // Underline in a setext heading, including whitespace suffix (`==`).
    // Includes `setextHeadingLineSequence`.
    setextHeadingLine: "setextHeadingLine",
    // Sequence of equals or dash characters in underline in a setext heading (`-`).
    setextHeadingLineSequence: "setextHeadingLineSequence",
    // Strong (`**alpha**`).
    // Includes `strongSequence` and `strongText`.
    strong: "strong",
    // Sequence of strong markers (`**` or `__`).
    strongSequence: "strongSequence",
    // Strong text (`alpha`).
    // Includes text.
    strongText: "strongText",
    // Whole thematic break:
    //
    // ```markdown
    // * * *
    // ```
    //
    // Includes `thematicBreakSequence` and `whitespace`.
    thematicBreak: "thematicBreak",
    // A sequence of one or more thematic break markers (`***`).
    thematicBreakSequence: "thematicBreakSequence",
    // Whole block quote:
    //
    // ```markdown
    // > a
    // >
    // > b
    // ```
    //
    // Includes `blockQuotePrefix` and flow.
    blockQuote: "blockQuote",
    // The `>` or `> ` of a block quote.
    blockQuotePrefix: "blockQuotePrefix",
    // The `>` of a block quote prefix.
    blockQuoteMarker: "blockQuoteMarker",
    // The optional ` ` of a block quote prefix.
    blockQuotePrefixWhitespace: "blockQuotePrefixWhitespace",
    // Whole ordered list:
    //
    // ```markdown
    // 1. a
    //    b
    // ```
    //
    // Includes `listItemPrefix`, flow, and optionally  `listItemIndent` on further
    // lines.
    listOrdered: "listOrdered",
    // Whole unordered list:
    //
    // ```markdown
    // - a
    //   b
    // ```
    //
    // Includes `listItemPrefix`, flow, and optionally  `listItemIndent` on further
    // lines.
    listUnordered: "listUnordered",
    // The indent of further list item lines.
    listItemIndent: "listItemIndent",
    // A marker, as in, `*`, `+`, `-`, `.`, or `)`.
    listItemMarker: "listItemMarker",
    // The thing that starts a list item, such as `1. `.
    // Includes `listItemValue` if ordered, `listItemMarker`, and
    // `listItemPrefixWhitespace` (unless followed by a line ending).
    listItemPrefix: "listItemPrefix",
    // The whitespace after a marker.
    listItemPrefixWhitespace: "listItemPrefixWhitespace",
    // The numerical value of an ordered item.
    listItemValue: "listItemValue",
    // Internal types used for subtokenizers, compiled away
    chunkDocument: "chunkDocument",
    chunkContent: "chunkContent",
    chunkFlow: "chunkFlow",
    chunkText: "chunkText",
    chunkString: "chunkString"
  }
);
var ambiguousMinimalCodePoint = 161;
var ambiguousMaximumCodePoint = 1114109;
var ambiguousRanges = [161, 161, 164, 164, 167, 168, 170, 170, 173, 174, 176, 180, 182, 186, 188, 191, 198, 198, 208, 208, 215, 216, 222, 225, 230, 230, 232, 234, 236, 237, 240, 240, 242, 243, 247, 250, 252, 252, 254, 254, 257, 257, 273, 273, 275, 275, 283, 283, 294, 295, 299, 299, 305, 307, 312, 312, 319, 322, 324, 324, 328, 331, 333, 333, 338, 339, 358, 359, 363, 363, 462, 462, 464, 464, 466, 466, 468, 468, 470, 470, 472, 472, 474, 474, 476, 476, 593, 593, 609, 609, 708, 708, 711, 711, 713, 715, 717, 717, 720, 720, 728, 731, 733, 733, 735, 735, 768, 879, 913, 929, 931, 937, 945, 961, 963, 969, 1025, 1025, 1040, 1103, 1105, 1105, 8208, 8208, 8211, 8214, 8216, 8217, 8220, 8221, 8224, 8226, 8228, 8231, 8240, 8240, 8242, 8243, 8245, 8245, 8251, 8251, 8254, 8254, 8308, 8308, 8319, 8319, 8321, 8324, 8364, 8364, 8451, 8451, 8453, 8453, 8457, 8457, 8467, 8467, 8470, 8470, 8481, 8482, 8486, 8486, 8491, 8491, 8531, 8532, 8539, 8542, 8544, 8555, 8560, 8569, 8585, 8585, 8592, 8601, 8632, 8633, 8658, 8658, 8660, 8660, 8679, 8679, 8704, 8704, 8706, 8707, 8711, 8712, 8715, 8715, 8719, 8719, 8721, 8721, 8725, 8725, 8730, 8730, 8733, 8736, 8739, 8739, 8741, 8741, 8743, 8748, 8750, 8750, 8756, 8759, 8764, 8765, 8776, 8776, 8780, 8780, 8786, 8786, 8800, 8801, 8804, 8807, 8810, 8811, 8814, 8815, 8834, 8835, 8838, 8839, 8853, 8853, 8857, 8857, 8869, 8869, 8895, 8895, 8978, 8978, 9312, 9449, 9451, 9547, 9552, 9587, 9600, 9615, 9618, 9621, 9632, 9633, 9635, 9641, 9650, 9651, 9654, 9655, 9660, 9661, 9664, 9665, 9670, 9672, 9675, 9675, 9678, 9681, 9698, 9701, 9711, 9711, 9733, 9734, 9737, 9737, 9742, 9743, 9756, 9756, 9758, 9758, 9792, 9792, 9794, 9794, 9824, 9825, 9827, 9829, 9831, 9834, 9836, 9837, 9839, 9839, 9886, 9887, 9919, 9919, 9926, 9933, 9935, 9939, 9941, 9953, 9955, 9955, 9960, 9961, 9963, 9969, 9972, 9972, 9974, 9977, 9979, 9980, 9982, 9983, 10045, 10045, 10102, 10111, 11094, 11097, 12872, 12879, 57344, 63743, 65024, 65039, 65533, 65533, 127232, 127242, 127248, 127277, 127280, 127337, 127344, 127373, 127375, 127376, 127387, 127404, 917760, 917999, 983040, 1048573, 1048576, 1114109];
var fullwidthMinimalCodePoint = 12288;
var fullwidthMaximumCodePoint = 65510;
var fullwidthRanges = [12288, 12288, 65281, 65376, 65504, 65510];
var halfwidthMinimalCodePoint = 8361;
var halfwidthMaximumCodePoint = 65518;
var halfwidthRanges = [8361, 8361, 65377, 65470, 65474, 65479, 65482, 65487, 65490, 65495, 65498, 65500, 65512, 65518];
var narrowMinimalCodePoint = 32;
var narrowMaximumCodePoint = 10630;
var narrowRanges = [32, 126, 162, 163, 165, 166, 172, 172, 175, 175, 10214, 10221, 10629, 10630];
var wideMinimalCodePoint = 4352;
var wideMaximumCodePoint = 262141;
var wideRanges = [4352, 4447, 8986, 8987, 9001, 9002, 9193, 9196, 9200, 9200, 9203, 9203, 9725, 9726, 9748, 9749, 9776, 9783, 9800, 9811, 9855, 9855, 9866, 9871, 9875, 9875, 9889, 9889, 9898, 9899, 9917, 9918, 9924, 9925, 9934, 9934, 9940, 9940, 9962, 9962, 9970, 9971, 9973, 9973, 9978, 9978, 9981, 9981, 9989, 9989, 9994, 9995, 10024, 10024, 10060, 10060, 10062, 10062, 10067, 10069, 10071, 10071, 10133, 10135, 10160, 10160, 10175, 10175, 11035, 11036, 11088, 11088, 11093, 11093, 11904, 11929, 11931, 12019, 12032, 12245, 12272, 12287, 12289, 12350, 12353, 12438, 12441, 12543, 12549, 12591, 12593, 12686, 12688, 12773, 12783, 12830, 12832, 12871, 12880, 42124, 42128, 42182, 43360, 43388, 44032, 55203, 63744, 64255, 65040, 65049, 65072, 65106, 65108, 65126, 65128, 65131, 94176, 94180, 94192, 94198, 94208, 101594, 101631, 101664, 101760, 101874, 101888, 102801, 102816, 102866, 110576, 110579, 110581, 110587, 110589, 110590, 110592, 110888, 110898, 110898, 110928, 110930, 110933, 110933, 110948, 110952, 110960, 111355, 119552, 119638, 119648, 119670, 126980, 126980, 127183, 127183, 127374, 127374, 127377, 127386, 127406, 127406, 127488, 127490, 127504, 127547, 127552, 127560, 127568, 127569, 127584, 127589, 127744, 127776, 127789, 127797, 127799, 127868, 127870, 127891, 127904, 127946, 127951, 127955, 127968, 127984, 127988, 127988, 127992, 128062, 128064, 128064, 128066, 128252, 128255, 128317, 128331, 128334, 128336, 128359, 128378, 128378, 128405, 128406, 128420, 128420, 128507, 128591, 128640, 128709, 128716, 128716, 128720, 128722, 128725, 128729, 128732, 128735, 128747, 128748, 128756, 128764, 128986, 128986, 128992, 129003, 129008, 129008, 129292, 129338, 129340, 129349, 129351, 129535, 129648, 129660, 129664, 129734, 129736, 129736, 129740, 129757, 129759, 129771, 129775, 129786, 131072, 196605, 196608, 262141];
var isInRange = (ranges, codePoint) => {
  let low = 0;
  let high = Math.floor(ranges.length / 2) - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const i = mid * 2;
    if (codePoint < ranges[i]) {
      high = mid - 1;
    } else if (codePoint > ranges[i + 1]) {
      low = mid + 1;
    } else {
      return true;
    }
  }
  return false;
};
var commonCjkCodePoint = 19968;
var [wideFastPathStart, wideFastPathEnd] = /* @__PURE__ */ findWideFastPathRange(wideRanges);
function findWideFastPathRange(ranges) {
  let fastPathStart = ranges[0];
  let fastPathEnd = ranges[1];
  for (let index2 = 0; index2 < ranges.length; index2 += 2) {
    const start2 = ranges[index2];
    const end = ranges[index2 + 1];
    if (commonCjkCodePoint >= start2 && commonCjkCodePoint <= end) {
      return [start2, end];
    }
    if (end - start2 > fastPathEnd - fastPathStart) {
      fastPathStart = start2;
      fastPathEnd = end;
    }
  }
  return [fastPathStart, fastPathEnd];
}
var isAmbiguous = (codePoint) => {
  if (codePoint < ambiguousMinimalCodePoint || codePoint > ambiguousMaximumCodePoint) {
    return false;
  }
  return isInRange(ambiguousRanges, codePoint);
};
var isFullwidth = (codePoint) => {
  if (codePoint < fullwidthMinimalCodePoint || codePoint > fullwidthMaximumCodePoint) {
    return false;
  }
  return isInRange(fullwidthRanges, codePoint);
};
var isHalfwidth = (codePoint) => {
  if (codePoint < halfwidthMinimalCodePoint || codePoint > halfwidthMaximumCodePoint) {
    return false;
  }
  return isInRange(halfwidthRanges, codePoint);
};
var isNarrow = (codePoint) => {
  if (codePoint < narrowMinimalCodePoint || codePoint > narrowMaximumCodePoint) {
    return false;
  }
  return isInRange(narrowRanges, codePoint);
};
var isWide = (codePoint) => {
  if (codePoint >= wideFastPathStart && codePoint <= wideFastPathEnd) {
    return true;
  }
  if (codePoint < wideMinimalCodePoint || codePoint > wideMaximumCodePoint) {
    return false;
  }
  return isInRange(wideRanges, codePoint);
};
function getCategory(codePoint) {
  if (isAmbiguous(codePoint)) {
    return "ambiguous";
  }
  if (isFullwidth(codePoint)) {
    return "fullwidth";
  }
  if (isHalfwidth(codePoint)) {
    return "halfwidth";
  }
  if (isNarrow(codePoint)) {
    return "narrow";
  }
  if (isWide(codePoint)) {
    return "wide";
  }
  return "neutral";
}
function validate(codePoint) {
  if (!Number.isSafeInteger(codePoint)) {
    throw new TypeError(`Expected a code point, got \`${typeof codePoint}\`.`);
  }
}
function eastAsianWidthType(codePoint) {
  validate(codePoint);
  return getCategory(codePoint);
}
function isEmoji(uc) {
  return new RegExp("^\\p{Emoji_Presentation}", "u").test(String.fromCodePoint(uc));
}
function cjkOrIvs(uc) {
  if (!uc || uc < 4352) return false;
  switch (eastAsianWidthType(uc)) {
    case "fullwidth":
    case "halfwidth":
      return true;
    case "wide":
      return !isEmoji(uc);
    case "narrow":
      return false;
    case "ambiguous":
      return 917760 <= uc && uc <= 917999 ? null : false;
    case "neutral":
      return new RegExp("^\\p{sc=Hangul}", "u").test(String.fromCodePoint(uc));
  }
}
function isCjkAmbiguousPunctuation(main, vs) {
  if (vs !== 65025 || !main || main < 8216) return false;
  return main === 8216 || main === 8217 || main === 8220 || main === 8221;
}
function nonEmojiGeneralUseVS(code2) {
  return code2 !== null && code2 >= 65024 && code2 <= 65038;
}
var unicodePunctuation2 = regexCheck2(new RegExp("\\p{P}|\\p{S}", "u"));
var unicodeWhitespace2 = regexCheck2(/\s/);
function regexCheck2(regex) {
  return check;
  function check(code2) {
    return code2 !== null && code2 > -1 && regex.test(String.fromCodePoint(code2));
  }
}
var constantsEx;
(function(_constantsEx) {
  _constantsEx.spaceOrPunctuation = 3;
  _constantsEx.cjk = 4096;
  _constantsEx.cjkPunctuation = 4098;
  _constantsEx.ivs = 8192;
  _constantsEx.cjkOrIvs = 12288;
  _constantsEx.nonEmojiGeneralUseVS = 16384;
  _constantsEx.variationSelector = 24576;
  _constantsEx.ivsToCjkRightShift = 1;
})(constantsEx || (constantsEx = {}));
function classifyCharacter2(code2) {
  if (code2 === codes.eof || markdownLineEndingOrSpace(code2) || unicodeWhitespace2(code2)) return constants.characterGroupWhitespace;
  let value = 0;
  if (code2 >= 4352) {
    if (nonEmojiGeneralUseVS(code2)) return constantsEx.nonEmojiGeneralUseVS;
    switch (cjkOrIvs(code2)) {
      case null:
        return constantsEx.ivs;
      case true:
        value |= constantsEx.cjk;
    }
  }
  if (unicodePunctuation2(code2)) value |= constants.characterGroupPunctuation;
  return value;
}
function classifyPrecedingCharacter(before, get2Previous, previous3) {
  if (!isNonEmojiGeneralUseVS(before)) return before;
  const twoPrevious = get2Previous();
  const twoBefore = classifyCharacter2(twoPrevious);
  return !twoPrevious || isUnicodeWhitespace(twoBefore) ? before : isCjkAmbiguousPunctuation(twoPrevious, previous3) ? constantsEx.cjkPunctuation : stripIvs(twoBefore);
}
function stripIvs(twoBefore) {
  return twoBefore & ~constantsEx.ivs;
}
function isUnicodeWhitespace(category) {
  return Boolean(category & constants.characterGroupWhitespace);
}
function isNonCjkPunctuation(category) {
  return (category & constantsEx.cjkPunctuation) === constants.characterGroupPunctuation;
}
function isCjk(category) {
  return Boolean(category & constantsEx.cjk);
}
function isCjkOrIvs(category) {
  return Boolean(category & constantsEx.cjkOrIvs);
}
function isNonEmojiGeneralUseVS(category) {
  return category === constantsEx.nonEmojiGeneralUseVS;
}
function isSpaceOrPunctuation(category) {
  return Boolean(category & constantsEx.spaceOrPunctuation);
}
function isCodeHighSurrogate(code2) {
  return Boolean(code2 && code2 >= 55296 && code2 <= 56319);
}
function isCodeLowSurrogate(code2) {
  return Boolean(code2 && code2 >= 56320 && code2 <= 57343);
}
function tryGetGenuinePreviousCode(code2, nowPoint, sliceSerialize) {
  if (nowPoint._bufferIndex < 2) return code2;
  const previousCandidate = sliceSerialize({
    start: {
      ...nowPoint,
      _bufferIndex: nowPoint._bufferIndex - 2
    },
    end: nowPoint
  }).codePointAt(0);
  return previousCandidate && previousCandidate >= 65536 ? previousCandidate : code2;
}
function tryGetCodeTwoBefore(previousCode, nowPoint, sliceSerialize) {
  const previousWidth = previousCode >= 65536 ? 2 : 1;
  if (nowPoint._bufferIndex < 1 + previousWidth) return null;
  const idealStart = nowPoint._bufferIndex - previousWidth - 2;
  const twoPreviousBuffer = sliceSerialize({
    start: {
      ...nowPoint,
      _bufferIndex: idealStart >= 0 ? idealStart : 0
    },
    end: {
      ...nowPoint,
      _bufferIndex: nowPoint._bufferIndex - previousWidth
    }
  });
  const twoPreviousLast = twoPreviousBuffer.charCodeAt(twoPreviousBuffer.length - 1);
  if (Number.isNaN(twoPreviousLast)) return null;
  if (twoPreviousBuffer.length < 2 || twoPreviousLast < 56320 || 57343 < twoPreviousLast) return twoPreviousLast;
  const twoPreviousCandidate = twoPreviousBuffer.codePointAt(0);
  if (twoPreviousCandidate && twoPreviousCandidate >= 65536) return twoPreviousCandidate;
  return twoPreviousLast;
}
var TwoPreviousCode = class {
  previousCode;
  nowPoint;
  sliceSerialize;
  cachedValue = void 0;
  /**
  * @see {@link tryGetCodeTwoBefore}
  *
  * @param previousCode a previous code point. Should be greater than 65,535 if it represents a [Supplementary Character](https://www.unicode.org/glossary/#supplementary_character).
  * @param nowPoint `this.now()` (`this` = `TokenizeContext`)
  * @param sliceSerialize `this.sliceSerialize` (`this` = `TokenizeContext`)
  */
  constructor(previousCode, nowPoint, sliceSerialize) {
    this.previousCode = previousCode;
    this.nowPoint = nowPoint;
    this.sliceSerialize = sliceSerialize;
  }
  /**
  * Returns the return value of {@link tryGetCodeTwoBefore}.
  *
  * If the value has not been computed yet, it will be computed and cached.
  *
  * @see {@link tryGetCodeTwoBefore}
  *
  * @returns a value greater than 65,535 if the code point two positions before represents a [Supplementary Character](https://www.unicode.org/glossary/#supplementary_character), a value less than 65,536 for a [BMP Character](https://www.unicode.org/glossary/#bmp_character), or `null` if not found
  */
  value() {
    if (this.cachedValue === void 0) this.cachedValue = tryGetCodeTwoBefore(this.previousCode, this.nowPoint, this.sliceSerialize);
    return this.cachedValue;
  }
};
function tryGetGenuineNextCode(code2, nowPoint, sliceSerialize) {
  const nextCandidate = sliceSerialize({
    start: nowPoint,
    end: {
      ...nowPoint,
      _bufferIndex: nowPoint._bufferIndex + 2
    }
  }).codePointAt(0);
  return nextCandidate && nextCandidate >= 65536 ? nextCandidate : code2;
}
var attention2 = {
  name: "attention",
  resolveAll: resolveAllAttention2,
  tokenize: tokenizeAttention2
};
function resolveAllAttention2(events, context) {
  let index2 = -1;
  let open;
  let group;
  let text4;
  let openingSequence;
  let closingSequence;
  let use;
  let nextEvents;
  let offset;
  while (++index2 < events.length) if (events[index2][0] === "enter" && events[index2][1].type === "attentionSequence" && events[index2][1]._close) {
    open = index2;
    while (open--) if (events[open][0] === "exit" && events[open][1].type === "attentionSequence" && events[open][1]._open && context.sliceSerialize(events[open][1]).charCodeAt(0) === context.sliceSerialize(events[index2][1]).charCodeAt(0)) {
      const opener = events[open][1];
      const closer = events[index2][1];
      ok(opener._size !== void 0, "expected an opening run size");
      ok(closer._size !== void 0, "expected a closing run size");
      if ((opener._close || closer._open) && closer._size % 3 && (opener._size + closer._size) % 3 === 0) continue;
      use = opener.end.offset - opener.start.offset > 1 && closer.end.offset - closer.start.offset > 1 ? 2 : 1;
      const start2 = { ...events[open][1].end };
      const end = { ...events[index2][1].start };
      movePoint2(start2, -use);
      movePoint2(end, use);
      openingSequence = {
        type: use > 1 ? types.strongSequence : types.emphasisSequence,
        start: start2,
        end: { ...events[open][1].end }
      };
      closingSequence = {
        type: use > 1 ? types.strongSequence : types.emphasisSequence,
        start: { ...events[index2][1].start },
        end
      };
      text4 = {
        type: use > 1 ? types.strongText : types.emphasisText,
        start: { ...events[open][1].end },
        end: { ...events[index2][1].start }
      };
      group = {
        type: use > 1 ? types.strong : types.emphasis,
        start: { ...openingSequence.start },
        end: { ...closingSequence.end }
      };
      events[open][1].end = { ...openingSequence.start };
      events[index2][1].start = { ...closingSequence.end };
      nextEvents = [];
      if (events[open][1].end.offset - events[open][1].start.offset) nextEvents = push(nextEvents, [[
        "enter",
        events[open][1],
        context
      ], [
        "exit",
        events[open][1],
        context
      ]]);
      nextEvents = push(nextEvents, [
        [
          "enter",
          group,
          context
        ],
        [
          "enter",
          openingSequence,
          context
        ],
        [
          "exit",
          openingSequence,
          context
        ],
        [
          "enter",
          text4,
          context
        ]
      ]);
      ok(context.parser.constructs.insideSpan.null, "expected `insideSpan` to be populated");
      nextEvents = push(nextEvents, resolveAll(context.parser.constructs.insideSpan.null, events.slice(open + 1, index2), context));
      nextEvents = push(nextEvents, [
        [
          "exit",
          text4,
          context
        ],
        [
          "enter",
          closingSequence,
          context
        ],
        [
          "exit",
          closingSequence,
          context
        ],
        [
          "exit",
          group,
          context
        ]
      ]);
      if (events[index2][1].end.offset - events[index2][1].start.offset) {
        offset = 2;
        nextEvents = push(nextEvents, [[
          "enter",
          events[index2][1],
          context
        ], [
          "exit",
          events[index2][1],
          context
        ]]);
      } else offset = 0;
      splice(events, open - 1, index2 - open + 3, nextEvents);
      index2 = open + nextEvents.length - offset - 2;
      break;
    }
  }
  index2 = -1;
  while (++index2 < events.length) if (events[index2][1].type === "attentionSequence") events[index2][1].type = "data";
  return events;
}
function tokenizeAttention2(effects, ok$1) {
  const attentionMarkers2 = this.parser.constructs.attentionMarkers.null;
  const { now, sliceSerialize, previous: tentativePrevious } = this;
  const previous3 = isCodeLowSurrogate(tentativePrevious) ? tryGetGenuinePreviousCode(tentativePrevious, now(), sliceSerialize) : tentativePrevious;
  const before = classifyCharacter2(previous3);
  const twoPrevious = new TwoPreviousCode(previous3, now(), sliceSerialize);
  const beforePrimary = classifyPrecedingCharacter(before, twoPrevious.value.bind(twoPrevious), previous3);
  let marker;
  return start2;
  function start2(code2) {
    ok(code2 === codes.asterisk || code2 === codes.underscore, "expected asterisk or underscore");
    marker = code2;
    effects.enter("attentionSequence");
    return inside(code2);
  }
  function inside(code2) {
    if (code2 === marker) {
      effects.consume(code2);
      return inside;
    }
    const token = effects.exit("attentionSequence");
    token._size = token.end.offset - token.start.offset;
    const next = isCodeHighSurrogate(code2) ? tryGetGenuineNextCode(code2, now(), sliceSerialize) : code2;
    const after = classifyCharacter2(next);
    ok(attentionMarkers2, "expected `attentionMarkers` to be populated");
    const beforeNonCjkPunctuation = isNonCjkPunctuation(beforePrimary);
    const beforeCoreAttentionMarker = previous3 === codes.asterisk || previous3 === codes.underscore;
    const beforeSpaceOrNonCjkPunctuation = beforeNonCjkPunctuation || isUnicodeWhitespace(beforePrimary) || beforeCoreAttentionMarker;
    const afterNonCjkPunctuation = isNonCjkPunctuation(after);
    const afterCoreAttentionMarker = code2 === codes.asterisk || code2 === codes.underscore;
    const afterSpaceOrNonCjkPunctuation = afterNonCjkPunctuation || isUnicodeWhitespace(after) || afterCoreAttentionMarker;
    const beforeCjkOrIvs = isCjkOrIvs(beforePrimary);
    const open = !afterSpaceOrNonCjkPunctuation || afterNonCjkPunctuation && (beforeSpaceOrNonCjkPunctuation || beforeCjkOrIvs) || attentionMarkers2.includes(code2) && code2 !== codes.asterisk && code2 !== codes.underscore;
    const close = !beforeSpaceOrNonCjkPunctuation || beforeNonCjkPunctuation && (afterSpaceOrNonCjkPunctuation || isCjk(after)) || attentionMarkers2.includes(previous3) && previous3 !== codes.asterisk && previous3 !== codes.underscore;
    token._open = Boolean(marker === codes.asterisk ? open : open && (isSpaceOrPunctuation(beforePrimary) || !close));
    token._close = Boolean(marker === codes.asterisk ? close : close && (isSpaceOrPunctuation(after) || !open));
    return ok$1(code2);
  }
}
function movePoint2(point3, offset) {
  point3.column += offset;
  point3.offset += offset;
  point3._bufferIndex += offset;
}
function cjkFriendlyExtension() {
  return {
    text: {
      [codes.asterisk]: attention2,
      [codes.underscore]: attention2
    },
    insideSpan: { null: [attention2] }
  };
}
var wwwPrefix = {
  tokenize: tokenizeWwwPrefix,
  partial: true
};
var domain = {
  tokenize: tokenizeDomain,
  partial: true
};
var path = {
  tokenize: tokenizePath,
  partial: true
};
var trail = {
  tokenize: tokenizeTrail,
  partial: true
};
var emailDomainDotTrail = {
  tokenize: tokenizeEmailDomainDotTrail,
  partial: true
};
var wwwAutolink = {
  name: "wwwAutolink",
  tokenize: tokenizeWwwAutolink,
  previous: previousWww
};
var protocolAutolink = {
  name: "protocolAutolink",
  tokenize: tokenizeProtocolAutolink,
  previous: previousProtocol
};
var emailAutolink = {
  name: "emailAutolink",
  tokenize: tokenizeEmailAutolink,
  previous: previousEmail
};
var text3 = {};
function gfmAutolinkLiteral() {
  return {
    text: text3
  };
}
var code = 48;
while (code < 123) {
  text3[code] = emailAutolink;
  code++;
  if (code === 58) code = 65;
  else if (code === 91) code = 97;
}
text3[43] = emailAutolink;
text3[45] = emailAutolink;
text3[46] = emailAutolink;
text3[95] = emailAutolink;
text3[72] = [emailAutolink, protocolAutolink];
text3[104] = [emailAutolink, protocolAutolink];
text3[87] = [emailAutolink, wwwAutolink];
text3[119] = [emailAutolink, wwwAutolink];
function tokenizeEmailAutolink(effects, ok3, nok) {
  const self = this;
  let dot;
  let data;
  return start2;
  function start2(code2) {
    if (!gfmAtext(code2) || !previousEmail.call(self, self.previous) || previousUnbalanced(self.events)) {
      return nok(code2);
    }
    effects.enter("literalAutolink");
    effects.enter("literalAutolinkEmail");
    return atext(code2);
  }
  function atext(code2) {
    if (gfmAtext(code2)) {
      effects.consume(code2);
      return atext;
    }
    if (code2 === 64) {
      effects.consume(code2);
      return emailDomain;
    }
    return nok(code2);
  }
  function emailDomain(code2) {
    if (code2 === 46) {
      return effects.check(emailDomainDotTrail, emailDomainAfter, emailDomainDot)(code2);
    }
    if (code2 === 45 || code2 === 95 || asciiAlphanumeric(code2)) {
      data = true;
      effects.consume(code2);
      return emailDomain;
    }
    return emailDomainAfter(code2);
  }
  function emailDomainDot(code2) {
    effects.consume(code2);
    dot = true;
    return emailDomain;
  }
  function emailDomainAfter(code2) {
    if (data && dot && asciiAlpha(self.previous)) {
      effects.exit("literalAutolinkEmail");
      effects.exit("literalAutolink");
      return ok3(code2);
    }
    return nok(code2);
  }
}
function tokenizeWwwAutolink(effects, ok3, nok) {
  const self = this;
  return wwwStart;
  function wwwStart(code2) {
    if (code2 !== 87 && code2 !== 119 || !previousWww.call(self, self.previous) || previousUnbalanced(self.events)) {
      return nok(code2);
    }
    effects.enter("literalAutolink");
    effects.enter("literalAutolinkWww");
    return effects.check(wwwPrefix, effects.attempt(domain, effects.attempt(path, wwwAfter), nok), nok)(code2);
  }
  function wwwAfter(code2) {
    effects.exit("literalAutolinkWww");
    effects.exit("literalAutolink");
    return ok3(code2);
  }
}
function tokenizeProtocolAutolink(effects, ok3, nok) {
  const self = this;
  let buffer = "";
  let seen = false;
  return protocolStart;
  function protocolStart(code2) {
    if ((code2 === 72 || code2 === 104) && previousProtocol.call(self, self.previous) && !previousUnbalanced(self.events)) {
      effects.enter("literalAutolink");
      effects.enter("literalAutolinkHttp");
      buffer += String.fromCodePoint(code2);
      effects.consume(code2);
      return protocolPrefixInside;
    }
    return nok(code2);
  }
  function protocolPrefixInside(code2) {
    if (asciiAlpha(code2) && buffer.length < 5) {
      buffer += String.fromCodePoint(code2);
      effects.consume(code2);
      return protocolPrefixInside;
    }
    if (code2 === 58) {
      const protocol = buffer.toLowerCase();
      if (protocol === "http" || protocol === "https") {
        effects.consume(code2);
        return protocolSlashesInside;
      }
    }
    return nok(code2);
  }
  function protocolSlashesInside(code2) {
    if (code2 === 47) {
      effects.consume(code2);
      if (seen) {
        return afterProtocol;
      }
      seen = true;
      return protocolSlashesInside;
    }
    return nok(code2);
  }
  function afterProtocol(code2) {
    return code2 === null || asciiControl(code2) || markdownLineEndingOrSpace(code2) || unicodeWhitespace(code2) || unicodePunctuation(code2) ? nok(code2) : effects.attempt(domain, effects.attempt(path, protocolAfter), nok)(code2);
  }
  function protocolAfter(code2) {
    effects.exit("literalAutolinkHttp");
    effects.exit("literalAutolink");
    return ok3(code2);
  }
}
function tokenizeWwwPrefix(effects, ok3, nok) {
  let size = 0;
  return wwwPrefixInside;
  function wwwPrefixInside(code2) {
    if ((code2 === 87 || code2 === 119) && size < 3) {
      size++;
      effects.consume(code2);
      return wwwPrefixInside;
    }
    if (code2 === 46 && size === 3) {
      effects.consume(code2);
      return wwwPrefixAfter;
    }
    return nok(code2);
  }
  function wwwPrefixAfter(code2) {
    return code2 === null ? nok(code2) : ok3(code2);
  }
}
function tokenizeDomain(effects, ok3, nok) {
  let underscoreInLastSegment;
  let underscoreInLastLastSegment;
  let seen;
  return domainInside;
  function domainInside(code2) {
    if (code2 === 46 || code2 === 95) {
      return effects.check(trail, domainAfter, domainAtPunctuation)(code2);
    }
    if (code2 === null || markdownLineEndingOrSpace(code2) || unicodeWhitespace(code2) || code2 !== 45 && unicodePunctuation(code2)) {
      return domainAfter(code2);
    }
    seen = true;
    effects.consume(code2);
    return domainInside;
  }
  function domainAtPunctuation(code2) {
    if (code2 === 95) {
      underscoreInLastSegment = true;
    } else {
      underscoreInLastLastSegment = underscoreInLastSegment;
      underscoreInLastSegment = void 0;
    }
    effects.consume(code2);
    return domainInside;
  }
  function domainAfter(code2) {
    if (underscoreInLastLastSegment || underscoreInLastSegment || !seen) {
      return nok(code2);
    }
    return ok3(code2);
  }
}
function tokenizePath(effects, ok3) {
  let sizeOpen = 0;
  let sizeClose = 0;
  return pathInside;
  function pathInside(code2) {
    if (code2 === 40) {
      sizeOpen++;
      effects.consume(code2);
      return pathInside;
    }
    if (code2 === 41 && sizeClose < sizeOpen) {
      return pathAtPunctuation(code2);
    }
    if (code2 === 33 || code2 === 34 || code2 === 38 || code2 === 39 || code2 === 41 || code2 === 42 || code2 === 44 || code2 === 46 || code2 === 58 || code2 === 59 || code2 === 60 || code2 === 63 || code2 === 93 || code2 === 95 || code2 === 126) {
      return effects.check(trail, ok3, pathAtPunctuation)(code2);
    }
    if (code2 === null || markdownLineEndingOrSpace(code2) || unicodeWhitespace(code2)) {
      return ok3(code2);
    }
    effects.consume(code2);
    return pathInside;
  }
  function pathAtPunctuation(code2) {
    if (code2 === 41) {
      sizeClose++;
    }
    effects.consume(code2);
    return pathInside;
  }
}
function tokenizeTrail(effects, ok3, nok) {
  return trail2;
  function trail2(code2) {
    if (code2 === 33 || code2 === 34 || code2 === 39 || code2 === 41 || code2 === 42 || code2 === 44 || code2 === 46 || code2 === 58 || code2 === 59 || code2 === 63 || code2 === 95 || code2 === 126) {
      effects.consume(code2);
      return trail2;
    }
    if (code2 === 38) {
      effects.consume(code2);
      return trailCharacterReferenceStart;
    }
    if (code2 === 93) {
      effects.consume(code2);
      return trailBracketAfter;
    }
    if (
      // `<` is an end.
      code2 === 60 || // So is whitespace.
      code2 === null || markdownLineEndingOrSpace(code2) || unicodeWhitespace(code2)
    ) {
      return ok3(code2);
    }
    return nok(code2);
  }
  function trailBracketAfter(code2) {
    if (code2 === null || code2 === 40 || code2 === 91 || markdownLineEndingOrSpace(code2) || unicodeWhitespace(code2)) {
      return ok3(code2);
    }
    return trail2(code2);
  }
  function trailCharacterReferenceStart(code2) {
    return asciiAlpha(code2) ? trailCharacterReferenceInside(code2) : nok(code2);
  }
  function trailCharacterReferenceInside(code2) {
    if (code2 === 59) {
      effects.consume(code2);
      return trail2;
    }
    if (asciiAlpha(code2)) {
      effects.consume(code2);
      return trailCharacterReferenceInside;
    }
    return nok(code2);
  }
}
function tokenizeEmailDomainDotTrail(effects, ok3, nok) {
  return start2;
  function start2(code2) {
    effects.consume(code2);
    return after;
  }
  function after(code2) {
    return asciiAlphanumeric(code2) ? nok(code2) : ok3(code2);
  }
}
function previousWww(code2) {
  return code2 === null || code2 === 40 || code2 === 42 || code2 === 95 || code2 === 91 || code2 === 93 || code2 === 126 || markdownLineEndingOrSpace(code2);
}
function previousProtocol(code2) {
  return !asciiAlpha(code2);
}
function previousEmail(code2) {
  return !(code2 === 47 || gfmAtext(code2));
}
function gfmAtext(code2) {
  return code2 === 43 || code2 === 45 || code2 === 46 || code2 === 95 || asciiAlphanumeric(code2);
}
function previousUnbalanced(events) {
  let index2 = events.length;
  let result = false;
  while (index2--) {
    const token = events[index2][1];
    if ((token.type === "labelLink" || token.type === "labelImage") && !token._balanced) {
      result = true;
      break;
    }
    if (token._gfmAutolinkLiteralWalkedInto) {
      result = false;
      break;
    }
  }
  if (events.length > 0 && !result) {
    events[events.length - 1][1]._gfmAutolinkLiteralWalkedInto = true;
  }
  return result;
}
var indent = {
  tokenize: tokenizeIndent2,
  partial: true
};
function gfmFootnote() {
  return {
    document: {
      [91]: {
        name: "gfmFootnoteDefinition",
        tokenize: tokenizeDefinitionStart,
        continuation: {
          tokenize: tokenizeDefinitionContinuation
        },
        exit: gfmFootnoteDefinitionEnd
      }
    },
    text: {
      [91]: {
        name: "gfmFootnoteCall",
        tokenize: tokenizeGfmFootnoteCall
      },
      [93]: {
        name: "gfmPotentialFootnoteCall",
        add: "after",
        tokenize: tokenizePotentialGfmFootnoteCall,
        resolveTo: resolveToPotentialGfmFootnoteCall
      }
    }
  };
}
function tokenizePotentialGfmFootnoteCall(effects, ok3, nok) {
  const self = this;
  let index2 = self.events.length;
  const defined = self.parser.gfmFootnotes || (self.parser.gfmFootnotes = []);
  let labelStart;
  while (index2--) {
    const token = self.events[index2][1];
    if (token.type === "labelImage") {
      labelStart = token;
      break;
    }
    if (token.type === "gfmFootnoteCall" || token.type === "labelLink" || token.type === "label" || token.type === "image" || token.type === "link") {
      break;
    }
  }
  return start2;
  function start2(code2) {
    if (!labelStart || !labelStart._balanced) {
      return nok(code2);
    }
    const id = normalizeIdentifier(self.sliceSerialize({
      start: labelStart.end,
      end: self.now()
    }));
    if (id.codePointAt(0) !== 94 || !defined.includes(id.slice(1))) {
      return nok(code2);
    }
    effects.enter("gfmFootnoteCallLabelMarker");
    effects.consume(code2);
    effects.exit("gfmFootnoteCallLabelMarker");
    return ok3(code2);
  }
}
function resolveToPotentialGfmFootnoteCall(events, context) {
  let index2 = events.length;
  let labelStart;
  while (index2--) {
    if (events[index2][1].type === "labelImage" && events[index2][0] === "enter") {
      labelStart = events[index2][1];
      break;
    }
  }
  events[index2 + 1][1].type = "data";
  events[index2 + 3][1].type = "gfmFootnoteCallLabelMarker";
  const call = {
    type: "gfmFootnoteCall",
    start: Object.assign({}, events[index2 + 3][1].start),
    end: Object.assign({}, events[events.length - 1][1].end)
  };
  const marker = {
    type: "gfmFootnoteCallMarker",
    start: Object.assign({}, events[index2 + 3][1].end),
    end: Object.assign({}, events[index2 + 3][1].end)
  };
  marker.end.column++;
  marker.end.offset++;
  marker.end._bufferIndex++;
  const string3 = {
    type: "gfmFootnoteCallString",
    start: Object.assign({}, marker.end),
    end: Object.assign({}, events[events.length - 1][1].start)
  };
  const chunk = {
    type: "chunkString",
    contentType: "string",
    start: Object.assign({}, string3.start),
    end: Object.assign({}, string3.end)
  };
  const replacement = [
    // Take the `labelImageMarker` (now `data`, the `!`)
    events[index2 + 1],
    events[index2 + 2],
    ["enter", call, context],
    // The `[`
    events[index2 + 3],
    events[index2 + 4],
    // The `^`.
    ["enter", marker, context],
    ["exit", marker, context],
    // Everything in between.
    ["enter", string3, context],
    ["enter", chunk, context],
    ["exit", chunk, context],
    ["exit", string3, context],
    // The ending (`]`, properly parsed and labelled).
    events[events.length - 2],
    events[events.length - 1],
    ["exit", call, context]
  ];
  events.splice(index2, events.length - index2 + 1, ...replacement);
  return events;
}
function tokenizeGfmFootnoteCall(effects, ok3, nok) {
  const self = this;
  const defined = self.parser.gfmFootnotes || (self.parser.gfmFootnotes = []);
  let size = 0;
  let data;
  return start2;
  function start2(code2) {
    effects.enter("gfmFootnoteCall");
    effects.enter("gfmFootnoteCallLabelMarker");
    effects.consume(code2);
    effects.exit("gfmFootnoteCallLabelMarker");
    return callStart;
  }
  function callStart(code2) {
    if (code2 !== 94) return nok(code2);
    effects.enter("gfmFootnoteCallMarker");
    effects.consume(code2);
    effects.exit("gfmFootnoteCallMarker");
    effects.enter("gfmFootnoteCallString");
    effects.enter("chunkString").contentType = "string";
    return callData;
  }
  function callData(code2) {
    if (
      // Too long.
      size > 999 || // Closing brace with nothing.
      code2 === 93 && !data || // Space or tab is not supported by GFM for some reason.
      // `\n` and `[` not being supported makes sense.
      code2 === null || code2 === 91 || markdownLineEndingOrSpace(code2)
    ) {
      return nok(code2);
    }
    if (code2 === 93) {
      effects.exit("chunkString");
      const token = effects.exit("gfmFootnoteCallString");
      if (!defined.includes(normalizeIdentifier(self.sliceSerialize(token)))) {
        return nok(code2);
      }
      effects.enter("gfmFootnoteCallLabelMarker");
      effects.consume(code2);
      effects.exit("gfmFootnoteCallLabelMarker");
      effects.exit("gfmFootnoteCall");
      return ok3;
    }
    if (!markdownLineEndingOrSpace(code2)) {
      data = true;
    }
    size++;
    effects.consume(code2);
    return code2 === 92 ? callEscape : callData;
  }
  function callEscape(code2) {
    if (code2 === 91 || code2 === 92 || code2 === 93) {
      effects.consume(code2);
      size++;
      return callData;
    }
    return callData(code2);
  }
}
function tokenizeDefinitionStart(effects, ok3, nok) {
  const self = this;
  const defined = self.parser.gfmFootnotes || (self.parser.gfmFootnotes = []);
  let identifier;
  let size = 0;
  let data;
  return start2;
  function start2(code2) {
    effects.enter("gfmFootnoteDefinition")._container = true;
    effects.enter("gfmFootnoteDefinitionLabel");
    effects.enter("gfmFootnoteDefinitionLabelMarker");
    effects.consume(code2);
    effects.exit("gfmFootnoteDefinitionLabelMarker");
    return labelAtMarker;
  }
  function labelAtMarker(code2) {
    if (code2 === 94) {
      effects.enter("gfmFootnoteDefinitionMarker");
      effects.consume(code2);
      effects.exit("gfmFootnoteDefinitionMarker");
      effects.enter("gfmFootnoteDefinitionLabelString");
      effects.enter("chunkString").contentType = "string";
      return labelInside;
    }
    return nok(code2);
  }
  function labelInside(code2) {
    if (
      // Too long.
      size > 999 || // Closing brace with nothing.
      code2 === 93 && !data || // Space or tab is not supported by GFM for some reason.
      // `\n` and `[` not being supported makes sense.
      code2 === null || code2 === 91 || markdownLineEndingOrSpace(code2)
    ) {
      return nok(code2);
    }
    if (code2 === 93) {
      effects.exit("chunkString");
      const token = effects.exit("gfmFootnoteDefinitionLabelString");
      identifier = normalizeIdentifier(self.sliceSerialize(token));
      effects.enter("gfmFootnoteDefinitionLabelMarker");
      effects.consume(code2);
      effects.exit("gfmFootnoteDefinitionLabelMarker");
      effects.exit("gfmFootnoteDefinitionLabel");
      return labelAfter;
    }
    if (!markdownLineEndingOrSpace(code2)) {
      data = true;
    }
    size++;
    effects.consume(code2);
    return code2 === 92 ? labelEscape : labelInside;
  }
  function labelEscape(code2) {
    if (code2 === 91 || code2 === 92 || code2 === 93) {
      effects.consume(code2);
      size++;
      return labelInside;
    }
    return labelInside(code2);
  }
  function labelAfter(code2) {
    if (code2 === 58) {
      effects.enter("definitionMarker");
      effects.consume(code2);
      effects.exit("definitionMarker");
      if (!defined.includes(identifier)) {
        defined.push(identifier);
      }
      return factorySpace(effects, whitespaceAfter, "gfmFootnoteDefinitionWhitespace");
    }
    return nok(code2);
  }
  function whitespaceAfter(code2) {
    return ok3(code2);
  }
}
function tokenizeDefinitionContinuation(effects, ok3, nok) {
  return effects.check(blankLine, ok3, effects.attempt(indent, ok3, nok));
}
function gfmFootnoteDefinitionEnd(effects) {
  effects.exit("gfmFootnoteDefinition");
}
function tokenizeIndent2(effects, ok3, nok) {
  const self = this;
  return factorySpace(effects, afterPrefix, "gfmFootnoteDefinitionIndent", 4 + 1);
  function afterPrefix(code2) {
    const tail = self.events[self.events.length - 1];
    return tail && tail[1].type === "gfmFootnoteDefinitionIndent" && tail[2].sliceSerialize(tail[1], true).length === 4 ? ok3(code2) : nok(code2);
  }
}
function gfmStrikethrough(options) {
  const options_ = options || {};
  let single = options_.singleTilde;
  const tokenizer = {
    name: "strikethrough",
    tokenize: tokenizeStrikethrough,
    resolveAll: resolveAllStrikethrough
  };
  if (single === null || single === void 0) {
    single = true;
  }
  return {
    text: {
      [126]: tokenizer
    },
    insideSpan: {
      null: [tokenizer]
    },
    attentionMarkers: {
      null: [126]
    }
  };
  function resolveAllStrikethrough(events, context) {
    let index2 = -1;
    while (++index2 < events.length) {
      if (events[index2][0] === "enter" && events[index2][1].type === "strikethroughSequenceTemporary" && events[index2][1]._close) {
        let open = index2;
        while (open--) {
          if (events[open][0] === "exit" && events[open][1].type === "strikethroughSequenceTemporary" && events[open][1]._open && // If the sizes are the same:
          events[index2][1].end.offset - events[index2][1].start.offset === events[open][1].end.offset - events[open][1].start.offset) {
            events[index2][1].type = "strikethroughSequence";
            events[open][1].type = "strikethroughSequence";
            const strikethrough = {
              type: "strikethrough",
              start: Object.assign({}, events[open][1].start),
              end: Object.assign({}, events[index2][1].end)
            };
            const text4 = {
              type: "strikethroughText",
              start: Object.assign({}, events[open][1].end),
              end: Object.assign({}, events[index2][1].start)
            };
            const nextEvents = [["enter", strikethrough, context], ["enter", events[open][1], context], ["exit", events[open][1], context], ["enter", text4, context]];
            const insideSpan2 = context.parser.constructs.insideSpan.null;
            if (insideSpan2) {
              splice(nextEvents, nextEvents.length, 0, resolveAll(insideSpan2, events.slice(open + 1, index2), context));
            }
            splice(nextEvents, nextEvents.length, 0, [["exit", text4, context], ["enter", events[index2][1], context], ["exit", events[index2][1], context], ["exit", strikethrough, context]]);
            splice(events, open - 1, index2 - open + 3, nextEvents);
            index2 = open + nextEvents.length - 2;
            break;
          }
        }
      }
    }
    index2 = -1;
    while (++index2 < events.length) {
      if (events[index2][1].type === "strikethroughSequenceTemporary") {
        events[index2][1].type = "data";
      }
    }
    return events;
  }
  function tokenizeStrikethrough(effects, ok3, nok) {
    const previous3 = this.previous;
    const events = this.events;
    let size = 0;
    return start2;
    function start2(code2) {
      if (previous3 === 126 && events[events.length - 1][1].type !== "characterEscape") {
        return nok(code2);
      }
      effects.enter("strikethroughSequenceTemporary");
      return more(code2);
    }
    function more(code2) {
      const before = classifyCharacter(previous3);
      if (code2 === 126) {
        if (size > 1) return nok(code2);
        effects.consume(code2);
        size++;
        return more;
      }
      if (size < 2 && !single) return nok(code2);
      const token = effects.exit("strikethroughSequenceTemporary");
      const after = classifyCharacter(code2);
      token._open = !after || after === 2 && Boolean(before);
      token._close = !before || before === 2 && Boolean(after);
      return ok3(code2);
    }
  }
}
var EditMap2 = class {
  /**
   * Create a new edit map.
   */
  constructor() {
    this.map = [];
    this.index = /* @__PURE__ */ new Map();
  }
  /**
   * Create an edit: a remove and/or add at a certain place.
   *
   * @param {number} index
   *   Index at which to apply the edit.
   * @param {number} remove
   *   Count of items to remove at the index.
   * @param {Array<Event>} add
   *   Items to add at the index.
   * @returns {undefined}
   *   Nothing.
   */
  add(index2, remove, add) {
    addImplementation2(this, index2, remove, add);
  }
  // To do: add this when moving to `micromark`.
  // /**
  //  * Create an edit: but insert `add` before existing additions.
  //  *
  //  * @param {number} index
  //  * @param {number} remove
  //  * @param {Array<Event>} add
  //  * @returns {undefined}
  //  */
  // addBefore(index, remove, add) {
  //   addImplementation(this, index, remove, add, true)
  // }
  /**
   * Done, change the events.
   *
   * @param {Array<Event>} events
   *   List of events to apply the edits to.
   * @returns {undefined}
   *   Nothing.
   */
  consume(events) {
    this.map.sort(function(a, b) {
      return a[0] - b[0];
    });
    if (this.map.length === 0) {
      return;
    }
    let index2 = this.map.length;
    const vecs = [];
    while (index2 > 0) {
      index2 -= 1;
      vecs.push(events.slice(this.map[index2][0] + this.map[index2][1]), this.map[index2][2]);
      events.length = this.map[index2][0];
    }
    vecs.push(events.slice());
    events.length = 0;
    let slice = vecs.pop();
    while (slice) {
      for (const element of slice) {
        events.push(element);
      }
      slice = vecs.pop();
    }
    this.map.length = 0;
    this.index.clear();
  }
};
function addImplementation2(editMap, at2, remove, add) {
  if (remove === 0 && add.length === 0) {
    return;
  }
  const existing = editMap.index.get(at2);
  if (existing) {
    existing[1] += remove;
    existing[2].push(...add);
    return;
  }
  const change = [at2, remove, add];
  editMap.map.push(change);
  editMap.index.set(at2, change);
}
function gfmTableAlign(events, index2) {
  let inDelimiterRow = false;
  const align = [];
  while (index2 < events.length) {
    const event = events[index2];
    if (inDelimiterRow) {
      if (event[0] === "enter") {
        if (event[1].type === "tableContent") {
          align.push(events[index2 + 1][1].type === "tableDelimiterMarker" ? "left" : "none");
        }
      } else if (event[1].type === "tableContent") {
        if (events[index2 - 1][1].type === "tableDelimiterMarker") {
          const alignIndex = align.length - 1;
          align[alignIndex] = align[alignIndex] === "left" ? "center" : "right";
        }
      } else if (event[1].type === "tableDelimiterRow") {
        break;
      }
    } else if (event[0] === "enter" && event[1].type === "tableDelimiterRow") {
      inDelimiterRow = true;
    }
    index2 += 1;
  }
  return align;
}
function gfmTable() {
  return {
    flow: {
      null: {
        name: "table",
        tokenize: tokenizeTable,
        resolveAll: resolveTable
      }
    }
  };
}
function tokenizeTable(effects, ok3, nok) {
  const self = this;
  let size = 0;
  let sizeB = 0;
  let seen;
  return start2;
  function start2(code2) {
    let index2 = self.events.length - 1;
    while (index2 > -1) {
      const {
        type
      } = self.events[index2][1];
      if (type === "lineEnding" || // Note: markdown-rs uses `whitespace` instead of `linePrefix`
      type === "linePrefix") {
        index2--;
      } else {
        break;
      }
    }
    const tail = index2 > -1 ? self.events[index2][1].type : null;
    const next = tail === "tableHead" || tail === "tableRow" ? bodyRowStart : headRowBefore;
    if (next === bodyRowStart && self.parser.lazy[self.now().line]) {
      return nok(code2);
    }
    return next(code2);
  }
  function headRowBefore(code2) {
    effects.enter("tableHead");
    effects.enter("tableRow");
    return headRowStart(code2);
  }
  function headRowStart(code2) {
    if (code2 === 124) {
      return headRowBreak(code2);
    }
    seen = true;
    sizeB += 1;
    return headRowBreak(code2);
  }
  function headRowBreak(code2) {
    if (code2 === null) {
      return nok(code2);
    }
    if (markdownLineEnding(code2)) {
      if (sizeB > 1) {
        sizeB = 0;
        self.interrupt = true;
        effects.exit("tableRow");
        effects.enter("lineEnding");
        effects.consume(code2);
        effects.exit("lineEnding");
        return headDelimiterStart;
      }
      return nok(code2);
    }
    if (markdownSpace(code2)) {
      return factorySpace(effects, headRowBreak, "whitespace")(code2);
    }
    sizeB += 1;
    if (seen) {
      seen = false;
      size += 1;
    }
    if (code2 === 124) {
      effects.enter("tableCellDivider");
      effects.consume(code2);
      effects.exit("tableCellDivider");
      seen = true;
      return headRowBreak;
    }
    effects.enter("data");
    return headRowData(code2);
  }
  function headRowData(code2) {
    if (code2 === null || code2 === 124 || markdownLineEndingOrSpace(code2)) {
      effects.exit("data");
      return headRowBreak(code2);
    }
    effects.consume(code2);
    return code2 === 92 ? headRowEscape : headRowData;
  }
  function headRowEscape(code2) {
    if (code2 === 92 || code2 === 124) {
      effects.consume(code2);
      return headRowData;
    }
    return headRowData(code2);
  }
  function headDelimiterStart(code2) {
    self.interrupt = false;
    if (self.parser.lazy[self.now().line]) {
      return nok(code2);
    }
    effects.enter("tableDelimiterRow");
    seen = false;
    if (markdownSpace(code2)) {
      return factorySpace(effects, headDelimiterBefore, "linePrefix", self.parser.constructs.disable.null.includes("codeIndented") ? void 0 : 4)(code2);
    }
    return headDelimiterBefore(code2);
  }
  function headDelimiterBefore(code2) {
    if (code2 === 45 || code2 === 58) {
      return headDelimiterValueBefore(code2);
    }
    if (code2 === 124) {
      seen = true;
      effects.enter("tableCellDivider");
      effects.consume(code2);
      effects.exit("tableCellDivider");
      return headDelimiterCellBefore;
    }
    return headDelimiterNok(code2);
  }
  function headDelimiterCellBefore(code2) {
    if (markdownSpace(code2)) {
      return factorySpace(effects, headDelimiterValueBefore, "whitespace")(code2);
    }
    return headDelimiterValueBefore(code2);
  }
  function headDelimiterValueBefore(code2) {
    if (code2 === 58) {
      sizeB += 1;
      seen = true;
      effects.enter("tableDelimiterMarker");
      effects.consume(code2);
      effects.exit("tableDelimiterMarker");
      return headDelimiterLeftAlignmentAfter;
    }
    if (code2 === 45) {
      sizeB += 1;
      return headDelimiterLeftAlignmentAfter(code2);
    }
    if (code2 === null || markdownLineEnding(code2)) {
      return headDelimiterCellAfter(code2);
    }
    return headDelimiterNok(code2);
  }
  function headDelimiterLeftAlignmentAfter(code2) {
    if (code2 === 45) {
      effects.enter("tableDelimiterFiller");
      return headDelimiterFiller(code2);
    }
    return headDelimiterNok(code2);
  }
  function headDelimiterFiller(code2) {
    if (code2 === 45) {
      effects.consume(code2);
      return headDelimiterFiller;
    }
    if (code2 === 58) {
      seen = true;
      effects.exit("tableDelimiterFiller");
      effects.enter("tableDelimiterMarker");
      effects.consume(code2);
      effects.exit("tableDelimiterMarker");
      return headDelimiterRightAlignmentAfter;
    }
    effects.exit("tableDelimiterFiller");
    return headDelimiterRightAlignmentAfter(code2);
  }
  function headDelimiterRightAlignmentAfter(code2) {
    if (markdownSpace(code2)) {
      return factorySpace(effects, headDelimiterCellAfter, "whitespace")(code2);
    }
    return headDelimiterCellAfter(code2);
  }
  function headDelimiterCellAfter(code2) {
    if (code2 === 124) {
      return headDelimiterBefore(code2);
    }
    if (code2 === null || markdownLineEnding(code2)) {
      if (!seen || size !== sizeB) {
        return headDelimiterNok(code2);
      }
      effects.exit("tableDelimiterRow");
      effects.exit("tableHead");
      return ok3(code2);
    }
    return headDelimiterNok(code2);
  }
  function headDelimiterNok(code2) {
    return nok(code2);
  }
  function bodyRowStart(code2) {
    effects.enter("tableRow");
    return bodyRowBreak(code2);
  }
  function bodyRowBreak(code2) {
    if (code2 === 124) {
      effects.enter("tableCellDivider");
      effects.consume(code2);
      effects.exit("tableCellDivider");
      return bodyRowBreak;
    }
    if (code2 === null || markdownLineEnding(code2)) {
      effects.exit("tableRow");
      return ok3(code2);
    }
    if (markdownSpace(code2)) {
      return factorySpace(effects, bodyRowBreak, "whitespace")(code2);
    }
    effects.enter("data");
    return bodyRowData(code2);
  }
  function bodyRowData(code2) {
    if (code2 === null || code2 === 124 || markdownLineEndingOrSpace(code2)) {
      effects.exit("data");
      return bodyRowBreak(code2);
    }
    effects.consume(code2);
    return code2 === 92 ? bodyRowEscape : bodyRowData;
  }
  function bodyRowEscape(code2) {
    if (code2 === 92 || code2 === 124) {
      effects.consume(code2);
      return bodyRowData;
    }
    return bodyRowData(code2);
  }
}
function resolveTable(events, context) {
  let index2 = -1;
  let inFirstCellAwaitingPipe = true;
  let rowKind = 0;
  let lastCell = [0, 0, 0, 0];
  let cell = [0, 0, 0, 0];
  let afterHeadAwaitingFirstBodyRow = false;
  let lastTableEnd = 0;
  let currentTable;
  let currentBody;
  let currentCell;
  const map = new EditMap2();
  while (++index2 < events.length) {
    const event = events[index2];
    const token = event[1];
    if (event[0] === "enter") {
      if (token.type === "tableHead") {
        afterHeadAwaitingFirstBodyRow = false;
        if (lastTableEnd !== 0) {
          flushTableEnd(map, context, lastTableEnd, currentTable, currentBody);
          currentBody = void 0;
          lastTableEnd = 0;
        }
        currentTable = {
          type: "table",
          start: Object.assign({}, token.start),
          // Note: correct end is set later.
          end: Object.assign({}, token.end)
        };
        map.add(index2, 0, [["enter", currentTable, context]]);
      } else if (token.type === "tableRow" || token.type === "tableDelimiterRow") {
        inFirstCellAwaitingPipe = true;
        currentCell = void 0;
        lastCell = [0, 0, 0, 0];
        cell = [0, index2 + 1, 0, 0];
        if (afterHeadAwaitingFirstBodyRow) {
          afterHeadAwaitingFirstBodyRow = false;
          currentBody = {
            type: "tableBody",
            start: Object.assign({}, token.start),
            // Note: correct end is set later.
            end: Object.assign({}, token.end)
          };
          map.add(index2, 0, [["enter", currentBody, context]]);
        }
        rowKind = token.type === "tableDelimiterRow" ? 2 : currentBody ? 3 : 1;
      } else if (rowKind && (token.type === "data" || token.type === "tableDelimiterMarker" || token.type === "tableDelimiterFiller")) {
        inFirstCellAwaitingPipe = false;
        if (cell[2] === 0) {
          if (lastCell[1] !== 0) {
            cell[0] = cell[1];
            currentCell = flushCell(map, context, lastCell, rowKind, void 0, currentCell);
            lastCell = [0, 0, 0, 0];
          }
          cell[2] = index2;
        }
      } else if (token.type === "tableCellDivider") {
        if (inFirstCellAwaitingPipe) {
          inFirstCellAwaitingPipe = false;
        } else {
          if (lastCell[1] !== 0) {
            cell[0] = cell[1];
            currentCell = flushCell(map, context, lastCell, rowKind, void 0, currentCell);
          }
          lastCell = cell;
          cell = [lastCell[1], index2, 0, 0];
        }
      }
    } else if (token.type === "tableHead") {
      afterHeadAwaitingFirstBodyRow = true;
      lastTableEnd = index2;
    } else if (token.type === "tableRow" || token.type === "tableDelimiterRow") {
      lastTableEnd = index2;
      if (lastCell[1] !== 0) {
        cell[0] = cell[1];
        currentCell = flushCell(map, context, lastCell, rowKind, index2, currentCell);
      } else if (cell[1] !== 0) {
        currentCell = flushCell(map, context, cell, rowKind, index2, currentCell);
      }
      rowKind = 0;
    } else if (rowKind && (token.type === "data" || token.type === "tableDelimiterMarker" || token.type === "tableDelimiterFiller")) {
      cell[3] = index2;
    }
  }
  if (lastTableEnd !== 0) {
    flushTableEnd(map, context, lastTableEnd, currentTable, currentBody);
  }
  map.consume(context.events);
  index2 = -1;
  while (++index2 < context.events.length) {
    const event = context.events[index2];
    if (event[0] === "enter" && event[1].type === "table") {
      event[1]._align = gfmTableAlign(context.events, index2);
    }
  }
  return events;
}
function flushCell(map, context, range, rowKind, rowEnd, previousCell) {
  const groupName = rowKind === 1 ? "tableHeader" : rowKind === 2 ? "tableDelimiter" : "tableData";
  const valueName = "tableContent";
  if (range[0] !== 0) {
    previousCell.end = Object.assign({}, getPoint(context.events, range[0]));
    map.add(range[0], 0, [["exit", previousCell, context]]);
  }
  const now = getPoint(context.events, range[1]);
  previousCell = {
    type: groupName,
    start: Object.assign({}, now),
    // Note: correct end is set later.
    end: Object.assign({}, now)
  };
  map.add(range[1], 0, [["enter", previousCell, context]]);
  if (range[2] !== 0) {
    const relatedStart = getPoint(context.events, range[2]);
    const relatedEnd = getPoint(context.events, range[3]);
    const valueToken = {
      type: valueName,
      start: Object.assign({}, relatedStart),
      end: Object.assign({}, relatedEnd)
    };
    map.add(range[2], 0, [["enter", valueToken, context]]);
    if (rowKind !== 2) {
      const start2 = context.events[range[2]];
      const end = context.events[range[3]];
      start2[1].end = Object.assign({}, end[1].end);
      start2[1].type = "chunkText";
      start2[1].contentType = "text";
      if (range[3] > range[2] + 1) {
        const a = range[2] + 1;
        const b = range[3] - range[2] - 1;
        map.add(a, b, []);
      }
    }
    map.add(range[3] + 1, 0, [["exit", valueToken, context]]);
  }
  if (rowEnd !== void 0) {
    previousCell.end = Object.assign({}, getPoint(context.events, rowEnd));
    map.add(rowEnd, 0, [["exit", previousCell, context]]);
    previousCell = void 0;
  }
  return previousCell;
}
function flushTableEnd(map, context, index2, table, tableBody) {
  const exits = [];
  const related = getPoint(context.events, index2);
  if (tableBody) {
    tableBody.end = Object.assign({}, related);
    exits.push(["exit", tableBody, context]);
  }
  table.end = Object.assign({}, related);
  exits.push(["exit", table, context]);
  map.add(index2 + 1, 0, exits);
}
function getPoint(events, index2) {
  const event = events[index2];
  const side2 = event[0] === "enter" ? "start" : "end";
  return event[1][side2];
}
var tasklistCheck = {
  name: "tasklistCheck",
  tokenize: tokenizeTasklistCheck
};
function gfmTaskListItem() {
  return {
    text: {
      [91]: tasklistCheck
    }
  };
}
function tokenizeTasklistCheck(effects, ok3, nok) {
  const self = this;
  return open;
  function open(code2) {
    if (
      // Exit if there’s stuff before.
      self.previous !== null || // Exit if not in the first content that is the first child of a list
      // item.
      !self._gfmTasklistFirstContentOfListItem
    ) {
      return nok(code2);
    }
    effects.enter("taskListCheck");
    effects.enter("taskListCheckMarker");
    effects.consume(code2);
    effects.exit("taskListCheckMarker");
    return inside;
  }
  function inside(code2) {
    if (markdownLineEndingOrSpace(code2)) {
      effects.enter("taskListCheckValueUnchecked");
      effects.consume(code2);
      effects.exit("taskListCheckValueUnchecked");
      return close;
    }
    if (code2 === 88 || code2 === 120) {
      effects.enter("taskListCheckValueChecked");
      effects.consume(code2);
      effects.exit("taskListCheckValueChecked");
      return close;
    }
    return nok(code2);
  }
  function close(code2) {
    if (code2 === 93) {
      effects.enter("taskListCheckMarker");
      effects.consume(code2);
      effects.exit("taskListCheckMarker");
      effects.exit("taskListCheck");
      return after;
    }
    return nok(code2);
  }
  function after(code2) {
    if (markdownLineEnding(code2)) {
      return ok3(code2);
    }
    if (markdownSpace(code2)) {
      return effects.check({
        tokenize: spaceThenNonSpace
      }, ok3, nok)(code2);
    }
    return nok(code2);
  }
}
function spaceThenNonSpace(effects, ok3, nok) {
  return factorySpace(effects, after, "whitespace");
  function after(code2) {
    return code2 === null ? nok(code2) : ok3(code2);
  }
}
var oe = Object.defineProperty;
var le = Object.defineProperties;
var ae = Object.getOwnPropertyDescriptors;
var fn = Object.getOwnPropertySymbols;
var ce = Object.prototype.hasOwnProperty;
var ue = Object.prototype.propertyIsEnumerable;
var mn = (n, e, t) => e in n ? oe(n, e, { enumerable: true, configurable: true, writable: true, value: t }) : n[e] = t;
var I = (n, e) => {
  for (var t in e || (e = {})) ce.call(e, t) && mn(n, t, e[t]);
  if (fn) for (var t of fn(e)) ue.call(e, t) && mn(n, t, e[t]);
  return n;
};
var E = (n, e) => le(n, ae(e));
var hn = (n) => n === " " || n === "	" || n === `
` || n === "\r";
var V = (n, e, t) => {
  let r = e;
  for (; r < t && hn(n[r]); ) r += 1;
  return r;
};
var de = (n, e, t) => {
  let r = e + 1;
  for (; r < t && n[r] !== ">"; ) {
    if (n[r] === `
` || n[r] === "<") return -2;
    r += n[r] === "\\" ? 2 : 1;
  }
  return r < t ? r + 1 : -1;
};
var fe = (n, e, t) => {
  let r = 0, i = e;
  for (; i < t && !hn(n[i]); ) {
    if (n[i] === "\\") {
      i += 2;
      continue;
    }
    if (n[i] === "(") r += 1;
    else if (n[i] === ")") {
      if (r === 0) return { end: i, closes: true };
      r -= 1;
    }
    i += 1;
  }
  return { end: i, closes: false };
};
var me = { '"': '"', "'": "'", "(": ")" };
var he = (n, e, t) => {
  let r = me[n[e]];
  if (!r) return -2;
  let i = e + 1;
  for (; i < t && n[i] !== r; ) i += n[i] === "\\" ? 2 : 1;
  return i < t ? i + 1 : -1;
};
var ge = (n, e, t) => {
  let r = V(n, e + 1, t);
  if (n[r] === "<") {
    let s = de(n, r, t);
    if (s < 0) return s;
    r = s;
  } else {
    let s = fe(n, r, t);
    if (s.closes) return s.end;
    r = s.end;
  }
  if (r = V(n, r, t), r >= t) return -1;
  if (n[r] === ")") return r;
  let i = he(n, r, t);
  return i < 0 ? i : (r = V(n, i, t), r >= t ? -1 : n[r] === ")" ? r : -2);
};
var Q = (n, e, t) => {
  let r = Math.min(n.length, e + 1 + 2048), i = ge(n, e, r);
  return i >= 0 ? i : i === -1 && r === n.length ? -1 : t();
};
var K = (n, e) => Q(n, e, () => n.indexOf(")", e + 1));
var h = { PROSE: 0, FENCE_MARKER: 1, FENCE_INFO: 2, FENCE_BODY: 3, CODE_SPAN: 4, CODE_SPAN_OPEN: 5 };
var pe = /^(`{3,}|~{3,})(.*)$/;
var be = (n) => n !== void 0 && n >= "0" && n <= "9";
var ke = (n, e) => {
  let t = e;
  if (n[t] === "-" || n[t] === "*" || n[t] === "+") t += 1;
  else {
    for (; be(n[t]) && t - e < 9; ) t += 1;
    if (t === e || n[t] !== "." && n[t] !== ")") return -1;
    t += 1;
  }
  return n[t] === " " ? t + 1 : -1;
};
var B = (n, e, t) => {
  let r = 0, i = e, s = false, o = e;
  for (; ; ) {
    for (; o < t && n[o] === " "; ) o += 1;
    if (n[o] === ">") {
      r += 1, o += n[o + 1] === " " ? 2 : 1, i = o, s = false;
      continue;
    }
    let l = o < t ? ke(n, o) : -1;
    if (l === -1) return { contentStart: o, listIndent: s ? o - i : 0, quoteDepth: r };
    o = l, s = true;
  }
};
var Ae = (n, e, t, r) => {
  let i = e;
  for (let s = 0; s < r; s += 1) {
    for (; i < t && n[i] === " "; ) i += 1;
    if (n[i] !== ">") return -1;
    i += 1, n[i] === " " && (i += 1);
  }
  return i;
};
var Ie = (n, e, t, r, i) => {
  let s = e + r;
  n.fill(h.FENCE_MARKER, s, s + i), n.fill(h.FENCE_INFO, s + i, Math.min(t + 1, n.length));
};
var Ee = (n, e, t, r) => {
  let i = e;
  for (; i < t && n[i] === " "; ) i += 1;
  let s = 0;
  for (; i < t && n[i] === r.char; ) i += 1, s += 1;
  if (s < r.length) return false;
  for (; i < t; ) {
    if (n[i] !== " " && n[i] !== "	" && n[i] !== "\r") return false;
    i += 1;
  }
  return true;
};
var Me = (n, e, t, r) => {
  let i = r > t && n[r - 1] === "\r" ? r - 1 : r, s = B(n, t, i), o = n.slice(s.contentStart, i).match(pe);
  if (!o) return null;
  let [, l, a] = o, c = l[0];
  return c === "`" && a.includes("`") ? null : (Ie(e, t, r, s.contentStart - t, l.length), { char: c, length: l.length, listIndent: s.listIndent, quoteDepth: s.quoteDepth });
};
var Oe = (n, e, t, r) => {
  let i = Ae(n, e, t, r.quoteDepth);
  if (i === -1 || r.listIndent === 0) return i;
  let s = i;
  for (; s < t && n[s] === " "; ) s += 1;
  return s === t || n[s] === "\r" && s + 1 === t || s - i >= r.listIndent ? i : -1;
};
var Re = (n, e) => {
  let t = n.length, r = null, i = 0;
  for (; i < t; ) {
    let s = n.indexOf(`
`, i);
    s === -1 && (s = t);
    let o = r ? Oe(n, i, s, r) : -1;
    r && o === -1 && (r = null), r ? Ee(n, o, s, r) ? (e.fill(h.FENCE_MARKER, i, s), r = null) : e.fill(h.FENCE_BODY, i, Math.min(s + 1, t)) : r = Me(n, e, i, s), i = s + 1;
  }
  return r;
};
var gn = (n, e) => {
  let t = e + 1;
  for (; t < n.length && n[t] === "`"; ) t += 1;
  return t;
};
var Te = (n, e) => {
  let t = e + 1;
  for (; t < n.length && (n[t] === " " || n[t] === "	" || n[t] === "\r"); ) t += 1;
  return t < n.length && n[t] === `
`;
};
var Ce = (n, e, t) => {
  let r = t;
  for (; ; ) {
    let i = n.indexOf("`", r);
    if (i === -1) return -1;
    let s = i > r && e[i - 1] === h.PROSE && M(n, i);
    if (e[i] === h.PROSE && !s) return i;
    r = i + 1;
  }
};
var Se = (n, e) => {
  let t = n.length, r = -1, i = 0, s = 0;
  for (; s < t; ) {
    if (r < 0) {
      if (s = Ce(n, e, s), s === -1) break;
      let l = gn(n, s);
      r = s, i = l - s, s = l;
      continue;
    }
    if (e[s] !== h.PROSE) {
      e.fill(h.CODE_SPAN_OPEN, r, s), r = -1, s += 1;
      continue;
    }
    if (n[s] === `
` && Te(n, s)) {
      r = -1, s += 1;
      continue;
    }
    if (n[s] !== "`") {
      s += 1;
      continue;
    }
    let o = gn(n, s);
    o - s === i && (e.fill(h.CODE_SPAN, r, o), r = -1), s = o;
  }
  return r >= 0 ? (e.fill(h.CODE_SPAN_OPEN, r, t), { start: r, runLength: i }) : null;
};
var Pe = (n) => {
  let e = new Uint8Array(n.length), t = Re(n, e), r = Se(n, e);
  return { text: n, regions: e, openFence: t, openSpan: r, mathMask: null, mathMaskWithoutDollar: null, linkUrlMask: null, htmlTagMask: null, autolinkMask: null, autolinkMaskCjk: null };
};
var Z = null;
var W = null;
var g = (n) => {
  if (W !== null && n === Z) return W;
  let e = Pe(n);
  return Z = n, W = e, e;
};
var pn = () => {
  Z = null, W = null;
};
var bn = (n, e) => e >= n.regions.length ? n.openFence !== null || n.openSpan !== null : e < 0 ? false : n.regions[e] !== h.PROSE;
var L = (n, e) => {
  if (e >= n.regions.length) return n.openFence !== null;
  if (e < 0) return false;
  let t = n.regions[e];
  return t === h.FENCE_MARKER || t === h.FENCE_INFO || t === h.FENCE_BODY;
};
var w = (n, e) => n.regions[e] === h.CODE_SPAN;
var M = (n, e) => {
  let t = 0;
  for (let r = e - 1; r >= 0 && n[r] === "\\"; r -= 1) t += 1;
  return t % 2 === 1;
};
var kn = (n, e) => {
  let t = g(n), r = e + e, i = 0;
  for (let s = n.indexOf(r); s !== -1; s = n.indexOf(r, s)) {
    t.regions[s] === h.PROSE && true ? (i += 1, s += 2) : s += 1;
  }
  return i;
};
var x = new Uint8Array(0);
var Le = (n) => n === "inlineLatex" || n === "blockLatex";
var De = (n, e) => e === "[" && n === "none" ? "blockLatex" : e === "]" && n === "blockLatex" ? "none" : e === "(" && n === "none" ? "inlineLatex" : e === ")" && n === "inlineLatex" ? "none" : null;
var ye = (n, e) => e ? n === "blockDollar" ? "none" : "blockDollar" : n === "blockDollar" ? n : n === "inlineDollar" ? "none" : "inlineDollar";
var _e = (n) => n.includes("$") || n.includes("\\(") || n.includes("\\[");
var Ne = (n, e, t, r) => {
  let i = n[e + 1];
  if (n[e] === "\\") {
    if (i === "$") return { context: t, length: 2 };
    let s = De(t, i);
    return s === null ? null : { context: s, length: 2 };
  }
  if (n[e] === "$" && !Le(t)) {
    let s = i === "$";
    return s || r ? { context: ye(t, s), length: s ? 2 : 1 } : null;
  }
  return null;
};
var we = (n, e) => {
  let { text: t, regions: r } = n, i = t.length, s = new Uint8Array(i), o = "none", l = 0;
  for (; l < i; ) {
    s[l] = o === "none" ? 0 : 1;
    let a = r[l] === h.PROSE ? Ne(t, l, o, e) : null;
    if (a === null) {
      l += 1;
      continue;
    }
    o = a.context, a.length === 2 && (s[l + 1] = o === "none" ? 0 : 1), l += a.length;
  }
  return s;
};
var O = (n, e, t = true) => {
  if (e < 0 || e >= n.text.length) return false;
  let r = t ? "mathMask" : "mathMaskWithoutDollar", i = n[r];
  return i === null && (i = _e(n.text) ? we(n, t) : x, n[r] = i), i[e] === 1;
};
var He = (n, e, t, r) => {
  let { text: i, regions: s } = n, o = new Int32Array(t - e + 1);
  o[t - e] = -1;
  for (let a = t - 1; a >= e; a -= 1) o[a - e] = i[a] === ")" ? a : o[a - e + 1];
  let l = e;
  for (; l < t; ) {
    if (!(i[l] === "(" && l > 0 && i[l - 1] === "]" && s[l] === h.PROSE)) {
      l += 1;
      continue;
    }
    let c = l, u = Q(i, c, () => o[c + 1 - e]);
    if (u === -1 || u >= t) {
      l += 1;
      continue;
    }
    r.fill(1, c + 1, u + 1), l = u + 1;
  }
};
var $e = (n) => {
  let { text: e } = n, t = e.length, r = new Uint8Array(t), i = 0;
  for (; i < t; ) {
    let s = e.indexOf(`
`, i);
    s === -1 && (s = t), He(n, i, s, r), i = s + 1;
  }
  return r;
};
var H = (n, e) => e < 0 || e >= n.text.length ? false : (n.linkUrlMask === null && (n.linkUrlMask = n.text.includes("](") ? $e(n) : x), n.linkUrlMask[e] === 1);
var Be = (n) => {
  let { text: e, regions: t } = n, r = e.length, i = new Uint8Array(r), s = false;
  for (let o = 0; o < r; o += 1) {
    if (e[o] === `
`) {
      s = false;
      continue;
    }
    if (i[o] = s ? 1 : 0, t[o] === h.PROSE) {
      if (e[o] === ">") s = false;
      else if (e[o] === "<") {
        let l = e[o + 1];
        s = l !== void 0 && (l >= "a" && l <= "z" || l >= "A" && l <= "Z" || l === "/");
      }
    }
  }
  return i;
};
var $ = (n, e) => e < 0 || e >= n.text.length ? false : (n.htmlTagMask === null && (n.htmlTagMask = n.text.includes("<") ? Be(n) : x), n.htmlTagMask[e] === 1);
var Ue = /https?:\/\/|www\./gi;
var Fe = /:\/\/|www\./i;
var Ke = /[\s<]|\][([]/g;
var We = /[\s<。．，、？！：；（）【】「」『』〈〉《》]|\][([]/g;
var xe = `!"')*,.:;?_~]`;
var Ge = ` 	
\r(*_[]~`;
var An = /[\s\p{P}\p{S}]/u;
var J = (n) => n !== void 0 && (n >= "a" && n <= "z" || n >= "A" && n <= "Z");
var je = (n) => J(n) || n >= "0" && n <= "9" || n === "-" || n === "." || n === "_" || !An.test(n);
var ve = (n, e, t) => {
  let r = n[e - 1], i = n[e + t.length];
  if (i === void 0) return false;
  if (t.length !== 4) return !J(r) && i > " " && i !== "" && !An.test(i);
  if (r === void 0 || Ge.includes(r)) return true;
  let s = e;
  for (; s > 0 && (n[s - 1] === ">" || n[s - 1] === " "); ) s -= 1;
  return r === ">" && (s === 0 || n[s - 1] === `
`);
};
var qe = (n, e, t) => {
  let r = t;
  for (; r > e; ) {
    if (n[r - 1] === ";") {
      let i = r - 2;
      for (; i >= e && J(n[i]); ) i -= 1;
      if (i < r - 2 && i >= e && n[i] === "&") {
        r = i;
        continue;
      }
    }
    if (!xe.includes(n[r - 1])) break;
    r -= 1;
  }
  return r;
};
var ze = (n, e, t, r) => {
  var l, a;
  let i = e;
  for (; i < n.length && je(n[i]); ) i += 1;
  i > t.end && (r.lastIndex = i, t.end = (a = (l = r.exec(n)) == null ? void 0 : l.index) != null ? a : n.length, t.trimmedEnd = qe(n, e, t.end));
  let s = Math.max(e, t.trimmedEnd), o = 0;
  for (let c = Math.min(i, s) - 1; c >= e; c -= 1) {
    if (n[c] === "_") return { end: -1, skipTo: c + 1 };
    if (n[c] === "." && ++o === 2) break;
  }
  return { end: s, skipTo: s };
};
var Xe = (n, e) => {
  let { text: t, regions: r } = n, i = new Uint8Array(t.length), s = Ue, o = e ? We : Ke, l = { end: -1, trimmedEnd: -1 };
  s.lastIndex = 0;
  for (let a = s.exec(t); a !== null; ) {
    let c = a.index, u = a[0];
    if ((r[c] === h.PROSE || r[c] === h.CODE_SPAN_OPEN) && ve(t, c, u) && !$(n, c) && !H(n, c)) {
      let f = u.length === 4 ? c : c + u.length, { end: p, skipTo: C } = ze(t, f, l, o);
      p !== -1 && i.fill(1, c, p), s.lastIndex = Math.max(s.lastIndex, C);
    }
    a = s.exec(t);
  }
  return i;
};
var In = (n, e, t = false) => {
  if (e < 0 || e >= n.text.length) return false;
  let r = t ? "autolinkMaskCjk" : "autolinkMask", i = n[r];
  return i === null && (i = Fe.test(n.text) ? Xe(n, t) : x, n[r] = i), i[e] === 1;
};
var k = (n, e) => bn(g(n), e);
var Ye = /^(\s*(?:[-*+]|\d+[.)]) +)>(=?\s*[$]?\d)/gm;
var En = (n) => !n || typeof n != "string" || !n.includes(">") ? n : n.replace(Ye, (e, t, r, i) => k(n, i) ? e : `${t}\\>${r}`);
var Mn = /^#{1,6}(?:[ \t]|$)/;
var On = /^(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
var Ve = /^(?:=+|-+)[ \t]*$/;
var Qe = /^(?:[*+-]|\d{1,9}[.)])$/;
var Ze = /^-{1,2}\u200B$/;
var Rn = (n) => n.listIndent > 0 || n.quoteDepth > 0 ? "contained" : "top";
var Je = (n, e, t, r) => Qe.test(n) && (e === "none" || e === "contained" && t.quoteDepth === 0 && t.contentStart === r);
var y = (n) => {
  let { text: e } = n, t = 0, r = 0, i = false, s = "none";
  for (let o = 0; o <= e.length; ) {
    let l = e.indexOf(`
`, o);
    l === -1 && (l = e.length);
    let a = l + 1, c = B(e, o, l), u = e.slice(c.contentStart, l).trim();
    if (l === e.length && u === "") break;
    u === "" || L(n, c.contentStart) || On.test(e.slice(o, l).trim()) || On.test(u) || Ve.test(u) && !i || l < e.length && Je(u, s, c, o) ? (t = a, i = false, s = "none") : i || c.listIndent > 0 || c.quoteDepth > r || Ze.test(u) || Mn.test(u) || u.startsWith("|") ? (t = c.contentStart, i = Mn.test(u) || u.startsWith("|"), s = i ? "none" : Rn(c)) : s === "none" && (s = Rn(c)), r = c.quoteDepth, o = a;
  }
  return Math.min(t, e.length);
};
var G = /^[\s_~*`]*$/;
var nt = /\s/;
var _ = (n) => nt.test(n);
var j = (n, e) => {
  let t = g(n), r = 1;
  for (let i = e - 1; i >= 0; i -= 1) if (!w(t, i)) {
    if (n[i] === "]") r += 1;
    else if (n[i] === "[" && (r -= 1, r === 0)) return i;
  }
  return -1;
};
var nn = (n, e) => O(g(n), e);
var Cn = (n, e) => $(g(n), e);
var Sn = (n, e, t) => {
  let r = 0;
  for (let a = e - 1; a >= 0; a -= 1) if (n[a] === `
`) {
    r = a + 1;
    break;
  }
  let i = n.length;
  for (let a = e; a < n.length; a += 1) if (n[a] === `
`) {
    i = a;
    break;
  }
  let s = n.substring(r, i), o = 0, l = false;
  for (let a of s) if (a === t) o += 1;
  else if (a !== " " && a !== "	") {
    l = true;
    break;
  }
  return o >= 3 && !l;
};
var Dn = ["*", "_", "~"];
var yn = (n, e) => {
  if (e <= 0) return "";
  let t = n.charCodeAt(e - 1);
  return t >= 56320 && t <= 57343 && e >= 2 ? n.slice(e - 2, e) : n[e - 1];
};
var _n = (n, e) => {
  var t;
  return e < n.length ? String.fromCodePoint((t = n.codePointAt(e)) != null ? t : 0) : "";
};
var U = (n) => n === "" || _(n);
var it = /[\p{P}\p{S}]/u;
var D = (n) => n !== "" && it.test(n);
var Nn = (n) => {
  let { marker: e, nextChar: t, prevChar: r } = n, i = (a) => e !== "~" && Dn.includes(a), s = i(t) || !(U(t) || D(t) && !U(r) && !D(r)), o = i(r) || !(U(r) || D(r) && !U(t) && !D(t));
  if (e === "_") {
    n.canClose = o && (!s || D(t)), n.canOpen = s && (!o || D(r));
    return;
  }
  let l = e === "~" && n.length > 2;
  n.canClose = o && !l, n.canOpen = s && !l;
};
var wn = (n, e, t, r, i, s) => {
  let o = { canClose: false, canOpen: false, closesPartially: false, count: t, index: e, length: t, marker: n, nextChar: i, pairsClosed: 0, pairsOpened: 0, prevChar: r, scope: s };
  return Nn(o), o;
};
var st = (n, e) => {
  let { text: t } = n, r = t.length;
  for (; r > 0 && O(n, r - 1, e); ) r -= 1;
  return r < t.length && t[r - 1] === "$" && t[r] !== "$" ? r : t.length;
};
var Hn = (n, e, t, r, i) => (n.regions[e] === h.PROSE || n.regions[e] === h.CODE_SPAN_OPEN) && !(e < t && O(n, e, r)) && !H(n, e) && !$(n, e) && !In(n, e, i);
var ot = (n, e, t, r, i) => {
  let { text: s } = n, o = [], l = [], a = -1;
  for (let c = e; c < s.length; c += 1) {
    let u = s[c];
    if (u !== "[" && u !== "]" || M(s, c) || !Hn(n, c, t, r, i)) continue;
    if (u === "[") {
      l.push(c);
      continue;
    }
    let d = l.pop();
    d !== void 0 && d > a && s[c + 1] === "(" && H(n, c + 2) && (o.push({ end: c, start: d }), (s[d - 1] !== "!" || M(s, d - 1)) && (a = d));
  }
  return o;
};
var lt = (n, e, t, r) => {
  var s, o;
  for (; t.at < n.length && n[t.at].start < e; ) r.push(n[t.at]), t.at += 1;
  let i = r.length;
  for (; i > 0 && r[i - 1].end <= e; ) i -= 1;
  if (i < r.length) {
    let l = 0;
    for (let a = 0; a < i; a += 1) r[a].end > e && (r[l] = r[a], l += 1);
    r.length = l;
  }
  return (o = (s = r.at(-1)) == null ? void 0 : s.start) != null ? o : -1;
};
var $n = (n, e, t, r) => {
  let { text: i } = n, s = [], o = st(n, t), l = ot(n, e, o, t, r).sort((d, f) => d.start - f.start || f.end - d.end), a = { at: 0 }, c = [], u = (d, f) => i[d] === f && Hn(n, d, o, t, r);
  for (let d = e; d < i.length; d += 1) {
    let f = i[d];
    if (!(Dn.includes(f) && u(d, f))) continue;
    let p = d + 1;
    for (; p < i.length && u(p, f); ) p += 1;
    let C = M(i, d), m = C ? d + 1 : d;
    p > m && s.push(wn(f, m, p - m, C ? f : yn(i, d), _n(i, p), lt(l, m, a, c))), d = p - 1;
  }
  return s;
};
var at = (n, e) => (e.canOpen || n.canClose) && (n.count + e.count) % 3 === 0 && !(n.count % 3 === 0 && e.count % 3 === 0);
var ct = (n, e) => n.marker !== e.marker ? false : e.marker === "~" ? n.count === e.count : !at(n, e);
var ut = 14;
var dt = (n) => n.marker === "~" ? 12 + n.count - 1 : (n.marker === "_" ? 6 : 0) + (n.canOpen ? 3 : 0) + n.count % 3;
var en = (n) => Array.from({ length: ut }, () => n);
var ft = (n) => n === "~" ? [12, 14] : n === "_" ? [6, 12] : [0, 6];
var mt = (n, e, t) => {
  let [r, i] = ft(e.marker);
  for (let s = r; s < i; s += 1) n[s] > t && (n[s] = t);
};
var Bn = (n, e) => {
  for (let t = 0; t < n.length; t += 1) n[t] > e && (n[t] = e);
};
var ht = (n, e, t, r, i) => {
  for (; r.count > 0; ) {
    let s = dt(r), o = n.length - 1, l = Math.max(e, t[s]);
    for (; o >= l && !ct(n[o], r); ) o -= 1;
    if (o < l) {
      t[s] = n.length;
      return;
    }
    let a = n[o], c = 1;
    r.marker === "~" ? c = r.count : a.count >= 2 && r.count >= 2 && (c = 2), a.count -= c, r.count -= c, a.pairsOpened += 1, r.pairsClosed += 1, r.closesPartially = a.count > 0, i.push({ closer: r, opener: a, used: c }), a.count > 0 ? (mt(t, a, o), n.length = o + 1) : n.length = o, Bn(t, n.length);
  }
};
var gt = (n, e, t) => {
  var o, l, a, c;
  let r = [], i = [], s = [en(0)];
  for (let u of n) {
    if (!e(u)) {
      for (let d = 0; d < u.pairsClosed; d += 1) r.length = (o = i.pop()) != null ? o : 0, s.pop(), Bn((l = s.at(-1)) != null ? l : [], r.length);
      for (let d = 0; d < u.pairsOpened; d += 1) i.push(r.length), s.push(en(r.length));
      continue;
    }
    u.canClose && ht(r, (a = i.at(-1)) != null ? a : 0, (c = s.at(-1)) != null ? c : en(0), u, t), u.canOpen && u.count > 0 && r.push(u);
  }
  return r;
};
var v = (n) => n.marker === "~";
var Pn = (n) => n.marker !== "~";
var pt = (n) => {
  let e = n.find((t) => !v(t) || t.length <= 2);
  return e && v(e) ? [v, Pn] : [Pn, v];
};
var Un = (n) => {
  let e = /* @__PURE__ */ new Map();
  for (let s of n) {
    let o = e.get(s.scope);
    o ? o.push(s) : e.set(s.scope, [s]);
  }
  let t = [], r = pt(n), i = [];
  for (let [s, o] of e) {
    let l = r.flatMap((a) => gt(o, a, t));
    s === -1 && (i = l);
  }
  return { literal: n.reduce((s, o) => s + o.count, 0), open: i.sort((s, o) => o.index - s.index), pairs: t, runs: n };
};
var q = (n, e, t = false) => {
  let r = g(n);
  return Un($n(r, y(r), e, t));
};
var Fn = (n, e, t, r = false) => {
  let i = g(n), s = y(i);
  return { cjkAutolinkBoundary: r, inlineMath: t, insertAt: e, runs: $n(i, s, t, r), slow: s > e || e > 0 && ($(i, e - 1) || O(i, e - 1, t) || L(i, e - 1)), text: n };
};
var bt = (n, e) => n.text.slice(0, n.insertAt) + e + n.text.slice(n.insertAt);
var z = (n, e) => {
  if (n.slow) return q(bt(n, e), n.inlineMath, n.cjkAutolinkBoundary);
  let { insertAt: t, text: r } = n, i = n.runs.map((c) => E(I({}, c), { closesPartially: false, count: c.length, pairsClosed: 0, pairsOpened: 0 })), s = _n(r, t), o = (c) => c < e.length ? e[c] : s, l = 0, a = i.at(-1);
  if (a && a.scope === -1 && a.index + a.length === t) {
    for (; e[l] === a.marker; ) l += 1;
    a.length += l, a.count = a.length, a.nextChar = o(l), Nn(a);
  }
  for (; l < e.length; ) {
    let c = l + 1;
    for (; e[c] === e[l]; ) c += 1;
    i.push(wn(e[l], t + l, c - l, l === 0 ? yn(r, t) : e[l - 1], o(c), -1)), l = c;
  }
  return Un(i);
};
var Ln = (n) => n.opener.marker === "~" ? "~" : n.opener.marker + n.used;
var kt = (n) => {
  var i, s;
  let e = [...n].sort((o, l) => o.opener.index - l.opener.index || l.closer.index - o.closer.index), t = /* @__PURE__ */ new Map(), r = [];
  for (let o of e) {
    for (; ((s = (i = r.at(-1)) == null ? void 0 : i.closer.index) != null ? s : Number.POSITIVE_INFINITY) < o.closer.index; ) r.pop();
    let l = r.at(-1);
    t.set(o, l && l.opener.index === o.opener.index ? t.get(l) : l), ((l == null ? void 0 : l.opener.index) !== o.opener.index || l.closer !== o.closer) && r.push(o);
  }
  return t;
};
var At = (n) => D(n.opener.prevChar) && !U(n.opener.nextChar) && !D(n.opener.nextChar);
var It = (n, e) => {
  let t = (i) => i.closer.index + i.closer.length > e, r = kt(n.pairs);
  return n.pairs.some((i) => {
    let s = r.get(i);
    return s !== void 0 && Ln(s) === Ln(i) && (t(i) || t(s) && !At(i));
  });
};
var Et = /[^\s*_~]/;
var Mt = (n) => {
  let e = n.text.lastIndexOf(`
`, n.insertAt - 1) + 1, { contentStart: t } = B(n.text, e, n.insertAt);
  return !Et.test(n.text.slice(t, n.insertAt));
};
var Kn = (n, e, t, r, i) => {
  if (Mt(t)) return;
  let s = z(t, r);
  if (s.literal > e - r.length) return;
  let o = new Map(n.runs.map((a) => [a.index, a.count]));
  return s.runs.every((a) => {
    var c;
    return i.has(a.index) || a.index + a.length > t.insertAt ? a.count === 0 : a.count === ((c = o.get(a.index)) != null ? c : 0);
  }) && !It(s, t.insertAt) ? s.literal : void 0;
};
var N = (n) => {
  let e = g(n);
  if (e.openFence) return n;
  let t = e.openSpan;
  if (!t || t.start < y(e)) return n;
  let r = n.length;
  for (; r > 0 && _(n[r - 1]); ) r -= 1;
  let i = n.slice(t.start + t.runLength, r);
  if (!i || G.test(i)) return n;
  let s = 0, o = r - 1;
  for (; o >= 0 && n[o] === "`"; ) s += 1, o -= 1;
  if (s >= t.runLength) return n;
  let l = r - s, a = n.lastIndexOf(`
`, l - 1) + 1, u = s > 0 && t.runLength >= 3 && n.slice(a, l).trim() === "" ? ` ${"`".repeat(t.runLength)}` : "`".repeat(t.runLength - s);
  return n.slice(0, r) + u + n.slice(r);
};
var sn = (n) => n.marker === "~" ? "strikethrough" : n.count >= 3 ? "boldItalic" : n.count === 2 && n.marker === "*" ? "bold" : "italic";
var Ot = (n) => {
  let e = n.length;
  for (; e > 0 && _(n[e - 1]); ) e -= 1;
  return n[e - 1] === "\\" && !M(n, e - 1) ? e - 1 : e;
};
var Rt = (n, e, t) => t === "" ? n : n.slice(0, e) + t + n.slice(e);
var Wn = (n, e, t) => {
  let r = e - 1;
  for (; r >= 0 && G.test(n[r]); ) r -= 1;
  let i = /* @__PURE__ */ new Map();
  for (let o = 1; o < t.runs.length; o += 1) i.set(t.runs[o].index, t.runs[o - 1]);
  let s = /* @__PURE__ */ new Map();
  for (let o of t.pairs) s.has(o.closer.index) || s.set(o.closer.index, o.opener);
  return { firstClosedBy: s, lastContent: r, previousRun: i };
};
var Tt = /^[A-Za-z0-9]$/;
var Ct = /^[\p{L}\p{N}]/u;
var tn = (n) => Tt.test(n);
var St = (n, e, t) => {
  var s, o;
  if (!(e.marker === "*" && tn((s = n[e.index - 1]) != null ? s : "") && Ct.test(n.slice(e.index + e.length, e.index + e.length + 2)))) return false;
  let r = t.previousRun.get(e.index);
  if (!((r == null ? void 0 : r.marker) === "*" && [...n.slice(r.index + r.length, e.index)].every(tn))) return true;
  let i = t.firstClosedBy.get(r.index);
  return i !== void 0 && tn((o = n[i.index - 1]) != null ? o : "");
};
var Pt = /^[,;]/;
var Lt = (n, e) => {
  var t, r;
  return _((t = n[e.index - 1]) != null ? t : " ") && Pt.test((r = n[e.index + e.length]) != null ? r : "");
};
var Dt = (n, e) => n[e.index - 1] === e.marker && M(n, e.index - 1);
var xn = /\S/g;
var yt = (n, e) => {
  let t = n.indexOf(`
`, e.index + e.length);
  return t === -1 ? false : (xn.lastIndex = t, xn.test(n));
};
var _t = (n, e, t) => e.index + e.length > t.lastContent || e.marker === "~" && e.count === 1 || e.marker === "_" && e.length >= 4 || St(n, e, t) || Lt(n, e) || Dt(n, e);
var Nt = 4;
var vn = 16;
var wt = 25e4;
var qn = (n, e) => (n.remaining -= e.base.runs.length + 1, n.remaining >= 0);
var Ht = (n, e, t, r, i) => {
  let s = new Set(r), o;
  for (let l of i) {
    if (!qn(e, n)) return;
    let a = Kn(n.match, n.literal, n.base, t.closers + l, s);
    a !== void 0 && (!o || a < o.literal) && (o = { closers: t.closers + l, literal: a, targets: r });
  }
  return o;
};
var $t = (n, e) => {
  let [t] = n, r = t.marker.repeat(t.count - e), i = true;
  for (let s of n.slice(1)) r += s.marker.repeat(s.count), i && (i = s.marker === t.marker);
  if (!(r.length > vn)) return i ? Array.from({ length: r.length + e + 2 }, (s, o) => t.marker.repeat(o + 1)) : Array.from({ length: e + 1 }, (s, o) => t.marker.repeat(o) + r);
};
var Bt = (n) => {
  var r;
  let e = /* @__PURE__ */ new Map();
  for (let i of n) {
    let s = i.marker + i.count;
    e.set(s, [...(r = e.get(s)) != null ? r : [], i]);
  }
  if (e.size > 1 && e.size < n.length) return;
  let t = /* @__PURE__ */ new Set();
  for (let i of e.values()) {
    if (i.length > 1 && (i[0].count === 1 || i[0].marker === "~")) return;
    i.length % 2 === 1 && t.add(i.reduce((s, o) => o.index > s.index ? o : s));
  }
  return n.filter((i) => t.has(i));
};
var Gn = (n, e, t, r) => {
  var C;
  let { flags: i, gates: s, text: o, trailing: l } = n, a = [];
  for (let m of t) if (!(m.length > vn || !i[sn(m)]) && !_t(o, m, s) && (a.push(m), a.length > Nt)) return e;
  let c = (C = Bt(a)) == null ? void 0 : C.filter((m) => !yt(o, m));
  if (c === void 0) return e;
  let u = (m, b) => {
    let [R] = b, A = [...m.targets, ...b.map((se) => se.index)], ie = m.closers === "" && (l == null ? void 0 : l.marker) === R.marker ? Math.min(l.count, R.count - 1) : 0, dn = $t(b, ie);
    if (!dn) return false;
    let F = Ht(n, r, m, A, dn);
    if (!(F === void 0 && r.remaining < 0)) return F && Object.assign(m, F), F !== void 0;
  }, d = (m) => {
    let b = E(I({}, e), { targets: [...e.targets] });
    for (let R = 0; R < m.length; R += 1) {
      if (R < m.length - 1) {
        let A = u(b, m.slice(R));
        if (A === void 0) return;
        if (A) break;
      }
      if (u(b, [m[R]]) === void 0) return;
    }
    return b;
  }, f = [[]];
  for (let m of c) f.push(...f.map((b) => [...b, m]));
  f.reverse();
  let p = e;
  for (let m of f) if (m.length > 0) {
    let b = d(m);
    if (!b) return;
    b.literal < p.literal && (p = b);
  }
  return p;
};
var jn = (n, e, t, r = []) => {
  let i = Gn(n, { closers: "", literal: n.literal, targets: r }, e, t);
  for (; i && i.closers !== ""; ) {
    if (!qn(t, n)) return;
    let s = z(n.base, i.closers).open.filter((l) => l.index < n.insertAt), o = Gn(n, i, s, t);
    if (!o || o.closers === i.closers) {
      i = o;
      break;
    }
    i = o;
  }
  return i;
};
var rn = (n, e) => {
  let t = Ot(n), r = q(n, e.inlineMath, e.cjkAutolinkBoundary), i = r.runs.at(-1), s = i && i.index + i.length === t ? i : void 0, o = { base: Fn(n, t, e.inlineMath, e.cjkAutolinkBoundary), flags: e, gates: Wn(n, t, r), insertAt: t, literal: r.literal, match: r, text: n, trailing: s }, l = { remaining: wt }, a = jn(o, r.open, l);
  if (s && s.count < s.length) {
    let c = q(n.slice(0, s.index), e.inlineMath, e.cjkAutolinkBoundary), u = E(I({}, s), { count: s.length }), d = s.count > 0 || s.closesPartially, f = E(I({}, c), { runs: [...c.runs, u] }), p = jn(E(I({}, o), { gates: Wn(n, t, f), literal: c.literal + u.count, match: f, trailing: u }), c.open, l, d ? [] : [s.index]);
    if (!p) return n;
    let C = new Set(p.targets), m = z(o.base, p.closers), b = new Map(r.runs.map((A) => [A.index, A.count])), R = m.runs.every((A) => A.index >= s.index || C.has(A.index) || A.count === b.get(A.index));
    a && p.literal < a.literal && R && (a = p);
  }
  return a ? Rt(n, t, a.closers) : n;
};
var X = (n, e) => {
  if (!(e.inlineCode && g(n).openSpan)) return rn(n, e);
  let t = N(n);
  if (t !== n) {
    let i = rn(t, e);
    return i === t ? n : i;
  }
  let r = rn(n, e);
  return N(r) === r ? r : n;
};
var Ut = /<[a-zA-Z/][^>]*$/;
var Ft = /[a-zA-Z/]/;
var Kt = (n) => n.includes("$") || n.includes("\\(") || n.includes("\\[");
var Wt = (n, e) => {
  let t = n[e + 1];
  return t !== void 0 && Ft.test(t);
};
var zn = (n) => {
  let e = n.match(Ut);
  if (!e || e.index === void 0) return n;
  let t = Kt(n);
  for (let r = e.index; r < n.length; r += 1) if (!(n[r] !== "<" || !Wt(n, r)) && !k(n, r) && !(t && nn(n, r))) return n.substring(0, r).trimEnd();
  return n;
};
var xt = (n) => kn(n, "$");
var Gt = (n) => {
  let e = g(n), t = 0;
  for (let r = 0; r < n.length; r += 1) {
    if (n[r] === "\\") {
      r += 1;
      continue;
    }
    e.regions[r] === h.PROSE && n[r] === "$" && (r + 1 < n.length && n[r + 1] === "$" ? r += 1 : t += 1);
  }
  return t;
};
var jt = (n) => {
  if (n.endsWith("$") && !n.endsWith("$$")) return `${n}$`;
  let e = n.indexOf("$$");
  return e !== -1 && n.indexOf(`
`, e) !== -1 && !n.endsWith(`
`) ? `${n}
$$` : `${n}$$`;
};
var on = (n) => xt(n) % 2 === 0 ? n : jt(n);
var ln = (n) => Gt(n) % 2 === 1 ? `${n}$` : n;
var S = "streamdown:incomplete-image";
var vt = (n, e, t, r) => {
  if (K(n, e + 1) !== -1) return null;
  let i = j(n, e);
  if (i < r || k(n, i)) return null;
  let s = i > 0 && n[i - 1] === "!", o = s ? i - 1 : i, l = n.substring(0, o), a = n.substring(i + 1, e);
  return s ? `${l}![${a}](${S})` : t === "text-only" ? `${l}${a}` : `${l}[${a}](streamdown:incomplete-link)`;
};
var qt = (n, e) => {
  let t = new Int32Array(n.length).fill(-1), r = [];
  for (let i = 0; i < n.length; i += 1) w(e, i) || (n[i] === "[" ? r.push(i) : n[i] === "]" && r.length > 0 && (t[r.pop()] = i));
  return { closeOf: t, lastClose: n.lastIndexOf("]"), lastParen: n.lastIndexOf(")") };
};
var Xn = (n, e, t, r) => {
  for (let i = t; i < e; i++) if (n[i] === "[" && !k(n, i)) {
    if (i > 0 && n[i - 1] === "!") continue;
    let s = r.closeOf[i];
    if (s === -1) return i;
    if (s + 1 < n.length && n[s + 1] === "(" && r.lastParen >= s + 2) {
      let o = K(n, s + 1);
      o !== -1 && (i = o);
    }
  }
  return e;
};
var zt = (n, e, t, r, i) => {
  let s = e > 0 && n[e - 1] === "!", o = s ? e - 1 : e;
  if (i.lastClose <= e) {
    let a = n.substring(0, o);
    if (s) {
      let c = n.substring(e + 1);
      return `${a}![${c}](${S})`;
    }
    if (t === "text-only") {
      let c = Xn(n, e, r, i);
      return n.substring(0, c) + n.substring(c + 1);
    }
    return `${n}](streamdown:incomplete-link)`;
  }
  if (i.closeOf[e] === -1) {
    let a = n.substring(0, o);
    if (s) {
      let c = n.substring(e + 1);
      return `${a}![${c}](${S})`;
    }
    if (t === "text-only") {
      let c = Xn(n, e, r, i);
      return n.substring(0, c) + n.substring(c + 1);
    }
    return `${n}](streamdown:incomplete-link)`;
  }
  return null;
};
var Xt = (n, e, t) => {
  let r = t.closeOf[e];
  return r !== -1 && n[r + 1] === "(" && t.lastParen >= r + 2 && K(n, r + 1) !== -1;
};
var Yt = (n, e) => {
  let t = g(n), r = y(t), i = n.lastIndexOf("](");
  if (i >= r && !k(n, i)) {
    let l = vt(n, i, e, r);
    if (l !== null) return l;
  }
  let s = qt(n, t), o = false;
  for (let l = n.lastIndexOf("["); l >= r; l = l === 0 ? -1 : n.lastIndexOf("[", l - 1)) {
    let a = !(l > 0 && n[l - 1] === "!" || L(t, l) || w(t, l));
    if (a && o) continue;
    let c = a && Xt(n, l, s);
    if (o || (o = c), !(c || k(n, l))) {
      let u = zt(n, l, e, r, s);
      if (u !== null) return u;
    }
  }
  return n;
};
var Vt = 32;
var Yn = (n, e) => {
  let t = n;
  for (let r = 0; r < Vt; r += 1) {
    let i = Yt(t, e);
    if (i === t) return i;
    t = i;
  }
  return t;
};
var Qt = (n) => n.endsWith("](streamdown:incomplete-link)") || n.endsWith(`](${S})`);
var an = (n, e = "protocol", t = false) => {
  let r = Yn(n, e);
  if (r !== n || !t || Qt(n)) return r;
  let i = g(n).openSpan;
  if (!i || n.lastIndexOf("[", i.start) === -1) return n;
  let s = n.trimEnd(), o = N(s);
  if (o === s) return n;
  let l = Yn(o, e);
  return l === o ? n : l + n.slice(s.length);
};
var Zt = /(?:^|\s)(\*{1,2}|_{1,2}|~~)$/;
var Jt = /^(?: {4}|\t)/;
var nr = (n, e) => {
  let t = 0;
  for (let r = n.lastIndexOf(`
`, e - 1) + 1; r < e; r += 1) {
    let i = n[r];
    i === "\\" ? r += 1 : t ? (i === "(" && (t += 1), i === ")" && (t -= 1)) : i === "]" && n[r + 1] === "(" && (t = 1, r += 1);
  }
  return t > 0;
};
var cn = (n, e) => {
  let t = Zt.exec(n);
  if (!t || t.index + t[0].length !== n.length) return n;
  let r = t[1][0];
  if ((e == null ? void 0 : e[sn({ marker: r, count: t[1].length })]) === false) return n;
  let i = n.length - t[1].length, s = n.slice(n.lastIndexOf(`
`, i - 1) + 1);
  return Jt.test(s) || Sn(n, i, r) || k(n, i) || O(g(n), i, (e == null ? void 0 : e.inlineKatex) === true) || Cn(n, i) || nr(n, i) ? n : n.slice(0, i);
};
var er = /^-{1,2}$/;
var tr = /^[\s]*-{1,2}[\s]+$/;
var rr = /^[ \t]*-[ \t]+$/;
var ir = /^={1,2}$/;
var sr = /^[\s]*={1,2}[\s]+$/;
var Qn = /^ {0,3}(?:[-+*]|(\d{1,9})[.)])(?: +|\t)/;
var Zn = /^ {0,3}>/;
var or = /^[ \t]*/;
var lr = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/;
var ar = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|`{3}|~{3}|<)/;
var cr = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
var ur = (n) => {
  var t, r;
  let e = 0;
  for (let i of (r = (t = or.exec(n)) == null ? void 0 : t[0]) != null ? r : "") e += i === "	" ? 4 - e % 4 : 1;
  return e;
};
var dr = (n) => {
  for (let e = n.length - 1; e >= 0; e--) {
    let t = n[e], r = Qn.exec(t);
    if ((r == null ? void 0 : r[1]) === void 0) return t.trim().length === 0 || !!r || Zn.test(t);
    if (r[1] === "1") return true;
  }
  return true;
};
var fr = (n, e, t) => {
  let r = Qn.exec(n);
  return r ? r[1] !== void 0 && !dr(t) ? false : ur(e) < r[0].length : Zn.test(n);
};
var un = (n, e = Number.POSITIVE_INFINITY) => {
  let t = 0, r = 0;
  for (; t < e; ) {
    let i = r;
    for (; n[i] === " " && i - r < 3; ) i += 1;
    if (n[i] !== ">") break;
    t += 1, r = n[i + 1] === " " ? i + 2 : i + 1;
  }
  return { depth: t, rest: n.slice(r) };
};
var Vn = (n) => n.trim().length === 0 || ar.test(n) || cr.test(n);
var mr = (n, e) => {
  for (let t = n.length - 1; t >= 0; t--) {
    let r = un(n[t]);
    if (r.depth === e) return t < n.length - 1 && Vn(r.rest) ? -1 : t;
    if (r.depth > e || Vn(r.rest) || lr.test(r.rest)) return -1;
  }
  return -1;
};
var Jn = (n) => {
  if (!n || typeof n != "string") return n;
  let e = n.lastIndexOf(`
`);
  if (e === -1) return n;
  let t = un(n.substring(e + 1)), r = t.rest, i = r.trim(), s = er.test(i) && (!r.match(tr) || rr.test(r)), o = ir.test(i) && !r.match(sr);
  if (!(s || o) || g(n).openFence) return n;
  let l = n.substring(0, e).split(`
`), a = mr(l, t.depth);
  if (a === -1) return n;
  let c = l.slice(0, a + 1), u = t.depth === 0 ? c : c.map((f) => {
    let p = un(f, t.depth);
    return p.depth < t.depth ? "" : p.rest;
  }), d = u.at(-1);
  return d && d.trim().length > 0 && !fr(d, r, u) ? `${n}​` : n;
};
var hr = String.raw`([\p{L}\p{N}_])~(?!~)(?=[\p{L}\p{N}_])`;
var gr = String.raw`<[a-z][\w-]*\s[^<>\n]*>`;
var ne = String.raw`[^\s"'<>\x60()\[\]]`;
var ee = String.raw`(?:${ne}|\(${ne}*\))*`;
var pr = String.raw`(?:^|[^a-z])https?:\/\/${ee}`;
var br = String.raw`(?:^|[\t\n\r (*_\[\]~])www\.${ee}`;
var kr = new RegExp(`(${gr}|${pr}|${br})|${hr}`, "giu");
var te = (n) => !n || typeof n != "string" || !n.includes("~") ? n : n.replace(kr, (e, t, r, i) => {
  if (t) return e;
  let s = i + r.length;
  return k(n, s) ? e : `${r}\\~`;
});
var Ar = /^(?:[ \t]*>)*[ \t]*(?:[-+*]|\d+[.)])[ \t]+$/;
var re = (n, e) => {
  if (!n.endsWith(" ") || n.endsWith("  ")) return n;
  let t = n.slice(n.lastIndexOf(`
`) + 1);
  if (Ar.test(t)) return n;
  let r = n.slice(0, -1);
  return e != null && e.pendingInlineMarkers && cn(r, e) !== r ? n : r;
};
var P = (n) => n !== false;
var Y = (n) => n === true;
var T = { SINGLE_TILDE: 0, COMPARISON_OPERATORS: 5, HTML_TAGS: 10, SETEXT_HEADINGS: 15, LINKS: 20, EMPHASIS: 30, INLINE_CODE: 50, KATEX: 70, INLINE_KATEX: 75, DEFAULT: 100 };
var Ir = [{ handler: { name: "singleTilde", handle: te, priority: T.SINGLE_TILDE }, optionKey: "singleTilde" }, { handler: { name: "comparisonOperators", handle: En, priority: T.COMPARISON_OPERATORS }, optionKey: "comparisonOperators" }, { handler: { name: "htmlTags", handle: zn, priority: T.HTML_TAGS }, optionKey: "htmlTags" }, { handler: { name: "setextHeadings", handle: Jn, priority: T.SETEXT_HEADINGS }, optionKey: "setextHeadings" }, { handler: { name: "links", handle: an, priority: T.LINKS }, optionKey: "links", earlyReturn: (n) => n.endsWith("](streamdown:incomplete-link)") || n.endsWith(`](${S})`) }, { handler: { name: "emphasis", handle: (n) => n, priority: T.EMPHASIS }, optionKey: "italic" }, { handler: { name: "inlineCode", handle: N, priority: T.INLINE_CODE }, optionKey: "inlineCode" }, { handler: { name: "katex", handle: on, priority: T.KATEX }, optionKey: "katex" }, { handler: { name: "inlineKatex", handle: ln, priority: T.INLINE_KATEX }, optionKey: "inlineKatex" }];
var Er = (n, e, t) => {
  let r = g(n);
  if (r.openSpan || O(r, n.length - 1, e.inlineMath) || P(t == null ? void 0 : t.katex) && on(n) !== n || Y(t == null ? void 0 : t.inlineKatex) && ln(n) !== n) return n;
  let i = n.endsWith(`](${S})`) ? S : "streamdown:incomplete-link", s = n.length - i.length - 3, o = j(n, s);
  if (o === -1) return n;
  let l = `${n.slice(0, o + 1)}x${n.slice(s)}`, a = X(l, e), c = a.startsWith(l) ? a.slice(l.length) : "";
  if (c === "") return n;
  let u = n + c;
  return X(u, e) === u ? u : n;
};
var Mr = (n) => {
  var i;
  let e = (i = n == null ? void 0 : n.linkMode) != null ? i : "protocol", t = { bold: P(n == null ? void 0 : n.bold), boldItalic: P(n == null ? void 0 : n.boldItalic), cjkAutolinkBoundary: Y(n == null ? void 0 : n.cjkAutolinkBoundary), inlineCode: P(n == null ? void 0 : n.inlineCode), inlineMath: Y(n == null ? void 0 : n.inlineKatex), italic: P(n == null ? void 0 : n.italic), strikethrough: P(n == null ? void 0 : n.strikethrough) }, r = t.bold || t.boldItalic || t.italic || t.strikethrough;
  return Ir.filter(({ handler: s, optionKey: o }) => s.name === "links" ? P(n == null ? void 0 : n.links) || P(n == null ? void 0 : n.images) : s.name === "emphasis" ? r : s.name === "inlineKatex" ? Y(n == null ? void 0 : n.inlineKatex) : P(n == null ? void 0 : n[o])).map(({ handler: s, earlyReturn: o }) => s.name === "links" ? { handler: E(I({}, s), { handle: (l) => an(l, e, t.inlineCode) }), earlyReturn: e === "protocol" ? o : void 0, finish: r ? (l) => Er(l, t, n) : void 0 } : s.name === "emphasis" ? { handler: E(I({}, s), { handle: (l) => X(l, t) }), earlyReturn: o } : { handler: s, earlyReturn: o });
};
var Or = (n) => {
  let e = n.length - 1;
  if (n[e] !== "\\" || M(n, e)) return false;
  let t = g(n);
  return t.regions[e] === h.PROSE && !O(t, e);
};
var Rr = (n, e) => {
  var a;
  if (!n || typeof n != "string") return n;
  let t = e != null && e.pendingInlineMarkers ? cn(n, e) : n, r = re(t, e), i = Mr(e), s = ((a = e == null ? void 0 : e.handlers) != null ? a : []).map((c) => {
    var u;
    return { handler: E(I({}, c), { priority: (u = c.priority) != null ? u : T.DEFAULT }), earlyReturn: void 0, finish: void 0 };
  }), o = [...i, ...s].sort((c, u) => {
    var d, f;
    return ((d = c.handler.priority) != null ? d : 0) - ((f = u.handler.priority) != null ? f : 0);
  }), l = (c) => {
    let u = c;
    for (let { handler: d, earlyReturn: f, finish: p } of o) if (u = d.handle(u), f != null && f(u)) return p ? p(u) : u;
    return re(u, e);
  };
  try {
    if (!Or(r)) return l(r);
    let c = `${r}\\`, u = l(c);
    return u === c ? r : u;
  } finally {
    pn();
  }
};
var wi = Rr;
function keepTypedListItemNumber(list2, typed2, store) {
  const item = list2.children.at(-1);
  const previous3 = list2.children.at(-2);
  const start2 = list2.start ?? 1;
  const keeping = previous3 !== void 0 && store.read(previous3) !== void 0;
  if (item === void 0 || !keeping && typed2 === start2) {
    return;
  }
  if (!keeping) {
    for (const earlier of list2.children.slice(0, -1)) {
      store.write(earlier, start2);
    }
  }
  store.write(item, typed2);
}
var GITHUB_CALLOUT_KINDS = ["note", "tip", "important", "warning", "caution"];
var GITHUB_CALLOUT_SANITIZE_ATTRIBUTE = [
  "dataCallout",
  ...GITHUB_CALLOUT_KINDS
];
var GITHUB_CALLOUT_MARKER = /^\[!([a-z]+)\](?:[ \t]*\r?\n|$)/i;
var HTML_COMMENTS_ONLY = /^\s*(?:<!--(?:(?!-->)[\s\S])*-->\s*)+$/;
function readGitHubCalloutKind(value) {
  return GITHUB_CALLOUT_KINDS.find((kind) => kind === value) ?? null;
}
function takeGitHubCalloutMarker(node2) {
  const markerIndex = node2.children.findIndex(
    (child) => child.type !== "html" || !HTML_COMMENTS_ONLY.test(child.value)
  );
  const paragraph = node2.children[markerIndex];
  if (paragraph?.type !== "paragraph") {
    return null;
  }
  const text4 = paragraph.children[0];
  if (text4?.type !== "text") {
    return null;
  }
  const match = GITHUB_CALLOUT_MARKER.exec(text4.value);
  const kind = readGitHubCalloutKind(match?.[1]?.toLowerCase());
  if (!match || !kind) {
    return null;
  }
  const remainder = text4.value.slice(match[0].length);
  const markerEndsLine = match[0].endsWith("\n") || paragraph.children.length === 1;
  if (remainder) {
    text4.value = remainder;
  } else if (markerEndsLine || paragraph.children[1]?.type === "break") {
    paragraph.children.splice(0, markerEndsLine ? 1 : 2);
    if (paragraph.children.length === 0) {
      node2.children.splice(markerIndex, 1);
    }
  } else {
    return null;
  }
  return kind;
}
function forEachGitHubCallout(node2, mark) {
  if (node2.type === "blockquote") {
    const kind = takeGitHubCalloutMarker(node2);
    if (kind) {
      mark(node2, kind);
    }
  } else if (node2.type !== "list" && "children" in node2) {
    node2.children.forEach((child) => forEachGitHubCallout(child, mark));
  }
}
var PROSE_URL_TERMINATOR_SOURCE = String.raw`(?![\0-\x7f])[\p{Ps}\p{Pe}\p{Pi}\p{Pf}\p{Z}\u3001\u3002\uFF0C\uFF0E\uFF01\uFF1F\uFF1A\uFF1B\uFF61\uFF64\u2026\u2025\u2014]`;
var ARABIC_SENTENCE_MARKS = String.raw`\u060C\u061B\u061F\u06D4`;
var TRAILING_ARABIC_MARK_SOURCE = String.raw`[${ARABIC_SENTENCE_MARKS}](?=[.,:;!?"'*_~)\]}${ARABIC_SENTENCE_MARKS}]{0,4}(?:\s|$|${PROSE_URL_TERMINATOR_SOURCE}))`;
var ARABIC_SENTENCE_MARK = new RegExp(`[${ARABIC_SENTENCE_MARKS}]`);
var NOT_PROSE_URL_TERMINATOR = `(?!${PROSE_URL_TERMINATOR_SOURCE})`;
var HTTP_URL_EXCLUDED_CHARS = String.raw`\s"'*(){}|\\^<>\x60`;
var IPV6_HTTP_HOST_SOURCE = String.raw`(?:(?:${NOT_PROSE_URL_TERMINATOR}[^${HTTP_URL_EXCLUDED_CHARS}!\/?#\[\]])*@)?\[[\dA-Fa-f:.]+\]`;
var PROSE_HTTP_URL_CHAR_SOURCE = String.raw`(?:(?!\]\()${NOT_PROSE_URL_TERMINATOR}[^${HTTP_URL_EXCLUDED_CHARS}])`;
var PROSE_HTTP_URL_LAST_CHAR_SOURCE = String.raw`${NOT_PROSE_URL_TERMINATOR}[^\s"'*:;,.!?{}|\\^~\[\]\x60()<>${ARABIC_SENTENCE_MARKS}]`;
var PROSE_HTTP_URL_PARENS_SOURCE = String.raw`\(${PROSE_HTTP_URL_CHAR_SOURCE}*\)`;
var PROSE_HTTP_URL_HOST_CHAR_SOURCE = String.raw`(?:(?![,;]https?:\/\/)${NOT_PROSE_URL_TERMINATOR}[^${HTTP_URL_EXCLUDED_CHARS}!\/?#])`;
var PROSE_HTTP_URL_BODY_SOURCE = String.raw`${PROSE_HTTP_URL_HOST_CHAR_SOURCE}*` + String.raw`(?:[\/?#](?:${PROSE_HTTP_URL_CHAR_SOURCE}|${PROSE_HTTP_URL_PARENS_SOURCE})*` + String.raw`(?:${PROSE_HTTP_URL_LAST_CHAR_SOURCE}|${PROSE_HTTP_URL_PARENS_SOURCE})` + String.raw`|${PROSE_HTTP_URL_LAST_CHAR_SOURCE})`;
var PROSE_HTTP_URL_BODY_AHEAD_SOURCE = String.raw`(?=${PROSE_HTTP_URL_HOST_CHAR_SOURCE}*?(?:${PROSE_HTTP_URL_LAST_CHAR_SOURCE}` + String.raw`|\?${PROSE_HTTP_URL_CHAR_SOURCE}*?(?:${PROSE_HTTP_URL_LAST_CHAR_SOURCE}|${PROSE_HTTP_URL_PARENS_SOURCE})))`;
var PROSE_HTTP_URL_SOURCE = String.raw`https?:\/\/(?:${IPV6_HTTP_HOST_SOURCE}|${PROSE_HTTP_URL_BODY_AHEAD_SOURCE})(?:${PROSE_HTTP_URL_BODY_SOURCE})?`;
var PROSE_URL_CUT_SOURCE = `${PROSE_URL_TERMINATOR_SOURCE}|${TRAILING_ARABIC_MARK_SOURCE}`;
var PROSE_URL_TERMINATOR = new RegExp(PROSE_URL_TERMINATOR_SOURCE, "u");
var PROSE_URL_END = new RegExp(String.raw`\s|${PROSE_URL_CUT_SOURCE}`, "u");
var PROSE_URL_TERMINATOR_RUN = new RegExp(`((?:${PROSE_URL_CUT_SOURCE})+)`, "u");
var GLUED_CLOSER_SOURCE = String.raw`\)(?=(?![\0-\x7f])\p{L})`;
var GLUED_CLOSER = new RegExp(GLUED_CLOSER_SOURCE, "u");
var PAREN_OR_SCHEME = new RegExp(
  String.raw`(${GLUED_CLOSER_SOURCE})|=(\(*)https?:\/\/|[()]|:\/\/|[\s"'<>\x60]+`,
  "gu"
);
var CJK_LETTER_SOURCE = String.raw`[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]`;
var CJK_LETTER = new RegExp(CJK_LETTER_SOURCE, "u");
var CJK_BOUNDARY_OR_PAREN = new RegExp(`([A-Za-z0-9*])(?=${CJK_LETTER_SOURCE})|[()]`, "gu");
var BOLD_BEFORE_CJK = new RegExp(String.raw`\*\*(?=${CJK_LETTER_SOURCE})`, "u");
var CJK_URL_START_SOURCE = String.raw`${CJK_LETTER_SOURCE}(\*{0,3}(?:https?:\/\/|www\.(?=[\p{L}\p{N}-]+\.[\p{L}\p{N}])))`;
var CJK_URL_START = new RegExp(CJK_URL_START_SOURCE, "giu");
var PROSE_URL_END_OR_NEXT_START = new RegExp(
  String.raw`\s|${PROSE_URL_CUT_SOURCE}|${CJK_URL_START_SOURCE}`,
  "iu"
);
var PORT_BEFORE_CJK_PROSE = new RegExp(
  String.raw`^[^\/?#\u0080-\u{10FFFF}]*:\d+(?=${CJK_LETTER_SOURCE})(?![^\/?#]*@)`,
  "u"
);
var REPOSITORY_ITEM_URL = /^[^/]+\/(?:[^/]+\/[^/]+\/|(?:[^/]+\/){2,}-\/)(?:(?:issues|pull|merge_requests)\/\d+|commit\/[\da-f]{7,40})/;
function cjkProseCutIndex(text4, hostStart) {
  if (!CJK_LETTER.test(text4)) {
    return -1;
  }
  const port = PORT_BEFORE_CJK_PROSE.exec(text4.slice(hostStart));
  if (port) {
    return hostStart + port[0].length;
  }
  const body = text4.slice(hostStart).split(/[?#]/, 1)[0];
  const bold = text4.search(BOLD_BEFORE_CJK);
  if (bold !== -1) {
    const cut = cjkProseCutIndex(text4.slice(0, bold), hostStart);
    return cut === -1 ? bold + 2 : cut;
  }
  if (/[^?#]/.test(text4.slice(hostStart + body.length))) {
    return -1;
  }
  let end = body.length;
  while (end > 0 && ".,;:!?)".includes(body[end - 1])) {
    end--;
  }
  const slash = body.lastIndexOf("/");
  const lastDot = body.lastIndexOf(".", end - 1);
  const lastAt = body.lastIndexOf("@");
  const repositoryItemEnd = REPOSITORY_ITEM_URL.exec(body)?.[0].length;
  let depth = 0;
  for (const match of body.matchAll(CJK_BOUNDARY_OR_PAREN)) {
    if (match[0] === "(") {
      depth++;
    } else if (match[0] === ")") {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0) {
      const boundary = slash === -1 && match[1] !== "*" ? lastDot > lastAt && match.index > lastDot : match.index > Math.max(slash, lastDot) && (/[A-Za-z*]/.test(match[1]) || match.index + 1 === repositoryItemEnd);
      if (boundary) {
        return hostStart + match.index + 1;
      }
    }
  }
  return -1;
}
function cutBeforeCjkProse(text4) {
  if (!CJK_LETTER.test(text4)) {
    return [text4];
  }
  let start2 = 0;
  const pieces = [];
  const cutAt = (index2) => {
    pieces.push(text4.slice(start2, index2), "");
    start2 = index2;
  };
  for (const match of text4.matchAll(
    /(https?:\/\/|www\.)[^\s<>"'`?#]+(?:[?#]+(?:(?:'(?=https?:\/\/|www\.)|[^\s<>"'`?#])[^\s<>"`]*)?)?/gi
  )) {
    let offset = 0;
    let hostStart = match[1].length;
    for (const next of match[0].matchAll(CJK_URL_START)) {
      const nextStart = next.index + next[0].length - next[1].length;
      const cut2 = cjkProseCutIndex(match[0].slice(offset, nextStart), hostStart);
      if (cut2 === -1) {
        break;
      }
      cutAt(match.index + offset + cut2);
      cutAt(match.index + nextStart);
      offset = nextStart;
      hostStart = next[1].length;
    }
    const cut = cjkProseCutIndex(match[0].slice(offset), hostStart);
    if (cut !== -1) {
      cutAt(match.index + offset + cut);
    }
  }
  return [...pieces, text4.slice(start2)];
}
function cutAfterUnbalancedClosers(text4) {
  if (!GLUED_CLOSER.test(text4)) {
    return [text4];
  }
  const pieces = [];
  let start2 = 0;
  let depth = 0;
  let inUrl = false;
  let urlEnded = false;
  for (const match of text4.matchAll(PAREN_OR_SCHEME)) {
    if (match[0] === "(") {
      depth++;
    } else if (match[2] !== void 0 && inUrl) {
      depth += match[2].length;
    } else if (match[0].endsWith("://")) {
      depth = 0;
      inUrl = true;
      urlEnded = false;
    } else if (match[0] !== ")") {
      inUrl = false;
    } else if (depth > 0) {
      depth--;
    } else {
      inUrl = false;
      if (match[1] && !urlEnded) {
        pieces.push(text4.slice(start2, match.index + 1), "");
        start2 = match.index + 1;
        urlEnded = true;
      }
    }
  }
  pieces.push(text4.slice(start2));
  return pieces;
}
function splitAtProseUrlTerminators(text4) {
  return text4.split(PROSE_URL_TERMINATOR_RUN).flatMap(
    (piece, index2) => index2 % 2 === 1 ? [piece] : cutAfterUnbalancedClosers(piece).flatMap(
      (part, partIndex) => partIndex % 2 === 1 ? [part] : cutBeforeCjkProse(part)
    )
  );
}
var EMPHASIS_RUN = /^([*_])\1{0,2}$/;
var PLAIN_WORD = /^[\p{L}\p{N}]+$/u;
var PLAIN_URL = /^(\*{0,3}|~{1,2})((?:https?:\/\/|www\.)[a-z\d](?:[a-z\d.-]*(?:[/:?#][^\s<\]]*)?[a-z\d/=#%+-])?)(\*{0,3}|~{1,2})$/i;
var MAX_BOLD_CUT_PARSES = 32;
function autolinkLiteralText(node2) {
  const [child, ...rest] = node2.children ?? [];
  const start2 = node2.position?.start.offset;
  const end = node2.position?.end.offset;
  if (node2.type !== "link" || child?.type !== "text" || rest.length > 0) {
    return null;
  }
  if (child.value === void 0 || start2 === void 0 || end === void 0) {
    return null;
  }
  return end - start2 === child.value.length ? { text: child.value, start: start2 } : null;
}
function emphasized(link, runLength) {
  const inner = runLength > 1 ? { type: "strong", children: [link] } : link;
  return runLength % 2 === 1 ? { type: "emphasis", children: [inner] } : inner;
}
function plainPiece(piece, index2, strikesSingleTilde) {
  if (!piece) {
    return [];
  }
  if (index2 % 2 === 1 || PLAIN_WORD.test(piece)) {
    return [{ type: "text", value: piece }];
  }
  const [, opener, text4, closer] = PLAIN_URL.exec(piece) ?? [];
  if (!text4 || opener && closer && opener !== closer) {
    return null;
  }
  if ((opener[0] === "~" || closer[0] === "~") && (opener !== closer || text4.includes("~"))) {
    return null;
  }
  const url = /^www/i.test(text4) ? `http://${text4}` : text4;
  const link = { type: "link", title: null, url, children: [{ type: "text", value: text4 }] };
  if (opener && closer) {
    if (opener[0] === "~") {
      return opener === "~" && !strikesSingleTilde() ? [{ type: "text", value: opener }, link, { type: "text", value: closer }] : [{ type: "delete", children: [link] }];
    }
    return [emphasized(link, opener.length)];
  }
  return [
    ...opener ? [{ type: "text", value: opener }] : [],
    link,
    ...closer ? [{ type: "text", value: closer }] : []
  ];
}
function isCutAfterBold(pieces) {
  return pieces.some((piece, index2) => pieces[index2 + 1] === "" && piece.endsWith("*"));
}
function onlyChild(node2) {
  return node2.children?.length === 1 ? node2.children[0] : void 0;
}
function emphasizedUrlPieces(node2, source) {
  const inner = node2.type === "emphasis" ? onlyChild(node2) : node2;
  const url = inner?.type === "strong" || inner?.type === "delete" ? onlyChild(inner) : inner;
  const literal = url ? autolinkLiteralText(url) : null;
  const start2 = node2.position?.start.offset;
  if (!literal || start2 === void 0) {
    return [];
  }
  const run = source.slice(start2, literal.start);
  const pieces = splitAtProseUrlTerminators(source.slice(start2, node2.position?.end.offset));
  return pieces[0].endsWith(run) ? pieces : [];
}
function removePositions(node2) {
  delete node2.position;
  node2.children?.forEach(removePositions);
}
function emphasizeCutUrl(children, split, urlPiece, source, urlStart, strikesSingleTilde) {
  const previous3 = children.at(-1);
  const [link, closer] = split;
  const run = closer?.type === "text" ? closer.value : void 0;
  const strike = run === "~~" || run === "~" && strikesSingleTilde();
  if (link?.type !== "link" || !run || !EMPHASIS_RUN.test(run) && !strike || !urlPiece.endsWith(run)) {
    return;
  }
  if (previous3?.type !== "text") {
    return;
  }
  const runStart = urlStart - run.length;
  const before = source.slice(Math.max(0, runStart - 2), runStart);
  if (source.slice(runStart, urlStart) !== run || before.endsWith("\\") || before.endsWith(run[0])) {
    return;
  }
  if (run[0] === "_" && before && !/[\s\p{P}\p{S}]$/u.test(before)) {
    return;
  }
  if (!previous3.value?.endsWith(run)) {
    return;
  }
  previous3.value = previous3.value.slice(0, -run.length);
  if (!previous3.value) {
    children.pop();
  }
  if (strike) {
    split.splice(0, 2, { type: "delete", children: [link] });
    return;
  }
  split.splice(0, 2, emphasized(link, run.length));
}
function remarkAutolinkLiteralProseBoundary() {
  const parseInline = (text4) => {
    const tree = this.parse(text4);
    const [paragraph] = tree.children ?? [];
    if (paragraph?.type !== "paragraph" || !paragraph.children) {
      return [{ type: "text", value: text4 }];
    }
    paragraph.children.forEach(removePositions);
    return paragraph.children;
  };
  let singleTildeStrikes;
  const strikesSingleTilde = () => singleTildeStrikes ??= parseInline("~a~")[0]?.type === "delete";
  const splitAutolinkLiterals = (node2, source, remaining) => {
    if (!node2.children) {
      return;
    }
    const children = [];
    for (const child of node2.children) {
      const literal = autolinkLiteralText(child);
      const pieces = literal ? splitAtProseUrlTerminators(literal.text) : emphasizedUrlPieces(child, source);
      const plain3 = pieces.map((piece, index2) => plainPiece(piece, index2, strikesSingleTilde));
      const parses = isCutAfterBold(pieces) ? plain3.filter((nodes) => !nodes).length : 0;
      if (pieces.length < 2 || parses > remaining.boldCutParses) {
        splitAutolinkLiterals(child, source, remaining);
        children.push(child);
        continue;
      }
      remaining.boldCutParses -= parses;
      const split = pieces.flatMap((piece, index2) => plain3[index2] ?? parseInline(piece));
      if (literal) {
        emphasizeCutUrl(children, split, pieces[0], source, literal.start, strikesSingleTilde);
      }
      for (const part of split) {
        children.push(part);
      }
    }
    node2.children = children;
  };
  return (tree, file) => splitAutolinkLiterals(tree, String(file), { boldCutParses: MAX_BOLD_CUT_PARSES });
}
var always = [gfmFootnote(), gfmStrikethrough({ singleTilde: false }), gfmTaskListItem()];
var links = gfmAutolinkLiteral();
var tables = gfmTable();
var cjk = cjkFriendlyExtension();
var typed = { read: (item) => item.number, write: (item, number) => item.number = number };
var typedNumbers = {
  exit: {
    listItemValue(token) {
      const list2 = this.stack.at(-2);
      if (list2?.type === "list") keepTypedListItemNumber(list2, Number(this.sliceSerialize(token)), typed);
    }
  }
};
var mdastExtensions = [gfmFromMarkdown(), typedNumbers];
function parse2(text4) {
  const extensions = [
    .../@|https?:|www\./i.test(text4) ? [links] : [],
    ...always,
    .../[|:]/.test(text4) ? [tables] : [],
    cjk
  ];
  return fromMarkdown(text4, { extensions, mdastExtensions });
}
var endAddresses = remarkAutolinkLiteralProseBoundary.call({ parse: parse2 });
function parseMarkdown(text4) {
  const tree = parse2(text4);
  if (/https?:|www\./i.test(text4)) endAddresses(tree, text4);
  if (text4.includes("[!")) forEachGitHubCallout(tree, (quote, kind) => quote.callout = kind);
  return tree;
}
var closeMarks = (text4) => wi(text4, { linkMode: "text-only", katex: false, inlineKatex: false });

// sidechat/features/markdown/colours.js
var MOST = 5e4;
var LONGEST_LINE = 2e4;
var PIECE = 2e3;
var AT_ONCE_MS = 4;
var TURN_MS = 6;
var TRIES = 3;
var TRY_AGAIN_MS = 2e3;
var PLAIN = ["", "ansi", "plain", "plaintext", "text", "txt"];
var highlighter = null;
var loading = null;
var tries = 0;
var failedAt = 0;
async function read() {
  const { load: load2 } = await import("./vendor/highlights/load.js");
  const { core, light, dark } = await load2();
  const options = {
    themes: { light, dark },
    defaultColor: false,
    tokenizeMaxLineLength: LONGEST_LINE
  };
  const plain3 = core.codeToTokens("x", { ...options, lang: "text" }).tokens[0][0].htmlStyle;
  return { core, options, plain: plain3 };
}
function load() {
  if (highlighter || !loading && (tries >= TRIES || Date.now() - failedAt < TRY_AGAIN_MS)) return;
  loading ??= read().then(
    (got) => {
      highlighter = got;
    },
    () => {
      tries++;
      failedAt = Date.now();
      loading = null;
    }
  );
  return loading;
}
function nodesOf(line, tokens) {
  const out = [];
  let end = 0;
  for (const token of tokens) {
    const words2 = line.slice(token.offset, token.offset + token.content.length);
    end = token.offset + words2.length;
    const colours = Object.entries(token.htmlStyle ?? {}).filter(([k2, v2]) => highlighter.plain[k2] !== v2);
    if (!colours.length || !words2.trim()) {
      if (out.at(-1)?.nodeType === 3) out.at(-1).appendData(words2);
      else out.push(document.createTextNode(words2));
      continue;
    }
    const node2 = document.createElement("span");
    node2.className = "f-markdown-t";
    for (const [name, value] of colours) node2.style.setProperty(name, value);
    node2.textContent = words2;
    out.push(node2);
  }
  if (end < line.length) out.push(document.createTextNode(line.slice(end)));
  return out;
}
function createColours() {
  const waiting = [];
  let planned = false;
  function turn(ms) {
    planned = false;
    const end = performance.now() + ms;
    while (waiting.length && performance.now() < end) {
      const paint = waiting.at(-1);
      if (paint.step()) waiting.splice(waiting.indexOf(paint), 1);
    }
    if (waiting.length) plan();
  }
  function plan(now) {
    if (planned) return;
    planned = true;
    if (now) queueMicrotask(() => turn(AT_ONCE_MS));
    else setTimeout(() => turn(TURN_MS), 0);
  }
  return function paint(box, name) {
    const key = name.trim().toLowerCase();
    const lang = ["ets", "arkts"].includes(key) ? "typescript" : key;
    let rest = box.firstChild;
    let text4 = rest?.data ?? "";
    let at2 = 0;
    let lineStart = 0;
    let lastLine = [];
    let live = null;
    let whole = false;
    let gone = PLAIN.includes(lang);
    const free = () => {
      live?.dispose();
      live = null;
    };
    function plain3() {
      free();
      gone = true;
      box.textContent = text4;
      rest = box.firstChild;
    }
    function step() {
      const end = Math.min(text4.length, MOST);
      if (gone || at2 >= end) {
        if (gone || whole) free();
        return true;
      }
      try {
        if (!highlighter.core.isSupportedLanguage(lang)) {
          gone = true;
          return true;
        }
        live ??= new highlighter.core.LiveTokenizer({ ...highlighter.options, lang, code: "" });
        let to = Math.min(end, at2 + PIECE);
        if (to < end) {
          const line = text4.lastIndexOf("\n", to - 1) + 1;
          if (line > at2) to = line;
          else if (/[\ud800-\udbff]/.test(text4[to - 1])) to++;
        }
        const row = live.lineCount - 1;
        const from = { line: row, character: live.getLineLength(row) };
        live.applyEdits([{ range: { start: from, end: from }, newText: text4.slice(at2, to) }]);
        for (const x2 of lastLine) x2.remove();
        const out = [];
        const lines = text4.slice(lineStart, to).split("\n");
        for (const [i, line] of lines.entries()) {
          if (i) out.push(document.createTextNode("\n"));
          lastLine = nodesOf(line, live.getLineTokens(row + i).tokens);
          out.push(...lastLine);
        }
        lineStart = to - lines.at(-1).length;
        rest.before(...out);
        rest.data = text4.slice(to);
        at2 = to;
      } catch {
        plain3();
        return true;
      }
      return false;
    }
    const self = { step };
    function want() {
      if (gone) return;
      if (!waiting.includes(self)) waiting.push(self);
      if (highlighter) plan(true);
      else void load()?.then(() => highlighter ? plan() : waiting.splice(0));
    }
    want();
    return {
      put(next) {
        if (next === text4) return;
        if (next.startsWith(text4) && (live || !at2)) rest.appendData(next.slice(text4.length));
        else {
          free();
          at2 = 0;
          lineStart = 0;
          lastLine = [];
          box.textContent = next;
          rest = box.firstChild ?? box.appendChild(document.createTextNode(""));
        }
        text4 = next;
        want();
      },
      /** WHY: a block that still grows keeps its tokenizer, 448 KB each; one that is whole gives it back. */
      end() {
        whole = true;
        if (at2 >= Math.min(text4.length, MOST)) free();
      },
      drop() {
        gone = true;
        free();
      }
    };
  };
}

// sidechat/features/markdown/rules.js
function safeHref(address) {
  try {
    const url = new URL(address);
    return ["https:", "http:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
var htmlAs = (html) => /^<br\s*\/?>$/i.test(html.trim()) ? "break" : /^\s*(<!--[\s\S]*?-->\s*)+$/.test(html) ? "nothing" : "text";
var INDENT = /^(?:\s*(?:>|(?:[-*+]|\d{1,9}[.)])(?=\s)))*\s*/;
var FENCE = /^(`{3,}(?=[^`]*$)|~{3,})/;
function fenceAtEnd2(lines) {
  let fence = "";
  let opens = false;
  let inside = false;
  for (const line of lines) {
    opens = false;
    inside = Boolean(fence);
    if (fence) {
      const bare = line.replace(/^[\s>]*/, "").trimEnd();
      if (bare.startsWith(fence) && bare.replaceAll(fence[0], "") === "") fence = "";
    } else {
      fence = FENCE.exec(line.replace(INDENT, ""))?.[1] ?? "";
      opens = Boolean(fence);
    }
  }
  return inside || fence ? { fence, opens } : null;
}
var UNDECIDED = [
  /^[\s>]*(?:#{1,6}|[+>]|\d{1,9}[.)]?|[-*_=~`]{1,3})\s*$/,
  /^[\s>]*(?:[-*+]|\d{1,9}[.)]) \[[ xX]?\]?\s*$/,
  /^[\s>]*\[![a-z]*\]?$/i,
  /^ {0,3}\[[^\]]+\]:/
];
var HALF = /(?:!\[[^\]\n]*(?:\]\([^)\s]*|\]?)|(?<!\\)[*_~`]+|(?<=\[[^\]\n]*)\])$/;
function untilClear(text4) {
  const lines = text4.split("\n");
  const last = lines.at(-1);
  const before = text4.slice(0, text4.length - last.length);
  const code2 = fenceAtEnd2(lines);
  if (code2) {
    const mark = last.replace(/^[\s>]*/, "").trimEnd();
    return { text: code2.opens || mark && code2.fence.startsWith(mark) ? before : text4, code: !code2.opens };
  }
  if (UNDECIDED.some((x2) => x2.test(last))) return { text: before };
  if (!/^[\s>]*\|/.test(last || lines.at(-2) || "")) {
    const at2 = Math.max(0, text4.length - 300);
    return { text: text4.slice(0, at2) + text4.slice(at2).replace(HALF, "") };
  }
  let from = lines.length - 1;
  while (from > 0 && /^[\s>]*\|/.test(lines[from - 1])) from--;
  const rows = lines.length - 1 - from;
  return { text: rows < 2 ? lines.slice(0, from).concat("").join("\n") : before };
}
function numberRoom(list2) {
  let next = list2.start ?? 1;
  let widest = 0;
  for (const item of list2.children) {
    const number = item.number ?? next;
    widest = Math.max(widest, String(number).length);
    next = number + 1;
  }
  return widest > 2 ? `${widest - 2}ch` : "";
}
function isBoldLine(paragraph) {
  const kids = paragraph.children.filter((x2) => x2.type !== "text" || x2.value.trim());
  return kids.length === 1 && kids[0].type === "strong";
}
function meaningOf(node2) {
  if (node2.type.endsWith("Reference")) return ` ${node2.type} ${node2.identifier}`;
  return node2.children?.map(meaningOf).join("") ?? "";
}
function definitionsOf(node2, found = /* @__PURE__ */ new Map()) {
  if (node2.type === "definition" && !found.has(node2.identifier)) found.set(node2.identifier, node2.url);
  for (const kid of node2.children ?? []) definitionsOf(kid, found);
  return found;
}
var TOO_DEEP = /^([ \t]*)(?=(?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]))){60})/gm;
var sourceOf = (answer) => answer.replace(/\r\n?/g, "\n").replace(TOO_DEEP, "$1\\");

// sidechat/features/markdown/draw.js
var MOST_CELLS = 5e3;
var DEEPEST = 60;
var BUSY_SHARE = 4;
var LONGEST_WAIT_MS = 400;
function createDraw(side2) {
  const { el: el2, openLink, text: t } = side2.host;
  const paint = createColours();
  function link(address, about, inner) {
    const href = safeHref(address);
    if (!href || about.linked) return inner;
    const open = (ev) => {
      ev.preventDefault();
      openLink(href);
    };
    return el2(
      "a",
      { href, title: href, onclick: open, onauxclick: (ev) => ev.button === 1 && open(ev) },
      inner
    );
  }
  const words2 = (nodes, about) => nodes.map((n) => word(n, about));
  function word(n, about) {
    switch (n.type) {
      case "text":
        return n.value.split("\n").flatMap((line, i) => i ? [el2("br"), line] : [line]);
      case "break":
        return el2("br");
      case "strong":
        return el2("strong", null, words2(n.children, about));
      case "emphasis":
        return el2("em", null, words2(n.children, about));
      case "delete":
        return el2("del", null, words2(n.children, about));
      case "inlineCode":
        return el2("code", null, n.value);
      case "link":
      case "linkReference": {
        const address = n.url ?? about.known.get(n.identifier);
        const inner = words2(n.children, { ...about, linked: true });
        return link(address, about, n.children.length ? inner : address);
      }
      // WHY: a picture is never loaded: the panel has no network, and asking for one tells its server who reads.
      case "image":
      case "imageReference": {
        const address = n.url ?? about.known.get(n.identifier);
        return link(address, about, n.alt || address);
      }
      case "footnoteReference":
        return el2("sup", null, n.label ?? n.identifier);
      case "html": {
        const as = htmlAs(n.value);
        return as === "break" ? el2("br") : as === "text" && n.value;
      }
      default:
        return n.children ? words2(n.children, about) : n.value;
    }
  }
  const cells = (tag, row, about) => Array.from(
    { length: about.wide ? Math.max(row.children.length, about.wide) : row.children.length },
    (_2, i) => el2(
      tag,
      { dir: "auto", style: about.align?.[i] ? { textAlign: about.align[i] } : null },
      row.children[i] && words2(row.children[i].children, about)
    )
  );
  function table(n, about) {
    const wide = n.children[0].children.length;
    return { ...about, align: n.align, wide: wide * n.children.length > MOST_CELLS ? 0 : wide };
  }
  function codeBlock(n, about) {
    const text4 = n.value;
    const { v: v2 } = about;
    const node2 = side2.code.blockNode(
      v2,
      { type: "code", lang: n.lang ?? "", text: text4 },
      () => codeOf(v2, node2) ?? text4
    );
    if (!n.lang) node2.classList.add("f-markdown-bare");
    return { node: node2, code: paint(node2.querySelector("code"), n.lang ?? "") };
  }
  function codeOf(v2, node2) {
    const all2 = [];
    const walk = (n) => n.type === "code" ? all2.push(n.value) : n.children?.forEach(walk);
    const source = sourceOf(v2.source);
    const { text: text4, code: code2 } = v2.growing ? untilClear(source) : { text: source };
    walk(parseMarkdown(text4));
    if (code2 && all2.at(-1) && text4.endsWith("\n")) all2.push(`${all2.pop()}
`);
    return all2[[...v2.answer.querySelectorAll(".code-wrap")].indexOf(node2)];
  }
  function kindOf(n, about) {
    switch (n.type) {
      case "code":
        return `code ${n.lang}`;
      case "list":
        return `list ${n.ordered} ${n.start} ${isTight(n)}`;
      case "listItem":
        return `item ${n.checked} ${n.number} ${about.tight}`;
      case "blockquote":
        return `quote ${n.callout}`;
      case "table":
        return `table ${n.align} ${textOf(n.children[0], about)}`;
      default:
        return n.type;
    }
  }
  const isTight = (list2) => !list2.spread && list2.children.every((x2) => !x2.spread);
  const textOf = (n, about) => about.text.slice(n.position.start.offset, n.position.end.offset);
  const keyOf2 = (n, about) => `${kindOf(n, about)} ${textOf(n, about)}${about.refers ? meaningOf(n) : ""}`;
  const kidsOf = (n) => n.type === "table" ? n.children.slice(1) : n.children;
  function insideOf(n, about) {
    if (n.type === "list") return { ...about, tight: isTight(n), depth: about.depth + 1 };
    if (n.type === "table") return table(n, about);
    return { ...about, tight: n.type === "listItem" && about.tight, depth: about.depth + 1 };
  }
  function shell(n, about) {
    switch (n.type) {
      case "paragraph":
        if (about.tight) return { node: el2("span", { dir: "auto" }, words2(n.children, about)) };
        return {
          node: el2("p", { dir: "auto", "data-bold-line": isBoldLine(n) }, words2(n.children, about))
        };
      case "heading":
        return { node: el2(`h${n.depth}`, { dir: "auto" }, words2(n.children, about)) };
      case "thematicBreak":
        return { node: el2("hr") };
      case "code":
        return codeBlock(n, about);
      case "list": {
        const start2 = n.ordered && n.start !== 1 && n.start !== null ? n.start : null;
        const node2 = el2(n.ordered ? "ol" : "ul", { dir: "auto", start: start2 });
        return { node: node2, into: node2 };
      }
      case "listItem": {
        const node2 = el2("li", { value: n.number });
        if (typeof n.checked === "boolean")
          node2.append(el2("input", { type: "checkbox", checked: n.checked, disabled: true }), " ");
        return { node: node2, into: node2 };
      }
      case "blockquote": {
        if (!n.callout) {
          const node3 = el2("blockquote");
          return { node: node3, into: node3 };
        }
        const node2 = el2(
          "div",
          { class: "f-markdown-callout", "data-callout": n.callout, role: "note" },
          el2(
            "div",
            { class: "f-markdown-title" },
            side2.kit.icon(`callout-${n.callout}`, 13),
            t.callouts[n.callout]
          )
        );
        return { node: node2, into: node2 };
      }
      case "table": {
        const into = el2("tbody");
        const head = el2("thead");
        return {
          node: el2("div", { class: "md-table-wrap" }, el2("table", { class: "md-table" }, head, into)),
          into,
          head
        };
      }
      case "tableRow":
        return { node: el2("tr", null, cells("td", n, about)) };
      case "footnoteDefinition": {
        const into = el2("div");
        const mark = el2("sup", null, n.label ?? n.identifier);
        return { node: el2("div", { class: "f-markdown-foot" }, mark, into), into };
      }
      case "definition":
        return {};
      case "html": {
        const as = htmlAs(n.value);
        if (as === "nothing") return {};
        return { node: as === "break" ? el2("br") : el2("p", { class: "f-markdown-html" }, n.value) };
      }
      default:
        return { node: el2("p", { dir: "auto" }, word(n, about)) };
    }
  }
  function build(n, about) {
    if (about.depth > DEEPEST) {
      const text4 = textOf(n, about);
      return { kind: "deep", key: `deep ${text4}`, node: el2("p", { class: "f-markdown-html" }, text4) };
    }
    const block = { kind: kindOf(n, about), key: keyOf2(n, about), ...shell(n, about) };
    if (block.code) about.top.last = block.code;
    if (block.into) {
      block.kids = [];
      update(block, n, about);
    }
    return block;
  }
  function putHead(block, row, about) {
    const key = keyOf2(row, about);
    if (block.headKey === key) return;
    block.headKey = key;
    block.head.replaceChildren(el2("tr", null, cells("th", row, about)));
  }
  function update(block, n, about) {
    if (n.type === "list" && n.ordered) block.node.style.paddingInlineStart = numberRoom(n);
    const inside = insideOf(n, about);
    if (block.head) putHead(block, n.children[0], inside);
    put(block.into, block.kids, kidsOf(n), 0, inside);
  }
  function grow(block, n, about) {
    if (block.kind !== kindOf(n, about)) return false;
    if (block.code) {
      block.code.put(n.value);
      about.top.last = block.code;
    } else if (block.kids) update(block, n, about);
    else return false;
    block.key = keyOf2(n, about);
    return true;
  }
  function drop(block) {
    block.code?.drop();
    block.kids?.forEach(drop);
    block.node?.remove();
  }
  function put(into, held2, nodes, from, about) {
    let i = 0;
    while (i < nodes.length && held2[from + i]?.key === keyOf2(nodes[i], about)) i++;
    if (i < nodes.length && held2[from + i] && grow(held2[from + i], nodes[i], about)) i++;
    held2.splice(from + i).forEach(drop);
    for (const n of nodes.slice(i)) {
      const block = build(n, about);
      held2.push(block);
      if (!block.node) continue;
      if (about.top.comes && /^(code|table|thematicBreak)/.test(block.kind))
        block.node.classList.add("c-chip-in");
      into.append(block.node);
    }
  }
  const lineOf = (n) => n.position.start.offset - (n.position.start.column - 1);
  function read2(v2, now, source, growing2, comes) {
    if (!source.startsWith(now.head) || !growing2 && source.includes("]:")) {
      now.head = "";
      now.done = 0;
      now.open = 0;
    }
    const at2 = now.head.length;
    let text4 = source.slice(at2);
    if (growing2) {
      const clear = untilClear(text4);
      const open2 = Math.min(Math.max(0, now.open - at2), clear.text.length);
      text4 = clear.code ? clear.text : clear.text.slice(0, open2) + closeMarks(clear.text.slice(open2));
    }
    const nodes = parseMarkdown(text4).children;
    const refers = text4.includes("]:");
    const known = refers ? definitionsOf({ children: nodes }) : /* @__PURE__ */ new Map();
    const about = { v: v2, text: text4, refers, known, depth: 0, top: { comes } };
    put(v2.answer, now.blocks, nodes, now.done, about);
    if (now.last !== about.top.last || !growing2) now.last?.end();
    now.last = about.top.last;
    if (!growing2) return now.last?.end();
    if (!nodes.length) return;
    now.open = at2 + lineOf(nodes.at(-1));
    const open = nodes.length > 1 && !text4.slice(lineOf(nodes.at(-1))).includes("\n") ? 2 : 1;
    for (let i = nodes.length - open; i > 0; i--) {
      const start2 = lineOf(nodes[i]);
      const above = text4.slice(text4.lastIndexOf("\n", start2 - 2) + 1, start2);
      if (above.trim() || !source.startsWith(text4.slice(0, start2), at2)) continue;
      now.done += i;
      now.head = source.slice(0, at2 + start2);
      return;
    }
  }
  return function draw(v2, text4, growing2, comes) {
    v2.markdown ??= { blocks: [], head: "", done: 0, open: 0 };
    const now = v2.markdown;
    if (now.text === text4 && now.growing === growing2) return;
    now.text = text4;
    now.growing = growing2;
    const began = performance.now();
    const source = sourceOf(text4);
    try {
      if (now.broken) v2.answer.replaceChildren();
      now.broken = false;
      read2(v2, now, source, growing2, comes);
    } catch {
      now.blocks.forEach(drop);
      v2.answer.replaceChildren(el2("p", { class: "f-markdown-html" }, source));
      v2.markdown = { blocks: [], head: "", done: 0, open: 0, text: text4, growing: growing2, broken: true };
    }
    v2.pace = Math.min(LONGEST_WAIT_MS, (performance.now() - began) * BUSY_SHARE);
  };
}

// sidechat/features/markdown/index.js
var ICONS = {
  note: "M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M12 16v-4M12 8h.01",
  tip: "M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5M9 18h6M10 22h4",
  important: "M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2zM12 15h.01M12 7v4",
  warning: "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01",
  caution: "M12 16h.01M12 8v4M15.312 2a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586l-4.688-4.688A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2z"
};
function markdown(side2) {
  for (const [id, path2] of Object.entries(ICONS)) side2.add("icon", { id: `callout-${id}`, path: path2 });
  side2.answer.drawWith(createDraw(side2));
}

// sidechat/features/queue/index.js
var MAX_QUESTION = 8e3;
function queue(side2) {
  const { el: el2, text: t } = side2.host;
  const { ask, answering, chats: chats2, current, lastTurn, slotOf, slots, subjects } = side2.state;
  const cards = /* @__PURE__ */ new Map();
  const pending2 = /* @__PURE__ */ new Map();
  const notes = /* @__PURE__ */ new Map();
  const done = /* @__PURE__ */ new Set();
  const edits = /* @__PURE__ */ new Map();
  let can = false;
  const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((x2) => x2.toString(16).padStart(2, "0")).join("");
  const subOf = (s) => [...subjects.values()].find((x2) => x2.tabs.includes(s.id));
  const busy = (s) => Boolean(s.sending || answering(s.id));
  const keeper = () => side2.get("keeper", "drafts");
  const sendable = (s, a) => Boolean(s.draft.trim()) && !side2.draft.held(s) && !side2.say.blind(s, a);
  const stands = (s) => can && Boolean(subOf(s)) && !chats2.get(s.id)?.stale && lastTurn(s.id)?.status === "answering" && !s.sending && !side2.asking.stoppingNow(s);
  const redraw = () => side2.now.shown && side2.composer.drawComposer();
  const tell = (what) => {
    side2.kit.live.textContent = t.queueSaid[what];
  };
  function say(s, what) {
    notes.set(s, what);
    side2.kit.live.textContent = what === "long" ? t.errors["too-long"].join(t.fullStop) : t[what];
    redraw();
  }
  function keep(s, id, asks, replaces) {
    const kept2 = chats2.get(s.id)?.session;
    const about = side2.places.aboutOf(s) ?? (kept2 && { session: kept2.sessionId, sessionAccount: kept2.account });
    return ask("draft", {
      chat: s.id,
      next: true,
      queued: id,
      ...replaces ? { replaces } : {},
      ...about,
      question: asks.question,
      ...side2.draft.wireOf(asks)
    });
  }
  const unkeep = (chat, id) => ask("draft", { chat, next: true, queued: id, question: "" });
  function settled(s) {
    const card = edits.get(s);
    edits.delete(s);
    if (card) void unkeep(s.id, card.id);
  }
  function drop(s, card) {
    done.add(card.id);
    cards.delete(s);
    notes.delete(s);
    if (s.error?.quiet === card.id) s.error = null;
  }
  function submit(s) {
    if (!stands(s) || pending2.has(s)) return;
    if (cards.has(s)) return say(s, "queueOne");
    const asks = side2.draft.inBox(s);
    if (asks.question.length > MAX_QUESTION) return say(s, "long");
    const wait = { id: newId(), asks, touched: false };
    pending2.set(s, wait);
    notes.delete(s);
    redraw();
    keeper()?.give(s);
    void keep(s, wait.id, asks, edits.get(s)?.id).catch(() => ({ ok: false })).then((got) => kept(s, wait, got));
  }
  function kept(s, wait, got) {
    pending2.delete(s);
    const ok3 = got.ok && got.kept === true;
    if (slots.get(s.id) !== s) return void keeper()?.gave(s, ok3);
    if (!ok3) {
      keeper()?.gave(s, false);
      say(s, got.code === "queue-full" ? "queueFull" : "queueUnkept");
      if (got.code === "queue-full") void side2.sync.load(s.id);
      return;
    }
    edits.delete(s);
    if (!wait.touched && side2.draft.sameAsk(wait.asks, side2.draft.inBox(s))) side2.draft.take(s);
    keeper()?.gave(s, true);
    s.early = false;
    notes.delete(s);
    cards.set(s, { id: wait.id, asks: wait.asks, going: false, refused: false });
    tell("kept");
    side2.shell.draw();
    if (s === current()) side2.composer.input.focus({ preventScroll: true });
    look2(s);
  }
  async function send(s) {
    const card = cards.get(s);
    if (!card || card.going || busy(s)) return;
    side2.composer.input.focus({ preventScroll: true });
    Object.assign(card, { going: true, refused: false });
    const sent = side2.asking.send(s.id, card.asks, null, card.id);
    redraw();
    await sent.catch(() => {
    });
    if (cards.get(s) !== card || !card.going) return;
    card.going = false;
    redraw();
  }
  function look2(s) {
    const card = cards.get(s);
    if (!card || card.going || !chats2.get(s.id)?.turns.some((x2) => x2.queued === card.id)) return;
    drop(s, card);
    void unkeep(s.id, card.id);
    side2.shell.draw();
  }
  function edit(s) {
    const card = cards.get(s);
    if (!card || card.going) return;
    if (!side2.draft.boxEmpty(s)) return say(s, "queueEditBusy");
    const kept2 = keeper();
    kept2?.leave(s);
    drop(s, card);
    Object.assign(s, side2.draft.draftOf(card.asks));
    side2.files.loadThumbs(s);
    edits.set(s, card);
    side2.shell.draw();
    side2.composer.input.focus({ preventScroll: true });
    void kept2?.now(s).then((ok3) => ok3 && edits.get(s) === card && !pending2.has(s) && settled(s));
  }
  async function remove(s) {
    const card = cards.get(s);
    if (!card || card.going) return;
    const alone = side2.all("item").map((k2) => [k2, (card.asks[k2.id] ?? []).filter((x2) => !x2.id || !s[k2.id].some((y2) => y2.id === x2.id))]);
    drop(s, card);
    const gone = unkeep(s.id, card.id);
    side2.shell.draw();
    side2.composer.input.focus({ preventScroll: true });
    await gone;
    for (const [k2, xs] of alone) for (const x2 of xs) k2.dropped?.(s, x2);
  }
  side2.on("opened", (_sub, got) => {
    can = got.can?.next === true;
  });
  side2.on("loaded", (s, got) => {
    const { next: next2 } = got;
    const mine = next2?.queued && edits.get(s)?.id === next2.queued;
    if (next2?.queued && done.has(next2.queued) && !mine) void unkeep(s.id, next2.queued);
    if (next2?.queued && !done.has(next2.queued) && !mine && !cards.has(s) && !pending2.has(s)) {
      const asks = { question: next2.question, ...side2.draft.itemsOf(next2) };
      cards.set(s, { id: next2.queued, asks, going: false, refused: false });
    }
    queueMicrotask(() => look2(s));
  });
  side2.on("ended", (chat) => {
    const s = slots.get(chat.id);
    if (!s || !cards.has(s)) return;
    if (s === current()) tell("ready");
    look2(s);
    redraw();
  });
  side2.on("sent", (s, _turn, quiet) => {
    const card = cards.get(s);
    if (card && quiet === card.id) {
      tell("sent");
      drop(s, card);
      return redraw();
    }
    if (!quiet && side2.draft.boxEmpty(s)) settled(s);
    look2(s);
  });
  side2.on("unsent", (s, quiet) => {
    const card = cards.get(s);
    if (!card?.going || quiet !== card.id) return;
    card.going = false;
    redraw();
  });
  side2.on("refused", (s, error) => {
    const card = cards.get(s);
    if (!card || error.quiet !== card.id) return;
    Object.assign(card, { going: false, refused: true });
    tell("refused");
    redraw();
    if (["lost", "asked-already"].includes(error.code)) void side2.sync.load(s.id);
  });
  side2.on("gone", (s, sub) => {
    const card = cards.get(s);
    pending2.delete(s);
    edits.delete(s);
    if (!card) return;
    cards.delete(s);
    notes.delete(s);
    const to = side2.places.freeTab(sub, sub.tabs.filter(isDraft).map(slotOf));
    Object.assign(to, side2.draft.draftOf(card.asks));
    side2.files.loadThumbs(to);
  });
  const touched = (s) => {
    const wait = pending2.get(s);
    if (wait) wait.touched = true;
  };
  side2.on("boxed", touched);
  side2.on("typed", (s) => {
    touched(s);
    if (notes.delete(s)) redraw();
  });
  side2.on("tab", () => notes.clear());
  side2.add("ask", {
    id: "queued",
    of: (s, _typed, mine) => mine?.quiet && cards.get(s)?.id === mine.quiet ? mine.quiet : void 0
  });
  side2.add("holder", {
    id: "queue",
    asks: (s) => [cards, pending2, edits].flatMap((x2) => x2.get(s)?.asks ?? [])
  });
  side2.add("problem", { id: "asked-already", cures: [] });
  side2.add("key", {
    id: "queue",
    order: 80,
    take(ev, s) {
      if (ev.key !== "Enter" || ev.shiftKey || ev.repeat || !s) return false;
      if (!sendable(s, side2.answerer.answerer(s)) || !stands(s)) return false;
      ev.preventDefault();
      submit(s);
      return true;
    }
  });
  const next = el2(
    "button",
    {
      class: "f-queue-next",
      type: "button",
      title: t.queueAskTip,
      onclick: () => current() && submit(current())
    },
    t.queueAsk
  );
  const slot = el2("span", { class: "f-queue-slot", hidden: true }, next);
  side2.add("tool", {
    id: "queue",
    order: 85,
    node: slot,
    draw(s, a) {
      const off = !sendable(s, a) || !stands(s);
      if (slot.hidden !== off) slot.hidden = off;
      const on2 = pending2.has(s);
      if (next.getAttribute("aria-busy") === "true" !== on2) next.setAttribute("aria-busy", String(on2));
    }
  });
  const node2 = el2("div", { class: "f-queue" });
  const marksOf = ({ quotes = [], files = [], skills: skills2 = [] }) => [
    ...skills2.map((x2) => `/${x2.name}`),
    ...files.map((x2) => x2.name),
    ...quotes.length ? [quotes.length > 1 ? fill(t.queueQuotes, { n: quotes.length }) : t.queueQuote] : []
  ];
  function early(s, why) {
    if (why) say(s, why);
    side2.composer.input.focus({ preventScroll: true });
  }
  function draw(s) {
    const card = cards.get(s);
    const note = notes.get(s);
    const after = busy(s);
    const free = side2.draft.boxEmpty(s);
    const about = card && [card.id, card.going, card.refused, after, free];
    const key = JSON.stringify([s.uid, about, note]);
    if (node2._key === key) return;
    const moves = node2._of === s;
    Object.assign(node2, { _key: key, _of: s });
    const rows = () => {
      const marks = card ? marksOf(card.asks) : [];
      const idle = card?.going;
      const act = (name, label, run, off, why = "") => side2.kit.textButton(label, () => off ? early(s, why) : run(s), {
        class: `c-act f-queue-${name}`,
        ...off ? { "aria-disabled": "true", title: why && t[why] } : {}
      });
      return [
        card && el2(
          "div",
          {
            class: "f-queue-card",
            role: "group",
            "aria-label": t.queueLabel,
            "data-ready": String(!idle && !after)
          },
          el2("p", { class: "f-queue-q", title: card.asks.question }, card.asks.question),
          marks.length > 0 && el2(
            "div",
            { class: "f-queue-marks" },
            marks.map((x2) => el2("span", { class: "f-queue-mark", title: x2 }, x2))
          ),
          el2(
            "p",
            { class: "f-queue-line" },
            t[idle ? "queueGoing" : card.refused ? "queueRefused" : after ? "queueWaits" : "queueReady"]
          ),
          el2(
            "div",
            { class: "f-queue-acts" },
            // WHY: there from the start, so that nothing moves when the answer ends and it can be pressed.
            act("send", t.queueSend, send, idle || after),
            act("edit", t.queueEdit, edit, idle || !free, idle ? "" : "queueEditBusy"),
            act("drop", t.queueDrop, remove, idle)
          )
        ),
        note && el2(
          "p",
          { class: "c-note f-queue-note" },
          note === "long" ? t.errors["too-long"].join(t.fullStop) : t[note]
        )
      ];
    };
    const change = () => node2.replaceChildren(...rows().filter(Boolean));
    side2.kit.grow(node2, moves, change, card || note ? null : { empties: true });
  }
  side2.add("tray", { id: "queue", order: 20, at: "over", node: node2, draw });
}

// sidechat/features/tools/steps.js
var LIVE_STEPS = 4;
var BAD_STEPS = 3;
var THINKS_MS = 400;
var ICONS2 = {
  read: "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  change: "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zm15 5 4 4",
  search: "m21 21-4.34-4.34M3 11a8 8 0 1 0 16 0a8 8 0 1 0-16 0",
  web: "M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20",
  helper: "M12 8V4H8M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM2 14h2M20 14h2M15 13v2M9 13v2",
  question: "M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2zM12 11h.01M16 11h.01M8 11h.01",
  plug: "M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z",
  other: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z"
};
function createSteps(side2) {
  const { el: el2, text: t } = side2.host;
  const { icon } = side2.kit;
  for (const [id, path2] of Object.entries(ICONS2)) side2.add("icon", { id: `step-${id}`, path: path2 });
  const iconOf = (does, x2) => does === "run" ? "terminal" : does === "skill" ? "skill" : does === "note" ? "message" : `step-${does === "other" && x2.tool?.startsWith("mcp__") ? "plug" : does}`;
  const stepWords = (x2) => {
    const { does, tool } = stepDoes(x2);
    const told = does === "run" && x2.input && !x2.input.includes(x2.title.replace(/… \[cut\]$/, ""));
    const word = told ? "" : fill(t.does[does], { tool });
    return {
      does: told ? "run told" : does,
      icon: iconOf(does, x2),
      word,
      // WHY: a line cut at its end would show where a file is and never which one.
      title: x2.title === x2.tool ? "" : does === "read" || does === "change" ? x2.title.replace(/^.*\/(?=[^/]+\/[^/]+$)/, "") : x2.title
    };
  };
  function stepRow(box) {
    const r = { open: false };
    r.go = el2("button", {
      class: "c-step",
      type: "button",
      "aria-expanded": "false",
      onclick: () => {
        r.open = !r.open;
        side2.transcript.holdStill();
        r.go.setAttribute("aria-expanded", String(r.open));
        if (!r.fold) {
          r.fold = el2("div", { class: "k-fold" }, el2("div", { class: "k-fold-in" }));
          r.in.append(r.fold);
          void r.fold.offsetHeight;
        }
        if (r.open) putDetail(r);
        r.fold.inert = !r.open;
        r.fold.classList.toggle("open", r.open);
      }
    });
    r.in = el2("div", { class: "k-item-in" }, r.go);
    r.node = el2("div", { class: "k-item" }, r.in);
    if (box.drawn) {
      r.node.classList.add("came");
      r.node.addEventListener("animationend", () => r.node.classList.remove("came"));
    }
    return r;
  }
  function putDetail(r) {
    const { kind, title, input: given, result } = r.step;
    const part = (name, text4) => text4 && el2("pre", { class: "c-step-text", role: "group", "aria-label": name, tabindex: "0" }, text4);
    const now = JSON.stringify([given, result, title]);
    if (r.detail === now) return;
    r.detail = now;
    r.fold.firstChild.replaceChildren(
      el2(
        "div",
        { class: `c-step-more${kind === "note" ? " note" : ""}` },
        part(t.stepInput, given || title),
        part(t.stepResult, result)
      )
    );
  }
  function putStep(r, x2, growing2) {
    const status = !growing2 && x2.status === "running" ? "stopped" : x2.status;
    const now = JSON.stringify([x2, status]);
    if (r.now === now) return;
    r.now = now;
    r.step = x2;
    const { does, icon: name, word, title } = stepWords(x2);
    const said = { failed: t.stepFailed, denied: t.stepDenied, stopped: t.stepStopped }[status];
    r.go.className = `c-step ${does} ${status}`;
    r.go.title = `${word} ${x2.title}`.trim();
    r.go.replaceChildren(
      ...[
        icon(name, 14),
        word && el2("span", { class: "c-step-word" }, word),
        el2("span", { class: "c-step-title" }, title),
        said && el2("span", { class: "c-step-said" }, said),
        status === "running" && el2("span", { class: "c-step-now", role: "img", "aria-label": t.stepRunning }),
        el2("span", { class: "c-steps-chev", "aria-hidden": "true" }, icon("chevDown", 14))
      ].filter(Boolean)
    );
    if (r.open) putDetail(r);
  }
  function thinks(box, did) {
    clearTimeout(box.later);
    if (did.some((x2) => x2.status === "running")) {
      box.rests = 0;
      return false;
    }
    box.rests ||= box.drawn ? performance.now() : Number.NEGATIVE_INFINITY;
    const left = box.rests + THINKS_MS - performance.now();
    if (left > 0) box.later = setTimeout(side2.transcript.drawThread, left);
    return left <= 0;
  }
  function putSteps(s, box, turn, { growing: growing2, phase, want }) {
    const steps = turn.steps ?? [];
    box.node.hidden = !steps.length;
    if (!steps.length) return;
    if (!box.head) {
      box.head = el2("button", {
        class: "c-steps-head",
        type: "button",
        onclick: () => {
          box.open = !box.open;
          side2.transcript.holdStill();
          side2.transcript.drawThread();
        }
      });
      box.list = el2("div", { class: "c-steps-list" });
      box.left = el2("p", { class: "c-note", hidden: true });
      box.node.replaceChildren(box.head, box.left, box.list);
    }
    const did = steps.filter((x2) => x2.kind !== "note");
    const bad = did.filter((x2) => x2.status === "failed" || x2.status === "denied");
    box.keeps = growing2 || Boolean(box.keeps && !s.stick);
    const open = new Set(
      box.open ? steps : [
        ...box.keeps ? steps.filter((x2, i) => i >= steps.length - LIVE_STEPS || box.rows.get(x2.id)?.open) : [],
        ...bad.slice(-BAD_STEPS),
        // WHY: what was cut off half way is what someone has to look at.
        ...growing2 ? [] : did.filter((x2) => x2.status === "running")
      ]
    );
    const n = did.length + (turn.stepsLeftOut ?? 0);
    const failed = bad.filter((x2) => x2.status === "failed").length;
    const more = open.size < steps.length || box.open;
    const works = growing2 && phase !== "streaming";
    const words2 = [
      want ? t.needsYou : works ? thinks(box, did) ? t.thinkingNow : t.stepsNow : n === 1 ? t.step : fill(t.steps, { n }),
      (want || works) && more && fill(t.stepsMore, { n }),
      !growing2 && failed && fill(t.stepsFailed, { n: failed }),
      !growing2 && bad.length > failed && fill(t.stepsDenied, { n: bad.length - failed })
    ].filter(Boolean);
    const head = words2.join(" · ");
    if (box.says !== `${head} ${more}`) {
      box.says = `${head} ${more}`;
      box.head.replaceChildren(
        el2("span", null, head),
        ...more ? [el2("span", { class: "c-steps-chev", "aria-hidden": "true" }, icon("chevDown", 14))] : []
      );
    }
    box.head.disabled = !more;
    box.head.classList.toggle("wait", works && !want);
    box.head.setAttribute("aria-expanded", String(Boolean(box.open)));
    box.left.hidden = !box.open || !turn.stepsLeftOut;
    if (!box.left.hidden) box.left.textContent = fill(t.stepsLeftOut, { n: turn.stepsLeftOut });
    const known = new Set(steps.map((x2) => x2.id));
    for (const [id, r] of box.rows)
      if (!known.has(id)) {
        r.node.remove();
        box.rows.delete(id);
      }
    let place = box.list.firstChild;
    for (const x2 of steps) {
      let r = box.rows.get(x2.id);
      if (!r && !open.has(x2)) continue;
      if (!r) {
        r = stepRow(box);
        box.rows.set(x2.id, r);
      }
      putStep(r, x2, growing2);
      r.node.classList.toggle("gone", !open.has(x2));
      r.node.inert = !open.has(x2);
      if (r.node === place) place = place.nextSibling;
      else box.list.insertBefore(r.node, place);
    }
  }
  return {
    make: () => ({ node: el2("div", { class: "c-steps", hidden: true }), rows: /* @__PURE__ */ new Map() }),
    draw(s, box, turn, about) {
      putSteps(s, box, turn, about);
      box.drawn = true;
    }
  };
}

// sidechat/features/tools/want.js
function createWant(side2) {
  const { el: el2, text: t } = side2.host;
  const { ask, chats: chats2, over } = side2.state;
  function putWant(s, box, turn, want) {
    const gone = !want && s.wantGone === turn.id;
    const now = want ? want.id : gone ? "gone" : "";
    if (box.wants === now) return;
    box.wants = now;
    if (box.node.contains(document.activeElement)) side2.composer.input.focus({ preventScroll: true });
    const next = want ? wantCard(s, turn, want) : gone ? el2("p", { class: "c-note" }, t.askGone) : null;
    side2.kit.grow(box.node, box.drawn, () => box.node.replaceChildren(...next ? [next] : []), {
      empties: !next
    });
  }
  function wantCard(s, turn, want) {
    const id = `want-${++side2.now.seq}`;
    const questions = want.kind === "question" ? want.questions ?? [] : [];
    const { does, tool } = stepDoes(want);
    const bad = el2("p", { class: "c-note warn", role: "alert", hidden: true });
    let going = false;
    const hold = (on2) => {
      card.classList.toggle("going", on2);
      for (const b of card.querySelectorAll("button"))
        if (on2) b.setAttribute("aria-disabled", "true");
        else b.removeAttribute("aria-disabled");
      for (const x2 of card.querySelectorAll("input")) x2.readOnly = on2;
    };
    const reply = async (allow, answers) => {
      if (going) return;
      going = true;
      hold(true);
      const got = await ask("reply", {
        chat: s.id,
        turn: turn.id,
        ask: want.id,
        allow,
        ...answers ? { answers } : {}
      });
      if (got.ok || got.code === "ask-gone") {
        const taken = got.ok && got.taken !== false;
        over.add(want.id);
        if (chats2.has(s.id)) chats2.get(s.id).asking = null;
        s.wantGone = taken ? "" : turn.id;
        if (!taken) void side2.sync.load(s.id);
        side2.sync.told();
        return;
      }
      going = false;
      hold(false);
      bad.textContent = got.code === "lost" ? t.askUnsure : `${t.askFailed}${side2.problems.sayWhy(got, turn.account)}`;
      bad.hidden = false;
      void side2.sync.load(s.id);
    };
    const button = (label, onclick, main = false) => el2("button", { class: `btn btn-sm${main ? " btn-primary" : ""}`, type: "button", onclick }, label);
    const what = want.input || want.title;
    const body = questions.length ? askQuestions(questions, reply, button) : [
      want.input && want.title && !want.input.includes(want.title) && el2("p", { class: "c-want-say" }, want.title),
      el2("pre", { class: "c-want-what", tabindex: "0" }, what),
      want.cut && el2("p", { class: "c-note warn" }, t.askCut),
      want.reason && el2("p", { class: "c-note" }, want.reason),
      bad,
      el2(
        "div",
        { class: "c-want-acts" },
        button(t.allow, () => void reply(true), true),
        button(t.deny, () => void reply(false))
      )
    ];
    const card = el2(
      "div",
      { class: "c-want-card", role: "group", "aria-labelledby": id },
      el2("div", { class: "c-want-title", id }, fill(t.asks[questions.length ? "question" : does], { tool })),
      ...body.filter(Boolean),
      questions.length > 0 && bad
    );
    return card;
  }
  function askQuestions(questions, reply, button) {
    const picks = questions.map(() => /* @__PURE__ */ new Set());
    const texts = [];
    const at2 = questions.length === 1 && !questions[0].multiSelect;
    const typed2 = (i) => texts[i].value.trim();
    const said = (i) => typed2(i) ? { text: typed2(i) } : picks[i].size ? { options: [...picks[i]] } : null;
    const send = () => {
      if (questions.every((_2, i) => said(i)))
        void reply(true, Object.fromEntries(questions.map((q2, i) => [q2.id, said(i)])));
    };
    const done = button(t.askAnswer, send, true);
    const look2 = () => {
      done.disabled = !questions.every((_2, i) => said(i));
    };
    const asked = questions.map((q2, i) => {
      const drawPicks = () => {
        options.forEach((b, n) => {
          b.setAttribute("aria-pressed", String(picks[i].has(q2.options[n].id)));
        });
        look2();
      };
      const options = (q2.options ?? []).map(
        (x2) => el2(
          "button",
          {
            class: `c-option${q2.multiSelect ? " many" : ""}`,
            type: "button",
            "aria-pressed": "false",
            onclick: (ev) => {
              if (ev.currentTarget.getAttribute("aria-disabled")) return;
              if (at2) return void reply(true, { [q2.id]: { options: [x2.id] } });
              texts[i].value = "";
              const on2 = picks[i].has(x2.id);
              if (!q2.multiSelect) picks[i].clear();
              if (on2) picks[i].delete(x2.id);
              else picks[i].add(x2.id);
              drawPicks();
            }
          },
          el2("span", null, x2.label),
          x2.description && el2("span", { class: "c-option-why" }, x2.description)
        )
      );
      texts[i] = el2("input", {
        class: "c-want-text",
        type: "text",
        placeholder: t.askOther,
        "aria-label": `${t.askOther}: ${q2.question}`,
        oninput: () => {
          if (typed2(i)) picks[i].clear();
          drawPicks();
        },
        onkeydown: (ev) => {
          if (ev.key !== "Enter" || ev.isComposing || ev.keyCode === 229) return;
          ev.preventDefault();
          send();
        }
      });
      return el2(
        "div",
        { class: "c-want-q", role: "group", "aria-label": q2.question },
        el2("p", { class: "c-want-say" }, q2.question),
        el2("div", { class: "c-options" }, options),
        texts[i]
      );
    });
    look2();
    return [
      ...asked,
      el2(
        "div",
        { class: "c-want-acts" },
        done,
        button(t.askSkip, () => void reply(false))
      )
    ];
  }
  return {
    make: () => ({ node: el2("div", { class: "c-want" }), wants: "" }),
    draw(s, box, turn, { want }) {
      putWant(s, box, turn, want);
      box.drawn = true;
    }
  };
}

// sidechat/features/tools/index.js
function tools(side2) {
  const { el: el2, text: t } = side2.host;
  side2.add("part", { id: "steps", order: 10, at: "before", ...createSteps(side2) });
  side2.add("part", { id: "want", order: 10, at: "after", ...createWant(side2) });
  side2.add("row", {
    id: "stays",
    order: 45,
    draw: (_s, turn, { phase }) => phase === "failed" && didThings(turn) && el2("div", { class: "c-note", key: "stays" }, t.doneStays)
  });
  side2.add("row", {
    id: "folder",
    order: 72,
    draw: (_s, turn, { growing: growing2 }) => !growing2 && turn.answer && turn.toolsWhy === "folder-gone" && el2("div", { class: "c-note", key: "folder" }, t.folderGone)
  });
}

// sidechat/features.js
var FEATURES = [complete, keys, markdown, actions, find, queue, drafts, chats, look, tools];

// sidechat/files.js
var CAPTURE_MS = 13e4;
var MAX_FILES = 4;
var MAX_FILE_BYTES = 4 * 1024 * 1024;
var MAX_PIECES = 80;
var PIECES_MS = 10500;
function createFiles(side2) {
  const { el: el2, text: t, morph: morph2 } = side2.host;
  const { current, ask, thumbs, slots, calm: calm2 } = side2.state;
  const { live, icon, grow } = side2.kit;
  const fileBox = el2("div", { class: "c-files" });
  const chooser = el2("input", {
    type: "file",
    multiple: true,
    hidden: true,
    tabindex: "-1",
    "aria-hidden": "true",
    onchange: () => {
      const files = [...chooser.files];
      chooser.value = "";
      const s = side2.draft.homeOf(chooseFor);
      if (s) addFiles(s, files);
    }
  });
  const placesIn = (s) => MAX_FILES - s.files.length;
  let chooseFor = null;
  const chooseFiles = () => {
    chooseFor = current();
    chooser.click();
  };
  function addFiles(s, list2) {
    if (!list2.length) return;
    const places = Math.max(0, placesIn(s));
    s.fileError = list2.length > places ? { code: "too-many-files" } : null;
    const added = list2.slice(0, places).map((file) => ({
      key: `f${++side2.now.seq}`,
      name: file.name || "image.png",
      type: "",
      part: 0,
      busy: true
    }));
    s.files = [...s.files, ...added];
    side2.composer.drawComposer();
    if (current() === s) side2.composer.takeFocus();
    for (const [i, x2] of added.entries()) void readFile(x2, list2[i]);
  }
  const pieces = [];
  async function room() {
    for (; ; ) {
      const now = Date.now();
      while (pieces[0] <= now - PIECES_MS) pieces.shift();
      if (pieces.length < MAX_PIECES) return pieces.push(now);
      await new Promise((r) => setTimeout(r, pieces[0] + PIECES_MS - now));
    }
  }
  async function readFile(x2, file) {
    const send = async (piece) => {
      await room();
      if (x2.gone && !piece.drop) {
        if (piece.id) void ask("attach", { id: piece.id, drop: true });
        throw new Error("gone");
      }
      const got = await ask("attach", piece);
      if (!got.ok) throw Object.assign(new Error(got.code), { got });
      return got;
    };
    try {
      const { blob, thumb } = await sideShrink(file).catch(() => ({ blob: file, thumb: "" }));
      if (x2.gone) return;
      x2.thumb = thumb;
      drawFiles();
      if (blob.size > MAX_FILE_BYTES)
        throw Object.assign(new Error("too big"), { got: { code: "file-too-big" } });
      const got = await sideUpload(
        blob,
        x2.name,
        send,
        (part) => {
          x2.part = part;
          drawPart(x2);
        },
        () => Boolean(x2.gone)
      );
      if (x2.gone || !got) return;
      arrived(x2, got);
    } catch (err) {
      failed(x2, err.got ?? { code: "file-gone" });
    }
  }
  function arrived(x2, got) {
    Object.assign(x2, got, { busy: false });
    if (x2.thumb) thumbs.set(x2.id, x2.thumb);
    else if (side2.draft.isPicture(x2)) loadThumb(x2, "");
    live.textContent = fill(t.fileReady, { name: x2.name });
    side2.composer.drawComposer();
  }
  function failed(x2, got) {
    const s = x2.gone ? null : side2.draft.holderOf(x2);
    if (!s) return;
    s.files = s.files.filter((y2) => y2 !== x2);
    s.fileError = { ...got, name: shortName(x2) };
    side2.composer.drawComposer();
  }
  async function addPath(s, path2) {
    if (s.files.some((x3) => x3.path === path2 || path2.includes("/") && x3.name === path2)) return true;
    const about = side2.places.aboutOf(s);
    if (!about) return false;
    s.fileError = placesIn(s) < 1 ? { code: "too-many-files" } : null;
    if (s.fileError) {
      side2.composer.drawComposer();
      return false;
    }
    const x2 = { key: `f${++side2.now.seq}`, name: path2, path: path2, type: "", part: 0, busy: true };
    s.files = [...s.files, x2];
    side2.composer.drawComposer();
    const got = await ask("attach", { path: path2, ...about });
    if (got.ok && x2.gone) void ask("attach", { id: got.id, drop: true });
    else if (got.ok) arrived(x2, got.file);
    else failed(x2, got.code === "file-gone" ? { code: "file-not-there" } : got);
    return Boolean(got.ok) && !x2.gone;
  }
  function dropFile(s, x2) {
    x2.gone = true;
    s.files = s.files.filter((y2) => y2 !== x2);
    s.fileError = null;
    if (!x2.id || x2.busy) return;
    s.out = [...s.out ?? [], x2.id];
    const used = [...slots.values()].some((o) => {
      const mine = [
        o.sending,
        ...o === s ? [] : [{ files: o.files }, o.error && side2.draft.stillIn(o, o.error)],
        ...side2.all("holder").flatMap((k2) => k2.asks(o))
      ];
      return mine.some((y2) => y2?.files?.some((z2) => z2.id === x2.id));
    });
    if (!used) void ask("attach", { id: x2.id, drop: true });
  }
  async function shoot() {
    const s = current();
    side2.menus.closePop();
    if (!s || s.shooting) return;
    if (placesIn(s) < 1) {
      s.fileError = { code: "too-many-files" };
      return side2.composer.drawComposer();
    }
    s.fileError = null;
    s.shooting = true;
    live.textContent = t.shooting;
    side2.composer.drawComposer();
    const got = await ask("capture", {}, CAPTURE_MS);
    const to = side2.draft.homeOf(s);
    for (const x2 of [s, to]) if (x2) x2.shooting = false;
    const taken = got.file && to && placesIn(to) > 0;
    if (got.file && !taken) void ask("attach", { id: got.file.id, drop: true });
    live.textContent = taken ? fill(t.fileReady, { name: got.file.name }) : "";
    if (!to) return;
    if (!got.ok) to.fileError = got;
    else if (taken) {
      to.files = [...to.files, { ...got.file, key: got.file.id }];
      loadThumb(got.file, "");
    } else if (got.file) to.fileError = { code: "too-many-files" };
    side2.composer.drawComposer();
    if (current() === to) side2.composer.takeFocus();
  }
  let thumbing = Promise.resolve();
  const asked = /* @__PURE__ */ new Set();
  function loadThumb(x2, chat) {
    if (thumbs.has(x2.id) || asked.has(x2.id)) return;
    asked.add(x2.id);
    thumbing = thumbing.then(async () => {
      const parts = [];
      for (let at2 = 0, size = 1; at2 < size; ) {
        await room();
        const got = await ask("file", { id: x2.id, at: at2, ...chat ? { chat } : {} });
        if (!got.ok || !got.data) return void asked.delete(x2.id);
        const bytes = Uint8Array.from(atob(got.data), (c) => c.charCodeAt(0));
        parts.push(bytes);
        at2 += bytes.length;
        size = got.size;
      }
      const { thumb } = await sideShrink(new Blob(parts, { type: x2.type })).catch(() => ({ thumb: "" }));
      if (!thumb) return;
      thumbs.set(x2.id, thumb);
      for (const img of side2.shell.node.querySelectorAll(`[data-file="${x2.id}"]`))
        img.replaceChildren(face(x2));
      drawFiles();
    });
  }
  function loadThumbs(s) {
    for (const x2 of s.files) if (x2.id && side2.draft.isPicture(x2) && !thumbOf(x2)) loadThumb(x2, "");
  }
  const inSight = typeof IntersectionObserver === "function" ? new IntersectionObserver((all2) => {
    for (const { isIntersecting, target } of all2) {
      if (!isIntersecting) continue;
      inSight.unobserve(target);
      target._load();
    }
  }) : null;
  const shortName = (x2) => x2.name.split("/").at(-1);
  const thumbOf = (x2) => x2.thumb || thumbs.get(x2.id);
  function face(x2) {
    const src = thumbOf(x2);
    return src ? el2("img", { class: "c-file-img", key: "img", src, alt: shortName(x2), draggable: "false" }) : el2(
      "span",
      { class: "c-file-name", key: "name" },
      icon(side2.draft.isPicture(x2) ? "image" : "file", 13),
      el2("span", null, shortName(x2))
    );
  }
  function sentFile(x2, s) {
    const box = el2("span", { class: "c-file", "data-file": x2.id, title: x2.name }, face(x2));
    if (side2.draft.isPicture(x2) && !thumbOf(x2)) {
      box._load = () => loadThumb(x2, isDraft(s.id) ? "" : s.id);
      if (inSight) inSight.observe(box);
      else box._load();
    }
    return box;
  }
  const fileChip = (s, x2, i) => el2(
    "div",
    { class: `c-file own${x2.busy ? " busy" : ""}`, key: x2.key, role: "listitem", title: x2.name },
    face(x2),
    x2.busy && el2(
      "span",
      {
        class: "c-file-part",
        key: "part",
        "data-part": x2.key,
        role: "progressbar",
        "aria-label": fill(t.fileReading, { name: x2.name })
      },
      el2("span", { style: `width:${Math.round(x2.part * 100)}%` })
    ),
    el2(
      "button",
      {
        class: "c-file-x",
        key: "x",
        type: "button",
        title: fill(t.fileDrop, { name: x2.name }),
        "aria-label": fill(t.fileDrop, { name: x2.name }),
        onclick: () => {
          dropFile(s, x2);
          side2.composer.drawComposer();
          (fileBox.querySelectorAll(".c-file-x")[i] ?? side2.composer.input).focus({ preventScroll: true });
        }
      },
      icon("clear", 12)
    )
  );
  function drawPart(x2) {
    const bar = fileBox.querySelector(`[data-part="${x2.key}"]`);
    if (!bar) return;
    bar.setAttribute("aria-valuenow", String(Math.round(x2.part * 100)));
    bar.firstChild.style.width = `${Math.round(x2.part * 100)}%`;
  }
  function sayBad(bad, s) {
    const why = `${bad.name ? `${bad.name}: ` : ""}${side2.problems.sayWhy(bad)}`;
    if (bad.code !== "file-too-big") return why;
    const who = side2.answerer.answerer(s);
    return `${why}${t.fullStop.slice(1)}${who?.tools ? t.tooBigAsk : who?.images === false ? t.tooBigCut : t.tooBigPart}`;
  }
  const forget = (s) => {
    if (!s?.fileError) return;
    s.fileError = null;
    drawFiles();
  };
  let front = null;
  side2.on("typed", forget);
  side2.on("tab", (s) => {
    if (front !== s) forget(front);
    front = s;
  });
  function drawFiles() {
    const s = current();
    if (!s) return;
    const { fileError: bad } = s;
    const said = bad && sayBad(bad, s);
    const key = JSON.stringify([
      s.uid,
      s.files.map((x2) => [x2.key, x2.type, x2.busy, Boolean(thumbOf(x2))]),
      said
    ]);
    if (fileBox._key === key) return;
    const moves = fileBox._of === s;
    fileBox._key = key;
    fileBox._of = s;
    const next = el2(
      "div",
      { class: "c-files" },
      s.files.length > 0 && el2(
        "div",
        { class: "c-file-row", key: "row", role: "list", "aria-label": t.files },
        s.files.map((x2, i) => fileChip(s, x2, i))
      ),
      said && el2("p", { class: "c-note warn", key: "bad", role: "alert" }, said)
    );
    const chips = () => [...fileBox.querySelectorAll(".c-file")];
    const placeOf = (x2) => [x2.offsetLeft, x2.offsetTop];
    const was = new Map(moves && !calm2() ? chips().map((x2) => [x2._key, placeOf(x2)]) : []);
    grow(fileBox, moves, () => moves ? morph2(fileBox, next) : fileBox.replaceChildren(...next.childNodes));
    for (const x2 of chips()) {
      const to = placeOf(x2);
      const [left, top] = (was.get(x2._key) ?? to).map((n, i) => n - to[i]);
      if (left || top)
        x2.animate([{ translate: `${left}px ${top}px` }, { translate: "0 0" }], {
          duration: MOVE_MS,
          easing: "ease-out"
        });
    }
  }
  const canTake = (at2) => side2.now.shown && Boolean(current()) && !side2.now.trouble && !side2.composer.otherField(at2);
  const brings = (ev) => [...ev.dataTransfer?.types ?? []].includes("Files");
  const dropping = (on2) => side2.shell.node.classList.toggle("dropping", on2);
  function openAdd() {
    const rows = side2.all("attach").map(
      (x2) => el2(
        "button",
        { class: "c-item", type: "button", disabled: Boolean(x2.off?.(current())), onclick: () => x2.run() },
        icon(x2.icon, 14),
        el2("span", { class: "c-item-title" }, x2.label)
      )
    );
    side2.menus.openPop("add", rows, t.add, true);
    side2.composer.plus.setAttribute("aria-expanded", "true");
    rows[0].focus({ preventScroll: true });
  }
  side2.add("item", {
    id: "files",
    order: 20,
    limit: MAX_FILES,
    over: { fileError: { code: "too-many-files" } },
    placeholder: t.filePlaceholder,
    fresh: { fileError: null },
    fromAsk: (files) => files.map((x2) => ({ ...x2, key: x2.key ?? x2.id })),
    // WHY: a file on its way has no id of sideby's yet, and must not look like none.
    idsOf: (files) => files.map((x2) => x2.id ?? x2.key),
    toWire: (files) => files.map(({ id, name }) => ({ id, name })),
    back: filesBack,
    waits: (s) => s.files.some((x2) => x2.busy) || Boolean(s.shooting),
    dropped: dropFile,
    still: (files, s) => files.filter((x2) => !s.out?.includes(x2.id)),
    sent: (files, s) => el2(
      "div",
      { class: "c-sent" },
      files.map((x2) => sentFile(x2, s))
    )
  });
  side2.add("tray", { id: "files", order: 30, node: fileBox, draw: drawFiles });
  side2.add("attach", {
    id: "file",
    order: 10,
    icon: "image",
    label: t.addFile,
    run() {
      side2.menus.closePop();
      chooseFiles();
    }
  });
  if (MAC)
    side2.add("attach", {
      id: "shot",
      order: 20,
      icon: "camera",
      label: t.addShot,
      off: (s) => s.shooting,
      run: () => void shoot()
    });
  function wire() {
    document.addEventListener("paste", (ev) => {
      if (!canTake(ev.target) || ev.target !== document.body && !side2.shell.node.contains(ev.target)) return;
      const files = pastedFiles(ev.clipboardData);
      if (!files.length) return;
      ev.preventDefault();
      addFiles(current(), files);
    });
    for (const type of ["dragenter", "dragover"])
      side2.shell.node.addEventListener(type, (ev) => {
        if (!brings(ev)) return;
        ev.preventDefault();
        const takes = canTake(ev.target);
        ev.dataTransfer.dropEffect = takes ? "copy" : "none";
        dropping(takes);
      });
    side2.shell.node.addEventListener("dragleave", (ev) => {
      if (!side2.shell.node.contains(ev.relatedTarget)) dropping(false);
    });
    side2.shell.node.addEventListener("drop", (ev) => {
      dropping(false);
      if (!brings(ev)) return;
      ev.preventDefault();
      if (canTake(ev.target)) addFiles(current(), [...ev.dataTransfer.files]);
    });
  }
  return { openAdd, chooseFiles, chooser, addPath, loadThumbs, wire };
}

// sidechat/give.js
var GIVE_NEXT = { save: "copy", drop: "no", no: "drop", yes: "drop" };
function createGive(side2) {
  const { el: el2, text: t, whenLabel: whenLabel2, copyText } = side2.host;
  const { chats: chats2, current, ask } = side2.state;
  const { live, textButton, icon, grow } = side2.kit;
  const giveBox = el2("div", { class: "c-give-box" });
  async function openGive(s, turn) {
    if (s.keep?.busy) return;
    s.unseen = null;
    s.dropError = "";
    if (!s.keep && !await readKept2(s)) {
      s.unseen = { turn };
      return side2.composer.drawComposer();
    }
    if (s.keep?.busy) return;
    const { turns = [], kept, keptRev } = chats2.get(s.id) ?? {};
    if (!turn && !s.keep && !kept) return;
    const draft = s.keep ?? (kept && (!turn || !kept.taken) ? kept : { text: "", turns: [] });
    const ids = !turn || draft.turns.includes(turn.id) ? draft.turns : [...draft.turns, turn.id];
    const next = turn ? keptPick(draft, turns, ids) : { text: draft.text, turns: ids };
    if (s.keep) {
      if (turn) Object.assign(s.keep, next);
      side2.composer.drawComposer();
      return s.keep.area.focus({ preventScroll: true });
    }
    const area = el2("textarea", {
      class: "c-give-text",
      rows: "4",
      "aria-label": t.giveText,
      oninput: () => {
        s.keep.text = area.value;
        giveBox.querySelector("[data-save]").disabled = !area.value.trim();
        giveBox.querySelector("[data-hint]").textContent = giveHint(s);
      }
    });
    s.keep = { ...next, area, rev: keptRev, now: "", busy: false, error: "" };
    s.dropKept = false;
    side2.composer.drawComposer();
    if (current() === s) area.focus({ preventScroll: true });
  }
  async function readKept2(s) {
    const unread = () => {
      const { kept } = chats2.get(s.id) ?? {};
      return Boolean(kept) && kept.text === void 0;
    };
    if (unread()) await side2.sync.load(s.id);
    return !unread();
  }
  const giveHint = ({ id, keep }) => {
    const { turns = [] } = chats2.get(id) ?? {};
    const several = turns.filter((x2) => x2.status === "done" && x2.answer.trim()).length > 1;
    return several && (keep.edited || keptEdited(keep.text, turns, keep.turns)) ? t.giveYours : t.giveHint;
  };
  async function keepGive(s, clear = false) {
    const mine = s.keep;
    const asked = s.dropRev;
    if (mine) Object.assign(mine, { text: mine.area.value, busy: true, error: "" });
    s.dropError = "";
    side2.composer.drawComposer();
    if (clear && !await readKept2(s)) {
      s.dropError = t.giveUnread;
      return side2.composer.drawComposer();
    }
    const got = await ask("keep", {
      chat: s.id,
      ...clear ? { clear, rev: asked } : { text: mine.text, turns: mine.turns, rev: mine.rev }
    });
    if (!got.ok && got.code === "no-chat") {
      side2.places.gone(s.id);
      return side2.shell.draw();
    }
    if (got.ok) {
      const chat = chats2.get(s.id);
      if (chat) chats2.set(s.id, { ...chat, ...keptNewer(chat, got.chat) });
      if (s.keep === mine) s.keep = null;
      s.dropKept = false;
      live.textContent = clear ? "" : t.giveSaved;
    } else {
      if (got.code === "kept-changed") {
        await side2.sync.load(s.id);
        const { kept, keptRev } = chats2.get(s.id) ?? {};
        if (mine && (!kept || kept.text !== void 0))
          Object.assign(mine, { rev: keptRev, now: kept?.text ?? "" });
      }
      if (mine) Object.assign(mine, { busy: false, error: side2.problems.sayAll(got) });
      else s.dropError = got.code === "kept-changed" ? t.giveChanged : side2.problems.sayAll(got);
      if (clear && got.code === "kept-changed") s.dropKept = false;
    }
    side2.composer.drawComposer();
  }
  let looks = false;
  async function lookKept() {
    const { kept, session } = chats2.get(current()?.id) ?? {};
    if (!kept || kept.taken || looks || document.visibilityState === "hidden") return;
    looks = true;
    const got = await ask("list", { account: session.account, sessionId: session.sessionId });
    looks = false;
    if (!got.ok) return;
    side2.sync.takeList(got.chats);
    side2.composer.drawComposer();
  }
  const giveButton = (key, label, onclick, more = {}) => el2("button", { class: `btn btn-sm${more.tone ?? ""}`, type: "button", "data-give": key, onclick }, label);
  function giveEdit(s) {
    const { keep } = s;
    const turns = chats2.get(s.id)?.turns ?? [];
    const done = turns.filter((x2) => x2.status === "done" && x2.answer.trim());
    keep.area.disabled = keep.busy;
    const pickOne = (x2) => {
      const on2 = keep.turns.includes(x2.id);
      const box = el2("input", {
        type: "checkbox",
        "data-give": x2.id,
        disabled: keep.busy,
        onchange: () => {
          const next = turns.map((y2) => y2.id).filter((id) => id === x2.id ? !on2 : keep.turns.includes(id));
          Object.assign(keep, keptPick(keep, turns, next));
          side2.composer.drawComposer();
        }
      });
      box.checked = on2;
      return el2(
        "label",
        { class: "c-give-pick", title: x2.question.trim() },
        box,
        el2("span", { class: "c-item-title" }, x2.question.trim())
      );
    };
    return el2(
      "div",
      { class: "c-give" },
      el2("div", { class: "c-give-title" }, t.giveTitle),
      done.length > 1 && el2("div", { class: "c-give-picks", role: "group", "aria-label": t.givePick }, done.map(pickOne)),
      keep.area,
      el2("p", { class: "c-note", "data-hint": "" }, giveHint(s)),
      keep.error && el2("p", { class: "c-note warn", role: "alert" }, keep.error),
      keep.error && keep.now && el2("div", { class: "c-quoted", title: keep.now }, keep.now),
      el2(
        "div",
        { class: "c-give-acts" },
        el2(
          "button",
          {
            class: "btn btn-sm btn-primary",
            type: "button",
            "data-save": "",
            "data-give": "save",
            disabled: keep.busy || !keep.text.trim(),
            onclick: () => void keepGive(s)
          },
          t.giveSave
        ),
        giveButton("cancel", t.cancel, () => {
          s.keep = null;
          side2.composer.drawComposer();
          side2.composer.input.focus({ preventScroll: true });
        })
      )
    );
  }
  function takenLine({ taken }, session) {
    const when = whenLabel2(taken.at);
    if (taken.sessionId === session.sessionId) return fill(t.giveTaken, { when });
    return taken.accountLabel ? fill(t.giveTakenBy, { who: taken.accountLabel, when }) : fill(t.giveTakenAny, { when });
  }
  function giveKept(s, kept) {
    const drop = (on2) => () => {
      s.dropKept = on2;
      s.dropRev = chats2.get(s.id)?.keptRev;
      s.dropError = "";
      side2.composer.drawComposer();
    };
    const changed = s.dropError && el2("p", { class: "c-note warn", role: "alert" }, s.dropError);
    if (s.unseen)
      return el2(
        "div",
        { class: "c-give" },
        el2("span", { role: "alert" }, t.giveUnread),
        el2(
          "div",
          { class: "c-give-acts" },
          giveButton("retry", t.retry, () => void openGive(s, s.unseen.turn), { tone: " btn-primary" }),
          giveButton("later", t.cancel, () => {
            s.unseen = null;
            side2.composer.drawComposer();
          })
        )
      );
    if (s.dropKept)
      return el2(
        "div",
        { class: "c-give" },
        el2("span", { role: "status" }, s.dropError || t.giveDropAsk),
        el2(
          "div",
          { class: "c-give-acts" },
          giveButton("yes", t.giveDrop, () => void keepGive(s, true), { tone: " c-danger" }),
          giveButton("no", t.cancel, drop(false))
        )
      );
    const more = [
      textButton(t.giveEdit, () => void openGive(s), { "data-give": "edit" }),
      textButton(t.giveDrop, drop(true), { "data-give": "drop" })
    ];
    if (kept.taken)
      return el2(
        "div",
        { class: "c-give taken" },
        changed,
        el2("span", { class: "c-give-said" }, icon("check", 14), takenLine(kept, chats2.get(s.id).session)),
        el2("div", { class: "c-give-acts" }, more)
      );
    const line = fill(t.giveLine, { cmd: `sideby sidechat take ${s.id}` });
    return el2(
      "div",
      { class: "c-give" },
      changed,
      el2("span", null, t.giveSaved),
      el2("code", { class: "setup-code c-give-line" }, line),
      el2(
        "div",
        { class: "c-give-acts" },
        giveButton(
          "copy",
          s.lineCopied === void 0 ? t.giveCopy : s.lineCopied ? t.copied : t.copyFailed,
          async () => {
            s.lineCopied = await copyText(line);
            live.textContent = s.lineCopied ? t.copied : t.copyFailed;
            drawGive();
            setTimeout(() => {
              s.lineCopied = void 0;
              drawGive();
            }, SAID_MS);
          },
          { tone: " btn-primary" }
        ),
        more
      )
    );
  }
  function drawGive() {
    const s = current();
    if (!s) return;
    const chat = chats2.get(s.id);
    const { keep } = s;
    if (keep && keep.area.value !== keep.text) keep.area.value = keep.text;
    const about = keep ? [keep.turns, keep.busy, keep.error, keep.now, giveHint(s), chat?.turns?.map((x2) => x2.status)] : [
      chat?.kept,
      Boolean(s.unseen),
      s.dropKept,
      s.dropError,
      s.lineCopied,
      chat?.kept?.taken && whenLabel2(chat.kept.taken.at)
    ];
    const key = JSON.stringify([s.uid, Boolean(keep), about]);
    if (giveBox._key === key) return;
    const moves = giveBox._of === s;
    const held2 = giveBox.contains(document.activeElement) ? document.activeElement : null;
    const lost = document.activeElement === document.body ? giveBox._lost : null;
    const name = (held2 ? held2.getAttribute("data-give") : lost) || null;
    giveBox._key = key;
    giveBox._of = s;
    giveBox._lost = null;
    const empties = !keep && !chat?.kept;
    const body = () => keep ? giveEdit(s) : empties ? "" : giveKept(s, chat.kept);
    grow(giveBox, moves, () => giveBox.replaceChildren(body()), { empties });
    if (empties) {
      if (name)
        [...side2.transcript.thread.querySelectorAll("[data-give-open]")].at(-1)?.focus({ preventScroll: true });
      return;
    }
    if (keep && held2 === keep.area) return held2.focus({ preventScroll: true });
    const find2 = (x2) => x2 && giveBox.querySelector(`[data-give="${x2}"]:not(:disabled)`);
    const back = find2(name) ?? find2(GIVE_NEXT[name]);
    if (back) back.focus({ preventScroll: true });
    else if (keep?.busy) giveBox._lost = name;
  }
  side2.add("tray", { id: "give", order: 10, at: "over", node: giveBox, draw: drawGive });
  side2.add("act", {
    id: "give",
    order: 30,
    draw: (s, turn, { phase }) => phase === "done" && textButton(t.give, () => void openGive(s, turn), {
      key: "give",
      title: t.giveTip,
      "data-give-open": ""
    })
  });
  return { openGive, lookKept };
}

// sidechat/history.js
function createHistory(side2) {
  const { el: el2, text: t, whenLabel: whenLabel2 } = side2.host;
  const { subject, answering, asking, chats: chats2, ask, calm: calm2 } = side2.state;
  const { iconButton } = side2.kit;
  let removing = "";
  let removeRev;
  let removeError = "";
  let leaving = null;
  const item = (key, state2, ...kids) => el2(
    "div",
    { class: `${key === "none" ? "" : "c-kept "}k-item${state2}`, key, inert: state2 === " gone" },
    el2("div", { class: "k-item-in" }, kids)
  );
  function chatRows() {
    const sub = subject();
    const still = () => subject() === sub;
    const rows = side2.places.chatsOf(side2.now.at);
    const none = rows.length ? [] : [item("none", leaving?.of === side2.now.at ? " came" : "", el2("p", { class: "c-none" }, t.noChats))];
    if (leaving?.of === side2.now.at) rows.splice(leaving.place, 0, leaving.chat);
    return [
      el2("div", { class: "c-list-h" }, t.allChats),
      ...none,
      ...rows.map((c) => {
        const isOpen = sub.tabs.includes(c.id);
        const goes = leaving?.chat === c;
        return item(
          c.id,
          goes ? " gone" : "",
          el2(
            "div",
            { class: `c-kept-row${sub.on === c.id ? " on" : ""}` },
            el2(
              "button",
              {
                class: "c-item",
                type: "button",
                title: c.title,
                "aria-current": sub.on === c.id ? "true" : null,
                onclick: () => {
                  if (!still()) return;
                  if (!isOpen) sub.tabs.push(c.id);
                  side2.menus.closePop();
                  side2.places.pick(c.id);
                }
              },
              el2("span", { class: "c-item-title" }, c.title),
              el2(
                "span",
                { class: "c-item-side" },
                asking(c.id) ? t.needsYou : answering(c.id) ? t.answering : c.kept && !c.kept.taken ? t.giveMark : isOpen ? t.openMark : whenLabel2(c.updatedAt)
              )
            ),
            iconButton("trash", `${t.remove}: ${c.title}`, () => askRemove(removing === c.id ? "" : c.id))
          ),
          el2(
            "div",
            { class: removing === c.id || goes ? "k-fold open" : "k-fold" },
            el2(
              "div",
              { class: "k-fold-in" },
              el2(
                "div",
                { class: "c-sure" },
                el2("span", { role: "status" }, (removing === c.id || goes) && removeError || t.removeAsk),
                el2(
                  "button",
                  {
                    class: "btn btn-sm",
                    type: "button",
                    key: "no",
                    onclick: (ev) => {
                      const asked = ev.currentTarget.closest(".c-kept")?.querySelector(".ic-btn");
                      askRemove("");
                      asked?.focus({ preventScroll: true });
                    }
                  },
                  t.cancel
                ),
                el2(
                  "button",
                  {
                    class: "btn btn-sm c-danger",
                    type: "button",
                    key: "yes",
                    onclick: () => still() && void remove(c.id)
                  },
                  t.remove
                )
              )
            )
          )
        );
      })
    ];
  }
  function askRemove(id) {
    removing = id;
    removeRev = chats2.get(id)?.keptRev;
    removeError = "";
    redrawChats();
  }
  const redrawChats = () => side2.menus.redraw(chatRows());
  function openChats() {
    removing = "";
    void side2.places.refresh().then(() => side2.now.open?.kind === "chats" && redrawChats());
    side2.menus.openPop("chats", chatRows(), t.allChats);
  }
  async function remove(id) {
    const got = await ask("remove", { chat: id, rev: removing === id ? removeRev : chats2.get(id)?.keptRev });
    if (!got.ok && got.code !== "no-chat") {
      const stale = got.code === "kept-changed";
      if (stale) await side2.sync.load(id);
      if (removing !== id) return;
      const now = chats2.get(id);
      const seen = !now?.kept || now.kept.text !== void 0;
      if (stale && seen) removeRev = now?.keptRev;
      removeError = !stale ? side2.problems.sayAll(got) : seen ? t.giveChanged : t.giveUnread;
      if (side2.now.open?.kind === "chats") redrawChats();
      return;
    }
    if (removing === id) removing = "";
    const trip = {
      chat: chats2.get(id),
      of: side2.now.at,
      place: side2.places.chatsOf(side2.now.at).findIndex((c) => c.id === id)
    };
    const listed = side2.now.open?.kind === "chats" && trip.place >= 0;
    const held2 = listed && [...side2.menus.pop.children].find((x2) => x2._key === id)?.contains(document.activeElement);
    side2.places.gone(id, true);
    if (listed) {
      leaving = trip;
      setTimeout(
        () => {
          if (leaving !== trip) return;
          leaving = null;
          if (side2.now.open?.kind === "chats") redrawChats();
        },
        calm2() ? 0 : MOVE_MS
      );
    }
    side2.now.parting = true;
    side2.shell.draw();
    side2.now.parting = false;
    if (side2.now.open?.kind !== "chats") return;
    redrawChats();
    if (!held2) return;
    const row = [...side2.menus.pop.children].find((x2) => x2._key === id);
    const near = row?.nextElementSibling ?? row?.previousElementSibling;
    (near?.querySelector(".c-item") ?? side2.tabs.strip.querySelector("[data-all]"))?.focus({
      preventScroll: true
    });
  }
  return { openChats, redrawChats };
}

// sidechat/kit.js
var LUCIDE = {
  message: "M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z",
  alert: "M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M12 8v4M12 16h.01",
  copy: "M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2zM4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2",
  wrap: "m16 16-3 3 3 3M3 12h14.5a1 1 0 0 1 0 7H13M3 19h6M3 5h18",
  up: "m5 12 7-7 7 7M12 19V5",
  down: "M12 5v14m7-7-7 7-7-7",
  square: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
  terminal: "m7 11 2-2-2-2M11 13h4M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
  user: "M7 8a5 5 0 1 0 10 0a5 5 0 1 0-10 0M20 21a8 8 0 0 0-16 0"
};
function createKit(side2) {
  const { svgIcon: svgIcon2, el: el2, text: t, copyText } = side2.host;
  const { calm: calm2 } = side2.state;
  const icon = (name, size = 13) => {
    const svg = svgIcon2(name, size);
    const shape = LUCIDE[name] ?? side2.get("icon", name)?.path;
    if (!shape) return svg;
    const path2 = document.createElementNS(svg.namespaceURI, "path");
    path2.setAttribute("d", shape);
    svg.replaceChildren(path2);
    return svg;
  };
  const iconButton = (name, label, onclick, extra = {}) => el2(
    "button",
    { type: "button", class: "ic-btn", title: label, "aria-label": label, onclick, ...extra },
    icon(name)
  );
  const live = el2("p", { class: "k-live", role: "status" });
  const actions2 = (kids) => el2("div", { class: "c-acts" }, kids);
  const unseen = (words2) => el2("span", { class: "c-unseen" }, words2);
  const iconAct = (name, label, onclick, extra = {}) => el2(
    "button",
    { class: "c-act c-act-icon", type: "button", title: label, "aria-label": label, onclick, ...extra },
    icon(name, 14)
  );
  const textButton = (label, onclick, extra = {}) => el2("button", { class: "c-act", type: "button", key: label, onclick, ...extra }, label);
  async function copyShown(btn, text4) {
    const done = await copyText(text4);
    live.textContent = done ? t.copied : t.copyFailed;
    btn.replaceChildren(icon(done ? "check" : "clear", 14));
    clearTimeout(btn._back);
    btn._back = setTimeout(() => btn.replaceChildren(icon("copy", 14)), SAID_MS);
  }
  function commandBox(command) {
    return el2(
      "div",
      { class: "setup-cmd", key: command },
      el2(
        "code",
        { class: "setup-code" },
        command.split(" ").map((word, i) => [i ? " " : "", el2("span", { class: "c-word" }, word)])
      ),
      el2(
        "button",
        {
          class: "btn setup-copy",
          type: "button",
          title: t.copy,
          "aria-label": `${t.copy}: ${command}`,
          onclick: async (ev) => {
            const btn = ev.currentTarget;
            const done = await copyText(command);
            live.textContent = done ? t.copied : t.copyFailed;
            btn.title = done ? t.copied : t.copyFailed;
            btn.replaceChildren(icon(done ? "check" : "clear"));
            setTimeout(() => {
              btn.title = t.copy;
              btn.replaceChildren(icon("copy"));
            }, SAID_MS);
          }
        },
        icon("copy")
      )
    );
  }
  function grow(box, moves, change, card = null) {
    const from = moves && !calm2() ? box.getBoundingClientRect().height : null;
    box._move?.cancel();
    box.inert = false;
    const size = (n) => ({ height: `${Math.max(0, n)}px`, minHeight: 0, overflow: "clip" });
    if (card?.empties && from) {
      const move = box.animate([size(from), { ...size(0), opacity: 0 }], {
        duration: MOVE_MS,
        easing: "ease-out",
        fill: "forwards"
      });
      box._move = move;
      box.inert = true;
      const end = () => {
        if (box._move !== move) return;
        change();
        move.cancel();
        box.inert = false;
      };
      return void move.finished.then(end, () => {
      });
    }
    change();
    const to = box.getBoundingClientRect().height;
    if (from === null || from === to) return;
    const one2 = card && from && to ? box.firstElementChild : null;
    const under = one2 ? to - one2.getBoundingClientRect().height : 0;
    box._move = (one2 ?? box).animate([size(from - under), size(to - under)], {
      duration: MOVE_MS,
      easing: "ease-out"
    });
  }
  function fillBox(box, s, about, rows) {
    const key = JSON.stringify([s.uid, about]);
    if (box._key === key) return;
    const moves = box._of === s;
    box._key = key;
    box._of = s;
    grow(box, moves, () => box.replaceChildren(...rows().filter(Boolean)));
  }
  return {
    icon,
    iconButton,
    iconAct,
    copyShown,
    actions: actions2,
    textButton,
    commandBox,
    unseen,
    grow,
    fillBox,
    live
  };
}

// sidechat/menus.js
var POP_PX = 416;
var ACTS = ["Enter", "Tab", "Escape"];
function createMenus(side2) {
  const { el: el2, morph: morph2 } = side2.host;
  const { calm: calm2 } = side2.state;
  const pop = el2("div", { class: "popover c-pop", hidden: true });
  let hideTimer = null;
  function closePop(back = false) {
    if (!side2.now.open) return;
    const { anchor } = side2.now.open;
    side2.now.open = null;
    pop.classList.remove("open");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(
      () => {
        pop.hidden = true;
        pop.replaceChildren();
      },
      calm2() ? 0 : MOVE_MS
    );
    if (back) (anchor?.isConnected ? anchor : side2.composer.input).focus({ preventScroll: true });
    side2.tabs.drawBar();
    side2.tabs.drawStrip();
    for (const menu of side2.all("menu")) menu.closed?.();
  }
  function dropPop() {
    if (!side2.now.open) return;
    closePop();
    pop.inert = true;
  }
  function placePop() {
    if (!side2.now.open) return;
    const { under = () => side2.tabs.bar, over, align } = side2.get("menu", side2.now.open.kind) ?? {};
    const box = side2.shell.main.getBoundingClientRect();
    const near = over?.().getBoundingClientRect();
    const up = near ? box.bottom - near.top + 4 : 0;
    pop.style.bottom = up ? `${up}px` : "";
    pop.style.maxHeight = up ? `${box.height - up - 8}px` : "";
    pop.style.top = up ? "" : `${under().offsetTop + under().offsetHeight - 2}px`;
    pop.style.left = align === "start" ? `${near.left - box.left}px` : "";
    const room = box.width - Math.min(POP_PX, box.width - 16) - 8;
    pop.style.right = align === "end" ? `${Math.max(8, Math.min(box.right - near.right, room))}px` : "";
  }
  function openPop(kind, body, label, up = false) {
    clearTimeout(hideTimer);
    side2.now.open = { kind, anchor: document.activeElement };
    if (!pop.parentNode) side2.shell.main.append(pop);
    pop.inert = false;
    pop.className = `popover c-pop ${up ? "up" : "down"} c-pop-${kind}`;
    pop.style.height = "";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", label);
    pop.replaceChildren(...body);
    placePop();
    pop.hidden = false;
    requestAnimationFrame(() => side2.now.open?.kind === kind && pop.classList.add("open"));
    side2.tabs.drawBar();
    side2.tabs.drawStrip();
  }
  const togglePop = (kind, run) => side2.now.open?.kind === kind ? closePop() : void run();
  const redraw = (body) => {
    const next = pop.cloneNode(false);
    next.append(...body);
    morph2(pop, next);
  };
  const pressed = /* @__PURE__ */ new Map();
  function stays(ev) {
    if (!ACTS.includes(ev.key)) return;
    if (!ev.repeat) return void pressed.set(ev.key, side2.now.open);
    if (!pressed.has(ev.key) || pressed.get(ev.key) === side2.now.open) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }
  function step(ev) {
    const by = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
    if (!by || side2.now.open?.kind !== "chats") return;
    const row = ev.target.closest(".c-kept");
    const rows = [...pop.querySelectorAll(".c-kept")].filter((x2) => !x2.inert);
    if (!row || !rows.length) return;
    ev.preventDefault();
    rows.at((rows.indexOf(row) + by) % rows.length).querySelector(".c-item").focus();
  }
  function wire() {
    side2.shell.node.addEventListener("keydown", stays, true);
    pop.addEventListener("keydown", step);
    document.addEventListener("pointerdown", (ev) => {
      if (side2.now.open && !pop.contains(ev.target) && !ev.target.closest?.('[aria-haspopup="dialog"]'))
        closePop();
    });
    side2.shell.node.addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape" || ev.isComposing) return;
      if (!side2.now.open) return;
      closePop(true);
      ev.preventDefault();
      ev.stopPropagation();
    });
  }
  return { togglePop, closePop, dropPop, openPop, redraw, pop, placePop, wire };
}

// sidechat/places.js
var FRONT_QUIET_MS = 1500;
function createPlaces(side2) {
  const { kept } = side2.host;
  const {
    subject,
    remember,
    chats: chats2,
    slotOf,
    slots,
    removed,
    wait,
    subjects,
    tellBadge,
    ask,
    answering,
    current,
    ahead,
    taken
  } = side2.state;
  function pick(id) {
    const sub = subject();
    if (!sub) return;
    sub.on = id;
    side2.now.goes++;
    remember();
    side2.shell.draw();
    side2.composer.input.focus({ preventScroll: true });
    readIfOld(id);
  }
  function readIfOld(id) {
    const chat = isDraft(id) ? null : chats2.get(id);
    if (chat && (!chat.turns || chat.stale)) void side2.sync.load(id);
  }
  function aboutOf(s) {
    const sub = [...subjects.values()].find((x2) => x2.tabs.includes(s.id));
    return sub && { session: sub.session.sessionId, sessionAccount: sub.session.account };
  }
  function freeTab(sub, but = []) {
    let id = sub.tabs.find(
      (x2) => isDraft(x2) && !but.includes(slotOf(x2)) && !slotOf(x2).sending && side2.draft.untouched(slotOf(x2)) && !slotOf(x2).after && !slotOf(x2).choosing?.size && !slotOf(x2).error
    );
    if (!id) {
      id = `new${++side2.now.seq}`;
      sub.tabs.push(id);
    }
    return slotOf(id);
  }
  function fresh(asks = { question: "" }, now = false, from = null) {
    const sub = subject();
    if (!sub) return;
    const s = freeTab(sub);
    const { id } = s;
    Object.assign(s, side2.draft.draftOf(asks));
    if (from) side2.answerer.heir(from, s);
    pick(id);
    if (now) void side2.asking.send(id, asks);
  }
  function close(id) {
    const sub = subject();
    const i = sub.tabs.indexOf(id);
    sub.tabs.splice(i, 1);
    const s = slots.get(id);
    if (s?.sending && !s.sending.asked) side2.asking.unsend(s);
    if (isDraft(id)) {
      for (const k2 of side2.all("item")) for (const x2 of s?.[k2.id] ?? []) k2.dropped?.(s, x2);
      slots.delete(id);
      if (s) side2.tell("closed", s);
    }
    if (!sub.tabs.length) sub.tabs.push(`new${++side2.now.seq}`);
    if (sub.on === id) pick(sub.tabs[Math.min(i, sub.tabs.length - 1)]);
    else {
      remember();
      side2.tabs.drawStrip();
    }
  }
  function gone(id, here = false) {
    const was = slots.get(id);
    const { draft = "", sending } = was ?? {};
    const box = side2.draft.joined(
      { draft, ...side2.draft.itemsOf(was) },
      sending && (sending.typed ?? side2.draft.draftOf(sending))
    );
    const left = box.draft.trim() || side2.draft.hasItems(box) ? box : null;
    const after = was && side2.answerer.lockOf(was);
    removed.add(id);
    side2.sync.places.delete(id);
    chats2.delete(id);
    slots.delete(id);
    wait.delete(id);
    let from = null;
    for (const sub of subjects.values()) {
      if (!sub.tabs.includes(id)) continue;
      from = sub;
      sub.tabs = sub.tabs.filter((x2) => x2 !== id);
      if (left || !sub.tabs.length) sub.tabs.push(`new${++side2.now.seq}`);
      if (left) {
        const to = slotOf(sub.tabs.at(-1));
        Object.assign(to, left, { shooting: was?.shooting });
        if (here) side2.draft.known(to);
        if (was) {
          was.movedTo = to;
          side2.answerer.heir(was, to, after);
        }
      }
      if (sub.on !== id) continue;
      sub.on = sub.tabs.at(-1);
      if (sub === subject()) readIfOld(sub.on);
    }
    remember();
    tellBadge();
    if (was && from) side2.tell("gone", was, from);
  }
  const chatsOf = (key) => [...chats2.values()].filter((c) => keyOf(c.session) === key).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  let turnTo = 0;
  async function openSubject(session, still, focus = !still, offer = null) {
    const key = keyOf(session);
    const mine = ++turnTo;
    const here = key === side2.now.at;
    side2.now.offer = offer;
    if (!here || side2.now.open?.kind === "subjects") side2.menus.closePop();
    if (!subjects.has(key)) {
      void side2.answerer.readAnswerers(session);
      const got = await (taken(`list ${key}`) ?? ask("list", session));
      if (mine !== turnTo) return;
      if (still?.() === false) return offered(session);
      if (!got.ok) {
        side2.now.trouble = FIX[got.code] ? got.code : "lost";
        pending2 = { session, offer };
        side2.now.looking = false;
        side2.shell.draw();
        return;
      }
      side2.sync.takeList(got.chats);
      const all2 = chatsOf(key);
      const was = kept().tabs[key];
      const lost = (was?.tabs ?? []).filter((id) => !chats2.has(id));
      for (const id of lost) if (!removed.has(id)) chats2.set(id, { id, session, title: "", updatedAt: "" });
      await Promise.all(lost.map(side2.sync.load));
      const open2 = was ? was.tabs : all2.filter((c, i) => !i || c.status === "answering").map((c) => c.id).reverse();
      const there = () => open2.filter((id) => chats2.has(id));
      const front = () => there().includes(was?.on) ? was.on : there().at(-1);
      for (let id = front(), last; id && id !== last; last = id, id = front()) await side2.sync.load(id);
      if (mine !== turnTo) return;
      if (still?.() === false) return offered(session);
      const tabs = there();
      if (!tabs.length) tabs.push(`new${++side2.now.seq}`);
      if (!subjects.has(key)) {
        const sub = { session, tabs, on: front() ?? tabs[0] };
        subjects.set(key, sub);
        side2.tell("opened", sub, got, was);
        for (const id of sub.tabs) if (isDraft(id)) side2.draft.known(slotOf(id));
      }
    } else {
      subjects.get(key).session = session;
      void side2.answerer.readAnswerers(session);
      void refresh(key);
    }
    side2.now.trouble = null;
    pending2 = null;
    side2.now.looking = false;
    if (!here) side2.menus.dropPop();
    side2.now.at = key;
    remember();
    side2.shell.draw();
    if (here && side2.shell.node.contains(document.activeElement)) return;
    if (focus || document.hasFocus()) side2.composer.takeFocus();
  }
  function offered(session) {
    side2.now.offer = session;
    side2.now.trouble = null;
    side2.now.looking = false;
    side2.shell.draw();
  }
  async function refresh(key = side2.now.at) {
    const sub = subjects.get(key);
    if (!sub) return;
    const got = await ask("list", sub.session);
    if (!got.ok) {
      if (FIX[got.code] && key === side2.now.at && !side2.sync.writing()) {
        side2.now.trouble = got.code;
        side2.shell.draw();
      }
      return;
    }
    const there = new Set(got.chats.map((c) => c.id));
    side2.sync.takeList(got.chats);
    await Promise.all(chatsOf(key).flatMap((c) => there.has(c.id) ? [] : [side2.sync.load(c.id)]));
    if (answering(sub.on)) await side2.sync.load(sub.on);
    else if (key === side2.now.at) readIfOld(sub.on);
    tellBadge();
    side2.shell.draw();
  }
  let pending2 = null;
  async function again() {
    side2.now.trouble = null;
    side2.now.looking = true;
    side2.shell.draw();
    const mine = turnTo;
    const asLeft = side2.draft.leftAs(current());
    const still = side2.now.at ? () => asLeft(current()) && !current()?.sending : void 0;
    await ask("list", { again: true });
    if (mine !== turnTo) return;
    const was = pending2;
    pending2 = null;
    return was ? openSubject(was.session, still, true, was.offer) : start2();
  }
  const ended = () => side2.host.sessionsRead() ? [...new Map([...chats2.values()].map((c) => [keyOf(c.session), c.session])).values()].filter(
    (s) => !side2.tabs.rowOf(s)
  ) : [];
  const idle = () => {
    const s = current();
    if (!s) return true;
    return isDraft(s.id) && side2.draft.untouched(s) && !s.sending && !side2.now.open;
  };
  async function start2() {
    const mine = ++turnTo;
    const [last, was] = !side2.now.at && Object.entries(kept().tabs).at(-1) || [];
    const early = last && readAhead(last, was);
    try {
      const { session, unsure } = await ask("front", early ? { soon: true } : {});
      if (mine !== turnTo) return;
      if (session && keyOf(session) !== last) ahead.clear();
      await open(session, last, unsure ? { unsure } : null);
    } finally {
      ahead.clear();
    }
  }
  function readAhead(key, { tabs, on: on2 }) {
    const cut = key.lastIndexOf(" ");
    if (cut < 1) return;
    const [account, sessionId] = [key.slice(0, cut), key.slice(cut + 1)];
    ahead.set("list", ask("list", {}));
    ahead.set(`list ${key}`, ask("list", { account, sessionId }));
    const chat = tabs.includes(on2) ? on2 : tabs.at(-1);
    if (chat) ahead.set(`show ${chat}`, ask("show", { chat }));
    return chat;
  }
  async function open(session, last, unsure) {
    if (session && keyOf(session) === side2.now.at) return openSubject(session);
    if (session && idle()) return openSubject(session, idle, true);
    if (side2.now.at) {
      side2.now.offer = session ?? unsure;
      side2.now.trouble = null;
      side2.now.looking = false;
      void side2.answerer.readAnswerers(subject().session);
      void refresh();
      side2.shell.draw();
      side2.composer.takeFocus();
      return;
    }
    const mine = turnTo;
    const got = await side2.sync.readEnded();
    if (mine !== turnTo) return;
    const before = got.chats?.find((c) => keyOf(c.session) === last)?.session;
    if (before) return openSubject(before, void 0, true, unsure);
    side2.now.offer = unsure;
    side2.now.looking = false;
    if (!got.ok) side2.now.trouble = FIX[got.code] ? got.code : "lost";
    side2.shell.draw();
  }
  let lookedAt = 0;
  let looks = 0;
  let answered = 0;
  async function comes() {
    if (!side2.now.shown || !side2.now.at || Date.now() - lookedAt < FRONT_QUIET_MS) return;
    lookedAt = Date.now();
    const mine = turnTo;
    if (looks !== answered && side2.now.offer) {
      side2.now.offer = { unsure: true };
      side2.tabs.drawOffer();
    }
    const look2 = ++looks;
    const { session, unsure, ok: ok3 } = await ask("front", {});
    if (look2 !== looks) return;
    answered = look2;
    lookedAt = Date.now();
    if (!side2.now.shown || ok3 === false || mine !== turnTo) return;
    if (!session) side2.now.offer &&= unsure ? { unsure } : null;
    else if (keyOf(session) === side2.now.at) side2.now.offer = null;
    else if (idle()) return openSubject(session, idle);
    else side2.now.offer = session;
    side2.tabs.drawOffer();
  }
  async function askAbout(row) {
    const mine = ++turnTo;
    const { session } = row.seenRef ? await ask("session", { ref: row.seenRef, sessionId: row.sessionId }) : {};
    if (mine !== turnTo) return;
    if (session) return openSubject(session);
    const { account, sessionId, family, title } = row;
    return openSubject({ account, sessionId, family, title, accountLabel: row.accountLabel || account });
  }
  function wire() {
    side2.shell.node.addEventListener("pointerenter", () => void comes());
    window.addEventListener("focus", () => void comes());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") return clearTimeout(side2.now.timer);
      if (side2.now.shown) void refresh();
    });
  }
  return {
    openSubject,
    pick,
    close,
    fresh,
    freeTab,
    aboutOf,
    again,
    ended,
    gone,
    askAbout,
    chatsOf,
    refresh,
    start: start2,
    wire
  };
}

// sidechat/problems.js
var CURES = {
  "quota-reached": ["swap", "other", "again"],
  "login-needed": ["swap", "other", "again"],
  "none-signed-in": ["again"],
  "no-accounts": ["again"],
  "all-full": ["again"],
  "cannot-answer": ["swap", "other"],
  choose: ["other"],
  "who-changed": ["again", "other"],
  "not-installed": ["swap", "other", "again"],
  disabled: ["swap", "other", "again"],
  network: ["again"],
  "network-unknown": ["again"],
  timeout: ["again", "other"],
  interrupted: ["again"],
  "host-failed": ["again", "other"],
  failed: ["again", "other"],
  "not-saved": ["copy", "again"],
  "chat-full": ["fresh"],
  "too-many": ["again"],
  busy: ["fresh", "again"],
  refused: ["again"],
  "other-company": ["again", "other"],
  "record-unreadable": ["session", "again"],
  "record-too-big": ["session"],
  "answer-cut": ["again"],
  "record-empty": ["again"],
  unreadable: ["again", "close"],
  "no-session": ["session"],
  "several-sessions": ["session"],
  "no-chat": ["fresh"],
  "too-long": ["edit"],
  "empty-question": ["edit"],
  "bad-value": ["model"],
  lost: ["again"],
  gap: ["again"],
  "whole-failed": ["part"],
  "no-images": ["other", "edit"],
  "file-gone": ["edit"],
  "file-type": ["edit"],
  "file-too-big": ["edit"],
  "too-many-files": ["edit"],
  any: ["again", "other"]
};
var ANSWERS = ["claude", "codex", "grok", "agy"];
function createProblems(side2) {
  const { text: t, familyName, el: el2 } = side2.host;
  const { subject, answerers, whosKey, wide, wait, answering, slotOf, chats: chats2 } = side2.state;
  const { icon, commandBox } = side2.kit;
  const labelOf2 = (ref) => side2.answerer.accountOf(ref)?.label ?? ref;
  const familyOf = (ref) => side2.answerer.accountOf(ref)?.family ?? String(ref ?? "").split(":")[0];
  const inCode = (message, pattern) => pattern.exec(message ?? "")?.[1];
  function commandsFor(kind, err) {
    const family = subject().session.family;
    const all2 = answerers.get(whosKey(subject().session))?.accounts ?? [];
    const add = `sideby new ${ANSWERS.includes(family) ? family : "claude"} --next`;
    const out = all2.filter((a) => reasonOf(a) === "not-signed-in");
    const login = out.find((a) => a.family === family) ?? out[0];
    const known = {
      "login-needed": [err.command ?? `sideby login ${err.account}`],
      "none-signed-in": [login?.command ?? `sideby login ${login?.ref ?? `${family}:main`}`],
      "no-accounts": [add],
      "all-full": ["sideby quota", add],
      disabled: [err.command ?? inCode(err.message, /`(sideby enable [\w:.-]+)`/)],
      "not-installed": [err.command ?? err.url],
      "network-unknown": ["sideby network check"]
    };
    return (known[kind] ?? [err.command]).filter(Boolean);
  }
  const sayAll = ({ code: code2, error }, ref = "") => t.errors[code2] ? fill(t.errors[code2].filter(Boolean).join(t.fullStop), {
    account: labelOf2(ref),
    tool: familyName(familyOf(ref))
  }) : error || t.errors.lost.join(t.fullStop);
  function cures(s, err) {
    const { accounts = [], source } = answerers.get(whosKey(subject().session)) ?? {};
    const failed = err.account;
    const able = accounts.filter((a) => a.canAnswer && a.ref !== failed);
    const spare = source && leastUsed(able.filter((a) => serviceOf(a) === serviceOf(source)));
    const cure = {
      again: () => [
        err.load ? t.retry : err.kind === "other-company" ? t.askAnyway : t.again,
        () => {
          if (!err.load) return void side2.asking.retry(s, err);
          side2.sync.misses.delete(s.id);
          void side2.sync.load(s.id);
        }
      ],
      swap: () => spare && [
        fill(t.swap, { account: spare.label }),
        // WHY: ADR-0161: a way out of one failure is not a choice for every later question.
        () => void side2.asking.retry(s, err, { ref: spare.ref, service: serviceOf(spare) })
      ],
      other: () => able.some((a) => a !== spare || err.kind === "any") && [t.other, () => side2.who.openWho()],
      model: () => [t.pickModel, () => side2.who.openWho()],
      fresh: () => [
        t.askNew,
        () => side2.places.fresh(
          s.error?.back && side2.draft.sameAsk(err, s.error) && s.draft.trim() ? side2.draft.inBox(s) : side2.draft.stillIn(s, err),
          true,
          s
        )
      ],
      close: () => [t.closeThis, () => side2.places.close(s.id)],
      edit: () => [t.edit, () => side2.composer.input.focus({ preventScroll: true })],
      session: () => [
        err.kind === "several-sessions" ? t.pickOne : t.pickSession,
        () => wide() ? side2.sessions.rail.querySelector("button")?.focus() : side2.sessions.openSubjects()
      ],
      part: () => [
        t.askPart,
        () => {
          const failed2 = side2.answerer.failedIn(s);
          if (failed2 && side2.answerer.answerer(s)?.ref !== failed2.account) return side2.who.openWho();
          void side2.asking.retry(s, err);
        }
      ],
      copy: () => [
        s.copied === err.turn?.id ? s.copyFailed ? t.copyFailed : t.copied : t.copyAnswer,
        () => void side2.transcript.copyAnswer(s, err.turn)
      ]
    };
    const code2 = err.kind === "any" ? err.code : err.kind;
    return (CURES[code2] ?? side2.get("problem", code2)?.cures ?? CURES.any).flatMap((name) => {
      if (err.quiet && name === "edit") return [];
      const got = (cure[name] ?? (() => side2.get("cure", name)?.make(s, err)))();
      return got ? [{ name, label: got[0], run: got[1] }] : [];
    });
  }
  const codeOf = (code2 = "") => !code2.startsWith("network") ? code2 : code2 === "network-blocked" ? "network" : "network-unknown";
  function sayChanges(was, now, only = ["account", "model", "effort", "read", "tools"]) {
    const by = (x2) => x2?.ref ?? x2?.account;
    if (!by(was) || !by(now)) return [];
    const name = {
      account: (x2) => labelOf2(by(x2)),
      model: (x2) => side2.who.nameBy(by(x2), x2.model) || t.modelDefault,
      effort: (x2) => side2.who.sayEffort(x2.effort)
    };
    const same2 = (k2) => k2 === "account" ? by(was) === by(now) : (was[k2] || "") === (now[k2] || "");
    const said = {
      read: () => was.read && t.changed[now.read],
      tools: () => now.tools !== void 0 && t.changed[now.tools ? "tools" : "noTools"]
    };
    return only.flatMap((k2) => {
      if (same2(k2)) return [];
      const names = name[k2] && [was, now].map(name[k2]);
      const [a, b] = names?.[0] === names?.[1] && k2 === "model" ? [was.model, now.model] : names ?? [];
      const word = k2 === "model" && !now.model ? "ownModel" : k2;
      const text4 = names ? fill(t.changed[word], { was: a, now: b }) : said[k2]();
      return text4 ? [text4] : [];
    });
  }
  function errorCard(s, given) {
    const code2 = codeOf(given.code);
    const words2 = t.errors[code2];
    const err = { ...given, kind: words2 ? code2 : "any" };
    const say = (text5) => fill(text5, {
      account: err.accountLabel || labelOf2(err.account),
      tool: familyName(familyOf(err.account))
    });
    const said = given.message?.trim();
    const changes = code2 === "who-changed" ? sayChanges(given.was, given.choice) : [];
    const text4 = changes.length ? [...changes, t.changedSo].join(t.fullStop) : words2 ? words2[1] : said ? `${t.coreSays}${said}${/[.!?。！？]$/.test(said) ? "" : "."}` : t.errors.any[1];
    const list2 = err.done ? [] : cures(s, err);
    return el2(
      "div",
      { class: "c-err", key: `err ${code2}`, role: "alert" },
      el2(
        "div",
        { class: "c-err-title" },
        icon("alert", 16),
        el2("span", null, say((words2 ?? t.errors.any)[0]))
      ),
      text4 && el2("div", { class: "c-err-text" }, say(text4)),
      !err.done && commandsFor(err.kind, err).map(commandBox),
      err.kind === "too-many" && el2("div", { class: "c-busy" }, [...wait].filter(answering).map(busyRow)),
      list2.length > 0 && el2(
        "div",
        { class: "c-err-acts" },
        list2.map(
          (x2, i) => el2(
            "button",
            {
              class: `btn btn-sm${i ? "" : " btn-primary"}`,
              key: x2.name,
              type: "button",
              disabled: side2.draft.held(s) && !err.load && (["again", "swap", "part", "fresh"].includes(x2.name) || side2.get("cure", x2.name)?.asks),
              onclick: x2.run
            },
            x2.label
          )
        )
      )
    );
  }
  const busyRow = (id) => {
    const b = slotOf(id);
    return el2(
      "div",
      { class: "c-busy-row", key: id },
      el2("span", { class: "c-spin", "aria-hidden": "true" }),
      el2("span", { class: "c-item-title" }, chats2.get(id)?.title ?? ""),
      el2(
        "button",
        {
          class: "btn btn-sm",
          type: "button",
          disabled: side2.asking.stoppingNow(b),
          "aria-label": `${t.stop}: ${chats2.get(id)?.title ?? ""}`,
          onclick: () => void side2.asking.stopChat(b, side2.asking.turnOf(id))
        },
        side2.asking.stoppingNow(b) ? t.stopping : t.stop
      )
    );
  };
  const sayWhy = (got, ref) => got.code === "old" ? `${t.oldTitle}${t.fullStop}${t.oldText} ${FIX.old}` : sayAll(got, ref);
  return { errorCard, sayWhy, sayAll, sayChanges };
}

// sidechat/quotes.js
var MAX_QUOTES = 4;
function createQuotes(side2) {
  const { el: el2, text: t, reading, openReading } = side2.host;
  const { subject, current } = side2.state;
  const { icon, fillBox } = side2.kit;
  const quoteBox = el2("div", { class: "c-quotes" });
  function quoteIn(s, x2) {
    const known = s.quotes.some((y2) => y2.text === x2.text);
    s.full = !known && s.quotes.length >= MAX_QUOTES;
    if (!known && !s.full) s.quotes = [...s.quotes, x2];
    side2.composer.drawComposer();
    side2.composer.input.focus({ preventScroll: true });
  }
  async function quote(which, text4, range, row) {
    const x2 = { ...sideQuote(text4), range };
    if (row) {
      await side2.view.show(row);
      const session = subject()?.session;
      if (!session || session.sessionId !== row.sessionId) return;
    }
    if (which === 1) side2.places.fresh();
    if (current()) quoteIn(current(), x2);
  }
  const offerBar = el2(
    "div",
    { class: "c-offer-bar", role: "toolbar", "aria-label": t.offer },
    el2("button", { class: "btn btn-sm", type: "button" }, t.quote),
    el2("button", { class: "btn btn-sm", type: "button" }, t.quoteNew)
  );
  const offers = selectOffer({
    bar: offerBar,
    place(node2) {
      const at2 = node2.nodeType === 1 ? node2 : node2.parentElement;
      const box = at2?.closest(".c-turn");
      if (!box) return reading(at2);
      return box.classList.contains("growing") || !side2.transcript.thread.contains(box) ? null : { box, host: side2.transcript.thread.parentNode, view: side2.transcript.thread };
    },
    pick(which, text4, range) {
      const inside = side2.transcript.thread.contains(range.startContainer);
      if (inside) void quote(which, text4, range);
      else openReading((row) => quote(which, text4, null, row));
    }
  });
  function drawQuotes(s) {
    fillBox(quoteBox, s, [s.quotes.map((x2) => [x2.text, x2.cut]), s.full], () => [
      ...s.quotes.map(
        (x2, i) => el2(
          "div",
          { class: "c-quote" },
          el2("span", { class: "c-item-title", title: x2.text }, x2.text.replace(/\s+/g, " ")),
          x2.cut && el2("span", { class: "c-item-side" }, t.quoteCut),
          el2(
            "button",
            {
              class: "c-quote-x",
              type: "button",
              title: fill(t.quoteDrop, { text: x2.text.slice(0, 60) }),
              "aria-label": fill(t.quoteDrop, { text: x2.text.slice(0, 60) }),
              onclick: () => {
                s.quotes = s.quotes.filter((y2) => y2 !== x2);
                s.full = false;
                side2.composer.drawComposer();
                (quoteBox.querySelectorAll(".c-quote-x")[i] ?? side2.composer.input).focus({
                  preventScroll: true
                });
              }
            },
            icon("clear", 12)
          )
        )
      ),
      s.full && el2("p", { class: "c-note", role: "status" }, t.quoteFull)
    ]);
    light(s);
  }
  function light(s) {
    const marks = globalThis.CSS?.highlights;
    if (!marks) return;
    const ranges = (s?.quotes ?? []).flatMap(
      (x2) => x2.range?.startContainer.isConnected && !x2.range.collapsed ? [x2.range] : []
    );
    if (ranges.length) marks.set("sc-quote", new Highlight(...ranges));
    else marks.delete("sc-quote");
  }
  side2.add("item", {
    id: "quotes",
    order: 10,
    limit: MAX_QUOTES,
    placeholder: t.quotePlaceholder,
    fresh: { full: false },
    toAsk: (quotes) => quotes.map((x2) => x2.text),
    fromAsk: (texts) => texts.map((x2) => ({ text: x2, cut: false, range: null })),
    back: (quotes, back) => sideBackIn({ text: "", quotes }, { text: "", quotes: back }).quotes,
    sent: (texts) => texts.map((x2) => el2("div", { class: "c-quoted", title: x2 }, x2))
  });
  side2.add("tray", { id: "quotes", order: 20, node: quoteBox, draw: drawQuotes });
  return { offers, light };
}

// sidechat/registry.js
var PLACES = [
  "item",
  "ask",
  "tray",
  "tool",
  "key",
  "strip",
  "menu",
  "attach",
  "part",
  "row",
  "act",
  "icon",
  "problem",
  "cure",
  "keeper",
  "holder"
];
var MOMENTS = [
  "shown",
  "hidden",
  "opened",
  "loaded",
  "tab",
  "typed",
  "boxed",
  "sent",
  "ended",
  "closed",
  "gone",
  "unsent",
  "refused"
];
function createRegistry() {
  const parts = new Map(PLACES.map((x2) => [x2, []]));
  const heard = new Map(MOMENTS.map((x2) => [x2, []]));
  const known = (map, name) => {
    if (!map.has(name)) throw new Error(`side chat: "${name}" is none of ${[...map.keys()].join(", ")}`);
    return map.get(name);
  };
  const all2 = (place) => known(parts, place);
  const get = (place, id) => all2(place).find((x2) => x2.id === id);
  return {
    add(place, part) {
      if (get(place, part.id)) throw new Error(`side chat: two parts are the ${place} "${part.id}"`);
      all2(place).push(part);
      all2(place).sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
    },
    all: all2,
    get,
    on: (moment, run) => void known(heard, moment).push(run),
    tell(moment, ...about) {
      for (const run of known(heard, moment))
        try {
          run(...about);
        } catch (err) {
          console.error(err);
        }
    }
  };
}

// sidechat/say.js
function createSay(side2) {
  const { el: el2, text: t, familyName } = side2.host;
  const { chats: chats2 } = side2.state;
  const { grow, fillBox } = side2.kit;
  const vendor = el2("p", { class: "c-note c-vendor", hidden: true });
  const vendorBox = el2("div", { class: "c-vendor-box" }, vendor);
  const sayBox = el2("div", { class: "c-say" });
  const blind = (s, a) => a?.images === false && s.files.some(side2.draft.isPicture);
  const goesAlong = (x2) => x2.status === "done" || x2.steps?.length > 0 || x2.status === "stopped" && Boolean(x2.answer?.trim());
  const blindBefore = (s, a) => a?.images === false && (chats2.get(s.id)?.turns ?? []).some((x2) => goesAlong(x2) && x2.files?.some(side2.draft.isPicture));
  function drawSay(s, a) {
    const cannot = blind(s, a) ? fill(t.blindText, { tool: familyName(a.family) }) : "";
    const before = !cannot && blindBefore(s, a) ? fill(t.blindBefore, { tool: familyName(a.family) }) : "";
    s.early = Boolean(s.early && s.draft.trim() && side2.asking.busyHere());
    const { pickSaid: x2 } = s;
    const holds = x2?.now && a?.ref === x2.now.ref && a.model === x2.now.model && a.effort === x2.now.effort;
    const { nameBy, sayEffort } = side2.who;
    const model = holds && nameBy(x2.from.ref, x2.from.model) !== nameBy(a.ref, a.model);
    const effort = holds && sayEffort(x2.from.effort) !== sayEffort(a.effort);
    const other = [model && "model", effort && "effort"].filter(Boolean);
    const said = side2.problems.sayChanges(x2?.from, a, other).map((y2) => `${y2}${t.fullStop.trim()}`);
    const switched = said.join(t.fullStop.slice(1));
    const line = (text4) => text4 && el2("p", { class: "c-note", role: "status" }, text4);
    fillBox(sayBox, s, [s.pickError?.text, switched, cannot, before, s.early], () => [
      s.pickError && el2("p", { class: "c-note warn", role: "alert" }, s.pickError.text),
      line(!s.pickError && switched),
      cannot && el2(
        "div",
        { class: "c-blind", role: "alert" },
        el2("span", null, cannot),
        el2(
          "button",
          {
            class: "btn btn-sm",
            type: "button",
            "aria-haspopup": "dialog",
            onclick: () => side2.who.openWho()
          },
          t.other
        )
      ),
      line(before),
      line(s.early && t.stillBusy)
    ]);
  }
  function drawVendor(s, a) {
    const away = a && a.service !== a.source;
    const warns = away ? fill(a.api ? t.otherApi : t.otherUsed, { tool: familyName(a.family), account: a.label }) : "";
    if (vendorBox._of === s && vendorBox._key === warns) return;
    const moves = vendorBox._of === s;
    vendorBox._of = s;
    vendorBox._key = warns;
    grow(vendorBox, moves, () => {
      vendor.hidden = !away;
      vendor.textContent = warns;
    });
  }
  side2.add("tray", { id: "vendor", order: 40, at: "over", node: vendorBox, draw: drawVendor });
  side2.add("tray", { id: "say", order: 50, at: "over", node: sayBox, draw: drawSay });
  return { blind };
}

// sidechat/sessions.js
function createSessions(side2) {
  const { el: el2, text: t, sessions, sessionsRead, familyBadge: familyBadge2, morph: morph2, openHistory } = side2.host;
  const { chats: chats2, answering, asking, wait, subject, wide, calm: calm2 } = side2.state;
  const rail = el2("nav", { class: "c-rail", "aria-label": t.chooseSession });
  const running = () => sessions().filter((s) => !s.sessionId.startsWith("sleeping:")).toSorted((a, b) => (b.status === "busy") - (a.status === "busy"));
  const about = (row) => [...chats2.values()].flatMap((c) => isRowOf(row, c.session) || row === c.session ? [c.id] : []);
  const mark = (session, busy) => {
    if (about(session).some(asking))
      return el2("span", { class: "c-needs", role: "img", "aria-label": t.needsYou, title: t.needsYou });
    if (about(session).some(answering))
      return el2("span", { class: "c-spin", role: "img", "aria-label": t.answering });
    return busy && el2("span", { class: "status-dot working", role: "img", "aria-label": t.working });
  };
  const news = (session) => about(session).some((id) => asking(id) || wait.has(id) && !answering(id));
  const titleOf = (session, title) => el2(
    "span",
    { class: `c-item-title${news(session) ? " c-news" : ""}`, title: news(session) ? t.unread : null },
    title
  );
  function sessionRow(r) {
    const on2 = Boolean(subject()) && isRowOf(r, subject().session);
    const busy = r.status === "busy";
    return el2(
      "button",
      {
        class: `c-item${on2 ? " on" : ""}`,
        key: `${r.seenRef} ${r.sessionId}`,
        type: "button",
        title: r.title,
        "aria-current": on2 ? "true" : null,
        onclick: () => void side2.places.askAbout(r)
      },
      familyBadge2(r.family, r.account),
      titleOf(r, r.title || r.label),
      mark(r, busy),
      el2("span", { class: "c-item-side" }, r.account)
    );
  }
  const endedRow = (s) => el2(
    "button",
    {
      class: `c-item${side2.now.at === keyOf(s) ? " on" : ""}`,
      key: keyOf(s),
      type: "button",
      title: s.title,
      onclick: () => void side2.places.openSubject(s)
    },
    familyBadge2(s.family, s.account),
    titleOf(s, s.title),
    mark(s, false),
    el2("span", { class: "c-item-side" }, s.accountLabel)
  );
  const sessionLists = () => {
    const now = running();
    const past = side2.places.ended();
    return [
      ...now.length ? [el2("div", { class: "c-list-h", key: "running" }, t.running), ...now.map(sessionRow)] : [],
      ...past.length ? [el2("div", { class: "c-list-h", key: "ended" }, t.ended), ...past.map(endedRow)] : []
    ];
  };
  const chooser = () => {
    const lists = sessionLists();
    if (lists.length) return lists;
    return [
      el2("div", { class: "c-list-h", key: "none" }, t.noSessionTitle),
      el2("button", { class: "c-item", key: "history", type: "button", onclick: openHistory }, t.openHistory)
    ];
  };
  async function openSubjects() {
    if (wide()) return;
    const was = side2.now.open;
    await side2.sync.readEnded();
    if (!side2.now.shown || wide() || side2.now.open !== was) return;
    side2.menus.openPop("subjects", chooser(), t.chooseSession);
  }
  function drawRail() {
    const waits = Boolean(subject()) && !sessionsRead();
    const waited = rail.firstElementChild?.matches(".c-rail-wait");
    const rows = waits ? el2("div", { class: "c-rail-wait", key: "wait" }) : sessionLists();
    morph2(rail, el2("nav", { class: "c-rail" }, wide() ? rows : null));
    if (waited && !waits && !calm2())
      for (const x2 of rail.children)
        x2.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: "ease-out" });
    rail.setAttribute("aria-label", t.chooseSession);
  }
  return { drawRail, rail, openSubjects, running, sessionRow, endedRow, chooser };
}

// sidechat/shell.js
function createShell(side2) {
  const { el: el2, text: t } = side2.host;
  const { subject } = side2.state;
  const { icon, live } = side2.kit;
  const foot = el2("div", { class: "c-foot" }, side2.composer.node);
  const main = el2(
    "div",
    { class: "c-main" },
    side2.tabs.bar,
    side2.tabs.offerBox,
    side2.tabs.strip,
    el2("div", { class: "c-stage" }, side2.transcript.thread, side2.transcript.newest),
    foot
  );
  const dropBox = el2(
    "div",
    { class: "c-drop", "aria-hidden": "true" },
    el2("span", null, icon("image", 16), t.dropHere)
  );
  const node2 = el2(
    "section",
    { class: "sb-side", hidden: true, "aria-label": t.tab },
    side2.sessions.rail,
    main,
    dropBox,
    live
  );
  function takeFont() {
    const font = getComputedStyle(document.documentElement).getPropertyValue("--orca-font-sans").trim();
    node2.style.setProperty("--c-font", !font || /^["']?Geist\b/.test(font) ? "" : font);
  }
  function draw() {
    side2.draft.tellBoxed();
    if (!side2.now.shown) return;
    takeFont();
    const sub = subject();
    node2.classList.toggle("bare", !sub || Boolean(side2.now.trouble));
    side2.tabs.drawBar();
    side2.tabs.drawOffer();
    side2.tabs.drawStrip();
    side2.sessions.drawRail();
    side2.transcript.drawThread();
    side2.composer.drawComposer();
  }
  function wire() {
    for (const type of ["keydown", "keyup"])
      document.addEventListener(type, (ev) => ev.key === "Tab" && node2.classList.add("by-keys"), true);
    document.addEventListener("pointerdown", () => node2.classList.remove("by-keys"), true);
  }
  return { node: node2, draw, foot, main, wire };
}

// sidechat/state.js
var MAX_KEPT_SESSIONS = 40;
var RAIL_PX = 840;
function createState(side2) {
  const { kept, keep, badge, request } = side2.host;
  const chats2 = /* @__PURE__ */ new Map();
  const slots = /* @__PURE__ */ new Map();
  const subjects = /* @__PURE__ */ new Map();
  const answerers = /* @__PURE__ */ new Map();
  const whosKey = (x2) => `${x2.account} ${x2.sessionId}`;
  const models = /* @__PURE__ */ new Map();
  const removed = /* @__PURE__ */ new Set();
  const wait = new Set(kept().wait);
  const picks = /* @__PURE__ */ new Map();
  const thumbs = /* @__PURE__ */ new Map();
  const subject = () => subjects.get(side2.now.at);
  const slotOf = (id) => {
    if (!slots.has(id))
      slots.set(id, {
        id,
        uid: `s${++side2.now.seq}`,
        draft: "",
        ...side2.draft.itemsOf(),
        stick: true,
        turns: /* @__PURE__ */ new Map()
      });
    return slots.get(id);
  };
  const current = () => subject() ? slotOf(subject().on) : null;
  const lastTurn = (id) => chats2.get(id)?.turns?.at(-1);
  const answering = (id) => {
    const chat = chats2.get(id);
    return (chat?.stale ? chat.status : lastTurn(id)?.status ?? chat?.status) === "answering";
  };
  const over = /* @__PURE__ */ new Set();
  const asking = (id) => {
    if (!answering(id)) return null;
    const chat = chats2.get(id);
    const want = !chat.stale && lastTurn(id)?.ask || chat.asking;
    return want && !over.has(want.id) ? want : null;
  };
  const seen = (id) => side2.now.shown && document.visibilityState !== "hidden" && subject()?.on === id;
  const calm2 = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wide = () => side2.shell.node.clientWidth >= RAIL_PX;
  function remember() {
    const tabs = { ...kept().tabs };
    for (const [key, s] of [...subjects].sort(([a], [b]) => (a === side2.now.at) - (b === side2.now.at))) {
      delete tabs[key];
      tabs[key] = { tabs: s.tabs.filter((id) => !isDraft(id)), on: isDraft(s.on) ? "" : s.on };
    }
    for (const [key, s] of Object.entries(tabs))
      if (removed.has(s.on) || s.tabs.some((id) => removed.has(id)))
        tabs[key] = { tabs: s.tabs.filter((id) => !removed.has(id)), on: removed.has(s.on) ? "" : s.on };
    keep({
      tabs: Object.fromEntries(Object.entries(tabs).slice(-MAX_KEPT_SESSIONS)),
      wait: [...wait],
      more: kept().more
    });
  }
  const saved = (name) => kept().more?.[name];
  const save = (name, value) => keep({ ...kept(), more: { ...kept().more, [name]: value } });
  function tellBadge() {
    const busy = [...chats2.keys()].some(answering);
    const waits = [...chats2.keys()].some(asking);
    const fresh = waits || [...wait].some((id) => chats2.has(id) && !answering(id));
    badge(side2.now.shown ? {} : { busy, waits, fresh });
    if (side2.now.shown) {
      side2.tabs.drawBar();
      if (wide()) side2.sessions.drawRail();
    }
  }
  function look2(id) {
    if (!wait.has(id) || answering(id) || !seen(id)) return;
    wait.delete(id);
    remember();
    tellBadge();
  }
  const ask = async (method, params, timeoutMs) => {
    const got = await request(`sidechat.${method}`, params, timeoutMs).catch(() => null);
    return got ?? { ok: false, code: "lost", error: "" };
  };
  const ahead = /* @__PURE__ */ new Map();
  const taken = (name) => {
    const got = ahead.get(name);
    ahead.delete(name);
    return got;
  };
  return {
    ahead,
    taken,
    calm: calm2,
    subject,
    wait,
    chats: chats2,
    answering,
    asking,
    over,
    slotOf,
    wide,
    current,
    look: look2,
    ask,
    lastTurn,
    answerers,
    whosKey,
    thumbs,
    slots,
    subjects,
    picks,
    removed,
    remember,
    tellBadge,
    models,
    seen,
    saved,
    save
  };
}

// sidechat/sync.js
var SLOW_MS = 15e3;
var POLL_MS = 1e3;
var GAP_MS = 350;
var MAX_READS = 5;
var BEHIND_READS = 5;
var QUIET_MS = 2e4;
function createSync(side2) {
  const { text: t } = side2.host;
  const {
    lastTurn,
    chats: chats2,
    subject,
    slotOf,
    slots,
    wait,
    seen,
    look: look2,
    tellBadge,
    current,
    ask,
    answering,
    removed,
    over,
    taken
  } = side2.state;
  const { live } = side2.kit;
  const early = /* @__PURE__ */ new Map();
  const owed = /* @__PURE__ */ new Set();
  const gaps = /* @__PURE__ */ new Map();
  const places = /* @__PURE__ */ new Map();
  const placeOf = (chat, turn) => {
    const held2 = places.get(chat);
    return held2?.turn === turn ? held2 : { turn, n: 0, whole: true };
  };
  function putStage(turn, stage, newer = false) {
    if (turn.answer) turn.stage = void 0;
    else if (stage && (newer || !turn.stage)) turn.stage = stage;
  }
  function put(turn, ev, late = false) {
    const place = placeOf(ev.chat, turn.id);
    const whole = place.whole && ev.n === place.n + 1;
    if (ev.type === "step" || ev.type === "ask") {
      if (ev.type === "step") Object.assign(turn, withStep(turn, ev, late));
      else {
        if (turn.ask && turn.ask.id !== ev.ask?.id) over.add(turn.ask.id);
        turn.ask = ev.ask ?? void 0;
        putWait(turn, turn.ask);
      }
      if (ev.n !== void 0) places.set(ev.chat, { turn: turn.id, n: ev.n, whole });
      return true;
    }
    if (ev.end && !whole) return false;
    const { answer, missed } = applySideProgress(turn.answer ?? "", ev.at, ev.text);
    if (missed || ev.end && ev.end.length !== answer.length) return false;
    turn.answer = answer;
    putStage(turn, ev.stage, true);
    places.set(ev.chat, { turn: turn.id, n: ev.n, whole });
    if (ev.end) {
      Object.assign(turn, { waitedMs: void 0, waitsAt: void 0 }, ev.end, { answer });
      delete turn.ask;
    }
    return true;
  }
  function told() {
    tellBadge();
    if (!side2.now.shown) return;
    side2.tabs.drawStrip();
    side2.transcript.drawThread();
    if (side2.now.open?.kind === "chats") side2.history.redrawChats();
    if (side2.now.open?.kind === "subjects") side2.menus.redraw(side2.sessions.chooser());
  }
  function progress(ev) {
    if (ev.type === "ask" && chats2.has(ev.chat)) {
      chats2.get(ev.chat).asking = ev.ask;
      if (ev.ask && side2.now.shown) live.textContent = `${t.needsYou}: ${side2.tabs.nameOf(ev.chat)}`;
    }
    takePiece(ev);
    if (ev.type === "ask") told();
  }
  function takePiece(ev) {
    const turn = lastTurn(ev.chat);
    if (turn?.id !== ev.turn || early.has(ev.chat) || !put(turn, ev)) {
      if (!early.has(ev.chat)) early.set(ev.chat, []);
      early.get(ev.chat).push(ev);
      const chat = chats2.get(ev.chat);
      if (chat?.turns && !loads.has(ev.chat)) catchUp(ev.chat);
      else if (chat && ev.end && !loads.has(ev.chat)) {
        chat.status = ev.end.status;
        finished(ev.chat);
      }
      return;
    }
    if (ev.end) finished(ev.chat);
    else if (subject()?.on === ev.chat) side2.transcript.drawSoon();
  }
  const misses = /* @__PURE__ */ new Map();
  function catchUp(id, failed = false) {
    if (gaps.has(id)) return;
    const n = (misses.get(id) ?? 0) + (failed ? 1 : 1 / BEHIND_READS);
    if (n > MAX_READS) {
      slotOf(id).gap = true;
      side2.shell.draw();
      return;
    }
    misses.set(id, n);
    gaps.set(
      id,
      setTimeout(
        async () => {
          gaps.delete(id);
          if (chats2.has(id)) await load2(id);
        },
        failed ? GAP_MS * 2 ** Math.floor(n) : GAP_MS
      )
    );
  }
  function finished(id) {
    const chat = chats2.get(id);
    chat.status = lastTurn(id)?.status ?? chat.status;
    early.delete(id);
    owed.delete(id);
    places.delete(id);
    const s = slots.get(id);
    if (s) {
      s.stopping = s.stopFailed = "";
      s.gap = false;
    }
    misses.delete(id);
    if (chat.status === "stopped") wait.delete(id);
    chat.asking = null;
    if (seen(id)) live.textContent = chat.status === "done" ? t.unread : "";
    if (chat.status === "failed") void side2.answerer.readAnswerers(chat.session);
    look2(id);
    tellBadge();
    side2.shell.draw();
    side2.tell("ended", chat, lastTurn(id));
  }
  const loads = /* @__PURE__ */ new Map();
  const heldIds = (id) => new Set(chats2.get(id)?.turns?.map((x2) => x2.id));
  function load2(id) {
    if (!loads.has(id)) {
      const known = chats2.get(id)?.questions;
      loads.set(
        id,
        read2(id).finally(() => loads.delete(id)).then(() => {
          const now = chats2.get(id);
          return now && now.questions !== known && now.questions > countOf(now) ? load2(id) : void 0;
        })
      );
    }
    return loads.get(id);
  }
  const writing = () => {
    const s = current();
    return Boolean(s && (s.draft.trim() || side2.draft.hasItems(s) || s.sending));
  };
  async function read2(id) {
    const before = heldIds(id);
    const ahead = taken(`show ${id}`);
    let got = await (ahead ?? ask("show", { chat: id }));
    if (ahead && got.ok && behind(got.chat, chats2.get(id))) got = await ask("show", { chat: id });
    const was = chats2.get(id);
    if (!was) return;
    const s = slotOf(id);
    if (!got.ok) {
      if (got.code === "no-chat") side2.places.gone(id);
      else if (FIX[got.code] && !writing()) side2.now.trouble = got.code;
      else {
        if (!was.turns?.some((x2) => !before.has(x2.id)))
          s.unread = { code: got.code, message: got.error, command: got.command };
        if (owed.has(id) || was.turns && answering(id)) catchUp(id, true);
      }
      side2.shell.draw();
      return;
    }
    took(id, got.chat, got.events, before, got);
  }
  function took(id, now, events, before, got) {
    const was = chats2.get(id);
    const s = slotOf(id);
    const chat = { ...was, ...now, stale: false, turns: joinTurns(was.turns, now.turns, before) };
    Object.assign(chat, keptNewer(was, now));
    chat.omitted = now.omitted;
    const last = chat.turns.at(-1);
    if (last?.status === "answering" && !was.turns?.includes(last))
      places.set(id, { ...placeOf(id, last.id), whole: false });
    if (last?.status === "answering") {
      const read3 = now.turns?.at(-1);
      const old = was.turns?.find((x2) => x2.id === last.id);
      const held2 = old?.ask;
      const asks = [read3?.id === last.id && read3.ask, events !== false && held2];
      last.ask = asks.find((x2) => x2 && !over.has(x2.id));
      const waited = (read3?.id === last.id ? read3.waitedMs : void 0) ?? waitedOf(old ?? last);
      Object.assign(last, { waitedMs: waited, waitsAt: last.ask ? performance.now() : void 0 });
    } else if (last) delete last.ask;
    chat.asking = last?.ask;
    chat.status = last?.status;
    chats2.set(id, chat);
    s.events = events;
    s.unread = null;
    s.gap = false;
    if (got) {
      side2.draft.tellBoxed();
      side2.tell("loaded", s, got);
      side2.draft.known(s);
    }
    const pieces = early.get(id);
    early.delete(id);
    if (last?.status === "answering" && pieces) {
      const from = pieces.findIndex((ev) => ev.turn === last.id && !put(last, ev, true));
      if (from >= 0) early.set(id, pieces.slice(from));
      chat.status = last.status;
    }
    if (chat.status !== "answering") owed.delete(id);
    if (early.has(id) || owed.has(id)) catchUp(id);
    else misses.delete(id);
    if (was.status === "answering" && chat.status !== "answering") finished(id);
    tellBadge();
    side2.shell.draw();
  }
  function watch(s) {
    clearTimeout(side2.now.timer);
    side2.now.timer = null;
    const turn = lastTurn(s.id);
    if (turn?.status !== "answering" || s.gap || !side2.now.shown || document.visibilityState === "hidden")
      return;
    if (s.events === false) {
      side2.now.timer = setTimeout(() => void load2(s.id), POLL_MS);
      return;
    }
    const left = Date.parse(turn.askedAt) + SLOW_MS - Date.now();
    if (!turn.answer && left > 0 && left < QUIET_MS)
      side2.now.timer = setTimeout(side2.transcript.drawThread, left + 20);
    else side2.now.timer = setTimeout(() => void load2(s.id), QUIET_MS);
  }
  const countOf = (chat) => (chat?.turns?.length ?? 0) + (chat?.omitted ?? 0);
  const behind = (read3, line) => {
    const [count, running] = [countOf(read3), read3.turns?.at(-1)?.status === "answering"];
    return count < line?.questions || count === line?.questions && running && line.status !== "answering";
  };
  function takeList(list2) {
    for (const c of list2) {
      if (removed.has(c.id)) continue;
      const was = chats2.get(c.id);
      const held2 = was?.turns;
      const count = countOf(was);
      const status = held2?.at(-1)?.status;
      const older = count > c.questions || status !== "answering" && c.status === "answering";
      if (held2 && older && count >= c.questions) {
        Object.assign(was, keptNewer(was, c));
        continue;
      }
      const stale = Boolean(held2) && (count !== c.questions || status !== c.status);
      chats2.set(c.id, { ...was, asking: null, ...c, stale, ...keptNewer(was, c) });
    }
  }
  async function readEnded() {
    const got = await (taken("list") ?? ask("list", {}));
    if (!got.ok) return got;
    takeList(got.chats);
    tellBadge();
    return got;
  }
  return {
    misses,
    load: load2,
    watch,
    takeList,
    owed,
    readEnded,
    countOf,
    early,
    catchUp,
    heldIds,
    took,
    places,
    writing,
    progress,
    putStage,
    told
  };
}

// sidechat/tabs.js
var EDGE_PX = 18;
var FADE_PX2 = 36;
var FOLLOW_MS = 3e3;
function createTabs(side2) {
  const { el: el2, sessions, sessionsRead, text: t, morph: morph2, familyBadge: familyBadge2 } = side2.host;
  const { subject, wait, chats: chats2, answering, asking, slotOf, calm: calm2, wide } = side2.state;
  const { icon, iconButton } = side2.kit;
  const bar = el2("div", { class: "c-bar" });
  const strip = el2("div", { class: "c-strip" });
  const offerBox = el2("div", { class: "k-fold" });
  const rowOf = (s) => sessions().find((r) => isRowOf(r, s));
  const stateOf = (s) => {
    const row = rowOf(s);
    if (!row) return { word: sessionsRead(true) ? t.endedWord : "", tone: "" };
    if (row.status === "busy") return { word: t.working, tone: "working" };
    if (row.status === "needs-you") return { word: t.needsYou, tone: "warn" };
    return { word: "", tone: "" };
  };
  let drawn = "";
  let unsaid = false;
  function drawBar() {
    const s = subject()?.session;
    const state2 = s && stateOf(s);
    if (s && drawn !== side2.now.at) unsaid = !sessionsRead(true);
    drawn = side2.now.at;
    morph2(
      bar,
      el2(
        "div",
        { class: "c-bar" },
        s && el2(
          "button",
          {
            class: "c-subject",
            key: side2.now.at,
            type: "button",
            title: `${s.title}
${t.chooseSession}`,
            "aria-haspopup": "dialog",
            "aria-expanded": String(side2.now.open?.kind === "subjects"),
            onclick: () => side2.menus.togglePop("subjects", side2.sessions.openSubjects)
          },
          familyBadge2(s.family, s.account),
          el2("span", { class: "c-subject-title" }, s.title),
          el2("span", { class: "c-subject-acct" }, s.accountLabel),
          (state2.word || unsaid) && el2(
            "span",
            {
              class: `c-state ${state2.tone}${unsaid ? " kept" : ""}${state2.word ? "" : " none"}`,
              title: state2.word || null
            },
            state2.tone && el2("span", { class: `status-dot ${state2.tone}` }),
            el2("span", { class: "c-state-word" }, state2.word)
          ),
          elsewhere() && (elsewhere() === "needs" ? el2("span", { class: "c-needs", role: "img", "aria-label": t.needsYou, title: t.needsYou }) : el2("span", { class: "c-fresh", role: "img", "aria-label": t.unread, title: t.unread })),
          el2("span", { class: "c-chev", "aria-hidden": "true" }, icon("chevDown", 12))
        )
      )
    );
  }
  const elsewhere = () => {
    const away = [...chats2.values()].filter((c) => keyOf(c.session) !== side2.now.at).map((c) => c.id);
    if (away.some(asking)) return "needs";
    return away.some((id) => wait.has(id) && !answering(id)) ? "fresh" : "";
  };
  function drawOffer() {
    const { offer, trouble } = side2.now;
    const next = offer && !trouble && (subject() || !offer.unsure) ? offer : null;
    offerBox.classList.toggle("open", Boolean(next));
    offerBox.inert = !next;
    if (!next) return;
    const said = next.unsure ? fill(t.frontUnsure, { title: subject().session.title }) : fill(t.frontNow, { title: next.title });
    morph2(
      offerBox,
      el2(
        "div",
        { class: "k-fold open" },
        el2(
          "div",
          { class: "k-fold-in" },
          el2(
            "div",
            { class: "c-offer" },
            el2("span", { class: "c-offer-text", title: next.unsure ? said : next.title }, said),
            next.unsure ? !wide() && el2(
              "button",
              {
                class: "btn btn-sm",
                type: "button",
                key: "pick",
                "aria-haspopup": "dialog",
                onclick: () => side2.menus.togglePop("subjects", side2.sessions.openSubjects)
              },
              t.frontPick
            ) : el2(
              "button",
              {
                class: "btn btn-sm",
                type: "button",
                key: keyOf(next),
                onclick: () => void side2.places.openSubject(next)
              },
              t.frontGo
            )
          )
        )
      )
    );
  }
  const nameOf = (id) => isDraft(id) ? draftName(slotOf(id)) || t.newTab : chats2.get(id)?.title || t.newTab;
  const draftName = (s) => s.sending?.question.trim() || s.error?.question?.trim() || s.id !== subject()?.on && s.draft.trim().slice(0, 60);
  function drawStrip() {
    const sub = subject();
    const tab = (id) => {
      const s = slotOf(id);
      const busy = s.sending || answering(id);
      const fresh = !busy && wait.has(id) && sub.on !== id;
      const needs = Boolean(asking(id));
      const state2 = needs ? t.needsYou : busy ? t.answering : fresh ? t.unread : "";
      const alone = sub.tabs.length === 1 && isDraft(id);
      return el2(
        "div",
        { class: `c-tab${sub.on === id ? " on" : ""}${alone ? " alone" : ""}`, key: s.uid },
        el2(
          "button",
          {
            class: "c-tab-go",
            type: "button",
            role: "tab",
            "aria-selected": String(sub.on === id),
            title: nameOf(id),
            "aria-label": [nameOf(id), state2].filter(Boolean).join(", "),
            onclick: () => side2.places.pick(id),
            onauxclick: (ev) => ev.button === 1 && side2.places.close(id)
          },
          nameOf(id)
        ),
        el2(
          "span",
          { class: "c-tab-end" },
          state2 && el2("span", { class: needs ? "c-needs" : busy ? "c-spin" : "c-fresh", "aria-hidden": "true" }),
          el2(
            "button",
            {
              class: "c-tab-x",
              type: "button",
              title: sub.on === id ? `${t.closeTab} (${CLOSE_KEY.says})` : t.closeTab,
              "aria-label": `${t.closeTab}: ${nameOf(id)}`,
              "aria-keyshortcuts": sub.on === id ? CLOSE_KEY.aria : null,
              onclick: () => side2.places.close(id)
            },
            icon("clear", 12)
          )
        )
      );
    };
    morph2(
      strip,
      el2(
        "div",
        { class: "c-strip" },
        sub && el2("div", { class: "c-tabs", role: "tablist" }, sub.tabs.map(tab)),
        sub && iconButton("plus", t.newChat, () => side2.places.fresh(), { key: "new" }),
        sub && el2("span", { class: "c-gap" }),
        sub && side2.all("strip").map((x2) => x2.draw(sub)),
        sub && iconButton("clock", t.allChats, () => side2.menus.togglePop("chats", side2.history.openChats), {
          key: "all",
          "data-all": "",
          "aria-haspopup": "dialog",
          "aria-expanded": String(side2.now.open?.kind === "chats")
        })
      )
    );
    strip.querySelector("[data-all]")?.append(count);
    const on2 = strip.querySelector(".c-tab.on");
    const name = on2 && `${on2._key} ${nameOf(sub.on)}`;
    if (name !== strip._tab) {
      strip._tab = name;
      if (on2) follow();
    }
    drawEdges();
  }
  const tabsBox = () => strip.querySelector(".c-tabs");
  const count = el2("span", { class: "c-count", "aria-hidden": "true", hidden: true });
  function drawEdges() {
    const box = tabsBox();
    if (!box) return;
    const on2 = box.querySelector(".c-tab.on");
    const before = on2 ? on2.offsetLeft - box.scrollLeft : EDGE_PX;
    const after = on2 ? box.clientWidth - before - on2.offsetWidth : EDGE_PX;
    const room = (px) => `${px < 0 ? EDGE_PX : Math.min(px, FADE_PX2)}px`;
    box.style.setProperty("--c-left", room(before));
    box.style.setProperty("--c-right", room(after));
    box.classList.toggle("more-left", box.scrollLeft > 1);
    box.classList.toggle("more-right", box.scrollWidth - box.clientWidth - box.scrollLeft > 1);
    const n = box.scrollWidth - box.clientWidth > 1 && side2.places.chatsOf(side2.now.at).length || "";
    const other = count.textContent !== String(n);
    if (other) count.textContent = n;
    count.hidden = !n;
    count.classList.toggle("needs", Boolean(subject()?.tabs.some((id) => asking(id))));
    if (other) follow();
  }
  let followUntil = 0;
  function follow(atOnce = calm2()) {
    const going = followUntil > performance.now();
    if (!atOnce) followUntil = performance.now() + MOVE_MS + 40;
    if (going) return;
    const from = tabsBox()?.scrollLeft ?? 0;
    const start2 = performance.now();
    const step = () => {
      const box = tabsBox();
      const on2 = box?.querySelector(".c-tab.on");
      if (!on2) return;
      const right = on2.nextElementSibling ? EDGE_PX : 0;
      const least = on2.offsetLeft + on2.offsetWidth + right - box.clientWidth;
      const left = Math.max(0, Math.min(EDGE_PX, box.clientWidth - on2.offsetWidth - right));
      const to = Math.max(0, Math.min(Math.max(box.scrollLeft, least), on2.offsetLeft - left));
      const k2 = atOnce ? 1 : Math.min(1, (performance.now() - start2) / MOVE_MS);
      const grows = [...box.children].some((x2) => x2.getAnimations().length > 0);
      box.scrollLeft = grows ? to : from + (to - from) * (1 - (1 - k2) ** 3);
      drawEdges();
      const more = performance.now() < followUntil || grows && performance.now() - start2 < FOLLOW_MS;
      if (more && !atOnce) requestAnimationFrame(step);
      else {
        box.scrollLeft = to;
        drawEdges();
      }
    };
    step();
  }
  side2.add("menu", { id: "subjects" });
  side2.add("menu", { id: "chats", under: () => strip });
  function wire() {
    strip.addEventListener("scroll", drawEdges, { capture: true, passive: true });
  }
  return { drawBar, bar, offerBox, strip, drawOffer, drawStrip, nameOf, stateOf, rowOf, follow, wire };
}

// sidechat/transcript.js
var SLOW_TOOLS = ["grok", "agy"];
var NEAR_PX = 4;
var FAR_PX = 48;
var MINUTE = 60;
var STAGES = ["sending", "starting", "waiting", "thinking"];
var STAGE_MS = 400;
var toGo = (x2) => x2.scrollHeight - x2.clientHeight - x2.scrollTop;
function createTranscript(side2) {
  const { el: el2, text: t, familyName, morph: morph2, familyBadge: familyBadge2, openHistory, copyText, sessionsRead } = side2.host;
  const { subject, current, chats: chats2, calm: calm2, look: look2, ask, over } = side2.state;
  const { icon, iconAct, copyShown, actions: actions2, textButton, commandBox, grow } = side2.kit;
  const thread = el2("div", { class: "c-thread", role: "log", tabindex: "-1", "aria-live": "off" });
  const newest = el2(
    "button",
    {
      class: "c-newest",
      type: "button",
      tabindex: "-1",
      title: t.newest,
      "aria-label": t.newest,
      // WHY: a press here must not take the focus from the question being typed.
      onmousedown: (ev) => ev.preventDefault(),
      onclick: () => toEnd(true)
    },
    icon("down", 16)
  );
  const lookView = el2(
    "div",
    { class: "c-empty c-load", role: "status" },
    el2("span", { class: "c-spin", "aria-hidden": "true" }),
    el2("p", { class: "state-desc" }, t.looking)
  );
  const place = t === SIDE_TEXT.zh ? "zh-CN" : [];
  const timeAs = (more) => new Intl.DateTimeFormat(place, { hour: "numeric", minute: "2-digit", ...more });
  const timeToday = timeAs();
  const timeOfDay = timeAs({ month: "short", day: "numeric" });
  const timeOfYear = timeAs({ year: "numeric", month: "short", day: "numeric" });
  const timeWhole = new Intl.DateTimeFormat(place, { dateStyle: "full", timeStyle: "long" });
  function timeOf(at2) {
    const when = new Date(at2 || Number.NaN);
    if (Number.isNaN(when.getTime())) return null;
    const now = /* @__PURE__ */ new Date();
    const before = new Date(now);
    before.setDate(now.getDate() - 1);
    const is = (day) => when.toDateString() === day.toDateString();
    const short = is(now) ? timeToday.format(when) : is(before) ? fill(t.yesterday, { time: timeToday.format(when) }) : (when.getFullYear() === now.getFullYear() ? timeOfDay : timeOfYear).format(when);
    const whole = timeWhole.format(when);
    return el2(
      "time",
      { class: "c-time", key: "time", datetime: when.toISOString(), title: whole, "aria-label": whole },
      short
    );
  }
  function lasted(ms) {
    const all2 = Math.max(0, Math.floor(ms / 1e3));
    const [s, m, h2] = [all2 % MINUTE, Math.floor(all2 / MINUTE) % MINUTE, Math.floor(all2 / MINUTE ** 2)];
    return fill(h2 ? t.lastedHours : m ? t.lastedMinutes : t.lastedSeconds, { s, m, h: h2 });
  }
  function turnView() {
    const q2 = el2("div", { class: "c-q" });
    const by = el2("div", { class: "c-by" });
    const said = el2("span");
    const line = el2("div", { class: "c-line" }, icon("terminal", 14), said);
    const copy = iconAct("copy", t.copyQuestion, () => copyShown(copy, v2.question));
    const asked = el2("div", { class: "c-q-acts" }, copy);
    const answer = el2("div", {
      class: "msg assistant c-a",
      onanimationend: (ev) => ev.target.classList.remove(...COMES)
    });
    const tail = el2("div", { class: "c-tail" });
    const parts = side2.all("part").map((x2) => ({ ...x2, made: x2.make() }));
    const at2 = (where) => parts.filter((x2) => x2.at === where).map((x2) => x2.made.node);
    const v2 = {
      node: el2(
        "div",
        { class: "c-turn" },
        q2,
        asked,
        el2("div", { class: "c-reply" }, by, line, at2("before"), answer, at2("after"), tail)
      ),
      parts,
      q: q2,
      asked,
      by,
      line,
      said,
      answer,
      tail,
      blocks: [],
      shown: 0,
      length: 0,
      arrivals: [],
      drawn: []
    };
    return v2;
  }
  const familyOf = (turn) => side2.answerer.accountOf(turn.account)?.family ?? turn.account?.split(":")[0];
  const stageOf = (turn) => turn.sending ? "sending" : STAGES.includes(turn.stage) ? turn.stage : "waiting";
  function sayStage(turn, stage) {
    const tool = familyName(familyOf(turn));
    const [known, any] = {
      sending: [t.sendingTo, t.sendingNow],
      starting: [t.startingTool, t.startingNow],
      waiting: [t.waitingFor, t.waitingNow],
      thinking: [t.thinkingNow, t.thinkingNow]
    }[stage];
    return tool ? fill(known, { tool }) : any;
  }
  function stageWord(v2, turn) {
    const next = stageOf(turn);
    const now = performance.now();
    const left = v2.stage && turn.stage ? v2.stageAt + STAGE_MS - now : 0;
    if (next !== v2.stage && left > 0)
      v2.hold ??= setTimeout(() => {
        v2.hold = null;
        v2.again?.();
      }, left);
    else if (next !== v2.stage) Object.assign(v2, { stage: next, stageAt: now });
    return sayStage(turn, v2.stage);
  }
  function lineOf(s, v2, turn, phase, want) {
    if (turn.steps?.length) return [];
    if (want) return [t.needsYou];
    const tool = (turn.excerpt?.running ?? []).join(", ");
    if (phase === "reading")
      return [
        side2.asking.stoppingNow(s) ? t.stopping : stageWord(v2, turn),
        tool && fill(t.runningTool, { tool })
      ];
    if (phase === "slow") {
      if (side2.asking.stoppingNow(s)) return [t.stopping];
      const family = familyOf(turn);
      return [SLOW_TOOLS.includes(family) ? fill(t.slowTool, { tool: familyName(family) }) : t.slow];
    }
    return [tool && fill(phase === "streaming" ? t.runningTool : t.ranTool, { tool })];
  }
  const workedMs = (v2, turn) => Math.max(0, performance.now() - v2.from - waitedOf(turn));
  function tookOf(v2, turn, growing2) {
    if (growing2) return turn.sending ? "" : fill(t.workingFor, { time: lasted(workedMs(v2, turn)) });
    if (!(turn.totalMs > 0)) return "";
    const said = { stopped: t.stoppedAfter, failed: t.failedAfter }[turn.status] ?? t.workedFor;
    return fill(said, { time: lasted(Math.max(1e3, turn.totalMs - (turn.waitedMs ?? 0))) });
  }
  let ticking = null;
  function tick(s) {
    clearTimeout(ticking);
    const v2 = [...s.turns.values()].find((x2) => x2.again);
    if (!v2 || !side2.now.shown || side2.now.inView !== s) return;
    ticking = setTimeout(
      () => {
        v2.again?.();
        tick(s);
      },
      v2.waits ? 1e3 : 1e3 - v2.worked() % 1e3
    );
  }
  function putTurn(s, v2, turn, isLast) {
    const now = turn.sending ? "reading" : sidePhase(turn, Date.now());
    side2.answer.takeAnswer(v2, turn.answer ?? "", now === "streaming", side2.now.inView !== s);
    const phase = v2.shown < v2.source.length ? "streaming" : now;
    const growing2 = phase === "reading" || phase === "slow" || phase === "streaming";
    const want = turn.status === "answering" && turn.ask && !over.has(turn.ask.id) ? turn.ask : null;
    const asks = side2.draft.askKey(turn);
    if (v2.asks !== asks) {
      v2.asks = asks;
      const items = side2.all("item").flatMap((k2) => turn[k2.id]?.length ? k2.sent(turn[k2.id], s) : []);
      v2.q.replaceChildren(...items, turn.question.trim());
    }
    v2.question = turn.question;
    const at2 = `${turn.askedAt} ${(/* @__PURE__ */ new Date()).toDateString()}`;
    if (v2.at !== at2) {
      v2.at = at2;
      v2.asked.querySelector("time")?.remove();
      v2.asked.append(...[timeOf(turn.askedAt)].filter(Boolean));
    }
    const since = Math.min(v2.since ?? Number.POSITIVE_INFINITY, Date.parse(turn.askedAt) || Date.now());
    if (v2.since !== since) v2.from = performance.now() - Math.max(0, Date.now() - since);
    v2.since = since;
    putWait(turn, want);
    v2.waits = Boolean(want);
    v2.worked = () => workedMs(v2, turn);
    v2.node.classList.toggle("growing", growing2);
    const from = side2.answerer.accountOf(turn.account);
    morph2(
      v2.by,
      el2(
        "div",
        { class: "c-by" },
        turn.account && familyBadge2(from?.family ?? turn.account.split(":")[0], turn.account),
        el2("span", { class: "c-by-name" }, turn.accountLabel ?? ""),
        el2(
          "span",
          { class: "c-by-model", title: turn.model || null },
          side2.who.nameBy(turn.account, turn.model)
        ),
        el2("span", { class: "c-by-time" }, tookOf(v2, turn, growing2))
      )
    );
    const putLine = () => {
      const parts = lineOf(s, v2, turn, phase, want).filter(Boolean);
      const line = parts.join(" · ");
      v2.line.hidden = !line;
      if (v2.said.textContent === line) return;
      const [word, ...more] = parts;
      const rest = more.flatMap((x2) => [" · ", el2("span", { class: "c-part" }, x2)]);
      if (phase !== "reading" || want) return v2.said.replaceChildren(...parts.slice(0, 1), ...rest);
      const comes = turn.stage && v2.word && v2.word !== word ? "c-now c-now-in" : "c-now";
      v2.word = word;
      const shown = el2("span", null, el2("span", { class: comes }, word), rest);
      const room = STAGES.map((x2) => [sayStage(turn, x2), ...more].map((y2) => el2("span", { "data-fit": y2 })));
      const fits = room.map((x2) => el2("span", { class: "c-line-fit", "aria-hidden": "true" }, x2));
      v2.said.replaceChildren(shown, ...fits);
      const fit = () => shown.classList.toggle(
        "c-line-two",
        more.length > 0 && room.some(([a, b]) => b.offsetTop > a.offsetTop)
      );
      fit();
      if (v2.node.isConnected === false) requestAnimationFrame(fit);
    };
    const waits = !want && (phase === "reading" || phase === "slow");
    v2.line.setAttribute("aria-live", waits ? "polite" : "off");
    putLine();
    v2.again = growing2 ? () => {
      v2.by.querySelector(".c-by-time").textContent = tookOf(v2, turn, growing2);
      putLine();
    } : null;
    v2.line.classList.toggle("wait", waits);
    const about = { phase, growing: growing2, isLast, want };
    for (const x2 of v2.parts) x2.draw(s, x2.made, turn, about);
    morph2(
      v2.tail,
      el2(
        "div",
        { class: "c-tail" },
        side2.all("row").map((x2) => x2.draw(s, turn, about))
      )
    );
  }
  const row = (id, order, draw) => side2.add("row", { id, order, draw });
  const note = (key, text4) => el2("div", { class: "c-note", key }, text4);
  row(
    "now",
    10,
    (s, _turn, { phase, want }) => phase === "streaming" && !want && el2(
      "div",
      { class: "c-line wait", key: "now" },
      el2("span", null, side2.asking.stoppingNow(s) ? t.stopping : t.answering)
    )
  );
  row(
    "unseen",
    20,
    (_s, turn, { growing: growing2 }) => !growing2 && turn.answer && turn.unseen?.length > 0 && note("unseen", fill(t.unseen, { names: turn.unseen.join(", ") }))
  );
  row(
    "cut",
    30,
    (_s, turn, { growing: growing2 }) => !growing2 && turn.answer && turn.cut?.length > 0 && note("cut", fill(t.cutFiles, { names: turn.cut.join(", ") }))
  );
  row(
    "stopped",
    40,
    (_s, turn, { phase }) => phase === "stopped" && note("stopped", didThings(turn) ? `${t.stopped}${t.fullStop.slice(1)}${t.doneStays}` : t.stopped)
  );
  row(
    "problem",
    50,
    (s, turn, { phase, isLast }) => phase === "failed" && (isLast || turn.answer || didThings(turn)) && side2.problems.errorCard(s, {
      code: turn.error?.choice ? "who-changed" : turn.error?.code,
      message: turn.error?.message,
      command: turn.error?.command,
      url: turn.error?.url,
      was: turn,
      choice: turn.error?.choice,
      question: turn.question,
      ...side2.draft.itemsOf(turn),
      account: turn.account,
      accountLabel: turn.accountLabel,
      turn,
      done: !isLast
    })
  );
  row(
    "acts",
    60,
    (s, turn, about) => !about.growing && (turn.answer || about.phase === "stopped") && !(about.phase === "failed" && turn.error?.code === "not-saved" && about.isLast) && actions2(side2.all("act").map((x2) => x2.draw(s, turn, about)))
  );
  row(
    "from",
    70,
    (_s, turn, { growing: growing2 }) => !growing2 && turn.answer && turn.read && note("from", turn.read === "whole" ? t.fromWhole : t.fromPart)
  );
  row(
    "stop",
    80,
    (s, turn, { growing: growing2 }) => growing2 && s.stopFailed === turn.id && el2("div", { class: "c-note warn", key: "stop", role: "alert" }, t.stopFailed)
  );
  side2.add("act", {
    id: "copy",
    order: 10,
    draw(s, turn) {
      const copied = s.copied === turn.id;
      return turn.answer && iconAct(
        copied ? s.copyFailed ? "clear" : "check" : "copy",
        copied ? s.copyFailed ? t.copyFailed : t.copied : t.copyAnswer,
        () => void copyAnswer(s, turn),
        { key: "copy" }
      );
    }
  });
  side2.add("act", {
    id: "again",
    order: 20,
    draw: (s, turn, { phase, isLast }) => phase === "stopped" && isLast && textButton(t.again, () => void side2.asking.retry(s, turn), {
      key: "again",
      disabled: side2.draft.held(s)
    })
  });
  side2.add("act", {
    id: "time",
    order: 90,
    draw: (_s, turn) => timeOf(turn.askedAt && Date.parse(turn.askedAt) + (turn.totalMs ?? 0))
  });
  const canLook = () => Boolean(side2.answerer.answerer(current())?.tools);
  const emptyWords = () => {
    const works = side2.tabs.stateOf(subject().session).tone === "working";
    return canLook() ? works ? t.emptyTools : t.emptyToolsIdle : works ? t.emptyText : t.emptyIdle;
  };
  function drawEmpty(s) {
    if (!s.empty) return;
    const examples = [...s.empty.querySelectorAll(".c-example")];
    for (const b of examples) b.disabled = !side2.draft.boxEmpty(s);
    const words2 = emptyWords();
    if (s.empty._says === words2) return;
    const text4 = s.empty.querySelector(".c-empty-text");
    grow(text4, s.empty.isConnected && Boolean(s.empty._says), () => {
      text4.textContent = words2;
    });
    s.empty._says = words2;
    examples[1].textContent = canLook() ? t.exampleLook : t.example2;
  }
  const emptyMark = () => el2("div", { class: "c-empty-mark", "aria-hidden": "true" }, icon("message", 24));
  function empty2() {
    return el2(
      "div",
      { class: "c-empty", key: "empty" },
      emptyMark(),
      el2("div", { class: "state-title" }, t.emptyTitle),
      el2("p", { class: "state-desc c-empty-text" }, emptyWords()),
      el2(
        "div",
        { class: "c-examples" },
        [t.example1, t.example2, t.example3].map(
          (q2) => el2(
            "button",
            {
              class: "c-example",
              key: q2,
              type: "button",
              onclick: (ev) => {
                if (side2.draft.boxEmpty(current()))
                  void side2.asking.send(current().id, { question: ev.currentTarget.textContent });
              }
            },
            q2
          )
        )
      )
    );
  }
  function troubleView() {
    const command = FIX[side2.now.trouble];
    const [title, text4] = side2.now.trouble === "old" ? [t.oldTitle, t.oldText] : t.errors.lost;
    return el2(
      "div",
      { class: "c-empty", key: `trouble ${side2.now.trouble}` },
      emptyMark(),
      el2("div", { class: "state-title" }, title),
      el2("p", { class: "state-desc" }, text4),
      command && commandBox(command),
      el2(
        "div",
        { class: "c-err-acts" },
        el2(
          "button",
          { class: "btn btn-primary", type: "button", onclick: () => void side2.places.again() },
          t.retry
        ),
        !command && el2("button", { class: "btn", type: "button", onclick: () => location.reload() }, t.reload)
      )
    );
  }
  function chooseView() {
    const rows = side2.sessions.running();
    const unsure = side2.now.offer?.unsure;
    return el2(
      "div",
      { class: rows.length || side2.places.ended().length ? "c-choose" : "c-empty", key: "choose" },
      rows.length ? [
        el2("div", { class: "state-title" }, unsure ? t.unsureTitle : t.chooseSession),
        unsure && el2("p", { class: "state-desc" }, t.unsureText),
        el2("div", { class: "c-list" }, rows.map(side2.sessions.sessionRow))
      ] : [
        emptyMark(),
        el2("div", { class: "state-title" }, unsure ? t.unsureTitle : t.noSessionTitle),
        el2("p", { class: "state-desc" }, unsure ? t.unsureText : t.noSessionText),
        el2("button", { class: "btn btn-primary", type: "button", onclick: openHistory }, t.openHistory)
      ],
      side2.places.ended().length > 0 && el2(
        "div",
        { class: "c-list" },
        el2("div", { class: "c-list-h" }, t.ended),
        side2.places.ended().map(side2.sessions.endedRow)
      )
    );
  }
  function drawThread() {
    const s = side2.now.trouble ? null : current();
    if (!s) {
      thread._of = null;
      side2.answer.settleAll(side2.now.inView);
      side2.now.inView = null;
      if (side2.now.trouble || !side2.now.looking && sessionsRead())
        thread.replaceChildren(side2.now.trouble ? troubleView() : chooseView());
      else if (thread.firstElementChild !== lookView) thread.replaceChildren(lookView);
      newest.classList.remove("on");
      return;
    }
    const chat = chats2.get(s.id);
    const all2 = chat?.turns ?? [];
    const list2 = all2.filter(
      // WHY: ADR-0163: what it did stays in sight, since it may have changed something.
      (x2, i) => x2.status !== "failed" || x2.answer || x2.steps?.length || !all2[i + 1] || !side2.draft.sameAsk(all2[i + 1], x2)
    );
    if (s.sending) {
      const last = list2.at(-1);
      const nothing = last?.status === "failed" && !last.answer && !last.steps?.length;
      if (nothing && side2.draft.sameAsk(last, s.sending)) list2.pop();
      list2.push({ ...s.sending, id: "sending", status: "answering", sending: true });
    }
    const came = side2.now.inView !== s;
    if (came) side2.answer.settleAll(side2.now.inView);
    s.box ??= el2("div", { class: "c-turns" });
    const nodes = [];
    if (chat?.omitted) nodes.push(el2("div", { class: "c-note" }, fill(t.omitted, { n: chat.omitted })));
    for (const [i, turn] of list2.entries()) {
      let v2 = s.turns.get(turn.id);
      if (!v2) {
        const waited = turn.id !== "sending" && i === list2.length - 1 ? s.turns.get("sending") : null;
        if (waited) s.turns.delete("sending");
        v2 = waited ?? turnView();
        s.turns.set(turn.id, v2);
      }
      putTurn(s, v2, turn, i === list2.length - 1);
      nodes.push(v2.node);
    }
    if (s.error) nodes.push(side2.problems.errorCard(s, s.error));
    else if (s.unread && !chat?.turns) nodes.push(side2.problems.errorCard(s, { ...s.unread, load: true }));
    else if (s.gap) nodes.push(side2.problems.errorCard(s, { code: "gap", load: true }));
    const reads = !list2.length && !s.error && !isDraft(s.id) && !chat?.turns;
    if (!list2.length && !s.error && !reads) {
      s.empty ??= empty2();
      nodes.push(s.empty);
      drawEmpty(s);
    }
    const stays = new Set(nodes);
    for (const x2 of [...s.box.childNodes]) if (!stays.has(x2)) x2.remove();
    for (const [i, x2] of nodes.entries()) {
      const there = s.box.childNodes[i] ?? null;
      if (there !== x2) s.box.insertBefore(x2, there);
    }
    for (const id of [...s.turns.keys()]) if (!list2.some((x2) => x2.id === id)) s.turns.delete(id);
    side2.now.inView = s;
    if (thread._of !== s) {
      const old = thread._of && !calm2() ? thread.firstElementChild : null;
      const top = thread.scrollTop;
      thread._of = s;
      thread.replaceChildren(s.box);
      sized?.disconnect();
      sized?.observe(s.box);
      thread.scrollTop = s.stick ? thread.scrollHeight : s.top ?? 0;
      if (old) crossFade(old, top, side2.now.parting);
    } else followEnd();
    offerEnd();
    tick(s);
    side2.sync.watch(s);
    look2(s.id);
    if (came) side2.tell("tab", s);
  }
  function crossFade(old, top, apart) {
    const ghost = el2("div", { class: "c-thread c-ghost", "aria-hidden": "true", inert: true }, old);
    thread.after(ghost);
    ghost.scrollTop = top;
    const move = { duration: apart ? 160 : 140, easing: "ease-out" };
    const turn = apart ? [{ opacity: 0, offset: 0.45 }] : [];
    ghost.animate([{ opacity: 1 }, ...turn, { opacity: 0 }], move).finished.then(
      () => ghost.remove(),
      () => ghost.remove()
    );
    thread.firstElementChild.animate([{ opacity: 0 }, ...turn, { opacity: 1 }], move);
  }
  const followEnd = () => thread._of?.stick && !thread._of.still && toEnd(false);
  function holdStill() {
    const s = thread._of;
    if (!s) return;
    clearTimeout(s.still);
    s.still = setTimeout(() => {
      s.still = null;
      if (thread._of !== s) return;
      s.stick = toGo(thread) <= NEAR_PX;
      offerEnd();
    }, MOVE_MS + 60);
  }
  const sized = typeof ResizeObserver === "function" ? new ResizeObserver(followEnd) : null;
  function toEnd(byUser) {
    const s = thread._of;
    if (!s) return;
    s.stick = true;
    thread.scrollTo({ top: thread.scrollHeight, behavior: byUser && !calm2() ? "smooth" : "instant" });
  }
  const offerEnd = () => newest.classList.toggle("on", Boolean(thread._of && !thread._of.stick && toGo(thread) > FAR_PX));
  function leave() {
    if (!thread._of?.stick) return;
    thread._of.stick = false;
    offerEnd();
  }
  function movesThread(at2) {
    for (let x2 = at2; x2 && x2 !== thread; x2 = x2.parentElement) if (x2.scrollTop > 0) return false;
    return thread.scrollTop > 0;
  }
  let frame = 0;
  function drawSoon() {
    if (!side2.now.shown || document.visibilityState === "hidden") return;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      drawThread();
    });
  }
  async function copyAnswer(s, turn) {
    const got = await ask("copy", { chat: s.id, turn: turn.id });
    const done = got.copied || await copyText(turn.answer);
    s.copied = turn.id;
    s.copyFailed = !done;
    drawThread();
    setTimeout(() => {
      if (s.copied !== turn.id) return;
      s.copied = null;
      if (current() === s) drawThread();
    }, SAID_MS);
  }
  function wire() {
    let was = {};
    thread.addEventListener("scroll", () => {
      const s = thread._of;
      if (!s) return;
      const { scrollTop: top, scrollHeight, clientHeight } = thread;
      const left = toGo(thread);
      const up = top < was.top && scrollHeight === was.scrollHeight && clientHeight === was.clientHeight;
      if (s.stick ? up && left > NEAR_PX : left <= NEAR_PX && !(left > was.left)) s.stick = !s.stick;
      was = { top, left, scrollHeight, clientHeight };
      s.top = top;
      offerEnd();
    });
    const passive = { passive: true };
    thread.addEventListener(
      "wheel",
      (ev) => ev.deltaY < 0 && !ev.ctrlKey && movesThread(ev.target) && leave(),
      passive
    );
    const pulled = () => toGo(thread) > NEAR_PX && leave();
    thread.addEventListener("touchmove", pulled, passive);
    thread.addEventListener("pointerdown", (ev) => ev.target === thread && pulled());
    thread.addEventListener("keydown", (ev) => {
      if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
      if (ev.key === "End" && !ev.shiftKey) {
        ev.preventDefault();
        return toEnd(true);
      }
      const up = ["ArrowUp", "PageUp", "Home"].includes(ev.key) && !ev.shiftKey;
      if ((up || ev.key === " " && ev.shiftKey && ev.target === thread) && movesThread(ev.target)) leave();
    });
  }
  return {
    thread,
    newest,
    drawThread,
    toEnd,
    followEnd,
    holdStill,
    drawSoon,
    copyAnswer,
    drawEmpty,
    wire
  };
}

// sidechat/names.js
var VENDORS = /^[a-z]+(-(?=.*\d)[a-z0-9.-]+)?(\[\d+[km]\])?$/;
function modelName(id) {
  if (!VENDORS.test(id)) return id;
  const words2 = id.replace(
    /(^|-)([a-z]+-)((?:[1-9]\d|\d)(?:-(?:[1-9]\d|\d))+)(?=$|[-[])/g,
    (all2, start2, name, version) => /^\d\d(?:-\d\d)+$/.test(version) ? all2 : `${start2}${name}${version.replaceAll("-", ".")}`
  ).replace(/\[(\d+[km])\]$/, (_2, size) => ` (${size.toUpperCase()} context)`).split("-").filter(Boolean).map((x2) => x2.length <= 3 && /^\d/.test(x2) ? x2.toUpperCase() : x2[0].toUpperCase() + x2.slice(1));
  if (words2[0] === "Gpt") return ["GPT", ...words2.slice(1)].join("-");
  return words2.join(" ").replace(/^Claude (?=[a-z])/i, "").replace(/^Deepseek/, "DeepSeek");
}

// sidechat/who.js
var MODELS_WAIT_MS = 150;
var LEAST_PX = 293;
var ACTS2 = { bypassPermissions: "actsAlone", auto: "actsAlone", acceptEdits: "editsAlone" };
function createWho(side2) {
  const { text: t, el: el2, familyBadge: familyBadge2, familyName } = side2.host;
  const { subject, current, answerers, whosKey, models, calm: calm2 } = side2.state;
  const { icon } = side2.kit;
  async function openWho(still) {
    if (side2.now.open?.kind === "who") return side2.menus.closePop(true);
    side2.now.listing = false;
    const { session } = subject();
    const s = current();
    const was = side2.now.open;
    const a = side2.answerer.answerer(s);
    const held2 = answerers.get(whosKey(session));
    const ready = Promise.all([
      held2 && !held2.failed ? null : side2.answerer.readAnswerers(session),
      a && side2.answerer.readModels(a)
    ]);
    void ready.then(nameAgain);
    await Promise.race([ready, new Promise((r) => setTimeout(r, MODELS_WAIT_MS))]);
    if (!side2.now.shown || current() !== s || side2.now.open !== was || still?.() === false) return;
    side2.menus.openPop("who", whoRows(), t.who, true);
    const { pop } = side2.menus;
    const list2 = pop.querySelector(".c-who-rows");
    pop.style.height = `${Math.max(LEAST_PX, pop.offsetHeight + list2.scrollHeight - list2.clientHeight)}px`;
    const on2 = list2.querySelector(".c-pick.on");
    if (on2) list2.scrollTop = Math.max(0, on2.offsetTop + on2.offsetHeight - list2.clientHeight);
    (on2 ?? pop.querySelector(".c-pick.on"))?.focus({ preventScroll: true });
    side2.composer.tellWho(true);
  }
  const nameOf = (a, model = a.model) => models.get(modelsKey(a))?.models?.find((m) => m.id === model)?.title ?? modelName(model);
  const nameBy = (ref = "", model = "") => nameOf(side2.answerer.accountOf(ref) ?? { ref, family: ref.split(":")[0] }, model);
  const sayEffort = (effort) => effort ? t[effort] ?? t.effortWord[effort] ?? effort : t.effortDefault;
  const shortEffort = (effort) => t.effortShort[effort] ?? sayEffort(effort);
  function drawWho() {
    side2.menus.redraw(whoRows());
    nameAgain();
  }
  let named = null;
  function nameAgain() {
    const s = side2.now.shown && !side2.now.trouble && current();
    const a = s && side2.answerer.answerer(s);
    const list2 = a && models.get(modelsKey(a));
    if (!list2 || list2 === named) return;
    named = list2;
    side2.composer.drawComposer();
    side2.transcript.drawThread();
  }
  const whyNot = (a) => ({ "not-signed-in": t.whyLogin, "no-safe-way": t.whyTool, "api-unsupported": t.whyCodexApi })[reasonOf(a)] ?? a.why;
  function whoRows() {
    const s = current();
    const { family } = subject().session;
    const got = answerers.get(whosKey(subject().session));
    const now = side2.answerer.answerer(s);
    const set = side2.answerer.wanted(subject().session);
    const isOn = (a) => Boolean(set?.pinned) && a.ref === set.ref;
    const row = (a) => el2(
      "button",
      {
        class: `c-item c-pick${isOn(a) ? " on" : ""}`,
        key: a.ref,
        type: "button",
        role: "radio",
        "aria-checked": String(isOn(a)),
        disabled: !a.canAnswer,
        // WHY: ADR-0161: an account alone goes on with the session's model; chosen already, its model stays.
        onclick: () => isOn(a) ? side2.answerer.stay() : side2.answerer.chooseAccount(a)
      },
      familyBadge2(a.family, a.ref),
      el2(
        "span",
        { class: "c-item-title" },
        a.label,
        !a.canAnswer && el2("span", { class: "c-item-why" }, whyNot(a)),
        a.canAnswer && side2.say.blind(s, a) && el2("span", { class: "c-item-why" }, fill(t.blind, { tool: familyName(a.family) })),
        a.canAnswer && own3(a) && a.tools === false && !got.toolsWhy && el2("span", { class: "c-item-why" }, t.recordOnly)
      ),
      a.canAnswer && a.usedPercent !== void 0 && el2("span", { class: "c-item-side" }, fill(t.used, { n: a.usedPercent })),
      el2("span", { class: "c-tick", "aria-hidden": "true" }, isOn(a) && icon("check", 14))
    );
    const follows = Boolean(set && !set.pinned);
    const follow = el2(
      "button",
      {
        class: `c-item c-pick c-follow${follows ? " on" : ""}`,
        key: "follow",
        type: "button",
        role: "radio",
        "aria-checked": String(follows),
        title: t.followNote,
        disabled: !got?.follow && !got?.pin && !set?.pinned,
        // WHY: a choice whose account cannot answer now looks like following, and would come back later.
        onclick: () => side2.answerer.choose({ follow: true })
      },
      el2("span", { class: "c-item-title" }, t.follow, el2("span", { class: "c-item-why" }, t.followShort)),
      got?.follow && sayFollowed(got.follow),
      el2("span", { class: "c-tick", "aria-hidden": "true" }, follows && icon("check", 14))
    );
    const all2 = got?.accounts ?? [];
    const kept = Boolean(set?.pinned);
    const own3 = (a) => a.canAnswer ? serviceOf(a) === serviceOf(got.source) : a.family === family;
    const others = all2.filter((a) => !own3(a));
    return [
      el2(
        "div",
        { class: "c-who-list", key: "who" },
        el2(
          "div",
          { class: "c-list-h c-who-h", key: "h" },
          el2("span", {}, t.who),
          // WHY: its room is there before a choice, so choosing moves no row.
          el2(
            "span",
            { class: `c-who-kept${kept ? " on" : ""}`, title: kept ? t.pinnedNote : null },
            t.keptShort
          )
        ),
        got?.reason && !now && el2(
          "p",
          { class: "c-note warn", key: "reason" },
          got.reason.code === "cannot-answer" ? t.errors.choose[1] : t.errors[got.reason.code]?.[0] ?? got.reason.message
        ),
        el2(
          "div",
          { class: "c-picks", role: "radiogroup", "aria-label": t.who, key: "list" },
          follow,
          el2(
            "div",
            { class: "c-who-rows", key: "rows" },
            all2.filter(own3).map(row),
            got?.toolsWhy === "folder-gone" && el2("p", { class: "c-none c-kept-note", key: "folder" }, t.folderGone),
            // WHY: ADR-0163: it holds for every account that can use the session's tools, and these are above it.
            got?.mode && ACTS2[got.mode] && all2.some((a) => a.canAnswer && a.tools) && el2("p", { class: "c-none c-kept-note", key: "mode" }, t[ACTS2[got.mode]]),
            others.length > 0 && [
              el2("div", { class: "c-list-h", key: "other" }, t.otherTools),
              el2(
                "p",
                { class: "c-none", key: "note" },
                // WHY: ADR-0163: no other service has tools yet, so it is said once for all of them.
                others.some((a) => a.tools === false) ? `${t.otherNote}${t.fullStop.slice(1)}${t.recordOnly}${t.fullStop.trim()}` : t.otherNote
              ),
              others.map(row)
            ],
            el2("p", { class: "c-none c-kept-note", key: "kept" }, t.keptNote)
          )
        )
      ),
      now && modelRows(now),
      now && got.whole && readRows(now, got.whole)
    ].filter(Boolean);
  }
  const sayFollowed = ({ account, model, effort }) => el2(
    "span",
    { class: "c-item-side", title: side2.answerer.sayModel({ model, effort }) },
    [nameBy(account, model) || t.modelDefault, effort && shortEffort(effort)].filter(Boolean).join(" ")
  );
  function readRows(now, whole) {
    const can = whole.can && now.ref === whole.account && now.model === whole.model;
    const pickRead = (read2, label) => el2(
      "button",
      {
        class: `c-seg-btn${now.read === read2 ? " on" : ""}`,
        key: read2,
        type: "button",
        role: "radio",
        "aria-checked": String(now.read === read2),
        disabled: read2 === "whole" && !can,
        onclick: () => side2.answerer.choose({ read: read2 })
      },
      label
    );
    const note = !whole.can ? t.noWhole[whole.why] : !can ? t.noWhole.other : now.read === "whole" ? t.readWholeNote : t.readPartNote;
    const notes = whole.can ? [t.readWholeNote, t.readPartNote, t.noWhole.other] : [note];
    return el2(
      "div",
      { class: "c-model c-read", key: "read" },
      el2(
        "div",
        { class: "c-effort" },
        el2("span", { class: "c-field-name" }, t.read),
        el2(
          "div",
          { class: "c-seg", role: "radiogroup", "aria-label": t.read },
          pickRead("whole", t.readWhole),
          pickRead("part", t.readPart)
        )
      ),
      el2(
        "p",
        { class: "c-note c-note-fit" },
        notes.map((x2) => el2("span", { "aria-hidden": "true", "data-fit": x2 })),
        el2("span", {}, note)
      )
    );
  }
  let drag = null;
  const SPENT = { moved: true };
  const slides = {
    onpointerdown: (ev) => {
      drag = ev.button ? null : { id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: false };
    },
    onpointermove: (ev) => {
      if (drag?.id !== ev.pointerId || !ev.buttons) return;
      const track = ev.currentTarget;
      const along = Math.abs(ev.clientX - drag.x);
      if (!drag.moved && (along < 3 || along <= Math.abs(ev.clientY - drag.y))) return;
      if (!drag.moved) track.setPointerCapture(ev.pointerId);
      drag.moved = true;
      const { at: at2, stop, off } = stopAt(ev);
      if (off) showLevel(track);
      else showLevel(track, at2, stop.getAttribute("data-word"));
    },
    // WHY: a press that ends beside the line tells it nothing more, and must not be there for the next one to go on with.
    onpointerleave: () => {
      if (!drag?.moved) drag = null;
    },
    onpointerup: (ev) => {
      const held2 = drag?.moved && drag.id === ev.pointerId;
      if (held2) drag = SPENT;
      else if (!drag?.moved) drag = null;
      if (!held2 || side2.now.open?.kind !== "who") return;
      const { stop, off } = stopAt(ev);
      if (off) return showLevel(ev.currentTarget);
      stop.focus({ preventScroll: true });
      ev.currentTarget.classList.remove("drags");
      if (stop.isConnected) stop.click();
    },
    // WHY: only the line goes back; a redraw would take a model name that is still being typed.
    onpointercancel: (ev) => {
      drag = SPENT;
      showLevel(ev.currentTarget);
    },
    onfocusin: (ev) => !ev.currentTarget.classList.contains("drags") && showLevel(ev.currentTarget),
    onfocusout: (ev) => !ev.currentTarget.classList.contains("drags") && showLevel(ev.currentTarget),
    onclick: (ev) => {
      if (ev.detail && !drag?.moved && !ev.target.closest(".c-stop")) stopAt(ev).stop.click();
      if (ev.detail) drag = null;
    }
  };
  function stopAt({ currentTarget: track, clientX, clientY }) {
    const stops = [...track.querySelectorAll(".c-stop")];
    const box = track.getBoundingClientRect();
    const part = Math.max(0, Math.min(1, (clientX - box.left - 11) / (box.width - 22)));
    const at2 = part * (stops.length - 1);
    const row = track.parentNode.getBoundingClientRect();
    return { at: at2, stop: stops[Math.round(at2)], off: clientY < row.top || clientY > row.bottom };
  }
  const litStop = () => side2.menus.pop.querySelector(".c-stop:focus-visible")?.getAttribute("data-word");
  function showLevel(track, at2, word) {
    const stops = [...track.querySelectorAll(".c-stop")];
    const to = at2 ?? stops.findIndex((x2) => x2.getAttribute("aria-checked") === "true");
    track.classList.toggle("none", to < 0);
    track.classList.toggle("drags", at2 !== void 0);
    track.style.setProperty("--c-at", String(Math.max(0, to)));
    for (const [i, x2] of stops.entries()) x2.classList.toggle("past", i <= to + 0.01);
    const now = track.parentNode.querySelector(".c-effort-now");
    now.textContent = word ?? litStop() ?? now.getAttribute("data-now");
  }
  const EFFORTS = ["", "low", "medium", "high", "xhigh", "max"];
  const effortsOf = (got, model) => got?.models?.find((m) => m.id === model)?.efforts ?? (got?.effortInModel && model ? [] : got?.efforts ?? []);
  function modelRows(now) {
    const pin = (more) => {
      const { model, effort } = { model: now.model, effort: now.effort, ...more };
      side2.answerer.choose({ account: now.ref, ...model ? { model } : {}, effort });
    };
    const got = models.get(modelsKey(now));
    const list2 = got?.models ?? [];
    const efforts = effortsOf(got, now.model);
    const on2 = efforts.indexOf(now.effort);
    const word = got ? shortEffort(now.effort) : "";
    if (got?.ok && !got.efforts?.length && list2.length < 2)
      return el2("p", { class: "c-none c-own", key: "own" }, t.ownModel);
    const typed2 = !got?.ok || got.problem || !list2.length;
    return el2(
      "div",
      { class: "c-model", key: "model" },
      el2(
        "button",
        {
          class: "c-field",
          type: "button",
          title: now.model || null,
          "aria-expanded": String(side2.now.listing),
          onclick: () => {
            side2.now.listing = !side2.now.listing;
            drawWho();
            if (side2.now.listing)
              setTimeout(() => {
                const smooth = { block: "nearest", behavior: calm2() ? "auto" : "smooth" };
                side2.menus.pop.querySelector(".c-models")?.scrollIntoView(smooth);
              }, MOVE_MS + 60);
          }
        },
        el2("span", { class: "c-field-name c-unseen" }, t.model),
        el2("span", { class: "c-field-value" }, nameOf(now) || t.modelDefault),
        el2("span", { class: "c-chev", "aria-hidden": "true" }, icon("chevDown", 11))
      ),
      el2(
        "div",
        { class: side2.now.listing ? "k-fold open" : "k-fold" },
        el2(
          "div",
          { class: "k-fold-in" },
          el2(
            "div",
            { class: "c-models" },
            list2.map(
              (m) => el2(
                "button",
                {
                  class: `c-item${m.id === now.model ? " on" : ""}`,
                  key: m.id,
                  type: "button",
                  title: m.id,
                  tabindex: side2.now.listing ? null : "-1",
                  onclick: () => {
                    const fits = !m.efforts || m.efforts.includes(now.effort);
                    pin({ model: m.id, ...fits ? {} : { effort: "" } });
                  }
                },
                el2("span", { class: "c-item-title" }, nameOf(now, m.id)),
                el2(
                  "span",
                  { class: "c-tick", "aria-hidden": "true" },
                  m.id === now.model && icon("check", 14)
                )
              )
            ),
            typed2 && el2("input", {
              class: "c-type",
              key: "type",
              type: "text",
              placeholder: t.modelType,
              "aria-label": t.modelType,
              spellcheck: "false",
              value: now.pinned || now.fixed ? now.model : "",
              tabindex: side2.now.listing ? null : "-1",
              onchange: (ev) => {
                const model = ev.target.value.trim();
                if (model) pin({ model, ...got?.ok && !got.effortInModel ? {} : { effort: "" } });
              }
            })
          )
        )
      ),
      (!got || efforts.length > 0) && el2(
        "div",
        { class: "c-effort" },
        el2("span", { class: "c-field-name" }, t.effort),
        // WHY: as in Orca Chat the word has the room of the longest one, so the line under a held pointer never moves.
        el2(
          "span",
          { class: "c-effort-fit", "aria-hidden": "true" },
          [...new Set([...EFFORTS, ...efforts].map(shortEffort))].map((x2) => el2("span", { "data-fit": x2 })),
          el2("span", { class: "c-effort-now", "data-now": word }, litStop() ?? word)
        ),
        el2(
          "div",
          {
            class: `c-slide${got ? "" : " wait"}${on2 < 0 ? " none" : ""}`,
            role: "radiogroup",
            "aria-label": t.effort,
            style: `--c-at:${Math.max(0, on2)};--c-last:${Math.max(1, efforts.length - 1)}`,
            ...efforts.length ? slides : {}
          },
          efforts.map(
            (e, i) => el2(
              "button",
              {
                class: `c-seg-btn c-stop${i <= on2 ? " past" : ""}`,
                key: e,
                type: "button",
                role: "radio",
                title: sayEffort(e),
                "data-word": shortEffort(e),
                "aria-checked": String(e === now.effort),
                style: `--c-stop:${i}`,
                // WHY: the click of a pointer that was dragged; its level has been pressed already.
                onclick: (ev) => !(ev.detail && drag?.moved) && pin({ effort: e })
              },
              sayEffort(e)
            )
          )
        )
      )
    );
  }
  return { openWho, drawWho, nameOf, nameBy, sayEffort, shortEffort };
}

// sidechat/view.js
function createSideView({
  reading = () => null,
  openReading = () => {
  },
  sessionsRead = () => true,
  ...given
}) {
  const side2 = {
    ...createRegistry(),
    host: { ...given, reading, openReading, sessionsRead },
    now: {
      at: "",
      shown: false,
      trouble: null,
      looking: false,
      offer: null,
      open: null,
      seq: 0,
      /** WHY: ADR-0161: a read of the accounts that began before a choice was kept brings the one before it. */
      kepts: 0,
      /** WHY: how often the user went to a chat, also to the one already in front. */
      goes: 0,
      parting: false,
      listing: false,
      timer: null,
      /** WHY: the side chat the user was looking at up to now; what came to another one in the meantime is no news to unfold. */
      inView: null
    }
  };
  side2.state = createState(side2);
  side2.kit = createKit(side2);
  side2.menus = createMenus(side2);
  side2.tabs = createTabs(side2);
  side2.sessions = createSessions(side2);
  side2.answer = createAnswer(side2);
  side2.code = createCode(side2);
  side2.transcript = createTranscript(side2);
  side2.problems = createProblems(side2);
  side2.answerer = createAnswerer(side2);
  side2.give = createGive(side2);
  side2.draft = createDraft(side2);
  side2.quotes = createQuotes(side2);
  side2.files = createFiles(side2);
  side2.say = createSay(side2);
  side2.who = createWho(side2);
  side2.composer = createComposer(side2);
  side2.asking = createAsking(side2);
  side2.sync = createSync(side2);
  side2.places = createPlaces(side2);
  side2.history = createHistory(side2);
  side2.shell = createShell(side2);
  for (const feature of FEATURES) feature(side2);
  const { wide, tellBadge, wait } = side2.state;
  for (const x2 of ["composer", "tabs", "transcript", "shell", "files", "places", "menus"]) side2[x2].wire();
  if (typeof ResizeObserver === "function") {
    let was = false;
    new ResizeObserver(() => {
      if (!side2.now.shown || was === wide()) return;
      was = wide();
      if (side2.now.open?.kind === "subjects") side2.menus.closePop();
      if (was) void side2.sync.readEnded().then(side2.sessions.drawRail);
      side2.sessions.drawRail();
      side2.tabs.drawOffer();
    }).observe(side2.shell.node);
    new ResizeObserver(() => {
      if (side2.transcript.thread._of?.stick)
        side2.transcript.thread.scrollTop = side2.transcript.thread.scrollHeight;
      side2.menus.placePop();
      side2.tabs.follow(true);
    }).observe(side2.transcript.thread);
  }
  const view = {
    node: side2.shell.node,
    progress: side2.sync.progress,
    lost(ids) {
      for (const id of ids) {
        side2.sync.early.delete(id);
        side2.sync.owed.add(id);
        void side2.sync.load(id);
      }
    },
    sessionsChanged() {
      if (!side2.now.shown || side2.now.trouble) return;
      side2.tabs.drawBar();
      side2.sessions.drawRail();
      void side2.give.lookKept();
      if (!side2.now.at && !side2.now.looking) side2.transcript.drawThread();
      if (side2.now.open?.kind === "subjects") side2.menus.redraw(side2.sessions.chooser());
    },
    show(row) {
      const first = !side2.now.shown;
      side2.now.shown = true;
      side2.shell.node.hidden = false;
      if (first && !side2.now.at) side2.now.looking = true;
      if (first) side2.tabs.strip._tab = null;
      side2.shell.draw();
      tellBadge();
      if (first && wide()) void side2.sync.readEnded().then(side2.sessions.drawRail);
      if (first) side2.tell("shown");
      return row ? side2.places.askAbout(row) : side2.places.start();
    },
    hide() {
      side2.now.shown = false;
      side2.quotes.offers.hide();
      side2.quotes.light(null);
      side2.menus.closePop();
      side2.answer.settleAll(side2.now.inView);
      side2.now.inView = null;
      side2.shell.node.hidden = true;
      tellBadge();
      clearTimeout(side2.now.timer);
      side2.now.timer = null;
      side2.tell("hidden");
    },
    /** WHY: an answer that came while this panel was closed is marked on the tab without opening it. */
    wake: () => wait.size ? side2.sync.readEnded() : null
  };
  side2.view = view;
  return view;
}

// skills.js
var SAID_MS2 = { copied: 3e3, paste: 3e3 };
var REASON_MS = 6e3;
var DOUBLE_MS = 500;
var FRONT_MS = 2e3;
var RETRY_QUIET_MS = 200;
var PROGRESS_MS = 160;
var REFUSED = ["not_permitted", "capability_denied", "unknown_method"];
var MOST_USED = 8;
var FEW_USED = 3;
var FEW_MANUAL = 8;
var MOVE_MS2 = 160;
var UNDO_MS = 8e3;
var CAN_HIDE = ["claude"];
var AI = {
  claude: "Claude Code",
  codex: "Codex",
  grok: "Grok Build",
  pi: "pi",
  agy: "Antigravity CLI"
};
var TEXT = {
  en: {
    search: "Search skills",
    paste: () => "Copied",
    first: () => "Copied. Paste at start of message.",
    limited: () => "Orca rate limit. Try again shortly.",
    copying: () => "Copying…",
    inserting: () => "Inserting…",
    pick: () => "Select the skill in Chat.",
    copied: (_2, call) => `Copied ${call}`.trim(),
    "no-host": () => "Copied. No AI found. Paste into an AI.",
    "waits-for-you": () => "Copied. The AI is waiting. Answer first.",
    "screen-unreadable": () => "Copied. No place to type. Paste later.",
    "in-progress": () => "Copied. Terminal is busy. Click again.",
    "no-skill": () => "Copied. The AI doesn't have this skill.",
    "no-answer": () => "Might be in the input. Check it first.",
    "not-copied": () => "Couldn't copy. Click again.",
    otherForm: (call) => `Copy ${call} for another AI`,
    mostUsed: "Most used",
    recent: "Recently installed",
    workflow: "Workflow",
    workflowFailed: "Could not switch. Try again.",
    words: {},
    manual: {
      title: "Only when you call it",
      hint: "The AI does not see these, so they take no room and are not picked by mistake.",
      front: (ai) => `${ai} still sees these. You can call them all the same.`,
      still: (ai) => `${ai} still sees it`,
      own: "Set by the skill itself",
      make: "Use only when I call it",
      makeTip: "Use only when I call it: the AI stops seeing this skill, and you can still click it.",
      back: "Let the AI use it too",
      backTip: "Only when you call it. Click to let the AI use it too.",
      ownMark: "Only when you call it, set by the skill itself",
      more: (n) => `Show ${n} more`,
      and: " and ",
      preview: (ais, name) => `From the next session you open with sideby on, ${ais} no longer sees ${name}. You can still call it.`,
      previewStill: (ais, many) => `${ais} still ${many ? "see" : "sees"} it.`,
      previewNone: (ais, many) => `${ais} still ${many ? "see" : "sees"} it, so this only marks it in your list.`,
      previewBack: (ais, name) => `From the next session you open with sideby on, ${ais} sees ${name} again and may use it by itself.`,
      previewBackNone: "This only takes the mark off in your list.",
      cancel: "Cancel",
      saving: "Saving…",
      moved: "Added to “Only when you call it”.",
      movedBack: "Taken out of “Only when you call it”.",
      undo: "Undo",
      failed: (name) => `Could not save, so nothing changed for ${name}. Try again.`,
      undoFailed: "Could not undo. Try again.",
      lookFailed: "sideby did not respond, so nothing changed. Try again.",
      gone: (name) => `${name} is no longer here, so nothing changed.`,
      aiOnly: (name) => `${name} is only for the AI, and you cannot call it, so nothing changed.`,
      old: "Your version of sideby is too old for this. Run this in a terminal, then try again:"
    },
    less: "Show less",
    auto: "Auto",
    cutOff: "Cannot tell which tab is active here, so clicking a skill only copies it.",
    anywhere: {
      offer: "In this chat, skills run only at the start of a message.",
      turnOn: "Let skills run anywhere",
      ask: "To let skills run anywhere, sideby will add one setting to ~/.gemini/config/hooks.json. It works in every Antigravity session on this computer. Your messages are not changed.",
      change: "See the change",
      add: "Add setting",
      notNow: "Not now",
      busy: "Saving…",
      on: "On. Skills now run anywhere in a message, also in chats already open.",
      off: "Setting removed. Skills run only at the start of a message again.",
      undo: "Undo",
      failed: "Could not update the setting. Nothing was changed.",
      again: "Try again"
    },
    emptyTitle: "No skills yet",
    emptyText: "Ask your AI to write a skill, or add one with this command:",
    noMatchTitle: (q2) => `No skills match “${q2}”`,
    noMatchText: "Try another word.",
    clear: "Clear search",
    errorTitle: "Could not load skills",
    errorText: "sideby did not respond. Wait a moment, then click Try again.",
    "error old": "Your version of sideby is too old. Run the command below in a terminal to update it, then click Try again.",
    "error missing": "sideby was not found. Run the command below in a terminal to install it, then click Try again.",
    retry: "Try again"
  },
  zh: {
    search: "搜索技能",
    paste: () => "已复制",
    first: () => "已复制，请粘贴到消息最开头",
    limited: () => "Orca 已限制连点，稍后再试",
    copying: () => "正在复制…",
    inserting: () => "正在填入…",
    pick: () => "请在 Chat 的列表中选中技能",
    copied: (_2, call) => `已复制 ${call}`.trim(),
    "no-host": () => "已复制，没找到 AI，请粘贴到 AI 里",
    "waits-for-you": () => "已复制，AI 在等你，先回复它",
    "screen-unreadable": () => "已复制，没找到输入框，请稍后粘贴",
    "in-progress": () => "已复制，终端正在输入，再点一次",
    "no-skill": () => "已复制，当前 AI 没有这个技能",
    "no-answer": () => "可能已填入，先看一下输入框",
    "not-copied": () => "复制失败，再点一次",
    otherForm: (call) => `复制 ${call} 给其他 AI 用`,
    mostUsed: "最常用",
    recent: "最近安装",
    workflow: "流程",
    workflowFailed: "没切换成功，再试一次。",
    words: {
      "My workflow": "我的流程",
      "Idea to ship": "从想法到上线",
      Steps: "步骤",
      Clarify: "理清想法",
      "Write a spec": "写需求说明",
      Plan: "定计划",
      "Split into tasks": "拆任务",
      "Set up a worktree": "建工作目录",
      Build: "动手写",
      "Fix a bug": "修 bug",
      Review: "审查",
      "Check it works": "验证",
      Ship: "提交发布",
      "Look back": "回顾"
    },
    manual: {
      title: "只在你点的时候用",
      hint: "AI 看不到这些技能，不占位置，也不会误用。",
      front: (ai) => `${ai} 仍会看到这些技能，你照样能点。`,
      still: (ai) => `${ai} 仍会看到它`,
      own: "技能自己设定的",
      make: "只在我点的时候用",
      makeTip: "只在我点的时候用：AI 不再看到这个技能，你照样能点它。",
      back: "让 AI 也能用",
      backTip: "只在你点的时候用。点一下，让 AI 也能用。",
      ownMark: "只在你点的时候用，技能自己设定的",
      more: (n) => `显示其余 ${n} 个`,
      and: "、",
      preview: (ais, name) => `从 sideby 下次打开的会话起，${ais} 看不到 ${name}，你照样能点它。`,
      previewStill: (ais) => `${ais} 仍会看到它。`,
      previewNone: (ais) => `${ais} 仍会看到它，这只是在列表里做个标记。`,
      previewBack: (ais, name) => `从 sideby 下次打开的会话起，${ais} 又能看到 ${name}，也可能自己用它。`,
      previewBackNone: "这只是去掉列表里的标记。",
      cancel: "取消",
      saving: "正在保存…",
      moved: "已加到「只在你点的时候用」。",
      movedBack: "已从「只在你点的时候用」移出。",
      undo: "撤销",
      failed: (name) => `没保存成功，${name} 没有变。再试一次。`,
      undoFailed: "没能撤销，再试一次。",
      lookFailed: "sideby 没有响应，什么都没有改。再试一次。",
      gone: (name) => `${name} 已经不在了，什么都没有改。`,
      aiOnly: (name) => `${name} 只给 AI 用，你不能直接点它，所以什么都没有改。`,
      old: "已安装的 sideby 版本太旧，还不能这样做。在终端里运行下面的命令，再试一次："
    },
    less: "收起",
    auto: "自动",
    cutOff: "无法识别当前所在的标签页，点击技能只会复制。",
    anywhere: {
      offer: "在这个聊天里，技能只在消息开头生效。",
      turnOn: "让技能在任意位置生效",
      ask: "为了让技能在任意位置生效，sideby 会在 ~/.gemini/config/hooks.json 里添加一条设置，对本机所有 Antigravity 会话有效，不会改动你的消息。",
      change: "查看改动",
      add: "添加设置",
      notNow: "暂不",
      busy: "正在保存…",
      on: "已开启，技能写在消息任意位置都能生效，已打开的聊天也一样。",
      off: "已移除这条设置，技能又只在消息开头生效。",
      undo: "撤销",
      failed: "没能更新设置，没有改动任何内容。",
      again: "重试"
    },
    emptyTitle: "还没有技能",
    emptyText: "让 AI 写一个技能，或运行这条命令添加：",
    noMatchTitle: (q2) => `没有找到「${q2}」`,
    noMatchText: "换个词试试。",
    clear: "清空搜索",
    errorTitle: "无法加载技能",
    errorText: "sideby 没有响应。请稍后再点击「重试」。",
    "error old": "已安装的 sideby 版本太旧了。请在终端里运行下面的命令更新，再点击「重试」。",
    "error missing": "没找到 sideby。请在终端里运行下面的命令安装，再点击「重试」。",
    retry: "重试"
  }
};
var FIX2 = { old: "sideby update", missing: "npm install -g sideby" };
var CJK = /[\u3400-\u9fff]/;
var pending = (say) => say === "copying" || say === "inserting";
var copyHint = (say) => !pending(say) && !["no-answer", "not-copied", "pick"].includes(say);
function createSkillsView({ el: el2, svgIcon: svgIcon2, morph: morph2, request, insertSkill, zh, opened, mostUsed }) {
  const t = TEXT[zh ? "zh" : "en"];
  const dayForm = new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", { month: "short", day: "numeric" });
  const dayOf = (iso) => {
    const [y2, m2, d] = (iso ?? "").slice(0, 10).split("-").map(Number);
    return d ? dayForm.format(new Date(y2, m2 - 1, d)) : "";
  };
  let list2 = null;
  let tries2 = 0;
  let canInsert = typeof insertSkill === "function";
  let front = { family: "", chat: false, terminal: false, chatKey: void 0, cutOff: false, fresh: false };
  let stay = 0;
  let heard = { worker: "", seq: 0, list: 0 };
  const ended = /* @__PURE__ */ new Set();
  function isRunning(worker) {
    if (!worker || worker === heard.worker) return true;
    if (ended.has(worker)) return false;
    if (heard.worker) ended.add(heard.worker);
    heard = { worker, seq: 0, list: 0 };
    return true;
  }
  function isNewest({ workerId, frontSeq }) {
    if (!isRunning(workerId)) return false;
    if (!frontSeq) return true;
    if (frontSeq < heard.seq) return false;
    heard.seq = frontSeq;
    return true;
  }
  window.addEventListener("blur", () => {
    last.left = true;
  });
  let shown = false;
  let picked = 0;
  let timer = null;
  const open = /* @__PURE__ */ new Set();
  const said = /* @__PURE__ */ new Map();
  const hush = /* @__PURE__ */ new Map();
  const hints = /* @__PURE__ */ new Map();
  const input = el2("input", {
    class: "sb-search-input",
    type: "search",
    placeholder: t.search,
    "aria-label": t.search,
    autocomplete: "off",
    spellcheck: "false",
    oninput: () => {
      picked = 0;
      draw();
      box.scrollTop = 0;
    },
    onkeydown: (ev) => {
      if (ev.isComposing || ev.keyCode === 229) return;
      const found = hits();
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        if (!found.length) return;
        ev.preventDefault();
        picked = Math.max(0, Math.min(found.length - 1, picked + (ev.key === "ArrowDown" ? 1 : -1)));
        draw();
        box.querySelector(".k-row.sel")?.scrollIntoView({ block: "nearest" });
      } else if (ev.key === "Enter" && found[picked]) {
        ev.preventDefault();
        const s = found[picked];
        const query = input.value;
        const choice = chooseSkill(s, `find ${s.name}`, 0, `search ${s.name}`);
        const mine2 = last;
        void choice.then((got) => {
          if (got?.say === null && last === mine2 && mine2.stay === stay && mine2.place === list2?.place && input.value === query)
            search2("");
        });
      }
    }
  });
  const wipe = el2(
    "button",
    {
      class: "search-clear",
      type: "button",
      hidden: true,
      title: t.clear,
      "aria-label": t.clear,
      onclick: () => {
        search2("");
        input.focus();
      }
    },
    svgIcon2("clear", 12)
  );
  const box = el2("div", { class: "k-list" });
  const foot = el2(
    "div",
    { class: "k-foot" },
    el2("div", { class: "k-fold-in" }, el2("div", { class: "k-foot-line" }, t.cutOff))
  );
  let anywhere = { at: "" };
  let footSays = "";
  let footHeld = false;
  async function setAnywhere(params) {
    const buttons = [...foot.querySelectorAll("button")];
    footHeld = foot.contains(document.activeElement);
    for (const b of buttons) b.disabled = true;
    if (buttons[0]) buttons[0].textContent = t.anywhere.busy;
    footSays = "";
    const got = await request("skills.anywhere", params).catch(() => null);
    anywhere = got?.ok ? { at: params.undo ? "off" : "on", undo: got.changed === true } : { at: "failed", why: got?.why, params };
    if (got?.list) take(got.list);
    drawFoot();
  }
  async function askAnywhere() {
    const got = await request("skills.anywhere", {}).catch(() => null);
    if (got?.list) take(got.list);
    anywhere = !got?.ok ? { at: "failed", why: got?.why } : got.diff ? { at: "ask", diff: got.diff } : { at: "on" };
    drawFoot();
  }
  function anywhereLine() {
    const a = t.anywhere;
    const go = (at2) => () => {
      anywhere = { at: at2 };
      drawFoot();
    };
    const row2 = (text4, ...buttons) => [
      el2("p", { class: "k-foot-text" }, text4),
      el2(
        "div",
        { class: "k-acts" },
        buttons.map(([label, run]) => el2("button", { class: "k-btn", type: "button", onclick: run }, label))
      )
    ];
    if (anywhere.at === "ask") {
      const [text4, acts] = row2(a.ask, [a.add, () => setAnywhere({ apply: true })], [a.notNow, go("later")]);
      const change = el2(
        "details",
        { class: "k-foot-diff" },
        el2("summary", {}, a.change),
        el2("pre", {}, anywhere.diff)
      );
      return [text4, change, acts];
    }
    if (anywhere.at === "on")
      return row2(a.on, ...anywhere.undo ? [[a.undo, () => setAnywhere({ undo: true })]] : []);
    if (anywhere.at === "off") return row2(a.off, [a.turnOn, askAnywhere]);
    if (anywhere.at === "failed") {
      const { params } = anywhere;
      return row2(anywhere.why || a.failed, [a.again, params ? () => setAnywhere(params) : askAnywhere]);
    }
    return row2(a.offer, [a.turnOn, askAnywhere]);
  }
  function drawFoot() {
    const some = list2?.ok && list2.skills.length > 0;
    const cannotTell = front.cutOff && !canInsert && some;
    const inChat = some && front.chat && front.family === "agy";
    if (list2?.anywhere && anywhere.at === (list2.anywhere.agy ? "off" : "on")) anywhere = { at: "" };
    const offer = inChat && (list2.anywhere?.agy === false ? anywhere.at !== "later" : anywhere.at !== "");
    const wasOpen = foot.classList.contains("open");
    foot.className = cannotTell || offer ? "k-foot open" : "k-foot";
    const says = cannotTell ? "cutOff" : offer ? JSON.stringify(anywhere) : footSays;
    if (says === footSays) return;
    footSays = says;
    const line2 = foot.querySelector(".k-foot-line");
    const fold3 = line2.parentElement;
    const was = line2.offsetHeight;
    const held2 = footHeld || line2.contains(document.activeElement);
    footHeld = false;
    line2.replaceChildren(...cannotTell ? [t.cutOff] : anywhereLine());
    if (held2) line2.querySelector("button")?.focus({ preventScroll: true });
    const to = line2.offsetHeight;
    if (wasOpen && was !== to && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      fold3.animate?.([{ height: `${was}px` }, { height: `${to}px` }], { duration: 160, easing: "ease-out" });
  }
  const live = el2("p", { class: "k-live", role: "status" });
  const node2 = el2(
    "section",
    { class: "sb-skills", hidden: true, "aria-label": t.search },
    el2(
      "div",
      { class: "sb-search-area" },
      el2("div", { class: "sb-search-box" }, svgIcon2("search", 13.5), input, wipe)
    ),
    box,
    foot,
    live
  );
  const hits = () => {
    const q2 = input.value.trim();
    if (!list2?.ok || !q2) return [];
    const as = (tag) => t.words[tag] ? [tag, t.words[tag]] : [tag];
    const rows = mine() ? list2.skills : list2.skills.map((s) => ({ ...s, tags: (s.tags ?? []).flatMap(as) }));
    return findSkills(rows, q2);
  };
  function search2(q2) {
    input.value = q2;
    picked = 0;
    draw();
  }
  let spoken = "";
  function announce() {
    const now = said.get(spoken);
    const word = now && list2?.ok ? sayOf(now) : moveWord();
    if (live.textContent !== word) live.textContent = word;
  }
  function tell(at2, say, { quiet, ...more } = {}) {
    clearTimeout(hush.get(at2));
    hush.delete(at2);
    if (!say && !said.has(at2)) return;
    if (say) {
      if (!quiet) spoken = at2;
      said.set(at2, { say, ...more });
      if (!pending(say))
        hush.set(
          at2,
          setTimeout(() => tell(at2), SAID_MS2[say] ?? REASON_MS)
        );
    } else said.delete(at2);
    const hint = hints.get(at2);
    if (hint?.node) {
      const word = say ? sayOf(said.get(at2)) : "";
      hint.node.className = word ? "k-say said" : "k-say";
      hint.node.textContent = word || hint.normal;
      if (word) hint.node.setAttribute("title", word);
      else hint.node.removeAttribute("title");
    }
    announce();
  }
  let last = { id: "", row: "", at: 0 };
  let presses = 0;
  function pressed(id, row2, action) {
    const { terminal, chatKey, fresh } = front;
    const seen = { stay, place: list2?.place, terminal, chatKey, family: fresh ? front.family : "" };
    last = { id, row: row2, n: ++presses, at: Date.now(), ...seen };
    waitFor(last, action);
    return last;
  }
  function waitFor(mine2, action) {
    mine2.timer = setTimeout(() => {
      if (last === mine2 && mine2.stay === stay && mine2.place === list2?.place)
        tell(mine2.row, action, { n: mine2.n });
    }, PROGRESS_MS);
  }
  const sameTarget = () => last.stay === stay && last.place === list2?.place && last.terminal === front.terminal && (front.chatKey === void 0 || last.chatKey === front.chatKey) && (!last.family || !front.family || last.family === front.family);
  const isRecent = (id) => last.id === id && !last.failed && Date.now() - last.at < DOUBLE_MS;
  const hasNewer = (at2, n) => said.get(at2)?.n > n;
  let clip = 0;
  function copied(n, at2) {
    if (n < clip) return;
    clip = n;
    for (const [row2, { say }] of said) {
      if (row2 !== at2 && copyHint(say)) tell(row2);
    }
  }
  function stampSeen(mine2, got, asked) {
    if (asked === stay && mine2.chatKey === void 0 && got?.chatKey !== void 0) {
      mine2.chatKey = got.chatKey;
      mine2.terminal = got.terminal === true;
      mine2.family = got.family ?? mine2.family;
    }
  }
  async function ask(id, method, params, at2, call = "") {
    const withinWindow = last.stay === stay && isRecent(id);
    if (withinWindow && !last.left && sameTarget()) {
      last.at = Date.now();
      return void 0;
    }
    const typing = method === "skills.use" && front.terminal;
    return send(
      pressed(id, at2, typing ? "inserting" : "copying"),
      method,
      withinWindow ? { ...params, again: true } : params,
      call
    );
  }
  async function send(mine2, method, params, call = "") {
    const { row: at2, n } = mine2;
    const got = await request(method, params).catch(
      (err) => err?.code === "rate_limited" ? { say: "limited", copied: false } : null
    ) ?? { say: "no-answer" };
    clearTimeout(mine2.timer);
    mine2.failed = got.say === "not-copied" || got.say === "limited";
    stampSeen(mine2, got, mine2.stay);
    if (last === mine2 && mine2.stay === stay && got.family !== void 0 && isNewest(got)) {
      if (got.family !== front.family) {
        front.family = got.family;
        draw();
      }
    }
    if (got.copied ?? !["not-copied", "replaced", "no-answer"].includes(got.say)) copied(n, at2);
    if (mine2.stay === stay && mine2.place === list2?.place && (last === mine2 || last.row !== at2) && !hasNewer(at2, n)) {
      const say = mine2.limited && got.say === "paste" ? "limited" : got.say;
      if (anywhere.at === (say === "first" ? "later" : "on")) {
        anywhere = { at: "" };
        drawFoot();
      }
      const gone = say === "replaced" || n < clip && copyHint(say);
      tell(at2, gone ? null : say, { call, n, quiet: last !== mine2 });
    }
    return got;
  }
  let routed = Promise.resolve();
  function terminalAtClick() {
    const target = request("skills.front", { atClick: true }).catch(() => null);
    const end = Promise.withResolvers();
    const timer2 = setTimeout(end.resolve, RETRY_QUIET_MS);
    const before = routed;
    routed = Promise.all([before, end.promise]).then(() => {
    });
    return {
      ready: Promise.race([Promise.all([before, target]), end.promise]),
      release() {
        clearTimeout(timer2);
        end.resolve();
      }
    };
  }
  async function chooseSkill(s, at2, detail, id = `use ${at2}`) {
    const origin = {
      originPlace: list2.place ?? "",
      originChat: front.chatKey ?? "",
      originFamily: front.fresh ? front.family : ""
    };
    if (!canInsert) return ask(id, "skills.use", { name: s.name, ...origin }, at2);
    const withinWindow = last.stay === stay && isRecent(id);
    const newPress = last.left && (front.terminal || detail === 1);
    if (withinWindow && !last.coalesces && !newPress && sameTarget()) {
      last.at = Date.now();
      return void 0;
    }
    const mine2 = pressed(id, at2, "inserting");
    const asked = stay;
    const turn2 = front.fresh ? terminalAtClick() : null;
    let res;
    try {
      const reply = await insertSkill(s.name);
      mine2.coalesces = reply?.coalescesSkillClicks === true;
      res = { got: reply?.inserted };
    } catch (err) {
      res = { code: err?.code };
      mine2.limited = res.code === "rate_limited";
    }
    const refusedHost = REFUSED.includes(res.code);
    const check = turn2 && (res.code === "unavailable" || refusedHost) && Date.now() - mine2.at < RETRY_QUIET_MS;
    const target = check ? (await turn2.ready)?.[1]?.terminalKey : "";
    turn2?.release();
    clearTimeout(mine2.timer);
    const latest = last === mine2;
    if (res.got === "skill" || res.got === "text") {
      if (asked === stay && mine2.place === list2?.place && !hasNewer(at2, mine2.n) && (latest || last.row !== at2))
        tell(at2, res.got === "text" ? "pick" : null, { n: mine2.n, quiet: !latest });
      void request("skills.use", { name: s.name, inserted: true, mirror: latest, ...origin }).then(
        (got) => {
          stampSeen(mine2, got, asked);
          if (got?.copied) copied(mine2.n, at2);
        },
        () => {
        }
      );
      return { say: res.got === "text" ? "pick" : null };
    }
    if (refusedHost) {
      canInsert = false;
      draw();
    }
    const forTerminal = target && asked === stay && mine2.place === list2?.place && Date.now() - mine2.at < RETRY_QUIET_MS;
    if (!latest && !forTerminal) {
      if (said.get(at2)?.n === mine2.n) tell(at2);
      return { say: "replaced" };
    }
    waitFor(mine2, forTerminal ? "inserting" : "copying");
    return send(mine2, "skills.use", {
      name: s.name,
      ...forTerminal ? { terminalKey: target } : { copyOnly: true },
      ...forTerminal && withinWindow ? { again: true } : {},
      ...!latest ? { mirror: false } : {},
      ...origin
    });
  }
  const press = (run) => (ev) => {
    run();
    if (ev.detail) void request("skills.back").catch(() => {
    });
  };
  function formsOf(s) {
    const all2 = Object.entries(s.calls);
    const short = all2.filter(([, c]) => !c.startsWith("/skill:"));
    const forms = short.length ? short : all2;
    const main = all2.find(([id]) => id === front.family) ?? forms.find(([, c]) => c[0] === "/") ?? forms[0];
    return { call: main[1], other: forms.find(([, c]) => c[0] !== main[1][0]) };
  }
  const sayOf = ({ say, call }) => (t[say] ?? t["no-answer"])(list2.paste, call ?? "");
  function row(s, at2, { label, aside, day, more, sel, tag, mark, line: line2 = s.hint } = {}) {
    const { call, other } = formsOf(s);
    const now = said.get(at2);
    const word = now ? sayOf(now) : "";
    const about = !zh && CJK.test(line2 ?? "") ? s.description ?? line2 : line2;
    const note = s.manualBy && !mark ? tag ?? markOf(s) : "";
    const normal = label && !aside ? call : about || " ";
    hints.set(at2, { normal });
    const say = el2(
      "span",
      { class: word ? "k-say said" : "k-say", key: at2, title: word || null },
      word || normal
    );
    return el2(
      "div",
      { class: `k-row${sel ? " sel" : ""}`, key: at2 },
      el2(
        "button",
        {
          class: label ? "k-go one" : "k-go",
          type: "button",
          title: label ? about ?? "" : null,
          onclick: (ev) => {
            const sel2 = window.getSelection?.();
            if (sel2?.type === "Range" && String(sel2).trim()) return;
            void chooseSkill(s, at2, ev.detail);
          }
        },
        label ? [el2("span", { class: "k-name" }, label), say] : [
          el2(
            "span",
            { class: "k-top" },
            el2("span", { class: "k-name" }, call),
            s.auto ? el2("span", { class: "k-tag" }, t.auto) : null,
            note ? el2("span", { class: "k-tag" }, note) : null,
            day ? el2("span", { class: "k-day" }, day) : null
          ),
          say
        ]
      ),
      more ?? null,
      other ? el2(
        "button",
        {
          class: "k-alt",
          type: "button",
          title: t.otherForm(other[1]),
          "aria-label": t.otherForm(other[1]),
          onclick: () => ask(
            `other ${at2}`,
            "skills.copy",
            { name: s.name, family: other[0], originPlace: list2.place ?? "" },
            at2,
            other[1]
          )
        },
        other[1].startsWith("/skill:") ? "/skill:" : other[1][0]
      ) : null,
      eye(s, at2, mark)
    );
  }
  const m = t.manual;
  let move = null;
  let moveTimer = null;
  let going = null;
  const inPart = (at2) => at2.startsWith("manual ");
  const stateOf = (s) => going?.name !== s.name ? "" : going.out ? " gone" : " came";
  function travel(name, out) {
    const trip = { name, out };
    going = trip;
    setTimeout(() => {
      if (going !== trip) return;
      going = null;
      draw();
    }, MOVE_MS2);
  }
  const aisOf = (ids) => ids.map((id) => AI[id] ?? id).join(m.and);
  const stillSeen = (s) => s.hides?.[front.family] === false;
  const markOf = (s) => stillSeen(s) ? m.still(aisOf([front.family])) : s.manualBy === "own" ? m.own : m.title;
  const item = (key, state2, ...kids) => el2("div", { class: `k-item${state2}`, key }, el2("div", { class: "k-item-in" }, kids));
  const line = (s, at2, opts, state2 = "") => item(`item ${at2}`, state2, row(s, at2, opts), askOf(s, at2, state2 === " gone"));
  function eyeIcon(crossed) {
    const svg = svgIcon2("eye", 13);
    if (crossed) {
      const slash = document.createElementNS(svg.namespaceURI, "path");
      slash.setAttribute("d", "M4 3l16 18");
      svg.append(slash);
    }
    return svg;
  }
  function eye(s, at2, mark) {
    const cls = mark && s.manualBy ? "k-eye on" : "k-eye";
    const own3 = mark ? m.ownMark : m.own;
    if (s.manualBy === "own")
      return el2("span", { class: cls, key: "own", role: "img", title: own3, "aria-label": own3 }, eyeIcon(true));
    const manual = Boolean(s.manualBy);
    const label = manual ? m.back : m.make;
    const asks = move?.at === at2 && !move.closed;
    return el2(
      "button",
      {
        class: cls,
        key: "eye",
        type: "button",
        title: manual ? m.backTip : m.makeTip,
        "aria-label": `${label}: ${s.name}`,
        "aria-expanded": String(asks),
        "aria-busy": asks && move.stage === "look" ? "true" : null,
        onclick: press(() => {
          if (!asks) void startMove(s, at2);
          else if (Date.now() - move.opened > DOUBLE_MS) endMove();
        })
      },
      eyeIcon(manual)
    );
  }
  async function startMove(s, at2, again) {
    if (move?.stage === "busy") return;
    if (move && !again) endMove(true);
    clearTimeout(moveTimer);
    const mine2 = again ? { ...move, stage: "look" } : { name: s.name, at: at2, was: Boolean(s.manualBy), stage: "look", opened: Date.now(), id: 0, hid: s.hides };
    move = mine2;
    draw();
    const got = await request("skills.manual", { name: s.name, off: mine2.was, look: true }).catch(() => null);
    if (move !== mine2) return;
    if (got?.ok) turn("ask", { hides: got.hides ?? null, looked: true });
    else turn("failed", { why: got?.why, looked: false });
    draw();
  }
  function turn(view, what) {
    const { past, ...now } = move;
    move = { ...now, ...what, stage: view, view, ...now.view ? { id: now.id + 1, past: now } : {} };
  }
  function endMove(atOnce) {
    if (!move || move.closed || move.stage === "busy") return;
    clearTimeout(moveTimer);
    const shut = { ...move, closed: true };
    const now = list2?.skills?.find((s) => s.name === shut.name);
    if (now && !now.manualBy && inPart(shut.at)) travel(shut.name, true);
    move = atOnce ? null : shut;
    setTimeout(() => {
      if (move !== shut) return;
      move = null;
      draw();
    }, MOVE_MS2);
    draw();
  }
  function endLater(of) {
    moveTimer = setTimeout(() => {
      if (move !== of) return;
      if (box.querySelector(".k-ask:hover, .k-ask:focus-within")) endLater(of);
      else endMove();
    }, UNDO_MS);
  }
  async function save(undo) {
    if (!move || move.stage === "busy" || Date.now() - (move.since ?? 0) < DOUBLE_MS) return;
    clearTimeout(moveTimer);
    const from = move;
    const off = from.was !== undo;
    const hadKeys = box.querySelector(".k-ask")?.contains(document.activeElement);
    move = { ...from, stage: "busy", undo };
    draw();
    const asked = stay;
    const got = await request("skills.manual", { name: from.name, off, undo }).catch(() => null);
    if (got?.ok && asked !== stay) {
      if (shown) void load2();
    } else if (got?.ok) {
      const manual = () => Boolean(list2?.skills?.find((s) => s.name === from.name)?.manualBy);
      const before = manual();
      const fresh = new Map((got.list?.skills ?? []).map((s) => [s.name, s]));
      const now = (s) => {
        const { manualBy, hides, auto } = fresh.get(s.name) ?? { ...s, manualBy: off ? void 0 : "user" };
        return { ...s, manualBy, hides, auto };
      };
      const patched = list2?.ok && (got.list?.place === void 0 || got.list.place === list2.place);
      if (patched) list2 = { ...list2, skills: list2.skills.map((s) => s.name === from.name ? now(s) : s) };
      if (got.list?.ok) take(got.list, asked);
      if (manual() !== before && !inPart(from.at)) travel(from.name, before);
    }
    if (got?.ok && (undo || got.changed === false)) {
      move = { ...move, stage: "done" };
      endMove();
    } else {
      turn(got?.ok ? "done" : "failed", { undo, why: got?.why, since: Date.now() });
      if (got?.ok) endLater(move);
      draw();
    }
    if (hadKeys) box.querySelector(".k-ask .k-btn:enabled")?.focus({ preventScroll: true });
  }
  const failWord = ({ why, name, undo, looked }) => why === "old" ? m.old : why === "gone" || why === "aiOnly" ? m[why](name) : undo ? m.undoFailed : looked === false ? m.lookFailed : m.failed(name);
  const wordOf2 = (mv) => mv.view === "failed" ? failWord(mv) : mv.was ? m.movedBack : m.moved;
  const moveWord = () => move && ["done", "failed"].includes(move.stage) ? wordOf2(move) : "";
  function textOf(s, at2, mv) {
    const { view, was, undo, why } = mv;
    const busy = mv.stage === "busy" || mv.stage === "look";
    const act = (key, text5, main, run) => el2(
      "button",
      { class: main ? "k-btn main" : "k-btn", key, type: "button", disabled: busy, onclick: press(run) },
      text5
    );
    const p = (text5, cls = "k-p") => el2("p", { class: cls }, text5);
    const cancel = act("no", m.cancel, false, () => endMove());
    const acts = (...kids) => el2("div", { class: "k-acts" }, kids);
    if (view === "done")
      return el2(
        "div",
        { class: "k-done" },
        el2("span", null, wordOf2(mv)),
        act("undo", busy ? m.saving : m.undo, false, () => save(true))
      );
    if (view === "failed") {
      const retry2 = () => mv.looked === false ? startMove(s, at2, true) : save(undo);
      return [
        p(wordOf2(mv), "k-bad"),
        why === "old" ? el2("code", { class: "k-code" }, FIX2.old) : null,
        acts(
          why === "gone" || why === "aiOnly" ? null : act("go", mv.stage === "busy" ? m.saving : t.retry, true, retry2),
          cancel
        )
      ];
    }
    const loads = Object.keys(s.calls);
    const hid = loads.filter(
      (id) => was ? mv.hid?.[id] && !mv.hides?.[id] : mv.hides?.[id] ?? CAN_HIDE.includes(id)
    );
    const rest = loads.filter((id) => !hid.includes(id));
    const many = rest.length > 1;
    const text4 = was ? [hid.length ? m.previewBack(aisOf(hid), s.name) : m.previewBackNone] : hid.length ? [m.preview(aisOf(hid), s.name), rest.length ? m.previewStill(aisOf(rest), many) : null] : [m.previewNone(aisOf(rest), many)];
    return [
      text4.filter(Boolean).map((x2) => p(x2)),
      acts(
        act("go", busy ? m.saving : was ? m.back : m.make, true, () => save(false)),
        cancel
      )
    ];
  }
  function askOf(s, at2, leaves) {
    const mine2 = move?.at === at2 && move.name === s.name && move.view ? move : null;
    if (s.manualBy === "own" && !mine2) return null;
    const texts = mine2 && [
      item(`text ${mine2.id}`, mine2.past ? " came" : "", textOf(s, at2, mine2)),
      mine2.past ? item(`text ${mine2.past.id}`, " gone", textOf(s, at2, mine2.past)) : null
    ];
    return fold2(
      `ask ${at2}`,
      Boolean(mine2) && (!mine2.closed || leaves),
      mine2 ? el2("div", { class: "k-ask" }, texts) : null
    );
  }
  node2.addEventListener("keydown", (ev) => {
    if (ev.isComposing || ev.keyCode === 229 || ev.key !== "Escape") return;
    if (move && move.stage !== "busy") {
      ev.preventDefault();
      ev.stopPropagation();
      const at2 = document.activeElement?.closest?.(".k-item:has(> .k-item-in > .k-row)");
      endMove();
      at2?.querySelector(".k-eye")?.focus({ preventScroll: true });
    } else if (input.value) {
      ev.preventDefault();
      ev.stopPropagation();
      search2("");
      input.focus({ preventScroll: true });
    }
  });
  let startsOpen = null;
  function manualPart() {
    const held2 = (s) => move?.name === s.name && inPart(move.at);
    const here = list2.skills.filter((s) => s.manualBy || held2(s) || going?.name === s.name);
    const chosen = (s) => s.manualBy !== "own";
    const all2 = [...here.filter(chosen), ...here.filter((s) => !chosen(s))];
    const count = all2.filter((s) => s.manualBy).length;
    if (startsOpen?.place !== list2.place) startsOpen = { place: list2.place, open: count <= FEW_MANUAL };
    if (!all2.length) return null;
    const still = all2.every(stillSeen);
    const isOpen = open.has("manual");
    const extra = !isOpen && all2.length > FEW_MANUAL && all2.slice(0, FEW_MANUAL).some((s) => s.name === going?.name) ? 1 : 0;
    const draws = (s, i) => {
      const tag = s.manualBy === "own" ? m.own : "";
      const state2 = stateOf(s) || (extra && i === FEW_MANUAL ? going.out ? " came" : " gone" : "");
      return line(s, `manual ${s.name}`, { tag: still || !stillSeen(s) ? tag : markOf(s) }, state2);
    };
    const rest = count - FEW_MANUAL;
    const node3 = part(
      "manual",
      m.title,
      count,
      startsOpen.open,
      [
        still ? el2("p", { class: "k-hint", key: "front" }, m.front(aisOf([front.family]))) : null,
        all2.slice(0, FEW_MANUAL + extra).map(draws),
        all2.length > FEW_MANUAL ? item(
          "more",
          rest < 1 ? " gone" : rest === 1 && going && !going.out ? " came" : "",
          el2(
            "button",
            {
              class: "k-more all",
              type: "button",
              "aria-expanded": String(isOpen),
              onclick: press(() => {
                if (!open.delete("manual")) open.add("manual");
                draw();
              })
            },
            isOpen ? t.less : m.more(Math.max(1, rest))
          ),
          fold2("manual rest", isOpen, all2.slice(FEW_MANUAL + extra).map(draws))
        ) : null
      ],
      m.hint
    );
    return item("part manual", all2.length === 1 ? stateOf(all2[0]) : "", node3);
  }
  const fold2 = (key, isOpen, kids) => el2(
    "div",
    { class: isOpen ? "k-fold open" : "k-fold", key: `fold ${key}` },
    el2("div", { class: "k-fold-in" }, kids)
  );
  function step(names, n, at2) {
    const all2 = n.skills.map((k2) => names.get(k2)).filter(Boolean);
    const [first, ...rest] = all2;
    if (!first) return [];
    const isOpen = open.has(at2);
    const own3 = (s) => s.description && (!zh || CJK.test(s.description));
    const about = (s) => own3(s) && all2.some((x2) => x2 !== s && x2.hint === s.hint) ? s.description : s.hint;
    const more = rest.length ? el2(
      "button",
      {
        class: "k-more",
        type: "button",
        "aria-expanded": String(isOpen),
        onclick: press(() => {
          if (!open.delete(at2)) open.add(at2);
          draw();
        })
      },
      isOpen ? t.less : `+${rest.length}`
    ) : null;
    return [
      line(first, `${at2} ${first.name}`, { label: n.label, more, mark: true }),
      rest.length ? fold2(
        at2,
        isOpen,
        rest.map((s) => line(s, `${at2} ${s.name}`, { line: about(s), mark: true }))
      ) : null
    ];
  }
  const mine = () => list2.workflows?.find((w2) => w2.id === list2.workflow)?.own !== false;
  const said1 = (text4, own3) => own3 ? text4 : t.words[text4] ?? text4;
  function part(key, title, count, dflt, body, tip) {
    const isOpen = opened(key) ?? dflt;
    return el2(
      "section",
      { class: "k-sec", key: `part ${key}` },
      el2(
        "h3",
        null,
        el2(
          "button",
          {
            class: isOpen ? "k-part open" : "k-part",
            type: "button",
            title: tip,
            "aria-expanded": String(isOpen),
            onclick: press(() => {
              opened(key, !isOpen);
              draw();
            })
          },
          el2("span", { class: "k-chev" }, svgIcon2("chevDown", 12)),
          el2("span", { class: "k-part-name" }, title),
          el2("span", { class: "k-count" }, String(count))
        )
      ),
      fold2(key, isOpen, el2("div", { class: "k-card" }, body))
    );
  }
  const flow3 = (names) => list2.flow.map(
    (b, bi) => part(
      JSON.stringify([list2.workflow, b.branch]),
      b.branch ? said1(b.branch, mine()) : t.words.Steps ?? "Steps",
      b.steps.reduce((n, nodes) => n + nodes.length, 0),
      bi === 0,
      b.steps.map((nodes, si) => {
        const lines = nodes.flatMap(
          (n, ni) => step(names, { ...n, label: said1(n.label, mine()) }, `${list2.workflow} ${bi} ${si} ${ni}`)
        );
        return el2(
          "div",
          { class: "k-step", key: `${si}` },
          b.steps.length > 1 ? el2("span", { class: "k-no" }, String(si + 1)) : null,
          el2("div", { class: "k-nodes" }, lines)
        );
      })
    )
  );
  let choosing = "";
  let chooseSay = "";
  async function choose(id) {
    if (choosing || id === list2.workflow) return;
    choosing = id;
    chooseSay = "";
    draw();
    const asked = stay;
    const got = await request("skills.workflow", { id }).catch(() => null);
    if (asked !== stay) {
      if (got?.ok && shown) void load2();
      return;
    }
    choosing = "";
    if (got?.ok) take(got, asked);
    else chooseSay = t.workflowFailed;
    draw();
  }
  function chooser() {
    const all2 = list2.workflows ?? [];
    const intro = chooseSay || list2.flowIntro;
    if (all2.length < 2 && !intro) return null;
    const now = choosing || list2.workflow;
    return el2(
      "div",
      { class: "k-flow", key: "workflow" },
      all2.length > 1 && el2(
        "label",
        { class: "k-pick" },
        el2("span", null, t.workflow),
        el2(
          "select",
          { onchange: (ev) => void choose(ev.target.value) },
          all2.map(
            (w2) => el2("option", { value: w2.id, selected: w2.id === now }, said1(w2.name, w2.own && w2.id !== "mine"))
          )
        ),
        el2("span", { class: "k-chev" }, svgIcon2("chevDown", 12))
      ),
      intro ? el2("p", { class: "k-intro" }, intro) : null
    );
  }
  function idle() {
    const names = new Map(list2.skills.map((s) => [s.name, s]));
    if (list2.ranked)
      mostUsed(
        list2.skills.filter((s) => s.used).slice(0, MOST_USED).map((s) => s.name)
      );
    const used = mostUsed().map((k2) => names.get(k2)).filter(Boolean);
    const card = (rows) => el2("div", { class: "k-card" }, rows);
    if (!list2.flow.length && !used.length)
      return [
        el2(
          "section",
          { class: "k-sec", key: "all" },
          card(list2.skills.map((s) => line(s, `all ${s.name}`, { mark: true })))
        ),
        manualPart()
      ];
    const recent = list2.recent.map((k2) => names.get(k2)).filter(Boolean);
    return [
      used.length >= FEW_USED || !list2.flow.length ? part(
        "used",
        t.mostUsed,
        used.length,
        true,
        used.map((s) => line(s, `used ${s.name}`, { label: formsOf(s).call, aside: true, mark: true }))
      ) : null,
      manualPart(),
      list2.flow.length ? [chooser(), flow3(names)] : null,
      recent.length ? part(
        "recent",
        t.recent,
        recent.length,
        !list2.flow.length,
        recent.map((s) => line(s, `recent ${s.name}`, { day: dayOf(s.installedAt), mark: true }))
      ) : null
    ];
  }
  const empty2 = (key, title, text4, code2, action) => el2(
    "div",
    { class: "k-empty", key },
    el2("b", null, title),
    el2("p", { class: "k-text" }, text4),
    code2 ? el2("code", { class: "k-code" }, code2) : null,
    action ?? null
  );
  const button = (text4, run) => el2("button", { class: "k-btn", type: "button", onclick: run }, text4);
  function content3() {
    if (!list2)
      return el2(
        "div",
        { class: "k-bars", key: "bars", "aria-hidden": "true" },
        Array.from({ length: 8 }, () => el2("i"))
      );
    if (!list2.ok)
      return empty2(
        "error",
        t.errorTitle,
        t[`error ${list2.why}`] ?? t.errorText,
        FIX2[list2.why],
        button(t.retry, retry)
      );
    if (!list2.skills.length) return empty2("none", t.emptyTitle, t.emptyText, "npx skills add <owner/repo> -g");
    const q2 = input.value.trim();
    if (!q2) return idle();
    const found = hits();
    if (!found.length)
      return empty2(
        "no-match",
        t.noMatchTitle(q2),
        t.noMatchText,
        null,
        button(t.clear, () => {
          search2("");
          input.focus();
        })
      );
    return el2(
      "section",
      { class: "k-sec", key: "found" },
      el2(
        "div",
        { class: "k-card" },
        found.map((s, i) => line(s, `find ${s.name}`, { sel: i === picked }))
      )
    );
  }
  function draw() {
    wipe.hidden = !input.value;
    if (!shown) return;
    hints.clear();
    morph2(box, el2("div", { class: "k-list" }, content3()));
    for (const node3 of box.querySelectorAll(".k-say")) hints.get(node3._key).node = node3;
    announce();
    drawFoot();
  }
  function clearFeedback() {
    for (const timer2 of hush.values()) clearTimeout(timer2);
    hush.clear();
    said.clear();
    spoken = "";
  }
  function see(got) {
    if (!got || !isNewest(got)) return;
    const next = {
      family: got.family ?? front.family,
      chat: got.chat === true,
      terminal: got.terminal === true,
      chatKey: got.chatKey,
      cutOff: got.cutOff === true,
      fresh: true
    };
    if (JSON.stringify(next) === JSON.stringify(front)) return;
    front = next;
    draw();
  }
  function take({ family, chat, terminal, chatKey, workerId, frontSeq, cutOff, ...got }, asked = stay, opening = false) {
    if (asked !== stay || !isRunning(workerId)) return;
    if (frontSeq && frontSeq < heard.list) return;
    heard.list = frontSeq || heard.list;
    if (opening && !front.fresh && last.stay === stay && last.chatKey === void 0)
      Object.assign(last, { chatKey, terminal: terminal === true, family: family ?? "" });
    if (!got.lost && family !== void 0)
      see({ family, chat, terminal, chatKey, workerId, frontSeq, cutOff });
    if (got.ok) tries2 = 0;
    const same2 = got.place === void 0 || got.place === list2?.place;
    const uncounted = list2?.ranked && !got.ranked && got.workflow === list2.workflow;
    if (list2?.ok && same2 && (!got.ok || uncounted)) return;
    if (JSON.stringify(got) === JSON.stringify(list2)) return;
    if (!same2) clearFeedback();
    list2 = got;
    draw();
  }
  const load2 = (params, opening) => {
    const asked = stay;
    return request("skills.list", params).catch(() => ({ ok: false, lost: true })).then((got) => take(got, asked, opening));
  };
  function poll(got) {
    see(got);
    if (list2?.lost) void load2();
    else if (list2?.ok === false && tries2 < 3) {
      tries2++;
      void load2({ again: true });
    }
  }
  function retry() {
    const slow = setTimeout(() => {
      list2 = null;
      draw();
    }, RETRY_QUIET_MS);
    void load2({ again: true }).then(() => clearTimeout(slow));
  }
  return {
    node: node2,
    take,
    refresh: () => load2(),
    focusSearch: () => {
      input.focus();
      input.select();
    },
    show() {
      shown = true;
      node2.hidden = false;
      stay++;
      front = { ...front, terminal: false, chatKey: void 0, fresh: false };
      choosing = "";
      chooseSay = "";
      if (list2?.ok === false) list2 = null;
      draw();
      void load2(void 0, true);
      timer ??= setInterval(() => {
        if (document.visibilityState === "hidden") return;
        const asked = stay;
        void request("skills.front").then(
          (got) => asked === stay && poll(got),
          () => {
          }
        );
      }, FRONT_MS);
    },
    hide() {
      shown = false;
      node2.hidden = true;
      clearFeedback();
      stay++;
      clearInterval(timer);
      timer = null;
    }
  };
}

// start.js
var START_TEXT = {
  zh: {
    title: "新建 AI 会话",
    whyExpiring: (when) => `额度 ${when} 后重置，先用掉`,
    whyRoom: "每个会话额度最宽裕",
    whyTight: "额度都快用完，这个剩最多",
    whyUnknown: "暂无额度信息",
    allUsed: (label, when) => `额度都用完了，${when} 后 ${label} 先恢复`,
    noneSignedIn: "暂无已登录账号",
    running: (n) => `${n} 个运行中`,
    shared: (labels) => `和 ${labels} 登录的是同一账号，共用一份额度`,
    modelSpent: (model) => `这个账号的 ${model} 额度用完了，其他模型还能用`,
    apiFold: (n) => `按量付费 API (${n})`,
    openTip: (label) => `用 ${label} 新建会话`,
    opened: (label) => `已用 ${label} 新建会话`,
    hint: "点击 + 在当前工作区打开新标签页",
    noWorkspace: "请先打开工作区，再新建会话",
    failed: "读取账号失败",
    loading: "正在读取账号…",
    retry: "重试",
    refreshTip: (ai) => `刷新 ${ai} 额度`,
    signIn: "登录",
    resetsIn: (when) => `${when} 后重置`
  },
  en: {
    title: "New AI session",
    whyExpiring: (when) => `resets in ${when}, use first`,
    whyRoom: "most quota per session",
    whyTight: "all low, most quota left",
    whyUnknown: "no quota info yet",
    allUsed: (label, when) => `All used up, ${label} back in ${when}`,
    noneSignedIn: "No accounts signed in",
    running: (n) => `${n} running`,
    shared: (labels) => `Shares one quota with ${labels} (same login)`,
    modelSpent: (model) => `No ${model} quota left on this account, but other models still work`,
    apiFold: (n) => `Pay-per-use API (${n})`,
    openTip: (label) => `Open a new session with ${label}`,
    opened: (label) => `Opened session with ${label}`,
    hint: "+ opens a new tab in the current workspace",
    noWorkspace: "Open a workspace first to start a session",
    failed: "Couldn't load accounts",
    loading: "Loading accounts…",
    retry: "Retry",
    refreshTip: (ai) => `Refresh ${ai} quota`,
    signIn: "Sign in",
    resetsIn: (when) => `Resets in ${when}`
  }
};
var START_FRESH_MS = 2e4;
var START_STALE_MS = 5 * 6e4;
var FIRST_WAIT_MS = 2e3;
var LOOK_MS2 = 2e3;
var LOOKS = 30;
function startTabs(families, agyChat) {
  const ids = families.filter((f) => agyChat || f.opens !== "chat").map((f) => f.family);
  return agyChat && !ids.includes("agy") ? [...ids, "agy"] : ids;
}
function startTab(tabs, families, kept) {
  if (tabs.includes(kept)) return kept;
  return families.find((f) => f.auto && tabs.includes(f.family))?.family ?? tabs[0] ?? "";
}
function autoLine(text4, family, until) {
  const { auto, back, accounts } = family;
  if (auto) {
    if (auto.why === "expiring") return text4.whyExpiring(until(auto.resetsAt));
    if (auto.why === "tight") return text4.whyTight;
    return auto.why === "most-room" ? text4.whyRoom : text4.whyUnknown;
  }
  if (back) return text4.allUsed(back.label, until(back.at));
  return accounts.some((a) => a.state === "signed-out") ? text4.noneSignedIn : "";
}
function startRow(el2, svgIcon2, r) {
  const pct = r.pct ?? null;
  return el2(
    "div",
    {
      class: `agy-row${r.auto ? " agy-auto-row" : ""}${r.active ? " active" : ""}${r.kb ? " kb-focus" : ""}${r.unusable ? " is-disabled" : ""}${r.limited && !r.unusable ? " is-limited" : ""}`,
      role: "option",
      "aria-selected": String(Boolean(r.active)),
      "aria-disabled": r.unusable ? "true" : null,
      "data-agy-idx": r.idx >= 0 ? String(r.idx) : null,
      "data-agy-val": r.value,
      "data-agy-label": r.label,
      title: r.tip || null,
      onmouseenter: () => r.idx >= 0 && r.onHover(r.idx),
      onclick: (ev) => {
        ev.stopPropagation();
        r.onPick();
      }
    },
    el2(
      "div",
      { class: "agy-row-main" },
      el2("span", { class: "agy-name", text: r.label }),
      r.tag ? el2("span", { class: "agy-next-tag", text: r.tag }) : null,
      r.sub ? el2("span", { class: "agy-auto-sub", text: r.sub, title: r.sub }) : null
    ),
    r.auto ? null : el2(
      "div",
      { class: "agy-row-data" },
      r.reset ? el2("span", { class: `agy-reset${r.limited ? " danger" : ""}`, text: r.reset }) : null,
      r.word ? el2("span", { class: "agy-state-word", text: r.word }) : [
        pct !== null ? el2(
          "span",
          { class: "agy-bar", "aria-hidden": "true" },
          el2("span", { class: `agy-bar-fill ${r.tone}`, style: { width: `${pct}%` } })
        ) : el2("span", { class: "agy-bar is-empty", "aria-hidden": "true" }),
        el2("span", {
          class: `agy-pct${r.tone === "ok" ? "" : ` ${r.tone}`}`,
          text: pct !== null ? `${pct}%` : "—"
        })
      ]
    ),
    el2(
      "div",
      { class: "agy-row-ops" },
      r.check ? el2(
        "span",
        { class: "agy-check-slot", "aria-hidden": "true" },
        r.active ? svgIcon2("check", 12.5) : null
      ) : null,
      r.action ? el2("button", {
        class: "btn btn-sm start-act",
        type: "button",
        text: r.action.text,
        disabled: r.busy,
        onclick: (ev) => {
          ev.stopPropagation();
          r.action.run();
        }
      }) : el2(
        "button",
        {
          class: `agy-plus-btn${r.launching ? " spinning" : ""}`,
          type: "button",
          disabled: r.busy || !r.canLaunch,
          title: r.plusTip,
          "aria-label": r.plusTip,
          onclick: (ev) => {
            ev.stopPropagation();
            r.onPlus();
          }
        },
        svgIcon2(r.launching ? "loader" : "plus", 13)
      )
    )
  );
}
function foldedNote(el2, memo, text4, build) {
  const was = memo.text;
  memo.text = text4;
  if (!text4 && !was) return null;
  const fold2 = el2(
    "div",
    { class: was ? "sb-fold open" : "sb-fold" },
    el2("div", { class: "sb-fold-in" }, build(text4 || was, Boolean(text4)))
  );
  if (Boolean(text4) !== Boolean(was))
    requestAnimationFrame(() => {
      void fold2.offsetHeight;
      fold2.classList.toggle("open", Boolean(text4));
    });
  return fold2;
}
function createStartView({
  el: el2,
  svgIcon: svgIcon2,
  logo,
  request,
  text: text4,
  until,
  popup,
  redraw,
  close,
  isOpen,
  busyElsewhere,
  where,
  kept,
  keep,
  takeChat
}) {
  let families = [];
  let readAt = 0;
  let reading = null;
  let failed = "";
  let unsupported = false;
  let tab = "";
  let launching = "";
  let refreshing = "";
  let problem = null;
  const problemShown = { text: "" };
  let apiOpen = false;
  let shown = "";
  let answers = 0;
  let triedAt = 0;
  let checking = [];
  let looks = 0;
  let lookTimer = null;
  let step = 0;
  let front = where().cwd ?? "";
  let frontIs = where().id || front;
  let toldAt = -1;
  function moved(cwd, id) {
    const now = cwd || "";
    const is = id || now;
    if (is === frontIs && now === front) return false;
    const stands = toldAt === step && !now;
    front = now;
    frontIs = is;
    step++;
    if (stands) toldAt = step;
    if (now) problem = null;
    return Boolean(now);
  }
  function asking() {
    const at2 = where();
    moved(at2.cwd, at2.id);
    return step;
  }
  function answered(asked, res) {
    if (!res?.none) return false;
    if (asked === asking()) toldAt = step;
    return true;
  }
  function workspace() {
    const told = toldAt === asking();
    return { none: told || !front, told };
  }
  const tabs = (agyChat) => startTabs(families, agyChat);
  const current = (agyChat) => {
    const all2 = tabs(agyChat);
    if (tab && all2.includes(tab)) return tab;
    return isOpen() && all2.includes(shown) ? shown : startTab(all2, families, kept());
  };
  const take = (res) => {
    if (!Array.isArray(res?.families)) return false;
    const newer = Boolean(res.orcaChat) && takeChat(res.orcaChat);
    const before = JSON.stringify([families, checking]);
    families = res.families;
    follow(Array.isArray(res.checking) ? res.checking : []);
    const same2 = !newer && JSON.stringify([families, checking]) === before;
    readAt = Date.now();
    answers++;
    const was = failed;
    failed = "";
    unsupported = false;
    return !same2 || Boolean(was);
  };
  function follow(asked) {
    clearTimeout(lookTimer);
    looks = asked.length ? looks + 1 : 0;
    checking = looks <= LOOKS ? asked : [];
    if (checking.length) lookTimer = setTimeout(() => void read2(true), LOOK_MS2);
  }
  function read2(force = false, looking = false) {
    if (reading) return force ? reading.then(() => read2(true, looking)) : reading;
    if (force) unsupported = false;
    if (unsupported || !force && Date.now() - readAt < START_FRESH_MS) return Promise.resolve();
    clearTimeout(lookTimer);
    const before = answers;
    triedAt = Date.now();
    if (!readAt) setTimeout(() => reading && !readAt && redraw(), FIRST_WAIT_MS + 50);
    reading = request("start.choices", looking ? { looking: true } : {}).catch((err) => ({ error: err instanceof Error ? err.message : "" })).then((res) => {
      reading = null;
      if (answers !== before) return;
      const first = !readAt;
      if (!Array.isArray(res?.families)) follow([]);
      if (res?.unsupported) {
        unsupported = true;
        failed = "";
      } else if (Array.isArray(res?.families)) {
        if (!take(res) && !first) return;
      } else failed = res?.error || text4.failed;
      redraw();
    });
    return reading;
  }
  async function open(target, label) {
    if (launching || busyElsewhere() || workspace().none) return;
    launching = target;
    problem = null;
    redraw();
    const asked = asking();
    const res = await request("start.open", { target }).catch((err) => ({
      ok: false,
      detail: err instanceof Error ? err.message : ""
    }));
    launching = "";
    if (res?.ok) {
      close();
      popup(text4.opened(res.accountLabel || label));
      void read2(true);
    } else if (!answered(asked, res)) problem = { text: res?.detail || res?.error || text4.failed };
    redraw();
  }
  async function signIn(account) {
    if (launching || busyElsewhere()) return;
    launching = account;
    problem = null;
    redraw();
    const res = await request("start.signIn", { account }).catch(() => null);
    launching = "";
    if (res?.ok) close();
    else problem = { text: res?.detail || res?.error || text4.failed };
    redraw();
  }
  async function refresh(family) {
    if (refreshing) return;
    refreshing = family;
    redraw();
    const res = await request("start.refresh", { family }).catch(() => null);
    refreshing = "";
    if (!Array.isArray(res?.families)) popup(res?.error || text4.failed);
    else take(res);
    redraw();
  }
  function strip(agyChat) {
    const all2 = tabs(agyChat);
    const on2 = current(agyChat);
    shown = on2;
    if (all2.length < 2) return null;
    return el2(
      "div",
      { class: "start-tabs", role: "tablist" },
      ...all2.map(
        (id) => el2(
          "button",
          {
            class: `start-tab${id === on2 ? " on" : ""}`,
            type: "button",
            role: "tab",
            "aria-selected": String(id === on2),
            "data-start-tab": id,
            title: logo.title(id),
            "aria-label": logo.title(id),
            onclick: (ev) => {
              ev.stopPropagation();
              if (id === current(agyChat)) return;
              tab = id;
              problem = null;
              keep(id);
              redraw({ moved: true });
            }
          },
          logo.mark(id)
        )
      )
    );
  }
  const problemNote = () => foldedNote(
    el2,
    problemShown,
    problem?.text ?? "",
    (said, live) => el2(
      "div",
      { class: "agy-banner danger agy-err-banner", role: live ? "alert" : null },
      el2("div", { class: "agy-banner-msg", text: said })
    )
  );
  function failNote() {
    return el2(
      "div",
      { class: "start-note", role: "alert" },
      el2("span", { text: failed || (reading ? text4.loading : text4.failed) }),
      el2("button", {
        class: "btn btn-sm",
        type: "button",
        text: text4.retry,
        disabled: Boolean(reading),
        onclick: (ev) => {
          ev.stopPropagation();
          void read2(true);
          redraw();
        }
      })
    );
  }
  function body(id, { kb, onHover }) {
    const f = families.find((x2) => x2.family === id);
    if (!f) return [failNote()];
    let idx = 0;
    const busy = Boolean(launching) || busyElsewhere();
    const { none, told } = workspace();
    const folder = !none;
    const row = (a) => {
      const out = a.state === "signed-out";
      const full = a.state === "full";
      const can = !out && !full && folder;
      const at2 = can ? idx++ : -1;
      const reset = a.resetsAt ? until(a.resetsAt) : "";
      const tone = full ? "danger" : a.state === "low" || (a.leftPercent ?? 100) < 20 ? "warn" : "ok";
      const go = () => can && void open(a.ref, a.label);
      return startRow(el2, svgIcon2, {
        idx: at2,
        kb: at2 >= 0 && at2 === kb,
        value: a.ref,
        label: a.label,
        sub: a.running ? text4.running(a.running) : "",
        unusable: out,
        limited: full,
        pct: a.leftPercent,
        tone,
        word: a.state === "api" ? "API" : "",
        reset: tone !== "ok" && reset ? text4.resetsIn(reset) : "",
        tip: [
          a.sharedWith ? text4.shared(a.sharedWith.join(", ")) : "",
          a.modelSpent ? text4.modelSpent(a.modelSpent) : "",
          reset ? text4.resetsIn(reset) : ""
        ].filter(Boolean).join(" · "),
        busy,
        canLaunch: can,
        launching: launching === a.ref,
        plusTip: text4.openTip(a.label),
        action: out ? { text: text4.signIn, run: () => void signIn(a.ref) } : null,
        onHover,
        onPick: go,
        onPlus: go
      });
    };
    const own3 = f.accounts.filter((a) => a.state !== "api");
    const api = f.accounts.filter((a) => a.state === "api");
    const autoAt = f.auto && folder ? idx++ : -1;
    const goAuto = () => autoAt >= 0 && void open(id, f.auto.label);
    const line = autoLine(text4, f, until);
    const auto = own3.length ? startRow(el2, svgIcon2, {
      auto: true,
      idx: autoAt,
      kb: autoAt >= 0 && autoAt === kb,
      value: id,
      label: f.auto ? `Auto → ${f.auto.label}` : "Auto",
      sub: line,
      tip: line,
      active: Boolean(f.auto),
      unusable: !f.auto,
      busy,
      canLaunch: autoAt >= 0,
      launching: launching === id,
      plusTip: text4.openTip(f.auto?.label ?? "Auto"),
      onHover,
      onPick: goAuto,
      onPlus: goAuto
    }) : null;
    const apiShown = apiOpen || !own3.length;
    return [
      failed ? failNote() : null,
      problemNote(),
      el2(
        "div",
        { class: "agy-kb-box", tabindex: "-1", role: "listbox", "aria-label": text4.title },
        auto,
        auto ? el2("div", { class: "agy-sep" }) : null,
        el2(
          "div",
          { class: "agy-list" },
          ...own3.map(row),
          api.length && own3.length ? el2(
            "button",
            {
              class: `start-api${apiShown ? " open" : ""}`,
              type: "button",
              "aria-expanded": String(apiShown),
              onclick: (ev) => {
                ev.stopPropagation();
                apiOpen = !apiOpen;
                redraw({ moved: true });
              }
            },
            el2("span", { class: "start-api-mark", "aria-hidden": "true" }, svgIcon2("chevDown", 11)),
            el2("span", { text: text4.apiFold(api.length) })
          ) : null,
          ...apiShown ? api.map(row) : []
        )
      ),
      el2("div", {
        class: told ? "agy-hint told" : "agy-hint",
        role: told ? "alert" : null,
        text: folder ? text4.hint : text4.noWorkspace
      })
    ].filter(Boolean);
  }
  return {
    read: read2,
    refresh,
    strip,
    body,
    tabs,
    current,
    show(id) {
      tab = id;
    },
    /** ADR-0153: the button names the next account, so its answer is read again once it is five minutes old. */
    keepFresh() {
      if (Date.now() - Math.max(triedAt, readAt) > START_STALE_MS) void read2();
    },
    open,
    signIn,
    launching: () => launching,
    problemNote,
    workspace,
    moved,
    asking,
    answered,
    opened() {
      step++;
      problem = null;
      problemShown.text = "";
      shown = "";
      looks = 0;
      void read2(!unsupported, true);
    },
    family: (id) => families.find((x2) => x2.family === id),
    refreshing: () => refreshing,
    checking: (id) => checking.includes(id),
    // WHY: opened before its first answer the menu would hold one AI and then grow; a slow answer holds it up this long at most.
    settled: () => Boolean(readAt || failed || unsupported || triedAt && Date.now() - triedAt > FIRST_WAIT_MS),
    failed: () => Boolean(failed),
    reading: () => Boolean(reading),
    legacy: () => unsupported,
    failNote
  };
}

// app.js
var orca = globalThis.orca;
var LANG_KEY = "sideby.orcaPanel.lang";
var LOCALE_KEY = "sideby.orcaPanel.locale";
var LOCALE_MS = 1e3;
var readKept = (key) => {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
};
var writeKept = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
  }
};
var savedLang = () => readKept(LANG_KEY);
var orcaSpoke = Promise.withResolvers();
var listens = orca?.on?.("theme", orcaSpoke.resolve);
var localeIn = !listens || orca.locale !== globalThis.navigator?.language;
if (localeIn) orcaSpoke.resolve();
else orca.host.call("editor.readTypography").then(orcaSpoke.resolve, orcaSpoke.resolve);
var localeCame = orcaSpoke.promise.then(() => {
  localeIn = true;
  if (listens) writeKept(LOCALE_KEY, orca.locale);
});
if (!localeIn) await Promise.race([localeCame, new Promise((r) => setTimeout(r, LOCALE_MS))]);
var isZh = (saved) => (orca?.locale ? panelLang("", "", (localeIn ? "" : readKept(LOCALE_KEY)) || orca.locale) : panelLang(saved, "", globalThis.navigator?.languages?.[0] ?? "")) === "zh";
var ZH = isZh(savedLang());
document.documentElement.lang = ZH ? "zh-CN" : "en";
void localeCame.then(() => {
  if (listens && readKept(LOCALE_KEY) === orca.locale && isZh(savedLang()) !== ZH) location.reload();
});
var PREFS_KEY = "sideby.orcaPanel.prefs.v2";
var PAGE_SIZE = 40;
var READER_CLIP = 3e3;
var READER_LRU_MAX = 16;
var SEARCH_DEBOUNCE_MS = 120;
var INDEX_POLL_MS = 2200;
var AGE_TICK_MS = 15e3;
var POPOVER_EXIT_MS = 115;
var LIVE_HOLD_MS = 5 * 6e4;
var FRONT_ASK_MS = 1e3;
var FRONT_LOST_MS = 5e3;
var KEPT_PREFS_MS = 800;
var SIDEBY_URL = "https://github.com/Adonis0123/sideby";
var INSTALL_COMMAND = "npm install -g sideby";
var FIND_KEY = /mac/i.test(globalThis.navigator?.platform ?? "") ? "⌘F" : "Ctrl+F";
var STR = ZH ? {
  skills: "技能",
  chipTip: (call, hint) => hint ? `发送 ${call}：${hint}` : `发送 ${call}`,
  chipTo: (call, title) => `把 ${call} 发给 ${title}`,
  chipSending: (call) => `正在发送 ${call}…`,
  chipSent: (call) => `已发送 ${call}`,
  chipWhy: {
    ended: "没有发送：会话已结束",
    guessed: "没有发送：认不准是哪个会话，请自己输入",
    changed: "没有发送：会话有了新变化，先看一眼再发",
    "not-in-orca": "没有发送：它不在 Orca 终端里",
    "this-session": "没有发送：这是发起操作的会话",
    "shared-terminal": "没有发送：同一个终端里有两个会话",
    "not-supported": "没有发送：这个 AI 暂不支持",
    "no-skill": "没有发送：这个会话里没有这个 skill",
    busy: "没有发送：它正在工作",
    "waits-for-you": "没有发送：它在等你回答",
    "state-unknown": "没有发送：不确定它是否已完成，先看一眼",
    "input-not-empty": "没有发送：输入框里有没发出的字",
    "screen-unreadable": "没有发送：看不到输入框，先打开这个会话",
    "in-progress": "没有发送：正在往这个会话里输入",
    "send-failed": "没有发送：Orca 没有收下，打开会话再试",
    old: "没有发送：先更新 sideby，再重启 Orca",
    "no-answer": "可能已发送，先打开会话确认，别重复点",
    "not-started": "已填入但没有开始，打开会话按回车"
  },
  history: "历史",
  running: "运行中",
  searchPh: "搜索提问、标题、分支、目录…",
  clearSearch: "清空搜索",
  here: "本工作区",
  scopeAll: "全部",
  scopeHere: "当前工作区",
  scopeHereShort: "本工作区",
  scopeAttn: "待处理",
  closedChip: "最近关闭",
  closedShort: "已关闭",
  closedTip: "按关闭时间排列已关闭的会话，正在运行的不显示。",
  closedAt: (t) => `${t}关闭`,
  closedUnknown: "没有记录到关闭时间，这里是最后活动时间。",
  closedNoneTitle: "近 30 天没有关闭过会话",
  closedNoneDesc: "关闭的会话会出现在这里，可以重新打开。",
  closedNoMatch: "没有符合当前搜索或筛选的已关闭会话",
  sinceToday: "今天",
  since7d: "近 7 天",
  since30d: "近 30 天",
  sinceAll: "全部时间",
  timeRange: "时间范围",
  findIn: "在对话中查找",
  grpProject: "按项目",
  grpCategory: "按分类",
  grpDay: "按时间",
  grpFamily: "按 AI",
  grpAccount: "按账号",
  grpNone: "不分组",
  filter: "筛选",
  advFilter: "高级筛选",
  reset: "重置",
  allAi: "全部 AI",
  allAccounts: "全部账号",
  account: "账号",
  toolsOpt: "同时扫描工具输出（异步）",
  scriptsOpt: "包含脚本与 SDK 会话",
  rebuild: "重建索引",
  rebuilding: "已触发重建索引",
  sourcesSum: (a, s) => `已索引 ${a} 个账号，${s.toLocaleString()} 条`,
  allProjects: "全部项目",
  noCategory: "未分类",
  noProject: "其他目录",
  noProjectTip: "临时目录，或已删除且找不到所属仓库的目录",
  showMore: (n) => `再显示 ${n} 条`,
  other: "其他",
  dayToday: "今天",
  dayYesterday: "昨天",
  dayWeek: "最近 7 天",
  dayMonth: "最近 30 天",
  dayOlder: "更早",
  jump: "跳转 ↗",
  resume: "恢复",
  reopen: "重新打开",
  reopenTip: "在 Orca 里重新打开这段对话，历史记录都在，可以直接接着聊。",
  reopened: (bot) => `已在 ${bot} 的标签栏里重新打开，历史记录都还在。`,
  reopenRefused: "Orca 无法重新打开这段对话。请确认 Orca 已打开后重试，也可以在终端恢复。",
  justEnded: "这个会话已经结束",
  openErr: {
    group: "这个 Bot 是在群聊里说的，请从 Orca 左侧栏打开那个群",
    folder: "Orca 只能从左侧栏打开这个文件夹",
    chat: "Orca 没能打开这个 Bot 对话，请从 Orca 左侧栏打开"
  },
  started: "已启动",
  opening: "打开中…",
  chat: "Chat",
  copy: "复制",
  copyAi: "复制给 AI",
  copyCmd: "复制恢复命令",
  copyId: "复制 ID",
  copyCode: "复制代码",
  viewConv: "预览记录",
  openChat: "在 Orca Chat 打开",
  openTerm: "在终端恢复",
  openOrcaTab: "跳转标签页 ↗",
  openOrcaWs: "切到工作区 ↗",
  switchedTab: "已切到 Orca 标签页",
  switchedWs: (name) => name ? `已切到工作区 ${name}` : "已切到 Orca 工作区",
  outsidePreview: "该会话运行在 Orca 外部，已打开只读预览",
  restart: "重启空闲会话",
  sendMsg: "发送消息…",
  more: "更多操作",
  back: "返回",
  findPh: "在当前对话中高亮关键词…",
  close: "关闭",
  loadEarlier: "加载更早消息",
  firstShown: "已显示最早消息",
  readOnly: "只读预览",
  showAll: "展开全文",
  preambleLabel: "编排指令头",
  preambleShow: "展开",
  preambleHide: "收起",
  you: "你",
  toolsRun: (n, list2) => list2 ? `调用了 ${n} 次工具：${list2}` : `调用了 ${n} 次工具`,
  emptyReaderTitle: "选择任意会话预览对话",
  emptyReaderDesc: "用 ↑ / ↓ 切换，Enter 阅读，双击或 ⌘Enter 直接在 Orca 跳转或恢复",
  sleepingPreviewDesc: "这个 Orca 对话正在休眠，打开后发一条消息就会醒来。",
  sleepingLast: "它最后说",
  liveHits: "运行中命中",
  histHits: "历史会话命中",
  liveAttn: "等你处理",
  liveNew: "新回复",
  newReply: "新回复",
  newWord: "新回复",
  next: "先看",
  nextTip: "先去等你处理的会话，没有就去下一条新回复（按 N 也行）",
  nothingNext: "现在没有等你处理的会话，也没有新回复",
  markAllRead: "全部已读",
  markRead: "标为已读",
  markUnread: "标为未读",
  markedRead: (n) => `已把 ${n} 条标为已读`,
  undo: "撤销",
  whyHost: "等你回答",
  whyDecision: "等你决定",
  whyUrgent: "等你批准",
  whyDeferred: "留给你处理",
  whyApprove: "有消息待批准",
  whyPaste: "有消息待粘贴",
  moreWaiting: (n) => `另有 ${n} 件`,
  liveHere: "当前工作区",
  liveOther: "其他工作区",
  liveSleeping: "休眠 Chat",
  grpStatus: "按状态",
  groupBy: "分组方式",
  foldAll: "全部收起",
  openAll: "全部展开",
  nNew: (n) => `${n} 条新回复`,
  nAsleep: (n) => `${n} 个已休眠的 Chat`,
  markGroup: (n) => `把这 ${n} 条新回复标为已读`,
  needsYou: "等你处理",
  working: "运行中",
  idle: "空闲",
  sleeping: "休眠",
  currentTag: "当前",
  nowTip: "你现在在 Orca 里看的就是它，点一下在列表里找到它",
  nowNoAi: "这个标签页里没有 AI",
  nowNew: "这个会话还没进列表",
  nowCutOff: "Orca 没说这里打开的是哪个标签页",
  outsideOrca: "Orca 外部",
  dirGone: "目录已删",
  msgs: (n) => `${n} 条`,
  kids: (n) => `+${n} 子会话`,
  loadMore: "加载更多",
  widenAll: "搜全部时间",
  clearFilters: "清除筛选",
  tryTools: "同时扫工具输出",
  browseHistory: "浏览历史会话",
  liveErrTitle: "暂时无法加载运行中的会话",
  noLiveTitle: "没有运行中的会话",
  noLiveDesc: "用 sideby run 启动 AI，或在 Orca 中新开 Chat 后会自动显示在这里。",
  noScopeTitle: "当前范围下没有运行中会话",
  noScopeDesc: "切回「全部」查看其他工作区的运行中会话。",
  showAllLive: "查看全部",
  noHistTitle: "没有匹配的历史会话",
  elsewhereTitle: "当前工作区不在 sideby 这一边",
  elsewhereDesc: "它在另一台机器或另一个 WSL 发行版上，这里没有它的历史会话。清除筛选可以看其他会话。",
  noHistDesc: "在任意 AI 里开始对话，或放宽时间范围与筛选条件即可看到历史会话。",
  noAccountsTitle: "还没找到 AI 工具",
  noAccountsDesc: "在这台电脑上用一次 Claude Code、Codex、Grok、pi 或 Antigravity，再按「刷新」，会话就会出现在这里。",
  indexingBar: (d, t) => t ? `正在建立历史索引 ${d} / ${t}…` : "正在建立历史索引…",
  toolsScanning: (d, t) => t ? `正在扫描工具输出 ${d} / ${t}…` : "正在启动工具输出扫描…",
  toolsDone: (n) => `扫描完成，命中 ${n} 条`,
  stop: "停止",
  refreshTip: "刷新会话",
  fullTip: "在 Orca 浏览器打开完整 sideby #sessions",
  fullOpened: "已在 Orca 浏览器打开完整 sideby 面板",
  agyAuto: "Auto",
  agyNext: "Next",
  agyHint: "原生 + New Chat 遵循默认路由，点右侧 + 仅本次单开",
  agyLaunchAutoTip: "按 Auto 新开空对话",
  agyLaunchOnceTip: (label) => `仅本次用 ${label} 新开对话`,
  agyLaunchedAuto: (label) => `已用 ${label} 新开对话，默认仍为 Auto`,
  agyLaunchedPinned: (label, def) => `已用 ${label} 新开对话，默认仍为 ${def}`,
  agyLaunchedSingle: (label) => `已用 ${label} 新开对话`,
  agySwitchAuto: "切回 Auto",
  agyPinnedLowMsg: (label, pct) => pct !== null ? `当前固定账号 ${label} 余量仅剩 ${pct}%` : `当前固定账号 ${label} 余量告急`,
  agyPinnedLimitedMsg: (label) => `当前固定账号 ${label} 额度已耗尽`,
  agySetup: "需配置",
  agyConflict: "冲突",
  agySignedOut: "已登出",
  agyLimited: "已耗尽",
  agyStateOut: "登出",
  agyStateDis: "已禁用",
  agyStateLim: "受限",
  agyAutoTag: "新标签页标题自动加 [agy00x]",
  agyWarnConflict: "Orca 原生 Antigravity 账号已开启，请先在 Settings → Accounts 关闭",
  agyWarnShim: "新建 Chat 需先运行 sideby orca setup --yes 并重启 Orca",
  agyWarnOut: "主账号 agy:main 在 Orca 中已登出，请运行 sideby login agy:main",
  agyWarnLimited: "所有 Antigravity 账号额度已耗尽，请等待重置或添加账号",
  agyUpdatedAt: (rel) => `${rel}更新`,
  agyUpdatedJustNow: "刚刚更新",
  agyNoQuota: "暂无配额记录",
  agyRefreshTip: "刷新 Antigravity 配额",
  agySettingsTip: "路由设置",
  agyRefreshed: "配额已更新",
  agyCooledDown: "刚刚已刷新，请稍后再试",
  agyResetsIn: (dur) => `${dur} 后重置`,
  agySwitchedDefault: (label) => `默认已切为 ${label}`,
  copySetup: "复制命令",
  copied: "已复制",
  retry: "重试",
  twoCopies: "这个插件同时开了两份。打开 Orca 的「插件」页，关闭或移除 sideby Sessions (local)。",
  setupTitle: "先安装 sideby",
  setupWhat: "sideby 是一个免费的命令行应用，让你的多个 AI 编程账号并排使用。这个面板显示它们的会话。",
  setupHow: "在终端里运行这条命令：",
  setupCopy: "复制安装命令",
  setupThen: "装好后按「刷新」。需要 Node.js 22.18 或更新版本。",
  setupRefresh: "刷新",
  setupChecking: "正在检查…",
  setupStill: "还是没找到 sideby。等安装跑完再刷新；如果刚装好 Node.js，先重启 Orca。",
  setupAbout: "sideby 是什么？",
  sendTitle: "发送消息",
  sendPh: "输入要发给该运行中会话的内容（⌘Enter 发送）…",
  sendBtn: "发送",
  sending: "发送中…",
  sendDelivered: "消息已送达目标会话",
  sendPasteCopied: "已复制粘贴行，请切到目标终端粘贴",
  restartConfirm: "确认重启该空闲会话？",
  restartGo: "立即重启",
  tagChat: (b) => `给标签页加上 [${b}]`,
  rebind: "换个账号打开",
  rebindTip: "这个 Chat 的账号现在用不了，换一个账号继续",
  rebound: (b) => `已换成 ${b}，回到 Chat 重新发送消息即可`,
  rebindFailed: "没能换账号，请点刷新后再试",
  justNow: "刚刚",
  minAgo: (n) => `${n} 分钟前`,
  hAgo: (n) => `${n} 小时前`,
  dAgo: (n) => `${n} 天前`,
  shownOf: (a, b) => `已显示 ${a} / ${b.toLocaleString()} 条`,
  errLoad: "读取会话失败",
  manualCopy: "未能写入剪贴板，请手动复制"
} : {
  skills: "Skills",
  chipTip: (call, hint) => hint ? `Sends ${call}: ${hint}` : `Sends ${call}`,
  chipTo: (call, title) => `Send ${call} to ${title}`,
  chipSending: (call) => `Sending ${call}…`,
  chipSent: (call) => `Sent ${call}`,
  chipWhy: {
    ended: "Not sent: the session has ended",
    guessed: "Not sent: sideby cannot tell which session this is",
    changed: "Not sent: the session changed. Look at it first",
    "not-in-orca": "Not sent: it is not in an Orca terminal",
    "this-session": "Not sent: this session asked for it",
    "shared-terminal": "Not sent: two sessions share its terminal",
    "not-supported": "Not sent: this AI is not supported yet",
    "no-skill": "Not sent: this session does not have the skill",
    busy: "Not sent: it is working",
    "waits-for-you": "Not sent: it waits for your answer",
    "state-unknown": "Not sent: not sure it is done. Look at it first",
    "input-not-empty": "Not sent: something is typed in its input",
    "screen-unreadable": "Not sent: cannot see its input. Open it first",
    "in-progress": "Not sent: something is being typed there now",
    "send-failed": "Not sent: Orca did not take it. Open it and try again",
    old: "Not sent: update sideby, then restart Orca",
    "no-answer": "May have been sent. Check the session first",
    "not-started": "Typed but not started. Open it and press Enter"
  },
  history: "History",
  running: "Running",
  searchPh: "Search prompts, titles, branches…",
  clearSearch: "Clear search",
  here: "Here",
  scopeAll: "All",
  scopeHere: "Workspace",
  scopeHereShort: "Here",
  scopeAttn: "Needs you",
  closedChip: "Recently closed",
  closedShort: "Closed",
  closedTip: "Closed sessions, the last one closed first. Running sessions are not shown.",
  closedAt: (t) => `Closed ${t}`,
  closedUnknown: "When it closed was not recorded. This is its last activity.",
  closedNoneTitle: "No sessions closed in the last 30 days",
  closedNoneDesc: "Sessions you close show up here, so you can reopen them.",
  closedNoMatch: "No closed session matches your search or filters",
  sinceToday: "Today",
  since7d: "7 days",
  since30d: "30 days",
  sinceAll: "All time",
  timeRange: "Time range",
  findIn: "Find in conversation",
  grpProject: "By project",
  grpCategory: "By category",
  grpDay: "By time",
  grpFamily: "By AI",
  grpAccount: "By account",
  grpNone: "Flat",
  filter: "Filter",
  advFilter: "Filters",
  reset: "Reset",
  allAi: "All AIs",
  allAccounts: "All accounts",
  account: "Account",
  toolsOpt: "Also search tool output",
  scriptsOpt: "Include scripts & SDK sessions",
  rebuild: "Rebuild index",
  rebuilding: "Rebuilding History Index…",
  sourcesSum: (a, s) => `${a} accounts, ${s.toLocaleString()} sessions`,
  allProjects: "All projects",
  noCategory: "Uncategorized",
  noProject: "Other folders",
  noProjectTip: "Temporary folders, and removed folders whose repository is not known",
  showMore: (n) => `Show ${n} more`,
  other: "Other",
  dayToday: "Today",
  dayYesterday: "Yesterday",
  dayWeek: "Last 7 days",
  dayMonth: "Last 30 days",
  dayOlder: "Older",
  jump: "Jump ↗",
  resume: "Resume",
  reopen: "Reopen",
  reopenTip: "Reopen this chat in Orca with its full history so you can keep typing.",
  reopened: (bot) => `Reopened in ${bot}’s tab bar with its full history.`,
  reopenRefused: "Orca couldn’t reopen this chat. Make sure Orca is open and try again, or resume it in a terminal.",
  justEnded: "This session has ended.",
  openErr: {},
  started: "Started",
  opening: "Opening…",
  chat: "Chat",
  copy: "Copy",
  copyAi: "Copy for AI",
  copyCmd: "Copy resume command",
  copyId: "Copy ID",
  copyCode: "Copy code",
  viewConv: "Preview",
  openChat: "Open in Orca Chat",
  openTerm: "Resume in terminal",
  openOrcaTab: "Jump to tab ↗",
  openOrcaWs: "Switch workspace ↗",
  switchedTab: "Switched to Orca tab",
  switchedWs: (name) => name ? `Switched to worktree ${name}` : "Switched to Orca workspace",
  outsidePreview: "Running outside Orca — opened read-only preview",
  restart: "Restart idle session",
  sendMsg: "Send message…",
  more: "More actions",
  back: "Back",
  findPh: "Find in conversation…",
  close: "Close",
  loadEarlier: "Load earlier messages",
  firstShown: "Start of conversation",
  readOnly: "Read-only preview",
  showAll: "Show full message",
  preambleLabel: "Orchestration preamble",
  preambleShow: "Show",
  preambleHide: "Hide",
  you: "You",
  toolsRun: (n, list2) => list2 ? `Ran ${n} tool${n === 1 ? "" : "s"}: ${list2}` : `Ran ${n} tool${n === 1 ? "" : "s"}`,
  emptyReaderTitle: "Select a session to read",
  emptyReaderDesc: "Use ↑ / ↓ to move, Enter to read, double-click or ⌘Enter to Jump or Resume in Orca",
  sleepingPreviewDesc: "This Orca chat is asleep. Open it and send a message to wake it.",
  sleepingLast: "It last said",
  liveHits: "Running matches",
  histHits: "Past matches",
  liveAttn: "Needs you",
  liveNew: "New replies",
  newReply: "New reply",
  newWord: "New",
  next: "Next",
  nextTip: "Go to the session that needs you, then to the next new reply (or press N)",
  nothingNext: "No session needs you now, and there are no new replies",
  markAllRead: "Mark all read",
  markRead: "Mark as read",
  markUnread: "Mark as unread",
  markedRead: (n) => `Marked ${n} as read`,
  undo: "Undo",
  whyHost: "Waiting for your answer",
  whyDecision: "Needs a decision",
  whyUrgent: "Needs your OK",
  whyDeferred: "Left for you",
  whyApprove: "Message to approve",
  whyPaste: "Message to paste",
  moreWaiting: (n) => `+${n} more`,
  liveHere: "Current workspace",
  liveOther: "Other workspaces",
  liveSleeping: "Sleeping Chats",
  grpStatus: "By status",
  groupBy: "Group by",
  foldAll: "Collapse all",
  openAll: "Expand all",
  nNew: (n) => `${n} new`,
  nAsleep: (n) => n === 1 ? "1 sleeping chat" : `${n} sleeping chats`,
  markGroup: (n) => n === 1 ? "Mark 1 reply as read" : `Mark ${n} replies as read`,
  needsYou: "Needs you",
  working: "Working",
  idle: "Idle",
  sleeping: "Sleeping",
  currentTag: "Current",
  nowTip: "This is what you are looking at in Orca. Click to find it in the list",
  nowNoAi: "No AI in this tab",
  nowNew: "This session is not in the list yet",
  nowCutOff: "Orca does not say which tab is open here",
  outsideOrca: "Outside Orca",
  dirGone: "Folder gone",
  msgs: (n) => `${n} msgs`,
  kids: (n) => `+${n} sub`,
  loadMore: "Load more",
  widenAll: "Search all time",
  clearFilters: "Clear filters",
  tryTools: "Also search tool output",
  browseHistory: "Browse history",
  liveErrTitle: "Couldn't load running sessions",
  noLiveTitle: "No running sessions",
  noLiveDesc: "Start an AI with sideby run, or open a Chat in Orca, and it shows up here.",
  noScopeTitle: "No sessions in this view",
  noScopeDesc: "Switch back to All to see active sessions across other workspaces.",
  showAllLive: "Show all",
  noHistTitle: "No matching past sessions",
  elsewhereTitle: "This workspace is somewhere else",
  elsewhereDesc: "It is on another machine or WSL distribution than sideby, so its past sessions are not here. Clear the filters to see the others.",
  noHistDesc: "Start a session in any AI tool, or widen the time range and filters to browse past sessions here.",
  noAccountsTitle: "No AI tools found yet",
  noAccountsDesc: "Use Claude Code, Codex, Grok, pi or Antigravity once on this computer, then press Refresh. Its sessions show here.",
  indexingBar: (d, t) => t ? `Building History Index ${d} / ${t}…` : "Building History Index…",
  toolsScanning: (d, t) => t ? `Scanning tool output ${d} / ${t}…` : "Starting tool output scan…",
  toolsDone: (n) => `Scan finished, ${n} match${n === 1 ? "" : "es"}`,
  stop: "Stop",
  refreshTip: "Refresh sessions",
  fullTip: "Open full sideby #sessions in Orca browser",
  fullOpened: "Opened full sideby #sessions in Orca browser",
  agyAuto: "Auto",
  agyNext: "Next",
  agyHint: "Native + New Chat follows default; + opens once without changing it",
  agyLaunchAutoTip: "Open new chat with Auto",
  agyLaunchOnceTip: (label) => `Open new chat with ${label} once`,
  agyLaunchedAuto: (label) => `Opened chat with ${label}, default stays Auto`,
  agyLaunchedPinned: (label, def) => `Opened chat with ${label}, default stays ${def}`,
  agyLaunchedSingle: (label) => `Opened chat with ${label}`,
  agySwitchAuto: "Switch to Auto",
  agyPinnedLowMsg: (label, pct) => pct !== null ? `Pinned ${label} is low (${pct}% left)` : `Pinned ${label} quota is low`,
  agyPinnedLimitedMsg: (label) => `Pinned ${label} is out of quota`,
  agySetup: "Setup needed",
  agyConflict: "Conflict",
  agySignedOut: "Signed out",
  agyLimited: "Limited",
  agyStateOut: "Signed out",
  agyStateDis: "Disabled",
  agyStateLim: "Limited",
  agyAutoTag: "Add [agy00x] to new tab titles",
  agyWarnConflict: "Orca built-in Antigravity account is active; disable it in Settings → Accounts",
  agyWarnShim: "Run sideby orca setup --yes and restart Orca to route new Chats",
  agyWarnOut: "Main agy:main appears signed out in Orca; run sideby login agy:main",
  agyWarnLimited: "All Antigravity accounts are out of quota; wait for reset or add an account",
  agyUpdatedAt: (rel) => `Updated ${rel}`,
  agyUpdatedJustNow: "Updated just now",
  agyNoQuota: "Quota not synced",
  agyRefreshTip: "Refresh Antigravity quota",
  agySettingsTip: "Routing settings",
  agyRefreshed: "Quota updated",
  agyCooledDown: "Refreshed moments ago",
  agyResetsIn: (dur) => `Resets ${dur}`,
  agySwitchedDefault: (label) => `Default switched to ${label}`,
  copySetup: "Copy command",
  copied: "Copied",
  retry: "Try again",
  twoCopies: `Two copies of this plugin are on. Open Orca's Plugins page and switch off or remove "sideby Sessions (local)".`,
  setupTitle: "Install sideby to start",
  setupWhat: "sideby is a free command-line app that runs all your AI coding accounts side by side. This panel shows their sessions.",
  setupHow: "Run this in a terminal:",
  setupCopy: "Copy the install command",
  setupThen: "Then press Refresh. It needs Node.js 22.18 or later.",
  setupRefresh: "Refresh",
  setupChecking: "Checking…",
  setupStill: "sideby is still not found. Let the install finish, then refresh again. If you have just installed Node.js, restart Orca first.",
  setupAbout: "What is sideby?",
  sendTitle: "Send message",
  sendPh: "Write a message for this running session (⌘Enter to send)…",
  sendBtn: "Send",
  sending: "Sending…",
  sendDelivered: "Message delivered to session",
  sendPasteCopied: "Copied paste line — paste it in the target terminal",
  restartConfirm: "Restart this idle session?",
  restartGo: "Restart now",
  tagChat: (b) => `Add [${b}] to tab title`,
  rebind: "Use another account",
  rebindTip: "This Chat's account cannot be used now. Go on with another one.",
  rebound: (b) => `Now opens with ${b}. Send your message in the Chat again.`,
  rebindFailed: "The account was not changed. Press Refresh and try again.",
  justNow: "just now",
  minAgo: (n) => `${n}m ago`,
  hAgo: (n) => `${n}h ago`,
  dAgo: (n) => `${n}d ago`,
  shownOf: (a, b) => `Showing ${a} of ${b.toLocaleString()}`,
  errLoad: "Could not load sessions",
  manualCopy: "Clipboard unavailable — copy manually"
};
var SIDE = SIDE_TEXT[ZH ? "zh" : "en"];
var START = START_TEXT[ZH ? "zh" : "en"];
var HAND = HANDOVER_TEXT[ZH ? "zh" : "en"];
var FAMILY_NAMES = {
  claude: "Claude Code",
  codex: "Codex",
  grok: "Grok",
  agy: "Antigravity",
  pi: "pi"
};
var fmtDate = dateFormatter();
var SVG_NS = "http://www.w3.org/2000/svg";
var explicitHostTheme = null;
function detectThemeFromHost() {
  if (explicitHostTheme === "dark" || explicitHostTheme === "light") return explicitHostTheme;
  const docEl = document.documentElement;
  const attrTheme = (docEl.getAttribute("data-theme") || "").toLowerCase();
  if (attrTheme === "dark" || docEl.classList.contains("dark")) return "dark";
  if (attrTheme === "light" || docEl.classList.contains("light")) return "light";
  const rawBg = getComputedStyle(docEl).getPropertyValue("--orca-background").trim();
  if (rawBg) {
    const probe = document.createElement("span");
    probe.style.cssText = "position:fixed;width:0;height:0;visibility:hidden;pointer-events:none;";
    probe.style.backgroundColor = rawBg;
    document.body.appendChild(probe);
    const computed = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const m = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(
      computed
    );
    if (m && (m[4] === void 0 || Number(m[4]) > 0.05)) {
      const lum = 0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3]);
      return lum < 128 ? "dark" : "light";
    }
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
function syncTheme() {
  const next = detectThemeFromHost();
  if (document.documentElement.dataset.sbTheme !== next) {
    document.documentElement.dataset.sbTheme = next;
  }
}
function normalizeFamily(raw, accountHint = "") {
  const f = String(raw ?? "").trim().toLowerCase();
  if (f === "agy" || f === "antigravity" || f.includes("antigravity")) return "agy";
  if (f === "claude" || f.includes("claude")) return "claude";
  if (f === "codex" || f.includes("codex") || f === "openai") return "codex";
  if (f === "grok" || f.includes("grok")) return "grok";
  if (f === "pi" || f.startsWith("pi-")) return "pi";
  const a = String(accountHint ?? "").trim().toLowerCase();
  if (/^(?:claude:|cc\d)/.test(a)) return "claude";
  if (/^(?:codex:|codex\d)/.test(a)) return "codex";
  if (/^(?:agy:|agy\d)/.test(a)) return "agy";
  if (/^(?:grok:|grok\d)/.test(a)) return "grok";
  if (/^pi:/.test(a)) return "pi";
  return "";
}
var BOILERPLATE_HEAD = /^(?:\[conversation\s+context\s+carried\s+over|please\s+carry\s+out\s+this\s+task\s+from\s+my\s+orca\s+coordinator|you\s+are\s+working\s+inside\s+orca,\s+a\s+multi-agent\s+ide|#\s*never\s+use\s+a\s+local\s+question\s+prompt|your\s+coordinator(?:'s\s+orca\s+session\s+id|\s+receives\s+mail))/i;
function cleanSnippet(raw) {
  if (typeof raw !== "string") return "";
  let s = raw.replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, " ").replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/gi, " ").replace(/<\/?(?:pasted_content|USER_REQUEST)[^>]*>/gi, " ").replace(/^\s*\[Orca sent this automation run\.[^\]]*\]/, " ").replace(/\s+/g, " ").trim();
  if (!s || /^\/[a-z0-9_-]+$/i.test(s)) return "";
  const taskIdx = s.indexOf("=== TASK ===");
  if (taskIdx >= 0) {
    s = s.slice(taskIdx + "=== TASK ===".length).trim();
  } else if (BOILERPLATE_HEAD.test(s)) {
    return "";
  }
  return s;
}
function formatResetDuration(iso) {
  if (typeof iso !== "string" || !iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const diff = ms - Date.now();
  if (diff <= 0) return "";
  if (diff < 6e4) return "1m";
  if (diff < 36e5) return `${Math.ceil(diff / 6e4)}m`;
  if (diff < 864e5) return `${Math.max(1, Math.round(diff / 36e5))}h`;
  return `${Math.max(1, Math.round(diff / 864e5))}d`;
}
function quotaUpdatedLabel(iso) {
  if (typeof iso !== "string" || !iso) return STR.agyNoQuota;
  const rel = whenLabel(iso);
  if (!rel) return STR.agyNoQuota;
  if (rel === STR.justNow) return STR.agyUpdatedJustNow;
  return STR.agyUpdatedAt(rel);
}
function analyzeOrcaChat(oc) {
  const opts = Array.isArray(oc?.options) ? oc.options : [];
  const autoOpt = opts.find((o) => o && o.value === "auto") || null;
  const accounts = opts.filter((o) => o && o.value !== "auto");
  const count = Number(oc?.agyAccountCount) || accounts.length;
  const single = count === 1;
  const mode = !single && oc?.target?.mode === "pinned" ? "pinned" : "auto";
  const isUnusable = (o) => Boolean(o.disabled || o.state === "disabled" || o.state === "signed-out");
  const isLimited = (o) => o.state === "limited" || o.remainingPercent === 0;
  const isLow = (o) => o.state === "low" || isLimited(o) || typeof o.remainingPercent === "number" && Number.isFinite(o.remainingPercent) && o.remainingPercent < 20;
  const allSignedOut = accounts.length > 0 && accounts.every((o) => o.state === "signed-out" || o.disabled || o.state === "disabled") && accounts.some((o) => o.state === "signed-out");
  const allLimited = accounts.length > 0 && accounts.every((o) => isLimited(o) || isUnusable(o)) && accounts.some((o) => isLimited(o));
  const activeOpt = single ? accounts[0] || null : mode === "pinned" ? accounts.find(
    (o) => o.ref === oc?.target?.account || o.value === oc?.target?.value || o.ref === oc?.target?.resolvedAccount || o.value === oc?.target?.resolvedAccount
  ) || null : accounts.find((o) => o.autoPicked) || accounts.find(
    (o) => o.ref === oc?.target?.resolvedAccount || o.value === oc?.target?.resolvedAccount
  ) || autoOpt;
  const autoTargetOpt = accounts.find((o) => o.autoPicked) || accounts.find((o) => o.ref === oc?.target?.resolvedAccount || o.value === oc?.target?.resolvedAccount) || null;
  let issue = null;
  if (oc?.orcaManagedConflict) {
    issue = { kind: "conflict", severity: "warn", badge: STR.agyConflict, msg: STR.agyWarnConflict, cmd: "" };
  } else if (!oc?.shimActive && count > 1) {
    issue = {
      kind: "shim",
      severity: "warn",
      badge: STR.agySetup,
      msg: STR.agyWarnShim,
      cmd: "sideby orca setup --yes"
    };
  } else if (oc?.chatAgySignedOut === true || allSignedOut) {
    issue = {
      kind: "signed-out",
      severity: "danger",
      badge: STR.agySignedOut,
      msg: STR.agyWarnOut,
      cmd: "sideby login agy:main"
    };
  } else if (allLimited) {
    issue = {
      kind: "limited",
      severity: "danger",
      badge: STR.agyLimited,
      msg: STR.agyWarnLimited,
      cmd: ""
    };
  }
  const pinnedLow = !issue && mode === "pinned" && activeOpt && isLow(activeOpt);
  const singleLow = !issue && single && activeOpt && isLow(activeOpt);
  const activeLimited = Boolean(activeOpt && isLimited(activeOpt));
  const sortedAccounts = [...accounts].sort((a, b) => {
    const rank = (o) => {
      if (o.disabled || o.state === "disabled") return 4;
      if (o.state === "signed-out") return 3;
      if (isLimited(o)) return 2;
      if (typeof o.remainingPercent === "number" && Number.isFinite(o.remainingPercent)) return 0;
      return 1;
    };
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 0) {
      const diff = (b.remainingPercent ?? -1) - (a.remainingPercent ?? -1);
      if (diff !== 0) return diff;
    }
    return String(a.label || a.value).localeCompare(String(b.label || b.value));
  });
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
    isUnusable
  };
}
function splitOrchestrationPreamble(raw) {
  if (typeof raw !== "string") return { preamble: "", body: "" };
  const text4 = raw.replace(/\r\n?/g, "\n").replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, "").replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/gi, "").replace(/^\s*<USER_REQUEST>\s*/i, "").replace(/\s*<\/USER_REQUEST>\s*$/i, "").trim();
  const taskMarker = /\n?---+\s*\n=== TASK ===\s*\n?|=== TASK ===\s*\n?/;
  const m = taskMarker.exec(text4);
  if (m && m.index > 80) {
    const pre = text4.slice(0, m.index).replace(/<\/?pasted_content[^>]*>/gi, "").trim();
    const body = text4.slice(m.index + m[0].length).replace(/<\/?pasted_content[^>]*>/gi, "").trim();
    if (pre && body) return { preamble: pre, body };
  }
  const stripped = text4.replace(/<\/?pasted_content[^>]*>/gi, "").trim();
  if (BOILERPLATE_HEAD.test(stripped) && stripped.length > 260) {
    return { preamble: stripped, body: "" };
  }
  return { preamble: "", body: stripped };
}
function bind(node2, type, fn2) {
  node2._on ??= {};
  if (!(type in node2._on)) node2.addEventListener(type, (ev) => node2._on[type]?.(ev));
  node2._on[type] = fn2;
}
var sameKind = (a, b) => a.nodeName === b.nodeName && a._key === b._key && (a.nodeType !== 1 || a.classList[0] === b.classList[0]);
function morph(old, next) {
  if (old.nodeType !== 1) {
    if (old.data !== next.data) old.data = next.data;
    return;
  }
  for (const a of [...old.attributes]) if (!next.hasAttribute(a.name)) old.removeAttribute(a.name);
  for (const a of next.attributes) if (old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value);
  if (old.nodeName === "INPUT" && old.value !== next.value) old.value = next.value;
  for (const type of Object.keys(old._on || {})) if (!next._on?.[type]) old._on[type] = null;
  for (const [type, fn2] of Object.entries(next._on || {})) bind(old, type, fn2);
  old._ageDue = 0;
  old._sig = next._sig;
  morphKids(old, [...next.childNodes]);
}
function morphKids(box, kids) {
  let at2 = box.firstChild;
  for (const kid of kids) {
    let hit = at2;
    while (hit && !sameKind(hit, kid)) hit = hit.nextSibling;
    if (!hit) {
      box.insertBefore(kid, at2);
      continue;
    }
    while (at2 !== hit) {
      const gone = at2;
      at2 = at2.nextSibling;
      gone.remove();
    }
    at2 = hit.nextSibling;
    morph(hit, kid);
  }
  while (at2) {
    const gone = at2;
    at2 = at2.nextSibling;
    gone.remove();
  }
}
function el(tag, attrs, ...kids) {
  const node2 = document.createElement(tag);
  if (attrs) {
    for (const [k2, v2] of Object.entries(attrs)) {
      if (v2 === null || v2 === void 0 || v2 === false) continue;
      if (k2 === "class") node2.className = v2;
      else if (k2 === "text") node2.textContent = String(v2);
      else if (k2 === "key") node2._key = v2;
      else if (k2 === "style" && typeof v2 === "object") Object.assign(node2.style, v2);
      else if (k2.startsWith("on") && typeof v2 === "function") bind(node2, k2.slice(2), v2);
      else node2.setAttribute(k2, v2 === true ? "" : String(v2));
    }
  }
  const append = (item) => {
    if (item === null || item === void 0 || item === false) return;
    if (Array.isArray(item)) {
      for (const sub of item) append(sub);
      return;
    }
    node2.append(item instanceof Node ? item : document.createTextNode(String(item)));
  };
  for (const kid of kids) append(kid);
  return node2;
}
function svgIcon(name, size = 13) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const paths = {
    search: [
      ["circle", { cx: 11, cy: 11, r: 8 }],
      ["line", { x1: 21, y1: 21, x2: 16.65, y2: 16.65 }]
    ],
    clear: [
      ["line", { x1: 18, y1: 6, x2: 6, y2: 18 }],
      ["line", { x1: 6, y1: 6, x2: 18, y2: 18 }]
    ],
    refresh: [
      ["path", { d: "M21 12a9 9 0 1 1-2.64-6.36" }],
      ["polyline", { points: "21 3 21 9 15 9" }]
    ],
    ext: [
      ["path", { d: "M15 3h6v6" }],
      ["path", { d: "M10 14 21 3" }],
      ["path", { d: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" }]
    ],
    chevDown: [["polyline", { points: "6 9 12 15 18 9" }]],
    foldAll: [
      ["polyline", { points: "7 20 12 15 17 20" }],
      ["polyline", { points: "7 4 12 9 17 4" }]
    ],
    openAll: [
      ["polyline", { points: "7 15 12 20 17 15" }],
      ["polyline", { points: "7 9 12 4 17 9" }]
    ],
    filter: [
      ["line", { x1: 4, y1: 6, x2: 20, y2: 6 }],
      ["line", { x1: 7, y1: 12, x2: 17, y2: 12 }],
      ["line", { x1: 10, y1: 18, x2: 14, y2: 18 }]
    ],
    copy: [
      ["rect", { x: 9, y: 9, width: 13, height: 13, rx: 2 }],
      ["path", { d: "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" }]
    ],
    check: [["polyline", { points: "20 6 9 17 4 12" }]],
    more: [
      ["circle", { cx: 12, cy: 12, r: 1 }],
      ["circle", { cx: 19, cy: 12, r: 1 }],
      ["circle", { cx: 5, cy: 12, r: 1 }]
    ],
    back: [["polyline", { points: "15 18 9 12 15 6" }]],
    eye: [
      ["path", { d: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" }],
      ["circle", { cx: 12, cy: 12, r: 3 }]
    ],
    tag: [
      ["path", { d: "M12 20h9" }],
      ["path", { d: "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" }]
    ],
    pin: [
      ["path", { d: "M12 17v5" }],
      [
        "path",
        {
          d: "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"
        }
      ]
    ],
    plus: [
      ["line", { x1: 12, y1: 5, x2: 12, y2: 19 }],
      ["line", { x1: 5, y1: 12, x2: 19, y2: 12 }]
    ],
    settings: [
      ["circle", { cx: 12, cy: 12, r: 3 }],
      [
        "path",
        {
          d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
        }
      ]
    ],
    loader: [["path", { d: "M21 12a9 9 0 1 1-6.219-8.56" }]],
    asks: [
      [
        "path",
        {
          d: "M12 2.5c5.2 0 9.5 3.7 9.5 8.6s-4.3 8.6-9.5 8.6c-1 0-2-.1-2.9-.4L4 21.5l1-4.3c-1.6-1.6-2.5-3.7-2.5-6.1C2.5 6.2 6.8 2.5 12 2.5z",
          fill: "currentColor",
          stroke: "none"
        }
      ],
      ["path", { class: "asks-mark", d: "M9.6 8.9a2.5 2.5 0 1 1 3.5 2.4c-.7.4-1.1.8-1.1 1.6M12 15.6v.01" }]
    ],
    ask: [
      ["path", { d: "M21 11.5a8.4 8.4 0 0 1-12.2 7.5L3 21l2-5.8A8.4 8.4 0 1 1 21 11.5Z" }],
      ["path", { d: "M9.9 9.2a2.2 2.2 0 0 1 4.2.8c0 1.4-2.1 1.7-2.1 3" }],
      ["path", { d: "M12 15.8h.01" }]
    ],
    clock: [
      ["circle", { cx: 12, cy: 12, r: 9 }],
      ["polyline", { points: "12 7 12 12 15.5 14" }]
    ],
    trash: [
      ["path", { d: "M4 7h16" }],
      ["path", { d: "M9 7V4h6v3" }],
      ["path", { d: "M6 7l1 13h10l1-13" }]
    ],
    send: [
      ["path", { d: "M12 19V5" }],
      ["polyline", { points: "6 11 12 5 18 11" }]
    ],
    image: [
      ["rect", { x: 3, y: 4, width: 18, height: 16, rx: 2 }],
      ["circle", { cx: 8.5, cy: 9.5, r: 1.5 }],
      ["path", { d: "M21 16l-5-5L5 20" }]
    ],
    file: [
      ["path", { d: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" }],
      ["path", { d: "M14 3v5h5" }]
    ],
    pencil: [
      ["path", { d: "M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" }],
      ["path", { d: "M14.5 6.5l3 3" }]
    ],
    globe: [
      ["circle", { cx: 12, cy: 12, r: 9 }],
      ["path", { d: "M3 12h18M12 3c5 5.4 5 12.6 0 18M12 3c-5 5.4-5 12.6 0 18" }]
    ],
    spark: [["path", { d: "M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z" }]],
    helper: [
      ["circle", { cx: 9, cy: 8, r: 3.5 }],
      ["path", { d: "M3 20c0-3.6 2.7-6 6-6s6 2.4 6 6M18 8v6M15 11h6" }]
    ],
    plug: [["path", { d: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" }]],
    say: [["path", { d: "M21 14a2 2 0 0 1-2 2H8l-5 4V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" }]],
    camera: [
      [
        "path",
        {
          d: "M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"
        }
      ],
      ["circle", { cx: 12, cy: 12, r: 3 }]
    ],
    stop: [["rect", { x: 7, y: 7, width: 10, height: 10, rx: 1.5, fill: "currentColor" }]],
    terminal: [
      ["polyline", { points: "4 17 10 11 4 5" }],
      ["line", { x1: 12, y1: 19, x2: 20, y2: 19 }]
    ]
  };
  for (const [tag, attrs] of paths[name] || []) {
    const child = document.createElementNS(SVG_NS, tag);
    for (const [k2, v2] of Object.entries(attrs)) child.setAttribute(k2, String(v2));
    svg.appendChild(child);
  }
  return svg;
}
function familyBadge(family, accountHint = "") {
  const norm = normalizeFamily(family, accountHint);
  const wrap = el("span", { class: "fam-icon", title: FAMILY_NAMES[norm] || norm || "AI" });
  const logo = BUILTIN_LOGOS[norm];
  if (logo?.path) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "14");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", logo.color || "currentColor");
    if (logo.fillRule) svg.setAttribute("fill-rule", logo.fillRule);
    svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", logo.path);
    svg.appendChild(p);
    wrap.appendChild(svg);
  } else {
    wrap.appendChild(el("span", { class: "fam-fallback", text: (norm || family || "A").slice(0, 1) }));
  }
  return wrap;
}
function highlightNodes(text4, words2) {
  if (!words2.length) return [text4];
  return highlightParts(text4, words2).map((p) => p.hit ? el("mark", { text: p.text }) : p.text);
}
function compactCount(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "";
  if (n >= 1e3 && root.clientWidth < 380) return `${(n / 1e3).toFixed(1)}k`;
  return n.toLocaleString();
}
function whenLabel(iso) {
  const w2 = historyWhen(iso, Date.now());
  if (!w2) return "";
  if (w2.key === "time.justNow") return STR.justNow;
  if (w2.key === "time.minAgo") return STR.minAgo(w2.n);
  if (w2.key === "time.hAgo") return STR.hAgo(w2.n);
  if (w2.key === "time.dAgo") return STR.dAgo(w2.n);
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const opts = d.getFullYear() === (/* @__PURE__ */ new Date()).getFullYear() ? { month: "short", day: "numeric" } : { dateStyle: "medium" };
  return fmtDate(d, ZH ? "zh-CN" : "en-US", opts);
}
function shortFolder(cwd) {
  if (!cwd) return "";
  const parts = cwd.replace(/\/+$/, "").split("/").filter(Boolean);
  const wt2 = parts.lastIndexOf(".worktrees");
  if (wt2 > 0 && parts.length > wt2 + 1) return `${parts[wt2 - 1]} / ${parts[parts.length - 1]}`;
  return parts[parts.length - 1] ?? cwd;
}
var sideTabsOf = (tabs) => Object.fromEntries(
  Object.entries(tabs && typeof tabs === "object" ? tabs : {}).map(([session, x2]) => [
    session,
    { tabs: Array.isArray(x2?.tabs) ? x2.tabs.map(String) : [], on: String(x2?.on ?? "") }
  ])
);
function loadPrefs(held2) {
  try {
    const raw = JSON.parse(held2 || "{}");
    return {
      mode: raw.mode === "live" ? "live" : "history",
      /** ADR-0140, ADR-0150: the tab that covers the session lists, if any; `skills` is how an older copy kept it. */
      tab: ["", "skills", "side"].includes(raw.tab) ? raw.tab : raw.skills === true ? "skills" : "",
      /** ADR-0150: ids only: the side chats open as tabs by session, and those whose answer was not looked at yet. */
      sideTabs: sideTabsOf(raw.sideTabs),
      sideWait: Array.isArray(raw.sideWait) ? raw.sideWait.slice(-100) : [],
      /** ADR-0150: small choices of a side chat's features, by feature; absent until one is made. */
      sideMore: raw.sideMore && typeof raw.sideMore === "object" ? raw.sideMore : void 0,
      /** ADR-0153: the AI the New session menu was left on. */
      startAi: typeof raw.startAi === "string" ? raw.startAi : "",
      /** ADR-0141: which parts of the Skills list are open, by part, and the names used most last time. */
      skillsOpen: Object.fromEntries(
        Object.entries(raw.skillsOpen ?? {}).filter(([, open]) => typeof open === "boolean")
      ),
      skillsUsed: Array.isArray(raw.skillsUsed) ? raw.skillsUsed : [],
      /** Whether rows had follow-up skills last time: then a line is kept for them before they are read. */
      chips: raw.chips !== false,
      liveScope: ["all", "here", "attn", "new"].includes(raw.liveScope) ? raw.liveScope : "all",
      liveBy: raw.liveBy === "status" ? "status" : "project",
      since: ["today", "7d", "30d", "all"].includes(raw.since) ? raw.since : "30d",
      // WHY: before `view` 2 every saved setting stored the old default, project, also for a user who never chose it.
      groupBy: ["project", "category", "day", "family", "account", "none"].includes(raw.groupBy) && (raw.view === 2 || raw.groupBy !== "project") ? raw.groupBy : "day",
      view: 2,
      onlyHere: raw.onlyHere === true,
      scripts: raw.scripts === true,
      collapsed: raw.collapsed && typeof raw.collapsed === "object" ? raw.collapsed : {},
      catFold: raw.catFold && typeof raw.catFold === "object" ? raw.catFold : {}
    };
  } catch {
    return {
      mode: "history",
      tab: "",
      sideTabs: {},
      sideWait: [],
      startAi: "",
      skillsOpen: {},
      skillsUsed: [],
      chips: true,
      liveScope: "all",
      liveBy: "project",
      since: "30d",
      groupBy: "day",
      view: 2,
      onlyHere: false,
      scripts: false,
      collapsed: {},
      catFold: {}
    };
  }
}
var heldPrefs = () => {
  try {
    return localStorage.getItem(PREFS_KEY) ?? "";
  } catch {
    return "";
  }
};
var held = heldPrefs();
var prefsKnown = Boolean(held);
if (!held) {
  const late = new Promise((r) => setTimeout(r, KEPT_PREFS_MS));
  const got = await Promise.race([
    Promise.resolve().then(() => orca.plugin.request("prefs.load")).catch(() => void 0),
    late
  ]);
  prefsKnown = Boolean(got && !got.error);
  if (got?.prefs) {
    held = JSON.stringify(got.prefs);
    try {
      localStorage.setItem(PREFS_KEY, held);
    } catch {
    }
  }
}
var prefs = loadPrefs(held);
var keepPrefs = () => {
  void orca.plugin.request("prefs.save", { prefs: JSON.parse(JSON.stringify(prefs)) }).catch(() => {
  });
};
function savePrefs() {
  if (!prefsKnown) return;
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
  }
  keepPrefs();
}
if (held.includes('"names"')) savePrefs();
var state = {
  mode: prefs.mode,
  /** ADR-0140: the Skills or the Side Chat view covers the session lists; `mode` keeps the one below it. */
  tab: prefs.tab,
  rowsMovedAt: -1e9,
  liveScope: prefs.liveScope,
  /** ADR-0154: how Running is grouped; the order on screen and which groups began folded, held while the list is open. */
  liveBy: prefs.liveBy,
  liveShown: [],
  liveFold: /* @__PURE__ */ new Map(),
  liveHeads: [],
  /** ADR-0172: the tab in front in Orca, and the group each row stands in, to find that row. */
  front: null,
  frontAsked: false,
  frontAgain: false,
  frontOld: false,
  frontLost: 0,
  liveIn: /* @__PURE__ */ new Map(),
  touchedAt: 0,
  scopeFold: {},
  asleepOpen: /* @__PURE__ */ new Set(),
  query: "",
  since: prefs.since,
  groupBy: prefs.groupBy,
  family: "",
  account: "",
  project: "",
  category: "",
  onlyHere: prefs.onlyHere,
  closed: false,
  scripts: prefs.scripts,
  tools: false,
  snapshot: {
    sessions: [],
    workspaceName: null,
    workspacePath: null,
    project: "",
    orcaChat: null,
    error: null,
    missing: false,
    updatedAt: null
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
  readerFindText: "",
  listScrollTop: 0,
  openPopover: null,
  popoverAnchor: null,
  menuFocusIdx: -1,
  filterAcctOpen: false,
  agySettingsOpen: false,
  agyLaunchingKey: null,
  agyLaunchError: "",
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
  groupBusy: /* @__PURE__ */ new Set(),
  lastDrawnListSig: "",
  lastDrawnHeadSig: "",
  lastDrawnProjSig: ""
};
var readerCache = /* @__PURE__ */ new Map();
function putReaderCache(key, data) {
  readerCache.delete(key);
  readerCache.set(key, data);
  while (readerCache.size > READER_LRU_MAX) {
    readerCache.delete(readerCache.keys().next().value);
  }
}
var root = document.getElementById("app");
var els = null;
var searchTimer = null;
var indexPollTimer = null;
var toastTimer = null;
var popoverHideTimer = null;
var agyTargetSeq = 0;
var liveBySessionId = /* @__PURE__ */ new Map();
function rebuildLiveIndex(sessions) {
  liveBySessionId.clear();
  for (const s of sessions || []) {
    if (!s?.sessionId) continue;
    let list2 = liveBySessionId.get(s.sessionId);
    if (!list2) {
      list2 = [];
      liveBySessionId.set(s.sessionId, list2);
    }
    list2.push(s);
  }
}
function matchLiveSession(row) {
  if (!row?.sessionId) return null;
  if (row._endedAt >= state.snapshot.updatedAt) return null;
  const list2 = liveBySessionId.get(row.sessionId);
  if (!list2?.length) return null;
  const acct = row.account || "";
  const label = row.accountLabel || "";
  if (row.seenRef) return list2.find((s) => s.seenRef === row.seenRef) || null;
  const exact = list2.find(
    (s) => label && (s.account === label || s.accountBadge === label) || acct && (s.account === acct || s.accountBadge === acct)
  );
  if (exact) return exact;
  if (list2.length === 1 && !list2[0].account) return list2[0];
  return null;
}
function canJumpTo(row) {
  return row.action === "open" || row.action === "started" && Boolean(row.hasTab);
}
function resolveHistoryRow(row) {
  if (!row || row._ended) return row;
  const liveMatch = matchLiveSession(row);
  if (!liveMatch) return row;
  if (row.action === "started") row.action = "resume";
  const openKind = liveMatch.openKind || row.openKind || "";
  return {
    ...row,
    live: true,
    liveStatus: liveMatch.status || row.liveStatus || "busy",
    ...openKind ? { openKind } : {},
    action: openKind ? "open" : "elsewhere"
  };
}
function isWide2() {
  return root.clientWidth >= 560;
}
function isLiveViewOnly() {
  return state.mode === "live" && !state.query.trim();
}
function queryWords() {
  return state.query.trim().split(/\s+/).filter(Boolean);
}
var readHere = /* @__PURE__ */ new Set();
var replyKey = (s) => `${s.seenRef} ${s.sessionId} ${s.lastReply?.at || ""}`;
var isNewReply = (s) => s.status !== "needs-you" && s.status !== "busy" && (s.unread === true || s.unread === false && readHere.has(replyKey(s)));
var SEEN_BATCH = 200;
async function markReplies(list2, { undo = false, all: all2 = false } = {}) {
  const hit = list2.filter((s) => s.lastReply?.at && s.unread === !undo);
  if (!hit.length) return;
  const paint = (rows, unread) => {
    const keys2 = new Set(rows.map(replyKey));
    for (const s of state.snapshot.sessions) if (keys2.has(replyKey(s))) s.unread = unread;
    renderHeader();
    renderFilters();
    renderList();
  };
  if (all2) for (const s of list2) readHere.delete(replyKey(s));
  else for (const s of hit) readHere[undo ? "delete" : "add"](replyKey(s));
  const shown = hit.map((s) => ({ ...s }));
  paint(shown, undo);
  const done = [];
  let error = "";
  for (let i = 0; i < shown.length && !error; i += SEEN_BATCH) {
    const part = shown.slice(i, i + SEEN_BATCH);
    const res = await orca.plugin.request("sessions.seen", {
      items: part.map((s) => ({ ref: s.seenRef, sessionId: s.sessionId, at: s.lastReply.at })),
      ...undo ? { undo: true } : {}
    }).catch((err) => ({ ok: false, error: err instanceof Error ? err.message : STR.errLoad }));
    if (res?.ok) done.push(...part);
    else error = res?.error || STR.errLoad;
  }
  if (error) paint(shown.slice(done.length), !undo);
  if (error && !(all2 && done.length)) toast(error);
  else if (all2) {
    toast([STR.markedRead(done.length), error].filter(Boolean).join(ZH ? "。" : ". "), {
      text: STR.undo,
      run: () => void markReplies(
        done.map((s) => ({ ...s, unread: false })),
        { undo: true }
      )
    });
  }
}
function toast(msg, action) {
  if (!els?.toast) return;
  els.toast.replaceChildren(
    el("span", { class: "sb-toast-text", text: msg }),
    ...action ? [
      el("button", {
        class: "sb-toast-btn",
        type: "button",
        text: action.text,
        onclick: () => {
          els.toast.classList.remove("show");
          action.run();
        }
      })
    ] : []
  );
  els.toast.classList.toggle("has-action", Boolean(action));
  els.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(
    () => els.toast.classList.remove("show"),
    action ? 6e3 : Math.min(6e3, 2200 + Math.max(0, msg.length - 40) * 60)
  );
}
var histFold = { project: /* @__PURE__ */ new Set([""]) };
var histOpen = {};
var keysOf = (by, map) => {
  map[by] ||= /* @__PURE__ */ new Set();
  return map[by];
};
var PER_GROUP = 3;
var MAX_LIMIT = 500;
function effectiveGroupBy() {
  if (state.closed) return "day";
  if (state.project || state.onlyHere) return "none";
  if (state.groupBy === "category" && !state.projectCategories) return "day";
  return state.groupBy;
}
function effectiveProjectFilter() {
  if (state.onlyHere && state.snapshot.workspacePath) return state.snapshot.workspacePath;
  return state.project;
}
var hereKey = () => JSON.stringify([state.onlyHere, effectiveProjectFilter(), state.snapshot.workspaceElsewhere === true]);
function matchesLive(s, words2) {
  const liveOnly = isLiveViewOnly();
  if (liveOnly) {
    if (state.liveScope === "here" && !s.inWorkspace) return false;
    if (state.liveScope === "attn" && s.status !== "needs-you") return false;
    if (state.liveScope === "new" && !isNewReply(s)) return false;
  } else {
    if (state.onlyHere && !s.inWorkspace) return false;
    if (state.family && normalizeFamily(s.family, s.account) !== state.family) return false;
    if (state.account && s.account && s.account !== state.account) return false;
  }
  if (!words2.length) return true;
  const hay = [
    s.title,
    s.place,
    s.projectName,
    s.account,
    s.accountBadge,
    s.label,
    s.shortId,
    s.sessionId,
    s.cwd
  ].filter(Boolean).join("\n").toLowerCase();
  return words2.every((w2) => hay.includes(w2.toLowerCase()));
}
function groupLabel(by, g2) {
  if (by === "day") {
    if (g2.key === "today") return STR.dayToday;
    if (g2.key === "yesterday") return STR.dayYesterday;
    if (g2.key === "week") return STR.dayWeek;
    if (g2.key === "month") return STR.dayMonth;
    return STR.dayOlder;
  }
  if (!g2.key) return by === "project" ? STR.noProject : by === "category" ? STR.noCategory : STR.other;
  return g2.label || g2.key;
}
function updateSegThumb(instant = false) {
  if (!els?.seg || !els?.segThumb) return;
  const covers = { skills: els.tabSkills, side: els.tabSide };
  const active = covers[state.tab] ?? (state.mode === "live" ? els.tabLive : els.tabHist);
  if (!active) return;
  if (instant) els.seg.classList.add("no-anim");
  const left = active.offsetLeft;
  const width = active.offsetWidth;
  if (width > 0) {
    els.segThumb.style.width = `${width}px`;
    els.segThumb.style.transform = `translateX(${left}px)`;
  }
  if (instant) {
    requestAnimationFrame(() => els?.seg?.classList.remove("no-anim"));
  }
}
function sinceOptions() {
  return [
    { value: "today", label: STR.sinceToday },
    { value: "7d", label: STR.since7d },
    { value: "30d", label: STR.since30d },
    { value: "all", label: STR.sinceAll }
  ];
}
function groupOptions() {
  const opts = [
    { value: "day", label: STR.grpDay },
    { value: "project", label: STR.grpProject }
  ];
  if (state.projectCategories) {
    opts.push({ value: "category", label: state.projectCategories.label || STR.grpCategory });
  }
  opts.push(
    { value: "family", label: STR.grpFamily },
    { value: "account", label: STR.grpAccount },
    { value: "none", label: STR.grpNone }
  );
  return opts;
}
function selectSinceValue(val) {
  if (state.since === val) return;
  state.since = val;
  prefs.since = val;
  savePrefs();
  renderFilters();
  void loadHistory(false);
  void loadProjects();
}
function reloadClosed() {
  if (!state.closed) return;
  void loadHistory(false, { keep: true });
  void loadProjects();
  if (state.toolScan) void startToolScan();
}
function setClosed(on2) {
  if (state.closed === on2) return;
  state.closed = on2;
  closePopover();
  if (state.toolScan) void stopToolScan();
  els.listPane.scrollTop = 0;
  renderFilters();
  void loadHistory(false);
  void loadProjects();
  if (state.tools && state.query.trim()) void startToolScan();
}
var liveGroupOptions = () => [
  { value: "project", label: STR.grpProject },
  { value: "status", label: STR.grpStatus }
];
function selectGroupValue(val) {
  if (state.groupBy === val) return;
  state.groupBy = val;
  prefs.groupBy = val;
  savePrefs();
  renderFilters();
  void loadHistory(false);
}
function buildShell() {
  const segThumb = el("span", { class: "sb-seg-thumb", "aria-hidden": "true" });
  const tabHistCount = el("span", { class: "sb-count" });
  const tabHist = el(
    "button",
    {
      class: "sb-seg-btn",
      type: "button",
      role: "tab",
      onclick: () => setMode("history")
    },
    STR.history,
    tabHistCount
  );
  const tabLiveCount = el("span", { class: "sb-count" });
  const tabAttnDot = el("span", { class: "sb-attn-dot", hidden: true });
  const tabAttn = el("span", { class: "sb-attn-pill", hidden: true });
  const tabLive = el(
    "button",
    {
      class: "sb-seg-btn",
      type: "button",
      role: "tab",
      onclick: () => setMode("live")
    },
    STR.running,
    tabLiveCount,
    tabAttnDot,
    tabAttn
  );
  const tabSkills = el(
    "button",
    { class: "sb-seg-btn", type: "button", role: "tab", onclick: () => openSkills() },
    STR.skills
  );
  const tabSideDot = el("span", { class: "sb-side-dot", hidden: true });
  const tabSide = el(
    "button",
    { class: "sb-seg-btn", type: "button", role: "tab", title: SIDE.tabTip, onclick: () => openSide() },
    SIDE.tab,
    tabSideDot
  );
  const seg = el(
    "div",
    { class: "sb-seg no-anim", role: "tablist" },
    segThumb,
    tabHist,
    tabLive,
    tabSkills,
    tabSide
  );
  const agyLogo = el("span", { class: "start-pill-logo" });
  const agyDot = el("span", { class: "status-dot warn", hidden: true });
  const agyPin = el("span", { class: "agy-pill-pin", hidden: true }, svgIcon("pin", 12));
  const agyText = el("span", { class: "agy-pill-text" });
  const agyPct = el("span", { class: "agy-pill-pct", hidden: true });
  const agyChev = el("span", { class: "agy-pill-chev", "aria-hidden": "true" }, svgIcon("chevDown", 12));
  const agyPill = el(
    "button",
    {
      class: "agy-pill",
      type: "button",
      hidden: true,
      "aria-haspopup": "dialog",
      "aria-expanded": "false",
      onclick: (ev) => {
        ev.stopPropagation();
        togglePopover("agy", ev.currentTarget);
      }
    },
    agyLogo,
    agyDot,
    agyPin,
    agyText,
    agyPct,
    agyChev
  );
  const btnRefresh = el(
    "button",
    {
      class: "ic-btn sb-refresh",
      type: "button",
      title: STR.refreshTip,
      "aria-label": STR.refreshTip,
      onclick: () => void manualRefresh()
    },
    svgIcon("refresh", 13.5)
  );
  const btnFull = el(
    "button",
    {
      class: "ic-btn",
      type: "button",
      title: STR.fullTip,
      "aria-label": STR.fullTip,
      onclick: () => void openFullPanel()
    },
    svgIcon("ext", 13.5)
  );
  const head = el(
    "header",
    { class: "sb-head" },
    seg,
    el("div", { class: "sb-head-right" }, agyPill, btnRefresh, btnFull)
  );
  const warnStrip = el("div", { class: "sb-strip warn", hidden: true });
  const copiesStrip = el(
    "div",
    { class: "sb-fold" },
    el("div", { class: "sb-fold-in" }, el("div", { class: "sb-strip warn", role: "status" }, STR.twoCopies))
  );
  const indexStrip = el("div", { class: "sb-strip info", hidden: true });
  const noticeStrip = el("div", { class: "sb-strip err", hidden: true });
  const searchInput = el("input", {
    class: "sb-search-input",
    type: "search",
    placeholder: STR.searchPh,
    autocomplete: "off",
    spellcheck: "false",
    oninput: () => onSearchInput(searchInput.value)
  });
  const searchClear = el(
    "button",
    {
      class: "search-clear",
      type: "button",
      hidden: true,
      title: STR.clearSearch,
      "aria-label": STR.clearSearch,
      onclick: () => {
        searchInput.value = "";
        onSearchInput("");
        searchInput.focus();
      }
    },
    svgIcon("clear", 12)
  );
  const kbdSlash = el("span", { class: "kbd-hint", text: "/" });
  const searchFilterBadge = el("span", { class: "search-filter-badge", hidden: true });
  const searchFilterBtn = el(
    "button",
    {
      class: "search-filter-btn",
      type: "button",
      title: STR.advFilter,
      "aria-label": STR.advFilter,
      onclick: (ev) => {
        ev.stopPropagation();
        togglePopover("filter", ev.currentTarget);
      }
    },
    svgIcon("filter", 12.5),
    searchFilterBadge
  );
  const searchBox = el(
    "div",
    { class: "sb-search-box" },
    svgIcon("search", 13.5),
    searchInput,
    searchClear,
    kbdSlash,
    searchFilterBtn
  );
  const scopeAllN = el("span", { class: "scope-n" });
  const scopeAll = el(
    "button",
    {
      class: "scope-pill",
      type: "button",
      onclick: () => setLiveScope("all")
    },
    STR.scopeAll,
    scopeAllN
  );
  const scopeHereText = el("span", { text: STR.scopeHere });
  const scopeHereN = el("span", { class: "scope-n" });
  const scopeHere = el(
    "button",
    {
      class: "scope-pill",
      type: "button",
      onclick: () => setLiveScope("here")
    },
    scopeHereText,
    scopeHereN
  );
  const scopeAttnN = el("span", { class: "scope-n" });
  const scopeAttn = el(
    "button",
    {
      class: "scope-pill warn-pill",
      type: "button",
      hidden: true,
      onclick: () => setLiveScope("attn")
    },
    STR.scopeAttn,
    scopeAttnN
  );
  const scopeNewN = el("span", { class: "scope-n" });
  const scopeNew = el(
    "button",
    { class: "scope-pill", type: "button", hidden: true, onclick: () => setLiveScope("new") },
    STR.liveNew,
    scopeNewN
  );
  const btnFoldAll = el("button", {
    class: "ic-btn",
    type: "button",
    onclick: () => foldAllLive()
  });
  const liveByLabel = el("span", { class: "f-menu-label" });
  const btnLiveBy = el(
    "button",
    {
      class: "f-chip f-menu-btn",
      type: "button",
      "aria-label": STR.groupBy,
      title: STR.groupBy,
      "aria-haspopup": "listbox",
      "aria-expanded": "false",
      onclick: (ev) => {
        ev.stopPropagation();
        togglePopover("group", ev.currentTarget);
      }
    },
    liveByLabel,
    el("span", { class: "f-menu-chev", "aria-hidden": "true" }, svgIcon("chevDown", 12))
  );
  const liveFilters = el(
    "div",
    { class: "sb-filters live-filters", hidden: true },
    scopeAll,
    scopeAttn,
    scopeNew,
    scopeHere,
    el("span", { class: "live-tools" }, btnFoldAll, btnLiveBy)
  );
  const chipHere = el("button", {
    class: "f-chip here-chip",
    type: "button",
    hidden: true,
    onclick: () => {
      state.onlyHere = !state.onlyHere;
      prefs.onlyHere = state.onlyHere;
      if (state.onlyHere) {
        state.project = "";
        state.category = "";
      }
      savePrefs();
      renderFilters();
      renderProjectsPane();
      void loadHistory(false);
      renderList(true);
    }
  });
  const chipClosed = el("button", {
    class: "f-chip",
    type: "button",
    title: STR.closedTip,
    onclick: () => setClosed(!state.closed)
  });
  const sinceLabel = el("span", { class: "f-menu-label", text: STR.since30d });
  const btnSince = el(
    "button",
    {
      class: "f-chip f-menu-btn",
      type: "button",
      "aria-label": STR.timeRange,
      title: STR.timeRange,
      "aria-haspopup": "listbox",
      "aria-expanded": "false",
      onclick: (ev) => {
        ev.stopPropagation();
        togglePopover("since", ev.currentTarget);
      }
    },
    sinceLabel,
    el("span", { class: "f-menu-chev", "aria-hidden": "true" }, svgIcon("chevDown", 12))
  );
  const groupLabelEl = el("span", { class: "f-menu-label", text: STR.grpDay });
  const btnGroup = el(
    "button",
    {
      class: "f-chip f-menu-btn",
      type: "button",
      "aria-label": STR.groupBy,
      title: STR.groupBy,
      "aria-haspopup": "listbox",
      "aria-expanded": "false",
      onclick: (ev) => {
        ev.stopPropagation();
        togglePopover("group", ev.currentTarget);
      }
    },
    groupLabelEl,
    el("span", { class: "f-menu-chev", "aria-hidden": "true" }, svgIcon("chevDown", 12))
  );
  const activeFilterChip = el("button", {
    class: "f-chip on",
    type: "button",
    hidden: true,
    onclick: (ev) => {
      ev.stopPropagation();
      togglePopover("filter", els.searchFilterBtn);
    }
  });
  const histFilters = el(
    "div",
    { class: "sb-filters" },
    chipHere,
    chipClosed,
    btnSince,
    btnGroup,
    activeFilterChip
  );
  const nextBar = el("button", {
    class: "next-bar",
    type: "button",
    title: STR.nextTip,
    onclick: () => goNext()
  });
  const nowBar = el("button", {
    class: "now-bar",
    type: "button",
    title: STR.nowTip,
    onclick: () => showFrontRow()
  });
  const searchArea = el(
    "div",
    { class: "sb-search-area" },
    searchBox,
    liveFilters,
    histFilters,
    nowBar,
    nextBar
  );
  const projPane = el("aside", { class: "sb-proj-pane", "aria-label": STR.allProjects });
  const listPane = el("main", { class: "sb-list-pane", role: "list" });
  const readerPane = el("section", { class: "sb-reader-pane", "aria-label": STR.viewConv });
  const body = el("div", { class: "sb-body" }, projPane, listPane, readerPane);
  const popover = el("div", { class: "popover", hidden: true });
  const toastEl = el("div", { class: "sb-toast", role: "status", "aria-live": "polite" });
  skills ??= createSkillsView({
    el,
    svgIcon,
    morph,
    request: (name, params) => orca.plugin.request(name, params),
    insertSkill: orca?.host?.has?.("chat.insertInput") ? (skill) => orca.host.call("chat.insertInput", { skill }) : null,
    zh: ZH,
    opened: (key, open) => {
      if (open !== void 0) {
        prefs.skillsOpen[key] = open;
        savePrefs();
      }
      return prefs.skillsOpen[key];
    },
    mostUsed: (names) => {
      if (names && names.join() !== prefs.skillsUsed.join()) {
        prefs.skillsUsed = names;
        savePrefs();
      }
      return prefs.skillsUsed;
    }
  });
  start ??= createStartView({
    el,
    svgIcon,
    logo: {
      mark: (id) => familyBadge(id),
      title: (id) => FAMILY_NAMES[id] ?? start.family(id)?.title ?? id
    },
    request: (name, params) => orca.plugin.request(name, params),
    text: START,
    until: formatResetDuration,
    popup: toast,
    close: () => state.openPopover === "agy" && closePopover(false, true),
    isOpen: () => state.openPopover === "agy",
    busyElsewhere: () => Boolean(state.agyLaunchingKey),
    where: () => ({
      ...state.snapshot.workspacePath ? { cwd: state.snapshot.workspacePath } : {},
      ...state.snapshot.workspaceId ? { id: state.snapshot.workspaceId } : {}
    }),
    takeChat: (orcaChat) => {
      const same2 = JSON.stringify(state.snapshot.orcaChat) === JSON.stringify(orcaChat);
      state.snapshot.orcaChat = orcaChat;
      return !same2;
    },
    kept: () => prefs.startAi,
    keep: (id) => {
      prefs.startAi = id;
      savePrefs();
    },
    redraw: ({ moved = false } = {}) => {
      renderHeader();
      if (state.openPopover === "agy") redrawStart(moved);
    }
  });
  hand ??= createHandoverView({
    el,
    text: HAND,
    gap: ZH ? "" : " ",
    request: (name, params) => orca.plugin.request(name, params),
    badge: (family) => familyBadge(family),
    name: (family) => FAMILY_NAMES[family] ?? family,
    until: formatResetDuration,
    popup: toast,
    copy: (text4) => void copyPlainText(text4, STR.copyCmd),
    open: () => openPopoverAt("handover", null),
    close: () => state.openPopover === "handover" && closePopover(false, true),
    redraw: () => state.openPopover === "handover" && redrawHandover(),
    changed: () => renderList(),
    jump: (row) => void (row.openKind ? doOpenLive(row) : toast(STR.outsidePreview)),
    restart: (row) => {
      state.restartTarget = row;
      openPopoverAt("restart", null);
    },
    addAccount: () => void orca.plugin.request("panel.openFull")
  });
  side ??= createSideView({
    el,
    svgIcon,
    morph,
    mdBlockNode,
    familyBadge,
    familyName: (family) => FAMILY_NAMES[family] ?? family,
    request: (name, params, timeoutMs) => orca.plugin.request(name, params, timeoutMs ? { timeoutMs } : {}),
    copyText: async (text4) => (await orca.plugin.request("clipboard.copy", { text: text4 }).catch(() => null))?.copied === true,
    text: SIDE,
    kept: () => ({
      tabs: prefs.sideTabs,
      wait: prefs.sideWait,
      more: prefs.sideMore
    }),
    keep: ({ tabs, wait, more }) => {
      if (JSON.stringify([tabs, wait, more]) === JSON.stringify([prefs.sideTabs, prefs.sideWait, prefs.sideMore]))
        return;
      prefs.sideTabs = tabs;
      prefs.sideWait = wait;
      prefs.sideMore = more;
      savePrefs();
    },
    sessions: () => state.snapshot.sessions,
    // WHY: a list that could not be read says nothing of a session that is not in it.
    sessionsRead: (well = false) => well ? state.liveKnown : state.liveLoaded,
    openHistory: () => setMode("history"),
    openLink: (href) => {
      if (/^(https?:\/\/|mailto:)/i.test(href)) void orca?.shell?.openExternal?.(href);
    },
    // ADR-0150, §3.64 item 19: the conversation in the reader can be quoted too.
    reading: (at2) => {
      const box = at2?.closest(".reader-msgs");
      return box && askable(state.readerData?.session) && state.readerData.session.account ? { box, host: els.body, view: box } : null;
    },
    openReading: (then) => {
      const read2 = state.readerData?.session;
      if (!read2) return;
      const s = read2._live ? read2 : resolveHistoryRow(read2);
      closePopover();
      showTab("side");
      renderHeader();
      then(s);
    },
    whenLabel,
    badge: ({ busy = false, fresh = false, waits = false }) => {
      els.tabSideDot.hidden = !busy && !fresh;
      els.tabSideDot.classList.toggle("busy", busy && !fresh);
      els.tabSideDot.title = waits ? SIDE.needsYou : fresh ? SIDE.unread : SIDE.answering;
    }
  });
  const setup = el("main", { class: "sb-setup", hidden: true });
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
    toastEl
  );
  listPane.addEventListener("scroll", () => {
    if (!state.readerOpen) state.listScrollTop = listPane.scrollTop;
    maybeLoadMore();
  });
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
    toast: toastEl
  };
}
function freshLive() {
  readHere.clear();
  state.liveShown = [];
  state.liveFold.clear();
  state.scopeFold = {};
  state.asleepOpen.clear();
}
function setLiveBy(by) {
  if (state.liveBy === by) return;
  freshLive();
  state.liveBy = by;
  prefs.liveBy = by;
  savePrefs();
  renderFilters();
  els.listPane.scrollTop = 0;
  renderList(true, true);
}
function setLiveScope(scope) {
  if (state.liveScope === scope) return;
  freshLive();
  state.liveScope = scope;
  prefs.liveScope = scope;
  savePrefs();
  renderFilters();
  renderList(true);
}
var skills = null;
var side = null;
var start = null;
var hand = null;
var agyErrorShown = { text: "" };
function showTab(tab) {
  state.tab = tab;
  prefs.tab = tab;
  savePrefs();
  root.classList.toggle("mode-skills", tab === "skills");
  root.classList.toggle("mode-side", tab === "side");
  if (tab === "skills") skills.show();
  else skills.hide();
  if (tab !== "side") side.hide();
}
function openSide(row) {
  closePopover();
  if (state.tab !== "side") {
    showTab("side");
    renderHeader();
  }
  void side.show(row);
}
var askable = (row) => Boolean(row?.sessionId) && !row.sessionId.startsWith("sleeping:");
function openSkills(search2 = false) {
  if (state.tab !== "skills") {
    closePopover();
    showTab("skills");
    renderHeader();
  }
  if (search2) skills.focusSearch();
}
function setMode(mode) {
  const back = state.tab;
  if (back) showTab("");
  if (state.mode === mode) {
    if (back) {
      renderHeader();
      askFront();
    }
    return;
  }
  freshLive();
  state.mode = mode;
  prefs.mode = mode;
  savePrefs();
  if (!isWide2()) state.readerOpen = false;
  closePopover();
  renderHeader();
  renderFilters();
  renderList(true);
  renderReader(false);
  askFront();
  if (mode === "history" && !state.history && !state.historyLoading) {
    void loadHistory(false);
    void loadProjects();
  } else if (mode === "history") reloadClosed();
}
function onSearchInput(val) {
  state.query = val;
  els.searchClear.hidden = !val;
  els.kbdSlash.style.display = val ? "none" : "";
  clearTimeout(searchTimer);
  renderFilters();
  renderList(true);
  searchTimer = setTimeout(() => {
    void loadHistory(false);
    if (state.tools && state.query.trim()) void startToolScan();
    else if (state.toolScan && !state.query.trim()) void stopToolScan();
  }, SEARCH_DEBOUNCE_MS);
}
var historyCount = (h2) => h2?.groups?.length ? h2.groups.reduce((n, g2) => n + (Number(g2.sessions) || 0), 0) : h2?.total;
function hasMoreHistory() {
  return Boolean(state.history && state.history.rows.length < state.history.total);
}
function maybeLoadMore() {
  if (!hasMoreHistory() || state.historyLoading || state.historyMore) return;
  if (isLiveViewOnly()) return;
  const p = els.listPane;
  const remain = p.scrollHeight - p.scrollTop - p.clientHeight;
  if (remain < 220) void loadHistory(true);
}
var filterKey = () => JSON.stringify([
  state.query.trim(),
  state.since,
  state.family,
  state.account,
  effectiveProjectFilter(),
  state.category,
  effectiveGroupBy(),
  state.scripts,
  state.closed
]);
async function loadHistory(append, { keep = false, need = 0 } = {}) {
  if (append && (state.historyMore || !hasMoreHistory())) return false;
  if (append && !state.keepLoading && state.history._patched)
    return loadHistory(false, { keep: true, need: PAGE_SIZE });
  if (append && state.keepLoading) {
    state.moreAfterKeep = true;
    return false;
  }
  const seq = append ? state.historySeq : ++state.historySeq;
  const [askedAt, ranThen] = [Date.now(), state.runningIds];
  if (append) state.historyMore = true;
  else {
    state.historyLoading = !keep;
    state.keepLoading = keep;
    state.historyError = null;
  }
  if (!keep) {
    if (!append) foldedRows.clear();
    renderList(true);
  }
  let failed = false;
  try {
    const _filter = filterKey();
    const project = effectiveProjectFilter();
    if (!append) state.hereAsked = hereKey();
    const group = effectiveGroupBy();
    const folded = [...keysOf(group, histFold)];
    const query = {
      ...state.query.trim() ? { q: state.query.trim() } : {},
      ...state.closed ? { closed: true, since: "30d" } : { since: state.since },
      ...state.family ? { family: state.family } : {},
      ...state.account ? { account: state.account } : {},
      ...project ? { project } : {},
      ...state.onlyHere ? { here: true } : {},
      ...state.category ? { category: state.category } : {},
      group,
      ...folded.length ? { collapsed: folded } : {},
      ...group === "project" ? { perGroup: PER_GROUP, expanded: [...keysOf(group, histOpen)] } : {},
      ...state.scripts ? { scripts: true } : {}
    };
    const ask = (limit, offset, more) => orca.plugin.request("history.list", { ...query, limit, offset, append: more });
    const want = keep ? Math.max(PAGE_SIZE, (state.history?.rows.length || 0) + need) : PAGE_SIZE;
    const from = append && state.history ? state.history.rows.length : 0;
    let res = await ask(Math.min(want, MAX_LIMIT), from, append);
    while (keep && seq === state.historySeq && res?.ok && res.rows?.length < Math.min(want, res.total || 0)) {
      const next = await ask(Math.min(want - res.rows.length, MAX_LIMIT), res.rows.length, true);
      if (!next?.ok) res = next;
      else if (!next.rows?.length) break;
      else res = { ...next, rows: [...res.rows, ...next.rows] };
    }
    if (seq !== state.historySeq || res?.cancelled) return;
    if (!res?.ok) {
      failed = true;
      if (keep) toast(res?.error || STR.errLoad);
      else state.historyError = res?.error || STR.errLoad;
      return true;
    }
    state.historyError = null;
    const nextRows = Array.isArray(res.rows) ? res.rows : [];
    if (query.closed) for (const r of nextRows) r._endedAt = askedAt;
    if (append && state.history) {
      const seen = new Set(state.history.rows.map((r) => r.key));
      const merged = [...state.history.rows, ...nextRows.filter((r) => !seen.has(r.key))];
      state.history = { ...res, rows: merged, _group: group, _filter };
    } else {
      state.history = { ...res, rows: nextRows, _group: group, _filter };
    }
    scheduleIndexPoll();
    if (!state.selectedKey && state.mode === "history" && state.history.rows.length && isWide2()) {
      void selectAndRead(state.history.rows[0], false);
    }
  } catch (err) {
    if (seq !== state.historySeq) return;
    failed = true;
    if (keep) toast(err instanceof Error ? err.message : STR.errLoad);
    else state.historyError = err instanceof Error ? err.message : STR.errLoad;
  } finally {
    if (seq === state.historySeq) {
      const by = effectiveGroupBy();
      for (const k2 of state.groupBusy)
        if (!state.history?.rows.some((r) => (r.group || "") === k2)) keysOf(by, histFold).add(k2);
      state.groupBusy.clear();
      for (const [k2, had] of growing)
        if ((state.history?.rows || []).filter((r) => (r.group || "") === k2).length <= had)
          keysOf(by, histOpen).delete(k2);
      growing.clear();
      state.keepLoading = false;
      state.historyLoading = false;
      state.historyMore = false;
      renderHeader();
      renderIndexStrip();
      renderList(true, keep);
      if (state.moreAfterKeep && !append) {
        state.moreAfterKeep = false;
        if (!failed) void loadHistory(true);
      }
    }
  }
  if (!failed && seq === state.historySeq && ranThen !== state.runningIds) reloadClosed();
  return seq === state.historySeq;
}
function scheduleIndexPoll() {
  clearTimeout(indexPollTimer);
  if (state.history?.state === "building") {
    indexPollTimer = setTimeout(() => {
      void loadHistory(false);
      void loadProjects();
    }, INDEX_POLL_MS);
  }
}
async function loadProjects() {
  const seq = ++state.projectsSeq;
  try {
    const res = await orca.plugin.request("history.projects", {
      ...state.closed ? { closed: true, since: "30d" } : { since: state.since },
      ...state.family ? { family: state.family } : {},
      ...state.account ? { account: state.account } : {},
      ...state.scripts ? { scripts: true } : {}
    });
    if (seq !== state.projectsSeq || !res?.ok) return;
    state.projects = Array.isArray(res.projects) ? res.projects : [];
    const by = effectiveGroupBy();
    state.projectCategories = res.categories || null;
    renderFilters();
    renderProjectsPane();
    if ((state.history || state.historyLoading) && effectiveGroupBy() !== by) void loadHistory(false);
  } catch {
  }
}
async function startToolScan() {
  const q2 = state.query.trim();
  if (!q2) return;
  const tag = ++state.toolSeq;
  state.toolScan = { job: "", done: 0, total: 0, hits: [], finished: false, askedAt: Date.now() };
  renderList(true);
  try {
    const skip = (state.history?.rows || []).map((r) => r.key).slice(0, 500);
    const project = effectiveProjectFilter();
    const res = await orca.plugin.request("history.tools.start", {
      q: q2,
      ...state.closed ? { closed: true, since: "30d" } : { since: state.since },
      ...state.family ? { family: state.family } : {},
      ...state.account ? { account: state.account } : {},
      ...project ? { project } : {},
      ...state.onlyHere ? { here: true } : {},
      ...state.category ? { category: state.category } : {},
      ...state.scripts ? { scripts: true } : {},
      skip,
      tag
    });
    if (tag !== state.toolSeq) return;
    if (res?.ok && state.toolScan) state.toolScan.job = res.job || "";
    else if (state.toolScan) {
      state.toolScan.finished = true;
      state.toolScan.error = res?.error || "Tool scan failed.";
    }
  } catch (err) {
    if (tag !== state.toolSeq) return;
    if (state.toolScan) {
      state.toolScan.finished = true;
      state.toolScan.error = err instanceof Error ? err.message : "Tool scan failed.";
    }
  }
  renderList(true);
}
async function stopToolScan() {
  const job = state.toolScan?.job;
  state.toolSeq++;
  state.toolScan = null;
  renderList(true);
  if (job) {
    try {
      await orca.plugin.request("history.tools.cancel", { job });
    } catch {
    }
  }
}
function syncRowClassesInPlace() {
  if (!els?.listPane) return;
  for (const node2 of els.listPane.querySelectorAll(".s-row[data-key]")) {
    const k2 = node2.getAttribute("data-key");
    node2.classList.toggle("selected", k2 === state.selectedKey);
    node2.classList.toggle("jumping", k2 === state.jumpingKey);
  }
}
function dropRead() {
  state.readerSeq++;
  state.readerLoading = false;
  if (state.readerHoldsBusy) state.busyKey = null;
  state.readerHoldsBusy = false;
  state.readerBusy = null;
}
async function selectAndRead(row, openNarrow, byUser = false) {
  const key = row.key || `${row.account || ""}\0${row.sessionId}`;
  const match = row._live ? row : matchLiveSession(row);
  const live = match ? { ...match } : null;
  const replyAt = live?.lastReply?.at || "";
  const ref = live?.seenRef || row.seenRef || "";
  const holdsReply = (d) => d?.key === key && d.ref === ref && (!replyAt || d.replyAt === replyAt);
  const read2 = () => {
    if (byUser && live) void markReplies([live]);
  };
  const again = state.readerData?.key === key && !state.readerError;
  const sameRow = again && holdsReply(state.readerData);
  state.selectedKey = key;
  state.readerTarget = row;
  syncRowClassesInPlace();
  if (sameRow) {
    if (state.readerBusy) dropRead();
    syncRowClassesInPlace();
    if (openNarrow && !state.readerOpen) {
      state.readerOpen = true;
      renderReader(false);
    }
    read2();
    return;
  }
  state.readerFindOpen = false;
  state.readerFindText = "";
  state.readerOpenMsgs = {};
  state.readerOpenPreambles = {};
  state.readerExpandedTools = {};
  state.readerError = null;
  dropRead();
  if (String(row.sessionId || "").startsWith("sleeping:")) {
    state.readerData = {
      key,
      session: { ...row, key, accountLabel: row.accountLabel || row.account, _sleeping: true },
      messages: [],
      total: 0
    };
    state.readerLoading = false;
    if (openNarrow) state.readerOpen = true;
    renderReader(false);
    if (live?.lastReply) read2();
    return;
  }
  const cached = readerCache.get(key);
  if (cached && holdsReply(cached)) {
    state.readerData = cached;
    state.readerLoading = false;
    if (openNarrow) state.readerOpen = true;
    renderReader(true);
    read2();
    return;
  }
  const seq = state.readerSeq;
  state.readerBusy = key;
  state.readerLoading = true;
  if (isWide2()) {
    if (!again) state.readerData = null;
    state.readerSlow = false;
    setTimeout(() => {
      if (seq !== state.readerSeq || !state.readerLoading) return;
      state.readerSlow = true;
      renderReader(false);
    }, 180);
  } else if (!state.busyKey) {
    state.busyKey = key;
    state.readerHoldsBusy = true;
  }
  try {
    const res = await orca.plugin.request("history.show", {
      ...row.key ? { key: row.key } : {},
      sessionId: row.sessionId,
      ...row.account ? { account: row.account } : {},
      ...ref ? { ref } : {}
    });
    if (seq !== state.readerSeq) return;
    if (!res?.ok) {
      state.readerData = null;
      state.readerError = res?.error || "Could not open conversation.";
      if (openNarrow) toast(state.readerError);
      return;
    }
    const mergedSession = {
      ...row,
      ...res.session || {},
      ...row.openKind ? { openKind: row.openKind } : {},
      ...row._live ? { _live: true } : {}
    };
    const messages = res.messages || [];
    const shown = replyAt && messages.some((m) => m.role === "assistant" && Date.parse(m.at) >= Date.parse(replyAt));
    const data = {
      key,
      ref,
      session: mergedSession,
      messages,
      total: res.total || 0,
      before: res.before,
      ...shown ? { replyAt } : {}
    };
    putReaderCache(key, data);
    state.readerData = data;
    if (openNarrow) state.readerOpen = true;
    if (shown) read2();
  } catch (err) {
    if (seq !== state.readerSeq) return;
    state.readerData = null;
    state.readerError = err instanceof Error ? err.message : "Could not open conversation.";
    if (openNarrow) toast(state.readerError);
  } finally {
    if (seq === state.readerSeq) {
      state.readerLoading = false;
      state.readerBusy = null;
      if (state.readerHoldsBusy) state.busyKey = null;
      state.readerHoldsBusy = false;
      syncRowClassesInPlace();
      renderReader(true);
    }
  }
}
async function loadEarlierMessages() {
  const d = state.readerData;
  if (!d || d.before === void 0 || state.readerLoading) return;
  const seq = ++state.readerSeq;
  const key = state.selectedKey;
  const box = els.readerPane.querySelector(".reader-msgs");
  const fromEnd = box ? box.scrollHeight - box.scrollTop : 0;
  state.readerLoading = true;
  renderReader(false);
  try {
    const res = await orca.plugin.request("history.show", {
      key: d.session.key,
      sessionId: d.session.sessionId,
      account: d.session.account,
      ...d.ref ? { ref: d.ref } : {},
      before: d.before
    });
    if (seq !== state.readerSeq || key !== state.selectedKey) return;
    if (!res?.ok) {
      toast(res?.error || "Failed to load earlier messages.");
      return;
    }
    const merged = {
      ...d,
      messages: [...res.messages || [], ...d.messages],
      before: res.before
    };
    state.readerData = merged;
    putReaderCache(key, merged);
  } catch (err) {
    if (seq !== state.readerSeq || key !== state.selectedKey) return;
    toast(err instanceof Error ? err.message : "Failed to load earlier messages.");
  } finally {
    if (seq === state.readerSeq && key === state.selectedKey) {
      state.readerLoading = false;
      renderReader(false);
      const after = els.readerPane.querySelector(".reader-msgs");
      if (after) after.scrollTop = after.scrollHeight - fromEnd;
    }
  }
}
async function manualRefresh() {
  if (state.refreshing) return;
  state.refreshing = true;
  els.btnRefresh.classList.add("spinning");
  readerCache.clear();
  const { missing } = state.snapshot;
  if (missing) renderSetup();
  else if (state.tab === "skills") void skills.refresh();
  else if (state.tab === "side") void side.show();
  try {
    const snap = await orca.plugin.request("sessions.refresh");
    freshLive();
    state.setupTried = missing && snap?.missing === true;
    applySnapshot(snap, true);
    if (!missing) await Promise.all([loadHistory(false), loadProjects()]);
  } catch (err) {
    toast(err instanceof Error ? err.message : STR.errLoad);
  } finally {
    state.refreshing = false;
    els.btnRefresh.classList.remove("spinning");
    if (missing) renderSetup();
  }
}
async function openFullPanel() {
  try {
    const res = await orca.plugin.request("panel.openFull");
    if (!res?.ok) {
      toast(res?.error || "Could not open full sideby panel.");
      return;
    }
    if (res.openedIn === "orca-tab") {
      toast(STR.fullOpened);
      return;
    }
    if (res.url && orca?.shell?.openExternal) {
      const ext = await orca.shell.openExternal(res.url);
      if (ext?.opened) toast(STR.fullOpened);
    }
  } catch (err) {
    toast(err instanceof Error ? err.message : "Could not open full sideby panel.");
  }
}
async function doCopy(kind, row, as = "reference") {
  try {
    const res = kind === "live" ? await orca.plugin.request("sessions.copy", {
      sessionId: row.sessionId,
      ...row.seenRef ? { ref: row.seenRef } : {},
      as
    }) : await orca.plugin.request("history.copy", { key: row.key, as });
    if (!res?.ok) {
      toast(res?.error || "Copy failed.");
      return;
    }
    if (res.copied) {
      const ckey = `${kind}:${row.key || row.sessionId}`;
      state.copiedKey = ckey;
      renderList(true);
      renderReader(false);
      toast(STR.copied);
      setTimeout(() => {
        if (state.copiedKey === ckey) {
          state.copiedKey = null;
          renderList(true);
          renderReader(false);
        }
      }, 1500);
      return;
    }
    state.manualCopy = { title: STR.manualCopy, text: res.text || "" };
    openPopoverAt("manual", null);
  } catch (err) {
    toast(err instanceof Error ? err.message : "Copy failed.");
  }
}
function keepPlace(s) {
  if (s?.unread) readHere.add(replyKey(s));
}
function nextRow() {
  const { next, sessions } = state.snapshot;
  return next ? sessions.find((s) => s.sessionId === next.sessionId && s.seenRef === next.ref) : void 0;
}
function frontRow() {
  const at2 = state.mode === "live" && state.front?.row;
  if (!at2) return void 0;
  const found = (state.snapshot.sessions || []).filter(
    (s) => s.sessionId === at2.sessionId && (s.seenRef || "") === (at2.ref || "")
  );
  return found.length === 1 ? found[0] : void 0;
}
var isFront = (s) => s === frontRow();
var watchesFront = () => state.mode === "live" && !state.tab && !document.hidden && !state.snapshot.missing && !(state.closed && state.query.trim()) && !(state.readerOpen && !isWide2());
function askFront(why = "") {
  if (why === "jump") state.frontOld = state.frontAsked;
  if (!watchesFront()) return;
  if (state.frontAsked) {
    if (why !== "tick") state.frontAgain = true;
    return;
  }
  state.frontAsked = true;
  const done = (got) => {
    const { frontAgain: again, frontOld: old } = state;
    Object.assign(state, { frontAsked: false, frontAgain: false, frontOld: false });
    state.frontLost = got?.kind ? 0 : state.frontLost + 1;
    const now = got?.kind ? got : state.frontLost >= 3 ? { row: null, kind: "other", cutOff: true } : null;
    if (now && !old && watchesFront() && JSON.stringify(now) !== JSON.stringify(state.front)) {
      state.front = now;
      renderNow(isLiveViewOnly());
      renderList(false, true);
    }
    if (again) askFront();
  };
  orca.plugin.request("sessions.front", {}, { timeoutMs: FRONT_LOST_MS }).then(done, () => done(null));
}
function showFrontRow() {
  const s = frontRow();
  if (!s) return;
  if (!matchesLive(s, [])) setLiveScope("all");
  const at2 = state.liveIn.get(groupRowId(s));
  if (at2?.folded) {
    if (state.liveBy === "project") setLiveFold(at2.key, false);
    else {
      prefs.collapsed[at2.key] = false;
      savePrefs();
    }
  }
  renderList(true, true);
  const row = findRowEl(`${s.account || ""}\0${s.sessionId}`);
  if (!row) return;
  row.scrollIntoView({ block: "center", behavior: calm() ? "auto" : "smooth" });
  row.focus({ preventScroll: true });
}
function goNext() {
  const s = nextRow();
  if (!s) {
    toast(STR.nothingNext);
    return;
  }
  if (state.busyKey) return;
  if (s.openKind) {
    void doOpenLive(s);
    return;
  }
  toast(STR.outsidePreview);
  void orca.plugin.request("sessions.pass", { sessionId: s.sessionId, ref: s.seenRef }).catch(() => {
  });
  const key = `${s.account || ""}\0${s.sessionId}`;
  void selectAndRead({ ...s, key, accountLabel: s.account, _live: true }, true, true);
}
function offerResume(row) {
  toast(STR.justEnded, {
    text: STR.resume,
    run: () => void doOpenOrResumeHistory({ ...row, live: false, action: "resume", _ended: true })
  });
}
async function doOpenLive(session) {
  const sessionId = typeof session === "string" ? session : session?.sessionId;
  if (!sessionId || state.busyKey) return;
  const key = typeof session === "object" ? `${session.account || ""}\0${sessionId}` : null;
  const target = typeof session === "object" ? { ...session } : null;
  state.busyKey = `open:${sessionId}`;
  state.jumpingKey = key;
  state.frontOld = state.frontAsked;
  keepPlace(target);
  syncRowClassesInPlace();
  renderReader(false);
  try {
    const res = await orca.plugin.request("sessions.open", {
      sessionId,
      ...session.seenRef ? { ref: session.seenRef } : {}
    });
    if (res?.code === "ended") {
      offerResume({ ...target, sessionId, key: res.key });
      return;
    }
    if (!res?.ok) {
      toast(STR.openErr[res?.code] || res?.error || "Could not switch in Orca.");
      return;
    }
    const folder = typeof session === "object" && session?.cwd ? shortFolder(session.cwd) : "";
    toast(res.kind === "tab" ? STR.switchedTab : STR.switchedWs(folder));
    askFront("jump");
  } catch (err) {
    toast(err instanceof Error ? err.message : "Could not switch in Orca.");
  } finally {
    state.busyKey = null;
    setTimeout(() => {
      if (state.jumpingKey === key) {
        state.jumpingKey = null;
        syncRowClassesInPlace();
      }
    }, 260);
    syncRowClassesInPlace();
    renderReader(false);
  }
}
async function doOpenOrResumeHistory(rawRow, surface, jumpOnly = false) {
  const row = resolveHistoryRow(rawRow);
  if (!row || state.busyKey) return;
  const isJump = !surface && (jumpOnly || row.action === "open");
  const match = isJump ? matchLiveSession(row) : null;
  const target = match ? { ...match } : null;
  state.busyKey = row.key;
  els.toast?.classList.remove("show");
  if (isJump) state.jumpingKey = row.key;
  state.frontOld = state.frontAsked;
  keepPlace(target);
  syncRowClassesInPlace();
  renderList(true);
  renderReader(false);
  try {
    const res = isJump ? await orca.plugin.request("history.open", {
      key: row.key,
      sessionId: row.sessionId,
      ...row.account ? { account: row.account } : {}
    }) : await orca.plugin.request("history.resume", {
      key: row.key,
      ...surface ? { surface } : {},
      lang: ZH ? "zh" : "en"
    });
    if (res?.ok) {
      if (isJump) {
        const folder = row.projectName || shortFolder(row.cwd);
        toast(res.kind === "tab" ? STR.switchedTab : STR.switchedWs(folder));
      } else if (res.bot) {
        toast(STR.reopened(res.bot));
      } else {
        const lists = [state.history?.rows, state.toolScan?.hits, ...foldedRows.values(), [rawRow]];
        for (const r of new Set(lists.flatMap((l) => l || []).filter((x2) => x2.key === rawRow.key))) {
          if (r.action === "resume" && !r.botChat) r.action = "started";
          if (!res.switched) r.hasTab = Boolean(res.hasTab);
        }
        const place = row.projectName || shortFolder(row.cwd);
        toast(
          res.switched ? res.kind === "workspace" ? STR.switchedWs(place) : STR.switchedTab : surface === "chat" ? STR.openChat : STR.started
        );
      }
      askFront("jump");
      return;
    }
    if (res?.code === "ended") {
      offerResume({ ...rawRow, key: res.key });
      return;
    }
    if (res?.code === "orca-refused") {
      toast(STR.reopenRefused, {
        text: STR.openTerm,
        run: () => void doOpenOrResumeHistory(rawRow, "terminal")
      });
      return;
    }
    if (res?.continueCommand) {
      state.manualCopy = { title: res.error || "Could not resume in Orca", text: res.continueCommand };
      openPopoverAt("manual", null);
    } else {
      toast(STR.openErr[res?.code] || res?.error || "Could not open session.");
    }
  } catch (err) {
    toast(err instanceof Error ? err.message : "Could not open session.");
  } finally {
    state.busyKey = null;
    if (isJump) {
      setTimeout(() => {
        if (state.jumpingKey === row.key) {
          state.jumpingKey = null;
          syncRowClassesInPlace();
        }
      }, 260);
    }
    renderList(true);
    renderReader(false);
  }
}
async function doTagChat(tagKey) {
  try {
    const res = await orca.plugin.request("orca.tagChat", { tagKey });
    if (!res?.ok) toast(res?.error || "Could not tag Chat.");
    else toast(`[${res.accountLabel}]`);
  } catch (err) {
    toast(err instanceof Error ? err.message : "Could not tag Chat.");
  }
}
async function doRebindChat(row) {
  if (state.busyKey) return;
  state.busyKey = `rebind:${row.sessionId}`;
  renderList(true);
  try {
    const res = await orca.plugin.request("orca.rebindChat", { sessionId: row.sessionId });
    toast(res?.ok ? STR.rebound(res.accountLabel) : res?.error || STR.rebindFailed);
  } catch {
    toast(STR.rebindFailed);
  } finally {
    state.busyKey = null;
    renderList(true);
  }
}
async function copyPlainText(text4, fallbackTitle, anchor = null) {
  if (!text4) return false;
  let copied = false;
  try {
    const res = await orca.plugin.request("clipboard.copy", { text: text4 });
    copied = Boolean(res?.ok && res?.copied);
  } catch {
  }
  if (!copied && typeof navigator?.clipboard?.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text4);
      copied = true;
    } catch {
    }
  }
  if (!copied && fallbackTitle) {
    state.manualCopy = { title: fallbackTitle, text: text4 };
    openPopoverAt("manual", anchor);
  }
  return copied;
}
function renderHeader() {
  const sessions = state.snapshot.sessions || [];
  const needsCount = sessions.filter((s) => s.status === "needs-you").length;
  const newCount = sessions.filter((s) => s.unread).length;
  const running = runningCount(sessions);
  const histTotal = historyCount(state.history);
  const oc = state.snapshot.orcaChat;
  const compactHist = compactCount(histTotal);
  const agyInfo = oc?.supported ? analyzeOrcaChat(oc) : null;
  const activePct = agyInfo?.activeOpt && typeof agyInfo.activeOpt.remainingPercent === "number" && Number.isFinite(agyInfo.activeOpt.remainingPercent) ? Math.round(agyInfo.activeOpt.remainingPercent) : null;
  const agyChat = Boolean(oc?.supported && agyInfo && agyInfo.count >= 1);
  const startAi = start.current(agyChat);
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
    oc?.supported ? [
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
      activePct
    ] : null
  ]);
  if (sig === state.lastDrawnHeadSig) return;
  state.lastDrawnHeadSig = sig;
  els.tabHist.setAttribute("aria-selected", String(!state.tab && state.mode === "history"));
  els.tabLive.setAttribute("aria-selected", String(!state.tab && state.mode === "live"));
  els.tabSkills.setAttribute("aria-selected", String(state.tab === "skills"));
  els.tabSide.setAttribute("aria-selected", String(state.tab === "side"));
  els.tabHistCount.textContent = compactHist;
  els.tabLiveCount.textContent = String(running);
  const badge = needsCount || newCount;
  const badgeTip = [
    needsCount ? `${STR.needsYou}: ${needsCount}` : "",
    newCount ? `${STR.liveNew}: ${newCount}` : ""
  ].filter(Boolean).join(" · ");
  for (const n of [els.tabAttnDot, els.tabAttn]) {
    n.hidden = badge === 0;
    n.title = badgeTip;
    n.classList.toggle("is-new", needsCount === 0);
  }
  els.tabAttn.textContent = String(badge);
  els.agyPill.hidden = !start.settled() || !startAi && !start.failed() && !start.reading();
  const pinned = startAi === "agy" && agyChat && oc.target?.mode === "pinned";
  const next = !pinned && start.family(startAi)?.auto?.label || startAi === "agy" && oc?.target?.resolvedLabel;
  els.agyPill.title = next ? `${START.title} · ${next}` : START.title;
  els.agyPill.setAttribute("aria-label", els.agyPill.title);
  if (els.agyLogo.dataset.ai !== startAi) {
    els.agyLogo.dataset.ai = startAi;
    els.agyLogo.replaceChildren(...startAi ? [familyBadge(startAi)] : []);
  }
  if (startAi !== "agy" || !agyChat) renderStartPill(start.family(startAi));
  if (agyChat && agyInfo) {
    if (startAi === "agy") renderAgyPill(oc, agyInfo, activePct);
    const warn = Boolean(agyInfo.issue);
    els.warnStrip.hidden = !warn;
    if (warn && agyInfo.issue) {
      const { msg, cmd } = agyInfo.issue;
      els.warnStrip.replaceChildren(
        ...[
          el("span", { class: "sb-strip-text", title: msg, text: msg }),
          cmd ? el("button", {
            class: "sb-strip-btn",
            type: "button",
            text: STR.copySetup,
            onclick: async (ev) => {
              ev.stopPropagation();
              const btn = ev.currentTarget;
              const copied = await copyPlainText(cmd, msg, btn);
              if (copied) {
                toast(STR.copied);
                if (btn) {
                  btn.textContent = STR.copied;
                  setTimeout(() => {
                    if (btn.isConnected) btn.textContent = STR.copySetup;
                  }, 1400);
                }
              }
            }
          }) : null
        ].filter(Boolean)
      );
    }
  } else {
    els.warnStrip.hidden = true;
  }
  requestAnimationFrame(() => updateSegThumb(false));
}
function renderAgyPill(oc, agyInfo, optPct) {
  const t = oc.target;
  const known = !agyInfo.single && agyInfo.mode === "auto" ? start.family("agy") : null;
  const activePct = known?.auto ? known.accounts.find((a) => a.ref === known.auto.ref)?.leftPercent ?? null : optPct;
  const resolved = known?.auto?.label || (agyInfo.single ? agyInfo.activeOpt?.label : t?.resolvedLabel || agyInfo.activeOpt?.label) || t?.resolvedAccount || t?.account || STR.agyAuto;
  const hasAlert = Boolean(agyInfo.issue || agyInfo.pinnedLow || agyInfo.singleLow);
  const isDanger = Boolean(
    agyInfo.issue?.severity === "danger" || (agyInfo.pinnedLow || agyInfo.singleLow) && agyInfo.activeLimited
  );
  const isPinned = !agyInfo.single && agyInfo.mode === "pinned";
  els.agyPill.classList.toggle("warn", hasAlert && !isDanger);
  els.agyPill.classList.toggle("danger", isDanger);
  els.agyPill.classList.toggle("pinned", isPinned && !hasAlert);
  els.agyPill.classList.toggle("single", agyInfo.single);
  els.agyDot.hidden = !hasAlert;
  els.agyDot.className = `status-dot ${isDanger ? "danger" : "warn"}`;
  els.agyPin.hidden = !isPinned || Boolean(agyInfo.issue);
  if (agyInfo.issue) {
    els.agyText.replaceChildren(document.createTextNode(agyInfo.issue.badge));
    els.agyPct.hidden = true;
    els.agyPct.textContent = "";
  } else if (agyInfo.single) {
    els.agyText.replaceChildren(document.createTextNode(resolved));
    els.agyPct.hidden = activePct === null;
    els.agyPct.textContent = activePct !== null ? `${activePct}%` : "";
  } else if (isPinned) {
    els.agyText.replaceChildren(document.createTextNode(resolved));
    els.agyPct.hidden = activePct === null;
    els.agyPct.textContent = activePct !== null ? `${activePct}%` : "";
  } else {
    els.agyText.replaceChildren(
      el("span", { class: "agy-pill-auto", text: STR.agyAuto }),
      el("span", { class: "agy-pill-arrow", text: "→" }),
      el("span", { class: "agy-pill-target", text: resolved })
    );
    els.agyPct.hidden = activePct === null;
    els.agyPct.textContent = activePct !== null ? `${activePct}%` : "";
  }
}
function renderStartPill(family) {
  els.agyPill.classList.remove("danger", "pinned");
  els.agyPill.classList.toggle(
    "warn",
    Boolean(family && !family.auto && family.accounts.some((a) => a.state !== "api"))
  );
  els.agyPill.classList.remove("single");
  els.agyDot.hidden = true;
  els.agyPin.hidden = true;
  els.agyText.replaceChildren(
    el("span", { class: "agy-pill-target", text: family?.auto?.label ?? START.title })
  );
  const left = family?.accounts.find((a) => a.ref === family.auto?.ref)?.leftPercent;
  els.agyPct.hidden = left === void 0;
  els.agyPct.textContent = left === void 0 ? "" : `${left}%`;
}
function renderSetup() {
  const { missing } = state.snapshot;
  root.classList.toggle("mode-setup", missing);
  els.setup.hidden = !missing;
  if (!missing) {
    state.setupTried = false;
    return;
  }
  if (!els.setup.firstChild) {
    const copy = el(
      "button",
      {
        class: "btn setup-copy",
        type: "button",
        title: STR.setupCopy,
        "aria-label": STR.setupCopy,
        onclick: async () => {
          if (!await copyPlainText(INSTALL_COMMAND, STR.setupCopy, copy)) return;
          copy.classList.add("done");
          copy.replaceChildren(svgIcon("check"));
          els.setupSay.textContent = STR.copied;
          setTimeout(() => {
            copy.classList.remove("done");
            copy.replaceChildren(svgIcon("copy"));
            els.setupSay.textContent = "";
          }, 1600);
        }
      },
      svgIcon("copy")
    );
    els.setupStill = el("p", { class: "setup-p setup-still", role: "status" });
    els.setupGo = el("button", {
      class: "btn btn-primary setup-go",
      type: "button",
      onclick: () => void manualRefresh()
    });
    els.setupSay = el("span", { class: "setup-say", role: "status" });
    els.setup.append(
      el(
        "div",
        { class: "setup-card" },
        el("h1", { class: "setup-title", text: STR.setupTitle }),
        el("p", { class: "setup-p setup-what", text: STR.setupWhat }),
        el("p", { class: "setup-p setup-how", text: STR.setupHow }),
        el("div", { class: "setup-cmd" }, el("code", { class: "setup-code", text: INSTALL_COMMAND }), copy),
        el("p", { class: "setup-p setup-then", text: STR.setupThen }),
        el(
          "div",
          { class: "setup-actions" },
          els.setupGo,
          el("button", {
            class: "setup-about",
            type: "button",
            text: STR.setupAbout,
            onclick: () => void orca?.shell?.openExternal?.(SIDEBY_URL)
          })
        ),
        els.setupStill,
        els.setupSay
      )
    );
  }
  els.setupGo.textContent = state.refreshing ? STR.setupChecking : STR.setupRefresh;
  els.setupGo.setAttribute("aria-busy", String(state.refreshing));
  const still = state.setupTried && !state.refreshing ? STR.setupStill : "";
  if (still || !state.refreshing) els.setupStill.textContent = still;
  els.setupStill.classList.toggle("dim", state.refreshing);
}
var copiesKnown = false;
function renderIndexStrip() {
  const h2 = state.history;
  const building = h2?.state === "building";
  const two = Boolean(state.snapshot.twoCopies);
  if (state.liveLoaded && !copiesKnown) {
    copiesKnown = true;
    els.copiesStrip.classList.add("at-once");
    els.copiesStrip.classList.toggle("open", two);
    void els.copiesStrip.offsetHeight;
    els.copiesStrip.classList.remove("at-once");
  } else els.copiesStrip.classList.toggle("open", two);
  els.indexStrip.hidden = !building;
  if (building) {
    const done = Number(h2.progress?.done) || 0;
    const total = Number(h2.progress?.total) || 0;
    const pct = total > 0 ? Math.min(100, Math.round(done / total * 100)) : 20;
    els.indexStrip.replaceChildren(
      el("span", { text: STR.indexingBar(done, total) }),
      el(
        "div",
        { class: "sb-prog-track" },
        el("div", { class: "sb-prog-fill", style: { width: `${pct}%` } })
      )
    );
  }
  const err = state.snapshot.missing ? null : state.snapshot.error;
  els.noticeStrip.hidden = !err;
  if (err) {
    morphKids(els.noticeStrip, [
      el("span", { class: "sb-strip-text", title: err, text: err }),
      el("button", {
        class: "sb-strip-btn",
        type: "button",
        text: STR.retry,
        onclick: () => void manualRefresh()
      })
    ]);
  }
}
function renderNow(liveOnly) {
  const bar = els.nowBar;
  bar.hidden = !liveOnly || !state.snapshot.sessions.length;
  const s = frontRow();
  const { front } = state;
  const title = s ? s.title || s.label : !front ? "" : front.cutOff ? STR.nowCutOff : front.ai || front.kind === "chat" || front.row ? STR.nowNew : STR.nowNoAi;
  const where = s ? s.bot ? s.place : livePlace(s, false) : front?.workspace || "";
  const place = where === title ? "" : where;
  const sig = JSON.stringify([Boolean(s), title, place, s?.family, s?.account]);
  if (bar._sig === sig) return;
  bar._sig = sig;
  bar.disabled = !s;
  bar.classList.toggle("is-none", !s);
  bar.replaceChildren(
    ...[
      el("span", { class: "now-word", text: STR.currentTag }),
      s ? familyBadge(s.family, s.account) : null,
      el("span", { class: "next-title", text: title }),
      place ? el("span", { class: "next-why", text: place }) : null
    ].filter(Boolean)
  );
  bar.setAttribute("aria-label", [`${STR.currentTag}: ${title}`, place].filter(Boolean).join(", "));
  bar.title = [title, place, s ? STR.nowTip : ""].filter(Boolean).join("\n");
}
function renderNext(liveOnly) {
  const s = nextRow();
  els.nextBar.hidden = !liveOnly || !state.snapshot.sessions.length;
  els.nextBar.disabled = !s;
  els.nextBar.classList.toggle("is-clear", !s);
  if (!s) {
    if (els.nextBar._sig === "") return;
    els.nextBar._sig = "";
    els.nextBar.classList.remove("is-needs");
    els.nextBar.removeAttribute("aria-label");
    els.nextBar.title = STR.nextTip;
    els.nextBar.replaceChildren(
      svgIcon("check", 12),
      el("span", { class: "next-title", text: STR.nothingNext })
    );
    return;
  }
  const needs = s.status === "needs-you";
  const why = [needs ? whyText(s) : STR.newReply, s.bot ? s.place : s.projectName].filter(Boolean);
  const title = s.title || s.label;
  const sig = JSON.stringify([needs, title, why]);
  if (els.nextBar._sig === sig) return;
  els.nextBar._sig = sig;
  els.nextBar.classList.toggle("is-needs", needs);
  els.nextBar.replaceChildren(
    el("span", { class: "next-word", text: STR.next }),
    stateGlyph(needs ? "needs" : "new"),
    el("span", { class: "next-title", text: title }),
    el("span", { class: "next-why", text: why.join(" · ") }),
    el("kbd", { class: "next-key", "aria-hidden": "true", text: "N" })
  );
  els.nextBar.setAttribute("aria-label", `${STR.next}: ${title}, ${why.join(", ")}`);
  els.nextBar.title = `${title}
${why.join(" · ")}
${STR.nextTip}`;
}
function renderFilters() {
  const liveOnly = isLiveViewOnly();
  root.classList.toggle("mode-live", liveOnly);
  els.liveFilters.hidden = !liveOnly;
  els.histFilters.hidden = liveOnly;
  els.searchFilterBtn.hidden = liveOnly;
  const sessions = state.snapshot.sessions || [];
  const hereCount = sessions.filter((s) => s.inWorkspace).length;
  const attnCount = sessions.filter((s) => s.status === "needs-you").length;
  const newCount = sessions.filter((s) => s.unread).length;
  const byProject = state.liveBy === "project";
  if (byProject && state.liveScope === "here") state.liveScope = "all";
  if (state.liveScope === "attn" && attnCount === 0) state.liveScope = "all";
  if (state.liveScope === "new" && !sessions.some(isNewReply)) state.liveScope = "all";
  els.scopeNew.hidden = newCount === 0 && state.liveScope !== "new";
  els.scopeNewN.textContent = String(newCount);
  els.scopeNew.classList.toggle("on", state.liveScope === "new");
  els.scopeAllN.textContent = String(runningCount(sessions));
  els.scopeAll.classList.toggle("on", state.liveScope === "all");
  const ws = state.snapshot.workspaceName;
  els.scopeHere.hidden = byProject || !ws && hereCount === 0;
  els.scopeHereText.textContent = root.clientWidth < 400 ? STR.scopeHereShort : STR.scopeHere;
  els.scopeHere.title = ws ? `${STR.scopeHere}: ${ws}` : STR.scopeHere;
  els.scopeHereN.textContent = String(hereCount);
  els.scopeHere.classList.toggle("on", state.liveScope === "here");
  els.scopeAttn.hidden = attnCount === 0;
  els.scopeAttnN.textContent = String(attnCount);
  els.scopeAttn.classList.toggle("on", state.liveScope === "attn");
  els.liveByLabel.textContent = byProject ? STR.grpProject : STR.grpStatus;
  renderNow(liveOnly);
  renderNext(liveOnly);
  els.chipHere.hidden = !ws;
  if (ws) {
    els.chipHere.textContent = STR.here;
    els.chipHere.title = `${STR.scopeHere}: ${ws}`;
    els.chipHere.classList.toggle("on", state.onlyHere);
  }
  els.chipClosed.textContent = root.clientWidth < 400 ? STR.closedShort : STR.closedChip;
  els.chipClosed.classList.toggle("on", state.closed);
  els.chipClosed.setAttribute("aria-pressed", String(state.closed));
  els.btnSince.hidden = state.closed;
  els.btnGroup.hidden = state.closed;
  const curSince = sinceOptions().find((o) => o.value === state.since) || sinceOptions()[2];
  els.sinceLabel.textContent = curSince.label;
  els.btnSince.setAttribute("aria-expanded", String(state.openPopover === "since"));
  const gOpts = groupOptions();
  const activeGroup = state.groupBy === "category" && !state.projectCategories ? "day" : state.groupBy;
  const curGroup = gOpts.find((o) => o.value === activeGroup) || gOpts[0];
  els.groupLabelEl.textContent = curGroup.label;
  els.btnGroup.setAttribute("aria-expanded", String(state.openPopover === "group"));
  const activeParts = [];
  if (state.family) activeParts.push(FAMILY_NAMES[state.family] || state.family);
  if (state.account) activeParts.push(state.account);
  if (state.tools) activeParts.push(ZH ? "工具输出" : "Tools");
  if (state.scripts) activeParts.push(ZH ? "脚本" : "Scripts");
  const activeCount = activeParts.length;
  els.activeFilterChip.hidden = activeCount === 0;
  if (activeCount > 0) {
    els.activeFilterChip.textContent = activeCount === 1 ? activeParts[0] : `${activeParts[0]} +${activeCount - 1}`;
    els.activeFilterChip.title = activeParts.join(", ");
  }
  els.searchFilterBadge.hidden = activeCount === 0;
  els.searchFilterBadge.textContent = String(activeCount);
  els.searchFilterBtn.classList.toggle("on", activeCount > 0);
}
function renderProjectsPane() {
  const list2 = state.projects;
  const sig = JSON.stringify([
    list2,
    state.projectCategories,
    state.project,
    state.category,
    state.onlyHere,
    prefs.catFold
  ]);
  if (sig === state.lastDrawnProjSig) return;
  state.lastDrawnProjSig = sig;
  if (!list2) {
    els.projPane.replaceChildren();
    return;
  }
  const total = list2.reduce((n, p) => n + (Number(p.sessions) || 0), 0);
  const nodes = [
    el(
      "button",
      {
        key: "all",
        class: `proj-item${!state.project && !state.category && !state.onlyHere ? " active" : ""}`,
        type: "button",
        onclick: () => {
          state.project = "";
          state.category = "";
          state.onlyHere = false;
          prefs.onlyHere = false;
          savePrefs();
          renderFilters();
          renderProjectsPane();
          void loadHistory(false);
        }
      },
      el("span", { class: "proj-name", text: STR.allProjects }),
      el("span", { class: "proj-n", text: String(total) })
    )
  ];
  const projBtn = (p) => el(
    "button",
    {
      key: `project:${p.project}`,
      class: `proj-item${state.project === p.project ? " active" : ""}`,
      type: "button",
      title: p.project,
      onclick: () => {
        state.project = p.project;
        state.category = "";
        state.onlyHere = false;
        prefs.onlyHere = false;
        savePrefs();
        renderFilters();
        renderProjectsPane();
        void loadHistory(false);
      }
    },
    el("span", { class: `proj-name${p.gone ? " proj-gone" : ""}`, text: p.name }),
    el("span", { class: "proj-n", text: String(p.sessions) })
  );
  if (!state.projectCategories) {
    for (const p of list2) nodes.push(projBtn(p));
  } else {
    const byCat = /* @__PURE__ */ new Map();
    for (const p of list2) {
      const c = p.category || "";
      if (!byCat.has(c)) byCat.set(c, []);
      byCat.get(c).push(p);
    }
    const order = categoryOrder([...byCat.keys()], []);
    for (const c of order) {
      const ps = byCat.get(c);
      const folded = Boolean(prefs.catFold[c]);
      const sum = ps.reduce((n, x2) => n + (Number(x2.sessions) || 0), 0);
      nodes.push(
        el(
          "button",
          {
            key: `category:${c}`,
            class: "proj-cat-btn",
            type: "button",
            title: c || STR.noCategory,
            onclick: () => {
              prefs.catFold[c] = !folded;
              savePrefs();
              renderProjectsPane();
            }
          },
          el("span", { class: "proj-cat-name", text: `${folded ? "▸" : "▾"} ${c || STR.noCategory}` }),
          el("span", { class: "proj-n", text: String(sum) })
        )
      );
      if (!folded) {
        for (const p of ps) nodes.push(projBtn(p));
      }
    }
  }
  morphKids(els.projPane, nodes);
}
function whyText(s) {
  if (s.reason === "host-waits") return STR.whyHost;
  if (s.reason === "message-to-approve") return STR.whyApprove;
  if (s.reason === "message-to-paste") return STR.whyPaste;
  if (s.waitingFor?.urgent) return STR.whyUrgent;
  if (s.waitingFor?.kind === "deferred") return STR.whyDeferred;
  if (s.reason === "pending-decision") return STR.whyDecision;
  return STR.needsYou;
}
function stateGlyph(state2) {
  const said = state2 === "new" ? { role: "img", "aria-label": STR.newReply } : { "aria-hidden": "true" };
  const glyph = el("span", { class: `state-glyph ${state2}`, ...said });
  if (state2 === "needs") glyph.append(svgIcon("asks", 13));
  return glyph;
}
var glyphOf = (s) => s.status === "needs-you" ? "needs" : s.status === "busy" ? "busy" : s.unread ? "new" : "quiet";
function statusSignal(s, { glyph = false } = {}) {
  const status = s.status;
  if (status === "needs-you") return el("span", { class: "s-status-warn", text: whyText(s) });
  if (status === "unknown" || isNewReply(s)) return null;
  if (status === "busy") {
    return el("span", { class: "s-status-working" }, glyph ? stateGlyph("busy") : null, STR.working);
  }
  if (status === "sleeping") return el("span", { class: "s-status-quiet", text: STR.sleeping });
  return el("span", { class: "s-status-quiet", text: STR.idle });
}
var CHIP_NOTE_MS = 6e3;
var ROWS_SETTLE_MS = 350;
var chipRows = /* @__PURE__ */ new Map();
var chipSent = /* @__PURE__ */ new Map();
var chipKey = (s) => `${s.seenRef} ${s.sessionId} ${s.lastReply?.at ?? ""}`;
function pruneChips(sessions) {
  const waiting = new Set(sessions.filter((s) => s.waits).map(chipKey));
  for (const k2 of [...chipRows.keys()]) if (!waiting.has(k2)) chipRows.delete(k2);
  const now = new Map(sessions.map((s) => [`${s.seenRef} ${s.sessionId}`, s]));
  for (const [k2, e] of [...chipSent]) {
    const s = now.get(e.row);
    if (s && (chipKey(s) !== k2 || !s.waits && !(e.unclear && s.lastReply?.at))) chipSent.delete(k2);
  }
  while (chipSent.size > 200) chipSent.delete(chipSent.keys().next().value);
  const read2 = sessions.filter((s) => s.waits && s.skills);
  const some = read2.some((s) => s.skills.length);
  if (read2.length && prefs.chips !== some) {
    prefs.chips = some;
    savePrefs();
  }
}
async function sendChip(s, c) {
  const key = chipKey(s);
  if (chipSent.has(key)) return;
  const row = `${s.seenRef} ${s.sessionId}`;
  const show = (entry) => {
    if (entry) chipSent.set(key, { ...entry, row });
    else chipSent.delete(key);
    renderList();
  };
  show({ text: STR.chipSending(c.call), tone: "" });
  const res = await orca.plugin.request("skills.send", {
    name: c.name,
    sessionId: s.sessionId,
    ref: s.seenRef,
    since: s.lastReply?.at ?? ""
  }).catch(() => null);
  const outcome = res?.outcome ?? "unconfirmed";
  if (outcome === "sent") return show({ text: STR.chipSent(c.call), tone: "ok" });
  const unclear = outcome !== "skipped" && outcome !== "failed";
  const text4 = STR.chipWhy[res?.reason] ?? STR.chipWhy[unclear ? "no-answer" : "send-failed"];
  show({ text: text4, tone: "warn", unclear });
  if (!unclear) setTimeout(() => chipSent.get(key)?.text === text4 && show(null), CHIP_NOTE_MS);
}
function chipLine(s) {
  if (!s.waits) return null;
  const key = chipKey(s);
  const note = chipSent.get(key);
  if (note)
    return el(
      "div",
      { class: "s-chips" },
      el("span", { key: "note", class: `s-chip-note ${note.tone}`, role: "status", text: note.text })
    );
  if (!chipRows.has(key) && s.skills?.length) chipRows.set(key, rowSkills(s.skills, s.waits));
  const chips = chipRows.get(key) ?? (s.skills ? [] : void 0);
  if (chips ? !chips.length : !prefs.chips) return null;
  return el(
    "div",
    { class: "s-chips" },
    ...(chips ?? []).map(
      (c) => el("button", {
        key: `chip ${c.name}`,
        class: "s-chip",
        type: "button",
        title: STR.chipTip(c.call, c.hint),
        "aria-label": STR.chipTo(c.call, s.title || s.label),
        text: c.name,
        onclick: (ev) => {
          ev.stopPropagation();
          if (ev.detail > 1 || performance.now() - state.rowsMovedAt < ROWS_SETTLE_MS) return;
          void sendChip(s, c);
        },
        ondblclick: (ev) => ev.stopPropagation()
      })
    )
  );
}
var askButton = (row) => el(
  "button",
  {
    key: "ask",
    class: "ic-btn act-ic act-ask",
    type: "button",
    title: SIDE.rowTip,
    "aria-label": SIDE.rowTip,
    onclick: (ev) => {
      ev.stopPropagation();
      openSide(row);
    }
  },
  svgIcon("ask", 13)
);
function livePlace(s, inProject) {
  if (s.bot) return s.place && s.place !== s.title ? s.place : "";
  const name = s.projectName || "";
  const own3 = s.place || (s.cwd && s.cwd !== s.project ? shortFolder(s.cwd).split(" / ").pop() : "");
  return [inProject ? "" : name, own3 === name ? "" : own3].filter(Boolean).join(" / ");
}
function buildLiveRow(s, words2, inProject) {
  const key = `${s.account || ""}\0${s.sessionId}`;
  const selected = state.selectedKey === key;
  const jumping = state.jumpingKey === key;
  const copied = state.copiedKey === `live:${s.sessionId}`;
  const busy = state.busyKey === `open:${s.sessionId}` || state.busyKey === key;
  const front = state.front ? isFront(s) : s.isCurrent;
  const isSleeping = String(s.sessionId || "").startsWith("sleeping:");
  const abnormalBinding = s.bindingState === "bound-missing" || s.bindingState === "bound-disabled" || s.bindingState === "unbound" || s.bindingState === "pre-existing";
  const acctText = !abnormalBinding ? s.accountBadge || s.account : s.account;
  const metaNodes = [
    acctText ? el("span", { class: "s-meta-acct", text: acctText }) : null,
    abnormalBinding && s.accountBadge ? el("span", {
      class: `s-badge ${s.bindingState === "bound-missing" ? "err" : s.bindingState === "bound-disabled" ? "warn" : "neutral"}`,
      text: s.accountBadge
    }) : null,
    s.bot && !inProject ? el("span", { class: "s-badge neutral", text: "Bot" }) : null,
    livePlace(s, inProject) ? el("span", { class: "s-meta-proj", text: livePlace(s, inProject), title: s.cwd }) : null,
    !s.openKind && s.status !== "sleeping" ? el("span", { class: "s-status-quiet", text: STR.outsideOrca }) : null,
    statusSignal(s),
    s.waitingFor?.more ? el("span", { class: "s-status-quiet", text: STR.moreWaiting(s.waitingFor.more) }) : null
  ].filter(Boolean);
  const liveRowObj = { ...s, key, accountLabel: s.account, _live: true };
  const wide = isWide2();
  const actions2 = el(
    "div",
    { class: "s-actions" },
    s.canTag && s.tagKey && s.accountBadge ? el(
      "button",
      {
        key: "tagChat",
        class: "ic-btn act-ic",
        type: "button",
        title: STR.tagChat(s.accountBadge),
        "aria-label": STR.tagChat(s.accountBadge),
        onclick: (ev) => {
          ev.stopPropagation();
          void doTagChat(s.tagKey);
        }
      },
      svgIcon("tag", 12)
    ) : null,
    wide && s.openKind && !front ? el("button", {
      key: "jump",
      class: "act-pill act-jump",
      type: "button",
      disabled: busy,
      text: STR.jump,
      title: s.openKind === "tab" ? STR.openOrcaTab : STR.openOrcaWs,
      onclick: (ev) => {
        ev.stopPropagation();
        void doOpenLive(s);
      }
    }) : null,
    askable(s) ? askButton(s) : null,
    !wide && !isSleeping ? el(
      "button",
      {
        key: "viewConv",
        class: "ic-btn act-ic",
        type: "button",
        title: STR.viewConv,
        "aria-label": STR.viewConv,
        onclick: (ev) => {
          ev.stopPropagation();
          void selectAndRead(liveRowObj, true, true);
        }
      },
      svgIcon("eye", 12)
    ) : null,
    el(
      "button",
      {
        key: "copyIcon",
        class: `ic-btn act-ic${copied ? " copied" : ""}`,
        type: "button",
        title: copied ? STR.copied : STR.copyAi,
        "aria-label": copied ? STR.copied : STR.copyAi,
        onclick: (ev) => {
          ev.stopPropagation();
          void doCopy("live", s, "reference");
        }
      },
      svgIcon(copied ? "check" : "copy", 12)
    ),
    el(
      "button",
      {
        key: "more",
        class: "ic-btn act-ic",
        type: "button",
        title: STR.more,
        "aria-label": STR.more,
        onclick: (ev) => {
          ev.stopPropagation();
          openRowMenu({ kind: "live", row: s }, ev.currentTarget);
        }
      },
      svgIcon("more", 12)
    )
  );
  const attention3 = s.status === "needs-you" || isNewReply(s);
  const said = sessionSaid(s);
  const age = said?.at ? el("span", { class: "s-time", "data-age": said.at, text: whenLabel(said.at) }) : null;
  const fresh = s.unread ? el("span", { class: "s-new", "aria-hidden": "true", text: STR.newWord }) : null;
  const jumpHint = !age && s.openKind && !front ? el("span", { class: "s-jump-hint", "aria-hidden": "true", text: "↗" }) : null;
  return el(
    "div",
    {
      class: `s-row is-live${selected ? " selected" : ""}${jumping ? " jumping" : ""}${s.unread ? " unread" : ""}${front ? " is-front" : ""}`,
      role: "listitem",
      ...front ? { "aria-current": "true" } : {},
      tabindex: "0",
      "data-key": key,
      onclick: () => {
        if (isWide2()) {
          void selectAndRead(liveRowObj, false, true);
          return;
        }
        if (s.openKind) {
          void doOpenLive(s);
        } else {
          toast(STR.outsidePreview);
          void selectAndRead(liveRowObj, true, true);
        }
      },
      ondblclick: () => {
        if (s.openKind) void doOpenLive(s);
      }
    },
    el(
      "div",
      { class: "s-top" },
      stateGlyph(glyphOf(s)),
      familyBadge(s.family, s.account),
      el(
        "span",
        { class: "s-title", title: s.title || s.label },
        ...highlightNodes(s.title || s.label, words2)
      ),
      front ? el("span", { class: "s-badge s-front", text: STR.currentTag }) : null,
      fresh,
      age,
      jumpHint,
      actions2
    ),
    said?.text ? el("div", { class: `s-said${attention3 ? "" : " one-line"}`, title: said.text, text: said.text }) : null,
    el("div", { class: "s-meta" }, ...metaNodes),
    s.canRebind ? el(
      "div",
      { class: "s-rebind" },
      el("button", {
        key: "rebind",
        class: "act-pill act-rebind",
        type: "button",
        disabled: Boolean(state.busyKey?.startsWith("rebind:")),
        text: STR.rebind,
        title: STR.rebindTip,
        onclick: (ev) => {
          ev.stopPropagation();
          void doRebindChat(s);
        }
      })
    ) : null,
    hand?.rowLine(s) ?? null,
    chipLine(s)
  );
}
var placeText = (r, hideProject) => [hideProject ? "" : r.projectName || shortFolder(r.cwd), r.branch].filter(Boolean).join(" / ");
function buildHistoryRow(rawRow, words2, hideProject) {
  const r = resolveHistoryRow(rawRow);
  const selected = state.selectedKey === r.key;
  const jumping = state.jumpingKey === r.key;
  const copied = state.copiedKey === `history:${r.key}`;
  const busy = state.busyKey === r.key;
  const canJump = canJumpTo(r);
  const wide = isWide2();
  const metaNodes = [
    r.accountLabel ? el("span", { class: "s-meta-acct", text: r.accountLabel }) : null,
    r.live ? statusSignal(matchLiveSession(r) || { status: r.liveStatus || "busy" }, { glyph: true }) : null,
    r.action === "elsewhere" ? el("span", { class: "s-status-quiet", text: STR.outsideOrca }) : null,
    placeText(r, hideProject) ? el("span", {
      class: "s-meta-proj",
      text: placeText(r, hideProject),
      title: [r.cwd || r.project, r.branch].filter(Boolean).join("\n")
    }) : null,
    r.messages ? el("span", { class: "s-meta-num", text: STR.msgs(r.messages) }) : null,
    r.children ? el("span", { class: "s-meta-num", text: STR.kids(r.children) }) : null,
    r.cwdGone ? el("span", { class: "s-meta-num", text: STR.dirGone }) : null
  ].filter(Boolean);
  const primary = canJump ? el("button", {
    key: "jump",
    class: "act-pill act-jump",
    type: "button",
    disabled: busy,
    text: STR.jump,
    title: r.openKind === "workspace" ? STR.openOrcaWs : STR.openOrcaTab,
    onclick: (ev) => {
      ev.stopPropagation();
      void doOpenOrResumeHistory(rawRow, void 0, true);
    }
  }) : r.action === "resume" ? el("button", {
    key: "resume",
    class: "act-pill",
    type: "button",
    disabled: busy,
    text: busy ? STR.opening : r.botChat ? STR.reopen : STR.resume,
    title: r.botChat ? STR.reopenTip : void 0,
    onclick: (ev) => {
      ev.stopPropagation();
      void doOpenOrResumeHistory(rawRow);
    }
  }) : r.action === "started" ? el("span", { class: "s-badge ok", text: STR.started }) : null;
  const previewBtn = canJump && !wide ? el(
    "button",
    {
      key: "viewConv",
      class: "ic-btn act-ic",
      type: "button",
      title: STR.viewConv,
      "aria-label": STR.viewConv,
      onclick: (ev) => {
        ev.stopPropagation();
        void selectAndRead(r, true, true);
      }
    },
    svgIcon("eye", 12)
  ) : null;
  const chatBtn = normalizeFamily(r.family, r.account) === "agy" && !r.live && !r.botChat ? el("button", {
    key: "chat",
    class: "act-pill",
    type: "button",
    disabled: busy,
    text: STR.chat,
    onclick: (ev) => {
      ev.stopPropagation();
      void doOpenOrResumeHistory(rawRow, "chat");
    }
  }) : null;
  const copyBtn = canJump && !wide ? el(
    "button",
    {
      key: "copyIcon",
      class: `ic-btn act-ic${copied ? " copied" : ""}`,
      type: "button",
      title: copied ? STR.copied : STR.copyAi,
      "aria-label": copied ? STR.copied : STR.copyAi,
      onclick: (ev) => {
        ev.stopPropagation();
        void doCopy("history", r, "reference");
      }
    },
    svgIcon(copied ? "check" : "copy", 12)
  ) : el("button", {
    key: "copy",
    class: `act-pill act-copy${copied ? " copied" : ""}`,
    type: "button",
    title: copied ? STR.copied : STR.copyAi,
    text: copied ? STR.copied : STR.copy,
    onclick: (ev) => {
      ev.stopPropagation();
      void doCopy("history", r, "reference");
    }
  });
  const actions2 = el(
    "div",
    { class: "s-actions" },
    primary,
    previewBtn,
    chatBtn,
    copyBtn,
    el(
      "button",
      {
        key: "more",
        class: "ic-btn act-ic",
        type: "button",
        title: STR.more,
        "aria-label": STR.more,
        onclick: (ev) => {
          ev.stopPropagation();
          openRowMenu({ kind: "history", row: rawRow }, ev.currentTarget);
        }
      },
      svgIcon("more", 12)
    )
  );
  const rawSnip = cleanSnippet(r.snippet || r.preview || "");
  const snip = rawSnip && rawSnip.toLowerCase() !== (r.title || "").trim().toLowerCase() ? rawSnip : "";
  const at2 = r.closedAt || r.updatedAt;
  const ageEl = at2 ? el("span", {
    class: "s-time",
    "data-age": at2,
    "data-closed": r.closedAt ? "" : void 0,
    title: state.closed && !r.closedAt ? STR.closedUnknown : void 0,
    text: r.closedAt ? STR.closedAt(whenLabel(at2)) : whenLabel(at2)
  }) : null;
  const jumpHint = canJump ? el("span", { class: "s-jump-hint", "aria-hidden": "true", text: "↗" }) : null;
  return el(
    "div",
    {
      class: `s-row${canJump ? " is-jumpable" : ""}${selected ? " selected" : ""}${jumping ? " jumping" : ""}`,
      role: "listitem",
      tabindex: "0",
      "data-key": r.key,
      onclick: () => {
        if (!isWide2() && canJump) {
          void doOpenOrResumeHistory(rawRow, void 0, true);
          return;
        }
        if (!isWide2() && r.action === "elsewhere") toast(STR.outsidePreview);
        void selectAndRead(r, !isWide2(), true);
      },
      ondblclick: () => {
        if (canJump || r.action === "resume") void doOpenOrResumeHistory(rawRow, void 0, canJump);
      }
    },
    el(
      "div",
      { class: "s-top" },
      familyBadge(r.family, r.account || r.accountLabel),
      el("span", { class: "s-title", title: r.title }, ...highlightNodes(r.title, words2)),
      ageEl,
      jumpHint,
      actions2
    ),
    el("div", { class: "s-meta" }, ...metaNodes),
    snip ? el("div", { class: "s-snip" }, ...highlightNodes(snip, words2)) : null
  );
}
function renderList(force = false, ease = false) {
  const key = document.activeElement?.closest?.(".s-row")?.getAttribute("data-key");
  drawList(force, ease);
  syncFoldAll();
  if (key && !els.listPane.contains(document.activeElement)) {
    findRowEl(key)?.focus({ preventScroll: true });
  }
}
function findRowEl(key) {
  return [...els.listPane.querySelectorAll(".s-row")].find((n) => n.getAttribute("data-key") === key);
}
function putList(nodes, { ease = false, hold = false, held: held2 = false } = {}) {
  const pane = els.listPane;
  const keyOf2 = (n) => n._key || n.getAttribute("data-key") || n.className;
  const scroll = pane.scrollTop;
  const have = /* @__PURE__ */ new Map();
  for (const n of pane.children) {
    const k2 = keyOf2(n);
    if (!have.has(k2)) have.set(k2, []);
    have.get(k2).push(n);
  }
  const fresh = [];
  const want = nodes.map((n) => {
    const old = have.get(keyOf2(n))?.shift();
    if (old && old.nodeName === n.nodeName) return [old, n];
    fresh.push(n);
    return [n, null];
  });
  const staying = new Set(want.map(([n]) => n));
  let mark = null;
  const heading = hold ? pane.querySelector(".grp-line:hover") : null;
  if (heading && staying.has(heading)) mark = heading;
  else if (hold && (scroll > 0 || held2)) {
    const edge = pane.getBoundingClientRect().top;
    const rows = [...pane.children].filter((n) => staying.has(n) && n.classList.contains("s-row"));
    mark = rows.find((n) => n.matches(".s-row:hover")) || rows.find((n) => n.getBoundingClientRect().bottom > edge);
  }
  const markTop = mark?.getBoundingClientRect().top;
  const rowsWere = [...pane.children].filter((n) => n.classList.contains("s-row"));
  const topsWere = new Map(rowsWere.map((n) => [n, n.getBoundingClientRect().top]));
  for (const n of [...pane.children]) if (!staying.has(n)) n.remove();
  let at2 = pane.firstChild;
  for (const [n, next] of want) {
    if (n === at2) at2 = at2.nextSibling;
    else pane.insertBefore(n, at2);
    if (next && next !== n) morph(n, next);
  }
  const rowsNow = want.map(([n]) => n).filter((n) => n.classList.contains("s-row"));
  if (pane.scrollTop !== scroll) pane.scrollTop = scroll;
  if (mark) {
    const moved = mark.getBoundingClientRect().top - markTop;
    if (moved) pane.scrollTop += moved;
  }
  if (rowsWere.length !== rowsNow.length || rowsNow.some((n, i) => n !== rowsWere[i] || Math.abs(n.getBoundingClientRect().top - topsWere.get(n)) > 1))
    state.rowsMovedAt = performance.now();
  if (ease) easeIn(fresh);
}
function historyRow(r, words2, hideProject, onPage) {
  const live = matchLiveSession(r);
  const now = [state.selectedKey, state.jumpingKey, state.busyKey].map((k2) => k2 === r.key);
  const sig = JSON.stringify([
    r,
    live,
    live && isNewReply(live),
    now,
    state.copiedKey === `history:${r.key}`,
    words2,
    hideProject,
    isWide2(),
    whenLabel(r.updatedAt)
  ]);
  const old = onPage.get(r.key);
  if (old?._sig === sig) return old;
  const row = buildHistoryRow(r, words2, hideProject);
  row._sig = sig;
  return row;
}
var liveFolds = () => state.liveScope === "all" ? prefs.collapsed : state.scopeFold;
var MAX_PROJECT_FOLDS = 100;
function setLiveFold(key, folded) {
  const folds = liveFolds();
  delete folds[key];
  folds[key] = folded;
  const onScreen = new Set(state.liveHeads.map((h2) => h2.key));
  const kept = Object.keys(folds).filter((k2) => k2.startsWith("project:") && !onScreen.has(k2));
  for (const k2 of kept.slice(0, -MAX_PROJECT_FOLDS)) delete folds[k2];
  if (folds === prefs.collapsed) savePrefs();
}
function toggleLive(key, folded) {
  setLiveFold(key, folded);
  foldList(key, folded);
}
function foldAllLive() {
  const folded = state.liveHeads.some((h2) => !h2.folded);
  for (const h2 of state.liveHeads) setLiveFold(h2.key, folded);
  els.listPane.scrollTop = 0;
  renderList(true, true);
}
function syncFoldAll() {
  const any = state.liveHeads.some((h2) => !h2.folded);
  const label = any ? STR.foldAll : STR.openAll;
  els.btnFoldAll.hidden = state.liveHeads.length < 2;
  if (els.btnFoldAll.title === label) return;
  els.btnFoldAll.title = label;
  els.btnFoldAll.setAttribute("aria-label", label);
  els.btnFoldAll.replaceChildren(svgIcon(any ? "foldAll" : "openAll", 13));
}
function projectHead(g2, folded) {
  const { name, marks } = groupWords(g2, ZH ? "zh" : "en");
  const here = frontRow() ? [...g2.rows, ...g2.asleep].some(isFront) : g2.here;
  const head = el(
    "button",
    {
      class: `grp-head grp-proj${here ? " grp-here" : ""}`,
      type: "button",
      title: g2.kind === "project" ? g2.key.slice("project:".length) : void 0,
      "data-group": g2.key,
      "aria-expanded": String(!folded),
      "aria-label": [name, here ? STR.currentTag : "", ...marks.map((m) => m.text)].filter(Boolean).join(", "),
      onclick: () => toggleLive(g2.key, !folded)
    },
    el(
      "span",
      { class: "grp-left" },
      el("span", { class: "grp-chev" }, svgIcon("chevDown", 12)),
      el("span", { class: "grp-title", text: name }),
      here ? el("span", { class: "s-badge brand", text: STR.currentTag }) : null
    ),
    el(
      "span",
      { class: "grp-marks" },
      ...marks.toReversed().map((m) => el("span", { key: m.kind, class: `grp-mark ${m.kind}`, text: m.text }))
    )
  );
  const line = el(
    "div",
    { class: "grp-line grp-proj-line" },
    head,
    g2.fresh ? el(
      "button",
      {
        key: "read",
        class: "ic-btn grp-read",
        type: "button",
        title: STR.markGroup(g2.fresh),
        "aria-label": `${STR.markGroup(g2.fresh)}: ${name}`,
        onclick: () => void markReplies(g2.rows, { all: true })
      },
      svgIcon("check", 13)
    ) : null
  );
  line._key = g2.key;
  return line;
}
function newTally(list2) {
  const n = state.liveScope === "new" ? list2.filter((s) => s.unread).length : 0;
  if (!n) return [];
  return [
    el(
      "div",
      { class: "grp-line grp-tally", key: "tally" },
      el("span", { text: STR.nNew(n) }),
      el("button", {
        class: "grp-act",
        type: "button",
        text: STR.markAllRead,
        onclick: () => void markReplies(list2, { all: true })
      })
    )
  ];
}
function projectNodes(list2, words2) {
  const groups = projectGroups(list2, { here: state.snapshot.project, shown: state.liveShown });
  const nodes = newTally(list2);
  state.liveHeads = groups.map((g2) => {
    if (!state.liveFold.has(g2.key)) state.liveFold.set(g2.key, state.liveScope === "all" && !g2.open);
    return { key: g2.key, folded: liveFolds()[g2.key] ?? state.liveFold.get(g2.key) };
  });
  state.liveShown = groups.flatMap((g2, i) => [
    g2.key,
    ...state.liveHeads[i].folded ? [] : g2.rows.map(groupRowId)
  ]);
  for (const [i, g2] of groups.entries()) {
    const { folded } = state.liveHeads[i];
    for (const s of [...g2.rows, ...g2.asleep]) state.liveIn.set(groupRowId(s), { key: g2.key, folded });
    nodes.push(projectHead(g2, folded));
    if (folded) continue;
    const inProject = g2.kind !== "asleep";
    for (const s of g2.rows) nodes.push(buildLiveRow(s, words2, inProject));
    const open = g2.kind === "asleep" || !g2.rows.length || state.asleepOpen.has(g2.key);
    const stuck = g2.kind === "asleep" ? [] : g2.asleep.filter((s) => !open && isFront(s) || s.canRebind && s.isCurrent);
    for (const s of stuck) nodes.push(buildLiveRow(s, words2, inProject));
    const asleep = g2.asleep.filter((s) => !stuck.includes(s));
    if (!asleep.length) continue;
    if (g2.kind !== "asleep" && g2.rows.length) {
      const more = el(
        "button",
        {
          class: "grp-more grp-asleep",
          type: "button",
          "aria-expanded": String(open),
          onclick: () => {
            state.asleepOpen[open ? "delete" : "add"](g2.key);
            foldList(`asleep:${g2.key}`, open);
          }
        },
        el("span", { class: "grp-chev" }, svgIcon("chevDown", 11)),
        STR.nAsleep(asleep.length)
      );
      more._key = `asleep:${g2.key}`;
      nodes.push(more);
    }
    if (open) for (const s of asleep) nodes.push(buildLiveRow(s, words2, inProject));
  }
  return nodes;
}
function drawList(force, ease = false) {
  if (state.pressing || state.openPopover && !force) {
    state.pendingRedraw = true;
    return;
  }
  const late = state.pendingRedraw;
  state.pendingRedraw = false;
  const words2 = queryWords();
  const hasQuery = words2.length > 0;
  const shownSessions = state.snapshot.sessions || [];
  const liveAll = shownSessions.filter((s) => matchesLive(s, words2));
  const h2 = state.history;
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
    isWide2(),
    h2 ? [h2.total, h2.state, h2.rows, h2.groups] : null,
    state.toolScan,
    prefs.collapsed,
    [...state.groupBusy]
  ]);
  if (!force && sig === state.lastDrawnListSig) return;
  state.lastDrawnListSig = sig;
  const how = { ease, hold: !force || late, held: late };
  const onPage = new Map([...els.listPane.children].map((n) => [n.getAttribute("data-key"), n]));
  const lead = state.mode === "live" && !hasQuery ? hand?.notices(shownSessions) ?? [] : [];
  const nodes = [...lead];
  state.liveHeads = [];
  state.liveIn.clear();
  if (state.mode === "live" && !hasQuery) {
    if (!state.liveLoaded && !liveAll.length) {
      for (let i = 0; i < 4; i++) {
        nodes.push(
          el(
            "div",
            { class: "sk-row" },
            el("div", { class: "sk-line", style: { width: "68%" } }),
            el("div", { class: "sk-line", style: { width: "44%" } })
          )
        );
      }
      putList(nodes, how);
      return;
    }
    if (!liveAll.length) {
      const hasAny = (state.snapshot.sessions || []).length > 0;
      const failed = !hasAny && Boolean(state.snapshot.error);
      putList(
        [
          ...lead,
          el(
            "div",
            { class: "state-box" },
            el("div", {
              class: "state-title",
              text: hasAny ? STR.noScopeTitle : failed ? STR.liveErrTitle : STR.noLiveTitle
            }),
            failed ? null : el("div", { class: "state-desc", text: hasAny ? STR.noScopeDesc : STR.noLiveDesc }),
            el(
              "div",
              { class: "state-actions" },
              hasAny ? el("button", {
                class: "btn btn-primary",
                type: "button",
                text: STR.showAllLive,
                onclick: () => setLiveScope("all")
              }) : el("button", {
                class: "btn btn-primary",
                type: "button",
                text: STR.browseHistory,
                onclick: () => setMode("history")
              })
            )
          )
        ],
        how
      );
      return;
    }
    if (state.liveBy === "project") {
      putList([...lead, ...projectNodes(liveAll, words2)], how);
      return;
    }
    if (state.liveScope !== "all") {
      nodes.push(...newTally(liveAll));
      for (const s of liveAll) nodes.push(buildLiveRow(s, words2, false));
      putList(nodes, how);
      return;
    }
    const newest = (a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0);
    const attnItems = liveAll.filter((s) => s.status === "needs-you").sort(
      (a, b) => Number(Boolean(b.waitingFor?.urgent)) - Number(Boolean(a.waitingFor?.urgent)) || newest(a.waitingFor || a.lastReply || {}, b.waitingFor || b.lastReply || {})
    );
    const newItems = liveAll.filter(isNewReply).sort((a, b) => newest(a.lastReply, b.lastReply));
    const busyItems = liveAll.filter((s) => s.status === "busy");
    const rest = liveAll.filter((s) => s.status !== "needs-you" && s.status !== "busy" && !isNewReply(s));
    const hereItems = rest.filter((s) => s.inWorkspace && s.status !== "sleeping");
    const otherActive = rest.filter((s) => !s.inWorkspace && s.status !== "sleeping");
    const sleepingItems = rest.filter((s) => s.status === "sleeping");
    const groups2 = [
      {
        key: "live:attn",
        title: STR.liveAttn,
        sub: "",
        warn: true,
        defaultFold: false,
        items: attnItems
      },
      {
        key: "live:busy",
        title: STR.working,
        sub: "",
        warn: false,
        defaultFold: false,
        items: busyItems
      },
      {
        key: "live:new",
        title: STR.liveNew,
        sub: "",
        warn: false,
        defaultFold: false,
        items: newItems,
        count: newItems.filter((s) => s.unread).length,
        action: newItems.some((s) => s.unread) ? { text: STR.markAllRead, run: () => void markReplies(shownSessions, { all: true }) } : null
      },
      {
        key: "live:here",
        title: STR.liveHere,
        sub: state.snapshot.workspaceName || "",
        warn: false,
        defaultFold: false,
        items: hereItems
      },
      {
        key: "live:active",
        title: STR.liveOther,
        sub: "",
        warn: false,
        defaultFold: false,
        items: otherActive
      },
      {
        key: "live:sleeping",
        title: STR.liveSleeping,
        sub: "",
        warn: false,
        defaultFold: attnItems.length + busyItems.length + newItems.length + hereItems.length + otherActive.length > 0,
        items: sleepingItems
      }
    ].filter((g2) => g2.items.length > 0);
    state.liveHeads = groups2.map((g2) => ({
      key: g2.key,
      folded: prefs.collapsed[g2.key] === void 0 ? g2.defaultFold : Boolean(prefs.collapsed[g2.key])
    }));
    for (const g2 of groups2) {
      const stored = prefs.collapsed[g2.key];
      const folded = stored === void 0 ? g2.defaultFold : Boolean(stored);
      for (const s of g2.items) state.liveIn.set(groupRowId(s), { key: g2.key, folded });
      const head = el(
        "button",
        {
          class: `grp-head${g2.warn ? " grp-warn" : ""}${g2.action ? " has-action" : ""}`,
          type: "button",
          "aria-expanded": String(!folded),
          onclick: () => {
            prefs.collapsed[g2.key] = !folded;
            savePrefs();
            foldList(g2.key, !folded);
          }
        },
        el(
          "span",
          { class: "grp-left" },
          el("span", { class: "grp-chev" }, svgIcon("chevDown", 12)),
          el("span", { class: "grp-title", text: g2.title }),
          g2.sub ? el("span", { class: "grp-sub", text: g2.sub }) : null
        ),
        el("span", { class: "sb-count", text: String(g2.count ?? g2.items.length) })
      );
      const line = g2.action ? el(
        "div",
        { class: "grp-line" },
        head,
        el("button", { class: "grp-act", type: "button", text: g2.action.text, onclick: g2.action.run })
      ) : head;
      line._key = g2.key;
      nodes.push(line);
      if (!folded) {
        for (const s of g2.items) nodes.push(buildLiveRow(s, words2, false));
      }
    }
    putList(nodes, how);
    return;
  }
  const shownLiveKeys = /* @__PURE__ */ new Set();
  const shownLiveSessions = [];
  if (hasQuery && liveAll.length > 0 && !state.closed) {
    nodes.push(
      el(
        "div",
        { class: "sec-divider" },
        el("span", { text: STR.liveHits }),
        el("span", { class: "sb-count", text: String(liveAll.length) })
      )
    );
    for (const s of liveAll) {
      shownLiveKeys.add(`${s.account || ""}\0${s.sessionId}`);
      shownLiveSessions.push(s);
      nodes.push(buildLiveRow(s, words2, false));
    }
  }
  if (state.historyError) {
    nodes.push(
      el(
        "div",
        { class: "err-card" },
        el("div", { class: "err-title", text: STR.errLoad }),
        el("div", { class: "err-desc", text: state.historyError }),
        el(
          "div",
          null,
          el("button", {
            class: "btn btn-primary",
            type: "button",
            text: STR.retry,
            onclick: () => void loadHistory(false)
          })
        )
      )
    );
    putList(nodes, how);
    return;
  }
  if (!h2 && state.historyLoading) {
    for (let i = 0; i < 6; i++) {
      nodes.push(
        el(
          "div",
          { class: "sk-row" },
          el("div", { class: "sk-line", style: { width: `${55 + i % 3 * 14}%` } }),
          el("div", { class: "sk-line", style: { width: "40%" } })
        )
      );
    }
    putList(nodes, how);
    return;
  }
  const rows = (h2?.rows || []).filter((r) => {
    if (shownLiveKeys.has(r.key)) return false;
    if (!shownLiveSessions.length) return true;
    const m = matchLiveSession(r);
    return !m || !shownLiveSessions.includes(m);
  });
  const groups = Array.isArray(h2?.groups) ? h2.groups : null;
  const by = h2?._group || effectiveGroupBy();
  const elsewhere = h2?.elsewhere === true;
  const emptyInfo = elsewhere ? { widen: false, tools: false } : h2 ? historyEmpty({
    q: state.query,
    since: state.since,
    state: h2.state || "ready",
    total: h2.total || 0,
    tools: state.tools,
    project: effectiveProjectFilter() || state.category,
    accounts: (h2.sources || []).length,
    stored: (h2.sources || []).reduce((n, x2) => n + (Number(x2.sessions) || 0), 0)
  }) : null;
  if (emptyInfo && !groups?.length && shownLiveKeys.size === 0) {
    const acts = [];
    const filtered = Boolean(
      hasQuery || state.onlyHere || state.project || state.category || state.family || state.account
    );
    if (emptyInfo.widen && !state.closed) {
      acts.push(
        el("button", {
          class: "btn btn-primary",
          type: "button",
          text: STR.widenAll,
          onclick: () => {
            state.since = "all";
            prefs.since = "all";
            savePrefs();
            renderFilters();
            void loadHistory(false);
            void loadProjects();
          }
        })
      );
    }
    if (state.onlyHere || state.project || state.category || state.family || state.account) {
      acts.push(
        el("button", {
          class: "btn",
          type: "button",
          text: STR.clearFilters,
          onclick: () => resetFilters()
        })
      );
    }
    if (emptyInfo.accounts) {
      acts.push(
        el("button", {
          class: "btn btn-primary",
          type: "button",
          text: STR.setupRefresh,
          onclick: () => void manualRefresh()
        })
      );
    }
    if (emptyInfo.tools && hasQuery) {
      acts.push(
        el("button", {
          class: "btn",
          type: "button",
          text: STR.tryTools,
          onclick: () => {
            state.tools = true;
            renderFilters();
            void startToolScan();
          }
        })
      );
    }
    nodes.push(
      el(
        "div",
        { class: "state-box" },
        el("div", {
          class: "state-title",
          text: elsewhere ? STR.elsewhereTitle : emptyInfo.accounts ? STR.noAccountsTitle : !state.closed ? STR.noHistTitle : filtered ? STR.closedNoMatch : STR.closedNoneTitle
        }),
        el("div", {
          class: "state-desc",
          text: elsewhere ? STR.elsewhereDesc : emptyInfo.accounts ? STR.noAccountsDesc : state.closed ? STR.closedNoneDesc : STR.noHistDesc
        }),
        acts.length ? el("div", { class: "state-actions" }, ...acts) : null
      )
    );
  } else {
    if (hasQuery && rows.length > 0) {
      nodes.push(
        el(
          "div",
          { class: "sec-divider" },
          el("span", { text: STR.histHits }),
          el("span", { class: "sb-count", text: String(historyCount(h2) ?? rows.length) })
        )
      );
    }
    if (groups?.length && by !== "none") {
      const byKey = /* @__PURE__ */ new Map();
      for (const r of rows) {
        const k2 = r.group || "";
        if (!byKey.has(k2)) byKey.set(k2, []);
        byKey.get(k2).push(r);
      }
      const loaded = /* @__PURE__ */ new Map();
      for (const r of h2.rows) loaded.set(r.group || "", (loaded.get(r.group || "") || 0) + 1);
      const allLoaded = !hasMoreHistory();
      let lastLoaded = -1;
      groups.forEach((g2, idx) => {
        if (loaded.has(g2.key)) lastLoaded = idx;
      });
      const matchedKeys = /* @__PURE__ */ new Set();
      for (let i = 0; i < groups.length; i++) {
        const g2 = groups[i];
        const list2 = byKey.get(g2.key) || [];
        const open = !keysOf(by, histFold).has(g2.key);
        const got = loaded.get(g2.key) || 0;
        const hidden = g2.sessions - got;
        const cut = by === "project" && !keysOf(by, histOpen).has(g2.key) && got >= PER_GROUP && hidden > 0;
        if (!list2.length && !(open && cut) && !state.groupBusy.has(g2.key) && !(!open && (allLoaded || i <= lastLoaded)))
          continue;
        matchedKeys.add(g2.key);
        const head = el(
          "button",
          {
            class: "grp-head",
            type: "button",
            title: by === "project" ? g2.key || STR.noProjectTip : void 0,
            "data-group": g2.key,
            "aria-expanded": String(open),
            onclick: () => toggleHistoryGroup(by, g2, open)
          },
          el(
            "span",
            { class: "grp-left" },
            el("span", { class: "grp-chev" }, svgIcon("chevDown", 12)),
            el("span", { class: "grp-title", text: groupLabel(by, g2) })
          ),
          el(
            "span",
            { class: "grp-right" },
            by === "project" ? el("span", { class: "grp-when", text: whenLabel(g2.updatedAt) }) : null,
            el("span", { class: "sb-count", text: String(g2.sessions) })
          )
        );
        head._key = `head:${g2.key}`;
        nodes.push(head);
        if (!open) continue;
        for (const r of list2) nodes.push(historyRow(r, words2, by === "project" && Boolean(g2.key), onPage));
        if (hidden > 0 && (cut || state.groupBusy.has(g2.key))) {
          const more = el("button", {
            class: "grp-more",
            type: "button",
            "data-more": g2.key,
            disabled: state.groupBusy.has(g2.key),
            text: state.groupBusy.has(g2.key) ? "…" : STR.showMore(hidden),
            onclick: () => growHistoryGroup(by, g2, got)
          });
          more._key = `more:${g2.key}`;
          nodes.push(more);
        }
      }
      for (const r of rows) {
        if (!matchedKeys.has(r.group || "")) nodes.push(historyRow(r, words2, false, onPage));
      }
    } else {
      for (const r of rows) nodes.push(historyRow(r, words2, Boolean(effectiveProjectFilter()), onPage));
    }
  }
  if (state.toolScan && hasQuery) {
    const ts = state.toolScan;
    const toolNodes = [
      el(
        "div",
        { class: "tool-head" },
        el("span", {
          text: ts.finished ? STR.toolsDone(ts.hits.length) : STR.toolsScanning(ts.done, ts.total)
        }),
        !ts.finished ? el("button", {
          class: "btn btn-sm",
          type: "button",
          text: STR.stop,
          onclick: () => void stopToolScan()
        }) : null
      )
    ];
    for (const hit of ts.hits) toolNodes.push(buildHistoryRow(hit, words2, false));
    nodes.push(el("div", { class: "tool-box" }, ...toolNodes));
  }
  if (h2 && h2.total > 0) {
    const tailKids = [el("span", { text: STR.shownOf(h2.rows.length, historyCount(h2)) })];
    if (hasMoreHistory()) {
      tailKids.push(
        el("button", {
          class: "btn btn-sm",
          type: "button",
          disabled: state.historyMore,
          text: state.historyMore ? "…" : STR.loadMore,
          onclick: () => void loadHistory(true)
        })
      );
    } else if (state.since !== "all" && !state.closed) {
      tailKids.push(
        el("button", {
          class: "btn btn-sm",
          type: "button",
          text: STR.widenAll,
          onclick: () => {
            state.since = "all";
            prefs.since = "all";
            savePrefs();
            renderFilters();
            void loadHistory(false);
            void loadProjects();
          }
        })
      );
    }
    nodes.push(el("div", { class: "list-tail" }, ...tailKids));
  }
  putList(nodes, how);
}
function foldList(key, closing) {
  const pane = els.listPane;
  const find2 = () => [...pane.children].find((n) => n._key === key);
  const head = find2();
  const top = head?.getBoundingClientRect().top;
  const kids = [...pane.children];
  const next = closing ? kids.slice(kids.indexOf(head) + 1).find((n) => !n.matches(".s-row, .grp-more")) : null;
  const nextTop = next?.getBoundingClientRect().top;
  renderList(true, true);
  const now = find2();
  if (now && top !== void 0) {
    const moved = now.getBoundingClientRect().top - top;
    if (moved) pane.scrollTop += moved;
  }
  if (next?.isConnected) closeGap(next, nextTop);
}
var foldedRows = /* @__PURE__ */ new Map();
var growing = /* @__PURE__ */ new Map();
function toggleHistoryGroup(by, g2, isOpen) {
  const fold2 = keysOf(by, histFold);
  const current = state.history?._filter === filterKey();
  const id = g2.key;
  const rows = state.history?.rows || [];
  const mine = rows.filter((r) => (r.group || "") === g2.key);
  const kept = current ? foldedRows.get(id) : void 0;
  if (isOpen) {
    fold2.add(g2.key);
    if (mine.length && current) foldedRows.set(id, mine);
  } else {
    fold2.delete(g2.key);
    if (!mine.length && kept) {
      const cut = by === "project" && !keysOf(by, histOpen).has(g2.key);
      const total = state.history.total + (cut ? Math.min(PER_GROUP, g2.sessions) : g2.sessions);
      state.history = { ...state.history, rows: [...rows, ...kept], total };
    }
  }
  if (state.history) state.history = { ...state.history, _patched: true };
  const known = mine.length > 0 || Boolean(kept);
  if (!isOpen && !known) state.groupBusy.add(g2.key);
  foldList(`head:${g2.key}`, isOpen);
  void loadHistory(false, { keep: true, need: isOpen || known ? 0 : Math.min(g2.sessions, PAGE_SIZE) });
}
async function growHistoryGroup(by, g2, had) {
  const byKeyboard = document.activeElement?.matches(".grp-more:focus-visible");
  keysOf(by, histOpen).add(g2.key);
  state.groupBusy.add(g2.key);
  growing.set(g2.key, had);
  renderList(true);
  if (!await loadHistory(false, { keep: true, need: g2.sessions - had })) return;
  const rows = (state.history?.rows || []).filter((r) => (r.group || "") === g2.key);
  if (rows.length <= had || !byKeyboard) return;
  rows.slice(had).map((r) => findRowEl(r.key)).find(Boolean)?.focus({ preventScroll: true });
}
var calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
var EASE = { duration: 160, easing: "cubic-bezier(0.23, 1, 0.32, 1)" };
function easeIn(nodes) {
  if (calm()) return;
  const edge = els.listPane.getBoundingClientRect();
  const seen = nodes.slice(0, 40).filter((n) => {
    const box = n.getBoundingClientRect();
    return box.bottom > edge.top && box.top < edge.bottom;
  });
  for (const n of seen) n.animate([{ opacity: 0 }, { opacity: 1 }], EASE);
}
function closeGap(first, from) {
  if (calm()) return;
  const { bottom } = els.listPane.getBoundingClientRect();
  const to = first.getBoundingClientRect().top;
  const gap = Math.min(from, bottom) - to;
  if (gap <= 1) return;
  for (let n = first; n && n.getBoundingClientRect().top < bottom + gap; n = n.nextElementSibling)
    n.animate([{ transform: `translateY(${gap}px)` }, { transform: "none" }], EASE);
}
function resetFilters() {
  state.family = "";
  state.account = "";
  state.project = "";
  state.category = "";
  state.onlyHere = false;
  state.closed = false;
  state.scripts = false;
  state.tools = false;
  state.since = "30d";
  prefs.onlyHere = false;
  prefs.scripts = false;
  prefs.since = "30d";
  savePrefs();
  void stopToolScan();
  renderFilters();
  renderProjectsPane();
  void loadHistory(false);
  void loadProjects();
}
function mdInlineNodes(text4, findWords) {
  const out = [];
  for (const part of mdInline(text4)) {
    if (part.t === "text") out.push(...highlightNodes(part.text, findWords));
    else if (part.t === "code") out.push(el("code", null, ...highlightNodes(part.text, findWords)));
    else if (part.t === "b") out.push(el("strong", null, ...mdInlineNodes(part.text, findWords)));
    else if (part.t === "i") out.push(el("em", null, ...mdInlineNodes(part.text, findWords)));
    else if (part.t === "a") {
      out.push(
        el("a", {
          text: part.text,
          title: part.href,
          onclick: (ev) => {
            ev.preventDefault();
            if (part.href && orca?.shell?.openExternal) void orca.shell.openExternal(part.href);
          }
        })
      );
    }
  }
  return out;
}
var mdBlockNodes = (text4, findWords) => mdBlocks(text4).map((b) => mdBlockNode(b, findWords));
function mdBlockNode(b, findWords) {
  if (b.type === "code") {
    const copyBtn = el("button", {
      class: "code-copy",
      type: "button",
      text: STR.copyCode,
      onclick: async (ev) => {
        ev.stopPropagation();
        if (await copyPlainText(b.text, b.lang || "Code", null)) toast(STR.copied);
      }
    });
    return el(
      "div",
      { class: "code-wrap" },
      el("div", { class: "code-bar" }, el("span", { text: b.lang || "code" }), copyBtn),
      el("pre", null, el("code", null, ...highlightNodes(b.text, findWords)))
    );
  }
  if (b.type === "h") return el("div", { class: "msg-h" }, ...mdInlineNodes(b.text, findWords));
  if (b.type === "hr") return el("hr");
  if (b.type === "quote") return el("blockquote", null, ...mdInlineNodes(b.text, findWords));
  if (b.type === "list") {
    return el(
      b.ordered ? "ol" : "ul",
      null,
      ...b.items.map((it2) => el("li", null, ...mdInlineNodes(it2, findWords)))
    );
  }
  if (b.type === "table") {
    return el(
      "div",
      { class: "md-table-wrap" },
      el(
        "table",
        { class: "md-table" },
        el(
          "thead",
          null,
          el(
            "tr",
            null,
            ...b.head.map(
              (c, i) => el(
                "th",
                { style: b.align[i] ? { textAlign: b.align[i] } : null },
                ...mdInlineNodes(c, findWords)
              )
            )
          )
        ),
        el(
          "tbody",
          null,
          ...b.rows.map(
            (r) => el(
              "tr",
              null,
              ...r.map(
                (c, i) => el(
                  "td",
                  { style: b.align[i] ? { textAlign: b.align[i] } : null },
                  ...mdInlineNodes(c, findWords)
                )
              )
            )
          )
        )
      )
    );
  }
  return el("p", null, ...mdInlineNodes(b.text, findWords));
}
function buildReaderPrimaryCta(rawSession, compact = false) {
  const s = rawSession._live ? rawSession : resolveHistoryRow(rawSession);
  const liveMatch = matchLiveSession(s);
  const openKind = s.openKind || liveMatch?.openKind;
  const busy = state.busyKey === s.key || state.busyKey === `open:${s.sessionId}`;
  if (openKind) {
    return el("button", {
      key: "jump",
      class: `btn btn-primary${compact ? " btn-sm" : ""}`,
      type: "button",
      disabled: busy,
      text: compact ? STR.jump : openKind === "tab" ? STR.openOrcaTab : STR.openOrcaWs,
      onclick: () => void (s._live ? doOpenLive(liveMatch || s) : doOpenOrResumeHistory(rawSession, void 0, true))
    });
  }
  if (canJumpTo(s)) {
    return el("button", {
      key: "jump",
      class: `btn btn-primary${compact ? " btn-sm" : ""}`,
      type: "button",
      disabled: busy,
      text: compact ? STR.jump : STR.openOrcaTab,
      onclick: () => void doOpenOrResumeHistory(rawSession, void 0, true)
    });
  }
  if (s.action === "resume") {
    return el("button", {
      key: "resume",
      class: `btn btn-primary${compact ? " btn-sm" : ""}`,
      type: "button",
      disabled: busy,
      text: busy ? STR.opening : s.botChat ? STR.reopen : compact ? STR.resume : STR.openTerm,
      title: s.botChat ? STR.reopenTip : void 0,
      onclick: () => void doOpenOrResumeHistory(rawSession)
    });
  }
  return null;
}
function renderReader(scrollToBottom = false) {
  els.body.classList.toggle("reader-open", state.readerOpen);
  root.classList.toggle("in-reader", state.readerOpen);
  if (state.readerLoading && !state.readerData) {
    if (!state.readerSlow) return;
    els.readerPane.replaceChildren(
      el(
        "div",
        { style: { padding: "14px" } },
        el("div", { class: "sk-line", style: { width: "70%", marginBottom: "10px" } }),
        el("div", { class: "sk-line", style: { width: "92%", marginBottom: "8px" } }),
        el("div", { class: "sk-line", style: { width: "80%" } })
      )
    );
    return;
  }
  const d = state.readerData;
  if (!d) {
    if (state.readerError) {
      els.readerPane.replaceChildren(
        el(
          "div",
          { class: "err-card" },
          el("div", { class: "err-title", text: STR.errLoad }),
          el("div", { class: "err-desc", text: state.readerError }),
          el(
            "div",
            { style: { display: "flex", gap: "6px" } },
            !isWide2() ? el("button", {
              class: "btn",
              type: "button",
              text: STR.back,
              onclick: () => {
                state.readerOpen = false;
                renderReader(false);
              }
            }) : null,
            state.readerTarget ? el("button", {
              class: "btn btn-primary",
              type: "button",
              text: STR.retry,
              onclick: () => void selectAndRead(state.readerTarget, state.readerOpen, true)
            }) : null
          )
        )
      );
      return;
    }
    els.readerPane.replaceChildren(
      el(
        "div",
        { class: "reader-empty" },
        el("div", { class: "state-title", text: STR.emptyReaderTitle }),
        el("div", { class: "state-desc", text: STR.emptyReaderDesc })
      )
    );
    return;
  }
  const s = d.session._live ? d.session : resolveHistoryRow(d.session);
  const normFam = normalizeFamily(s.family, s.account || s.accountLabel);
  const findWords = (state.readerFindOpen ? state.readerFindText : state.query).trim().split(/\s+/).filter(Boolean);
  const metaParts = [
    s.accountLabel || s.account ? el("span", { class: "s-meta-acct", text: s.accountLabel || s.account }) : null,
    s.projectName || s.cwd ? el("span", { text: s.projectName || shortFolder(s.cwd) }) : null,
    s.branch ? el("span", { class: "s-branch", text: s.branch, title: s.branch }) : null,
    s.model ? el("span", { class: "s-branch", text: s.model, title: s.model }) : null,
    d.total ? el("span", { class: "s-meta-num", text: STR.msgs(d.total) }) : null,
    s.updatedAt ? el("span", { class: "s-meta-num", text: whenLabel(s.updatedAt) }) : null
  ].filter(Boolean);
  const head = el(
    "div",
    { class: "reader-head" },
    el(
      "div",
      { class: "reader-head-row" },
      el(
        "button",
        {
          class: "reader-back",
          type: "button",
          onclick: () => {
            state.readerOpen = false;
            renderReader(false);
            els.listPane.scrollTop = state.listScrollTop;
          }
        },
        svgIcon("back", 12),
        STR.back
      ),
      familyBadge(normFam, s.account || s.accountLabel),
      el("span", { class: "reader-title", title: s.title, text: s.title }),
      !s._sleeping ? el(
        "button",
        {
          class: `ic-btn${state.readerFindOpen ? " active" : ""}`,
          type: "button",
          title: `${STR.findIn} (${FIND_KEY})`,
          "aria-label": STR.findIn,
          onclick: () => {
            state.readerFindOpen = !state.readerFindOpen;
            renderReader(false);
            if (state.readerFindOpen) els.readerPane.querySelector(".reader-find input")?.focus();
          }
        },
        svgIcon("search", 13)
      ) : null
    ),
    el("div", { class: "reader-meta" }, ...metaParts)
  );
  if (s._sleeping) {
    const primary2 = buildReaderPrimaryCta(s, false);
    const copyKind2 = "live";
    const copied = state.copiedKey === `${copyKind2}:${s.sessionId}`;
    els.readerPane.replaceChildren(
      head,
      el(
        "div",
        { class: "reader-empty" },
        el("div", { class: "state-title", text: s.title }),
        s.lastReply?.text ? el(
          "div",
          { class: "sleeping-said" },
          el("b", { text: STR.sleepingLast }),
          el("div", { class: "sleeping-text", text: s.lastReply.text })
        ) : null,
        el("div", { class: "state-desc", text: STR.sleepingPreviewDesc }),
        el(
          "div",
          { class: "state-actions" },
          primary2,
          el("button", {
            class: "btn btn-copy-locked",
            type: "button",
            text: copied ? STR.copied : STR.copyAi,
            onclick: () => void doCopy("live", s, "reference")
          })
        )
      )
    );
    return;
  }
  const folded = foldToolCalls(d.messages || []);
  const findInput = el("input", {
    placeholder: STR.findPh,
    value: state.readerFindText,
    oninput: (ev) => {
      state.readerFindText = ev.target.value;
      const pos = ev.target.selectionStart;
      renderReader(false);
      const inp = els.readerPane.querySelector(".reader-find input");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(pos, pos);
      }
    }
  });
  const findBar = el(
    "div",
    { class: "reader-find", hidden: !state.readerFindOpen },
    findInput,
    el("button", {
      class: "btn btn-sm",
      type: "button",
      text: STR.close,
      onclick: () => {
        state.readerFindOpen = false;
        state.readerFindText = "";
        renderReader(false);
      }
    })
  );
  const msgNodes = [];
  if (d.before !== void 0) {
    msgNodes.push(
      el("button", {
        class: "load-earlier",
        type: "button",
        disabled: state.readerLoading,
        text: state.readerLoading ? "…" : STR.loadEarlier,
        onclick: () => void loadEarlierMessages()
      })
    );
  } else {
    msgNodes.push(
      el("div", {
        style: { textAlign: "center", fontSize: "11px", color: "var(--sb-subtle-fg)" },
        text: STR.firstShown
      })
    );
  }
  for (const m of folded) {
    if (m.role === "tools") {
      const tkey = `${s.key}:${m.n}`;
      const exp = Boolean(state.readerExpandedTools[tkey]);
      const cleanTools = m.tools.filter((x2) => typeof x2 === "string" && x2.trim());
      const unique = [...new Set(cleanTools)];
      const summary = unique.length ? unique.slice(0, 5).join(", ") + (unique.length > 5 ? ", …" : "") : "";
      msgNodes.push(
        el(
          "div",
          {
            class: "tools-fold",
            onclick: () => {
              state.readerExpandedTools[tkey] = !exp;
              renderReader(false);
            }
          },
          el("div", { text: `${exp ? "▾" : "▸"} ${STR.toolsRun(m.tools.length, summary)}` }),
          exp && cleanTools.length ? el(
            "div",
            { class: "tools-fold-detail" },
            ...cleanTools.map((t) => el("div", { text: `$ ${t}` }))
          ) : null
        )
      );
      continue;
    }
    let preambleBlock = null;
    let rawBody = m.text;
    if (m.role === "user") {
      const split = splitOrchestrationPreamble(m.text);
      if (split.preamble) {
        const openPre = Boolean(state.readerOpenPreambles[m.n]);
        preambleBlock = el(
          "div",
          { class: "preamble-box" },
          el(
            "button",
            {
              class: "preamble-toggle",
              type: "button",
              onclick: () => {
                const prev = els.readerPane.querySelector(".reader-msgs")?.scrollTop || 0;
                state.readerOpenPreambles[m.n] = !openPre;
                renderReader(false);
                const cur = els.readerPane.querySelector(".reader-msgs");
                if (cur) cur.scrollTop = prev;
              }
            },
            el("span", { text: `${openPre ? "▾" : "▸"} ${STR.preambleLabel}` }),
            el("span", { text: openPre ? STR.preambleHide : STR.preambleShow })
          ),
          openPre ? el("div", { class: "preamble-body", text: split.preamble }) : null
        );
        rawBody = split.body;
      }
    }
    const long = rawBody.length > READER_CLIP && !state.readerOpenMsgs[m.n];
    const shownText = long ? `${rawBody.slice(0, READER_CLIP)}…` : rawBody;
    if (!shownText && !preambleBlock) continue;
    msgNodes.push(
      el(
        "div",
        { class: `msg ${m.role === "user" ? "user" : "assistant"}` },
        el(
          "div",
          { class: "msg-who" },
          el("b", { text: m.role === "user" ? STR.you : FAMILY_NAMES[normFam] || "AI" }),
          m.at ? el("span", { class: "s-meta-num", text: whenLabel(m.at) }) : null
        ),
        preambleBlock,
        shownText ? m.role === "user" ? el("div", null, ...highlightNodes(shownText, findWords)) : el("div", null, ...mdBlockNodes(shownText, findWords)) : null,
        long ? el("button", {
          class: "btn btn-sm",
          type: "button",
          style: { marginTop: "6px" },
          text: STR.showAll,
          onclick: () => {
            const prev = els.readerPane.querySelector(".reader-msgs")?.scrollTop || 0;
            state.readerOpenMsgs[m.n] = true;
            renderReader(false);
            const cur = els.readerPane.querySelector(".reader-msgs");
            if (cur) cur.scrollTop = prev;
          }
        }) : null
      )
    );
  }
  const msgsBox = el("div", { class: "reader-msgs", tabindex: "0" }, ...msgNodes);
  const busy = state.busyKey === s.key || state.busyKey === `open:${s.sessionId}`;
  const primary = buildReaderPrimaryCta(s, false);
  const chatBtn = normFam === "agy" && !s.live && !s._live && !s.botChat ? el("button", {
    key: "chat",
    class: "btn",
    type: "button",
    disabled: busy,
    text: STR.openChat,
    onclick: () => void doOpenOrResumeHistory(s, "chat")
  }) : null;
  const copyKind = s._live && !s.action ? "live" : "history";
  const copiedRef = state.copiedKey === `${copyKind}:${copyKind === "live" ? s.sessionId : s.key}`;
  const foot = el(
    "div",
    { class: "reader-foot" },
    el("span", { class: "foot-note", text: STR.readOnly }),
    el(
      "div",
      { class: "foot-btns" },
      askable(s) && s.account ? el(
        "button",
        {
          key: "ask",
          class: "btn btn-ask",
          type: "button",
          title: SIDE.rowTip,
          onclick: () => openSide(s)
        },
        svgIcon("ask", 13),
        SIDE.tab
      ) : null,
      el("button", {
        class: "btn btn-copy-locked",
        type: "button",
        text: copiedRef ? STR.copied : STR.copyAi,
        onclick: () => void doCopy(copyKind, s, "reference")
      }),
      copyKind === "history" || s.canResume ? el("button", {
        key: "copyCmd",
        class: "btn",
        type: "button",
        text: STR.copyCmd,
        onclick: () => void doCopy(copyKind, s, copyKind === "live" ? "resume" : "continue")
      }) : null,
      chatBtn,
      primary
    )
  );
  const prevScroll = els.readerPane.querySelector(".reader-msgs")?.scrollTop || 0;
  for (const n of [head, findBar, msgsBox, foot]) n._key = d.key;
  morphKids(els.readerPane, [head, findBar, msgsBox, foot]);
  const box = els.readerPane.querySelector(".reader-msgs");
  const goal = scrollToBottom ? box.scrollHeight : prevScroll;
  if (box.scrollTop !== goal) box.scrollTop = goal;
}
function closePopover(immediate = false, restoreFocus = false) {
  if (!state.openPopover && els.popover.hidden) return;
  const prevAnchor = state.popoverAnchor;
  state.openPopover = null;
  state.popoverAnchor = null;
  state.menuFocusIdx = -1;
  state.filterAcctOpen = false;
  state.agyLaunchError = "";
  state.agyCmdCopied = false;
  state.menuRow = null;
  state.sendTarget = null;
  state.restartTarget = null;
  hand?.closed();
  els.btnSince?.setAttribute("aria-expanded", "false");
  els.btnGroup?.setAttribute("aria-expanded", "false");
  els.btnLiveBy?.setAttribute("aria-expanded", "false");
  els.agyPill?.setAttribute("aria-expanded", "false");
  clearTimeout(popoverHideTimer);
  els.popover.classList.remove("open");
  const finish = () => {
    if (state.openPopover) return;
    els.popover.hidden = true;
    els.popover.classList.remove("pop-menu", "pop-agy");
    els.popover.removeAttribute("role");
    els.popover.replaceChildren();
    if (state.pendingRedraw) renderList(true);
  };
  if (immediate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    finish();
  } else {
    popoverHideTimer = setTimeout(finish, POPOVER_EXIT_MS);
  }
  if (restoreFocus && prevAnchor && typeof prevAnchor.focus === "function") prevAnchor.focus();
}
function togglePopover(kind, anchor) {
  if (state.openPopover === kind) {
    closePopover();
    return;
  }
  openPopoverAt(kind, anchor);
}
function openRowMenu(item, anchor) {
  state.menuRow = item;
  openPopoverAt("menu", anchor);
}
function openPopoverAt(kind, anchor) {
  clearTimeout(popoverHideTimer);
  state.openPopover = kind;
  state.popoverAnchor = anchor || null;
  state.menuFocusIdx = -1;
  if (kind !== "filter") state.filterAcctOpen = false;
  if (kind === "agy") {
    state.agyLaunchError = "";
    agyErrorShown.text = "";
    state.agyCmdCopied = false;
    start.opened();
  }
  els.btnSince?.setAttribute("aria-expanded", String(kind === "since"));
  els.btnGroup?.setAttribute("aria-expanded", String(kind === "group"));
  els.btnLiveBy?.setAttribute("aria-expanded", String(kind === "group"));
  els.agyPill?.setAttribute("aria-expanded", String(kind === "agy"));
  const isSelectMenu = kind === "since" || kind === "group";
  const isAgy = kind === "agy";
  const isHand = kind === "handover";
  els.popover.classList.toggle("pop-menu", isSelectMenu);
  els.popover.classList.toggle("pop-agy", isAgy);
  if (isSelectMenu) els.popover.setAttribute("role", "listbox");
  else if (isAgy || isHand) els.popover.setAttribute("role", "dialog");
  else els.popover.removeAttribute("role");
  const pRect = root.getBoundingClientRect();
  const width = isSelectMenu ? 172 : isAgy || isHand ? 314 : kind === "menu" ? 206 : 270;
  let top = 44;
  let origin = isSelectMenu ? "top left" : "top right";
  if (isSelectMenu && anchor && typeof anchor.getBoundingClientRect === "function") {
    const aRect = anchor.getBoundingClientRect();
    const below = aRect.bottom - pRect.top + 5;
    const menuH = 176;
    if (pRect.height - below < menuH && aRect.top - pRect.top > menuH) {
      top = Math.max(42, aRect.top - pRect.top - menuH);
      origin = "bottom left";
    } else {
      top = Math.min(below, Math.max(42, pRect.height - menuH));
      origin = "top left";
    }
    const maxW = Math.min(width, Math.max(140, pRect.width - 16));
    const left = Math.max(8, Math.min(aRect.left - pRect.left, pRect.width - maxW - 8));
    els.popover.style.left = `${Math.round(left)}px`;
    els.popover.style.right = "auto";
    els.popover.style.width = `${Math.round(maxW)}px`;
  } else {
    const clampedW = Math.min(width, Math.max(180, pRect.width - 16));
    let right = 8;
    if (anchor && typeof anchor.getBoundingClientRect === "function") {
      const aRect = anchor.getBoundingClientRect();
      const below = aRect.bottom - pRect.top + 5;
      const spaceBelow = pRect.height - below;
      const estH = isAgy ? 220 : 180;
      if (!isAgy && spaceBelow < estH && aRect.top - pRect.top > estH) {
        top = Math.max(42, aRect.top - pRect.top - estH);
        origin = "bottom right";
      } else {
        top = isAgy ? Math.max(42, below) : Math.min(below, Math.max(42, pRect.height - estH));
        origin = "top right";
      }
      if (isAgy) {
        const desiredRight = pRect.right - aRect.right;
        right = Math.max(8, Math.min(Math.max(8, pRect.width - clampedW - 8), desiredRight));
      } else {
        right = Math.max(8, Math.min(pRect.width - clampedW - 8, pRect.right - aRect.right));
        if (aRect.left - pRect.left < pRect.width * 0.4) {
          origin = origin.replace("right", "left");
        }
      }
    }
    els.popover.style.left = "auto";
    els.popover.style.right = `${Math.round(Math.max(8, right))}px`;
    els.popover.style.width = `${Math.round(clampedW)}px`;
  }
  els.popover.style.top = `${Math.round(top)}px`;
  els.popover.style.transformOrigin = origin;
  els.popover.hidden = false;
  renderPopover();
  if (isAgy) {
    const kbBox = els.popover.querySelector(".agy-kb-box");
    kbBox?.focus({ preventScroll: true });
  }
  requestAnimationFrame(() => {
    if (state.openPopover === kind) els.popover.classList.add("open");
  });
}
function renderSelectMenu(opts, currentValue, onPick) {
  if (state.menuFocusIdx < 0 || state.menuFocusIdx >= opts.length) {
    state.menuFocusIdx = Math.max(
      0,
      opts.findIndex((o) => o.value === currentValue)
    );
  }
  els.popover.replaceChildren(
    ...opts.map((o, i) => {
      const active = o.value === currentValue;
      const kb = i === state.menuFocusIdx;
      return el(
        "button",
        {
          class: `pop-opt${active ? " active" : ""}${kb ? " kb-focus" : ""}`,
          type: "button",
          role: "option",
          "aria-selected": String(active),
          "data-opt-idx": String(i),
          onmouseenter: () => {
            state.menuFocusIdx = i;
            syncPopoverOptionFocus();
          },
          onclick: () => {
            onPick(o.value);
            closePopover(false, true);
          }
        },
        el("span", { text: o.label }),
        active ? el("span", { class: "pop-check", "aria-hidden": "true" }, svgIcon("check", 12)) : null
      );
    })
  );
}
function syncPopoverOptionFocus() {
  for (const node2 of els.popover.querySelectorAll(".pop-opt[data-opt-idx], .agy-row[data-agy-idx]")) {
    const idx = Number(node2.getAttribute("data-opt-idx") ?? node2.getAttribute("data-agy-idx"));
    node2.classList.toggle("kb-focus", idx === state.menuFocusIdx);
    if (idx === state.menuFocusIdx) node2.scrollIntoView({ block: "nearest" });
  }
}
async function selectAgyDefault(value, label, keepOpen = false) {
  const seq = ++agyTargetSeq;
  const res = await orca.plugin.request("orca.setTarget", { value }).catch((err) => ({
    ok: false,
    error: err instanceof Error ? err.message : "Failed to update default account."
  }));
  if (seq !== agyTargetSeq) return;
  if (!res?.ok) {
    toast(res?.error || "Failed to update default account.");
    return;
  }
  toast(STR.agySwitchedDefault(label));
  if (!keepOpen) closePopover(false, true);
}
async function launchAgyOnce(accountValue, fallbackLabel) {
  if (state.agyLaunchingKey || start.launching() || start.workspace().none) return;
  if (!start.legacy()) {
    void start.open(accountValue === "auto" ? "agy" : accountValue, fallbackLabel);
    return;
  }
  state.agyLaunchingKey = accountValue;
  state.agyLaunchError = "";
  if (state.openPopover === "agy") renderPopover();
  const asked = start.asking();
  try {
    const res = await orca.plugin.request("orca.launchChat", { account: accountValue, here: true });
    if (start.answered(asked, res)) {
      if (state.openPopover !== "agy") toast(res.detail);
      return;
    }
    if (!res?.ok) {
      state.agyLaunchError = res?.detail || res?.error || "Could not open Antigravity Chat in Orca.";
      if (state.openPopover === "agy") renderPopover();
      else toast(state.agyLaunchError);
      return;
    }
    const oc = state.snapshot.orcaChat;
    const label = res.accountLabel || fallbackLabel || accountValue;
    const single = (oc?.agyAccountCount || 0) === 1;
    const msg = single ? STR.agyLaunchedSingle(label) : res.defaultMode === "pinned" ? STR.agyLaunchedPinned(label, res.defaultLabel || oc?.target?.resolvedLabel || label) : STR.agyLaunchedAuto(label);
    if (state.openPopover === "agy") closePopover(false, true);
    toast(msg);
  } catch (err) {
    state.agyLaunchError = err instanceof Error ? err.message : "Could not open Antigravity Chat in Orca.";
    if (state.openPopover === "agy") renderPopover();
    else toast(state.agyLaunchError);
  } finally {
    state.agyLaunchingKey = null;
    if (state.openPopover === "agy") renderPopover();
  }
}
async function refreshAgyQuota() {
  if (state.agyQuotaRefreshing) return;
  state.agyQuotaRefreshing = true;
  if (state.openPopover === "agy") renderPopover();
  try {
    const res = await orca.plugin.request("orca.refreshQuota");
    if (!res?.ok) {
      toast(res?.error || "Could not refresh Antigravity quota.");
      return;
    }
    if (res.orcaChat) {
      state.snapshot.orcaChat = res.orcaChat;
      renderHeader();
    }
    await start.read(true);
    toast(res.cooledDown ? STR.agyCooledDown : STR.agyRefreshed);
  } catch (err) {
    toast(err instanceof Error ? err.message : "Could not refresh Antigravity quota.");
  } finally {
    state.agyQuotaRefreshing = false;
    if (state.openPopover === "agy") renderPopover();
  }
}
function openAgyPickerFromBar() {
  const oc = state.snapshot.orcaChat;
  if (!oc?.supported || (oc.agyAccountCount || 0) < 1) {
    state.pendingOpenAgyPicker = true;
    return;
  }
  state.pendingOpenAgyPicker = false;
  start.show("agy");
  renderHeader();
  if (state.openPopover === "agy") {
    renderPopover();
    els.popover.querySelector(".agy-kb-box")?.focus({ preventScroll: true });
    return;
  }
  openPopoverAt("agy", els.agyPill);
}
function focusStartRow(idx) {
  state.menuFocusIdx = idx;
  syncPopoverOptionFocus();
}
var MENU_ROW_LOST = -2;
function renderStartPopover() {
  const held2 = els.popover.querySelector(".agy-row.kb-focus")?.getAttribute("data-agy-val");
  const scrolled = els.popover.querySelector(".agy-list")?.scrollTop ?? 0;
  drawStartPopover();
  if (held2) {
    const row = [...els.popover.querySelectorAll(".agy-row[data-agy-idx]")].find(
      (r) => r.getAttribute("data-agy-val") === held2
    );
    state.menuFocusIdx = row ? Number(row.getAttribute("data-agy-idx")) : MENU_ROW_LOST;
    syncPopoverOptionFocus();
  }
  const list2 = els.popover.querySelector(".agy-list");
  if (list2 && scrolled) list2.scrollTop = scrolled;
}
function drawStartPopover() {
  const oc = state.snapshot.orcaChat;
  const agyChat = Boolean(oc?.supported && analyzeOrcaChat(oc).count >= 1);
  const id = start.current(agyChat);
  const parts = id === "agy" && agyChat ? agyParts() : null;
  const head = el(
    "div",
    { class: "agy-head" },
    el("span", { class: "agy-head-title", text: START.title }),
    start.strip(agyChat)
  );
  if (parts) {
    els.popover.replaceChildren(head, ...parts);
    return;
  }
  const family = start.family(id);
  if (state.menuFocusIdx === -1) state.menuFocusIdx = 0;
  const nodes = start.body(id, { kb: state.menuFocusIdx, onHover: focusStartRow });
  els.popover.replaceChildren(
    head,
    ...nodes,
    ...family ? [
      el("div", { class: "agy-sep" }),
      el(
        "div",
        { class: "agy-foot" },
        startFreshness(family.observedAt, {
          busy: start.refreshing() === id,
          spin: start.checking(id),
          tip: START.refreshTip(FAMILY_NAMES[id] ?? family.title),
          run: () => void start.refresh(id)
        })
      )
    ] : []
  );
}
function startFreshness(at2, { busy, spin, tip, run }) {
  return el(
    "div",
    { class: "agy-foot-left" },
    el("span", { class: "agy-updated", text: quotaUpdatedLabel(at2) }),
    el(
      "button",
      {
        class: `agy-foot-btn${busy || spin ? " spinning" : ""}`,
        type: "button",
        disabled: busy,
        title: tip,
        "aria-label": tip,
        onclick: (ev) => {
          ev.stopPropagation();
          run();
        }
      },
      svgIcon("refresh", 12.5)
    )
  );
}
function redrawHandover() {
  const box = els.popover;
  const before = box.offsetHeight;
  const at2 = document.activeElement?.closest?.(".hand-opt")?.getAttribute("data-to");
  const inside = box.contains(document.activeElement) || document.activeElement === document.body;
  renderPopover();
  if (at2) box.querySelector(`.hand-opt[data-to="${CSS.escape(at2)}"] input`)?.focus({ preventScroll: true });
  else if (inside) hand.focus(box);
  const after = box.offsetHeight;
  if (before === after || !box.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
    return;
  box.animate([{ height: `${before}px` }, { height: `${after}px` }], { duration: 160, easing: "ease-out" });
}
function redrawStart(moved) {
  const box = els.popover;
  const before = box.offsetHeight;
  const hadFocus = box.contains(document.activeElement);
  if (moved) {
    state.menuFocusIdx = -1;
    box.querySelector(".agy-row.kb-focus")?.classList.remove("kb-focus");
  }
  renderPopover();
  if (hadFocus) box.querySelector(".agy-kb-box")?.focus({ preventScroll: true });
  const after = box.offsetHeight;
  if (before === after || !box.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
    return;
  box.animate([{ height: `${before}px` }, { height: `${after}px` }], { duration: 160, easing: "ease-out" });
}
function agyParts() {
  const oc = state.snapshot.orcaChat;
  const info = analyzeOrcaChat(oc);
  const curVal = info.single ? info.accounts[0]?.value || "" : info.mode === "pinned" ? oc?.target?.value : "auto";
  const kbItems = [];
  if (!info.single) kbItems.push({ kind: "auto", value: "auto", label: STR.agyAuto, canLaunch: !info.issue });
  for (const o of info.accounts) {
    const unusable = info.isUnusable(o);
    if (!unusable) {
      kbItems.push({
        kind: "account",
        value: o.ref || o.value,
        label: o.label,
        canLaunch: !unusable && !info.isLimited(o) && !info.issue
      });
    }
  }
  if (state.menuFocusIdx === -1 || state.menuFocusIdx >= kbItems.length) {
    const activeIdx = kbItems.findIndex((it2) => it2.value === curVal);
    state.menuFocusIdx = activeIdx >= 0 ? activeIdx : kbItems.length ? 0 : -1;
  }
  const banners = [];
  if (info.issue) {
    const copyCmd = info.issue.cmd;
    banners.push(
      el(
        "div",
        { class: `agy-banner ${info.issue.severity}` },
        el("div", { class: "agy-banner-msg", text: info.issue.msg }),
        copyCmd ? el("button", {
          class: "btn btn-sm btn-copy-locked agy-banner-btn",
          type: "button",
          text: state.agyCmdCopied ? STR.copied : STR.copySetup,
          onclick: async (ev) => {
            ev.stopPropagation();
            const copied = await copyPlainText(copyCmd, info.issue.msg, null);
            if (copied) {
              toast(STR.copied);
              state.agyCmdCopied = true;
              renderPopover();
              setTimeout(() => {
                if (state.agyCmdCopied) {
                  state.agyCmdCopied = false;
                  if (state.openPopover === "agy") renderPopover();
                }
              }, 1400);
            }
          }
        }) : null
      )
    );
  } else if (info.pinnedLow && info.activeOpt) {
    const pct = typeof info.activeOpt.remainingPercent === "number" && Number.isFinite(info.activeOpt.remainingPercent) ? Math.round(info.activeOpt.remainingPercent) : null;
    const lowMsg = info.isLimited(info.activeOpt) ? STR.agyPinnedLimitedMsg(info.activeOpt.label) : STR.agyPinnedLowMsg(info.activeOpt.label, pct);
    banners.push(
      el(
        "div",
        { class: "agy-banner warn" },
        el("div", { class: "agy-banner-msg", text: lowMsg }),
        el("button", {
          class: "btn btn-sm agy-banner-btn",
          type: "button",
          text: STR.agySwitchAuto,
          onclick: (ev) => {
            ev.stopPropagation();
            void selectAgyDefault("auto", STR.agyAuto, true);
          }
        })
      )
    );
  }
  if (start.failed()) banners.push(start.failNote());
  const reasons = [
    start.problemNote(),
    foldedNote(
      el,
      agyErrorShown,
      state.agyLaunchError,
      (said, live) => el(
        "div",
        { class: "agy-banner danger agy-err-banner", role: live ? "alert" : null },
        el("div", { class: "agy-banner-msg", text: said }),
        el(
          "button",
          {
            class: "agy-banner-close",
            type: "button",
            "aria-label": STR.close,
            onclick: (ev) => {
              ev.stopPropagation();
              state.agyLaunchError = "";
              renderPopover();
            }
          },
          svgIcon("clear", 12)
        )
      )
    )
  ];
  banners.push(...reasons.filter(Boolean));
  const launchBusy = Boolean(state.agyLaunchingKey || start.launching() || state.agyQuotaRefreshing);
  const known = start.failed() ? void 0 : start.family("agy");
  const { none, told } = start.workspace();
  const folder = !none;
  const runs = new Map((known?.accounts ?? []).map((a) => [a.ref, a.running]));
  let kbCursor = 0;
  let autoRow = null;
  if (!info.single) {
    const idx = kbCursor++;
    const active = info.mode === "auto";
    const canLaunchAuto = known ? Boolean(known.auto) && folder : Boolean(
      folder && start.legacy() && info.autoTargetOpt && !info.isUnusable(info.autoTargetOpt) && !info.isLimited(info.autoTargetOpt)
    );
    const target = known ? known.auto?.label : info.autoTargetOpt?.label || oc?.target?.resolvedLabel || "";
    autoRow = startRow(el, svgIcon, {
      auto: true,
      check: true,
      idx,
      kb: idx === state.menuFocusIdx,
      active,
      value: "auto",
      label: target ? `${STR.agyAuto} → ${target}` : STR.agyAuto,
      sub: known ? autoLine(START, known, formatResetDuration) : "",
      busy: launchBusy,
      canLaunch: canLaunchAuto,
      launching: state.agyLaunchingKey === "auto" || start.launching() === "agy",
      plusTip: STR.agyLaunchAutoTip,
      onHover: focusStartRow,
      onPick: () => void selectAgyDefault("auto", STR.agyAuto),
      onPlus: () => void launchAgyOnce("auto", target || STR.agyAuto)
    });
  }
  const accountNodes = info.accounts.map((o) => {
    const val = o.ref || o.value;
    const unusable = info.isUnusable(o);
    const limited = info.isLimited(o);
    const low = info.isLow(o);
    const idx = unusable ? -1 : kbCursor++;
    const active = info.single ? true : info.mode === "pinned" && (o.value === curVal || o.ref === curVal);
    const pct = typeof o.remainingPercent === "number" && Number.isFinite(o.remainingPercent) ? Math.max(0, Math.min(100, Math.round(o.remainingPercent))) : null;
    const backAt = limited ? known?.accounts.find((a) => a.ref === val && a.state === "full")?.resetsAt : null;
    const resetDur = formatResetDuration(backAt || o.resetsAt);
    const resetText = resetDur ? STR.agyResetsIn(resetDur) : "";
    const showInlineReset = Boolean(resetText && (low || limited) && !unusable);
    const stateWord = o.disabled || o.state === "disabled" ? STR.agyStateDis : o.state === "signed-out" ? STR.agyStateOut : limited && pct === null ? STR.agyStateLim : "";
    const barTone = limited || pct === 0 ? "danger" : low ? "warn" : "ok";
    const rowTitleParts = [o.label];
    if (pct !== null) rowTitleParts.push(`${pct}%`);
    if (stateWord) rowTitleParts.push(stateWord);
    if (resetText) rowTitleParts.push(resetText);
    return startRow(el, svgIcon, {
      check: true,
      idx,
      kb: idx >= 0 && idx === state.menuFocusIdx,
      active,
      value: val,
      label: o.label,
      tag: (known ? known.auto?.ref === val : o.autoPicked) && !info.single ? STR.agyNext : "",
      sub: runs.get(val) ? START.running(runs.get(val)) : "",
      unusable,
      limited,
      pct,
      tone: barTone,
      word: stateWord,
      reset: showInlineReset ? resetText : "",
      tip: rowTitleParts.join(" "),
      busy: launchBusy,
      canLaunch: !unusable && !limited && folder,
      launching: state.agyLaunchingKey === val || start.launching() === val,
      action: o.state === "signed-out" && !o.disabled && known ? { text: START.signIn, run: () => void start.signIn(val) } : null,
      plusTip: STR.agyLaunchOnceTip(o.label),
      onHover: focusStartRow,
      onPick: () => {
        if (!unusable && !info.single) void selectAgyDefault(val, o.label);
      },
      onPlus: () => void launchAgyOnce(val, o.label)
    });
  });
  const chk = el("input", {
    class: "sb-switch-input",
    type: "checkbox",
    checked: Boolean(oc?.autoTag),
    onchange: async () => {
      const res = await orca.plugin.request("orca.setAutoTag", { enabled: chk.checked });
      if (!res?.ok) {
        chk.checked = !chk.checked;
        toast(res?.error || "Failed to update auto-tag.");
      }
    }
  });
  const foot = el(
    "div",
    { class: "agy-foot" },
    startFreshness(oc?.quotaUpdatedAt, {
      busy: state.agyQuotaRefreshing,
      spin: start.checking("agy"),
      tip: STR.agyRefreshTip,
      run: () => void refreshAgyQuota()
    }),
    el(
      "button",
      {
        class: `agy-foot-btn${state.agySettingsOpen ? " active" : ""}`,
        type: "button",
        title: STR.agySettingsTip,
        "aria-label": STR.agySettingsTip,
        "aria-expanded": String(state.agySettingsOpen),
        onclick: (ev) => {
          ev.stopPropagation();
          state.agySettingsOpen = !state.agySettingsOpen;
          const wrap = els.popover.querySelector(".agy-settings-wrap");
          if (wrap) {
            wrap.classList.toggle("open", state.agySettingsOpen);
            ev.currentTarget.classList.toggle("active", state.agySettingsOpen);
            ev.currentTarget.setAttribute("aria-expanded", String(state.agySettingsOpen));
          } else {
            renderPopover();
          }
        }
      },
      svgIcon("settings", 13)
    )
  );
  const settingsWrap = el(
    "div",
    { class: `agy-settings-wrap${state.agySettingsOpen ? " open" : ""}` },
    el(
      "div",
      { class: "agy-settings-inner" },
      el(
        "label",
        { class: "agy-setting-row" },
        el("span", { class: "agy-setting-label", text: STR.agyAutoTag }),
        el("span", { class: "sb-switch" }, chk, el("span", { class: "sb-switch-track" }))
      )
    )
  );
  const kbBox = el(
    "div",
    { class: "agy-kb-box", tabindex: "-1", role: "listbox", "aria-label": START.title },
    autoRow,
    autoRow ? el("div", { class: "agy-sep" }) : null,
    el("div", { class: "agy-list" }, ...accountNodes)
  );
  return [
    ...banners,
    kbBox,
    el("div", {
      class: told ? "agy-hint told" : "agy-hint",
      role: told ? "alert" : null,
      text: folder ? STR.agyHint : START.noWorkspace
    }),
    el("div", { class: "agy-sep" }),
    foot,
    settingsWrap
  ];
}
function renderPopover() {
  const kind = state.openPopover;
  if (!kind) return;
  if (kind === "since") {
    renderSelectMenu(sinceOptions(), state.since, selectSinceValue);
    return;
  }
  if (kind === "group" && isLiveViewOnly()) {
    renderSelectMenu(liveGroupOptions(), state.liveBy, setLiveBy);
    return;
  }
  if (kind === "group") {
    const activeGroup = state.groupBy === "category" && !state.projectCategories ? "day" : state.groupBy;
    renderSelectMenu(groupOptions(), activeGroup, selectGroupValue);
    return;
  }
  if (kind === "agy") {
    renderStartPopover();
    return;
  }
  if (kind === "filter") {
    const families = state.meta.families.length ? state.meta.families : Object.entries(FAMILY_NAMES).map(([id, title]) => ({ id, title }));
    const famChips = [
      el("button", {
        class: `f-chip${!state.family ? " on" : ""}`,
        type: "button",
        text: STR.allAi,
        onclick: () => {
          state.family = "";
          state.account = "";
          renderFilters();
          renderPopover();
          void loadHistory(false);
          void loadProjects();
        }
      }),
      ...families.map(
        (f) => el(
          "button",
          {
            class: `f-chip${state.family === f.id ? " on" : ""}`,
            type: "button",
            onclick: () => {
              state.family = state.family === f.id ? "" : f.id;
              state.account = "";
              renderFilters();
              renderPopover();
              void loadHistory(false);
              void loadProjects();
            }
          },
          familyBadge(f.id),
          f.title
        )
      )
    ];
    const accts = state.meta.accounts.filter((a) => !state.family || a.family === state.family);
    const acctOptions = [
      { value: "", label: STR.allAccounts },
      ...accts.map((a) => ({ value: a.ref, label: a.label === a.ref ? a.ref : `${a.label} (${a.ref})` }))
    ];
    const curAcct = acctOptions.find((o) => o.value === state.account) || acctOptions[0];
    const acctBtn = el(
      "button",
      {
        class: "f-chip f-menu-btn f-menu-block",
        type: "button",
        "aria-haspopup": "listbox",
        "aria-expanded": String(state.filterAcctOpen),
        onclick: () => {
          state.filterAcctOpen = !state.filterAcctOpen;
          state.menuFocusIdx = state.filterAcctOpen ? Math.max(
            0,
            acctOptions.findIndex((o) => o.value === state.account)
          ) : -1;
          renderPopover();
        }
      },
      el("span", { class: "f-menu-label", text: curAcct.label }),
      el("span", { class: "f-menu-chev", "aria-hidden": "true" }, svgIcon("chevDown", 12))
    );
    const acctList = state.filterAcctOpen ? el(
      "div",
      { class: "pop-inline-list", role: "listbox", "aria-label": STR.account },
      ...acctOptions.map((o, i) => {
        const active = o.value === state.account;
        const kb = i === state.menuFocusIdx;
        return el(
          "button",
          {
            class: `pop-opt${active ? " active" : ""}${kb ? " kb-focus" : ""}`,
            type: "button",
            role: "option",
            "aria-selected": String(active),
            "data-opt-idx": String(i),
            onmouseenter: () => {
              state.menuFocusIdx = i;
              syncPopoverOptionFocus();
            },
            onclick: () => {
              state.account = o.value;
              state.filterAcctOpen = false;
              state.menuFocusIdx = -1;
              renderFilters();
              renderPopover();
              void loadHistory(false);
              void loadProjects();
            }
          },
          el("span", { text: o.label }),
          active ? el("span", { class: "pop-check", "aria-hidden": "true" }, svgIcon("check", 12)) : null
        );
      })
    ) : null;
    const chkTools = el("input", {
      type: "checkbox",
      checked: state.tools,
      onchange: () => {
        state.tools = chkTools.checked;
        renderFilters();
        if (state.tools && state.query.trim()) void startToolScan();
        else void stopToolScan();
      }
    });
    const chkScripts = el("input", {
      type: "checkbox",
      checked: state.scripts,
      onchange: () => {
        state.scripts = chkScripts.checked;
        prefs.scripts = state.scripts;
        savePrefs();
        renderFilters();
        void loadHistory(false);
        void loadProjects();
      }
    });
    const srcs = state.history?.sources || [];
    const srcSessions = srcs.reduce((n, x2) => n + (Number(x2.sessions) || 0), 0);
    els.popover.replaceChildren(
      el(
        "div",
        { class: "pop-h" },
        el("span", { text: STR.advFilter }),
        el("button", {
          class: "btn btn-sm",
          type: "button",
          text: STR.reset,
          onclick: () => {
            resetFilters();
            closePopover();
          }
        })
      ),
      el("div", { class: "pop-sub", text: "AI" }),
      el("div", { class: "pop-chips" }, ...famChips),
      accts.length > 1 ? el("div", { class: "pop-sep" }) : null,
      accts.length > 1 ? el("div", { class: "pop-sub", text: STR.account }) : null,
      accts.length > 1 ? acctBtn : null,
      accts.length > 1 ? acctList : null,
      el("div", { class: "pop-sep" }),
      el(
        "label",
        { class: "pop-row", style: { cursor: "pointer" } },
        el("span", { text: STR.toolsOpt }),
        chkTools
      ),
      el(
        "label",
        { class: "pop-row", style: { cursor: "pointer" } },
        el("span", { text: STR.scriptsOpt }),
        chkScripts
      ),
      el("div", { class: "pop-sep" }),
      el(
        "div",
        { class: "pop-row" },
        el("span", { class: "pop-sub", text: srcs.length ? STR.sourcesSum(srcs.length, srcSessions) : "" }),
        el("button", {
          class: "btn btn-sm",
          type: "button",
          text: STR.rebuild,
          onclick: async () => {
            closePopover();
            const res = await orca.plugin.request("history.index.clear");
            if (res?.ok) {
              toast(STR.rebuilding);
              void loadHistory(false);
            } else {
              toast(res?.error || "Could not rebuild index.");
            }
          }
        })
      )
    );
    return;
  }
  if (kind === "menu" && state.menuRow) {
    const { kind: rowKind, row: rawRow } = state.menuRow;
    const row = rowKind === "history" ? resolveHistoryRow(rawRow) : rawRow;
    const items = [];
    if (rowKind === "history" || !String(row.sessionId || "").startsWith("sleeping:")) {
      items.push(
        el("button", {
          class: "pop-opt",
          type: "button",
          text: STR.viewConv,
          onclick: () => {
            closePopover();
            void selectAndRead(
              rowKind === "history" ? row : {
                ...row,
                key: `${row.account || ""}\0${row.sessionId}`,
                accountLabel: row.account,
                _live: true
              },
              true,
              true
            );
          }
        })
      );
    }
    if (askable(row)) {
      items.push(
        el("button", { class: "pop-opt", type: "button", text: SIDE.rowTip, onclick: () => openSide(row) })
      );
    }
    if (rowKind === "history") {
      if (row.botChat && row.action === "resume") {
        items.push(
          el("button", {
            class: "pop-opt",
            type: "button",
            text: STR.reopen,
            onclick: () => {
              closePopover();
              void doOpenOrResumeHistory(rawRow);
            }
          })
        );
      } else if (normalizeFamily(row.family, row.account) === "agy" && !row.live) {
        items.push(
          el("button", {
            class: "pop-opt",
            type: "button",
            text: STR.openChat,
            onclick: () => {
              closePopover();
              void doOpenOrResumeHistory(row, "chat");
            }
          })
        );
      }
      if (canJumpTo(row)) {
        items.push(
          el("button", {
            class: "pop-opt",
            type: "button",
            text: row.openKind === "workspace" ? STR.openOrcaWs : STR.openOrcaTab,
            onclick: () => {
              closePopover();
              void doOpenOrResumeHistory(rawRow, void 0, true);
            }
          })
        );
      } else if (row.action === "resume") {
        items.push(
          el("button", {
            class: "pop-opt",
            type: "button",
            text: STR.openTerm,
            onclick: () => {
              closePopover();
              void doOpenOrResumeHistory(rawRow, "terminal");
            }
          })
        );
      }
      items.push(
        el("button", {
          class: "pop-opt",
          type: "button",
          text: STR.copyCmd,
          onclick: () => {
            closePopover();
            void doCopy("history", row, "continue");
          }
        })
      );
      items.push(el("div", { class: "pop-sep" }));
      items.push(
        el("button", {
          class: "pop-opt",
          type: "button",
          text: STR.copyAi,
          onclick: () => {
            closePopover();
            void doCopy("history", row, "reference");
          }
        })
      );
      items.push(
        el("button", {
          class: "pop-opt",
          type: "button",
          text: `${STR.copyId} (${row.sessionId.slice(0, 8)})`,
          onclick: () => {
            closePopover();
            void doCopy("history", row, "id");
          }
        })
      );
    } else {
      if (row.openKind && !row.isCurrent) {
        items.push(
          el("button", {
            class: "pop-opt",
            type: "button",
            text: row.openKind === "tab" ? STR.openOrcaTab : STR.openOrcaWs,
            onclick: () => {
              closePopover();
              void doOpenLive(row);
            }
          })
        );
      }
      if (typeof row.unread === "boolean") {
        items.push(
          el("button", {
            class: "pop-opt",
            type: "button",
            text: row.unread ? STR.markRead : STR.markUnread,
            onclick: () => {
              closePopover();
              void markReplies([row], { undo: !row.unread });
            }
          })
        );
      }
      if (!String(row.sessionId || "").startsWith("sleeping:")) {
        items.push(
          el("button", {
            class: "pop-opt",
            type: "button",
            text: STR.sendMsg,
            onclick: () => {
              state.sendTarget = row;
              openPopoverAt("send", null);
            }
          })
        );
        if (normalizeFamily(row.family, row.account) === "claude" && row.status === "idle") {
          items.push(
            el("button", {
              class: "pop-opt",
              type: "button",
              text: STR.restart,
              onclick: () => {
                state.restartTarget = row;
                openPopoverAt("restart", null);
              }
            })
          );
        }
      }
      const family = normalizeFamily(row.family, row.account);
      const over = handoverItem(HAND, row, family, FAMILY_NAMES[family] ?? family);
      if (over)
        items.push(
          el("div", { class: "pop-sep" }),
          el(
            "button",
            {
              class: "pop-opt pop-hand",
              type: "button",
              disabled: Boolean(over.off),
              onclick: () => hand.open({ ...row, family })
            },
            el("span", {}, over.text, over.off ? el("small", { text: over.off }) : null)
          )
        );
      items.push(el("div", { class: "pop-sep" }));
      items.push(
        el("button", {
          class: "pop-opt",
          type: "button",
          text: STR.copyAi,
          onclick: () => {
            closePopover();
            void doCopy("live", row, "reference");
          }
        })
      );
      items.push(
        el("button", {
          class: "pop-opt",
          type: "button",
          text: `${STR.copyId} (${(row.shortId || row.sessionId).slice(0, 8)})`,
          onclick: () => {
            closePopover();
            void doCopy("live", row, "id");
          }
        })
      );
      if (row.canResume) {
        items.push(
          el("button", {
            class: "pop-opt",
            type: "button",
            text: STR.copyCmd,
            onclick: () => {
              closePopover();
              void doCopy("live", row, "resume");
            }
          })
        );
      }
    }
    els.popover.replaceChildren(...items);
    return;
  }
  if (kind === "send" && state.sendTarget) {
    const target = state.sendTarget;
    const ta = el("textarea", { class: "pop-textarea", placeholder: STR.sendPh });
    const btn = el("button", { class: "btn btn-primary", type: "button", text: STR.sendBtn });
    const send = async () => {
      const text4 = ta.value.trim();
      if (!text4) return;
      btn.disabled = true;
      btn.textContent = STR.sending;
      try {
        const res = await orca.plugin.request("sessions.send", {
          sessionId: target.sessionId,
          text: text4
        });
        if (!res?.ok) {
          toast(res?.error || "Failed to send message.");
          btn.disabled = false;
          btn.textContent = STR.sendBtn;
          return;
        }
        closePopover();
        if (res.pasteLine && !res.copied) {
          state.manualCopy = { title: res.note || STR.manualCopy, text: res.pasteLine };
          openPopoverAt("manual", null);
        } else {
          toast(res.pasteLine ? STR.sendPasteCopied : STR.sendDelivered);
        }
      } catch (err) {
        toast(err instanceof Error ? err.message : "Failed to send message.");
        btn.disabled = false;
        btn.textContent = STR.sendBtn;
      }
    };
    btn.addEventListener("click", () => void send());
    ta.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) {
        ev.preventDefault();
        void send();
      }
    });
    els.popover.replaceChildren(
      el(
        "div",
        { class: "pop-h" },
        el("span", { text: `${STR.sendTitle} (${target.account})` }),
        el("button", { class: "btn btn-sm", type: "button", text: STR.close, onclick: () => closePopover() })
      ),
      ta,
      el("div", { class: "pop-row", style: { marginTop: "6px", justifyContent: "flex-end" } }, btn)
    );
    ta.focus();
    return;
  }
  if (kind === "handover") {
    els.popover.replaceChildren(...hand.view().filter(Boolean));
    return;
  }
  if (kind === "restart" && state.restartTarget) {
    const target = state.restartTarget;
    const go = el("button", {
      class: "btn btn-primary",
      type: "button",
      text: STR.restartGo,
      onclick: async () => {
        go.disabled = true;
        const res = await orca.plugin.request("sessions.restart", {
          sessionId: target.sessionId,
          account: target.account,
          apply: true
        });
        closePopover();
        if (!res?.ok) toast(res?.error || "Could not restart session.");
        else if (res.command) {
          state.manualCopy = { title: res.reason || "Run manually in terminal", text: res.command };
          openPopoverAt("manual", null);
        } else toast(res.outcome || "Restarted");
      }
    });
    els.popover.replaceChildren(
      el(
        "div",
        { class: "pop-h" },
        el("span", { text: STR.restart }),
        el("button", { class: "btn btn-sm", type: "button", text: STR.close, onclick: () => closePopover() })
      ),
      el("div", {
        class: "pop-sub",
        text: `${STR.restartConfirm} (${target.account} ${target.title || target.shortId})`
      }),
      el("div", { class: "pop-row", style: { marginTop: "8px", justifyContent: "flex-end" } }, go)
    );
    return;
  }
  if (kind === "manual" && state.manualCopy) {
    els.popover.replaceChildren(
      el(
        "div",
        { class: "pop-h" },
        el("span", { text: state.manualCopy.title }),
        el("button", { class: "btn btn-sm", type: "button", text: STR.close, onclick: () => closePopover() })
      ),
      el("pre", { class: "pop-code", text: state.manualCopy.text })
    );
  }
}
function applySnapshot(snapshot, force = false) {
  if (!snapshot) return;
  const wasMissing = state.snapshot.missing;
  const wasHere = state.snapshot.project;
  const nextWsPath = "workspacePath" in snapshot ? snapshot.workspacePath || null : state.snapshot.workspacePath || null;
  state.snapshot = {
    sessions: Array.isArray(snapshot.sessions) ? snapshot.sessions : [],
    workspaceName: snapshot.workspaceName || null,
    workspacePath: nextWsPath,
    workspaceId: ("workspaceId" in snapshot ? snapshot.workspaceId : state.snapshot.workspaceId) || null,
    workspaceElsewhere: snapshot.workspaceElsewhere === true,
    project: snapshot.project || "",
    next: snapshot.next || null,
    // WHY: one failed listing must not turn the open Antigravity list into another one under the pointer.
    orcaChat: snapshot.error && state.snapshot.orcaChat || snapshot.orcaChat || null,
    error: snapshot.error || null,
    missing: snapshot.missing === true,
    twoCopies: snapshot.twoCopies === true,
    updatedAt: snapshot.updatedAt || Date.now()
  };
  if (start.moved(nextWsPath, state.snapshot.workspaceId)) state.agyLaunchError = "";
  if (wasHere !== state.snapshot.project)
    for (const p of [wasHere, state.snapshot.project]) state.liveFold.delete(`project:${p}`);
  pruneChips(state.snapshot.sessions);
  const running = state.snapshot.sessions.map((s) => `${s.seenRef || s.account} ${s.sessionId}`);
  const ranThen = state.runningIds;
  state.runningIds = running.sort().join();
  rebuildLiveIndex(state.snapshot.sessions);
  state.liveLoaded = true;
  state.liveKnown ||= !snapshot.error;
  if (ranThen !== state.runningIds && state.mode === "history" && !state.historyLoading && !state.keepLoading)
    reloadClosed();
  renderSetup();
  if (state.onlyHere && state.hereAsked && state.hereAsked !== hereKey()) {
    if (state.toolScan) void stopToolScan();
    void loadHistory(false);
  }
  if (wasMissing && !state.snapshot.missing) {
    void loadHistory(false);
    void loadProjects();
    void start.read(true);
    if (state.tab === "skills") void skills.refresh();
    if (state.tab === "side") void side.show();
  }
  renderHeader();
  renderIndexStrip();
  renderFilters();
  if (performance.now() - state.touchedAt > LIVE_HOLD_MS) state.liveShown = [];
  renderList(force);
  if (!document.hidden && !state.snapshot.missing) start.keepFresh();
  askFront();
  const menuKey = JSON.stringify([
    state.snapshot.orcaChat,
    state.snapshot.workspacePath,
    state.snapshot.workspaceId
  ]);
  const menuSame = menuKey === state.startMenuKey;
  state.startMenuKey = menuKey;
  if (state.openPopover === "agy") {
    if (menuSame) return afterSnapshot();
    const hadFocus = els.popover.contains(document.activeElement);
    renderPopover();
    if (hadFocus) els.popover.querySelector(".agy-kb-box")?.focus({ preventScroll: true });
  } else if (state.pendingOpenAgyPicker && state.snapshot.orcaChat?.supported) {
    openAgyPickerFromBar();
  }
  afterSnapshot();
}
function afterSnapshot() {
  if (state.readerData && !state.readerLoading) renderReader(false);
  side.sessionsChanged();
}
function tickAges() {
  const now = Date.now();
  for (const node2 of els.listPane.querySelectorAll("[data-age]")) {
    const due = node2._ageDue;
    if (due && now < due) continue;
    const iso = node2.getAttribute("data-age");
    const next = node2.hasAttribute("data-closed") ? STR.closedAt(whenLabel(iso)) : whenLabel(iso);
    if (node2.textContent !== next) node2.textContent = next;
    node2._ageDue = historyWhenNext(iso, now);
  }
}
function wirePress() {
  for (const type of ["pointermove", "pointerdown", "wheel", "keydown"])
    root.addEventListener(type, () => state.touchedAt = performance.now(), { passive: true });
  const release = () => {
    if (!state.pressing) return;
    state.pressing = false;
    setTimeout(() => {
      if (state.pendingRedraw && !state.pressing && !state.openPopover) renderList(true);
    });
  };
  els.listPane.addEventListener("pointerdown", (ev) => {
    if (ev.button === 0 && ev.target.closest(".s-row, button")) state.pressing = true;
  });
  for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, release, true);
  window.addEventListener("blur", release);
  window.addEventListener("pointermove", (ev) => ev.buttons || release(), true);
}
function wireGlobalEvents() {
  wirePress();
  document.addEventListener("click", (ev) => {
    if (state.openPopover && // WHY: a menu item that opens the next popover is off the page by now, and the path still says where it was.
    !ev.composedPath().includes(els.popover) && !ev.target.closest(".popover, .agy-pill, .ic-btn, .f-chip, .search-filter-btn")) {
      closePopover();
    }
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.isComposing) return;
    const tag = document.activeElement?.tagName;
    const inField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    if (ev.key === "/" && !inField || (ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") {
      ev.preventDefault();
      if (state.openPopover) closePopover();
      if (state.tab === "skills") {
        skills.focusSearch();
        return;
      }
      if (state.tab) setMode(state.mode);
      if (state.readerOpen && !isWide2()) {
        state.readerOpen = false;
        renderReader(false);
      }
      els.searchInput.focus();
      return;
    }
    if (state.tab && !state.openPopover) return;
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "f" && (state.readerOpen || isWide2()) && state.readerData) {
      ev.preventDefault();
      state.readerFindOpen = true;
      renderReader(false);
      els.readerPane.querySelector(".reader-find input")?.focus();
      return;
    }
    if (ev.key === "Escape") {
      if (state.openPopover === "filter" && state.filterAcctOpen) {
        ev.preventDefault();
        state.filterAcctOpen = false;
        state.menuFocusIdx = -1;
        renderPopover();
        return;
      }
      if (state.openPopover) {
        ev.preventDefault();
        closePopover(true, true);
        return;
      }
      if (state.readerFindOpen) {
        state.readerFindOpen = false;
        state.readerFindText = "";
        renderReader(false);
        return;
      }
      if (state.readerOpen && !isWide2()) {
        state.readerOpen = false;
        renderReader(false);
        els.listPane.scrollTop = state.listScrollTop;
        return;
      }
      if (state.query) {
        state.query = "";
        els.searchInput.value = "";
        els.searchClear.hidden = true;
        els.kbdSlash.style.display = "";
        renderFilters();
        void loadHistory(false);
        renderList(true);
      }
      return;
    }
    if (state.openPopover === "agy") {
      const rowEls2 = [...els.popover.querySelectorAll(".agy-row[data-agy-idx]")];
      if (rowEls2.length) {
        if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
          ev.preventDefault();
          const cur = state.menuFocusIdx < 0 ? ev.key === "ArrowDown" ? -1 : 0 : state.menuFocusIdx;
          state.menuFocusIdx = (cur + (ev.key === "ArrowDown" ? 1 : -1) + rowEls2.length) % rowEls2.length;
          syncPopoverOptionFocus();
          return;
        }
        const onControl = els.popover.contains(document.activeElement) && document.activeElement?.closest("button, input");
        if (ev.key === "Enter" && !onControl && !inField) {
          ev.preventDefault();
          const picked = rowEls2[state.menuFocusIdx];
          if (!picked) return;
          if (ev.metaKey || ev.ctrlKey || ev.shiftKey) picked.querySelector(".agy-plus-btn")?.click();
          else picked.click();
          return;
        }
      }
      return;
    }
    if (state.openPopover === "since" || state.openPopover === "group" || state.openPopover === "filter" && state.filterAcctOpen) {
      const optEls = [...els.popover.querySelectorAll(".pop-opt[data-opt-idx]")];
      if (optEls.length) {
        if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
          ev.preventDefault();
          const cur = Math.max(state.menuFocusIdx, 0);
          state.menuFocusIdx = ev.key === "ArrowDown" ? (cur + 1) % optEls.length : (cur - 1 + optEls.length) % optEls.length;
          syncPopoverOptionFocus();
          return;
        }
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          const picked = optEls[Math.max(state.menuFocusIdx, 0)];
          picked?.click();
          return;
        }
      }
    }
    if (state.tab || inField || ev.target?.closest?.(".s-chip")) return;
    if (ev.key.toLowerCase() === "n" && !ev.metaKey && !ev.ctrlKey && !ev.altKey && isLiveViewOnly()) {
      ev.preventDefault();
      goNext();
      return;
    }
    const head = ev.target?.closest?.(".grp-head[data-group]");
    if (head && (ev.key === "ArrowLeft" || ev.key === "ArrowRight")) {
      ev.preventDefault();
      if (head.getAttribute("aria-expanded") === "true" === (ev.key === "ArrowLeft")) head.click();
      return;
    }
    const rowEls = [...els.listPane.querySelectorAll(".s-row[data-key]")];
    if (!rowEls.length) return;
    const keys2 = rowEls.map((n) => n.getAttribute("data-key"));
    const idx = keys2.indexOf(state.selectedKey);
    if (ev.key === "Enter" && ev.target?.closest?.("button")) return;
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      ev.target?.closest?.("button")?.blur();
      const nextIdx = ev.key === "ArrowDown" ? Math.min(keys2.length - 1, idx + 1) : Math.max(0, idx <= 0 ? 0 : idx - 1);
      const nextKey = keys2[nextIdx];
      state.selectedKey = nextKey;
      syncRowClassesInPlace();
      rowEls[nextIdx]?.scrollIntoView({ block: "nearest" });
      if (isWide2()) {
        const r = findRowByKey(nextKey);
        if (r) void selectAndRead(r, false, true);
      }
    } else if (ev.key === "Enter" && idx >= 0) {
      ev.preventDefault();
      const r = findRowByKey(state.selectedKey);
      if (!r) return;
      if (ev.metaKey || ev.ctrlKey) {
        if (r._live) {
          if (r.openKind) void doOpenLive(r);
          else {
            toast(STR.outsidePreview);
            void selectAndRead(r, true, true);
          }
        } else {
          void doOpenOrResumeHistory(r);
        }
      } else if (!isWide2() && (r._live && r.openKind || !r._live && canJumpTo(r))) {
        if (r._live) void doOpenLive(r);
        else void doOpenOrResumeHistory(r);
      } else {
        void selectAndRead(r, true, true);
      }
    } else if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "c" && !String(window.getSelection() || "") && state.selectedKey) {
      const r = findRowByKey(state.selectedKey);
      if (!r) return;
      ev.preventDefault();
      void doCopy(r._live ? "live" : "history", r, "reference");
    }
  });
}
function findRowByKey(key) {
  const hr2 = (state.history?.rows || []).find((r) => r.key === key);
  if (hr2) return resolveHistoryRow(hr2);
  const hit = (state.toolScan?.hits || []).find((r) => r.key === key);
  if (hit) return resolveHistoryRow(hit);
  const ls = (state.snapshot.sessions || []).find((s) => `${s.account || ""}\0${s.sessionId}` === key);
  return ls ? { ...ls, key, accountLabel: ls.account, _live: true } : null;
}
async function init() {
  syncTheme();
  buildShell();
  wireGlobalEvents();
  if (state.tab) showTab(state.tab);
  if (state.tab === "side") void side.show();
  renderHeader();
  renderFilters();
  renderReader(false);
  requestAnimationFrame(() => updateSegThumb(true));
  if (typeof MutationObserver === "function") {
    const mo = new MutationObserver(() => syncTheme());
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme"]
    });
  }
  const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
  if (mq?.addEventListener) mq.addEventListener("change", () => syncTheme());
  if (orca?.on) {
    orca.on("theme", (t) => {
      if (t?.colorScheme === "dark" || t?.colorScheme === "light") {
        explicitHostTheme = t.colorScheme;
        document.documentElement.classList.toggle("dark", t.colorScheme === "dark");
        document.documentElement.classList.toggle("light", t.colorScheme !== "dark");
        syncTheme();
      }
    });
  }
  if (orca?.plugin?.on) {
    orca.plugin.on("sessions.updated", (snap) => {
      applySnapshot(snap);
      hand?.follow();
    });
    void hand?.look();
    orca.plugin.on("agy.openPicker", () => openAgyPickerFromBar());
    orca.plugin.on("skills.open", () => openSkills(true));
    orca.plugin.on("skills.list", (list2) => skills.take(list2));
    orca.plugin.on("sidechat.progress", (ev) => side.progress(ev));
    orca.plugin.on("sidechat.lost", (ev) => side.lost(ev.chats));
    orca.plugin.on("history.tools", (ev) => {
      if (ev.tag !== void 0 && ev.tag !== state.toolSeq) return;
      if (!state.toolScan || state.toolScan.job && ev.job && state.toolScan.job !== ev.job) return;
      const { askedAt } = state.toolScan;
      if (state.closed) for (const r of ev.hits || []) r._endedAt = askedAt;
      state.toolScan = {
        askedAt,
        job: ev.job || state.toolScan.job,
        done: ev.done || 0,
        total: ev.total || 0,
        hits: Array.isArray(ev.hits) ? ev.hits : [],
        finished: Boolean(ev.finished),
        error: ev.error
      };
      renderList(true);
    });
  }
  setInterval(tickAges, AGE_TICK_MS);
  setInterval(() => askFront("tick"), FRONT_ASK_MS);
  root.addEventListener("pointerenter", () => askFront());
  if (typeof ResizeObserver === "function") {
    let wasWide = isWide2();
    const ro = new ResizeObserver(() => {
      const nowWide = isWide2();
      updateSegThumb(true);
      renderFilters();
      renderHeader();
      if (nowWide !== wasWide) {
        renderList(true);
      }
      if (nowWide && !wasWide && !state.selectedKey && !state.readerData) {
        const first = state.mode === "history" ? state.history?.rows?.[0] : (state.snapshot.sessions || []).find(
          (s) => !String(s.sessionId || "").startsWith("sleeping:")
        ) || state.snapshot.sessions?.[0];
        if (first) {
          void selectAndRead(
            first.key ? first : {
              ...first,
              key: `${first.account || ""}\0${first.sessionId}`,
              accountLabel: first.account,
              _live: true
            },
            false
          );
        }
      }
      wasWide = nowWide;
    });
    ro.observe(root);
  }
  if (held) keepPrefs();
  const bootP = orca.plugin.request("bootstrap").then((res) => {
    if (res?.meta) {
      state.meta = res.meta;
      const lang = res.meta.language;
      if (typeof lang === "string" && lang !== savedLang()) {
        writeKept(LANG_KEY, lang);
        if (savedLang() === lang && isZh(lang) !== ZH) location.reload();
      }
    }
    if (res?.workspacePath) state.snapshot.workspacePath = res.workspacePath;
    start.moved(state.snapshot.workspacePath, state.snapshot.workspaceId);
    if (res?.snapshot) applySnapshot(res.snapshot, true);
    if (res?.openAgyPicker) openAgyPickerFromBar();
    void start.read();
    if (res?.openSkills) openSkills(true);
    void side.wake();
    if (isWide2() && state.mode === "live" && !state.selectedKey && state.snapshot.sessions.length) {
      const first = state.snapshot.sessions.find((s) => s.status === "needs-you") || state.snapshot.sessions.find((s) => s.inWorkspace) || state.snapshot.sessions[0];
      if (first) {
        void selectAndRead(
          {
            ...first,
            key: `${first.account || ""}\0${first.sessionId}`,
            accountLabel: first.account,
            _live: true
          },
          false
        );
      }
    }
  }).catch((err) => {
    state.snapshot.error = err instanceof Error ? err.message : STR.errLoad;
    state.liveLoaded = true;
    renderIndexStrip();
    renderList(true);
    side.sessionsChanged();
  });
  const listed = state.groupBy === "category" ? loadProjects().then(() => loadHistory(false)) : Promise.all([loadHistory(false), loadProjects()]);
  await Promise.all([bootP, listed]);
}
void init();
