// 2.5D strategies. Input shapes are flattened world-space polys; output is a list of sections
// { tool, cuts }, where a cut is one continuous motion:
//   { pts: [[x, y, z, rapid?], ...], top }  top = height the tool may drop to at rapid before feeding.
import { offset, union, diff, intersect, parts, area, perimeter, bounds, dist, nearest, startAt, simplifyClosed,
  simplify, clipLines, inside, pointInPoly, clamp } from './geom.js';
import { vcarve } from './vcarve.js';

export const TOL = 0.004; // geometric tolerance for toolpath simplification, mm
const DEG = Math.PI / 180;

/** Radius of the cutter at height h above its tip. */
export function radiusAt(tool, h) {
  const r = tool.d / 2;
  if (tool.kind === 'v') return Math.min(r, (tool.tip || 0) / 2 + h * Math.tan((tool.angle / 2) * DEG));
  if (tool.kind === 'ball') return h >= r ? r : Math.sqrt(Math.max(0, 2 * r * h - h * h));
  return r;
}
/** Height of the cutter surface above its tip at radius q (for simulation and 3D compensation). */
export function profileAt(tool, q) {
  const r = tool.d / 2;
  if (tool.kind === 'v') return Math.max(0, q - (tool.tip || 0) / 2) / Math.tan((tool.angle / 2) * DEG);
  if (tool.kind === 'ball') return r - Math.sqrt(Math.max(0, r * r - q * q));
  return 0;
}

export function levels(from, to, doc) {
  const n = Math.max(1, Math.ceil((from - to) / Math.max(0.01, doc) - 1e-6)), out = [];
  for (let i = 1; i <= n; i++) out.push(from + ((to - from) * i) / n);
  return out;
}

// ---------- walking a closed ring while changing height ----------
function walk(ring, bps, tabs) {
  const n = ring.length, cum = [0];
  for (let i = 0; i < n; i++) cum.push(cum[i] + dist(ring[i], ring[(i + 1) % n]));
  const P = cum[n], S = bps[bps.length - 1][0], ev = [];
  for (let l = 0; l * P <= S + 1e-9; l++) for (let i = 0; i < n; i++) if (cum[i] + l * P <= S) ev.push(cum[i] + l * P);
  for (const b of bps) ev.push(b[0]);
  if (tabs) for (let l = 0; l * P <= S; l++) for (const c of tabs.at)
    for (const e of [-tabs.hw - tabs.h, -tabs.hw, tabs.hw, tabs.hw + tabs.h]) {
      const s = (((c + e) % P) + P) % P + l * P;
      if (s <= S) ev.push(s);
    }
  ev.sort((a, b) => a - b);
  const pts = [];
  let bi = 0, last = -1;
  for (const s of ev) {
    if (s - last < 1e-7) continue;
    last = s;
    while (bi < bps.length - 2 && bps[bi + 1][0] < s) bi++;
    const [s0, z0] = bps[bi], [s1, z1] = bps[bi + 1];
    let z = s1 > s0 ? z0 + ((z1 - z0) * clamp((s - s0) / (s1 - s0), 0, 1)) : z1;
    const m = s % P;
    if (tabs) for (const c of tabs.at) {
      let d = Math.abs(m - c); d = Math.min(d, P - d);
      if (d < tabs.hw + tabs.h) z = Math.max(z, tabs.top - Math.max(0, d - tabs.hw));
    }
    let lo = 0, hi = n; // binary search for the edge that holds m
    while (hi - lo > 1) { const k = (lo + hi) >> 1; if (cum[k] <= m + 1e-9) lo = k; else hi = k; }
    const a = ring[lo], b = ring[(lo + 1) % n], L = cum[lo + 1] - cum[lo], t = L ? clamp((m - cum[lo]) / L, 0, 1) : 0;
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z]);
  }
  return pts;
}

/**
 * Cut a ring down to depth as one continuous helix: every lap ramps down a little and carries on, so the
 * chip load never exceeds one depth-of-cut and the tool never plunges or retracts. Ends with one level lap.
 */
