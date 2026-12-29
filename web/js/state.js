// Document, selection, undo history, settings, and the bridge to the toolpath worker.
import { MACHINES, TOOLS, MATERIALS, recommend } from './core/library.js';
import { worldPolys, matrix, boxOf, fitText, loadFont, addFont, hasFont, FONTS } from './core/shapes.js';
import { bounds } from './core/geom.js';
import { handle } from './worker.js';
import { cutInfo } from './core/depth.js';
import { solid, assetId, asAsset } from './art/index.js';
import { nameBits, cleanBit, savedCut } from './core/bits.js';

const subs = {};
export const on = (e, f) => { e.split(' ').forEach((k) => (subs[k] = subs[k] || []).push(f)); };
export const emit = (e, ...a) => (subs[e] || []).forEach((f) => f(...a));
export const uid = () => Math.random().toString(36).slice(2, 9);
const clone = (v) => JSON.parse(JSON.stringify(v));

// ---------- settings (this computer) ----------
const load = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch (e) { return d; } };
export const settings = load('millfly.settings', { units: 'mm', theme: 'auto', machine: clone(MACHINES[0]), tools: clone(TOOLS), sets: [], plate: 15, baud: 115200, jogStep: 1, jogFeed: 1500, snap: true, quality: 'auto', seen: false, advanced: false, tips: {}, tested: null, change: { park: true, lift: 30, sound: true, notify: true } });
if (settings.machine.id === 'ttc4050') settings.machine = clone(MACHINES[0]); // an early preset that was really the TTC6050
if (!settings.surfacer) { settings.surfacer = true; if (!settings.tools.some((t) => t.id === 's25')) settings.tools.unshift(clone(TOOLS.find((t) => t.id === 's25'))); } // bit added in a later version
for (const t of settings.tools) if (t.auto === undefined) t.auto = TOOLS.some((q) => q.id === t.id && q.name === t.name); // names nobody typed follow the units
nameBits(settings.tools, settings.units);
export function saveSettings() { nameBits(settings.tools, settings.units); try { localStorage.setItem('millfly.settings', JSON.stringify(settings)); } catch (e) { /* private mode */ } emit('settings'); }
/** The bit with this id, or a common end mill when it is gone. */
export const toolById = (id) => settings.tools.find((t) => t.id === id) || settings.tools.find((t) => t.id === 't3175') || settings.tools.find((t) => t.kind === 'end' && t.d <= 8) || settings.tools[0];
export const material = () => MATERIALS.find((m) => m.id === S.doc.stock.mat) || MATERIALS[0];

// ---------- document ----------
export const blank = () => ({ v: 1, name: 'Untitled', stock: { w: 300, h: 200, t: 12, mat: 'pine' }, zero: { xy: 'fl', z: 'top' }, safeZ: 5, hopZ: 2, objects: [], ops: [] });
export const S = { doc: blank(), sel: new Set(), op: null, tab: 'design', result: null, busy: false, external: null, dirty: false };
export const assets = new Map();
export const selected = () => S.doc.objects.filter((o) => S.sel.has(o.id));
export const objById = (id) => S.doc.objects.find((o) => o.id === id);
export const opById = (id) => S.doc.ops.find((o) => o.id === id);

