// Generated from the shared UI component library (commit 219b593b3640). Do not edit by hand: run its
// add script again with --inline to update. Components: base, dropdown-menu.

/** Theme-agnostic non-color base tokens (typography, spacing, radius, motion), ready for a `:root` rule body. */
export const UI_SHARED_TOKENS = `--font-sans: -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Helvetica Neue", sans-serif; --font-mono: "IBM Plex Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; --text-xs: 11px; --text-sm: 12px; --text-base: 13px; --text-md: 14px; --text-lg: 16px; --text-xl: 20px; --text-2xl: 24px; --text-display: 28px; --text-hero: 32px; --font-weight-regular: 400; --font-weight-medium: 500; --font-weight-semibold: 600; --leading-tight: 1.2; --leading-snug: 1.35; --leading-normal: 1.5; --leading-relaxed: 1.65; --tracking-display: -0.025em; --tracking-heading: -0.02em; --tracking-normal: 0; --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-5: 20px; --space-6: 24px; --space-8: 32px; --space-10: 40px; --space-12: 48px; --radius-sm: 4px; --radius-md: 6px; --radius-lg: 8px; --radius-xl: 12px; --radius-2xl: 16px; --radius-panel: 20px; --radius-dock: 24px; --radius-pill: 9999px; --duration-fast: 120ms; --duration-exit: 150ms; --duration-base: 160ms; --duration-enter: 200ms; --duration-slow: 240ms; --ease-out: cubic-bezier(0.22, 1, 0.36, 1); --ease-in: cubic-bezier(0.4, 0, 1, 1);`

/** Role declarations of the teal theme in light mode, such as `--primary: #007D79;`, ready for a rule body. */
export const UI_TOKENS_LIGHT = `--font-sans: -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Helvetica Neue", sans-serif; --font-mono: "IBM Plex Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; --text-xs: 11px; --text-sm: 12px; --text-base: 13px; --text-md: 14px; --text-lg: 16px; --text-xl: 20px; --text-2xl: 24px; --text-display: 28px; --text-hero: 32px; --font-weight-regular: 400; --font-weight-medium: 500; --font-weight-semibold: 600; --leading-tight: 1.2; --leading-snug: 1.35; --leading-normal: 1.5; --leading-relaxed: 1.65; --tracking-display: -0.025em; --tracking-heading: -0.02em; --tracking-normal: 0; --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-5: 20px; --space-6: 24px; --space-8: 32px; --space-10: 40px; --space-12: 48px; --radius-sm: 4px; --radius-md: 6px; --radius-lg: 8px; --radius-xl: 12px; --radius-2xl: 16px; --radius-panel: 20px; --radius-dock: 24px; --radius-pill: 9999px; --duration-fast: 120ms; --duration-exit: 150ms; --duration-base: 160ms; --duration-enter: 200ms; --duration-slow: 240ms; --ease-out: cubic-bezier(0.22, 1, 0.36, 1); --ease-in: cubic-bezier(0.4, 0, 1, 1); --background: #F9F9FB; --foreground: #1C2024; --sidebar: #F9F9FB; --card: #FCFCFD; --card-foreground: #1C2024; --popover: #FCFCFD; --popover-foreground: #1C2024; --muted: #F0F0F3; --muted-foreground: #60646C; --subtle-foreground: #8B8D98; --border: #E0E1E6; --border-strong: #CDCED6; --overlay-border: transparent; --input: #D9D9E0; --hover: #F9F9FB; --active: #F0F0F3; --primary: #007D79; --primary-foreground: #FFFFFF; --primary-hover: #006B68; --primary-active: #005A57; --secondary: #F0F0F3; --secondary-foreground: #1C2024; --secondary-hover: #E8E8EC; --secondary-active: #E0E1E6; --accent: color-mix(in srgb, #2BA5A0 12%, #FCFCFD); --accent-foreground: #04706D; --accent-hover: color-mix(in srgb, #2BA5A0 18%, #FCFCFD); --accent-active: color-mix(in srgb, #2BA5A0 23%, #FCFCFD); --selected: color-mix(in srgb, #2BA5A0 12%, #FCFCFD); --nav-active: color-mix(in srgb, #2BA5A0 15%, transparent); --nav-active-foreground: #04706D; --nav-hover: color-mix(in srgb, #1C2024 6%, transparent); --nav-pressed: color-mix(in srgb, #1C2024 10%, transparent); --link: #04706D; --ring: #37A29D; --ring-halo: color-mix(in srgb, #37A29D 28%, transparent); --page-tint: linear-gradient(180deg, color-mix(in srgb, #2BA5A0 7%, #F9F9FB) 0%, #F9F9FB 200px); --track: #E8E8EC; --success: #27A644; --warning: #D48806; --danger: #EB5757; --info: #4EA7FC; --success-soft: color-mix(in srgb, #27A644 16%, transparent); --warning-soft: color-mix(in srgb, #D48806 18%, transparent); --danger-soft: color-mix(in srgb, #EB5757 16%, transparent); --danger-soft-hover: color-mix(in srgb, #EB5757 24%, transparent); --danger-halo: color-mix(in srgb, #EB5757 22%, transparent); --info-soft: color-mix(in srgb, #4EA7FC 16%, transparent); --success-text: #193B2D; --warning-text: #944600; --danger-text: #641723; --info-text: #113264; --danger-solid: #CE2C31; --danger-solid-foreground: #FFFFFF; --danger-solid-hover: #B82328; --danger-solid-active: #A01C20; --disabled: #F0F0F3; --disabled-foreground: #8B8D98; --chart-1: #2BA5A0; --chart-2: #0090FF; --chart-3: #30A46C; --chart-4: #0D74CE; --chart-5: #80838D; --tint: #F0FBFA; --tint-border: #A7E4E0; --shadow-accent: none; --plate: #F7F2E8; --plate-border: #D7CCBA; --overlay: color-mix(in srgb, #1C2024 38%, transparent); --shadow-popover: 0 12px 32px -10px color-mix(in srgb, #1C2024 14%, transparent), 0 2px 8px -2px color-mix(in srgb, #1C2024 7%, transparent), 0 0 0 1px color-mix(in srgb, #1C2024 5%, transparent); --glass-bg: color-mix(in srgb, #FCFCFD 82%, transparent); --glass-border: color-mix(in srgb, #1C2024 8%, transparent); --glass-blur: blur(18px) saturate(160%); --glass-shadow: 0 8px 28px -10px color-mix(in srgb, #1C2024 12%, transparent), 0 1px 3px color-mix(in srgb, #1C2024 5%, transparent);`

