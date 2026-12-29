// Guided start: wizards with a live preview, and the gallery of built-in designs.
import { S, settings, saveSettings, blank, setDoc, add, addOp, snapshot, resetHistory, saveNow, commit, select, toolById, cutOf, withDoc, tryOut, modelOf, emit, loadClips } from './state.js';
import { CLIPS, solid, assetId } from './art/index.js';
import { surfaceJob, shapeJob, holesJob, holesSize, holeBits, drills, sheetFor } from './jobs.js';
import { TEMPLATES, GROUPS, defaults, design } from './core/gallery.js';
import { surface } from './core/relief.js';
import { mat } from './core/geom.js';
import { MATERIALS, MACHINES } from './core/library.js';
import { h, btn, num, pick, seg, toggle, dialog, icon, fmt, unit, time, toast } from './ui/dom.js';
import { path2D, COLORS } from './ui/editor2d.js';
import { sideView, depthText } from './ui/section.js';
import { worldContours, boxOf, loadFont } from './core/shapes.js';

const note = (t, c) => h('p.note', { class: c }, t);

/**
 * Steps inside one dialog, with a picture beside them. Each step: { title, body(redraw), ok() -> message when something is missing }.
 * see: the preview (see `preview`), kept in place while the steps change.
 */
function wizard(title, steps, finish, last, see) {
  let i = 0; const box = h('div.wiz'), d = dialog(title, h('div.det', null, see.el, box), null, { class: 'xl', closed: see.stop });
  const draw = () => {
    const s = steps[i], end = i === steps.length - 1, err = h('p.note.warn', { hidden: true, role: 'alert' });
    box.replaceChildren(h('div.steps', { 'aria-label': `Step ${i + 1} of ${steps.length}` }, steps.map((q, k) => h('span', { class: k === i ? 'on' : k < i ? 'past' : '' }, `${k + 1}. ${q.title}`))), ...[s.body(draw)].flat().filter(Boolean), err,
      h('div.wizfoot', null, i ? btn('Back', 'left', () => { i--; draw(); }) : null, h('span.sp'), btn(end ? (typeof last === 'function' ? last() : last) : 'Next', null, async () => {
        if (document.activeElement) document.activeElement.blur(); // take the number being typed
        const m = s.ok && s.ok(); if (m) { err.textContent = m; err.hidden = false; return; }
        if (end) { d.close(); await finish(); } else { i++; draw(); }
      }, { class: end ? 'go' : 'primary' })));
    const f = box.querySelector('.choice.on, input, .choice'); if (f) f.focus();
  };
  draw(); see.update();
}

