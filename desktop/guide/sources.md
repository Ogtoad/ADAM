# Sources
A source is a live set of entries (files, Git status, running work, a feed, a mailbox) that panels show and agents can read, search and watch.

## What exists

`sources.list {}` returns every registered source with its id, its field catalog (for each entry kind, the required and optional fields), its status (`ready`, `stale` or `unavailable`) and the last error of one that is failing.

Sources a workspace usually has:

| Source id | Entries |
|---|---|
| `workspace.files` | `file` and `directory` entries of the project folder: `path`, `modifiedAt`, `size` |
| `workspace.git` | `status` (`dirty`, `branch`, `head`), `changedFile` (`path`, `area`, `change`, `diff`), `branch` (`name`, `tip`, `upstream`, `ahead`, `behind`), and `workflow` (CI runs) when CI is connected |
| `workspace.processes` | running and finished work: `label`, `runState` (`queued`, `running`, `exited`, `failed`, `cancelled`), `activity`, `detail` |
| `workspace.widgets` | one entry per widget with its live state |
| `workspace.news`, or another id per feed | `article` entries of a connected feed: `title`, `publishedAt`, `url` |
| `workspace.inbox` | `message` entries of a connected mailbox: `subject`, `sender`, `unread`, `receivedAt`, `body` |
| `workspace.program-<id>` | `record` entries published by an enabled utility (see `apis`) |

Always take ids and field names from `sources.list`; the set depends on what is connected.

## Read

`sources.snapshot { sourceId }` returns the entries now, the status, and the error when the source is stale or unavailable.

Some fields are references to larger content (`diff`, `body`, `result`). Read one with `content.read { ref }`, passing the reference as it appears in the entry.

## Show

`panel.open { sourceId, fields, … }` puts a live list or a count on the page (`panels`). A widget's table or checklist can bind to a source (`widgets`). A scripted widget follows one with `adam.on('source:<id>', …)` (`widget-scripts`).

## Watch

`sources.watch { sourceId }` subscribes the voice assistant: whenever the source's entries or status change, Adam sends a note beginning `ADAM_SIGNAL` with the source id and what changed. `sources.unwatch { sourceId }` stops it; `sources.watches {}` lists what is watched, how many changes were delivered and how many were dropped because no call was active. A source that is unavailable can still be watched and reports when it comes back.

To act on changes while no call is active, use a trigger (`triggers-and-schedules`).

## Search what changed

Every change is recorded in order: entries added, updated and removed, status changes, edits to the canvas, runs starting and ending, widget responses, schedule occurrences.

- `changes.search { text?, limit? }`: recent changes, newest first, optionally containing some text.
- `signals.poll { sourceIds?, after?, limit?, waitSeconds? }`: for clients that only call tools. It returns what changed since the cursor of a previous call, oldest first, with a new cursor; `waitSeconds` (at most 25) waits for a change when there is none yet.

## Connect outside feeds

- `connections.list {}`: the outside feeds this workspace knows, each with its status and, when connected, the source id to use.
- `connections.connect { kind, id?, url?, path? }`:
  - `kind: "feed"` with `url`: an RSS or Atom feed. `id` is a short lowercase name (default `news`); another id adds another feed.
  - `kind: "git"` with a distinct `id` and the `path` of a Git worktree inside the project: mount another repository. Its changed files, branches and diffs are available through the returned source ID (for example `workspace.backend`). Disconnecting it leaves the main repository connected.
  - `kind: "maildir"` with `path`: a local Maildir (absolute, or from the project folder). Mail belongs to the book: every message found there is taken into the book, and the inbox and message bodies are read from the book, so the mail stays (and is sealed with a protected book) when the folder is moved or gone. The connection then reads `degraded` with the folder it misses; connect again with the new path. `consume: true` also removes each message from the folder once the book has it: only for a folder a connector writes for Adam alone, never a mailbox another mail program uses.
  - `kind: "ci"`: GitHub Actions runs of this repository, added to the Git source. It uses the `gh` command-line tool with the user's sign-in.
  - `kind: "command"` with `id` and `command`: a connector (see below).
- `connections.disconnect { id }` switches one off and keeps it; `connections.reconnect { id }` switches it back on.

A connection takes effect at once and again each time Adam starts. Removing one is the user's (Settings › Web apps and connections).

### Connectors: a command the book runs

