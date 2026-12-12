# Audit: what the block canvas replaces and removes

Written 2026-12-12, against `db15fc0`. Built on branch `block-canvas`; the contract there ([block-canvas-contract.md](block-canvas-contract.md)) is what was built, and wins where the two differ.

**Target.** A page is a canvas of nodes called blocks. Everything is a block: text, images,
tables, maths, code and widgets. Each block has a position stored relative to the canvas
(shares of its width and height), and no two blocks overlap. There are no columns of any kind
and no text that flows.

**Today.**
- Blocks with no `place` are the canvas's own text. That text flows through `layout.columns`
  inside `layout.frame` and runs on to the next page, cut between lines.
- Blocks with a `place` are free nodes. Blocks that share a `text` id are one text block with
  its own `columns`.
- Widgets are a separate collection, anchored into the text with
  `placement { blockId, flow, rank }`.
- Pages are worked out by the window from the flow and reported back to the host
  (`canvas.measure pages` → `window-pages.cjs`).

About **2,400 lines** of renderer code, plus voice-wrap, go away outright. The host tools and
storage are mostly rewritten rather than deleted.

Legend: **R** = remove · **P** = replace (the concept survives in another form) · **K** = keep.

---

## 0. Book structure (settled 2026-12-12)

**Book → chapters → pages.** A chapter is not a chapter of prose: it is a section that holds
pages, there only to organise the book. A page is a canvas, and pages are numbered in order
within their chapter. The book's organisation is a chapter and a page number, and nothing
else: no text runs through a chapter, and no headings make its structure.

Consequences:
- A page is a **stored entity**: an id, its chapter, its position, and its own settings (such
  as margin). Today a page has no row. It exists only as a run of blocks in the chapter's array
  (`canvasIds`), and the window cuts it into screens (footer `3·2`).
- A block belongs to a page **by id**. Its place in an array means nothing.
- A page number is its position in the chapter. It is stable and does not depend on the window.
- **Pages are made on demand (settled 2026-12-12).** The `+` in the footer opens a new page
  after the one showing. A page is stored once something is put on it; one left untouched is
  not kept. A block with no room and no next page makes one too. There is no empty paragraph
  to carry a canvas id.
- The reader is at a **page** (chapter + page id), not at a block (`chapter.block_id`,
  `model.blockId`, `viewBlock`).
- Moving a page reorders or re-parents a page row. Moving blocks moves them from one page to
  another, at a place.
- `canvas.goto { blockId }` still works: it finds the block's page.
- Every "the page showing begins with block X" goes, along with `page.list.blockId`,
  `canvas.measure.pages`, `window-pages.cjs` and the `data-start`/`data-next` order ranges.

What this removes or replaces, in addition to §2–§4:

| Where | Today | Verdict |
|---|---|---|
| `canvases.mjs` `canvasIds`/`canvasRuns`/`settleCanvases`/`putInCanvas`/`newCanvasId` | a canvas is a run of the array | **R**: membership is a stored `page_id` |
| `window-pages.cjs` (whole file) | pages cut by the window's flow report | **R**: pages are rows |
| `book-store.cjs` schema | `chapter(block_id, canvases)`; `block(chapter_id, …)` | **P**: a new `page(id, chapter_id, position, settings)` table; `block.page_id`; `chapter.page_id`, the page the reader is at, replaces `block_id`; `canvases` JSON moves into `page.settings` |
| `book-store.cjs` `chapters()` | counts blocks | **P**: counts pages |
| `book-store.cjs` `view()` / `canvas.cjs read()` | "the chapter showing as one document" | **P**: the chapter showing, as its pages with their blocks (or only the page showing; a decision) |
| `canvas.cjs` `blockId`, `blank`; `moveBlocks(… before)` | reader at a block; the page after the last | **R**/**P**: `pageId`; blocks move to a page and a place |
| `page.move` (`books-commands.cjs` 40–55) | moves the blocks a window page shows, `before` a block | **P**: moves a page row to a chapter and a position |
| `page.new`, `page.list`, `page.show`, `page.read`, `canvas.goto { page }` | built on window pages | **P**: page rows |
| `page.context` outline, `canvas.erase { sections }`, `page.read { sections }`, `read { outline }`, `moveSet` sections | a heading plus what follows it in the chapter's order | **R** as structure. A heading is a text block like any other; the outline of a chapter is its pages |
| `newPage` in `main.mjs`, footer, `renderPages`, page strip moves | a new canvas id on an empty paragraph; buttons per screen (`3·2`) | **P**: one button per page row; drags reorder pages |
| `export.cjs` chapter/book export | blocks in array order as one text | **P**: page by page in order; within a page, by position |
| `sharing.cjs` `adam://canvas/pages/<number>` | the window's numbering | **P**: chapter + page number, or page id |
| `canvas.search` page numbers | only the chapter showing has them | **P**: every hit has a chapter and a page |
| `LIBRORUM-FORMAT.md` | "a page is what the window shows" | **P** |

Format 2 of the book had a `page` table (`book-store.cjs` 11–13, `page_id` on chapter and
widget), and formats 3–6 migrated away from it. Format 9 brings a page table back, this time
holding positioned blocks rather than a slice of a text.

**Coordinates (settled 2026-12-12): JSON Canvas shape, relative units.**
- A block is a node `{ id, type, x, y, width, height }`, as in
  [JSON Canvas](https://jsoncanvas.org/). `x`, `y` are its top-left corner, and y grows
  downwards.
- **The origin (0, 0) is the centre of the viewport.** A page is the viewport.
- **Units are ratios of the viewport, each axis by its own size.** `x` and `width` are shares
  of the viewport's width; `y` and `height` are shares of its height. The page spans −0.5 to 0.5
  on both axes, so a node left of or above the centre has negative coordinates.
- No pixels and no reference size are stored. A window of any size or shape draws the same
  layout stretched to it.
- `width` is set when the node is placed or resized. `height` follows the content: it is
  measured and written back, and it grows downwards only (§1.2).
- Overlap and fit are plain rectangle arithmetic in these units.
- **Consequence to handle:** a node's share of the width is fixed, but its text's height in
  shares of the viewport's height depends on the window's shape and the type size. On a
  shorter or narrower window a block can need more height than it has, and then it would
  overlap or pass the foot.
  - **Settled 2026-12-12: type scales with the viewport** (like the page scale today), so text
    wraps the same everywhere. The text-size and font-size settings become sizes relative to
    the viewport.
  - Only the aspect ratio then changes heights. A block that no longer fits on this window is
    drawn clipped, with a mark; nothing is moved or rewritten.
- What this replaces:
  - `place { x, w, h }` + `at` (shares from the top-left, `placements.mjs`, `canvas.cjs
    validPlace`), the `FREE_UNITS` tracks, and the tools' hundredths from the top-left
    (`canvas-places.cjs` `askedPlace`, `toX`/`toTrack`). Tools speak the book's own units.
  - `scale.mjs` `pageSize` (884 × 1122, two columns), `PER_PAGE`, `bestFit`, pages side by
    side, and the settings for page width and pages across.
- Block kinds as JSON Canvas types: `text` (Markdown), `file` (images), `link`, and a type of
  our own for widgets and tables. `turn`/`flip`/`scale` are extra fields.
- The format-9 migration converts: x′ = x − 0.5, y′ = at − 0.5; width and height carry over.

## 1. Decisions needed before building

1. ~~What a page is.~~ Settled in §0.
2. ~~Overflow.~~ **Settled 2026-12-12.** A block never runs on and is never cut.
   - **A block is created only where it fits.**
     - Given a position, it fits there, inside the page and over nothing, or it is not created.
       Nothing is pushed aside, nudged or moved to make room, and the error says what is in the
       way and where there is room.
   - **The next page is only for a block with no room anywhere on its page.** When no position
     is given, the block goes in free room anywhere on the page. Only when there is no such
     room does it go to the next page. A column or side of the page that happens to be full
     does not count.
   - A block too tall for an empty page cannot be created at all.
   - It follows that **nothing is ever pushed.** A block cannot grow into another or past the
     page's foot: typing, pasting or resizing that would do so does not go in.
   - What this removes and replaces:
     - `arrange`'s push-down ("one whose place another covers is pushed down under it") goes.
       So do `boxNow`'s "y was asked as … and is …" changes and the "y left out: under the node
       before it" rule. Layout draws what is stored, and the stored state is always valid.
     - `clear` (`canvas-places.cjs`) becomes the one rule for every write, move, resize and
       edit, not only for tool calls given a y. It needs a counterpart: a free-room finder for
       writes with no position (to replace `roomiest` and `suggestedPlacement`).
     - Scrolling inside a block's box (`fitOf` `doesNotFit`, its "make it fit" advice, and the
       column scroll in `canvas.css`) goes for blocks. A widget may still scroll inside its box.
     - `canvas.write` with a long text no longer makes one block that runs on. It writes what
       fits and returns the rest, and the agent writes the rest as a new block where it fits.
     - The window has to check growth as it happens: in `onInput` and paste, against the
       block's measured height, and when a resize is let go.
   - **A block wraps its content.** Its box is as large as what it holds, and it grows as text
     is added. There is no box larger or smaller than its content, so nothing is clipped,
     scrolled or left empty inside it. Text that would make it grow where it does not fit
     (into another block, or past the page's edge) is not written.
     - **R:** a set height on text blocks (`place.h`, `tall`, `canvas.place { height }`, the
       height side of the Ctrl resize, `boxNow`'s height change). Also `fitOf`/`doesNotFit`
       and "height 0: as tall as its content", which becomes the only behaviour.
     - **P:** `canvas-places.cjs` `boxesOf` uses the measured height and `estimated()` only
       before a block is drawn. Fit is now a rule that refuses writes, so an estimate can wrongly
       allow or refuse one (see "Who measures", below).
     - **Who measures:** only the window knows a text's real height (fonts, wrapping). A tool
       write with no window open is checked against `estimated()`. Either the window confirms
       each write and the host refuses what it rejects, or the host's estimate must be
       conservative. Decide before building `canvas.write`.
     - **Width is set, height follows (settled 2026-12-12).** A text block's width is set when
       it is placed or resized. Its text wraps inside that width and grows **downwards only**.
       When the box cannot grow any further down (it would meet another block or the page's
       foot), no more text goes in. Typing stops.
       - **A paste or a write puts in as much as fits** (cut at a word end) and says what did
         not. The user is told that the rest did not fit. An agent gets the rest back (for
         example `notWritten: { markdown, chars }`, plus the room left) and writes it as a new
         block where it fits: on the same page, or on the next.
       - **Agents read the dimensions with the canvas, so they write to fit.**
         - `page.read`/`canvas.read` give the page's size and each block's box (x, y, width,
           height, as measured and stored with the book). They also give the free room as
           rectangles and the type at each width (letters per line, line height).
         - An agent sizes its text before it writes. The cut and the "rest did not fit" are
           only the safety net.
         - Measured heights are kept with the book, so this works with no window open.
         - This replaces `canvas.overview`'s columns, `canvas.measure`'s `columns`/`freeSpace`
           and `roomiest`, and grows `canvas-places.cjs` `boxesOf`.
         - **Still to decide:** where the cut is made when no window is open. The host can make
           it with the stored type, and the window corrects the box when it next draws the page.
       - Narrowing a text block makes it taller. A resize that would make it too tall for its
         room is refused, the same as any other growth.
       - Images, tables and widgets have their own natural size, scaled by `scale`, under the
         same rule.
   - **Settled 2026-12-12:** when a block with no position finds no room and there is no next
     page, a new page is made after the page in the same chapter, and the block goes there. The
     same holds for the rest of a write that did not fit.
3. ~~Order within a page.~~ **Settled 2026-12-12: by position, top to bottom, then left to
   right.** Nothing is stored. `page.read`, search, export and the voice all read in this
   order. Each block is its own; Backspace at a block's start does not merge it into another.
4. **Where a new block goes** after Enter, paste, `canvas.write` with no place, a moved block,
   or an imported chapter. Nothing is pushed (§1.2), so the question is only which free room is
   preferred: directly under its source when there is room there, else the first free room
   from the top? When there is none, it goes to the next page.
5. **Several paragraphs in one box.** Is one text block one block holding many paragraphs, or
   one block per paragraph, each with its own box? This decides whether `text` grouping,
   list-item adjacency and `canvas.write` "one run of blocks" survive in any form.
6. **Pinned (`workspace`) widgets and the voice card.** Recommended: they stay outside the
   block model, belong to the view, float over the page, and are exempt from the no-overlap
   rule. Their `column`/`top` become viewport shares.
7. **Narrow window (680 px).** Today it falls back to one flowing column. Scale the canvas
   instead, or stack the blocks in reading order?
8. **Migrating existing books.** Placeless text has no stored geometry. Either estimate it
   headlessly in the format-9 migration, or migrate x and w now and let the first render
   measure and save `at`/`h`. See §6.

---

## 2. Model and storage (host)

| Where | What | Verdict |
|---|---|---|
| `canvas/blocks/canvases.mjs` 56–182 | text blocks: `textIds`, `textBlocks`, `settleTexts`, `textOf`, `leaveText`, `joinText`, `keepTexts`, `newTextId`, `BOX` | **R** |
| `canvases.mjs` 197–257 | canvas layout: `CANVAS_LAYOUT` columns/gap/padding, `FULL_FRAME`, `frameRefusal`, `frameOf`, `tidyFrame` | **R**; `pageMargin` can survive as a page setting |
| `canvases.mjs` 259–284 | legacy `MAX_REGION`, `trackShares`, `cellRefusal`, `gridColumns` | **R** after format 9 has written their places |
| `canvases.mjs` 14–54, 184–195 | `canvasIds`/`canvasRuns`/`settleCanvases`: the canvas is a *run of the array* | **P**: canvas membership by id, not by array position. This is the biggest hidden coupling (§7) |
| `canvases.mjs` 286–304 | `FREE_UNITS`, `FREE_SPAN`, `changedLayout` | **K** units / **P** layout |
| `canvas/blocks/canvas.cjs` 54–87 | `validate`: `columns`, `span`, `at`, `cell`, `region`, `text` on blocks | **R** all but `place`/`at`/`turn`/`flip`/`scale`/`canvas`. Add the panel block kind |
| `canvas.cjs` 94–104 | panel `placement` checks | **P**: panel blocks are checked with the blocks; only pinned panels keep a placement |
| `canvas.cjs` 161, 201–225 | `settleTexts` in `save`; re-anchoring panels whose block is gone | **R** |
| `canvas/layout/placements.mjs` 30–36 | `authored` cell/region branches | **R** |
| `placements.mjs` 58–89 `arrange` | places nodes with no `asked` "under what comes before, in its columns" | **R** push-down: every node has a valid stored place, so it is drawn there (§1.2) |
| `placements.mjs` 114–130 `place` | panel `flow`/`anchor`/`blockId`, column/top strip | **P** |
| `placements.mjs` rest | `withTracks`, `translate`, `unmoved`, `applyMoves`, turn and mirror | **K** |
| `canvas/layout/window-pages.cjs` | pages from the window's flow report; `panelOnPage`, `boxAfterText`, `anchorOf` | **P** `windowPages` → pages = canvases, `pageOfBlock` **K**, the rest **R** |
| `canvas/layout/canvas-places.cjs` | `layoutOf`/`textFrame` (text block, `textColumns`) **R**; `estimated` uses `block.columns` **P**; `putAnywhere` **R**; `askedPlace`, `putAt`, `boxesOf`, `clear` (no overlap), `boxNow`, `fitOf`, `turnTo` | **K**: this is already the core of the target |
| `canvas/layout/layout.cjs` 1–20 | `validatePanel` `SAVED_FIELDS` column/columnStart/columnSpan/top; blockId anchor | **R** / **P** |
| `canvas/layout/panel-layout.cjs` | old 8-column panel model, `sizeSummary`, `suggestedPlacement`, `panel.arrange`, raw `canvas.placePanel`/`canvas.pin` | **R**/**P**; keep `padding`, `scale` |
| `canvas/layout/chapter-flow.mjs` 44–63 | `freeRegions`, `columnSpace` | **R** |
| `chapter-flow.cjs`, `chapter-flow.mjs` 1–42 | format-3/4 migrations | **K**, migration only |
| `books/book-store.cjs` 18–28 schema | `widget(chapter_id, position, placement…)`, `chapter.canvases` | **P**: a page panel becomes a block row plus a content row in `widget` with the same id, so `widget_resource` sharing and state keep working. Pinned panels stay as rows today. `canvases` narrowed |
| `book-store.cjs` 32–57 `panelRow`/`placementOf` | the chapter worked out from `kind:'page'`; strips old flow fields | **P** / **R** (into format 9) |
| `book-store.cjs` 166–186, 224–273, 308–368 | `init`, `panels`, `view`, `writeChapter`, `writePanels`, `deleteChapter`, `moveBlocks` (widgets follow their anchor, 356–360), `whole` | **P** |
| `canvas/blocks/chapter-blocks.cjs` 33–38 `placeless` | strips column/top on every read | **P**: format 9 strips once |
| `chapter-blocks.cjs` 42–60 `writeBlocks` | `edited_at` changes when the stored body changes | **P**: ignore geometry. Otherwise every drag counts as an edit |
| `widgets/resources.cjs` 11–17 | `placed_widget` view over `chapter_id`/`position`/`placement` | **P** (needs `DROP VIEW` first) |
| `books/book-import.cjs` 45–91, 215–256 | appends blocks after the target's blocks; re-anchors widgets by blockId | **P**: appended blocks would overlap. **Existing bug:** a chapter import (249) does not copy `chapter.canvases` |
| `books/LIBRORUM-FORMAT.md` | 15 says "now 7" (it is 8); 51–53, 67–69 describe columns, anchors and window pages | **P**; add format 9 |
| `app/workspace-config.cjs` 52–70, 123–136, 289–302 | `columns`, `autoColumns`, `columnGap`, `columnPadding`, `stretchLines` | **R** (`pagesAcross` may survive) |