/** The same roles in dark mode. */
export const UI_TOKENS_DARK = `--font-sans: -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Helvetica Neue", sans-serif; --font-mono: "IBM Plex Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; --text-xs: 11px; --text-sm: 12px; --text-base: 13px; --text-md: 14px; --text-lg: 16px; --text-xl: 20px; --text-2xl: 24px; --text-display: 28px; --text-hero: 32px; --font-weight-regular: 400; --font-weight-medium: 500; --font-weight-semibold: 600; --leading-tight: 1.2; --leading-snug: 1.35; --leading-normal: 1.5; --leading-relaxed: 1.65; --tracking-display: -0.025em; --tracking-heading: -0.02em; --tracking-normal: 0; --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-5: 20px; --space-6: 24px; --space-8: 32px; --space-10: 40px; --space-12: 48px; --radius-sm: 4px; --radius-md: 6px; --radius-lg: 8px; --radius-xl: 12px; --radius-2xl: 16px; --radius-panel: 20px; --radius-dock: 24px; --radius-pill: 9999px; --duration-fast: 120ms; --duration-exit: 150ms; --duration-base: 160ms; --duration-enter: 200ms; --duration-slow: 240ms; --ease-out: cubic-bezier(0.22, 1, 0.36, 1); --ease-in: cubic-bezier(0.4, 0, 1, 1); --background: #111113; --foreground: #EDEEF0; --sidebar: #111113; --card: #212225; --card-foreground: #EDEEF0; --popover: #212225; --popover-foreground: #EDEEF0; --muted: #272A2D; --muted-foreground: #B0B4BA; --subtle-foreground: #696E77; --border: #2E3135; --border-strong: #43484E; --overlay-border: #363A3F; --input: #363A3F; --hover: #272A2D; --active: #2E3135; --primary: #007D79; --primary-foreground: #FFFFFF; --primary-hover: #006B68; --primary-active: #005A57; --secondary: #272A2D; --secondary-foreground: #EDEEF0; --secondary-hover: #2E3135; --secondary-active: #363A3F; --accent: color-mix(in srgb, #34ABA6 20%, #212225); --accent-foreground: #89C7C3; --accent-hover: color-mix(in srgb, #34ABA6 23%, #212225); --accent-active: color-mix(in srgb, #34ABA6 26%, #212225); --selected: color-mix(in srgb, #34ABA6 20%, #212225); --nav-active: color-mix(in srgb, #34ABA6 24%, transparent); --nav-active-foreground: #89C7C3; --nav-hover: color-mix(in srgb, #EDEEF0 6%, transparent); --nav-pressed: color-mix(in srgb, #EDEEF0 10%, transparent); --link: #89C7C3; --ring: #289591; --ring-halo: color-mix(in srgb, #289591 18%, transparent); --page-tint: linear-gradient(180deg, color-mix(in srgb, #34ABA6 12%, #111113) 0%, #111113 220px); --track: #2E3135; --success: #27A644; --warning: #D48806; --danger: #EB5757; --info: #4EA7FC; --success-soft: color-mix(in srgb, #27A644 16%, transparent); --warning-soft: color-mix(in srgb, #D48806 20%, transparent); --danger-soft: color-mix(in srgb, #EB5757 16%, transparent); --danger-soft-hover: color-mix(in srgb, #EB5757 26%, transparent); --danger-halo: color-mix(in srgb, #EB5757 30%, transparent); --info-soft: color-mix(in srgb, #4EA7FC 16%, transparent); --success-text: #3DD68C; --warning-text: #FFCA16; --danger-text: #FF9592; --info-text: #70B8FF; --danger-solid: #CE2C31; --danger-solid-foreground: #FFFFFF; --danger-solid-hover: #B82328; --danger-solid-active: #A01C20; --disabled: #212225; --disabled-foreground: #696E77; --chart-1: #34ABA6; --chart-2: #3B9EFF; --chart-3: #33B074; --chart-4: #70B8FF; --chart-5: #777B84; --tint: #05211F; --tint-border: #015F5C; --shadow-accent: none; --plate: #1A1712; --plate-border: #3B362D; --overlay: color-mix(in srgb, #111113 70%, transparent); --shadow-popover: none; --glass-bg: color-mix(in srgb, #18191B 78%, transparent); --glass-border: color-mix(in srgb, #EDEEF0 10%, transparent); --glass-blur: blur(18px) saturate(160%); --glass-shadow: none;`

