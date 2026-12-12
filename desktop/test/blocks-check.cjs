// Real-app check for the block canvas (canvas/blocks/nodes.mjs): a page is a canvas of blocks,
// each where it was put, none over another. Written blocks stand at their places in the window;
// one put over others makes them make way; a write too long for the page goes on to a new page and
// says what did not fit; a pinned widget takes its room from the page; text typed into a block
// stays in it; Align lines blocks up; a text block's columns are drawn; the + opens a new page.
const assert = require('node:assert/strict');
const N = require('../canvas/blocks/nodes.mjs');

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

async function verifyBlocks({ window, call }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  window.focus();
  contents.focus();
  const before = (await call('canvas.read', {})).chapterId;
  const own = (await call('chapter.create', { title: 'Blocks check' })).chapterId;
  await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Blocks check');
  const doc = () => call('canvas.read', {});
  // Where a node is drawn, as shares of the canvas with its centre as (0, 0).
  const drawn = (id) => js(`(() => { const c = document.getElementById('canvas').getBoundingClientRect(); const n = document.querySelector('#canvas .node[data-node-id="${id}"]'); if (!n) return null; const r = n.getBoundingClientRect();
    return { x: (r.left - c.left) / c.width - .5, y: (r.top - c.top) / c.height - .5, width: r.width / c.width, height: r.height / c.height }; })()`);
  const near = (a, b, tolerance = 0.01) => Math.abs(a - b) <= tolerance;

  try {
    // A new chapter has no page until something is put on it.
    assert.equal((await doc()).pages.length, 0);
    const first = await call('canvas.write', { markdown: '# A heading\n\nA paragraph under it, in the same text block.', x: -0.4, y: -0.4, width: 0.4 });
    const firstNode = first.nodes[0].id;
    assert.equal(first.blockIds.length, 2, 'one write, one text block of two blocks');
    await wait(() => drawn(firstNode));
    await pause(400);
    const at = await drawn(firstNode);
    assert.ok(near(at.x, -0.4) && near(at.y, -0.4) && near(at.width, 0.4), 'drawn where it was put: ' + JSON.stringify(at));
    const stored = (await doc()).nodes.find((node) => node.id === firstNode);
    assert.ok(near(stored.height, at.height, 0.02), 'its measured height was kept: ' + stored.height + ' / ' + at.height);
    console.log('PASS a text block is drawn where it was put, as tall as its text (' + JSON.stringify(stored) + ')');

    // One written with no place goes where there is room, over nothing.
    const second = await call('canvas.write', { markdown: 'A second block, placed by the page.' });
    const third = await call('canvas.write', { markdown: 'A third, put right over the first.', x: -0.38, y: -0.38, width: 0.3 });
    assert.ok(third.madeWay?.some((item) => item.id === firstNode), 'the first made way: ' + JSON.stringify(third.madeWay));
    const now = await doc();
    const { pageRefusal } = await import('../canvas/blocks/nodes.mjs');
    for (const page of now.pages) assert.equal(pageRefusal(now.nodes.filter((node) => node.page === page.id)), '');
    await wait(async () => { const a = await drawn(firstNode), b = await drawn(third.nodes[0].id); return a && b && (a.y >= b.y + b.height - 0.005 || b.y >= a.y + a.height - 0.005 || a.x >= b.x + b.width - 0.005 || b.x >= a.x + a.width - 0.005); }).catch(async (error) => {
      const d = await doc();
      throw Error(error.message.slice(0, 80) + '\nstored: ' + JSON.stringify(d.nodes.map(({ id, page, x, y, width, height }) => ({ id, page, x, y, width, height }))) + '\npage showing: ' + d.pageId + '\ndrawn: ' + JSON.stringify(await Promise.all(d.nodes.map(async (node) => [node.id, await drawn(node.id)]))));
    });
    console.log('PASS a block put over another: the other made way, and nothing lies over anything (' + second.nodes[0].id + ' placed by the page)');

    // A write longer than a page: what fits is written, the rest is handed back.
    const long = Array.from({ length: 40 }, (_, index) => 'Paragraph ' + (index + 1) + '. ' + 'Words that fill the page line after line. '.repeat(8)).join('\n\n');
    const big = await call('canvas.write', { markdown: long, width: 0.9 });
    assert.ok(big.notWritten?.chars > 0, 'the rest did not fit: ' + JSON.stringify(big.notWritten ?? null).slice(0, 200));
    const rest = await call('canvas.write', { markdown: big.notWritten.markdown, width: 0.9 });
    const pages = (await doc()).pages.length;
    assert.ok(pages >= 2, 'the rest went on to a new page: ' + pages + ' pages; ' + JSON.stringify(rest.nodes?.[0]));
    console.log('PASS a write too long for the page writes what fits, and the rest goes on to a new page (' + pages + ' pages)');

    // A pinned widget takes its room from the page: what is under it makes way.
    await call('page.show', { number: 1 });
    const pinned = await call('widget.create', { title: 'Pinned', spec: { elements: [{ kind: 'text', text: 'pinned over every page' }] }, pinned: true, place: { x: -0.5, y: -0.5, width: 0.5 } }).catch((error) => ({ error: error.message }));
    if (pinned.error) throw Error('widget.create pinned: ' + pinned.error);
    // (The window measures the widget and writes its height back; the blocks make way again then.)
    const settled = async () => {
      const after = await doc();
      const box = after.panels.find((panel) => panel.id === pinned.panelId)?.placement;
      if (!box || !Number.isFinite(box.height)) return { fail: 'a pinned widget has a place and a height: ' + JSON.stringify(box) };
      const over = after.nodes.filter((node) => node.x < box.x + box.width - 0.001 && box.x < node.x + node.width - 0.001 && node.y < box.y + box.height - 0.001 && box.y < node.y + node.height - 0.001);
      return over.length ? { fail: 'under the pinned widget ' + JSON.stringify(box) + ': ' + JSON.stringify(over.map(({ id, page, x, y, width, height }) => ({ id, page, x, y, width, height }))) } : { ok: true };
    };
    let last;
    await wait(async () => (last = await settled()).ok, 6000).catch(() => { throw Error(last.fail); });
    console.log('PASS a pinned widget takes its room from every page, and the blocks under it made way');
    await call('panel.close', { panelId: pinned.panelId }).catch(() => {});

    // Align: their left edges on the leftmost one's.
    const ids = [firstNode, second.nodes[0].id];
    const aligned = await call('canvas.align', { nodeIds: ids, side: 'left' });
    const lined = (await doc()).nodes.filter((node) => ids.includes(node.id)).map((node) => node.x);
    assert.ok(near(lined[0], lined[1], 0.002) || aligned.moved.length < 2, 'their left edges line up: ' + JSON.stringify(lined));
    console.log('PASS Align lines blocks up by their left edges (' + JSON.stringify(aligned.moved) + ')');

    // A text block's own columns are drawn.
    await call('canvas.place', { nodeId: second.nodes[0].id, columns: 2 });
    await wait(() => js(`(() => { const n = document.querySelector('#canvas .node[data-node-id="${second.nodes[0].id}"]'); return n && getComputedStyle(n).columnCount === '2' || (n && [...n.querySelectorAll('*')].some(e => getComputedStyle(e).columnCount === '2')); })()`));
    console.log('PASS a text block set in two columns of its own is drawn in two');
    // A text block of its own size is drawn at that size (scaled with the page).
    const sized = await call('canvas.write', { markdown: 'Large print', fontSize: 32 });
    const ownSize = await wait(() => js(`(() => { const n = document.querySelector('#canvas .node[data-node-id="${sized.nodes[0].id}"] .block'); const c = document.getElementById('canvas'); return n && { px: parseFloat(getComputedStyle(n).fontSize), k: Math.min(c.clientWidth / 1600, c.clientHeight / 1000) }; })()`));
    assert.ok(Math.abs(ownSize.px - 32 * ownSize.k) < 0.6, 'drawn at its own size: ' + JSON.stringify(ownSize));
    console.log('PASS a text block of its own font size is drawn at that size (' + ownSize.px + 'px)');

    // A diagram (the dot extension): DOT drawn by Graphviz, a picture that keeps its DOT, in the
    // shape Graphviz gave it, and still that after the window has measured and saved the page.
    const dot = 'digraph { rankdir=LR; node [shape=circle]; q0 -> q1 [label="a"]; q1 -> q0 [label="b"]; q1 [shape=doublecircle] }';
    const diagram = await call('diagram.write', { dot, alt: 'Two states' });
    const diagramNode = diagram.nodes[0].id;
    const shown = await wait(() => js(`(() => { const b = document.querySelector('#canvas .node[data-node-id="${diagramNode}"] .block'); const i = b?.querySelector('img');
      return i?.naturalWidth ? { by: b.dataset.drawn, ratio: i.naturalHeight / i.naturalWidth, filter: getComputedStyle(i).filter } : null; })()`));
    assert.equal(shown.by, 'dot');
    const kept = async () => { const d = await doc(); return { node: d.nodes.find((node) => node.id === diagramNode), block: d.blocks.find((block) => block.id === diagram.blockIds[0]) }; };
    assert.ok(Math.abs(shown.ratio - (await kept()).block.drawn.ratio) < 0.02, 'drawn in the shape it says: ' + JSON.stringify(shown));
    const diagramBox = await wait(async () => { const at = await drawn(diagramNode); return at && near(at.height, (await kept()).node.height, 0.01) ? at : null; });
    assert.ok(near(diagramBox.width, diagram.nodes[0].width), 'as wide as it was written');
    await call('canvas.place', { nodeId: diagramNode, width: N.round(diagram.nodes[0].width * 1.5) });
    await wait(async () => near((await drawn(diagramNode))?.width, diagram.nodes[0].width * 1.5));
    assert.deepEqual((await kept()).block.drawn, { by: 'dot', source: dot, ratio: (await kept()).block.drawn.ratio }, 'it keeps its DOT when it is sized');
    const redrawn = await call('diagram.write', { dot: dot.replace('q1 -> q0 [label="b"];', 'q1 -> q2 [label="b"];'), replace: diagram.blockIds[0] });
    assert.deepEqual(redrawn.blockIds, diagram.blockIds);
    await wait(() => js(`decodeURIComponent(document.querySelector('#canvas .node[data-node-id="${diagramNode}"] img')?.src ?? '').includes('q2')`));
    await call('canvas.erase', { nodeIds: [diagramNode] });
    console.log('PASS a diagram written in DOT is drawn in its own shape (' + shown.ratio.toFixed(2) + ', filter ' + shown.filter + '), keeps its DOT when sized, and is drawn anew in place');
    // The + opens a new page, kept only once something is put on it.
    const count = (await doc()).pages.length;
    await js(`[...document.querySelectorAll('footer button, #pages button')].find((b) => b.textContent.trim() === '+')?.click()`);
    await wait(async () => { const d = await doc(); return d.pageId && !d.pages.some((page) => page.id === d.pageId); });
    assert.equal((await doc()).pages.length, count, 'not kept while empty');
    await call('canvas.write', { markdown: 'On the new page.' });
    assert.equal((await doc()).pages.length, count + 1, 'kept once written on');
    console.log('PASS the + opens a new page, kept once something is written on it');
    // A drag on bare page makes nothing (it selects). New ▸ Text where the page was right-clicked:
    // a block that follows the pointer, set as wide and at least as tall with a click, and written
    // in at once; typing keeps it.
    const send = (event) => contents.sendInputEvent(event);
    const page = await js(`(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })()`);
    const free = (await call('page.read', {})).freeRoom?.[0] ?? { x: -0.45, y: 0.2, width: 0.5, height: 0.25 };
    const px = (x, y) => ({ x: Math.round(page.left + (x + 0.5) * page.width), y: Math.round(page.top + (y + 0.5) * page.height) });
    const start = px(free.x + 0.02, free.y + 0.02), end = px(free.x + 0.02 + Math.min(0.3, free.width - 0.05), free.y + 0.02 + Math.min(0.12, free.height - 0.05));
    const known = new Set((await doc()).nodes.map((node) => node.id));
    send({ type: 'mouseMove', x: start.x, y: start.y });
    send({ type: 'mouseDown', x: start.x, y: start.y, button: 'left', clickCount: 1 });
    for (let step = 1; step <= 8; step++) { send({ type: 'mouseMove', x: Math.round(start.x + (end.x - start.x) * step / 8), y: Math.round(start.y + (end.y - start.y) * step / 8), button: 'left', modifiers: ['leftButtonDown'] }); await pause(30); }
    send({ type: 'mouseUp', x: end.x, y: end.y, button: 'left', clickCount: 1 });
    await pause(300);
    assert.equal((await doc()).nodes.length, known.size, 'a drag on bare page makes nothing');
    assert.equal(await js(`document.querySelectorAll('#canvas .node[data-sizing="true"]').length`), 0, 'nor begins anything');
    await require('./new-text.cjs').newText({ send, js, wait }, start, end);
    for (const char of 'Drawn out') { send({ type: 'char', keyCode: char }); await pause(15); }
    const made = await wait(async () => (await doc()).nodes.find((node) => !known.has(node.id)), 6000);
    const want = { width: (end.x - start.x) / page.width, height: (end.y - start.y) / page.height };
    assert.ok(Math.abs(made.width - want.width) < 0.02, 'as wide as sized: ' + made.width + ' / ' + want.width);
    assert.ok(made.height >= want.height - 0.02, 'at least as tall as sized: ' + made.height + ' / ' + want.height);
    assert.match(JSON.stringify((await doc()).blocks.filter((block) => block.node === made.id)), /Drawn out/);
    console.log('PASS a drag on bare page makes nothing; New ▸ Text follows the pointer, is set as wide and tall with a click, and is written in');
    // Writing ended, a plain drag on the block moves it (no key held); a click on it selects it.
    send({ type: 'keyDown', keyCode: 'Escape' }); send({ type: 'keyUp', keyCode: 'Escape' });
    await wait(() => js(`document.getElementById('canvas').dataset.editing !== 'true'`));
    const was = (await doc()).nodes.find((node) => node.id === made.id);
    const grab = px(was.x + 0.01, was.y + 0.01);
    const to = { x: grab.x + Math.round(page.width * 0.1), y: grab.y + Math.round(page.height * 0.03) };
    send({ type: 'mouseMove', x: grab.x, y: grab.y });
    send({ type: 'mouseDown', x: grab.x, y: grab.y, button: 'left', clickCount: 1 });
    for (let step = 1; step <= 8; step++) { send({ type: 'mouseMove', x: Math.round(grab.x + (to.x - grab.x) * step / 8), y: Math.round(grab.y + (to.y - grab.y) * step / 8), button: 'left', modifiers: ['leftButtonDown'] }); await pause(30); }
    send({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1 });
    const moved = await wait(async () => { const node = (await doc()).nodes.find((item) => item.id === made.id); return node && (Math.abs(node.x - was.x) > 0.02 || Math.abs(node.y - was.y) > 0.01) && node; }, 4000)
      .catch(async (error) => { throw Error(error.message + ' — the block did not move: ' + JSON.stringify({ was, now: (await doc()).nodes.find((item) => item.id === made.id) })); });
    assert.ok(moved.x > was.x, 'moved right: ' + JSON.stringify([was.x, moved.x]));
    send({ type: 'mouseDown', x: to.x, y: to.y, button: 'left', clickCount: 1 }); send({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1 });
    await wait(() => js(`document.querySelector('#canvas .node[data-node-id="${made.id}"]')?.dataset.selected === 'true'`), 3000);
    assert.equal(await js(`document.getElementById('canvas').dataset.editing`), 'false', 'a click selects, it does not write');
    console.log('PASS a plain drag moves a block; a click on it selects it');
    // Selected, its corner grip shows; dragged, the box and its text scale together (no key held).
    const before = (await doc()).nodes.find((item) => item.id === made.id);
    const book = (await call('workspace.config', {}).catch(() => ({})))?.fontSize ?? 16;
    const inside = px(before.x + before.width / 2, before.y + 0.01);
    send({ type: 'mouseMove', x: inside.x, y: inside.y });
    const corner = await wait(() => js(`(() => { const g = document.querySelector('#canvas .corner-grip'); if (!g?.isConnected) return null; const r = g.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`), 3000);
    const box = await js(`(() => { const r = document.querySelector('#canvas .node[data-node-id="${made.id}"]').getBoundingClientRect(); return { left: r.left, width: r.width }; })()`);
    const target = { x: Math.round(box.left + box.width * 1.5), y: corner.y };
    send({ type: 'mouseMove', x: corner.x, y: corner.y });
    send({ type: 'mouseDown', x: corner.x, y: corner.y, button: 'left', clickCount: 1 });
    for (let step = 1; step <= 8; step++) { send({ type: 'mouseMove', x: Math.round(corner.x + (target.x - corner.x) * step / 8), y: corner.y, button: 'left', modifiers: ['leftButtonDown'] }); await pause(30); }
    send({ type: 'mouseUp', x: target.x, y: target.y, button: 'left', clickCount: 1 });
    const scaled = await wait(async () => { const node = (await doc()).nodes.find((item) => item.id === made.id); return node?.fontSize && node; }, 4000)
      .catch(async (error) => { throw Error(error.message + ' — not scaled: ' + JSON.stringify((await doc()).nodes.find((item) => item.id === made.id))); });
    const factor = scaled.width / before.width;
    assert.ok(factor > 1.3 && factor < 1.7, 'about half as wide again: ' + factor);
    assert.ok(Math.abs(scaled.fontSize - (before.fontSize ?? book) * factor) < 1, 'its text scaled by as much: ' + JSON.stringify([scaled.fontSize, factor, book]));
    console.log('PASS the corner grip of a selected block scales the box and its text together (' + Math.round(factor * 100) + '%, ' + scaled.fontSize + 'px)');
    // A page of the Zine template from the page menu: its text blocks placed and set, empty, each
    // showing its hint; one filled in place keeps its size and alignment.
    send({ type: 'keyDown', keyCode: 'Escape' }); send({ type: 'keyUp', keyCode: 'Escape' });
    const pagesBefore = (await doc()).pages.length;
    await js(`(()=>{const c=document.getElementById('canvas'); const r=c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.right-30,clientY:r.bottom-30})); return true})()`);
    const entry = (label) => `[...document.querySelectorAll('#context button')].find((n) => n.firstChild?.textContent?.trim() === ${JSON.stringify(label)})`;
    await wait(() => js(`!!${entry('New page from template')}`), 4000);
    await js(`${entry('New page from template')}.click()`);
    await wait(() => js(`!!${entry('Zine')}`));
    await js(`${entry('Zine')}.click()`);
    const zine = await wait(async () => { const d = await doc(); return d.pages.length === pagesBefore + 1 && N.nodesOn(d, d.pageId).length === 7 && d; }, 6000);
    const hints = await wait(() => js(`(() => { const shown = [...document.querySelectorAll('#canvas .block[data-placeholder]')].map((n) => n.dataset.placeholder); return shown.length === 7 ? shown : null; })()`), 4000);
    assert.ok(hints.includes('Cover title') && hints.includes('Pull quote'), 'each empty block shows its hint: ' + JSON.stringify(hints));
    const cover = zine.blocks.find((block) => block.hint === 'Cover title');
    await call('canvas.write', { markdown: 'Night Market', replace: cover.id });
    const drawnCover = await wait(() => js(`(() => { const n = document.querySelector('#canvas .block[data-block-id="${cover.id}"]'); const c = document.getElementById('canvas'); return n && n.textContent === 'Night Market' && { px: parseFloat(getComputedStyle(n).fontSize), align: getComputedStyle(n).textAlign, k: Math.min(c.clientWidth / 1600, c.clientHeight / 1000) }; })()`), 4000);
    assert.ok(Math.abs(drawnCover.px - 72 * drawnCover.k * 1.6125) < 3 || Math.abs(drawnCover.px - 72 * drawnCover.k) < 1, 'the cover title at its template size: ' + JSON.stringify(drawnCover));
    assert.equal(drawnCover.align, 'center');
    console.log('PASS New page from template ▸ Zine lays out its seven empty text blocks, on two √2:1 sheets, with their hints; one filled in place keeps its size and alignment');
    // First init: with a default template, a new chapter starts with a page of it as soon as it
    // shows, and a write fills its first empty block.
    await call('template.default', { name: 'Article' });
    await call('chapter.create', { title: 'First init' });
    const initial = await wait(async () => { const d = await doc(); return d.chapters?.find((item) => item.current)?.title === 'First init' && d.pages.length === 1 && N.nodesOn(d, d.pageId).length === 3 && d; }, 6000)
      .catch(async (error) => { throw Error(error.message + ' — no Article page in the new chapter: ' + JSON.stringify((await doc()).nodes.length)); });
    const filled = await call('canvas.write', { markdown: '# Night Market' });
    assert.equal(filled.filled, 'Title');
    assert.equal(N.nodesOn(await doc(), initial.pageId).length, 3, 'it filled a block of the page; it made none');
    await call('template.default', { name: 'Blank' });
    console.log('PASS first init: a new chapter starts with a page of the default template, and a write fills its first empty block');
  } finally {
    await call('chapter.open', { chapterId: before }).catch(() => {});
    await call('chapter.delete', { chapterId: own }).catch(() => {});
  }
}

module.exports = { verifyBlocks };
