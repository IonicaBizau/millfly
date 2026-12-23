// SVG and DXF import. Both return contours in millimetres with Y up: [{ name, contours }].
import { corner, mapContour, dist } from '../core/geom.js';

/** Elliptical arc to cubic segments (SVG implementation notes F.6). */
function arcTo(out, x1, y1, rx, ry, phi, fa, fs, x2, y2) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry || (x1 === x2 && y1 === y2)) { out(x1, y1, x2, y2, x2, y2); return; }
  const c = Math.cos(phi), s = Math.sin(phi), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, a = c * dx + s * dy, b = -s * dx + c * dy;
  const l = (a * a) / (rx * rx) + (b * b) / (ry * ry);
  if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
  const q = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * b * b - ry * ry * a * a) / (rx * rx * b * b + ry * ry * a * a))) * (fa === fs ? -1 : 1);
  const cx1 = (q * rx * b) / ry, cy1 = (-q * ry * a) / rx, cx = c * cx1 - s * cy1 + (x1 + x2) / 2, cy = s * cx1 + c * cy1 + (y1 + y2) / 2;
  const t0 = Math.atan2((b - cy1) / ry, (a - cx1) / rx);
  let dt = Math.atan2((-b - cy1) / ry, (-a - cx1) / rx) - t0;
  if (fs && dt < 0) dt += 2 * Math.PI; if (!fs && dt > 0) dt -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9)), d = dt / n, k = (4 / 3) * Math.tan(d / 4);
  const P = (u, v) => [cx + rx * u * c - ry * v * s, cy + rx * u * s + ry * v * c];
  for (let i = 0; i < n; i++) {
    const a0 = t0 + i * d, a1 = a0 + d, C0 = Math.cos(a0), S0 = Math.sin(a0), C1 = Math.cos(a1), S1 = Math.sin(a1);
    const p = P(C0 - k * S0, S0 + k * C0), r = P(C1 + k * S1, S1 - k * C1), e = i === n - 1 ? [x2, y2] : P(C1, S1);
    out(p[0], p[1], r[0], r[1], e[0], e[1]);
  }
}
export function parsePath(d) {
  const tok = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [], out = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, px = 0, py = 0, prev = '', c = null;
  const isNum = () => i < tok.length && !/^[a-zA-Z]$/.test(tok[i]), n = () => parseFloat(tok[i++]);
  const flag = () => { // flags may be glued to the next number: "a1 1 0 01.5.5"
    const t = tok[i];
    if (t.length > 1 && (t[0] === '0' || t[0] === '1')) { tok[i] = t.slice(1); return +t[0]; }
    i++; return +t;
  };
  const start = () => { if (!c) { c = { closed: false, n: [corner(x, y)] }; out.push(c); } };
  const line = (X, Y) => { start(); c.n.push(corner(X, Y)); x = X; y = Y; };
  const cubic = (a, b, e, f, X, Y) => { start(); const l = c.n[c.n.length - 1]; l[4] = a; l[5] = b; c.n.push([X, Y, e, f, X, Y]); x = X; y = Y; };
  while (i < tok.length) {
    if (!isNum()) cmd = tok[i++]; else if (!cmd) break;
    const up = cmd.toUpperCase(), r = cmd !== up, ox = r ? x : 0, oy = r ? y : 0;
    if (up !== 'Z' && !isNum()) continue;
    if (up === 'Z') {
      if (c) { const a = c.n[0], b = c.n[c.n.length - 1]; if (c.n.length > 2 && dist(a, b) < 1e-6) { a[2] = b[2]; a[3] = b[3]; c.n.pop(); } c.closed = true; }
      x = sx; y = sy; c = null; cmd = '';
    } else if (up === 'M') { x = ox + n(); y = oy + n(); sx = x; sy = y; c = null; cmd = r ? 'l' : 'L'; }
    else if (up === 'L') line(ox + n(), oy + n());
    else if (up === 'H') line(ox + n(), y);
    else if (up === 'V') line(x, oy + n());
    else if (up === 'C') { const a = ox + n(), b = oy + n(); px = ox + n(); py = oy + n(); cubic(a, b, px, py, ox + n(), oy + n()); }
    else if (up === 'S') { const a = /[CS]/.test(prev) ? 2 * x - px : x, b = /[CS]/.test(prev) ? 2 * y - py : y; px = ox + n(); py = oy + n(); cubic(a, b, px, py, ox + n(), oy + n()); }
    else if (up === 'Q' || up === 'T') {
      if (up === 'Q') { px = ox + n(); py = oy + n(); } else { px = /[QT]/.test(prev) ? 2 * x - px : x; py = /[QT]/.test(prev) ? 2 * y - py : y; }
      const X = ox + n(), Y = oy + n(); cubic(x + (2 / 3) * (px - x), y + (2 / 3) * (py - y), X + (2 / 3) * (px - X), Y + (2 / 3) * (py - Y), X, Y);
    } else if (up === 'A') { const rx = n(), ry = n(), ph = (n() * Math.PI) / 180, fa = flag(), fs = flag(), X = ox + n(), Y = oy + n(); arcTo(cubic, x, y, rx, ry, ph, fa, fs, X, Y); }
    else i++;
    prev = up;
  }
  return out.filter((q) => q.n.length > 1);
}

