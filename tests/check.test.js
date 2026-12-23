import test from 'node:test';
import assert from 'node:assert/strict';
import { run, write, em, V, parse, stock } from './lib/helpers.js';
import { Checker } from '../web/js/core/check.js';
import { Sim } from '../web/js/core/sim.js';

function check(progs, machine = { w: 400, h: 500 }) {
  const c = new Checker(stock, machine), sim = new Sim(stock.w, stock.h, stock.t, 400000);
  progs.forEach((p, k) => {
    const m = parse(p.gcode); sim.setTool(p.tool);
    for (let i = 0; i < m.n; i++) { const a = [...m.P.slice(i * 3, i * 3 + 3)], b = [...m.P.slice(i * 3 + 3, i * 3 + 6)]; c.move(sim, p.tool, m, k, i, a, b, 'op', i); sim.cut(...a, ...b); }
  });
  return c.issues;
}
const code = (s, tool = em(6)) => [{ gcode: s, tool }];
const box = [[30, 30], [120, 30], [120, 100], [30, 100]];

test('simulation check: Millfly\'s own toolpaths are clean', () => {
  for (const [op, z] of [[{ type: 'pocket', tool: em(3.175), depth: 6, doc: 1.6 }], [{ type: 'profile', side: 'outside', tool: em(3.175), depth: 12, doc: 1.6, tabs: true, tabCount: 4, tabWidth: 6, tabHeight: 3 }], [{ type: 'vcarve', tool: V, depth: 3, doc: 2 }]])
    assert.deepEqual(check(write(run(op, [box]))), [], op.type);
});
test('v-carving in several passes never drops fast onto a groove wall', () => {
  const star = Array.from({ length: 16 }, (_, i) => { const r = i % 2 ? 9 : 45, a = (i * Math.PI) / 8; return [75 + r * Math.cos(a), 65 + r * Math.sin(a)]; });
  for (const doc of [0.7, 1.5, 3]) {
    const gcode = write(run({ type: 'vcarve', tool: V, depth: 0, doc }, [star])); assert.deepEqual(check(gcode), [], String(doc));
    for (const { gcode: s } of gcode) { const l = s.split('\n'); l.forEach((q, i) => { const a = /^(?:G0)?Z(-[\d.]+)$/.exec(q), b = a && /^G1Z(-[\d.]+)/.exec(l[i + 1]); if (b) assert.ok(a[1] - b[1] > 0.49, `${q} then ${l[i + 1]}`); }); }
  }
});
test('simulation check: finds crashes in other G-code', () => {
  const kinds = (s, ...a) => check(code(s), ...a).map((i) => i.kind);
  const head = 'G21G90\nM3S10000\nG0Z5\nX50Y50\n';
  assert.deepEqual(kinds(head + 'G1Z-3F300\nX80F900\nG0X120\nZ5'), ['fast']);
  assert.deepEqual(kinds(head + 'G0Z-3'), ['fast']);
  assert.deepEqual(kinds(head + 'G1Z-3F300\nX80F900\nG0X50\nZ5\nX80\nZ-3'), [], 'through its own slot is fine');
  assert.deepEqual(kinds('G21G90\nG0Z5\nX50Y50\nG1Z-3F300'), ['spindle']);
  assert.deepEqual(kinds(head + 'G1Z-15F300'), ['bed']);
  assert.deepEqual(kinds(head + 'G0X180', { w: 100, h: 100 }), ['reach']);
  const [q] = check(code(head + 'G1Z-3F300\nX80F900\nG0X120\nZ5')); assert.equal(q.line, 6); assert.ok(Math.abs(q.by - 3) < 0.05);
});
