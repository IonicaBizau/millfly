// How deep a toolpath goes, in numbers the interface can show.
import { levels } from './toolpaths.js';

/** Deepest point each toolpath reaches in the finished G-code, in mm below the top of the material. */
export function deepest(programs, zShift = 0) {
  const out = {};
  for (const p of programs) {
    const m = p.moves; let k = 0, op = p.marks[0] ? p.marks[0].op : null;
    for (let i = 0; i < m.n; i++) {
      while (k < p.marks.length && p.marks[k].line <= m.N[i]) op = p.marks[k++].op;
      if (!m.K[i] || op === null) continue;
      const d = zShift - Math.min(m.P[i * 3 + 2], m.P[i * 3 + 5]);
      if (!(out[op] >= d)) out[op] = d;
    }
  }
  return out;
}
/**
 * op: the toolpath as stored in the project. depth: the set depth. t: material thickness. doc: depth per pass.
 * held: number of tabs really placed on each outline; short outlines get fewer than asked for, or none.
 * deep: depth found in the G-code, for V-carving and 3D, where it follows from the shape. depth is null until that is known.
 */
export function cutInfo(op, { depth, t, doc, tool, deep, held }) {
  const byShape = op.type === 'vcarve' || /3d$/.test(op.type), d = byShape ? (deep > 0 ? deep : null) : Math.max(0, depth);
  const through = d !== null && d >= t - 1e-6, simple = !/3d$/.test(op.type) && !op.clear && d > 0; // a second bit has its own passes
  const passes = simple ? levels(0, -d, doc).length : null, tabs = op.type === 'profile' && op.tabs && d > t - op.tabHeight, n = held && held.length ? [Math.min(...held), Math.max(...held)] : [op.tabCount, op.tabCount];
  return { type: op.type, kind: tool.kind, t, depth: d, byShape, through, left: d === null ? null : Math.max(0, t - d), over: d === null ? 0 : Math.max(0, d - t), passes, per: passes ? d / passes : null,
    tabs: tabs && n[1] && !(held && !held.length) ? { min: n[0], count: n[1], h: op.tabHeight, top: Math.max(0, Math.min(d, t) - op.tabHeight) } : null };
}