// ---------- live preview ----------
const scaleOf = (cv, st) => { const pad = 84, W = cv.width - pad - 30, H = cv.height - pad - 30, k = Math.min(W / st.w, H / st.h); return { k, ox: pad + (W - st.w * k) / 2, oy: 30 + (H + st.h * k) / 2 }; };
/** The sheet from above: what is removed, the path of the bit, and the main sizes. */
function topView(cv, { doc, op, ids }, r) {
  const W = cv.width, H = cv.height, st = doc.stock, { k, ox, oy } = scaleOf(cv, st);
  const g = cv.getContext('2d'), rgb = (c, m = 1) => `rgb(${c.map((q) => Math.round(q * m * 255)).join()})`, [face, dark] = (MATERIALS.find((m) => m.id === st.mat) || MATERIALS[0]).rgb, css = (n) => getComputedStyle(cv).getPropertyValue(n).trim();
  const reset = () => g.setTransform(1, 0, 0, 1, 0, 0), place = () => g.setTransform(k, 0, 0, -k, ox, oy), mine = doc.objects.filter((o) => ids.includes(o.id)), sheet = () => { const p = new Path2D(); p.rect(0, 0, st.w, st.h); return p; };
  reset(); g.globalAlpha = 1; g.clearRect(0, 0, W, H); place(); g.fillStyle = rgb(face); g.fill(sheet());
  g.lineWidth = 1.5 / k; g.strokeStyle = rgb(dark, 0.7); g.globalAlpha = 0.6; for (const o of doc.objects) if (!ids.includes(o.id)) g.stroke(path2D(worldContours(o)));
  if (op.type === 'profile') { // fade what falls away
    const p = new Path2D(path2D(worldContours(mine[0]))); if (op.side === 'outside') p.rect(0, 0, st.w, st.h);
    g.globalAlpha = 0.6; g.fillStyle = css('--canvas'); g.fill(p, 'evenodd');
  }
  if (r) {
    const [zx, zy] = doc.zero.xy === 'c' ? [st.w / 2, st.h / 2] : [0, 0], top = doc.zero.z === 'bottom' ? st.t : 0;
    g.save(); g.clip(sheet()); g.lineJoin = g.lineCap = 'round';
    for (const { moves: m, tool } of r.programs) {
      const p = new Path2D(); let on = false;
      for (let i = 0; i < m.n; i++) { const j = i * 3; if (!m.K[i] || Math.min(m.P[j + 2], m.P[j + 5]) >= top - 1e-6) { on = false; continue; } if (!on) p.moveTo(m.P[j] + zx, m.P[j + 1] + zy); p.lineTo(m.P[j + 3] + zx + (m.P[j] === m.P[j + 3] && m.P[j + 1] === m.P[j + 4] ? 1e-3 : 0), m.P[j + 4] + zy); on = true; } // a plunge is a dot
      g.globalAlpha = op.type === 'surface' ? 0.28 : op.through ? 0.8 : 0.5; g.strokeStyle = rgb(dark, 0.4); g.lineWidth = tool.d; g.stroke(p);
      g.globalAlpha = 0.95; g.strokeStyle = COLORS[op.type]; g.lineWidth = 2 / k; g.stroke(p);
    }
    g.restore();
  }
  g.globalAlpha = 1; g.strokeStyle = css('--ink'); g.lineWidth = 2 / k; for (const o of mine) g.stroke(path2D(worldContours(o)));
  reset(); g.strokeStyle = css('--line'); g.lineWidth = 2; g.strokeRect(ox, oy - st.h * k, st.w * k, st.h * k);
  // sizes along the bottom and the left
  const b = mine.map(boxOf), x0 = ox + Math.min(...b.map((q) => q.x0)) * k, x1 = ox + Math.max(...b.map((q) => q.x1)) * k, y0 = oy - Math.min(...b.map((q) => q.y0)) * k, y1 = oy - Math.max(...b.map((q) => q.y1)) * k, Y = oy + 22, X = ox - 22;
  g.strokeStyle = css('--soft'); g.fillStyle = css('--ink'); g.font = '600 22px "Hanken Grotesk", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.beginPath(); g.moveTo(x0, Y - 7); g.lineTo(x0, Y + 7); g.moveTo(x1, Y - 7); g.lineTo(x1, Y + 7); g.moveTo(x0, Y); g.lineTo(x1, Y); g.moveTo(X - 7, y0); g.lineTo(X + 7, y0); g.moveTo(X - 7, y1); g.lineTo(X + 7, y1); g.moveTo(X, y0); g.lineTo(X, y1); g.stroke();
  g.fillText(`${fmt((x1 - x0) / k)} ${unit()}`, (x0 + x1) / 2, Y + 24); g.save(); g.translate(X - 24, (y0 + y1) / 2); g.rotate(-Math.PI / 2); g.fillText(`${fmt((y0 - y1) / k)} ${unit()}`, 0, 0); g.restore();
  if (mine.length === 1 && mine[0].r > 0) { const e = Math.min(mine[0].r, mine[0].w / 2, mine[0].h / 2) * k * 0.3, t = `R ${fmt(mine[0].r)}`, w = g.measureText(t).width + 16; if (x1 - x0 > w * 1.6 && y0 - y1 > 60) { const tx = x1 - e - w / 2 - 12, ty = y1 + e + 28; g.fillStyle = css('--panel'); g.globalAlpha = 0.85; g.fillRect(tx - w / 2, ty - 15, w, 30); g.globalAlpha = 1; g.fillStyle = css('--ink'); g.fillText(t, tx, ty); } }
}
/** The bit drawn to scale over a shape it does not fit into. */
function bitOver(cv, { doc, op, ids }) {
  const g = cv.getContext('2d'), o = doc.objects.find((q) => ids.includes(q.id)), d = toolById(op.tool).d, k = scaleOf(cv, doc.stock);
  g.save(); g.setTransform(k.k, 0, 0, -k.k, k.ox, k.oy); g.beginPath(); g.arc(o.x, o.y, d / 2, 0, 7); g.fillStyle = 'rgba(201,42,42,.25)'; g.fill(); g.strokeStyle = '#c92a2a'; g.lineWidth = 3 / k.k; g.setLineDash([8 / k.k, 6 / k.k]); g.stroke(); g.restore();
}
/** make() -> a job from jobs.js. problem() -> why it cannot be made, or null. Calculated with the real toolpaths, in the background. */
function preview(make, problem, hint = () => null) {
  const cv = h('canvas', { width: 960, height: 660, role: 'img', 'aria-label': 'The sheet from above, with the path of the bit' }), side = h('div'), text = h('p.note', { role: 'status' }), warn = h('div');
  let timer = 0, busy = false, again = false, off = false;
  const run = async () => {
    if (off) return; if (busy) { again = true; return; }
    busy = true;
    try {
      const bad = problem(), job = make(), show = (r) => { const c = withDoc(job.doc, () => cutOf(job.op, r)); topView(cv, job, r); side.replaceChildren(sideView(c)); return depthText(c); };
      warn.replaceChildren(...(bad ? [note(bad[1], 'warn')] : []));
      const t = show(null); text.textContent = bad ? '' : t; side.hidden = !!bad; // no depth or tabs to show for a cut that cannot be made
      if (bad && bad[0] === 2) bitOver(cv, job); else if (!bad) {
        const r = await tryOut(job.doc, job.op);
        if (!again && !off) { if (r.error) throw new Error(r.error); text.textContent = `${show(r)}${r.total ? ` About ${time(r.total)}.` : ''}`; warn.replaceChildren(...[...(r.warnings[job.op.id] || []), hint()].filter(Boolean).map((w) => note(w, 'warn'))); }
      }
    } catch (e) { warn.replaceChildren(note('The preview could not be made: ' + e.message, 'warn')); }
    busy = false; if (again) { again = false; run(); }
  };
  return { el: h('div.see', null, cv, side, text, warn), update: () => { clearTimeout(timer); timer = setTimeout(run, 120); }, stop: () => { off = true; clearTimeout(timer); } };
}
/** Number field that keeps v[k] and refreshes the preview. */
const field = (v, see) => (l, k, o = {}) => num(l, o.kind === undefined ? 'len' : o.kind, () => v[k], (x) => { v[k] = o.whole ? Math.round(x) : x; see.update(); }, { min: 0.05, ...o });
/** Make the job the open project. A new one can be undone back to the one before; an addition is one undo step. */
function open(job, app, adding, simulate) {
  if (adding) { S.doc = job.doc; app.sortOps(); S.op = null; commit(); select(job.ids); emit('op'); } else { const prev = snapshot(); setDoc(job.doc); S.op = null; resetHistory(prev); emit('select'); }
  saveNow(); if (simulate) app.simulate(); else app.tab('toolpaths');
}
const list = (items) => h('ul.checks', null, items.filter(Boolean).map((t) => h('li', null, icon('check', 18), t)));
const reach = (w, d) => { const m = settings.machine; return w > m.w || d > m.h ? `Your machine reaches ${fmt(m.w, 0)} × ${fmt(m.h, 0)} ${unit()}.` : null; };
/** Stops at the first step the problem belongs to, not before. */
const gate = (problem, step) => () => { const p = problem(); return p && p[0] <= step ? p[1] : null; };

