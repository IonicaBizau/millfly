// Turns document objects into outlines.
import { mat, mapContour, corner, flatten, union, bounds, area } from './geom.js';
import opentype from '../lib/opentype.js';

export const FONTS = [['Poppins', 'Poppins'], ['BebasNeue', 'Bebas Neue'], ['RobotoSlab', 'Roboto Slab'], ['AlfaSlabOne', 'Alfa Slab One'], ['PlayfairDisplay', 'Playfair Display'],
  ['Cinzel', 'Cinzel'], ['Lobster', 'Lobster'], ['Pacifico', 'Pacifico'], ['GreatVibes', 'Great Vibes'], ['AllertaStencil', 'Allerta Stencil'], ['HankenGrotesk', 'Hanken Grotesk']];
const fonts = new Map(), loading = new Map();
export const addFont = (id, buffer) => fonts.set(id, opentype.parse(buffer));
export const hasFont = (id) => fonts.has(id);
export function loadFont(id) {
  if (fonts.has(id)) return Promise.resolve();
  if (!loading.has(id)) loading.set(id, fetch(new URL(`../../fonts/${id}.ttf`, import.meta.url)).then((r) => { if (!r.ok) throw new Error('Font ' + id + ' is missing'); return r.arrayBuffer(); })
    .then((b) => addFont(id, b)).catch((e) => { loading.delete(id); throw e; }));
  return loading.get(id);
}

const K = 0.5522847498;
const ellipse = (rx, ry) => ({ closed: true, n: [[rx, 0, rx, -K * ry, rx, K * ry], [0, ry, K * rx, ry, -K * rx, ry], [-rx, 0, -rx, K * ry, -rx, -K * ry], [0, -ry, -K * rx, -ry, K * rx, -ry]] });
function rect(w, h, r) {
  const x = w / 2, y = h / 2;
  r = Math.min(Math.max(0, r || 0), x, y);
  if (r < 1e-3) return { closed: true, n: [corner(-x, -y), corner(x, -y), corner(x, y), corner(-x, y)] };
  const k = r * (1 - K), n = [], c = (px, py, ix, iy, ox, oy) => n.push([px, py, ix, iy, ox, oy]);
  c(-x + r, -y, -x + k, -y, -x + r, -y); c(x - r, -y, x - r, -y, x - k, -y); c(x, -y + r, x, -y + k, x, -y + r); c(x, y - r, x, y - r, x, y - k);
  c(x - r, y, x - k, y, x - r, y); c(-x + r, y, -x + r, y, -x + k, y); c(-x, y - r, -x, y - k, -x, y - r); c(-x, -y + r, -x, -y + r, -x, -y + k);
  return { closed: true, n };
}
function radial(count, w, h, rad) { // unit points stretched to fill the box
  const p = Array.from({ length: count }, (_, i) => { const a = Math.PI / 2 + (i / count) * Math.PI * 2, r = rad(i); return [Math.cos(a) * r, Math.sin(a) * r]; });
  const b = bounds([p]);
  return { closed: true, n: p.map((q) => corner(((q[0] - b.x0) / b.w - 0.5) * w, ((q[1] - b.y0) / b.h - 0.5) * h)) };
}
/** Outline of a line of text at 1 mm per em, centred. */
const textCache = new Map();
export function textOutline(o) {
  const f = fonts.get(o.font);
  if (!f) return null;
  const key = [o.font, o.text, o.spacing, o.leading, o.align].join('\u0001');
  let r = textCache.get(key);
  if (r) return r;
  const S = 1000, cs = [], lines = String(o.text || ' ').split('\n'), wide = [];
  lines.forEach((line, li) => {
    const glyphs = f.stringToGlyphs(line), sc = S / f.unitsPerEm, mine = [];
    let x = 0;
    glyphs.forEach((g, i) => {
      const p = g.getPath(x, 0, S);
      let c = null;
      const push = (X, Y) => c.n.push(corner(X, Y));
      const curve = (x1, y1, x2, y2, X, Y) => { const l = c.n[c.n.length - 1]; l[4] = x1; l[5] = y1; c.n.push([X, Y, x2, y2, X, Y]); };
      const close = () => { if (c && c.n.length > 1) { const a = c.n[0], b = c.n[c.n.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01) { a[2] = b[2]; a[3] = b[3]; c.n.pop(); } if (c.n.length > 1) mine.push(c); } c = null; };
      for (const m of p.commands) {
        if (m.type === 'M') { close(); c = { closed: true, n: [] }; push(m.x, -m.y); }
        else if (m.type === 'L') push(m.x, -m.y);
        else if (m.type === 'C') curve(m.x1, -m.y1, m.x2, -m.y2, m.x, -m.y);
        else if (m.type === 'Q') { const l = c.n[c.n.length - 1], qx = m.x1, qy = -m.y1; curve(l[0] + (2 / 3) * (qx - l[0]), l[1] + (2 / 3) * (qy - l[1]), m.x + (2 / 3) * (qx - m.x), -m.y + (2 / 3) * (qy + m.y), m.x, -m.y); }
        else close();
      }
      close();
      x += (g.advanceWidth || 0) * sc + (o.spacing || 0) * S;
      if (glyphs[i + 1]) x += f.getKerningValue(g, glyphs[i + 1]) * sc;
    });
    wide.push(x);
    cs.push({ mine, y: -li * S * (o.leading || 1.2) });
  });
  const W = Math.max(...wide), al = o.align === 'left' ? 0 : o.align === 'right' ? 1 : 0.5;
  let all = cs.flatMap(({ mine, y }, i) => mine.map((c) => mapContour(c, [1, 0, 0, 1, (W - wide[i]) * al, y])));
  const b = bounds(all.map((c) => flatten(c, 2))) || { x0: 0, y0: 0, x1: 500, y1: 700, w: 500, h: 700 };
  all = all.map((c) => mapContour(c, [1 / S, 0, 0, 1 / S, -(b.x0 + b.x1) / 2 / S, -(b.y0 + b.y1) / 2 / S]));
  r = { c: all, w: b.w / S, h: b.h / S };
  if (textCache.size > 300) textCache.clear();
  textCache.set(key, r);
  return r;
}
/** Text keeps its proportions: size is the em height, the box follows. */
export function fitText(o) { const t = textOutline(o); if (t) { o.w = Math.max(0.1, t.w * o.size); o.h = Math.max(0.1, t.h * o.size); } return o; }

