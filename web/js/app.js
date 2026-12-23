// Millfly: wires the canvas, panels, 3D playback, files and machine together.
import { S, on, emit, settings, saveSettings, toolById, blank, assets, selected, select, commit, undo, redo, canUndo, canRedo, setDoc, latest, add, selBox, serialize, deserialize, putAsset, saveNow, loadAutosave, resetHistory, snapshot, OPS, addOp, is3D, uid, jobBounds, origin, zShift, rebuild, modelSurface, changed, ensureFonts, objById, material } from './state.js';
import { worldPolys, worldContours, boxOf, pathObject, fitText, addFont, loadFont, hasFont } from './core/shapes.js';
import { gallery, surfacing, useTemplate, welcome } from './wizard.js';
import { TEMPLATES } from './core/gallery.js';
import { Checker } from './core/check.js';
import { MACHINES, KIND_NAMES } from './core/library.js';
import { bounds, inside, clamp, bilinear, mapContour, flatten } from './core/geom.js';
import { importSVG, importDXF, exportSVG } from './io/vector.js';
import { parseMesh, meshToMap } from './io/mesh.js';
import { readImage, imageToMap, trace } from './io/image.js';
import { Grbl, RT } from './grbl/controller.js';
import { allowAlerts, callOut, hush } from './alert.js';
import { native, callNative, onNative, NativePort, WebPort, VirtualPort, hasSerial } from './grbl/ports.js';
import { waits, h, icon, ibtn, btn, num, pick, toggle, seg, toast, menu, closeMenu, dialog, fmt, unit, time } from './ui/dom.js';
import { Editor, path2D, COLORS } from './ui/editor2d.js';
import { View3D } from './ui/view3d.js';
import { initTest, testLive, testName } from './ui/test.js';
import { initPanels, render, updateDRO, updateSim, TROUBLE, log, stateName } from './ui/panels.js';

const $ = (id) => document.getElementById(id);
const app = { grbl: new Grbl(), canSerial: hasSerial(), three: false };
window.millfly = app;
const g = app.grbl;

// ---------- look ----------
const darkQ = matchMedia('(prefers-color-scheme: dark)');
function theme() { const d = settings.theme === 'dark' || (settings.theme === 'auto' && darkQ.matches); document.documentElement.dataset.dark = d ? '1' : ''; if (app.editor) { app.editor.col = null; app.editor.draw(); app.view.draw(); } }
if (darkQ.addEventListener) darkQ.addEventListener('change', theme); else darkQ.addListener(theme);
theme();
document.documentElement.classList.toggle('native', !!native);

const editor = (app.editor = new Editor($('c2'))), view = (app.view = new View3D($('c3')));
if (view.failed) $('mode').hidden = true;

// ---------- tabs, 2D / 3D ----------
const TABS = [['design', 'Design'], ['toolpaths', 'Toolpaths'], ['preview', 'Simulate'], ['machine', 'Machine']];
$('tabs').append(...TABS.map(([k, l]) => h('button', { type: 'button', id: 'tab-' + k, role: 'tab', onclick: () => app.tab(k) }, l)));
app.tab = (t) => {
  if (editor.pen) editor.penEnd(false); if (editor.node) editor.endNodes();
  if (t !== S.tab) { S.tab = t; if (t === 'preview' || t === 'machine') app.three = !view.failed; else if (t === 'design') app.three = false; }
  editor.setTool('select'); player.playing = player.auto = false; layout(); emit('tab');
};
const TIPS = {
  design: 'Draw with the tools on the left, or click a shape to change it. Then choose on the right how it should be cut.',
  toolpaths: 'Each row is one cut. They run from top to bottom. Click a row to change it.',
  preview: 'Drag to look around and scroll to zoom. Move the slider to see any moment of the job.',
  machine: 'New machine? Choose Test machine on the right first. To cut, follow the steps under Set up and cut.',
};
/** One sentence of help per tab, until it is dismissed. */
function tip() {
  const old = $('tip'); if (old) old.remove();
  if (settings.tips[S.tab] || g.job) return;
  $('stage').append(h('div', { id: 'tip', role: 'note' }, h('span', null, TIPS[S.tab]), btn('Got it', null, () => { settings.tips[S.tab] = true; saveSettings(); tip(); })));
}
function layout() {
  for (const [k] of TABS) { const b = $('tab-' + k); b.classList.toggle('on', S.tab === k); b.setAttribute('aria-selected', String(S.tab === k)); }
  editor.visible = !app.three; view.visible = app.three;
  $('c2').style.visibility = app.three ? 'hidden' : ''; $('c3').style.visibility = app.three ? '' : 'hidden';
  $('rail').hidden = S.tab === 'preview' || S.tab === 'machine';
  rail(); modeSwitch(); bar(); tip();
  if (app.three) { target(); view.draw(); } else { editor.size(); editor.draw(); }
}
const modeSwitch = () => $('mode').replaceChildren(seg([['2', '2D'], ['3', '3D']], app.three ? '3' : '2', (v) => { app.three = v === '3'; layout(); }, { label: 'View' }), ibtn('Fit to window (F)', 'fit', () => fit()));
const fit = () => { if (app.three) view.home(); else editor.fit(); };

// ---------- left rail ----------
const TOOLS = [['select', 'Select', 'V'], ['pen', 'Pen', 'P'], ['rect', 'Rectangle', 'R'], ['ellipse', 'Circle', 'C'], ['polygon', 'Polygon', 'G'], ['star', 'Star', 'S']];
function rail() {
  const r = (ic, l, f, o = {}) => h('button', { type: 'button', class: o.on ? 'on' : '', title: o.hint || l + (o.key ? ` (${o.key})` : ''), onclick: f, disabled: o.disabled }, icon(ic, 22), h('span', null, l));
  if (S.tab === 'toolpaths') $('rail').replaceChildren(...Object.entries(OPS).map(([k, o]) => r(k, o.name, () => { const op = addOp(k); app.sortOps(); commit(); emit('op'); if (!op.targets.length) toast('Click the shapes it should follow'); }, { hint: o.hint, disabled: !!S.external })));
  else $('rail').replaceChildren(...TOOLS.map(([k, l, key]) => r(k, l, () => { if (app.three) { app.three = false; layout(); } editor.setTool(k); }, { on: editor.tool === k, key })), r('text', 'Text', () => app.addText(), { key: 'T' }), h('hr'), r('import', 'Import', () => app.importFile(), { hint: 'SVG, DXF, picture, STL, OBJ or G-code' }), r('magnet', settings.snap ? 'Snap on' : 'Snap off', () => { settings.snap = !settings.snap; saveSettings(); rail(); }, { on: settings.snap, hint: 'Snap to the grid and other shapes (hold ⌘ to skip)' }));
}
on('tool', () => rail());
app.addText = async () => {
  if (app.three) { app.three = false; layout(); }
  const st = S.doc.stock; await loadFont('Lobster').catch(() => {});
  const o = add({ type: 'text', name: 'Text', text: 'Hello', font: 'Lobster', size: Math.min(st.h * 0.35, 60), align: 'center', x: st.w / 2, y: st.h / 2, w: 50, h: 20 });
  select([o.id]); commit(); editText();
};
const editText = () => setTimeout(() => { const t = $('textbox'); if (t) { t.focus(); t.select(); } }, 30);
on('edit', (o) => { select([o.id]); if (o.type === 'text') editText(); else { const f = document.querySelector('#panel .num input'); if (f) f.focus(); } });