let past = [], future = [], last = JSON.stringify(S.doc), group = null, groupAt = 0;
/** Record the current document as one undo step. Same key within a second merges with the step before. */
export function commit(key) {
  const now = JSON.stringify(S.doc);
  if (now === last) return;
  if (!(key && key === group && Date.now() - groupAt < 1000)) { past.push(last); if (past.length > 150) past.shift(); }
  group = key || null; groupAt = Date.now();
  future = []; last = now; S.dirty = true;
  changed(); autosave();
}
export function changed() { emit('change'); schedule(); }
function restore(s) {
  const was = S.doc.stock;
  S.doc = JSON.parse(s); last = s; group = null;
  S.sel = new Set([...S.sel].filter((id) => objById(id)));
  if (S.op && !opById(S.op)) S.op = null;
  S.dirty = true; if (was.w !== S.doc.stock.w || was.h !== S.doc.stock.h) emit('doc');
  emit('select'); changed(); autosave();
}
/** Make the current document the starting point. With `prev`, one undo goes back to that project. */
export const snapshot = () => last;
export function resetHistory(prev) { past = prev ? [prev] : []; future = []; group = null; last = JSON.stringify(S.doc); S.dirty = false; emit('change'); }
export const canUndo = () => past.length > 0, canRedo = () => future.length > 0;
export function undo() { if (past.length) { future.push(last); restore(past.pop()); } }
export function redo() { if (future.length) { past.push(last); restore(future.pop()); } }
export function select(ids, add) {
  if (!add) S.sel.clear();
  for (const id of ids) S.sel.add(id);
  const gs = new Set(S.doc.objects.filter((o) => S.sel.has(o.id) && o.group).map((o) => o.group)); // groups act as one
  for (const o of S.doc.objects) if (o.group && gs.has(o.group)) S.sel.add(o.id);
  emit('select');
}
export function setDoc(d, keepDirty) {
  S.doc = { ...blank(), ...d, stock: { ...blank().stock, ...d.stock }, zero: { ...blank().zero, ...d.zero } };
  S.sel.clear(); S.op = null; S.external = null; S.result = null; past = []; future = []; last = JSON.stringify(S.doc); S.dirty = !!keepDirty; lastKey = '';
  emit('doc'); emit('select'); changed();
  ensureFonts();
}
export function add(o) {
  const ob = { rot: 0, ...o };
  if (!ob.id) ob.id = uid();
  S.doc.objects.push(ob);
  if (ob.type === 'text') { if (hasFont(ob.font)) fitText(ob); else ensureFonts(); }
  return ob;
}
export async function ensureFonts() {
  const need = [...new Set(S.doc.objects.filter((o) => o.type === 'text' && !hasFont(o.font)).map((o) => o.font))];
  if (!need.length) return;
  await Promise.all(need.map((id) => { const a = assets.get(id); if (a && a.kind === 'font') { addFont(id, a.data); return null; } return loadFont(id).catch(() => { for (const o of S.doc.objects) if (o.font === id) o.font = FONTS[0][0]; return loadFont(FONTS[0][0]); }); }));
  for (const o of S.doc.objects) if (o.type === 'text' && need.includes(o.font)) fitText(o);
  last = JSON.stringify(S.doc);
  emit('select'); changed();
}
export const selBox = (list = selected()) => { const b = list.map(boxOf); return b.length ? bounds(b.map((q) => [[q.x0, q.y0], [q.x1, q.y1]])) : null; };

// ---------- files ----------
export const b64 = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
const unb64 = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < u.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
export function serialize() {
  const used = new Set(S.doc.objects.flatMap((o) => [o.asset, o.font]).filter(Boolean)), as = {};
  for (const [id, a] of assets) if (used.has(id)) as[id] = a.kind === 'font' ? { kind: 'font', name: a.name, data: b64(a.data) } : { ...a, data: b64(a.data.buffer.slice(a.data.byteOffset, a.data.byteOffset + a.data.byteLength)) };
  const bits = new Set(S.doc.ops.flatMap((o) => [o.tool, o.clear])); // so the project works on another computer
  return JSON.stringify({ app: 'millfly', ...S.doc, assets: as, bits: settings.tools.filter((t) => bits.has(t.id)) });
}
export function deserialize(text, keepDirty) {
  const d = JSON.parse(text);
  if (d.app !== 'millfly' || !Array.isArray(d.objects)) throw new Error('This is not a Millfly project');
  for (const id in d.assets || {}) { const a = d.assets[id]; putAsset(id, a.kind === 'font' ? { ...a, data: unb64(a.data) } : { ...a, data: new Uint16Array(unb64(a.data)) }); }
  const added = [], ops = Array.isArray(d.ops) ? d.ops : [];
  for (const q of Array.isArray(d.bits) ? d.bits : []) { const t = cleanBit(q); if (t && !settings.tools.some((x) => x.id === t.id)) { settings.tools.push(t); added.push(t.name); } }
  let missing = '';
  for (const o of ops) for (const k of ['tool', 'clear']) if (o[k] && !settings.tools.some((t) => t.id === o[k])) { missing = toolById('').name; if (k === 'tool') o.tool = toolById('').id; else delete o.clear; }
  delete d.assets; delete d.app; delete d.bits; d.ops = ops;
  setDoc(d, keepDirty); if (added.length) saveSettings();
  return { added, missing };
}
/** Put the clipart pictures of a design or an object list in place, as finely as they will be cut. */
export async function loadClips(ids) { for (const id of new Set(ids)) { const k = assetId(id); if (!assets.has(k)) putAsset(k, asAsset(await solid(id, 420))); } }
export function putAsset(id, a) { assets.set(id, a); if (a.kind === 'height') post({ kind: 'asset', asset: id, data: a }); }

