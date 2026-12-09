import test from 'node:test';
import assert from 'node:assert/strict';
import { languageName, wordAt } from './spelling.mjs';

test('the word under a click, by offset', () => {
  const text = 'A teh quick fox';
  assert.deepEqual(wordAt(text, 3), { start: 2, end: 5, word: 'teh' });
  assert.deepEqual(wordAt(text, 2), { start: 2, end: 5, word: 'teh' }, 'at its first letter');
  assert.deepEqual(wordAt(text, 5), { start: 2, end: 5, word: 'teh' }, 'just after its last letter');
  assert.deepEqual(wordAt(text, 15), { start: 12, end: 15, word: 'fox' }, 'at the end of the text');
});

test('apostrophes and hyphens belong to a word only inside it', () => {
  assert.equal(wordAt("it don't matter", 5).word, "don't");
  assert.equal(wordAt('a well-known fact', 4).word, 'well-known');
  assert.equal(wordAt("'quoted'", 3).word, 'quoted');
  assert.equal(wordAt('dash - here', 5), null);
});

test('letters of any script; no word in spaces, punctuation or numbers', () => {
  assert.equal(wordAt('en räksmörgås tack', 6).word, 'räksmörgås');
  assert.equal(wordAt('a  b', 2), null);
  assert.equal(wordAt('', 0), null);
  assert.equal(wordAt('in 2026 we', 5), null);
  assert.equal(wordAt('x', 99).word, 'x');
});

test('a language code reads as a name with its code', () => {
  const names = { of: code => ({ sv: 'Swedish', 'en-GB': 'British English' })[code] ?? code };
  assert.equal(languageName('sv', names), 'Swedish (sv)');
  assert.equal(languageName('en-GB', names), 'British English (en-GB)');
  assert.equal(languageName('xx', names), 'xx');
});
