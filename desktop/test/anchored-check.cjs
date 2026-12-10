// Real-app check for a box in the text: a panel Ctrl-dragged onto a page is anchored to the last
// paragraph that starts at or above the drop and comes right after it, stays with that paragraph
// when text is written above it, takes its turn among the boxes of one paragraph by where it was
// dropped, goes after the text when dropped in a column it has not reached, spans the page when it is two columns wide,
// and goes to the paragraph before when its own is taken away.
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

async function verifyAnchored({ window, call }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  let size = '';
  await wait(async () => { const now = await js('innerWidth + "x" + innerHeight'); const same = now === size; size = now; if (!same) await pause(400); return same; });
  const config = await call('workspace.config', {});
  if (config.columns < 2) await call('workspace.configure', { columns: 2 });
  // A chapter of its own, so nothing else in the book is laid out with it.
  const before = (await call('canvas.read', {})).chapterId;
  const own = (await call('chapter.create', { title: 'Anchored check' })).chapterId;
  const line = 'The page sets this sentence in its column, and then one more like it. ';
  await call('canvas.write', { markdown: ['# Boxes', 'One. ' + line.repeat(2), 'Two. ' + line.repeat(2), 'Three. ' + line.repeat(2), 'Four. ' + line.repeat(2)].join('\n\n') });
  await wait(async () => (await js(`document.getElementById('chapter').textContent`)) === 'Anchored check' && (await js(`document.querySelectorAll('#canvas .block').length`)) > 2);
  const doc = () => call('canvas.read', {});
  const ids = (await doc()).blocks.filter((block) => block.runs.some((run) => run.text)).map((block) => block.id);
  assert.equal(ids.length, 5);
  const [title, one, two, three, four] = ids;
  const widget = (name) => call('widget.create', { title: name, panelId: 'panel.widget.' + name.toLowerCase().replace(/\W+/g, ''), column: 2, top: 0.5,
    spec: { elements: [{ kind: 'html', html: '<p class="h-text">' + name + '</p>' }] } }).then((made) => made.panelId);
  const first = await widget('Box one');
  const second = await widget('Box two');
  const placed = async (id) => (await doc()).panels.find((panel) => panel.id === id)?.placement;
  // What is in each column of the view, top to bottom, and what is laid over them.
  const order = () => js(`[...document.querySelectorAll('#canvas > .column')].map(c => [...c.children].map(n => n.dataset.blockId ?? n.dataset.panelId ?? (n.dataset.spaceFor ? 'slot:' + n.dataset.spaceFor : '')).filter(Boolean))`);
  const settled = async () => { let last = ''; await wait(async () => { const now = JSON.stringify(await order()); const same = now === last; last = now; if (!same) await pause(300); return same; }); return JSON.parse(last); };
  const rect = (selector) => js(`(()=>{ const n=document.querySelector(${JSON.stringify(selector)}); if(!n) return null; const r=n.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), top: r.top, bottom: r.bottom, left: r.left, right: r.right } })()`);
  const block = (id) => rect('#canvas .block[data-block-id="' + id + '"]');
  const head = (id) => rect('.panel[data-panel-id="' + id + '"] .panel-title');
  const panel = (id) => rect('.panel[data-panel-id="' + id + '"]');
  let shownLine = null;
  async function ctrlDrag(from, to) {
    for (let attempt = 0; ; attempt++) {
      send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
      send({ type: 'mouseMove', x: from.x, y: from.y, modifiers: [MOD] });
      send({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1, modifiers: [MOD] });
      await pause(60);
      for (let i = 1; i <= 10; i++) {
        send({ type: 'mouseMove', x: Math.round(from.x + (to.x - from.x) * i / 10), y: Math.round(from.y + (to.y - from.y) * i / 10), button: 'left', modifiers: [MOD, 'leftButtonDown'] });
        await pause(25);
      }
      const dragging = await js(`document.body.classList.contains('dragging')`);
      // Where the page shows the panel while it is held over the place (laid out as it would
      // be): its column, and the block it stands after there.
      shownLine = await js(`(()=>{ const n=document.querySelector('#canvas[data-preview="true"] .panel[data-previewed="true"]'); const c=n?.closest('.column'); if(!c) return null; let b=n.previousElementSibling; while (b && !b.dataset.blockId) b=b.previousElementSibling; return { column: Number(c.dataset.column), after: b?.dataset.blockId ?? null } })()`);
      send({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1, modifiers: [MOD] });
      send({ type: 'keyUp', keyCode: MOD_KEY });
      await pause(80);
      if (dragging) return;
      assert(attempt < 5, 'the panel could not be dragged');
      await pause(300);
    }
  }
  const after = (list, id) => list[list.indexOf(id) + 1];
  const columnOf = (now, id) => now.findIndex((list) => list.includes(id));
  let now = await settled();
  const base = columnOf(now, title);   // the view's column the page's first is
  assert(base >= 0 && ids.every((id) => columnOf(now, id) === base), 'the text is in the page\'s first column: ' + JSON.stringify(now));

  // Dropped on a paragraph, it comes right after that paragraph.
  let at = await block(two);
  await ctrlDrag(await head(first), { x: at.x, y: at.y });
  // While it is held there the page shows it where it will come: right under that paragraph.
  assert(shownLine && shownLine.after === two, 'before it is let go the page shows it under the paragraph it will come after: ' + JSON.stringify({ shownLine, at }));
  await wait(async () => { const p = await placed(first); return p?.blockId === two && p.flow === 'after'; });
  await wait(async () => after((await order())[base], two) === first);
  now = await settled();
  assert.equal(after(now[base], first), three, 'the text goes on under it: ' + JSON.stringify(now));
  console.log('PASS a panel dropped on a paragraph is anchored to it and comes right after it in the text; while it is held the page shows it there');

  // Text written above moves the paragraph, and the box with it.
  const top = (await panel(first)).top;
  await call('canvas.write', { after: title, markdown: 'Written above. ' + line.repeat(3) });
  await wait(async () => (await panel(first))?.top > top + 20);
  now = await settled();
  assert.equal(after(now[base], two), first, 'it is still after its paragraph: ' + JSON.stringify(now));
  console.log('PASS the box moves with its paragraph when text is written above it');

  // A second box of the same paragraph: dropped under the first it comes after it, dropped
  // above it (on the paragraph's last line) before it.
  at = await panel(first);
  await ctrlDrag(await head(second), { x: at.x, y: Math.round(at.bottom - 6) });
  await wait(async () => { const p = await placed(second); return p?.blockId === two && p.rank > ((await placed(first)).rank ?? 0); });
  await wait(async () => { const list = (await order())[base]; return after(list, two) === first && after(list, first) === second && after(list, second) === three; });
  await settled();
  at = await block(two);
  await ctrlDrag(await head(second), { x: at.x, y: Math.round(at.bottom - 4) });
  await wait(async () => (await placed(second))?.rank < ((await placed(first)).rank ?? 0));
  await wait(async () => { const list = (await order())[base]; return after(list, two) === second && after(list, second) === first && after(list, first) === three; });
  console.log('PASS two boxes of one paragraph stand in the order they were dropped in: the upper first');

  // The drop is the user's: undone, the box is where it was.
  await js(`document.getElementById('canvas').focus()`);
  send({ type: 'keyDown', keyCode: 'z', modifiers: [MOD] }); send({ type: 'keyUp', keyCode: 'z', modifiers: [MOD] });
  await wait(async () => (await placed(second))?.rank > ((await placed(first)).rank ?? 0));
  await wait(async () => after((await order())[base], first) === second);
  console.log('PASS a drop is undone');

  // Dropped in the column the text has not reached, it goes after all the text: anchored to the
  // last paragraph, at the first place after it where it fits. No column is kept.
  await settled();
  const empty = await rect('#canvas > .column[data-column="' + (base + 2) + '"]');
  await ctrlDrag(await head(second), { x: empty.x, y: Math.round(empty.top + 200) });
  const last = (await doc()).blocks.at(-1).id;
  await wait(async () => { const p = await placed(second); return p?.blockId === last && p.flow === 'after' && !('starts' in p) && !('column' in p); }).catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify({ last, four, placed: await placed(second) })); });
  await wait(async () => after((await order()).flat(), last) === second);
  console.log('PASS a box dropped in an empty column goes after all the text, anchored to the last paragraph');
  if (process.env.ADAM_SHOTS) require('node:fs').writeFileSync(require('node:path').join(process.env.ADAM_SHOTS, 'anchored.png'), (await contents.capturePage()).toPNG());

  // Two columns wide, it spans the page as a block does: the text before it above, the rest beneath.
  await call('panel.arrange', { panelId: first, columnSpan: 2 });
  await wait(async () => (await order())[base].includes('slot:' + first));
  now = await settled();
  assert.equal((await placed(first)).flow, 'after', 'it is still a box in the text');
  const wide = await wait(async () => { const at = await panel(first); const left = await rect('#canvas > .column[data-column="' + (base + 1) + '"]'); return at && at.left <= left.left + 30 ? at : null; });
  const cols = [await rect('#canvas > .column[data-column="' + (base + 1) + '"]'), await rect('#canvas > .column[data-column="' + (base + 2) + '"]')];
  assert(wide.left <= cols[0].left + 30 && wide.right >= cols[1].right - 30, 'it is as wide as the page: ' + JSON.stringify({ wide, cols }));
  // (Waited for: the page is laid out once from the heights it guessed and again from the ones
  // it measured, and the order of the nodes is the same in both.)
  const around = async () => ({ wide: await panel(first), two: await block(two), three: await block(three) });
  await wait(async () => { const at = await around(); return at.two.bottom <= at.wide.top + 1 && at.three.top >= at.wide.bottom - 1; })
    .catch(async () => { throw Error('the text before it is above it and the rest beneath: ' + JSON.stringify({ ...(await around()), now })); });
  await call('panel.arrange', { panelId: first, columnSpan: 1 });
  await wait(async () => after((await order())[base], two) === first);
  console.log('PASS a box two columns wide spans the page where its paragraph ends');

  // Its paragraph taken away, it is anchored to the one before. Erased, not replaced: a block
  // written in the place of another keeps that block's id (canvas.write replace), and a box
  // anchored to it stays where it is.
  await call('canvas.erase', { blockIds: [two] });
  await wait(async () => { const p = await placed(first); return p && p.blockId !== two; });
  const anchor = (await placed(first)).blockId;
  const blocks = (await doc()).blocks.map((item) => item.id);
  assert(blocks.includes(anchor), 'its anchor is a block of the page');
  await wait(async () => after((await order())[base], anchor) === first);
  console.log('PASS when its paragraph is taken away the box goes to the paragraph before');

  // A widget made with no place named is a box in the text too: after the page's text.
  const made = (await call('widget.create', { title: 'Box three', panelId: 'panel.widget.boxthree', spec: { elements: [{ kind: 'html', html: '<p class="h-text">Box three</p>' }] } })).panelId;
  const lastText = (await doc()).blocks.findLast((item) => item.runs.some((run) => run.text)).id;
  await wait(async () => { const p = await placed(made); return p?.flow === 'after' && p.blockId === lastText; });
  await wait(async () => { const all = (await order()).flat(); const from = all.indexOf(lastText); return from >= 0 && all[from + 1] === made; })
    .catch(async (error) => { throw Error(error.message + ' ' + JSON.stringify({ lastText, placed: await placed(made), order: await order() })); });
  console.log('PASS a widget made with no place named comes after the page\'s text, as a box in it');

  for (const id of [first, second, made]) await call('panel.close', { panelId: id });
  await call('chapter.open', { chapterId: before });
  await call('chapter.delete', { chapterId: own });
}

module.exports = { verifyAnchored };
