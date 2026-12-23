// V-carving along the medial axis, taken from the Voronoi diagram of densely sampled outlines.
// Depth at each point follows the largest circle that fits, so the bit touches both edges and
// climbs into sharp corners exactly like a hand-cut letter.
import Delaunator from '../lib/delaunator.js';
import { perimeter, dist, insideIndex, simplifyClosed, simplify, clamp } from './geom.js';

export function vcarve(region, { tan, tip, rmax, maxZ, whole }) {
  const rings = region.map((p) => simplifyClosed(p, 0.002)).filter((p) => p.length > 2);
  const total = rings.reduce((s, p) => s + perimeter(p), 0), h = clamp(total / 40000, 0.08, 0.6);
  const X = [], ring = [], S = [], per = [], corners = [];
  rings.forEach((p, ri) => {
    const n = p.length;
    let s = 0;
    per.push(perimeter(p));
    for (let i = 0; i < n; i++) {
      const o = p[(i + n - 1) % n], a = p[i], b = p[(i + 1) % n], L = dist(a, b), k = Math.max(1, Math.ceil(L / h));
      const turn = Math.atan2((a[0] - o[0]) * (b[1] - a[1]) - (a[1] - o[1]) * (b[0] - a[0]), (a[0] - o[0]) * (b[0] - a[0]) + (a[1] - o[1]) * (b[1] - a[1]));
      if (turn > 0.45) corners.push(S.length); // convex corner seen from inside the material to remove
      for (let j = 0; j < k; j++) { const t = j / k; X.push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); ring.push(ri); S.push(s + L * t); }
      s += L;
    }
  });
  const D = new Delaunator(Float64Array.from(X)), T = D.triangles, H = D.halfedges, nt = T.length / 3;
  const cx = new Float64Array(nt), cy = new Float64Array(nt), cr = new Float64Array(nt), ok = new Uint8Array(nt), isIn = insideIndex(rings);
  for (let t = 0; t < nt; t++) {
    const a = T[3 * t] * 2, b = T[3 * t + 1] * 2, c = T[3 * t + 2] * 2;
    const dx = X[b] - X[a], dy = X[b + 1] - X[a + 1], ex = X[c] - X[a], ey = X[c + 1] - X[a + 1];
    const bl = dx * dx + dy * dy, cl = ex * ex + ey * ey, d = 0.5 / (dx * ey - dy * ex);
    const x = (ey * bl - dy * cl) * d, y = (dx * cl - ex * bl) * d;
    if (!isFinite(x) || !isFinite(y)) continue;
    cx[t] = X[a] + x; cy[t] = X[a + 1] + y; cr[t] = Math.hypot(x, y);
    ok[t] = isIn(cx[t], cy[t]) ? 1 : 0;
  }
  // graph: node -> neighbours
  const nodes = [], id = new Int32Array(nt).fill(-1), adj = [];
  const node = (x, y, r) => { nodes.push([x, y, r]); adj.push([]); return nodes.length - 1; };
  const link = (a, b) => { if (a !== b) { adj[a].push(b); adj[b].push(a); } };
  const tri = (t) => (id[t] >= 0 ? id[t] : (id[t] = node(cx[t], cy[t], cr[t])));
  for (let e = 0; e < H.length; e++) {
    const f = H[e];
    if (f < e) continue;
    const t = Math.floor(e / 3), u = Math.floor(f / 3);
    if (!ok[t] || !ok[u]) continue;
    const p = T[e], q = T[e % 3 === 2 ? e - 2 : e + 1];
    if (ring[p] === ring[q]) { // neighbours along a smooth outline make spurs; real features double back
      let along = Math.abs(S[p] - S[q]);
      along = Math.min(along, per[ring[p]] - along);
      if (along < 1.06 * Math.hypot(X[2 * p] - X[2 * q], X[2 * p + 1] - X[2 * q + 1])) continue;
    }
    link(tri(t), tri(u));
  }
  // extend the axis into each sharp corner, up to the surface
  const around = new Map(corners.map((c) => [c, -1]));
  for (let e = 0; e < T.length; e++) {
    const best = around.get(T[e]);
    if (best === undefined) continue;
    const t = Math.floor(e / 3);
    if (ok[t] && id[t] >= 0 && (best < 0 || cr[t] < cr[best])) around.set(T[e], t);
  }
  for (const [c, t] of around) if (t >= 0) link(node(X[2 * c], X[2 * c + 1], 0), id[t]);

  // walk the graph into long chains, going straight on at junctions
  const chains = [], used = new Set(), key = (a, b) => (a < b ? a * 4194304 + b : b * 4194304 + a);
  const next = (a, from) => {
    let best = -1, bs = -2;
    for (const b of adj[a]) if (!used.has(key(a, b))) {
      let s = 0;
      if (from >= 0) {
        const ux = nodes[a][0] - nodes[from][0], uy = nodes[a][1] - nodes[from][1], vx = nodes[b][0] - nodes[a][0], vy = nodes[b][1] - nodes[a][1];
        s = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
      }
      if (s > bs) { bs = s; best = b; }
    }
    return best;
  };
  // Short branches into corners are cut out and back from the main line: quicker than lifting for each one.
  const spurs = new Map(), SPUR = 12;
  for (let i = 0; i < nodes.length; i++) if (adj[i].length === 1) {
    const path = [i];
    let from = -1, a = i, len = 0;
    while (path.length === 1 || adj[a].length === 2) {
      const b = adj[a].find((q) => q !== from);
      if (b === undefined) break;
      len += dist(nodes[a], nodes[b]); from = a; a = b; path.push(a);
      if (len > SPUR) break;
    }
    if (len > SPUR || adj[a].length < 3) continue;
    for (let k = 1; k < path.length; k++) used.add(key(path[k - 1], path[k]));
    if (!spurs.has(a)) spurs.set(a, []);
    spurs.get(a).push(path);
  }
  const trace = (a) => {
    const c = [], visit = (n) => {
      c.push(n);
      for (const s of spurs.get(n) || []) { for (let k = s.length - 2; k >= 0; k--) c.push(s[k]); for (let k = 1; k < s.length; k++) c.push(s[k]); }
      spurs.delete(n);
    };
    visit(a);
    let from = -1;
    for (let b = next(a, -1); b >= 0; b = next(a, from)) { used.add(key(a, b)); visit(b); from = a; a = b; }
    if (c.length > 1) chains.push(c);
  };
  const free = (i) => adj[i].reduce((n, b) => n + (used.has(key(i, b)) ? 0 : 1), 0);
  for (let i = 0; i < nodes.length; i++) if (adj[i].length !== 2 && free(i) % 2) trace(i); // ends first, then what is left
  for (let i = 0; i < nodes.length; i++) if (adj[i].length > 2) while (free(i)) trace(i);
  for (let i = 0; i < nodes.length; i++) while (free(i)) trace(i);
  for (const n of [...spurs.keys()]) if (spurs.has(n)) trace(n);

  // depth, and the cut-off where the shape is wider than the bit may reach
  const out = [], ridge = []; // ridge: centre line of the flat floor, where clearing loops meet
  let reached = 0;
  const zOf = (r) => -clamp((r - tip) / tan, 0, maxZ);
  // `whole`: keep lines in one piece across wide spots, running along the flat floor there
  if (whole) for (const c of chains) out.push(simplify(c.map((i) => [nodes[i][0], nodes[i][1], zOf(Math.min(nodes[i][2], rmax))]), 0.004));
  else for (const c of chains) {
    let run = [], mid = [];
    const flushMid = () => { if (mid.length > 1) ridge.push(simplify(mid, 0.01)); mid = []; };
    const flush = () => { if (run.length > 1) out.push(simplify(run, 0.004)); run = []; };
    for (let i = 0; i < c.length; i++) {
      const p = nodes[c[i]], q = i ? nodes[c[i - 1]] : null, isInR = p[2] <= rmax + 1e-6;
      if (q && isInR !== q[2] <= rmax + 1e-6) {
        const t = (rmax - q[2]) / (p[2] - q[2]);
        run.push([q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t, -maxZ]);
        if (!isInR) flush();
      }
      if (isInR) { run.push([p[0], p[1], zOf(p[2])]); flushMid(); } else mid.push([p[0], p[1]]);
    }
    flush(); flushMid();
  }
  // along the edge of any flat floor the bit follows the outline at constant depth
  if (isFinite(rmax)) out.push(...edgeLoops(region, rmax, maxZ));
  for (const c of out) for (const p of c) reached = Math.max(reached, -p[2]);
  return { chains: out, reached, ridge };
}
import { offset } from './geom.js';
function edgeLoops(region, r, z) {
  return offset(region, -r).map((p) => { const c = simplifyClosed(p, 0.004); return c.concat([c[0]]).map((q) => [q[0], q[1], -z]); });
}
