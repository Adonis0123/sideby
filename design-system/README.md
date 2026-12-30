sideby keeps every account of every AI coding tool in one Panel. People glance at it for a second between coding tasks, so state reads first and decoration last.

Values are in `tokens.json`, each with a note on where it is used. This page holds only the rules the values cannot show.

## Content fundamentals

- The name is **sideby**, always lowercase, even at the start of a sentence.
- Write for a beginner. Say what happens and what the user gets, in plain words: "Switch account", "Quota resets in 2 h", not "weighted tokens" or "Host".
- Sentence case for labels and headings. No exclamation marks, no emoji in the UI.
- One clear default action per view. Details go behind a click.
- English and Chinese ship together; keep labels short enough to fit both.
- Never invent testimonials, customer names or usage numbers.

## Color

- Build on Teal · Light unless told otherwise. The themes differ only in their accent.
- Color means state: what is selected, what needs a look, and how much quota is left. Never use color for decoration alone.
- Status text sits on its own soft fill (`warn` on `warn-soft`), and each status also carries a word or a percentage.
- Never set `warn`, `fail`, `warn-bar` or `fail-bar` to the accent's hue; never make `ok-bar` red or amber.
- Text keeps 4.5:1 contrast; only the main button's bold label may sit at 3:1.
- Three looks to avoid: a lifeless gray page with one blue accent; so much color that it glares; half-colored navigation. A tab's icon always takes its label's color.

## Type, shape and layout

- System fonts only; ship no web fonts.
- Numbers are tabular, so they do not shift when they change.
- Use the tokens for sizes, radii, heights and shadows; never a value of your own.
- Every view must also work at phone width.

## States and motion

- Every interactive element shows the `focus` outline.
- Ease in 120 to 200 ms. Stop all motion under `prefers-reduced-motion`.
- Nothing jumps: views open at their final size, and a refresh with the same data redraws nothing.

## Components

- Use the classes in `components/bundle.css`, the Panel's real stylesheet. There is no component library.
- Read a component's guide before using it. Cards, rows, dialogs, tabs and the summary strip have styles but no guide yet.

## Iconography

- The mark keeps its colors whatever the Theme, on a light tile even in dark mode. `assets/Logos/README.md` says which file to use at which size.
- UI icons are inline stroke SVGs in the color of the text beside them.
