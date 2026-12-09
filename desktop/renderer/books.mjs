// The book in the footer: its control (chapters.mjs draws it, before the chapter selector) opens
// the book's own menu: what the book is (title, password, where its file is), then This book
// (rename, password, lock, export, save a copy, import, delete) and Library (switch to another
// book, new book, open a .librorum file). A locked book shows a quiet line asking for its password
// instead of pages. A book is the whole workspace: opening another one reloads this window on it.
import { button, call, commandList, element, form, get, notice } from './ui.mjs';
import { nameInPlace } from './naming.mjs';
import { attachScrollbar } from './scrollbar.mjs';

const FORMATS = [{ id: 'markdown', label: 'Markdown (.md)' }, { id: 'html', label: 'HTML (.html)' }, { id: 'pdf', label: 'PDF (.pdf)' }];
const WHAT = [{ id: 'page', label: 'This page' }, { id: 'chapter', label: 'This chapter' }, { id: 'book', label: 'The whole book' }];

// Export a page, a chapter or the book; the host asks where to save it.
export function exportDocument({ what = 'chapter', pageId, chapterId, setModal }) {
  form('Export', [
    { key: 'what', label: 'What', options: WHAT, value: what },
    { key: 'format', label: 'Format', options: FORMATS, value: 'markdown' },
  ], async ({ what: chosen, format }) => {
    const result = await call('document.export', { what: chosen, format, ...(chosen === 'page' && pageId ? { pageId } : {}), ...(chosen === 'chapter' && chapterId ? { chapterId } : {}) });
    notice(result.cancelled ? 'Export cancelled; nothing was written.' : 'Exported to ' + result.saved, 9000);
  }, setModal, 'Export…');
}

function passwordForm(title, fields, run, setModal, submit) {
  form(title, fields.map(([key, label]) => ({ key, label, type: 'password' })), run, setModal, submit);
}

function unlockBook(model, setModal) {
  passwordForm('Unlock “' + model.locked.title + '”', [['password', 'Password']],
    ({ password }) => call('book.unlock', { bookId: model.locked.bookId, password }), setModal, 'Unlock');
}

// A line under a confirmation's title, saying what the action does.
export function explain(text) {
  const title = get('dialog-form').querySelector('h2');
  if (title) title.after(element('p', 'quiet settings-note', text));
}

