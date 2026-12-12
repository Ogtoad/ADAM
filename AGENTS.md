# Working in this repository

For agents (Codex, Claude Code and others) and for people.

## Tests

- **Unit tests:** `npm test`, from the repository root. They open no window.
- **The real-app check:** `npm run check` for the whole check (about nine minutes), `npm run check -- <name>` for one part of it. The names are the `ADAM_CHECK_ONLY` values in `desktop/test/electron-check.cjs` (`layout`, `blocks`, `placements`, `canvas-layout`, `moves`, `editing`, `keys`, `command-status` and more). Run only the parts a change touches, and the whole check before a push.
- **The check never shows on the user's desktop.** It is the app itself at work, with a window that is maximized and takes the keyboard and the pointer, so on Linux the app runs it on a display of its own that is on no screen, however it is started (`desktop/app/electron/check-display.cjs`). Do not work around that: no `ADAM_CHECK_VISIBLE=1`, and nothing else that shows the app's window while the user works, unless the user asks to see it. It cannot run minimized or behind other windows: a window that is not in front is hardly drawn and gets no keys, and its steps fail at random. Prefer `npm run check` to the bare `--verify-workspace` command: it also gives the run its own state, workspace and voice profile and removes them.
- **Temporary files:** `/tmp` on the development machine is a memory disk that fills up. Give a test run a temporary folder of its own (`TMPDIR=<folder> npm test`) and delete it afterwards. `npm run check` removes what it makes.
