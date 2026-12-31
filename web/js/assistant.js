// What an AI app can do in Millfly (see mcp/tools.json). It prepares jobs in the open project. Nothing here can reach the machine.
import { S, settings, blank, commit, emit, latest, withDoc, add, addOp, setBit, bitFits, sortOps, is3D, uid, toolById, matById, materialItems, speeds, cutOf, opTargets, depthOf, origin, zShift, loadClips, objById, on } from './state.js';
import { designJob, shapeJob, holesJob, surfaceJob, holeBits, sheetFor } from './jobs.js';
import { TEMPLATES, GROUPS } from './core/gallery.js';
import { CLIP, FLAT, SOLID, outline, ratio, assetId } from './art/index.js';
import { FONTS, loadFont, hasFont, fitText, boxOf, pathObject, polyContours } from './core/shapes.js';
import { bounds, flatten, mapContour } from './core/geom.js';
import { Checker } from './core/check.js';
import { Sim } from './core/sim.js';

const TYPES = { cut_out: 'profile', pocket: 'pocket', vcarve: 'vcarve', engrave: 'engrave', drill: 'drill', flatten: 'surface', rough3d: 'rough3d', finish3d: 'finish3d' }, NAMES = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [v, k]));
const r2 = (v) => Math.round(v * 100) / 100, mins = (s) => (s < 90 ? `${Math.round(s)} seconds` : `${Math.round(s / 60)} minutes`), has = (o, k) => o[k] !== undefined && o[k] !== null;
const stop = (m) => { throw new Error(m); };
const number = (v, lo, hi, what) => (typeof v !== 'number' || !isFinite(v) ? stop(`${what} must be a number`) : v < lo || v > hi ? stop(`${what} must be from ${lo} to ${hi}, not ${v}`) : v);
const string = (v, max, what) => (typeof v !== 'string' || !v.trim() ? stop(`${what} must be text`) : v.length > max ? stop(`${what} is too long`) : v);
const array = (v, what) => (v === undefined || v === null ? [] : !Array.isArray(v) ? stop(`${what} must be a list`) : v.length > 500 ? stop(`${what} is too long`) : v);
const oneOf = (v, l, what) => (l.includes(v) ? v : stop(`${what} must be one of: ${l.join(', ')}`));
const words = (q) => String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
const materials = () => materialItems().flatMap((q) => (q.items ? q.items : [q]));
const material = (id) => (materials().some(([k]) => k === id) ? id : stop(`There is no material "${id}". Choose one of: ${materials().map(([k]) => k).join(', ')}`));
const bitOf = (id, type) => { const t = settings.tools.find((q) => q.id === id) || stop(`There is no bit "${id}". See list_bits_and_materials`); return bitFits(type, t) ? t : stop(`The ${t.name} cannot be used for ${NAMES[type]}`); };
const sizes = (s, was) => { const v = { ...was }; for (const [k, q, lo, hi] of [['width', 'w', 5, 3000], ['height', 'h', 5, 3000], ['thickness', 't', 0.2, 200]]) if (has(s, k)) v[q] = number(s[k], lo, hi, `Sheet ${k}`); return v; };

