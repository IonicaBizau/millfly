// Guided start: surfacing, and the gallery of built-in designs.
import { S, settings, saveSettings, blank, setDoc, add, addOp, snapshot, resetHistory, saveNow, speeds, material, modelOf, emit } from './state.js';
import { TEMPLATES, GROUPS, defaults, design } from './core/gallery.js';
import { surface } from './core/relief.js';
import { loadFont } from './core/shapes.js';
import { MATERIALS, MACHINES } from './core/library.js';
import { h, btn, num, pick, seg, dialog, icon, fmt, unit, toast } from './ui/dom.js';
import { path2D } from './ui/editor2d.js';
import { worldContours } from './core/shapes.js';

const note = (t, c) => h('p.note', { class: c }, t);

/** Steps inside one dialog. Each step: { title, body(), ok() -> message when something is missing }. */
function wizard(title, steps, finish, last) {
  let i = 0; const box = h('div.wiz'), d = dialog(title, box, null, { class: 'mid' });
  const draw = () => {
    const s = steps[i], end = i === steps.length - 1, err = h('p.note.warn', { hidden: true, role: 'alert' });
    box.replaceChildren(h('div.steps', { 'aria-label': `Step ${i + 1} of ${steps.length}` }, steps.map((q, k) => h('span', { class: k === i ? 'on' : k < i ? 'past' : '' }, `${k + 1}. ${q.title}`))), ...[s.body(draw)].flat().filter(Boolean), err,
      h('div.wizfoot', null, i ? btn('Back', 'left', () => { i--; draw(); }) : null, h('span.sp'), btn(end ? last : 'Next', null, async () => {
        if (document.activeElement) document.activeElement.blur(); // take the number being typed
        const m = s.ok && s.ok(); if (m) { err.textContent = m; err.hidden = false; return; }
        if (end) { d.close(); await finish(); } else { i++; draw(); }
      }, { class: end ? 'go' : 'primary' })));
    const f = box.querySelector('.choice.on, input, .choice'); if (f) f.focus();
  };
  draw();
}

