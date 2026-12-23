import assert from 'node:assert/strict';
import * as G from '../../web/js/core/geom.js';
import { generate } from '../../web/js/core/toolpaths.js';
import { rough3d, finish3d, surface } from '../../web/js/core/relief.js';
import { writePrograms, parse, estimate, fitArcs } from '../../web/js/core/gcode.js';
import { Sim } from '../../web/js/core/sim.js';

const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const circle = (x, y, r, n = 400) => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i / n) * G.TAU), y + r * Math.sin((i / n) * G.TAU)]);
const em = (d) => ({ id: 'e' + d, name: d + 'mm end mill', kind: 'end', d });
const V = { id: 'v', name: 'V 60', kind: 'v', d: 12, angle: 60, tip: 0 };
const stock = { w: 200, h: 150, t: 12 };
const base = { depth: 6, doc: 2, ramp: 10, climb: true, stepover: 0.45, allowance: 0, stock, clear: { doc: 3, stepover: 0.45 } };
const extra = (op, s) => (op.type === 'rough3d' ? rough3d : finish3d)(op, s);
const run = (op, closed, open = []) => generate({ ...base, ...op }, [{ closed, open }], extra);
const write = (res, o = {}) => writePrograms(res.sections.map((s, i) => ({ name: 'op' + i, tool: s.tool, feed: 1000, plunge: 300, rpm: 10000, cuts: s.cuts })), { safeZ: 5, hopZ: 2, origin: [0, 0], arcs: true, ...o });
/** Simulate the G-code text itself, so the whole chain is under test. */
function carve(progs, cells = 600000) {
  const sim = new Sim(stock.w, stock.h, stock.t, cells);
  for (const p of progs) {
    const m = parse(p.gcode);
    sim.setTool(p.tool);
    for (let i = 0; i < m.n; i++) {
      const j = i * 3;
      if (!m.K[i]) assert.ok(rapidIsClear(sim, m.P, j, p.tool), 'rapid through material, line ' + m.N[i]);
      sim.cut(m.P[j], m.P[j + 1], m.P[j + 2], m.P[j + 3], m.P[j + 4], m.P[j + 5]);
    }
  }
  return sim;
}
function rapidIsClear(sim, P, j, tool) {
  const z = Math.min(P[j + 2], P[j + 5]);
  if (z >= 0) return true;
  if (P[j + 5] > P[j + 2]) return true; // straight up
  return at(sim, P[j + 3], P[j + 4]) <= P[j + 5] + 0.01;
}
const at = (s, x, y) => s.H[(Math.round(y / s.cy) + 1) * s.stride + Math.round(x / s.cx) + 1];
function each(s, f) { for (let j = 0; j < s.ny; j++) for (let i = 0; i < s.nx; i++) f(i * s.cx, j * s.cy, s.H[(j + 1) * s.stride + i + 1]); }
const edgeDist = (polys, x, y) => Math.min(...polys.map((p) => G.nearest(p, x, y).d));


export { rect, circle, em, V, stock, base, extra, run, write, carve, at, each, edgeDist, G, parse, estimate, fitArcs, Sim, assert, surface };
