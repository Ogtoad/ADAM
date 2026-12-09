# UX issues and resolutions

Reviewed against the December 2026 structure migration. The original issue review used commit `85743fc`.

### 1. Resolved — Test uses the unsaved endpoint

Settings tests the URL and key from the form for one request. Save persists the connection. Testing a different origin requires an explicit key. [Provider tests](../desktop/agents/providers/models.test.cjs)

### 2. Resolved — Connection updates preserve draft forms

A status refresh leaves the trigger and followed-host forms mounted, preserving their values and focus while rows update. [Settings](../desktop/app/window/settings.mjs)

### 3. Resolved — Reset appearance preserves writing preferences

Reset preserves spelling, chosen languages and the layout-wheel preference alongside the user’s key bindings. [Configuration tests](../desktop/app/workspace-config.test.cjs)

### 4. Resolved — Users can remove approved book themes

Select an installed book theme in Settings → Workspace and choose **Remove selected book theme**. Removing a book override reveals the built-in theme of the same name. Removing a unique active theme restores the default. [Theme handling](../desktop/ui/themes.cjs)

### 5. Resolved — Replay limits follow the selected call mode

Settings → Voice shows the two spoken-history replay controls when Codex opens the call and memory is enabled. [Voice settings](../desktop/app/window/settings.mjs)

### 6. Resolved — Stored conversations can be inspected before clearing

Expand **Read stored conversation** in Settings → Voice. Entries include time, role and text. **Read earlier entries** loads the preceding page. [Voice memory](../desktop/agents/memory/voice-memory.cjs)

### 7. Resolved — Search displays the chapter and follows the passage after reflow

Page numbers restart in each chapter. Multi-chapter results now show the chapter number and title alongside the page number. Opening a text match resolves the logical block ID and character offset against the current layout. [Result rendering](../desktop/canvas/search/search.mjs) · [Search and navigation](../desktop/canvas/editing/canvas-write.cjs)

### 8. Resolved — The current page number follows its final column

The footer marker follows the selected sheet’s right edge, including in a two-sheet spread. The migrated-book Electron check exercises wrapped navigation at two widths with two and four columns. [Renderer](../desktop/app/window/main.mjs) · [Electron verification](../desktop/test/electron-check.cjs)

### 9. Resolved — Helpers can follow page references and read projected pages

A dispatched helper could find a passage with `canvas.search` and receive its page ID, but its grants omitted the host's cross-chapter page reader. The worker now has `page.read` to read that page by ID while the user stays on their current page. [Worker tools](../desktop/app/workspace.cjs#L133) · [Cross-chapter page read](../desktop/canvas/editing/canvas-write.cjs#L352)

For a spoken or dispatched reference to a page number, use the captured view described below. An Electron check exercises an overflow paragraph, a pinned panel, and a page turn. A broker test switches chapters before admitting the helper and checks that it reads the original passage.

### 10. Resolved — Page actions follow the selected surface

The action-routing check excludes Terminal from the menus on blank space, text, images, formulas and tables. The page menu offers **Insert here › Browser…** on empty space. The book menu owns import and workflow recording. Helpers are dispatched through the agent. **Ctrl+Shift+P** opens Activity above the page without inserting a panel or changing chapter content. [Page actions](../desktop/app/window/main.mjs) · [Activity](../desktop/app/window/activity.mjs) · [Browser check](../desktop/test/browser-workflow-check.cjs)

### 11. Resolved — Workflow recording uses a window overlay

Recording from an existing browser reuses its native web contents and restores its frame and Record-button focus after stopping. Recording from a fresh URL leaves the chapter revision and panel rows unchanged. The local browser check compares chapter order, panel placement, page boundaries and block layout before, during and after capture on both paths. It also checks redaction and same-origin sign-in. [Window overlay](../desktop/app/window/recording.mjs) · [Browser lifecycle](../desktop/browser/browser.cjs) · [Electron check](../desktop/test/browser-workflow-check.cjs)

### 12. Resolved — Geometry checks wait for the visible canvas