export function helixRing(ring, z0, z1, doc, rampDeg, tabs) {
  const P = perimeter(ring), slope = Math.tan(clamp(rampDeg, 0.5, 60) * DEG);
  if (P < 0.5) { // hardly wider than the bit: straight down, then once around, at every level
    const p = [[ring[0][0], ring[0][1], z0]];
    for (const z of levels(z0, z1, doc)) for (const q of [...ring, ring[0]]) p.push([q[0], q[1], z]);
    return p;
  }
  const bps = [[0, z0]];
  let s = 0, z = z0;
  for (const lv of levels(z0, z1, doc)) {
    const start = s, run = Math.min((z - lv) / slope, P * 60);
    s += run; z = lv;
    bps.push([s, z]);
    if (lv > z1 + 1e-9 && s < start + P) { s = start + P; bps.push([s, z]); }
  }
  bps.push([s + P, z1]);
  return walk(ring, bps, tabs);
}

function placeTabs(ring, count, width, height, floor, toolD) {
  const P = perimeter(ring), hw = (width + toolD) / 2, foot = 2 * (hw + height);
  count = Math.min(count, Math.floor(P / (foot * 1.5)));
  if (count < 1 || height <= 0) return null;
  const corners = [];
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[(i + ring.length - 1) % ring.length], b = ring[i], c = ring[(i + 1) % ring.length];
    const t = Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]),
      (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])));
    if (t > 0.35) corners.push(s);
    s += dist(b, c);
  }
  const step = P / count;
  let best = 0, score = -1;
  for (let k = 0; k < 36; k++) { // slide the whole set to stay as far from corners as possible
    const o = (step * k) / 36;
    let m = Infinity;
    for (let i = 0; i < count; i++) for (const c of corners) {
      let d = Math.abs(o + i * step - c); d = Math.min(d, P - d); m = Math.min(m, d);
    }
    if (m > score + 1e-6) { score = m; best = o; }
  }
  return { at: Array.from({ length: count }, (_, i) => (best + i * step) % P), hw, h: height, top: floor + height };
}

/** Push the tool into sharp inside corners so square parts fit. */
export function dogbone(ring, r) {
  const out = [], n = ring.length;
  for (let i = 0; i < n; i++) {
    const p = ring[(i + n - 1) % n], v = ring[i], q = ring[(i + 1) % n], la = dist(p, v), lb = dist(v, q);
    out.push(v);
    if (la < 1e-6 || lb < 1e-6) continue;
    const a = [(p[0] - v[0]) / la, (p[1] - v[1]) / la], b = [(q[0] - v[0]) / lb, (q[1] - v[1]) / lb];
    const bx = a[0] + b[0], by = a[1] + b[1], bl = Math.hypot(bx, by), half = Math.acos(clamp(a[0] * b[0] + a[1] * b[1], -1, 1)) / 2;
    if (half > 75 * DEG || half < 10 * DEG || bl < 1e-6) continue;
    const d = r / Math.sin(half) - r;
    out.push([v[0] - (bx / bl) * d, v[1] - (by / bl) * d], v);
  }
  return out;
}

const longestMid = (ring) => {
  let L = 0, m = ring[0];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], d = dist(a, b);
    if (d > L) { L = d; m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
  }
  return m;
};