// ---------- editing actions ----------
app.remove = () => { if (editor.node) { editor.nodeDelete(); return; } const ids = S.sel; if (!ids.size) return; S.doc.objects = S.doc.objects.filter((o) => !ids.has(o.id)); for (const p of S.doc.ops) p.targets = p.targets.filter((t) => !ids.has(t)); S.doc.ops = S.doc.ops.filter((p) => p.targets.length || (/3d$/.test(p.type) && S.doc.objects.some(is3D))); S.sel.clear(); commit(); emit('select'); };
const cloneAll = (list, d) => { const gm = {}, r = list.map((o) => { const c = JSON.parse(JSON.stringify(o)); delete c.id; c.x += d; c.y -= d; if (c.group) c.group = gm[c.group] || (gm[c.group] = uid()); const n = add(c); for (const p of S.doc.ops) if (o.id && p.targets.includes(o.id)) p.targets.push(n.id); return n.id; }); select(r); commit(); };
app.duplicate = () => { if (S.sel.size) cloneAll(selected(), 10); };
let clip = null;
app.flip = (k) => { const s = selected(), b = selBox(s), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; for (const o of s) { o[k] = !o[k]; o.rot = -o.rot; if (k === 'fx') o.x = 2 * cx - o.x; else o.y = 2 * cy - o.y; } commit(); };
app.rotate = (a) => { const s = selected(), b = selBox(s), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, r = (a * Math.PI) / 180; for (const o of s) { const x = o.x - cx, y = o.y - cy; o.x = cx + x * Math.cos(r) - y * Math.sin(r); o.y = cy + x * Math.sin(r) + y * Math.cos(r); o.rot = ((o.rot + a + 540) % 360) - 180; } commit(); };
app.align = (m) => {
  const s = selected(), b = selBox(s);
  if (m === 'sheet') { const st = S.doc.stock, dx = st.w / 2 - (b.x0 + b.x1) / 2, dy = st.h / 2 - (b.y0 + b.y1) / 2; s.forEach((o) => { o.x += dx; o.y += dy; }); }
  else s.forEach((o) => { const q = boxOf(o); if (m === 'l') o.x += b.x0 - q.x0; if (m === 'r') o.x += b.x1 - q.x1; if (m === 'c') o.x += (b.x0 + b.x1 - q.x0 - q.x1) / 2; if (m === 'b') o.y += b.y0 - q.y0; if (m === 't') o.y += b.y1 - q.y1; if (m === 'm') o.y += (b.y0 + b.y1 - q.y0 - q.y1) / 2; });
  commit();
};
// Parts must stay attached until everything else is done, so cutting out always goes last.
const RANK = { surface: -1, rough3d: 0, finish3d: 1, pocket: 2, vcarve: 3, engrave: 4, drill: 5, profile: 6 };
app.sortOps = () => { S.doc.ops = S.doc.ops.map((o, i) => [o, i]).sort((a, b) => RANK[a[0].type] - RANK[b[0].type] || a[1] - b[1]).map((q) => q[0]); };
app.pickOp = (id) => { S.op = id; emit('op'); rail(); editor.draw(); };
editor.onpick = (o) => { const op = S.doc.ops.find((p) => p.id === S.op); if (!op) { const f = S.doc.ops.find((p) => p.targets.includes(o.id)); if (f) app.pickOp(f.id); else toast('Choose a toolpath on the right first, or add one on the left'); return; } if (/3d$/.test(op.type) ? !is3D(o) : o.type === 'relief') { toast(/3d$/.test(op.type) ? 'This toolpath needs a 3D shape' : 'Use 3D toolpaths for 3D models'); return; } const i = op.targets.indexOf(o.id); if (i >= 0) op.targets.splice(i, 1); else op.targets.push(o.id); commit(); };
app.suggest = () => {
  const objs = S.doc.objects.filter((o) => o.type !== 'relief'), polys = new Map(objs.map((o) => [o.id, worldPolys(o, 0.1)])), three = S.doc.objects.filter(is3D);
  const holds = (a, b) => { const p = polys.get(b.id).closed[0] || polys.get(b.id).open[0]; return a !== b && polys.get(a.id).closed.length && p && inside(p[0][0], p[0][1], polys.get(a.id).closed.slice(0, 1)); };
  const by = { profile: [], pocket: [], vcarve: [], engrave: [], drill: [] };
  for (const o of objs) { if (is3D(o)) continue; const c = polys.get(o.id).closed; if (!c.length) by.engrave.push(o.id); else if (o.type === 'text') by.vcarve.push(o.id); else if (!objs.some((q) => holds(q, o)) && (objs.some((q) => holds(o, q)) || objs.length === 1 || o.type !== 'path')) by.profile.push(o.id); else if (o.type === 'ellipse' && Math.abs(o.w - 3) < 0.05 && Math.abs(o.h - 3) < 0.05) by.drill.push(o.id); else by.pocket.push(o.id); }
  if (three.length) { addOp('rough3d', three.map((o) => o.id)); addOp('finish3d', three.map((o) => o.id)); }
  for (const k in by) if (by[k].length) addOp(k, by[k]);
  app.sortOps(); S.op = null; commit(); emit('op'); toast('Toolpaths added. Check each one before cutting.', 'good');
};