// ---------- reading ----------
function searchDesigns({ query, group, limit = 12 }) {
  const w = words(query), l = TEMPLATES.filter((t) => (!group || t.group.toLowerCase() === String(group).toLowerCase()) && w.every((q) => `${t.name} ${t.about} ${t.group}`.toLowerCase().includes(q)));
  if (!l.length) return { found: 0, hint: 'Try one shorter word, or a group.', groups: GROUPS };
  return { found: l.length, designs: l.slice(0, number(limit, 1, 40, 'limit')).map((t) => ({ id: t.id, name: t.name, about: t.about, group: t.group, usual_material: t.mat,
    values: Object.fromEntries(Object.entries(t.fields).map(([k, [label, kind, d, lo, hi]]) => [k, { label, ...(kind === 'text' ? { text: d } : kind === 'clip' ? { clipart_id: d } : { value: d, min: lo, max: hi, ...(kind === 'len' ? { unit: 'mm' } : kind === 'speed' ? { unit: 'mm/min' } : {}) }) }])) })) };
}
function searchClipart({ query, kind, limit = 30 }) {
  const w = words(query), all = kind === 'relief' ? SOLID : kind === 'outline' ? FLAT : [...CLIP.values()], l = all.filter((c) => w.every((q) => c.id.toLowerCase().includes(q)));
  if (!l.length) return { found: 0, hint: 'Try another word.', groups: [...new Set(all.map((c) => c.group))] };
  return { found: l.length, clipart: l.slice(0, number(limit, 1, 100, 'limit')).map((c) => ({ id: c.id, outline: !!c.flat, relief: !!c.solid })) };
}
const fonts = () => [...FONTS, ...(settings.fonts || []).filter((f) => hasFont(f[0]))];
function listBits() {
  const m = settings.machine;
  return { bits: settings.tools.map((t) => ({ id: t.id, name: t.name, kind: { end: 'end mill', ball: 'ball nose', v: 'V-bit', drill: 'drill' }[t.kind], diameter: r2(t.d), cutting_length: r2(t.flute || 0), ...(t.kind === 'v' && { angle: t.angle }) })),
    materials: materials().map(([id, name]) => ({ id, name })), fonts: fonts().map(([id, name]) => ({ id, name })), machine: { name: m.name, width: m.w, height: m.h, z_travel: m.z } };
}
function project() {
  const d = S.doc;
  return { name: d.name, sheet: { width: d.stock.w, height: d.stock.h, thickness: d.stock.t }, material: d.stock.mat, material_name: matById(d.stock.mat).name, zero: { xy: d.zero.xy === 'c' ? 'centre' : 'front_left', z: d.zero.z === 'bottom' ? 'bottom of the material' : 'top of the material' },
    shapes: d.objects.map((o) => ({ id: o.id, type: o.type, name: o.name, x: r2(o.x), y: r2(o.y), width: r2(o.w), height: r2(o.h), ...(o.rot && { rotation: r2(o.rot) }), ...(o.type === 'text' && { text: o.text, font: o.font, size: r2(o.size) }), ...(o.r > 0 && { corner_radius: r2(o.r) }), ...(is3D(o) && { is_3d: true }) })),
    toolpaths: d.ops.map((op) => { const f = speeds(op), three = /3d$/.test(op.type); return { id: op.id, type: NAMES[op.type], name: op.name, ...(op.on ? {} : { on: false }), shapes: opTargets(op).map((o) => o.id), bit: op.tool, bit_name: toolById(op.tool).name, ...(op.clear && { clear_with: op.clear }), ...(!three && (op.through ? { through: true } : { depth: r2(depthOf(op)) })), ...(op.side && { side: op.side }), ...(op.type === 'profile' && { tabs: !!op.tabs, ...(op.tabs && { tab_count: op.tabCount }) }), per_pass: r2(f.doc), feed: f.feed, rpm: f.rpm }; }) };
}

// ---------- changing ----------
/** Put a finished project in the place of the open one, as one undo step. */
function replace(doc) { const was = S.doc.stock; S.doc = doc; S.op = null; S.external = null; S.sel = new Set([...S.sel].filter((id) => objById(id))); if (was.w !== doc.stock.w || was.h !== doc.stock.h) emit('doc'); commit(); emit('select'); emit('op'); }

