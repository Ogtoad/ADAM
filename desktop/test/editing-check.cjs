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
  // Laying a page out never changes the document. Text that does not fit the window goes on, on
  // the next sheet (a screenful of the page: one more number in the strip), whoever wrote it and
  // whatever took the room; the stored page stays one page.
  const count = async () => (await call('canvas.read', {})).pages.length;
  const full = (await call('page.new', {})).pageId;
  await wait(async () => (await js(`document.getElementById('canvas').dataset.pageId`)) === full);
  const pagesBefore = await count();
  // The numbers in the strip that are sheets of this page, and the one showing.
  const sheets = () => js(`[...document.querySelectorAll('#pages ol button[data-page-id=${JSON.stringify(full)}]')].length`);
  const sheetShown = () => js(`[...document.querySelectorAll('#pages ol button[data-page-id=${JSON.stringify(full)}]')].findIndex(node => node.getAttribute('aria-current') === 'page') + 1`);
  const state = async () => JSON.stringify({ columns: await js(`[...document.querySelectorAll('#canvas > .column')].map(column => [column.dataset.overflow, column.scrollHeight, column.clientHeight, column.querySelectorAll(':scope > .block').length])`), pages: await count(), sheets: await sheets(), shown: await sheetShown() });
  const until = (check) => wait(check).catch(async (error) => { throw Error(error.message + ' — ' + await state() + ' ' + await js(`JSON.stringify({ sheet: document.getElementById('canvas').dataset.sheet, editing: document.getElementById('canvas').dataset.editing, first: [...document.querySelectorAll('#canvas > .column > .block')].map(n => n.textContent.slice(0, 9) + '/' + n.textContent.length), caret: getSelection().anchorNode?.parentElement?.closest('.block')?.textContent.slice(0, 9) ?? null, strip: [...document.querySelectorAll('#pages ol button[data-page-id]')].map(n => n.textContent + (n.getAttribute('aria-current') ? '*' : '')) })`) + ' blockId=' + (await call('canvas.read', {})).blockId); });
  const noOverflow = `![...document.querySelectorAll('#canvas > .column')].some(column => column.dataset.overflow === 'true')`;
  let written = 0;
  while ((await sheets()) < 2) {
    assert.ok(written < 400, 'the page never ran over: ' + await state());
    // Short paragraphs, so that a column holds several whatever the window's size: a block alone
    // in a column stays there however long it gets, which is not what is tried here.
    await call('canvas.write', { markdown: 'Fill ' + (++written) + '. ' + 'The page fills its columns with this line. '.repeat(5), pageId: full });
    await pause(300);
  }
  await pause(1200);
  assert.equal(await count(), pagesBefore, 'no page was made');
  // (The view follows what the agent wrote, to the sheet it is on, as it followed to a page.)
  await until(() => js(noOverflow));
  // Every block of the page is on a sheet, in order: nothing is out of reach.
  const ids = async () => (await call('canvas.read', {})).pages.find((item) => item.id === full).blocks.map((block) => block.id);
  const reach = async () => {
    const seen = [];
    for (let n = 1; n <= await sheets(); n++) {
      await js(`[...document.querySelectorAll('#pages ol button[data-page-id=${JSON.stringify(full)}]')][${n - 1}].click()`);
      await until(async () => (await sheetShown()) === n);
      await pause(350);
      seen.push(...await js(`[...document.querySelectorAll('#canvas > .column > .block')].map(node => node.dataset.blockId)`));
    }
    // The view shows as many pages as fit across, so a page is seen from its neighbour's
    // number too: each block once, in the order it was first seen, and only this stored page's.
    const own = new Set(await ids());
    return [...new Set(seen)].filter((id) => own.has(id));
  };
  assert.deepEqual(await reach(), await ids(), 'the sheets hold the page\'s blocks, each once, in order');
  console.log('PASS editing: text an agent writes past what fits goes on, on the next sheet; no page is made (' + written + ' paragraphs, ' + await sheets() + ' sheets)');
  const sheetsFull = await sheets();
  const rows = Array.from({ length: 10 }, (_, n) => ['Row ' + (n + 1), String(n)]);
  await js(`document.querySelector('#pages ol button[data-page-id=${JSON.stringify(full)}]').click()`);
  await until(async () => (await sheetShown()) === 1);
  // The host has the reader's place once the window has saved it: a widget made now is anchored
  // to the block the page showing begins with, and so is on it.
  // (The page showing is the one marked in the strip; the view may show a page beside it.)
  const firstShown = await js(`document.querySelector('#pages ol button[aria-current="page"]').dataset.start`);
  await until(async () => (await call('canvas.read', {})).blockId === firstShown);
  await call('widget.create', { title: 'Room taker', panelId: 'panel.widget.room', column: 1, top: 0, spec: { elements: [{ kind: 'table', key: 'rows', columns: ['Item', 'Value'], rows }] } });
  await wait(() => js(`!!document.querySelector('.panel[data-panel-id="panel.widget.room"]')`));
  await call('canvas.pin', { baseRevision: (await call('canvas.read', {})).revision, panelId: 'panel.widget.room' });
  await pause(1500);
  // With the widget pinned, on every sheet: the text makes room and nothing is cut or lost.
  assert.deepEqual(await reach(), await ids());
  assert.equal(await js(`!!document.querySelector('.panel[data-panel-id="panel.widget.room"]')?.isConnected`), true, 'the pinned widget is on the last sheet too');
  assert.equal(await count(), pagesBefore, 'no page was made');
  assert.ok((await sheets()) >= sheetsFull, 'the text takes at least the sheets it took');
  await call('panel.close', { panelId: 'panel.widget.room' });
  await until(async () => !(await js(`!!document.querySelector('.panel[data-panel-id="panel.widget.room"]')`)) && (await sheets()) === sheetsFull);
  console.log('PASS editing: a pinned widget takes room on every sheet and no page is made; with it gone the text is back on the sheets it took');
  // Typing past the end of a sheet: the caret goes on to the next one, and the view with it.
  await js(`[...document.querySelectorAll('#pages ol button[data-page-id=${JSON.stringify(full)}]')][0].click()`);
  await until(async () => (await sheetShown()) === 1);
  await pause(400);
  // The spread can show adjacent sheets. Find the last text on the selected sheet by
  // its boundary markers instead of matching a visible block by its (possibly empty) text.
  const tailId = await js(`(() => {
    const sheet = document.querySelector('#pages ol button[aria-current="page"]');
    const nodes = [...document.querySelectorAll('#canvas > .column > .block')];
    const start = nodes.findIndex(node => node.dataset.blockId === sheet.dataset.start);
    const next = nodes.findIndex(node => node.dataset.blockId === sheet.dataset.next);
    return start < 0 ? null : nodes.slice(start, next > start ? next : undefined)
      .findLast(node => node.textContent.trim())?.dataset.blockId;
  })()`);
  assert.ok(tailId, 'the selected sheet has a final paragraph to edit');
  const tail = 'document.querySelector(' + JSON.stringify('#canvas [data-block-id="' + tailId + '"]') + ')';
  await js(`(() => {
    const node = ${tail};
    node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    document.querySelector('#canvas[contenteditable=true]')?.focus();
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  })()`);
  await until(() => js(`document.querySelector('#canvas').dataset.editing === 'true'`));
  const typed = ' Typed on at the end of a full sheet, more than its last column has room for.';
  // More than the room the sheet has left, which is less than one of its paragraphs.
  await contents.insertText(typed.repeat(14));
  await until(async () => (await sheetShown()) > 1 && await js(`(() => { const s = getSelection(); const node = s.anchorNode?.parentElement?.closest('.block') ?? s.anchorNode; return !!node?.isConnected && node.textContent.endsWith(${JSON.stringify(typed)}); })()`));
  assert.equal(await count(), pagesBefore, 'no page was made');
  console.log('PASS editing: typing past the end of a sheet takes the caret, and the view, to the next sheet');

  // Writing ends and nothing is left selected or on the clipboard for the checks that follow.
  key('Escape');
  await wait(() => js(`document.querySelector('#canvas').dataset.editing !== 'true'`));
  await js(`getSelection().removeAllRanges(); true`);
  clipboard.writeText('');
  await call('chapter.delete', { chapterId: chapter.chapterId });
  await wait(() => js(`document.getElementById('chapter').textContent !== 'Editing check'`));
}

module.exports = { verifyEditing };