// ---------- ordering ----------
/** Nearest-neighbour tour improved with 2-opt/or-opt style moves. Items need .a (start) and .b (end). */
export function tour(items, from = [0, 0]) {
  const left = items.slice(), out = [];
  let p = from;
  while (left.length) {
    let bi = 0, bd = Infinity;
    for (let i = 0; i < left.length; i++) { const d = dist(p, left[i].a); if (d < bd) { bd = d; bi = i; } }
    const it = left.splice(bi, 1)[0];
    out.push(it); p = it.b;
  }
  if (out.length > 3 && out.length < 500) { // or-opt: move single items where they shorten the trip
    const A = (i) => out[i].a, B = (i) => (i < 0 ? from : out[i].b);
    for (let pass = 0, moved = true; moved && pass < 6; pass++) {
      moved = false;
      for (let i = 0; i < out.length; i++) {
        const nxt = i + 1 < out.length;
        const gain = dist(B(i - 1), A(i)) + (nxt ? dist(B(i), A(i + 1)) - dist(B(i - 1), A(i + 1)) : 0);
        let bj = -1, bg = 1e-6;
        for (let j = -1; j < out.length; j++) {
          if (j === i || j === i - 1) continue;
          const cost = dist(B(j), A(i)) + (j + 1 < out.length ? dist(B(i), A(j + 1)) - dist(B(j), A(j + 1)) : 0);
          if (gain - cost > bg) { bg = gain - cost; bj = j; }
        }
        if (bg > 1e-6) { const it = out.splice(i, 1)[0]; out.splice(bj < i ? bj + 1 : bj, 0, it); moved = true; }
      }
    }
  }
  return out;
}
const asItem = (cuts) => ({ cuts, a: cuts[0].pts[0], b: cuts[cuts.length - 1].pts.slice(-1)[0] });
export const orderCuts = (groups, from) => tour(groups.filter((g) => g.length).map(asItem), from).flatMap((t) => t.cuts);

// ---------- profile ----------
function profile(op, shapes) {
  const { tool, side, depth, doc, ramp, climb, tabs, tabCount, tabWidth, tabHeight, allowance, dogbones, stock } = op;
  const r = tool.kind === 'v' ? radiusAt(tool, depth) : tool.d / 2, z1 = -depth, warnings = [];
  const closed = shapes.flatMap((s) => s.closed), open = shapes.flatMap((s) => s.open);
  let rings = [], rough = null; const held = []; // tabs placed on each outline that leaves a loose piece
  if (side === 'on') rings = closed;
  else {
    const region = union(closed), sg = side === 'outside' ? 1 : -1;
    rings = offset(region, sg * r);
    if (allowance > 0) rough = offset(region, sg * (r + allowance));
    if (side === 'inside') {
      const lost = parts(region).filter((p) => !offset(p, -r).length).length;
      if (lost) warnings.push(`${lost} shape${lost > 1 ? 's are' : ' is'} too small for the ${tool.name}`);
    }
    if (dogbones) rings = rings.map((q) => dogbone(simplifyClosed(q, TOL), r));
  }
  const flip = side === 'outside' ? climb : !climb;
  const dir = (q) => (side !== 'on' && flip ? q.slice().reverse() : q);
  const cutRing = (ring) => {
    let q = dir(dogbones ? ring : simplifyClosed(ring, TOL));
    const m = longestMid(q);
    if (!dogbones || side === 'on') q = startAt(q, m[0], m[1]);
    const tb = tabs && depth > stock.t - tabHeight ? placeTabs(q, tabCount, tabWidth, Math.min(tabHeight + Math.max(0, depth - stock.t), depth), z1, tool.d) : null;
    if (tabs && depth > stock.t - tabHeight && (side !== 'inside' || offset([ring], -r).length)) { // an opening as small as the bit leaves nothing to hold
      held.push(tb ? tb.at.length : 0);
      if (!tb) warnings.push('Some outlines are too short for tabs, so those pieces come loose. Hold them with tape');
    }
    if (rough) {
      const near = rough.slice().sort((a, b) => nearest(a, m[0], m[1]).d - nearest(b, m[0], m[1]).d)[0];
      if (near && nearest(near, q[0][0], q[0][1]).d < allowance * 3 + 0.05) {
        const rr = startAt(dir(simplifyClosed(near, TOL)), q[0][0], q[0][1]);
        const rt = tb ? { ...tb, at: tb.at.map((s) => (s * perimeter(rr)) / perimeter(q)) } : null;
        const a = helixRing(rr, 0, z1, doc, ramp, rt);
        // Finishing lap at full depth, overlapping its start so no witness mark is left. It begins beside the spot
        // where the roughing ended: a longer way across would go through the part.
        const e = a[a.length - 1], P = perimeter(q), n = nearest(q, e[0], e[1]), fq = startAt(q, e[0], e[1]);
        let s0 = dist(q[n.i], n.p); for (let i = 0; i < n.i; i++) s0 += dist(q[i], q[i + 1]);
        const lap = walk(fq, [[0, z1], [P + Math.min(2, P * 0.1), z1]], tb && { ...tb, at: tb.at.map((s) => (s - s0 + P) % P) });
        const lift = a[a.length - 1][2], z = Math.max(lift, lap[0][2]);
        if (z > lap[0][2]) lap.unshift([lap[0][0], lap[0][1], z]);
        return [{ pts: a.concat(lap), top: 0 }];
      }
    }
    return [{ pts: helixRing(q, 0, z1, doc, ramp, tb), top: 0 }];
  };
  // holes and inner parts first, so a part never comes loose before it is finished
  const nest = rings.map((q) => rings.reduce((k, o) => k + (o !== q && Math.abs(area(o)) > Math.abs(area(q)) && pointInPoly(q[0][0], q[0][1], o) ? 1 : 0), 0));
  let cuts = [], pos = [0, 0];
  const add = (groups) => { const o = orderCuts(groups, pos); if (o.length) { cuts = cuts.concat(o); pos = o[o.length - 1].pts.slice(-1)[0]; } };
  if (open.length) add(open.map((l) => [zigzagLine(simplify(l, TOL), z1, doc, ramp)]));
  for (let k = Math.max(0, ...nest); k >= 0; k--) add(rings.filter((_, i) => nest[i] === k).map(cutRing));
  if (side === 'outside' && closed.length) {
    const thin = parts(union(closed)).filter((p) => { const b = bounds(p); return Math.min(b.x1 - b.x0, b.y1 - b.y0) < tool.d; }).length;
    if (thin) warnings.push(`${thin} part${thin > 1 ? 's are' : ' is'} narrower than the ${tool.name} and may break or be thrown. Use a thinner bit if you can`);
  }
  return { sections: [{ tool, cuts }], warnings, tabs: held };
}

