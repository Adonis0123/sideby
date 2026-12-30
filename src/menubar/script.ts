// The Menu Bar Item's process (spec §3.31, ADR-0034): JXA run by the system's `osascript`, with no compiled code. It
// draws what `sideby menubar snapshot --json` says and turns clicks into sideby commands; it reads no other file and
// decides nothing itself. Arguments: the Node binary and the sideby entry the LaunchAgent recorded.
import { MENUBAR_ICON_PNG } from '../core/brand-mark.ts'
import { MENUBAR_RELOAD, MENUBAR_STRINGS } from './strings.ts'

export { MENUBAR_RELOAD }

/** Seconds between two snapshots, and between two looks at a running one. */
export const SNAPSHOT_SECONDS = 120
export const TICK_SECONDS = 5
// WHY: slow the background tick to 30s while idle (menu closed, no tasks) to cut 24/7 JXA runloop wakeups ~16x.
export const IDLE_TICK_SECONDS = 30
/** A snapshot older than this greys the title. */
export const STALE_SECONDS = 15 * 60
/** A snapshot still running after this is ended, so a stuck one cannot stop the refreshes. */
export const SNAPSHOT_TIMEOUT_SECONDS = 60
/**
 * While a manual refresh runs, a cache-only snapshot (`--cached`) every this many seconds, so each account's new
 * numbers show as soon as its answer is kept instead of all at once at the end (spec §3.31).
 */
export const PEEK_SECONDS = 2
/** WHY: ADR-0167 opening the menu again within this time starts no other snapshot of its own. */
export const LOOK_SECONDS = 60
/**
 * Hours after which an idle item starts itself again. Over many hours the menu took longer and longer to open (1.6 to
 * 2 s after 18 hours on macOS 27, 2026-10-30, against about 0.1 s fresh), with no cause found in the script.
 */
export const RESTART_HOURS = 6

