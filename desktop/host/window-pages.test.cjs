const test = require('node:test');
const assert = require('node:assert/strict');
const { windowPages, pageOfBlock, pageOfStored } = require('./window-pages.cjs');

const blocks = (...ids) => ids.map((id) => ({ id }));
const doc = (extra = {}) => ({ pages: [{ id: 'A', blocks: blocks('a1', 'a2', 'a3', 'a4', 'a5') }, { id: 'B', blocks: blocks('b1') }], pageId: 'A', ...extra });
const shape = (pages) => pages.map((page) => page.number + ':' + page.pageId + '[' + page.blocks.map((block) => block.id).join(',') + ']' + (page.current ? '*' : '')).join(' ');

test('without a window, a stored page is a page', () => {
  assert.equal(shape(windowPages(doc())), '1:A[a1,a2,a3,a4,a5]* 2:B[b1]');
});

test('a page number is the window\'s: a stored page that takes three screens is three pages', () => {
  const reported = [{ pageId: 'A', first: 'a1' }, { pageId: 'A', first: 'a3' }, { pageId: 'A', first: 'a5' }, { pageId: 'B', first: 'b1' }];
  const pages = windowPages(doc({ blockId: 'a4' }), reported);
  assert.equal(shape(pages), '1:A[a1,a2] 2:A[a3,a4]* 3:A[a5] 4:B[b1]', 'the page showing is the one that holds the block the reader is at');
  assert.deepEqual(pages.map((page) => [page.blockId, page.next]), [['a1', 'a3'], ['a3', 'a5'], ['a5', null], ['b1', null]]);
  assert.equal(pageOfBlock(pages, 'a5').number, 3);
  assert.equal(pageOfStored(pages, 'B').number, 4);
  assert.equal(shape(windowPages(doc({ blockId: 'gone' }), reported)).split(' ')[0], '1:A[a1,a2]*', 'a place that is gone is the top of the page');
});

test('a report older than the document still gives every block one page', () => {
  // a3 was deleted and a5 moved to B since the window measured; a block was added to B.
  const now = { pages: [{ id: 'A', blocks: blocks('a1', 'a2', 'a4') }, { id: 'B', blocks: blocks('b1', 'a5', 'new') }], pageId: 'B', blockId: 'new' };
  const reported = [{ pageId: 'A', first: 'a1' }, { pageId: 'A', first: 'a3' }, { pageId: 'A', first: 'a5' }, { pageId: 'B', first: 'b1' }, { pageId: 'gone', first: 'x' }];
  assert.equal(shape(windowPages(now, reported)), '1:A[a1,a2,a4] 2:B[b1,a5,new]*');
  assert.equal(shape(windowPages({ pages: [{ id: 'E', blocks: [] }], pageId: 'E' }, [])), '1:E[]*', 'a page with nothing on it is a page');
});
