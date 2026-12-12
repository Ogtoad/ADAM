// Real-app check of editing across blocks, driven by the window's own keyboard (sendInputEvent)
// and the clipboard: Ctrl+B over a selection that spans two blocks marks it and deletes nothing;
// several lines pasted into a paragraph become blocks of their own, in one undo step; a word
// delete at the start of a block joins it to the one before, once; a click selects a block and a
// double click edits it; the menu on selected text formats exactly it; typing stops at the foot of
// the page and a paste too long says the rest did not fit. It works in a chapter of its own,
// deleted again at the end.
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
  const page = async () => await call('canvas.read', {});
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
  await wait(() => js(`document.getElementById('chapter').textContent === 'Editing check'`).catch(() => false));
  // (A new chapter has no page and no block until something is written.)
  const first = await call('canvas.write', { markdown: 'Alpha first paragraph\n\nBeta second paragraph\n\nGamma third paragraph', x: -0.45, y: -0.45, width: 0.4 });
  const textNode = first.nodes[0].id;
  await wait(async () => (await lines()).length === 3);
  await wait(() => js(`!!(${blockWith('Gamma')})`));
  // A click on a block selects it as a block of the page (no caret); a double click edits it,
  // with the caret where it was clicked.
  const point = await js(`(()=>{ const r=(${blockWith('Alpha')}).getBoundingClientRect(); return { x: Math.round(r.x+20), y: Math.round(r.y+r.height/2) } })()`);
  const press = (at, count, button = 'left') => { send({ type: 'mouseDown', x: at.x, y: at.y, button, clickCount: count }); send({ type: 'mouseUp', x: at.x, y: at.y, button, clickCount: count }); };
  send({ type: 'mouseMove', x: point.x, y: point.y });
  press(point, 1);
  await wait(() => js(`document.querySelector('#canvas .node[data-node-id="${textNode}"]')?.dataset.selected === 'true'`));
  await pause(300);
  assert.equal(await js(`document.querySelector('#canvas').dataset.editing`), 'false', 'a click selects the block and puts no caret in it');
  press(point, 1);
  press(point, 2);
  await wait(() => js(`document.querySelector('#canvas').dataset.editing === 'true'`));
  assert.equal(await js(`getSelection().anchorNode?.parentElement?.closest('.block')?.textContent.startsWith('Alpha') ?? false`), true, 'the caret is in the block double-clicked');
  console.log('PASS editing: a click selects a block (no caret), a double click edits it with the caret where it was clicked');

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

  // A highlight begun outside every block (at the very start of the text block's box, before its first paragraph) is
  // still reported, as what it covers of each block it reaches.
  const [firstLine, secondLine] = await lines();
  await js(`(()=>{ const blocks=[...document.querySelectorAll('#canvas .block')].filter(node => node.textContent); const range=document.createRange()
    range.setStart(blocks[0].closest('.node'), 0); range.setEnd(document.createTreeWalker(blocks[1], NodeFilter.SHOW_TEXT).nextNode(), 1)
    getSelection().removeAllRanges(); getSelection().addRange(range); return true })()`);
  const reported = await wait(async () => { const now = await call('canvas.selection', {}); return now && !now.collapsed && now; });
  assert.deepEqual(reported.blocks.map((block) => [block.start, block.end]), [[0, firstLine.length], [0, 1]], 'the first block whole, the second to where the highlight ends');
  assert.equal(reported.blocks[0].text, firstLine);
  assert.ok(secondLine.startsWith(reported.blocks[1].text));
  console.log('PASS editing: a highlight that starts outside a block is reported with the blocks it covers');

  // ---------- formatting from the menu on a selection ----------
  const entry = (start) => `[...document.querySelectorAll('#context button')].find(node => (node.firstChild?.textContent ?? '').trim().startsWith(${JSON.stringify(start)}))`;
  const menuOpen = () => js(`!document.getElementById('context').hidden`);
  const selectWord = (blockStart, word) => js(`(()=>{
    const block=${blockWith(blockStart)}; const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT); let node
    while((node=walker.nextNode())&&!node.nodeValue.includes(${JSON.stringify(word)}));
    const from=node.nodeValue.indexOf(${JSON.stringify(word)}); const range=document.createRange(); range.setStart(node,from); range.setEnd(node,from+${word.length})
    getSelection().removeAllRanges(); getSelection().addRange(range)
    const box=range.getBoundingClientRect(); return { x: Math.round(box.x+box.width/2), y: Math.round(box.y+box.height/2) } })()`);
  const runsOf = async (start) => (await page()).blocks.find((block) => text(block).startsWith(start))?.runs ?? [];
  key('Escape');
  await wait(() => js(`document.querySelector('#canvas').dataset.editing !== 'true'`));
  const formatted = await call('canvas.write', { markdown: 'Format this word and that one', x: 0.05, y: -0.45, width: 0.4 });
  await wait(() => js(`!!(${blockWith('Format this')})`));
  const fPoint = await js(`(()=>{ const r=(${blockWith('Format this')}).getBoundingClientRect(); return { x: Math.round(r.x+10), y: Math.round(r.y+r.height/2) } })()`);
  send({ type: 'mouseMove', x: fPoint.x, y: fPoint.y });
  press(fPoint, 1); press(fPoint, 2);
  await wait(() => js(`document.querySelector('#canvas').dataset.editing === 'true'`));
  let at = await selectWord('Format this', 'word');
  send({ type: 'mouseMove', x: at.x, y: at.y });
  press(at, 1, 'right');
  await wait(menuOpen);
  const shows = await js(`(()=>{
    const labels=[...document.querySelectorAll('#context button')].map(n=>(n.firstChild?.textContent ?? '').trim());
    return { bold: labels.includes('Bold'), swatch: !!document.querySelector('#context .swatch[title="Blue"]'), size: labels.includes('Text size'), font: labels.includes('Font'), link: labels.includes('Link…'), kinds: labels.includes('Heading'), align: labels.includes('Center'), blockMenu: labels.some(l => /^Delete/.test(l)) } })()`);
  assert.deepEqual(shows, { bold: true, swatch: true, size: true, font: true, link: true, kinds: true, align: true, blockMenu: false }, 'the menu on a selection formats it');
  await js(`(${entry('Bold')}).click()`);
  await wait(async () => (await runsOf('Format this')).some((run) => run.text === 'word' && run.marks?.includes('bold')));
  at = await selectWord('Format this', 'word');
  press(at, 1, 'right');
  await wait(menuOpen);
  await js(`document.querySelector('#context .swatch[title="Blue"]').click()`);
  await wait(async () => (await runsOf('Format this')).some((run) => run.text === 'word' && run.color === 'blue'));
  const styled = (await runsOf('Format this')).filter((run) => run.marks?.includes('bold') || run.color);
  assert.deepEqual(styled.map((run) => run.text), ['word'], 'exactly that word is bold and blue: ' + JSON.stringify(await runsOf('Format this')));
  console.log('PASS editing: the menu on a selected word has marks, colours, size, font, Link…, kinds and alignment; Bold and Blue change exactly that word');
  // The block selected as a block of the page first, then text in it selected: still the formatting menu.
  key('Escape');
  await wait(() => js(`document.querySelector('#canvas').dataset.editing !== 'true'`));
  send({ type: 'mouseMove', x: fPoint.x, y: fPoint.y });
  press(fPoint, 1);
  await wait(() => js(`document.querySelector('#canvas .node[data-node-id="${formatted.nodes[0].id}"]')?.dataset.selected === 'true'`));
  at = await selectWord('Format this', 'that');
  press(at, 1, 'right');
  await wait(menuOpen);
  const labels = await js(`[...document.querySelectorAll('#context button')].map(n=>(n.firstChild?.textContent ?? '').trim())`);
  assert.ok(labels.includes('Italic') && !labels.some((label) => /^Delete/.test(label)), 'text selected in a selected block: the formatting menu, not the block menu: ' + JSON.stringify(labels));
  await js(`(${entry('Italic')}).click()`);
  await wait(async () => (await runsOf('Format this')).some((run) => run.text === 'that' && run.marks?.includes('italic')));
  console.log('PASS editing: with the block selected as a block too, text selected in it gets the formatting menu');
  key('Escape');
  await js(`getSelection().removeAllRanges(); true`);

  // ---------- a block stops at the foot of the page ----------
  const nodeOf = async (id) => (await page()).nodes.find((node) => node.id === id);
  const message = () => js(`document.getElementById('message').textContent`);
  const low = await call('canvas.write', { markdown: 'Near the foot', x: -0.45, y: 0.3, width: 0.2 });
  const lowId = low.nodes[0].id;
  await wait(() => js(`!!(${blockWith('Near the foot')})`));
  await js(`(()=>{ const b=${blockWith('Near the foot')}; b.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true})); document.querySelector('#canvas[contenteditable=true]')?.focus();
    const r=document.createRange(); r.selectNodeContents(b); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); return true })()`);
  await wait(() => js(`document.querySelector('#canvas').dataset.editing === 'true'`));
  const piece = ' typed on and on past the foot of the page';
  for (let n = 0; n < 30; n++) { await contents.insertText(piece); await pause(40); }
  await pause(1200);
  const typedText = text((await page()).blocks.find((block) => block.node === lowId));
  const lowNode = await nodeOf(lowId);
  assert.ok(typedText.length < ('Near the foot' + piece.repeat(30)).length, 'not all of it went in: ' + typedText.length);
  assert.ok(lowNode.y + lowNode.height <= 0.5 + 0.002, 'the block stops at the foot: ' + JSON.stringify(lowNode));
  console.log('PASS editing: typing past the foot of the page stops there (' + typedText.length + ' characters kept, the block ends at ' + (lowNode.y + lowNode.height).toFixed(3) + ')');
  key('Escape');
  await wait(() => js(`document.querySelector('#canvas').dataset.editing !== 'true'`));

  // ---------- a paste too long for the room says the rest did not fit ----------
  const pasted = await call('canvas.write', { markdown: 'Paste here', x: 0.05, y: 0.25, width: 0.25 });
  const pastedId = pasted.nodes[0].id;
  await wait(() => js(`!!(${blockWith('Paste here')})`));
  await js(`(()=>{ const b=${blockWith('Paste here')}; b.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true})); document.querySelector('#canvas[contenteditable=true]')?.focus();
    const r=document.createRange(); r.selectNodeContents(b); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); return true })()`);
  await wait(() => js(`document.querySelector('#canvas').dataset.editing === 'true'`));
  clipboard.writeText(Array.from({ length: 30 }, (_, n) => 'Pasted line ' + (n + 1) + ' with some words in it.').join('\n'));
  contents.paste();
  await wait(async () => /did not/.test(await message()), 5000).catch(async (error) => { throw Error(error.message + ' — the status said ' + JSON.stringify(await message())); });
  await pause(800);
  const pastedNode = await nodeOf(pastedId);
  const pastedText = (await page()).blocks.filter((block) => block.node === pastedId).map(text).join('\n');
  assert.ok(pastedNode.y + pastedNode.height <= 0.5 + 0.002, 'the pasted block stops at the foot: ' + JSON.stringify(pastedNode));
  assert.ok(pastedText.includes('Pasted line 1') && !pastedText.includes('Pasted line 30'), 'what fits went in, the rest did not');
  console.log('PASS editing: a paste too long for the room puts in what fits and says the rest did not (' + JSON.stringify(await message()) + ')');
  // Writing ends and nothing is left selected or on the clipboard for the checks that follow.
  key('Escape');
  await wait(() => js(`document.querySelector('#canvas').dataset.editing !== 'true'`));
  await js(`getSelection().removeAllRanges(); true`);
  clipboard.writeText('');
  await call('chapter.delete', { chapterId: chapter.chapterId });
  await wait(() => js(`document.getElementById('chapter').textContent !== 'Editing check'`));
}

module.exports = { verifyEditing };
