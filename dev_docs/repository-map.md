# Adam repository map

Snapshot covering the 468 Git-tracked files, including this map. Installed dependencies, build output and Git internals are outside the inventory.

Use the directory tree to locate a file. Its catalogue entry links to the source, names the features it exposes, and shows relationships in both directions. Each relationship carries its evidence type. A documentation link, test, file generator or license reference has a different role from a production caller. The catalogue indexes direct relative imports and loads, links between checked-in files, static tool calls and shipped guide topics.

## Follow a feature across the repository

- **Find a passage.** [Search UI](../desktop/canvas/search/search.mjs) submits `canvas.search` via [renderer controls](../desktop/ui/ui.mjs). The [preload bridge](../desktop/app/electron/preload.cjs) invokes `workspace:command` in [Electron main](../desktop/app/electron/main.cjs). The [canvas editing registrar](../desktop/canvas/editing/canvas-write.cjs) registers the [canvas query](../desktop/canvas/search/query.cjs) during workspace setup. Selecting a match submits `canvas.goto` to [canvas editing commands](../desktop/canvas/editing/canvas-write.cjs). The [voice tool map](../desktop/agents/voice/voice-tools.cjs) exposes the search operation as `search_pages`.

- **Read a numbered page.** The [voice tool map](../desktop/agents/voice/voice-tools.cjs) maps `read_view_page` to `read.page`. The [workspace](../desktop/app/workspace.cjs) supplies the reader to the [page-reference registrar](../desktop/canvas/layout/page-reference.cjs), whose handler resolves the request against the captured view and returns block references. [Chapter storage](../desktop/canvas/blocks/chapter-blocks.cjs) owns ordered content.

- **Read a guide topic.** A client calls `guide.list` or `guide.read`. The [guide service](../desktop/guide/guide.cjs) enumerates Markdown files and resolves the requested topic by filename. Each topic therefore has a runtime consumer even when no JavaScript file imports it.

## Directory tree

```text
harness-workspace/
├── .github/
│   └── workflows/
│       └── build.yml  — GitHub Actions workflow for platform builds, checks, packaging and releases.
├── .gitignore  — Patterns for local dependencies, build products and other untracked output.
├── LICENSE  — MIT license for the repository.
├── AGENTS.md  — Repository test conventions.
├── CLAUDE.md  — Includes the shared repository instructions.
├── README.md  — Product overview, supported workflows, installation and end-user documentation.
├── desktop/
│   ├── README.md  — Desktop-specific development and workspace documentation.
│   ├── RELEASE.md  — Release instructions covering platform packages, installers, checksums, signing and verification.
│   ├── WINDOWS-CHECK.md  — Checking an Adam build on Windows.
│   ├── access/
│   │   ├── access.cjs  — What each kind of agent can do in Adam, in one report: its tools (available and permitted), the canvas, files, local commands, and ev…
│   │   ├── access.test.cjs  — Exercises 3 named cases. Examples include “the report says per agent which tools, files, commands and sources it can use, and why a s…
│   │   ├── commands.cjs  — Registers tool descriptors and handlers, validates calls against grants and schemas, and tracks cancellation and timed-out operations.
│   │   └── commands.test.cjs  — Verification for commands.
│   ├── agents/
│   │   ├── helpers/
│   │   │   ├── agents.cjs  — Persists managed helper runs and their journal, tracks run state and delivers or cancels work.
│   │   │   ├── agents.test.cjs  — Exercises 9 named cases. Examples include “scoped AHP snapshot, pending approval, reconnect and cancellation of a turn, a handoff and…
│   │   │   ├── assignments.cjs  — Registers the public helper assignment tools and attaches their caller context.
│   │   │   ├── call-assignments.cjs  — Routes voice-started helper assignments and cancellations through the workspace.
│   │   │   ├── call-roles.cjs  — What the sessions that act for a voice call are told, by role, and what each of their turns is given.
│   │   │   ├── call-roles.test.cjs  — Exercises 3 named cases. Examples include “a scope names tools a session can have, and keeps only those of the task”.
│   │   │   ├── coordinate.cjs  — Dispatches an assignment to managed agents, waits for its result and propagates cancellation.
│   │   │   ├── coordinate.test.cjs  — Exercises 4 named cases. Examples include “pre-aborted coordination admits no run” and “an abort racing the worker registration ackno…
│   │   │   ├── diagnosis.cjs  — Builds helper diagnostics from the run record, tool calls and failure details.
│   │   │   ├── helper-sessions.test.cjs  — Exercises 1 named cases. Examples include “voice follow-ups continue their task's Codex thread; new work and protected books do not k…
│   │   │   ├── orchestrator.cjs  — The call's helper inbox and worker receipts belong to the book. A coordinator batch has a fixed end until its decision succeeds, incl…
│   │   │   ├── orchestrator.test.cjs  — Verification for orchestrator.
│   │   │   ├── rehearsal.cjs  — Emit a synthetic session over the real journal for field checks.
│   │   │   ├── results.cjs  — Retains large tool results and registers operations to read them back in parts.
│   │   │   ├── results.test.cjs  — Exercises 1 named cases. Examples include “a large result is kept whole in a file that can be searched and read in ranges”.
│   │   │   ├── session-notes.cjs  — What the journal says reaches the voice call without the assistant's asking, as developer notes, for two things it could not otherwis…
│   │   │   ├── session-notes.test.cjs  — Exercises 3 named cases. Examples include “what a helper puts on the page is told to the call once, with ids to point at” and “a disp…
│   │   │   ├── session-view.cjs  — Live visibility of agent sessions for whoever orchestrates them: the session tree (who asked, parent and children), what each is doin…
│   │   │   ├── session-view.test.cjs  — Exercises 2 named cases. Examples include “AHP: an orchestrator sees the session tree, tool calls, streamed output and completion liv…
│   │   │   └── tool-feedback.cjs  — What every tool call answers an agent with: how it went, before anything else.
│   │   ├── memory/
│   │   │   ├── context-links.cjs  — Files and folders linked into the voice conversation's context.
│   │   │   ├── context-links.mjs  — Menu entries for the files and folders linked to the voice conversation's context: adding them through the host's picker, and seeing…
│   │   │   ├── context-links.test.cjs  — Exercises 4 named cases. Examples include “links are references with kind, size or entries, and outlast a restart” and “a moved or de…
│   │   │   ├── context-links.test.mjs  — Exercises 1 named cases. Examples include “a link is named by its path in the workspace, or the last part of its path”.
│   │   │   ├── voice-memory.cjs  — What the voice assistant remembers in a workspace, kept in the workspace's own database so it outlasts a call and a restart.
│   │   │   └── voice-memory.test.cjs  — Exercises 6 named cases. Examples include “conversation and notes outlast a restart and brief the helper at the next call” and “notes…
│   │   ├── providers/
│   │   │   ├── cache-metrics.cjs  — Prompt-cache measurements for every model route, kept with the book as a bounded ring of samples in one keyed document.
│   │   │   ├── cache-metrics.test.cjs  — Exercises 8 named cases. Examples include “samples keep counts only, in a bounded ring kept in the document store” and “summary: miss…
│   │   │   ├── endpoint-cache.cjs  — What each OpenAI-compatible endpoint offers for provider-side prompt caching, in one place: the tool loop asks this module, never the…
│   │   │   ├── models.cjs  — Model providers and routing.
│   │   │   ├── models.mjs  — The Models settings pane: which provider and model each role runs on, and for every provider what it needs before it can answer (sign…
│   │   │   ├── models.test.cjs  — Exercises 11 named cases. Examples include “settings validate, persist privately, and never expose the key” and “a fresh book routes…
│   │   │   ├── provider-sessions.cjs  — The provider sessions a book created, and removing them where the providers keep them.
│   │   │   ├── provider-sessions.test.cjs  — Exercises 5 named cases. Examples include “collect and clear: the sessions a book names are its runs' and its voice helper's, and cle…
│   │   │   └── providers.cjs  — Invokes the GitHub CLI to read workflow runs and normalize their statuses for a workspace source.
│   │   ├── triggers/
│   │   │   ├── triggers.cjs  — Watches approved connections and starts agent turns when matching source events arrive.
│   │   │   ├── triggers.test.cjs  — Exercises 3 named cases. Examples include “a trigger is off until the user enables it, watches only approved connectors, and wakes th…
│   │   │   ├── wake-listener.cjs  — Watches source signals flagged for wake-up and delivers them to the agent wake handler.
│   │   │   └── wake-listener.test.cjs  — Exercises 3 named cases. Examples include “a flagged signal wakes the orchestrator through its listener; an unflagged one, or one it…
│   │   └── voice/
│   │       ├── attention.mjs  — Attention: where on the page something is happening, said by whatever knows and heard by whatever wants to look.
│   │       ├── attention.test.mjs  — Exercises 5 named cases. Examples include “what is attended reaches every listener until it stops listening” and “the same kind at th…
│   │       ├── call-session.cjs  — A call as an AHP session, and the two that share it.
│   │       ├── call-signals.cjs  — Connects voice call signals to their scoped listeners and call notes.
│   │       ├── codex-backend.cjs  — Runs voice through a signed-in Codex session and handles realtime events, helper interaction and usage.
│   │       ├── codex-backend.test.cjs  — Exercises 5 named cases. Examples include “the account app-server is started again on the next use after it disconnects, and the old…
│   │       ├── codex-embedded.cjs  — The Codex call without the Codex program: the same sign-in and the same realtime call, made by Adam's own module (native/adam-realtim…
│   │       ├── codex-embedded.test.cjs  — The Codex call made by Adam's own module: it answers the voice backend as the app-server client does, and a call made with it has the…
│   │       ├── codex.cjs  — The app-server is a process tree under the process law (host/processes.cjs): close() ends it with everything it started (the commands…
│   │       ├── handoff.cjs  — Tracks handoffs from a voice turn to a helper and the results returned to that turn.
│   │       ├── media.mjs  — Implements browser audio capture, realtime and pipeline calls, turn detection and timing measurements.
│   │       ├── media.test.mjs  — Exercises 2 named cases. Examples include “a turn starts on speech that lasts and ends on a pause, not on a click or a breath between…
│   │       ├── pipeline-backend.cjs  — A call with no realtime session at all: hearing, thinking and speaking are three separate services, and the loop between them is Adam…
│   │       ├── pointing.mjs  — Pointing: what the voice assistant (or a helper) is pointing out on the page, kept marked for as long as it is being talked about.
│   │       ├── pointing.test.mjs  — Exercises 5 named cases. Examples include “pointed at with nothing said, a thing is held for a while and then let go” and “it is held…
│   │       ├── port/
│   │       │   ├── auth.cjs  — How Adam proves who it is to a voice service, from the service's description (providers.cjs).
│   │       │   ├── connection.cjs  — One call to a realtime voice service, whichever it is and however it is reached: the voice port.
│   │       │   ├── dialect-openai.cjs  — The OpenAI realtime protocol, and the services that speak it with small differences (xAI).
│   │       │   ├── port-server.cjs  — A call on any service of the voice port, answering as the Codex app-server does.
│   │       │   ├── port.test.cjs  — Exercises 8 named cases. Examples include “a service is a description: the built-in ones, and one made of values that needs no code”.
│   │       │   └── providers.cjs  — What a realtime voice service is, as values: where it is, how Adam proves who it is there, how the audio travels and what it can do.
│   │       ├── scope.mjs  — Draws and animates the voice widget’s audio line and listening eye.
│   │       ├── session.cjs  — Selects the active voice backend and forwards IPC calls to the selected adapter.
│   │       ├── settings.cjs  — Defines voice-mode defaults, validates preferences and selects session, thread and recent-history options.
│   │       ├── source-watch.cjs  — Subscriptions for the voice helper: it watches a source and Adam hands it what changed as ADAM_SIGNAL developer notes during a call.
│   │       ├── startup.cjs  — How a call's helper thread starts, laid out so the provider can reuse its prompt.
│   │       ├── turn-tools.cjs  — Tracks observed turns and delegation timing and defines tools associated with voice turns.
│   │       ├── voice-backend.test.cjs  — Exercises 16 named cases. Examples include “the helper gets the role instructions and its reply to a handoff is spoken by the voice”…
│   │       ├── voice-eye.mjs  — The listening eye: what the voice widget's line does between the assistant's words.
│   │       ├── voice-eye.test.mjs  — Exercises 13 named cases. Examples include “no call: the line lies flat with its dot, and stays still” and “speaking, settling to the…
│   │       ├── voice-levels.test.mjs  — Exercises 1 named cases. Examples include “replies, errors and prompts are essential; progress is status; the rest is debug”.
│   │       ├── voice-log.mjs  — The voice widget's log: the shape it hangs in under the circle, and whether it follows new lines.
│   │       ├── voice-log.test.mjs  — Exercises 2 named cases. Examples include “the widget is sized by the window and the log hangs below the circle” and “the log follows…
│   │       ├── voice-results.cjs  — Results of work the voice assistant dispatched.
│   │       ├── voice-results.test.cjs  — Exercises 3 named cases. Examples include “every dispatch ends in one report: spoken, noted, or kept for the next call” and “a comman…
│   │       ├── voice-session.test.cjs  — Exercises 9 named cases. Examples include “Adam opens the session itself: the offer goes to the endpoint with the session it wrote, a…
│   │       ├── voice-startup.test.cjs  — Exercises 3 named cases. Examples include “the stable prefix depends on settings and tools only, in a fixed order” and “a start conti…
│   │       ├── voice-state.mjs  — Tracks call, input, output and helper-work state and derives the status shown by the voice widget.
│   │       ├── voice-state.test.mjs  — Exercises 11 named cases. Examples include “no call: nothing is heard, and a call that ends forgets everything” and “once the service…
│   │       ├── voice-tools.cjs  — Maps voice-facing tool names to workspace operations and defines the tools exposed to voice sessions.
│   │       ├── voice.mjs  — Renders the voice control and activity log, starts and stops calls, and reflects host and media events in the UI.
│   │       ├── xai-call.mjs  — A call whose audio travels through the host as PCM (`StreamCall`), with the same surface as the calls in `media.mjs` and no peer conn…
│   │       ├── xai-call.test.mjs  — Exercises 1 named cases. Examples include “the microphone’s samples become 16-bit PCM and back, clipped at full scale”.
│   │       └── xai-settings.cjs  — What a call on xAI's realtime voice API can be given (endpoint, default agent, voices, sample rate, the key's name in the Secrets Wal…
│   ├── api-programs/
│   │   ├── api.cjs  — API connections learned from the browser.
│   │   └── api.test.cjs  — Exercises 5 named cases. Examples include “recorded traffic is grouped into endpoints with shapes and auth hints, without secrets” an…
│   ├── app/
│   │   ├── electron/
│   │   │   ├── check-display.cjs  — Runs the real-app check on an isolated Linux display.
│   │   │   ├── PLATFORMS.md  — Adam on Linux and Windows: the host's platform questions.
│   │   │   ├── global-talk.cjs  — The talk key outside the window: optional (workspace-config.cjs globalTalk), for speaking to the voice assistant while another progra…
│   │   │   ├── global-talk.test.cjs  — Exercises 4 named cases. Examples include “a binding is named the way Electron names a global key” and “off registers nothing; toggle…
│   │   │   ├── main.cjs  — Electron main process. Opens the window and book, wires workspace, voice and subscription IPC, and launches packaged verification mod…
│   │   │   ├── preload.cjs  — Exposes the sandboxed renderer’s workspace, window, voice and spelling APIs and transfers subscription ports.
│   │   │   └── quit-recovery.cjs  — Saves the book before the app quits: asks to retry when the save fails, or to save an encrypted copy of an unsealed protected book.
│   │   ├── settings.cjs  — Resolves and validates the workspace folder from launch options, environment and saved settings.
│   │   ├── settings.test.cjs  — Exercises 1 named cases. Examples include “the workspace folder comes from the argument, the settings file, or a private default”.
│   │   ├── window/
│   │   │   ├── activity.mjs  — Displays a live view of local processes and agent runs without placing a canvas panel.
│   │   │   ├── effects.cjs  — Routes addressed UI effects to their current canvas objects and reports delivery.
│   │   │   ├── goto.mjs  — Go to: a quick way round the book (the `goto` key, Mod+P), by chapter, page, heading or words in the text.
│   │   │   ├── goto.test.mjs  — Exercises 1 named cases. Examples include “what is typed narrows the places: every word, in any order, the best first”.
│   │   │   ├── index.html  — Defines the Electron window’s document shell, canvas, footer, dialogs, stylesheets and script entry points.
│   │   │   ├── main.mjs  — Boots the editor, renders the chapter, handles input and layout, and coordinates host events with saves and redraws.
│   │   │   ├── recording.mjs  — Coordinates the canvas-independent recording overlay and restores the underlying browser view.
│   │   │   └── settings.mjs  — The settings dialog behind the cog.
│   │   ├── workspace-config.cjs  — How the workspace looks: column count, typefaces, sizes and text formatting.
│   │   ├── workspace-config.test.cjs  — Exercises 6 named cases. Examples include “a change is validated, stored, announced and survives a restart” and “a damaged file falls…
│   │   ├── helper-runs.test.cjs  — A helper run in Adam's own process on the real workspace with a stand-in provider.
│   │   ├── voice-results.test.cjs  — The voice's long results on the real workspace: parts that add up, search, outline and page references.
│   │   └── workspace.cjs  — Assembles services for an open book. Registers workspace commands, routes callers to handlers and closes owned resources.
│   ├── books/
│   │   ├── LIBRORUM-FORMAT.md  — Book file specification covering SQLite tables, format versions, journal integrity and protected books.
│   │   ├── book-crypto.cjs  — Sealing a book with its password.
│   │   ├── book-crypto.test.cjs  — Exercises 2 named cases. Examples include “sealing round-trips, and a wrong password, a changed byte or a weakened header reveal noth…
│   │   ├── book-import.cjs  — Importing assets from another book.
│   │   ├── book-import.test.cjs  — Exercises 5 named cases. Examples include “the registry lists every kind a book owns, and nothing of its history” and “each kind roun…
│   │   ├── book-portability.test.cjs  — Exercises 3 named cases. Examples include “a protected book sealed on Linux opens held in memory (Windows), keeps its paths, and open…
│   │   ├── book-search.cjs  — Registers `book.search`: searches the open book's pages, resources, sessions, conversation, changes and results under the same grants…
│   │   ├── book-session.cjs  — An open book: where its database file is while it is open, and, for a protected book, keeping the sealed file on disk up to date.
│   │   ├── book-store.cjs  — Manages SQLite book and chapter records, delegates ordered content to chapter-blocks, reconstructs the editing view, and persists wid…
│   │   ├── books-commands.cjs  — Tools for books and chapters, next to the page tools: list, create, rename and open chapters, move a page to another chapter, list th…
│   │   ├── books-commands.test.cjs  — Exercises 6 named cases. Examples include “chapter tools list, create, rename and open chapters; page tools work in the chapter showi…
│   │   ├── books-host.cjs  — The app's books: which book is open, and the commands that change that (list, create, rename, open, open a file, save a copy, set/cha…
│   │   ├── books-host.test.cjs  — Exercises 4 named cases. Examples include “switching books: nothing of book A is readable from book B, and A's workspace is closed co…
│   │   ├── books.mjs  — The book in the footer: its control (chapters.mjs draws it, before the chapter selector) opens the book's own menu: what the book is…
│   │   ├── chapters.mjs  — Renders footer navigation and menus for books, chapters and numbered pages.
│   │   ├── library.cjs  — The library of one project folder: which book files there are and which one is current.
│   │   ├── library.test.cjs  — Exercises 11 named cases. Examples include “the library lists book files with their title and protection, and keeps a missing one lis…
│   │   ├── librorum-file.cjs  — The book file: one SQLite database that is Adam's own application file format.
│   │   ├── librorum-file.test.cjs  — Exercises 6 named cases. Examples include “a book file is marked as ours and versioned; a closed book is exactly one file that passes…
│   │   └── to-nodes.cjs  — The format-9 migration: makes each canvas of a chapter a page row and puts every block in a node with a place on its page. Text that …
│   ├── browser/
│   │   ├── address.mjs  — The address a person types for a browser panel, as the full address the browser opens.
│   │   ├── address.test.mjs  — Exercises 4 named cases. Examples include “an address typed without a scheme gets one” and “this computer's own servers open over htt…
│   │   ├── browser-devtools.cjs  — Developer tools for an Adam browser session, kept by the host: console output and network traffic recorded from the page's debugging…
│   │   ├── browser-devtools.test.cjs  — Exercises 7 named cases. Examples include “console output and network requests are recorded for agents, with secrets replaced” and “t…
│   │   ├── browser-preload.cjs  — Observes sign-in forms in an embedded web page and sends the captured sign-in event to its host.
│   │   ├── browser-recordings.cjs  — Workflow recordings of the embedded browser.
│   │   ├── browser-recordings.test.cjs  — Exercises 2 named cases. Examples include “a named recording keeps only the requests made while it ran, redacted, and survives a rest…
│   │   ├── browser-signin.test.cjs  — Exercises 4 named cases. Examples include “a sign-in form is recognised by its fields, whatever the site calls them” and “two-step si…
│   │   ├── browser.cjs  — Owns embedded browser sessions, navigation, sign-in capture and the browser tools exposed to the workspace.
│   │   └── session-commands.cjs  — Registers browser session operations and checks the caller’s access to them.
│   ├── canvas/
│   │   ├── blocks/
│   │   │   ├── canvas.cjs  — Validates canvas documents and coordinates reads and changes against book storage.
│   │   │   ├── canvas.test.cjs  — Exercises 8 named cases. Examples include “a fresh book starts with one chapter and one empty page” and “the library describes the bo…
│   │   │   ├── chapter-blocks.cjs  — Stores ordered chapter blocks in SQLite and projects them into the page-shaped documents used by editing callers.
│   │   │   ├── chapter-blocks.test.cjs  — Exercises 2 named cases. Examples include “v1 overflow migrates to one chapter row and restores the reading and widget anchors” and “…
│   │   │   ├── document.mjs  — Converts editable DOM into block runs and back, preserving formatting, selections and caret positions.
│   │   │   ├── document.test.mjs  — Exercises 10 named cases. Examples include “colouring a range splits the runs at its edges and leaves the rest alone” and “colour cro…
│   │   │   ├── images.cjs  — Validates and handles inline image data in book documents.
│   │   │   ├── lists.mjs  — Nested lists: how deep a list item may go, and the branches a theme draws from an item to its sub-items (the 1930s theme: square bran…
│   │   │   ├── lists.test.mjs  — Exercises 3 named cases. Examples include “levels: only list items have one, within 0…4” and “Tab nests an item at most one level bel…
│   │   │   ├── nodes.mjs  — The rules of the block canvas, shared by the window and the host. A page is a canvas of nodes, called blocks (text, image, table, mat…
│   │   │   ├── nodes.test.mjs  — Exercises 15 named cases. Examples include “a block is on the page: the page runs from -0.5 to 0.5 about its centre” and “nothing ove…
│   │   │   ├── page-blocks.mjs  — What the page's blocks do beyond running text: list items that nest (Tab, Shift+Tab) and tables.
│   │   │   ├── runs.mjs  — runs.mjs
│   │   │   ├── tables.cjs  — Tables in the document: a block { kind: 'table', align, runs: [], rows, aligns }.
│   │   │   ├── text-colours.cjs  — The text colours of the document, read from the design tokens (renderer/tokens.css): every "--hue-<name>" there is one colour a run o…
│   │   │   ├── text-colours.test.cjs  — Exercises 6 named cases. Examples include “the palette is read from tokens.css and every colour is readable on black and on the white…
│   │   │   ├── text-styles.mjs  — The size and the font a run of text can carry, beside its marks, its link and its colour.
│   │   │   └── text-styles.test.cjs  — Exercises 4 named cases. Examples include “size and font are written and read as Markdown, alone, together and with a colour”.
│   │   ├── editing/
│   │   │   ├── canvas-diff.cjs  — What a save changed in the canvas, for the `canvas.updated` signal: the blocks and panels that are new, the ones whose content change…
│   │   │   ├── canvas-diff.test.cjs  — Exercises 5 named cases. Examples include “a save that changes nothing has an empty diff” and “new, rewritten and removed blocks and…
│   │   │   ├── canvas-save.cjs  — Validates and persists canvas edits, then records revision and change events.
│   │   │   ├── canvas-updated.test.cjs  — Exercises 5 named cases. Examples include “canvas.updated names what a save added and changed, and who made it” and “voice.status pub…
│   │   │   ├── canvas-write.cjs  — Agent-facing canvas commands: write rich text from Markdown, erase blocks, open and close panels, and turn or show pages.
│   │   │   ├── canvas-write.test.cjs  — Exercises 14 named cases. Examples include “markdown becomes canvas blocks with marks and links” and “canvas.write appends before the…
│   │   │   ├── format-actions.mjs  — Supplies contextual text, table and selection actions to the window.
│   │   │   ├── history.mjs  — Undo and redo of the user's own changes to the document (main.mjs hooks it into queueOperation).
│   │   │   ├── history.test.mjs  — Exercises 14 named cases. Examples include “an edit is undone and redone from what it did to the model” and “a kind of change it has…
│   │   │   ├── logical-edit.cjs  — Resolve tool targets against the current projection on every optimistic retry.
│   │   │   ├── page-history.cjs  — What each change to the document took away and put in its place, kept in the book. A save replaces the chapter's pages whole, so with…
│   │   │   └── page-history.test.cjs  — Verification for page history.
│   │   ├── export/
│   │   │   ├── export-window.cjs  — The app's side of exporting: the save dialog, and PDF printing in a hidden window.
│   │   │   ├── export.cjs  — Exporting a page, a chapter or a whole book as a document.
│   │   │   ├── export.mjs  — export.mjs
│   │   │   ├── export.test.cjs  — Exercises 4 named cases. Examples include “Markdown keeps every block kind and mark, escapes what would read as syntax” and “standalo…
│   │   │   └── selection.mjs  — Restores selection endpoints and maps them to stable logical addresses for export.
│   │   ├── layout/
│   │   │   ├── canvas-places.cjs  — Where things stand on a page, as the tools read and check it: the units and their wording in tool descriptions and errors, default wi…
│   │   │   ├── canvas-places.test.cjs  — Exercises 6 named cases. Examples include “a place is given in the page's own units, and the old ones are refused by name” and “a box…
│   │   │   ├── canvas-view.cjs  — Builds canvas overviews and selections and registers tools for inspecting the current view.
│   │   │   ├── canvas-view.test.cjs  — Exercises 5 named cases. Examples include “overview merges document, measured layout and a suggested placement” and “stale geometry i…
│   │   │   ├── chapter-flow.cjs  — A chapter's stored pages, as the page-by-page layout left them, made into flowing text (docs/plan-flowing-text.md, decision 2). The l…
│   │   │   ├── chapter-flow.mjs  — A layout address names a position in chapter content.
│   │   │   ├── chapter-flow.test.cjs  — Verification for chapter flow.
│   │   │   ├── chapter-flow.test.mjs  — Exercises 2 named cases. Examples include “sentence boundaries and a pinned interval paginate without changing paragraph identity or…
│   │   │   ├── guides.mjs  — Alignment on a page: the lines the page and the other nodes offer (edges and middles), and a moved or sized node drawn to one when it…
│   │   │   ├── guides.test.mjs  — Exercises 4 named cases. Examples include “a node let go near the middle of the page is in the middle, and the guide says so” and “a …
│   │   │   ├── layout.cjs  — Validates panel descriptions and registers workspace operations for panel layout.
│   │   │   ├── layout.css  — Defines the geometry of page columns, panel placement and associated editor controls.
│   │   │   ├── layout.mjs  — Layout containers: how wide a panel is in columns, how its size and padding are painted, and how the workspace's container settings (…
│   │   │   ├── layout.test.mjs  — Exercises 7 named cases. Examples include “a panel spans what it asks for, within the layout” and “a dragged width snaps to whole col…
│   │   │   ├── page-reference.cjs  — Resolves numbered pages and block IDs against a captured chapter revision and measured view.
│   │   │   ├── page-reference.test.cjs  — Exercises 1 named cases. Examples include “rendered columns interleave content and panels, count spans once, and keep pins separate”.
│   │   │   ├── panel-layout.cjs  — Where a panel sits and how big it is, kept in its placement: the column it starts in, how many columns it spans (1 or 2, snapped by t…
│   │   │   ├── panel-layout.test.cjs  — Exercises 4 named cases. Examples include “placement size fields are checked with named errors” and “a placement patch keeps what it…
│   │   │   ├── placements.mjs  — The arithmetic of a move: the nodes of a selection translated together and clamped to the page as a group (`translate`, `unmoved`), a…
│   │   │   ├── placements.test.mjs  — Exercises 3 named cases. Examples include “a selection moves as one: the others keep their places beside the one grabbed” and “a move…
│   │   │   ├── scale.mjs  — The page has a fixed size and the window scales it (docs/plan-flowing-text.md, "a fixed page"): the canvas is laid out at its own siz…
│   │   │   └── templates.mjs  — Design templates: where a page's text blocks stand and how each is set, with nothing written in them. A template is laid out on sheet…
│   │   ├── search/
│   │   │   ├── query.cjs  — Matches canvas passages and placed panels in the selected book, chapter or page.
│   │   │   └── search.mjs  — Workspace search: Ctrl+F (Cmd+F) opens a bar over the page and finds text on every page, headings and body alike, through the host's…
│   │   └── views/
│   │       ├── canvas.css  — Styles the page editor, canvas controls, panels and other visible workspace surfaces.
│   │       ├── drag.mjs  — Moving things by dragging, one mechanism for all of them.
│   │       ├── drag.test.mjs  — Exercises 9 named cases. Examples include “insertionIndex: before the box whose middle the point is above, along a column” and “inser…
│   │       ├── edges.mjs  — Resizing a block by its sides and scaling it by its bottom-right corner, on a selected block or with the layout key held. A side drag…
│   │       ├── moves.mjs  — Connects drag interactions to block, panel, page and chapter moves.
│   │       ├── node-selection.mjs  — The nodes selected on the canvas, to move, resize, turn and delete together: a drag that begins on bare page draws a rectangle that s…
│   │       ├── outlines.mjs  — Holding Ctrl shows the canvas's layout containers: the page area, the columns with the gaps between them, and the panels; and what ca…
│   │       ├── page-wheel.mjs  — Turning pages with the wheel: over a part of the page that does not scroll, a wheel notch down goes to the next page and a notch up t…
│   │       ├── page-wheel.test.mjs  — Exercises 5 named cases. Examples include “one mouse notch turns one page, either way” and “a trackpad swipe turns one page: small de…
│   │       ├── panels.mjs  — Builds the panels displayed on a page and connects their views to source updates.
│   │       ├── settle.mjs  — What the window does when the host refuses a save for a reason other than a newer revision (a document the host will not take as it i…
│   │       └── settle.test.mjs  — Exercises 4 named cases. Examples include “each waiting change is saved on its own: what the host takes is kept, what it refuses is g…
│   ├── dev/
│   │   ├── check.cjs  — Runs the parts of the real-app check, each in an app and state of its own, and prints a table of results, seconds and steps.
│   │   ├── icon/
│   │   │   ├── adam-app.png  — Rendered application tile used as a branding asset.
│   │   │   ├── adam-mark-dark-ink.png  — Dark standalone Adam mark.
│   │   │   ├── adam-mark.png  — Light standalone Adam mark.
│   │   │   ├── make-icon.py  — Processes the original artwork into light and dark marks, an application tile, PNG sizes and a Windows icon.
│   │   │   └── source.png  — Original artwork supplied to the icon generator.
│   │   ├── measure-prompt-cache.cjs  — Measures provider-side prompt caching through a tool-loop task on an OpenAI-compatible endpoint.
│   │   ├── measure-startup-cache.cjs  — Measures prompt reuse at voice and helper startup on the signed-in Codex route: a cold start, a quick reconnect, a restart after a ca…
│   │   ├── readme-media.cjs  — Records the animations in the README from the running app: the voice card through a call, widgets and live panels arriving on a page,…
│   │   ├── spool-paint.py  — Paints the backdrop of the spool theme (ui/themes/spool.css): a sun-bleached oil painting.
│   │   ├── structure-baseline.cjs  — Captures and compares command descriptors, callers, guide topics and saved-book fixtures.
│   │   └── xai-voice-try.cjs  — A live try of xAI's realtime voice API, as voice/port/dialect-openai.cjs speaks it.
│   ├── docs/
│   │   ├── canvas-mechanics-review.md  — Superseded note on the canvas before the block canvas (format 9).
│   │   ├── helper-branching-evidence/
│   │   │   ├── adam.cjs  — Exercise the main checkout's provider adapter with a stable synthetic MCP server.
│   │   │   ├── adam.jsonl  — adam.jsonl
│   │   │   ├── claude.jsonl  — claude.jsonl
│   │   │   ├── codex.jsonl  — codex.jsonl
│   │   │   ├── disk.py  — disk.py
│   │   │   ├── growing.py  — growing.py
│   │   │   ├── leaf.py  — leaf.py
│   │   │   └── probe.py  — probe.py
│   │   ├── helper-branching.md  — Investigation of 8 December 2026, using Codex CLI 0.174.0 with GPT-6.2 Astra and Claude Code 2.1.335 with Sonnet 5.5.
│   │   ├── plan-embed-codex-realtime.md  — Goal: stop spawning the stock `codex` binary for the voice call. Instead vendor a
│   │   └── plan-flowing-text.md  — Written 2026-12-07. Steps 1 and 2 are built, the storage half of step 3, and the window's half of step 4; each says below what it did…
│   ├── guide/
│   │   ├── access.md  — Finding out what you can do. Ask the workspace what you hold and what is permitted before you try, and read refusals for what they say.
│   │   ├── apis.md  — API contracts and utilities. A recorded workflow can become an API contract and reusable utilities that run with a saved credential,…
│   │   ├── books.md  — Books. A book is the whole workspace in one file; agents can list and rename, and everything else about books is the user's.
│   │   ├── browser.md  — The embedded browser. A browser panel shows a web page inside Adam; agents can read the page and its traffic, sign in with a saved lo…
│   │   ├── chapters-and-pages.md  — Chapters and pages. A book is chapters, and a chapter is numbered pages; these tools list, open, create and move them, and turn the pages of the chapter showing.
│   │   ├── commands.md  — Running commands. An agent runs a local command with `shell.run`; it appears in a shell widget on the page, where the user sees it, a…
│   │   ├── dispatch.md  — Dispatching work to helpers. Longer work is handed to a helper: a background run with its own tools that reports back when it ends.
│   │   ├── export.md  — Export. A page, a chapter or the whole book can be saved as Markdown, standalone HTML or PDF.
│   │   ├── guide.cjs  — The guide: how Adam works and how to do things in it, as Markdown files in desktop/guide/, one per topic.
│   │   ├── guide.test.cjs  — Exercises 2 named cases. Examples include “the guide lists its topics with title and summary, reads one, and names the topics when as…
│   │   ├── index.md  — Guide index. The topics of the Adam guide, each with what it covers; read one with `guide.read { topic }`.
│   │   ├── keys-and-gestures.md  — Keys and gestures. Everything the user does with the mouse and keyboard in the window: turning pages, writing, moving things, menus a…
│   │   ├── mcp-and-sharing.md  — MCP servers and sharing. Adam can use the tools of external MCP servers the user connected, and can share parts of the workspace with…
│   │   ├── memory-and-context.md  — Memory and context. The voice assistant keeps notes and the conversation across calls, and the user can link files and folders to the…
│   │   ├── models.md  — Models. Which model does what, and what the user needs for each to work.
│   │   ├── overview.md  — What Adam is. Adam is a book of pages with a voice assistant and background helpers that read, write and act on it.
│   │   ├── panels.md  — Panels. A panel is a live box on a page: a source list, a browser, a terminal, a command or a widget.
│   │   ├── reading.md  — Reading the canvas. How to see what is on the pages, what the user has selected, and where things are.
│   │   ├── secrets.md  — The Secrets Wallet. Credentials are kept in the book's wallet; agents refer to them by name and never see a value.
│   │   ├── sources.md  — Sources. A source is a live set of entries (files, Git status, running work, a feed, a mailbox) that panels show and agents can read,…
│   │   ├── themes.md  — Appearance and themes. The look of the book is a setting of the book: type, spacing, density and a theme, changed live.
│   │   ├── triggers-and-schedules.md  — Triggers and schedules. Work can start by itself: when a connected source changes (a trigger) or at a time (a schedule).
│   │   ├── troubleshooting.md  — When something fails. What the common errors mean and what to do next, for agents and for the user.
│   │   ├── tutorial.md  — Tutorial: a first session. A walk through one sitting with Adam: a call, a page, a widget, a command, a chapter and a protected book.
│   │   ├── user-only.md  — What only the user can do. The actions no agent has a tool for, and where the user does each.
│   │   ├── widget-libraries.md  — Widget libraries. Scripted widgets can use external libraries (charts, diagrams) that the user has approved once and that Adam then s…
│   │   ├── widget-scripts.md  — Widget scripts. An html element of a widget can carry a script that draws freely and talks to the workspace through the `adam` object.
│   │   ├── widgets.md  — Widgets. A widget is a panel you compose from elements: text, fields, choices, tables, progress, buttons and drawings, with live stat…
│   │   └── writing.md  — Writing on the canvas. Text goes onto a page as Markdown, as a block with a place of its own; blocks can then be revised, replaced, erased, placed and moved by id.
│   ├── integrations/
│   │   ├── adam-call.cjs  — Command-line client for submitting a workspace tool call to the running app.
│   │   ├── ahp-client.cjs  — Starts the stdio bridge in AHP mode.
│   │   ├── ahp-follow.cjs  — Following the sessions of another AHP host: Adam as a client of a host that is not itself (Harness2's per-repository host, another ag…
│   │   ├── ahp-follow.test.cjs  — Exercises 4 named cases. Examples include “another host's sessions are followed: its actions are told as session signals, once” and “…
│   │   ├── local-api.cjs  — Serves workspace requests over local IPC for clients running outside the Electron window.
│   │   ├── local-api.test.cjs  — Exercises 2 named cases. Examples include “a worker run gets its own MCP attachment with exactly its tools, routed as that run, until…
│   │   ├── mcp-client.cjs  — Starts the stdio bridge in MCP mode.
│   │   ├── mcp-servers.cjs  — External MCP servers Adam uses: the user connects them in Settings, MCP.
│   │   ├── mcp-servers.test.cjs  — Exercises 3 named cases. Examples include “an external stdio MCP server: tools registered under namespaced names, called through the…
│   │   ├── mcp-settings.mjs  — Settings, MCP: the external MCP servers Adam uses, and Settings, Sharing: what Adam itself shares with outside MCP clients and which…
│   │   ├── sharing.cjs  — What Adam shares with outside MCP clients (another Adam, Claude, ChatGPT through a tunnel, an inspector), and with whom.
│   │   ├── sharing.test.cjs  — Exercises 3 named cases. Examples include “a new workspace shares nothing; a client gets only its scope inside the workspace's, check…
│   │   └── stdio-client.cjs  — Connect an MCP stdio client to the running app's private local server: a unix socket on Linux, a named pipe on Windows (platform.cjs…
│   ├── native/
│   │   └── adam-realtime/
│   │       ├── .gitignore  — .gitignore
│   │       ├── Cargo.lock  — Cargo.lock
│   │       ├── Cargo.toml  — Cargo.toml
│   │       ├── build.cjs  — Builds the call module (adam-realtime.node) for a target with cargo, optimized and stripped.
│   │       ├── build.rs  — build.rs
│   │       ├── dev/
│   │       │   ├── live-backend.cjs  — A real call through Adam's voice backend with the module in place of the Codex program, by hand only: electron43 dev/live-backend.cjs…
│   │       │   └── live-call.cjs  — A real call through the addon, by hand only: electron43 dev/live-call.cjs [seconds] Uses the Codex sign-in on this machine. A hidden…
│   │       ├── rust-toolchain.toml  — rust-toolchain.toml
│   │       └── src/
│   │           ├── auth.rs  — auth.rs
│   │           ├── client.rs  — client.rs
│   │           └── lib.rs  — lib.rs
│   ├── package-lock.json  — Resolved versions and integrity hashes for the desktop dependency tree.
│   ├── package.json  — Desktop package identity, Electron entry point, runtime dependencies and Vite development command.
│   ├── packaging/
│   │   ├── archive.cjs  — Zip and tar.gz with Node's own zlib, so the build needs no archiver package or system zip tool.
│   │   ├── build.cjs  — Assembles Linux, Windows and macOS Electron distributions, produces platform archives and writes checksums.
│   │   ├── check-adam.ps1  — Runs the Adam release self-check with the package's own executable (no Node needed).
│   │   ├── check-installed-voice.cjs  — Checks an installed Adam's voice backend: the native call module lists voices when present, else the missing Codex CLI is reported.
│   │   ├── file-type.cjs  — Registers (or removes) the .librorum file type for the current user, so a double-click on a book file opens it in this Adam: `adam --…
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
│   │   ├── packaging.test.cjs  — Exercises 16 named cases. Examples include “zip: written archives read back, are byte-identical across runs, and keep Unix modes when…
│   │   ├── plist.cjs  — Apple's XML property lists, as far as an app bundle's Info.plist uses them: dict, array, string, true, false, integer and real.
│   │   ├── regression-groups.cjs  — The parts of the real-app check a whole run takes, each run with a book and profile of its own.
│   │   ├── release.json  — Shared product identity, platform executable names and release packaging metadata.
│   │   └── self-check.cjs  — The release self-check: runs a packaged Adam's --verify-workspace check on throwaway state and says PASS or FAIL.
│   ├── runtime/
│   │   ├── PLATFORMS.md  — Processes and terminals on Linux and Windows.
│   │   ├── cancel.cjs  — Carries cancellation through asynchronous command handlers and exposes checkpoints for interrupted operations.
│   │   ├── cancel.test.cjs  — Exercises 1 named cases. Examples include “a timed-out command is stopped by the backend even though its handler ignores the signal”.
│   │   ├── guard.py  — The process guard: the kernel's half of the process law (desktop/runtime/processes.cjs).
│   │   ├── platform/
│   │   │   ├── index.cjs  — The one place that chooses the operating system's process and terminal layer.
│   │   │   ├── posix.cjs  — The process and terminal layer on Linux and macOS: see index.cjs for the interface and PLATFORMS.md for the reasons.
│   │   │   ├── windows-command.cjs  — Windows command lines, executable lookup and environments: pure functions, tested on any system (platform.test.cjs).
│   │   │   └── windows.cjs  — The process and terminal layer on Windows: see index.cjs for the interface and PLATFORMS.md for the reasons.
│   │   ├── platform.cjs  — The host's platform layer: every question whose answer depends on the operating system, answered in one place, one implementation per…
│   │   ├── platform.test.cjs  — Exercises 14 named cases. Examples include “Windows: npm .cmd shims resolve to the program they run, an .exe as it is, a missing prog…
│   │   ├── platform.test.mjs  — Exercises 11 named cases. Examples include “the platform is chosen in one place and has both interfaces” and “Windows arguments survi…
│   │   ├── posix/
│   │   │   ├── adam-posix.c  — adam-posix: the process guard and the pseudoterminal for Linux and macOS, in one program.
│   │   │   └── build.cjs  — Builds runtime/posix/adam-posix from adam-posix.c: the process guard and pseudoterminal for Linux and macOS (PLATFORMS.md).
│   │   ├── processes.cjs  — Starts and owns process trees, propagates cancellation and cleans them up when their owner closes.
│   │   ├── processes.test.cjs  — Exercises 10 named cases. Examples include “the guard runs here; a tree ends with its owner, grandchildren, nohup and setsid double f…
│   │   ├── runtime.test.mjs  — Exercises 4 named cases. Examples include “PTY handles measured resize, command echo, bounded replay, and explicit stop” and “stoppin…
│   │   ├── terminal.mjs  — Owns terminal sessions and retained output history, forwarding input, resize and shutdown to the platform layer.
│   │   ├── terminal.py  — PTY bridge for Linux and macOS.
│   │   ├── win/
│   │   │   ├── adam-win.c  — Native Windows helper that owns child process trees and provides a pseudoterminal.
│   │   │   └── build.cjs  — Builds runtime/win/adam-win.exe (x64) from adam-win.c with clang and lld, on Linux or on Windows.
│   │   └── windows.test.mjs  — Exercises 10 named cases. Examples include “Windows: a tree ends with its owner, detached children and orphans included; one adopted…
│   ├── schedules.js  — Parses cron expressions and runs scheduled callbacks.
│   ├── shell/
│   │   ├── command-notes.cjs  — What becomes of a command reaches the voice call without the assistant's asking, at the right moment, as a developer note tied to the…
│   │   ├── command-status.test.cjs  — Exercises 16 named cases. Examples include “voice: approving a command during the call reaches the call as one note with the outcome,…
│   │   ├── shell.cjs  — Subprocesses that agents launch, each shown in a shell widget on the canvas.
│   │   ├── shell.test.cjs  — Exercises 5 named cases. Examples include “an allowed command runs at once in a shell widget, streams output, takes input and reports…
│   │   └── terminal-commands.cjs  — Adapts terminal tools to owned platform terminal sessions.
│   ├── sources/
│   │   ├── SOURCES.md  — Contract for source registration, journal events, subscriptions, schedules and panels that consume source entries.
│   │   ├── connectors/
│   │   │   ├── adapters.js  — Installs built-in workspace data sources and translates external records into live source entries.
│   │   │   ├── book-sources.cjs  — Sources kept in the book: records that an agent, or a script an agent or the user runs, hands to Adam to keep (source.put).
│   │   │   ├── book-sources.test.cjs  — Exercises 4 named cases. Examples include “the first put makes a source in the book; later puts add, update and remove by id” and “wh…
│   │   │   ├── connections.cjs  — Connections: the outside feeds a workspace is wired to.
│   │   │   ├── connections.test.cjs  — Exercises 8 named cases. Examples include “connections become sources at once and are restored at the next start if they were live” a…
│   │   │   ├── mailbox.cjs  — The inbox of a book.
│   │   │   ├── mailbox.test.cjs  — Exercises 3 named cases. Examples include “mail found in the folder is taken into the book and read from there” and “a message read e…
│   │   │   └── managed-projector.js  — Projects managed-agent session events into live source updates.
│   │   ├── projection.mjs  — A source projection kept current from subscription frames (snapshot, event, checkpoint, reset, revoked), as the host delivers them.
│   │   ├── projection.test.mjs  — Exercises 2 named cases. Examples include “a projection applies snapshot, changes, status, checkpoint, reset and revoked” and “projec…
│   │   ├── queries.cjs  — Registers source queries and journal reads for authorized workspace callers.
│   │   ├── session-events.js  — What an AHP action says happened in a session, in one vocabulary for everyone who follows sessions: the tool-call face (host/session-…
│   │   ├── signals.js  — Filters and delivers book signals to scoped subscribers and handles resuming from a cursor.
│   │   ├── sources.test.js  — Exercises 12 named cases. Examples include “atomic projection, idempotent batch and scoped cursor survive restart” and “two subscribe…
│   │   ├── store.js  — The live-sources store: a journal of events (live_events), the current entries of every source (live_entries), the batches already ap…
│   │   ├── subscriptions.mjs  — Subscriptions from the host arrive as MessagePorts: the host answers `adam.subscribe` with an id and transfers a port carrying that id.
│   │   ├── subscriptions.test.mjs  — Exercises 2 named cases. Examples include “a waiting port is kept under its id; a second one for the id takes its place” and “past th…
│   │   └── validation.js  — Provides identifier and record predicates and an assertion helper for source operations.
│   ├── test/
│   │   ├── LIVE-CHECKS.md  — Live checks: signals, the eye, pointing, sessions.
│   │   ├── action-routing-check.cjs  — Verification for action routing check.
│   │   ├── blocks-check.cjs  — Real-app check for the block canvas: written blocks stand at their places, one put over others makes them make way, a write too long …
│   │   ├── browser-workflow-check.cjs  — Real-app check of workflow recording and sign-in capture in the embedded browser, against a small login form and a fake API served he…
│   │   ├── canvas-features-check.cjs  — Exercises tables, nested lists, scrollbars, tall widgets and drag feedback through the Electron window.
│   │   ├── canvas-layout-check.cjs  — Real-app check, by hand, for the page as a canvas of blocks: New ▸ Text and Widget ▸ in the page menu, a Ctrl-dragged block showing o…
│   │   ├── codex-embedded-check.cjs  — Exercise the helper workflow in the real Settings dialog and restore both settings stores.
│   │   ├── codex-route-thinking.cjs  — An experiment, not a check: on a call Codex opens, can a model of another provider think?
│   │   ├── codex-session-update.cjs  — An experiment, not a check: does the session Codex opens for a call accept a session.update from our side of its data channel?
│   │   ├── command-status-check.cjs  — Real-app check: the user approves a command in its shell widget (the Run button) and whoever started it learns of it without asking.
│   │   ├── connector-check.cjs  — Real-app check of a connector (a command connection): proposed, it does nothing; approved, the book runs it, what it puts lands in th…
│   │   ├── context-check.cjs  — Real-app checks for files and folders linked to the conversation's context.
│   │   ├── editing-check.cjs  — Real-app check of editing across blocks, driven by the window's own keyboard (sendInputEvent) and the clipboard: Ctrl+B over a select…
│   │   ├── electron-check.cjs  — The parts of the real-app check by name, and the one a started app runs.
│   │   ├── headless.cjs  — The real workspace with no window, for unit tests of what the host does by itself.
│   │   ├── page.cjs  — The page driver of the real-app check: keys, pointer, selection, menus and where nodes are drawn, as short calls.
│   │   ├── parts.test.cjs  — Holds that every part a whole check runs is a part of the check.
│   │   ├── fake-cache-endpoint.cjs  — A stand-in chat-completions endpoint for tests and the dry run of the measurement script.
│   │   ├── fixtures/
│   │   │   ├── format-one.cjs  — Writes a format-1 book for migration checks.
│   │   │   ├── structure-baseline/
│   │   │   │   ├── README.md  — Captured from revision `39414a3` on Node 24.20.0. From the repository root, run:
│   │   │   │   ├── baseline.json  — Frozen descriptors, caller permissions and behavior readout from the pre-migration workspace.
│   │   │   │   ├── canvas.librorum  — Plain pre-migration book used to verify document, layout and widget portability.
│   │   │   │   ├── migration.json  — Expected additive tool descriptors and other intentional differences from the frozen baseline.
│   │   │   │   └── protected.librorum  — Sealed pre-migration book used to verify protected-format portability.
│   │   │   └── widget-libraries/
│   │   │       ├── d3.LICENSE.txt  — Redistribution terms for d3.
│   │   │       ├── d3.min.js  — Vendored D3 browser bundle for the widget library integration check.
│   │   │       ├── uPlot.LICENSE.txt  — Redistribution terms for uPlot.
│   │   │       ├── uPlot.esm.js  — Vendored uPlot ES module for the widget library integration check.
│   │   │       └── uPlot.min.css  — Vendored uPlot stylesheet loaded alongside its plotting module.
│   │   ├── keys-check.cjs  — Exercises customizable keyboard bindings and their settings pane through window input.
│   │   ├── layout-check.cjs  — Real-app checks for the layout interactions: column-snapped resizing of a panel, Ctrl outlines, Ctrl+scroll adjustments, and that Ctr…
│   │   ├── libraries-check.cjs  — Real-app checks for widget libraries: two real libraries of different shapes (uPlot, an ES module with a stylesheet; d3, a classic UM…
│   │   ├── mcp-check.cjs  — Real-app checks for MCP in both directions and live session visibility: an external stdio MCP server connected through the host and u…
│   │   ├── mod.cjs  — The keys the checks press, by platform, as the window's own defaults have them (renderer/ keys.mjs): the command key for shortcuts an…
│   │   ├── moves-check.cjs  — Verifies footer controls, chapter naming and drag-to-move behavior with real window input.
│   │   ├── new-text.cjs  — Helper for the real-app checks: makes a text block by hand through the page menu (New ▸ Text), moves the pointer to set its size and …
│   │   ├── placements-check.cjs  — Real-app check for moving a selection: a text block, a picture and a widget selected with Shift and a click and Ctrl-dragged go as on…
│   │   ├── sessions-check.cjs  — Real-app check of followed hosts and the rehearsal (ADAM_REHEARSE): Settings, Connections lists the agent hosts with a way to follow…
│   │   ├── shell-text.cjs  — The shell text the real-app check runs, for the shell it runs in: sh on Linux, cmd.exe on Windows (host/platform.cjs shell({ checking…
│   │   ├── shots-check.cjs  — Screenshots of the main surfaces, for comparing a theme before and after a change.
│   │   ├── structure-migration-check.cjs  — Exercises the shipped guide, a fixture-backed voice call, canvas editing, widgets, approval, chapters and book reopening.
│   │   ├── terminal-check.cjs  — Real-app check of what the page menu's Terminal and Processes give the user, driven by the window's own mouse and keyboard (sendInput…
│   │   ├── theme-acceptance.cjs  — The theme acceptance check (renderer/DESIGN.md, "Theme contract"), run on the real app by electron-check.cjs and on the Vite preview…
│   │   ├── undo-check.cjs  — Verifies undo and redo across editor actions through real window input.
│   │   ├── voice-eye-check.cjs  — The voice widget in the running app: the listening eye through its states, and the page text wrapping around the keyhole at several p…
│   │   ├── voice-session-check.cjs  — Exercises a pipeline voice call through the real application using fixture speech and model services.
│   │   └── xai-voice-check.cjs  — Real-app check of a call on xAI's realtime voice API, against a WebSocket server made up for it.
│   ├── ui/
│   │   ├── DESIGN.md  — Adam design system.
│   │   ├── action-routing.mjs  — Resolves context menu targets and action applicability from the pointer and selection.
│   │   ├── classes.css  — Defines reusable named UI classes shared by the app and widget authors.
│   │   ├── design.test.mjs  — Exercises 6 named cases. Examples include “the stylesheets take colours, type, radii, motion and layers from the tokens” and “every c…
│   │   ├── frame.css  — Styles the document hosted inside a scripted widget frame.
│   │   ├── keys.mjs  — The window's key bindings: which keys run which action, and which key is held to move and resize things on the page (the layout key).
│   │   ├── keys.test.mjs  — Exercises 9 named cases. Examples include “the host accepts exactly the actions, layout keys and number of bindings the window has” a…
│   │   ├── naming.mjs  — Naming in place, with no dialog: a name on screen (the chapter selector, the book control, an entry of a menu) turns into a text fiel…
│   │   ├── scrollbar.mjs  — The scrollbar component: one track for any scrollable area, drawn as a stack of short horizontal bars (segments) when the theme shows…
│   │   ├── scrollbar.test.mjs  — Exercises 5 named cases. Examples include “a track holds one segment per pitch, within bounds” and “the lit segments cover the part i…
│   │   ├── spelling.mjs  — Spelling in the page menu: the word under a right-click, as text offsets, for the spell checker to judge and a suggestion to replace.
│   │   ├── spelling.test.mjs  — Exercises 4 named cases. Examples include “the word under a click, by offset” and “apostrophes and hyphens belong to a word only insi…
│   │   ├── style-classes.cjs  — The shared CSS classes of the app (renderer/classes.css), read from the stylesheet itself: each "@class name: purpose" comment there…
│   │   ├── theme.mjs  — The theme in effect (DESIGN.md, "Theme contract"): its stylesheet goes in after the app's own, and <html> carries theme-<name> and de…
│   │   ├── theme.test.mjs  — Exercises 3 named cases. Examples include “no text can close the style element it is written into” and “ordinary stylesheets are left…
│   │   ├── themes/
│   │   │   ├── 1930s.css  — Theme "1930s": a printed book of the 1930s, in the dark (DESIGN.md, "Theme contract").
│   │   │   ├── OFL-1930s.txt  — Font attribution and SIL Open Font License terms for the bundled typeface.
│   │   │   ├── OFL-Caladea.txt  — Font attribution and SIL Open Font License terms for the bundled typeface.
│   │   │   ├── OFL-NotoSansMono.txt  — SIL Open Font License 1.1 text for Noto Sans Mono, embedded in the spool theme.
│   │   │   ├── dark.css  — Theme "dark": the default look of Adam.
│   │   │   ├── plain.css  — Theme "plain": a deliberately different, plain test theme (DESIGN.md, "Theme contract"):
│   │   │   └── spool.css  — The spool theme: token values and role-class styles, with Noto Sans Mono embedded as "Adam Console Mono".
│   │   ├── themes.cjs  — Themes: one stylesheet that restyles Adam through its tokens, role classes and states (renderer/DESIGN.md, "Theme contract").
│   │   ├── themes.test.cjs  — Exercises 7 named cases. Examples include “the built-in themes are the files in renderer/themes, the default first, and each keeps to…
│   │   ├── tokens.css  — Defines shared design tokens for colour, typography, spacing and motion.
│   │   └── ui.mjs  — Provides shared DOM controls, forms, notices, clipboard helpers and the renderer’s workspace call function.
│   ├── value-template.cjs  — Expands declared value references and interpolated arguments for widgets and API programs.
│   ├── wallet/
│   │   ├── oauth.cjs  — OAuth sign-ins kept in the Secrets Wallet (kind oauth): the user signs in once in the browser, and Adam keeps and renews the tokens.
│   │   ├── wallet.cjs  — The Secrets Wallet: named credentials (API keys, tokens, logins) kept in one place.
│   │   └── wallet.test.cjs  — Exercises 2 named cases. Examples include “a secret is stored encrypted, never listed, and handed out only for an allowed use” and “c…
│   └── widgets/
│       ├── libraries-pane.mjs  — Settings, Libraries: the external libraries scripted widgets may load.
│       ├── resources.cjs  — The book format migration calls this in its own transaction. Earlier books store one definition with each placement. Their placement…
│       ├── widget-actions.cjs  — Behaviour for widgets: methods and event bindings.
│       ├── widget-actions.test.cjs  — Exercises 6 named cases. Examples include “an index widget opens pages and jumps to headings by itself, through bound methods and bui…
│       ├── widget-frame.cjs  — The document a scripted widget element runs in.
│       ├── widget-identity.cjs  — Resolves the shared widget identity of a placement, including the legacy panel ID.
│       ├── widget-libraries.cjs  — Libraries scripted widgets may load: code the user chose to trust, fetched once by the host from a URL or a local file, kept with its…
│       ├── widget-libraries.test.cjs  — Exercises 7 named cases. Examples include “two real libraries of different shapes are vendored, kept with their hashes and outlast a…
│       ├── widget-rows.cjs  — A widget's live state (its values, rows, text and the user's responses) is served from the workspace's live store, where widget.set w…
│       ├── widget-rows.test.cjs  — Exercises 1 named cases. Examples include “a widget is a row: its definition, placement, settings and state are kept and restored”.
│       ├── widgets-create.test.cjs  — Exercises 7 named cases. Examples include “a successful create reports the panel id, and the widget and its live state exist exactly…
│       ├── widgets.cjs  — Validates widget specifications and registers commands for widget types, live values and events.
│       └── widgets.test.cjs  — Exercises 12 named cases. Examples include “validateWidget accepts a full spec and rejects bad ones” and “cleanValues keeps only valu…
├── dev_docs/
│   ├── architecture-audit.md  — Audited the working tree based on `85743fc`, including local changes and untracked chapter-flow modules. The [structure plan](project…
│   ├── block-canvas-audit.md  — Audit: what the block canvas replaces and removes.
│   ├── block-canvas-contract.md  — Block canvas: the contract the host, the window and the tools agree on.
│   ├── feature-lifecycles.md  — This inventory describes what someone can do with an open book and what has to happen for it to work. A book includes its settings, c…
│   ├── issues.md  — Reviewed against the December 2026 structure migration. The original issue review used commit `85743fc`.
│   ├── plan-voice-workspace.md  — Adam voice and workspace backlog.
│   ├── project-structure-plan.md  — Implementation and verification record for the desktop application. Code is organized around the **feature that owns a change**. A de…
│   └── repository-map.md  — Annotated directory tree and file catalogue, with links between direct repository consumers.
├── docs/
│   └── media/
│       ├── maths.gif  — Recorded demonstration of rendered mathematics.
│       ├── voice.gif  — Recorded demonstration of a voice interaction.
│       └── widgets.gif  — Recorded demonstration of live widgets.
└── package.json  — Root npm commands for starting Electron, running the unit suites and building platform packages.
```

## File catalogue

Dynamic dispatch and runtime configuration may introduce consumers beyond the direct relationships listed here.


### Repository root

[AGENTS.md](../AGENTS.md) defines the shared test conventions. [CLAUDE.md](../CLAUDE.md) includes those instructions.

<a id="file-gitignore"></a>

**[.gitignore](../.gitignore)** — Patterns for local dependencies, build products and other untracked output.

- Read or invoked by Git status, add and other ignore-aware tools.

<a id="file-license"></a>

**[LICENSE](../LICENSE)** — MIT license for the repository.

- Referenced by [README.md](#file-readme-md) (links)
- Read or invoked by Redistributors reviewing license terms.

<a id="file-readme-md"></a>

**[README.md](../README.md)** — Product overview, supported workflows, installation and end-user documentation.

- Uses or references [LICENSE](#file-license) (links) · [README.md](#file-desktop-readme-md) (links) · [RELEASE.md](#file-desktop-release-md) (links) · [WINDOWS-CHECK.md](#file-desktop-windows-check-md) (links) · [app/electron/PLATFORMS.md](#file-desktop-app-electron-platforms-md) (links) · [books/LIBRORUM-FORMAT.md](#file-desktop-books-librorum-format-md) (links) · [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (links) · [guide/index.md](#file-desktop-guide-index-md) (links) · [guide/keys-and-gestures.md](#file-desktop-guide-keys-and-gestures-md) (links) · [guide/tutorial.md](#file-desktop-guide-tutorial-md) (links) · [runtime/PLATFORMS.md](#file-desktop-runtime-platforms-md) (links) · [sources/SOURCES.md](#file-desktop-sources-sources-md) (links) · [ui/DESIGN.md](#file-desktop-ui-design-md) (links) · [ui/themes/OFL-1930s.txt](#file-desktop-ui-themes-ofl-1930s-txt) (links) · [ui/themes/OFL-Caladea.txt](#file-desktop-ui-themes-ofl-caladea-txt) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/repository-map.md](#file-dev-docs-repository-map-md) (links) · [docs/media/maths.gif](#file-docs-media-maths-gif) (links) · [docs/media/voice.gif](#file-docs-media-voice-gif) (links) · [docs/media/widgets.gif](#file-docs-media-widgets-gif) (links)
- Referenced by [README.md](#file-desktop-readme-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-package-json"></a>

**[package.json](../package.json)** — Root npm commands for starting Electron, running the unit suites and building platform packages.

- Referenced by [dev/structure-baseline.cjs](#file-desktop-dev-structure-baseline-cjs) (imports) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by npm at the repository root.

### .github/workflows

<a id="file-github-workflows-build-yml"></a>

**[build.yml](../.github/workflows/build.yml)** — GitHub Actions workflow for platform builds, checks, packaging and releases.

- Referenced by [RELEASE.md](#file-desktop-release-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by GitHub Actions.

### desktop

<a id="file-desktop-readme-md"></a>

**[README.md](../desktop/README.md)** — Desktop-specific development and workspace documentation.

- Uses or references [README.md](#file-readme-md) (links) · [RELEASE.md](#file-desktop-release-md) (links) · [WINDOWS-CHECK.md](#file-desktop-windows-check-md) (links) · [books/LIBRORUM-FORMAT.md](#file-desktop-books-librorum-format-md) (links) · [guide/index.md](#file-desktop-guide-index-md) (links) · [runtime/PLATFORMS.md](#file-desktop-runtime-platforms-md) (links) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/repository-map.md](#file-dev-docs-repository-map-md) (links)
- Referenced by [README.md](#file-readme-md) (links) · [RELEASE.md](#file-desktop-release-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-release-md"></a>

**[RELEASE.md](../desktop/RELEASE.md)** — Release instructions covering platform packages, installers, checksums, signing and verification.

- Uses or references [.github/workflows/build.yml](#file-github-workflows-build-yml) (links) · [README.md](#file-desktop-readme-md) (links) · [WINDOWS-CHECK.md](#file-desktop-windows-check-md) (links) · [app/window/index.html](#file-desktop-app-window-index-html) (links) · [package.json](#file-desktop-package-json) (links) · [packaging/archive.cjs](#file-desktop-packaging-archive-cjs) (links) · [packaging/build.cjs](#file-desktop-packaging-build-cjs) (links) · [packaging/file-type.cjs](#file-desktop-packaging-file-type-cjs) (links) · [packaging/mac.cjs](#file-desktop-packaging-mac-cjs) (links) · [packaging/plist.cjs](#file-desktop-packaging-plist-cjs) (links) · [packaging/release.json](#file-desktop-packaging-release-json) (links) · [packaging/self-check.cjs](#file-desktop-packaging-self-check-cjs) (links) · [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links)
- Referenced by [README.md](#file-readme-md) (links) · [README.md](#file-desktop-readme-md) (links) · [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-windows-check-md"></a>

**[WINDOWS-CHECK.md](../desktop/WINDOWS-CHECK.md)** — Checking an Adam build on Windows.

- Referenced by [README.md](#file-readme-md) (links) · [README.md](#file-desktop-readme-md) (links) · [RELEASE.md](#file-desktop-release-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-package-lock-json"></a>

**[package-lock.json](../desktop/package-lock.json)** — Resolved versions and integrity hashes for the desktop dependency tree.

- Read or invoked by npm install and npm ci for desktop dependencies.

<a id="file-desktop-package-json"></a>

**[package.json](../desktop/package.json)** — Desktop package identity, Electron entry point, runtime dependencies and Vite development command.

- Referenced by [RELEASE.md](#file-desktop-release-md) (links) · [agents/voice/codex.cjs](#file-desktop-agents-voice-codex-cjs) (imports) · [integrations/local-api.cjs](#file-desktop-integrations-local-api-cjs) (imports) · [integrations/mcp-servers.cjs](#file-desktop-integrations-mcp-servers-cjs) (imports) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by npm and Electron in the desktop project.

<a id="file-desktop-schedules-js"></a>

**[schedules.js](../desktop/schedules.js)** — Parses cron expressions and runs scheduled callbacks.

- Referenced by [api-programs/api.cjs](#file-desktop-api-programs-api-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [sources/sources.test.js](#file-desktop-sources-sources-test-js) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-value-template-cjs"></a>

**[value-template.cjs](../desktop/value-template.cjs)** — Expands declared value references and interpolated arguments for widgets and API programs.

- Referenced by [api-programs/api.cjs](#file-desktop-api-programs-api-cjs) (imports) · [widgets/widget-actions.cjs](#file-desktop-widgets-widget-actions-cjs) (imports) · [widgets/widget-actions.test.cjs](#file-desktop-widgets-widget-actions-test-cjs) (imports)

### desktop/access

<a id="file-desktop-access-access-cjs"></a>

**[access.cjs](../desktop/access/access.cjs)** — What each kind of agent can do in Adam, in one report: its tools (available and permitted), the canvas, files, local commands, and every registered source with its state.

- Uses or references [sources/connectors/connections.cjs](#file-desktop-sources-connectors-connections-cjs) (imports)
- Referenced by [access/access.test.cjs](#file-desktop-access-access-test-cjs) (calls access.report, imports) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (calls access.report, calls permissions.read, calls permissions.set) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [shell/command-status.test.cjs](#file-desktop-shell-command-status-test-cjs) (calls permissions.set) · [test/command-status-check.cjs](#file-desktop-test-command-status-check-cjs) (calls permissions.set) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls access.report, calls permissions.set) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (calls access.report) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (calls access.report) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-access-access-test-cjs"></a>

**[access.test.cjs](../desktop/access/access.test.cjs)** — Exercises 3 named cases. Examples include “the report says per agent which tools, files, commands and sources it can use, and why a source is failing” and “failures name the operation and whether it is missing or not permitted”.

- Uses or references [access/access.cjs](#file-desktop-access-access-cjs) (calls access.report, imports) · [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [agents/voice/source-watch.cjs](#file-desktop-agents-voice-source-watch-cjs) (calls sources.unwatch, calls sources.watch, calls sources.watches, imports) · [sources/store.js](#file-desktop-sources-store-js) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-access-commands-cjs"></a>

**[commands.cjs](../desktop/access/commands.cjs)** — Registers tool descriptors and handlers, validates calls against grants and schemas, and tracks cancellation and timed-out operations.

- Uses or references [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports)
- Referenced by [access/access.test.cjs](#file-desktop-access-access-test-cjs) (imports) · [access/commands.test.cjs](#file-desktop-access-commands-test-cjs) (imports) · [agents/memory/context-links.test.cjs](#file-desktop-agents-memory-context-links-test-cjs) (imports) · [agents/voice/voice-results.test.cjs](#file-desktop-agents-voice-voice-results-test-cjs) (imports) · [app/workspace-config.test.cjs](#file-desktop-app-workspace-config-test-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/books-commands.test.cjs](#file-desktop-books-books-commands-test-cjs) (imports) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (imports) · [canvas/export/export.test.cjs](#file-desktop-canvas-export-export-test-cjs) (imports) · [integrations/mcp-servers.test.cjs](#file-desktop-integrations-mcp-servers-test-cjs) (imports) · [integrations/sharing.test.cjs](#file-desktop-integrations-sharing-test-cjs) (imports) · [runtime/cancel.test.cjs](#file-desktop-runtime-cancel-test-cjs) (imports) · [runtime/processes.test.cjs](#file-desktop-runtime-processes-test-cjs) (imports) · [runtime/windows.test.mjs](#file-desktop-runtime-windows-test-mjs) (imports) · [shell/command-status.test.cjs](#file-desktop-shell-command-status-test-cjs) (imports) · [shell/shell.test.cjs](#file-desktop-shell-shell-test-cjs) (imports) · [ui/themes.test.cjs](#file-desktop-ui-themes-test-cjs) (imports) · [widgets/widget-actions.test.cjs](#file-desktop-widgets-widget-actions-test-cjs) (imports) · [widgets/widget-libraries.test.cjs](#file-desktop-widgets-widget-libraries-test-cjs) (imports) · [widgets/widget-rows.test.cjs](#file-desktop-widgets-widget-rows-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-access-commands-test-cjs"></a>

**[commands.test.cjs](../desktop/access/commands.test.cjs)** — Verification for commands.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports)

### desktop/agents/helpers

<a id="file-desktop-agents-helpers-agents-cjs"></a>

**[agents.cjs](../desktop/agents/helpers/agents.cjs)** — Persists managed helper runs and their journal, tracks run state and delivers or cancels work.

- Uses or references [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports)
- Referenced by [agents/helpers/agents.test.cjs](#file-desktop-agents-helpers-agents-test-cjs) (imports) · [agents/helpers/session-view.test.cjs](#file-desktop-agents-helpers-session-view-test-cjs) (imports) · [agents/triggers/triggers.test.cjs](#file-desktop-agents-triggers-triggers-test-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [integrations/local-api.cjs](#file-desktop-integrations-local-api-cjs) (imports) · [integrations/sharing.test.cjs](#file-desktop-integrations-sharing-test-cjs) (imports) · [sources/sources.test.js](#file-desktop-sources-sources-test-js) (imports) · [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-agents-helpers-agents-test-cjs"></a>

**[agents.test.cjs](../desktop/agents/helpers/agents.test.cjs)** — Exercises 9 named cases. Examples include “scoped AHP snapshot, pending approval, reconnect and cancellation of a turn, a handoff and its helpers” and “a dispatch runs to completion in the host: evidence, provider, tool calls through the broker, streamed answer”.

- Uses or references [agents/helpers/agents.cjs](#file-desktop-agents-helpers-agents-cjs) (imports) · [agents/voice/call-session.cjs](#file-desktop-agents-voice-call-session-cjs) (imports) · [integrations/local-api.cjs](#file-desktop-integrations-local-api-cjs) (imports) · [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports)
- Referenced by [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links)

<a id="file-desktop-agents-helpers-assignments-cjs"></a>

**[assignments.cjs](../desktop/agents/helpers/assignments.cjs)** — Registers the public helper assignment tools and attaches their caller context.

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (calls agent.status) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (calls agent.status) · [test/command-status-check.cjs](#file-desktop-test-command-status-check-cjs) (calls agent.dispatch) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls agent.dispatch) · [test/voice-session-check.cjs](#file-desktop-test-voice-session-check-cjs) (calls agent.status)

<a id="file-desktop-agents-helpers-call-assignments-cjs"></a>

**[call-assignments.cjs](../desktop/agents/helpers/call-assignments.cjs)** — Routes voice-started helper assignments and cancellations through the workspace.

- Uses or references [agents/providers/provider-sessions.cjs](#file-desktop-agents-providers-provider-sessions-cjs) (imports) · [sources/session-events.js](#file-desktop-sources-session-events-js) (imports)
- Referenced by [agents/helpers/helper-sessions.test.cjs](#file-desktop-agents-helpers-helper-sessions-test-cjs) (calls sessions.dispatch, calls voice.dispatch) · [agents/providers/provider-sessions.test.cjs](#file-desktop-agents-providers-provider-sessions-test-cjs) (calls sessions.list, calls sessions.dispatch, calls voice.dispatch) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [shell/command-status.test.cjs](#file-desktop-shell-command-status-test-cjs) (calls voice.cancel, calls voice.dispatch, calls voice.dispatches) · [test/command-status-check.cjs](#file-desktop-test-command-status-check-cjs) (calls voice.dispatch, calls voice.dispatches)

<a id="file-desktop-agents-helpers-coordinate-cjs"></a>

**[coordinate.cjs](../desktop/agents/helpers/coordinate.cjs)** — Dispatches an assignment to managed agents, waits for its result and propagates cancellation.

- Referenced by [agents/helpers/coordinate.test.cjs](#file-desktop-agents-helpers-coordinate-test-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-helpers-coordinate-test-cjs"></a>

**[coordinate.test.cjs](../desktop/agents/helpers/coordinate.test.cjs)** — Exercises 4 named cases. Examples include “pre-aborted coordination admits no run” and “an abort racing the worker registration acknowledgement requests recursive cancel and avoids a panel”.

- Uses or references [agents/helpers/coordinate.cjs](#file-desktop-agents-helpers-coordinate-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-helpers-diagnosis-cjs"></a>

**[diagnosis.cjs](../desktop/agents/helpers/diagnosis.cjs)** — Builds helper diagnostics from the run record, tool calls and failure details.

- Referenced by [app/window/activity.mjs](#file-desktop-app-window-activity-mjs) (calls agent.logs) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [test/command-status-check.cjs](#file-desktop-test-command-status-check-cjs) (calls agent.logs) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls agent.diagnose, calls agent.logs, calls agent.show)

<a id="file-desktop-agents-helpers-helper-sessions-test-cjs"></a>

**[helper-sessions.test.cjs](../desktop/agents/helpers/helper-sessions.test.cjs)** — Exercises 1 named cases. Examples include “voice follow-ups continue their task's Codex thread; new work and protected books do not keep one”.

- Uses or references [agents/helpers/call-assignments.cjs](#file-desktop-agents-helpers-call-assignments-cjs) (calls sessions.dispatch, calls voice.dispatch) · [agents/providers/provider-sessions.cjs](#file-desktop-agents-providers-provider-sessions-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/book-session.cjs](#file-desktop-books-book-session-cjs) (imports) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [books/library.cjs](#file-desktop-books-library-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-helpers-orchestrator-cjs"></a>

**[orchestrator.cjs](../desktop/agents/helpers/orchestrator.cjs)** — The call's helper inbox and worker receipts belong to the book. A coordinator batch has a fixed end until its decision succeeds, including when more speech arrives during a retry.

- Referenced by [agents/helpers/orchestrator.test.cjs](#file-desktop-agents-helpers-orchestrator-test-cjs) (imports) · [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (imports) · [agents/voice/voice-backend.test.cjs](#file-desktop-agents-voice-voice-backend-test-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports)

<a id="file-desktop-agents-helpers-orchestrator-test-cjs"></a>

**[orchestrator.test.cjs](../desktop/agents/helpers/orchestrator.test.cjs)** — Verification for orchestrator.

- Uses or references [agents/helpers/orchestrator.cjs](#file-desktop-agents-helpers-orchestrator-cjs) (imports)

<a id="file-desktop-agents-helpers-rehearsal-cjs"></a>

**[rehearsal.cjs](../desktop/agents/helpers/rehearsal.cjs)** — Emit a synthetic session over the real journal for field checks.

- Referenced by [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (calls dev.rehearse) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/editing/canvas-updated.test.cjs](#file-desktop-canvas-editing-canvas-updated-test-cjs) (calls dev.rehearse)

<a id="file-desktop-agents-helpers-results-cjs"></a>

**[results.cjs](../desktop/agents/helpers/results.cjs)** — Retains large tool results and registers operations to read them back in parts.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports)
- Referenced by [agents/helpers/results.test.cjs](#file-desktop-agents-helpers-results-test-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls result.read, calls result.search) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-helpers-results-test-cjs"></a>

**[results.test.cjs](../desktop/agents/helpers/results.test.cjs)** — Exercises 1 named cases. Examples include “a large result is kept whole in a file that can be searched and read in ranges”.

- Uses or references [agents/helpers/results.cjs](#file-desktop-agents-helpers-results-cjs) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-helpers-session-notes-cjs"></a>

**[session-notes.cjs](../desktop/agents/helpers/session-notes.cjs)** — What the journal says reaches the voice call without the assistant's asking, as developer notes, for two things it could not otherwise know while it talks:

- Referenced by [agents/helpers/session-notes.test.cjs](#file-desktop-agents-helpers-session-notes-test-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports)

<a id="file-desktop-agents-helpers-session-notes-test-cjs"></a>

**[session-notes.test.cjs](../desktop/agents/helpers/session-notes.test.cjs)** — Exercises 3 named cases. Examples include “what a helper puts on the page is told to the call once, with ids to point at” and “a dispatched helper's tool waiting for approval is told, then its answer; its end is not (ADAM_RESULT says that)”.

- Uses or references [agents/helpers/session-notes.cjs](#file-desktop-agents-helpers-session-notes-cjs) (imports)

<a id="file-desktop-agents-helpers-session-view-cjs"></a>

**[session-view.cjs](../desktop/agents/helpers/session-view.cjs)** — Live visibility of agent sessions for whoever orchestrates them: the session tree (who asked, parent and children), what each is doing now, and a way to follow one as it happens.

- Uses or references [sources/session-events.js](#file-desktop-sources-session-events-js) (imports)
- Referenced by [agents/helpers/session-view.test.cjs](#file-desktop-agents-helpers-session-view-test-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [integrations/sharing.test.cjs](#file-desktop-integrations-sharing-test-cjs) (imports) · [shell/command-status.test.cjs](#file-desktop-shell-command-status-test-cjs) (calls agent.sessions) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls agent.sessions) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (calls agent.follow, calls agent.sessions) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-agents-helpers-session-view-test-cjs"></a>

**[session-view.test.cjs](../desktop/agents/helpers/session-view.test.cjs)** — Exercises 2 named cases. Examples include “AHP: an orchestrator sees the session tree, tool calls, streamed output and completion live, in order, and the same again on replay” and “AHP cancellation is seen by followers as it happens”.

- Uses or references [agents/helpers/agents.cjs](#file-desktop-agents-helpers-agents-cjs) (imports) · [agents/helpers/session-view.cjs](#file-desktop-agents-helpers-session-view-cjs) (imports) · [integrations/local-api.cjs](#file-desktop-integrations-local-api-cjs) (imports)

### desktop/agents/memory

<a id="file-desktop-agents-memory-context-links-cjs"></a>

**[context-links.cjs](../desktop/agents/memory/context-links.cjs)** — Files and folders linked into the voice conversation's context.

- Uses or references [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports)
- Referenced by [agents/memory/context-links.mjs](#file-desktop-agents-memory-context-links-mjs) (calls context.list, calls context.pick, calls context.remove) · [agents/memory/context-links.test.cjs](#file-desktop-agents-memory-context-links-test-cjs) (calls context.add, calls context.list, calls context.pick, calls context.remove, imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [test/context-check.cjs](#file-desktop-test-context-check-cjs) (calls context.add, calls context.list, calls context.remove) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (calls context.add, calls context.list) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-agents-memory-context-links-mjs"></a>

**[context-links.mjs](../desktop/agents/memory/context-links.mjs)** — Menu entries for the files and folders linked to the voice conversation's context: adding them through the host's picker, and seeing and removing them from the voice card's menu.

- Uses or references [agents/memory/context-links.cjs](#file-desktop-agents-memory-context-links-cjs) (calls context.list, calls context.pick, calls context.remove) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports)
- Referenced by [agents/memory/context-links.test.mjs](#file-desktop-agents-memory-context-links-test-mjs) (imports) · [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-agents-memory-context-links-test-cjs"></a>

**[context-links.test.cjs](../desktop/agents/memory/context-links.test.cjs)** — Exercises 4 named cases. Examples include “links are references with kind, size or entries, and outlast a restart” and “a moved or deleted target is kept and marked missing, never an error”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [agents/memory/context-links.cjs](#file-desktop-agents-memory-context-links-cjs) (calls context.add, calls context.list, calls context.pick, calls context.remove, imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-memory-context-links-test-mjs"></a>

**[context-links.test.mjs](../desktop/agents/memory/context-links.test.mjs)** — Exercises 1 named cases. Examples include “a link is named by its path in the workspace, or the last part of its path”.

- Uses or references [agents/memory/context-links.mjs](#file-desktop-agents-memory-context-links-mjs) (imports)

<a id="file-desktop-agents-memory-voice-memory-cjs"></a>

**[voice-memory.cjs](../desktop/agents/memory/voice-memory.cjs)** — What the voice assistant remembers in a workspace, kept in the workspace's own database so it outlasts a call and a restart.

- Referenced by [agents/memory/voice-memory.test.cjs](#file-desktop-agents-memory-voice-memory-test-cjs) (imports) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (calls memory.clear, calls memory.forget, calls memory.summary) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (calls memory.recall, calls memory.remember) · [dev/measure-startup-cache.cjs](#file-desktop-dev-measure-startup-cache-cjs) (imports) · [docs/helper-branching.md](#file-desktop-docs-helper-branching-md) (links) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls memory.remember) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (calls memory.recall, calls memory.remember) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-agents-memory-voice-memory-test-cjs"></a>

**[voice-memory.test.cjs](../desktop/agents/memory/voice-memory.test.cjs)** — Exercises 6 named cases. Examples include “conversation and notes outlast a restart and brief the helper at the next call” and “notes can be replaced, forgotten and searched; the user can clear it all”.

- Uses or references [agents/memory/voice-memory.cjs](#file-desktop-agents-memory-voice-memory-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

### desktop/agents/providers

<a id="file-desktop-agents-providers-cache-metrics-cjs"></a>

**[cache-metrics.cjs](../desktop/agents/providers/cache-metrics.cjs)** — Prompt-cache measurements for every model route, kept with the book as a bounded ring of samples in one keyed document.

- Referenced by [agents/providers/cache-metrics.test.cjs](#file-desktop-agents-providers-cache-metrics-test-cjs) (imports) · [agents/providers/models.mjs](#file-desktop-agents-providers-models-mjs) (calls cache.metrics) · [agents/voice/voice-startup.test.cjs](#file-desktop-agents-voice-voice-startup-test-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [dev/measure-prompt-cache.cjs](#file-desktop-dev-measure-prompt-cache-cjs) (imports) · [dev/measure-startup-cache.cjs](#file-desktop-dev-measure-startup-cache-cjs) (imports) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls cache.metrics) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-providers-cache-metrics-test-cjs"></a>

**[cache-metrics.test.cjs](../desktop/agents/providers/cache-metrics.test.cjs)** — Exercises 8 named cases. Examples include “samples keep counts only, in a bounded ring kept in the document store” and “summary: missing counters are counted apart from zero hits, short requests apart from misses”.

- Uses or references [agents/providers/cache-metrics.cjs](#file-desktop-agents-providers-cache-metrics-cjs) (imports) · [agents/providers/endpoint-cache.cjs](#file-desktop-agents-providers-endpoint-cache-cjs) (imports) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (imports) · [test/fake-cache-endpoint.cjs](#file-desktop-test-fake-cache-endpoint-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-providers-endpoint-cache-cjs"></a>

**[endpoint-cache.cjs](../desktop/agents/providers/endpoint-cache.cjs)** — What each OpenAI-compatible endpoint offers for provider-side prompt caching, in one place: the tool loop asks this module, never the endpoint's name.

- Referenced by [agents/providers/cache-metrics.test.cjs](#file-desktop-agents-providers-cache-metrics-test-cjs) (imports) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (imports) · [dev/measure-prompt-cache.cjs](#file-desktop-dev-measure-prompt-cache-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-providers-models-cjs"></a>

**[models.cjs](../desktop/agents/providers/models.cjs)** — Model providers and routing.

- Uses or references [agents/providers/endpoint-cache.cjs](#file-desktop-agents-providers-endpoint-cache-cjs) (imports) · [agents/providers/provider-sessions.cjs](#file-desktop-agents-providers-provider-sessions-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports)
- Referenced by [agents/providers/cache-metrics.test.cjs](#file-desktop-agents-providers-cache-metrics-test-cjs) (imports) · [agents/providers/models.mjs](#file-desktop-agents-providers-models-mjs) (calls models.login, calls models.read, calls models.save, calls models.status, calls models.test) · [agents/providers/models.test.cjs](#file-desktop-agents-providers-models-test-cjs) (imports) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (calls models.list) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [dev/measure-prompt-cache.cjs](#file-desktop-dev-measure-prompt-cache-cjs) (imports) · [docs/helper-branching.md](#file-desktop-docs-helper-branching-md) (links) · [test/codex-embedded-check.cjs](#file-desktop-test-codex-embedded-check-cjs) (calls models.read, calls models.save) · [test/codex-route-thinking.cjs](#file-desktop-test-codex-route-thinking-cjs) (calls models.save, calls models.thinking) · [test/command-status-check.cjs](#file-desktop-test-command-status-check-cjs) (calls models.read, calls models.save) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls models.read, calls models.save) · [test/voice-session-check.cjs](#file-desktop-test-voice-session-check-cjs) (calls models.read, calls models.save) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-agents-providers-models-mjs"></a>

**[models.mjs](../desktop/agents/providers/models.mjs)** — The Models settings pane: which provider and model each role runs on, and for every provider what it needs before it can answer (sign-in, CLI, key), with a live status, a model list and a test.

- Uses or references [agents/providers/cache-metrics.cjs](#file-desktop-agents-providers-cache-metrics-cjs) (calls cache.metrics) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (calls models.login, calls models.read, calls models.save, calls models.status, calls models.test) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports)
- Referenced by [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-agents-providers-models-test-cjs"></a>

**[models.test.cjs](../desktop/agents/providers/models.test.cjs)** — Exercises 11 named cases. Examples include “settings validate, persist privately, and never expose the key” and “a fresh book routes helpers to Codex; a saved route is read back as it was”.

- Uses or references [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports)
- Referenced by [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-providers-provider-sessions-cjs"></a>

**[provider-sessions.cjs](../desktop/agents/providers/provider-sessions.cjs)** — The provider sessions a book created, and removing them where the providers keep them.

- Uses or references [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports)
- Referenced by [agents/helpers/call-assignments.cjs](#file-desktop-agents-helpers-call-assignments-cjs) (imports) · [agents/helpers/helper-sessions.test.cjs](#file-desktop-agents-helpers-helper-sessions-test-cjs) (imports) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (imports) · [agents/providers/provider-sessions.test.cjs](#file-desktop-agents-providers-provider-sessions-test-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-providers-provider-sessions-test-cjs"></a>

**[provider-sessions.test.cjs](../desktop/agents/providers/provider-sessions.test.cjs)** — Exercises 5 named cases. Examples include “collect and clear: the sessions a book names are its runs' and its voice helper's, and clearing forgets them all” and “purge: only the sessions the book named are deleted, a failure is named, an id the provider no longer has counts as gone”.

- Uses or references [agents/helpers/call-assignments.cjs](#file-desktop-agents-helpers-call-assignments-cjs) (calls sessions.list, calls sessions.dispatch, calls voice.dispatch) · [agents/providers/provider-sessions.cjs](#file-desktop-agents-providers-provider-sessions-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/book-session.cjs](#file-desktop-books-book-session-cjs) (imports) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [books/library.cjs](#file-desktop-books-library-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-providers-providers-cjs"></a>

**[providers.cjs](../desktop/agents/providers/providers.cjs)** — Invokes the GitHub CLI to read workflow runs and normalize their statuses for a workspace source.

- Uses or references [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports)
- Referenced by [sources/connectors/connections.cjs](#file-desktop-sources-connectors-connections-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

### desktop/agents/triggers

<a id="file-desktop-agents-triggers-triggers-cjs"></a>

**[triggers.cjs](../desktop/agents/triggers/triggers.cjs)** — Watches approved connections and starts agent turns when matching source events arrive.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports)
- Referenced by [agents/triggers/triggers.test.cjs](#file-desktop-agents-triggers-triggers-test-cjs) (imports) · [agents/triggers/wake-listener.test.cjs](#file-desktop-agents-triggers-wake-listener-test-cjs) (imports) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (calls trigger.enable, calls trigger.list, calls trigger.remove, calls trigger.save) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-agents-triggers-triggers-test-cjs"></a>

**[triggers.test.cjs](../desktop/agents/triggers/triggers.test.cjs)** — Exercises 3 named cases. Examples include “a trigger is off until the user enables it, watches only approved connectors, and wakes the assistant with source, time and context” and “with a turn running the signal is delivered to it; what it never read gets its own turn”.

- Uses or references [agents/helpers/agents.cjs](#file-desktop-agents-helpers-agents-cjs) (imports) · [agents/triggers/triggers.cjs](#file-desktop-agents-triggers-triggers-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [sources/store.js](#file-desktop-sources-store-js) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-agents-triggers-wake-listener-cjs"></a>

**[wake-listener.cjs](../desktop/agents/triggers/wake-listener.cjs)** — Watches source signals flagged for wake-up and delivers them to the agent wake handler.

- Referenced by [agents/triggers/wake-listener.test.cjs](#file-desktop-agents-triggers-wake-listener-test-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-triggers-wake-listener-test-cjs"></a>

**[wake-listener.test.cjs](../desktop/agents/triggers/wake-listener.test.cjs)** — Exercises 3 named cases. Examples include “a flagged signal wakes the orchestrator through its listener; an unflagged one, or one it does not listen for, wakes nobody” and “a burst about one session is one waking, and a call in progress is not woken for sessions”.

- Uses or references [agents/triggers/triggers.cjs](#file-desktop-agents-triggers-triggers-cjs) (imports) · [agents/triggers/wake-listener.cjs](#file-desktop-agents-triggers-wake-listener-cjs) (imports) · [sources/store.js](#file-desktop-sources-store-js) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

### desktop/agents/voice

<a id="file-desktop-agents-voice-attention-mjs"></a>

**[attention.mjs](../desktop/agents/voice/attention.mjs)** — Attention: where on the page something is happening, said by whatever knows and heard by whatever wants to look.

- Referenced by [agents/voice/attention.test.mjs](#file-desktop-agents-voice-attention-test-mjs) (imports) · [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports) · [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-attention-test-mjs"></a>

**[attention.test.mjs](../desktop/agents/voice/attention.test.mjs)** — Exercises 5 named cases. Examples include “what is attended reaches every listener until it stops listening” and “the same kind at the same element again within the quiet time is one thing”.

- Uses or references [agents/voice/attention.mjs](#file-desktop-agents-voice-attention-mjs) (imports)

<a id="file-desktop-agents-voice-call-session-cjs"></a>

**[call-session.cjs](../desktop/agents/voice/call-session.cjs)** — A call as an AHP session, and the two that share it.

- Referenced by [agents/helpers/agents.test.cjs](#file-desktop-agents-helpers-agents-test-cjs) (imports) · [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (imports) · [agents/voice/voice-backend.test.cjs](#file-desktop-agents-voice-voice-backend-test-cjs) (imports) · [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-call-signals-cjs"></a>

**[call-signals.cjs](../desktop/agents/voice/call-signals.cjs)** — Connects voice call signals to their scoped listeners and call notes.

- Referenced by [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (calls voice.status) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/editing/canvas-updated.test.cjs](#file-desktop-canvas-editing-canvas-updated-test-cjs) (calls voice.status)

<a id="file-desktop-agents-voice-codex-backend-cjs"></a>

**[codex-backend.cjs](../desktop/agents/voice/codex-backend.cjs)** — Runs voice through a signed-in Codex session and handles realtime events, helper interaction and usage.

- Uses or references [agents/helpers/orchestrator.cjs](#file-desktop-agents-helpers-orchestrator-cjs) (imports) · [agents/voice/call-session.cjs](#file-desktop-agents-voice-call-session-cjs) (imports) · [agents/voice/codex-embedded.cjs](#file-desktop-agents-voice-codex-embedded-cjs) (imports) · [agents/voice/codex.cjs](#file-desktop-agents-voice-codex-cjs) (imports) · [agents/voice/handoff.cjs](#file-desktop-agents-voice-handoff-cjs) (imports) · [agents/voice/settings.cjs](#file-desktop-agents-voice-settings-cjs) (imports) · [agents/voice/startup.cjs](#file-desktop-agents-voice-startup-cjs) (imports) · [agents/voice/turn-tools.cjs](#file-desktop-agents-voice-turn-tools-cjs) (imports)
- Referenced by [agents/voice/codex-backend.test.cjs](#file-desktop-agents-voice-codex-backend-test-cjs) (imports) · [agents/voice/codex-embedded.test.cjs](#file-desktop-agents-voice-codex-embedded-test-cjs) (imports) · [agents/voice/voice-backend.test.cjs](#file-desktop-agents-voice-voice-backend-test-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [dev/measure-startup-cache.cjs](#file-desktop-dev-measure-startup-cache-cjs) (imports) · [docs/helper-branching.md](#file-desktop-docs-helper-branching-md) (links) · [native/adam-realtime/dev/live-backend.cjs](#file-desktop-native-adam-realtime-dev-live-backend-cjs) (resolves) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-agents-voice-codex-backend-test-cjs"></a>

**[codex-backend.test.cjs](../desktop/agents/voice/codex-backend.test.cjs)** — Exercises 5 named cases. Examples include “the account app-server is started again on the next use after it disconnects, and the old one is closed” and “an account app-server that fails to initialize is closed and replaced on the next use”.

- Uses or references [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-codex-embedded-cjs"></a>

**[codex-embedded.cjs](../desktop/agents/voice/codex-embedded.cjs)** — The Codex call without the Codex program: the same sign-in and the same realtime call, made by Adam's own module (native/adam-realtime, Codex's own crates behind N-API) instead of a spawned `codex app-server`. See docs/plan-embed-codex-realtime.md.

- Uses or references [agents/voice/codex.cjs](#file-desktop-agents-voice-codex-cjs) (imports)
- Referenced by [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (imports) · [agents/voice/codex-embedded.test.cjs](#file-desktop-agents-voice-codex-embedded-test-cjs) (imports)

<a id="file-desktop-agents-voice-codex-embedded-test-cjs"></a>

**[codex-embedded.test.cjs](../desktop/agents/voice/codex-embedded.test.cjs)** — The Codex call made by Adam's own module: it answers the voice backend as the app-server client does, and a call made with it has the Models route think. The module itself is stood in for here; real calls with it are in docs/plan-embed-codex-realtime.md (steps 2 and 3).

- Uses or references [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (imports) · [agents/voice/codex-embedded.cjs](#file-desktop-agents-voice-codex-embedded-cjs) (imports)

<a id="file-desktop-agents-voice-codex-cjs"></a>

**[codex.cjs](../desktop/agents/voice/codex.cjs)** — The app-server is a process tree under the process law (host/processes.cjs): close() ends it with everything it started (the commands of its threads), and the kernel ends it if Adam dies.

- Uses or references [package.json](#file-desktop-package-json) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports)
- Referenced by [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (imports) · [agents/voice/codex-embedded.cjs](#file-desktop-agents-voice-codex-embedded-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [dev/measure-startup-cache.cjs](#file-desktop-dev-measure-startup-cache-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-handoff-cjs"></a>

**[handoff.cjs](../desktop/agents/voice/handoff.cjs)** — Tracks handoffs from a voice turn to a helper and the results returned to that turn.

- Uses or references [agents/voice/turn-tools.cjs](#file-desktop-agents-voice-turn-tools-cjs) (imports)
- Referenced by [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-media-mjs"></a>

**[media.mjs](../desktop/agents/voice/media.mjs)** — Implements browser audio capture, realtime and pipeline calls, turn detection and timing measurements.

- Referenced by [agents/voice/media.test.mjs](#file-desktop-agents-voice-media-test-mjs) (imports) · [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports) · [dev/measure-startup-cache.cjs](#file-desktop-dev-measure-startup-cache-cjs) (resolves) · [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-media-test-mjs"></a>

**[media.test.mjs](../desktop/agents/voice/media.test.mjs)** — Exercises 2 named cases. Examples include “a turn starts on speech that lasts and ends on a pause, not on a click or a breath between words” and “while the assistant speaks it takes more to start a turn, and a turn with no pause still ends”.

- Uses or references [agents/voice/media.mjs](#file-desktop-agents-voice-media-mjs) (imports)

<a id="file-desktop-agents-voice-pipeline-backend-cjs"></a>

**[pipeline-backend.cjs](../desktop/agents/voice/pipeline-backend.cjs)** — A call with no realtime session at all: hearing, thinking and speaking are three separate services, and the loop between them is Adam's (the session contract is in session.cjs).

- Uses or references [agents/voice/settings.cjs](#file-desktop-agents-voice-settings-cjs) (imports) · [agents/voice/startup.cjs](#file-desktop-agents-voice-startup-cjs) (imports)
- Referenced by [agents/voice/voice-session.test.cjs](#file-desktop-agents-voice-voice-session-test-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-agents-voice-pointing-mjs"></a>

**[pointing.mjs](../desktop/agents/voice/pointing.mjs)** — Pointing: what the voice assistant (or a helper) is pointing out on the page, kept marked for as long as it is being talked about.

- Referenced by [agents/voice/pointing.test.mjs](#file-desktop-agents-voice-pointing-test-mjs) (imports) · [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports) · [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-pointing-test-mjs"></a>

**[pointing.test.mjs](../desktop/agents/voice/pointing.test.mjs)** — Exercises 5 named cases. Examples include “pointed at with nothing said, a thing is held for a while and then let go” and “it is held while the voice speaks about it and a moment after, through the gaps between words”.

- Uses or references [agents/voice/pointing.mjs](#file-desktop-agents-voice-pointing-mjs) (imports)

<a id="file-desktop-agents-voice-scope-mjs"></a>

**[scope.mjs](../desktop/agents/voice/scope.mjs)** — Draws and animates the voice widget’s audio line and listening eye.

- Uses or references [agents/voice/voice-eye.mjs](#file-desktop-agents-voice-voice-eye-mjs) (imports)
- Referenced by [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports)

<a id="file-desktop-agents-voice-session-cjs"></a>

**[session.cjs](../desktop/agents/voice/session.cjs)** — Selects the active voice backend and forwards IPC calls to the selected adapter.

- Referenced by [agents/voice/voice-session.test.cjs](#file-desktop-agents-voice-voice-session-test-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-settings-cjs"></a>

**[settings.cjs](../desktop/agents/voice/settings.cjs)** — Defines voice-mode defaults, validates preferences and selects session, thread and recent-history options.

- Uses or references [agents/voice/xai-settings.cjs](#file-desktop-agents-voice-xai-settings-cjs) (imports)
- Referenced by [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (imports) · [agents/voice/pipeline-backend.cjs](#file-desktop-agents-voice-pipeline-backend-cjs) (imports) · [agents/voice/voice-session.test.cjs](#file-desktop-agents-voice-voice-session-test-cjs) (imports)

<a id="file-desktop-agents-voice-source-watch-cjs"></a>

**[source-watch.cjs](../desktop/agents/voice/source-watch.cjs)** — Subscriptions for the voice helper: it watches a source and Adam hands it what changed as ADAM_SIGNAL developer notes during a call.

- Referenced by [access/access.test.cjs](#file-desktop-access-access-test-cjs) (calls sources.unwatch, calls sources.watch, calls sources.watches, imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-startup-cjs"></a>

**[startup.cjs](../desktop/agents/voice/startup.cjs)** — How a call's helper thread starts, laid out so the provider can reuse its prompt.

- Referenced by [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (imports) · [agents/voice/pipeline-backend.cjs](#file-desktop-agents-voice-pipeline-backend-cjs) (imports) · [agents/voice/voice-startup.test.cjs](#file-desktop-agents-voice-voice-startup-test-cjs) (imports) · [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-agents-voice-turn-tools-cjs"></a>

**[turn-tools.cjs](../desktop/agents/voice/turn-tools.cjs)** — Tracks observed turns and delegation timing and defines tools associated with voice turns.

- Referenced by [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (imports) · [agents/voice/handoff.cjs](#file-desktop-agents-voice-handoff-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-agents-voice-voice-backend-test-cjs"></a>

**[voice-backend.test.cjs](../desktop/agents/voice/voice-backend.test.cjs)** — Exercises 16 named cases. Examples include “the helper gets the role instructions and its reply to a handoff is spoken by the voice” and “with the thinking route on another provider the helper follows the call: each thing said is a turn of it, and only what it hands over is spoken”.

- Uses or references [agents/helpers/orchestrator.cjs](#file-desktop-agents-helpers-orchestrator-cjs) (imports) · [agents/voice/call-session.cjs](#file-desktop-agents-voice-call-session-cjs) (imports) · [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (imports)
- Referenced by [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-voice-eye-mjs"></a>

**[voice-eye.mjs](../desktop/agents/voice/voice-eye.mjs)** — The listening eye: what the voice widget's line does between the assistant's words.

- Referenced by [agents/voice/scope.mjs](#file-desktop-agents-voice-scope-mjs) (imports) · [agents/voice/voice-eye.test.mjs](#file-desktop-agents-voice-voice-eye-test-mjs) (imports) · [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-voice-eye-test-mjs"></a>

**[voice-eye.test.mjs](../desktop/agents/voice/voice-eye.test.mjs)** — Exercises 13 named cases. Examples include “no call: the line lies flat with its dot, and stays still” and “speaking, settling to the flat line, then the lids part into the eye”.

- Uses or references [agents/voice/voice-eye.mjs](#file-desktop-agents-voice-voice-eye-mjs) (imports)

<a id="file-desktop-agents-voice-voice-levels-test-mjs"></a>

**[voice-levels.test.mjs](../desktop/agents/voice/voice-levels.test.mjs)** — Exercises 1 named cases. Examples include “replies, errors and prompts are essential; progress is status; the rest is debug”.

- Uses or references [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports)

<a id="file-desktop-agents-voice-voice-log-mjs"></a>

**[voice-log.mjs](../desktop/agents/voice/voice-log.mjs)** — The voice widget's log: the shape it hangs in under the circle, and whether it follows new lines.

- Referenced by [agents/voice/voice-log.test.mjs](#file-desktop-agents-voice-voice-log-test-mjs) (imports) · [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports) · [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports)

<a id="file-desktop-agents-voice-voice-log-test-mjs"></a>

**[voice-log.test.mjs](../desktop/agents/voice/voice-log.test.mjs)** — Exercises 2 named cases. Examples include “the widget is sized by the window and the log hangs below the circle” and “the log follows new lines until the reader scrolls back”.

- Uses or references [agents/voice/voice-log.mjs](#file-desktop-agents-voice-voice-log-mjs) (imports)

<a id="file-desktop-agents-voice-voice-results-cjs"></a>

**[voice-results.cjs](../desktop/agents/voice/voice-results.cjs)** — Results of work the voice assistant dispatched.

- Referenced by [agents/voice/voice-results.test.cjs](#file-desktop-agents-voice-voice-results-test-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-voice-results-test-cjs"></a>

**[voice-results.test.cjs](../desktop/agents/voice/voice-results.test.cjs)** — Exercises 3 named cases. Examples include “every dispatch ends in one report: spoken, noted, or kept for the next call” and “a command that takes too long is cancelled, answered by name, and its real outcome can be checked”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [agents/voice/voice-results.cjs](#file-desktop-agents-voice-voice-results-cjs) (imports)

<a id="file-desktop-agents-voice-voice-session-test-cjs"></a>

**[voice-session.test.cjs](../desktop/agents/voice/voice-session.test.cjs)** — Exercises 9 named cases. Examples include “Adam opens the session itself: the offer goes to the endpoint with the session it wrote, and the key stays in the host” and “the speaking model calls the workspace tools itself: each call is answered once, with the result or the reason”.

- Uses or references [agents/voice/pipeline-backend.cjs](#file-desktop-agents-voice-pipeline-backend-cjs) (imports) · [agents/voice/session.cjs](#file-desktop-agents-voice-session-cjs) (imports) · [agents/voice/settings.cjs](#file-desktop-agents-voice-settings-cjs) (imports)
- Referenced by [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-voice-startup-test-cjs"></a>

**[voice-startup.test.cjs](../desktop/agents/voice/voice-startup.test.cjs)** — Exercises 3 named cases. Examples include “the stable prefix depends on settings and tools only, in a fixed order” and “a start continues the helper thread only when it continues the same task”.

- Uses or references [agents/providers/cache-metrics.cjs](#file-desktop-agents-providers-cache-metrics-cjs) (imports) · [agents/voice/startup.cjs](#file-desktop-agents-voice-startup-cjs) (imports)
- Referenced by [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-voice-state-mjs"></a>

**[voice-state.mjs](../desktop/agents/voice/voice-state.mjs)** — Tracks call, input, output and helper-work state and derives the status shown by the voice widget.

- Referenced by [agents/voice/voice-state.test.mjs](#file-desktop-agents-voice-voice-state-test-mjs) (imports) · [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports) · [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-voice-state-test-mjs"></a>

**[voice-state.test.mjs](../desktop/agents/voice/voice-state.test.mjs)** — Exercises 11 named cases. Examples include “no call: nothing is heard, and a call that ends forgets everything” and “once the service reports speech, sound alone is only sound: a cough is let go”.

- Uses or references [agents/voice/voice-state.mjs](#file-desktop-agents-voice-voice-state-mjs) (imports)

<a id="file-desktop-agents-voice-voice-tools-cjs"></a>

**[voice-tools.cjs](../desktop/agents/voice/voice-tools.cjs)** — Maps voice-facing tool names to workspace operations and defines the tools exposed to voice sessions.

- Referenced by [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (imports) · [dev/structure-baseline.cjs](#file-desktop-dev-structure-baseline-cjs) (imports) · [ui/themes.test.cjs](#file-desktop-ui-themes-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-agents-voice-voice-mjs"></a>

**[voice.mjs](../desktop/agents/voice/voice.mjs)** — Renders the voice control and activity log, starts and stops calls, and reflects host and media events in the UI.

- Uses or references [agents/voice/attention.mjs](#file-desktop-agents-voice-attention-mjs) (imports) · [agents/voice/call-signals.cjs](#file-desktop-agents-voice-call-signals-cjs) (calls voice.status) · [agents/voice/media.mjs](#file-desktop-agents-voice-media-mjs) (imports) · [agents/voice/pointing.mjs](#file-desktop-agents-voice-pointing-mjs) (imports) · [agents/voice/scope.mjs](#file-desktop-agents-voice-scope-mjs) (imports) · [agents/voice/voice-eye.mjs](#file-desktop-agents-voice-voice-eye-mjs) (imports) · [agents/voice/voice-log.mjs](#file-desktop-agents-voice-voice-log-mjs) (imports) · [agents/voice/voice-state.mjs](#file-desktop-agents-voice-voice-state-mjs) (imports) · [ui/keys.mjs](#file-desktop-ui-keys-mjs) (imports) · [ui/scrollbar.mjs](#file-desktop-ui-scrollbar-mjs) (imports) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports) · [agents/voice/xai-call.mjs](#file-desktop-agents-voice-xai-call-mjs) (imports)
- Referenced by [agents/voice/voice-levels.test.mjs](#file-desktop-agents-voice-voice-levels-test-mjs) (imports) · [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-agents-voice-xai-call-mjs"></a>

**[xai-call.mjs](../desktop/agents/voice/xai-call.mjs)** — A call whose audio travels through the host as PCM (`StreamCall`), with the same surface as the calls in `media.mjs` and no peer connection: the microphone's samples go to the host as 16-bit PCM chunks and the service's chunks are played one after the other without a gap.

- Referenced by [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports) · [agents/voice/xai-call.test.mjs](#file-desktop-agents-voice-xai-call-test-mjs) (imports)

<a id="file-desktop-agents-voice-xai-call-test-mjs"></a>

**[xai-call.test.mjs](../desktop/agents/voice/xai-call.test.mjs)** — Exercises 1 named cases. Examples include “the microphone’s samples become 16-bit PCM and back, clipped at full scale”.

- Uses or references [agents/voice/xai-call.mjs](#file-desktop-agents-voice-xai-call-mjs) (imports)

<a id="file-desktop-agents-voice-xai-settings-cjs"></a>

**[xai-settings.cjs](../desktop/agents/voice/xai-settings.cjs)** — What a call on xAI's realtime voice API can be given (endpoint, default agent, voices, sample rate, the key's name in the Secrets Wallet) and how its voice preferences are checked before they are stored (`XAI`, `xaiPreferences`). The key itself is never stored with them.

- Referenced by [agents/voice/settings.cjs](#file-desktop-agents-voice-settings-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [dev/xai-voice-try.cjs](../desktop/dev/xai-voice-try.cjs) (imports)

### desktop/api-programs

<a id="file-desktop-api-programs-api-cjs"></a>

**[api.cjs](../desktop/api-programs/api.cjs)** — API connections learned from the browser.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [browser/browser-devtools.cjs](#file-desktop-browser-browser-devtools-cjs) (imports) · [schedules.js](#file-desktop-schedules-js) (imports) · [value-template.cjs](#file-desktop-value-template-cjs) (imports)
- Referenced by [api-programs/api.test.cjs](#file-desktop-api-programs-api-test-cjs) (imports) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (calls api.approve, calls api.list, calls api.remove, calls program.enable, calls program.remove, calls program.run) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [browser/browser-recordings.test.cjs](#file-desktop-browser-browser-recordings-test-cjs) (imports) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (calls api.approve, calls api.saveContract, calls api.workflows, calls program.run, calls program.save) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-api-programs-api-test-cjs"></a>

**[api.test.cjs](../desktop/api-programs/api.test.cjs)** — Exercises 5 named cases. Examples include “recorded traffic is grouped into endpoints with shapes and auth hints, without secrets” and “a contract and its program are drafts until the user approves; then the program calls the API with the wallet credential and publishes signals”.

- Uses or references [api-programs/api.cjs](#file-desktop-api-programs-api-cjs) (imports) · [sources/store.js](#file-desktop-sources-store-js) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

### desktop/app

<a id="file-desktop-app-settings-cjs"></a>

**[settings.cjs](../desktop/app/settings.cjs)** — Resolves and validates the workspace folder from launch options, environment and saved settings.

- Uses or references [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports)
- Referenced by [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [app/settings.test.cjs](#file-desktop-app-settings-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-app-settings-test-cjs"></a>

**[settings.test.cjs](../desktop/app/settings.test.cjs)** — Exercises 1 named cases. Examples include “the workspace folder comes from the argument, the settings file, or a private default”.

- Uses or references [app/settings.cjs](#file-desktop-app-settings-cjs) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports)

<a id="file-desktop-app-workspace-config-cjs"></a>

**[workspace-config.cjs](../desktop/app/workspace-config.cjs)** — How the workspace looks: column count, typefaces, sizes and text formatting.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [ui/themes.cjs](#file-desktop-ui-themes-cjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (calls workspace.config, calls workspace.configure) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (calls workspace.config, calls workspace.configure) · [app/workspace-config.test.cjs](#file-desktop-app-workspace-config-test-cjs) (calls workspace.config, calls workspace.configure, imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/layout/panel-layout.test.cjs](#file-desktop-canvas-layout-panel-layout-test-cjs) (imports) · [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (calls workspace.config, calls workspace.configure) · [test/action-routing-check.cjs](#file-desktop-test-action-routing-check-cjs) (calls workspace.configure) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (calls workspace.config, calls workspace.configure) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls workspace.config, calls workspace.configure) · [test/keys-check.cjs](#file-desktop-test-keys-check-cjs) (calls workspace.config, calls workspace.configure) · [test/layout-check.cjs](#file-desktop-test-layout-check-cjs) (calls workspace.config, calls workspace.configure) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (calls workspace.config, calls workspace.configure) · [test/shots-check.cjs](#file-desktop-test-shots-check-cjs) (calls workspace.config, calls workspace.configure) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (calls workspace.configure) · [ui/themes.test.cjs](#file-desktop-ui-themes-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-app-workspace-config-test-cjs"></a>

**[workspace-config.test.cjs](../desktop/app/workspace-config.test.cjs)** — Exercises 6 named cases. Examples include “a change is validated, stored, announced and survives a restart” and “a damaged file falls back to defaults key by key”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (calls workspace.config, calls workspace.configure, imports) · [ui/keys.mjs](#file-desktop-ui-keys-mjs) (imports)

<a id="file-desktop-app-workspace-cjs"></a>

**[workspace.cjs](../desktop/app/workspace.cjs)** — Assembles services for an open book. Registers workspace commands, routes callers to handlers and closes owned resources.

- Uses or references [access/access.cjs](#file-desktop-access-access-cjs) (imports) · [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [agents/helpers/agents.cjs](#file-desktop-agents-helpers-agents-cjs) (imports) · [agents/helpers/assignments.cjs](#file-desktop-agents-helpers-assignments-cjs) (imports) · [agents/helpers/call-assignments.cjs](#file-desktop-agents-helpers-call-assignments-cjs) (imports) · [agents/helpers/coordinate.cjs](#file-desktop-agents-helpers-coordinate-cjs) (imports) · [agents/helpers/diagnosis.cjs](#file-desktop-agents-helpers-diagnosis-cjs) (imports) · [agents/helpers/orchestrator.cjs](#file-desktop-agents-helpers-orchestrator-cjs) (imports) · [agents/helpers/rehearsal.cjs](#file-desktop-agents-helpers-rehearsal-cjs) (imports) · [agents/helpers/results.cjs](#file-desktop-agents-helpers-results-cjs) (imports) · [agents/helpers/session-notes.cjs](#file-desktop-agents-helpers-session-notes-cjs) (imports) · [agents/helpers/session-view.cjs](#file-desktop-agents-helpers-session-view-cjs) (imports) · [agents/memory/context-links.cjs](#file-desktop-agents-memory-context-links-cjs) (imports) · [agents/memory/voice-memory.cjs](#file-desktop-agents-memory-voice-memory-cjs) (imports) · [agents/providers/cache-metrics.cjs](#file-desktop-agents-providers-cache-metrics-cjs) (imports) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (imports) · [agents/triggers/triggers.cjs](#file-desktop-agents-triggers-triggers-cjs) (imports) · [agents/triggers/wake-listener.cjs](#file-desktop-agents-triggers-wake-listener-cjs) (imports) · [agents/voice/call-signals.cjs](#file-desktop-agents-voice-call-signals-cjs) (imports) · [agents/voice/source-watch.cjs](#file-desktop-agents-voice-source-watch-cjs) (imports) · [agents/voice/voice-results.cjs](#file-desktop-agents-voice-voice-results-cjs) (imports) · [api-programs/api.cjs](#file-desktop-api-programs-api-cjs) (imports) · [app/window/effects.cjs](#file-desktop-app-window-effects-cjs) (calls ui.effect, imports) · [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (imports) · [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [browser/browser-recordings.cjs](#file-desktop-browser-browser-recordings-cjs) (imports) · [browser/session-commands.cjs](#file-desktop-browser-session-commands-cjs) (imports) · [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/editing/canvas-diff.cjs](#file-desktop-canvas-editing-canvas-diff-cjs) (imports) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.save, imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls panel.close, imports) · [canvas/editing/logical-edit.cjs](#file-desktop-canvas-editing-logical-edit-cjs) (imports) · [canvas/editing/page-history.cjs](#file-desktop-canvas-editing-page-history-cjs) (imports) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (imports) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (imports) · [canvas/layout/page-reference.cjs](#file-desktop-canvas-layout-page-reference-cjs) (imports) · [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (calls canvas.placePanel, imports) · [guide/guide.cjs](#file-desktop-guide-guide-cjs) (imports) · [integrations/adam-call.cjs](#file-desktop-integrations-adam-call-cjs) (resolves) · [integrations/ahp-follow.cjs](#file-desktop-integrations-ahp-follow-cjs) (imports) · [integrations/local-api.cjs](#file-desktop-integrations-local-api-cjs) (imports) · [integrations/mcp-client.cjs](#file-desktop-integrations-mcp-client-cjs) (resolves) · [integrations/mcp-servers.cjs](#file-desktop-integrations-mcp-servers-cjs) (imports) · [integrations/sharing.cjs](#file-desktop-integrations-sharing-cjs) (imports) · [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports) · [schedules.js](#file-desktop-schedules-js) (imports) · [shell/command-notes.cjs](#file-desktop-shell-command-notes-cjs) (imports) · [shell/shell.cjs](#file-desktop-shell-shell-cjs) (imports) · [shell/terminal-commands.cjs](#file-desktop-shell-terminal-commands-cjs) (imports) · [sources/connectors/adapters.js](#file-desktop-sources-connectors-adapters-js) (imports) · [sources/connectors/book-sources.cjs](#file-desktop-sources-connectors-book-sources-cjs) (imports) · [sources/connectors/connections.cjs](#file-desktop-sources-connectors-connections-cjs) (imports) · [sources/connectors/managed-projector.js](#file-desktop-sources-connectors-managed-projector-js) (imports) · [sources/queries.cjs](#file-desktop-sources-queries-cjs) (imports) · [sources/session-events.js](#file-desktop-sources-session-events-js) (imports) · [sources/store.js](#file-desktop-sources-store-js) (imports) · [ui/themes.cjs](#file-desktop-ui-themes-cjs) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (imports) · [widgets/widget-libraries.cjs](#file-desktop-widgets-widget-libraries-cjs) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (imports) · [agents/voice/xai-settings.cjs](#file-desktop-agents-voice-xai-settings-cjs) (imports) · [books/book-search.cjs](#file-desktop-books-book-search-cjs) (imports) · [canvas/layout/canvas-places.cjs](#file-desktop-canvas-layout-canvas-places-cjs) (imports)
- Referenced by [agents/helpers/helper-sessions.test.cjs](#file-desktop-agents-helpers-helper-sessions-test-cjs) (imports) · [agents/providers/provider-sessions.test.cjs](#file-desktop-agents-providers-provider-sessions-test-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (imports) · [canvas/editing/canvas-updated.test.cjs](#file-desktop-canvas-editing-canvas-updated-test-cjs) (imports) · [dev/structure-baseline.cjs](#file-desktop-dev-structure-baseline-cjs) (imports) · [docs/helper-branching.md](#file-desktop-docs-helper-branching-md) (links) · [shell/command-status.test.cjs](#file-desktop-shell-command-status-test-cjs) (imports) · [ui/themes.test.cjs](#file-desktop-ui-themes-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

### desktop/app/electron

[check-display.cjs](../desktop/app/electron/check-display.cjs) provides the isolated Linux display used by the Electron entry point.

<a id="file-desktop-app-electron-platforms-md"></a>

**[PLATFORMS.md](../desktop/app/electron/PLATFORMS.md)** — Adam on Linux and Windows: the host's platform questions.

- Referenced by [README.md](#file-readme-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-app-electron-global-talk-cjs"></a>

**[global-talk.cjs](../desktop/app/electron/global-talk.cjs)** — The talk key outside the window: optional (workspace-config.cjs globalTalk), for speaking to the voice assistant while another program has the keyboard.

- Referenced by [app/electron/global-talk.test.cjs](#file-desktop-app-electron-global-talk-test-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-app-electron-global-talk-test-cjs"></a>

**[global-talk.test.cjs](../desktop/app/electron/global-talk.test.cjs)** — Exercises 4 named cases. Examples include “a binding is named the way Electron names a global key” and “off registers nothing; toggle holds the key whoever has the keyboard and says each press”.

- Uses or references [app/electron/global-talk.cjs](#file-desktop-app-electron-global-talk-cjs) (imports)

<a id="file-desktop-app-electron-main-cjs"></a>

**[main.cjs](../desktop/app/electron/main.cjs)** — Electron main process. Opens the window and book, wires workspace, voice and subscription IPC, and launches packaged verification modes.

- Uses or references [agents/providers/provider-sessions.cjs](#file-desktop-agents-providers-provider-sessions-cjs) (imports) · [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (imports) · [agents/voice/codex.cjs](#file-desktop-agents-voice-codex-cjs) (imports) · [agents/voice/pipeline-backend.cjs](#file-desktop-agents-voice-pipeline-backend-cjs) (imports) · [agents/voice/session.cjs](#file-desktop-agents-voice-session-cjs) (imports) · [agents/voice/voice-tools.cjs](#file-desktop-agents-voice-voice-tools-cjs) (imports) · [app/electron/global-talk.cjs](#file-desktop-app-electron-global-talk-cjs) (imports) · [app/electron/preload.cjs](#file-desktop-app-electron-preload-cjs) (resolves) · [app/settings.cjs](#file-desktop-app-settings-cjs) (imports) · [app/window/index.html](#file-desktop-app-window-index-html) (resolves) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/book-session.cjs](#file-desktop-books-book-session-cjs) (imports) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [books/library.cjs](#file-desktop-books-library-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [browser/browser.cjs](#file-desktop-browser-browser-cjs) (imports) · [canvas/export/export-window.cjs](#file-desktop-canvas-export-export-window-cjs) (imports) · [packaging/file-type.cjs](#file-desktop-packaging-file-type-cjs) (imports) · [packaging/release.json](#file-desktop-packaging-release-json) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (imports) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (imports) · [widgets/widget-frame.cjs](#file-desktop-widgets-widget-frame-cjs) (imports) · [agents/voice/xai-settings.cjs](#file-desktop-agents-voice-xai-settings-cjs) (imports)
- Referenced by [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-app-electron-preload-cjs"></a>

**[preload.cjs](../desktop/app/electron/preload.cjs)** — Exposes the sandboxed renderer’s workspace, window, voice and spelling APIs and transfers subscription ports.

- Referenced by [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (resolves) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-app-electron-quit-recovery-cjs"></a>

**[quit-recovery.cjs](../desktop/app/electron/quit-recovery.cjs)** — Saves the book before the app quits: asks to retry when the save fails, or to save an encrypted copy of an unsealed protected book.

- Referenced by [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [books/library.test.cjs](#file-desktop-books-library-test-cjs) (imports)

### desktop/app/window

<a id="file-desktop-app-window-activity-mjs"></a>

**[activity.mjs](../desktop/app/window/activity.mjs)** — Displays a live view of local processes and agent runs without placing a canvas panel.

- Uses or references [agents/helpers/diagnosis.cjs](#file-desktop-agents-helpers-diagnosis-cjs) (calls agent.logs) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-app-window-effects-cjs"></a>

**[effects.cjs](../desktop/app/window/effects.cjs)** — Routes addressed UI effects to their current canvas objects and reports delivery.

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (calls ui.ack) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (calls ui.effect, imports) · [canvas/editing/canvas-updated.test.cjs](#file-desktop-canvas-editing-canvas-updated-test-cjs) (calls ui.effect) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (calls ui.effect) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls ui.effect) · [test/terminal-check.cjs](#file-desktop-test-terminal-check-cjs) (calls workspace.processes) · [test/voice-eye-check.cjs](#file-desktop-test-voice-eye-check-cjs) (calls ui.effect)

<a id="file-desktop-app-window-index-html"></a>

**[index.html](../desktop/app/window/index.html)** — Defines the Electron window’s document shell, canvas, footer, dialogs, stylesheets and script entry points.

- Uses or references [app/window/main.mjs](#file-desktop-app-window-main-mjs) (loads) · [canvas/layout/layout.css](#file-desktop-canvas-layout-layout-css) (loads) · [canvas/views/canvas.css](#file-desktop-canvas-views-canvas-css) (loads) · [ui/classes.css](#file-desktop-ui-classes-css) (loads) · [ui/tokens.css](#file-desktop-ui-tokens-css) (loads)
- Referenced by [RELEASE.md](#file-desktop-release-md) (links) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (resolves) · [ui/design.test.mjs](#file-desktop-ui-design-test-mjs) (imports) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-app-window-main-mjs"></a>

**[main.mjs](../desktop/app/window/main.mjs)** — Boots the editor, renders the chapter, handles input and layout, and coordinates host events with saves and redraws.

- Uses or references [agents/helpers/assignments.cjs](#file-desktop-agents-helpers-assignments-cjs) (calls agent.status) · [agents/memory/context-links.mjs](#file-desktop-agents-memory-context-links-mjs) (imports) · [agents/voice/attention.mjs](#file-desktop-agents-voice-attention-mjs) (imports) · [agents/voice/pointing.mjs](#file-desktop-agents-voice-pointing-mjs) (imports) · [agents/voice/voice-log.mjs](#file-desktop-agents-voice-voice-log-mjs) (imports) · [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports) · [app/window/activity.mjs](#file-desktop-app-window-activity-mjs) (imports) · [app/window/effects.cjs](#file-desktop-app-window-effects-cjs) (calls ui.ack) · [app/window/recording.mjs](#file-desktop-app-window-recording-mjs) (imports) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (imports) · [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (calls workspace.config, calls workspace.configure) · [books/books.mjs](#file-desktop-books-books-mjs) (imports) · [books/chapters.mjs](#file-desktop-books-chapters-mjs) (imports) · [browser/address.mjs](#file-desktop-browser-address-mjs) (imports) · [canvas/blocks/document.mjs](#file-desktop-canvas-blocks-document-mjs) (imports) · [canvas/blocks/lists.mjs](#file-desktop-canvas-blocks-lists-mjs) (imports) · [canvas/blocks/page-blocks.mjs](#file-desktop-canvas-blocks-page-blocks-mjs) (imports) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read, calls canvas.save) · [canvas/editing/format-actions.mjs](#file-desktop-canvas-editing-format-actions-mjs) (imports) · [canvas/editing/history.mjs](#file-desktop-canvas-editing-history-mjs) (imports) · [canvas/export/export.mjs](#file-desktop-canvas-export-export-mjs) (imports) · [canvas/export/selection.mjs](#file-desktop-canvas-export-selection-mjs) (imports) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (calls canvas.measure, calls canvas.selectionReport) · [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (imports) · [canvas/layout/layout.mjs](#file-desktop-canvas-layout-layout-mjs) (imports) · [canvas/layout/scale.mjs](#file-desktop-canvas-layout-scale-mjs) (imports) · [canvas/search/search.mjs](#file-desktop-canvas-search-search-mjs) (imports) · [canvas/views/moves.mjs](#file-desktop-canvas-views-moves-mjs) (imports) · [canvas/views/outlines.mjs](#file-desktop-canvas-views-outlines-mjs) (imports) · [canvas/views/page-wheel.mjs](#file-desktop-canvas-views-page-wheel-mjs) (imports) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (imports) · [canvas/views/settle.mjs](#file-desktop-canvas-views-settle-mjs) (imports) · [shell/shell.cjs](#file-desktop-shell-shell-cjs) (calls shell.show) · [shell/terminal-commands.cjs](#file-desktop-shell-terminal-commands-cjs) (calls terminal.open, calls terminal.read, calls terminal.write) · [sources/queries.cjs](#file-desktop-sources-queries-cjs) (calls changes.search, calls content.read, calls sources.action) · [ui/action-routing.mjs](#file-desktop-ui-action-routing-mjs) (imports) · [ui/keys.mjs](#file-desktop-ui-keys-mjs) (imports) · [ui/scrollbar.mjs](#file-desktop-ui-scrollbar-mjs) (imports) · [ui/spelling.mjs](#file-desktop-ui-spelling-mjs) (imports) · [ui/theme.mjs](#file-desktop-ui-theme-mjs) (imports) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.call, calls widget.invoke, calls widget.mount, calls widget.respond) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports) · [canvas/layout/guides.mjs](#file-desktop-canvas-layout-guides-mjs) (imports) · [canvas/layout/placements.mjs](#file-desktop-canvas-layout-placements-mjs) (imports) · [canvas/views/edges.mjs](#file-desktop-canvas-views-edges-mjs) (imports) · [canvas/views/node-selection.mjs](#file-desktop-canvas-views-node-selection-mjs) (imports)
- Referenced by [app/window/index.html](#file-desktop-app-window-index-html) (loads) · [ui/design.test.mjs](#file-desktop-ui-design-test-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-app-window-recording-mjs"></a>

**[recording.mjs](../desktop/app/window/recording.mjs)** — Coordinates the canvas-independent recording overlay and restores the underlying browser view.

- Uses or references [browser/address.mjs](#file-desktop-browser-address-mjs) (imports) · [browser/browser-recordings.cjs](#file-desktop-browser-browser-recordings-cjs) (calls browser.stopRecording) · [browser/session-commands.cjs](#file-desktop-browser-session-commands-cjs) (calls browser.recordingBounds, calls browser.recordingNavigate) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-app-window-settings-mjs"></a>

**[settings.mjs](../desktop/app/window/settings.mjs)** — The settings dialog behind the cog.

- Uses or references [access/access.cjs](#file-desktop-access-access-cjs) (calls access.report, calls permissions.read, calls permissions.set) · [agents/helpers/rehearsal.cjs](#file-desktop-agents-helpers-rehearsal-cjs) (calls dev.rehearse) · [agents/memory/voice-memory.cjs](#file-desktop-agents-memory-voice-memory-cjs) (calls memory.clear, calls memory.forget, calls memory.summary) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (calls models.list) · [agents/providers/models.mjs](#file-desktop-agents-providers-models-mjs) (imports) · [agents/triggers/triggers.cjs](#file-desktop-agents-triggers-triggers-cjs) (calls trigger.enable, calls trigger.list, calls trigger.remove, calls trigger.save) · [api-programs/api.cjs](#file-desktop-api-programs-api-cjs) (calls api.approve, calls api.list, calls api.remove, calls program.enable, calls program.remove, calls program.run) · [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (calls workspace.config, calls workspace.configure) · [integrations/ahp-follow.cjs](#file-desktop-integrations-ahp-follow-cjs) (calls sessions.host.add, calls sessions.host.remove, calls sessions.host.wake, calls sessions.hosts) · [integrations/mcp-settings.mjs](#file-desktop-integrations-mcp-settings-mjs) (imports) · [shell/shell.cjs](#file-desktop-shell-shell-cjs) (calls shell.show) · [sources/connectors/connections.cjs](#file-desktop-sources-connectors-connections-cjs) (calls connections.approve, calls connections.disconnect, calls connections.list, calls connections.reconnect, calls connections.remove) · [ui/keys.mjs](#file-desktop-ui-keys-mjs) (imports) · [ui/scrollbar.mjs](#file-desktop-ui-scrollbar-mjs) (imports) · [ui/spelling.mjs](#file-desktop-ui-spelling-mjs) (imports) · [ui/theme.mjs](#file-desktop-ui-theme-mjs) (imports) · [ui/themes.cjs](#file-desktop-ui-themes-cjs) (calls theme.approve, calls theme.decline, calls theme.list, calls theme.read) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (calls wallet.list, calls wallet.options, calls wallet.remove, calls wallet.save, calls wallet.setOptions) · [widgets/libraries-pane.mjs](#file-desktop-widgets-libraries-pane-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

### desktop/books

<a id="file-desktop-books-librorum-format-md"></a>

**[LIBRORUM-FORMAT.md](../desktop/books/LIBRORUM-FORMAT.md)** — Book file specification covering SQLite tables, format versions, journal integrity and protected books.

- Referenced by [README.md](#file-readme-md) (links) · [README.md](#file-desktop-readme-md) (links) · [sources/SOURCES.md](#file-desktop-sources-sources-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-books-book-crypto-cjs"></a>

**[book-crypto.cjs](../desktop/books/book-crypto.cjs)** — Sealing a book with its password.

- Referenced by [books/book-crypto.test.cjs](#file-desktop-books-book-crypto-test-cjs) (imports) · [books/book-import.test.cjs](#file-desktop-books-book-import-test-cjs) (imports) · [books/book-session.cjs](#file-desktop-books-book-session-cjs) (imports) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [books/library.cjs](#file-desktop-books-library-cjs) (imports) · [books/library.test.cjs](#file-desktop-books-library-test-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [books/librorum-file.test.cjs](#file-desktop-books-librorum-file-test-cjs) (imports) · [dev/structure-baseline.cjs](#file-desktop-dev-structure-baseline-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-books-book-crypto-test-cjs"></a>

**[book-crypto.test.cjs](../desktop/books/book-crypto.test.cjs)** — Exercises 2 named cases. Examples include “sealing round-trips, and a wrong password, a changed byte or a weakened header reveal nothing” and “a sealed book file carries its id, title and format in a plaintext header that is authenticated”.

- Uses or references [books/book-crypto.cjs](#file-desktop-books-book-crypto-cjs) (imports)

<a id="file-desktop-books-book-import-cjs"></a>

**[book-import.cjs](../desktop/books/book-import.cjs)** — Importing assets from another book.

- Uses or references [books/book-session.cjs](#file-desktop-books-book-session-cjs) (imports) · [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [canvas/blocks/chapter-blocks.cjs](#file-desktop-canvas-blocks-chapter-blocks-cjs) (imports) · [widgets/resources.cjs](#file-desktop-widgets-resources-cjs) (imports) · [widgets/widget-identity.cjs](#file-desktop-widgets-widget-identity-cjs) (imports) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)
- Referenced by [books/book-import.test.cjs](#file-desktop-books-book-import-test-cjs) (imports) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-books-book-import-test-cjs"></a>

**[book-import.test.cjs](../desktop/books/book-import.test.cjs)** — Exercises 5 named cases. Examples include “the registry lists every kind a book owns, and nothing of its history” and “each kind round-trips into another book; ids that collide are new, references follow, dependencies come along”.

- Uses or references [books/book-crypto.cjs](#file-desktop-books-book-crypto-cjs) (imports) · [books/book-import.cjs](#file-desktop-books-book-import-cjs) (imports) · [books/book-session.cjs](#file-desktop-books-book-session-cjs) (imports) · [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [books/library.cjs](#file-desktop-books-library-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-books-book-portability-test-cjs"></a>

**[book-portability.test.cjs](../desktop/books/book-portability.test.cjs)** — Exercises 3 named cases. Examples include “a protected book sealed on Linux opens held in memory (Windows), keeps its paths, and opens on Linux again” and “a plain book is the same file on both platforms; its kept files get platform-valid names when written out”.

- Uses or references [books/book-session.cjs](#file-desktop-books-book-session-cjs) (imports) · [books/library.cjs](#file-desktop-books-library-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-books-book-search-cjs"></a>

**[book-search.cjs](../desktop/books/book-search.cjs)** — Registers `book.search`: searches the open book's pages, resources, sessions, conversation, changes and results under the same grants as the feature that owns each record. Resource lists contribute display metadata only; wallet values, connection commands, request headers and API definitions never enter the searchable text.

- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-books-book-session-cjs"></a>

**[book-session.cjs](../desktop/books/book-session.cjs)** — An open book: where its database file is while it is open, and, for a protected book, keeping the sealed file on disk up to date.

- Uses or references [books/book-crypto.cjs](#file-desktop-books-book-crypto-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports)
- Referenced by [agents/helpers/helper-sessions.test.cjs](#file-desktop-agents-helpers-helper-sessions-test-cjs) (imports) · [agents/providers/provider-sessions.test.cjs](#file-desktop-agents-providers-provider-sessions-test-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [books/book-import.cjs](#file-desktop-books-book-import-cjs) (imports) · [books/book-import.test.cjs](#file-desktop-books-book-import-test-cjs) (imports) · [books/book-portability.test.cjs](#file-desktop-books-book-portability-test-cjs) (imports) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (imports) · [books/library.cjs](#file-desktop-books-library-cjs) (imports) · [books/library.test.cjs](#file-desktop-books-library-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-books-book-store-cjs"></a>

**[book-store.cjs](../desktop/books/book-store.cjs)** — Manages SQLite book and chapter records, delegates ordered content to chapter-blocks, reconstructs the editing view, and persists widget records.

- Uses or references [canvas/blocks/chapter-blocks.cjs](#file-desktop-canvas-blocks-chapter-blocks-cjs) (imports) · [canvas/layout/chapter-flow.cjs](#file-desktop-canvas-layout-chapter-flow-cjs) (imports) · [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (imports) · [widgets/resources.cjs](#file-desktop-widgets-resources-cjs) (imports) · [widgets/widget-identity.cjs](#file-desktop-widgets-widget-identity-cjs) (imports) · [books/to-nodes.cjs](#file-desktop-books-to-nodes-cjs) (imports) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)
- Referenced by [books/book-import.cjs](#file-desktop-books-book-import-cjs) (imports) · [books/book-import.test.cjs](#file-desktop-books-book-import-test-cjs) (imports) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [books/librorum-file.test.cjs](#file-desktop-books-librorum-file-test-cjs) (imports) · [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/blocks/chapter-blocks.test.cjs](#file-desktop-canvas-blocks-chapter-blocks-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-books-books-commands-cjs"></a>

**[books-commands.cjs](../desktop/books/books-commands.cjs)** — Tools for books and chapters, next to the page tools: list, create, rename and open chapters, move a page to another chapter, list the books and rename this one.

- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/books-commands.test.cjs](#file-desktop-books-books-commands-test-cjs) (calls book.list, calls book.rename, calls chapter.create, calls chapter.list, calls chapter.move, calls chapter.open, calls chapter.rename, calls page.move, imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (calls book.list, calls book.rename, calls chapter.create) · [books/books.mjs](#file-desktop-books-books-mjs) (calls book.list, calls book.rename) · [books/chapters.mjs](#file-desktop-books-chapters-mjs) (calls book.rename, calls chapter.create, calls chapter.move, calls chapter.open, calls chapter.rename, calls page.move) · [books/library.test.cjs](#file-desktop-books-library-test-cjs) (calls book.list, calls book.rename) · [canvas/views/moves.mjs](#file-desktop-canvas-views-moves-mjs) (calls chapter.move, calls page.move) · [dev/structure-baseline.cjs](#file-desktop-dev-structure-baseline-cjs) (calls chapter.open) · [test/editing-check.cjs](#file-desktop-test-editing-check-cjs) (calls chapter.create) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls book.list, calls chapter.create, calls chapter.list, calls chapter.open) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (calls book.list, calls chapter.list) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (calls chapter.create, calls chapter.open) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (calls chapter.create) · [widgets/widget-rows.test.cjs](#file-desktop-widgets-widget-rows-test-cjs) (calls chapter.create, calls chapter.open, imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-books-books-commands-test-cjs"></a>

**[books-commands.test.cjs](../desktop/books/books-commands.test.cjs)** — Exercises 6 named cases. Examples include “chapter tools list, create, rename and open chapters; page tools work in the chapter showing” and “search covers the whole book and says which chapter; goto opens that chapter”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (calls book.list, calls book.rename, calls chapter.create, calls chapter.list, calls chapter.move, calls chapter.open, calls chapter.rename, calls page.move, imports) · [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.goto, calls canvas.write, calls page.list, calls page.new, calls page.read, imports) · [canvas/search/query.cjs](#file-desktop-canvas-search-query-cjs) (calls canvas.search)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-books-books-host-cjs"></a>

**[books-host.cjs](../desktop/books/books-host.cjs)** — The app's books: which book is open, and the commands that change that (list, create, rename, open, open a file, save a copy, set/change/remove a password, lock, unlock, import).

- Uses or references [agents/providers/provider-sessions.cjs](#file-desktop-agents-providers-provider-sessions-cjs) (imports) · [books/book-crypto.cjs](#file-desktop-books-book-crypto-cjs) (imports) · [books/book-import.cjs](#file-desktop-books-book-import-cjs) (imports) · [books/book-session.cjs](#file-desktop-books-book-session-cjs) (imports) · [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [books/library.cjs](#file-desktop-books-library-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (imports)
- Referenced by [agents/helpers/helper-sessions.test.cjs](#file-desktop-agents-helpers-helper-sessions-test-cjs) (imports) · [agents/providers/provider-sessions.test.cjs](#file-desktop-agents-providers-provider-sessions-test-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [books/book-import.test.cjs](#file-desktop-books-book-import-test-cjs) (imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (imports) · [books/library.test.cjs](#file-desktop-books-library-test-cjs) (imports) · [dev/structure-baseline.cjs](#file-desktop-dev-structure-baseline-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-books-books-host-test-cjs"></a>

**[books-host.test.cjs](../desktop/books/books-host.test.cjs)** — Exercises 4 named cases. Examples include “switching books: nothing of book A is readable from book B, and A's workspace is closed completely first” and “no agent tool list holds a book-switching, password, file, import or deleting operation”.

- Uses or references [agents/memory/voice-memory.cjs](#file-desktop-agents-memory-voice-memory-cjs) (calls memory.recall, calls memory.remember) · [agents/voice/voice-tools.cjs](#file-desktop-agents-voice-voice-tools-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/book-session.cjs](#file-desktop-books-book-session-cjs) (imports) · [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (calls book.list, calls book.rename, calls chapter.create) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [books/library.cjs](#file-desktop-books-library-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read, calls canvas.save) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.write) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (calls canvas.measure) · [canvas/layout/page-reference.cjs](#file-desktop-canvas-layout-page-reference-cjs) (calls read.page) · [canvas/search/query.cjs](#file-desktop-canvas-search-query-cjs) (calls canvas.search) · [integrations/sharing.cjs](#file-desktop-integrations-sharing-cjs) (calls sharing.read) · [sources/queries.cjs](#file-desktop-sources-queries-cjs) (calls changes.search) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (calls wallet.names, calls wallet.save)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-books-books-mjs"></a>

**[books.mjs](../desktop/books/books.mjs)** — The book in the footer: its control (chapters.mjs draws it, before the chapter selector) opens the book's own menu: what the book is (title, password, where its file is), then This book (rename, password, lock, export, save a copy, import, delete) and Library (switch to another book, new book, open a .librorum file).

- Uses or references [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (calls book.list, calls book.rename) · [browser/address.mjs](#file-desktop-browser-address-mjs) (imports) · [browser/browser-recordings.cjs](#file-desktop-browser-browser-recordings-cjs) (calls browser.record) · [canvas/export/export.mjs](#file-desktop-canvas-export-export-mjs) (imports) · [ui/naming.mjs](#file-desktop-ui-naming-mjs) (imports) · [ui/scrollbar.mjs](#file-desktop-ui-scrollbar-mjs) (imports) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [books/chapters.mjs](#file-desktop-books-chapters-mjs) (imports)

<a id="file-desktop-books-chapters-mjs"></a>

**[chapters.mjs](../desktop/books/chapters.mjs)** — Renders footer navigation and menus for books, chapters and numbered pages.

- Uses or references [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (calls book.rename, calls chapter.create, calls chapter.move, calls chapter.open, calls chapter.rename, calls page.move) · [books/books.mjs](#file-desktop-books-books-mjs) (imports) · [canvas/export/export.mjs](#file-desktop-canvas-export-export-mjs) (imports) · [ui/keys.mjs](#file-desktop-ui-keys-mjs) (imports) · [ui/naming.mjs](#file-desktop-ui-naming-mjs) (imports) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [canvas/views/moves.mjs](#file-desktop-canvas-views-moves-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-books-library-cjs"></a>

**[library.cjs](../desktop/books/library.cjs)** — The library of one project folder: which book files there are and which one is current.

- Uses or references [books/book-crypto.cjs](#file-desktop-books-book-crypto-cjs) (imports) · [books/book-session.cjs](#file-desktop-books-book-session-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports)
- Referenced by [agents/helpers/helper-sessions.test.cjs](#file-desktop-agents-helpers-helper-sessions-test-cjs) (imports) · [agents/providers/provider-sessions.test.cjs](#file-desktop-agents-providers-provider-sessions-test-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [books/book-import.test.cjs](#file-desktop-books-book-import-test-cjs) (imports) · [books/book-portability.test.cjs](#file-desktop-books-book-portability-test-cjs) (imports) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (imports) · [books/library.test.cjs](#file-desktop-books-library-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-books-library-test-cjs"></a>

**[library.test.cjs](../desktop/books/library.test.cjs)** — Exercises 11 named cases. Examples include “the library lists book files with their title and protection, and keeps a missing one listed” and “a protected book is sealed whole: nothing of it in the clear outside the runtime folder, changes sealed as they come, a wrong password or a changed byte reveal nothing”.

- Uses or references [books/book-crypto.cjs](#file-desktop-books-book-crypto-cjs) (imports) · [books/book-session.cjs](#file-desktop-books-book-session-cjs) (imports) · [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (calls book.list, calls book.rename) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [books/library.cjs](#file-desktop-books-library-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read) · [canvas/search/query.cjs](#file-desktop-canvas-search-query-cjs) (calls canvas.search)

<a id="file-desktop-books-librorum-file-cjs"></a>

**[librorum-file.cjs](../desktop/books/librorum-file.cjs)** — The book file: one SQLite database that is Adam's own application file format.

- Uses or references [books/book-crypto.cjs](#file-desktop-books-book-crypto-cjs) (imports) · [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports) · [widgets/resources.cjs](#file-desktop-widgets-resources-cjs) (imports)
- Referenced by [agents/helpers/results.cjs](#file-desktop-agents-helpers-results-cjs) (imports) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (imports) · [agents/triggers/triggers.cjs](#file-desktop-agents-triggers-triggers-cjs) (imports) · [agents/triggers/triggers.test.cjs](#file-desktop-agents-triggers-triggers-test-cjs) (imports) · [api-programs/api.cjs](#file-desktop-api-programs-api-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/book-import.cjs](#file-desktop-books-book-import-cjs) (imports) · [books/book-import.test.cjs](#file-desktop-books-book-import-test-cjs) (imports) · [books/book-portability.test.cjs](#file-desktop-books-book-portability-test-cjs) (imports) · [books/book-session.cjs](#file-desktop-books-book-session-cjs) (imports) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (imports) · [books/library.cjs](#file-desktop-books-library-cjs) (imports) · [books/library.test.cjs](#file-desktop-books-library-test-cjs) (imports) · [books/librorum-file.test.cjs](#file-desktop-books-librorum-file-test-cjs) (imports) · [browser/browser-recordings.cjs](#file-desktop-browser-browser-recordings-cjs) (imports) · [browser/browser.cjs](#file-desktop-browser-browser-cjs) (imports) · [canvas/blocks/canvas.test.cjs](#file-desktop-canvas-blocks-canvas-test-cjs) (imports) · [canvas/editing/canvas-updated.test.cjs](#file-desktop-canvas-editing-canvas-updated-test-cjs) (imports) · [dev/structure-baseline.cjs](#file-desktop-dev-structure-baseline-cjs) (imports) · [integrations/mcp-servers.cjs](#file-desktop-integrations-mcp-servers-cjs) (imports) · [integrations/sharing.cjs](#file-desktop-integrations-sharing-cjs) (imports) · [shell/command-status.test.cjs](#file-desktop-shell-command-status-test-cjs) (imports) · [shell/shell.cjs](#file-desktop-shell-shell-cjs) (imports) · [sources/connectors/book-sources.test.cjs](#file-desktop-sources-connectors-book-sources-test-cjs) (imports) · [sources/connectors/connections.cjs](#file-desktop-sources-connectors-connections-cjs) (imports) · [sources/connectors/connections.test.cjs](#file-desktop-sources-connectors-connections-test-cjs) (imports) · [sources/connectors/mailbox.test.cjs](#file-desktop-sources-connectors-mailbox-test-cjs) (imports) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [ui/themes.test.cjs](#file-desktop-ui-themes-test-cjs) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (imports) · [widgets/widget-libraries.cjs](#file-desktop-widgets-widget-libraries-cjs) (imports) · [widgets/widget-rows.test.cjs](#file-desktop-widgets-widget-rows-test-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-books-librorum-file-test-cjs"></a>

**[librorum-file.test.cjs](../desktop/books/librorum-file.test.cjs)** — Exercises 6 named cases. Examples include “a book file is marked as ours and versioned; a closed book is exactly one file that passes the integrity check” and “a file that is not an Adam book, or one from a newer format, is refused by name”.

- Uses or references [books/book-crypto.cjs](#file-desktop-books-book-crypto-cjs) (imports) · [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [canvas/blocks/chapter-blocks.cjs](#file-desktop-canvas-blocks-chapter-blocks-cjs) (imports) · [test/fixtures/structure-baseline/canvas.librorum](#file-desktop-test-fixtures-structure-baseline-canvas-librorum) (resolves) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-books-to-nodes-cjs"></a>

**[to-nodes.cjs](../desktop/books/to-nodes.cjs)** — The format-9 migration: makes each canvas of a chapter a page row and puts every block in a node with a place on its page. Text that flowed is laid down the page in text blocks and goes on to new pages, a free block keeps its place where it is clear, and a widget in the text becomes a node of its own. Heights are estimated until the window measures them.

- Uses or references [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)
- Referenced by [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [canvas/layout/canvas-places.cjs](#file-desktop-canvas-layout-canvas-places-cjs) (imports)

### desktop/browser

<a id="file-desktop-browser-address-mjs"></a>

**[address.mjs](../desktop/browser/address.mjs)** — The address a person types for a browser panel, as the full address the browser opens.

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [app/window/recording.mjs](#file-desktop-app-window-recording-mjs) (imports) · [books/books.mjs](#file-desktop-books-books-mjs) (imports) · [browser/address.test.mjs](#file-desktop-browser-address-test-mjs) (imports) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (imports)

<a id="file-desktop-browser-address-test-mjs"></a>

**[address.test.mjs](../desktop/browser/address.test.mjs)** — Exercises 4 named cases. Examples include “an address typed without a scheme gets one” and “this computer's own servers open over http”.

- Uses or references [browser/address.mjs](#file-desktop-browser-address-mjs) (imports)

<a id="file-desktop-browser-browser-devtools-cjs"></a>

**[browser-devtools.cjs](../desktop/browser/browser-devtools.cjs)** — Developer tools for an Adam browser session, kept by the host: console output and network traffic recorded from the page's debugging protocol, readable by agents, and written out as an HTTP Archive (.har).

- Referenced by [api-programs/api.cjs](#file-desktop-api-programs-api-cjs) (imports) · [browser/browser-devtools.test.cjs](#file-desktop-browser-browser-devtools-test-cjs) (imports) · [browser/browser-recordings.cjs](#file-desktop-browser-browser-recordings-cjs) (imports) · [browser/browser-recordings.test.cjs](#file-desktop-browser-browser-recordings-test-cjs) (imports) · [browser/browser.cjs](#file-desktop-browser-browser-cjs) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-browser-browser-devtools-test-cjs"></a>

**[browser-devtools.test.cjs](../desktop/browser/browser-devtools.test.cjs)** — Exercises 7 named cases. Examples include “console output and network requests are recorded for agents, with secrets replaced” and “the HTTP Archive is valid HAR 1.2 and carries no credential, cookie or token”.

- Uses or references [browser/browser-devtools.cjs](#file-desktop-browser-browser-devtools-cjs) (imports)

<a id="file-desktop-browser-browser-preload-cjs"></a>

**[browser-preload.cjs](../desktop/browser/browser-preload.cjs)** — Observes sign-in forms in an embedded web page and sends the captured sign-in event to its host.

- Referenced by [browser/browser-signin.test.cjs](#file-desktop-browser-browser-signin-test-cjs) (imports) · [browser/browser.cjs](#file-desktop-browser-browser-cjs) (resolves) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-browser-browser-recordings-cjs"></a>

**[browser-recordings.cjs](../desktop/browser/browser-recordings.cjs)** — Workflow recordings of the embedded browser.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [browser/browser-devtools.cjs](#file-desktop-browser-browser-devtools-cjs) (imports)
- Referenced by [app/window/recording.mjs](#file-desktop-app-window-recording-mjs) (calls browser.stopRecording) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/books.mjs](#file-desktop-books-books-mjs) (calls browser.record) · [browser/browser-recordings.test.cjs](#file-desktop-browser-browser-recordings-test-cjs) (imports) · [browser/browser.cjs](#file-desktop-browser-browser-cjs) (imports) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (calls browser.record) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (calls browser.record, calls browser.recording, calls browser.recordings, calls browser.stopRecording) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-browser-browser-recordings-test-cjs"></a>

**[browser-recordings.test.cjs](../desktop/browser/browser-recordings.test.cjs)** — Exercises 2 named cases. Examples include “a named recording keeps only the requests made while it ran, redacted, and survives a restart” and “a recording leads to a contract that signs in with the saved login of its site, and to utilities”.

- Uses or references [api-programs/api.cjs](#file-desktop-api-programs-api-cjs) (imports) · [browser/browser-devtools.cjs](#file-desktop-browser-browser-devtools-cjs) (imports) · [browser/browser-recordings.cjs](#file-desktop-browser-browser-recordings-cjs) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports) · [sources/store.js](#file-desktop-sources-store-js) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-browser-browser-signin-test-cjs"></a>

**[browser-signin.test.cjs](../desktop/browser/browser-signin.test.cjs)** — Exercises 4 named cases. Examples include “a sign-in form is recognised by its fields, whatever the site calls them” and “two-step sign-ins, one-time codes and new passwords are told apart”.

- Uses or references [browser/browser-preload.cjs](#file-desktop-browser-browser-preload-cjs) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-browser-browser-cjs"></a>

**[browser.cjs](../desktop/browser/browser.cjs)** — Owns embedded browser sessions, navigation, sign-in capture and the browser tools exposed to the workspace.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [browser/browser-devtools.cjs](#file-desktop-browser-browser-devtools-cjs) (imports) · [browser/browser-preload.cjs](#file-desktop-browser-browser-preload-cjs) (resolves) · [browser/browser-recordings.cjs](#file-desktop-browser-browser-recordings-cjs) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (imports)
- Referenced by [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-browser-session-commands-cjs"></a>

**[session-commands.cjs](../desktop/browser/session-commands.cjs)** — Registers browser session operations and checks the caller’s access to them.

- Referenced by [app/window/recording.mjs](#file-desktop-app-window-recording-mjs) (calls browser.recordingBounds, calls browser.recordingNavigate) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (calls browser.bounds, calls browser.console, calls browser.credentials, calls browser.network, calls browser.open, calls browser.sessions, calls browser.signIn) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (calls browser.open, calls browser.signIn) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls browser.open)

### desktop/canvas/blocks

<a id="file-desktop-canvas-blocks-canvas-cjs"></a>

**[canvas.cjs](../desktop/canvas/blocks/canvas.cjs)** — Validates canvas documents and coordinates reads and changes against book storage.

- Uses or references [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [canvas/blocks/images.cjs](#file-desktop-canvas-blocks-images-cjs) (imports) · [canvas/blocks/tables.cjs](#file-desktop-canvas-blocks-tables-cjs) (imports) · [canvas/blocks/text-colours.cjs](#file-desktop-canvas-blocks-text-colours-cjs) (imports) · [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports) · [widgets/widget-identity.cjs](#file-desktop-widgets-widget-identity-cjs) (imports) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/book-import.test.cjs](#file-desktop-books-book-import-test-cjs) (imports) · [books/books-commands.test.cjs](#file-desktop-books-books-commands-test-cjs) (imports) · [books/library.test.cjs](#file-desktop-books-library-test-cjs) (imports) · [canvas/blocks/canvas.test.cjs](#file-desktop-canvas-blocks-canvas-test-cjs) (imports) · [canvas/blocks/text-colours.test.cjs](#file-desktop-canvas-blocks-text-colours-test-cjs) (imports) · [canvas/editing/canvas-write.test.cjs](#file-desktop-canvas-editing-canvas-write-test-cjs) (imports) · [canvas/export/export.test.cjs](#file-desktop-canvas-export-export-test-cjs) (imports) · [widgets/widget-actions.test.cjs](#file-desktop-widgets-widget-actions-test-cjs) (imports) · [widgets/widget-rows.test.cjs](#file-desktop-widgets-widget-rows-test-cjs) (imports) · [widgets/widgets-create.test.cjs](#file-desktop-widgets-widgets-create-test-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-blocks-canvas-test-cjs"></a>

**[canvas.test.cjs](../desktop/canvas/blocks/canvas.test.cjs)** — Exercises 8 named cases. Examples include “a fresh book starts with one chapter and one empty page” and “the library describes the book: its id and title are the library's, its rows keep the document”.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)

<a id="file-desktop-canvas-blocks-chapter-blocks-cjs"></a>

**[chapter-blocks.cjs](../desktop/canvas/blocks/chapter-blocks.cjs)** — Stores ordered chapter blocks in SQLite and projects them into the page-shaped documents used by editing callers.

- Uses or references [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (imports)
- Referenced by [books/book-import.cjs](#file-desktop-books-book-import-cjs) (imports) · [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [books/librorum-file.test.cjs](#file-desktop-books-librorum-file-test-cjs) (imports) · [canvas/blocks/chapter-blocks.test.cjs](#file-desktop-canvas-blocks-chapter-blocks-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-canvas-blocks-chapter-blocks-test-cjs"></a>

**[chapter-blocks.test.cjs](../desktop/canvas/blocks/chapter-blocks.test.cjs)** — Exercises 2 named cases. Examples include “v1 overflow migrates to one chapter row and restores the reading and widget anchors” and “panel placement uses vertical distance and keeps its logical offset across reflow and reopen”.

- Uses or references [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [canvas/blocks/chapter-blocks.cjs](#file-desktop-canvas-blocks-chapter-blocks-cjs) (imports)

<a id="file-desktop-canvas-blocks-document-mjs"></a>

**[document.mjs](../desktop/canvas/blocks/document.mjs)** — Converts editable DOM into block runs and back, preserving formatting, selections and caret positions.

- Uses or references [canvas/blocks/runs.mjs](#file-desktop-canvas-blocks-runs-mjs) (imports) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [canvas/blocks/document.test.mjs](#file-desktop-canvas-blocks-document-test-mjs) (imports) · [canvas/views/moves.mjs](#file-desktop-canvas-views-moves-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-blocks-document-test-mjs"></a>

**[document.test.mjs](../desktop/canvas/blocks/document.test.mjs)** — Exercises 10 named cases. Examples include “colouring a range splits the runs at its edges and leaves the rest alone” and “colour crosses marks and links without losing them, and equal neighbours merge”.

- Uses or references [canvas/blocks/document.mjs](#file-desktop-canvas-blocks-document-mjs) (imports)

<a id="file-desktop-canvas-blocks-images-cjs"></a>

**[images.cjs](../desktop/canvas/blocks/images.cjs)** — Validates and handles inline image data in book documents.

- Referenced by [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (imports)

<a id="file-desktop-canvas-blocks-lists-mjs"></a>

**[lists.mjs](../desktop/canvas/blocks/lists.mjs)** — Nested lists: how deep a list item may go, and the branches a theme draws from an item to its sub-items (the 1930s theme: square branches from each circle; `dark` draws none).

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [canvas/blocks/lists.test.mjs](#file-desktop-canvas-blocks-lists-test-mjs) (imports) · [canvas/blocks/page-blocks.mjs](#file-desktop-canvas-blocks-page-blocks-mjs) (imports) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (imports)

<a id="file-desktop-canvas-blocks-lists-test-mjs"></a>

**[lists.test.mjs](../desktop/canvas/blocks/lists.test.mjs)** — Exercises 3 named cases. Examples include “levels: only list items have one, within 0…4” and “Tab nests an item at most one level below the item before it; Shift+Tab lifts it”.

- Uses or references [canvas/blocks/lists.mjs](#file-desktop-canvas-blocks-lists-mjs) (imports)

<a id="file-desktop-canvas-blocks-nodes-mjs"></a>

**[nodes.mjs](../desktop/canvas/blocks/nodes.mjs)** — The rules of the block canvas, shared by the window and the host. A page is a canvas of nodes, called blocks (text, image, table, math, widget), each a box placed in shares of the page with the origin at its centre; none overlaps another and none runs on to the next page. Holds what each type holds, the refusals for a node, a page and a document, free room (`freeSpot`, `freeRoom`, `nearestSpot`), making way (`makeWay`), alignment, reading order, the type scale (`typeScaleOf`) and height estimates.

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [books/book-import.cjs](#file-desktop-books-book-import-cjs) (imports) · [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [books/librorum-file.test.cjs](#file-desktop-books-librorum-file-test-cjs) (imports) · [books/to-nodes.cjs](#file-desktop-books-to-nodes-cjs) (imports) · [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/blocks/canvas.test.cjs](#file-desktop-canvas-blocks-canvas-test-cjs) (imports) · [canvas/blocks/nodes.test.mjs](#file-desktop-canvas-blocks-nodes-test-mjs) (imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (imports) · [canvas/editing/canvas-write.test.cjs](#file-desktop-canvas-editing-canvas-write-test-cjs) (imports) · [canvas/editing/logical-edit.cjs](#file-desktop-canvas-editing-logical-edit-cjs) (imports) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (imports) · [canvas/export/export.test.cjs](#file-desktop-canvas-export-export-test-cjs) (imports) · [canvas/layout/canvas-places.cjs](#file-desktop-canvas-layout-canvas-places-cjs) (imports) · [canvas/layout/canvas-places.test.cjs](#file-desktop-canvas-layout-canvas-places-test-cjs) (imports) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (imports) · [canvas/layout/page-reference.cjs](#file-desktop-canvas-layout-page-reference-cjs) (imports) · [canvas/layout/scale.mjs](#file-desktop-canvas-layout-scale-mjs) (imports) · [canvas/layout/templates.mjs](#file-desktop-canvas-layout-templates-mjs) (imports) · [canvas/search/query.cjs](#file-desktop-canvas-search-query-cjs) (imports) · [canvas/views/edges.mjs](#file-desktop-canvas-views-edges-mjs) (imports) · [canvas/views/moves.mjs](#file-desktop-canvas-views-moves-mjs) (imports) · [test/blocks-check.cjs](#file-desktop-test-blocks-check-cjs) (imports) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (imports) · [test/terminal-check.cjs](#file-desktop-test-terminal-check-cjs) (imports) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (imports) · [widgets/widgets-create.test.cjs](#file-desktop-widgets-widgets-create-test-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-blocks-nodes-test-mjs"></a>

**[nodes.test.mjs](../desktop/canvas/blocks/nodes.test.mjs)** — Exercises 15 named cases. Examples include “a block is on the page: the page runs from -0.5 to 0.5 about its centre” and “nothing overlaps: two blocks that share any area are refused, touching ones are not”.

- Uses or references [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)

<a id="file-desktop-canvas-blocks-page-blocks-mjs"></a>

**[page-blocks.mjs](../desktop/canvas/blocks/page-blocks.mjs)** — What the page's blocks do beyond running text: list items that nest (Tab, Shift+Tab) and tables.

- Uses or references [canvas/blocks/lists.mjs](#file-desktop-canvas-blocks-lists-mjs) (imports) · [canvas/layout/scale.mjs](#file-desktop-canvas-layout-scale-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-blocks-runs-mjs"></a>

**[runs.mjs](../desktop/canvas/blocks/runs.mjs)** — runs.mjs

- Referenced by [canvas/blocks/document.mjs](#file-desktop-canvas-blocks-document-mjs) (imports) · [canvas/export/selection.mjs](#file-desktop-canvas-export-selection-mjs) (imports)

<a id="file-desktop-canvas-blocks-tables-cjs"></a>

**[tables.cjs](../desktop/canvas/blocks/tables.cjs)** — Tables in the document: a block { kind: 'table', align, runs: [], rows, aligns }.

- Referenced by [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (imports) · [canvas/editing/canvas-write.test.cjs](#file-desktop-canvas-editing-canvas-write-test-cjs) (imports) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (imports) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (imports) · [canvas/layout/page-reference.cjs](#file-desktop-canvas-layout-page-reference-cjs) (imports)

<a id="file-desktop-canvas-blocks-text-colours-cjs"></a>

**[text-colours.cjs](../desktop/canvas/blocks/text-colours.cjs)** — The text colours of the document, read from the design tokens (renderer/tokens.css): every "--hue-<name>" there is one colour a run of text can carry, with "--hue-<name>-print" for the export's white page.

- Uses or references [ui/tokens.css](#file-desktop-ui-tokens-css) (resolves)
- Referenced by [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/blocks/text-colours.test.cjs](#file-desktop-canvas-blocks-text-colours-test-cjs) (imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (imports) · [canvas/editing/logical-edit.cjs](#file-desktop-canvas-editing-logical-edit-cjs) (imports) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (imports)

<a id="file-desktop-canvas-blocks-text-colours-test-cjs"></a>

**[text-colours.test.cjs](../desktop/canvas/blocks/text-colours.test.cjs)** — Exercises 6 named cases. Examples include “the palette is read from tokens.css and every colour is readable on black and on the white export” and “[text]{color=name} is read into runs, nests with marks and links, and an unknown name is a named error”.

- Uses or references [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/blocks/text-colours.cjs](#file-desktop-canvas-blocks-text-colours-cjs) (imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.write, calls page.read, imports) · [canvas/editing/logical-edit.cjs](#file-desktop-canvas-editing-logical-edit-cjs) (calls canvas.edit, imports) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (imports) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (imports) · [canvas/search/query.cjs](#file-desktop-canvas-search-query-cjs) (calls canvas.search)

### desktop/canvas/editing

<a id="file-desktop-canvas-editing-canvas-diff-cjs"></a>

**[canvas-diff.cjs](../desktop/canvas/editing/canvas-diff.cjs)** — What a save changed in the canvas, for the `canvas.updated` signal: the blocks and panels that are new, the ones whose content changed, and the ones that went, by id.

- Uses or references [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/editing/canvas-diff.test.cjs](#file-desktop-canvas-editing-canvas-diff-test-cjs) (imports) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-editing-canvas-diff-test-cjs"></a>

**[canvas-diff.test.cjs](../desktop/canvas/editing/canvas-diff.test.cjs)** — Exercises 5 named cases. Examples include “a save that changes nothing has an empty diff” and “new, rewritten and removed blocks and panels are named by id”.

- Uses or references [canvas/editing/canvas-diff.cjs](#file-desktop-canvas-editing-canvas-diff-cjs) (imports)

<a id="file-desktop-canvas-editing-canvas-save-cjs"></a>

**[canvas-save.cjs](../desktop/canvas/editing/canvas-save.cjs)** — Validates and persists canvas edits, then records revision and change events.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [canvas/editing/canvas-diff.cjs](#file-desktop-canvas-editing-canvas-diff-cjs) (imports) · [canvas/layout/layout.cjs](#file-desktop-canvas-layout-layout-cjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (calls canvas.read, calls canvas.save) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (calls canvas.save, imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (calls canvas.read, calls canvas.save) · [books/library.test.cjs](#file-desktop-books-library-test-cjs) (calls canvas.read) · [canvas/editing/canvas-updated.test.cjs](#file-desktop-canvas-editing-canvas-updated-test-cjs) (calls canvas.read, calls canvas.save) · [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (calls canvas.read) · [dev/structure-baseline.cjs](#file-desktop-dev-structure-baseline-cjs) (calls canvas.read) · [test/action-routing-check.cjs](#file-desktop-test-action-routing-check-cjs) (calls canvas.read, calls canvas.save) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (calls canvas.read) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (calls canvas.read) · [test/editing-check.cjs](#file-desktop-test-editing-check-cjs) (calls canvas.read) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls canvas.read, calls canvas.save) · [test/layout-check.cjs](#file-desktop-test-layout-check-cjs) (calls canvas.read) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (calls canvas.read, calls canvas.save) · [test/shots-check.cjs](#file-desktop-test-shots-check-cjs) (calls canvas.read) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (calls canvas.read) · [test/terminal-check.cjs](#file-desktop-test-terminal-check-cjs) (calls canvas.read, calls canvas.save) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (calls canvas.read) · [test/voice-eye-check.cjs](#file-desktop-test-voice-eye-check-cjs) (calls canvas.read, calls canvas.save)

<a id="file-desktop-canvas-editing-canvas-updated-test-cjs"></a>

**[canvas-updated.test.cjs](../desktop/canvas/editing/canvas-updated.test.cjs)** — Exercises 5 named cases. Examples include “canvas.updated names what a save added and changed, and who made it” and “voice.status publishes the call's state as voice.state, and takes nothing but the state”.

- Uses or references [agents/helpers/rehearsal.cjs](#file-desktop-agents-helpers-rehearsal-cjs) (calls dev.rehearse) · [agents/voice/call-signals.cjs](#file-desktop-agents-voice-call-signals-cjs) (calls voice.status) · [app/window/effects.cjs](#file-desktop-app-window-effects-cjs) (calls ui.effect) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read, calls canvas.save) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.write) · [integrations/ahp-follow.cjs](#file-desktop-integrations-ahp-follow-cjs) (calls sessions.hosts) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (imports) · [sources/session-events.js](#file-desktop-sources-session-events-js) (imports)

<a id="file-desktop-canvas-editing-canvas-write-cjs"></a>

**[canvas-write.cjs](../desktop/canvas/editing/canvas-write.cjs)** — Agent-facing canvas commands: write rich text from Markdown, erase blocks, open and close panels, and turn or show pages.

- Uses or references [canvas/blocks/images.cjs](#file-desktop-canvas-blocks-images-cjs) (imports) · [canvas/blocks/tables.cjs](#file-desktop-canvas-blocks-tables-cjs) (imports) · [canvas/blocks/text-colours.cjs](#file-desktop-canvas-blocks-text-colours-cjs) (imports) · [canvas/editing/logical-edit.cjs](#file-desktop-canvas-editing-logical-edit-cjs) (imports) · [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (imports) · [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (imports) · [canvas/search/query.cjs](#file-desktop-canvas-search-query-cjs) (imports) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports) · [canvas/layout/canvas-places.cjs](#file-desktop-canvas-layout-canvas-places-cjs) (imports) · [canvas/layout/templates.mjs](#file-desktop-canvas-layout-templates-mjs) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (calls panel.close, imports) · [books/books-commands.test.cjs](#file-desktop-books-books-commands-test-cjs) (calls canvas.goto, calls canvas.write, calls page.list, calls page.new, calls page.read, imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (calls canvas.write) · [canvas/blocks/text-colours.test.cjs](#file-desktop-canvas-blocks-text-colours-test-cjs) (calls canvas.write, calls page.read, imports) · [canvas/editing/canvas-updated.test.cjs](#file-desktop-canvas-editing-canvas-updated-test-cjs) (calls canvas.write) · [canvas/editing/canvas-write.test.cjs](#file-desktop-canvas-editing-canvas-write-test-cjs) (calls canvas.erase, calls canvas.goto, calls canvas.move, calls canvas.revise, calls canvas.write, calls page.list, calls page.new, calls page.read, calls page.show, calls panel.close, calls panel.open, imports) · [canvas/editing/logical-edit.cjs](#file-desktop-canvas-editing-logical-edit-cjs) (imports) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (imports) · [canvas/search/search.mjs](#file-desktop-canvas-search-search-mjs) (calls canvas.goto) · [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (calls canvas.write, calls page.new, calls page.show, calls panel.close, calls panel.open) · [sources/queries.cjs](#file-desktop-sources-queries-cjs) (calls page.read) · [test/action-routing-check.cjs](#file-desktop-test-action-routing-check-cjs) (calls canvas.revise) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (calls page.show, calls panel.close, calls panel.open) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (calls canvas.write, calls page.list, calls page.new, calls page.read, calls page.show, calls panel.close) · [test/editing-check.cjs](#file-desktop-test-editing-check-cjs) (calls canvas.write, calls page.new, calls panel.close) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls canvas.goto, calls canvas.write, calls page.list, calls page.new, calls page.read, calls page.show, calls panel.open) · [test/layout-check.cjs](#file-desktop-test-layout-check-cjs) (calls panel.close, calls panel.open) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (calls canvas.write, calls page.new, calls page.show) · [test/shots-check.cjs](#file-desktop-test-shots-check-cjs) (calls canvas.erase, calls canvas.write, calls page.new, calls page.show, calls panel.close) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (calls canvas.revise, calls canvas.write) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (calls canvas.write) · [test/voice-eye-check.cjs](#file-desktop-test-voice-eye-check-cjs) (calls canvas.write) · [widgets/widget-actions.test.cjs](#file-desktop-widgets-widget-actions-test-cjs) (calls canvas.write, calls page.list, calls page.new, imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-canvas-editing-canvas-write-test-cjs"></a>

**[canvas-write.test.cjs](../desktop/canvas/editing/canvas-write.test.cjs)** — Exercises 14 named cases. Examples include “markdown becomes canvas blocks with marks and links” and “canvas.write appends before the trailing empty line, inserts, replaces, and retries”.

- Uses or references [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/blocks/tables.cjs](#file-desktop-canvas-blocks-tables-cjs) (imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.erase, calls canvas.goto, calls canvas.move, calls canvas.revise, calls canvas.write, calls page.list, calls page.new, calls page.read, calls page.show, calls panel.close, calls panel.open, imports) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (imports) · [canvas/search/query.cjs](#file-desktop-canvas-search-query-cjs) (calls canvas.search) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports) · [canvas/layout/canvas-places.cjs](#file-desktop-canvas-layout-canvas-places-cjs) (imports) · [canvas/layout/templates.mjs](#file-desktop-canvas-layout-templates-mjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-editing-format-actions-mjs"></a>

**[format-actions.mjs](../desktop/canvas/editing/format-actions.mjs)** — Supplies contextual text, table and selection actions to the window.

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports)

<a id="file-desktop-canvas-editing-history-mjs"></a>

**[history.mjs](../desktop/canvas/editing/history.mjs)** — Undo and redo of the user's own changes to the document (main.mjs hooks it into queueOperation).

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [canvas/editing/history.test.mjs](#file-desktop-canvas-editing-history-test-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-editing-history-test-mjs"></a>

**[history.test.mjs](../desktop/canvas/editing/history.test.mjs)** — Exercises 14 named cases. Examples include “an edit is undone and redone from what it did to the model” and “a kind of change it has never heard of is undone all the same”.

- Uses or references [canvas/editing/history.mjs](#file-desktop-canvas-editing-history-mjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-editing-logical-edit-cjs"></a>

**[logical-edit.cjs](../desktop/canvas/editing/logical-edit.cjs)** — Resolve tool targets against the current projection on every optimistic retry.

- Uses or references [canvas/blocks/text-colours.cjs](#file-desktop-canvas-blocks-text-colours-cjs) (imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (imports) · [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (imports) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports) · [canvas/layout/canvas-places.cjs](#file-desktop-canvas-layout-canvas-places-cjs) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/blocks/text-colours.test.cjs](#file-desktop-canvas-blocks-text-colours-test-cjs) (calls canvas.edit, imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-editing-page-history-cjs"></a>

**[page-history.cjs](../desktop/canvas/editing/page-history.cjs)** — What each change to the document took away and put in its place, kept in the book. A save replaces the chapter's pages whole, so without this nothing holds what a page said before: a session that erased a chapter to rewrite it left no way back to the old text (a call of 2026-12-08, where it was pieced together from the run log by luck).

- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/editing/page-history.test.cjs](#file-desktop-canvas-editing-page-history-test-cjs) (imports)

<a id="file-desktop-canvas-editing-page-history-test-cjs"></a>

**[page-history.test.cjs](../desktop/canvas/editing/page-history.test.cjs)** — Verification for page history.

- Uses or references [canvas/editing/page-history.cjs](#file-desktop-canvas-editing-page-history-cjs) (imports) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (imports)

### desktop/canvas/export

<a id="file-desktop-canvas-export-export-window-cjs"></a>

**[export-window.cjs](../desktop/canvas/export/export-window.cjs)** — The app's side of exporting: the save dialog, and PDF printing in a hidden window.

- Uses or references [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports)
- Referenced by [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-export-export-cjs"></a>

**[export.cjs](../desktop/canvas/export/export.cjs)** — Exporting a page, a chapter or a whole book as a document.

- Uses or references [canvas/blocks/tables.cjs](#file-desktop-canvas-blocks-tables-cjs) (imports) · [canvas/blocks/text-colours.cjs](#file-desktop-canvas-blocks-text-colours-cjs) (imports) · [canvas/export/selection.mjs](#file-desktop-canvas-export-selection-mjs) (imports) · [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (imports) · [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/blocks/text-colours.test.cjs](#file-desktop-canvas-blocks-text-colours-test-cjs) (imports) · [canvas/editing/canvas-write.test.cjs](#file-desktop-canvas-editing-canvas-write-test-cjs) (imports) · [canvas/editing/page-history.test.cjs](#file-desktop-canvas-editing-page-history-test-cjs) (imports) · [canvas/export/export.mjs](#file-desktop-canvas-export-export-mjs) (calls document.export) · [canvas/export/export.test.cjs](#file-desktop-canvas-export-export-test-cjs) (calls document.export, imports) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls document.export) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-export-export-mjs"></a>

**[export.mjs](../desktop/canvas/export/export.mjs)** — export.mjs

- Uses or references [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (calls document.export) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [books/books.mjs](#file-desktop-books-books-mjs) (imports) · [books/chapters.mjs](#file-desktop-books-chapters-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-export-export-test-cjs"></a>

**[export.test.cjs](../desktop/canvas/export/export.test.cjs)** — Exercises 4 named cases. Examples include “Markdown keeps every block kind and mark, escapes what would read as syntax” and “standalone HTML: MathML maths, escaped code, inline images, nothing to load”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (calls document.export, imports) · [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (imports) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-export-selection-mjs"></a>

**[selection.mjs](../desktop/canvas/export/selection.mjs)** — Restores selection endpoints and maps them to stable logical addresses for export.

- Uses or references [canvas/blocks/runs.mjs](#file-desktop-canvas-blocks-runs-mjs) (imports) · [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (imports)

### desktop/canvas/layout

<a id="file-desktop-canvas-layout-canvas-places-cjs"></a>

**[canvas-places.cjs](../desktop/canvas/layout/canvas-places.cjs)** — Where things stand on a page, as the tools read and check it: the units and their wording in tool descriptions and errors, default widths, refusal of the old model's arguments and of places off the page or over a pinned widget, making way with pinned widgets as obstacles on every page, free room, height estimates and fitting a write, and placing, turning and removing nodes and widgets.

- Uses or references [books/to-nodes.cjs](#file-desktop-books-to-nodes-cjs) (imports) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (imports) · [canvas/editing/canvas-write.test.cjs](#file-desktop-canvas-editing-canvas-write-test-cjs) (imports) · [canvas/editing/logical-edit.cjs](#file-desktop-canvas-editing-logical-edit-cjs) (imports) · [canvas/layout/canvas-places.test.cjs](#file-desktop-canvas-layout-canvas-places-test-cjs) (imports) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (imports) · [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (imports) · [canvas/search/query.cjs](#file-desktop-canvas-search-query-cjs) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-layout-canvas-places-test-cjs"></a>

**[canvas-places.test.cjs](../desktop/canvas/layout/canvas-places.test.cjs)** — Exercises 6 named cases. Examples include “a place is given in the page's own units, and the old ones are refused by name” and “a box is refused only off the page or over a pinned widget; the blocks in its way make way”.

- Uses or references [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports) · [canvas/layout/canvas-places.cjs](#file-desktop-canvas-layout-canvas-places-cjs) (imports)

<a id="file-desktop-canvas-layout-canvas-view-cjs"></a>

**[canvas-view.cjs](../desktop/canvas/layout/canvas-view.cjs)** — Builds canvas overviews and selections and registers tools for inspecting the current view.

- Uses or references [canvas/blocks/tables.cjs](#file-desktop-canvas-blocks-tables-cjs) (imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (imports) · [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (imports) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports) · [canvas/layout/canvas-places.cjs](#file-desktop-canvas-layout-canvas-places-cjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (calls canvas.measure, calls canvas.selectionReport) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (calls canvas.measure) · [canvas/blocks/text-colours.test.cjs](#file-desktop-canvas-blocks-text-colours-test-cjs) (imports) · [canvas/layout/canvas-view.test.cjs](#file-desktop-canvas-layout-canvas-view-test-cjs) (imports) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (calls canvas.geometry, calls canvas.overview) · [test/editing-check.cjs](#file-desktop-test-editing-check-cjs) (calls canvas.selection) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls canvas.geometry, calls canvas.overview) · [test/layout-check.cjs](#file-desktop-test-layout-check-cjs) (calls canvas.overview) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (calls canvas.geometry)

<a id="file-desktop-canvas-layout-canvas-view-test-cjs"></a>

**[canvas-view.test.cjs](../desktop/canvas/layout/canvas-view.test.cjs)** — Exercises 5 named cases. Examples include “overview merges document, measured layout and a suggested placement” and “stale geometry is reported as unmeasured”.

- Uses or references [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (imports)

<a id="file-desktop-canvas-layout-chapter-flow-cjs"></a>

**[chapter-flow.cjs](../desktop/canvas/layout/chapter-flow.cjs)** — A chapter's stored pages, as the page-by-page layout left them, made into flowing text (docs/plan-flowing-text.md, decision 2). The layout used to cut a page in two whenever its text did not fit the window, and to split the paragraph at the edge into two blocks that share a logicalId. Now that the window works its pages out itself, those cuts mean nothing:

- Referenced by [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [canvas/layout/chapter-flow.test.cjs](#file-desktop-canvas-layout-chapter-flow-test-cjs) (imports)

<a id="file-desktop-canvas-layout-chapter-flow-mjs"></a>

**[chapter-flow.mjs](../desktop/canvas/layout/chapter-flow.mjs)** — A layout address names a position in chapter content.

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [canvas/blocks/chapter-blocks.cjs](#file-desktop-canvas-blocks-chapter-blocks-cjs) (imports) · [canvas/editing/canvas-diff.cjs](#file-desktop-canvas-editing-canvas-diff-cjs) (imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (imports) · [canvas/editing/logical-edit.cjs](#file-desktop-canvas-editing-logical-edit-cjs) (imports) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (imports) · [canvas/export/export.test.cjs](#file-desktop-canvas-export-export-test-cjs) (imports) · [canvas/export/selection.mjs](#file-desktop-canvas-export-selection-mjs) (imports) · [canvas/layout/chapter-flow.test.mjs](#file-desktop-canvas-layout-chapter-flow-test-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-canvas-layout-chapter-flow-test-cjs"></a>

**[chapter-flow.test.cjs](../desktop/canvas/layout/chapter-flow.test.cjs)** — Verification for chapter flow.

- Uses or references [canvas/layout/chapter-flow.cjs](#file-desktop-canvas-layout-chapter-flow-cjs) (imports)

<a id="file-desktop-canvas-layout-chapter-flow-test-mjs"></a>

**[chapter-flow.test.mjs](../desktop/canvas/layout/chapter-flow.test.mjs)** — Exercises 2 named cases. Examples include “sentence boundaries and a pinned interval paginate without changing paragraph identity or formatting” and “unfinished sentences use each available line and a wide block clears both columns”.

- Uses or references [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (imports)

<a id="file-desktop-canvas-layout-guides-mjs"></a>

**[guides.mjs](../desktop/canvas/layout/guides.mjs)** — Alignment on a page: the lines the page and the other nodes offer (edges and middles), and a moved or sized node drawn to one when it comes within `SNAP` pixels (`lines`, `snapMove`, `snapSide`, `within`). Works in pixels of the page as drawn; the window draws the guides.

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [canvas/layout/guides.test.mjs](#file-desktop-canvas-layout-guides-test-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-layout-guides-test-mjs"></a>

**[guides.test.mjs](../desktop/canvas/layout/guides.test.mjs)** — Exercises 4 named cases. Examples include “a node let go near the middle of the page is in the middle, and the guide says so” and “a node let go near another shares its edge, its middle or its top”.

- Uses or references [canvas/layout/guides.mjs](#file-desktop-canvas-layout-guides-mjs) (imports)

<a id="file-desktop-canvas-layout-layout-cjs"></a>

**[layout.cjs](../desktop/canvas/layout/layout.cjs)** — Validates panel descriptions and registers workspace operations for panel layout.

- Uses or references [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (imports)
- Referenced by [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (imports) · [canvas/layout/panel-layout.test.cjs](#file-desktop-canvas-layout-panel-layout-test-cjs) (imports) · [widgets/widget-actions.test.cjs](#file-desktop-widgets-widget-actions-test-cjs) (imports) · [widgets/widget-rows.test.cjs](#file-desktop-widgets-widget-rows-test-cjs) (imports) · [widgets/widgets-create.test.cjs](#file-desktop-widgets-widgets-create-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-canvas-layout-layout-css"></a>

**[layout.css](../desktop/canvas/layout/layout.css)** — Defines the geometry of page columns, panel placement and associated editor controls.

- Referenced by [app/window/index.html](#file-desktop-app-window-index-html) (loads)

<a id="file-desktop-canvas-layout-layout-mjs"></a>

**[layout.mjs](../desktop/canvas/layout/layout.mjs)** — Layout containers: how wide a panel is in columns, how its size and padding are painted, and how the workspace's container settings (page width and margin, column gap and padding) are applied to the canvas.

- Uses or references [canvas/layout/scale.mjs](#file-desktop-canvas-layout-scale-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [canvas/layout/layout.test.mjs](#file-desktop-canvas-layout-layout-test-mjs) (imports) · [canvas/views/outlines.mjs](#file-desktop-canvas-views-outlines-mjs) (imports) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-layout-layout-test-mjs"></a>

**[layout.test.mjs](../desktop/canvas/layout/layout.test.mjs)** — Exercises 7 named cases. Examples include “a panel spans what it asks for, within the layout” and “a dragged width snaps to whole columns at the half-way point”.

- Uses or references [canvas/layout/layout.mjs](#file-desktop-canvas-layout-layout-mjs) (imports)
- Referenced by [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-canvas-layout-page-reference-cjs"></a>

**[page-reference.cjs](../desktop/canvas/layout/page-reference.cjs)** — Resolves numbered pages and block IDs against a captured chapter revision and measured view.

- Uses or references [canvas/blocks/tables.cjs](#file-desktop-canvas-blocks-tables-cjs) (imports) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (calls read.page) · [canvas/layout/page-reference.test.cjs](#file-desktop-canvas-layout-page-reference-test-cjs) (imports) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls read.block, calls read.page) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (calls read.block) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-canvas-layout-page-reference-test-cjs"></a>

**[page-reference.test.cjs](../desktop/canvas/layout/page-reference.test.cjs)** — Exercises 1 named cases. Examples include “rendered columns interleave content and panels, count spans once, and keep pins separate”.

- Uses or references [canvas/layout/page-reference.cjs](#file-desktop-canvas-layout-page-reference-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-layout-panel-layout-cjs"></a>

**[panel-layout.cjs](../desktop/canvas/layout/panel-layout.cjs)** — Where a panel sits and how big it is, kept in its placement: the column it starts in, how many columns it spans (1 or 2, snapped by the user's resize handle), its vertical offset, and the height and inner padding the user set with Ctrl+scroll.

- Uses or references [canvas/layout/canvas-places.cjs](#file-desktop-canvas-layout-canvas-places-cjs) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (calls canvas.placePanel, imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (imports) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (imports) · [canvas/layout/layout.cjs](#file-desktop-canvas-layout-layout-cjs) (imports) · [canvas/layout/panel-layout.test.cjs](#file-desktop-canvas-layout-panel-layout-test-cjs) (imports) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (calls panel.arrange) · [test/editing-check.cjs](#file-desktop-test-editing-check-cjs) (calls canvas.pin) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls panel.arrange) · [test/layout-check.cjs](#file-desktop-test-layout-check-cjs) (calls panel.arrange) · [test/libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (calls panel.arrange) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-canvas-layout-panel-layout-test-cjs"></a>

**[panel-layout.test.cjs](../desktop/canvas/layout/panel-layout.test.cjs)** — Exercises 4 named cases. Examples include “placement size fields are checked with named errors” and “a placement patch keeps what it does not name and null clears to automatic”.

- Uses or references [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (imports) · [canvas/layout/layout.cjs](#file-desktop-canvas-layout-layout-cjs) (imports) · [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (imports)
- Referenced by [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-canvas-layout-placements-mjs"></a>

**[placements.mjs](../desktop/canvas/layout/placements.mjs)** — The arithmetic of a move: the nodes of a selection translated together and clamped to the page as a group (`translate`, `unmoved`), and how a node is turned and mirrored (`turnOf`, `turnCss`, `wholeTurn`, `turned`). Where a node may stand is `nodes.mjs`'s to say.

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [canvas/layout/placements.test.mjs](#file-desktop-canvas-layout-placements-test-mjs) (imports) · [canvas/views/moves.mjs](#file-desktop-canvas-views-moves-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-layout-placements-test-mjs"></a>

**[placements.test.mjs](../desktop/canvas/layout/placements.test.mjs)** — Exercises 3 named cases. Examples include “a selection moves as one: the others keep their places beside the one grabbed” and “a move is clamped as a group: nothing leaves the page, nothing changes its size”.

- Uses or references [canvas/layout/placements.mjs](#file-desktop-canvas-layout-placements-mjs) (imports)

<a id="file-desktop-canvas-layout-scale-mjs"></a>

**[scale.mjs](../desktop/canvas/layout/scale.mjs)** — The page has a fixed size and the window scales it (docs/plan-flowing-text.md, "a fixed page"): the canvas is laid out at its own size and drawn with a transform, so what is on a page does not depend on the window. Layout lengths (offsetTop, clientWidth, the heights the layout keeps) are in the page's own pixels; what the browser reports of the screen (getBoundingClientRect, a

- Uses or references [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [canvas/blocks/page-blocks.mjs](#file-desktop-canvas-blocks-page-blocks-mjs) (imports) · [canvas/layout/layout.mjs](#file-desktop-canvas-layout-layout-mjs) (imports) · [canvas/views/moves.mjs](#file-desktop-canvas-views-moves-mjs) (imports) · [canvas/views/outlines.mjs](#file-desktop-canvas-views-outlines-mjs) (imports)

<a id="file-desktop-canvas-layout-templates-mjs"></a>

**[templates.mjs](../desktop/canvas/layout/templates.mjs)** — Design templates: where a page's text blocks stand and how each is set, with nothing written in them. A template is laid out on sheets of a ratio and fitted to the canvas when a page is made from it (`resolve`, `pageFromTemplate`); the app has built-in ones (`BUILT_IN`) and the user saves more from a page (`templateOfPage`), kept in the book.

- Uses or references [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)
- Referenced by [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (imports) · [canvas/editing/canvas-write.test.cjs](#file-desktop-canvas-editing-canvas-write-test-cjs) (imports)

### desktop/canvas/search

<a id="file-desktop-canvas-search-query-cjs"></a>

**[query.cjs](../desktop/canvas/search/query.cjs)** — Matches canvas passages and placed panels in the selected book, chapter or page.

- Uses or references [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports) · [canvas/layout/canvas-places.cjs](#file-desktop-canvas-layout-canvas-places-cjs) (imports)
- Referenced by [books/books-commands.test.cjs](#file-desktop-books-books-commands-test-cjs) (calls canvas.search) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (calls canvas.search) · [books/library.test.cjs](#file-desktop-books-library-test-cjs) (calls canvas.search) · [canvas/blocks/text-colours.test.cjs](#file-desktop-canvas-blocks-text-colours-test-cjs) (calls canvas.search) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (imports) · [canvas/editing/canvas-write.test.cjs](#file-desktop-canvas-editing-canvas-write-test-cjs) (calls canvas.search) · [canvas/search/search.mjs](#file-desktop-canvas-search-search-mjs) (calls canvas.search) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls canvas.search) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-search-search-mjs"></a>

**[search.mjs](../desktop/canvas/search/search.mjs)** — Workspace search: Ctrl+F (Cmd+F) opens a bar over the page and finds text on every page, headings and body alike, through the host's canvas.search; choosing a result opens its page through canvas.goto, which scrolls to the block and highlights it.

- Uses or references [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.goto) · [canvas/search/query.cjs](#file-desktop-canvas-search-query-cjs) (calls canvas.search) · [ui/keys.mjs](#file-desktop-ui-keys-mjs) (imports) · [ui/scrollbar.mjs](#file-desktop-ui-scrollbar-mjs) (imports) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

### desktop/canvas/views

<a id="file-desktop-canvas-views-canvas-css"></a>

**[canvas.css](../desktop/canvas/views/canvas.css)** — Styles the page editor, canvas controls, panels and other visible workspace surfaces.

- Referenced by [app/window/index.html](#file-desktop-app-window-index-html) (loads) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-canvas-views-drag-mjs"></a>

**[drag.mjs](../desktop/canvas/views/drag.mjs)** — Moving things by dragging, one mechanism for all of them.

- Uses or references [ui/keys.mjs](#file-desktop-ui-keys-mjs) (imports)
- Referenced by [canvas/views/drag.test.mjs](#file-desktop-canvas-views-drag-test-mjs) (imports) · [canvas/views/moves.mjs](#file-desktop-canvas-views-moves-mjs) (imports)

<a id="file-desktop-canvas-views-drag-test-mjs"></a>

**[drag.test.mjs](../desktop/canvas/views/drag.test.mjs)** — Exercises 9 named cases. Examples include “insertionIndex: before the box whose middle the point is above, along a column” and “insertionIndex: along a row that wraps, in the row the point is in or nearest to”.

- Uses or references [canvas/views/drag.mjs](#file-desktop-canvas-views-drag-mjs) (imports)

<a id="file-desktop-canvas-views-edges-mjs"></a>

**[edges.mjs](../desktop/canvas/views/edges.mjs)** — Resizing a block by its sides and scaling it by its bottom-right corner, on a selected block or with the layout key held. A side dragged sets the width only, drawn to a line near it, with a preview that marks a width that would not fit; the corner scales the box and what it holds. What is selected with it changes by as much.

- Uses or references [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports) · [ui/keys.mjs](#file-desktop-ui-keys-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-views-moves-mjs"></a>

**[moves.mjs](../desktop/canvas/views/moves.mjs)** — Connects drag interactions to block, panel, page and chapter moves.

- Uses or references [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (calls chapter.move, calls page.move) · [books/chapters.mjs](#file-desktop-books-chapters-mjs) (imports) · [canvas/blocks/document.mjs](#file-desktop-canvas-blocks-document-mjs) (imports) · [canvas/layout/scale.mjs](#file-desktop-canvas-layout-scale-mjs) (imports) · [canvas/views/drag.mjs](#file-desktop-canvas-views-drag-mjs) (imports) · [ui/keys.mjs](#file-desktop-ui-keys-mjs) (imports) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports) · [canvas/layout/placements.mjs](#file-desktop-canvas-layout-placements-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-views-node-selection-mjs"></a>

**[node-selection.mjs](../desktop/canvas/views/node-selection.mjs)** — The nodes selected on the canvas, to move, resize, turn and delete together: a drag that begins on bare page draws a rectangle that selects the nodes it touches, Shift and a click adds or removes a node, and a plain click elsewhere or Esc lets go. Marks what is selected (`data-selected`).

- Uses or references [ui/keys.mjs](#file-desktop-ui-keys-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports)

<a id="file-desktop-canvas-views-outlines-mjs"></a>

**[outlines.mjs](../desktop/canvas/views/outlines.mjs)** — Holding Ctrl shows the canvas's layout containers: the page area, the columns with the gaps between them, and the panels; and what can be moved by Ctrl-dragging it (blocks, panel headers, page numbers, chapters in the chapter list; drag.mjs, moves.mjs) shows it can be grabbed.

- Uses or references [canvas/layout/layout.mjs](#file-desktop-canvas-layout-layout-mjs) (imports) · [canvas/layout/scale.mjs](#file-desktop-canvas-layout-scale-mjs) (imports) · [ui/keys.mjs](#file-desktop-ui-keys-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports)

<a id="file-desktop-canvas-views-page-wheel-mjs"></a>

**[page-wheel.mjs](../desktop/canvas/views/page-wheel.mjs)** — Turning pages with the wheel: over a part of the page that does not scroll, a wheel notch down goes to the next page and a notch up to the one before.

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [canvas/views/page-wheel.test.mjs](#file-desktop-canvas-views-page-wheel-test-mjs) (imports)

<a id="file-desktop-canvas-views-page-wheel-test-mjs"></a>

**[page-wheel.test.mjs](../desktop/canvas/views/page-wheel.test.mjs)** — Exercises 5 named cases. Examples include “one mouse notch turns one page, either way” and “a trackpad swipe turns one page: small deltas add up, and its inertia turns no more”.

- Uses or references [canvas/views/page-wheel.mjs](#file-desktop-canvas-views-page-wheel-mjs) (imports)

<a id="file-desktop-canvas-views-panels-mjs"></a>

**[panels.mjs](../desktop/canvas/views/panels.mjs)** — Builds the panels displayed on a page and connects their views to source updates.

- Uses or references [agents/helpers/assignments.cjs](#file-desktop-agents-helpers-assignments-cjs) (calls agent.status) · [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports) · [browser/address.mjs](#file-desktop-browser-address-mjs) (imports) · [browser/browser-recordings.cjs](#file-desktop-browser-browser-recordings-cjs) (calls browser.record) · [browser/session-commands.cjs](#file-desktop-browser-session-commands-cjs) (calls browser.bounds, calls browser.console, calls browser.credentials, calls browser.network, calls browser.open, calls browser.sessions, calls browser.signIn) · [canvas/blocks/lists.mjs](#file-desktop-canvas-blocks-lists-mjs) (imports) · [canvas/layout/layout.mjs](#file-desktop-canvas-layout-layout-mjs) (imports) · [shell/shell.cjs](#file-desktop-shell-shell-cjs) (calls shell.decide, calls shell.keep, calls shell.resize, calls shell.stop, calls shell.view, calls shell.write) · [shell/terminal-commands.cjs](#file-desktop-shell-terminal-commands-cjs) (calls terminal.open, calls terminal.read, calls terminal.resize, calls terminal.stop, calls terminal.write) · [sources/projection.mjs](#file-desktop-sources-projection-mjs) (imports) · [sources/queries.cjs](#file-desktop-sources-queries-cjs) (calls sources.list, calls sources.snapshot) · [sources/subscriptions.mjs](#file-desktop-sources-subscriptions-mjs) (imports) · [ui/scrollbar.mjs](#file-desktop-ui-scrollbar-mjs) (imports) · [ui/theme.mjs](#file-desktop-ui-theme-mjs) (imports) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-views-settle-mjs"></a>

**[settle.mjs](../desktop/canvas/views/settle.mjs)** — What the window does when the host refuses a save for a reason other than a newer revision (a document the host will not take as it is).

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [canvas/views/settle.test.mjs](#file-desktop-canvas-views-settle-test-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-canvas-views-settle-test-mjs"></a>

**[settle.test.mjs](../desktop/canvas/views/settle.test.mjs)** — Exercises 4 named cases. Examples include “each waiting change is saved on its own: what the host takes is kept, what it refuses is given up” and “a change saved by somebody else in between is kept, and the waiting change goes on top of it”.

- Uses or references [canvas/views/settle.mjs](#file-desktop-canvas-views-settle-mjs) (imports)

### desktop/dev

[check.cjs](../desktop/dev/check.cjs) launches the selected Electron check with isolated workspace state.

<a id="file-desktop-dev-measure-prompt-cache-cjs"></a>

**[measure-prompt-cache.cjs](../desktop/dev/measure-prompt-cache.cjs)** — Measures provider-side prompt caching through a tool-loop task on an OpenAI-compatible endpoint.

- Uses or references [agents/providers/cache-metrics.cjs](#file-desktop-agents-providers-cache-metrics-cjs) (imports) · [agents/providers/endpoint-cache.cjs](#file-desktop-agents-providers-endpoint-cache-cjs) (imports) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (imports) · [test/fake-cache-endpoint.cjs](#file-desktop-test-fake-cache-endpoint-cjs) (imports)
- Read or invoked by Developer running the utility.

<a id="file-desktop-dev-measure-startup-cache-cjs"></a>

**[measure-startup-cache.cjs](../desktop/dev/measure-startup-cache.cjs)** — Measures prompt reuse at voice and helper startup on the signed-in Codex route: a cold start, a quick reconnect, a restart after a call was cut off, and a later restart, through Adam's own voice backend (voice/codex-backend.cjs) and the renderer's own WebRTC call (renderer/media.mjs).

- Uses or references [agents/memory/voice-memory.cjs](#file-desktop-agents-memory-voice-memory-cjs) (imports) · [agents/providers/cache-metrics.cjs](#file-desktop-agents-providers-cache-metrics-cjs) (imports) · [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (imports) · [agents/voice/codex.cjs](#file-desktop-agents-voice-codex-cjs) (imports) · [agents/voice/media.mjs](#file-desktop-agents-voice-media-mjs) (resolves)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)
- Read or invoked by Developer running the utility.

<a id="file-desktop-dev-readme-media-cjs"></a>

**[readme-media.cjs](../desktop/dev/readme-media.cjs)** — Records the animations in the README from the running app: the voice card through a call, widgets and live panels arriving on a page, and scripted widgets drawn and handled with the pointer.

- Uses or references [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (calls workspace.config, calls workspace.configure) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.write, calls page.new, calls page.show, calls panel.close, calls panel.open) · [shell/shell.cjs](#file-desktop-shell-shell-cjs) (calls shell.run) · [sources/connectors/connections.cjs](#file-desktop-sources-connectors-connections-cjs) (calls connections.connect, calls connections.disconnect, calls connections.list) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.close, calls widget.create, calls widget.set)
- Referenced by [README.md](#file-readme-md) (links) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Developer running the utility.

<a id="file-desktop-dev-structure-baseline-cjs"></a>

**[structure-baseline.cjs](../desktop/dev/structure-baseline.cjs)** — Captures and compares command descriptors, callers, guide topics and saved-book fixtures.

- Uses or references [agents/voice/voice-tools.cjs](#file-desktop-agents-voice-voice-tools-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/book-crypto.cjs](#file-desktop-books-book-crypto-cjs) (imports) · [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (calls chapter.open) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read) · [integrations/sharing.cjs](#file-desktop-integrations-sharing-cjs) (calls sharing.addClient, calls sharing.setScope) · [package.json](#file-package-json) (imports)
- Referenced by [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

### desktop/dev/icon

<a id="file-desktop-dev-icon-adam-app-png"></a>

**[adam-app.png](../desktop/dev/icon/adam-app.png)** — Rendered application tile used as a branding asset.


<a id="file-desktop-dev-icon-adam-mark-dark-ink-png"></a>

**[adam-mark-dark-ink.png](../desktop/dev/icon/adam-mark-dark-ink.png)** — Dark standalone Adam mark.


<a id="file-desktop-dev-icon-adam-mark-png"></a>

**[adam-mark.png](../desktop/dev/icon/adam-mark.png)** — Light standalone Adam mark.


<a id="file-desktop-dev-icon-make-icon-py"></a>

**[make-icon.py](../desktop/dev/icon/make-icon.py)** — Processes the original artwork into light and dark marks, an application tile, PNG sizes and a Windows icon.

- Read or invoked by Developer running the utility.

<a id="file-desktop-dev-icon-source-png"></a>

**[source.png](../desktop/dev/icon/source.png)** — Original artwork supplied to the icon generator.


### desktop/docs

<a id="file-desktop-docs-helper-branching-md"></a>

**[helper-branching.md](../desktop/docs/helper-branching.md)** — Investigation of 8 December 2026, using Codex CLI 0.174.0 with GPT-6.2 Astra and Claude Code 2.1.335 with Sonnet 5.5.

- Uses or references [agents/memory/voice-memory.cjs](#file-desktop-agents-memory-voice-memory-cjs) (links) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (links) · [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (links) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (links) · [docs/helper-branching-evidence/adam.jsonl](#file-desktop-docs-helper-branching-evidence-adam-jsonl) (links) · [docs/helper-branching-evidence/claude.jsonl](#file-desktop-docs-helper-branching-evidence-claude-jsonl) (links) · [docs/helper-branching-evidence/codex.jsonl](#file-desktop-docs-helper-branching-evidence-codex-jsonl) (links) · [docs/helper-branching-evidence/disk.py](#file-desktop-docs-helper-branching-evidence-disk-py) (links) · [docs/helper-branching-evidence/growing.py](#file-desktop-docs-helper-branching-evidence-growing-py) (links) · [docs/helper-branching-evidence/leaf.py](#file-desktop-docs-helper-branching-evidence-leaf-py) (links) · [docs/helper-branching-evidence/probe.py](#file-desktop-docs-helper-branching-evidence-probe-py) (links) · [native/adam-realtime/src/client.rs](#file-desktop-native-adam-realtime-src-client-rs) (links)

<a id="file-desktop-docs-plan-embed-codex-realtime-md"></a>

**[plan-embed-codex-realtime.md](../desktop/docs/plan-embed-codex-realtime.md)** — Goal: stop spawning the stock `codex` binary for the voice call. Instead vendor a


<a id="file-desktop-docs-plan-flowing-text-md"></a>

**[plan-flowing-text.md](../desktop/docs/plan-flowing-text.md)** — Written 2026-12-07. Steps 1 and 2 are built, the storage half of step 3, and the window's half of step 4; each says below what it did and what it left.


### desktop/docs/helper-branching-evidence

<a id="file-desktop-docs-helper-branching-evidence-adam-cjs"></a>

**[adam.cjs](../desktop/docs/helper-branching-evidence/adam.cjs)** — Exercise the main checkout's provider adapter with a stable synthetic MCP server.

- Uses or references [docs/helper-branching-evidence/adam.jsonl](#file-desktop-docs-helper-branching-evidence-adam-jsonl) (resolves)

<a id="file-desktop-docs-helper-branching-evidence-adam-jsonl"></a>

**[adam.jsonl](../desktop/docs/helper-branching-evidence/adam.jsonl)** — adam.jsonl

- Referenced by [docs/helper-branching-evidence/adam.cjs](#file-desktop-docs-helper-branching-evidence-adam-cjs) (resolves) · [docs/helper-branching.md](#file-desktop-docs-helper-branching-md) (links)

<a id="file-desktop-docs-helper-branching-evidence-claude-jsonl"></a>

**[claude.jsonl](../desktop/docs/helper-branching-evidence/claude.jsonl)** — claude.jsonl

- Referenced by [docs/helper-branching.md](#file-desktop-docs-helper-branching-md) (links)

<a id="file-desktop-docs-helper-branching-evidence-codex-jsonl"></a>

**[codex.jsonl](../desktop/docs/helper-branching-evidence/codex.jsonl)** — codex.jsonl

- Referenced by [docs/helper-branching.md](#file-desktop-docs-helper-branching-md) (links)

<a id="file-desktop-docs-helper-branching-evidence-disk-py"></a>

**[disk.py](../desktop/docs/helper-branching-evidence/disk.py)** — disk.py

- Referenced by [docs/helper-branching.md](#file-desktop-docs-helper-branching-md) (links)

<a id="file-desktop-docs-helper-branching-evidence-growing-py"></a>

**[growing.py](../desktop/docs/helper-branching-evidence/growing.py)** — growing.py

- Referenced by [docs/helper-branching.md](#file-desktop-docs-helper-branching-md) (links)

<a id="file-desktop-docs-helper-branching-evidence-leaf-py"></a>

**[leaf.py](../desktop/docs/helper-branching-evidence/leaf.py)** — leaf.py

- Referenced by [docs/helper-branching.md](#file-desktop-docs-helper-branching-md) (links)

<a id="file-desktop-docs-helper-branching-evidence-probe-py"></a>

**[probe.py](../desktop/docs/helper-branching-evidence/probe.py)** — probe.py

- Referenced by [docs/helper-branching.md](#file-desktop-docs-helper-branching-md) (links)

### desktop/guide

<a id="file-desktop-guide-access-md"></a>

**[access.md](../desktop/guide/access.md)** — Finding out what you can do. Ask the workspace what you hold and what is permitted before you try, and read refusals for what they say.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-apis-md"></a>

**[apis.md](../desktop/guide/apis.md)** — API contracts and utilities. A recorded workflow can become an API contract and reusable utilities that run with a saved credential, once the user approves them.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-books-md"></a>

**[books.md](../desktop/guide/books.md)** — Books. A book is the whole workspace in one file; agents can list and rename, and everything else about books is the user's.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-browser-md"></a>

**[browser.md](../desktop/guide/browser.md)** — The embedded browser. A browser panel shows a web page inside Adam; agents can read the page and its traffic, sign in with a saved login, and record a workflow the user carries out.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-chapters-and-pages-md"></a>

**[chapters-and-pages.md](../desktop/guide/chapters-and-pages.md)** — Chapters and pages. A book is chapters, and a chapter is numbered pages; these tools list, open, create and move them, and turn the pages of the chapter showing.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-commands-md"></a>

**[commands.md](../desktop/guide/commands.md)** — Running commands. An agent runs a local command with `shell.run`; it appears in a shell widget on the page, where the user sees it, approves it if asked, and can stop it.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-dispatch-md"></a>

**[dispatch.md](../desktop/guide/dispatch.md)** — Dispatching work to helpers. Longer work is handed to a helper: a background run with its own tools that reports back when it ends.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-export-md"></a>

**[export.md](../desktop/guide/export.md)** — Export. A page, a chapter or the whole book can be saved as Markdown, standalone HTML or PDF.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-guide-cjs"></a>

**[guide.cjs](../desktop/guide/guide.cjs)** — The guide: how Adam works and how to do things in it, as Markdown files in desktop/guide/, one per topic.

- Uses or references [guide/access.md](#file-desktop-guide-access-md) (serves topic) · [guide/apis.md](#file-desktop-guide-apis-md) (serves topic) · [guide/books.md](#file-desktop-guide-books-md) (serves topic) · [guide/browser.md](#file-desktop-guide-browser-md) (serves topic) · [guide/chapters-and-pages.md](#file-desktop-guide-chapters-and-pages-md) (serves topic) · [guide/commands.md](#file-desktop-guide-commands-md) (serves topic) · [guide/dispatch.md](#file-desktop-guide-dispatch-md) (serves topic) · [guide/export.md](#file-desktop-guide-export-md) (serves topic) · [guide/index.md](#file-desktop-guide-index-md) (serves topic) · [guide/keys-and-gestures.md](#file-desktop-guide-keys-and-gestures-md) (serves topic) · [guide/mcp-and-sharing.md](#file-desktop-guide-mcp-and-sharing-md) (serves topic) · [guide/memory-and-context.md](#file-desktop-guide-memory-and-context-md) (serves topic) · [guide/models.md](#file-desktop-guide-models-md) (serves topic) · [guide/overview.md](#file-desktop-guide-overview-md) (serves topic) · [guide/panels.md](#file-desktop-guide-panels-md) (serves topic) · [guide/reading.md](#file-desktop-guide-reading-md) (serves topic) · [guide/secrets.md](#file-desktop-guide-secrets-md) (serves topic) · [guide/sources.md](#file-desktop-guide-sources-md) (serves topic) · [guide/themes.md](#file-desktop-guide-themes-md) (serves topic) · [guide/triggers-and-schedules.md](#file-desktop-guide-triggers-and-schedules-md) (serves topic) · [guide/troubleshooting.md](#file-desktop-guide-troubleshooting-md) (serves topic) · [guide/tutorial.md](#file-desktop-guide-tutorial-md) (serves topic) · [guide/user-only.md](#file-desktop-guide-user-only-md) (serves topic) · [guide/widget-libraries.md](#file-desktop-guide-widget-libraries-md) (serves topic) · [guide/widget-scripts.md](#file-desktop-guide-widget-scripts-md) (serves topic) · [guide/widgets.md](#file-desktop-guide-widgets-md) (serves topic) · [guide/writing.md](#file-desktop-guide-writing-md) (serves topic)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [guide/guide.test.cjs](#file-desktop-guide-guide-test-cjs) (imports) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (calls guide.list, calls guide.read) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-guide-guide-test-cjs"></a>

**[guide.test.cjs](../desktop/guide/guide.test.cjs)** — Exercises 2 named cases. Examples include “the guide lists its topics with title and summary, reads one, and names the topics when asked for one it lacks” and “the guide that ships has an index and a tutorial, and every topic has a title and a summary”.

- Uses or references [guide/guide.cjs](#file-desktop-guide-guide-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-guide-index-md"></a>

**[index.md](../desktop/guide/index.md)** — Guide index. The topics of the Adam guide, each with what it covers; read one with `guide.read { topic }`.

- Referenced by [README.md](#file-readme-md) (links) · [README.md](#file-desktop-readme-md) (links) · [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-keys-and-gestures-md"></a>

**[keys-and-gestures.md](../desktop/guide/keys-and-gestures.md)** — Keys and gestures. Everything the user does with the mouse and keyboard in the window: turning pages, writing, moving things, menus and shortcuts.

- Referenced by [README.md](#file-readme-md) (links) · [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-mcp-and-sharing-md"></a>

**[mcp-and-sharing.md](../desktop/guide/mcp-and-sharing.md)** — MCP servers and sharing. Adam can use the tools of external MCP servers the user connected, and can share parts of the workspace with other programs the user named.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-memory-and-context-md"></a>

**[memory-and-context.md](../desktop/guide/memory-and-context.md)** — Memory and context. The voice assistant keeps notes and the conversation across calls, and the user can link files and folders to the conversation.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-models-md"></a>

**[models.md](../desktop/guide/models.md)** — Models. Which model does what, and what the user needs for each to work.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-overview-md"></a>

**[overview.md](../desktop/guide/overview.md)** — What Adam is. Adam is a book of pages with a voice assistant and background helpers that read, write and act on it.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-panels-md"></a>

**[panels.md](../desktop/guide/panels.md)** — Panels. A panel is a live box on a page: a source list, a browser, a terminal, a command or a widget.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-reading-md"></a>

**[reading.md](../desktop/guide/reading.md)** — Reading the canvas. How to see what is on the pages, what the user has selected, and where things are.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-secrets-md"></a>

**[secrets.md](../desktop/guide/secrets.md)** — The Secrets Wallet. Credentials are kept in the book's wallet; agents refer to them by name and never see a value.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-sources-md"></a>

**[sources.md](../desktop/guide/sources.md)** — Sources. A source is a live set of entries (files, Git status, running work, a feed, a mailbox) that panels show and agents can read, search and watch.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-themes-md"></a>

**[themes.md](../desktop/guide/themes.md)** — Appearance and themes. The look of the book is a setting of the book: type, spacing, density and a theme, changed live.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-triggers-and-schedules-md"></a>

**[triggers-and-schedules.md](../desktop/guide/triggers-and-schedules.md)** — Triggers and schedules. Work can start by itself: when a connected source changes (a trigger) or at a time (a schedule).

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-troubleshooting-md"></a>

**[troubleshooting.md](../desktop/guide/troubleshooting.md)** — When something fails. What the common errors mean and what to do next, for agents and for the user.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-tutorial-md"></a>

**[tutorial.md](../desktop/guide/tutorial.md)** — Tutorial: a first session. A walk through one sitting with Adam: a call, a page, a widget, a command, a chapter and a protected book.

- Referenced by [README.md](#file-readme-md) (links) · [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-user-only-md"></a>

**[user-only.md](../desktop/guide/user-only.md)** — What only the user can do. The actions no agent has a tool for, and where the user does each.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-widget-libraries-md"></a>

**[widget-libraries.md](../desktop/guide/widget-libraries.md)** — Widget libraries. Scripted widgets can use external libraries (charts, diagrams) that the user has approved once and that Adam then serves from the book.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-widget-scripts-md"></a>

**[widget-scripts.md](../desktop/guide/widget-scripts.md)** — Widget scripts. An html element of a widget can carry a script that draws freely and talks to the workspace through the `adam` object.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-widgets-md"></a>

**[widgets.md](../desktop/guide/widgets.md)** — Widgets. A widget is a panel you compose from elements: text, fields, choices, tables, progress, buttons and drawings, with live state the user and agents both change.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

<a id="file-desktop-guide-writing-md"></a>

**[writing.md](../desktop/guide/writing.md)** — Writing on the canvas. Text goes onto a page as Markdown, as a block with a place of its own; blocks can then be revised, replaced, erased, placed and moved by id.

- Referenced by [guide/guide.cjs](#file-desktop-guide-guide-cjs) (serves topic) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the in-app guide.

### desktop/integrations

<a id="file-desktop-integrations-adam-call-cjs"></a>

**[adam-call.cjs](../desktop/integrations/adam-call.cjs)** — Command-line client for submitting a workspace tool call to the running app.

- Uses or references [integrations/mcp-client.cjs](#file-desktop-integrations-mcp-client-cjs) (resolves)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (resolves) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)
- Read or invoked by Connector authors and scripts calling a running workspace.

<a id="file-desktop-integrations-ahp-client-cjs"></a>

**[ahp-client.cjs](../desktop/integrations/ahp-client.cjs)** — Starts the stdio bridge in AHP mode.

- Uses or references [integrations/stdio-client.cjs](#file-desktop-integrations-stdio-client-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)
- Read or invoked by External AHP clients using stdio.

<a id="file-desktop-integrations-ahp-follow-cjs"></a>

**[ahp-follow.cjs](../desktop/integrations/ahp-follow.cjs)** — Following the sessions of another AHP host: Adam as a client of a host that is not itself (Harness2's per-repository host, another agent host that speaks AHP 1.0.0 over a local socket).

- Uses or references [sources/session-events.js](#file-desktop-sources-session-events-js) (imports)
- Referenced by [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (calls sessions.host.add, calls sessions.host.remove, calls sessions.host.wake, calls sessions.hosts) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/editing/canvas-updated.test.cjs](#file-desktop-canvas-editing-canvas-updated-test-cjs) (calls sessions.hosts) · [integrations/ahp-follow.test.cjs](#file-desktop-integrations-ahp-follow-test-cjs) (imports) · [test/sessions-check.cjs](#file-desktop-test-sessions-check-cjs) (calls sessions.host.add, calls sessions.host.remove, calls sessions.host.wake, calls sessions.hosts) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-integrations-ahp-follow-test-cjs"></a>

**[ahp-follow.test.cjs](../desktop/integrations/ahp-follow.test.cjs)** — Exercises 4 named cases. Examples include “another host's sessions are followed: its actions are told as session signals, once” and “followed hosts are kept with the book, journaled with the host's name and listed as processes”.

- Uses or references [integrations/ahp-follow.cjs](#file-desktop-integrations-ahp-follow-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-integrations-local-api-cjs"></a>

**[local-api.cjs](../desktop/integrations/local-api.cjs)** — Serves workspace requests over local IPC for clients running outside the Electron window.

- Uses or references [agents/helpers/agents.cjs](#file-desktop-agents-helpers-agents-cjs) (imports) · [package.json](#file-desktop-package-json) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports)
- Referenced by [agents/helpers/agents.test.cjs](#file-desktop-agents-helpers-agents-test-cjs) (imports) · [agents/helpers/session-view.test.cjs](#file-desktop-agents-helpers-session-view-test-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [integrations/local-api.test.cjs](#file-desktop-integrations-local-api-test-cjs) (imports) · [integrations/sharing.test.cjs](#file-desktop-integrations-sharing-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-integrations-local-api-test-cjs"></a>

**[local-api.test.cjs](../desktop/integrations/local-api.test.cjs)** — Exercises 2 named cases. Examples include “a worker run gets its own MCP attachment with exactly its tools, routed as that run, until revoked” and “the attachment handshake never sends the token, and the bridge stops at an endpoint that cannot prove itself”.

- Uses or references [integrations/local-api.cjs](#file-desktop-integrations-local-api-cjs) (imports) · [integrations/mcp-client.cjs](#file-desktop-integrations-mcp-client-cjs) (resolves) · [integrations/stdio-client.cjs](#file-desktop-integrations-stdio-client-cjs) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-integrations-mcp-client-cjs"></a>

**[mcp-client.cjs](../desktop/integrations/mcp-client.cjs)** — Starts the stdio bridge in MCP mode.

- Uses or references [integrations/stdio-client.cjs](#file-desktop-integrations-stdio-client-cjs) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (resolves) · [integrations/adam-call.cjs](#file-desktop-integrations-adam-call-cjs) (resolves) · [integrations/local-api.test.cjs](#file-desktop-integrations-local-api-test-cjs) (resolves) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (resolves) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)
- Read or invoked by External MCP clients using stdio.

<a id="file-desktop-integrations-mcp-servers-cjs"></a>

**[mcp-servers.cjs](../desktop/integrations/mcp-servers.cjs)** — External MCP servers Adam uses: the user connects them in Settings, MCP.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [package.json](#file-desktop-package-json) (imports) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [integrations/mcp-servers.test.cjs](#file-desktop-integrations-mcp-servers-test-cjs) (calls mcp.call, calls mcp.tools, imports) · [integrations/mcp-settings.mjs](#file-desktop-integrations-mcp-settings-mjs) (calls mcp.add, calls mcp.connect, calls mcp.disconnect, calls mcp.remove, calls mcp.servers, calls mcp.update) · [integrations/sharing.test.cjs](#file-desktop-integrations-sharing-test-cjs) (imports) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (calls mcp.add, calls mcp.call, calls mcp.remove, calls mcp.update) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-integrations-mcp-servers-test-cjs"></a>

**[mcp-servers.test.cjs](../desktop/integrations/mcp-servers.test.cjs)** — Exercises 3 named cases. Examples include “an external stdio MCP server: tools registered under namespaced names, called through the registry with permissions per agent kind” and “live MCP servers are restored at startup; one the user disconnected stays off; a failing one says why”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [integrations/mcp-servers.cjs](#file-desktop-integrations-mcp-servers-cjs) (calls mcp.call, calls mcp.tools, imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-integrations-mcp-settings-mjs"></a>

**[mcp-settings.mjs](../desktop/integrations/mcp-settings.mjs)** — Settings, MCP: the external MCP servers Adam uses, and Settings, Sharing: what Adam itself shares with outside MCP clients and which clients may connect.

- Uses or references [integrations/mcp-servers.cjs](#file-desktop-integrations-mcp-servers-cjs) (calls mcp.add, calls mcp.connect, calls mcp.disconnect, calls mcp.remove, calls mcp.servers, calls mcp.update) · [integrations/sharing.cjs](#file-desktop-integrations-sharing-cjs) (calls sharing.addClient, calls sharing.read, calls sharing.revoke, calls sharing.rotate, calls sharing.setHttp, calls sharing.setScope, calls sharing.updateClient) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports)
- Referenced by [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-integrations-sharing-cjs"></a>

**[sharing.cjs](../desktop/integrations/sharing.cjs)** — What Adam shares with outside MCP clients (another Adam, Claude, ChatGPT through a tunnel, an inspector), and with whom.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (calls sharing.read) · [dev/structure-baseline.cjs](#file-desktop-dev-structure-baseline-cjs) (calls sharing.addClient, calls sharing.setScope) · [integrations/mcp-settings.mjs](#file-desktop-integrations-mcp-settings-mjs) (calls sharing.addClient, calls sharing.read, calls sharing.revoke, calls sharing.rotate, calls sharing.setHttp, calls sharing.setScope, calls sharing.updateClient) · [integrations/sharing.test.cjs](#file-desktop-integrations-sharing-test-cjs) (imports) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (calls sharing.addClient, calls sharing.read, calls sharing.revoke, calls sharing.setHttp, calls sharing.setScope) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-integrations-sharing-test-cjs"></a>

**[sharing.test.cjs](../desktop/integrations/sharing.test.cjs)** — Exercises 3 named cases. Examples include “a new workspace shares nothing; a client gets only its scope inside the workspace's, checked on every call” and “client lifecycle: a revoked or rotated token stops working at once and its connections are cut”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [agents/helpers/agents.cjs](#file-desktop-agents-helpers-agents-cjs) (imports) · [agents/helpers/session-view.cjs](#file-desktop-agents-helpers-session-view-cjs) (imports) · [integrations/local-api.cjs](#file-desktop-integrations-local-api-cjs) (imports) · [integrations/mcp-servers.cjs](#file-desktop-integrations-mcp-servers-cjs) (imports) · [integrations/sharing.cjs](#file-desktop-integrations-sharing-cjs) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-integrations-stdio-client-cjs"></a>

**[stdio-client.cjs](../desktop/integrations/stdio-client.cjs)** — Connect an MCP stdio client to the running app's private local server: a unix socket on Linux, a named pipe on Windows (platform.cjs ipcEndpoint); net.connect speaks both for a path.

- Referenced by [integrations/ahp-client.cjs](#file-desktop-integrations-ahp-client-cjs) (imports) · [integrations/local-api.test.cjs](#file-desktop-integrations-local-api-test-cjs) (imports) · [integrations/mcp-client.cjs](#file-desktop-integrations-mcp-client-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

### desktop/native/adam-realtime

<a id="file-desktop-native-adam-realtime-gitignore"></a>

**[.gitignore](../desktop/native/adam-realtime/.gitignore)** — .gitignore


<a id="file-desktop-native-adam-realtime-cargo-lock"></a>

**[Cargo.lock](../desktop/native/adam-realtime/Cargo.lock)** — Cargo.lock


<a id="file-desktop-native-adam-realtime-cargo-toml"></a>

**[Cargo.toml](../desktop/native/adam-realtime/Cargo.toml)** — Cargo.toml


<a id="file-desktop-native-adam-realtime-build-cjs"></a>

**[build.cjs](../desktop/native/adam-realtime/build.cjs)** — Builds the call module (adam-realtime.node) for a target with cargo, optimized and stripped.

- Referenced by [packaging/packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (imports)

<a id="file-desktop-native-adam-realtime-build-rs"></a>

**[build.rs](../desktop/native/adam-realtime/build.rs)** — build.rs


<a id="file-desktop-native-adam-realtime-rust-toolchain-toml"></a>

**[rust-toolchain.toml](../desktop/native/adam-realtime/rust-toolchain.toml)** — rust-toolchain.toml


### desktop/native/adam-realtime/dev

<a id="file-desktop-native-adam-realtime-dev-live-backend-cjs"></a>

**[live-backend.cjs](../desktop/native/adam-realtime/dev/live-backend.cjs)** — A real call through Adam's voice backend with the module in place of the Codex program, by hand only: electron43 dev/live-backend.cjs [seconds]

- Uses or references [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (resolves)

<a id="file-desktop-native-adam-realtime-dev-live-call-cjs"></a>

**[live-call.cjs](../desktop/native/adam-realtime/dev/live-call.cjs)** — A real call through the addon, by hand only: electron43 dev/live-call.cjs [seconds] Uses the Codex sign-in on this machine. A hidden window is the WebRTC peer (a silent tone for a microphone); the events of the call are printed.


### desktop/native/adam-realtime/src

<a id="file-desktop-native-adam-realtime-src-auth-rs"></a>

**[auth.rs](../desktop/native/adam-realtime/src/auth.rs)** — auth.rs


<a id="file-desktop-native-adam-realtime-src-client-rs"></a>

**[client.rs](../desktop/native/adam-realtime/src/client.rs)** — client.rs

- Referenced by [docs/helper-branching.md](#file-desktop-docs-helper-branching-md) (links)

<a id="file-desktop-native-adam-realtime-src-lib-rs"></a>

**[lib.rs](../desktop/native/adam-realtime/src/lib.rs)** — lib.rs


### desktop/packaging

<a id="file-desktop-packaging-archive-cjs"></a>

**[archive.cjs](../desktop/packaging/archive.cjs)** — Zip and tar.gz with Node's own zlib, so the build needs no archiver package or system zip tool.

- Referenced by [RELEASE.md](#file-desktop-release-md) (links) · [packaging/build.cjs](#file-desktop-packaging-build-cjs) (imports) · [packaging/packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (imports)

<a id="file-desktop-packaging-build-cjs"></a>

**[build.cjs](../desktop/packaging/build.cjs)** — Assembles Linux, Windows and macOS Electron distributions, produces platform archives and writes checksums.

- Uses or references [packaging/archive.cjs](#file-desktop-packaging-archive-cjs) (imports) · [packaging/check-adam.ps1](#file-desktop-packaging-check-adam-ps1) (resolves) · [packaging/icons/adam.ico](#file-desktop-packaging-icons-adam-ico) (resolves) · [packaging/installer.nsi](#file-desktop-packaging-installer-nsi) (resolves) · [packaging/mac.cjs](#file-desktop-packaging-mac-cjs) (imports) · [packaging/release.json](#file-desktop-packaging-release-json) (imports)
- Referenced by [RELEASE.md](#file-desktop-release-md) (links) · [packaging/packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-packaging-check-adam-ps1"></a>

**[check-adam.ps1](../desktop/packaging/check-adam.ps1)** — Runs the Adam release self-check with the package's own executable (no Node needed).

- Referenced by [packaging/build.cjs](#file-desktop-packaging-build-cjs) (resolves)

<a id="file-desktop-packaging-check-installed-voice-cjs"></a>

**[check-installed-voice.cjs](../desktop/packaging/check-installed-voice.cjs)** — Checks an installed Adam's voice backend, run with its own executable: the native call module lists voices when present, else the missing Codex CLI is reported.

- Uses or references [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (resolves)
- Referenced by [.github/workflows/build.yml](#file-github-workflows-build-yml) (runs)

<a id="file-desktop-packaging-file-type-cjs"></a>

**[file-type.cjs](../desktop/packaging/file-type.cjs)** — Registers (or removes) the .librorum file type for the current user, so a double-click on a book file opens it in this Adam: `adam --register-file-type`, `Adam.exe --register-file-type` (and --unregister-file-type).

- Uses or references [packaging/release.json](#file-desktop-packaging-release-json) (imports)
- Referenced by [RELEASE.md](#file-desktop-release-md) (links) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [packaging/packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (imports)

<a id="file-desktop-packaging-installer-nsi"></a>

**[installer.nsi](../desktop/packaging/installer.nsi)** — NSIS script defining Windows installation, shortcuts, file associations and uninstallation.

- Referenced by [packaging/build.cjs](#file-desktop-packaging-build-cjs) (resolves)

<a id="file-desktop-packaging-mac-cjs"></a>

**[mac.cjs](../desktop/packaging/mac.cjs)** — What makes Electron's macOS distribution Adam.app: the bundle's names, its Info.plist, its icon, and its signature.

- Uses or references [packaging/plist.cjs](#file-desktop-packaging-plist-cjs) (imports) · [packaging/release.json](#file-desktop-packaging-release-json) (imports)
- Referenced by [RELEASE.md](#file-desktop-release-md) (links) · [packaging/build.cjs](#file-desktop-packaging-build-cjs) (imports) · [packaging/packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (imports)

<a id="file-desktop-packaging-packaging-test-cjs"></a>

**[packaging.test.cjs](../desktop/packaging/packaging.test.cjs)** — Exercises 16 named cases. Examples include “zip: written archives read back, are byte-identical across runs, and keep Unix modes when asked” and “zip: an entry that climbs out of the destination is refused”.

- Uses or references [native/adam-realtime/build.cjs](#file-desktop-native-adam-realtime-build-cjs) (imports) · [packaging/archive.cjs](#file-desktop-packaging-archive-cjs) (imports) · [packaging/build.cjs](#file-desktop-packaging-build-cjs) (imports) · [packaging/file-type.cjs](#file-desktop-packaging-file-type-cjs) (imports) · [packaging/mac.cjs](#file-desktop-packaging-mac-cjs) (imports) · [packaging/plist.cjs](#file-desktop-packaging-plist-cjs) (imports) · [packaging/release.json](#file-desktop-packaging-release-json) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-packaging-plist-cjs"></a>

**[plist.cjs](../desktop/packaging/plist.cjs)** — Apple's XML property lists, as far as an app bundle's Info.plist uses them: dict, array, string, true, false, integer and real.

- Referenced by [RELEASE.md](#file-desktop-release-md) (links) · [packaging/mac.cjs](#file-desktop-packaging-mac-cjs) (imports) · [packaging/packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (imports)

<a id="file-desktop-packaging-regression-groups-cjs"></a>

**[regression-groups.cjs](../desktop/packaging/regression-groups.cjs)** — The parts of the real-app check a whole run takes, each run with a book and profile of its own.

- Referenced by [dev/check.cjs](../desktop/dev/check.cjs) (imports) · [packaging/self-check.cjs](#file-desktop-packaging-self-check-cjs) (imports)

<a id="file-desktop-packaging-release-json"></a>

**[release.json](../desktop/packaging/release.json)** — Shared product identity, platform executable names and release packaging metadata.

- Referenced by [RELEASE.md](#file-desktop-release-md) (links) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [packaging/build.cjs](#file-desktop-packaging-build-cjs) (imports) · [packaging/file-type.cjs](#file-desktop-packaging-file-type-cjs) (imports) · [packaging/mac.cjs](#file-desktop-packaging-mac-cjs) (imports) · [packaging/packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (imports) · [packaging/self-check.cjs](#file-desktop-packaging-self-check-cjs) (imports)

<a id="file-desktop-packaging-self-check-cjs"></a>

**[self-check.cjs](../desktop/packaging/self-check.cjs)** — The release self-check: runs a packaged Adam's --verify-workspace check on throwaway state and says PASS or FAIL.

- Uses or references [packaging/release.json](#file-desktop-packaging-release-json) (imports)
- Referenced by [RELEASE.md](#file-desktop-release-md) (links) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

### desktop/packaging/icons

<a id="file-desktop-packaging-icons-adam-1024-png"></a>

**[adam-1024.png](../desktop/packaging/icons/adam-1024.png)** — 1024 px raster application icon for packaging.


<a id="file-desktop-packaging-icons-adam-128-png"></a>

**[adam-128.png](../desktop/packaging/icons/adam-128.png)** — 128 px raster application icon for packaging.


<a id="file-desktop-packaging-icons-adam-16-png"></a>

**[adam-16.png](../desktop/packaging/icons/adam-16.png)** — 16 px raster application icon for packaging.


<a id="file-desktop-packaging-icons-adam-256-png"></a>

**[adam-256.png](../desktop/packaging/icons/adam-256.png)** — 256 px raster application icon for packaging.


<a id="file-desktop-packaging-icons-adam-32-png"></a>

**[adam-32.png](../desktop/packaging/icons/adam-32.png)** — 32 px raster application icon for packaging.


<a id="file-desktop-packaging-icons-adam-512-png"></a>

**[adam-512.png](../desktop/packaging/icons/adam-512.png)** — 512 px raster application icon for packaging.


<a id="file-desktop-packaging-icons-adam-64-png"></a>

**[adam-64.png](../desktop/packaging/icons/adam-64.png)** — 64 px raster application icon for packaging.


<a id="file-desktop-packaging-icons-adam-ico"></a>

**[adam.ico](../desktop/packaging/icons/adam.ico)** — Multi-resolution Windows application and installer icon.

- Referenced by [packaging/build.cjs](#file-desktop-packaging-build-cjs) (resolves)

### desktop/runtime

<a id="file-desktop-runtime-platforms-md"></a>

**[PLATFORMS.md](../desktop/runtime/PLATFORMS.md)** — Processes and terminals on Linux and Windows.

- Referenced by [README.md](#file-readme-md) (links) · [README.md](#file-desktop-readme-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-runtime-cancel-cjs"></a>

**[cancel.cjs](../desktop/runtime/cancel.cjs)** — Carries cancellation through asynchronous command handlers and exposes checkpoints for interrupted operations.

- Uses or references [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports)
- Referenced by [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [agents/helpers/agents.cjs](#file-desktop-agents-helpers-agents-cjs) (imports) · [agents/helpers/agents.test.cjs](#file-desktop-agents-helpers-agents-test-cjs) (imports) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (imports) · [runtime/cancel.test.cjs](#file-desktop-runtime-cancel-test-cjs) (imports) · [runtime/platform/posix.cjs](#file-desktop-runtime-platform-posix-cjs) (imports) · [runtime/platform/windows.cjs](#file-desktop-runtime-platform-windows-cjs) (imports) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports) · [runtime/processes.test.cjs](#file-desktop-runtime-processes-test-cjs) (imports) · [runtime/windows.test.mjs](#file-desktop-runtime-windows-test-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-runtime-cancel-test-cjs"></a>

**[cancel.test.cjs](../desktop/runtime/cancel.test.cjs)** — Exercises 1 named cases. Examples include “a timed-out command is stopped by the backend even though its handler ignores the signal”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports)

<a id="file-desktop-runtime-guard-py"></a>

**[guard.py](../desktop/runtime/guard.py)** — The process guard: the kernel's half of the process law (desktop/runtime/processes.cjs).


<a id="file-desktop-runtime-platform-cjs"></a>

**[platform.cjs](../desktop/runtime/platform.cjs)** — The host's platform layer: every question whose answer depends on the operating system, answered in one place, one implementation per platform behind one interface.

- Referenced by [agents/helpers/results.test.cjs](#file-desktop-agents-helpers-results-test-cjs) (imports) · [agents/memory/context-links.cjs](#file-desktop-agents-memory-context-links-cjs) (imports) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (imports) · [agents/providers/models.test.cjs](#file-desktop-agents-providers-models-test-cjs) (imports) · [agents/providers/provider-sessions.cjs](#file-desktop-agents-providers-provider-sessions-cjs) (imports) · [agents/voice/codex.cjs](#file-desktop-agents-voice-codex-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [app/settings.cjs](#file-desktop-app-settings-cjs) (imports) · [app/settings.test.cjs](#file-desktop-app-settings-test-cjs) (imports) · [books/book-portability.test.cjs](#file-desktop-books-book-portability-test-cjs) (imports) · [books/book-session.cjs](#file-desktop-books-book-session-cjs) (imports) · [books/library.cjs](#file-desktop-books-library-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [browser/browser-recordings.test.cjs](#file-desktop-browser-browser-recordings-test-cjs) (imports) · [canvas/editing/canvas-updated.test.cjs](#file-desktop-canvas-editing-canvas-updated-test-cjs) (imports) · [canvas/export/export-window.cjs](#file-desktop-canvas-export-export-window-cjs) (imports) · [integrations/local-api.cjs](#file-desktop-integrations-local-api-cjs) (imports) · [integrations/local-api.test.cjs](#file-desktop-integrations-local-api-test-cjs) (imports) · [integrations/mcp-servers.test.cjs](#file-desktop-integrations-mcp-servers-test-cjs) (imports) · [integrations/sharing.test.cjs](#file-desktop-integrations-sharing-test-cjs) (imports) · [runtime/platform.test.cjs](#file-desktop-runtime-platform-test-cjs) (imports) · [runtime/platform/windows.cjs](#file-desktop-runtime-platform-windows-cjs) (imports) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (imports) · [wallet/wallet.test.cjs](#file-desktop-wallet-wallet-test-cjs) (imports)

<a id="file-desktop-runtime-platform-test-cjs"></a>

**[platform.test.cjs](../desktop/runtime/platform.test.cjs)** — Exercises 14 named cases. Examples include “Windows: npm .cmd shims resolve to the program they run, an .exe as it is, a missing program to null” and “Windows: the shell is ADAM_SHELL, else PowerShell 7, else Windows PowerShell, else cmd.exe”.

- Uses or references [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports)

<a id="file-desktop-runtime-platform-test-mjs"></a>

**[platform.test.mjs](../desktop/runtime/platform.test.mjs)** — Exercises 11 named cases. Examples include “the platform is chosen in one place and has both interfaces” and “Windows arguments survive the C runtime's splitting: spaces, quotes, backslashes, empty ones”.

- Uses or references [runtime/platform/index.cjs](#file-desktop-runtime-platform-index-cjs) (imports) · [runtime/platform/windows-command.cjs](#file-desktop-runtime-platform-windows-command-cjs) (imports) · [runtime/platform/windows.cjs](#file-desktop-runtime-platform-windows-cjs) (imports)

<a id="file-desktop-runtime-processes-cjs"></a>

**[processes.cjs](../desktop/runtime/processes.cjs)** — Starts and owns process trees, propagates cancellation and cleans them up when their owner closes.

- Uses or references [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports) · [runtime/platform/index.cjs](#file-desktop-runtime-platform-index-cjs) (imports)
- Referenced by [README.md](#file-desktop-readme-md) (links) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (imports) · [agents/providers/providers.cjs](#file-desktop-agents-providers-providers-cjs) (imports) · [agents/voice/codex.cjs](#file-desktop-agents-voice-codex-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [integrations/mcp-servers.cjs](#file-desktop-integrations-mcp-servers-cjs) (imports) · [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports) · [runtime/processes.test.cjs](#file-desktop-runtime-processes-test-cjs) (imports, resolves) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (imports) · [runtime/windows.test.mjs](#file-desktop-runtime-windows-test-mjs) (imports) · [shell/command-status.test.cjs](#file-desktop-shell-command-status-test-cjs) (imports) · [shell/shell.test.cjs](#file-desktop-shell-shell-test-cjs) (imports) · [sources/connectors/adapters.js](#file-desktop-sources-connectors-adapters-js) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-runtime-processes-test-cjs"></a>

**[processes.test.cjs](../desktop/runtime/processes.test.cjs)** — Exercises 10 named cases. Examples include “the guard runs here; a tree ends with its owner, grandchildren, nohup and setsid double forks included” and “a command that exits takes what it left in the background with it”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports, resolves) · [runtime/runtime.test.mjs](#file-desktop-runtime-runtime-test-mjs) (resolves)

<a id="file-desktop-runtime-runtime-test-mjs"></a>

**[runtime.test.mjs](../desktop/runtime/runtime.test.mjs)** — Exercises 4 named cases. Examples include “PTY handles measured resize, command echo, bounded replay, and explicit stop” and “stopping a shell ends its whole tree: background jobs, nohup and a setsid double fork”.

- Uses or references [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (imports)
- Referenced by [runtime/processes.test.cjs](#file-desktop-runtime-processes-test-cjs) (resolves) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-runtime-terminal-mjs"></a>

**[terminal.mjs](../desktop/runtime/terminal.mjs)** — Owns terminal sessions and retained output history, forwarding input, resize and shutdown to the platform layer.

- Uses or references [runtime/platform/index.cjs](#file-desktop-runtime-platform-index-cjs) (imports) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports)
- Referenced by [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [canvas/editing/canvas-updated.test.cjs](#file-desktop-canvas-editing-canvas-updated-test-cjs) (imports) · [runtime/runtime.test.mjs](#file-desktop-runtime-runtime-test-mjs) (imports) · [runtime/windows.test.mjs](#file-desktop-runtime-windows-test-mjs) (imports) · [shell/command-status.test.cjs](#file-desktop-shell-command-status-test-cjs) (imports) · [shell/shell.test.cjs](#file-desktop-shell-shell-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-runtime-terminal-py"></a>

**[terminal.py](../desktop/runtime/terminal.py)** — PTY bridge for Linux and macOS.


<a id="file-desktop-runtime-windows-test-mjs"></a>

**[windows.test.mjs](../desktop/runtime/windows.test.mjs)** — Exercises 10 named cases. Examples include “Windows: a tree ends with its owner, detached children and orphans included; one adopted after the end is killed at once” and “Windows: a command that exits takes what it left running with it, and its exit code comes through”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (imports)

### desktop/runtime/platform

<a id="file-desktop-runtime-platform-index-cjs"></a>

**[index.cjs](../desktop/runtime/platform/index.cjs)** — The one place that chooses the operating system's process and terminal layer.

- Uses or references [runtime/platform/posix.cjs](#file-desktop-runtime-platform-posix-cjs) (imports) · [runtime/platform/windows.cjs](#file-desktop-runtime-platform-windows-cjs) (imports)
- Referenced by [runtime/platform.test.mjs](#file-desktop-runtime-platform-test-mjs) (imports) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-runtime-platform-posix-cjs"></a>

**[posix.cjs](../desktop/runtime/platform/posix.cjs)** — The process and terminal layer on Linux and macOS: see index.cjs for the interface and PLATFORMS.md for the reasons.

- Uses or references [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports)
- Referenced by [runtime/platform/index.cjs](#file-desktop-runtime-platform-index-cjs) (imports)

<a id="file-desktop-runtime-platform-windows-command-cjs"></a>

**[windows-command.cjs](../desktop/runtime/platform/windows-command.cjs)** — Windows command lines, executable lookup and environments: pure functions, tested on any system (platform.test.cjs).

- Referenced by [runtime/platform.test.mjs](#file-desktop-runtime-platform-test-mjs) (imports) · [runtime/platform/windows.cjs](#file-desktop-runtime-platform-windows-cjs) (imports)

<a id="file-desktop-runtime-platform-windows-cjs"></a>

**[windows.cjs](../desktop/runtime/platform/windows.cjs)** — The process and terminal layer on Windows: see index.cjs for the interface and PLATFORMS.md for the reasons.

- Uses or references [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (imports) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports) · [runtime/platform/windows-command.cjs](#file-desktop-runtime-platform-windows-command-cjs) (imports)
- Referenced by [runtime/platform.test.mjs](#file-desktop-runtime-platform-test-mjs) (imports) · [runtime/platform/index.cjs](#file-desktop-runtime-platform-index-cjs) (imports)

### desktop/runtime/posix

<a id="file-desktop-runtime-posix-adam-posix-c"></a>

**[adam-posix.c](../desktop/runtime/posix/adam-posix.c)** — adam-posix: the process guard and the pseudoterminal for Linux and macOS, in one program.

- Referenced by [runtime/posix/build.cjs](#file-desktop-runtime-posix-build-cjs) (resolves)

<a id="file-desktop-runtime-posix-build-cjs"></a>

**[build.cjs](../desktop/runtime/posix/build.cjs)** — Builds runtime/posix/adam-posix from adam-posix.c: the process guard and pseudoterminal for Linux and macOS (PLATFORMS.md).

- Uses or references [runtime/posix/adam-posix.c](#file-desktop-runtime-posix-adam-posix-c) (resolves)

### desktop/runtime/win

<a id="file-desktop-runtime-win-adam-win-c"></a>

**[adam-win.c](../desktop/runtime/win/adam-win.c)** — Native Windows helper that owns child process trees and provides a pseudoterminal.

- Referenced by [runtime/win/build.cjs](#file-desktop-runtime-win-build-cjs) (resolves)

<a id="file-desktop-runtime-win-build-cjs"></a>

**[build.cjs](../desktop/runtime/win/build.cjs)** — Builds runtime/win/adam-win.exe (x64) from adam-win.c with clang and lld, on Linux or on Windows.

- Uses or references [runtime/win/adam-win.c](#file-desktop-runtime-win-adam-win-c) (resolves)

### desktop/shell

<a id="file-desktop-shell-command-notes-cjs"></a>

**[command-notes.cjs](../desktop/shell/command-notes.cjs)** — What becomes of a command reaches the voice call without the assistant's asking, at the right moment, as a developer note tied to the command:

- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [shell/command-status.test.cjs](#file-desktop-shell-command-status-test-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-shell-command-status-test-cjs"></a>

**[command-status.test.cjs](../desktop/shell/command-status.test.cjs)** — Exercises 16 named cases. Examples include “voice: approving a command during the call reaches the call as one note with the outcome, also when it exits at once” and “voice: a command that runs a while gets a note when approved and another when it ends”.

- Uses or references [access/access.cjs](#file-desktop-access-access-cjs) (calls permissions.set) · [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [agents/helpers/call-assignments.cjs](#file-desktop-agents-helpers-call-assignments-cjs) (calls voice.cancel, calls voice.dispatch, calls voice.dispatches) · [agents/helpers/session-view.cjs](#file-desktop-agents-helpers-session-view-cjs) (calls agent.sessions) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (imports) · [shell/command-notes.cjs](#file-desktop-shell-command-notes-cjs) (imports) · [shell/shell.cjs](#file-desktop-shell-shell-cjs) (calls shell.decide, calls shell.list, calls shell.read, calls shell.run, calls shell.wait, imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-shell-shell-cjs"></a>

**[shell.cjs](../desktop/shell/shell.cjs)** — Subprocesses that agents launch, each shown in a shell widget on the canvas.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (calls shell.show) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (calls shell.show) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (calls shell.decide, calls shell.keep, calls shell.resize, calls shell.stop, calls shell.view, calls shell.write) · [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (calls shell.run) · [shell/command-status.test.cjs](#file-desktop-shell-command-status-test-cjs) (calls shell.decide, calls shell.list, calls shell.read, calls shell.run, calls shell.wait, imports) · [shell/shell.test.cjs](#file-desktop-shell-shell-test-cjs) (calls shell.decide, calls shell.keep, calls shell.run, imports) · [test/command-status-check.cjs](#file-desktop-test-command-status-check-cjs) (calls shell.list, calls shell.run) · [test/connector-check.cjs](#file-desktop-test-connector-check-cjs) (calls shell.read) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls shell.read, calls shell.run) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (calls shell.list, calls shell.read, calls shell.run) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-shell-shell-test-cjs"></a>

**[shell.test.cjs](../desktop/shell/shell.test.cjs)** — Exercises 5 named cases. Examples include “an allowed command runs at once in a shell widget, streams output, takes input and reports its exit” and “with ask the command waits for the user in its widget; declining and approving both reach the agent”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (imports) · [shell/shell.cjs](#file-desktop-shell-shell-cjs) (calls shell.decide, calls shell.keep, calls shell.run, imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-shell-terminal-commands-cjs"></a>

**[terminal-commands.cjs](../desktop/shell/terminal-commands.cjs)** — Adapts terminal tools to owned platform terminal sessions.

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (calls terminal.open, calls terminal.read, calls terminal.write) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (calls terminal.open, calls terminal.read, calls terminal.resize, calls terminal.stop, calls terminal.write) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls terminal.open, calls terminal.read, calls terminal.resize, calls terminal.stop, calls terminal.write) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (calls terminal.open, calls terminal.read) · [test/terminal-check.cjs](#file-desktop-test-terminal-check-cjs) (calls terminal.open, calls terminal.read, calls terminal.stop)

### desktop/sources

<a id="file-desktop-sources-sources-md"></a>

**[SOURCES.md](../desktop/sources/SOURCES.md)** — Contract for source registration, journal events, subscriptions, schedules and panels that consume source entries.

- Uses or references [books/LIBRORUM-FORMAT.md](#file-desktop-books-librorum-format-md) (links)
- Referenced by [README.md](#file-readme-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-sources-projection-mjs"></a>

**[projection.mjs](../desktop/sources/projection.mjs)** — A source projection kept current from subscription frames (snapshot, event, checkpoint, reset, revoked), as the host delivers them.

- Referenced by [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (imports) · [sources/projection.test.mjs](#file-desktop-sources-projection-test-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-sources-projection-test-mjs"></a>

**[projection.test.mjs](../desktop/sources/projection.test.mjs)** — Exercises 2 named cases. Examples include “a projection applies snapshot, changes, status, checkpoint, reset and revoked” and “projectionRequest asks for a snapshot or a resume”.

- Uses or references [sources/projection.mjs](#file-desktop-sources-projection-mjs) (imports)

<a id="file-desktop-sources-queries-cjs"></a>

**[queries.cjs](../desktop/sources/queries.cjs)** — Registers source queries and journal reads for authorized workspace callers.

- Uses or references [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls page.read)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (calls changes.search, calls content.read, calls sources.action) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (calls changes.search) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (calls sources.list, calls sources.snapshot) · [test/connector-check.cjs](#file-desktop-test-connector-check-cjs) (calls sources.list, calls sources.snapshot) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls changes.search, calls content.read) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (calls sources.snapshot) · [test/sessions-check.cjs](#file-desktop-test-sessions-check-cjs) (calls signals.search)

<a id="file-desktop-sources-session-events-js"></a>

**[session-events.js](../desktop/sources/session-events.js)** — What an AHP action says happened in a session, in one vocabulary for everyone who follows sessions: the tool-call face (host/session-view.cjs, agent.follow) and the journal (managed-projector.js, the session.* signals).

- Referenced by [agents/helpers/call-assignments.cjs](#file-desktop-agents-helpers-call-assignments-cjs) (imports) · [agents/helpers/session-view.cjs](#file-desktop-agents-helpers-session-view-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/editing/canvas-updated.test.cjs](#file-desktop-canvas-editing-canvas-updated-test-cjs) (imports) · [integrations/ahp-follow.cjs](#file-desktop-integrations-ahp-follow-cjs) (imports) · [sources/connectors/managed-projector.js](#file-desktop-sources-connectors-managed-projector-js) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-sources-signals-js"></a>

**[signals.js](../desktop/sources/signals.js)** — Filters and delivers book signals to scoped subscribers and handles resuming from a cursor.

- Uses or references [sources/validation.js](#file-desktop-sources-validation-js) (imports)
- Referenced by [sources/store.js](#file-desktop-sources-store-js) (imports)

<a id="file-desktop-sources-sources-test-js"></a>

**[sources.test.js](../desktop/sources/sources.test.js)** — Exercises 12 named cases. Examples include “atomic projection, idempotent batch and scoped cursor survive restart” and “two subscribers share polling, stale state preserves rows and reconnect replays changes”.

- Uses or references [agents/helpers/agents.cjs](#file-desktop-agents-helpers-agents-cjs) (imports) · [schedules.js](#file-desktop-schedules-js) (imports) · [sources/connectors/adapters.js](#file-desktop-sources-connectors-adapters-js) (imports) · [sources/connectors/managed-projector.js](#file-desktop-sources-connectors-managed-projector-js) (imports) · [sources/store.js](#file-desktop-sources-store-js) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-sources-store-js"></a>

**[store.js](../desktop/sources/store.js)** — The live-sources store: a journal of events (live_events), the current entries of every source (live_entries), the batches already applied (live_batches, so a repeated batch id is answered instead of applied twice), and content that entries refer to by { kind, id } (live_content, for example a file's diff).

- Uses or references [sources/signals.js](#file-desktop-sources-signals-js) (imports) · [sources/validation.js](#file-desktop-sources-validation-js) (imports)
- Referenced by [access/access.test.cjs](#file-desktop-access-access-test-cjs) (imports) · [agents/triggers/triggers.test.cjs](#file-desktop-agents-triggers-triggers-test-cjs) (imports) · [agents/triggers/wake-listener.test.cjs](#file-desktop-agents-triggers-wake-listener-test-cjs) (imports) · [api-programs/api.test.cjs](#file-desktop-api-programs-api-test-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [browser/browser-recordings.test.cjs](#file-desktop-browser-browser-recordings-test-cjs) (imports) · [sources/connectors/book-sources.test.cjs](#file-desktop-sources-connectors-book-sources-test-cjs) (imports) · [sources/connectors/connections.test.cjs](#file-desktop-sources-connectors-connections-test-cjs) (imports) · [sources/sources.test.js](#file-desktop-sources-sources-test-js) (imports) · [widgets/widget-actions.test.cjs](#file-desktop-widgets-widget-actions-test-cjs) (imports) · [widgets/widget-rows.test.cjs](#file-desktop-widgets-widget-rows-test-cjs) (imports) · [widgets/widgets-create.test.cjs](#file-desktop-widgets-widgets-create-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-sources-subscriptions-mjs"></a>

**[subscriptions.mjs](../desktop/sources/subscriptions.mjs)** — Subscriptions from the host arrive as MessagePorts: the host answers `adam.subscribe` with an id and transfers a port carrying that id.

- Referenced by [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (imports) · [sources/subscriptions.test.mjs](#file-desktop-sources-subscriptions-test-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-sources-subscriptions-test-mjs"></a>

**[subscriptions.test.mjs](../desktop/sources/subscriptions.test.mjs)** — Exercises 2 named cases. Examples include “a waiting port is kept under its id; a second one for the id takes its place” and “past the limit the port that waited longest is closed and let go”.

- Uses or references [sources/subscriptions.mjs](#file-desktop-sources-subscriptions-mjs) (imports)

<a id="file-desktop-sources-validation-js"></a>

**[validation.js](../desktop/sources/validation.js)** — Provides identifier and record predicates and an assertion helper for source operations.

- Referenced by [sources/connectors/adapters.js](#file-desktop-sources-connectors-adapters-js) (imports) · [sources/signals.js](#file-desktop-sources-signals-js) (imports) · [sources/store.js](#file-desktop-sources-store-js) (imports)

### desktop/sources/connectors

<a id="file-desktop-sources-connectors-adapters-js"></a>

**[adapters.js](../desktop/sources/connectors/adapters.js)** — Installs built-in workspace data sources and translates external records into live source entries.

- Uses or references [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (imports) · [sources/validation.js](#file-desktop-sources-validation-js) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [sources/connectors/connections.test.cjs](#file-desktop-sources-connectors-connections-test-cjs) (imports) · [sources/sources.test.js](#file-desktop-sources-sources-test-js) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-sources-connectors-book-sources-cjs"></a>

**[book-sources.cjs](../desktop/sources/connectors/book-sources.cjs)** — Sources kept in the book: records that an agent, or a script an agent or the user runs, hands to Adam to keep (source.put).

- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [sources/connectors/book-sources.test.cjs](#file-desktop-sources-connectors-book-sources-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-sources-connectors-book-sources-test-cjs"></a>

**[book-sources.test.cjs](../desktop/sources/connectors/book-sources.test.cjs)** — Exercises 4 named cases. Examples include “the first put makes a source in the book; later puts add, update and remove by id” and “what was put is there at the next start, with its state and contents”.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [sources/connectors/book-sources.cjs](#file-desktop-sources-connectors-book-sources-cjs) (imports) · [sources/store.js](#file-desktop-sources-store-js) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-sources-connectors-connections-cjs"></a>

**[connections.cjs](../desktop/sources/connectors/connections.cjs)** — Connections: the outside feeds a workspace is wired to.

- Uses or references [agents/providers/providers.cjs](#file-desktop-agents-providers-providers-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [sources/connectors/mailbox.cjs](#file-desktop-sources-connectors-mailbox-cjs) (imports)
- Referenced by [access/access.cjs](#file-desktop-access-access-cjs) (imports) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (calls connections.approve, calls connections.disconnect, calls connections.list, calls connections.reconnect, calls connections.remove) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (calls connections.connect, calls connections.disconnect, calls connections.list) · [sources/connectors/connections.test.cjs](#file-desktop-sources-connectors-connections-test-cjs) (imports) · [test/connector-check.cjs](#file-desktop-test-connector-check-cjs) (calls connections.approve, calls connections.connect, calls connections.disconnect, calls connections.list, calls connections.remove) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-sources-connectors-connections-test-cjs"></a>

**[connections.test.cjs](../desktop/sources/connectors/connections.test.cjs)** — Exercises 8 named cases. Examples include “connections become sources at once and are restored at the next start if they were live” and “a connection that cannot reconnect stays listed with the reason, and can be retried”.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [sources/connectors/adapters.js](#file-desktop-sources-connectors-adapters-js) (imports) · [sources/connectors/connections.cjs](#file-desktop-sources-connectors-connections-cjs) (imports) · [sources/connectors/mailbox.cjs](#file-desktop-sources-connectors-mailbox-cjs) (imports) · [sources/store.js](#file-desktop-sources-store-js) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-sources-connectors-mailbox-cjs"></a>

**[mailbox.cjs](../desktop/sources/connectors/mailbox.cjs)** — The inbox of a book.

- Referenced by [sources/connectors/connections.cjs](#file-desktop-sources-connectors-connections-cjs) (imports) · [sources/connectors/connections.test.cjs](#file-desktop-sources-connectors-connections-test-cjs) (imports) · [sources/connectors/mailbox.test.cjs](#file-desktop-sources-connectors-mailbox-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-sources-connectors-mailbox-test-cjs"></a>

**[mailbox.test.cjs](../desktop/sources/connectors/mailbox.test.cjs)** — Exercises 3 named cases. Examples include “mail found in the folder is taken into the book and read from there” and “a message read elsewhere is marked read; a new one is added without taking the others again”.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [sources/connectors/mailbox.cjs](#file-desktop-sources-connectors-mailbox-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-sources-connectors-managed-projector-js"></a>

**[managed-projector.js](../desktop/sources/connectors/managed-projector.js)** — Projects managed-agent session events into live source updates.

- Uses or references [sources/session-events.js](#file-desktop-sources-session-events-js) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [sources/sources.test.js](#file-desktop-sources-sources-test-js) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

### desktop/test

<a id="file-desktop-test-live-checks-md"></a>

**[LIVE-CHECKS.md](../desktop/test/LIVE-CHECKS.md)** — Live checks: signals, the eye, pointing, sessions.

- Uses or references [RELEASE.md](#file-desktop-release-md) (links) · [agents/helpers/agents.cjs](#file-desktop-agents-helpers-agents-cjs) (links) · [agents/helpers/agents.test.cjs](#file-desktop-agents-helpers-agents-test-cjs) (links) · [agents/providers/models.test.cjs](#file-desktop-agents-providers-models-test-cjs) (links) · [agents/voice/call-session.cjs](#file-desktop-agents-voice-call-session-cjs) (links) · [agents/voice/media.mjs](#file-desktop-agents-voice-media-mjs) (links) · [agents/voice/startup.cjs](#file-desktop-agents-voice-startup-cjs) (links) · [agents/voice/voice-backend.test.cjs](#file-desktop-agents-voice-voice-backend-test-cjs) (links) · [agents/voice/voice-session.test.cjs](#file-desktop-agents-voice-voice-session-test-cjs) (links) · [agents/voice/voice-startup.test.cjs](#file-desktop-agents-voice-voice-startup-test-cjs) (links) · [agents/voice/voice-state.mjs](#file-desktop-agents-voice-voice-state-mjs) (links)
- Referenced by [RELEASE.md](#file-desktop-release-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-test-action-routing-check-cjs"></a>

**[action-routing-check.cjs](../desktop/test/action-routing-check.cjs)** — Verification for action routing check.

- Uses or references [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (calls workspace.configure) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read, calls canvas.save) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.revise) · [test/new-text.cjs](#file-desktop-test-new-text-cjs) (imports)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports)

<a id="file-desktop-test-blocks-check-cjs"></a>

**[blocks-check.cjs](../desktop/test/blocks-check.cjs)** — Real-app check for the block canvas: written blocks stand at their places, one put over others makes them make way, a write too long for the page goes on to a new page and says what did not fit, a pinned widget takes its room from the page, typed text stays in its block, Align lines blocks up, a text block's columns are drawn and the + opens a new page.

- Uses or references [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports) · [test/new-text.cjs](#file-desktop-test-new-text-cjs) (imports)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports)

<a id="file-desktop-test-browser-workflow-check-cjs"></a>

**[browser-workflow-check.cjs](../desktop/test/browser-workflow-check.cjs)** — Real-app check of workflow recording and sign-in capture in the embedded browser, against a small login form and a fake API served here.

- Uses or references [api-programs/api.cjs](#file-desktop-api-programs-api-cjs) (calls api.approve, calls api.saveContract, calls api.workflows, calls program.run, calls program.save) · [browser/browser-recordings.cjs](#file-desktop-browser-browser-recordings-cjs) (calls browser.record, calls browser.recording, calls browser.recordings, calls browser.stopRecording) · [browser/session-commands.cjs](#file-desktop-browser-session-commands-cjs) (calls browser.open, calls browser.signIn) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls page.show, calls panel.close, calls panel.open) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (calls wallet.list, calls wallet.names, calls wallet.options, calls wallet.setOptions)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-test-canvas-features-check-cjs"></a>

**[canvas-features-check.cjs](../desktop/test/canvas-features-check.cjs)** — Exercises tables, nested lists, scrollbars, tall widgets and drag feedback through the Electron window.

- Uses or references [app/window/effects.cjs](#file-desktop-app-window-effects-cjs) (calls ui.effect) · [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (calls workspace.config, calls workspace.configure) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.write, calls page.list, calls page.new, calls page.read, calls page.show, calls panel.close) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (calls canvas.geometry, calls canvas.overview) · [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (calls panel.arrange) · [test/mod.cjs](#file-desktop-test-mod-cjs) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.close, calls widget.create)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-test-canvas-layout-check-cjs"></a>

**[canvas-layout-check.cjs](../desktop/test/canvas-layout-check.cjs)** — Real-app check, by hand, for the page as a canvas of blocks: New ▸ Text and Widget ▸ in the page menu, a Ctrl-dragged block showing others making way before the drop, coming to rest on guide lines, a side dragged setting the width only, text columns, turning and mirroring, Align, rectangle and Shift selection with delete and undo, and the + opening a new page.

- Uses or references [test/mod.cjs](#file-desktop-test-mod-cjs) (imports)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports)

<a id="file-desktop-test-codex-embedded-check-cjs"></a>

**[codex-embedded-check.cjs](../desktop/test/codex-embedded-check.cjs)** — Exercise the helper workflow in the real Settings dialog and restore both settings stores.

- Uses or references [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (calls models.read, calls models.save)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports)

<a id="file-desktop-test-codex-route-thinking-cjs"></a>

**[codex-route-thinking.cjs](../desktop/test/codex-route-thinking.cjs)** — An experiment, not a check: on a call Codex opens, can a model of another provider think?

- Uses or references [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (calls models.save, calls models.thinking)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports)
- Read or invoked by Developer running the live check or experiment.

<a id="file-desktop-test-codex-session-update-cjs"></a>

**[codex-session-update.cjs](../desktop/test/codex-session-update.cjs)** — An experiment, not a check: does the session Codex opens for a call accept a session.update from our side of its data channel?

- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports)
- Read or invoked by Developer running the live check or experiment.

<a id="file-desktop-test-command-status-check-cjs"></a>

**[command-status-check.cjs](../desktop/test/command-status-check.cjs)** — Real-app check: the user approves a command in its shell widget (the Run button) and whoever started it learns of it without asking.

- Uses or references [access/access.cjs](#file-desktop-access-access-cjs) (calls permissions.set) · [agents/helpers/assignments.cjs](#file-desktop-agents-helpers-assignments-cjs) (calls agent.dispatch) · [agents/helpers/call-assignments.cjs](#file-desktop-agents-helpers-call-assignments-cjs) (calls voice.dispatch, calls voice.dispatches) · [agents/helpers/diagnosis.cjs](#file-desktop-agents-helpers-diagnosis-cjs) (calls agent.logs) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (calls models.read, calls models.save) · [shell/shell.cjs](#file-desktop-shell-shell-cjs) (calls shell.list, calls shell.run) · [test/shell-text.cjs](#file-desktop-test-shell-text-cjs) (imports)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-test-connector-check-cjs"></a>

**[connector-check.cjs](../desktop/test/connector-check.cjs)** — Real-app check of a connector (a command connection): proposed, it does nothing; approved, the book runs it, what it puts lands in the book's source, and when it ends it is run again under the same process.

- Uses or references [shell/shell.cjs](#file-desktop-shell-shell-cjs) (calls shell.read) · [sources/connectors/connections.cjs](#file-desktop-sources-connectors-connections-cjs) (calls connections.approve, calls connections.connect, calls connections.disconnect, calls connections.list, calls connections.remove) · [sources/queries.cjs](#file-desktop-sources-queries-cjs) (calls sources.list, calls sources.snapshot)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-test-context-check-cjs"></a>

**[context-check.cjs](../desktop/test/context-check.cjs)** — Real-app checks for files and folders linked to the conversation's context.

- Uses or references [agents/memory/context-links.cjs](#file-desktop-agents-memory-context-links-cjs) (calls context.add, calls context.list, calls context.remove)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports)

<a id="file-desktop-test-editing-check-cjs"></a>

**[editing-check.cjs](../desktop/test/editing-check.cjs)** — Real-app check of editing across blocks, driven by the window's own keyboard (sendInputEvent) and the clipboard: Ctrl+B over a selection that spans two blocks marks it and deletes nothing; several lines pasted into a paragraph become blocks of their own, in one undo step; a word delete at the start of a block joins it to the one before, once.

- Uses or references [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (calls chapter.create) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.write, calls page.new, calls panel.close) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (calls canvas.selection) · [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (calls canvas.pin) · [test/mod.cjs](#file-desktop-test-mod-cjs) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.create)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-test-electron-check-cjs"></a>

**[electron-check.cjs](../desktop/test/electron-check.cjs)** — Drives the packaged application through its window and workspace and invokes the feature-specific verification routines.

- Uses or references [access/access.cjs](#file-desktop-access-access-cjs) (calls access.report, calls permissions.set) · [agents/helpers/assignments.cjs](#file-desktop-agents-helpers-assignments-cjs) (calls agent.dispatch) · [agents/helpers/diagnosis.cjs](#file-desktop-agents-helpers-diagnosis-cjs) (calls agent.diagnose, calls agent.logs, calls agent.show) · [agents/helpers/results.cjs](#file-desktop-agents-helpers-results-cjs) (calls result.read, calls result.search) · [agents/helpers/session-view.cjs](#file-desktop-agents-helpers-session-view-cjs) (calls agent.sessions) · [agents/memory/voice-memory.cjs](#file-desktop-agents-memory-voice-memory-cjs) (calls memory.remember) · [agents/providers/cache-metrics.cjs](#file-desktop-agents-providers-cache-metrics-cjs) (calls cache.metrics) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (calls models.read, calls models.save) · [app/window/effects.cjs](#file-desktop-app-window-effects-cjs) (calls ui.effect) · [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (calls workspace.config, calls workspace.configure) · [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (calls book.list, calls chapter.create, calls chapter.list, calls chapter.open) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [browser/session-commands.cjs](#file-desktop-browser-session-commands-cjs) (calls browser.open) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read, calls canvas.save) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.goto, calls canvas.write, calls page.list, calls page.new, calls page.read, calls page.show, calls panel.open) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (calls document.export) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (calls canvas.geometry, calls canvas.overview) · [canvas/layout/page-reference.cjs](#file-desktop-canvas-layout-page-reference-cjs) (calls read.block, calls read.page) · [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (calls panel.arrange) · [canvas/search/query.cjs](#file-desktop-canvas-search-query-cjs) (calls canvas.search) · [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (imports) · [integrations/mcp-client.cjs](#file-desktop-integrations-mcp-client-cjs) (resolves) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports) · [shell/shell.cjs](#file-desktop-shell-shell-cjs) (calls shell.read, calls shell.run) · [shell/terminal-commands.cjs](#file-desktop-shell-terminal-commands-cjs) (calls terminal.open, calls terminal.read, calls terminal.resize, calls terminal.stop, calls terminal.write) · [sources/queries.cjs](#file-desktop-sources-queries-cjs) (calls changes.search, calls content.read) · [test/action-routing-check.cjs](#file-desktop-test-action-routing-check-cjs) (imports) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (imports) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (imports) · [test/codex-embedded-check.cjs](#file-desktop-test-codex-embedded-check-cjs) (imports) · [test/codex-route-thinking.cjs](#file-desktop-test-codex-route-thinking-cjs) (imports) · [test/codex-session-update.cjs](#file-desktop-test-codex-session-update-cjs) (imports) · [test/command-status-check.cjs](#file-desktop-test-command-status-check-cjs) (imports) · [test/connector-check.cjs](#file-desktop-test-connector-check-cjs) (imports) · [test/context-check.cjs](#file-desktop-test-context-check-cjs) (imports) · [test/editing-check.cjs](#file-desktop-test-editing-check-cjs) (imports) · [test/keys-check.cjs](#file-desktop-test-keys-check-cjs) (imports) · [test/layout-check.cjs](#file-desktop-test-layout-check-cjs) (imports) · [test/libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (imports) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (imports) · [test/mod.cjs](#file-desktop-test-mod-cjs) (imports) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (imports) · [test/sessions-check.cjs](#file-desktop-test-sessions-check-cjs) (imports) · [test/shell-text.cjs](#file-desktop-test-shell-text-cjs) (imports) · [test/shots-check.cjs](#file-desktop-test-shots-check-cjs) (imports) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (imports) · [test/terminal-check.cjs](#file-desktop-test-terminal-check-cjs) (imports) · [test/theme-acceptance.cjs](#file-desktop-test-theme-acceptance-cjs) (imports) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (imports) · [test/voice-eye-check.cjs](#file-desktop-test-voice-eye-check-cjs) (imports) · [test/voice-session-check.cjs](#file-desktop-test-voice-session-check-cjs) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (calls wallet.names, calls wallet.save) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.close, calls widget.create, calls widget.list, calls widget.mount, calls widget.read) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports) · [test/blocks-check.cjs](#file-desktop-test-blocks-check-cjs) (imports) · [test/canvas-layout-check.cjs](#file-desktop-test-canvas-layout-check-cjs) (imports) · [test/placements-check.cjs](#file-desktop-test-placements-check-cjs) (imports)
- Referenced by [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-test-fake-cache-endpoint-cjs"></a>

**[fake-cache-endpoint.cjs](../desktop/test/fake-cache-endpoint.cjs)** — A stand-in chat-completions endpoint for tests and the dry run of the measurement script.

- Referenced by [agents/providers/cache-metrics.test.cjs](#file-desktop-agents-providers-cache-metrics-test-cjs) (imports) · [dev/measure-prompt-cache.cjs](#file-desktop-dev-measure-prompt-cache-cjs) (imports)

<a id="file-desktop-test-keys-check-cjs"></a>

**[keys-check.cjs](../desktop/test/keys-check.cjs)** — Exercises customizable keyboard bindings and their settings pane through window input.

- Uses or references [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (calls workspace.config, calls workspace.configure) · [test/mod.cjs](#file-desktop-test-mod-cjs) (imports)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-test-layout-check-cjs"></a>

**[layout-check.cjs](../desktop/test/layout-check.cjs)** — Real-app checks for the layout interactions: column-snapped resizing of a panel, Ctrl outlines, Ctrl+scroll adjustments, and that Ctrl+wheel no longer zooms.

- Uses or references [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (calls workspace.config, calls workspace.configure) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls panel.close, calls panel.open) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (calls canvas.overview) · [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (calls panel.arrange) · [test/mod.cjs](#file-desktop-test-mod-cjs) (imports)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-test-libraries-check-cjs"></a>

**[libraries-check.cjs](../desktop/test/libraries-check.cjs)** — Real-app checks for widget libraries: two real libraries of different shapes (uPlot, an ES module with a stylesheet; d3, a classic UMD script) are added through the registry, one by the user from local files and one asked for by the voice from a URL and approved, then each draws in a widget on the canvas and follows the panel when it is resized.

- Uses or references [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (calls panel.arrange) · [test/mod.cjs](#file-desktop-test-mod-cjs) (imports) · [widgets/widget-libraries.cjs](#file-desktop-widgets-widget-libraries-cjs) (calls library.approve, calls library.install, calls library.list, calls library.remove, calls library.request) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.close, calls widget.create)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-test-mcp-check-cjs"></a>

**[mcp-check.cjs](../desktop/test/mcp-check.cjs)** — Real-app checks for MCP in both directions and live session visibility: an external stdio MCP server connected through the host and used by the owner, the voice and a helper; the Settings panes; the sharing scope enforced on an outside client over the stdio bridge and over HTTP; and the session tree and following of a session.

- Uses or references [access/access.cjs](#file-desktop-access-access-cjs) (calls access.report) · [agents/helpers/session-view.cjs](#file-desktop-agents-helpers-session-view-cjs) (calls agent.follow, calls agent.sessions) · [integrations/mcp-servers.cjs](#file-desktop-integrations-mcp-servers-cjs) (calls mcp.add, calls mcp.call, calls mcp.remove, calls mcp.update) · [integrations/sharing.cjs](#file-desktop-integrations-sharing-cjs) (calls sharing.addClient, calls sharing.read, calls sharing.revoke, calls sharing.setHttp, calls sharing.setScope) · [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports) · [sources/queries.cjs](#file-desktop-sources-queries-cjs) (calls sources.snapshot) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (calls wallet.list)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-test-mod-cjs"></a>

**[mod.cjs](../desktop/test/mod.cjs)** — The keys the checks press, by platform, as the window's own defaults have them (renderer/ keys.mjs): the command key for shortcuts and for moving and resizing is Cmd on macOS and Ctrl elsewhere, and a word is deleted with Option on macOS and Ctrl elsewhere.

- Referenced by [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (imports) · [test/editing-check.cjs](#file-desktop-test-editing-check-cjs) (imports) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [test/keys-check.cjs](#file-desktop-test-keys-check-cjs) (imports) · [test/layout-check.cjs](#file-desktop-test-layout-check-cjs) (imports) · [test/libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (imports) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (imports) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (imports) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (imports) · [test/canvas-layout-check.cjs](#file-desktop-test-canvas-layout-check-cjs) (imports) · [test/placements-check.cjs](#file-desktop-test-placements-check-cjs) (imports)

<a id="file-desktop-test-moves-check-cjs"></a>

**[moves-check.cjs](../desktop/test/moves-check.cjs)** — Verifies footer controls, chapter naming and drag-to-move behavior with real window input.

- Uses or references [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (calls workspace.config, calls workspace.configure) · [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (calls book.list, calls chapter.list) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read, calls canvas.save) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.write, calls page.new, calls page.show) · [shell/terminal-commands.cjs](#file-desktop-shell-terminal-commands-cjs) (calls terminal.open, calls terminal.read) · [test/mod.cjs](#file-desktop-test-mod-cjs) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.create, calls widget.list) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports) · [test/new-text.cjs](#file-desktop-test-new-text-cjs) (imports)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports)

<a id="file-desktop-test-new-text-cjs"></a>

**[new-text.cjs](../desktop/test/new-text.cjs)** — Helper for the real-app checks: makes a text block by hand through the page menu (New ▸ Text), moves the pointer to set its size and clicks to start writing in it (`newText`).

- Referenced by [test/action-routing-check.cjs](#file-desktop-test-action-routing-check-cjs) (imports) · [test/blocks-check.cjs](#file-desktop-test-blocks-check-cjs) (imports) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (imports) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (imports)

<a id="file-desktop-test-placements-check-cjs"></a>

**[placements-check.cjs](../desktop/test/placements-check.cjs)** — Real-app check for moving a selection: a text block, a picture and a widget selected with Shift and a click and Ctrl-dragged go as one, undo and redo move all three, and the reopened chapter has them there. Also covers Go to (Mod+P) and text of another size and font.

- Uses or references [test/mod.cjs](#file-desktop-test-mod-cjs) (imports)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports)

<a id="file-desktop-test-sessions-check-cjs"></a>

**[sessions-check.cjs](../desktop/test/sessions-check.cjs)** — Real-app check of followed hosts and the rehearsal (ADAM_REHEARSE): Settings, Connections lists the agent hosts with a way to follow one; a rehearsed session goes through the real journal and has a row's worth of attention on the page.

- Uses or references [integrations/ahp-follow.cjs](#file-desktop-integrations-ahp-follow-cjs) (calls sessions.host.add, calls sessions.host.remove, calls sessions.host.wake, calls sessions.hosts) · [sources/queries.cjs](#file-desktop-sources-queries-cjs) (calls signals.search)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-test-shell-text-cjs"></a>

**[shell-text.cjs](../desktop/test/shell-text.cjs)** — The shell text the real-app check runs, for the shell it runs in: sh on Linux, cmd.exe on Windows (host/platform.cjs shell({ checking })).

- Referenced by [test/command-status-check.cjs](#file-desktop-test-command-status-check-cjs) (imports) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (imports)

<a id="file-desktop-test-shots-check-cjs"></a>

**[shots-check.cjs](../desktop/test/shots-check.cjs)** — Screenshots of the main surfaces, for comparing a theme before and after a change.

- Uses or references [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (calls workspace.config, calls workspace.configure) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.erase, calls canvas.write, calls page.new, calls page.show, calls panel.close) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.close, calls widget.create)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports)

<a id="file-desktop-test-structure-migration-check-cjs"></a>

**[structure-migration-check.cjs](../desktop/test/structure-migration-check.cjs)** — Exercises the shipped guide, a fixture-backed voice call, canvas editing, widgets, approval, chapters and book reopening.

- Uses or references [access/access.cjs](#file-desktop-access-access-cjs) (calls access.report) · [agents/memory/context-links.cjs](#file-desktop-agents-memory-context-links-cjs) (calls context.add, calls context.list) · [agents/memory/voice-memory.cjs](#file-desktop-agents-memory-voice-memory-cjs) (calls memory.recall, calls memory.remember) · [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (calls workspace.configure) · [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (calls chapter.create, calls chapter.open) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.revise, calls canvas.write) · [canvas/layout/canvas-view.cjs](#file-desktop-canvas-layout-canvas-view-cjs) (calls canvas.geometry) · [canvas/layout/page-reference.cjs](#file-desktop-canvas-layout-page-reference-cjs) (calls read.block) · [guide/guide.cjs](#file-desktop-guide-guide-cjs) (calls guide.list, calls guide.read) · [shell/shell.cjs](#file-desktop-shell-shell-cjs) (calls shell.list, calls shell.read, calls shell.run) · [test/mod.cjs](#file-desktop-test-mod-cjs) (imports) · [test/shell-text.cjs](#file-desktop-test-shell-text-cjs) (imports) · [test/voice-session-check.cjs](#file-desktop-test-voice-session-check-cjs) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.create, calls widget.read)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-test-terminal-check-cjs"></a>

**[terminal-check.cjs](../desktop/test/terminal-check.cjs)** — Real-app check of what the page menu's Terminal and Processes give the user, driven by the window's own mouse and keyboard (sendInputEvent): a terminal opened from the menu takes what is typed into it, and the Processes panel lists that terminal.

- Uses or references [app/window/effects.cjs](#file-desktop-app-window-effects-cjs) (calls workspace.processes) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read, calls canvas.save) · [shell/terminal-commands.cjs](#file-desktop-shell-terminal-commands-cjs) (calls terminal.open, calls terminal.read, calls terminal.stop) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-test-theme-acceptance-cjs"></a>

**[theme-acceptance.cjs](../desktop/test/theme-acceptance.cjs)** — The theme acceptance check (renderer/DESIGN.md, "Theme contract"), run on the real app by electron-check.cjs and on the Vite preview with the mock bridge: switching the theme through workspace.configure changes no element (the same role classes on the same elements), and in every theme each visible text holds its contrast and keyboard focus is visible.

- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports)

<a id="file-desktop-test-undo-check-cjs"></a>

**[undo-check.cjs](../desktop/test/undo-check.cjs)** — Verifies undo and redo across editor actions through real window input.

- Uses or references [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (calls chapter.create) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.write) · [test/mod.cjs](#file-desktop-test-mod-cjs) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.create) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports) · [test/new-text.cjs](#file-desktop-test-new-text-cjs) (imports)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-test-voice-eye-check-cjs"></a>

**[voice-eye-check.cjs](../desktop/test/voice-eye-check.cjs)** — The voice widget in the running app: the listening eye through its states, and the page text wrapping around the keyhole at several places.

- Uses or references [app/window/effects.cjs](#file-desktop-app-window-effects-cjs) (calls ui.effect) · [canvas/editing/canvas-save.cjs](#file-desktop-canvas-editing-canvas-save-cjs) (calls canvas.read, calls canvas.save) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.write)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-test-voice-session-check-cjs"></a>

**[voice-session-check.cjs](../desktop/test/voice-session-check.cjs)** — Exercises a pipeline voice call through the real application using fixture speech and model services.

- Uses or references [agents/helpers/assignments.cjs](#file-desktop-agents-helpers-assignments-cjs) (calls agent.status) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (calls models.read, calls models.save)
- Referenced by [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (imports) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

### desktop/test/fixtures

<a id="file-desktop-test-fixtures-format-one-cjs"></a>

**[format-one.cjs](../desktop/test/fixtures/format-one.cjs)** — Writes a format-1 book with page rows for the storage tests and migrated-book Electron check.

- Referenced by [book migration tests](../desktop/books/librorum-file.test.cjs) and [Electron checks](../desktop/test/electron-check.cjs).

### desktop/test/fixtures/structure-baseline

<a id="file-desktop-test-fixtures-structure-baseline-readme-md"></a>

**[README.md](../desktop/test/fixtures/structure-baseline/README.md)** — Captured from revision `39414a3` on Node 24.20.0. From the repository root, run:


<a id="file-desktop-test-fixtures-structure-baseline-baseline-json"></a>

**[baseline.json](../desktop/test/fixtures/structure-baseline/baseline.json)** — Frozen descriptors, caller permissions and behavior readout from the pre-migration workspace.


<a id="file-desktop-test-fixtures-structure-baseline-canvas-librorum"></a>

**[canvas.librorum](../desktop/test/fixtures/structure-baseline/canvas.librorum)** — Plain pre-migration book used to verify document, layout and widget portability.

- Referenced by [books/librorum-file.test.cjs](#file-desktop-books-librorum-file-test-cjs) (resolves)

<a id="file-desktop-test-fixtures-structure-baseline-migration-json"></a>

**[migration.json](../desktop/test/fixtures/structure-baseline/migration.json)** — Expected additive tool descriptors and other intentional differences from the frozen baseline.


<a id="file-desktop-test-fixtures-structure-baseline-protected-librorum"></a>

**[protected.librorum](../desktop/test/fixtures/structure-baseline/protected.librorum)** — Sealed pre-migration book used to verify protected-format portability.


### desktop/test/fixtures/widget-libraries

<a id="file-desktop-test-fixtures-widget-libraries-d3-license-txt"></a>

**[d3.LICENSE.txt](../desktop/test/fixtures/widget-libraries/d3.LICENSE.txt)** — Redistribution terms for d3.

- Read or invoked by Redistributors reviewing license terms.

<a id="file-desktop-test-fixtures-widget-libraries-d3-min-js"></a>

**[d3.min.js](../desktop/test/fixtures/widget-libraries/d3.min.js)** — Vendored D3 browser bundle for the widget library integration check.


<a id="file-desktop-test-fixtures-widget-libraries-uplot-license-txt"></a>

**[uPlot.LICENSE.txt](../desktop/test/fixtures/widget-libraries/uPlot.LICENSE.txt)** — Redistribution terms for uPlot.

- Read or invoked by Redistributors reviewing license terms.

<a id="file-desktop-test-fixtures-widget-libraries-uplot-esm-js"></a>

**[uPlot.esm.js](../desktop/test/fixtures/widget-libraries/uPlot.esm.js)** — Vendored uPlot ES module for the widget library integration check.


<a id="file-desktop-test-fixtures-widget-libraries-uplot-min-css"></a>

**[uPlot.min.css](../desktop/test/fixtures/widget-libraries/uPlot.min.css)** — Vendored uPlot stylesheet loaded alongside its plotting module.


### desktop/ui

<a id="file-desktop-ui-design-md"></a>

**[DESIGN.md](../desktop/ui/DESIGN.md)** — Adam design system.

- Referenced by [README.md](#file-readme-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Read or invoked by Readers of the repository documentation.

<a id="file-desktop-ui-action-routing-mjs"></a>

**[action-routing.mjs](../desktop/ui/action-routing.mjs)** — Resolves context menu targets and action applicability from the pointer and selection.

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports)

<a id="file-desktop-ui-classes-css"></a>

**[classes.css](../desktop/ui/classes.css)** — Defines reusable named UI classes shared by the app and widget authors.

- Referenced by [app/window/index.html](#file-desktop-app-window-index-html) (loads)

<a id="file-desktop-ui-design-test-mjs"></a>

**[design.test.mjs](../desktop/ui/design.test.mjs)** — Exercises 6 named cases. Examples include “the stylesheets take colours, type, radii, motion and layers from the tokens” and “every custom property used is defined in the tokens, a stylesheet or by the renderer”.

- Uses or references [app/window/index.html](#file-desktop-app-window-index-html) (imports) · [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [ui/style-classes.cjs](#file-desktop-ui-style-classes-cjs) (imports) · [ui/themes.cjs](#file-desktop-ui-themes-cjs) (imports) · [widgets/widget-frame.cjs](#file-desktop-widgets-widget-frame-cjs) (imports)

<a id="file-desktop-ui-frame-css"></a>

**[frame.css](../desktop/ui/frame.css)** — Styles the document hosted inside a scripted widget frame.


<a id="file-desktop-ui-keys-mjs"></a>

**[keys.mjs](../desktop/ui/keys.mjs)** — The window's key bindings: which keys run which action, and which key is held to move and resize things on the page (the layout key).

- Referenced by [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports) · [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (imports) · [app/workspace-config.test.cjs](#file-desktop-app-workspace-config-test-cjs) (imports) · [books/chapters.mjs](#file-desktop-books-chapters-mjs) (imports) · [canvas/search/search.mjs](#file-desktop-canvas-search-search-mjs) (imports) · [canvas/views/drag.mjs](#file-desktop-canvas-views-drag-mjs) (imports) · [canvas/views/moves.mjs](#file-desktop-canvas-views-moves-mjs) (imports) · [canvas/views/outlines.mjs](#file-desktop-canvas-views-outlines-mjs) (imports) · [ui/keys.test.mjs](#file-desktop-ui-keys-test-mjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links) · [canvas/views/edges.mjs](#file-desktop-canvas-views-edges-mjs) (imports) · [canvas/views/node-selection.mjs](#file-desktop-canvas-views-node-selection-mjs) (imports)

<a id="file-desktop-ui-keys-test-mjs"></a>

**[keys.test.mjs](../desktop/ui/keys.test.mjs)** — Exercises 9 named cases. Examples include “the host accepts exactly the actions, layout keys and number of bindings the window has” and “a key event is named with Mod for the platform's command key”.

- Uses or references [ui/keys.mjs](#file-desktop-ui-keys-mjs) (imports)

<a id="file-desktop-ui-naming-mjs"></a>

**[naming.mjs](../desktop/ui/naming.mjs)** — Naming in place, with no dialog: a name on screen (the chapter selector, the book control, an entry of a menu) turns into a text field holding it.

- Uses or references [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports)
- Referenced by [books/books.mjs](#file-desktop-books-books-mjs) (imports) · [books/chapters.mjs](#file-desktop-books-chapters-mjs) (imports)

<a id="file-desktop-ui-scrollbar-mjs"></a>

**[scrollbar.mjs](../desktop/ui/scrollbar.mjs)** — The scrollbar component: one track for any scrollable area, drawn as a stack of short horizontal bars (segments) when the theme shows it, with the segments of the part in view lit.

- Referenced by [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports) · [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (imports) · [books/books.mjs](#file-desktop-books-books-mjs) (imports) · [canvas/search/search.mjs](#file-desktop-canvas-search-search-mjs) (imports) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (imports) · [ui/scrollbar.test.mjs](#file-desktop-ui-scrollbar-test-mjs) (imports)

<a id="file-desktop-ui-scrollbar-test-mjs"></a>

**[scrollbar.test.mjs](../desktop/ui/scrollbar.test.mjs)** — Exercises 5 named cases. Examples include “a track holds one segment per pitch, within bounds” and “the lit segments cover the part in view and move with the scroll”.

- Uses or references [ui/scrollbar.mjs](#file-desktop-ui-scrollbar-mjs) (imports)

<a id="file-desktop-ui-spelling-mjs"></a>

**[spelling.mjs](../desktop/ui/spelling.mjs)** — Spelling in the page menu: the word under a right-click, as text offsets, for the spell checker to judge and a suggestion to replace.

- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (imports) · [ui/spelling.test.mjs](#file-desktop-ui-spelling-test-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-ui-spelling-test-mjs"></a>

**[spelling.test.mjs](../desktop/ui/spelling.test.mjs)** — Exercises 4 named cases. Examples include “the word under a click, by offset” and “apostrophes and hyphens belong to a word only inside it”.

- Uses or references [ui/spelling.mjs](#file-desktop-ui-spelling-mjs) (imports)

<a id="file-desktop-ui-style-classes-cjs"></a>

**[style-classes.cjs](../desktop/ui/style-classes.cjs)** — The shared CSS classes of the app (renderer/classes.css), read from the stylesheet itself: each "@class name: purpose" comment there is one entry.

- Referenced by [ui/design.test.mjs](#file-desktop-ui-design-test-mjs) (imports) · [widgets/widget-actions.test.cjs](#file-desktop-widgets-widget-actions-test-cjs) (imports) · [widgets/widget-frame.cjs](#file-desktop-widgets-widget-frame-cjs) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-ui-theme-mjs"></a>

**[theme.mjs](../desktop/ui/theme.mjs)** — The theme in effect (DESIGN.md, "Theme contract"): its stylesheet goes in after the app's own, and <html> carries theme-<name> and density-<density>.

- Uses or references [ui/themes.cjs](#file-desktop-ui-themes-cjs) (calls theme.read) · [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (imports) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (imports) · [ui/theme.test.mjs](#file-desktop-ui-theme-test-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-ui-theme-test-mjs"></a>

**[theme.test.mjs](../desktop/ui/theme.test.mjs)** — Exercises 3 named cases. Examples include “no text can close the style element it is written into” and “ordinary stylesheets are left as they are”.

- Uses or references [ui/theme.mjs](#file-desktop-ui-theme-mjs) (imports)

<a id="file-desktop-ui-themes-cjs"></a>

**[themes.cjs](../desktop/ui/themes.cjs)** — Themes: one stylesheet that restyles Adam through its tokens, role classes and states (renderer/DESIGN.md, "Theme contract").

- Referenced by [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (calls theme.approve, calls theme.decline, calls theme.list, calls theme.read) · [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [ui/design.test.mjs](#file-desktop-ui-design-test-mjs) (imports) · [ui/theme.mjs](#file-desktop-ui-theme-mjs) (calls theme.read) · [ui/themes.test.cjs](#file-desktop-ui-themes-test-cjs) (calls theme.approve, calls theme.decline, calls theme.list, calls theme.read, calls theme.save, imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-desktop-ui-themes-test-cjs"></a>

**[themes.test.cjs](../desktop/ui/themes.test.cjs)** — Exercises 7 named cases. Examples include “the built-in themes are the files in renderer/themes, the default first, and each keeps to the contract” and “a theme may style roles, states and tokens, never a surface class, an id or anything fetched”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [agents/voice/voice-tools.cjs](#file-desktop-agents-voice-voice-tools-cjs) (imports) · [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (imports) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [ui/themes.cjs](#file-desktop-ui-themes-cjs) (calls theme.approve, calls theme.decline, calls theme.list, calls theme.read, calls theme.save, imports) · [widgets/widget-frame.cjs](#file-desktop-widgets-widget-frame-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-ui-tokens-css"></a>

**[tokens.css](../desktop/ui/tokens.css)** — Defines shared design tokens for colour, typography, spacing and motion.

- Referenced by [app/window/index.html](#file-desktop-app-window-index-html) (loads) · [canvas/blocks/text-colours.cjs](#file-desktop-canvas-blocks-text-colours-cjs) (resolves)

<a id="file-desktop-ui-ui-mjs"></a>

**[ui.mjs](../desktop/ui/ui.mjs)** — Provides shared DOM controls, forms, notices, clipboard helpers and the renderer’s workspace call function.

- Uses or references [agents/voice/attention.mjs](#file-desktop-agents-voice-attention-mjs) (imports)
- Referenced by [agents/memory/context-links.mjs](#file-desktop-agents-memory-context-links-mjs) (imports) · [agents/providers/models.mjs](#file-desktop-agents-providers-models-mjs) (imports) · [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (imports) · [app/window/activity.mjs](#file-desktop-app-window-activity-mjs) (imports) · [app/window/main.mjs](#file-desktop-app-window-main-mjs) (imports) · [app/window/recording.mjs](#file-desktop-app-window-recording-mjs) (imports) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (imports) · [books/books.mjs](#file-desktop-books-books-mjs) (imports) · [books/chapters.mjs](#file-desktop-books-chapters-mjs) (imports) · [canvas/blocks/document.mjs](#file-desktop-canvas-blocks-document-mjs) (imports) · [canvas/export/export.mjs](#file-desktop-canvas-export-export-mjs) (imports) · [canvas/search/search.mjs](#file-desktop-canvas-search-search-mjs) (imports) · [canvas/views/moves.mjs](#file-desktop-canvas-views-moves-mjs) (imports) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (imports) · [integrations/mcp-settings.mjs](#file-desktop-integrations-mcp-settings-mjs) (imports) · [ui/naming.mjs](#file-desktop-ui-naming-mjs) (imports) · [ui/theme.mjs](#file-desktop-ui-theme-mjs) (imports) · [widgets/libraries-pane.mjs](#file-desktop-widgets-libraries-pane-mjs) (imports)

### desktop/ui/themes

<a id="file-desktop-ui-themes-1930s-css"></a>

**[1930s.css](../desktop/ui/themes/1930s.css)** — Theme "1930s": a printed book of the 1930s, in the dark (DESIGN.md, "Theme contract").


<a id="file-desktop-ui-themes-ofl-1930s-txt"></a>

**[OFL-1930s.txt](../desktop/ui/themes/OFL-1930s.txt)** — Font attribution and SIL Open Font License terms for the bundled typeface.

- Referenced by [README.md](#file-readme-md) (links)
- Read or invoked by Redistributors reviewing license terms.

<a id="file-desktop-ui-themes-ofl-caladea-txt"></a>

**[OFL-Caladea.txt](../desktop/ui/themes/OFL-Caladea.txt)** — Font attribution and SIL Open Font License terms for the bundled typeface.

- Referenced by [README.md](#file-readme-md) (links)
- Read or invoked by Redistributors reviewing license terms.

<a id="file-desktop-ui-themes-dark-css"></a>

**[dark.css](../desktop/ui/themes/dark.css)** — Theme "dark": the default look of Adam.


<a id="file-desktop-ui-themes-plain-css"></a>

**[plain.css](../desktop/ui/themes/plain.css)** — Theme "plain": a deliberately different, plain test theme (DESIGN.md, "Theme contract"):


### desktop/wallet

<a id="file-desktop-wallet-oauth-cjs"></a>

**[oauth.cjs](../desktop/wallet/oauth.cjs)** — OAuth sign-ins kept in the Secrets Wallet (kind oauth): the user signs in once in the browser, and Adam keeps the tokens in the entry and renews them before they run out.

- Uses or references [agents/voice/port/auth.cjs](../desktop/agents/voice/port/auth.cjs) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports)

<a id="file-desktop-wallet-wallet-cjs"></a>

**[wallet.cjs](../desktop/wallet/wallet.cjs)** — The Secrets Wallet: named credentials (API keys, tokens, logins) kept in one place.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [browser/browser-devtools.cjs](#file-desktop-browser-browser-devtools-cjs) (imports)
- Referenced by [api-programs/api.test.cjs](#file-desktop-api-programs-api-test-cjs) (imports) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (calls wallet.list, calls wallet.options, calls wallet.remove, calls wallet.save, calls wallet.setOptions) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [books/book-import.test.cjs](#file-desktop-books-book-import-test-cjs) (imports) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (imports) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (calls wallet.names, calls wallet.save) · [browser/browser-recordings.test.cjs](#file-desktop-browser-browser-recordings-test-cjs) (imports) · [browser/browser-signin.test.cjs](#file-desktop-browser-browser-signin-test-cjs) (imports) · [browser/browser.cjs](#file-desktop-browser-browser-cjs) (imports) · [integrations/mcp-servers.test.cjs](#file-desktop-integrations-mcp-servers-test-cjs) (imports) · [integrations/sharing.test.cjs](#file-desktop-integrations-sharing-test-cjs) (imports) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (calls wallet.list, calls wallet.names, calls wallet.options, calls wallet.setOptions) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls wallet.names, calls wallet.save) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (calls wallet.list) · [wallet/wallet.test.cjs](#file-desktop-wallet-wallet-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-wallet-wallet-test-cjs"></a>

**[wallet.test.cjs](../desktop/wallet/wallet.test.cjs)** — Exercises 2 named cases. Examples include “a secret is stored encrypted, never listed, and handed out only for an allowed use” and “credentials are replaced and removed in one place, and bad input is refused”.

- Uses or references [runtime/platform.cjs](#file-desktop-runtime-platform-cjs) (imports) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

### desktop/widgets

<a id="file-desktop-widgets-libraries-pane-mjs"></a>

**[libraries-pane.mjs](../desktop/widgets/libraries-pane.mjs)** — Settings, Libraries: the external libraries scripted widgets may load.

- Uses or references [ui/ui.mjs](#file-desktop-ui-ui-mjs) (imports) · [widgets/widget-libraries.cjs](#file-desktop-widgets-widget-libraries-cjs) (calls library.approve, calls library.decline, calls library.install, calls library.list, calls library.remove)
- Referenced by [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (imports) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-widgets-resources-cjs"></a>

**[resources.cjs](../desktop/widgets/resources.cjs)** — The book format migration calls this in its own transaction. Earlier books store one definition with each placement. Their placement ID is the original resource ID.

- Referenced by [books/book-import.cjs](#file-desktop-books-book-import-cjs) (imports) · [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports)

<a id="file-desktop-widgets-widget-actions-cjs"></a>

**[widget-actions.cjs](../desktop/widgets/widget-actions.cjs)** — Behaviour for widgets: methods and event bindings.

- Uses or references [value-template.cjs](#file-desktop-value-template-cjs) (imports)
- Referenced by [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-widgets-widget-actions-test-cjs"></a>

**[widget-actions.test.cjs](../desktop/widgets/widget-actions.test.cjs)** — Exercises 6 named cases. Examples include “an index widget opens pages and jumps to headings by itself, through bound methods and built-in actions” and “a failing step names the method, the step and the action; bad bindings are refused when the widget is made”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (calls canvas.write, calls page.list, calls page.new, imports) · [canvas/layout/layout.cjs](#file-desktop-canvas-layout-layout-cjs) (imports) · [sources/store.js](#file-desktop-sources-store-js) (imports) · [ui/style-classes.cjs](#file-desktop-ui-style-classes-cjs) (imports) · [value-template.cjs](#file-desktop-value-template-cjs) (imports) · [widgets/widget-frame.cjs](#file-desktop-widgets-widget-frame-cjs) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.actions, calls widget.call, calls widget.classes, calls widget.create, calls widget.define, calls widget.invoke, calls widget.read, imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-widgets-widget-frame-cjs"></a>

**[widget-frame.cjs](../desktop/widgets/widget-frame.cjs)** — The document a scripted widget element runs in.

- Uses or references [ui/style-classes.cjs](#file-desktop-ui-style-classes-cjs) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.set)
- Referenced by [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (imports) · [ui/design.test.mjs](#file-desktop-ui-design-test-mjs) (imports) · [ui/themes.test.cjs](#file-desktop-ui-themes-test-cjs) (imports) · [widgets/widget-actions.test.cjs](#file-desktop-widgets-widget-actions-test-cjs) (imports) · [widgets/widget-libraries.test.cjs](#file-desktop-widgets-widget-libraries-test-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-widgets-widget-identity-cjs"></a>

**[widget-identity.cjs](../desktop/widgets/widget-identity.cjs)** — Resolves the shared widget identity of a placement, including the legacy panel ID.

- Referenced by [books/book-import.cjs](#file-desktop-books-book-import-cjs) (imports) · [books/book-store.cjs](#file-desktop-books-book-store-cjs) (imports) · [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (imports)

<a id="file-desktop-widgets-widget-libraries-cjs"></a>

**[widget-libraries.cjs](../desktop/widgets/widget-libraries.cjs)** — Libraries scripted widgets may load: code the user chose to trust, fetched once by the host from a URL or a local file, kept with its integrity hash in the book (its kept files) and served to widget frames from the adam-widget: protocol.

- Uses or references [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports)
- Referenced by [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [test/libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (calls library.approve, calls library.install, calls library.list, calls library.remove, calls library.request) · [widgets/libraries-pane.mjs](#file-desktop-widgets-libraries-pane-mjs) (calls library.approve, calls library.decline, calls library.install, calls library.list, calls library.remove) · [widgets/widget-libraries.test.cjs](#file-desktop-widgets-widget-libraries-test-cjs) (calls library.approve, calls library.decline, calls library.remove, calls library.request, imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-widgets-widget-libraries-test-cjs"></a>

**[widget-libraries.test.cjs](../desktop/widgets/widget-libraries.test.cjs)** — Exercises 7 named cases. Examples include “two real libraries of different shapes are vendored, kept with their hashes and outlast a restart” and “a URL is fetched once and checked against the integrity it was given”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [widgets/widget-frame.cjs](#file-desktop-widgets-widget-frame-cjs) (imports) · [widgets/widget-libraries.cjs](#file-desktop-widgets-widget-libraries-cjs) (calls library.approve, calls library.decline, calls library.remove, calls library.request, imports)

<a id="file-desktop-widgets-widget-rows-cjs"></a>

**[widget-rows.cjs](../desktop/widgets/widget-rows.cjs)** — A widget's live state (its values, rows, text and the user's responses) is served from the workspace's live store, where widget.set writes it and the renderer subscribes to it.

- Referenced by [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-widgets-widget-rows-test-cjs"></a>

**[widget-rows.test.cjs](../desktop/widgets/widget-rows.test.cjs)** — Exercises 1 named cases. Examples include “a widget is a row: its definition, placement, settings and state are kept and restored”.

- Uses or references [access/commands.cjs](#file-desktop-access-commands-cjs) (imports) · [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (calls chapter.create, calls chapter.open, imports) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (imports) · [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/layout/layout.cjs](#file-desktop-canvas-layout-layout-cjs) (imports) · [sources/store.js](#file-desktop-sources-store-js) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.close, calls widget.create, calls widget.mount, calls widget.read, calls widget.replace, calls widget.set, imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-desktop-widgets-widgets-create-test-cjs"></a>

**[widgets-create.test.cjs](../desktop/widgets/widgets-create.test.cjs)** — Exercises 7 named cases. Examples include “a successful create reports the panel id, and the widget and its live state exist exactly once” and “an invalid spec leaves the canvas and the live state untouched”.

- Uses or references [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (imports) · [canvas/layout/layout.cjs](#file-desktop-canvas-layout-layout-cjs) (imports) · [sources/store.js](#file-desktop-sources-store-js) (imports) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.close, calls widget.create, calls widget.read, calls widget.replace, imports) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (imports)
- Referenced by [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-widgets-widgets-cjs"></a>

**[widgets.cjs](../desktop/widgets/widgets.cjs)** — Validates widget specifications and registers commands for widget types, live values and events.

- Uses or references [ui/style-classes.cjs](#file-desktop-ui-style-classes-cjs) (imports) · [widgets/widget-actions.cjs](#file-desktop-widgets-widget-actions-cjs) (imports) · [widgets/widget-identity.cjs](#file-desktop-widgets-widget-identity-cjs) (imports) · [widgets/widget-rows.cjs](#file-desktop-widgets-widget-rows-cjs) (imports) · [canvas/layout/canvas-places.cjs](#file-desktop-canvas-layout-canvas-places-cjs) (imports)
- Referenced by [app/window/main.mjs](#file-desktop-app-window-main-mjs) (calls widget.call, calls widget.invoke, calls widget.mount, calls widget.respond) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (imports) · [canvas/layout/layout.cjs](#file-desktop-canvas-layout-layout-cjs) (imports) · [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (calls widget.close, calls widget.create, calls widget.set) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (calls widget.close, calls widget.create) · [test/editing-check.cjs](#file-desktop-test-editing-check-cjs) (calls widget.create) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (calls widget.close, calls widget.create, calls widget.list, calls widget.mount, calls widget.read) · [test/libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (calls widget.close, calls widget.create) · [test/moves-check.cjs](#file-desktop-test-moves-check-cjs) (calls widget.create, calls widget.list) · [test/shots-check.cjs](#file-desktop-test-shots-check-cjs) (calls widget.close, calls widget.create) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (calls widget.create, calls widget.read) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (calls widget.create) · [widgets/widget-actions.test.cjs](#file-desktop-widgets-widget-actions-test-cjs) (calls widget.actions, calls widget.call, calls widget.classes, calls widget.create, calls widget.define, calls widget.invoke, calls widget.read, imports) · [widgets/widget-frame.cjs](#file-desktop-widgets-widget-frame-cjs) (calls widget.set) · [widgets/widget-rows.test.cjs](#file-desktop-widgets-widget-rows-test-cjs) (calls widget.close, calls widget.create, calls widget.mount, calls widget.read, calls widget.replace, calls widget.set, imports) · [widgets/widgets-create.test.cjs](#file-desktop-widgets-widgets-create-test-cjs) (calls widget.close, calls widget.create, calls widget.read, calls widget.replace, imports) · [widgets/widgets.test.cjs](#file-desktop-widgets-widgets-test-cjs) (calls widget.await, calls widget.close, calls widget.create, calls widget.list, calls widget.read, calls widget.replace, calls widget.respond, calls widget.set, imports) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links)

<a id="file-desktop-widgets-widgets-test-cjs"></a>

**[widgets.test.cjs](../desktop/widgets/widgets.test.cjs)** — Exercises 12 named cases. Examples include “validateWidget accepts a full spec and rejects bad ones” and “cleanValues keeps only values the spec can hold”.

- Uses or references [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (calls widget.await, calls widget.close, calls widget.create, calls widget.list, calls widget.read, calls widget.replace, calls widget.respond, calls widget.set, imports)

### dev_docs

<a id="file-dev-docs-architecture-audit-md"></a>

**[architecture-audit.md](../dev_docs/architecture-audit.md)** — Audited the working tree based on `85743fc`, including local changes and untracked chapter-flow modules. The [structure plan](project-structure-plan.md) names the intended owners. The [lifecycle inventory](feature-lifecycles.md) describes the workflows and consumers. This audit asks which boundaries exist in executable code, where changing one feature reaches into another, and which behaviors survived checks against this checkout.

- Uses or references [access/access.cjs](#file-desktop-access-access-cjs) (links) · [access/commands.cjs](#file-desktop-access-commands-cjs) (links) · [agents/helpers/agents.cjs](#file-desktop-agents-helpers-agents-cjs) (links) · [agents/helpers/coordinate.cjs](#file-desktop-agents-helpers-coordinate-cjs) (links) · [agents/helpers/session-view.cjs](#file-desktop-agents-helpers-session-view-cjs) (links) · [agents/memory/context-links.cjs](#file-desktop-agents-memory-context-links-cjs) (links) · [agents/memory/voice-memory.cjs](#file-desktop-agents-memory-voice-memory-cjs) (links) · [agents/providers/cache-metrics.cjs](#file-desktop-agents-providers-cache-metrics-cjs) (links) · [agents/providers/endpoint-cache.cjs](#file-desktop-agents-providers-endpoint-cache-cjs) (links) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (links) · [agents/providers/provider-sessions.cjs](#file-desktop-agents-providers-provider-sessions-cjs) (links) · [agents/triggers/triggers.cjs](#file-desktop-agents-triggers-triggers-cjs) (links) · [agents/triggers/wake-listener.cjs](#file-desktop-agents-triggers-wake-listener-cjs) (links) · [agents/voice/attention.mjs](#file-desktop-agents-voice-attention-mjs) (links) · [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (links) · [agents/voice/codex.cjs](#file-desktop-agents-voice-codex-cjs) (links) · [agents/voice/handoff.cjs](#file-desktop-agents-voice-handoff-cjs) (links) · [agents/voice/media.mjs](#file-desktop-agents-voice-media-mjs) (links) · [agents/voice/pipeline-backend.cjs](#file-desktop-agents-voice-pipeline-backend-cjs) (links) · [agents/voice/pointing.mjs](#file-desktop-agents-voice-pointing-mjs) (links) · [agents/voice/source-watch.cjs](#file-desktop-agents-voice-source-watch-cjs) (links) · [agents/voice/voice-tools.cjs](#file-desktop-agents-voice-voice-tools-cjs) (links) · [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (links) · [app/settings.cjs](#file-desktop-app-settings-cjs) (links) · [app/window/main.mjs](#file-desktop-app-window-main-mjs) (links) · [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (links) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (links) · [books/book-crypto.cjs](#file-desktop-books-book-crypto-cjs) (links) · [books/book-import.cjs](#file-desktop-books-book-import-cjs) (links) · [books/book-session.cjs](#file-desktop-books-book-session-cjs) (links) · [books/book-store.cjs](#file-desktop-books-book-store-cjs) (links) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (links) · [books/chapters.mjs](#file-desktop-books-chapters-mjs) (links) · [books/library.cjs](#file-desktop-books-library-cjs) (links) · [browser/browser-devtools.cjs](#file-desktop-browser-browser-devtools-cjs) (links) · [browser/browser-preload.cjs](#file-desktop-browser-browser-preload-cjs) (links) · [browser/browser-recordings.cjs](#file-desktop-browser-browser-recordings-cjs) (links) · [browser/browser.cjs](#file-desktop-browser-browser-cjs) (links) · [canvas/blocks/chapter-blocks.cjs](#file-desktop-canvas-blocks-chapter-blocks-cjs) (links) · [canvas/blocks/document.mjs](#file-desktop-canvas-blocks-document-mjs) (links) · [canvas/blocks/page-blocks.mjs](#file-desktop-canvas-blocks-page-blocks-mjs) (links) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (links) · [canvas/editing/history.mjs](#file-desktop-canvas-editing-history-mjs) (links) · [canvas/export/export-window.cjs](#file-desktop-canvas-export-export-window-cjs) (links) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (links) · [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (links) · [canvas/layout/layout.cjs](#file-desktop-canvas-layout-layout-cjs) (links) · [canvas/layout/page-reference.cjs](#file-desktop-canvas-layout-page-reference-cjs) (links) · [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (links) · [canvas/search/search.mjs](#file-desktop-canvas-search-search-mjs) (links) · [canvas/views/moves.mjs](#file-desktop-canvas-views-moves-mjs) (links) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (links) · [canvas/views/settle.mjs](#file-desktop-canvas-views-settle-mjs) (links) · [guide/guide.cjs](#file-desktop-guide-guide-cjs) (links) · [integrations/ahp-follow.cjs](#file-desktop-integrations-ahp-follow-cjs) (links) · [integrations/local-api.cjs](#file-desktop-integrations-local-api-cjs) (links) · [integrations/mcp-servers.cjs](#file-desktop-integrations-mcp-servers-cjs) (links) · [integrations/sharing.cjs](#file-desktop-integrations-sharing-cjs) (links) · [packaging/build.cjs](#file-desktop-packaging-build-cjs) (links) · [packaging/self-check.cjs](#file-desktop-packaging-self-check-cjs) (links) · [runtime/platform/index.cjs](#file-desktop-runtime-platform-index-cjs) (links) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (links) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (links) · [schedules.js](#file-desktop-schedules-js) (links) · [shell/shell.cjs](#file-desktop-shell-shell-cjs) (links) · [sources/connectors/adapters.js](#file-desktop-sources-connectors-adapters-js) (links) · [sources/connectors/book-sources.cjs](#file-desktop-sources-connectors-book-sources-cjs) (links) · [sources/connectors/connections.cjs](#file-desktop-sources-connectors-connections-cjs) (links) · [sources/connectors/mailbox.cjs](#file-desktop-sources-connectors-mailbox-cjs) (links) · [sources/connectors/managed-projector.js](#file-desktop-sources-connectors-managed-projector-js) (links) · [sources/session-events.js](#file-desktop-sources-session-events-js) (links) · [sources/store.js](#file-desktop-sources-store-js) (links) · [sources/subscriptions.mjs](#file-desktop-sources-subscriptions-mjs) (links) · [ui/keys.mjs](#file-desktop-ui-keys-mjs) (links) · [ui/themes.cjs](#file-desktop-ui-themes-cjs) (links) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (links) · [widgets/widget-actions.cjs](#file-desktop-widgets-widget-actions-cjs) (links) · [widgets/widget-frame.cjs](#file-desktop-widgets-widget-frame-cjs) (links) · [widgets/widget-libraries.cjs](#file-desktop-widgets-widget-libraries-cjs) (links) · [widgets/widget-rows.cjs](#file-desktop-widgets-widget-rows-cjs) (links) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Referenced by [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-dev-docs-feature-lifecycles-md"></a>

**[feature-lifecycles.md](../dev_docs/feature-lifecycles.md)** — This inventory describes what someone can do with an open book and what has to happen for it to work. A book includes its settings, credentials, signals, history, connections and running services as well as its visible pages. The working tree reviewed is based on commit `85743fc` and includes its local chapter and pagination changes.

- Uses or references [RELEASE.md](#file-desktop-release-md) (links) · [WINDOWS-CHECK.md](#file-desktop-windows-check-md) (links) · [access/access.cjs](#file-desktop-access-access-cjs) (links) · [access/access.test.cjs](#file-desktop-access-access-test-cjs) (links) · [access/commands.cjs](#file-desktop-access-commands-cjs) (links) · [agents/helpers/agents.cjs](#file-desktop-agents-helpers-agents-cjs) (links) · [agents/helpers/coordinate.cjs](#file-desktop-agents-helpers-coordinate-cjs) (links) · [agents/helpers/coordinate.test.cjs](#file-desktop-agents-helpers-coordinate-test-cjs) (links) · [agents/helpers/helper-sessions.test.cjs](#file-desktop-agents-helpers-helper-sessions-test-cjs) (links) · [agents/helpers/results.cjs](#file-desktop-agents-helpers-results-cjs) (links) · [agents/helpers/results.test.cjs](#file-desktop-agents-helpers-results-test-cjs) (links) · [agents/helpers/session-view.cjs](#file-desktop-agents-helpers-session-view-cjs) (links) · [agents/memory/context-links.cjs](#file-desktop-agents-memory-context-links-cjs) (links) · [agents/memory/context-links.mjs](#file-desktop-agents-memory-context-links-mjs) (links) · [agents/memory/context-links.test.cjs](#file-desktop-agents-memory-context-links-test-cjs) (links) · [agents/memory/voice-memory.cjs](#file-desktop-agents-memory-voice-memory-cjs) (links) · [agents/memory/voice-memory.test.cjs](#file-desktop-agents-memory-voice-memory-test-cjs) (links) · [agents/providers/cache-metrics.cjs](#file-desktop-agents-providers-cache-metrics-cjs) (links) · [agents/providers/cache-metrics.test.cjs](#file-desktop-agents-providers-cache-metrics-test-cjs) (links) · [agents/providers/endpoint-cache.cjs](#file-desktop-agents-providers-endpoint-cache-cjs) (links) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (links) · [agents/providers/models.mjs](#file-desktop-agents-providers-models-mjs) (links) · [agents/providers/models.test.cjs](#file-desktop-agents-providers-models-test-cjs) (links) · [agents/providers/provider-sessions.cjs](#file-desktop-agents-providers-provider-sessions-cjs) (links) · [agents/providers/provider-sessions.test.cjs](#file-desktop-agents-providers-provider-sessions-test-cjs) (links) · [agents/providers/providers.cjs](#file-desktop-agents-providers-providers-cjs) (links) · [agents/triggers/triggers.cjs](#file-desktop-agents-triggers-triggers-cjs) (links) · [agents/triggers/triggers.test.cjs](#file-desktop-agents-triggers-triggers-test-cjs) (links) · [agents/triggers/wake-listener.cjs](#file-desktop-agents-triggers-wake-listener-cjs) (links) · [agents/triggers/wake-listener.test.cjs](#file-desktop-agents-triggers-wake-listener-test-cjs) (links) · [agents/voice/attention.mjs](#file-desktop-agents-voice-attention-mjs) (links) · [agents/voice/call-session.cjs](#file-desktop-agents-voice-call-session-cjs) (links) · [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (links) · [agents/voice/codex-backend.test.cjs](#file-desktop-agents-voice-codex-backend-test-cjs) (links) · [agents/voice/codex.cjs](#file-desktop-agents-voice-codex-cjs) (links) · [agents/voice/handoff.cjs](#file-desktop-agents-voice-handoff-cjs) (links) · [agents/voice/media.mjs](#file-desktop-agents-voice-media-mjs) (links) · [agents/voice/pipeline-backend.cjs](#file-desktop-agents-voice-pipeline-backend-cjs) (links) · [agents/voice/pointing.mjs](#file-desktop-agents-voice-pointing-mjs) (links) · [agents/voice/session.cjs](#file-desktop-agents-voice-session-cjs) (links) · [agents/voice/source-watch.cjs](#file-desktop-agents-voice-source-watch-cjs) (links) · [agents/voice/startup.cjs](#file-desktop-agents-voice-startup-cjs) (links) · [agents/voice/turn-tools.cjs](#file-desktop-agents-voice-turn-tools-cjs) (links) · [agents/voice/voice-backend.test.cjs](#file-desktop-agents-voice-voice-backend-test-cjs) (links) · [agents/voice/voice-eye.mjs](#file-desktop-agents-voice-voice-eye-mjs) (links) · [agents/voice/voice-results.cjs](#file-desktop-agents-voice-voice-results-cjs) (links) · [agents/voice/voice-session.test.cjs](#file-desktop-agents-voice-voice-session-test-cjs) (links) · [agents/voice/voice-startup.test.cjs](#file-desktop-agents-voice-voice-startup-test-cjs) (links) · [agents/voice/voice-state.mjs](#file-desktop-agents-voice-voice-state-mjs) (links) · [agents/voice/voice-tools.cjs](#file-desktop-agents-voice-voice-tools-cjs) (links) · [agents/voice/voice.mjs](#file-desktop-agents-voice-voice-mjs) (links) · [api-programs/api.cjs](#file-desktop-api-programs-api-cjs) (links) · [api-programs/api.test.cjs](#file-desktop-api-programs-api-test-cjs) (links) · [app/electron/global-talk.cjs](#file-desktop-app-electron-global-talk-cjs) (links) · [app/electron/preload.cjs](#file-desktop-app-electron-preload-cjs) (links) · [app/settings.cjs](#file-desktop-app-settings-cjs) (links) · [app/window/main.mjs](#file-desktop-app-window-main-mjs) (links) · [app/window/recording.mjs](#file-desktop-app-window-recording-mjs) (links) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (links) · [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (links) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (links) · [books/book-crypto.cjs](#file-desktop-books-book-crypto-cjs) (links) · [books/book-import.cjs](#file-desktop-books-book-import-cjs) (links) · [books/book-import.test.cjs](#file-desktop-books-book-import-test-cjs) (links) · [books/book-portability.test.cjs](#file-desktop-books-book-portability-test-cjs) (links) · [books/book-session.cjs](#file-desktop-books-book-session-cjs) (links) · [books/book-store.cjs](#file-desktop-books-book-store-cjs) (links) · [books/books-commands.cjs](#file-desktop-books-books-commands-cjs) (links) · [books/books-commands.test.cjs](#file-desktop-books-books-commands-test-cjs) (links) · [books/books-host.cjs](#file-desktop-books-books-host-cjs) (links) · [books/books-host.test.cjs](#file-desktop-books-books-host-test-cjs) (links) · [books/chapters.mjs](#file-desktop-books-chapters-mjs) (links) · [books/library.cjs](#file-desktop-books-library-cjs) (links) · [books/librorum-file.cjs](#file-desktop-books-librorum-file-cjs) (links) · [books/librorum-file.test.cjs](#file-desktop-books-librorum-file-test-cjs) (links) · [browser/browser-devtools.cjs](#file-desktop-browser-browser-devtools-cjs) (links) · [browser/browser-preload.cjs](#file-desktop-browser-browser-preload-cjs) (links) · [browser/browser-recordings.cjs](#file-desktop-browser-browser-recordings-cjs) (links) · [browser/browser-recordings.test.cjs](#file-desktop-browser-browser-recordings-test-cjs) (links) · [browser/browser-signin.test.cjs](#file-desktop-browser-browser-signin-test-cjs) (links) · [browser/browser.cjs](#file-desktop-browser-browser-cjs) (links) · [canvas/blocks/canvas.cjs](#file-desktop-canvas-blocks-canvas-cjs) (links) · [canvas/blocks/chapter-blocks.cjs](#file-desktop-canvas-blocks-chapter-blocks-cjs) (links) · [canvas/blocks/document.mjs](#file-desktop-canvas-blocks-document-mjs) (links) · [canvas/blocks/page-blocks.mjs](#file-desktop-canvas-blocks-page-blocks-mjs) (links) · [canvas/editing/canvas-diff.cjs](#file-desktop-canvas-editing-canvas-diff-cjs) (links) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (links) · [canvas/editing/canvas-write.test.cjs](#file-desktop-canvas-editing-canvas-write-test-cjs) (links) · [canvas/editing/history.mjs](#file-desktop-canvas-editing-history-mjs) (links) · [canvas/editing/history.test.mjs](#file-desktop-canvas-editing-history-test-mjs) (links) · [canvas/editing/logical-edit.cjs](#file-desktop-canvas-editing-logical-edit-cjs) (links) · [canvas/export/export-window.cjs](#file-desktop-canvas-export-export-window-cjs) (links) · [canvas/export/export.cjs](#file-desktop-canvas-export-export-cjs) (links) · [canvas/export/export.mjs](#file-desktop-canvas-export-export-mjs) (links) · [canvas/export/export.test.cjs](#file-desktop-canvas-export-export-test-cjs) (links) · [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (links) · [canvas/layout/layout.cjs](#file-desktop-canvas-layout-layout-cjs) (links) · [canvas/layout/layout.mjs](#file-desktop-canvas-layout-layout-mjs) (links) · [canvas/layout/page-reference.cjs](#file-desktop-canvas-layout-page-reference-cjs) (links) · [canvas/layout/page-reference.test.cjs](#file-desktop-canvas-layout-page-reference-test-cjs) (links) · [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (links) · [canvas/search/query.cjs](#file-desktop-canvas-search-query-cjs) (links) · [canvas/search/search.mjs](#file-desktop-canvas-search-search-mjs) (links) · [canvas/views/moves.mjs](#file-desktop-canvas-views-moves-mjs) (links) · [canvas/views/panels.mjs](#file-desktop-canvas-views-panels-mjs) (links) · [canvas/views/settle.mjs](#file-desktop-canvas-views-settle-mjs) (links) · [dev/measure-startup-cache.cjs](#file-desktop-dev-measure-startup-cache-cjs) (links) · [guide/access.md](#file-desktop-guide-access-md) (links) · [guide/apis.md](#file-desktop-guide-apis-md) (links) · [guide/books.md](#file-desktop-guide-books-md) (links) · [guide/browser.md](#file-desktop-guide-browser-md) (links) · [guide/chapters-and-pages.md](#file-desktop-guide-chapters-and-pages-md) (links) · [guide/commands.md](#file-desktop-guide-commands-md) (links) · [guide/dispatch.md](#file-desktop-guide-dispatch-md) (links) · [guide/export.md](#file-desktop-guide-export-md) (links) · [guide/guide.cjs](#file-desktop-guide-guide-cjs) (links) · [guide/guide.test.cjs](#file-desktop-guide-guide-test-cjs) (links) · [guide/index.md](#file-desktop-guide-index-md) (links) · [guide/keys-and-gestures.md](#file-desktop-guide-keys-and-gestures-md) (links) · [guide/mcp-and-sharing.md](#file-desktop-guide-mcp-and-sharing-md) (links) · [guide/memory-and-context.md](#file-desktop-guide-memory-and-context-md) (links) · [guide/models.md](#file-desktop-guide-models-md) (links) · [guide/overview.md](#file-desktop-guide-overview-md) (links) · [guide/panels.md](#file-desktop-guide-panels-md) (links) · [guide/reading.md](#file-desktop-guide-reading-md) (links) · [guide/secrets.md](#file-desktop-guide-secrets-md) (links) · [guide/sources.md](#file-desktop-guide-sources-md) (links) · [guide/themes.md](#file-desktop-guide-themes-md) (links) · [guide/triggers-and-schedules.md](#file-desktop-guide-triggers-and-schedules-md) (links) · [guide/troubleshooting.md](#file-desktop-guide-troubleshooting-md) (links) · [guide/tutorial.md](#file-desktop-guide-tutorial-md) (links) · [guide/user-only.md](#file-desktop-guide-user-only-md) (links) · [guide/widget-libraries.md](#file-desktop-guide-widget-libraries-md) (links) · [guide/widget-scripts.md](#file-desktop-guide-widget-scripts-md) (links) · [guide/widgets.md](#file-desktop-guide-widgets-md) (links) · [guide/writing.md](#file-desktop-guide-writing-md) (links) · [integrations/adam-call.cjs](#file-desktop-integrations-adam-call-cjs) (links) · [integrations/ahp-client.cjs](#file-desktop-integrations-ahp-client-cjs) (links) · [integrations/ahp-follow.cjs](#file-desktop-integrations-ahp-follow-cjs) (links) · [integrations/ahp-follow.test.cjs](#file-desktop-integrations-ahp-follow-test-cjs) (links) · [integrations/local-api.cjs](#file-desktop-integrations-local-api-cjs) (links) · [integrations/local-api.test.cjs](#file-desktop-integrations-local-api-test-cjs) (links) · [integrations/mcp-client.cjs](#file-desktop-integrations-mcp-client-cjs) (links) · [integrations/mcp-servers.cjs](#file-desktop-integrations-mcp-servers-cjs) (links) · [integrations/mcp-servers.test.cjs](#file-desktop-integrations-mcp-servers-test-cjs) (links) · [integrations/mcp-settings.mjs](#file-desktop-integrations-mcp-settings-mjs) (links) · [integrations/sharing.cjs](#file-desktop-integrations-sharing-cjs) (links) · [integrations/sharing.test.cjs](#file-desktop-integrations-sharing-test-cjs) (links) · [integrations/stdio-client.cjs](#file-desktop-integrations-stdio-client-cjs) (links) · [packaging/build.cjs](#file-desktop-packaging-build-cjs) (links) · [packaging/packaging.test.cjs](#file-desktop-packaging-packaging-test-cjs) (links) · [packaging/self-check.cjs](#file-desktop-packaging-self-check-cjs) (links) · [runtime/cancel.cjs](#file-desktop-runtime-cancel-cjs) (links) · [runtime/platform/index.cjs](#file-desktop-runtime-platform-index-cjs) (links) · [runtime/processes.cjs](#file-desktop-runtime-processes-cjs) (links) · [runtime/runtime.test.mjs](#file-desktop-runtime-runtime-test-mjs) (links) · [runtime/terminal.mjs](#file-desktop-runtime-terminal-mjs) (links) · [schedules.js](#file-desktop-schedules-js) (links) · [shell/command-notes.cjs](#file-desktop-shell-command-notes-cjs) (links) · [shell/command-status.test.cjs](#file-desktop-shell-command-status-test-cjs) (links) · [shell/shell.cjs](#file-desktop-shell-shell-cjs) (links) · [shell/shell.test.cjs](#file-desktop-shell-shell-test-cjs) (links) · [sources/SOURCES.md](#file-desktop-sources-sources-md) (links) · [sources/connectors/adapters.js](#file-desktop-sources-connectors-adapters-js) (links) · [sources/connectors/book-sources.cjs](#file-desktop-sources-connectors-book-sources-cjs) (links) · [sources/connectors/book-sources.test.cjs](#file-desktop-sources-connectors-book-sources-test-cjs) (links) · [sources/connectors/connections.cjs](#file-desktop-sources-connectors-connections-cjs) (links) · [sources/connectors/connections.test.cjs](#file-desktop-sources-connectors-connections-test-cjs) (links) · [sources/connectors/mailbox.cjs](#file-desktop-sources-connectors-mailbox-cjs) (links) · [sources/connectors/mailbox.test.cjs](#file-desktop-sources-connectors-mailbox-test-cjs) (links) · [sources/connectors/managed-projector.js](#file-desktop-sources-connectors-managed-projector-js) (links) · [sources/projection.mjs](#file-desktop-sources-projection-mjs) (links) · [sources/session-events.js](#file-desktop-sources-session-events-js) (links) · [sources/sources.test.js](#file-desktop-sources-sources-test-js) (links) · [sources/store.js](#file-desktop-sources-store-js) (links) · [sources/subscriptions.mjs](#file-desktop-sources-subscriptions-mjs) (links) · [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (links) · [test/command-status-check.cjs](#file-desktop-test-command-status-check-cjs) (links) · [test/connector-check.cjs](#file-desktop-test-connector-check-cjs) (links) · [test/editing-check.cjs](#file-desktop-test-editing-check-cjs) (links) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (links) · [test/keys-check.cjs](#file-desktop-test-keys-check-cjs) (links) · [test/layout-check.cjs](#file-desktop-test-layout-check-cjs) (links) · [test/libraries-check.cjs](#file-desktop-test-libraries-check-cjs) (links) · [test/mcp-check.cjs](#file-desktop-test-mcp-check-cjs) (links) · [test/sessions-check.cjs](#file-desktop-test-sessions-check-cjs) (links) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (links) · [test/terminal-check.cjs](#file-desktop-test-terminal-check-cjs) (links) · [test/undo-check.cjs](#file-desktop-test-undo-check-cjs) (links) · [test/voice-eye-check.cjs](#file-desktop-test-voice-eye-check-cjs) (links) · [test/voice-session-check.cjs](#file-desktop-test-voice-session-check-cjs) (links) · [ui/keys.mjs](#file-desktop-ui-keys-mjs) (links) · [ui/spelling.mjs](#file-desktop-ui-spelling-mjs) (links) · [ui/style-classes.cjs](#file-desktop-ui-style-classes-cjs) (links) · [ui/theme.mjs](#file-desktop-ui-theme-mjs) (links) · [ui/themes.cjs](#file-desktop-ui-themes-cjs) (links) · [ui/themes.test.cjs](#file-desktop-ui-themes-test-cjs) (links) · [wallet/wallet.cjs](#file-desktop-wallet-wallet-cjs) (links) · [wallet/wallet.test.cjs](#file-desktop-wallet-wallet-test-cjs) (links) · [widgets/libraries-pane.mjs](#file-desktop-widgets-libraries-pane-mjs) (links) · [widgets/widget-actions.cjs](#file-desktop-widgets-widget-actions-cjs) (links) · [widgets/widget-actions.test.cjs](#file-desktop-widgets-widget-actions-test-cjs) (links) · [widgets/widget-frame.cjs](#file-desktop-widgets-widget-frame-cjs) (links) · [widgets/widget-libraries.cjs](#file-desktop-widgets-widget-libraries-cjs) (links) · [widgets/widget-rows.cjs](#file-desktop-widgets-widget-rows-cjs) (links) · [widgets/widget-rows.test.cjs](#file-desktop-widgets-widget-rows-test-cjs) (links) · [widgets/widgets-create.test.cjs](#file-desktop-widgets-widgets-create-test-cjs) (links) · [widgets/widgets.cjs](#file-desktop-widgets-widgets-cjs) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links) · [books/book-search.cjs](#file-desktop-books-book-search-cjs) (links) · [canvas/blocks/nodes.mjs](#file-desktop-canvas-blocks-nodes-mjs) (links) · [canvas/layout/canvas-places.cjs](#file-desktop-canvas-layout-canvas-places-cjs) (links) · [canvas/layout/guides.mjs](#file-desktop-canvas-layout-guides-mjs) (links) · [canvas/layout/placements.mjs](#file-desktop-canvas-layout-placements-mjs) (links) · [canvas/views/edges.mjs](#file-desktop-canvas-views-edges-mjs) (links)
- Referenced by [README.md](#file-readme-md) (links) · [README.md](#file-desktop-readme-md) (links) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-dev-docs-issues-md"></a>

**[issues.md](../dev_docs/issues.md)** — Reviewed against the December 2026 structure migration. The original issue review used commit `85743fc`.

- Uses or references [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (links) · [agents/providers/models.mjs](#file-desktop-agents-providers-models-mjs) (links) · [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (links) · [agents/voice/pipeline-backend.cjs](#file-desktop-agents-voice-pipeline-backend-cjs) (links) · [app/window/activity.mjs](#file-desktop-app-window-activity-mjs) (links) · [app/window/main.mjs](#file-desktop-app-window-main-mjs) (links) · [app/window/recording.mjs](#file-desktop-app-window-recording-mjs) (links) · [app/window/settings.mjs](#file-desktop-app-window-settings-mjs) (links) · [app/workspace-config.cjs](#file-desktop-app-workspace-config-cjs) (links) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (links) · [books/LIBRORUM-FORMAT.md](#file-desktop-books-librorum-format-md) (links) · [books/book-store.cjs](#file-desktop-books-book-store-cjs) (links) · [browser/browser.cjs](#file-desktop-browser-browser-cjs) (links) · [canvas/blocks/chapter-blocks.cjs](#file-desktop-canvas-blocks-chapter-blocks-cjs) (links) · [canvas/editing/canvas-write.cjs](#file-desktop-canvas-editing-canvas-write-cjs) (links) · [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (links) · [canvas/search/search.mjs](#file-desktop-canvas-search-search-mjs) (links) · [canvas/views/canvas.css](#file-desktop-canvas-views-canvas-css) (links) · [guide/memory-and-context.md](#file-desktop-guide-memory-and-context-md) (links) · [guide/reading.md](#file-desktop-guide-reading-md) (links) · [guide/user-only.md](#file-desktop-guide-user-only-md) (links) · [test/browser-workflow-check.cjs](#file-desktop-test-browser-workflow-check-cjs) (links) · [test/canvas-features-check.cjs](#file-desktop-test-canvas-features-check-cjs) (links) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (links) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (links) · [ui/themes.cjs](#file-desktop-ui-themes-cjs) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
- Referenced by [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-dev-docs-project-structure-plan-md"></a>

**[project-structure-plan.md](../dev_docs/project-structure-plan.md)** — Implementation and verification record for the desktop application. Code is organized around the **feature that owns a change**. A developer following “tick a checkbox,” “read page 3,” or “run this utility every morning” should be able to find the operation, its stored state, and its tests together. Keep the route from the window or agent tool to that operation short enough to follow by reading imports.

- Uses or references [.github/workflows/build.yml](#file-github-workflows-build-yml) (links) · [README.md](#file-readme-md) (links) · [README.md](#file-desktop-readme-md) (links) · [RELEASE.md](#file-desktop-release-md) (links) · [WINDOWS-CHECK.md](#file-desktop-windows-check-md) (links) · [agents/helpers/agents.cjs](#file-desktop-agents-helpers-agents-cjs) (links) · [agents/helpers/session-view.cjs](#file-desktop-agents-helpers-session-view-cjs) (links) · [agents/memory/context-links.cjs](#file-desktop-agents-memory-context-links-cjs) (links) · [agents/memory/context-links.mjs](#file-desktop-agents-memory-context-links-mjs) (links) · [agents/memory/voice-memory.cjs](#file-desktop-agents-memory-voice-memory-cjs) (links) · [agents/providers/models.cjs](#file-desktop-agents-providers-models-cjs) (links) · [agents/triggers/triggers.cjs](#file-desktop-agents-triggers-triggers-cjs) (links) · [agents/triggers/triggers.test.cjs](#file-desktop-agents-triggers-triggers-test-cjs) (links) · [agents/voice/codex-backend.cjs](#file-desktop-agents-voice-codex-backend-cjs) (links) · [agents/voice/pipeline-backend.cjs](#file-desktop-agents-voice-pipeline-backend-cjs) (links) · [agents/voice/startup.cjs](#file-desktop-agents-voice-startup-cjs) (links) · [agents/voice/turn-tools.cjs](#file-desktop-agents-voice-turn-tools-cjs) (links) · [agents/voice/voice-tools.cjs](#file-desktop-agents-voice-voice-tools-cjs) (links) · [api-programs/api.cjs](#file-desktop-api-programs-api-cjs) (links) · [app/electron/PLATFORMS.md](#file-desktop-app-electron-platforms-md) (links) · [app/electron/main.cjs](#file-desktop-app-electron-main-cjs) (links) · [app/window/index.html](#file-desktop-app-window-index-html) (links) · [app/window/main.mjs](#file-desktop-app-window-main-mjs) (links) · [app/workspace.cjs](#file-desktop-app-workspace-cjs) (links) · [books/LIBRORUM-FORMAT.md](#file-desktop-books-librorum-format-md) (links) · [books/book-import.test.cjs](#file-desktop-books-book-import-test-cjs) (links) · [canvas/blocks/chapter-blocks.cjs](#file-desktop-canvas-blocks-chapter-blocks-cjs) (links) · [canvas/layout/chapter-flow.mjs](#file-desktop-canvas-layout-chapter-flow-mjs) (links) · [canvas/layout/layout.cjs](#file-desktop-canvas-layout-layout-cjs) (links) · [canvas/layout/layout.test.mjs](#file-desktop-canvas-layout-layout-test-mjs) (links) · [canvas/layout/page-reference.cjs](#file-desktop-canvas-layout-page-reference-cjs) (links) · [canvas/layout/panel-layout.cjs](#file-desktop-canvas-layout-panel-layout-cjs) (links) · [canvas/layout/panel-layout.test.cjs](#file-desktop-canvas-layout-panel-layout-test-cjs) (links) · [dev/readme-media.cjs](#file-desktop-dev-readme-media-cjs) (links) · [dev/structure-baseline.cjs](#file-desktop-dev-structure-baseline-cjs) (links) · [guide/access.md](#file-desktop-guide-access-md) (links) · [guide/apis.md](#file-desktop-guide-apis-md) (links) · [guide/books.md](#file-desktop-guide-books-md) (links) · [guide/browser.md](#file-desktop-guide-browser-md) (links) · [guide/chapters-and-pages.md](#file-desktop-guide-chapters-and-pages-md) (links) · [guide/commands.md](#file-desktop-guide-commands-md) (links) · [guide/dispatch.md](#file-desktop-guide-dispatch-md) (links) · [guide/export.md](#file-desktop-guide-export-md) (links) · [guide/guide.cjs](#file-desktop-guide-guide-cjs) (links) · [guide/guide.test.cjs](#file-desktop-guide-guide-test-cjs) (links) · [guide/index.md](#file-desktop-guide-index-md) (links) · [guide/keys-and-gestures.md](#file-desktop-guide-keys-and-gestures-md) (links) · [guide/mcp-and-sharing.md](#file-desktop-guide-mcp-and-sharing-md) (links) · [guide/memory-and-context.md](#file-desktop-guide-memory-and-context-md) (links) · [guide/models.md](#file-desktop-guide-models-md) (links) · [guide/overview.md](#file-desktop-guide-overview-md) (links) · [guide/panels.md](#file-desktop-guide-panels-md) (links) · [guide/reading.md](#file-desktop-guide-reading-md) (links) · [guide/secrets.md](#file-desktop-guide-secrets-md) (links) · [guide/sources.md](#file-desktop-guide-sources-md) (links) · [guide/themes.md](#file-desktop-guide-themes-md) (links) · [guide/triggers-and-schedules.md](#file-desktop-guide-triggers-and-schedules-md) (links) · [guide/troubleshooting.md](#file-desktop-guide-troubleshooting-md) (links) · [guide/tutorial.md](#file-desktop-guide-tutorial-md) (links) · [guide/user-only.md](#file-desktop-guide-user-only-md) (links) · [guide/widget-libraries.md](#file-desktop-guide-widget-libraries-md) (links) · [guide/widget-scripts.md](#file-desktop-guide-widget-scripts-md) (links) · [guide/widgets.md](#file-desktop-guide-widgets-md) (links) · [guide/writing.md](#file-desktop-guide-writing-md) (links) · [integrations/local-api.cjs](#file-desktop-integrations-local-api-cjs) (links) · [package.json](#file-desktop-package-json) (links) · [packaging/build.cjs](#file-desktop-packaging-build-cjs) (links) · [packaging/self-check.cjs](#file-desktop-packaging-self-check-cjs) (links) · [runtime/PLATFORMS.md](#file-desktop-runtime-platforms-md) (links) · [schedules.js](#file-desktop-schedules-js) (links) · [sources/SOURCES.md](#file-desktop-sources-sources-md) (links) · [sources/store.js](#file-desktop-sources-store-js) (links) · [test/LIVE-CHECKS.md](#file-desktop-test-live-checks-md) (links) · [test/electron-check.cjs](#file-desktop-test-electron-check-cjs) (links) · [test/structure-migration-check.cjs](#file-desktop-test-structure-migration-check-cjs) (links) · [test/voice-session-check.cjs](#file-desktop-test-voice-session-check-cjs) (links) · [ui/DESIGN.md](#file-desktop-ui-design-md) (links) · [ui/keys.mjs](#file-desktop-ui-keys-mjs) (links) · [widgets/widget-rows.test.cjs](#file-desktop-widgets-widget-rows-test-cjs) (links) · [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links) · [dev_docs/repository-map.md](#file-dev-docs-repository-map-md) (links) · [docs/media/maths.gif](#file-docs-media-maths-gif) (links) · [docs/media/voice.gif](#file-docs-media-voice-gif) (links) · [docs/media/widgets.gif](#file-docs-media-widgets-gif) (links) · [package.json](#file-package-json) (links)
- Referenced by [dev_docs/architecture-audit.md](#file-dev-docs-architecture-audit-md) (links) · [dev_docs/feature-lifecycles.md](#file-dev-docs-feature-lifecycles-md) (links) · [dev_docs/issues.md](#file-dev-docs-issues-md) (links)

<a id="file-dev-docs-repository-map-md"></a>

**[repository-map.md](../dev_docs/repository-map.md)** — Annotated directory tree and file catalogue, with links between direct repository consumers.

- Referenced by [README.md](#file-readme-md) (links) · [README.md](#file-desktop-readme-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

### docs/media

<a id="file-docs-media-maths-gif"></a>

**[maths.gif](../docs/media/maths.gif)** — Recorded demonstration of rendered mathematics.

- Referenced by [README.md](#file-readme-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-docs-media-voice-gif"></a>

**[voice.gif](../docs/media/voice.gif)** — Recorded demonstration of a voice interaction.

- Referenced by [README.md](#file-readme-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)

<a id="file-docs-media-widgets-gif"></a>

**[widgets.gif](../docs/media/widgets.gif)** — Recorded demonstration of live widgets.

- Referenced by [README.md](#file-readme-md) (links) · [dev_docs/project-structure-plan.md](#file-dev-docs-project-structure-plan-md) (links)
