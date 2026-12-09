// The two footer controls before the page numbers, read left to right as book · chapter · 1 2 3:
//
//   #book     the book's title: opens the book's own menu (books.mjs openBookMenu)
//   #chapter  the chapter showing: opens the list of chapters with their page counts; a click on
//             one turns to it, "New chapter" names a new one in place (Enter makes it and turns to
//             its page 1). A double click on either control renames it in place.
//
// A right click on a chapter (in the list, or on the selector for the chapter showing) opens that
// chapter's own menu: rename, export it, move this page there, move it up or down, delete it.
// Chapters in the list and pages in the strip are also moved by Ctrl-dragging (moves.mjs).
import { button, call, form, get, notice } from '../ui/ui.mjs';
import { explain, openBookMenu } from './books.mjs';
import { exportDocument } from '../canvas/export/export.mjs';
import { nameInPlace } from '../ui/naming.mjs';
import { layoutKeyName } from '../ui/keys.mjs';

const pagesOf = count => count + (count === 1 ? ' page' : ' pages');
let hooks;

// Open a menu above a footer control, so it never covers the strip it was opened from.
function menuAbove(anchor, sections) {
  const box = anchor.getBoundingClientRect();
  hooks.showMenu(box.left, box.top, sections);
  const menu = get('context');
  menu.style.top = Math.max(8, Math.round(box.top - menu.offsetHeight - 6)) + 'px';
  menu.dataset.anchor = anchor.id;
}

function control(id, label) {
  let node = get(id);
  if (!node) {
    node = button('', null);
    node.id = id;
    node.setAttribute('aria-haspopup', 'menu');
  }
  node.setAttribute('aria-label', label);
  return node;
}

// The two controls, before the first page number. app: { showMenu, closeMenu, setModal, model(),
// pageId(), revision() } from main.mjs.
export function renderFooter(model, app) {
  hooks = app;
  const nav = get('pages');
  const chapter = model.chapters?.find(item => item.current);
  const bookTitle = model.locked ? model.locked.title : model.book?.title ?? 'Book';
  const state = model.locked?.error ? 'Unavailable book' : model.locked ? 'Locked book' : 'Book';
  const book = control('book', state + ' ' + bookTitle + ', open the book menu');
  book.textContent = bookTitle;
  book.title = model.locked ? state + ' “' + bookTitle + '”' : bookTitle + ' · the book: rename, password, export, other books (double-click to rename)';
  book.dataset.locked = String(Boolean(model.locked));
  book.onclick = event => { if (event.detail < 2) toggle(book, () => openBookMenu(book, app.model(), { ...menuHooks(), pageId: app.pageId() })); };
  book.ondblclick = () => { if (!app.model().locked) { app.closeMenu(); renameBook(book); } };
  const selector = control('chapter', 'Chapter ' + (chapter?.title ?? '') + ', open the list of chapters');
  selector.textContent = chapter?.title ?? 'Chapter';
  selector.title = (chapter?.title ?? '') + ' · chapters (double-click to rename, right-click for its menu)';
  selector.hidden = Boolean(model.locked);
  selector.onclick = event => { if (event.detail < 2) toggle(selector, () => openChapterList()); };
  selector.ondblclick = () => { app.closeMenu(); renameChapter(selector, chapter); };
  selector.oncontextmenu = event => { event.preventDefault(); openChapterMenu(app.model().chapters.find(item => item.current), event, { inPlace: selector }); };
  if (nav.firstElementChild !== book) nav.prepend(book);
  // In order, unless one of them is being named (its field sits right after it).
  if (book.nextElementSibling !== selector && !book.dataset.naming && !selector.dataset.naming) book.after(selector);
}

// A second click on the control that opened the menu closes it. The press closes any menu first
// (main.mjs), so whether this control's menu was open is noted before that, at the window.
let openedBy = null;
window.addEventListener('pointerdown', event => {
  const menu = get('context');
  openedBy = !menu.hidden && menu.dataset.anchor && event.target.closest?.('#' + menu.dataset.anchor) ? menu.dataset.anchor : null;
}, true);
function toggle(anchor, open) {
  if (openedBy === anchor.id) { openedBy = null; return; }
  Promise.resolve(open()).catch(notice);
}
const menuHooks = () => ({ showMenu: (x, y, sections) => menuAbove(get('book'), sections), closeMenu: hooks.closeMenu, setModal: hooks.setModal });

