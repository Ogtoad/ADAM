// The voice's long results with the real workspace and no window: a result too long to hand over
// comes back in parts that add up to the whole, is kept in a file that can be searched and read
// around a hit, and an outline and a page are read by reference. (The rule itself:
// agents/helpers/results.test.cjs. The search bar over the same text: the real-app check's
// search-bar part.)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { openWorkspace } = require('../test/headless.cjs');

// A result that came in parts, read to its end.
async function whole(workspace, first) {
  let text = first.part;
  for (let next = first.next; next !== null;) {
    const more = await workspace.callAsVoice('result.read', { resultId: first.resultId, offset: next });
    text += more.part;
    next = more.next;
  }
  return text;
}

test('a long result reaches the voice in parts that add up, is searched and read around a hit, and an outline and a page are read by reference', async (t) => {
  const workspace = await openWorkspace(t);
  const long = Array.from({ length: 60 }, (_, index) => '## Section ' + index + '\n\n' + 'Lorem ipsum dolor sit amet. '.repeat(12)).join('\n\n');
  // A write puts in what fits on a page and hands back the rest: written on, on the next pages.
  for (let rest = long; rest;) rest = (await workspace.call('canvas.write', { markdown: rest })).notWritten?.markdown ?? '';
  const layout = await workspace.callAsVoice('canvas.overview', {});
  assert.equal(layout.partial, true);
  const text = await whole(workspace, layout);
  assert.equal(text.length, layout.totalChars);
  assert.equal(JSON.parse(text).pages.flatMap((page) => page.nodes.flatMap((node) => node.blocks ?? [])).filter((block) => block.kind === 'heading2').length, 60, 'the parts add up to the whole result');
  assert.deepEqual(JSON.parse(fs.readFileSync(layout.file, 'utf8')), JSON.parse(text), 'the whole result is in a file');
  const hits = await workspace.callAsVoice('result.search', { resultId: layout.resultId, pattern: 'Section 41' });
  assert.equal(hits.matchingLines, 1);
  const near = await workspace.callAsVoice('result.read', { resultId: layout.resultId, fromLine: hits.matches[0].line, lines: 1 });
  assert(near.part.includes('Section 41'));
  // In a book of one chapter the outline fits whole.
  const outline = await workspace.callAsVoice('canvas.search', { kinds: ['heading2'], chapter: 1 });
  assert.equal(outline.partial, undefined, 'the outline alone fits');
  assert.equal(outline.results.length, 60);
  const pageRef = await workspace.callAsVoice('content.read', { ref: { kind: 'page', number: 1 } });
  assert((pageRef.partial ? pageRef.part : JSON.stringify(pageRef)).replace(/\s/g, '').includes('"number":1'), 'a page can be read by reference');
  await assert.rejects(workspace.callAsVoice('content.read', { ref: { kind: 'chapter', id: 'x' } }), /cannot read a reference of kind "chapter".*Kinds: page/);
});