// The book menu, opened from the book control; showMenu opens it above that control.
export async function openBookMenu(anchor, model, { showMenu, closeMenu, setModal, pageId }) {
  const { books } = await call('book.list');
  // The host's list is fresher than the view: a password set a moment ago is already in it.
  const listed = books.find(item => item.current);
  const book = model.locked ? { ...listed, title: model.locked.title, protected: model.book.protected }
    : { ...listed, title: listed?.title ?? model.book?.title ?? 'Book', protected: listed?.protected ?? model.book?.protected };
  const others = books.filter(item => !item.current);
  const remove = others.some(item => !item.missing) ? [{ label: 'Delete this book…', run: () => deleteBook(book, books, setModal) }] : [];
  const sections = [[
    { title: book.title },
    { note: book.protected ? (model.locked ? 'Protected by a password · locked' : 'Protected by a password') : 'No password' },
    ...(book.file ? [{ note: book.file, mono: true, tip: book.file + (book.inLibrary ? ' (in the library folder)' : ' (opened from there)') }] : []),
  ]];
  if (model.locked?.error) {
    sections.push([{ note: model.locked.error }]);
  } else if (model.locked) {
    sections.push([{ title: 'This book' }, { label: 'Unlock…', run: () => unlockBook(model, setModal) }, copyEntry(), ...remove]);
  } else {
    // The password is the user's alone: no agent has these commands.
    const same = (a, b) => { if (a !== b) throw Error('The two passwords differ'); };
    sections.push([
      { title: 'This book' },
      { key: 'book:rename', label: 'Rename', stay: true, run: node => nameInPlace(node, { value: book.title, label: 'New name of the book', submit: title => call('book.rename', { title }) }) },
      ...(book.protected ? [
        { label: 'Lock now', run: () => call('book.lock') },
        { label: 'Change password…', run: () => passwordForm('Change the password of “' + book.title + '”', [['current', 'Current password'], ['password', 'New password'], ['again', 'New password again']],
          ({ current, password, again }) => { same(password, again); return call('book.setPassword', { current, password }); }, setModal, 'Change') },
        { label: 'Remove password…', run: () => passwordForm('Remove the password of “' + book.title + '”', [['current', 'Current password']],
          ({ current }) => call('book.removePassword', { current }), setModal, 'Remove') },
      ] : [
        { label: 'Set password…', run: () => passwordForm('Protect “' + book.title + '” with a password', [['password', 'Password'], ['again', 'Password again']],
          ({ password, again }) => { same(password, again); return call('book.setPassword', { password }); }, setModal, 'Protect') },
      ]),
      { label: 'Export…', run: () => exportDocument({ what: 'book', pageId, setModal }) },
      copyEntry(),
      { label: 'Import from another book…', run: () => importFromBook({ setModal }) },
      ...remove,
    ]);
  }
  sections.push([
    { title: 'Library' },
    ...(others.length ? [{ label: 'Switch to', submenu: books.map(item => ({
      label: item.title + (item.protected ? ' · protected' : '') + (item.missing ? ' · missing' : ''), current: item.current, tip: item.file,
      // Another book's own menu, on a right click: what it is, and deleting it without opening it.
      menu: item.current ? undefined : () => showMenu(0, 0, [[{ title: item.title }, { note: item.file, mono: true, tip: item.file }],
        [{ label: 'Delete this book…', run: () => deleteBook(item, books, setModal) }]]),
      run: () => item.current ? undefined : call('book.open', { bookId: item.bookId }),
    })) }] : []),
    { key: 'book:new', label: 'New book', stay: true, run: node => nameInPlace(node, { label: 'Name of the new book', placeholder: 'Book ' + (books.length + 1),
      submit: async title => { closeMenu(); await call('book.create', { title }); } }) },
    // A book is one file: open one from anywhere, or save a copy of this one (native dialogs).
    { label: 'Open a .librorum file…', run: () => call('book.openFile').then(result => result?.cancelled ? undefined : notice('Opened “' + result.title + '”')) },
  ]);
  showMenu(0, 0, sections);
}
const copyEntry = () => ({ label: 'Save a copy…', run: () => call('book.saveCopy').then(result => result?.cancelled ? undefined
  : notice('Saved a copy to ' + result.saved + (result.protected ? ', with the same password' : ''), 9000)) });

// Delete a book, after a confirmation that names it and says what is lost: everything in its file
// when the library made it, only its place in the list when it was opened from elsewhere. A
// protected book needs its password. The only book cannot be deleted (the host refuses it too).
function deleteBook(book, books, setModal) {
  const next = books.filter(item => item.bookId !== book.bookId && !item.missing)
    .sort((a, b) => String(b.lastOpened ?? '').localeCompare(String(a.lastOpened ?? '')))[0];
  const password = book.protected && !book.missing;
  form('Delete the book “' + book.title + '”?', password ? [{ key: 'password', label: 'Its password', type: 'password' }] : [], async ({ password: given }) => {
    const result = await call('book.delete', { bookId: book.bookId, ...(password ? { password: given } : {}) });
    notice(result.fileDeleted ? 'Deleted the book “' + result.title + '” and its file' : 'Took “' + result.title + '” off the list; its file stays at ' + result.file, 12000);
  }, setModal, 'Delete');
  explain((book.inLibrary
    ? 'Everything in it is deleted with its file, ' + book.file + ': its chapters and pages, widgets, voice memory and journal, saved logins and settings. This cannot be undone.'
    : 'It is taken off the list of books; its file stays at ' + book.file + ' and can be opened again with Open a .librorum file….') +
    (book.current && next ? ' “' + next.title + '” opens in its place.' : ''));
}

// A locked book: one line and a way to unlock it, where the pages would be.
export function renderLocked(canvas, model, setModal) {
  let node = canvas.querySelector(':scope > .book-locked');
  if (!node) {
    node = element('section', 'book-locked');
    canvas.replaceChildren(node);
  }
  if (model.locked.error) {
    node.replaceChildren(element('p', '', model.locked.error + ' Open another book from the book menu.'));
    return;
  }
  node.replaceChildren(
    element('p', '', '“' + model.locked.title + '” is protected by a password.'),
    button('Unlock…', () => unlockBook(model, setModal), 'h-button-quiet'),
  );
}

// After the dialog closes from a step that succeeded, the next step opens (a dialog cannot open
// while another is open). A step that was cancelled opens nothing.
function then(next) {
  const dialog = get('dialog');
  let done = false;
  dialog.addEventListener('close', () => { if (done) setTimeout(next); }, { once: true });
  return () => { done = true; };
}

