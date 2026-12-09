import test from 'node:test';
import assert from 'node:assert/strict';
import { atEnd, follower, voiceShape, voiceSize } from './voice-log.mjs';

// A stand-in for the log element: a list of line heights in a box of fixed height.
function view(height, lines = []) {
  const box = { lines, clientHeight: height, top: 0 };
  return Object.defineProperties(box, {
    scrollHeight: { get: () => Math.max(box.clientHeight, box.lines.reduce((a, b) => a + b, 0)) },
    scrollTop: { get: () => box.top, set: value => { box.top = Math.max(0, Math.min(value, box.scrollHeight - box.clientHeight)); } },
  });
}

test('the widget is sized by the window and the log hangs below the circle', () => {
  assert.equal(voiceSize(800), 168);
  assert.equal(voiceSize(1200), 180);
  assert.equal(voiceSize(3000), 204);
  const compact = voiceShape(200);
  assert.ok(compact.tail > 100, 'the compact log reaches well below the circle');
  assert.ok(compact.tailWidth < 200 && compact.logTop > 100 && compact.logTop < 140);
  const expanded = voiceShape(200, { expanded: true });
  assert.ok(expanded.tail > 3 * compact.tail && expanded.tailWidth > compact.tailWidth && expanded.tailWidth < 200, 'expanded, the stem widens but the head keeps its shoulders');
  // Expanded, the tail gives way to the room there is, but never shrinks below the compact one.
  assert.equal(voiceShape(200, { expanded: true, room: 500 }).tail, 300);
  assert.equal(voiceShape(200, { expanded: true, room: 250 }).tail, compact.tail);
  // With the log hidden the widget is the circle alone.
  assert.equal(voiceShape(200, { show: 'none', expanded: true }).tail, 0);
});

test('the log follows new lines until the reader scrolls back', () => {
  const box = view(100, [20, 20, 20, 20, 20, 20]);
  const changes = [];
  const follow = follower(box, change => changes.push(change), 10);
  box.lines.push(20, 20);
  follow.added(2);
  assert.equal(box.scrollTop, 60, 'following: the newest lines are in view');
  assert.ok(atEnd(box));
  // The reader scrolls back; new lines no longer move the view.
  box.scrollTop = 0;
  follow.scrolled();
  assert.equal(follow.following, false);
  box.lines.push(20, 20, 20);
  follow.added(3);
  assert.equal(box.scrollTop, 0);
  assert.equal(follow.unseen, 3);
  // Old lines dropped from the top keep the reader's place.
  box.scrollTop = 40;
  follow.scrolled();
  box.lines.shift();
  follow.removedAbove(20);
  assert.equal(box.scrollTop, 20);
  // The count of unseen lines never passes what the log keeps.
  follow.added(50);
  assert.equal(follow.unseen, 10);
  // Back at the end, it follows again and the count clears.
  box.scrollTop = box.scrollHeight;
  follow.scrolled();
  assert.equal(follow.following, true);
  assert.equal(follow.unseen, 0);
  assert.deepEqual(changes.at(-1), { following: true, unseen: 0 });
  // Jumping to the end from anywhere follows too.
  box.scrollTop = 0;
  follow.scrolled();
  follow.toEnd();
  assert.ok(atEnd(box) && follow.following);
  // A resize while following keeps the end in view.
  box.clientHeight = 60;
  follow.settle();
  assert.ok(atEnd(box, 0));
});

