// Toolpath worker: keeps the interface fluid while geometry is crunched.
import { generate } from './core/toolpaths.js';
import { rough3d, finish3d, surface } from './core/relief.js';
import { writePrograms, parse, estimate, splitBits } from './core/gcode.js';
import { mat } from './core/geom.js';
import { deepest } from './core/depth.js';

const cache = new Map(), assets = new Map();
const models = (list) => list.map((m) => (m.kind === 'map' ? { ...m, ...assets.get(m.asset), w: m.w, h: m.h, height: m.height, kind: 'map', inv: mat.inv(m.m) } : m));
const extra = (op, shapes) => (op.type === 'rough3d' ? rough3d : finish3d)(op, shapes);

export function build(msg) {
  const sections = [], warnings = {}, tabs = {}, keep = new Set();
  for (const o of msg.ops) {
    const key = JSON.stringify([o.op, o.shapes, o.models]);
    keep.add(key);
    let r = cache.get(key);
    if (!r) {
      try { r = generate(o.op, /3d$/.test(o.op.type) ? models(o.models) : o.shapes, extra); } catch (e) { r = { sections: [], warnings: ['This toolpath could not be calculated: ' + e.message] }; }
      cache.set(key, r);
    }
    warnings[o.id] = r.warnings; if (r.tabs) tabs[o.id] = r.tabs;
    r.sections.forEach((s) => { const f = s.tool.id === o.op.tool.id ? o.feeds : o.clearFeeds; sections.push({ ...f, tool: s.tool, cuts: s.cuts, op: o.id, name: o.name + (s.tool.id === o.op.tool.id ? '' : ' - clearing') }); });
    if (!r.sections.length && !r.warnings.length) warnings[o.id] = ['Nothing to cut with these settings'];
  }
  for (const k of cache.keys()) if (!keep.has(k) && cache.size > 40) cache.delete(k);
  const programs = sections.length ? writePrograms(sections, msg.opt) : [], out = [], tr = [];
  let total = 0;
  for (const p of programs) {
    const mv = parse(p.gcode, [0, 0, msg.opt.safeZ + (msg.opt.zShift || 0)]), e = estimate(mv, msg.machine);
    total += e.total;
    out.push({ tool: p.tool, names: p.names, gcode: p.gcode, marks: p.marks, moves: { n: mv.n, P: mv.P, K: mv.K, F: mv.F, N: mv.N, S: mv.S, T: e.T, lines: mv.lines }, time: e.total });
    tr.push(mv.P.buffer, mv.K.buffer, mv.F.buffer, mv.N.buffer, mv.S.buffer, e.T.buffer);
  }
  return [{ programs: out, total, warnings, tabs, deep: deepest(out, msg.opt.zShift) }, tr];
}
export function handle(msg) {
  if (msg.kind === 'asset') { assets.set(msg.asset, msg.data); return null; }
  if (msg.kind === 'build') return build(msg);
  if (msg.kind === 'external') {
    const parts = splitBits(msg.gcode), warn = new Set(); let at = [0, 0, 5], total = 0;
    const programs = parts.map((p, i) => {
      const mv = parse(p.gcode, at), e = estimate(mv, msg.machine); at = [...mv.P.slice(mv.n * 3, mv.n * 3 + 3)]; total += e.total; mv.warnings.forEach((w) => warn.add(w));
      const name = p.name ? `bit ${p.name}` : `bit ${i + 1}`;
      return { tool: parts.length > 1 ? { ...msg.tool, id: 'ext' + i, name } : msg.tool, names: [parts.length > 1 ? `${msg.name}, ${name}` : msg.name], gcode: p.gcode, marks: [{ line: 0, op: 'ext' }], moves: { ...mv, T: e.T }, time: e.total };
    }).filter((p, i, l) => p.moves.n || l.length === 1);
    if (!programs.some((p) => p.moves.n)) warn.add('No moves were found in this file');
    if (parts.length > 1) warn.add('The file uses more than one bit. Millfly shows them all with the size of the bit chosen here, and stops for each change');
    return [{ programs: programs.some((p) => p.moves.n) ? programs : [], total, warnings: { ext: [...warn] } }, []];
  }
  if (msg.kind === 'surface') { const s = surface(models(msg.models), { x0: 0, y0: 0, x1: msg.w, y1: msg.h }, Math.max(msg.w, msg.h) / msg.res); return [{ H: s.H, w: s.w, h: s.h }, [s.H.buffer]]; }
  return null;
}
if (typeof WorkerGlobalScope !== 'undefined') {
  self.onmessage = (e) => {
    let r;
    try { r = handle(e.data); } catch (err) { self.postMessage({ id: e.data.id, error: err.message }); return; }
    if (r) self.postMessage({ id: e.data.id, ...r[0] }, r[1]);
  };
}