async function fromDesign({ design: id, values = {}, material: mat }) {
  const t = TEMPLATES.find((q) => q.id === id) || stop(`There is no design "${id}". Use search_designs`), v = {};
  if (!values || typeof values !== 'object') stop('values must be an object');
  for (const [k, x] of Object.entries(values)) {
    if (!Object.hasOwn(t.fields, k)) stop(`This design has no value "${k}". It has: ${Object.keys(t.fields).join(', ')}`);
    const [label, kind, , lo, hi] = t.fields[k];
    if (kind === 'text') v[k] = typeof x === 'string' && x.length <= 200 ? x : stop(`${label} must be text of at most 200 letters`);
    else if (kind === 'clip') { const c = CLIP.get(x); v[k] = c && t.choices(c) ? x : stop(`"${x}" cannot be used as the picture of this design`); } else v[k] = kind === '' ? Math.round(number(x, lo, hi, label)) : number(x, lo, hi, label);
  }
  if (has({ mat }, 'mat')) material(mat);
  await Promise.all(t.fonts.map(loadFont)); if (t.clips) await loadClips(t.clips(v));
  let doc; try { doc = designJob(t, v, mat || undefined); } catch (e) { stop('These sizes do not work together. Try other values.'); }
  return doc;
}
function simpleJob(a) {
  const job = oneOf(a.job, ['part', 'opening', 'pocket', 'holes', 'flatten'], 'job'), s = a.sheet && has(a.sheet, 'thickness') ? a.sheet : stop('The thickness of the sheet is needed'), mat = has(a, 'material') ? material(a.material) : 'pine', t = number(s.thickness, 0.2, 200, 'Sheet thickness');
  const len = (k, lo = 0.5, hi = 3000) => number(a[k], lo, hi, k), depth = () => number(a.depth, 0.05, t, 'depth'), stock = (w, h, bit) => ({ mat, ...sizes(s, { ...sheetFor(w, h, bit), t }) });
  if (job === 'flatten') {
    const w = len('width', 10), h = len('height', 10), tool = has(a, 'bit') ? bitOf(a.bit, 'surface') : settings.tools.filter((q) => q.kind === 'end').sort((x, y) => y.d - x.d)[0] || stop('There is no end mill in the collection');
    return surfaceJob({ name: 'Flatten', w, h, t, mat, bottom: false, tool: tool.id, depth: number(a.depth, 0.05, t - 0.1, 'depth'), dir: w >= h ? 'x' : 'y', step: 0.7 }).doc;
  }
  if (job === 'holes') {
    const d = len('hole', 0.5, 500), nx = Math.round(number(a.columns ?? 1, 1, 100, 'columns')), ny = Math.round(number(a.rows ?? 1, 1, 100, 'rows')), gx = nx > 1 ? len('spacing_x', d) : d, gy = ny > 1 ? len('spacing_y', d) : d, fit = holeBits(d);
    const tool = has(a, 'bit') ? fit.find((q) => q.id === a.bit) || stop(`This bit cannot make ${d} mm holes. These can: ${fit.map((q) => q.id).join(', ') || 'none in the collection'}`) : fit[0] || stop(`No bit in the collection can make ${d} mm holes`), through = !has(a, 'depth');
    return holesJob({ nx, ny, gx, gy, d, through, depth: through ? 3 : depth(), stock: stock((nx - 1) * gx + d, (ny - 1) * gy + d, 0), tool }).doc;
  }
  const round = (a.shape || 'rectangle') === 'circle', w = len('width'), h = round ? w : len('height'), type = job === 'pocket' ? 'pocket' : 'profile', tool = has(a, 'bit') ? bitOf(a.bit, type) : toolById('t3175');
  if (job !== 'part' && tool.d >= Math.min(w, h)) stop(`The ${tool.name} does not fit into this shape`);
  return shapeJob({ name: round ? 'Circle' : 'Rectangle', shape: round ? 'ellipse' : 'rect', how: { part: 'out', opening: 'opening', pocket: 'pocket' }[job], w, h, r: has(a, 'corner_radius') ? len('corner_radius', 0, 1500) : 0, depth: job === 'pocket' ? depth() : t, stock: stock(w, h, job === 'part' ? tool.d : 0), tool: tool.id, tabs: true }).doc;
}

