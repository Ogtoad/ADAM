// Tools for books and chapters, next to the page tools: list, create, rename and open chapters,
// move a page to another chapter, list the books and rename this one. The page tools (page.list,
// page.new, canvas.move…) work in the chapter showing; canvas.search covers the whole book.
//
// A book is the whole workspace, and an agent works inside the one that is open. No agent tool
// opens, creates, locks or unlocks a book, sets or removes its password, opens a book file, saves
// a copy, imports, or reads another book: each of those closes this workspace (and with it the
// voice call, helper runs and processes) or reaches into another book, so they are the user's own,
// from the footer book menu and the page menu (books-host.cjs, call). The two book tools here go
// to the app's agentCall, which answers at once and changes nothing but this book's title.
//
// Deleting a chapter is the user's own too (the chapter's right-click menu in the footer): it is not
// a command at all, so no grant reaches it; the app's books host calls deleteChapter (returned
// here) for the user's window only, as chapter.delete. Agents can erase text and close panels, but
// no agent tool deletes a page, and deleting a chapter deletes every page and widget in it at once
// and stops the processes shown there (endProcesses), which may be the user's own terminals.
const { windowPages } = require('../canvas/layout/window-pages.cjs');
function registerBookCommands({ add, canvas, books = null, endProcesses = async () => [], geometry = () => null }) {
  const str = { type: 'string' }, int = { type: 'integer' }, bool = { type: 'boolean' };
  const chapterOf = (a, what) => {
    const chapterId = a.chapterId ?? canvas.chapters()[(a.number ?? 0) - 1]?.chapterId ?? (a.number === undefined ? canvas.read().chapterId : undefined);
    if (!chapterId) throw Error('Unknown chapter ' + a.number + '. Use chapter.list.');
    return chapterId;
  };
  add('chapter.list', {}, [], () => {
    const doc = canvas.read();
    return { book: doc.book.title, bookId: doc.bookId, chapters: canvas.chapters() };
  }, 'List the chapters of the book that is open: number, id, title, how many pages each holds, and which one is showing. Page numbers (page.list, page.show, the footer) count within the chapter showing.');
  add('chapter.create', { title: { type: 'string', maxLength: 200 }, open: bool, position: int }, [], (a) => canvas.createChapter(a),
    'Add a chapter to the book, with one empty page. title defaults to "Chapter N"; position (1-based) defaults to the end; open (default true) turns to it.');
  add('chapter.rename', { chapterId: str, number: int, title: { type: 'string', maxLength: 200 } }, ['title'], (a) =>
    canvas.renameChapter({ chapterId: chapterOf(a), title: a.title }), 'Rename a chapter, given by chapterId or number; with neither, the chapter showing.');
  add('chapter.move', { chapterId: str, number: int, position: int, baseRevision: int }, ['position'], (a) =>
    canvas.moveChapter({ chapterId: chapterOf(a), position: a.position, baseRevision: a.baseRevision }),
  'Put a chapter at another place in the book: chapterId or number (with neither, the chapter showing) moves to position, its new number (1 is first); the others keep their order. Give baseRevision (from canvas.read) to have it refused if the book changed since you read it.');
  add('chapter.open', { chapterId: str, number: int }, [], (a) => {
    if (a.chapterId === undefined && a.number === undefined) throw Error('chapter.open: give a chapterId or a chapter number');
    return canvas.openChapter(a);
  }, 'Turn to a chapter of the open book, by chapterId or number. Its pages then fill the footer and the page tools work in it.');
  add('page.move', { pageId: str, page: int, chapterId: str, chapter: int, position: int, show: bool, baseRevision: int }, [], (a) => {
    const doc = canvas.read();
    // A stored page moves: the text between two page breaks. By number, the one the window's
    // page of that number is part of.
    const pages = windowPages(doc, geometry()?.sheets);
    const pageId = a.pageId ?? (a.page !== undefined ? pages[a.page - 1]?.pageId : doc.pageId);
    if (!pageId) throw Error('Unknown page ' + a.page + '. The chapter showing has ' + pages.length + ' pages; use page.list.');
    // With no chapter given the page stays in its own chapter and moves to position there.
    const own = a.chapterId === undefined && a.chapter === undefined;
    if (own && a.position === undefined) throw Error('page.move: give the destination as chapterId or chapter (its number), or a position to reorder the page within its chapter. Use chapter.list.');
    const chapterId = own ? canvas.locate(pageId)?.chapterId : a.chapterId ?? canvas.chapters()[(a.chapter ?? 0) - 1]?.chapterId;
    if (!chapterId) throw Error(own ? 'Unknown page ' + pageId + '. Use page.list.' : 'page.move: unknown chapter ' + (a.chapterId ?? a.chapter) + '. Use chapter.list.');
    return canvas.movePage({ pageId, chapterId, position: a.position, show: a.show, baseRevision: a.baseRevision });
  }, 'Move a page, with the panels on it, to another place: to another chapter, or within its own to reorder the pages. The page is pageId, or page (its number in the chapter showing), or the page showing. The destination is chapterId or chapter (number), or neither to stay in the page\'s own chapter; position (1-based) places it, the end of another chapter by default. show true turns to it. A chapter left with no page gets an empty one. Give baseRevision (from canvas.read) to have it refused if the book changed since you read it.');
  // The user's chapter.delete (books-host.cjs).
  const deleteChapter = async (a = {}) => {
    if (a.chapterId === undefined && a.number === undefined) throw Error('chapter.delete: give the chapterId or the number of the chapter to delete');
    const result = canvas.deleteChapter({ chapterId: chapterOf(a), baseRevision: a.baseRevision });
    const stopped = await endProcesses(result.panels, 'Its chapter "' + result.title + '" was deleted.');
    return { chapterId: result.chapterId, title: result.title, pages: result.pages, widgets: result.panels.map((panel) => panel.id), stopped, showing: result.showing, revision: result.revision };
  };
  if (!books) return { deleteChapter };
  add('book.list', {}, [], () => books.agentCall('book.list'),
    'List the books of this project folder: id, title, whether one is protected by a password, and which is open. Only the user opens, creates, locks or imports books, from the book menu in the footer.');
  add('book.rename', { title: { type: 'string', maxLength: 200 } }, ['title'], (args) => books.agentCall('book.rename', args),
    'Rename the book that is open.');
  return { deleteChapter };
}

module.exports = { registerBookCommands };
