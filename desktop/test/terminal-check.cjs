// Exercise a deliberately placed terminal and the window Activity view across reload.
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

async function verifyTerminal({ window, call, wait }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  const { sessionId } = await call('terminal.open', {});
  const { book, chapters, bookId, locked, ...canvas } = await call('canvas.read', {});
  const terminal = { id: 'terminal.activity-check', kind: 'terminal', config: { sessionId, interactive: true },
    placement: { kind: 'page' } };
  // A panel on a page is a block of it: a widget node with the panel's id, in free room on the page showing.
  const { freeSpot } = await import('../canvas/blocks/nodes.mjs');
  const pageId = canvas.pageId ?? canvas.pages[0]?.id ?? 'p-terminal-check';
  canvas.pageId = pageId;
  if (!canvas.pages.some((page) => page.id === pageId)) canvas.pages.push({ id: pageId });
  const spot = freeSpot(canvas.nodes.filter((node) => node.page === pageId), { width: 0.5, height: 0.4 });
  assert(spot, 'room for the terminal on the page showing');
  canvas.nodes.push({ id: terminal.id, type: 'widget', page: pageId, ...spot, width: 0.5, height: 0.4 });
  canvas.panels.push(terminal);
  await call('canvas.save', { baseRevision: canvas.revision, canvas });
  const surface = `document.querySelector('[data-panel-id="${terminal.id}"] .terminal-surface')`;
  await wait(() => js(`!!${surface}?.querySelector('.xterm-screen')`), 8000)
    .catch(async () => assert.fail('the terminal panel has no terminal: ' + JSON.stringify({ panel: terminal, html: (await js(`document.querySelector('[data-panel-id="${terminal.id}"]')?.outerHTML`))?.slice(0, 1500), all: await js(`[...document.querySelectorAll('[data-panel-id]')].map(n=>n.dataset.panelId)`), message: await js('document.getElementById("message").textContent') })));
  await delay(600);
  const box = await js(`(()=>{const r=${surface}.getBoundingClientRect(); return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  send({ type: 'mouseDown', button: 'left', clickCount: 1, ...box });
  send({ type: 'mouseUp', button: 'left', clickCount: 1, ...box });
  await delay(200);
  const focus = await js(`(()=>{const a=document.activeElement; return {tag:a?.tagName, cls:a?.className, inside: ${surface}.contains(a)}})()`);
  const calculate = expression => process.platform === 'win32' ? 'set /a ' + expression : 'echo $((' + expression + '))';
  for (const keyCode of calculate('6*7')) send({ type: 'char', keyCode });
  send({ type: 'keyDown', keyCode: 'Enter' });
  send({ type: 'char', keyCode: '\r' });
  send({ type: 'keyUp', keyCode: 'Enter' });
  await wait(() => call('terminal.read', { sessionId: terminal.config.sessionId }).then((r) => /\b42\b/.test(r.text)), 8000)
    .catch(async () => assert.fail('typing reached no terminal: ' + JSON.stringify({ focus, read: (await call('terminal.read', { sessionId: terminal.config.sessionId })).text?.slice(-300), message: await js('document.getElementById("message").textContent') })));
  console.log('PASS a placed terminal takes what is typed into it');

  // The shell ends (the user types exit): the panel says so and starts a new one on request.
  const type = (text) => { for (const keyCode of text) send({ type: 'char', keyCode }); send({ type: 'keyDown', keyCode: 'Enter' }); send({ type: 'char', keyCode: '\r' }); send({ type: 'keyUp', keyCode: 'Enter' }); };
  const panelOf = `document.querySelector('[data-panel-id="${terminal.id}"]')`;
  const again = `[...${panelOf}.querySelectorAll('button')].find(node => node.textContent === 'Start again')`;
  type('exit');
  await wait(() => js(`!!${again} && !${again}.hidden && /Session ended/.test(${panelOf}.innerText)`), 8000);
  await js(`${again}.click()`);
  await wait(() => js(`${again}.hidden && document.activeElement?.classList.contains('xterm-helper-textarea')`), 8000);
  type(calculate('8*8'));
  await wait(() => call('terminal.read', { sessionId: terminal.config.sessionId }).then((r) => /\b64\b/.test(r.text)), 8000);
  console.log('PASS a terminal whose shell ended starts again in its panel and takes typing');

  await new Promise(resolve => { contents.once('did-finish-load', resolve); contents.reload(); });
  await wait(() => js(`!!document.querySelector('[data-panel-id="${terminal.id}"]')`), 15000);
  const before = await call('canvas.read', {});
  send({ type: 'keyDown', keyCode: 'P', modifiers: [process.platform === 'darwin' ? 'meta' : 'control', 'shift'] });
  send({ type: 'keyUp', keyCode: 'P', modifiers: [process.platform === 'darwin' ? 'meta' : 'control', 'shift'] });
  await wait(() => js("document.querySelector('dialog[open] h2')?.textContent === 'Activity' && /User shell/.test(document.querySelector('dialog[open]').innerText)"));
  const after = await call('canvas.read', {});
  assert.deepEqual(after.blocks, before.blocks);
  assert.deepEqual(after.panels, before.panels);
  assert.equal(after.revision, before.revision);
  await js("document.querySelector('dialog[open]').close()");
  const shown = await call('workspace.processes', {});
  assert.equal(shown.outcome, 'applied');
  assert.equal(await js("document.querySelector('dialog[open] h2')?.textContent"), 'Activity');
  assert.equal((await call('canvas.read', {})).revision, before.revision);
  await js("document.querySelector('dialog[open]').close()");
  console.log('PASS Activity opens by shortcut after reload, lists the running terminal and preserves canvas revision and placement');
  await call('terminal.stop', { sessionId: terminal.config.sessionId });
}

module.exports = { verifyTerminal };
