import test from 'node:test';
import { rect, circle, em, V, stock, base, extra, run, write, carve, at, each, edgeDist, G, parse, estimate, fitArcs, Sim, assert } from './lib/helpers.js';

test('v-carve depth matches the inscribed circle and corners are sharp', () => {
  const shape = [rect(40, 40, 60, 10)];
  const s = carve(write(run({ type: 'vcarve', tool: V, depth: 0, doc: 20 }, shape)), 3000000), tan = Math.tan(Math.PI / 6);
  assert.ok(Math.abs(at(s, 70, 45) + 5 / tan) < 0.35, at(s, 70, 45));
  each(s, (x, y, z) => {
    const isIn = G.pointInPoly(x, y, shape[0]), d = edgeDist(shape, x, y);
    if (d > 0.4) assert.ok(Math.abs(z - (isIn ? -d / tan : 0)) < 0.45, `${x},${y}: ${z} want ${isIn ? -d / tan : 0}`);
  });
});
/** Exact distance to the outline of a rectangle. */
const rectDist = (x, y, rx, ry, w, h) => {
  const dx = Math.max(rx - x, x - rx - w), dy = Math.max(ry - y, y - ry - h);
  return dx <= 0 && dy <= 0 ? -Math.max(dx, dy) : Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
};
test('v-carve with a flat floor and clearing bit', () => {
  const shape = [rect(20, 20, 100, 70), circle(70, 55, 15)];
  for (const clearTool of [null, em(6)]) {
    const s = carve(write(run({ type: 'vcarve', tool: V, depth: 3, doc: 3, stepover: 0.025, clearTool }, shape)), 2000000), tan = Math.tan(Math.PI / 6), inn = G.insideIndex(shape);
    each(s, (x, y, z) => {
      const d = Math.min(Math.abs(Math.hypot(x - 70, y - 55) - 15), rectDist(x, y, 20, 20, 100, 70));
      if (d > 0.4) { const w = inn(x, y) ? -Math.min(3, d / tan) : 0; assert.ok(Math.abs(z - w) < 0.45, `${!!clearTool} ${x},${y}: ${z} want ${w}`); }
    });
  }
});
