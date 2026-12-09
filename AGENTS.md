# Working in this repository

For agents (Codex, Claude Code and others) and for people.

## Tests

- **Unit tests:** `npm test`, from the repository root. They open no window.
- **The real-app check:** `npm run check` for the whole check (about nine minutes), `npm run check -- <name>` for one part of it. The names are the `ADAM_CHECK_ONLY` values in `desktop/test/electron-check.cjs` (`layout`, `fit`, `editing`, `spanning`, `anchored`, `keys`, `command-status` and more). Run only the parts a change touches, and the whole check before a push.
- **Never start the check any other way on this machine.** Not `electron desktop --verify-workspace`, not `electron43 desktop --verify-workspace`, not a packaged Adam with `--verify-workspace`. The check starts the app itself, whose window is maximized and takes the keyboard and the pointer on the screen the user's pointer is on: it interrupts the user every time, and on a desktop in use its steps fail at random. `npm run check` gives the check a display of its own that is on no screen (`desktop/dev/check.cjs`). The same holds for anything else that would show the app's window while the user works: ask first.
- **Temporary files:** `/tmp` on the development machine is a memory disk that fills up. Give a test run a temporary folder of its own (`TMPDIR=<folder> npm test`) and delete it afterwards. `npm run check` removes what it makes.