## 3. Window (`app/window/main.mjs`, 4,498 lines; about 1,300 to remove and 450 to rewrite)

- **R: the column flow engine.**
  - `fill` and its helpers (`place`, `placeText`, `splitAt`, `placeWide`, `placeSpan`,
    `settle`, `closeColumn`, `nextColumn`, carry), 3145–3552.
  - `sheetsOf` and the "rest" sheets, 3558–3612.
  - The `.column` grid, `--columns` and the frame vars, 3020–3069.
  - `ghost`/`boxHoles`/`freeBoxesOf`, 3095–3140.
- **R: paragraph cutting and the block-echo** (`splittable`, `echoFor`, `cutTexts`,
  `settleSplits`, `followCaret`, `pressEcho`…), 2334–2546. Also the state at 57–84 and its
  boot listeners 4246–4249.
- **R: text blocks** (`textKey`, `textFit`, `layText`, `measureTexts`), 2584–2658. Also
  `layWide` 2714–2748, `liftOut`/`backIntoText` 2809–2856, `keepTexts` in `queueOperation`, and
  `frameRect`/`frameLines`/`besideText`/`textPlaces`/`columnPlaceAt`.
- **R: column helpers.**
  - `config.columns`, `perPage`, `columnCount`, `columnCapacity`, `frameNow`, 139–187.
  - `placement()`/`panelColumn`/`panelTop` 202–213.
  - `sheetAt`/`pageColumn`/`columnAt` 623–660.
  - `setSpan`/`setTextColumns`/`spanEntry`/`crossSpan` 1063–1146.
  - `placeAt`, `boxPlace`, `droppedPlacement`, `canvasLayoutEntry`, `fillPageEntry`.
