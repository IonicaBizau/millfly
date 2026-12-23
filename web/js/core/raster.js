// Grid helpers: marching squares and exact Euclidean distance transform.

/** Closed contours of field >= 0. Field is row-major w*h; coordinates are in cells. Values outside count as below. */
export function contours(f, w, h) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : f[y * w + x]);
  const segs = new Map(), W = w + 3; // edge id -> next edge id. Edge ids: 2*(y*W+x) horizontal, +1 vertical
  const hE = (x, y) => 2 * ((y + 1) * W + x + 1), vE = (x, y) => hE(x, y) + 1;
  for (let y = -1; y < h; y++) for (let x = -1; x < w; x++) {
    const a = at(x, y), b = at(x + 1, y), c = at(x + 1, y + 1), d = at(x, y + 1);
    const k = (a >= 0 ? 1 : 0) | (b >= 0 ? 2 : 0) | (c >= 0 ? 4 : 0) | (d >= 0 ? 8 : 0);
    if (k === 0 || k === 15) continue;
    const B = hE(x, y), R = vE(x + 1, y), Tt = hE(x, y + 1), L = vE(x, y); // inside stays on the left
    const s = (p, q) => segs.set(p, q);
    switch (k) {
      case 1: s(B, L); break; case 2: s(R, B); break; case 3: s(R, L); break; case 4: s(Tt, R); break;
      case 6: s(Tt, B); break; case 7: s(Tt, L); break; case 8: s(L, Tt); break; case 9: s(B, Tt); break;
      case 11: s(R, Tt); break; case 12: s(L, R); break; case 13: s(B, R); break; case 14: s(L, B); break;
      case 5: if (a + b + c + d >= 0) { s(B, R); s(Tt, L); } else { s(B, L); s(Tt, R); } break;
      case 10: if (a + b + c + d >= 0) { s(L, B); s(R, Tt); } else { s(L, Tt); s(R, B); } break;
    }
  }
  const pt = (e) => {
    const v = e & 1, i = (e - v) / 2, x = (i % W) - 1, y = Math.floor(i / W) - 1;
    const p = at(x, y), q = v ? at(x, y + 1) : at(x + 1, y), t = p === q ? 0.5 : p / (p - q);
    return v ? [x, y + t] : [x + t, y];
  };
  const out = [];
  while (segs.size) {
    const start = segs.keys().next().value, poly = [];
    let e = start;
    while (segs.has(e)) { const n = segs.get(e); segs.delete(e); poly.push(pt(e)); e = n; }
    if (poly.length > 2) out.push(poly);
  }
  return out;
}

/** Distance (in cells) from every set cell to the nearest clear cell. Felzenszwalb & Huttenlocher. */
export function edt(mask, w, h) {
  const INF = 1e12, g = new Float64Array(w * h), n = Math.max(w, h);
  const f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let i = 0; i < g.length; i++) g[i] = mask[i] ? INF : 0;
  const line = (off, st, len) => {
    for (let i = 0; i < len; i++) f[i] = g[off + i * st];
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s;
      do { const p = v[k]; s = (f[q] + q * q - (f[p] + p * p)) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0);
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; g[off + q * st] = (q - v[k]) ** 2 + f[v[k]]; }
  };
  for (let x = 0; x < w; x++) line(x, w, h);
  for (let y = 0; y < h; y++) line(y * w, 1, w);
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = Math.sqrt(Math.min(g[i], (w + h) ** 2));
  return out;
}
