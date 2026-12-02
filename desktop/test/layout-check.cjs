// Real-app checks for the layout interactions: column-snapped resizing of a panel, Ctrl outlines,
// Ctrl+scroll adjustments, and that Ctrl+wheel no longer zooms. Driven with real input events.
const assert = require('node:assert/strict');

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
  send({ type: 'keyDown', keyCode: 'Control' });
  await wait(() => js(`document.body.classList.contains('layout-outlines')`));
  let at;
  for (let attempt = 0; ; attempt++) {
    at = await js(`(()=>{
      const handle=document.querySelector(${selector}).querySelector('.span-handle').getBoundingClientRect()
      const second=document.querySelector('#canvas > .column[data-column="2"]').getBoundingClientRect()
      return { x: Math.round(handle.x + handle.width / 2), y: Math.round(handle.y + handle.height / 2), to: Math.round(second.right - 20) }
    })()`);
    send({ type: 'mouseMove', x: at.x, y: at.y, modifiers: ['control'] });
    send({ type: 'mouseDown', x: at.x, y: at.y, button: 'left', clickCount: 1, modifiers: ['control'] });
    await pause(120);
    if (await js(`document.body.classList.contains('resizing')`)) break;
    send({ type: 'mouseUp', x: at.x, y: at.y, button: 'left', clickCount: 1, modifiers: ['control'] });
    assert(attempt < 10, 'the resize handle could not be pressed');
    await pause(300);
  }
  // The window may have been maximised since the press was aimed: the target column is measured now.
  at.to = await js(`Math.round(document.querySelector('#canvas > .column[data-column="2"]').getBoundingClientRect().right - 20)`);
  for (let x = at.x; x <= at.to; x += 40) send({ type: 'mouseMove', x, y: at.y, button: 'left', modifiers: ['leftButtonDown', 'control'] });
  send({ type: 'mouseMove', x: at.to, y: at.y, button: 'left', modifiers: ['leftButtonDown', 'control'] });
  await wait(() => js(`document.querySelector('.span-ghost')?.textContent === '2 columns'`)).catch(async (error) => {
    console.error('The outline did not show two columns; aimed at', JSON.stringify(at), await js(`JSON.stringify({ ghost: document.querySelector('.span-ghost')?.textContent ?? null, resizing: document.body.classList.contains('resizing'),
      columns: [...document.querySelectorAll('#canvas > .column')].map((node) => Math.round(node.getBoundingClientRect().right)), scrollY, inner: [innerWidth, innerHeight] })`));
    throw error;
  });
  send({ type: 'mouseUp', x: at.to, y: at.y, button: 'left', clickCount: 1, modifiers: ['control'] });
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
  // Wider still: as many columns as the layout has may be asked for.
  if (config.columns >= 4 || (await js(`document.querySelectorAll('#canvas > .column').length`)) >= 3) {
    const columnWidth = await js(`document.querySelector('#canvas > .column[data-column="1"]').getBoundingClientRect().width`);
    await call('panel.arrange', { panelId, column: 1, columnSpan: 3 });
    await wait(() => js(`document.querySelector(${selector}).getBoundingClientRect().width > ${columnWidth} * 2.8`));
    await call('panel.arrange', { panelId, columnSpan: 2 });
    await wait(wide);
    console.log('PASS a panel spans three columns when asked to, and two again');
  }

  // Ctrl held shows the outlines; Ctrl+wheel adjusts the container under the pointer and never zooms.
  const head = await js(`(()=>{ const r=document.querySelector(${selector}).querySelector('.panel-head').getBoundingClientRect(); return { x: Math.round(r.x + 30), y: Math.round(r.y + r.height / 2) } })()`);
  const outlined = () => js(`document.body.classList.contains('layout-outlines')`);
  contents.focus();
  send({ type: 'keyDown', keyCode: 'Control', modifiers: ['control'] });
  await wait(outlined);
  send({ type: 'mouseMove', x: head.x, y: head.y, modifiers: ['control'] });
  for (let i = 0; i < 3; i++) send({ type: 'mouseWheel', x: head.x, y: head.y, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: ['control'] });
  await wait(() => call('canvas.read', {}).then((doc) => Number.isFinite(doc.panels.find((p) => p.id === panelId)?.placement.height)));
  assert.equal(contents.getZoomFactor(), 1, 'Ctrl+wheel does not zoom the page');
  send({ type: 'keyUp', keyCode: 'Control' });
  await wait(async () => !(await outlined()));
  // Ctrl used for a shortcut does not leave the outlines on, nor does losing focus.
  send({ type: 'keyDown', keyCode: 'Control', modifiers: ['control'] });
  send({ type: 'keyDown', keyCode: 'C', modifiers: ['control'] });
  send({ type: 'keyUp', keyCode: 'C', modifiers: ['control'] });
  await pause(400);
  assert.equal(await outlined(), false, 'Ctrl+C shows no outlines');
  send({ type: 'keyUp', keyCode: 'Control' });
  send({ type: 'keyDown', keyCode: 'Control', modifiers: ['control'] });
  await wait(outlined);
  await js(`window.dispatchEvent(new Event('blur'))`);
  assert.equal(await outlined(), false, 'losing focus clears the outlines');
  send({ type: 'keyUp', keyCode: 'Control' });
  // Over a column, Ctrl+wheel changes the workspace config.
  const gapBefore = (await call('workspace.config', {})).columnGap;
  const column = await js(`(()=>{ const r=document.querySelector('#canvas > .column[data-column="3"]').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 40) } })()`);
  send({ type: 'keyDown', keyCode: 'Control', modifiers: ['control'] });
  send({ type: 'mouseMove', x: column.x, y: column.y, modifiers: ['control'] });
  for (let i = 0; i < 2; i++) send({ type: 'mouseWheel', x: column.x, y: column.y, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: ['control'] });
  send({ type: 'keyUp', keyCode: 'Control' });
  await wait(() => call('workspace.config', {}).then((value) => value.columnGap !== gapBefore));
  assert.equal(contents.getZoomFactor(), 1);
  console.log('PASS Ctrl shows the layout outlines, Ctrl+wheel adjusts a panel and the columns without zooming, shortcuts and blur clear the outlines');
  await call('workspace.configure', { columnGap: gapBefore, columns: config.columns });

  // ---------- the bottom edge: drag for a height, double-click to fit the content again ----------
  await wait(() => js(`!!document.querySelector(${selector})?.querySelector(':scope > .height-handle')`));
  const heightOf = () => call('canvas.read', {}).then((doc) => doc.panels.find((p) => p.id === panelId)?.placement.height);
  const bodyHeight = () => js(`Math.round(document.querySelector(${selector}).querySelector(':scope > .panel-body').getBoundingClientRect().height)`);
  const edge = () => js(`(()=>{ const r=document.querySelector(${selector}).querySelector(':scope > .height-handle').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`);
  // Ctrl held again: the handles take the pointer only then.
  send({ type: 'keyDown', keyCode: 'Control', modifiers: ['control'] });
  await wait(() => js(`document.body.classList.contains('layout-outlines')`));
  const from = await edge();
  const before = await bodyHeight();
  send({ type: 'mouseMove', x: from.x, y: from.y, modifiers: ['control'] });
  send({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1, modifiers: ['control'] });
  for (const step of [20, 45, 70]) { send({ type: 'mouseMove', x: from.x, y: from.y + step, button: 'left', modifiers: ['control'] }); await pause(40); }
  // While dragging, the body already has the height and the handle says it.
  await wait(async () => (await bodyHeight()) === before + 70);
  assert.equal(await js(`document.querySelector(${selector}).querySelector(':scope > .height-handle').dataset.height`), before + 70 + ' px');
  if (process.env.ADAM_SHOTS) require('node:fs').writeFileSync(require('node:path').join(process.env.ADAM_SHOTS, 'panel-height-drag.png'), (await contents.capturePage()).toPNG());
  send({ type: 'mouseUp', x: from.x, y: from.y + 70, button: 'left', clickCount: 1, modifiers: ['control'] });
  await wait(async () => (await heightOf()) === before + 70);
  await wait(async () => (await bodyHeight()) === before + 70);
  // Ctrl+Z takes the height back, as any change of the user's.
  send({ type: 'keyDown', keyCode: 'z', modifiers: ['control'] }); send({ type: 'keyUp', keyCode: 'z', modifiers: ['control'] });
  await wait(async () => (await heightOf()) !== before + 70);
  send({ type: 'keyDown', keyCode: 'Z', modifiers: ['control', 'shift'] }); send({ type: 'keyUp', keyCode: 'Z', modifiers: ['control', 'shift'] });
  await wait(async () => (await heightOf()) === before + 70);
  // A double click on the edge lets the panel take its content's height again.
  // (The shortcut above put the outlines away.)
  send({ type: 'keyUp', keyCode: 'Control' });
  send({ type: 'keyDown', keyCode: 'Control', modifiers: ['control'] });
  await wait(() => js(`document.body.classList.contains('layout-outlines')`));
  const again = await edge();
  for (const clickCount of [1, 2]) { send({ type: 'mouseDown', x: again.x, y: again.y, button: 'left', clickCount, modifiers: ['control'] }); send({ type: 'mouseUp', x: again.x, y: again.y, button: 'left', clickCount, modifiers: ['control'] }); }
  await wait(async () => (await heightOf()) === undefined);
  assert.equal(await js(`document.querySelector(${selector}).dataset.sized`), undefined, 'the panel is as tall as its content');
  send({ type: 'keyUp', keyCode: 'Control' });
  console.log('PASS a panel\'s bottom edge is dragged for its height (with Ctrl held: shown while dragging, kept, undone and redone), and a Ctrl double click fits the content again');
  await call('panel.close', { panelId });
}

module.exports = { verifyLayout };