export const MENUBAR_SCRIPT = String.raw`
ObjC.import('Cocoa');
ObjC.import('Carbon');
ObjC.import('stdlib');
function run(argv) {
  var node = argv[0], entry = argv[1];
  var SNAPSHOT = ${SNAPSHOT_SECONDS}, TICK = ${TICK_SECONDS}, IDLE_TICK = ${IDLE_TICK_SECONDS}, STALE = ${STALE_SECONDS}, TIMEOUT = ${SNAPSHOT_TIMEOUT_SECONDS}, PEEK = ${PEEK_SECONDS}, LOOK = ${LOOK_SECONDS};
  var lang = 'en';
  try { lang = ObjC.unwrap($.NSLocale.preferredLanguages.firstObject) || 'en'; } catch (e) {}
  var app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
  var item = $.NSStatusBar.systemStatusBar.statusItemWithLength($.NSVariableStatusItemLength);
  // Keeps the place a user drags it to with Command held, such as out from under the notch.
  item.autosaveName = 'dev.sideby.menubar';
  // Sai, the painted sideby buddy, in colour (core/brand-mark.ts); a system gauge, drawn as a template, if it cannot load.
  var MARK_PNG = ${JSON.stringify(MENUBAR_ICON_PNG)};
  var icon = pngImage(MARK_PNG, 18);
  if (!icon) {
    icon = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription('gauge.with.needle', 'sideby');
    if (icon && !icon.isNil()) icon.template = true;
  }
  if (icon && !icon.isNil()) {
    icon.accessibilityDescription = 'sideby';
    item.button.image = icon;
    item.button.imagePosition = $.NSImageLeft;
  } else item.button.title = 'sideby';

  var out = ObjC.unwrap($.NSTemporaryDirectory()) + 'sideby-menubar-' + $.NSProcessInfo.processInfo.processIdentifier + '.json';
  var snap = null, task = null, handle = null, lastStart = 0, lastOk = 0, failed = false;
  // The newest snapshot as Node ordered it; while the menu is open, snap keeps the rows in the order it opened with.
  var latest = null;
  var refs = [], actions = [], footer = null, appearance = '', manual = false;
  // The first words, before any snapshot has said which language to use.
  var zh = /^zh/i.test(lang);
  var LOADING = zh ? ${JSON.stringify(MENUBAR_STRINGS.zh.loading)} : ${JSON.stringify(MENUBAR_STRINGS.en.loading)};
  var OPEN_PANEL = zh ? ${JSON.stringify(MENUBAR_STRINGS.zh.openPanel)} : ${JSON.stringify(MENUBAR_STRINGS.en.openPanel)};
  var now = function () { return Date.now() / 1000; };
  // The clock NSEvent timestamps use.
  var uptime = function () { return Number($.NSProcessInfo.processInfo.systemUptime); };
  var started = now();

  function sideby(args) {
    var t = $.NSTask.alloc.init;
    t.executableURL = $.NSURL.fileURLWithPath(node);
    t.arguments = $([entry].concat(args));
    t.standardOutput = $.NSFileHandle.fileHandleWithNullDevice;
    t.standardError = $.NSFileHandle.fileHandleWithNullDevice;
    return t;
  }
  function act(args) {
    var t = sideby(args);
    if (t.launchAndReturnError(null)) { actions.push(t); syncTick(); }
  }
  var forceNext = false;
  // While a manual refresh runs: when it started (ISO, for --refreshing-since) and the cache-only snapshot in flight.
  var refreshSince = '', peekTask = null, peekHandle = null, peekOut = out + '.peek', peekManual = false;
  // WHY: run the 2s peek timer only while a snapshot task is active and adapt tick interval when idle or screen-locked.
  var peekTimer = null, tickTimer = null, tickInterval = 0, screenLocked = false, menuDirty = false, builtKey = '';
  // WHY: ADR-0094 menuWillOpen async unattended-only refresh and monotonic sequence counter.
  var uaTask = null, uaHandle = null, uaOut = out + '.ua', uaTimer = null, uaStarted = 0, uaSeq = 0, uaTaskSeq = 0;
  // The account whose "Use a reset…" was clicked, and whether the menu has opened since: the first snapshot after
  // that asks it once. A manual refresh asks every account, so it settles this too.
  var askNext = '', askDue = false;
  // WHY: ADR-0167 opening the menu counts as use, so its snapshot also asks Hosts of idle accounts; once a minute at most.
  var lookDue = false, looking = false, lookedAt = 0;
  function startPeekTimer() {
    if (peekTimer) return;
    peekTimer = $.NSTimer.timerWithTimeIntervalTargetSelectorUserInfoRepeats(PEEK, target, 'peek:', $(), true);
    $.NSRunLoop.mainRunLoop.addTimerForMode(peekTimer, $.NSRunLoopCommonModes);
  }
  function stopPeekTimer() {
    if (peekTimer) { peekTimer.invalidate; peekTimer = null; }
  }
  function desiredTick() {
    if (menuOpen || task || actions.length || forceNext || askDue || lookDue) return TICK;
    if (iconSeen !== iconStable || hotkeyReport() !== hotkeyReported || iconStable !== iconReported) return TICK;
    return IDLE_TICK;
  }
  function syncTick() {
    var sec = desiredTick();
    if (tickTimer && tickInterval === sec) return;
    if (tickTimer) { tickTimer.invalidate; tickTimer = null; }
    tickInterval = sec;
    tickTimer = $.NSTimer.timerWithTimeIntervalTargetSelectorUserInfoRepeats(sec, target, 'tick:', $(), true);
    $.NSRunLoop.mainRunLoop.addTimerForMode(tickTimer, $.NSRunLoopCommonModes);
  }
  function startSnapshot(force) {
    if (task) { if (force) forceNext = true; return; }
    force = force || forceNext;
    forceNext = false;
    var ask = !force && askDue ? askNext : '';
    if (force || ask) { askNext = ''; askDue = false; }
    looking = !force && lookDue;
    lookDue = false;
    if (looking) lookedAt = now();
    if (force) refreshSince = new Date().toISOString();
    $.NSFileManager.defaultManager.createFileAtPathContentsAttributes(out, $(), $());
    hotkeyReported = hotkeyReport();
    iconReported = iconStable;
    var t = sideby(['menubar', 'snapshot', '--json', '--lang', lang].concat(force ? ['--refresh'] : looking ? ['--looking'] : [], ask ? ['--ask', ask] : [], hotkeyReported ? ['--hotkey', hotkeyStatus, '--hotkey-label', hotkeyWant.label] : [], iconReported ? ['--icon', iconReported] : []));
    handle = $.NSFileHandle.fileHandleForWritingAtPath(out);
    t.standardOutput = handle;
    lastStart = now();
    if (t.launchAndReturnError(null)) { task = t; startPeekTimer(); syncTick(); }
    else { failed = true; closeHandle(); }
  }
  function closeHandle() {
    if (handle) { handle.closeFile; handle = null; }
  }
  // The snapshot a finished task wrote, or null.
  function readSnapshot(path) {
    try {
      var next = JSON.parse(ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null)));
      return next && next.schemaVersion === 1 ? next : null;
    } catch (e) { return null; }
  }
  // A new snapshot on show (spec §3.31, ADR-0086): while the menu is open, each group keeps the row order and the
  // recommended badge it opened with, so a row never moves under the pointer; new numbers land in place, and an account
  // that was not there goes last. The order Node gave is put on show once the menu has closed (tick:).
  function show(next) {
    latest = next;
    snap = menuOpen && snap ? keepOrder(next, snap) : next;
  }
  function keepOrder(next, shown) {
    var copy = {};
    Object.keys(next).forEach(function (k) { copy[k] = next[k]; });
    copy.sections = next.sections.map(function (s) {
      var was = null;
      shown.sections.forEach(function (o) { if (o.family === s.family) was = o; });
      if (!was) return s;
      var at = {}, badge = {};
      was.rows.forEach(function (r, i) { at[r.ref] = i; badge[r.ref] = r.recommended; });
      var place = function (r) { return Object.prototype.hasOwnProperty.call(at, r.ref) ? at[r.ref] : was.rows.length; };
      var rows = s.rows.map(function (r, i) { return { r: r, i: i }; }).sort(function (x, y) {
        return place(x.r) - place(y.r) || x.i - y.i;
      }).map(function (x) {
        if (!Object.prototype.hasOwnProperty.call(badge, x.r.ref) || badge[x.r.ref] === x.r.recommended) return x.r;
        var r = {};
        Object.keys(x.r).forEach(function (k) { r[k] = x.r[k]; });
        r.recommended = badge[x.r.ref];
        return r;
      });
      var out = {};
      Object.keys(s).forEach(function (k) { out[k] = s[k]; });
      out.rows = rows;
      return out;
    });
    return copy;
  }
  function finishSnapshot() {
    var ok = task.terminationStatus === 0;
    task = null;
    // A refresh asked for while an automatic read ran starts next; it stays a manual one.
    if (!forceNext) manual = false;
    closeHandle();
    // The refresh's own result wins: a cache-only snapshot still running started before it and is dropped.
    stopPeek();
    stopPeekTimer();
    var next = ok ? readSnapshot(out) : null;
    if (next) { show(next); lastOk = now(); failed = false; hotkey(snap.hotkey); refreshMenu(); syncTick(); return; }
    failed = true;
    // A cache-only snapshot may have marked rows as refreshing; nothing is refreshing any more.
    [snap, latest].forEach(function (x) { if (x) (x.sections || []).forEach(function (s) {
      s.rows.concat(s.more ? s.more.rows : []).forEach(function (r) {
        if (!r.refreshing) return;
        var says = snap.lang === 'zh' ? ${JSON.stringify(MENUBAR_STRINGS.zh.rowRefreshFailed)} : ${JSON.stringify(MENUBAR_STRINGS.en.rowRefreshFailed)};
        r.refreshing = false; r.refreshFailed = true; r.reset = r.resetTime = says;
        (r.groups || []).forEach(function (g) { g.reset = g.resetTime = says; });
      });
    }); });
    refreshMenu();
    syncTick();
  }
  // While a snapshot asks Hosts, a cache-only snapshot that never asks one: accounts already answered show their new
  // numbers as they land. During a manual refresh the others say they are refreshing; during an automatic one they
  // keep what was kept, and it starts only once the snapshot has run for a while (it is asking). At most one at a time.
  function peek() {
    if (task && !task.running) { finishSnapshot(); return; }
    if (peekTask && !peekTask.running) {
      var ok = peekTask.terminationStatus === 0;
      peekTask = null;
      closePeek();
      var next = ok && task && manual === peekManual ? readSnapshot(peekOut) : null;
      if (next) { show(next); refreshMenu(); }
    }
    if (!task) { stopPeekTimer(); return; }
    if (peekTask) return;
    if (manual ? !refreshSince : now() - lastStart < PEEK) return;
    peekManual = manual;
    $.NSFileManager.defaultManager.createFileAtPathContentsAttributes(peekOut, $(), $());
    var t = sideby(['menubar', 'snapshot', '--json', '--cached', '--lang', lang].concat(manual ? ['--refreshing-since', refreshSince] : []));
    peekHandle = $.NSFileHandle.fileHandleForWritingAtPath(peekOut);
    t.standardOutput = peekHandle;
    if (t.launchAndReturnError(null)) peekTask = t;
    else closePeek();
  }
  function closePeek() {
    if (peekHandle) { peekHandle.closeFile; peekHandle = null; }
  }
  function stopPeek() {
    if (peekTask && peekTask.running) peekTask.terminate;
    peekTask = null;
    closePeek();
  }
  function closeUa() {
    if (uaHandle) { uaHandle.closeFile; uaHandle = null; }
  }
  function stopUaTimer() {
    if (uaTimer) { uaTimer.invalidate; uaTimer = null; }
  }
  function startUaPeek() {
    if (uaTask && uaTask.running) return;
    uaTaskSeq = ++uaSeq;
    $.NSFileManager.defaultManager.createFileAtPathContentsAttributes(uaOut, $(), $());
    var t = sideby(['menubar', 'snapshot', '--json', '--cached', '--unattended-only', '--lang', lang]);
    uaHandle = $.NSFileHandle.fileHandleForWritingAtPath(uaOut);
    t.standardOutput = uaHandle;
    uaStarted = now();
    if (t.launchAndReturnError(null)) {
      uaTask = t;
      if (!uaTimer) uaTimer = $.NSTimer.timerWithTimeIntervalTargetSelectorUserInfoRepeats(0.06, target, 'uaCheck:', $(), true);
      $.NSRunLoop.mainRunLoop.addTimerForMode(uaTimer, $.NSRunLoopCommonModes);
    } else {
      closeUa();
    }
  }

  // The shortcut that toggles the menu from anywhere (config menubar.hotkey), registered with Carbon's
  // RegisterEventHotKey: it needs no permission, unlike watching every key press. macOS hands a press to this app as a
  // system-defined event of subtype 6 whose data1 is the key's reference. While the menu is open the key is
  // unregistered, so the press reaches the menu, where a hidden item with the same key closes it.
  var hotkeyWant = null, hotkeyRef = 0, hotkeyBound = false, menuOpen = false, closedAt = 0, lastUse = 0;
  // Whether the shortcut could be registered ('ok', 'taken', '' when off), and what the last snapshot was told: the
  // status with the shortcut it is about, so a report never lands on a shortcut changed since.
  var hotkeyStatus = '', hotkeyReported = '';
  function hotkeyReport() { return hotkeyStatus && hotkeyWant ? hotkeyStatus + ' ' + hotkeyWant.label : ''; }
  function bindHotkeyFunctions() {
    if (hotkeyBound) return;
    ObjC.bindFunction('GetApplicationEventTarget', ['void *', []]);
    ObjC.bindFunction('RegisterEventHotKey', ['int', ['unsigned int', 'unsigned int', 'unsigned long long', 'void *', 'unsigned int', 'void *']]);
    ObjC.bindFunction('UnregisterEventHotKey', ['int', ['unsigned long long']]);
    watchKeys();
    hotkeyBound = true;
  }
  // The bridge hands AppKit a JSValue for whatever the handler returns, never the event, so AppKit throws on every
  // system-defined event that passes. The main loop swallows that; a modal loop (an NSAlert) throws it out of
  // runModal. So the monitor is lifted while an alert is up (pauseKeys), and put back after (watchKeys).
  var monitor = null;
  function watchKeys() {
    if (monitor) return;
    monitor = $.NSEvent.addLocalMonitorForEventsMatchingMaskHandler($.NSEventMaskSystemDefined, function (e) {
      // A press made before the menu closed meant "close", not "open again"; any later press opens it at once.
      if (e.subtype === 6 && hotkeyRef && Number(e.data1) === hotkeyRef && !menuOpen && Number(e.timestamp) > closedAt) openMenu();
      return e;
    });
  }
  function pauseKeys() {
    if (monitor) { $.NSEvent.removeMonitor(monitor); monitor = null; }
    try { unregisterHotkey(); } catch (e) {}
  }
  function resumeKeys() {
    if (!hotkeyBound) return;
    watchKeys();
    try { registerHotkey(); } catch (e) {}
  }
  // Whether macOS shows the icon now: 'visible', 'hidden' (behind « in a full menu bar, or covered), or '' while the
  // menu bar itself is hidden (a full-screen app), when nothing can be said. The Panel says where it went.
  var iconSeen = '', iconStable = '', iconReported = '';
  function iconNow() {
    if (!$.NSMenu.menuBarVisible) return '';
    var w = item.button.window;
    if (!w || w.isNil()) return '';
    return Number(w.occlusionState) & Number($.NSWindowOcclusionStateVisible) ? 'visible' : 'hidden';
  }
  // Two looks in a row agree before it counts, so a moment of change (a Space switch) is not reported.
  function lookAtIcon() {
    var seen = iconNow();
    if (seen && seen === iconSeen) iconStable = seen;
    iconSeen = seen;
  }
  // Drops the menu from the icon when it shows. When the icon is hidden, such as by a full menu bar or under the
  // notch, clicking it would drop the menu in the screen's top left corner, so the menu drops below the right end of
  // the menu bar instead, where the icon would be, on the screen the user is typing in.
  function openMenu() {
    // WHY: ensure deferred menu updates are built before measuring item.menu.size.width for off-notch pop-up placement.
    if (menuDirty) build();
    var w = item.button.window;
    if (w && !w.isNil() && (w.occlusionState & $.NSWindowOcclusionStateVisible)) { item.button.performClick(null); return; }
    var screen = $.NSScreen.mainScreen;
    if (!screen || screen.isNil()) screen = $.NSScreen.screens.firstObject;
    var v = screen.visibleFrame;
    var at = $.NSMakePoint(Math.max(v.origin.x, v.origin.x + v.size.width - Number(item.menu.size.width) - 8), v.origin.y + v.size.height);
    app.activateIgnoringOtherApps(true);
    // nil, not null: the bridge turns null into NSNull, which AppKit asks for its window and throws.
    item.menu.popUpMenuPositioningItemAtLocationInView($(), at, $());
    app.deactivate;
  }
  function registerHotkey() {
    if (hotkeyRef || !hotkeyWant) return;
    var buf = $.NSMutableData.dataWithLength(8);
    // EventHotKeyID { OSType signature 'sdby'; UInt32 id 1 } is passed in one register, the id in the high half.
    // Not 0: another app or macOS holds the key (eventHotKeyExistsErr); the menu and the Panel say so.
    if ($.RegisterEventHotKey(hotkeyWant.keyCode, hotkeyWant.modifiers, 4294967296 + 0x73646279, $.GetApplicationEventTarget(), 0, buf.mutableBytes) !== 0) { hotkeyStatus = 'taken'; return; }
    hotkeyStatus = 'ok';
    // The EventHotKeyRef the call wrote, read back from the buffer as a little-endian number.
    var hex = (ObjC.unwrap(buf.description).match(/0x([0-9a-f]{16})/i) || ['', ''])[1];
    var ref = 0;
    for (var i = 7; i >= 0; i--) ref = ref * 256 + parseInt(hex.substr(i * 2, 2), 16);
    hotkeyRef = ref || 0;
  }
  function unregisterHotkey() {
    if (hotkeyRef) $.UnregisterEventHotKey(hotkeyRef);
    hotkeyRef = 0;
  }
  function hotkey(h) {
    var key = function (x) { return x ? x.keyCode + ':' + x.modifiers : ''; };
    if (key(h) === key(hotkeyWant) && (hotkeyRef || !h || menuOpen)) return;
    try {
      bindHotkeyFunctions();
      unregisterHotkey();
      hotkeyWant = h || null;
      if (!hotkeyWant) hotkeyStatus = '';
      if (!menuOpen) registerHotkey();
    } catch (e) {}
  }
  // The hidden item that closes the open menu with the same key; Carbon modifier flags to Cocoa ones.
  function closeItem(menu) {
    if (!hotkeyWant) return;
    var flags = { 4096: 1 << 18, 2048: 1 << 19, 512: 1 << 17, 256: 1 << 20 }, mask = 0;
    Object.keys(flags).forEach(function (f) { if (hotkeyWant.modifiers & Number(f)) mask += flags[f]; });
    var mi = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent('sideby', 'closeMenu:', hotkeyWant.label.slice(-1).toLowerCase());
    mi.keyEquivalentModifierMask = mask;
    mi.target = target;
    mi.hidden = true;
    mi.allowsKeyEquivalentWhenHidden = true;
    menu.addItem(mi);
  }

  function color(level) {
    if (level === 'fail') return $.NSColor.systemRedColor;
    if (level === 'warn') return $.NSColor.systemOrangeColor;
    if (level === 'stale') return $.NSColor.secondaryLabelColor;
    return null;
  }
  function attrs(c, font, para) {
    var d = $.NSMutableDictionary.dictionary;
    if (c) d.setObjectForKey(c, $.NSForegroundColorAttributeName);
    if (font) d.setObjectForKey(font, $.NSFontAttributeName);
    if (para) d.setObjectForKey(para, $.NSParagraphStyleAttributeName);
    return d;
  }
  function str(text, d) {
    // The bridge lacks initWithString:attributes: (no BridgeSupport entry), so it is sent by name.
    return $.NSAttributedString.alloc.performSelectorWithObjectWithObject('initWithString:attributes:', $(text), d);
  }
  function styled(text, c) { return str(text, attrs(c, null, null)); }
  // WHY: cache string widths by font tag so layout() avoids allocating dozens of NSAttributedStrings on every menu build.
  var widthCache = {}, widthCacheSize = 0, widthCacheFontSize = 0;
  function width(text, font, tag) {
    if (!text) return 0;
    if (tag) {
      var k = tag + '\0' + text;
      if (Object.prototype.hasOwnProperty.call(widthCache, k)) return widthCache[k];
      if (widthCacheSize > 512) { widthCache = {}; widthCacheSize = 0; }
      widthCacheSize++;
      return (widthCache[k] = str(text, attrs(null, font, null)).size.width);
    }
    return str(text, attrs(null, font, null)).size.width;
  }
  // Old numbers, or the last refresh failed: they may no longer be true, so they are drawn grey.
  function stale() { return !snap || failed || now() - lastOk > STALE; }
  var lastTitleKey = '', lastFooter = '';
  function drawTitle() {
    var text = snap && snap.title ? ' ' + snap.title : '';
    var lvl = stale() ? 'stale' : (snap && snap.level) || '';
    var tip = snap ? snap.tooltip || '' : '';
    var key = text + '\0' + lvl + '\0' + tip + '\0' + appearance;
    if (key === lastTitleKey) return;
    lastTitleKey = key;
    item.button.attributedTitle = styled(text, color(lvl));
    if (snap) item.button.toolTip = snap.tooltip;
  }
  function footerText() {
    if (!snap) return LOADING;
    var l = snap.labels;
    if (task && (manual || !lastOk || (looking && now() - lastStart >= PEEK))) return l.refreshing;
    if (failed) return l.refreshFailed;
    var minutes = Math.floor((now() - lastOk) / 60);
    return minutes < 1 ? l.updatedJustNow : l.updatedMinutes.replace('{n}', String(minutes));
  }
  function updateFooter() {
    if (!footer) return;
    var nextText = footerText();
    if (nextText === lastFooter) return;
    lastFooter = nextText;
    footer.stringValue = nextText;
  }
  function snapKey(x) {
    if (!x) return '';
    var prev = x.updatedAt;
    x.updatedAt = '';
    var s = JSON.stringify(x);
    x.updatedAt = prev;
    return s;
  }
  function renderSig() {
    return snapKey(snap) + '\0' + (stale() ? '1' : '0') + '\0' + (failed ? '1' : '0') + '\0' + hotkeyStatus + '\0' + (hotkeyWant ? hotkeyWant.label : '') + '\0' + ObjC.unwrap(app.effectiveAppearance.name);
  }
  // WHY: skip tearing down and rebuilding NSMenu when visual state is unchanged, and defer rebuilds while the menu is closed.
  function refreshMenu() {
    var sig = renderSig();
    if (sig === builtKey) {
      drawTitle();
      if (menuOpen) updateFooter();
      return;
    }
    if (menuOpen) build();
    else { menuDirty = true; drawTitle(); }
  }
  function makeItem(title, action, tag, key) {
    var mi = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(title, action || null, key || '');
    if (action) { mi.target = target; mi.tag = tag || 0; } else mi.enabled = false;
    return mi;
  }
  function add(menu, title, action, tag, key) {
    var mi = makeItem(title, action, tag, key);
    menu.addItem(mi);
    return mi;
  }
  function header(menu, title) {
    if ($.NSMenuItem.respondsToSelector('sectionHeaderWithTitle:')) menu.addItem($.NSMenuItem.sectionHeaderWithTitle(title));
    else add(menu, title, null);
  }

  function dark() {
    var best = app.effectiveAppearance.bestMatchFromAppearancesWithNames($([$.NSAppearanceNameAqua, $.NSAppearanceNameDarkAqua]));
    return ObjC.unwrap(best) === ObjC.unwrap($.NSAppearanceNameDarkAqua);
  }
  var hexCache = {};
  function hex(h) {
    if (hexCache[h]) return hexCache[h];
    var n = parseInt(h.slice(1), 16);
    return (hexCache[h] = $.NSColor.colorWithSRGBRedGreenBlueAlpha((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, 1));
  }
  // The Panel's quota colours (page-styles.ts): bars by level on a soft track, so both look alike.
  var BAR = { ok: '#22c55e', warn: '#f59e0b', fail: '#ef4444' };
  function svgImage(svg, size, template) {
    var img = $.NSImage.alloc.initWithData($(svg).dataUsingEncoding($.NSUTF8StringEncoding));
    if (!img || img.isNil() || !img.isValid) return null;
    img.size = $.NSMakeSize(size, size);
    img.template = template;
    return img;
  }
  // A base64 PNG at size×size points; null when macOS cannot read it.
  function pngImage(b64, size) {
    var data = $.NSData.alloc.initWithBase64EncodedStringOptions($(b64), 0);
    if (!data || data.isNil()) return null;
    var img = $.NSImage.alloc.initWithData(data);
    if (!img || img.isNil() || !img.isValid) return null;
    img.size = $.NSMakeSize(size, size);
    return img;
  }
  var symCache = {}, logoCache = {}, logoDark = null, cardIcon = null, cardIconLoaded = false;
  function symbol(name) {
    if (Object.prototype.hasOwnProperty.call(symCache, name)) return symCache[name];
    var img = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription(name, name);
    return (symCache[name] = img && !img.isNil() ? img : null);
  }
  function logoImage(logo) {
    if (!logo) return null;
    var d = dark();
    if (d !== logoDark) { logoCache = {}; logoDark = d; }
    var key = (logo.color || '') + '\0' + (logo.fillRule || '') + '\0' + logo.path + '\0' + (logo.gradients ? JSON.stringify(logo.gradients) : '');
    if (Object.prototype.hasOwnProperty.call(logoCache, key)) return logoCache[key];
    // In its brand colour like the Panel, else in the text colour of this appearance. Painted here, not as a template:
    // headers cannot be clicked, and macOS greys a template image on an item that cannot be clicked.
    var rule = logo.fillRule ? ' fill-rule="' + logo.fillRule + '"' : '';
    var fill = /^#[0-9a-f]{3,8}$/i.test(logo.color || '') ? logo.color : d ? '#f5f5f7' : '#1d1d1f';
    // A multicoloured mark: the shape again per wash, each filled with a gradient that fades out. Only numbers and
    // hex colours reach the markup.
    var defs = '', washes = '';
    (logo.gradients || []).forEach(function (g, i) {
      var n = [g.from[0], g.from[1], g.to[0], g.to[1]].map(Number);
      if (!n.every(isFinite) || !/^#[0-9a-f]{3,8}$/i.test(g.color || '')) return;
      defs += '<linearGradient id="w' + i + '" gradientUnits="userSpaceOnUse" x1="' + n[0] + '" y1="' + n[1] + '" x2="' + n[2] + '" y2="' + n[3] + '"><stop offset="0" stop-color="' + g.color + '"/><stop offset="1" stop-color="' + g.color + '" stop-opacity="0"/></linearGradient>';
      washes += '<path' + rule + ' fill="url(#w' + i + ')" d="' + logo.path + '"/>';
    });
    return (logoCache[key] = svgImage('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14">' + (defs ? '<defs>' + defs + '</defs>' : '') + '<path' + rule + ' fill="' + fill + '" d="' + logo.path + '"/>' + washes + '</svg>', 14, false));
  }

  var GUTTER = $.NSImage.alloc.initWithSize($.NSMakeSize(14, 14));
  // Model group lines sit a little in from their account's name.
  var GROUP_INDENT = '\u2003';
  // Where a menu item draws its image and its title (macOS 26 and 27), for the header views that line up with them.
  var HEAD_X = 15, HEAD_TEXT_X = 34;

  // A quota window as a small rounded bar: a soft track, filled as far as it is used, coloured by level.
  // Drawn once per fill and colour and kept until light or dark mode changes, so a refresh draws none again.
  var BAR_W = 44, BAR_H = 5, bars = {}, barsDark = null;
  function bar(b, old) {
    var d = dark(), fill = stale() || old ? 'old' : BAR[b.level] || BAR.ok, pct = Math.max(0, Math.min(100, b.percent));
    if (d !== barsDark) { bars = {}; barsDark = d; }
    var key = pct + fill;
    if (bars[key]) return bars[key];
    var img = $.NSImage.alloc.initWithSize($.NSMakeSize(BAR_W, BAR_H));
    img.lockFocus;
    hex(d ? '#1f2c3a' : '#e4edf4').set;
    $.NSBezierPath.bezierPathWithRoundedRectXRadiusYRadius($.NSMakeRect(0, 0, BAR_W, BAR_H), BAR_H / 2, BAR_H / 2).fill;
    if (pct > 0) {
      (fill === 'old' ? $.NSColor.tertiaryLabelColor : hex(fill)).set;
      var w = Math.max(BAR_H, BAR_W * pct / 100);
      $.NSBezierPath.bezierPathWithRoundedRectXRadiusYRadius($.NSMakeRect(0, 0, w, BAR_H), BAR_H / 2, BAR_H / 2).fill;
    }
    img.unlockFocus;
    var att = $.NSTextAttachment.alloc.init;
    att.image = img;
    att.bounds = $.NSMakeRect(0, 1.5, BAR_W, BAR_H);
    return (bars[key] = $.NSAttributedString.attributedStringWithAttachment(att));
  }

  var keptW = { name: 0, reset: 0, tag: 0, aside: 0 }, fontCache = null;
  // Columns: the name, then per window its bar and percent, then the reset time. One set of tab stops lines them up
  // across every tool; the window names sit once in each tool's header, over their column. A tool with one window
  // draws it in the second column, under the others' long window.
  function layout(sections) {
    var size = Number($.NSFont.menuFontOfSize(0).pointSize);
    if (!fontCache || widthCacheFontSize !== size) {
      widthCache = {}; widthCacheSize = 0; widthCacheFontSize = size;
      fontCache = {
        font: $.NSFont.menuFontOfSize(size),
        mono: $.NSFont.monospacedDigitSystemFontOfSizeWeight(size, 0),
        head: $.NSFont.systemFontOfSizeWeight(size - 2, $.NSFontWeightSemibold),
        small: $.NSFont.systemFontOfSize(size - 2),
      };
    }
    var L = { font: fontCache.font, mono: fontCache.mono, head: fontCache.head, small: fontCache.small };
    // The reset column names its window ("7d", then "tomorrow 4:59 PM"), so it is as wide as its longest entry. While the
    // menu is open it never gets narrower, so rows changing during a refresh do not make the menu jump.
    // The times start at one tab stop after the widest window tag, so 7d and 31d rows line their times up.
    var nameW = 0, first = false, tagW = width('7d', L.font, 'f'), timeW = width('Wed 12:59 PM', L.font, 'f'), plainW = 0, asideW = 0;
    function measure(r) {
      var c = resetCell(r);
      if (c[0]) { tagW = Math.max(tagW, width(c[0], L.font, 'f')); timeW = Math.max(timeW, width(c[1], L.font, 'f')); }
      else plainW = Math.max(plainW, width(c[1], L.font, 'f'));
    }
    sections.forEach(function (s) {
      nameW = Math.max(nameW, width(s.title, L.head, 'h'));
      if (s.columns[0]) first = true;
      s.rows.concat(s.more ? s.more.rows : []).forEach(function (r) {
        nameW = Math.max(nameW, width(r.label, L.font, 'f'));
        asideW = Math.max(asideW, width(aside(r), L.small, 's'));
        if (r.bars) measure(r);
        (r.groups || []).forEach(function (g) {
          nameW = Math.max(nameW, width(GROUP_INDENT + g.label, L.font, 'f'));
          measure({ reset: g.reset, resetLabel: g.resetLabel, resetTime: g.resetTime, refreshing: r.refreshing, refreshFailed: r.refreshFailed, stale: groupStale(r, g), note: g.reset });
        });
      });
    });
    tagW = Math.ceil(tagW) + 8;
    var resetW = Math.max(tagW + timeW, plainW);
    if (menuOpen) { nameW = Math.max(nameW, keptW.name); resetW = Math.max(resetW, keptW.reset); tagW = Math.max(tagW, keptW.tag); asideW = Math.max(asideW, keptW.aside); }
    keptW = { name: nameW, reset: resetW, tag: tagW, aside: asideW };
    var pctW = width('100%', L.mono, 'm'), x = Math.ceil(nameW) + 20, stops = [], at = [];
    function tab(pos) { stops.push($.NSTextTab.alloc.initWithTextAlignmentLocationOptions($.NSTextAlignmentLeft, pos, $())); }
    for (var c = 0; c < (first ? 2 : 1); c++) {
      at.push(x);
      tab(x); x += BAR_W + 7;
      tab(x); x += pctW + 20;
    }
    tab(x);
    tab(x + tagW);
    // A last column for quiet remarks (a Limit Reset the account holds, how old its numbers are), only when a row has one.
    if (asideW) tab(x + resetW + 16);
    L.reset = x;
    L.first = first;
    L.para = $.NSMutableParagraphStyle.alloc.init;
    L.para.tabStops = $(stops);
    // The header has a tab stop at each bar and at the reset column, for its window names.
    L.headPara = $.NSMutableParagraphStyle.alloc.init;
    L.headPara.tabStops = $(at.concat([x]).map(function (pos) {
      return $.NSTextTab.alloc.initWithTextAlignmentLocationOptions($.NSTextAlignmentLeft, pos, $());
    }));
    L.width = x + resetW + 70 + (asideW ? Math.ceil(asideW) + 16 : 0);
    L.aside = asideW > 0;
    L.tag = tagW;
    return L;
  }
  // The quiet remarks after a row's reset time: the Limit Resets it holds, then how old its numbers are.
  function aside(r) {
    return [r.limitResets, r.age].filter(function (x) { return x; }).join(' · ');
  }
  // Whether a line's numbers are old: a model group may have been read at another time than the account's own bars.
  function barsStale(r) { return r.barsStale === undefined ? r.stale : r.barsStale; }
  function groupStale(r, g) { return g.stale === undefined ? r.stale : g.stale; }
  // The reset cell: [window tag, time]. The tag is drawn grey and the time in the text colour; a cell that says
  // something else (refreshing, failed, an old reading, every window past its reset) has only grey words.
  function resetCell(r) {
    if (r.refreshing || r.refreshFailed) return ['', r.resetTime || r.reset || ''];
    if (r.stale) return ['', r.note || ''];
    if (r.resetLabel) return [r.resetLabel, r.resetTime];
    return ['', r.reset || ''];
  }
  function rowTitle(r, L) {
    var line = $.NSMutableAttributedString.alloc.init;
    var plain = attrs(null, L.font, L.para), dim = attrs($.NSColor.secondaryLabelColor, L.font, L.para);
    line.appendAttributedString(str(r.label, plain));
    if (!r.bars) {
      line.appendAttributedString(str('\t' + r.note, dim));
      return line;
    }
    r.bars.forEach(function (b, i) {
      if (!i && !L.first) return;
      if (!b) { line.appendAttributedString(str('\t\t', plain)); return; }
      line.appendAttributedString(str('\t', plain));
      // A window past its reset keeps its old bar in grey, with no percent: the reading no longer says how much is used.
      line.appendAttributedString(bar(b, r.stale || b.passed));
      var c = stale() || r.stale || b.passed ? color('stale') : b.level === 'ok' ? null : color(b.level);
      line.appendAttributedString(str('\t' + (b.passed ? '–' : b.percent + '%'), attrs(c, L.mono, L.para)));
    });
    var cell = resetCell(r);
    if (cell[0]) {
      line.appendAttributedString(str('\t' + cell[0], dim));
      line.appendAttributedString(str('\t' + cell[1], stale() ? dim : plain));
    } else {
      line.appendAttributedString(str('\t' + cell[1], dim));
      // Words shorter than the window tag stop before the time's tab stop: one more tab reaches the remarks column.
      if (L.aside && r.aside && width(cell[1], L.font, 'f') < L.tag) line.appendAttributedString(str('\t', dim));
    }
    if (L.aside && r.aside) line.appendAttributedString(str('\t' + r.aside, attrs($.NSColor.secondaryLabelColor, L.small, L.para)));
    return line;
  }
  function accountItem(menu, r, L) {
    refs.push(r.ref);
    var mi = add(menu, r.label, 'start:', refs.length);
    mi.attributedTitle = rowTitle({ label: r.label, bars: r.bars, reset: r.reset, resetLabel: r.resetLabel, resetTime: r.resetTime, refreshing: r.refreshing, refreshFailed: r.refreshFailed, stale: barsStale(r), note: r.note, aside: aside(r) }, L);
    // An empty image as wide as the tools' logos, so every row's text starts where the headers' text does and the
    // window names sit over their bars.
    mi.image = GUTTER;
    mi.toolTip = r.tip;
    if (r.recommended) {
      if (mi.respondsToSelector('setBadge:')) mi.badge = $.NSMenuItemBadge.alloc.initWithString(snap.labels.recommended);
      else {
        var t = $.NSMutableAttributedString.alloc.initWithAttributedString(mi.attributedTitle);
        t.appendAttributedString(styled('  ' + snap.labels.recommended, $.NSColor.controlAccentColor));
        mi.attributedTitle = t;
      }
    }
    // A Host that gives each model group its own limits: a line per group under the account, with that group's bars.
    // Clicking one starts the same account.
    (r.groups || []).forEach(function (g) {
      refs.push(r.ref);
      var gi = add(menu, g.label, 'start:', refs.length);
      gi.attributedTitle = rowTitle({ label: GROUP_INDENT + g.label, bars: g.bars, reset: g.reset, resetLabel: g.resetLabel, resetTime: g.resetTime, refreshing: r.refreshing, refreshFailed: r.refreshFailed, stale: groupStale(r, g), note: g.reset }, L);
      gi.image = GUTTER;
      gi.toolTip = g.tip;
    });
    // The way to using a Limit Reset (ADR-0072), under the account: it opens a page and uses nothing by itself.
    if (r.useReset) {
      refs.push(r.ref);
      var ui = add(menu, GROUP_INDENT + r.useReset.title, 'useReset:', refs.length);
      ui.attributedTitle = str(GROUP_INDENT + r.useReset.title, attrs($.NSColor.secondaryLabelColor, L.font, L.para));
      ui.image = GUTTER;
      ui.toolTip = r.useReset.tip;
    }
    return mi;
  }
  // A tool's header: its mark, its name, and the window names over the bar columns. A view, not a title: macOS dims
  // the title of an item that cannot be clicked whatever its colour, which made every tool's name look disabled. The
  // mark and the text sit where an item's image and title do, so the window names stay over their bars.
  function sectionHeader(menu, s, L) {
    var line = $.NSMutableAttributedString.alloc.init;
    line.appendAttributedString(str(s.title, attrs($.NSColor.labelColor, L.head, L.headPara)));
    var cols = L.first ? s.columns : [s.columns[1]];
    cols.forEach(function (c) { line.appendAttributedString(str('\t' + (c || ''), attrs($.NSColor.secondaryLabelColor, L.small, L.headPara))); });
    if (s.rows.some(function (r) { return r.reset || r.refreshing || r.refreshFailed || (r.groups || []).some(function (g) { return g.reset; }); }))
      line.appendAttributedString(str('\t' + snap.labels.resetsHeader, attrs($.NSColor.secondaryLabelColor, L.small, L.headPara)));
    var W = Math.max(280, L.width), H = 24;
    var v = $.NSView.alloc.initWithFrame($.NSMakeRect(0, 0, W, H));
    v.autoresizingMask = $.NSViewWidthSizable;
    var logo = logoImage(s.logo);
    if (logo) {
      var iv = $.NSImageView.imageViewWithImage(logo);
      iv.frame = $.NSMakeRect(HEAD_X, (H - 14) / 2, 14, 14);
      v.addSubview(iv);
    }
    var text = $.NSTextField.labelWithAttributedString(line);
    text.frame = $.NSMakeRect(HEAD_TEXT_X, (H - 16) / 2, W - HEAD_TEXT_X - 10, 16);
    v.addSubview(text);
    var mi = $.NSMenuItem.alloc.init;
    mi.view = v;
    menu.addItem(mi);
  }
  // The card at the top: Sai, a bold status, and a grey line naming the account the status is about.
  function card(menu, c, L) {
    var W = Math.max(280, L.width), H = 50;
    var v = $.NSView.alloc.initWithFrame($.NSMakeRect(0, 0, W, H));
    v.autoresizingMask = $.NSViewWidthSizable;
    if (!cardIconLoaded) { cardIconLoaded = true; cardIcon = pngImage(MARK_PNG, 30); }
    if (cardIcon) {
      var iv = $.NSImageView.imageViewWithImage(cardIcon);
      iv.frame = $.NSMakeRect(14, 10, 30, 30);
      v.addSubview(iv);
    }
    var status = $.NSTextField.labelWithString(c.status);
    status.font = $.NSFont.systemFontOfSizeWeight(13, $.NSFontWeightSemibold);
    status.textColor = (stale() ? color('stale') : color(c.level)) || $.NSColor.labelColor;
    status.frame = $.NSMakeRect(54, 25, W - 64, 17);
    var detail = $.NSTextField.labelWithString(c.detail);
    detail.font = $.NSFont.systemFontOfSize(11);
    detail.textColor = $.NSColor.secondaryLabelColor;
    detail.frame = $.NSMakeRect(54, 9, W - 64, 15);
    v.addSubview(status);
    v.addSubview(detail);
    var mi = $.NSMenuItem.alloc.init;
    mi.view = v;
    menu.addItem(mi);
  }
  function withImage(mi, name) {
    var img = symbol(name);
    if (img) mi.image = img;
    return mi;
  }
  // The last line: when the numbers were checked, and a refresh button. A button in a view keeps the menu open, so
  // a click shows "Refreshing…" and then the new numbers in place, as menu bar apps such as CodexBar do. ⌘R does the
  // same through a hidden item.
  function footerItem(menu, L, refreshTitle) {
    var W = Math.max(280, L ? L.width : 280), H = 24;
    var v = $.NSView.alloc.initWithFrame($.NSMakeRect(0, 0, W, H));
    v.autoresizingMask = $.NSViewWidthSizable;
    var clock = symbol('clock');
    if (clock) {
      var iv = $.NSImageView.imageViewWithImage(clock);
      iv.frame = $.NSMakeRect(HEAD_X, (H - 14) / 2, 14, 14);
      iv.contentTintColor = $.NSColor.secondaryLabelColor;
      v.addSubview(iv);
    }
    lastFooter = footerText();
    footer = $.NSTextField.labelWithString(lastFooter);
    footer.font = $.NSFont.menuFontOfSize(0);
    footer.textColor = $.NSColor.secondaryLabelColor;
    footer.frame = $.NSMakeRect(HEAD_TEXT_X, (H - 17) / 2, W - HEAD_TEXT_X - 44, 17);
    v.addSubview(footer);
    if (refreshTitle) {
      var b = $.NSButton.alloc.initWithFrame($.NSMakeRect(W - 38, (H - 22) / 2, 26, 22));
      b.autoresizingMask = $.NSViewMinXMargin;
      b.bezelStyle = $.NSBezelStyleRecessed;
      b.showsBorderOnlyWhileMouseInside = true;
      b.image = symbol('arrow.clockwise');
      b.imagePosition = $.NSImageOnly;
      b.toolTip = refreshTitle + ' (⌘R)';
      b.target = target;
      b.action = 'refresh:';
      v.addSubview(b);
      var key = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(refreshTitle, 'refresh:', 'r');
      key.target = target;
      key.hidden = true;
      key.allowsKeyEquivalentWhenHidden = true;
      menu.addItem(key);
    }
    var mi = $.NSMenuItem.alloc.init;
    mi.view = v;
    menu.addItem(mi);
  }
  // One menu for the item's life: a rebuild swaps its items, so an open menu shows new numbers in place.
  var menu = $.NSMenu.alloc.init;
  menu.autoenablesItems = false;
  var uaAnchor = null, uaItems = [];
  function uaKey(u) {
    if (!u) return '';
    var a = u.action ? (u.action.kind || '') + '\0' + (u.action.label || '') : '';
    var p = (u.pendingCount > 0 || u.pendingPartial) && u.pendingLabel
      ? u.pendingCount + ':' + (u.pendingPartial ? '1' : '0') + ':' + (u.urgentCount || 0) + '\0' + u.pendingLabel
      : '';
    return [u.state || '', u.headline || '', u.detail || '', a, p].join('\n');
  }
  function makeUaItems(u) {
    if (!u) return [];
    var items = [];
    var sym = u.state === 'unattended' ? 'moon.fill' : u.state === 'paused' ? 'pause.circle' : 'moon';
    var ui = withImage(makeItem(u.headline, 'openUnattended:'), sym);
    var uLine = $.NSMutableAttributedString.alloc.init;
    var uHeadColor = u.state === 'unattended' ? $.NSColor.controlAccentColor : u.state === 'paused' ? $.NSColor.systemOrangeColor : null;
    uLine.appendAttributedString(str(u.headline, attrs(uHeadColor, $.NSFont.menuFontOfSize(0), null)));
    if (u.detail) uLine.appendAttributedString(str(' · ' + u.detail, attrs($.NSColor.secondaryLabelColor, $.NSFont.menuFontOfSize(0), null)));
    ui.attributedTitle = uLine;
    items.push(ui);
    if (u.action && u.action.label) {
      var ai = makeItem(u.action.label, 'uaAct:');
      ai.image = GUTTER;
      items.push(ai);
    }
    if ((u.pendingCount > 0 || u.pendingPartial) && u.pendingLabel) {
      // Urgent ones (ADR-0125) open the Panel at their list; otherwise the Unattended page.
      var pi = makeItem(u.pendingLabel, u.urgentCount > 0 ? 'openUrgent:' : 'openUnattended:');
      pi.attributedTitle = styled(u.pendingLabel, color('warn'));
      pi.image = GUTTER;
      items.push(pi);
    }
    items.push($.NSMenuItem.separatorItem);
    return items;
  }
  function syncUaItems(u) {
    if (!uaAnchor) return false;
    if (!(Number(menu.indexOfItem(uaAnchor)) >= 0)) return false;
    uaItems.forEach(function (mi) {
      if (Number(menu.indexOfItem(mi)) >= 0) menu.removeItem(mi);
    });
    var idx = Number(menu.indexOfItem(uaAnchor));
    if (!(idx >= 0)) return false;
    var nextItems = makeUaItems(u);
    nextItems.forEach(function (mi, k) {
      menu.insertItemAtIndex(mi, idx + 1 + k);
    });
    uaItems = nextItems;
    return true;
  }
  function build() {
    appearance = ObjC.unwrap(app.effectiveAppearance.name);
    drawTitle();
    menu.removeAllItems;
    refs = [];
    uaAnchor = null;
    uaItems = [];
    if (snap) {
      var L = layout(snap.sections);
      if (snap.card) {
        card(menu, snap.card, L);
        menu.addItem($.NSMenuItem.separatorItem);
      }
      if (!snap.sections.length) {
        add(menu, snap.labels.empty, null);
        withImage(add(menu, snap.labels.addAccount, 'openPanel:'), 'plus');
      }
      snap.sections.forEach(function (s, i) {
        if (i) menu.addItem($.NSMenuItem.separatorItem);
        sectionHeader(menu, s, L);
        s.rows.forEach(function (r) { accountItem(menu, r, L); });
        if (s.more) {
          var sub = $.NSMenu.alloc.init;
          sub.autoenablesItems = false;
          s.more.rows.forEach(function (r) { accountItem(sub, r, L); });
          var mi = add(menu, s.more.title, null);
          mi.image = GUTTER;
          mi.attributedTitle = str(s.more.title, attrs($.NSColor.labelColor, L.font, null));
          mi.enabled = true;
          mi.submenu = sub;
        }
      });
      uaAnchor = $.NSMenuItem.separatorItem;
      menu.addItem(uaAnchor);
      syncUaItems(snap.unattended);
      footerItem(menu, L, snap.labels.refresh);
      withImage(add(menu, snap.labels.openPanel, 'openPanel:', 0, 'o'), 'macwindow');
      menu.addItem($.NSMenuItem.separatorItem);
      if (hotkeyStatus === 'taken' && hotkeyWant)
        withImage(add(menu, snap.labels.hotkeyTaken.replace('{key}', hotkeyWant.label), 'openPanel:'), 'keyboard');
      withImage(add(menu, snap.labels.hide, 'hide:'), 'eye.slash');
    } else {
      footerItem(menu, null, null);
      withImage(add(menu, OPEN_PANEL, 'openPanel:', 0, 'o'), 'macwindow');
    }
    closeItem(menu);
    menu.delegate = target;
    item.menu = menu;
    builtKey = renderSig();
    menuDirty = false;
  }

  ObjC.registerSubclass({
    name: 'SidebyMenuBar',
    protocols: ['NSMenuDelegate'],
    methods: {
      'menuWillOpen:': {
        types: ['void', ['id']],
        implementation: function () {
          screenLocked = false;
          menuOpen = true;
          if (menuDirty) build();
          else updateFooter();
          syncTick();
          try { unregisterHotkey(); } catch (e) {}
          // After "Use a reset…": ask that one account once, now that the menu is looked at again.
          if (askNext) { askDue = true; }
          if (now() - lookedAt >= LOOK) lookDue = true;
          if (askDue || lookDue) try { startSnapshot(); } catch (e) {}
          try { startUaPeek(); } catch (e) {}
        },
      },
      'menuDidClose:': {
        types: ['void', ['id']],
        implementation: function () { menuOpen = false; closedAt = uptime(); lastUse = now(); try { registerHotkey(); } catch (e) {} syncTick(); },
      },
      'closeMenu:': { types: ['void', ['id']], implementation: function () {} },
      'themeChanged:': {
        types: ['void', ['id']],
        implementation: function () {
          appearance = ObjC.unwrap(app.effectiveAppearance.name);
          if (menuOpen) build();
          else { menuDirty = true; drawTitle(); }
        },
      },
      'screenLock:': {
        types: ['void', ['id']],
        implementation: function () { screenLocked = true; syncTick(); },
      },
      'screenUnlock:': {
        types: ['void', ['id']],
        implementation: function () {
          screenLocked = false;
          if (!task && now() - lastStart >= SNAPSHOT) startSnapshot();
          syncTick();
        },
      },
      'tick:': {
        types: ['void', ['id']],
        implementation: function () {
          if (actions.length) actions = actions.filter(function (t) { return t.running; });
          // After RESTART_HOURS, while nothing is open, running or just used, it ends with a failure code so launchd
          // starts it again at once (it restarts only after a failed exit): the icon is gone for about a second.
          if (now() - started > ${RESTART_HOURS} * 3600 && !menuOpen && !task && !actions.length && now() - lastUse > 60) $.exit(75);
          if (task && task.running && now() - lastStart > TIMEOUT) task.terminate;
          if (task && !task.running) finishSnapshot();
          lookAtIcon();
          // The menu has closed since rows kept their order: show the order Node gave, ready for the next opening.
          // Not in menuDidClose, which may come before the clicked item's action, and that still reads refs.
          if (!menuOpen && latest && snap !== latest) { snap = latest; refreshMenu(); }
          // A shortcut that just registered or failed, and an icon that just showed or went, are told at once.
          if (!task && (forceNext || askDue || lookDue || (!screenLocked && now() - lastStart >= SNAPSHOT) || hotkeyReport() !== hotkeyReported || iconStable !== iconReported)) startSnapshot();
          // The bars are pictures in the colours of the moment; redraw them when light or dark mode changes.
          var curApp = ObjC.unwrap(app.effectiveAppearance.name);
          if (curApp !== appearance) {
            appearance = curApp;
            if (menuOpen) build();
            else { menuDirty = true; drawTitle(); }
          } else drawTitle();
          if (menuOpen) updateFooter();
          syncTick();
        },
      },
      'peek:': { types: ['void', ['id']], implementation: function () { try { peek(); } catch (e) {} } },
      'uaCheck:': {
        types: ['void', ['id']],
        implementation: function () {
          try {
            if (uaTask && uaTask.running) {
              if (now() - uaStarted > 5) { uaTask.terminate; uaTask = null; closeUa(); stopUaTimer(); }
              return;
            }
            stopUaTimer();
            if (!uaTask) return;
            var ok = uaTask.terminationStatus === 0;
            uaTask = null;
            closeUa();
            if (!ok || uaTaskSeq !== uaSeq) return;
            var next = readSnapshot(uaOut);
            if (next && next.unattended && snap && uaKey(snap.unattended) !== uaKey(next.unattended)) {
              snap.unattended = next.unattended;
              if (latest) latest.unattended = next.unattended;
              if (!syncUaItems(next.unattended)) build();
              else builtKey = renderSig();
            }
          } catch (e) { stopUaTimer(); }
        },
      },
      'openUnattended:': { types: ['void', ['id']], implementation: function () { act(['ui', '--background', '--page', 'unattended']); } },
      'openUrgent:': { types: ['void', ['id']], implementation: function () { act(['ui', '--background', '--page', 'urgent']); } },
      'uaAct:': {
        types: ['void', ['id']],
        implementation: function () {
          var a = snap && snap.unattended && snap.unattended.action;
          if (!a) return;
          uaSeq++;
          if (a.kind === 'on-4h') act(['unattended', 'on', '--for', '4h']);
          else if (a.kind === 'pause') act(['unattended', 'pause']);
          else if (a.kind === 'resume') act(['unattended', 'pause', 'off']);
          else if (a.kind === 'off') act(['unattended', 'off']);
        },
      },
      'refresh:': {
        types: ['void', ['id']],
        implementation: function () {
          // A manual refresh must query the Host, even if an automatic cache read is already running.
          manual = true;
          startSnapshot(true);
          updateFooter();
        },
      },
      // A setting changed (the shortcut): read the snapshot again now, after one that is running, with no restart.
      'reload:': {
        types: ['void', ['id']],
        implementation: function () {
          if (!task) { lastStart = 0; startSnapshot(); } else lastStart = 0;
        },
      },
      'openPanel:': { types: ['void', ['id']], implementation: function () { act(['ui', '--background']); } },
      'hide:': {
        types: ['void', ['id']],
        implementation: function () {
          // Hiding also stops it starting at login, so it asks first and says how to bring it back.
          var l = snap ? snap.labels : null;
          if (l && l.hideTitle) {
            var alert = $.NSAlert.alloc.init;
            alert.messageText = l.hideTitle;
            alert.informativeText = l.hideBody;
            alert.addButtonWithTitle(l.hideYes);
            alert.addButtonWithTitle(l.cancel);
            pauseKeys();
            app.activateIgnoringOtherApps(true);
            var answer = alert.runModal;
            app.deactivate;
            resumeKeys();
            // The bridge gives enum constants as strings ("1000") and runModal a number: compare as numbers.
            if (Number(answer) !== Number($.NSAlertFirstButtonReturn)) return;
          }
          act(['menubar', 'off', '--yes']);
        },
      },
      'start:': {
        types: ['void', ['id']],
        implementation: function (sender) {
          var ref = refs[sender.tag - 1];
          if (ref) act(['menubar', 'start', ref]);
        },
      },
      // "Use a reset…": the command opens the Panel on that account's confirmation, or the vendor's page where only
      // that can use one. The numbers may change there, so the next time the menu opens that account is asked once.
      'useReset:': {
        types: ['void', ['id']],
        implementation: function (sender) {
          var ref = refs[sender.tag - 1];
          if (!ref) return;
          askNext = ref;
          act(['menubar', 'reset', ref]);
        },
      },
    },
  });
  var target = $.SidebyMenuBar.alloc.init;
  // Settings changed elsewhere (the Panel, sideby menubar hotkey) arrive as a distributed notification.
  var dnc = $.NSDistributedNotificationCenter.defaultCenter;
  dnc.addObserverSelectorNameObject(target, 'reload:', $('${MENUBAR_RELOAD}'), $());
  // WHY: subscribe to appearance and screen lock/sleep notifications so idle timer can sleep 30s and pause spawns while locked.
  dnc.addObserverSelectorNameObject(target, 'themeChanged:', $('AppleInterfaceThemeChangedNotification'), $());
  dnc.addObserverSelectorNameObject(target, 'screenLock:', $('com.apple.screenIsLocked'), $());
  dnc.addObserverSelectorNameObject(target, 'screenUnlock:', $('com.apple.screenIsUnlocked'), $());
  var wnc = $.NSWorkspace.sharedWorkspace.notificationCenter;
  wnc.addObserverSelectorNameObject(target, 'screenLock:', $.NSWorkspaceWillSleepNotification, $());
  wnc.addObserverSelectorNameObject(target, 'screenUnlock:', $.NSWorkspaceDidWakeNotification, $());
  build();
  startSnapshot();
  // Common modes: the tick also runs while the menu is open, so a refresh started there lands in place.
  syncTick();
  app.run;
}
`
