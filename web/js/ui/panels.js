// The right-hand panel for each step: Design, Toolpaths, Simulate, Machine.
import { S, on, settings, saveSettings, selected, select, commit, changed, add, selBox, OPS, addOp, opById, opTargets, speeds, setBit, toolById, cutOf, is3D, uid, material, materialItems, tune, tunedFor, forget, roughBefore, usualStep, jobBounds, ensureFonts, objById } from '../state.js';
import { FONTS, fitText, boxOf, worldPolys, pathObject, polyContours, hasFont } from '../core/shapes.js';
import { MACHINES, KIND_NAMES } from '../core/library.js';
import { unite, diff, intersect, offset, union } from '../core/geom.js';
import { RT } from '../grbl/controller.js';
import { waits, h, icon, btn, ibtn, num, pick, toggle, seg, toast, fmt, unit, time, dialog } from './dom.js';
import { materialDialog, useMaterial, NEW } from './materials.js';
import { COLORS, thumb } from './editor2d.js';
import { testCards } from './test.js';
import { ballStep } from '../core/toolpaths.js';
import { depthShort, depthText, sideView, gauge } from './section.js';

let host, app, key = '', fields = [];
const track = (el) => { fields.push(el); return el; };
const N = (...a) => track(num(...a));
const card = (title, ...kids) => h('section.card', null, title && h('h3', null, title), ...kids);
const row = (...k) => h('div.row', null, ...k), grid = (...k) => h('div.g2', null, ...k), note = (t, c = '') => h('p.note', { class: c }, t);

export function initPanels(el, a) {
  host = el; app = a;
  on('select tab op', () => render(true)); on('change', () => render()); on('settings', () => render(true)); on('live', refresh);
  on('result busy', () => { if (S.tab === 'toolpaths' || S.tab === 'preview') render(true); });
}
const refresh = () => fields.forEach((f) => f.refresh && f.refresh());
function structure() {
  const s = selected(), op = opById(S.op);
  return [S.tab, s.map((o) => o.id + o.type + o.font + o.align + (o.body ? o.body.profile + o.body.combine + o.body.invert : '') + o.group), S.doc.objects.length, S.doc.ops.map((o) => [o.id, o.on, o.tool, o.name, o.targets.length]), op && [op.side, op.through, op.tabs, op.clear, op.dir, op.area, op.dogbones, op.climb], S.doc.stock.mat, S.doc.zero, S.doc.name].join('~') + JSON.stringify(S.doc.zero);
}
export function render(force) {
  const k = structure();
  if (!force && k === key) { refresh(); return; }
  if (waits(host, () => render(true))) return;
  key = k; fields = [];
  const Q = 'input,select,button,textarea', a = document.activeElement, i = host.contains(a) ? [...host.querySelectorAll(Q)].indexOf(a) : -1, y = host.scrollTop, caret = i >= 0 && a.selectionStart !== undefined && a.tagName === 'TEXTAREA' ? a.selectionStart : null, tab = host.dataset.tab;
  if (i >= 0 && a.tagName === 'INPUT' && a.type === 'text' && a.blur) a.blur();
  host.replaceChildren(...{ design, toolpaths, preview, machine }[S.tab]().filter(Boolean));
  host.dataset.tab = S.tab; host.scrollTop = tab === S.tab ? y : 0;
  if (i >= 0) { const f = host.querySelectorAll(Q)[i]; if (f && f.tagName === a.tagName) { f.focus({ preventScroll: true }); if (caret !== null) f.setSelectionRange(caret, caret); } }
}
const set = (o, k, v) => { o[k] = v; };