/** Open line: ramp down while going back and forth. */
function zigzagLine(line, z1, doc, rampDeg) {
  const L = perimeter(line, false), slope = Math.tan(clamp(rampDeg, 0.5, 60) * DEG), pts = [[line[0][0], line[0][1], 0]];
  let fwd = true, z = 0;
  const run = (dz) => { // one traverse, descending by dz over the start of it
    const p = fwd ? line : line.slice().reverse(), R = Math.min(L, dz / slope || 0);
    let s = 0, z0 = z;
    for (let i = 1; i < p.length; i++) {
      const d = dist(p[i - 1], p[i]);
      if (s < R && s + d > R) { const t = (R - s) / d; pts.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t, z0 - dz]); }
      s += d;
      pts.push([p[i][0], p[i][1], z0 - (R > 0 ? dz * Math.min(1, s / R) : dz)]);
    }
    z -= dz; fwd = !fwd;
  };
  if (L < 0.5) { pts.push([line[0][0], line[0][1], z1]); return { pts, top: 0 }; }
  for (const lv of levels(0, z1, doc)) {
    const maxDrop = L * slope;
    while (z - lv > maxDrop + 1e-9) run(maxDrop);
    if (z - lv > 1e-9) run(z - lv);
  }
  run(0); // clear the wedge left by the last ramp
  return { pts, top: 0 };
}

// ---------- pocket ----------
/**
 * Clear every point reachable by the tool centre. `centre` is the region the centre may occupy.
 * Loops run from the middle outwards; each is entered from the one already cut.
 */
