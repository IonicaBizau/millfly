// The drawing canvas: pan, zoom, select, transform, snap, draw, edit nodes, show toolpaths.
import { S, on, emit, settings, selected, select, objById, commit, add, selBox, assets, opTargets, cutOf } from '../state.js';
import { localContours, matrix, boxOf, worldPolys, worldContours, pathObject, fitText } from '../core/shapes.js';
import { mat, clamp, corner, dist, nearest, pointInPoly, area, flatten } from '../core/geom.js';
import { fmt, inch, unit } from './dom.js';
import { depthShort } from './section.js';

export const COLORS = { surface: '#0b7285', profile: '#e8590c', pocket: '#1c7ed6', vcarve: '#ae3ec9', engrave: '#0c8599', drill: '#e03131', rough3d: '#5f3dc4', finish3d: '#2b8a3e', ext: '#e8590c' };
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const paths = new WeakMap(), thumbs = new Map();
export function path2D(cs) {
  let p = paths.get(cs);
  if (p) return p;
  p = new Path2D();
  for (const c of cs) {
    const n = c.n;
    if (!n.length) continue;
    p.moveTo(n[0][0], n[0][1]);
    for (let i = 1; i <= (c.closed ? n.length : n.length - 1); i++) {
      const a = n[i - 1], b = n[i % n.length];
      if (a[4] === a[0] && a[5] === a[1] && b[2] === b[0] && b[3] === b[1]) p.lineTo(b[0], b[1]); else p.bezierCurveTo(a[4], a[5], b[2], b[3], b[0], b[1]);
    }
    if (c.closed) p.closePath();
  }
  paths.set(cs, p);
  return p;
}
export function thumb(o) {
  const inv = o.body && o.body.invert, key = o.asset + (inv ? '-' : '+');
  let c = thumbs.get(key);
  const a = assets.get(o.asset);
  if (c || !a) return c;
  const s = Math.max(1, Math.ceil(Math.max(a.gw, a.gh) / 420)), w = Math.floor(a.gw / s), hh = Math.floor(a.gh / s);
  c = document.createElement('canvas'); c.width = w; c.height = hh;
  const g = c.getContext('2d'), im = g.createImageData(w, hh), at = (x, y) => { const v = a.data[clamp(y, 0, hh - 1) * s * a.gw + clamp(x, 0, w - 1) * s]; return inv ? 65535 - v : v; };
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { // lit from the top left
    const v = at(x, y), dx = (at(x + 1, y) - at(x - 1, y)) / 65535, dy = (at(x, y + 1) - at(x, y - 1)) / 65535, l = clamp(0.62 + (v / 65535 - 0.5) * 0.28 - (dx + dy) * 4, 0.12, 1), i = (y * w + x) * 4;
    im.data[i] = 225 * l; im.data[i + 1] = 196 * l; im.data[i + 2] = 160 * l; im.data[i + 3] = a.masked && !a.data[y * s * a.gw + x * s] ? 0 : 255;
  }
  g.putImageData(im, 0, 0); thumbs.set(key, c);
  return c;
}

