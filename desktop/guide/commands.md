# Running commands
An agent runs a local command with `shell.run`; it appears in a shell widget on the page, where the user sees it, approves it if asked, and can stop it.

## The permission

Whether an agent may run commands is the user's setting, per kind of agent, in Settings › Access:

- **Ask me for each command**: the command waits in its widget until the user clicks *Run* or *Decline*. This is the default for the voice assistant.
- **Allow**: the command starts at once. This is the default for dispatched helpers.
- **Off**: `shell.run` is refused.

`access.report` tells you which applies to you. No agent can change it or approve its own command.

## Run

`shell.run { command, title?, credentials?, show? }` returns a `processId` and the state.

- The command runs in the project folder, on the user's machine, as the user. Adam adds no sandbox.
- `title` labels the widget.
- `show: true` opens the widget from the start, for something the user should watch or type into. Otherwise the command runs in the background; a command waiting for approval gets its widget at once.
- `credentials` is a list of up to eight Secrets Wallet names allowed for shell use. Each is given to the command as the environment variable `ADAM_SECRET_<NAME>` (and `ADAM_SECRET_<NAME>_USERNAME` for a login); its value is masked in the output. See `secrets`.

```
shell.run { "command": "npm test", "title": "Unit tests" }
```

## Follow it to its end

The `processId` is how you learn the outcome.

- `shell.wait { processId, timeoutMs?, after? }` waits until the process ends (30 seconds by default, 50 at most per call) and returns its state, exit code and output. For a command waiting for approval it returns once the user has approved it and it has ended, or declined it. `timedOut: true` means it is still running or still waiting: call `shell.wait` again with the same `processId`.
- `shell.read { processId, after? }` returns the state and the output so far. Pass `after` (the `next` value of an earlier read) for only what is new. A finished process stays readable.
- `shell.list {}` lists the processes.

States: `awaiting-approval`, `running`, `exited` (with an exit code), `failed` (it could not start), `stopped`, `declined`.

**Never run a command again to find out what happened.** If a read or wait fails or times out, read the same process again, or ask `operation.status` with the operation id from the error.

The voice assistant is also told without asking: a note beginning `ADAM_COMMAND` arrives whenever a command it started, or one a helper it dispatched is waiting on, changes state.

## Interact and stop

- `shell.write { processId, text }` sends input as if typed; end a line with `\n`.
- `shell.show { processId }` opens the widget of a background process, when the user asks to see it or it needs their input.
- `shell.stop { processId }` stops a running process with everything it started, or withdraws one still waiting for approval.

## How long a process lives

A process belongs to whoever started it and ends with that owner, together with everything it started:

- one a helper started ends when that helper's run ends;
- one the voice assistant started ends when the call ends;
- one the user started ends when the book closes.

If something should keep running (a development server, a watcher), tell the user to click *Keep running* in its widget. It then belongs to the book and runs until the book closes or someone stops it. Only the user can do this.

## Asking well

When a command waits for approval, say so and say what it does; the user decides in the widget. If they decline, do not rephrase the same command and try again: ask what they would like instead.

## Terminals

A command can keep what it fetches in the book itself: Adam sets `ADAM_NODE`, `ADAM_CALL` and `ADAM_API` for it, which reach `source.put` and `source.info` (see the sources topic, *From a script*).

A terminal panel (right-click the page, *Terminal*) is the user's own interactive shell. It is not a tool for agents; use `shell.run`. The panel stays in the book, but its shell ends with Adam (or when the user types `exit`): the panel then says so and offers *Start again*, which gives it a new shell.
