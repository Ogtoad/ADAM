# Widget scripts
An html element of a widget can carry a script that draws freely and talks to the workspace through the `adam` object.

## Where a script runs

Give an `html` element a `script` (JavaScript, at most 64 KB):

```
{ "kind": "html", "height": 220,
  "html": "<div id=\"out\" class=\"h-stat\"></div>",
  "script": "…" }
```

The script runs in a sandboxed frame of its own: it has the element's own DOM and nothing of the app's page. It has **no network and no storage**; it cannot fetch, open sockets, or load anything by address. What it can reach is `adam`.

Your code is the body of an async function called with three arguments, so `await` works from the first line:

```js
// (adam, root, libraries) are given
const sources = await adam.call('sources.list', {});
root.querySelector('#out').textContent = sources.length + ' sources';
adam.resize();
```

- `root` is the element holding your `html`. Draw into it.
- `libraries` holds the libraries the widget declared (see `widget-libraries`).

## The `adam` object

| Member | What it does |
|---|---|
| `adam.call(name, args)` | Calls a workspace tool and returns a promise of its result; it rejects with the tool's error. The call runs with the tools of the widget's author. |
| `adam.on(topic, listener)` | Follows something. Returns a function that stops following. |
| `adam.input` | What this widget was given when it was made of a template (`spec.input`, see `widgets`); `{}` without. |
| `adam.state` | This widget's live state as last received (values, status, text, rows, progress, data). Kept up to date once you follow `"state"`. |
| `adam.setState(patch)` | Shorthand for `adam.call('widget.set', patch)` on this widget. `data` is the script's own memory, in any shape: `adam.setState({ data: { level: 3 } })` keeps it with the widget, and it is read back as `adam.state.data`. |
| `adam.display(mode)` | `"full"` puts the widget over the whole window, `"page"` puts it back. Full is given only from a click or key handler (the promise rejects otherwise). The user leaves with Escape or the button shown. `adam.shown` says which it is. |
| `adam.copy(text)` | Puts text on the clipboard. Needs `permissions: ["clipboard"]` in the spec, and a click or key handler. |
| `adam.resize(height?)` | Fits the frame to the content, or to a given height in pixels. Call it after drawing. The frame is always as tall as its content (up to 4000 px), so nothing in it scrolls; the element's `height` is the least it gets, not a limit. The panel is as tall as the frame, and what is under it on the page makes way; at the foot of the page it stops and scrolls around the frame, with the theme's scrollbar. Size what you draw to `root.clientWidth` and follow changes with a `ResizeObserver`. Give nothing inside the widget a height limit with scrolling of its own (`max-height` with `overflow: auto`, a fixed-height list): that inner scrollbar stays however tall the panel is. Let the content be as tall as it is; the panel is what scrolls. |
| `adam.fail(error)` | Shows a problem in the app's status line. Uncaught errors and rejected promises do this by themselves. |
| `adam.panelId` | This widget's panel id. |

Topics for `adam.on`:

- `"state"`: this widget's live state, whenever it changes.
- `"source:<sourceId>"`: a registered source; the listener receives `{ entries, status }` whenever it changes.
- `"event:<type>"`: changes of that type from the record of changes.
- `"display"`: `{ mode }`, `"full"` or `"page"`, when the widget goes over the whole window or back. Draw again for the room there is.
- `"close"`: the frame is about to go, because its page was turned or the widget was closed or changed. Keep what matters now with `adam.setState({ data })`; nothing can be awaited. (A widget that was closed has nowhere to keep it.)

## Keeping its place

A frame starts over whenever its page comes back, so a script that holds something only in its own variables loses it at a page turn. Keep it in `data`:

```js
let level = 1;
adam.on('state', (state) => { if (state.data.level) level = state.data.level; draw(); });
adam.on('close', () => adam.setState({ data: { level } }));
```

```js
const stop = adam.on('source:workspace.processes', ({ entries }) => {
  const running = entries.filter((e) => e.runState === 'running').length;
  root.textContent = running + ' running';
  adam.resize();
});
```

## What a script may call

`adam.call` reaches the tools its author holds, no more: a widget the voice assistant made has the assistant's tools, one a helper made has that helper's, and one made by another caller has that caller's. None has the user's own controls (approving a command, changing permissions, secrets, books). `widget.actions {}` describes what is available.

## Drawing well

- Size to `root.clientWidth` and follow width changes with a `ResizeObserver`: the panel can be made wider or narrower, and it grows and shrinks with the window.
- Use the shared classes (`widget.classes {}`) and the design tokens as CSS variables, for example `var(--ink)`, `var(--quiet)`, `var(--space-4)`, `var(--mono)`. They follow the theme, and the frame is restyled live when the user switches themes. Do not hard-code colours.
- The frame is transparent over the page. Keep to text and hairlines; avoid heavy boxes.
- Canvas drawings do not follow the theme by themselves: read colours with `getComputedStyle(root).getPropertyValue('--ink')` and redraw on a state or resize change.

## Permissions

What a script may ask of the page beyond its tools is declared in the spec: `"permissions": ["clipboard"]` lets it call `adam.copy`. There are no others: no microphone, camera or location.

## Limits

- No network: load data through `adam.call` (a utility, a source, a command's output), never by URL.
- Libraries that fetch their own files at run time (fonts, workers, lazy chunks) or use `eval` do not work.
- A script that throws shows its error in the status line and stops; the rest of the widget keeps working.