// ---------- files ----------
const slug = () => (S.doc.name || 'project').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'project';
async function saveFile(name, data, type) {
  if (native) { const p = await callNative('save', { name, text: data }); if (p) toast('Saved ' + p.split('/').pop(), 'good'); return !!p; }
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); return true;
}
app.save = async () => { if (await saveFile(slug() + '.millfly', serialize(), 'application/json')) S.dirty = false; };
app.emptySheet = () => { const prev = snapshot(); setDoc({ ...blank(), stock: S.doc.stock }); resetHistory(prev); app.tab('design'); saveNow(); };
app.newDoc = () => gallery(app, app.emptySheet);
app.surfacing = () => surfacing(app);
const note = (t, c) => h('p.note', { class: c }, t);
app.pickFile = (accept, multi) => new Promise((ok) => { const i = h('input', { type: 'file', accept, multiple: !!multi, style: 'display:none', onchange: () => { ok([...i.files]); i.remove(); } }); document.body.append(i); i.click(); });
app.open = async () => { const [f] = await app.pickFile('.millfly,.json'); if (f) openAny(f); };
app.importFile = async () => { for (const f of await app.pickFile('.svg,.dxf,.png,.jpg,.jpeg,.webp,.gif,.bmp,.stl,.obj,.nc,.gcode,.tap,.ngc,.cnc,.millfly', true)) await openAny(f); };
async function openAny(f) {
  const ext = (/\.([^.]+)$/.exec(f.name) || [])[1] || '', base = f.name.replace(/\.[^.]+$/, '');
  try {
    if (/^(millfly|json)$/i.test(ext)) { const prev = snapshot(), n = deserialize(await f.text()); resetHistory(prev); app.tab('design'); saveNow(); toast('Opened ' + base, 'good'); if (n.added.length) toast('Added to your bits: ' + n.added.join(', '), '', 7000); if (n.missing) toast(`This project uses a bit you do not have. The ${n.missing} takes its place: check it under Toolpaths.`, 'bad'); }
    else if (/^(nc|gcode|tap|ngc|cnc|gc|txt)$/i.test(ext)) { S.external = { name: f.name, gcode: await f.text(), tool: toolById('').id }; S.op = null; changed(); app.tab('preview'); }
    else if (/^svg$/i.test(ext)) place(importSVG(await f.text()), base);
    else if (/^dxf$/i.test(ext)) place(importDXF(await f.text()), base);
    else if (/^(stl|obj)$/i.test(ext)) await meshDialog(await f.arrayBuffer(), f.name);
    else if (/^image\//.test(f.type) || /^(png|jpe?g|webp|gif|bmp)$/i.test(ext)) await imageDialog(f, base);
    else if (/^(ttf|otf|woff)$/i.test(ext)) await fontFile(f);
    else toast(`Millfly cannot open .${ext} files`, 'bad');
  } catch (e) { toast(`${f.name}: ${e.message}`, 'bad'); }
}
function place({ items, note: n }, name) {
  if (!items.length) throw new Error(n || 'No shapes were found in this file');
  let all = items.flatMap((i) => i.contours); const b = bounds(all.map((c) => flatten(c, 0.1))), st = S.doc.stock;
  if (!b || b.w + b.h < 1e-6) throw new Error('The drawing is empty');
  const shift = (cs) => cs.map((c) => mapContour(c, [1, 0, 0, 1, st.w / 2 - (b.x0 + b.x1) / 2, st.h / 2 - (b.y0 + b.y1) / 2])), group = items.length > 1 ? uid() : undefined;
  const made = items.length > 300 ? [add(pathObject(shift(all), name))] : items.map((i) => add({ ...pathObject(shift(i.contours), i.name === 'Path' || i.name === 'Drawing' ? name : i.name), group }));
  all = null; app.tab('design'); select(made.map((o) => o.id)); commit();
  toast(b.w > st.w || b.h > st.h ? `Added at its real size, ${fmt(b.w, 1)} × ${fmt(b.h, 1)} ${unit()}, which is larger than the material` : `Added, ${fmt(b.w, 1)} × ${fmt(b.h, 1)} ${unit()}`, 'good'); if (n) toast(n, '', 7000);
}
function relief(map, w, h0, height, name) {
  const id = uid(); putAsset(id, map);
  const st = S.doc.stock, f = Math.min(1, (st.w * 0.9) / w, (st.h * 0.9) / h0), o = add({ type: 'relief', name, asset: id, x: st.w / 2, y: st.h / 2, w: w * f, h: h0 * f, body: { height: Math.min(height * f, st.t * 0.8), base: null, combine: 'max' } });
  if (!S.doc.ops.some((p) => p.type === 'rough3d')) { addOp('rough3d', [o.id]); addOp('finish3d', [o.id]); app.sortOps(); } else for (const p of S.doc.ops) if (/3d$/.test(p.type)) p.targets.push(o.id);
  S.op = null; app.tab('design'); select([o.id]); commit();
}
async function meshDialog(buf, name) {
  const tri = parseMesh(buf, name), cv = h('canvas', { width: 320, height: 240 }); let axis = 'z+', k = 1, map;
  const size = h('p.note'), draw = () => { map = meshToMap(tri, axis, 260); shade(cv, map); size.textContent = `${fmt(map.w * k, 1)} × ${fmt(map.h * k, 1)} × ${fmt(map.d * k, 1)} ${unit()}`; };
  draw();
  dialog('Add 3D model', [cv, pick('Side to carve', [['z+', 'Top'], ['z-', 'Bottom'], ['y-', 'Front'], ['y+', 'Back'], ['x+', 'Right'], ['x-', 'Left']], axis, (v) => { axis = v; draw(); }), pick('File units', [[1, 'Millimetres'], [10, 'Centimetres'], [25.4, 'Inches'], [1000, 'Metres']], 1, (v) => { k = +v; draw(); }), size, note('A 3-axis machine carves from above, so undercuts are filled in. Models larger than the material are scaled down to fit.')], [['Cancel', null], ['Add model', () => { const m = meshToMap(tri, axis, 900); relief({ kind: 'height', gw: m.gw, gh: m.gh, data: m.data, masked: true }, m.w * k, m.h * k, m.d * k, name.replace(/\.[^.]+$/, '')); }, 'primary']]);
}
function shade(cv, m) {
  const g2 = cv.getContext('2d'), s = Math.min(cv.width / m.gw, cv.height / m.gh), w = Math.floor(m.gw * s), hh = Math.floor(m.gh * s), im = g2.createImageData(w, hh), at = (x, y) => bilinear(m.data, m.gw, m.gh, x / s, y / s);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const v = at(x, y), l = clamp(0.62 + (v / 65535 - 0.5) * 0.3 - (at(x + 1, y) - at(x - 1, y) + at(x, y + 1) - at(x, y - 1)) / 16000, 0.12, 1), i = (y * w + x) * 4; im.data[i] = 225 * l; im.data[i + 1] = 190 * l; im.data[i + 2] = 150 * l; im.data[i + 3] = m.masked && !v ? 0 : 255; }
  g2.clearRect(0, 0, cv.width, cv.height); g2.putImageData(im, (cv.width - w) / 2, (cv.height - hh) / 2);
}
async function imageDialog(file, name) {
  const im = await readImage(file), cv = h('canvas', { width: 320, height: 240 }), v = { mode: 'trace', threshold: 0.5, invert: false, smooth: 1, w: Math.min(S.doc.stock.w * 0.7, (S.doc.stock.h * 0.7 * im.w) / im.h) }, opts = h('div'); let cs = null, map = null, t = 0;
  const draw = () => { clearTimeout(t); t = setTimeout(() => { if (v.mode === 'trace') { cs = trace(im, v); const g2 = cv.getContext('2d'), s = Math.min(cv.width / im.w, cv.height / im.h); g2.setTransform(1, 0, 0, 1, 0, 0); g2.fillStyle = '#fff'; g2.fillRect(0, 0, cv.width, cv.height); g2.setTransform(s, 0, 0, -s, (cv.width - im.w * s) / 2, (cv.height + im.h * s) / 2); g2.fillStyle = '#1f2329'; g2.fill(path2D(cs), 'evenodd'); g2.setTransform(1, 0, 0, 1, 0, 0); } else { map = imageToMap(im, { invert: v.invert, smooth: v.smooth }); shade(cv, map); } }, 40); };
  const range = (l, k, a, b, st) => { const i = h('input', { type: 'range', min: a, max: b, step: st, value: v[k], oninput: () => { v[k] = +i.value; draw(); } }); return h('label.range', null, h('span', null, l), i); };
  const ui = () => { opts.replaceChildren(...(v.mode === 'trace' ? [range('Threshold', 'threshold', 0.05, 0.95, 0.01), range('Smoothing', 'smooth', 1, 8, 1), toggle('Trace the light areas', v.invert, (x) => { v.invert = x; draw(); })] : [range('Smoothing', 'smooth', 0, 12, 1), toggle('Dark is high', v.invert, (x) => { v.invert = x; draw(); }), note('Works best with a depth map, where light means high. A normal photo gives a rough relief.')])); draw(); };
  ui();
  dialog('Add picture', [seg([['trace', 'Trace outlines'], ['relief', '3D relief']], v.mode, (m) => { v.mode = m; ui(); }), cv, opts, num('Width', 'len', () => v.w, (x) => { v.w = x; }, { min: 1 })], [['Cancel', null], ['Add', () => {
    if (v.mode === 'trace') { cs = trace(im, v); if (!cs.length) { toast('No outlines found. Move the threshold.', 'bad'); return false; } const k = v.w / im.w; place({ items: [{ name, contours: cs.map((c) => mapContour(c, [k, 0, 0, k, 0, 0])) }] }, name); } else { map = imageToMap(im, { invert: v.invert, smooth: v.smooth }); relief(map, v.w, (v.w * im.h) / im.w, 5, name); }
    return true;
  }, 'primary']]);
}
async function fontFile(f, o) {
  const id = 'u' + uid(), data = await f.arrayBuffer(); addFont(id, data); putAsset(id, { kind: 'font', name: f.name, data });
  settings.fonts = (settings.fonts || []).filter((x) => hasFont(x[0])).concat([[id, f.name.replace(/\.[^.]+$/, '')]]); saveSettings();
  if (o) { o.font = id; fitText(o); commit(); } toast('Font added', 'good'); render(true);
}
app.addFontFile = async (o) => { const [f] = await app.pickFile('.ttf,.otf,.woff'); if (f) fontFile(f, o).catch(() => toast('This font could not be read. TTF and OTF fonts work best.', 'bad')); };
app.exportGcode = async () => {
  await latest(); const r = S.result; if (!r || !r.programs.length) return;
  if (r.programs.length === 1) { await saveFile(slug() + '.nc', r.programs[0].gcode, 'text/plain'); return; }
  dialog('Export G-code', [note('This job uses more than one bit. GRBL cannot change bits by itself, so there is one file per bit. Run them in this order and set Z to zero again after each change.'), h('div.list', null, r.programs.map((p, i) => btn(`${i + 1}. ${p.tool.name}`, 'download', () => saveFile(`${slug()} ${i + 1} ${p.tool.name.replace(/[^\w. -]/g, '')}.nc`, p.gcode, 'text/plain'), { class: 'wide' })))], [['Done', null, 'primary']]);
};
app.exportSVG = () => saveFile(slug() + '.svg', exportSVG(S.doc.objects.filter((o) => o.type !== 'relief').map(worldContours), S.doc.stock.w, S.doc.stock.h), 'image/svg+xml');
app.viewCode = async () => { await latest(); const r = S.result; if (!r) return; const p = h('pre.code', { tabIndex: 0 }), show = (i) => { const l = r.programs[i].gcode; p.textContent = l.length > 400000 ? l.slice(0, 400000) + '\n…' : l; }; show(0); dialog('G-code', [r.programs.length > 1 && seg(r.programs.map((q, i) => [i, q.tool.name]), 0, show), p], [['Copy', async () => { await navigator.clipboard.writeText(p.textContent); toast('Copied', 'good'); return false; }], ['Export', () => app.exportGcode(), 'primary']], { class: 'wide' }); };
app.closeExternal = () => { S.external = null; S.result = null; changed(); app.tab('design'); };

