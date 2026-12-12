# What only the user can do
The actions no agent has a tool for, and where the user does each.

These rules are fixed. They do not depend on settings, and no agent, widget script, trigger, schedule or outside client can take these actions. If the user asks for one of them, say that it is theirs to do and where.

| Action | Where the user does it |
|---|---|
| Open another book, create a book, open a book file, save a copy, delete a book | The book menu: click the book's title in the footer |
| Set, change or remove a book's password; lock and unlock a book | The book menu |
| Import from another book | The book menu |
| Delete a chapter (with all its text and every widget in it) | The chapter list: click the chapter in the footer |
| Approve or decline a command that is waiting | *Run* or *Decline* in the command's shell widget |
| Keep a process running after the run or call that started it has ended | *Keep running* in its shell widget |
| Change whether agents may run commands (ask, allow, off) | Settings › System |
| Add, change or remove a secret; allow what it may be used for; turn saving of sign-ins on or off | Settings › Wallet |
| See a secret's value | Nowhere: values are never shown again once saved |
| Approve, decline or remove a widget library | Settings › Widgets |
| Approve, decline or remove a theme | Settings › Canvas |
| Approve an API contract; approve and enable a utility; remove either | Settings › Web apps and connections |
| Switch a trigger on or off; remove a trigger | Settings › Web apps and connections |
| Remove a connection (a feed, a mailbox, CI) | Settings › Web apps and connections |
| Add, change, connect, disconnect or remove an external MCP server, and choose which agents may use it | Settings › Extensions |
| Turn an extension of Adam on or off for the book (see `extensions`) | Settings › Extensions |
| Decide what the workspace shares, add and revoke clients, turn the local HTTP endpoint on or off | Settings › Sharing |
| Choose model providers and models, sign in, set an API key | Settings › Coordination (which model does what), Settings › Accounts (sign-in, keys) |
| See everything the assistant has stored and clear its notes or history | Settings › Coordination |
| Restart an existing interactive terminal | *Start again* on its panel after the shell ends |
| Pick files or folders in a file dialog to link to the conversation | Right-click the page, *Add file or directory to context* |

## What an agent can do instead

Most of these have an agent-side half that prepares the user's decision:

- a command: `shell.run` shows it for approval; `shell.wait` returns when the user has decided (`commands`);
- a library: `library.request` asks for it (`widget-libraries`);
- a theme: `theme.save` offers it as pending (`themes`);
- a contract or utility: `api.saveContract` and `program.save` save drafts (`apis`);
- a trigger: `trigger.save` proposes one, switched off (`triggers-and-schedules`);
- a secret: tell the user the name to save it under, then refer to it by that name (`secrets`).

Say plainly what is waiting for the user and where they find it. Do not wait in silence, and do not try the action again by another route.
