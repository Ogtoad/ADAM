// Sealing a book with its password. Node's own crypto only: scrypt turns the password into a
// 256-bit key, and AES-256-GCM encrypts the book and authenticates it, so a wrong password or a
// changed byte fails the tag check and yields nothing at all.
//
// A sealed file is
//   MAGIC (18 bytes) | header length (uint32 BE) | header (JSON) | IV (12) | tag (16) | ciphertext
// The header holds what is needed to derive the key again (the KDF, its parameters and a random
// salt) and what the app shows of a locked book: { book: { id, title, format } },
// the book's id, its title and the book file format sealed inside (see librorum-file.cjs). It is not
// secret, but it is authenticated: the whole prefix is the cipher's additional data, so a header
// that was tampered with (weaker scrypt cost, other salt, another title) fails too.
// The header's version is 2; no other is read.
const crypto = require('node:crypto');

const MAGIC = Buffer.from('HARNESS-LIBRORUM\u0000\u0001', 'latin1');
const HEADER_VERSION = 2;
const isSealed = (bytes) => Buffer.isBuffer(bytes) && bytes.subarray(0, MAGIC.length).equals(MAGIC);
const KEY_BYTES = 32;
// About a quarter of a second and 64 MiB on a laptop: slow to guess, quick enough to unlock.
const DEFAULT_KDF = { N: 2 ** 16, r: 8, p: 1 };

const scrypt = (password, salt, { N, r, p }) => new Promise((resolve, reject) =>
  crypto.scrypt(Buffer.from(String(password).normalize('NFC'), 'utf8'), salt, KEY_BYTES,
    { N, r, p, maxmem: 256 * N * r + 1024 * 1024 }, (error, key) => (error ? reject(error) : resolve(key))));

function checkPassword(password) {
  if (typeof password !== 'string' || !password.length) throw Error('Give a password');
  if (password.length > 1024) throw Error('The password is longer than 1024 characters');
}

// A new key from a password, with a fresh salt. kdf: scrypt cost, lowered only in tests.
// book: { id, title, format } for the plaintext header.
async function newKey(password, kdf = DEFAULT_KDF, book) {
  checkPassword(password);
  if (!book || typeof book.title !== 'string') throw Error('newKey: give the book ({ id, title, format }) for the header');
  const params = { N: kdf.N, r: kdf.r, p: kdf.p };
  const salt = crypto.randomBytes(16);
  return { key: await scrypt(password, salt, params), header: { v: HEADER_VERSION, cipher: 'aes-256-gcm', kdf: { name: 'scrypt', ...params, salt: salt.toString('base64') },
    book: { id: String(book.id), title: String(book.title).slice(0, 200), format: book.format } } };
}

function parse(sealed) {
  const fail = () => { throw Error('This is not a sealed Adam book, or the file is damaged'); };
  if (!isSealed(sealed) || sealed.length < MAGIC.length + 4 + 28) fail();
  const length = sealed.readUInt32BE(MAGIC.length);
  const start = MAGIC.length + 4;
  if (length > 8192 || sealed.length < start + length + 28) fail();
  let header;
  try { header = JSON.parse(sealed.subarray(start, start + length).toString('utf8')); } catch { fail(); }
  const { kdf } = header ?? {};
  if (header?.v !== HEADER_VERSION || typeof header.book?.title !== 'string' || header.cipher !== 'aes-256-gcm' || kdf?.name !== 'scrypt' ||
    ![kdf.N, kdf.r, kdf.p].every(Number.isSafeInteger) || kdf.N < 2 || kdf.N > 2 ** 22 || kdf.r > 64 || kdf.p > 16) fail();
  const body = start + length;
  return { header, aad: sealed.subarray(0, body), iv: sealed.subarray(body, body + 12), tag: sealed.subarray(body + 12, body + 28), data: sealed.subarray(body + 28) };
}

function seal(plain, { key, header }) {
  const head = Buffer.from(JSON.stringify(header), 'utf8');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(head.length);
  const aad = Buffer.concat([MAGIC, length, head]);
  // A fresh random IV for every write; one key seals far fewer than 2^32 versions.
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([aad, iv, cipher.getAuthTag(), data]);
}

function decrypt(parts, key) {
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, parts.iv);
    decipher.setAAD(parts.aad);
    decipher.setAuthTag(parts.tag);
    return Buffer.concat([decipher.update(parts.data), decipher.final()]);
  } catch {
    // The same answer for a wrong password and a damaged file: nothing is learned from either.
    throw Error('Wrong password');
  }
}

// Open a sealed book with its password: the plaintext and the key, to seal later writes with.
async function unseal(sealed, password) {
  checkPassword(password);
  const parts = parse(sealed);
  const { kdf } = parts.header;
  const key = await scrypt(password, Buffer.from(kdf.salt, 'base64'), kdf);
  try { return { plain: decrypt(parts, key), key, header: parts.header }; }
  catch (error) { key.fill(0); throw error; }
}

// Open with a key already derived (synchronous, so nothing can happen in between).
const unsealWithKey = (sealed, key) => decrypt(parse(sealed), key);

module.exports = { newKey, seal, unseal, unsealWithKey, isSealed, checkPassword, parse, DEFAULT_KDF, MAGIC };
