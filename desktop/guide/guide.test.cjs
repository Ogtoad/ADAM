const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createGuide, registerGuide, GUIDE } = require('./guide.cjs');

test('the guide lists its topics with title and summary, reads one, and names the topics when asked for one it lacks', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-guide-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  fs.writeFileSync(path.join(dir, 'widgets.md'), '# Widgets\nHow to make and change a widget.\n\n## Create\n…\n');
  fs.writeFileSync(path.join(dir, 'index.md'), '# Guide\n\n## Topics\n');
  fs.writeFileSync(path.join(dir, 'Not A Topic.md'), '# no\n');
  const guide = createGuide({ dir });
  assert.deepEqual(guide.list(), [{ topic: 'index', title: 'Guide', summary: '' }, { topic: 'widgets', title: 'Widgets', summary: 'How to make and change a widget.' }]);
  assert.match(guide.read('widgets').markdown, /## Create/);
  assert.throws(() => guide.read('../secrets'), { code: 'UNKNOWN_TOPIC' });
  assert.throws(() => guide.read('themes'), /Topics: index, widgets/);
});

test('the guide that ships has an index and a tutorial, and every topic has a title and a summary', () => {
  const commands = new Map();
  registerGuide({ add: (name, _fields, _required, fn) => commands.set(name, fn) });
  const { topics } = commands.get('guide.list')({});
  assert.ok(fs.existsSync(GUIDE), 'desktop/guide exists');
  for (const name of ['index', 'tutorial']) assert.ok(topics.some((item) => item.topic === name), name + ' is a topic');
  for (const item of topics) assert.ok(item.title && (item.summary || item.topic === 'index'), item.topic + ' has a title and a summary');
});
