// 3D carving. Models (images, STL meshes, shapes given a domed/bevelled/flat body) are merged into one
// height field, compensated for the exact cutter shape, then roughed in layers and finished in passes.
import { mat, bounds, simplify, simplifyClosed, clamp, insideIndex } from './geom.js';
import { contours, edt } from './raster.js';
import { clearRegion, orderCuts, profileAt, levels } from './toolpaths.js';

/** Sample the merged model on a grid. Uncovered cells are NaN. */
export function surface(models, b, cell) {
  const w = Math.max(2, Math.round((b.x1 - b.x0) / cell) + 1), h = Math.max(2, Math.round((b.y1 - b.y0) / cell) + 1);
  const H = new Float32Array(w * h).fill(NaN);
  for (const m of models) {
    const bb = m.bounds, x0 = clamp(Math.floor((bb.x0 - b.x0) / cell), 0, w - 1), x1 = clamp(Math.ceil((bb.x1 - b.x0) / cell), 0, w - 1);
    const y0 = clamp(Math.floor((bb.y0 - b.y0) / cell), 0, h - 1), y1 = clamp(Math.ceil((bb.y1 - b.y0) / cell), 0, h - 1);
    const val = m.kind === 'map' ? mapSampler(m) : bodySampler(m, b, cell, x0, y0, x1, y1);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const v = val(x, y, b.x0 + x * cell, b.y0 + y * cell);
      if (v < 0) continue;
      const i = y * w + x, old = H[i], z = -m.base + v * m.height;
      if (old !== old) { if (m.combine !== 'sub') H[i] = z; }
      else if (m.combine === 'add') H[i] = old + v * m.height;
      else if (m.combine === 'sub') H[i] = old - v * m.height;
      else H[i] = Math.max(old, z);
    }
  }
  return { H, w, h, x0: b.x0, y0: b.y0, cell };
}
function mapSampler(m) {
  const { data, gw, gh, inv, masked } = m;
  return (_, __, wx, wy) => {
    const p = mat.apply(inv, wx, wy), u = (p[0] / m.w + 0.5) * gw - 0.5, v = (0.5 - p[1] / m.h) * gh - 0.5;
    if (u < -0.5 || v < -0.5 || u > gw - 0.5 || v > gh - 0.5) return -1;
    const i = clamp(Math.floor(u), 0, gw - 2), j = clamp(Math.floor(v), 0, gh - 2), s = clamp(u - i, 0, 1), t = clamp(v - j, 0, 1), k = j * gw + i;
    const a = data[k], b = data[k + 1], c = data[k + gw], d = data[k + gw + 1];
    if (masked && (a === 0 || b === 0 || c === 0 || d === 0)) { // never blend across the silhouette
      const n = data[(t > 0.5 ? j + 1 : j) * gw + (s > 0.5 ? i + 1 : i)];
      return n === 0 ? -1 : (n - 1) / 65534;
    }
    let r = ((a * (1 - s) + b * s) * (1 - t) + (c * (1 - s) + d * s) * t) / 65535;
    return m.invert ? 1 - r : r;
  };
}
function bodySampler(m, b, cell, x0, y0, x1, y1) {
  const w = x1 - x0 + 3, h = y1 - y0 + 3, mask = new Uint8Array(w * h), isIn = insideIndex(m.polys);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) mask[y * w + x] = isIn(b.x0 + (x0 + x - 1) * cell, b.y0 + (y0 + y - 1) * cell) ? 1 : 0;
  const D = m.profile === 'flat' ? null : edt(mask, w, h);
  let dm = 0;
  if (D) for (let i = 0; i < D.length; i++) if (D[i] > dm) dm = D[i];
  const slope = Math.tan((clamp(m.angle || 45, 5, 85) * Math.PI) / 180);
  return (x, y) => {
    const i = (y - y0 + 1) * w + x - x0 + 1;
    if (!mask[i]) return -1;
    if (!D) return 1;
    const d = Math.max(0, D[i] - 0.5);
    if (m.profile === 'bevel') return Math.min(1, (d * cell * slope) / m.height);
    const u = 1 - Math.min(1, d / Math.max(1, dm - 0.5));
    return Math.sqrt(Math.max(0, 1 - u * u));
  };
}