export function clearRegion(centre, { z0 = 0, z1, doc, step, ramp, climb, finish }) {
  const groups = [];
  for (const part of parts(centre)) {
    const rings = [];
    for (let k = 0, lv = part, prev = []; lv.length && k < 5000; k++, lv = offset(part, -k * step)) {
      const cur = lv.map((q) => ({ q: climb ? simplifyClosed(q, TOL) : simplifyClosed(q, TOL).reverse(), kids: [], done: 0 })).filter((x) => x.q.length > 2);
      for (const c of cur) {
        let best = null, bd = step * 3;
        for (const p of prev) { const d = nearest(p.q, c.q[0][0], c.q[0][1]).d; if (d < bd) { bd = d; best = p; } }
        c.parent = best;
        if (best) best.kids.push(c);
      }
      rings.push(...cur); prev = cur;
    }
    if (!rings.length) continue;
    const cuts = [];
    let zPrev = z0, pos = null;
    for (const z of levels(z0, z1, doc)) {
      const todo = new Set(rings);
      for (const r of rings) r.done = 0;
      let cur = null;
      while (todo.size) {
        let best = null, bd = Infinity;
        for (const r of todo) {
          if (r.kids.some((k) => !k.done)) continue;
          const d = pos ? nearest(r.q, pos[0], pos[1]).d - (cur && cur.parent === r ? 1e6 : 0) : -r.kids.length;
          if (d < bd) { bd = d; best = r; }
        }
        const r = best;
        todo.delete(r);
        const direct = cur && pos && r.kids.length && cur.pts && (() => {
          const c = nearest(r.q, pos[0], pos[1]);
          return c.d < step * 1.7 + 0.01 && inside((pos[0] + c.p[0]) / 2, (pos[1] + c.p[1]) / 2, part);
        })();
        if (direct) {
          const q = startAt(r.q, pos[0], pos[1]);
          for (const p of q) cur.pts.push([p[0], p[1], z]);
          cur.pts.push([q[0][0], q[0][1], z]);
          pos = q[0];
          r.pts = cur.pts;
        } else if (r.kids.length) { // drop into the cleared loop next door, then step across
          const k = r.kids[0], a = k.q[0], q = startAt(r.q, a[0], a[1]);
          r.pts = [[a[0], a[1], z], ...q.map((p) => [p[0], p[1], z]), [q[0][0], q[0][1], z]];
          cuts.push({ pts: r.pts, top: z + 0.2 });
          pos = q[0];
        } else {
          const q = pos ? startAt(r.q, pos[0], pos[1]) : r.q;
          r.pts = helixRing(q, zPrev, z, doc, ramp);
          cuts.push({ pts: r.pts, top: zPrev });
          pos = r.pts[r.pts.length - 1];
        }
        r.done = 1; cur = r;
      }
      zPrev = z;
    }
    if (finish) for (const f of finish(part)) cuts.push(f);
    groups.push(cuts);
  }
  return orderCuts(groups);
}