- **R: voice wrap.** `placeVoice`, `wrapVoice`, `scheduleWrap` and the `VOICE_*` constants,
  2193–2311, plus all of `agents/voice/voice-wrap.mjs` (243 lines). `dragVoice` is **K**.
- **R: page reporting.** `measurePage` per-column facts and `pages`, 3884–3888. Keep the
  `nodes` report.
- **P: `layFree` 2659 becomes the layout.** Drop the text and echo branch. Keep absolute
  left/top/width, zoom and turn. `renderNow` shrinks to: canvas in view → `arrange` every node →
  draw.
- **P: click and caret.** `writeTarget`/`writeInColumn`/`writeAtTarget`/`insertAtSpot`: a click
  on bare canvas puts the caret in a block or makes one at that point. Also `parkCaret`, and
  `writeAtEnd` (Enter appends to the chapter end).
- **P: editing by array neighbours.** `splitBlock`, `joinPrevious`, `joinNext`, `deleteAcross`,
  `insertBelow`, `pasteLines`: new blocks get no `place` and land in the neighbour's canvas.
  Backspace merges with a block that may stand anywhere.
- **P: pages and navigation.** `newPage` makes an empty paragraph with a new canvas id; it
  should make a page. Also `jump`, `showBlock`, `turnSheet`, `footer`, and `renderPages`
  (`data-start`/`data-next` order ranges). The view is keyed by block id; key it by page.
