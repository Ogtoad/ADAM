import test from 'node:test';
import assert from 'node:assert/strict';
import { webAddress } from './address.mjs';

test('an address typed without a scheme gets one', () => {
  assert.equal(webAddress('example.com'), 'https://example.com/');
  assert.equal(webAddress('  youtube.com/watch?v=1 '), 'https://youtube.com/watch?v=1');
  assert.equal(webAddress('example.com:8443/a#b'), 'https://example.com:8443/a#b');
});

test("this computer's own servers open over http", () => {
  assert.equal(webAddress('localhost:3000/login'), 'http://localhost:3000/login');
  assert.equal(webAddress('127.0.0.1:37871/login'), 'http://127.0.0.1:37871/login');
  assert.equal(webAddress('[::1]:8080'), 'http://[::1]:8080/');
  assert.equal(webAddress('app.localhost'), 'http://app.localhost/');
});

test('a full address is kept', () => {
  assert.equal(webAddress('http://example.com/x'), 'http://example.com/x');
  assert.equal(webAddress('HTTPS://Example.com'), 'https://example.com/');
  assert.equal(webAddress('https://localhost:1/'), 'https://localhost:1/');
});

test('what is not a web address is refused by name', () => {
  for (const bad of ['', '   ', 'two words', 'file:///etc/passwd', 'ftp://example.com', 'https://user:pw@example.com', 'https://', '://x'])
    assert.throws(() => webAddress(bad), { code: 'NOT_A_WEB_ADDRESS' }, bad);
});