function pocketRegion(region, op, warnings) {
  const { tool, depth, doc, stepover, ramp, climb, allowance, clearTool, clear } = op;
  const r = tool.d / 2, z1 = -depth, step = clamp(stepover, 0.02, 0.5) * tool.d, sections = [];
  const wall = offset(region, -r);
  const lost = parts(region).filter((p) => !offset(p, -r).length).length;
  if (lost) warnings.push(`${lost} area${lost > 1 ? 's are' : ' is'} narrower than the ${tool.name}`);
  /** Last lap along the wall. It comes in from the cleared middle `part`, never down onto the material left at the wall. */
  const finishPass = (list, part) => list.map((q) => {
    const c = simplifyClosed(q, TOL), gap = (p) => part.reduce((b, k) => { const n = nearest(k, p[0], p[1]); return n.d < b.d ? n : b; }, { d: Infinity }), far = allowance * 3 + 0.05;
    let m = longestMid(c); if (gap(m).d > allowance * 1.5) m = c.reduce((b, p, i) => { const o = c[(i + 1) % c.length], h = [(p[0] + o[0]) / 2, (p[1] + o[1]) / 2]; return [p, h].reduce((x, y) => (gap(y).d < gap(x).d ? y : x), b); }, m);
    const s = startAt(climb ? c : c.reverse(), m[0], m[1]), P = perimeter(s), from = gap(s[0]).p, pts = [];
    const zs = s.some((p) => gap(p).d > far) ? levels(0, z1, doc) : [z1]; // narrow spots were not cleared before: take them in layers
    for (const z of zs) pts.push([from[0], from[1], z], ...walk(s, [[0, z], [P + Math.min(2, P * 0.1), z]]), [from[0], from[1], z]);
    return { pts, top: zs.length > 1 ? 0 : z1 + 0.5 };
  });
  if (clearTool && clearTool.d > tool.d * 1.05) {
    const R = clearTool.d / 2, big = offset(region, -(R + allowance));
    if (big.length) {
      sections.push({ tool: clearTool, cuts: clearRegion(big, { z1, doc: clear.doc, step: clamp(clear.stepover, 0.05, 0.5) * clearTool.d, ramp, climb }) });
      const left = offset(diff(region, offset(big, R + 1e-3)), 0.02);      // material the big tool could not reach
      const reach = offset(left, r), lines = [];                            // follow only loops that touch it
      for (let k = 0, lv = wall; lv.length && k < 5000; k++, lv = offset(wall, -k * step)) {
        const before = lines.length;
        for (const q of lv) {
          const c = simplifyClosed(climb ? q : q.slice().reverse(), TOL), l = c.concat([c[0]]);
          const got = clipLines([l], reach);
          if (got.length === 2) { // rejoin the piece that was split at the loop's seam
            const [a, b] = got, end = (p) => p[p.length - 1];
            if (dist(end(a), b[0]) < 1e-3) got.splice(0, 2, a.concat(b.slice(1)));
            else if (dist(end(b), a[0]) < 1e-3) got.splice(0, 2, b.concat(a.slice(1)));
          }
          lines.push(...got);
        }
        if (lines.length === before && k > 1) break;
      }
      const cuts = [];
      let prev = 0;
      const lvls = levels(0, z1, doc);
      for (const l of lines) if (perimeter(l, false) > 0.02) {
        const one = [];
        prev = 0;
        for (const z of lvls) {
          const p = one.length % 2 ? l.slice().reverse() : l; // alternate direction so there is no travel between layers
          if (one.length) one.push(...p.map((q) => [q[0], q[1], z])); else one.push(...p.map((q) => [q[0], q[1], z]));
          prev = z;
        }
        cuts.push([{ pts: one, top: 0 }]);
      }
      sections.push({ tool, cuts: orderCuts(cuts) });
      return sections;
    }
  }
  // places too narrow for a separate finishing pass are cut to size at once
  const tight = [], roomy = []; if (allowance > 0) for (const p of parts(wall)) (offset(p, -allowance).length ? roomy : tight).push(...p); else tight.push(...wall);
  const opt = { z1, doc, step, ramp, climb }, cuts = [];
  if (roomy.length) for (const w of parts(roomy)) {
    const done = new Set(), centre = offset(w, -allowance);
    cuts.push(clearRegion(centre, { ...opt, finish: (part) => finishPass(w.filter((q) => !done.has(q) && part.some((p) => q.some((v) => nearest(p, v[0], v[1]).d < allowance * 3 + 0.05)) && done.add(q)), part) }));
  }
  if (tight.length) cuts.push(clearRegion(tight, opt));
  sections.push({ tool, cuts: orderCuts(cuts) });
  if (!lost && !sections.some((s) => s.cuts.length)) warnings.push(`This is too narrow for the ${tool.name}`);
  return sections;
}

function pocket(op, shapes) {
  const warnings = [], region = union(shapes.flatMap((s) => s.closed));
  return { sections: region.length ? pocketRegion(region, op, warnings) : [], warnings };
}

