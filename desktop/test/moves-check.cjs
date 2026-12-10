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
  let lastPreview = null;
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
    // Where it will land shows before it is let go: a line (page numbers, chapters), a target, or
    // the page laid out as it would be with the block or panel there (main.mjs previewLayout).
    lastPreview = await js(`(() => { const on = document.getElementById('canvas').dataset.preview === 'true'; const node = document.querySelector('#canvas [data-previewed="true"]');
      return on && node ? { id: node.dataset.blockId ?? node.dataset.panelId, column: Number(node.closest('.column')?.dataset.column ?? 0) } : null })()`);
    const shown = await js(`({ dragging: document.body.classList.contains('dragging'), drop: !!document.querySelector('[data-drop], [data-drop-target], #canvas[data-preview="true"]') })`);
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
  assert.equal((await call('page.list', {})).length, 1, 'it opens on its page 1');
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
  // A page is what the canvas shows at once: the text goes on until it takes a second one.
  const words = 'The quick brown fox jumps over the lazy dog while the page fills its first column. ';
  let paragraphs = 0;
  for (; paragraphs < 40;) {
    await call('canvas.write', { markdown: 'Drag para ' + (++paragraphs) + '. ' + words.repeat(2) });
    await settled();
    const filled = await js(`document.querySelectorAll('#canvas > .column[data-column="2"] > .block').length`);
    if (filled >= 3) break;
  }
  while ((await call('page.list', {})).length < 2) {
    assert.ok(paragraphs < 200, 'the text never took a second page');
    await call('canvas.write', { markdown: 'Drag para ' + (++paragraphs) + '. ' + words.repeat(2) });
    // (The host takes the window's pages from a report of the revision it has.)
    await wait(async () => (await call('canvas.geometry', {})).measured === true);
  }
  // Each write shows where it wrote (an effect, which turns the window): they are all done
  // before the view is turned back to page 1.
  await pause(1500);
  await settled();
  await call('page.show', { number: 1 });
  const pageButton = (number) => `document.querySelector('#pages ol button[data-page="${number}"]')`;
  await wait(() => js(`document.querySelectorAll('#pages ol button[data-page]').length >= 2 && document.querySelector('#pages [aria-current=page]')?.dataset.page === '1'`));
  await settled();
  // The text of the chapter, in order.
  const order = async () => (await doc()).blocks.map(text).filter(Boolean);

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
  const movingId = await js(`(${firstBlock})().dataset.blockId`);
  const moved = await ctrlDrag(await at(firstBlock), { x: target.x, y: target.top + 3 });
  assert.deepEqual(moved, { dragging: true, drop: true }, JSON.stringify(await js(`({ log: window.__log, cls: document.body.className, focus: document.hasFocus() })`)));
  // (Where it lands is in the order: the column it shows in is the layout's.)
  assert.equal(lastPreview?.id, movingId, 'before it was let go, the page showed the block where it lands');
  await wait(async () => { const list = await order(); return list.findIndex((line) => line.startsWith('Drag para 1.')) === list.findIndex((line) => line.startsWith(goesBefore)) - 1; });
  await settled();
  assert.equal(await js(`document.getElementById('canvas').dataset.preview`), 'false', 'let go, the page is the page as it is');
  console.log('PASS Ctrl-dragging a block lays the page out as it would be while it is dragged, and puts it between the blocks of another column, saved');

  // ---------- a block onto a page number ----------
  // To the end of what that page shows: page 2 is the last, so the end of the chapter.
  const anyBlock = `() => [...document.querySelectorAll('#canvas .block')].find(node => node.textContent.startsWith('Drag para 2.'))`;
  await ctrlDrag(await at(anyBlock), () => at(`() => ${pageButton(2)}`));
  await wait(async () => (await order()).at(-1).startsWith('Drag para 2.'));
  assert.equal(await js(`document.querySelector('#pages [aria-current=page]')?.dataset.page`), '1', 'the view stays on its page');
  console.log('PASS Ctrl-dragging a block onto a page number moves it to that page');

  // ---------- what comes with a block: a heading's part, nested list items, a selection; Alt: alone ----------
  // In a chapter of their own, so they are all on one page with nothing else on it.
  const dragChapter = (await doc()).chapterId;
  await call('chapter.create', { title: 'Drag sections' });
  await wait(() => js(`document.getElementById('chapter').textContent === 'Drag sections'`));
  const sectionsChapter = (await doc()).chapterId;
  await call('canvas.write', { markdown: '## Alpha\n\nalpha one\n\nalpha two\n\n## Beta\n\nbeta one\n\n- item a\n  - item a1\n- item b' });
  await settled();
  const lines = async () => (await doc()).blocks.map(text).filter(Boolean);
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

  // ---------- a block that spans the page is moved like any other, and others are dropped around it ----------
  // Nothing about where a block stands is kept: dragged, only the order changes, and the layout
  // puts it at the first place it fits. Alpha is made as wide as the page.
  {
    const marked = await doc();
    const { book: _b, chapters: _c, bookId: _id, chapterId: shownChapter, locked: _l, ...rest } = marked;
    await call('canvas.save', { baseRevision: marked.revision, canvas: { ...rest, chapterId: shownChapter,
      blocks: marked.blocks.map((block) => text(block) === 'Alpha' ? { ...block, span: 2 } : block) } });
    await wait(() => js(`(${blockOf('Alpha')})()?.dataset.wide === 'true'`));
    await settled();
    // To the top: dropped above the first paragraph of the first column.
    const top = await at(blockOf('alpha one'));
    await ctrlDrag(await at(blockOf('Alpha')), { x: top.left + 20, y: top.top + 2 });
    await wait(async () => (await lines()).join() === 'Alpha,alpha one,alpha two,beta one,item b,item a,item a1,Beta');
    await wait(() => js(`(${blockOf('Alpha')})()?.dataset.wide === 'true'`));
    await settled();
    assert.equal((await doc()).blocks.find((block) => text(block) === 'Alpha').span, 2, 'it still spans the page');
    // Above it: a drop at the top of its place in a column goes before it.
    const wide = await at(blockOf('Alpha'));
    await ctrlDrag(await at(blockOf('Beta')), { x: wide.left + 20, y: wide.top + 2 });
    await wait(async () => (await lines()).join() === 'Beta,Alpha,alpha one,alpha two,beta one,item b,item a,item a1');
    await settled();
    // Below it, in the second column: after it, before the text that column holds.
    const under = await at(blockOf('Alpha'));
    await ctrlDrag(await at(blockOf('Beta')), { x: under.right - 20, y: under.bottom + 4 });
    await wait(async () => { const list = (await lines()).join(); return list.startsWith('Alpha,') && list.indexOf('Beta') > 0; });
    const stored = (await doc()).blocks;
    assert.ok(stored.every((block) => block.column === undefined && block.top === undefined), 'no place is stored: ' + JSON.stringify(stored.map((block) => [text(block), block.column, block.top])));
    console.log('PASS a block that spans the page is Ctrl-dragged to another place like any block, and blocks are dropped before and after it; only the order is kept');
  }
  await call('chapter.open', { chapterId: dragChapter });
  await wait(() => js(`document.getElementById('chapter').textContent === 'Drag checks'`));
  await call('page.show', { number: 1 });
  await wait(() => js(`document.querySelector('#pages [aria-current=page]')?.dataset.page === '1'`));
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
  assert.equal(lastPreview?.id, created.panelId, 'before it was let go, the page showed the panel where it lands');
  // It is a box in the text now: right after the paragraph it was dropped at, in whichever
  // column that paragraph is once the text has closed up where the panel was. No column or
  // height is kept.
  await wait(async () => {
    const placement = (await doc()).panels.find((panel) => panel.id === created.panelId)?.placement;
    if (placement?.flow !== 'after') return false;
    return js(`(() => { const node = document.querySelector('.panel[data-panel-id="${created.panelId}"]'); let before = node?.previousElementSibling; while (before && !before.dataset.blockId && !before.dataset.panelId) before = before.previousElementSibling;
      return before ? before.dataset.blockId === ${JSON.stringify(placement.blockId)} : true; })()`);
  });
  const dropped = (await doc()).panels.find((panel) => panel.id === created.panelId).placement;
  assert.ok(['column', 'top', 'starts'].every((key) => !(key in dropped)), 'no place in a column is kept: ' + JSON.stringify(dropped));
  assert.equal(frameOf(), frame, 'the widget\'s frame was moved, not reloaded');
  assert.equal(await frame.executeJavaScript('document.querySelector("#out").textContent', true), started, 'its script did not start over');
  // Onto page 2: anchored to the block that page begins with.
  const pageTwoStart = await js(`${pageButton(2)}.dataset.start`);
  await ctrlDrag(await head(), () => at(`() => ${pageButton(2)}`));
  await wait(async () => (await doc()).panels.find((panel) => panel.id === created.panelId)?.placement.blockId === pageTwoStart);
  assert.equal(await js(`document.querySelector('#pages [aria-current=page]')?.dataset.page`), '1', 'the view stays on its page');
  console.log('PASS Ctrl-dragging a panel by its header moves it to another place in the text (its frame kept running) and onto a page number');

  // ---------- pages reordered in the strip ----------
  // Page 1 dragged after page 2: the text page 1 showed goes after the text of page 2.
  const firstPage = await js(`(() => { const b = ${pageButton(1)}; return { start: b.dataset.start, next: b.dataset.next }; })()`);
  const all = async () => (await doc()).blocks.map((block) => block.id);
  const pageOneIds = (await all()).slice((await all()).indexOf(firstPage.start), (await all()).indexOf(firstPage.next));
  await ctrlDrag(await at(`() => ${pageButton(1)}`),
    () => at(`() => { const b = ${pageButton(2)}; return { getBoundingClientRect: () => { const r = b.getBoundingClientRect(); return { x: r.right - 2, y: r.y, width: 2, height: r.height, top: r.top, bottom: r.bottom, left: r.right - 2, right: r.right }; } }; }`));
  await wait(async () => { const ids = await all(); return ids[0] === firstPage.next && ids.indexOf(pageOneIds[0]) > ids.indexOf(firstPage.next); });
  const reordered = await order();
  console.log('PASS Ctrl-dragging a page number moves the text that page shows after the page it is dropped beside');

  // ---------- everything moved is there after a reload ----------
  window.reload();
  await wait(() => js(`!!document.querySelector('#pages ol button[data-page]') && document.getElementById('chapter').textContent === 'Drag checks'`).catch(() => false));
  const reread = await doc();
  assert.deepEqual(reread.blocks.map(text).filter(Boolean), reordered);
  assert.equal(reread.panels.find((panel) => panel.id === created.panelId).placement.blockId, pageTwoStart);
  assert.deepEqual((await titles()).slice(0, 1), ['Drag checks']);
  console.log('PASS what was dragged is where it was dropped after a reload');

  // ---------- a block dropped in a column the page's text has not reached goes after its text ----------
  {
    // Four columns to a page: a short last page leaves the right half of its canvas empty.
    const set = await call('workspace.config', {});
    await call('workspace.configure', { columns: 4 });
    // The short chapter: its text is all on the left of the canvas.
    await call('chapter.open', { chapterId: sectionsChapter });
    await wait(() => js(`document.getElementById('chapter').textContent === 'Drag sections'`));
    const pages = await call('page.list', {});
    await call('page.show', { number: pages.length });
    await wait(() => js(`document.querySelector('#pages [aria-current=page]')?.dataset.page === '${pages.length}'`));
    await settled();
    // The canvas's columns that hold nothing, right of the last column that holds a block or a panel.
    const beyond = await js(`(() => { const all = [...document.querySelectorAll('#canvas > .column')]; const used = all.findLastIndex(c => c.querySelector(':scope > .block, :scope > .panel'));
      return all.length >= 4 && used < 2 ? 3 : 0 })()`);
    const onPage = await js(`[...document.querySelectorAll('#canvas > .column > .block')].filter(n => n.textContent.trim()).map(n => n.dataset.blockId)`);
    // A paragraph, which moves alone (a heading would take its part of the text along).
    const kinds = new Map((await doc()).blocks.map((block) => [block.id, block.kind]));
    const moving = onPage.find((id) => kinds.get(id) === 'paragraph');
    if (!beyond || onPage.length < 2) console.log('SKIPPED (the page fills its canvas): a block dropped in an empty column goes after the page\'s text');
    else {
      const count = (await call('page.list', {})).length;
      const target = await at(`() => document.querySelector('#canvas > .column[data-column="${beyond}"]')`);
      const shown = await ctrlDrag(await at(`() => document.querySelector('#canvas .block[data-block-id="${moving}"]')`), { x: target.x, y: target.top + 80 });
      assert.deepEqual(shown, { dragging: true, drop: true }, 'the column takes the drop');
      await wait(async () => (await doc()).blocks.filter((block) => text(block)).at(-1)?.id === moving);
      assert.equal((await call('page.list', {})).length, count, 'no page is made');
      console.log('PASS a block Ctrl-dragged into an empty column of the canvas goes after the page\'s text');
    }
    // New page: a new canvas after the one showing (canvases.mjs). It begins on a fresh screen of
    // its own, numbered as a canvas in the footer; nothing is written until something is typed,
    // and what is typed stays on it, never flowing back onto the pages before.
    {
      const strip = () => js(`({ count: document.querySelectorAll('#pages ol button[data-page]').length, current: Number(document.querySelector('#pages [aria-current=page]')?.dataset.page),
        starts: document.querySelector('#pages [aria-current=page]')?.dataset.canvasStart === 'true', label: document.querySelector('#pages [aria-current=page]')?.textContent ?? null,
        canvases: document.querySelectorAll('#pages ol button[data-canvas-start]').length, editing: document.getElementById('canvas').dataset.editing === 'true' })`);
      const before = await strip();
      const blocks = (await doc()).blocks.length;
      // Left without writing, the new canvas is not kept.
      await js(`document.querySelector("#pages [aria-label='New page']").click()`);
      await wait(async () => (await strip()).editing);
      await wait(async () => (await strip()).count === before.count + 1);
      key('Escape');
      await wait(async () => !(await strip()).editing);
      await js(`document.querySelector('#pages ol button[data-page="1"]').click()`);
      await wait(async () => (await strip()).count === before.count);
      assert.equal((await doc()).blocks.length, blocks, 'an untouched new canvas writes nothing');
      // Written in, it is kept, on a page of its own.
      await js(`document.querySelector('#pages ol button[data-page="${before.count}"]').click()`);
      await wait(async () => (await strip()).current === before.count);
      await js(`document.querySelector("#pages [aria-label='New page']").click()`);
      await wait(async () => (await strip()).editing);
      await settled();
      const after = await strip();
      assert.equal(after.count, before.count + 1, 'a page is added even though the last one has room: ' + JSON.stringify({ before, after }));
      assert.deepEqual([after.current, after.starts, after.canvases, after.label], [before.count + 1, true, before.canvases + 1, String(before.canvases + 1)], 'the view is on the new canvas, numbered as one: ' + JSON.stringify(after));
      assert.equal((await doc()).blocks.length, blocks, 'nothing is written until something is typed');
      type('Typed on a new canvas');
      await wait(async () => (await doc()).blocks.some((block) => text(block) === 'Typed on a new canvas'));
      await settled();
      const typed = (await doc()).blocks.find((block) => text(block) === 'Typed on a new canvas');
      assert.ok(typeof typed.canvas === 'string' && typed.canvas.length, 'it is in a canvas of its own: ' + JSON.stringify(typed));
      assert.equal(await js(`[...document.querySelectorAll('#canvas .block')].some(n => n.textContent === 'Typed on a new canvas')`), true, 'it is on the page showing');
      const now = await strip();
      assert.deepEqual([now.count, now.current], [before.count + 1, before.count + 1], 'it stays on its own page, which is still the one showing');
      key('Escape');
      await wait(() => js(`document.querySelector('#canvas').dataset.editing !== 'true'`));
      // The host counts it as a page of its own too.
      await wait(async () => (await call('page.list', {})).length === before.count + 1);
      console.log('PASS New page makes a new canvas on a page of its own (not kept if nothing is written); what is typed stays there');
    }
    await call('workspace.configure', { columns: set.columns, autoColumns: set.autoColumns !== false });
    await call('chapter.open', { chapterId: dragChapter });
    await wait(() => js(`document.getElementById('chapter').textContent === 'Drag checks'`));
  }

  // ---------- the chapter deleted, with the terminal on it stopped ----------
  const { sessionId } = await call('terminal.open', {});
  const withTerminal = await doc();
  withTerminal.panels.push({ id: 'panel.terminal.' + sessionId, kind: 'terminal', config: { sessionId, interactive: true }, placement: { kind: 'page', column: 2, top: 0 } });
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
  assert.ok(!(await call('widget.list', {})).some((widget) => widget.title === 'Drag frame'), 'its widget went with it');
  await wait(() => js(`document.getElementById('chapter').textContent !== 'Drag checks'`));
  console.log('PASS a chapter deleted from its right-click menu, after a confirmation naming it and its pages; its terminal was stopped');
  await call('chapter.delete', { chapterId: sectionsChapter });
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
