// Real-app check for a block that spans both columns of its page: made so by dragging its handle
// with the layout key held, laid out with the text before it level in two columns above it and
// the text after it in two columns beneath, undone and redone, crossed by the caret with the
// arrow keys, and made one column wide again from the page menu's operation.
const assert = require('node:assert/strict');
const { MOD, MOD_KEY } = require('./mod.cjs');

async function wait(check, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw Error('Timed out waiting for ' + check.toString().slice(0, 200));
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function verifySpanning({ window, call }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  window.focus();
  contents.focus();
  await wait(() => js('document.hasFocus()'));
  let size = '';
  await wait(async () => { const now = await js('innerWidth + "x" + innerHeight'); const settled = now === size; size = now; if (!settled) await pause(400); return settled; });
  const config = await call('workspace.config', {});
  if (config.columns < 2) await call('workspace.configure', { columns: 2 });
  const before = (await call('canvas.read', {})).pageId;
  const { pageId } = await call('page.new', {});
  const line = 'The page sets this sentence in its column, and then one more like it. ';
  await call('canvas.write', { pageId, markdown: ['# A title', 'One. ' + line.repeat(3), 'Two. ' + line.repeat(3), 'Across both.', 'Four. ' + line.repeat(2), 'Five. ' + line.repeat(2)].join('\n\n') });
  await wait(async () => (await js(`document.getElementById('canvas').dataset.pageId`)) === pageId);
  const blocksOf = async () => (await call('canvas.read', {})).pages.find((page) => page.id === pageId).blocks;
  const ids = (await blocksOf()).filter((block) => block.runs.some((run) => run.text)).map((block) => block.id);
  assert.equal(ids.length, 6, 'the page has the six blocks written');
  const [title, one, two, across, four, five] = ids;
  const spanOf = async (id) => (await blocksOf()).find((block) => block.id === id)?.span;
  // Where each block is: its box on the screen and the column of its page it is in (0: laid over
  // the columns). The view may show the page beside another: `view` is the view's own column.
  const laid = () => js(`(()=>{ const out={}; for (const id of ${JSON.stringify(ids)}) { const n=document.querySelector('#canvas .block[data-block-id="'+id+'"]'); if(!n) continue; const r=n.getBoundingClientRect();
    out[id]={ left:r.left, right:r.right, top:r.top, bottom:r.bottom, view: Number(n.parentElement.dataset.column)||0, column: n.parentElement.dataset.column ? (Number(n.parentElement.dataset.column) - 1) % 2 + 1 : 0 } } return out })()`);
  let base = 0;   // the view's columns before the page's own
  const columns = () => js(`[...document.querySelectorAll('#canvas > .column')].slice(${base}, ${base} + 2).map(n => { const r = n.getBoundingClientRect(); return { left: r.left, right: r.right } })`);
  // The layout has settled when two looks at it are the same.
  const settled = async () => { let last = ''; await wait(async () => { const now = JSON.stringify(await laid()); const same = now === last; last = now; if (!same) await pause(300); return same; }); return JSON.parse(last); };
  const start = await settled();
  assert(ids.every((id) => start[id]?.column === 1), 'the text begins in the first column: ' + JSON.stringify(start));
  base = start[title].view - 1;

  // With the layout key held, the block under the pointer has a handle on its outer edge.
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  await wait(() => js(`document.body.classList.contains('layout-outlines')`));
  const centre = { x: Math.round((start[across].left + start[across].right) / 2), y: Math.round((start[across].top + start[across].bottom) / 2) };
  const handleAt = () => js(`(()=>{ const r=document.querySelector('.block-span-handle')?.getBoundingClientRect(); return r && r.width ? { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } : null })()`);
  const press = async (hover) => {
    for (let attempt = 0; ; attempt++) {
      send({ type: 'mouseMove', x: hover.x + 1, y: hover.y, modifiers: [MOD] });
      send({ type: 'mouseMove', x: hover.x, y: hover.y, modifiers: [MOD] });
      const grip = await wait(handleAt);
      send({ type: 'mouseMove', x: grip.x, y: grip.y, modifiers: [MOD] });
      send({ type: 'mouseDown', x: grip.x, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
      await pause(120);
      if (await js(`document.body.classList.contains('resizing')`)) return grip;
      send({ type: 'mouseUp', x: grip.x, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
      assert(attempt < 10, 'the block\'s handle could not be pressed');
      await pause(300);
    }
  };
  const drag = async (grip, to, says) => {
    const step = to > grip.x ? 40 : -40;
    for (let x = grip.x; step > 0 ? x <= to : x >= to; x += step) send({ type: 'mouseMove', x, y: grip.y, button: 'left', modifiers: ['leftButtonDown', MOD] });
    send({ type: 'mouseMove', x: to, y: grip.y, button: 'left', modifiers: ['leftButtonDown', MOD] });
    await wait(() => js(`document.querySelector('.span-ghost')?.textContent === ${JSON.stringify(says)}`));
    send({ type: 'mouseUp', x: to, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  };
  let grip = await press(centre);
  let cols = await columns();
  await drag(grip, Math.round(cols[1].right - 20), 'Both columns');
  send({ type: 'keyUp', keyCode: MOD_KEY });
  await wait(async () => (await spanOf(across)) === 2);
  await wait(async () => (await laid())[across]?.column === 0);
  let now = await settled();
  cols = await columns();
  const wide = now[across];
  assert(Math.abs(wide.left - cols[0].left) <= 2 && Math.abs(wide.right - cols[1].right) <= 2, 'it is as wide as the page: ' + JSON.stringify({ wide, cols }));
  // The text before it is above it, in both columns and about level; the text after it beneath.
  for (const id of [title, one, two]) assert(now[id].bottom <= wide.top + 1, 'what comes before it is above it: ' + JSON.stringify(now));
  for (const id of [four, five]) assert(now[id].top >= wide.bottom - 1, 'what comes after it is beneath it: ' + JSON.stringify(now));
  assert.equal(now[title].column, 1);
  assert.equal(now[two].column, 2, 'the text above it is spread over both columns: ' + JSON.stringify(now));
  assert.equal(now[four].column, 1, 'the text after it begins in the first column again');
  const tallest = Math.max(...[title, one, two].map((id) => now[id].bottom - now[id].top));
  const feet = [1, 2].map((column) => Math.max(...[title, one, two].filter((id) => now[id].column === column).map((id) => now[id].bottom)));
  assert(Math.abs(feet[0] - feet[1]) <= tallest, 'the columns above it end about level: ' + JSON.stringify({ feet, tallest }));
  console.log('PASS a block dragged by its handle over the other column spans the page: the text before it is level in two columns above it, the text after it goes on beneath');
  if (process.env.ADAM_SHOTS) require('node:fs').writeFileSync(require('node:path').join(process.env.ADAM_SHOTS, 'spanning.png'), (await contents.capturePage()).toPNG());

  // The change is the user's: undone and redone.
  await js(`document.getElementById('canvas').focus()`);
  send({ type: 'keyDown', keyCode: 'z', modifiers: [MOD] }); send({ type: 'keyUp', keyCode: 'z', modifiers: [MOD] });
  await wait(async () => (await spanOf(across)) === undefined);
  await wait(async () => (await laid())[across]?.column === 1);
  send({ type: 'keyDown', keyCode: 'Z', modifiers: [MOD, 'shift'] }); send({ type: 'keyUp', keyCode: 'Z', modifiers: [MOD, 'shift'] });
  await wait(async () => (await spanOf(across)) === 2);
  now = await settled();
  assert.equal(now[across].column, 0);
  console.log('PASS spanning is undone and redone');

  // The caret goes down from it into the text after it, and up from it into the text before.
  const caretIn = () => js(`getSelection().anchorNode?.parentElement?.closest('.block')?.dataset.blockId ?? (getSelection().anchorNode?.dataset?.blockId ?? null)`);
  const middle = { x: Math.round(now[across].left + 30), y: Math.round((now[across].top + now[across].bottom) / 2) };
  send({ type: 'mouseMove', x: middle.x, y: middle.y });
  for (const clickCount of [1, 2]) { send({ type: 'mouseDown', x: middle.x, y: middle.y, button: 'left', clickCount }); send({ type: 'mouseUp', x: middle.x, y: middle.y, button: 'left', clickCount }); }
  await wait(async () => (await caretIn()) === across);
  await wait(() => js('document.querySelector("#canvas").dataset.editing === "true"'));
  // An arrow crosses the span from the block's first or last painted line. A double-click
  // can leave a word selected, and wrapping can place the click on any line of the block.
  const caretAtEdge = (id, end) => js(`(() => {
    const node = document.querySelector('#canvas [data-block-id="' + ${JSON.stringify(id)} + '"]');
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const text = ${end} ? walker.lastChild() : walker.firstChild();
    const selection = getSelection();
    selection.collapse(text, ${end} ? text.length : 0);
  })()`);
  const key = (keyCode) => { send({ type: 'keyDown', keyCode }); send({ type: 'keyUp', keyCode }); };
  await caretAtEdge(across, true);
  key('Down');
  await wait(async () => (await caretIn()) === four);
  await caretAtEdge(four, false);
  key('Up');
  await wait(async () => (await caretIn()) === across);
  await caretAtEdge(across, false);
  key('Up');
  await wait(async () => (await caretIn()) === two);
  await caretAtEdge(two, true);
  key('Down');
  await wait(async () => (await caretIn()) === across);
  key('Escape');
  console.log('PASS the caret crosses a spanning block with the arrow keys, in the order of the text');

  // Dragged back to one column, it is in the flow of the text again.
  now = await settled();
  cols = await columns();
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  await wait(() => js(`document.body.classList.contains('layout-outlines')`));
  grip = await press({ x: Math.round(now[across].left + 60), y: Math.round((now[across].top + now[across].bottom) / 2) });
  await drag(grip, Math.round(cols[0].right - 20), 'One column');
  send({ type: 'keyUp', keyCode: MOD_KEY });
  await wait(async () => (await spanOf(across)) === undefined);
  await wait(async () => (await laid())[across]?.column === 1);
  now = await settled();
  assert(ids.every((id) => now[id].column === 1), 'the text is in the first column again: ' + JSON.stringify(now));
  console.log('PASS dragged back, it is one column wide and in the flow again');
  // The checks after this one count on which pages stand side by side in the view (two to a
  // view of four columns): this one leaves an even number of pages behind, its own and a blank.
  const blank = (await call('page.new', {})).pageId;
  // A paragraph taller than a column is not cut off at the column's foot: it is set in two
  // columns across its page, half in each. Shorter again, it is in one column.
  await call('canvas.write', { pageId: blank, markdown: 'Tall. ' + line.repeat(64) });
  await wait(async () => (await js(`document.getElementById('canvas').dataset.pageId`)) === blank);
  const tallNow = () => js(`(()=>{ const n=[...document.querySelectorAll('#canvas .block')].find(x => x.textContent.startsWith('Tall. ')); if(!n) return null; const col=n.dataset.halved ? [...document.querySelectorAll('#canvas > .column')].filter(c => c.querySelector('.panel-space[data-space-for="'+n.dataset.blockId+'"]')) : [n.closest('.column')];
    if (!col[0]) return null; const c=col.map(x=>x.getBoundingClientRect()); const range=document.createRange(); range.selectNodeContents(n); const parts=[...range.getClientRects()]; const mid = c.length > 1 ? (c[0].right + c[1].left) / 2 : Infinity;
    return { id: n.dataset.blockId, halved: n.dataset.halved === 'true', columns: c.length, inLeft: parts.some(p => p.right <= mid), inRight: parts.some(p => p.left >= mid), lowest: Math.round(Math.max(...parts.map(p => p.bottom))), foot: Math.round(c[0].bottom), left: Math.round(n.getBoundingClientRect().left), right: Math.round(n.getBoundingClientRect().right), edges: [Math.round(c[0].left), Math.round(c.at(-1).right)] } })()`);
  let rest = ''; await wait(async () => { const at = JSON.stringify(await tallNow()); const same = at === rest && at !== 'null'; rest = at; if (!same) await pause(300); return same; });
  const halves = JSON.parse(rest);
  assert(halves.halved && halves.columns === 2 && halves.inLeft && halves.inRight, 'it is set in both columns: ' + rest);
  assert(Math.abs(halves.left - halves.edges[0]) <= 30 && Math.abs(halves.right - halves.edges[1]) <= 30, 'across the page: ' + rest);
  assert(halves.lowest <= halves.foot + 1, 'none of it is past the foot of the page: ' + rest);
  await call('canvas.write', { replace: halves.id, markdown: 'Short again.' });
  await wait(async () => (await js(`document.querySelectorAll('#canvas .block[data-halved]').length`)) === 0);
  console.log('PASS a paragraph taller than a column is set in two columns across its page, half in each, and none of it is cut off');
  await call('page.show', { pageId: before }).catch(() => {});
}

module.exports = { verifySpanning };
