# Widgets
A widget combines elements such as text, fields, choices, tables, progress, buttons and drawings with live state that the user and agents can change. One widget can have several panel views.

**When not to make one.** A report, a summary, findings, or any text for the user to read goes on the page as text (`canvas.write`), where it is part of the document, can be edited, searched and exported. A widget is for something live or interactive: values that update, a form, a chart, buttons.

**Where it goes.** A widget on a page is a block of that page, with a place of its own (`x`, `y`, `width`, as for `canvas.write`; see `writing`). Without `place` it goes in free room on the page showing, or on the next page when there is none. With `place { x, y, width }` it is put there, and the blocks it would lie over make way (read the page first: `page.read` gives the free room). `pinned: true` pins it to the view instead, over every page; blocks make way for it there too, so a pinned widget leaves less of each page for them (see `panels`).

## Two parts

- The **spec** (structure) is part of the document: `widget.create` makes it, `widget.replace` changes it.
- The **live state** (values the user entered, progress, table rows, text, a status line, recent button presses) changes without touching the document: `widget.set` updates it in place.

## Create

`widget.create { title, spec, panelId?, place?, pinned? }` returns `{ panelId, widgetId, created }`.

`spec.elements` is a list of up to 40 elements. Each has a `kind`; elements whose value you want to read or update carry a `key` (a letter, then letters, digits, `-` or `_`).

| Kind | Fields |
|---|---|
| `text` | `text`; a `key` to update it later |
| `field` | `key`, `label`, `type` (`text`, `number`, `date`, `multiline`), optional `value`, `placeholder` |
| `select` | `key`, `label`, `options: [{ id, label }]`, optional `value` (an option id) |
| `choice` | `key`, `options`, optional `label`, `value`: one of several, shown at once |
| `checklist` | `key`, `items: [{ id, label, done? }]`, or `bind` to a source with one field |
| `table` | `columns: [labels]`, `rows: [[cells]]`, or `bind` to a source with one field per column; a `key` to update rows |
| `progress` | `value` from 0 to 1, optional `label`; a `key` to update it |
| `actions` | `buttons: [{ id, label, primary? }]` |
| `list` | `items: [{ id, label, indent?, data? }]`: a navigation list whose entries can be clicked |
| `html` | `html` (static markup or SVG), optional `height` (40 to 600; with a `script`, the least height: the frame grows to its content), optional `script` (see `widget-scripts`) |

Any element or list item may carry `class` with shared CSS classes; `widget.classes {}` lists them with their purposes (for example `h-card`, `h-stat`, `h-badge h-ok`, `h-compact`).

```
widget.create {
  "title": "Release checklist",
  "panelId": "panel.widget.release",
  "spec": { "elements": [
    { "kind": "text", "key": "note", "text": "Three steps left." },
    { "kind": "checklist", "key": "steps", "items": [
      { "id": "tests", "label": "Tests pass" },
      { "id": "notes", "label": "Release notes written" },
      { "id": "tag", "label": "Tag pushed" } ] },
    { "kind": "progress", "key": "done", "value": 0 },
    { "kind": "actions", "buttons": [ { "id": "ship", "label": "Ship it", "primary": true } ] }
  ] }
}
```

Creating is safe to retry: give your own `panelId` and a second call with the same title and spec returns the existing widget with `created: false`. If a call fails, `widget.list` shows what exists.

## Place another view

Choose **Add view** in a widget’s panel controls, *New ▸ Widget ▸* in the page menu (at the place right-clicked; it lists every widget the book has, closed ones too), or call `widget.mount { panelId | widgetId, newPanelId?, place?, pinned? }`. The command places another view on the page showing, in free room or at `place { x, y, width }`, where what is in its way makes way, or pins it to the view. `widget.list { book: true }` lists every widget of the book, once each, from any chapter, and those whose views were all closed (`placed: false`): a widget stays in the book when its last view is closed, and `widget.mount { widgetId }` places it again. Each view has a different `panelId` and the same `widgetId`. Use the panel ID to move, highlight, or close that particular view. Changing a value or replacing the widget definition affects all its views.

