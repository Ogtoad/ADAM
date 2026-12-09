import test from 'node:test';
import assert from 'node:assert/strict';
import { settle } from './settle.mjs';

// A host that keeps one document, refuses a stale revision as a conflict, and refuses any
// document holding a line it will not take.
function host(lines = ['one']) {
  let doc = { revision: 5, lines: [...lines] };
  return {
    doc: () => doc,
    read: async () => structuredClone(doc),
    save: async (next) => {
      if (next.revision !== doc.revision) throw Error('Revision conflict. Reload current canvas.');
      if (next.lines.includes('refused')) throw Error('The host does not take this line');
      doc = { ...structuredClone(next), revision: doc.revision + 1 };
      return doc.revision;
    },
    outside(line) { doc = { ...doc, lines: [...doc.lines, line], revision: doc.revision + 1 }; },
  };
}
const add = line => document => { document.lines.push(line); return true; };

test('each waiting change is saved on its own: what the host takes is kept, what it refuses is given up', async () => {
  const h = host();
  const result = await settle({ read: h.read, save: h.save, pending: [add('two'), add('refused'), add('three')] });
  assert.deepEqual(h.doc().lines, ['one', 'two', 'three'], 'the changes around the refused one are saved');
  assert.deepEqual(result.document, h.doc(), 'the window ends with exactly the host\'s document');
  assert.equal(result.refused, 1);
  assert.match(result.reason.message, /does not take this line/);
});

test('a change saved by somebody else in between is kept, and the waiting change goes on top of it', async () => {
  const h = host();
  let first = true;
  const save = async (next) => { if (first) { first = false; h.outside('from an agent'); } return h.save(next); };
  const result = await settle({ read: h.read, save, pending: [add('mine')] });
  assert.deepEqual(h.doc().lines, ['one', 'from an agent', 'mine']);
  assert.equal(result.refused, 0);
  assert.deepEqual(result.document, h.doc());
});

test('a change that no longer applies, or throws, is counted as given up and nothing of it is saved', async () => {
  const h = host();
  const result = await settle({ read: h.read, save: h.save, pending: [() => false, () => { throw Error('its block is gone'); }, add('kept')] });
  assert.deepEqual(h.doc().lines, ['one', 'kept']);
  assert.equal(result.refused, 2);
});

test('a host that cannot be read is an error: nothing is known to be saved', async () => {
  await assert.rejects(settle({ read: async () => { throw Error('the workspace has closed'); }, save: async () => 1, pending: [add('x')] }), /workspace has closed/);
});
