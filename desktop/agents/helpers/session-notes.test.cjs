const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { createSessionNotes } = require('./session-notes.cjs');

function setup({ active = true, dispatches = {} } = {}) {
  const notes = [];
  const doc = { blocks: [{ id: 'b1', kind: 'paragraph', runs: [{ text: 'The retry limit is three, ', marks: [] }, { text: 'set in policy.cpp and read once at start.', marks: ['bold'] }] }, { id: 'b2', kind: 'paragraph', runs: [{ text: '', marks: [] }] }, { id: 'b3', kind: 'table', rows: [] }],
    panels: [{ id: 'panel.w', kind: 'widget', config: { title: 'Retries' } }] };
  const voice = { active: () => active, note: async (text) => { notes.push(text); return true; } };
  const made = createSessionNotes({ voice, readCanvas: () => doc, dispatchOf: (runId) => dispatches[runId] ?? null,
    toolName: (operation) => (operation === 'ui.effect' ? 'show_target' : operation), limits: { settleMs: 20, sessionSettleMs: 10 } });
  const parsed = () => notes.map((text) => [text.split(' ')[0], JSON.parse(text.slice(text.indexOf(' ') + 1))]);
  return { made, notes, parsed, doc, setActive: (next) => { active = next; } };
}

test('what a helper puts on the page is told to the call once, with ids to point at', async () => {
  const { made, parsed } = setup();
  made.observe({ type: 'canvas.updated', payload: { revision: 2, by: { kind: 'worker', runId: 'r' }, added: { blocks: ['b1', 'b2'], panels: [] } } });
  made.observe({ type: 'canvas.updated', payload: { revision: 3, by: { kind: 'worker', runId: 'r' }, added: { blocks: ['b3', 'gone'], panels: ['panel.w'] } } });
  made.observe({ type: 'canvas.updated', payload: { revision: 4, by: { kind: 'user' }, added: { blocks: ['b9'], panels: [] } } });
  made.observe({ type: 'canvas.updated', payload: { revision: 5, by: { kind: 'voice' }, added: { blocks: ['b9'], panels: [] } } });
  await delay(60);
  const notes = parsed();
  assert.equal(notes.length, 1, 'saves close together are one note; the user\'s and the voice\'s own are none');
  const [kind, note] = notes[0];
  assert.equal(kind, 'ADAM_PAGE');
  assert.deepEqual(note.added.blocks.map((block) => block.id), ['b1', 'b3'], 'an empty paragraph and a block that is gone are not worth pointing at');
  assert.match(note.added.blocks[0].text, /^The retry limit/);
  assert.deepEqual(Object.keys(note.added.blocks[0]), ['id', 'kind', 'text'], 'a block is pointed at by its id alone, with no page');
  assert.deepEqual(note.added.panels, [{ id: 'panel.w', kind: 'widget', title: 'Retries' }]);
  assert.match(note.note, /show_target with action point/);
  assert.equal(made.pending(), 0);
});

test('a block that is new on the page as a node only is told as what it holds; one that only moved is not', async () => {
  const { made, parsed, doc } = setup();
  doc.blocks.push({ id: 'pic', kind: 'image', node: 'n.pic' }, { id: 'old', kind: 'paragraph', node: 'n.text', runs: [{ text: 'Was there', marks: [] }] }, { id: 'new', kind: 'paragraph', node: 'n.text', runs: [{ text: 'Just written', marks: [] }] });
  doc.nodes = [{ id: 'n.pic', type: 'image', page: 'p1' }, { id: 'panel.w', type: 'widget', page: 'p1' }, { id: 'n.text', type: 'text', page: 'p1' }, { id: 'n.moved', type: 'text', page: 'p1' }];
  made.observe({ type: 'canvas.updated', payload: { revision: 2, by: { kind: 'worker', runId: 'r' }, added: { blocks: ['new'], panels: [], nodes: ['n.pic', 'panel.w', 'n.text'] }, moved: { nodes: ['n.moved'] } } });
  made.observe({ type: 'canvas.updated', payload: { revision: 3, by: { kind: 'worker', runId: 'r' }, moved: { nodes: ['n.moved'] } } });
  await delay(60);
  const [[, note]] = parsed();
  assert.deepEqual(note.added.blocks.map((block) => block.id), ['new', 'pic'], 'the picture by its block; of a node with a named block, only that block');
  assert.deepEqual(note.added.panels, [{ id: 'panel.w', kind: 'widget', title: 'Retries' }], 'a widget put on the page by its panel');
  assert.equal(parsed().length, 1);
});