// ---------- surfacing ----------
const JOBS = {
  board: ['Flatten a board', 'Skim a rough or cupped board until it is level', 'plane'],
  thick: ['Cut a board to a thickness', 'Skim it down to the exact size you need', 'rect'],
  bed: ['Level the machine bed', 'Make the spoilboard parallel to the machine', 'frame'],
};
export function surfacing(app) {
  const m = settings.machine, st = S.doc.stock, mills = () => settings.tools.filter((t) => t.kind === 'end' && t.d >= 3).sort((a, b) => b.d - a.d);
  const v = { job: 'board', tool: mills()[0], step: 0.7 };
  if (!v.tool) { toast('Add an end mill to your bits first', 'bad'); app.toolLibrary(); return; }
  const depth = () => (v.job === 'thick' ? v.t - v.to : v.cut);
  const set = (job) => { Object.assign(v, { job, w: st.w, h: st.h, t: st.t, cut: 1, to: Math.max(1, st.t - 2), mat: st.mat }); if (job === 'bed') Object.assign(v, { w: m.w - 10, h: m.h - 10, t: 12, cut: 0.5, mat: 'mdf' }); v.dir = v.w >= v.h ? 'x' : 'y'; };
  set('board');
  const problem = () => { const d = depth(); return !(d > 0) ? [1, 'The new thickness must be smaller than the thickness now.'] : d >= v.t - 0.5 ? [1, 'That would cut away nearly the whole board.'] : reach(v.w, v.h) ? [1, reach(v.w, v.h) + ' Make the area smaller, or do it in two halves.'] : null; };
  const make = () => surfaceJob({ name: JOBS[v.job][0], w: v.w, h: v.h, t: v.t, mat: v.mat, bottom: v.job === 'thick', tool: v.tool.id, depth: Math.max(0, depth()), dir: v.dir, step: v.step });
  const see = preview(make, problem), len = field(v, see), put = (k) => (x) => { v[k] = x; see.update(); };
  wizard('Flatten a surface', [
    { title: 'What', body: (draw) => [h('div.choices', null, Object.entries(JOBS).map(([k, [l, t, ic]]) => h('button.choice', { type: 'button', class: v.job === k ? 'on' : '', 'aria-pressed': String(v.job === k), onclick: () => { set(k); draw(); see.update(); } }, icon(ic, 24), h('span', null, h('strong', null, l), t))))] },
    { title: 'Size', body: () => [h('div.g2', null, len('Width (X)', 'w', { max: 3000 }), len('Depth (Y)', 'h', { max: 3000 }), len(v.job === 'bed' ? 'Spoilboard thickness' : 'Thickness now', 't', { max: 300, title: 'Measure at the thickest spot' }), v.job === 'thick' ? len('Thickness you need', 'to', { max: 300 }) : len('Remove in total', 'cut', { max: 20 })),
      v.job !== 'bed' && pick('Material', MATERIALS.map((q) => [q.id, q.name]), v.mat, put('mat')),
      note(v.job === 'bed' ? 'The area starts 10 mm smaller than your machine can reach, so the bit stays clear of the end stops. Make sure there are no screws or clamps in it.' : v.job === 'thick' ? 'Z zero will be on the machine bed, so the board comes out at this thickness.' : 'Remove at least the height difference between the highest and lowest spot.')], ok: gate(problem, 1) },
    { title: 'Bit', body: () => [pick('Bit', mills().map((t) => [t.id, t.name]), v.tool.id, (x) => { v.tool = settings.tools.find((t) => t.id === x); see.update(); }), seg([['x', 'Rows along X'], ['y', 'Rows along Y']], v.dir, put('dir'), { label: 'Direction' }), seg([[0.5, 'Fine'], [0.7, 'Normal'], [0.85, 'Fast']], v.step, put('step'), { label: 'Finish' }),
      note('A wide bit is much quicker. Follow the grain where you can. Use only a bit you really have: its shank must fit your collet, up to 7 mm on the TTC6050.')] },
    { title: 'Ready', body: () => [list([`Fit the ${v.tool.name}`, v.job === 'bed' ? 'Clear the bed: no clamps, screws or probe wire' : 'Hold the board from the sides, or with tape. Clamps on top would be hit', 'X and Y zero: the front left corner of the area', v.job === 'thick' ? 'Z zero: the machine bed, beside the board' : 'Z zero: the highest spot of the surface']), note('This starts a new project. Undo brings the current one back. Set Z to zero again before the next job, because the surface will be lower.')], ok: gate(problem, 3) },
  ], () => open(make(), app, false, true), 'Create and simulate', see);
}

