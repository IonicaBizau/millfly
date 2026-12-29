// The clipart browser: hundreds of outlines and reliefs to put on the open project.
import { S, assets, loadClips } from '../state.js';
import { FLAT, SOLID, outline, solid, ratio, assetId } from '../art/index.js';
import { shade } from './picture.js';
import { path2D } from './editor2d.js';
import { polyContours } from '../core/shapes.js';
import { bounds } from '../core/geom.js';
import { h, num, seg, toggle, dialog, toast, fmt, unit } from './dom.js';

let kind = '2d', group = 'All', find = '';
/** o: { shape(contours, name, how), relief(map, w, h, height, name) } */
export function clipartDialog(o) {
  const st = S.doc.stock, v = { w: Math.round(Math.min(st.w, st.h) * 0.5), height: Math.min(5, st.t * 0.5), lines: true, how: 'add' }; let sel = null, see = null, line = Promise.resolve(), turn = 0;
  const box = h('div.cards.clips'), chips = h('div.chips', { role: 'group', 'aria-label': 'Kind of clipart' }), foot = h('div.clipfoot'), many = h('p.note', { role: 'status' });
  const paint = async (cv, c) => {
    if (kind === '3d') { shade(cv, await solid(c.id, 150)); return; }
    const p = outline(c.id), b = bounds(p), g = cv.getContext('2d'), s = Math.min((cv.width - 16) / b.w, (cv.height - 16) / b.h); g.setTransform(s, 0, 0, -s, cv.width / 2 - ((b.x0 + b.x1) / 2) * s, cv.height / 2 + ((b.y0 + b.y1) / 2) * s); g.fillStyle = getComputedStyle(cv).color; g.fill(path2D(polyContours(p)), 'evenodd');
  };
  const later = (cv, c) => { const t = turn; cv.paint = () => { line = line.then(() => (t === turn && cv.isConnected ? paint(cv, c) : null)).catch(() => {}).then(() => new Promise((r) => setTimeout(r, 0))); }; see.observe(cv); };
  const height = (c) => v.w / ratio(c.id);
  const put = async () => {
    if (!sel) return; if (document.activeElement) document.activeElement.blur(); const c = sel, k = kind; d.close();
    try {
      if (k === '3d') { await loadClips([c.id]); o.relief(assets.get(assetId(c.id)), v.w, height(c), v.height, c.name, assetId(c.id)); return; }
      const p = outline(c.id, v.lines ? 'lines' : v.how === 'cut' ? 'outline' : 'plain'), s = v.w / bounds(p).w; o.shape(polyContours(p.map((q) => q.map(([x, y]) => [x * s, y * s]))), c.name, v.how);
    } catch (e) { toast(e.message, 'bad'); }
  };
  const bar = () => {
    if (!sel) { foot.replaceChildren(h('p.note', null, 'Choose a picture. Double-click to add it straight away.')); return; }
    const size = h('p.note', null), say = () => { size.textContent = `${fmt(v.w, 1)} × ${fmt(height(sel), 1)} ${unit()}`; }; say();
    foot.replaceChildren(h('strong', null, sel.name), num('Width', 'len', () => v.w, (x) => { v.w = x; say(); }, { min: 2, max: 3000 }),
      ...(kind === '3d' ? [num('Height of the relief', 'len', () => v.height, (x) => { v.height = x; }, { min: 0.2, max: 200 })] : [seg([['add', 'Only add'], ['vcarve', 'V-carve'], ['cut', 'Cut out']], v.how, (x) => { v.how = x; if (x === 'cut') v.lines = false; else v.lines = true; bar(); }, { label: 'What to do with it' }), toggle('Lines between parts', v.lines, (x) => { v.lines = x; })]),
      size, h('span.sp'), h('button.btn.go', { type: 'button', onclick: put }, 'Add'));
  };
  const list = () => {
    turn++; if (see) see.disconnect(); see = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { see.unobserve(e.target); e.target.paint(); } }), { rootMargin: '200px' });
    const all = kind === '3d' ? SOLID : FLAT, groups = [...new Set(all.map((c) => c.group))]; if (!groups.includes(group)) group = 'All';
    const words = find.toLowerCase().split(/\s+/).filter(Boolean), l = all.filter((c) => (group === 'All' || c.group === group) && words.every((q) => c.id.toLowerCase().includes(q)));
    if (sel && !l.includes(sel)) sel = null;
    chips.replaceChildren(...['All', ...groups].map((g) => h('button', { type: 'button', class: g === group ? 'on' : '', 'aria-pressed': String(g === group), onclick: () => { group = g; list(); box.scrollTop = 0; } }, g)));
    box.classList.toggle('flat', kind === '2d');
    box.replaceChildren(...l.map((c) => { const cv = h('canvas', { width: 180, height: 150, 'aria-hidden': 'true' }), b = h('button.tpl', { type: 'button', class: c === sel ? 'on' : '', 'aria-pressed': String(c === sel), onclick: () => { sel = c; for (const q of box.children) { q.classList.toggle('on', q === b); q.setAttribute('aria-pressed', String(q === b)); } bar(); }, ondblclick: () => { sel = c; put(); } }, cv, h('small', null, c.name)); setTimeout(() => cv.isConnected && later(cv, c)); return b; }));
    many.textContent = l.length ? `${l.length} pictures` : 'Nothing found. Try another word.'; bar();
  };
  const d = dialog('Clipart', h('div.gal', null, h('div.cliphead', null, seg([['2d', `2D, ${FLAT.length} outlines`], ['3d', `3D, ${SOLID.length} reliefs`]], kind, (x) => { kind = x; group = 'All'; list(); }, { label: '2D or 3D' }), h('input.find', { type: 'search', placeholder: 'Search', 'aria-label': 'Search the clipart', value: find, oninput: (e) => { find = e.target.value; list(); } }), many), chips, box, foot), null, { class: 'xl' });
  list();
}
