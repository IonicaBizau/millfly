// Small UI toolkit: element builder, icons, number fields, menus, dialogs, toasts.
import { settings } from '../state.js';

export function h(tag, props, ...kids) {
  const [t, ...cls] = tag.split('.'), el = document.createElement(t || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const k in props || {}) {
    const v = props[k];
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v; else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
const P = {
  new: 'M6 3h8l4 4v14H6zM14 3v4h4', open: 'M3 6h6l2 2h10v11H3zM3 11h18', save: 'M5 3h12l3 3v15H4V3zM8 3v6h8V3M8 21v-7h8v7', undo: 'M8 5L4 9l4 4M4 9h9a6 6 0 010 12h-3', redo: 'M16 5l4 4-4 4M20 9h-9a6 6 0 000 12h3',
  select: 'M5 3l14 8-6 2-2 6z', clipart: 'M12 21s-7-4.500-7-10a4 4 0 017-2.600A4 4 0 0119 11c0 5.500-7 10-7 10zM17 3h4v4M3 7V3h4', pen: 'M4 20l3-9L16 3l5 5-8 9zM4 20l6-6M12 12h.01', rect: 'M4 6h16v12H4z', ellipse: 'M12 4a8 8 0 100 16 8 8 0 000-16z', polygon: 'M12 3l8 5v8l-8 5-8-5V8z', star: 'M12 3l2.6 6 6.4.6-4.8 4.3 1.4 6.4L12 17l-5.600 3.300 1.400-6.400L3 9.600 9.400 9z',
  text: 'M5 6V4h14v2M12 4v16M9 20h6', import: 'M12 3v12M7 10l5 5 5-5M4 17v4h16v-4', fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', cube: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9', square: 'M4 4h16v16H4z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6', copy: 'M8 8h12v12H8zM4 16V4h12', flipx: 'M12 3v18M9 7L3 17h6zM15 7l6 10h-6z', flipy: 'M3 12h18M7 9L17 3v6zM7 15l10 6v-6z', rot: 'M20 11a8 8 0 10-2 6M20 5v6h-6', group: 'M4 4h10v10H4zM10 10h10v10H10z',
  union: 'M4 4h11v5h5v11H9v-5H4z', subtract: 'M4 4h11v5H9v6H4z', intersect: 'M9 9h6v6H9zM4 4h11v5M4 4v11h5M20 20V9h-5M20 20H9v-5', offset: 'M3 3h18v18H3zM8 8h8v8H8z', array: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', nodes: 'M5 19C5 9 9 5 19 5M3 17h4v4H3zM17 3h4v4h-4z',
  plus: 'M12 5v14M5 12h14', more: 'M5 12h.01M12 12h.01M19 12h.01', play: 'M7 4l13 8-13 8z', pause: 'M7 4h4v16H7zM14 4h4v16h-4z', stop: 'M5 5h14v14H5z', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6',
  usb: 'M12 21V4M9 7l3-4 3 4M12 17l-5-3v-3M12 14l5-3V8M5.500 9.500h3v2h-3M15.500 6.500h3v2h-3', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.500v5M8 14.500v5', download: 'M12 3v12M7 10l5 5 5-5M4 20h16', warn: 'M12 4l9 16H3zM12 10v4M12 17h.01', check: 'M5 12l5 5 9-10', close: 'M6 6l12 12M18 6L6 18',
  profile: 'M7 7h10v10H7zM3 5V3h2M9 3h3M16 3h5v5M21 12v3M21 19v2h-3M14 21h-4M6 21H3v-5M3 12V9', pocket: 'M3 6h4v9h10V6h4v13H3z', vcarve: 'M3 6h4l5 11 5-11h4', engrave: 'M3 19h18M15 3l4 4-9 9H6v-4z', drill: 'M9 3h6v7l-3 11-3-11zM9 7l6 2M9 11l5 1.500', rough3d: 'M3 20h18M4 20v-4h4v-5h4V7h4v6h4v7', finish3d: 'M3 20h18M3 17c4 0 5-11 9-11s5 11 9 11',
  target: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 100 8 4 4 0 000-8z', probe: 'M12 3v10M9 10l3 4 3-4M5 18h14v3H5z', frame: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4', lock: 'M6 11h12v10H6zM8 11V7a4 4 0 018 0v4', alignl: 'M4 3v18M8 7h12v4H8zM8 14h7v4H8z', alignc: 'M12 3v18M5 7h14v4H5zM8 14h8v4H8z', alignr: 'M20 3v18M4 7h12v4H4zM9 14h7v4H9z', alignt: 'M3 4h18M7 8h4v12H7zM14 8h4v7h-4z', alignm: 'M3 12h18M7 5h4v14H7zM14 8h4v8h-4z', alignb: 'M3 20h18M7 4h4v12H7zM14 9h4v7h-4z', center: 'M4 4h16v16H4zM12 8v8M8 12h8',
  plane: 'M3 20h18M3 15h8M11 15v5M14 4h5v8h-5zM12 12h9',
  bits: 'M8 3h8v5H8zM9 8v9l3 4 3-4V8M9 12l6-2M9 16l6-2', magnet: 'M5 4v8a7 7 0 0014 0V4h-4v8a3 3 0 01-6 0V4zM5 8h4M15 8h4',
};
P.heart = 'M12 20s-7.500-4.600-7.500-10A4.200 4.200 0 0112 7.500 4.200 4.200 0 0119.500 10c0 5.400-7.500 10-7.500 10z'; P.wand = 'M4 20L15 9M13 7l4 4M17 3v3M20.500 6.500h-3M19 11.500l1.500 1M11.500 3.500l1 1.500'; P.holes = 'M4 4h16v16H4zM8 9h.01M12 9h.01M16 9h.01M8 15h.01M12 15h.01M16 15h.01'; P.surface = P.plane; P.ul = 'M7 15V7h8M7 7l10 10'; P.ur = 'M9 7h8v8M17 7L7 17'; P.dl = 'M7 9v8h8M7 17L17 7'; P.dr = 'M17 9v8H9M17 17L7 7';
export function icon(name, size = 20) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'more' ? 3 : 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  p.setAttribute('d', P[name] || ''); s.append(p);
  return s;
}
export const btn = (label, ic, onclick, o = {}) => h('button.btn', { type: 'button', onclick, title: o.title, disabled: o.disabled, class: o.class }, ic && icon(ic, 18), label && h('span', null, label));
export const ibtn = (title, ic, onclick, o = {}) => h('button.ib', { type: 'button', title, 'aria-label': title, onclick, disabled: o.disabled, class: (o.on ? 'on ' : '') + (o.class || '') }, icon(ic, o.size || 18));

// ---------- numbers and units ----------
export const inch = () => settings.units === 'in';
export const fmt = (mm, d) => { const v = inch() ? mm / 25.4 : mm; return String(+v.toFixed(d === undefined ? (inch() ? 3 : 2) : d)); };
export const unit = () => (inch() ? 'in' : 'mm');
export const time = (s) => { s = Math.round(s); const H = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return H ? `${H} h ${m} min` : m ? `${m} min${m < 10 && s % 60 ? ` ${s % 60} s` : ''}` : `${s} s`; };
/** Reads "12", "1/4 in", "3 1/8in", "10+5", "2*8.5"; returns mm for lengths. */
export function parseNum(str, kind) {
  let s = String(str).trim().toLowerCase().replace(/,/g, '.').replace(/″|"/g, 'in');
  let k = kind === 'len' || kind === 'speed' ? (inch() ? 25.4 : 1) : 1;
  const u = /(mm|cm|in)(\/min)?$/.exec(s);
  if (u) { k = { mm: 1, cm: 10, in: 25.4 }[u[1]]; s = s.slice(0, u.index); }
  s = s.replace(/[%°]|rpm$/g, '').replace(/(\d)\s+(\d+\/\d+)/, '$1+$2').replace(/\s+/g, '');
  let i = 0;
  const atom = () => { if (s[i] === '-') { i++; return -atom(); } if (s[i] === '(') { i++; const v = sum(); if (s[i++] !== ')') return NaN; return v; } const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i)); if (!m) return NaN; i += m[0].length; return +m[0]; };
  const prod = () => { let v = atom(); while (s[i] === '*' || s[i] === '/') { const o = s[i++], w = atom(); v = o === '*' ? v * w : v / w; } return v; };
  const sum = () => { let v = prod(); while (s[i] === '+' || s[i] === '-') { const o = s[i++], w = prod(); v = o === '+' ? v + w : v - w; } return v; };
  const v = sum();
  return i === s.length && isFinite(v) ? v * k : null;
}
let ids = 0;
/**
 * Labelled number. kind: 'len' (mm/in), 'speed' (per minute), 'pct', 'deg', '' (plain).
 * get() returns the value, set(v) stores it, done() commits. Drag the label to scrub. auto: shown when the value is unset. typed(v): the value while it is being typed.
 */