// ---------- shapes and holes ----------
/** The step about the sheet, shared by the shape and hole wizards. size() -> outer size of what is cut. */
function sheetStep(v, see, size, problem, bit = () => 0) {
  const len = field(v, see), auto = (l, k, side) => num(l, 'len', () => v[k], (x) => { v[k] = x; see.update(); }, { min: 1, max: 3000, auto: () => fmt(sheetFor(size().w, size().h, bit())[side]) });
  return { title: 'Material', ok: gate(problem, 1), body: (draw) => [
    S.doc.objects.length && seg([[false, 'New project'], [true, 'Add to the open one']], v.into, (x) => { v.into = x; draw(); see.update(); }, { label: 'Where to put it' }),
    v.into ? [h('div.g2', null, num('Middle from the left', 'len', () => v.x ?? S.doc.stock.w / 2, (x) => { v.x = x; see.update(); }), num('Middle from the front', 'len', () => v.y ?? S.doc.stock.h / 2, (x) => { v.y = x; see.update(); })), note(`The sheet is ${fmt(S.doc.stock.w)} × ${fmt(S.doc.stock.h)} × ${fmt(S.doc.stock.t)} ${unit()}. You can still drag the shape afterwards.`)]
      : [h('div.g2', null, pick('Material', MATERIALS.map((q) => [q.id, q.name]), v.mat, (x) => { v.mat = x; see.update(); }), len('Thickness', 't', { min: 0.1, max: 300 }), auto('Sheet width', 'sw', 'w'), auto('Sheet depth', 'sh', 'h')), note('Measure the thickness: it decides how deep the bit goes. The grey sheet size leaves room for clamps.')]].flat() };
}
const stockOf = (v, s, bit) => { const a = sheetFor(s.w, s.h, bit); return v.into ? S.doc.stock : { w: v.sw || a.w, h: v.sh || a.h, t: v.t, mat: v.mat }; };
/** Does something of this size, at its place, fit the sheet and the machine? */
function fits(v, s, extra) {
  const st = stockOf(v, s, extra), x = v.into && v.x !== undefined ? v.x : st.w / 2, y = v.into && v.y !== undefined ? v.y : st.h / 2;
  if (x - s.w / 2 < -1e-6 || y - s.h / 2 < -1e-6 || x + s.w / 2 > st.w + 1e-6 || y + s.h / 2 > st.h + 1e-6) return [1, `It does not fit the sheet of ${fmt(st.w)} × ${fmt(st.h)} ${unit()}.`];
  const far = reach(x + s.w / 2 + extra, y + s.h / 2 + extra); return far ? [1, far + ' Make it smaller, or use a smaller sheet.'] : null;
}
const start = () => ({ into: false, mat: S.doc.stock.mat, t: S.doc.stock.t, sw: null, sh: null });
const ready = (v, tool, through, tabs) => [list([`Fit the ${tool.name}`, through ? 'Put a waste board under the material: the bit goes slightly deeper than the sheet' : 'Fix the sheet flat on the bed', 'Keep clamps away from the path of the bit', tabs === false && 'Hold down the loose piece with tape: there are no tabs', !v.into && 'X and Y zero: the front left corner of the sheet', !v.into && 'Z zero: the top of the material']), note(v.into ? 'It is added to the open project. Undo takes it out again.' : 'This starts a new project. Undo brings the current one back.')];

