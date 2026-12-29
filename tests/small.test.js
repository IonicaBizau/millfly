import test from 'node:test';
import assert from 'node:assert/strict';
import { run, write, carve, at, each, em, rect, circle, G, stock } from './lib/helpers.js';

// carve() itself fails on a fast move through material; a fine grid is needed to see thin leftovers.
const fine = (res) => carve(write(res), 3000000), sizes = [1.05, 1.1, 1.2, 1.5, 2, 2.6, 4];
test('pockets hardly wider than the bit are cut, without fast moves into the wall', () => {
  for (const k of sizes) for (const shape of [circle(60, 60, 3 * k), rect(60 - 3 * k, 60 - 3 * k, 6 * k, 6 * k)]) for (const allowance of [0, 0.15]) {
    const s = fine(run({ type: 'pocket', tool: em(6), depth: 5, ramp: 4, allowance }, [shape]));
    assert.ok(at(s, 60, 60) < -4.99, `x${k}: middle`); assert.ok(at(s, 60 + 3 * k - 0.15, 60) < -4.99, `x${k}: reaches the wall`); assert.equal(at(s, 60 + 3 * k + 0.15, 60), 0);
  }
});
test('an outside cut with a finishing pass never crosses the part', () => {
  for (const w of [3, 7, 20, 60]) for (const tabs of [false, true]) {
    const p = rect(60, 40, w, w), s = fine(run({ type: 'profile', side: 'outside', tool: em(6), depth: 12, tabs, tabCount: 4, tabWidth: 6, tabHeight: 3, allowance: 0.3 }, [p])), inn = G.insideIndex([p]);
    each(s, (x, y, z) => { if (z < -0.01 && inn(x, y)) assert.ok(G.nearest(p, x, y).d < 0.15, `${w} mm part is cut at ${x},${y}`); });
  }
});
test('the number of tabs is the number really placed, and fragile parts are named', () => {
  const o = { type: 'profile', side: 'outside', tool: em(6), depth: stock.t, tabs: true, tabCount: 4, tabWidth: 6, tabHeight: 3 };
  assert.deepEqual(run(o, [rect(40, 40, 80, 60)]).tabs, [4]);
  const tiny = run(o, [circle(60, 60, 1)]); assert.ok(tiny.tabs[0] < 4 && tiny.warnings.some((w) => /narrower/.test(w)));
  assert.ok(run({ ...o, tabWidth: 30 }, [circle(60, 60, 5)]).warnings.some((w) => /come loose/.test(w)));
});
