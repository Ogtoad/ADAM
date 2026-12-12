const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMailbox } = require('./mailbox.cjs');
const { folderFiles } = require('../../books/librorum-file.cjs');

// The mark before a message's flags, as mail programs write it on this system: a colon cannot be
// in a Windows file name.
const INFO = require('../../runtime/platform.cjs').current.windows ? ';2,' : ':2,';

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-mailbox-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const folder = path.join(dir, 'Maildir');
  for (const name of ['cur', 'new']) fs.mkdirSync(path.join(folder, name), { recursive: true });
  const put = (where, name, subject, body = 'Hello there.') => fs.writeFileSync(path.join(folder, where, name), 'From: Ada <ada@example.com>\r\nSubject: ' + subject + '\r\n\r\n' + body + '\r\n');
  return { dir, folder, put, store: folderFiles(path.join(dir, 'book-mail')) };
}

test('mail found in the folder is taken into the book and read from there', async (t) => {
  const { folder, put, store } = setup(t);
  put('new', '1700000000.a.host', 'First');
  put('cur', '1700000001.b.host' + INFO + 'S', 'Second', 'Two paragraphs.\r\n\r\nThe second.');
  const mailbox = createMailbox({ folder, store });
  const rows = await mailbox.readMail();
  assert.deepEqual(rows.map((row) => [row.subject, row.sender, row.unread]).sort(), [['First', 'Ada <ada@example.com>', true], ['Second', 'Ada <ada@example.com>', false]]);
  assert.equal(store.list().filter((item) => item.path.endsWith('.eml')).length, 2, 'both messages are kept in the book');
  const second = rows.find((row) => row.subject === 'Second');
  assert.match(await mailbox.readMailBody(second.body), /Two paragraphs\.\s+The second\./);
  // The folder goes away (moved, renamed, emptied): the mail is still in the book.
  fs.rmSync(folder, { recursive: true });
  assert.equal((await mailbox.readMail()).length, 2);
  assert.match(await mailbox.readMailBody(second.body), /Two paragraphs/);
  // And at the next start, with no folder at all.
  const later = createMailbox({ store });
  assert.deepEqual((await later.readMail()).map((row) => row.subject).sort(), ['First', 'Second']);
  assert.equal(later.count(), 2);
  await assert.rejects(later.readMailBody({ id: second.id, revision: 'other' }), /revision unavailable/);
});

test('a message read elsewhere is marked read; a new one is added without taking the others again', async (t) => {
  const { folder, put, store } = setup(t);
  put('new', '1700000000.a.host', 'First');
  const mailbox = createMailbox({ folder, store });
  const [first] = await mailbox.readMail();
  assert.equal(first.unread, true);
  fs.renameSync(path.join(folder, 'new', '1700000000.a.host'), path.join(folder, 'cur', '1700000000.a.host' + INFO + 'S'));
  put('new', '1700000002.c.host', 'Third');
  const rows = await mailbox.readMail();
  assert.deepEqual(rows.map((row) => [row.subject, row.unread]).sort(), [['First', false], ['Third', true]]);
  assert.equal(rows.find((row) => row.subject === 'First').id, first.id, 'the same message, not a second copy');
});

test('consume: a message taken into the book leaves the folder', async (t) => {
  const { folder, put, store } = setup(t);
  put('new', '1700000000.a.host', 'First');
  const mailbox = createMailbox({ folder, store, consume: true });
  assert.equal((await mailbox.readMail()).length, 1);
  assert.deepEqual([fs.readdirSync(path.join(folder, 'new')), fs.readdirSync(path.join(folder, 'cur'))], [[], []]);
  assert.equal((await mailbox.readMail()).length, 1, 'still in the book');
});
