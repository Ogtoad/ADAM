// What a linked file or folder is called in the menu and the notices.
import test from 'node:test';
import assert from 'node:assert/strict';
import { linkName } from './context-links.mjs';

test('a link is named by its path in the workspace, or the last part of its path', () => {
  assert.equal(linkName({ relative: 'notes/plan.md', path: '/home/u/work/notes/plan.md' }), 'notes/plan.md');
  assert.equal(linkName({ relative: '.', path: '/home/u/work/' }), 'work');
  assert.equal(linkName({ path: '/srv/data/report.pdf' }), 'report.pdf');
  assert.equal(linkName({ path: 'C:\\Users\\u\\Documents\\report.pdf' }), 'report.pdf');
  assert.equal(linkName({ relative: '.', path: 'D:\\work\\' }), 'work');
});
