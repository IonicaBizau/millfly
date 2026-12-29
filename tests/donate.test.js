import test from 'node:test';
import assert from 'node:assert/strict';
import { due, DAY } from '../web/js/ui/donate.js';

test('donation: asks the first time, then waits, and stops for people who donated', () => {
  const now = 1e12;
  assert.ok(due(undefined, now)); assert.ok(!due({ next: now + DAY }, now)); assert.ok(due({ next: now + DAY }, now + DAY)); assert.ok(!due({ next: 0, done: true }, now));
});