Closing one view keeps the widget and its live values while another view exists. Closing the last view keeps the widget in the book, with no view: `widget.mount { widgetId }` places it again. A book copy retains the original links between views in the copied book. Related views imported together share a resource in the destination book.

## Bind to a source

A table or checklist can fill itself live from a registered source instead of listing rows:

```
{ "kind": "table", "columns": ["File", "Change"],
  "bind": { "sourceId": "workspace.git", "entryKinds": ["changedFile"],
            "fields": ["path", "change"], "order": [{ "field": "path" }], "limit": 50 } }
```

Field names are checked against the source's catalog (`sources.list`).

## Update, read, close

- `widget.set { panelId, values?, progress?, rows?, text?, status?, data? }`: each of `values`, `progress`, `rows` and `text` is an object keyed by element key. `status` is one line under the widget. `data` is an object in any shape, kept as it is (a script's own memory, at most 16 KB as JSON); it is given whole and replaces what was kept.
  ```
  widget.set { "panelId": "panel.widget.release", "progress": { "done": 0.66 },
               "text": { "note": "One step left." }, "status": "Updated just now" }
  ```
- `widget.replace { panelId, title?, spec?, state? }`: change the structure.
- `widget.read { panelId }`: spec, placement, live values and the most recent responses.
- `widget.list {}`: widget IDs, titles and status. Use `widget.read` for full details.
- `widget.close { panelId }`.

A widget on a page of another chapter cannot be changed from here; the refusal names the widget and its chapter. Open that chapter first.

## Hearing what the user did

A button press is a *response*: the button's id as the action, with the widget's current values.

- `widget.await { panelId?, since?, timeoutMs? }` waits for the next response (20 seconds by default) and returns it, or `timedOut`. Pass `since` (the `createdAt` from `widget.create`, or the `at` of the last response) so a press that already happened is returned at once.
- The voice assistant is also told without asking, by a note beginning `ADAM_WIDGET`.
- Everyone else can see it as a `widget.responded` change (`sources`).

## Behaviour without a script

A widget can act by itself when the user clicks or changes something. `spec.methods` names lists of steps, and an element, list item or button binds an event to a method with `on: { click: "name" }` (or `change`, for fields), or directly to one step.

A step is one of:

```
{ "call": "canvas.goto", "args": { "blockId": "$item.data.blockId" } }
{ "set": { "values": { "page": "$item.id" }, "status": "Opened {{item.label}}" } }
{ "report": "opened" }
```

A string that is exactly `$path` becomes that value; `{{path}}` inside a string is filled in. Paths start at `item`, `event`, `state`, `result` (the previous step's) or `widget`. A widget's steps run with the tools of whoever made the widget, never with the user's own controls.

`widget.actions {}` describes the events, the step syntax, the tools available to a widget and the widget types that exist. `widget.define { type, methods }` saves a named set of methods that any widget takes by giving `type` in its spec.

## Templates: one kind of widget, made many times

A type with elements is a template. Save the elements (their scripts too), methods, libraries and permissions once, and make each widget of it with its input only:

```
widget.define { "type": "quiz",
  "elements": [{ "kind": "html", "html": "<div id=\"q\"></div>",
                 "script": "root.querySelector('#q').textContent = adam.input.question; adam.resize();" }] }
widget.create { "title": "Quiz: chapter 2", "spec": { "type": "quiz", "input": { "question": "Why does it float?" } } }
```

- `input` is an object of at most 64 KB as JSON. A script reads it as `adam.input`, a step as `$input.x` or `{{input.x}}`.
- A spec that lists `elements` of its own keeps them; it takes only the type's methods.
- The widget keeps its own copy of the template: defining the type again changes widgets made afterwards. `widget.replace { panelId, spec: { type, input } }` gives one a new input, and the newest template.
- `widget.actions {}` lists the templates that exist (`template: true`).

