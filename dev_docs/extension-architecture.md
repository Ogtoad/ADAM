# Mountable extensions in Adam

The investigation started at checkout `c241f37`. The implementation below describes the current worktree. The subsequent inventory and proposed interfaces describe the broader design. The [lifecycle inventory](feature-lifecycles.md) traces the existing features.

## Implemented in the desktop app

Each open book owns a [MountRegistry](../desktop/extensions/registry.cjs). The shipped packages are trusted CommonJS modules. Each package exports an `extension` object with an identifier and a synchronous activation function. The host chooses the instance ID and supplies scoped inputs. Persistent Git connections use the existing book connection store. Fixed built-ins are reconstructed on book open.

| Bundled feature | Producer and consumer in the running app |
|---|---|
| Local Git | Each [repository mount](../desktop/extensions/git/index.cjs) provides a live source specification and a diff reader. A shared consumer installs the specification in LiveSources. Panels, agent snapshot tools and watches already consume it. Connect another worktree using `connections.connect({kind: "git", id: "backend", path: "backend"})`. The default mount keeps the `workspace.git` source, existing diff IDs and optional CI rows. |
| GitHub Actions | The optional [Actions package](../desktop/extensions/github-actions/index.cjs) binds to one Git mount’s workflow port and contributes CI run rows. Git continues polling when CI detaches. The existing CI connection selects the primary repository. |
| Product guide | [Guide](../desktop/extensions/guide/index.cjs) provides local list/read ports. The [tool consumer](../desktop/access/mounted-tools.cjs) projects each as a command under its mount name. Voice, helper and client discovery still pass through the app’s explicit grants. |
| Document rendering | [Markdown](../desktop/extensions/export-markdown/index.cjs), [HTML](../desktop/extensions/export-html/index.cjs) and [PDF](../desktop/extensions/export-pdf/index.cjs) are separate mounts. The [export consumer](../desktop/canvas/export/export.cjs) supplies the available formats to the menu and command schema. PDF binds the supplied HTML renderer and receives the desktop print capability separately. |
| Diagrams | The [dot package](../desktop/extensions/dot/index.cjs), mounted as `diagram`, provides the command port `write` (the tool `diagram.write`) and a guide topic. Its one input is the host's [drawing capability](../desktop/extensions/drawing.cjs): a picture it drew is written through the same path as `canvas.write`, fitted to its room, and kept as an image block with its source (`block.drawn`). |
| Guide topics | A mount provides a state port of type `adam.guide-topic/v1`, `{ topic, file }`. The guide mount is given a [watch on those ports](../desktop/extensions/guide/topics.cjs) and lists and reads them while their mounts are there. |
| Mounts a book may leave out | [Book mounts](../desktop/extensions/book-mounts.cjs) mounts each optional package unless the book says to leave it out, and keeps that in the book (the document `extensions`). `extension.list`, `extension.mount` and `extension.unmount` are its commands; Settings › Extensions has a switch for each. |
| Session attention | The host exposes a typed wake-event listener. The [attention package](../desktop/extensions/session-attention/index.cjs) binds to it and supplies its waiting/ended predicates and instructions. Disposing this consumer removes its listener and cancels its pending grouped deliveries. |

A small request port, in the same form used by the command consumer:

```js
const topics = {
  id: 'topics',
  activate(ctx, { readTitle }) {
    ctx.provide('title', {
      kind: 'request', type: 'adam.command/v1',
      value: {
        fields: {}, required: [], description: 'Read the title',
        run: () => readTitle()
      }
    });
  }
};
const mounted = registry.mount('notes', topics, { readTitle });
// The tool consumer projects notes.title. A caller needs that command grant.
mounted.dispose();
```

A package uses `ctx.bind({mountId, name}, {kind, type})` to acquire a compatible producer during activation. The registry tracks that dependency and prevents premature disposal. `ctx.signal` follows the mount lifetime; `ctx.onDispose(fn)` releases acquired resources. A host consumer uses `registry.watch(contract, {add(ref, value, signal) { … }})` to attach existing and future ports. Each attachment returns one release function. The signal follows that attachment, and the watch itself also has a disposal handle. Failed activation unwinds registrations. Book close releases consumers before their providers. The data journal, command grants, renderer frames and process supervisor retain their existing jobs.

The running contract currently covers trusted bundled modules. A book persists only which optional mounts it leaves out. Disk installation of user-authored code, package-version migrations, generic persisted binding editing and the proposed editor decision hook remain design work.

## Consolidated architecture and core

A package is the installable definition. The running application has three public concepts. A **mount** is one configured instance that owns its implementation and resources. A **port** is a named, typed interaction on that instance. A **binding** connects compatible ports and has exactly one lifetime owner. A book can own a durable rule, a panel can own a live subscription, and a call can own a temporary request route. Owning a binding grants control of its lifetime; invocation authority still derives from the caller, delegation and current grants.

| Port interaction | What the core guarantees | Examples |
|---|---|---|
| State | Deliver current value on attach, then updates. Declare schema, revisions and reset behavior. | Git changes, active theme, widget values, connection health |
| Event | Deliver an occurrence to authorized listeners. The port declares live-only or journaled delivery. | CI completion, button activation, transient attention request |
| Request | Route a call to a selected responder, validate arguments and outcome, enforce cancellation and declared missing-responder behavior. | Agent tool, content read, edit decision, opening a provider session |

A persistent binding is useful when the relationship must survive the operation. An ordinary tool call resolves a port for one invocation. A session-opening request returns an owned handle; typed input/output channels carry terminal bytes or audio under explicit buffering and close rules. Packages may contain passive resources such as stylesheets and documentation. These need a resolver and an owner but no active process.

The command catalog projects `adam.command/v1` request ports as `<mount id>.<local port name>`. The guide mount publishes the local ports `list` and `read`, which callers see as `guide.list` and `guide.read`. The catalog still checks the caller's grant for each command. [Guide extension](../desktop/extensions/guide/index.cjs)

The feature vocabulary in the extraction map describes compositions of these contracts. A source exposes state; a tool describes a request port to an agent; a trigger is an owned, filtered binding into an action; a hook is a request port at a decision the host explicitly delegates. A view consumes state, exposes supported effects and can initiate operations. A connection binds a mount input. A schedule uses a clock occurrence as its publisher.

