# Adam design system

Pitch black, quiet, text first. Hairlines instead of boxes, the page's serif for reading, a
small sans for interface chrome, small capitals for labels, nothing decorative. This file
says where each value lives and which piece does which job. `design.test.mjs` enforces it.

## Files

| File | Holds | Loaded by |
| --- | --- | --- |
| `tokens.css` | every colour, typeface, size, space, radius, line, motion and layer value | page, widget frames |
| `classes.css` | the shared components and the widget classes (`h-*`, `is-*`) | page, widget frames |
| `../canvas/views/canvas.css` | base elements and each surface of the app (bar, canvas, panels, menus, dialogs, settings, search, voice card) | page |
| `../canvas/layout/layout.css` | containers, resize handle, Ctrl outlines and what Ctrl-drag can grab | page |
| `frame.css` | the page a widget frame shows (transparent, interface type) | widget frames |
| `themes/<name>.css` | one theme: token values and role rules (`dark`, `1930s`, `spool`, `plain`) | page and widget frames, the one in effect |
| `theme.mjs` | applies the theme and density in effect and tells widget frames | page |

Order on the page: tokens, classes, canvas, layout, then the theme (a `<style id="theme">`).
In a frame: tokens, classes, frame (`FRAME_STYLES` in `ui/style-classes.cjs` and
`panels.mjs`; the test checks they agree), then the theme.

## Rules

1. A value a token covers is never written as a literal outside `tokens.css`: colours, typefaces,
   font sizes, radii, transition and animation durations, z-index. Geometry that belongs to one
   element (a menu's min-width, the voice card's proportions) stays where it is used.
2. One job, one token: no two values for the same job.
3. One component, one rule. An app element carries the component's role class (`h-button`,
   `h-menu-item`, `h-field` …) and the rule that owns the role selects it. Surface selectors
   in that rule sit inside `:where()`, so they add nothing a theme must outweigh. (The `h-`
   prefix is historical, from the project's earlier name, and is kept.)
4. Workspace config wins. `--text-size`, `--text-leading`, `--text-font`, `--heading-font`,
   `--block-gap`, `--heading-scale` (main.mjs) are defaults in `tokens.css` that the renderer
   overwrites from `workspace.config` (`--text-size` on the page is the book's size scaled to the
   page's width, main.mjs `paintType`). The page's blocks use only these.
5. Text is readable on every surface: anything meant to be read is at least `--faint`
   (≥ 4.5:1 on paper, overlay and well). `--dim` (3.8:1) is for marks that are not read:
   handles, icons at rest, link underlines, placeholders, voice lines that are fading out.
6. Keyboard focus is one ring, `--focus-ring` (1px `--quiet`, offset 1px), on every focusable
   element (`:focus-visible` in `classes.css`). Text fields show focus by their border instead.
   The voice card has no outline: focus brightens and underlines its state line.
7. Modifiers come after components in `classes.css`, so `h-ok`, `h-quiet`, `h-small` … win over
   a component's own colour or size, on the page and in frames.

## Tokens

**Colour, ink:** `--paper` #000 · `--ink` #f4f4f2 · `--ink-strong` #fff (primary hover) ·
`--ink-soft` #d2d2cf · `--quiet` #9c9c99 · `--faint` #82827f · `--dim` #686866.
**Surfaces:** `--sunk` #060606 (embedded page) · `--overlay` #141413 (menus, dialogs, search,
readouts) · `--well` #161615 (inputs, code, cards, filled buttons) · `--selected` #1c1c1b
(current item, focused input) · `--raised` #1f1f1e (hover, chips).
**Lines:** `--hairline` #1d1d1c (`--rule` = 1px solid) · `--line` #262625 (scrollbars,
column outlines) · `--line-strong` #2c2c2b (Ctrl outlines, guides) · `--veil`,
`--veil-faint` (white washes).
**Meaning:** `--ok` · `--warn` · `--bad` · `--danger` (Close hover surface only) · four syntax
colours `--code-*` · `--backdrop` · `--shadow-popover` · `--shadow-dialog`.
**Text colour:** `--hue-<name>` on the page, `--hue-<name>-print` on the export's white page, for
`red` `orange` `green` `blue` `purple` and the muted `grey` (see *Text colour* below).

