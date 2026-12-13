# The Adam book file (.librorum)

A book is the whole workspace: its document and everything Adam keeps for it. On disk it is one
file, a SQLite database used as Adam's own application file format, with the extension `.librorum`.
A user can copy, back up or move a book as that one file and open it from anywhere (book menu, Open a
.librorum file…). The code is `librorum-file.cjs`; keep this description in step with it.

## Identification and versions

- `PRAGMA application_id` is `0x484C4942` ("HLIB"); a sealed book begins with `HARNESS-LIBRORUM`
  (below). These are the only marks read: a SQLite file with any other application id is refused as
  `NOT_A_LIBRORUM`; so is any file that is not SQLite and not a sealed book. Both marks are
  historical: the project was called Harness when the format was made ("HLIB" is Harness
  librorum), and they are kept so that every book ever written still opens.
- `PRAGMA user_version` is the format version (now 10). A book in a newer format is refused as
  `NEWER_FORMAT` ("update Adam to open it"). An older one is migrated in place when it is opened
  for writing: `MIGRATIONS` in `librorum-file.cjs` is a numbered list, and each step runs in its own
  transaction and sets `user_version` to its number when it commits. A failed step rolls back and
  leaves the file as it was (`MIGRATION_FAILED`). Read-only import and inspection also understand older versions and leave the source file untouched. The next format change is one more
  entry in that list, with a line here.
- Format 2 (2026-12-07): a chapter is one text. The `page` table of format 1 (a row per page:
  `id, chapter_id, position, blocks`) is gone; each chapter row holds `blocks`, all of the
  chapter's blocks in order, and `cuts`, where that list is cut into pages. The step copies every
  chapter's pages over, reads them back, compares them with the rows and only then drops the
  rows; nothing is joined or dropped. An Adam older than this change refuses a format 2 book.
- Format 3 (2026-12-07): flowing text. The window works its pages out itself, so the cuts that
  the page-by-page layout made are dropped (`chapter-flow.cjs`): the two halves of a paragraph
  that layout split are one block again, a cut stays only where a page begins with a title, the
  empty lines that ended a dropped page go, and a widget that was on a page gets
  `placement.blockId`, the block that page began with. `chapter.block_id` is new: the block the
  reader is at. From here on a cut is a page break that was asked for.