// ---------- dialogs ----------
app.toolLibrary = () => {
  const box = h('div.tools'); let cur = null;
  const draw = () => box.replaceChildren(h('div.list', null, settings.tools.map((t) => h('button.li', { type: 'button', class: t === cur ? 'on' : '', onclick: () => { cur = t; draw(); } }, bitIcon(t), h('span', null, t.name, h('small', null, KIND_NAMES[t.kind])))), btn('Add a bit', 'plus', () => { cur = { id: uid(), name: 'New end mill', kind: 'end', d: 4, flutes: 2, flute: 15 }; settings.tools.push(cur); saveSettings(); draw(); }, { class: 'wide' })), cur ? form(cur) : h('div.form', null, note('Choose a bit to change it, or add your own. Measure the cutting diameter with calipers for the best fit.')));
  const form = (t) => { const n = h('input.title', { value: t.name, maxLength: 40, 'aria-label': 'Bit name', onchange: () => { t.name = n.value.trim() || KIND_NAMES[t.kind]; saveSettings(); draw(); } }), f = (l, k, kind, o) => num(l, kind, () => t[k], (v) => { t[k] = v; }, { ...o, done: saveSettings }); return h('div.form', null, n, pick('Type', Object.entries(KIND_NAMES), t.kind, (v) => { t.kind = v; if (v === 'v') { t.angle = t.angle || 60; t.tip = t.tip || 0; } saveSettings(); draw(); }), h('div.g2', null, f('Diameter', 'd', 'len', { min: 0.05, max: 80, digits: 3 }), t.kind === 'v' && f('Full angle', 'angle', 'deg', { min: 5, max: 170 }), t.kind === 'v' && f('Flat tip', 'tip', 'len', { min: 0, max: 10 }), f('Cutting edges', 'flutes', '', { min: 1, max: 8 }), f('Cutting length', 'flute', 'len', { min: 0.1, max: 150 })), settings.tools.length > 1 && btn('Delete this bit', 'trash', () => { settings.tools = settings.tools.filter((x) => x !== t); for (const p of S.doc.ops) { if (p.tool === t.id) p.tool = toolById('').id; if (p.clear === t.id) p.clear = ''; } cur = null; saveSettings(); commit(); draw(); })); };
  draw(); dialog('Your bits', box, [['Done', null, 'primary']], { class: 'wide', closed: () => { changed(); render(true); } });
};
const bitIcon = (t) => { const c = h('canvas', { width: 28, height: 44 }), x = c.getContext('2d'), w = clamp(t.d * 2, 5, 22), m = 14, y = 40, L = m - w / 2, R = m + w / 2; c.style.cssText = 'width:14px;height:22px'; x.fillStyle = '#9aa3ad'; x.fillRect(m - 5, 2, 10, 14); x.fillStyle = '#d9a441'; x.beginPath(); x.moveTo(L, 15); x.lineTo(R, 15); if (t.kind === 'v') { const q = Math.min(24, w / 2 / Math.tan((t.angle * Math.PI) / 360)); x.lineTo(R, y - q); x.lineTo(m, y); x.lineTo(L, y - q); } else if (t.kind === 'ball') { x.lineTo(R, y - w / 2); x.arc(m, y - w / 2, w / 2, 0, Math.PI); } else if (t.kind === 'drill') { x.lineTo(R, y - 5); x.lineTo(m, y); x.lineTo(L, y - 5); } else { x.lineTo(R, y); x.lineTo(L, y); } x.fill(); return c; };
app.machineSettings = () => {
  const m = settings.machine, box = h('div'), f = (l, k, kind, o) => num(l, kind, () => m[k], (v) => { m[k] = v; delete m.read; delete m.guess; }, { min: 1, ...o, done: saveSettings });
  const draw = () => box.replaceChildren(pick('Machine', MACHINES.map((q) => [q.id, q.name]).concat(MACHINES.some((q) => q.id === m.id) ? [] : [[m.id, m.name]]), m.id, (v) => { for (const k of Object.keys(m)) delete m[k]; Object.assign(m, JSON.parse(JSON.stringify(MACHINES.find((q) => q.id === v)))); saveSettings(); draw(); }), m.read ? note('These values were read from your machine.') : m.guess ? note('No published data sheet was found for this model, so these are starting values. The real ones are read from the machine when you connect.', 'warn') : '',
    h('div.g2', null, f('Width (X)', 'w', 'len'), f('Depth (Y)', 'h', 'len'), f('Height (Z)', 'z', 'len'), f('Spindle max', 'rpmMax', '', { suffix: 'rpm' }), f('Spindle min', 'rpmMin', '', { suffix: 'rpm', min: 0 }), f('Max speed XY', 'maxX', 'speed'), f('Max speed Z', 'maxZ', 'speed')), pick('USB speed', [[115200, '115200 (usual)'], [250000, '250000'], [921600, '921600'], [57600, '57600'], [9600, '9600']], settings.baud, (v) => { settings.baud = +v; saveSettings(); }), num('Touch plate thickness', 'len', () => settings.plate, (v) => { settings.plate = v; }, { min: 0, max: 100, done: saveSettings }), h('div.g2', null, num('Safe height', 'len', () => S.doc.safeZ, (v) => { S.doc.safeZ = v; }, { min: 1, max: 80, done: commit, title: 'Height for long moves, above clamps' }), num('Short hops', 'len', () => S.doc.hopZ, (v) => { S.doc.hopZ = v; }, { min: 0.5, max: 80, done: commit, title: 'Height for moves shorter than 25 mm' })),
    h('h3', null, 'Bit changes'), toggle('Lift and move to the front', settings.change.park, (v) => { settings.change.park = v; saveSettings(); }), num('Lift above the material', 'len', () => settings.change.lift, (v) => { settings.change.lift = v; }, { min: 5, max: 150, done: saveSettings, title: 'Keep this lower than the space left above the bit' }), toggle('Play a sound', settings.change.sound, (v) => { settings.change.sound = v; saveSettings(); }), toggle('Show a notification', settings.change.notify, (v) => { settings.change.notify = v; saveSettings(); }));
  draw(); dialog('Machine', box, [['Done', null, 'primary']], { closed: () => { m.maxY = m.maxX; saveSettings(); render(true); } });
};
app.menu = () => menu($('more'), [
  { icon: 'download', label: 'Export G-code', do: app.exportGcode, disabled: !S.result || !S.result.programs.length || !!S.external }, { icon: 'download', label: 'Export drawing as SVG', do: app.exportSVG, disabled: !S.doc.objects.length }, '-',
  { icon: 'plane', label: 'Surfacing wizard', do: () => app.surfacing() }, { icon: 'bits', label: 'Your bits', do: app.toolLibrary }, { icon: 'settings', label: 'Machine', do: app.machineSettings }, { icon: 'check', label: 'Test the machine', do: () => app.testMachine() }, '-',
  { icon: settings.units === 'mm' ? 'check' : null, label: 'Millimetres', do: () => { settings.units = 'mm'; saveSettings(); } }, { icon: settings.units === 'in' ? 'check' : null, label: 'Inches', do: () => { settings.units = 'in'; saveSettings(); } }, '-',
  ...[['auto', 'Match the system'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => ({ icon: settings.theme === k ? 'check' : null, label: l, do: () => { settings.theme = k; saveSettings(); theme(); } })), '-',
  ...[['auto', 'Automatic 3D detail'], ['low', 'Faster 3D'], ['high', 'Finer 3D']].map(([k, l]) => ({ icon: settings.quality === k ? 'check' : null, label: l, do: () => { settings.quality = k; saveSettings(); view.sim = null; resetSim(); target(); } })), '-',
  { icon: null, label: 'Show the tips again', do: () => { settings.tips = {}; saveSettings(); tip(); } }, { icon: null, label: 'Welcome screen', do: () => welcome(app) }, { icon: null, label: 'Keyboard shortcuts', do: shortcuts }]);
const shortcuts = () => dialog('Keyboard shortcuts', h('dl.keys', null, [['V P R C G S T', 'Drawing tools'], ['⌘Z  ⇧⌘Z', 'Undo, redo'], ['⌘C  ⌘V  ⌘D', 'Copy, paste, duplicate'], ['Arrows', 'Nudge 1 mm, with Shift 10 mm'], ['Space + drag', 'Pan'], ['Pinch or ⌘ + scroll', 'Zoom'], ['F', 'Fit to window'], ['Alt + drag', 'Drag a copy'], ['1 2 3 4', 'Design, Toolpaths, Simulate, Machine'], ['Space in Simulate', 'Play or pause'], ['Esc while cutting', 'Pause the machine']].flatMap(([k, t]) => [h('dt', null, k), h('dd', null, t)])), [['Done', null, 'primary']]);

// ---------- playback ----------
const player = (app.player = { t: 0, total: 0, playing: false, auto: false, speed: 10, pi: 0, mi: 0, at: null, live: false });
let checker = null, segs = [];
const progs = () => (S.result ? S.result.programs : []);
const offs = () => { if (S.external) return [0, 0, 0]; const o = origin(); return [o[0], o[1], -zShift()]; };
function resetSim() { view.newSim(); player.pi = player.mi = 0; player.at = null; const p = progs()[0]; if (p) view.sim.setTool(p.tool); }
/** Show the state the current tab calls for. */
function target() {
  if (view.failed) return;
  view.off = offs();
  if (S.tab === 'design' && !g.job) { // design tab: show the shapes themselves, no toolpaths
    view.at = null; view.setMoves([]); view.newSim(); shown = null;
    if (S.doc.objects.some(is3D)) { const r = modelSurface(300); if (r.error) return; const s = view.sim; for (let j = 0; j < s.ny; j++) for (let i = 0; i < s.nx; i++) { s.H[(j + 1) * s.stride + i + 1] = Math.min(0, bilinear(r.H, r.w, r.h, (i / (s.nx - 1)) * (r.w - 1), (j / (s.ny - 1)) * (r.h - 1))); } s.dirty = true; }
    view.draw(); return;
  }
  if (shown !== S.result) { shown = S.result; checker = new Checker(S.doc.stock, settings.machine); segs = segments(); view.setMoves(progs().map((p) => p.moves)); resetSim(); player.total = progs().reduce((s, p) => s + p.time, 0); if (S.tab === 'machine') player.t = g.job ? player.t : 0; else if (!player.playing) player.t = player.total; }
  if (S.tab === 'machine' && !g.job) { player.t = 0; resetSim(); view.at = g.connected ? machineAt() : null; view.tool = progs()[0] ? progs()[0].tool : toolById(''); }
  autoPlay(); tick();
}
/** The job as a list of toolpaths with their start and end times. */
function segments() {
  const out = []; let base = 0;
  progs().forEach((p, pi) => {
    const m = p.moves; let i = 0;
    p.marks.forEach((k, q) => {
      while (i < m.n && m.N[i] < k.line) i++;
      const op = S.doc.ops.find((o) => o.id === k.op), t0 = q ? base + (i ? m.T[i - 1] : 0) : base;
      if (q) out[out.length - 1].t1 = t0;
      out.push({ pi, line: k.line, op: k.op, name: op ? op.name : S.external ? S.external.name : p.names[q] || '', color: COLORS[op ? op.type : 'ext'], t0, t1: base + p.time });
    });
    base += p.time;
  });
  return out;
}
const opAt = (pi, line) => { let s = null; for (const q of segs) if (q.pi === pi && (!s || q.line <= line)) s = q; return s; };
function autoPlay() { if (player.auto && S.tab === 'preview' && !S.busy && player.total) { player.auto = false; player.t = 0; player.playing = true; bar(); } }
/** Open the simulation and play the job from the start. */
app.simulate = () => {
  if (view.failed) { toast('The simulation needs WebGL, which is not available here.', 'bad'); return; }
  if (!S.external && !S.doc.ops.some((o) => o.on)) { toast('Add a toolpath first'); app.tab('toolpaths'); return; }
  app.tab('preview'); app.three = true; player.auto = true; layout();
};
app.seek = (t, play) => { player.t = clamp(t, 0, player.total); player.playing = !!play; bar(); tick(); };
app.simInfo = () => {
  const P = progs(), p = P[player.pi]; if (!p) return null;
  const m = p.moves, i = Math.min(player.mi, m.n - 1), end = player.t >= player.total, o = view.off || [0, 0, 0];
  return { segs, end, start: player.t <= 0, tool: p.tool, seg: opAt(player.pi, m.N[i]), pi: player.pi, line: m.N[i], gcode: p.gcode, feed: m.F[i], fast: !m.K[i], rpm: m.S[i], pos: player.at && player.at.map((v, k) => v - o[k]), left: player.total - player.t, issues: checker ? checker.issues : [], checked: !!checker && checker.p === P.length - 1 && checker.i >= P[P.length - 1].moves.n };
};
let shown = null, raf = 0, lastT = 0;
const tick = () => { if (!raf) { lastT = 0; raf = requestAnimationFrame(frame); } };
function frame(now) {
  raf = 0;
  const dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0; lastT = now;
  if (player.playing) { player.t = Math.min(player.total, player.t + dt * player.speed); if (player.t >= player.total) { player.playing = false; bar(); } }
  const more = advance(player.t, 11);
  if (S.tab === 'preview') { view.at = player.t > 0 && player.t < player.total ? player.at : null; scrubUI(); updateSim(); }
  if (app.three) view.draw();
  if (more || player.playing) raf = requestAnimationFrame(frame);
}
/** Cut until time t, within a frame budget. Returns true when there is more to do. */
function advance(t, ms) {
  const P = progs(), end = performance.now() + ms, sim = view.sim, o = view.off || [0, 0, 0];
  if (!P.length || !sim) return false;
  let base = 0; for (let i = 0; i < player.pi; i++) base += P[i].time;
  const cur = P[player.pi] ? base + (player.mi ? P[player.pi].moves.T[player.mi - 1] : 0) : base;
  if (t < cur - 1e-6) { resetSim(); base = 0; }
  for (let n = 0; ; n++) {
    const p = P[player.pi]; if (!p) return false;
    const m = p.moves;
    if (player.mi >= m.n) { if (player.pi + 1 >= P.length) { player.mi = m.n; return false; } if (t < base + p.time) return false; base += p.time; player.pi++; player.mi = 0; sim.setTool(P[player.pi].tool); continue; }
    if ((n & 31) === 31 && performance.now() > end) return true;
    const i = player.mi, j = i * 3, t1 = base + m.T[i], t0 = base + (i ? m.T[i - 1] : 0), q = m.P, x0 = q[j] + o[0], y0 = q[j + 1] + o[1], z0 = q[j + 2] + o[2]; let x1 = q[j + 3] + o[0], y1 = q[j + 4] + o[1], z1 = q[j + 5] + o[2];
    view.tool = p.tool;
    if (checker && t > t0) { const s = opAt(player.pi, m.N[i]); checker.move(sim, p.tool, m, player.pi, i, [x0, y0, z0], [x1, y1, z1], s && s.op, t0); }
    if (t >= t1) { sim.cut(x0, y0, z0, x1, y1, z1); player.mi++; player.at = [x1, y1, z1]; continue; }
    const f = t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 1; x1 = x0 + (x1 - x0) * f; y1 = y0 + (y1 - y0) * f; z1 = z0 + (z1 - z0) * f;
    if (f > 0) sim.cut(x0, y0, z0, x1, y1, z1); player.at = [x1, y1, z1]; return false;
  }
}
const scrubUI = () => { const r = $('scrub'); if (r) { if (document.activeElement !== r || player.playing) r.value = player.total ? player.t / player.total : 0; r.style.setProperty('--p', (r.value * 100).toFixed(2) + '%'); $('ptime').textContent = `${time(player.t)} / ${time(player.total)}`; } };
app.play = () => { if (!player.total) return; if (player.t >= player.total) player.t = 0; player.playing = !player.playing; bar(); tick(); };

// ---------- machine ----------
app.act = (p) => p.catch((e) => toast(e.message, 'bad'));
const machineAt = () => { const w = g.wpos, o = view.off || offs(); return [w[0] + o[0], w[1] + o[1], w[2] + o[2]]; };
app.connect = async () => {
  try {
    if (native) {
      const list = await callNative('list'); if (!list.length) { toast('No USB machine found. Check the cable and that the machine is switched on.', 'bad'); return; }
      const go = (p) => { app.port = p.path; return link(new NativePort(p.path, settings.baud)); }, usb = list.filter((p) => p.usb);
      if (usb.length === 1) await go(usb[0]); else menu($('conn'), [{ head: 'Choose the port' }, ...(usb.length ? usb : list).map((p) => ({ icon: 'usb', label: p.name, hint: p.path.replace('/dev/', ''), do: () => go(p).catch((e) => toast(e.message, 'bad')) }))]);
    } else {
      const known = await navigator.serial.getPorts(); let p;
      try { p = known.length === 1 ? known[0] : await navigator.serial.requestPort(); } catch (e) { if (e.name === 'NotFoundError') return; throw e; }
      try { await link(new WebPort(p, settings.baud)); } catch (e) { if (known.length === 1 && p.forget) await p.forget().catch(() => {}); throw e; } // next time, let the person choose again
    }
  } catch (e) { toast(e.message, 'bad'); }
};
async function link(port) { await g.connect(port); toast('Connected to ' + (g.version || 'the machine'), 'good'); }
app.connectVirtual = () => { app.virtual = true; return app.act(g.connect(new VirtualPort({ ...settings.machine, speed: 4 })).then(() => toast('Practice machine connected. It runs 4 times faster than a real one.', 'good'))); };
app.disconnect = () => { g.disconnect(); };
g.listen('settings', () => { // trust the machine over the preset
  const s = g.settings, m = settings.machine;
  if (g.port instanceof VirtualPort) return;
  const map = { w: 130, h: 131, z: 132, maxX: 110, maxY: 111, maxZ: 112, accel: 120, accelZ: 122, rpmMax: 30 }; let n = 0;
  for (const k in map) if (s[map[k]] > (k === 'rpmMax' ? 1000 : 0)) { m[k] = Math.round(s[map[k]] * 10) / 10; n++; }
  if (n >= 6) { m.read = true; delete m.guess; if (m.rpmMin > m.rpmMax) m.rpmMin = 0; saveSettings(); toast(`Read from the machine: ${fmt(m.w, 0)} × ${fmt(m.h, 0)} ${unit()} work area, up to ${m.rpmMax} rpm`, 'good'); }
});
let stateWas = '';
g.listen('state', () => { stateWas = ''; pill(); }).listen('status', () => { if (g.state !== stateWas) { const w = stateWas; stateWas = g.state; pill(); if (S.tab === 'machine' && w !== undefined) render(true); bar(); } updateDRO(); testLive(); live(); })
  .listen('message', (t, k) => { toast(t, k); if (k === 'bad' && (g.job || jobRan())) callOut('Needs attention', t, true); }).listen('log', log).listen('job', () => { awake(!!g.job); tip(); if (S.tab === 'machine') render(true); bar(); })
  .listen('toolchange', (p) => changeBit(p)).listen('end', (why, ms) => { ended = Date.now(); if (why === 'done') { toast(`Finished in ${time(ms / 1000)}`, 'good', 12000); callOut('Job finished', `Cut in ${time(ms / 1000)}.`); player.t = player.total; tick(); } bar(); });
const pill = () => { $('conn').replaceChildren(h('i.lamp', { class: g.state }), h('span', null, g.connected ? stateName(g) : g.state === 'connecting' ? 'Connecting…' : 'Connect machine')); if (S.tab === 'machine') render(true); };
$('conn').onclick = () => app.tab('machine');
let lock = null, ended = 0;
const jobRan = () => Date.now() - ended < 3000; // a job that just broke off
function awake(on1) { if (native) { callNative('awake', { on: on1 }); return; } if (on1 && navigator.wakeLock) navigator.wakeLock.request('screen').then((l) => { lock = l; }).catch(() => {}); else if (!on1 && lock) { lock.release(); lock = null; } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && g.job && !native) awake(true); });
/** Follow the real bit: find the move it is on, and carve the preview up to there. */
function live() {
  const at = machineAt(), j = g.job; editor.machine = g.connected && S.tab === 'machine' ? at : null;
  if (j && j.programs === app.jobPrograms && !j.waiting) {
    const P = progs(), p = P[j.index];
    if (p && j.meta.result === S.result) {
      const m = p.moves, w = g.wpos, upto = j.done ? j.lines[Math.min(j.done, j.lines.length) - 1].n : 0; let best = 1e9, bi = -1, bf = 0;
      for (let i = j.cur && j.curP === j.index ? j.cur : 0, c = 0; i < m.n && m.N[i] <= upto && c < 60000; i++, c++) { const a = i * 3, q = m.P, dx = q[a + 3] - q[a], dy = q[a + 4] - q[a + 1], dz = q[a + 5] - q[a + 2], L = dx * dx + dy * dy + dz * dz, f = L ? clamp(((w[0] - q[a]) * dx + (w[1] - q[a + 1]) * dy + (w[2] - q[a + 2]) * dz) / L, 0, 1) : 0, d2 = Math.hypot(q[a] + dx * f - w[0], q[a + 1] + dy * f - w[1], q[a + 2] + dz * f - w[2]); if (d2 < best - 1e-4) { best = d2; bi = i; bf = f; } if (best < 0.02 && d2 > 1) break; }
      if (bi >= 0 && best < 2) { j.cur = bi; j.curP = j.index; let t = 0; for (let i = 0; i < j.index; i++) t += P[i].time; const t0 = bi ? m.T[bi - 1] : 0; player.t = t + t0 + (m.T[bi] - t0) * bf; tick(); }
    }
    progress();
  }
  if (S.tab === 'machine') { view.at = g.connected ? at : null; if (app.three) view.draw(); else editor.draw(); }
}
/** What has been set since connecting. Z counts only for the bit it was set with. */
app.zeros = { x: false, y: false, z: null }; app.skipped = {}; app.traced = null;
app.nextTool = () => { const j = g.job, p = j && j.waiting ? j.programs[j.index + 1] : S.result && S.result.programs[0]; return p ? p.tool : null; };
g.listen('zero', (a) => { const t = app.nextTool(); if (a.includes('X')) app.zeros.x = true; if (a.includes('Y')) app.zeros.y = true; if (/[XY]/.test(a)) app.traced = null; if (a.includes('Z')) app.zeros.z = t ? t.id : null; if (S.tab === 'machine') render(true); if (changeDlg) changeDlg.classList.toggle('set', !!t && app.zeros.z === t.id); })
  .listen('state', () => { if (g.state === 'connecting') { app.zeros = { x: false, y: false, z: null }; app.skipped = {}; app.traced = null; } });