const JOBS = {
  board: ['Flatten a board', 'Skim a rough or cupped board until it is level', 'plane'],
  thick: ['Cut a board to a thickness', 'Skim it down to the exact size you need', 'rect'],
  bed: ['Level the machine bed', 'Make the spoilboard parallel to the machine', 'frame'],
};
export function surfacing(app) {
  const m = settings.machine, st = S.doc.stock, mills = () => settings.tools.filter((t) => t.kind === 'end' && t.d >= 3);
  const v = { job: 'board', w: st.w, h: st.h, t: st.t, cut: 1, to: Math.max(1, st.t - 2), mat: st.mat, tool: [...mills()].sort((a, b) => b.d - a.d)[0], dir: 'x', step: 0.7 };
  if (!v.tool) { toast('Add an end mill to your bits first', 'bad'); app.toolLibrary(); return; }
  const depth = () => (v.job === 'thick' ? v.t - v.to : v.cut), len = (l, k, o) => num(l, 'len', () => v[k], (x) => { v[k] = x; }, { min: 0.05, ...o });
  const set = (job) => { v.job = job; if (job === 'bed') { v.w = m.w - 10; v.h = m.h - 10; v.t = 12; v.cut = 0.5; v.mat = 'mdf'; } else { v.w = st.w; v.h = st.h; v.t = st.t; v.cut = 1; v.mat = st.mat; } v.dir = v.w >= v.h ? 'x' : 'y'; };
  set('board');
  const layers = () => Math.ceil(depth() / speeds({ type: 'surface', tool: v.tool.id }, v.tool, {}).doc - 1e-6);
  wizard('Surfacing', [
    { title: 'What', body: (draw) => [h('div.choices', null, Object.entries(JOBS).map(([k, [l, t, ic]]) => h('button.choice', { type: 'button', class: v.job === k ? 'on' : '', 'aria-pressed': String(v.job === k), onclick: () => { set(k); draw(); } }, icon(ic, 24), h('span', null, h('strong', null, l), t))))] },
    { title: 'Size', body: () => [h('div.g2', null, len('Width (X)', 'w', { max: 3000 }), len('Depth (Y)', 'h', { max: 3000 }), len(v.job === 'bed' ? 'Spoilboard thickness' : v.job === 'thick' ? 'Thickness now, at the thickest spot' : 'Thickness now', 't', { max: 300 }), v.job === 'thick' ? len('Thickness you need', 'to', { max: 300 }) : len('Remove in total', 'cut', { max: 20 })),
      v.job !== 'bed' && pick('Material', MATERIALS.map((q) => [q.id, q.name]), v.mat, (x) => { v.mat = x; }),
      note(v.job === 'bed' ? 'The area starts 10 mm smaller than your machine can reach, so the bit stays clear of the end stops. Make sure there are no screws or clamps in it.' : v.job === 'thick' ? 'Z zero will be on the machine bed, so the board comes out at this thickness.' : 'Remove at least the height difference between the highest and lowest spot.')],
      ok: () => { const d = depth(); return !(d > 0) ? 'The new thickness must be smaller than the thickness now.' : d >= v.t - 0.5 ? 'That would cut away nearly the whole board.' : v.w > m.w || v.h > m.h ? `Your machine reaches ${fmt(m.w, 0)} × ${fmt(m.h, 0)} ${unit()}. Make the area smaller, or do it in two halves.` : null; } },
    { title: 'Bit', body: () => [pick('Bit', mills().sort((a, b) => b.d - a.d).map((t) => [t.id, t.name]), v.tool.id, (x) => { v.tool = settings.tools.find((t) => t.id === x); }), seg([['x', 'Rows along X'], ['y', 'Rows along Y']], v.dir, (x) => { v.dir = x; }, { label: 'Direction' }), seg([[0.5, 'Fine'], [0.7, 'Normal'], [0.85, 'Fast']], v.step, (x) => { v.step = +x; }, { label: 'Finish' }),
      note('A wide bit is much quicker. Follow the grain where you can. Use only a bit you really have: its shank must fit your collet, up to 7 mm on the TTC6050.')] },
    { title: 'Ready', body: () => [h('ul.checks', null, [`${fmt(v.w)} × ${fmt(v.h)} ${unit()}, ${fmt(depth())} ${unit()} deep in ${layers()} ${layers() === 1 ? 'pass' : 'passes'}`, `Fit the ${v.tool.name}`, v.job === 'bed' ? 'Clear the bed: no clamps, screws or probe wire' : 'Hold the board from the sides, or with tape. Clamps on top would be hit', 'X and Y zero: the front left corner of the area', v.job === 'thick' ? 'Z zero: the machine bed, beside the board' : 'Z zero: the highest spot of the surface'].map((t) => h('li', null, icon('check', 18), t))), note('This starts a new project. Undo brings the current one back. Set Z to zero again before the next job, because the surface will be lower.')] },
  ], async () => {
    const prev = snapshot(), d = Math.round(depth() * 1000) / 1000;
    setDoc({ ...blank(), name: JOBS[v.job][0], stock: { w: v.w, h: v.h, t: v.t, mat: v.mat }, zero: { xy: 'fl', z: v.job === 'thick' ? 'bottom' : 'top' } });
    const a = add({ type: 'rect', name: 'Area', x: v.w / 2, y: v.h / 2, w: v.w, h: v.h, r: 0 }), op = addOp('surface', [a.id]);
    Object.assign(op, { tool: v.tool.id, depth: d, dir: v.dir, stepover: v.step });
    resetHistory(prev); emit('select'); saveNow(); app.simulate();
  }, 'Create and simulate');
}

