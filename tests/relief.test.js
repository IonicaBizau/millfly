import test from 'node:test';
import { rect, circle, em, V, stock, base, extra, run, write, carve, at, each, edgeDist, G, parse, estimate, fitArcs, Sim, assert } from './lib/helpers.js';

test('3D dome: rough then finish follows the surface without gouging', () => {
  const polys = [circle(60, 60, 30)];
  const m = { kind: 'body', polys, bounds: G.bounds(polys), base: 8, height: 8, profile: 'dome', combine: 'max' };
  const ball = { id: 'b', name: 'ball', kind: 'ball', d: 3 };
  for (const area of ['model', 'box']) {
    const a = extra({ ...base, type: 'rough3d', tool: em(6), allowance: 0.4, area }, [m]);
    const f = extra({ ...base, type: 'finish3d', tool: ball, stepover: 0.12, dir: 'x', area }, [m]);
    const rs = carve(write(a), 500000);
    const want = (x, y) => { const u = Math.hypot(x - 60, y - 60) / 30; return -8 + 8 * Math.sqrt(Math.max(0, 1 - u * u)); };
    each(rs, (x, y, z) => { if (Math.hypot(x - 60, y - 60) < 28) assert.ok(z >= Math.min(0, want(x, y) + 0.1) - 1e-3, `rough gouge ${x},${y} ${z} ${want(x, y)}`); });
    const s = carve(write({ sections: a.sections.concat(f.sections) }), 500000);
    each(s, (x, y, z) => { if (Math.hypot(x - 60, y - 60) < 26) assert.ok(Math.abs(z - want(x, y)) < 0.3, `finish ${x},${y} ${z} ${want(x, y)}`); });
  }
});