test('a dispatched helper\'s tool waiting for approval is told, then its answer; its end is not (ADAM_RESULT says that)', async () => {
  const { made, parsed } = setup({ dispatches: { r: { dispatchId: 'd1', assignment: 'Find the retry limit' } } });
  made.observe({ type: 'session.tool', payload: { runId: 'r', event: 'started', toolCallId: 'k', tool: 'Write a file' } });
  made.observe({ type: 'session.tool', payload: { runId: 'r', event: 'waiting', toolCallId: 'k', title: 'Write notes.md' } });
  await delay(30);
  made.observe({ type: 'session.tool', payload: { runId: 'r', event: 'approved', toolCallId: 'k' } });
  made.observe({ type: 'session.ended', payload: { runId: 'r', outcome: 'completed' } });
  made.observe({ type: 'session.tool', payload: { runId: 'other', event: 'waiting', toolCallId: 'x' } });
  await delay(30);
  const notes = parsed();
  assert.deepEqual(notes.map(([kind, note]) => kind + ':' + note.state), ['ADAM_SESSION:waiting', 'ADAM_SESSION:approved']);
  assert.equal(notes[0][1].dispatchId, 'd1');
  assert.equal(notes[0][1].asks, 'Write notes.md');
  assert.match(notes[0][1].note, /Only the user can approve it/);
});

test('a waiting answered at once is one note; a session on a followed host is told waiting and ended; no call, no note', async () => {
  const { made, parsed, setActive } = setup();
  made.observe({ type: 'session.started', payload: { runId: 'lab:a', host: 'lab', title: 'Fix the retry policy' } });
  made.observe({ type: 'session.tool', payload: { runId: 'lab:a', host: 'lab', event: 'waiting', toolCallId: 'k', title: 'Run make' } });
  made.observe({ type: 'session.tool', payload: { runId: 'lab:a', host: 'lab', event: 'approved', toolCallId: 'k' } });
  await delay(30);
  made.observe({ type: 'session.ended', payload: { runId: 'lab:a', host: 'lab', outcome: 'failed', error: 'The provider stopped' } });
  await delay(30);
  setActive(false);
  made.observe({ type: 'session.tool', payload: { runId: 'lab:a', host: 'lab', event: 'waiting', toolCallId: 'k2' } });
  await delay(30);
  const notes = parsed();
  assert.deepEqual(notes.map(([, note]) => note.state), ['approved', 'failed']);
  assert.equal(notes[1][1].host, 'lab');
  assert.equal(notes[1][1].title, 'Fix the retry policy');
  assert.equal(notes[1][1].error, 'The provider stopped');
});

test('blocks the user moved by hand are told with where they stand now; typing, and what a helper moved, are not', async () => {
  const { made, parsed, doc } = setup();
  doc.pages = [{ id: 'p1' }, { id: 'p2' }];
  doc.blocks.push({ id: 't', kind: 'paragraph', node: 'n.text', runs: [{ text: 'The plan for Tuesday', marks: [] }] });
  doc.nodes = [{ id: 'n.text', type: 'text', page: 'p2', x: -0.41234, y: 0.1, width: 0.3, height: 0.2 }, { id: 'panel.w', type: 'widget', page: 'p1', x: 0, y: 0, width: 0.3, height: 0.25 }, { id: 'n.still', type: 'text', page: 'p1', x: 0, y: 0.3, width: 0.2, height: 0.1 }];
  // Two saves of one drag, and a block that made way: one note. A save that also changed a block
  // (typing, which makes blocks grow) and a helper's own move are not told.
  made.observe({ type: 'canvas.updated', payload: { revision: 2, by: { kind: 'user' }, moved: { nodes: ['n.text'] } } });
  made.observe({ type: 'canvas.updated', payload: { revision: 3, by: { kind: 'user' }, moved: { nodes: ['n.text', 'panel.w'] } } });
  made.observe({ type: 'canvas.updated', payload: { revision: 4, by: { kind: 'user' }, changed: { blocks: ['t'], panels: [], nodes: [] }, moved: { nodes: ['n.still'] } } });
  made.observe({ type: 'canvas.updated', payload: { revision: 5, by: { kind: 'worker', runId: 'r' }, moved: { nodes: ['n.still'] } } });
  await delay(60);
  assert.equal(parsed().length, 1);
  const [[word, note]] = parsed();
  assert.equal(word, 'ADAM_PAGE');
  assert.equal(note.by, 'user');
  assert.deepEqual(note.moved, [
    { node: 'n.text', type: 'text', page: 2, x: -0.412, y: 0.1, width: 0.3, height: 0.2, text: 'The plan for Tuesday' },
    { node: 'panel.w', type: 'widget', page: 1, x: 0, y: 0, width: 0.3, height: 0.25, text: 'Retries' },
  ]);
  assert.match(note.note, /moved or sized these blocks of the page by hand/);
});