- **P: panels.** `columnWidth`/`sizePanel`, `updatePanelTools` (pin/unpin), `addPanel`,
  `ensureVoice`, `openBrowser(place = 2)`, `announce`/`consumeEvent` (blockId-anchored).
- **P: fitting.** `fitPage` keeps the scale and centring of a fixed canvas and drops the column
  sums and the line stretch (`--stretch`, `--room`, `--box` run through the CSS and estimates).
- **P: page menu.** Remove the span, column, "Text block fills the page", "Lift out" and
  "Back into the text" rows. `captureMenuTarget` needs a contiguous order slice.

### Views and layout helpers

| File | Verdict |
|---|---|
| `canvas/layout/columns.mjs` (55), `anchors.mjs` (68), `views/resize.mjs` (23) | **R** whole file |
| `views/frame.mjs` (125) | **R** as the text-block frame; its four-sided move and size with snapping could be reused for block height |
| `views/moves.mjs` (495) | **R** `textPlace`, `liftedDrop`, `joinDrop`, `joinBlocks`, `movedNodes`, the text-order target (about 200 lines). **P** `placeBlocks`/`moveBlocks` (array reorder plus `flow:'after'`) and page-strip moves. **K** `positionedDrop`/`previewPositioned`/`dropPositioned` |
| `views/move-set.mjs` (66) | **R/P**: heading sections and list levels move together; this is flow semantics |
| `views/edges.mjs` | **R** `columnSizer`, `slotsOf`, whole-column snapping; **K** `freeSizer` |
| `views/outlines.mjs` | **R** column gap and padding regions and hairlines; **K** page/margin/scale/turn |
| `layout/guides.mjs` | **R** `GRID = 12` soft grid; **K** page and node lines, snapping |
| `layout/layout.mjs` | **R** `MAX_SPAN`, `spanOf`, `startOf`, `spanFor`, `resizedStart`, the column adjuster. **P** `capPanel` (cap at the box, not the column) |
| `layout/scale.mjs` | **P** `pageSize` (two 442×1122 columns) → a fixed canvas; **R/P** `STRETCH`, `fitFor`, `bestFit` |
| `blocks/page-blocks.mjs` | **R/P** `estimateTableWidth`/`measureTable` (only for `spanFor`) |
| `blocks/lists.mjs` | **K**, but `branches()` and `indentItems` assume adjacent list items in the array |
| `views/drag.mjs`, `node-selection.mjs` (drop echo refs), `settle.mjs`, `page-wheel.mjs`, `panels.mjs`, `blocks/document.mjs`, `runs.mjs`, `editing/history.mjs` (**P** `describe`/`placeOf`) | **K** |
| `views/canvas.css` (654) | **R** `.column`, `.block-echo`, `.voice-wrap`, `column-count`, about 50 lines. **P** `#canvas` grid → fixed positioned area, `--column-width`/`--column-height` sizing, narrow query, about 30 lines. Sibling and `:first-child` rules assume reading order in the DOM |
| `layout/layout.css` (95) | **R** about 45 lines: `.panel-space`, `data-wide`, `.text-block`, `.text-flow`, `.text-frame`, gap guides, `.split-hidden` |
| `app/window/settings.mjs` | **R** "pages side by side", "Columns of the text block", "Column gap", "Column padding", probably "Stretch the line spacing". **P** notes mentioning the text block and the twelve-column grid |