**The core has two responsibilities.** The **extension runtime** implements discovery, typed routing, identity and grants, lifecycle, scoped storage, event delivery, jobs, session handles and cleanup. The **book and workspace host** owns the document model, transactions, revisions, book protection, layout, focus, selection, undo, render-surface attachment and trusted OS/credential access. Built-in services expose selected capabilities through ports. For example, the editor can request a review decision while retaining exclusive authority to commit the result. The host can keep a concrete implementation private until there is a consumer for its public contract.

**Outside the core** sit Git and CI semantics, Maildir ingestion, browser-derived API recipes, provider-specific voice/model logic, themes, visual effects, renderers, automation presets, search adapters and export formats. Some ship by default and some need a trusted native adapter. Bundling, privilege and architectural ownership are independent choices.

**Boundary test.** First try to build the feature by binding existing ports. If the missing piece belongs to a domain, add a port to that domain’s mount. Extend the core when the feature needs a guarantee only the host can enforce across callers, transactions, surfaces or lifetimes. Review mode needs a core edit-decision point; its rules and suggestion UI belong in the review package. A new CI failure animation uses existing delivery and rendering contracts and belongs in a package.

## What callers actually need

| Consumer | Discovers and consumes | Lifetime and authority |
|---|---|---|
| Person | Mount settings, commands, context actions, views, approvals, key bindings | Book or window owns configuration. A direct user gesture has a target and initiating identity. Approval has a separate trusted UI route. |
| Widget or panel | Typed snapshots, changes, formatters, methods, jobs and transient effects | Panel attachment owns subscription and view session. Several panels may share widget state. Widget-authored actions retain author scope even after a user click. |
| Voice assistant | Provider-format tool descriptors, current book/view context, results, selected change notices and helper handoffs | Active call owns audio and live watches. Book owns saved memory and trigger rules. Delivery needs an acknowledgement when a handoff has consequences. |
| Helper | Its granted tools, captured target, assignment context, scoped result reads, session messages | Run owns subprocesses and delegated work unless explicitly transferred. A later page turn cannot redirect an earlier assignment. |
| Another extension | Versioned inputs, operations, sources, content refs, providers and resources | Bind to a mount and contribution in the book. A type match identifies candidates. The saved binding chooses a specific producer. |
| Automation | Durable occurrences or clock ticks, filters, bound parameters and actions | Book owns rule and cursor. Evaluate under the enabled rule’s authority. Record action outcome separately from observing its cause. |
| External client | Explicitly shared resources, tools, subscriptions and session observations over a transport | Authenticate a named client, scope discovery and use, recheck each reference, and stop delivery on revocation. |
| Host services | Search/read/export/import representations, cleanup, health, history and compatibility information | May need these when a producer is offline or a UI is absent. Saved data needs a usable fallback. |

Today these consumers meet in the [workspace constructor](../desktop/app/workspace.cjs). For example widget commands reconstruct the author’s grants, the trigger allowlist comes from connected sources and API programs, and external sharing filters a tool catalog. Calling a command with the workspace’s default principal would bypass the distinctions a mount must preserve. The broker must derive identity from the authenticated entry point.

## The public shape

Use a JSON manifest and ordinary JS modules or declarative recipes. A tagged object per contribution keeps irrelevant hooks out of the author’s API. A definition has stable package identity, immutable version and content digest, host API range, typed inputs, configuration schema, requested capabilities, and named contributions. Here is a proposed definition as JavaScript data. Schema and implementation references resolve relative to the package.

```js
const tracker = {
  id: "adam.issue-tracker", version: "1.0.0", apiVersion: 1,
  inputs: { service: { protocol: "adam.api-contract/v1", required: true } },
  configSchema: "./config.schema.json",
  requires: [{ input: "service", operation: "listIssues" }],
  provides: {
    list: {
      kind: "operation", description: "List open issues in this tracker",
      inputSchema: "./list-input.json", outputSchema: "./issue-list.json",
      effects: ["service.read"], run: { program: "./list-issues.json" }
    },
    issues: {
      kind: "source", entryType: "tracker.issue/v1", schema: "./issue.json",
      key: ["id"], refresh: { invoke: "list", apply: "replaceOnComplete" }
    },
    table: {
      kind: "view", accepts: "source<tracker.issue/v1>",
      surface: "panel", inputs: { rows: "source<tracker.issue/v1>" },
      template: "./table.json"
    }
  }
};
```

A renderer-only package can declare just a view. A native provider can supply a module implementing a host protocol. A saved utility can run wholly as a recipe. A configurable package can expose a tools-only surface. No background task or visible panel is mandatory.

| Contribution kind | Required contract | Consumer-facing semantics |
|---|---|---|
| Operation | Input and output schemas, description, effects, implementation, completion mode | Typed invocation from a caller. Can return a value, content reference or tracked job. Agent tool projection resolves schemas, stable names and mount labels. |
| Source | Entry kinds, schemas, keys, content refs and update mode | Shared materialized state. Query, snapshot and follow changes. Support replace-on-complete and keyed batches with explicit deletes. |
| Event | Versioned payload, subject, scope and delivery class | Durable occurrence with ID and cause, or ephemeral notification. Source commits already emit changes. Offer explicit domain occurrences when the producer actually observed them. |
| View | Accepted type, surface, static template or renderer entry point, optional action bindings | Registry selects by compatible type and surface, then user choice or default. Formatter is a pure view; interactive panels acquire disposable view sessions. |
| Provider | Versioned host protocol, methods, session and stream schemas where relevant | Open a session, negotiate supported features, attach scoped readers/writers, cancel and close. Protocol examples include PTY, audio, browser surface, model, search, import and export. |
| Resource or preset | Typed asset or validated binding template, version and dependencies | Resolve a library, theme, guide or schema. Instantiating a preset creates separately editable book-owned records. |

A connection can be a bound file or wallet handle, a provider mount, or an input supplied by another mount. Widgets are compositions of views, state and operations. A trigger is a durable binding, and a subscription is a delivery relationship. Giving each its own package superclass would duplicate lifetime management.

### Runtime objects and mutation API