// ---------- design ----------
function design() {
  const s = selected();
  if (!s.length) return [project(), stockCard(), zeroCard(), S.doc.objects.length ? layers() : card('Getting started', note('Start from a ready-made design, draw with the tools on the left, or drop in an SVG, DXF, picture or STL file.'), btn('Choose a design', 'star', () => app.newDoc(), { class: 'primary wide' }), btn('Use a wizard', 'wand', () => app.wizards(), { class: 'wide' }), btn('Import a file', 'import', () => app.importFile(), { class: 'wide' }))];
  const one = s.length === 1 ? s[0] : null;
  return [head(s, one), one && one.type === 'text' && textCard(one), place(s, one), one && shapeCard(one), s.length > 1 && combine(s), howCut(s), s.length === 1 && body(one), more(s, one)];
}
const project = () => { const i = h('input.title', { value: S.doc.name, 'aria-label': 'Project name', maxLength: 60, onchange: () => { S.doc.name = i.value.trim() || 'Untitled'; commit(); }, onkeydown: (e) => { if (e.key === 'Enter') i.blur(); e.stopPropagation(); } }); return h('div.phead', null, i, S.kept ? h('span.soft.kept', { title: 'Your work is kept on this computer as you go. Use Save for a copy you can move or share.' }, icon('check', 14), 'Kept') : null); };
function stockCard() {
  const st = S.doc.stock, lim = settings.machine;
  return card('Material', row(pick('', [...materialItems(), [NEW, 'New material…']], st.mat, (v) => { if (v !== NEW) { useMaterial(v); return; } render(true); materialDialog(null, useMaterial); }, { class: 'grow', title: 'Material' }), material().own && ibtn('Change this material', 'settings', () => materialDialog(st.mat))),
    grid(N('Width', 'len', () => st.w, (v) => set(st, 'w', v), { min: 5, max: 5000, done: commit }), N('Depth', 'len', () => st.h, (v) => set(st, 'h', v), { min: 5, max: 5000, done: commit, title: 'Front to back' }), N('Thickness', 'len', () => st.t, (v) => set(st, 't', v), { min: 0.1, max: 500, done: commit })),
    st.w > lim.w || st.h > lim.h ? note(`Larger than the ${lim.name} can reach (${fmt(lim.w, 0)} × ${fmt(lim.h, 0)} ${unit()}).`, 'warn') : null);
}
function zeroCard() {
  const z = S.doc.zero;
  return card('Zero point', note('Where you will set X, Y and Z to zero on the machine.'), seg([['fl', 'Front left'], ['c', 'Centre']], z.xy, (v) => { z.xy = v; commit(); }, { label: 'XY zero' }), seg([['top', 'Top of material'], ['bottom', 'Machine bed']], z.z, (v) => { z.z = v; commit(); }, { label: 'Z zero' }));
}
const ICON = { rect: 'rect', ellipse: 'ellipse', polygon: 'polygon', star: 'star', text: 'text', path: 'pen', relief: 'finish3d' };
const label = (o) => (o.type === 'text' ? o.text.replace(/\n/g, ' ') || 'Text' : o.name);
const layers = () => card('Objects', h('div.list', null, S.doc.objects.slice().reverse().slice(0, 200).map((o) => h('button.li', { type: 'button', onclick: (e) => select([o.id], e.shiftKey), onpointerenter: () => app.editor.hover !== o.id && ((app.editor.hover = o.id), app.editor.draw()), onpointerleave: () => { app.editor.hover = null; app.editor.draw(); } }, icon(ICON[o.type], 16), h('span', null, label(o)), S.doc.ops.filter((p) => p.targets.includes(o.id)).slice(0, 4).map((p) => h('i.dot', { style: 'background:' + COLORS[p.type], title: p.name }))))));
function head(s, one) {
  return h('div.phead', null, icon(one ? ICON[one.type] : 'group', 20), track(Object.assign(h('strong', null, one ? label(one) : `${s.length} objects`), { refresh() { if (one) this.textContent = label(one); } })), h('span.sp'), ibtn('Duplicate (⌘D)', 'copy', () => app.duplicate()), ibtn('Delete (⌫)', 'trash', () => app.remove()));
}
function textCard(o) {
  const refit = () => { const l = boxOf(o).x0, r = boxOf(o).x1; if (hasFont(o.font)) fitText(o); else ensureFonts(); if (o.align === 'left' && !o.rot) o.x = l + o.w / 2; if (o.align === 'right' && !o.rot) o.x = r - o.w / 2; };
  const ta = h('textarea', { value: o.text, rows: Math.min(5, o.text.split('\n').length + 0), 'aria-label': 'Text', id: 'textbox', spellcheck: false, oninput: () => { o.text = ta.value; ta.rows = Math.min(5, ta.value.split('\n').length); refit(); commit('text' + o.id); }, onkeydown: (e) => { if (e.key === 'Escape') ta.blur(); e.stopPropagation(); } });
  const own = settings.fonts || [];
  return card(null, ta, row(pick('', FONTS.concat(own.filter((f) => hasFont(f[0]))).concat(FONTS.concat(own).some((f) => f[0] === o.font) ? [] : [[o.font, 'Project font']]).concat([['+', 'Add a font file…']]), o.font, (v) => { if (v === '+') { app.addFontFile(o); render(true); return; } o.font = v; refit(); commit(); }, { class: 'grow' }), seg([['left', 'Left', 'alignl'], ['center', 'Centre', 'alignc'], ['right', 'Right', 'alignr']], o.align || 'center', (v) => { o.align = v; refit(); commit(); }, { label: 'Alignment' })),
    grid(N('Size', 'len', () => o.size, (v) => { o.size = v; refit(); }, { min: 1, max: 2000, done: commit, live: changed }), N('Spacing', 'pct', () => o.spacing || 0, (v) => { o.spacing = v; refit(); }, { min: -0.3, max: 3, done: commit, live: changed })));
}
function place(s, one) {
  const b = () => selBox(s) || { x0: 0, y0: 0, w: 0, h: 0 }, shift = (k, v) => s.forEach((o) => { o[k] += v; });
  const scale = (f) => { const c = b(); s.forEach((o) => { o.x = c.x0 + (o.x - c.x0) * f; o.y = c.y0 + (o.y - c.y0) * f; o.w *= f; o.h *= f; if (o.r) o.r *= f; if (o.type === 'text') { o.size *= f; fitText(o); } }); };
  const locked = one && ['text'].includes(one.type), prop = one && ['path', 'relief', 'star', 'polygon'].includes(one.type);
  const dim = (k, j) => (v) => { if (!one) { scale(v / b()[k]); return; } const q = b(), f = v / one[k]; if (locked || (prop && settings.ratio !== false)) { one.w *= f; one.h *= f; if (locked) { one.size *= f; fitText(one); } } else one[k] = v; const n = b(); one.x += q.x0 - n.x0; one.y += q.y0 - n.y0; void j; };
  const o = { done: commit, live: changed };
  return card(null, grid(N('Left', 'len', () => b().x0, (v) => shift('x', v - b().x0), o), N('Front', 'len', () => b().y0, (v) => shift('y', v - b().y0), o), N('Width', 'len', () => (one ? one.w : b().w), dim('w'), { ...o, min: 0.1 }), N('Height', 'len', () => (one ? one.h : b().h), dim('h'), { ...o, min: 0.1 }), one && N('Angle', 'deg', () => one.rot, (v) => { one.rot = v; }, o), prop && toggle('Keep ratio', settings.ratio !== false, (v) => { settings.ratio = v; saveSettings(); })),
    h('div.icons', null, ibtn('Mirror left to right', 'flipx', () => app.flip('fx')), ibtn('Mirror front to back', 'flipy', () => app.flip('fy')), ibtn('Rotate 90°', 'rot', () => app.rotate(90)), ibtn('Centre on the material', 'center', () => app.align('sheet')), s.length > 1 && [ibtn('Align left', 'alignl', () => app.align('l')), ibtn('Align centres', 'alignc', () => app.align('c')), ibtn('Align right', 'alignr', () => app.align('r')), ibtn('Align back', 'alignt', () => app.align('t')), ibtn('Align middles', 'alignm', () => app.align('m')), ibtn('Align front', 'alignb', () => app.align('b'))]));
}
function shapeCard(o) {
  const d = { done: commit, live: changed };
  if (o.type === 'rect') return card(null, grid(N('Corner radius', 'len', () => o.r || 0, (v) => set(o, 'r', v), { ...d, min: 0 })));
  if (o.type === 'polygon') return card(null, grid(N('Sides', '', () => o.sides, (v) => set(o, 'sides', Math.round(v)), { ...d, min: 3, max: 60 })));
  if (o.type === 'star') return card(null, grid(N('Points', '', () => o.points, (v) => set(o, 'points', Math.round(v)), { ...d, min: 3, max: 60 }), N('Inner size', 'pct', () => o.inner, (v) => set(o, 'inner', v), { ...d, min: 0.05, max: 0.98 })));
  return null;
}
function combine(s) {
  const c = s.filter((o) => worldPolys(o).closed.length && o.type !== 'relief'); if (c.length < 2) return null;
  const go = (f, name) => () => { const p = c.map((o) => union(worldPolys(o).closed)); let r = p[0]; for (const q of p.slice(1)) r = f(r, q); if (!r.length) { toast('Nothing would be left', 'bad'); return; } replace(c, r, name); };
  return card('Combine shapes', row(btn('Join', 'union', go(unite, 'Joined'), { title: 'Join into one outline' }), btn('Cut away', 'subtract', go(diff, 'Cut'), { title: 'Remove the front shapes from the back one' }), btn('Overlap', 'intersect', go(intersect, 'Overlap'), { title: 'Keep only the shared area' })));
}
function replace(old, polys, name) { const ids = new Set(old.map((o) => o.id)), first = old[0].id, o = add(pathObject(polyContours(polys), name)); S.doc.objects = S.doc.objects.filter((q) => !ids.has(q.id)); for (const p of S.doc.ops) if (p.targets.some((t) => ids.has(t))) p.targets = p.targets.filter((t) => !ids.has(t)).concat(p.targets.includes(first) ? [o.id] : []); select([o.id]); commit(); }
function howCut(s) {
  const three = s.some(is3D), flat = s.some((o) => o.type !== 'relief'), used = S.doc.ops.filter((p) => s.some((o) => p.targets.includes(o.id)));
  const types = [...(flat ? ['profile', 'pocket', 'vcarve', 'engrave', 'drill'] : []), ...(three ? ['rough3d', 'finish3d'] : [])];
  return card('How to cut it', h('div.cuts', null, types.map((t) => { const on1 = used.filter((p) => p.type === t); return h('button.cut', { type: 'button', class: on1.length ? 'on' : '', style: '--c:' + COLORS[t], title: OPS[t].hint, 'aria-pressed': String(!!on1.length), onclick: () => { const ids = s.filter((o) => (/3d$/.test(t) ? is3D(o) : o.type !== 'relief')).map((o) => o.id); if (on1.length) { for (const p of on1) p.targets = p.targets.filter((x) => !ids.includes(x)); S.doc.ops = S.doc.ops.filter((p) => p.targets.length); } else { const same = S.doc.ops.find((p) => p.type === t); if (same) same.targets.push(...ids); else addOp(t, ids); app.sortOps(); } commit(); } }, icon(t, 18), h('span', null, OPS[t].name)); })), used.length ? h('button.link', { type: 'button', onclick: () => { S.op = used[0].id; app.tab('toolpaths'); } }, 'Bits, depth and speeds') : null);
}
function body(o) {
  const b = o.body || {}, d = { done: commit, live: changed }, r = o.type === 'relief';
  if (!r && !worldPolys(o).closed.length) return null;
  const shape = r ? null : seg([['', 'Flat'], ['dome', 'Dome'], ['bevel', 'Bevel'], ['flat', 'Raised']], b.profile || '', (v) => { if (v) o.body = { height: 5, base: null, angle: 45, combine: 'max', ...b, profile: v }; else delete o.body; commit(); }, { label: '3D shape' });
  return card('3D shape', shape, (r || o.body) && [grid(N('Height', 'len', () => b.height, (v) => { b.height = v; }, { ...d, min: 0.1, max: 300 }), N('Lowest point', 'len', () => b.base, (v) => { b.base = v; }, { ...d, min: 0.1, auto: () => fmt(b.height), title: 'Depth of the lowest point below the top of the material' }), b.profile === 'bevel' && N('Slope', 'deg', () => b.angle, (v) => { b.angle = v; }, { ...d, min: 5, max: 85 })),
    pick('Where it overlaps', [['max', 'Highest wins'], ['add', 'Add on top'], ['sub', 'Carve into']], b.combine || 'max', (v) => { b.combine = v; commit(); }), r && toggle('Swap high and low', !!b.invert, (v) => { b.invert = v; commit(); })]);
}
function more(s, one) {
  return card(null, h('div.wrap', null, one && !['relief'].includes(one.type) && btn('Edit points', 'nodes', () => app.editor.editNodes(one)), s.some((o) => worldPolys(o).closed.length) && btn('Offset', 'offset', () => offsetDialog(s)), btn('Copies', 'array', () => arrayDialog(s)), s.length > 1 && !s.every((o) => o.group && o.group === s[0].group) && btn('Group', 'group', () => { const g = uid(); s.forEach((o) => { o.group = g; }); commit(); }), s.length > 1 && s.some((o) => o.group) && btn('Ungroup', 'group', () => { s.forEach((o) => delete o.group); commit(); })));
}
function offsetDialog(s) {
  let d = 3;
  dialog('Offset outline', [note('Draws a new outline at an even distance. Use a negative number to go inside.'), num('Distance', 'len', () => d, (v) => { d = v; })], [['Cancel', null], ['Add outline', () => { const p = offset(union(s.flatMap((o) => worldPolys(o).closed)), d); if (!p.length) { toast('The shape is too small for that', 'bad'); return false; } const o = add(pathObject(polyContours(p), 'Outline')); select([o.id]); commit(); return true; }, 'primary']]);
}
function arrayDialog(s) {
  const b = selBox(s), v = { mode: 'grid', nx: 3, ny: 2, gx: 5, gy: 5, n: 6, r: Math.max(b.w, b.h) * 1.2, turn: true }, box = h('div'), P = (k, l, kind, o) => num(l, kind, () => v[k], (x) => { v[k] = x; }, o), I = { min: 1, max: 100 };
  const draw = () => box.replaceChildren(v.mode === 'grid' ? grid(P('nx', 'Across', '', I), P('ny', 'Up', '', I), P('gx', 'Gap across', 'len'), P('gy', 'Gap up', 'len')) : grid(P('n', 'Copies', '', { min: 2, max: 200 }), P('r', 'Radius', 'len', { min: 0 }), toggle('Turn each copy', v.turn, (x) => { v.turn = x; })));
  draw();
  dialog('Make copies', [seg([['grid', 'Grid'], ['ring', 'Circle']], 'grid', (m) => { v.mode = m; draw(); }), box], [['Cancel', null], ['Make copies', () => {
    const ids = s.map((o) => o.id), place1 = (dx, dy, a) => s.forEach((o) => { const c = JSON.parse(JSON.stringify(o)); delete c.id; if (c.group) c.group += dx.toFixed(1) + dy.toFixed(1); c.x += dx; c.y += dy; if (a) { const cx = (b.x0 + b.x1) / 2 + dx, cy = (b.y0 + b.y1) / 2 + dy, C = Math.cos(a), Sn = Math.sin(a), px = c.x - cx, py = c.y - cy; c.x = cx + px * C - py * Sn; c.y = cy + px * Sn + py * C; c.rot += (a * 180) / Math.PI; } const n = add(c); for (const p of S.doc.ops) if (p.targets.includes(o.id)) p.targets.push(n.id); ids.push(n.id); });
    if (v.mode === 'grid') { if (Math.round(v.nx) * Math.round(v.ny) * s.length > 2000) throw new Error('That is too many copies'); for (let j = 0; j < Math.round(v.ny); j++) for (let i = 0; i < Math.round(v.nx); i++) if (i || j) place1(i * (b.w + v.gx), j * (b.h + v.gy), 0); } else { const n = Math.round(v.n); for (let i = 1; i < n; i++) { const a = (i / n) * Math.PI * 2; place1(v.r * Math.sin(a), v.r * (Math.cos(a) - 1), v.turn ? -a : 0); } }
    select(ids); commit();
  }, 'primary']]);
}

