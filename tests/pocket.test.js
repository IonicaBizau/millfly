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

test('a deep pocket is cut without leaving it between layers', () => {
  for (const shape of [circle(100, 75, 4, 90), rect(40, 40, 60, 30), circle(100, 75, 30, 120)]) {
    const res = run({ type: 'pocket', tool: em(3.175), depth: 9, doc: 1.5 }, [shape]), g = write(res)[0].gcode, b = G.bounds([shape]);
    assert.equal((g.match(/^G0Z(5|2)$/gm) || []).length, 2, 'lifts out only at the start and the end');
    each(carve(write(res), 200000), (x, y, z) => {
      if (x < b.x0 - 1 || x > b.x1 + 1 || y < b.y0 - 1 || y > b.y1 + 1) { assert.equal(z, 0); return; }
      const d = edgeDist([shape], x, y), isIn = G.pointInPoly(x, y, shape);
      if (isIn && d > 1.7) assert.ok(Math.abs(z + 9) < 0.01, `floor ${x},${y}: ${z}`); else if (!isIn && d > 0.3) assert.equal(z, 0);
    });
  }
  const two = [rect(30, 30, 70, 50), rect(60, 50, 10, 10)], res = run({ type: 'pocket', tool: em(3.175), depth: 6, doc: 1.5 }, two); // an island: fast crossings go round it or over it, never through
  each(carve(write(res), 200000), (x, y, z) => { if (x > 60.4 && x < 69.6 && y > 50.4 && y < 59.6) assert.equal(z, 0, 'the island is untouched'); });
  assert.ok(res.sections[0].cuts.some((c) => c.pts.some((p) => p[3])), 'some crossings stay in the pocket');
});
