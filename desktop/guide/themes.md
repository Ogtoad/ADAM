# Appearance and themes
The look of the book is a setting of the book: columns, type, spacing, density and a theme, changed live.

## Read and change the settings

`workspace.config {}` returns the current settings and, in `themes`, the theme names that can be chosen, and in `palettes` the palettes of the theme in effect.

`workspace.configure { … }` changes them live. Give only what should change:

| Setting | Values |
|---|---|
| `columns` | 1 to 6 |
| `font`, `headingFont` | `serif`, `sans` or `mono` |
| `fontSize` | 11 to 28, in pixels |
| `lineHeight` | 1.1 to 2.2 |
| `paragraphSpacing` | 0 to 2.5, in em |
| `headingScale` | 0.7 to 1.6 (1 is normal) |
| `justify`, `hyphenate` | true or false |
| `pageWidth` | 40 to 100, percent of the window |
| `pageMargin`, `columnGap` | 0 to 4, multiples of the normal spacing |
| `columnPadding` | 0 to 80, in pixels |
| `ctrlScrollAdjusts` | no longer used: what the wheel changes with the layout key held is decided by the region the pointer is on (see `keys-and-gestures`) |
| `spellcheck` | `true` or `false`: underline misspelled words while the user writes |
| `spellLanguages` | up to 5 language codes from `workspace.config`'s `spellLanguagesAvailable` (such as `["en-GB", "sv"]`), checked together; `[]` is the system language. Kept with the book. A language's dictionary is fetched from Google's dictionary server the first time it is used. |
| `theme` | a name from `workspace.config`'s `themes` |
| `palette` | one of the theme's palettes (`workspace.config`'s `palettes`, or each theme's in `theme.list`), or `""` for its default colouring; a theme chosen without a palette starts in `""` |
| `density` | `regular` or `compact` |
| `reset` | true restores the defaults first |

```
workspace.configure { "columns": 2, "fontSize": 17, "theme": "1930s" }
```

It returns the settings now in effect. The user has the same controls in Settings › Workspace.

## Themes

A theme restyles the whole application, the page and every widget, without changing any content. Built in:

- `1930s`: the default. A printed book of the 1930s, in the dark: centred titles in spaced capitals, the Caladea body face, translucent menus.
- `dark`: white text on black, hairlines instead of boxes.
- `plain`: black on white with one sans face; a light starting point.
- `spool`: a console listing: one light monospace, spaced, pale greys, no boxes, body text a tab in from the headings, over a dark, sun-bleached oil painting. Palettes: the default (umber and rose, brass accents) and `olive` (olive and khaki, steel-teal accents).

Some themes have **palettes**: other colourings of the same look, chosen with `palette`:

```
workspace.configure { "theme": "spool", "palette": "olive" }
```

The theme is kept in the book, so each book has its own look. Widgets follow a switch live.

## Offering a new theme

Where the theme tools are held (check `access.report`):

- `theme.list {}`: built-in themes and the book's own, each with its `palettes`, which one is in effect, and `pending`: themes offered and waiting for approval.
- `theme.read { name?, pending? }`: a theme's stylesheet; the one in effect when no name is given.
- `theme.save { name, css }`: offer a theme for this book.

A theme is one stylesheet that:

- sets values for the design tokens on `:root` (the names in `theme.read` of a built-in theme are the guide), with literal colours only in token values;
- styles role classes and their states (`h-*`, `is-*`, element types, `:hover`, `:focus-visible`, `[aria-*]`), written as `:root .h-button …`, never a surface's own class, an id or a `data-` attribute;
- embeds any font as a `data:` URL; nothing is loaded by address;
- may offer palettes: further blocks `:root.palette-<name> { … }` of token values for the same rules. The `:root` values are the default palette. A palette may also style role classes, written as `:root.palette-<name> .h-button …`.

`theme.save` checks the sheet against these rules and then **keeps it apart as pending**. It cannot be chosen yet. The user reads it and approves or declines it in Settings › Workspace. Only then does it appear in `themes` and can be chosen with `workspace.configure { theme }`.

Approval is the user's because a stylesheet, though it cannot run code or reach the network, restyles everything on screen, including the buttons that approve commands. Approving, declining and removing a theme are the user's alone.

Text must stay readable: body text, state colours and the faint grey should hold a contrast of at least 4.5:1 against the page and overlay surfaces.

## Text colour is not theme colour

Coloured text on the page (`[text]{color=name}`, see `writing`) is the writer's choice from a fixed palette, and each theme decides how those names look. Status colours in the interface (green, amber, red) mean state. Do not use one for the other.