export function num(label, kind, get, set, o = {}) {
  const id = 'f' + ++ids, show = () => { const v = get(); if (v === null || v === undefined || v !== v) return ''; return kind === 'len' ? fmt(v, o.digits) : kind === 'speed' ? fmt(v, inch() ? 1 : 0) : kind === 'pct' ? String(+(v * 100).toFixed(1)) : String(+(+v).toFixed(o.digits === undefined ? 2 : o.digits)); };
  const suffix = o.suffix !== undefined ? o.suffix : { len: unit(), speed: unit() + '/min', pct: '%', deg: '°' }[kind] || '';
  const lim = (v) => Math.min(o.max === undefined ? Infinity : o.max, Math.max(o.min === undefined ? -Infinity : o.min, v));
  const inp = h('input', { id, type: 'text', inputMode: 'decimal', autocomplete: 'off', spellcheck: false, value: show(), placeholder: o.auto ? String(o.auto()) : '' });
  const put = () => {
    if (inp.value === show()) return;
    if (o.auto && !inp.value.trim()) { set(null); if (o.done) o.done(); return; }
    let v = parseNum(inp.value, kind);
    if (v === null) { inp.value = show(); return; }
    if (kind === 'pct') v /= 100;
    set(lim(v)); inp.value = show(); if (o.done) o.done();
  };
  inp.addEventListener('focus', () => inp.select());
  inp.addEventListener('blur', put);
  if (o.typed) inp.addEventListener('input', () => { const v = parseNum(inp.value, kind); o.typed(v !== null ? lim(kind === 'pct' ? v / 100 : v) : o.auto && !inp.value.trim() ? null : get()); });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { put(); inp.select(); } else if (e.key === 'Escape') { inp.value = show(); if (o.typed) o.typed(get()); inp.blur(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault(); put();
      const st = (o.step || (kind === 'len' ? (inch() ? 0.5 * 25.4 / 8 : 1) : kind === 'pct' ? 0.01 : kind === 'speed' ? 50 : 1)) * (e.shiftKey ? 10 : 1);
      let v = get(); if (v === null || v === undefined) v = o.auto ? parseNum(String(o.auto()), kind) || 0 : 0;
      set(lim(v + (e.key === 'ArrowUp' ? st : -st))); inp.value = show(); if (o.done) o.done(label);
    }
    e.stopPropagation();
  });
  const lb = h('label', { htmlFor: id }, label);
  lb.addEventListener('pointerdown', (e) => { // scrub
    if (o.auto) return;
    const x0 = e.clientX, v0 = +get() || 0; let moved = false;
    const st = o.step || (kind === 'len' ? 0.5 : kind === 'pct' ? 0.005 : kind === 'speed' ? 20 : 1);
    const mv = (q) => { const d = q.clientX - x0; if (!moved && Math.abs(d) < 3) return; moved = true; document.body.classList.add('scrub'); set(lim(Math.round((v0 + d * st * 0.5) / (st / 5)) * (st / 5))); inp.value = show(); if (o.live) o.live(); };
    const upf = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', upf); document.body.classList.remove('scrub'); if (moved) { lb.addEventListener('click', (q) => q.preventDefault(), { once: true }); if (o.done) o.done(); } };
    addEventListener('pointermove', mv); addEventListener('pointerup', upf);
  });
  const el = h('div.num', { class: o.class, title: o.title }, lb, h('div.in', null, inp, suffix && h('i', null, suffix)));
  el.refresh = () => { if (document.activeElement !== inp) { inp.value = show(); if (o.auto) inp.placeholder = String(o.auto()); } };
  return el;
}
export function pick(label, options, value, set, o = {}) {
  const id = 'f' + ++ids, s = h('select', { id, onchange: () => set(s.value) }, options.map((q) => (q.group ? h('optgroup', { label: q.group }, q.items.map((r) => h('option', { value: r[0] }, r[1]))) : h('option', { value: q[0] }, q[1]))));
  s.value = value;
  return h('div.pick', { class: o.class, title: o.title }, label && h('label', { htmlFor: id }, label), h('div.dd', null, s, icon('down', 14)));
}
export function toggle(label, value, set, o = {}) { const i = h('input', { type: 'checkbox', checked: value, onchange: () => set(i.checked) }); return h('label.tog', { title: o.title }, h('span', null, label), i, h('b')); }
export const seg = (options, value, set, o = {}) => { const el = h('div.seg', { role: 'group', 'aria-label': o.label }, options.map(([v, l, ic]) => h('button', { type: 'button', class: v === value ? 'on' : '', title: ic ? l : undefined, 'aria-pressed': String(v === value), onclick: () => { [...el.children].forEach((c, i) => { c.classList.toggle('on', options[i][0] === v); c.setAttribute('aria-pressed', String(options[i][0] === v)); }); set(v); } }, ic ? icon(ic, 18) : l))); return el; };