// ---------- toolpaths ----------
function toolpaths() {
  if (S.external) return [externalCard()];
  const ops = S.doc.ops, op = opById(S.op);
  if (!ops.length) return [card('No toolpaths yet', note('A toolpath tells the machine which bit follows which shapes, and how deep. Select shapes and choose a type on the left, or let Millfly suggest a set.'), btn('Use a wizard', 'wand', () => app.wizards(), { class: 'wide' }), btn('Suggest toolpaths', 'check', () => app.suggest(), { class: 'primary wide', disabled: !S.doc.objects.length }))];
  const warn = S.result ? S.result.warnings : {};
  return [h('div.phead', null, h('strong', null, 'Toolpaths'), h('span.sp'), S.busy ? h('span.busy', null, 'Calculating…') : S.result && S.result.total ? h('span.soft', null, 'About ' + time(S.result.total)) : null),
    h('div.ops', null, ops.map((o, i) => h('div.op', { class: (o.id === S.op ? 'sel ' : '') + (o.on ? '' : 'off'), style: '--c:' + COLORS[o.type] }, h('button.opb', { type: 'button', 'aria-expanded': String(o.id === S.op), onclick: () => app.pickOp(o.id === S.op ? null : o.id) }, icon(o.type, 20), h('span', null, h('b', null, `${i + 1}. ${o.name}`), live(() => h('small.deep', null, depthShort(cutOf(o)))), h('small', null, `${toolById(o.tool).name}, ${opTargets(o).length} shape${opTargets(o).length === 1 ? '' : 's'}`)), live(() => gauge(cutOf(o))), (warn[o.id] || []).length ? h('em', { title: warn[o.id].join('\n') }, icon('warn', 16)) : null), h('div.opx', null, ibtn('Cut earlier', 'up', () => move(i, -1), { disabled: !i, size: 14 }), ibtn('Cut later', 'down', () => move(i, 1), { disabled: i === ops.length - 1, size: 14 }), h('input', { type: 'checkbox', checked: o.on, title: 'Include in the job', 'aria-label': 'Include ' + o.name, onchange: (e) => { o.on = e.target.checked; commit(); } }))))),
    op && editOp(op, warn[op.id] || [])];
}
/** Part of the panel that is drawn again when a number changes. */
const live = (make) => { const el = h('span.live', null, make()); el.refresh = () => el.replaceChildren(make()); return track(el); };
const move = (i, d) => { const a = S.doc.ops, x = a.splice(i, 1)[0]; a.splice(i + d, 0, x); commit(); };
const toolItems = (f) => ['end', 'ball', 'v', 'drill'].map((k) => ({ group: KIND_NAMES[k], items: settings.tools.filter((t) => t.kind === k && f(t)).sort((a, b) => a.d - b.d).map((t) => [t.id, t.name]) })).filter((g) => g.items.length);
/** True when a setting that only shows in advanced mode differs from its default. */
const custom = (op) => { const d = { ...OPS[op.type].d, stepover: usualStep(op) }; return !!op.dogbones || op.climb === false || ['stepover', 'ramp', 'allowance'].some((k) => op[k] !== undefined && (d[k] === undefined ? k === 'allowance' ? op[k] > 0 : k !== 'ramp' || op[k] !== 6 : op[k] !== d[k])); };
function editOp(op, warn) {
  const d = { done: commit, live: changed }, three = /3d$/.test(op.type), t = toolById(op.tool), sp = () => speeds(op), st = S.doc.stock, ok = op.type === 'vcarve' ? (q) => q.kind === 'v' : op.type === 'drill' ? (q) => q.kind === 'drill' || q.kind === 'end' : op.type === 'pocket' ? (q) => q.kind === 'end' || q.kind === 'ball' : op.type === 'surface' ? (q) => q.kind === 'end' : op.type === 'profile' ? (q) => q.kind !== 'drill' : (q) => q.kind !== 'drill';
  const speed = (k, l, kind) => N(l, kind, () => op[k], (v) => tune(op, k, v), { min: kind === 'len' ? 0.02 : 1, max: k === 'rpm' ? 60000 : 20000, done: commit, auto: () => (kind === 'len' ? fmt(sp().auto[k]) : kind === 'speed' ? fmt(sp().auto[k], 0) : sp().auto[k]), suffix: k === 'rpm' ? 'rpm' : undefined });
  const own = ['feed', 'plunge', 'rpm'].some((k) => op[k]);
  const reset = () => dialog('Go back to the suggestions?', h('p', null, `The speeds, depth per pass and step saved for the ${t.name} in ${material().name} are forgotten.`), [['Cancel', null], ['Go back', () => forget(op), 'primary']]);
  const name = h('input.title', { value: op.name, 'aria-label': 'Toolpath name', maxLength: 40, onchange: () => { op.name = name.value.trim() || OPS[op.type].name; commit(); }, onkeydown: (e) => { if (e.key === 'Enter') name.blur(); e.stopPropagation(); } });
  return h('div', null, warn.map((w) => note(w, 'warn')),
    card(null, h('div.phead', null, name, ibtn('Copy toolpath', 'copy', () => { const c = { ...JSON.parse(JSON.stringify(op)), id: uid(), name: op.name + ' copy' }; S.doc.ops.splice(S.doc.ops.indexOf(op) + 1, 0, c); S.op = c.id; commit(); }), ibtn('Delete toolpath', 'trash', () => { S.doc.ops = S.doc.ops.filter((o) => o !== op); S.op = null; commit(); })),
      note(opTargets(op).length ? 'Click shapes on the sheet to add or remove them.' : 'Click the shapes this toolpath should follow.', opTargets(op).length ? '' : 'warn')),
    card('Depth', live(() => sideView(cutOf(op))), live(() => note(depthText(cutOf(op)))),
      (op.type === 'profile' || op.type === 'drill' || op.type === 'pocket') && seg([[true, 'All the way through'], [false, 'Part of the way']], !!op.through, (v) => { op.through = v; if (!v && !op.depth) op.depth = Math.min(3, st.t); commit(); }, { label: 'How deep' }),
      grid(!three && !op.through && N(op.type === 'vcarve' ? 'Deepest allowed' : 'Depth', 'len', () => op.depth || null, (v) => { op.depth = v || 0; }, { ...d, min: 0, max: st.t + 5, auto: op.type === 'vcarve' ? () => 'No limit' : undefined, title: op.type === 'vcarve' ? 'Wide areas get a flat floor at this depth' : 'Measured down from the top of the material' }), op.type !== 'finish3d' && speed('doc', 'At most per pass', 'len'))),
    card(null, row(pick('Bit', toolItems(ok), op.tool, (v) => { setBit(op, v); commit(); }, { class: 'grow' }), ibtn('Your bits', 'bits', () => app.toolLibrary())),
      (op.type === 'pocket' || op.type === 'vcarve') && pick('Clear large areas with', [['', op.type === 'pocket' ? 'Same bit' : 'Same V-bit']].concat(toolItems((q) => q.kind === 'end' && (op.type === 'vcarve' || q.d > t.d)).flatMap((g) => g.items)), op.clear || '', (v) => { op.clear = v; commit(); }),
      op.type === 'pocket' && t.kind === 'ball' && note(op.clear && op.clear !== op.tool ? 'The flat bit clears the open areas. The ball nose then cuts the walls and small spaces, and leaves a rounded edge at the bottom.' : 'A ball nose leaves a rounded edge at the bottom and fine ridges on the floor. For a flat floor in the open areas, choose a larger flat bit to clear them.'),
      op.type === 'surface' && seg([['x', 'Along X'], ['y', 'Along Y']], op.dir, (v) => { op.dir = v; commit(); }, { label: 'Direction' }),
      op.type === 'profile' && seg([['outside', 'Outside'], ['inside', 'Inside'], ['on', 'On the line']], op.side, (v) => { op.side = v; commit(); }, { label: 'Side' }), null),
    op.type === 'profile' && card(null, toggle('Holding tabs', !!op.tabs, (v) => { op.tabs = v; commit(); }, { title: 'Small bridges that keep the part in place' }), op.tabs && grid(N('Per outline', '', () => op.tabCount, (v) => set(op, 'tabCount', Math.round(v)), { ...d, min: 1, max: 60 }), N('Width', 'len', () => op.tabWidth, (v) => set(op, 'tabWidth', v), { ...d, min: 0.5 }), N('Height', 'len', () => op.tabHeight, (v) => set(op, 'tabHeight', v), { ...d, min: 0.2 }))),
    three && card(null, op.type === 'finish3d' && seg([['x', 'Along X'], ['y', 'Along Y'], ['xy', 'Both']], op.dir, (v) => { op.dir = v; commit(); }, { label: 'Direction' }), seg([['model', 'Model only'], ['box', 'Whole block']], op.area, (v) => { op.area = v; commit(); }, { label: 'Area' }), grid(N('Step between passes', 'pct', () => op.stepover, (v) => tune(op, 'stepover', v), { ...d, min: 0.02, max: op.type === 'rough3d' ? 0.5 : 0.9 }), op.type === 'rough3d' && N('Leave for finishing', 'len', () => op.allowance, (v) => set(op, 'allowance', v), { ...d, min: 0 })),
      op.type === 'rough3d' && t.kind === 'end' && toggle('Finish level areas with this bit', op.flats !== false, (v) => { op.flats = v; commit(); }, { title: 'Flat floors are cut to their final depth now. They come out flatter and finishing takes much less time. Set Z carefully after the bit change, so the two bits meet without a step.' }),
      op.type === 'finish3d' && roughBefore(op) && note('Level areas are left out: the roughing bit finishes them.')),
    h('details.spd', { open: !!app.spd || own, ontoggle: (e) => { app.spd = e.target.open; } }, h('summary', null, 'Speeds', live(() => `${sp().auto.saved || tunedFor(op) ? 'saved' : 'automatic'}, ${fmt(sp().feed, 0)} ${unit()}/min`)), card(null, live(() => note(tunedFor(op) ? `Saved for the ${t.name} in ${material().name}. New toolpaths with this pair start with these values.` : `Grey values are suggestions for ${material().name.toLowerCase()}. What you change is saved for the ${t.name} in this material.`)), grid(speed('feed', 'Cutting', 'speed'), speed('plunge', 'Plunging', 'speed'), speed('rpm', 'Spindle', '')), live(() => (tunedFor(op) ? h('button.link', { type: 'button', onclick: reset }, 'Go back to the suggestions') : '')))),
    settings.advanced && !three && op.type !== 'drill' && h('details', { open: !!app.adv, ontoggle: (e) => { app.adv = e.target.open; } }, h('summary', null, 'More options'), h('div.card', null, grid(op.stepover !== undefined && N('Step between passes', 'pct', () => op.stepover, (v) => tune(op, 'stepover', v), { ...d, min: 0.01, max: op.type === 'surface' ? 0.9 : op.type === 'pocket' && t.kind === 'ball' ? Math.floor((ballStep(t) / t.d) * 100) / 100 : 0.5 }), op.type !== 'surface' && N('Ramp angle', 'deg', () => op.ramp || 6, (v) => set(op, 'ramp', v), { ...d, min: 1, max: 45, title: 'The bit slides into the material at this angle instead of plunging' }), (op.type === 'pocket' || op.type === 'profile') && N('Finishing pass', 'len', () => op.allowance || 0, (v) => set(op, 'allowance', v), { ...d, min: 0, max: 3, title: 'Leaves this much and removes it in one last smooth pass' })), op.type === 'profile' && op.side !== 'on' && toggle('Clean inside corners (dogbone)', !!op.dogbones, (v) => { op.dogbones = v; commit(); }, { title: 'Lets square parts fit into cut slots' }), op.type !== 'engrave' && op.type !== 'surface' && toggle('Climb milling', op.climb !== false, (v) => { op.climb = v; commit(); }, { title: 'Cleaner edges on rigid machines. Turn off if the machine chatters or pulls.' }))),
    h('button.link.more', { type: 'button', onclick: () => { settings.advanced = !settings.advanced; app.adv = settings.advanced; saveSettings(); } }, settings.advanced ? 'Hide advanced settings' : `Show advanced settings${custom(op) ? ' (some are changed)' : ''}`));
}