const HOW = { out: ['Cut out a part', 'You keep the piece in the middle', 'profile'], opening: ['Cut an opening', 'You keep the sheet around it', 'frame'], pocket: ['Hollow a pocket', 'Flat floor at the depth you choose', 'pocket'] };
export function shape(app, kind) {
  const round = kind === 'ellipse', v = { ...start(), how: 'out', w: 100, h: round ? 100 : 60, r: 5, depth: Math.min(5, S.doc.stock.t / 2), tool: toolById('t3175').id, tabs: true };
  const mills = settings.tools.filter((t) => t.kind === 'end').sort((a, b) => a.d - b.d); if (!mills.length) { toast('Add an end mill to your bits first', 'bad'); app.toolLibrary(); return; }
  if (!mills.some((t) => t.id === v.tool)) v.tool = mills[0].id;
  const tool = () => mills.find((t) => t.id === v.tool), size = () => ({ w: v.w, h: round ? v.w : v.h }), around = () => (v.how === 'out' ? tool().d : 0), small = () => Math.min(size().w, size().h), name = round ? 'Circle' : 'Rectangle';
  const problem = () => {
    if (!round && v.r > small() / 2 + 1e-6) return [0, `The corner radius can be at most ${fmt(small() / 2)} ${unit()} at this size.`];
    if (v.how === 'pocket' && v.depth >= stockOf(v, size()).t) return [1, 'The pocket is as deep as the material. Make it shallower, or cut an opening instead.'];
    return fits(v, size(), around()) || (v.how !== 'out' && tool().d > small() - 0.5 ? [2, `The ${tool().name} is too wide for this. Choose a thinner bit.`] : null);
  };
  const make = () => shapeJob({ shape: kind, how: v.how, name, ...size(), r: v.r, depth: v.depth, stock: stockOf(v, size(), around()), tool: v.tool, tabs: v.tabs, x: v.into ? v.x : undefined, y: v.into ? v.y : undefined }, v.into ? S.doc : null);
  const edge = () => { const st = stockOf(v, size(), around()), x = v.into && v.x !== undefined ? v.x : st.w / 2, y = v.into && v.y !== undefined ? v.y : st.h / 2, s = size(), d = around(); return d && Math.min(x - s.w / 2, y - s.h / 2, st.w - x - s.w / 2, st.h - y - s.h / 2) < d ? 'The bit cuts through the edge of the sheet here. Keep clamps away, or use a larger sheet or a thinner bit.' : null; };
  const see = preview(make, problem, edge), len = field(v, see);
  wizard(name, [
    { title: 'Size', ok: gate(problem, 0), body: (draw) => [h('div.choices.tight', null, Object.entries(HOW).map(([k, [l, t, ic]]) => h('button.choice', { type: 'button', class: v.how === k ? 'on' : '', 'aria-pressed': String(v.how === k), onclick: () => { v.how = k; draw(); see.update(); } }, icon(ic, 22), h('span', null, h('strong', null, l), t)))),
      h('div.g2', null, round ? len('Diameter', 'w', { min: 1, max: 3000 }) : [len('Width (X)', 'w', { min: 1, max: 3000 }), len('Depth (Y)', 'h', { min: 1, max: 3000 }), len('Corner radius', 'r', { min: 0, max: 1500 })], v.how === 'pocket' && len('How deep', 'depth', { max: 300 })),
      note(v.how === 'out' ? 'The bit runs outside the line, so the part comes out at exactly this size.' : 'The bit runs inside the line, so the hole comes out at exactly this size.')] },
    sheetStep(v, see, size, problem, around),
    { title: 'Bit', ok: gate(problem, 2), body: () => { const corner = note('', 'warn'), look = () => { const q = tool().d / 2; corner.hidden = round || v.how === 'out' || tool().d > small() - 0.5 || v.r >= q - 1e-6; corner.textContent = `The bit is round, so the inside corners get a radius of ${fmt(q)} ${unit()} instead of ${fmt(v.r)}. Choose a thinner bit for tighter corners.`; }; look();
      return [pick('Bit', mills.map((t) => [t.id, t.name]), v.tool, (x) => { v.tool = x; look(); see.update(); }), corner, v.how !== 'pocket' && toggle('Holding tabs', v.tabs, (x) => { v.tabs = x; see.update(); }), v.how !== 'pocket' && note('Tabs are small bridges that keep the loose piece in place. Cut them with a knife afterwards.'), note('Speeds and depth per pass are chosen for the bit and the material. You can change them later under Toolpaths.')]; } },
    { title: 'Ready', ok: gate(problem, 3), body: () => ready(v, tool(), v.how !== 'pocket', v.how === 'pocket' ? undefined : v.tabs) },
  ], () => open(make(), app, v.into, !v.into), () => (v.into ? 'Add to the project' : 'Create and simulate'), see);
}
export function holes(app) {
  const v = { ...start(), nx: 4, ny: 2, gx: 32, gy: 32, d: 6, through: true, depth: Math.min(5, S.doc.stock.t / 2), tool: null }, size = () => holesSize(v);
  const bits = () => holeBits(v.d), tool = () => bits().find((t) => t.id === v.tool) || bits()[0];
  const problem = () => ((v.nx > 1 && v.gx <= v.d) || (v.ny > 1 && v.gy <= v.d) ? [0, 'The holes run into each other. Use a larger distance.'] : !tool() ? [0, 'None of your bits is thin enough for this hole. Add one under Your bits, or make the hole larger.'] : !v.through && v.depth >= stockOf(v, size()).t ? [1, 'The holes are as deep as the material. Make them shallower, or go all the way through.'] : fits(v, size(), 0));
  const make = () => holesJob({ ...v, tool: tool() || toolById(''), stock: stockOf(v, size()), x: v.into ? v.x : undefined, y: v.into ? v.y : undefined }, v.into ? S.doc : null);
  const see = preview(make, problem), len = field(v, see), count = { kind: '', whole: true, min: 1, max: 40 };
  wizard('Rows of holes', [
    { title: 'Holes', ok: gate(problem, 0), body: (draw) => [h('div.g2', null, len('Across', 'nx', count), len('Up', 'ny', count), len('Distance across', 'gx', { min: 0.5, max: 1000 }), len('Distance up', 'gy', { min: 0.5, max: 1000 }), len('Hole diameter', 'd', { min: 0.5, max: 200 }), !v.through && len('How deep', 'depth', { max: 300 })),
      seg([[true, 'All the way through'], [false, 'Part of the way']], v.through, (x) => { v.through = x; draw(); see.update(); }, { label: 'How deep' }), note('Distances are from the middle of one hole to the middle of the next.')] },
    sheetStep(v, see, size, problem),
    { title: 'Bit', ok: gate(problem, 2), body: () => { const how = note(''), look = () => { how.textContent = drills(tool(), v.d) ? 'The bit goes straight down and lifts now and then to clear the chips.' : 'The bit is thinner than the hole, so it circles inside it to reach the exact size.'; }; look(); return [pick('Bit', bits().map((t) => [t.id, t.name]), tool().id, (x) => { v.tool = x; look(); see.update(); }), how]; } },
    { title: 'Ready', ok: gate(problem, 3), body: () => ready(v, tool(), v.through) },
  ], () => open(make(), app, v.into, !v.into), () => (v.into ? 'Add to the project' : 'Create and simulate'), see);
}
const WIZARDS = [['plane', 'Flatten a surface', 'Level a board or the machine bed, or cut to a thickness', surfacing], ['rect', 'Rectangle', 'Exact size and corner radius: a part, an opening or a pocket', (a) => shape(a, 'rect')], ['ellipse', 'Circle', 'Exact diameter: a disc, an opening or a pocket', (a) => shape(a, 'ellipse')], ['holes', 'Rows of holes', 'Evenly spaced, all the way through or to a depth', holes]];
const wizardCards = (go) => h('div.choices.two', null, WIZARDS.map(([ic, l, t, f]) => h('button.choice', { type: 'button', onclick: () => go(f) }, icon(ic, 24), h('span', null, h('strong', null, l), t))));
export function wizards(app) { const d = dialog('What do you want to do?', wizardCards((f) => { d.close(); f(app); }), null, { class: 'wide' }); }

