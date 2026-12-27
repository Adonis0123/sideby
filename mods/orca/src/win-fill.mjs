// ADR-0140, spec §3.61: fast Windows UIA Chat composer filler (warm compiled .NET helper, Tab-confirms native skill pill).
import { spawn } from 'node:child_process'

const READY_TIMEOUT_MS = 15_000
const FILL_TIMEOUT_MS = 5_000

const titleSegment = (s) =>
  s
    .split(/[-_]/)
    .filter(Boolean)
    .map((p) => (p[0] ? p[0].toUpperCase() + p.slice(1) : ''))
    .join(' ')

/** ADR-0140: mirrors Orca's nativeChatSkill pill label transform (e.g. `/workflow-gate` -> `Workflow Gate`). */
export function skillPillLabel(call) {
  const body = String(call ?? '').replace(/^[$/](?:skill:)?/, '')
  const colon = body.indexOf(':')
  return colon > 0
    ? `${titleSegment(body.slice(colon + 1))} (${titleSegment(body.slice(0, colon))})`
    : titleSegment(body)
}

const sanitizeField = (v) => String(v ?? '').replace(/[\t\r\n\0]/g, '')

// WHY: compiled once per worker lifetime via PowerShell Add-Type so each click runs native UIA + SendInput in ~60-150 ms.
const CS_SOURCE = `
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Automation.Text;

public static class SidebyWinFill {
  [StructLayout(LayoutKind.Sequential)]
  private struct INPUT {
    public uint type;
    public InputUnion U;
  }
  [StructLayout(LayoutKind.Explicit)]
  private struct InputUnion {
    [FieldOffset(0)] public KEYBDINPUT ki;
    [FieldOffset(0)] public MOUSEINPUT mi;
  }
  [StructLayout(LayoutKind.Sequential)]
  private struct MOUSEINPUT {
    public int dx, dy;
    public uint mouseData, dwFlags, time;
    public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Sequential)]
  private struct KEYBDINPUT {
    public ushort wVk, wScan;
    public uint dwFlags, time;
    public IntPtr dwExtraInfo;
  }

  private delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);
  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc proc, IntPtr lParam);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
  [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr hwnd, int index);
  [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] private static extern uint SendInput(uint count, INPUT[] inputs, int size);

  private const uint GW_OWNER = 4;
  private const int GWL_EXSTYLE = -20;
  private const int WS_EX_TOOLWINDOW = 0x00000080;
  private const uint INPUT_KEYBOARD = 1;
  private const uint KEYEVENTF_KEYUP = 0x0002;
  private const uint KEYEVENTF_UNICODE = 0x0004;
  private const ushort VK_TAB = 0x09;
  private const ushort VK_ESCAPE = 0x1B;
  private const ushort VK_UP = 0x26;
  private const ushort VK_DOWN = 0x28;

  private static List<IntPtr> TopWindowsOfPid(uint targetPid) {
    var list = new List<IntPtr>();
    EnumWindows((h, l) => {
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      if (pid != targetPid) return true;
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      if (GetWindow(h, GW_OWNER) != IntPtr.Zero) return true;
      if ((GetWindowLong(h, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0) return true;
      list.Add(h);
      return true;
    }, IntPtr.Zero);
    return list;
  }

  private static bool SendUnicodeText(string text) {
    if (string.IsNullOrEmpty(text)) return true;
    var arr = new INPUT[text.Length * 2];
    for (int i = 0; i < text.Length; i++) {
      arr[i * 2] = new INPUT {
        type = INPUT_KEYBOARD,
        U = new InputUnion { ki = new KEYBDINPUT { wScan = text[i], dwFlags = KEYEVENTF_UNICODE } }
      };
      arr[i * 2 + 1] = new INPUT {
        type = INPUT_KEYBOARD,
        U = new InputUnion { ki = new KEYBDINPUT { wScan = text[i], dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP } }
      };
    }
    return SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT))) == (uint)arr.Length;
  }

  private static bool SendVk(ushort vk) {
    var arr = new INPUT[2];
    arr[0] = new INPUT { type = INPUT_KEYBOARD, U = new InputUnion { ki = new KEYBDINPUT { wVk = vk } } };
    arr[1] = new INPUT { type = INPUT_KEYBOARD, U = new InputUnion { ki = new KEYBDINPUT { wVk = vk, dwFlags = KEYEVENTF_KEYUP } } };
    return SendInput(2, arr, Marshal.SizeOf(typeof(INPUT))) == 2;
  }

  private static int CountIgnoreCase(string text, string needle) {
    if (string.IsNullOrEmpty(text) || string.IsNullOrEmpty(needle)) return 0;
    int count = 0;
    int idx = 0;
    while ((idx = text.IndexOf(needle, idx, StringComparison.OrdinalIgnoreCase)) >= 0) {
      count++;
      idx += needle.Length;
    }
    return count;
  }

  private static bool ContainsWholeToken(string text, string token) {
    if (string.IsNullOrEmpty(text) || string.IsNullOrEmpty(token)) return false;
    int idx = 0;
    while ((idx = text.IndexOf(token, idx, StringComparison.OrdinalIgnoreCase)) >= 0) {
      bool leftOk = idx == 0 || char.IsWhiteSpace(text[idx - 1]);
      int end = idx + token.Length;
      bool rightOk = end == text.Length || char.IsWhiteSpace(text[end]);
      if (leftOk && rightOk) return true;
      idx += 1;
    }
    return false;
  }

  private static string StripPrefix(string call) {
    if (call.StartsWith("/skill:", StringComparison.OrdinalIgnoreCase)) return call.Substring(7);
    if (call.StartsWith("/") || call.StartsWith("$")) return call.Substring(1);
    return call;
  }

  private static AutomationElement FindPickerInTail(TreeWalker w, AutomationElement parent) {
    if (parent == null) return null;
    try {
      var child = w.GetLastChild(parent);
      for (int i = 0; i < 8 && child != null; i++) {
        var aid = child.Current.AutomationId ?? "";
        if (aid.StartsWith("native-chat-picker-", StringComparison.Ordinal)) return child;
        child = w.GetPreviousSibling(child);
      }
    } catch {}
    return null;
  }

  private static AutomationElement FindPicker(
    AutomationElement portalHost,
    AutomationElement mainDoc,
    bool allowDeep
  ) {
    var w = TreeWalker.ControlViewWalker;
    if (portalHost != null && portalHost != mainDoc) {
      var inPortal = FindPickerInTail(w, portalHost);
      if (inPortal != null) return inPortal;
    }
    if (mainDoc == null) return null;
    var direct = FindPickerInTail(w, mainDoc);
    if (direct != null) return direct;
    try {
      var tail = w.GetLastChild(mainDoc);
      for (int i = 0; i < 3 && tail != null; i++) {
        var nested = FindPickerInTail(w, tail);
        if (nested != null) return nested;
        tail = w.GetPreviousSibling(tail);
      }
    } catch {}
    if (!allowDeep) return null;
    try {
      var cr = new CacheRequest();
      cr.Add(AutomationElement.AutomationIdProperty);
      using (cr.Activate()) {
        var lists = mainDoc.FindAll(
          TreeScope.Descendants,
          new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.List)
        );
        for (int i = lists.Count - 1; i >= 0; i--) {
          var aid = lists[i].Cached.AutomationId ?? "";
          if (aid.StartsWith("native-chat-picker-", StringComparison.Ordinal)) return lists[i];
        }
      }
    } catch {}
    return null;
  }

  private static bool EndsWithEllipsis(string s) {
    if (string.IsNullOrEmpty(s)) return false;
    string t = s.Trim();
    return t.Length > 0 && (t.EndsWith("...", StringComparison.Ordinal) || t[t.Length - 1] == (char)0x2026);
  }

  private static bool IsPickerLoadingNode(TreeWalker w, AutomationElement node, int depth, ref int budget) {
    if (node == null || depth > 5 || budget <= 0) return false;
    int hops = 0;
    var child = w.GetLastChild(node);
    while (child != null && hops < 64 && budget > 0) {
      hops++;
      var aid = child.Current.AutomationId ?? "";
      if (
        child.Current.ControlType != ControlType.ListItem &&
        aid.IndexOf("-option-", StringComparison.Ordinal) < 0
      ) {
        budget--;
        if (EndsWithEllipsis(child.Current.Name)) return true;
        if (depth < 5 && IsPickerLoadingNode(w, child, depth + 1, ref budget)) return true;
      }
      child = w.GetPreviousSibling(child);
    }
    return false;
  }

  private static bool IsPickerLoading(AutomationElement picker) {
    if (picker == null) return false;
    try {
      int budget = 32;
      return IsPickerLoadingNode(TreeWalker.ControlViewWalker, picker, 1, ref budget);
    } catch {}
    return false;
  }

  private static bool IsComposerOrPickerFocused(AutomationElement edit) {
    if (edit == null) return false;
    try { if (edit.Current.HasKeyboardFocus) return true; } catch {}
    try {
      var foc = AutomationElement.FocusedElement;
      if (foc == null) return false;
      var w = TreeWalker.ControlViewWalker;
      var cur = foc;
      for (int d = 0; d < 6 && cur != null; d++) {
        if (Automation.Compare(cur, edit)) return true;
        var aid = cur.Current.AutomationId ?? "";
        if (aid.StartsWith("native-chat-picker-", StringComparison.Ordinal)) return true;
        cur = w.GetParent(cur);
      }
    } catch {}
    return false;
  }

  private static bool EnsureComposerFocus(AutomationElement edit, IntPtr hwnd, int maxChecks) {
    if (GetForegroundWindow() != hwnd) return false;
    if (IsComposerOrPickerFocused(edit)) return true;
    try { edit.SetFocus(); } catch { return false; }
    for (int i = 0; i < maxChecks; i++) {
      if (IsComposerOrPickerFocused(edit)) return GetForegroundWindow() == hwnd;
      Thread.Sleep(2);
    }
    return false;
  }

  private static int CountGroupChildren(AutomationElement edit) {
    int groups = 0;
    try {
      var w = TreeWalker.ControlViewWalker;
      var kid = w.GetFirstChild(edit);
      while (kid != null) {
        if (kid.Current.ControlType == ControlType.Group) groups++;
        kid = w.GetNextSibling(kid);
      }
    } catch {}
    return groups;
  }

  private struct OptionInfo {
    public string Name;
    public bool Enabled;
    public bool Selected;
  }

  private static List<OptionInfo> ReadOptions(AutomationElement picker) {
    var result = new List<OptionInfo>();
    if (picker == null) return result;
    try {
      var cr = new CacheRequest();
      cr.Add(AutomationElement.NameProperty);
      cr.Add(AutomationElement.IsEnabledProperty);
      cr.Add(SelectionItemPattern.Pattern);
      cr.Add(SelectionItemPattern.IsSelectedProperty);
      using (cr.Activate()) {
        var items = picker.FindAll(
          TreeScope.Descendants,
          new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ListItem)
        );
        foreach (AutomationElement item in items) {
          bool selected = false;
          try {
            object pat;
            if (item.TryGetCachedPattern(SelectionItemPattern.Pattern, out pat)) {
              selected = ((SelectionItemPattern)pat).Cached.IsSelected;
            }
          } catch {}
          result.Add(new OptionInfo {
            Name = item.Cached.Name ?? "",
            Enabled = item.Cached.IsEnabled,
            Selected = selected
          });
        }
      }
    } catch {}
    return result;
  }

  private static int MatchOptionIndex(List<OptionInfo> options, string call, string bare) {
    int primary = -1;
    int secondary = -1;
    string altSlash = "/" + bare;
    string altDollar = "$" + bare;
    string altSkill = "/skill:" + bare;
    for (int i = 0; i < options.Count; i++) {
      if (!options[i].Enabled) continue;
      string name = options[i].Name;
      if (ContainsWholeToken(name, call)) primary = i;
      else if (
        ContainsWholeToken(name, altSlash) ||
        ContainsWholeToken(name, altDollar) ||
        ContainsWholeToken(name, altSkill)
      ) {
        secondary = i;
      }
    }
    return primary >= 0 ? primary : secondary;
  }

  private static string ReadValue(ValuePattern vp) {
    try { return vp.Current.Value ?? ""; } catch { return ""; }
  }

  private static string ComputeGap(AutomationElement edit, bool draft, string trimmedBefore) {
    if (!draft) return "";
    try {
      object pat;
      if (edit.TryGetCurrentPattern(TextPattern.Pattern, out pat)) {
        var sel = ((TextPattern)pat).GetSelection();
        if (sel != null && sel.Length > 0) {
          var probe = sel[0].Clone();
          probe.MoveEndpointByRange(TextPatternRangeEndpoint.End, probe, TextPatternRangeEndpoint.Start);
          int moved = probe.MoveEndpointByUnit(TextPatternRangeEndpoint.Start, TextUnit.Character, -1);
          if (moved == 0) return "";
          string ch = probe.GetText(1) ?? "";
          if (ch.Length > 0 && char.IsWhiteSpace(ch[0])) return "";
          return " ";
        }
      }
    } catch {}
    if (trimmedBefore.Length > 0 && char.IsWhiteSpace(trimmedBefore[trimmedBefore.Length - 1])) return "";
    return " ";
  }

  private static string Json(bool ok, bool verified, bool formatted, bool clear, bool unchanged, string code, long ms) {
    return string.Format(
      "{{\\"ok\\":{0},\\"verified\\":{1},\\"formatted\\":{2},\\"clear\\":{3},\\"unchanged\\":{4},\\"code\\":\\"{5}\\",\\"ms\\":{6}}}",
      ok ? "true" : "false",
      verified ? "true" : "false",
      formatted ? "true" : "false",
      clear ? "true" : "false",
      unchanged ? "true" : "false",
      code,
      ms
    );
  }

  public static string Fill(uint pid, string call, string pillLabel) {
    var sw = Stopwatch.StartNew();
    if (string.IsNullOrEmpty(call)) return Json(false, false, false, true, true, "empty_call", sw.ElapsedMilliseconds);

    var wins = TopWindowsOfPid(pid);
    if (wins.Count != 1) return Json(false, false, false, true, true, "window_count", sw.ElapsedMilliseconds);
    var hwnd = wins[0];
    if (GetForegroundWindow() != hwnd) return Json(false, false, false, true, true, "not_focused", sw.ElapsedMilliseconds);

    AutomationElement root;
    try { root = AutomationElement.FromHandle(hwnd); } catch {
      return Json(false, false, false, true, true, "no_root", sw.ElapsedMilliseconds);
    }

    var walker = TreeWalker.ControlViewWalker;
    AutomationElement edit = null;
    AutomationElement mainDoc = null;
    AutomationElement portalHost = null;
    string placeholder = "";
    int count = 0;

    try {
      var cr = new CacheRequest();
      cr.Add(AutomationElement.ControlTypeProperty);
      cr.Add(AutomationElement.IsEnabledProperty);
      cr.Add(AutomationElement.IsOffscreenProperty);
      cr.Add(AutomationElement.NameProperty);
      using (cr.Activate()) {
        var edits = root.FindAll(
          TreeScope.Descendants,
          new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit)
        );
        foreach (AutomationElement e in edits) {
          if (!e.Cached.IsEnabled || e.Cached.IsOffscreen) continue;
          var p = walker.GetParent(e);
          bool inPlugin = false;
          AutomationElement doc = null;
          AutomationElement appearance = null;
          AutomationElement grandParent = null;
          int depth = 0;
          while (p != null && p != root) {
            depth++;
            if (depth == 2) grandParent = p;
            if (p.Current.ControlType == ControlType.Document) {
              doc = p;
              try {
                object dvp;
                if (p.TryGetCurrentPattern(ValuePattern.Pattern, out dvp)) {
                  var url = ((ValuePattern)dvp).Current.Value ?? "";
                  if (url.IndexOf("orca-plugin-frame://", StringComparison.OrdinalIgnoreCase) >= 0) inPlugin = true;
                }
              } catch {}
              break;
            }
            if (appearance == null) {
              try {
                var cls = p.Current.ClassName ?? "";
                if (cls.IndexOf("native-chat-appearance", StringComparison.Ordinal) >= 0) appearance = p;
              } catch {}
            }
            p = walker.GetParent(p);
          }
          if (inPlugin) continue;
          if (walker.GetFirstChild(e) == null) continue;
          count++;
          edit = e;
          mainDoc = doc ?? root;
          portalHost = appearance ?? (grandParent != null && grandParent != doc ? grandParent : null);
          placeholder = e.Cached.Name ?? "";
        }
      }
    } catch {
      return Json(false, false, false, true, true, "find_error", sw.ElapsedMilliseconds);
    }

    if (count != 1 || edit == null) return Json(false, false, false, true, true, "no_input", sw.ElapsedMilliseconds);

    object vpObj;
    if (!edit.TryGetCurrentPattern(ValuePattern.Pattern, out vpObj)) {
      return Json(false, false, false, true, true, "no_value", sw.ElapsedMilliseconds);
    }
    var vpEdit = (ValuePattern)vpObj;

    string beforeVal = ReadValue(vpEdit);
    string trimmedBefore = beforeVal.TrimEnd((char)13, (char)10);
    int beforePillGroups = 0;
    bool allKidsHintOrEmpty = true;
    try {
      var kid = walker.GetFirstChild(edit);
      while (kid != null) {
        if (kid.Current.ControlType == ControlType.Group) {
          beforePillGroups++;
        } else {
          var kn = (kid.Current.Name ?? "").Trim();
          if (kn.Length > 0 && kn != placeholder) allKidsHintOrEmpty = false;
        }
        kid = walker.GetNextSibling(kid);
      }
    } catch {}
    bool draft = beforePillGroups > 0 || !allKidsHintOrEmpty || (trimmedBefore.Length > 0 && trimmedBefore != placeholder);

    int beforeTokenCount = draft ? CountIgnoreCase(beforeVal, call) : 0;
    int beforePillCount = (draft && !string.IsNullOrEmpty(pillLabel)) ? CountIgnoreCase(beforeVal, pillLabel) : 0;

    if (GetForegroundWindow() != hwnd) return Json(false, false, false, true, true, "not_focused", sw.ElapsedMilliseconds);
    try { edit.SetFocus(); } catch {
      return Json(false, false, false, true, true, "focus_error", sw.ElapsedMilliseconds);
    }
    bool focused = false;
    for (int i = 0; i < 20; i++) {
      if (IsComposerOrPickerFocused(edit)) { focused = true; break; }
      Thread.Sleep(2);
    }
    if (!focused || GetForegroundWindow() != hwnd) {
      return Json(false, false, false, true, true, "focus_lost", sw.ElapsedMilliseconds);
    }

    string gap = ComputeGap(edit, draft, trimmedBefore);
    if (!SendUnicodeText(gap + call)) {
      return Json(false, false, false, true, true, "send_blocked", sw.ElapsedMilliseconds);
    }

    string bare = StripPrefix(call);
    bool confirmed = false;
    bool pickerSeen = false;
    bool dismissed = false;
    long firstNonEmptyAt = -1;
    long firstEmptyAt = -1;
    var waitSw = Stopwatch.StartNew();

    int pollCount = 0;
    while (waitSw.ElapsedMilliseconds < 2500) {
      if (GetForegroundWindow() != hwnd) break;
      var picker = FindPicker(portalHost, mainDoc, pickerSeen || (pollCount % 3) == 0);
      pollCount++;
      if (picker == null) {
        if (!pickerSeen && waitSw.ElapsedMilliseconds >= 350) break;
        if (pickerSeen) break;
        Thread.Sleep(5);
        continue;
      }
      pickerSeen = true;
      var options = ReadOptions(picker);
      if (options.Count == 0) {
        if (IsPickerLoading(picker)) {
          firstEmptyAt = -1;
        } else {
          if (firstEmptyAt < 0) firstEmptyAt = waitSw.ElapsedMilliseconds;
          if (waitSw.ElapsedMilliseconds - firstEmptyAt >= 180) break;
        }
        Thread.Sleep(10);
        continue;
      }
      firstEmptyAt = -1;
      int matchIdx = MatchOptionIndex(options, call, bare);
      if (matchIdx >= 0) {
        int selIdx = -1;
        for (int i = 0; i < options.Count; i++) {
          if (options[i].Selected) { selIdx = i; break; }
        }
        if (selIdx < 0) selIdx = 0;
        int guard = 0;
        while (selIdx != matchIdx && guard < 12 && EnsureComposerFocus(edit, hwnd, 10)) {
          ushort vk = selIdx < matchIdx ? VK_DOWN : VK_UP;
          SendVk(vk);
          Thread.Sleep(6);
          var refreshed = ReadOptions(picker);
          if (refreshed.Count == 0) break;
          matchIdx = MatchOptionIndex(refreshed, call, bare);
          if (matchIdx < 0) break;
          selIdx = -1;
          for (int i = 0; i < refreshed.Count; i++) {
            if (refreshed[i].Selected) { selIdx = i; break; }
          }
          if (selIdx < 0) break;
          guard++;
        }
        if (matchIdx >= 0 && selIdx == matchIdx && EnsureComposerFocus(edit, hwnd, 10)) {
          SendVk(VK_TAB);
          confirmed = true;
        }
        break;
      }
      bool stillLoading = IsPickerLoading(picker);
      bool tokenReady = CountIgnoreCase(ReadValue(vpEdit), call) > beforeTokenCount;
      if (stillLoading || (!tokenReady && waitSw.ElapsedMilliseconds < 400)) {
        firstNonEmptyAt = -1;
        Thread.Sleep(10);
        continue;
      }
      if (firstNonEmptyAt < 0) firstNonEmptyAt = waitSw.ElapsedMilliseconds;
      if (waitSw.ElapsedMilliseconds - firstNonEmptyAt >= 150) {
        if (FindPicker(portalHost, mainDoc, true) != null && EnsureComposerFocus(edit, hwnd, 10)) {
          SendVk(VK_ESCAPE);
          dismissed = true;
        }
        break;
      }
      Thread.Sleep(8);
    }

    if (confirmed) {
      var pillSw = Stopwatch.StartNew();
      while (pillSw.ElapsedMilliseconds < 220) {
        Thread.Sleep(5);
        if (CountGroupChildren(edit) > beforePillGroups) break;
        if (
          FindPicker(portalHost, mainDoc, true) == null &&
          pillSw.ElapsedMilliseconds >= 30 &&
          (!string.IsNullOrEmpty(pillLabel) ? CountIgnoreCase(ReadValue(vpEdit), pillLabel) > beforePillCount : pillSw.ElapsedMilliseconds >= 80)
        ) break;
      }
    } else if (GetForegroundWindow() == hwnd) {
      bool pickerOpen = pickerSeen && !dismissed && FindPicker(portalHost, mainDoc, true) != null;
      if (pickerOpen && EnsureComposerFocus(edit, hwnd, 10)) {
        SendVk(VK_ESCAPE);
        dismissed = true;
      }
      if (dismissed) Thread.Sleep(8);
      string cur = ReadValue(vpEdit);
      if (
        !call.StartsWith("$", StringComparison.Ordinal) &&
        CountIgnoreCase(cur, call) > beforeTokenCount &&
        GetForegroundWindow() == hwnd &&
        IsComposerOrPickerFocused(edit)
      ) {
        SendUnicodeText(" ");
        Thread.Sleep(8);
      }
    }

    string afterVal = ReadValue(vpEdit);
    int afterPillGroups = CountGroupChildren(edit);
    int afterTokenCount = CountIgnoreCase(afterVal, call);
    int afterPillCount = !string.IsNullOrEmpty(pillLabel) ? CountIgnoreCase(afterVal, pillLabel) : 0;
    bool formatted = afterPillGroups > beforePillGroups || (confirmed && afterPillCount > beforePillCount && afterTokenCount <= beforeTokenCount);
    bool verified = formatted || afterTokenCount > beforeTokenCount;
    bool unchanged = afterVal == beforeVal;
    return Json(verified, verified, formatted, false, unchanged, verified ? "ok" : "unverified", sw.ElapsedMilliseconds);
  }

  public static void Loop() {
    Console.Out.WriteLine("{\\"ready\\":true}");
    Console.Out.Flush();
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      if (line.Length == 0) continue;
      string[] parts = line.Split((char)9);
      uint pid;
      if (parts.Length < 2 || !uint.TryParse(parts[0], out pid)) {
        Console.Out.WriteLine(Json(false, false, false, true, true, "bad_request", 0));
        Console.Out.Flush();
        continue;
      }
      string call = parts[1];
      string pillLabel = parts.Length >= 3 ? parts[2] : "";
      try {
        Console.Out.WriteLine(Fill(pid, call, pillLabel));
      } catch {
        Console.Out.WriteLine(Json(false, false, false, false, false, "exception", 0));
      }
      Console.Out.Flush();
    }
  }
}
`