/** Highest value within R cells in both directions, in one pass over rows and one over columns. NaN counts as empty. */
function maxAround(H, w, h, R) {
  const A = new Float32Array(H.length), B = new Float32Array(H.length), q = new Int32Array(Math.max(w, h));
  for (let i = 0; i < H.length; i++) A[i] = H[i] === H[i] ? H[i] : -Infinity;
  const line = (src, dst, o, step, n) => {
    let a = 0, b = 0; // q[a..b) holds positions of falling values
    for (let i = 0; i < n + R; i++) {
      if (i < n) { const v = src[o + i * step]; while (b > a && src[o + q[b - 1] * step] <= v) b--; q[b++] = i; }
      const c = i - R; if (c < 0) continue;
      while (q[a] < c - R) a++;
      dst[o + c * step] = src[o + q[a] * step];
    }
  };
  for (let y = 0; y < h; y++) line(A, B, y * w, 1, w);
  for (let x = 0; x < w; x++) line(B, A, x, w, h);
  return A;
}
/** Lowest height the tool tip may take at every cell without gouging (morphological dilation by the cutter). */
export function compensate(S, tool, onlyRow, onlyCol) {
  const { H, w, h, cell } = S, r = tool.d / 2, R = Math.floor(r / cell + 1e-6), k = [];
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
    const q = Math.hypot(i, j) * cell;
    if (q <= r + 1e-6) k.push([i, j, profileAt(tool, Math.min(q, r))]);
  }
  k.sort((a, b) => a[2] - b[2]); // low parts of the cutter first, so the scan can stop early
  const n = k.length, dx = Int32Array.from(k, (q) => q[0]), dy = Int32Array.from(k, (q) => q[1]), p = Float32Array.from(k, (q) => q[2]);
  const near = maxAround(H, w, h, R); // nothing under the cutter is higher than this
  const T = new Float32Array(w * h).fill(NaN);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (H[y * w + x] !== H[y * w + x]) continue;
    if (onlyRow && y % onlyRow && y !== h - 1 && (!onlyCol || (x % onlyCol && x !== w - 1))) continue;
    if (!onlyRow && onlyCol && x % onlyCol && x !== w - 1) continue;
    let m = -Infinity; const top = near[y * w + x];
    for (let i = 0; i < n; i++) {
      if (top - p[i] <= m) break;
      const X = x + dx[i], Y = y + dy[i];
      if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const v = H[Y * w + X] - p[i];
      if (v > m) m = v;
    }
    T[y * w + x] = Math.min(0, m);
  }
  return T;
}

function region(op, models) {
  const b0 = bounds(models.map((m) => [[m.bounds.x0, m.bounds.y0], [m.bounds.x1, m.bounds.y1]])), s = op.stock;
  return { x0: Math.max(0, b0.x0), y0: Math.max(0, b0.y0), x1: Math.min(s.w, b0.x1), y1: Math.min(s.h, b0.y1) };
}
function fill(S, op, models) { // the block around the model goes down to the deepest base
  if (op.area !== 'box') return;
  const floor = -Math.max(...models.map((m) => m.base));
  for (let i = 0; i < S.H.length; i++) if (S.H[i] !== S.H[i]) S.H[i] = floor;
}

