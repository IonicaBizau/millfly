import test from 'node:test';
import { rect, circle, em, V, stock, base, extra, run, write, carve, at, each, edgeDist, G, parse, estimate, fitArcs, Sim, assert } from './lib/helpers.js';

test('profile leaves the part at size, holds tabs, and never exceeds the depth of cut', () => {
  const shape = [rect(40, 40, 80, 50), circle(80, 65, 10)];
  const res = run({ type: 'profile', side: 'outside', tool: em(6), depth: 12, tabs: true, tabCount: 4, tabWidth: 6, tabHeight: 3 }, shape);
  const s = carve(write(res)), inn = G.insideIndex(shape);
  let tabs = 0, through = 0;
  each(s, (x, y, z) => {
    if (inn(x, y) && z !== 0) assert.ok(edgeDist(shape, x, y) <= 0.4);
    if (inn(x, y) || x < 35 || x > 125 || y < 35 || y > 95) return;
    const d = edgeDist(shape, x, y);
    if (!inn(x, y) && Math.abs(d - 3) < 0.3) { if (z > -11.9) { tabs++; assert.ok(z <= -8.9); } else through++; }
  });
  assert.ok(tabs > 20 && through > tabs * 3, `${tabs} ${through}`);
  // inner hole is cut before the outline
  const g = parse(write(res)[0].gcode), first = [...g.K.keys()].find((i) => g.K[i] && g.P[i * 3 + 5] < -0.1);
  assert.ok(Math.hypot(g.P[first * 3 + 3] - 80, g.P[first * 3 + 4] - 65) < 10);
  // chip load: material removed under the tool centre per move stays within one step down
  const sim = new Sim(200, 150, 12, 600000); sim.setTool(em(6));
  for (let i = 0; i < g.n; i++) { const j = i * 3; if (g.K[i] && g.P[j + 5] < 0) assert.ok(at(sim, g.P[j + 3], g.P[j + 4]) - g.P[j + 5] < 2.1, 'too deep a bite'); sim.cut(g.P[j], g.P[j + 1], g.P[j + 2], g.P[j + 3], g.P[j + 4], g.P[j + 5]); }
});
test('profile with finishing allowance reaches the exact wall', () => {
  const shape = [rect(40, 40, 80, 50)];
  const s = carve(write(run({ type: 'profile', side: 'inside', tool: em(6), allowance: 0.3, depth: 5 }, shape)));
  assert.ok(at(s, 40.4, 65) < -4.9 && at(s, 39.6, 65) === 0);
});
test('dogbones reach square corners', () => {
  const shape = [rect(40, 40, 40, 30)];
  const s = carve(write(run({ type: 'profile', side: 'inside', tool: em(6), dogbones: true }, shape)), 2000000);
  assert.ok(at(s, 40.3, 40.3) < -5.9);
});