// ---------- preview ----------
function externalCard() {
  const e = S.external;
  return h('div', null, h('div.phead', null, h('strong', null, e.name)), card(null, note('Opened G-code. It is sent to the machine as it is, and stops where it asks for another bit.'), pick('Bit used in the simulation', toolItems(() => true), e.tool, (v) => { e.tool = v; changed(); }), btn('Close and go back to the design', 'left', () => app.closeExternal(), { class: 'wide' })), S.result && (S.result.warnings.ext || []).map((w) => note(w, 'warn')));
}
let sim = null;
export const TROUBLE = {
  fast: (q) => [`Fast move through material`, `up to ${fmt(q.by, 1)} ${unit()} deep`],
  spindle: () => ['Cuts with the spindle off', 'switch it on by hand, or add M3 to the file'],
  bed: (q) => ['Cuts into the machine bed', `${fmt(q.by, 1)} ${unit()} below the material`],
  long: (q) => ['Deeper than the bit can cut', `${fmt(q.by, 1)} ${unit()} past its cutting length`],
  reach: (q) => ['Larger than the machine', `${fmt(q.by, 1)} ${unit()} past its work area`],
};
/** Live view of the simulated machine. Built once, then filled in by updateSim on each frame. */
function simCard() {
  const v = (t) => { const o = h('output'); return [h('div', null, h('small', null, t), o), o]; }, [x, xo] = v('X'), [y, yo] = v('Y'), [z, zo] = v('Z'), [f, fo] = v('Feed'), [s, so] = v('Spindle'), [l, lo] = v('Left');
  sim = { pos: [xo, yo, zo], feed: fo, rpm: so, left: lo, name: h('strong'), tool: h('small'), dot: h('i.dot'), code: [-2, -1, 0, 1, 2].map((k) => h('div', { class: k ? '' : 'now' })), lines: null, src: null, check: h('div'), seen: '' };
  setTimeout(updateSim);
  return h('div', null, h('section.card.sim', null, h('div.simop', null, sim.dot, h('span', null, sim.name, sim.tool)), h('div.g3', null, x, y, z, f, s, l), h('div.lines', { 'aria-label': 'Current G-code line' }, sim.code)), sim.check);
}
export function updateSim() {
  const q = sim && S.tab === 'preview' && app.simInfo(); if (!q || !sim) return;
  const put = (el, t) => { if (el.textContent !== t) el.textContent = t; }, idle = q.end || q.start;
  put(sim.name, q.end ? 'Finished' : q.start ? 'Ready to play' : q.seg ? q.seg.name : ''); put(sim.tool, q.end || q.start ? 'Press play, or drag the slider' : q.tool.name); sim.dot.style.background = idle || !q.seg ? 'var(--soft)' : q.seg.color;
  sim.pos.forEach((o, i) => put(o, q.pos ? (q.pos[i] / (unit() === 'in' ? 25.4 : 1)).toFixed(unit() === 'in' ? 3 : 2) : '–'));
  put(sim.feed, idle ? '–' : q.fast ? 'Fast' : fmt(q.feed, 0)); put(sim.rpm, idle ? '–' : q.rpm > 1 ? String(Math.round(q.rpm)) : q.rpm ? 'On' : 'Off'); put(sim.left, time(q.left));
  if (sim.src !== q.gcode) { sim.src = q.gcode; sim.lines = q.gcode.split('\n'); }
  sim.code.forEach((el, k) => { const n = (q.end ? sim.lines.length - 3 : q.line) + k - 2; put(el, sim.lines[n] === undefined ? '\u00a0' : `${n + 1}  ${sim.lines[n]}`); });
  const key = (q.checked ? '1' : '0') + q.issues.map((i) => i.kind + i.op + (q.checked ? i.n : '')).join();
  if (key === sim.seen) return; sim.seen = key;
  sim.check.replaceChildren(q.issues.length ? h('section.card.bad', { role: 'alert' }, h('h3', null, 'Problems found'), q.issues.map((i) => { const [t, d] = TROUBLE[i.kind](i), op = opById(i.op); return h('button.li', { type: 'button', title: 'Show it', onclick: () => app.seek(Math.max(0.001, i.t - 0.5)) }, icon('warn', 16), h('span', null, t, h('small', null, `${op ? op.name + ', ' : ''}line ${i.line + 1}${i.n > 1 ? ` and ${i.n - 1} more` : ''}: ${d}`))); }))
    : h('p.note.okay', null, icon(q.checked ? 'check' : 'eye', 16), q.checked ? 'Checked: no fast moves through material, no cuts into the bed.' : 'Checking the job as it plays…'));
}
function preview() {
  const r = S.result, o = app.view.opt;
  const show = card('Show', toggle('Toolpaths', o.paths, (v) => { o.paths = v; app.view.draw(); }), toggle('Material', o.stock, (v) => { o.stock = v; app.view.draw(); }));
  sim = null;
  if (S.external) return [externalCard(), r && r.programs.length && simCard(), r && r.programs.length && summary(r), show];
  if (!r || !r.programs.length) return [card('Nothing to simulate yet', note(S.busy ? 'Calculating toolpaths…' : 'Add at least one toolpath to see how the material will be cut.'), !S.busy && btn('Go to toolpaths', 'profile', () => app.tab('toolpaths'), { class: 'wide' }))];
  const w = Object.entries(r.warnings).flatMap(([id, l]) => l.map((t) => [opById(id), t])).filter((q) => q[0]);
  return [simCard(), summary(r), w.length ? card('Worth checking', w.map(([p, t]) => h('button.li', { type: 'button', onclick: () => { S.op = p.id; app.tab('toolpaths'); } }, icon('warn', 16), h('span', null, `${p.name}: ${t}`)))) : null, show, card(null, btn('View G-code', 'text', () => app.viewCode(), { class: 'wide' }))];
}
function summary(r) {
  const b = jobBounds(), lines = r.programs.reduce((s, p) => s + p.gcode.split('\n').length, 0);
  return card(null, h('div.big', null, time(r.total)), note('Estimated from your machine\'s speeds and acceleration.'), h('div.bits', null, r.programs.map((p, i) => h('button', { type: 'button', title: 'Play from here', onclick: () => app.seek(r.programs.slice(0, i).reduce((s, q) => s + q.time, 0), true) }, h('b', null, `${i + 1}`), h('span', null, p.tool.name, h('small', null, p.names.join(', '))), h('span.soft', null, time(p.time))))), b && note(`${fmt(b.x1 - b.x0, 1)} × ${fmt(b.y1 - b.y0, 1)} ${unit()}, down to ${fmt(-(b.z0 - (S.doc.zero.z === 'bottom' && !S.external ? S.doc.stock.t : 0)), 1)} ${unit()}, ${lines.toLocaleString()} lines`));
}

