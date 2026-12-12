// Real-app checks for the footer controls and Ctrl-dragging, driven by real input events (the
// window's own mouse and keyboard, sendInputEvent): a chapter made by typing its name in place,
// renamed by a double click, reordered by Ctrl-dragging it in the chapter list; a block
// Ctrl-dragged to another place on its page and onto a page number; a widget Ctrl-dragged by its
// header (its frame keeps running) and onto a page number; a page number Ctrl-dragged to reorder
// the stored pages; page.move to another chapter; New page; a plain Ctrl press, and a drag whose
// Ctrl is let go, moving nothing; a chapter deleted with the terminal on it stopped; a book
// deleted with its file. Its chapters and its book are deleted again at the end.
const assert = require('node:assert/strict');
const { MOD, MOD_KEY } = require('./mod.cjs');
const fs = require('node:fs');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function wait(check, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw Error('Timed out waiting for ' + check.toString().slice(0, 200));
    await pause(80);
  }
}

async function verifyMoves({ window, call }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  const doc = () => call('canvas.read', {});
  const titles = async () => (await call('chapter.list', {})).chapters.map((chapter) => chapter.title);
  // The middle of an element, found by a script run in the page.
  const at = (finder) => js(`(()=>{const node=(${finder})(); if(!node) return null; const r=node.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) }})()`);
  const click = (point, { button = 'left', count = 1, modifiers = [] } = {}) => {
    send({ type: 'mouseMove', x: point.x, y: point.y, modifiers });
    for (let n = 1; n <= count; n++) {
      send({ type: 'mouseDown', x: point.x, y: point.y, button, clickCount: n, modifiers });
      send({ type: 'mouseUp', x: point.x, y: point.y, button, clickCount: n, modifiers });
    }
  };
  const type = (value) => { for (const keyCode of value) send({ type: 'char', keyCode }); };
  const key = (keyCode, modifiers = []) => { send({ type: 'keyDown', keyCode, modifiers }); send({ type: 'keyUp', keyCode, modifiers }); };
  const focus = async () => {
    if (await js('document.hasFocus()')) return;
    window.focus();
    contents.focus();
    await wait(() => js('document.hasFocus()'));
  };
  // Press with Ctrl held, move there in steps, release; `to` may be a function, measured once the
  // drag is under way (a menu that opens on the way).
  let lastPreview = null;
  async function ctrlDrag(from, to, { letGo = false, steps = 10, also = [] } = {}) {
    await focus();
    const held = [MOD, ...also];
    // As a person does it: the key is held first, the outlines show, and only then is the thing
    // pressed. (Pressed again when the outlines do not come: a step before this one may have left
    // the key down, and a key that is already down is a repeat, which shows nothing.)
    for (let attempt = 0; ; attempt++) {
      send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: held });
      send({ type: 'mouseMove', x: from.x - 3, y: from.y, modifiers: held });
      if (await wait(() => js(`document.body.classList.contains('layout-outlines')`), 1200).catch(() => false)) break;
      assert(attempt < 3, 'the outlines show while the layout key is held');
      send({ type: 'keyUp', keyCode: MOD_KEY });
      await pause(100);
    }
    send({ type: 'mouseMove', x: from.x, y: from.y, modifiers: held });
    await pause(120);
    send({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1, modifiers: held });
    await pause(60);
    let target = typeof to === 'function' ? await to() : to;
    for (let i = 1; i <= steps; i++) {
      if (letGo && i === Math.ceil(steps / 2)) { send({ type: 'keyUp', keyCode: MOD_KEY }); held.length = 0; }
      const x = Math.round(from.x + (target.x - from.x) * i / steps);
      const y = Math.round(from.y + (target.y - from.y) * i / steps);
      send({ type: 'mouseMove', x, y, button: 'left', modifiers: [...held, 'leftButtonDown'] });
      await pause(25);
    }
    if (typeof to === 'function') {
      target = await to();
      send({ type: 'mouseMove', x: target.x, y: target.y, button: 'left', modifiers: [...held, 'leftButtonDown'] });
      await pause(60);
    }
    // Where it will land shows before it is let go: a line (page numbers, chapters), a target, or
    // the page drawn as it would be with the block there (main.mjs previewLayout).
    lastPreview = await js(`(() => { const on = document.getElementById('canvas').dataset.preview === 'true'; const node = document.querySelector('#canvas .node[data-previewed="true"]');
      return on && node ? { id: node.dataset.nodeId } : null })()`);
    const shown = await js(`({ dragging: document.body.classList.contains('dragging'), drop: !!document.querySelector('[data-drop], [data-drop-target], #canvas[data-preview="true"]') })`);
    send({ type: 'mouseUp', x: target.x, y: target.y, button: 'left', clickCount: 1, modifiers: held });
    if (held.length) send({ type: 'keyUp', keyCode: MOD_KEY });
    await pause(80);
    return shown;
  }
  // The window has the document's revision on screen.
  const settled = () => wait(async () => (await call('canvas.geometry', {})).measured === true);
  const nodeEl = (id) => `() => document.querySelector('#canvas .node[data-node-id="${id}"]')`;
  const nodeOf = async (id) => (await doc()).nodes.find((node) => node.id === id);
  const pageButton = (number) => `document.querySelector('#pages ol button[data-page="${number}"]')`;
  const showing = () => js(`document.querySelector('#pages [aria-current=page]')?.dataset.page`);

  await focus();
  await wait(() => js('!!document.getElementById("chapter") && !document.getElementById("chapter").hidden').catch(() => false));

  // ---------- a chapter, named in place ----------
  const before = await titles();
  click(await at(`() => document.getElementById('chapter')`));
  const entry = (label) => `() => [...document.querySelectorAll('#context button')].find((node) => node.firstChild?.textContent === ${JSON.stringify(label)} && node.offsetParent)`;
  click(await wait(() => at(entry('New chapter'))));
  await wait(() => js(`document.activeElement?.matches('#context input.naming')`));
  type('Drag check');
  key('Enter');
  await wait(async () => (await js('document.getElementById("chapter").textContent')) === 'Drag check');
  assert.deepEqual(await titles(), [...before, 'Drag check']);
  assert.equal((await doc()).pages.length, 0, 'a new chapter has no page until something is put on one');
  // Escape puts a name back; an empty name does nothing.
  click(await at(`() => document.getElementById('chapter')`), { count: 2 });
  await wait(() => js(`document.activeElement?.matches('#pages input.naming') && document.activeElement.value === 'Drag check'`));
  key('Escape');
  await wait(() => js(`!document.querySelector('#pages input.naming') && document.getElementById('chapter').textContent === 'Drag check'`));
  // Renamed by a double click on the selector.
  click(await at(`() => document.getElementById('chapter')`), { count: 2 });
  await wait(() => js(`document.activeElement?.matches('#pages input.naming')`));
  type('Drag checks');
  key('Enter');
  await wait(async () => (await titles()).at(-1) === 'Drag checks');
  await wait(async () => (await js('document.getElementById("chapter").textContent')) === 'Drag checks');
  console.log('PASS a chapter made by typing its name in place has no page yet; a double click renames it in place; Escape keeps the name');

  // ---------- chapters reordered by Ctrl-dragging in the list ----------
  click(await at(`() => document.getElementById('chapter')`));
  const chapterEntry = (label) => `() => [...document.querySelectorAll('#context [data-entry^="chapter:"]')].find((node) => node.firstChild?.textContent === ${JSON.stringify(label)})`;
  const mine = await wait(() => at(chapterEntry('Drag checks')));
  const first = await at(chapterEntry(before[0]));
  const shown = await ctrlDrag(mine, { x: first.x, y: first.top + 3 });
  assert.deepEqual(shown, { dragging: true, drop: true }, 'the drag showed its drop line');
  await wait(async () => (await titles())[0] === 'Drag checks');
  assert.deepEqual(await titles(), ['Drag checks', ...before]);
  assert.equal((await call('chapter.list', {})).chapters.find((chapter) => chapter.current).title, 'Drag checks', 'the chapter showing stays the one showing');
  key('Escape');
  await wait(() => js('document.getElementById("context").hidden'));
  console.log('PASS Ctrl-dragging a chapter in the chapter list reorders the book\'s chapters');

  // ---------- three stored pages ----------
  const one = (await call('canvas.write', { markdown: 'Drag para 1. On page one.', x: -0.45, y: -0.45, width: 0.3 })).nodes[0].id;
  const two = (await call('canvas.write', { markdown: 'Drag para 2. Also on page one.', x: 0.1, y: -0.45, width: 0.3 })).nodes[0].id;
  await call('canvas.write', { markdown: 'Drag para 3. On page two.', page: 2, x: -0.45, y: -0.45, width: 0.3 });
  await call('canvas.write', { markdown: 'Drag para 4. On page three.', page: 3, x: -0.45, y: -0.45, width: 0.3 });
  await call('page.show', { number: 1 });
  await wait(() => js(`document.querySelectorAll('#pages ol button[data-page-id]').length === 3`));
  await wait(async () => (await showing()) === '1');
  await wait(() => at(nodeEl(two)));
  await settled();
  const pageIds = async () => (await doc()).pages.map((page) => page.id);
  const pagesAtStart = await pageIds();
  assert.equal(pagesAtStart.length, 3);

  // A plain Ctrl press (no move) and a drag whose Ctrl is let go on the way move nothing.
  const revision = (await doc()).revision;
  const unchanged = JSON.stringify((await doc()).nodes);
  const press = await at(nodeEl(one));
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  click(press, { modifiers: [MOD] });
  await pause(300);
  send({ type: 'keyUp', keyCode: MOD_KEY });
  const letGo = await ctrlDrag(await at(nodeEl(one)), { x: press.x, y: press.y + 200 }, { letGo: true });
  assert.equal(letGo.dragging, false, 'letting go of Ctrl ended the drag');
  await pause(500);
  assert.equal(JSON.stringify((await doc()).nodes), unchanged);
  assert.equal((await doc()).revision, revision, 'nothing was saved');
  assert.equal(await js(`!!document.querySelector('[data-dragging], [data-drop], [data-drop-target]') || document.body.classList.contains('dragging')`), false, 'nothing is left shown');
  console.log('PASS a plain Ctrl press, and a drag whose Ctrl is let go on the way, move nothing and leave nothing shown');

  // ---------- a block to another place on its page ----------
  const was = await nodeOf(one);
  const moved = await ctrlDrag(await at(nodeEl(one)), { x: press.x, y: press.y + 250 });
  assert.deepEqual(moved, { dragging: true, drop: true });
  assert.equal(lastPreview?.id, one, 'before it was let go, the page showed the block where it lands');
  await wait(async () => (await nodeOf(one)).y > was.y + 0.1);
  await settled();
  assert.equal(await js(`document.getElementById('canvas').dataset.preview`), 'false', 'let go, the page is the page as it is');
  assert.ok(Math.abs((await nodeOf(one)).x - was.x) < 0.02, 'straight down: ' + JSON.stringify([was, await nodeOf(one)]));
  console.log('PASS Ctrl-dragging a block shows the page as it would be while it is dragged, and puts it where it was let go, saved');

  // ---------- a block onto a page number ----------
  await ctrlDrag(await at(nodeEl(two)), () => at(`() => ${pageButton(2)}`));
  await wait(async () => (await nodeOf(two)).page === pagesAtStart[1]);
  assert.equal(await showing(), '1', 'the view stays on its page');
  console.log('PASS Ctrl-dragging a block onto a page number moves it to that page');

  // ---------- a widget by its header, to another place, and onto a page number ----------
  const created = await call('widget.create', { title: 'Drag frame', panelId: 'panel.widget.dragcheck', place: { x: 0.1, y: -0.2, width: 0.3 }, spec: { elements: [{ kind: 'html',
    html: '<p id="out" class="h-text">running</p>', script: 'root.querySelector("#out").textContent = "started " + Math.random();' }] } });
  const frameOf = () => contents.mainFrame.framesInSubtree.find((frame) => frame.url.startsWith('adam-widget://frame/' + created.panelId + '/'));
  const frame = await wait(frameOf);
  const started = await wait(() => frame.executeJavaScript('document.querySelector("#out")?.textContent', true).then((value) => value?.startsWith('started') && value).catch(() => null));
  await settled();
  const head = () => wait(() => js(`(() => {
    const header = document.querySelector('.panel[data-panel-id="${created.panelId}"] .panel-head');
    const title = header?.querySelector('.panel-title');
    if (!title) return false;
    const rect = title.getBoundingClientRect();
    const x = Math.round(rect.left + Math.min(rect.width / 2, 12));
    const y = Math.round(rect.top + rect.height / 2);
    return document.elementFromPoint(x, y)?.closest('.panel-head') === header && { x, y };
  })()`));
  const widgetWas = await nodeOf(created.panelId);
  const from = await head();
  const panelMove = await ctrlDrag(from, { x: from.x, y: from.y + 200 });
  assert.deepEqual(panelMove, { dragging: true, drop: true });
  assert.equal(lastPreview?.id, created.panelId, 'before it was let go, the page showed the widget where it lands');
  await wait(async () => (await nodeOf(created.panelId)).y > widgetWas.y + 0.1);
  const panelNow = (await doc()).panels.find((panel) => panel.id === created.panelId).placement;
  assert.equal(panelNow.kind, 'page', 'it is a block of the page: ' + JSON.stringify(panelNow));
  assert.equal(frameOf(), frame, 'the widget\'s frame was moved, not reloaded');
  assert.equal(await frame.executeJavaScript('document.querySelector("#out").textContent', true), started, 'its script did not start over');
  // Onto page 3.
  await ctrlDrag(await head(), () => at(`() => ${pageButton(3)}`));
  await wait(async () => (await nodeOf(created.panelId)).page === pagesAtStart[2]);
  assert.equal(await showing(), '1', 'the view stays on its page');
  console.log('PASS Ctrl-dragging a widget by its header moves it on its page (its frame kept running) and onto a page number');

  // ---------- pages reordered in the strip ----------
  // Page 1 dragged after page 2: the pages' order changes, and what is on them goes with them.
  await ctrlDrag(await at(`() => ${pageButton(1)}`),
    () => at(`() => { const b = ${pageButton(2)}; return { getBoundingClientRect: () => { const r = b.getBoundingClientRect(); return { x: r.right - 2, y: r.y, width: 2, height: r.height, top: r.top, bottom: r.bottom, left: r.right - 2, right: r.right }; } }; }`));
  const reordered = [pagesAtStart[1], pagesAtStart[0], pagesAtStart[2]];
  await wait(async () => JSON.stringify(await pageIds()) === JSON.stringify(reordered)).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify([pagesAtStart, await pageIds()])); });
  assert.equal((await nodeOf(one)).page, pagesAtStart[0], 'a block stays on its page');
  console.log('PASS Ctrl-dragging a page number reorders the chapter\'s pages');

  // ---------- everything moved is there after a reload ----------
  const placedNow = JSON.stringify((await doc()).nodes.map(({ id, page, x, y }) => ({ id, page, x, y })));
  window.reload();
  await wait(() => js(`!!document.querySelector('#pages ol button[data-page]') && document.getElementById('chapter').textContent === 'Drag checks'`).catch(() => false));
  const reread = await doc();
  assert.deepEqual(reread.pages.map((page) => page.id), reordered);
  assert.equal(JSON.stringify(reread.nodes.map(({ id, page, x, y }) => ({ id, page, x, y }))), placedNow);
  assert.deepEqual((await titles()).slice(0, 1), ['Drag checks']);
  console.log('PASS what was dragged is where it was dropped after a reload');

  // ---------- a page moved to another chapter ----------
  const dragChapter = reread.chapterId;
  const sectionsChapter = (await call('chapter.create', { title: 'Drag sections', open: false })).chapterId;
  await call('page.move', { pageId: pagesAtStart[2], chapterId: sectionsChapter });
  await wait(async () => !(await pageIds()).includes(pagesAtStart[2]));
  assert.ok(!(await doc()).nodes.some((node) => node.id === created.panelId), 'what was on it went with it');
  await call('chapter.open', { chapterId: sectionsChapter });
  await wait(() => js(`document.getElementById('chapter').textContent === 'Drag sections'`));
  const there = await doc();
  assert.deepEqual(there.pages.map((page) => page.id), [pagesAtStart[2]]);
  assert.ok(there.nodes.some((node) => node.id === created.panelId && node.page === pagesAtStart[2]), 'the widget is on it there');
  console.log('PASS page.move moves a page, with what is on it, to another chapter');

  // ---------- New page ----------
  // The + turns to a new page after the one showing; it is not kept until something is put on it,
  // and what is typed there stays on it.
  {
    const strip = () => js(`({ count: document.querySelectorAll('#pages ol button[data-page]').length, current: Number(document.querySelector('#pages [aria-current=page]')?.dataset.page) })`);
    const start = await strip();
    const kept = (await doc()).pages.length;
    await js(`document.querySelector("#pages [aria-label='New page']").click()`);
    await wait(async () => (await strip()).count === start.count + 1 && (await strip()).current === start.count + 1);
    await js(`document.querySelector('#pages ol button[data-page="1"]').click()`);
    await wait(async () => (await strip()).count === start.count);
    assert.equal((await doc()).pages.length, kept, 'an untouched new page is not kept');
    await js(`document.querySelector("#pages [aria-label='New page']").click()`);
    await wait(async () => (await strip()).current === start.count + 1);
    await settled();
    // New ▸ Text, sized by following the pointer and set with a click; writing begins in it.
    const spot = await js(`(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return { x: Math.round(r.left + r.width * 0.2), y: Math.round(r.top + r.height * 0.2) }; })()`);
    await require('./new-text.cjs').newText({ send, js, wait }, spot, { x: spot.x + 240, y: spot.y + 48 });
    type('Typed on a new page');
    const text = (block) => block.runs.map((run) => run.text).join('');
    await wait(async () => (await doc()).blocks.some((block) => text(block) === 'Typed on a new page'));
    const now = await doc();
    const typed = now.nodes.find((node) => node.id === now.blocks.find((block) => text(block) === 'Typed on a new page').node);
    assert.equal(now.pages.length, kept + 1, 'kept once written on');
    assert.equal(typed.page, now.pages.at(-1).id, 'it is on the new page');
    assert.deepEqual(await strip(), { count: start.count + 1, current: start.count + 1 }, 'the new page is still the one showing');
    key('Escape');
    await wait(() => js(`document.querySelector('#canvas').dataset.editing !== 'true'`));
    console.log('PASS New page turns to a new page, not kept if nothing is put on it; what is typed stays there');
  }
  await call('chapter.open', { chapterId: dragChapter });
  await wait(() => js(`document.getElementById('chapter').textContent === 'Drag checks'`));

  // ---------- the chapter deleted, with the terminal on it stopped ----------
  const { sessionId } = await call('terminal.open', {});
  const withTerminal = await doc();
  const { freeSpot } = await import('../canvas/blocks/nodes.mjs');
  const onPage = withTerminal.nodes.filter((node) => node.page === withTerminal.pageId);
  const spot = freeSpot(onPage, { width: 0.3, height: 0.2 });
  assert.ok(spot, 'room for a terminal: ' + JSON.stringify(onPage));
  const terminalId = 'panel.terminal.' + sessionId;
  withTerminal.nodes.push({ id: terminalId, type: 'widget', page: withTerminal.pageId, ...spot, width: 0.3, height: 0.2 });
  withTerminal.panels.push({ id: terminalId, kind: 'terminal', config: { sessionId, interactive: true }, placement: { kind: 'page' } });
  const { book, chapters, bookId, chapterId, locked, ...canvas } = withTerminal;
  await call('canvas.save', { baseRevision: withTerminal.revision, canvas: { ...canvas, chapterId } });
  assert.equal((await call('terminal.read', { sessionId })).exited, false);
  click(await at(`() => document.getElementById('chapter')`), { button: 'right' });
  click(await wait(() => at(entry('Delete chapter…'))));
  await wait(() => js(`document.getElementById('dialog').open && document.querySelector('#dialog h2').textContent.includes('Drag checks') && /\\d+ pages?\\) and the/.test(document.querySelector('#dialog .settings-note').textContent)`));
  click(await at(`() => document.querySelector('#dialog button[type=submit]')`));
  await wait(async () => !(await titles()).includes('Drag checks'));
  assert.deepEqual(await titles(), [...before, 'Drag sections']);
  await wait(async () => (await call('terminal.read', { sessionId })).exited, 10000);
  await wait(() => js(`document.getElementById('chapter').textContent !== 'Drag checks'`));
  console.log('PASS a chapter deleted from its right-click menu, after a confirmation naming it and its pages; its terminal was stopped');
  await call('chapter.delete', { chapterId: sectionsChapter });
  assert.ok(!(await call('widget.list', {})).some((widget) => widget.title === 'Drag frame'), 'its widget went with its chapter');
}

