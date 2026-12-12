# Finding out what you can do
Ask the workspace what you hold and what is permitted before you try, and read refusals for what they say.

## The access report

`access.report {}` answers for the caller. It lists:

- every tool you have, by the name you call it with, and whether it is available now;
- whether you may read, create and edit files and run local commands, and where;
- every registered source, whether you can read and subscribe to it, its status, and the reason when it is stale or unavailable;
- the operations you are not permitted to use.

A voice model that has workspace tools of its own (a call the Codex program's own thread answers) calls it `my_access`; the helper that works for a call calls it `access.report`. The user sees the same report for each kind of agent in Settings › System.

Use it instead of assuming. Tool lists differ between the helper of a voice call, a dispatched helper, a widget and an outside client, and they change when the user changes permissions, connects an MCP server or installs a library.

## Related questions

- `memory.tools {}`: the voice assistant's tools in this call and what changed since the previous call. Use it when asked whether your tools were updated.
- `permissions.read {}` is the user's; an agent learns its command permission from `access.report`. It is one setting for every agent, *Ask me for each command* unless the user changed it (`commands`).
- `mcp.tools { server? }`: the tools of external MCP servers you may use. See `mcp-and-sharing`.
- `widget.actions {}` and `widget.classes {}`: what a widget can do and which shared CSS classes exist. See `widgets`.

## How a refusal reads

- `Unknown operation <name>`: there is no such tool. Check the name against your access report.
- `No permission for <name> (caller …)`: the tool exists but you do not hold it. Do not look for another route to the same effect; tell the user what you cannot do and, if it is theirs to do, where (see `user-only`).
- `No permission for shell.run: local commands are turned off for …`: the user switched commands off in Settings › System.
- `Scope denied: …`: an outside client asked for something outside the scope the user shared.
- `<name>: expected an object of arguments`, or an error naming a field: the arguments were wrong. Every tool takes one object; unknown fields are refused.
- `<name>: the book "…" is locked`: the book is protected and closed. Only the user unlocks it.