Anything that has to be polled or held open (mail over IMAP, an API without a feed) is a connector: `connections.connect { kind: "command", id, command, credentials?, every?, source? }`. The book runs the command itself, in the workspace folder, so it does not end with your run or with the voice call, which a command started with `shell.run` does.

- It does nothing until the user approves it in Settings › Web apps and connections, where they see the command and the credentials it is given; tell them it is waiting there. Changing the command or its credentials asks again.
- Approved, it starts at once and again each time Adam starts. A command meant to keep running is started again when it ends, after a pause that grows while it keeps ending. With `every` (seconds, 60 to 86400) it is instead run to its end that often.
- `credentials` are wallet credential names allowed for shell, supplied as `ADAM_SECRET_<NAME>` as for `shell.run`.
- The command keeps what it fetches in the book with `source.put` (next section) and its cursor in that source's `state`; `source` names that source so the connection reports its `sourceId`.
- `connections.list` says whether it is `running`, when it last ended (`lastRun`), when it runs next (`nextRun`) and, when it failed, why with the end of its output. Its process is `shell.connection.<id>`: `shell.read` reads its output.

```
connections.connect { "kind": "command", "id": "loopia-mail", "command": "python3 -u loopia_signal.py",
                      "credentials": ["Personal Email"], "source": "loopia-inbox" }
```

## Keep data in the book: `source.put`

Everything a connection brings in, and everything using Adam produces, is kept in the book. A connector or script never leaves its data in files for Adam to pick up, and never keeps a cursor or cache file of its own: it hands the records to the book and keeps its state there too.

- `source.put { source, title?, entries?, remove?, replace?, state? }` keeps records in the book as a live source. The first put to a name (short and lowercase, such as `orders` or `loopia-mail`) makes the source `workspace.<name>`; panels, widgets and triggers follow it like any other.
  - `entries`: up to 500 per call, each `{ id, ...fields }`. `id` names the record for good: a known id is updated, a new one added. Fields are short text (up to 4000 characters), numbers, `true`/`false` or `null`; a field left out of an update is gone.
  - `content` on an entry is its long text (a message body, up to 2 MB). It is kept in the book and the entry carries a `body` reference: read it with `content.read { ref: entry.body }`. Content not sent again stays.
  - `remove`: ids to take out. `replace: true`: the given entries are the whole set.
  - `state`: a small object (up to 16 KB) kept with the source, for the connector to carry on where it stopped: the last id seen, a cursor, a page number.
  - A source holds at most 5000 entries; remove old ones in the same call when it is full.
- `source.info { source? }`: a kept source's `sourceId`, number of entries and `state`; without `source`, all of them. Read the entries with `sources.snapshot`.
- Forgetting a kept source with its entries is the user's.

### From a script

A command started with `shell.run` can call these two tools itself, while it runs, through three environment variables Adam sets: `ADAM_NODE` (Adam's own executable), `ADAM_CALL` (the caller script) and `ADAM_API` (this command's attachment; it reaches `source.put` and `source.info` and nothing else).

```
ELECTRON_RUN_AS_NODE=1 "$ADAM_NODE" "$ADAM_CALL" source.put '{"source":"orders","entries":[{"id":"A1","total":12.5}]}'
```

The arguments may come on standard input instead; the result is printed as JSON, and an error goes to standard error with exit code 1. In Python:

```python
import json, os, subprocess

def adam(tool, **args):
    done = subprocess.run([os.environ["ADAM_NODE"], os.environ["ADAM_CALL"], tool], input=json.dumps(args), text=True,
                          capture_output=True, env={**os.environ, "ELECTRON_RUN_AS_NODE": "1"})
    if done.returncode:
        raise RuntimeError(done.stderr.strip())
    return json.loads(done.stdout)

state = adam("source.info", source="loopia-mail")["state"] or {}   # fails on the first run: the source is made by the first put
adam("source.put", source="loopia-mail", entries=[{"id": "uid-7", "subject": "Hello", "content": "The body."}], state={"lastUid": 7})
```

Write a connector this way: fetch, `source.put` what is new with the new `state`, then exit (and connect it with `every`) or wait and fetch again. Hand it to the book as a `command` connection, above: a command you start with `shell.run` ends when your run does. Either way nothing is written beside the book.

## When a source is stale

`stale` means the last read failed and the entries shown are the last good ones; `unavailable` means it has never been read successfully. `sources.list` carries the reason. Common ones: the folder is not a Git repository, a feed address does not answer, `gh` is not signed in. The source retries by itself, more slowly after repeated failures.