/** Outlines centred on the object's own origin, before rotation. */
function local(o) {
  const { w, h } = o;
  let cs;
  switch (o.type) {
    case 'rect': cs = [rect(w, h, o.r)]; break;
    case 'ellipse': cs = [ellipse(w / 2, h / 2)]; break;
    case 'polygon': cs = [radial(Math.max(3, Math.round(o.sides || 6)), w, h, () => 1)]; break;
    case 'star': { const n = Math.max(3, Math.round(o.points || 5)); cs = [radial(n * 2, w, h, (i) => (i % 2 ? Math.min(0.98, Math.max(0.05, o.inner || 0.45)) : 1))]; break; }
    case 'text': { const t = textOutline(o); cs = t ? t.c.map((c) => mapContour(c, [w / t.w, 0, 0, h / t.h, 0, 0])) : []; break; }
    case 'path': cs = o.c.map((c) => mapContour(c, [w / (o.nw || 1), 0, 0, h / (o.nh || 1), 0, 0])); break;
    case 'relief': cs = [rect(w, h, 0)]; break;
    default: cs = [];
  }
  return o.fx || o.fy ? cs.map((c) => mapContour(c, [o.fx ? -1 : 1, 0, 0, o.fy ? -1 : 1, 0, 0])) : cs;
}
const cache = new Map();
const SIG = ['type', 'w', 'h', 'r', 'sides', 'points', 'inner', 'fx', 'fy', 'text', 'font', 'spacing', 'leading', 'align'];
export function localContours(o) {
  let s = '';
  for (const k of SIG) s += o[k] + '|';
  if (o.type === 'text') s += fonts.has(o.font);
  const c = cache.get(o.id);
  if (c && c.s === s && c.c === o.c) return c.v;
  if (cache.size > 5000) cache.clear();
  const v = local(o);
  cache.set(o.id, { s, c: o.c, v });
  return v;
}
export const matrix = (o) => { const a = ((o.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, o.x, o.y]; };
export const worldContours = (o) => { const m = matrix(o); return localContours(o).map((c) => mapContour(c, m)); };
export function worldPolys(o, tol = 0.004) {
  const closed = [], open = [];
  for (const c of worldContours(o)) { const p = flatten(c, tol); if (c.closed && p.length > 2) closed.push(p); else if (p.length > 1) open.push(p); }
  return { closed: o.type === 'text' && closed.length ? union(closed, true) : closed, open };
}
/** Axis-aligned box of the rotated object (from its box corners, quick; exact for straight objects). */
export function boxOf(o) {
  if (o.rot % 90) { const b = bounds(worldContours(o).map((c) => flatten(c, 0.2))); if (b) return b; }
  const m = matrix(o), w = o.w / 2, h = o.h / 2;
  return bounds([[[-w, -h], [w, -h], [w, h], [-w, h]].map((p) => mat.apply(m, p[0], p[1]))]);
}
/** Path object from world contours. */
export function pathObject(contours, name) {
  const b = bounds(contours.map((c) => flatten(c, 0.01))) || { x0: 0, y0: 0, x1: 1, y1: 1, w: 1, h: 1 }, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  const w = Math.max(b.w, 1e-3), h = Math.max(b.h, 1e-3);
  return { type: 'path', name: name || 'Path', x: cx, y: cy, w, h, nw: w, nh: h, rot: 0, c: contours.map((c) => mapContour(c, [1, 0, 0, 1, -cx, -cy])) };
}
export const polyContours = (polys) => polys.map((p) => ({ closed: true, n: p.map((q) => corner(q[0], q[1])) }));
export { area };