## 4. Agent, voice and outside-client tools

| Tool or field | Verdict |
|---|---|
| `canvas.write` `after`/`before`/`into`, `textColumns`, `inTextBlock`, "several blocks make one text block", default "end of what the page shows" | **R**/**P**. `x/y/width/height`, `markdown`, `replace` (stop copying `text`), `rotate`/`mirror` **K**. Rewrite the description (366: "spans adjacent columns", "inline in the column", "goes on on the next page") |
| `canvas.place` `into`/`before`, `automatic` (back into the text), `textColumns`, `inText`/`inTextBlock` | **R** (`automatic` could become auto-fit) |
| `canvas.layout` | **R** almost entirely (`textColumns`, `columns`, `textBlock`, `columnGap`, `columnPadding`); `pageMargin` may survive |
| `canvas.move` `after`/`before`/`toPage` (array reorder), `panelId`+`toPage` re-anchor | **P**: move to page and position |
| `page.new`, `page.list` (`canvas` from runs, `textColumns`, `blockId` "begins with"), `page.read`, `page.context`, `page.move`, `canvas.goto` | **P** onto stored pages |
| `canvas.overview` `view.columns`, `columnCount`, `columnHeight`, `position` (array index); `panelSummary` column/top/columnSpan | **R**; free space as rectangles |
| `canvas.measure` `columns`, `overflow`, `freeSpace`, `pages` | **R**; `nodes`, `type`, `height`, `width` **K** |
| `read.page` (`page-reference.cjs`): "seen" order = measured column order | **R/P**: order by rectangle |
| `panel.open` `column`/`top`, `panel.arrange` (columns 1–8, `columnSpan`) | **P**/**R**: fold into `canvas.place`, keep padding and scale |
| `widget.create` `column`/`top`, default `boxAfterText`; `widget.mount` `placement {blockId, flow, rank}` | **R**/**P**: `place` becomes the main argument; `pinned` **K** |
| `canvas.search` page numbers via window pages; panel hits via `placement.blockId` | **P** |
| `app/workspace.cjs` `anchoredAt`, browser `placeKept` (column 1, top 0), `shellPanel` placement, `read` description, `windowPages` snapshot (697) | **R**/**P** |
| `widgets/widgets.cjs` `anchoredAt`, `roomiest` (most free column) | **R**/**P** (free-rectangle finder) |
| `integrations/sharing.cjs` `adam://canvas/pages/<number>` "as the window numbers them" | **P**: page id |
| `sources/queries.cjs` 12–19 joining `logicalId` halves | **R** (legacy) |
| `canvas/export/export.cjs` page = `windowPages`; `hr.page` breaks | **P**; decide the export order |
| `agents/voice/startup.cjs` TOOL_GUIDE 32–34, 55; `voice-tools.cjs` `canvas_layout` | **R**/rewrite |
| `agents/helpers/call-roles.cjs` PAGE_STYLE 19, 23, 24, 26 | **R**/rewrite. 20 (fit, no overlap) and 25 (halves, thirds) already match the target |