```js
const mount = {
  bookId: "work", id: "tracker-1", revision: 3, enabled: true,
  package: { id: "adam.issue-tracker", version: "1.0.0", digest: "<hash>" },
  inputs: { service: { mountId: "work-api", name: "contract" } },
  config: {}, grantRef: "grant-18"
};
const binding = {
  id: "issues-on-page", revision: 1, owner: { panelId: "panel-42" },
  from: { mountId: "tracker-1", name: "issues" },
  to: { mountId: "tracker-1", name: "table", input: "rows" }
};
```

These persisted objects are separate from an activation scope. The host resolves a package-defined local name relative to its mount; a cross-book resource handle also carries book identity. A view template declares its named input slots. At attachment Adam type-checks the output and slot, then attaches the panel to the resulting view. A trigger binding additionally stores the selector, target operation, parameter mapping, actor grant and a separate delivery checkpoint.

| Basic host interface (proposed JS method) | Responsibility |
|---|---|
| `catalog.inspect(definition)` | Load inert metadata, resolve schemas and dependencies, validate identifiers, protocol versions and asset paths. |
| `mounts.create(book, definitionRef, options, actor)` | Persist inputs, configuration and grant references with stable identity. Activate only when enabled and dependencies resolve. |
| `mounts.update(ref, patch, { expectedRevision, actor })` | Validate a configuration change and its consequences. Host decides whether relabel, rebind, restart or upgrade is required. |
| `bindings.put(binding, { expectedRevision, actor })` | Check endpoints, types, ownership and current authority. Save and replace the old subscription consistently. |
| `broker.discover(actor, filter)`, `broker.invoke(actor, target, args, options)` | Return permitted descriptors and invoke with validated input, effects and output. Record initiator, delegated principal, mount, invocation and cause. |
| `broker.observe(actor, target, { start, signal }, receive)` | Supply snapshot plus cursor, ordered changes or reset. Return a disposal handle. Ephemeral streams declare live-only delivery. |
| `providers.open(actor, target, options)` | Return a scoped session handle with declared methods/channels. Handle backpressure, terminal errors, cancellation and ownership transfer where supported. |
| `activate(ctx)` on an executable package | Optional module export. Receives scoped inputs, state, content, publication, cancellation and immediate cleanup registration. Handlers receive per-call contexts. Static contributions need no hook. |

The examples describe interfaces, not an implemented SDK. Browser and PTY sessions require host-owned native resources. An arbitrary JS module running in the Electron main process could ignore a scoped context. Ship audited built-ins through trusted adapters; run third-party logic across a restricted worker/process boundary with brokered I/O, and renderer code in isolated frames. A worker alone does not provide filesystem isolation. Until there is enforceable isolation, accept declarative packages or explicitly trusted native providers.

### Mutation rules

| Change | Who owns it and what happens |
|---|---|
| Edit package behavior, schema, template or method | Author creates a draft or derives a new package. Publish an immutable version. Existing mounts remain pinned. Stage a compatible upgrade or migrate stored data and bindings together. A local fork gets its own identity and provenance. |
| Edit mount label or presentation preferences | Authorized user or agent patches the mount at its observed revision. Keep references, listeners and jobs alive for metadata-only changes. |
| Rebind a repository, account or API input | Check new authority, stop old producer, invalidate its activation token, and switch binding at a revision boundary. Namespace or reset old source/cursor state and issue a fresh snapshot. Old account rows must never appear under the new account. |
| Change trigger, schedule or tool effects | Revalidate source, target, argument mapping, effects and principal. A material rule change follows the existing rule approval policy. Widening external access, adding secrets or granting a mutating operation needs user authority. |
| Update live records or producer checkpoint | Producer commits validated entries, content references, checkpoint and change events as one logical batch. Deduplicate retried batches within the supported retention window. Last good state and health are separate. |
| Edit widget spec, widget state or panel placement | Keep document revision and shared widget identity separate from transient view attachment. A second panel sees shared values but retains its own focus and selection. |
| Change credentials or revoke a grant | Update the wallet/grant binding, invalidate sessions as appropriate, terminate unauthorized deliveries and recheck in-flight side effects before committing. Saved tokens and credential values stay outside package manifests. |
| Disable, remove, import or upgrade a mount | Disable cancels activation and leaves book-owned data and unresolved bindings inspectable. Removal previews affected consumers and specifies retention. Import remaps mount IDs and internal refs, rebinds machine-local inputs and grants. Upgrades stage registration and data migration before switching; retain the old version on failure. |

Use compare-and-swap revisions for competing edits and return the current revision on conflict. Activation stages registrations and records cleanups as resources are acquired. On failure unwind in reverse order. Fence late writes with the activation generation, including after book lock or switch. Block unresolved required dependencies and explain which input is missing. Reject required activation cycles; event-driven feedback needs a cause chain and a bounded repeat policy. Mount/upgrade transactions cover local state only. For an external mutation with an ambiguous timeout, retain the operation ID and reconcile its outcome before a retry.

## Extraction map

Each row names a current path, the proposed public surface, actual or intended consumers, and the mutation or ownership boundary the extraction must preserve. The proposed consumers are design targets. A shareable surface always requires an explicit grant. The numbered workflow links provide detailed current implementation and test references.

### Data and connections

