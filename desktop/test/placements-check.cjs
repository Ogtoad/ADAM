// Real-app check for placements (canvas/layout/placements.mjs): what is on a canvas moves by one
// operation, whatever it holds. A selection of a paragraph, a picture and a widget, in a canvas of
// four separate columns of unequal widths, is Ctrl-dragged a column to the left from several
// points of the picture: all three go a column to the left and keep their places beside each
// other; one Ctrl+Z puts all three back, Ctrl+Shift+Z moves them again, and the chapter opened
// again has them there. In a canvas whose text flows, the same selection dragged goes to another
// place in the text, in the order it was in.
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

async function verifyPlacements({ window, call }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  window.focus();
  contents.focus();
  await wait(() => js('document.hasFocus()'));
  const before = (await call('canvas.read', {})).chapterId;
  const own = (await call('chapter.create', { title: 'Placements check' })).chapterId;
  await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Placements check');
  const doc = () => call('canvas.read', {});
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#888"/></svg>';
  const textId = (await call('canvas.write', { markdown: 'A paragraph that moves with the others.' })).blockIds[0];
  const pictureId = (await call('canvas.write', { markdown: svg, after: textId })).blockIds[0];
  const tailId = (await call('canvas.write', { markdown: 'The paragraph the others are dropped after.', after: pictureId })).blockIds[0];
  const widgetId = (await call('widget.create', { title: 'Tally', spec: { elements: [{ kind: 'text', text: 'a widget' }] } })).panelId;
  await wait(() => js(`!!document.querySelector('#canvas .panel[data-panel-id="${widgetId}"]')`));

  // The three put somewhere on the page, free nodes from then on: the paragraph and the widget
  // from a quarter of the way across, the picture from the middle, each a quarter of the page
  // wide (places are in hundredths of the page: three of its twelve columns are 25).
  await call('canvas.place', { blockId: textId, x: 25, width: 25, y: 10 });
  await call('canvas.place', { blockId: pictureId, x: 50, width: 25, y: 30 });
  await call('canvas.place', { panelId: widgetId, x: 25, width: 25, y: 72 });
  await call('canvas.place', { blockId: tailId, x: 75, width: 25, y: 90 });
  const places = async () => {
    const page = await call('page.read', {});
    const of = (id) => (page.blocks.find((block) => block.id === id) ?? page.panels.find((panel) => panel.id === id)).place;
    return { text: of(textId), picture: of(pictureId), widget: of(widgetId) };
  };
  const boxOf = (selector) => js(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); if (!n) return null; const r = n.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) }; })()`);
  // (Brought into view first; and where the middle is asked for and is covered, by the voice
  // widget say, another point of it will do.)
  const pointOn = (selector, share) => js(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); if (!n) return null; const v = n.getBoundingClientRect(); if (v.top < 0 || v.bottom > innerHeight) n.scrollIntoView({ block: 'center' }); const r = n.getBoundingClientRect(); for (const fx of ${share} === .5 ? [.5, .3, .7, .15, .85] : [${share}]) for (const fy of [.5, .3, .7, .15, .85, .05, .95]) { const x = Math.round(r.left + r.width * fx), y = Math.round(r.top + r.height * fy); if (n.contains(document.elementFromPoint(x, y))) return { x, y }; } return null; })()`);
  const text = '#canvas .block[data-block-id="' + textId + '"]';
  const picture = '#canvas .block[data-block-id="' + pictureId + '"]';
  const widget = '#canvas .panel[data-panel-id="' + widgetId + '"]';
  // The area of the page things stand in: between its margins.
  const area = () => js(`(() => { const c = document.getElementById('canvas'); const r = c.getBoundingClientRect(); const s = getComputedStyle(c); const k = r.width / c.offsetWidth; const pl = parseFloat(s.paddingLeft) * k, pr = parseFloat(s.paddingRight) * k, pt = parseFloat(s.paddingTop) * k, pb = parseFloat(s.paddingBottom) * k; return { left: Math.round(r.left + pl), top: Math.round(r.top + pt), width: Math.round(r.width - pl - pr), height: Math.round(r.height - pt - pb) }; })()`);
  const pageWide = async () => (await area()).width;
  await wait(async () => { const [a, b, wide] = [await boxOf(text), await boxOf(picture), await pageWide()]; return a && b && Math.abs(b.left - a.left - wide / 4) < 6; });
  await pause(600);
  const start = await places();
  assert.deepEqual([start.text.x, start.picture.x, start.widget.x], [25, 50, 25]);
  console.log('PASS a paragraph, a picture and a widget each stand where they were put on the page (' + JSON.stringify(start) + ')');

  // (Not writing: a check before this one may have left the caret in the text, and Shift with a
  // click then selects text, not nodes.)
  send({ type: 'keyDown', keyCode: 'Escape' }); send({ type: 'keyUp', keyCode: 'Escape' });
  await wait(() => js(`document.getElementById('canvas').dataset.editing !== 'true'`));
  // All three selected: Shift with a click on each.
  const selected = () => js(`[...document.querySelectorAll('#canvas [data-selected="true"]')].map(n => n.dataset.blockId ?? n.dataset.panelId).sort()`);
  const selectAll = async () => {
    for (const [selector, id] of [[text, textId], [picture, pictureId], [widget, widgetId]]) {
      if ((await selected()).includes(id)) continue;
      const p = await wait(() => pointOn(selector, .5));
      send({ type: 'mouseMove', x: p.x, y: p.y, modifiers: ['shift'] });
      send({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1, modifiers: ['shift'] });
      send({ type: 'mouseUp', x: p.x, y: p.y, button: 'left', clickCount: 1, modifiers: ['shift'] });
      await pause(120);
    }
    await wait(async () => (await selected()).length === 3).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify(await selected())); });
  };
  await selectAll();
  assert.deepEqual(await selected(), [textId, pictureId, widgetId].sort());
  console.log('PASS blocks and a widget are selected together');

  const hold = async () => { send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] }); await pause(120); };
  const undo = () => { send({ type: 'keyDown', keyCode: 'z', modifiers: [MOD] }); send({ type: 'keyUp', keyCode: 'z', modifiers: [MOD] }); };
  const redo = () => { send({ type: 'keyDown', keyCode: 'Z', modifiers: [MOD, 'shift'] }); send({ type: 'keyUp', keyCode: 'Z', modifiers: [MOD, 'shift'] }); };
  // (Places compare within a sixth of a column (a column: a twelfth of the page, 8.33) and a little of the page's height: a node let go
  // comes to rest on the line nearest it.)
  const near = (a, b) => ['text', 'picture', 'widget'].every((key) => Math.abs(a[key].x - b[key].x) < 1.5 && Math.abs((a[key].width ?? 0) - (b[key].width ?? 0)) < 1.5 && Math.abs((a[key].y ?? 0) - (b[key].y ?? 0)) < 3.5);
  const moved = (by) => Object.fromEntries(Object.entries(start).map(([key, place]) => [key, { ...place, x: place.x + by * 100 / 12 }]));
  const left = moved(-3);
  // The picture grabbed at its left, its middle and its right, and let go three columns to the
  // left: wherever it is grabbed, the three go three columns to the left, and the page shows a
  // line they came to rest on while they are held.
  for (const share of [.15, .5, .85]) {
    const grab = await wait(() => pointOn(picture, share));
    const dx = -Math.round(await pageWide() / 4);
    await hold();
    send({ type: 'mouseMove', x: grab.x, y: grab.y, modifiers: [MOD] });
    send({ type: 'mouseDown', x: grab.x, y: grab.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    for (let i = 1; i <= 10; i++) { send({ type: 'mouseMove', x: Math.round(grab.x + dx * i / 10), y: grab.y, button: 'left', modifiers: [MOD, 'leftButtonDown'] }); await pause(25); }
    // Before it is let go, the page shows all three where they would land, and the line taken.
    const from = await boxOf(text);
    await wait(async () => { const now = await boxOf(text); return now && Math.abs(now.left - (await area()).left) < 8; })
      .catch(async (error) => { throw Error(error.message + ' grabbed at ' + share + ': ' + JSON.stringify([from, await boxOf(text), await boxOf(picture)])); });
    assert((await js(`document.querySelectorAll('.guide-line').length`)) > 0, 'a guide shows the line it comes to rest on');
    send({ type: 'mouseUp', x: grab.x + dx, y: grab.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    send({ type: 'keyUp', keyCode: MOD_KEY });
    await wait(async () => near(await places(), left)).catch(async (error) => { throw Error(error.message + ' grabbed at ' + share + ': ' + JSON.stringify(await places())); });
    assert.equal(await js(`document.querySelectorAll('.guide-line').length`), 0, 'let go: no guide stays');
    // One step back: all three where they were.
    undo();
    await wait(async () => near(await places(), start)).catch(async (error) => { throw Error(error.message + ' undone, grabbed at ' + share + ': ' + JSON.stringify(await places())); });
    await pause(400);
  }
  console.log('PASS a selection of a paragraph, a picture and a widget, Ctrl-dragged by the picture\'s left, middle or right, goes three columns to the left as one, shown with a guide before it is let go; one Ctrl+Z puts all three back');
  redo();
  await wait(async () => near(await places(), left));
  // The chapter opened again: they are where they were moved to.
  await call('chapter.open', { chapterId: before });
  await call('chapter.open', { chapterId: own });
  await wait(async () => { const now = await boxOf(text); return now && Math.abs(now.left - (await area()).left) < 8; });
  assert(near(await places(), left), JSON.stringify(await places()));
  console.log('PASS Ctrl+Shift+Z moves them again, and the chapter opened again has them there (' + JSON.stringify(await places()) + ')');
  // Dragged far to the left and a little down, the group stops at the page's edge: none leaves
  // the canvas, and they keep their places beside each other.
  {
    await selectAll();
    const grab = await wait(() => pointOn(picture, .5));
    await hold();
    send({ type: 'mouseMove', x: grab.x, y: grab.y, modifiers: [MOD] });
    send({ type: 'mouseDown', x: grab.x, y: grab.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    // (To just inside the page's left edge: a point beside the page is no place to let go.)
    const edge = (await area()).left + 6;
    for (let i = 1; i <= 10; i++) { send({ type: 'mouseMove', x: Math.round(grab.x - (grab.x - edge) * i / 10), y: grab.y + 4 * i, button: 'left', modifiers: [MOD, 'leftButtonDown'] }); await pause(25); }
    send({ type: 'mouseUp', x: edge, y: grab.y + 40, button: 'left', clickCount: 1, modifiers: [MOD] });
    send({ type: 'keyUp', keyCode: MOD_KEY });
    const now = await wait(async () => { const at = await places(); return at.picture.y > left.picture.y + 1 && at; }).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify(await places())); });
    assert(Math.abs(now.text.x) < 1.5 && Math.abs(now.picture.x - 25) < 1.5 && Math.abs(now.widget.x) < 1.5, 'the group stops at the page\'s edge: ' + JSON.stringify(now));
    const down = now.picture.y - left.picture.y;
    assert(Math.abs(now.text.y - left.text.y - down) < 3.5 && Math.abs(now.widget.y - left.widget.y - down) < 3.5, 'all three went down by as much: ' + JSON.stringify([left, now]));
    console.log('PASS dragged past the edge the group stops at the page\'s edge, and goes down as one (' + JSON.stringify(now) + ')');
  }

  // The side of one of the three dragged two columns out: all three are made two columns wider,
  // the widget too, and one Ctrl+Z makes them as they were.
  {
    const spans = async () => { const now = await places(); return [now.text.width, now.picture.width, now.widget.width]; };
    const was = await spans();
    await selectAll();
    const on = await wait(() => pointOn(picture, .5));
    await hold();
    send({ type: 'mouseMove', x: on.x + 1, y: on.y, modifiers: [MOD] });
    send({ type: 'mouseMove', x: on.x, y: on.y, modifiers: [MOD] });
    const grip = await wait(() => js(`(() => { const g = document.querySelector('.edge-grip[data-side="end"]'); if (!g?.isConnected) return null; const r = g.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + Math.min(20, r.height / 2)) }; })()`));
    const to = Math.round(grip.x + await pageWide() / 6);
    send({ type: 'mouseMove', x: grip.x, y: grip.y, modifiers: [MOD] });
    send({ type: 'mouseDown', x: grip.x, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    for (let i = 1; i <= 10; i++) { send({ type: 'mouseMove', x: Math.round(grip.x + (to - grip.x) * i / 10), y: grip.y, button: 'left', modifiers: [MOD, 'leftButtonDown'] }); await pause(25); }
    send({ type: 'mouseUp', x: to, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    send({ type: 'keyUp', keyCode: MOD_KEY });
    const wider = await wait(async () => { const now = await spans(); return now.every((span, at) => Math.abs(span - was[at] - 200 / 12) < 1.5) && now; }).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify([was, await spans()])); });
    undo();
    await wait(async () => (await spans()).every((span, at) => Math.abs(span - was[at]) < .45)).catch(async (error) => { throw Error(error.message + ' undone: ' + JSON.stringify([was, await spans()])); });
    console.log('PASS the side of one of three selected nodes dragged two columns out makes all three two columns wider, the widget too; one Ctrl+Z makes them as they were (' + JSON.stringify(was) + ' → ' + JSON.stringify(wider) + ')');
  }

  // Back in the text (canvas.place automatic): the same selection, dragged below the last
  // paragraph, goes after it in the order it was in, and the widget comes with it.
  for (const blockId of [textId, pictureId, tailId]) await call('canvas.place', { blockId, automatic: true });
  await call('canvas.place', { panelId: widgetId, automatic: true });
  await wait(() => js(`!document.querySelector('#canvas > [data-free="true"]')`));
  const order = async () => (await doc()).blocks.filter((block) => [textId, pictureId, tailId].includes(block.id)).map((block) => block.id);
  assert.deepEqual(await order(), [textId, pictureId, tailId]);
  await pause(800);
  await selectAll();
  {
    const grab = await wait(() => pointOn(text, .3));
    const tail = await boxOf('#canvas .block[data-block-id="' + tailId + '"]');
    const to = { x: tail.left + 40, y: tail.top + tail.height + 14 };
    await hold();
    send({ type: 'mouseMove', x: grab.x, y: grab.y, modifiers: [MOD] });
    send({ type: 'mouseDown', x: grab.x, y: grab.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    for (let i = 1; i <= 10; i++) { send({ type: 'mouseMove', x: Math.round(grab.x + (to.x - grab.x) * i / 10), y: Math.round(grab.y + (to.y - grab.y) * i / 10), button: 'left', modifiers: [MOD, 'leftButtonDown'] }); await pause(30); }
    await pause(200);
    send({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    send({ type: 'keyUp', keyCode: MOD_KEY });
    await wait(async () => JSON.stringify(await order()) === JSON.stringify([tailId, textId, pictureId])).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify([await order(), [textId, pictureId, tailId]])); });
    const anchor = (await doc()).panels.find((panel) => panel.id === widgetId).placement.blockId;
    assert([textId, pictureId].includes(anchor), 'the widget came with them: it is anchored to one of them');
    undo();
    await wait(async () => JSON.stringify(await order()) === JSON.stringify([textId, pictureId, tailId]));
    console.log('PASS back in the text the same selection goes to another place in the text in the order it was in, the widget with it, and one Ctrl+Z puts it back');
  }

  // Go to (Mod+P): from another chapter, the chapter's name typed and Enter turns to it.
  {
    const other = (await call('chapter.create', { title: 'Elsewhere for now' })).chapterId;
    await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Elsewhere for now');
    send({ type: 'keyDown', keyCode: 'Escape' }); send({ type: 'keyUp', keyCode: 'Escape' });
    send({ type: 'keyDown', keyCode: 'p', modifiers: [MOD] }); send({ type: 'keyUp', keyCode: 'p', modifiers: [MOD] });
    await wait(() => js(`document.querySelector('dialog[open]')?.dataset.view === 'goto' && document.querySelectorAll('.goto-entry[data-kind="chapter"]').length >= 2`));
    for (const letter of 'placements') { send({ type: 'char', keyCode: letter }); await pause(40); }
    await wait(() => js(`document.querySelector('.goto-entry[aria-selected="true"] .goto-label')?.textContent === 'Placements check'`));
    send({ type: 'keyDown', keyCode: 'Enter' }); send({ type: 'keyUp', keyCode: 'Enter' });
    await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Placements check' && !(await js(`!!document.querySelector('dialog[open]')`)))
      .catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify(await js(`[document.getElementById('chapter').textContent, document.querySelector('dialog[open]')?.dataset.view ?? null, document.querySelector('.goto-field')?.value ?? null, document.activeElement?.className, document.getElementById('message')?.textContent]`))); });
    console.log('PASS Go to opens with its key, narrows to what is typed, and Enter turns to the chapter chosen');
    await call('chapter.delete', { chapterId: other });
  }

  // Text of another size and font: drawn so, and kept when the block is written in.
  {
    const styled = (await call('canvas.write', { markdown: 'A [headline]{size=huge font=slab} and the rest.' })).blockIds[0];
    const drawn = await wait(() => js(`(() => { const n = document.querySelector('#canvas .block[data-block-id="${styled}"]'); const span = n?.querySelector('[data-size="huge"][data-font="slab"]'); if (!span) return null; const r = n.getBoundingClientRect(); return { ratio: parseFloat(getComputedStyle(span).fontSize) / parseFloat(getComputedStyle(n).fontSize), family: getComputedStyle(span).fontFamily, x: Math.round(r.right - 6), y: Math.round(r.bottom - 8) }; })()`));
    assert(Math.abs(drawn.ratio - 2.2) < .05 && /Rockwell/.test(drawn.family), 'drawn at its size, in its font: ' + JSON.stringify(drawn));
    send({ type: 'mouseDown', x: drawn.x, y: drawn.y, button: 'left', clickCount: 1 }); send({ type: 'mouseUp', x: drawn.x, y: drawn.y, button: 'left', clickCount: 1 });
    await wait(() => js(`document.getElementById('canvas').dataset.editing === 'true'`));
    send({ type: 'keyDown', keyCode: 'End' }); send({ type: 'keyUp', keyCode: 'End' });
    for (const letter of ' Yes') { send({ type: 'char', keyCode: letter }); await pause(50); }
    const kept = await wait(async () => { const block = (await doc()).blocks.find((item) => item.id === styled); return block.runs.map((run) => run.text).join('').endsWith('Yes') && block; });
    assert.deepEqual(kept.runs.find((run) => run.text === 'headline'), { text: 'headline', marks: [], size: 'huge', font: 'slab' }, JSON.stringify(kept.runs));
    assert.equal((await call('page.read', {})).blocks.find((block) => block.id === styled).markdown.startsWith('A [headline]{size=huge font=slab} and the rest.'), true);
    send({ type: 'keyDown', keyCode: 'Escape' }); send({ type: 'keyUp', keyCode: 'Escape' });
    console.log('PASS text of another size and font is drawn so, kept when its paragraph is written in, and read back as the Markdown that wrote it');
  }

  await call('chapter.open', { chapterId: before });
  await call('chapter.delete', { chapterId: own });
}

module.exports = { verifyPlacements };