// ---------- machine ----------
const STATE = { Idle: 'Ready', Run: 'Cutting', Hold: 'Paused', Jog: 'Moving', Alarm: 'Locked', Home: 'Homing', Door: 'Door open', Check: 'Check mode', Sleep: 'Asleep' };
export const stateName = (g) => (g.state === 'off' ? 'Not connected' : g.state === 'connecting' ? 'Connecting…' : STATE[g.state] || g.state);
export let dro = null;
/** What to do before cutting, one step at a time. Finished steps fold up; the next one is open. */
function guide(g, idle, can) {
  const tool = app.nextTool(), z = app.zeros, ext = !!S.external, skip = app.skipped;
  if (!tool) return card('Get ready', note('There is nothing to cut yet. Start from a design, or add a toolpath.'), btn('Go to the design', 'left', () => app.tab('design'), { class: 'wide' }));
  const where = ext ? 'where this G-code expects its zero' : S.doc.zero.xy === 'c' ? 'over the centre of the material' : 'over the front left corner of the material', bottom = !ext && S.doc.zero.z === 'bottom';
  const steps = [
    g.settings[22] ? ['home', g.homed, 'Home the machine', 'It finds its end switches, so it knows how far it can go. Make sure its path is free.', [btn('Home', 'home', () => app.home(), { class: 'primary', disabled: !can })], true] : null,
    ['xy', z.x && z.y, 'Set X and Y', `Use the arrows below to move the bit ${where}.`, [btn('Set X and Y here', 'target', () => app.zero('XY'), { class: 'primary', disabled: !idle })]],
    ['z', z.z === tool.id, `Fit the ${tool.name}, then set Z`, `Lower the bit until a sheet of paper just drags between it and the ${bottom ? 'machine bed' : 'top of the material'}. Use 0.1 steps at the end.`, [btn('Set Z here', 'target', () => app.zero('Z'), { class: 'primary', disabled: !idle }), btn('Touch plate', 'probe', () => app.probe(), { disabled: !can })]],
    ['trace', app.traced === S.result, 'Trace the outline', 'The bit goes around the job in the air. Watch that it misses the clamps.', [btn('Trace', 'frame', () => app.trace(), { class: 'primary', disabled: !can })], true],
  ].filter(Boolean), now = steps.findIndex((s) => !s[1] && !skip[s[0]]);
  return h('section.card.guide', null, h('h3', null, now < 0 ? 'Ready to cut' : 'Get ready'), h('ol', null, steps.map(([k, ok, t, d, b, opt], i) => h('li', { class: ok ? 'ok' : i === now ? 'now' : '', 'aria-current': i === now ? 'step' : undefined },
    h('span.num1', { 'aria-hidden': 'true' }, ok ? icon('check', 14) : String(i + 1)), h('div', null, h('strong', null, t, ok ? h('small', null, 'Done') : skip[k] ? h('small', null, 'Skipped') : null), i === now ? [h('p', null, d), h('div.gbtn', null, b, opt && btn('Skip', null, () => { skip[k] = true; render(true); }, { class: 'quiet' }))] : null)))),
    now < 0 ? note('Put on eye protection, then press Start cutting below.') : null);
}
function machine() {
  const g = app.grbl, m = settings.machine, T = app.test, modes = g.job ? null : seg([['cut', 'Set up and cut'], ['test', 'Test machine']], app.testing ? 'test' : 'cut', (v) => { app.testing = v === 'test'; render(true); }, { label: 'What to do' });
  if (!g.connected) {
    dro = null;
    const busy = g.state === 'connecting';
    return [modes, !app.testing && card(m.name, note(`${fmt(m.w, 0)} × ${fmt(m.h, 0)} × ${fmt(m.z, 0)} ${unit()} work area${m.read ? ', read from the machine' : m.guess ? '. Not confirmed: Millfly reads the real values when you connect.' : ''}`), btn('Change machine', 'settings', () => app.machineSettings(), { class: 'wide' })),
      card('Connect', note('By USB, or try everything first with the practice machine.'), btn(busy ? 'Connecting…' : 'Connect machine', 'usb', () => app.connect(), { class: 'primary wide', disabled: busy })),
      ...(app.testing ? testCards() : [consoleCard(g)])];
  }
  const job = !!g.job, wait = job && g.job.waiting && !g.job.moving, free = !T.busy && !(T.ask && T.ask.id === 'dist'), idle = free && g.state === 'Idle' && (!job || wait), can = !free ? false : idle || g.state === 'Jog' ? !job || wait : false;
  dro = { v: ['X', 'Y', 'Z'].map(() => h('output')), st: h('strong'), feed: h('span'), rpm: h('span'), ov: [h('output'), h('output'), h('output')] };
  const zeroB = (a, t) => ibtn(job && a !== 'Z' ? 'X and Y keep their zero during a job' : t, 'target', () => app.zero(a), { disabled: !idle || (job && a !== 'Z') }); // moving the zero mid-job would shift the rest of the cut
  const jb = (d, ic, t) => { const b = ibtn(t, ic, null, { disabled: !can, class: 'jog', size: 22 }); app.holdJog(b, d); return b; };
  updateDRO();
  const test = app.testing && !job;
  return [
    h('div.phead', null, h('span.lamp', { class: g.state }), dro.st, h('span.sp'), btn('Disconnect', null, () => app.disconnect(), { class: 'quiet', disabled: job })), modes,
    g.state === 'Alarm' && !T.on && card(null, note('The machine locked itself for safety. Check that nothing is in the way.', 'warn'), row(btn('Home', 'home', () => app.home()), btn('Unlock', 'lock', () => app.act(g.unlock())))),
    ...(test ? testCards() : []),
    !test && g.settings[32] === 1 && card(null, note('Laser mode is on ($32=1). The spindle would stop during quick moves. Turn it off for milling.', 'warn'), btn('Turn off laser mode', null, () => app.act(g.send('$32=0').then(() => { g.settings[32] = 0; render(true); })), { class: 'wide', disabled: !idle })),
    !job && !test && guide(g, idle, can),
    !test && card(null, h('div.dro', null, ['X', 'Y', 'Z'].map((a, i) => h('div', null, h('b.ax' + a, null, a), dro.v[i], zeroB(a, `Set ${a} to zero here`)))), h('div.row.fit', null, btn('Zero X and Y', 'target', () => app.zero('XY'), { disabled: !idle || job, title: job ? 'X and Y keep their zero during a job' : undefined }), btn('Zero Z', 'target', () => app.zero('Z'), { disabled: !idle }))),
    card('Move', h('div.pad', null, h('div.xy', null, jb([-1, 1, 0], 'ul', 'Back left'), jb([0, 1, 0], 'up', 'Back (↑)'), jb([1, 1, 0], 'ur', 'Back right'), jb([-1, 0, 0], 'left', 'Left (←)'), h('span'), jb([1, 0, 0], 'right', 'Right (→)'), jb([-1, -1, 0], 'dl', 'Front left'), jb([0, -1, 0], 'down', 'Front (↓)'), jb([1, -1, 0], 'dr', 'Front right')), h('div.z', null, jb([0, 0, 1], 'up', 'Raise (Page up)'), h('b', null, 'Z'), jb([0, 0, -1], 'down', 'Lower (Page down)'))),
      seg((settings.units === 'in' ? [0.127, 0.635, 2.54, 12.7] : [0.1, 1, 10, 50]).map((v) => [v, fmt(v)]), nearestStep(), (v) => { settings.jogStep = v; saveSettings(); }, { label: 'Step' }), note(`Click for one step of ${fmt(nearestStep())} ${unit()}, hold to keep moving. Arrow keys work too.`), num('Speed', 'speed', () => settings.jogFeed, (v) => { settings.jogFeed = v; }, { min: 10, max: 20000, done: saveSettings })),
    !test && card(null, h('div.wrap', null, btn('Home', 'home', () => app.home(), { disabled: !can || g.settings[22] === 0, title: g.settings[22] === 0 ? 'Homing is not set up on this machine' : 'Find the end switches' }), btn('Go to zero', 'target', () => app.goZero(), { disabled: !can }), btn('Touch plate', 'probe', () => app.probe(), { disabled: !can }), btn('Trace outline', 'frame', () => app.trace(), { disabled: !can || !S.result }))),
    !test && card('Adjust while cutting', ['Feed', 'Spindle'].map((l, i) => h('div.ovr', null, h('span', null, l), ibtn('Slower', 'down', () => g.raw(i ? RT.spinDown : RT.feedDown)), dro.ov[i ? 2 : 0], ibtn('Faster', 'up', () => g.raw(i ? RT.spinUp : RT.feedUp)), btn('100%', null, () => g.raw(i ? RT.spinReset : RT.feedReset), { class: 'quiet' })))),
    consoleCard(g)];
}
const nearestStep = () => { const L = settings.units === 'in' ? [0.127, 0.635, 2.54, 12.7] : [0.1, 1, 10, 50]; return L.reduce((a, b) => (Math.abs(b - settings.jogStep) < Math.abs(a - settings.jogStep) ? b : a)); };
export function updateDRO() {
  if (!dro) return;
  const g = app.grbl, d = settings.units === 'in' ? 4 : 3, k = settings.units === 'in' ? 25.4 : 1;
  g.wpos.forEach((v, i) => { dro.v[i].textContent = (v / k).toFixed(d).replace(/^-(0\.0+)$/, '$1'); });
  dro.st.textContent = stateName(g); [0, 2].forEach((i) => { dro.ov[i].textContent = `${g.ov[i]}%`; });
}
const logs = [];
export function log(t, c) { logs.push([t, c]); if (logs.length > 400) logs.splice(0, 100); const el = document.getElementById('log'); if (el) { el.append(h('div', { class: c }, t)); while (el.children.length > 300) el.firstChild.remove(); el.scrollTop = el.scrollHeight; } }
function consoleCard(g) {
  const inp = h('input', { type: 'text', placeholder: 'Type a command, such as $$', 'aria-label': 'Command', disabled: !g.connected || !!g.job || app.test.busy, spellcheck: false, autocomplete: 'off', onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter' && inp.value.trim()) { g.send(inp.value).catch(() => {}); inp.value = ''; } } });
  const l = h('div.log', { id: 'log' }, logs.map(([t, c]) => h('div', { class: c }, t)));
  setTimeout(() => { l.scrollTop = l.scrollHeight; }, 0);
  return h('details', { open: !!app.con, ontoggle: (e) => { app.con = e.target.open; l.scrollTop = l.scrollHeight; } }, h('summary', null, 'Console'), h('div.card', null, l, inp));
}
export { MACHINES, thumb, objById };
