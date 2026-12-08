# Adam project structure

Discussion draft for the desktop application. Organize code around the **feature that owns a change**. A developer following “tick a checkbox,” “read page 3,” or “run this utility every morning” should be able to find the operation, its stored state, and its tests together. Keep the route from the window or agent tool to that operation short enough to follow by reading imports.

A book is the workspace and the lifetime for its services. Its canvas, sources, credentials, settings, conversations and scheduled work can exist independently. The [48 feature lifecycles](feature-lifecycles.md) describe today's entry points, consumers and dependencies. The directory tree and ownership assignments below are the proposed destination.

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
| 14 book-wide retrieval (proposed) | open-book query assembled in app | Delegate to permitted canvas, history, source and journal queries. Each owner returns an excerpt and a destination. |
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

**Current code and migration.** Reuse the existing subscription API. Today saved source triggers match live entry changes, record a claim derived from the instruction and entry contents, then batch delivery in memory. A claim and a started agent operation are separate steps. Test interrupted delivery and repeated equal-valued events before migrating that path. The scheduler already records occurrences, deadlines and outcomes and dispatches work directly. Keep that execution path until a signal subscriber can preserve those guarantees and replace it in one switch. Existing tool names can remain stable throughout.

**Acceptance scenario.** For two distinct CI failures separated by a recovery, an enabled instruction can start two investigations. Deliver the first event twice and it should still correspond to one investigation. Close and reopen the view and it should show the current CI state. Lock the book and its subscriptions and active book-owned work should shut down. Run these checks before moving files.

### Query scope

A search across the book can draw on several features. Canvas search finds placed content, agent history finds conversations and runs, and the change journal finds events. Each feature owns its queries and applies caller permissions. A future unified search can ask those features for matches and return a destination for each. A helper failure can open its run log even when nobody placed that run on a page. Configuration can expose settings the caller may inspect, the journal can expose permitted signals, and the wallet can expose authorized credential names and allowed uses. Credential values stay inside the wallet’s authorized use path and are excluded from search indexes and results.

## One item on the page, one block

A chapter contains ordered blocks. Every placed item has one stable block ID, a kind, a position in the chapter, kind-specific content or a resource reference, and any explicit placement preferences. A checklist is one widget block. Its checkbox and button are elements inside its definition. A terminal block holds a reference to a shell session. Both kinds can use the same frame and drag handles.

Lists and tables share the rich-text model. A list item carries its nesting level. A table groups text runs into rows and cells. Both use the same inline formatting.

Layout consumes the blocks in chapter order. Its inputs include column span, anchoring and pinning, together with the viewport and typography. Its output identifies the page, column and visible range of each fragment. A paragraph that continues onto the next page retains its block ID. A pinned widget reserves its footprint in each affected column. Page reads return the block IDs seen in that layout.

Moving a checklist edits its block placement. Ticking a box updates its live state. Reading terminal output follows the referenced session. Each kind supplies the rendering and behavior it needs while canvas navigation and placement use the common block model.

## Shortcuts, context menus and selection

Features own their actions. Rich text defines Bold, tables contribute Insert row below, and chapters define Rename chapter. Each action declares a stable ID, label, applicable targets, availability and handler. The UI resolves the target and presents applicable actions. Book settings map configurable shortcuts to action IDs, so rebinding updates the shortcut and its menu hint together.

- **Keyboard.** Resolve from the focused control or active modal. Give the innermost editor or embedded surface first claim, then its containing block, canvas and window. A modal confines routing to its own controls. Preserve terminal input, native field editing and the explicit book-search shortcut from a terminal. The optional system-wide talk key has its own registration.
- **Right-click.** Resolve from the pointer. Clicking inside an existing selection targets that selection. Clicking outside it targets the clicked cell, block, chapter or empty canvas position. Keep the resolved IDs and text offsets while the menu has focus. Right-clicking empty space can offer Write here using the clicked position.
- **Availability.** For a multi-selection, offer an action when it applies to the whole selection, unless the action explicitly defines mixed-selection behavior. Omit irrelevant actions. Disable an applicable action when temporarily unavailable, such as Undo with an empty history. Recheck the target and permissions at execution, including after a reflow or concurrent edit.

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

These five decisions are agreed. Start with the shared placement validator. Keep widget mirror writes until copy, import and reopen checks pass with existing books.

