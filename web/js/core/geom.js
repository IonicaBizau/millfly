// Geometry kernel. Everything is in millimetres, Y pointing away from the operator.
// poly    = array of [x, y]; a closed poly does not repeat its first point.
// contour = { closed, n: [[x, y, inX, inY, outX, outY], ...] } cubic nodes with absolute handles.
import ClipperLib from '../lib/clipper.js';

const SCALE = 10000; // Clipper works on integers: 0.1 micron resolution
export const TAU = Math.PI * 2;
/** Smooth lookup in a w x h grid; cells without a value (NaN) count as 0. */
export function bilinear(d, w, h, x, y) {
  x = Math.max(0, Math.min(w - 1, x)); y = Math.max(0, Math.min(h - 1, y));
  const i = Math.min(w - 2, Math.floor(x)), j = Math.min(h - 2, Math.floor(y)), u = x - i, v = y - j, k = j * w + i;
  return ((d[k] || 0) * (1 - u) + (d[k + 1] || 0) * u) * (1 - v) + ((d[k + w] || 0) * (1 - u) + (d[k + w + 1] || 0) * u) * v;
}
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---------- affine matrices [a, b, c, d, e, f] ----------
export const mat = {
  mul: (m, n) => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]],
  apply: (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]],
  inv: (m) => {
    const d = m[0] * m[3] - m[1] * m[2] || 1e-12;
    return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d,
      (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
  },
  rot: (a) => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0],
};

export function mapContour(c, m) {
  return { closed: c.closed, n: c.n.map((p) => {
    const a = mat.apply(m, p[0], p[1]), i = mat.apply(m, p[2], p[3]), o = mat.apply(m, p[4], p[5]);
    return [a[0], a[1], i[0], i[1], o[0], o[1]];
  }) };
}
export const corner = (x, y) => [x, y, x, y, x, y];

// ---------- flattening ----------
function flatCubic(out, x0, y0, x1, y1, x2, y2, x3, y3, tol) {
  // Segment count from the second-difference bound: uniform, and never misses an inflection.
  const dx = Math.max(Math.abs(x0 - 2 * x1 + x2), Math.abs(x1 - 2 * x2 + x3));
  const dy = Math.max(Math.abs(y0 - 2 * y1 + y2), Math.abs(y1 - 2 * y2 + y3));
  const n = clamp(Math.ceil(Math.sqrt((0.75 * Math.hypot(dx, dy)) / tol)), 1, 400);
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    out.push([a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3]);
  }
}
export function flatten(contour, tol = 0.005) {
  const n = contour.n, out = [];
  if (!n.length) return out;
  out.push([n[0][0], n[0][1]]);
  const m = contour.closed ? n.length : n.length - 1;
  for (let i = 0; i < m; i++) {
    const p = n[i], q = n[(i + 1) % n.length];
    const straight = p[4] === p[0] && p[5] === p[1] && q[2] === q[0] && q[3] === q[1];
    if (straight) out.push([q[0], q[1]]);
    else flatCubic(out, p[0], p[1], p[4], p[5], q[2], q[3], q[0], q[1], tol);
  }
  if (contour.closed) while (out.length > 1 && dist(out[0], out[out.length - 1]) < 1e-6) out.pop();
  return out;
}

