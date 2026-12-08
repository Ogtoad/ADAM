# Adam repository map

Working-tree snapshot covering 372 files, including this map. The inventory includes Git-tracked files and non-ignored untracked files. Installed dependencies, build output and Git internals are outside the inventory.

Use the directory tree to locate a file. Its catalogue entry links to the source, names the features it exposes, and shows relationships in both directions. Each relationship carries its evidence type. A documentation link, test, file generator or license reference has a different role from a production caller. Module imports name the destructured exports or the local module binding.

## Follow a feature across the repository

- **Find a passage.** [Search UI](../desktop/renderer/search.mjs) submits `canvas.search` via [renderer controls](../desktop/renderer/ui.mjs). The [preload bridge](../desktop/preload.cjs) invokes `workspace:command` in [Electron main](../desktop/main.cjs). The [workspace](../desktop/host/workspace.cjs) registers the [canvas search and navigation handlers](../desktop/host/canvas-write.cjs). Selecting a match submits `canvas.goto`. The [voice tool map](../desktop/host/voice-tools.cjs) exposes the search operation as `search_pages`.

- **Read a numbered page.** The [voice tool map](../desktop/host/voice-tools.cjs) maps `read_view_page` to `read.page`. The [workspace handler](../desktop/host/workspace.cjs) calls [page-reference](../desktop/host/page-reference.cjs), which resolves the request against the captured view and returns block references. [Chapter storage](../desktop/host/chapter-blocks.cjs) owns ordered content.

- **Read a guide topic.** A client calls `guide.list` or `guide.read`. The [guide service](../desktop/host/guide.cjs) enumerates Markdown files and resolves the requested topic by filename. Each topic therefore has a runtime consumer even when no JavaScript file imports it.

## Directory tree

The annotations and reverse links for each leaf follow under **File catalogue**.

```text
harness-workspace/
├── .github/
│   └── workflows/
│       └── build.yml  — GitHub Actions workflow for platform builds, checks, packaging and releases.
├── .gitignore  — Patterns for local dependencies, build products and other untracked output.
├── LICENSE  — MIT license for the repository.
├── README.md  — Product overview, supported workflows, installation and end-user documentation.
├── desktop/
│   ├── README.md  — Desktop-specific development and workspace documentation.
│   ├── RELEASE.md  — Release instructions covering platform packages, installers, checksums, signing and verification.
│   ├── WINDOWS-CHECK.md  — Checking an Adam build on Windows.
│   ├── adam-call.cjs  — Command-line client for submitting a workspace tool call to the running app.
│   ├── ahp-client.cjs  — Starts the stdio bridge in AHP mode.
│   ├── dev/
│   │   ├── icon/
│   │   │   ├── adam-app.png  — Rendered application tile used as a branding asset.
│   │   │   ├── adam-mark-dark-ink.png  — Dark standalone Adam mark.
│   │   │   ├── adam-mark.png  — Light standalone Adam mark.
│   │   │   ├── make-icon.py  — Processes the original artwork into light and dark marks, an application tile, PNG sizes and a Windows icon.
│   │   │   └── source.png  — Original artwork supplied to the icon generator.
│   │   ├── measure-prompt-cache.cjs  — Measures provider-side prompt caching through a tool-loop task on an OpenAI-compatible endpoint.
│   │   ├── measure-startup-cache.cjs  — Measures prompt reuse at voice and helper startup on the signed-in Codex route: a cold start, a quick reconnect, a restart after a call was…
│   │   ├── mock-adam.mjs  — Browser stand-in for preload.cjs: fakes window.adam so the renderer runs under Vite.
│   │   └── readme-media.cjs  — Records the animations in the README from the running app: the voice card through a call, widgets and live panels arriving on a page, and…
│   ├── guide/
│   │   ├── access.md  — Finding out what you can do. Ask the workspace what you hold and what is permitted before you try, and read refusals for what they say.
│   │   ├── apis.md  — API contracts and utilities. A recorded workflow can become an API contract and reusable utilities that run with a saved credential, once the…
│   │   ├── books.md  — Books. A book is the whole workspace in one file; agents can list and rename, and everything else about books is the user's.
│   │   ├── browser.md  — The embedded browser. A browser panel shows a web page inside Adam; agents can read the page and its traffic, sign in with a saved login, and…
│   │   ├── chapters-and-pages.md  — Chapters and pages. A book is organised into chapters, each with its own pages; these tools list, open, create and move them.
│   │   ├── commands.md  — Running commands. An agent runs a local command with `shell.run`; it appears in a shell widget on the page, where the user sees it, approves…
│   │   ├── dispatch.md  — Dispatching work to helpers. Longer work is handed to a helper: a background run with its own tools that reports back when it ends.
│   │   ├── export.md  — Export. A page, a chapter or the whole book can be saved as Markdown, standalone HTML or PDF.
│   │   ├── index.md  — Guide index. The topics of the Adam guide, each with what it covers; read one with `guide.read { topic }`.
│   │   ├── keys-and-gestures.md  — Keys and gestures. Everything the user does with the mouse and keyboard in the window: turning pages, writing, moving things, menus and…
│   │   ├── mcp-and-sharing.md  — MCP servers and sharing. Adam can use the tools of external MCP servers the user connected, and can share parts of the workspace with other…
│   │   ├── memory-and-context.md  — Memory and context. The voice assistant keeps notes and the conversation across calls, and the user can link files and folders to the…
│   │   ├── models.md  — Models. Which model does what, and what the user needs for each to work.
│   │   ├── overview.md  — What Adam is. Adam is a book of pages with a voice assistant and background helpers that read, write and act on it.
│   │   ├── panels.md  — Panels. A panel is a live box on a page: a source list, a browser, a terminal, a command or a widget.
│   │   ├── reading.md  — Reading the canvas. How to see what is on the pages, what the user has selected, and where things are.
│   │   ├── secrets.md  — The Secrets Wallet. Credentials are kept in the book's wallet; agents refer to them by name and never see a value.
│   │   ├── sources.md  — Sources. A source is a live set of entries (files, Git status, running work, a feed, a mailbox) that panels show and agents can read, search…
│   │   ├── themes.md  — Appearance and themes. The look of the book is a setting of the book: columns, type, spacing, density and a theme, changed live.
│   │   ├── triggers-and-schedules.md  — Triggers and schedules. Work can start by itself: when a connected source changes (a trigger) or at a time (a schedule).
│   │   ├── troubleshooting.md  — When something fails. What the common errors mean and what to do next, for agents and for the user.
│   │   ├── tutorial.md  — Tutorial: a first session. A walk through one sitting with Adam: a call, a page, a widget, a command, a chapter and a protected book.
│   │   ├── user-only.md  — What only the user can do. The actions no agent has a tool for, and where the user does each.
│   │   ├── widget-libraries.md  — Widget libraries. Scripted widgets can use external libraries (charts, diagrams) that the user has approved once and that Adam then serves…
│   │   ├── widget-scripts.md  — Widget scripts. An html element of a widget can carry a script that draws freely and talks to the workspace through the `adam` object.
│   │   ├── widgets.md  — Widgets. A widget is a panel you compose from elements: text, fields, choices, tables, progress, buttons and drawings, with live state the…
│   │   └── writing.md  — Writing on the canvas. Text goes onto a page as Markdown; blocks can then be replaced, erased or moved by id.
│   ├── host/
│   │   ├── LIBRORUM-FORMAT.md  — Book file specification covering SQLite tables, format versions, journal integrity and protected books.
│   │   ├── PLATFORMS.md  — Adam on Linux and Windows: the host's platform questions.
│   │   ├── access.cjs  — What each kind of agent can do in Adam, in one report: its tools (available and permitted), the canvas, files, local commands, and every…
│   │   ├── access.test.cjs  — Tests include “the report says per agent which tools, files, commands and sources it can use, and why a source is failing”.
│   │   ├── agents.cjs  — Persists managed helper runs and their journal, tracks run state and delivers or cancels work.
│   │   ├── agents.test.cjs  — Tests include “scoped AHP snapshot, pending approval, reconnect and cancellation of a turn, a handoff and its helpers”.
│   │   ├── ahp-follow.cjs  — Following the sessions of another AHP host: Adam as a client of a host that is not itself (Harness2's per-repository host, another agent host…
│   │   ├── ahp-follow.test.cjs  — Tests include “another host's sessions are followed: its actions are told as session signals, once”.
│   │   ├── api.cjs  — API connections learned from the browser.
│   │   ├── api.test.cjs  — Tests include “recorded traffic is grouped into endpoints with shapes and auth hints, without secrets”.
│   │   ├── book-crypto.cjs  — Sealing a book with its password.
│   │   ├── book-crypto.test.cjs  — Tests include “sealing round-trips, and a wrong password, a changed byte or a weakened header reveal nothing”.
│   │   ├── book-import.cjs  — Importing assets from another book.
│   │   ├── book-import.test.cjs  — Tests include “the registry lists every kind a book owns, and nothing of its history”.
│   │   ├── book-portability.test.cjs  — Tests include “a protected book sealed on Linux opens held in memory (Windows), keeps its paths, and opens on Linux again”.
│   │   ├── book-session.cjs  — An open book: where its database file is while it is open, and, for a protected book, keeping the sealed file on disk up to date.
│   │   ├── book-sources.cjs  — Sources kept in the book: records that an agent, or a script an agent or the user runs, hands to Adam to keep (source.put).
│   │   ├── book-sources.test.cjs  — Tests include “the first put makes a source in the book; later puts add, update and remove by id”.
│   │   ├── book-store.cjs  — Manages SQLite book and chapter records, delegates ordered content to chapter-blocks, reconstructs the editing view, and persists widget records.
│   │   ├── books-commands.cjs  — Tools for books and chapters, next to the page tools: list, create, rename and open chapters, move a page to another chapter, list the books…
│   │   ├── books-commands.test.cjs  — Tests include “chapter tools list, create, rename and open chapters; page tools work in the chapter showing”.
│   │   ├── books-host.cjs  — The app's books: which book is open, and the commands that change that (list, create, rename, open, open a file, save a copy,…
│   │   ├── books-host.test.cjs  — Tests include “switching books: nothing of book A is readable from book B, and A's workspace is closed completely first”.
│   │   ├── browser-devtools.cjs  — Developer tools for an Adam browser session, kept by the host: console output and network traffic recorded from the page's debugging…
│   │   ├── browser-devtools.test.cjs  — Tests include “console output and network requests are recorded for agents, with secrets replaced”.
│   │   ├── browser-preload.cjs  — Observes sign-in forms in an embedded web page and sends the captured sign-in event to its host.
│   │   ├── browser-recordings.cjs  — Workflow recordings of the embedded browser.
│   │   ├── browser-recordings.test.cjs  — Tests include “a named recording keeps only the requests made while it ran, redacted, and survives a restart”.
│   │   ├── browser-signin.test.cjs  — Tests include “a sign-in form is recognised by its fields, whatever the site calls them”.
│   │   ├── browser.cjs  — Owns embedded browser sessions, navigation, sign-in capture and the browser tools exposed to the workspace.
│   │   ├── cache-metrics.cjs  — Prompt-cache measurements for every model route, kept with the book as a bounded ring of samples in one keyed document.
│   │   ├── cache-metrics.test.cjs  — Tests include “samples keep counts only, in a bounded ring kept in the document store”.
│   │   ├── cancel.cjs  — Carries cancellation through asynchronous command handlers and exposes checkpoints for interrupted operations.
│   │   ├── cancel.test.cjs  — Tests include “a timed-out command is stopped by the backend even though its handler ignores the signal”.
│   │   ├── canvas-diff.cjs  — What a save changed in the canvas, for the `canvas.updated` signal: the blocks and panels that are new, the ones whose content changed, and…
│   │   ├── canvas-diff.test.cjs  — Tests include “a save that changes nothing has an empty diff”.
│   │   ├── canvas-updated.test.cjs  — Tests include “canvas.updated names what a save added and changed, and who made it”.
│   │   ├── canvas-view.cjs  — Builds canvas overviews and selections and registers tools for inspecting the current view.
│   │   ├── canvas-view.test.cjs  — Tests include “overview merges document, measured layout and a suggested placement”.
│   │   ├── canvas-write.cjs  — Agent-facing canvas commands: write rich text from Markdown, erase blocks, open and close panels, and turn or show pages.
│   │   ├── canvas-write.test.cjs  — Tests include “markdown becomes canvas blocks with marks and links”.
│   │   ├── canvas.cjs  — Validates canvas documents and coordinates reads and changes against book storage.
│   │   ├── canvas.test.cjs  — Tests include “a fresh book starts with one chapter and one empty page”.
│   │   ├── chapter-blocks.cjs  — Stores ordered chapter blocks in SQLite and projects them into the page-shaped documents used by editing callers.
│   │   ├── chapter-blocks.test.cjs  — Tests include “v1 overflow migrates to one chapter row and restores the reading and widget anchors”.
│   │   ├── command-notes.cjs  — What becomes of a command reaches the voice call without the assistant's asking, at the right moment, as a developer note tied to the command:
│   │   ├── command-status.test.cjs  — Tests include “voice: approving a command during the call reaches the call as one note with the outcome, also when it exits at once”.
│   │   ├── commands.cjs  — Registers tool descriptors and handlers, validates calls against grants and schemas, and tracks cancellation and timed-out operations.
│   │   ├── connections.cjs  — Connections: the outside feeds a workspace is wired to.
│   │   ├── connections.test.cjs  — Tests include “connections become sources at once and are restored at the next start if they were live”.
│   │   ├── context-links.cjs  — Files and folders linked into the voice conversation's context.
│   │   ├── context-links.test.cjs  — Tests include “links are references with kind, size or entries, and outlast a restart”.
│   │   ├── coordinate.cjs  — Dispatches an assignment to managed agents, waits for its result and propagates cancellation.
│   │   ├── coordinate.test.cjs  — Tests include “pre-aborted coordination admits no run”.
│   │   ├── endpoint-cache.cjs  — What each OpenAI-compatible endpoint offers for provider-side prompt caching, in one place: the tool loop asks this module, never the…
│   │   ├── export-window.cjs  — The app's side of exporting: the save dialog, and PDF printing in a hidden window.
│   │   ├── export.cjs  — Exporting a page, a chapter or a whole book as a document.
│   │   ├── export.test.cjs  — Tests include “Markdown keeps every block kind and mark, escapes what would read as syntax”.
│   │   ├── global-talk.cjs  — The talk key outside the window: optional (workspace-config.cjs globalTalk), for speaking to the voice assistant while another program has…
│   │   ├── global-talk.test.cjs  — Tests include “a binding is named the way Electron names a global key”.
│   │   ├── guide.cjs  — The guide: how Adam works and how to do things in it, as Markdown files in desktop/guide/, one per topic.
│   │   ├── guide.test.cjs  — Tests include “the guide lists its topics with title and summary, reads one, and names the topics when asked for one it lacks”.
│   │   ├── helper-sessions.test.cjs  — Tests include “voice follow-ups continue their task's Codex thread; new work and protected books do not keep one”.
│   │   ├── images.cjs  — Validates and handles inline image data in book documents.
│   │   ├── layout.cjs  — Validates panel descriptions and registers workspace operations for panel layout.
│   │   ├── library.cjs  — The library of one project folder: which book files there are and which one is current.
│   │   ├── library.test.cjs  — Tests include “the library lists book files with their title and protection, and keeps a missing one listed”.
│   │   ├── librorum-file.cjs  — The book file: one SQLite database that is Adam's own application file format.
│   │   ├── librorum-file.test.cjs  — Tests include “a book file is marked as ours and versioned; a closed book is exactly one file that passes the integrity check”.
│   │   ├── local-api.cjs  — Serves workspace requests over local IPC for clients running outside the Electron window.
│   │   ├── local-api.test.cjs  — Tests include “a worker run gets its own MCP attachment with exactly its tools, routed as that run, until revoked”.
│   │   ├── logical-edit.cjs  — Resolve tool targets against the current projection on every optimistic retry.
│   │   ├── mailbox.cjs  — The inbox of a book.
│   │   ├── mailbox.test.cjs  — Tests include “mail found in the folder is taken into the book and read from there”.
│   │   ├── mcp-servers.cjs  — External MCP servers Adam uses: the user connects them in Settings, MCP.
│   │   ├── mcp-servers.test.cjs  — Tests include “an external stdio MCP server: tools registered under namespaced names, called through the registry with permissions per agent…
│   │   ├── models.cjs  — Model providers and routing.
│   │   ├── models.test.cjs  — Tests include “settings validate, persist privately, and never expose the key”.
│   │   ├── page-reference.cjs  — Resolves numbered pages and block IDs against a captured chapter revision and measured view.
│   │   ├── page-reference.test.cjs  — Tests include “rendered columns interleave content and panels, count spans once, and keep pins separate”.
│   │   ├── panel-layout.cjs  — Where a panel sits and how big it is, kept in its placement: the column it starts in, how many columns it spans (1 or 2, snapped by the…
│   │   ├── panel-layout.test.cjs  — Tests include “placement size fields are checked with named errors”.
│   │   ├── platform.cjs  — The host's platform layer: every question whose answer depends on the operating system, answered in one place, one implementation per…
│   │   ├── platform.test.cjs  — Tests include “Windows: npm .cmd shims resolve to the program they run, an .exe as it is, a missing program to null”.
│   │   ├── processes.cjs  — Starts and owns process trees, propagates cancellation and cleans them up when their owner closes.
│   │   ├── processes.test.cjs  — Tests include “the guard runs here; a tree ends with its owner, grandchildren, nohup and setsid double forks included”.
│   │   ├── provider-sessions.cjs  — The provider sessions a book created, and removing them where the providers keep them.
│   │   ├── provider-sessions.test.cjs  — Tests include “collect and clear: the sessions a book names are its runs' and its voice helper's, and clearing forgets them all”.
│   │   ├── providers.cjs  — Invokes the GitHub CLI to read workflow runs and normalize their statuses for a workspace source.
│   │   ├── results.cjs  — Retains large tool results and registers operations to read them back in parts.
│   │   ├── results.test.cjs  — Tests include “a large result is kept whole in a file that can be searched and read in ranges”.
│   │   ├── session-notes.cjs  — What the journal says reaches the voice call without the assistant's asking, as developer notes, for two things it could not otherwise know…
│   │   ├── session-notes.test.cjs  — Tests include “what a helper puts on the page is told to the call once, with ids to point at”.
│   │   ├── session-view.cjs  — Live visibility of agent sessions for whoever orchestrates them: the session tree (who asked, parent and children), what each is doing now,…
│   │   ├── session-view.test.cjs  — Tests include “AHP: an orchestrator sees the session tree, tool calls, streamed output and completion live, in order, and the same again on…
│   │   ├── settings.cjs  — Resolves and validates the workspace folder from launch options, environment and saved settings.
│   │   ├── settings.test.cjs  — Tests include “the workspace folder comes from the argument, the settings file, or a private default”.
│   │   ├── sharing.cjs  — What Adam shares with outside MCP clients (another Adam, Claude, ChatGPT through a tunnel, an inspector), and with whom.
│   │   ├── sharing.test.cjs  — Tests include “a new workspace shares nothing; a client gets only its scope inside the workspace's, checked on every call”.
│   │   ├── shell.cjs  — Subprocesses that agents launch, each shown in a shell widget on the canvas.
│   │   ├── shell.test.cjs  — Tests include “an allowed command runs at once in a shell widget, streams output, takes input and reports its exit”.
│   │   ├── source-watch.cjs  — Subscriptions for the voice helper: it watches a source and Adam hands it what changed as ADAM_SIGNAL developer notes during a call.
│   │   ├── stdio-client.cjs  — Connect an MCP stdio client to the running app's private local server: a unix socket on Linux, a named pipe on Windows (platform.cjs…
│   │   ├── style-classes.cjs  — The shared CSS classes of the app (renderer/classes.css), read from the stylesheet itself: each "@class name: purpose" comment there is one…
│   │   ├── tables.cjs  — Tables in the document: a block { kind: 'table', align, runs: [], rows, aligns }.
│   │   ├── text-colours.cjs  — The text colours of the document, read from the design tokens (renderer/tokens.css): every "--hue-<name>" there is one colour a run of text…
│   │   ├── text-colours.test.cjs  — Tests include “the palette is read from tokens.css and every colour is readable on black and on the white export”.
│   │   ├── themes.cjs  — Themes: one stylesheet that restyles Adam through its tokens, role classes and states (renderer/DESIGN.md, "Theme contract").
│   │   ├── themes.test.cjs  — Tests include “the built-in themes are the files in renderer/themes, the default first, and each keeps to the contract”.
│   │   ├── triggers.cjs  — Watches approved connections and starts agent turns when matching source events arrive.
│   │   ├── triggers.test.cjs  — Tests include “a trigger is off until the user enables it, watches only approved connectors, and wakes the assistant with source, time and…
│   │   ├── voice-actions.cjs  — Client-managed voice handoffs can carry natural-language requests as well as structured dynamic-tool calls.
│   │   ├── voice-actions.test.cjs  — Tests include “voice resolves an explicit target on the current page and delegates written work once”.
│   │   ├── voice-backend.test.cjs  — Tests include “the helper gets the role instructions and its reply to a handoff is spoken by the voice”.
│   │   ├── voice-intent.test.cjs  — Tests include “authorizes a concrete spoken deliverable and explicit delegation”.
│   │   ├── voice-memory.cjs  — What the voice assistant remembers in a workspace, kept in the workspace's own database so it outlasts a call and a restart.
│   │   ├── voice-memory.test.cjs  — Tests include “conversation and notes outlast a restart and brief the helper at the next call”.
│   │   ├── voice-results.cjs  — Results of work the voice assistant dispatched.
│   │   ├── voice-results.test.cjs  — Tests include “every dispatch ends in one report: spoken, noted, or kept for the next call”.
│   │   ├── voice-routing.test.cjs  — Tests include “provider notices and assistant transcripts cannot authorize work; duplicate human delivery authorizes once”.
│   │   ├── voice-session.test.cjs  — Tests include “Adam opens the session itself: the offer goes to the endpoint with the session it wrote, and the key stays in the host”.
│   │   ├── voice-startup.test.cjs  — Tests include “the stable prefix depends on settings and tools only, in a fixed order”.
│   │   ├── voice-tools.cjs  — Maps voice-facing tool names to workspace operations and defines the tools exposed to voice sessions.
│   │   ├── wake-listener.cjs  — Watches source signals flagged for wake-up and delivers them to the agent wake handler.
│   │   ├── wake-listener.test.cjs  — Tests include “a flagged signal wakes the orchestrator through its listener; an unflagged one, or one it does not listen for, wakes nobody”.
│   │   ├── wallet.cjs  — The Secrets Wallet: named credentials (API keys, tokens, logins) kept in one place.
│   │   ├── wallet.test.cjs  — Tests include “a secret is stored encrypted, never listed, and handed out only for an allowed use”.
│   │   ├── widget-actions.cjs  — Behaviour for widgets: methods and event bindings.
│   │   ├── widget-actions.test.cjs  — Tests include “an index widget opens pages and jumps to headings by itself, through bound methods and built-in actions”.
│   │   ├── widget-frame.cjs  — The document a scripted widget element runs in.
│   │   ├── widget-libraries.cjs  — Libraries scripted widgets may load: code the user chose to trust, fetched once by the host from a URL or a local file, kept with its…
│   │   ├── widget-libraries.test.cjs  — Tests include “two real libraries of different shapes are vendored, kept with their hashes and outlast a restart”.
│   │   ├── widget-rows.cjs  — A widget's live state (its values, rows, text and the user's responses) is served from the workspace's live store, where widget.set writes it…
│   │   ├── widget-rows.test.cjs  — Tests include “a widget is a row: its definition, placement, settings and state are kept and restored”.
│   │   ├── widgets-create.test.cjs  — Tests include “a successful create reports the panel id, and the widget and its live state exist exactly once”.
│   │   ├── widgets.cjs  — Validates widget specifications and registers commands for widget types, live values and events.
│   │   ├── widgets.test.cjs  — Tests include “validateWidget accepts a full spec and rejects bad ones”.
│   │   ├── workspace-config.cjs  — How the workspace looks: column count, typefaces, sizes and text formatting.
│   │   ├── workspace-config.test.cjs  — Tests include “a change is validated, stored, announced and survives a restart”.
│   │   └── workspace.cjs  — Assembles services for an open book. Registers workspace commands, routes callers to handlers and closes owned resources.
│   ├── main.cjs  — Electron main process. Opens the window and book, wires workspace, voice and subscription IPC, and launches packaged verification modes.
│   ├── mcp-client.cjs  — Starts the stdio bridge in MCP mode.
│   ├── package-lock.json  — Resolved versions and integrity hashes for the desktop dependency tree.
│   ├── package.json  — Desktop package identity, Electron entry point, runtime dependencies and Vite development command.
│   ├── packaging/
│   │   ├── archive.cjs  — Zip and tar.gz with Node's own zlib, so the build needs no archiver package or system zip tool.
│   │   ├── build.cjs  — Assembles Linux, Windows and macOS Electron distributions, produces platform archives and writes checksums.
│   │   ├── check-adam.ps1  — Runs the Adam release self-check with the package's own executable (no Node needed).
│   │   ├── file-type.cjs  — Registers (or removes) the .librorum file type for the current user, so a double-click on a book file opens it in this Adam: `adam…
│   │   ├── icons/
│   │   │   ├── adam-1024.png  — 1024 px raster application icon for packaging.
│   │   │   ├── adam-128.png  — 128 px raster application icon for packaging.
│   │   │   ├── adam-16.png  — 16 px raster application icon for packaging.
│   │   │   ├── adam-256.png  — 256 px raster application icon for packaging.
│   │   │   ├── adam-32.png  — 32 px raster application icon for packaging.
│   │   │   ├── adam-512.png  — 512 px raster application icon for packaging.
│   │   │   ├── adam-64.png  — 64 px raster application icon for packaging.
│   │   │   └── adam.ico  — Multi-resolution Windows application and installer icon.
│   │   ├── installer.nsi  — NSIS script defining Windows installation, shortcuts, file associations and uninstallation.
│   │   ├── mac.cjs  — What makes Electron's macOS distribution Adam.app: the bundle's names, its Info.plist, its icon, and its signature.
│   │   ├── packaging.test.cjs  — Tests include “zip: written archives read back, are byte-identical across runs, and keep Unix modes when asked”.
│   │   ├── plist.cjs  — Apple's XML property lists, as far as an app bundle's Info.plist uses them: dict, array, string, true, false, integer and real.
│   │   ├── release.json  — Shared product identity, platform executable names and release packaging metadata.
│   │   └── self-check.cjs  — The release self-check: runs a packaged Adam's --verify-workspace check on throwaway state and says PASS or FAIL.
│   ├── preload.cjs  — Exposes the sandboxed renderer’s workspace, window, voice and spelling APIs and transfers subscription ports.
│   ├── renderer/
│   │   ├── DESIGN.md  — Adam design system.
│   │   ├── address.mjs  — The address a person types for a browser panel, as the full address the browser opens.
│   │   ├── address.test.mjs  — Tests include “an address typed without a scheme gets one”.
│   │   ├── attention.mjs  — Attention: where on the page something is happening, said by whatever knows and heard by whatever wants to look.
│   │   ├── attention.test.mjs  — Tests include “what is attended reaches every listener until it stops listening”.
│   │   ├── books.mjs  — The book in the footer: its control (chapters.mjs draws it, before the chapter selector) opens the book's own menu: what the book is (title,…
│   │   ├── canvas.css  — Styles the page editor, canvas controls, panels and other visible workspace surfaces.
│   │   ├── chapter-flow.mjs  — A layout address names a position in chapter content.
│   │   ├── chapter-flow.test.mjs  — Tests include “sentence boundaries and a pinned interval paginate without changing paragraph identity or formatting”.
│   │   ├── chapters.mjs  — Renders footer navigation and menus for books, chapters and numbered pages.
│   │   ├── classes.css  — Defines reusable named UI classes shared by the app and widget authors.
│   │   ├── columns.mjs  — Writing in the column that was clicked (main.mjs).
│   │   ├── columns.test.mjs  — Tests include “a click in a column the text has not reached makes a block that starts in that column”.
│   │   ├── context-links.mjs  — Menu entries for the files and folders linked to the voice conversation's context: adding them through the host's picker, and seeing and…
│   │   ├── context-links.test.mjs  — Tests include “a link is named by its path in the workspace, or the last part of its path”.
│   │   ├── design.test.mjs  — Tests include “the stylesheets take colours, type, radii, motion and layers from the tokens”.
│   │   ├── document.mjs  — Converts editable DOM into block runs and back, preserving formatting, selections and caret positions.
│   │   ├── document.test.mjs  — Tests include “colouring a range splits the runs at its edges and leaves the rest alone”.
│   │   ├── drag.mjs  — Moving things by dragging, one mechanism for all of them.
│   │   ├── drag.test.mjs  — Tests include “insertionIndex: before the box whose middle the point is above, along a column”.
│   │   ├── frame.css  — Styles the document hosted inside a scripted widget frame.
│   │   ├── history.mjs  — Undo and redo of the user's own changes to the document (main.mjs hooks it into queueOperation).
│   │   ├── history.test.mjs  — Tests include “an edit is undone and redone from what it did to the model”.
│   │   ├── index.html  — Defines the Electron window’s document shell, canvas, footer, dialogs, stylesheets and script entry points.
│   │   ├── keys.mjs  — The window's key bindings: which keys run which action, and which key is held to move and resize things on the page (the layout key).
│   │   ├── keys.test.mjs  — Tests include “the host accepts exactly the actions, layout keys and number of bindings the window has”.
│   │   ├── layout.css  — Defines the geometry of page columns, panel placement and associated editor controls.
│   │   ├── layout.mjs  — Layout containers: how wide a panel is in columns, how its size and padding are painted, and how the workspace's container settings (page…
│   │   ├── layout.test.mjs  — Tests include “a panel spans what it asks for, within the layout”.
│   │   ├── libraries-pane.mjs  — Settings, Libraries: the external libraries scripted widgets may load.
│   │   ├── lists.mjs  — Nested lists: how deep a list item may go, and the branches a theme draws from an item to its sub-items (the 1930s theme: square branches…
│   │   ├── lists.test.mjs  — Tests include “levels: only list items have one, within 0…4”.
│   │   ├── main.mjs  — Boots the editor, renders the chapter, handles input and layout, and coordinates host events with saves and redraws.
│   │   ├── mcp-settings.mjs  — Settings, MCP: the external MCP servers Adam uses, and Settings, Sharing: what Adam itself shares with outside MCP clients and which clients…
│   │   ├── media.mjs  — Implements browser audio capture, realtime and pipeline calls, turn detection and timing measurements.
│   │   ├── media.test.mjs  — Tests include “a turn starts on speech that lasts and ends on a pause, not on a click or a breath between words”.
│   │   ├── models.mjs  — The Models settings pane: which provider and model each role runs on, and for every provider what it needs before it can answer (sign-in,…
│   │   ├── moves.mjs  — Connects drag interactions to block, panel, page and chapter moves.
│   │   ├── naming.mjs  — Naming in place, with no dialog: a name on screen (the chapter selector, the book control, an entry of a menu) turns into a text field…
│   │   ├── outlines.mjs  — Holding Ctrl shows the canvas's layout containers: the page area, the columns with the gaps between them, and the panels; and what can be…
│   │   ├── page-blocks.mjs  — What the page's blocks do beyond running text: list items that nest (Tab, Shift+Tab) and tables.
│   │   ├── page-wheel.mjs  — Turning pages with the wheel: over a part of the page that does not scroll, a wheel notch down goes to the next page and a notch up to the…
│   │   ├── page-wheel.test.mjs  — Tests include “one mouse notch turns one page, either way”.
│   │   ├── panel-anchor.mjs  — Translates between a panel’s placement in the projected view and its anchor in chapter content.
│   │   ├── panels.mjs  — Builds the panels displayed on a page and connects their views to source updates.
│   │   ├── pointing.mjs  — Pointing: what the voice assistant (or a helper) is pointing out on the page, kept marked for as long as it is being talked about.
│   │   ├── pointing.test.mjs  — Tests include “pointed at with nothing said, a thing is held for a while and then let go”.
│   │   ├── projection.mjs  — A source projection kept current from subscription frames (snapshot, event, checkpoint, reset, revoked), as the host delivers them.
│   │   ├── projection.test.mjs  — Tests include “a projection applies snapshot, changes, status, checkpoint, reset and revoked”.
│   │   ├── resize.mjs  — Column-snapped resizing: every panel in a column has a handle on one side edge.
│   │   ├── scope.mjs  — Draws and animates the voice widget’s audio line and listening eye.
│   │   ├── scrollbar.mjs  — The scrollbar component: one track for any scrollable area, drawn as a stack of short horizontal bars (segments) when the theme shows it,…
│   │   ├── scrollbar.test.mjs  — Tests include “a track holds one segment per pitch, within bounds”.
│   │   ├── search.mjs  — Workspace search: Ctrl+F (Cmd+F) opens a bar over the page and finds text on every page, headings and body alike, through the host's…
│   │   ├── settings.mjs  — The settings dialog behind the cog.
│   │   ├── settle.mjs  — What the window does when the host refuses a save for a reason other than a newer revision (a document the host will not take as it is).
│   │   ├── settle.test.mjs  — Tests include “each waiting change is saved on its own: what the host takes is kept, what it refuses is given up”.
│   │   ├── spelling.mjs  — Spelling in the page menu: the word under a right-click, as text offsets, for the spell checker to judge and a suggestion to replace.
│   │   ├── spelling.test.mjs  — Tests include “the word under a click, by offset”.
│   │   ├── subscriptions.mjs  — Subscriptions from the host arrive as MessagePorts: the host answers `adam.subscribe` with an id and transfers a port carrying that id.
│   │   ├── subscriptions.test.mjs  — Tests include “a waiting port is kept under its id; a second one for the id takes its place”.
│   │   ├── theme.mjs  — The theme in effect (DESIGN.md, "Theme contract"): its stylesheet goes in after the app's own, and <html> carries theme-<name> and…
│   │   ├── theme.test.mjs  — Tests include “no text can close the style element it is written into”.
│   │   ├── themes/
│   │   │   ├── 1930s.css  — Theme "1930s": a printed book of the 1930s, in the dark (DESIGN.md, "Theme contract").
│   │   │   ├── OFL-1930s.txt  — Font attribution and SIL Open Font License terms for the bundled typeface.
│   │   │   ├── OFL-Caladea.txt  — Font attribution and SIL Open Font License terms for the bundled typeface.
│   │   │   ├── dark.css  — Theme "dark": the default look of Adam.
│   │   │   └── plain.css  — Theme "plain": a deliberately different, plain test theme (DESIGN.md, "Theme contract"):
│   │   ├── tokens.css  — Defines shared design tokens for colour, typography, spacing and motion.
│   │   ├── ui.mjs  — Provides shared DOM controls, forms, notices, clipboard helpers and the renderer’s workspace call function.
│   │   ├── voice-eye.mjs  — The listening eye: what the voice widget's line does between the assistant's words.
│   │   ├── voice-eye.test.mjs  — Tests include “no call: the line lies flat with its dot, and stays still”.
│   │   ├── voice-levels.test.mjs  — Tests include “replies, errors and prompts are essential; progress is status; the rest is debug”.
│   │   ├── voice-log.mjs  — The voice widget's log: the shape it hangs in under the circle, and whether it follows new lines.
│   │   ├── voice-log.test.mjs  — Tests include “the widget is sized by the window and the log hangs below the circle”.
│   │   ├── voice-state.mjs  — Tracks call, input, output and helper-work state and derives the status shown by the voice widget.
│   │   ├── voice-state.test.mjs  — Tests include “no call: nothing is heard, and a call that ends forgets everything”.
│   │   ├── voice-wrap.mjs  — Text wrapping around the voice widget.
│   │   ├── voice-wrap.test.mjs  — Tests include “a column loses only what the circle takes of it, line by line”.
│   │   └── voice.mjs  — Renders the voice control and activity log, starts and stops calls, and reflects host and media events in the UI.
│   ├── runtime/
│   │   ├── PLATFORMS.md  — Processes and terminals on Linux and Windows.
│   │   ├── guard.py  — The process guard: the kernel's half of the process law (desktop/host/processes.cjs).
│   │   ├── platform/
│   │   │   ├── index.cjs  — The one place that chooses the operating system's process and terminal layer.
│   │   │   ├── posix.cjs  — The process and terminal layer on Linux and macOS: see index.cjs for the interface and PLATFORMS.md for the reasons.
│   │   │   ├── windows-command.cjs  — Windows command lines, executable lookup and environments: pure functions, tested on any system (platform.test.cjs).
│   │   │   └── windows.cjs  — The process and terminal layer on Windows: see index.cjs for the interface and PLATFORMS.md for the reasons.
│   │   ├── platform.test.mjs  — Tests include “the platform is chosen in one place and has both interfaces”.
│   │   ├── posix/
│   │   │   ├── adam-posix.c  — adam-posix: the process guard and the pseudoterminal for Linux and macOS, in one program.
│   │   │   └── build.cjs  — Builds runtime/posix/adam-posix from adam-posix.c: the process guard and pseudoterminal for Linux and macOS (PLATFORMS.md).
│   │   ├── runtime.test.mjs  — Tests include “PTY handles measured resize, command echo, bounded replay, and explicit stop”.
│   │   ├── terminal.mjs  — Owns terminal sessions and retained output history, forwarding input, resize and shutdown to the platform layer.
│   │   ├── terminal.py  — PTY bridge for Linux and macOS.
│   │   ├── win/
│   │   │   ├── adam-win.c  — Native Windows helper that owns child process trees and provides a pseudoterminal.
│   │   │   └── build.cjs  — Builds runtime/win/adam-win.exe (x64) from adam-win.c with clang and lld, on Linux or on Windows.
│   │   └── windows.test.mjs  — Tests include “Windows: a tree ends with its owner, detached children and orphans included; one adopted after the end is killed at once”.
│   ├── sources/
│   │   ├── SOURCES.md  — Contract for source registration, journal events, subscriptions, schedules and panels that consume source entries.
│   │   ├── adapters.js  — Installs built-in workspace data sources and translates external records into live source entries.
│   │   ├── index.js  — The live-sources store: a journal of events (live_events), the current entries of every source (live_entries), the batches already applied…
│   │   ├── managed-projector.js  — Projects managed-agent session events into live source updates.
│   │   ├── schedules.js  — Parses cron expressions and runs scheduled callbacks.
│   │   ├── session-events.js  — What an AHP action says happened in a session, in one vocabulary for everyone who follows sessions: the tool-call face…
│   │   ├── sources.test.js  — Tests include “atomic projection, idempotent batch and scoped cursor survive restart”.
│   │   └── validation.js  — Provides identifier and record predicates and an assertion helper for source operations.
│   ├── test/
│   │   ├── LIVE-CHECKS.md  — Live checks: signals, the eye, pointing, sessions.
│   │   ├── browser-workflow-check.cjs  — Real-app check of workflow recording and sign-in capture in the embedded browser, against a small login form and a fake API served here.
│   │   ├── canvas-features-check.cjs  — Exercises tables, nested lists, scrollbars, tall widgets and drag feedback through the Electron window.
│   │   ├── codex-route-thinking.cjs  — An experiment, not a check: on a call Codex opens, can a model of another provider think?
│   │   ├── codex-session-update.cjs  — An experiment, not a check: does the session Codex opens for a call accept a session.update from our side of its data channel?
│   │   ├── command-status-check.cjs  — Real-app check: the user approves a command in its shell widget (the Run button) and whoever started it learns of it without asking.
│   │   ├── connector-check.cjs  — Real-app check of a connector (a command connection): proposed, it does nothing; approved, the book runs it, what it puts lands in the book's…
│   │   ├── context-check.cjs  — Real-app checks for files and folders linked to the conversation's context.
│   │   ├── editing-check.cjs  — Real-app check of editing across blocks, driven by the window's own keyboard (sendInputEvent) and the clipboard: Ctrl+B over a selection that…
│   │   ├── electron-check.cjs  — Drives the packaged application through its window and workspace and invokes the feature-specific verification routines.
│   │   ├── fake-cache-endpoint.cjs  — A stand-in chat-completions endpoint for tests and the dry run of the measurement script.
│   │   ├── fixtures/
│   │   │   └── widget-libraries/
│   │   │       ├── d3.LICENSE.txt  — Redistribution terms for d3.
│   │   │       ├── d3.min.js  — Vendored D3 browser bundle for the widget library integration check.
│   │   │       ├── uPlot.LICENSE.txt  — Redistribution terms for uPlot.
│   │   │       ├── uPlot.esm.js  — Vendored uPlot ES module for the widget library integration check.
│   │   │       └── uPlot.min.css  — Vendored uPlot stylesheet loaded alongside its plotting module.
│   │   ├── keys-check.cjs  — Exercises customizable keyboard bindings and their settings pane through window input.
│   │   ├── layout-check.cjs  — Real-app checks for the layout interactions: column-snapped resizing of a panel, Ctrl outlines, Ctrl+scroll adjustments, and that Ctrl+wheel…
│   │   ├── libraries-check.cjs  — Real-app checks for widget libraries: two real libraries of different shapes (uPlot, an ES module with a stylesheet; d3, a classic UMD…
│   │   ├── mcp-check.cjs  — Real-app checks for MCP in both directions and live session visibility: an external stdio MCP server connected through the host and used by…
│   │   ├── mod.cjs  — The keys the checks press, by platform, as the window's own defaults have them (renderer/ keys.mjs): the command key for shortcuts and for…
│   │   ├── moves-check.cjs  — Verifies footer controls, chapter naming and drag-to-move behavior with real window input.
│   │   ├── sessions-check.cjs  — Real-app check of followed hosts and the rehearsal (ADAM_REHEARSE): Settings, Connections lists the agent hosts with a way to follow one; a…
│   │   ├── shell-text.cjs  — The shell text the real-app check runs, for the shell it runs in: sh on Linux, cmd.exe on Windows (host/platform.cjs shell({ checking })).
│   │   ├── shots-check.cjs  — Screenshots of the main surfaces, for comparing a theme before and after a change.
│   │   ├── subscription-cache-check.cjs  — Live measurement of prompt-cache reuse on the two subscription routes (Codex app-server, Claude Code CLI), through Adam's own provider code…
│   │   ├── terminal-check.cjs  — Real-app check of what the page menu's Terminal and Processes give the user, driven by the window's own mouse and keyboard (sendInputEvent):…
│   │   ├── theme-acceptance.cjs  — The theme acceptance check (renderer/DESIGN.md, "Theme contract"), run on the real app by electron-check.cjs and on the Vite preview with the…
│   │   ├── undo-check.cjs  — Verifies undo and redo across editor actions through real window input.
│   │   ├── voice-correction-check.cjs  — Verifies correction of a spoken request through the running window and workspace.
│   │   ├── voice-correction-fixture.sh  — Prepares the audio fixture used to exercise a correction during a voice request.
│   │   ├── voice-eye-check.cjs  — The voice widget in the running app: the listening eye through its states, and the page text wrapping around the keyhole at several places.
│   │   ├── voice-fixtures.sh  — Prepares voice test fixtures for exercising the packaged app.
│   │   ├── voice-paired.sh  — Runs paired fixture cases against a packaged executable and records their status and state directories.
│   │   ├── voice-readback/
│   │   │   ├── README.md  — Verify what signed-in voice actually said.
│   │   │   ├── check-captured-playback.sh  — Runs the signed-in voice readback check, records remote audio, transcribes playback and checks the returned content.
│   │   │   ├── instrument-playback.py  — Add remote-stream capture to a disposable copy of the packaged Electron verifier.
│   │   │   ├── transcribe-playback.py  — Transcribe only the captured remote audio near and after result submission.
│   │   │   └── verify-playback.py  — Verify that the marigold/kestrel fixture returned recognizable worker content.
│   │   ├── voice-session-check.cjs  — Exercises a pipeline voice call through the real application using fixture speech and model services.
│   │   └── voice-wrap-assert.mjs  — Checks the page text against the voice widget as it is on screen, from the line boxes the browser actually drew.
│   ├── vite.config.mjs  — Vite dev server for the renderer, used for design work in a plain browser.
│   └── voice/
│       ├── call-session.cjs  — A call as an AHP session, and the two that share it.
│       ├── codex-backend.cjs  — Runs voice through a signed-in Codex session and handles realtime events, helper interaction and usage.
│       ├── codex-backend.test.cjs  — Tests include “the account app-server is started again on the next use after it disconnects, and the old one is closed”.
│       ├── codex.cjs  — The app-server is a process tree under the process law (host/processes.cjs): close() ends it with everything it started (the commands of its…
│       ├── handoff.cjs  — Tracks handoffs from a voice turn to a helper and the results returned to that turn.
│       ├── intent.cjs  — Classifies spoken text into work, presentation, cancellation or correction intents.
│       ├── pipeline-backend.cjs  — A call with no realtime session at all: hearing, thinking and speaking are three separate services, and the loop between them is Adam's (the…
│       ├── realtime-backend.cjs  — The call's session opened by Adam itself, against an OpenAI Realtime endpoint with the API key of Settings, Models (the session contract is…
│       ├── routing.cjs  — Orders finalized voice turns and coordinates dispatch, cancellation and replies.
│       ├── session.cjs  — Selects the active voice backend and forwards IPC calls to the selected adapter.
│       ├── settings.cjs  — Defines voice-mode defaults, validates preferences and selects session, thread and recent-history options.
│       ├── startup.cjs  — How a call's helper thread starts, laid out so the provider can reuse its prompt.
│       └── turn-tools.cjs  — Tracks observed turns and delegation timing and defines tools associated with voice turns.
├── dev_docs/
│   ├── issues.md  — Catalogue of UX issues, workflow decisions and implementation notes.
│   └── repository-map.md  — This directory tree, file catalogue and consumer index.
├── docs/
│   └── media/
│       ├── maths.gif  — Recorded demonstration of rendered mathematics.
│       ├── voice.gif  — Recorded demonstration of a voice interaction.
│       └── widgets.gif  — Recorded demonstration of live widgets.
└── package.json  — Root npm commands for starting Electron, running the unit suites and building platform packages.
```

## File catalogue

The links below connect direct repository relationships. A dynamic caller may also choose a command, module, guide topic or asset at runtime. “No incoming reference found” records the limit of the source trace. External tools, configured integrations and user invocation can supply additional consumers.

### Repository root

<a id="file-gitignore"></a>

**[.gitignore](../.gitignore)** — Patterns for local dependencies, build products and other untracked output.

- Read or invoked by Git status, add and other ignore-aware tools.

<a id="file-license"></a>

**[LICENSE](../LICENSE)** — MIT license for the repository.

- Referenced by [README.md](#file-readme-md) (links)
- Read or invoked by Redistributors reviewing license terms.

<a id="file-readme-md"></a>

**[README.md](../README.md)** — Product overview, supported workflows, installation and end-user documentation.

- Uses or references [LICENSE](#file-license) (links) · [desktop/README.md](#file-desktop-readme-md) (links) · [desktop/RELEASE.md](#file-desktop-release-md) (links) · [desktop/WINDOWS-CHECK.md](#file-desktop-windows-check-md) (links) · [desktop/dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (links) · [desktop/guide/index.md](#file-desktop-guide-index-md) (links) · [desktop/guide/keys-and-gestures.md](#file-desktop-guide-keys-and-gestures-md) (links) · [desktop/guide/tutorial.md](#file-desktop-guide-tutorial-md) (links) · [desktop/host/LIBRORUM-FORMAT.md](#file-desktop-host-librorum-format-md) (links) · [desktop/host/PLATFORMS.md](#file-desktop-host-platforms-md) (links) · [desktop/packaging/self-check.cjs](#file-desktop-packaging-self-check-cjs) (mentions path) · [desktop/renderer/DESIGN.md](#file-desktop-renderer-design-md) (links) · [desktop/renderer/themes/OFL-1930s.txt](#file-desktop-renderer-themes-ofl-1930s-txt) (links) · [desktop/renderer/themes/OFL-Caladea.txt](#file-desktop-renderer-themes-ofl-caladea-txt) (links) · [desktop/runtime/PLATFORMS.md](#file-desktop-runtime-platforms-md) (links) · [desktop/runtime/posix/build.cjs](#file-desktop-runtime-posix-build-cjs) (mentions path) · [desktop/sources/SOURCES.md](#file-desktop-sources-sources-md) (links) · [docs/media/maths.gif](#file-docs-media-maths-gif) (links) · [docs/media/voice.gif](#file-docs-media-voice-gif) (links) · [docs/media/widgets.gif](#file-docs-media-widgets-gif) (links)
- Referenced by [desktop/README.md](#file-desktop-readme-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-package-json"></a>

**[package.json](../package.json)** — Root npm commands for starting Electron, running the unit suites and building platform packages.

- Uses or references [desktop/host/access.test.cjs](#file-desktop-host-access-test-cjs) (npm test glob) · [desktop/host/agents.test.cjs](#file-desktop-host-agents-test-cjs) (npm test glob) · [desktop/host/ahp-follow.test.cjs](#file-desktop-host-ahp-follow-test-cjs) (npm test glob) · [desktop/host/api.test.cjs](#file-desktop-host-api-test-cjs) (npm test glob) · [desktop/host/book-crypto.test.cjs](#file-desktop-host-book-crypto-test-cjs) (npm test glob) · [desktop/host/book-import.test.cjs](#file-desktop-host-book-import-test-cjs) (npm test glob) · [desktop/host/book-portability.test.cjs](#file-desktop-host-book-portability-test-cjs) (npm test glob) · [desktop/host/book-sources.test.cjs](#file-desktop-host-book-sources-test-cjs) (npm test glob) · [desktop/host/books-commands.test.cjs](#file-desktop-host-books-commands-test-cjs) (npm test glob) · [desktop/host/books-host.test.cjs](#file-desktop-host-books-host-test-cjs) (npm test glob) · [desktop/host/browser-devtools.test.cjs](#file-desktop-host-browser-devtools-test-cjs) (npm test glob) · [desktop/host/browser-recordings.test.cjs](#file-desktop-host-browser-recordings-test-cjs) (npm test glob) · [desktop/host/browser-signin.test.cjs](#file-desktop-host-browser-signin-test-cjs) (npm test glob) · [desktop/host/cache-metrics.test.cjs](#file-desktop-host-cache-metrics-test-cjs) (npm test glob) · [desktop/host/cancel.test.cjs](#file-desktop-host-cancel-test-cjs) (npm test glob) · [desktop/host/canvas-diff.test.cjs](#file-desktop-host-canvas-diff-test-cjs) (npm test glob) · [desktop/host/canvas-updated.test.cjs](#file-desktop-host-canvas-updated-test-cjs) (npm test glob) · [desktop/host/canvas-view.test.cjs](#file-desktop-host-canvas-view-test-cjs) (npm test glob) · [desktop/host/canvas-write.test.cjs](#file-desktop-host-canvas-write-test-cjs) (npm test glob) · [desktop/host/canvas.test.cjs](#file-desktop-host-canvas-test-cjs) (npm test glob) · [desktop/host/chapter-blocks.test.cjs](#file-desktop-host-chapter-blocks-test-cjs) (npm test glob) · [desktop/host/command-status.test.cjs](#file-desktop-host-command-status-test-cjs) (npm test glob) · [desktop/host/connections.test.cjs](#file-desktop-host-connections-test-cjs) (npm test glob) · [desktop/host/context-links.test.cjs](#file-desktop-host-context-links-test-cjs) (npm test glob) · [desktop/host/coordinate.test.cjs](#file-desktop-host-coordinate-test-cjs) (npm test glob) · [desktop/host/export.test.cjs](#file-desktop-host-export-test-cjs) (npm test glob) · [desktop/host/global-talk.test.cjs](#file-desktop-host-global-talk-test-cjs) (npm test glob) · [desktop/host/guide.test.cjs](#file-desktop-host-guide-test-cjs) (npm test glob) · [desktop/host/helper-sessions.test.cjs](#file-desktop-host-helper-sessions-test-cjs) (npm test glob) · [desktop/host/library.test.cjs](#file-desktop-host-library-test-cjs) (npm test glob) · [desktop/host/librorum-file.test.cjs](#file-desktop-host-librorum-file-test-cjs) (npm test glob) · [desktop/host/local-api.test.cjs](#file-desktop-host-local-api-test-cjs) (npm test glob) · [desktop/host/mailbox.test.cjs](#file-desktop-host-mailbox-test-cjs) (npm test glob) · [desktop/host/mcp-servers.test.cjs](#file-desktop-host-mcp-servers-test-cjs) (npm test glob) · [desktop/host/models.test.cjs](#file-desktop-host-models-test-cjs) (npm test glob) · [desktop/host/page-reference.test.cjs](#file-desktop-host-page-reference-test-cjs) (npm test glob) · [desktop/host/panel-layout.test.cjs](#file-desktop-host-panel-layout-test-cjs) (npm test glob) · [desktop/host/platform.test.cjs](#file-desktop-host-platform-test-cjs) (npm test glob) · [desktop/host/processes.test.cjs](#file-desktop-host-processes-test-cjs) (npm test glob) · [desktop/host/provider-sessions.test.cjs](#file-desktop-host-provider-sessions-test-cjs) (npm test glob) · [desktop/host/results.test.cjs](#file-desktop-host-results-test-cjs) (npm test glob) · [desktop/host/session-notes.test.cjs](#file-desktop-host-session-notes-test-cjs) (npm test glob) · [desktop/host/session-view.test.cjs](#file-desktop-host-session-view-test-cjs) (npm test glob) · [desktop/host/settings.test.cjs](#file-desktop-host-settings-test-cjs) (npm test glob) · [desktop/host/sharing.test.cjs](#file-desktop-host-sharing-test-cjs) (npm test glob) · [desktop/host/shell.test.cjs](#file-desktop-host-shell-test-cjs) (npm test glob) · [desktop/host/text-colours.test.cjs](#file-desktop-host-text-colours-test-cjs) (npm test glob) · [desktop/host/themes.test.cjs](#file-desktop-host-themes-test-cjs) (npm test glob) · [desktop/host/triggers.test.cjs](#file-desktop-host-triggers-test-cjs) (npm test glob) · [desktop/host/voice-actions.test.cjs](#file-desktop-host-voice-actions-test-cjs) (npm test glob) · [desktop/host/voice-backend.test.cjs](#file-desktop-host-voice-backend-test-cjs) (npm test glob) · [desktop/host/voice-intent.test.cjs](#file-desktop-host-voice-intent-test-cjs) (npm test glob) · [desktop/host/voice-memory.test.cjs](#file-desktop-host-voice-memory-test-cjs) (npm test glob) · [desktop/host/voice-results.test.cjs](#file-desktop-host-voice-results-test-cjs) (npm test glob) · [desktop/host/voice-routing.test.cjs](#file-desktop-host-voice-routing-test-cjs) (npm test glob) · [desktop/host/voice-session.test.cjs](#file-desktop-host-voice-session-test-cjs) (npm test glob) · [desktop/host/voice-startup.test.cjs](#file-desktop-host-voice-startup-test-cjs) (npm test glob) · [desktop/host/wake-listener.test.cjs](#file-desktop-host-wake-listener-test-cjs) (npm test glob) · [desktop/host/wallet.test.cjs](#file-desktop-host-wallet-test-cjs) (npm test glob) · [desktop/host/widget-actions.test.cjs](#file-desktop-host-widget-actions-test-cjs) (npm test glob) · [desktop/host/widget-libraries.test.cjs](#file-desktop-host-widget-libraries-test-cjs) (npm test glob) · [desktop/host/widget-rows.test.cjs](#file-desktop-host-widget-rows-test-cjs) (npm test glob) · [desktop/host/widgets-create.test.cjs](#file-desktop-host-widgets-create-test-cjs) (npm test glob) · [desktop/host/widgets.test.cjs](#file-desktop-host-widgets-test-cjs) (npm test glob) · [desktop/host/workspace-config.test.cjs](#file-desktop-host-workspace-config-test-cjs) (npm test glob) · [desktop/packaging/build.cjs](#file-desktop-packaging-build-cjs) (script path) · [desktop/packaging/packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (npm test glob) · [desktop/renderer/address.test.mjs](#file-desktop-renderer-address-test-mjs) (npm test glob) · [desktop/renderer/attention.test.mjs](#file-desktop-renderer-attention-test-mjs) (npm test glob) · [desktop/renderer/chapter-flow.test.mjs](#file-desktop-renderer-chapter-flow-test-mjs) (npm test glob) · [desktop/renderer/columns.test.mjs](#file-desktop-renderer-columns-test-mjs) (npm test glob) · [desktop/renderer/context-links.test.mjs](#file-desktop-renderer-context-links-test-mjs) (npm test glob) · [desktop/renderer/design.test.mjs](#file-desktop-renderer-design-test-mjs) (npm test glob) · [desktop/renderer/document.test.mjs](#file-desktop-renderer-document-test-mjs) (npm test glob) · [desktop/renderer/drag.test.mjs](#file-desktop-renderer-drag-test-mjs) (npm test glob) · [desktop/renderer/history.test.mjs](#file-desktop-renderer-history-test-mjs) (npm test glob) · [desktop/renderer/keys.test.mjs](#file-desktop-renderer-keys-test-mjs) (npm test glob) · [desktop/renderer/layout.test.mjs](#file-desktop-renderer-layout-test-mjs) (npm test glob) · [desktop/renderer/lists.test.mjs](#file-desktop-renderer-lists-test-mjs) (npm test glob) · [desktop/renderer/media.test.mjs](#file-desktop-renderer-media-test-mjs) (npm test glob) · [desktop/renderer/page-wheel.test.mjs](#file-desktop-renderer-page-wheel-test-mjs) (npm test glob) · [desktop/renderer/pointing.test.mjs](#file-desktop-renderer-pointing-test-mjs) (npm test glob) · [desktop/renderer/projection.test.mjs](#file-desktop-renderer-projection-test-mjs) (npm test glob) · [desktop/renderer/scrollbar.test.mjs](#file-desktop-renderer-scrollbar-test-mjs) (npm test glob) · [desktop/renderer/settle.test.mjs](#file-desktop-renderer-settle-test-mjs) (npm test glob) · [desktop/renderer/spelling.test.mjs](#file-desktop-renderer-spelling-test-mjs) (npm test glob) · [desktop/renderer/subscriptions.test.mjs](#file-desktop-renderer-subscriptions-test-mjs) (npm test glob) · [desktop/renderer/theme.test.mjs](#file-desktop-renderer-theme-test-mjs) (npm test glob) · [desktop/renderer/voice-eye.test.mjs](#file-desktop-renderer-voice-eye-test-mjs) (npm test glob) · [desktop/renderer/voice-levels.test.mjs](#file-desktop-renderer-voice-levels-test-mjs) (npm test glob) · [desktop/renderer/voice-log.test.mjs](#file-desktop-renderer-voice-log-test-mjs) (npm test glob) · [desktop/renderer/voice-state.test.mjs](#file-desktop-renderer-voice-state-test-mjs) (npm test glob) · [desktop/renderer/voice-wrap.test.mjs](#file-desktop-renderer-voice-wrap-test-mjs) (npm test glob) · [desktop/runtime/platform.test.mjs](#file-desktop-runtime-platform-test-mjs) (npm test glob) · [desktop/runtime/runtime.test.mjs](#file-desktop-runtime-runtime-test-mjs) (npm test glob) · [desktop/runtime/windows.test.mjs](#file-desktop-runtime-windows-test-mjs) (npm test glob) · [desktop/sources/sources.test.js](#file-desktop-sources-sources-test-js) (npm test glob) · [desktop/voice/codex-backend.test.cjs](#file-desktop-voice-codex-backend-test-cjs) (npm test glob)
- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (npm test)
- Read or invoked by npm at the repository root.

### .github/workflows

<a id="file-github-workflows-build-yml"></a>

**[build.yml](../.github/workflows/build.yml)** — GitHub Actions workflow for platform builds, checks, packaging and releases.

- Uses or references [desktop/RELEASE.md](#file-desktop-release-md) (script path) · [desktop/host/platform.test.cjs](#file-desktop-host-platform-test-cjs) (script path) · [desktop/host/processes.test.cjs](#file-desktop-host-processes-test-cjs) (script path) · [desktop/package-lock.json](#file-desktop-package-lock-json) (npm ci) · [desktop/package.json](#file-desktop-package-json) (release version and npm ci) · [desktop/packaging/build.cjs](#file-desktop-packaging-build-cjs) (script path) · [desktop/packaging/packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (packaging test glob) · [desktop/packaging/release.json](#file-desktop-packaging-release-json) (script path) · [desktop/packaging/self-check.cjs](#file-desktop-packaging-self-check-cjs) (script path) · [desktop/runtime/posix/build.cjs](#file-desktop-runtime-posix-build-cjs) (script path) · [desktop/runtime/runtime.test.mjs](#file-desktop-runtime-runtime-test-mjs) (script path) · [desktop/runtime/win/build.cjs](#file-desktop-runtime-win-build-cjs) (script path) · [package.json](#file-package-json) (npm test)
- Referenced by [desktop/RELEASE.md](#file-desktop-release-md) (links) · [desktop/host/PLATFORMS.md](#file-desktop-host-platforms-md) (mentions path)
- Read or invoked by GitHub Actions.

### desktop

<a id="file-desktop-readme-md"></a>

**[README.md](../desktop/README.md)** — Desktop-specific development and workspace documentation.

- Uses or references [README.md](#file-readme-md) (links) · [RELEASE.md](#file-desktop-release-md) (links) · [WINDOWS-CHECK.md](#file-desktop-windows-check-md) (links) · [ahp-client.cjs](#file-desktop-ahp-client-cjs) (mentions path) · [guide/index.md](#file-desktop-guide-index-md) (links) · [host/LIBRORUM-FORMAT.md](#file-desktop-host-librorum-format-md) (links) · [host/processes.cjs](#file-desktop-host-processes-cjs) (links) · [mcp-client.cjs](#file-desktop-mcp-client-cjs) (mentions path) · [runtime/PLATFORMS.md](#file-desktop-runtime-platforms-md) (links) · [runtime/posix/build.cjs](#file-desktop-runtime-posix-build-cjs) (mentions path) · [test/voice-fixtures.sh](#file-desktop-test-voice-fixtures-sh) (mentions path) · [test/voice-paired.sh](#file-desktop-test-voice-paired-sh) (mentions path) · [test/voice-readback/README.md](#file-desktop-test-voice-readback-readme-md) (links)
- Referenced by [README.md](#file-readme-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-release-md"></a>

**[RELEASE.md](../desktop/RELEASE.md)** — Release instructions covering platform packages, installers, checksums, signing and verification.

- Uses or references [.github/workflows/build.yml](#file-github-workflows-build-yml) (links) · [WINDOWS-CHECK.md](#file-desktop-windows-check-md) (links) · [package-lock.json](#file-desktop-package-lock-json) (mentions path) · [package.json](#file-desktop-package-json) (mentions path) · [packaging/archive.cjs](#file-desktop-packaging-archive-cjs) (links) · [packaging/build.cjs](#file-desktop-packaging-build-cjs) (links) · [packaging/file-type.cjs](#file-desktop-packaging-file-type-cjs) (links) · [packaging/mac.cjs](#file-desktop-packaging-mac-cjs) (links) · [packaging/plist.cjs](#file-desktop-packaging-plist-cjs) (links) · [packaging/release.json](#file-desktop-packaging-release-json) (links) · [packaging/self-check.cjs](#file-desktop-packaging-self-check-cjs) (links)
- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (script path) · [README.md](#file-readme-md) (links) · [README.md](#file-desktop-readme-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-windows-check-md"></a>

**[WINDOWS-CHECK.md](../desktop/WINDOWS-CHECK.md)** — Checking an Adam build on Windows.

- Referenced by [README.md](#file-readme-md) (links) · [README.md](#file-desktop-readme-md) (links) · [RELEASE.md](#file-desktop-release-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-adam-call-cjs"></a>

**[adam-call.cjs](../desktop/adam-call.cjs)** — Command-line client for submitting a workspace tool call to the running app.

- External imports `node:child_process`, `node:path`
- Uses or references [mcp-client.cjs](#file-desktop-mcp-client-cjs) (file path, file reference)
- Referenced by [host/workspace.cjs](#file-desktop-host-workspace-cjs) (file path)
- Read or invoked by Connector authors and scripts calling a running workspace.

<a id="file-desktop-ahp-client-cjs"></a>

**[ahp-client.cjs](../desktop/ahp-client.cjs)** — Starts the stdio bridge in AHP mode.

- Uses or references [host/stdio-client.cjs](#file-desktop-host-stdio-client-cjs) (`imports attach`)
- Referenced by [README.md](#file-desktop-readme-md) (mentions path)
- Read or invoked by External AHP clients using stdio.

<a id="file-desktop-main-cjs"></a>

**[main.cjs](../desktop/main.cjs)** — Electron main process. Opens the window and book, wires workspace, voice and subscription IPC, and launches packaged verification modes.

- External imports `electron`, `node:fs`, `node:path`, `node:url`, `node:crypto`
- Uses or references [host/book-session.cjs](#file-desktop-host-book-session-cjs) (`imports Runtime, runtimeRoot`) · [host/books-host.cjs](#file-desktop-host-books-host-cjs) (`calls book.openFile`, `calls book.saveCopy`, `imports BooksHost`) · [host/browser.cjs](#file-desktop-host-browser-cjs) (`imports Browsers`) · [host/export-window.cjs](#file-desktop-host-export-window-cjs) (`imports createExporter`) · [host/global-talk.cjs](#file-desktop-host-global-talk-cjs) (`imports createGlobalTalk`) · [host/library.cjs](#file-desktop-host-library-cjs) (`imports Library`) · [host/librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`) · [host/platform.cjs](#file-desktop-host-platform-cjs) (`imports current`) · [host/processes.cjs](#file-desktop-host-processes-cjs) (`imports processes`) · [host/provider-sessions.cjs](#file-desktop-host-provider-sessions-cjs) (`imports createSessionPurge`) · [host/settings.cjs](#file-desktop-host-settings-cjs) (`imports configuration`) · [host/voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`imports VOICE_COMMANDS`) · [host/wallet.cjs](#file-desktop-host-wallet-cjs) (`imports PLAIN`) · [host/widget-frame.cjs](#file-desktop-host-widget-frame-cjs) (`imports widgetFrame`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createWorkspace`) · [packaging/file-type.cjs](#file-desktop-packaging-file-type-cjs) (`imports fileType`) · [packaging/release.json](#file-desktop-packaging-release-json) (`imports appUserModelId`) · [preload.cjs](#file-desktop-preload-cjs) (file path, file reference) · [renderer/index.html](#file-desktop-renderer-index-html) (file path) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (`imports dynamic import`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verify`) · [test/voice-correction-check.cjs](#file-desktop-test-voice-correction-check-cjs) (`imports verifyCorrection`) · [voice/codex-backend.cjs](#file-desktop-voice-codex-backend-cjs) (`imports createCodexBackend`, `imports realtimeUsage`) · [voice/codex.cjs](#file-desktop-voice-codex-cjs) (`imports Codex`, `imports loginURL`) · [voice/pipeline-backend.cjs](#file-desktop-voice-pipeline-backend-cjs) (`imports createPipelineBackend`) · [voice/realtime-backend.cjs](#file-desktop-voice-realtime-backend-cjs) (`imports createRealtimeBackend`) · [voice/session.cjs](#file-desktop-voice-session-cjs) (`imports createVoiceBackend`)
- Referenced by [package.json](#file-desktop-package-json) (Electron entry) · [packaging/build.cjs](#file-desktop-packaging-build-cjs) (traces packaged verification dependencies) · [preload.cjs](#file-desktop-preload-cjs) (`IPC clipboard:write`, `IPC runtime`, `IPC spelling:learn`, `IPC subscription:close`, `IPC subscription:open`, `IPC window:close`, `IPC window:toggleMaximize`, `IPC workspace:command`, receives subscription:port, receives voice:event, receives workspace:event)

<a id="file-desktop-mcp-client-cjs"></a>

**[mcp-client.cjs](../desktop/mcp-client.cjs)** — Starts the stdio bridge in MCP mode.

- Uses or references [host/stdio-client.cjs](#file-desktop-host-stdio-client-cjs) (`imports attach`)
- Referenced by [README.md](#file-desktop-readme-md) (mentions path) · [adam-call.cjs](#file-desktop-adam-call-cjs) (file path, file reference) · [host/local-api.test.cjs](#file-desktop-host-local-api-test-cjs) (file path) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (file path) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (file path)
- Read or invoked by External MCP clients using stdio.

<a id="file-desktop-package-lock-json"></a>

**[package-lock.json](../desktop/package-lock.json)** — Resolved versions and integrity hashes for the desktop dependency tree.

- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (npm ci) · [RELEASE.md](#file-desktop-release-md) (mentions path)
- Read or invoked by npm install and npm ci for desktop dependencies.

<a id="file-desktop-package-json"></a>

**[package.json](../desktop/package.json)** — Desktop package identity, Electron entry point, runtime dependencies and Vite development command.

- Uses or references [main.cjs](#file-desktop-main-cjs) (Electron entry) · [vite.config.mjs](#file-desktop-vite-config-mjs) (Vite dev script)
- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (release version and npm ci) · [RELEASE.md](#file-desktop-release-md) (mentions path) · [host/local-api.cjs](#file-desktop-host-local-api-cjs) (`imports version`) · [host/mcp-servers.cjs](#file-desktop-host-mcp-servers-cjs) (`imports version`) · [packaging/build.cjs](#file-desktop-packaging-build-cjs) (reads app version and manifest) · [renderer/index.html](#file-desktop-renderer-index-html) (loads xterm, KaTeX and highlight.js assets from installed dependencies) · [voice/codex.cjs](#file-desktop-voice-codex-cjs) (`imports version`)
- Read or invoked by npm and Electron in the desktop project.

<a id="file-desktop-preload-cjs"></a>

**[preload.cjs](../desktop/preload.cjs)** — Exposes the sandboxed renderer’s workspace, window, voice and spelling APIs and transfers subscription ports.

- External imports `electron`
- Uses or references [main.cjs](#file-desktop-main-cjs) (`IPC clipboard:write`, `IPC runtime`, `IPC spelling:learn`, `IPC subscription:close`, `IPC subscription:open`, `IPC window:close`, `IPC window:toggleMaximize`, `IPC workspace:command`, receives subscription:port, receives voice:event, receives workspace:event) · [voice/session.cjs](#file-desktop-voice-session-cjs) (`IPC account`, `IPC login`, `IPC settings:read`, `IPC settings:save`, `IPC start`, `IPC stop`, `IPC turn:observe`)
- Referenced by [main.cjs](#file-desktop-main-cjs) (file path, file reference) · [renderer/main.mjs](#file-desktop-renderer-main-mjs) (`bridge adam.onEvent`, `bridge frame.close`, `bridge frame.toggleMaximize`, `bridge spelling.check`, `bridge spelling.learn`) · [renderer/settings.mjs](#file-desktop-renderer-settings-mjs) (`bridge voice.saveSettings`, `bridge voice.settings`) · [renderer/subscriptions.mjs](#file-desktop-renderer-subscriptions-mjs) (`bridge adam.subscribe`, `bridge adam.unsubscribe`) · [renderer/theme.test.mjs](#file-desktop-renderer-theme-test-mjs) (`bridge adam.call`) · [renderer/ui.mjs](#file-desktop-renderer-ui-mjs) (`bridge adam.call`, `bridge frame.copy`) · [renderer/voice.mjs](#file-desktop-renderer-voice-mjs) (`bridge voice.account`, `bridge voice.login`, `bridge voice.observe`, `bridge voice.onEvent`, `bridge voice.settings`, `bridge voice.start`, `bridge voice.stop`)

<a id="file-desktop-vite-config-mjs"></a>

**[vite.config.mjs](../desktop/vite.config.mjs)** — Vite dev server for the renderer, used for design work in a plain browser.

- External imports `vite`, `node:url`
- Uses or references [dev/mock-adam.mjs](#file-desktop-dev-mock-adam-mjs) (injects dev preload substitute)
- Referenced by [package.json](#file-desktop-package-json) (Vite dev script)

### desktop/dev

<a id="file-desktop-dev-measure-prompt-cache-cjs"></a>

**[measure-prompt-cache.cjs](../desktop/dev/measure-prompt-cache.cjs)** — Measures provider-side prompt caching through a tool-loop task on an OpenAI-compatible endpoint.

- External imports `node:fs`, `node:os`, `node:path`, `node:crypto`
- Uses or references [host/cache-metrics.cjs](#file-desktop-host-cache-metrics-cjs) (`imports createCacheMetrics`) · [host/endpoint-cache.cjs](#file-desktop-host-endpoint-cache-cjs) (`imports profileFor, readUsage, inputCost`) · [host/models.cjs](#file-desktop-host-models-cjs) (`imports createModels`) · [test/fake-cache-endpoint.cjs](#file-desktop-test-fake-cache-endpoint-cjs) (`imports fakeCacheEndpoint`)
- Referenced by [host/cache-metrics.test.cjs](#file-desktop-host-cache-metrics-test-cjs) (file path)
- Read or invoked by Developer running the utility.

<a id="file-desktop-dev-measure-startup-cache-cjs"></a>

**[measure-startup-cache.cjs](../desktop/dev/measure-startup-cache.cjs)** — Measures prompt reuse at voice and helper startup on the signed-in Codex route: a cold start, a quick reconnect, a restart after a call was cut off, and a later restart, through Adam's own voice backend (voice/codex-backend.cjs) and the renderer's own WebRTC call (renderer/media.mjs).

- External imports `electron`, `node:fs`, `node:os`, `node:path`, `node:url`, `node:sqlite`
- Uses or references [host/cache-metrics.cjs](#file-desktop-host-cache-metrics-cjs) (`imports createCacheMetrics`) · [host/voice-memory.cjs](#file-desktop-host-voice-memory-cjs) (`imports createVoiceMemory`) · [renderer/media.mjs](#file-desktop-renderer-media-mjs) (file path) · [voice/codex-backend.cjs](#file-desktop-voice-codex-backend-cjs) (`imports createCodexBackend`) · [voice/codex.cjs](#file-desktop-voice-codex-cjs) (`imports Codex`)
- Read or invoked by Developer running the utility.

<a id="file-desktop-dev-mock-adam-mjs"></a>

**[mock-adam.mjs](../desktop/dev/mock-adam.mjs)** — Browser stand-in for preload.cjs: fakes window.adam so the renderer runs under Vite.

- Referenced by [desktop/vite.config.mjs](#file-desktop-vite-config-mjs) (injects dev preload substitute)

<a id="file-desktop-dev-readme-media-cjs"></a>

**[readme-media.cjs](../desktop/dev/readme-media.cjs)** — Records the animations in the README from the running app: the voice card through a call, widgets and live panels arriving on a page, and scripted widgets drawn and handled with the pointer.

- Exports `record`
- External imports `node:fs`, `node:path`, `node:http`, `node:events`, `node:child_process`
- Uses or references [host/canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.write`, `calls page.new`, `calls page.show`, `calls panel.close`, `calls panel.open`) · [host/connections.cjs](#file-desktop-host-connections-cjs) (`calls connections.connect`, `calls connections.disconnect`, `calls connections.list`) · [host/shell.cjs](#file-desktop-host-shell-cjs) (`calls shell.run`) · [host/widgets.cjs](#file-desktop-host-widgets-cjs) (`calls widget.close`, `calls widget.create`, `calls widget.set`) · [host/workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`calls workspace.config`, `calls workspace.configure`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.read`) · [docs/media/maths.gif](#file-docs-media-maths-gif) (generates) · [docs/media/voice.gif](#file-docs-media-voice-gif) (generates) · [docs/media/widgets.gif](#file-docs-media-widgets-gif) (generates)
- Referenced by [README.md](#file-readme-md) (links) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports record`)
- Read or invoked by Developer running the utility.

### desktop/dev/icon

<a id="file-desktop-dev-icon-adam-app-png"></a>

**[adam-app.png](../desktop/dev/icon/adam-app.png)** — Rendered application tile used as a branding asset.

- Referenced by [make-icon.py](#file-desktop-dev-icon-make-icon-py) (generates)

<a id="file-desktop-dev-icon-adam-mark-dark-ink-png"></a>

**[adam-mark-dark-ink.png](../desktop/dev/icon/adam-mark-dark-ink.png)** — Dark standalone Adam mark.

- Referenced by [make-icon.py](#file-desktop-dev-icon-make-icon-py) (generates)

<a id="file-desktop-dev-icon-adam-mark-png"></a>

**[adam-mark.png](../desktop/dev/icon/adam-mark.png)** — Light standalone Adam mark.

- Referenced by [make-icon.py](#file-desktop-dev-icon-make-icon-py) (generates)

<a id="file-desktop-dev-icon-make-icon-py"></a>

**[make-icon.py](../desktop/dev/icon/make-icon.py)** — Processes the original artwork into light and dark marks, an application tile, PNG sizes and a Windows icon.

- Uses or references [adam-app.png](#file-desktop-dev-icon-adam-app-png) (generates) · [adam-mark-dark-ink.png](#file-desktop-dev-icon-adam-mark-dark-ink-png) (generates) · [adam-mark.png](#file-desktop-dev-icon-adam-mark-png) (generates) · [source.png](#file-desktop-dev-icon-source-png) (source artwork) · [packaging/icons/adam-1024.png](#file-desktop-packaging-icons-adam-1024-png) (generates) · [packaging/icons/adam-128.png](#file-desktop-packaging-icons-adam-128-png) (generates) · [packaging/icons/adam-16.png](#file-desktop-packaging-icons-adam-16-png) (generates) · [packaging/icons/adam-256.png](#file-desktop-packaging-icons-adam-256-png) (generates) · [packaging/icons/adam-32.png](#file-desktop-packaging-icons-adam-32-png) (generates) · [packaging/icons/adam-512.png](#file-desktop-packaging-icons-adam-512-png) (generates) · [packaging/icons/adam-64.png](#file-desktop-packaging-icons-adam-64-png) (generates) · [packaging/icons/adam.ico](#file-desktop-packaging-icons-adam-ico) (generates)
- Read or invoked by Developer running the utility.

<a id="file-desktop-dev-icon-source-png"></a>

**[source.png](../desktop/dev/icon/source.png)** — Original artwork supplied to the icon generator.

- Referenced by [make-icon.py](#file-desktop-dev-icon-make-icon-py) (source artwork)

### desktop/guide

<a id="file-desktop-guide-access-md"></a>

**[access.md](../desktop/guide/access.md)** — Finding out what you can do. Ask the workspace what you hold and what is permitted before you try, and read refusals for what they say.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-apis-md"></a>

**[apis.md](../desktop/guide/apis.md)** — API contracts and utilities. A recorded workflow can become an API contract and reusable utilities that run with a saved credential, once the user approves them.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-books-md"></a>

**[books.md](../desktop/guide/books.md)** — Books. A book is the whole workspace in one file; agents can list and rename, and everything else about books is the user's.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-browser-md"></a>

**[browser.md](../desktop/guide/browser.md)** — The embedded browser. A browser panel shows a web page inside Adam; agents can read the page and its traffic, sign in with a saved login, and record a workflow the user carries out.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-chapters-and-pages-md"></a>

**[chapters-and-pages.md](../desktop/guide/chapters-and-pages.md)** — Chapters and pages. A book is organised into chapters, each with its own pages; these tools list, open, create and move them.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-commands-md"></a>

**[commands.md](../desktop/guide/commands.md)** — Running commands. An agent runs a local command with `shell.run`; it appears in a shell widget on the page, where the user sees it, approves it if asked, and can stop it.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-dispatch-md"></a>

**[dispatch.md](../desktop/guide/dispatch.md)** — Dispatching work to helpers. Longer work is handed to a helper: a background run with its own tools that reports back when it ends.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-export-md"></a>

**[export.md](../desktop/guide/export.md)** — Export. A page, a chapter or the whole book can be saved as Markdown, standalone HTML or PDF.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-index-md"></a>

**[index.md](../desktop/guide/index.md)** — Guide index. The topics of the Adam guide, each with what it covers; read one with `guide.read { topic }`.

- Referenced by [README.md](#file-readme-md) (links) · [desktop/README.md](#file-desktop-readme-md) (links) · [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-keys-and-gestures-md"></a>

**[keys-and-gestures.md](../desktop/guide/keys-and-gestures.md)** — Keys and gestures. Everything the user does with the mouse and keyboard in the window: turning pages, writing, moving things, menus and shortcuts.

- Referenced by [README.md](#file-readme-md) (links) · [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-mcp-and-sharing-md"></a>

**[mcp-and-sharing.md](../desktop/guide/mcp-and-sharing.md)** — MCP servers and sharing. Adam can use the tools of external MCP servers the user connected, and can share parts of the workspace with other programs the user named.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-memory-and-context-md"></a>

**[memory-and-context.md](../desktop/guide/memory-and-context.md)** — Memory and context. The voice assistant keeps notes and the conversation across calls, and the user can link files and folders to the conversation.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-models-md"></a>

**[models.md](../desktop/guide/models.md)** — Models. Which model does what, and what the user needs for each to work.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-overview-md"></a>

**[overview.md](../desktop/guide/overview.md)** — What Adam is. Adam is a book of pages with a voice assistant and background helpers that read, write and act on it.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-panels-md"></a>

**[panels.md](../desktop/guide/panels.md)** — Panels. A panel is a live box on a page: a source list, a browser, a terminal, a command or a widget.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-reading-md"></a>

**[reading.md](../desktop/guide/reading.md)** — Reading the canvas. How to see what is on the pages, what the user has selected, and where things are.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-secrets-md"></a>

**[secrets.md](../desktop/guide/secrets.md)** — The Secrets Wallet. Credentials are kept in the book's wallet; agents refer to them by name and never see a value.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-sources-md"></a>

**[sources.md](../desktop/guide/sources.md)** — Sources. A source is a live set of entries (files, Git status, running work, a feed, a mailbox) that panels show and agents can read, search and watch.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-themes-md"></a>

**[themes.md](../desktop/guide/themes.md)** — Appearance and themes. The look of the book is a setting of the book: columns, type, spacing, density and a theme, changed live.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-triggers-and-schedules-md"></a>

**[triggers-and-schedules.md](../desktop/guide/triggers-and-schedules.md)** — Triggers and schedules. Work can start by itself: when a connected source changes (a trigger) or at a time (a schedule).

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-troubleshooting-md"></a>

**[troubleshooting.md](../desktop/guide/troubleshooting.md)** — When something fails. What the common errors mean and what to do next, for agents and for the user.

- Uses or references [runtime/posix/build.cjs](#file-desktop-runtime-posix-build-cjs) (mentions path)
- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-tutorial-md"></a>

**[tutorial.md](../desktop/guide/tutorial.md)** — Tutorial: a first session. A walk through one sitting with Adam: a call, a page, a widget, a command, a chapter and a protected book.

- Referenced by [README.md](#file-readme-md) (links) · [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-user-only-md"></a>

**[user-only.md](../desktop/guide/user-only.md)** — What only the user can do. The actions no agent has a tool for, and where the user does each.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-widget-libraries-md"></a>

**[widget-libraries.md](../desktop/guide/widget-libraries.md)** — Widget libraries. Scripted widgets can use external libraries (charts, diagrams) that the user has approved once and that Adam then serves from the book.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-widget-scripts-md"></a>

**[widget-scripts.md](../desktop/guide/widget-scripts.md)** — Widget scripts. An html element of a widget can carry a script that draws freely and talks to the workspace through the `adam` object.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-widgets-md"></a>

**[widgets.md](../desktop/guide/widgets.md)** — Widgets. A widget is a panel you compose from elements: text, fields, choices, tables, progress, buttons and drawings, with live state the user and agents both change.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-writing-md"></a>

**[writing.md](../desktop/guide/writing.md)** — Writing on the canvas. Text goes onto a page as Markdown; blocks can then be replaced, erased or moved by id.

- Referenced by [host/guide.cjs](#file-desktop-host-guide-cjs) (guide topic lookup)
- Read or invoked by Readers of the in-app guide.

### desktop/host

<a id="file-desktop-host-librorum-format-md"></a>

**[LIBRORUM-FORMAT.md](../desktop/host/LIBRORUM-FORMAT.md)** — Book file specification covering SQLite tables, format versions, journal integrity and protected books.

- Uses or references [book-portability.test.cjs](#file-desktop-host-book-portability-test-cjs) (mentions path)
- Referenced by [README.md](#file-readme-md) (links) · [desktop/README.md](#file-desktop-readme-md) (links) · [sources/SOURCES.md](#file-desktop-sources-sources-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-host-platforms-md"></a>

**[PLATFORMS.md](../desktop/host/PLATFORMS.md)** — Adam on Linux and Windows: the host's platform questions.

- Uses or references [.github/workflows/build.yml](#file-github-workflows-build-yml) (mentions path) · [platform.cjs](#file-desktop-host-platform-cjs) (mentions path) · [runtime/PLATFORMS.md](#file-desktop-runtime-platforms-md) (mentions path)
- Referenced by [README.md](#file-readme-md) (links) · [runtime/PLATFORMS.md](#file-desktop-runtime-platforms-md) (mentions path)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-host-access-cjs"></a>

**[access.cjs](../desktop/host/access.cjs)** — What each kind of agent can do in Adam, in one report: its tools (available and permitted), the canvas, files, local commands, and every registered source with its state.

- Exports `AGENTS`, `createAccess`, `registerAccess`
- Handles `access.report`
- Uses or references [connections.cjs](#file-desktop-host-connections-cjs) (`imports KINDS`)
- Referenced by [access.test.cjs](#file-desktop-host-access-test-cjs) (`calls access.report`, `imports createAccess, registerAccess`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps access.report`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createAccess, registerAccess`) · [renderer/settings.mjs](#file-desktop-renderer-settings-mjs) (`calls access.report`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`calls access.report`) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (`calls access.report`)

<a id="file-desktop-host-access-test-cjs"></a>

**[access.test.cjs](../desktop/host/access.test.cjs)** — Exercises 3 named cases. Examples include “the report says per agent which tools, files, commands and sources it can use, and why a source is failing” and “failures name the operation and whether it is missing or not permitted”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:timers/promises`
- Uses or references [access.cjs](#file-desktop-host-access-cjs) (`calls access.report`, `imports createAccess, registerAccess`) · [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [source-watch.cjs](#file-desktop-host-source-watch-cjs) (`calls sources.unwatch`, `calls sources.watch`, `calls sources.watches`, `imports registerSourceWatch`) · [sources/index.js](#file-desktop-sources-index-js) (`imports LiveSources`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-agents-cjs"></a>

**[agents.cjs](../desktop/host/agents.cjs)** — Persists managed helper runs and their journal, tracks run state and delivers or cancels work.

- Exports `ManagedAgents`, `ROOT`, `activityOf`
- External imports `node:sqlite`, `node:crypto`, `node:events`, `node:path`
- Uses or references [cancel.cjs](#file-desktop-host-cancel-cjs) (`imports cancelScope`)
- Referenced by [agents.test.cjs](#file-desktop-host-agents-test-cjs) (`imports ManagedAgents, ROOT`) · [local-api.cjs](#file-desktop-host-local-api-cjs) (`imports ROOT`) · [session-view.test.cjs](#file-desktop-host-session-view-test-cjs) (`imports ManagedAgents, ROOT`) · [sharing.test.cjs](#file-desktop-host-sharing-test-cjs) (`imports ManagedAgents`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports ManagedAgents`) · [sources/sources.test.js](#file-desktop-sources-sources-test-js) (`imports ManagedAgents`)

<a id="file-desktop-host-agents-test-cjs"></a>

**[agents.test.cjs](../desktop/host/agents.test.cjs)** — Exercises 9 named cases. Examples include “scoped AHP snapshot, pending approval, reconnect and cancellation of a turn, a handoff and its helpers” and “a dispatch runs to completion in the host: evidence, provider, tool calls through the broker, streamed answer”.

- External imports `node:assert/strict`, `node:test`, `node:events`, `node:child_process`, `node:fs/promises`, `node:os`, `node:path`, `node:net`, `node:timers/promises`
- Uses or references [agents.cjs](#file-desktop-host-agents-cjs) (`imports ManagedAgents, ROOT`) · [cancel.cjs](#file-desktop-host-cancel-cjs) (`imports cancel`) · [local-api.cjs](#file-desktop-host-local-api-cjs) (`imports LocalAPI`) · [voice/call-session.cjs](#file-desktop-voice-call-session-cjs) (`imports createCallSession`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-ahp-follow-cjs"></a>

**[ahp-follow.cjs](../desktop/host/ahp-follow.cjs)** — Following the sessions of another AHP host: Adam as a client of a host that is not itself (Harness2's per-repository host, another agent host that speaks AHP 1.0.0 over a local socket).

- Exports `followHost`, `createFollowedHosts`, `harnessSocket`, `ROOT`
- External imports `node:net`, `node:crypto`, `node:child_process`, `node:os`, `node:path`, `node:fs`
- Uses or references [sources/session-events.js](#file-desktop-sources-session-events-js) (`imports sessionSignal`)
- Referenced by [ahp-follow.test.cjs](#file-desktop-host-ahp-follow-test-cjs) (`imports followHost, createFollowedHosts, ROOT`, `imports harnessSocket`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createFollowedHosts`)

<a id="file-desktop-host-ahp-follow-test-cjs"></a>

**[ahp-follow.test.cjs](../desktop/host/ahp-follow.test.cjs)** — Exercises 4 named cases. Examples include “another host's sessions are followed: its actions are told as session signals, once” and “followed hosts are kept with the book, journaled with the host's name and listed as processes”.

- External imports `node:test`, `node:assert/strict`, `node:stream`, `node:timers/promises`, `node:path`
- Uses or references [ahp-follow.cjs](#file-desktop-host-ahp-follow-cjs) (`imports followHost, createFollowedHosts, ROOT`, `imports harnessSocket`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-api-cjs"></a>

**[api.cjs](../desktop/host/api.cjs)** — API connections learned from the browser.

- Exports `createApis`, `registerApis`, `observed`, `workflows`, `permissionsOf`, `shape`, `template`, `trafficOf`, `LIMITS`
- Handles `api.approve`, `api.list`, `api.observed`, `api.remove`, `api.saveContract`, `api.workflows`, `program.enable`, `program.remove`, `program.run`, `program.save`
- External imports `node:crypto`
- Uses or references [browser-devtools.cjs](#file-desktop-host-browser-devtools-cjs) (`imports MARK, redactJson, authLike`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports documentOf`) · [widget-actions.cjs](#file-desktop-host-widget-actions-cjs) (`imports fill`) · [sources/schedules.js](#file-desktop-sources-schedules-js) (`imports compileCron`)
- Referenced by [api.test.cjs](#file-desktop-host-api-test-cjs) (`imports createApis, observed, workflows`) · [browser-recordings.test.cjs](#file-desktop-host-browser-recordings-test-cjs) (`imports createApis, observed, workflows, trafficOf`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps api.list`, `maps api.observed`, `maps api.saveContract`, `maps api.workflows`, `maps program.run`, `maps program.save`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createApis, registerApis`) · [renderer/settings.mjs](#file-desktop-renderer-settings-mjs) (`calls api.approve`, `calls api.list`, `calls api.remove`, `calls program.enable`, `calls program.remove`, `calls program.run`) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (`calls api.approve`)

<a id="file-desktop-host-api-test-cjs"></a>

**[api.test.cjs](../desktop/host/api.test.cjs)** — Exercises 5 named cases. Examples include “recorded traffic is grouped into endpoints with shapes and auth hints, without secrets” and “a contract and its program are drafts until the user approves; then the program calls the API with the wallet credential and publishes signals”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:timers/promises`
- Uses or references [api.cjs](#file-desktop-host-api-cjs) (`imports createApis, observed, workflows`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`imports createWallet`) · [sources/index.js](#file-desktop-sources-index-js) (`imports LiveSources`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-book-crypto-cjs"></a>

**[book-crypto.cjs](../desktop/host/book-crypto.cjs)** — Sealing a book with its password.

- Exports `newKey`, `seal`, `unseal`, `unsealWithKey`, `isSealed`, `checkPassword`, `parse`, `DEFAULT_KDF`, `MAGIC`
- External imports `node:crypto`
- Referenced by [book-crypto.test.cjs](#file-desktop-host-book-crypto-test-cjs) (`imports newKey, seal, unseal, isSealed, parse`) · [book-import.test.cjs](#file-desktop-host-book-import-test-cjs) (`imports unseal`) · [book-session.cjs](#file-desktop-host-book-session-cjs) (`imports sealing`) · [books-host.cjs](#file-desktop-host-books-host-cjs) (`imports sealing`) · [library.cjs](#file-desktop-host-library-cjs) (`imports sealing`) · [library.test.cjs](#file-desktop-host-library-test-cjs) (`imports sealing`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports parse`) · [librorum-file.test.cjs](#file-desktop-host-librorum-file-test-cjs) (`imports sealing`)

<a id="file-desktop-host-book-crypto-test-cjs"></a>

**[book-crypto.test.cjs](../desktop/host/book-crypto.test.cjs)** — Exercises 2 named cases. Examples include “sealing round-trips, and a wrong password, a changed byte or a weakened header reveal nothing” and “a sealed book file carries its id, title and format in a plaintext header that is authenticated”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [book-crypto.cjs](#file-desktop-host-book-crypto-cjs) (`imports newKey, seal, unseal, isSealed, parse`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-book-import-cjs"></a>

**[book-import.cjs](../desktop/host/book-import.cjs)** — Importing assets from another book.

- Exports `KINDS`, `survey`, `apply`, `createImporter`, `handle`, `NOT_IMPORTED`
- External imports `node:fs`, `node:path`, `node:crypto`
- Uses or references [book-session.cjs](#file-desktop-host-book-session-cjs) (`imports wipe`) · [book-store.cjs](#file-desktop-host-book-store-cjs) (`imports BookStore, panelOf`) · [chapter-blocks.cjs](#file-desktop-host-chapter-blocks-cjs) (`imports flushProjection`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`)
- Referenced by [book-import.test.cjs](#file-desktop-host-book-import-test-cjs) (`imports KINDS, survey, apply, handle`) · [books-host.cjs](#file-desktop-host-books-host-cjs) (`imports createImporter`)

<a id="file-desktop-host-book-import-test-cjs"></a>

**[book-import.test.cjs](../desktop/host/book-import.test.cjs)** — Exercises 5 named cases. Examples include “the registry lists every kind a book owns, and nothing of its history” and “each kind round-trips into another book; ids that collide are new, references follow, dependencies come along”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [book-crypto.cjs](#file-desktop-host-book-crypto-cjs) (`imports unseal`) · [book-import.cjs](#file-desktop-host-book-import-cjs) (`imports KINDS, survey, apply, handle`) · [book-session.cjs](#file-desktop-host-book-session-cjs) (`imports Runtime`) · [book-store.cjs](#file-desktop-host-book-store-cjs) (`imports BookStore`) · [books-host.cjs](#file-desktop-host-books-host-cjs) (`calls book.assets`, `calls book.create`, `calls book.import`, `calls book.importCancel`, `calls book.open`, `calls book.setPassword`, `imports BooksHost`) · [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports Canvas`) · [library.cjs](#file-desktop-host-library-cjs) (`imports Library`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`imports createWallet, PLAIN`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-book-portability-test-cjs"></a>

**[book-portability.test.cjs](../desktop/host/book-portability.test.cjs)** — Exercises 3 named cases. Examples include “a protected book sealed on Linux opens held in memory (Windows), keeps its paths, and opens on Linux again” and “a plain book is the same file on both platforms; its kept files get platform-valid names when written out”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:sqlite`
- Uses or references [book-session.cjs](#file-desktop-host-book-session-cjs) (`imports Runtime`) · [library.cjs](#file-desktop-host-library-cjs) (`imports Library`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`) · [platform.cjs](#file-desktop-host-platform-cjs) (`imports platformFor, windowsSegment`)
- Referenced by [LIBRORUM-FORMAT.md](#file-desktop-host-librorum-format-md) (mentions path) · [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-book-session-cjs"></a>

**[book-session.cjs](../desktop/host/book-session.cjs)** — An open book: where its database file is while it is open, and, for a protected book, keeping the sealed file on disk up to date.

- Exports `runtimeRoot`, `Runtime`, `BookSession`, `wipe`, `shred`, `replaceFile`, `sealBytes`
- External imports `node:fs`, `node:os`, `node:path`, `node:crypto`, `node:sqlite`
- Uses or references [book-crypto.cjs](#file-desktop-host-book-crypto-cjs) (`imports sealing`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`, `imports imageOf`) · [platform.cjs](#file-desktop-host-platform-cjs) (`imports platformFor, current`)
- Referenced by [book-import.cjs](#file-desktop-host-book-import-cjs) (`imports wipe`) · [book-import.test.cjs](#file-desktop-host-book-import-test-cjs) (`imports Runtime`) · [book-portability.test.cjs](#file-desktop-host-book-portability-test-cjs) (`imports Runtime`) · [books-host.cjs](#file-desktop-host-books-host-cjs) (`imports shred, wipe`) · [books-host.test.cjs](#file-desktop-host-books-host-test-cjs) (`imports Runtime`) · [helper-sessions.test.cjs](#file-desktop-host-helper-sessions-test-cjs) (`imports Runtime`) · [library.cjs](#file-desktop-host-library-cjs) (`imports BookSession, replaceFile, wipe`) · [library.test.cjs](#file-desktop-host-library-test-cjs) (`imports Runtime, runtimeRoot`) · [provider-sessions.test.cjs](#file-desktop-host-provider-sessions-test-cjs) (`imports Runtime`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports Runtime, runtimeRoot`)

<a id="file-desktop-host-book-sources-cjs"></a>

**[book-sources.cjs](../desktop/host/book-sources.cjs)** — Sources kept in the book: records that an agent, or a script an agent or the user runs, hands to Adam to keep (source.put).

- Exports `LIMITS`, `NAME`, `createBookSources`, `registerBookSources`
- Handles `source.drop`, `source.info`, `source.put`
- External imports `node:crypto`
- Referenced by [book-sources.test.cjs](#file-desktop-host-book-sources-test-cjs) (`imports createBookSources, LIMITS`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createBookSources, registerBookSources`)

<a id="file-desktop-host-book-sources-test-cjs"></a>

**[book-sources.test.cjs](../desktop/host/book-sources.test.cjs)** — Exercises 4 named cases. Examples include “the first put makes a source in the book; later puts add, update and remove by id” and “what was put is there at the next start, with its state and contents”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [book-sources.cjs](#file-desktop-host-book-sources-cjs) (`imports createBookSources, LIMITS`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports folderFiles, fileDocument`) · [sources/index.js](#file-desktop-sources-index-js) (`imports LiveSources`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-book-store-cjs"></a>

**[book-store.cjs](../desktop/host/book-store.cjs)** — Manages SQLite book and chapter records, delegates ordered content to chapter-blocks, reconstructs the editing view, and persists widget records.

- Exports `BookStore`, `panelOf`
- External imports `node:crypto`
- Uses or references [chapter-blocks.cjs](#file-desktop-host-chapter-blocks-cjs) (`imports flow`) · [renderer/chapter-flow.mjs](#file-desktop-renderer-chapter-flow-mjs) (`imports locateOffset`)
- Referenced by [book-import.cjs](#file-desktop-host-book-import-cjs) (`imports BookStore, panelOf`) · [book-import.test.cjs](#file-desktop-host-book-import-test-cjs) (`imports BookStore`) · [books-host.cjs](#file-desktop-host-books-host-cjs) (`imports BookStore`) · [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports BookStore`) · [chapter-blocks.test.cjs](#file-desktop-host-chapter-blocks-test-cjs) (`imports BookStore`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports BookStore`) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-host-books-commands-cjs"></a>

**[books-commands.cjs](../desktop/host/books-commands.cjs)** — Tools for books and chapters, next to the page tools: list, create, rename and open chapters, move a page to another chapter, list the books and rename this one.

- Exports `registerBookCommands`
- Handles `book.list`, `book.rename`, `chapter.create`, `chapter.list`, `chapter.move`, `chapter.open`, `chapter.rename`, `page.move`
- Uses or references [books-host.cjs](#file-desktop-host-books-host-cjs) (`calls book.list`, `calls book.rename`)
- Referenced by [books-commands.test.cjs](#file-desktop-host-books-commands-test-cjs) (`calls book.list`, `calls book.rename`, `calls chapter.create`, `calls chapter.list`, `calls chapter.move`, `calls chapter.open`, `calls chapter.rename`, `calls page.move`, `imports registerBookCommands`) · [books-host.test.cjs](#file-desktop-host-books-host-test-cjs) (`calls chapter.create`) · [library.test.cjs](#file-desktop-host-library-test-cjs) (`calls book.list`, `calls book.rename`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps chapter.create`, `maps chapter.list`, `maps chapter.move`, `maps chapter.open`, `maps page.move`) · [widget-rows.test.cjs](#file-desktop-host-widget-rows-test-cjs) (`calls chapter.create`, `calls chapter.open`, `imports registerBookCommands`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports registerBookCommands`) · [renderer/books.mjs](#file-desktop-renderer-books-mjs) (`calls book.list`, `calls book.rename`) · [renderer/chapters.mjs](#file-desktop-renderer-chapters-mjs) (`calls book.rename`, `calls chapter.create`, `calls chapter.move`, `calls chapter.open`, `calls chapter.rename`, `calls page.move`) · [renderer/moves.mjs](#file-desktop-renderer-moves-mjs) (`calls chapter.move`, `calls page.move`) · [test/editing-check.cjs](#file-desktop-test-editing-check-cjs) (`calls chapter.create`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`calls book.list`, `calls chapter.create`, `calls chapter.list`, `calls chapter.open`) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (`calls book.list`, `calls chapter.list`) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (`calls chapter.create`)

<a id="file-desktop-host-books-commands-test-cjs"></a>

**[books-commands.test.cjs](../desktop/host/books-commands.test.cjs)** — Exercises 6 named cases. Examples include “chapter tools list, create, rename and open chapters; page tools work in the chapter showing” and “search covers the whole book and says which chapter; goto opens that chapter”.

- External imports `node:test`, `node:assert/strict`, `node:sqlite`
- Uses or references [books-commands.cjs](#file-desktop-host-books-commands-cjs) (`calls book.list`, `calls book.rename`, `calls chapter.create`, `calls chapter.list`, `calls chapter.move`, `calls chapter.open`, `calls chapter.rename`, `calls page.move`, `imports registerBookCommands`) · [books-host.cjs](#file-desktop-host-books-host-cjs) (`calls book.list`, `calls book.rename`) · [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.goto`, `calls canvas.search`, `calls canvas.write`, `calls page.list`, `calls page.new`, `calls page.read`, `imports registerCanvasWrite`) · [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports Canvas`) · [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-books-host-cjs"></a>

**[books-host.cjs](../desktop/host/books-host.cjs)** — The app's books: which book is open, and the commands that change that (list, create, rename, open, open a file, save a copy, set/change/remove a password, lock, unlock, import).

- Exports `BooksHost`, `USER`, `AGENT`, `HOLDS`, `OUTSIDE`
- Handles `book.assets`, `book.create`, `book.delete`, `book.import`, `book.importCancel`, `book.list`, `book.lock`, `book.notices`, `book.open`, `book.openFile`, `book.removePassword`, `book.rename`, `book.saveCopy`, `book.setPassword`, `book.sources`, `book.unlock`, `chapter.delete`
- External imports `node:fs`, `node:path`, `node:crypto`, `node:sqlite`
- Uses or references [book-crypto.cjs](#file-desktop-host-book-crypto-cjs) (`imports sealing`) · [book-import.cjs](#file-desktop-host-book-import-cjs) (`imports createImporter`) · [book-session.cjs](#file-desktop-host-book-session-cjs) (`imports shred, wipe`) · [book-store.cjs](#file-desktop-host-book-store-cjs) (`imports BookStore`) · [library.cjs](#file-desktop-host-library-cjs) (`imports titleOf`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`) · [provider-sessions.cjs](#file-desktop-host-provider-sessions-cjs) (`imports sessionsOf`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`imports PLAIN`)
- Referenced by [book-import.test.cjs](#file-desktop-host-book-import-test-cjs) (`calls book.assets`, `calls book.create`, `calls book.import`, `calls book.importCancel`, `calls book.open`, `calls book.setPassword`, `imports BooksHost`) · [books-commands.cjs](#file-desktop-host-books-commands-cjs) (`calls book.list`, `calls book.rename`) · [books-commands.test.cjs](#file-desktop-host-books-commands-test-cjs) (`calls book.list`, `calls book.rename`) · [books-host.test.cjs](#file-desktop-host-books-host-test-cjs) (`calls book.create`, `calls book.open`, `imports BooksHost`, `imports USER, AGENT`) · [helper-sessions.test.cjs](#file-desktop-host-helper-sessions-test-cjs) (`calls book.setPassword`, `imports BooksHost`) · [library.test.cjs](#file-desktop-host-library-test-cjs) (`calls book.create`, `calls book.delete`, `calls book.list`, `calls book.lock`, `calls book.open`, `calls book.openFile`, `calls book.removePassword`, `calls book.rename`, `calls book.setPassword`, `calls book.unlock`, `imports BooksHost`) · [provider-sessions.test.cjs](#file-desktop-host-provider-sessions-test-cjs) (`calls book.create`, `calls book.delete`, `calls book.lock`, `calls book.notices`, `calls book.setPassword`, `imports BooksHost`) · [desktop/main.cjs](#file-desktop-main-cjs) (`calls book.openFile`, `calls book.saveCopy`, `imports BooksHost`) · [renderer/books.mjs](#file-desktop-renderer-books-mjs) (`calls book.assets`, `calls book.create`, `calls book.delete`, `calls book.import`, `calls book.importCancel`, `calls book.list`, `calls book.lock`, `calls book.open`, `calls book.openFile`, `calls book.removePassword`, `calls book.rename`, `calls book.saveCopy`, `calls book.setPassword`, `calls book.sources`, `calls book.unlock`) · [renderer/chapters.mjs](#file-desktop-renderer-chapters-mjs) (`calls book.rename`, `calls chapter.delete`) · [renderer/main.mjs](#file-desktop-renderer-main-mjs) (`calls book.notices`) · [test/editing-check.cjs](#file-desktop-test-editing-check-cjs) (`calls chapter.delete`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`calls book.create`, `calls book.delete`, `calls book.list`, `calls book.lock`, `calls book.open`, `calls book.removePassword`, `calls book.setPassword`, `calls book.unlock`) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (`calls book.delete`, `calls book.list`) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (`calls chapter.delete`)

<a id="file-desktop-host-books-host-test-cjs"></a>

**[books-host.test.cjs](../desktop/host/books-host.test.cjs)** — Exercises 4 named cases. Examples include “switching books: nothing of book A is readable from book B, and A's workspace is closed completely first” and “no agent tool list holds a book-switching, password, file, import or deleting operation”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:events`
- Uses or references [book-session.cjs](#file-desktop-host-book-session-cjs) (`imports Runtime`) · [books-commands.cjs](#file-desktop-host-books-commands-cjs) (`calls chapter.create`) · [books-host.cjs](#file-desktop-host-books-host-cjs) (`calls book.create`, `calls book.open`, `imports BooksHost`, `imports USER, AGENT`) · [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.search`, `calls canvas.write`) · [library.cjs](#file-desktop-host-library-cjs) (`imports Library`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`) · [sharing.cjs](#file-desktop-host-sharing-cjs) (`calls sharing.read`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`imports VOICE_COMMANDS`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`calls wallet.names`, `calls wallet.save`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.measure`, `calls canvas.read`, `calls canvas.save`, `calls changes.search`, `calls read.page`, `imports createWorkspace`, `imports workerTools`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-browser-devtools-cjs"></a>

**[browser-devtools.cjs](../desktop/host/browser-devtools.cjs)** — Developer tools for an Adam browser session, kept by the host: console output and network traffic recorded from the page's debugging protocol, readable by agents, and written out as an HTTP Archive (.har).

- Exports `Recorder`, `LIMITS`, `MARK`, `redactJson`, `redactUrl`, `redactBody`, `redactValue`, `redactKnown`, `scrub`, `secretName`, `authLike`, `entriesFromHar`, `variants`
- Referenced by [api.cjs](#file-desktop-host-api-cjs) (`imports MARK, redactJson, authLike`) · [browser-devtools.test.cjs](#file-desktop-host-browser-devtools-test-cjs) (`imports Recorder, redactJson, redactUrl, redactBody, scrub`) · [browser-recordings.cjs](#file-desktop-host-browser-recordings-cjs) (`imports entriesFromHar`) · [browser-recordings.test.cjs](#file-desktop-host-browser-recordings-test-cjs) (`imports Recorder`) · [browser.cjs](#file-desktop-host-browser-cjs) (`imports Recorder`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`imports redactKnown`)

<a id="file-desktop-host-browser-devtools-test-cjs"></a>

**[browser-devtools.test.cjs](../desktop/host/browser-devtools.test.cjs)** — Exercises 7 named cases. Examples include “console output and network requests are recorded for agents, with secrets replaced” and “the HTTP Archive is valid HAR 1.2 and carries no credential, cookie or token”.

- External imports `node:test`, `node:assert/strict`, `node:timers/promises`
- Uses or references [browser-devtools.cjs](#file-desktop-host-browser-devtools-cjs) (`imports Recorder, redactJson, redactUrl, redactBody, scrub`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-browser-preload-cjs"></a>

**[browser-preload.cjs](../desktop/host/browser-preload.cjs)** — Observes sign-in forms in an embedded web page and sends the captured sign-in event to its host.

- Exports `pickSignIn`
- External imports `electron`
- Uses or references [browser.cjs](#file-desktop-host-browser-cjs) (sends adam-browser:sign-in)
- Referenced by [browser-signin.test.cjs](#file-desktop-host-browser-signin-test-cjs) (`imports pickSignIn`) · [browser.cjs](#file-desktop-host-browser-cjs) (embedded page preload, file path, file reference)

<a id="file-desktop-host-browser-recordings-cjs"></a>

**[browser-recordings.cjs](../desktop/host/browser-recordings.cjs)** — Workflow recordings of the embedded browser.

- Exports `createRecordings`, `inspect`, `slug`, `registerRecordings`
- Handles `browser.keepBrowser`, `browser.record`, `browser.recording`, `browser.recordings`, `browser.removeRecording`, `browser.stopRecording`
- External imports `node:path`
- Uses or references [browser-devtools.cjs](#file-desktop-host-browser-devtools-cjs) (`imports entriesFromHar`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports documentOf, folderFiles`)
- Referenced by [browser-recordings.test.cjs](#file-desktop-host-browser-recordings-test-cjs) (`imports createRecordings, inspect`) · [browser.cjs](#file-desktop-host-browser-cjs) (`imports createRecordings, inspect`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps browser.record`, `maps browser.recording`, `maps browser.recordings`, `maps browser.stopRecording`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports registerRecordings`) · [renderer/main.mjs](#file-desktop-renderer-main-mjs) (`calls browser.record`) · [renderer/panels.mjs](#file-desktop-renderer-panels-mjs) (`calls browser.keepBrowser`, `calls browser.record`, `calls browser.stopRecording`) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (`calls browser.recordings`)

<a id="file-desktop-host-browser-recordings-test-cjs"></a>

**[browser-recordings.test.cjs](../desktop/host/browser-recordings.test.cjs)** — Exercises 2 named cases. Examples include “a named recording keeps only the requests made while it ran, redacted, and survives a restart” and “a recording leads to a contract that signs in with the saved login of its site, and to utilities”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [api.cjs](#file-desktop-host-api-cjs) (`imports createApis, observed, workflows, trafficOf`) · [browser-devtools.cjs](#file-desktop-host-browser-devtools-cjs) (`imports Recorder`) · [browser-recordings.cjs](#file-desktop-host-browser-recordings-cjs) (`imports createRecordings, inspect`) · [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`imports createWallet`) · [sources/index.js](#file-desktop-sources-index-js) (`imports LiveSources`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-browser-signin-test-cjs"></a>

**[browser-signin.test.cjs](../desktop/host/browser-signin.test.cjs)** — Exercises 4 named cases. Examples include “a sign-in form is recognised by its fields, whatever the site calls them” and “two-step sign-ins, one-time codes and new passwords are told apart”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [browser-preload.cjs](#file-desktop-host-browser-preload-cjs) (`imports pickSignIn`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`imports createWallet, browserUse`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-browser-cjs"></a>

**[browser.cjs](../desktop/host/browser.cjs)** — Owns embedded browser sessions, navigation, sign-in capture and the browser tools exposed to the workspace.

- Exports `Browsers`
- External imports `node:crypto`, `node:path`, `electron`, `node:timers/promises`
- Uses or references [browser-devtools.cjs](#file-desktop-host-browser-devtools-cjs) (`imports Recorder`) · [browser-preload.cjs](#file-desktop-host-browser-preload-cjs) (embedded page preload, file path, file reference) · [browser-recordings.cjs](#file-desktop-host-browser-recordings-cjs) (`imports createRecordings, inspect`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports within`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`imports browserUse`)
- Referenced by [browser-preload.cjs](#file-desktop-host-browser-preload-cjs) (sends adam-browser:sign-in) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports Browsers`)

<a id="file-desktop-host-cache-metrics-cjs"></a>

**[cache-metrics.cjs](../desktop/host/cache-metrics.cjs)** — Prompt-cache measurements for every model route, kept with the book as a bounded ring of samples in one keyed document.

- Exports `createCacheMetrics`, `registerCacheMetrics`, `ROUTES`, `KINDS`
- Handles `cache.metrics`
- Referenced by [dev/measure-prompt-cache.cjs](#file-desktop-dev-measure-prompt-cache-cjs) (`imports createCacheMetrics`) · [dev/measure-startup-cache.cjs](#file-desktop-dev-measure-startup-cache-cjs) (`imports createCacheMetrics`) · [cache-metrics.test.cjs](#file-desktop-host-cache-metrics-test-cjs) (`imports createCacheMetrics, registerCacheMetrics`) · [voice-startup.test.cjs](#file-desktop-host-voice-startup-test-cjs) (`imports createCacheMetrics`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createCacheMetrics`, `imports registerCacheMetrics`) · [renderer/models.mjs](#file-desktop-renderer-models-mjs) (`calls cache.metrics`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`calls cache.metrics`) · [test/subscription-cache-check.cjs](#file-desktop-test-subscription-cache-check-cjs) (`imports createCacheMetrics`)

<a id="file-desktop-host-cache-metrics-test-cjs"></a>

**[cache-metrics.test.cjs](../desktop/host/cache-metrics.test.cjs)** — Exercises 8 named cases. Examples include “samples keep counts only, in a bounded ring kept in the document store” and “summary: missing counters are counted apart from zero hits, short requests apart from misses”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:child_process`
- Uses or references [dev/measure-prompt-cache.cjs](#file-desktop-dev-measure-prompt-cache-cjs) (file path) · [cache-metrics.cjs](#file-desktop-host-cache-metrics-cjs) (`imports createCacheMetrics, registerCacheMetrics`) · [endpoint-cache.cjs](#file-desktop-host-endpoint-cache-cjs) (`imports readUsage, inputCost, profileFor`) · [models.cjs](#file-desktop-host-models-cjs) (`imports createModels`) · [test/fake-cache-endpoint.cjs](#file-desktop-test-fake-cache-endpoint-cjs) (`imports fakeCacheEndpoint`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-cancel-cjs"></a>

**[cancel.cjs](../desktop/host/cancel.cjs)** — Carries cancellation through asynchronous command handlers and exposes checkpoints for interrupted operations.

- Exports `within`, `current`, `detached`, `checkpoint`, `install`
- External imports `node:async_hooks`, `node:child_process`
- Uses or references [processes.cjs](#file-desktop-host-processes-cjs) (`imports killTree`)
- Referenced by [agents.cjs](#file-desktop-host-agents-cjs) (`imports cancelScope`) · [agents.test.cjs](#file-desktop-host-agents-test-cjs) (`imports cancel`) · [cancel.test.cjs](#file-desktop-host-cancel-test-cjs) (`imports cancel`) · [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports checkpoint`) · [commands.cjs](#file-desktop-host-commands-cjs) (`imports cancel`) · [models.cjs](#file-desktop-host-models-cjs) (`imports detached`) · [processes.cjs](#file-desktop-host-processes-cjs) (`imports cancel`) · [processes.test.cjs](#file-desktop-host-processes-test-cjs) (`imports cancel`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports cancel`) · [runtime/platform/posix.cjs](#file-desktop-runtime-platform-posix-cjs) (`imports detached`) · [runtime/platform/windows.cjs](#file-desktop-runtime-platform-windows-cjs) (`imports detached`) · [runtime/windows.test.mjs](#file-desktop-runtime-windows-test-mjs) (`imports cancel`)

<a id="file-desktop-host-cancel-test-cjs"></a>

**[cancel.test.cjs](../desktop/host/cancel.test.cjs)** — Exercises 1 named cases. Examples include “a timed-out command is stopped by the backend even though its handler ignores the signal”.

- External imports `node:test`, `node:assert/strict`, `node:child_process`, `node:http`
- Uses or references [cancel.cjs](#file-desktop-host-cancel-cjs) (`imports cancel`) · [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-canvas-diff-cjs"></a>

**[canvas-diff.cjs](../desktop/host/canvas-diff.cjs)** — What a save changed in the canvas, for the `canvas.updated` signal: the blocks and panels that are new, the ones whose content changed, and the ones that went, by id.

- Exports `canvasDiff`, `authorOf`, `LIMIT`
- Uses or references [renderer/chapter-flow.mjs](#file-desktop-renderer-chapter-flow-mjs) (`imports sections`)
- Referenced by [canvas-diff.test.cjs](#file-desktop-host-canvas-diff-test-cjs) (`imports canvasDiff, authorOf`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports canvasDiff, authorOf`)

<a id="file-desktop-host-canvas-diff-test-cjs"></a>

**[canvas-diff.test.cjs](../desktop/host/canvas-diff.test.cjs)** — Exercises 5 named cases. Examples include “a save that changes nothing has an empty diff” and “new, rewritten and removed blocks and panels are named by id”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [canvas-diff.cjs](#file-desktop-host-canvas-diff-cjs) (`imports canvasDiff, authorOf`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-canvas-updated-test-cjs"></a>

**[canvas-updated.test.cjs](../desktop/host/canvas-updated.test.cjs)** — Exercises 5 named cases. Examples include “canvas.updated names what a save added and changed, and who made it” and “voice.status publishes the call's state as voice.state, and takes nothing but the state”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.write`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`) · [platform.cjs](#file-desktop-host-platform-cjs) (`imports shell`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.read`, `calls canvas.save`, `calls dev.rehearse`, `calls sessions.hosts`, `calls ui.effect`, `calls voice.status`, `imports createWorkspace`) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (`imports dynamic import`) · [sources/session-events.js](#file-desktop-sources-session-events-js) (`imports commandSignal`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-canvas-view-cjs"></a>

**[canvas-view.cjs](../desktop/host/canvas-view.cjs)** — Builds canvas overviews and selections and registers tools for inspecting the current view.

- Exports `registerCanvasView`, `overviewOf`, `selectionOf`
- Handles `canvas.overview`, `canvas.selection`, `canvas.selectionReport`
- Uses or references [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`imports runsMarkdown, formatted, cutRuns`) · [panel-layout.cjs](#file-desktop-host-panel-layout-cjs) (`imports sizeSummary`, `imports suggestedPlacement`) · [tables.cjs](#file-desktop-host-tables-cjs) (`imports tablePlain`)
- Referenced by [canvas-view.test.cjs](#file-desktop-host-canvas-view-test-cjs) (`imports registerCanvasView, overviewOf, selectionOf`) · [text-colours.test.cjs](#file-desktop-host-text-colours-test-cjs) (`imports overviewOf`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps canvas.overview`, `maps canvas.selection`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports registerCanvasView`) · [renderer/main.mjs](#file-desktop-renderer-main-mjs) (`calls canvas.selectionReport`) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (`calls canvas.overview`) · [test/layout-check.cjs](#file-desktop-test-layout-check-cjs) (`calls canvas.overview`)

<a id="file-desktop-host-canvas-view-test-cjs"></a>

**[canvas-view.test.cjs](../desktop/host/canvas-view.test.cjs)** — Exercises 5 named cases. Examples include “overview merges document, measured layout and a suggested placement” and “stale geometry is reported as unmeasured”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [canvas-view.cjs](#file-desktop-host-canvas-view-cjs) (`imports registerCanvasView, overviewOf, selectionOf`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-canvas-write-cjs"></a>

**[canvas-write.cjs](../desktop/host/canvas-write.cjs)** — Agent-facing canvas commands: write rich text from Markdown, erase blocks, open and close panels, and turn or show pages.

- Exports `registerCanvasWrite`, `markdownToBlocks`, `inlineRuns`, `runsMarkdown`, `formatted`, `cutRuns`
- Handles `canvas.erase`, `canvas.goto`, `canvas.move`, `canvas.search`, `canvas.write`, `page.list`, `page.new`, `page.read`, `page.show`, `panel.close`, `panel.open`
- External imports `node:crypto`
- Uses or references [images.cjs](#file-desktop-host-images-cjs) (`imports imageSource, svgSource, LIMITS`) · [logical-edit.cjs](#file-desktop-host-logical-edit-cjs) (`imports gatherBlocks`) · [panel-layout.cjs](#file-desktop-host-panel-layout-cjs) (`imports suggestedPlacement`) · [tables.cjs](#file-desktop-host-tables-cjs) (`imports tableAt, readTable, tablePlain, tableMarkdown`) · [text-colours.cjs](#file-desktop-host-text-colours-cjs) (`imports checkColour, names`) · [renderer/chapter-flow.mjs](#file-desktop-renderer-chapter-flow-mjs) (`imports decodeAddress, locateOffset`)
- Referenced by [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (`calls canvas.write`, `calls page.new`, `calls page.show`, `calls panel.close`, `calls panel.open`) · [books-commands.test.cjs](#file-desktop-host-books-commands-test-cjs) (`calls canvas.goto`, `calls canvas.search`, `calls canvas.write`, `calls page.list`, `calls page.new`, `calls page.read`, `imports registerCanvasWrite`) · [books-host.test.cjs](#file-desktop-host-books-host-test-cjs) (`calls canvas.search`, `calls canvas.write`) · [canvas-updated.test.cjs](#file-desktop-host-canvas-updated-test-cjs) (`calls canvas.write`) · [canvas-view.cjs](#file-desktop-host-canvas-view-cjs) (`imports runsMarkdown, formatted, cutRuns`) · [canvas-write.test.cjs](#file-desktop-host-canvas-write-test-cjs) (`calls canvas.erase`, `calls canvas.goto`, `calls canvas.move`, `calls canvas.search`, `calls canvas.write`, `calls page.list`, `calls page.new`, `calls page.read`, `calls page.show`, `calls panel.close`, `calls panel.open`, `imports registerCanvasWrite, markdownToBlocks, inlineRuns`, `imports runsMarkdown`) · [layout.cjs](#file-desktop-host-layout-cjs) (`imports inlineRuns`) · [library.test.cjs](#file-desktop-host-library-test-cjs) (`calls canvas.search`) · [sharing.cjs](#file-desktop-host-sharing-cjs) (`calls page.read`) · [text-colours.test.cjs](#file-desktop-host-text-colours-test-cjs) (`calls canvas.search`, `calls canvas.write`, `calls page.read`, `imports registerCanvasWrite, markdownToBlocks, inlineRuns, runsMarkdown`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps canvas.erase`, `maps canvas.goto`, `maps canvas.move`, `maps canvas.search`, `maps canvas.write`, `maps page.list`, `maps page.new`, `maps page.read`, `maps page.show`, `maps panel.close`, `maps panel.open`) · [widget-actions.test.cjs](#file-desktop-host-widget-actions-test-cjs) (`calls canvas.write`, `calls page.new`, `imports registerCanvasWrite`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`calls page.read`, `calls panel.close`, `calls panel.open`, `imports registerCanvasWrite`) · [renderer/search.mjs](#file-desktop-renderer-search-mjs) (`calls canvas.goto`, `calls canvas.search`) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (`calls page.show`, `calls panel.close`, `calls panel.open`) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (`calls canvas.write`, `calls page.list`, `calls page.new`, `calls page.read`, `calls page.show`, `calls panel.close`) · [test/editing-check.cjs](#file-desktop-test-editing-check-cjs) (`calls canvas.write`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`calls canvas.goto`, `calls canvas.search`, `calls canvas.write`, `calls page.list`, `calls page.new`, `calls page.read`, `calls page.show`, `calls panel.open`) · [test/layout-check.cjs](#file-desktop-test-layout-check-cjs) (`calls panel.close`, `calls panel.open`) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (`calls canvas.write`, `calls page.new`, `calls page.show`) · [test/shots-check.cjs](#file-desktop-test-shots-check-cjs) (`calls canvas.erase`, `calls canvas.write`, `calls page.new`, `calls page.show`, `calls panel.close`) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (`calls canvas.write`) · [test/voice-eye-check.cjs](#file-desktop-test-voice-eye-check-cjs) (`calls canvas.write`) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-host-canvas-write-test-cjs"></a>

**[canvas-write.test.cjs](../desktop/host/canvas-write.test.cjs)** — Exercises 14 named cases. Examples include “markdown becomes canvas blocks with marks and links” and “canvas.write appends before the trailing empty line, inserts, replaces, and retries”.

- External imports `node:test`, `node:assert/strict`, `node:sqlite`
- Uses or references [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.erase`, `calls canvas.goto`, `calls canvas.move`, `calls canvas.search`, `calls canvas.write`, `calls page.list`, `calls page.new`, `calls page.read`, `calls page.show`, `calls panel.close`, `calls panel.open`, `imports registerCanvasWrite, markdownToBlocks, inlineRuns`, `imports runsMarkdown`) · [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports Canvas`) · [export.cjs](#file-desktop-host-export-cjs) (`imports toMarkdown`, `imports toMarkdown, toHtml`) · [tables.cjs](#file-desktop-host-tables-cjs) (`imports tableMarkdown, tablePlain`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-canvas-cjs"></a>

**[canvas.cjs](../desktop/host/canvas.cjs)** — Validates canvas documents and coordinates reads and changes against book storage.

- Exports `Canvas`, `validate`
- External imports `node:crypto`, `node:sqlite`
- Uses or references [book-store.cjs](#file-desktop-host-book-store-cjs) (`imports BookStore`) · [cancel.cjs](#file-desktop-host-cancel-cjs) (`imports checkpoint`) · [images.cjs](#file-desktop-host-images-cjs) (`imports validImage`) · [tables.cjs](#file-desktop-host-tables-cjs) (`imports validTable`) · [text-colours.cjs](#file-desktop-host-text-colours-cjs) (`imports checkColour`)
- Referenced by [book-import.test.cjs](#file-desktop-host-book-import-test-cjs) (`imports Canvas`) · [books-commands.test.cjs](#file-desktop-host-books-commands-test-cjs) (`imports Canvas`) · [canvas-write.test.cjs](#file-desktop-host-canvas-write-test-cjs) (`imports Canvas`) · [canvas.test.cjs](#file-desktop-host-canvas-test-cjs) (`imports Canvas`) · [export.test.cjs](#file-desktop-host-export-test-cjs) (`imports Canvas`) · [library.test.cjs](#file-desktop-host-library-test-cjs) (`imports Canvas`) · [text-colours.test.cjs](#file-desktop-host-text-colours-test-cjs) (`imports Canvas`) · [widget-actions.test.cjs](#file-desktop-host-widget-actions-test-cjs) (`imports Canvas`) · [widget-rows.test.cjs](#file-desktop-host-widget-rows-test-cjs) (`imports Canvas`) · [widgets-create.test.cjs](#file-desktop-host-widgets-create-test-cjs) (`imports Canvas`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports Canvas`)

<a id="file-desktop-host-canvas-test-cjs"></a>

**[canvas.test.cjs](../desktop/host/canvas.test.cjs)** — Exercises 8 named cases. Examples include “a fresh book starts with one chapter and one empty page” and “the library describes the book: its id and title are the library's, its rows keep the document”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:sqlite`
- Uses or references [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports Canvas`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-chapter-blocks-cjs"></a>

**[chapter-blocks.cjs](../desktop/host/chapter-blocks.cjs)** — Stores ordered chapter blocks in SQLite and projects them into the page-shaped documents used by editing callers.

- Exports `schema`, `migrate`, `openProjection`, `flushProjection`
- Uses or references [renderer/chapter-flow.mjs](#file-desktop-renderer-chapter-flow-mjs) (`imports address, decodeAddress, sections`)
- Referenced by [book-import.cjs](#file-desktop-host-book-import-cjs) (`imports flushProjection`) · [book-store.cjs](#file-desktop-host-book-store-cjs) (`imports flow`) · [chapter-blocks.test.cjs](#file-desktop-host-chapter-blocks-test-cjs) (`imports flow`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports migrate`) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-host-chapter-blocks-test-cjs"></a>

**[chapter-blocks.test.cjs](../desktop/host/chapter-blocks.test.cjs)** — Exercises 2 named cases. Examples include “v1 overflow migrates to one chapter row and restores the reading and widget anchors” and “panel placement uses vertical distance and keeps its logical offset across reflow and reopen”.

- External imports `node:test`, `node:assert/strict`, `node:sqlite`, `node:fs`, `node:path`, `node:os`
- Uses or references [book-store.cjs](#file-desktop-host-book-store-cjs) (`imports BookStore`) · [chapter-blocks.cjs](#file-desktop-host-chapter-blocks-cjs) (`imports flow`) · [renderer/panel-anchor.mjs](#file-desktop-renderer-panel-anchor-mjs) (`imports anchorPlacement`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-command-notes-cjs"></a>

**[command-notes.cjs](../desktop/host/command-notes.cjs)** — What becomes of a command reaches the voice call without the assistant's asking, at the right moment, as a developer note tied to the command:

- Exports `createCommandNotes`, `LIMITS`
- Referenced by [command-status.test.cjs](#file-desktop-host-command-status-test-cjs) (`imports createCommandNotes`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createCommandNotes`)

<a id="file-desktop-host-command-status-test-cjs"></a>

**[command-status.test.cjs](../desktop/host/command-status.test.cjs)** — Exercises 16 named cases. Examples include “voice: approving a command during the call reaches the call as one note with the outcome, also when it exits at once” and “voice: a command that runs a while gets a note when approved and another when it ends”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:child_process`, `node:events`
- Uses or references [command-notes.cjs](#file-desktop-host-command-notes-cjs) (`imports createCommandNotes`) · [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`) · [processes.cjs](#file-desktop-host-processes-cjs) (`imports platform`) · [shell.cjs](#file-desktop-host-shell-cjs) (`calls shell.decide`, `calls shell.list`, `calls shell.read`, `calls shell.run`, `calls shell.wait`, `imports LIMITS`, `imports createPermissions, registerShell`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`calls permissions.set`, `imports createWorkspace`) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (`imports dynamic import`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-commands-cjs"></a>

**[commands.cjs](../desktop/host/commands.cjs)** — Registers tool descriptors and handlers, validates calls against grants and schemas, and tracks cancellation and timed-out operations.

- Exports `Commands`, `originator`
- External imports `node:crypto`, `node:async_hooks`
- Uses or references [cancel.cjs](#file-desktop-host-cancel-cjs) (`imports cancel`)
- Referenced by [access.test.cjs](#file-desktop-host-access-test-cjs) (`imports Commands`) · [books-commands.test.cjs](#file-desktop-host-books-commands-test-cjs) (`imports Commands`) · [cancel.test.cjs](#file-desktop-host-cancel-test-cjs) (`imports Commands`) · [command-status.test.cjs](#file-desktop-host-command-status-test-cjs) (`imports Commands`) · [context-links.test.cjs](#file-desktop-host-context-links-test-cjs) (`imports Commands`) · [export.test.cjs](#file-desktop-host-export-test-cjs) (`imports Commands`) · [mcp-servers.test.cjs](#file-desktop-host-mcp-servers-test-cjs) (`imports Commands`) · [processes.test.cjs](#file-desktop-host-processes-test-cjs) (`imports Commands`) · [sharing.test.cjs](#file-desktop-host-sharing-test-cjs) (`imports Commands`) · [shell.test.cjs](#file-desktop-host-shell-test-cjs) (`imports Commands`) · [themes.test.cjs](#file-desktop-host-themes-test-cjs) (`imports Commands`) · [voice-actions.test.cjs](#file-desktop-host-voice-actions-test-cjs) (`imports Commands`) · [voice-results.test.cjs](#file-desktop-host-voice-results-test-cjs) (`imports Commands`) · [widget-actions.test.cjs](#file-desktop-host-widget-actions-test-cjs) (`imports Commands`) · [widget-libraries.test.cjs](#file-desktop-host-widget-libraries-test-cjs) (`imports Commands`) · [widget-rows.test.cjs](#file-desktop-host-widget-rows-test-cjs) (`imports Commands`) · [workspace-config.test.cjs](#file-desktop-host-workspace-config-test-cjs) (`imports Commands`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports Commands, originator`) · [runtime/windows.test.mjs](#file-desktop-runtime-windows-test-mjs) (`imports Commands`)

<a id="file-desktop-host-connections-cjs"></a>

**[connections.cjs](../desktop/host/connections.cjs)** — Connections: the outside feeds a workspace is wired to.

- Exports `KINDS`, `RESTART`, `processIdOf`, `normalize`, `createConnections`, `registerConnections`
- Handles `connections.approve`, `connections.connect`, `connections.disconnect`, `connections.list`, `connections.reconnect`, `connections.remove`
- External imports `node:fs`, `node:path`
- Uses or references [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports documentOf`) · [mailbox.cjs](#file-desktop-host-mailbox-cjs) (`imports createMailbox`) · [providers.cjs](#file-desktop-host-providers-cjs) (`imports providers`)
- Referenced by [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (`calls connections.connect`, `calls connections.disconnect`, `calls connections.list`) · [access.cjs](#file-desktop-host-access-cjs) (`imports KINDS`) · [connections.test.cjs](#file-desktop-host-connections-test-cjs) (`imports createConnections, normalize`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps connections.connect`, `maps connections.disconnect`, `maps connections.list`, `maps connections.reconnect`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createConnections, registerConnections`) · [renderer/settings.mjs](#file-desktop-renderer-settings-mjs) (`calls connections.approve`, `calls connections.disconnect`, `calls connections.list`, `calls connections.reconnect`, `calls connections.remove`) · [test/connector-check.cjs](#file-desktop-test-connector-check-cjs) (`calls connections.approve`, `calls connections.connect`, `calls connections.disconnect`, `calls connections.list`, `calls connections.remove`)

<a id="file-desktop-host-connections-test-cjs"></a>

**[connections.test.cjs](../desktop/host/connections.test.cjs)** — Exercises 8 named cases. Examples include “connections become sources at once and are restored at the next start if they were live” and “a connection that cannot reconnect stays listed with the reason, and can be retried”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [connections.cjs](#file-desktop-host-connections-cjs) (`imports createConnections, normalize`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports folderFiles`) · [mailbox.cjs](#file-desktop-host-mailbox-cjs) (`imports createMailbox`) · [sources/index.js](#file-desktop-sources-index-js) (`imports LiveSources, installWorkspaceSources`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-context-links-cjs"></a>

**[context-links.cjs](../desktop/host/context-links.cjs)** — Files and folders linked into the voice conversation's context.

- Exports `createContextLinks`, `registerContextLinks`, `LIMITS`
- Handles `context.add`, `context.list`, `context.pick`, `context.remove`
- External imports `node:fs`, `node:path`, `node:crypto`
- Uses or references [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`)
- Referenced by [context-links.test.cjs](#file-desktop-host-context-links-test-cjs) (`calls context.add`, `calls context.list`, `calls context.pick`, `calls context.remove`, `imports createContextLinks, registerContextLinks`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps context.add`, `maps context.list`, `maps context.remove`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createContextLinks, registerContextLinks`) · [renderer/context-links.mjs](#file-desktop-renderer-context-links-mjs) (`calls context.list`, `calls context.pick`, `calls context.remove`) · [test/context-check.cjs](#file-desktop-test-context-check-cjs) (`calls context.add`, `calls context.list`, `calls context.remove`)

<a id="file-desktop-host-context-links-test-cjs"></a>

**[context-links.test.cjs](../desktop/host/context-links.test.cjs)** — Exercises 4 named cases. Examples include “links are references with kind, size or entries, and outlast a restart” and “a moved or deleted target is kept and marked missing, never an error”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:sqlite`
- Uses or references [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [context-links.cjs](#file-desktop-host-context-links-cjs) (`calls context.add`, `calls context.list`, `calls context.pick`, `calls context.remove`, `imports createContextLinks, registerContextLinks`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-coordinate-cjs"></a>

**[coordinate.cjs](../desktop/host/coordinate.cjs)** — Dispatches an assignment to managed agents, waits for its result and propagates cancellation.

- Exports `coordinate`
- External imports `node:crypto`
- Referenced by [coordinate.test.cjs](#file-desktop-host-coordinate-test-cjs) (`imports coordinate`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports coordinate`)

<a id="file-desktop-host-coordinate-test-cjs"></a>

**[coordinate.test.cjs](../desktop/host/coordinate.test.cjs)** — Exercises 4 named cases. Examples include “pre-aborted coordination admits no run” and “an abort racing the worker registration acknowledgement requests recursive cancel and avoids a panel”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [coordinate.cjs](#file-desktop-host-coordinate-cjs) (`imports coordinate`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-endpoint-cache-cjs"></a>

**[endpoint-cache.cjs](../desktop/host/endpoint-cache.cjs)** — What each OpenAI-compatible endpoint offers for provider-side prompt caching, in one place: the tool loop asks this module, never the endpoint's name.

- Exports `profileFor`, `readUsage`, `inputCost`, `PROFILES`
- Referenced by [dev/measure-prompt-cache.cjs](#file-desktop-dev-measure-prompt-cache-cjs) (`imports profileFor, readUsage, inputCost`) · [cache-metrics.test.cjs](#file-desktop-host-cache-metrics-test-cjs) (`imports readUsage, inputCost, profileFor`) · [models.cjs](#file-desktop-host-models-cjs) (`imports endpointCache`)

<a id="file-desktop-host-export-window-cjs"></a>

**[export-window.cjs](../desktop/host/export-window.cjs)** — The app's side of exporting: the save dialog, and PDF printing in a hidden window.

- Exports `createExporter`, `fileName`
- External imports `node:fs`, `node:path`
- Uses or references [platform.cjs](#file-desktop-host-platform-cjs) (`imports portableFileName`)
- Referenced by [desktop/main.cjs](#file-desktop-main-cjs) (`imports createExporter`)

<a id="file-desktop-host-export-cjs"></a>

**[export.cjs](../desktop/host/export.cjs)** — Exporting a page, a chapter or a whole book as a document.

- Exports `FORMATS`, `collect`, `build`, `toMarkdown`, `toHtml`, `registerExport`
- Handles `document.export`
- External imports `node:fs`, `katex`
- Uses or references [tables.cjs](#file-desktop-host-tables-cjs) (`imports tableMarkdown`) · [text-colours.cjs](#file-desktop-host-text-colours-cjs) (`imports palette, known`) · [renderer/chapter-flow.mjs](#file-desktop-renderer-chapter-flow-mjs) (`imports sections`)
- Referenced by [canvas-write.test.cjs](#file-desktop-host-canvas-write-test-cjs) (`imports toMarkdown`, `imports toMarkdown, toHtml`) · [export.test.cjs](#file-desktop-host-export-test-cjs) (`calls document.export`, `imports build, collect, registerExport, FORMATS`) · [text-colours.test.cjs](#file-desktop-host-text-colours-test-cjs) (`imports build`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps document.export`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports registerExport`) · [renderer/books.mjs](#file-desktop-renderer-books-mjs) (`calls document.export`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`calls document.export`)

<a id="file-desktop-host-export-test-cjs"></a>

**[export.test.cjs](../desktop/host/export.test.cjs)** — Exercises 4 named cases. Examples include “Markdown keeps every block kind and mark, escapes what would read as syntax” and “standalone HTML: MathML maths, escaped code, inline images, nothing to load”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:sqlite`
- Uses or references [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports Canvas`) · [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [export.cjs](#file-desktop-host-export-cjs) (`calls document.export`, `imports build, collect, registerExport, FORMATS`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-global-talk-cjs"></a>

**[global-talk.cjs](../desktop/host/global-talk.cjs)** — The talk key outside the window: optional (workspace-config.cjs globalTalk), for speaking to the voice assistant while another program has the keyboard.

- Exports `createGlobalTalk`, `accelerator`, `MODES`, `DEFAULT_TALK`
- Referenced by [global-talk.test.cjs](#file-desktop-host-global-talk-test-cjs) (`imports createGlobalTalk, accelerator`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports createGlobalTalk`) · [renderer/keys.test.mjs](#file-desktop-renderer-keys-test-mjs) (file reference)

<a id="file-desktop-host-global-talk-test-cjs"></a>

**[global-talk.test.cjs](../desktop/host/global-talk.test.cjs)** — Exercises 4 named cases. Examples include “a binding is named the way Electron names a global key” and “off registers nothing; toggle holds the key whoever has the keyboard and says each press”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [global-talk.cjs](#file-desktop-host-global-talk-cjs) (`imports createGlobalTalk, accelerator`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-guide-cjs"></a>

**[guide.cjs](../desktop/host/guide.cjs)** — The guide: how Adam works and how to do things in it, as Markdown files in desktop/guide/, one per topic.

- Exports `createGuide`, `registerGuide`, `GUIDE`
- Handles `guide.list`, `guide.read`
- External imports `node:fs`, `node:path`
- Uses or references [guide/access.md](#file-desktop-guide-access-md) (guide topic lookup) · [guide/apis.md](#file-desktop-guide-apis-md) (guide topic lookup) · [guide/books.md](#file-desktop-guide-books-md) (guide topic lookup) · [guide/browser.md](#file-desktop-guide-browser-md) (guide topic lookup) · [guide/chapters-and-pages.md](#file-desktop-guide-chapters-and-pages-md) (guide topic lookup) · [guide/commands.md](#file-desktop-guide-commands-md) (guide topic lookup) · [guide/dispatch.md](#file-desktop-guide-dispatch-md) (guide topic lookup) · [guide/export.md](#file-desktop-guide-export-md) (guide topic lookup) · [guide/index.md](#file-desktop-guide-index-md) (guide topic lookup) · [guide/keys-and-gestures.md](#file-desktop-guide-keys-and-gestures-md) (guide topic lookup) · [guide/mcp-and-sharing.md](#file-desktop-guide-mcp-and-sharing-md) (guide topic lookup) · [guide/memory-and-context.md](#file-desktop-guide-memory-and-context-md) (guide topic lookup) · [guide/models.md](#file-desktop-guide-models-md) (guide topic lookup) · [guide/overview.md](#file-desktop-guide-overview-md) (guide topic lookup) · [guide/panels.md](#file-desktop-guide-panels-md) (guide topic lookup) · [guide/reading.md](#file-desktop-guide-reading-md) (guide topic lookup) · [guide/secrets.md](#file-desktop-guide-secrets-md) (guide topic lookup) · [guide/sources.md](#file-desktop-guide-sources-md) (guide topic lookup) · [guide/themes.md](#file-desktop-guide-themes-md) (guide topic lookup) · [guide/triggers-and-schedules.md](#file-desktop-guide-triggers-and-schedules-md) (guide topic lookup) · [guide/troubleshooting.md](#file-desktop-guide-troubleshooting-md) (guide topic lookup) · [guide/tutorial.md](#file-desktop-guide-tutorial-md) (guide topic lookup) · [guide/user-only.md](#file-desktop-guide-user-only-md) (guide topic lookup) · [guide/widget-libraries.md](#file-desktop-guide-widget-libraries-md) (guide topic lookup) · [guide/widget-scripts.md](#file-desktop-guide-widget-scripts-md) (guide topic lookup) · [guide/widgets.md](#file-desktop-guide-widgets-md) (guide topic lookup) · [guide/writing.md](#file-desktop-guide-writing-md) (guide topic lookup)
- Referenced by [guide.test.cjs](#file-desktop-host-guide-test-cjs) (`imports createGuide, registerGuide, GUIDE`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps guide.list`, `maps guide.read`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports registerGuide`)

<a id="file-desktop-host-guide-test-cjs"></a>

**[guide.test.cjs](../desktop/host/guide.test.cjs)** — Exercises 2 named cases. Examples include “the guide lists its topics with title and summary, reads one, and names the topics when asked for one it lacks” and “the guide that ships has an index and a tutorial, and every topic has a title and a summary”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [guide.cjs](#file-desktop-host-guide-cjs) (`imports createGuide, registerGuide, GUIDE`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-helper-sessions-test-cjs"></a>

**[helper-sessions.test.cjs](../desktop/host/helper-sessions.test.cjs)** — Exercises 1 named cases. Examples include “voice follow-ups continue their task's Codex thread; new work and protected books do not keep one”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:events`, `node:timers/promises`
- Uses or references [book-session.cjs](#file-desktop-host-book-session-cjs) (`imports Runtime`) · [books-host.cjs](#file-desktop-host-books-host-cjs) (`calls book.setPassword`, `imports BooksHost`) · [library.cjs](#file-desktop-host-library-cjs) (`imports Library`) · [provider-sessions.cjs](#file-desktop-host-provider-sessions-cjs) (`imports createSessionPurge`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createWorkspace`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-images-cjs"></a>

**[images.cjs](../desktop/host/images.cjs)** — Validates and handles inline image data in book documents.

- Exports `LIMITS`, `imageSource`, `svgSource`, `normalizeSvg`, `validImage`
- Referenced by [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`imports imageSource, svgSource, LIMITS`) · [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports validImage`)

<a id="file-desktop-host-layout-cjs"></a>

**[layout.cjs](../desktop/host/layout.cjs)** — Validates panel descriptions and registers workspace operations for panel layout.

- Exports `validatePanel`, `registerLayoutCommands`
- Handles `canvas.edit`, `canvas.pin`, `canvas.placePanel`, `canvas.turnPage`
- External imports `node:crypto`
- Uses or references [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`imports inlineRuns`) · [logical-edit.cjs](#file-desktop-host-logical-edit-cjs) (`imports gatherBlocks`) · [panel-layout.cjs](#file-desktop-host-panel-layout-cjs) (`imports validateSize`) · [text-colours.cjs](#file-desktop-host-text-colours-cjs) (`imports names`) · [widgets.cjs](#file-desktop-host-widgets-cjs) (`imports validateWidget`)
- Referenced by [panel-layout.test.cjs](#file-desktop-host-panel-layout-test-cjs) (`imports validatePanel`) · [text-colours.test.cjs](#file-desktop-host-text-colours-test-cjs) (`calls canvas.edit`, `imports registerLayoutCommands`) · [widget-actions.test.cjs](#file-desktop-host-widget-actions-test-cjs) (`imports validatePanel`) · [widget-rows.test.cjs](#file-desktop-host-widget-rows-test-cjs) (`imports validatePanel`) · [widgets-create.test.cjs](#file-desktop-host-widgets-create-test-cjs) (`imports validatePanel`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.placePanel`, `imports registerLayoutCommands`, `imports validatePanel`)

<a id="file-desktop-host-library-cjs"></a>

**[library.cjs](../desktop/host/library.cjs)** — The library of one project folder: which book files there are and which one is current.

- Exports `Library`, `titleOf`, `zeroInPlace`
- External imports `node:fs`, `node:path`, `node:crypto`
- Uses or references [book-crypto.cjs](#file-desktop-host-book-crypto-cjs) (`imports sealing`) · [book-session.cjs](#file-desktop-host-book-session-cjs) (`imports BookSession, replaceFile, wipe`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`) · [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`)
- Referenced by [book-import.test.cjs](#file-desktop-host-book-import-test-cjs) (`imports Library`) · [book-portability.test.cjs](#file-desktop-host-book-portability-test-cjs) (`imports Library`) · [books-host.cjs](#file-desktop-host-books-host-cjs) (`imports titleOf`) · [books-host.test.cjs](#file-desktop-host-books-host-test-cjs) (`imports Library`) · [helper-sessions.test.cjs](#file-desktop-host-helper-sessions-test-cjs) (`imports Library`) · [library.test.cjs](#file-desktop-host-library-test-cjs) (`imports Library`) · [provider-sessions.test.cjs](#file-desktop-host-provider-sessions-test-cjs) (`imports Library`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports Library`)

<a id="file-desktop-host-library-test-cjs"></a>

**[library.test.cjs](../desktop/host/library.test.cjs)** — Exercises 11 named cases. Examples include “the library lists book files with their title and protection, and keeps a missing one listed” and “a protected book is sealed whole: nothing of it in the clear outside the runtime folder, changes sealed as they come, a wrong password or a changed byte reveal nothing”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:child_process`, `node:sqlite`
- Uses or references [book-crypto.cjs](#file-desktop-host-book-crypto-cjs) (`imports sealing`) · [book-session.cjs](#file-desktop-host-book-session-cjs) (`imports Runtime, runtimeRoot`) · [books-commands.cjs](#file-desktop-host-books-commands-cjs) (`calls book.list`, `calls book.rename`) · [books-host.cjs](#file-desktop-host-books-host-cjs) (`calls book.create`, `calls book.delete`, `calls book.list`, `calls book.lock`, `calls book.open`, `calls book.openFile`, `calls book.removePassword`, `calls book.rename`, `calls book.setPassword`, `calls book.unlock`, `imports BooksHost`) · [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.search`) · [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports Canvas`) · [library.cjs](#file-desktop-host-library-cjs) (`imports Library`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.read`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-librorum-file-cjs"></a>

**[librorum-file.cjs](../desktop/host/librorum-file.cjs)** — The book file: one SQLite database that is Adam's own application file format.

- Exports `APPLICATION_ID`, `FORMAT`, `MIGRATIONS`, `EXTENSION`, `SEALED_MAGIC`, `kindOf`, `openBook`, `openImage`, `imageOf`, `closeBook`, `inspect`, `meta`, `setMeta`, `documents`, `fileDocument`, `documentOf`, `files`, `folderFiles`, `within`, `copyTo`, `integrity`, `sha256`
- External imports `node:fs`, `node:path`, `node:crypto`, `node:sqlite`
- Uses or references [book-crypto.cjs](#file-desktop-host-book-crypto-cjs) (`imports parse`) · [book-store.cjs](#file-desktop-host-book-store-cjs) (`imports BookStore`) · [chapter-blocks.cjs](#file-desktop-host-chapter-blocks-cjs) (`imports migrate`) · [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`)
- Referenced by [api.cjs](#file-desktop-host-api-cjs) (`imports documentOf`) · [book-import.cjs](#file-desktop-host-book-import-cjs) (`imports bookFile`) · [book-import.test.cjs](#file-desktop-host-book-import-test-cjs) (`imports bookFile`) · [book-portability.test.cjs](#file-desktop-host-book-portability-test-cjs) (`imports bookFile`) · [book-session.cjs](#file-desktop-host-book-session-cjs) (`imports bookFile`, `imports imageOf`) · [book-sources.test.cjs](#file-desktop-host-book-sources-test-cjs) (`imports folderFiles, fileDocument`) · [books-host.cjs](#file-desktop-host-books-host-cjs) (`imports bookFile`) · [books-host.test.cjs](#file-desktop-host-books-host-test-cjs) (`imports bookFile`) · [browser-recordings.cjs](#file-desktop-host-browser-recordings-cjs) (`imports documentOf, folderFiles`) · [browser.cjs](#file-desktop-host-browser-cjs) (`imports within`) · [canvas-updated.test.cjs](#file-desktop-host-canvas-updated-test-cjs) (`imports bookFile`) · [canvas.test.cjs](#file-desktop-host-canvas-test-cjs) (`imports bookFile`) · [command-status.test.cjs](#file-desktop-host-command-status-test-cjs) (`imports bookFile`) · [connections.cjs](#file-desktop-host-connections-cjs) (`imports documentOf`) · [connections.test.cjs](#file-desktop-host-connections-test-cjs) (`imports folderFiles`) · [library.cjs](#file-desktop-host-library-cjs) (`imports bookFile`) · [library.test.cjs](#file-desktop-host-library-test-cjs) (`imports bookFile`) · [librorum-file.test.cjs](#file-desktop-host-librorum-file-test-cjs) (`imports bookFile`) · [mailbox.test.cjs](#file-desktop-host-mailbox-test-cjs) (`imports folderFiles`) · [mcp-servers.cjs](#file-desktop-host-mcp-servers-cjs) (`imports documentOf`) · [models.cjs](#file-desktop-host-models-cjs) (`imports documentOf`) · [results.cjs](#file-desktop-host-results-cjs) (`imports folderFiles`) · [sharing.cjs](#file-desktop-host-sharing-cjs) (`imports documentOf`) · [shell.cjs](#file-desktop-host-shell-cjs) (`imports documentOf`) · [themes.test.cjs](#file-desktop-host-themes-test-cjs) (`imports folderFiles`) · [triggers.cjs](#file-desktop-host-triggers-cjs) (`imports documentOf`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`imports documentOf`) · [widget-libraries.cjs](#file-desktop-host-widget-libraries-cjs) (`imports documentOf, folderFiles`) · [widget-rows.test.cjs](#file-desktop-host-widget-rows-test-cjs) (`imports bookFile`) · [workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`imports documentOf`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports documents, files, within`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports bookFile`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports bookFile`)

<a id="file-desktop-host-librorum-file-test-cjs"></a>

**[librorum-file.test.cjs](../desktop/host/librorum-file.test.cjs)** — Exercises 6 named cases. Examples include “a book file is marked as ours and versioned; a closed book is exactly one file that passes the integrity check” and “a file that is not an Adam book, or one from a newer format, is refused by name”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:sqlite`
- Uses or references [book-crypto.cjs](#file-desktop-host-book-crypto-cjs) (`imports sealing`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-local-api-cjs"></a>

**[local-api.cjs](../desktop/host/local-api.cjs)** — Serves workspace requests over local IPC for clients running outside the Electron window.

- Exports `LocalAPI`
- External imports `node:net`, `node:http`, `node:fs`, `node:path`, `node:crypto`
- Uses or references [agents.cjs](#file-desktop-host-agents-cjs) (`imports ROOT`) · [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`) · [desktop/package.json](#file-desktop-package-json) (`imports version`)
- Referenced by [agents.test.cjs](#file-desktop-host-agents-test-cjs) (`imports LocalAPI`) · [local-api.test.cjs](#file-desktop-host-local-api-test-cjs) (`imports LocalAPI`) · [session-view.test.cjs](#file-desktop-host-session-view-test-cjs) (`imports LocalAPI`) · [sharing.test.cjs](#file-desktop-host-sharing-test-cjs) (`imports LocalAPI`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports LocalAPI`)

<a id="file-desktop-host-local-api-test-cjs"></a>

**[local-api.test.cjs](../desktop/host/local-api.test.cjs)** — Exercises 2 named cases. Examples include “a worker run gets its own MCP attachment with exactly its tools, routed as that run, until revoked” and “the attachment handshake never sends the token, and the bridge stops at an endpoint that cannot prove itself”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:child_process`, `node:readline`, `node:events`, `node:net`, `node:crypto`
- Uses or references [local-api.cjs](#file-desktop-host-local-api-cjs) (`imports LocalAPI`) · [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`) · [stdio-client.cjs](#file-desktop-host-stdio-client-cjs) (`imports proofOf`) · [desktop/mcp-client.cjs](#file-desktop-mcp-client-cjs) (file path)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-logical-edit-cjs"></a>

**[logical-edit.cjs](../desktop/host/logical-edit.cjs)** — Resolve tool targets against the current projection on every optimistic retry.

- Exports `gatherBlocks`
- Uses or references [renderer/chapter-flow.mjs](#file-desktop-renderer-chapter-flow-mjs) (`imports joinRuns`)
- Referenced by [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`imports gatherBlocks`) · [layout.cjs](#file-desktop-host-layout-cjs) (`imports gatherBlocks`)

<a id="file-desktop-host-mailbox-cjs"></a>

**[mailbox.cjs](../desktop/host/mailbox.cjs)** — The inbox of a book.

- Exports `createMailbox`
- External imports `node:fs/promises`, `node:path`, `node:crypto`
- Referenced by [connections.cjs](#file-desktop-host-connections-cjs) (`imports createMailbox`) · [connections.test.cjs](#file-desktop-host-connections-test-cjs) (`imports createMailbox`) · [mailbox.test.cjs](#file-desktop-host-mailbox-test-cjs) (`imports createMailbox`)

<a id="file-desktop-host-mailbox-test-cjs"></a>

**[mailbox.test.cjs](../desktop/host/mailbox.test.cjs)** — Exercises 3 named cases. Examples include “mail found in the folder is taken into the book and read from there” and “a message read elsewhere is marked read; a new one is added without taking the others again”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports folderFiles`) · [mailbox.cjs](#file-desktop-host-mailbox-cjs) (`imports createMailbox`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-mcp-servers-cjs"></a>

**[mcp-servers.cjs](../desktop/host/mcp-servers.cjs)** — External MCP servers Adam uses: the user connects them in Settings, MCP.

- Exports `createMcpServers`, `registerMcpServers`, `operationName`, `rpcPeer`, `stdioTransport`, `httpTransport`, `PROTOCOL`
- Handles `mcp.add`, `mcp.call`, `mcp.connect`, `mcp.disconnect`, `mcp.remove`, `mcp.servers`, `mcp.tools`, `mcp.update`
- Uses or references [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports documentOf`) · [processes.cjs](#file-desktop-host-processes-cjs) (`imports processes`) · [desktop/package.json](#file-desktop-package-json) (`imports version`)
- Referenced by [mcp-servers.test.cjs](#file-desktop-host-mcp-servers-test-cjs) (`calls mcp.call`, `calls mcp.tools`, `imports createMcpServers, registerMcpServers, operationName`) · [sharing.test.cjs](#file-desktop-host-sharing-test-cjs) (`imports createMcpServers`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps mcp.call`, `maps mcp.tools`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createMcpServers, registerMcpServers`) · [renderer/mcp-settings.mjs](#file-desktop-renderer-mcp-settings-mjs) (`calls mcp.add`, `calls mcp.connect`, `calls mcp.disconnect`, `calls mcp.remove`, `calls mcp.servers`, `calls mcp.update`) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (`calls mcp.add`, `calls mcp.remove`, `calls mcp.update`)

<a id="file-desktop-host-mcp-servers-test-cjs"></a>

**[mcp-servers.test.cjs](../desktop/host/mcp-servers.test.cjs)** — Exercises 3 named cases. Examples include “an external stdio MCP server: tools registered under namespaced names, called through the registry with permissions per agent kind” and “live MCP servers are restored at startup; one the user disconnected stays off; a failing one says why”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:timers/promises`
- Uses or references [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [mcp-servers.cjs](#file-desktop-host-mcp-servers-cjs) (`calls mcp.call`, `calls mcp.tools`, `imports createMcpServers, registerMcpServers, operationName`) · [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`imports createWallet`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-models-cjs"></a>

**[models.cjs](../desktop/host/models.cjs)** — Model providers and routing.

- Exports `createModels`, `KINDS`, `ROLES`, `DISPATCHED`
- External imports `node:fs`, `node:path`, `node:crypto`
- Uses or references [cancel.cjs](#file-desktop-host-cancel-cjs) (`imports detached`) · [endpoint-cache.cjs](#file-desktop-host-endpoint-cache-cjs) (`imports endpointCache`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports documentOf`) · [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`) · [processes.cjs](#file-desktop-host-processes-cjs) (`imports processes`)
- Referenced by [dev/measure-prompt-cache.cjs](#file-desktop-dev-measure-prompt-cache-cjs) (`imports createModels`) · [cache-metrics.test.cjs](#file-desktop-host-cache-metrics-test-cjs) (`imports createModels`) · [models.test.cjs](#file-desktop-host-models-test-cjs) (`imports createModels`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createModels`) · [test/subscription-cache-check.cjs](#file-desktop-test-subscription-cache-check-cjs) (`imports createModels`) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-host-models-test-cjs"></a>

**[models.test.cjs](../desktop/host/models.test.cjs)** — Exercises 11 named cases. Examples include “settings validate, persist privately, and never expose the key” and “a fresh book routes helpers to Codex; a saved route is read back as it was”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:events`
- Uses or references [models.cjs](#file-desktop-host-models-cjs) (`imports createModels`) · [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-page-reference-cjs"></a>

**[page-reference.cjs](../desktop/host/page-reference.cjs)** — Resolves numbered pages and block IDs against a captured chapter revision and measured view.

- Exports `pageReference`
- Uses or references [tables.cjs](#file-desktop-host-tables-cjs) (`imports tablePlain`)
- Referenced by [page-reference.test.cjs](#file-desktop-host-page-reference-test-cjs) (`imports pageReference`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports pageReference`)

<a id="file-desktop-host-page-reference-test-cjs"></a>

**[page-reference.test.cjs](../desktop/host/page-reference.test.cjs)** — Exercises 1 named cases. Examples include “rendered columns interleave content and panels, count spans once, and keep pins separate”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [page-reference.cjs](#file-desktop-host-page-reference-cjs) (`imports pageReference`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-panel-layout-cjs"></a>

**[panel-layout.cjs](../desktop/host/panel-layout.cjs)** — Where a panel sits and how big it is, kept in its placement: the column it starts in, how many columns it spans (1 or 2, snapped by the user's resize handle), its vertical offset, and the height and inner padding the user set with Ctrl+scroll.

- Exports `suggestedPlacement`, `LIMITS`, `validateSize`, `sizeSummary`, `arrangePlacement`, `registerPanelLayout`
- Handles `panel.arrange`
- Referenced by [canvas-view.cjs](#file-desktop-host-canvas-view-cjs) (`imports sizeSummary`, `imports suggestedPlacement`) · [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`imports suggestedPlacement`) · [layout.cjs](#file-desktop-host-layout-cjs) (`imports validateSize`) · [panel-layout.test.cjs](#file-desktop-host-panel-layout-test-cjs) (`imports arrangePlacement, registerPanelLayout, sizeSummary, validateSize`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports registerPanelLayout`, `imports suggestedPlacement`) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (`calls panel.arrange`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`calls panel.arrange`) · [test/layout-check.cjs](#file-desktop-test-layout-check-cjs) (`calls panel.arrange`)

<a id="file-desktop-host-panel-layout-test-cjs"></a>

**[panel-layout.test.cjs](../desktop/host/panel-layout.test.cjs)** — Exercises 4 named cases. Examples include “placement size fields are checked with named errors” and “a placement patch keeps what it does not name and null clears to automatic”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [layout.cjs](#file-desktop-host-layout-cjs) (`imports validatePanel`) · [panel-layout.cjs](#file-desktop-host-panel-layout-cjs) (`imports arrangePlacement, registerPanelLayout, sizeSummary, validateSize`) · [workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`imports createWorkspaceConfig, DEFAULTS`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-platform-cjs"></a>

**[platform.cjs](../desktop/host/platform.cjs)** — The host's platform layer: every question whose answer depends on the operating system, answered in one place, one implementation per platform behind one interface.

- Exports `current`, `platformFor`, `portableFileName`, `windowsSegment`, `RESERVED`
- External imports `node:fs`, `node:os`, `node:path`, `node:crypto`, `node:child_process`
- Referenced by [PLATFORMS.md](#file-desktop-host-platforms-md) (mentions path) · [book-portability.test.cjs](#file-desktop-host-book-portability-test-cjs) (`imports platformFor, windowsSegment`) · [book-session.cjs](#file-desktop-host-book-session-cjs) (`imports platformFor, current`) · [browser-recordings.test.cjs](#file-desktop-host-browser-recordings-test-cjs) (`imports current`) · [canvas-updated.test.cjs](#file-desktop-host-canvas-updated-test-cjs) (`imports shell`) · [context-links.cjs](#file-desktop-host-context-links-cjs) (`imports current`) · [export-window.cjs](#file-desktop-host-export-window-cjs) (`imports portableFileName`) · [library.cjs](#file-desktop-host-library-cjs) (`imports current`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports current`) · [local-api.cjs](#file-desktop-host-local-api-cjs) (`imports current`) · [local-api.test.cjs](#file-desktop-host-local-api-test-cjs) (`imports current`) · [mcp-servers.test.cjs](#file-desktop-host-mcp-servers-test-cjs) (`imports current`) · [models.cjs](#file-desktop-host-models-cjs) (`imports current`) · [models.test.cjs](#file-desktop-host-models-test-cjs) (`imports current`) · [platform.test.cjs](#file-desktop-host-platform-test-cjs) (`imports platformFor, portableFileName, windowsSegment, current`) · [provider-sessions.cjs](#file-desktop-host-provider-sessions-cjs) (`imports current`) · [results.test.cjs](#file-desktop-host-results-test-cjs) (`imports current`) · [settings.cjs](#file-desktop-host-settings-cjs) (`imports current`) · [settings.test.cjs](#file-desktop-host-settings-test-cjs) (`imports current`) · [sharing.test.cjs](#file-desktop-host-sharing-test-cjs) (`imports current`) · [wallet.test.cjs](#file-desktop-host-wallet-test-cjs) (`imports current`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports current`) · [runtime/platform/windows.cjs](#file-desktop-runtime-platform-windows-cjs) (`imports platformFor`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports current`) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (`imports current`) · [voice/codex.cjs](#file-desktop-voice-codex-cjs) (`imports current`)

<a id="file-desktop-host-platform-test-cjs"></a>

**[platform.test.cjs](../desktop/host/platform.test.cjs)** — Exercises 14 named cases. Examples include “Windows: npm .cmd shims resolve to the program they run, an .exe as it is, a missing program to null” and “Windows: the shell is ADAM_SHELL, else PowerShell 7, else Windows PowerShell, else cmd.exe”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [platform.cjs](#file-desktop-host-platform-cjs) (`imports platformFor, portableFileName, windowsSegment, current`)
- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (script path) · [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-processes-cjs"></a>

**[processes.cjs](../desktop/host/processes.cjs)** — Starts and owns process trees, propagates cancellation and cleans them up when their owner closes.

- Exports `GUARD`, `HELPER`, `launch`, `execFile`, `killTree`, `Owner`, `configure`, `sweep`, `platform`, `mergeEnv`, `descendants`, `alive`, `guardAvailable`, `scopeAvailable`
- External imports `node:child_process`, `node:util`
- Uses or references [cancel.cjs](#file-desktop-host-cancel-cjs) (`imports cancel`) · [runtime/platform/index.cjs](#file-desktop-runtime-platform-index-cjs) (`imports platform`)
- Referenced by [desktop/README.md](#file-desktop-readme-md) (links) · [cancel.cjs](#file-desktop-host-cancel-cjs) (`imports killTree`) · [command-status.test.cjs](#file-desktop-host-command-status-test-cjs) (`imports platform`) · [mcp-servers.cjs](#file-desktop-host-mcp-servers-cjs) (`imports processes`) · [models.cjs](#file-desktop-host-models-cjs) (`imports processes`) · [processes.test.cjs](#file-desktop-host-processes-test-cjs) (file path, file reference, `imports processes`) · [providers.cjs](#file-desktop-host-providers-cjs) (`imports execFile`) · [shell.test.cjs](#file-desktop-host-shell-test-cjs) (`imports platform`, `imports processes`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports processes`) · [runtime/PLATFORMS.md](#file-desktop-runtime-platforms-md) (mentions path) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (`imports processes`) · [runtime/windows.test.mjs](#file-desktop-runtime-windows-test-mjs) (`imports processes`) · [sources/adapters.js](#file-desktop-sources-adapters-js) (`imports execFile`) · [voice/codex.cjs](#file-desktop-voice-codex-cjs) (`imports processes`)

<a id="file-desktop-host-processes-test-cjs"></a>

**[processes.test.cjs](../desktop/host/processes.test.cjs)** — Exercises 10 named cases. Examples include “the guard runs here; a tree ends with its owner, grandchildren, nohup and setsid double forks included” and “a command that exits takes what it left in the background with it”.

- External imports `node:test`, `node:assert/strict`, `node:child_process`, `node:path`, `node:events`
- Uses or references [cancel.cjs](#file-desktop-host-cancel-cjs) (`imports cancel`) · [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [processes.cjs](#file-desktop-host-processes-cjs) (file path, file reference, `imports processes`) · [runtime/runtime.test.mjs](#file-desktop-runtime-runtime-test-mjs) (file path)
- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (script path) · [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-provider-sessions-cjs"></a>

**[provider-sessions.cjs](../desktop/host/provider-sessions.cjs)** — The provider sessions a book created, and removing them where the providers keep them.

- Exports `collect`, `clear`, `createSessionPurge`, `describe`, `UUID`, `HELPER_DOC`
- External imports `node:fs`, `node:path`
- Uses or references [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`)
- Referenced by [books-host.cjs](#file-desktop-host-books-host-cjs) (`imports sessionsOf`) · [helper-sessions.test.cjs](#file-desktop-host-helper-sessions-test-cjs) (`imports createSessionPurge`) · [provider-sessions.test.cjs](#file-desktop-host-provider-sessions-test-cjs) (`imports sessions`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports createSessionPurge`)

<a id="file-desktop-host-provider-sessions-test-cjs"></a>

**[provider-sessions.test.cjs](../desktop/host/provider-sessions.test.cjs)** — Exercises 5 named cases. Examples include “collect and clear: the sessions a book names are its runs' and its voice helper's, and clearing forgets them all” and “purge: only the sessions the book named are deleted, a failure is named, an id the provider no longer has counts as gone”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:crypto`, `node:events`, `node:sqlite`, `node:timers/promises`
- Uses or references [book-session.cjs](#file-desktop-host-book-session-cjs) (`imports Runtime`) · [books-host.cjs](#file-desktop-host-books-host-cjs) (`calls book.create`, `calls book.delete`, `calls book.lock`, `calls book.notices`, `calls book.setPassword`, `imports BooksHost`) · [library.cjs](#file-desktop-host-library-cjs) (`imports Library`) · [provider-sessions.cjs](#file-desktop-host-provider-sessions-cjs) (`imports sessions`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createWorkspace`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-providers-cjs"></a>

**[providers.cjs](../desktop/host/providers.cjs)** — Invokes the GitHub CLI to read workflow runs and normalize their statuses for a workspace source.

- Exports `providers`
- External imports `node:util`
- Uses or references [processes.cjs](#file-desktop-host-processes-cjs) (`imports execFile`)
- Referenced by [connections.cjs](#file-desktop-host-connections-cjs) (`imports providers`)

<a id="file-desktop-host-results-cjs"></a>

**[results.cjs](../desktop/host/results.cjs)** — Retains large tool results and registers operations to read them back in parts.

- Exports `createResults`, `registerResults`
- Handles `result.read`, `result.search`
- External imports `node:crypto`
- Uses or references [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports folderFiles`)
- Referenced by [results.test.cjs](#file-desktop-host-results-test-cjs) (`imports createResults`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps result.read`, `maps result.search`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createResults`, `imports registerResults`)

<a id="file-desktop-host-results-test-cjs"></a>

**[results.test.cjs](../desktop/host/results.test.cjs)** — Exercises 1 named cases. Examples include “a large result is kept whole in a file that can be searched and read in ranges”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`) · [results.cjs](#file-desktop-host-results-cjs) (`imports createResults`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-session-notes-cjs"></a>

**[session-notes.cjs](../desktop/host/session-notes.cjs)** — What the journal says reaches the voice call without the assistant's asking, as developer notes, for two things it could not otherwise know while it talks:

- Exports `createSessionNotes`, `LIMITS`
- Referenced by [session-notes.test.cjs](#file-desktop-host-session-notes-test-cjs) (`imports createSessionNotes`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createSessionNotes`)

<a id="file-desktop-host-session-notes-test-cjs"></a>

**[session-notes.test.cjs](../desktop/host/session-notes.test.cjs)** — Exercises 3 named cases. Examples include “what a helper puts on the page is told to the call once, with ids to point at” and “a dispatched helper's tool waiting for approval is told, then its answer; its end is not (ADAM_RESULT says that)”.

- External imports `node:test`, `node:assert/strict`, `node:timers/promises`
- Uses or references [session-notes.cjs](#file-desktop-host-session-notes-cjs) (`imports createSessionNotes`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-session-view-cjs"></a>

**[session-view.cjs](../desktop/host/session-view.cjs)** — Live visibility of agent sessions for whoever orchestrates them: the session tree (who asked, parent and children), what each is doing now, and a way to follow one as it happens.

- Exports `createSessionView`, `registerSessionView`
- Handles `agent.follow`, `agent.sessions`
- Uses or references [sources/session-events.js](#file-desktop-sources-session-events-js) (`imports sessionEvent`)
- Referenced by [session-view.test.cjs](#file-desktop-host-session-view-test-cjs) (`imports createSessionView`) · [sharing.cjs](#file-desktop-host-sharing-cjs) (`calls agent.sessions`) · [sharing.test.cjs](#file-desktop-host-sharing-test-cjs) (`imports createSessionView, registerSessionView`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps agent.follow`, `maps agent.sessions`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createSessionView`, `imports registerSessionView`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`calls agent.sessions`)

<a id="file-desktop-host-session-view-test-cjs"></a>

**[session-view.test.cjs](../desktop/host/session-view.test.cjs)** — Exercises 2 named cases. Examples include “AHP: an orchestrator sees the session tree, tool calls, streamed output and completion live, in order, and the same again on replay” and “AHP cancellation is seen by followers as it happens”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:events`, `node:net`, `node:timers/promises`
- Uses or references [agents.cjs](#file-desktop-host-agents-cjs) (`imports ManagedAgents, ROOT`) · [local-api.cjs](#file-desktop-host-local-api-cjs) (`imports LocalAPI`) · [session-view.cjs](#file-desktop-host-session-view-cjs) (`imports createSessionView`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-settings-cjs"></a>

**[settings.cjs](../desktop/host/settings.cjs)** — Resolves and validates the workspace folder from launch options, environment and saved settings.

- Exports `configuration`
- External imports `node:fs`, `node:path`
- Uses or references [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`)
- Referenced by [settings.test.cjs](#file-desktop-host-settings-test-cjs) (`imports configuration`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports configuration`)

<a id="file-desktop-host-settings-test-cjs"></a>

**[settings.test.cjs](../desktop/host/settings.test.cjs)** — Exercises 1 named cases. Examples include “the workspace folder comes from the argument, the settings file, or a private default”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`) · [settings.cjs](#file-desktop-host-settings-cjs) (`imports configuration`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-sharing-cjs"></a>

**[sharing.cjs](../desktop/host/sharing.cjs)** — What Adam shares with outside MCP clients (another Adam, Claude, ChatGPT through a tunnel, an inspector), and with whom.

- Exports `createSharing`, `createExposure`, `registerSharing`, `registerSignals`, `normalize`, `within`, `DATA`, `DATA_TOOLS`, `IMPLIED`
- Handles `sharing.addClient`, `sharing.read`, `sharing.revoke`, `sharing.rotate`, `sharing.setHttp`, `sharing.setScope`, `sharing.updateClient`, `signals.poll`
- External imports `node:events`, `node:crypto`
- Uses or references [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls page.read`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports documentOf`) · [session-view.cjs](#file-desktop-host-session-view-cjs) (`calls agent.sessions`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`calls sources.snapshot`)
- Referenced by [books-host.test.cjs](#file-desktop-host-books-host-test-cjs) (`calls sharing.read`) · [sharing.test.cjs](#file-desktop-host-sharing-test-cjs) (`imports createSharing, createExposure`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports sharingLib`) · [renderer/mcp-settings.mjs](#file-desktop-renderer-mcp-settings-mjs) (`calls sharing.addClient`, `calls sharing.read`, `calls sharing.revoke`, `calls sharing.rotate`, `calls sharing.setHttp`, `calls sharing.setScope`, `calls sharing.updateClient`) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (`calls sharing.addClient`, `calls sharing.read`, `calls sharing.revoke`, `calls sharing.setHttp`, `calls sharing.setScope`)

<a id="file-desktop-host-sharing-test-cjs"></a>

**[sharing.test.cjs](../desktop/host/sharing.test.cjs)** — Exercises 3 named cases. Examples include “a new workspace shares nothing; a client gets only its scope inside the workspace's, checked on every call” and “client lifecycle: a revoked or rotated token stops working at once and its connections are cut”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:events`, `node:net`, `node:timers/promises`, `node:http`
- Uses or references [agents.cjs](#file-desktop-host-agents-cjs) (`imports ManagedAgents`) · [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [local-api.cjs](#file-desktop-host-local-api-cjs) (`imports LocalAPI`) · [mcp-servers.cjs](#file-desktop-host-mcp-servers-cjs) (`imports createMcpServers`) · [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`) · [session-view.cjs](#file-desktop-host-session-view-cjs) (`imports createSessionView, registerSessionView`) · [sharing.cjs](#file-desktop-host-sharing-cjs) (`imports createSharing, createExposure`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`imports createWallet`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-shell-cjs"></a>

**[shell.cjs](../desktop/host/shell.cjs)** — Subprocesses that agents launch, each shown in a shell widget on the canvas.

- Exports `MODES`, `DEFAULTS`, `LIMITS`, `MIRROR_ID`, `createPermissions`, `registerShell`
- Handles `shell.decide`, `shell.keep`, `shell.list`, `shell.read`, `shell.resize`, `shell.run`, `shell.show`, `shell.stop`, `shell.view`, `shell.wait`, `shell.write`
- External imports `node:crypto`
- Uses or references [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports documentOf`)
- Referenced by [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (`calls shell.run`) · [command-status.test.cjs](#file-desktop-host-command-status-test-cjs) (`calls shell.decide`, `calls shell.list`, `calls shell.read`, `calls shell.run`, `calls shell.wait`, `imports LIMITS`, `imports createPermissions, registerShell`) · [shell.test.cjs](#file-desktop-host-shell-test-cjs) (`calls shell.decide`, `calls shell.keep`, `calls shell.run`, `imports createPermissions, registerShell, MIRROR_ID`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps shell.list`, `maps shell.read`, `maps shell.run`, `maps shell.show`, `maps shell.stop`, `maps shell.wait`, `maps shell.write`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createPermissions, registerShell`) · [renderer/main.mjs](#file-desktop-renderer-main-mjs) (`calls shell.show`) · [renderer/panels.mjs](#file-desktop-renderer-panels-mjs) (`calls shell.decide`, `calls shell.keep`, `calls shell.resize`, `calls shell.stop`, `calls shell.view`, `calls shell.write`) · [renderer/settings.mjs](#file-desktop-renderer-settings-mjs) (`calls shell.show`) · [test/command-status-check.cjs](#file-desktop-test-command-status-check-cjs) (`calls shell.list`) · [test/connector-check.cjs](#file-desktop-test-connector-check-cjs) (`calls shell.read`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`calls shell.read`, `calls shell.run`)

<a id="file-desktop-host-shell-test-cjs"></a>

**[shell.test.cjs](../desktop/host/shell.test.cjs)** — Exercises 5 named cases. Examples include “an allowed command runs at once in a shell widget, streams output, takes input and reports its exit” and “with ask the command waits for the user in its widget; declining and approving both reach the agent”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:events`
- Uses or references [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [processes.cjs](#file-desktop-host-processes-cjs) (`imports platform`, `imports processes`) · [shell.cjs](#file-desktop-host-shell-cjs) (`calls shell.decide`, `calls shell.keep`, `calls shell.run`, `imports createPermissions, registerShell, MIRROR_ID`) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (`imports dynamic import`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-source-watch-cjs"></a>

**[source-watch.cjs](../desktop/host/source-watch.cjs)** — Subscriptions for the voice helper: it watches a source and Adam hands it what changed as ADAM_SIGNAL developer notes during a call.

- Exports `registerSourceWatch`, `LIMITS`
- Handles `sources.unwatch`, `sources.watch`, `sources.watches`
- Referenced by [access.test.cjs](#file-desktop-host-access-test-cjs) (`calls sources.unwatch`, `calls sources.watch`, `calls sources.watches`, `imports registerSourceWatch`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps sources.unwatch`, `maps sources.watch`, `maps sources.watches`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports registerSourceWatch`)

<a id="file-desktop-host-stdio-client-cjs"></a>

**[stdio-client.cjs](../desktop/host/stdio-client.cjs)** — Connect an MCP stdio client to the running app's private local server: a unix socket on Linux, a named pipe on Windows (platform.cjs ipcEndpoint); net.connect speaks both for a path.

- Exports `attach`, `proofOf`
- External imports `node:fs`, `node:net`, `node:crypto`
- Referenced by [desktop/ahp-client.cjs](#file-desktop-ahp-client-cjs) (`imports attach`) · [local-api.test.cjs](#file-desktop-host-local-api-test-cjs) (`imports proofOf`) · [desktop/mcp-client.cjs](#file-desktop-mcp-client-cjs) (`imports attach`)

<a id="file-desktop-host-style-classes-cjs"></a>

**[style-classes.cjs](../desktop/host/style-classes.cjs)** — The shared CSS classes of the app (renderer/classes.css), read from the stylesheet itself: each "@class name: purpose" comment there is one entry.

- Exports `shared`, `names`, `checkClasses`, `file`, `FRAME_STYLES`
- External imports `node:fs`, `node:path`
- Uses or references [renderer/classes.css](#file-desktop-renderer-classes-css) (widget frame stylesheet) · [renderer/frame.css](#file-desktop-renderer-frame-css) (widget frame stylesheet) · [renderer/tokens.css](#file-desktop-renderer-tokens-css) (widget frame stylesheet)
- Referenced by [widget-actions.test.cjs](#file-desktop-host-widget-actions-test-cjs) (`imports styles`) · [widget-frame.cjs](#file-desktop-host-widget-frame-cjs) (`imports shared`) · [widgets.cjs](#file-desktop-host-widgets-cjs) (`imports checkClasses, shared`) · [renderer/design.test.mjs](#file-desktop-renderer-design-test-mjs) (`imports shared, FRAME_STYLES`)

<a id="file-desktop-host-tables-cjs"></a>

**[tables.cjs](../desktop/host/tables.cjs)** — Tables in the document: a block { kind: 'table', align, runs: [], rows, aligns }.

- Exports `LIMITS`, `splitRow`, `isSeparator`, `tableAt`, `readTable`, `tablePlain`, `tableMarkdown`, `validTable`
- Referenced by [canvas-view.cjs](#file-desktop-host-canvas-view-cjs) (`imports tablePlain`) · [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`imports tableAt, readTable, tablePlain, tableMarkdown`) · [canvas-write.test.cjs](#file-desktop-host-canvas-write-test-cjs) (`imports tableMarkdown, tablePlain`) · [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports validTable`) · [export.cjs](#file-desktop-host-export-cjs) (`imports tableMarkdown`) · [page-reference.cjs](#file-desktop-host-page-reference-cjs) (`imports tablePlain`)

<a id="file-desktop-host-text-colours-cjs"></a>

**[text-colours.cjs](../desktop/host/text-colours.cjs)** — The text colours of the document, read from the design tokens (renderer/tokens.css): every "--hue-<name>" there is one colour a run of text can carry, with "--hue-<name>-print" for the export's white page.

- Exports `palette`, `names`, `known`, `checkColour`, `unknownColour`
- External imports `node:fs`, `node:path`
- Uses or references [renderer/tokens.css](#file-desktop-renderer-tokens-css) (file path, reads colour tokens)
- Referenced by [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`imports checkColour, names`) · [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports checkColour`) · [export.cjs](#file-desktop-host-export-cjs) (`imports palette, known`) · [layout.cjs](#file-desktop-host-layout-cjs) (`imports names`) · [text-colours.test.cjs](#file-desktop-host-text-colours-test-cjs) (`imports palette, names, checkColour`)

<a id="file-desktop-host-text-colours-test-cjs"></a>

**[text-colours.test.cjs](../desktop/host/text-colours.test.cjs)** — Exercises 6 named cases. Examples include “the palette is read from tokens.css and every colour is readable on black and on the white export” and “[text]{color=name} is read into runs, nests with marks and links, and an unknown name is a named error”.

- External imports `node:test`, `node:assert/strict`, `node:sqlite`
- Uses or references [canvas-view.cjs](#file-desktop-host-canvas-view-cjs) (`imports overviewOf`) · [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.search`, `calls canvas.write`, `calls page.read`, `imports registerCanvasWrite, markdownToBlocks, inlineRuns, runsMarkdown`) · [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports Canvas`) · [export.cjs](#file-desktop-host-export-cjs) (`imports build`) · [layout.cjs](#file-desktop-host-layout-cjs) (`calls canvas.edit`, `imports registerLayoutCommands`) · [text-colours.cjs](#file-desktop-host-text-colours-cjs) (`imports palette, names, checkColour`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-themes-cjs"></a>

**[themes.cjs](../desktop/host/themes.cjs)** — Themes: one stylesheet that restyles Adam through its tokens, role classes and states (renderer/DESIGN.md, "Theme contract").

- Exports `BUILT_IN`, `NAME`, `DEFAULT`, `DENSITIES`, `lintTheme`, `createThemes`, `registerThemes`, `checkName`
- Handles `theme.approve`, `theme.decline`, `theme.list`, `theme.read`, `theme.remove`, `theme.save`
- External imports `node:fs`, `node:path`
- Uses or references [renderer/themes/1930s.css](#file-desktop-renderer-themes-1930s-css) (built-in theme lookup) · [renderer/themes/dark.css](#file-desktop-renderer-themes-dark-css) (built-in theme lookup) · [renderer/themes/plain.css](#file-desktop-renderer-themes-plain-css) (built-in theme lookup)
- Referenced by [themes.test.cjs](#file-desktop-host-themes-test-cjs) (`calls theme.approve`, `calls theme.decline`, `calls theme.list`, `calls theme.read`, `calls theme.save`, `imports createThemes, lintTheme, BUILT_IN`, `imports registerThemes`) · [workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`imports NAME, DEFAULT, DENSITIES`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports DEFAULT`, `imports createThemes`, `imports registerThemes`) · [renderer/design.test.mjs](#file-desktop-renderer-design-test-mjs) (`imports dynamic import`) · [renderer/settings.mjs](#file-desktop-renderer-settings-mjs) (`calls theme.approve`, `calls theme.decline`, `calls theme.list`, `calls theme.read`) · [renderer/theme.mjs](#file-desktop-renderer-theme-mjs) (`calls theme.read`) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-host-themes-test-cjs"></a>

**[themes.test.cjs](../desktop/host/themes.test.cjs)** — Exercises 7 named cases. Examples include “the built-in themes are the files in renderer/themes, the default first, and each keeps to the contract” and “a theme may style roles, states and tokens, never a surface class, an id or anything fetched”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports folderFiles`) · [themes.cjs](#file-desktop-host-themes-cjs) (`calls theme.approve`, `calls theme.decline`, `calls theme.list`, `calls theme.read`, `calls theme.save`, `imports createThemes, lintTheme, BUILT_IN`, `imports registerThemes`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`imports VOICE_COMMANDS`) · [widget-frame.cjs](#file-desktop-host-widget-frame-cjs) (`imports frameDocument`) · [workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`imports createWorkspaceConfig`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports publicTools`, `imports workerTools`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-triggers-cjs"></a>

**[triggers.cjs](../desktop/host/triggers.cjs)** — Watches approved connections and starts agent turns when matching source events arrive.

- Exports `createTriggers`, `registerTriggers`, `matches`, `eventId`, `LIMITS`
- Handles `trigger.enable`, `trigger.inbox`, `trigger.list`, `trigger.remove`, `trigger.save`
- External imports `node:crypto`
- Uses or references [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports documentOf`)
- Referenced by [triggers.test.cjs](#file-desktop-host-triggers-test-cjs) (`imports createTriggers`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps trigger.list`, `maps trigger.save`) · [wake-listener.test.cjs](#file-desktop-host-wake-listener-test-cjs) (`imports createTriggers`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createTriggers, registerTriggers`) · [renderer/settings.mjs](#file-desktop-renderer-settings-mjs) (`calls trigger.enable`, `calls trigger.list`, `calls trigger.remove`, `calls trigger.save`)

<a id="file-desktop-host-triggers-test-cjs"></a>

**[triggers.test.cjs](../desktop/host/triggers.test.cjs)** — Exercises 3 named cases. Examples include “a trigger is off until the user enables it, watches only approved connectors, and wakes the assistant with source, time and context” and “with a turn running the signal is delivered to it; what it never read gets its own turn”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:timers/promises`
- Uses or references [triggers.cjs](#file-desktop-host-triggers-cjs) (`imports createTriggers`) · [sources/index.js](#file-desktop-sources-index-js) (`imports LiveSources`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-voice-actions-cjs"></a>

**[voice-actions.cjs](../desktop/host/voice-actions.cjs)** — Client-managed voice handoffs can carry natural-language requests as well as structured dynamic-tool calls.

- Exports `voiceHandoff`
- Uses or references [workspace.cjs](#file-desktop-host-workspace-cjs) (`calls agent.status`, `calls canvas.read`, `calls changes.search`, `calls ui.effect`, `calls workspace.processes`)
- Referenced by [voice-actions.test.cjs](#file-desktop-host-voice-actions-test-cjs) (`imports voiceHandoff`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports voiceHandoff`)

<a id="file-desktop-host-voice-actions-test-cjs"></a>

**[voice-actions.test.cjs](../desktop/host/voice-actions.test.cjs)** — Exercises 2 named cases. Examples include “voice resolves an explicit target on the current page and delegates written work once” and “command dispatch checks grants and nested target types before calling a handler”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [voice-actions.cjs](#file-desktop-host-voice-actions-cjs) (`imports voiceHandoff`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-voice-backend-test-cjs"></a>

**[voice-backend.test.cjs](../desktop/host/voice-backend.test.cjs)** — Exercises 16 named cases. Examples include “the helper gets the role instructions and its reply to a handoff is spoken by the voice” and “with the thinking route on another provider the helper follows the call: each thing said is a turn of it, and only what it hands over is spoken”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:events`, `node:timers/promises`
- Uses or references [voice/call-session.cjs](#file-desktop-voice-call-session-cjs) (`imports localHost`) · [voice/codex-backend.cjs](#file-desktop-voice-codex-backend-cjs) (`imports createCodexBackend`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-voice-intent-test-cjs"></a>

**[voice-intent.test.cjs](../desktop/host/voice-intent.test.cjs)** — Exercises 4 named cases. Examples include “authorizes a concrete spoken deliverable and explicit delegation” and “keeps ordinary questions, indirect requests, examples, and unbound references conversational”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [voice/intent.cjs](#file-desktop-voice-intent-cjs) (`imports classify`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-voice-memory-cjs"></a>

**[voice-memory.cjs](../desktop/host/voice-memory.cjs)** — What the voice assistant remembers in a workspace, kept in the workspace's own database so it outlasts a call and a restart.

- Exports `createVoiceMemory`, `registerVoiceMemory`, `LIMITS`
- Handles `memory.clear`, `memory.forget`, `memory.recall`, `memory.remember`, `memory.summary`, `memory.tools`
- External imports `node:crypto`
- Referenced by [dev/measure-startup-cache.cjs](#file-desktop-dev-measure-startup-cache-cjs) (`imports createVoiceMemory`) · [voice-memory.test.cjs](#file-desktop-host-voice-memory-test-cjs) (`imports createVoiceMemory`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps memory.forget`, `maps memory.recall`, `maps memory.remember`, `maps memory.tools`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createVoiceMemory, registerVoiceMemory`) · [renderer/settings.mjs](#file-desktop-renderer-settings-mjs) (`calls memory.clear`, `calls memory.forget`, `calls memory.summary`)

<a id="file-desktop-host-voice-memory-test-cjs"></a>

**[voice-memory.test.cjs](../desktop/host/voice-memory.test.cjs)** — Exercises 6 named cases. Examples include “conversation and notes outlast a restart and brief the helper at the next call” and “notes can be replaced, forgotten and searched; the user can clear it all”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:sqlite`
- Uses or references [voice-memory.cjs](#file-desktop-host-voice-memory-cjs) (`imports createVoiceMemory`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-voice-results-cjs"></a>

**[voice-results.cjs](../desktop/host/voice-results.cjs)** — Results of work the voice assistant dispatched.

- Exports `createVoiceResults`
- Referenced by [voice-results.test.cjs](#file-desktop-host-voice-results-test-cjs) (`imports createVoiceResults`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createVoiceResults`)

<a id="file-desktop-host-voice-results-test-cjs"></a>

**[voice-results.test.cjs](../desktop/host/voice-results.test.cjs)** — Exercises 3 named cases. Examples include “every dispatch ends in one report: spoken, noted, or kept for the next call” and “a command that takes too long is cancelled, answered by name, and its real outcome can be checked”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [voice-results.cjs](#file-desktop-host-voice-results-cjs) (`imports createVoiceResults`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-voice-routing-test-cjs"></a>

**[voice-routing.test.cjs](../desktop/host/voice-routing.test.cjs)** — Exercises 7 named cases. Examples include “provider notices and assistant transcripts cannot authorize work; duplicate human delivery authorizes once” and “a new turn pauses pending admission; cancellation and late previous final leave no stale work”.

- External imports `node:test`, `node:assert/strict`, `node:timers/promises`
- Uses or references [voice/routing.cjs](#file-desktop-voice-routing-cjs) (`imports VoiceRouting`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-voice-session-test-cjs"></a>

**[voice-session.test.cjs](../desktop/host/voice-session.test.cjs)** — Exercises 9 named cases. Examples include “Adam opens the session itself: the offer goes to the endpoint with the session it wrote, and the key stays in the host” and “the speaking model calls the workspace tools itself: each call is answered once, with the result or the reason”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [voice/pipeline-backend.cjs](#file-desktop-voice-pipeline-backend-cjs) (`imports createPipelineBackend`) · [voice/realtime-backend.cjs](#file-desktop-voice-realtime-backend-cjs) (`imports createRealtimeBackend, ASK`) · [voice/session.cjs](#file-desktop-voice-session-cjs) (`imports createVoiceBackend`) · [voice/settings.cjs](#file-desktop-voice-settings-cjs) (`imports preferences, REALTIME`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-voice-startup-test-cjs"></a>

**[voice-startup.test.cjs](../desktop/host/voice-startup.test.cjs)** — Exercises 3 named cases. Examples include “the stable prefix depends on settings and tools only, in a fixed order” and “a start continues the helper thread only when it continues the same task”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [cache-metrics.cjs](#file-desktop-host-cache-metrics-cjs) (`imports createCacheMetrics`) · [voice/startup.cjs](#file-desktop-voice-startup-cjs) (`imports helperPrefix, fingerprint, startupNote, helperStart, CONTINUE`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-voice-tools-cjs"></a>

**[voice-tools.cjs](../desktop/host/voice-tools.cjs)** — Maps voice-facing tool names to workspace operations and defines the tools exposed to voice sessions.

- Exports `VOICE_COMMANDS`
- Uses or references [access.cjs](#file-desktop-host-access-cjs) (`maps access.report`) · [api.cjs](#file-desktop-host-api-cjs) (`maps api.list`, `maps api.observed`, `maps api.saveContract`, `maps api.workflows`, `maps program.run`, `maps program.save`) · [books-commands.cjs](#file-desktop-host-books-commands-cjs) (`maps chapter.create`, `maps chapter.list`, `maps chapter.move`, `maps chapter.open`, `maps page.move`) · [browser-recordings.cjs](#file-desktop-host-browser-recordings-cjs) (`maps browser.record`, `maps browser.recording`, `maps browser.recordings`, `maps browser.stopRecording`) · [canvas-view.cjs](#file-desktop-host-canvas-view-cjs) (`maps canvas.overview`, `maps canvas.selection`) · [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`maps canvas.erase`, `maps canvas.goto`, `maps canvas.move`, `maps canvas.search`, `maps canvas.write`, `maps page.list`, `maps page.new`, `maps page.read`, `maps page.show`, `maps panel.close`, `maps panel.open`) · [connections.cjs](#file-desktop-host-connections-cjs) (`maps connections.connect`, `maps connections.disconnect`, `maps connections.list`, `maps connections.reconnect`) · [context-links.cjs](#file-desktop-host-context-links-cjs) (`maps context.add`, `maps context.list`, `maps context.remove`) · [export.cjs](#file-desktop-host-export-cjs) (`maps document.export`) · [guide.cjs](#file-desktop-host-guide-cjs) (`maps guide.list`, `maps guide.read`) · [mcp-servers.cjs](#file-desktop-host-mcp-servers-cjs) (`maps mcp.call`, `maps mcp.tools`) · [results.cjs](#file-desktop-host-results-cjs) (`maps result.read`, `maps result.search`) · [session-view.cjs](#file-desktop-host-session-view-cjs) (`maps agent.follow`, `maps agent.sessions`) · [shell.cjs](#file-desktop-host-shell-cjs) (`maps shell.list`, `maps shell.read`, `maps shell.run`, `maps shell.show`, `maps shell.stop`, `maps shell.wait`, `maps shell.write`) · [source-watch.cjs](#file-desktop-host-source-watch-cjs) (`maps sources.unwatch`, `maps sources.watch`, `maps sources.watches`) · [triggers.cjs](#file-desktop-host-triggers-cjs) (`maps trigger.list`, `maps trigger.save`) · [voice-memory.cjs](#file-desktop-host-voice-memory-cjs) (`maps memory.forget`, `maps memory.recall`, `maps memory.remember`, `maps memory.tools`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`maps wallet.names`) · [widget-libraries.cjs](#file-desktop-host-widget-libraries-cjs) (`maps library.list`, `maps library.request`) · [widgets.cjs](#file-desktop-host-widgets-cjs) (`maps widget.actions`, `maps widget.classes`, `maps widget.close`, `maps widget.create`, `maps widget.define`, `maps widget.list`, `maps widget.read`, `maps widget.replace`, `maps widget.set`) · [workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`maps workspace.config`, `maps workspace.configure`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`maps agent.diagnose`, `maps agent.logs`, `maps agent.show`, `maps agent.status`, `maps browser.console`, `maps browser.har`, `maps browser.network`, `maps browser.page`, `maps browser.request`, `maps browser.sessions`, `maps browser.signIn`, `maps changes.search`, `maps content.read`, `maps operation.status`, `maps read.block`, `maps read.page`, `maps sources.list`, `maps sources.snapshot`, `maps ui.effect`, `maps voice.dispatch`, `maps voice.dispatches`, `maps workspace.processes`)
- Referenced by [books-host.test.cjs](#file-desktop-host-books-host-test-cjs) (`imports VOICE_COMMANDS`) · [themes.test.cjs](#file-desktop-host-themes-test-cjs) (`imports VOICE_COMMANDS`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports VOICE_COMMANDS`)

<a id="file-desktop-host-wake-listener-cjs"></a>

**[wake-listener.cjs](../desktop/host/wake-listener.cjs)** — Watches source signals flagged for wake-up and delivers them to the agent wake handler.

- Exports `createWakeListener`, `sessionListener`, `LIMITS`
- Referenced by [wake-listener.test.cjs](#file-desktop-host-wake-listener-test-cjs) (`imports createWakeListener, sessionListener`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports wakeLib`)

<a id="file-desktop-host-wake-listener-test-cjs"></a>

**[wake-listener.test.cjs](../desktop/host/wake-listener.test.cjs)** — Exercises 3 named cases. Examples include “a flagged signal wakes the orchestrator through its listener; an unflagged one, or one it does not listen for, wakes nobody” and “a burst about one session is one waking, and a call in progress is not woken for sessions”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:timers/promises`
- Uses or references [triggers.cjs](#file-desktop-host-triggers-cjs) (`imports createTriggers`) · [wake-listener.cjs](#file-desktop-host-wake-listener-cjs) (`imports createWakeListener, sessionListener`) · [sources/index.js](#file-desktop-sources-index-js) (`imports LiveSources`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-wallet-cjs"></a>

**[wallet.cjs](../desktop/host/wallet.cjs)** — The Secrets Wallet: named credentials (API keys, tokens, logins) kept in one place.

- Exports `KINDS`, `PLAIN`, `createWallet`, `registerWallet`, `browserUse`, `loginName`
- Handles `wallet.list`, `wallet.names`, `wallet.options`, `wallet.remove`, `wallet.save`, `wallet.setOptions`
- External imports `node:crypto`
- Uses or references [browser-devtools.cjs](#file-desktop-host-browser-devtools-cjs) (`imports redactKnown`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports documentOf`)
- Referenced by [api.test.cjs](#file-desktop-host-api-test-cjs) (`imports createWallet`) · [book-import.test.cjs](#file-desktop-host-book-import-test-cjs) (`imports createWallet, PLAIN`) · [books-host.cjs](#file-desktop-host-books-host-cjs) (`imports PLAIN`) · [books-host.test.cjs](#file-desktop-host-books-host-test-cjs) (`calls wallet.names`, `calls wallet.save`) · [browser-recordings.test.cjs](#file-desktop-host-browser-recordings-test-cjs) (`imports createWallet`) · [browser-signin.test.cjs](#file-desktop-host-browser-signin-test-cjs) (`imports createWallet, browserUse`) · [browser.cjs](#file-desktop-host-browser-cjs) (`imports browserUse`) · [mcp-servers.test.cjs](#file-desktop-host-mcp-servers-test-cjs) (`imports createWallet`) · [sharing.test.cjs](#file-desktop-host-sharing-test-cjs) (`imports createWallet`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps wallet.names`) · [wallet.test.cjs](#file-desktop-host-wallet-test-cjs) (`imports createWallet, browserUse`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createWallet, registerWallet`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports PLAIN`) · [renderer/settings.mjs](#file-desktop-renderer-settings-mjs) (`calls wallet.list`, `calls wallet.options`, `calls wallet.remove`, `calls wallet.save`, `calls wallet.setOptions`) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (`calls wallet.list`, `calls wallet.options`, `calls wallet.setOptions`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`calls wallet.names`, `calls wallet.save`) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (`calls wallet.list`)

<a id="file-desktop-host-wallet-test-cjs"></a>

**[wallet.test.cjs](../desktop/host/wallet.test.cjs)** — Exercises 2 named cases. Examples include “a secret is stored encrypted, never listed, and handed out only for an allowed use” and “credentials are replaced and removed in one place, and bad input is refused”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [platform.cjs](#file-desktop-host-platform-cjs) (`imports current`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`imports createWallet, browserUse`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-widget-actions-cjs"></a>

**[widget-actions.cjs](../desktop/host/widget-actions.cjs)** — Behaviour for widgets: methods and event bindings.

- Exports `EVENTS`, `LIMITS`, `checkOn`, `checkMethods`, `checkBinding`, `runBinding`, `fill`
- Referenced by [api.cjs](#file-desktop-host-api-cjs) (`imports fill`) · [widget-actions.test.cjs](#file-desktop-host-widget-actions-test-cjs) (`imports fill`) · [widgets.cjs](#file-desktop-host-widgets-cjs) (`imports checkOn, checkMethods, runBinding, EVENTS`)

<a id="file-desktop-host-widget-actions-test-cjs"></a>

**[widget-actions.test.cjs](../desktop/host/widget-actions.test.cjs)** — Exercises 6 named cases. Examples include “an index widget opens pages and jumps to headings by itself, through bound methods and built-in actions” and “a failing step names the method, the step and the action; bad bindings are refused when the widget is made”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.write`, `calls page.new`, `imports registerCanvasWrite`) · [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports Canvas`) · [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [layout.cjs](#file-desktop-host-layout-cjs) (`imports validatePanel`) · [style-classes.cjs](#file-desktop-host-style-classes-cjs) (`imports styles`) · [widget-actions.cjs](#file-desktop-host-widget-actions-cjs) (`imports fill`) · [widget-frame.cjs](#file-desktop-host-widget-frame-cjs) (`imports serve, frameDocument, CSP`) · [widgets.cjs](#file-desktop-host-widgets-cjs) (`calls widget.actions`, `calls widget.call`, `calls widget.classes`, `calls widget.create`, `calls widget.define`, `calls widget.invoke`, `calls widget.read`, `imports registerWidgetCommands`) · [sources/index.js](#file-desktop-sources-index-js) (`imports LiveSources`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-widget-frame-cjs"></a>

**[widget-frame.cjs](../desktop/host/widget-frame.cjs)** — The document a scripted widget element runs in.

- Exports `CSP`, `LIBRARY_BASE`, `frameDocument`, `serve`, `styleText`, `themeClasses`, `SCHEME`
- Uses or references [style-classes.cjs](#file-desktop-host-style-classes-cjs) (`imports shared`) · [widgets.cjs](#file-desktop-host-widgets-cjs) (`calls widget.set`)
- Referenced by [themes.test.cjs](#file-desktop-host-themes-test-cjs) (`imports frameDocument`) · [widget-actions.test.cjs](#file-desktop-host-widget-actions-test-cjs) (`imports serve, frameDocument, CSP`) · [widget-libraries.test.cjs](#file-desktop-host-widget-libraries-test-cjs) (`imports serve`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports widgetFrame`) · [renderer/design.test.mjs](#file-desktop-renderer-design-test-mjs) (`imports frameDocument`) · [renderer/theme.test.mjs](#file-desktop-renderer-theme-test-mjs) (file reference)

<a id="file-desktop-host-widget-libraries-cjs"></a>

**[widget-libraries.cjs](../desktop/host/widget-libraries.cjs)** — Libraries scripted widgets may load: code the user chose to trust, fetched once by the host from a URL or a local file, kept with its integrity hash in the book (its kept files) and served to widget frames from the adam-widget: protocol.

- Exports `createLibraries`, `registerLibraries`, `parse`, `integrityOf`, `LIMITS`
- Handles `library.approve`, `library.decline`, `library.install`, `library.list`, `library.remove`, `library.request`
- External imports `node:fs`, `node:path`, `node:crypto`, `node:url`
- Uses or references [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports documentOf, folderFiles`)
- Referenced by [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps library.list`, `maps library.request`) · [widget-libraries.test.cjs](#file-desktop-host-widget-libraries-test-cjs) (`calls library.approve`, `calls library.decline`, `calls library.remove`, `calls library.request`, `imports createLibraries, registerLibraries, integrityOf`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createLibraries`, `imports registerLibraries`) · [renderer/libraries-pane.mjs](#file-desktop-renderer-libraries-pane-mjs) (`calls library.approve`, `calls library.decline`, `calls library.install`, `calls library.list`, `calls library.remove`) · [test/libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (`calls library.approve`, `calls library.install`, `calls library.list`, `calls library.remove`)

<a id="file-desktop-host-widget-libraries-test-cjs"></a>

**[widget-libraries.test.cjs](../desktop/host/widget-libraries.test.cjs)** — Exercises 7 named cases. Examples include “two real libraries of different shapes are vendored, kept with their hashes and outlast a restart” and “a URL is fetched once and checked against the integrity it was given”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:events`, `node:http`
- Uses or references [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [widget-frame.cjs](#file-desktop-host-widget-frame-cjs) (`imports serve`) · [widget-libraries.cjs](#file-desktop-host-widget-libraries-cjs) (`calls library.approve`, `calls library.decline`, `calls library.remove`, `calls library.request`, `imports createLibraries, registerLibraries, integrityOf`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-widget-rows-cjs"></a>

**[widget-rows.cjs](../desktop/host/widget-rows.cjs)** — A widget's live state (its values, rows, text and the user's responses) is served from the workspace's live store, where widget.set writes it and the renderer subscribes to it.

- Exports `keepWidgetRows`
- External imports `node:crypto`
- Referenced by [widget-rows.test.cjs](#file-desktop-host-widget-rows-test-cjs) (`imports keepWidgetRows`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports keepWidgetRows`)

<a id="file-desktop-host-widget-rows-test-cjs"></a>

**[widget-rows.test.cjs](../desktop/host/widget-rows.test.cjs)** — Exercises 1 named cases. Examples include “a widget is a row: its definition, placement, settings and state are kept and restored”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [books-commands.cjs](#file-desktop-host-books-commands-cjs) (`calls chapter.create`, `calls chapter.open`, `imports registerBookCommands`) · [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports Canvas`) · [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [layout.cjs](#file-desktop-host-layout-cjs) (`imports validatePanel`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`) · [widget-rows.cjs](#file-desktop-host-widget-rows-cjs) (`imports keepWidgetRows`) · [widgets.cjs](#file-desktop-host-widgets-cjs) (`calls widget.create`, `calls widget.set`, `imports registerWidgetCommands`) · [sources/index.js](#file-desktop-sources-index-js) (`imports LiveSources`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-widgets-create-test-cjs"></a>

**[widgets-create.test.cjs](../desktop/host/widgets-create.test.cjs)** — Exercises 7 named cases. Examples include “a successful create reports the panel id, and the widget and its live state exist exactly once” and “an invalid spec leaves the canvas and the live state untouched”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports Canvas`) · [layout.cjs](#file-desktop-host-layout-cjs) (`imports validatePanel`) · [widgets.cjs](#file-desktop-host-widgets-cjs) (`calls widget.close`, `calls widget.create`, `calls widget.read`, `calls widget.replace`, `imports registerWidgetCommands, normalizeSpec`) · [sources/index.js](#file-desktop-sources-index-js) (`imports LiveSources`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-widgets-cjs"></a>

**[widgets.cjs](../desktop/host/widgets.cjs)** — Validates widget specifications and registers commands for widget types, live values and events.

- Exports `normalizeSpec`, `validateWidget`, `cleanValues`, `cleanPatch`, `describeResponse`, `registerWidgetCommands`, `ELEMENT_KINDS`, `SOURCE_ID`, `RESPONDED`
- Handles `widget.actions`, `widget.await`, `widget.call`, `widget.classes`, `widget.close`, `widget.create`, `widget.define`, `widget.invoke`, `widget.list`, `widget.read`, `widget.replace`, `widget.respond`, `widget.set`
- External imports `node:crypto`
- Uses or references [style-classes.cjs](#file-desktop-host-style-classes-cjs) (`imports checkClasses, shared`) · [widget-actions.cjs](#file-desktop-host-widget-actions-cjs) (`imports checkOn, checkMethods, runBinding, EVENTS`)
- Referenced by [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (`calls widget.close`, `calls widget.create`, `calls widget.set`) · [layout.cjs](#file-desktop-host-layout-cjs) (`imports validateWidget`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps widget.actions`, `maps widget.classes`, `maps widget.close`, `maps widget.create`, `maps widget.define`, `maps widget.list`, `maps widget.read`, `maps widget.replace`, `maps widget.set`) · [widget-actions.test.cjs](#file-desktop-host-widget-actions-test-cjs) (`calls widget.actions`, `calls widget.call`, `calls widget.classes`, `calls widget.create`, `calls widget.define`, `calls widget.invoke`, `calls widget.read`, `imports registerWidgetCommands`) · [widget-frame.cjs](#file-desktop-host-widget-frame-cjs) (`calls widget.set`) · [widget-rows.test.cjs](#file-desktop-host-widget-rows-test-cjs) (`calls widget.create`, `calls widget.set`, `imports registerWidgetCommands`) · [widgets-create.test.cjs](#file-desktop-host-widgets-create-test-cjs) (`calls widget.close`, `calls widget.create`, `calls widget.read`, `calls widget.replace`, `imports registerWidgetCommands, normalizeSpec`) · [widgets.test.cjs](#file-desktop-host-widgets-test-cjs) (`calls widget.await`, `calls widget.close`, `calls widget.create`, `calls widget.list`, `calls widget.read`, `calls widget.replace`, `calls widget.respond`, `calls widget.set`, `imports validateWidget, cleanValues, cleanPatch, describeResponse, registerWidgetCommands, RESPONDED`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports registerWidgetCommands`) · [renderer/main.mjs](#file-desktop-renderer-main-mjs) (`calls widget.call`, `calls widget.invoke`, `calls widget.respond`) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (`calls widget.close`, `calls widget.create`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`calls widget.close`, `calls widget.create`, `calls widget.list`) · [test/libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (`calls widget.close`) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (`calls widget.create`, `calls widget.list`) · [test/shots-check.cjs](#file-desktop-test-shots-check-cjs) (`calls widget.close`, `calls widget.create`) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (`calls widget.create`)

<a id="file-desktop-host-widgets-test-cjs"></a>

**[widgets.test.cjs](../desktop/host/widgets.test.cjs)** — Exercises 12 named cases. Examples include “validateWidget accepts a full spec and rejects bad ones” and “cleanValues keeps only values the spec can hold”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [widgets.cjs](#file-desktop-host-widgets-cjs) (`calls widget.await`, `calls widget.close`, `calls widget.create`, `calls widget.list`, `calls widget.read`, `calls widget.replace`, `calls widget.respond`, `calls widget.set`, `imports validateWidget, cleanValues, cleanPatch, describeResponse, registerWidgetCommands, RESPONDED`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-workspace-config-cjs"></a>

**[workspace-config.cjs](../desktop/host/workspace-config.cjs)** — How the workspace looks: column count, typefaces, sizes and text formatting.

- Exports `DEFAULTS`, `DEFAULT_KEYS`, `FONTS`, `SCROLL_ADJUSTS`, `DENSITIES`, `KEY_ACTIONS`, `LAYOUT_KEYS`, `VOICE_INPUTS`, `GLOBAL_TALKS`, `MAX_BINDINGS`, `sanitize`, `merge`, `createWorkspaceConfig`, `registerWorkspaceConfig`
- Handles `workspace.config`, `workspace.configure`
- External imports `node:path`
- Uses or references [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports documentOf`) · [themes.cjs](#file-desktop-host-themes-cjs) (`imports NAME, DEFAULT, DENSITIES`)
- Referenced by [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (`calls workspace.config`, `calls workspace.configure`) · [panel-layout.test.cjs](#file-desktop-host-panel-layout-test-cjs) (`imports createWorkspaceConfig, DEFAULTS`) · [themes.test.cjs](#file-desktop-host-themes-test-cjs) (`imports createWorkspaceConfig`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps workspace.config`, `maps workspace.configure`) · [workspace-config.test.cjs](#file-desktop-host-workspace-config-test-cjs) (`calls workspace.config`, `calls workspace.configure`, `imports DEFAULTS, DEFAULT_KEYS, createWorkspaceConfig, registerWorkspaceConfig`) · [workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createWorkspaceConfig, registerWorkspaceConfig`) · [renderer/keys.test.mjs](#file-desktop-renderer-keys-test-mjs) (file reference) · [renderer/main.mjs](#file-desktop-renderer-main-mjs) (`calls workspace.config`, `calls workspace.configure`) · [renderer/settings.mjs](#file-desktop-renderer-settings-mjs) (`calls workspace.config`, `calls workspace.configure`) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (`calls workspace.config`, `calls workspace.configure`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`calls workspace.config`, `calls workspace.configure`) · [test/keys-check.cjs](#file-desktop-test-keys-check-cjs) (`calls workspace.config`, `calls workspace.configure`) · [test/layout-check.cjs](#file-desktop-test-layout-check-cjs) (`calls workspace.config`, `calls workspace.configure`) · [test/libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (`calls workspace.config`, `calls workspace.configure`) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (`calls workspace.config`, `calls workspace.configure`) · [test/shots-check.cjs](#file-desktop-test-shots-check-cjs) (`calls workspace.config`, `calls workspace.configure`) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-host-workspace-config-test-cjs"></a>

**[workspace-config.test.cjs](../desktop/host/workspace-config.test.cjs)** — Exercises 6 named cases. Examples include “a change is validated, stored, announced and survives a restart” and “a damaged file falls back to defaults key by key”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`
- Uses or references [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`calls workspace.config`, `calls workspace.configure`, `imports DEFAULTS, DEFAULT_KEYS, createWorkspaceConfig, registerWorkspaceConfig`) · [renderer/keys.mjs](#file-desktop-renderer-keys-mjs) (`imports dynamic import`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-host-workspace-cjs"></a>

**[workspace.cjs](../desktop/host/workspace.cjs)** — Assembles services for an open book. Registers workspace commands, routes callers to handlers and closes owned resources.

- Exports `createWorkspace`, `workerTools`, `publicTools`
- Handles `agent.cancelHandoff`, `agent.cancelTurn`, `agent.confirmTool`, `agent.diagnose`, `agent.dispatch`, `agent.logs`, `agent.show`, `agent.status`, `browser.bounds`, `browser.close`, `browser.console`, `browser.credentials`, `browser.devtools`, `browser.har`, `browser.inspect`, `browser.inspectElement`, `browser.list`, `browser.navigate`, `browser.network`, `browser.open`, `browser.page`, `browser.request`, `browser.sessions`, `browser.signIn`, `call.tell`, `canvas.geometry`, `canvas.measure`, `canvas.read`, `canvas.save`, `changes.search`, `content.read`, `dev.rehearse`, `models.list`, `models.login`, `models.read`, `models.save`, `models.status`, `models.test`, `operation.status`, `permissions.read`, `permissions.set`, `read.block`, `read.page`, `schedule.add`, `schedule.list`, `schedule.remove`, `sessions.host.add`, `sessions.host.remove`, `sessions.host.wake`, `sessions.hosts`, `signals.search`, `sources.action`, `sources.list`, `sources.snapshot`, `terminal.open`, `terminal.read`, `terminal.resize`, `terminal.stop`, `terminal.write`, `ui.ack`, `ui.effect`, `voice.dispatch`, `voice.dispatches`, `voice.status`, `workspace.processes`
- External imports `node:crypto`, `node:async_hooks`, `node:path`
- Uses or references [desktop/adam-call.cjs](#file-desktop-adam-call-cjs) (file path) · [access.cjs](#file-desktop-host-access-cjs) (`imports createAccess, registerAccess`) · [agents.cjs](#file-desktop-host-agents-cjs) (`imports ManagedAgents`) · [ahp-follow.cjs](#file-desktop-host-ahp-follow-cjs) (`imports createFollowedHosts`) · [api.cjs](#file-desktop-host-api-cjs) (`imports createApis, registerApis`) · [book-sources.cjs](#file-desktop-host-book-sources-cjs) (`imports createBookSources, registerBookSources`) · [books-commands.cjs](#file-desktop-host-books-commands-cjs) (`imports registerBookCommands`) · [browser-recordings.cjs](#file-desktop-host-browser-recordings-cjs) (`imports registerRecordings`) · [cache-metrics.cjs](#file-desktop-host-cache-metrics-cjs) (`imports createCacheMetrics`, `imports registerCacheMetrics`) · [cancel.cjs](#file-desktop-host-cancel-cjs) (`imports cancel`) · [canvas-diff.cjs](#file-desktop-host-canvas-diff-cjs) (`imports canvasDiff, authorOf`) · [canvas-view.cjs](#file-desktop-host-canvas-view-cjs) (`imports registerCanvasView`) · [canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls page.read`, `calls panel.close`, `calls panel.open`, `imports registerCanvasWrite`) · [canvas.cjs](#file-desktop-host-canvas-cjs) (`imports Canvas`) · [command-notes.cjs](#file-desktop-host-command-notes-cjs) (`imports createCommandNotes`) · [commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands, originator`) · [connections.cjs](#file-desktop-host-connections-cjs) (`imports createConnections, registerConnections`) · [context-links.cjs](#file-desktop-host-context-links-cjs) (`imports createContextLinks, registerContextLinks`) · [coordinate.cjs](#file-desktop-host-coordinate-cjs) (`imports coordinate`) · [export.cjs](#file-desktop-host-export-cjs) (`imports registerExport`) · [guide.cjs](#file-desktop-host-guide-cjs) (`imports registerGuide`) · [layout.cjs](#file-desktop-host-layout-cjs) (`calls canvas.placePanel`, `imports registerLayoutCommands`, `imports validatePanel`) · [librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports documents, files, within`) · [local-api.cjs](#file-desktop-host-local-api-cjs) (`imports LocalAPI`) · [mcp-servers.cjs](#file-desktop-host-mcp-servers-cjs) (`imports createMcpServers, registerMcpServers`) · [models.cjs](#file-desktop-host-models-cjs) (`imports createModels`) · [page-reference.cjs](#file-desktop-host-page-reference-cjs) (`imports pageReference`) · [panel-layout.cjs](#file-desktop-host-panel-layout-cjs) (`imports registerPanelLayout`, `imports suggestedPlacement`) · [results.cjs](#file-desktop-host-results-cjs) (`imports createResults`, `imports registerResults`) · [session-notes.cjs](#file-desktop-host-session-notes-cjs) (`imports createSessionNotes`) · [session-view.cjs](#file-desktop-host-session-view-cjs) (`imports createSessionView`, `imports registerSessionView`) · [sharing.cjs](#file-desktop-host-sharing-cjs) (`imports sharingLib`) · [shell.cjs](#file-desktop-host-shell-cjs) (`imports createPermissions, registerShell`) · [source-watch.cjs](#file-desktop-host-source-watch-cjs) (`imports registerSourceWatch`) · [themes.cjs](#file-desktop-host-themes-cjs) (`imports DEFAULT`, `imports createThemes`, `imports registerThemes`) · [triggers.cjs](#file-desktop-host-triggers-cjs) (`imports createTriggers, registerTriggers`) · [voice-actions.cjs](#file-desktop-host-voice-actions-cjs) (`imports voiceHandoff`) · [voice-memory.cjs](#file-desktop-host-voice-memory-cjs) (`imports createVoiceMemory, registerVoiceMemory`) · [voice-results.cjs](#file-desktop-host-voice-results-cjs) (`imports createVoiceResults`) · [wake-listener.cjs](#file-desktop-host-wake-listener-cjs) (`imports wakeLib`) · [wallet.cjs](#file-desktop-host-wallet-cjs) (`imports createWallet, registerWallet`) · [widget-libraries.cjs](#file-desktop-host-widget-libraries-cjs) (`imports createLibraries`, `imports registerLibraries`) · [widget-rows.cjs](#file-desktop-host-widget-rows-cjs) (`imports keepWidgetRows`) · [widgets.cjs](#file-desktop-host-widgets-cjs) (`imports registerWidgetCommands`) · [workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`imports createWorkspaceConfig, registerWorkspaceConfig`) · [desktop/mcp-client.cjs](#file-desktop-mcp-client-cjs) (file path) · [renderer/panel-anchor.mjs](#file-desktop-renderer-panel-anchor-mjs) (`imports anchorPlacement`) · [sources/index.js](#file-desktop-sources-index-js) (`imports LiveSources, installWorkspaceSources`) · [sources/managed-projector.js](#file-desktop-sources-managed-projector-js) (`imports createManagedProjector`) · [sources/schedules.js](#file-desktop-sources-schedules-js) (`imports Scheduler`) · [sources/session-events.js](#file-desktop-sources-session-events-js) (`imports commandSignal`)
- Referenced by [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (`calls canvas.read`) · [books-host.test.cjs](#file-desktop-host-books-host-test-cjs) (`calls canvas.measure`, `calls canvas.read`, `calls canvas.save`, `calls changes.search`, `calls read.page`, `imports createWorkspace`, `imports workerTools`) · [canvas-updated.test.cjs](#file-desktop-host-canvas-updated-test-cjs) (`calls canvas.read`, `calls canvas.save`, `calls dev.rehearse`, `calls sessions.hosts`, `calls ui.effect`, `calls voice.status`, `imports createWorkspace`) · [command-status.test.cjs](#file-desktop-host-command-status-test-cjs) (`calls permissions.set`, `imports createWorkspace`) · [helper-sessions.test.cjs](#file-desktop-host-helper-sessions-test-cjs) (`imports createWorkspace`) · [library.test.cjs](#file-desktop-host-library-test-cjs) (`calls canvas.read`) · [provider-sessions.test.cjs](#file-desktop-host-provider-sessions-test-cjs) (`imports createWorkspace`) · [sharing.cjs](#file-desktop-host-sharing-cjs) (`calls sources.snapshot`) · [themes.test.cjs](#file-desktop-host-themes-test-cjs) (`imports publicTools`, `imports workerTools`) · [voice-actions.cjs](#file-desktop-host-voice-actions-cjs) (`calls agent.status`, `calls canvas.read`, `calls changes.search`, `calls ui.effect`, `calls workspace.processes`) · [voice-tools.cjs](#file-desktop-host-voice-tools-cjs) (`maps agent.diagnose`, `maps agent.logs`, `maps agent.show`, `maps agent.status`, `maps browser.console`, `maps browser.har`, `maps browser.network`, `maps browser.page`, `maps browser.request`, `maps browser.sessions`, `maps browser.signIn`, `maps changes.search`, `maps content.read`, `maps operation.status`, `maps read.block`, `maps read.page`, `maps sources.list`, `maps sources.snapshot`, `maps ui.effect`, `maps voice.dispatch`, `maps voice.dispatches`, `maps workspace.processes`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports createWorkspace`) · [renderer/main.mjs](#file-desktop-renderer-main-mjs) (`calls agent.dispatch`, `calls agent.status`, `calls canvas.measure`, `calls canvas.read`, `calls canvas.save`, `calls changes.search`, `calls content.read`, `calls sources.action`, `calls terminal.open`, `calls terminal.read`, `calls terminal.write`, `calls ui.ack`) · [renderer/models.mjs](#file-desktop-renderer-models-mjs) (`calls models.list`, `calls models.login`, `calls models.read`, `calls models.save`, `calls models.status`, `calls models.test`) · [renderer/panels.mjs](#file-desktop-renderer-panels-mjs) (`calls agent.status`, `calls browser.bounds`, `calls browser.close`, `calls browser.console`, `calls browser.credentials`, `calls browser.devtools`, `calls browser.network`, `calls browser.open`, `calls browser.sessions`, `calls browser.signIn`, `calls sources.list`, `calls sources.snapshot`, `calls terminal.open`, `calls terminal.read`, `calls terminal.resize`, `calls terminal.stop`, `calls terminal.write`) · [renderer/settings.mjs](#file-desktop-renderer-settings-mjs) (`calls dev.rehearse`, `calls models.list`, `calls models.read`, `calls models.save`, `calls permissions.read`, `calls permissions.set`, `calls sessions.host.add`, `calls sessions.host.remove`, `calls sessions.host.wake`, `calls sessions.hosts`) · [renderer/voice.mjs](#file-desktop-renderer-voice-mjs) (`calls voice.status`) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (`calls browser.close`, `calls browser.open`, `calls canvas.read`) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (`calls canvas.read`, `calls ui.effect`) · [test/codex-route-thinking.cjs](#file-desktop-test-codex-route-thinking-cjs) (`calls models.save`) · [test/command-status-check.cjs](#file-desktop-test-command-status-check-cjs) (`calls agent.dispatch`, `calls agent.logs`, `calls models.read`, `calls models.save`, `calls permissions.set`) · [test/connector-check.cjs](#file-desktop-test-connector-check-cjs) (`calls sources.list`, `calls sources.snapshot`) · [test/editing-check.cjs](#file-desktop-test-editing-check-cjs) (`calls canvas.read`) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (`calls agent.cancelHandoff`, `calls agent.diagnose`, `calls agent.dispatch`, `calls agent.logs`, `calls agent.show`, `calls browser.close`, `calls browser.devtools`, `calls browser.inspect`, `calls browser.open`, `calls canvas.geometry`, `calls canvas.read`, `calls canvas.save`, `calls changes.search`, `calls models.read`, `calls models.save`, `calls read.block`, `calls read.page`, `calls terminal.open`, `calls terminal.read`, `calls terminal.resize`, `calls terminal.stop`, `calls terminal.write`, `calls ui.effect`) · [test/layout-check.cjs](#file-desktop-test-layout-check-cjs) (`calls canvas.read`) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (`calls sources.snapshot`) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (`calls canvas.read`, `calls canvas.save`, `calls terminal.open`, `calls terminal.read`) · [test/sessions-check.cjs](#file-desktop-test-sessions-check-cjs) (`calls sessions.host.add`, `calls sessions.host.remove`, `calls sessions.host.wake`, `calls sessions.hosts`, `calls signals.search`) · [test/shots-check.cjs](#file-desktop-test-shots-check-cjs) (`calls canvas.read`) · [test/terminal-check.cjs](#file-desktop-test-terminal-check-cjs) (`calls canvas.read`, `calls terminal.read`, `calls terminal.stop`) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (`calls canvas.read`) · [test/voice-eye-check.cjs](#file-desktop-test-voice-eye-check-cjs) (`calls canvas.read`, `calls canvas.save`, `calls ui.effect`) · [test/voice-session-check.cjs](#file-desktop-test-voice-session-check-cjs) (`calls agent.status`, `calls models.read`, `calls models.save`) · [test/voice-wrap-assert.mjs](#file-desktop-test-voice-wrap-assert-mjs) (`calls canvas.read`, `calls canvas.save`) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

### desktop/packaging

<a id="file-desktop-packaging-archive-cjs"></a>

**[archive.cjs](../desktop/packaging/archive.cjs)** — Zip and tar.gz with Node's own zlib, so the build needs no archiver package or system zip tool.

- Exports `readTree`, `writeZip`, `readZip`, `extractZip`, `writeTarGz`, `readTarGz`
- External imports `node:fs`, `node:path`, `node:zlib`
- Referenced by [desktop/RELEASE.md](#file-desktop-release-md) (links) · [build.cjs](#file-desktop-packaging-build-cjs) (`imports archive`) · [packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (`imports archive`)

<a id="file-desktop-packaging-build-cjs"></a>

**[build.cjs](../desktop/packaging/build.cjs)** — Assembles Linux, Windows and macOS Electron distributions, produces platform archives and writes checksums.

- Exports `nativePackages`, `packagedTestFiles`, `sourceEpoch`, `SKIP_DIRS`, `SKIP_FILES`
- External imports `node:fs`, `node:path`, `node:crypto`, `node:child_process`, `resedit`
- Uses or references [desktop/main.cjs](#file-desktop-main-cjs) (traces packaged verification dependencies) · [desktop/package.json](#file-desktop-package-json) (reads app version and manifest) · [archive.cjs](#file-desktop-packaging-archive-cjs) (`imports archive`) · [check-adam.ps1](#file-desktop-packaging-check-adam-ps1) (file path, file reference) · [packaging/icons/adam.ico](#file-desktop-packaging-icons-adam-ico) (file path) · [installer.nsi](#file-desktop-packaging-installer-nsi) (file path, file reference) · [mac.cjs](#file-desktop-packaging-mac-cjs) (`imports mac`) · [release.json](#file-desktop-packaging-release-json) (`imports release`)
- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (script path) · [desktop/RELEASE.md](#file-desktop-release-md) (links) · [packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (`imports nativePackages`, `imports packagedTestFiles`) · [package.json](#file-package-json) (script path)

<a id="file-desktop-packaging-check-adam-ps1"></a>

**[check-adam.ps1](../desktop/packaging/check-adam.ps1)** — Runs the Adam release self-check with the package's own executable (no Node needed).

- Referenced by [build.cjs](#file-desktop-packaging-build-cjs) (file path, file reference)

<a id="file-desktop-packaging-file-type-cjs"></a>

**[file-type.cjs](../desktop/packaging/file-type.cjs)** — Registers (or removes) the .librorum file type for the current user, so a double-click on a book file opens it in this Adam: `adam --register-file-type`, `Adam.exe --register-file-type` (and --unregister-file-type).

- Exports `register`, `ensure`, `isPackaged`, `bookFileArgument`, `windowsKeys`, `linuxFiles`, `launcher`
- External imports `node:fs`, `node:path`, `node:os`, `node:child_process`
- Uses or references [release.json](#file-desktop-packaging-release-json) (`imports release`)
- Referenced by [desktop/RELEASE.md](#file-desktop-release-md) (links) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports fileType`) · [packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (`imports fileType`)

<a id="file-desktop-packaging-installer-nsi"></a>

**[installer.nsi](../desktop/packaging/installer.nsi)** — NSIS script defining Windows installation, shortcuts, file associations and uninstallation.

- Referenced by [build.cjs](#file-desktop-packaging-build-cjs) (file path, file reference)

<a id="file-desktop-packaging-mac-cjs"></a>

**[mac.cjs](../desktop/packaging/mac.cjs)** — What makes Electron's macOS distribution Adam.app: the bundle's names, its Info.plist, its icon, and its signature.

- Exports `icns`, `appInfo`, `helperInfo`, `brand`, `signing`, `bookType`, `HELPERS`, `ICNS_TYPES`
- External imports `node:fs`, `node:path`
- Uses or references [packaging/icons/adam-1024.png](#file-desktop-packaging-icons-adam-1024-png) (icon size lookup) · [packaging/icons/adam-128.png](#file-desktop-packaging-icons-adam-128-png) (icon size lookup) · [packaging/icons/adam-16.png](#file-desktop-packaging-icons-adam-16-png) (icon size lookup) · [packaging/icons/adam-256.png](#file-desktop-packaging-icons-adam-256-png) (icon size lookup) · [packaging/icons/adam-32.png](#file-desktop-packaging-icons-adam-32-png) (icon size lookup) · [packaging/icons/adam-512.png](#file-desktop-packaging-icons-adam-512-png) (icon size lookup) · [packaging/icons/adam-64.png](#file-desktop-packaging-icons-adam-64-png) (icon size lookup) · [plist.cjs](#file-desktop-packaging-plist-cjs) (`imports plist`) · [release.json](#file-desktop-packaging-release-json) (`imports release`)
- Referenced by [desktop/RELEASE.md](#file-desktop-release-md) (links) · [build.cjs](#file-desktop-packaging-build-cjs) (`imports mac`) · [packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (`imports mac`)

<a id="file-desktop-packaging-packaging-test-cjs"></a>

**[packaging.test.cjs](../desktop/packaging/packaging.test.cjs)** — Exercises 16 named cases. Examples include “zip: written archives read back, are byte-identical across runs, and keep Unix modes when asked” and “zip: an entry that climbs out of the destination is refused”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:child_process`, `node:zlib`
- Uses or references [archive.cjs](#file-desktop-packaging-archive-cjs) (`imports archive`) · [build.cjs](#file-desktop-packaging-build-cjs) (`imports nativePackages`, `imports packagedTestFiles`) · [file-type.cjs](#file-desktop-packaging-file-type-cjs) (`imports fileType`) · [mac.cjs](#file-desktop-packaging-mac-cjs) (`imports mac`) · [plist.cjs](#file-desktop-packaging-plist-cjs) (`imports plist`) · [release.json](#file-desktop-packaging-release-json) (`imports release`)
- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (packaging test glob) · [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-packaging-plist-cjs"></a>

**[plist.cjs](../desktop/packaging/plist.cjs)** — Apple's XML property lists, as far as an app bundle's Info.plist uses them: dict, array, string, true, false, integer and real.

- Exports `parse`, `serialize`
- Referenced by [desktop/RELEASE.md](#file-desktop-release-md) (links) · [mac.cjs](#file-desktop-packaging-mac-cjs) (`imports plist`) · [packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (`imports plist`)

<a id="file-desktop-packaging-release-json"></a>

**[release.json](../desktop/packaging/release.json)** — Shared product identity, platform executable names and release packaging metadata.

- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (script path) · [desktop/RELEASE.md](#file-desktop-release-md) (links) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports appUserModelId`) · [build.cjs](#file-desktop-packaging-build-cjs) (`imports release`) · [file-type.cjs](#file-desktop-packaging-file-type-cjs) (`imports release`) · [mac.cjs](#file-desktop-packaging-mac-cjs) (`imports release`) · [packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (`imports release`) · [self-check.cjs](#file-desktop-packaging-self-check-cjs) (`imports release`)

<a id="file-desktop-packaging-self-check-cjs"></a>

**[self-check.cjs](../desktop/packaging/self-check.cjs)** — The release self-check: runs a packaged Adam's --verify-workspace check on throwaway state and says PASS or FAIL.

- External imports `node:fs`, `node:os`, `node:path`, `node:child_process`
- Uses or references [release.json](#file-desktop-packaging-release-json) (`imports release`)
- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (script path) · [README.md](#file-readme-md) (mentions path) · [desktop/RELEASE.md](#file-desktop-release-md) (links)

### desktop/packaging/icons

<a id="file-desktop-packaging-icons-adam-1024-png"></a>

**[adam-1024.png](../desktop/packaging/icons/adam-1024.png)** — 1024 px raster application icon for packaging.

- Referenced by [dev/icon/make-icon.py](#file-desktop-dev-icon-make-icon-py) (generates) · [packaging/mac.cjs](#file-desktop-packaging-mac-cjs) (icon size lookup)

<a id="file-desktop-packaging-icons-adam-128-png"></a>

**[adam-128.png](../desktop/packaging/icons/adam-128.png)** — 128 px raster application icon for packaging.

- Referenced by [dev/icon/make-icon.py](#file-desktop-dev-icon-make-icon-py) (generates) · [packaging/mac.cjs](#file-desktop-packaging-mac-cjs) (icon size lookup)

<a id="file-desktop-packaging-icons-adam-16-png"></a>

**[adam-16.png](../desktop/packaging/icons/adam-16.png)** — 16 px raster application icon for packaging.

- Referenced by [dev/icon/make-icon.py](#file-desktop-dev-icon-make-icon-py) (generates) · [packaging/mac.cjs](#file-desktop-packaging-mac-cjs) (icon size lookup)

<a id="file-desktop-packaging-icons-adam-256-png"></a>

**[adam-256.png](../desktop/packaging/icons/adam-256.png)** — 256 px raster application icon for packaging.

- Referenced by [dev/icon/make-icon.py](#file-desktop-dev-icon-make-icon-py) (generates) · [packaging/mac.cjs](#file-desktop-packaging-mac-cjs) (icon size lookup)

<a id="file-desktop-packaging-icons-adam-32-png"></a>

**[adam-32.png](../desktop/packaging/icons/adam-32.png)** — 32 px raster application icon for packaging.

- Referenced by [dev/icon/make-icon.py](#file-desktop-dev-icon-make-icon-py) (generates) · [packaging/mac.cjs](#file-desktop-packaging-mac-cjs) (icon size lookup)

<a id="file-desktop-packaging-icons-adam-512-png"></a>

**[adam-512.png](../desktop/packaging/icons/adam-512.png)** — 512 px raster application icon for packaging.

- Referenced by [dev/icon/make-icon.py](#file-desktop-dev-icon-make-icon-py) (generates) · [packaging/mac.cjs](#file-desktop-packaging-mac-cjs) (icon size lookup)

<a id="file-desktop-packaging-icons-adam-64-png"></a>

**[adam-64.png](../desktop/packaging/icons/adam-64.png)** — 64 px raster application icon for packaging.

- Referenced by [dev/icon/make-icon.py](#file-desktop-dev-icon-make-icon-py) (generates) · [packaging/mac.cjs](#file-desktop-packaging-mac-cjs) (icon size lookup)

<a id="file-desktop-packaging-icons-adam-ico"></a>

**[adam.ico](../desktop/packaging/icons/adam.ico)** — Multi-resolution Windows application and installer icon.

- Referenced by [dev/icon/make-icon.py](#file-desktop-dev-icon-make-icon-py) (generates) · [packaging/build.cjs](#file-desktop-packaging-build-cjs) (file path)

### desktop/renderer

<a id="file-desktop-renderer-design-md"></a>

**[DESIGN.md](../desktop/renderer/DESIGN.md)** — Adam design system.

- Referenced by [README.md](#file-readme-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-renderer-address-mjs"></a>

**[address.mjs](../desktop/renderer/address.mjs)** — The address a person types for a browser panel, as the full address the browser opens.

- Exports `webAddress`
- Referenced by [address.test.mjs](#file-desktop-renderer-address-test-mjs) (`imports webAddress`) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports webAddress`) · [panels.mjs](#file-desktop-renderer-panels-mjs) (`imports webAddress`)

<a id="file-desktop-renderer-address-test-mjs"></a>

**[address.test.mjs](../desktop/renderer/address.test.mjs)** — Exercises 4 named cases. Examples include “an address typed without a scheme gets one” and “this computer's own servers open over http”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [address.mjs](#file-desktop-renderer-address-mjs) (`imports webAddress`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-attention-mjs"></a>

**[attention.mjs](../desktop/renderer/attention.mjs)** — Attention: where on the page something is happening, said by whatever knows and heard by whatever wants to look.

- Exports `KINDS`, `rank`, `createAttention`, `attention`
- Referenced by [attention.test.mjs](#file-desktop-renderer-attention-test-mjs) (`imports createAttention, KINDS, rank`) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports attention`) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports attention`) · [voice.mjs](#file-desktop-renderer-voice-mjs) (`imports attention, rank`)

<a id="file-desktop-renderer-attention-test-mjs"></a>

**[attention.test.mjs](../desktop/renderer/attention.test.mjs)** — Exercises 5 named cases. Examples include “what is attended reaches every listener until it stops listening” and “the same kind at the same element again within the quiet time is one thing”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [attention.mjs](#file-desktop-renderer-attention-mjs) (`imports createAttention, KINDS, rank`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-books-mjs"></a>

**[books.mjs](../desktop/renderer/books.mjs)** — The book in the footer: its control (chapters.mjs draws it, before the chapter selector) opens the book's own menu: what the book is (title, password, where its file is), then This book (rename, password, lock, export, save a copy, import, delete) and Library (switch to another book, new book, open a .librorum file).

- Exports `exportDocument`, `unlockBook`, `explain`, `openBookMenu`, `renderLocked`, `importFromBook`
- Uses or references [host/books-commands.cjs](#file-desktop-host-books-commands-cjs) (`calls book.list`, `calls book.rename`) · [host/books-host.cjs](#file-desktop-host-books-host-cjs) (`calls book.assets`, `calls book.create`, `calls book.delete`, `calls book.import`, `calls book.importCancel`, `calls book.list`, `calls book.lock`, `calls book.open`, `calls book.openFile`, `calls book.removePassword`, `calls book.rename`, `calls book.saveCopy`, `calls book.setPassword`, `calls book.sources`, `calls book.unlock`) · [host/export.cjs](#file-desktop-host-export-cjs) (`calls document.export`) · [naming.mjs](#file-desktop-renderer-naming-mjs) (`imports nameInPlace`) · [scrollbar.mjs](#file-desktop-renderer-scrollbar-mjs) (`imports attachScrollbar`) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports button, call, commandList, element, form, get, notice`)
- Referenced by [chapters.mjs](#file-desktop-renderer-chapters-mjs) (`imports explain, exportDocument, openBookMenu`) · [design.test.mjs](#file-desktop-renderer-design-test-mjs) (file reference) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports exportDocument, importFromBook, renderLocked`)

<a id="file-desktop-renderer-canvas-css"></a>

**[canvas.css](../desktop/renderer/canvas.css)** — Styles the page editor, canvas controls, panels and other visible workspace surfaces.

- Referenced by [design.test.mjs](#file-desktop-renderer-design-test-mjs) (file reference) · [index.html](#file-desktop-renderer-index-html) (loads) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-renderer-chapter-flow-mjs"></a>

**[chapter-flow.mjs](../desktop/renderer/chapter-flow.mjs)** — A layout address names a position in chapter content.

- Exports `address`, `decodeAddress`, `sentenceCut`, `joinRuns`, `sections`, `passagePoint`, `locateOffset`, `paginate`, `freeRegions`
- Referenced by [host/book-store.cjs](#file-desktop-host-book-store-cjs) (`imports locateOffset`) · [host/canvas-diff.cjs](#file-desktop-host-canvas-diff-cjs) (`imports sections`) · [host/canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`imports decodeAddress, locateOffset`) · [host/chapter-blocks.cjs](#file-desktop-host-chapter-blocks-cjs) (`imports address, decodeAddress, sections`) · [host/export.cjs](#file-desktop-host-export-cjs) (`imports sections`) · [host/logical-edit.cjs](#file-desktop-host-logical-edit-cjs) (`imports joinRuns`) · [chapter-flow.test.mjs](#file-desktop-renderer-chapter-flow-test-mjs) (`imports paginate, sections, freeRegions`) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports decodeAddress, freeRegions, locateOffset, paginate, passagePoint, sections`) · [panel-anchor.mjs](#file-desktop-renderer-panel-anchor-mjs) (`imports locateOffset, passagePoint`) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-renderer-chapter-flow-test-mjs"></a>

**[chapter-flow.test.mjs](../desktop/renderer/chapter-flow.test.mjs)** — Exercises 2 named cases. Examples include “sentence boundaries and a pinned interval paginate without changing paragraph identity or formatting” and “unfinished sentences use each available line and a wide block clears both columns”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [chapter-flow.mjs](#file-desktop-renderer-chapter-flow-mjs) (`imports paginate, sections, freeRegions`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-chapters-mjs"></a>

**[chapters.mjs](../desktop/renderer/chapters.mjs)** — Renders footer navigation and menus for books, chapters and numbered pages.

- Exports `menuAbove`, `renderFooter`, `openChapterList`, `openChapterMenu`, `baseRevision`
- Uses or references [host/books-commands.cjs](#file-desktop-host-books-commands-cjs) (`calls book.rename`, `calls chapter.create`, `calls chapter.move`, `calls chapter.open`, `calls chapter.rename`, `calls page.move`) · [host/books-host.cjs](#file-desktop-host-books-host-cjs) (`calls book.rename`, `calls chapter.delete`) · [books.mjs](#file-desktop-renderer-books-mjs) (`imports explain, exportDocument, openBookMenu`) · [keys.mjs](#file-desktop-renderer-keys-mjs) (`imports layoutKeyName`) · [naming.mjs](#file-desktop-renderer-naming-mjs) (`imports nameInPlace`) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports button, call, form, get, notice`)
- Referenced by [main.mjs](#file-desktop-renderer-main-mjs) (`imports renderFooter`) · [moves.mjs](#file-desktop-renderer-moves-mjs) (`imports baseRevision, openChapterList`)

<a id="file-desktop-renderer-classes-css"></a>

**[classes.css](../desktop/renderer/classes.css)** — Defines reusable named UI classes shared by the app and widget authors.

- Referenced by [host/style-classes.cjs](#file-desktop-host-style-classes-cjs) (widget frame stylesheet) · [design.test.mjs](#file-desktop-renderer-design-test-mjs) (file reference) · [index.html](#file-desktop-renderer-index-html) (loads) · [panels.mjs](#file-desktop-renderer-panels-mjs) (file reference)

<a id="file-desktop-renderer-columns-mjs"></a>

**[columns.mjs](../desktop/renderer/columns.mjs)** — Writing in the column that was clicked (main.mjs).

- Exports `MAX_COLUMN`, `startColumn`, `columnClick`, `caretHome`
- Referenced by [columns.test.mjs](#file-desktop-renderer-columns-test-mjs) (`imports caretHome, columnClick, startColumn`) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports caretHome, columnClick, startColumn`)

<a id="file-desktop-renderer-columns-test-mjs"></a>

**[columns.test.mjs](../desktop/renderer/columns.test.mjs)** — Exercises 6 named cases. Examples include “a click in a column the text has not reached makes a block that starts in that column” and “a click beside or below the text of a column puts the caret in the nearest block of that column”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [columns.mjs](#file-desktop-renderer-columns-mjs) (`imports caretHome, columnClick, startColumn`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-context-links-mjs"></a>

**[context-links.mjs](../desktop/renderer/context-links.mjs)** — Menu entries for the files and folders linked to the voice conversation's context: adding them through the host's picker, and seeing and removing them from the voice card's menu.

- Exports `linkName`, `addToContext`, `contextSection`
- Uses or references [host/context-links.cjs](#file-desktop-host-context-links-cjs) (`calls context.list`, `calls context.pick`, `calls context.remove`) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports call, notice`)
- Referenced by [context-links.test.mjs](#file-desktop-renderer-context-links-test-mjs) (`imports linkName`) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports addToContext, contextSection`)

<a id="file-desktop-renderer-context-links-test-mjs"></a>

**[context-links.test.mjs](../desktop/renderer/context-links.test.mjs)** — Exercises 1 named cases. Examples include “a link is named by its path in the workspace, or the last part of its path”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [context-links.mjs](#file-desktop-renderer-context-links-mjs) (`imports linkName`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-design-test-mjs"></a>

**[design.test.mjs](../desktop/renderer/design.test.mjs)** — Exercises 6 named cases. Examples include “the stylesheets take colours, type, radii, motion and layers from the tokens” and “every custom property used is defined in the tokens, a stylesheet or by the renderer”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:module`
- Uses or references [host/style-classes.cjs](#file-desktop-host-style-classes-cjs) (`imports shared, FRAME_STYLES`) · [host/themes.cjs](#file-desktop-host-themes-cjs) (`imports dynamic import`) · [host/widget-frame.cjs](#file-desktop-host-widget-frame-cjs) (`imports frameDocument`) · [books.mjs](#file-desktop-renderer-books-mjs) (file reference) · [canvas.css](#file-desktop-renderer-canvas-css) (file reference) · [classes.css](#file-desktop-renderer-classes-css) (file reference) · [frame.css](#file-desktop-renderer-frame-css) (file reference) · [index.html](#file-desktop-renderer-index-html) (file reference) · [layout.css](#file-desktop-renderer-layout-css) (file reference) · [main.mjs](#file-desktop-renderer-main-mjs) (file reference) · [panels.mjs](#file-desktop-renderer-panels-mjs) (file reference) · [search.mjs](#file-desktop-renderer-search-mjs) (file reference) · [settings.mjs](#file-desktop-renderer-settings-mjs) (file reference) · [tokens.css](#file-desktop-renderer-tokens-css) (file reference) · [voice-log.mjs](#file-desktop-renderer-voice-log-mjs) (file reference) · [voice.mjs](#file-desktop-renderer-voice-mjs) (file reference)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-document-mjs"></a>

**[document.mjs](../desktop/renderer/document.mjs)** — Converts editable DOM into block runs and back, preserving formatting, selections and caret positions.

- Exports `newBlock`, `isBlank`, `inputEffect`, `pasteLines`, `linkUrl`, `renderMath`, `textColours`, `sameMarks`, `colourRuns`, `colourOf`, `appendRun`, `readRuns`, `writeRuns`, `length`, `splitRuns`, `cursorOffset`, `offsetWhere`, `selectionFor`, `selectAcross`, `placeCursor`
- Uses or references [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports element`)
- Referenced by [document.test.mjs](#file-desktop-renderer-document-test-mjs) (`imports appendRun, colourOf, colourRuns, inputEffect, isBlank, pasteLines, sameMarks, splitRuns`) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports appendRun, colourOf, colourRuns, cursorOffset, inputEffect, isBlank, length, linkUrl, newBlock, offsetWhere, pasteLines, placeCursor, readRuns, renderMath, selectAcross, selectionFor, splitRuns, textColours, writeRuns`) · [moves.mjs](#file-desktop-renderer-moves-mjs) (`imports isBlank, newBlock`)

<a id="file-desktop-renderer-document-test-mjs"></a>

**[document.test.mjs](../desktop/renderer/document.test.mjs)** — Exercises 10 named cases. Examples include “colouring a range splits the runs at its edges and leaves the rest alone” and “colour crosses marks and links without losing them, and equal neighbours merge”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [document.mjs](#file-desktop-renderer-document-mjs) (`imports appendRun, colourOf, colourRuns, inputEffect, isBlank, pasteLines, sameMarks, splitRuns`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-drag-mjs"></a>

**[drag.mjs](../desktop/renderer/drag.mjs)** — Moving things by dragging, one mechanism for all of them.

- Exports `THRESHOLD`, `GHOST_MAX`, `ghostScale`, `ghostPosition`, `insertionIndex`, `moveIndex`, `resolveDrop`, `createDrag`, `installDrag`
- Uses or references [keys.mjs](#file-desktop-renderer-keys-mjs) (`imports isLayoutKey, layoutHeld`)
- Referenced by [drag.test.mjs](#file-desktop-renderer-drag-test-mjs) (`imports createDrag, ghostPosition, ghostScale, GHOST_MAX, insertionIndex, moveIndex, resolveDrop, THRESHOLD`) · [moves.mjs](#file-desktop-renderer-moves-mjs) (`imports insertionIndex, installDrag, moveIndex`)

<a id="file-desktop-renderer-drag-test-mjs"></a>

**[drag.test.mjs](../desktop/renderer/drag.test.mjs)** — Exercises 9 named cases. Examples include “insertionIndex: before the box whose middle the point is above, along a column” and “insertionIndex: along a row that wraps, in the row the point is in or nearest to”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [drag.mjs](#file-desktop-renderer-drag-mjs) (`imports createDrag, ghostPosition, ghostScale, GHOST_MAX, insertionIndex, moveIndex, resolveDrop, THRESHOLD`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-frame-css"></a>

**[frame.css](../desktop/renderer/frame.css)** — Styles the document hosted inside a scripted widget frame.

- Referenced by [host/style-classes.cjs](#file-desktop-host-style-classes-cjs) (widget frame stylesheet) · [design.test.mjs](#file-desktop-renderer-design-test-mjs) (file reference) · [panels.mjs](#file-desktop-renderer-panels-mjs) (file reference)

<a id="file-desktop-renderer-history-mjs"></a>

**[history.mjs](../desktop/renderer/history.mjs)** — Undo and redo of the user's own changes to the document (main.mjs hooks it into queueOperation).

- Exports `LIMIT`, `PAUSE`, `canon`, `capture`, `diff`, `isEmpty`, `merge`, `describe`, `apply`, `pageOf`, `History`
- Referenced by [history.test.mjs](#file-desktop-renderer-history-test-mjs) (`imports History, apply, canon, capture, describe, diff, merge, pageOf`) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports History, apply, capture, diff, pageOf`)

<a id="file-desktop-renderer-history-test-mjs"></a>

**[history.test.mjs](../desktop/renderer/history.test.mjs)** — Exercises 14 named cases. Examples include “an edit is undone and redone from what it did to the model” and “a kind of change it has never heard of is undone all the same”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [history.mjs](#file-desktop-renderer-history-mjs) (`imports History, apply, canon, capture, describe, diff, merge, pageOf`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-index-html"></a>

**[index.html](../desktop/renderer/index.html)** — Defines the Electron window’s document shell, canvas, footer, dialogs, stylesheets and script entry points.

- Uses or references [desktop/package.json](#file-desktop-package-json) (loads xterm, KaTeX and highlight.js assets from installed dependencies) · [canvas.css](#file-desktop-renderer-canvas-css) (loads) · [classes.css](#file-desktop-renderer-classes-css) (loads) · [layout.css](#file-desktop-renderer-layout-css) (loads) · [main.mjs](#file-desktop-renderer-main-mjs) (loads) · [tokens.css](#file-desktop-renderer-tokens-css) (loads)
- Referenced by [desktop/main.cjs](#file-desktop-main-cjs) (file path) · [design.test.mjs](#file-desktop-renderer-design-test-mjs) (file reference)

<a id="file-desktop-renderer-keys-mjs"></a>

**[keys.mjs](../desktop/renderer/keys.mjs)** — The window's key bindings: which keys run which action, and which key is held to move and resize things on the page (the layout key).

- Exports `ACTIONS`, `DEFAULT_KEYS`, `MAX_BINDINGS`, `LAYOUT_KEYS`, `VOICE_INPUTS`, `GLOBAL_TALKS`, `DEFAULT_BEHAVIOUR`, `isMac`, `normalize`, `bindingOf`, `refusal`, `shown`, `resolveKeys`, `actionFor`, `configureKeys`, `onKeysChanged`, `keysNow`, `behaviourNow`, `actionOf`, `hint`, `layoutKeyOf`, `layoutHeld`, `isLayoutKey`, `layoutKeyName`, `holdAction`
- Referenced by [host/workspace-config.test.cjs](#file-desktop-host-workspace-config-test-cjs) (`imports dynamic import`) · [chapters.mjs](#file-desktop-renderer-chapters-mjs) (`imports layoutKeyName`) · [drag.mjs](#file-desktop-renderer-drag-mjs) (`imports isLayoutKey, layoutHeld`) · [keys.test.mjs](#file-desktop-renderer-keys-test-mjs) (`imports ACTIONS, GLOBAL_TALKS, DEFAULT_BEHAVIOUR, DEFAULT_KEYS, LAYOUT_KEYS, MAX_BINDINGS, VOICE_INPUTS, actionFor, behaviourNow, configureKeys, holdAction, onKeysChanged, bindingOf, layoutKeyName, layoutKeyOf, normalize, refusal, resolveKeys, shown`) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports actionOf, behaviourNow, configureKeys, hint, layoutHeld`) · [moves.mjs](#file-desktop-renderer-moves-mjs) (`imports layoutHeld`) · [outlines.mjs](#file-desktop-renderer-outlines-mjs) (`imports isLayoutKey, layoutHeld`) · [resize.mjs](#file-desktop-renderer-resize-mjs) (`imports layoutHeld, layoutKeyName`) · [search.mjs](#file-desktop-renderer-search-mjs) (`imports actionOf`) · [settings.mjs](#file-desktop-renderer-settings-mjs) (`imports ACTIONS, DEFAULT_KEYS, MAX_BINDINGS, actionFor, bindingOf, isMac, layoutKeyName, refusal, resolveKeys, shown`) · [voice.mjs](#file-desktop-renderer-voice-mjs) (`imports behaviourNow, hint, holdAction, onKeysChanged`)

<a id="file-desktop-renderer-keys-test-mjs"></a>

**[keys.test.mjs](../desktop/renderer/keys.test.mjs)** — Exercises 9 named cases. Examples include “the host accepts exactly the actions, layout keys and number of bindings the window has” and “a key event is named with Mod for the platform's command key”.

- External imports `node:test`, `node:assert/strict`, `node:module`
- Uses or references [host/global-talk.cjs](#file-desktop-host-global-talk-cjs) (file reference) · [host/workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (file reference) · [keys.mjs](#file-desktop-renderer-keys-mjs) (`imports ACTIONS, GLOBAL_TALKS, DEFAULT_BEHAVIOUR, DEFAULT_KEYS, LAYOUT_KEYS, MAX_BINDINGS, VOICE_INPUTS, actionFor, behaviourNow, configureKeys, holdAction, onKeysChanged, bindingOf, layoutKeyName, layoutKeyOf, normalize, refusal, resolveKeys, shown`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-layout-css"></a>

**[layout.css](../desktop/renderer/layout.css)** — Defines the geometry of page columns, panel placement and associated editor controls.

- Referenced by [design.test.mjs](#file-desktop-renderer-design-test-mjs) (file reference) · [index.html](#file-desktop-renderer-index-html) (loads)

<a id="file-desktop-renderer-layout-mjs"></a>

**[layout.mjs](../desktop/renderer/layout.mjs)** — Layout containers: how wide a panel is in columns, how its size and padding are painted, and how the workspace's container settings (page width and margin, column gap and padding) are applied to the canvas.

- Exports `MAX_SPAN`, `spanOf`, `startOf`, `spanFor`, `snapSpan`, `resizedStart`, `draggedHeight`, `FRAME_HEIGHT`, `frameHeight`, `paintPanelSize`, `needsCap`, `capPanel`, `roomBelowFloat`, `paintLayout`, `ADJUSTERS`, `adjust`
- Referenced by [layout.test.mjs](#file-desktop-renderer-layout-test-mjs) (`imports ADJUSTERS, adjust, needsCap, resizedStart, snapSpan, spanFor, spanOf, startOf`, `imports dynamic import`) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports capPanel, paintLayout, paintPanelSize, spanFor, spanOf, startOf`) · [outlines.mjs](#file-desktop-renderer-outlines-mjs) (`imports ADJUSTERS, adjust`) · [panels.mjs](#file-desktop-renderer-panels-mjs) (`imports frameHeight`) · [resize.mjs](#file-desktop-renderer-resize-mjs) (`imports ADJUSTERS, MAX_SPAN, draggedHeight, resizedStart, snapSpan`)

<a id="file-desktop-renderer-layout-test-mjs"></a>

**[layout.test.mjs](../desktop/renderer/layout.test.mjs)** — Exercises 7 named cases. Examples include “a panel spans what it asks for, within the layout” and “a dragged width snaps to whole columns at the half-way point”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [layout.mjs](#file-desktop-renderer-layout-mjs) (`imports ADJUSTERS, adjust, needsCap, resizedStart, snapSpan, spanFor, spanOf, startOf`, `imports dynamic import`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-libraries-pane-mjs"></a>

**[libraries-pane.mjs](../desktop/renderer/libraries-pane.mjs)** — Settings, Libraries: the external libraries scripted widgets may load.

- Exports `librariesPane`
- Uses or references [host/widget-libraries.cjs](#file-desktop-host-widget-libraries-cjs) (`calls library.approve`, `calls library.decline`, `calls library.install`, `calls library.list`, `calls library.remove`) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports button, call, commandList, element`)
- Referenced by [settings.mjs](#file-desktop-renderer-settings-mjs) (`imports librariesPane`)

<a id="file-desktop-renderer-lists-mjs"></a>

**[lists.mjs](../desktop/renderer/lists.mjs)** — Nested lists: how deep a list item may go, and the branches a theme draws from an item to its sub-items (the 1930s theme: square branches from each circle; `dark` draws none).

- Exports `MAX_LEVEL`, `levelOf`, `clampLevel`, `nextLevel`, `branches`, `paintBranches`
- Referenced by [lists.test.mjs](#file-desktop-renderer-lists-test-mjs) (`imports branches, clampLevel, levelOf, nextLevel`) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports branches, levelOf, paintBranches`) · [page-blocks.mjs](#file-desktop-renderer-page-blocks-mjs) (`imports levelOf, nextLevel`) · [panels.mjs](#file-desktop-renderer-panels-mjs) (`imports branches, paintBranches`)

<a id="file-desktop-renderer-lists-test-mjs"></a>

**[lists.test.mjs](../desktop/renderer/lists.test.mjs)** — Exercises 3 named cases. Examples include “levels: only list items have one, within 0…4” and “Tab nests an item at most one level below the item before it; Shift+Tab lifts it”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [lists.mjs](#file-desktop-renderer-lists-mjs) (`imports branches, clampLevel, levelOf, nextLevel`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-main-mjs"></a>

**[main.mjs](../desktop/renderer/main.mjs)** — Boots the editor, renders the chapter, handles input and layout, and coordinates host events with saves and redraws.

- Uses or references [host/books-host.cjs](#file-desktop-host-books-host-cjs) (`calls book.notices`) · [host/browser-recordings.cjs](#file-desktop-host-browser-recordings-cjs) (`calls browser.record`) · [host/canvas-view.cjs](#file-desktop-host-canvas-view-cjs) (`calls canvas.selectionReport`) · [host/shell.cjs](#file-desktop-host-shell-cjs) (`calls shell.show`) · [host/widgets.cjs](#file-desktop-host-widgets-cjs) (`calls widget.call`, `calls widget.invoke`, `calls widget.respond`) · [host/workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`calls workspace.config`, `calls workspace.configure`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls agent.dispatch`, `calls agent.status`, `calls canvas.measure`, `calls canvas.read`, `calls canvas.save`, `calls changes.search`, `calls content.read`, `calls sources.action`, `calls terminal.open`, `calls terminal.read`, `calls terminal.write`, `calls ui.ack`) · [desktop/preload.cjs](#file-desktop-preload-cjs) (`bridge adam.onEvent`, `bridge frame.close`, `bridge frame.toggleMaximize`, `bridge spelling.check`, `bridge spelling.learn`) · [address.mjs](#file-desktop-renderer-address-mjs) (`imports webAddress`) · [attention.mjs](#file-desktop-renderer-attention-mjs) (`imports attention`) · [books.mjs](#file-desktop-renderer-books-mjs) (`imports exportDocument, importFromBook, renderLocked`) · [chapter-flow.mjs](#file-desktop-renderer-chapter-flow-mjs) (`imports decodeAddress, freeRegions, locateOffset, paginate, passagePoint, sections`) · [chapters.mjs](#file-desktop-renderer-chapters-mjs) (`imports renderFooter`) · [columns.mjs](#file-desktop-renderer-columns-mjs) (`imports caretHome, columnClick, startColumn`) · [context-links.mjs](#file-desktop-renderer-context-links-mjs) (`imports addToContext, contextSection`) · [document.mjs](#file-desktop-renderer-document-mjs) (`imports appendRun, colourOf, colourRuns, cursorOffset, inputEffect, isBlank, length, linkUrl, newBlock, offsetWhere, pasteLines, placeCursor, readRuns, renderMath, selectAcross, selectionFor, splitRuns, textColours, writeRuns`) · [history.mjs](#file-desktop-renderer-history-mjs) (`imports History, apply, capture, diff, pageOf`) · [keys.mjs](#file-desktop-renderer-keys-mjs) (`imports actionOf, behaviourNow, configureKeys, hint, layoutHeld`) · [layout.mjs](#file-desktop-renderer-layout-mjs) (`imports capPanel, paintLayout, paintPanelSize, spanFor, spanOf, startOf`) · [lists.mjs](#file-desktop-renderer-lists-mjs) (`imports branches, levelOf, paintBranches`) · [moves.mjs](#file-desktop-renderer-moves-mjs) (`imports installMoves`) · [outlines.mjs](#file-desktop-renderer-outlines-mjs) (`imports installOutlines`) · [page-blocks.mjs](#file-desktop-renderer-page-blocks-mjs) (`imports estimateTableHeight, estimateTableWidth, indentItems, installTables, measureTable, newTable, renderTable, tableEntries`) · [page-wheel.mjs](#file-desktop-renderer-page-wheel-mjs) (`imports wheelTurner, wheelPixels, wheelIsTaken`) · [panel-anchor.mjs](#file-desktop-renderer-panel-anchor-mjs) (`imports anchorPlacement, passageAt`) · [panels.mjs](#file-desktop-renderer-panels-mjs) (`imports definitions, sourceEvent, subscribe`) · [pointing.mjs](#file-desktop-renderer-pointing-mjs) (`imports pointing`) · [resize.mjs](#file-desktop-renderer-resize-mjs) (`imports attachHeightResize, attachResize, placeHandle`) · [scrollbar.mjs](#file-desktop-renderer-scrollbar-mjs) (`imports attachScrollbar, scrollbarOf`) · [search.mjs](#file-desktop-renderer-search-mjs) (`imports installSearch`) · [settings.mjs](#file-desktop-renderer-settings-mjs) (`imports openSettings, settingsEvent`) · [settle.mjs](#file-desktop-renderer-settle-mjs) (`imports settle`) · [spelling.mjs](#file-desktop-renderer-spelling-mjs) (`imports wordAt`) · [theme.mjs](#file-desktop-renderer-theme-mjs) (`imports applyTheme`) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports button, buttonRole, call, commandList, copySelection, copyText, element, form, get, listItem, markArrived, notice`) · [voice-log.mjs](#file-desktop-renderer-voice-log-mjs) (`imports applyVoiceShape, voiceShape, voiceSize`) · [voice-wrap.mjs](#file-desktop-renderer-voice-wrap-mjs) (`imports wrapAround, wrapNodes`) · [voice.mjs](#file-desktop-renderer-voice-mjs) (`imports SHOW_LEVELS`)
- Referenced by [design.test.mjs](#file-desktop-renderer-design-test-mjs) (file reference) · [index.html](#file-desktop-renderer-index-html) (loads) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-renderer-mcp-settings-mjs"></a>

**[mcp-settings.mjs](../desktop/renderer/mcp-settings.mjs)** — Settings, MCP: the external MCP servers Adam uses, and Settings, Sharing: what Adam itself shares with outside MCP clients and which clients may connect.

- Exports `mcpPane`, `sharingPane`
- Uses or references [host/mcp-servers.cjs](#file-desktop-host-mcp-servers-cjs) (`calls mcp.add`, `calls mcp.connect`, `calls mcp.disconnect`, `calls mcp.remove`, `calls mcp.servers`, `calls mcp.update`) · [host/sharing.cjs](#file-desktop-host-sharing-cjs) (`calls sharing.addClient`, `calls sharing.read`, `calls sharing.revoke`, `calls sharing.rotate`, `calls sharing.setHttp`, `calls sharing.setScope`, `calls sharing.updateClient`) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports button, call, commandList, copyText, element, notice`)
- Referenced by [settings.mjs](#file-desktop-renderer-settings-mjs) (`imports mcpPane, sharingPane`)

<a id="file-desktop-renderer-media-mjs"></a>

**[media.mjs](../desktop/renderer/media.mjs)** — Implements browser audio capture, realtime and pipeline calls, turn detection and timing measurements.

- Exports `wireLabel`, `wireStage`, `Timing`, `numbersOnly`, `AudioCall`, `DETECT`, `TurnDetector`, `PipelineCall`
- Referenced by [dev/measure-startup-cache.cjs](#file-desktop-dev-measure-startup-cache-cjs) (file path) · [media.test.mjs](#file-desktop-renderer-media-test-mjs) (`imports TurnDetector, DETECT`) · [voice.mjs](#file-desktop-renderer-voice-mjs) (`imports AudioCall, PipelineCall, wireLabel`)

<a id="file-desktop-renderer-media-test-mjs"></a>

**[media.test.mjs](../desktop/renderer/media.test.mjs)** — Exercises 2 named cases. Examples include “a turn starts on speech that lasts and ends on a pause, not on a click or a breath between words” and “while the assistant speaks it takes more to start a turn, and a turn with no pause still ends”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [media.mjs](#file-desktop-renderer-media-mjs) (`imports TurnDetector, DETECT`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-models-mjs"></a>

**[models.mjs](../desktop/renderer/models.mjs)** — The Models settings pane: which provider and model each role runs on, and for every provider what it needs before it can answer (sign-in, CLI, key), with a live status, a model list and a test.

- Exports `modelsPane`
- Uses or references [host/cache-metrics.cjs](#file-desktop-host-cache-metrics-cjs) (`calls cache.metrics`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls models.list`, `calls models.login`, `calls models.read`, `calls models.save`, `calls models.status`, `calls models.test`) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports button, call, commandList, element, notice`)
- Referenced by [settings.mjs](#file-desktop-renderer-settings-mjs) (`imports modelsPane`) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-renderer-moves-mjs"></a>

**[moves.mjs](../desktop/renderer/moves.mjs)** — Connects drag interactions to block, panel, page and chapter moves.

- Exports `installMoves`
- Uses or references [host/books-commands.cjs](#file-desktop-host-books-commands-cjs) (`calls chapter.move`, `calls page.move`) · [chapters.mjs](#file-desktop-renderer-chapters-mjs) (`imports baseRevision, openChapterList`) · [document.mjs](#file-desktop-renderer-document-mjs) (`imports isBlank, newBlock`) · [drag.mjs](#file-desktop-renderer-drag-mjs) (`imports insertionIndex, installDrag, moveIndex`) · [keys.mjs](#file-desktop-renderer-keys-mjs) (`imports layoutHeld`) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports call, get, notice`)
- Referenced by [main.mjs](#file-desktop-renderer-main-mjs) (`imports installMoves`)

<a id="file-desktop-renderer-naming-mjs"></a>

**[naming.mjs](../desktop/renderer/naming.mjs)** — Naming in place, with no dialog: a name on screen (the chapter selector, the book control, an entry of a menu) turns into a text field holding it.

- Exports `cleanName`, `nameInPlace`
- Uses or references [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports element, notice`)
- Referenced by [books.mjs](#file-desktop-renderer-books-mjs) (`imports nameInPlace`) · [chapters.mjs](#file-desktop-renderer-chapters-mjs) (`imports nameInPlace`)

<a id="file-desktop-renderer-outlines-mjs"></a>

**[outlines.mjs](../desktop/renderer/outlines.mjs)** — Holding Ctrl shows the canvas's layout containers: the page area, the columns with the gaps between them, and the panels; and what can be moved by Ctrl-dragging it (blocks, panel headers, page numbers, chapters in the chapter list; drag.mjs, moves.mjs) shows it can be grabbed.

- Exports `installOutlines`
- Uses or references [keys.mjs](#file-desktop-renderer-keys-mjs) (`imports isLayoutKey, layoutHeld`) · [layout.mjs](#file-desktop-renderer-layout-mjs) (`imports ADJUSTERS, adjust`)
- Referenced by [main.mjs](#file-desktop-renderer-main-mjs) (`imports installOutlines`)

<a id="file-desktop-renderer-page-blocks-mjs"></a>

**[page-blocks.mjs](../desktop/renderer/page-blocks.mjs)** — What the page's blocks do beyond running text: list items that nest (Tab, Shift+Tab) and tables.

- Exports `indentItems`, `CELL_MEASURE_EM`, `renderTable`, `estimateTableWidth`, `estimateTableHeight`, `measureTable`, `installTables`, `tableEntries`, `newTable`
- Uses or references [lists.mjs](#file-desktop-renderer-lists-mjs) (`imports levelOf, nextLevel`)
- Referenced by [main.mjs](#file-desktop-renderer-main-mjs) (`imports estimateTableHeight, estimateTableWidth, indentItems, installTables, measureTable, newTable, renderTable, tableEntries`)

<a id="file-desktop-renderer-page-wheel-mjs"></a>

**[page-wheel.mjs](../desktop/renderer/page-wheel.mjs)** — Turning pages with the wheel: over a part of the page that does not scroll, a wheel notch down goes to the next page and a notch up to the one before.

- Exports `NOTCH`, `REST_MS`, `GAP_MS`, `wheelTurner`, `wheelPixels`, `wheelIsTaken`
- Referenced by [main.mjs](#file-desktop-renderer-main-mjs) (`imports wheelTurner, wheelPixels, wheelIsTaken`) · [page-wheel.test.mjs](#file-desktop-renderer-page-wheel-test-mjs) (`imports wheelTurner, wheelIsTaken, wheelPixels`)

<a id="file-desktop-renderer-page-wheel-test-mjs"></a>

**[page-wheel.test.mjs](../desktop/renderer/page-wheel.test.mjs)** — Exercises 5 named cases. Examples include “one mouse notch turns one page, either way” and “a trackpad swipe turns one page: small deltas add up, and its inertia turns no more”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [page-wheel.mjs](#file-desktop-renderer-page-wheel-mjs) (`imports wheelTurner, wheelIsTaken, wheelPixels`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-panel-anchor-mjs"></a>

**[panel-anchor.mjs](../desktop/renderer/panel-anchor.mjs)** — Translates between a panel’s placement in the projected view and its anchor in chapter content.

- Exports `passageAt`, `anchorPlacement`
- Uses or references [chapter-flow.mjs](#file-desktop-renderer-chapter-flow-mjs) (`imports locateOffset, passagePoint`)
- Referenced by [host/chapter-blocks.test.cjs](#file-desktop-host-chapter-blocks-test-cjs) (`imports anchorPlacement`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`imports anchorPlacement`) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports anchorPlacement, passageAt`)

<a id="file-desktop-renderer-panels-mjs"></a>

**[panels.mjs](../desktop/renderer/panels.mjs)** — Builds the panels displayed on a page and connects their views to source updates.

- Exports `catalog`, `sourceEntries`, `subscribe`, `sourceEvent`, `FRAME_STYLES`, `definitions`
- Uses or references [host/browser-recordings.cjs](#file-desktop-host-browser-recordings-cjs) (`calls browser.keepBrowser`, `calls browser.record`, `calls browser.stopRecording`) · [host/shell.cjs](#file-desktop-host-shell-cjs) (`calls shell.decide`, `calls shell.keep`, `calls shell.resize`, `calls shell.stop`, `calls shell.view`, `calls shell.write`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls agent.status`, `calls browser.bounds`, `calls browser.close`, `calls browser.console`, `calls browser.credentials`, `calls browser.devtools`, `calls browser.network`, `calls browser.open`, `calls browser.sessions`, `calls browser.signIn`, `calls sources.list`, `calls sources.snapshot`, `calls terminal.open`, `calls terminal.read`, `calls terminal.resize`, `calls terminal.stop`, `calls terminal.write`) · [address.mjs](#file-desktop-renderer-address-mjs) (`imports webAddress`) · [classes.css](#file-desktop-renderer-classes-css) (file reference) · [frame.css](#file-desktop-renderer-frame-css) (file reference) · [layout.mjs](#file-desktop-renderer-layout-mjs) (`imports frameHeight`) · [lists.mjs](#file-desktop-renderer-lists-mjs) (`imports branches, paintBranches`) · [projection.mjs](#file-desktop-renderer-projection-mjs) (`imports createProjection, projectionRequest`) · [scrollbar.mjs](#file-desktop-renderer-scrollbar-mjs) (`imports attachScrollbar`) · [subscriptions.mjs](#file-desktop-renderer-subscriptions-mjs) (`imports openSubscription, supported`) · [theme.mjs](#file-desktop-renderer-theme-mjs) (`imports currentTheme, onTheme, styleText, themeClasses`) · [tokens.css](#file-desktop-renderer-tokens-css) (file reference) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports button, call, commandList, element, markUpdated, notice, tokenValue`) · [voice.mjs](#file-desktop-renderer-voice-mjs) (`imports voiceView`)
- Referenced by [design.test.mjs](#file-desktop-renderer-design-test-mjs) (file reference) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports definitions, sourceEvent, subscribe`)

<a id="file-desktop-renderer-pointing-mjs"></a>

**[pointing.mjs](../desktop/renderer/pointing.mjs)** — Pointing: what the voice assistant (or a helper) is pointing out on the page, kept marked for as long as it is being talked about.

- Exports `TIMING`, `pointingMachine`, `pointing`
- Referenced by [main.mjs](#file-desktop-renderer-main-mjs) (`imports pointing`) · [pointing.test.mjs](#file-desktop-renderer-pointing-test-mjs) (`imports pointingMachine, TIMING`) · [voice.mjs](#file-desktop-renderer-voice-mjs) (`imports pointing`)

<a id="file-desktop-renderer-pointing-test-mjs"></a>

**[pointing.test.mjs](../desktop/renderer/pointing.test.mjs)** — Exercises 5 named cases. Examples include “pointed at with nothing said, a thing is held for a while and then let go” and “it is held while the voice speaks about it and a moment after, through the gaps between words”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [pointing.mjs](#file-desktop-renderer-pointing-mjs) (`imports pointingMachine, TIMING`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-projection-mjs"></a>

**[projection.mjs](../desktop/renderer/projection.mjs)** — A source projection kept current from subscription frames (snapshot, event, checkpoint, reset, revoked), as the host delivers them.

- Exports `createProjection`, `projectionRequest`
- Referenced by [panels.mjs](#file-desktop-renderer-panels-mjs) (`imports createProjection, projectionRequest`) · [projection.test.mjs](#file-desktop-renderer-projection-test-mjs) (`imports createProjection, projectionRequest`)

<a id="file-desktop-renderer-projection-test-mjs"></a>

**[projection.test.mjs](../desktop/renderer/projection.test.mjs)** — Exercises 2 named cases. Examples include “a projection applies snapshot, changes, status, checkpoint, reset and revoked” and “projectionRequest asks for a snapshot or a resume”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [projection.mjs](#file-desktop-renderer-projection-mjs) (`imports createProjection, projectionRequest`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-resize-mjs"></a>

**[resize.mjs](../desktop/renderer/resize.mjs)** — Column-snapped resizing: every panel in a column has a handle on one side edge.

- Exports `placeHandle`, `attachResize`, `attachHeightResize`
- Uses or references [keys.mjs](#file-desktop-renderer-keys-mjs) (`imports layoutHeld, layoutKeyName`) · [layout.mjs](#file-desktop-renderer-layout-mjs) (`imports ADJUSTERS, MAX_SPAN, draggedHeight, resizedStart, snapSpan`)
- Referenced by [main.mjs](#file-desktop-renderer-main-mjs) (`imports attachHeightResize, attachResize, placeHandle`)

<a id="file-desktop-renderer-scope-mjs"></a>

**[scope.mjs](../desktop/renderer/scope.mjs)** — Draws and animates the voice widget’s audio line and listening eye.

- Exports `drawScope`, `lineDriver`
- Uses or references [voice-eye.mjs](#file-desktop-renderer-voice-eye-mjs) (`imports drawEye, eyeMachine, fade, prepare, pupilToward, tokenRgb`)
- Referenced by [voice.mjs](#file-desktop-renderer-voice-mjs) (`imports lineDriver`)

<a id="file-desktop-renderer-scrollbar-mjs"></a>

**[scrollbar.mjs](../desktop/renderer/scrollbar.mjs)** — The scrollbar component: one track for any scrollable area, drawn as a stack of short horizontal bars (segments) when the theme shows it, with the segments of the part in view lit.

- Exports `segmentCount`, `litSegments`, `positionFor`, `segmentAt`, `valueNow`, `keyPosition`, `atEnd`, `attachScrollbar`, `scrollbarOf`
- Referenced by [books.mjs](#file-desktop-renderer-books-mjs) (`imports attachScrollbar`) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports attachScrollbar, scrollbarOf`) · [panels.mjs](#file-desktop-renderer-panels-mjs) (`imports attachScrollbar`) · [scrollbar.test.mjs](#file-desktop-renderer-scrollbar-test-mjs) (`imports atEnd, keyPosition, litSegments, positionFor, segmentAt, segmentCount, valueNow`) · [search.mjs](#file-desktop-renderer-search-mjs) (`imports attachScrollbar`) · [settings.mjs](#file-desktop-renderer-settings-mjs) (`imports attachScrollbar`) · [voice.mjs](#file-desktop-renderer-voice-mjs) (`imports attachScrollbar`)

<a id="file-desktop-renderer-scrollbar-test-mjs"></a>

**[scrollbar.test.mjs](../desktop/renderer/scrollbar.test.mjs)** — Exercises 5 named cases. Examples include “a track holds one segment per pitch, within bounds” and “the lit segments cover the part in view and move with the scroll”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [scrollbar.mjs](#file-desktop-renderer-scrollbar-mjs) (`imports atEnd, keyPosition, litSegments, positionFor, segmentAt, segmentCount, valueNow`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-search-mjs"></a>

**[search.mjs](../desktop/renderer/search.mjs)** — Workspace search: Ctrl+F (Cmd+F) opens a bar over the page and finds text on every page, headings and body alike, through the host's canvas.search; choosing a result opens its page through canvas.goto, which scrolls to the block and highlights it.

- Exports `markWords`, `installSearch`
- Uses or references [host/canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.goto`, `calls canvas.search`) · [keys.mjs](#file-desktop-renderer-keys-mjs) (`imports actionOf`) · [scrollbar.mjs](#file-desktop-renderer-scrollbar-mjs) (`imports attachScrollbar`) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports call, element`)
- Referenced by [design.test.mjs](#file-desktop-renderer-design-test-mjs) (file reference) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports installSearch`) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-renderer-settings-mjs"></a>

**[settings.mjs](../desktop/renderer/settings.mjs)** — The settings dialog behind the cog.

- Exports `settingsEvent`, `openSettings`
- Uses or references [host/access.cjs](#file-desktop-host-access-cjs) (`calls access.report`) · [host/api.cjs](#file-desktop-host-api-cjs) (`calls api.approve`, `calls api.list`, `calls api.remove`, `calls program.enable`, `calls program.remove`, `calls program.run`) · [host/connections.cjs](#file-desktop-host-connections-cjs) (`calls connections.approve`, `calls connections.disconnect`, `calls connections.list`, `calls connections.reconnect`, `calls connections.remove`) · [host/shell.cjs](#file-desktop-host-shell-cjs) (`calls shell.show`) · [host/themes.cjs](#file-desktop-host-themes-cjs) (`calls theme.approve`, `calls theme.decline`, `calls theme.list`, `calls theme.read`) · [host/triggers.cjs](#file-desktop-host-triggers-cjs) (`calls trigger.enable`, `calls trigger.list`, `calls trigger.remove`, `calls trigger.save`) · [host/voice-memory.cjs](#file-desktop-host-voice-memory-cjs) (`calls memory.clear`, `calls memory.forget`, `calls memory.summary`) · [host/wallet.cjs](#file-desktop-host-wallet-cjs) (`calls wallet.list`, `calls wallet.options`, `calls wallet.remove`, `calls wallet.save`, `calls wallet.setOptions`) · [host/workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`calls workspace.config`, `calls workspace.configure`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls dev.rehearse`, `calls models.list`, `calls models.read`, `calls models.save`, `calls permissions.read`, `calls permissions.set`, `calls sessions.host.add`, `calls sessions.host.remove`, `calls sessions.host.wake`, `calls sessions.hosts`) · [desktop/preload.cjs](#file-desktop-preload-cjs) (`bridge voice.saveSettings`, `bridge voice.settings`) · [keys.mjs](#file-desktop-renderer-keys-mjs) (`imports ACTIONS, DEFAULT_KEYS, MAX_BINDINGS, actionFor, bindingOf, isMac, layoutKeyName, refusal, resolveKeys, shown`) · [libraries-pane.mjs](#file-desktop-renderer-libraries-pane-mjs) (`imports librariesPane`) · [mcp-settings.mjs](#file-desktop-renderer-mcp-settings-mjs) (`imports mcpPane, sharingPane`) · [models.mjs](#file-desktop-renderer-models-mjs) (`imports modelsPane`) · [scrollbar.mjs](#file-desktop-renderer-scrollbar-mjs) (`imports attachScrollbar`) · [spelling.mjs](#file-desktop-renderer-spelling-mjs) (`imports languageName`) · [theme.mjs](#file-desktop-renderer-theme-mjs) (`imports DEFAULT_THEME`) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports button, call, commandList, element, get, notice`)
- Referenced by [design.test.mjs](#file-desktop-renderer-design-test-mjs) (file reference) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports openSettings, settingsEvent`) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-renderer-settle-mjs"></a>

**[settle.mjs](../desktop/renderer/settle.mjs)** — What the window does when the host refuses a save for a reason other than a newer revision (a document the host will not take as it is).

- Exports `settle`
- Referenced by [main.mjs](#file-desktop-renderer-main-mjs) (`imports settle`) · [settle.test.mjs](#file-desktop-renderer-settle-test-mjs) (`imports settle`)

<a id="file-desktop-renderer-settle-test-mjs"></a>

**[settle.test.mjs](../desktop/renderer/settle.test.mjs)** — Exercises 4 named cases. Examples include “each waiting change is saved on its own: what the host takes is kept, what it refuses is given up” and “a change saved by somebody else in between is kept, and the waiting change goes on top of it”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [settle.mjs](#file-desktop-renderer-settle-mjs) (`imports settle`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-spelling-mjs"></a>

**[spelling.mjs](../desktop/renderer/spelling.mjs)** — Spelling in the page menu: the word under a right-click, as text offsets, for the spell checker to judge and a suggestion to replace.

- Exports `wordAt`, `languageName`
- Referenced by [main.mjs](#file-desktop-renderer-main-mjs) (`imports wordAt`) · [settings.mjs](#file-desktop-renderer-settings-mjs) (`imports languageName`) · [spelling.test.mjs](#file-desktop-renderer-spelling-test-mjs) (`imports languageName, wordAt`)

<a id="file-desktop-renderer-spelling-test-mjs"></a>

**[spelling.test.mjs](../desktop/renderer/spelling.test.mjs)** — Exercises 4 named cases. Examples include “the word under a click, by offset” and “apostrophes and hyphens belong to a word only inside it”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [spelling.mjs](#file-desktop-renderer-spelling-mjs) (`imports languageName, wordAt`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-subscriptions-mjs"></a>

**[subscriptions.mjs](../desktop/renderer/subscriptions.mjs)** — Subscriptions from the host arrive as MessagePorts: the host answers `adam.subscribe` with an id and transfers a port carrying that id.

- Exports `PENDING_LIMIT`, `holdPort`, `supported`, `openSubscription`
- Uses or references [desktop/preload.cjs](#file-desktop-preload-cjs) (`bridge adam.subscribe`, `bridge adam.unsubscribe`)
- Referenced by [panels.mjs](#file-desktop-renderer-panels-mjs) (`imports openSubscription, supported`) · [subscriptions.test.mjs](#file-desktop-renderer-subscriptions-test-mjs) (`imports PENDING_LIMIT, holdPort`)

<a id="file-desktop-renderer-subscriptions-test-mjs"></a>

**[subscriptions.test.mjs](../desktop/renderer/subscriptions.test.mjs)** — Exercises 2 named cases. Examples include “a waiting port is kept under its id; a second one for the id takes its place” and “past the limit the port that waited longest is closed and let go”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [subscriptions.mjs](#file-desktop-renderer-subscriptions-mjs) (`imports PENDING_LIMIT, holdPort`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-theme-mjs"></a>

**[theme.mjs](../desktop/renderer/theme.mjs)** — The theme in effect (DESIGN.md, "Theme contract"): its stylesheet goes in after the app's own, and <html> carries theme-<name> and density-<density>.

- Exports `DEFAULT_THEME`, `currentTheme`, `themeClasses`, `styleText`, `onTheme`, `applyTheme`
- Uses or references [host/themes.cjs](#file-desktop-host-themes-cjs) (`calls theme.read`) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports call`)
- Referenced by [main.mjs](#file-desktop-renderer-main-mjs) (`imports applyTheme`) · [panels.mjs](#file-desktop-renderer-panels-mjs) (`imports currentTheme, onTheme, styleText, themeClasses`) · [settings.mjs](#file-desktop-renderer-settings-mjs) (`imports DEFAULT_THEME`) · [theme.test.mjs](#file-desktop-renderer-theme-test-mjs) (`imports styleText`)

<a id="file-desktop-renderer-theme-test-mjs"></a>

**[theme.test.mjs](../desktop/renderer/theme.test.mjs)** — Exercises 3 named cases. Examples include “no text can close the style element it is written into” and “ordinary stylesheets are left as they are”.

- External imports `node:test`, `node:assert/strict`, `node:module`
- Uses or references [host/widget-frame.cjs](#file-desktop-host-widget-frame-cjs) (file reference) · [desktop/preload.cjs](#file-desktop-preload-cjs) (`bridge adam.call`) · [theme.mjs](#file-desktop-renderer-theme-mjs) (`imports styleText`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-tokens-css"></a>

**[tokens.css](../desktop/renderer/tokens.css)** — Defines shared design tokens for colour, typography, spacing and motion.

- Referenced by [host/style-classes.cjs](#file-desktop-host-style-classes-cjs) (widget frame stylesheet) · [host/text-colours.cjs](#file-desktop-host-text-colours-cjs) (file path, reads colour tokens) · [design.test.mjs](#file-desktop-renderer-design-test-mjs) (file reference) · [index.html](#file-desktop-renderer-index-html) (loads) · [panels.mjs](#file-desktop-renderer-panels-mjs) (file reference)

<a id="file-desktop-renderer-ui-mjs"></a>

**[ui.mjs](../desktop/renderer/ui.mjs)** — Provides shared DOM controls, forms, notices, clipboard helpers and the renderer’s workspace call function.

- Exports `get`, `call`, `element`, `listItem`, `buttonRole`, `commandList`, `button`, `copyText`, `copySelection`, `notice`, `form`, `tokenValue`, `markUpdated`, `markArrived`
- Uses or references [desktop/preload.cjs](#file-desktop-preload-cjs) (`bridge adam.call`, `bridge frame.copy`) · [attention.mjs](#file-desktop-renderer-attention-mjs) (`imports attention`)
- Referenced by [books.mjs](#file-desktop-renderer-books-mjs) (`imports button, call, commandList, element, form, get, notice`) · [chapters.mjs](#file-desktop-renderer-chapters-mjs) (`imports button, call, form, get, notice`) · [context-links.mjs](#file-desktop-renderer-context-links-mjs) (`imports call, notice`) · [document.mjs](#file-desktop-renderer-document-mjs) (`imports element`) · [libraries-pane.mjs](#file-desktop-renderer-libraries-pane-mjs) (`imports button, call, commandList, element`) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports button, buttonRole, call, commandList, copySelection, copyText, element, form, get, listItem, markArrived, notice`) · [mcp-settings.mjs](#file-desktop-renderer-mcp-settings-mjs) (`imports button, call, commandList, copyText, element, notice`) · [models.mjs](#file-desktop-renderer-models-mjs) (`imports button, call, commandList, element, notice`) · [moves.mjs](#file-desktop-renderer-moves-mjs) (`imports call, get, notice`) · [naming.mjs](#file-desktop-renderer-naming-mjs) (`imports element, notice`) · [panels.mjs](#file-desktop-renderer-panels-mjs) (`imports button, call, commandList, element, markUpdated, notice, tokenValue`) · [search.mjs](#file-desktop-renderer-search-mjs) (`imports call, element`) · [settings.mjs](#file-desktop-renderer-settings-mjs) (`imports button, call, commandList, element, get, notice`) · [theme.mjs](#file-desktop-renderer-theme-mjs) (`imports call`) · [voice.mjs](#file-desktop-renderer-voice-mjs) (`imports call, element, notice`)

<a id="file-desktop-renderer-voice-eye-mjs"></a>

**[voice-eye.mjs](../desktop/renderer/voice-eye.mjs)** — The listening eye: what the voice widget's line does between the assistant's words.

- Exports `TIMING`, `eyeMachine`, `eyeGeometry`, `lidAt`, `pupilRadius`, `pupilToward`, `pupilAt`, `drawEye`, `prepare`, `tokenRgb`, `fade`
- Referenced by [scope.mjs](#file-desktop-renderer-scope-mjs) (`imports drawEye, eyeMachine, fade, prepare, pupilToward, tokenRgb`) · [voice-eye.test.mjs](#file-desktop-renderer-voice-eye-test-mjs) (`imports TIMING, eyeGeometry, eyeMachine, lidAt, pupilAt, pupilToward`) · [voice.mjs](#file-desktop-renderer-voice-mjs) (`imports TIMING`)

<a id="file-desktop-renderer-voice-eye-test-mjs"></a>

**[voice-eye.test.mjs](../desktop/renderer/voice-eye.test.mjs)** — Exercises 13 named cases. Examples include “no call: the line lies flat with its dot, and stays still” and “speaking, settling to the flat line, then the lids part into the eye”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [voice-eye.mjs](#file-desktop-renderer-voice-eye-mjs) (`imports TIMING, eyeGeometry, eyeMachine, lidAt, pupilAt, pupilToward`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-voice-levels-test-mjs"></a>

**[voice-levels.test.mjs](../desktop/renderer/voice-levels.test.mjs)** — Exercises 1 named cases. Examples include “replies, errors and prompts are essential; progress is status; the rest is debug”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [voice.mjs](#file-desktop-renderer-voice-mjs) (`imports dynamic import`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-voice-log-mjs"></a>

**[voice-log.mjs](../desktop/renderer/voice-log.mjs)** — The voice widget's log: the shape it hangs in under the circle, and whether it follows new lines.

- Exports `voiceSize`, `voiceShape`, `applyVoiceShape`, `atEnd`, `follower`
- Referenced by [design.test.mjs](#file-desktop-renderer-design-test-mjs) (file reference) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports applyVoiceShape, voiceShape, voiceSize`) · [voice-log.test.mjs](#file-desktop-renderer-voice-log-test-mjs) (`imports atEnd, follower, voiceShape, voiceSize`) · [voice.mjs](#file-desktop-renderer-voice-mjs) (`imports follower`)

<a id="file-desktop-renderer-voice-log-test-mjs"></a>

**[voice-log.test.mjs](../desktop/renderer/voice-log.test.mjs)** — Exercises 2 named cases. Examples include “the widget is sized by the window and the log hangs below the circle” and “the log follows new lines until the reader scrolls back”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [voice-log.mjs](#file-desktop-renderer-voice-log-mjs) (`imports atEnd, follower, voiceShape, voiceSize`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-voice-state-mjs"></a>

**[voice-state.mjs](../desktop/renderer/voice-state.mjs)** — Tracks call, input, output and helper-work state and derives the status shown by the voice widget.

- Exports `TIMING`, `STAGES`, `WORK`, `voiceState`, `published`, `sessionWork`
- Referenced by [voice-state.test.mjs](#file-desktop-renderer-voice-state-test-mjs) (`imports voiceState, published, sessionWork, TIMING`) · [voice.mjs](#file-desktop-renderer-voice-mjs) (`imports voiceState, published, sessionWork`)

<a id="file-desktop-renderer-voice-state-test-mjs"></a>

**[voice-state.test.mjs](../desktop/renderer/voice-state.test.mjs)** — Exercises 11 named cases. Examples include “no call: nothing is heard, and a call that ends forgets everything” and “once the service reports speech, sound alone is only sound: a cough is let go”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [voice-state.mjs](#file-desktop-renderer-voice-state-mjs) (`imports voiceState, published, sessionWork, TIMING`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-voice-wrap-mjs"></a>

**[voice-wrap.mjs](../desktop/renderer/voice-wrap.mjs)** — Text wrapping around the voice widget.

- Exports `outlineOf`, `columnFloat`, `measure`, `wrapNodes`, `wrapAround`
- Referenced by [main.mjs](#file-desktop-renderer-main-mjs) (`imports wrapAround, wrapNodes`) · [voice-wrap.test.mjs](#file-desktop-renderer-voice-wrap-test-mjs) (`imports columnFloat, outlineOf`)

<a id="file-desktop-renderer-voice-wrap-test-mjs"></a>

**[voice-wrap.test.mjs](../desktop/renderer/voice-wrap.test.mjs)** — Exercises 4 named cases. Examples include “a column loses only what the circle takes of it, line by line” and “the stem joins the shape down to its foot”.

- External imports `node:test`, `node:assert/strict`
- Uses or references [voice-wrap.mjs](#file-desktop-renderer-voice-wrap-mjs) (`imports columnFloat, outlineOf`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-renderer-voice-mjs"></a>

**[voice.mjs](../desktop/renderer/voice.mjs)** — Renders the voice control and activity log, starts and stops calls, and reflects host and media events in the UI.

- Exports `SHOW_LEVELS`, `lineLevel`, `voiceView`
- Uses or references [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls voice.status`) · [desktop/preload.cjs](#file-desktop-preload-cjs) (`bridge voice.account`, `bridge voice.login`, `bridge voice.observe`, `bridge voice.onEvent`, `bridge voice.settings`, `bridge voice.start`, `bridge voice.stop`) · [attention.mjs](#file-desktop-renderer-attention-mjs) (`imports attention, rank`) · [keys.mjs](#file-desktop-renderer-keys-mjs) (`imports behaviourNow, hint, holdAction, onKeysChanged`) · [media.mjs](#file-desktop-renderer-media-mjs) (`imports AudioCall, PipelineCall, wireLabel`) · [pointing.mjs](#file-desktop-renderer-pointing-mjs) (`imports pointing`) · [scope.mjs](#file-desktop-renderer-scope-mjs) (`imports lineDriver`) · [scrollbar.mjs](#file-desktop-renderer-scrollbar-mjs) (`imports attachScrollbar`) · [ui.mjs](#file-desktop-renderer-ui-mjs) (`imports call, element, notice`) · [voice-eye.mjs](#file-desktop-renderer-voice-eye-mjs) (`imports TIMING`) · [voice-log.mjs](#file-desktop-renderer-voice-log-mjs) (`imports follower`) · [voice-state.mjs](#file-desktop-renderer-voice-state-mjs) (`imports voiceState, published, sessionWork`)
- Referenced by [design.test.mjs](#file-desktop-renderer-design-test-mjs) (file reference) · [main.mjs](#file-desktop-renderer-main-mjs) (`imports SHOW_LEVELS`) · [panels.mjs](#file-desktop-renderer-panels-mjs) (`imports voiceView`) · [voice-levels.test.mjs](#file-desktop-renderer-voice-levels-test-mjs) (`imports dynamic import`)

### desktop/renderer/themes

<a id="file-desktop-renderer-themes-1930s-css"></a>

**[1930s.css](../desktop/renderer/themes/1930s.css)** — Theme "1930s": a printed book of the 1930s, in the dark (DESIGN.md, "Theme contract").

- Uses or references [OFL-1930s.txt](#file-desktop-renderer-themes-ofl-1930s-txt) (font license) · [OFL-Caladea.txt](#file-desktop-renderer-themes-ofl-caladea-txt) (font license)
- Referenced by [host/themes.cjs](#file-desktop-host-themes-cjs) (built-in theme lookup)

<a id="file-desktop-renderer-themes-ofl-1930s-txt"></a>

**[OFL-1930s.txt](../desktop/renderer/themes/OFL-1930s.txt)** — Font attribution and SIL Open Font License terms for the bundled typeface.

- Referenced by [README.md](#file-readme-md) (links) · [1930s.css](#file-desktop-renderer-themes-1930s-css) (font license)
- Read or invoked by Redistributors reviewing license terms.

<a id="file-desktop-renderer-themes-ofl-caladea-txt"></a>

**[OFL-Caladea.txt](../desktop/renderer/themes/OFL-Caladea.txt)** — Font attribution and SIL Open Font License terms for the bundled typeface.

- Referenced by [README.md](#file-readme-md) (links) · [1930s.css](#file-desktop-renderer-themes-1930s-css) (font license)
- Read or invoked by Redistributors reviewing license terms.

<a id="file-desktop-renderer-themes-dark-css"></a>

**[dark.css](../desktop/renderer/themes/dark.css)** — Theme "dark": the default look of Adam.

- Referenced by [host/themes.cjs](#file-desktop-host-themes-cjs) (built-in theme lookup)

<a id="file-desktop-renderer-themes-plain-css"></a>

**[plain.css](../desktop/renderer/themes/plain.css)** — Theme "plain": a deliberately different, plain test theme (DESIGN.md, "Theme contract"):

- Referenced by [host/themes.cjs](#file-desktop-host-themes-cjs) (built-in theme lookup)

### desktop/runtime

<a id="file-desktop-runtime-platforms-md"></a>

**[PLATFORMS.md](../desktop/runtime/PLATFORMS.md)** — Processes and terminals on Linux and Windows.

- Uses or references [host/PLATFORMS.md](#file-desktop-host-platforms-md) (mentions path) · [host/processes.cjs](#file-desktop-host-processes-cjs) (mentions path) · [runtime/win/build.cjs](#file-desktop-runtime-win-build-cjs) (mentions path)
- Referenced by [README.md](#file-readme-md) (links) · [desktop/README.md](#file-desktop-readme-md) (links) · [host/PLATFORMS.md](#file-desktop-host-platforms-md) (mentions path)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-runtime-guard-py"></a>

**[guard.py](../desktop/runtime/guard.py)** — The process guard: the kernel's half of the process law (desktop/host/processes.cjs).

- Referenced by [runtime/platform/posix.cjs](#file-desktop-runtime-platform-posix-cjs) (Python fallback)

<a id="file-desktop-runtime-platform-test-mjs"></a>

**[platform.test.mjs](../desktop/runtime/platform.test.mjs)** — Exercises 11 named cases. Examples include “the platform is chosen in one place and has both interfaces” and “Windows arguments survive the C runtime's splitting: spaces, quotes, backslashes, empty ones”.

- External imports `node:assert/strict`, `node:events`, `node:test`, `node:module`
- Uses or references [runtime/platform/index.cjs](#file-desktop-runtime-platform-index-cjs) (`imports platform`) · [runtime/platform/windows-command.cjs](#file-desktop-runtime-platform-windows-command-cjs) (`imports command`) · [runtime/platform/windows.cjs](#file-desktop-runtime-platform-windows-cjs) (`imports createWindows`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-runtime-runtime-test-mjs"></a>

**[runtime.test.mjs](../desktop/runtime/runtime.test.mjs)** — Exercises 4 named cases. Examples include “PTY handles measured resize, command echo, bounded replay, and explicit stop” and “stopping a shell ends its whole tree: background jobs, nohup and a setsid double fork”.

- External imports `node:assert/strict`, `node:events`, `node:timers/promises`, `node:test`, `node:module`, `node:child_process`, `node:fs`, `node:url`
- Uses or references [runtime/platform/index.cjs](#file-desktop-runtime-platform-index-cjs) (file reference) · [terminal.mjs](#file-desktop-runtime-terminal-mjs) (`imports TerminalSessions`)
- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (script path) · [host/processes.test.cjs](#file-desktop-host-processes-test-cjs) (file path) · [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-runtime-terminal-mjs"></a>

**[terminal.mjs](../desktop/runtime/terminal.mjs)** — Owns terminal sessions and retained output history, forwarding input, resize and shutdown to the platform layer.

- Exports `ByteHistory`, `TerminalSessions`
- External imports `node:events`, `node:crypto`, `node:readline`, `node:module`
- Uses or references [host/processes.cjs](#file-desktop-host-processes-cjs) (`imports processes`) · [runtime/platform/index.cjs](#file-desktop-runtime-platform-index-cjs) (`imports pty, mergeEnv`)
- Referenced by [host/canvas-updated.test.cjs](#file-desktop-host-canvas-updated-test-cjs) (`imports dynamic import`) · [host/command-status.test.cjs](#file-desktop-host-command-status-test-cjs) (`imports dynamic import`) · [host/shell.test.cjs](#file-desktop-host-shell-test-cjs) (`imports dynamic import`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports dynamic import`) · [runtime.test.mjs](#file-desktop-runtime-runtime-test-mjs) (`imports TerminalSessions`) · [windows.test.mjs](#file-desktop-runtime-windows-test-mjs) (`imports dynamic import`)

<a id="file-desktop-runtime-terminal-py"></a>

**[terminal.py](../desktop/runtime/terminal.py)** — PTY bridge for Linux and macOS.

- Referenced by [runtime/platform/posix.cjs](#file-desktop-runtime-platform-posix-cjs) (Python fallback)

<a id="file-desktop-runtime-windows-test-mjs"></a>

**[windows.test.mjs](../desktop/runtime/windows.test.mjs)** — Exercises 10 named cases. Examples include “Windows: a tree ends with its owner, detached children and orphans included; one adopted after the end is killed at once” and “Windows: a command that exits takes what it left running with it, and its exit code comes through”.

- External imports `node:assert/strict`, `node:child_process`, `node:events`, `node:fs`, `node:os`, `node:path`, `node:test`, `node:timers/promises`, `node:module`, `node:url`, `node:util`
- Uses or references [host/cancel.cjs](#file-desktop-host-cancel-cjs) (`imports cancel`) · [host/commands.cjs](#file-desktop-host-commands-cjs) (`imports Commands`) · [host/processes.cjs](#file-desktop-host-processes-cjs) (`imports processes`) · [terminal.mjs](#file-desktop-runtime-terminal-mjs) (`imports dynamic import`)
- Referenced by [package.json](#file-package-json) (npm test glob)

### desktop/runtime/platform

<a id="file-desktop-runtime-platform-index-cjs"></a>

**[index.cjs](../desktop/runtime/platform/index.cjs)** — The one place that chooses the operating system's process and terminal layer.

- Uses or references [posix.cjs](#file-desktop-runtime-platform-posix-cjs) (`imports module`) · [windows.cjs](#file-desktop-runtime-platform-windows-cjs) (`imports module`)
- Referenced by [host/processes.cjs](#file-desktop-host-processes-cjs) (`imports platform`) · [runtime/platform.test.mjs](#file-desktop-runtime-platform-test-mjs) (`imports platform`) · [runtime/runtime.test.mjs](#file-desktop-runtime-runtime-test-mjs) (file reference) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (`imports pty, mergeEnv`)

<a id="file-desktop-runtime-platform-posix-cjs"></a>

**[posix.cjs](../desktop/runtime/platform/posix.cjs)** — The process and terminal layer on Linux and macOS: see index.cjs for the interface and PLATFORMS.md for the reasons.

- Exports `name`, `trees`, `pty`, `mergeEnv`
- External imports `node:child_process`, `node:fs`, `node:path`, `node:crypto`
- Uses or references [host/cancel.cjs](#file-desktop-host-cancel-cjs) (`imports detached`) · [runtime/guard.py](#file-desktop-runtime-guard-py) (Python fallback) · [runtime/terminal.py](#file-desktop-runtime-terminal-py) (Python fallback)
- Referenced by [index.cjs](#file-desktop-runtime-platform-index-cjs) (`imports module`)

<a id="file-desktop-runtime-platform-windows-command-cjs"></a>

**[windows-command.cjs](../desktop/runtime/platform/windows-command.cjs)** — Windows command lines, executable lookup and environments: pure functions, tested on any system (platform.test.cjs).

- Exports `ESSENTIAL`, `mergeEnv`, `getEnv`, `withEssentials`, `resolve`, `isBatch`, `quote`, `batchArgument`, `commandLine`, `shellKind`, `shellLine`
- External imports `node:path`
- Referenced by [runtime/platform.test.mjs](#file-desktop-runtime-platform-test-mjs) (`imports command`) · [windows.cjs](#file-desktop-runtime-platform-windows-cjs) (`imports command`)

<a id="file-desktop-runtime-platform-windows-cjs"></a>

**[windows.cjs](../desktop/runtime/platform/windows.cjs)** — The process and terminal layer on Windows: see index.cjs for the interface and PLATFORMS.md for the reasons.

- Exports `createWindows`, `HELPER`
- External imports `node:child_process`, `node:fs`, `node:path`
- Uses or references [host/cancel.cjs](#file-desktop-host-cancel-cjs) (`imports detached`) · [host/platform.cjs](#file-desktop-host-platform-cjs) (`imports platformFor`) · [windows-command.cjs](#file-desktop-runtime-platform-windows-command-cjs) (`imports command`)
- Referenced by [runtime/platform.test.mjs](#file-desktop-runtime-platform-test-mjs) (`imports createWindows`) · [index.cjs](#file-desktop-runtime-platform-index-cjs) (`imports module`)

### desktop/runtime/posix

<a id="file-desktop-runtime-posix-adam-posix-c"></a>

**[adam-posix.c](../desktop/runtime/posix/adam-posix.c)** — adam-posix: the process guard and the pseudoterminal for Linux and macOS, in one program.

- Referenced by [build.cjs](#file-desktop-runtime-posix-build-cjs) (compiles, file path, file reference)

<a id="file-desktop-runtime-posix-build-cjs"></a>

**[build.cjs](../desktop/runtime/posix/build.cjs)** — Builds runtime/posix/adam-posix from adam-posix.c: the process guard and pseudoterminal for Linux and macOS (PLATFORMS.md).

- Exports `build`, `compiler`
- External imports `node:child_process`, `node:path`
- Uses or references [adam-posix.c](#file-desktop-runtime-posix-adam-posix-c) (compiles, file path, file reference)
- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (script path) · [README.md](#file-readme-md) (mentions path) · [desktop/README.md](#file-desktop-readme-md) (mentions path) · [guide/troubleshooting.md](#file-desktop-guide-troubleshooting-md) (mentions path)

### desktop/runtime/win

<a id="file-desktop-runtime-win-adam-win-c"></a>

**[adam-win.c](../desktop/runtime/win/adam-win.c)** — Native Windows helper that owns child process trees and provides a pseudoterminal.

- Referenced by [build.cjs](#file-desktop-runtime-win-build-cjs) (compiles, file path, file reference)

<a id="file-desktop-runtime-win-build-cjs"></a>

**[build.cjs](../desktop/runtime/win/build.cjs)** — Builds runtime/win/adam-win.exe (x64) from adam-win.c with clang and lld, on Linux or on Windows.

- Exports `build`
- External imports `node:child_process`, `node:fs`, `node:os`, `node:path`
- Uses or references [adam-win.c](#file-desktop-runtime-win-adam-win-c) (compiles, file path, file reference)
- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (script path) · [runtime/PLATFORMS.md](#file-desktop-runtime-platforms-md) (mentions path)

### desktop/sources

<a id="file-desktop-sources-sources-md"></a>

**[SOURCES.md](../desktop/sources/SOURCES.md)** — Contract for source registration, journal events, subscriptions, schedules and panels that consume source entries.

- Uses or references [host/LIBRORUM-FORMAT.md](#file-desktop-host-librorum-format-md) (links)
- Referenced by [README.md](#file-readme-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-sources-adapters-js"></a>

**[adapters.js](../desktop/sources/adapters.js)** — Installs built-in workspace data sources and translates external records into live source entries.

- Exports `installWorkspaceSources`, `parseFeed`, `entryPath`
- External imports `node:util`, `node:crypto`, `node:fs/promises`, `node:path`
- Uses or references [host/processes.cjs](#file-desktop-host-processes-cjs) (`imports execFile`) · [validation.js](#file-desktop-sources-validation-js) (`imports id, record, requireThat`)
- Referenced by [index.js](#file-desktop-sources-index-js) (`imports module`) · [sources.test.js](#file-desktop-sources-sources-test-js) (`imports entryPath`)

<a id="file-desktop-sources-index-js"></a>

**[index.js](../desktop/sources/index.js)** — The live-sources store: a journal of events (live_events), the current entries of every source (live_entries), the batches already applied (live_batches, so a repeated batch id is answered instead of applied twice), and content that entries refer to by { kind, id } (live_content, for example a file's diff).

- Exports `LiveSources`, `RETENTION`, `id`, `record`, `requireThat`
- External imports `node:sqlite`, `node:crypto`, `node:util`
- Uses or references [adapters.js](#file-desktop-sources-adapters-js) (`imports module`) · [schedules.js](#file-desktop-sources-schedules-js) (`imports module`) · [validation.js](#file-desktop-sources-validation-js) (`imports id, record, requireThat`)
- Referenced by [host/access.test.cjs](#file-desktop-host-access-test-cjs) (`imports LiveSources`) · [host/api.test.cjs](#file-desktop-host-api-test-cjs) (`imports LiveSources`) · [host/book-sources.test.cjs](#file-desktop-host-book-sources-test-cjs) (`imports LiveSources`) · [host/browser-recordings.test.cjs](#file-desktop-host-browser-recordings-test-cjs) (`imports LiveSources`) · [host/connections.test.cjs](#file-desktop-host-connections-test-cjs) (`imports LiveSources, installWorkspaceSources`) · [host/triggers.test.cjs](#file-desktop-host-triggers-test-cjs) (`imports LiveSources`) · [host/wake-listener.test.cjs](#file-desktop-host-wake-listener-test-cjs) (`imports LiveSources`) · [host/widget-actions.test.cjs](#file-desktop-host-widget-actions-test-cjs) (`imports LiveSources`) · [host/widget-rows.test.cjs](#file-desktop-host-widget-rows-test-cjs) (`imports LiveSources`) · [host/widgets-create.test.cjs](#file-desktop-host-widgets-create-test-cjs) (`imports LiveSources`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`imports LiveSources, installWorkspaceSources`) · [sources.test.js](#file-desktop-sources-sources-test-js) (`imports LiveSources, Scheduler, compileCron, installWorkspaceSources, parseFeed`, `imports RETENTION`)

<a id="file-desktop-sources-managed-projector-js"></a>

**[managed-projector.js](../desktop/sources/managed-projector.js)** — Projects managed-agent session events into live source updates.

- Exports `createManagedProjector`
- Uses or references [session-events.js](#file-desktop-sources-session-events-js) (`imports sessionSignal, SESSION_SIGNALS`)
- Referenced by [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`imports createManagedProjector`) · [sources.test.js](#file-desktop-sources-sources-test-js) (`imports createManagedProjector`)

<a id="file-desktop-sources-schedules-js"></a>

**[schedules.js](../desktop/sources/schedules.js)** — Parses cron expressions and runs scheduled callbacks.

- Exports `Scheduler`, `compileCron`
- External imports `node:crypto`
- Referenced by [host/api.cjs](#file-desktop-host-api-cjs) (`imports compileCron`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`imports Scheduler`) · [index.js](#file-desktop-sources-index-js) (`imports module`)

<a id="file-desktop-sources-session-events-js"></a>

**[session-events.js](../desktop/sources/session-events.js)** — What an AHP action says happened in a session, in one vocabulary for everyone who follows sessions: the tool-call face (host/session-view.cjs, agent.follow) and the journal (managed-projector.js, the session.* signals).

- Exports `commandSignal`, `sessionEvent`, `sessionSignal`, `SESSION_SIGNALS`
- Referenced by [host/ahp-follow.cjs](#file-desktop-host-ahp-follow-cjs) (`imports sessionSignal`) · [host/canvas-updated.test.cjs](#file-desktop-host-canvas-updated-test-cjs) (`imports commandSignal`) · [host/session-view.cjs](#file-desktop-host-session-view-cjs) (`imports sessionEvent`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`imports commandSignal`) · [managed-projector.js](#file-desktop-sources-managed-projector-js) (`imports sessionSignal, SESSION_SIGNALS`)

<a id="file-desktop-sources-sources-test-js"></a>

**[sources.test.js](../desktop/sources/sources.test.js)** — Exercises 12 named cases. Examples include “atomic projection, idempotent batch and scoped cursor survive restart” and “two subscribers share polling, stale state preserves rows and reconnect replays changes”.

- External imports `node:assert/strict`, `node:test`, `node:timers/promises`, `node:fs`, `node:os`, `node:path`, `node:child_process`
- Uses or references [host/agents.cjs](#file-desktop-host-agents-cjs) (`imports ManagedAgents`) · [adapters.js](#file-desktop-sources-adapters-js) (`imports entryPath`) · [index.js](#file-desktop-sources-index-js) (`imports LiveSources, Scheduler, compileCron, installWorkspaceSources, parseFeed`, `imports RETENTION`) · [managed-projector.js](#file-desktop-sources-managed-projector-js) (`imports createManagedProjector`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-sources-validation-js"></a>

**[validation.js](../desktop/sources/validation.js)** — Provides identifier and record predicates and an assertion helper for source operations.

- Exports `id`, `record`, `requireThat`
- Referenced by [adapters.js](#file-desktop-sources-adapters-js) (`imports id, record, requireThat`) · [index.js](#file-desktop-sources-index-js) (`imports id, record, requireThat`)

### desktop/test

<a id="file-desktop-test-live-checks-md"></a>

**[LIVE-CHECKS.md](../desktop/test/LIVE-CHECKS.md)** — Live checks: signals, the eye, pointing, sessions.

- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-test-browser-workflow-check-cjs"></a>

**[browser-workflow-check.cjs](../desktop/test/browser-workflow-check.cjs)** — Real-app check of workflow recording and sign-in capture in the embedded browser, against a small login form and a fake API served here.

- Exports `verifyBrowserWorkflow`
- External imports `node:fs`, `node:assert/strict`, `node:events`, `node:http`, `node:crypto`
- Uses or references [host/api.cjs](#file-desktop-host-api-cjs) (`calls api.approve`) · [host/browser-recordings.cjs](#file-desktop-host-browser-recordings-cjs) (`calls browser.recordings`) · [host/canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls page.show`, `calls panel.close`, `calls panel.open`) · [host/wallet.cjs](#file-desktop-host-wallet-cjs) (`calls wallet.list`, `calls wallet.options`, `calls wallet.setOptions`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls browser.close`, `calls browser.open`, `calls canvas.read`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyBrowserWorkflow`)

<a id="file-desktop-test-canvas-features-check-cjs"></a>

**[canvas-features-check.cjs](../desktop/test/canvas-features-check.cjs)** — Exercises tables, nested lists, scrollbars, tall widgets and drag feedback through the Electron window.

- Exports `verifyCanvasFeatures`
- External imports `node:assert/strict`, `node:fs`, `node:path`
- Uses or references [host/canvas-view.cjs](#file-desktop-host-canvas-view-cjs) (`calls canvas.overview`) · [host/canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.write`, `calls page.list`, `calls page.new`, `calls page.read`, `calls page.show`, `calls panel.close`) · [host/panel-layout.cjs](#file-desktop-host-panel-layout-cjs) (`calls panel.arrange`) · [host/widgets.cjs](#file-desktop-host-widgets-cjs) (`calls widget.close`, `calls widget.create`) · [host/workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`calls workspace.config`, `calls workspace.configure`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.read`, `calls ui.effect`) · [mod.cjs](#file-desktop-test-mod-cjs) (`imports MOD`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyCanvasFeatures`)

<a id="file-desktop-test-codex-route-thinking-cjs"></a>

**[codex-route-thinking.cjs](../desktop/test/codex-route-thinking.cjs)** — An experiment, not a check: on a call Codex opens, can a model of another provider think?

- Exports `tryRouteThinking`
- External imports `node:fs`
- Uses or references [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls models.save`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports tryRouteThinking`)
- Read or invoked by Developer running the live check or experiment.

<a id="file-desktop-test-codex-session-update-cjs"></a>

**[codex-session-update.cjs](../desktop/test/codex-session-update.cjs)** — An experiment, not a check: does the session Codex opens for a call accept a session.update from our side of its data channel?

- Exports `tryCodexSessionUpdate`
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports tryCodexSessionUpdate`)
- Read or invoked by Developer running the live check or experiment.

<a id="file-desktop-test-command-status-check-cjs"></a>

**[command-status-check.cjs](../desktop/test/command-status-check.cjs)** — Real-app check: the user approves a command in its shell widget (the Run button) and whoever started it learns of it without asking.

- Exports `verifyCommandStatus`
- External imports `node:assert/strict`, `node:events`, `node:http`, `node:timers/promises`
- Uses or references [host/shell.cjs](#file-desktop-host-shell-cjs) (`calls shell.list`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls agent.dispatch`, `calls agent.logs`, `calls models.read`, `calls models.save`, `calls permissions.set`) · [shell-text.cjs](#file-desktop-test-shell-text-cjs) (`imports say`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyCommandStatus`)

<a id="file-desktop-test-connector-check-cjs"></a>

**[connector-check.cjs](../desktop/test/connector-check.cjs)** — Real-app check of a connector (a command connection): proposed, it does nothing; approved, the book runs it, what it puts lands in the book's source, and when it ends it is run again under the same process.

- Exports `verifyConnector`
- External imports `node:assert/strict`
- Uses or references [host/connections.cjs](#file-desktop-host-connections-cjs) (`calls connections.approve`, `calls connections.connect`, `calls connections.disconnect`, `calls connections.list`, `calls connections.remove`) · [host/shell.cjs](#file-desktop-host-shell-cjs) (`calls shell.read`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls sources.list`, `calls sources.snapshot`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyConnector`)

<a id="file-desktop-test-context-check-cjs"></a>

**[context-check.cjs](../desktop/test/context-check.cjs)** — Real-app checks for files and folders linked to the conversation's context.

- Exports `verifyContextLinks`
- External imports `node:fs`, `node:path`, `node:assert/strict`
- Uses or references [host/context-links.cjs](#file-desktop-host-context-links-cjs) (`calls context.add`, `calls context.list`, `calls context.remove`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyContextLinks`)

<a id="file-desktop-test-editing-check-cjs"></a>

**[editing-check.cjs](../desktop/test/editing-check.cjs)** — Real-app check of editing across blocks, driven by the window's own keyboard (sendInputEvent) and the clipboard: Ctrl+B over a selection that spans two blocks marks it and deletes nothing; several lines pasted into a paragraph become blocks of their own, in one undo step; a word delete at the start of a block joins it to the one before, once.

- Exports `verifyEditing`
- External imports `node:assert/strict`
- Uses or references [host/books-commands.cjs](#file-desktop-host-books-commands-cjs) (`calls chapter.create`) · [host/books-host.cjs](#file-desktop-host-books-host-cjs) (`calls chapter.delete`) · [host/canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.write`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.read`) · [mod.cjs](#file-desktop-test-mod-cjs) (`imports MOD, WORD`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyEditing`)

<a id="file-desktop-test-electron-check-cjs"></a>

**[electron-check.cjs](../desktop/test/electron-check.cjs)** — Drives the packaged application through its window and workspace and invokes the feature-specific verification routines.

- Exports `verify`
- External imports `node:fs`, `node:assert/strict`, `node:events`, `node:http`, `node:timers/promises`, `node:child_process`, `node:readline`, `node:path`, `electron`, `node:crypto`
- Uses or references [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (`imports record`) · [host/access.cjs](#file-desktop-host-access-cjs) (`calls access.report`) · [host/books-commands.cjs](#file-desktop-host-books-commands-cjs) (`calls book.list`, `calls chapter.create`, `calls chapter.list`, `calls chapter.open`) · [host/books-host.cjs](#file-desktop-host-books-host-cjs) (`calls book.create`, `calls book.delete`, `calls book.list`, `calls book.lock`, `calls book.open`, `calls book.removePassword`, `calls book.setPassword`, `calls book.unlock`) · [host/cache-metrics.cjs](#file-desktop-host-cache-metrics-cjs) (`calls cache.metrics`) · [host/canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.goto`, `calls canvas.search`, `calls canvas.write`, `calls page.list`, `calls page.new`, `calls page.read`, `calls page.show`, `calls panel.open`) · [host/export.cjs](#file-desktop-host-export-cjs) (`calls document.export`) · [host/librorum-file.cjs](#file-desktop-host-librorum-file-cjs) (`imports bookFile`) · [host/panel-layout.cjs](#file-desktop-host-panel-layout-cjs) (`calls panel.arrange`) · [host/platform.cjs](#file-desktop-host-platform-cjs) (`imports current`) · [host/session-view.cjs](#file-desktop-host-session-view-cjs) (`calls agent.sessions`) · [host/shell.cjs](#file-desktop-host-shell-cjs) (`calls shell.read`, `calls shell.run`) · [host/wallet.cjs](#file-desktop-host-wallet-cjs) (`calls wallet.names`, `calls wallet.save`) · [host/widgets.cjs](#file-desktop-host-widgets-cjs) (`calls widget.close`, `calls widget.create`, `calls widget.list`) · [host/workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`calls workspace.config`, `calls workspace.configure`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls agent.cancelHandoff`, `calls agent.diagnose`, `calls agent.dispatch`, `calls agent.logs`, `calls agent.show`, `calls browser.close`, `calls browser.devtools`, `calls browser.inspect`, `calls browser.open`, `calls canvas.geometry`, `calls canvas.read`, `calls canvas.save`, `calls changes.search`, `calls models.read`, `calls models.save`, `calls read.block`, `calls read.page`, `calls terminal.open`, `calls terminal.read`, `calls terminal.resize`, `calls terminal.stop`, `calls terminal.write`, `calls ui.effect`) · [desktop/mcp-client.cjs](#file-desktop-mcp-client-cjs) (file path) · [browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (`imports verifyBrowserWorkflow`) · [canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (`imports verifyCanvasFeatures`) · [codex-route-thinking.cjs](#file-desktop-test-codex-route-thinking-cjs) (`imports tryRouteThinking`) · [codex-session-update.cjs](#file-desktop-test-codex-session-update-cjs) (`imports tryCodexSessionUpdate`) · [command-status-check.cjs](#file-desktop-test-command-status-check-cjs) (`imports verifyCommandStatus`) · [connector-check.cjs](#file-desktop-test-connector-check-cjs) (`imports verifyConnector`) · [context-check.cjs](#file-desktop-test-context-check-cjs) (`imports verifyContextLinks`) · [editing-check.cjs](#file-desktop-test-editing-check-cjs) (`imports verifyEditing`) · [keys-check.cjs](#file-desktop-test-keys-check-cjs) (`imports verifyKeys`) · [layout-check.cjs](#file-desktop-test-layout-check-cjs) (`imports verifyLayout`) · [libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (`imports verifyLibraries`) · [mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (`imports verifyMcp`) · [mod.cjs](#file-desktop-test-mod-cjs) (`imports MOD, MOD_FLAG`) · [moves-check.cjs](#file-desktop-test-moves-check-cjs) (`imports verifyBookDelete`, `imports verifyMoves`) · [sessions-check.cjs](#file-desktop-test-sessions-check-cjs) (`imports verifySessions`) · [shell-text.cjs](#file-desktop-test-shell-text-cjs) (`imports shellText`, `imports typedSum`) · [shots-check.cjs](#file-desktop-test-shots-check-cjs) (`imports shots`) · [terminal-check.cjs](#file-desktop-test-terminal-check-cjs) (`imports verifyTerminal`) · [theme-acceptance.cjs](#file-desktop-test-theme-acceptance-cjs) (`imports acceptance, menuKeys`) · [undo-check.cjs](#file-desktop-test-undo-check-cjs) (`imports verifyUndo`) · [voice-eye-check.cjs](#file-desktop-test-voice-eye-check-cjs) (`imports verifyVoiceWidget`, `imports verifyVoiceWrap`) · [voice-session-check.cjs](#file-desktop-test-voice-session-check-cjs) (`imports verifyVoiceSession`)
- Referenced by [desktop/main.cjs](#file-desktop-main-cjs) (`imports verify`) · [test/voice-readback/instrument-playback.py](#file-desktop-test-voice-readback-instrument-playback-py) (instruments packaged copy) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-test-fake-cache-endpoint-cjs"></a>

**[fake-cache-endpoint.cjs](../desktop/test/fake-cache-endpoint.cjs)** — A stand-in chat-completions endpoint for tests and the dry run of the measurement script.

- Exports `fakeCacheEndpoint`
- Referenced by [dev/measure-prompt-cache.cjs](#file-desktop-dev-measure-prompt-cache-cjs) (`imports fakeCacheEndpoint`) · [host/cache-metrics.test.cjs](#file-desktop-host-cache-metrics-test-cjs) (`imports fakeCacheEndpoint`)

<a id="file-desktop-test-keys-check-cjs"></a>

**[keys-check.cjs](../desktop/test/keys-check.cjs)** — Exercises customizable keyboard bindings and their settings pane through window input.

- Exports `verifyKeys`
- External imports `node:assert/strict`, `node:fs`, `node:path`
- Uses or references [host/workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`calls workspace.config`, `calls workspace.configure`) · [mod.cjs](#file-desktop-test-mod-cjs) (`imports MOD, MOD_KEY`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyKeys`)

<a id="file-desktop-test-layout-check-cjs"></a>

**[layout-check.cjs](../desktop/test/layout-check.cjs)** — Real-app checks for the layout interactions: column-snapped resizing of a panel, Ctrl outlines, Ctrl+scroll adjustments, and that Ctrl+wheel no longer zooms.

- Exports `verifyLayout`
- External imports `node:assert/strict`, `node:fs`, `node:path`
- Uses or references [host/canvas-view.cjs](#file-desktop-host-canvas-view-cjs) (`calls canvas.overview`) · [host/canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls panel.close`, `calls panel.open`) · [host/panel-layout.cjs](#file-desktop-host-panel-layout-cjs) (`calls panel.arrange`) · [host/workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`calls workspace.config`, `calls workspace.configure`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.read`) · [mod.cjs](#file-desktop-test-mod-cjs) (`imports MOD, MOD_KEY`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyLayout`)

<a id="file-desktop-test-libraries-check-cjs"></a>

**[libraries-check.cjs](../desktop/test/libraries-check.cjs)** — Real-app checks for widget libraries: two real libraries of different shapes (uPlot, an ES module with a stylesheet; d3, a classic UMD script) are added through the registry, one by the user from local files and one asked for by the voice from a URL and approved, then each draws in a widget on the canvas and follows the panel when it is resized.

- Exports `verifyLibraries`
- External imports `node:fs`, `node:path`, `node:assert/strict`, `node:events`, `node:http`
- Uses or references [host/widget-libraries.cjs](#file-desktop-host-widget-libraries-cjs) (`calls library.approve`, `calls library.install`, `calls library.list`, `calls library.remove`) · [host/widgets.cjs](#file-desktop-host-widgets-cjs) (`calls widget.close`) · [host/workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`calls workspace.config`, `calls workspace.configure`) · [test/fixtures/widget-libraries/d3.min.js](#file-desktop-test-fixtures-widget-libraries-d3-min-js) (library fixture) · [test/fixtures/widget-libraries/uPlot.esm.js](#file-desktop-test-fixtures-widget-libraries-uplot-esm-js) (library fixture) · [test/fixtures/widget-libraries/uPlot.min.css](#file-desktop-test-fixtures-widget-libraries-uplot-min-css) (library fixture) · [mod.cjs](#file-desktop-test-mod-cjs) (`imports MOD_FLAG`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyLibraries`)

<a id="file-desktop-test-mcp-check-cjs"></a>

**[mcp-check.cjs](../desktop/test/mcp-check.cjs)** — Real-app checks for MCP in both directions and live session visibility: an external stdio MCP server connected through the host and used by the owner, the voice and a helper; the Settings panes; the sharing scope enforced on an outside client over the stdio bridge and over HTTP; and the session tree and following of a session.

- Exports `verifyMcp`
- External imports `node:fs`, `node:path`, `node:assert/strict`, `node:child_process`, `node:readline`, `node:timers/promises`
- Uses or references [host/access.cjs](#file-desktop-host-access-cjs) (`calls access.report`) · [host/mcp-servers.cjs](#file-desktop-host-mcp-servers-cjs) (`calls mcp.add`, `calls mcp.remove`, `calls mcp.update`) · [host/platform.cjs](#file-desktop-host-platform-cjs) (`imports current`) · [host/sharing.cjs](#file-desktop-host-sharing-cjs) (`calls sharing.addClient`, `calls sharing.read`, `calls sharing.revoke`, `calls sharing.setHttp`, `calls sharing.setScope`) · [host/wallet.cjs](#file-desktop-host-wallet-cjs) (`calls wallet.list`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls sources.snapshot`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyMcp`)

<a id="file-desktop-test-mod-cjs"></a>

**[mod.cjs](../desktop/test/mod.cjs)** — The keys the checks press, by platform, as the window's own defaults have them (renderer/ keys.mjs): the command key for shortcuts and for moving and resizing is Cmd on macOS and Ctrl elsewhere, and a word is deleted with Option on macOS and Ctrl elsewhere.

- Exports `MOD`, `MOD_KEY`, `MOD_FLAG`, `WORD`
- Referenced by [canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (`imports MOD`) · [editing-check.cjs](#file-desktop-test-editing-check-cjs) (`imports MOD, WORD`) · [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports MOD, MOD_FLAG`) · [keys-check.cjs](#file-desktop-test-keys-check-cjs) (`imports MOD, MOD_KEY`) · [layout-check.cjs](#file-desktop-test-layout-check-cjs) (`imports MOD, MOD_KEY`) · [libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (`imports MOD_FLAG`) · [moves-check.cjs](#file-desktop-test-moves-check-cjs) (`imports MOD, MOD_KEY`) · [undo-check.cjs](#file-desktop-test-undo-check-cjs) (`imports MOD, MOD_KEY`)

<a id="file-desktop-test-moves-check-cjs"></a>

**[moves-check.cjs](../desktop/test/moves-check.cjs)** — Verifies footer controls, chapter naming and drag-to-move behavior with real window input.

- Exports `verifyMoves`, `verifyBookDelete`
- External imports `node:assert/strict`, `node:fs`
- Uses or references [host/books-commands.cjs](#file-desktop-host-books-commands-cjs) (`calls book.list`, `calls chapter.list`) · [host/books-host.cjs](#file-desktop-host-books-host-cjs) (`calls book.delete`, `calls book.list`) · [host/canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.write`, `calls page.new`, `calls page.show`) · [host/widgets.cjs](#file-desktop-host-widgets-cjs) (`calls widget.create`, `calls widget.list`) · [host/workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`calls workspace.config`, `calls workspace.configure`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.read`, `calls canvas.save`, `calls terminal.open`, `calls terminal.read`) · [mod.cjs](#file-desktop-test-mod-cjs) (`imports MOD, MOD_KEY`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyBookDelete`, `imports verifyMoves`)

<a id="file-desktop-test-sessions-check-cjs"></a>

**[sessions-check.cjs](../desktop/test/sessions-check.cjs)** — Real-app check of followed hosts and the rehearsal (ADAM_REHEARSE): Settings, Connections lists the agent hosts with a way to follow one; a rehearsed session goes through the real journal and has a row's worth of attention on the page.

- Exports `verifySessions`
- External imports `node:assert/strict`
- Uses or references [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls sessions.host.add`, `calls sessions.host.remove`, `calls sessions.host.wake`, `calls sessions.hosts`, `calls signals.search`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifySessions`)

<a id="file-desktop-test-shell-text-cjs"></a>

**[shell-text.cjs](../desktop/test/shell-text.cjs)** — The shell text the real-app check runs, for the shell it runs in: sh on Linux, cmd.exe on Windows (host/platform.cjs shell({ checking })).

- Exports `say`, `typedSum`, `tree`, `treeNames`, `running`
- External imports `node:fs`
- Referenced by [command-status-check.cjs](#file-desktop-test-command-status-check-cjs) (`imports say`) · [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports shellText`, `imports typedSum`)

<a id="file-desktop-test-shots-check-cjs"></a>

**[shots-check.cjs](../desktop/test/shots-check.cjs)** — Screenshots of the main surfaces, for comparing a theme before and after a change.

- Exports `shots`
- External imports `node:fs`, `node:path`
- Uses or references [host/canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.erase`, `calls canvas.write`, `calls page.new`, `calls page.show`, `calls panel.close`) · [host/widgets.cjs](#file-desktop-host-widgets-cjs) (`calls widget.close`, `calls widget.create`) · [host/workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (`calls workspace.config`, `calls workspace.configure`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.read`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports shots`)

<a id="file-desktop-test-subscription-cache-check-cjs"></a>

**[subscription-cache-check.cjs](../desktop/test/subscription-cache-check.cjs)** — Live measurement of prompt-cache reuse on the two subscription routes (Codex app-server, Claude Code CLI), through Adam's own provider code (host/models.cjs).

- External imports `node:fs`, `node:os`, `node:path`
- Uses or references [host/cache-metrics.cjs](#file-desktop-host-cache-metrics-cjs) (`imports createCacheMetrics`) · [host/models.cjs](#file-desktop-host-models-cjs) (`imports createModels`) · [voice/codex.cjs](#file-desktop-voice-codex-cjs) (`imports Codex`)
- Read or invoked by Developer running the live check or experiment.

<a id="file-desktop-test-terminal-check-cjs"></a>

**[terminal-check.cjs](../desktop/test/terminal-check.cjs)** — Real-app check of what the page menu's Terminal and Processes give the user, driven by the window's own mouse and keyboard (sendInputEvent): a terminal opened from the menu takes what is typed into it, and the Processes panel lists that terminal.

- Exports `verifyTerminal`
- External imports `node:assert/strict`, `node:timers/promises`
- Uses or references [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.read`, `calls terminal.read`, `calls terminal.stop`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyTerminal`)

<a id="file-desktop-test-theme-acceptance-cjs"></a>

**[theme-acceptance.cjs](../desktop/test/theme-acceptance.cjs)** — The theme acceptance check (renderer/DESIGN.md, "Theme contract"), run on the real app by electron-check.cjs and on the Vite preview with the mock bridge: switching the theme through workspace.configure changes no element (the same role classes on the same elements), and in every theme each visible text holds its contrast and keyboard focus is visible.

- Exports `acceptance`, `menuKeys`, `CONTRAST`, `FOCUSED`, `ROLES`
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports acceptance, menuKeys`)

<a id="file-desktop-test-undo-check-cjs"></a>

**[undo-check.cjs](../desktop/test/undo-check.cjs)** — Verifies undo and redo across editor actions through real window input.

- Exports `verifyUndo`
- External imports `node:assert/strict`
- Uses or references [host/books-commands.cjs](#file-desktop-host-books-commands-cjs) (`calls chapter.create`) · [host/books-host.cjs](#file-desktop-host-books-host-cjs) (`calls chapter.delete`) · [host/canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.write`) · [host/widgets.cjs](#file-desktop-host-widgets-cjs) (`calls widget.create`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.read`) · [mod.cjs](#file-desktop-test-mod-cjs) (`imports MOD, MOD_KEY`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyUndo`)

<a id="file-desktop-test-voice-correction-check-cjs"></a>

**[voice-correction-check.cjs](../desktop/test/voice-correction-check.cjs)** — Verifies correction of a spoken request through the running window and workspace.

- Exports `verifyCorrection`
- External imports `node:assert/strict`, `node:timers/promises`
- Referenced by [desktop/main.cjs](#file-desktop-main-cjs) (`imports verifyCorrection`)

<a id="file-desktop-test-voice-correction-fixture-sh"></a>

**[voice-correction-fixture.sh](../desktop/test/voice-correction-fixture.sh)** — Prepares the audio fixture used to exercise a correction during a voice request.

- Read or invoked by Developer running the live check or experiment.

<a id="file-desktop-test-voice-eye-check-cjs"></a>

**[voice-eye-check.cjs](../desktop/test/voice-eye-check.cjs)** — The voice widget in the running app: the listening eye through its states, and the page text wrapping around the keyhole at several places.

- Exports `verifyVoiceEye`, `verifyVoiceWrap`, `verifyVoiceWidget`
- External imports `node:fs`, `node:path`, `node:assert/strict`, `node:url`, `node:timers/promises`
- Uses or references [host/canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (`calls canvas.write`) · [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.read`, `calls canvas.save`, `calls ui.effect`) · [voice-wrap-assert.mjs](#file-desktop-test-voice-wrap-assert-mjs) (file path, file reference)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyVoiceWidget`, `imports verifyVoiceWrap`)

<a id="file-desktop-test-voice-fixtures-sh"></a>

**[voice-fixtures.sh](../desktop/test/voice-fixtures.sh)** — Prepares voice test fixtures for exercising the packaged app.

- Referenced by [desktop/README.md](#file-desktop-readme-md) (mentions path) · [test/voice-readback/README.md](#file-desktop-test-voice-readback-readme-md) (mentions path)
- Read or invoked by Developer running the live check or experiment.

<a id="file-desktop-test-voice-paired-sh"></a>

**[voice-paired.sh](../desktop/test/voice-paired.sh)** — Runs paired fixture cases against a packaged executable and records their status and state directories.

- Referenced by [desktop/README.md](#file-desktop-readme-md) (mentions path)
- Read or invoked by Developer running the live check or experiment.

<a id="file-desktop-test-voice-session-check-cjs"></a>

**[voice-session-check.cjs](../desktop/test/voice-session-check.cjs)** — Exercises a pipeline voice call through the real application using fixture speech and model services.

- Exports `verifyVoiceSession`
- External imports `node:assert/strict`, `node:http`
- Uses or references [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls agent.status`, `calls models.read`, `calls models.save`)
- Referenced by [electron-check.cjs](#file-desktop-test-electron-check-cjs) (`imports verifyVoiceSession`)

<a id="file-desktop-test-voice-wrap-assert-mjs"></a>

**[voice-wrap-assert.mjs](../desktop/test/voice-wrap-assert.mjs)** — Checks the page text against the voice widget as it is on screen, from the line boxes the browser actually drew.

- Exports `wrapReport`, `wrapPageBlocks`, `showWrapPage`
- Uses or references [host/workspace.cjs](#file-desktop-host-workspace-cjs) (`calls canvas.read`, `calls canvas.save`)
- Referenced by [voice-eye-check.cjs](#file-desktop-test-voice-eye-check-cjs) (file path, file reference)

### desktop/test/fixtures/widget-libraries

<a id="file-desktop-test-fixtures-widget-libraries-d3-license-txt"></a>

**[d3.LICENSE.txt](../desktop/test/fixtures/widget-libraries/d3.LICENSE.txt)** — Redistribution terms for d3.

- Referenced by [d3.min.js](#file-desktop-test-fixtures-widget-libraries-d3-min-js) (distribution license)
- Read or invoked by Redistributors reviewing license terms.

<a id="file-desktop-test-fixtures-widget-libraries-d3-min-js"></a>

**[d3.min.js](../desktop/test/fixtures/widget-libraries/d3.min.js)** — Vendored D3 browser bundle for the widget library integration check.

- Uses or references [d3.LICENSE.txt](#file-desktop-test-fixtures-widget-libraries-d3-license-txt) (distribution license)
- Referenced by [test/libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (library fixture)

<a id="file-desktop-test-fixtures-widget-libraries-uplot-license-txt"></a>

**[uPlot.LICENSE.txt](../desktop/test/fixtures/widget-libraries/uPlot.LICENSE.txt)** — Redistribution terms for uPlot.

- Referenced by [uPlot.esm.js](#file-desktop-test-fixtures-widget-libraries-uplot-esm-js) (distribution license) · [uPlot.min.css](#file-desktop-test-fixtures-widget-libraries-uplot-min-css) (distribution license)
- Read or invoked by Redistributors reviewing license terms.

<a id="file-desktop-test-fixtures-widget-libraries-uplot-esm-js"></a>

**[uPlot.esm.js](../desktop/test/fixtures/widget-libraries/uPlot.esm.js)** — Vendored uPlot ES module for the widget library integration check.

- Uses or references [uPlot.LICENSE.txt](#file-desktop-test-fixtures-widget-libraries-uplot-license-txt) (distribution license)
- Referenced by [test/libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (library fixture)

<a id="file-desktop-test-fixtures-widget-libraries-uplot-min-css"></a>

**[uPlot.min.css](../desktop/test/fixtures/widget-libraries/uPlot.min.css)** — Vendored uPlot stylesheet loaded alongside its plotting module.

- Uses or references [uPlot.LICENSE.txt](#file-desktop-test-fixtures-widget-libraries-uplot-license-txt) (distribution license)
- Referenced by [test/libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (library fixture)

### desktop/test/voice-readback

<a id="file-desktop-test-voice-readback-readme-md"></a>

**[README.md](../desktop/test/voice-readback/README.md)** — Verify what signed-in voice actually said.

- Uses or references [test/voice-fixtures.sh](#file-desktop-test-voice-fixtures-sh) (mentions path) · [check-captured-playback.sh](#file-desktop-test-voice-readback-check-captured-playback-sh) (mentions path) · [verify-playback.py](#file-desktop-test-voice-readback-verify-playback-py) (mentions path)
- Referenced by [desktop/README.md](#file-desktop-readme-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-test-voice-readback-check-captured-playback-sh"></a>

**[check-captured-playback.sh](../desktop/test/voice-readback/check-captured-playback.sh)** — Runs the signed-in voice readback check, records remote audio, transcribes playback and checks the returned content.

- Uses or references [instrument-playback.py](#file-desktop-test-voice-readback-instrument-playback-py) (invokes) · [transcribe-playback.py](#file-desktop-test-voice-readback-transcribe-playback-py) (invokes) · [verify-playback.py](#file-desktop-test-voice-readback-verify-playback-py) (invokes)
- Referenced by [README.md](#file-desktop-test-voice-readback-readme-md) (mentions path)
- Read or invoked by Developer running the live check or experiment.

<a id="file-desktop-test-voice-readback-instrument-playback-py"></a>

**[instrument-playback.py](../desktop/test/voice-readback/instrument-playback.py)** — Add remote-stream capture to a disposable copy of the packaged Electron verifier.

- Uses or references [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (instruments packaged copy)
- Referenced by [check-captured-playback.sh](#file-desktop-test-voice-readback-check-captured-playback-sh) (invokes)

<a id="file-desktop-test-voice-readback-transcribe-playback-py"></a>

**[transcribe-playback.py](../desktop/test/voice-readback/transcribe-playback.py)** — Transcribe only the captured remote audio near and after result submission.

- Referenced by [check-captured-playback.sh](#file-desktop-test-voice-readback-check-captured-playback-sh) (invokes)

<a id="file-desktop-test-voice-readback-verify-playback-py"></a>

**[verify-playback.py](../desktop/test/voice-readback/verify-playback.py)** — Verify that the marigold/kestrel fixture returned recognizable worker content.

- Referenced by [README.md](#file-desktop-test-voice-readback-readme-md) (mentions path) · [check-captured-playback.sh](#file-desktop-test-voice-readback-check-captured-playback-sh) (invokes)

### desktop/voice

<a id="file-desktop-voice-call-session-cjs"></a>

**[call-session.cjs](../desktop/voice/call-session.cjs)** — A call as an AHP session, and the two that share it.

- Exports `createCallSession`, `localHost`
- External imports `node:crypto`
- Referenced by [host/agents.test.cjs](#file-desktop-host-agents-test-cjs) (`imports createCallSession`) · [host/voice-backend.test.cjs](#file-desktop-host-voice-backend-test-cjs) (`imports localHost`) · [codex-backend.cjs](#file-desktop-voice-codex-backend-cjs) (`imports createCallSession`)

<a id="file-desktop-voice-codex-backend-cjs"></a>

**[codex-backend.cjs](../desktop/voice/codex-backend.cjs)** — Runs voice through a signed-in Codex session and handles realtime events, helper interaction and usage.

- Exports `createCodexBackend`, `realtimeUsage`
- External imports `node:path`, `node:fs`
- Uses or references [call-session.cjs](#file-desktop-voice-call-session-cjs) (`imports createCallSession`) · [codex.cjs](#file-desktop-voice-codex-cjs) (`imports Codex, loginURL, safeFailure`) · [handoff.cjs](#file-desktop-voice-handoff-cjs) (`imports HandoffDesk`) · [routing.cjs](#file-desktop-voice-routing-cjs) (`imports VoiceRouting`) · [settings.cjs](#file-desktop-voice-settings-cjs) (`imports DEFAULT_VOICE, REALTIME, PIPELINE, sessionOptions, threadOptions, preferences, withRecentTurns, memoryLimits, MEMORY_LIMITS`) · [startup.cjs](#file-desktop-voice-startup-cjs) (`imports helperPrefix, fingerprint, startupNote, resumeNote, helperStart`) · [turn-tools.cjs](#file-desktop-voice-turn-tools-cjs) (`imports dynamicTools`)
- Referenced by [dev/measure-startup-cache.cjs](#file-desktop-dev-measure-startup-cache-cjs) (`imports createCodexBackend`) · [host/voice-backend.test.cjs](#file-desktop-host-voice-backend-test-cjs) (`imports createCodexBackend`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports createCodexBackend`, `imports realtimeUsage`) · [codex-backend.test.cjs](#file-desktop-voice-codex-backend-test-cjs) (`imports createCodexBackend`) · [session.cjs](#file-desktop-voice-session-cjs) (adapter injected by Electron main) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-voice-codex-backend-test-cjs"></a>

**[codex-backend.test.cjs](../desktop/voice/codex-backend.test.cjs)** — Exercises 5 named cases. Examples include “the account app-server is started again on the next use after it disconnects, and the old one is closed” and “an account app-server that fails to initialize is closed and replaced on the next use”.

- External imports `node:test`, `node:assert/strict`, `node:fs`, `node:os`, `node:path`, `node:events`, `node:timers/promises`
- Uses or references [codex-backend.cjs](#file-desktop-voice-codex-backend-cjs) (`imports createCodexBackend`)
- Referenced by [package.json](#file-package-json) (npm test glob)

<a id="file-desktop-voice-codex-cjs"></a>

**[codex.cjs](../desktop/voice/codex.cjs)** — The app-server is a process tree under the process law (host/processes.cjs): close() ends it with everything it started (the commands of its threads), and the kernel ends it if Adam dies.

- Exports `Codex`, `safeFailure`, `loginURL`
- External imports `node:readline`, `node:events`, `node:fs`, `node:path`
- Uses or references [host/platform.cjs](#file-desktop-host-platform-cjs) (`imports current`) · [host/processes.cjs](#file-desktop-host-processes-cjs) (`imports processes`) · [desktop/package.json](#file-desktop-package-json) (`imports version`)
- Referenced by [dev/measure-startup-cache.cjs](#file-desktop-dev-measure-startup-cache-cjs) (`imports Codex`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports Codex`, `imports loginURL`) · [test/subscription-cache-check.cjs](#file-desktop-test-subscription-cache-check-cjs) (`imports Codex`) · [codex-backend.cjs](#file-desktop-voice-codex-backend-cjs) (`imports Codex, loginURL, safeFailure`)

<a id="file-desktop-voice-handoff-cjs"></a>

**[handoff.cjs](../desktop/voice/handoff.cjs)** — Tracks handoffs from a voice turn to a helper and the results returned to that turn.

- Exports `HandoffDesk`
- Uses or references [turn-tools.cjs](#file-desktop-voice-turn-tools-cjs) (`imports TurnHistory, dynamicTools`)
- Referenced by [codex-backend.cjs](#file-desktop-voice-codex-backend-cjs) (`imports HandoffDesk`)

<a id="file-desktop-voice-intent-cjs"></a>

**[intent.cjs](../desktop/voice/intent.cjs)** — Classifies spoken text into work, presentation, cancellation or correction intents.

- Exports `classify`
- Referenced by [host/voice-intent.test.cjs](#file-desktop-host-voice-intent-test-cjs) (`imports classify`) · [routing.cjs](#file-desktop-voice-routing-cjs) (`imports classify`)

<a id="file-desktop-voice-pipeline-backend-cjs"></a>

**[pipeline-backend.cjs](../desktop/voice/pipeline-backend.cjs)** — A call with no realtime session at all: hearing, thinking and speaking are three separate services, and the loop between them is Adam's (the session contract is in session.cjs).

- Exports `createPipelineBackend`, `SPOKEN`
- External imports `node:fs`, `node:path`
- Uses or references [settings.cjs](#file-desktop-voice-settings-cjs) (`imports memoryLimits, PIPELINE`) · [startup.cjs](#file-desktop-voice-startup-cjs) (`imports startupNote`)
- Referenced by [host/voice-session.test.cjs](#file-desktop-host-voice-session-test-cjs) (`imports createPipelineBackend`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports createPipelineBackend`) · [session.cjs](#file-desktop-voice-session-cjs) (adapter injected by Electron main) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-voice-realtime-backend-cjs"></a>

**[realtime-backend.cjs](../desktop/voice/realtime-backend.cjs)** — The call's session opened by Adam itself, against an OpenAI Realtime endpoint with the API key of Settings, Models (the session contract is in session.cjs).

- Exports `createRealtimeBackend`, `instructions`, `functionTool`, `turnDetection`, `ASK`
- External imports `node:fs`, `node:path`
- Uses or references [settings.cjs](#file-desktop-voice-settings-cjs) (`imports memoryLimits, REALTIME`) · [startup.cjs](#file-desktop-voice-startup-cjs) (`imports TOOL_GUIDE, startupNote`)
- Referenced by [host/voice-session.test.cjs](#file-desktop-host-voice-session-test-cjs) (`imports createRealtimeBackend, ASK`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports createRealtimeBackend`) · [session.cjs](#file-desktop-voice-session-cjs) (adapter injected by Electron main) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-voice-routing-cjs"></a>

**[routing.cjs](../desktop/voice/routing.cjs)** — Orders finalized voice turns and coordinates dispatch, cancellation and replies.

- Exports `VoiceRouting`
- External imports `node:crypto`
- Uses or references [intent.cjs](#file-desktop-voice-intent-cjs) (`imports classify`)
- Referenced by [host/voice-routing.test.cjs](#file-desktop-host-voice-routing-test-cjs) (`imports VoiceRouting`) · [codex-backend.cjs](#file-desktop-voice-codex-backend-cjs) (`imports VoiceRouting`)

<a id="file-desktop-voice-session-cjs"></a>

**[session.cjs](../desktop/voice/session.cjs)** — Selects the active voice backend and forwards IPC calls to the selected adapter.

- Exports `createVoiceBackend`, `SESSIONS`, `IDS`
- Uses or references [codex-backend.cjs](#file-desktop-voice-codex-backend-cjs) (adapter injected by Electron main) · [pipeline-backend.cjs](#file-desktop-voice-pipeline-backend-cjs) (adapter injected by Electron main) · [realtime-backend.cjs](#file-desktop-voice-realtime-backend-cjs) (adapter injected by Electron main)
- Referenced by [host/voice-session.test.cjs](#file-desktop-host-voice-session-test-cjs) (`imports createVoiceBackend`) · [desktop/main.cjs](#file-desktop-main-cjs) (`imports createVoiceBackend`) · [desktop/preload.cjs](#file-desktop-preload-cjs) (`IPC account`, `IPC login`, `IPC settings:read`, `IPC settings:save`, `IPC start`, `IPC stop`, `IPC turn:observe`)

<a id="file-desktop-voice-settings-cjs"></a>

**[settings.cjs](../desktop/voice/settings.cjs)** — Defines voice-mode defaults, validates preferences and selects session, thread and recent-history options.

- Exports `DEFAULT_VOICE`, `SESSION_IDS`, `REALTIME`, `PIPELINE`, `sessionOptions`, `threadOptions`, `preferences`, `withRecentTurns`, `memoryLimits`, `MEMORY_LIMITS`
- Referenced by [host/voice-session.test.cjs](#file-desktop-host-voice-session-test-cjs) (`imports preferences, REALTIME`) · [codex-backend.cjs](#file-desktop-voice-codex-backend-cjs) (`imports DEFAULT_VOICE, REALTIME, PIPELINE, sessionOptions, threadOptions, preferences, withRecentTurns, memoryLimits, MEMORY_LIMITS`) · [pipeline-backend.cjs](#file-desktop-voice-pipeline-backend-cjs) (`imports memoryLimits, PIPELINE`) · [realtime-backend.cjs](#file-desktop-voice-realtime-backend-cjs) (`imports memoryLimits, REALTIME`)

<a id="file-desktop-voice-startup-cjs"></a>

**[startup.cjs](../desktop/voice/startup.cjs)** — How a call's helper thread starts, laid out so the provider can reuse its prompt.

- Exports `roleInstructions`, `TOOL_GUIDE`, `canonical`, `helperPrefix`, `fingerprint`, `startupNote`, `resumeNote`, `helperStart`, `CONTINUE`
- External imports `node:crypto`
- Referenced by [host/voice-startup.test.cjs](#file-desktop-host-voice-startup-test-cjs) (`imports helperPrefix, fingerprint, startupNote, helperStart, CONTINUE`) · [codex-backend.cjs](#file-desktop-voice-codex-backend-cjs) (`imports helperPrefix, fingerprint, startupNote, resumeNote, helperStart`) · [pipeline-backend.cjs](#file-desktop-voice-pipeline-backend-cjs) (`imports startupNote`) · [realtime-backend.cjs](#file-desktop-voice-realtime-backend-cjs) (`imports TOOL_GUIDE, startupNote`)

<a id="file-desktop-voice-turn-tools-cjs"></a>

**[turn-tools.cjs](../desktop/voice/turn-tools.cjs)** — Tracks observed turns and delegation timing and defines tools associated with voice turns.

- Exports `TurnHistory`, `dynamicTools`
- Referenced by [codex-backend.cjs](#file-desktop-voice-codex-backend-cjs) (`imports dynamicTools`) · [handoff.cjs](#file-desktop-voice-handoff-cjs) (`imports TurnHistory, dynamicTools`)

### dev_docs

<a id="file-dev-docs-issues-md"></a>

**[issues.md](issues.md)** — Catalogue of UX issues, workflow decisions and implementation notes.

- Uses or references [desktop/guide/memory-and-context.md](#file-desktop-guide-memory-and-context-md) (links) · [desktop/guide/reading.md](#file-desktop-guide-reading-md) (links) · [desktop/guide/user-only.md](#file-desktop-guide-user-only-md) (links) · [desktop/host/LIBRORUM-FORMAT.md](#file-desktop-host-librorum-format-md) (links) · [desktop/host/book-store.cjs](#file-desktop-host-book-store-cjs) (links) · [desktop/host/canvas-write.cjs](#file-desktop-host-canvas-write-cjs) (links) · [desktop/host/chapter-blocks.cjs](#file-desktop-host-chapter-blocks-cjs) (links) · [desktop/host/models.cjs](#file-desktop-host-models-cjs) (links) · [desktop/host/themes.cjs](#file-desktop-host-themes-cjs) (links) · [desktop/host/workspace-config.cjs](#file-desktop-host-workspace-config-cjs) (links) · [desktop/host/workspace.cjs](#file-desktop-host-workspace-cjs) (links) · [desktop/renderer/canvas.css](#file-desktop-renderer-canvas-css) (links) · [desktop/renderer/chapter-flow.mjs](#file-desktop-renderer-chapter-flow-mjs) (links) · [desktop/renderer/main.mjs](#file-desktop-renderer-main-mjs) (links) · [desktop/renderer/models.mjs](#file-desktop-renderer-models-mjs) (links) · [desktop/renderer/search.mjs](#file-desktop-renderer-search-mjs) (links) · [desktop/renderer/settings.mjs](#file-desktop-renderer-settings-mjs) (links) · [desktop/test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (links) · [desktop/voice/codex-backend.cjs](#file-desktop-voice-codex-backend-cjs) (links) · [desktop/voice/pipeline-backend.cjs](#file-desktop-voice-pipeline-backend-cjs) (links) · [desktop/voice/realtime-backend.cjs](#file-desktop-voice-realtime-backend-cjs) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-dev-docs-repository-map-md"></a>

**[repository-map.md](repository-map.md)** — This directory tree, file catalogue and consumer index.

- Read or invoked by Readers of the repository documentation.

### docs/media

<a id="file-docs-media-maths-gif"></a>

**[maths.gif](../docs/media/maths.gif)** — Recorded demonstration of rendered mathematics.

- Referenced by [README.md](#file-readme-md) (links) · [desktop/dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (generates)

<a id="file-docs-media-voice-gif"></a>

**[voice.gif](../docs/media/voice.gif)** — Recorded demonstration of a voice interaction.

- Referenced by [README.md](#file-readme-md) (links) · [desktop/dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (generates)

<a id="file-docs-media-widgets-gif"></a>

**[widgets.gif](../docs/media/widgets.gif)** — Recorded demonstration of live widgets.

- Referenced by [README.md](#file-readme-md) (links) · [desktop/dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (generates)

