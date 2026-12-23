import { splitBits } from '../web/js/core/gcode.js';
import test from 'node:test';
import { rect, circle, em, V, stock, base, extra, run, write, carve, at, each, edgeDist, G, parse, estimate, fitArcs, Sim, assert } from './lib/helpers.js';

test('circles become true arcs and stay GRBL-legal', () => {
  const g = write(run({ type: 'profile', side: 'outside', tool: em(6) }, [circle(80, 60, 25)]))[0].gcode;
  assert.ok(/G[23]X/.test(g));
  assert.ok(g.split('\n').length < 60, g.split('\n').length + ' lines');
  let x = 0, y = 0;
  for (const l of g.split('\n')) {
    const w = Object.fromEntries([...l.replace(/\(.*\)/, '').matchAll(/([XYIJ])(-?[\d.]+)/g)].map((m) => [m[1], +m[2]])), X = w.X ?? x, Y = w.Y ?? y;
    if (w.I !== undefined || w.J !== undefined) {
      const i = w.I || 0, j = w.J || 0;
      assert.ok(Math.abs(Math.hypot(i, j) - Math.hypot(X - x - i, Y - y - j)) < 0.005, l);
    }
    x = X; y = Y;
  }
});
test('arc fitting does not round off squares', () => {
  assert.ok(fitArcs(rect(0, 0, 1, 1).concat([[0, 0]]).map((p) => [...p, 0]), 0.008).every((e) => !e.c));
});
test('drill pecks', () => {
  const g = write(run({ type: 'drill', tool: em(3), depth: 10, doc: 3 }, [circle(20, 20, 3), circle(80, 20, 3)]))[0].gcode;
  assert.equal((g.match(/G1Z/g) || []).length, 8);
});
test('time estimate is sane', () => {
  const m = parse('G21G90\nG1X100F600\nG1X0'), e = estimate(m, { accel: 200, accelZ: 100, maxX: 5000, maxY: 5000, maxZ: 1000 });
  assert.ok(e.total > 20 && e.total < 21.5, e.total);
});
test('files with bit changes are split, and each part keeps its state', () => {
  const p = splitBits('G20G90\nT1 M6 (end mill)\nM3S9000\nG0Z.2\nG1X1F20\nM6 T2\nX2\nG0Z1\nT3M06\nM5\nG0X0\nM30');
  assert.equal(p.length, 3); assert.deepEqual(p.map((q) => q.name), ['T1', 'T2', 'T3']); assert.ok(!/M0*6/.test(p.map((q) => q.gcode).join('\n')));
  assert.match(p[1].gcode, /^G20G90\nM3S9000\nG4P3\nG1F20\nG1\n/); assert.match(p[0].gcode, /M5$/);
  const a = parse(p[0].gcode), b = parse(p[1].gcode, [25.4, 0, 5.08]); assert.ok(Math.abs(a.P[a.n * 3] - 25.4) < 1e-3 && Math.abs(b.P[3] - 50.8) < 1e-3 && b.K[0] === 1);
  assert.equal(splitBits('G21\nG0X1\nG1X2F100').length, 1); assert.equal(splitBits('G21\nG0Z5\nT1M6\nG1X2F100').length, 1, 'raising the bit before the first change'); assert.equal(splitBits('M60\nM16\nG0X1\nM61\nX2').length, 1);
});
