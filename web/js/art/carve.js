// Drawings turned into carved relief: every part swells on its own, front parts lie on top, and cut-outs become grooves.
import { union, bounds, area } from '../core/geom.js';
import { puffUp } from '../io/heightmap.js';

/** Fill polygons (holes run the other way) on a w x h grid, top row first. X, Y give the position of a pixel middle. */
function fill(ps, w, h, X, Y, k) {
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const wy = Y(y), hit = [];
    for (const p of ps) for (let i = 0, n = p.length, j = n - 1; i < n; j = i++) { const a = p[j], b = p[i]; if ((a[1] <= wy) !== (b[1] <= wy)) hit.push([a[0] + ((wy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]), b[1] > a[1] ? 1 : -1]); }
    hit.sort((a, b) => a[0] - b[0]);
    for (let i = 0, d = 0; i + 1 < hit.length; i++) { d += hit[i][1]; if (d) for (let x = Math.max(0, Math.ceil((hit[i][0] - X(0)) * k)), e = Math.min(w - 1, Math.floor((hit[i + 1][0] - X(0)) * k)); x <= e; x++) m[y * w + x] = 1; }
  }
  return m;
}
/** { p: parts from back to front, c: cut-outs } as a height map with its size in drawing units. */
export function carve({ p, c = [] }, res = 300) {
  const b = bounds(p.flat()), k = (res - 4) / Math.max(b.w, b.h), w = Math.ceil(b.w * k) + 4, h = Math.ceil(b.h * k) + 4, X = (i) => b.x0 + (i - 1.5) / k, Y = (j) => b.y1 - (j - 1.5) / k, n = w * h;
  const big = Math.min(150, res / 2), all = fill(p.flat(), w, h, X, Y, k), S = puffUp(all, w, h, big), Z = new Float32Array(n).fill(-1), thick = (ps) => { let A = 0, L = 0; for (const q of ps) { A += area(q); q.forEach((a, i) => { const e = q[(i + 1) % q.length]; L += Math.hypot(a[0] - e[0], a[1] - e[1]); }); } return Math.abs(A) / (L || 1); };
  const T = p.map(thick), top = Math.max(...T);
  p.forEach((ps, e) => {
    const m = p.length === 1 ? all : fill(ps, w, h, X, Y, k), u = p.length === 1 ? S : puffUp(m, w, h, big), s = 0.3 + 0.7 * Math.min(1, T[e] / top) ** 0.7;
    for (let i = 0; i < n; i++) if (m[i]) { const own = 0.14 + 0.32 * S[i] + 0.54 * s * u[i], z = Z[i]; Z[i] = z < 0 ? own : Math.max(own, z * 0.86 + 0.34 * s * u[i] + 0.03); }
  });
  if (c.length) { const g = fill(union(c.flat(), true), w, h, X, Y, k), r = Math.max(1, Math.round(res / 170)); for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) { const i = y * w + x; if (!all[i]) continue; let q = 0; for (let v = -r; v <= r; v++) for (let t = -r; t <= r; t++) q += g[i + v * w + t]; if (q) Z[i] = Math.max(0.05, Z[i] - (0.2 * q) / (2 * r + 1) ** 2); } }
  let t = 0; const out = new Float32Array(n), data = new Uint16Array(n); // one gentle pass that never blends across the outline
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!all[i]) continue; let a = 0, q = 0; for (let v = -1; v <= 1; v++) for (let s = -1; s <= 1; s++) { const j = i + v * w + s; if (x + s >= 0 && x + s < w && y + v >= 0 && y + v < h && all[j]) { a += Z[j]; q++; } } out[i] = a / q; if (out[i] > t) t = out[i]; }
  for (let i = 0; i < n; i++) if (all[i]) data[i] = 1 + Math.round((out[i] / t) * 65534);
  return { kind: 'height', gw: w, gh: h, data, masked: true, w: w / k, h: h / k };
}
/** Height map of a formula; 100 x 100 units. */
export function carveFormula(f, res = 360) {
  const data = new Uint16Array(res * res), z = new Float32Array(res * res); let lo = 9, hi = -9;
  for (let y = 0; y < res; y++) for (let x = 0; x < res; x++) { const v = f(((x + 0.5) / res) * 2 - 1, 1 - ((y + 0.5) / res) * 2); z[y * res + x] = v; if (v >= 0) { if (v < lo) lo = v; if (v > hi) hi = v; } }
  const s = 65534 / (hi - lo || 1); for (let i = 0; i < z.length; i++) data[i] = z[i] >= 0 ? 1 + Math.round((z[i] - lo) * s) : 0;
  return { kind: 'height', gw: res, gh: res, data, masked: true, w: 100, h: 100 };
}