/** Place, size and lettering that shapes have in common. */
function shape(o, a, fresh) {
  const scale = (k) => { o.w *= k; o.h *= k; };
  if (has(a, 'name')) o.name = string(a.name, 60, 'name');
  if (o.type === 'text') {
    if (has(a, 'text')) o.text = string(a.text, 500, 'text'); if (has(a, 'font')) o.font = a.font; if (has(a, 'size')) o.size = number(a.size, 0.5, 2000, 'size'); fitText(o);
    const fit = [[a.max_width ?? a.width, o.w], [a.max_height ?? a.height, o.h]].filter((q) => has(q, 0)).map(([v, now]) => number(v, 0.5, 3000, 'width and height') / now); if (fit.length) { o.size = r2(o.size * Math.min(...fit)); fitText(o); }
  } else if (o.type === 'path' || o.type === 'relief') { // pictures keep their proportions unless both sizes are given
    const w = has(a, 'width') ? number(a.width, 0.5, 3000, 'width') : null, h = has(a, 'height') ? number(a.height, 0.5, 3000, 'height') : null; if (w && h) { o.w = w; o.h = h; } else if (w) scale(w / o.w); else if (h) scale(h / o.h);
  } else for (const [k, q] of [['width', 'w'], ['height', 'h']]) if (has(a, k) || (fresh && !(k === 'height' && has(a, 'width') && o.type !== 'rect'))) o[q] = number(a[k], 0.1, 3000, k); else if (fresh) o[q] = o.w;
  for (const k of ['x', 'y']) if (has(a, k)) o[k] = number(a[k], -3000, 6000, k);
  if (has(a, 'rotation')) o.rot = number(a.rotation, -360, 360, 'rotation'); if (has(a, 'corner_radius') && o.type === 'rect') o.r = number(a.corner_radius, 0, 1500, 'corner_radius');
  return o;
}
function newShapes(a, st, tools) {
  const at = { x: st.w / 2, y: st.h / 2, rot: 0 };
  switch (a.type) {
    case 'rect': return [shape({ type: 'rect', name: 'Rectangle', r: 0, ...at }, a, true)];
    case 'ellipse': return [shape({ type: 'ellipse', name: 'Circle', ...at }, a, true)];
    case 'polygon': return [shape({ type: 'polygon', name: 'Polygon', sides: Math.round(number(a.sides ?? 6, 3, 100, 'sides')), ...at }, a, true)];
    case 'star': return [shape({ type: 'star', name: 'Star', points: Math.round(number(a.points ?? 5, 3, 100, 'points')), inner: 0.45, ...at }, a, true)];
    case 'text': string(a.text, 500, 'text'); return [shape({ type: 'text', name: 'Text', font: 'Poppins', size: Math.min(st.h * 0.35, 60), align: 'center', ...at }, a)];
    case 'clipart': { const p = outline(a.clip), k = Math.min(st.w, st.h) * 0.5 / bounds(p).w; return [shape({ ...pathObject(polyContours(p.map((q) => q.map(([x, y]) => [x * k, y * k]))), CLIP.get(a.clip).name), ...at }, a)]; }
    case 'relief': { const w = Math.min(st.w, st.h) * 0.6; return [shape({ type: 'relief', name: CLIP.get(a.clip).name, asset: assetId(a.clip), w, h: w / ratio(a.clip), body: { height: has(a, 'relief_height') ? number(a.relief_height, 0.2, st.t, 'relief_height') : Math.min(5, st.t * 0.5), base: null, combine: 'max' }, ...at }, a)]; }
    case 'svg': { // one drawing with all its outlines, so it moves and scales as a whole
      const { items, note } = tools.importSVG(string(a.svg, 3e6, 'svg')), cs = items.flatMap((i) => i.contours), b = cs.length && bounds(cs.map((c) => flatten(c, 0.1))); if (!b || b.w + b.h < 1e-6) stop(note || 'No shapes were found in the SVG');
      return [shape({ ...pathObject(cs.map((c) => mapContour(c, [1, 0, 0, 1, -b.x0, -b.y0])), 'Drawing'), ...at }, a)];
    }
    default: return stop(`Unknown shape type "${a.type}"`);
  }
}
function toolpath(op, a, find, st) {
  if (has(a, 'shapes')) { const ids = array(a.shapes, 'shapes').map(find), three = /3d$/.test(op.type); for (const id of ids) if (three ? !is3D(objById(id)) : objById(id).type === 'relief') stop(three ? `${NAMES[op.type]} needs 3D shapes` : 'Reliefs need rough3d and finish3d'); if (!ids.length) stop('A toolpath needs at least one shape'); op.targets = ids; }
  if (has(a, 'bit')) setBit(op, bitOf(a.bit, op.type).id);
  if (has(a, 'clear_with')) { if (a.clear_with === '') op.clear = ''; else { if (!['pocket', 'vcarve'].includes(op.type)) stop('clear_with is for pocket and vcarve'); const c = settings.tools.find((t) => t.id === a.clear_with); if (!c || c.kind !== 'end' || (op.type === 'pocket' && c.d <= toolById(op.tool).d)) stop('clear_with must be an end mill, for a pocket one that is larger than its bit'); op.clear = c.id; } }
  if (has(a, 'through') && ['profile', 'pocket', 'drill'].includes(op.type)) { op.through = !!a.through; if (!op.through && !op.depth) op.depth = Math.min(3, st.t); }
  if (has(a, 'depth') && !(a.through && op.through)) { if (/3d$/.test(op.type)) stop('The depth of 3D toolpaths comes from the relief'); op.depth = number(a.depth, op.type === 'vcarve' ? 0 : 0.02, st.t, 'depth'); if ('through' in op) op.through = false; }
  if (has(a, 'side')) { if (!['profile', 'engrave'].includes(op.type)) stop('side is for cut_out and engrave'); op.side = oneOf(a.side, ['outside', 'inside', 'on'], 'side'); }
  if (op.type === 'profile') { if (has(a, 'tabs')) op.tabs = !!a.tabs; if (has(a, 'tab_count')) op.tabCount = Math.round(number(a.tab_count, 1, 60, 'tab_count')); }
  if (has(a, 'name')) op.name = string(a.name, 40, 'name'); if (has(a, 'on')) op.on = !!a.on;
}
async function edit(a, tools) {
  const shapes = array(a.add_shapes, 'add_shapes'), changes = array(a.change_shapes, 'change_shapes'), known = fonts();
  for (const q of [...shapes, ...changes]) if (has(q, 'font') && !known.some((f) => f[0] === q.font)) stop(`There is no font "${q.font}". Choose one of: ${known.map((f) => f[0]).join(', ')}`);
  for (const q of shapes) if (q.type === 'clipart' || q.type === 'relief') { const c = CLIP.get(q.clip); if (!c || !(q.type === 'relief' ? c.solid : c.flat)) stop(`There is no ${q.type} "${q.clip}". Use search_clipart`); }
  await Promise.all([...new Set([...shapes.filter((q) => q.type === 'text').map((q) => q.font || 'Poppins'), ...changes.map((q) => q.font).filter(Boolean)])].filter((f) => !hasFont(f)).map(loadFont)); await loadClips(shapes.filter((q) => q.type === 'relief').map((q) => q.clip));
  tools.free(); // the person may have started something while the files were read
  const doc = JSON.parse(JSON.stringify(S.doc)), refs = {};
  withDoc(doc, () => { // from here on nothing waits, and an error leaves the open project as it was
    const st = doc.stock, find = (id) => refs[id] || (objById(id) ? id : stop(`There is no shape "${id}"`)), opOf = (id) => doc.ops.find((o) => o.id === id) || stop(`There is no toolpath "${id}"`);
    if (has(a, 'name')) doc.name = string(a.name, 80, 'name'); if (a.sheet) Object.assign(st, sizes(a.sheet, {}));
    if (has(a, 'zero')) doc.zero.xy = oneOf(a.zero, ['front_left', 'centre'], 'zero') === 'centre' ? 'c' : 'fl';
    if (has(a, 'material') && material(a.material) !== st.mat) { st.mat = a.material; for (const op of doc.ops) setBit(op, op.tool); }
    for (const q of changes) shape(objById(find(q.id)), q);
    const gone = new Set(array(a.remove_shapes, 'remove_shapes').map(find)); if (gone.size) { doc.objects = doc.objects.filter((o) => !gone.has(o.id)); for (const p of doc.ops) p.targets = p.targets.filter((t) => !gone.has(t)); doc.ops = doc.ops.filter((p) => p.targets.length || (/3d$/.test(p.type) && doc.objects.some(is3D))); }
    for (const q of shapes) for (const o of newShapes(q, st, tools)) { const n = add({ ...o, id: uid() }); if (has(q, 'ref')) refs[string(q.ref, 60, 'ref')] = n.id; }
    const cut = new Set(array(a.remove_toolpaths, 'remove_toolpaths').map((id) => opOf(id).id)); doc.ops = doc.ops.filter((o) => !cut.has(o.id));
    for (const q of array(a.change_toolpaths, 'change_toolpaths')) toolpath(opOf(q.id), q, find, st);
    for (const q of array(a.add_toolpaths, 'add_toolpaths')) { if (!has(q, 'shapes')) stop('A toolpath needs shapes'); toolpath(addOp(TYPES[oneOf(q.type, Object.keys(TYPES), 'type')], []), q, find, st); }
    for (const op of doc.ops) if (op.depth > st.t) stop(`The toolpath "${op.name}" is ${r2(op.depth)} mm deep, and the material is ${r2(st.t)} mm thick`);
    sortOps();
  });
  replace(doc); return refs;
}