// ---------- redrawing ----------
let pressed = null; const later = new Map();
const flushLater = () => { pressed = null; const l = [...later.values()]; later.clear(); l.forEach((f) => f()); };
if (typeof window !== 'undefined') {
  addEventListener('pointerdown', (e) => { pressed = e.target; }, true);
  addEventListener('click', () => { pressed = null; setTimeout(flushLater, 0); }, true); // the click itself may redraw
  for (const k of ['pointerup', 'pointercancel']) addEventListener(k, () => { const was = pressed; setTimeout(() => { if (pressed === was) flushLater(); }, 60); }, true);
  addEventListener('blur', flushLater);
}
/** True when `host` is being pressed: its redraw waits until the press is over, or the click would be lost. */
export const waits = (host, redraw) => { if (!pressed || !host.contains(pressed)) return false; later.set(host, redraw); return true; };

// ---------- overlays ----------
export function toast(msg, kind = '', ms = 0) {
  const host = document.getElementById('toasts');
  for (const t of [...host.children]) if (t.textContent === msg) t.remove();
  const el = h('div.toast', { class: kind, role: kind === 'bad' ? 'alert' : 'status' }, h('span', null, msg), h('button', { type: 'button', 'aria-label': 'Dismiss', onclick: () => el.remove() }, icon('close', 14)));
  host.append(el);
  while (host.children.length > 3) host.firstChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 200); }, ms || (kind === 'bad' ? 9000 : 3200));
}
export function menu(anchor, items) {
  closeMenu();
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, bottom: anchor.y, top: anchor.y };
  const el = h('div.menu', { role: 'menu', id: 'menu' }, items.filter(Boolean).map((it) => (it === '-' ? h('hr') : it.head ? h('div.mh', null, it.head) : h('button', { type: 'button', role: 'menuitem', disabled: it.disabled, onclick: () => { closeMenu(); it.do(); } }, it.icon !== undefined && (it.icon ? icon(it.icon, 18) : h('span.gap')), h('span', null, it.label, it.hint && h('small', null, it.hint)), it.key && h('kbd', null, it.key)))));
  document.body.append(el);
  const b = el.getBoundingClientRect();
  el.style.left = Math.max(8, Math.min(r.left, innerWidth - b.width - 8)) + 'px';
  el.style.top = (r.bottom + b.height + 8 > innerHeight && r.top - b.height > 8 ? r.top - b.height - 4 : Math.min(r.bottom + 4, innerHeight - b.height - 8)) + 'px';
  el.addEventListener('keydown', (e) => { const bs = [...el.querySelectorAll('button:not(:disabled)')], i = bs.indexOf(document.activeElement); if (e.key === 'ArrowDown') (bs[i + 1] || bs[0]).focus(); else if (e.key === 'ArrowUp') (bs[i - 1] || bs[bs.length - 1]).focus(); else if (e.key === 'Escape') { closeMenu(); if (anchor.focus) anchor.focus(); } else return; e.preventDefault(); e.stopPropagation(); });
  const f = el.querySelector('button:not(:disabled)'); if (f) f.focus({ preventScroll: true });
  setTimeout(() => addEventListener('pointerdown', outside, true), 0);
}
const outside = (e) => { const m = document.getElementById('menu'); if (!m || !m.contains(e.target)) closeMenu(); };
export function closeMenu() { const m = document.getElementById('menu'); if (m) m.remove(); removeEventListener('pointerdown', outside, true); }
/** Modal dialog. actions: [[label, fn, class]]; fn returning false keeps it open. */
export function dialog(title, body, actions, o = {}) {
  const prev = document.activeElement, done = () => { el.remove(); document.body.classList.toggle('modal', !!document.querySelector('.veil')); removeEventListener('keydown', key, true); if (o.closed) o.closed(); if (prev && prev.focus) prev.focus({ preventScroll: true }); };
  const run = async (f) => { try { if (!f || (await f()) !== false) done(); } catch (e) { toast(e.message, 'bad'); } };
  const el = h('div.veil', { onpointerdown: (e) => { if (e.target === el && !o.firm) done(); } }, h('div.dlg', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, class: o.class }, h('header', null, h('h2', null, title), !o.firm && ibtn('Close', 'close', done)), h('div.body', null, body), actions && h('footer', null, actions.map(([l, f, c]) => h('button.btn', { type: 'button', class: c, onclick: () => run(f) }, l)))));
  const key = (e) => {
    if (document.body.lastElementChild !== el) return;
    if (e.key === 'Escape' && !o.firm) { e.preventDefault(); e.stopPropagation(); done(); }
    else if (e.key === 'Tab') { const q = [...el.querySelectorAll('button,input,select,textarea,a[href]')].filter((x) => !x.disabled && x.offsetParent), a = q[0], z = q[q.length - 1]; if (e.shiftKey && document.activeElement === a) { z.focus(); e.preventDefault(); } else if (!e.shiftKey && document.activeElement === z) { a.focus(); e.preventDefault(); } }
    if (!e.metaKey && !e.ctrlKey) e.stopImmediatePropagation === undefined || (el.contains(e.target) || e.stopPropagation());
  };
  document.body.append(el); document.body.classList.add('modal'); addEventListener('keydown', key, true);
  const f = el.querySelector('footer .primary') || el.querySelector('.body input, .body button, footer button'); if (f) f.focus();
  return { close: done, el };
}