// ---------- templates ----------
export async function useTemplate(tpl, values, app, first) {
  await Promise.all(tpl.fonts.map(loadFont));
  const prev = first ? null : snapshot(), r = design(tpl, values);
  setDoc({ ...blank(), name: r.name, stock: r.stock });
  const ids = r.objects.map((o) => add(o).id);
  for (const [type, on, o] of r.ops) { const op = addOp(type, on.map((i) => ids[i])), t = op.tool; Object.assign(op, o); if (!settings.tools.some((q) => q.id === op.tool)) op.tool = t; }
  app.sortOps(); S.op = null; resetHistory(prev); emit('select');
}
/** Draw a design as it will look when cut: grain, depth and, for reliefs, real shading. */
function picture(cv, r) {
  const W = cv.width, Hh = cv.height, pad = W * 0.05, k = Math.min((W - 2 * pad) / r.stock.w, (Hh - 2 * pad) / r.stock.h), ox = (W - r.stock.w * k) / 2, oy = (Hh + r.stock.h * k) / 2;
  const rgb = (c, m = 1) => `rgb(${c.map((q) => Math.round(Math.min(1, q * m) * 255)).join()})`, [face, dark] = (MATERIALS.find((m) => m.id === r.stock.mat) || MATERIALS[0]).rgb;
  const lay = document.createElement('canvas'); lay.width = W; lay.height = Hh;
  const g = lay.getContext('2d'), place = () => g.setTransform(k, 0, 0, -k, ox, oy), shape = (o) => path2D(worldContours(o)), rule = (o) => (o.type === 'text' ? 'nonzero' : 'evenodd');
  place();
  const outer = new Set(r.ops.filter((o) => o[0] === 'profile' && !(o[2] && o[2].side)).flatMap((o) => o[1]));
  g.fillStyle = rgb(face); if (outer.size) for (const i of outer) g.fill(shape(r.objects[i]), rule(r.objects[i])); else g.fillRect(0, 0, r.stock.w, r.stock.h);
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-atop'; // grain, only where there is wood
  g.strokeStyle = rgb(dark); for (let y = 3, n = 0; y < Hh; y += 4 + ((n * 7) % 5) * (W / 300), n++) { g.globalAlpha = 0.1 + ((n * 5) % 4) * 0.05; g.lineWidth = (0.8 + (n % 3) * 0.7) * (W / 300); g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(W * 0.3, y + Math.sin(n * 1.7) * 7, W * 0.65, y - Math.cos(n * 1.1) * 8, W, y + Math.sin(n) * 4); g.stroke(); }
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; place();
  /** Sunken area: darker floor, shadow from the upper left edge, light on the lower right one. */
  const sink = (o, shade, deep) => { const p = shape(o); g.save(); g.clip(p, rule(o)); g.globalAlpha = shade; g.fillStyle = rgb(dark, 0.45); g.fill(p, rule(o)); g.globalAlpha = 1; g.strokeStyle = rgb(dark, 0.3); g.lineWidth = 0.6 / k; const e = deep * (W / 300); g.shadowColor = 'rgba(0,0,0,.65)'; g.shadowBlur = e * 1.6; g.shadowOffsetX = e * 0.7; g.shadowOffsetY = e; g.stroke(p); g.restore(); };
  for (const [type, on, o = {}] of r.ops) {
    if (type === 'rough3d') { relief(on.map((i) => r.objects[i])); continue; }
    for (const i of on) {
      const q = r.objects[i]; if (type === 'finish3d' || (outer.has(i) && type === 'profile')) continue;
      if ((type === 'engrave' && q.type !== 'text') || o.side === 'on') { const wide = o.side === 'on' ? 6 : 2 * (o.depth || 0.5) * 0.6 + 0.5; g.strokeStyle = rgb(dark, 0.5); g.lineWidth = Math.max(wide, 0.9 / k); g.stroke(shape(q)); if (o.side === 'on') { g.strokeStyle = rgb(dark, 0.75); g.lineWidth = wide * 0.55; g.stroke(shape(q)); } } else if (o.through || o.side === 'inside') { g.globalCompositeOperation = 'destination-out'; g.fill(shape(q), rule(q)); g.globalCompositeOperation = 'source-over'; } else sink(q, type === 'vcarve' ? 0.82 : Math.min(0.62, 0.22 + (o.depth || 3) * 0.055), type === 'vcarve' ? 1 : 1 + Math.min(5, (o.depth || 3) * 0.45));
    }
  }
  function relief(list) {
    const m = list.map(modelOf), b = { x0: Math.min(...m.map((q) => q.bounds.x0)), y0: Math.min(...m.map((q) => q.bounds.y0)), x1: Math.max(...m.map((q) => q.bounds.x1)), y1: Math.max(...m.map((q) => q.bounds.y1)) }, c = 1.25 / k, s = surface(m, b, c), h2 = (x, y) => { const v = s.H[Math.min(s.h - 1, Math.max(0, y)) * s.w + Math.min(s.w - 1, Math.max(0, x))]; return v === v ? v : 0; };
    const t = document.createElement('canvas'); t.width = s.w; t.height = s.h; const x2 = t.getContext('2d'), im = x2.createImageData(s.w, s.h);
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const v = s.H[y * s.w + x]; if (v !== v) continue;
      const nx = (h2(x - 1, y) - h2(x + 1, y)) / (2 * c), ny = (h2(x, y - 1) - h2(x, y + 1)) / (2 * c), l = 1 / Math.hypot(nx, ny, 1), lit = Math.max(0, (-0.5 * nx + 0.55 * ny + 0.67) * l), grain = 0.96 + 0.05 * Math.sin((s.h - y) * 0.55 + Math.sin(x * 0.02) * 3), a = (0.3 + 0.98 * lit) * grain * (1 + v * 0.012), i = ((s.h - 1 - y) * s.w + x) * 4;
      for (let e = 0; e < 3; e++) im.data[i + e] = Math.min(255, face[e] * a * 255); im.data[i + 3] = 255;
    }
    x2.putImageData(im, 0, 0); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(t, ox + b.x0 * k, oy - b.y1 * k, (b.x1 - b.x0) * k, (b.y1 - b.y0) * k); g.restore();
  }
  const f = cv.getContext('2d'); f.clearRect(0, 0, W, Hh); f.save(); f.shadowColor = 'rgba(20,25,35,.38)'; f.shadowBlur = W * 0.025; f.shadowOffsetY = W * 0.012; f.drawImage(lay, 0, 0); f.restore();
}
export function gallery(app, blankSheet) {
  const box = h('div.gal'), d = dialog('New project', box, null, { class: 'xl' });
  const go = async (f) => { d.close(); await f(); app.tab('design'); saveNow(); };
  let group = 'All', see = null, line = Promise.resolve(); const top = { y: 0 };
  /** Pictures are drawn when they scroll into view, one after another, so the page never stalls. */
  const later = (cv, t) => { const draw = () => { line = line.then(() => cv.isConnected && Promise.all(t.fonts.map(loadFont)).then(() => picture(cv, design(t, {})))).catch(() => {}).then(() => new Promise((r) => setTimeout(r, 12))); }; if (!window.IntersectionObserver) { draw(); return; } see = see || new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { see.unobserve(e.target); e.target.paint(); } }), { root: null, rootMargin: '200px' }); cv.paint = draw; see.observe(cv); };
  const tile = (t) => { const cv = h('canvas', { width: 360, height: 250, 'aria-hidden': 'true' }); later(cv, t); return h('button.tpl', { type: 'button', id: 'tpl-' + t.id, onclick: () => { top.y = box.parentElement.scrollTop; detail(t); } }, cv, h('strong', null, t.name), h('small', null, t.about)); };
  const home = () => {
    const shown = GROUPS.filter((g) => group === 'All' || g === group);
    box.replaceChildren(h('div.starts', null, btn('Empty sheet', 'new', () => go(blankSheet)), btn('Surfacing wizard', 'plane', () => { d.close(); surfacing(app); })),
      h('div.chips', { role: 'group', 'aria-label': 'Kind of design' }, ['All', ...GROUPS].map((g) => h('button', { type: 'button', class: g === group ? 'on' : '', 'aria-pressed': String(g === group), onclick: () => { group = g; top.y = 0; home(); } }, g))),
      ...shown.flatMap((g) => [group === 'All' && h('h3', null, g), h('div.cards', null, TEMPLATES.filter((t) => t.group === g).map(tile))]).filter(Boolean));
    if (box.parentElement) box.parentElement.scrollTop = top.y;
    const f = box.querySelector('.chips .on'); if (f) f.focus({ preventScroll: true });
  };
  const detail = (t) => {
    const v = defaults(t), cv = h('canvas', { width: 840, height: 580, 'aria-label': 'Picture of the design' }), size = h('p.note'), bad = h('p.note.warn', { hidden: true, role: 'alert' });
    let r = null; const make = btn('Create', null, () => go(() => useTemplate(t, v, app)), { class: 'primary' });
    const draw = () => { try { r = design(t, v); picture(cv, r); const m = settings.machine, big = r.stock.w > m.w + 0.01 || r.stock.h > m.h + 0.01; size.textContent = `Sheet needed: ${fmt(r.stock.w, 0)} × ${fmt(r.stock.h, 0)} × ${fmt(r.stock.t)} ${unit()}`; bad.hidden = !big; bad.textContent = `Larger than your machine can reach (${fmt(m.w, 0)} × ${fmt(m.h, 0)} ${unit()}).`; make.disabled = false; } catch (e) { bad.hidden = false; bad.textContent = 'These sizes do not work together. Try other values.'; make.disabled = true; } };
    const field = ([k, [l, kind, , min, max]]) => { if (kind !== 'text') return num(l, kind, () => v[k], (x) => { v[k] = x; draw(); }, { min, max, done: draw }); const i = h(t.fields[k][3] === 'area' ? 'textarea' : 'input', { value: v[k], rows: 3, maxLength: 200, 'aria-label': l, oninput: () => { v[k] = i.value; draw(); } }); return h('label.txt', null, h('span', null, l), i); };
    const F = Object.entries(t.fields);
    box.replaceChildren(h('div.det', null, cv, h('div.form', null, h('h3', null, t.name), F.filter((f) => f[1][1] === 'text').map(field), h('div.g2', null, F.filter((f) => f[1][1] !== 'text').map(field)), size, bad)), h('div.wizfoot', null, btn('All designs', 'left', home), h('span.sp'), make));
    if (box.parentElement) box.parentElement.scrollTop = 0;
    Promise.all(t.fonts.map(loadFont)).then(draw); const f = box.querySelector('input,textarea'); if (f) f.focus();
  };
  home();
}