| Decision | Why and what survives |
| --- | --- |
| Merge numeric placement validation. | A saved panel checks column, span and top in `validatePanel`. A patch checks column and top in `arrangePlacement`. A saved span passes through two checks in succession. Give both paths one validator for the resolved numeric fields. Keep patch clearing, legacy `columnStart`, page membership, panel-kind checks and caller-facing errors at their current boundaries. [Full panel validation](../desktop/host/layout.cjs) · [Patch validation](../desktop/host/panel-layout.cjs) · [Existing cases](../desktop/host/panel-layout.test.cjs) |
| Fold signal delivery into the source/journal package for now. | A source batch already writes current entries and journal events transactionally, and the same store exposes scoped subscriptions. Give the delivery code a named module there. Keep its book-wide interface for agent, schedule and sharing callers. A separate service, database or second broadcast path adds no demonstrated value. [LiveSources](../desktop/sources/index.js) · [Journal lifecycle](feature-lifecycles.md#feature-26) |
| Drop the proposed schedules directory. | The scheduler already has an identifiable module with occurrence claims, deadlines and recovery. A single named file can own that behavior. Helper and API-program execution stay with their respective owners. [Scheduler](../desktop/sources/schedules.js) |
| Remove editing commands from the layout registrar. | Move `canvas.edit` to canvas editing and leave placement operations with layout. The public command and revision contract survive. Once each operation is registered by its owner, remove the mixed registrar and its workspace wiring. [Current registration](../desktop/host/layout.cjs) |
| Retire widget mirror writes only after a portability replacement exists. | Live values serve mounted widgets. Portable rows currently support copy, import and reopening. First exercise those flows with an existing book and the new read/write path. Remove the mirror only when the replacement supplies the same values at every supported save or copy point. [Widget lifecycle](feature-lifecycles.md#feature-18) |

A panel frame, a rich-text table and a temporary call watch each have useful behavior. Their scope fits inside canvas views, rich text and voice respectively. None needs its own top-level subsystem. Widget actions and saved agent triggers both react to input, but only the saved instruction carries book-lifetime enablement and delivery history. They can call the same target operation while retaining different lifecycles.

## Where consolidation pays off first

| Evidence in today's checkout | Change and deletion criterion |
| --- | --- |
| The host already imports passage functions and pin anchoring from the renderer. [Chapter persistence](../desktop/host/chapter-blocks.cjs) · [Workspace](../desktop/host/workspace.cjs) · [Flow](../desktop/renderer/chapter-flow.mjs) | Move the existing pure functions into canvas/layout and point both consumers there. Keep DOM measurement in the renderer. Delete the old import paths once storage round trips and rendered passage offsets still agree. |
| A widget definition, live source values and a portable row all participate in reopening a widget. [Widget lifecycle](feature-lifecycles.md#feature-18) | Give widgets one update and restore path. Give canvas one placement read model. Keep the portability copy until copy/import/reopen agree on values, authors, bindings and IDs. Then retire redundant write paths independently. |
| Workspace assembly also participates in placement, page references and command registration. [Workspace](../desktop/host/workspace.cjs) · [Page references](../desktop/host/page-reference.cjs) | Move each operation to its feature with its tests and leave a thin registration adapter. Keep public tool names, argument shapes and authorization stable. Remove forwarding wrappers after the last internal caller moves. |
| Tool, menu and keyboard entry points select targets differently. [Interactions](feature-lifecycles.md#feature-11) · [Current bindings](../desktop/renderer/keys.mjs) | Share the feature action's availability and execution. Preserve keyboard focus, right-click hit testing and tool ID lookup as distinct input paths. Remove per-surface copies of action semantics after all three select the intended target. |
| Saved triggers and schedules both start work but record different identities and recovery state. [Triggers](../desktop/host/triggers.cjs) · [Schedules](../desktop/sources/schedules.js) | Reuse the target operation. Keep occurrence generation, claims and deadlines with their owners. A common job runner would need demonstrated identical retry and cancellation behavior before extraction. |
| The API implementation imports a value-filling helper from widget actions. [API implementation](../desktop/host/api.cjs) | Compare both callers' input grammar, missing-value handling and allowed substitutions. If their contracts match, extract that function and its cases into a narrowly named module. Keep program approval and widget interaction separate. |

## How to evaluate extensibility and performance

For each migration slice, name the expected benefit and how to check it. For extensibility, record which modules and public contracts must change for a representative feature change. For performance, measure the elapsed time of a user action. A directory move can make an owner easier to find without changing runtime cost.

**Hide decisions that can change independently.** Moving browser recording into an overlay should change view attachment, focus and cleanup while preserving session identity, capture, redaction and archive format. Similarly, callers address a passage by logical block ID and offset within its chapter. Layout owns how that address maps to a page and column at a given width. [Parnas, *On the Criteria to Be Used in Decomposing Systems into Modules*](https://doi.org/10.1145/361598.361623)

**Share a rule when a correction belongs to every caller.** Start with numeric placement validation. Saved panels and patches must agree on valid spans, while the patch handler owns clearing a field. Triggers and schedules can share agent dispatch while each owns its occurrence and recovery rules. A menu, shortcut and agent tool can share a canvas edit while resolving their targets separately. Removing Terminal from the menu should change menu composition alone. [Metz, *The Wrong Abstraction*](https://sandimetz.com/blog/2016/1/20/the-wrong-abstraction)

**Measure the complete interaction.** If database work takes 10% of elapsed time, doubling its speed saves 5% overall, assuming the rest is unchanged. In Adam, the save path clones the canvas model and crosses IPC, and pagination walks blocks and measures available space. Their relative costs are open. [Amdahl’s paper](https://doi.org/10.1145/1465482.1465560) · [Canvas save path](../desktop/renderer/main.mjs) · [Pagination loop](../desktop/renderer/chapter-flow.mjs)

### First refactor checks

Use the same saved book with a long chapter and a pinned two-column widget. Record the revision, viewport, font and column settings so the before-and-after runs can be repeated.

- **Extensibility.** Capture an agent page reference and a search hit for a known passage. Change one pagination rule, such as the sentence split, and reflow. Verify the captured reader still returns the original passage and the search hit navigates to its current fragment. Record which modules needed edits, what each edit was for, and whether any caller’s contract changed.
- **Efficiency.** Repeat an identical edit near the start and near the end of the chapter. Report each position separately. Time keystroke to first painted change and edit to acknowledged database commit. Record sample count, median and 95th percentile for each, plus blocks measured and bytes of canvas payload sent over IPC per edit. Compare the same workloads before and after the change.
- **Decision.** Proceed with the placement-validator merge on correctness evidence. If layout measurement dominates typing latency, try incremental reflow. If cloning or transfer dominates save latency, try a smaller edit payload. Use the same measurements and passage checks to judge each experiment before introducing a cache or changing storage.

## Migration in reviewable slices

The 9 December audit traced all 48 lifecycles in the working tree based on `85743fc`, including uncommitted changes. The Linux source suite reported 529 passes, 12 skips and zero failures. Focused Electron checks passed for chapter flow, captured page reads, editing and keybindings. Live provider sign-in, physical audio, packaged releases and interactive performance still need separate verification. [Audit evidence and replay instructions](architecture-audit.md#verification-and-replay)

| Order | Change | Acceptance check |
| --- | --- | --- |
| 1 | Merge numeric placement validation for full saves and patches. Record tool contracts, the test discovery list and representative saved books before moving files. | Both entry points agree on valid ranges. Preserve patch clearing, legacy fields and caller-facing errors. |
| 2 | Fix the two panel search defects in the existing shared query and navigation path. A page-scoped query can return a panel from another page. Selecting a panel hit from another chapter drops its chapter ID. | Search page 1 for a panel placed only on page 2. Verify it is excluded. Select a panel hit from another chapter in the search bar and verify its chapter opens and the panel is highlighted. |
| 3 | Establish reliable layout checks before moving passage and anchor code. The panel-following test timed out twice at the default size and passed at 1024×720. The broader canvas test timed out on tall-widget sizing at default size and failed on table lookup at 1024×720. | Report page count, resolved passage, panel owner page and measured bounds separately. Verify table location and widget sizing at both viewports. Determine whether each failure comes from rendering or the test fixture. |
| 4 | Move passage addressing with its consumers. SQLite already stores logical blocks. Editing and search still use page projections, and saving sends a cloned canvas model. | After reflow, a captured agent page read returns the original passage and live search opens its current fragment. Measure reflow and save costs before changing storage or adding caching. |
| 5 | Introduce separate widget resource and placement IDs. Today one panel ID identifies placement, live state and actions. Two placements sharing one widget is a proposed capability. | Mount one widget twice, change a value from either view and remove one placement. Verify the surviving view and its state through copy, import and reopen. Establish last-view removal behavior before retiring mirror writes. |
| 6 | Identify trigger delivery by journal occurrence and rule ID. The audited rule observed two distinct failures with identical payloads but started one turn. Keep schedule deadlines and recovery with the scheduler. | Two distinct failures produce two deliveries. Replaying one occurrence produces one delivery for that rule. Interrupt after claim and before dispatch, reopen, and verify recovery before sharing execution logic. |
| 7 | Move remaining operation registrations and tests one workflow at a time. Exercise connected workflows in a packaged build. | Compare test discovery before and after each move. Verify caller grants, cancellation and shutdown. Open a book, start a call, edit a passage, interact with a widget, approve a command, change chapter, then lock and reopen. |

## Documentation and context checklist

Use this as the migration tracking list. Check each group after its feature lands and record the commit or check beside it. Update ownership and path references on the move itself. Publish changes to user instructions when the behavior ships.

- [ ] **Activity panel rename.** Remove the page-menu launcher. Verify that opening Activity via the existing shortcut leaves chapter content and layout intact. Update the title, shortcut label and guide examples. Keep `workspace.processes` available to existing callers.

### Repository references

- [ ] **Developer orientation.** Update the repository layout, build commands, ownership and storage descriptions. Check the first-run examples against a packaged book. [README.md](../README.md) · [README.md](../desktop/README.md)
- [ ] **Architecture and open issues.** Rebuild the file tree and caller links, retrace the 48 workflows from their new entry points, and resolve issues against acceptance evidence. Record deviations and mark completed migration steps in this plan. [repository-map.md](repository-map.md) · [feature-lifecycles.md](feature-lifecycles.md) · [issues.md](issues.md) · [project-structure-plan.md](project-structure-plan.md)
- [ ] **Stored and live data.** Document the actual schema, migrations, placement identifiers, widget restore path, journal transactions, cursor behavior and subscription teardown. Distinguish durable rows from computed page fragments. [LIBRORUM-FORMAT.md](../desktop/host/LIBRORUM-FORMAT.md) · [SOURCES.md](../desktop/sources/SOURCES.md)
- [ ] **Desktop and runtime boundaries.** Relocate these references with their owners. Correct process boundaries, action routing, platform adapters, relative code paths and the handoff from book shutdown to process cleanup. [DESIGN.md](../desktop/renderer/DESIGN.md) · [PLATFORMS.md](../desktop/host/PLATFORMS.md) · [PLATFORMS.md](../desktop/runtime/PLATFORMS.md)
- [ ] **Release and field checks.** Review package contents, invocation paths and expected observations against the final build. Update platform or device instructions when the corresponding workflow changes. [RELEASE.md](../desktop/RELEASE.md) · [WINDOWS-CHECK.md](../desktop/WINDOWS-CHECK.md) · [LIVE-CHECKS.md](../desktop/test/LIVE-CHECKS.md) · [README.md](../desktop/test/voice-readback/README.md)

### Shipped guide

Topic filenames are public identifiers for guide.read. Review these groups when their workflow lands. A move of internal code alone can be closed by confirming the existing example still works.

- [ ] **Orientation.** Walk through first use and recovery. Update navigation, terminology and examples that changed. [index.md](../desktop/guide/index.md) · [overview.md](../desktop/guide/overview.md) · [tutorial.md](../desktop/guide/tutorial.md) · [troubleshooting.md](../desktop/guide/troubleshooting.md)
- [ ] **Book and canvas.** Check logical IDs, selection and editing, captured page references, search scope and export layout against a reopened book. [books.md](../desktop/guide/books.md) · [chapters-and-pages.md](../desktop/guide/chapters-and-pages.md) · [writing.md](../desktop/guide/writing.md) · [reading.md](../desktop/guide/reading.md) · [export.md](../desktop/guide/export.md)
- [ ] **Interaction.** Check focus and right-click targets, rebinding, frame controls, pinning and available space. [keys-and-gestures.md](../desktop/guide/keys-and-gestures.md) · [themes.md](../desktop/guide/themes.md) · [panels.md](../desktop/guide/panels.md)
- [ ] **Widgets.** Check definition and live state, actions, script approval, library loading and what survives removing a view. [widgets.md](../desktop/guide/widgets.md) · [widget-scripts.md](../desktop/guide/widget-scripts.md) · [widget-libraries.md](../desktop/guide/widget-libraries.md)
- [ ] **Live work.** Verify snapshot, cursor, subscriber, wake and scheduled-work examples against their distinct lifetimes. [sources.md](../desktop/guide/sources.md) · [triggers-and-schedules.md](../desktop/guide/triggers-and-schedules.md)
- [ ] **Agents.** Verify helper handoffs, provider selection, retained results, context links and session recovery. Keep user-visible role names aligned with actual UI labels. [dispatch.md](../desktop/guide/dispatch.md) · [models.md](../desktop/guide/models.md) · [memory-and-context.md](../desktop/guide/memory-and-context.md)
- [ ] **Access and integrations.** Verify callers, approval boundaries, wallet examples, recorded contracts, tool discovery and external sharing. [access.md](../desktop/guide/access.md) · [user-only.md](../desktop/guide/user-only.md) · [secrets.md](../desktop/guide/secrets.md) · [commands.md](../desktop/guide/commands.md) · [browser.md](../desktop/guide/browser.md) · [apis.md](../desktop/guide/apis.md) · [mcp-and-sharing.md](../desktop/guide/mcp-and-sharing.md)

### Context assembled at runtime

These surfaces can teach an agent obsolete behavior even when every Markdown page is current. The paths below identify today’s entry points. Follow their registrations to the new owners during migration.

- [ ] **Voice and helper instructions.** Review the default role, tool guide, aliases, parameter descriptions and dispatch instructions. Compare the actual tool list and startup context for each backend. Preserve user-saved prompt overrides. [startup.cjs](../desktop/voice/startup.cjs) · [turn-tools.cjs](../desktop/voice/turn-tools.cjs) · [voice-tools.cjs](../desktop/host/voice-tools.cjs) · [agents.cjs](../desktop/host/agents.cjs)
- [ ] **Live context and durable references.** Check how passages, selections, sessions, results and prior conversations are described to agents. Resolve existing links in a reopened book after reflow. Preserve authored notes and historical transcripts. [context-links.cjs](../desktop/host/context-links.cjs) · [context-links.mjs](../desktop/renderer/context-links.mjs) · [page-reference.cjs](../desktop/host/page-reference.cjs) · [voice-memory.cjs](../desktop/host/voice-memory.cjs) · [session-view.cjs](../desktop/host/session-view.cjs)
- [ ] **Tool and guide discovery.** Follow all feature tool registrations, published schemas, examples and shared-client instructions. Compare discovery as a user, helper and restricted client. In the packaged app, enumerate the guide and read each topic by its existing ID. [workspace.cjs](../desktop/host/workspace.cjs) · [local-api.cjs](../desktop/host/local-api.cjs) · [guide.cjs](../desktop/host/guide.cjs) · [guide.test.cjs](../desktop/host/guide.test.cjs)
- [ ] **Backend-specific context.** Exercise the instructions and tools each provider actually receives. Check resume and prompt-prefix assumptions when the assembled context changes. [codex-backend.cjs](../desktop/voice/codex-backend.cjs) · [realtime-backend.cjs](../desktop/voice/realtime-backend.cjs) · [pipeline-backend.cjs](../desktop/voice/pipeline-backend.cjs) · [models.cjs](../desktop/host/models.cjs)
- [ ] **Executable examples and path consumers.** Reconcile documented commands with test discovery, build inputs, preload and renderer paths, CI and packaged self-checks. Exercise each moved entry point from the same directory the docs specify. [package.json](../package.json) · [package.json](../desktop/package.json) · [vite.config.mjs](../desktop/vite.config.mjs) · [build.yml](../.github/workflows/build.yml) · [build.cjs](../desktop/packaging/build.cjs) · [self-check.cjs](../desktop/packaging/self-check.cjs)
- [ ] **README demonstrations.** Review captions and recordings if visible behavior changes. Refresh affected demonstrations from the final UI. [readme-media.cjs](../desktop/dev/readme-media.cjs) · [voice.gif](../docs/media/voice.gif) · [widgets.gif](../docs/media/widgets.gif) · [maths.gif](../docs/media/maths.gif)

[Feature lifecycles](feature-lifecycles.md) · [Current repository map](repository-map.md) · [Product guide](../desktop/guide/index.md)
