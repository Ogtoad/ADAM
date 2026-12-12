// Real-app checks for the layout interactions on a page of blocks: a block made wider by its side
// with the layout key held (the page shown at the new width while dragging, a label with the
// width, kept when let go, Esc keeping nothing), the layout key's outlines, Ctrl+wheel scaling
// the block under the pointer and never zooming, and the size key with the wheel at a panel's edge
// (its padding), and a widget pinned to the view made wider by its side (the blocks under it
// making way, one step to undo, Esc keeping nothing), dragged no further than the page's foot,
// made way for by a chapter as it opens, and given its place when it has none. Driven with real input events, in a chapter
// of its own.
const assert = require('node:assert/strict');
const { MOD, MOD_KEY } = require('./mod.cjs');

async function wait(check, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw Error('Timed out waiting for ' + check.toString().slice(0, 160));
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function verifyLayout({ window, call }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  const focus = async () => {
    window.focus();
    contents.focus();
    await wait(() => js('document.hasFocus()'));
  };
  await focus();
  // The window is maximised after it loads: aim at nothing until its size has settled.
  let width = -1;
  await wait(async () => { const now = await js('innerWidth + "x" + innerHeight'); const settled = now === width; width = now; if (!settled) await pause(400); return settled; });
  const before = (await call('canvas.read', {})).chapterId;
  const own = (await call('chapter.create', { title: 'Layout check' })).chapterId;
  await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Layout check');
  // The size key: Alt (Option on a Mac) unless the book chose another.
  const SIZE = 'alt';
  const SIZE_KEY = 'Alt';
  const doc = () => call('canvas.read', {});
  const nodeNow = async (id) => (await doc()).nodes.find((node) => node.id === id);
  let other = null;
  try {
    // A new chapter has no page: a block of text is written first, then a panel beside it.
    const sized = await call('canvas.write', { markdown: 'The wheel sizes this text. '.repeat(10), x: -0.45, y: -0.45, width: 0.4 });
    const textNode = sized.nodes[0].id;
    const textBlock = sized.blockIds[0];
    const { panelId } = await call('panel.open', { sourceId: 'workspace.processes', x: 0.05, y: -0.45, width: 0.25 });
    const selector = JSON.stringify('#canvas .node[data-node-id="' + panelId + '"]');
    const blockSelector = selector;
    const panelSel = JSON.stringify('.panel[data-panel-id="' + panelId + '"]');
    await wait(() => js(`!!document.querySelector(${selector})?.querySelector(${panelSel})?.isConnected`));
    await pause(400);
    const start = await nodeNow(panelId);
    assert.ok(start && Math.abs(start.x - 0.05) < 0.002 && Math.abs(start.width - 0.25) < 0.002, 'the panel is a block where it was put: ' + JSON.stringify(start));

    // With the layout key held, the block under the pointer shows a grip on each side; pressed,
    // the side is dragged (body.resizing). Retried while the page settles under the pointer.
    const gripOf = async (side, selector = blockSelector) => {
      for (let attempt = 0; ; attempt++) {
        await focus();
        send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
        await wait(() => js(`document.body.classList.contains('layout-outlines')`));
        const middle = await js(`(()=>{ const r=document.querySelector(${selector}).getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + Math.min(40, r.height / 2)) } })()`);
        send({ type: 'mouseMove', x: middle.x + 1, y: middle.y, modifiers: [MOD] });
        send({ type: 'mouseMove', x: middle.x, y: middle.y, modifiers: [MOD] });
        const grip = await wait(() => js(`(()=>{ const g=document.querySelector('.edge-grip[data-side="${side}"]'); if (!g?.isConnected || document.querySelector(${selector}).dataset.edgeBox !== 'true') return null; const r=g.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + Math.min(30, r.height / 2)), width: r.width } })()`), 2000).catch(() => null);
        if (grip) {
          send({ type: 'mouseMove', x: grip.x, y: grip.y, modifiers: [MOD] });
          send({ type: 'mouseDown', x: grip.x, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
          if (await wait(() => js(`document.body.classList.contains('resizing')`), 1500).catch(() => false)) return grip;
          send({ type: 'mouseUp', x: grip.x, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
        }
        send({ type: 'keyUp', keyCode: MOD_KEY });
        assert(attempt < 6, 'the block\'s ' + side + ' side could not be pressed');
        await pause(300);
      }
    };
    const dragTo = async (from, x) => {
      const step = x > from.x ? 30 : -30;
      for (let at = from.x; step > 0 ? at <= x : at >= x; at += step) { send({ type: 'mouseMove', x: at, y: from.y, button: 'left', modifiers: ['leftButtonDown', MOD] }); await pause(15); }
      send({ type: 'mouseMove', x, y: from.y, button: 'left', modifiers: ['leftButtonDown', MOD] });
    };
    const says = () => js(`document.querySelector('.edge-readout:not([hidden])')?.textContent ?? null`);
    const canvasWidth = await js(`document.getElementById('canvas').getBoundingClientRect().width`);
    const drawnWidth = () => js(`document.querySelector(${selector}).getBoundingClientRect().width / document.getElementById('canvas').getBoundingClientRect().width`);

    // Its right side dragged a fifth of the page further: while dragging, the page shows it at the
    // new width and a label says how wide; let go, it is kept, and kept after a reload.
    let grip = await gripOf('end');
    const goal = Math.round(grip.x + canvasWidth * 0.17);
    await dragTo(grip, goal);
    await wait(async () => /% of the page/.test((await says()) ?? ''));
    await wait(() => js(`document.getElementById('canvas').dataset.preview === 'true'`));
    await wait(async () => (await drawnWidth()) > 0.35);
    assert.ok(Math.abs((await nodeNow(panelId)).width - start.width) < 0.002, 'nothing is kept before it is let go');
    const label = await says();
    if (process.env.ADAM_SHOTS) require('node:fs').writeFileSync(require('node:path').join(process.env.ADAM_SHOTS, 'panel-side-drag.png'), (await contents.capturePage()).toPNG());
    send({ type: 'mouseUp', x: goal, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    send({ type: 'keyUp', keyCode: MOD_KEY });
    const widened = await wait(async () => { const node = await nodeNow(panelId); return node.width > start.width + 0.1 && node; });
    assert.ok(Math.abs(widened.x - start.x) < 0.002, 'the left side stayed: ' + JSON.stringify(widened));
    await wait(() => js(`document.getElementById('canvas').dataset.preview === 'false'`));
    window.reload();
    await wait(() => js(`!!document.querySelector(${selector})`).catch(() => false));
    await wait(async () => Math.abs((await drawnWidth()) - widened.width) < 0.01);
    console.log('PASS a block\'s side dragged with the layout key held shows the page at the new width while dragging (' + label + '), keeps only the width, and keeps it after a reload (' + start.width + ' -> ' + widened.width + ')');

    // Esc while dragging a side: the page goes back and nothing is kept.
    grip = await gripOf('end');
    const back = Math.round(grip.x - canvasWidth * 0.15);
    await dragTo(grip, back);
    await wait(async () => (await drawnWidth()) < widened.width - 0.08);
    send({ type: 'keyDown', keyCode: 'Escape', modifiers: [MOD] }); send({ type: 'keyUp', keyCode: 'Escape', modifiers: [MOD] });
    send({ type: 'mouseUp', x: back, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    send({ type: 'keyUp', keyCode: MOD_KEY });
    await wait(async () => Math.abs((await drawnWidth()) - widened.width) < 0.01);
    await pause(400);
    assert.equal((await nodeNow(panelId)).width, widened.width, 'Esc keeps nothing');
    assert.equal(await js(`document.getElementById('canvas').dataset.preview`), 'false');
    console.log('PASS Esc while a side is dragged puts the page back and keeps nothing');

    // The layout key held shows the outlines; a shortcut with it, or losing focus, puts them away;
    // with it the wheel over bare page neither zooms nor changes anything.
    const outlined = () => js(`document.body.classList.contains('layout-outlines')`);
    const sizing = () => js(`document.body.classList.contains('layout-sizing')`);
    const configNow = () => call('workspace.config', {});
    const startConfig = await configNow();
    await focus();
    send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
    await wait(outlined);
    const bare = await js(`(()=>{ const r=document.getElementById('canvas').getBoundingClientRect(); return { x: Math.round(r.x + r.width * 0.3), y: Math.round(r.y + r.height * 0.85) } })()`);
    send({ type: 'mouseMove', x: bare.x, y: bare.y, modifiers: [MOD] });
    for (let i = 0; i < 3; i++) send({ type: 'mouseWheel', x: bare.x, y: bare.y, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: [MOD] });
    await pause(700);
    assert.equal(contents.getZoomFactor(), 1, 'Ctrl+wheel does not zoom the page');
    assert.equal((await configNow()).fontSize, startConfig.fontSize, 'the layout key with the wheel changes no setting of the book');
    send({ type: 'keyUp', keyCode: MOD_KEY });
    await wait(async () => !(await outlined()));
    send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
    send({ type: 'keyDown', keyCode: 'C', modifiers: [MOD] });
    send({ type: 'keyUp', keyCode: 'C', modifiers: [MOD] });
    await pause(400);
    assert.equal(await outlined(), false, 'Ctrl+C shows no outlines');
    send({ type: 'keyUp', keyCode: MOD_KEY });
    send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
    await wait(outlined);
    await js(`window.dispatchEvent(new Event('blur'))`);
    assert.equal(await outlined(), false, 'losing focus clears the outlines');
    send({ type: 'keyUp', keyCode: MOD_KEY });

    // The layout key with the wheel over a paragraph: that paragraph's content, scaled.
    await focus();
    send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
    await wait(outlined);
    const onText = await js(`(()=>{ const r=document.querySelector('#canvas .block[data-block-id="${textBlock}"]').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(20, r.height / 2)) } })()`);
    send({ type: 'mouseMove', x: onText.x, y: onText.y, modifiers: [MOD] });
    for (let i = 0; i < 2; i++) send({ type: 'mouseWheel', x: onText.x, y: onText.y, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: [MOD] });
    await pause(150);
    send({ type: 'keyUp', keyCode: MOD_KEY });
    await wait(async () => Math.abs(((await doc()).blocks.find((block) => block.id === textBlock)?.scale ?? 1) - 1.2) < .01);
    assert.equal((await configNow()).fontSize, startConfig.fontSize, 'only that paragraph: the book\'s text size is as it was');
    const textAfter = await nodeNow(textNode);
    assert.ok(Math.abs(textAfter.x + 0.45) < 0.002 && Math.abs(textAfter.width - 0.4) < 0.002, 'its place and width stay: ' + JSON.stringify(textAfter));
    assert.equal(contents.getZoomFactor(), 1);

    // The size key at a panel's edge: its padding is marked with a readout, and the wheel changes it.
    const region = () => js(`(() => { const band = document.querySelector('#canvas > .layout-region'); return { band: band?.dataset.part ?? null, readout: document.querySelector('.layout-readout:not(.edge-readout):not([hidden])')?.textContent ?? null }; })()`);
    const wheelOver = async (spot, notches) => {
      await focus();
      send({ type: 'keyDown', keyCode: SIZE_KEY, modifiers: [SIZE] });
      send({ type: 'mouseMove', x: spot.x + 1, y: spot.y, modifiers: [SIZE] });
      send({ type: 'mouseMove', x: spot.x, y: spot.y, modifiers: [SIZE] });
      await wait(sizing);
      assert.equal(await outlined(), false, 'the size key does not outline the boxes to move');
      await pause(120);
      const marked = await region();
      for (let i = 0; i < Math.abs(notches); i++) send({ type: 'mouseWheel', x: spot.x, y: spot.y, deltaX: 0, deltaY: 120 * Math.sign(notches), wheelTicksY: Math.sign(notches), canScroll: true, modifiers: [SIZE] });
      await pause(150);
      send({ type: 'keyUp', keyCode: SIZE_KEY });
      return marked;
    };
    const placementNow = async () => (await doc()).panels.find((p) => p.id === panelId)?.placement;
    const panelEdge = await js(`(()=>{ const r=document.querySelector(${panelSel}).getBoundingClientRect(); return { x: Math.round(r.left + 3), y: Math.round(r.top + r.height * .6) } })()`);
    const overPanelEdge = await wheelOver(panelEdge, 2);
    assert.deepEqual([overPanelEdge.band, /^Panel padding/.test(overPanelEdge.readout ?? '')], ['padding', true], 'at a panel\'s edge its padding is marked: ' + JSON.stringify(overPanelEdge));
    await wait(() => placementNow().then((p) => p?.padding > 0));
    const after = await configNow();
    assert.equal(after.fontSize, startConfig.fontSize, 'the wheel changed only what it was over');
    assert.equal(await js(`!!document.querySelector('#canvas > .layout-region')`), false, 'nothing stays marked once the size key is let go');
    assert.equal(contents.getZoomFactor(), 1);
    console.log('PASS the layout key outlines the boxes, and with the wheel scales the block under it; the size key marks a panel\'s padding at its edge and the wheel changes it; shortcuts and blur clear the outlines; nothing zooms');
    await call('panel.close', { panelId });

    // A widget pinned to the view has the same grips with the layout key held. Its right side
    // dragged over a block beside it: the page shows the block making way while it is dragged,
    // and nothing is kept; let go, its placement is as wide, and the block has made way.
    const pin = await call('widget.create', { title: 'Pinned', spec: { elements: [{ kind: 'text', text: 'pinned over every page' }] }, pinned: true, place: { x: -0.45, y: 0.1, width: 0.2 } });
    const beside = (await call('canvas.write', { markdown: 'A block beside the pinned widget.', x: -0.2, y: 0.1, width: 0.3 })).nodes[0].id;
    const pinSel = JSON.stringify('#canvas > .panel[data-pinned="true"][data-panel-id="' + pin.panelId + '"]');
    const pinNow = async () => (await doc()).panels.find((panel) => panel.id === pin.panelId)?.placement;
    await wait(() => js(`!!document.querySelector(${pinSel}) && !!document.querySelector('#canvas .node[data-node-id="${beside}"]')`));
    // (The window measures the widget and writes its height back.)
    await wait(async () => Number.isFinite((await pinNow())?.height));
    await pause(400);
    const pinStart = await pinNow();
    const besideStart = await nodeNow(beside);
    assert.ok(Math.abs(pinStart.width - 0.2) < 0.002 && Math.abs(besideStart.x + 0.2) < 0.002, 'each where it was put: ' + JSON.stringify([pinStart, besideStart]));
    const under = (box, node) => node.x < box.x + box.width - 0.001 && box.x < node.x + node.width - 0.001 && node.y < box.y + box.height - 0.001 && box.y < node.y + node.height - 0.001;
    const pinDrawn = () => js(`document.querySelector(${pinSel}).getBoundingClientRect().width / document.getElementById('canvas').getBoundingClientRect().width`);
    grip = await gripOf('end', pinSel);
    const wider = Math.round(grip.x + canvasWidth * 0.2);
    await dragTo(grip, wider);
    await wait(async () => /% of the page/.test((await says()) ?? ''));
    await wait(async () => (await pinDrawn()) > 0.35);
    await wait(() => js(`document.getElementById('canvas').dataset.preview === 'true' && document.querySelector('#canvas .node[data-node-id="${beside}"]')?.dataset.makingWay === 'true'`));
    assert.deepEqual([(await pinNow()).width, (await nodeNow(beside)).x, (await nodeNow(beside)).y], [pinStart.width, besideStart.x, besideStart.y], 'nothing is kept before it is let go');
    send({ type: 'mouseUp', x: wider, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    send({ type: 'keyUp', keyCode: MOD_KEY });
    const pinWide = await wait(async () => { const placement = await pinNow(); return placement.width > pinStart.width + 0.15 && placement; });
    assert.ok(Math.abs(pinWide.x - pinStart.x) < 0.002 && pinWide.x + pinWide.width <= 0.5, 'its left side stayed, and it is on the page: ' + JSON.stringify(pinWide));
    await wait(async () => !under(await pinNow(), await nodeNow(beside))).catch(async () => { throw Error('the block is under the pinned widget: ' + JSON.stringify([await pinNow(), await nodeNow(beside)])); });
    await wait(() => js(`document.getElementById('canvas').dataset.preview === 'false'`));
    await pause(400);
    // One Ctrl+Z puts it back as wide as it was.
    send({ type: 'keyDown', keyCode: 'z', modifiers: [MOD] }); send({ type: 'keyUp', keyCode: 'z', modifiers: [MOD] });
    await wait(async () => Math.abs((await pinNow()).width - pinStart.width) < 0.002).catch(async () => { throw Error('one undo did not put the width back: ' + JSON.stringify(await pinNow())); });
    send({ type: 'keyDown', keyCode: 'Z', modifiers: [MOD, 'shift'] }); send({ type: 'keyUp', keyCode: 'Z', modifiers: [MOD, 'shift'] });
    await wait(async () => Math.abs((await pinNow()).width - pinWide.width) < 0.002);
    await pause(400);
    console.log('PASS a pinned widget\'s side dragged with the layout key held shows the block beside it making way, keeps the width as one step to undo, and the block has made way (' + pinStart.width + ' -> ' + pinWide.width + ')');

    // Esc while its side is dragged: nothing is kept.
    const kept = [await pinNow(), await nodeNow(beside)];
    grip = await gripOf('end', pinSel);
    const narrower = Math.round(grip.x - canvasWidth * 0.15);
    await dragTo(grip, narrower);
    await wait(async () => (await pinDrawn()) < pinWide.width - 0.08);
    send({ type: 'keyDown', keyCode: 'Escape', modifiers: [MOD] }); send({ type: 'keyUp', keyCode: 'Escape', modifiers: [MOD] });
    send({ type: 'mouseUp', x: narrower, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    send({ type: 'keyUp', keyCode: MOD_KEY });
    await wait(async () => Math.abs((await pinDrawn()) - pinWide.width) < 0.01);
    await pause(400);
    assert.deepEqual([await pinNow(), await nodeNow(beside)], kept, 'Esc keeps nothing');
    assert.equal(await js(`document.getElementById('canvas').dataset.preview`), 'false');
    console.log('PASS Esc while a pinned widget\'s side is dragged puts the page back and keeps nothing');

    // Its corner dragged out: wider and taller by the factor, about its top left, and its content's scale with it.
    grip = await gripOf('corner', pinSel);
    await dragTo(grip, Math.round(grip.x + canvasWidth * 0.1));
    await wait(async () => /^\d+%/.test((await says()) ?? ''));
    send({ type: 'mouseUp', x: Math.round(grip.x + canvasWidth * 0.1), y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    send({ type: 'keyUp', keyCode: MOD_KEY });
    const scaled = await wait(async () => { const placement = await pinNow(); return placement.scale > 1 && placement; });
    assert.ok(Math.abs(scaled.width - pinWide.width * scaled.scale) < 0.005 && scaled.x === pinWide.x && scaled.y === pinWide.y, 'scaled about its top left: ' + JSON.stringify([pinWide, scaled]));
    await wait(async () => !under(await pinNow(), await nodeNow(beside)));
    console.log('PASS a pinned widget\'s corner dragged scales it about its top left, its content with it (' + scaled.scale + ')');

    // Dragged with the layout key held to below the page: it stops with its foot on the page's foot.
    await focus();
    const head = await js(`(()=>{ const r=document.querySelector(${pinSel} + ' .panel-head').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`);
    const floor = (await js('innerHeight')) - 2;
    send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
    send({ type: 'mouseMove', x: head.x, y: head.y, modifiers: [MOD] });
    send({ type: 'mouseDown', x: head.x, y: head.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    for (let at = head.y; at < floor; at += 30) { send({ type: 'mouseMove', x: head.x, y: at, button: 'left', modifiers: ['leftButtonDown', MOD] }); await pause(15); }
    send({ type: 'mouseMove', x: head.x, y: floor, button: 'left', modifiers: ['leftButtonDown', MOD] });
    await pause(100);
    send({ type: 'mouseUp', x: head.x, y: floor, button: 'left', clickCount: 1, modifiers: [MOD] });
    send({ type: 'keyUp', keyCode: MOD_KEY });
    const low = await wait(async () => { const placement = await pinNow(); return placement.y > scaled.y + 0.05 && placement; });
    await pause(400);
    const lowNow = await pinNow();
    assert.ok(lowNow.y + lowNow.height <= 0.5 + 0.002, 'its foot is on the page: ' + JSON.stringify([low, lowNow]));
    console.log('PASS a pinned widget dragged below the page stops with its foot on the page\'s foot (y ' + lowNow.y + ', ' + lowNow.height + ' tall)');
    await call('panel.close', { panelId: pin.panelId });

    // A chapter's blocks make way for the pinned widgets when it opens: a block written in
    // another chapter, a widget pinned over its place while this chapter shows, and that chapter
    // opened again. The step is the layout's: Ctrl+Z does not take it back.
    other = (await call('chapter.create', { title: 'Layout check, other' })).chapterId;
    await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Layout check, other');
    const lying = (await call('canvas.write', { markdown: 'A block of another chapter.', x: -0.45, y: -0.45, width: 0.3 })).nodes[0].id;
    await wait(() => js(`!!document.querySelector('#canvas .node[data-node-id="${lying}"]')`));
    await pause(400);
    await call('chapter.open', { chapterId: own });
    await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Layout check');
    const over = await call('widget.create', { title: 'Pinned over', spec: { elements: [{ kind: 'text', text: 'pinned while another chapter shows' }] }, pinned: true, place: { x: -0.45, y: -0.45, width: 0.3 } });
    const overNow = async () => (await doc()).panels.find((panel) => panel.id === over.panelId)?.placement;
    await wait(async () => (await doc()).revision && js(`!!document.querySelector('#canvas > .panel[data-pinned="true"][data-panel-id="${over.panelId}"]')`));
    await pause(400);
    await call('chapter.open', { chapterId: other });
    await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Layout check, other');
    const clear = async () => { const [box, node] = [await overNow(), await nodeNow(lying)]; return box && node && !under(box, node); };
    await wait(clear).catch(async () => { throw Error('the block of the chapter opened is under the pinned widget: ' + JSON.stringify([await overNow(), await nodeNow(lying)])); });
    await pause(400);
    send({ type: 'keyDown', keyCode: 'z', modifiers: [MOD] }); send({ type: 'keyUp', keyCode: 'z', modifiers: [MOD] });
    await pause(500);
    assert.ok(await clear(), 'undo does not put it back under the widget: ' + JSON.stringify([await overNow(), await nodeNow(lying)]));
    console.log('PASS a chapter\'s blocks make way for a widget pinned while another chapter showed, when it opens, and not as a step to undo');

    // A pinned widget with no place kept (a book written before format 10) is drawn at the top
    // right, and the window writes that place back with its height.
    const stored = await doc();
    const { book: _book, chapters: _chapters, bookId: _bookId, locked: _locked, ...canvas } = stored;
    canvas.panels = canvas.panels.map((panel) => (panel.id === over.panelId ? { ...panel, placement: { kind: 'workspace' } } : panel));
    await call('canvas.save', { baseRevision: stored.revision, canvas });
    const placed = await wait(async () => { const placement = await overNow(); return ['x', 'y', 'width', 'height'].every((key) => Number.isFinite(placement?.[key])) && placement; });
    assert.ok(Math.abs(placed.width - 0.3) < 0.002 && Math.abs(placed.x - 0.188) < 0.002 && Math.abs(placed.y + 0.488) < 0.002, 'the place it is drawn at: ' + JSON.stringify(placed));
    console.log('PASS a pinned widget with no place kept gets the place it is drawn at written back: ' + JSON.stringify(placed));
    await call('panel.close', { panelId: over.panelId });
  } finally {
    await call('chapter.open', { chapterId: before }).catch(() => {});
    await call('chapter.delete', { chapterId: own }).catch(() => {});
    if (other) await call('chapter.delete', { chapterId: other }).catch(() => {});
  }
}

module.exports = { verifyLayout };
