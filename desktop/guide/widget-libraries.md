# Widget libraries
Scripted widgets can use external libraries (charts, diagrams) that the user has approved once and that Adam then serves from the book.

## Use an installed library

`library.list {}` returns the libraries widgets can load, each as `name@version` with its files (format `script`, `module` or `style`, where it came from, its sha384 integrity and size), and the requests still waiting for approval.

Name the libraries a widget needs in its spec, exactly as listed:

```
widget.create { "title": "Build times",
  "spec": { "libraries": ["uplot@1.6.31"],
            "elements": [ { "kind": "html", "height": 260, "html": "<div id=\"chart\"></div>",
                            "script": "const uPlot = libraries['uplot']; …" } ] } }
```

They are loaded from the book before the script runs, with no network:

- a classic (UMD) script defines its global as usual;
- an ES module is imported;
- a stylesheet applies to the frame;
- the script also receives them as its third argument: `libraries[name]` is the module namespace (so `.default` for a default export) or the global the script defined.

Every file is checked against its recorded hash each time it is served.

## Ask for a new one

`library.request { name, version, sources, integrity?, formats?, reason? }`

- `version` is exact and pinned; ranges are refused.
- `sources` is one or more `https` (or `http`) URLs or absolute file paths of single-file builds, for example the UMD or ESM bundle and its CSS.
- `integrity` may give the expected sha384 per source; `formats` (`script`, `module`, `style`) per source when a file name does not tell.
- `reason` is shown to the user.

```
library.request { "name": "d3", "version": "7.9.0",
  "sources": ["https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js"],
  "reason": "To draw the dependency graph you asked for" }
```

It answers `state: "awaiting-approval"` and nothing is fetched until the user approves it in Settings › Libraries. Tell the user it is waiting there. Once approved it answers `state: "installed"`; then create the widget.

## What is the user's

Approving, declining, installing directly and removing a library are the user's alone (Settings › Libraries). Removing a library makes widgets that declare it stop rendering until it is added again.

## Choosing a build

Pick a single self-contained file. A library works here only if it needs nothing more at run time: no fetching of fonts, workers or lazy chunks, and no `eval`.
