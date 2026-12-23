import test from 'node:test';
import { rect, circle, em, V, stock, base, extra, run, write, carve, at, each, edgeDist, G, parse, estimate, fitArcs, Sim, assert } from './lib/helpers.js';

test('pocket clears everything it can reach and nothing else', () => {
  for (const step of [0.2, 0.45, 0.5]) {
    const shape = [rect(20, 20, 90, 60), circle(60, 50, 12)];
    const s = carve(write(run({ type: 'pocket', tool: em(6), stepover: step }, shape)));
    const reach = G.offset(G.offset(G.union(shape), -3), 3), idx = G.insideIndex(reach), inn = G.insideIndex(shape);
    each(s, (x, y, z) => {
      const bad = (idx(x, y) && Math.abs(z + 6) >= 0.01) || (!inn(x, y) && z !== 0);
      if (bad) assert.ok(edgeDist(shape, x, y) < 0.5 || edgeDist(reach, x, y) <= 0.4, `wrong at ${x},${y}: ${z} step ${step}`);
    });
  }
});
test('pocket with a large clearing bit leaves only what the small bit cannot reach', () => {
  const shape = [rect(20, 20, 90, 60), circle(60, 50, 12), rect(112, 30, 5, 30)];
  const res = run({ type: 'pocket', tool: em(3), clearTool: em(10) }, shape);
  assert.equal(res.sections.length, 2);
  const s = carve(write(res)), reach = G.offset(G.offset(G.union(shape), -1.5), 1.5), idx = G.insideIndex(reach), inn = G.insideIndex(shape);
  each(s, (x, y, z) => {
    const bad = (idx(x, y) && z >= -5.98) || (!inn(x, y) && z !== 0);
    if (bad) assert.ok(edgeDist(shape, x, y) < 0.5 || edgeDist(reach, x, y) <= 0.4, `wrong at ${x},${y}: ${z}`);
  });
});
