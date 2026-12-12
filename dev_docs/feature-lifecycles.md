# Adam feature inventory and lifecycles

This inventory describes what someone can do with an open book and what has to happen for it to work. A book includes its settings, credentials, signals, history, connections and running services as well as its visible pages. The working tree reviewed is based on commit `85743fc` and includes its local chapter and pagination changes.

**Evidence.** Desired behavior comes from the [guide/index.md](../desktop/guide/index.md), the [recorded UX decisions](issues.md) and the [editable design discussion](project-structure-plan.md). The traces below follow current implementation files and consumers. Proposed behavior is identified where it diverges. Related commands are grouped under the outcome they serve. A link to an Electron check identifies its coverage; the verification section records which checks ran in this investigation.

## Desired features

### Open and maintain a book

- [01. Open, switch and close a workspace](#feature-01)
- [02. Protect a book and manage provider-side history](#feature-02)
- [03. Copy, migrate and import book data](#feature-03)
- [04. Inspect capabilities and invoke tools as a caller](#feature-04)
- [05. Read the product guide in the app](#feature-05)

### Arrange, edit and retrieve canvas content

- [06. Create, navigate and reorder chapters](#feature-06)
- [07. Write and edit rich blocks](#feature-07)
- [08. Write a block, and what is in the way makes way](#feature-08)
- [09. Move, resize and pin placed objects](#feature-09)
- [10. Undo, redo and reconcile concurrent edits](#feature-10)
- [11. Resolve shortcuts, gestures and context menus](#feature-11)
- [12. Search placed content and navigate to a match](#feature-12)
- [13. Read a page as the user meant it](#feature-13)
- [14. Find resources and history throughout a book](#feature-14)
- [15. Export a selection, page, chapter or book](#feature-15)
- [16. Configure appearance, spelling, keys and themes](#feature-16)

### Display live information and interact through widgets

- [17. Show a source as a panel](#feature-17)
- [18. Compose widgets and maintain their live state](#feature-18)
- [19. Respond to widget actions](#feature-19)
- [20. Run custom widget scripts and approved libraries](#feature-20)
- [21. Point to work and display the voice card](#feature-21)

### Bring data into the book and distribute changes

- [22. Discover sources, read snapshots and follow changes](#feature-22)
- [23. Inspect local files, Git, CI and process state](#feature-23)
- [24. Connect feeds and ingest mail](#feature-24)
- [25. Run a persistent connector and ingest custom records](#feature-25)
- [26. Inspect the change journal and poll with a cursor](#feature-26)
- [27. Watch a source during a voice call](#feature-27)
- [28. Wake a subscriber on a signal](#feature-28)
- [29. Propose and enable event-driven assistant work](#feature-29)
- [30. Schedule work or record a timed occurrence](#feature-30)

### Talk, delegate and retain context

- [31. Choose models and verify provider access](#feature-31)
- [32. Start, control and end a voice call](#feature-32)
- [33. Run a signed-in Codex voice session](#feature-33)
- [34. Run realtime or separate hearing/thinking/speaking](#feature-34)
- [35. Interpret corrections, cancellations and follow-ups](#feature-35)
- [36. Dispatch and follow helper assignments](#feature-36)
- [37. Diagnose failures and read large results](#feature-37)
- [38. Remember conversations and link working context](#feature-38)
- [39. Follow another host’s sessions](#feature-39)
- [40. Inspect prompt-cache usage](#feature-40)

### Execute, integrate and share

- [41. Run a command with an explicit owner and approval](#feature-41)
- [42. Use an interactive terminal](#feature-42)
- [43. Manage credentials and enforce allowed uses](#feature-43)
- [44. Browse and inspect a web session](#feature-44)
- [45. Record a workflow, approve a contract and run a utility](#feature-45)
- [46. Use external MCP tools from the book](#feature-46)
- [47. Share selected book resources with outside clients](#feature-47)
- [48. Install and verify a release](#feature-48)

## Feature lifecycles

### Open and maintain a book

<a id="feature-01"></a>

#### 01. Open, switch and close a workspace

Work in one book within a project folder, with all book-owned work scoped to the open book.

**Lifecycle.** Launch resolves the project folder and library. A user opens a book; the app opens its database and constructs the workspace services. Switching or locking first closes that workspace: new calls are refused, live work is stopped, subscriptions are released and only then can another book take over. Listing and renaming have narrower agent-facing routes.

**Consumers and constraints.** The footer and book menu control the active book. Every canvas, call, helper, connector and client consumes its lifetime. A helper cannot switch away from its own assignment.

**Dependencies.** Project-folder selection → library metadata → open-book session → workspace constructor → disposal of services and database.

**Implementation.** [app/settings.cjs](../desktop/app/settings.cjs) · [books/library.cjs](../desktop/books/library.cjs) · [books/books-host.cjs](../desktop/books/books-host.cjs) · [app/workspace.cjs](../desktop/app/workspace.cjs)

**Product reference.** [guide/books.md](../desktop/guide/books.md)

**Related checks.** [books/books-host.test.cjs](../desktop/books/books-host.test.cjs)

<a id="feature-02"></a>

#### 02. Protect a book and manage provider-side history

Seal a book with a password and control copies of its conversations kept outside the file.

**Lifecycle.** The user sets a password; the host closes active work, gathers provider session references and attempts their removal. It seals the book image. Unlock opens a working database in a protected runtime location; sealing and close retain the protected image. Failed provider cleanup and wrong passwords have distinct outcomes. Ordinary exports and project files have separate lifetimes.

**Consumers and constraints.** The user owns lock and unlock. The book session, library and provider clients participate; agents observe a closed or locked workspace.

**Dependencies.** User-only book controls → crypto and platform runtime storage → database image → provider-session purge for the book’s known IDs.

**Implementation.** [books/book-crypto.cjs](../desktop/books/book-crypto.cjs) · [books/book-session.cjs](../desktop/books/book-session.cjs) · [agents/providers/provider-sessions.cjs](../desktop/agents/providers/provider-sessions.cjs)

**Product reference.** [guide/books.md](../desktop/guide/books.md) · [guide/user-only.md](../desktop/guide/user-only.md)

**Related checks.** [books/book-portability.test.cjs](../desktop/books/book-portability.test.cjs) · [agents/providers/provider-sessions.test.cjs](../desktop/agents/providers/provider-sessions.test.cjs)

<a id="feature-03"></a>

#### 03. Copy, migrate and import book data

Move an entire book or bring selected resources into another without losing their identities and relationships.

**Lifecycle.** A full copy takes the book as a unit. Selective import opens the source for reading, inventories supported kinds, lets the user choose, copies into the destination and reopens it. Import excludes conversation history, run logs and recordings. Opening an older format goes through migration of chapter content, anchors and reading positions.

**Consumers and constraints.** The user initiates copies and imports; chapter, widget, theme, library and connection readers consume the resulting destination records. Import interrupts work in the destination book.

**Dependencies.** Format/version recognition → chapter and asset readers → chosen import kinds and conflict handling → destination write/reopen.

**Implementation.** [books/book-import.cjs](../desktop/books/book-import.cjs) · [books/book-store.cjs](../desktop/books/book-store.cjs) · [books/librorum-file.cjs](../desktop/books/librorum-file.cjs) · [books/books-host.cjs](../desktop/books/books-host.cjs)

**Product reference.** [guide/books.md](../desktop/guide/books.md)

**Related checks.** [books/librorum-file.test.cjs](../desktop/books/librorum-file.test.cjs)

<a id="feature-04"></a>

#### 04. Inspect capabilities and invoke tools as a caller

Let each actor discover what it can do and run an operation with the right authority.

**Lifecycle.** The workspace registers named operations with schemas and grants. An attachment or UI entry identifies its caller. The command handler validates arguments and authority, runs the operation with cancellation and records timed-out operations for status lookup. The original actor is carried through nested commands. Administrator controls also have user-only entry paths.

**Consumers and constraints.** Settings shows access reports. Voice, helpers, widget authors and external clients have different capabilities; shell approval and sharing apply additional checks.

**Dependencies.** Caller identity and current grants → command descriptor and validation → executable handler → cancellation/status registry.

**Implementation.** [access/access.cjs](../desktop/access/access.cjs) · [access/commands.cjs](../desktop/access/commands.cjs) · [runtime/cancel.cjs](../desktop/runtime/cancel.cjs) · [app/workspace.cjs](../desktop/app/workspace.cjs)

**Product reference.** [guide/access.md](../desktop/guide/access.md) · [guide/user-only.md](../desktop/guide/user-only.md) · [guide/troubleshooting.md](../desktop/guide/troubleshooting.md)

**Related checks.** [access/access.test.cjs](../desktop/access/access.test.cjs) · [integrations/local-api.test.cjs](../desktop/integrations/local-api.test.cjs)

<a id="feature-05"></a>

#### 05. Read the product guide in the app

Give the user and participating agents the same inspectable description of the tools and workflows.

**Lifecycle.** Guide topics ship as Markdown. The guide service enumerates topic names; guide.list returns the catalogue and guide.read resolves a validated name and reads the topic on demand. A missing topic yields a lookup failure.

**Consumers and constraints.** People read the guide directly; assistants and clients with the guide tools request only the topics they need. The guide loader relies on packaged files existing at runtime.

**Dependencies.** Packaged guide directory → topic name validation → filesystem read → workspace guide registration.

**Implementation.** [guide/guide.cjs](../desktop/guide/guide.cjs) · [packaging/build.cjs](../desktop/packaging/build.cjs)

**Product reference.** [guide/index.md](../desktop/guide/index.md) · [guide/overview.md](../desktop/guide/overview.md) · [guide/tutorial.md](../desktop/guide/tutorial.md)

**Related checks.** [guide/guide.test.cjs](../desktop/guide/guide.test.cjs)

### Arrange, edit and retrieve canvas content

<a id="feature-06"></a>

#### 06. Create, navigate and reorder chapters

Keep a stable reading order and return to the intended passage after changing chapters.

**Lifecycle.** Footer actions or chapter tools resolve a chapter by ID or number. Chapter creation, rename and moves update the book; opening restores its reading position and projects its content for the window. Moving content between chapters changes ownership. Deleting a chapter is user-only and removes associated contents.

**Consumers and constraints.** Footer, editor, import/export and page-reading tools consume the ordered chapters. Concurrent moves can supply the revision they were based on.

**Dependencies.** Chapter order and stable IDs → book store/revision → renderer footer and page projection.

**Implementation.** [books/chapters.mjs](../desktop/books/chapters.mjs) · [canvas/views/moves.mjs](../desktop/canvas/views/moves.mjs) · [books/books-commands.cjs](../desktop/books/books-commands.cjs) · [books/book-store.cjs](../desktop/books/book-store.cjs)

**Product reference.** [guide/chapters-and-pages.md](../desktop/guide/chapters-and-pages.md)

**Related checks.** [books/books-commands.test.cjs](../desktop/books/books-commands.test.cjs)

<a id="feature-07"></a>

#### 07. Write and edit rich blocks

Author paragraphs, headings, lists, tables, code, formulae and images as stable blocks.

**Lifecycle.** The editor translates DOM edits into block runs. An agent’s canvas.write translates Markdown into the same content model. Tables hold cell runs; formulae retain TeX; images carry data. Saving validates content and revision, records logical chapter blocks and publishes the change. A helper replacing a split paragraph resolves its fragments again on retry.

**Consumers and constraints.** People edit via keyboard, pointer or paste. Search, page readers, KaTeX, syntax highlighting and exporters consume the saved data. A stale write needs an updated view.

**Dependencies.** Markdown/inline-run parser or DOM editor → validated block payload → revisioned SQLite save → canvas.updated; viewport renderers handle maths and code.

**Implementation.** [canvas/blocks/document.mjs](../desktop/canvas/blocks/document.mjs) · [canvas/blocks/page-blocks.mjs](../desktop/canvas/blocks/page-blocks.mjs) · [canvas/editing/canvas-write.cjs](../desktop/canvas/editing/canvas-write.cjs) · [canvas/blocks/canvas.cjs](../desktop/canvas/blocks/canvas.cjs) · [canvas/editing/logical-edit.cjs](../desktop/canvas/editing/logical-edit.cjs) · [canvas/blocks/chapter-blocks.cjs](../desktop/canvas/blocks/chapter-blocks.cjs)

**Product reference.** [guide/writing.md](../desktop/guide/writing.md)

**Related checks.** [test/editing-check.cjs](../desktop/test/editing-check.cjs)

<a id="feature-08"></a>

#### 08. Write a block, and what is in the way makes way

Start a block on a page and type; what is under it makes way, down to the page's foot.

**Lifecycle.** A click on bare page makes a text block there when a line fits. Typing grows the block downwards only, and blocks in its way make way (`makeWay`: each to the nearest place on its page with room, else to the next page, made if there is none, where that page's blocks make way in turn). Text that would pass the page's foot does not go in, and a paste or an agent's write puts in what fits and reports the rest (`notWritten`). A write with no position goes in free room on the page (`freeSpot`), else on the next page; a write given an overlapping position is placed there and reports which blocks moved. Places are shares of the viewport with the origin at the page's centre, and type scales with the viewport, so only the window's aspect ratio changes heights. The model is in [block-canvas-contract.md](block-canvas-contract.md).

**Consumers and constraints.** The typist, footer, `page.read` free room and type, widget and panel placement, and the page-reference reader all apply one rule set (`canvas/blocks/nodes.mjs`). The host checks a write against estimated heights when no window has measured the page.

**Dependencies.** Click geometry and type metrics → free room and making way (`nodes.mjs`) → stored nodes and their blocks → measured height written back.

**Implementation.** [canvas/blocks/nodes.mjs](../desktop/canvas/blocks/nodes.mjs) · [canvas/layout/canvas-places.cjs](../desktop/canvas/layout/canvas-places.cjs) · [app/window/main.mjs](../desktop/app/window/main.mjs) · [canvas/blocks/chapter-blocks.cjs](../desktop/canvas/blocks/chapter-blocks.cjs) · [canvas/layout/page-reference.cjs](../desktop/canvas/layout/page-reference.cjs)

**Product reference.** [guide/writing.md](../desktop/guide/writing.md) · [guide/keys-and-gestures.md](../desktop/guide/keys-and-gestures.md)

**Related checks.** [test/electron-check.cjs](../desktop/test/electron-check.cjs)

<a id="feature-09"></a>

#### 09. Move, resize and pin placed objects

Place blocks and panels anywhere on a page, with what is in the way making way, and pin panels to the view.

**Lifecycle.** A drag, resize or `canvas.place` sets a node's x, y and width; it keeps that place, and the nodes it would lie over make way (`makeWay`); only a place off the page is refused. Nothing comes back by itself. Height follows content. A panel on a page is a widget node with the panel's id. A pinned panel belongs to the view and stands over every page across turns as an obstacle: pinning, moving or resizing it makes the blocks of every page make way, which reduces the canvas. Nothing comes back on unpin.

**Consumers and constraints.** Editor, widgets, source panels, terminal/browser views, the voice card and agents choosing free space. Existing storage uses block references and separate panel/widget records; the single placement model in the plan is a target.

**Dependencies.** Node and panel IDs → node places and pin obstacles (`nodes.mjs` makeWay) → measured heights → layout and geometry reports.

**Implementation.** [canvas/layout/panel-layout.cjs](../desktop/canvas/layout/panel-layout.cjs) · [canvas/layout/canvas-places.cjs](../desktop/canvas/layout/canvas-places.cjs) · [canvas/layout/placements.mjs](../desktop/canvas/layout/placements.mjs) · [canvas/layout/guides.mjs](../desktop/canvas/layout/guides.mjs) · [canvas/views/moves.mjs](../desktop/canvas/views/moves.mjs) · [canvas/views/edges.mjs](../desktop/canvas/views/edges.mjs) · [canvas/blocks/nodes.mjs](../desktop/canvas/blocks/nodes.mjs)

**Product reference.** [guide/panels.md](../desktop/guide/panels.md)

**Related checks.** [test/layout-check.cjs](../desktop/test/layout-check.cjs)

<a id="feature-10"></a>

#### 10. Undo, redo and reconcile concurrent edits

Let the user reverse editing steps while preserving selection and other actors’ work.

**Lifecycle.** The renderer groups local edits into history steps, captures selection and submits revisioned saves. Undo/redo reapplies the relevant change and restores a caret when possible. Refused saves or incoming edits require reconciling with the current model. Cross-block formatting and multi-line paste should behave as coherent editing steps.

**Consumers and constraints.** User editing commands and the focused canvas consume history; a terminal or dialog may own its own undo. The tutorial describes undoing an assistant change while the keys guide describes user-only history. Resolve that product discrepancy against the history behavior before promising either contract.

**Dependencies.** Before/after model diff and selection capture → scoped in-memory history → revision-aware edit queue. Changing chapter, locking or reloading clears the stack.

**Implementation.** [canvas/editing/history.mjs](../desktop/canvas/editing/history.mjs) · [canvas/views/settle.mjs](../desktop/canvas/views/settle.mjs) · [app/window/main.mjs](../desktop/app/window/main.mjs)

**Product reference.** [guide/tutorial.md](../desktop/guide/tutorial.md) · [guide/keys-and-gestures.md](../desktop/guide/keys-and-gestures.md)

**Related checks.** [canvas/editing/history.test.mjs](../desktop/canvas/editing/history.test.mjs) · [test/undo-check.cjs](../desktop/test/undo-check.cjs)

<a id="feature-11"></a>

#### 11. Resolve shortcuts, gestures and context menus

Apply an available action to the intended cell, selection, chapter, block or blank position.

**Lifecycle.** A key event is normalized against the book’s bindings; current handlers decide whether the focused surface owns it. Right-click handlers read pointer target and selection, build entries and invoke editing or workspace actions. The terminal keeps its ordinary Find key. The page menu currently checks a noncollapsed selection before inspecting the clicked table/block.

**Consumers and constraints.** Editor, chapter selector, settings, menus, terminals and embedded browser all consume input. Desired routing captures IDs and ranges, preserves a selection clicked inside, and acts on the newly clicked target outside it. This is a proposed interaction contract.

**Dependencies.** Book key settings and platform modifiers → focus or pointer target → feature action → handler and permission check where needed.

**Implementation.** [ui/keys.mjs](../desktop/ui/keys.mjs) · [app/window/main.mjs](../desktop/app/window/main.mjs) · [books/chapters.mjs](../desktop/books/chapters.mjs) · [canvas/search/search.mjs](../desktop/canvas/search/search.mjs) · [canvas/blocks/page-blocks.mjs](../desktop/canvas/blocks/page-blocks.mjs)

**Product reference.** [guide/keys-and-gestures.md](../desktop/guide/keys-and-gestures.md)

**Related checks.** [test/keys-check.cjs](../desktop/test/keys-check.cjs)

<a id="feature-12"></a>

#### 12. Search placed content and navigate to a match

Find a passage across chapters and navigate explicitly even after the layout changes.

**Lifecycle.** Typing in the search bar debounces canvas.search. The host searches chapter content, produces locations and snippets, and returns matches without navigating. A page filter selects text and panels on the requested page. Workspace pins are searchable without a page filter. Picking a hit invokes canvas.goto with the destination chapter and either a widget placement or a logical passage offset. The destination opens and the target is highlighted.

**Consumers and constraints.** Keyboard users, voice search and dispatched helpers share the operation. Current-page text alone cannot answer a book-wide query. A helper can read a match without taking over the user’s window.

**Dependencies.** Search bar/voice alias → workspace command registry → canvas.search → logical hit → optional canvas.goto.

**Implementation.** [canvas/search/search.mjs](../desktop/canvas/search/search.mjs) · [canvas/search/query.cjs](../desktop/canvas/search/query.cjs) · [canvas/editing/canvas-write.cjs](../desktop/canvas/editing/canvas-write.cjs) · [agents/voice/voice-tools.cjs](../desktop/agents/voice/voice-tools.cjs) · [app/workspace.cjs](../desktop/app/workspace.cjs)

**Product reference.** [guide/reading.md](../desktop/guide/reading.md)

**Related checks.** [canvas/editing/canvas-write.test.cjs](../desktop/canvas/editing/canvas-write.test.cjs) · [test/electron-check.cjs](../desktop/test/electron-check.cjs) (panel-search)

<a id="feature-13"></a>

#### 13. Read a page as the user meant it

Resolve “page 3” against the view associated with a voice request or helper assignment.

**Lifecycle.** Capture chapter, revision, projection and available geometry when admitting the request. read.page returns ordered visible excerpts, logical IDs, fragment offsets and pins. read.block follows an excerpt to the complete logical block. Measured visible geometry and offscreen chapter projections are distinguished; later page turns should leave the captured answer stable.

**Consumers and constraints.** Voice and delayed helpers use the captured reader. An owner call resolves the current view at invocation. Page export and navigation have their own scopes.

**Dependencies.** Invocation/assignment context → captured chapter revision and optional geometry → pageReference → visible slices or complete logical block.

**Implementation.** [canvas/layout/page-reference.cjs](../desktop/canvas/layout/page-reference.cjs) · [app/workspace.cjs](../desktop/app/workspace.cjs) · [canvas/layout/chapter-flow.mjs](../desktop/canvas/layout/chapter-flow.mjs)

**Product reference.** [guide/reading.md](../desktop/guide/reading.md)

**Related checks.** [canvas/layout/page-reference.test.cjs](../desktop/canvas/layout/page-reference.test.cjs) · [books/books-host.test.cjs](../desktop/books/books-host.test.cjs)

<a id="feature-14"></a>

#### 14. Find resources and history throughout a book

Find chooses pages, resources, helper sessions, conversations, changes or retained results. Selecting a page hit navigates to it. Reading another hit keeps the chapter in place.

**Lifecycle.** The renderer and authorized assistants call `book.search`. Each scope uses the corresponding reader's grant. Shared-client reads pass through the sharing scope, and worker session visibility follows the run tree. Each result carries a book ID and a typed reference. `book.readHit` validates the book and checks the caller's current grant again before resolving the reference. Credential search uses names only.

**Implementation.** [Book search](../desktop/books/book-search.cjs) · [Find](../desktop/canvas/search/search.mjs) · [Book-switch and retrieval checks](../desktop/books/books-host.test.cjs)

**Product reference.** [guide/reading.md](../desktop/guide/reading.md) · [guide/memory-and-context.md](../desktop/guide/memory-and-context.md) · [guide/access.md](../desktop/guide/access.md)

<a id="feature-15"></a>

#### 15. Export a selection, page, chapter or book

Publish authored content as Markdown, standalone HTML or PDF.

**Lifecycle.** Menu or document.export resolves the requested scope. A text selection captures logical block IDs and UTF-16 offsets and rechecks the selected content before export. The formatter serializes blocks and table cells; HTML embeds content and renders maths as MathML. Electron presents a save dialog and uses a hidden print window for PDF. A page export uses its projected excerpt; chapter/book print uses paper pagination. Cancel returns control without a chosen output.

**Consumers and constraints.** User chooses the destination; permitted tools request an export. Live interactive panels are omitted. Exported files live outside the book and its password protection.

**Dependencies.** Scope and projection → format serializer and KaTeX for maths → save dialog or Electron PDF print → external file.

**Implementation.** [canvas/export/selection.mjs](../desktop/canvas/export/selection.mjs) · [canvas/export/export.cjs](../desktop/canvas/export/export.cjs) · [canvas/export/export-window.cjs](../desktop/canvas/export/export-window.cjs) · [canvas/export/export.mjs](../desktop/canvas/export/export.mjs)

**Product reference.** [guide/export.md](../desktop/guide/export.md)

**Related checks.** [canvas/export/export.test.cjs](../desktop/canvas/export/export.test.cjs)

<a id="feature-16"></a>

#### 16. Configure appearance, spelling, keys and themes

Keep editable per-book preferences and apply them to the window and widgets.

**Lifecycle.** Settings or workspace.configure validates changes and persists them. The renderer reapplies typography, keys, spelling and layout. A proposed stylesheet goes to pending until the user approves it; approved themes restyle the app and widget frames. Reopening restores the book’s preferences. Appearance reset scope and removal of approved themes are recorded UX issues.

**Consumers and constraints.** Writers, widget authors, key handling, layout measurement and Electron spell checking. OS dictionaries, theme validation, CSS tokens and host privileges sit on this path.

**Dependencies.** Book settings and approved assets → validation → renderer styles, OS spelling and shortcut routing → live layout.

**Implementation.** [app/workspace-config.cjs](../desktop/app/workspace-config.cjs) · [ui/themes.cjs](../desktop/ui/themes.cjs) · [app/window/settings.mjs](../desktop/app/window/settings.mjs) · [ui/spelling.mjs](../desktop/ui/spelling.mjs) · [ui/theme.mjs](../desktop/ui/theme.mjs)

**Product reference.** [guide/themes.md](../desktop/guide/themes.md) · [guide/keys-and-gestures.md](../desktop/guide/keys-and-gestures.md)

**Related checks.** [ui/themes.test.cjs](../desktop/ui/themes.test.cjs)

### Display live information and interact through widgets

<a id="feature-17"></a>

#### 17. Show a source as a panel

Show a filtered list or count of source entries at a place in the canvas.

**Lifecycle.** panel.open receives a source ID, fields and optional filters or ordering. The canvas retains the placement and configuration. Mounting the view acquires a subscription, projects the current entries, and redraws on changes. Unmounting releases the view subscription. Another view can continue reading the source.

**Consumers and constraints.** Users view counts and lists; agents place panels; sources supply rows. Source lifetime and polling may depend on subscriber demand. Closing the view does not delete the source definition.

**Dependencies.** Source catalogue and placement → renderer view factory → snapshot/delta projection → teardown on unmount.

**Implementation.** [canvas/layout/layout.cjs](../desktop/canvas/layout/layout.cjs) · [canvas/views/panels.mjs](../desktop/canvas/views/panels.mjs) · [sources/subscriptions.mjs](../desktop/sources/subscriptions.mjs) · [sources/projection.mjs](../desktop/sources/projection.mjs) · [sources/store.js](../desktop/sources/store.js)

**Product reference.** [guide/panels.md](../desktop/guide/panels.md) · [guide/sources.md](../desktop/guide/sources.md)

<a id="feature-18"></a>

#### 18. Compose widgets and maintain their live state

Place a reusable interactive form, table, chart or checklist in the book.

**Lifecycle.** widget.create validates the spec and source fields and returns a widget ID and placement ID. widget.mount adds another placement. Reads combine the placement, definition and shared values. A widget.set or user interaction commits one live entry, which refreshes every view. Closing the final placement removes the live entry. Copy preserves the book database. Import reads the source live entry and stages it under the destination resource ID. Startup seeds any missing values from legacy or imported rows before reconciling placements.

**Consumers and constraints.** Widget builder, user, assistant, bound source and cross-book import. Replacing the widget structure and ticking a field go through different paths. An explicit matching panel ID makes creation retryable.

**Dependencies.** Widget ID, author and spec → independent canvas placements plus a shared SQLite live entry → direct copy, or import with remapped widget IDs.

**Implementation.** [widgets/widgets.cjs](../desktop/widgets/widgets.cjs) · [widgets/widget-rows.cjs](../desktop/widgets/widget-rows.cjs) · [canvas/views/panels.mjs](../desktop/canvas/views/panels.mjs)

**Product reference.** [guide/widgets.md](../desktop/guide/widgets.md)

**Related checks.** [widgets/widgets-create.test.cjs](../desktop/widgets/widgets-create.test.cjs) · [widgets/widget-rows.test.cjs](../desktop/widgets/widget-rows.test.cjs) · [books/book-import.test.cjs](../desktop/books/book-import.test.cjs) · [test/electron-check.cjs](../desktop/test/electron-check.cjs) (widget-placements)

<a id="feature-19"></a>

#### 19. Respond to widget actions

Let a click or field change report an answer or call a permitted workspace operation.

**Lifecycle.** An element event selects a declared method, resolves arguments from item/state/event, runs its steps and may update state or report a response. widget.await follows responses since a timestamp. A press can appear as a widget.responded change and an assistant note. A saved widget type supplies methods to later instances.

**Consumers and constraints.** User interaction, waiting helper, voice call and other event subscribers. A method executes with its author’s available tools; approval controls are user-owned.

**Dependencies.** Event binding and method → author principal → workspace command or state patch → recorded response and waiting consumers.

**Implementation.** [widgets/widget-actions.cjs](../desktop/widgets/widget-actions.cjs) · [widgets/widgets.cjs](../desktop/widgets/widgets.cjs) · [canvas/views/panels.mjs](../desktop/canvas/views/panels.mjs)

**Product reference.** [guide/widgets.md](../desktop/guide/widgets.md) · [guide/widget-scripts.md](../desktop/guide/widget-scripts.md)

**Related checks.** [widgets/widget-actions.test.cjs](../desktop/widgets/widget-actions.test.cjs)

<a id="feature-20"></a>

#### 20. Run custom widget scripts and approved libraries

Allow custom drawing and interaction within a bounded frame that follows the book’s theme.

**Lifecycle.** A widget declares a script and optional pinned library versions. A request to install a library waits for user approval; approved bytes and hashes are kept in the book. A frame loads those files, receives state and size, and uses the bridge for permitted calls or subscriptions. Removal or integrity failure prevents dependent code loading; unmount releases listeners.

**Consumers and constraints.** Widget author, user approving code, sandboxed script and renderer. Dependencies include the widget protocol, integrity validation and shared theme styles. Scripts get their own DOM and cannot fetch data directly from the network.

**Dependencies.** User approval → pinned library bytes/hash → sandboxed frame → scoped bridge, shared CSS and resize reporting.

**Implementation.** [widgets/widget-frame.cjs](../desktop/widgets/widget-frame.cjs) · [widgets/widget-libraries.cjs](../desktop/widgets/widget-libraries.cjs) · [ui/style-classes.cjs](../desktop/ui/style-classes.cjs) · [widgets/libraries-pane.mjs](../desktop/widgets/libraries-pane.mjs) · [canvas/views/panels.mjs](../desktop/canvas/views/panels.mjs)

**Product reference.** [guide/widget-scripts.md](../desktop/guide/widget-scripts.md) · [guide/widget-libraries.md](../desktop/guide/widget-libraries.md)

**Related checks.** [test/libraries-check.cjs](../desktop/test/libraries-check.cjs)

<a id="feature-21"></a>

#### 21. Point to work and display the voice card

Show the user what the assistant is attending to while keeping nearby text legible.

**Lifecycle.** A helper or voice operation addresses a block or panel. A transient UI effect reaches the renderer, which resolves the target and highlights, focuses or selects it. Voice events drive the listening eye, activity log and card state. The card floats over the page: dragging or resizing it moves no text. Ending the call or releasing a view clears transient listeners.

**Consumers and constraints.** User, voice call and cooperating helpers. Effects can be acknowledged and some can expire; durable canvas edits use a separate path. A rectangular pin reserves room on every page; the voice card reserves none.

**Dependencies.** Canvas target IDs → transient effect delivery → DOM attention/pointing state. Voice activity and measured card bounds also feed rendering.

**Implementation.** [agents/voice/attention.mjs](../desktop/agents/voice/attention.mjs) · [agents/voice/pointing.mjs](../desktop/agents/voice/pointing.mjs) · [agents/voice/voice-state.mjs](../desktop/agents/voice/voice-state.mjs) · [agents/voice/voice-eye.mjs](../desktop/agents/voice/voice-eye.mjs) · [sources/store.js](../desktop/sources/store.js)

**Product reference.** [guide/panels.md](../desktop/guide/panels.md)

**Related checks.** [test/voice-eye-check.cjs](../desktop/test/voice-eye-check.cjs)

### Bring data into the book and distribute changes

<a id="feature-22"></a>

#### 22. Discover sources, read snapshots and follow changes

Expose current state, availability and an ordered account of what changed to authorized consumers.

**Lifecycle.** A producer registers a source and field catalogue. A batch applies entry changes and journals events transactionally. A reader requests a snapshot or subscribes with a scoped cursor. It receives snapshot/event/checkpoint or reset frames and projects local state. Obsolete cursors reset after retention; authorization changes can end delivery. The host transfers MessagePorts for window subscriptions.

**Consumers and constraints.** Panels, widgets, assistant tools, triggers, voice watches and external clients. Polling, shared subscriptions, cursor retention and live-only effects differ from durable data. A stale source retains its last good entries.

**Dependencies.** Source schema and scope → SQLite entries/journal → authorization, selector and cursor → subscription transport and client projection.

**Implementation.** [sources/store.js](../desktop/sources/store.js) · [sources/subscriptions.mjs](../desktop/sources/subscriptions.mjs) · [sources/projection.mjs](../desktop/sources/projection.mjs) · [app/electron/preload.cjs](../desktop/app/electron/preload.cjs)

**Product reference.** [sources/SOURCES.md](../desktop/sources/SOURCES.md) · [guide/sources.md](../desktop/guide/sources.md)

**Related checks.** [sources/sources.test.js](../desktop/sources/sources.test.js)

<a id="feature-23"></a>

#### 23. Inspect local files, Git, CI and process state

Expose project activity as records that a person or assistant can display and inspect.

**Lifecycle.** File/Git adapters inspect the configured project folder and normalize paths, changes and branches. Enabling CI adds workflow runs via the signed-in gh CLI. Managed process and session events update the processes source. Long diffs or other content can be read through returned references. Polling failures become source status; later refresh can recover.

**Consumers and constraints.** Source panels, changes search, widgets and agents. Requires folder access, Git for repository metadata, optional GitHub credentials for CI, and process producers for run state.

**Dependencies.** Project path and native tools → adapters → normalized source entries; the process projector also depends on agent/command lifecycle events.

**Implementation.** [sources/connectors/adapters.js](../desktop/sources/connectors/adapters.js) · [sources/connectors/managed-projector.js](../desktop/sources/connectors/managed-projector.js) · [agents/providers/providers.cjs](../desktop/agents/providers/providers.cjs) · [sources/connectors/connections.cjs](../desktop/sources/connectors/connections.cjs)

**Product reference.** [guide/sources.md](../desktop/guide/sources.md)

**Related checks.** [sources/sources.test.js](../desktop/sources/sources.test.js)

<a id="feature-24"></a>

#### 24. Connect feeds and ingest mail

Keep external articles and messages available as book data.

**Lifecycle.** A connection specifies a feed URL or Maildir. Source adapters normalize feed entries; mailbox ingestion copies messages and bodies into the book. Optional consumption removes mail from the upstream folder after ingestion. Reconnection reuses the saved configuration, and a missing Maildir can degrade the connection while stored messages remain readable.

**Consumers and constraints.** Inbox/feed panels, widgets, assistants and enabled rules. Network availability, file access and message identity affect refresh. User removal and temporary disconnection are distinct operations.

**Dependencies.** Feed parser or Maildir ingestion → connection record → book-owned entries and kept bodies → snapshots and status.

**Implementation.** [sources/connectors/connections.cjs](../desktop/sources/connectors/connections.cjs) · [sources/connectors/mailbox.cjs](../desktop/sources/connectors/mailbox.cjs) · [sources/connectors/adapters.js](../desktop/sources/connectors/adapters.js)

**Product reference.** [guide/sources.md](../desktop/guide/sources.md)

**Related checks.** [sources/connectors/mailbox.test.cjs](../desktop/sources/connectors/mailbox.test.cjs) · [sources/connectors/connections.test.cjs](../desktop/sources/connectors/connections.test.cjs)

<a id="feature-25"></a>

#### 25. Run a persistent connector and ingest custom records

Let an approved external program refresh a book-owned data source independently of a voice call.

**Lifecycle.** A command connection proposes a command, optional credentials and recurrence. User approval starts it under book ownership. The connector calls source.put through its limited local attachment to upsert/remove records and save its cursor; source.info retrieves that cursor on a later run. A persistent command can restart with backoff; periodic ones exit between runs. Editing command/credentials requires renewed approval.

**Consumers and constraints.** Custom integration author, Settings, source panels, triggers and polling agents. Requires the process runtime, wallet grants and local socket bridge. Book close stops the process; approved definition and source records survive reopening.

**Dependencies.** Saved command and approval → book-owned child tree → narrow socket attachment → batch ingestion plus checkpoint → restart/backoff.

**Implementation.** [sources/connectors/connections.cjs](../desktop/sources/connectors/connections.cjs) · [sources/connectors/book-sources.cjs](../desktop/sources/connectors/book-sources.cjs) · [shell/shell.cjs](../desktop/shell/shell.cjs) · [integrations/adam-call.cjs](../desktop/integrations/adam-call.cjs)

**Product reference.** [guide/sources.md](../desktop/guide/sources.md)

**Related checks.** [sources/connectors/book-sources.test.cjs](../desktop/sources/connectors/book-sources.test.cjs) · [test/connector-check.cjs](../desktop/test/connector-check.cjs)

<a id="feature-26"></a>

#### 26. Inspect the change journal and poll with a cursor

Let an agent or shared client ask what changed without holding a live UI subscription.

**Lifecycle.** A mutation or producer emits an event. changes.search finds recent matching changes. signals.poll waits or returns the next permitted events and a cursor so a tool-only client can continue. Retention and scope constrain replay. UI-only effects use their live delivery path.

**Consumers and constraints.** Assistants, shared MCP clients, status views and diagnostics. The journal tracks occurrences; current source rows answer what is true now. Looking up one is insufficient to reconstruct all uses of the other.

**Dependencies.** Producer and event scope → journal sequence and retention → authorized query/cursor → polling client.

**Implementation.** [sources/store.js](../desktop/sources/store.js) · [integrations/sharing.cjs](../desktop/integrations/sharing.cjs) · [canvas/editing/canvas-diff.cjs](../desktop/canvas/editing/canvas-diff.cjs) · [app/workspace.cjs](../desktop/app/workspace.cjs)

**Product reference.** [guide/sources.md](../desktop/guide/sources.md) · [guide/mcp-and-sharing.md](../desktop/guide/mcp-and-sharing.md)

**Related checks.** [sources/sources.test.js](../desktop/sources/sources.test.js) · [integrations/sharing.test.cjs](../desktop/integrations/sharing.test.cjs)

<a id="feature-27"></a>

#### 27. Watch a source during a voice call

Tell the active conversation when a selected source changes.

**Lifecycle.** sources.watch resolves the source and establishes a live subscription. Changes are batched into ADAM_SIGNAL notes; an inactive call increments the dropped count. sources.watches exposes status and delivery counts. Unwatch or workspace close releases timers and subscriptions.

**Consumers and constraints.** Voice assistant and user following an ongoing conversation. The watch has a different lifetime from the connector and does not start an idle assistant assignment.

**Dependencies.** Source subscription → short batching timer → active voice relay → counts and notes.

**Implementation.** [agents/voice/source-watch.cjs](../desktop/agents/voice/source-watch.cjs) · [app/workspace.cjs](../desktop/app/workspace.cjs) · [agents/voice/voice-tools.cjs](../desktop/agents/voice/voice-tools.cjs)

**Product reference.** [guide/sources.md](../desktop/guide/sources.md)

<a id="feature-28"></a>

#### 28. Wake a subscriber on a signal

Wake an interested listener when a publisher flags a qualifying signal.

**Lifecycle.** The publisher journals a wake-marked event. The book’s wake listener receives it, selects registered listeners, and can group a burst by session. A listener may supply its own wake callback or hand the signal to the assistant delivery path. A call.told signal has a call-specific listener. On close the subscription and pending work are released.

**Consumers and constraints.** Followed sessions, the orchestrating assistant and the active voice path. A general widget redraw only needs its source subscription; wake is a separate choice made by a subscriber.

**Dependencies.** Wake-marked event → listener type/predicate and coalescing → listener callback or assistant delivery.

**Implementation.** [agents/triggers/wake-listener.cjs](../desktop/agents/triggers/wake-listener.cjs) · [app/workspace.cjs](../desktop/app/workspace.cjs) · [sources/session-events.js](../desktop/sources/session-events.js)

**Product reference.** [guide/triggers-and-schedules.md](../desktop/guide/triggers-and-schedules.md)

**Related checks.** [agents/triggers/wake-listener.test.cjs](../desktop/agents/triggers/wake-listener.test.cjs)

<a id="feature-29"></a>

#### 29. Propose and enable event-driven assistant work

Save an instruction such as “investigate when CI fails” and let the user enable it.

**Lifecycle.** trigger.save validates an approved source, change types, filters and instruction; the definition starts disabled. Enabling installs a source subscription. Matching changes are claimed, batched and delivered to a call, the running wake turn’s inbox, or a new turn. Completion is recorded and Settings can show the outcome. Disable/close removes the listener.

**Consumers and constraints.** User, proposing agent, source producer, voice or wake route, trigger.inbox and Settings. Delivery identity combines the saved rule and journal event ID. Distinct failures with identical payloads each qualify. On reopen, managed deliveries reconcile against admitted commands. A voice handoff reserves its events before sending. If the receiver cannot confirm the handoff, history shows `unconfirmed` and recovery suppresses automatic redelivery. An explicit refusal before acceptance falls back to a managed turn.

**Dependencies.** Approved connector → persisted enabled condition → live subscription → claim and batch → voice relay or wake route → history.

**Implementation.** [agents/triggers/triggers.cjs](../desktop/agents/triggers/triggers.cjs) · [agents/triggers/wake-listener.cjs](../desktop/agents/triggers/wake-listener.cjs) · [app/workspace.cjs](../desktop/app/workspace.cjs) · [app/window/settings.mjs](../desktop/app/window/settings.mjs)

**Product reference.** [guide/triggers-and-schedules.md](../desktop/guide/triggers-and-schedules.md)

**Related checks.** [agents/triggers/triggers.test.cjs](../desktop/agents/triggers/triggers.test.cjs)

**Observed in this investigation.** A temporary SQLite store registered an authorized CI source. One enabled instruction matched updates whose status equaled `failed`. Four distinct batches for the same entry produced `ready → failed → ready → failed`, with time between changes for a turn to finish. A second subscriber observed all four statuses. The rule dispatched once; its history contained one start and one finish. The second failure had the same entry contents as the first. The existing test covers repeated delivery across restart. This fixture distinguishes that case from a later occurrence with identical contents. The assistant callback was a local stand-in.

<a id="feature-30"></a>

#### 30. Schedule work or record a timed occurrence

Run work at a UTC cron time, interval or one-time deadline while the book is open.

**Lifecycle.** A saved definition is registered on open. The scheduler records a stable due occurrence, claims queued work, records start, optionally dispatches a helper prompt or an enabled API program, and records the outcome. Deadlines, bounded concurrency, missed occurrences and interruption govern recovery. Closing stops timers and cancels active scheduled work through the owner path.

**Consumers and constraints.** Helpers, API utilities, journal readers and the user inspecting results. Current scheduled actions execute through the scheduler’s dispatch callback; general source-trigger matching only handles source.entry.changed. Publishing schedule.due already happens today.

**Dependencies.** Book definition and UTC time rule → occurrence identity and SQLite state → dispatch/deadline/cancellation → completion event.

**Implementation.** [schedules.js](../desktop/schedules.js) · [app/workspace.cjs](../desktop/app/workspace.cjs) · [api-programs/api.cjs](../desktop/api-programs/api.cjs)

**Product reference.** [guide/triggers-and-schedules.md](../desktop/guide/triggers-and-schedules.md)

**Related checks.** [sources/sources.test.js](../desktop/sources/sources.test.js)

### Talk, delegate and retain context

<a id="feature-31"></a>

#### 31. Choose models and verify provider access

Choose how call thinking, background helpers and wake turns run for this book.

**Lifecycle.** Settings loads provider readiness, available models and role routes. Codex and Claude use their CLI accounts; an API endpoint uses a wallet key. Starting a role resolves its route. A CLI may run its own tool loop or return text while Adam drives the loop; this changes available file tools, logs and retained sessions. Connection or authentication failure is reported by the provider.

**Consumers and constraints.** Voice backends, helpers, wake turns and user-only Settings. Provider-side files live outside the book. Known UX issue: the endpoint test can save settings before verification succeeds.

**Dependencies.** Saved role routes → CLI account or wallet-backed endpoint credentials → model adapter and tool exposure → diagnostics.

**Implementation.** [agents/providers/models.cjs](../desktop/agents/providers/models.cjs) · [agents/providers/provider-sessions.cjs](../desktop/agents/providers/provider-sessions.cjs) · [agents/providers/models.mjs](../desktop/agents/providers/models.mjs) · [wallet/wallet.cjs](../desktop/wallet/wallet.cjs)

**Product reference.** [guide/models.md](../desktop/guide/models.md)

**Related checks.** [agents/providers/models.test.cjs](../desktop/agents/providers/models.test.cjs)

<a id="feature-32"></a>

#### 32. Start, control and end a voice call

Use one card to establish a call, talk, mute and end it with the chosen voice backend.

**Lifecycle.** The user acts on the card or configured talk key. Media setup and preload IPC reach the session selector. The selected backend attaches its relay, emits call/activity events, and releases provider and media resources on end or startup failure. The system-wide shortcut uses native registration while enabled and is released on close.

**Consumers and constraints.** User, renderer card and log, assistant relay, memory and any child work. Microphone and speaker availability are runtime dependencies. The optional global shortcut also depends on OS support.

**Dependencies.** Media devices and key mode → preload bridge → voice session selector → chosen backend → UI events and teardown.

**Implementation.** [agents/voice/voice.mjs](../desktop/agents/voice/voice.mjs) · [agents/voice/media.mjs](../desktop/agents/voice/media.mjs) · [app/electron/preload.cjs](../desktop/app/electron/preload.cjs) · [agents/voice/session.cjs](../desktop/agents/voice/session.cjs) · [app/electron/global-talk.cjs](../desktop/app/electron/global-talk.cjs)

**Product reference.** [guide/models.md](../desktop/guide/models.md) · [guide/keys-and-gestures.md](../desktop/guide/keys-and-gestures.md)

**Related checks.** [agents/voice/voice-startup.test.cjs](../desktop/agents/voice/voice-startup.test.cjs)

<a id="feature-33"></a>

#### 33. Run a signed-in Codex voice session

Use an existing ChatGPT sign-in for a conversation with a workspace-aware thinking route.

**Lifecycle.** Start opens or reuses the Codex account/app-server path, negotiates the call and associates it with the book’s call session. Transcripts and tool handoffs reach the thinking route; its steps can be observed and call.report can send a message back to the voice. Ending or interruption detaches the relay and cleans up its app-server.

**Consumers and constraints.** Voice card, call journal, provider-backed thinking and the user hearing a reply. Needs signed-in Codex and functioning audio transport. Tests with stand-ins exercise routing separately from actual account and playback verification.

**Dependencies.** Codex executable/profile → account and realtime negotiation → call-session stream and thinking route → voice response.

**Implementation.** [agents/voice/codex.cjs](../desktop/agents/voice/codex.cjs) · [agents/voice/codex-backend.cjs](../desktop/agents/voice/codex-backend.cjs) · [agents/voice/call-session.cjs](../desktop/agents/voice/call-session.cjs) · [agents/voice/startup.cjs](../desktop/agents/voice/startup.cjs)

**Product reference.** [guide/models.md](../desktop/guide/models.md) · [guide/dispatch.md](../desktop/guide/dispatch.md)

**Related checks.** [agents/voice/codex-backend.test.cjs](../desktop/agents/voice/codex-backend.test.cjs) · [test/LIVE-CHECKS.md](../desktop/test/LIVE-CHECKS.md)

<a id="feature-34"></a>

#### 34. Run realtime or separate hearing/thinking/speaking

Allow a book to use a realtime API session or a pipeline with separate speech services.

**Lifecycle.** For realtime, Adam opens the endpoint session with the configured settings, negotiates audio and routes workspace tools or handoffs. In pipeline mode, microphone capture and turn detection yield an utterance, speech recognition produces text, a thinking route responds and synthesis plays the reply. Stop cancels or detaches the active backend. Provider errors can arise at different stages.

**Consumers and constraints.** Voice card, selected thinking model, transcript/memory, speech endpoint and user. Local speech services are possible for the pipeline. Text handoff success alone cannot establish that playback was audible.

**Dependencies.** Microphone and turn detection → realtime endpoint or recognition service → model/tool calls → audio output and teardown.

**Implementation.** [agents/voice/port/port-server.cjs](../desktop/agents/voice/port/port-server.cjs) · [agents/voice/port/connection.cjs](../desktop/agents/voice/port/connection.cjs) · [agents/voice/pipeline-backend.cjs](../desktop/agents/voice/pipeline-backend.cjs) · [agents/voice/media.mjs](../desktop/agents/voice/media.mjs) · [agents/voice/session.cjs](../desktop/agents/voice/session.cjs)

**Product reference.** [guide/models.md](../desktop/guide/models.md)

**Related checks.** [agents/voice/voice-backend.test.cjs](../desktop/agents/voice/voice-backend.test.cjs) · [test/voice-session-check.cjs](../desktop/test/voice-session-check.cjs)

<a id="feature-35"></a>

#### 35. Interpret corrections, cancellations and follow-ups

Let a person interrupt delegated work and continue or replace a prior request.

**Lifecycle.** A finalized human turn reaches the call backend and its tools. The assistant can dispatch, replace or cancel work according to the request. A follow-up can name an earlier dispatch. Active runs receive cancellation, the call updates its activity, and a terminal outcome can still be inspected.

**Consumers and constraints.** Speaker, voice backend, handoff desk and helper coordinator. Timing, turn ordering and already-started work affect which assignments remain eligible for cancellation.

**Dependencies.** Turn identity, order and transcript → handoff and assistant tools → dispatch or cancel → observed result.

**Implementation.** [agents/voice/call-session.cjs](../desktop/agents/voice/call-session.cjs) · [agents/helpers/coordinate.cjs](../desktop/agents/helpers/coordinate.cjs) · [agents/voice/handoff.cjs](../desktop/agents/voice/handoff.cjs) · [agents/voice/turn-tools.cjs](../desktop/agents/voice/turn-tools.cjs)

**Product reference.** [guide/dispatch.md](../desktop/guide/dispatch.md)

**Related checks.** [agents/voice/voice-session.test.cjs](../desktop/agents/voice/voice-session.test.cjs) · [agents/helpers/coordinate.test.cjs](../desktop/agents/helpers/coordinate.test.cjs)

<a id="feature-36"></a>

#### 36. Dispatch and follow helper assignments

Run background work with its own tools, identity, deadline and observable progress.

**Lifecycle.** Voice or a user action submits an assignment and captures relevant context, including a page reference. A managed run selects its provider, gets scoped tool access and journals its calls and progress. Follow/status can read it while running. At completion the attachment is revoked and a result is returned or delivered to voice; if the call is absent, delivery can wait for the next call.

**Consumers and constraints.** User, voice, orchestration, process panel and permitted shared clients. Closing the book cancels active runs. Following up can reuse the provider conversation under the book’s retention policy.

**Dependencies.** Captured context and grants → managed run store → provider plus scoped tools → journal → dispatch result or late delivery.

**Implementation.** [agents/helpers/coordinate.cjs](../desktop/agents/helpers/coordinate.cjs) · [agents/helpers/agents.cjs](../desktop/agents/helpers/agents.cjs) · [integrations/local-api.cjs](../desktop/integrations/local-api.cjs) · [agents/voice/voice-results.cjs](../desktop/agents/voice/voice-results.cjs) · [agents/helpers/session-view.cjs](../desktop/agents/helpers/session-view.cjs)

**Product reference.** [guide/dispatch.md](../desktop/guide/dispatch.md)

**Related checks.** [agents/helpers/helper-sessions.test.cjs](../desktop/agents/helpers/helper-sessions.test.cjs)

<a id="feature-37"></a>

#### 37. Diagnose failures and read large results

Inspect a run’s actual work and retrieve long outputs without rerunning the assignment.

**Lifecycle.** A run records stage, provider activity, tool calls and output. agent.diagnose summarizes the failure; agent.logs and agent.follow expose details. An oversized tool result is stored as kept book content and returned as a handle. result.read pages it, result.search locates matches and runtime materialization disappears when the book closes.

**Consumers and constraints.** Helpers deciding whether to retry, voice reporting an outcome, session views and authorized clients. Reading a finished result requires the book and relevant access, not an active provider process.

**Dependencies.** Run ID, journal and kept result files → scoped reads → range or search response. A temporary file path also depends on the open runtime directory.

**Implementation.** [agents/helpers/agents.cjs](../desktop/agents/helpers/agents.cjs) · [agents/helpers/session-view.cjs](../desktop/agents/helpers/session-view.cjs) · [agents/helpers/results.cjs](../desktop/agents/helpers/results.cjs) · [books/librorum-file.cjs](../desktop/books/librorum-file.cjs)

**Product reference.** [guide/dispatch.md](../desktop/guide/dispatch.md) · [guide/troubleshooting.md](../desktop/guide/troubleshooting.md)

**Related checks.** [agents/helpers/results.test.cjs](../desktop/agents/helpers/results.test.cjs)

<a id="feature-38"></a>

#### 38. Remember conversations and link working context

Carry useful facts and user-selected file references across calls and assignments.

**Lifecycle.** Conversation events and explicit notes are kept with the book. Startup builds a briefing from permitted history and settings; recall retrieves notes/turns. File/folder links store a path and metadata, can become missing, and are attached to a helper assignment. Removing a link leaves the external file intact. The user can clear history or notes.

**Consumers and constraints.** Voice, helpers, user Settings and file picker. Replay behavior depends on voice route. Settings shows replay limits for Codex-opened calls and lets the user inspect stored conversation entries before clearing them.

**Dependencies.** Book memory records and linked paths → startup limits and briefing → selected route and assignment context → user inspect/clear.

**Implementation.** [agents/memory/voice-memory.cjs](../desktop/agents/memory/voice-memory.cjs) · [agents/memory/context-links.cjs](../desktop/agents/memory/context-links.cjs) · [agents/voice/startup.cjs](../desktop/agents/voice/startup.cjs) · [agents/memory/context-links.mjs](../desktop/agents/memory/context-links.mjs)

**Product reference.** [guide/memory-and-context.md](../desktop/guide/memory-and-context.md)

**Related checks.** [agents/memory/voice-memory.test.cjs](../desktop/agents/memory/voice-memory.test.cjs) · [agents/memory/context-links.test.cjs](../desktop/agents/memory/context-links.test.cjs)

<a id="feature-39"></a>

#### 39. Follow another host’s sessions

Observe work owned by another AHP host in the local book’s session and signal views.

**Lifecycle.** A user-configured host connects over a local socket. The client initializes, follows remote sessions and translates committed actions to session events. The journal and process projection update, and selected wake-worthy events can reach a listener. Removing or closing the connection ends following; remote work remains owned by its host.

**Consumers and constraints.** Session tree, processes source, assistant and local user. Depends on AHP availability, host/session identity and replay deduplication.

**Dependencies.** User’s host selection → local socket/AHP client → event normalization → book journal and session projection.

**Implementation.** [integrations/ahp-follow.cjs](../desktop/integrations/ahp-follow.cjs) · [sources/session-events.js](../desktop/sources/session-events.js) · [sources/connectors/managed-projector.js](../desktop/sources/connectors/managed-projector.js) · [agents/helpers/session-view.cjs](../desktop/agents/helpers/session-view.cjs)

**Product reference.** [guide/dispatch.md](../desktop/guide/dispatch.md)

**Related checks.** [integrations/ahp-follow.test.cjs](../desktop/integrations/ahp-follow.test.cjs) · [test/sessions-check.cjs](../desktop/test/sessions-check.cjs)

<a id="feature-40"></a>

#### 40. Inspect prompt-cache usage

See whether repeated provider calls reuse cached input and what that means for latency.

**Lifecycle.** A provider route extracts usage/timings when supplied. The host normalizes accepted numeric fields and stores bounded samples. A summary groups them for inspection; development measurement scripts can exercise startup and repeated prompts. Missing provider metrics limit what can be inferred.

**Consumers and constraints.** User or agent inspecting model diagnostics, provider routing and developers measuring regressions. Samples exclude prompt bodies, credentials and tool results.

**Dependencies.** Provider counters → normalization and sample limits → per-book metrics → summary by route.

**Implementation.** [agents/providers/cache-metrics.cjs](../desktop/agents/providers/cache-metrics.cjs) · [agents/providers/endpoint-cache.cjs](../desktop/agents/providers/endpoint-cache.cjs) · [agents/providers/models.cjs](../desktop/agents/providers/models.cjs) · [dev/measure-startup-cache.cjs](../desktop/dev/measure-startup-cache.cjs)

**Product reference.** [guide/models.md](../desktop/guide/models.md)

**Related checks.** [agents/providers/cache-metrics.test.cjs](../desktop/agents/providers/cache-metrics.test.cjs)

### Execute, integrate and share

<a id="feature-41"></a>

#### 41. Run a command with an explicit owner and approval

Let an agent request a local operation while the user sees, approves or stops it where required.

**Lifecycle.** shell.run evaluates the caller’s ask/allow/off policy. An awaiting request creates an approval surface; user approval starts the process in the project folder. Output and state are readable by process ID. Wait/read timeouts prompt another status read. The owning call or run ending stops the process tree unless the user transferred ownership to the book.

**Consumers and constraints.** User, voice, helpers, shell panel, processes source and command-status notes. Depends on the OS process guard, permissions and optional wallet injection/redaction. A declined request has an outcome even though no child ran.

**Dependencies.** Caller policy → approval surface → OS process owner → shell output/state → source projection and command notes.

**Implementation.** [shell/shell.cjs](../desktop/shell/shell.cjs) · [runtime/processes.cjs](../desktop/runtime/processes.cjs) · [shell/command-notes.cjs](../desktop/shell/command-notes.cjs)

**Product reference.** [guide/commands.md](../desktop/guide/commands.md) · [guide/secrets.md](../desktop/guide/secrets.md)

**Related checks.** [shell/command-status.test.cjs](../desktop/shell/command-status.test.cjs) · [shell/shell.test.cjs](../desktop/shell/shell.test.cjs) · [test/command-status-check.cjs](../desktop/test/command-status-check.cjs)

<a id="feature-42"></a>

#### 42. Use an interactive terminal

Give the user a live terminal inside a placed block and preserve the placement across sessions.

**Lifecycle.** A saved terminal panel or user setup flow invokes the terminal service, which launches a platform PTY. Keystrokes and resize messages go to the session; retained bytes and streamed output feed xterm. Shell exit leaves a stopped view offering restart. Book close ends the shell, while reopening can still show the saved panel.

**Consumers and constraints.** User, terminal renderer and OS shell. Agent shell.run follows a separate request/approval path. Native helpers or platform fallbacks determine process and PTY behavior.

**Dependencies.** Terminal view and geometry → terminal service → POSIX/Windows PTY → byte history and xterm.

**Implementation.** [runtime/terminal.mjs](../desktop/runtime/terminal.mjs) · [runtime/platform/index.cjs](../desktop/runtime/platform/index.cjs) · [canvas/views/panels.mjs](../desktop/canvas/views/panels.mjs) · [runtime/processes.cjs](../desktop/runtime/processes.cjs)

**Product reference.** [guide/commands.md](../desktop/guide/commands.md)

**Related checks.** [runtime/runtime.test.mjs](../desktop/runtime/runtime.test.mjs) · [test/terminal-check.cjs](../desktop/test/terminal-check.cjs)

<a id="feature-43"></a>

#### 43. Manage credentials and enforce allowed uses

Keep named credentials in the book and let approved features use them without exposing values.

**Lifecycle.** The user creates a token/key/login and chooses its allowed uses. Tool callers discover only permitted metadata. Shell execution, browser sign-in, model endpoints or an API utility request a credential at use time; purpose/origin is checked, outputs are redacted. Update or removal changes subsequent uses. Whole-book sealing also covers wallet contents.

**Consumers and constraints.** User, browser, shell, API and provider code. Platform key storage and book protection affect at-rest handling; any future unified search needs an explicit safe metadata projection.

**Dependencies.** Book wallet, OS key storage where available and allowed-use list → purpose-specific consumer → redacted outward result.

**Implementation.** [wallet/wallet.cjs](../desktop/wallet/wallet.cjs) · [books/books-host.cjs](../desktop/books/books-host.cjs) · [api-programs/api.cjs](../desktop/api-programs/api.cjs) · [browser/browser.cjs](../desktop/browser/browser.cjs)

**Product reference.** [guide/secrets.md](../desktop/guide/secrets.md)

**Related checks.** [wallet/wallet.test.cjs](../desktop/wallet/wallet.test.cjs)

<a id="feature-44"></a>

#### 44. Browse and inspect a web session

Embed an isolated browser, navigate a site, inspect its page or network and sign in where authorized.

**Lifecycle.** Opening a URL creates a browser panel/session and native view. Its bounds track layout. Capture records console/network data; inspection tools return redacted observations. Wallet-backed login checks origin before filling allowed fields. Embedded preload can observe a user sign-in when saving is enabled. Closing the session discards its in-memory browsing state.

**Consumers and constraints.** User, permitted assistant/browser tools, wallet and workflow recording. Helper rights differ between observation and operating the browser. The guide assigns the actual recorded workflow gestures to the user.

**Dependencies.** Panel bounds and owner → Electron embedded view/session → devtools or isolated preload → redaction and wallet origin checks.

**Implementation.** [browser/browser.cjs](../desktop/browser/browser.cjs) · [browser/browser-preload.cjs](../desktop/browser/browser-preload.cjs) · [browser/browser-devtools.cjs](../desktop/browser/browser-devtools.cjs) · [canvas/views/panels.mjs](../desktop/canvas/views/panels.mjs)

**Product reference.** [guide/browser.md](../desktop/guide/browser.md)

**Related checks.** [browser/browser-signin.test.cjs](../desktop/browser/browser-signin.test.cjs) · [test/browser-workflow-check.cjs](../desktop/test/browser-workflow-check.cjs)

<a id="feature-45"></a>

#### 45. Record a workflow, approve a contract and run a utility

Turn a user-demonstrated web task into repeatable declared API requests.

**Lifecycle.** Start from an existing browser or an address in the book menu. The window opens a recording overlay, reusing the existing browser session when available. Perform the task, stop capture, and inspect the redacted traffic. The overlay restores focus and any existing browser frame. The assistant proposes a contract and parameterized steps. The user reviews the contract and enables the utility, with review for mutations. program.run resolves inputs and credentials, executes steps and may publish normalized rows to a book source. A cron occurrence can invoke the same program; failures identify the step.

**Consumers and constraints.** User, browser recorder, assistants authoring drafts, wallet, API runner, source views and triggers. Revised contracts return to draft. Replaying browser gestures is outside the documented flow.

**Dependencies.** Recorded requests → contract and utility definitions → user approval → HTTP request(s) and wallet → optional published source.

**Implementation.** [app/window/recording.mjs](../desktop/app/window/recording.mjs) · [browser/browser-recordings.cjs](../desktop/browser/browser-recordings.cjs) · [browser/browser-devtools.cjs](../desktop/browser/browser-devtools.cjs) · [api-programs/api.cjs](../desktop/api-programs/api.cjs) · [app/window/settings.mjs](../desktop/app/window/settings.mjs)

**Product reference.** [guide/apis.md](../desktop/guide/apis.md) · [guide/browser.md](../desktop/guide/browser.md)

**Related checks.** [api-programs/api.test.cjs](../desktop/api-programs/api.test.cjs) · [browser/browser-recordings.test.cjs](../desktop/browser/browser-recordings.test.cjs) · [test/browser-workflow-check.cjs](../desktop/test/browser-workflow-check.cjs)

<a id="feature-46"></a>

#### 46. Use external MCP tools from the book

Connect servers and grant their tools to selected caller roles.

**Lifecycle.** The user registers a stdio or HTTP server and configures credentials and eligible agents. Discovery retrieves tool descriptions and schemas. Namespaced calls run under the caller’s grants and command timeout; results return to that caller. Disconnecting or closing the workspace releases the connection and owned server process.

**Consumers and constraints.** Voice, dispatched helpers, Settings and external servers. stdio uses the process runtime, authenticated HTTP can use the wallet. Provider-owned file tools have a separate authority path.

**Dependencies.** User’s server config and role grants → MCP transport/discovery → command broker → external server response.

**Implementation.** [integrations/mcp-servers.cjs](../desktop/integrations/mcp-servers.cjs) · [access/commands.cjs](../desktop/access/commands.cjs) · [agents/providers/models.cjs](../desktop/agents/providers/models.cjs) · [integrations/mcp-settings.mjs](../desktop/integrations/mcp-settings.mjs)

**Product reference.** [guide/mcp-and-sharing.md](../desktop/guide/mcp-and-sharing.md)

**Related checks.** [integrations/mcp-servers.test.cjs](../desktop/integrations/mcp-servers.test.cjs) · [test/mcp-check.cjs](../desktop/test/mcp-check.cjs)

<a id="feature-47"></a>

#### 47. Share selected book resources with outside clients

Expose only user-selected content and operations to a named, revocable client.

**Lifecycle.** User chooses the book’s maximum sharing scope and a narrower client scope, then issues a token. The local socket bridge or optional loopback HTTP endpoint authenticates the client. Discovery, reads and subscriptions check scope; clients can poll signals or follow permitted sessions. Rotating or revoking a token invalidates access and cuts connections.

**Consumers and constraints.** Outside MCP/AHP clients, local owner, scoped run attachments and sharing controls. A new workspace starts private. Network tunnels, if any, are user-managed outside Adam.

**Dependencies.** Sharing maximum and client token/scope → local transport authentication → authorization per operation or resource → revocation.

**Implementation.** [integrations/sharing.cjs](../desktop/integrations/sharing.cjs) · [integrations/local-api.cjs](../desktop/integrations/local-api.cjs) · [integrations/stdio-client.cjs](../desktop/integrations/stdio-client.cjs) · [integrations/mcp-client.cjs](../desktop/integrations/mcp-client.cjs) · [integrations/ahp-client.cjs](../desktop/integrations/ahp-client.cjs)

**Product reference.** [guide/mcp-and-sharing.md](../desktop/guide/mcp-and-sharing.md) · [guide/access.md](../desktop/guide/access.md)

**Related checks.** [integrations/sharing.test.cjs](../desktop/integrations/sharing.test.cjs)

<a id="feature-48"></a>

#### 48. Install and verify a release

Run the same book-oriented desktop app on supported platforms and check what a packaged build can actually do.

**Lifecycle.** Build scripts select platform Electron assets and native helpers, assemble a package and produce checksums. The release self-check launches a disposable workspace and drives supported workflows. Startup resolves workspace paths and initializes the app. Updating binaries leaves separately stored books available. The project documents Windows checks and macOS preview limitations.

**Consumers and constraints.** End users, release maintainers and CI. Depends on Electron distribution, platform helpers, OS signing/packaging tools as applicable, and runtime availability. A source-suite pass gives narrower evidence than a packaged check.

**Dependencies.** CI/platform target → pinned Electron distribution and native helpers → package/checksum → disposable verification workspace.

**Implementation.** [packaging/build.cjs](../desktop/packaging/build.cjs) · [packaging/self-check.cjs](../desktop/packaging/self-check.cjs)

**Product reference.** [RELEASE.md](../desktop/RELEASE.md) · [WINDOWS-CHECK.md](../desktop/WINDOWS-CHECK.md) · [guide/troubleshooting.md](../desktop/guide/troubleshooting.md)

**Related checks.** [packaging/packaging.test.cjs](../desktop/packaging/packaging.test.cjs) · [test/electron-check.cjs](../desktop/test/electron-check.cjs)

## Three workflows across features

**A voice request about “page 3”.** The call captures the view at the request → a dispatched helper inherits that capture → the page reader resolves visible ranges and IDs → the helper may read a whole block or submit an edit → the editor projects the new revision. Capturing the chapter only when the helper eventually runs would let a page turn redirect the work. [Call and assignment](#feature-36) · [Page references](#feature-13) · [Writing](#feature-07)

**A CI failure while nobody is speaking.** The connector updates a source → the journal publishes the change → a mounted widget updates its status and an enabled instruction independently matches the event → the wake route starts a turn → its run appears in the session journal. Closing the widget releases one subscription. Disabling the instruction stops that reaction. Closing the book stops both. [CI adapter](#feature-23) · [Subscription delivery](#feature-22) · [Trigger probe](#feature-29) · [Helper sessions](#feature-36)

**A scheduled utility populates a chart.** A user demonstrates an API operation → the recorded traffic informs a contract → the user approves the contract and enables its program → a due occurrence dispatches that program → the wallet supplies its credential at execution → normalized rows update the source → a chart consumes the subscribed rows. After reopening the book the saved setup can register again. A chart redraw has no reason to repeat the HTTP operation. [Contracts](#feature-45) · [Scheduler](#feature-30) · [Wallet](#feature-43) · [Widgets](#feature-18)

## Verification and coverage

All 48 workflows have current implementation links. The connected [migration check](../desktop/test/structure-migration-check.cjs) reads all 27 shipped guide topics and exercises a fixture-backed voice call, passage editing, widget interaction, shell approval, chapter navigation and lock/unlock. Use the [release self-check](../desktop/packaging/self-check.cjs) to replay it against the package.

Targeted Electron checks cover page-scoped panel search, cross-chapter highlights, shared widget views and portability, capture across viewport changes, and recording with both a fresh URL and an existing browser session. The source-trigger tests cover identical payloads on distinct events, replay and interrupted delivery. [Migration evidence](project-structure-plan.md#first-refactor-checks)

Live account sign-in, physical audio, and platform-specific deployment have their own acceptance checks. [Live checks](../desktop/test/LIVE-CHECKS.md) · [Release guide](../desktop/RELEASE.md)