// ---------- measurements ----------
export function area(p) {
  let s = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return s / 2;
}
export function perimeter(p, closed = true) {
  let s = 0;
  for (let i = 1; i < p.length; i++) s += dist(p[i - 1], p[i]);
  return closed && p.length > 1 ? s + dist(p[p.length - 1], p[0]) : s;
}
export function bounds(polys) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const p of polys) for (const q of p) {
    if (q[0] < a) a = q[0]; if (q[0] > c) c = q[0];
    if (q[1] < b) b = q[1]; if (q[1] > d) d = q[1];
  }
  return a === Infinity ? null : { x0: a, y0: b, x1: c, y1: d, w: c - a, h: d - b };
}
export function pointInPoly(x, y, p) {
  let r = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i], b = p[j];
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) r = !r;
  }
  return r;
}
export const inside = (x, y, polys) => {
  let r = false;
  for (const p of polys) if (pointInPoly(x, y, p)) r = !r;
  return r;
};
/** Even-odd test with edges bucketed by Y; fast for thousands of queries. */
export function insideIndex(polys) {
  const b = bounds(polys);
  if (!b) return () => false;
  let edges = 0;
  for (const p of polys) edges += p.length;
  const n = clamp(Math.ceil(edges / 4), 1, 4000), k = n / (b.h || 1), rows = Array.from({ length: n }, () => []);
  for (const p of polys) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const u = p[i], v = p[j];
    if (u[1] === v[1]) continue;
    const lo = clamp(Math.floor((Math.min(u[1], v[1]) - b.y0) * k), 0, n - 1);
    const hi = clamp(Math.floor((Math.max(u[1], v[1]) - b.y0) * k), 0, n - 1);
    for (let r = lo; r <= hi; r++) rows[r].push(u[0], u[1], v[0], v[1]);
  }
  return (x, y) => {
    if (y < b.y0 || y > b.y1 || x < b.x0 || x > b.x1) return false;
    const e = rows[clamp(Math.floor((y - b.y0) * k), 0, n - 1)];
    let r = false;
    for (let i = 0; i < e.length; i += 4)
      if ((e[i + 1] > y) !== (e[i + 3] > y) && x < ((e[i + 2] - e[i]) * (y - e[i + 1])) / (e[i + 3] - e[i + 1]) + e[i]) r = !r;
    return r;
  };
}

// ---------- simplification (Douglas-Peucker, any dimension) ----------
export function simplify(pts, tol) {
  const n = pts.length;
  if (n < 3) return pts.slice();
  const keep = new Uint8Array(n), stack = [0, n - 1], dim = pts[0].length, t2 = tol * tol;
  keep[0] = keep[n - 1] = 1;
  while (stack.length) {
    const b = stack.pop(), a = stack.pop(), A = pts[a], B = pts[b];
    let L = 0;
    for (let k = 0; k < dim; k++) L += (B[k] - A[k]) ** 2;
    let best = -1, worst = t2;
    for (let i = a + 1; i < b; i++) {
      const P = pts[i];
      let t = 0, d = 0;
      if (L > 0) { for (let k = 0; k < dim; k++) t += (P[k] - A[k]) * (B[k] - A[k]); t = clamp(t / L, 0, 1); }
      for (let k = 0; k < dim; k++) d += (P[k] - A[k] - t * (B[k] - A[k])) ** 2;
      if (d > worst) { worst = d; best = i; }
    }
    if (best > 0) { keep[best] = 1; stack.push(a, best, best, b); }
  }
  return pts.filter((_, i) => keep[i]);
}
export function simplifyClosed(p, tol) {
  if (p.length < 4) return p.slice();
  let far = 0, best = -1; // split at two far-apart points so the seam does not matter
  for (let i = 1; i < p.length; i++) { const d = dist(p[0], p[i]); if (d > best) { best = d; far = i; } }
  const a = simplify(p.slice(0, far + 1), tol), b = simplify(p.slice(far).concat([p[0]]), tol);
  return a.concat(b.slice(1, -1));
}

// ---------- Clipper wrappers ----------
const up = (p) => p.map((q) => ({ X: Math.round(q[0] * SCALE), Y: Math.round(q[1] * SCALE) }));
const down = (p) => p.map((q) => [q.X / SCALE, q.Y / SCALE]);
const C = ClipperLib, CT = C.ClipType, PT = C.PolyType, FT = C.PolyFillType;
const clean = (ps) => ps.filter((p) => p.length > 2);

