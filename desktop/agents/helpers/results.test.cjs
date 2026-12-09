const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createResults } = require('./results.cjs');

test('a large result is kept whole in a file that can be searched and read in ranges', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-results-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const results = createResults({ dir, keep: 3 });
  assert.deepEqual(results.hold({ small: true }), { small: true }, 'a small result is handed over as it is');
  assert.equal(results.hold('short text'), 'short text');

  const rows = Array.from({ length: 5000 }, (_, i) => ({ id: i, name: i === 3210 ? 'Kestrel sighting' : 'row ' + i, body: 'x'.repeat(20) }));
  const handle = results.hold({ rows }, { tool: 'sources.snapshot' });
  assert.deepEqual([handle.partial, handle.tool, handle.format], [true, 'sources.snapshot', 'json']);
  assert.match(handle.resultId, /^res-[0-9a-f]{8}$/);
  assert.deepEqual(JSON.parse(fs.readFileSync(handle.file, 'utf8')), { rows }, 'the file holds the whole result');
  // POSIX modes mean nothing on Windows, where the user profile's ACL keeps these files private (platform.cjs).
  if (require('../../runtime/platform.cjs').current.posixModes) assert.equal(fs.statSync(handle.file).mode & 0o777, 0o600);
  assert(handle.part.length <= 4000 && handle.totalChars > 200000 && handle.totalLines > 20000);
  assert.match(handle.note, /result\.search .* result\.read/);

  // grep, then read around the hit.
  const found = results.search({ resultId: handle.resultId, pattern: 'kestrel', context: 1 });
  assert.equal(found.matchingLines, 1);
  assert.match(found.matches[0].text, /"name": "Kestrel sighting"/);
  assert.match(found.matches[0].before[0], /"id": 3210/);
  const around = results.read({ resultId: handle.resultId, fromLine: found.matches[0].line - 1, lines: 3 });
  assert.match(around.part, /"id": 3210,\n\s*"name": "Kestrel sighting",\n\s*"body"/);
  assert.equal(around.nextLine, found.matches[0].line + 2);
  const many = results.search({ resultId: handle.resultId, pattern: '"id": \\d+00,', regex: true, limit: 5 });
  assert.deepEqual([many.matches.length, many.matchingLines], [5, 49]);
  assert.match(many.note, /first 5 of 49/);
  assert.throws(() => results.search({ resultId: handle.resultId, pattern: '(', regex: true }), /not a valid regular expression/);
  assert.equal(results.search({ resultId: handle.resultId, pattern: '(' }).matchingLines, 0, 'plain text is not a pattern');

  // By characters, to the end.
  let text = handle.part;
  for (let next = handle.next; next !== null;) { const more = results.read({ resultId: handle.resultId, offset: next, chars: 40000 }); text += more.part; next = more.next; }
  assert.deepEqual(JSON.parse(text), { rows });

  // Text stays text; one enormous line is shown around its match.
  const log = results.hold('start\n' + 'a'.repeat(70000) + ' NEEDLE ' + 'b'.repeat(1000) + '\nend');
  assert.equal(log.format, 'text');
  const hit = results.search({ resultId: log.resultId, pattern: 'NEEDLE', ignoreCase: false }).matches[0];
  assert(hit.line === 2 && hit.text.length < 420 && hit.text.includes('NEEDLE'));

  assert.throws(() => results.read({ resultId: '../../etc/passwd' }), /Unknown result/);
  assert.throws(() => results.read({ resultId: 'res-00000000' }), /kept for a day/);
  // Only the newest few are kept.
  for (let i = 0; i < 4; i++) results.hold('y'.repeat(70000));
  assert.equal(fs.readdirSync(dir).length, 3);
  assert.throws(() => results.read({ resultId: handle.resultId }), /Unknown result/);
});

test('searching retained results respects the original owner after reopening and drops expired results', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-result-search-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let saved;
  const ownership = { read: () => structuredClone(saved), write: value => { saved = structuredClone(value); } };
  const make = () => createResults({ dir, ownership });
  const result = make();
  const worker = { kind: 'worker', runId: 'reader' };
  const mine = result.hold('result from a worker', { threshold: 1, owner: worker.runId });
  const voice = result.hold('result from a call', { threshold: 1, owner: 'voice' });
  const reopened = make();
  const ids = caller => [...reopened.searchable(caller)].map(row => row.id);
  assert.deepEqual(ids(worker), [mine.resultId]);
  assert.deepEqual(ids({ kind: 'voice' }), [voice.resultId]);
  assert.deepEqual(ids({ kind: 'worker', runId: 'other' }), []);
  assert.deepEqual(new Set(ids({ window: true })), new Set([mine.resultId, voice.resultId]));
  fs.utimesSync(mine.file, new Date(0), new Date(0));
  assert.deepEqual(ids(worker), []);
  assert.equal(reopened.mayFind(mine.resultId, worker), false);
});
