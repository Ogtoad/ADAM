# Panels
A panel is a live box on a page: a source list, a browser, a terminal, a command or a widget.

## Open

`panel.open { sourceId | url, title?, fields?, entryKinds?, where?, order?, presentation?, place?, pinned? }` returns the `panelId`.

- With `sourceId` (from `sources.list`) it opens a live list of that source's entries. `fields` are the entry fields each row shows, `entryKinds` keeps only some kinds, `where` is a list of `{ field, equals }` that must all hold, `order` a list of `{ field, direction: "asc" | "desc" }`, and `presentation` is `list` or `count`.
- With `url` it opens a browser panel on that address (see `browser`).
- `place { x, y, width }` puts it there on the page showing, in the page's units (as for `canvas.write`, see `writing`). What it would lie over makes way, moving to the nearest room on the page or on to the next page; a place off the page is refused. Without `place`, it goes in free room on the page showing, or on the next page when there is none.
- `pinned: true` pins it to the view instead (below).

```
panel.open { "sourceId": "workspace.git", "title": "Changed files",
             "entryKinds": ["changedFile"], "fields": ["path", "change"] }
panel.open { "sourceId": "workspace.processes", "presentation": "count",
             "where": [{ "field": "runState", "equals": "running" }],
             "place": { "x": 0.1, "y": -0.45, "width": 0.35 } }
```

Widgets are opened with `widget.create` (`widgets`), commands with `shell.run` (`commands`), a helper run's panel with `agent.show` (`dispatch`).

## On a page, or pinned

**A panel on a page is a block of that page,** like a paragraph or a picture: it has a place (`x`, `y`, `width`) and its id is the block's id. It stands where it was put, takes up room there, and nothing else may lie over it: what is in its way makes way. Its width is set; its height is its content's, and it grows downwards, moving what is under it, down to the foot of the page. When its content is taller than that, the panel stops at the foot and scrolls inside.

**A pinned panel** belongs to the view, not to a page. It stands over every page and stays where it is when the user turns pages. It takes its room away from every page: blocks make way for it as for any block, so pinning a panel leaves less of each page for blocks, and the room under it is not free room. Nothing comes back when it is unpinned or closed: blocks that moved stay where they went. Its place is `{ x, y, width }` in the same units, and its height is its content's.

## Place and size

- `canvas.place { panelId, x?, y?, width?, page? }` moves a panel on a page, to another page of the chapter, or makes it wider or narrower. Give only what changes. What it would lie over makes way, and the result says which blocks moved.
- `canvas.move { nodeIds: [panelId], page | pageId, chapter | chapterId, show? }` moves it to a page of another chapter, where it goes in free room.
- `panel.arrange { panelId, padding?, scale? }` changes the room inside it: `padding` (0 to 120, in pixels) and `scale`, the size of what it shows.

Ask `page.read` first: it gives each block's place and the free room on the page as rectangles.

## Close

`panel.close { panelId }` closes a panel. Closing ends the view only: it does not stop a helper run or a source behind it. A dispatched helper can close the panels its own assignment opened, and should when it is done with them; any other panel is the user's to close (a widget is closed with `widget.close`).

## Point at something

`ui.effect { target, action, ack? }` shows the user where something is, without changing the document:

```
ui.effect { "target": { "canvasId": "workspace",
                        "element": { "kind": "panel", "id": "panel.…" } },
            "action": "highlight" }
```

`action` is `show`, `highlight`, `focus` or `select`; `element.kind` is `block` or `panel`. For most purposes `canvas.goto { blockId | panelId }` is simpler: it opens the right page, scrolls and highlights.

## In the window

A panel's controls appear when the pointer is over it or it has focus. Sizing needs the layout key held (Ctrl here and below, unless the user chose another under Settings, Input). Drag a panel by its title bar to move it (or Ctrl-drag it from anywhere on it), and Ctrl-drag one of its sides for the width. It can be let go anywhere on the page, and what is in its way makes way; while it is dragged, the place it would land is outlined. Its height is its content's: it is not set. Hold Alt and turn the wheel at a panel's edge to change its padding. Ctrl+Shift+P opens Activity from any page.