- Format 4 unifies both chapter layouts. A format 2 book already using ordered block rows keeps those rows, its aliases, widget anchors and reading offsets. Books with JSON chapter text migrate to ordered block rows in chapter order and retain their page breaks and current block.
- Format 5 stores one definition and its author settings per widget resource. The placement IDs, block references and live-entry IDs survive upgrading.
- Format 6 (2026-12-09): pages go. A chapter is its `block` rows in order and nothing else: the `anchor` column (where each page the window once had began, and a row with no body for an empty one) is dropped with those rows, as are the `panelRef` rows that only repeated where a widget was, `content_alias`, and `chapter.page_id`, `reading_block`, `reading_offset`. A page is what the user's window shows at once and is worked out there. A widget on the text keeps its chapter in `widget.chapter_id` (instead of `page_id`) and is anchored to a block (`placement.blockId`): the one it had, else the block its old passage or anchor named, else the first block of the page it was on. The reader's place is `chapter.block_id`. A chapter left with no text gets an empty line.
- Format 7 (2026-12-09): canvases. A chapter is one or more canvases, each a run of its blocks laid out on its own; a block says which it is in (`canvas` in its body; none for the first). `chapter.canvases` keeps each canvas's own layout. In a canvas with separate columns a block also says which column it is in (`region`, 1 for the first; none: the column of the block before it) and may say where it stands there (`at`, a share of the column's height from its top, 0 to 1). In a canvas that is a grid (`grid` in its layout) a node may say where it stands across (`cell`: `col`, `colSpan`) and down (`at`, a share of the page's height); a panel's are in its placement. Any block may scale its content (`scale`), and a panel (`placement.scale`).
- Within format 7 (2026-12-10): a panel on a canvas with separate columns may say the column it is in and where its top is (`placement.region`, `placement.at`), as a block does (`region`, `at`); in a grid it has `placement.cell` and `placement.at`. With neither it is in its block's column, under it. No migration: an older book has none of them.
- Within format 7 (2026-12-10, later the same day): one kind of page. A canvas is its text and the nodes put somewhere on it, and no longer has separate columns or a grid. A free node says where it stands: `place` (`x`, `w`: shares of the page's width, 0 to 1) and `at` (its top, a share of the page's height); a block has them in its body, a panel in its placement. With no `place` it is in the text, at its place in the order. A free node may be turned and mirrored (`turn`: whole degrees, -179 to 180; `flip`: `h`, `v` or `hv`), and a free block of text may set its text in columns of its own (`columns`, 2 to 4). A canvas's layout in `chapter.canvases` keeps how many columns its text is set in (`columns`), where its text block stands when it does not fill the page (`frame`: `x`, `w`, `at`, `h`, shares of the page) and its own spacing. A run of text may name a size and a font (`size`, `font`). No migration: what an older canvas placed by column (`region`) or by cell (`cell`), with `separate`, `grid` and `tracks` in its layout, is read as the place it was and written as `place` when it is next moved.
- Format 8 (2026-12-11): a block keeps when it was made and when its content last changed (`block.created_at`, `block.edited_at`, milliseconds since 1970). They are columns beside the body, not part of it. A block from before format 8 has neither until it is edited, which sets `edited_at` only. Moving a block changes neither.
- Within format 8 (2026-12-12): text blocks. A page's text is in text blocks, each a node with a box. The canvas's own (`frame` in `chapter.canvases`) holds every block in no other. A block with a `place` is a text block of one; blocks that share `text` (an id in their bodies) are one text block, in the chapter's order, and its box (`place`, `at`, `columns`, `turn`, `flip`) is kept with the first of them only. All of a text block is in one canvas. No migration: an older book has no `text`, and its free blocks are text blocks of one as they are.
- Format 9 (2026-12-12): pages of blocks. A chapter is its pages, and a page is a canvas of blocks
  that each stand where they were put; nothing flows and the page has no columns (a text block may be
  set in columns of its own) (`books/to-nodes.cjs`, the rules in `canvas/blocks/nodes.mjs`). New tables: `book_page`, a row
  per page, and `node`, a row per block on a page, with its place. A `block` row's body names the
  node it is in (`node`). `chapter.view_page` is new: the page the reader is at. `chapter.block_id`
  and `chapter.canvases` are dropped. The step lays each chapter out once:
  - each canvas becomes a page, and as many more pages after it as its text needs;
  - the text that flowed is laid down the page in text blocks, one under another, and goes on to a
    new page when the page is full; a paragraph taller than a page is cut at the end of a line;
  - a block or a widget that stood free keeps its place (`x − 0.5`, `at − 0.5`, its width) where
    that is clear of the others, and goes in free room otherwise;
  - a widget on a page becomes a node of its own, with the widget row's id, where it stood in the
    text; its placement keeps `kind: 'page'` and loses `blockId`, `flow`, `rank` and every column,
    cell and top. A pinned widget loses its old columns too;
  - `canvas`, `text`, `columns`, `span`, `region`, `cell`, `place`, `at`, `turn`, `flip`,
    `column`, `top` and `logicalId` go from block bodies (`turn` and `flip` move to the node, and a text block's `columns` too);
  - the reader's block becomes the page that holds it;
  - a chapter that held only one empty line gets no page.
  Heights are estimated from the text and the book's type; the window measures and keeps them the
  first time it shows a page. An Adam older than this change refuses a format 9 book.
- Format 10 (2026-12-12): a widget stays in the book when its last view is closed. The triggers
  that deleted its `widget_resource` row with its last placement are dropped. A text block holds
  tables and displayed formulas among its paragraphs (as format 9 allowed, a table or formula
  block of its own stays valid). An Adam older than this change refuses a format 10 book.
- The `meta` table repeats what a book says about itself: `id`, `title`, `created`, `format`, and
  `written_by` (the app version that last opened it for writing).

## Tables

| Table | Holds | Written by |
| --- | --- | --- |
| `meta` (key, value) | the book's id, title, created, format, written_by | librorum-file.cjs |
| `documents` (name, body JSON, modified) | settings and small state, one row each: `wallet`, `apis`, `connections`, `mcp-servers`, `sharing`, `models`, `permissions`, `triggers`, `schedules`, `widget-types`, `workspace-config`, `design-templates` (the design templates the user saved, where a page's text blocks stand and how each is set, and the book's default template), `widget-libraries` (index), `browser-recordings` (index), `imports` (where imported assets came from), `voice-helper-thread` (the provider thread the voice helper last used), `call-sessions` (the provider sessions kept for a call that is going on: removed when it ends, and by the next Adam that opens the book if this one was stopped) | the modules that own them, through `documents(db).of(name)` |
| `files` (path, bytes, size, sha256, modified) | kept files: `results/…` (large tool results), `browser-har/<session>.har`, `browser-har/recordings/<id>.har`, `widget-libraries/<name@version>/<file>`, `themes/<name>.css` (the book's own themes) and `themes/pending/<name>.css` (themes offered and waiting for the user's approval) | results.cjs, browser.cjs, browser-recordings.cjs, widget-libraries.cjs, themes.cjs |
| `book` (id, title, revision, chapter_id, created, modified) | the document's one row: its revision and the chapter showing | book-store.cjs |
| `chapter` (id, position, title, view_page) | chapters in order, with the page the reader is at in each (`view_page`, a `book_page` id) | book-store.cjs |
| `book_page` (id, chapter_id, position, settings) | the pages of each chapter, in order (`position`); a page's number is its place in its chapter. `settings` is JSON for what a page sets of its own, or null. A page with nothing on it is not kept | book-store.cjs |
| `node` (id, chapter_id, page, position, body) | the blocks on the pages, one per row: `page` is the `book_page` id it is on, and the JSON body is the rest of the node: `type` (`text`, `image`, `table`, `math` or `widget`), `x`, `y`, `width`, `height`, and `turn`, `flip`, `scale`, `minHeight`, and a text node's own `fontSize` (pixels at the reference size) and `columns` (2 to 4) when set. `x` and `y` are its top-left corner and y grows downwards; (0, 0) is the middle of the page, and the page runs from −0.5 to 0.5 on both axes; `x` and `width` are shares of the page's width, `y` and `height` of its height. No two nodes of a page overlap, and none passes the page's edge. A widget node's id is its `widget` row's id. `position` is only the order the rows are kept in: reading order is worked out from the places (top to bottom, then left to right) and stored nowhere | book-store.cjs, nodes.mjs |
| `block` (chapter_id, position, id, body, created_at, edited_at) | what the nodes hold: one block per row, keyed by chapter and stable block id. The JSON body is a block (rich-text runs, an image, a formula, code or a table) and the node it is in (`node`). A text node holds a run of paragraphs, headings, list items, code, tables and displayed formulas, in `position` order; an image node holds exactly one block, and so does a table or formula node of a book written before format 10; a widget node holds none | chapter-blocks.cjs |
| `widget` | One row per placed panel: one on a page is in a chapter (`chapter_id`, `placement.kind: 'page'`) and has a node of the same id that holds its place; one pinned to the view (`placement.kind: 'workspace'`) is in none, and keeps its place in its placement (`x`, `y`, `width`, `height`, in the same units as a node; the window writes the height back). It stands over every page, and the nodes of every page make way for it. For interactive widgets, `extra.widgetId` identifies the shared resource and defaults to the row ID for older books. The placed_widget view joins each placement to its single widget_resource definition and author settings. Removing the last placement keeps that resource: the widget stays in the book and can be placed again (`widget.mount { widgetId }`, *New ▸ Widget*). The live source entry is keyed by resource ID and the book stores current values directly in live_entries. Import reads the source book’s current entry, falling back to legacy row state. The destination consumes that state transactionally before creating defaults and clears the transfer copy. | book-store.cjs |
| `live_events`, `live_entries`, `live_batches`, `live_source_meta`, `live_keys`, `live_content`, `live_managed_cursor`, `live_occurrences` | the live store: the signal journal, source projections, content kept for references, the store's own key, the occurrences of schedules (see `sources/SOURCES.md`) | sources/store.js, sources/signals.js, sources/connectors, schedules.js |
| `voice_turns`, `voice_notes`, `voice_calls`, `voice_events` | the voice transcript, the voice's memory notes, the tools each call started with, and the events of calls as their sessions sent them (for looking into a call afterwards; no model reads them) | voice-memory.cjs |
| `page_changes` | what each save of the document took away and put in its place, as Markdown, with when, whose change it was and the chapter: the latest 4,000, so that text a change removed can be found and written back (`sessions.history`) | page-history.cjs |
| `context_links` | files and folders linked to the conversation's context (paths, not contents) | context-links.cjs |
| `trigger_events` | deduplication of wake-listener signals and legacy trigger receipts | triggers.cjs |
| `trigger_subscription` | cursor for each source with enabled rules. Reopening resumes from the last delivered event. Disabling the last rule forgets that source cursor. | triggers.cjs |
| `trigger_delivery` | rule and journal occurrence receipt, pending event payload and assigned wake command ID. Reopen checks agent admission before retrying interrupted dispatch. Completed receipts drop their payload. | triggers.cjs |
| `orchestration_calls`, `orchestration_events`, `orchestration_claims`, `orchestration_workers` | ordered helper inbox, Mitosis batch ownership and outcome, acknowledged coordinator decision and worker receipts including fork parent and log position | orchestrator.cjs |
| `runs`, `run_log`, `actions` | helper runs, their full logs, the AHP action journal | agents.cjs |

Each module creates its own tables (`CREATE TABLE IF NOT EXISTS`) in the same database; the format
migrations own `meta`, `documents`, `files` and the document rows.

### Pages

A page is a stored canvas: a `book_page` row, and the `node` rows on it. A page has no shape of its own: the window that shows it gives it one, and type scales with the page by the side it is smaller on (text is its size on a page 1,600 pixels wide and 1,000 high). A text block's height is the one last measured, in the window that showed it. Nothing is stored in pixels.

A node's width is set when it is placed or resized; its height is its content's. The window measures each node and writes its height back. A node grows downwards only, down to the page's foot and never past it. Until a window has measured it, a node's height is estimated from its text and the book's type. A node whose content does not fit under it is drawn clipped, with a mark, and is not moved or rewritten.

No two nodes of a page overlap, and none lies under a pinned widget: what is in the way makes way. When a node is put or moved somewhere, or grows, or a widget is pinned or its pin moved or resized, each node in conflict moves to the nearest place on its page with room for it, on whichever side; one with no room left goes to the next page (made if there is none), as near the same place as there is room, and that page's nodes make way in turn. Nothing comes back by itself when the room is free again. A node with no place given goes in free room on its page, and when there is none, on the next page. A page is stored once something is put on it, and a save drops pages with no node. The rules are in `canvas/blocks/nodes.mjs`, shared by the host and the window. Exporting a chapter or book to PDF goes page by page, and within a page in reading order.

### Kept files: served from the book, or written out

Kept files are read from the `files` table. Where a program outside Adam needs a real path, the
file is written out ("materialised") into the book's runtime folder, `<runtime>/files/<path>`, and
that copy goes when the book closes. The path inside the book is always a forward-slash relative
path and is never changed; only the copy's file name is made valid for the platform it is written
on (on Windows `:*?"<>|`, `%`, trailing dots and spaces and device names such as `CON` are
written as `%XX`, and two names that differ only in case get files of their own). A protected book
held in memory (below) writes nothing out: the handle's `file` is `null` and the content is read
through `result.read` / `result.search` / the browser tools instead.

- a large result (`results/`): materialised when it is kept, because the handle tells an agent with
  a shell where to grep it; `result.read` and `result.search` answer from the book.
- an HTTP Archive or a workflow recording (`browser-har/`): materialised when its path is handed out
  (`browser.har`, `browser.sessions`, `browser.recordings`); entries are read from the book.
- widget libraries (`widget-libraries/`): served to widget frames by the `adam-widget:` protocol
  straight from the book, checked against their hash each time; never materialised.

## Journal mode and integrity

While a book is open Adam holds it with `locking_mode=EXCLUSIVE` and `journal_mode=WAL`,
`synchronous=FULL`. The exclusive lock keeps the WAL index in process memory, so there is no `-shm`
file, and a second Adam (or another tool) cannot open the book at the same time (`BUSY`).
Closing runs `wal_checkpoint(TRUNCATE)` and switches to `journal_mode=DELETE`, so **a closed book is
exactly one file** that passes `PRAGMA integrity_check` and that any SQLite tool reads. A crash leaves
a `-wal` file beside the book; the next open folds it back in. "Save a copy…" uses `VACUUM INTO`,
which copies a consistent snapshot of an open book.

The same holds on Windows: SQLite's exclusive lock there is a mandatory `LockFileEx` lock, so a
second Adam gets `BUSY` as on Linux (not yet confirmed by hand on Windows). A book in a synced folder
(OneDrive, Dropbox, a network share) works while one machine has it open, because the exclusive
lock needs no `-shm`; but a sync client may copy the file mid-write or upload a `-wal` left by a
crash without its book, so keep open books outside synced folders and copy them in when closed.

### Portability between Linux and Windows

A `.librorum` file is the same bytes on both: no path inside it depends on the platform (kept-file
paths are forward-slash, book ids are UUIDs, titles are text), the SQLite format is
byte-order-independent, and a sealed book's header and cipher are platform-neutral. A book sealed on
Linux carries a WAL-mode SQLite header (the seal is a snapshot of the open WAL database); where the
book is opened in memory (Windows) that header is read as a rollback-journal database, which is what
SQLite does when it leaves WAL mode. `desktop/books/book-portability.test.cjs` checks a book made under
Linux conventions opening under Windows conventions and back.

## The library

The library of a project folder is `<app state>/libraries/<folder key>/library.json`: the list of book
files (id, file, title, protected, created, modified, last opened) and which one is current. Books
made here sit beside it as `<id>.librorum`; a book opened from elsewhere stays where it is. A listed file
that has gone missing stays listed, marked missing. Nothing else of any book is kept in the app's
state folder.

## Protected books

SQLite here has no encryption of its own (`node:sqlite`, no SQLCipher), so a protected book on disk is
the same SQLite file inside a sealed envelope (`book-crypto.cjs`):

```
"HARNESS-LIBRORUM\0\1" | header length (uint32 BE) | header JSON | IV (12) | GCM tag (16) | ciphertext
```

The header is plaintext so that Adam recognises the file without the password:
`{ v: 2, cipher: "aes-256-gcm", kdf: { name: "scrypt", N, r, p, salt }, book: { id, title, format } }`.
Version 2 is the only header version read; an envelope with any other is not a sealed book.
It is authenticated (the whole prefix is the cipher's additional data): a changed title, salt or
scrypt cost fails like a wrong password. The key is derived once at unlock (scrypt, N = 2^16, r = 8,
p = 1) and kept in memory while the book is open; it is zeroed when the book closes or locks. A wrong
password and a damaged file give the same answer, "Wrong password", and nothing else.

While a protected book is open its decrypted database is never a file on disk. Where it is depends
on whether the runtime folder is memory-backed (`platform.cjs` `runtimeBases`):

| platform | runtime folder | decrypted database while open |
|---|---|---|
| Linux with `$XDG_RUNTIME_DIR` or `/dev/shm` | that tmpfs, `adam-<hash of the state folder>/<book id>/` | `book.sqlite` in the runtime folder (memory) |
| Windows; Linux or macOS without a tmpfs | the user's temporary folder (`%TEMP%`, on disk) | an in-memory SQLite database in Adam's process (`deserialize` / `serialize`); nothing decrypted is written to the runtime folder, and kept files are not written out |

Either way a protected book's temporary tables and sorts stay in memory (`temp_store=MEMORY`), and
what remains is what the OS does with memory: swap on Linux, the page file and the hibernation file
on Windows may hold pages of it; encrypted swap / BitLocker cover those. The access report states
which row applies. It is sealed back to its `.librorum` file:

- shortly after changes (the open database is polled every 2 s for new changes),
- on lock, on switching to another book, on quit, and when its password changes.

A seal takes a consistent snapshot with SQLite's online backup API (never a copy of a live WAL file;
a book held in memory is serialized instead),
encrypts it with a fresh IV, writes it to a temporary file beside the book, flushes it and renames it
over the book. So a crash leaves the previous sealed version or the new one, never a torn file, and
loses at most the changes since the last seal (a few seconds). On Windows the rename is retried for
up to a second when a virus scanner or the indexer holds the book open. A crash leaves the decrypted
copy in the runtime folder on Linux (memory-backed storage, gone at logout or reboot), and nothing
decrypted on Windows (it was in the process's memory); the next start wipes every
runtime folder whose owning process is gone, because the key died with that process and the copy
cannot be sealed again.

For scale, measured on a desktop machine with an NVMe disk (Node 24, real scrypt cost): sealing an open book of 40 MiB took
108 ms (backup 29 ms, encryption 38 ms, the rest writing and flushing), holding the event loop for at
most 23 ms; 81 MiB took 187 ms with a 46 ms stall (the encryption of the whole snapshot is one
synchronous call). The seal at close took 99 ms (40 MiB); unlocking (scrypt and decryption) about
160 ms; setting a password on a 40 MiB book 254 ms.

What a protected book does **not** cover is listed in `OUTSIDE` in `books-host.cjs` and in the
access report: the library's list (title, protected flag, path, times), the sealed header, exports
the user saved, process memory while open, the user-level app profile (the Codex sign-in profile
with Codex's own logs; the Claude CLI's sign-in and own logs; voice settings; the app window's
Chromium profile), what goes to model providers or into the project folder, and disk blocks from
before the book was protected.

A book without a password keeps its conversations with the providers so they can continue: each
helper run's Codex thread (a plaintext rollout in the Codex profile, `CODEX_HOME/sessions/…/
rollout-<time>-<threadId>.jsonl`) or Claude Code session (`~/.claude/projects/<folder>/<id>.jsonl`,
a folder of the same name beside it, and `file-history/<id>`, `tasks/<id>`, `session-env/<id>`,
`todos/<id>-*.json`), recorded on the run as `providerSession`. The voice call starts an ephemeral Codex thread on each connection. Its recap comes from the book. Older books can contain a legacy `voice-helper-thread` ID used for cleanup.
None of that is inside the book. When a password is set (or changed), and when a protected book is
deleted, every session the book stored an id for is deleted where the provider keeps it
(`provider-sessions.cjs`): Codex threads through the app-server's own `thread/delete`, which finds a
thread's rollout by id wherever Codex keeps it; Claude Code sessions by deleting exactly the paths
above named by the session id (the CLI has no per-session delete; `claude purge` would delete the
user's own sessions in that folder too). Nothing else in those folders is touched. The ids are then
cleared from the runs and the helper-thread record, so nothing tries to resume them, and the user is
told the outcome (how many were removed, and each that could not be, by provider, id and run). From
then on a protected book keeps none: its runs use ephemeral Codex threads and Claude Code with
`--no-session-persistence`, decided on every completion, and its voice helper an ephemeral thread; a
completion stopped while its thread was being made deletes that thread again. What the providers
keep elsewhere (Codex's own logs and indexes, the Claude CLI's logs) is not reached this way. The embedded browser's sessions use
in-memory Chromium partitions that are cleared when a session closes, so they leave nothing on disk.