// ---------- v-carve ----------
function vcarveOp(op, shapes) {
  const warnings = [], region = union(shapes.flatMap((s) => s.closed));
  if (!region.length) return { sections: [], warnings };
  const { tool, depth, doc, clearTool, clear, stepover } = op, tan = Math.tan((tool.angle / 2) * DEG), tip = (tool.tip || 0) / 2;
  const maxZ = Math.min(depth || Infinity, (tool.d / 2 - tip) / tan), rmax = tip + maxZ * tan;
  const floor = offset(region, -rmax), rest = !!clearTool && offset(floor, -clearTool.d / 2).length > 0;
  const { chains, reached, ridge } = vcarve(region, { tan, tip, rmax, maxZ, whole: !rest });
  if (depth && maxZ < depth - 1e-6) warnings.push(`Depth is limited to ${maxZ.toFixed(1)} mm by the bit's diameter`);
  const sections = [], v = [];
  if (floor.length) { // letters wider than the bit can span: flat bottom
    if (rest) {
      sections.push({ tool: clearTool, cuts: clearRegion(offset(floor, -clearTool.d / 2), { z1: -maxZ, doc: clear.doc, step: clamp(clear.stepover, 0.05, 0.5) * clearTool.d, ramp: op.ramp, climb: op.climb }) });
      const left = offset(diff(floor, offset(offset(floor, -clearTool.d / 2), clearTool.d / 2 + 1e-3)), 0.02), step = Math.max(0.1, stepover * tool.d);
      const lines = [];
      for (let k = 1, lv = offset(floor, -step); lv.length && k < 4000; k++, lv = offset(floor, -k * step)) {
        const got = clipLines(lv.map((q) => { const c = simplifyClosed(q, TOL); return c.concat([c[0]]); }), left);
        if (!got.length) break;
        lines.push(...got);
      }
      lines.push(...clipLines(ridge, left));
      v.push(...lines.map((l) => [{ pts: levels(0, -maxZ, doc).flatMap((z, i) => (i % 2 ? l.slice().reverse() : l).map((p) => [p[0], p[1], z])), top: 0 }]));
    } else {
      v.push(clearRegion(offset(floor, -Math.max(0.1, stepover * tool.d)), { z1: -maxZ, doc, step: Math.max(0.1, stepover * tool.d), ramp: op.ramp, climb: op.climb }));
    }
  }
  const passes = levels(0, -Math.max(0.01, reached), doc);
  passes.forEach((z, i) => {
    const above = i ? passes[i - 1] : 0, runs = [];
    for (const ch of chains) {
      let run = null;
      for (let j = 0; j < ch.length; j++) { // skip parts already finished by the pass before
        const need = ch[j][2] < above - 1e-6 || (j + 1 < ch.length && ch[j + 1][2] < above - 1e-6) || i === 0;
        if (need || (run && ch[j - 1][2] < above - 1e-6)) { (run = run || []).push([ch[j][0], ch[j][1], Math.max(ch[j][2], z)]); }
        else if (run) { runs.push(run); run = null; }
      }
      if (run && run.length > 1) runs.push(run);
    }
    v.push(joinRuns(runs, above));
  });
  sections.push({ tool, cuts: v.flatMap((g, i) => (i === 0 && i < v.length - passes.length ? orderCuts(v.slice(0, v.length - passes.length)) : i < v.length - passes.length ? [] : g)) });
  return { sections, warnings };
}

/** Chain runs that share an end point without lifting; order the rest by proximity. Runs may be reversed. */
function joinRuns(runs, top) {
  const left = runs.map((pts) => ({ pts: simplify(pts, TOL) })), cuts = [], cell = 2, grid = new Map();
  const key = (p) => Math.floor(p[0] / cell) + ',' + Math.floor(p[1] / cell);
  const put = (r, p, e) => { const k = key(p); let g = grid.get(k); if (!g) grid.set(k, (g = [])); g.push([r, p, e]); };
  for (const r of left) { put(r, r.pts[0], 0); put(r, r.pts[r.pts.length - 1], 1); }
  const find = (p) => { // expanding ring search over the grid
    const cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell);
    let best = null, bd = Infinity;
    for (let R = 0; R < 60; R++) {
      if (best && bd < (R - 1) * cell) break;
      for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j += Math.abs(i) === R ? 1 : 2 * R || 1) {
        const g = grid.get(cx + i + ',' + (cy + j));
        if (g) for (const it of g) if (!it[0].used) { const d = dist(p, it[1]); if (d < bd) { bd = d; best = it; } }
      }
    }
    if (!best) for (const r of left) if (!r.used) for (const e of [0, 1]) { const q = e ? r.pts[r.pts.length - 1] : r.pts[0], d = dist(p, q); if (d < bd) { bd = d; best = [r, q, e]; } }
    return best && { r: best[0], e: best[2], d: bd };
  };
  let pos = [0, 0], cur = null;
  for (let n = 0; n < left.length; n++) {
    const f = find(pos);
    if (!f) break;
    f.r.used = true;
    const pts = f.e ? f.r.pts.slice().reverse() : f.r.pts;
    if (cur && f.d < 0.02 && Math.abs(cur.pts[cur.pts.length - 1][2] - pts[0][2]) < 0.1) cur.pts.push(...pts.slice(1));
    else { cur = { pts: pts.slice(), top: Math.min(0, Math.max(top, pts[0][2])) }; cuts.push(cur); } // a groove may start shallower than the pass before
    pos = pts[pts.length - 1];
  }
  return cuts;
}