const MM = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, '': 25.4 / 96 };
const len = (s) => { const m = /^\s*([\d.]+(?:e[-+]?\d+)?)\s*(mm|cm|in|pt|pc|px|)\s*$/i.exec(s || ''); return m ? +m[1] * MM[m[2].toLowerCase()] : null; };

export function importSVG(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), src = doc.documentElement;
  if (src.nodeName.toLowerCase() !== 'svg') throw new Error('This file is not a valid SVG');
  // Only geometry is wanted: drop anything that could run or load something.
  for (const el of [...src.querySelectorAll('script,foreignObject,image,iframe,style[src],animate,set,animateTransform,animateMotion')]) el.remove();
  for (const el of [src, ...src.querySelectorAll('*')]) for (const a of [...el.attributes]) if (/^on/i.test(a.name) || (/href$/i.test(a.name) && !a.value.trim().startsWith('#'))) el.removeAttribute(a.name);
  for (const s of src.querySelectorAll('style')) s.textContent = s.textContent.replace(/@import[^;]*;?/gi, '').replace(/url\((?!\s*['"]?#)[^)]*\)/gi, 'none');
  const vb = (src.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number), hasVB = vb.length === 4 && vb.every(isFinite) && vb[2] > 0;
  let W = len(src.getAttribute('width')), H = len(src.getAttribute('height'));
  if (!W && !H) { W = (hasVB ? vb[2] : 300) * MM.px; H = (hasVB ? vb[3] : 150) * MM.px; } else if (!W) W = hasVB ? (H * vb[2]) / vb[3] : H; else if (!H) H = hasVB ? (W * vb[3]) / vb[2] : W;
  if (!hasVB) src.setAttribute('viewBox', `0 0 ${W / MM.px} ${H / MM.px}`);
  const px = 1000 / Math.max(W, H), host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;width:1000px;height:1000px;overflow:hidden;contain:strict';
  const svg = document.importNode(src, true);
  svg.setAttribute('width', W * px); svg.setAttribute('height', H * px); svg.removeAttribute('style'); svg.removeAttribute('class');
  svg.style.cssText = `display:block;position:absolute;left:0;top:0;margin:0;width:${W * px}px;height:${H * px}px`;
  host.append(svg); document.body.append(host);
  const res = [];
  let texts = 0;
  try {
    const org = host.getBoundingClientRect(), k = 1 / px, g = (e, a) => (e[a] && e[a].baseVal ? e[a].baseVal.value : 0);
    const visit = (el, name) => {
      if (el.nodeType !== 1) return;
      const tag = el.localName;
      if (/^(defs|clipPath|mask|pattern|marker|symbol|title|desc|metadata|style|linearGradient|radialGradient|filter)$/.test(tag)) return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none') return;
      if (tag === 'text') { texts++; return; }
      if (tag === 'use') { // resolve by cloning the target in place
        const id = (el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '').slice(1), t = id && svg.querySelector('#' + CSS.escape(id));
        if (t && !t.contains(el)) {
          const G = document.createElementNS('http://www.w3.org/2000/svg', 'g'), tr = el.getAttribute('transform') || '';
          G.setAttribute('transform', `${tr} translate(${g(el, 'x')} ${g(el, 'y')})`);
          const cl = t.cloneNode(true); cl.removeAttribute('id');
          if (t.localName === 'symbol') { const w = document.createElementNS('http://www.w3.org/2000/svg', 'g'); w.append(...cl.childNodes); G.append(w); } else G.append(cl);
          el.replaceWith(G); if (res.length < 20000) visit(G, name);
        }
        return;
      }
      let c = null;
      if (tag === 'path') c = parsePath(el.getAttribute('d') || '');
      else if (tag === 'rect') {
        const x = g(el, 'x'), y = g(el, 'y'), w = g(el, 'width'), h = g(el, 'height');
        let rx = g(el, 'rx'), ry = g(el, 'ry'); rx = Math.min(rx || ry, w / 2); ry = Math.min(ry || rx, h / 2);
        if (w && h) c = parsePath(rx ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z` : `M${x} ${y}H${x + w}V${y + h}H${x}Z`);
      } else if (tag === 'circle' || tag === 'ellipse') {
        const x = g(el, 'cx'), y = g(el, 'cy'), a = tag === 'circle' ? g(el, 'r') : g(el, 'rx'), b = tag === 'circle' ? a : g(el, 'ry');
        if (a && b) c = parsePath(`M${x + a} ${y}A${a} ${b} 0 0 1 ${x} ${y + b}A${a} ${b} 0 0 1 ${x - a} ${y}A${a} ${b} 0 0 1 ${x} ${y - b}A${a} ${b} 0 0 1 ${x + a} ${y}Z`);
      } else if (tag === 'line') c = parsePath(`M${g(el, 'x1')} ${g(el, 'y1')}L${g(el, 'x2')} ${g(el, 'y2')}`);
      else if (tag === 'polyline' || tag === 'polygon') c = parsePath('M' + (el.getAttribute('points') || '') + (tag === 'polygon' ? 'Z' : ''));
      if (c && c.length && cs.visibility !== 'collapse') {
        const m = el.getScreenCTM();
        if (m) res.push({ name: el.id || name || 'Path', contours: c.map((q) => mapContour(q, [m.a * k, -m.b * k, m.c * k, -m.d * k, (m.e - org.left) * k, H - (m.f - org.top) * k])) });
      }
      for (const ch of [...el.children]) visit(ch, el.id || name);
    };
    for (const ch of [...svg.children]) visit(ch, '');
  } finally { host.remove(); }
  return { items: res, note: texts ? 'Text in the SVG was skipped. Convert it to outlines first, or add it with the Text tool.' : '' };
}

// ---------- DXF ----------
export function importDXF(text) {
  if (text.startsWith('AutoCAD Binary DXF')) throw new Error('Binary DXF is not supported. Save it as ASCII DXF.');
  const L = text.split(/\r\n|\r|\n/), T = [];
  for (let i = 0; i + 1 < L.length; i += 2) T.push([parseInt(L[i], 10), L[i + 1].trim()]);
  let unit = 1, blocks = {}, ents = [], sect = '', cur = null, block = null;
  for (let i = 0; i < T.length; i++) {
    const [c, v] = T[i];
    if (c === 9 && v === '$INSUNITS' && T[i + 1]) unit = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 }[+T[i + 1][1]] || 1;
    if (c === 0) {
      if (v === 'SECTION') { sect = T[i + 1] ? T[i + 1][1] : ''; cur = null; } else if (v === 'ENDSEC') { sect = ''; cur = null; }
      else if (v === 'BLOCK') { block = { ents: [], g: [] }; cur = block; } else if (v === 'ENDBLK') { if (block) blocks[(block.g.find((q) => q[0] === 2) || [])[1]] = block; block = null; cur = null; }
      else if (sect === 'ENTITIES' || (sect === 'BLOCKS' && block)) { cur = { t: v, g: [] }; (block ? block.ents : ents).push(cur); }
    } else if (cur) cur.g.push([c, v]);
  }
  const out = [], one = (e, c, d = 0) => { const q = e.g.find((z) => z[0] === c); return q ? parseFloat(q[1]) : d; }, all = (e, c) => e.g.filter((z) => z[0] === c).map((z) => parseFloat(z[1]));
  const arc = (cx, cy, r, a0, a1) => { const s = a1 - a0, n = Math.max(1, Math.ceil(Math.abs(s) / (Math.PI / 2) - 1e-9)), d = s / n, k = (4 / 3) * Math.tan(d / 4) * r, N = []; for (let i = 0; i <= n; i++) { const a = a0 + i * d, C = Math.cos(a), S = Math.sin(a), x = cx + r * C, y = cy + r * S; N.push([x, y, i ? x + k * S : x, i ? y - k * C : y, i < n ? x - k * S : x, i < n ? y + k * C : y]); } return N; };
  const bulged = (v, closed) => {
    const n = [corner(v[0][0], v[0][1])], m = closed ? v.length : v.length - 1;
    for (let i = 0; i < m; i++) {
      const a = v[i], b = v[(i + 1) % v.length], bu = a[2] || 0;
      if (Math.abs(bu) < 1e-9 || dist(a, b) < 1e-9) { n.push(corner(b[0], b[1])); continue; }
      const th = 4 * Math.atan(bu), d = dist(a, b), r = d / 2 / Math.sin(th / 2), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, h = r * Math.cos(th / 2);
      const cx = mx - ((b[1] - a[1]) / d) * h, cy = my + ((b[0] - a[0]) / d) * h, a0 = Math.atan2(a[1] - cy, a[0] - cx), seg = arc(cx, cy, Math.abs(r), a0, a0 + th);
      const l = n[n.length - 1]; l[4] = seg[0][4]; l[5] = seg[0][5]; n.push(...seg.slice(1));
    }
    if (closed) { const l = n.pop(); n[0][2] = l[2]; n[0][3] = l[3]; }
    return { closed, n };
  };
  const pts = (p, closed) => ({ closed, n: p.map((q) => corner(q[0], q[1])) }), skipped = {};
  const conv = (list, m, depth) => {
    for (let i = 0; i < list.length; i++) {
      const e = list[i], add = (c) => out.push(mapContour(c, m));
      if (e.t === 'LINE') add(pts([[one(e, 10), one(e, 20)], [one(e, 11), one(e, 21)]], false));
      else if (e.t === 'CIRCLE') { const c = arc(one(e, 10), one(e, 20), one(e, 40), 0, 2 * Math.PI), l = c.pop(); c[0][2] = l[2]; c[0][3] = l[3]; add({ closed: true, n: c }); }
      else if (e.t === 'ARC') { const a = (one(e, 50) * Math.PI) / 180; let b = (one(e, 51) * Math.PI) / 180; if (b <= a) b += 2 * Math.PI; add({ closed: false, n: arc(one(e, 10), one(e, 20), one(e, 40), a, b) }); }
      else if (e.t === 'LWPOLYLINE') { const v = []; for (const [c, q] of e.g) { if (c === 10) v.push([+q, 0, 0]); else if (c === 20 && v.length) v[v.length - 1][1] = +q; else if (c === 42 && v.length) v[v.length - 1][2] = +q; } if (v.length > 1) add(bulged(v, !!(one(e, 70) & 1))); }
      else if (e.t === 'POLYLINE') { const v = []; let j = i + 1; for (; j < list.length && list[j].t === 'VERTEX'; j++) v.push([one(list[j], 10), one(list[j], 20), one(list[j], 42)]); i = j - 1; if (v.length > 1) add(bulged(v, !!(one(e, 70) & 1))); }
      else if (e.t === 'ELLIPSE') {
        const cx = one(e, 10), cy = one(e, 20), mx = one(e, 11), my = one(e, 21), k = one(e, 40, 1), a = one(e, 41, 0); let b = one(e, 42, 2 * Math.PI); if (b <= a) b += 2 * Math.PI;
        const full = b - a > 2 * Math.PI - 1e-6, c = arc(0, 0, 1, a, b); if (full) { const l = c.pop(); c[0][2] = l[2]; c[0][3] = l[3]; }
        add(mapContour({ closed: full, n: c }, [mx, my, -my * k, mx * k, cx, cy]));
      } else if (e.t === 'SPLINE') {
        const p = one(e, 71, 3), U = all(e, 40), X = all(e, 10), Y = all(e, 20), Wt = all(e, 41), n = X.length;
        if (n > p && U.length >= n + p + 1) {
          const P = [], ev = (u) => { let k = p; while (k < n - 1 && u >= U[k + 1]) k++; const d = []; for (let j = 0; j <= p; j++) { const q = k - p + j, w = Wt[q] || 1; d.push([X[q] * w, Y[q] * w, w]); } for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) { const q = k - p + j, z = (u - U[q]) / (U[q + p - r + 1] - U[q] || 1); for (let s = 0; s < 3; s++) d[j][s] = d[j - 1][s] * (1 - z) + d[j][s] * z; } return [d[p][0] / d[p][2], d[p][1] / d[p][2]]; };
          const N = Math.min(2000, (n - p) * 24); for (let j = 0; j <= N; j++) P.push(ev(U[p] + ((U[n] - U[p]) * j) / N));
          const cl = dist(P[0], P[N]) < 1e-6; if (cl) P.pop(); add(pts(P, cl));
        } else { const FX = all(e, 11), FY = all(e, 21); if (FX.length > 1) add(pts(FX.map((q, j) => [q, FY[j]]), false)); }
      } else if (e.t === 'INSERT' && depth < 6) { const b = blocks[(e.g.find((q) => q[0] === 2) || [])[1]]; if (b) { const a = (one(e, 50) * Math.PI) / 180, sx = one(e, 41, 1), sy = one(e, 42, 1), c = Math.cos(a), s = Math.sin(a), bx = one(b, 10), by = one(b, 20); const q = [c * sx, s * sx, -s * sy, c * sy, one(e, 10) - c * sx * bx + s * sy * by, one(e, 20) - s * sx * bx - c * sy * by]; conv(b.ents, [m[0] * q[0] + m[2] * q[1], m[1] * q[0] + m[3] * q[1], m[0] * q[2] + m[2] * q[3], m[1] * q[2] + m[3] * q[3], m[0] * q[4] + m[2] * q[5] + m[4], m[1] * q[4] + m[3] * q[5] + m[5]], depth + 1); } }
      else if (!/VERTEX|SEQEND|POINT|VIEWPORT/.test(e.t)) skipped[e.t] = (skipped[e.t] || 0) + 1;
    }
  };
  conv(ents, [unit, 0, 0, unit, 0, 0], 0);
  const sk = Object.keys(skipped);
  return { items: out.length ? [{ name: 'Drawing', contours: joinOpen(out) }] : [], note: sk.length ? `Skipped: ${sk.join(', ').toLowerCase()}` : '' };
}
/** Connect loose lines and arcs that share end points into continuous outlines. */
export function joinOpen(cs, tol = 0.02) {
  const done = cs.filter((c) => c.closed), open = cs.filter((c) => !c.closed), key = (x, y) => Math.round(x / tol) + ',' + Math.round(y / tol), map = new Map();
  const rev = (c) => ({ closed: false, n: c.n.slice().reverse().map((p) => [p[0], p[1], p[4], p[5], p[2], p[3]]) }), end = (c) => c.n[c.n.length - 1];
  const reg = (c) => { for (const p of [c.n[0], end(c)]) { const k = key(p[0], p[1]); if (!map.has(k)) map.set(k, new Set()); map.get(k).add(c); } };
  open.forEach(reg);
  const used = new Set(), look = (p, self) => { const x = Math.round(p[0] / tol), y = Math.round(p[1] / tol); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of map.get(x + i + ',' + (y + j)) || []) if (!used.has(c) && c !== self && (dist(c.n[0], p) <= tol || dist(end(c), p) <= tol)) return c; return null; };
  for (const c0 of open) {
    if (used.has(c0)) continue;
    used.add(c0);
    let c = { closed: false, n: c0.n.map((p) => p.slice()) };
    for (let side = 0; side < 2; side++) { for (let o; dist(c.n[0], end(c)) > tol && (o = look(end(c))); ) { used.add(o); const q = dist(o.n[0], end(c)) <= tol ? o : rev(o), l = end(c); l[4] = q.n[0][4]; l[5] = q.n[0][5]; c.n.push(...q.n.slice(1).map((p) => p.slice())); } c = rev(c); }
    if (c.n.length > 2 && dist(c.n[0], end(c)) <= tol) { const l = c.n.pop(); c.n[0][2] = l[2]; c.n[0][3] = l[3]; c.closed = true; }
    done.push(c);
  }
  return done;
}
export function exportSVG(items, w, h) {
  const f = (v) => +v.toFixed(3), d = (c) => { const n = c.n, P = (x, y) => `${f(x)} ${f(h - y)}`; let s = 'M' + P(n[0][0], n[0][1]); for (let i = 1; i <= (c.closed ? n.length : n.length - 1); i++) { const a = n[i - 1], b = n[i % n.length]; s += `C${P(a[4], a[5])} ${P(b[2], b[3])} ${P(b[0], b[1])}`; } return s + (c.closed ? 'Z' : ''); };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" fill="none" stroke="#000" stroke-width="0.2">\n${items.map((cs) => `<path d="${cs.map(d).join('')}"/>`).join('\n')}\n</svg>\n`;
}
