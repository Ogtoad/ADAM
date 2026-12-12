# When something fails
What the common errors mean and what to do next, for agents and for the user.

## A call timed out

Every tool call is answered: with its result, its error, or, if it does not settle in time, a timeout. A timeout cancels what can be cancelled and its error carries an **operation id**.

`operation.status { operationId }` says what became of it: `running`, `succeeded` (with its result), `failed` or `cancelled`. **Check before retrying**, so nothing is done twice.

For a command, the process is the record: `shell.read { processId }` works after any timeout of `shell.wait` or `shell.read`. Never run the command again to find out.

## A refusal

See `access` for how refusals read. In short: `Unknown operation` is a wrong name, `No permission for …` is a tool you do not hold, and neither is fixed by trying a different route. If the action is the user's, say where they do it (`user-only`).

## "The workspace has closed"

The book was closed, locked or switched while a call was under way. Calls in flight are cancelled and later ones are refused. A voice call ends with the book; a helper run is recorded as cancelled. Nothing is lost from the book. Work continues when the user opens it again.

## A locked book

`… the book "…" is locked` means a protected book is closed. Only the user unlocks it, from the book menu in the footer.

## A widget will not create or change

- `Widget element N has an unknown kind …`: the error lists the kinds. Buttons go in an `actions` element.
- `… needs a key` / `reuses the key`: value elements need a unique key.
- `… binds an unknown source field`: take field names from `sources.list`.
- "This widget already exists": use `widget.replace`, or `widget.close` first.
- A widget on a page of another chapter is refused by name: open that chapter.
- A script error appears in the status line at the top of the window. Fix the script and `widget.replace` it.
- A library is not installed: `library.list`, then `library.request` and tell the user it waits in Settings › Widgets.

## A source is stale or unavailable

`sources.list` gives the reason. The last good entries stay visible and the source retries by itself. Typical causes: the project folder is not a Git repository, a feed does not answer, `gh` is not signed in, a Maildir path is wrong.

## A helper run failed

`agent.diagnose { runId }` first, then `agent.logs { runId }`. Common endings: the deadline was reached (ten minutes at most), the provider was not signed in, the run was cancelled, or Adam was closed while it worked. Do not dispatch the same assignment again unchanged.

## A program was not found

"The Codex CLI was not found: no codex on PATH" (or the same for Claude, Git, `gh`) means the program is not installed or not on the `PATH` Adam was started with. Install it, or start Adam from a terminal where the command runs.

Terminals on Linux use a helper that is in the package. Run from source without that helper built (`node desktop/runtime/posix/build.cjs`), they need Python 3, and without either a terminal does not start.

## The voice does not start

- The voice card offers *Sign in*: the ChatGPT sign-in is missing or expired.
- No sound in or out: check the system's default microphone and output, and the system's own privacy setting for microphone access.
- It connects but work fails: the provider chosen for helpers in Settings › Coordination may not be ready; Settings › Accounts shows each provider's state.

## Windows says the program is not trusted

The Windows package is not code-signed. Choose *More info*, then *Run anyway*, after checking the download's checksum.

## Asking the assistant

Any of this can be asked aloud: the assistant can read this guide (`guide.list`, `guide.read { topic }`), its own access report, a run's log and a source's status, and say what it finds.
