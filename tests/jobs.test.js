import test from 'node:test';
import assert from 'node:assert/strict';
import { S, settings, blank, cutOf, withDoc, tryOut, toolById } from '../web/js/state.js';
import { surfaceJob, shapeJob, holesJob, holeBits, sheetFor } from '../web/js/jobs.js';
import { Sim, parse, at } from './lib/helpers.js';

/** Calculate a wizard's project and cut it, going by the G-code alone. */
async function cut({ doc, op }) {
  const r = await tryOut(doc, op), st = doc.stock, sim = new Sim(st.w, st.h, st.t, 900000), z = doc.zero.z === 'bottom' ? st.t : 0;
  assert.ok(!r.error && r.programs.length === 1, r.error || JSON.stringify(r.warnings));
  const m = parse(r.programs[0].gcode); sim.setTool(r.programs[0].tool);
  for (let i = 0; i < m.n; i++) { const p = m.P.slice(i * 3, i * 3 + 6); sim.cut(p[0], p[1], p[2] - z, p[3], p[4], p[5] - z); }
  return { r, sim, info: withDoc(doc, () => cutOf(op, r)) };
}
const stock = { ...sheetFor(80, 50), t: 10, mat: 'pine' }, base = { shape: 'rect', name: 'R', w: 80, h: 50, r: 12, depth: 4, stock, tool: 't3175', tabs: false }; // sheet 120 x 90, rectangle from 20,20 to 100,70

test('rectangle wizard: part, opening and pocket have the exact size and corner radius', async () => {
  const open = JSON.stringify(S.doc), diag = 20 + 12 * (1 - Math.SQRT1_2); // where the rounded corner crosses the diagonal
  for (const [how, floor, sign] of [['out', -10, 1], ['opening', -10, -1], ['pocket', -4, -1]]) {
    const { sim, r, info } = await cut(shapeJob({ ...base, how })), whole = (x, y) => at(sim, x, y) > -0.01, gone = (x, y) => at(sim, x, y) < floor + 0.01;
    for (const [x, y, dx, dy] of [[20, 45, 1, 0], [100, 45, -1, 0], [60, 20, 0, 1], [60, 70, 0, -1], [diag, diag, 0.7, 0.7]]) { // dx, dy point into the rectangle
      const e = 0.4 * sign; assert.ok(whole(x + dx * e, y + dy * e) && gone(x - dx * e, y - dy * e), `${how} at ${x},${y}`);
    }
    assert.equal(whole(60, 45), how !== 'pocket');
    assert.equal(info.through, how !== 'pocket'); assert.ok(Math.abs(Object.values(r.deep)[0] - info.depth) < 0.002, 'the shown depth is the depth in the G-code');
  }
  assert.equal(JSON.stringify(S.doc), open, 'the open project is untouched');
});
test('surfacing wizard: the depth is right with zero on the bed too', async () => {
  for (const bottom of [false, true]) {
    const { sim, r, info } = await cut(surfaceJob({ name: 'x', w: 100, h: 60, t: 10, mat: 'pine', bottom, tool: 's25', depth: 1.2, dir: 'x', step: 0.7 }));
    assert.ok(Math.abs(at(sim, 50, 30) + 1.2) < 0.002 && Math.abs(Object.values(r.deep)[0] - 1.2) < 0.002); assert.equal(info.passes, 3); assert.ok(Math.abs(info.left - 8.8) < 1e-6);
  }
});
test('hole wizard: drilled and milled holes sit on the grid', async () => {
  for (const [d, type] of [[3, 'drill'], [8, 'pocket'], [3.6, 'pocket']]) {
    const { sim } = await (async () => { const job = holesJob({ nx: 3, ny: 2, gx: 20, gy: 25, d, through: false, depth: 5, stock: { w: 100, h: 80, t: 10, mat: 'pine' }, tool: holeBits(d)[0] }); assert.equal(job.op.type, type); assert.equal(job.ids.length, 6); return cut(job); })();
    for (const x of [30, 50, 70]) for (const y of [27.5, 52.5]) { assert.ok(at(sim, x, y) < -4.99); assert.ok(at(sim, x + d / 2 - 0.3, y) < -4.99); assert.equal(at(sim, x + d / 2 + 0.3, y), 0); }
  }
  assert.ok(holeBits(0.5).length === 0 && settings.tools.length);
});
test('an opening added to a project is cut before the outline that frees the part', () => {
  const first = shapeJob({ ...base, how: 'out' }), next = shapeJob({ ...base, how: 'opening', w: 20, h: 20, r: 0 }, first.doc);
  assert.deepEqual(next.doc.ops.map((o) => o.side), ['inside', 'outside']); assert.equal(first.doc.ops.length, 1);
});
test('depth facts: passes, tabs and cutting into the board below', () => {
  const doc = { ...blank(), stock: { w: 100, h: 100, t: 12, mat: 'pine' } }, op = { type: 'profile', tool: 't3175', side: 'outside', through: true, tabs: true, tabCount: 4, tabHeight: 3, doc: 2 };
  const c = withDoc(doc, () => cutOf(op, null)); assert.equal(c.passes, 7); assert.ok(c.through && Math.abs(c.over - 0.2) < 1e-9 && c.tabs.top === 9);
  const p = withDoc(doc, () => cutOf({ ...op, through: false, depth: 3 }, null)); assert.ok(!p.through && p.left === 9 && !p.tabs && p.passes === 2);
  assert.equal(withDoc(doc, () => cutOf({ type: 'vcarve', tool: 'v60', depth: 0 }, null)).depth, null); assert.ok(toolById('v60'));
});