/** First visit: say what this is, check machine and units, and offer good places to start. */
export function welcome(app) {
  settings.seen = true; saveSettings();
  const go = (f) => () => { d.close(); f(); }, card = (ic, t, s, f) => h('button.choice', { type: 'button', onclick: go(f) }, icon(ic, 26), h('span', null, h('strong', null, t), s));
  const d = dialog('Welcome to Millfly', h('div.wiz', null,
    h('ol.flow', { 'aria-label': 'How it works' }, [['Design', 'Draw or import'], ['Toolpaths', 'Choose how to cut'], ['Simulate', 'Watch it first'], ['Machine', 'Cut it']].map(([a, b], i) => h('li', null, h('b', null, String(i + 1)), h('strong', null, a), h('small', null, b)))),
    h('div.g2', null, pick('Your machine', MACHINES.map((m) => [m.id, m.name]), settings.machine.id, (v) => { settings.machine = JSON.parse(JSON.stringify(MACHINES.find((m) => m.id === v))); saveSettings(); }), h('div', null, h('span.lab', null, 'Units'), seg([['mm', 'Millimetres'], ['in', 'Inches']], settings.units, (v) => { settings.units = v; saveSettings(); }, { label: 'Units' }))),
    h('div.choices', null, card('star', 'Choose a design', 'Signs, boxes, trays and more. Change the text and sizes', () => app.newDoc()), card('play', 'Watch an example being cut', 'Plays the sign that is already open', () => app.simulate()), card('plane', 'Flatten a board or the machine bed', 'A short wizard sets everything up', () => app.surfacing()), card('new', 'Start with an empty sheet', 'Draw it yourself or import a file', () => app.emptySheet()))), null, { class: 'mid' });
}