export function rough3d(op, models) {
  const { tool, doc, stepover, ramp, climb, allowance } = op, b = region(op, models), warnings = [];
  if (b.x1 - b.x0 < 1 || b.y1 - b.y0 < 1) return { sections: [], warnings: ['The model is outside the material'] };
  const cell = clamp(Math.max(b.x1 - b.x0, b.y1 - b.y0) / 700, tool.d / 24, tool.d / 5), S = surface(models, b, cell);
  fill(S, op, models);
  const T = compensate(S, tool);
  let low = 0, high = -Infinity;
  for (let i = 0; i < T.length; i++) { if (T[i] < low) low = T[i]; if (S.H[i] > high) high = S.H[i]; }
  if (high > 0.01) warnings.push(`The model sticks out ${high.toFixed(1)} mm above the material and will be cut flat`);
  if (-low > op.stock.t) warnings.push('The model is deeper than the material');
  const zs = levels(0, low + allowance, doc), cuts = [];
  if (low + allowance < -0.05) zs.forEach((z, k) => {
    const f = new Float32Array(T.length);
    for (let i = 0; i < f.length; i++) f[i] = T[i] === T[i] ? clamp(z + 1e-4 - T[i] - allowance, -cell, cell) : -cell;
    const polys = contours(f, S.w, S.h).map((p) => p.map((q) => [b.x0 + clamp(q[0], 0, S.w - 1) * cell, b.y0 + clamp(q[1], 0, S.h - 1) * cell])).map((p) => simplifyClosed(p, clamp(cell * 0.6, 0.02, Math.max(0.02, allowance * 0.4)))).filter((p) => p.length > 2); // smooth the grid's stairs, well within the allowance
    if (polys.length) cuts.push(...clearRegion(polys, { z0: k ? zs[k - 1] : 0, z1: z, doc: doc + 1, step: clamp(stepover, 0.05, 0.5) * tool.d, ramp, climb }));
  });
  return { sections: [{ tool, cuts }], warnings };
}

export function finish3d(op, models) {
  const { tool, dir } = op, b = region(op, models), warnings = [];
  if (b.x1 - b.x0 < 1 || b.y1 - b.y0 < 1) return { sections: [], warnings: ['The model is outside the material'] };
  const step = clamp(op.stepover, 0.02, 0.9) * tool.d, target = clamp(Math.max(b.x1 - b.x0, b.y1 - b.y0) / 1400, Math.min(0.06, step), 0.5);
  const m = Math.max(1, Math.ceil(step / target)), cell = step / m, S = surface(models, b, cell);
  fill(S, op, models);
  const T = compensate(S, tool, dir !== 'y' ? m : 0, dir !== 'x' ? m : 0), cuts = [];
  if (dir !== 'y') cuts.push(...raster(T, S, m, false));
  if (dir !== 'x') cuts.push(...raster(T, S, m, true));
  return { sections: [{ tool, cuts }], warnings };
}

function raster(T, S, m, swap) {
  const N = swap ? S.w : S.h, M = swap ? S.h : S.w, at = swap ? (r, i) => T[i * S.w + r] : (r, i) => T[r * S.w + i];
  const xy = swap ? (r, i, z) => [S.x0 + r * S.cell, S.y0 + i * S.cell, z] : (r, i, z) => [S.x0 + i * S.cell, S.y0 + r * S.cell, z];
  const rows = [];
  for (let r = 0; r < N; r += m) rows.push(r);
  if (rows[rows.length - 1] !== N - 1) rows.push(N - 1);
  const spans = rows.map((r) => {
    const out = [];
    let a = -1;
    for (let i = 0; i <= M; i++) {
      const on = i < M && at(r, i) === at(r, i);
      if (on && a < 0) a = i;
      if (!on && a >= 0) { if (i - a > 1) out.push({ a, b: i - 1 }); a = -1; }
    }
    return out;
  });
  const groups = [];
  for (let s = 0; s < rows.length; s++) for (const sp of spans[s]) if (!sp.used) { // follow neighbouring rows as one zigzag
    const pts = [];
    let cur = sp, k = s, fwd = true;
    while (cur) {
      cur.used = true;
      const line = [];
      for (let i = cur.a; i <= cur.b; i++) line.push(xy(rows[k], i, at(rows[k], i)));
      const slim = simplify(line, 0.006);
      if (!fwd) slim.reverse();
      if (pts.length) { // step over at the higher of the two ends, never through the surface
        const p = pts[pts.length - 1], q = slim[0], z = Math.max(p[2], q[2]);
        if (z > p[2] + 1e-6) pts.push([p[0], p[1], z]);
        if (z > q[2] + 1e-6) pts.push([q[0], q[1], z]);
      }
      pts.push(...slim);
      const end = fwd ? cur.b : cur.a, near = Math.max(4, 2 * m);
      const nx = (spans[k + 1] || []).find((q) => !q.used && Math.abs((fwd ? q.b : q.a) - end) <= near);
      cur = nx; k++; fwd = !fwd;
    }
    groups.push([{ pts, top: 0 }]);
  }
  return orderCuts(groups);
}