initTest(app, () => { if (S.tab === 'machine') render(true); bar(); }, () => { app.zeros = { x: false, y: false, z: null }; app.skipped = {}; app.traced = null; });
app.testMachine = () => { app.testing = true; app.tab('machine'); render(true); };
app.saveReport = (t) => saveFile('machine-test.txt', t, 'text/plain');
app.zero = (a) => app.act(g.zero(a).then(() => toast(a === 'XY' ? 'X and Y are zero here' : `${a} is zero here`, 'good')));
app.home = () => app.act(g.home()).then(() => render(true));
app.goZero = () => { const f = settings.jogFeed; app.act((async () => { if (g.wpos[2] < S.doc.safeZ) await g.jogTo([null, null, S.doc.safeZ + zShift()], Math.min(f, 800)); await g.jogTo([0, 0, null], f); })()); };
app.trace = async () => { await latest(); const b = jobBounds(), r = S.result; if (b) app.act(g.trace(b, S.doc.safeZ + zShift(), Math.max(1000, settings.jogFeed)).then(() => { app.traced = r; if (S.tab === 'machine') render(true); })); };
app.probe = () => dialog('Touch plate', [note('Clip the wire to the bit, put the plate on the material under it, and lower the bit to about 5 mm above the plate.'), note(`Check first: touch the plate to the bit. The light should turn on.`), h('p.pins', { id: 'pins' }), num('Plate thickness', 'len', () => settings.plate, (v) => { settings.plate = v; }, { min: 0, max: 100, done: saveSettings })], [['Cancel', null], ['Find the surface', () => { const st = zShift(); app.act(g.probeZ(settings.plate + st).then(() => toast('Z is set. Remove the plate and the clip.', 'good'))); }, 'primary']]);
setInterval(() => { const p = $('pins'); if (p) { const t = g.pins.includes('P'); p.textContent = t ? 'Touching' : 'Not touching'; p.classList.toggle('on', t); } }, 200);
const ENDS = ['pointerup', 'pointercancel', 'blur'];
/** Tap for one step, hold to move. The release is watched on the window, so it counts wherever it happens and whatever is redrawn meanwhile. */
app.holdJog = (b, dir) => {
  let t = 0, held = false; const feed = () => (dir[2] ? Math.min(settings.jogFeed, settings.machine.maxZ) : Math.min(settings.jogFeed, settings.machine.maxX));
  b.addEventListener('pointerdown', (e) => { if (e.button || b.disabled) return; e.preventDefault(); held = false; for (const k of ENDS) addEventListener(k, up, true); t = setTimeout(() => { held = true; g.startJog(dir, feed()); }, 280); });
  const up = (e) => { for (const k of ENDS) removeEventListener(k, up, true); if (!t) return; clearTimeout(t); t = 0; if (held) g.stopJog(); else if (e.type === 'pointerup') step(dir); };
  b.addEventListener('click', (e) => { if (e.detail === 0) step(dir); });
  const step = (q) => app.act(g.jog(q.map((v) => v * settings.jogStep), feed()));
};
addEventListener('blur', () => g.stopJog()); // never keep moving when the window loses focus
document.addEventListener('visibilitychange', () => { if (document.hidden) g.stopJog(); });

