import test from 'node:test';
import assert from 'node:assert/strict';
import { wheelTurner, wheelIsTaken, wheelPixels } from './page-wheel.mjs';

test('one mouse notch turns one page, either way', () => {
  const feed = wheelTurner();
  assert.equal(feed(100, 0), 1);
  assert.equal(feed(-100, 1000), -1);
  assert.equal(feed(120, 2000), 1);
});

test('a trackpad swipe turns one page: small deltas add up, and its inertia turns no more', () => {
  const feed = wheelTurner();
  const turns = [];
  for (let n = 0; n < 60; n++) turns.push(feed(12, n * 16));   // about a second of movement
  assert.ok(turns.filter(Boolean).every(turn => turn === 1));
  assert.ok(turns.filter(Boolean).length <= 3, 'a long swipe turns a page about every third of a second, not every frame');
  const swipe = wheelTurner();
  const short = [];
  for (let n = 0; n < 20; n++) short.push(swipe(10, n * 16));   // 200 pixels in a third of a second
  assert.deepEqual(short.filter(Boolean), [1]);
});

test('movement that stops short of a notch is dropped after a pause or a change of direction', () => {
  const feed = wheelTurner();
  assert.equal(feed(60, 0), 0);
  assert.equal(feed(60, 1000), 0, 'a second later it starts again');
  assert.equal(feed(-60, 1010), 0, 'the other way starts again too');
  assert.equal(feed(-60, 1020), -1);
});

test('line and page units are read as pixels', () => {
  assert.equal(wheelPixels({ deltaMode: 0, deltaY: 100 }), 100);
  assert.equal(wheelPixels({ deltaMode: 1, deltaY: 3 }), 99);
  assert.equal(wheelPixels({ deltaMode: 2, deltaY: 1 }), 400);
});

test('the wheel is taken where something under the pointer scrolls or owns it', () => {
  const el = (name, parent, extra = {}) => ({ nodeType: 1, name, parentElement: parent, matches: selector => selector === extra.is, ...extra });
  const root = el('canvas', el('main', null));
  const column = el('column', root);
  const panel = el('panel', column);
  const body = el('body', panel, { scrolling: true });
  const row = el('row', body);
  const terminal = el('terminal', panel, { is: '.terminal-surface' });
  const scrolls = element => Boolean(element.scrolling);
  const owns = '.terminal-surface';
  assert.equal(wheelIsTaken(column, root, { scrolls, owns }), false, 'plain page');
  assert.equal(wheelIsTaken(row, root, { scrolls, owns }), true, 'inside a scrolling body');
  assert.equal(wheelIsTaken(terminal, root, { scrolls, owns }), true, 'a terminal');
  assert.equal(wheelIsTaken({ nodeType: 3, parentElement: column }, root, { scrolls, owns }), false, 'a text node on the page');
});
