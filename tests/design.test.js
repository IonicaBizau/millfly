import test from 'node:test';
import assert from 'node:assert/strict';
import { run, write, carve, each, em, V, G, stock } from './lib/helpers.js';
import { boxParts, TEMPLATES, design } from '../web/js/core/gallery.js';

test('surfacing levels everything, corners included, in one unbroken cut', () => {
  const area = [[0, 0], [stock.w, 0], [stock.w, stock.h], [0, stock.h]];
  for (const [d, step, dir, depth, doc] of [[25, 0.85, 'x', 1, 0.5], [6, 0.7, 'y', 0.5, 0.5], [25, 0.5, 'y', 1.2, 0.5], [400, 0.7, 'x', 0.4, 0.5]]) {
    const g = write(run({ type: 'surface', tool: em(d), depth, doc, dir, stepover: step }, [area])), s = carve(g);
    let lo = 0, hi = -9; each(s, (x, y, z) => { lo = Math.min(lo, z); hi = Math.max(hi, z); });
    assert.ok(Math.abs(hi + depth) < 0.002 && Math.abs(lo + depth) < 0.002, `${d} ${dir}: ${lo}..${hi}`);
    assert.equal((g[0].gcode.match(/^G0.*Z5/gm) || []).length, 2, 'lifts only at the start and end');
  }
});
test('finger joints: parts fill the box once, without overlap', () => {
  for (const [W, D, H, t] of [[140, 100, 60, 6], [80, 61, 33, 3.2], [200, 90, 120, 12], [60, 60, 30, 18]]) {
    const p = boxParts(W, D, H, t, 0), a = (q) => q.reduce((s, r) => s + G.area(r), 0), shell = W * D * H - (W - 2 * t) * (D - 2 * t) * (H - t);
    assert.ok([p.front, p.side, p.bottom].every((q) => q.length === 1), 'each part is one piece');
    assert.ok(Math.abs((2 * a(p.front) + 2 * a(p.side) + a(p.bottom)) * t - shell) < 1, `${W}x${D}x${H}: volume`);
    const tight = boxParts(W, D, H, t, 0.2); assert.ok(a(tight.front) < a(p.front));
  }
});
test('templates without lettering can be built at their smallest and largest sizes', () => {
  for (const t of TEMPLATES.filter((q) => !q.fonts.length)) for (const k of [2, 3, 4]) {
    const v = Object.fromEntries(Object.entries(t.fields).map(([n, f]) => [n, f[k]])), r = design(t, v);
    assert.ok(r.objects.every((o) => o.w > 0 && o.h > 0 && isFinite(o.x) && isFinite(o.y)), t.id);
    for (const o of r.objects) assert.ok(o.x - o.w / 2 > -0.01 && o.x + o.w / 2 < r.stock.w + 0.01 && o.y - o.h / 2 > -0.01 && o.y + o.h / 2 < r.stock.h + 0.01, `${t.id} fits its sheet (${o.name})`);
  }
});