## 5. Docs already out of date with the code

The tools take `x/y/width/height` and refuse `column`/`span`/`at` (`canvas-places.cjs:35,64`),
but the guides still teach the twelve columns:

- **`guide/chapters-and-pages.md`** 4–17: flow, `textBlock {column, span, at}`, `place {column, span, at}`.
- **`guide/writing.md`**: the `canvas.write` signature (6, 8) and "Writing for the layout"
  (39–62). The examples at 48 and 50–56 are refused today.
- **`guide/panels.md`** 74–121, **`widgets.md`** 6, 15, 54, **`reading.md`** 6, 21,
  **`keys-and-gestures.md`** 47–65, **`widget-scripts.md`** 36, 60, **`themes.md`**,
  **`index.md`** 35, **`overview.md`** 7.
- **`docs/plan-flowing-text.md`** and **`docs/canvas-mechanics-review.md`**: mark them as
  superseded.

## 6. Migration (format 9, one transaction)

0. Create a `page` table. Each canvas run of each chapter (`canvasRuns`) becomes a page row in
   order, and each block gets that row's `page_id`. A run whose text ran past one screen
   either becomes several pages or stays one page (§1.2). `chapter.canvases` goes to
   `page.settings`, and `chapter.block_id` becomes the page holding that block.
1. Page panels become block rows; their `place`/`at`/`turn`/`flip`/`scale`/`canvas` carry
   over. Strip `blockId`, `flow`, `rank`, `region`, `cell`, `column*` and `top`. This runs
   after step 2, because an anchored panel's position depends on where its anchor ends up.