app.start = async () => {
  await latest(); const r = S.result; if (!r || !r.programs.length) { toast('Add a toolpath first'); app.tab('toolpaths'); return; }
  app.testing = false;
  if (!g.connected) { app.tab('machine'); toast('Connect the machine first'); return; }
  if (g.state !== 'Idle') { toast(g.state === 'Alarm' ? 'Home or unlock the machine first' : 'Wait until the machine is ready', 'bad'); return; }
  app.tab('machine');
  const b = jobBounds(), m = settings.machine, issues = [], w = Object.entries(r.warnings).flatMap(([, l]) => l), top = zShift() + S.doc.safeZ;
  if (b.x1 - b.x0 > m.w + 0.01 || b.y1 - b.y0 > m.h + 0.01) issues.push(`The job is larger than the machine can reach (${fmt(m.w, 0)} × ${fmt(m.h, 0)} ${unit()}).`);
  else if (g.homed && g.settings[130]) { // position is known, so check the real reach (GRBL counts down from the switches, or up from zero)
    const T = [g.settings[130], g.settings[131], g.settings[132]], neg = g.mpos.some((v) => v < -0.5), lo = [b.x0, b.y0, b.z0], hi = [b.x1, b.y1, top];
    ['X', 'Y', 'Z'].forEach((a, i) => { const p = lo[i] + g.wco[i], q = hi[i] + g.wco[i], A = neg ? -T[i] : 0, B = neg ? 0 : T[i]; if (p < A - 0.05 || q > B + 0.05) issues.push(`From this zero point the job goes ${fmt(Math.max(A - p, q - B), 1)} ${unit()} past the end of ${a}.`); });
  }
  if (Math.abs(g.wpos[2]) > 60) issues.push('Z zero looks far from the bit. Check that you set it on this material.');
  if (checker && shown === r) for (const q of checker.issues) if (q.kind !== 'reach') { const [t, d] = TROUBLE[q.kind](q); issues.push(`${t} (line ${q.line + 1}): ${d}. See Simulate.`); }
  const checks = [`The ${r.programs[0].tool.name} is fitted and tight`, `X and Y are zero at the ${S.doc.zero.xy === 'c' ? 'centre' : 'front left corner'} of the material`, `Z is zero on the ${S.doc.zero.z === 'bottom' ? 'machine bed' : 'top of the material'}`, 'The material is clamped, and clamps are out of the way', 'Eye protection is on, and the power switch is within reach'];
  dialog('Ready to cut?', [issues.map((t) => note(t, 'warn')), h('ul.checks', null, (S.external ? checks.slice(3).concat(['Zero is set where this G-code expects it']) : checks).map((t) => h('li', null, icon('check', 18), t))), w.length ? h('details', null, h('summary', null, `${w.length} note${w.length > 1 ? 's' : ''} from the toolpaths`), w.map((t) => note(t))) : null, note(`About ${time(r.total)}${r.programs.length > 1 ? `, with ${r.programs.length - 1} bit change${r.programs.length > 2 ? 's' : ''}` : ''}. The spindle starts by itself if the machine controls it; otherwise switch it on now.`)], [['Cancel', null], [issues.length ? 'Start anyway' : 'Start cutting', () => { if (S.result !== r || !g.connected || g.job) { toast('Something changed meanwhile. Press Start cutting again.', 'bad'); return; } allowAlerts(); player.t = 0; player.playing = false; resetSim(); app.jobPrograms = r.programs; g.start(r.programs, { result: r, park: parkSpot() }); }, issues.length ? 'danger' : 'go']]);
};
let changeDlg = null;
/** Where the bit waits to be changed: above the front edge of the job, which the job itself reaches. */
function parkSpot() {
  const c = settings.change, b = jobBounds(); if (!c.park || !b || S.external) return null;
  const top = zShift(); return { x: (b.x0 + b.x1) / 2, y: b.y0, z: top + Math.max(c.lift, S.doc.safeZ), min: top + S.doc.safeZ - 0.1, feed: Math.min(3000, settings.machine.maxX) };
}
try { const w = new Worker('js/tick.js'), fs = new Set(); w.onmessage = () => fs.forEach((f) => f()); w.onerror = () => { g.ticker = null; }; g.ticker = (f) => { fs.add(f); return () => fs.delete(f); }; } catch (e) { /* the page's own timer is used */ }
function changeBit(p) {
  app.tab('machine'); if (changeDlg) changeDlg.remove();
  changeDlg = h('div.change', { role: 'status' }, h('div', null, h('strong', null, `Fit the ${p.tool ? p.tool.name : 'next bit'}`), h('span', null, 'Wait until the spindle has stopped, or switch it off by hand. Change the bit, lower it to the same surface as before and set Z. Keep X and Y as they are.'), h('div.gbtn', null, btn('Set Z here', 'target', () => app.zero('Z')), btn('Touch plate', 'probe', () => app.probe()))), btn('Continue', 'play', async (e, sure) => {
    if (!sure && app.zeros.z !== p.tool.id) { dialog('Z is not set for this bit', [note(`The ${p.tool.name} probably sticks out by a different length than the last bit. Without a new Z zero it can cut too deep, or not at all.`)], [['Continue anyway', () => { go1(); }], ['Go back', null, 'primary']]); return; }
    go1(); }, { class: 'go' }));
  const go1 = () => { if (g.state !== 'Idle') { toast('Wait until the machine is ready'); return; } changeDlg.remove(); changeDlg = null; g.continueJob(); };
  $('stage').append(changeDlg);
  callOut('Change the bit', `Fit the ${p.tool ? p.tool.name : 'next bit'}, set Z to zero, then press Continue.`, true);
}
g.listen('end', () => { hush(); if (changeDlg) { changeDlg.remove(); changeDlg = null; } });