// Autosave to IndexedDB (projects with 3D models outgrow localStorage).
const db = () => new Promise((ok, no) => { const r = indexedDB.open('millfly', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let saveT = 0;
function autosave() { clearTimeout(saveT); saveT = setTimeout(saveNow, 700); }
export async function saveNow() { clearTimeout(saveT); try { const d = await db(); d.transaction('kv', 'readwrite').objectStore('kv').put(serialize(), 'autosave'); d.close(); S.kept = true; } catch (e) { /* private mode */ } }
export async function loadAutosave() { try { const d = await db(); return await new Promise((ok) => { const r = d.transaction('kv').objectStore('kv').get('autosave'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); } catch (e) { return null; } }

// ---------- toolpath operations ----------
export const OPS = {
  surface: { name: 'Flatten', hint: 'Level the whole area, edges included', d: { depth: 0.5, tool: 's25', stepover: 0.7, dir: 'x' } },
  profile: { name: 'Cut out', hint: 'Cut along the outline', d: { side: 'outside', through: true, tabs: true, tabCount: 4, tabWidth: 6, tabHeight: 3, tool: 't3175', ramp: 8 } },
  pocket: { name: 'Pocket', hint: 'Clear the inside to a flat floor', d: { depth: 3, tool: 't3175', stepover: 0.45, ramp: 4, allowance: 0.15 } },
  vcarve: { name: 'V-carve', hint: 'Crisp lettering with sharp corners', d: { depth: 0, tool: 'v60', stepover: 0.03, ramp: 8 } },
  engrave: { name: 'Engrave', hint: 'Follow the line at a shallow depth', d: { side: 'on', depth: 0.5, tool: 'v30', ramp: 10 } },
  drill: { name: 'Drill', hint: 'One hole at the centre of each shape', d: { through: true, tool: 'd3' } },
  rough3d: { name: '3D roughing', hint: 'Remove most of the material in layers', d: { tool: 't6', stepover: 0.45, allowance: 0.4, ramp: 4, area: 'model' } },
  finish3d: { name: '3D finishing', hint: 'Fine passes over the 3D surface', d: { tool: 'b3', stepover: 0.12, dir: 'x', area: 'model' } },
};
export const is3D = (o) => o.type === 'relief' || !!o.body;
export function addOp(type, targets) {
  const ids = targets || selected().filter((o) => (/3d$/.test(type) ? is3D(o) : o.type !== 'relief')).map((o) => o.id);
  const op = { id: uid(), type, name: OPS[type].name, on: true, targets: ids, climb: true, ...clone(OPS[type].d) };
  if (!settings.tools.some((t) => t.id === op.tool)) op.tool = ((type === 'vcarve' && settings.tools.find((t) => t.kind === 'v')) || (type === 'drill' && settings.tools.find((t) => t.kind === 'drill')) || toolById('')).id;
  setBit(op, op.tool); S.doc.ops.push(op); S.op = op.id;
  return op;
}
/** Give a toolpath another bit: its own speeds are dropped, and the step saved with the bit is taken over. */
export function setBit(op, id) {
  Object.assign(op, { tool: id, feed: null, plunge: null, rpm: null, doc: null });
  const step = savedCut(toolById(id), S.doc.stock.mat).step; if (step && ['pocket', 'surface', 'rough3d'].includes(op.type)) op.stepover = Math.min(step, op.type === 'surface' ? 0.9 : 0.5);
  return op;
}
/** Speeds of a toolpath: its own values, then those saved with the bit, then the suggestion. `auto` leaves out its own values. */
export function speeds(op, tool = toolById(op.tool), over = op, mat = material()) {
  const r = recommend(tool, mat, settings.machine, op.type), c = savedCut(tool, mat.id);
  for (const k of ['feed', 'plunge', 'rpm', 'doc']) if (c[k]) { r[k] = k === 'doc' && op.type === 'surface' ? Math.min(c.doc, r.doc) : c[k]; r.saved = true; } // flattening always takes thin layers
  return { feed: over.feed || r.feed, plunge: over.plunge || r.plunge, rpm: over.rpm || r.rpm, doc: over.doc || r.doc, auto: r };
}
export const depthOf = (op) => (op.through ? S.doc.stock.t + 0.2 : op.depth || 0);
export function opTargets(op) { return /3d$/.test(op.type) && !op.targets.length ? S.doc.objects.filter(is3D) : S.doc.objects.filter((o) => op.targets.includes(o.id)); }
export function modelOf(o) {
  const b = o.body || {}, bb = boxOf(o), base = { bounds: { x0: bb.x0, y0: bb.y0, x1: bb.x1, y1: bb.y1 }, height: Math.max(0.05, b.height || 5), base: b.base === undefined || b.base === null ? Math.max(0.05, b.height || 5) : b.base, combine: b.combine || 'max' };
  if (o.type === 'relief') { const m = matrix(o); if (o.fx) { m[0] *= -1; m[1] *= -1; } if (o.fy) { m[2] *= -1; m[3] *= -1; } return { ...base, kind: 'map', asset: o.asset, m, w: o.w, h: o.h, invert: !!b.invert }; }
  return { ...base, kind: 'body', polys: worldPolys(o, 0.02).closed, profile: b.profile || 'dome', angle: b.angle || 45 };
}
/** Depth, passes and what is left below a toolpath. `result` is the calculation it belongs to. */
export const cutOf = (op, result = S.result) => { const tool = toolById(op.tool); return cutInfo(op, { depth: depthOf(op), t: S.doc.stock.t, doc: speeds(op).doc, tool, deep: result && result.deep ? result.deep[op.id] : undefined, held: result && result.tabs ? result.tabs[op.id] : undefined }); };
/** Run f as if `doc` were the open project. Nothing is announced or saved; f must not wait for anything. */
export function withDoc(doc, f) { const was = S.doc, op = S.op; S.doc = doc; try { return f(); } finally { S.doc = was; S.op = op; } }
/** Calculate one toolpath of a project that is not open. */
export const tryOut = (doc, op) => call(withDoc(doc, () => { const r = request(); return { ...r, ops: r.ops.filter((o) => o.id === op.id) }; }));
export const origin = () => (S.doc.zero.xy === 'c' ? [S.doc.stock.w / 2, S.doc.stock.h / 2] : [0, 0]);
export const zShift = () => (S.doc.zero.z === 'bottom' ? S.doc.stock.t : 0);
function request() {
  const { stock } = S.doc, ops = [];
  for (const op of S.doc.ops) {
    if (!op.on) continue;
    const t = opTargets(op), tool = toolById(op.tool), f = speeds(op);
    if (!t.length) continue;
    const o = { type: op.type === 'engrave' ? 'profile' : op.type, tool, side: op.side, depth: depthOf(op), doc: f.doc, stepover: op.stepover, ramp: op.ramp || 6, climb: op.climb !== false, allowance: op.allowance || 0,
      tabs: !!op.tabs, tabCount: op.tabCount, tabWidth: op.tabWidth, tabHeight: op.tabHeight, dogbones: !!op.dogbones, dir: op.dir, area: op.area, stock: { w: stock.w, h: stock.h, t: stock.t } };
    let clearFeeds = null;
    if (op.clear && op.clear !== op.tool) { const ct = toolById(op.clear); clearFeeds = speeds({ type: 'pocket' }, ct, {}); o.clearTool = ct; o.clear = { doc: clearFeeds.doc, stepover: 0.45 }; }
    const three = /3d$/.test(op.type);
    ops.push({ id: op.id, name: op.name, op: o, feeds: f, clearFeeds, shapes: three ? [] : t.map((q) => worldPolys(q)), models: three ? t.filter(is3D).map(modelOf) : [] });
  }
  const m = settings.machine, zt = S.doc.zero.z === 'bottom' ? 'bottom of the material' : 'top of the material';
  return { kind: 'build', ops, machine: { maxX: m.maxX, maxY: m.maxY, maxZ: m.maxZ, accel: m.accel, accelZ: m.accelZ },
    opt: { safeZ: S.doc.safeZ, hopZ: Math.min(S.doc.hopZ, S.doc.safeZ), origin: origin(), zShift: zShift(), spinup: 3, arcs: true, name: S.doc.name,
      info: [`Material ${stock.w} x ${stock.h} x ${stock.t} mm ${material().name}`, `Zero: ${S.doc.zero.xy === 'c' ? 'centre' : 'front left corner'}, ${zt}`] } };
}

// ---------- worker ----------
let worker = null, seq = 0, running = null, timer = 0, pending = new Map(), noWorker = false;
function boot() {
  if (worker || noWorker) return;
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const p = pending.get(e.data.id); pending.delete(e.data.id); if (p) p(e.data); };
    worker.onerror = (e) => { if (e.preventDefault) e.preventDefault(); noWorker = true; worker = null; const all = [...pending.values()]; pending.clear(); all.forEach((f) => f({ error: 'retry' })); }; // very old browsers: run in the page
    for (const [id, a] of assets) if (a.kind === 'height') worker.postMessage({ kind: 'asset', asset: id, data: a });
  } catch (e) { noWorker = true; worker = null; }
}
function post(m) { if (worker) worker.postMessage(m); if (m.kind === 'asset') handle(m); }
export function call(msg) {
  boot();
  return new Promise((ok) => {
    const id = ++seq, local = () => setTimeout(() => { try { ok(handle(msg)[0]); } catch (e) { ok({ error: e.message }); } }, 0);
    if (!worker) { local(); return; }
    pending.set(id, (r) => (r.error === 'retry' ? local() : ok(r)));
    worker.postMessage({ ...msg, id });
  });
}
function schedule() { clearTimeout(timer); timer = setTimeout(rebuild, 160); }
let lastKey = '';
export async function rebuild(force) {
  const msg = S.external ? { kind: 'external', gcode: S.external.gcode, name: S.external.name, tool: toolById(S.external.tool), machine: request().machine } : request(), key = JSON.stringify(msg);
  if (key === lastKey && !force) return;
  lastKey = key;
  const run = { key, at: Date.now() };
  if (running && worker && Date.now() - running.at > 500) { worker.terminate(); worker = null; pending.clear(); } // drop an outdated long calculation
  running = run; S.busy = true; emit('busy');
  const r = await call(msg);
  if (running !== run) return;
  running = null; S.busy = false;
  S.result = !r.error && (r.programs.length || Object.keys(r.warnings).length) ? r : null; // never keep the toolpaths of an earlier design
  emit('busy'); emit('result'); if (r.error) emit('failed', r.error);
}
/** Resolves when S.result belongs to the document as it is now, a change of a moment ago included. */
export async function latest() { clearTimeout(timer); rebuild(); while (S.busy) await new Promise((r) => setTimeout(r, 30)); }
on('settings', schedule);
/** Shape of the 3D models alone. Runs in the page at low detail, so it never waits for a long toolpath calculation. */
export const modelSurface = (res) => { try { return handle({ kind: 'surface', models: S.doc.objects.filter(is3D).map(modelOf), w: S.doc.stock.w, h: S.doc.stock.h, res })[0]; } catch (e) { return { error: e.message }; } };
/** Extents of everything the bit does, in work coordinates. */
export function jobBounds() {
  if (!S.result || !S.result.programs.length) return null;
  const b = { x0: 1e9, y0: 1e9, z0: 1e9, x1: -1e9, y1: -1e9, z1: -1e9 };
  for (const p of S.result.programs) for (let i = 0; i < p.moves.n; i++) if (p.moves.K[i]) for (const k of [i, i + 1]) {
    const x = p.moves.P[k * 3], y = p.moves.P[k * 3 + 1], z = p.moves.P[k * 3 + 2];
    if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; if (z < b.z0) b.z0 = z; if (z > b.z1) b.z1 = z;
  }
  return b.x0 > 1e8 ? null : b;
}
