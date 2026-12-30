// Your bits: collections, shapes and sizes, and the speeds saved with each bit.
import { S, settings, saveSettings, toolById, commit, uid, changed, speeds, matById, materialItems, addMaterials } from '../state.js';
import { KIND_NAMES } from '../core/library.js';
import { SETS, bitName, cleanBit, sameBit, savedCut, bitShape } from '../core/bits.js';
import { clamp } from '../core/geom.js';
import { h, btn, ibtn, num, pick, dialog, menu, toast, fmt, unit, inch, waits } from './dom.js';

const note = (t, c) => h('p.note', { class: c }, t);
const bitIcon = (t) => { const c = h('canvas', { width: 28, height: 44 }), x = c.getContext('2d'), w = clamp(t.d * 2, 5, 22), m = 14, y = 40, L = m - w / 2, R = m + w / 2; c.style.cssText = 'width:14px;height:22px'; x.fillStyle = '#9aa3ad'; x.fillRect(m - 5, 2, 10, 14); x.fillStyle = '#d9a441'; x.beginPath(); x.moveTo(L, 15); x.lineTo(R, 15); if (t.kind === 'v') { const q = Math.min(24, w / 2 / Math.tan((t.angle * Math.PI) / 360)); x.lineTo(R, y - q); x.lineTo(m, y); x.lineTo(L, y - q); } else if (t.kind === 'ball') { x.lineTo(R, y - w / 2); x.arc(m, y - w / 2, w / 2, 0, Math.PI); } else if (t.kind === 'drill') { x.lineTo(R, y - 5); x.lineTo(m, y); x.lineTo(L, y - 5); } else { x.lineTo(R, y); x.lineTo(L, y); } x.fill(); return c; };
/** Side view of a bit with its sizes. The tip is on the right. */
export function bitPicture(t) {
  const W = 540, H = 176, { p, cut, len } = bitShape(t), rm = Math.max(...p.map((q) => q[1])), k = Math.min((W - 150) / len, 92 / (2 * rm)), x0 = 16 + (W - 150 + len * k) / 2, y0 = (H - 57) / 2, X = (z) => +(x0 - z * k).toFixed(2), Y = (r) => +(y0 - r * k).toFixed(2);
  const el = (n, a, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', n); for (const q in a) e.setAttribute(q, a[q]); e.append(...kids); return e; }, line = (pts) => pts.map(([z, r], i) => `${i ? 'L' : 'M'}${X(z)} ${Y(r)}`).join('');
  const body = (pts) => line([...pts, ...pts.slice().reverse().map(([z, r]) => [z, -r])]) + 'Z', radius = (z) => { for (let i = 1; i < p.length; i++) if (z <= p[i][0]) { const [a, q] = p[i - 1], [b, s] = p[i]; return b === a ? s : q + ((s - q) * (z - a)) / (b - a); } return 0; };
  const cutting = p.filter((q) => q[0] <= cut + 1e-9), shank = p.filter((q) => q[0] >= cut - 1e-9).slice(-3), edges = [], n = Math.max(1, Math.round(t.flutes || 2)), straight = t.kind === 'v' || (t.kind === 'end' && t.d >= 16), lead = 5.44 * t.d;
  if (straight) { for (let i = 0; i < n; i++) { const a = 1.1 + (i / n) * 2 * Math.PI; if (Math.sin(a) > 0) edges.push(cutting.slice(t.kind === 'end' ? 1 : 0).map(([z, r]) => [z, r * Math.cos(a)])); } }
  else for (let i = -n; i < (cut / lead) * n; i++) { const e = []; for (let j = 0; j <= 20; j++) { const z = ((i / n) + j / 40) * lead; if (z >= 0 && z <= cut) e.push([z, radius(z) * Math.cos((j / 20) * Math.PI)]); } if (e.length > 1) edges.push(e); }
  const text = (x, y, s, a) => el('text', { x, y, ...a }, s), size = (v) => `${fmt(v, 3)} ${unit()}`, below = y0 + rm * k;
  const dim = (z, y, s, c) => [el('path', { class: 'dim ' + (c || ''), d: `M${X(0)} ${y}H${X(z)}M${X(0)} ${y - 5}v10M${X(z)} ${y - 5}v10` }), text(Math.max(70, (X(0) + X(z)) / 2), y + 15, s, { 'text-anchor': 'middle' })];
  const xd = x0 + 14, r = t.d / 2, side = [size(t.d) + ' wide', t.kind === 'v' && `${+(t.angle || 60).toFixed(1)}° angle`, t.kind === 'v' && t.tip > 0 && size(t.tip) + ' tip'].filter(Boolean);
  const label = `${KIND_NAMES[t.kind]}, ${side.join(', ')}, cuts ${size(t.flute || 0)} deep, ${t.len ? size(t.len) + ' long' : 'full length not set'}`;
  return el('svg', { class: 'bitpic', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label }, el('path', { class: 'shank' + (t.len ? '' : ' guess'), d: body(shank) }), el('path', { class: 'cut', d: body(cutting) }), ...edges.map((e) => el('path', { class: 'edge', 'stroke-width': Math.max(1, Math.min(5, t.d * k * 0.07)), d: line(e) })),
    el('path', { class: 'dim', d: `M${xd} ${Y(r)}V${Y(-r)}M${xd - 5} ${Y(r)}h10M${xd - 5} ${Y(-r)}h10` }), ...side.map((s, i) => text(xd + 12, y0 + 5 + (i - (side.length - 1) / 2) * 17, s)), ...dim(t.flute || 0, below + 12, `${size(t.flute || 0)} cutting`), ...dim(len, below + 42, t.len ? `${size(t.len)} full length` : 'full length not set', t.len ? '' : 'guess'));
}
const NEW = ' new';

function askName(title, value, ok) {
  const i = h('input', { type: 'text', value, maxLength: 40, 'aria-label': 'Name', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); d.close(); } } }), done = () => { const n = i.value.trim(); if (n) ok(n); };
  const d = dialog(title, i, [['Cancel', null], ['OK', done, 'primary']]); i.focus(); i.select();
}