// ---------- checking ----------
const TROUBLE = {
  fast: (q) => `Fast move through material, up to ${r2(q.by)} mm deep`, spindle: () => 'Cuts with the spindle off', bed: (q) => `Cuts ${r2(q.by)} mm into the machine bed`,
  long: (q) => `Cuts ${r2(q.by)} mm deeper than the cutting length of the bit. Use a bit with a longer cutting length, or a smaller depth`, reach: (q) => `${r2(q.by)} mm larger than the machine can reach`,
};
let failed = '', last = null; on('failed', (m) => { failed = m; }); on('busy', () => { if (S.busy) failed = ''; });
const breathe = () => new Promise((ok) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); ok(); }; c.port2.postMessage(0); }); // timers are slowed down while the window is hidden
/** Cut the whole job on a block of its own, so what the person is watching stays as it is. */
async function simulate() {
  await latest(); const r = S.result, st = { ...S.doc.stock }, m = settings.machine; if (failed) stop('The toolpaths could not be calculated: ' + failed);
  if (last && last.r === r && last.key === JSON.stringify([st, m.w, m.h])) return last;
  const sim = new Sim(st.w, st.h, st.t, 400000), checker = new Checker(st, m), o = origin(), off = [o[0], o[1], -zShift()]; let at = performance.now(), t = 0;
  for (const [pi, p] of (r ? r.programs : []).entries()) {
    const q = p.moves; sim.setTool(p.tool); let mark = 0;
    for (let i = 0; i < q.n; i++) {
      while (mark + 1 < p.marks.length && p.marks[mark + 1].line <= q.N[i]) mark++;
      const j = i * 3, a = [q.P[j] + off[0], q.P[j + 1] + off[1], q.P[j + 2] + off[2]], b = [q.P[j + 3] + off[0], q.P[j + 4] + off[1], q.P[j + 5] + off[2]];
      checker.move(sim, p.tool, q, pi, i, a, b, p.marks[mark] && p.marks[mark].op, t); sim.cut(...a, ...b);
      if ((i & 63) === 63 && performance.now() - at > 14) { await breathe(); at = performance.now(); if (S.result !== r) stop('The project changed during the check. Try again.'); }
    }
    t += p.time;
  }
  last = { r, sim, issues: checker.issues, key: JSON.stringify([st, m.w, m.h]) }; return last;
}
async function check() {
  const { r, issues } = await simulate(), st = S.doc.stock, name = (id) => { const op = S.doc.ops.find((o) => o.id === id); return op ? { toolpath: op.id, name: op.name } : {}; };
  if (!r || !r.programs.length) return { ok: false, problems: [{ problem: 'There is nothing to cut. Add a toolpath.' }], ...(r && { warnings: Object.entries(r.warnings).flatMap(([id, l]) => l.map((w) => ({ ...name(id), warning: w }))) }) };
  const off = S.doc.objects.filter((o) => S.doc.ops.some((p) => p.on && opTargets(p).includes(o))).filter((o) => { const b = boxOf(o); return b.x0 < -0.01 || b.y0 < -0.01 || b.x1 > st.w + 0.01 || b.y1 > st.h + 0.01; });
  const problems = [...issues.map((q) => ({ ...name(q.op), problem: TROUBLE[q.kind](q) })), ...off.map((o) => ({ shape: o.id, name: o.name, problem: 'Reaches past the edge of the sheet' }))], warnings = Object.entries(r.warnings).flatMap(([id, l]) => l.map((w) => ({ ...name(id), warning: w })));
  return { ok: !problems.length, problems, warnings, time: `About ${mins(r.total)}, without bit changes`, bits_in_order: r.programs.map((p) => ({ bit: p.tool.name, toolpaths: p.names, time: mins(p.time) })),
    toolpaths: S.doc.ops.filter((o) => o.on).map((op) => { const c = cutOf(op, r); return { id: op.id, name: op.name, ...(c.depth && { deepest: r2(c.depth) }), ...(c.passes && { passes: c.passes }), cuts_through: !!c.through }; }),
    still_for_the_person: 'Watch the simulation in Millfly, fit the right bit, clamp the material, set the zero point and start the job.' };
}