The uncapped-widget measurement was reproduced in a hidden BrowserWindow. The scheduled measurement capped the widget when the same window became visible. The full check now waits for visibility and settled geometry, uses one spread for wheel navigation, and uses four columns for voice clearance. Two full Electron runs passed at each of 3440×1394 and 1024×720. [Geometry checks](../desktop/test/canvas-features-check.cjs) · [Migration runs](project-structure-plan.md#first-refactor-checks)

## Verification

The migration includes focused Electron checks for panel search, captured page references, widget placement, native recording, and layout at two window sizes. The connected migration check covers guide discovery, a fixture-backed voice call, a passage edit, widget interaction, shell approval and book reopening. [Migration check](../desktop/test/structure-migration-check.cjs)

## Agreed architecture for book content and retrieval

The current book format stores ordered chapter blocks in SQLite. An embedded panel has a reference block and a separate widget record. The editor and helper read a connection-local page projection. [Current schema](../desktop/books/book-store.cjs#L16) · [Current layout](../desktop/app/window/main.mjs#L1666)

### A chapter owns its blocks

Store one row per block. A text block is a paragraph or a section authored as a unit. A heading, list item, table, image, or embedded widget or panel can each be a block. Inline formatting and links stay in the text runs inside their block. Table cells and their contents stay together in the table payload.

| Record | Identity and ownership |
|---|---|
| Book | A stable ID, a title, a revision, and the selected chapter ID. |
| Chapter | A stable ID, a title, an order in the book, and a reading position identified by block ID and text offset. |
| Block | A stable ID, an owning chapter ID, a position in chapter order, a kind, and its content or resource reference. A deliberately positioned block can carry placement information. |
| Widget | A stable resource ID addressed by multiple placements. Each placement keeps its own panel ID. Pinning changes the placement. Closing the final view removes the resource and live state. |

### Click anywhere to write, then paginate automatically

A page is a view of chapter content. Its boundaries depend on the viewport, typography, columns, and space occupied by widgets. The same layout supplies the footer with each page number and its column boundary (issue 8).

- Clicking existing text places the caret at that character. Clicking writable blank space on any page places a provisional caret at the clicked position. The user can also turn to a fresh blank page and click there while the preceding page still has room. Exploring blank space creates no content.
- The first typed character creates a block at the clicked position in reading order. Record deliberate placement relative to the surrounding flow and available writing area. Enter starts a new paragraph.
- A paragraph or section keeps one block ID. At a column or page boundary, prefer a break between sentences. Leave the sentences that fit in place and carry the first sentence that overflows to the next usable region in reading order. When that region is on the next page, turn the view with the typing caret and preserve its text offset.
- Measure each sentence against the space left by pins. If even a fresh page with the same pins has no region tall enough for that sentence, allow it to continue across regions at a wrapped line boundary. Apply the same fallback to a long sentence still being typed. As long as a line fits, writing can advance without repeated empty page turns.
- Resizing, changing type size, and printing compute new page boundaries. Bookmarks and helper links use block IDs and text offsets. A request for “page 3” resolves against the current view. PDF export paginates against the paper size and print settings.

Acceptance example: start a three-sentence paragraph near the bottom of page 2. If two sentences fit and the third fits on page 3, only the third moves and typing continues there. A link to any of the three sentences still resolves through the original block ID and text offset. Repeat with a sentence taller than the largest free region and verify that it continues across a line boundary.

### Pinned objects reserve space on every displayed page

Today Pin gives a panel workspace placement, so the renderer includes it on every page of the book. A wide panel reserves slots in adjacent columns. The flow algorithm can shift its displayed top to fit other content and permits overlap when wide panels cannot fit. The voice card has a separate shape-aware wrapping path. The geometry report includes each column’s free intervals, their total height, and the largest contiguous interval. Helper placement uses that interval, including space above a pin. [Pin control](../desktop/app/window/main.mjs#L1464) · [Wide panel placement](../desktop/app/window/main.mjs#L1728) · [Geometry report](../desktop/app/window/main.mjs#L1896)

Resolve each pinned object's position and size for the current viewport before laying out chapter blocks. Reserve its footprint across every column it intersects, on every displayed page. A block spanning two columns needs the same uninterrupted vertical interval in both. Ordinary content can use the space above or below a pin and the space in unaffected columns, subject to chapter reading order. Preserve the voice card's existing ability to wrap text along its contour.

Use the same free regions for pagination, clicks in writable space, and helper placement suggestions. Recompute them on pin, unpin, drag, resize, content-height change, or viewport change. The Electron check pins a panel halfway down a sheet across both of its columns, turns a page, types through a page break, resizes to a single column and unpins. A wide panel stays within its sheet when two sheets are visible. The pin keeps one identity, text stays outside its displayed footprint, and unpinning releases that space on the other pages.

### Book resources and history

Keep resources such as connections, utilities, credentials, themes, libraries, and retained files at book scope. Give them stable, typed references so several blocks can refer to the same resource. Keep the storage appropriate to each resource, including the wallet for credentials and the file table for bytes. History records such as helper runs, source changes, and voice turns can refer to their subjects and results through the same address system. [Current book contents](../desktop/books/LIBRORUM-FORMAT.md#L24)

### Retrieval and navigation

- **Search** defaults to page content. A hit includes a typed reference, a snippet, and a readable location with the chapter and page where applicable (issue 7). Explicit scopes can extend search to resources or history. Apply permissions before returning snippets.
- **Read** follows a hit to its authorized content. A helper can read a matching block, its neighbors, or the blocks visible on a requested page while the user's current view stays in place (issue 9).
- **List** enumerates children in order, such as a chapter's blocks. **Go to** explicitly navigates the user's view.

A request for “page 3” binds the page number to the chapter and revision captured for the request. The implemented `read.page` returns the logical block IDs, text ranges and excerpts, table cells, image descriptions, panel IDs, and pinned objects separately. `read.block` follows a hit to the complete logical paragraph in the same capture. The displayed page uses renderer measurements. Other pages use the chapter's current projection. The renderer measures the chapter again when the viewport, typography or panel footprint changes. [Tool contract](../desktop/guide/reading.md)

When migrating existing books to block rows, preserve block IDs and concatenate pages in chapter order, carrying forward deliberate placements and widget state. The `migrated-book` Electron check opens a format-1 book, edits a paragraph, drags it, undoes the move and exports both chapters. It checks the original IDs, migrated widget anchor and saved widget value. Extend typed references across resource and history readers incrementally, and measure search on representative books before choosing an index.

## Implementation and verification

The current book format separates logical paragraphs from the fragments displayed on screen. Only authored starts and stable passage addresses survive closing the book. Unmarked boundaries in older books are retained during migration. Single-page export keeps its visible excerpt. Chapter and book PDF export use paper pagination.

The Electron chapter-flow check clicks low in blank space, verifies that the click alone leaves the document intact, types across several pages, and widens the viewport. It checks the resulting text, caret and first-line position, undoes and redoes the typing, and verifies a two-column pin across page turns. Printing the chapter before and after the resize produces the same A4 page count. The page-reference check reads an offscreen excerpt before turning to it. Migration tests cover rich-text runs, old fragment addresses, reading position, embedded widgets and pinning. [Chapter storage](../desktop/canvas/blocks/chapter-blocks.cjs) · [Layout](../desktop/canvas/layout/chapter-flow.mjs) · [Electron checks](../desktop/test/electron-check.cjs)


Helper edits gather all fragments of a targeted paragraph before replacing, erasing or moving it. Embedded panels use the nearest measured passage in their column when placed. Its logical block ID and character offset persist with the panel and determine its page after reflow. The book-followups Electron check exercises these behaviors after a viewport resize.

## Decision audit, 9 December 2026

| Decision | Gap found in the merge | Verification |
| --- | --- | --- |
| Click blank space to write. Use right-click for applicable actions and make keyboard shortcuts configurable. | The menu still offered “Write here”. Four table actions and Rename chapter lacked key routing. An empty table cell could take focus and still discard typing. | The action-routing check types into an empty cell, invokes a rebound Add row shortcut, and reads back the cell and row count. It also checks primary-click writing and chapter renaming. |
| Keep voice memory in the book and pass the live conversation to the helper. | A branch contained the ephemeral-thread fix outside its issue list. Routed helpers also missed book and call context. | A real Codex thread-start/list check found no saved provider thread. A live call with controlled audio delegated a canvas edit, saved a paragraph containing “blue lantern” and read it back. The separate physical microphone attempt produced no matching transcript. |
| Search book content and authorized history across chapters without moving the reader. | Find and the helper tools did not follow all supported result types. | The book-host check follows a passage, note, voice turn and resource, rejects a reference to another book, and checks restricted access after scope revocation. Retained-result tests reopen the store under different owners and exercise expiration. |
| Preserve later bug fixes and verify the shipping app. | Several regression checks ran only when selected separately. Packaged checks needed their own scenario list and session rehearsal. A provider closing stdin during discovery could terminate the app. | Source and package runners now use a shared scenario list. The provider test forces a closed input pipe. The canvas measurement replay opens the historical 60-paragraph fixture under both renderer versions and verifies typing, search and passage identity. |
| Start hosted builds manually. | Push and pull-request triggers had returned. | The build workflow declares a manual dispatch trigger. |