/** o: { pickFile, saveFile, closed } */
export function bitsDialog(o) {
  const box = h('div.tools'); let cur = null, set = '', mat = '*';
  const named = (e) => { const l = e.id && box.querySelector(`label[for="${e.id}"]`); return (l ? l.textContent : e.getAttribute('aria-label')) || ''; }, fields = (k) => [...box.querySelectorAll('input,select,textarea,button')].filter((e) => named(e) === k);
  // Redraw once the next field has the focus and the mouse is up, then give that field its focus back.
  const redraw = () => { if (waits(box, redraw)) return; const a = document.activeElement, k = box.contains(a) && named(a), i = k ? fields(k).indexOf(a) : 0; draw(); const e = k && fields(k)[i]; if (e) { e.focus({ preventScroll: true }); if (e.select) e.select(); } };
  const save = () => { saveSettings(); setTimeout(redraw, 0); }, shown = () => settings.tools.filter((t) => !set || t.set === set);
  const newSet = (then) => askName('New collection', '', (n) => { if (!settings.sets.includes(n)) settings.sets.push(n); then(n); save(); });
  const addBit = (t) => { cur = { id: uid(), auto: true, ...t, ...(set ? { set } : {}) }; settings.tools.push(cur); save(); };
  const ready = (k) => {
    const [name, bits] = SETS[k], fresh = bits.filter((b) => !settings.tools.some((t) => sameBit(t, b)));
    if (!fresh.length) { toast('You already have all of these'); return; }
    if (!settings.sets.includes(name)) settings.sets.push(name);
    for (const b of fresh) settings.tools.push({ id: uid(), auto: true, ...b, set: name });
    set = name; cur = null; save(); toast(`${fresh.length} bits added. Delete the ones you do not own.`, 'good');
  };
  const load = async () => {
    const [f] = await o.pickFile('.json'); if (!f) return;
    try {
      const d = JSON.parse(await f.text()); if (d.app !== 'millfly-bits' || !Array.isArray(d.bits)) throw new Error('it is not a Millfly bit collection');
      let n = 0; addMaterials(d.materials);
      for (const q of d.bits) { const t = cleanBit(q); if (!t || settings.tools.some((x) => x.id === t.id || (sameBit(x, t) && x.name === t.name))) continue; if (typeof q.set === 'string' && q.set.trim()) { t.set = q.set.trim().slice(0, 40); if (!settings.sets.includes(t.set)) settings.sets.push(t.set); } settings.tools.push(t); n++; }
      set = ''; save(); toast(n ? `${n} bit${n === 1 ? '' : 's'} added` : 'You already have all of these', n ? 'good' : '');
    } catch (e) { toast('Could not read this file: ' + e.message, 'bad'); }
  };
  const more = (e) => menu(e.currentTarget, [{ head: 'Ready-made sets' }, { icon: 'plus', label: 'Metric sizes', hint: '1 to 8 mm, V-bits, drills', do: () => ready('mm') }, { icon: 'plus', label: 'Inch sizes', hint: '1/32" to 1/2", V-bits, drills', do: () => ready('in') }, '-',
    { icon: 'group', label: 'New collection', do: () => newSet((n) => { set = n; cur = null; }) },
    set && { icon: null, label: `Rename “${set}”`, do: () => askName('Rename collection', set, (n) => { settings.sets = [...new Set(settings.sets.map((s) => (s === set ? n : s)))]; for (const t of settings.tools) if (t.set === set) t.set = n; set = n; save(); }) },
    set && { icon: 'trash', label: `Remove “${set}”`, hint: 'The bits themselves are kept', do: () => { settings.sets = settings.sets.filter((s) => s !== set); for (const t of settings.tools) if (t.set === set) delete t.set; set = ''; save(); } }, '-',
    { icon: 'import', label: 'Import from a file', do: load }, { icon: 'download', label: set ? `Export “${set}”` : 'Export all bits', disabled: !shown().length, do: () => o.saveFile(`${set || 'Bits'}.json`, JSON.stringify({ app: 'millfly-bits', v: 1, bits: shown(), materials: settings.materials.filter((m) => shown().some((t) => (t.cuts || {})[m.id])) }, null, 1), 'application/json') }]);
  const small = (t) => `${t.auto && t.kind !== 'v' ? '' : fmt(t.d, 3) + ' ' + unit() + ', '}${t.flutes} edge${t.flutes === 1 ? '' : 's'}, cuts ${fmt(t.flute || 0)} ${unit()} deep${t.len ? `, ${fmt(t.len)} ${unit()} long` : ''}${t.cuts ? ', own speeds' : ''}`;
  function draw() {
    const top = (box.querySelector('.list') || {}).scrollTop || 0, l = shown();
    const groups = Object.entries(KIND_NAMES).map(([k, n]) => [n, l.filter((t) => t.kind === k).sort((a, b) => a.d - b.d || (a.angle || 0) - (b.angle || 0))]).filter((g) => g[1].length);
    const rows = h('div.list', null, groups.flatMap(([n, ts]) => [h('div.lh', null, n + 's'), ...ts.map((t) => h('button.li', { type: 'button', class: t === cur ? 'on' : '', 'aria-pressed': String(t === cur), onclick: () => { cur = t; draw(); } }, bitIcon(t), h('span', null, t.name, h('small', null, small(t)))))]), !l.length && note('This collection is empty. Add a bit, or open one of your bits and move it here.'));
    box.replaceChildren(h('div.bitcol', null, h('div.row', null, pick('Collection', [['', `All bits (${settings.tools.length})`], ...settings.sets.map((s) => [s, `${s} (${settings.tools.filter((t) => t.set === s).length})`]), [NEW, 'New collection…']], set, (v) => { if (v === NEW) { draw(); newSet((n) => { set = n; cur = null; }); return; } set = v; if (cur && set && cur.set !== set) cur = null; draw(); }, { class: 'grow' }), ibtn('Sets, import and export', 'more', more)), rows, btn('Add a bit', 'plus', () => addBit({ kind: 'end', d: inch() ? 6.35 : 4, flutes: 2, flute: 15 }), { class: 'wide' })),
      cur ? form(cur) : h('div.form', null, note('Choose a bit to change it, or add your own. Measure the cutting diameter with calipers for the best fit.'), note(`Sizes are in ${inch() ? 'inches' : 'millimetres'}. You can also type the other unit, such as ${inch() ? '6 mm' : '1/8 in'}, and it is converted.`), !settings.sets.length && btn(inch() ? 'Add a set of inch sizes' : 'Add a set of metric sizes', 'plus', () => ready(inch() ? 'in' : 'mm')))); 
    rows.scrollTop = top;
  }
  function form(t) {
    const n = h('input.title', { value: t.name, maxLength: 60, 'aria-label': 'Bit name', title: 'Empty the name to have it follow the size', onchange: () => { const q = n.value.trim(); t.auto = !q || q === bitName(t, settings.units); if (!t.auto) t.name = q; save(); }, onkeydown: (e) => { if (e.key === 'Enter') n.blur(); } });
    const see = h('div.bitsee', null, bitPicture(t)), look = (q) => see.replaceChildren(bitPicture(q));
    const f = (l, k, kind, p) => num(l, kind, () => t[k], (v) => { if (v === null) delete t[k]; else t[k] = v; }, { ...p, done: save, live: () => look(t), typed: (v) => look({ ...t, [k]: v }) });
    const own = () => (t.cuts || {})[mat] || {}, put = (k, v) => { const c = { ...own(), [k]: v }; if (!v) delete c[k]; t.cuts = { ...t.cuts, [mat]: c }; if (!Object.keys(c).length) delete t.cuts[mat]; if (!Object.keys(t.cuts).length) delete t.cuts; };
    const guess = (k) => { const all = mat === '*' ? {} : savedCut(t, '*'); if (all[k]) return all[k]; if (k === 'step') return 0.45; if (k === 'wide') return 0.7; if (k === 'fine') return t.kind === 'v' ? 0.03 : 0.12; if (k === 'thin') return speeds({ type: 'surface' }, { ...t, cuts: null }, {}, mat === '*' ? undefined : matById(mat)).auto.doc; return speeds({ type: 'pocket' }, { ...t, cuts: null }, {}, mat === '*' ? undefined : matById(mat)).auto[k]; };
    const s = (l, k, kind, p) => num(l, kind, () => own()[k], (v) => put(k, v), { ...p, done: save, auto: () => { const v = guess(k); return kind === 'len' ? fmt(v) : kind === 'speed' ? fmt(v, inch() ? 1 : 0) : kind === 'pct' ? Math.round(v * 100) : v; } });
    const memo = h('textarea', { rows: 2, maxLength: 500, value: t.note || '', placeholder: 'Shop, article number, what it is good for', 'aria-label': 'Notes', onchange: () => { t.note = memo.value.trim(); if (!t.note) delete t.note; saveSettings(); } });
    return h('div.form', null, h('div.phead', null, n, ibtn('Copy this bit', 'copy', () => { const c = JSON.parse(JSON.stringify(t)); c.id = uid(); if (!c.auto) c.name += ' copy'; settings.tools.push(c); cur = c; save(); }), settings.tools.length > 1 && ibtn('Delete this bit', 'trash', () => { settings.tools = settings.tools.filter((x) => x !== t); for (const p of S.doc.ops) { if (p.tool === t.id) p.tool = toolById('').id; if (p.clear === t.id) p.clear = ''; } cur = null; commit(); save(); })), see,
      h('div.g2', null, pick('Type', Object.entries(KIND_NAMES), t.kind, (v) => { t.kind = v; if (v === 'v') { t.angle = t.angle || 60; t.tip = t.tip || 0; } save(); }), pick('Collection', [['', 'None'], ...settings.sets.map((q) => [q, q]), [NEW, 'New collection…']], t.set || '', (v) => { if (v === NEW) { draw(); newSet((q) => { t.set = q; if (set) set = q; }); return; } if (v) t.set = v; else delete t.set; if (set) set = v; save(); }),
        f('Diameter', 'd', 'len', { min: 0.05, max: 80, digits: 3 }), f('Cutting length', 'flute', 'len', { min: 0.1, max: Math.min(150, t.len || 150) }), f('Full length', 'len', 'len', { min: t.flute || 0.1, max: 300, auto: () => 'Not set', title: 'From the tip to the end of the shank' }), t.kind === 'v' && f('Full angle', 'angle', 'deg', { min: 5, max: 170 }), t.kind === 'v' && f('Flat tip', 'tip', 'len', { min: 0, max: t.d }), f('Cutting edges', 'flutes', '', { min: 1, max: 8, digits: 0 })),
      h('h3', null, 'Speeds'), pick('Used for', [['*', 'Every material'], ...materialItems((m) => m.name + ((t.cuts || {})[m.id] ? ' (set)' : ''))], mat, (v) => { mat = v; draw(); }),
      h('div.g2', null, s('Cutting', 'feed', 'speed', { min: 1, max: 20000 }), s('Plunging', 'plunge', 'speed', { min: 1, max: 20000 }), s('Spindle', 'rpm', '', { min: 1, max: 60000, suffix: 'rpm' }), s('Depth per pass', 'doc', 'len', { min: 0.02, max: 100 }), t.kind !== 'drill' && s('Step between passes', 'step', 'pct', { min: 0.01, max: 0.9 }),
        own().thin && s('Flattening, per pass', 'thin', 'len', { min: 0.02, max: 100 }), own().wide && s('Flattening, step', 'wide', 'pct', { min: 0.01, max: 0.9 }), own().fine && s('Finishing, step', 'fine', 'pct', { min: 0.001, max: 0.9 })),
      note('What you change in a toolpath is saved here for its material. Leave a field empty to let Millfly choose.'), h('label.txt', null, h('span', null, 'Notes'), memo));
  }
  draw(); dialog('Your bits', box, [['Done', null, 'primary']], { class: 'xl', closed: () => { changed(); if (o.closed) o.closed(); } });
}
