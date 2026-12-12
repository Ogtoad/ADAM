# Live sources, signals and subscriptions

Everything on the canvas that updates by itself (the file list, Git status, Activity, a feed, a widget's live values) is a *source*: a set of entries with stable ids, kept in the open book, whose changes are recorded in order so that a panel, the voice assistant or an outside client can catch up after a reload. This file describes that store as it is in `desktop/sources/` and how the host and the renderer use it. Keep it in step with the code.

- `store.js` owns registration, entries and batch transactions. Its `BookSignals` base in `signals.js` owns the journal, cursors, subscriptions and directed effects.
- `connectors/adapters.js`: the built-in sources of a workspace (`installWorkspaceSources`).
- `../schedules.js`: `Scheduler`, timed occurrences recorded in the same journal.
- `connectors/managed-projector.js`: turns the actions of helper runs into entries of the processes source and into signals.
- `validation.js`: the three checks the others share (`id`, `record`, `requireThat`).

The store lives in the book's own SQLite database (tables `live_*`, listed in [../books/LIBRORUM-FORMAT.md](../books/LIBRORUM-FORMAT.md)), so a book carries its sources' last state and its journal with it.

## Scope and actors

Every source, signal and subscription names a scope: `{ workspaceId }`, optionally with `projectId` and `taskId`. The app uses one scope, `{ workspaceId: "workspace" }`.

Every call names an actor, `{ id, kind }`. The store itself decides nothing about who may do what: it asks the `authorize(actor, operation, resource)` function it was built with. The operations it asks about are `source.read`, `event.read`, `subscribe`, `publish`, `content.read`, `view.register` and `effect.read`. The host's rule (`app/workspace.cjs`) admits its own three actors for the workspace's scope and lets only the host itself publish signals. Outside clients never reach the store directly; they go through tools, whose sharing scope is checked first (`integrations/sharing.cjs`).

## Registering a source

```js
const unregister = sources.registerSource({
  id: 'workspace.news',            // the source id
  scope: { workspaceId: 'workspace' },
  schemaId: 'news/v1',
  fields: { article: { required: ['title'], optional: ['publishedAt', 'article', 'url'] } },
  validateEntry: (entry) => true,  // checks one entry against the schema
  // one of the two, or neither:
  fetch: async ({ signal }) => entries,  intervalMs: 60000,   // polled
  start: async (sink) => { ... },                              // pushed
});
```

- `fields` is the field catalog: for each entry kind, the names of its required and optional fields. Panels and widget bindings are checked against it.
- A registration is remembered by source id. Registering the same id again with another `schemaId` or scope is refused (`Source identity or schema changed`).
- With `fetch`, the store polls: it calls `fetch`, treats the answer as the whole current set, and commits the difference. One poller runs per registered source however many panels show it. A failed poll keeps the last entries, sets the status to `stale` (or `unavailable` if the source never succeeded), remembers the error for `sources.list`, and backs off: the interval doubles per failure up to five minutes, or longer if the error carries `retryAfterMs`. A successful poll sets the status back to `ready`.
- With `start`, the adapter pushes: it receives a sink with `replace(batch)`, `publish(batch)` and an abort `signal`. If `start` throws, the status becomes `stale`.
- With neither, the host writes the entries itself through `sources.replace(sourceId, batch)` and `sources.apply(sourceId, batch)`. The processes source and the widgets source work this way.
- The function returned unregisters the source and stops its poller.

### Entries and batches

An entry is a plain object with a string `id`, a string `kind` and the fields its kind allows. The pair of source id and entry id identifies it for as long as the source exists.

- `replace({ batchId, entries })` gives the whole current set. Entry ids must be unique. The store compares it with what it holds and records an `add`, `update` or `remove` for each difference.
- `publish({ batchId, changes })` (a sink) and `apply(sourceId, { batchId, changes })` (the host) give changes: `{ op: 'add' | 'update', entry }` with the full entry, or `{ op: 'remove', entryId }`. A change that disagrees with the current state (adding an entry that exists, updating or removing one that does not) is refused.
- Every entry is checked with the source's `validateEntry` before anything is written.
- A batch commits in one transaction: the entries, one `source.entry.changed` event per change, and the status `ready`.
- A batch id is remembered per source. Sending the same batch id with the same content again changes nothing and returns the earlier position; reusing it for other content is refused. Polled batches are not remembered this way.
- A batch from a source that has been unregistered or replaced is refused (`Source run unavailable`).

### Status

A source's status is `ready`, `stale` or `unavailable`. Each change of status is an event of type `source.status.changed` with subject `{ kind: 'source', sourceId }`.

## The built-in sources

`installWorkspaceSources` registers these for the project folder. Source ids are `<workspaceId>.<name>`.

| Source id | Entry kinds and fields | Filled by |
|---|---|---|
| `workspace.files` | `file` (`path`, `modifiedAt`, optional `size`), `directory` (`path`, `modifiedAt`) | polling the folder every 5 s; in a Git repository the listing follows Git's own (tracked and untracked, not ignored). Some folder names are always skipped (`.git`, `node_modules` and the like), and an index over 50 000 entries fails with a named error |
| `workspace.git` | `status` (`dirty`, optional `branch`, `head`), `changedFile` (`path`, `area`, `change`, optional `previousPath`, `diff`), `branch` (`name`, `tip`, optional `upstream`, `ahead`, `behind`), `workflow` (`name`, `branch`, `head`, `status`, optional `details`) | polling `git` every 5 s. `workflow` entries appear when the CI connection is on (GitHub Actions through the `gh` CLI, read at most once a minute); if CI cannot be read, Git status still updates and `sources.list` carries a warning |
| `workspace.processes` | `process` and `subagent` (`label`, `runState`, optional `cleanup`, `taskId`, `result`, `parentRunId`, `detail`, `activity`) | the host, as helper runs and processes start, change and end |
| `workspace.news` (or another id per feed) | `article` (`title`, optional `publishedAt`, `article`, `url`) | polling an RSS or Atom feed every 60 s, once a feed is connected |
| `workspace.inbox` | `message` (`subject`, `sender`, `unread`, `receivedAt`, `body`) | polling a local Maildir every 60 s, once one is connected |

`runState` is one of `queued`, `running`, `exited`, `failed`, `cancelled`. `diff`, `body`, `result`, `article` and `details` are content references, `{ kind, id, revision? }`: the entry carries the reference and the content is read separately, with its own permission check (`content.read`, or a panel's `openDiff` / `openContent` action). Diffs are kept in the book (`live_content`), so a reference from the journal still resolves later.

Two more kinds of source are registered elsewhere in the host:

- `workspace.widgets` (`widgets/widgets.cjs`): one `widget` entry per widget resource shared by its placements, holding its live state (`title`, `values`, `status`, `updatedAt`, optional `progress`, `rows`, `text`, `responses`). A placement refers to the resource's definition and author settings. Every mounted view reads the same live entry.
- `workspace.program-<id>` (`api-programs/api.cjs`): one per enabled utility that publishes its results, with entries of kind `record`.

Feeds, a mailbox and CI are connected and disconnected while the app runs (`connections.*` tools, Settings › Web apps and connections); each connection registers or unregisters its source.

## Signals: the journal

Every committed change is an event in one ordered journal (`live_events`). An event is:

```js
{
  version: 1,
  eventId: '…uuid…',
  utcTime: '2026-01-01T10:00:00.000Z',
  producer: { id, kind },
  scope: { workspaceId: 'workspace' },
  subject: { kind: 'entry', sourceId: 'workspace.git', entryId: 'status' },
  type: 'source.entry.changed',
  payload: { op: 'update', entry: { … } },
  delivery: 'durable',
  causeEventId: '…'          // optional
}
```

The store assigns the event id, the time and the position; commit order is replay order.

- `source.entry.changed` and `source.status.changed` are written by the store itself.
- Any other type must be registered first with `registerSignal(type, validate)`, and is written with `publish(actor, { type, scope, subject, payload, causeEventId? })`, which runs the type's validator and the `publish` authorization. The host registers `canvas.updated`, `worker.result.ready`, `voice.state`, `call.told`, `agent.changed`, the `session.*` signals, `widget.responded` (a button pressed in a widget, with its values), and the scheduler registers `schedule.due`, `schedule.started` and `schedule.finished`.
- `canvas.updated` says what a save changed and whose change it is (`canvas/editing/canvas-diff.cjs`): `payload` is `{ revision, by, added?, changed?, removed?, moved?, truncated? }`. `by` is `{ kind }`, one of `user` (the window's own save: the user editing), `voice`, `worker` (with `runId`), `client`, `widget` or `host`; a save made by a tool is by whoever called that tool first. `added`, `changed` and `removed` are each `{ blocks: [ids], panels: [ids], nodes: [ids] }`, present only when something is in them, with at most 50 ids a list (`truncated: true` when one was cut). A node is a block of the page (a box on its page; a widget on a page is a node with its panel's id). A node that only moved or was sized is in none of them but in `moved: { nodes: [ids] }`; a block that only went to another node is in none. A change to the book itself (a chapter opened, a page moved) carries `revision` and `by` alone. The window marks what `added` names as new, unless it is the user's own (`app/window/main.mjs` `announce`).
- `voice.state` is the call's state each time it changes (`agents/voice/voice-state.mjs`, published through `voice.status`): `payload` is `{ call, input, output, work, decision? }`. `call` is `none`, `connecting`, `live` or `muted`. `input` is what is coming from the user: `silent`, `speech` (the service's own voice detection, not the microphone's level), `recognising` (they stopped; it is being transcribed), `recognised`, or `routed` with `decision` (`work`, `replace`, `cancel`, `hold`, `presentation`, `conversation`). `output` is `silent` or `speaking` (the assistant's voice), `work` is what the sessions the voice asked for are doing, the most pressing of them: `idle`, `thinking`, `tool` (one is calling a tool) or `waiting` (one waits for the user's approval). It never carries what was said.
- `session.started`, `session.tool`, `session.child`, `session.command` and `session.ended` are what happens in every agent session (a helper's run), journaled from its AHP actions by `connectors/managed-projector.js`; the vocabulary is `session-events.js`, shared with `agent.follow`. The subject is `{ kind: 'run', id }`. Every payload has `runId`, `role`, `sequence` (the AHP action's), and `parentRunId` and `origin` where the session has them (a voice dispatch's origin is its dispatchId). `session.started` adds `title`; `session.tool` adds `event` (`started`, `waiting` for the user's approval, `approved`, `declined`, `finished`, `failed`), `toolCallId` and `tool`, `title` or `outcome` where known; `session.child` adds `event` (`added` or the child's new state) and `child`; `session.command` is a shell command the session started, published by the workspace as the command's state changes (it is not an AHP action): `event` (`started`, `waiting` for the user's approval, `approved`, `declined`, `ended` with `state` and `exitCode`), `processId` and `panelId` where it has a widget, never the command's text; `session.ended` adds `outcome` (`completed`, `cancelled`, `failed`) and `error`. Sessions on another AHP host the book follows (`integrations/ahp-follow.cjs`; `sessions.host.add` with a socket, or a repository Harness2 hosts) are journaled as the same `session.started`, `session.tool`, `session.child` and `session.ended`, with `host` (the name the user gave it) and `runId` `<host>:<session>`, and without `role`, `origin` or `parentRunId`; each has a row in Activity while the book is open. Adam only listens there. In a voice call, `agents/helpers/session-notes.cjs` tells the assistant what these and `canvas.updated` say that it could not know: `ADAM_PAGE` (what a helper or another program just added to the page, with ids to point at) and `ADAM_SESSION` (a session of the call's waiting for an approval, its answer, and the end of one on a followed host). What a session writes is never journaled: the window alone is told `session.output` (`{ runId, chars, tail, sequence }`), at most twice a second a session. The window turns these into attention at the session's panel or Activity (`app/window/main.mjs`), and the voice card into `voice.state`'s `work` (`agents/voice/voice-state.mjs` `sessionWork`).
- A signal whose payload has `wake: true` is flagged by its publisher as worth waking for. It wakes nobody by itself: whoever wants to be woken listens (`agents/triggers/wake-listener.cjs`), naming the signal types it listens for and holding its own rule (what counts, what to do, whether a call in progress is told some other way), so a trigger on a signal lives with its subscriber. What a listener accepts is gathered for about three seconds per subject and delivered as a trigger's is (`triggers.signal`): an assistant turn when the workspace is idle, the running turn's inbox otherwise, once per event. The orchestrator listens for `session.tool` waiting and `session.ended`. Flagged today: those two on a followed host the user set to wake (`sessions.host.wake`), and a rehearsal asked to. Only the host publishes signals, so only its own code can flag one.
- A reader sees an event only if it may read the event and, for a source's events, the source. A `causeEventId` pointing at an event the reader may not see is removed.

`recent(actor, { selector, since?, until?, text?, limit? })` searches the journal, newest first (at most 1000 results). The tools `changes.search`, `signals.search` and `signals.poll` are built on it and on subscriptions.

## Subscriptions

```js
const close = sources.subscribe(actor, {
  selector: { scope, sourceIds?: [...], types?: [...], subject?: { kind, ... } },
  projectionSourceIds: ['workspace.processes'],   // optional
  start: { mode: 'snapshot' }                     // or { mode: 'resume', after: cursor } or { mode: 'live' }
}, send);
```

- The selector narrows by scope, source ids, event types and subject. Types must be registered and source ids must exist.
- `projectionSourceIds` asks for the entries of those sources as well as the events. The selector must then let through every `source.entry.changed` of those sources, or the subscription is refused (`Selector omits projection changes`); `live` mode cannot carry a projection.
- Frames arrive through `send`, in order:
  - `{ kind: 'snapshot', cursor, projections, statuses }` first, in `snapshot` mode: the entries and status of each projected source at one position of the journal.
  - `{ kind: 'event', event }` for each matching event after that position; the event carries its own `cursor`.
  - `{ kind: 'checkpoint', cursor }` after each round, also when every new event was filtered out, so a client's cursor keeps advancing.
  - `{ kind: 'reset', cursor, projections, statuses }` instead of a snapshot when a `resume` cursor cannot be used: throw away what you hold and start from this.
  - `{ kind: 'revoked' }` when the subscriber may no longer read what it subscribed to; the subscription has ended.
- A cursor is opaque. It is encrypted and bound to the subscriber, its selector and its projections, so it resumes only the subscription it came from.
- Delivery can repeat after a reconnect; apply events by `eventId`. Resuming from a valid cursor delivers every matching event committed after it.

The renderer opens subscriptions through the preload bridge (`window.adam.subscribe`, `sources/subscriptions.mjs`); the frames arrive over a `MessagePort`. All panels and widgets showing one source share one subscription in the page (`canvas/views/panels.mjs`).

## Directed effects

A request to show, highlight, focus, select or point at something in the window is not a journal entry. (`point` is for what is being talked about: the view keeps it marked while the voice speaks of it, `agents/voice/pointing.mjs`; the others are over at once. What the voice assistant reads to talk about, a widget or a process's output, is pointed at for it.) `effect(actor, { scope, target: { canvasId, viewId, element? }, action, ttlMs?, ack? })` checks the target, sends one `{ kind: 'effect', event }` frame (with `stay: true`, the view does not turn to another page for it) to the view registered under that `viewId`, and resolves with the outcome: `sent`, or with `ack: true` one of `applied` (the view acknowledged), `expired` (it did not within `ttlMs`, 2 s by default, 30 s at most) or `unavailable` (the store closed). Effects are never replayed. The tool is `ui.effect`.

### Attention in the window

What the page shows as happening (something arrived, a block is being rewritten, a panel's value changed, a process wrote, something was pointed out, the user clicked) is said on one bus in the window, `agents/voice/attention.mjs`: `attention.attend({ node | point, kind, by })`, heard with `attention.on(listener)`. The voice card's eye is its listener. This is presentation: nothing on it is recorded or leaves the window, and it is fed from what is already a signal (`canvas.updated`, a source's changes, `ui.effect`, `terminal.output`).

## Schedules

`Scheduler` (`../schedules.js`) is given the store and a `dispatch` function. A schedule has an id, a scope, exactly one rule and optionally a command:

- `cron`: five fields in UTC (minute, hour, day of month, month, day of week), with `*`, lists, ranges and `/step`;
- `everyMs`: an interval in milliseconds, aligned to multiples of the interval (`schedule.add` takes one minute at least);
- `dueAt`: one time.

Each time a rule comes due it makes an *occurrence*, whose id is a hash of the scope, the schedule id and the due time, so the same occurrence is never claimed twice. An occurrence is recorded as `schedule.due`, then `schedule.started` when its command is dispatched, then `schedule.finished` with an outcome: `succeeded`, `failed`, `cancelled`, `timed-out`, or `missed` when it could not start before its deadline (one minute after it was due, by default). At most four occurrences run at once, and never two of the same schedule. An occurrence that was queued or running when the app stopped is finished at the next start as `missed` or `uncertain`; it is not run again.

In the host a command is either a prompt, dispatched as a helper run, or a utility to run. The tools are `schedule.add { id, cron | everyMs | dueAt, prompt? }`, `schedule.list` and `schedule.remove { id }`; schedules are kept in the book.

## Panels on a source

A panel on the canvas has a stable id, a kind, a config and a placement, and is part of the document. The kinds the renderer draws are `voice`, `source`, `terminal`, `shell`, `browser` and `widget` (`canvas/views/panels.mjs`).

A `source` panel is all configuration, so any registered source can be shown without new code. `panel.open` creates one:

```js
panel.open {
  sourceId: 'workspace.git',
  title: 'Changed files',
  entryKinds: ['changedFile'],                 // optional: only these kinds
  fields: ['path', 'change'],                  // what each row shows
  where: [{ field: 'area', equals: 'worktree' }],   // optional: all must hold
  order: [{ field: 'path', direction: 'asc' }],     // optional
  presentation: 'list'                         // or 'count': the number of matching entries
}
```

A list shows at most 250 rows. A panel may also carry `onClick: { operationId, argsFromFields }`, which calls `sources.action` with arguments taken from the clicked entry; the operations are `openDiff` and `openContent` (resolve a content reference) and `openRun` (a helper run's record). The Activity dialog (Ctrl+Shift+P, `app/window/activity.mjs`) is not a panel: it subscribes to `workspace.processes` itself.

A widget's table or checklist can bind to a source with the same configuration (`bind: { sourceId, fields, entryKinds?, where?, order?, limit? }`); the field names are checked against the source's catalog when the widget is created.

Closing a panel ends its view. It does not stop the source, a terminal or a helper run behind it.
