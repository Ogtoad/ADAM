# Adam feature inventory and lifecycles

This inventory describes what someone can do with an open book and what has to happen for it to work. A book includes its settings, credentials, signals, history, connections and running services as well as its visible pages. The working tree reviewed is based on commit `85743fc` and includes its local chapter and pagination changes.

**Evidence.** Desired behavior comes from the [user and agent guide](../desktop/guide/index.md), the [recorded UX decisions](issues.md) and the [editable design discussion](project-structure-plan.md). The traces below follow current implementation files and consumers. Proposed behavior is identified where it diverges. Related commands are grouped under the outcome they serve. A link to an Electron check identifies its coverage; the verification section records which checks ran in this investigation.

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
- [08. Write at a position and flow across pages](#feature-08)
- [09. Move, resize and pin placed objects](#feature-09)
- [10. Undo, redo and reconcile concurrent edits](#feature-10)
- [11. Resolve shortcuts, gestures and context menus](#feature-11)
- [12. Search placed content and navigate to a match](#feature-12)
- [13. Read a page as the user meant it](#feature-13)
- [14. Find resources and history throughout a book](#feature-14)
- [15. Export a page, chapter or book](#feature-15)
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

**Implementation.** [host/settings.cjs](../desktop/host/settings.cjs) · [host/library.cjs](../desktop/host/library.cjs) · [host/books-host.cjs](../desktop/host/books-host.cjs) · [host/workspace.cjs](../desktop/host/workspace.cjs)

**Product reference.** [guide/books.md](../desktop/guide/books.md)

**Related checks.** [host/books-host.test.cjs](../desktop/host/books-host.test.cjs)

<a id="feature-02"></a>

#### 02. Protect a book and manage provider-side history

Seal a book with a password and control copies of its conversations kept outside the file.

**Lifecycle.** The user sets a password; the host closes active work, gathers provider session references and attempts their removal. It seals the book image. Unlock opens a working database in a protected runtime location; sealing and close retain the protected image. Failed provider cleanup and wrong passwords have distinct outcomes. Ordinary exports and project files have separate lifetimes.

**Consumers and constraints.** The user owns lock and unlock. The book session, library and provider clients participate; agents observe a closed or locked workspace.

**Dependencies.** User-only book controls → crypto and platform runtime storage → database image → provider-session purge for the book’s known IDs.

**Implementation.** [host/book-crypto.cjs](../desktop/host/book-crypto.cjs) · [host/book-session.cjs](../desktop/host/book-session.cjs) · [host/provider-sessions.cjs](../desktop/host/provider-sessions.cjs)

**Product reference.** [guide/books.md](../desktop/guide/books.md) · [guide/user-only.md](../desktop/guide/user-only.md)

**Related checks.** [host/book-portability.test.cjs](../desktop/host/book-portability.test.cjs) · [host/provider-sessions.test.cjs](../desktop/host/provider-sessions.test.cjs)

<a id="feature-03"></a>

#### 03. Copy, migrate and import book data

Move an entire book or bring selected resources into another without losing their identities and relationships.

**Lifecycle.** A full copy takes the book as a unit. Selective import opens the source for reading, inventories supported kinds, lets the user choose, copies into the destination and reopens it. Import excludes conversation history, run logs and recordings. Opening an older format goes through migration of chapter content, anchors and reading positions.

**Consumers and constraints.** The user initiates copies and imports; chapter, widget, theme, library and connection readers consume the resulting destination records. Import interrupts work in the destination book.

**Dependencies.** Format/version recognition → chapter and asset readers → chosen import kinds and conflict handling → destination write/reopen.

**Implementation.** [host/book-import.cjs](../desktop/host/book-import.cjs) · [host/book-store.cjs](../desktop/host/book-store.cjs) · [host/librorum-file.cjs](../desktop/host/librorum-file.cjs) · [host/books-host.cjs](../desktop/host/books-host.cjs)

**Product reference.** [guide/books.md](../desktop/guide/books.md)

**Related checks.** [host/librorum-file.test.cjs](../desktop/host/librorum-file.test.cjs)

<a id="feature-04"></a>

#### 04. Inspect capabilities and invoke tools as a caller

Let each actor discover what it can do and run an operation with the right authority.

**Lifecycle.** The workspace registers named operations with schemas and grants. An attachment or UI entry identifies its caller. The command handler validates arguments and authority, runs the operation with cancellation and records timed-out operations for status lookup. The original actor is carried through nested commands. Administrator controls also have user-only entry paths.

**Consumers and constraints.** Settings shows access reports. Voice, helpers, widget authors and external clients have different capabilities; shell approval and sharing apply additional checks.

**Dependencies.** Caller identity and current grants → command descriptor and validation → executable handler → cancellation/status registry.

**Implementation.** [host/access.cjs](../desktop/host/access.cjs) · [host/commands.cjs](../desktop/host/commands.cjs) · [host/cancel.cjs](../desktop/host/cancel.cjs) · [host/workspace.cjs](../desktop/host/workspace.cjs)

**Product reference.** [guide/access.md](../desktop/guide/access.md) · [guide/user-only.md](../desktop/guide/user-only.md) · [guide/troubleshooting.md](../desktop/guide/troubleshooting.md)

**Related checks.** [host/access.test.cjs](../desktop/host/access.test.cjs) · [host/local-api.test.cjs](../desktop/host/local-api.test.cjs)

<a id="feature-05"></a>

#### 05. Read the product guide in the app

Give the user and participating agents the same inspectable description of the tools and workflows.

**Lifecycle.** Guide topics ship as Markdown. The guide service enumerates topic names; guide.list returns the catalogue and guide.read resolves a validated name and reads the topic on demand. A missing topic yields a lookup failure.

**Consumers and constraints.** People read the guide directly; assistants and clients with the guide tools request only the topics they need. The guide loader relies on packaged files existing at runtime.

**Dependencies.** Packaged guide directory → topic name validation → filesystem read → workspace guide registration.

**Implementation.** [host/guide.cjs](../desktop/host/guide.cjs) · [packaging/build.cjs](../desktop/packaging/build.cjs)

**Product reference.** [guide/index.md](../desktop/guide/index.md) · [guide/overview.md](../desktop/guide/overview.md) · [guide/tutorial.md](../desktop/guide/tutorial.md)

**Related checks.** [host/guide.test.cjs](../desktop/host/guide.test.cjs)

### Arrange, edit and retrieve canvas content

<a id="feature-06"></a>

#### 06. Create, navigate and reorder chapters

Keep a stable reading order and return to the intended passage after changing chapters.

**Lifecycle.** Footer actions or chapter tools resolve a chapter by ID or number. Chapter creation, rename and moves update the book; opening restores its reading position and projects its content for the window. Moving content between chapters changes ownership. Deleting a chapter is user-only and removes associated contents.

**Consumers and constraints.** Footer, editor, import/export and page-reading tools consume the ordered chapters. Concurrent moves can supply the revision they were based on.

**Dependencies.** Chapter order and stable IDs → book store/revision → renderer footer and page projection.

**Implementation.** [renderer/chapters.mjs](../desktop/renderer/chapters.mjs) · [renderer/moves.mjs](../desktop/renderer/moves.mjs) · [host/books-commands.cjs](../desktop/host/books-commands.cjs) · [host/book-store.cjs](../desktop/host/book-store.cjs)

**Product reference.** [guide/chapters-and-pages.md](../desktop/guide/chapters-and-pages.md)

**Related checks.** [host/books-commands.test.cjs](../desktop/host/books-commands.test.cjs)

<a id="feature-07"></a>

#### 07. Write and edit rich blocks

Author paragraphs, headings, lists, tables, code, formulae and images as stable blocks.

**Lifecycle.** The editor translates DOM edits into block runs. An agent’s canvas.write translates Markdown into the same content model. Tables hold cell runs; formulae retain TeX; images carry data. Saving validates content and revision, records logical chapter blocks and publishes the change. A helper replacing a split paragraph resolves its fragments again on retry.

**Consumers and constraints.** People edit via keyboard, pointer or paste. Search, page readers, KaTeX, syntax highlighting and exporters consume the saved data. A stale write needs an updated view.

**Dependencies.** Markdown/inline-run parser or DOM editor → validated block payload → revisioned SQLite save → canvas.updated; viewport renderers handle maths and code.

**Implementation.** [renderer/document.mjs](../desktop/renderer/document.mjs) · [renderer/page-blocks.mjs](../desktop/renderer/page-blocks.mjs) · [host/canvas-write.cjs](../desktop/host/canvas-write.cjs) · [host/canvas.cjs](../desktop/host/canvas.cjs) · [host/logical-edit.cjs](../desktop/host/logical-edit.cjs) · [host/chapter-blocks.cjs](../desktop/host/chapter-blocks.cjs)

**Product reference.** [guide/writing.md](../desktop/guide/writing.md)

**Related checks.** [test/editing-check.cjs](../desktop/test/editing-check.cjs)

<a id="feature-08"></a>

#### 08. Write at a position and flow across pages

Start in writable space and continue typing as paragraphs flow around occupied regions.

**Lifecycle.** A click in blank space establishes a provisional caret. Typing commits content at that position. The renderer measures the available space and projects logical blocks into fragments across columns and pages. Reflow should prefer sentence boundaries, with a line fallback for oversized sentences, while retaining the logical ID and caret offset. Zoom, type and viewport changes require fresh geometry.

**Consumers and constraints.** The typist, footer, helper geometry reports, panel placement and page-reference reader all consume this projection. The UX inventory flags column-boundary numbering and incomplete free-space summaries; avoid assuming all consumers currently use identical geometry.

**Dependencies.** Click geometry and type metrics → chapter-flow projection → logical IDs and offsets → renderer caret and footer.

**Implementation.** [renderer/columns.mjs](../desktop/renderer/columns.mjs) · [renderer/chapter-flow.mjs](../desktop/renderer/chapter-flow.mjs) · [renderer/main.mjs](../desktop/renderer/main.mjs) · [host/chapter-blocks.cjs](../desktop/host/chapter-blocks.cjs) · [host/page-reference.cjs](../desktop/host/page-reference.cjs)

**Product reference.** [guide/writing.md](../desktop/guide/writing.md) · [guide/keys-and-gestures.md](../desktop/guide/keys-and-gestures.md)

**Related checks.** [test/electron-check.cjs](../desktop/test/electron-check.cjs)

<a id="feature-09"></a>

#### 09. Move, resize and pin placed objects

Position objects relative to passages and reserve the occupied columns across page turns.

**Lifecycle.** A drag, resize or panel.arrange resolves a target and records placement, span or height. An embedded object can anchor to the nearest measured passage. A pin is shown across pages; layout refits the view on turn or resize. The floating voice card has a separate contour-aware wrapping path. Removing or unpinning changes which space is occupied.

**Consumers and constraints.** Editor, widgets, source panels, terminal/browser views, the voice card and agents choosing free space. Existing storage uses block references and separate panel/widget records; the single placement model in the plan is a target.

**Dependencies.** Panel IDs and passage anchors → placement records → measured column footprint → layout and geometry reports.

**Implementation.** [host/panel-layout.cjs](../desktop/host/panel-layout.cjs) · [renderer/panel-anchor.mjs](../desktop/renderer/panel-anchor.mjs) · [renderer/layout.mjs](../desktop/renderer/layout.mjs) · [renderer/resize.mjs](../desktop/renderer/resize.mjs) · [renderer/voice-wrap.mjs](../desktop/renderer/voice-wrap.mjs)

**Product reference.** [guide/panels.md](../desktop/guide/panels.md)

**Related checks.** [test/layout-check.cjs](../desktop/test/layout-check.cjs)

<a id="feature-10"></a>

#### 10. Undo, redo and reconcile concurrent edits

Let the user reverse editing steps while preserving selection and other actors’ work.

**Lifecycle.** The renderer groups local edits into history steps, captures selection and submits revisioned saves. Undo/redo reapplies the relevant change and restores a caret when possible. Refused saves or incoming edits require reconciling with the current model. Cross-block formatting and multi-line paste should behave as coherent editing steps.

**Consumers and constraints.** User editing commands and the focused canvas consume history; a terminal or dialog may own its own undo. The tutorial describes undoing an assistant change while the keys guide describes user-only history. Resolve that product discrepancy against the history behavior before promising either contract.

**Dependencies.** Before/after model diff and selection capture → scoped in-memory history → revision-aware edit queue. Changing chapter, locking or reloading clears the stack.

**Implementation.** [renderer/history.mjs](../desktop/renderer/history.mjs) · [renderer/settle.mjs](../desktop/renderer/settle.mjs) · [renderer/main.mjs](../desktop/renderer/main.mjs)

**Product reference.** [guide/tutorial.md](../desktop/guide/tutorial.md) · [guide/keys-and-gestures.md](../desktop/guide/keys-and-gestures.md)

**Related checks.** [renderer/history.test.mjs](../desktop/renderer/history.test.mjs) · [test/undo-check.cjs](../desktop/test/undo-check.cjs)

<a id="feature-11"></a>

#### 11. Resolve shortcuts, gestures and context menus

Apply an available action to the intended cell, selection, chapter, block or blank position.

**Lifecycle.** A key event is normalized against the book’s bindings; current handlers decide whether the focused surface owns it. Right-click handlers read pointer target and selection, build entries and invoke editing or workspace actions. The terminal keeps its ordinary Find key. The page menu currently checks a noncollapsed selection before inspecting the clicked table/block.

**Consumers and constraints.** Editor, chapter selector, settings, menus, terminals and embedded browser all consume input. Desired routing captures IDs and ranges, preserves a selection clicked inside, and acts on the newly clicked target outside it. This is a proposed interaction contract.

**Dependencies.** Book key settings and platform modifiers → focus or pointer target → feature action → handler and permission check where needed.

**Implementation.** [renderer/keys.mjs](../desktop/renderer/keys.mjs) · [renderer/main.mjs](../desktop/renderer/main.mjs) · [renderer/chapters.mjs](../desktop/renderer/chapters.mjs) · [renderer/search.mjs](../desktop/renderer/search.mjs) · [renderer/page-blocks.mjs](../desktop/renderer/page-blocks.mjs)

**Product reference.** [guide/keys-and-gestures.md](../desktop/guide/keys-and-gestures.md)

**Related checks.** [test/keys-check.cjs](../desktop/test/keys-check.cjs)

<a id="feature-12"></a>

#### 12. Search placed content and navigate to a match

Find a passage across chapters and navigate explicitly even after the layout changes.

**Lifecycle.** Typing in the search bar debounces canvas.search. The host searches chapter content, produces locations and snippets, and returns matches without navigating. Picking a hit invokes canvas.goto with logical identity and offset where available; the renderer opens the destination and highlights it.

**Consumers and constraints.** Keyboard users, voice search and dispatched helpers share the operation. Current-page text alone cannot answer a book-wide query. A helper can read a match without taking over the user’s window.

**Dependencies.** Search bar/voice alias → workspace command registry → canvas.search → logical hit → optional canvas.goto.

**Implementation.** [renderer/search.mjs](../desktop/renderer/search.mjs) · [host/canvas-write.cjs](../desktop/host/canvas-write.cjs) · [host/voice-tools.cjs](../desktop/host/voice-tools.cjs) · [host/workspace.cjs](../desktop/host/workspace.cjs)

**Product reference.** [guide/reading.md](../desktop/guide/reading.md)

**Related checks.** [host/canvas-write.test.cjs](../desktop/host/canvas-write.test.cjs)

<a id="feature-13"></a>

#### 13. Read a page as the user meant it

Resolve “page 3” against the view associated with a voice request or helper assignment.

**Lifecycle.** Capture chapter, revision, projection and available geometry when admitting the request. read.page returns ordered visible excerpts, logical IDs, fragment offsets and pins. read.block follows an excerpt to the complete logical block. Measured visible geometry and offscreen chapter projections are distinguished; later page turns should leave the captured answer stable.

**Consumers and constraints.** Voice and delayed helpers use the captured reader. An owner call resolves the current view at invocation. Page export and navigation have their own scopes.

**Dependencies.** Invocation/assignment context → captured chapter revision and optional geometry → pageReference → visible slices or complete logical block.

**Implementation.** [host/page-reference.cjs](../desktop/host/page-reference.cjs) · [host/workspace.cjs](../desktop/host/workspace.cjs) · [renderer/chapter-flow.mjs](../desktop/renderer/chapter-flow.mjs)

**Product reference.** [guide/reading.md](../desktop/guide/reading.md)

**Related checks.** [host/page-reference.test.cjs](../desktop/host/page-reference.test.cjs) · [host/books-host.test.cjs](../desktop/host/books-host.test.cjs)

<a id="feature-14"></a>

#### 14. Find resources and history throughout a book

Search permitted book content even when it has no canvas placement. This is an agreed direction with partial readers today.

**Lifecycle.** Today separate operations search canvas content, recall conversations, follow runs, query changes and search retained output. The desired flow selects scopes, queries the owning features under caller permissions, returns typed hits with safe snippets and opens the relevant block, session or resource on selection. A headless read should leave the canvas in place.

**Consumers and constraints.** User and permitted assistants; external clients only within their grants. Wallet values must stay out of an index and results. A single combined query, ranking and destination resolver have not been established by the current traces.

**Dependencies.** Individual authorized readers → proposed scope selector → typed hit/destination. A shared cross-feature search index is an open design question.

**Implementation.** [host/canvas-write.cjs](../desktop/host/canvas-write.cjs) · [host/voice-memory.cjs](../desktop/host/voice-memory.cjs) · [host/session-view.cjs](../desktop/host/session-view.cjs) · [host/results.cjs](../desktop/host/results.cjs) · [host/sharing.cjs](../desktop/host/sharing.cjs) · [host/wallet.cjs](../desktop/host/wallet.cjs)

**Product reference.** [guide/reading.md](../desktop/guide/reading.md) · [guide/memory-and-context.md](../desktop/guide/memory-and-context.md) · [guide/access.md](../desktop/guide/access.md)

<a id="feature-15"></a>

#### 15. Export a page, chapter or book

Publish authored content as Markdown, standalone HTML or PDF.

**Lifecycle.** Menu or document.export resolves the requested scope. The formatter serializes blocks and table cells; HTML embeds content and renders maths as MathML. Electron presents a save dialog and uses a hidden print window for PDF. A page export uses its projected excerpt; chapter/book print uses paper pagination. Cancel returns control without a chosen output.

**Consumers and constraints.** User chooses the destination; permitted tools request an export. Live interactive panels are omitted. Exported files live outside the book and its password protection.

**Dependencies.** Scope and projection → format serializer and KaTeX for maths → save dialog or Electron PDF print → external file.

**Implementation.** [host/export.cjs](../desktop/host/export.cjs) · [host/export-window.cjs](../desktop/host/export-window.cjs) · [renderer/books.mjs](../desktop/renderer/books.mjs)

**Product reference.** [guide/export.md](../desktop/guide/export.md)

**Related checks.** [host/export.test.cjs](../desktop/host/export.test.cjs)

<a id="feature-16"></a>

#### 16. Configure appearance, spelling, keys and themes

Keep editable per-book preferences and apply them to the window and widgets.

**Lifecycle.** Settings or workspace.configure validates changes and persists them. The renderer reapplies typography, keys, spelling and layout. A proposed stylesheet goes to pending until the user approves it; approved themes restyle the app and widget frames. Reopening restores the book’s preferences. Appearance reset scope and removal of approved themes are recorded UX issues.

**Consumers and constraints.** Writers, widget authors, key handling, layout measurement and Electron spell checking. OS dictionaries, theme validation, CSS tokens and host privileges sit on this path.

**Dependencies.** Book settings and approved assets → validation → renderer styles, OS spelling and shortcut routing → live layout.

**Implementation.** [host/workspace-config.cjs](../desktop/host/workspace-config.cjs) · [host/themes.cjs](../desktop/host/themes.cjs) · [renderer/settings.mjs](../desktop/renderer/settings.mjs) · [renderer/spelling.mjs](../desktop/renderer/spelling.mjs) · [renderer/theme.mjs](../desktop/renderer/theme.mjs)

**Product reference.** [guide/themes.md](../desktop/guide/themes.md) · [guide/keys-and-gestures.md](../desktop/guide/keys-and-gestures.md)

**Related checks.** [host/themes.test.cjs](../desktop/host/themes.test.cjs)

### Display live information and interact through widgets

<a id="feature-17"></a>

#### 17. Show a source as a panel

Show a filtered list or count of source entries at a place in the canvas.

**Lifecycle.** panel.open receives a source ID, fields and optional filters or ordering. The canvas retains the placement and configuration. Mounting the view acquires a subscription, projects the current entries, and redraws on changes. Unmounting releases the view subscription. Another view can continue reading the source.

**Consumers and constraints.** Users view counts and lists; agents place panels; sources supply rows. Source lifetime and polling may depend on subscriber demand. Closing the view does not delete the source definition.

**Dependencies.** Source catalogue and placement → renderer view factory → snapshot/delta projection → teardown on unmount.

**Implementation.** [host/layout.cjs](../desktop/host/layout.cjs) · [renderer/panels.mjs](../desktop/renderer/panels.mjs) · [renderer/subscriptions.mjs](../desktop/renderer/subscriptions.mjs) · [renderer/projection.mjs](../desktop/renderer/projection.mjs) · [sources/index.js](../desktop/sources/index.js)

**Product reference.** [guide/panels.md](../desktop/guide/panels.md) · [guide/sources.md](../desktop/guide/sources.md)

<a id="feature-18"></a>

#### 18. Compose widgets and maintain their live state

Place a reusable interactive form, table, chart or checklist in the book.

**Lifecycle.** widget.create validates the spec and source fields, writes the widget definition and returns its ID. Reads combine placement, definition and live values. widget.set changes the live entry; mounted views refresh. Widget rows retain a copy for portability, updated after changes and flushed on close. Reopening restores live values from the widget row if needed.

**Consumers and constraints.** Widget builder, user, assistant, bound source and cross-book import. Replacing the widget structure and ticking a field go through different paths. An explicit matching panel ID makes creation retryable.

**Dependencies.** Widget ID, author and spec → canvas definition plus live source → row snapshot/restore → import/reopen.

**Implementation.** [host/widgets.cjs](../desktop/host/widgets.cjs) · [host/widget-rows.cjs](../desktop/host/widget-rows.cjs) · [renderer/panels.mjs](../desktop/renderer/panels.mjs)

**Product reference.** [guide/widgets.md](../desktop/guide/widgets.md)

**Related checks.** [host/widgets-create.test.cjs](../desktop/host/widgets-create.test.cjs) · [host/widget-rows.test.cjs](../desktop/host/widget-rows.test.cjs)

<a id="feature-19"></a>

#### 19. Respond to widget actions

Let a click or field change report an answer or call a permitted workspace operation.

**Lifecycle.** An element event selects a declared method, resolves arguments from item/state/event, runs its steps and may update state or report a response. widget.await follows responses since a timestamp. A press can appear as a widget.responded change and an assistant note. A saved widget type supplies methods to later instances.

**Consumers and constraints.** User interaction, waiting helper, voice call and other event subscribers. A method executes with its author’s available tools; approval controls are user-owned.

**Dependencies.** Event binding and method → author principal → workspace command or state patch → recorded response and waiting consumers.

**Implementation.** [host/widget-actions.cjs](../desktop/host/widget-actions.cjs) · [host/widgets.cjs](../desktop/host/widgets.cjs) · [renderer/panels.mjs](../desktop/renderer/panels.mjs)

**Product reference.** [guide/widgets.md](../desktop/guide/widgets.md) · [guide/widget-scripts.md](../desktop/guide/widget-scripts.md)

**Related checks.** [host/widget-actions.test.cjs](../desktop/host/widget-actions.test.cjs)

<a id="feature-20"></a>

#### 20. Run custom widget scripts and approved libraries

Allow custom drawing and interaction within a bounded frame that follows the book’s theme.

**Lifecycle.** A widget declares a script and optional pinned library versions. A request to install a library waits for user approval; approved bytes and hashes are kept in the book. A frame loads those files, receives state and size, and uses the bridge for permitted calls or subscriptions. Removal or integrity failure prevents dependent code loading; unmount releases listeners.

**Consumers and constraints.** Widget author, user approving code, sandboxed script and renderer. Dependencies include the widget protocol, integrity validation and shared theme styles. Scripts get their own DOM and cannot fetch data directly from the network.

**Dependencies.** User approval → pinned library bytes/hash → sandboxed frame → scoped bridge, shared CSS and resize reporting.

**Implementation.** [host/widget-frame.cjs](../desktop/host/widget-frame.cjs) · [host/widget-libraries.cjs](../desktop/host/widget-libraries.cjs) · [host/style-classes.cjs](../desktop/host/style-classes.cjs) · [renderer/libraries-pane.mjs](../desktop/renderer/libraries-pane.mjs) · [renderer/panels.mjs](../desktop/renderer/panels.mjs)

**Product reference.** [guide/widget-scripts.md](../desktop/guide/widget-scripts.md) · [guide/widget-libraries.md](../desktop/guide/widget-libraries.md)

**Related checks.** [test/libraries-check.cjs](../desktop/test/libraries-check.cjs)

<a id="feature-21"></a>

#### 21. Point to work and display the voice card

Show the user what the assistant is attending to while keeping nearby text legible.

**Lifecycle.** A helper or voice operation addresses a block or panel. A transient UI effect reaches the renderer, which resolves the target and highlights, focuses or selects it. Voice events drive the listening eye, activity log and card state. Dragging or resizing recalculates text wrapping around its contour. Ending the call or releasing a view clears transient listeners.

**Consumers and constraints.** User, voice call and cooperating helpers. Effects can be acknowledged and some can expire; durable canvas edits use a separate path. The voice card and a rectangular pin reserve space differently.

**Dependencies.** Canvas target IDs → transient effect delivery → DOM attention/pointing state. Voice activity and measured card bounds also feed rendering.

**Implementation.** [renderer/attention.mjs](../desktop/renderer/attention.mjs) · [renderer/pointing.mjs](../desktop/renderer/pointing.mjs) · [renderer/voice-state.mjs](../desktop/renderer/voice-state.mjs) · [renderer/voice-eye.mjs](../desktop/renderer/voice-eye.mjs) · [renderer/voice-wrap.mjs](../desktop/renderer/voice-wrap.mjs) · [sources/index.js](../desktop/sources/index.js)

**Product reference.** [guide/panels.md](../desktop/guide/panels.md)

**Related checks.** [test/voice-eye-check.cjs](../desktop/test/voice-eye-check.cjs)

### Bring data into the book and distribute changes

<a id="feature-22"></a>

#### 22. Discover sources, read snapshots and follow changes

Expose current state, availability and an ordered account of what changed to authorized consumers.

**Lifecycle.** A producer registers a source and field catalogue. A batch applies entry changes and journals events transactionally. A reader requests a snapshot or subscribes with a scoped cursor. It receives snapshot/event/checkpoint or reset frames and projects local state. Obsolete cursors reset after retention; authorization changes can end delivery. The host transfers MessagePorts for window subscriptions.

**Consumers and constraints.** Panels, widgets, assistant tools, triggers, voice watches and external clients. Polling, shared subscriptions, cursor retention and live-only effects differ from durable data. A stale source retains its last good entries.

**Dependencies.** Source schema and scope → SQLite entries/journal → authorization, selector and cursor → subscription transport and client projection.

**Implementation.** [sources/index.js](../desktop/sources/index.js) · [renderer/subscriptions.mjs](../desktop/renderer/subscriptions.mjs) · [renderer/projection.mjs](../desktop/renderer/projection.mjs) · [preload.cjs](../desktop/preload.cjs)

**Product reference.** [sources/SOURCES.md](../desktop/sources/SOURCES.md) · [guide/sources.md](../desktop/guide/sources.md)

**Related checks.** [sources/sources.test.js](../desktop/sources/sources.test.js)

<a id="feature-23"></a>

#### 23. Inspect local files, Git, CI and process state

Expose project activity as records that a person or assistant can display and inspect.

**Lifecycle.** File/Git adapters inspect the configured project folder and normalize paths, changes and branches. Enabling CI adds workflow runs via the signed-in gh CLI. Managed process and session events update the processes source. Long diffs or other content can be read through returned references. Polling failures become source status; later refresh can recover.

**Consumers and constraints.** Source panels, changes search, widgets and agents. Requires folder access, Git for repository metadata, optional GitHub credentials for CI, and process producers for run state.

**Dependencies.** Project path and native tools → adapters → normalized source entries; the process projector also depends on agent/command lifecycle events.

**Implementation.** [sources/adapters.js](../desktop/sources/adapters.js) · [sources/managed-projector.js](../desktop/sources/managed-projector.js) · [host/providers.cjs](../desktop/host/providers.cjs) · [host/connections.cjs](../desktop/host/connections.cjs)

**Product reference.** [guide/sources.md](../desktop/guide/sources.md)

**Related checks.** [sources/sources.test.js](../desktop/sources/sources.test.js)

<a id="feature-24"></a>

#### 24. Connect feeds and ingest mail

Keep external articles and messages available as book data.

**Lifecycle.** A connection specifies a feed URL or Maildir. Source adapters normalize feed entries; mailbox ingestion copies messages and bodies into the book. Optional consumption removes mail from the upstream folder after ingestion. Reconnection reuses the saved configuration, and a missing Maildir can degrade the connection while stored messages remain readable.

**Consumers and constraints.** Inbox/feed panels, widgets, assistants and enabled rules. Network availability, file access and message identity affect refresh. User removal and temporary disconnection are distinct operations.

**Dependencies.** Feed parser or Maildir ingestion → connection record → book-owned entries and kept bodies → snapshots and status.

**Implementation.** [host/connections.cjs](../desktop/host/connections.cjs) · [host/mailbox.cjs](../desktop/host/mailbox.cjs) · [sources/adapters.js](../desktop/sources/adapters.js)

**Product reference.** [guide/sources.md](../desktop/guide/sources.md)

**Related checks.** [host/mailbox.test.cjs](../desktop/host/mailbox.test.cjs) · [host/connections.test.cjs](../desktop/host/connections.test.cjs)

<a id="feature-25"></a>

#### 25. Run a persistent connector and ingest custom records

Let an approved external program refresh a book-owned data source independently of a voice call.

**Lifecycle.** A command connection proposes a command, optional credentials and recurrence. User approval starts it under book ownership. The connector calls source.put through its limited local attachment to upsert/remove records and save its cursor; source.info retrieves that cursor on a later run. A persistent command can restart with backoff; periodic ones exit between runs. Editing command/credentials requires renewed approval.

**Consumers and constraints.** Custom integration author, Settings, source panels, triggers and polling agents. Requires the process runtime, wallet grants and local socket bridge. Book close stops the process; approved definition and source records survive reopening.

**Dependencies.** Saved command and approval → book-owned child tree → narrow socket attachment → batch ingestion plus checkpoint → restart/backoff.

**Implementation.** [host/connections.cjs](../desktop/host/connections.cjs) · [host/book-sources.cjs](../desktop/host/book-sources.cjs) · [host/shell.cjs](../desktop/host/shell.cjs) · [adam-call.cjs](../desktop/adam-call.cjs)

**Product reference.** [guide/sources.md](../desktop/guide/sources.md)

**Related checks.** [host/book-sources.test.cjs](../desktop/host/book-sources.test.cjs) · [test/connector-check.cjs](../desktop/test/connector-check.cjs)

<a id="feature-26"></a>

#### 26. Inspect the change journal and poll with a cursor

Let an agent or shared client ask what changed without holding a live UI subscription.

**Lifecycle.** A mutation or producer emits an event. changes.search finds recent matching changes. signals.poll waits or returns the next permitted events and a cursor so a tool-only client can continue. Retention and scope constrain replay. UI-only effects use their live delivery path.

**Consumers and constraints.** Assistants, shared MCP clients, status views and diagnostics. The journal tracks occurrences; current source rows answer what is true now. Looking up one is insufficient to reconstruct all uses of the other.

**Dependencies.** Producer and event scope → journal sequence and retention → authorized query/cursor → polling client.

**Implementation.** [sources/index.js](../desktop/sources/index.js) · [host/sharing.cjs](../desktop/host/sharing.cjs) · [host/canvas-diff.cjs](../desktop/host/canvas-diff.cjs) · [host/workspace.cjs](../desktop/host/workspace.cjs)

**Product reference.** [guide/sources.md](../desktop/guide/sources.md) · [guide/mcp-and-sharing.md](../desktop/guide/mcp-and-sharing.md)

**Related checks.** [sources/sources.test.js](../desktop/sources/sources.test.js) · [host/sharing.test.cjs](../desktop/host/sharing.test.cjs)

<a id="feature-27"></a>

#### 27. Watch a source during a voice call

Tell the active conversation when a selected source changes.

**Lifecycle.** sources.watch resolves the source and establishes a live subscription. Changes are batched into ADAM_SIGNAL notes; an inactive call increments the dropped count. sources.watches exposes status and delivery counts. Unwatch or workspace close releases timers and subscriptions.

**Consumers and constraints.** Voice assistant and user following an ongoing conversation. The watch has a different lifetime from the connector and does not start an idle assistant assignment.

**Dependencies.** Source subscription → short batching timer → active voice relay → counts and notes.

**Implementation.** [host/source-watch.cjs](../desktop/host/source-watch.cjs) · [host/workspace.cjs](../desktop/host/workspace.cjs) · [host/voice-tools.cjs](../desktop/host/voice-tools.cjs)

**Product reference.** [guide/sources.md](../desktop/guide/sources.md)

<a id="feature-28"></a>

#### 28. Wake a subscriber on a signal

Wake an interested listener when a publisher flags a qualifying signal.

**Lifecycle.** The publisher journals a wake-marked event. The book’s wake listener receives it, selects registered listeners, and can group a burst by session. A listener may supply its own wake callback or hand the signal to the assistant delivery path. A call.told signal has a call-specific listener. On close the subscription and pending work are released.

**Consumers and constraints.** Followed sessions, the orchestrating assistant and the active voice path. A general widget redraw only needs its source subscription; wake is a separate choice made by a subscriber.

**Dependencies.** Wake-marked event → listener type/predicate and coalescing → listener callback or assistant delivery.

**Implementation.** [host/wake-listener.cjs](../desktop/host/wake-listener.cjs) · [host/workspace.cjs](../desktop/host/workspace.cjs) · [sources/session-events.js](../desktop/sources/session-events.js)

**Product reference.** [guide/triggers-and-schedules.md](../desktop/guide/triggers-and-schedules.md)

**Related checks.** [host/wake-listener.test.cjs](../desktop/host/wake-listener.test.cjs)

<a id="feature-29"></a>

#### 29. Propose and enable event-driven assistant work

Save an instruction such as “investigate when CI fails” and let the user enable it.

**Lifecycle.** trigger.save validates an approved source, change types, filters and instruction; the definition starts disabled. Enabling installs a source subscription. Matching changes are claimed, batched and delivered to a call, the running wake turn’s inbox, or a new turn. Completion is recorded and Settings can show the outcome. Disable/close removes the listener.

**Consumers and constraints.** User, proposing agent, source producer, voice or wake route, trigger.inbox and Settings. Current identity hashes rule, operation, entry ID and contents. A repeated delivery and a genuinely later identical payload need separate acceptance cases. A durable claim precedes in-memory batching.

**Dependencies.** Approved connector → persisted enabled condition → live subscription → claim and batch → voice relay or wake route → history.

**Implementation.** [host/triggers.cjs](../desktop/host/triggers.cjs) · [host/wake-listener.cjs](../desktop/host/wake-listener.cjs) · [host/workspace.cjs](../desktop/host/workspace.cjs) · [renderer/settings.mjs](../desktop/renderer/settings.mjs)

**Product reference.** [guide/triggers-and-schedules.md](../desktop/guide/triggers-and-schedules.md)

**Related checks.** [host/triggers.test.cjs](../desktop/host/triggers.test.cjs)

**Observed in this investigation.** A temporary SQLite store registered an authorized CI source. One enabled instruction matched updates whose status equaled `failed`. Four distinct batches for the same entry produced `ready → failed → ready → failed`, with time between changes for a turn to finish. A second subscriber observed all four statuses. The rule dispatched once; its history contained one start and one finish. The second failure had the same entry contents as the first. The existing test covers repeated delivery across restart. This fixture distinguishes that case from a later occurrence with identical contents. The assistant callback was a local stand-in.

<a id="feature-30"></a>

#### 30. Schedule work or record a timed occurrence

Run work at a UTC cron time, interval or one-time deadline while the book is open.

**Lifecycle.** A saved definition is registered on open. The scheduler records a stable due occurrence, claims queued work, records start, optionally dispatches a helper prompt or an enabled API program, and records the outcome. Deadlines, bounded concurrency, missed occurrences and interruption govern recovery. Closing stops timers and cancels active scheduled work through the owner path.

**Consumers and constraints.** Helpers, API utilities, journal readers and the user inspecting results. Current scheduled actions execute through the scheduler’s dispatch callback; general source-trigger matching only handles source.entry.changed. Publishing schedule.due already happens today.

**Dependencies.** Book definition and UTC time rule → occurrence identity and SQLite state → dispatch/deadline/cancellation → completion event.

**Implementation.** [sources/schedules.js](../desktop/sources/schedules.js) · [host/workspace.cjs](../desktop/host/workspace.cjs) · [host/api.cjs](../desktop/host/api.cjs)

**Product reference.** [guide/triggers-and-schedules.md](../desktop/guide/triggers-and-schedules.md)

**Related checks.** [sources/sources.test.js](../desktop/sources/sources.test.js)

### Talk, delegate and retain context

<a id="feature-31"></a>

#### 31. Choose models and verify provider access

Choose how call thinking, background helpers and wake turns run for this book.

**Lifecycle.** Settings loads provider readiness, available models and role routes. Codex and Claude use their CLI accounts; an API endpoint uses a wallet key. Starting a role resolves its route. A CLI may run its own tool loop or return text while Adam drives the loop; this changes available file tools, logs and retained sessions. Connection or authentication failure is reported by the provider.

**Consumers and constraints.** Voice backends, helpers, wake turns and user-only Settings. Provider-side files live outside the book. Known UX issue: the endpoint test can save settings before verification succeeds.

**Dependencies.** Saved role routes → CLI account or wallet-backed endpoint credentials → model adapter and tool exposure → diagnostics.

**Implementation.** [host/models.cjs](../desktop/host/models.cjs) · [host/provider-sessions.cjs](../desktop/host/provider-sessions.cjs) · [renderer/models.mjs](../desktop/renderer/models.mjs) · [host/wallet.cjs](../desktop/host/wallet.cjs)

**Product reference.** [guide/models.md](../desktop/guide/models.md)

**Related checks.** [host/models.test.cjs](../desktop/host/models.test.cjs)

<a id="feature-32"></a>

#### 32. Start, control and end a voice call

Use one card to establish a call, talk, mute and end it with the chosen voice backend.

**Lifecycle.** The user acts on the card or configured talk key. Media setup and preload IPC reach the session selector. The selected backend attaches its relay, emits call/activity events, and releases provider and media resources on end or startup failure. The system-wide shortcut uses native registration while enabled and is released on close.

**Consumers and constraints.** User, renderer card and log, assistant relay, memory and any child work. Microphone and speaker availability are runtime dependencies. The optional global shortcut also depends on OS support.

**Dependencies.** Media devices and key mode → preload bridge → voice session selector → chosen backend → UI events and teardown.

**Implementation.** [renderer/voice.mjs](../desktop/renderer/voice.mjs) · [renderer/media.mjs](../desktop/renderer/media.mjs) · [preload.cjs](../desktop/preload.cjs) · [voice/session.cjs](../desktop/voice/session.cjs) · [host/global-talk.cjs](../desktop/host/global-talk.cjs)

**Product reference.** [guide/models.md](../desktop/guide/models.md) · [guide/keys-and-gestures.md](../desktop/guide/keys-and-gestures.md)

**Related checks.** [host/voice-startup.test.cjs](../desktop/host/voice-startup.test.cjs)

<a id="feature-33"></a>

#### 33. Run a signed-in Codex voice session

Use an existing ChatGPT sign-in for a conversation with a workspace-aware thinking route.

**Lifecycle.** Start opens or reuses the Codex account/app-server path, negotiates the call and associates it with the book’s call session. Transcripts and tool handoffs reach the thinking route; its steps can be observed and call.tell can send a message back to the voice. Ending or interruption detaches the relay and cleans up its app-server.

**Consumers and constraints.** Voice card, call journal, provider-backed thinking and the user hearing a reply. Needs signed-in Codex and functioning audio transport. Tests with stand-ins exercise routing separately from actual account and playback verification.

**Dependencies.** Codex executable/profile → account and realtime negotiation → call-session stream and thinking route → voice response.

**Implementation.** [voice/codex.cjs](../desktop/voice/codex.cjs) · [voice/codex-backend.cjs](../desktop/voice/codex-backend.cjs) · [voice/call-session.cjs](../desktop/voice/call-session.cjs) · [voice/startup.cjs](../desktop/voice/startup.cjs)

**Product reference.** [guide/models.md](../desktop/guide/models.md) · [guide/dispatch.md](../desktop/guide/dispatch.md)

**Related checks.** [voice/codex-backend.test.cjs](../desktop/voice/codex-backend.test.cjs) · [test/voice-readback/README.md](../desktop/test/voice-readback/README.md)

<a id="feature-34"></a>

#### 34. Run realtime or separate hearing/thinking/speaking

Allow a book to use a realtime API session or a pipeline with separate speech services.

**Lifecycle.** For realtime, Adam opens the endpoint session with the configured settings, negotiates audio and routes workspace tools or handoffs. In pipeline mode, microphone capture and turn detection yield an utterance, speech recognition produces text, a thinking route responds and synthesis plays the reply. Stop cancels or detaches the active backend. Provider errors can arise at different stages.

**Consumers and constraints.** Voice card, selected thinking model, transcript/memory, speech endpoint and user. Local speech services are possible for the pipeline. Text handoff success alone cannot establish that playback was audible.

**Dependencies.** Microphone and turn detection → realtime endpoint or recognition service → model/tool calls → audio output and teardown.

**Implementation.** [voice/realtime-backend.cjs](../desktop/voice/realtime-backend.cjs) · [voice/pipeline-backend.cjs](../desktop/voice/pipeline-backend.cjs) · [renderer/media.mjs](../desktop/renderer/media.mjs) · [voice/session.cjs](../desktop/voice/session.cjs)

**Product reference.** [guide/models.md](../desktop/guide/models.md)

**Related checks.** [host/voice-backend.test.cjs](../desktop/host/voice-backend.test.cjs) · [test/voice-session-check.cjs](../desktop/test/voice-session-check.cjs)

<a id="feature-35"></a>

#### 35. Interpret corrections, cancellations and follow-ups

Let a person interrupt delegated work and continue or replace a prior request.

**Lifecycle.** A finalized human turn reaches voice routing. Intent classification and timing decide whether to dispatch, replace or cancel; provider observations alone have different authority. A follow-up can name an earlier dispatch. Active runs receive cancellation, the call updates its activity, and a terminal outcome can still be inspected.

**Consumers and constraints.** Speaker, voice backend, handoff desk and helper coordinator. Spoken correction patterns are language-dependent; timing, turn ordering and already-started work matter.

**Dependencies.** Turn identity/order and final transcript → intent and handoff routing → dispatch/cancel → observed result.

**Implementation.** [voice/intent.cjs](../desktop/voice/intent.cjs) · [voice/routing.cjs](../desktop/voice/routing.cjs) · [voice/handoff.cjs](../desktop/voice/handoff.cjs) · [voice/turn-tools.cjs](../desktop/voice/turn-tools.cjs)

**Product reference.** [guide/dispatch.md](../desktop/guide/dispatch.md)

**Related checks.** [host/voice-routing.test.cjs](../desktop/host/voice-routing.test.cjs) · [test/voice-correction-check.cjs](../desktop/test/voice-correction-check.cjs)

<a id="feature-36"></a>

#### 36. Dispatch and follow helper assignments

Run background work with its own tools, identity, deadline and observable progress.

**Lifecycle.** Voice or a user action submits an assignment and captures relevant context, including a page reference. A managed run selects its provider, gets scoped tool access and journals its calls and progress. Follow/status can read it while running. At completion the attachment is revoked and a result is returned or delivered to voice; if the call is absent, delivery can wait for the next call.

**Consumers and constraints.** User, voice, orchestration, process panel and permitted shared clients. Closing the book cancels active runs. Following up can reuse the provider conversation under the book’s retention policy.

**Dependencies.** Captured context and grants → managed run store → provider plus scoped tools → journal → dispatch result or late delivery.

**Implementation.** [host/coordinate.cjs](../desktop/host/coordinate.cjs) · [host/agents.cjs](../desktop/host/agents.cjs) · [host/local-api.cjs](../desktop/host/local-api.cjs) · [host/voice-results.cjs](../desktop/host/voice-results.cjs) · [host/session-view.cjs](../desktop/host/session-view.cjs)

**Product reference.** [guide/dispatch.md](../desktop/guide/dispatch.md)

**Related checks.** [host/helper-sessions.test.cjs](../desktop/host/helper-sessions.test.cjs)

<a id="feature-37"></a>

#### 37. Diagnose failures and read large results

Inspect a run’s actual work and retrieve long outputs without rerunning the assignment.

**Lifecycle.** A run records stage, provider activity, tool calls and output. agent.diagnose summarizes the failure; agent.logs and agent.follow expose details. An oversized tool result is stored as kept book content and returned as a handle. result.read pages it, result.search locates matches and runtime materialization disappears when the book closes.

**Consumers and constraints.** Helpers deciding whether to retry, voice reporting an outcome, session views and authorized clients. Reading a finished result requires the book and relevant access, not an active provider process.

**Dependencies.** Run ID, journal and kept result files → scoped reads → range or search response. A temporary file path also depends on the open runtime directory.

**Implementation.** [host/agents.cjs](../desktop/host/agents.cjs) · [host/session-view.cjs](../desktop/host/session-view.cjs) · [host/results.cjs](../desktop/host/results.cjs) · [host/librorum-file.cjs](../desktop/host/librorum-file.cjs)

**Product reference.** [guide/dispatch.md](../desktop/guide/dispatch.md) · [guide/troubleshooting.md](../desktop/guide/troubleshooting.md)

**Related checks.** [host/results.test.cjs](../desktop/host/results.test.cjs)

<a id="feature-38"></a>

#### 38. Remember conversations and link working context

Carry useful facts and user-selected file references across calls and assignments.

**Lifecycle.** Conversation events and explicit notes are kept with the book. Startup builds a briefing from permitted history and settings; recall retrieves notes/turns. File/folder links store a path and metadata, can become missing, and are attached to a helper assignment. Removing a link leaves the external file intact. The user can clear history or notes.

**Consumers and constraints.** Voice, helpers, user Settings and file picker. Replay behavior depends on voice route. The UX inventory records gaps in inspecting stored conversations and in showing replay settings only where consumed.

**Dependencies.** Book memory records and linked paths → startup limits and briefing → selected route and assignment context → user inspect/clear.

**Implementation.** [host/voice-memory.cjs](../desktop/host/voice-memory.cjs) · [host/context-links.cjs](../desktop/host/context-links.cjs) · [voice/startup.cjs](../desktop/voice/startup.cjs) · [renderer/context-links.mjs](../desktop/renderer/context-links.mjs)

**Product reference.** [guide/memory-and-context.md](../desktop/guide/memory-and-context.md)

**Related checks.** [host/voice-memory.test.cjs](../desktop/host/voice-memory.test.cjs) · [host/context-links.test.cjs](../desktop/host/context-links.test.cjs)

<a id="feature-39"></a>

#### 39. Follow another host’s sessions

Observe work owned by another AHP host in the local book’s session and signal views.

**Lifecycle.** A user-configured host connects over a local socket. The client initializes, follows remote sessions and translates committed actions to session events. The journal and process projection update, and selected wake-worthy events can reach a listener. Removing or closing the connection ends following; remote work remains owned by its host.

**Consumers and constraints.** Session tree, processes source, assistant and local user. Depends on AHP availability, host/session identity and replay deduplication.

**Dependencies.** User’s host selection → local socket/AHP client → event normalization → book journal and session projection.

**Implementation.** [host/ahp-follow.cjs](../desktop/host/ahp-follow.cjs) · [sources/session-events.js](../desktop/sources/session-events.js) · [sources/managed-projector.js](../desktop/sources/managed-projector.js) · [host/session-view.cjs](../desktop/host/session-view.cjs)

**Product reference.** [guide/dispatch.md](../desktop/guide/dispatch.md)

**Related checks.** [host/ahp-follow.test.cjs](../desktop/host/ahp-follow.test.cjs) · [test/sessions-check.cjs](../desktop/test/sessions-check.cjs)

<a id="feature-40"></a>

#### 40. Inspect prompt-cache usage

See whether repeated provider calls reuse cached input and what that means for latency.

**Lifecycle.** A provider route extracts usage/timings when supplied. The host normalizes accepted numeric fields and stores bounded samples. A summary groups them for inspection; development measurement scripts can exercise startup and repeated prompts. Missing provider metrics limit what can be inferred.

**Consumers and constraints.** User or agent inspecting model diagnostics, provider routing and developers measuring regressions. Samples exclude prompt bodies, credentials and tool results.

**Dependencies.** Provider counters → normalization and sample limits → per-book metrics → summary by route.

**Implementation.** [host/cache-metrics.cjs](../desktop/host/cache-metrics.cjs) · [host/endpoint-cache.cjs](../desktop/host/endpoint-cache.cjs) · [host/models.cjs](../desktop/host/models.cjs) · [dev/measure-startup-cache.cjs](../desktop/dev/measure-startup-cache.cjs)

**Product reference.** [guide/models.md](../desktop/guide/models.md)

**Related checks.** [host/cache-metrics.test.cjs](../desktop/host/cache-metrics.test.cjs)

### Execute, integrate and share

<a id="feature-41"></a>

#### 41. Run a command with an explicit owner and approval

Let an agent request a local operation while the user sees, approves or stops it where required.

**Lifecycle.** shell.run evaluates the caller’s ask/allow/off policy. An awaiting request creates an approval surface; user approval starts the process in the project folder. Output and state are readable by process ID. Wait/read timeouts prompt another status read. The owning call or run ending stops the process tree unless the user transferred ownership to the book.

**Consumers and constraints.** User, voice, helpers, shell panel, processes source and command-status notes. Depends on the OS process guard, permissions and optional wallet injection/redaction. A declined request has an outcome even though no child ran.

**Dependencies.** Caller policy → approval surface → OS process owner → shell output/state → source projection and command notes.

**Implementation.** [host/shell.cjs](../desktop/host/shell.cjs) · [host/processes.cjs](../desktop/host/processes.cjs) · [host/command-notes.cjs](../desktop/host/command-notes.cjs)

**Product reference.** [guide/commands.md](../desktop/guide/commands.md) · [guide/secrets.md](../desktop/guide/secrets.md)

**Related checks.** [host/command-status.test.cjs](../desktop/host/command-status.test.cjs) · [host/shell.test.cjs](../desktop/host/shell.test.cjs) · [test/command-status-check.cjs](../desktop/test/command-status-check.cjs)

<a id="feature-42"></a>

#### 42. Use an interactive terminal

Give the user a live terminal inside a placed block and preserve the placement across sessions.

**Lifecycle.** Opening Terminal creates a terminal panel and launches a platform PTY. Keystrokes and resize messages go to the session; retained bytes and streamed output feed xterm. Shell exit leaves a stopped view offering restart. Book close ends the shell, while reopening can still show the saved panel.

**Consumers and constraints.** User, terminal renderer and OS shell. Agent shell.run follows a separate request/approval path. Native helpers or platform fallbacks determine process and PTY behavior.

**Dependencies.** Terminal view and geometry → terminal service → POSIX/Windows PTY → byte history and xterm.

**Implementation.** [runtime/terminal.mjs](../desktop/runtime/terminal.mjs) · [runtime/platform/index.cjs](../desktop/runtime/platform/index.cjs) · [renderer/panels.mjs](../desktop/renderer/panels.mjs) · [host/processes.cjs](../desktop/host/processes.cjs)

**Product reference.** [guide/commands.md](../desktop/guide/commands.md)

**Related checks.** [runtime/runtime.test.mjs](../desktop/runtime/runtime.test.mjs) · [test/terminal-check.cjs](../desktop/test/terminal-check.cjs)

<a id="feature-43"></a>

#### 43. Manage credentials and enforce allowed uses

Keep named credentials in the book and let approved features use them without exposing values.

**Lifecycle.** The user creates a token/key/login and chooses its allowed uses. Tool callers discover only permitted metadata. Shell execution, browser sign-in, model endpoints or an API utility request a credential at use time; purpose/origin is checked, outputs are redacted. Update or removal changes subsequent uses. Whole-book sealing also covers wallet contents.

**Consumers and constraints.** User, browser, shell, API and provider code. Platform key storage and book protection affect at-rest handling; any future unified search needs an explicit safe metadata projection.

**Dependencies.** Book wallet, OS key storage where available and allowed-use list → purpose-specific consumer → redacted outward result.

**Implementation.** [host/wallet.cjs](../desktop/host/wallet.cjs) · [host/books-host.cjs](../desktop/host/books-host.cjs) · [host/api.cjs](../desktop/host/api.cjs) · [host/browser.cjs](../desktop/host/browser.cjs)

**Product reference.** [guide/secrets.md](../desktop/guide/secrets.md)

**Related checks.** [host/wallet.test.cjs](../desktop/host/wallet.test.cjs)

<a id="feature-44"></a>

#### 44. Browse and inspect a web session

Embed an isolated browser, navigate a site, inspect its page or network and sign in where authorized.

**Lifecycle.** Opening a URL creates a browser panel/session and native view. Its bounds track layout. Capture records console/network data; inspection tools return redacted observations. Wallet-backed login checks origin before filling allowed fields. Embedded preload can observe a user sign-in when saving is enabled. Closing the session discards its in-memory browsing state.

**Consumers and constraints.** User, permitted assistant/browser tools, wallet and workflow recording. Helper rights differ between observation and operating the browser. The guide assigns the actual recorded workflow gestures to the user.

**Dependencies.** Panel bounds and owner → Electron embedded view/session → devtools or isolated preload → redaction and wallet origin checks.

**Implementation.** [host/browser.cjs](../desktop/host/browser.cjs) · [host/browser-preload.cjs](../desktop/host/browser-preload.cjs) · [host/browser-devtools.cjs](../desktop/host/browser-devtools.cjs) · [renderer/panels.mjs](../desktop/renderer/panels.mjs)

**Product reference.** [guide/browser.md](../desktop/guide/browser.md)

**Related checks.** [host/browser-signin.test.cjs](../desktop/host/browser-signin.test.cjs) · [test/browser-workflow-check.cjs](../desktop/test/browser-workflow-check.cjs)

<a id="feature-45"></a>

#### 45. Record a workflow, approve a contract and run a utility

Turn a user-demonstrated web task into repeatable declared API requests.

**Lifecycle.** Start recording, perform the task, then stop and inspect the captured redacted traffic. The assistant proposes a contract and parameterized steps. The user reviews the contract and enables the utility, with review for mutations. program.run resolves inputs and credentials, executes steps and may publish normalized rows to a book source. A cron occurrence can invoke the same program; failures identify the step.

**Consumers and constraints.** User, browser recorder, assistants authoring drafts, wallet, API runner, source views and triggers. Revised contracts return to draft. Replaying browser gestures is outside the documented flow.

**Dependencies.** Recorded requests → contract and utility definitions → user approval → HTTP request(s) and wallet → optional published source.

**Implementation.** [host/browser-recordings.cjs](../desktop/host/browser-recordings.cjs) · [host/browser-devtools.cjs](../desktop/host/browser-devtools.cjs) · [host/api.cjs](../desktop/host/api.cjs) · [renderer/settings.mjs](../desktop/renderer/settings.mjs)

**Product reference.** [guide/apis.md](../desktop/guide/apis.md) · [guide/browser.md](../desktop/guide/browser.md)

**Related checks.** [host/api.test.cjs](../desktop/host/api.test.cjs) · [host/browser-recordings.test.cjs](../desktop/host/browser-recordings.test.cjs)

<a id="feature-46"></a>

#### 46. Use external MCP tools from the book

Connect servers and grant their tools to selected caller roles.

**Lifecycle.** The user registers a stdio or HTTP server and configures credentials and eligible agents. Discovery retrieves tool descriptions and schemas. Namespaced calls run under the caller’s grants and command timeout; results return to that caller. Disconnecting or closing the workspace releases the connection and owned server process.

**Consumers and constraints.** Voice, dispatched helpers, Settings and external servers. stdio uses the process runtime, authenticated HTTP can use the wallet. Provider-owned file tools have a separate authority path.

**Dependencies.** User’s server config and role grants → MCP transport/discovery → command broker → external server response.

**Implementation.** [host/mcp-servers.cjs](../desktop/host/mcp-servers.cjs) · [host/commands.cjs](../desktop/host/commands.cjs) · [host/models.cjs](../desktop/host/models.cjs) · [renderer/mcp-settings.mjs](../desktop/renderer/mcp-settings.mjs)

**Product reference.** [guide/mcp-and-sharing.md](../desktop/guide/mcp-and-sharing.md)

**Related checks.** [host/mcp-servers.test.cjs](../desktop/host/mcp-servers.test.cjs) · [test/mcp-check.cjs](../desktop/test/mcp-check.cjs)

<a id="feature-47"></a>

#### 47. Share selected book resources with outside clients

Expose only user-selected content and operations to a named, revocable client.

**Lifecycle.** User chooses the book’s maximum sharing scope and a narrower client scope, then issues a token. The local socket bridge or optional loopback HTTP endpoint authenticates the client. Discovery, reads and subscriptions check scope; clients can poll signals or follow permitted sessions. Rotating or revoking a token invalidates access and cuts connections.

**Consumers and constraints.** Outside MCP/AHP clients, local owner, scoped run attachments and sharing controls. A new workspace starts private. Network tunnels, if any, are user-managed outside Adam.

**Dependencies.** Sharing maximum and client token/scope → local transport authentication → authorization per operation or resource → revocation.

**Implementation.** [host/sharing.cjs](../desktop/host/sharing.cjs) · [host/local-api.cjs](../desktop/host/local-api.cjs) · [host/stdio-client.cjs](../desktop/host/stdio-client.cjs) · [mcp-client.cjs](../desktop/mcp-client.cjs) · [ahp-client.cjs](../desktop/ahp-client.cjs)

**Product reference.** [guide/mcp-and-sharing.md](../desktop/guide/mcp-and-sharing.md) · [guide/access.md](../desktop/guide/access.md)

**Related checks.** [host/sharing.test.cjs](../desktop/host/sharing.test.cjs)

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

## Verification and coverage limits

- Ran the repository’s default `npm test` with Node 24.20.0. It discovered **541 tests: 529 passed, 12 skipped, zero failures**. The skips cover platform-specific and conditional runtime cases. This result applies to this working tree.
- Ran the isolated CI failure/recovery probe described in [feature 29](#feature-29) against the actual source and trigger implementations using a disposable store and a local assistant callback.
- Inspected the Electron entry points, renderer consumers and packaged verification scripts. Interactive packaged runs, actual account sign-in, physical microphone/playback and cross-platform release checks were outside this pass. The release self-check and [live checks guide](../desktop/test/LIVE-CHECKS.md) describe their separate coverage.
- Open behavioral questions include the undo contract, the extent of unified search across resources within an open book, precise placement around pins, and whether a second identical failure after recovery should dispatch again. Each is attached to its feature above.
