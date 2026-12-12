# Panels
A panel is a live box on a page: a source list, a browser, a terminal, a command or a widget.

## Open

`panel.open { sourceId | url, title?, fields?, entryKinds?, where?, order?, presentation?, column?, top?, pinned? }` returns the `panelId`.

- With `sourceId` (from `sources.list`) it opens a live list of that source's entries. `fields` are the entry fields each row shows, `entryKinds` keeps only some kinds, `where` is a list of `{ field, equals }` that must all hold, `order` a list of `{ field, direction: "asc" | "desc" }`, and `presentation` is `list` or `count`.
- With `url` it opens a browser panel on that address (see `browser`).
- It is placed where there is room unless `column` and `top` are given.

```
panel.open { "sourceId": "workspace.git", "title": "Changed files",
             "entryKinds": ["changedFile"], "fields": ["path", "change"] }
panel.open { "sourceId": "workspace.processes", "presentation": "count",
             "where": [{ "field": "runState", "equals": "running" }] }
```

Widgets are opened with `widget.create` (`widgets`), commands with `shell.run` (`commands`), a helper run's panel with `agent.show` (`dispatch`).

## Place and size

`panel.arrange { panelId, column?, top?, columnSpan?, padding?, automatic? }`

- `column` (1 to 8) and `top` (0 to 1 of the column's height) place it.
- `columnSpan` makes it that many columns wide, up to the columns the layout has.
- `padding` (0 to 120) is in pixels. There is no height: a panel is as tall as its content, and one taller than its column is capped there and scrolls inside.
- `automatic` lists fields to clear back to their automatic value.

Ask `canvas.overview` first: for the page showing it reports each column’s free intervals and suggests the largest contiguous space, including room above a pinned panel.

A panel on a page is anchored to a block of the text (`placement.blockId`): it is shown on whichever page holds that block, so it stays with its text when the window, and with it the pages, changes. A panel made while the user is on a page is anchored to the block that page begins with; when its block is erased it is anchored to the block before. A pinned panel stays visible across page turns. It takes room on every page, and the text makes room for it: what no longer fits goes on, on the next page in the strip. Nothing in the document is cut or changed by that, and the text is back where it was when the panel is unpinned or closed.

## Close and move

- `panel.close { panelId }` closes a panel. Closing ends the view only: it does not stop a helper run or a source behind it. A dispatched helper can close the panels its own assignment opened, and should when it is done with them; any other panel is the user's to close (a widget is closed with `widget.close`).
- `canvas.move { panelId, toPage, show? }` moves a panel to another page: it is anchored to the block that page begins with.

## Point at something

`ui.effect { target, action, ack? }` shows the user where something is, without changing the document:

```
ui.effect { "target": { "canvasId": "workspace",
                        "element": { "kind": "panel", "id": "panel.…" } },
            "action": "highlight" }
```

`action` is `show`, `highlight`, `focus` or `select`; `element.kind` is `block` or `panel`. For most purposes `canvas.goto { blockId | panelId }` is simpler: it opens the right page, scrolls and highlights.

## In the window

A panel's controls appear when the pointer is over it or it has focus. Moving and sizing need the layout key held (Ctrl here and below, unless the user chose another under Settings, Input): Ctrl-drag a panel from anywhere on it to move it, and Ctrl-drag one of its sides for the width, snapping to whole columns; the page is laid out as it would be while it is dragged. Its height is its content's: it is not set (an agent sets the width with `panel.arrange { panelId, columnSpan }`). A column never scrolls: text that does not fit a page continues on the next one, and a panel is fitted to the room below where it starts and scrolls inside itself. `canvas.geometry` says `overflow: true` for a column where something is still cut off at the end; move or shorten what is there. Hold Ctrl to see the layout's boxes; hold Alt and turn the wheel over a region to change its size. Ctrl+Shift+P opens Activity from any page.
