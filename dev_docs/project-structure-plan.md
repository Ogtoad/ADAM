# Adam project structure

Implementation and verification record for the desktop application. Code is organized around the **feature that owns a change**. A developer following “tick a checkbox,” “read page 3,” or “run this utility every morning” should be able to find the operation, its stored state, and its tests together. Keep the route from the window or agent tool to that operation short enough to follow by reading imports.

A book is the workspace and the lifetime for its services. Its canvas, sources, credentials, settings, conversations and scheduled work can exist independently. The [48 feature lifecycles](feature-lifecycles.md) describe today's entry points, consumers and dependencies. The directory tree and ownership assignments below describe the migrated application.

See the [current-code architecture audit](architecture-audit.md) for reproduced defects, lifecycle ownership, and the migration checks run on the working tree.

## Directory tree

```text
desktop/
├── app/
│   ├── electron/          Main, preload, window creation and IPC adapters
│   ├── window/            Compose the library, active book and settings screens
│   └── workspace.cjs      Construct one book's services, wire them and close them
├── books/                 Library, open, lock, copy, import and book format versions
├── canvas/
│   ├── blocks/            Chapter order, stable block identity, rich text and media
│   ├── editing/           Editing operations, reconciliation and undo
│   ├── layout/            Flow, spans, pins, passage offsets and page references
│   ├── views/             Canvas surface, block frames, handles and selection
│   ├── search/            Match placed content and reveal it in the current layout
│   └── export/            Export a selection, chapter or book in the requested format
├── widgets/               Definitions, live state, actions, scripts and widget rendering
├── sources/
│   ├── connectors/        Files, Git, feeds, mail and persistent command producers
│   ├── store.js           Register sources, apply entry updates and read current snapshots
│   └── signals.js         Book journal, cursors, scoped subscriptions and delivery
├── schedules.js           Due occurrences, deadlines, cancellation and recovery
├── agents/
│   ├── voice/             Calls, watches, wake routing, pointer and card
│   ├── helpers/           Assignments, cancellation, logs and retained results
│   ├── providers/         Provider adapters, session handling and cache observations
│   ├── memory/            Retention, transcripts and linked working context
│   └── triggers/          Saved conditions and instructions that request agent work
├── shell/                 Command approval, execution and terminal sessions
├── browser/               Embedded sessions, inspection, sign-in and recording
├── api-programs/          Contract review, approval, execution and output mapping
├── wallet/                Credential storage, permitted uses and protected access
├── access/                Caller identity, grants and capability filtering
├── integrations/          External MCP clients, inbound sharing and AHP adapters
├── ui/                    Common controls, action routing, key bindings and theme
├── runtime/               OS process trees, native helpers and pseudoterminals
├── native/                The call module (adam-realtime, Rust) and its build
├── guide/                 Product guide consumed by people and agents
├── test/                  Multi-feature, Electron and packaged-app checks
├── dev/                   Developer tools and experiments
└── packaging/             Build, distribution and release verification
```

Inside a feature, start with named files for its operations and put unit tests beside them. Split a directory when it contains a distinct workflow with its own consumers. A renderer view can live beside the feature it presents. Keep Node, SQLite and Electron imports out of code shared with the renderer. The entry points and preload bridge still define the process boundary. A directory move grants no new runtime access.

**Agreed terminology.** A *process* is an OS program managed by the runtime. A *run* is an agent assignment tracked by `agents/`. **Activity** is the user-facing name for the panel showing both. Its existing source and tool identifier is `workspace.processes`.

## Where each workflow lives