/** Theme-agnostic `:root` base tokens followed by the components' rules (`ui-*` classes); colors still come from the roles above. */
export const UI_CSS = `:root { --font-sans: -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Helvetica Neue", sans-serif; --font-mono: "IBM Plex Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; --text-xs: 11px; --text-sm: 12px; --text-base: 13px; --text-md: 14px; --text-lg: 16px; --text-xl: 20px; --text-2xl: 24px; --text-display: 28px; --text-hero: 32px; --font-weight-regular: 400; --font-weight-medium: 500; --font-weight-semibold: 600; --leading-tight: 1.2; --leading-snug: 1.35; --leading-normal: 1.5; --leading-relaxed: 1.65; --tracking-display: -0.025em; --tracking-heading: -0.02em; --tracking-normal: 0; --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-5: 20px; --space-6: 24px; --space-8: 32px; --space-10: 40px; --space-12: 48px; --radius-sm: 4px; --radius-md: 6px; --radius-lg: 8px; --radius-xl: 12px; --radius-2xl: 16px; --radius-panel: 20px; --radius-dock: 24px; --radius-pill: 9999px; --duration-fast: 120ms; --duration-exit: 150ms; --duration-base: 160ms; --duration-enter: 200ms; --duration-slow: 240ms; --ease-out: cubic-bezier(0.22, 1, 0.36, 1); --ease-in: cubic-bezier(0.4, 0, 1, 1); }
.ui-root {
  font-family: var(--font-sans);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
  font-variant-numeric: tabular-nums;
  color: var(--foreground);
  background: var(--background);
  -webkit-font-smoothing: antialiased;
}
.ui-root *, .ui-root *::before, .ui-root *::after { box-sizing: border-box; }
.ui-root :where(input, button, textarea, select) { font: inherit; }
.ui-num { font-variant-numeric: tabular-nums; }
.ui-sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
}
@media (prefers-reduced-motion: reduce) {
  .ui-root :is(button, a, input, select, textarea, [class*="ui-"]) {
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
.ui-menu {
  z-index: 50;
  min-width: 180px;
  max-width: calc(100vw - 16px);
  max-height: min(480px, 70vh, var(--radix-dropdown-menu-content-available-height, 70vh));
  padding: var(--space-1);
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--overlay-border);
  border-radius: var(--radius-xl);
  background: var(--popover);
  color: var(--popover-foreground);
  box-shadow: var(--shadow-popover);
  font-size: var(--text-base);
  outline: none;
}
@supports (position-area: block-end) {
  .ui-menu[popover] { inset: auto; margin: var(--space-1) 0; position-area: block-end span-inline-end; position-try-fallbacks: flip-block, flip-inline; }
}
.ui-menu[popover] {
  opacity: 0;
  transform: scale(0.96) translateY(-4px);
  transition:
    opacity var(--duration-exit) var(--ease-in),
    transform var(--duration-exit) var(--ease-in),
    overlay var(--duration-exit) var(--ease-in) allow-discrete,
    display var(--duration-exit) var(--ease-in) allow-discrete;
}
.ui-menu[popover]:popover-open {
  opacity: 1;
  transform: scale(1) translateY(0);
  transition:
    opacity var(--duration-enter) var(--ease-out),
    transform var(--duration-enter) var(--ease-out),
    overlay var(--duration-enter) var(--ease-out) allow-discrete,
    display var(--duration-enter) var(--ease-out) allow-discrete;
}
@starting-style {
  .ui-menu[popover]:popover-open { opacity: 0; transform: scale(0.96) translateY(-4px); }
}
.ui-menu-label { padding: var(--space-2) var(--space-2) var(--space-1); font-size: var(--text-sm); font-weight: var(--font-weight-medium); color: var(--muted-foreground); }
.ui-menu-separator { height: 1px; margin: var(--space-1) -4px; border: 0; background: var(--border); }
.ui-menu-group { display: block; }
.ui-menu-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  height: 28px;
  padding: 0 var(--space-2);
  border: 0;
  border-radius: var(--radius-lg);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  outline: none;
  transition: background-color var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
}
.ui-menu-item > svg { width: 16px; height: 16px; flex: none; color: var(--muted-foreground); }
.ui-menu-item-inset { padding-left: 28px; }
.ui-menu-indicator { position: absolute; left: var(--space-2); display: inline-flex; width: 14px; height: 14px; color: var(--accent-foreground); }
.ui-menu-indicator > svg { width: 14px; height: 14px; }
.ui-menu-item[aria-checked="false"] .ui-menu-indicator { visibility: hidden; }
.ui-menu-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.ui-menu-meta { flex: none; margin-left: auto; padding-left: var(--space-4); font-size: var(--text-sm); font-variant-numeric: tabular-nums; white-space: nowrap; color: var(--muted-foreground); }
.ui-menu-shortcut { margin-left: auto; font-family: inherit; padding-left: var(--space-4); font-size: var(--text-sm); letter-spacing: 0.04em; color: var(--muted-foreground); }
.ui-menu-item:is(:hover, :focus-visible, [data-highlighted], [data-force="hover"], [data-force="focus"]):not(:disabled, [data-disabled], [aria-disabled="true"]) { background: var(--hover); }
.ui-menu-item:is(:active, [data-force="active"]):not(:disabled, [data-disabled], [aria-disabled="true"]) { background: var(--active); }
.ui-menu-item[role="menuitemradio"]:is([aria-checked="true"], [data-force="checked"]) { background: var(--accent); color: var(--accent-foreground); }
.ui-menu-item[role="menuitemradio"]:is([aria-checked="true"], [data-force="checked"]) .ui-menu-meta { color: var(--accent-foreground); }
.ui-menu-item[role="menuitemradio"][aria-checked="true"]:is(:hover, [data-highlighted]) { background: var(--accent-hover); }
.ui-menu-item[role="menuitemradio"][aria-checked="true"]:active { background: var(--accent-active); }
.ui-menu-item:is(:focus-visible, [data-force="focus"]) { box-shadow: inset 0 0 0 1px var(--ring); }
.ui-menu-item-danger, .ui-menu-item-danger > svg { color: var(--danger-text); }
.ui-menu-item-danger:is(:hover, :focus-visible, [data-highlighted], [data-force="hover"], [data-force="focus"]):not(:disabled, [data-disabled], [aria-disabled="true"]) { background: var(--danger-soft); }
.ui-menu-item-danger:is(:active, [data-force="active"]):not(:disabled, [data-disabled], [aria-disabled="true"]) { background: var(--danger-soft-hover); }
.ui-menu-item-danger:is(:focus-visible, [data-force="focus"]) { box-shadow: inset 0 0 0 1px var(--danger); }
.ui-menu-item:is(:disabled, [data-disabled], [aria-disabled="true"], [data-force="disabled"]) { background: transparent; color: var(--disabled-foreground); cursor: not-allowed; }
.ui-menu-item:is(:disabled, [data-disabled], [aria-disabled="true"], [data-force="disabled"]) :is(svg, .ui-menu-shortcut) { color: var(--disabled-foreground); }
.ui-menu[data-state="open"] { animation: ui-menu-in var(--duration-enter) var(--ease-out) both; }
.ui-menu[data-state="closed"] { animation: ui-menu-out var(--duration-exit) var(--ease-in) forwards; }
@keyframes ui-menu-in { from { opacity: 0; transform: scale(0.96) translateY(-4px); } to { opacity: 1; transform: scale(1) translateY(0); } }
@keyframes ui-menu-out { from { opacity: 1; transform: scale(1) translateY(0); } to { opacity: 0; transform: scale(0.96) translateY(-4px); } }
@media (prefers-reduced-motion: reduce) {
  .ui-menu[popover], .ui-menu[popover]:popover-open, .ui-menu-item { transition: none; transform: none; }
  .ui-menu[data-state] { animation: none; }
}`
