# ADAM voice and workspace backlog

## Extension host and shared surfaces

- [ ] Continue the extension-host groundwork in its existing worktree. Let each extension declare its dependencies and contribute agent tools, signals, hooks, renderable widgets, editable canvas content types, input tools and UI actions.
- [ ] For each feature or extension, decide which actions belong in its right-click context menu, which settings or controls need an overlay, what appears on the canvas and what the agent can inspect or do. Settings open above the canvas.
- [ ] Exercise the content API with music notation, symbols and other writing systems. A user should be able to save a book, reopen it and keep editing the notation or symbols.

Agents can already submit declarative widget specs or scripted HTML/SVG. Scripted content renders in isolation and calls host tools through a bridge under the author's grants. Widgets support live updates, remounting and approved, version-pinned frontend libraries.

- [ ] Preserve that host integration during extraction. Book-owned, approved connectors publish sources that widgets can consume under their grants.

## Browser and API extension

The existing workflow provides browser observations, draft API contracts, programs and live-source publication. Use these as the starting point for extraction.

- [ ] Move the browser/API workflow into an extension. Provide a multi-tab browser overlay above the canvas, with DevTools and network recording per tab. Keep tabs, sessions and recordings running while hidden. Reopening the overlay restores the selected tab, and voice conversation remains available while it is open.
- [ ] Give the agent access to session evidence, recorded network data and imported HARs. It should be able to infer an API contract from traffic and identify the desired actions and states from the original front end.
- [ ] Let the agent turn a selected web workflow into a reusable connection and an interactive Harness-style front end on the canvas. Define operations and signals once in a shared tool interface consumed by widgets, subscriptions and agent tools.

## Wallet storage and runtime access

The wallet is currently a document in the book's SQLite database. Secret values use Electron safeStorage where OS-backed encryption is available. The fallback relies on file permissions.

- [ ] Review SQLCipher for encrypted wallet storage, with the wallet extension owning the dependency. Decide how to hold and unlock the database key and how to migrate existing wallet documents and credentials.
- [ ] Review runtime access separately from on-disk encryption. Models and widgets use named credential references like environment-variable names. Only trusted host execution may resolve a reference, when needed and within the approved operation. Models and widgets must never receive the raw value.
- [ ] Trace a credential through successful and failed operations. Check logs, results, errors, recordings, HAR imports and exports, and persisted UI state for exposure.

## Drawing and canvas layout

- [ ] Support editable vector geometry for flowcharts, automata diagrams, schematics and circuits. Start a connection from a block or node's right-click menu and choose the other endpoint. Support plain and arrowed edges, keep endpoints attached as either item moves, and let the user change direction or remove arrowheads from the edge's right-click menu.
- [ ] Make voice widgets resizable on the canvas. Expose inline placement, surrounding content wrapping, and placement in front of or behind other items in the right-click menu. Restore size and layout when the book reopens. Note: this conflicts with the block canvas, where the voice card floats over the page and text wrapping round it was removed (`block-canvas-audit.md`).
- [ ] Let users author style guides or design systems that helpers follow when writing on the canvas, including column counts, heading conventions, typography and content layout.
- [ ] Expose workspace-wide pin and unpin actions for widgets and ordinary content blocks in their right-click menus. A pinned item stays available across pages. Widget and panel pinning are the baseline on the pre-upgrade layout. After the Canvases worktree's layout upgrade, recheck those placements with `widget-placements` and `chapter-flow`, and verify ordinary block pinning across page changes and after unpinning.

## Voice feedback and context

- [ ] Review how events appear as they arrive, including whether a typewriter effect improves readability. Stream user-facing helper progress or steps and keep the latest status visible if a spoken handoff is interrupted.
- [ ] Keep the top tray small. Show one eye per active or waiting session, side by side. Active eyes stay open with an optional gentle blink. Waiting eyes close. Hover or keyboard focus reveals details such as what the session is waiting for.
- [x] List user-added files and folders in the voice widget's right-click menu. Mark one that is missing and let the user detach each individually. Detaching preserves the original file or folder.
- [ ] Indicate the scope of each attachment in that menu.
- [ ] Review the agent tools for reading the current canvas. Check whether the agent can identify visible items, the selection, open overlays and what changed, then navigate the user to the relevant canvas location.

## Storage inventory and book search

- [ ] Provide a searchable inventory of agent-created SQL tables, stores and other persistent objects. Show where each lives, what it contains and what it is for. Update the inventory when an object is renamed or removed.
- [ ] Give agents literal search by default and an explicit regex option across visual canvas text and selected fields in authorized SQL tables and stores. Support chapter or whole-book scope where applicable. Return match context, record references and links to canvas locations where available.
- [ ] Keep search read-only, bound execution and result size, and return useful errors for invalid patterns. Exclude wallet data from search and results.
