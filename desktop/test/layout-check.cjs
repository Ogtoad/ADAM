// Real-app checks for the layout interactions: column-snapped resizing of a panel, Ctrl outlines,
// Ctrl+scroll adjustments, and that Ctrl+wheel no longer zooms. Driven with real input events.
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
  const { panelId } = await call('panel.open', { sourceId: 'workspace.processes', column: 1, top: 0.6 });
  const selector = JSON.stringify('.panel[data-panel-id="' + panelId + '"]');
  await wait(() => js(`!!document.querySelector(${selector})?.querySelector('.span-handle')`));
  await pause(400);

  // Drag the handle into the next column: the outline shows two columns, release keeps it.
  // The page may still be settling after the panel arrived, so the press is retried until it
  // lands on the handle.
  // Sizing needs Ctrl held: the handles show and take the pointer only then.
  send({ type: 'keyDown', keyCode: MOD_KEY });
  await wait(() => js(`document.body.classList.contains('layout-outlines')`));
  let at;
  for (let attempt = 0; ; attempt++) {
    at = await js(`(()=>{
      const handle=document.querySelector(${selector}).querySelector('.span-handle').getBoundingClientRect()
      const second=document.querySelector('#canvas > .column[data-column="2"]').getBoundingClientRect()
      return { x: Math.round(handle.x + handle.width / 2), y: Math.round(handle.y + handle.height / 2), to: Math.round(second.right - 20) }
    })()`);
    send({ type: 'mouseMove', x: at.x, y: at.y, modifiers: [MOD] });
    send({ type: 'mouseDown', x: at.x, y: at.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    await pause(120);
    if (await js(`document.body.classList.contains('resizing')`)) break;
    send({ type: 'mouseUp', x: at.x, y: at.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    assert(attempt < 10, 'the resize handle could not be pressed');
    await pause(300);
  }
  // The window may have been maximised since the press was aimed: the target column is measured now.
  at.to = await js(`Math.round(document.querySelector('#canvas > .column[data-column="2"]').getBoundingClientRect().right - 20)`);
  for (let x = at.x; x <= at.to; x += 40) send({ type: 'mouseMove', x, y: at.y, button: 'left', modifiers: ['leftButtonDown', MOD] });
  send({ type: 'mouseMove', x: at.to, y: at.y, button: 'left', modifiers: ['leftButtonDown', MOD] });
  await wait(() => js(`document.querySelector('.span-ghost')?.textContent === '2 columns'`)).catch(async (error) => {
    console.error('The outline did not show two columns; aimed at', JSON.stringify(at), await js(`JSON.stringify({ ghost: document.querySelector('.span-ghost')?.textContent ?? null, resizing: document.body.classList.contains('resizing'),
      columns: [...document.querySelectorAll('#canvas > .column')].map((node) => Math.round(node.getBoundingClientRect().right)), scrollY, inner: [innerWidth, innerHeight] })`));
    throw error;
  });
  send({ type: 'mouseUp', x: at.to, y: at.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  await wait(() => call('canvas.read', {}).then((doc) => doc.panels.find((p) => p.id === panelId)?.placement.columnSpan === 2));
  const wide = () => js(`(()=>{
    const node=document.querySelector(${selector}); const one=document.querySelector('#canvas > .column[data-column="1"]').getBoundingClientRect()
    const slots=[...document.querySelectorAll('#canvas > .column > .panel-space')].filter(s=>s.dataset.spaceFor===${JSON.stringify(panelId)})
    return node.parentElement.id === 'canvas' && node.getBoundingClientRect().width > one.width * 1.8 && slots.length === 2
  })()`);
  await wait(wide);
  const overview = await call('canvas.overview', {});
  const summary = JSON.stringify(overview).includes('"columnSpan":2');
  assert(summary, 'the overview reports the panel as two columns wide');
  window.reload();
  await wait(() => js(`!!document.querySelector(${selector})`).catch(() => false));
  await wait(wide);
  console.log('PASS a panel resized to two columns shows the snapped outline, lies across both columns and survives a reload');
  // Wider is asked for than a page has columns: the panel is as wide as its page, two columns,
  // and does not reach into the page beside it.
  if ((await js(`document.querySelectorAll('#canvas > .column').length`)) >= 3) {
    const columnWidth = await js(`document.querySelector('#canvas > .column[data-column="1"]').getBoundingClientRect().width`);
    await call('panel.arrange', { panelId, column: 1, columnSpan: 3 });
    await wait(() => call('canvas.read', {}).then((doc) => doc.panels.find((p) => p.id === panelId)?.placement.columnSpan === 3));
    await pause(600);
    const reach = await js(`(() => { const box = document.querySelector(${selector}).getBoundingClientRect(); return { width: box.width, right: box.right, third: document.querySelector('#canvas > .column[data-column="3"]').getBoundingClientRect().left }; })()`);
    assert(reach.width > columnWidth * 1.8 && reach.width < columnWidth * 2.4 && reach.right < reach.third, 'a panel asked to be three columns wide is its page wide: ' + JSON.stringify({ reach, columnWidth }));
    await call('panel.arrange', { panelId, columnSpan: 2 });
    await wait(wide);
    console.log('PASS a panel asked for more columns than a page has is as wide as its page');
  }

  // Ctrl held shows the outlines; Ctrl+wheel adjusts the container under the pointer and never zooms.
  const headAt = () => js(`(()=>{ const r=document.querySelector(${selector}).querySelector('.panel-head').getBoundingClientRect(); return { x: Math.round(r.x + 30), y: Math.round(r.y + r.height / 2) } })()`);
  let head = await headAt();
  const outlined = () => js(`document.body.classList.contains('layout-outlines')`);
  await focus();
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  await wait(outlined);
  send({ type: 'mouseMove', x: head.x, y: head.y, modifiers: [MOD] });
  const heightSet = () => call('canvas.read', {}).then((doc) => Number.isFinite(doc.panels.find((p) => p.id === panelId)?.placement.height));
  // (The page may still be settling where it stands in the window: the wheel is turned over the
  // panel's head where it is now, and again there if it had moved from under the pointer.)
  for (let attempt = 0; ; attempt++) {
    for (let i = 0; i < 3; i++) send({ type: 'mouseWheel', x: head.x, y: head.y, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: [MOD] });
    if (await wait(heightSet, 2500).catch(() => false)) break;
    assert(attempt < 3, 'Ctrl+wheel over a panel sets its height');
    head = await headAt();
    send({ type: 'mouseMove', x: head.x, y: head.y, modifiers: [MOD] });
  }
  assert.equal(contents.getZoomFactor(), 1, 'Ctrl+wheel does not zoom the page');
  send({ type: 'keyUp', keyCode: MOD_KEY });
  await wait(async () => !(await outlined()));
  // Ctrl used for a shortcut does not leave the outlines on, nor does losing focus.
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
  // The pointer selects: with Ctrl held, the region it is over is marked, and the wheel changes
  // that region. Over a column's text it is the document's text size; at a column's inner edge,
  // the columns' padding; between two columns, the gap. The room around content is marked by a band.
  const configNow = () => call('workspace.config', {});
  const start = await configNow();
  const spots = await js(`(()=>{ const two=document.querySelector('#canvas > .column[data-column="1"]').getBoundingClientRect(); const next=document.querySelector('#canvas > .column[data-column="2"]').getBoundingClientRect();
    const y=Math.round(two.top + two.height * .8); return { text: { x: Math.round(two.left + two.width / 2), y }, edge: { x: Math.round(two.left + 3), y }, gap: { x: Math.round((two.right + next.left) / 2), y } } })()`);
  const region = () => js(`(() => { const band = document.querySelector('#canvas > .layout-region'); return { band: band?.dataset.part ?? null, outlined: document.querySelector('[data-layout-target="true"]')?.className ?? null, readout: document.querySelector('.layout-readout:not([hidden])')?.textContent ?? null }; })()`);
  const wheelOver = async (spot, notches) => {
    await focus();
    send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
    send({ type: 'mouseMove', x: spot.x + 1, y: spot.y, modifiers: [MOD] });
    send({ type: 'mouseMove', x: spot.x, y: spot.y, modifiers: [MOD] });
    await wait(outlined);
    await pause(120);
    const marked = await region();
    for (let i = 0; i < Math.abs(notches); i++) send({ type: 'mouseWheel', x: spot.x, y: spot.y, deltaX: 0, deltaY: 120 * Math.sign(notches), wheelTicksY: Math.sign(notches), canScroll: true, modifiers: [MOD] });
    await pause(150);
    send({ type: 'keyUp', keyCode: MOD_KEY });
    return marked;
  };
  const overText = await wheelOver(spots.text, 2);
  await wait(async () => (await configNow()).fontSize !== start.fontSize);
  assert.deepEqual([overText.band, /column/.test(overText.outlined ?? ''), /^Text size/.test(overText.readout ?? '')], [null, true, true], 'over text the column is outlined and the readout names the text size: ' + JSON.stringify(overText));
  const overEdge = await wheelOver(spots.edge, 2);
  await wait(async () => (await configNow()).columnPadding !== start.columnPadding);
  assert.deepEqual([overEdge.band, /^Column padding/.test(overEdge.readout ?? '')], ['padding', true], 'at a column\'s inner edge its padding is marked by a band: ' + JSON.stringify(overEdge));
  await call('workspace.configure', { columnPadding: start.columnPadding });
  await pause(300);
  const overGap = await wheelOver(spots.gap, 2);
  await wait(async () => (await configNow()).columnGap !== start.columnGap);
  assert.deepEqual([overGap.band, /^Column gap/.test(overGap.readout ?? '')], ['gap', true], 'between two columns the gap is marked: ' + JSON.stringify(overGap));
  // A panel: over its content the wheel changed its height (above); at its edge, its padding.
  const panelEdge = await js(`(()=>{ const r=document.querySelector(${selector}).getBoundingClientRect(); return { x: Math.round(r.left + 3), y: Math.round(r.top + r.height * .6) } })()`);
  const overPanelEdge = await wheelOver(panelEdge, 2);
  assert.deepEqual([overPanelEdge.band, /^Panel padding/.test(overPanelEdge.readout ?? '')], ['padding', true], 'at a panel\'s edge its padding is marked: ' + JSON.stringify(overPanelEdge));
  await wait(() => call('canvas.read', {}).then((doc) => doc.panels.find((p) => p.id === panelId)?.placement.padding > 0));
  const after = await configNow();
  assert.deepEqual([after.fontSize !== start.fontSize, after.pageWidth, after.pageMargin], [true, start.pageWidth, start.pageMargin], 'each turn of the wheel changed only what it was over');
  assert.equal(await js(`!!document.querySelector('#canvas > .layout-region')`), false, 'nothing stays marked once Ctrl is let go');
  assert.equal(contents.getZoomFactor(), 1);
  console.log('PASS Ctrl shows the layout outlines; the pointer selects the region the wheel changes (text size over text, padding at a column\'s edge, the gap between columns), marked while Ctrl is held; shortcuts and blur clear the outlines');
  await call('workspace.configure', { fontSize: start.fontSize, columnGap: start.columnGap, columnPadding: start.columnPadding, columns: config.columns });
  await pause(400);

  // The page is drawn at the scale that fits and does not fill the window. Beside it, Ctrl+wheel
  // still adjusts the page (its width: how much of the room it takes).
  const beside = await js(`(() => { const r = document.getElementById('canvas').getBoundingClientRect(); const room = Math.max(r.left, innerWidth - r.right); return room > 24 ? { x: Math.round(r.left > innerWidth - r.right ? r.left / 2 : (r.right + innerWidth) / 2), y: Math.round(r.top + r.height / 2), scale: getComputedStyle(document.getElementById('canvas')).getPropertyValue('--page-scale') } : null; })()`);
  const widthBefore = (await call('workspace.config', {})).pageWidth ?? 100;
  if (beside) {
    send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
    send({ type: 'mouseMove', x: beside.x, y: beside.y, modifiers: [MOD] });
    for (let i = 0; i < 2; i++) send({ type: 'mouseWheel', x: beside.x, y: beside.y, deltaX: 0, deltaY: -120, wheelTicksY: -1, canScroll: true, modifiers: [MOD] });
    send({ type: 'keyUp', keyCode: MOD_KEY });
    await wait(() => call('workspace.config', {}).then((value) => (value.pageWidth ?? 100) < widthBefore)).catch((error) => { throw Error(error.message + ' — beside the page at ' + JSON.stringify(beside)); });
    // The page is drawn smaller for it, and laid out as it was: the same columns hold the same blocks.
    await wait(async () => Number(await js(`getComputedStyle(document.getElementById('canvas')).getPropertyValue('--page-scale')`)) < Number(beside.scale));
    // Both turns of the wheel are saved before the width is put back: the second may arrive after
    // the key is let go and is held a moment before it is saved, and saved after this it left
    // the page narrower for every check that follows (the fit check found a page that did not
    // fill its window).
    await wait(() => call('workspace.config', {}).then((value) => (value.pageWidth ?? 100) <= widthBefore - 4));
    await call('workspace.configure', { pageWidth: widthBefore });
    await wait(() => call('workspace.config', {}).then((value) => (value.pageWidth ?? 100) === widthBefore));
    console.log('PASS Ctrl+wheel beside the page changes how much of the window the page takes; the page is drawn at that scale');
  }

  // A panel in the second column of its page has its width handle on the left: its page is the
  // room it has, and it is widened back over the first column, not into the page beside.
  await call('panel.arrange', { panelId, column: 2, columnSpan: 1 });
  await wait(() => js(`document.querySelector(${selector}).dataset.handle === 'start' && document.querySelector(${selector}).closest('.column')?.dataset.column === '2'`));
  await pause(400);
  send({ type: 'keyDown', keyCode: MOD_KEY });
  await wait(() => js(`document.body.classList.contains('layout-outlines')`));
  const grip = await js(`(() => { const h = document.querySelector(${selector}).querySelector('.span-handle').getBoundingClientRect(); const one = document.querySelector('#canvas > .column[data-column="1"]').getBoundingClientRect(); const three = document.querySelector('#canvas > .column[data-column="3"]')?.getBoundingClientRect();
    return { x: Math.round(h.x + h.width / 2), y: Math.round(h.y + h.height / 2), width: h.width, left: Math.round(one.left + 20), right: three ? Math.round(three.left + three.width / 2) : null }; })()`);
  assert(grip.width >= 7, 'the handle is as wide on the screen as on a page drawn full size: ' + JSON.stringify(grip));
  send({ type: 'mouseMove', x: grip.x, y: grip.y, modifiers: [MOD] });
  send({ type: 'mouseDown', x: grip.x, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  await wait(() => js(`document.body.classList.contains('resizing')`));
  // Towards the page beside it first: nothing to gain there.
  if (grip.right) {
    send({ type: 'mouseMove', x: grip.right, y: grip.y, button: 'left', modifiers: ['leftButtonDown', MOD] });
    await pause(120);
    let says = null;
    await wait(async () => { says = await js(`document.querySelector('.span-ghost')?.textContent ?? null`); return says === 'One column'; }, 3000)
      .catch(async () => { throw Error('the panel does not reach into the page beside it: the outline says ' + JSON.stringify(says) + ' ' + JSON.stringify(grip) + ' ' + JSON.stringify(await js(`(() => { const n = document.querySelector(${selector}); const r = n.getBoundingClientRect(); const c = n.closest('.column')?.getBoundingClientRect(); const k = document.getElementById('canvas'); return { panel: [Math.round(r.top), Math.round(r.bottom)], column: c && [Math.round(c.top), Math.round(c.bottom)], window: [innerWidth, innerHeight], capped: n.dataset.capped, sized: n.dataset.sized, transform: k.style.transform, stretch: k.style.getPropertyValue('--stretch'), cls: document.body.className, before: [...(n.closest('.column')?.children ?? [])].map(x => (x.dataset.blockId ?? x.dataset.panelId ?? x.className).slice(0, 12) + ':' + Math.round(x.getBoundingClientRect().height)) } })()`)) + ' ' + JSON.stringify((await call('canvas.read', {})).panels.find((p) => p.id === panelId)?.placement)); });
  }
  for (let x = grip.x; x >= grip.left; x -= 40) send({ type: 'mouseMove', x, y: grip.y, button: 'left', modifiers: ['leftButtonDown', MOD] });
  send({ type: 'mouseMove', x: grip.left, y: grip.y, button: 'left', modifiers: ['leftButtonDown', MOD] });
  await wait(() => js(`document.querySelector('.span-ghost')?.textContent === '2 columns'`));
  send({ type: 'mouseUp', x: grip.left, y: grip.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  send({ type: 'keyUp', keyCode: MOD_KEY });
  await wait(() => call('canvas.read', {}).then((doc) => { const p = doc.panels.find((item) => item.id === panelId)?.placement; return p?.columnSpan === 2 && p.column === 1; }));
  await wait(wide);
  console.log('PASS a panel in its page\'s second column is widened back over the first, by a handle on its left that is as wide on screen at any scale');

  // The scale the page is drawn at is settled: it is the same after the page has been measured
  // many times over, and the page takes a good part of the window.
  const scaleNow = () => js(`Number(getComputedStyle(document.getElementById('canvas')).getPropertyValue('--page-scale'))`);
  const settledScale = await scaleNow();
  for (let i = 0; i < 12; i++) { await js(`window.dispatchEvent(new Event('resize')); true`); await pause(60); }
  assert.equal(await scaleNow(), settledScale, 'the scale does not drift');
  const taken = await js(`(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return Math.max(r.width / innerWidth, r.height / innerHeight); })()`);
  assert(settledScale > 0.25 && taken > 0.6, 'the page fills the window one way or the other: ' + JSON.stringify({ settledScale, taken }));
  console.log('PASS the page is drawn at a settled scale that fills the window');

  // ---------- the bottom edge: drag for a height, double-click to fit the content again ----------
  await wait(() => js(`!!document.querySelector(${selector})?.querySelector(':scope > .height-handle')`));
  const heightOf = () => call('canvas.read', {}).then((doc) => doc.panels.find((p) => p.id === panelId)?.placement.height);
  // Heights are the page's own (what a placement keeps); the page is drawn at a scale, so the
  // pointer's 70 pixels on the screen are 70 / scale of the page's.
  const pageScale = Number(await js(`getComputedStyle(document.getElementById('canvas')).getPropertyValue('--page-scale')`)) || 1;
  const bodyHeight = () => js(`Math.round(document.querySelector(${selector}).querySelector(':scope > .panel-body').getBoundingClientRect().height / ${pageScale})`);
  const edge = () => js(`(()=>{ const r=document.querySelector(${selector}).querySelector(':scope > .height-handle').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`);
  // Ctrl held again: the handles take the pointer only then.
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  await wait(() => js(`document.body.classList.contains('layout-outlines')`));
  const from = await edge();
  const before = await bodyHeight();
  send({ type: 'mouseMove', x: from.x, y: from.y, modifiers: [MOD] });
  send({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1, modifiers: [MOD] });
  for (const step of [20, 45, 70]) { send({ type: 'mouseMove', x: from.x, y: from.y + step, button: 'left', modifiers: [MOD] }); await pause(40); }
  // While dragging, the body already has the height and the handle says it.
  const dragged = Number.parseInt(await wait(() => js(`document.querySelector(${selector}).querySelector(':scope > .height-handle').dataset.height`)), 10);
  assert(Math.abs(dragged - (before + 70 / pageScale)) <= 2, 'dragged by what the pointer moved, in the page\'s pixels: ' + JSON.stringify({ before, dragged, pageScale }));
  await wait(async () => Math.abs((await bodyHeight()) - dragged) <= 1).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify({ before, dragged, now: await bodyHeight(), pageScale, state: await js(`(()=>{ const n=document.querySelector(${selector}); const c=document.getElementById('canvas'); return { capped: n.dataset.capped, sized: n.dataset.sized, body: n.style.getPropertyValue('--panel-body-height'), room: n.style.getPropertyValue('--panel-room'), stretch: c.style.getPropertyValue('--stretch'), scale: c.style.getPropertyValue('--page-scale'), columns: c.dataset.columns, resizing: document.body.className } })()`) })); });
  if (process.env.ADAM_SHOTS) require('node:fs').writeFileSync(require('node:path').join(process.env.ADAM_SHOTS, 'panel-height-drag.png'), (await contents.capturePage()).toPNG());
  send({ type: 'mouseUp', x: from.x, y: from.y + 70, button: 'left', clickCount: 1, modifiers: [MOD] });
  await wait(async () => (await heightOf()) === dragged);
  await wait(async () => Math.abs((await bodyHeight()) - dragged) <= 1);
  // Ctrl+Z takes the height back, as any change of the user's.
  send({ type: 'keyDown', keyCode: 'z', modifiers: [MOD] }); send({ type: 'keyUp', keyCode: 'z', modifiers: [MOD] });
  await wait(async () => (await heightOf()) !== dragged);
  send({ type: 'keyDown', keyCode: 'Z', modifiers: [MOD, 'shift'] }); send({ type: 'keyUp', keyCode: 'Z', modifiers: [MOD, 'shift'] });
  await wait(async () => (await heightOf()) === dragged);
  // A double click on the edge lets the panel take its content's height again.
  // (The shortcut above put the outlines away.)
  send({ type: 'keyUp', keyCode: MOD_KEY });
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  await wait(() => js(`document.body.classList.contains('layout-outlines')`));
  const again = await edge();
  for (const clickCount of [1, 2]) { send({ type: 'mouseDown', x: again.x, y: again.y, button: 'left', clickCount, modifiers: [MOD] }); send({ type: 'mouseUp', x: again.x, y: again.y, button: 'left', clickCount, modifiers: [MOD] }); }
  await wait(async () => (await heightOf()) === undefined);
  assert.equal(await js(`document.querySelector(${selector}).dataset.sized`), undefined, 'the panel is as tall as its content');
  send({ type: 'keyUp', keyCode: MOD_KEY });
  console.log('PASS a panel\'s bottom edge is dragged for its height (with Ctrl held: shown while dragging, kept, undone and redone), and a Ctrl double click fits the content again');
  await call('panel.close', { panelId });
}

module.exports = { verifyLayout };