2. Give every block a `place`:
   - Write `region`/`cell` as the place `authored` already works out.
   - `span:2` becomes `w:1`.
   - A `frame` becomes the region its placeless text is stacked into.
   - Each member of a `text` group gets its own box inside the group's box.
3. Strip `text`, `columns`, `span`, `region` and `cell` from block bodies. Narrow
   `chapter.canvases`. Recreate `placed_widget`.

Risks:
- An existing paragraph taller than a page is legal today: it is cut and continued. Under the
  overflow rule (§1.2) it cannot exist, so the migration has to split it into several blocks
  at paragraph or line ends. This is the one place where the app itself splits text.
- Placeless text and text in a second column have **no stored geometry**. A headless estimate
  will not match what the window showed. Whichever way is chosen (§1.8), the migration must
  place every block where it fits, moving to the next page when needed. The rule that nothing
  is pushed holds from then on, so a book must never open in a state that breaks it.
- Removing block `columns` can clip content in a box that keeps its size.
- Without the geometry-blind `edited_at`/`canvasDiff` (§2), the migration and every later move
  mark blocks as edited.
- The change is one-way: older Adam versions refuse format 9.

## 7. Hidden couplings (look generic, depend on flow order)

1. **A block's canvas is its run in the array** (`canvasIds`). Where an insert lands in the
   array decides its page. A stored `page_id` removes this (§0).
2. **The reader's place and a panel's page are block ids**; they become page ids (§0) (`model.blockId`, `viewBlock`,
   `placement.blockId`, `history.placeOf`, the footer run dots).
3. **The canvas is one contenteditable.** Selection, `selectionBlocks`, `captureMenuTarget`,
   Backspace and Delete follow DOM and array order.
4. **Groupings by order:** heading sections (`moveSet`, `canvas.erase {sections}`,
   `page.context` outline), list rails, `indentItems`, CSS sibling selectors.
5. **The host reads the window's page report** (`canvas.measure pages` → `window-pages.cjs`);
   `type` feeds `canvas-places.cjs estimated`.
6. **The line stretch** (`--stretch`) exists only to fill columns to the window's height.

## 8. Tests and real-app checks

| | Remove | Rewrite | Keep |
|---|---|---|---|
| Unit | `anchors.test`, `columns.test`, `page-reference.test`, `voice-wrap.test`; parts of `canvases.test` (37, 46, 79, 89, 114, 137), `layout.test` (5, 16, 30, 41), `fit.test` (18, 26, 38), `guides.test` 33, `window-pages.test` (24–65), `canvas-write.test` (177, 523, 574, 722), `canvas.test` (159, 186), `panel-layout.test` 42, `chapter-flow.test.mjs` 12 | `canvas-write.test` (44, 101, 204, 237, 287, 587, 698), `canvas-places.test` 7/19, `canvas-view.test` 24/37/85, `placements.test` 56, `move-set.test`, `canvas-diff.test` 24, `chapter-blocks.test` 123, `widget-rows.test`, `widgets-create.test` 61, `book-import.test`, `books-commands.test` 28/78/134, `books-host.test` 156, `librorum-file.test` 93/226 (+ a format-9 test), `workspace-config.test`, `export.test` 70 | the rest |
| Checks (`npm run check -- <name>`) | `spanning`, `anchored`; `verifyChapterFlow` (except New page); parts of `layout`, `editing`, `canvas-layout`, `placements`, `moves`, `fit` | `canvas-features` (161, 261, 354, 435), `canvas-refactor` and its fixture, `structure-migration`, `action-routing` 123, `voice-eye` wrap, `verifyWidgetPlacements`, `verifyMigratedBook`, `verifyPageReference`, the 60-section write in `electron-check` 171–232, `dev/structure-baseline.cjs` 98–119, `dev/readme-media.cjs` | `undo`, `keys`, `libraries`, `terminal`, `browser-workflow`, `command-status`, `mcp`, `sessions`, `shots`, the voice checks |
| Fixtures | — | `packaging/regression-groups.cjs` (drop `chapter-flow`) | `canvas.librorum`, `protected.librorum`, `format-one.cjs` (migration inputs) |
