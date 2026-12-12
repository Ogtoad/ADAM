// Real-app check for the page as a canvas of blocks (nodes.mjs, placements.mjs, moves.mjs,
// edges.mjs), by hand: a click on bare page makes nothing (it lets go of the selection); New ▸ Text and
// Widget ▸ in the page menu put a block where it was right-clicked; a block Ctrl-dragged over
// another shows the other making way before the drop, and Esc puts it back; a block comes to rest
// on the page's and other blocks' lines; a side dragged sets the width only; Columns ▸ 2 sets a
// text block's text in two; a block turned and mirrored; Align lines selected blocks up; blocks
// selected with a rectangle and Shift are deleted together and come back with Ctrl+Z; the + opens a
// new page that is kept once something is typed on it. Places are in page units (nodes.mjs): the
// origin is the middle of the page, which runs from -0.5 to 0.5 on both axes.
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
const near = (a, b, tolerance = 0.006) => Math.abs(a - b) <= tolerance;

async function verifyCanvasLayout({ window, call }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  window.focus();
  contents.focus();
  await wait(() => js('document.hasFocus()'));
  const before = (await call('canvas.read', {})).chapterId;
  const own = (await call('chapter.create', { title: 'Canvas layout check' })).chapterId;
  await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Canvas layout check');

  const doc = () => call('canvas.read', {});
  const nodeOf = async (id) => (await doc()).nodes.find((node) => node.id === id);
  const sel = (id) => '#canvas .node[data-node-id="' + id + '"]';
  // The page (the canvas) on the screen, and a place on it as a point of the screen.
  const view = () => js(`(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })()`);
  const at = async (x, y) => { const v = await view(); return { x: Math.round(v.left + (x + 0.5) * v.width), y: Math.round(v.top + (y + 0.5) * v.height) }; };
  // Where a block is drawn, in page units.
  const drawn = (id) => js(`(() => { const c = document.getElementById('canvas').getBoundingClientRect(); const n = document.querySelector(${JSON.stringify(sel(id))}); if (!n) return null; const r = n.getBoundingClientRect();
    return { x: (r.left - c.left) / c.width - .5, y: (r.top - c.top) / c.height - .5, width: r.width / c.width, height: r.height / c.height }; })()`);
  const pointOn = (id, fx = .5) => js(`(() => { const n = document.querySelector(${JSON.stringify(sel(id))}); if (!n) return null; const r = n.getBoundingClientRect(); for (const x of [${fx}, .3, .7, .15, .85]) for (const y of [.5, .3, .7, .15, .85]) { const px = Math.round(r.left + r.width * x), py = Math.round(r.top + r.height * y); if (n.contains(document.elementFromPoint(px, py))) return { x: px, y: py }; } return null; })()`);
  const menuButton = (label) => `[...document.querySelectorAll('#context button')].find(n => n.textContent.trim() === ${JSON.stringify(label)})`;
  const menuOpen = () => js(`!document.getElementById('context').hidden`);
  const openMenu = async (point) => {
    send({ type: 'mouseMove', x: point.x, y: point.y });
    send({ type: 'mouseDown', x: point.x, y: point.y, button: 'right', clickCount: 1 });
    send({ type: 'mouseUp', x: point.x, y: point.y, button: 'right', clickCount: 1 });
    await wait(menuOpen);
  };
  const choose = async (...labels) => {
    for (const label of labels) {
      await wait(() => js(`!!${menuButton(label)}`)).catch(async (error) => { throw Error(error.message + ' — the menu has ' + JSON.stringify(await js(`[...document.querySelectorAll('#context button')].map(n => n.textContent.trim())`))); });
      await js(`${menuButton(label)}.click()`);
    }
  };
  const key = (keyCode, modifiers = []) => { send({ type: 'keyDown', keyCode, modifiers }); send({ type: 'keyUp', keyCode, modifiers }); };
  const escape = () => key('Escape');
  const undo = () => key('z', [MOD]);
  const hold = async (also = []) => { send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD, ...also] }); await pause(120); };
  const release = () => send({ type: 'keyUp', keyCode: MOD_KEY });
  // A Ctrl-drag from one point to another; during: run while still held, before the drop;
  // cancel: Esc before letting go.
  const drag = async (from, to, { steps = 10, during, cancel = false } = {}) => {
    await hold();
    send({ type: 'mouseMove', x: from.x, y: from.y, modifiers: [MOD] });
    send({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    for (let i = 1; i <= steps; i++) { send({ type: 'mouseMove', x: Math.round(from.x + (to.x - from.x) * i / steps), y: Math.round(from.y + (to.y - from.y) * i / steps), button: 'left', modifiers: [MOD, 'leftButtonDown'] }); await pause(25); }
    if (during) await during();
    if (cancel) { send({ type: 'keyDown', keyCode: 'Escape', modifiers: [MOD] }); send({ type: 'keyUp', keyCode: 'Escape', modifiers: [MOD] }); await pause(150); }
    send({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    release();
  };
  const settled = () => wait(async () => (await call('canvas.geometry', {})).measured === true);
  const editingNow = () => js(`document.getElementById('canvas').dataset.editing === 'true'`);
  const selectedNow = () => js(`[...document.querySelectorAll('#canvas .node[data-selected="true"]')].map(n => n.dataset.nodeId)`);
  const shiftClick = async (id) => {
    const p = await wait(() => pointOn(id));
    send({ type: 'mouseMove', x: p.x, y: p.y, modifiers: ['shift'] });
    send({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1, modifiers: ['shift'] });
    send({ type: 'mouseUp', x: p.x, y: p.y, button: 'left', clickCount: 1, modifiers: ['shift'] });
    await pause(150);
  };
  const stopWriting = async () => {
    if (await editingNow()) { escape(); await wait(async () => !(await editingNow())); }
  };
  // After New ▸ Text: the new block is being sized, following the pointer from where the page was
  // right-clicked. The pointer moved to x (page units), no button held, makes it that wide; a click
  // there sets it and starts writing in it.
  const beginText = async (right) => {
    const top = await wait(() => js(`(() => { const n = document.querySelector('#canvas .node[data-sizing="true"]'); if (!n) return null; const r = n.getBoundingClientRect(); return { y: Math.round(r.top) }; })()`), 4000)
      .catch(async (error) => { throw Error(error.message + ' — no block being sized after New ▸ Text: ' + JSON.stringify(await js(`({ message: document.getElementById('message')?.textContent, nodes: document.querySelectorAll('#canvas .node').length })`))); });
    const to = { x: (await at(right, 0)).x, y: top.y + 6 };
    for (let i = 1; i <= 6; i++) { send({ type: 'mouseMove', x: to.x - Math.round(40 * (6 - i) / 6), y: to.y }); await pause(25); }
    send({ type: 'mouseDown', x: to.x, y: to.y, button: 'left', clickCount: 1 });
    send({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1 });
    await wait(editingNow, 4000).catch(async (error) => { throw Error(error.message + ' — a click while it is sized sets it and starts writing'); });
  };

  try {
    // A new chapter has no page: blocks are written on it first.
    const line = 'A page holds blocks, each where it was put. ';
    const first = (await call('canvas.write', { markdown: 'First block. ' + line.repeat(2), x: -0.45, y: -0.45, width: 0.4 })).nodes[0].id;
    const para = (await call('canvas.write', { markdown: 'A paragraph to line things up with. ' + line.repeat(2), x: -0.45, y: -0.2, width: 0.33 })).nodes[0].id;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="960"><rect width="1280" height="960" fill="#888"/></svg>';
    const picture = (await call('canvas.write', { markdown: svg, x: 0.12, y: -0.45, width: 0.25 })).nodes[0].id;
    // (A widget of the book, to place again from Widget ▸.)
    const made = await call('widget.create', { title: 'Shared tally', spec: { elements: [{ kind: 'text', text: 'one shared widget' }] }, place: { x: 0.3, y: 0.2, width: 0.18 } });
    for (const id of [first, para, picture, made.panelId]) await wait(() => drawn(id));
    await settled();
    await pause(400);

    // ---------- a click on bare page, New ▸ Text and Widget ▸ ----------
    {
      const count = (await doc()).nodes.length;
      const empty = await at(0.2, 0.1);
      send({ type: 'mouseMove', x: empty.x, y: empty.y });
      send({ type: 'mouseDown', x: empty.x, y: empty.y, button: 'left', clickCount: 1 });
      send({ type: 'mouseUp', x: empty.x, y: empty.y, button: 'left', clickCount: 1 });
      await pause(500);
      await stopWriting();
      await pause(300);
      assert.equal((await doc()).nodes.length, count, 'a click on bare page keeps nothing until something is typed');

      const spot = await at(0.05, 0.22);
      await openMenu(spot);
      await choose('New');
      await wait(() => js(`!!${menuButton('Text')} && !!${menuButton('Image…')}`));
      await choose('Text');
      await beginText(0.25);
      await js(`document.execCommand('insertText', false, 'Written where it was asked')`);
      const text = (block) => (block.runs ?? []).map((run) => run.text).join('');
      const written = await wait(async () => (await doc()).blocks.find((block) => text(block) === 'Written where it was asked'));
      await stopWriting();
      const place = await nodeOf(written.node);
      assert(near(place.x, 0.05, 0.01) && near(place.y, 0.22, 0.01), 'New ▸ Text writes where it was right-clicked: ' + JSON.stringify(place));
      assert(near(place.width, 0.2, 0.02), 'as wide as it was sized: ' + JSON.stringify(place));
      console.log('PASS a click on bare page keeps nothing, and New ▸ Text begins a block where it was right-clicked, sized by following the pointer, set with a click and written in (' + JSON.stringify({ x: place.x, y: place.y, width: place.width }) + ')');

      await openMenu(await at(-0.45, 0.15));
      await choose('New', 'Widget', 'Shared tally');
      const views = async () => (await doc()).panels.filter((panel) => panel.kind === 'widget' && (panel.widgetId ?? panel.id) === made.widgetId);
      await wait(async () => (await views()).length === 2);
      const placed = (await views()).find((panel) => panel.id !== made.panelId);
      await wait(() => drawn(placed.id));
      const widgetAt = await nodeOf(placed.id);
      assert(placed.placement.kind === 'page' && widgetAt?.type === 'widget' && near(widgetAt.x, -0.45, 0.01) && near(widgetAt.y, 0.15, 0.01), 'Widget ▸ places it where it was right-clicked: ' + JSON.stringify(widgetAt));
      console.log('PASS Widget ▸ places another view of a widget of the book where it was right-clicked: the same widget (' + JSON.stringify({ x: widgetAt.x, y: widgetAt.y }) + ')');
      var newText = written.node, widgetView = placed.id;
    }
    await settled();

    // ---------- the drag shows the others making way before the drop; Esc puts them back ----------
    {
      const firstWas = await drawn(first);
      const stored = { para: await nodeOf(para), first: await nodeOf(first) };
      const from = await wait(() => pointOn(para));
      const v = await view();
      const to = { x: from.x + Math.round((stored.first.x - stored.para.x) * v.width), y: from.y + Math.round((stored.first.y - stored.para.y) * v.height) };
      let during = null;
      await drag(from, to, { cancel: true, during: async () => {
        during = await wait(async () => {
          const shown = await drawn(first);
          const making = await js(`document.querySelector(${JSON.stringify(sel(first))})?.dataset.makingWay === 'true' || document.querySelector(${JSON.stringify(sel(first))})?.dataset.leaving === 'true'`);
          const preview = await js(`document.getElementById('canvas').dataset.preview === 'true'`);
          return making && preview && (Math.abs(shown.x - firstWas.x) > 0.02 || Math.abs(shown.y - firstWas.y) > 0.02) && { shown, making };
        }, 4000).catch(async (error) => { throw Error(error.message + ' — while dragged over it the other block is ' + JSON.stringify({ was: firstWas, now: await drawn(first), data: await js(`({ ...document.querySelector(${JSON.stringify(sel(first))}).dataset, preview: document.getElementById('canvas').dataset.preview })`) })); });
        assert.deepEqual(await nodeOf(first), stored.first, 'nothing is kept before the drop');
      } });
      await wait(() => js(`document.getElementById('canvas').dataset.preview !== 'true'`));
      await wait(async () => { const now = await drawn(first); return near(now.x, firstWas.x, 0.003) && near(now.y, firstWas.y, 0.003); })
        .catch(async (error) => { throw Error(error.message + ' — after Esc: ' + JSON.stringify([firstWas, await drawn(first)])); });
      await pause(300);
      assert.deepEqual(await nodeOf(first), stored.first, 'Esc: the other block is where it was');
      assert.deepEqual(await nodeOf(para), stored.para, 'Esc: the dragged block is where it was');
      console.log('PASS a block dragged over another shows the other making way before the drop, and Esc puts everything back (' + JSON.stringify({ was: firstWas, shown: during.shown }) + ')');
    }

    // ---------- a block comes to rest on the lines near it ----------
    {
      const pic = await nodeOf(picture);
      const target = await nodeOf(para);
      const from = await wait(() => pointOn(picture));
      const v = await view();
      // (Let go a pixel off the page's middle across and the paragraph's top down.)
      const to = { x: from.x + Math.round((0 - pic.x) * v.width) + 2, y: from.y + Math.round((target.y - pic.y) * v.height) + 2 };
      let guides = [];
      await drag(from, to, { during: async () => { await pause(250); guides = await js(`[...document.querySelectorAll('.guide-line')].map(n => n.dataset.axis + ':' + n.dataset.of)`); } });
      const now = await wait(async () => { const node = await nodeOf(picture); return near(node.x, 0, 0.003) && near(node.y, target.y, 0.003) && node; })
        .catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify([await nodeOf(picture), target, guides])); });
      assert(guides.some((guide) => guide.startsWith('x:')) && guides.includes('y:node'), 'the lines it came to rest on were shown: ' + JSON.stringify(guides));
      assert.equal(await js(`document.querySelectorAll('.guide-line').length`), 0, 'let go: no guide stays');
      console.log('PASS a block Ctrl-dragged near the page\'s middle and another block\'s top comes to rest on both, with the lines shown while it is held (' + JSON.stringify({ x: now.x, y: now.y, guides }) + ')');
    }

    // ---------- a side dragged sets the width only ----------
    {
      const was = await nodeOf(para);
      const on = await wait(() => pointOn(para));
      await hold();
      send({ type: 'mouseMove', x: on.x + 1, y: on.y, modifiers: [MOD] });
      send({ type: 'mouseMove', x: on.x, y: on.y, modifiers: [MOD] });
      const grip = await wait(() => js(`(() => { const g = document.querySelector('.edge-grip[data-side="end"]'); if (!g?.isConnected) return null; const r = g.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + Math.min(20, r.height / 2)) }; })()`));
      const middle = (await at(0, 0)).x - 3;
      send({ type: 'mouseMove', x: grip.x, y: grip.y, modifiers: [MOD] });
      send({ type: 'mouseDown', x: grip.x, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
      for (let i = 1; i <= 10; i++) { send({ type: 'mouseMove', x: Math.round(grip.x + (middle - grip.x) * i / 10), y: grip.y, button: 'left', modifiers: [MOD, 'leftButtonDown'] }); await pause(25); }
      const said = await wait(() => js(`(() => { const t = document.querySelector('.edge-readout:not([hidden])')?.textContent ?? ''; return /% of the page/.test(t) && t; })()`));
      send({ type: 'mouseUp', x: middle, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
      release();
      const wide = await wait(async () => { const now = await nodeOf(para); return near(now.x + now.width, 0, 0.004) && now; })
        .catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify([was, await nodeOf(para)])); });
      assert(near(wide.x, was.x, 0.001) && near(wide.y, was.y, 0.001), 'only the width changed: ' + JSON.stringify([was, wide]));
      assert(wide.height <= was.height + 0.001, 'wider text is no taller: ' + JSON.stringify([was, wide]));
      console.log('PASS a side dragged makes a block wider to the line near it, its place kept and its height following its text (' + said + '; ' + JSON.stringify({ width: wide.width, height: wide.height }) + ')');
      undo();
      await wait(async () => near((await nodeOf(para)).width, was.width, 0.001));
    }

    // ---------- Columns ▸ 2 on a text block ----------
    {
      await openMenu(await wait(() => pointOn(para, .3)));
      await choose('Columns', '2');
      await wait(async () => (await nodeOf(para)).columns === 2);
      await wait(() => js(`(() => { const n = document.querySelector(${JSON.stringify(sel(para))}); return !!n && [n, ...n.querySelectorAll('*')].some(e => getComputedStyle(e).columnCount === '2'); })()`));
      console.log('PASS Columns ▸ 2 from a text block\'s menu sets its text in two columns of its own');
      undo();
      await wait(async () => (await nodeOf(para)).columns === undefined);
      if (await menuOpen()) escape();
    }

    // ---------- turned and mirrored ----------
    {
      await settled();
      const upright = await drawn(picture);
      await call('canvas.place', { nodeId: picture, rotate: 90 });
      await wait(async () => (await nodeOf(picture)).turn === 90);
      const v = await view();
      const px = (box) => ({ width: box.width * v.width, height: box.height * v.height });
      const turnedBox = await wait(async () => { const now = await drawn(picture); const a = px(now), b = px(upright); return Math.abs(a.width - b.height) < 4 && Math.abs(a.height - b.width) < 4 && now; })
        .catch(async (error) => { throw Error(error.message + ' a quarter turn: as tall as it was wide: ' + JSON.stringify([px(upright), px(await drawn(picture))])); });
      const was = await nodeOf(picture);
      const from = await wait(() => pointOn(picture));
      const dx = Math.round(v.width / 12);
      await drag(from, { x: from.x + dx, y: from.y });
      const after = await wait(async () => { const now = await nodeOf(picture); return Math.abs(now.x - was.x) > 0.04 && now; }).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify([was, await nodeOf(picture)])); });
      assert(near(after.x - was.x, 1 / 12, 0.021) && near(after.y, was.y, 0.03) && after.turn === 90, 'moved by as much as it was dragged, still turned: ' + JSON.stringify([was, after]));
      // The layout key and Shift with the wheel: a step a notch.
      const on = await wait(() => pointOn(picture));
      await hold(['shift']);
      send({ type: 'mouseMove', x: on.x, y: on.y, modifiers: [MOD, 'shift'] });
      send({ type: 'mouseWheel', x: on.x, y: on.y, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: [MOD, 'shift'] });
      await pause(250);
      release();
      const stepped = await wait(async () => { const now = await nodeOf(picture); return now.turn !== 90 && now; }).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify(await nodeOf(picture))); });
      assert(Math.abs(Math.abs((stepped.turn ?? 0) - 90) - 15) < 0.01, 'a step of fifteen degrees: ' + JSON.stringify(stepped));
      // Mirror ▸ Left to right, from its menu.
      await openMenu(await wait(() => pointOn(picture)));
      await choose('Mirror', 'Left to right');
      const mirrored = await wait(async () => { const now = await nodeOf(picture); return now.flip === 'h' && now; });
      assert(/matrix/.test(await js(`getComputedStyle(document.querySelector(${JSON.stringify(sel(picture))})).transform`)), 'drawn turned and mirrored');
      undo();
      await wait(async () => (await nodeOf(picture)).flip === undefined);
      await call('canvas.place', { nodeId: picture, rotate: 0 });
      await wait(async () => (await js(`getComputedStyle(document.querySelector(${JSON.stringify(sel(picture))})).transform`)) === 'none');
      assert.ok(!(await nodeOf(picture)).turn, 'upright again');
      console.log('PASS a block is turned and mirrored where it stands, moves by as much as it is dragged while turned, turns a step with Shift and the wheel, and is upright again (' + JSON.stringify([turnedBox.height > turnedBox.width ? 'turned' : '?', after.x, stepped.turn, mirrored.flip]) + ')');
    }

    // ---------- Align, from the menu of two blocks selected ----------
    {
      await settled();
      await shiftClick(first);
      await shiftClick(picture);
      await wait(async () => { const now = await selectedNow(); return now.length === 2 && now.includes(first) && now.includes(picture); })
        .catch(async (error) => { throw Error(error.message + ' selected: ' + JSON.stringify(await selectedNow())); });
      await openMenu(await wait(() => pointOn(picture)));
      await choose('Align', 'Tops');
      const lined = await wait(async () => { const a = await nodeOf(first), b = await nodeOf(picture); return near(a.y, b.y, 0.002) && [a.y, b.y]; })
        .catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify([await nodeOf(first), await nodeOf(picture)])); });
      if (await menuOpen()) escape();
      escape();
      await wait(async () => (await selectedNow()).length === 0);
      console.log('PASS Align ▸ Tops from the menu of two blocks selected lines their tops up (' + JSON.stringify(lined) + ')');
    }

    // ---------- selected with a rectangle and Shift, deleted together, back with Ctrl+Z ----------
    {
      await settled();
      const target = await wait(() => pointOn(widgetView));
      // A point of bare page near the widget, for the rectangle to start from.
      const bare = await js(`(() => { const c = document.getElementById('canvas'); const r = c.getBoundingClientRect(); const t = ${JSON.stringify(target)};
        for (let d = 30; d < 600; d += 15) for (const [dx, dy] of [[0, 1], [-1, 1], [1, 1], [-1, 0], [1, 0], [0, -1]]) {
          const x = Math.round(t.x + dx * d), y = Math.round(t.y + dy * d);
          if (x < r.left + 4 || x > r.right - 4 || y < r.top + 4 || y > r.bottom - 4) continue;
          const e = document.elementFromPoint(x, y); if (e && c.contains(e) && !e.closest('.node, .panel')) return { x, y }; }
        return null; })()`);
      assert(bare, 'there is bare page near the widget');
      send({ type: 'mouseMove', x: bare.x, y: bare.y, modifiers: ['shift'] });
      send({ type: 'mouseDown', x: bare.x, y: bare.y, button: 'left', clickCount: 1, modifiers: ['shift'] });
      for (let i = 1; i <= 8; i++) { send({ type: 'mouseMove', x: Math.round(bare.x + (target.x - bare.x) * i / 8), y: Math.round(bare.y + (target.y - bare.y) * i / 8), button: 'left', modifiers: ['shift', 'leftButtonDown'] }); await pause(25); }
      send({ type: 'mouseUp', x: target.x, y: target.y, button: 'left', clickCount: 1, modifiers: ['shift'] });
      await wait(async () => (await selectedNow()).includes(widgetView)).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify([await selectedNow(), bare, target])); });
      await stopWriting();
      if (!(await selectedNow()).includes(newText)) await shiftClick(newText);
      const chosen = await wait(async () => { const now = await selectedNow(); return now.includes(newText) && now.includes(widgetView) && now; })
        .catch(async (error) => { throw Error(error.message + ' selected: ' + JSON.stringify(await selectedNow())); });
      const had = await doc();
      key('Delete');
      await wait(async () => { const now = await doc(); return now.nodes.length === had.nodes.length - chosen.length && !now.panels.some((panel) => panel.id === widgetView); })
        .catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify([chosen, (await doc()).nodes.map((node) => node.id)])); });
      undo();
      await wait(async () => { const now = await doc(); return chosen.every((id) => now.nodes.some((node) => node.id === id)) && now.panels.some((panel) => panel.id === widgetView); });
      await wait(() => drawn(widgetView));
      escape();
      await js(`getSelection().removeAllRanges(); true`);
      console.log('PASS blocks selected with a rectangle from bare page and Shift and a click are deleted together with Delete, and one Ctrl+Z brings them back (' + chosen.length + ' blocks)');
    }

    // ---------- the + opens a new page, kept once something is typed on it ----------
    {
      await settled();
      const had = (await doc()).pages.length;
      const plus = await js(`(() => { const b = document.querySelector('#pages button[aria-label="New page"]'); const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
      send({ type: 'mouseMove', x: plus.x, y: plus.y });
      send({ type: 'mouseDown', x: plus.x, y: plus.y, button: 'left', clickCount: 1 });
      send({ type: 'mouseUp', x: plus.x, y: plus.y, button: 'left', clickCount: 1 });
      const shown = await wait(async () => { const now = await doc(); return now.pageId && !now.pages.some((page) => page.id === now.pageId) && now.pageId; });
      assert.equal(await js(`document.querySelectorAll('#canvas .node').length`), 0, 'the new page is empty');
      await openMenu(await at(-0.2, -0.2));
      await choose('New', 'Text');
      await beginText(0.1);
      assert.equal((await doc()).pages.length, had, 'not kept before anything is typed');
      for (const letter of 'new') { send({ type: 'char', keyCode: letter }); await pause(60); }
      const kept = await wait(async () => { const now = await doc(); const block = now.blocks.find((item) => (item.runs ?? []).map((run) => run.text).join('') === 'new'); const node = block && now.nodes.find((item) => item.id === block.node); return node && now.pages.length === had + 1 && node; });
      assert.equal(kept.page, shown, 'written on the new page');
      assert(near(kept.x, -0.2, 0.01) && near(kept.y, -0.2, 0.01), 'where it was right-clicked: ' + JSON.stringify(kept));
      await stopWriting();
      console.log('PASS the + opens a new page, kept once something is typed on it (New ▸ Text, where it was right-clicked)');
    }
  } finally {
    if (await menuOpen().catch(() => false)) escape();
    await js(`getSelection().removeAllRanges(); true`).catch(() => {});
    if (await editingNow().catch(() => false)) escape();
    release();
    await call('chapter.open', { chapterId: before }).catch(() => {});
    await call('chapter.delete', { chapterId: own }).catch(() => {});
  }
}

module.exports = { verifyCanvasLayout };