// ---------- templates ----------
export async function useTemplate(tpl, values, app, first) {
  await Promise.all(tpl.fonts.map(loadFont)); if (tpl.clips) await loadClips(tpl.clips(values));
  const prev = first ? null : snapshot(), r = design(tpl, values);
  setDoc({ ...blank(), name: r.name, stock: r.stock });
  const ids = r.objects.map((o) => add(o).id);
  for (const [type, on, o] of r.ops) { const op = addOp(type, on.map((i) => ids[i])), t = op.tool; Object.assign(op, o); if (!settings.tools.some((q) => q.id === op.tool)) op.tool = t; }
  app.sortOps(); S.op = null; resetHistory(prev); emit('select');
}
/** Small height maps, for the pictures of designs only. */
const sketch = new Map(), fetchFor = async (t, v) => { await Promise.all(t.fonts.map(loadFont)); if (t.clips) for (const id of t.clips(v)) sketch.set(assetId(id), await solid(id, 220)); };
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
    const m = list.map((o) => { const q = modelOf(o); return q.kind === 'map' ? { ...q, ...sketch.get(q.asset), w: q.w, h: q.h, height: q.height, kind: 'map', inv: mat.inv(q.m) } : q; }), b = { x0: Math.min(...m.map((q) => q.bounds.x0)), y0: Math.min(...m.map((q) => q.bounds.y0)), x1: Math.max(...m.map((q) => q.bounds.x1)), y1: Math.max(...m.map((q) => q.bounds.y1)) }, c = 1.25 / k, s = surface(m, b, c), h2 = (x, y) => { const v = s.H[Math.min(s.h - 1, Math.max(0, y)) * s.w + Math.min(s.w - 1, Math.max(0, x))]; return v === v ? v : 0; };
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
  let group = 'All', find = '', see = null, line = Promise.resolve(); const top = { y: 0 };
  /** Pictures are drawn when they scroll into view, one after another, so the page never stalls. */
  const later = (cv, t) => { const draw = () => { line = line.then(() => cv.isConnected && fetchFor(t, {}).then(() => picture(cv, design(t, {})))).catch(() => {}).then(() => new Promise((r) => setTimeout(r, 12))); }; if (!window.IntersectionObserver) { draw(); return; } see = see || new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { see.unobserve(e.target); e.target.paint(); } }), { root: null, rootMargin: '200px' }); cv.paint = draw; see.observe(cv); };
  const tile = (t) => { const cv = h('canvas', { width: 360, height: 250, 'aria-hidden': 'true' }); later(cv, t); return h('button.tpl', { type: 'button', id: 'tpl-' + t.id, onclick: () => { top.y = box.parentElement.scrollTop; detail(t); } }, cv, h('strong', null, t.name), h('small', null, t.about)); };
  const home = () => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean), of = (g) => TEMPLATES.filter((t) => t.group === g && words.every((q) => `${t.name} ${t.about} ${t.group}`.toLowerCase().includes(q))), shown = GROUPS.filter((g) => (group === 'All' || g === group) && of(g).length), few = 8, short = group === 'All' && !words.length;
    box.replaceChildren(h('div.starts', null, btn('Empty sheet', 'new', () => go(blankSheet)), btn('Use a wizard', 'wand', () => { d.close(); wizards(app); })),
      h('input.find', { type: 'search', placeholder: `Search ${TEMPLATES.length} designs`, 'aria-label': 'Search the designs', value: find, oninput: (e) => { find = e.target.value; const at = e.target.selectionStart; home(); const n = box.querySelector('.find'); n.focus(); n.setSelectionRange(at, at); } }),
      h('div.chips', { role: 'group', 'aria-label': 'Kind of design' }, ['All', ...GROUPS].map((g) => h('button', { type: 'button', class: g === group ? 'on' : '', 'aria-pressed': String(g === group), onclick: () => { group = g; top.y = 0; home(); } }, g))),
      ...(shown.length ? shown.flatMap((g) => { const l = of(g), cut = short && l.length > few + 2; return [group === 'All' && h('h3', null, g), h('div.cards', null, (cut ? l.slice(0, few) : l).map(tile)), cut && h('button.link', { type: 'button', onclick: () => { group = g; top.y = 0; home(); } }, `Show all ${l.length}`)]; }).filter(Boolean) : [note('Nothing found. Try another word.')]));
    if (box.parentElement) box.parentElement.scrollTop = top.y;
    const f = box.querySelector('.chips .on'); if (f && document.activeElement !== box.querySelector('.find')) f.focus({ preventScroll: true });
  };
  const detail = (t) => {
    const v = defaults(t), cv = h('canvas', { width: 840, height: 580, 'aria-label': 'Picture of the design' }), size = h('p.note'), bad = h('p.note.warn', { hidden: true, role: 'alert' });
    let r = null; const make = btn('Create', null, () => go(() => useTemplate(t, v, app)), { class: 'primary' });
    const draw = () => { try { r = design(t, v); picture(cv, r); const m = settings.machine, big = r.stock.w > m.w + 0.01 || r.stock.h > m.h + 0.01; size.textContent = `Sheet needed: ${fmt(r.stock.w, 0)} × ${fmt(r.stock.h, 0)} × ${fmt(r.stock.t)} ${unit()}`; bad.hidden = !big; bad.textContent = `Larger than your machine can reach (${fmt(m.w, 0)} × ${fmt(m.h, 0)} ${unit()}).`; make.disabled = false; } catch (e) { bad.hidden = false; bad.textContent = 'These sizes do not work together. Try other values.'; make.disabled = true; } };
    const field = ([k, [l, kind, , min, max]]) => { if (kind === 'clip') { const by = {}; for (const c of CLIPS.filter(t.choices)) (by[c.group] = by[c.group] || []).push([c.id, c.name]); return pick(l, Object.entries(by).map(([g, items]) => ({ group: g, items })), v[k], (x) => { v[k] = x; fetchFor(t, v).then(draw, draw); }); } if (kind !== 'text') return num(l, kind, () => v[k], (x) => { v[k] = x; draw(); }, { min, max, done: draw }); const i = h(t.fields[k][3] === 'area' ? 'textarea' : 'input', { value: v[k], rows: 3, maxLength: 200, 'aria-label': l, oninput: () => { v[k] = i.value; draw(); } }); return h('label.txt', null, h('span', null, l), i); };
    const F = Object.entries(t.fields);
    box.replaceChildren(h('div.det', null, cv, h('div.form', null, h('h3', null, t.name), F.filter((f) => ['text', 'clip'].includes(f[1][1])).map(field), h('div.g2', null, F.filter((f) => !['text', 'clip'].includes(f[1][1])).map(field)), size, bad)), h('div.wizfoot', null, btn('All designs', 'left', home), h('span.sp'), make));
    if (box.parentElement) box.parentElement.scrollTop = 0;
    fetchFor(t, v).then(draw, draw); const f = box.querySelector('input,textarea'); if (f) f.focus();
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
    h('div.choices', null, card('star', 'Choose a design', 'Signs, boxes, trays and more. Change the text and sizes', () => app.newDoc()), card('play', 'Watch an example being cut', 'Plays the sign that is already open', () => app.simulate()), card('wand', 'Use a wizard', 'Flatten a board, cut a rectangle or circle, make holes', () => app.wizards()), card('new', 'Start with an empty sheet', 'Draw it yourself or import a file', () => app.emptySheet()))), null, { class: 'mid' });
}
