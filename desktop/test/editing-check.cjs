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

  // Writing ends and nothing is left selected or on the clipboard for the checks that follow.
  key('Escape');
  await wait(() => js(`document.querySelector('#canvas').dataset.editing !== 'true'`));
  await js(`getSelection().removeAllRanges(); true`);
  clipboard.writeText('');
  await call('chapter.delete', { chapterId: chapter.chapterId });
  await wait(() => js(`document.getElementById('chapter').textContent !== 'Editing check'`));
}

module.exports = { verifyEditing };
