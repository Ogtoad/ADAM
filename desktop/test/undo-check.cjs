// Real-app check of undo and redo (canvas/editing/history.mjs), driven by the window's own mouse and
// keyboard (sendInputEvent): text typed into a block, a word coloured from the right-click menu,
// Ctrl+Z (the colour goes, the text stays), Ctrl+Z (the typing goes), Ctrl+Shift+Z twice (both
// back, with the selection), an agent's write in between that the undo leaves alone, a block
// Ctrl-dragged and the drag undone, a panel closed and brought back, a step refused because an
// agent changed the same block since, and after a reload nothing left to undo, with the document
// as it was saved. It works in a chapter of its own, deleted again at the end, so it can run again
// on the same state.
const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const { MOD, MOD_KEY } = require('./mod.cjs');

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

// Ctrl-drag the block at `from` so that its top lands a little under the bottom of `below`.
async function dragBelow(contents, from, below) {
  const send = event => contents.sendInputEvent(event);
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  send({ type: 'mouseMove', x: from.x, y: from.y, modifiers: [MOD] });
  send({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  await pause(60);
  const to = { x: from.x, y: from.y + (below.bottom - from.top) + 24 };
  for (let i = 1; i <= 10; i++) {
    send({ type: 'mouseMove', x: Math.round(from.x + (to.x - from.x) * i / 10), y: Math.round(from.y + (to.y - from.y) * i / 10), button: 'left', modifiers: [MOD, 'leftButtonDown'] });
    await pause(25);
  }
  send({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  send({ type: 'keyUp', keyCode: MOD_KEY });
}

async function verifyUndo({ window, call }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  const text = (block) => block.runs.map((run) => run.text).join('');
  const doc = () => call('canvas.read', {});
  const page = doc;
  // The text in reading order: the page's blocks top to bottom, then left to right.
  const { readingOrder } = await import('../canvas/blocks/nodes.mjs');
  const lines = async () => { const d = await page(); return readingOrder(d.nodes.filter((node) => node.page === d.pageId)).flatMap((node) => d.blocks.filter((block) => block.node === node.id)).map(text).filter(Boolean); };
  const at = (finder) => js(`(()=>{const node=(${finder})(); if(!node) return null; const r=node.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), top: Math.round(r.top), bottom: Math.round(r.bottom) }})()`);
  const click = (point, { button = 'left', count = 1, modifiers = [] } = {}) => {
    send({ type: 'mouseMove', x: point.x, y: point.y, modifiers });
    for (let n = 1; n <= count; n++) {
      send({ type: 'mouseDown', x: point.x, y: point.y, button, clickCount: n, modifiers });
      send({ type: 'mouseUp', x: point.x, y: point.y, button, clickCount: n, modifiers });
    }
  };
  const type = (value) => { for (const keyCode of value) send({ type: 'char', keyCode }); };
  const key = (keyCode, modifiers = []) => { send({ type: 'keyDown', keyCode, modifiers }); send({ type: 'keyUp', keyCode, modifiers }); };
  const undo = () => key('z', [MOD]);
  const redo = () => key('Z', [MOD, 'shift']);
  const blockWith = (start) => `() => [...document.querySelectorAll('#canvas .block')].find(node => node.textContent.startsWith(${JSON.stringify(start)}))`;
  const entry = (start) => `[...document.querySelectorAll('#context button')].find(node => node.firstChild?.textContent?.startsWith(${JSON.stringify(start)}))`;
  const menuEntry = (start) => js(`(()=>{ const node=${entry(start)}; return node && !document.getElementById('context').hidden ? { label: node.firstChild.textContent, disabled: node.disabled } : null })()`);
  // The window has the document's revision on screen: what it shows is what was read.
  const settled = () => wait(async () => (await call('canvas.geometry', {})).measured === true);

  contents.focus();
  const chapter = await call('chapter.create', { title: 'Undo check' });
  await wait(() => js(`document.getElementById('chapter').textContent === 'Undo check'`).catch(() => false));
  await settled();

  // ---------- typing, then a colour from the menu ----------
  // A new chapter has no block: New ▸ Text makes one, sized by the pointer and set with a click.
  const bare = await js(`(()=>{ const r=document.getElementById('canvas').getBoundingClientRect(); return { x: Math.round(r.left + r.width * 0.1), y: Math.round(r.top + r.height * 0.1) } })()`);
  await require('./new-text.cjs').newText({ send, js, wait }, bare, { x: bare.x + 240, y: bare.y + 48 });
  type('Hello undo world');
  await wait(async () => (await lines()).includes('Hello undo world'));
  const select = () => js(`(()=>{
    const block=(${blockWith('Hello undo')})(); const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT); let node
    while((node=walker.nextNode())&&!node.nodeValue.includes('undo'));
    const from=node.nodeValue.indexOf('undo'); const range=document.createRange(); range.setStart(node,from); range.setEnd(node,from+4)
    getSelection().removeAllRanges(); getSelection().addRange(range)
    const box=range.getBoundingClientRect(); return { x: Math.round(box.x+box.width/2), y: Math.round(box.y+box.height/2) }
  })()`);
  const word = await select();
  click(word, { button: 'right' });
  const swatch = await wait(() => at(`() => !document.getElementById('context').hidden && document.querySelector('#context .swatch[title="Blue"]')`));
  click(swatch);
  const runs = async () => (await page()).blocks.find((block) => text(block) === 'Hello undo world')?.runs ?? [];
  await wait(async () => (await runs()).some((run) => run.text === 'undo' && run.color === 'blue'));

  // ---------- an agent writes meanwhile ----------
  await call('canvas.write', { markdown: 'Agent line between', x: -0.4, y: -0.1, width: 0.3 });   // (under the typed block)
  await wait(() => at(blockWith('Agent line between')));
  // The page menu names what Ctrl+Z would undo; nothing can be redone yet.
  click(await select(), { button: 'right' });
  await wait(() => menuEntry('Undo'));
  assert.deepEqual(await menuEntry('Undo'), { label: 'Undo text colour', disabled: false });
  assert.deepEqual(await menuEntry('Redo'), { label: 'Redo', disabled: true });
  key('Escape');
  await wait(() => js(`document.getElementById('context').hidden`));
  await select();

  // ---------- Ctrl+Z: the colour goes, the text stays; Ctrl+Z: the typing goes ----------
  undo();
  await wait(async () => { const now = await runs(); return now.length && now.every((run) => !run.color); });
  // The selection is put back when the page has been drawn again, a moment after the save.
  await wait(() => js(`getSelection().toString() === 'undo'`), 5000).catch(async () => assert.equal(await js('getSelection().toString()'), 'undo', 'the coloured word is selected again'));
  assert.ok((await lines()).includes('Agent line between'), 'the agent\'s line is left alone');
  undo();
  await wait(async () => !(await lines()).some((line) => line.startsWith('Hello')));
  assert.deepEqual(await lines(), ['Agent line between'], 'only the typing went');
  redo();
  await wait(async () => (await lines()).includes('Hello undo world'));
  redo();
  await wait(async () => (await runs()).some((run) => run.text === 'undo' && run.color === 'blue'));
  // The selection is put back when the page has been drawn again, a moment after the save.
  await wait(() => js(`getSelection().toString() === 'undo'`), 5000).catch(async () => assert.equal(await js('getSelection().toString()'), 'undo', 'the redone colour is selected'));
  assert.deepEqual(await lines(), ['Hello undo world', 'Agent line between']);
  console.log('PASS undo: Ctrl+Z took the colour, then the typing; Ctrl+Shift+Z put both back with the selection; an agent\'s write in between was left alone');

  // ---------- a block dragged, and the drag undone ----------
  key('Escape');
  await wait(() => js(`document.querySelector('#canvas').dataset.editing === 'false'`));
  const from = await at(blockWith('Hello undo'));
  const below = await at(blockWith('Agent line between'));
  await dragBelow(contents, from, below);
  await wait(async () => JSON.stringify(await lines()) === JSON.stringify(['Agent line between', 'Hello undo world']));
  await pause(300);
  undo();
  await wait(async () => JSON.stringify(await lines()) === JSON.stringify(['Hello undo world', 'Agent line between']));
  redo();
  await wait(async () => JSON.stringify(await lines()) === JSON.stringify(['Agent line between', 'Hello undo world']));
  undo();
  await wait(async () => JSON.stringify(await lines()) === JSON.stringify(['Hello undo world', 'Agent line between']));
  console.log('PASS undo: a Ctrl-dragged block goes back with Ctrl+Z and moves again with Ctrl+Shift+Z');

  // ---------- a panel closed and brought back ----------
  const created = await call('widget.create', { title: 'Undo frame', panelId: 'panel.widget.undocheck', place: { x: 0.1, y: -0.2, width: 0.3 }, spec: { elements: [{ kind: 'html', html: '<p class="h-text">Undo me</p>' }] } });
  // (A widget on a page is a block of it: its place is its node's.)
  const widget = state => state.panels.some(panel => panel.id === created.panelId) && state.nodes.find(node => node.id === created.panelId);
  const box = node => node && { page: node.page, x: node.x, y: node.y, width: node.width };
  const initial = await wait(async () => box(widget(await doc())));
  const close = `() => document.querySelector('.panel[data-panel-id="${created.panelId}"] .panel-tools button[aria-label="Close panel"]')`;
  // Once the window has measured it, the placement is still the one it was made with.
  const placed = await wait(async () => {
    const current = await doc();
    const geometry = await call('canvas.geometry', {});
    const placement = box(widget(current));
    return placement && geometry.measured && geometry.revision === current.revision && placement;
  });
  assert.deepEqual(placed, initial, 'measurement keeps the place it was put');
  const before = await wait(() => at(close));
  click(before);
  await wait(async () => !widget(await doc()));
  await pause(300);
  undo();
  const restored = await wait(async () => {
    const placement = box(widget(await doc()));
    return isDeepStrictEqual(placement, placed) && placement;
  }).catch(async error => {
    throw Error(error.message + ' ' + JSON.stringify({
      viewport: await js('[innerWidth, innerHeight]'), initial, expected: placed, restored: box(widget(await doc())),
    }));
  });
  const after = await wait(() => at(close));
  assert(Math.abs(after.x - before.x) <= 1 && Math.abs(after.y - before.y) <= 1,
    'undo restores the visible widget position: ' + JSON.stringify({ before, after }));
  console.log('PASS undo: a panel closed from its × comes back with Ctrl+Z, where it was ' +
    JSON.stringify({ viewport: await js('[innerWidth, innerHeight]'), ...restored }));

  // ---------- an agent changes the block the step touched: the undo is refused ----------
  click(await at(blockWith('Hello undo')), { count: 2 });
  await wait(() => js(`document.querySelector('#canvas').dataset.editing === 'true'`));
  await js(`(()=>{ const block=(${blockWith('Hello undo')})(); const s=getSelection(); const r=document.createRange(); r.selectNodeContents(block); r.collapse(false); s.removeAllRanges(); s.addRange(r) })()`);
  type('!');
  await wait(async () => (await lines()).includes('Hello undo world!'));
  const mine = (await page()).blocks.find((block) => text(block) === 'Hello undo world!');
  await call('canvas.write', { markdown: 'Rewritten by the agent', replace: mine.id });
  await wait(() => at(blockWith('Rewritten by the agent')));
  undo();
  await wait(() => js(`document.getElementById('message').textContent.startsWith('Could not undo typing')`));
  await pause(400);
  assert.deepEqual(await lines(), ['Rewritten by the agent', 'Agent line between'], 'the agent\'s change stays');
  console.log('PASS undo: a step whose block an agent rewrote since is refused with a notice, and the agent\'s text stays');

  // ---------- after a reload: what was saved, and nothing to undo ----------
  const saved = await lines();
  // The page asked for is the new one: until the reload has loaded, the old page still answers,
  // and a Ctrl+Z sent to it would undo a step there instead.
  await new Promise((resolve) => { contents.once('did-finish-load', resolve); window.reload(); });
  await wait(() => js(`document.getElementById('chapter')?.textContent === 'Undo check' && !!document.querySelector('#canvas .block')`).catch(() => false));
  assert.deepEqual(await lines(), saved);
  contents.focus();
  const revision = (await doc()).revision;
  // Pressed until the window answers: the page is drawn before the window has finished starting
  // (its keys are installed last), and a key sent in between reaches nothing. With nothing to
  // undo a second press changes nothing either.
  await wait(async () => { undo(); await pause(250); return js(`document.getElementById('message').textContent === 'Nothing to undo'`); })
    .catch(async (error) => { throw Error(error.message + ' — the status line said ' + JSON.stringify(await js(`document.getElementById('message').textContent`).catch(() => null))); });
  click(await at(blockWith('Agent line between')), { button: 'right' });
  await wait(() => menuEntry('Undo'));
  assert.deepEqual(await menuEntry('Undo'), { label: 'Undo', disabled: true });
  key('Escape');
  assert.equal((await doc()).revision, revision, 'nothing was saved');
  console.log('PASS undo: after a reload the document is as saved and there is nothing to undo (the stack is kept in memory)');

  await call('chapter.delete', { chapterId: chapter.chapterId });
  await wait(() => js(`document.getElementById('chapter').textContent !== 'Undo check'`));
}

module.exports = { dragBelow, verifyUndo };