| Candidate and current producer | Extraction and consumers | Mutation and lifetime |
|---|---|---|
| Project files. Directory reader in source adapters | Mount the project directory; publish path-keyed entries and scoped content reads. Tree, picker, search, agent and file-backed context links use these surfaces. | Rename/delete reconcile entries. Keep path validation, ignored-directory and repository-aware enumeration behavior. A directory grant bounds every content read. |
| Local Git. Status reader, revision checks and diff store in adapters | Mount a repository; publish status, branches and changed files with diff refs. Table observes rows, helper reads a diff, renderer consumes its content type. | Key changes by area and path. Store patch and revision under mount-qualified content identity. Preserve the existing read-consistency check and legacy source ID. |
| GitHub Actions. Workflow reader injected through setWorkflow | Mount a CI connection with repository identity. Expose runs as a source to CI panels, helpers and failed-run rules. Supply a compatibility projection for workflow rows currently in workspace.git. | A CI outage affects CI health. Retain the last good run set under the proposed contract. Avoid double-firing rules during migration of the combined Git source. |
| Article feeds. URL connection and feed adapter | Mount each URL; publish articles and detail refs. Lists, article reader, voice watches and book rules consume them. | A retry updates feed health. Stable item keys distinguish a revised article from a new one. Changing feed identity resets the stream. |
| Maildir. Mailbox ingester and kept bodies | Mount a folder; publish headers plus versioned body refs. Counters and triggers consume metadata; reader and authorized helper resolve a body on demand. | Preserve stored mail across disconnect. Optional upstream consumption must follow successful durable ingestion; retry after a crash must recognize the same message. |
| Custom records. Book sources and source.put | Expose keyed batch upsert/remove/replace and content reads. Scripts, agents and connectors write; tables, search and rules read. | Book owns records and producer state. Keep call and collection limits, learned field catalog and duplicate-ID checks. Authorize destructive replacement separately where applicable. |
| Command-backed connector. Connection manager and child process | Bind a configured command to a collection and a scoped producer identity. User connects; runtime supervises; widgets and assistants consume the resulting source. | Disabling stops the process tree and closes its publishing attachment. Preserve its checkpoint; an old child cannot publish into a later activation. |
| Process/run monitor. Managed process and session projection | Project owned work into a read source plus explicit stop operation. Activity view, status widgets, assistants and scoped clients read. | Run owner decides cancellation. Finished results have a separate retention lifetime. Observing a process never implies control over it. |
| External AHP sessions. Socket follower and session events | Provide remote-session observation and a read projection; local activity, helper inspection and wake listeners consume committed remote actions. | Scope keys by host/session. Deduplicate replay on reconnect; detach from a remote run on disconnect while preserving its remote ownership. |

