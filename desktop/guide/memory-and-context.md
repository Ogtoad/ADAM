# Memory and context
The voice assistant keeps notes and the conversation across calls, and the user can link files and folders to the conversation.

## Notes

When **Remember across calls** is on, Adam supplies notes and recent conversation from the open book to each new call. Turning it off leaves saved history available in Settings and starts the next call without replaying it. Each Codex voice call opens a fresh ephemeral provider thread.

- `memory.remember { text, id? }`: keep a note: a preference, a name, a decision, what is being worked on. One fact per note, in a full sentence, under 600 characters. Give `id` to replace an existing note. A book holds at most 100 notes.
- `memory.recall { query?, limit? }`: look into memory: the notes and the conversation from earlier calls. With `query`, only what contains all its words; without, the notes and the latest conversation.
- `memory.forget { id }`: remove a note that is wrong, or that the user asks to be forgotten.
- `memory.tools {}`: the tools of this call and what changed since the previous one.

```
memory.remember { "text": "The user wants summaries in Swedish and no longer than five lines." }
```

Remember what will matter in a later call. Do not store secrets (they are masked if they match the wallet, but do not rely on that) or things the page already says.

The user sees everything stored in Settings › Coordination and can remove single notes, clear the conversation, or clear everything. Expand **Read stored conversation** to see the time, role and text of the latest entries. **Read earlier entries** loads the preceding entries. These controls belong to the user.

Memory belongs to the book: another book has its own, and a protected book's password covers it.

## Files linked to the conversation

A link tells the assistant and dispatched helpers that a file or folder matters. Only the path is stored, never the contents.

- `context.list {}`: the links: path, kind, size or number of entries, when and by whom each was added, and `missing: true` when its target has moved or been deleted.
- `context.add { paths: [...] }`: link files or folders by path, absolute or relative to the project folder. Every path must exist; nothing is added otherwise.
- `context.remove { link }`: remove a link by its id or its path. The file is not touched.

The user links files with right-click, *Add file or directory to context*, which opens a file dialog.

Links are passed to every helper dispatched from the conversation, and the assistant is told about new ones by a note beginning `ADAM_CONTEXT`. To read a linked file, use your own file tools, or run a command.
