// Real-app checks for the layout interactions: a panel resized by its sides with the layout key
// held (the page laid out at the new width while dragging), the layout key's outlines, the size
// key with the wheel, and that Ctrl+wheel never zooms. Driven with real input events.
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
  const config = await call('workspace.config', {});
  if (config.columns < 2) await call('workspace.configure', { columns: 4 });
  // The size key: Alt (Option on a Mac) unless the book chose another.
  const SIZE = 'alt';
  const SIZE_KEY = 'Alt';
  const { panelId } = await call('panel.open', { sourceId: 'workspace.processes', column: 1, top: 0.6 });
  const selector = JSON.stringify('.panel[data-panel-id="' + panelId + '"]');
  await wait(() => js(`!!document.querySelector(${selector})?.isConnected`));
  await pause(400);
  const placementNow = () => call('canvas.read', {}).then((doc) => doc.panels.find((p) => p.id === panelId)?.placement);
  const wide = () => js(`(()=>{
    const node=document.querySelector(${selector}); const one=document.querySelector('#canvas > .column[data-column="1"]').getBoundingClientRect()
    const slots=[...document.querySelectorAll('#canvas > .column > .panel-space')].filter(s=>s.dataset.spaceFor===${JSON.stringify(panelId)})
    return node.parentElement.id === 'canvas' && node.getBoundingClientRect().width > one.width * 1.8 && slots.length === 2
  })()`);
  // With the layout key held, the panel under the pointer shows a grip on each side; pressed,
  // the side is dragged (body.resizing). Retried while the page settles under the pointer.
  const gripOf = async (side) => {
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
      assert(attempt < 6, 'the panel\'s ' + side + ' side could not be pressed');
      await pause(300);
    }
  };
  const dragTo = async (from, x) => {
    const step = x > from.x ? 40 : -40;
    for (let at = from.x; step > 0 ? at <= x : at >= x; at += step) send({ type: 'mouseMove', x: at, y: from.y, button: 'left', modifiers: ['leftButtonDown', MOD] });
    send({ type: 'mouseMove', x, y: from.y, button: 'left', modifiers: ['leftButtonDown', MOD] });
  };
  const says = () => js(`document.querySelector('.edge-readout:not([hidden])')?.textContent ?? null`);

  // Its right side dragged over the second column: while dragging, the page is laid out with the
  // panel across both columns and a label says so; let go, it is kept, and kept after a reload.
  let grip = await gripOf('end');
  const secondRight = await js(`Math.round(document.querySelector('#canvas > .column[data-column="2"]').getBoundingClientRect().right - 20)`);
  await dragTo(grip, secondRight);
  await wait(async () => (await says()) === 'Both columns');
  await wait(() => js(`document.getElementById('canvas').dataset.preview === 'true'`));
  await wait(wide);
  assert.equal((await placementNow()).columnSpan ?? 1, 1, 'nothing is kept before it is let go');
  if (process.env.ADAM_SHOTS) require('node:fs').writeFileSync(require('node:path').join(process.env.ADAM_SHOTS, 'panel-side-drag.png'), (await contents.capturePage()).toPNG());
  send({ type: 'mouseUp', x: secondRight, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  send({ type: 'keyUp', keyCode: MOD_KEY });
  await wait(async () => (await placementNow())?.columnSpan === 2);
  await wait(() => js(`document.getElementById('canvas').dataset.preview === 'false'`));
  await wait(wide);
  assert(JSON.stringify(await call('canvas.overview', {})).includes('"columnSpan":2'), 'the overview reports the panel as two columns wide');
  window.reload();
  await wait(() => js(`!!document.querySelector(${selector})`).catch(() => false));
  await wait(wide);
  console.log('PASS a panel\'s side dragged with the layout key held lays the page out at the new width while dragging, says it, and keeps it (after a reload too)');

  // Esc while dragging a side: the page goes back and nothing is kept.
  grip = await gripOf('end');
  const firstMiddle = await js(`Math.round(document.querySelector('#canvas > .column[data-column="1"]').getBoundingClientRect().left + 60)`);
  await dragTo(grip, firstMiddle);
  await wait(async () => (await says()) === 'One column');
  await wait(async () => !(await wide()));
  send({ type: 'keyDown', keyCode: 'Escape', modifiers: [MOD] }); send({ type: 'keyUp', keyCode: 'Escape', modifiers: [MOD] });
  send({ type: 'mouseUp', x: firstMiddle, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  send({ type: 'keyUp', keyCode: MOD_KEY });
  await wait(wide);
  assert.equal((await placementNow()).columnSpan, 2, 'Esc keeps nothing');
  assert.equal(await js(`document.getElementById('canvas').dataset.preview`), 'false');
  console.log('PASS Esc while a side is dragged puts the page back and keeps nothing');

  // Wider is asked for than a page has columns: the panel is as wide as its page, two columns,
  // and does not reach into the page beside it.
  if ((await js(`document.querySelectorAll('#canvas > .column').length`)) >= 3) {
    const columnWidth = await js(`document.querySelector('#canvas > .column[data-column="1"]').getBoundingClientRect().width`);
    await call('panel.arrange', { panelId, column: 1, columnSpan: 3 });
    await wait(() => placementNow().then((p) => p?.columnSpan === 3));
    await pause(600);
    const reach = await js(`(() => { const box = document.querySelector(${selector}).getBoundingClientRect(); return { width: box.width, right: box.right, third: document.querySelector('#canvas > .column[data-column="3"]').getBoundingClientRect().left }; })()`);
    assert(reach.width > columnWidth * 1.8 && reach.width < columnWidth * 2.4 && reach.right < reach.third, 'a panel asked to be three columns wide is its page wide: ' + JSON.stringify({ reach, columnWidth }));
    await call('panel.arrange', { panelId, columnSpan: 2 });
    await wait(wide);
    console.log('PASS a panel asked for more columns than a page has is as wide as its page');
  }

  // The layout key held shows the outlines; a shortcut with it, or losing focus, puts them away;
  // with it the wheel neither zooms nor changes anything.
  const outlined = () => js(`document.body.classList.contains('layout-outlines')`);
  const sizing = () => js(`document.body.classList.contains('layout-sizing')`);
  const configNow = () => call('workspace.config', {});
  const start = await configNow();
  await focus();
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  await wait(outlined);
  const centre = await js(`(()=>{ const r=document.querySelector('#canvas > .column[data-column="1"]').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height * .3) } })()`);
  send({ type: 'mouseMove', x: centre.x, y: centre.y, modifiers: [MOD] });
  for (let i = 0; i < 3; i++) send({ type: 'mouseWheel', x: centre.x, y: centre.y, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: [MOD] });
  await pause(700);
  assert.equal(contents.getZoomFactor(), 1, 'Ctrl+wheel does not zoom the page');
  assert.equal((await configNow()).fontSize, start.fontSize, 'the layout key with the wheel changes no setting of the book');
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

  // The size key: the pointer selects the region it is over, which is marked with a readout, and
  // the wheel changes it. Over a column's text, the document's text size; at a column's inner
  // edge, the columns' padding; between two columns, the gap; at a panel's edge, its padding.
  // (Over text: a paragraph of it, written here. Over a column's empty space the wheel is the
  // canvas's column count: canvas-layout-check.)
  const sized = (await call('canvas.write', { markdown: 'The wheel sizes this text. '.repeat(10) })).blockIds[0];
  await wait(() => js(`!!document.querySelector('#canvas > .column[data-column="1"] > .block[data-block-id="${sized}"]')`));
  await pause(400);
  const spots = await js(`(()=>{ const two=document.querySelector('#canvas > .column[data-column="1"]').getBoundingClientRect(); const next=document.querySelector('#canvas > .column[data-column="2"]').getBoundingClientRect();
    const b=document.querySelector('#canvas .block[data-block-id="${sized}"]').getBoundingClientRect();
    const y=Math.round(b.top + Math.min(20, b.height / 2)); return { text: { x: Math.round(two.left + two.width / 2), y }, edge: { x: Math.round(two.left + 3), y }, gap: { x: Math.round((two.right + next.left) / 2), y } } })()`);
  const region = () => js(`(() => { const band = document.querySelector('#canvas > .layout-region'); return { band: band?.dataset.part ?? null, outlined: document.querySelector('[data-layout-target="true"]')?.className ?? null, readout: document.querySelector('.layout-readout:not(.edge-readout):not([hidden])')?.textContent ?? null }; })()`);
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
  // Over a column, text or not: how many columns the canvas has (the text is scaled with the
  // layout key, below).
  const overText = await wheelOver(spots.text, 1);
  await wait(async () => (await call('canvas.read', {})).canvases?.['']?.columns !== undefined);
  assert.deepEqual([overText.band, /column/.test(overText.outlined ?? ''), /^Columns/.test(overText.readout ?? '')], [null, true, true], 'over a column it is outlined and the readout names the columns: ' + JSON.stringify(overText));
  await call('canvas.layout', { reset: true });
  await pause(400);
  // The layout key with the wheel over a paragraph: that paragraph's content, scaled.
  await focus();
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  await wait(outlined);
  const onText = await js(`(()=>{ const r=document.querySelector('#canvas .block[data-block-id="${sized}"]').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(20, r.height / 2)) } })()`);
  send({ type: 'mouseMove', x: onText.x, y: onText.y, modifiers: [MOD] });
  for (let i = 0; i < 2; i++) send({ type: 'mouseWheel', x: onText.x, y: onText.y, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: [MOD] });
  await pause(150);
  send({ type: 'keyUp', keyCode: MOD_KEY });
  await wait(async () => Math.abs(((await call('canvas.read', {})).blocks.find((block) => block.id === sized)?.scale ?? 1) - 1.2) < .01);
  assert.equal((await configNow()).fontSize, start.fontSize, 'only that paragraph: the book\'s text size is as it was');
  // (The padding and the gap are the canvas's: kept with the chapter, canvases.mjs.)
  const canvasNow = async () => (await call('canvas.read', {})).canvases?.[''] ?? {};
  const overEdge = await wheelOver(spots.edge, 2);
  await wait(async () => (await canvasNow()).columnPadding !== undefined);
  assert.deepEqual([overEdge.band, /^Column padding/.test(overEdge.readout ?? '')], ['padding', true], 'at a column\'s inner edge its padding is marked by a band: ' + JSON.stringify(overEdge));
  assert.equal((await configNow()).columnPadding, start.columnPadding, 'the book\'s is as it was');
  await call('canvas.layout', { reset: true });
  await pause(300);
  const overGap = await wheelOver(spots.gap, 2);
  await wait(async () => (await canvasNow()).columnGap !== undefined);
  assert.deepEqual([overGap.band, /^Column gap/.test(overGap.readout ?? '')], ['gap', true], 'between two columns the gap is marked: ' + JSON.stringify(overGap));
  const panelEdge = await js(`(()=>{ const r=document.querySelector(${selector}).getBoundingClientRect(); return { x: Math.round(r.left + 3), y: Math.round(r.top + r.height * .6) } })()`);
  const overPanelEdge = await wheelOver(panelEdge, 2);
  assert.deepEqual([overPanelEdge.band, /^Panel padding/.test(overPanelEdge.readout ?? '')], ['padding', true], 'at a panel\'s edge its padding is marked: ' + JSON.stringify(overPanelEdge));
  await wait(() => placementNow().then((p) => p?.padding > 0));
  const after = await configNow();
  assert.deepEqual([after.fontSize, after.pageWidth, after.pageMargin], [start.fontSize, start.pageWidth, start.pageMargin], 'each turn of the wheel changed only what it was over');
  assert.equal(await js(`!!document.querySelector('#canvas > .layout-region')`), false, 'nothing stays marked once the size key is let go');
  assert.equal(contents.getZoomFactor(), 1);
  console.log('PASS the layout key outlines the boxes, and with the wheel scales the node under it (a paragraph); the size key marks the region the wheel changes (columns over a column, padding at a column\'s edge, the gap between columns, a panel\'s padding); shortcuts and blur clear the outlines');
  await call('workspace.configure', { fontSize: start.fontSize, columnGap: start.columnGap, columnPadding: start.columnPadding, columns: config.columns });
  await call('canvas.layout', { reset: true });
  await call('panel.arrange', { panelId, automatic: ['padding'] });
  await pause(400);

  // The page is drawn at the scale that fits and does not fill the window. Beside it, the size
  // key with the wheel adjusts the page (its width: how much of the room it takes).
  const beside = await js(`(() => { const r = document.getElementById('canvas').getBoundingClientRect(); const room = Math.max(r.left, innerWidth - r.right); return room > 24 ? { x: Math.round(r.left > innerWidth - r.right ? r.left / 2 : (r.right + innerWidth) / 2), y: Math.round(r.top + r.height / 2), scale: getComputedStyle(document.getElementById('canvas')).getPropertyValue('--page-scale') } : null; })()`);
  const widthBefore = (await call('workspace.config', {})).pageWidth ?? 100;
  if (beside) {
    send({ type: 'keyDown', keyCode: SIZE_KEY, modifiers: [SIZE] });
    send({ type: 'mouseMove', x: beside.x, y: beside.y, modifiers: [SIZE] });
    for (let i = 0; i < 2; i++) send({ type: 'mouseWheel', x: beside.x, y: beside.y, deltaX: 0, deltaY: -120, wheelTicksY: -1, canScroll: true, modifiers: [SIZE] });
    send({ type: 'keyUp', keyCode: SIZE_KEY });
    await wait(() => call('workspace.config', {}).then((value) => (value.pageWidth ?? 100) < widthBefore)).catch((error) => { throw Error(error.message + ' — beside the page at ' + JSON.stringify(beside)); });
    await wait(async () => Number(await js(`getComputedStyle(document.getElementById('canvas')).getPropertyValue('--page-scale')`)) < Number(beside.scale));
    await wait(() => call('workspace.config', {}).then((value) => (value.pageWidth ?? 100) <= widthBefore - 4));
    await call('workspace.configure', { pageWidth: widthBefore });
    await wait(() => call('workspace.config', {}).then((value) => (value.pageWidth ?? 100) === widthBefore));
    console.log('PASS the size key with the wheel beside the page changes how much of the window the page takes; the page is drawn at that scale');
  }

  // A panel in the second column of its page is widened by its left side, back over the first:
  // its page is the room it has, not the page beside.
  await call('panel.arrange', { panelId, column: 2, columnSpan: 1 });
  await wait(() => js(`document.querySelector(${selector}).closest('.column')?.dataset.column === '2'`));
  await pause(400);
  grip = await gripOf('start');
  assert(grip.width >= 9, 'the grip is as wide on the screen as on a page drawn full size: ' + JSON.stringify(grip));
  const third = await js(`(() => { const three = document.querySelector('#canvas > .column[data-column="3"]')?.getBoundingClientRect(); return three ? Math.round(three.left + three.width / 2) : null; })()`);
  if (third) {
    // Towards the page beside it: nothing to gain there.
    await dragTo(grip, third);
    await wait(async () => (await says()) === 'One column', 3000);
  }
  const firstLeft = await js(`Math.round(document.querySelector('#canvas > .column[data-column="1"]').getBoundingClientRect().left + 20)`);
  await dragTo(grip, firstLeft);
  await wait(async () => (await says()) === 'Both columns');
  await wait(wide);
  send({ type: 'mouseUp', x: firstLeft, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  send({ type: 'keyUp', keyCode: MOD_KEY });
  await wait(() => placementNow().then((p) => p?.columnSpan === 2 && p.column === 1));
  await wait(wide);
  console.log('PASS a panel in its page\'s second column is widened back over the first by its left side, never into the page beside');

  // The scale the page is drawn at is settled: it is the same after the page has been measured
  // many times over, and the page takes a good part of the window.
  const scaleNow = () => js(`Number(getComputedStyle(document.getElementById('canvas')).getPropertyValue('--page-scale'))`);
  const settledScale = await scaleNow();
  for (let i = 0; i < 12; i++) { await js(`window.dispatchEvent(new Event('resize')); true`); await pause(60); }
  assert.equal(await scaleNow(), settledScale, 'the scale does not drift');
  const taken = await js(`(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return Math.max(r.width / innerWidth, r.height / innerHeight); })()`);
  assert(settledScale > 0.25 && taken > 0.6, 'the page fills the window one way or the other: ' + JSON.stringify({ settledScale, taken }));
  console.log('PASS the page is drawn at a settled scale that fills the window');

  // A panel is as tall as its content: no height is kept for it.
  assert.equal((await placementNow()).height, undefined, 'no height is kept');
  await call('panel.close', { panelId });
}

module.exports = { verifyLayout };
