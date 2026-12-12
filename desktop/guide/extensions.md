# Extensions
An extension is a part of Adam that a book mounts or leaves out: while it is mounted it adds tools and guide topics, and it may draw a kind of block.

## What there is

`extension.list {}` gives each extension a book may leave out, with its `name`, what it is for, whether this book has it `mounted`, and the `tools` and `guide` topics it adds while it is.

| Extension | Adds |
|---|---|
| `diagram` | `diagram.write`: automata, flowcharts and other graphs written in DOT and drawn by Graphviz. Guide topic `diagrams`. |

A book that says nothing has every one of them mounted. (Other parts of Adam are mounts too, and always there: the guide, the export formats, Git. External MCP servers are another thing: see `mcp-and-sharing`.)

## Mount and unmount

- `extension.mount { name }`: its tools are there to call, and its topics to read with `guide.read`.
- `extension.unmount { name }`: its tools and its topics go. What it wrote stays on the pages as it is, and can still be moved, sized and erased; it can no longer be drawn anew.

Which extensions a book leaves out is kept in the book, so it goes with the file. Mounting and unmounting are the user's: each extension has a switch in Settings › Extensions (the owner's own client has the two tools as well). A call's sessions and helpers have `extension.list` only, and the tools of what is mounted.

## What an extension draws

A block drawn by an extension is a picture that keeps what it was drawn from. Reading the page gives it as an image block with `drawn: { by, source }`: `by` names the package that drew it (`dot` for a diagram) and `source` is what its tool was given. It is placed, moved, sized, exported and kept in the page's history as any picture is, and it is fitted: too tall for the room it has, it is made smaller, keeping its shape.

## Writing one

A package is a folder under `desktop/extensions/` whose module exports `extension = { id, activate(ctx, inputs) }`. Mounted under a name, it provides ports: `ctx.provide(name, { kind, type, value })`.

- **A tool** is a request port of type `adam.command/v1` whose value is `{ fields, required, description, run(args) }`: `fields` and `required` are its input schema, as every tool of Adam has one. It is called `<mount name>.<port name>`, and an agent has it only where the app grants it.
- **A guide topic** is a state port of type `adam.guide-topic/v1` whose value is `{ topic, file }`.
- **What it may do** comes as `inputs` from the host: a package that draws is given `draw(tool, { svg, source, alt }, place)`.

`dev_docs/extension-architecture.md` says the rest, and `desktop/extensions/dot/` is one to read.