function clip(type, subj, clp, fill = FT.pftEvenOdd, clipFill = FT.pftEvenOdd) {
  const c = new C.Clipper(), out = new C.Paths();
  c.StrictlySimple = true;
  if (subj.length) c.AddPaths(subj.map(up), PT.ptSubject, true);
  if (clp.length) c.AddPaths(clp.map(up), PT.ptClip, true);
  c.Execute(type, out, fill, clipFill);
  return clean(out.map(down));
}
export const union = (a, nonZero = false) => clip(CT.ctUnion, a, [], nonZero ? FT.pftNonZero : FT.pftEvenOdd);
export const unite = (a, b) => clip(CT.ctUnion, a, b);
export const diff = (a, b) => (b.length ? clip(CT.ctDifference, a, b) : a);
export const intersect = (a, b) => clip(CT.ctIntersection, a, b);

/** Offset normalised closed polys. join: 'round' | 'miter'. */
export function offset(polys, d, join = 'round') {
  if (!polys.length) return [];
  if (Math.abs(d) < 1e-6) return polys;
  const co = new C.ClipperOffset(4, 0.003 * SCALE), out = new C.Paths();
  co.AddPaths(polys.map(up), join === 'round' ? C.JoinType.jtRound : C.JoinType.jtMiter, C.EndType.etClosedPolygon);
  co.Execute(out, d * SCALE);
  return clean(out.map(down));
}
/** Stroke open lines into areas. */
export function thicken(lines, r) {
  const co = new C.ClipperOffset(2, 0.01 * SCALE), out = new C.Paths();
  co.AddPaths(lines.map(up), C.JoinType.jtRound, C.EndType.etOpenRound);
  co.Execute(out, r * SCALE);
  return clean(out.map(down));
}
/** Keep the parts of open lines that lie inside (or outside) the region. */
export function clipLines(lines, region, keepInside = true) {
  if (!lines.length) return [];
  if (!region.length) return keepInside ? [] : lines;
  const c = new C.Clipper(), tree = new C.PolyTree();
  c.AddPaths(lines.map(up), PT.ptSubject, false);
  c.AddPaths(region.map(up), PT.ptClip, true);
  c.Execute(keepInside ? CT.ctIntersection : CT.ctDifference, tree, FT.pftEvenOdd, FT.pftEvenOdd);
  return C.Clipper.OpenPathsFromPolyTree(tree).map(down).filter((p) => p.length > 1);
}
/** Split a normalised region into connected parts: [[outer, hole, hole], ...]. */
export function parts(polys) {
  const outers = [], holes = [];
  for (const p of polys) (area(p) > 0 ? outers : holes).push(p);
  const res = outers.map((o) => ({ o, a: area(o), b: bounds([o]), all: [o] })).sort((x, y) => x.a - y.a);
  for (const h of holes) {
    const q = h[0], b = bounds([h]);
    const host = res.find((r) => b.x0 >= r.b.x0 - 1e-3 && b.x1 <= r.b.x1 + 1e-3 && b.y0 >= r.b.y0 - 1e-3 && b.y1 <= r.b.y1 + 1e-3
      && (pointInPoly(q[0], q[1], r.o) || h.some((z) => pointInPoly(z[0], z[1], r.o))));
    if (host) host.all.push(h);
  }
  return res.map((r) => r.all);
}
/** Nearest point on a closed poly: { i (segment), t, d, p }. */
export function nearest(p, x, y, closed = true) {
  let best = { d: Infinity };
  const n = closed ? p.length : p.length - 1;
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    const t = L ? clamp(((x - a[0]) * dx + (y - a[1]) * dy) / L, 0, 1) : 0;
    const qx = a[0] + t * dx, qy = a[1] + t * dy, d = Math.hypot(x - qx, y - qy);
    if (d < best.d) best = { d, i, t, p: [qx, qy] };
  }
  return best;
}
/** Rotate a closed poly so it starts at the point nearest to (x, y). */
export function startAt(p, x, y) {
  const c = nearest(p, x, y);
  const out = [c.p];
  for (let k = 1; k <= p.length; k++) out.push(p[(c.i + k) % p.length]);
  return out.filter((q, i) => i === 0 || (dist(q, out[i - 1]) > 1e-6 && !(i === out.length - 1 && dist(q, out[0]) < 1e-6)));
}
