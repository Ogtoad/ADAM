// Real-app check for the page as a canvas of nodes (canvases.mjs, placements.mjs): the text block
// with columns of its own, moved and sized as a node; New ▸ and Widget ▸ in the page menu at the
// place right-clicked; free nodes snapped to lines, sized by a side and by the wheel, turned,
// mirrored, pushed down under one another, selected and deleted together; a paragraph lifted out
// of the text and put back; what an older grid placed by cell; a new page; and the text making
// way for a free node.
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

async function verifyCanvasLayout({ window, call }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  const consoleErrors = [];
  contents.on('console-message', (event, level, message) => { const text = typeof level === 'object' ? level.message : message; const lvl = typeof level === 'object' ? level.level : level; if (lvl === 3 || lvl === 'error') consoleErrors.push(String(text).slice(0, 300)); });
  const shot = (name) => process.env.ADAM_SHOTS && contents.capturePage().then((image) => require('node:fs').writeFileSync(require('node:path').join(process.env.ADAM_SHOTS, name + '.png'), image.toPNG()));
  window.focus();
  contents.focus();
  await wait(() => js('document.hasFocus()'));
  const set = await call('workspace.config', {});
  const before = (await call('canvas.read', {})).chapterId;
  const own = (await call('chapter.create', { title: 'Canvas layout check' })).chapterId;
  await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Canvas layout check');
  const line = 'A canvas lays its blocks out in its own columns. ';
  await call('canvas.write', { markdown: 'First canvas. ' + line.repeat(4) });
  // (A widget of the book, made on the first canvas, to place again from Widget ▸.)
  const made = await call('widget.create', { title: 'Shared tally', spec: { elements: [{ kind: 'text', text: 'one shared widget' }] } });
  const doc = () => call('canvas.read', {});
  const columns = () => js(`(() => { const c = document.getElementById('canvas'); return { count: c.querySelectorAll(':scope > .column').length, separate: c.dataset.separate === 'true' }; })()`);

  // A new canvas with three columns of its own: its pages are three columns wide.
  const fresh = await call('page.new', {});
  await wait(() => js(`!!document.querySelector('#canvas .block[data-block-id="${fresh.blockId}"]')`));
  await call('canvas.layout', { textColumns: 3 });
  await wait(async () => { const now = await columns(); return now.count % 3 === 0 && !now.separate; });
  assert.deepEqual((await doc()).canvases[fresh.canvas], { columns: 3 });
  assert.equal((await call('page.read', {})).textBlock.textColumns, 3);
  console.log('PASS a canvas\'s text block sets its text in columns of its own: three to its page');

  // A page holds nodes: its text block, and what is put somewhere on it. A click on its empty
  // space makes nothing new; New ▸ Text, right-clicked somewhere, writes a free block there.
  await call('canvas.layout', { textColumns: 2 });
  await wait(async () => (await columns()).count % 2 === 0);
  const page = () => js(`(() => { const c = document.getElementById('canvas'); const r = c.getBoundingClientRect(); const s = getComputedStyle(c); const k = r.width / c.offsetWidth; const pl = parseFloat(s.paddingLeft) * k, pr = parseFloat(s.paddingRight) * k, pt = parseFloat(s.paddingTop) * k, pb = parseFloat(s.paddingBottom) * k; return { left: Math.round(r.left + pl), top: Math.round(r.top + pt), width: Math.round(r.width - pl - pr), height: Math.round(r.height - pt - pb) }; })()`);
  const at = async (fx, fy) => { const r = await page(); return { x: Math.round(r.left + r.width * fx), y: Math.round(r.top + r.height * fy) }; };
  const menuButton = (label) => `[...document.querySelectorAll('#context button')].find(n => n.textContent.trim() === ${JSON.stringify(label)})`;
  const openMenu = async (point) => {
    send({ type: 'mouseDown', x: point.x, y: point.y, button: 'right', clickCount: 1 });
    send({ type: 'mouseUp', x: point.x, y: point.y, button: 'right', clickCount: 1 });
    await wait(() => js(`!document.getElementById('context').hidden`));
  };
  const placeOf = async (id) => { const read = await call('page.read', {}); return (read.blocks.find((block) => block.id === id) ?? read.panels.find((panel) => panel.id === id))?.place; };
  const boxOf = (selector) => js(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); if (!n) return null; const r = n.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) }; })()`);
  const pointOn = (selector, fx = .5) => js(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); if (!n) return null; const v = n.getBoundingClientRect(); if (v.top < 0 || v.bottom > innerHeight) n.scrollIntoView({ block: 'center' }); const r = n.getBoundingClientRect(); for (const x of [${fx}, .3, .7, .15, .85]) for (const y of [.5, .3, .7, .15, .85]) { const px = Math.round(r.left + r.width * x), py = Math.round(r.top + r.height * y); if (n.contains(document.elementFromPoint(px, py))) return { x: px, y: py }; } return null; })()`);
  const blockSel = (id) => '#canvas .block[data-block-id="' + id + '"]';
  const hold = async () => { send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] }); await pause(120); };
  const release = () => send({ type: 'keyUp', keyCode: MOD_KEY });
  const drag = async (from, to, { steps = 10, during } = {}) => {
    await hold();
    send({ type: 'mouseMove', x: from.x, y: from.y, modifiers: [MOD] });
    send({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    for (let i = 1; i <= steps; i++) { send({ type: 'mouseMove', x: Math.round(from.x + (to.x - from.x) * i / steps), y: Math.round(from.y + (to.y - from.y) * i / steps), button: 'left', modifiers: [MOD, 'leftButtonDown'] }); await pause(25); }
    if (during) await during();
    send({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    release();
  };
  const undo = () => { send({ type: 'keyDown', keyCode: 'z', modifiers: [MOD] }); send({ type: 'keyUp', keyCode: 'z', modifiers: [MOD] }); };
  const redo = () => { send({ type: 'keyDown', keyCode: 'Z', modifiers: [MOD, 'shift'] }); send({ type: 'keyUp', keyCode: 'Z', modifiers: [MOD, 'shift'] }); };

  const empty = await at(.7, .5);
  const count = (await doc()).blocks.length;
  send({ type: 'mouseDown', x: empty.x, y: empty.y, button: 'left', clickCount: 1 });
  send({ type: 'mouseUp', x: empty.x, y: empty.y, button: 'left', clickCount: 1 });
  await pause(500);
  assert.equal((await doc()).blocks.length, count, 'a click on empty space makes no new line');
  await openMenu(empty);
  await js(`${menuButton('New')}.click()`);
  await wait(() => js(`!!${menuButton('Text')} && !!${menuButton('Image…')}`));
  assert.equal(await js(`!!${menuButton('Table')}`), false, 'no table to make by hand');
  await js(`${menuButton('Text')}.click()`);
  await wait(() => js(`document.getElementById('canvas').dataset.editing === 'true'`));
  await js(`document.execCommand('insertText', false, 'Written where it was asked')`);
  const written = await wait(async () => (await doc()).blocks.find((block) => (block.runs ?? []).map((run) => run.text).join('') === 'Written where it was asked'));
  send({ type: 'keyDown', keyCode: 'Escape' }); send({ type: 'keyUp', keyCode: 'Escape' });
  await wait(() => js(`document.getElementById('canvas').dataset.editing !== 'true'`));
  const spot = await placeOf(written.id);
  assert(written.canvas === fresh.canvas && Math.abs(spot.x - 70) < 2.5 && Math.abs(spot.y - 50) < 6, 'where it was right-clicked: ' + JSON.stringify(spot));
  console.log('PASS a click on empty space makes nothing new, and New ▸ Text writes a free block where it was right-clicked (' + JSON.stringify(spot) + ')');

  // Widget ▸ the book's widget: another view of the same widget, where it was right-clicked.
  const corner = await at(.1, .75);
  await openMenu(corner);
  await wait(() => js(`!!${menuButton('Widget')}`));
  await js(`${menuButton('Widget')}.click()`);
  await wait(() => js(`!!${menuButton('Shared tally')}`));
  await js(`${menuButton('Shared tally')}.click()`);
  const views = async () => (await doc()).panels.filter((panel) => panel.kind === 'widget' && (panel.widgetId ?? panel.id) === made.widgetId);
  await wait(async () => (await views()).length === 2);
  const placed = (await views()).find((panel) => panel.id !== made.panelId);
  await wait(() => js(`!!document.querySelector('#canvas .panel[data-panel-id="${placed.id}"]')`));
  const widgetAt = await placeOf(placed.id);
  assert(placed.placement.kind === 'page' && Math.abs(widgetAt.x - 10) < 2.5 && Math.abs(widgetAt.y - 75) < 6, 'where it was right-clicked: ' + JSON.stringify(widgetAt));
  console.log('PASS Widget ▸ places another view of a widget of the book where it was right-clicked: the same widget (' + JSON.stringify(widgetAt) + ')');

  // A picture and a paragraph put on the canvas. The picture is as wide as its box.
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="960"><rect width="1280" height="960" fill="#888"/></svg>';
  const textId = (await call('canvas.write', { markdown: 'A paragraph to line things up with. ' + line.repeat(2), x: 0, y: 12, width: 33.33 })).blockIds[0];
  const pictureId = (await call('canvas.write', { markdown: svg, x: 44.17, y: 10, width: 25 })).blockIds[0];
  const picture = blockSel(pictureId), text = blockSel(textId);
  const stable = async (selector) => { let last = null; return wait(async () => { const now = await boxOf(selector); const same = now && last && now.left === last.left && now.top === last.top && now.width === last.width; last = now; if (!same) await pause(250); return same && now; }); };
  let pic = await stable(picture);
  const img = await js(`document.querySelector(${JSON.stringify(picture + ' img')}).getBoundingClientRect().width`);
  assert(Math.abs(img - pic.width) < 3 && Math.abs(pic.width - (await page()).width / 4) < 6, 'the picture fills its box, a quarter of the page: ' + JSON.stringify({ img, pic }));
  console.log('PASS a free picture is as wide as its box');

  // Ctrl-dragged near the paragraph's top and a line of the soft grid: it comes to rest on both,
  // and the lines are shown while it is held.
  {
    const para = await stable(text);
    const from = await wait(() => pointOn(picture));
    const sixth = (await page()).left + (await page()).width / 2;      // the page's middle: a line
    // (Let go with its left edge at the middle, within a pixel, and its top by the paragraph's: the
    // nearest line takes it. Another node's edge may be near the middle too, so not further off.)
    const to = { x: from.x + Math.round(sixth - pic.left), y: from.y + (para.top - pic.top) + 1 };
    let guides = [];
    await drag(from, to, { during: async () => { await pause(250); guides = await js(`[...document.querySelectorAll('.guide-line')].map(n => n.dataset.axis + ':' + n.dataset.of)`); } });
    // (Its top on the paragraph's exactly. Across, on the line nearest where it was let go: the
    // page's middle, or another node's edge when one is nearer, a few pixels from it.)
    await wait(async () => { const now = await boxOf(picture); return now && Math.abs(now.top - para.top) <= 1 && Math.abs(now.left - sixth) <= 8; })
      .catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify([para, await boxOf(picture), sixth, guides])); });
    assert(guides.some((guide) => guide.startsWith('x:')) && guides.includes('y:node'), 'the lines it came to rest on were shown: ' + JSON.stringify(guides));
    assert.equal(await js(`document.querySelectorAll('.guide-line').length`), 0, 'let go: no guide stays');
    await wait(async () => Math.abs((await placeOf(pictureId)).x - 50) < .7).catch(async (error) => { throw Error(error.message + ' its left edge on the page\'s middle: ' + JSON.stringify(await placeOf(pictureId))); });
    console.log('PASS a node Ctrl-dragged near another\'s top and the middle of the page comes to rest on both, with the lines shown while it is held (' + JSON.stringify(guides) + ')');
    pic = await stable(picture);
  }

  // Its right side dragged to near the page's right edge: as wide as that, the edge taken.
  {
    const on = await wait(() => pointOn(picture));
    await hold();
    send({ type: 'mouseMove', x: on.x + 1, y: on.y, modifiers: [MOD] });
    send({ type: 'mouseMove', x: on.x, y: on.y, modifiers: [MOD] });
    const grip = await wait(() => js(`(() => { const g = document.querySelector('.edge-grip[data-side="end"]'); if (!g?.isConnected) return null; const r = g.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + Math.min(20, r.height / 2)) }; })()`));
    const edge = (await page()).left + (await page()).width * 10 / 12;
    const to = Math.round(edge - 4);
    send({ type: 'mouseMove', x: grip.x, y: grip.y, modifiers: [MOD] });
    send({ type: 'mouseDown', x: grip.x, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    for (let i = 1; i <= 10; i++) { send({ type: 'mouseMove', x: Math.round(grip.x + (to - grip.x) * i / 10), y: grip.y, button: 'left', modifiers: [MOD, 'leftButtonDown'] }); await pause(25); }
    await wait(() => js(`/% of the page$/.test(document.querySelector('.edge-readout:not([hidden])')?.textContent ?? '')`));
    send({ type: 'mouseUp', x: to, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    release();
    const wide = await wait(async () => { const now = await placeOf(pictureId); return Math.abs(now.x + now.width - 83.33) < 1.3 && now; }).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify(await placeOf(pictureId))); });
    console.log('PASS a side dragged makes a node as wide as it is dragged, coming to rest on a line near it (' + JSON.stringify(wide) + ')');
    undo();
    await wait(async () => Math.abs((await placeOf(pictureId)).width - 25) < .45);
    pic = await stable(picture);
  }

  // The layout key with the wheel: over the picture it is made wider; over text its content scales.
  {
    const on = await wait(() => pointOn(picture));
    const was = (await placeOf(pictureId)).width;
    await hold();
    send({ type: 'mouseMove', x: on.x, y: on.y, modifiers: [MOD] });
    for (let i = 0; i < 2; i++) { send({ type: 'mouseWheel', x: on.x, y: on.y, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: [MOD] }); await pause(200); }
    release();
    const wider = await wait(async () => { const now = (await placeOf(pictureId)).width; return Math.abs(now - was - 10) < .45 && now; }).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify(await placeOf(pictureId))); });
    const onText = await wait(() => pointOn(text, .2));
    await hold();
    send({ type: 'mouseMove', x: onText.x, y: onText.y, modifiers: [MOD] });
    for (let i = 0; i < 2; i++) { send({ type: 'mouseWheel', x: onText.x, y: onText.y, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: [MOD] }); await pause(120); }
    release();
    const scaled = await wait(async () => { const block = (await doc()).blocks.find((item) => item.id === textId); return block.scale > 1 && block.scale; });
    console.log('PASS the layout key with the wheel makes a picture wider (' + was + ' → ' + wider + ' columns) and scales the content of text (' + scaled + ')');
  }

  // A block of text set in columns of its own.
  {
    const set = await call('canvas.place', { blockId: textId, textColumns: 2 });
    assert.equal(set.textColumns, 2);
    await wait(() => js(`getComputedStyle(document.querySelector(${JSON.stringify(text)})).columnCount === '2'`));
    assert.equal((await call('page.read', {})).blocks.find((block) => block.id === textId).textColumns, 2);
    await call('canvas.place', { blockId: textId, textColumns: 1 });
    await wait(() => js(`getComputedStyle(document.querySelector(${JSON.stringify(text)})).columnCount !== '2'`));
    console.log('PASS a block of text is set in columns of its own, and in one again');
  }

  // Turned and mirrored: drawn so in the box it stands in; moved, it goes by as much as it is
  // dragged (its box, not the rectangle around it turned); the wheel with Shift turns it a step.
  {
    const upright = await stable(picture);
    assert.deepEqual((await call('canvas.place', { blockId: pictureId, rotate: 90 })).place.rotate, 90);
    const turnedBox = await wait(async () => { const now = await boxOf(picture); return now && now.height > now.width + 10 && now; });
    assert(Math.abs(turnedBox.width - upright.height) < 4 && Math.abs(turnedBox.height - upright.width) < 4, 'a quarter turn: as tall as it was wide: ' + JSON.stringify([upright, turnedBox]));
    const before2 = await placeOf(pictureId);
    const from = await wait(() => pointOn(picture));
    const dx = Math.round((await page()).width / 12);
    await drag(from, { x: from.x + dx, y: from.y });
    const after = await wait(async () => { const now = await placeOf(pictureId); return Math.abs(now.x - before2.x) > 4 && now; }).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify([before2, await placeOf(pictureId)])); });
    assert(Math.abs(after.x - before2.x - 100 / 12) < 2.1 && Math.abs(after.y - before2.y) < 3 && after.rotate === 90, 'a column to the right, at its height, still turned: ' + JSON.stringify([before2, after]));
    // The layout key and Shift with the wheel: a step a notch.
    const on = await wait(() => pointOn(picture));
    await hold();
    send({ type: 'mouseMove', x: on.x, y: on.y, modifiers: [MOD, 'shift'] });
    send({ type: 'mouseWheel', x: on.x, y: on.y, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: [MOD, 'shift'] });
    await pause(250);
    release();
    const stepped = await wait(async () => { const now = await placeOf(pictureId); return now.rotate !== 90 && now; }).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify(await placeOf(pictureId))); });
    assert(Math.abs(Math.abs(stepped.rotate - 90) - 15) < .01, 'a step of fifteen degrees: ' + JSON.stringify(stepped));
    // Mirror ▸ Left to right, from its menu.
    await openMenu(await wait(() => pointOn(picture)));
    await wait(() => js(`!!${menuButton('Mirror')}`));
    await js(`${menuButton('Mirror')}.click()`);
    await wait(() => js(`!!${menuButton('Left to right')}`));
    await js(`${menuButton('Left to right')}.click()`);
    const mirrored = await wait(async () => { const now = await placeOf(pictureId); return now.mirror === 'h' && now; });
    assert(/matrix/.test(await js(`getComputedStyle(document.querySelector(${JSON.stringify(picture)})).transform`)), 'drawn turned and mirrored');
    undo();
    await wait(async () => (await placeOf(pictureId)).mirror === undefined);
    await call('canvas.place', { blockId: pictureId, rotate: 0 });
    await wait(async () => (await js(`getComputedStyle(document.querySelector(${JSON.stringify(picture)})).transform`)) === 'none');
    console.log('PASS a node is turned and mirrored in the box it stands in, moves by as much as it is dragged while turned, turns a step with Shift and the wheel, and is upright again (' + JSON.stringify([after, stepped.rotate, mirrored.mirror]) + ')');
    pic = await stable(picture);
  }

  // A tool does not put a node where another stands: it is refused, told what stands there and
  // where there is room, and put there it is under the other. Nothing overlaps.
  {
    const here = await placeOf(textId);
    const refused = await call('canvas.place', { blockId: written.id, x: here.x, width: here.width, y: here.y }).then(() => null, (error) => String(error.message ?? error));
    assert.match(refused ?? 'placed', /would lie over block[\s\S]*What stands on this page: \[\{"id"[\s\S]*There is room below it from y ([\d.]+)/);
    await call('canvas.place', { blockId: written.id, x: here.x, width: here.width, y: Number(/There is room below it from y ([\d.]+)/.exec(refused)[1]) + 1 });
    await pause(900);
    const overlaps = await js(`(() => { const nodes = [...document.querySelectorAll('#canvas > [data-free="true"]')].filter(n => !n.hidden).map(n => ({ id: (n.dataset.blockId ?? n.dataset.panelId).slice(0, 8), r: n.getBoundingClientRect() })); const out = []; for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) { const a = nodes[i].r, b = nodes[j].r; if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) out.push([nodes[i].id, nodes[j].id]); } return out; })()`);
    assert.deepEqual(overlaps, [], 'nothing on the canvas overlaps: ' + JSON.stringify(await js(`[...document.querySelectorAll('#canvas > [data-free="true"]')].filter(n => !n.hidden).map(n => { const r = n.getBoundingClientRect(); return [(n.dataset.blockId ?? n.dataset.panelId).slice(0, 8), n.dataset.kind, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), n.style.top, n.style.zoom || getComputedStyle(n).zoom]; })`)));
    const [a, b] = [await boxOf(text), await boxOf(blockSel(written.id))];
    assert(b.top >= a.bottom - 2 || a.top >= b.bottom - 2, 'one is under the other: ' + JSON.stringify([a, b]));
    console.log('PASS a tool that would put a node where another stands is refused and told where there is room; put there, nothing overlaps');
    if (process.env.ADAM_SHOTS) await shot('canvas-free');
  }

  // Nodes selected: Shift with a click, and a rectangle drawn from bare page; Delete takes them
  // away and Ctrl+Z brings them back.
  {
    const selectedNow = () => js(`[...document.querySelectorAll('#canvas [data-selected="true"]')].map(n => n.dataset.blockId ?? n.dataset.panelId)`);
    for (const selector of [text, picture]) {
      const p = await wait(() => pointOn(selector));
      send({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1, modifiers: ['shift'] });
      send({ type: 'mouseUp', x: p.x, y: p.y, button: 'left', clickCount: 1, modifiers: ['shift'] });
      await pause(120);
    }
    await wait(async () => (await selectedNow()).length === 2);
    send({ type: 'keyDown', keyCode: 'Escape' }); send({ type: 'keyUp', keyCode: 'Escape' });
    await wait(async () => (await selectedNow()).length === 0);
    // A rectangle from the foot of the page up over the widget placed there.
    const w = await boxOf('#canvas .panel[data-panel-id="' + placed.id + '"]');
    const r = await page();
    const from = { x: Math.min(r.left + r.width - 30, w.right + 60), y: Math.min(r.top + r.height - 10, w.bottom + 40) };
    send({ type: 'mouseMove', x: from.x, y: from.y });
    send({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 8; i++) { send({ type: 'mouseMove', x: Math.round(from.x + (w.left + 20 - from.x) * i / 8), y: Math.round(from.y + (w.top + 20 - from.y) * i / 8), button: 'left', modifiers: ['leftButtonDown'] }); await pause(25); }
    send({ type: 'mouseUp', x: w.left + 20, y: w.top + 20, button: 'left', clickCount: 1 });
    await wait(async () => (await selectedNow()).includes(placed.id)).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify([await selectedNow(), w, from])); });
    const had = (await doc()).panels.length;
    send({ type: 'keyDown', keyCode: 'Delete' }); send({ type: 'keyUp', keyCode: 'Delete' });
    await wait(async () => (await doc()).panels.length === had - 1);
    undo();
    await wait(async () => (await doc()).panels.length === had);
    console.log('PASS nodes are selected with Shift and a click or a rectangle from bare page; Delete takes the selected away, and Ctrl+Z brings them back');
  }

  // The text block is a node too: with the layout key held it is outlined, with a tab and a grip
  // on each side; its right side dragged in makes it narrower, its text set anew in narrower
  // columns, and one Ctrl+Z makes it fill the page again. The page stays as large.
  {
    const whole = await page();
    const flow = (await call('canvas.write', { markdown: 'Text of the page. ' + line.repeat(6) })).blockIds[0];
    assert.equal((await call('page.read', {})).blocks.find((block) => block.id === flow).place, undefined, 'written with no place: in the text block');
    const columnsNow = () => js(`[...document.querySelectorAll('#canvas > .column')].map(n => { const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width)]; })`);
    const full = await columnsNow();
    await hold();
    send({ type: 'mouseMove', x: whole.left + 40, y: whole.top + whole.height - 30, modifiers: [MOD] });
    send({ type: 'mouseMove', x: whole.left + 41, y: whole.top + whole.height - 30, modifiers: [MOD] });
    const grip = await wait(() => js(`(() => { const g = document.querySelector('.text-frame-grip[data-side="right"]'); if (!g?.isConnected || !document.querySelector('.text-frame-tab')?.isConnected) return null; const r = g.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height * .9) }; })()`));
    const to = Math.round(whole.left + whole.width * 2 / 3);
    send({ type: 'mouseMove', x: grip.x, y: grip.y, modifiers: [MOD] });
    send({ type: 'mouseDown', x: grip.x, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    for (let i = 1; i <= 10; i++) { send({ type: 'mouseMove', x: Math.round(grip.x + (to - grip.x) * i / 10), y: grip.y, button: 'left', modifiers: [MOD, 'leftButtonDown'] }); await pause(25); }
    send({ type: 'mouseUp', x: to, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    release();
    const narrow = await wait(async () => { const block = (await call('page.read', {})).textBlock; return Math.abs(block.width - 66.67) < 2 && block; }).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify((await call('page.read', {})).textBlock)); });
    const narrower = await wait(async () => { const now = await columnsNow(); return now.length === full.length && now[0][1] < full[0][1] - 20 && now; });
    assert(narrower.at(-1)[0] + narrower.at(-1)[1] <= whole.left + whole.width * 2 / 3 + 4, 'its columns are within it: ' + JSON.stringify([narrower, whole]));
    const still = await page();
    assert(Math.abs(still.width - whole.width) < 3 && Math.abs(still.height - whole.height) < 3, 'the page is as large as it was: ' + JSON.stringify([whole, still]));
    undo();
    await wait(async () => (await call('page.read', {})).textBlock.width === 100);
    console.log('PASS the text block is a node: its side dragged in makes it narrower, its text in narrower columns, the page as large; one Ctrl+Z makes it fill the page again (' + JSON.stringify(narrow) + ')');

    // A paragraph lifted out of the text stands free where it was; back into the text, it is in it again.
    await openMenu(await wait(() => pointOn(blockSel(flow), .2)));
    await wait(() => js(`!!${menuButton('Lift out of the text')}`));
    await js(`${menuButton('Lift out of the text')}.click()`);
    const lifted = await wait(async () => { const place = await placeOf(flow); return place && place; });
    await wait(() => js(`document.querySelector(${JSON.stringify(blockSel(flow))})?.dataset.free === 'true'`));
    await openMenu(await wait(() => pointOn(blockSel(flow), .2)));
    await wait(() => js(`!!${menuButton('Back into the text')}`));
    await js(`${menuButton('Back into the text')}.click()`);
    await wait(async () => (await placeOf(flow)) === undefined);
    await wait(() => js(`!!document.querySelector('#canvas > .column ' + ${JSON.stringify('.block[data-block-id="' + flow + '"]')})`));
    console.log('PASS a paragraph is lifted out of the text from its menu, to stand free where it was, and put back into it (' + JSON.stringify(lifted) + ')');
    // Dragged, with the layout key, to open space beside the text block, it is lifted out where it
    // is let go; dragged over the text it only changes its place in the text, unless Shift is held.
    {
      const dragOut = async (to, also = []) => {
        const from = await wait(() => pointOn(blockSel(flow), .2));
        const held = [MOD, ...also];
        await hold();
        send({ type: 'mouseMove', x: from.x, y: from.y, modifiers: held });
        send({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1, modifiers: held });
        for (let i = 1; i <= 10; i++) { send({ type: 'mouseMove', x: Math.round(from.x + (to.x - from.x) * i / 10), y: Math.round(from.y + (to.y - from.y) * i / 10), button: 'left', modifiers: [...held, 'leftButtonDown'] }); await pause(25); }
        await pause(150);
        send({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1, modifiers: held });
        release();
      };
      const back = async () => { await call('canvas.place', { blockId: flow, automatic: true }); await wait(async () => (await placeOf(flow)) === undefined); await wait(() => js(`!!document.querySelector('#canvas > .column ' + ${JSON.stringify('.block[data-block-id="' + flow + '"]')})`)); };
      const area = await page();
      // Over the text block (it fills the page): still of the text.
      await dragOut({ x: Math.round(area.left + area.width * .75), y: Math.round(area.top + area.height * .6) });
      await pause(400);
      assert.equal(await placeOf(flow), undefined, 'dragged over the text block it stays in the text');
      // With Shift held: lifted out there.
      await dragOut({ x: Math.round(area.left + area.width * .75), y: Math.round(area.top + area.height * .6) }, ['shift']);
      const shifted = await wait(async () => { const place = await placeOf(flow); return place && place; });
      assert(shifted.x > 41 && shifted.y > 30, 'it stands where it was let go: ' + JSON.stringify(shifted));
      await wait(() => js(`document.querySelector(${JSON.stringify(blockSel(flow))})?.dataset.free === 'true'`));
      undo();
      await wait(async () => (await placeOf(flow)) === undefined);
      // The text block made narrower: the room beside it is open space.
      await call('canvas.layout', { textBlock: { x: 0, width: 50 } });
      await wait(async () => (await call('page.read', {})).textBlock.width === 50);
      await pause(300);
      await dragOut({ x: Math.round(area.left + area.width * .7), y: Math.round(area.top + area.height * .4) });
      const beside = await wait(async () => { const place = await placeOf(flow); return place && place; });
      assert(beside.x > 45 && beside.y > 15 && beside.y < 60, 'let go beside the text block, it stands there: ' + JSON.stringify(beside));
      await back();
      await call('canvas.layout', { textBlock: { x: 0, width: 100 } });
      await wait(async () => (await call('page.read', {})).textBlock.width === 100);
      console.log('PASS a paragraph dragged to open space beside the text block is lifted out where it is let go, and anywhere with Shift held; over the text it stays in it (' + JSON.stringify([shifted, beside]) + ')');
    }
    await call('canvas.erase', { blockIds: [flow] });
    // (Back to the page the picture is on: the block the view was at is gone.)
    await call('canvas.goto', { blockId: pictureId });
    await wait(() => js(`!!document.querySelector(${JSON.stringify(picture)})`));
  }

  // What an older canvas, of a grid of cells, placed by cell: a free node where its cell was.
  {
    const now = await doc();
    const older = now.blocks.map((block) => (block.id === pictureId ? (({ place: _place, ...rest }) => ({ ...rest, cell: { col: 4, colSpan: 2 } }))(block) : block));
    await call('canvas.save', { baseRevision: now.revision, canvas: { ...now, blocks: older, canvases: { ...now.canvases, [fresh.canvas]: { grid: true, columns: 6 } } } });
    await wait(async () => { const place = await placeOf(pictureId); return place && Math.abs(place.x - 50) < .5 && Math.abs(place.width - 33.33) < .5; })
      .catch(async (error) => { const d = await doc(); throw Error(error.message + ' ' + JSON.stringify([await placeOf(pictureId), d.canvases, d.blocks.find((block) => block.id === pictureId)]).slice(0, 500)); });
    const drawn = await stable(picture);
    const r = await page();
    assert(Math.abs(drawn.left - (r.left + r.width / 2)) < 4 && Math.abs(drawn.width - r.width / 3) < 6, 'from the middle of the page, a third wide: ' + JSON.stringify([drawn, r]));
    console.log('PASS what an older canvas of a grid placed by cell is a free node where its cell was');
  }

  // New page (+ in the strip), then a click on the empty page before anything is typed: the page
  // stays, with the caret on it, and what is typed is written there.
  {
    const pagesNow = () => js(`[...document.querySelectorAll('#pages ol button[data-page]')].map(b => b.getAttribute('aria-current') === 'page')`);
    const had = (await pagesNow()).length;
    const canvasesBefore = new Set((await doc()).blocks.map((block) => block.canvas ?? ''));
    const plus = await js(`(() => { const b = [...document.querySelectorAll('#pages ol button')].find(b => b.textContent === '+'); const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    send({ type: 'mouseDown', x: plus.x, y: plus.y, button: 'left', clickCount: 1 }); send({ type: 'mouseUp', x: plus.x, y: plus.y, button: 'left', clickCount: 1 });
    await wait(async () => { const now = await pagesNow(); return now.length === had + 1 && now.at(-1); });
    const mid = await js(`(() => { const c = document.querySelector('#canvas > .column').getBoundingClientRect(); return { x: Math.round(c.x + c.width / 2), y: Math.round(c.y + c.height * .8) }; })()`);
    send({ type: 'mouseDown', x: mid.x, y: mid.y, button: 'left', clickCount: 1 }); send({ type: 'mouseUp', x: mid.x, y: mid.y, button: 'left', clickCount: 1 });
    await pause(600);
    const still = await pagesNow();
    assert(still.length === had + 1 && still.at(-1), 'the new page stays, and is the one showing, after a click on it: ' + JSON.stringify(still));
    for (const letter of 'new') { send({ type: 'char', keyCode: letter }); await pause(60); }
    const writtenThere = await wait(async () => (await doc()).blocks.find((block) => !canvasesBefore.has(block.canvas ?? '') && (block.runs ?? []).map((run) => run.text).join('') === 'new'));
    assert(writtenThere.canvas, 'written on a canvas of its own');
    console.log('PASS a new page clicked on before anything is typed stays, and what is typed is written on it');
    send({ type: 'keyDown', keyCode: 'Escape' }); send({ type: 'keyUp', keyCode: 'Escape' });
  }

  // The text makes way for what stands free on its page: its lines go beside a node that leaves
  // room for them and pass below one that does not, and none runs under it.
  {
    const made = await call('page.new', {});
    await wait(() => js(`!!document.querySelector('#canvas .block[data-block-id="${made.blockId}"]')`));
    await call('canvas.write', { markdown: Array.from({ length: 9 }, (_, index) => 'Paragraph ' + (index + 1) + ' of the text. ' + line.repeat(5)).join('\n\n') });
    const beside = (await call('canvas.write', { markdown: svg, x: 0, y: 20, width: 16.67 })).blockIds[0];
    const node = blockSel(beside);
    // The lines of the page's text, and the node's box: [those that meet the box, those beside it].
    const lines = (selector) => js(`(() => {
      const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      const meet = [], beside = [];
      for (const block of document.querySelectorAll('#canvas > .column > .block')) {
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          const range = document.createRange(); range.selectNodeContents(text);
          for (const r of range.getClientRects()) {
            if (!r.width || r.bottom <= box.top + 1 || r.top >= box.bottom - 1) continue;
            if (r.left < box.right - 1 && r.right > box.left + 1) meet.push([Math.round(r.left), Math.round(r.top), Math.round(r.right)]);
            else if (r.left >= box.right - 1 && r.left < box.right + 60) beside.push(Math.round(r.left - box.right));
          }
        }
      }
      return { meet, beside: beside.length, gap: beside.length ? Math.min(...beside) : null, box: [Math.round(box.left), Math.round(box.top), Math.round(box.right), Math.round(box.bottom)],
        cut: [...document.querySelectorAll('#canvas > .column')].filter(c => c.dataset.overflow === 'true').length };
    })()`);
    await stable(node);
    const wrapped = await wait(async () => { const now = await lines(node); return !now.meet.length && now.beside > 3 && now; }).catch(async () => assert.fail('the text goes beside the node, not under it: ' + JSON.stringify(await lines(node))));
    assert(wrapped.gap >= 3 && wrapped.gap < 40, 'with a little clear space between them: ' + JSON.stringify(wrapped));
    assert.equal(wrapped.cut, 0, 'and no column is cut off at its foot');
    if (process.env.ADAM_SHOTS) await shot('canvas-wrap-beside');
    // As wide as the column of text it stands in: the lines pass below it.
    await call('canvas.place', { blockId: beside, x: 0, width: 50, y: 12 });
    await stable(node);
    const below = await wait(async () => { const now = await lines(node); return !now.meet.length && now; }).catch(async () => assert.fail('no line runs under a node as wide as the column: ' + JSON.stringify(await lines(node))));
    assert.equal(below.cut, 0, 'and no column is cut off at its foot');
    if (process.env.ADAM_SHOTS) await shot('canvas-wrap-below');
    // Back in the text, it is in the column as any picture is, and nothing is kept clear for it.
    await call('canvas.place', { blockId: beside, automatic: true });
    await wait(() => js(`[...document.querySelectorAll('#canvas .voice-wrap')].every(n => n.hidden || (n.dataset.wrapOf ?? 'voice') === 'voice')`));
    console.log('PASS the text makes way for a free node: beside one that leaves room (' + wrapped.beside + ' lines, ' + wrapped.gap + 'px clear), below one as wide as the column, and none under it');
  }

  // A text block of several blocks is one node: a box that holds them, in order, where the first
  // of them was put. Given a height that its text is longer than, it goes on on the next page.
  {
    const fresh = await call('page.new', {});
    await call('canvas.goto', { blockId: fresh.blockId });
    const head = (await call('canvas.write', { markdown: '## Beside', x: 55, y: 10, width: 40 })).blockIds[0];
    const more = (await call('canvas.write', { markdown: 'First of the box. ' + line.repeat(3) + '\n\nSecond of the box. ' + line.repeat(3) + '\n\nLast of the box.', after: fresh.blockId })).blockIds;
    const now = await doc();
    const ids = new Set([head, ...more]);
    await call('canvas.save', { baseRevision: now.revision, canvas: { ...now, blocks: now.blocks.map((block) => (ids.has(block.id) ? { ...block, text: 't-check' } : block)) } });
    const box = '#canvas > .text-block[data-text-id="t-check"]:not([data-echo])';
    await wait(() => js(`document.querySelectorAll(${JSON.stringify(box + ' > .text-flow > .block')}).length === ${ids.size}`));
    const held = await js(`(() => { const n = document.querySelector(${JSON.stringify(box)}); const r = n.getBoundingClientRect(); const inner = [...n.querySelectorAll('.block')].map(b => b.getBoundingClientRect());
      return { ids: [...n.querySelectorAll('.block')].map(b => b.dataset.blockId), within: inner.every(b => b.left >= r.left - 1 && b.right <= r.right + 1 && b.top >= r.top - 1 && b.bottom <= r.bottom + 1), inOrder: inner.every((b, i) => !i || b.top >= inner[i - 1].bottom - 1),
        left: r.left, width: r.width, inText: document.querySelectorAll('#canvas > .column .block').length }; })()`);
    assert.deepEqual(held.ids, [head, ...more], 'its blocks, in order: ' + JSON.stringify(held));
    assert(held.within && held.inOrder, 'each within the box, one under the other: ' + JSON.stringify(held));
    const area = await page();
    assert(Math.abs(held.left - (area.left + area.width * .55)) < 6 && Math.abs(held.width - area.width * .4) < 8, 'the box is where its first block was put: ' + JSON.stringify([held, area]));
    const stored = (await doc()).blocks.filter((block) => block.text === 't-check');
    assert.deepEqual(stored.map((block) => Boolean(block.place)), [true, false, false, false], 'its box is kept with its first block only');
    console.log('PASS a text block of several blocks is one box on the page holding them in order, where its first block was put');

    // By hand, with the layout key: the box moves as one; a block dragged onto it goes into it;
    // with Alt, one of its blocks is taken out and stands alone.
    {
      const boxAt = () => js(`(() => { const r = document.querySelector(${JSON.stringify(box)}).getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })()`);
      const dragFrom = async (from, to, also = []) => {
        const held = [MOD, ...also];
        send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: held }); await pause(120);
        send({ type: 'mouseMove', x: from.x, y: from.y, modifiers: held });
        send({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1, modifiers: held });
        for (let i = 1; i <= 10; i++) { send({ type: 'mouseMove', x: Math.round(from.x + (to.x - from.x) * i / 10), y: Math.round(from.y + (to.y - from.y) * i / 10), button: 'left', modifiers: [...held, 'leftButtonDown'] }); await pause(25); }
        await pause(200);
        send({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1, modifiers: held });
        release();
      };
      const was = await boxAt();
      const grab = await pointOn(blockSel(more[0]), .3);
      await dragFrom(grab, { x: Math.round(grab.x - area.width * .15), y: Math.round(grab.y + area.height * .2) });
      const moved = await wait(async () => { const now = await boxAt(); return now.left < was.left - area.width * .1 && now.top > was.top + area.height * .1 && now; })
        .catch(async () => assert.fail('the box moved as one: ' + JSON.stringify([was, await boxAt()])));
      const kept = () => doc().then((d) => d.blocks.filter((block) => block.text === 't-check'));
      const after = await wait(async () => { const now = await kept(); return now[0].place.x < .5 && now[0].at > .2 && now; }).catch(async () => assert.fail('its place is kept with its first block: ' + JSON.stringify((await kept()).map((block) => [block.place, block.at]))));
      assert.equal(after.length, ids.size, 'all of its blocks are still in it');
      assert(after.slice(1).every((block) => !block.place), 'and only its first block has the place: ' + JSON.stringify(after.map((block) => [block.place, block.at])));
      undo();
      await wait(async () => Math.abs((await boxAt()).left - was.left) < 3);
      // A paragraph of the page's own text, dragged onto the box: it is in it, among its blocks where it is let go.
      const loose = (await call('canvas.write', { markdown: 'A paragraph of the page.', after: fresh.blockId })).blockIds[0];
      await wait(() => js(`!!document.querySelector('#canvas > .column ' + ${JSON.stringify('.block[data-block-id="' + loose + '"]')})`));
      const target = await boxAt();
      await dragFrom(await pointOn(blockSel(loose), .2), { x: Math.round(target.left + target.width / 2), y: Math.round(target.top + target.height - 6) });
      await wait(async () => (await doc()).blocks.find((block) => block.id === loose)?.text === 't-check').catch(async () => assert.fail('dragged onto the box it is in it: ' + JSON.stringify((await doc()).blocks.find((block) => block.id === loose))));
      await wait(() => js(`[...document.querySelectorAll(${JSON.stringify(box + ' > .text-flow > .block')})].some(n => n.dataset.blockId === ${JSON.stringify(loose)})`))
        .catch(async () => assert.fail('it shows in the box, among its blocks: ' + JSON.stringify([loose, await js(`[...document.querySelectorAll('#canvas .block')].map(n => [n.dataset.blockId?.slice(0, 6), n.parentElement.className, n.textContent.slice(0, 12)])`), (await doc()).blocks.map((block) => [block.id.slice(0, 6), block.text, Boolean(block.place)])])));
      // With Alt, that paragraph alone is taken out of it: it stands by itself where it is let go.
      const out = { x: Math.round(area.left + area.width * .2), y: Math.round(area.top + area.height * .7) };
      await dragFrom(await pointOn(blockSel(loose), .2), out, ['alt']);
      const alone = await wait(async () => { const block = (await doc()).blocks.find((item) => item.id === loose); return block && !block.text && block.place && block; })
        .catch(async () => assert.fail('taken out with Alt it stands alone: ' + JSON.stringify((await doc()).blocks.find((block) => block.id === loose))));
      assert(alone.place.x < .35 && alone.at > .5, 'where it was let go: ' + JSON.stringify(alone));
      assert.equal((await doc()).blocks.filter((block) => block.text === 't-check').length, ids.size, 'and the box holds what it held');
      await call('canvas.erase', { blockIds: [loose] });
      await call('canvas.goto', { blockId: fresh.blockId });
      await wait(() => js(`!!document.querySelector(${JSON.stringify(box)})`));
      console.log('PASS by hand a text block of several moves as one box, a paragraph dragged onto it goes into it, and with Alt one of its blocks is taken out to stand alone (' + JSON.stringify([moved.left - was.left, alone.place, alone.at].map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v))) + ')');
    }

    // A height its text is longer than: it shows what fits, and the rest is on the next page.
    await call('canvas.place', { blockId: head, height: 14 });
    const pages = () => js(`document.querySelectorAll('#pages ol button').length`);
    const before = await pages();
    const paged = await wait(() => js(`(() => { const n = document.querySelector(${JSON.stringify(box)}); if (n?.dataset.paged !== 'true') return null; const r = n.getBoundingClientRect(); const c = document.getElementById('canvas').getBoundingClientRect();
      const seen = [...n.querySelectorAll('.block')].filter(b => { const q = b.getBoundingClientRect(); return q.left < r.right - 2 && q.right > r.left + 2; }).map(b => b.dataset.blockId);
      return { height: r.height, page: c.height, seen, part: n.dataset.part, echoes: document.querySelectorAll('#canvas > .text-block[data-echo]').length }; })()`));
    assert(paged.seen.length < ids.size && paged.seen[0] === head, 'the box shows the first of its text only: ' + JSON.stringify(paged));
    const turned = await wait(async () => { const count = await pages(); const echoes = await js(`document.querySelectorAll('#canvas > .text-block[data-echo]').length`); return (count > before || echoes > 0) && { count, echoes }; })
      .catch(async () => assert.fail('the rest of it is on a page after: ' + JSON.stringify([before, await pages(), paged])));
    // (The pages side by side: the rest shows beside, a copy; one page across: turn to it.)
    if (!turned.echoes) {
      await js(`(() => { const all = [...document.querySelectorAll('#pages ol button')]; const at = all.findIndex(b => b.getAttribute('aria-current') === 'page'); all[at + 1]?.click(); })()`);
    }
    const rest = await wait(() => js(`(() => { const all = [...document.querySelectorAll('#canvas > .text-block[data-text-id="t-check"]')].filter(n => Number(n.dataset.part) > 0); const n = all[0]; if (!n) return null; const r = n.getBoundingClientRect();
      const seen = [...n.querySelectorAll('.block')].filter(b => { const q = b.getBoundingClientRect(); return q.left < r.right - 2 && q.right > r.left + 2 && q.height > 0; }).map(b => b.textContent.slice(0, 16));
      return seen.length ? { part: n.dataset.part, seen, columns: document.querySelectorAll('#canvas > .column .block').length } : null; })()`))
      .catch(async () => assert.fail('the rest shows on the page after: ' + JSON.stringify(await js(`[...document.querySelectorAll('#canvas > .text-block')].map(n => [n.dataset.textId, n.dataset.part, n.dataset.paged, n.dataset.echo])`))));
    assert(rest.seen.some((text) => text.startsWith('Last of the box')), 'with its last block: ' + JSON.stringify(rest));
    console.log('PASS a text block given a height its text is longer than shows what fits, and goes on on the next page (' + JSON.stringify([paged.seen.length, turned, rest]) + ')');
    await call('canvas.goto', { blockId: fresh.blockId });
  }

  await call('chapter.open', { chapterId: before });
  await call('chapter.delete', { chapterId: own });
  await call('workspace.configure', { columns: set.columns, autoColumns: set.autoColumns !== false });
}

module.exports = { verifyCanvasLayout };