// ---------- drill ----------
function drill(op, shapes) {
  const { tool, depth, doc } = op, seen = [], cuts = [];
  for (const s of shapes) for (const p of s.closed.concat(s.open)) {
    const b = bounds([p]), c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
    if (seen.some((q) => dist(q, c) < 0.01)) continue; // concentric shapes make one hole
    seen.push(c);
    const pts = [[c[0], c[1], 0]];
    let prev = 0;
    for (const z of levels(0, -depth, doc)) {
      if (prev < 0) pts.push([c[0], c[1], 1, 1], [c[0], c[1], prev + 0.3, 1]); // clear chips, go back at rapid
      pts.push([c[0], c[1], z]);
      prev = z;
    }
    cuts.push([{ pts, top: 0 }]);
  }
  return { sections: [{ tool, cuts: orderCuts(cuts) }], warnings: [] };
}

// ---------- surfacing ----------
/** Level a rectangle, edges included: back and forth in one unbroken cut, sinking along the first row of each layer. */
function surfacing(op, shapes) {
  const { tool, depth, doc, stepover, dir } = op, cuts = [], r = tool.d / 2;
  for (const s of shapes) {
    const b = bounds(s.closed); if (!b) continue;
    const [u0, u1, v0, v1] = dir === 'y' ? [b.y0, b.y1, b.x0, b.x1] : [b.x0, b.x1, b.y0, b.y1], inset = Math.min(r * 0.5, (v1 - v0) / 2), span = v1 - v0 - 2 * inset;
    const n = Math.ceil(span / (tool.d * clamp(stepover || 0.7, 0.1, 0.9)) - 1e-6), at = (u, v, z) => (dir === 'y' ? [v, u, z] : [u, v, z]), pts = [];
    let row = 0, step = 1, side = 0; // side: which end of the row the bit is at
    const v = () => v0 + inset + (n ? (span * row) / n : 0), u = () => (side ? u1 : u0);
    pts.push(at(u(), v(), 0));
    for (const z of levels(0, -depth, doc)) {
      for (const q of [z, z]) { side = 1 - side; pts.push(at(u(), v(), q)); } // down along the row, then back over the slope
      for (let k = 0; k < n; k++) { row += step; pts.push(at(u(), v(), z)); side = 1 - side; pts.push(at(u(), v(), z)); }
      step = -step;
    }
    cuts.push({ pts, top: 0 });
  }
  return { sections: [{ tool, cuts }], warnings: [] };
}

export function generate(op, shapes, extra) {
  const run = { profile, pocket, vcarve: vcarveOp, drill, surface: surfacing }[op.type];
  if (!run) return extra(op, shapes);
  const res = run(op, shapes);
  if (op.type !== 'vcarve' && op.depth > op.stock.t + 1.5) res.warnings.push('Cuts more than 1.5 mm into the board below');
  if (op.tool.flute && op.depth > op.tool.flute + 1e-6 && op.type !== 'vcarve') res.warnings.push(`Deeper than the bit's ${op.tool.flute} mm cutting length`);
  res.warnings = [...new Set(res.warnings)];
  res.sections = res.sections.filter((s) => s.cuts.length);
  return res;
}
export { intersect };