// A book made by naming it in place, then deleted from the book menu: its file goes, and the book
// that was open before opens in its place.
async function verifyBookDelete({ window, call, books }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  const at = (finder) => js(`(()=>{const node=(${finder})(); if(!node) return null; const r=node.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }})()`);
  const click = (point) => { send({ type: 'mouseMove', x: point.x, y: point.y }); send({ type: 'mouseDown', x: point.x, y: point.y, button: 'left', clickCount: 1 }); send({ type: 'mouseUp', x: point.x, y: point.y, button: 'left', clickCount: 1 }); };
  const entry = (label) => `() => [...document.querySelectorAll('#context button')].find((node) => node.firstChild?.textContent === ${JSON.stringify(label)} && node.offsetParent)`;
  const ready = () => wait(() => js('!!document.getElementById("book") && !document.getElementById("dialog").open && document.readyState === "complete"').catch(() => false));
  const home = (await call('book.list', {})).books.find((item) => item.current);
  await ready();
  contents.focus();
  click(await at(`() => document.getElementById('book')`));
  click(await wait(() => at(entry('New book'))));
  await wait(() => js(`document.activeElement?.matches('#context input.naming')`));
  for (const keyCode of 'Doomed book') send({ type: 'char', keyCode });
  send({ type: 'keyDown', keyCode: 'Enter' });
  send({ type: 'keyUp', keyCode: 'Enter' });
  const doomed = await wait(async () => (await call('book.list', {})).books.find((item) => item.current && item.title === 'Doomed book'), 30000);
  assert.ok(doomed.inLibrary && fs.existsSync(doomed.file));
  await ready();
  await wait(() => js(`document.getElementById('book').textContent === 'Doomed book'`).catch(() => false));
  click(await at(`() => document.getElementById('book')`));
  // The menu says what the book is before what can be done with it.
  await wait(() => js(`[...document.querySelectorAll('#context .menu-note')].map(n => n.textContent).join('|') === ${JSON.stringify('No password|' + doomed.file)}`));
  click(await wait(() => at(entry('Delete this book…'))));
  await wait(() => js(`document.getElementById('dialog').open && document.querySelector('#dialog .settings-note').textContent.includes(${JSON.stringify(doomed.file)})`));
  click(await at(`() => document.querySelector('#dialog button[type=submit]')`));
  await wait(async () => !(await call('book.list', {})).books.some((item) => item.bookId === doomed.bookId), 30000);
  assert.equal(fs.existsSync(doomed.file), false, 'its file was in the library folder, and is gone');
  assert.equal((await call('book.list', {})).books.find((item) => item.current).bookId, home.bookId, 'the book open before it opened again');
  await ready();
  // The only book cannot be deleted; an agent cannot delete one at all.
  assert.throws(() => books.agentCall('book.delete', { bookId: home.bookId }), (error) => error.code === 'UNKNOWN_OPERATION');
  console.log('PASS a book made by naming it in place and deleted from the book menu, after a confirmation naming its file; the book before it opened again');
}

module.exports = { verifyMoves, verifyBookDelete };
