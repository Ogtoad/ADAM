const assert = require('node:assert/strict');

async function verifyActionRouting({ js, call, wait }) {
  const block = (id, text) => ({ id, kind: 'paragraph', align: 'left', runs: [{ text, marks: [] }] });
  const doc = await call('canvas.read', {});
  const page = doc.pages.find(page => page.id === doc.pageId);
  page.blocks = [
    block('action-first', 'Select this passage.'),
    block('action-second', 'Paragraph outside the selection.'),
    { ...block('action-table', ''), kind: 'table', runs: [], rows: [
      [[{ text: 'Name', marks: [] }], [{ text: 'Status', marks: [] }]], [[], []], [[], []],
    ] },
    { ...block('action-math', 'e^{i\\pi}+1=0'), kind: 'math' },
    { ...block('action-image', ''), kind: 'image', runs: [], alt: 'Tiny test image',
      src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' },
  ];
  await call('canvas.save', { baseRevision: doc.revision, canvas: doc });
  const byId = id => '#canvas [data-block-id="action-' + id + '"]';
  const get = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const menu = () => js(`[...document.querySelectorAll('#context button')].map(button => ({
    label: button.firstChild?.textContent, hint: button.querySelector('kbd')?.textContent ?? '', disabled: button.disabled
  }))`);
  const rightClick = async (selector, at = 'r.left + 5, r.top + 6') => {
    await wait(() => js(`!!${get(selector)}`));
    await js(`(() => {const node = ${get(selector)}, r = node.getBoundingClientRect();
      const [x,y] = [${at}]; node.dispatchEvent(new MouseEvent('contextmenu', {
        button: 2, bubbles: true, cancelable: true, clientX: x, clientY: y
      })); })()`);
    await wait(() => js(`!document.getElementById('context').hidden`));
    const labels = (await menu()).map(item => item.label);
    assert(!labels.includes('Terminal'), 'No terminal launcher on ' + selector);
    return labels;
  };
  const pick = label => js(`[...document.querySelectorAll('#context button')].find(button => button.firstChild?.textContent === ${JSON.stringify(label)}).click()`);
  const key = (selector, input) => js(`${get(selector)}.dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify({ ...input, bubbles: true, cancelable: true })}))`);
  const select = (a, start, b = a, end) => js(`(() => {
    const range = document.createRange(), s = getSelection();
    const first = ${get(byId(a))}, last = ${get(byId(b))};
    const text = node => { const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT); return walker.nextNode(); };
    range.setStart(text(first), ${start}); range.setEnd(text(last), ${end});
    s.removeAllRanges(); s.addRange(range);
  })()`);
  const stored = async id => (await call('canvas.read', {})).pages.flatMap(page => page.blocks).find(block => block.id === 'action-' + id);

  await wait(() => js(`!!${get(byId('first'))}`));
  await js(`${get(byId('first'))}.click()`);
  assert.equal(await js(`document.getElementById('context').hidden`), true, 'primary click never opens the page menu');
  await select('first', 0, 'first', 6);
  assert((await rightClick(byId('second'))).includes('Copy text'), 'clicking outside a selection targets the clicked paragraph');
  const deleteFromMenu = (await menu()).find(item => item.label === 'Delete');
  assert(deleteFromMenu && !deleteFromMenu.disabled);
  await call('canvas.revise', { edits: [{ blockId: 'action-second', find: 'outside', with: 'beside' }] });
  await wait(() => js(`${get(byId('second'))}.textContent.includes('beside')`));
  await pick('Delete');
  await wait(() => js(`document.getElementById('message').textContent.includes('changed')`));
  assert(await stored('second'), 'a stale Delete does not remove a concurrently edited block');
  const inside = await rightClick(byId('first'), 'getSelection().getRangeAt(0).getBoundingClientRect().left + 1, getSelection().getRangeAt(0).getBoundingClientRect().top + 2');
  assert(inside.includes('Bold') && inside.includes('Copy') && !inside.includes('Copy text'));
  assert((await menu()).find(item => item.label === 'Bold').hint);
  await js('getSelection().removeAllRanges()');
  await pick('Bold');
  await wait(async () => (await stored('first')).runs.some(run => run.text === 'Select' && run.marks.includes('bold')));
  assert((await stored('second')).runs.every(run => !run.marks.includes('bold')));
  console.log('PASS right-click inside selection preserves text offsets while the menu has focus');

  await call('workspace.configure', { keys: { bold: ['F7'], 'table.add-row': ['F8'], 'chapter.rename': ['F6'] } });
  await js(`${get(byId('second'))}.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}))`);
  await select('second', 0, 'second', 9);
  await key('#canvas', { key: 'F7', code: 'F7' });
  await wait(async () => (await stored('second')).runs.some(run => run.text === 'Paragraph' && run.marks.includes('bold')));
  await select('second', 0, 'second', 9);
  await rightClick(byId('second'), 'getSelection().getRangeAt(0).getBoundingClientRect().left + 1, getSelection().getRangeAt(0).getBoundingClientRect().top + 2');
  assert.equal((await menu()).find(item => item.label === 'Bold').hint, 'F7');
  await key('#canvas', { key: 'Escape' });

  assert((await rightClick(byId('table') + ' .cell[data-row="1"][data-column="0"]')).includes('Add row below'));
  await pick('Add row below');
  await wait(async () => (await stored('table')).rows.length === 4);
  const cell = byId('table') + ' .cell[data-row="1"][data-column="0"]';
  await js(`${get(cell)}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  assert.equal(await js(`${get(cell)} === document.activeElement`), true, 'the cell owns the keyboard');
  assert(await js("document.execCommand('insertText', false, 'keep this cell edit')"));
  assert.equal(await js(`${get(cell)}.textContent`), 'keep this cell edit');
  await key(cell, { key: 'F8', code: 'F8' });
  await wait(async () => {
    const table = await stored('table');
    return table.rows.length === 5 && table.rows[1][0].some(run => run.text.includes('keep this cell edit'));
  });
  await key('#canvas', { key: 'F6', code: 'F6' });
  await wait(() => js("!!document.querySelector('#chapter + input')"));
  await js("document.querySelector('#chapter + input').value = 'Keyboard chapter'");
  await key('#chapter + input', { key: 'Enter' });
  await wait(() => js("document.querySelector('#chapter').textContent === 'Keyboard chapter'"));
  assert((await rightClick(byId('math'))).includes('Edit formula…'));
  assert(!(await menu()).some(item => item.label === 'Bold'));
  assert((await rightClick(byId('image'))).includes('Delete'));
  assert(!(await menu()).some(item => item.label === 'Edit formula…'));
  await key('#canvas', { key: 'Escape' });
  await select('first', 0, 'second', 9);
  assert((await rightClick(byId('first'), 'getSelection().getRangeAt(0).getClientRects()[0].left + 1, getSelection().getRangeAt(0).getClientRects()[0].top + 2')).includes('Bold'));
  const { blockIds: [inserted] } = await call('canvas.write', { after: 'action-first', markdown: 'Concurrent insertion' });
  await wait(() => js(`!!document.querySelector('[data-block-id="' + ${JSON.stringify(inserted)} + '"]')`));
  await pick('Bold');
  await wait(() => js(`document.getElementById('message').textContent.includes('changed')`));
  const insertedBlock = (await call('canvas.read', {})).pages.flatMap(page => page.blocks).find(block => block.id === inserted);
  assert(insertedBlock.runs.every(run => !run.marks.includes('bold')));
  await select('second', 0, 'table', 4);
  const mixed = await rightClick(byId('second'), 'getSelection().getRangeAt(0).getClientRects()[0].left + 1, getSelection().getRangeAt(0).getClientRects()[0].top + 2');
  assert(mixed.includes('Copy') && !mixed.includes('Bold') && !mixed.includes('Title'), 'formatting is omitted for mixed text and table selection');
  await key('#canvas', { key: 'Escape' });
  console.log('PASS table cell, formula and image expose their applicable actions, and a rebound key shares the formatting action');

  const empty = await rightClick('#canvas > .column:last-of-type', 'r.right - 10, r.bottom - 20');
  assert(!empty.includes('Write here') && empty.includes('Insert here') && !empty.includes('Terminal'));
  await key('#canvas', { key: 'Escape' });
  await js(`(() => { const column = document.querySelector('#canvas > .column:last-of-type'), r = column.getBoundingClientRect();
    column.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.right - 10, clientY: r.bottom - 20 })); })()`);
  await wait(() => js('document.getElementById("canvas").isContentEditable'));
  await js(`document.execCommand('insertText', false, 'Written from clicked position')`);
  await wait(async () => (await call('canvas.read', {})).pages.some(page => page.blocks.some(block => block.runs.some(run => run.text.includes('Written from clicked position')))));
  console.log('PASS a primary click starts an edit at the captured empty-column position');

  await rightClick(byId('math'));
  await pick('Edit formula…');
  await wait(() => js('document.getElementById("dialog").open'));
  await key('#dialog textarea', { key: 'F7', code: 'F7' });
  assert.equal(await js('document.getElementById("dialog").open'), true, 'the modal owns its input');
  await js('document.getElementById("dialog").close()');
  await call('workspace.configure', { keys: { bold: ['Mod+B'] } });
}

module.exports = { verifyActionRouting };