// ---------- the tools ----------
/**
 * tools: { importSVG, picture(sim, labels) -> PNG as base64, free() -> throws while the project must not change, changed(text) }.
 * Returns call(name, args) -> { text, error?, image? }. Calls run one after another.
 */
export function assistant(tools) {
  const now = (extra) => JSON.stringify({ ...extra, project: project() });
  const RUN = {
    search_designs: (a) => JSON.stringify(searchDesigns(a)), search_clipart: (a) => JSON.stringify(searchClipart(a)), list_bits_and_materials: () => JSON.stringify(listBits()),
    get_project: () => (S.external ? 'A G-code file from another program is open in Millfly, so there is no project to read.' : now()),
    create_from_design: async (a) => { tools.free(); const doc = await fromDesign(a); tools.free(); replace({ ...blank(), ...doc }); tools.changed('Your AI app made a new project. Undo brings the last one back.'); return now({ done: 'Created. Next: check_project.' }); },
    create_job: (a) => { tools.free(); replace({ ...blank(), ...simpleJob(a) }); tools.changed('Your AI app made a new project. Undo brings the last one back.'); return now({ done: 'Created. Next: check_project.' }); },
    edit_project: async (a) => { tools.free(); if (S.external) stop('A G-code file from another program is open in Millfly. Ask the person to close it first.'); const refs = await edit(a, tools); tools.changed('Your AI app changed the project.'); return now({ done: 'Changed. Next: check_project.', ...(Object.keys(refs).length && { new_shapes: refs }) }); },
    check_project: async () => (S.external ? stop('A G-code file from another program is open in Millfly.') : JSON.stringify(await check())),
    preview_image: async (a) => { if (S.external) stop('A G-code file from another program is open in Millfly.'); const { sim, r } = await simulate(), st = S.doc.stock; return { text: `The ${r2(st.w)} x ${r2(st.h)} mm sheet from above, front edge at the bottom.${r && r.programs.length ? '' : ' Nothing is cut yet.'}`, image: tools.picture(sim, !!a.labels) }; },
  };
  let line = Promise.resolve();
  const run = async (name, args) => { try { if (!Object.hasOwn(RUN, name)) stop(`Unknown tool ${name}`); const r = await RUN[name](args && typeof args === 'object' ? args : {}); return typeof r === 'string' ? { text: r } : r; } catch (e) { return { text: e.message || String(e), error: true }; } };
  return (name, args) => { const r = line.then(() => run(name, args)); line = r; return r; };
}