export class Editor {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.v = { x: 150, y: 100, k: 2 }; this.tool = 'select';
    this.guides = []; this.drag = null; this.pen = null; this.node = null; this.hover = null; this.tp = null; this.visible = true; this.follow = true;
    this.ro = new ResizeObserver(() => { this.size(); if (this.follow) this.fit(); }); this.ro.observe(canvas);
    canvas.addEventListener('pointerdown', (e) => this.down(e)); canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e)); canvas.addEventListener('pointercancel', (e) => this.up(e));
    canvas.addEventListener('dblclick', (e) => this.dbl(e)); canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); if (this.onmenu) this.onmenu(e, this.hit(this.w(e))); });
    wheel(canvas, (dx, dy) => { this.follow = false; this.v.x += dx / this.v.k; this.v.y -= dy / this.v.k; this.draw(); }, (f, x, y) => this.zoom(f, x, y));
    on('change select settings', () => this.draw()); on('result', () => { this.tp = null; this.draw(); }); on('doc', () => { this.node = this.pen = null; this.fit(); });
    this.size();
  }
  size() { const r = this.c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); this.W = r.width; this.H = r.height; this.dpr = d; const w = Math.round(r.width * d), h = Math.round(r.height * d); if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; } this.draw(); }
  fit(box) {
    const s = S.doc.stock, b = box || { x0: 0, y0: 0, x1: s.w, y1: s.h }, w = b.x1 - b.x0, h = b.y1 - b.y0;
    if (!this.W) return;
    this.follow = !box; this.v.k = clamp(Math.min((this.W - 90) / w, (this.H - 90) / h), 0.05, 60); this.v.x = (b.x0 + b.x1) / 2; this.v.y = (b.y0 + b.y1) / 2; this.draw();
  }
  zoom(f, px, py) { const v = this.v, k = clamp(v.k * f, 0.05, 200); const wx = v.x + (px - this.W / 2) / v.k, wy = v.y - (py - this.H / 2) / v.k; v.k = k; v.x = wx - (px - this.W / 2) / k; v.y = wy + (py - this.H / 2) / k; this.follow = false; this.draw(); }
  xy(e) { const r = this.c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  w(e) { const [x, y] = this.xy(e); return [this.v.x + (x - this.W / 2) / this.v.k, this.v.y - (y - this.H / 2) / this.v.k]; }
  s(p) { return [this.W / 2 + (p[0] - this.v.x) * this.v.k, this.H / 2 - (p[1] - this.v.y) * this.v.k]; }
  draw() { if (!this.raf && this.visible) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); }); }
  setTool(t) { if (this.pen) this.penEnd(false); this.tool = t; this.node = null; this.c.style.cursor = t === 'select' ? '' : 'crosshair'; emit('tool', t); this.draw(); }

  // ---------- painting ----------
  paint() {
    const { g, v, W, H, dpr } = this, st = S.doc.stock;
    if (!W) return;
    const col = this.col || (this.col = Object.fromEntries(['canvas', 'sheet', 'grid', 'grid2', 'ink', 'soft', 'accent', 'line'].map((k) => [k, cssVar('--' + k)])));
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = col.canvas; g.fillRect(0, 0, W, H);
    const a = this.s([0, st.h]), b = this.s([st.w, 0]);
    g.save(); g.shadowColor = 'rgba(0,0,0,.16)'; g.shadowBlur = 18; g.shadowOffsetY = 4; g.fillStyle = col.sheet; g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); g.restore();
    this.grid(a, b, col);
    const wx = () => g.setTransform(dpr * v.k, 0, 0, -dpr * v.k, dpr * (W / 2 - v.x * v.k), dpr * (H / 2 + v.y * v.k)), px = 1 / v.k;
    const opOf = new Map();
    for (const op of S.doc.ops) if (op.on) for (const o of opTargets(op)) { if (!opOf.has(o.id)) opOf.set(o.id, []); opOf.get(o.id).push(op); }
    const active = S.op && S.tab === 'toolpaths' ? S.doc.ops.find((o) => o.id === S.op) : null, activeIds = active ? new Set(opTargets(active).map((o) => o.id)) : null;
    for (const o of S.doc.objects) {
      wx(); const m = matrix(o); g.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
      const cs = localContours(o), p = path2D(cs), ops = opOf.get(o.id) || [], sel = S.sel.has(o.id), hov = this.hover === o.id;
      g.globalAlpha = activeIds && !activeIds.has(o.id) ? 0.35 : 1;
      if (o.type === 'relief') { const t = thumb(o); if (t) { g.save(); g.scale(o.fx ? -1 : 1, o.fy ? 1 : -1); g.drawImage(t, -o.w / 2, -o.h / 2, o.w, o.h); g.restore(); } } else if (o.body) { g.fillStyle = 'rgba(200,150,90,.35)'; g.fill(p, 'evenodd'); }
      for (const op of ops) if (op.type === 'pocket' || op.type === 'vcarve') { g.fillStyle = COLORS[op.type] + '33'; g.fill(p, o.type === 'text' ? 'nonzero' : 'evenodd'); }
      g.lineWidth = px * (sel || hov ? 2 : 1.4); g.strokeStyle = sel || hov ? col.accent : ops[0] ? COLORS[ops[0].type] : o.type === 'relief' ? col.line : col.ink;
      g.stroke(p);
    }
    g.globalAlpha = 1;
    if (S.tab !== 'design' && S.result) this.toolpaths(wx, px);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.zeroMark(col);
    if (S.tab === 'toolpaths' && !S.external) this.depthTags(active);
    if (S.tab === 'design' || S.tab === 'toolpaths') { if (this.node) this.paintNodes(col); else if (this.tool === 'select' && S.sel.size && S.tab === 'design') this.handles(col); }
    if (this.pen) this.paintPen(col);
    g.strokeStyle = '#e64980'; g.lineWidth = 1;
    for (const q of this.guides) { g.beginPath(); if (q.x !== undefined) { const s = this.s([q.x, 0])[0]; g.moveTo(s, 0); g.lineTo(s, H); } else { const s = this.s([0, q.y])[1]; g.moveTo(0, s); g.lineTo(W, s); } g.stroke(); }
    if (this.drag && this.drag.mode === 'box') { const p = this.s(this.drag.a), q = this.s(this.drag.b); g.fillStyle = col.accent + '22'; g.strokeStyle = col.accent; g.fillRect(p[0], p[1], q[0] - p[0], q[1] - p[1]); g.strokeRect(p[0], p[1], q[0] - p[0], q[1] - p[1]); }
    if (this.tip) this.label(this.tip, col);
    if (this.machine) { const p = this.s(this.machine); g.strokeStyle = '#e03131'; g.lineWidth = 2; g.beginPath(); g.arc(p[0], p[1], 7, 0, 7); g.moveTo(p[0] - 12, p[1]); g.lineTo(p[0] + 12, p[1]); g.moveTo(p[0], p[1] - 12); g.lineTo(p[0], p[1] + 12); g.stroke(); }
  }
  grid(a, b, col) {
    const { g, v, W, H } = this, st = S.doc.stock, u = inch() ? 25.4 : 1, steps = inch() ? [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 12] : [1, 5, 10, 50, 100, 500], minor = (steps.find((s) => s * u * v.k >= 9) || steps[steps.length - 1]) * u, major = (steps.find((s) => s * u * v.k >= 44) || steps[steps.length - 1]) * u;
    g.save(); g.beginPath(); g.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]); g.clip();
    for (const [s, c] of [[minor, col.grid], [major, col.grid2]]) {
      g.strokeStyle = c; g.lineWidth = 1; g.beginPath();
      for (let x = Math.max(0, Math.floor((v.x - W / 2 / v.k) / s) * s); x <= Math.min(st.w, v.x + W / 2 / v.k); x += s) { const X = Math.round(this.s([x, 0])[0]) + 0.5; g.moveTo(X, Math.max(0, a[1])); g.lineTo(X, Math.min(H, b[1])); }
      for (let y = Math.max(0, Math.floor((v.y - H / 2 / v.k) / s) * s); y <= Math.min(st.h, v.y + H / 2 / v.k); y += s) { const Y = Math.round(this.s([0, y])[1]) + 0.5; g.moveTo(Math.max(0, a[0]), Y); g.lineTo(Math.min(W, b[0]), Y); }
      g.stroke();
    }
    g.restore();
    g.strokeStyle = col.line; g.strokeRect(Math.round(a[0]) + 0.5, Math.round(a[1]) + 0.5, Math.round(b[0] - a[0]), Math.round(b[1] - a[1]));
    g.fillStyle = col.soft; g.font = '12px "Hanken Grotesk", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'top';
    const by = clamp(b[1] + 6, 4, H - 18), lx = clamp(a[0] - 6, 30, W - 4);
    for (let x = 0; x <= st.w + 1e-6; x += major) { const X = this.s([x, 0])[0]; if (X > 10 && X < W - 10) g.fillText(+(x / u).toFixed(3), X, by); }
    g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let y = 0; y <= st.h + 1e-6; y += major) { const Y = this.s([0, y])[1]; if (Y > 8 && Y < H - 20) g.fillText(+(y / u).toFixed(3), lx, Y); }
  }
  zeroMark() {
    const { g } = this, z = S.doc.zero.xy === 'c' ? [S.doc.stock.w / 2, S.doc.stock.h / 2] : [0, 0], p = this.s(z);
    g.lineWidth = 2; g.lineCap = 'round';
    g.strokeStyle = '#e03131'; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] + 22, p[1]); g.stroke();
    g.strokeStyle = '#2f9e44'; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0], p[1] - 22); g.stroke();
    g.fillStyle = '#fff'; g.strokeStyle = '#1971c2'; g.beginPath(); g.arc(p[0], p[1], 4, 0, 7); g.fill(); g.stroke(); g.lineCap = 'butt';
  }
  toolpaths(wx, px) {
    if (!this.tp) { // batch everything into a few paths once per result
      this.tp = { cut: {}, rapid: new Path2D() };
      const [ox, oy] = S.doc.zero.xy === 'c' && !S.external ? [S.doc.stock.w / 2, S.doc.stock.h / 2] : [0, 0];
      for (const pr of S.result.programs) {
        const m = pr.moves; let mi = 0, op = pr.marks[0] ? pr.marks[0].op : 'ext', prev = -1, path = null;
        for (let i = 0; i < m.n; i++) {
          while (mi < pr.marks.length && pr.marks[mi].line <= m.N[i]) op = pr.marks[mi++].op;
          const j = i * 3, x0 = m.P[j] + ox, y0 = m.P[j + 1] + oy, x1 = m.P[j + 3] + ox, y1 = m.P[j + 4] + oy;
          if (x0 === x1 && y0 === y1) continue;
          const k = m.K[i] ? op : 'r';
          if (k !== prev || !path) { path = m.K[i] ? this.tp.cut[op] || (this.tp.cut[op] = new Path2D()) : this.tp.rapid; path.moveTo(x0, y0); prev = k; }
          path.lineTo(x1, y1);
        }
      }
    }
    const g = this.g;
    wx(); g.lineWidth = px;
    for (const id in this.tp.cut) { const op = S.doc.ops.find((o) => o.id === id), on1 = !S.op || S.op === id || S.tab !== 'toolpaths'; g.globalAlpha = on1 ? 0.95 : 0.2; g.strokeStyle = COLORS[op ? op.type : 'ext']; g.stroke(this.tp.cut[id]); }
    g.globalAlpha = 0.45; g.strokeStyle = '#868e96'; g.setLineDash([px * 4, px * 4]); g.stroke(this.tp.rapid); g.setLineDash([]); g.globalAlpha = 1;
  }
  /** How deep each cut goes, written on the shapes: one tag per toolpath, or one per shape for the chosen toolpath. */
  depthTags(active) {
    const g = this.g, used = []; g.font = '600 12px "Hanken Grotesk", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const op of active ? [active] : S.doc.ops.filter((o) => o.on)) {
      const c = cutOf(op), t = depthShort(c), w = g.measureText(t).width + 14, l = opTargets(op).slice().sort((a, b) => b.w * b.h - a.w * a.h).slice(0, active ? 12 : 1); if (c.depth === null) continue;
      for (const o of l) {
        const b = boxOf(o), x = (b.x0 + b.x1) / 2, spot = [[x, b.y1], [x, b.y0], [b.x0, (b.y0 + b.y1) / 2], [b.x1, (b.y0 + b.y1) / 2]].map((q) => this.s(q)).map((q) => ({ p: q, r: [q[0] - w / 2, q[1] - 10, q[0] + w / 2, q[1] + 10] })).find(({ r }) => !used.some((q) => q[0] < r[2] && q[2] > r[0] && q[1] < r[3] && q[3] > r[1]));
        if (!spot) continue; const { p, r } = spot;
        used.push(r); g.fillStyle = COLORS[op.type]; g.beginPath(); if (g.roundRect) g.roundRect(r[0], r[1], w, 20, 10); else g.rect(r[0], r[1], w, 20); g.fill(); g.fillStyle = '#fff'; g.fillText(t, p[0], p[1] + 0.5);
      }
    }
  }
  frame() { // selection frame: corners in world space
    const l = selected();
    if (!l.length) return null;
    if (l.length === 1) { const o = l[0], m = matrix(o); return { one: o, m, w: o.w, h: o.h, at: (u, v) => mat.apply(m, (u * o.w) / 2, (v * o.h) / 2) }; }
    const b = selBox(l), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; return { m: [1, 0, 0, 1, cx, cy], w: b.w, h: b.h, at: (u, v) => [cx + (u * b.w) / 2, cy + (v * b.h) / 2] };
  }
  handleList(f) {
    const uni = !f.one || f.one.type === 'text', L = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => ({ u, v }));
    const s0 = this.s(f.at(-1, 0)), s1 = this.s(f.at(1, 0)), t0 = this.s(f.at(0, -1)), t1 = this.s(f.at(0, 1));
    if (!uni) { if (dist(t0, t1) > 34) L.push({ u: -1, v: 0 }, { u: 1, v: 0 }); if (dist(s0, s1) > 34) L.push({ u: 0, v: -1 }, { u: 0, v: 1 }); }
    for (const q of L) q.p = this.s(f.at(q.u, q.v));
    const up = t1, d = dist(t1, t0), n = d > 1 ? [(t1[0] - t0[0]) / d, (t1[1] - t0[1]) / d] : [0, -1];
    L.push({ rot: true, p: [up[0] + n[0] * 26, up[1] + n[1] * 26], from: up });
    return L;
  }
  handles(col) {
    const f = this.frame(), g = this.g;
    if (!f) return;
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => this.s(f.at(u, v)));
    g.strokeStyle = col.accent; g.lineWidth = 1; g.beginPath(); q.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.stroke();
    if (this.drag && this.drag.mode === 'move') return;
    for (const k of this.handleList(f)) {
      g.fillStyle = col.sheet; g.lineWidth = 1.6;
      if (k.rot) { g.beginPath(); g.moveTo(k.from[0], k.from[1]); g.lineTo(k.p[0], k.p[1]); g.stroke(); }
      g.beginPath(); if (k.rot) g.arc(k.p[0], k.p[1], 6, 0, 7); else g.rect(k.p[0] - 4.5, k.p[1] - 4.5, 9, 9); g.fill(); g.stroke();
    }
  }
  label(t, col) { const { g } = this; g.font = '600 12px "Hanken Grotesk", system-ui, sans-serif'; const w = g.measureText(t.text).width + 14, x = clamp(t.p[0] + 14, 4, this.W - w - 4), y = clamp(t.p[1] + 16, 4, this.H - 28); g.fillStyle = col.ink; g.beginPath(); g.rect(x, y, w, 22); g.fill(); g.fillStyle = col.sheet; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(t.text, x + 7, y + 11.5); }

  // ---------- hit testing ----------
  hit(p) {
    const tol = 6 / this.v.k, hits = [];
    for (const o of S.doc.objects) {
      const b = boxOf(o);
      if (p[0] < b.x0 - tol || p[0] > b.x1 + tol || p[1] < b.y0 - tol || p[1] > b.y1 + tol) continue;
      const q = worldPolys(o, 0.1 / Math.min(4, this.v.k)), near = q.closed.some((c) => nearest(c, p[0], p[1]).d < tol) || q.open.some((c) => nearest(c, p[0], p[1], false).d < tol);
      if (near || q.closed.some((c) => pointInPoly(p[0], p[1], c))) hits.push({ o, s: b.w * b.h * (near ? 0.2 : 1) });
    }
    hits.sort((a, b) => a.s - b.s); // the smallest shape under the pointer wins, so inner shapes stay reachable
    return hits.length ? hits[0].o : null;
  }
  snapPoint(p) { // for drawing
    if (!settings.snap) return p;
    const t = 7 / this.v.k, st = S.doc.stock, xs = [0, st.w / 2, st.w], ys = [0, st.h / 2, st.h], g = inch() ? 25.4 / 16 : 1;
    for (const o of S.doc.objects) if (!this.drag || !this.drag.skip || !this.drag.skip.has(o.id)) { const b = boxOf(o); xs.push(b.x0, (b.x0 + b.x1) / 2, b.x1); ys.push(b.y0, (b.y0 + b.y1) / 2, b.y1); }
    const f = (v, L, k) => { let r = null, d = t; for (const q of L) if (Math.abs(q - v) < d) { d = Math.abs(q - v); r = q; } if (r !== null) { this.guides.push({ [k]: r }); return r; } return g * this.v.k > 2 ? Math.round(v / g) * g : v; };
    this.guides = [];
    return [f(p[0], xs, 'x'), f(p[1], ys, 'y')];
  }

  // ---------- pointer ----------
  down(e) {
    this.c.setPointerCapture(e.pointerId); if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    const p = this.w(e), sp = this.xy(e);
    if (e.button === 1 || this.space || (e.button === 0 && S.tab !== 'design' && S.tab !== 'toolpaths')) { this.drag = { mode: 'pan', sp, v: { ...this.v } }; this.c.style.cursor = 'grabbing'; return; }
    if (e.button !== 0) return;
    if (this.node && this.nodeDown(p, sp, e)) return;
    if (this.tool === 'pen') { this.penDown(p); return; }
    if (this.tool !== 'select') { const a = this.snapPoint(p); this.drag = { mode: 'draw', a, type: this.tool }; return; }
    if (S.sel.size && S.tab === 'design') {
      const f = this.frame();
      for (const k of this.handleList(f).reverse()) if (Math.hypot(k.p[0] - sp[0], k.p[1] - sp[1]) < 10) {
        const st = selected().map((o) => ({ o, s: JSON.parse(JSON.stringify({ x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot, size: o.size, r: o.r })) }));
        this.drag = k.rot ? { mode: 'rot', c: f.at(0, 0), a0: Math.atan2(p[1] - f.at(0, 0)[1], p[0] - f.at(0, 0)[0]), st } : { mode: 'size', f: { ...f, m: f.m.slice(), w: f.w, h: f.h, fix: f.at(-k.u, -k.v) }, k, st, skip: S.sel };
        return;
      }
    }
    const o = this.hit(p);
    if (S.tab === 'toolpaths') { if (this.onpick && o) this.onpick(o); else this.drag = { mode: 'pan', sp, v: { ...this.v } }; return; }
    if (o) {
      if (e.shiftKey && S.sel.has(o.id)) { S.sel.delete(o.id); emit('select'); return; }
      if (!S.sel.has(o.id)) select([o.id], e.shiftKey);
      this.drag = { mode: 'move', a: p, sp, st: selected().map((q) => ({ o: q, x: q.x, y: q.y })), box: selBox(), skip: S.sel, alt: e.altKey };
    } else { this.drag = { mode: 'box', a: p, b: p, add: e.shiftKey, was: [...S.sel] }; if (!e.shiftKey && S.sel.size) select([]); }
    this.draw();
  }
  move(e) {
    const p = this.w(e), sp = this.xy(e), d = this.drag;
    if (this.pen && !d) { this.pen.at = this.snapPoint(p); this.draw(); }
    if (!d) {
      if (this.tool === 'select' && !this.node) { const f = S.sel.size && S.tab === 'design' ? this.handleList(this.frame()).find((k) => Math.hypot(k.p[0] - sp[0], k.p[1] - sp[1]) < 10) : null, h = f || S.tab === 'preview' || S.tab === 'machine' ? null : this.hit(p), id = h && h.id; if (id !== this.hover) { this.hover = id; this.draw(); } this.c.style.cursor = f ? (f.rot ? 'grab' : f.u && f.v ? (f.u * f.v > 0 ? 'nesw-resize' : 'nwse-resize') : f.u ? 'ew-resize' : 'ns-resize') : h ? 'move' : ''; }
      return;
    }
    this.guides = [];
    if (d.mode === 'pan') { this.follow = false; this.v.x = d.v.x - (sp[0] - d.sp[0]) / this.v.k; this.v.y = d.v.y + (sp[1] - d.sp[1]) / this.v.k; }
    else if (d.mode === 'move') {
      if (!d.on && Math.hypot(sp[0] - d.sp[0], sp[1] - d.sp[1]) < 3) return;
      if (!d.on && d.alt) { const c = d.st.map(({ o }) => add({ ...JSON.parse(JSON.stringify(o)), id: undefined, group: o.group && 'g' + o.group })); select(c.map((o) => o.id)); d.st = c.map((o) => ({ o, x: o.x, y: o.y })); d.skip = S.sel; }
      d.on = true;
      let dx = p[0] - d.a[0], dy = p[1] - d.a[1];
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      if (settings.snap && !e.metaKey) [dx, dy] = this.snapMove(d, dx, dy);
      for (const q of d.st) { q.o.x = q.x + dx; q.o.y = q.y + dy; }
      const b = selBox(); this.tip = { p: sp, text: `${fmt(b.x0)}, ${fmt(b.y0)} ${unit()}` }; emit('live');
    } else if (d.mode === 'rot') {
      let a = ((Math.atan2(p[1] - d.c[1], p[0] - d.c[0]) - d.a0) * 180) / Math.PI;
      if (d.st.length === 1) { let t = d.st[0].s.rot + a; t = e.shiftKey ? Math.round(t / 15) * 15 : Math.abs(t - Math.round(t / 45) * 45) < 2 ? Math.round(t / 45) * 45 : Math.round(t * 10) / 10; a = t - d.st[0].s.rot; } else a = Math.round(a / (e.shiftKey ? 15 : 1)) * (e.shiftKey ? 15 : 1);
      const r = mat.rot((a * Math.PI) / 180);
      for (const { o, s } of d.st) { const q = mat.apply(r, s.x - d.c[0], s.y - d.c[1]); o.x = d.c[0] + q[0]; o.y = d.c[1] + q[1]; o.rot = norm(s.rot + a); }
      this.tip = { p: sp, text: `${+norm(d.st.length === 1 ? d.st[0].o.rot : a).toFixed(1)}°` }; emit('live');
    } else if (d.mode === 'size') this.resize(d, p, e, sp);
    else if (d.mode === 'draw') { let q = this.snapPoint(p); const w = q[0] - d.a[0], h = q[1] - d.a[1]; if (e.shiftKey || (d.type !== 'rect' && !e.altKey && d.type !== 'ellipse')) { const m = Math.max(Math.abs(w), Math.abs(h)); q = [d.a[0] + Math.sign(w || 1) * m, d.a[1] + Math.sign(h || 1) * m]; } d.b = q; this.drawing(d, sp); }
    else if (d.mode === 'box') d.b = p;
    else if (d.mode === 'node') this.nodeMove(this.snapPoint(p), e);
    else if (d.mode === 'pen') { const n = this.pen.n[this.pen.n.length - 1]; n[4] = p[0]; n[5] = p[1]; n[2] = 2 * n[0] - p[0]; n[3] = 2 * n[1] - p[1]; }
    this.draw();
  }
  snapMove(d, dx, dy) {
    const t = 6 / this.v.k, st = S.doc.stock, X = [0, st.w / 2, st.w], Y = [0, st.h / 2, st.h], b = d.box, g = inch() ? 25.4 / 16 : 1;
    if (!d.lines) { d.lines = [X, Y]; for (const o of S.doc.objects) if (!d.skip.has(o.id)) { const q = boxOf(o); X.push(q.x0, (q.x0 + q.x1) / 2, q.x1); Y.push(q.y0, (q.y0 + q.y1) / 2, q.y1); } }
    const f = (lo, hi, dv, L, k) => { let best = t, r = null, line = 0; for (const e of [lo, (lo + hi) / 2, hi]) for (const q of L) { const m = q - (e + dv); if (Math.abs(m) < best) { best = Math.abs(m); r = dv + m; line = q; } } if (r !== null) { this.guides.push({ [k]: line }); return r; } return g * this.v.k > 2 ? Math.round((lo + dv) / g) * g - lo : dv; };
    return [f(b.x0, b.x1, dx, d.lines[0], 'x'), f(b.y0, b.y1, dy, d.lines[1], 'y')];
  }
  resize(d, p, e, sp) {
    const { f, k } = d, q0 = this.snapPoint(p), inv = mat.inv(f.m), L = mat.apply(inv, q0[0], q0[1]), F = mat.apply(inv, f.fix[0], f.fix[1]);
    let sx = k.u ? ((L[0] - F[0]) * k.u) / f.w : 1, sy = k.v ? ((L[1] - F[1]) * k.v) / f.h : 1;
    const o1 = f.one, keep = !o1 || o1.type === 'text' || (['path', 'relief', 'star', 'polygon'].includes(o1.type) !== e.shiftKey);
    sx = Math.max(sx, 0.5 / f.w); sy = Math.max(sy, 0.5 / f.h);
    if (k.u && k.v && keep) sx = sy = Math.max(sx, sy);
    for (const { o, s } of d.st) {
      if (o1) { o.w = s.w * sx; o.h = s.h * sy; if (o.type === 'text') { o.size = s.size * sx; fitText(o); } const c = mat.apply(f.m, F[0] + (k.u * s.w * sx) / 2 * 1, F[1] + (k.v * s.h * sy) / 2); o.x = k.u ? c[0] : c[0]; o.y = c[1]; if (!k.u || !k.v) { const cc = mat.apply(f.m, k.u ? F[0] + (k.u * s.w * sx) / 2 : 0, k.v ? F[1] + (k.v * s.h * sy) / 2 : 0); o.x = cc[0]; o.y = cc[1]; } }
      else { o.w = s.w * sx; o.h = s.h * sx; if (s.r) o.r = s.r * sx; if (o.type === 'text') { o.size = s.size * sx; fitText(o); } o.x = f.fix[0] + (s.x - f.fix[0]) * sx; o.y = f.fix[1] + (s.y - f.fix[1]) * sx; }
    }
    const b = o1 ? o1 : selBox(); this.tip = { p: sp, text: `${fmt(b.w)} × ${fmt(b.h)} ${unit()}` }; emit('live');
  }
  drawing(d, sp) {
    const w = Math.abs(d.b[0] - d.a[0]), h = Math.abs(d.b[1] - d.a[1]);
    if (!d.o) { if (w < 0.5 && h < 0.5) return; d.o = add({ ...shapeDefaults(d.type), x: d.a[0], y: d.a[1] }); select([d.o.id]); }
    d.o.w = Math.max(0.5, w); d.o.h = Math.max(0.5, h); d.o.x = (d.a[0] + d.b[0]) / 2; d.o.y = (d.a[1] + d.b[1]) / 2;
    this.tip = { p: sp, text: `${fmt(w)} × ${fmt(h)} ${unit()}` };
  }
  up(e) {
    const d = this.drag; this.drag = null; this.guides = []; this.tip = null;
    if (!d) return;
    if (d.mode === 'pan') this.c.style.cursor = this.space ? 'grab' : '';
    if (d.mode === 'move' && d.on) commit();
    if (d.mode === 'rot' || d.mode === 'size' || d.mode === 'node') commit();
    if (d.mode === 'draw') { if (!d.o) { d.o = add({ ...shapeDefaults(d.type), w: 40, h: 40, x: d.a[0], y: d.a[1] }); select([d.o.id]); } this.setTool('select'); commit(); emit('select'); }
    if (d.mode === 'box') { const x0 = Math.min(d.a[0], d.b[0]), x1 = Math.max(d.a[0], d.b[0]), y0 = Math.min(d.a[1], d.b[1]), y1 = Math.max(d.a[1], d.b[1]); if ((x1 - x0) * this.v.k > 3 || (y1 - y0) * this.v.k > 3) { const all = d.b[0] < d.a[0]; const ids = S.doc.objects.filter((o) => { const b = boxOf(o); return all ? b.x0 <= x1 && b.x1 >= x0 && b.y0 <= y1 && b.y1 >= y0 : b.x0 >= x0 && b.x1 <= x1 && b.y0 >= y0 && b.y1 <= y1; }).map((o) => o.id); select(d.add ? d.was.concat(ids) : ids); } }
    this.draw();
  }
  dbl(e) {
    if (this.pen) { this.penEnd(false); return; }
    const p = this.w(e);
    if (this.node) { this.nodeDbl(p); return; }
    if (S.tab !== 'design') return;
    const o = this.hit(p);
    if (o && o.type === 'path') { select([o.id]); this.editNodes(o); } else if (o) emit('edit', o);
  }

  // ---------- pen ----------
  penDown(p) {
    p = this.snapPoint(p);
    if (!this.pen) this.pen = { n: [], at: p };
    const n = this.pen.n, sp = this.s(p);
    if (n.length > 1 && dist(this.s(n[0]), sp) < 10) { this.penEnd(true); return; }
    n.push(corner(p[0], p[1])); this.drag = { mode: 'pen' }; this.draw();
  }
  penEnd(closed) {
    const n = this.pen ? this.pen.n : []; this.pen = null;
    if (n.length > 1 && dist(n[n.length - 1], n[n.length - 2]) < 1e-6) n.pop();
    if (n.length > 1) { const o = add(pathObject([{ closed: closed && n.length > 1, n }], closed ? 'Shape' : 'Line')); select([o.id]); commit(); }
    this.drag = null; this.guides = []; this.tool = 'select'; this.c.style.cursor = ''; emit('tool', 'select'); emit('select'); this.draw();
  }
  curve(list, closed) { const g = this.g; g.beginPath(); list.forEach((q, i) => { const p = this.s(q); if (!i) g.moveTo(p[0], p[1]); else { const a = list[i - 1], c1 = this.s([a[4], a[5]]), c2 = this.s([q[2], q[3]]); g.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], p[0], p[1]); } }); if (closed) g.closePath(); g.stroke(); }
  paintPen(col) {
    const { g, pen } = this; g.strokeStyle = col.accent; g.lineWidth = 2; this.curve(pen.n.concat(this.drag ? [] : [corner(pen.at[0], pen.at[1])]));
    this.dots(pen.n, col, pen.n.length - 1);
  }
  dots(n, col, sel) {
    const g = this.g; g.lineWidth = 1.4; g.strokeStyle = col.accent;
    n.forEach((q, i) => {
      const p = this.s(q);
      if (i === sel) for (const [x, y] of [[q[2], q[3]], [q[4], q[5]]]) if (x !== q[0] || y !== q[1]) { const s = this.s([x, y]); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(s[0], s[1]); g.stroke(); g.fillStyle = col.accent; g.beginPath(); g.arc(s[0], s[1], 4, 0, 7); g.fill(); }
      g.fillStyle = i === sel ? col.accent : col.sheet; g.beginPath(); if (q[4] === q[0] && q[5] === q[1]) g.rect(p[0] - 4, p[1] - 4, 8, 8); else g.arc(p[0], p[1], 4.5, 0, 7); g.fill(); g.stroke();
    });
  }

  // ---------- nodes ----------
  editNodes(o) {
    if (o.type !== 'path') { const p = pathObject(worldContours(o), o.name); for (const k of ['type', 'x', 'y', 'w', 'h', 'nw', 'nh', 'rot', 'c']) o[k] = p[k]; o.fx = o.fy = false; commit(); emit('select'); }
    this.node = { id: o.id, c: worldContours(o), ci: 0, ni: -1 }; emit('nodes'); this.draw();
  }
  endNodes() { this.node = null; emit('nodes'); this.draw(); }
  paintNodes(col) { if (!objById(this.node.id)) { this.node = null; return; } if (!this.drag) this.node.c = worldContours(objById(this.node.id)); this.node.c.forEach((c, i) => this.dots(c.n, col, i === this.node.ci ? this.node.ni : -1)); }
  nodeDown(p, sp) {
    const N = this.node, sel = N.c[N.ci] && N.c[N.ci].n[N.ni];
    if (sel) for (const k of [4, 2]) if ((sel[k] !== sel[0] || sel[k + 1] !== sel[1]) && dist(this.s([sel[k], sel[k + 1]]), sp) < 9) { this.drag = { mode: 'node', k }; return true; }
    for (let i = 0; i < N.c.length; i++) for (let j = 0; j < N.c[i].n.length; j++) if (dist(this.s(N.c[i].n[j]), sp) < 9) { N.ci = i; N.ni = j; this.drag = { mode: 'node', k: 0, skip: new Set([N.id]) }; this.draw(); return true; }
    if (this.hit(p) === objById(N.id)) return true;
    this.endNodes(); return false;
  }
  nodeMove(p, e) {
    const N = this.node, n = N.c[N.ci].n[N.ni], k = this.drag.k;
    if (!k) { const dx = p[0] - n[0], dy = p[1] - n[1]; for (let i = 0; i < 6; i += 2) { n[i] += dx; n[i + 1] += dy; } } else { n[k] = p[0]; n[k + 1] = p[1]; if (!e.altKey) { const o = 6 - k, d = Math.hypot(n[o] - n[0], n[o + 1] - n[1]), L = dist(p, n) || 1; n[o] = n[0] - ((p[0] - n[0]) / L) * d; n[o + 1] = n[1] - ((p[1] - n[1]) / L) * d; } }
    this.nodeSave();
  }
  nodeSave() { const o = objById(this.node.id), p = pathObject(this.node.c, o.name); for (const k of ['x', 'y', 'w', 'h', 'nw', 'nh', 'rot', 'c']) o[k] = p[k]; o.fx = o.fy = false; emit('live'); }
  nodeDbl(p) {
    const N = this.node, sp = this.s(p);
    for (const c of N.c) for (let j = 0; j < c.n.length; j++) if (dist(this.s(c.n[j]), sp) < 9) { // corner <-> smooth
      const n = c.n[j], a = c.n[(j + c.n.length - 1) % c.n.length], b = c.n[(j + 1) % c.n.length];
      if (n[4] === n[0] && n[5] === n[1] && n[2] === n[0] && n[3] === n[1]) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = (b[0] - a[0]) / L, y = (b[1] - a[1]) / L, la = dist(a, n) / 3, lb = dist(b, n) / 3; n[2] = n[0] - x * la; n[3] = n[1] - y * la; n[4] = n[0] + x * lb; n[5] = n[1] + y * lb; } else { n[2] = n[4] = n[0]; n[3] = n[5] = n[1]; }
      this.nodeSave(); commit(); return;
    }
    let best = { d: 12 / this.v.k };
    for (const c of N.c) for (let j = 0; j < (c.closed ? c.n.length : c.n.length - 1); j++) { const a = c.n[j], b = c.n[(j + 1) % c.n.length], f = flatten({ closed: false, n: [a, b] }, 0.05), q = nearest(f, p[0], p[1], false); if (q.d < best.d) best = { d: q.d, c, j, a, b, t: clamp((q.i + q.t) / (f.length - 1), 0.02, 0.98) }; }
    if (best.c) { const { a, b, t } = best, m = (u, v) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t], P0 = a, P1 = [a[4], a[5]], P2 = [b[2], b[3]], P3 = b, q0 = m(P0, P1), q1 = m(P1, P2), q2 = m(P2, P3), r0 = m(q0, q1), r1 = m(q1, q2), s = m(r0, r1), line = a[4] === a[0] && a[5] === a[1] && b[2] === b[0] && b[3] === b[1]; if (line) best.c.n.splice(best.j + 1, 0, corner(s[0], s[1])); else { a[4] = q0[0]; a[5] = q0[1]; b[2] = q2[0]; b[3] = q2[1]; best.c.n.splice(best.j + 1, 0, [s[0], s[1], r0[0], r0[1], r1[0], r1[1]]); } N.ci = N.c.indexOf(best.c); N.ni = best.j + 1; this.nodeSave(); commit(); }
  }
  nodeDelete() { const N = this.node, c = N && N.c[N.ci]; if (!c || N.ni < 0) return; c.n.splice(N.ni, 1); N.ni = -1; if (c.n.length < 2) N.c.splice(N.ci, 1); if (!N.c.length) { S.doc.objects = S.doc.objects.filter((o) => o.id !== N.id); this.node = null; select([]); } else this.nodeSave(); commit(); this.draw(); }
}
const norm = (a) => { a = ((a % 360) + 360) % 360; return a > 180 ? a - 360 : a; };
export const shapeDefaults = (t) => ({ rect: { type: 'rect', name: 'Rectangle', w: 40, h: 40, r: 0 }, ellipse: { type: 'ellipse', name: 'Circle', w: 40, h: 40 }, polygon: { type: 'polygon', name: 'Polygon', w: 40, h: 40, sides: 6 }, star: { type: 'star', name: 'Star', w: 40, h: 40, points: 5, inner: 0.45 } }[t]);
/** Trackpad-first: two fingers pan, pinch (or Ctrl/Cmd + wheel) zooms. */
export function wheel(el, pan, zoom) {
  const at = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  el.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = at(e), k = e.deltaMode ? 24 : 1; if (e.ctrlKey || e.metaKey) zoom(Math.exp(-clamp(e.deltaY * k, -60, 60) * 0.01), x, y); else pan(e.deltaX * k, e.deltaY * k); }, { passive: false });
  let g0 = 1; // Safari reports pinches as gesture events
  el.addEventListener('gesturestart', (e) => { e.preventDefault(); g0 = 1; }); el.addEventListener('gesturechange', (e) => { e.preventDefault(); zoom(e.scale / g0, ...at(e)); g0 = e.scale; });
}
export { area };
