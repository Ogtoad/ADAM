const test = require('node:test');
const assert = require('node:assert/strict');
const { askedPlace, boxesOf, boxNow, layoutOf, pageFor, placeOf, putAnywhere, putAt, textFrame, turnTo } = require('./canvas-places.cjs');

const doc = (canvases, blocks, panels = []) => ({ canvases, blocks, panels });

test('a canvas is told by its number and its text block: the node its text is', () => {
  const d = doc({ '': { columns: 3 }, b: { frame: { x: .25, w: .5, at: .1, h: .8 } } }, [{ id: 'a' }, { id: 'b1', canvas: 'b' }]);
  assert.deepEqual(layoutOf(d, ''), { canvas: 1, textBlock: { x: 0, y: 0, width: 100, height: 100, textColumns: 3 } });
  assert.deepEqual(layoutOf(d, 'b'), { canvas: 2, textBlock: { x: 25, y: 10, width: 50, height: 80, textColumns: 2 } });
  // Put somewhere by a tool: only what is asked changes; filling the page is no frame at all.
  assert.deepEqual(textFrame('t', {}, { x: 0, width: 58.33 }), { x: 0, w: .5833, at: 0, h: 1 });
  assert.deepEqual(textFrame('t', d.canvases.b, { height: 50 }), { x: .25, w: .5, at: .1, h: .5 });
  assert.equal(textFrame('t', d.canvases.b, { x: 0, y: 0, width: 100, height: 100 }), null);
  assert.throws(() => textFrame('t', {}, { x: 140 }), /textBlock\.x is in hundredths of the page's width, from 0 to 100/);
  assert.throws(() => textFrame('t', {}, { column: 1, span: 7 }), /textBlock is a box: x, y, width and height, in hundredths of the page \(not column\)/);
});

test('a free node\'s place is read the same for a block and a panel; one in the text has none', () => {
  const d = doc({}, [{ id: 'a', place: { x: .5, w: .25 }, at: .1 }, { id: 'b' }, { id: 'c', place: { x: .2917, w: .3333 }, turn: 90, flip: 'h' }],
    [{ id: 'w', placement: { kind: 'page', blockId: 'a', place: { x: 0, w: .5 }, at: .5 } }, { id: 'p', placement: { kind: 'workspace', column: 2, top: .1 } }, { id: 'f', placement: { kind: 'page', blockId: 'b', flow: 'after' } }]);
  assert.deepEqual(placeOf(d, 'block', d.blocks[0], ''), { x: 50, y: 10, width: 25 });
  assert.equal(placeOf(d, 'block', d.blocks[1], ''), undefined, 'in the text: its place is its place in the order of the text');
  assert.deepEqual(placeOf(d, 'block', d.blocks[2], ''), { x: 29.2, width: 33.3, rotate: 90, mirror: 'h' }, 'anywhere across; turned and mirrored');
  assert.deepEqual(placeOf(d, 'panel', d.panels[0], ''), { x: 0, y: 50, width: 50 });
  assert.equal(placeOf(d, 'panel', d.panels[1], ''), undefined, 'a pinned panel is the view\'s');
  assert.equal(placeOf(d, 'panel', d.panels[2], ''), undefined, 'a box in the text');
  // What an older canvas placed by cell, or by column, is the place it was.
  const grid = doc({ '': { grid: true, columns: 6 } }, [{ id: 'a', cell: { col: 4, colSpan: 3 }, at: .2 }]);
  assert.deepEqual(placeOf(grid, 'block', grid.blocks[0], ''), { x: 50, y: 20, width: 50 });
  const columns = doc({ '': { separate: true, columns: 4 } }, [{ id: 'a', region: 2 }]);
  assert.deepEqual(placeOf(columns, 'block', columns.blocks[0], ''), { x: 25, width: 25 });
});

test('a thing is put somewhere as a box, by x, y, width and height, and stands free from then on', () => {
  const d = doc({}, [{ id: 'a' }, { id: 'b', place: { x: .0833, w: .3333 }, at: .3 }], [{ id: 'w', placement: { kind: 'workspace', column: 1, top: 0 } }]);
  assert.deepEqual(putAt('t', d, 'block', d.blocks[0], '', { x: 66, width: 34, y: 50 }), { x: 66, y: 50, width: 34 });
  assert.deepEqual(d.blocks[0], { id: 'a', place: { x: .66, w: .34 }, at: .5 });
  // Only y asked: its x and width stay. With no width, one from the text is half the page wide.
  assert.deepEqual(putAt('t', d, 'block', d.blocks[1], '', { y: 60 }), { x: 8.3, y: 60, width: 33.3 });
  assert.deepEqual(putAt('t', doc({}, [{ id: 'x' }]), 'block', { id: 'x' }, '', { x: 20 }), { x: 20, width: 50 });
  // A pinned panel put on the page: anchored to its first block.
  assert.deepEqual(putAt('t', d, 'panel', d.panels[0], '', { x: 0, width: 50 }), { x: 0, width: 50 });
  assert.deepEqual(d.panels[0].placement, { kind: 'page', flow: 'after', place: { x: 0, w: .5 }, blockId: 'a' });
  // Turned where it stands; back into the text, it has no place and is upright.
  turnTo('t', d, 'block', d.blocks[1], '', { rotate: 270, mirror: 'v' });
  assert.deepEqual(placeOf(d, 'block', d.blocks[1], ''), { x: 8.3, y: 60, width: 33.3, rotate: -90, mirror: 'v' });
  putAnywhere('block', d.blocks[1]);
  assert.deepEqual(d.blocks[1], { id: 'b' });
});

test('a place that cannot be is refused with what can', () => {
  const d = doc({}, [{ id: 'a' }]);
  assert.throws(() => putAt('t', d, 'block', d.blocks[0], '', { y: 20 }), /give x \(0 to 100\), where its left edge is.*in the text/);
  assert.throws(() => putAt('t', d, 'block', d.blocks[0], '', { x: 75, width: 50 }), /from x 75 there is room for a width of 25/);
  assert.throws(() => turnTo('t', d, 'block', d.blocks[0], '', { rotate: 90 }), /stands free on the page/);
  assert.throws(() => askedPlace('t', { x: 113 }), /x is in hundredths of the page's width, from 0 to 100/);
  assert.throws(() => askedPlace('t', { y: 200 }), /y is in hundredths of the page's height, from 0 to 100/);
  // The page's twelve columns are no place any more: column, span and at, and the older col and colSpan, are refused.
  for (const [old, key] of [[{ column: 2, span: 3 }, 'column'], [{ span: 3 }, 'span'], [{ at: .5 }, 'at'], [{ col: 2, colSpan: 3 }, 'col'], [{ colSpan: 3 }, 'colSpan']])
    assert.throws(() => askedPlace('t', old), new RegExp('a place is a box: x, y, width and height, in hundredths of the page\'s width and height \\(not ' + key + '\\)'));
  assert.deepEqual(askedPlace('t', { x: 10, y: 20, width: 30, height: 40 }), { x: 10, y: 20, width: 30, tall: .4 });
});

const boxDoc = () => ({ blocks: [{ id: 'a', kind: 'paragraph', runs: [{ text: 'Text' }] }, { id: 'n', kind: 'paragraph', runs: [{ text: 'A note' }], place: { x: 0, w: .5 }, at: .2 }],
  panels: [{ id: 'pin', kind: 'widget', config: {}, placement: { kind: 'workspace', column: 2, top: 0 } }], canvases: {} });

test('a widget is a node like any other: not put over another, and its box says where it is and what differs from what was asked', () => {
  const d = boxDoc();
  const seen = { nodes: [] };
  const widget = { id: 'w', kind: 'widget', config: {}, placement: { kind: 'page', blockId: 'a' } };
  assert.throws(() => putAt('widget.create', d, 'panel', widget, '', askedPlace('widget.create', { x: 10, y: 21, width: 30 }), pageFor(d, 'a', seen)), /would lie over block n/);
  putAt('widget.create', d, 'panel', widget, '', askedPlace('widget.create', { x: 50, y: 20, width: 30, height: 20 }), pageFor(d, 'a', seen));
  d.panels.push(widget);
  assert.deepEqual(boxNow(d, '', 'panel', widget, seen, { x: 50, y: 20, width: 30, height: 20 }), { rect: { x: 50, y: 20, width: 30, height: 20 } });
  // Asked somewhere else than it is: the answer says so.
  assert.match(boxNow(d, '', 'panel', widget, seen, { x: 50, y: 10, width: 30 }).changes[0], /y was asked as 10 and is 20/);
});

test('a widget pinned to the view stands over whichever page shows: it is in the way on every page, where the window has it now', () => {
  const d = boxDoc();
  const seen = { nodes: [{ id: 'pin', kind: 'panel', pinned: true, x: 60, y: 50, width: 40, height: 30 }] };
  assert.deepEqual(boxesOf(d, '', pageFor(d, 'a', seen)).get('pin'), { id: 'pin', kind: 'panel', pinned: true, x: 60, y: 50, width: 40, height: 30, content: 30 });
  assert.throws(() => putAt('canvas.place', d, 'block', d.blocks[1], '', askedPlace('canvas.place', { x: 50, y: 60, width: 50 }), pageFor(d, 'n', seen)), /would lie over the pinned widget pin[\s\S]*"pinned":true/);
  // Moved by the user, it is in the way where it is then; unpinned or not shown, it is not.
  seen.nodes[0].y = 0;
  putAt('canvas.place', d, 'block', d.blocks[1], '', askedPlace('canvas.place', { x: 50, y: 60, width: 50 }), pageFor(d, 'n', seen));
  assert.equal(d.blocks[1].at, .6);
});

test('what a tool answers is read for what was not done as asked: cut short, skipped, missing, timed out, already so, held to a limit', () => {
  const { answered, held } = require('../../agents/helpers/tool-feedback.cjs');
  assert.deepEqual(answered({ blocks: [] }), { outcome: 'done', blocks: [] });
  assert.deepEqual(answered({ missing: [], truncated: false, more: 0, timedOut: false, created: true }).outcome, 'done');
  const cut = answered({ results: [1], truncated: true, note: 'Showing 1 of 9.' });
  assert.deepEqual([cut.outcome, cut.changes], ['done_with_changes', ['The result is cut short: not everything is in it. Showing 1 of 9.']]);
  assert.match(answered({ missing: ['b1'] }).changes[0], /not found: 1 \(\["b1"\]\)/);
  assert.match(answered({ response: null, timedOut: true }).changes[0], /nothing was received/);
  assert.match(answered({ panelId: 'p', created: false, note: 'This widget already exists.' }).changes[0], /existing one was returned\. This widget already exists\./);
  assert.match(answered({ told: false }).changes[0], /was not told/);
  assert.deepEqual(held('column', 12, 8, 'a view has columns 1 to 8'), ['column was asked as 12 and is 8: a view has columns 1 to 8.']);
  assert.deepEqual([held('column', 3, 3, 'x'), held('column', undefined, 1, 'x')], [[], []]);
  assert.deepEqual(answered({ panelId: 'p', changes: held('top', 2, 1, 'top is 0 to 1') }).outcome, 'done_with_changes');
});