// ---------- bottom bar ----------
function bar() {
  const el = $('bar'), r = S.result, j = g.job; if (waits(el, bar)) return;
  if (app.test && app.test.busy) { // on every tab, so Stop is always within reach
    el.replaceChildren(h('div.jobinfo', null, h('strong', null, app.test.halting ? 'Stopping…' : 'Testing'), h('small', null, testName())), h('span.sp'), btn('Stop', 'stop', () => app.test.stop(), { class: 'danger', disabled: app.test.halting })); return;
  }
  if (j) {
    el.replaceChildren(...[h('div.jobinfo', null, h('strong', { id: 'jobt' }), h('small', { id: 'jobs' })), h('div.prog', { role: 'progressbar', 'aria-label': 'Progress' }, h('i', { id: 'jobp' })), j.waiting ? null : j.paused ? btn('Continue', 'play', () => g.resume(), { class: 'go', disabled: j.halted || g.state !== 'Hold' }) : btn('Pause', 'pause', () => g.pause(), { class: 'big', disabled: j.halted }), btn(j.halted ? 'Stopping…' : 'Stop', 'stop', () => g.stop(), { class: 'danger', disabled: j.halted })].filter(Boolean));
    progress(); return;
  }
  const left = h('div.jobinfo', null, r && r.programs.length ? [h('strong', null, S.busy ? 'Calculating…' : 'About ' + time(r.total)), h('small', null, `${r.programs.length} bit${r.programs.length > 1 ? 's' : ''}, ${material().name.toLowerCase()}`)] : [h('strong', null, S.busy ? 'Calculating…' : 'No toolpaths yet'), h('small', null, `${fmt(S.doc.stock.w)} × ${fmt(S.doc.stock.h)} × ${fmt(S.doc.stock.t)} ${unit()}`)]);
  let mid = h('span.sp');
  if (S.tab === 'preview' && r && r.programs.length) { const sc = h('input', { type: 'range', id: 'scrub', min: 0, max: 1, step: 0.0005, value: 1, 'aria-label': 'Position in the job', oninput: () => { player.playing = false; player.t = sc.value * player.total; tick(); } }); mid = h('div.play', null, ibtn(player.playing ? 'Pause' : 'Play', player.playing ? 'pause' : 'play', app.play, { size: 20 }), sc, h('output', { id: 'ptime' }), pick('', [[1, '1×'], [4, '4×'], [10, '10×'], [30, '30×'], [100, '100×'], [300, '300×']], player.speed, (v) => { player.speed = +v; }));
    sc.before(h('div.track', null, h('div.segs', { 'aria-hidden': 'true' }, segs.map((s) => h('i', { title: s.name, style: `flex:${Math.max(0.001, s.t1 - s.t0)};background:${s.color}` }))))); sc.previousSibling.append(sc); }
  else if ((S.tab === 'design' || S.tab === 'toolpaths') && r && r.programs.length) mid = [mid, btn('Simulate', 'play', () => app.simulate())];
  if (!S.external && !S.doc.ops.length && (S.tab === 'design' || S.tab === 'toolpaths')) { // nothing to cut yet: offer the next step instead of buttons that cannot work
    el.replaceChildren(left, h('span.sp'), S.doc.objects.length ? btn('Suggest toolpaths', 'check', () => { app.suggest(); app.tab('toolpaths'); }, { class: 'primary big' }) : btn('Choose a design', 'star', () => app.newDoc(), { class: 'primary big' })); return;
  }
  el.replaceChildren(left, ...[].concat(mid), btn('Export G-code', 'download', () => app.exportGcode(), { disabled: !r || !r.programs.length || !!S.external }), btn('Start cutting', 'play', () => app.start(), { class: 'go', disabled: !r || !r.programs.length }));
  scrubUI();
}
function progress() {
  const j = g.job, t = $('jobt'); if (!j || !t) return;
  const f = player.total ? clamp(player.t / player.total, 0, 1) : 0, spent = (Date.now() - j.started - j.pausedMs - (j.pauseAt ? Date.now() - j.pauseAt : 0)) / 1000, plan = player.total * (1 - f);
  const left = f > 0.03 ? plan * (0.5 + 0.5 * clamp(spent / (player.t || 1), 0.1, 3)) : plan;
  t.textContent = j.waiting && !j.halted ? (j.moving ? 'Moving clear…' : 'Change the bit') : j.halted ? 'Stopping…' : j.paused ? 'Paused' : `${Math.floor(f * 100)}%, ${time(left)} left`;
  $('jobs').textContent = `Bit ${j.index + 1} of ${j.progs.length}: ${j.programs[j.index].tool ? j.programs[j.index].tool.name : ''}`; $('jobp').style.transform = `scaleX(${f})`;
}

