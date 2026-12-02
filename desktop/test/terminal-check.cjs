// Real-app check of what the page menu's Terminal and Processes give the user, driven by the
// window's own mouse and keyboard (sendInputEvent): a terminal opened from the menu takes what
// is typed into it, and the Processes panel lists that terminal.
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

async function verifyTerminal({ window, call, wait }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  const fromMenu = async (label, kind) => {
    const before = new Set((await call('canvas.read', {})).panels.map((item) => item.id));
    await js(`(()=>{const box=document.getElementById('canvas').getBoundingClientRect(); document.getElementById('canvas').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:box.right-40,clientY:box.bottom-40}))})()`);
    await wait(() => js(`(()=>{const item=[...document.querySelectorAll('#context button')].find(node=>node.firstChild?.textContent===${JSON.stringify(label)}); if(!item) return false; item.click(); return true})()`));
    return wait(async () => (await call('canvas.read', {})).panels.find((item) => item.kind === kind && !before.has(item.id)), 10000);
  };
  const terminal = await fromMenu('Terminal', 'terminal');
  const surface = `document.querySelector('[data-panel-id="${terminal.id}"] .terminal-surface')`;
  await wait(() => js(`!!${surface}?.querySelector('.xterm-screen')`), 8000)
    .catch(async () => assert.fail('the terminal panel has no terminal: ' + JSON.stringify({ panel: terminal, html: (await js(`document.querySelector('[data-panel-id="${terminal.id}"]')?.outerHTML`))?.slice(0, 1500), all: await js(`[...document.querySelectorAll('[data-panel-id]')].map(n=>n.dataset.panelId)`), message: await js('document.getElementById("message").textContent') })));
  await delay(600);
  const box = await js(`(()=>{const r=${surface}.getBoundingClientRect(); return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  send({ type: 'mouseDown', button: 'left', clickCount: 1, ...box });
  send({ type: 'mouseUp', button: 'left', clickCount: 1, ...box });
  await delay(200);
  const focus = await js(`(()=>{const a=document.activeElement; return {tag:a?.tagName, cls:a?.className, inside: ${surface}.contains(a)}})()`);
  for (const keyCode of 'echo $((6*7))') send({ type: 'char', keyCode });
  send({ type: 'keyDown', keyCode: 'Enter' });
  send({ type: 'char', keyCode: '\r' });
  send({ type: 'keyUp', keyCode: 'Enter' });
  await wait(() => call('terminal.read', { sessionId: terminal.config.sessionId }).then((r) => /\b42\b/.test(r.text)), 8000)
    .catch(async () => assert.fail('typing reached no terminal: ' + JSON.stringify({ focus, read: (await call('terminal.read', { sessionId: terminal.config.sessionId })).text?.slice(-300), message: await js('document.getElementById("message").textContent') })));
  console.log('PASS a terminal opened from the page menu takes what is typed into it');

  // The shell ends (the user types exit): the panel says so and starts a new one on request.
  const type = (text) => { for (const keyCode of text) send({ type: 'char', keyCode }); send({ type: 'keyDown', keyCode: 'Enter' }); send({ type: 'char', keyCode: '\r' }); send({ type: 'keyUp', keyCode: 'Enter' }); };
  const panelOf = `document.querySelector('[data-panel-id="${terminal.id}"]')`;
  const again = `[...${panelOf}.querySelectorAll('button')].find(node => node.textContent === 'Start again')`;
  type('exit');
  await wait(() => js(`!!${again} && !${again}.hidden && /Session ended/.test(${panelOf}.innerText)`), 8000);
  await js(`${again}.click()`);
  await wait(() => js(`${again}.hidden && document.activeElement?.classList.contains('xterm-helper-textarea')`), 8000);
  type('echo $((8*8))');
  await wait(() => call('terminal.read', { sessionId: terminal.config.sessionId }).then((r) => /\b64\b/.test(r.text)), 8000);
  console.log('PASS a terminal whose shell ended starts again in its panel and takes typing');

  // The window loads again (as after a restart or a book switch): the Processes panel lists what
  // was already running, not only what changes from then on.
  const list = await fromMenu('Processes', 'source');
  await new Promise((resolve) => { contents.once('did-finish-load', resolve); contents.reload(); });
  await wait(() => js(`!!document.querySelector('[data-panel-id="${list.id}"]')`).catch(() => false), 15000);
  const panel = `document.querySelector('[data-panel-id="${list.id}"]')`;
  await wait(() => js(`/User shell/.test(${panel}?.innerText ?? '')`).catch(() => false), 8000)
    .catch(async () => assert.fail('the Processes panel does not list the running terminal after the window loaded again: ' + JSON.stringify(await js(`${panel}?.innerText`))));
  console.log('PASS the Processes panel lists what was already running when the window loaded: ' + JSON.stringify((await js(`${panel}.innerText`)).slice(0, 200)));
  await call('terminal.stop', { sessionId: terminal.config.sessionId });
}

module.exports = { verifyTerminal };