**Type:** `--serif` (reading, titles), `--sans` = `--ui-font` (interface), `--mono`.
Interface scale on a 15px root: `--size-micro` .6rem · `--size-label` .7 · `--size-small` .76 ·
`--size-ui` .8 · `--size-body` .86 · `--size-text` .92 · `--size-large` 1 · `--size-title` 1.2 ·
`--size-display` 1.6. Leading `--leading-tight` 1.2 · `-snug` 1.3 · `-ui` 1.4 · `-text` 1.5.
Weights 400/500/600/700. Tracking `--tracking-caps` .09em (labels), `--tracking-micro` .2em
(micro capitals), `--tracking-field` .02em.

**Space:** `--space-1…9` = 2, 4, 6, 8, 10, 12, 16, 20, 24 px; `--gutter-base` (window-relative).
**Controls:** `--control-h` 26px · `--icon-button` 30px · `--bar-height` 38px ·
`--strip-height` 44px · `--dot` 6px.
**Radii:** `--radius-xs` 2 · `-s` 4 (controls, inputs, outputs) · `-m` 6 (cards, rows in an
overlay) · `-l` 10 (overlays = item radius + overlay padding) · `-round`.
**Motion:** `--motion-fast` 120ms (hover, focus) · `-enter` 90ms (overlay in) · `-slow` 300ms ·
`-line` 360ms · `-highlight` 950ms · `-pulse` 1.4s · `-breathe` 2.4s · `-spin` 800ms (a busy
button's ring) · `-updated` 1.6s (how long a just-changed value stays marked). Reduced motion stops
all animations.
**Layers:** guides 1 · panel 2 · voice 3 · chrome 4 · drop 5 · drag 6 · ghost 7 · search 15 ·
menu 20 · lift 25 (what is being dragged) · readout 30.

## Text colour

Hue used for something other than state. A run of text can carry one palette name
(the run's `color` field; never a hex value, so a theme restyles it and old books stay valid when
a value changes). `tokens.css` is the only list: each `--hue-<name>` there is one swatch in the
page menu, one name agents may write (`[text]{color=name}`, `canvas/blocks/text-colours.cjs` reads the
file), and one colour in the export, which uses `--hue-<name>-print` on white and in print and the
screen value in its dark scheme. The page paints every name with one rule
(`.block [data-color]`, colour from `--run-color`); the swatches are `.menu-row.swatches`.

Contrast, WCAG 2 ratios at the reading size (16px serif) and smaller:

| Name | Page | on `--paper` | on `--overlay` | Export | on white |
| --- | --- | --- | --- | --- | --- |
| red | #ff7a72 | 8.3 | 7.3 | #b42318 | 6.6 |
| orange | #f5a04a | 10.0 | 8.8 | #a84a05 | 5.8 |
| green | #5cc98a | 10.2 | 8.9 | #08703f | 6.2 |
| blue | #6cabff | 8.9 | 7.8 | #1d5bc6 | 6.2 |
| purple | #b994ff | 8.7 | 7.7 | #6b3fc4 | 6.7 |
| grey | #8e8e8b | 6.4 | 5.6 | #5f5f5c | 6.4 |

All pass AA (4.5:1) for body text; `canvas/blocks/text-colours.test.cjs` fails if one drops below it.
Against `--ink` they sit at 1.9–3.0:1, so a coloured word reads as coloured, not as a weight.

**Keeping state and text colour apart.** State colours (`--ok`, `--warn`, `--bad`) are pale
pastels that appear only in interface chrome: dots, badges, status lines, progress bars, never in
the page's text. Text colours are more saturated and appear only on the page and in exports. So a
hue on the page is always the writer's, and a hue in the chrome is always state. Do not use a
`--hue-*` for state, or a state colour for text.

## Components

| Component | Definition | Used by |
| --- | --- | --- |
| Plain button | `button` | everything not below |
| Quiet text button | `:is(.panel-tools, .panel-actions, .browser-controls, .browser-recording, .model-title) button` | panel tools and footers, browser controls and recording |
| Filled button | `.h-button` + `:is(.run-actions, .decision-actions, .shell-approval, .widget-actions, .settings-actions, .model-actions) button` | panel, widget and settings actions |
| Primary button | `.h-button-primary`, `button.primary`, dialog submit | one per component |
| Small-capital label | `.h-label` + panel titles, settings group headings, dialog h3, menu titles, resize readout | |
| Field label | `dialog label`, `.widget-field`, `.widget legend` | |
| Text field | `.h-input` + dialog and widget inputs, selects, text areas | |
| Status dot | `.h-badge` + `.shell-state`, `.access-state`, `.entry-state`; colour from `--tone` | |
| Menu | `.menu`, `.submenu`, `.menu-title`, `.menu-note` (a quiet line: what a book is, its file), `.menu-row`, `.menu-row.swatches` (colour dots), `.menu-sep` | context menu, book menu, chapter list and a chapter's menu, panel and voice menus |
| Overlay | `dialog`, `.search` (overlay surface, hairline, `--radius-l`, dialog shadow) | |
| Settings | `.settings-head`, `.settings-tabs`, `.settings-group`, `.settings-note`, `.setting-hint`, `.setting-range`, `.setting-check`, `.settings-actions` | every pane |
| Row list | `.rows` > `.row` (`.row-name`, `.row-detail`; `.row-pair` for two columns) | access, memory, secrets, tool and file lists |
| Entry | `.entry` (header h4 + `.entry-state`, lines, actions), `.result` | models, connections, MCP, sharing, libraries |
| Disclosure | `.disclosure` > summary | "Add a …", tool lists, scopes |
| Table | `.h-table` + `.widget-table` | |
| Progress | `.h-progress` + widget progress | |
| Link | `.h-link` + links in blocks | |
| Notice | `.error` (empty hides), `.panel-status`, `#message` | |
| Footer controls | `#book` (the book's title, faint; opens the book menu) · `#chapter` (the chapter showing, with a hairline after it; opens the chapter list) · `#pages ol` page numbers | `chapters.mjs`, `books.mjs` |
| Naming in place | `.naming` on an `.h-input`: the field that takes a name's place in the strip or a menu (Enter keeps, Escape puts it back) | `naming.mjs`: new and renamed chapters and books |
| Drag and drop | `[data-dragging]` (the thing dims where it is; a panel follows the pointer), `[data-drop]` + `--drop-at` (the drop line: across a column or a menu, `data-drop="x"` down the page strip), `[data-drop-target]` (what it would be dropped onto: a page number, the chapter selector, a chapter) | `drag.mjs`, `moves.mjs` |
| Panel chrome | `.panel-head`, `.panel-title`, `.panel-tools` (shown on hover/focus), `.panel-foot` | |
| Scrollbars | one component, `scrollbar.mjs`: a track (`.h-scrollbar`, `role="scrollbar"`) laid over the right edge of each scroll area, of short bars (`.h-scrollbar-segment`, `is-active` for the part in view); click or drag along it to jump, wheel over it, arrows/Page/Home/End when focused; `follow` keeps a live log at its end while the reader is there. `dark` does not display it and keeps the thin native bar (`*` in `classes.css`); a theme that displays it (1930s) gets the segments, the area's native bar is hidden and the area keeps a `--scrollbar-room` gutter (`[data-scrollbar="segmented"]`) | panel bodies, run and process output (plain and terminal emulator), the shell command, browser logs, the expanded voice log, settings, search results, the import list. Menus do not scroll (a scrolling menu would clip its submenus) |
| Page list | `.block[data-kind="listItem"]` with `--level` (0–4) and its branches (`--stem`, `--rail-1…4`, `lists.mjs`): Tab and Shift+Tab while writing; nested Markdown lists in and out | `main.mjs`, `page-blocks.mjs` |
| Page table | `.block[data-kind="table"]` > `table.h-table` > `.cell`; a cell is edited by a double click (Enter, Escape, Tab); rows and columns from the page menu; it stands in a text block among its paragraphs (in books written before format 10, in a block of the page of its own); wider than its block, it scrolls sideways in it | `page-blocks.mjs`, `main.mjs` |
| Capped panel | `.panel[data-capped]`: a widget taller than the room its block has on the page (to the foot, or a pinned widget) is held there and its body scrolls (`capPanel`) | `layout.mjs`, `main.mjs` |
| Drag ghost | `.drag-ghost`: a still copy of what is dragged, following the pointer on `--layer-lift`; frames are boxes, canvases a picture; the real node stays dimmed in place | `drag.mjs` |

`.model-provider`, `.model-state`, `.model-result`, `.model-actions` are aliases of entry,
entry-state, result and settings-actions, used by `models.mjs`.

## Widget classes

What agents see through `widget.classes`: the `@class` comments in `classes.css`, read by
`ui/style-classes.cjs`. Widget specs are checked against the list. `design.test.mjs` fails
if a class is defined without an entry, an entry has no rule, or a purpose is not one
sentence. Every class renders the same on the page and inside an html widget frame.

- **Text roles:** `h-title` `h-heading` `h-label` `h-text`
- **Layout:** `h-stack` `h-stack-tight` `h-stack-loose` `h-row` `h-grid` `h-between` `h-grow`
  `h-left` `h-center` `h-right` `h-pad` `h-pad-s` `h-indent-1…3` `h-divider`
- **Density:** `h-compact` (tightens gaps, padding and table rows inside it)
- **Surfaces:** `h-card` `h-chip` `h-badge`
- **Composites:** `h-stat` + `h-stat-value` · `h-kv` (on a `dl`) · `h-table` · `h-toolbar` · `h-progress`
- **Controls:** `h-button` `h-button-primary` `h-link` `h-input`
- **Navigation:** `h-nav` `h-nav-item`
- **Emphasis (modifiers):** `h-small` `h-mono` `h-truncate` `h-strong` `h-italic` `h-quiet` `h-faint`
- **State (modifiers):** `h-ok` `h-warn` `h-bad` (text, and the dot or bar of `h-badge` /
  `h-progress`), `is-active`, `is-disabled`

Inside a frame the tokens are variables too (`var(--ink)`,
`var(--space-4)` …), for anything the classes do not cover.

## Themes

A theme restyles the whole app, page and widgets, without touching a component. It is one
stylesheet that sets token values and styles role classes and their states, never a surface's
own class. The workspace config names it; switching it changes no element.

### Choosing one

- **`workspace.config.theme`** names the theme, e.g. `"theme": "1930s"` loads `1930s.css`.
  Names are lowercase letters, digits and hyphens. A new book starts in `1930s`
  (`ui/themes.cjs` `DEFAULT`). The sheet of `dark` is empty: it is the look of the base styles.
  - Agents switch it with `workspace.configure { theme }`; `workspace.config` lists the names in
    `themes`. The user switches it in Settings › Canvas › Theme.
  - An unknown name is refused. A stored name whose theme is gone falls back to the default theme, `1930s`.
- **Where themes live:**
  - Built-in themes are the files in `ui/themes/`.
  - A book's own theme is kept in the book, among its kept files under `themes/`. It is offered
    with `theme.save { name, css }`, which checks it against the contract below and keeps it
    apart as *pending* (`themes/pending/`): it is listed but cannot be chosen until the user
    approves it in Settings › Canvas (`theme.approve`; `theme.decline` discards it). The
    user removes a book theme with `theme.remove`. Approving, declining and removing are the
    user's alone. A stylesheet cannot run code or reach the network here, but it restyles the
    whole application, approval buttons and warnings included, which is why the user decides.
    A book theme wins over a built-in of the same name.
  - `theme.list` and `theme.read` serve both (`ui/themes.cjs`).
- **How it is applied:**
  - The renderer (`theme.mjs`) puts the sheet after the app's own and `theme-<name>
    density-<density>` on `<html>`. It re-measures the page.
  - Every widget frame follows the switch live: scripted frames by message, the others by being
    refilled. The host serves a new scripted frame with the theme in effect.
- **`workspace.config.palette`** is one of the theme's palettes, or `""` for its default
  colouring. A palette is another set of token values for the same rules: the sheet holds it as
  a `:root.palette-<name> { … }` block, and `palettesOf` (`ui/themes.cjs`) lists the names it
  finds; `theme.list` gives them by theme. The renderer puts `palette-<name>` on `<html>` (and
  on every widget frame's). A palette the theme lacks is refused; choosing another theme without
  naming a palette goes back to `""`. Settings › Canvas shows a Palette select beside Theme for
  a theme that has palettes.
  - Why in the sheet: the palettes share the rules and the embedded fonts, so a change to a
    rule is made once, and a colouring costs a few hundred bytes rather than a copy of the sheet.
- **`workspace.config.density`** is `regular` or `compact`. It puts `density-compact` on
  `<html>`, which tightens `--space-3…9`, `--control-h` and the `--h-*` density values.
  `h-compact` is the same inside one widget.

### What a theme sheet may hold (checked by `ui/themes.cjs` and `design.test.mjs`)

`lintTheme` in `ui/themes.cjs` checks every theme, a book's own offered through `theme.save`
included: the selectors, that every `url()` is a `data:` URL, and that nothing is imported or
fetched. `design.test.mjs` checks the built-in themes alone, and only it checks that each token set
is one `tokens.css` defines and that literal colours appear only in token values. A book's theme
is not held to those two.

- **Token values** on `:root`, for tokens that `tokens.css` defines. A theme may add only its
  own helpers (`--glass*`, `--glow`, `--branch*`). Literal colours appear only in token values.
- **Rules for role classes:**
  - Selectors may use `h-*`, `is-*`, `theme-*`, `density-*` and `palette-*` classes, element types, states
    (`:hover`, `:focus-visible`, `:active`, `:disabled`, `[aria-*]`, `[open]`) and `:root`.
  - Never a surface class, an id or a `data-` attribute.
- **Embedded files only.** Every `url()` is a `data:` URL: frames load nothing else. A font
  ships inside the sheet.
- **Specificity.** Write rules as `:root .role …`. That outweighs every app rule on a role,
  because those keep their surface selectors in `:where()`.

The page's own blocks (headings, lists, inline code) are surfaces. A theme reaches them only
through these tokens, which are `initial` (the `dark` look) unless a theme sets them:

| Token | What it changes |
| --- | --- |
| `--title-font` | page headings and `h-title` |
| `--title-case` | page headings |
| `--title-tracking` | page headings |
| `--title-align` | page headings |
| `--title-scale` | page heading sizes, times this |
| `--list-marker` | the marker of a page list item |
| `--list-marker-nested` | the marker of a nested page list item (default a dim dash) |
| `--list-mark-colour` | page list markers' colour |
| `--list-circle`, `--list-circle-fill` | draw the top-level marker as a circle of this size and fill |
| `--branch-width`, `--branch-colour` | the square branches from an item to its sub-items (default: none) |
| `--body-font` | the page's body face, over the workspace's (unset: the workspace's) |
| `--panel-min-width` | the least width of a panel (kept for themes; a widget fills its block of the page) |
| `--code-surface` | behind inline code |
| `--block-indent` | page body blocks (text, lists, code, maths, tables) set in from the headings |
| `--list-indent` | the indent of each page list level |
| `--code-block-surface`, `--code-block-shadow` | behind a page code block, and its inset edge |
| `--arrived-tint`, `--arrived-rule` | the mark of a block or panel that arrived: its tint and its leading rule |

The voice card and terminals draw on canvases. They read the colour tokens `--voice-wave`,
`--voice-line`, `--voice-pupil` and `--voice-pupil-open`, and `--paper`, `--ink` and `--mono`.

The voice card is a surface too. A theme reaches it through these tokens, `initial` unless set:

| Token | What it changes |
| --- | --- |
| `--voice-surface`, `--voice-blur` | the circle and the log's stem (default: the paper), and a backdrop-filter behind the circle for a translucent one |
| `--voice-state-before`, `--voice-state-after` | text around the call's state, such as `"[ "` and `" ]"` |
| `--voice-live-dot`, `--voice-live-mark`, `--voice-live-colour` | `none` hides the dot before a live state; a character that blinks after it like a cursor, and its colour |
| `--voice-line-before`, `--voice-reply-before` | text before each log line that is not a reply (a prompt such as `"> "`), and before each reply |
| `--voice-reply-style`, `--voice-reply-font` | a reply's font-style (default italic) and family (default the serif) |
| `--voice-point` | the tick on the rim towards what is pointed out |
| `--voice-line-width`, `--voice-glow` | numbers: the line's width in px, and the waveform's glow from 0 |
| `--voice-cells` | a number: the line in that many character cells, dashes at rest (lids too) and a stepped waveform while the voice speaks; 0 or unset is the smooth line |


### Role classes

Every role is an `@class` in `classes.css`, so `widget.classes` lists it and widgets may use it
too. The app's elements carry them:

| Role | On |
| --- | --- |
| `h-menu`, `h-submenu`, `h-menu-item`, `h-menu-item-submenu`, `h-menu-separator` | the page, panel, book and voice menus |
| `h-dialog`, `h-dialog-backdrop` | the dialog (and `::backdrop`); a backdrop element in a widget |
| `h-panel`, `h-panel-header`, `h-panel-body`, `h-panel-footer` | every panel; its title is an `h-label` |
| `h-tabs`, `h-tab` | the settings tabs (current: `is-active` and `aria-selected`) |
| `h-disclosure` | every `<details>`: run controls, browser tools, settings sections |
| `h-field`, `h-input`, `h-select`, `h-textarea` | every field of a dialog, settings pane or widget |
| `h-field-error` | a form's error |
| `h-notice` | status lines and pane errors (with `h-bad`) |
| `h-toast` | the bar's message |
| `h-empty` | "None yet." lines |
| `h-button` | buttons of action rows |
| `h-button-primary` | the main action (type submit, `.primary`) |
| `h-button-quiet` | buttons of tool rows, panel tools, browser controls, dialog Cancel |
| `h-table`, `h-cell-number` | widget tables and page tables; a cell that reads as a number |
| `h-scrollbar`, `h-scrollbar-segment` | the scrollbar component's track and its bars (`is-active`: in view) |

`ui.mjs` `buttonRole` gives a row's buttons their role, so a new row of buttons gets it too.

### State hooks

| Hook | Where the app sets it | Dark look |
| --- | --- | --- |
| `:hover`, `:focus-visible` | everywhere | the raised surface; the focus ring |
| `:active` | buttons, nav items, menu items, tabs | a 1px nudge |
| `is-active` / `aria-selected` / `aria-current` | the current item | the selected surface |
| `aria-expanded` | a submenu row while its submenu is open | the row stays highlighted |
| `:disabled` / `is-disabled` | unavailable controls | dimmed |
| `is-busy` | a running shell's state line; a widget button until its work answers | the dot pulses; a button spins a small ring |
| `is-recently-updated` | a widget text, table cell or progress value, or a source row, whose text changed | a brief tint |

`is-recently-updated` is set once per real change, when the change is first on screen
(`ui.mjs` `markUpdated`). It is removed after `--motion-updated`. Reduced motion keeps a still
cue while it lasts.

A block or panel that someone other than the user put on the page is marked `arrived` (`ui.mjs`
`markArrived`, drawn in `canvas.css`): a rule down its leading edge and the same tint, held and
then let go over `--motion-arrived`, counted from when it is first on screen. A page that got
something while another was showing carries a mark under its number in the page strip
(`data-arrived`) until it is turned to. Reduced motion keeps the mark still for that time.

### Menus by keyboard

Down or Up enters an open menu (opened by the pointer, it leaves focus and the text selection
alone). Up and Down move with wrap, Home and End jump to the ends. Right opens a submenu and
enters it. Left or Escape closes the submenu and returns to its row. Escape at the top closes
the menu. Enter or Space presses an entry.

### The themes

- **`dark`:** the look of the base styles; the sheet is empty.
- **`1930s`:** the default. A printed book of the 1930s, in the dark.
  - Page: a near-black page, three greys, wider margins (`--gutter-base`).
  - Titles: page headings and widget, panel and table titles centred, in spaced capitals of a
    monospaced face. The face is "Adam Title Mono", a subset of Liberation Mono under the SIL
    OFL (`themes/OFL-1930s.txt`), embedded and set as `--title-font`.
  - Widget text uses the page's typography.
  - Surfaces are transparent; cards and chips are drawn with a rule.
  - Menus and dialogs are translucent stained glass (`backdrop-filter`).
  - Buttons are words in spaced capitals that glow on hover and focus.
  - Links are italic with a small subscript arrow, upright and underlined on hover and focus.
  - Menu labels widen slightly on hover and focus while the row keeps its size.
  - Fields are a rule to write on.
  - Page lists and nav lists have circle markers and square branches to sub-items, in the text's
    colour; a branch runs on to the item's last sub-item (`--rail-*`, `--stem`).
  - Scrollbars are the segmented track: short bars, the part in view lit, brighter on hover and
    focus.
  - A changed value glows for a few seconds.
- **`spool`:** a console listing.
  - One light monospace for everything: Noto Sans Mono Light and Regular, subset and embedded
    as "Adam Console Mono" (SIL OFL, `themes/OFL-NotoSansMono.txt`). Bold is Regular.
  - Pale greys, nothing white. The backdrop is a sun-bleached oil painting of broad strokes,
    each with its own direction and bristle streaks, washed out and toned dark on the left where
    text is read. It is painted by `dev/spool-paint.py` (numpy, Pillow), one image per palette,
    embedded as WebP (about 35 KB each) in the palette's `--glass-fields`, under a vignette and
    faint scanlines.
  - No boxes: page text sits on the canvas (no arrived tint or rule, code blocks unfilled), and
    body blocks are set a tab in from the headings (`--block-indent: 8ch`, `--list-indent: 4ch`).
  - Character spacing on everything (`letter-spacing` on `:root`), wider on capitals; interface
    words, headings and labels in capitals, flush left.
  - Rules are rows of dashes; panel titles carry a column ruler (`....+....1`).
  - Menus, the current tab or nav item and hovered buttons and links are inverse video.
  - Buttons are bracketed words, the primary one `[> …]`; a busy button blinks a cursor.
  - Fields are a dotted line, brass while typing; the caret and the focus ring are brass.
  - The voice card is dark glass over the painting. Its state is bracketed, with a cursor
    blinking after it while live; its line is plotted in 40 character cells (dashes at rest, a
    stepped waveform while the voice speaks), thin and almost without glow; the log reads as a
    console, `> ` before each line, replies upright in the monospace.
  - Notices carry listing prefixes (`MSG-ERR`, `MSG-WRN`, `MSG-OK`); the toast ends in a
    blinking cursor; a changed value is reprinted (inverse for a beat).
  - Palettes: the default, the painting in bleached umber and rose, lit low on the right, brass
    for the caret, focus and cursors; `olive`, pale greys with a little green, the painting in
    olive and khaki lit right of centre with a steel-teal stroke here and there, the accents pale
    steel-teal.
- **`plain`:** a deliberately different test theme. Black on white, one sans face, square
  corners, a blue focus ring. A light starting point for a team's own theme.

### Acceptance

`test/theme-acceptance.cjs` runs in the real-app check (`verifyThemes` in `test/electron-check.cjs`;
`npm run check -- themes` for it alone):
- It switches dark → 1930s → plain → spool → spool in its palette olive → dark through
  `workspace.configure`, and checks after each
  switch:
  - The page carries the theme's classes.
  - The role classes of the page's elements are exactly as before.
  - Every visible text on the page and in the settings dialog holds 4.5:1, or 3:1 when large,
    against what is behind it.
  - Eight Tab stops through the settings dialog each show focus.
  - In the real app, every scripted widget frame switches too.
- `menuKeys` walks the book menu into a submenu and back by keyboard.

`design.test.mjs` also checks each theme's tokens:
- Text, state colours and the faint grey hold 4.5:1 on the page, overlay and well.
- The focus ring holds 3:1.

### Scrollbars, tables, lists and the body face

- **Segmented scrollbar:** `scrollbar.mjs` (see *Components*). `dark` keeps its thin native bar:
  it is already quiet and consistent and gives the same keyboard and wheel behaviour. A theme
  turns segments on with one rule, `:root .h-scrollbar { display: flex }`.
- **Tables:** page tables are a block kind (`table`) through the whole
  stack: the model and its check (`canvas/blocks/canvas.cjs`, `canvas/blocks/tables.cjs`), Markdown pipe tables in
  (`canvas.write`) and out (`page.read`'s `markdown`, the Markdown and HTML exports), search and
  the overview (cells as plain text). Each cell may take up to 16em; a table is a block of the page
  of its own, and one wider than its block scrolls sideways in it.
- **Nested lists:** a list item's `level` (0–4) through the whole stack, Tab and Shift+Tab while
  writing (never more than one below the item before), nested Markdown lists in and out, nested
  `<ul>` in the HTML export; a block split onto the next page keeps its level. `dark` shows
  nesting by indent and a dim dash; 1930s draws circles and square branches.
- **Caladea:** the 1930s theme's body face. The four fonts (regular, italic, bold, bold italic)
  are embedded in `themes/1930s.css` as WOFF2, complete and unmodified, taken from the Google
  Fonts repository (`ofl/caladea`); SIL OFL 1.1, no reserved font name, licence in
  `themes/OFL-Caladea.txt`. About 175 KB of stylesheet. Why embedded: the face is installed on
  neither Windows nor most Linux systems, and the app loads nothing from the network. Other
  themes keep the workspace's body face (`--body-font` unset).

## Design decisions

Choices that could have gone another way, each with where to change it.

- **Cell measure for tables: 16em.** A cell's content may take up to this before it wraps; it
  decides when a table spans. One place: the `max-width` of the table's `.cell` rule in
  `canvas.css`.
- **Table cells are edited one at a time** (double click), and rows and columns from the page
  menu; the whole table is not a text field. Pasting into a cell keeps only the text.
- **A large drag ghost is shown smaller** (at most 380 × 280px), so the drop line stays visible.
- **Segmented areas keep a 10px gutter** in 1930s (`--scrollbar-room`), whether or not they scroll.
- **No accent colour.** Ink on black carries emphasis; in the chrome colour only means state
  (the page's text colours are the writer's, see *Text colour*).
- **Interface chrome in sans, reading in serif.** Labels, menus and settings are in the system
  sans; titles, widget text and search excerpts in the page serif. An all-serif interface is
  one token (`--ui-font`).
- **Density: regular by default, compact on request.** `workspace.config.density` is
  `regular` or `compact`, and compact tightens `--space-3…9` and `--control-h` (26 → 22px).
  There is no roomier setting.
- **`--faint` is set for contrast, not for quietness.** #82827f reaches 4.5:1 on menus and
  dialogs; the darker #686866 is kept as `--dim` for marks that are not read.
- **Text fields on overlays are quiet at rest** (well #161615 on #141413): the label marks
  them, and the border shows on focus.
- **Interface size does not follow the reading font size.** The workspace config scales the
  page text only (`--root-size` is fixed).
- **State colours** (green, amber, rose) are pale pastels; `--danger` red appears only behind
  Close on hover.
- **The 1930s title face is a renamed Liberation Mono subset.** Its greys and glass values are
  chosen to hold 4.5:1; each is one token in `themes/1930s.css`.
- **A theme overrides the heading font.** In 1930s, page headings use the theme's title face
  whatever Settings › Canvas › Headings says. The theme decides titles; the config still
  decides the body.
- **The theme is per book.** It is part of `workspace.config`, which lives in the book, so each
  book keeps its own look.
- **An offered theme needs the user's approval** (see *Where themes live*). `theme.approve`,
  `theme.decline` and `theme.remove` are in no agent tool list.