const BOOTSTRAP_PS = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  '[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)',
  '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
  'Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes',
  '$src = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine()))',
  'Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes -TypeDefinition $src',
  '[SidebyWinFill]::Loop()',
].join('\n')

const BOOTSTRAP_B64 = Buffer.from(BOOTSTRAP_PS, 'utf16le').toString('base64')
const CS_B64 = Buffer.from(CS_SOURCE, 'utf8').toString('base64')

/** ADR-0140: persistent compiled Windows UIA filler, pre-warmed on Skills tab open and disposed on `deactivate()`. */
export function createWinFillHelper({ spawn: spawnFn = spawn, platform = process.platform } = {}) {
  let child = null
  let readyPromise = null
  let ready = false
  let disposed = false
  let pending = null
  let queue = Promise.resolve()
  let buf = ''

  function tearDown(reason) {
    const p = pending
    pending = null
    if (p) {
      clearTimeout(p.timer)
      p.resolve({
        ok: false,
        verified: false,
        formatted: false,
        clear: p.clearOnExit,
        unchanged: false,
        code: reason,
        ms: 0,
      })
    }
    const c = child
    child = null
    ready = false
    readyPromise = null
    buf = ''
    if (c) {
      try {
        c.stdin?.end()
      } catch {}
      try {
        c.kill()
      } catch {}
    }
  }

  function handleLine(raw) {
    const line = raw.trim()
    if (!line) return
    let parsed
    try {
      parsed = JSON.parse(line)
    } catch {
      return
    }
    if (parsed.ready === true && !ready) {
      ready = true
      const p = pending
      if (p?.kind === 'ready') {
        pending = null
        clearTimeout(p.timer)
        p.resolve(true)
      }
      return
    }
    const p = pending
    if (p?.kind === 'fill') {
      pending = null
      clearTimeout(p.timer)
      p.resolve(parsed)
    }
  }

  function ensureStarted() {
    if (disposed || platform !== 'win32') return Promise.resolve(false)
    if (ready && child) return Promise.resolve(true)
    if (readyPromise) return readyPromise
    readyPromise = new Promise((resolve) => {
      let proc
      try {
        proc = spawnFn(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-WindowStyle',
            'Hidden',
            '-ExecutionPolicy',
            'Bypass',
            '-EncodedCommand',
            BOOTSTRAP_B64,
          ],
          { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
        )
      } catch {
        readyPromise = null
        resolve(false)
        return
      }
      child = proc
      proc.unref?.()
      const timer = setTimeout(() => {
        if (!ready) {
          tearDown('ready_timeout')
          resolve(false)
        }
      }, READY_TIMEOUT_MS)
      timer.unref?.()
      pending = { kind: 'ready', timer, clearOnExit: true, resolve }

      proc.stdout?.on('data', (chunk) => {
        buf += chunk.toString('utf8')
        let nl = buf.indexOf('\n')
        while (nl >= 0) {
          const line = buf.slice(0, nl)
          buf = buf.slice(nl + 1)
          handleLine(line)
          nl = buf.indexOf('\n')
        }
      })
      const onGone = () => {
        const wasReady = ready
        if (child === proc) tearDown('helper_exited')
        if (!wasReady) resolve(false)
      }
      proc.once('error', onGone)
      proc.once('exit', onGone)
      try {
        proc.stdin?.write(`${CS_B64}\n`)
      } catch {
        onGone()
      }
    })
    return readyPromise
  }

  function runFill({ pid, call, pillLabel, timeoutMs = FILL_TIMEOUT_MS }) {
    if (disposed || platform !== 'win32') {
      return Promise.resolve({
        ok: false,
        verified: false,
        formatted: false,
        clear: true,
        unchanged: true,
        code: 'unsupported',
        ms: 0,
      })
    }
    const task = queue.then(async () => {
      if (!(await ensureStarted()) || !child || disposed) {
        return {
          ok: false,
          verified: false,
          formatted: false,
          clear: true,
          unchanged: true,
          code: 'unavailable',
          ms: 0,
        }
      }
      const proc = child
      const line = `${Number(pid) || 0}\t${sanitizeField(call)}\t${sanitizeField(pillLabel || skillPillLabel(call))}\n`
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (child === proc) tearDown('fill_timeout')
          resolve({
            ok: false,
            verified: false,
            formatted: false,
            clear: false,
            unchanged: false,
            code: 'timeout',
            ms: timeoutMs,
          })
        }, timeoutMs)
        timer.unref?.()
        pending = { kind: 'fill', timer, clearOnExit: false, resolve }
        try {
          proc.stdin?.write(line)
        } catch {
          if (child === proc) tearDown('write_failed')
          resolve({
            ok: false,
            verified: false,
            formatted: false,
            clear: true,
            unchanged: true,
            code: 'write_failed',
            ms: 0,
          })
        }
      })
    })
    queue = task.catch(() => {})
    return task
  }

  return {
    warm: () => ensureStarted(),
    fill: runFill,
    dispose: () => {
      disposed = true
      tearDown('disposed')
    },
  }
}
