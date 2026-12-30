import test from 'node:test';
import assert from 'node:assert/strict';
import { due, dueAfterCut, DAY } from '../web/js/ui/donate.js';

test('donation: asks the first time, then waits, and stops for people who donated', () => {
  const now = 1e12;
  assert.ok(due(undefined, now)); assert.ok(!due({ next: now + DAY }, now)); assert.ok(due({ next: now + DAY }, now + DAY)); assert.ok(!due({ next: 0, done: true }, now));
});
test('donation after a cut: every time, until it is switched off or someone gave', () => {
  const now = 1e12;
  assert.ok(dueAfterCut(undefined, now)); assert.ok(dueAfterCut({ next: now + DAY }, now), 'the daily limit is for saving G-code only'); assert.ok(dueAfterCut({ done: true }, now));
  assert.ok(!dueAfterCut({ off: true }, now)); assert.ok(!dueAfterCut({ rest: now + DAY }, now)); assert.ok(dueAfterCut({ rest: now + DAY }, now + DAY));
});
