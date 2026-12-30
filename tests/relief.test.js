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

test('level ground: the roughing bit finishes it, finishing leaves it out, and the result is the same shape', () => {
  const plate = [rect(20, 20, 120, 100)], dome = [circle(80, 70, 22)], ball = { id: 'b', name: 'ball', kind: 'ball', d: 3 };
  const models = [{ kind: 'body', polys: plate, bounds: G.bounds(plate), base: 8, height: 2, profile: 'flat', combine: 'max' }, { kind: 'body', polys: dome, bounds: G.bounds(dome), base: 6, height: 6, profile: 'dome', combine: 'max' }];
  const rough = { ...base, type: 'rough3d', tool: em(6), doc: 2, allowance: 0.4, area: 'model' }, fin = { ...base, type: 'finish3d', tool: ball, stepover: 0.12, dir: 'x', area: 'model', feed: 1200 };
  const a = extra(rough, models), old = extra({ ...rough, flats: false }, models), f = extra({ ...fin, floorBy: { tool: em(6), allowance: 0.4, doc: 2 } }, models), all = extra(fin, models);
  const len = (r) => r.sections[0].cuts.reduce((s, c) => s + c.pts.reduce((q, p, i) => q + (i && !p[3] ? Math.hypot(p[0] - c.pts[i - 1][0], p[1] - c.pts[i - 1][1]) : 0), 0), 0);
  assert.ok(len(f) < len(all) * 0.55, `finishing is much shorter: ${len(f).toFixed(0)} of ${len(all).toFixed(0)} mm`);
  const far = (x, y) => x > 24 && x < 136 && y > 24 && y < 116 && Math.hypot(x - 80, y - 70) > 22 + 3 + 1; // plate, away from its edge and from the dome
  each(carve(write(a), 500000), (x, y, z) => { if (far(x, y)) assert.ok(Math.abs(z + 6) < 0.01, `floor after roughing ${x},${y}: ${z}`); });
  each(carve(write(old), 500000), (x, y, z) => { if (far(x, y)) assert.ok(z > -6 + 0.3, 'switched off, roughing leaves the floor for finishing'); });
  const s = carve(write({ sections: a.sections.concat(f.sections) }), 500000), want = (x, y) => { const u = Math.hypot(x - 80, y - 70) / 22; return u < 1 ? Math.max(-6, -6 + 6 * Math.sqrt(1 - u * u)) : -6; };
  each(s, (x, y, z) => { if (x > 24 && x < 136 && y > 24 && y < 116 && Math.abs(Math.hypot(x - 80, y - 70) - 22) > 1) assert.ok(Math.abs(z - want(x, y)) < 0.25, `finished ${x},${y}: ${z} for ${want(x, y)}`); });
  assert.ok(f.sections[0].cuts.length <= 3, 'the rows over the dome stay one cut');
});
test('finishing skips the untouched top of the material', () => {
  const plate = [rect(20, 20, 120, 100)], dip = [circle(80, 70, 20)], ball = { id: 'b', name: 'ball', kind: 'ball', d: 3 };
  const models = [{ kind: 'body', polys: plate, bounds: G.bounds(plate), base: 0, height: 0.05, profile: 'flat', combine: 'max' }, { kind: 'body', polys: dip, bounds: G.bounds(dip), base: 0, height: 5, profile: 'dome', combine: 'sub' }];
  const f = extra({ ...base, type: 'finish3d', tool: ball, stepover: 0.12, dir: 'x', area: 'model', feed: 1200 }, models), pts = f.sections[0].cuts.flatMap((c) => c.pts.filter((p) => !p[3]));
  assert.ok(pts.length > 100 && pts.every((p) => Math.hypot(p[0] - 80, p[1] - 70) < 20 + 12 + 1), 'no rows far from the hollow');
  carve(write(f), 400000);
});
