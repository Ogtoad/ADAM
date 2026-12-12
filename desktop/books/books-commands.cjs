// Tools for books and chapters, next to the page tools: list, create, rename and open chapters,
// move a page within or to another chapter, list the books and rename this one. The page tools
// (page.list, page.new, canvas.move…) work in the chapter showing; canvas.search covers the whole book.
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
// deleting a chapter deletes all of its text and every widget in it at once
// and stops the processes shown there (endProcesses), which may be the user's own terminals.
function registerBookCommands({ add, canvas, books = null, endProcesses = async () => [] }) {
  const str = { type: 'string' }, int = { type: 'integer' }, bool = { type: 'boolean' };
  const chapterOf = (a, what) => {
    const chapterId = a.chapterId ?? canvas.chapters()[(a.number ?? 0) - 1]?.chapterId ?? (a.number === undefined ? canvas.read().chapterId : undefined);
    if (!chapterId) throw Error('Unknown chapter ' + a.number + '. Use chapter.list.');
    return chapterId;
  };
  add('chapter.list', {}, [], () => {
    const doc = canvas.read();
    return { book: doc.book.title, bookId: doc.bookId, chapters: canvas.chapters() };
  }, 'List the chapters of the book that is open: number, id, title, how many pages each has, and which one is showing. A chapter holds pages in order; page numbers (page.list, page.show, the footer) are places in the chapter showing.');
  add('chapter.create', { title: { type: 'string', maxLength: 200 }, open: bool, position: int }, [], (a) => canvas.createChapter(a),
    'Add a chapter to the book, with no page yet (its first page is made when something is put on it). title defaults to "Chapter N"; position (1-based) defaults to the end; open (default true) turns to it.');
  add('chapter.rename', { chapterId: str, number: int, title: { type: 'string', maxLength: 200 } }, ['title'], (a) =>
    canvas.renameChapter({ chapterId: chapterOf(a), title: a.title }), 'Rename a chapter, given by chapterId or number; with neither, the chapter showing.');
  add('chapter.move', { chapterId: str, number: int, position: int, baseRevision: int }, ['position'], (a) =>
    canvas.moveChapter({ chapterId: chapterOf(a), position: a.position, baseRevision: a.baseRevision }),
  'Put a chapter at another place in the book: chapterId or number (with neither, the chapter showing) moves to position, its new number (1 is first); the others keep their order. Give baseRevision (from canvas.read) to have it refused if the book changed since you read it.');
  add('chapter.open', { chapterId: str, number: int }, [], (a) => {
    if (a.chapterId === undefined && a.number === undefined) throw Error('chapter.open: give a chapterId or a chapter number');
    return canvas.openChapter(a);
  }, 'Turn to a chapter of the open book, by chapterId or number. Its pages then fill the footer and the page tools work in it.');
  // A page, with everything on it, to another place: in its own chapter or another.
  add('page.move', { page: int, pageId: str, chapter: int, chapterId: str, position: int, show: bool, baseRevision: int }, [], (a) => {
    const doc = canvas.read();
    let pageId = a.pageId;
    if (pageId === undefined) {
      const number = a.page ?? doc.pages.findIndex((page) => page.id === doc.pageId) + 1;
      pageId = doc.pages[number - 1]?.id;
      if (!pageId) throw Error('page.move: unknown page ' + (a.page ?? '(the page showing has nothing on it)') + '. The chapter showing has ' + doc.pages.length + (doc.pages.length === 1 ? ' page' : ' pages') + '; use page.list.');
    } else if (!canvas.locate(pageId)) throw Error('page.move: unknown page ' + pageId + '. page.list gives page ids.');
    const chapters = canvas.chapters();
    const chapterId = a.chapterId ?? (a.chapter !== undefined ? chapters[a.chapter - 1]?.chapterId : undefined);
    if ((a.chapterId !== undefined || a.chapter !== undefined) && !chapters.some((chapter) => chapter.chapterId === chapterId)) throw Error('page.move: unknown chapter ' + (a.chapterId ?? a.chapter) + '. Use chapter.list.');
    if (a.position !== undefined && !(Number.isSafeInteger(a.position) && a.position >= 1)) throw Error('page.move: position is the page\'s new number in its chapter, 1 or more');
    if (chapterId === undefined && a.position === undefined) throw Error('page.move: give position (its new number in the chapter), or chapter or chapterId (another chapter; it goes last unless position is given)');
    const moved = canvas.movePage({ pageId, ...(chapterId !== undefined ? { chapterId } : {}), position: a.position, show: a.show === true, ...(a.baseRevision !== undefined ? { baseRevision: a.baseRevision } : {}) });
    return { pageId: moved.pageId, chapter: moved.chapter, number: moved.number, revision: moved.revision };
  }, 'Move a page with everything on it: the page (page: its number in the chapter showing; pageId: any page; without either, the page showing) goes to position (its new number) in its own chapter, or to another chapter (chapter: its number, or chapterId), last unless position is given. Page ids stay; numbers follow the order. show true turns to it. Give baseRevision (from canvas.read) to have it refused if the book changed since you read it. canvas.move moves single blocks.');
  // The user's chapter.delete (books-host.cjs).
  const deleteChapter = async (a = {}) => {
    if (a.chapterId === undefined && a.number === undefined) throw Error('chapter.delete: give the chapterId or the number of the chapter to delete');
    const result = canvas.deleteChapter({ chapterId: chapterOf(a), baseRevision: a.baseRevision });
    const stopped = await endProcesses(result.panels, 'Its chapter "' + result.title + '" was deleted.');
    return { chapterId: result.chapterId, title: result.title, blocks: result.blocks, widgets: result.panels.map((panel) => panel.id), stopped, showing: result.showing, revision: result.revision };
  };
  if (!books) return { deleteChapter };
  add('book.list', {}, [], () => books.agentCall('book.list'),
    'List the books of this project folder: id, title, whether one is protected by a password, and which is open. Only the user opens, creates, locks or imports books, from the book menu in the footer.');
  add('book.rename', { title: { type: 'string', maxLength: 200 } }, ['title'], (args) => books.agentCall('book.rename', args),
    'Rename the book that is open.');
  return { deleteChapter };
}

module.exports = { registerBookCommands };
