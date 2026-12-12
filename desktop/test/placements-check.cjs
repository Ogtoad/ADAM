// Real-app check for moving a selection (canvas/layout/placements.mjs): a text block, a picture
// and a widget, each a block of the page with a place of its own, selected with Shift and a click
// and Ctrl-dragged by the picture from several points of it, go as one; one Ctrl+Z puts all
// three back, Ctrl+Shift+Z moves them again, and the chapter opened again has them there. Then Go
// to (Mod+P), and text of another size and font kept when written in.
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
  // A new chapter has no page until something is written: a text block, a picture and a widget,
  // each with a place of its own (page units, the page's centre at 0, 0).
  const textNode = (await call('canvas.write', { markdown: 'A paragraph that moves with the others.', x: -0.45, y: -0.4, width: 0.25 })).nodes[0].id;
  const pictureNode = (await call('canvas.write', { markdown: svg, x: -0.1, y: -0.4, width: 0.2 })).nodes[0].id;
  const widgetId = (await call('widget.create', { title: 'Tally', spec: { elements: [{ kind: 'text', text: 'a widget' }] }, place: { x: -0.45, y: 0.1, width: 0.25 } })).panelId;
  const nodeSel = (id) => '#canvas .node[data-node-id="' + id + '"]';
  const text = nodeSel(textNode), picture = nodeSel(pictureNode), widget = nodeSel(widgetId);
  await wait(() => js(`!!document.querySelector(${JSON.stringify(widget)}) && !!document.querySelector(${JSON.stringify(picture)}) && !!document.querySelector(${JSON.stringify(text)})`));
  const places = async () => {
    const nodes = (await doc()).nodes;
    const of = (id) => { const n = nodes.find((node) => node.id === id); return n && { x: n.x, y: n.y, width: n.width }; };
    return { text: of(textNode), picture: of(pictureNode), widget: of(widgetId) };
  };
  // (Brought into view first; and where the middle is asked for and is covered, by the voice
  // widget say, another point of it will do.)
  const pointOn = (selector, share) => js(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); if (!n) return null; const r = n.getBoundingClientRect(); for (const fx of ${share} === .5 ? [.5, .3, .7, .15, .85] : [${share}]) for (const fy of [.5, .3, .7, .15, .85, .05, .95]) { const x = Math.round(r.left + r.width * fx), y = Math.round(r.top + r.height * fy); if (n.contains(document.elementFromPoint(x, y))) return { x, y }; } return null; })()`);
  const pageWide = () => js(`document.getElementById('canvas').getBoundingClientRect().width`);
  await pause(600);
  const start = await places();
  assert.ok(Math.abs(start.text.x + 0.45) < 0.002 && Math.abs(start.picture.x + 0.1) < 0.002 && Math.abs(start.widget.x + 0.45) < 0.002, 'each where it was put: ' + JSON.stringify(start));
  console.log('PASS a text block, a picture and a widget each stand where they were put on the page (' + JSON.stringify(start) + ')');

  // (Not writing: a check before this one may have left the caret in the text, and Shift with a
  // click then selects text, not nodes.)
  send({ type: 'keyDown', keyCode: 'Escape' }); send({ type: 'keyUp', keyCode: 'Escape' });
  await wait(() => js(`document.getElementById('canvas').dataset.editing !== 'true'`));
  // All three selected: Shift with a click on each.
  const selected = () => js(`[...document.querySelectorAll('#canvas .node[data-selected="true"]')].map(n => n.dataset.nodeId).sort()`);
  const selectAll = async () => {
    for (const [selector, id] of [[text, textNode], [picture, pictureNode], [widget, widgetId]]) {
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
  assert.deepEqual(await selected(), [textNode, pictureNode, widgetId].sort());
  console.log('PASS a text block, a picture and a widget are selected together');

  const hold = async () => { send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] }); await pause(120); };
  const undo = () => { send({ type: 'keyDown', keyCode: 'z', modifiers: [MOD] }); send({ type: 'keyUp', keyCode: 'z', modifiers: [MOD] }); };
  const redo = () => { send({ type: 'keyDown', keyCode: 'Z', modifiers: [MOD, 'shift'] }); send({ type: 'keyUp', keyCode: 'Z', modifiers: [MOD, 'shift'] }); };
  // (A node let go comes to rest on a line near it: places compare within a little of the page.)
  const near = (a, b) => ['text', 'picture', 'widget'].every((key) => Math.abs(a[key].x - b[key].x) < 0.02 && Math.abs(a[key].width - b[key].width) < 0.005 && Math.abs(a[key].y - b[key].y) < 0.02);
  const SHIFT = 0.2;
  const right = Object.fromEntries(Object.entries(start).map(([key, place]) => [key, { ...place, x: place.x + SHIFT }]));
  // The picture grabbed at its left, its middle and its right, and let go a fifth of the page to
  // the right: wherever it is grabbed, the three go as one; one Ctrl+Z puts all three back.
  for (const share of [.15, .5, .85]) {
    await selectAll();
    const grab = await wait(() => pointOn(picture, share));
    const dx = Math.round(await pageWide() * SHIFT);
    await hold();
    send({ type: 'mouseMove', x: grab.x, y: grab.y, modifiers: [MOD] });
    send({ type: 'mouseDown', x: grab.x, y: grab.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    for (let i = 1; i <= 10; i++) { send({ type: 'mouseMove', x: Math.round(grab.x + dx * i / 10), y: grab.y, button: 'left', modifiers: [MOD, 'leftButtonDown'] }); await pause(25); }
    await pause(150);
    send({ type: 'mouseUp', x: grab.x + dx, y: grab.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    send({ type: 'keyUp', keyCode: MOD_KEY });
    await wait(async () => near(await places(), right)).catch(async (error) => { throw Error(error.message + ' grabbed at ' + share + ': ' + JSON.stringify(await places())); });
    assert.equal(await js(`document.querySelectorAll('.guide-line').length`), 0, 'let go: no guide stays');
    await pause(300);
    undo();
    await wait(async () => near(await places(), start)).catch(async (error) => { throw Error(error.message + ' undone, grabbed at ' + share + ': ' + JSON.stringify(await places())); });
    await pause(400);
  }
  console.log('PASS a selection of a text block, a picture and a widget, Ctrl-dragged by the picture\'s left, middle or right, moves as one; one Ctrl+Z puts all three back');
  redo();
  await wait(async () => near(await places(), right));
  // The chapter opened again: they are where they were moved to.
  await call('chapter.open', { chapterId: before });
  await call('chapter.open', { chapterId: own });
  await wait(() => js(`!!document.querySelector(${JSON.stringify(text)})`));
  assert(near(await places(), right), JSON.stringify(await places()));
  console.log('PASS Ctrl+Shift+Z moves them again, and the chapter opened again has them there (' + JSON.stringify(await places()) + ')');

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
    // (A double click writes in it; a single click only selects it.)
    for (const clickCount of [1, 2]) { send({ type: 'mouseDown', x: drawn.x, y: drawn.y, button: 'left', clickCount }); send({ type: 'mouseUp', x: drawn.x, y: drawn.y, button: 'left', clickCount }); }
    await wait(() => js(`document.getElementById('canvas').dataset.editing === 'true'`));
    send({ type: 'keyDown', keyCode: 'End' }); send({ type: 'keyUp', keyCode: 'End' });
    for (const letter of ' Yes') { send({ type: 'char', keyCode: letter }); await pause(50); }
    const kept = await wait(async () => { const block = (await doc()).blocks.find((item) => item.id === styled); return block.runs.map((run) => run.text).join('').endsWith('Yes') && block; });
    assert.deepEqual(kept.runs.find((run) => run.text === 'headline'), { text: 'headline', marks: [], size: 'huge', font: 'slab' }, JSON.stringify(kept.runs));
    assert.equal((await call('page.read', {})).nodes.flatMap((node) => node.blocks ?? []).find((block) => block.id === styled).markdown.startsWith('A [headline]{size=huge font=slab} and the rest.'), true);
    send({ type: 'keyDown', keyCode: 'Escape' }); send({ type: 'keyUp', keyCode: 'Escape' });
    console.log('PASS text of another size and font is drawn so, kept when its paragraph is written in, and read back as the Markdown that wrote it');
  }

  await call('chapter.open', { chapterId: before });
  await call('chapter.delete', { chapterId: own });
}

module.exports = { verifyPlacements };
