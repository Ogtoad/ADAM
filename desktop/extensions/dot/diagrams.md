# Diagrams
A diagram (an automaton, a flowchart, a tree, any graph of nodes and edges) is written in DOT and drawn by Graphviz as a block on the page, with `diagram.write`.

This topic and the tool are the `diagram` extension's: they are there while the book has it mounted (`extension.list`; see `extensions`).

## Write

`diagram.write { dot, engine?, alt?, page? | pageId?, x?, y?, width?, align?, replace? }`

- `dot` is the graph in DOT, Graphviz's language. Graphviz lays it out: give no coordinates.
- With no place it goes in free room on the page showing (or on `page` / `pageId`), and on to the next page when there is none. With `x` and `y` its top-left corner is put there, and what it would lie over makes way, as for `canvas.write` (see `writing`).
- **It is fitted.** It is drawn at its own size (its text about as large as the book's), or as wide as `width`. When that is taller than the room under its top, or than a page, it is made smaller, keeping its shape. `scale` in the result says how large it is drawn (1: its own size). When it is under 0.6 the result has `small`, with what to do: give it more room, lay it out the other way (`rankdir`), or split it.
- `engine` chooses the layout: `dot` (layers, for flowcharts, automata and trees; the default), `neato`, `fdp` and `sfdp` (springs, for undirected graphs), `circo` (a circle), `twopi` (rings), `osage` and `patchwork` (clusters as boxes).
- `alt` says what it shows, in words; it is what a search and an export to plain text have of it.
- DOT that Graphviz cannot read is refused with what Graphviz said. Nothing is written.
- A block is at least 0.04 of the page wide, so a diagram of a very tall and narrow shape (thirty nodes one under another) cannot be made small enough to fit a page: it is refused, and `rankdir=LR` or two diagrams are the way out.

It returns the block's id, its page and place, which blocks made way, and `scale`.

```
diagram.write { "dot": "digraph { rankdir=LR; node [shape=circle]; start [shape=point]; q2 [shape=doublecircle]; start -> q0; q0 -> q1 [label=\"a\"]; q1 -> q2 [label=\"b\"]; q2 -> q0 [label=\"a\"]; q1 -> q1 [label=\"a\"] }",
                "alt": "An automaton for strings ending in ab" }
```

## DOT in short

| Write | For |
|---|---|
| `digraph { a -> b }` | a directed graph: arrows |
| `graph { a -- b }` | an undirected one: lines |
| `rankdir=LR` | laid out left to right (`TB`, the default: top to bottom) |
| `a [label="Read the file", shape=box]` | a node's text and shape: `box`, `ellipse`, `circle`, `doublecircle`, `diamond`, `point`, `plaintext`, `cylinder`, `note` |
| `a -> b [label="yes", style=dashed]` | an edge's label and line |
| `node [shape=box]; edge [arrowhead=vee]` | the same for every node or edge after it |
| `subgraph cluster_x { label="Parser"; a; b }` | a group in a frame (its name begins with `cluster`) |
| `{ rank=same; a; b }` | nodes on one line |
| `"a name with spaces"` | names with spaces or punctuation, in double quotes |

- **An automaton:** `rankdir=LR`, states as `circle`, accepting states as `doublecircle`, the start marked by an edge from a `point` node.
- **A flowchart:** steps as `box`, decisions as `diamond` with labelled edges (`yes`, `no`), start and end as `ellipse`.
- Leave colours out: a diagram is drawn in dark lines on no background and shown in the theme's ink (light on a dark page), so a colour you set comes out as its opposite on a dark theme. A fill is for the few nodes that must stand out.
- Short labels keep it legible: a few words to a node. Many nodes in one row make it wide and so small; `rankdir`, or two diagrams, keep its text readable.

## Change it

A diagram is a picture that keeps its DOT. Reading the page (`page.read`, `read`) gives the block with `drawn: { by: "dot", source }`: `source` is the DOT as written.

- **Draw it anew:** `diagram.write { dot, replace: its blockId }` with the whole DOT, changed. It keeps its id, its place and its width; it is made narrower when its new shape would be too tall for the room under it.
- **Move, size, turn, erase:** as any block, with `canvas.place { blockId, x?, y?, width?, rotate? }`, `canvas.move`, `canvas.align` and `canvas.erase { nodeIds }`.
- `canvas.revise` and `canvas.write { replace }` are for text and plain pictures: a diagram is changed with `diagram.write { replace }`.

## What the user does

The user moves, sizes and deletes a diagram as any picture: a drag moves it, a drag on its corner or the wheel with the layout key sizes it, and its menu has *Delete*. The DOT is changed by asking an agent.
