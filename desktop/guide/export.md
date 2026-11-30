# Export
A page, a chapter or the whole book can be saved as Markdown, standalone HTML or PDF.

`document.export { format, what?, pageId?, page?, chapterId?, chapter? }`

- `format`: `markdown`, `html` or `pdf`.
- `what`: `page`, `chapter` (the default) or `book`.
- A page is named by `pageId`, or by `page` (its number) in the chapter showing or in `chapter`. A chapter is named by `chapterId` or `chapter` (its number); the one showing by default.

The user chooses where the file is saved in a save dialog. The result is the path, or `cancelled` when they closed the dialog, so tell the user a dialog is waiting for them.

```
document.export { "format": "pdf", "what": "book" }
document.export { "format": "markdown", "what": "page", "page": 2 }
```

The HTML export is one file: maths as MathML, code and images inline. Coloured text uses darker print colours on white. Widgets and live panels are not part of an export; it is the document's text.

In the window: right-click the page, *Export…*; the book menu and the chapter list have the same for the book and a chapter.

An export is an ordinary file outside the book. A protected book's password does not cover it.
