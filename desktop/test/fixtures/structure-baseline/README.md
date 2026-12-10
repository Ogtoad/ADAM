# Before-move structure baseline

Captured from revision `39414a3` on Node 24.20.0. From the repository root, run:

```sh
node desktop/dev/structure-baseline.cjs
npm test
```

The first command compares the 103 file paths selected by the root test script, independent of platform-specific skips. It also checks the registered voice tools and aliases, the built-in helper tools on a run attachment, the local owner and a restricted MCP client with canvas access and signals for `workspace.processes`. The client reads MCP discovery through the production request handler. The manifest retains tool names and canonical SHA-256 fingerprints of the complete descriptors, including schemas and descriptions. The helper attachment uses the built-in tool set and the model-dependent catalog is outside this check. Use `--print` to emit a fresh manifest for comparison when a contract or discovered path intentionally changes.

The frozen manifest stays at the baseline revision. The explicit test path, added widget mount tools, and selection export descriptor mappings in `migration.json` describe the migration.

The synthetic format-4 books were made through the workspace save and widget operations from the same revision. The checker opens copies and records chapter order and IDs, page and block identities and content fingerprints, widget definitions and placements, live widget values, settings, and kept-file fingerprints.

- `canvas.librorum` has a long chapter, an appendix and a workspace-pinned two-column widget with saved state. The saved workspace uses three columns, a serif body face at 16 px, and 80% page width.
- `protected.librorum` has a page-anchored widget and a kept file in a sealed book. The fixture password is `synthetic baseline fixture`. Both files retain the legacy `columnStart` placement field alongside the current fields.

This checker measures host readback. The renderer viewport and timing checks are tracked in the project structure plan. The book copy, import and cross-platform protection checks are part of the root test suite.

Since format 6 a book keeps no pages. The checker reads each chapter's blocks and compares them with the baseline page by page: the same blocks in the same order as the baseline's pages one after another, each old page's blocks with the same content fingerprint, and each panel with its placement as before less its page (`pageId`, `originPageId`, `passage`); a panel on the text must now be anchored to a block of its own chapter. The tool descriptors that changed with it (no `pageId`, page numbers as the window shows them, `canvas.turnPage` removed) are listed in `migration.json`.
