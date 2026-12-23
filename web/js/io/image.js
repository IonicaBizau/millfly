// Bitmaps: grey levels to height map, or outlines by tracing.
import { contours } from '../core/raster.js';
import { simplifyClosed, area, dist } from '../core/geom.js';

export async function readImage(file, max = 900) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('This picture could not be read')); img.src = url; });
    const nw = img.naturalWidth || 600, nh = img.naturalHeight || 600, k = Math.min(1, max / Math.max(nw, nh)), w = Math.max(2, Math.round(nw * k)), h = Math.max(2, Math.round(nh * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data, L = new Float32Array(w * h), A = new Float32Array(w * h);
    for (let i = 0; i < L.length; i++) { L[i] = (0.2126 * d[4 * i] + 0.7152 * d[4 * i + 1] + 0.0722 * d[4 * i + 2]) / 255; A[i] = d[4 * i + 3] / 255; }
    return { w, h, L, A };
  } finally { URL.revokeObjectURL(url); }
}
export function blur(src, w, h, r) { // three box passes, close to a Gaussian
  if (r < 1) return src;
  let a = src, b = new Float32Array(w * h);
  const pass = (s, d, n, m, st, ln) => { for (let j = 0; j < m; j++) { let sum = 0; const o = j * ln, at = (i) => s[o + (i < 0 ? 0 : i >= n ? n - 1 : i) * st]; for (let i = -r; i <= r; i++) sum += at(i); for (let i = 0; i < n; i++) { d[o + i * st] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); } } };
  a = Float32Array.from(src);
  for (let k = 0; k < 3; k++) { pass(a, b, w, h, 1, w); pass(b, a, h, w, w, 1); }
  return a;
}
export function imageToMap(im, { invert, smooth }) {
  let lo = 1, hi = 0;
  const v = new Float32Array(im.L.length);
  for (let i = 0; i < v.length; i++) { const q = invert ? 1 - im.L[i] : im.L[i]; v[i] = q * im.A[i]; }
  const s = blur(v, im.w, im.h, Math.round(smooth || 0));
  for (let i = 0; i < s.length; i++) { if (s[i] < lo) lo = s[i]; if (s[i] > hi) hi = s[i]; }
  const data = new Uint16Array(s.length), k = 65535 / Math.max(0.01, hi - lo);
  for (let i = 0; i < s.length; i++) data[i] = Math.round((s[i] - lo) * k);
  return { kind: 'height', gw: im.w, gh: im.h, data, masked: false };
}
/** Outlines of dark (or light) areas, in pixels with Y up, as smooth contours. */
export function trace(im, { threshold, invert, smooth }) {
  const v = new Float32Array(im.L.length);
  for (let i = 0; i < v.length; i++) { const q = im.L[i] * im.A[i] + (1 - im.A[i]) * (invert ? 0 : 1); v[i] = invert ? q - threshold : threshold - q; }
  const f = blur(v, im.w, im.h, Math.max(1, Math.round(smooth || 0)));
  return contours(f, im.w, im.h).filter((p) => Math.abs(area(p)) > 12).map((p) => {
    const q = simplifyClosed(p, 0.45).map((z) => [z[0], im.h - z[1]]), n = q.length;
    return { closed: true, n: q.map((b, i) => { // smooth joins, but keep real corners
      const a = q[(i + n - 1) % n], c = q[(i + 1) % n], la = dist(a, b), lc = dist(b, c), tx = c[0] - a[0], ty = c[1] - a[1], T = Math.hypot(tx, ty) || 1;
      const cos = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (la * lc || 1);
      if (cos < 0.55) return [b[0], b[1], b[0], b[1], b[0], b[1]];
      const i1 = la / 3 / T, o1 = lc / 3 / T;
      return [b[0], b[1], b[0] - tx * i1, b[1] - ty * i1, b[0] + tx * o1, b[1] + ty * o1];
    }) };
  }).filter((c) => c.n.length > 2);
}