Numbers refer to the [lifecycle inventory](feature-lifecycles.md#desired-features). The lead owner below is where a developer should start reading. The last column names the boundary they are likely to cross next.

| Workflows | Lead owner | Collaborators and handoff |
| --- | --- | --- |
| 01–03 open, protect, copy and import | books | App assembles services after opening. Agents apply provider retention. Each feature supplies its format migration or import mapping under the book format version. |
| 04 capabilities and tools | access | Feature operations declare required grants. App assembles the tool catalog and carries the caller into each invocation. |
| 05 read the guide | guide | Window and tool adapters read the same shipped content. |
| 06–10 chapters, rich blocks, flow, placement and undo | canvas | Editing commits logical changes. Layout computes fragments. Widget, terminal and browser owners supply the referenced content. |
| 11 interactions and 16 preferences | ui | Window assembles settings. Each feature validates its settings. Books persist book preferences. OS shortcut registration belongs to Electron. |
| 12–13 canvas search and page reads, 15 export | canvas | Search, page references and exporters consume the same block identity and passage offsets. Export selects its own paper and typography settings. |
| 14 book-wide retrieval | books (`book-search.cjs`), registered in app | Delegates to the permitted canvas, history, source and journal queries under the caller's grants. Each hit carries an excerpt and a typed reference for `book.readHit`. |
| 17 source panels | canvas/views | Sources owns snapshots and subscriptions. Canvas owns mounting and releasing the panel frame. |
| 18–20 compose, operate and script widgets | widgets | Canvas places the block. Sources supplies live values. Approved operations execute under the applicable grants. |
| 21 pointer and voice card | agents/voice | Canvas resolves the pointed passage. The window mounts the card for the call. |
| 22–25 read and populate sources | sources | Connectors submit batches. Signals delivers committed changes. Runtime owns child-process mechanics. |
| 26 journal and polling | signals | Access scopes reads. Tool and sharing adapters carry cursors. |
| 27–29 call watches, wake and saved agent triggers | agents | Signals delivers occurrences. The call owns a temporary watch. The book retains an enabled instruction. |
| 30 scheduled work | schedules | Dispatch to the helper or program owner. Journal due, started and finished occurrences. |
| 31–35 provider choice, voice backends and conversation control | agents | Wallet supplies permitted credentials. Runtime and audio adapters supply device or process access. |
| 36–40 helper runs, diagnosis, memory, remote sessions and cache usage | agents | AHP translates remote sessions. A run or session ID identifies the history shown in tools and views. |
| 41–42 command approval and terminal use | shell | Runtime controls processes. Cards, terminal blocks and tools are clients. |
| 43 credential use | wallet | Browser, shell, providers and programs request a specific authorized use. |
| 44 browse and inspect | browser | Canvas supplies bounds for an explicitly placed browser. The window supplies bounds for the recording overlay. |
| 45 recorded API utility | api-programs | Browser supplies recorded evidence. Wallet resolves credentials. Schedules can invoke the same approved operation. |
| 46–47 external tools and selective sharing | integrations | Outbound MCP follows the book configuration. Inbound requests use client identity, scoped discovery and the owning feature operation. |
| 48 release | packaging | Test consumes the built artifact and exercises startup against an isolated book. |

## Dependency and storage rules

1. **One entry point per business operation.** For example, a menu click, IPC request and agent tool can all request a canvas edit. The adapter translates input and preserves caller and revision. The canvas operation checks its invariants, commits once and returns the resulting IDs or conflict. Screen code handles focus and presentation.
2. **One writer per fact.** Books owns the database connection lifetime and format upgrade sequence. Canvas owns chapter order and placement. Widgets owns widget definitions and the rules for updating live values through sources. A feature can expose a query or a transactional write to another feature. Direct writes into a sibling's tables bypass that contract.
3. **Use a direct call when a result matters.** A scheduled program needs an outcome, so the scheduler calls the program runner. A source change may interest several independent readers, so it is published. App wires these dependencies at book open. Pass named operations to consumers and make shutdown release what startup acquired.
4. **Give derived data a rebuild path.** A page fragment derives from a logical block and layout inputs. A mounted widget derives its display from its definition and current values. Copies used for import, recovery or printing need an explicit producer, refresh point and consistency check. They should never become competing edit targets.
5. **Keep shared abstractions small.** A panel is a frame a placed object can use. A table or list is rich-text content. A widget is a behavior-bearing resource that a block can display. Introduce a helper for an observed shared rule with the same inputs, outputs and failure semantics. Plain functions and explicit dependencies suffice here.

### How features cooperate inside an open book

**Event → signal broadcast → matching subscriber → reaction.** An event describes an occurrence. Broadcasting delivers it to interested, authorized subscribers of this book. The subscriber owns its trigger condition and decides how to react. A reaction that starts work calls the owning feature with an explicit request and caller identity.

| Responsibility | Owner | Lifetime |
| --- | --- | --- |
| Store the current value and publish durable changes | The feature that changes the value, using the book transaction and journal | Book file |
| Filter and deliver events, resume by cursor, release subscriptions | Signals | Open book and individual subscriptions |
| Save what an object follows | The object’s feature, such as a widget’s binding or an enabled agent instruction | Book file |
| React while active | The mounted view, open session, or book service listening on behalf of the object | Until unmounted, session ended, or book closed |
| Authorize, execute and report an action | The target feature, using the caller’s grants | The operation and its recorded outcome |

**Example.** A CI run fails. The connector updates its source and records the change in the same transaction. A mounted widget redraws from current source state. An enabled agent instruction independently matches the event and requests an investigation. Closing the widget releases its subscription. The instruction remains enabled, and a reopened widget loads the current snapshot before following new events. The agent owns the resulting run, its cancellation and its history.

**Delivery and recovery.** A view can recover by taking a fresh snapshot. A subscriber that starts work needs a durable link between the event occurrence, the saved instruction and the resulting operation. Re-delivery should resolve to the existing operation. A later, distinct occurrence with the same payload must still be eligible. After interruption, reconcile an uncertain operation before retrying an external side effect. Credentials remain inside authorized operations; signals carry safe identifiers and changes.

**Implemented delivery.** A saved trigger subscribes through the book journal and checkpoints its source cursor. Its pending receipt combines the rule ID with the journal occurrence ID. A reopened book replays retained events and reconciles pending receipts with managed agent admission. An expired journal cursor starts at the current watermark. The scheduler already records occurrences, deadlines and outcomes and dispatches work directly. Keep that execution path until a signal subscriber can preserve those guarantees and replace it in one switch. Existing tool names can remain stable throughout.

**Acceptance scenario.** For two distinct CI failures separated by a recovery, an enabled instruction can start two investigations. Deliver the first event twice and it should still correspond to one investigation. Close and reopen the view and it should show the current CI state. Lock the book and its subscriptions and active book-owned work should shut down. Run these checks before moving files.

### Query scope

A search across the book can draw on several features. Canvas search finds placed content, agent history finds conversations and runs, and the change journal finds events. Each feature owns its queries and applies caller permissions. The book search (`book.search`, [book-search.cjs](../desktop/books/book-search.cjs)) asks those features for matches and returns a typed reference for each. A helper failure can open its run log even when nobody placed that run on a page. Configuration can expose settings the caller may inspect, the journal can expose permitted signals, and the wallet can expose authorized credential names and allowed uses. Credential values stay inside the wallet’s authorized use path and are excluded from search indexes and results.

## One item on the page, one block

A chapter contains ordered blocks. Every placed item has one stable block ID, a kind, a position in the chapter, kind-specific content or a resource reference, and any explicit placement preferences. A checklist is one widget block. Its checkbox and button are elements inside its definition. A terminal block holds a reference to a shell session. Both kinds can use the same frame and drag handles.

Lists and tables share the rich-text model. A list item carries its nesting level. A table groups text runs into rows and cells. Both use the same inline formatting.

Layout consumes the blocks in chapter order. Its inputs include column span, anchoring and pinning, together with the viewport and typography. Its output identifies the page, column and visible range of each fragment. A paragraph that continues onto the next page retains its block ID. A pinned widget reserves its footprint in each affected column. Page reads return the block IDs seen in that layout.

Moving a checklist edits its block placement. Ticking a box updates its live state. Reading terminal output follows the referenced session. Each kind supplies the rendering and behavior it needs while canvas navigation and placement use the common block model.

## Shortcuts, context menus and selection

Features own their actions. Rich text defines Bold, tables contribute Insert row below, and chapters define Rename chapter. Each action declares a stable ID, label, applicable targets, availability and handler. The UI resolves the target and presents applicable actions. Book settings map configurable shortcuts to action IDs, so rebinding updates the shortcut and its menu hint together.

- **Keyboard.** Resolve from the focused control or active modal. Give the innermost editor or embedded surface first claim, then its containing block, canvas and window. A modal confines routing to its own controls. Preserve terminal input, native field editing and the explicit book-search shortcut from a terminal. The optional system-wide talk key has its own registration.
- **Right-click.** Resolve from the pointer. Clicking inside an existing selection targets that selection. Clicking outside it targets the clicked cell, block, chapter or empty canvas position. Keep the resolved IDs and text offsets while the menu has focus. A primary click places the caret on empty space. The menu offers insertion at that position.
- **Availability.** For a multi-selection, offer an action when it applies to the whole selection, unless the action explicitly defines mixed-selection behavior. Omit irrelevant actions. Disable an applicable action when temporarily unavailable, such as Undo with an empty history. Recheck the target and permissions at execution, including after a reflow or concurrent edit. The action-routing check inserts a paragraph between the captured endpoints and verifies that the stale action is refused.

### Actions offered on the page

A right-click on empty canvas space should act on the clicked position. A right-click on content should act on that content or its selection. Apply this to the existing menu as follows.

| Current entry | Proposed home |
| --- | --- |
| Import from another book | Keep the existing book-menu action. Remove the duplicate from empty space and text blocks. |
| Terminal | Remove the launcher from page and block context menus. |
| Browser | Offer under **Insert here** on empty space for a deliberately placed browser. |
| Record a workflow | Open the browser in a temporary window overlay for the user to demonstrate the workflow. Show recording status and Stop in the overlay. Remove the page and block launchers. |
| Processes | Remove the page launcher. Proposed presentation for **Activity** is a window-level view opened on demand, so inspecting work does not insert a widget or reflow the chapter. The visual design is open. |
| Dispatch work | The user asks the agent for an outcome. The agent dispatches helper work as needed. Remove the manual dispatch form from the page workflow and preserve the agent operation. |

**Recording overlay.** Browser owns the session and capture. The window presents its native view above the canvas. Recording an existing browser should reuse its session so the current page and sign-in carry through. On Stop, save the recording for review, dismiss the overlay and return focus to the previous view. An explicitly placed browser resumes in its original frame. A recording started from a URL needs no chapter block or panel row.

## What to merge or remove

These were the five agreed decisions before implementation. The verification record below links each migration to the checks that allowed it to proceed.

| Decision | Why and what survives |
| --- | --- |
| Merge numeric placement validation. | A saved panel checks column, span and top in `validatePanel`. A patch checks column and top in `arrangePlacement`. A saved span passes through two checks in succession. Give both paths one validator for the resolved numeric fields. Keep patch clearing, legacy `columnStart`, page membership, panel-kind checks and caller-facing errors at their current boundaries. [Full panel validation](../desktop/canvas/layout/layout.cjs) · [Patch validation](../desktop/canvas/layout/panel-layout.cjs) · [Existing cases](../desktop/canvas/layout/panel-layout.test.cjs) |
| Fold signal delivery into the source/journal package for now. | A source batch already writes current entries and journal events transactionally, and the same store exposes scoped subscriptions. Give the delivery code a named module there. Keep its book-wide interface for agent, schedule and sharing callers. A separate service, database or second broadcast path adds no demonstrated value. [LiveSources](../desktop/sources/store.js) · [Journal lifecycle](feature-lifecycles.md#feature-26) |
| Drop the proposed schedules directory. | The scheduler already has an identifiable module with occurrence claims, deadlines and recovery. A single named file can own that behavior. Helper and API-program execution stay with their respective owners. [Scheduler](../desktop/schedules.js) |
| Remove editing commands from the layout registrar. | Move `canvas.edit` to canvas editing and leave placement operations with layout. The public command and revision contract survive. Once each operation is registered by its owner, remove the mixed registrar and its workspace wiring. [Current registration](../desktop/canvas/layout/layout.cjs) |
| Retire widget mirror writes only after a portability replacement exists. | Live values serve mounted widgets. Portable rows currently support copy, import and reopening. First exercise those flows with an existing book and the new read/write path. Remove the mirror only when the replacement supplies the same values at every supported save or copy point. [Widget lifecycle](feature-lifecycles.md#feature-18) |

A panel frame, a rich-text table and a temporary call watch each have useful behavior. Their scope fits inside canvas views, rich text and voice respectively. None needs its own top-level subsystem. Widget actions and saved agent triggers both react to input, but only the saved instruction carries book-lifetime enablement and delivery history. They can call the same target operation while retaining different lifecycles.

## Where consolidation pays off first

| Evidence in the starting checkout | Change and deletion criterion |
| --- | --- |
| The host already imports passage functions and pin anchoring from the renderer. [Chapter persistence](../desktop/canvas/blocks/chapter-blocks.cjs) · [Workspace](../desktop/app/workspace.cjs) · [Flow](../desktop/canvas/layout/chapter-flow.mjs) | Move the existing pure functions into canvas/layout and point both consumers there. Keep DOM measurement in the renderer. Delete the old import paths once storage round trips and rendered passage offsets still agree. |
| A widget definition, live source values and a portable row all participate in reopening a widget. [Widget lifecycle](feature-lifecycles.md#feature-18) | Give widgets one update and restore path. Give canvas one placement read model. Keep the portability copy until copy/import/reopen agree on values, authors, bindings and IDs. Then retire redundant write paths independently. |
| Workspace assembly also participates in placement, page references and command registration. [Workspace](../desktop/app/workspace.cjs) · [Page references](../desktop/canvas/layout/page-reference.cjs) | Move each operation to its feature with its tests and leave a thin registration adapter. Keep public tool names, argument shapes and authorization stable. Remove forwarding wrappers after the last internal caller moves. |
| Tool, menu and keyboard entry points select targets differently. [Interactions](feature-lifecycles.md#feature-11) · [Current bindings](../desktop/ui/keys.mjs) | Share the feature action's availability and execution. Preserve keyboard focus, right-click hit testing and tool ID lookup as distinct input paths. Remove per-surface copies of action semantics after all three select the intended target. |
| Saved triggers and schedules both start work but record different identities and recovery state. [Triggers](../desktop/agents/triggers/triggers.cjs) · [Schedules](../desktop/schedules.js) | Reuse the target operation. Keep occurrence generation, claims and deadlines with their owners. A common job runner would need demonstrated identical retry and cancellation behavior before extraction. |
| The API implementation imports a value-filling helper from widget actions. [API implementation](../desktop/api-programs/api.cjs) | Compare both callers' input grammar, missing-value handling and allowed substitutions. If their contracts match, extract that function and its cases into a narrowly named module. Keep program approval and widget interaction separate. |

## How to evaluate extensibility and performance

For each migration slice, name the expected benefit and how to check it. For extensibility, record which modules and public contracts must change for a representative feature change. For performance, measure the elapsed time of a user action. A directory move can make an owner easier to find without changing runtime cost.

**Hide decisions that can change independently.** Moving browser recording into an overlay should change view attachment, focus and cleanup while preserving session identity, capture, redaction and archive format. Similarly, callers address a passage by logical block ID and offset within its chapter. Layout owns how that address maps to a page and column at a given width. [Parnas, *On the Criteria to Be Used in Decomposing Systems into Modules*](https://doi.org/10.1145/361598.361623)

**Share a rule when a correction belongs to every caller.** Start with numeric placement validation. Saved panels and patches must agree on valid spans, while the patch handler owns clearing a field. Triggers and schedules can share agent dispatch while each owns its occurrence and recovery rules. A menu, shortcut and agent tool can share a canvas edit while resolving their targets separately. Removing Terminal from the menu should change menu composition alone. [Metz, *The Wrong Abstraction*](https://sandimetz.com/blog/2016/1/20/the-wrong-abstraction)

**Measure the complete interaction.** If database work takes 10% of elapsed time, doubling its speed saves 5% overall, assuming the rest is unchanged. In Adam, the save path clones the canvas model and crosses IPC, and pagination walks blocks and measures available space. Their relative costs are open. [Amdahl’s paper](https://doi.org/10.1145/1465482.1465560) · [Canvas save path](../desktop/app/window/main.mjs) · [Pagination loop](../desktop/canvas/layout/chapter-flow.mjs)

### First refactor checks

Use the same saved book with a long chapter and a pinned two-column widget. Record the revision, viewport, font and column settings so the before-and-after runs can be repeated.

- **Extensibility.** Capture an agent page reference and a search hit for a known passage. Change one pagination rule, such as the sentence split, and reflow. Verify the captured reader still returns the original passage and the search hit navigates to its current fragment. Record which modules needed edits, what each edit was for, and whether any caller’s contract changed.
- **Efficiency.** Repeat an identical edit near the start and near the end of the chapter. Report each position separately. Time keystroke to first painted change and edit to acknowledged database commit. Record sample count, median and 95th percentile for each, plus blocks measured and bytes of canvas payload sent over IPC per edit. Compare the same workloads before and after the change.
- **Decision.** Proceed with the placement-validator merge on correctness evidence. If layout measurement dominates typing latency, try incremental reflow. If cloning or transfer dominates save latency, try a smaller edit payload. Use the same measurements and passage checks to judge each experiment before introducing a cache or changing storage.

#### Layout verification on Linux

The focused Electron 43 checks exercise the working app. The panel test records the passage text, anchor offset, projected owner and screen bounds independently of page count. The table check uses its logical block ID to find the projected page and verifies its bounds against the rendered columns.

| Viewport | Panel following | Two-column table width | Tall widget height / column | Widget body / content |
| --- | --- | ---: | ---: | ---: |
| 3440×1394, maximized | 2 pages. Passage and panel move to page 2. Panel 560.5×73.5 px. | 1050.2 px | 1263.4 / 1282.3 px | 1021 / 4669 px |
| 1024×720 | 2 pages at the first successful observation. Same passage and panel owner. Panel 272.3×35.7 px. | 561.2 px | 612.9 / 622.0 px | 953 / 4669 px |

The original default-size panel timeout was a fixture condition. It waited for at least three pages even when the passage and panel had both moved to the second. The earlier small-window table lookup tied the table to the page submitted to `canvas.write`. Looking up the projected owner permits legitimate table movement. In the successful runs the submitted and projected owners coincided.

The earlier default-size failure measured 5596.9 px of uncapped widget in a 1282.3 px column on the intended page. A controlled baseline run produced the same dimensions by hiding the BrowserWindow immediately before creating the widget. Showing the same window allowed the scheduled layout measurement to cap the widget at 1263.4 px without another model edit. The original run omitted window visibility, so the controlled run establishes a mechanism for the failure and leaves that earlier window state unknown. The full check keeps automatic columns through the size assertion, makes sure the document is visible and measures the settled bounds. It uses one spread for adjacent-page wheel assertions and four columns for the voice clearance case. Two fresh full canvas runs passed at each viewport. Three additional instrumented default runs also passed.

#### Passage and edit measurements

The working-tree refactor and baseline `39414a3` reopened byte-identical copies of the saved 60-paragraph fixture (saved revision 6, SHA-256 `f3eb71c4f4bcc44ca20477ae9c07bc6ca71d4bf93b8f72e69dbe00b0bc626ce8`). The 1024×720 viewport used dark theme, serif at 18 px and two fixed columns. The eight-page measurement fixture was at revision 12 in the baseline and revision 11 in the refactor when the edit series began, after the split experiment and navigation. Each sample inserted the same character at the start of the target paragraph and restored the original text before the next sample.

Replacing sentence-aware splitting with a fit-offset cut took one edit in [chapter-flow.mjs](../desktop/canvas/layout/chapter-flow.mjs). Both trees moved the search hit for the same logical offset 5072 from a fragment beginning at 4828 to one beginning at 4846. Selecting the result in the search bar highlighted the new fragment. The captured voice `read.page` returned a deep-equal result after reflow, including text, offsets and the pinned widget. Tool contracts stayed the same. The measurement harness modifies the copied window module to invalidate pagination and record timings, and leaves the shipped renderer free of test hooks.

| Tree | Edit position | Samples | Paint proxy median / p95 | Commit median / p95 | Measurement calls median / p95 | Save payload median / p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | Start | 10 | 6.5 / 19.3 ms | 228.9 / 232.2 ms | 91 / 91 | 42,898 / 42,898 B |
| Baseline | End | 10 | 9.0 / 19.9 ms | 228.9 / 229.3 ms | 91 / 91 | 42,906 / 42,906 B |
| Refactor | Start | 10 | 7.0 / 17.8 ms | 226.4 / 231.6 ms | 91 / 91 | 42,898 / 42,898 B |
| Refactor | End | 10 | 11.6 / 18.9 ms | 226.8 / 229.3 ms | 91 / 91 | 42,906 / 42,906 B |

The paint proxy is the animation frame after the updated text first becomes paintable. Commit time ends at the renderer receiving the successful save acknowledgement. The block count is pagination measurement calls, which can revisit a block. Payload sizes are the UTF-8 JSON size of the arguments sent to `canvas.save`, a repeatable estimate for the IPC payload. Quantiles use nearest rank. The 220 ms save debounce accounts for most observed acknowledgement time. The measured edit costs support proceeding with the ownership move without an incremental layout or save-payload experiment.

Replay `book-followups`, `canvas-geometry` and `canvas-features` with the [isolated Electron invocation](architecture-audit.md#verification-and-replay), with and without `ADAM_CHECK_SIZE=1024x720`. The matched-performance replay instructions use the checked-in book and probe (`desktop/dev/canvas-refactor-probe.cjs`) on disposable trees. Fixture and commands: `desktop/test/fixtures/canvas-refactor/README.md` · Raw samples: `desktop/test/fixtures/canvas-refactor/samples.json`. The probe and the fixtures were removed on `block-canvas`.


## Migration in reviewable slices

The table preserves the original sequence and acceptance criteria. The verification record that follows links the resulting implementation and checks.

The 9 December audit traced all 48 lifecycles in the working tree based on `85743fc`, including uncommitted changes. The Linux source suite reported 529 passes, 12 skips and zero failures. Focused Electron checks passed for chapter flow, captured page reads, editing and keybindings. That audit left provider sign-in, physical audio, packaged releases and interactive performance open. See the migration evidence below for the subsequent Linux checks. [Audit evidence and replay instructions](architecture-audit.md#verification-and-replay)

| Order | Change | Acceptance check |
| --- | --- | --- |
| 1 | Merge numeric placement validation for full saves and patches. Record tool contracts, the test discovery list and representative saved books before moving files. | Both entry points agree on valid ranges. Preserve patch clearing, legacy fields and caller-facing errors. |
| 2 | Fix the two panel search defects in the existing shared query and navigation path. A page-scoped query can return a panel from another page. Selecting a panel hit from another chapter drops its chapter ID. | Search page 1 for a panel placed only on page 2. Verify it is excluded. Select a panel hit from another chapter in the search bar and verify its chapter opens and the panel is highlighted. |
| 3 | Establish reliable layout checks before moving passage and anchor code. The panel-following test timed out twice at the default size and passed at 1024×720. The broader canvas test timed out on tall-widget sizing at default size and failed on table lookup at 1024×720. | Report page count, resolved passage, panel owner page and measured bounds separately. Verify table location and widget sizing at both viewports. Determine whether each failure comes from rendering or the test fixture. |
| 4 | Move passage addressing with its consumers. SQLite already stores logical blocks. Editing and search still use page projections, and saving sends a cloned canvas model. | After reflow, a captured agent page read returns the original passage and live search opens its current fragment. Measure reflow and save costs before changing storage or adding caching. |
| 5 | Introduce separate widget resource and placement IDs. Today one panel ID identifies placement, live state and actions. Two placements sharing one widget is a proposed capability. | Mount one widget twice, change a value from either view and remove one placement. Verify the surviving view and its state through copy, import and reopen. Establish last-view removal behavior before retiring mirror writes. |
| 6 | Identify trigger delivery by journal occurrence and rule ID. The audited rule observed two distinct failures with identical payloads but started one turn. Keep schedule deadlines and recovery with the scheduler. | Two distinct failures produce two deliveries. Replaying one occurrence produces one delivery for that rule. Interrupt after claim and before dispatch, reopen, and verify recovery before sharing execution logic. |
| 7 | Move remaining operation registrations and tests one workflow at a time. Exercise connected workflows in a packaged build. | Compare test discovery before and after each move. Verify caller grants, cancellation and shutdown. Open a book, start a call, edit a passage, interact with a widget, approve a command, change chapter, then lock and reopen. |

### Verification record

| Slice | Evidence |
| --- | --- |
| 1 | [Full-save and patch comparisons](../desktop/canvas/layout/panel-layout.test.cjs) cover bounds, legacy fields and clearing. The [compatibility check](../desktop/dev/structure-baseline.cjs) compares the original 103 discovered test files, four caller tool catalogs and two frozen format-4 books. |
| 2 | The `panel-search` Electron check excludes the panel on the other page, then opens and highlights it from a different chapter. [Electron checks](../desktop/test/electron-check.cjs) |
| 3–4 | Both viewports, repeated canvas checks, the controlled hidden-window reproduction, before/after reflow, paired edit timings and raw samples are recorded in [layout verification](#layout-verification-on-linux). |
| 5 | The [widget placement checks](../desktop/widgets/widget-rows.test.cjs) verify shared state and final removal, the [import check](../desktop/books/book-import.test.cjs) verifies identity remapping and the `widget-placements` Electron check exercises both views. The format-5 tests verify upgrade rollback on conflicting definitions. |
| 6 | [Trigger tests](../desktop/agents/triggers/triggers.test.cjs) cover equal-valued occurrences, duplicate delivery, loss of a live subscriber, an unacknowledged voice handoff and reopening on either side of managed command admission. The scheduler retains its deadline and cancellation tests. |
| 7 | Commands now register with their owning features. [Connected package check](../desktop/test/structure-migration-check.cjs) and [release self-check](../desktop/packaging/self-check.cjs) exercise the assembled application. A focused selection export also exercises logical ranges, the window menu and the export formatter. |

The Linux source suite passed 598 of 609 tests with the packaged native process helper (11 platform-specific skips) and 597 of 609 under the Python fallback (12 skips). All 10 native process ownership and shutdown tests passed, including their fallback replay. The packaged Electron runtime loaded the native call module and enumerated 25 voice entries. The connected package test checked all 27 guide topics, a call against local services, a widget click, a shell approval, Activity, reflow, and a protected book reopen with its linked file, authored note, call history and passage intact.

The review follow-up added focused Electron checks for the format-1 migration through undo and export (`migrated-book`), Settings (`settings-review`), and image and workspace-pin destinations (`panel-search`). Trigger recovery tests cover an interrupted voice acknowledgement. The Linux source suite reported 598 passes and 12 skips. The four focused Electron checks passed on the development checkout. [Electron checks](../desktop/test/electron-check.cjs) · [Recovery tests](../desktop/agents/triggers/triggers.test.cjs)

Integration with main through `41a9f94` preserved worker-steering recovery, per-run voice acknowledgements, provider shutdown and discovery timeouts, resize outlines, selection navigation, and the isolated real-app runner. The merged Linux source suite passed 602 tests with 12 skips. The full development Electron check passed on its own display, including the two-wheel-event layout regression. Focused checks additionally verified helper placement, pinned reflow through unpinning, recording layout, page menus and format-1 migration.

The **pre-review Linux x64 archive** (Electron 43.8.9, SHA-256 `73663947c30fb5250f2a78f348f6940d785b57902e6445977c55557a53d07cce`) passed the full packaged self-check on two isolated Xvfb displays. The 1920×1200 run reported 103 passes in 194 seconds and the 3440×1394 run reported 103 in 192 seconds. The same archive independently passed the connected migration workflow at large and small sizes, plus action routing, selection export, panel search, widget placements, recording and geometry checks. [Replay the package checks](../desktop/RELEASE.md#proving-a-build)

Windows x64 and macOS arm64 archives were cross-built on Linux. Their checksums and startup paths were checked inside the archives. Both used the CLI fallback for calls. The Mac cross-build used the Python process helper fallback. Physical microphone and speaker behavior, authenticated live services and native Windows/macOS execution remain field checks.

## Documentation and context checklist

Use this as the migration tracking list. Check each group after its feature lands and record the commit or check beside it. Update ownership and path references on the move itself. Publish changes to user instructions when the behavior ships.

- [x] **Activity panel rename.** Remove the page-menu launcher. Verify that opening Activity via the existing shortcut leaves chapter content and layout intact. Update the title, shortcut label and guide examples. Keep `workspace.processes` available to existing callers.

### Repository references

- [x] **Developer orientation.** Update the repository layout, build commands, ownership and storage descriptions. Check the first-run examples against a packaged book. [README.md](../README.md) · [README.md](../desktop/README.md)
- [x] **Architecture and open issues.** Rebuild the file tree and caller links, retrace the 48 workflows from their new entry points, and resolve issues against acceptance evidence. Record deviations and mark completed migration steps in this plan. [repository-map.md](repository-map.md) · [feature-lifecycles.md](feature-lifecycles.md) · [issues.md](issues.md) · [project-structure-plan.md](project-structure-plan.md)
- [x] **Stored and live data.** Document the actual schema, migrations, placement identifiers, widget restore path, journal transactions, cursor behavior and subscription teardown. Distinguish durable rows from computed page fragments. [LIBRORUM-FORMAT.md](../desktop/books/LIBRORUM-FORMAT.md) · [SOURCES.md](../desktop/sources/SOURCES.md)
- [x] **Desktop and runtime boundaries.** Relocate these references with their owners. Correct process boundaries, action routing, platform adapters, relative code paths and the handoff from book shutdown to process cleanup. [DESIGN.md](../desktop/ui/DESIGN.md) · [PLATFORMS.md](../desktop/app/electron/PLATFORMS.md) · [PLATFORMS.md](../desktop/runtime/PLATFORMS.md)
- [x] **Release and field checks.** Review package contents, invocation paths and expected observations against the final build. Update platform or device instructions when the corresponding workflow changes. [RELEASE.md](../desktop/RELEASE.md) · [WINDOWS-CHECK.md](../desktop/WINDOWS-CHECK.md) · [LIVE-CHECKS.md](../desktop/test/LIVE-CHECKS.md) · [Voice session check](../desktop/test/voice-session-check.cjs)

### Shipped guide

Topic filenames are public identifiers for guide.read. Review these groups when their workflow lands. A move of internal code alone can be closed by confirming the existing example still works.

- [x] **Orientation.** Walk through first use and recovery. Update navigation, terminology and examples that changed. [index.md](../desktop/guide/index.md) · [overview.md](../desktop/guide/overview.md) · [tutorial.md](../desktop/guide/tutorial.md) · [troubleshooting.md](../desktop/guide/troubleshooting.md)
- [x] **Book and canvas.** Check logical IDs, selection and editing, captured page references, search scope and export layout against a reopened book. [books.md](../desktop/guide/books.md) · [chapters-and-pages.md](../desktop/guide/chapters-and-pages.md) · [writing.md](../desktop/guide/writing.md) · [reading.md](../desktop/guide/reading.md) · [export.md](../desktop/guide/export.md)
- [x] **Interaction.** Check focus and right-click targets, rebinding, frame controls, pinning and available space. [keys-and-gestures.md](../desktop/guide/keys-and-gestures.md) · [themes.md](../desktop/guide/themes.md) · [panels.md](../desktop/guide/panels.md)
- [x] **Widgets.** Check definition and live state, actions, script approval, library loading and what survives removing a view. [widgets.md](../desktop/guide/widgets.md) · [widget-scripts.md](../desktop/guide/widget-scripts.md) · [widget-libraries.md](../desktop/guide/widget-libraries.md)
- [x] **Live work.** Verify snapshot, cursor, subscriber, wake and scheduled-work examples against their distinct lifetimes. [sources.md](../desktop/guide/sources.md) · [triggers-and-schedules.md](../desktop/guide/triggers-and-schedules.md)
- [x] **Agents.** Verify helper handoffs, provider selection, retained results, context links and session recovery. Keep user-visible role names aligned with actual UI labels. [dispatch.md](../desktop/guide/dispatch.md) · [models.md](../desktop/guide/models.md) · [memory-and-context.md](../desktop/guide/memory-and-context.md)
- [x] **Access and integrations.** Verify callers, approval boundaries, wallet examples, recorded contracts, tool discovery and external sharing. [access.md](../desktop/guide/access.md) · [user-only.md](../desktop/guide/user-only.md) · [secrets.md](../desktop/guide/secrets.md) · [commands.md](../desktop/guide/commands.md) · [browser.md](../desktop/guide/browser.md) · [apis.md](../desktop/guide/apis.md) · [mcp-and-sharing.md](../desktop/guide/mcp-and-sharing.md)

### Context assembled at runtime

These surfaces can teach an agent obsolete behavior even when every Markdown page is current. The paths below identify today’s entry points. Follow their registrations to the new owners during migration.

- [x] **Voice and helper instructions.** Review the default role, tool guide, aliases, parameter descriptions and dispatch instructions. Compare the actual tool list and startup context for each backend. Preserve user-saved prompt overrides. [startup.cjs](../desktop/agents/voice/startup.cjs) · [turn-tools.cjs](../desktop/agents/voice/turn-tools.cjs) · [voice-tools.cjs](../desktop/agents/voice/voice-tools.cjs) · [agents.cjs](../desktop/agents/helpers/agents.cjs)
- [x] **Live context and durable references.** Check how passages, selections, sessions, results and prior conversations are described to agents. Resolve existing links in a reopened book after reflow. Preserve authored notes and historical transcripts. [context-links.cjs](../desktop/agents/memory/context-links.cjs) · [context-links.mjs](../desktop/agents/memory/context-links.mjs) · [page-reference.cjs](../desktop/canvas/layout/page-reference.cjs) · [voice-memory.cjs](../desktop/agents/memory/voice-memory.cjs) · [session-view.cjs](../desktop/agents/helpers/session-view.cjs)
- [x] **Tool and guide discovery.** Follow all feature tool registrations, published schemas, examples and shared-client instructions. Compare discovery as a user, helper and restricted client. In the packaged app, enumerate the guide and read each topic by its existing ID. [workspace.cjs](../desktop/app/workspace.cjs) · [local-api.cjs](../desktop/integrations/local-api.cjs) · [guide.cjs](../desktop/guide/guide.cjs) · [guide.test.cjs](../desktop/guide/guide.test.cjs)
- [x] **Backend-specific context.** Exercise the instructions and tools each provider actually receives. Check resume and prompt-prefix assumptions when the assembled context changes. [codex-backend.cjs](../desktop/agents/voice/codex-backend.cjs) · `realtime-backend.cjs` (removed on `block-canvas`) · [pipeline-backend.cjs](../desktop/agents/voice/pipeline-backend.cjs) · [models.cjs](../desktop/agents/providers/models.cjs)
- [x] **Executable examples and path consumers.** Reconcile documented commands with test discovery, build inputs, preload and renderer paths, CI and packaged self-checks. Exercise each moved entry point from the same directory the docs specify. [package.json](../package.json) · [package.json](../desktop/package.json) · [Electron entry point](../desktop/app/electron/main.cjs) · [Window entry point](../desktop/app/window/index.html) · [build.yml](../.github/workflows/build.yml) · [build.cjs](../desktop/packaging/build.cjs) · [self-check.cjs](../desktop/packaging/self-check.cjs)
- [x] **README demonstrations.** Review captions and recordings if visible behavior changes. Refresh affected demonstrations from the final UI. [readme-media.cjs](../desktop/dev/readme-media.cjs) · [voice.gif](../docs/media/voice.gif) · [widgets.gif](../docs/media/widgets.gif) · [maths.gif](../docs/media/maths.gif)

[Feature lifecycles](feature-lifecycles.md) · [Current repository map](repository-map.md) · [Product guide](../desktop/guide/index.md)
