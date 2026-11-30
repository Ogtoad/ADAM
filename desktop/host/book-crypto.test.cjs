const test = require('node:test');
const assert = require('node:assert/strict');
const { newKey, seal, unseal, isSealed, parse } = require('./book-crypto.cjs');

const kdf = { N: 2 ** 10, r: 8, p: 1 };   // cheap for tests; the app uses 2^16
const SECRET = 'Kept between these covers';
const BOOK = { id: 'b0', title: 'Test', format: 1 };

test('sealing round-trips, and a wrong password, a changed byte or a weakened header reveal nothing', async () => {
  const sealed = seal(Buffer.from(SECRET), await newKey('correct horse', kdf, BOOK));
  assert.ok(isSealed(sealed));
  assert.ok(!sealed.includes(Buffer.from(SECRET)));
  const opened = await unseal(sealed, 'correct horse');
  assert.equal(opened.plain.toString(), SECRET);
  await assert.rejects(unseal(sealed, 'correct hors'), (error) => error.message === 'Wrong password');
  const flipped = Buffer.from(sealed);
  flipped[flipped.length - 3] ^= 1;
  await assert.rejects(unseal(flipped, 'correct horse'), /^Error: Wrong password$/);
  // The header is authenticated: lowering the scrypt cost in it breaks the tag.
  const text = sealed.toString('latin1').replace('"N":1024', '"N":512 ');
  await assert.rejects(unseal(Buffer.from(text, 'latin1'), 'correct horse'), /Wrong password|not a sealed/);
  await assert.rejects(unseal(Buffer.from('nonsense'), 'x'), /not a sealed Adam book/);
  await assert.rejects(newKey('', kdf), /Give a password/);
  // Two seals of the same text differ (fresh IV), and a new key has a fresh salt.
  const key = await newKey('p', kdf, BOOK);
  await assert.rejects(newKey('p', kdf), /give the book/);
  assert.notDeepEqual(seal(Buffer.from('a'), key), seal(Buffer.from('a'), key));
  assert.notEqual((await newKey('p', kdf, BOOK)).header.kdf.salt, key.header.kdf.salt);
});

test('a sealed book file carries its id, title and format in a plaintext header that is authenticated', async () => {
  const key = await newKey('pw', kdf, { id: 'b1', title: 'Field notes', format: 1 });
  const sealed = seal(Buffer.from(SECRET), key);
  const { header } = parse(sealed);
  assert.deepEqual(header.book, { id: 'b1', title: 'Field notes', format: 1 });
  assert.ok(sealed.includes(Buffer.from('Field notes')), 'the title is readable without the password');
  // Another title in the header breaks the tag: the title shown is the one sealed.
  const renamed = Buffer.from(sealed.toString('latin1').replace('Field notes', 'Field notez'), 'latin1');
  await assert.rejects(unseal(renamed, 'pw'), /^Error: Wrong password$/);
});
