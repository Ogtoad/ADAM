// What a part of the real-app check does to the page, as short calls: the keys and the pointer of
// the app's window, the nodes of the page showing and where they are drawn, the page menu. A part
// takes what it needs:
//
//   const { select, drag, rectOf, nodesOnPage } = require('./page.cjs').page({ window, call });
//
// Places are in page units (nodes.mjs): the origin is the middle of the page, which runs from
// -0.5 to 0.5 on both axes. Points are of the screen, as sendInputEvent takes them.
const { MOD, MOD_KEY } = require('./mod.cjs');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Until the check answers with something; it says what it waited for when it gives up.
async function wait(check, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw Error('Timed out waiting for ' + check.toString().slice(0, 200));
    await pause(60);
  }
}
const near = (a, b, tolerance = 0.006) => Math.abs(a - b) <= tolerance;

function page({ window, call }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  const selector = (id) => '#canvas .node[data-node-id="' + id + '"]';
  const focus = async () => {
    if (await js('document.hasFocus()')) return;
    window.focus();
    contents.focus();
    await wait(() => js('document.hasFocus()'));
  };

  // The keyboard.
  const key = (keyCode, modifiers = []) => { send({ type: 'keyDown', keyCode, modifiers }); send({ type: 'keyUp', keyCode, modifiers }); };
  const type = (text) => { for (const keyCode of text) send({ type: 'char', keyCode }); };
  const undo = () => key('z', [MOD]);
  const redo = () => key('z', [MOD, 'shift']);
  // The layout key (Ctrl, Cmd on macOS) held and let go.
  const hold = async (also = []) => { send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD, ...also] }); await pause(120); };
  const release = () => send({ type: 'keyUp', keyCode: MOD_KEY });

  // The pointer.
  const click = (point, { button = 'left', count = 1, modifiers = [] } = {}) => {
    send({ type: 'mouseMove', x: point.x, y: point.y, modifiers });
    for (let n = 1; n <= count; n++) {
      send({ type: 'mouseDown', x: point.x, y: point.y, button, clickCount: n, modifiers });
      send({ type: 'mouseUp', x: point.x, y: point.y, button, clickCount: n, modifiers });
    }
  };
  // A drag with the layout key held, from one point to another. during: run while still held,
  // before the drop; cancel: Esc before letting go.
  const drag = async (from, to, { steps = 10, during, cancel = false } = {}) => {
    await hold();
    send({ type: 'mouseMove', x: from.x, y: from.y, modifiers: [MOD] });
    send({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    for (let i = 1; i <= steps; i++) { send({ type: 'mouseMove', x: Math.round(from.x + (to.x - from.x) * i / steps), y: Math.round(from.y + (to.y - from.y) * i / steps), button: 'left', modifiers: [MOD, 'leftButtonDown'] }); await pause(25); }
    if (during) await during();
    if (cancel) { key('Escape', [MOD]); await pause(150); }
    send({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1, modifiers: [MOD] });
    release();
  };

  // The page on the screen, and a place on it as a point of the screen.
  const view = () => js(`(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })()`);
  const at = async (x, y) => { const v = await view(); return { x: Math.round(v.left + (x + 0.5) * v.width), y: Math.round(v.top + (y + 0.5) * v.height) }; };
  // Where a node is drawn, in page units (null when it is not on the page showing).
  const rectOf = (id) => js(`(() => { const c = document.getElementById('canvas').getBoundingClientRect(); const n = document.querySelector(${JSON.stringify(selector(id))}); if (!n) return null; const r = n.getBoundingClientRect();
    return { x: (r.left - c.left) / c.width - .5, y: (r.top - c.top) / c.height - .5, width: r.width / c.width, height: r.height / c.height }; })()`);
  // A point of the screen where the node itself is what a click meets.
  const pointOn = (id, fx = .5) => js(`(() => { const n = document.querySelector(${JSON.stringify(selector(id))}); if (!n) return null; const r = n.getBoundingClientRect(); for (const x of [${fx}, .3, .7, .15, .85]) for (const y of [.5, .3, .7, .15, .85]) { const px = Math.round(r.left + r.width * x), py = Math.round(r.top + r.height * y); if (n.contains(document.elementFromPoint(px, py))) return { x: px, y: py }; } return null; })()`);

  // The book's side: the chapter showing as the host has it, one node of it, the nodes of the
  // page showing in the order they are drawn, and the layout measured.
  const doc = () => call('canvas.read', {});
  const nodeOf = async (id) => (await doc()).nodes.find((node) => node.id === id);
  const nodesOnPage = () => js(`[...document.querySelectorAll('#canvas .node')].map(n => n.dataset.nodeId)`);
  const settled = () => wait(async () => (await call('canvas.geometry', {})).measured === true);

  // The selection: what is selected, and nodes selected as by hand (a click on the first, Shift
  // and a click on each after it).
  const selected = () => js(`[...document.querySelectorAll('#canvas .node[data-selected="true"]')].map(n => n.dataset.nodeId)`);
  const select = async (...ids) => {
    await focus();
    for (const [index, id] of ids.flat().entries()) {
      click(await wait(() => pointOn(id)), { modifiers: index ? ['shift'] : [] });
      await pause(150);
    }
    return selected();
  };
  const editing = () => js(`document.getElementById('canvas').dataset.editing === 'true'`);
  const stopWriting = async () => { if (await editing()) { key('Escape'); await wait(async () => !(await editing())); } };

  // The page menu: opened with a right click, and entries of it (and of its submenus) chosen by
  // their words.
  const entry = (label) => `[...document.querySelectorAll('#context button')].find(n => n.textContent.trim() === ${JSON.stringify(label)})`;
  const menuOpen = () => js(`!document.getElementById('context').hidden`);
  const openMenu = async (point) => { click(point, { button: 'right' }); await wait(menuOpen); };
  const choose = async (...labels) => {
    for (const label of labels) {
      await wait(() => js(`!!${entry(label)}`)).catch(async (error) => { throw Error(error.message + ' — the menu has ' + JSON.stringify(await js(`[...document.querySelectorAll('#context button')].map(n => n.textContent.trim())`))); });
      await js(`${entry(label)}.click()`);
    }
  };

  return { contents, js, send, selector, entry, focus, key, type, undo, redo, hold, release, click, drag, view, at, rectOf, pointOn, doc, nodeOf, nodesOnPage, settled, selected, select, editing, stopWriting, menuOpen, openMenu, choose };
}

module.exports = { page, wait, pause, near };