[Adapters and Git/CI coupling](../desktop/sources/connectors/adapters.js) · [Mail storage](../desktop/sources/connectors/mailbox.cjs) · [Custom records](../desktop/sources/connectors/book-sources.cjs) · [Connection manager](../desktop/sources/connectors/connections.cjs) · [Remote sessions](feature-lifecycles.md#feature-39)

### Browser, APIs and external tools

| Candidate and current producer | Extraction and consumers | Mutation and lifetime |
|---|---|---|
| Embedded browser. Electron session and native view | Register a browser-surface provider. Panel owns geometry, user navigates, inspection and recorder attach to a scoped session handle. | Bounds/focus follow panel attachment. Close releases ephemeral cookies and storage; reopening a saved panel creates a new live session. |
| Browser inspection. DevTools and session commands | Publish schema-described page, console, request and HAR reads. Agents inspect permitted observations; recorder consumes capture; user may open native developer tools. | Redact before results or exports reach the consumer. Bound capture and invalidate session-owned request refs on close. |
| Browser sign-in. Preload, browser host and wallet | Expose a purpose-specific operation taking a site-bound credential handle and a session. User/authorized operator initiates, browser fills fields. | Resolve allowed origin at use. Separate navigation, reading, filling, submitting and saving credentials in the grant model. |
| Workflow recorder. Browser capture and recording overlay | Bind a recorder to a session, expose start/stop and a saved recording ref. User demonstrates; analyst or API discovery reads redacted requests. | Recorder owns capture, existing panel owns its browser. Stopping capture restores the existing surface and leaves a durable artifact. |
| API discovery. Observed requests and proposed workflows | Pure analysis operations over recording/session observations, returning endpoint and utility drafts. Assistant authors and contract-review UI consume them. | A new analysis can replace a draft. Observing traffic confers no execution grant. Preserve provenance back to the recording. |
| API contract. API store and approval | Provide an input protocol for named, reviewed endpoints, origin and wallet binding. Several tools, schedules and utilities can bind to one contract. | Editing a contract returns it to draft. Re-evaluate dependent utilities. Enforce the effective endpoint, HTTP method and wallet purpose at invocation. |
| API utility. Program runner, optional publish and cron | Mount a recipe as an operation with optional materialized source. Tool caller consumes a one-off result; timer runs the program; chart, triggers and search read stored rows. | Current code can enable a read-only utility over an approved contract automatically. Mutating programs require review. Keep step failures, avoid retrying uncertain writes, replace rows only after a complete successful read. |
| External MCP tools. Server discovery and external commands | Mount a configured server, import its actual tool names, descriptions and schemas, and map scoped calls to the transport. Voice and helpers discover only granted descriptors. | Refresh catalog on reconnect with collision-safe identities. If a method changes schema or effects, invalidate affected bindings/grants as appropriate. Preserve richer remote schemas. |
| Book sharing. Local socket/loopback bridge and exposure filters | Provide outward MCP/AHP transport over the same broker. Named clients consume selected tools, pages, sources, journal changes or sessions. User owns publication. | Book maximum intersects client grant. Revocation/rotation cuts active streams and prevents resolution of previously returned refs. Keep sharing policy in host. |

[Browser workflows](feature-lifecycles.md#feature-44) · [Utility activation, publication and approval](../desktop/api-programs/api.cjs) · [Incoming MCP tools](../desktop/integrations/mcp-servers.cjs) · [Outbound exposure](../desktop/integrations/sharing.cjs)

### Signals, automation and execution

| Candidate and current producer | Extraction and consumers | Mutation and lifetime |
|---|---|---|
| Trigger presets. Trigger matcher, delivery ledger and wake route | Package supplies source selector, conditions and suggested instruction. Book instantiates a rule; matching events reach active voice/turn or start a helper. | Preserve saved-off default, eligible-source check, cursor and per-occurrence deduplication. Retain unconfirmed handoff status. Add typed domain events as an explicit new selector. |
| Schedule presets. Scheduler and program schedules | Package supplies cron, interval or due time with a target. Host clock emits occurrences; program, helper or widget consumes them. | Book owns rule and occurrence IDs. Preserve UTC and missed-run semantics. Replacing a schedule releases its old timer. |
| Voice source watches. Source-watch relay | Subscribe an active conversation to selected source changes and health, delivering compact notices. Agent/user can inspect watch and dropped-delivery counts. | Call-bound delivery; closing a view does not mute a watch. Distinguish dropped live notices from durable trigger work. |
| Signal listeners. Book journal and wake listener | Register a scoped event consumer with a grouping and delivery policy. Session coordinator, active call and diagnostics subscribe independently. | Close listener subscriptions and pending timers. Match subject and occurrence ID; repeated identical payloads may be separate events. |
| Change journal inspector. Change search and cursor polling | View and search operations over authorized durable events. Diagnostic UI, helpers and shared clients consume historical data with cursors. | Retention can invalidate a cursor; return reset plus current state. A reset is never a historical occurrence for a trigger. |
| Shell. Shell policy, approval and process runner | Operation returns job/approval state and process handle. User approves, helper/voice requests, status note and run monitor follow output and exit. | Separate requested, declined, started and finished. Preserve owner transfer to the book, cancellation and credential redaction. Scope output reads. |
| Interactive terminal. Platform PTY and terminal commands | Session provider offers input, resize, output bytes and exit; xterm panel attaches; explicitly authorized controllers may send input. | Panel placement persists. PTY is live and book-owned as applicable. Define output buffering/backpressure, restart and close. A read-only observer cannot type. |

[Trigger replay and eligibility](../desktop/agents/triggers/triggers.cjs) · [Journal](../desktop/sources/store.js) · [Schedules](../desktop/schedules.js) · [Shell ownership](feature-lifecycles.md#feature-41) · [Terminal methods](../desktop/shell/terminal-commands.cjs)

### Rendering, formatting and interaction

| Candidate and current producer | Extraction and consumers | Mutation and lifetime |
|---|---|---|
| Source list/count/table/checklist. Panel queries and projections | Generic source views accept schema, filter, sort and fields. User or agent places them; one mount can feed many. | Query/selection belongs to each view. Detect invalidated fields on schema change; release subscription on detach. |
| Domain renderers. Adapter content refs and specialized displays | Separate file tree, diff, CI status, article, mail body, process, command output and helper result readers. Detail panel, search hit, agent text reader and exporter request supported surfaces. | Resolve the specific content revision with caller grants. Missing content gets an explicit unavailable representation. Static export must not launch work. |
| Field formatters. Cell/row rendering and document runs | Register type-to-surface functions for dates, paths, links, status, booleans, counts and progress. Tables, inline text and exporters select compatible output. | Sort/filter on underlying typed values. Formatters are side-effect-free, with locale/timezone passed explicitly. |
| Widget controls. Widget specs and element state | Ship text, fields, selectors, choices, list, checklist, table, progress and buttons as standard controls. Agents compose; users act; scripts and other panels observe values. | Use stable element keys and validated state updates. Button activation has an initiator and a widget author grant. |
| Widget templates and methods. Widget specs, types and actions | Bind data and reusable named methods into widgets. Agent can create or replace a spec, user can place further views, automation may invoke an allowed method. | Separate template revision, instantiated spec, shared values and per-view focus. Updating a template must not overwrite edits to earlier instances. |
| Scripted widgets. Isolated frame and bridge | Provide a view module that can invoke brokered operations, subscribe, resize and use scoped state. User interacts; agent authors; host resolves callbacks. | Recompute author/client grants on use, dispose listeners on frame teardown. A widget created by a revoked external client loses its access. |
| Widget libraries. Approved library assets | Typed dependency consumed by scripted widget frames; settings and agent proposals are authoring surfaces. | Bind an approved asset version/digest. Replacement requires resolving affected widgets and preserving library approval semantics. |
| Document syntax and formatting. Markdown writer, runs and editor | Parser/serializer and editing commands for headings, alignment, lists, emphasis, links and color. Agent writes, person edits, reader/search/export consume canonical blocks. | Validate changes against a document revision. Preserve logical IDs, selection and undo grouping across parse and reflow. |
| Specialized blocks. Table, code, math, images and SVG | Block providers declare validation, display, edit, plain text, measure and static export representations. Canvas, agent reader, search and exporters consume them. | Preserve original payload for round trip when a renderer is absent. Host owns placement and stable offsets; block provider supplies measurement invalidation. |
| Themes. CSS tokens, book themes and approval | Resource consumed by shell and widget frames, selected through book configuration. Agent may propose and user approves. | Revalidate on replacement; preserve built-in/book precedence and style restrictions. Recompute geometry after typography changes. |
| Spelling, shortcuts and gestures. UI spelling, keys and action routing | Register spelling support, named commands, contextual predicates and key-map presets. User configures; focused editor, terminal, browser and menus consume. | Book/user preferences override defaults. Host arbitrates focus, right-click target and collisions. A preset cannot capture input from another active surface. |
| Attention and pointing. UI effects and voice eye | Scoped transient effect targets block/panel/view; a renderer displays focus, selection, highlight, eye or waveform. Voice/agent requests; user sees it. | Optional acknowledgement from the intended view; expire on detach. Audio levels and transient highlights need no durable journal history. |

[Panel projection](../desktop/sources/projection.mjs) · [Widget action contracts](../desktop/widgets/widget-actions.cjs) · [Library assets](../desktop/widgets/widget-libraries.cjs) · [Editing and consumers](feature-lifecycles.md#feature-07) · [Input routing](feature-lifecycles.md#feature-11) · [Theme rules](../desktop/ui/themes.cjs)

### Book, search and navigation

| Candidate and current producer | Extraction and consumers | Mutation and lifetime |
|---|---|---|
| Export formats. Format table and Electron PDF printing | Export providers consume a resolved selection/page/chapter/book plus static block representations. Markdown/HTML produce bytes; PDF uses an approved print service. User chooses destination. | Capture one document revision, handle cancelled destination selection and missing renderers. Keep file writes brokered. |
| Selective import. Book importer and store | Resource providers enumerate, validate and rewrite typed refs. User chooses items; destination book stages records and resolves conflicts. | Remap book/mount/block IDs and dependent bindings together. Preserve current selective-import exclusions. Full copy, format migration, locking and sealing remain host operations. |
| Search providers. Book search and readHit | Providers supply hits with typed references and previews; find UI, agents and scoped clients search. The host resolves a selected hit and rechecks its reader grant. | Bound queries, keep book and run-tree scope, invalidate missing targets. Credential hits expose permitted metadata only. |
| Activity and history. Window activity, sessions, journal and retained results | Read projections combine command, source, helper and conversation history. User and authorized assistant navigate to underlying refs. | Paginate histories and retain access checks on drill-down. UI filters have view lifetime; underlying ledgers have separate retention. |
| Book/chapter navigation. Footer, library, ordered chapters and page projection | Navigation view consumes book model; authorized tools can list/open chapters and move content. Guides, editor and reader resolve positions. | Keep identity, ordering, revision checks, reading position and user-only book controls in host. Resize or pagination can change a page number without moving the logical passage. |
| Agent and human reading. Page-reference reader and geometry | Readable representations for blocks, selection and panels; agent tools and helpers use captured targets; UI scrolls to the resolved location. | Capture chapter, logical ID and offsets at request time. Revalidate on read. A stale selection needs a new capture or explicit resolution. |
| Guide topics. Packaged Markdown and guide loader | Mount namespaced guide resources. User, agent and permitted client discover topics and read usage for available contributions. | Topic resolves against installed package version, including during upgrades. Presence of documentation grants no tool access. |

[Export format dispatch](../desktop/canvas/export/export.cjs) · [Selective import](../desktop/books/book-import.cjs) · [Search and scoped resolution](../desktop/books/book-search.cjs) · [Page references](../desktop/canvas/layout/page-reference.cjs) · [Guide](../desktop/guide/guide.cjs)

### Voice, models, helpers and memory

| Candidate and current producer | Extraction and consumers | Mutation and lifetime |
|---|---|---|
| Model providers. Codex, Claude and compatible endpoints | Provider protocol advertises supported routes, tool calling, streaming, session continuation and usage. Helper and voice orchestrators select a route; Settings checks availability. | Credentials, auth availability and model selection change independently. Track external session IDs with book ownership for protection/cleanup. |
| Voice backends. Codex, realtime and separate processing stages | Call-session protocol negotiates input/output audio, transcripts, structured tool calls, interruption and result delivery. Call controller and UI consume it. | Bind resources per call. Route change applies at a defined boundary. Release audio and pending work on end; persist authorized transcript/notes separately. |
| Voice interface. Media, card, eye, controls and call log | Device/input surface sends start, mute, stop and audio frames. Card consumes call state, levels and attention. Transcript view reads retained text. | Device choice can be app-scoped while transcripts are book-scoped. Bounded live frames and control acknowledgements have different delivery requirements. |
| Conversation steering. Call handoff, correction and assignment coordination | Consume turn/call signals, target an owned assignment, request cancel/replace or deliver a helper note at a turn boundary. Voice backend and helper coordinator acknowledge outcomes. | Include call/run IDs and generation. A late result must not steer a subsequent call. Keep cancellation distinct from adding context to active work. |
| Helper dispatch. Assignment, orchestrator and sessions | Operation opens a tracked run with captured target, permissions and context. Voice/other authorized caller dispatches; activity and result readers follow it. | Scope tools and children to run, support continuation and cancellation; result can outlive provider session. Preserve routing when user changes page mid-run. |
| Run diagnostics. Log, result store and diagnosis tools | Return status and bounded summaries plus typed references for long outputs. User, requesting assistant and permitted parent runs consume them. | Check run visibility at resolution time. Temporary working paths expire on close; retained result refs need retention/missing semantics. |
| Conversation memory. Voice memory and startup briefing | Expose recall and explicitly authorized remember/clear operations. Call startup consumes a briefing; search/Settings inspect permitted history. | Book owns notes and transcript, provider owns live context. Clearing notes/history or changing replay limits affects later briefing; test across a fresh provider session. |
| Linked context. Context-link store and picker | Typed links to project files/folders; user or permitted tool attaches them, helper dispatch resolves selected inputs. | Store path metadata and missing state. Removing link changes the book record; deleting the external target requires separate filesystem authority. |
| Model telemetry. Cache metrics and route timings | Bounded observation source plus summary formatter. Provider publishes available counters; diagnostic tools, Settings or benchmarks read aggregates. | Keep missing counters unknown, scope by route, bound retention. Measurements need no prompt text or secret-bearing payload. |

[Provider and call routes](feature-lifecycles.md#feature-31) · [Call signals](../desktop/agents/voice/call-signals.cjs) · [Assignments](../desktop/agents/helpers/call-assignments.cjs) · [Voice memory](../desktop/agents/memory/voice-memory.cjs) · [Linked context](../desktop/agents/memory/context-links.cjs) · [Metrics](../desktop/agents/providers/cache-metrics.cjs)

## What belongs in the application

| Host-owned guarantee | Extension-owned behavior |
|---|---|
| Open, copy, migrate, seal and close a book; maintain stable IDs and atomic revisions. Ship a compatible desktop binary. | Imported resource kinds, serializers, migration of an extension’s own versioned payload, display and search of retained data. |
| Page flow, placement, selection, focus, edit transactions, undo and shared widget identity. | Block representations, controls, layouts within a panel, themes, commands and typed input predicates. |
| Trusted actor identity, nested delegation, access policy, credential resolution and sharing revocation. | Declarations of required effects, receiver protocol, typed arguments and grant-eligible public surfaces. |
| Command cancellation, OS process ownership, isolated render surfaces and session close. | Git, shell, browser, model and audio provider implementations and their domain-specific session methods. |
| Scoped storage, event order, cursor/reset delivery, scheduling clock and deduplication policy. | Source schema, ingestion/checkpoint logic, domain events, predicates and automation templates. |
| Registry, lifecycle, version resolution, typed bindings, projection to native UI/agent protocols, health and diagnostics. | Concrete views, tools, exporters, connectable services, third-party protocols, docs and other assets. |

The access report and wallet are especially important to retain as host services. An extension can offer a secrets-management interface using user-only routes; the decision to release or use a credential belongs to the wallet. Similarly, model or voice session cleanup during book protection is a host obligation even when a provider is unplugged. Store enough provider identity and cleanup metadata to report incomplete cleanup. Platform packaging, upgrades of the book format and crash recovery belong to the desktop release lifecycle. [Access](../desktop/access/access.cjs) · [Wallet](../desktop/wallet/wallet.cjs) · [Book protection](feature-lifecycles.md#feature-02) · [Desktop release](feature-lifecycles.md#feature-48)

## Three consumer paths end to end

**Git change → widget → agent → shared client.** A repository refresh commits keyed entries and versioned diff refs under one mount. Its panel attaches with a snapshot cursor. The user selects a changed file; the detail renderer resolves its exact diff under the viewer’s grants. A helper can independently discover the same read operation through a real tool descriptor. A client sharing only headers can see the row if granted, but receives no body through either a direct ref or search. Closing the panel releases one consumer. A second repository remains independently observable. During extraction preserve existing workspace.git, including workflow entries and existing selectors, through one canonical compatibility projection.

**Browser demonstration → generated package → scheduled job → chart.** Recording gives the author a redacted artifact. Discovery yields a draft contract and utility. Approval binds the endpoint and permitted wallet use to this book. A user or agent invokes the operation immediately, while a schedule uses the same invocation route with its own owner. Only a successful complete fetch commits rows. The chart subscribes to those rows; attaching another chart issues zero HTTP requests. An edit that widens the endpoint or changes GET to a write invalidates approval before any downstream consumer can invoke the new behavior.

**Signal → assistant work → retained result.** A CI occurrence can reach a list, diagnostics and an enabled rule independently. The rule records the occurrence ID before dispatch, selects the existing wake route and records an acknowledgement or uncertain outcome. A helper keeps its captured target and produces a retained result ref. A live call can receive a completion notice and separately read the result. Resume from a retained cursor after restart; a snapshot reset only establishes current state. Never synthesize a fresh failure occurrence from an already-failed snapshot. Use the existing source-change rule semantics for old books; introducing a true CI domain event requires a producer that can identify the upstream occurrence.

## Implementation seams and first acceptance cases

| Stage | Current coupling to address | Acceptance case for the extraction |
|---|---|---|
| 1. Broker and registry over bundled features | Commands stores handlers by name, validates a subset of schema locally and accepts remote descriptors. Workspace populates caller catalogs and owner grants through several paths. Add collision checks, dynamic scoped discovery, result validation and compatibility aliases. | Helper, voice, widget author and external client discover different projections of the same operation. Revoke a client between discovery and invoke; its existing widget and content handles lose access. A legacy tool name still works. |
| 2. Mount local Git, CI and a standalone diff renderer | Git writes diff content via the live database; CI binds to the singleton Git adapter; source queries resolve several concrete content kinds. Introduce a content resolver registry and mount-qualified keys. Build trigger eligibility from approved contributions. | Mount two repos with overlapping file names and CI on one. Open two views on one repo. The producer refreshes once. Detach one view, simulate CI loss, then reopen an old book with a workflow trigger. Verify delivery once and correct diff resolution. |
| 3. Extract Maildir and API utility | Current Maildir writes the message, can remove the upstream file in the loop, and writes the index after the scan. Correct that ordering for crash recovery. Program activation already couples source registration, scheduled execution and approval. | Interrupt ingestion immediately before and after the index commit; reconcile without loss or duplicate rows. Run a paginated utility, fail the final page, and confirm old rows remain. Rebind accounts with an old request in flight; no old rows reach the new account. |
| 4. Extract views, formats and imports | Existing widget identity falls back to the first panel ID in older books. Export dispatch uses a format table and per-block switches. Add type-to-surface resolution and preserve old widget IDs. | Open two panels for one widget, change one shared value, close one, export without executing a widget action. Import a page into another book with the renderer absent. Preserve payload and reconnect after reinstall. |
| 5. Exercise a session provider and external transports | Terminal reads can also resolve agent run output; Electron constructs voice backends directly. Preserve compatibility reads while separating PTY control, run inspection and audio lifetimes. | Read terminal output as an observer, reject input under that grant, close the controlling session, and cancel a provider mid-call. Switch books with an active external subscription; no cross-book delivery or surviving child process. |
| 6. Enable editable packages and upgrades | Mount definitions, instance state, grant decisions and book documents require distinct versioning. The current app has feature-specific draft/approve patterns. | Fork an agent-generated utility, change its effects, and verify another mount remains pinned. Race two config edits; one receives a revision conflict. Fail a migration after staging and recover the original bindings and version. |

[Command implementation](../desktop/access/commands.cjs) · [Source queries and content resolution](../desktop/sources/queries.cjs) · [Renderer subscriptions](../desktop/sources/subscriptions.mjs) · [Widget identity compatibility](../desktop/widgets/widget-identity.cjs) · [Electron provider composition](../desktop/app/electron/main.cjs)

**First implementation milestone.** Deliver stages 1 and 2 as a vertical slice with the current tools, old book IDs and real-app Git consumers intact. Stage 3 tests an external side effect and agent-authored data package. Stage 5 tests the session model before treating it as a stable public SDK. This report proposes acceptance cases; runtime behavior of the proposed system requires implementation and execution.

## Rendering contracts: theme, state and event effects

A presentation package can provide a view, theme or effect recipe independently. The consumer of a theme is a **render surface**, including one that attaches after the theme was selected. The consumer of a visual effect is a **particular live view instance that can resolve its target**. A domain event can lead to either a state update or an effect through separate bindings.

| Input | Consumer and delivery | Example |
|---|---|---|
| Typed content or source state | View receives the current value on attach and subsequent changes. A static export asks for a representation at a particular revision. | Every CI table can render a run’s current status. Reopening the book shows a failed run as failed. |
| Selected theme | Host resolves the approved book theme and density. A surface receives the current presentation context at creation, then observes replacements. | A table uses semantic roles for text, surface and failed status. The shell and isolated widget frame apply the selection separately. |
| Domain occurrence | A book-owned or view-owned binding consumes an authorized occurrence, matches its condition, and resolves a mounted presentation target. | A newly observed transition to failure may request attention on a row. A snapshot of existing failures only populates the table. |
| Effect request | Host routes a bounded, live intent to an eligible view. The view advertises supported actions and resolves stable item keys within its own surface. | Highlight an already-visible row briefly. Show, focus, selection and navigation have separate interaction effects and need separate opt-in. |

### A complete binding

Illustrative persisted binding, authored as data. The CI package in this example provides a versioned domain event. A producer with only source changes would instead bind an update selector with a tested transition from the previous status.

```js
const failureAttention = {
  id: "mark-failed-run",
  owner: { panelId: "ci-overview" },
  from: { mountId: "work-ci", event: "runCompleted/v1" },
  where: { status: "failed" },
  to: {
    panelId: "ci-overview",
    target: { part: "runRow", keyFrom: "runId" },
    effect: "highlight"
  },
  delivery: { mode: "live", ttlMs: 2000, reveal: false }
};
```

The CI view declares a target part called runRow keyed by run ID and advertises highlight support. Adam checks the event schema, key type, target ownership and permitted effect when saving the binding. At delivery it resolves the live view instance and checks that this panel is showing the producing mount. The view maps the run ID to its own element or drawing primitive. A virtualized row outside the visible range yields an unavailable target under this binding. No CSS selector or DOM handle crosses the mount boundary. Another panel may follow the same run source and react independently.

Keep the visual recipe separate from the event match. The CI integration supplies status and occurrence identity. The binding selects the target and intent. The renderer implements the effect using theme roles, accessible contrast and the user’s motion preference. The default highlight can use an outline; a reduced-motion surface can use a stationary marker. For a canvas-rendered chart this may mean redrawing one data point. The same contract works without CSS.

### Surface and host obligations

- **Attach and update.** Deliver current data, effective theme and surface capabilities when the view attaches. Keep shared widget values independent of per-view focus, hover and active animations. Detach cancels listeners and timers. A theme swap invalidates presentation; font, density or size changes also invalidate measurement and host layout.
- **Scope.** The app shell, canvas, component frame and isolated widget frame need a common theme vocabulary. Native surfaces such as terminals can map supported tokens into their own palette. The embedded browser can theme its Adam-owned frame; a third-party page has its own styling context. The export provider explicitly chooses a static representation and theme policy.
- **Routing and delivery.** Default an event-driven decorative effect to visible targets. Expire or coalesce bursts by target and occurrence; attaching later renders current state. Durable automation can record the failure independently. Return applied, unsupported, unavailable or expired when the caller requests an outcome. Acknowledgement means the target applied the effect; it cannot establish that the person saw it.
- **Authority and mutation.** Selecting or editing a theme changes book configuration or a reviewed asset. Editing the reaction changes a binding revision. A one-shot highlight only changes local view state. A request to move keyboard focus, select text, navigate, or persist a setting goes through the corresponding host policy. Agent-authored bindings retain their author’s grants.
- **Extension points.** Ship a small built-in vocabulary of semantic intents. A package can contribute a named, versioned effect with argument schema, supported surfaces, local implementation or declarative recipe, duration/cleanup and fallback. Register support on the receiving renderer. Surface discovery lets an agent or widget learn which targets and effects are available.

**Current foundation.** Adam already reads the selected theme and density from workspace config, applies the stylesheet, notifies theme listeners and remeasures after fonts load. Widget frames accept themed styles. The current effect path validates canvas/block/panel targets, addresses a registered view with a time limit and optional acknowledgement, and checks panel-kind support and page movement in the renderer. Named item-level target parts, a generic event-to-effect binding registry, and portable custom effect recipes are proposed extensions of that path. [Theme application](../desktop/ui/theme.mjs) · [Widget frames](../desktop/widgets/widget-frame.cjs) · [Effect commands](../desktop/app/window/effects.cjs) · [Live delivery](../desktop/sources/signals.js) · [Renderer dispatch](../desktop/app/window/main.mjs)

**Acceptance case.** Open two views on one CI source. Bind only the first to the failure effect. Change the theme with both open, then open a third view. All three should use the current theme and show the same failed status; only the bound, visible view should highlight a newly failed run. Reopen the book, scroll the target out of view, and switch to reduced motion in separate trials to check replay, targeting and accessibility.

## Hooks in the current application loop

Adam has a renderer edit queue, an authoritative book transaction, post-commit journal delivery and a separate rendering/measurement cycle. Each has different retry and ownership semantics. Putting a callback at each function boundary would make incidental implementation order into a package contract.

A local edit applies to the window model immediately. The queue retains edit functions and debounces a full-canvas save for 220 ms. A conflict can replay those functions against a newer model; a refusal can cause individual saves. Logical block-edit commands can reach canvas.save through changeCanvas without passing through the window queue. Book methods can also announce changes through canvas.onChange. Today the internal afterSave callback reconciles widgets. On canvas.save it runs after the journal append but **inside** the transaction; on the canvas.onChange path it runs **after** the journal transaction returns. The store flushes events after the outer commit. The callback name alone gives a package no reliable transaction guarantee. [Window queue and flush](../desktop/app/window/main.mjs) · [Save transaction](../desktop/canvas/editing/canvas-save.cjs) · [Workspace wiring](../desktop/app/workspace.cjs) · [Store commit and delivery](../desktop/sources/store.js)

| Proposed hook | Contract |
|---|---|
| Edit decision | A scoped, versioned policy receives an immutable logical edit, stable intent ID, actor, target and base revision. It can allow, propose or reject before any canonical write. Keep user edits distinct from layout-only saves. Evaluate a bounded pure policy outside the write lock; recheck revision, grants and active policy generation at commit. A retry re-evaluates against the new base without duplicating side effects. |
| Committed change | Use an authorized journal subscription with event ID and cursor. Suitable for indexers, trigger matches and other downstream work. Consumers handle reset and deduplication. No observer can veto a committed edit. |
| View attachment, updates and disposal | A view receives initial state, theme, typed updates and addressed effects, and releases its listeners at detach. Supply a bounded measurement callback only for surfaces whose intrinsic size participates in host layout. The host owns frame scheduling, focus and reflow. |
| Mount activation and disposal | Host acquires and releases registrations, subscriptions, sessions and resources for each activation. A failed activation unwinds resources; book close fences late publications. |

A pre-commit policy needs an explicit result in the write protocol. Today's renderer treats a successful save as confirmation of its optimistic model and advances its revision. If review mode records a suggestion instead, return a distinct proposed outcome and reconcile the local view with accepted content plus the review overlay. An undifferentiated success would leave the window showing uncommitted text as canonical. Policies should declare their decision domain; for the first implementation allow one disposition policy per domain and report overlapping registrations. Ordinary observers can fan out freely.
