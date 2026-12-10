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
  const consoleErrors = [];
  contents.on('console-message', (event, level, message, line, source) => { const text = typeof level === 'object' ? level.message : message; const lvl = typeof level === 'object' ? level.level : level; if (lvl === 3 || lvl === 'error') consoleErrors.push(String(text).slice(0, 400) + ' @' + (typeof level === 'object' ? level.lineNumber : line)); });
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  window.focus();
  contents.focus();
  await wait(() => js('document.hasFocus()'));
  let size = '';
  await wait(async () => { const now = await js('innerWidth + "x" + innerHeight'); const settled = now === size; size = now; if (!settled) await pause(400); return settled; });
  const config = await call('workspace.config', {});
  if (config.columns < 2) await call('workspace.configure', { columns: 2 });
  // A chapter of its own, so nothing else in the book is laid out with it.
  const before = (await call('canvas.read', {})).chapterId;
  const own = (await call('chapter.create', { title: 'Spanning check' })).chapterId;
  const line = 'The page sets this sentence in its column, and then one more like it. ';
  await call('canvas.write', { markdown: ['# A title', 'One. ' + line.repeat(3), 'Two. ' + line.repeat(3), 'Across both.', 'Four. ' + line.repeat(2), 'Five. ' + line.repeat(2)].join('\n\n') });
  await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Spanning check' && (await js(`document.querySelectorAll('#canvas .block').length`)) > 2);
  const blocksOf = async () => (await call('canvas.read', {})).blocks;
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

  // With the layout key held, the block under the pointer is outlined, with a grip on each side.
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  await wait(() => js(`document.body.classList.contains('layout-outlines')`));
  const centre = { x: Math.round((start[across].left + start[across].right) / 2), y: Math.round((start[across].top + start[across].bottom) / 2) };
  const handleAt = () => js(`(()=>{ const g=document.querySelector('.edge-grip[data-side="end"]'); const r=g?.isConnected ? g.getBoundingClientRect() : null; return r && r.width ? { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + Math.min(20, r.height / 2)) } : null })()`);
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
      assert(attempt < 10, 'the block\'s side could not be pressed');
      await pause(300);
    }
  };
  const drag = async (grip, to, says) => {
    const step = to > grip.x ? 40 : -40;
    for (let x = grip.x; step > 0 ? x <= to : x >= to; x += step) send({ type: 'mouseMove', x, y: grip.y, button: 'left', modifiers: ['leftButtonDown', MOD] });
    send({ type: 'mouseMove', x: to, y: grip.y, button: 'left', modifiers: ['leftButtonDown', MOD] });
    // Before it is let go the label says the width and the page is laid out at it.
    await wait(() => js(`document.querySelector('.edge-readout:not([hidden])')?.textContent === ${JSON.stringify(says)}`));
    await wait(() => js(`document.getElementById('canvas').dataset.preview === 'true' && !!document.querySelector('#canvas [data-previewed="true"]')`));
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
  console.log('PASS a block whose side is dragged over the other column (laid out so while dragging) spans the page: the text before it is level in two columns above it, the text after it goes on beneath');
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
  // What the first part shows (to the end of its last line in view) and what the rest shows,
  // read from the page: together they are the paragraph, nothing left out and nothing twice.
  const continuity = (id) => js(`(()=>{
    const real = document.querySelector('#canvas .block[data-block-id="${id}"]'), echo = document.querySelector('#canvas .block-echo[data-echo-of="${id}"]');
    const head = real?.dataset.split === 'head' ? real : echo, tail = real?.dataset.split === 'tail' ? real : echo;
    if (!head || !tail || !head.isConnected || !tail.isConnected || echo?.hidden) return { why: 'parts', real: real?.dataset.split ?? null, echo: echo ? { split: echo.dataset.split ?? null, hidden: echo.hidden, connected: echo.isConnected } : null, columns: document.querySelectorAll('#canvas > .column').length };
    const k = head.getBoundingClientRect().width / head.offsetWidth;
    const line = parseFloat(getComputedStyle(real).lineHeight) * k;
    const offsetIn = (node, x, y) => { const at = document.caretPositionFromPoint(x, y); if (!at || !node.contains(at.offsetNode)) return null;
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT); let sum = 0; for (let text = walker.nextNode(); text; text = walker.nextNode()) { if (text === at.offsetNode) return sum + at.offset; sum += text.length; } return null; };
    const h = head.getBoundingClientRect();
    // The end of the first part's last line in view: the last character above its foot, found
    // from the characters' own boxes (nothing over the page is in the way).
    const texts = []; { const walker = document.createTreeWalker(head, NodeFilter.SHOW_TEXT); for (let text = walker.nextNode(); text; text = walker.nextNode()) texts.push(text); }
    const total = texts.reduce((sum, text) => sum + text.length, 0);
    const bottomAt = (index) => { let rest = index; for (const text of texts) { if (rest < text.length) { const range = document.createRange(); range.setStart(text, rest); range.setEnd(text, rest + 1); const rect = range.getClientRects()[0]; return rect ? rect.bottom : -Infinity; } rest -= text.length; } return Infinity; };
    let low = 0, high = total;
    while (low < high) { const mid = (low + high) >> 1; if (bottomAt(mid) <= h.bottom + 0.5) low = mid + 1; else high = mid; }
    const end = low;
    void offsetIn; void line;
    const flat = text => text.replace(/\\s+/g, '');
    const shownHead = head.textContent.slice(0, end);
    const hidden = tail.querySelector(':scope > .split-hidden');
    const shownTail = hidden ? tail.textContent.slice(hidden.textContent.length) : tail.textContent;
    const whole = real.textContent;
    return { joined: flat(shownHead + shownTail) === flat(whole), headLast: shownHead.slice(-24), tailFirst: shownTail.slice(0, 24), lengths: [shownHead.length, shownTail.length, whole.length] };
  })()`);
  // A paragraph that does not fit the foot of the first column is cut between two lines, and
  // goes on at the top of the second: the block's own node shows one part, a copy the other.
  // (In a chapter of its own, so it begins a page.)
  const tall = (await call('chapter.create', { title: 'Spanning tall' })).chapterId;
  await call('canvas.write', { markdown: 'Lead. ' + line.repeat(12) + '\n\nTall. ' + line.repeat(40) });
  await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Spanning tall');
  const cutNow = () => js(`(()=>{ const real=[...document.querySelectorAll('#canvas .block:not(.block-echo)')].find(x => x.textContent.startsWith('Tall. ')); if(!real) return null;
    const echo=document.querySelector('#canvas .block-echo[data-echo-of="'+real.dataset.blockId+'"]');
    const colOf = n => Number(n?.closest('.column')?.dataset.column);
    const head = real.dataset.split === 'head' ? real : echo, tail = real.dataset.split === 'tail' ? real : echo;
    return { id: real.dataset.blockId, split: real.dataset.split ?? null, echo: !!echo && !echo.hidden, headColumn: colOf(head), tailColumn: colOf(tail),
      cut: head ? Math.round(head.getBoundingClientRect().height) : null,
      headBottom: head ? Math.round(head.getBoundingClientRect().bottom) : null, foot: head ? Math.round(head.closest('.column').getBoundingClientRect().bottom) : null } })()`);
  let rest = ''; await wait(async () => { const at = JSON.stringify(await cutNow()); const same = at === rest && at !== 'null' && JSON.parse(at).split; rest = at; if (!same) await pause(300); return same; });
  const cut = JSON.parse(rest);
  assert(cut.split === 'head' && cut.echo && cut.headColumn % 2 === 1 && cut.tailColumn === cut.headColumn + 1, 'it starts in the first column and goes on in the second: ' + rest);
  assert(cut.headBottom <= cut.foot + 1, 'nothing of it is past the foot of the first column: ' + rest);
  let joined = null;
  await wait(async () => (joined = await continuity(cut.id))?.joined !== undefined).catch(() => {});
  assert(joined?.joined, 'the rest goes on where the first part ends: ' + JSON.stringify(joined));
  if (process.env.ADAM_SHOTS) require('node:fs').writeFileSync(require('node:path').join(process.env.ADAM_SHOTS, 'split-paragraph.png'), (await contents.capturePage()).toPNG());
  // A double click on the rest: the block's own node goes there, with the caret.
  const restAt = await js(`(()=>{ const n=document.querySelector('#canvas .block-echo[data-echo-of="${cut.id}"]'); const r=n.getBoundingClientRect(); const top=Math.max(r.top, n.closest('.column').getBoundingClientRect().top); return { x: Math.round(r.left + 40), y: Math.round(top + 12) } })()`);
  for (const clickCount of [1, 2]) {
    send({ type: 'mouseDown', x: restAt.x, y: restAt.y, button: 'left', clickCount });
    send({ type: 'mouseUp', x: restAt.x, y: restAt.y, button: 'left', clickCount });
  }
  await wait(async () => { const now = await cutNow(); return now?.split === 'tail' && now.tailColumn === cut.tailColumn; });
  await wait(() => js(`document.getElementById('canvas').dataset.editing === 'true' && getSelection().anchorNode?.parentElement?.closest('.block')?.dataset.blockId === ${JSON.stringify(cut.id)}`));
  send({ type: 'keyDown', keyCode: 'Escape' }); send({ type: 'keyUp', keyCode: 'Escape' });
  await call('canvas.write', { replace: cut.id, markdown: 'Short again.' });
  await wait(async () => (await js(`document.querySelectorAll('#canvas [data-split], #canvas .block-echo').length`)) === 0);
  console.log('PASS a paragraph that does not fit the foot of the first column is cut between lines and goes on at the top of the second; pressed there, it is written in there');
  // A paragraph that does not fit the foot of the page's last column goes on at the top of the
  // next page: the page it begins on holds it, and the next is named by the block after it.
  {
    const perColumn = await js(`(()=>{ const c=document.querySelector('#canvas > .column'); const b=document.querySelector('#canvas .block'); return Math.floor(c.clientHeight / parseFloat(getComputedStyle(b).lineHeight)); })()`);
    await call('canvas.write', { replace: cut.id, markdown: 'Filler. ' + line.repeat(Math.round(perColumn * 1.5)) + '\n\nCarried. ' + line.repeat(perColumn) + '\n\nAfter it.' });
    const carried = () => js(`(()=>{ const real=[...document.querySelectorAll('#canvas .block[data-block-id]')].find(n => n.textContent.startsWith('Carried. ')); const parts=real ? [real, ...document.querySelectorAll('#canvas .block-echo[data-echo-of="' + real.dataset.blockId + '"]')].filter(n => !n.hidden) : [];
      return parts.map(n => ({ real: n === real, split: n.dataset.split ?? null, column: Number(n.closest('.column')?.dataset.column), id: real?.dataset.blockId ?? n.dataset.echoOf })) })()`);
    let seen = ''; await wait(async () => { const at = JSON.stringify(await carried()); const same = at === seen && at.includes('"head"'); seen = at; if (!same) await pause(300); return same; });
    const parts = JSON.parse(seen);
    const head = parts.find((part) => part.split === 'head');
    assert(head && head.column % 2 === 0, 'it begins at the foot of the page\'s second column: ' + seen);
    const id = head.id;
    // Two pages side by side: the rest is at the top of the next page's first column, beside.
    const beside = async () => (await carried()).some((part) => part.split === 'tail' && part.column % 2 === 1);
    if ((await js(`document.querySelectorAll('#canvas > .column').length`)) >= 4) {
      await wait(beside);
      let joined = null;
      await wait(async () => (joined = await continuity(id))?.joined !== undefined).catch(() => {});
      assert(joined?.joined, 'on the next page it goes on where it ends on this one: ' + JSON.stringify(joined));
    }
    // One page in view: the next page is named by the block after it, and turned to, the rest is
    // at the top of its first column.
    const set = await call('workspace.config', {});
    await call('workspace.configure', { columns: 2, autoColumns: false });
    await wait(async () => (await js(`document.querySelectorAll('#canvas > .column').length`)) === 2);
    const doc = await call('canvas.read', {});
    const after = doc.blocks[doc.blocks.findIndex((block) => block.id === id) + 1].id;
    // Here the voice widget stands between the page's two columns and the text wraps around it:
    // a paragraph cut where its first part passes the widget goes on where that part ends too.
    const filler = doc.blocks.find((block) => block.runs?.[0]?.text.startsWith('Filler. ')).id;
    let wrapped = null;
    await wait(async () => { wrapped = await continuity(filler); return wrapped?.joined !== undefined; }).catch(() => {});
    if (process.env.ADAM_SHOTS) require('node:fs').writeFileSync(require('node:path').join(process.env.ADAM_SHOTS, 'cut-beside-voice.png'), (await contents.capturePage()).toPNG());
    if (wrapped?.joined !== undefined) assert(wrapped.joined, 'around the voice widget it goes on where it ends: ' + JSON.stringify(wrapped));
    else console.log('SKIPPED (the paragraph before is not cut in this window): a paragraph cut beside the voice widget');
    let pages = [];
    await wait(async () => (pages = await call('page.list', {})).some((page) => page.blockId === after)).catch((error) => {
      throw Error(error.message + ' the next page is named by the block after it: ' + JSON.stringify({ pages: pages.map((page) => [page.number, page.blockId]), id, after,
        blocks: doc.blocks.map((block) => [block.id.slice(0, 8), block.runs?.map((run) => run.text).join('').slice(0, 9)]) }) + ' ' + seen);
    }).catch(async (error) => {
      const g = await call('canvas.geometry', {});
      throw Error(error.message + ' console: ' + JSON.stringify(consoleErrors.slice(-5)) + ' geometry: ' + JSON.stringify(g.columns?.map((c) => [c.height, c.overflow, c.items.map((i) => [i.id.slice(0, 8), i.top, i.height])])) + ' now: ' + JSON.stringify(await carried()) + ' ' + JSON.stringify(await js(`[...document.querySelectorAll('#canvas > .column')].map(c => [...c.children].map(n => (n.dataset.blockId ?? n.dataset.echoOf ?? n.className).slice(0, 8) + (n.dataset.split ? ':' + n.dataset.split : '')))`)));
    });
    const next = pages.find((page) => page.blockId === after).number;
    assert((await call('page.read', { number: next - 1 })).blocks.some((block) => block.id === id), 'the page before holds it, where it begins');
    await call('page.show', { number: next });
    await wait(async () => (await carried()).some((part) => part.real && part.split === 'tail' && part.column === 1));
    if (process.env.ADAM_SHOTS) require('node:fs').writeFileSync(require('node:path').join(process.env.ADAM_SHOTS, 'carried-paragraph.png'), (await contents.capturePage()).toPNG());
    await call('workspace.configure', { columns: set.columns, autoColumns: set.autoColumns !== false });
    console.log('PASS a paragraph that does not fit the foot of a page goes on at the top of the next, which is named by the block after it');
  }
  let wideChapter = null;
  // A paragraph as wide as the page that does not fit its foot goes on at the top of the next
  // page, as wide as the page there too.
  {
    const perColumn = await js(`(()=>{ const c=document.querySelector('#canvas > .column'); const b=document.querySelector('#canvas .block'); return Math.floor(c.clientHeight / parseFloat(getComputedStyle(b).lineHeight)); })()`);
    wideChapter = (await call('chapter.create', { title: 'Spanning wide' })).chapterId;
    await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Spanning wide');
    await call('canvas.write', { markdown: 'Above. ' + line.repeat(Math.round(perColumn * 1.2)) + '\n\nWide. ' + line.repeat(perColumn * 2) + '\n\nUnder it.' });
    const written = await call('canvas.read', {});
    const wideId = written.blocks.find((block) => block.runs?.[0]?.text.startsWith('Wide. ')).id;
    await call('canvas.save', { baseRevision: written.revision, canvas: { ...written, blocks: written.blocks.map((block) => block.id === wideId ? { ...block, span: 2 } : block) } });
    const wideParts = () => js(`(()=>{ const real=document.querySelector('#canvas .block[data-block-id="${wideId}"]'); const parts=real ? [real, ...document.querySelectorAll('#canvas .block-echo[data-echo-of="${wideId}"]')].filter(n => !n.hidden && n.isConnected) : [];
      const cols=[...document.querySelectorAll('#canvas > .column')].map(c => c.getBoundingClientRect());
      return parts.map(n => { const r=n.getBoundingClientRect(); const page=cols.findIndex(c => Math.abs(c.left - r.left) < 30); return { real: n === real, split: n.dataset.split ?? null, wide: n.dataset.wide === 'true', page, width: Math.round(r.width), pageWidth: page >= 0 && cols[page + 1] ? Math.round(cols[page + 1].right - cols[page].left) : null, top: Math.round(r.top - (cols[page]?.top ?? 0)), bottom: Math.round(r.bottom), foot: Math.round(cols[page]?.bottom ?? 0) } }) })()`);
    let seen = ''; await wait(async () => { const at = JSON.stringify(await wideParts()); const same = at === seen && at.includes('"head"'); seen = at; if (!same) await pause(300); return same; }).catch(async (error) => {
      throw Error(error.message + ' parts: ' + seen + ' console: ' + JSON.stringify(consoleErrors.slice(-5)) + ' span: ' + JSON.stringify((await call('canvas.read', {})).blocks.map((block) => [block.runs?.[0]?.text.slice(0, 6), block.span ?? 1])) + ' columns: ' + JSON.stringify(await js(`[...document.querySelectorAll('#canvas > .column')].map(c => [...c.children].map(n => (n.dataset.blockId ?? n.dataset.echoOf ?? n.dataset.spaceFor ?? n.className).slice(0, 8) + (n.dataset.split ? ':' + n.dataset.split : '')))`)));
    });
    const head = JSON.parse(seen).find((part) => part.split === 'head');
    assert(head.wide && Math.abs(head.width - head.pageWidth) < 40, 'the first part is as wide as its page: ' + seen);
    assert(head.bottom <= head.foot + 1, 'nothing of it is past the foot of the page: ' + seen);
    if ((await js(`document.querySelectorAll('#canvas > .column').length`)) >= 4) {
      await wait(async () => (await wideParts()).some((part) => part.split === 'tail' && part.page >= 2));
      const tail = (await wideParts()).find((part) => part.split === 'tail');
      assert(tail.wide && Math.abs(tail.width - tail.pageWidth) < 40 && tail.top < 40, 'the rest is at the top of the next page, as wide as it: ' + JSON.stringify(await wideParts()));
      let joined = null;
      await wait(async () => (joined = await continuity(wideId))?.joined !== undefined).catch(() => {});
      assert(joined?.joined, 'the rest goes on where the first part ends: ' + JSON.stringify(joined));
      if (process.env.ADAM_SHOTS) require('node:fs').writeFileSync(require('node:path').join(process.env.ADAM_SHOTS, 'carried-wide.png'), (await contents.capturePage()).toPNG());
    }
    assert.deepEqual(consoleErrors, [], 'no errors in the window');
    console.log('PASS a paragraph as wide as the page that does not fit its foot goes on at the top of the next page, as wide');
  }
  let kinds = null;
  // Any block is made as wide as the page by its side, not only text: an image, and a table (a
  // table dragged back is kept to one column, where it scrolls sideways).
  {
    kinds = (await call('chapter.create', { title: 'Spanning kinds' })).chapterId;
    await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Spanning kinds');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><rect width="200" height="120" fill="#888"/></svg>';
    await call('canvas.write', { markdown: ['Before. ' + line.repeat(2), svg, '| A | B |\n| --- | --- |\n| one | two |', 'After. ' + line] .join('\n\n') });
    const written = (await call('canvas.read', {})).blocks;
    const image = written.find((block) => block.kind === 'image')?.id;
    const table = written.find((block) => block.kind === 'table')?.id;
    assert(image && table, 'an image and a table were written: ' + JSON.stringify(written.map((block) => block.kind)));
    const boxOf = (id) => js(`(()=>{ const n=document.querySelector('#canvas .block[data-block-id="${id}"]'); if(!n) return null; const r=n.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(20, r.height / 2)), laid: n.parentElement.id === 'canvas' } })()`);
    const spanNow = async (id) => (await call('canvas.read', {})).blocks.find((block) => block.id === id)?.span;
    for (const [id, name] of [[image, 'an image'], [table, 'a table']]) {
      await wait(() => boxOf(id));
      await settled();
      const cols = await js(`[...document.querySelectorAll('#canvas > .column')].map(n => { const r = n.getBoundingClientRect(); return { left: r.left, right: r.right } })`);
      const at = await boxOf(id);
      const page = cols.findIndex((c) => at.x >= c.left && at.x <= c.right);
      send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
      await wait(() => js(`document.body.classList.contains('layout-outlines')`));
      const grip = await press(at);
      await drag(grip, Math.round(cols[page - page % 2 + 1].right - 20), 'Both columns');
      send({ type: 'keyUp', keyCode: MOD_KEY });
      await wait(async () => (await spanNow(id)) === 2).catch(async (error) => { throw Error(error.message + ' ' + name); });
      await wait(async () => (await boxOf(id))?.laid);
      console.log('PASS ' + name + ' whose side is dragged over the other column spans the page');
    }
    // The table back to one column: kept so.
    await settled();
    const cols = await js(`[...document.querySelectorAll('#canvas > .column')].map(n => { const r = n.getBoundingClientRect(); return { left: r.left, right: r.right } })`);
    const at = await boxOf(table);
    const first = cols.findIndex((c) => at.x - 200 >= c.left && at.x - 200 <= c.right);
    send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
    await wait(() => js(`document.body.classList.contains('layout-outlines')`));
    const grip = await press(at);
    await drag(grip, Math.round(cols[Math.max(0, first - first % 2)].right - 20), 'One column');
    send({ type: 'keyUp', keyCode: MOD_KEY });
    await wait(async () => (await spanNow(table)) === 1);
    await wait(async () => (await boxOf(table))?.laid === false);
    console.log('PASS a table dragged back to one column is kept to it');
  }
  await call('chapter.open', { chapterId: before });
  await call('chapter.delete', { chapterId: kinds });
  await call('chapter.delete', { chapterId: own });
  await call('chapter.delete', { chapterId: tall });
  if (wideChapter) await call('chapter.delete', { chapterId: wideChapter });
}

module.exports = { verifySpanning };
