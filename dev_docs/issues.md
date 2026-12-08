# Open UX issues

Reviewed on 2026-12-08 against commit `85743fc`.

### 1. High — Testing an endpoint saves it before the test succeeds

In Settings → Models, entering a different endpoint URL or API key and clicking **Test** persists the new connection immediately. If the test fails and the user clicks **Close**, subsequent calls still use the failed configuration. Test the values from the form and persist them on **Save**. [Test handler](../desktop/renderer/models.mjs#L149) · [Settings storage](../desktop/host/models.cjs#L146)

### 2. High — Connection updates discard unfinished forms

A connector status change, completed trigger, or followed-host update rebuilds Settings → Connections. Someone writing a trigger instruction or entering a host path loses the draft and keyboard focus. Update the status rows in place so the form stays open with its values and focus intact. [Form creation and refresh](../desktop/renderer/settings.mjs#L908)

### 3. Medium — Reset appearance changes spelling and wheel behavior

With spelling off, Swedish selected, and the wheel set to adjust padding, **Reset appearance** turns spelling on, clears the language selection, and switches the wheel to size. Limit this reset to visual settings so it preserves writing and interaction preferences. [Button](../desktop/renderer/settings.mjs#L211) · [Reset implementation](../desktop/host/workspace-config.cjs#L221)

### 4. Medium — An approved book theme has no Remove control

The guide assigns theme removal to the user. Settings → Workspace offers **Approve** and **Decline** for pending themes. After approval, the user can select the theme but has no control to remove it. Expose the existing removal operation for installed book themes. [User guide](../desktop/guide/user-only.md) · [Theme controls](../desktop/renderer/settings.mjs#L119) · [Removal operation](../desktop/host/themes.cjs#L152)

### 5. Medium — Voice replay limits appear in call modes that ignore them

When memory is enabled, Settings → Voice shows **Spoken turns replayed to the voice** and **Characters per replayed turn** for every call mode. Only Codex-opened calls use those limits. Adam’s realtime and separate-speech modes use the briefing limits. Show the replay controls only when Codex opens the call. [Controls](../desktop/renderer/settings.mjs#L533) · [Codex replay](../desktop/voice/codex-backend.cjs#L447) · [Realtime briefing](../desktop/voice/realtime-backend.cjs#L157) · [Separate-speech briefing](../desktop/voice/pipeline-backend.cjs#L142)

### 6. Medium — Stored conversations can be cleared before their contents can be inspected

The guide says the user can see everything stored in Settings → Voice. The pane lists individual notes, but shows only a count and date for the conversation beside **Clear conversation**. Let the user expand and read the stored entries before deciding whether to clear them. [Documented workflow](../desktop/guide/memory-and-context.md#L19) · [Memory pane](../desktop/renderer/settings.mjs#L613)

### 7. Resolved — Search displays the chapter and follows the passage after reflow

Page numbers restart in each chapter. Multi-chapter results now show the chapter number and title alongside the page number. Opening a text match resolves the logical block ID and character offset against the current layout. [Result rendering](../desktop/renderer/search.mjs) · [Search and navigation](../desktop/host/canvas-write.cjs)

### 8. Medium — Page numbers are detached from the columns where the page starts and ends

The original renderer laid out one selected page across the visible columns. The footer independently packed every page number in the chapter into a wrapping row. Its highlighted number identifies the selected page, but its position gives no indication of where that page starts or ends on the canvas. The renderer now places the current page number beneath the right edge of its last column. Check its alignment after changing the page width or column count, and when a long chapter makes the navigation wrap. [Page layout](../desktop/renderer/main.mjs#L1666) · [Footer buttons](../desktop/renderer/main.mjs#L1266) · [Footer layout](../desktop/renderer/canvas.css#L93)

### 9. Resolved — Helpers can follow page references and read projected pages

A dispatched helper could find a passage with `canvas.search` and receive its page ID, but its grants omitted the host's cross-chapter page reader. The worker now has `page.read` to read that page by ID while the user stays on their current page. [Worker tools](../desktop/host/workspace.cjs#L133) · [Cross-chapter page read](../desktop/host/canvas-write.cjs#L352)

For a spoken or dispatched reference to a page number, use the captured view described below. An Electron check exercises an overflow paragraph, a pinned panel, and a page turn. A broker test switches chapters before admitting the helper and checks that it reads the original passage.

### 10. Open — The page menu mixes placement, book management and agent operations

Right-clicking blank space offers manual helper dispatch and opens Processes as a placed panel. Recording and book import also appear on content menus despite having existing feature-specific entry points. Opening Activity should let the user inspect work without modifying the chapter. Remove Terminal from the shared **Add here** entries. Verify that right-clicking blank space, text, an image, a formula or a table offers no terminal launcher. Verify import from the book menu, recording in the browser overlay, and helper dispatch through the agent. [Current page menu](../desktop/renderer/main.mjs) · [Proposed action placement](project-structure-plan.md#actions-offered-on-the-page)

### 11. Open — Workflow recording occupies canvas space

Use a temporary browser overlay for the demonstration. Verify both a fresh URL and an already-open browser session. Compare chapter order, panel placements and page flow before, during and after capture. Stopping should return focus and leave the recording available for review. [Browser lifecycle](../desktop/host/browser.cjs) · [Recording tools](../desktop/host/browser-recordings.cjs)

## Verification

The review traced renderer controls to their host or voice-backend implementations. The appearance reset was reproduced against a temporary settings store. All 15 existing workspace-config and key-binding tests passed. Interactive Electron verification remains open.

## Agreed architecture for book content and retrieval

Format 2 stores ordered chapter blocks in SQLite. An embedded panel has a reference block and a separate widget record. The editor and helper read a connection-local page projection. [Current schema](../desktop/host/book-store.cjs#L16) · [Current layout](../desktop/renderer/main.mjs#L1666)

### A chapter owns its blocks

Store one row per block. A text block is a paragraph or a section authored as a unit. A heading, list item, table, image, or embedded widget or panel can each be a block. Inline formatting and links stay in the text runs inside their block. Table cells and their contents stay together in the table payload.

| Record | Identity and ownership |
|---|---|
| Book | A stable ID, a title, a revision, and the selected chapter ID. |
| Chapter | A stable ID, a title, an order in the book, and a reading position identified by block ID and text offset. |
| Block | A stable ID, an owning chapter ID, a position in chapter order, a kind, and its content or resource reference. A deliberately positioned block can carry placement information. |
| Widget | A stable ID with its configuration, live state, and subscriptions. An embedded widget block refers to it. Pinning the widget to the workspace keeps the same instance. |

### Click anywhere to write, then paginate automatically

A page is a view of chapter content. Its boundaries depend on the viewport, typography, columns, and space occupied by widgets. The same layout supplies the footer with each page number and its column boundary (issue 8).

- Clicking existing text places the caret at that character. Clicking writable blank space on any page places a provisional caret at the clicked position. The user can also turn to a fresh blank page and click there while the preceding page still has room. Exploring blank space creates no content.
- The first typed character creates a block at the clicked position in reading order. Record deliberate placement relative to the surrounding flow and available writing area. Enter starts a new paragraph.
- A paragraph or section keeps one block ID. At a column or page boundary, prefer a break between sentences. Leave the sentences that fit in place and carry the first sentence that overflows to the next usable region in reading order. When that region is on the next page, turn the view with the typing caret and preserve its text offset.
- Measure each sentence against the space left by pins. If even a fresh page with the same pins has no region tall enough for that sentence, allow it to continue across regions at a wrapped line boundary. Apply the same fallback to a long sentence still being typed. As long as a line fits, writing can advance without repeated empty page turns.
- Resizing, changing type size, and printing compute new page boundaries. Bookmarks and helper links use block IDs and text offsets. A request for “page 3” resolves against the current view. PDF export paginates against the paper size and print settings.

Acceptance example: start a three-sentence paragraph near the bottom of page 2. If two sentences fit and the third fits on page 3, only the third moves and typing continues there. A link to any of the three sentences still resolves through the original block ID and text offset. Repeat with a sentence taller than the largest free region and verify that it continues across a line boundary.

### Pinned objects reserve space on every displayed page

Today Pin gives a panel workspace placement, so the renderer includes it on every page of the book. A wide panel reserves slots in adjacent columns. The flow algorithm can shift its displayed top to fit other content and permits overlap when wide panels cannot fit. The voice card has a separate shape-aware wrapping path. The geometry report lists measured items, but its available-space summary counts only the space below the lowest item in each column. [Pin control](../desktop/renderer/main.mjs#L1464) · [Wide panel placement](../desktop/renderer/main.mjs#L1728) · [Geometry report](../desktop/renderer/main.mjs#L1896)

Resolve each pinned object's position and size for the current viewport before laying out chapter blocks. Reserve its footprint across every column it intersects, on every displayed page. A block spanning two columns needs the same uninterrupted vertical interval in both. Ordinary content can use the space above or below a pin and the space in unaffected columns, subject to chapter reading order. Preserve the voice card's existing ability to wrap text along its contour.

Use the same free regions for pagination, clicks in writable space, and helper placement suggestions. Recompute them on pin, unpin, drag, resize, content-height change, or viewport change. Verify with a panel pinned halfway down columns 2–3: turn a page, type until a sentence flows to the next page, then resize to one column and unpin. The pin keeps one identity, text stays outside its displayed footprint, and unpinning releases that space on the other pages.

### Book resources and history

Keep resources such as connections, utilities, credentials, themes, libraries, and retained files at book scope. Give them stable, typed references so several blocks can refer to the same resource. Keep the storage appropriate to each resource, including the wallet for credentials and the file table for bytes. History records such as helper runs, source changes, and voice turns can refer to their subjects and results through the same address system. [Current book contents](../desktop/host/LIBRORUM-FORMAT.md#L24)

### Retrieval and navigation

- **Search** defaults to page content. A hit includes a typed reference, a snippet, and a readable location with the chapter and page where applicable (issue 7). Explicit scopes can extend search to resources or history. Apply permissions before returning snippets.
- **Read** follows a hit to its authorized content. A helper can read a matching block, its neighbors, or the blocks visible on a requested page while the user's current view stays in place (issue 9).
- **List** enumerates children in order, such as a chapter's blocks. **Go to** explicitly navigates the user's view.

A request for “page 3” binds the page number to the chapter and revision captured for the request. The implemented `read.page` returns the logical block IDs, text ranges and excerpts, table cells, image descriptions, panel IDs, and pinned objects separately. `read.block` follows a hit to the complete logical paragraph in the same capture. The displayed page uses renderer measurements. Other pages use the chapter's current projection. The renderer measures the chapter again when the viewport, typography or panel footprint changes. [Tool contract](../desktop/guide/reading.md)

When migrating existing books to block rows, preserve block IDs and concatenate pages in chapter order, carrying forward deliberate placements and widget state. Verify those properties by opening, editing, moving, undoing, and exporting a migrated book. Extend typed references across resource and history readers incrementally, and measure search on representative books before choosing an index.

## Implementation and verification

Format 2 separates logical paragraphs from the fragments displayed on screen. Only authored starts and stable passage addresses survive closing the book. Unmarked boundaries in older books are retained during migration. Single-page export keeps its visible excerpt. Chapter and book PDF export use paper pagination.

The Electron chapter-flow check clicks low in blank space, verifies that the click alone leaves the document intact, types across several pages, and widens the viewport. It checks the resulting text, caret and first-line position, undoes and redoes the typing, and verifies a two-column pin across page turns. Printing the chapter before and after the resize produces the same A4 page count. The page-reference check reads an offscreen excerpt before turning to it. Migration tests cover rich-text runs, old fragment addresses, reading position, embedded widgets and pinning. [Chapter storage](../desktop/host/chapter-blocks.cjs) · [Layout](../desktop/renderer/chapter-flow.mjs) · [Electron checks](../desktop/test/electron-check.cjs)


Helper edits gather all fragments of a targeted paragraph before replacing, erasing or moving it. Embedded panels use the nearest measured passage in their column when placed. Its logical block ID and character offset persist with the panel and determine its page after reflow. The book-followups Electron check exercises these behaviors after a viewport resize.
