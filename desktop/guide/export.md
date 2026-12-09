# Export
Selected text, a page, a chapter or the whole book can be saved as Markdown, standalone HTML or PDF.

`document.export { format, what?, pageId?, page?, chapterId?, chapter?, selection? }`

- `format`: `markdown`, `html` or `pdf`.
- `what` accepts `selection`, `page`, `chapter` (the default) or `book`.
- A selection gives `start` and `end` as `{ blockId, offset }` within one chapter. Use logical block IDs and UTF-16 offsets. Optional `selection.bookId` and `selection.revision` guard against a change of book or revision. A selected passage includes formatting and any complete image, table or formula between its text endpoints.
- A page is named by `pageId`, or by `page` (its number) in the chapter showing or in `chapter`. A chapter is named by `chapterId` or `chapter` (its number); the one showing by default.

The user chooses where the file is saved in a save dialog. The result is the path, or `cancelled` when they closed the dialog, so tell the user a dialog is waiting for them.

```
document.export { "format": "pdf", "what": "book" }
document.export { "format": "markdown", "what": "page", "page": 2 }
```

The HTML export is one file: maths as MathML, code and images inline. Coloured text uses darker print colours on white. Widgets and live panels are not part of an export; it is the document's text.

To export highlighted text, right-click inside the highlight and choose **Export selection…**. To export a page, choose **Export…** from the page menu. The book menu and chapter list also offer export.

An export is an ordinary file outside the book. A protected book's password does not cover it.