// ---------- top bar, keys, drag and drop ----------
const undoB = ibtn('Undo (⌘Z)', 'undo', undo), redoB = ibtn('Redo (⇧⌘Z)', 'redo', redo);
$('files').append(ibtn('New project', 'new', () => app.newDoc()), ibtn('Open (⌘O)', 'open', () => app.open()), ibtn('Save (⌘S)', 'save', () => app.save()), h('i.sep'), undoB, redoB);
$('more').append(icon('settings')); $('more').onclick = app.menu;
const hist = () => { undoB.disabled = !canUndo(); redoB.disabled = !canRedo(); };
on('failed', (m) => toast('The toolpaths could not be calculated: ' + m, 'bad')); on('change doc', hist); on('busy result', () => { bar(); }); on('result', () => { if (app.three) target(); }); on('change', () => { if (app.three && S.tab === 'design') target(); if (S.tab !== 'design') bar(); }); on('settings', () => { bar(); rail(); });
let nudged = 0;
addEventListener('keydown', (e) => {
  if (document.querySelector('.veil') || $('menu')) return;
  const cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox';
  if (cmd && native && 'soine'.includes(k)) return; // the Mac menu handles these
  if (cmd && k === 's') { e.preventDefault(); app.save(); return; } if (cmd && k === 'o') { e.preventDefault(); app.open(); return; }
  if (e.key === 'Escape' && g.job && g.job.moving) { e.preventDefault(); g.stop(); return; }
  if (e.key === 'Escape' && g.job && !g.job.waiting) { e.preventDefault(); if (!g.job.paused) g.pause(); return; }
  if (e.key === 'Escape' && app.test.busy) { e.preventDefault(); app.test.stop(); return; }
  if (typing) return;
  if (cmd) {
    if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); } else if (k === 'y') { e.preventDefault(); redo(); }
    else if (S.tab === 'design') { if (k === 'a') { e.preventDefault(); select(S.doc.objects.map((o) => o.id)); } else if (k === 'c' || k === 'x') { if (S.sel.size) { clip = selected().map((o) => JSON.parse(JSON.stringify(o))); if (k === 'x') app.remove(); } } else if (k === 'v' && clip) { cloneAll(clip.map((o) => ({ ...o, id: objById(o.id) ? o.id : '' })), 10); clip = selected().map((o) => JSON.parse(JSON.stringify(o))); } else if (k === 'd') { e.preventDefault(); app.duplicate(); } }
    return;
  }
  const arrow = { ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0], ArrowUp: [0, 1, 0], ArrowDown: [0, -1, 0], PageUp: [0, 0, 1], PageDown: [0, 0, -1] }[e.key];
  if (arrow && document.activeElement.type !== 'range') {
    if (S.tab === 'machine' && app.test.busy) { e.preventDefault(); return; }
    if (S.tab === 'machine' && g.connected && !(app.test.ask && app.test.ask.id === 'dist') && (!g.job || (g.job.waiting && !g.job.moving))) { e.preventDefault(); const f = arrow[2] ? Math.min(settings.jogFeed, settings.machine.maxZ) : settings.jogFeed; if (!e.repeat) { if (g.state === 'Idle' || g.state === 'Jog') app.act(g.jog(arrow.map((v) => v * settings.jogStep), f)); } else if (!g.held) g.startJog(arrow, f); return; }
    if (S.tab === 'design' && S.sel.size && !arrow[2]) { e.preventDefault(); const s = e.shiftKey ? 10 : settings.units === 'in' ? 25.4 / 16 : 1; for (const o of selected()) { o.x += arrow[0] * s; o.y += arrow[1] * s; } commit('nudge' + (nudged || (nudged = 1))); return; }
  }
  if (e.key === ' ') { if (S.tab === 'preview') { if (document.activeElement.tagName !== 'BUTTON') { e.preventDefault(); app.play(); } } else if (!e.repeat && document.activeElement.tagName !== 'BUTTON') { editor.space = true; editor.c.style.cursor = 'grab'; } return; }
  if (e.key === 'Escape') { if (editor.pen) editor.penEnd(false); else if (editor.node) editor.endNodes(); else if (editor.tool !== 'select') editor.setTool('select'); else if (S.tab === 'toolpaths') app.pickOp(null); else select([]); }
  else if (e.key === 'Enter' && editor.pen) editor.penEnd(false);
  else if ((e.key === 'Backspace' || e.key === 'Delete') && S.tab === 'design') { e.preventDefault(); app.remove(); }
  else if (k === 'f') fit(); else if (k >= '1' && k <= '4' && k.length === 1) app.tab(TABS[k - 1][0]);
  else if (S.tab === 'design') { if (k === 't') { e.preventDefault(); app.addText(); } else { const t = TOOLS.find((q) => q[2].toLowerCase() === k); if (t) { if (app.three) { app.three = false; layout(); } editor.setTool(t[0]); } } }
});
addEventListener('keyup', (e) => { if (e.key === ' ') { editor.space = false; editor.c.style.cursor = ''; } if (/^(Arrow|Page)/.test(e.key)) g.stopJog(); });
editor.onmenu = (e, o) => { if (S.tab !== 'design') return; if (o && !S.sel.has(o.id)) select([o.id]); const n = S.sel.size; menu({ x: e.clientX, y: e.clientY }, [{ label: 'Duplicate', key: '⌘D', do: app.duplicate, disabled: !n }, { label: 'Delete', key: '⌫', do: app.remove, disabled: !n }, '-', { label: 'Bring to front', disabled: !n, do: () => { const s = selected(); S.doc.objects = S.doc.objects.filter((q) => !S.sel.has(q.id)).concat(s); commit(); } }, { label: 'Send to back', disabled: !n, do: () => { const s = selected(); S.doc.objects = s.concat(S.doc.objects.filter((q) => !S.sel.has(q.id))); commit(); } }, { label: 'Centre on the material', disabled: !n, do: () => app.align('sheet') }, '-', { label: 'Select all', key: '⌘A', do: () => select(S.doc.objects.map((q) => q.id)) }]); };
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drop'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
addEventListener('drop', async (e) => { e.preventDefault(); document.body.classList.remove('drop'); for (const f of [...e.dataTransfer.files]) await openAny(f); });
addEventListener('beforeunload', (e) => { saveNow(); if (g.job) { e.preventDefault(); e.returnValue = ''; } });
if (native) onNative((m) => { if (m.event === 'menu') { const a = { new: app.newDoc, open: app.open, import: app.importFile, save: app.save, export: app.exportGcode, undo, redo }[m.name]; if (a) a(); } if (m.event === 'file') { const u = Uint8Array.from(atob(m.data), (c) => c.charCodeAt(0)); openAny(new File([u], m.name)); } });

// ---------- examples ----------
const example = (id) => () => useTemplate(TEMPLATES.find((t) => t.id === id), {}, app, true), signDoc = example('sign'), domeDoc = example('dish');
app.examples = { signDoc, domeDoc }; app.saveNow = saveNow; app.rebuild = rebuild; app.S = S; app.openAny = openAny; app.assets = assets; app.ensureFonts = ensureFonts; app.RT = RT;

// ---------- go ----------
initPanels($('panel'), app); layout(); pill(); hist();
(async () => {
  const saved = await loadAutosave();
  if (saved) { try { deserialize(saved); } catch (e) { await signDoc(); } } else await signDoc();
  hist(); editor.fit(); document.body.classList.add('ready'); app.ready = true;
  if (!settings.seen && !saved) welcome(app);
  if (native) callNative('ready');
})();
if (!native && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