// The chapters of the book, the one showing marked, and New chapter at the end.
export function openChapterList({ naming } = {}) {
  const model = hooks.model();
  if (model.locked) return;
  const selector = get('chapter');
  menuAbove(selector, [
    [{ title: 'Chapters' }, ...model.chapters.map(chapter => ({
      // The chapter showing is counted here: its pages may have grown since the view was read.
      key: 'chapter:' + chapter.id, label: chapter.title, hint: pagesOf(chapter.current ? model.pages.length : chapter.pages), current: chapter.current,
      tip: 'Turn to ' + chapter.title + ' · right-click for its menu · ' + layoutKeyName() + '-drag to reorder',
      run: () => chapter.current ? undefined : call('chapter.open', { chapterId: chapter.id }),
      menu: event => openChapterMenu(chapter, event),
    }))],
    [{ key: 'chapter:new', label: 'New chapter', stay: true, run: node => newChapter(node) }],
  ]);
  if (naming) {
    const node = get('context').querySelector('[data-entry="' + CSS.escape('chapter:' + naming) + '"]');
    const chapter = model.chapters.find(item => item.id === naming);
    if (node && chapter) renameChapter(node, chapter);
  }
}

function newChapter(node) {
  const count = hooks.model().chapters.length;
  nameInPlace(node, {
    label: 'Name of the new chapter', placeholder: 'Chapter ' + (count + 1),
    // Made, and turned to: the footer then shows its page 1.
    submit: async title => { await call('chapter.create', { title }); hooks.closeMenu(); },
  });
}

export function renameCurrentChapter() {
  const model = hooks.model();
  if (!model.locked) renameChapter(get('chapter'), model.chapters.find(chapter => chapter.current));
}

function renameChapter(node, chapter) {
  if (!chapter) return;
  nameInPlace(node, {
    value: chapter.title, label: 'New name of the chapter ' + chapter.title,
    submit: title => call('chapter.rename', { chapterId: chapter.id, title }),
  });
}

function renameBook(node) {
  const model = hooks.model();
  nameInPlace(node, { value: model.book?.title ?? '', label: 'New name of the book', submit: title => call('book.rename', { title }) });
}

// One chapter's own menu. inPlace: the control to rename it in (the selector); otherwise its
// entry in the chapter list, opened again for that.
function openChapterMenu(chapter, event, { inPlace } = {}) {
  if (!chapter) return;
  const model = hooks.model();
  const index = model.chapters.findIndex(item => item.id === chapter.id);
  const position = to => call('chapter.move', { chapterId: chapter.id, position: to, ...baseRevision() });
  const moves = [
    ...(index > 0 ? [{ label: 'Move up', run: () => position(index) }] : []),
    ...(index < model.chapters.length - 1 ? [{ label: 'Move down', run: () => position(index + 2) }] : []),
  ];
  // The chapter showing is counted here: its pages may have grown since the view was read.
  const pages = chapter.current ? model.pages.length : chapter.pages;
  const sections = [
    [{ title: chapter.title }, { note: pagesOf(pages) }],
    [
      { id: 'chapter.rename', label: 'Rename', run: () => inPlace ? renameChapter(inPlace, chapter) : openChapterList({ naming: chapter.id }) },
      { label: 'Export this chapter…', run: () => exportDocument({ what: 'chapter', chapterId: chapter.id, pageId: hooks.pageId(), setModal: hooks.setModal }) },
      ...(chapter.current ? [] : [{ label: 'Move this page here', run: () => call('page.move', { pageId: hooks.pageId(), chapterId: chapter.id }).then(result => notice('Moved the page to “' + chapter.title + '”, page ' + result.number)) }]),
      ...moves,
    ],
    model.chapters.length > 1 ? [{ label: 'Delete chapter…', run: () => deleteChapter({ ...chapter, pages }) }] : [{ note: 'The only chapter cannot be deleted' }],
  ];
  if (inPlace) menuAbove(inPlace, sections);
  else hooks.showMenu(event.clientX, event.clientY, sections);
}

// The revision the view was read at, when nothing of this window is waiting to be saved: a book
// changed since then is refused rather than changed blind.
export const baseRevision = () => { const value = hooks.revision(); return Number.isSafeInteger(value) ? { baseRevision: value } : {}; };

// Confirm, naming the chapter and what goes with it.
function deleteChapter(chapter) {
  const panels = hooks.panelsIn?.(chapter.id);
  form('Delete the chapter “' + chapter.title + '”?', [], async () => {
    const result = await call('chapter.delete', { chapterId: chapter.id, ...baseRevision() });
    notice('Deleted the chapter “' + result.title + '”: ' + pagesOf(result.pages) + (result.widgets.length ? ', ' + result.widgets.length + (result.widgets.length === 1 ? ' widget' : ' widgets') : ''), 9000);
  }, hooks.setModal, 'Delete');
  explain('Its ' + pagesOf(chapter.pages) + (panels ? ' and the ' + panels + (panels === 1 ? ' widget' : ' widgets') + ' on them' : ' and the widgets on them') +
    ' are deleted; terminals and shell processes shown there are stopped. This cannot be undone.');
}
