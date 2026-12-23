// Looks for trouble while the simulation cuts: fast moves through material, cutting with the spindle off, cutting into the bed...
import { profileAt } from './toolpaths.js';

const RING = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);

export class Checker {
  /** machine: { w, h } work area in mm */
  constructor(stock, machine) { this.stock = stock; this.machine = machine; this.issues = []; this.p = 0; this.i = 0; this.lo = [Infinity, Infinity]; this.hi = [-Infinity, -Infinity]; }
  add(kind, op, line, t, by) {
    const f = this.issues.find((q) => q.kind === kind && q.op === op);
    if (!f) this.issues.push({ kind, op, line, t, by, n: 1 });
    else { if (line !== f.last) f.n++; f.by = Math.max(f.by, by); f.last = line; return; }
    this.issues[this.issues.length - 1].last = line;
  }
  /** How far the cutter would enter the remaining material on a straight move; 0 when it stays clear. */
  static hit(sim, tool, a, b) {
    const reach = Math.max(0, tool.d / 2 - 1.5 * sim.cell), L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.min(400, Math.ceil(L / Math.max(sim.cell, tool.d / 4))) || 1, pts = [[0, 0, 0]];
    if (reach > 0) for (const r of RING) pts.push([r[0] * reach, r[1] * reach, profileAt(tool, reach)]);
    let worst = 0;
    for (let s = L ? 0 : n; s <= n; s++) {
      const f = s / n, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f, z = a[2] + (b[2] - a[2]) * f;
      if (z >= 0) continue;
      for (const q of pts) {
        const i = Math.round((x + q[0]) / sim.cx), j = Math.round((y + q[1]) / sim.cy);
        if (i < 0 || j < 0 || i >= sim.nx || j >= sim.ny) continue;
        const top = sim.H[(j + 1) * sim.stride + i + 1];
        if (top > -sim.t + 0.02) worst = Math.max(worst, top - z - q[2]);
      }
    }
    return worst;
  }
  /** Call before the simulator makes move i of program p. a, b: tip positions with z = 0 on top of the material. Each move is looked at once. */
  move(sim, tool, m, p, i, a, b, op, t) {
    if (p < this.p || (p === this.p && i < this.i)) return;
    this.p = p; this.i = i + 1;
    const line = m.N[i];
    for (let k = 0; k < 2; k++) {
      this.lo[k] = Math.min(this.lo[k], b[k]); this.hi[k] = Math.max(this.hi[k], b[k]);
      const size = k ? this.machine.h : this.machine.w;
      if (size && this.hi[k] - this.lo[k] > size + 0.01) this.add('reach', null, line, t, this.hi[k] - this.lo[k] - size);
    }
    if (a[2] >= 0 && b[2] >= 0) return;
    if (b[2] < -this.stock.t - 0.8) this.add('bed', op, line, t, -this.stock.t - b[2]);
    if (!m.K[i]) { // leaving upwards is always safe
      if (b[2] < a[2] - 1e-6 || Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-6) { const d = Checker.hit(sim, tool, a, b); if (d > 0.15) this.add('fast', op, line, t, d); }
    } else if (!m.S[i] && Checker.hit(sim, tool, a, b) > 0.05) this.add('spindle', op, line, t, 0);
    if (tool.flute && -b[2] > tool.flute + 0.01) this.add('long', op, line, t, -b[2] - tool.flute);
  }
}
