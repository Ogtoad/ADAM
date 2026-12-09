// Real-app checks for the footer controls and Ctrl-dragging, driven by real input events (the
// window's own mouse and keyboard, sendInputEvent): a chapter made by typing its name in place,
// renamed by a double click, reordered by Ctrl-dragging it in the chapter list; a page reordered in
// the strip; a block Ctrl-dragged to another column and onto a page number; a panel Ctrl-dragged by
// its header to another column (its frame keeps running) and onto a page number; a plain Ctrl
// press, and a drag whose Ctrl is let go, moving nothing; a chapter deleted with the terminal on
// it stopped; a book deleted with its file. Run twice on the same state, it leaves nothing behind:
// its chapter and its book are deleted again at the end.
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
  const text = (block) => block.runs.map((run) => run.text).join('');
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
  // drag is under way (a menu that opens on the way, a column that moved).
  async function ctrlDrag(from, to, { letGo = false, steps = 10, also = [] } = {}) {
    await focus();
    const held = [MOD, ...also];
    // As a person does it: the key is held first, the outlines show and the region under the
    // pointer is marked, and only then is the thing pressed.
    // (Pressed again when the outlines do not come: a step before this one may have left the
    // key down, and a key that is already down is a repeat, which shows nothing.)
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
    const shown = await js(`({ dragging: document.body.classList.contains('dragging'), drop: !!document.querySelector('[data-drop], [data-drop-target]') })`);
    send({ type: 'mouseUp', x: target.x, y: target.y, button: 'left', clickCount: 1, modifiers: held });
    if (held.length) send({ type: 'keyUp', keyCode: MOD_KEY });
    await pause(80);
    return shown;
  }
  const settled = async () => {
    // The page is laid out and saved: nothing waiting, and the layout no longer changing.
    let last = '';
    await wait(async () => {
      const now = await js(`JSON.stringify([...document.querySelectorAll('#canvas > .column')].map(c => [...c.children].map(n => n.dataset.blockId ?? n.dataset.panelId ?? '').join()))`);
      const same = now === last;
      last = now;
      if (!same) await pause(300);
      return same;
    });
  };

  await focus();
  await wait(() => js('!!document.getElementById("chapter") && !document.getElementById("chapter").hidden').catch(() => false));
  const config = await call('workspace.config', {});
  if (config.columns < 3) await call('workspace.configure', { columns: 4 });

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
  assert.equal((await doc()).pages.length, 1, 'it opens on its page 1');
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
  console.log('PASS a chapter made by typing its name in place lands on its page 1; a double click renames it in place; Escape keeps the name');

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

  // ---------- text over two columns, and a second page ----------
  const words = 'The quick brown fox jumps over the lazy dog while the page fills its first column. ';
  for (let n = 1; n <= 40; n++) {
    await call('canvas.write', { markdown: 'Drag para ' + n + '. ' + words.repeat(2) });
    await settled();
    const filled = await js(`document.querySelectorAll('#canvas > .column[data-column="2"] > .block').length`);
    if (filled >= 3) break;
  }
  await settled();
  const pageOne = (await doc()).pageId;
  await call('page.new', {});
  await call('canvas.write', { markdown: 'On the second page' });
  await call('page.show', { number: 1 });
  await wait(() => js(`document.querySelectorAll('#pages ol button[data-page-id]').length === 2 && document.querySelector('#pages [aria-current=page]')?.dataset.pageId === ${JSON.stringify(pageOne)}`));
  await settled();
  const order = async () => (await doc()).pages.find((page) => page.id === pageOne).blocks.map(text).filter(Boolean);

  // A plain Ctrl press (no move) and a drag whose Ctrl is let go on the way move nothing.
  const firstBlock = `() => [...document.querySelectorAll('#canvas > .column[data-column="1"] > .block')].find(node => node.textContent.startsWith('Drag para 1.'))`;
  const unchanged = JSON.stringify(await order());
  const revision = (await doc()).revision;
  const press = await at(firstBlock);
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  click(press, { modifiers: [MOD] });
  await pause(300);
  send({ type: 'keyUp', keyCode: MOD_KEY });
  const secondColumn = `() => [...document.querySelectorAll('#canvas > .column[data-column="2"] > .block')][1]`;
  const into = await at(secondColumn);
  const letGo = await ctrlDrag(await at(firstBlock), { x: into.x, y: into.top + 3 }, { letGo: true });
  assert.equal(letGo.dragging, false, 'letting go of Ctrl ended the drag');
  await pause(500);
  assert.equal(JSON.stringify(await order()), unchanged);
  assert.equal((await doc()).revision, revision, 'nothing was saved');
  assert.equal(await js(`!!document.querySelector('[data-dragging], [data-drop], [data-drop-target]') || document.body.classList.contains('dragging')`), false, 'nothing is left shown');
  console.log('PASS a plain Ctrl press, and a drag whose Ctrl is let go on the way, move nothing and leave nothing shown');

  // ---------- a block to another column ----------
  const target = await at(secondColumn);
  const goesBefore = await js(`(${secondColumn})().textContent.slice(0, 14)`);
  await js(`window.__log = []; for (const t of ['pointerdown','pointerup','pointercancel','keydown','keyup','blur','lostpointercapture','gotpointercapture','visibilitychange']) window.addEventListener(t, e => window.__log.push(t + ':' + (e.key ?? '') + ':' + (e.ctrlKey ?? '') + ':' + (e.button ?? '') + ':' + (e.isPrimary ?? '') + ':' + String(e.target?.className ?? e.target?.id ?? '').slice(0, 30)), true); true`);
  const moved = await ctrlDrag(await at(firstBlock), { x: target.x, y: target.top + 3 });
  assert.deepEqual(moved, { dragging: true, drop: true }, JSON.stringify(await js(`({ log: window.__log, cls: document.body.className, focus: document.hasFocus() })`)));
  await wait(async () => { const list = await order(); return list.findIndex((line) => line.startsWith('Drag para 1.')) === list.findIndex((line) => line.startsWith(goesBefore)) - 1; });
  await settled();
  console.log('PASS Ctrl-dragging a block puts it between the blocks of another column, saved');

  // ---------- a block onto a page number ----------
  const pageTwo = (await doc()).pages[1].id;
  const anyBlock = `() => [...document.querySelectorAll('#canvas .block')].find(node => node.textContent.startsWith('Drag para 2.'))`;
  await ctrlDrag(await at(anyBlock), () => at(`() => document.querySelector('#pages ol button[data-page-id=${JSON.stringify(pageTwo)}]')`));
  await wait(async () => (await doc()).pages.find((page) => page.id === pageTwo).blocks.map(text).some((line) => line.startsWith('Drag para 2.')));
  assert.ok(!(await order()).some((line) => line.startsWith('Drag para 2.')), 'it left the first page');
  assert.equal((await doc()).pageId, pageOne, 'the view stays on its page');
  console.log('PASS Ctrl-dragging a block onto a page number moves it to that page');

  // ---------- what comes with a block: a heading's part, nested list items, a selection; Alt: alone ----------
  await call('page.new', {});
  await call('canvas.write', { markdown: '## Alpha\n\nalpha one\n\nalpha two\n\n## Beta\n\nbeta one\n\n- item a\n  - item a1\n- item b' });
  await settled();
  const pageThree = (await doc()).pageId;
  const lines = async () => (await doc()).pages.find((page) => page.id === pageThree).blocks.map(text).filter(Boolean);
  const blockOf = (start) => `() => [...document.querySelectorAll('#canvas .block')].find(node => node.textContent.trim() === ${JSON.stringify(start)})`;
  const below = async (start) => { const spot = await at(blockOf(start)); return { x: spot.x, y: spot.bottom - 2 }; };
  const above = async (start) => { const spot = await at(blockOf(start)); return { x: spot.x, y: spot.top + 2 }; };
  assert.deepEqual(await lines(), ['Alpha', 'alpha one', 'alpha two', 'Beta', 'beta one', 'item a', 'item a1', 'item b']);
  // With Ctrl held, pointing at a heading shows its part; with Alt too, nothing more than itself.
  const shownWith = () => js(`[...document.querySelectorAll('#canvas .block[data-move-with]')].map(node => node.textContent.trim())`);
  const alpha = await at(blockOf('Alpha'));
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  send({ type: 'mouseMove', x: alpha.x, y: alpha.y, modifiers: [MOD] });
  send({ type: 'mouseMove', x: alpha.x + 1, y: alpha.y, modifiers: [MOD] });
  await wait(async () => (await shownWith()).length === 3);
  assert.deepEqual(await shownWith(), ['Alpha', 'alpha one', 'alpha two']);
  send({ type: 'mouseMove', x: alpha.x, y: alpha.y, modifiers: [MOD, 'alt'] });
  await wait(async () => (await shownWith()).length === 0);
  send({ type: 'keyUp', keyCode: MOD_KEY });
  // A heading takes its part of the text with it: Alpha to the end.
  const section = await ctrlDrag(alpha, await below('item b'));
  assert.deepEqual(section, { dragging: true, drop: true });
  await wait(async () => (await lines()).join() === 'Beta,beta one,item a,item a1,item b,Alpha,alpha one,alpha two');
  await settled();
  assert.equal(await js(`!!document.querySelector('[data-dragging], [data-move-with]')`), false, 'nothing is left dimmed or marked');
  // Alt: the heading alone. Beta goes to the end, its text stays.
  await ctrlDrag(await at(blockOf('Beta')), await below('alpha two'), { also: ['alt'] });
  await wait(async () => (await lines()).join() === 'beta one,item a,item a1,item b,Alpha,alpha one,alpha two,Beta');
  await settled();
  // A list item takes the items nested under it: item a goes after item b.
  await ctrlDrag(await at(blockOf('item a')), await below('item b'));
  await wait(async () => (await lines()).join() === 'beta one,item b,item a,item a1,Alpha,alpha one,alpha two,Beta');
  await settled();
  // One of several selected blocks takes the selection: the two alpha paragraphs to the top.
  await js(`(() => { const find = ${blockOf('alpha one')}, last = ${blockOf('alpha two')}; const range = document.createRange(); range.setStart(find().firstChild ?? find(), 0); range.setEnd(last(), last().childNodes.length); const s = getSelection(); s.removeAllRanges(); s.addRange(range); })()`);
  await ctrlDrag(await at(blockOf('alpha two')), await above('beta one'));
  await wait(async () => (await lines()).join() === 'alpha one,alpha two,beta one,item b,item a,item a1,Alpha,Beta');
  await settled();
  console.log('PASS Ctrl-dragging a heading moves its part of the text, a list item its nested items, a selected block the selection; Alt moves the block alone; pointing shows what would come');

  // ---------- columns: one the text has not reached, and one that a block starts ----------
  // The page's text is all in its first column; its second is empty. What each block starts (its
  // column mark, counted on its page), and the column of the view it is shown in.
  const starts = async () => (await doc()).pages.find((page) => page.id === pageThree).blocks.filter(text).map((block) => text(block) + (block.column ? ':' + block.column : '')).join();
  const shownIn = (start) => js(`Number((${blockOf(start)})()?.closest('.column')?.dataset.column)`);
  const left = await shownIn('Beta');
  assert.equal(left % 2, 1, 'the text is in the first column of its page');
  const emptyColumn = await at(`() => document.querySelector('#canvas > .column[data-column="${left + 1}"]')`);
  assert.equal(await js(`document.querySelectorAll('#canvas > .column[data-column="${left + 1}"] > .block').length`), 0, 'the page\'s second column is empty');
  // Into the empty column: the block starts it.
  await ctrlDrag(await at(blockOf('Beta')), { x: emptyColumn.x, y: emptyColumn.top + 60 });
  await wait(async () => (await starts()) === 'alpha one,alpha two,beta one,item b,item a,item a1,Alpha,Beta:2');
  await settled();
  assert.equal(await shownIn('Beta'), left + 1);
  // At the top of the column that block starts: the dropped block starts it, the other follows.
  await ctrlDrag(await at(blockOf('item b')), await above('Beta'));
  await wait(async () => (await starts()) === 'alpha one,alpha two,beta one,item a,item a1,Alpha,item b:2,Beta');
  await settled();
  assert.deepEqual([await shownIn('item b'), await shownIn('Beta')], [left + 1, left + 1]);
  // Dragged back to the end of the first column, it no longer starts a column; the block that
  // followed it keeps the column.
  await ctrlDrag(await at(blockOf('item b')), await below('Alpha'));
  await wait(async () => (await starts()) === 'alpha one,alpha two,beta one,item a,item a1,Alpha,item b,Beta:2');
  await settled();
  assert.deepEqual([await shownIn('item b'), await shownIn('Beta')], [left, left + 1]);
  // Dropped onto itself, a block that starts a column changes nothing.
  const kept = (await doc()).revision;
  const beta = await at(blockOf('Beta'));
  await ctrlDrag(beta, { x: beta.x + 30, y: beta.bottom - 2 });
  await pause(500);
  assert.equal((await doc()).revision, kept, 'nothing was saved');
  console.log('PASS a block Ctrl-dragged into an empty column starts it; one dropped above it takes the column over; dragged away it leaves the column to the block after it');
  await call('page.show', { number: 1 });
  await wait(() => js(`document.querySelector('#pages [aria-current=page]')?.dataset.pageId === ${JSON.stringify(pageOne)}`));
  await settled();

  // ---------- a panel by its header, to another column and onto a page number ----------
  const created = await call('widget.create', { title: 'Drag frame', panelId: 'panel.widget.dragcheck', column: 1, top: 0.6, spec: { elements: [{ kind: 'html',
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
  // To the other column of its page: a placement's column counts on the page, 1 and 2.
  const panelAt = Number(await js(`document.querySelector('.panel[data-panel-id="${created.panelId}"]').closest('.column').dataset.column`));
  const other = panelAt % 2 ? panelAt + 1 : panelAt - 1;
  const third = await at(`() => document.querySelector('#canvas > .column[data-column="${other}"]')`);
  const panelMove = await ctrlDrag(await head(), { x: third.x, y: third.top + 60 });
  assert.deepEqual(panelMove, { dragging: true, drop: true });
  await wait(async () => (await doc()).panels.find((panel) => panel.id === created.panelId)?.placement.column === (other % 2 ? 1 : 2));
  // It is a box in the text now: right after the paragraph it was dropped at, in whichever
  // column that paragraph is once the text has closed up where the panel was (or first in the
  // column it was dropped in, when the text had not reached it).
  await wait(async () => {
    const placement = (await doc()).panels.find((panel) => panel.id === created.panelId)?.placement;
    if (placement?.flow !== 'after') return false;
    return js(`(() => { const node = document.querySelector('.panel[data-panel-id="${created.panelId}"]'); let before = node?.previousElementSibling; while (before && !before.dataset.blockId && !before.dataset.panelId) before = before.previousElementSibling;
      return before ? before.dataset.blockId === ${JSON.stringify(placement.blockId)} : node?.closest('.column')?.dataset.column === '${other}'; })()`);
  });
  assert.equal(frameOf(), frame, 'the widget\'s frame was moved, not reloaded');
  assert.equal(await frame.executeJavaScript('document.querySelector("#out").textContent', true), started, 'its script did not start over');
  await ctrlDrag(await head(), () => at(`() => document.querySelector('#pages ol button[data-page-id=${JSON.stringify(pageTwo)}]')`));
  await wait(async () => (await doc()).panels.find((panel) => panel.id === created.panelId)?.placement.pageId === pageTwo);
  assert.equal((await doc()).pageId, pageOne, 'the view stays on its page');
  console.log('PASS Ctrl-dragging a panel by its header moves it to another column (its frame kept running) and onto a page number');

  // ---------- pages reordered in the strip ----------
  await ctrlDrag(await at(`() => document.querySelector('#pages ol button[data-page-id=${JSON.stringify(pageOne)}]')`),
    () => at(`() => { const b = document.querySelector('#pages ol button[data-page-id=${JSON.stringify(pageTwo)}]'); return { getBoundingClientRect: () => { const r = b.getBoundingClientRect(); return { x: r.right - 2, y: r.y, width: 2, height: r.height, top: r.top, bottom: r.bottom, left: r.right - 2, right: r.right }; } }; }`));
  await wait(async () => JSON.stringify((await doc()).pages.map((page) => page.id)) === JSON.stringify([pageTwo, pageOne, pageThree]));
  await wait(() => js(`document.querySelector('#pages [aria-current=page]')?.textContent === '2'`));
  console.log('PASS Ctrl-dragging a page number reorders the chapter\'s pages; the page showing keeps showing');

  // ---------- everything moved is there after a reload ----------
  window.reload();
  await wait(() => js(`!!document.querySelector('#pages ol button[data-page-id]') && document.getElementById('chapter').textContent === 'Drag checks'`).catch(() => false));
  const reread = await doc();
  assert.deepEqual(reread.pages.map((page) => page.id), [pageTwo, pageOne, pageThree]);
  assert.ok(reread.pages[0].blocks.map(text).some((line) => line.startsWith('Drag para 2.')));
  assert.equal(reread.panels.find((panel) => panel.id === created.panelId).placement.pageId, pageTwo);
  assert.deepEqual((await titles())[0], 'Drag checks');
  console.log('PASS what was dragged is where it was dropped after a reload');

  // ---------- a block dropped in a column past the chapter's last page begins a new page ----------
  {
    // Two pages side by side: with an odd number of pages the last stands alone in its view.
    const set = await call('workspace.config', {});
    await call('workspace.configure', { columns: 4 });
    const last = (await doc()).pages.at(-1);
    await call('page.show', { pageId: last.id });
    await wait(() => js(`document.querySelector('#pages [aria-current=page]')?.dataset.pageId === ${JSON.stringify(last.id)}`));
    await settled();
    // The view's columns that hold nothing, right of the last column that holds a block or a panel.
    const beyond = await js(`(() => { const all = [...document.querySelectorAll('#canvas > .column')]; const used = all.findLastIndex(c => c.querySelector(':scope > .block, :scope > .panel')); const pages = document.querySelectorAll('#pages ol button[data-page-id]').length;
      return Number(document.getElementById('canvas').dataset.sheet) === pages && all.length >= 4 && used < 2 ? 3 : 0 })()`);
    const moving = last.blocks.filter((block) => text(block)).at(-1);
    if (!beyond || !moving || last.blocks.filter((block) => text(block)).length < 2) console.log('SKIPPED (the view has no column past the last page): a block dropped past the last page begins a new page');
    else {
      const count = (await doc()).pages.length;
      const target = await at(`() => document.querySelector('#canvas > .column[data-column="${beyond}"]')`);
      const shown = await ctrlDrag(await at(`() => document.querySelector('#canvas .block[data-block-id="${moving.id}"]')`), { x: target.x, y: target.top + 80 });
      assert.deepEqual(shown, { dragging: true, drop: true }, 'the column takes the drop');
      await wait(async () => (await doc()).pages.length === count + 1);
      const made = (await doc()).pages.at(-1);
      assert.deepEqual(made.blocks.map((block) => block.id), [moving.id], 'the new page holds the block');
      assert(!(await doc()).pages.find((page) => page.id === last.id).blocks.some((block) => block.id === moving.id));
      await wait(() => js(`document.querySelector('#canvas .block[data-block-id="${moving.id}"]')?.closest('.column')?.dataset.column === '${beyond}'`));
      console.log('PASS a block Ctrl-dragged into a column past the chapter\'s last page begins a new page there');
    }
    await call('workspace.configure', { columns: set.columns, autoColumns: set.autoColumns !== false });
  }

  // ---------- the chapter deleted, with the terminal on it stopped ----------
  const { sessionId } = await call('terminal.open', {});
  const withTerminal = await doc();
  withTerminal.panels.push({ id: 'panel.terminal.' + sessionId, kind: 'terminal', config: { sessionId, interactive: true }, placement: { kind: 'page', pageId: pageOne, column: 4, top: 0 } });
  const { book, chapters, bookId, chapterId, locked, ...canvas } = withTerminal;
  await call('canvas.save', { baseRevision: withTerminal.revision, canvas: { ...canvas, chapterId } });
  assert.equal((await call('terminal.read', { sessionId })).exited, false);
  click(await at(`() => document.getElementById('chapter')`), { button: 'right' });
  click(await wait(() => at(entry('Delete chapter…'))));
  await wait(() => js(`document.getElementById('dialog').open && document.querySelector('#dialog h2').textContent.includes('Drag checks') && /\\d+ pages? and the/.test(document.querySelector('#dialog .settings-note').textContent)`));
  click(await at(`() => document.querySelector('#dialog button[type=submit]')`));
  await wait(async () => !(await titles()).includes('Drag checks'));
  assert.deepEqual(await titles(), before);
  await wait(async () => (await call('terminal.read', { sessionId })).exited, 10000);
  assert.ok(!(await call('widget.list', {})).some((widget) => widget.title === 'Drag frame'), 'its widget went with it');
  await wait(() => js(`document.getElementById('chapter').textContent !== 'Drag checks'`));
  console.log('PASS a chapter deleted from its right-click menu, after a confirmation naming it and its pages; its terminal was stopped');
  await call('workspace.configure', { columns: config.columns });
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
