// Projects made by the wizards. Plain data in, a complete project out, so the preview and the result are the same thing.
import { blank, setBit, withDoc, add, addOp, uid, settings, sortOps } from './state.js';
import { design } from './core/gallery.js';

const round = (v) => Math.round(v * 1000) / 1000;
/** Build inside a new project, or inside a copy of `base`. fill() adds shapes and returns the new toolpath. */
function project(head, base, fill) {
  const doc = base ? JSON.parse(JSON.stringify(base)) : { ...blank(), ...head };
  return withDoc(doc, () => {
    const had = doc.objects.length, op = fill(doc);
    // openings come before the outline that sets the part loose
    if (base && op.type === 'profile' && op.side === 'inside') { doc.ops.pop(); const i = doc.ops.findIndex((o) => o.type === 'profile' && o.side === 'outside'); doc.ops.splice(i < 0 ? doc.ops.length : i, 0, op); }
    return { doc, op, ids: doc.objects.slice(had).map((o) => o.id) };
  });
}
/** The project of a design from the gallery. Its fonts and pictures must be loaded. */
export function designJob(tpl, values, mat) {
  const r = design(tpl, values), doc = { ...blank(), name: r.name, stock: { ...r.stock, mat: mat || r.stock.mat } };
  return withDoc(doc, () => {
    const ids = r.objects.map((o) => add(o).id);
    for (const [type, on, o] of r.ops) { const op = addOp(type, on.map((i) => ids[i])), t = op.tool; Object.assign(op, o); if (!settings.tools.some((q) => q.id === op.tool)) op.tool = t; }
    sortOps(); return doc;
  });
}
export const surfaceJob = (v) => project({ name: v.name, stock: { w: v.w, h: v.h, t: v.t, mat: v.mat }, zero: { xy: 'fl', z: v.bottom ? 'bottom' : 'top' } }, null, () => {
  const a = add({ type: 'rect', name: 'Area', x: v.w / 2, y: v.h / 2, w: v.w, h: v.h, r: 0 });
  return Object.assign(addOp('surface', [a.id]), { tool: v.tool, depth: round(v.depth), dir: v.dir, stepover: v.step });
});

/** Sheet a shape needs: room for a clamp on every side, and for a bit that runs around the outside. */
export const sheetFor = (w, h, bit = 0) => { const m = 2 * Math.max(20, bit + 10); return { w: Math.ceil(w + m), h: Math.ceil(h + m) }; };
/** v: shape rect|ellipse, how out|opening|pocket, w, h, r, depth, stock, tool, tabs, x, y (middle; the sheet's middle when empty). */
export const shapeJob = (v, base) => project({ name: v.name, stock: v.stock }, base, (doc) => {
  const st = doc.stock, o = add({ type: v.shape, name: v.name, x: v.x ?? st.w / 2, y: v.y ?? st.h / 2, w: v.w, h: v.h, ...(v.shape === 'rect' ? { r: v.r } : {}) });
  if (v.how === 'pocket') return Object.assign(setBit(addOp('pocket', [o.id]), v.tool), { depth: round(v.depth) });
  return Object.assign(addOp('profile', [o.id]), { tool: v.tool, side: v.how === 'out' ? 'outside' : 'inside', through: true, tabs: v.tabs, name: v.how === 'out' ? 'Cut out' : 'Cut opening' });
});

export const holesSize = (v) => ({ w: (v.nx - 1) * v.gx + v.d, h: (v.ny - 1) * v.gy + v.d });
export const drills = (tool, d) => Math.abs(tool.d - d) < 0.05;
/** Bits that can make a hole of this size, best one first. */
export const holeBits = (d) => settings.tools.filter((t) => (t.kind === 'drill' && drills(t, d)) || (t.kind === 'end' && (drills(t, d) || t.d <= d * 0.9))).sort((a, b) => (b.kind === 'drill') - (a.kind === 'drill') || drills(a, d) - drills(b, d) || b.d - a.d);
/** v: nx, ny, gx, gy (middle to middle), d, through, depth, stock, tool (a whole bit), x, y. */
export const holesJob = (v, base) => project({ name: 'Holes', stock: v.stock }, base, (doc) => {
  const st = doc.stock, s = holesSize(v), x0 = (v.x ?? st.w / 2) - (s.w - v.d) / 2, y0 = (v.y ?? st.h / 2) - (s.h - v.d) / 2, group = v.nx * v.ny > 1 ? uid() : undefined, ids = [];
  for (let j = 0; j < v.ny; j++) for (let i = 0; i < v.nx; i++) ids.push(add({ type: 'ellipse', name: 'Hole', x: x0 + i * v.gx, y: y0 + j * v.gy, w: v.d, h: v.d, ...(group && { group }) }).id);
  const one = drills(v.tool, v.d), op = Object.assign(setBit(addOp(one ? 'drill' : 'pocket', ids), v.tool.id), { name: 'Holes', through: v.through, depth: round(v.depth) });
  if (!one && v.d - v.tool.d < 1) op.allowance = 0; // no room for a separate finishing pass
  return op;
});