// Import from another book: choose the book; a protected one asks for its password and is opened
// for this import only; then tick what to bring over. Importing copies; the other book is not changed.
export async function importFromBook({ setModal }) {
  const { books } = await call('book.sources');
  const usable = books.filter(item => !item.missing);
  if (!usable.length) return notice('There is no other book here to import from. Open a .librorum file from the book menu first.', 9000);
  form('Import from another book', [{ key: 'bookId', label: 'From', options: usable.map(item => ({ id: item.bookId, label: item.title + (item.protected ? ' · protected' : '') })) }], ({ bookId }) => {
    const source = usable.find(item => item.bookId === bookId);
    let assets;
    const ready = then(() => source.protected
      ? passwordStep(source, setModal)
      : showAssets(assets, setModal));
    if (source.protected) { ready(); return; }
    return call('book.assets', { bookId }).then(result => { assets = result; ready(); });
  }, setModal, 'Next');
}
function passwordStep(source, setModal) {
  let assets;
  const ready = then(() => showAssets(assets, setModal));
  // A wrong password says only that; nothing of the book is read.
  passwordForm('Unlock “' + source.title + '” to import from it', [['password', 'Password']], ({ password }) =>
    call('book.assets', { bookId: source.bookId, password }).then(result => { assets = result; ready(); }), setModal, 'Unlock');
}
function showAssets(assets, setModal) {
  const dialog = get('dialog');
  const body = get('dialog-form');
  let imported = false;
  const choices = [];
  const list = element('div', 'import-list');
  for (const group of assets.kinds) {
    list.append(element('h3', '', group.label));
    for (const item of group.items) {
      const label = element('label', 'setting-check');
      const box = element('input');
      box.type = 'checkbox';
      const words = element('span', '', item.label);
      const hint = [item.detail, item.conflict && 'already here: ' + item.conflict.why].filter(Boolean).join(' · ');
      if (hint) words.append(element('span', 'quiet setting-hint', hint));
      label.append(box, words);
      let decide = null;
      if (item.conflict) {
        decide = element('select', 'import-choice h-select');
        for (const [value, text] of [['', 'Choose…'], ['replace', 'Replace'], ['copy', 'Keep both'], ['skip', 'Skip']])
          if (!value || item.conflict.options.includes(value)) { const option = element('option', '', text); option.value = value; decide.append(option); }
        label.append(decide);
      }
      choices.push({ group, item, box, decide });
      list.append(label);
    }
  }
  const error = element('p', 'error quiet h-notice h-bad');
  const submit = button('Import');
  submit.type = 'submit';
  body.replaceChildren(element('h2', 'h-title', 'Import from “' + assets.book.title + '”'), list,
    element('p', 'quiet settings-note', assets.notImported), element('p', 'quiet settings-note', assets.note), error,
    commandList('actions', button('Cancel', () => dialog.close()), submit));
  attachScrollbar(list, { label: 'What to import' });
  body.onsubmit = async event => {
    event.preventDefault();
    const items = choices.filter(choice => choice.box.checked).map(({ group, item, decide }) => ({ kind: group.kind, id: item.id, ...(decide?.value ? { onConflict: decide.value } : {}) }));
    if (!items.length) { error.textContent = 'Tick what to import.'; return; }
    submit.disabled = true;
    error.textContent = '';
    try {
      const result = await call('book.import', { importId: assets.importId, items });
      imported = true;
      dialog.close();
      notice('Imported ' + result.imported.length + (result.imported.length === 1 ? ' item' : ' items') + ' from “' + assets.book.title + '”' +
        (result.broughtAlong.length ? ', with ' + result.broughtAlong.length + ' it needed' : '') + (result.missing.length ? '; missing in that book too: ' + result.missing.map(item => item.id).join(', ') : ''), 12000);
    } catch (err) {
      error.textContent = err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      submit.disabled = false;
    }
  };
  // Closed without importing (Cancel, Escape): the other book's temporary copy goes now.
  dialog.addEventListener('close', () => { setModal(false); if (!imported) call('book.importCancel', { importId: assets.importId }).catch(() => {}); }, { once: true });
  dialog.dataset.import = 'true';
  dialog.addEventListener('close', () => { delete dialog.dataset.import; }, { once: true });
  dialog.showModal();
  setModal(true);
}
