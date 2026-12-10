const test = require('node:test');
const assert = require('node:assert/strict');
const { windowPages, pageOfBlock, panelOnPage, boxAfterText } = require('./window-pages.cjs');

const blocks = (...ids) => ids.map((id) => ({ id, kind: 'paragraph', runs: [{ text: id, marks: [] }] }));
const doc = (extra = {}) => ({ blocks: blocks('a1', 'a2', 'a3', 'a4', 'a5', 'b1'), blockId: null, panels: [], ...extra });
const shape = (pages) => pages.map((page) => page.number + ':' + (page.blank ? 'blank' : '') + '[' + page.blocks.map((block) => block.id).join(',') + ']' + (page.current ? '*' : '')).join(' ');

test('without a window, the chapter is one page', () => {
  assert.equal(shape(windowPages(doc())), '1:[a1,a2,a3,a4,a5,b1]*');
  assert.equal(shape(windowPages(doc(), [])), '1:[a1,a2,a3,a4,a5,b1]*');
});

test('a page number is the window\'s: the pages begin where the window says', () => {
  const reported = [{ first: 'a1' }, { first: 'a3' }, { first: 'a5' }, { first: 'b1' }];
  const pages = windowPages(doc({ blockId: 'a4' }), reported);
  assert.equal(shape(pages), '1:[a1,a2] 2:[a3,a4]* 3:[a5] 4:[b1]', 'the page showing is the one that holds the block the reader is at');
  assert.deepEqual(pages.map((page) => [page.blockId, page.next]), [['a1', 'a3'], ['a3', 'a5'], ['a5', 'b1'], ['b1', null]]);
  assert.equal(pageOfBlock(pages, 'a5').number, 3);
  assert.equal(pageOfBlock(pages, 'nowhere'), null);
  assert.equal(shape(windowPages(doc({ blockId: 'gone' }), reported)).split(' ')[0], '1:[a1,a2]*', 'a place that is gone is the top of the chapter');
});

test('a report older than the document still gives every block one page', () => {
  // a3 was deleted and a5 moved after b1 since the window measured; a block was added at the end.
  const now = { blocks: blocks('a1', 'a2', 'a4', 'b1', 'a5', 'new'), blockId: 'new' };
  const reported = [{ first: 'a1' }, { first: 'a3' }, { first: 'b1' }, { first: 'x' }];
  assert.equal(shape(windowPages(now, reported)), '1:[a1,a2,a4] 2:[b1,a5,new]*');
  assert.equal(shape(windowPages({ blocks: [] }, [])), '1:[]*', 'a chapter with nothing in it is a page');
});

test('the empty page after the last is a page of its own, and the one showing', () => {
  const pages = windowPages(doc({ blockId: 'a4', blank: true }), [{ first: 'a3' }]);
  assert.equal(shape(pages), '1:[a1,a2] 2:[a3,a4,a5,b1] 3:blank[]*');
});

test('a panel is on the page that holds its block; one without a block is on the first page', () => {
  const d = doc();
  const pages = windowPages(d, [{ first: 'a3' }]);
  const panel = (placement) => ({ id: 'w', placement });
  assert.deepEqual(pages.map((page) => panelOnPage(d, panel({ kind: 'page', blockId: 'a4', column: 1, top: 0 }), page)), [false, true]);
  assert.deepEqual(pages.map((page) => panelOnPage(d, panel({ kind: 'page', column: 1, top: 0 }), page)), [true, false]);
  assert.deepEqual(pages.map((page) => panelOnPage(d, panel({ kind: 'page', blockId: 'gone', column: 1, top: 0 }), page)), [true, false]);
  assert.deepEqual(pages.map((page) => panelOnPage(d, panel({ kind: 'workspace', column: 1, top: 0 }), page)), [false, false]);
});

test('a new panel goes after the last block with text on the page showing, after the boxes already there', () => {
  const d = doc({ blockId: 'a1', blocks: [...blocks('a1', 'a2'), { id: 'e', kind: 'paragraph', runs: [] }, ...blocks('b1')] });
  assert.deepEqual(boxAfterText(d, [{ first: 'b1' }]), { blockId: 'a2', flow: 'after', rank: 0 });
  d.panels.push({ id: 'p', placement: { kind: 'page', blockId: 'a2', flow: 'after', rank: 2 } });
  assert.deepEqual(boxAfterText(d, [{ first: 'b1' }]), { blockId: 'a2', flow: 'after', rank: 3 });
  assert.deepEqual(boxAfterText({ blocks: [], panels: [] }, null), {});
});

test('a page the window drew with only boxes on it keeps its number, so the numbers stay the footer\'s', () => {
  // Page 2 holds only a box that did not fit under a2; page 3 begins with a3.
  const reported = [{ first: 'a1' }, { first: 'a3', start: 2, end: 2 }, { first: 'a3' }];
  const pages = windowPages(doc({ blockId: 'a3' }), reported);
  assert.equal(shape(pages), '1:[a1,a2] 2:[] 3:[a3,a4,a5,b1]*');
  assert.equal(pages[1].blockId, null);
  // Boxes after the last block, on a page of their own at the end.
  assert.equal(shape(windowPages(doc(), [{ first: 'a1' }, { first: null, start: 6, end: 6 }])), '1:[a1,a2,a3,a4,a5,b1]* 2:[]');
});

test('a paragraph cut at the foot of a page is the page\'s where it begins; the next is named by the block after it', () => {
  // a3 begins at the foot of page 1 and goes on at the top of page 2, which the window names by a4.
  assert.equal(shape(windowPages(doc({ blockId: 'a3' }), [{ first: 'a1' }, { first: 'a4' }])), '1:[a1,a2,a3]* 2:[a4,a5,b1]');
  // A page that is only the rest of a3: it begins after a3.
  assert.equal(shape(windowPages(doc({ blockId: 'a4' }), [{ first: 'a1' }, { first: 'a3', rest: true }, { first: 'a4' }])), '1:[a1,a2,a3] 2:[] 3:[a4,a5,b1]*');
});
