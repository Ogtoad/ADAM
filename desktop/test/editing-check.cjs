// Real-app check of editing across blocks, driven by the window's own keyboard (sendInputEvent)
// and the clipboard: Ctrl+B over a selection that spans two blocks marks it and deletes nothing;
// several lines pasted into a paragraph become blocks of their own, in one undo step; a word
// delete at the start of a block joins it to the one before, once. It works in a chapter of its
// own, deleted again at the end.
const assert = require('node:assert/strict');
const { MOD, WORD } = require('./mod.cjs');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function wait(check, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw Error('Timed out waiting for ' + check.toString().slice(0, 200));
    await pause(80);
  }
}

async function verifyEditing({ window, call, clipboard }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  const text = (block) => block.runs.map((run) => run.text).join('');
  const page = async () => { const d = await call('canvas.read', {}); return d.pages.find((item) => item.id === d.pageId); };
  const blocks = async () => (await page()).blocks.filter((block) => text(block));
  const lines = async () => (await blocks()).map(text);
  const type = (value) => { for (const keyCode of value) send({ type: 'char', keyCode }); };
  const key = (keyCode, modifiers = []) => { send({ type: 'keyDown', keyCode, modifiers }); send({ type: 'keyUp', keyCode, modifiers }); };
  const blockWith = (start) => `[...document.querySelectorAll('#canvas .block')].find(node => node.textContent.startsWith(${JSON.stringify(start)}))`;
  // A selection or caret set in the page's own text: from offset a of the block starting with
  // one text to offset b of the block starting with another.
  const select = (from, a, to, b) => js(`(()=>{
    const spot=(block,offset)=>{ const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT); let node, left=offset
      while((node=walker.nextNode())){ if(left<=node.nodeValue.length) return [node,left]; left-=node.nodeValue.length }
      return [block, block.childNodes.length] }
    const range=document.createRange(); range.setStart(...spot(${blockWith(from)},${a})); range.setEnd(...spot(${blockWith(to)},${b}))
    getSelection().removeAllRanges(); getSelection().addRange(range); return true })()`);

  contents.focus();
  const chapter = await call('chapter.create', { title: 'Editing check' });
  await wait(() => js(`document.getElementById('chapter').textContent === 'Editing check' && !!document.querySelector('#canvas .block')`).catch(() => false));
  await call('canvas.write', { markdown: 'Alpha first paragraph\n\nBeta second paragraph\n\nGamma third paragraph' });
  await wait(async () => (await lines()).length === 3);
  await wait(() => js(`!!(${blockWith('Gamma')})`));
  // Editing starts with a click in a block.
  const point = await js(`(()=>{ const r=(${blockWith('Alpha')}).getBoundingClientRect(); return { x: Math.round(r.x+20), y: Math.round(r.y+r.height/2) } })()`);
  send({ type: 'mouseMove', x: point.x, y: point.y });
  for (const kind of ['mouseDown', 'mouseUp']) send({ type: kind, x: point.x, y: point.y, button: 'left', clickCount: 1 });
  for (const kind of ['mouseDown', 'mouseUp']) send({ type: kind, x: point.x, y: point.y, button: 'left', clickCount: 2 });
  await wait(() => js(`document.querySelector('#canvas').dataset.editing === 'true'`));

  // ---------- a mark over a selection that spans blocks ----------
  await select('Alpha', 6, 'Beta', 4);
  key('b', [MOD]);
  await wait(async () => (await blocks()).filter((block) => block.runs.some((run) => run.marks?.includes('bold'))).length === 2);
  assert.deepEqual(await lines(), ['Alpha first paragraph', 'Beta second paragraph', 'Gamma third paragraph'], 'nothing was deleted');
  const bold = (await blocks()).map((block) => block.runs.filter((run) => run.marks?.includes('bold')).map((run) => run.text).join(''));
  assert.deepEqual(bold, ['first paragraph', 'Beta', ''], 'exactly the selection is bold');
  console.log('PASS editing: Ctrl+B over a selection spanning two blocks marks it and deletes nothing');

  // ---------- several lines pasted into a paragraph ----------
  await select('Gamma', 6, 'Gamma', 6);
  clipboard.writeText('one\ntwo\nthree ');
  contents.paste();
  await wait(async () => (await lines()).length === 5).catch(async (error) => { throw Error(error.message + ' — lines: ' + JSON.stringify(await lines())); });
  assert.deepEqual((await lines()).slice(2), ['Gamma one', 'two', 'three third paragraph'], 'the first line joins the head, the last the tail');
  // The page drawn again holds the same blocks (nothing the browser split off is left behind).
  await call('canvas.write', { markdown: 'Written by an agent after the paste' });
  await wait(async () => (await lines()).length === 6);
  assert.deepEqual((await lines()).slice(2, 5), ['Gamma one', 'two', 'three third paragraph']);
  assert.equal(await js(`document.querySelectorAll('#canvas .block').length === new Set([...document.querySelectorAll('#canvas .block')].map(n => n.dataset.blockId)).size`), true, 'no block is on the page twice');
  console.log('PASS editing: lines pasted into a paragraph become blocks of their own and survive a redraw');

  // ---------- a word delete at the start of a block joins it to the one before, once ----------
  await select('two', 0, 'two', 0);
  key('Backspace', [WORD]);
  await wait(async () => (await lines()).includes('Gamma onetwo'));
  await pause(300);
  assert.deepEqual((await lines()).slice(2, 4), ['Gamma onetwo', 'three third paragraph'], 'joined once, and the joined block is gone');
  console.log('PASS editing: Ctrl+Backspace at the start of a block joins it to the one before');

  // A highlight begun outside every block (a drag from the bare column beside the text) is
  // still reported, as what it covers of each block it reaches.
  const [firstLine, secondLine] = await lines();
  await js(`(()=>{ const blocks=[...document.querySelectorAll('#canvas .block')].filter(node => node.textContent); const range=document.createRange()
    range.setStart(blocks[0].closest('.column'), 0); range.setEnd(document.createTreeWalker(blocks[1], NodeFilter.SHOW_TEXT).nextNode(), 1)
    getSelection().removeAllRanges(); getSelection().addRange(range); return true })()`);
  const reported = await wait(async () => { const now = await call('canvas.selection', {}); return now && !now.collapsed && now; });
  assert.deepEqual(reported.blocks.map((block) => [block.start, block.end]), [[0, firstLine.length], [0, 1]], 'the first block whole, the second to where the highlight ends');
  assert.equal(reported.blocks[0].text, firstLine);
  assert.ok(secondLine.startsWith(reported.blocks[1].text));
  console.log('PASS editing: a highlight that starts outside a block is reported with the blocks it covers');

  // ---------- a page that holds more than fits ----------
  // Text written past the end of a page is continued on a new page; a page that runs over
  // because a widget took room on it is left as it is, and its last column scrolls.
  const count = async () => (await call('canvas.read', {})).pages.length;
  const full = (await call('page.new', {})).pageId;
  await wait(async () => (await js(`document.getElementById('canvas').dataset.pageId`)) === full);
  const pagesBefore = await count();
  let written = 0;
  while ((await count()) === pagesBefore) {
    assert.ok(written < 150, 'the page never ran over');
    await call('canvas.write', { markdown: 'Fill ' + (++written) + '. ' + 'The page fills its columns with this line. '.repeat(14), pageId: full });
    await pause(450);
  }
  await pause(1500);
  const pagesFull = await count();
  const showFull = async () => {
    await call('page.show', { number: (await call('canvas.read', {})).pages.findIndex((item) => item.id === full) + 1 });
    await wait(async () => (await js(`document.getElementById('canvas').dataset.pageId`)) === full);
    await pause(1000);
  };
  await showFull();
  assert.equal(await js(`[...document.querySelectorAll('#canvas > .column')].some(column => column.dataset.overflow === 'true')`), false, 'what was left on it fits');
  console.log('PASS editing: text an agent writes past the end of a page continues on a new page (' + written + ' paragraphs, ' + (pagesFull - pagesBefore) + ' more)');
  const rows = Array.from({ length: 10 }, (_, n) => ['Row ' + (n + 1), String(n)]);
  await call('widget.create', { title: 'Room taker', panelId: 'panel.widget.room', column: 1, top: 0, spec: { elements: [{ kind: 'table', key: 'rows', columns: ['Item', 'Value'], rows }] } });
  await wait(() => js(`!!document.querySelector('.panel[data-panel-id="panel.widget.room"]')`));
  await call('canvas.pin', { baseRevision: (await call('canvas.read', {})).revision, panelId: 'panel.widget.room' });
  // What the page looks like, for a wait that times out: each column's overflow, and the pages.
  const state = async () => JSON.stringify({ columns: await js(`[...document.querySelectorAll('#canvas > .column')].map(column => [column.dataset.overflow, getComputedStyle(column).overflowY, column.scrollHeight, column.clientHeight, column.querySelectorAll(':scope > .block').length])`), pages: await count(), was: pagesFull, shown: await js(`document.getElementById('canvas').dataset.pageId`) === full });
  const until = (check) => wait(check).catch(async (error) => { throw Error(error.message + ' — ' + await state()); });
  // Whichever column the text runs over in scrolls.
  const over = `[...document.querySelectorAll('#canvas > .column')].filter(column => column.dataset.overflow === 'true')`;
  await until(() => js(`${over}.length > 0 && ${over}.every(column => getComputedStyle(column).overflowY === 'auto')`));
  await pause(1500);
  // Every page of the chapter is opened with the widget pinned: none of them is cut.
  const total = (await call('canvas.read', {})).pages.length;
  for (let number = 1; number <= total; number++) { await call('page.show', { number }); await pause(700); }
  await showFull();
  assert.equal(await count(), pagesFull, 'no page was made');
  assert.ok(await js(`${over}.length > 0`), 'the page still holds all of its text: ' + await state());
  await call('panel.close', { panelId: 'panel.widget.room' });
  await until(() => js(`!document.querySelector('.panel[data-panel-id="panel.widget.room"]') && ${over}.length === 0`));
  assert.equal(await count(), pagesFull);
  console.log('PASS editing: a pinned widget that takes room on full pages cuts none of them; the column that runs over scrolls, and the text fits again when the widget is gone');
  // Typing past the end still continues on a new page.
  const lastLine = (await lines()).at(-1);
  await select(lastLine.slice(0, 12), lastLine.length, lastLine.slice(0, 12), lastLine.length);
  type(' Typed on at the end of a full page, more than its last column has room for.'.repeat(4));
  await wait(async () => (await count()) === pagesFull + 1);
  console.log('PASS editing: typing past the end of a page continues on a new page');

  // Writing ends and nothing is left selected or on the clipboard for the checks that follow.
  key('Escape');
  await wait(() => js(`document.querySelector('#canvas').dataset.editing !== 'true'`));
  await js(`getSelection().removeAllRanges(); true`);
  clipboard.writeText('');
  await call('chapter.delete', { chapterId: chapter.chapterId });
  await wait(() => js(`document.getElementById('chapter').textContent !== 'Editing check'`));
}

module.exports = { verifyEditing };
