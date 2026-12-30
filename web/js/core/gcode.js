// G-code output (arc fitting, modal compression, linked moves), parsing and time estimation.
import { simplify, clamp } from './geom.js';

const ascii = (s) => String(s).normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[()]/g, '').slice(0, 60);

// ---------- arc fitting ----------
/** Turn a run of points into lines and arcs: [{ to, c? , cw? }]. Points must already be rounded for output. */
export function fitArcs(p, tol) {
  const out = [], n = p.length;
  let i = 0, runStart = 0;
  const flush = (end) => { if (end > runStart) for (const q of simplify(p.slice(runStart, end + 1), 0.002).slice(1)) out.push({ to: q }); };
  const test = (a, b) => {
    const A = p[a], B = p[b], M = p[(a + b) >> 1], cx = B[0] - A[0], cy = B[1] - A[1], L = Math.hypot(cx, cy);
    if (L < 0.05) return null;
    const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2, nx = -cy / L, ny = cx / L, qx = M[0] - mx, qy = M[1] - my;
    const s = qx * nx + qy * ny;
    if (Math.abs(s) < 1e-4) return null;
    const t = (qx * qx + qy * qy - (L * L) / 4) / (2 * s), X = mx + nx * t, Y = my + ny * t, r = Math.hypot(A[0] - X, A[1] - Y);
    if (r > 2000 || r < 0.05) return null;
    let sweep = 0, sign = 0;
    const cum = [0];
    for (let k = a; k < b; k++) {
      const ux = p[k][0] - X, uy = p[k][1] - Y, vx = p[k + 1][0] - X, vy = p[k + 1][1] - Y;
      if (Math.abs(Math.hypot(vx, vy) - r) > tol || Math.abs(Math.hypot((ux + vx) / 2, (uy + vy) / 2) - r) > tol * 1.5) return null;
      const d = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy), g = Math.sign(d);
      if (!g || (sign && g !== sign)) return null;
      sign = g; sweep += d; cum.push(sweep);
    }
    if (Math.abs(sweep) > 3.05) return null;
    for (let k = a + 1; k < b; k++) if (Math.abs(A[2] + ((B[2] - A[2]) * cum[k - a]) / sweep - p[k][2]) > 0.003) return null;
    return { c: [X, Y], cw: sign < 0 };
  };
  while (i < n - 3) {
    let j = i + 3, best = test(i, j), last = j;
    if (best) {
      let st = 1;
      while (last < n - 1) { // gallop, then narrow down
        j = Math.min(n - 1, last + st);
        const r = test(i, j);
        if (r) { best = r; last = j; st *= 2; } else if (st === 1) break; else st = Math.max(1, st >> 2);
      }
      flush(i);
      out.push({ to: p[last], c: best.c, cw: best.cw });
      i = runStart = last;
    } else i++;
  }
  flush(n - 1);
  return out;
}

const num = (v, d) => { const s = v.toFixed(d).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };

/**
 * sections: [{ name, tool, feed, plunge, rpm, cuts }]
 * opt: { safeZ, hopZ, origin: [x, y], zShift, spinup, arcs, name, info: [] }
 * Returns one program per run of sections sharing a bit: [{ tool, name, gcode, names }].
 */
export function writePrograms(sections, opt) {
  const progs = [];
  for (const s of sections) {
    const last = progs[progs.length - 1];
    if (last && last.tool.id === s.tool.id) last.sections.push(s);
    else progs.push({ tool: s.tool, sections: [s] });
  }
  progs.forEach((p, i) => { p.names = p.sections.map((s) => s.name); p.marks = []; p.gcode = program(p, opt, i, progs.length); });
  return progs;
}

function program({ tool, sections, marks }, opt, index, total) {
  const L = [], [ox, oy] = opt.origin, oz = opt.zShift || 0, D = 3, R = (v) => Math.round(v * 1000) / 1000;
  const st = { g: null, x: null, y: null, z: null, f: null };
  const emit = (g, x, y, z, f, ij) => {
    let s = '';
    const w = [];
    if (x !== null && num(x, D) !== st.x) w.push('X' + (st.x = num(x, D)));
    if (y !== null && num(y, D) !== st.y) w.push('Y' + (st.y = num(y, D)));
    if (z !== null && num(z + oz, D) !== st.z) w.push('Z' + (st.z = num(z + oz, D)));
    if (!w.length && !ij) return;
    if (g !== st.g) { s = 'G' + g; st.g = g; }
    s += w.join('');
    if (ij) s += 'I' + num(ij[0], D) + 'J' + num(ij[1], D);
    if (g && f !== st.f) { s += 'F' + f; st.f = f; }
    L.push(s);
  };
  L.push(`(${ascii(opt.name || 'Untitled')} - Millfly)`, `(Bit${total > 1 ? ` ${index + 1} of ${total}` : ''}: ${ascii(tool.name)})`);
  for (const i of opt.info || []) L.push(`(${ascii(i)})`);
  L.push('G21G90G17G94');
  emit(0, null, null, opt.safeZ);
  let rpm = null, pos = null;
  for (const s of sections) {
    marks.push({ line: L.length, op: s.op });
    L.push(`(${ascii(s.name)})`);
    if (s.rpm !== rpm) { L.push(`M3S${Math.round(s.rpm)}`); if (rpm === null && opt.spinup) L.push(`G4P${opt.spinup}`); rpm = s.rpm; }
    const feedFor = (len, dz) => {
      if (dz >= -1e-6 || len <= 0) return Math.round(s.feed);
      const f = Math.min(s.feed, (s.plunge * len) / -dz); // keep the downward part within the plunge rate
      if (f >= s.feed * 0.97) return Math.round(s.feed);
      const q = 10 ** Math.floor(Math.log10(f) - 1); // two digits: fewer F words, same motion
      return Math.max(1, Math.floor(f / q) * q);
    };
    for (const c of s.cuts) {
      const p = c.pts.map((q) => [R(q[0] - ox), R(q[1] - oy), R(q[2]), q[3]]), a = p[0];
      const far = !pos || Math.hypot(pos[0] - a[0], pos[1] - a[1]) > 25;
      const up = pos && Math.hypot(pos[0] - a[0], pos[1] - a[1]) <= 0.002 && pos[2] < a[2] - 1e-6; // the next cut starts right above: no need to lift out first
      if (up) emit(0, null, null, a[2]);
      else if (!pos || Math.hypot(pos[0] - a[0], pos[1] - a[1]) > 0.002) {
        emit(0, null, null, far ? opt.safeZ : opt.hopZ);
        emit(0, a[0], a[1], null);
      }
      const near = Math.min(opt.hopZ, (c.top || 0) + 0.5);
      if (!up && near > a[2] + 1e-6) emit(0, null, null, near);
      if (!up && a[2] < near) emit(1, null, null, a[2], Math.round(s.plunge));
      let run = [a];
      const flush = () => {
        if (run.length > 1) {
          let prev = run[0];
          const segs = opt.arcs === false ? simplify(run.map((q) => q.slice(0, 3)), 0.002).slice(1).map((to) => ({ to })) : fitArcs(run.map((q) => q.slice(0, 3)), 0.008);
          for (const e of segs) {
            const dz = e.to[2] - prev[2];
            let len = Math.hypot(e.to[0] - prev[0], e.to[1] - prev[1]);
            if (e.c) {
              const r = Math.hypot(prev[0] - e.c[0], prev[1] - e.c[1]);
              len = Math.hypot(2 * r * Math.asin(clamp(len / 2 / r, 0, 1)), dz);
              emit(e.cw ? 2 : 3, e.to[0], e.to[1], e.to[2], feedFor(len, dz), [e.c[0] - prev[0], e.c[1] - prev[1]]);
            } else emit(1, e.to[0], e.to[1], e.to[2], feedFor(Math.hypot(len, dz), dz));
            prev = e.to;
          }
        }
        run = [run[run.length - 1]];
      };
      for (let i = 1; i < p.length; i++) {
        const q = p[i], o = p[i - 1], flatMove = Math.hypot(q[0] - o[0], q[1] - o[1]);
        if (q[3] || (flatMove < 5e-4 && Math.abs(q[2] - o[2]) > 5e-4)) { // rapids and vertical moves stand alone
          flush();
          emit(q[3] ? 0 : 1, q[0], q[1], q[2], Math.round(q[2] < o[2] ? s.plunge : s.feed));
          run = [q];
        } else if (flatMove > 5e-4 || q[2] !== o[2]) run.push(q);
      }
      flush();
      pos = p[p.length - 1];
    }
  }
  emit(0, null, null, opt.safeZ);
  L.push('M5');
  if (index === total - 1) emit(0, 0, 0, null);
  L.push('M2');
  return L.join('\n') + '\n';
}

// ---------- parsing ----------
/** Split foreign G-code at its bit changes (M6), which GRBL refuses. Each part starts in the state the one before left. */
export function splitBits(text) {
  const parts = [{ name: '', lines: [] }]; let cut = false, tool = '', st = { inch: 21, abs: 90, g: 0, f: 0, s: 0, on: 0 };
  for (const l of text.split(/\r?\n/)) {
    const s = l.replace(/\([^)]*\)|;.*$/g, '').replace(/\s+/g, '').toUpperCase(), t = /T0*(\d+)/.exec(s), change = /M0*6(?!\d)/.test(s);
    if (t) tool = 'T' + t[1];
    if (change && cut) {
      parts[parts.length - 1].lines.push('M5');
      parts.push({ name: tool, lines: [`G${st.inch}G${st.abs}`, ...(st.on ? [`M${st.on}S${st.s}`, 'G4P3'] : []), ...(st.f ? [`G1F${st.f}`] : []), `G${st.g}`] }); cut = false;
    } else if (change) parts[parts.length - 1].name = tool;
    parts[parts.length - 1].lines.push(change ? s.replace(/M0*6(?!\d)/, '') : l);
    for (const m of s.matchAll(/G0*(\d+)(?![.\d])/g)) { const c = +m[1]; if (c <= 3) st.g = c; else if (c === 20 || c === 21) { if (c !== st.inch) st.f = 0; st.inch = c; } else if (c === 90 || c === 91) st.abs = c; }
    const f = /F([.\d]+)/.exec(s), r = /S([.\d]+)/.exec(s), m = /M0*([345])(?!\d)/.exec(s); if (f) st.f = +f[1]; if (r) st.s = +r[1]; if (m) st.on = m[1] === '5' ? 0 : +m[1];
    if (st.g && /[XYZ][-+]?[.\d]/.test(s) && !/G(28|30|53|10|92)(?!\d)/.test(s)) cut = true; // moving into place first does not count
  }
  return parts.map((p) => ({ name: p.name, gcode: p.lines.join('\n') }));
}

/** Returns typed arrays; move i runs from point i to point i + 1. kind: 0 rapid, 1 cut. */
export function parse(text, start = [0, 0, 5]) {
  const P = [start[0], start[1], start[2]], K = [], F = [], N = [], S = [], warnings = new Set();
  let [x, y, z] = start, g = 0, abs = true, inch = 1, f = 0, spin = 0, plane = 17, wait = 0;
  const lines = text.split(/\r?\n/);
  const add = (k, X, Y, Z, n) => { P.push(X, Y, Z); K.push(k); F.push(k ? f : 0); N.push(n); S.push(spin); };
  for (let n = 0; n < lines.length; n++) {
    const s = lines[n].replace(/\([^)]*\)|;.*$/g, '').toUpperCase();
    const re = /([A-Z])\s*([-+]?(?:\d+\.?\d*|\.\d+))/g;
    const w = {}, gs = [];
    let m;
    while ((m = re.exec(s))) { if (m[1] === 'G') gs.push(+m[2]); else if (m[1] === 'M') { const c = +m[2]; if (c === 5) spin = 0; if (c === 3 || c === 4) spin = spin || 1; } else w[m[1]] = +m[2]; }
    let skip = false;
    for (const c of gs) {
      if (c <= 3) g = c; else if (c === 20) inch = 25.4; else if (c === 21) inch = 1; else if (c === 90) abs = true; else if (c === 91) abs = false;
      else if (c === 17 || c === 18 || c === 19) plane = c; else if (c === 4) { wait += w.P || 0; skip = true; }
      else if (c === 28 || c === 30 || c === 10 || c === 92 || c === 53) { skip = true; if (c !== 10) warnings.add(`G${c} is not shown in the preview`); }
      else if (c >= 80 && c <= 89 && c !== 80) warnings.add(`GRBL does not support drilling cycles (G${c})`);
    }
    if (w.S !== undefined && spin) spin = w.S;
    if (w.F !== undefined) f = w.F * inch;
    if (skip || (w.X === undefined && w.Y === undefined && w.Z === undefined && !(g > 1 && (w.I !== undefined || w.J !== undefined)))) continue;
    const v = (q, cur) => (q === undefined ? cur : abs ? q * inch : cur + q * inch), X = v(w.X, x), Y = v(w.Y, y), Z = v(w.Z, z);
    if (g < 2 || plane !== 17) { if (g > 1) warnings.add('Arcs outside the XY plane are shown as straight lines'); add(g ? 1 : 0, X, Y, Z, n); }
    else {
      let cx, cy;
      if (w.R !== undefined) {
        const r = w.R * inch, dx = X - x, dy = Y - y, d = Math.hypot(dx, dy) || 1e-9, h = Math.sqrt(Math.max(0, r * r - (d * d) / 4)) * ((g === 2) === r > 0 ? -1 : 1);
        cx = (x + X) / 2 - (dy / d) * h; cy = (y + Y) / 2 + (dx / d) * h;
      } else { cx = x + (w.I || 0) * inch; cy = y + (w.J || 0) * inch; }
      const r = Math.hypot(x - cx, y - cy), a0 = Math.atan2(y - cy, x - cx);
      let sw = Math.atan2(Y - cy, X - cx) - a0;
      if (g === 2) { while (sw >= -1e-9) sw -= 2 * Math.PI; } else while (sw <= 1e-9) sw += 2 * Math.PI;
      const k = clamp(Math.ceil(Math.abs(sw) / (2 * Math.acos(1 - Math.min(0.5, 0.01 / Math.max(r, 0.02))))), 1, 720);
      for (let i = 1; i < k; i++) add(1, cx + r * Math.cos(a0 + (sw * i) / k), cy + r * Math.sin(a0 + (sw * i) / k), z + ((Z - z) * i) / k, n);
      add(1, X, Y, Z, n);
    }
    x = X; y = Y; z = Z;
  }
  return { n: K.length, P: Float32Array.from(P), K: Uint8Array.from(K), F: Float32Array.from(F), N: Int32Array.from(N), S: Float32Array.from(S), lines: lines.length, wait, warnings: [...warnings] };
}

/** Finish time of every move, using the same acceleration and cornering model as GRBL's planner. */
export function estimate(mv, m) {
  const { n, P, K, F } = mv, T = new Float32Array(n), len = new Float32Array(n), vmax = new Float32Array(n), vin = new Float32Array(n + 1), acc = new Float32Array(n);
  let ux = 0, uy = 0, uz = 0;
  for (let i = 0; i < n; i++) {
    const j = i * 3, dx = P[j + 3] - P[j], dy = P[j + 4] - P[j + 1], dz = P[j + 5] - P[j + 2], L = Math.hypot(dx, dy, dz);
    len[i] = L;
    if (L < 1e-7) { vin[i] = i ? vmax[i - 1] : 0; vmax[i] = i ? vmax[i - 1] : 1; acc[i] = m.accel; continue; }
    const x = dx / L, y = dy / L, z = dz / L, ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    const lim = Math.min(m.maxX / (ax || 1e-9), m.maxY / (ay || 1e-9), m.maxZ / (az || 1e-9)) / 60;
    acc[i] = Math.min(m.accel / Math.max(ax, ay, 1e-9), m.accelZ / (az || 1e-9));
    vmax[i] = K[i] ? Math.min(lim, (F[i] || 100) / 60) : lim;
    const c = -(ux * x + uy * y + uz * z);
    let vj = 0;
    if (i && c < 0.999999) { if (c < -0.999999) vj = Infinity; else { const s = Math.sqrt(0.5 * (1 - c)); vj = Math.sqrt((acc[i] * 0.01 * s) / (1 - s)); } }
    vin[i] = i ? Math.min(vj, vmax[i], vmax[i - 1]) : 0;
    ux = x; uy = y; uz = z;
  }
  vin[n] = 0;
  for (let i = n - 1; i >= 0; i--) vin[i] = Math.min(vin[i], Math.sqrt(vin[i + 1] ** 2 + 2 * acc[i] * len[i]));
  for (let i = 0; i < n; i++) vin[i + 1] = Math.min(vin[i + 1], Math.sqrt(vin[i] ** 2 + 2 * acc[i] * len[i]));
  let t = 0;
  for (let i = 0; i < n; i++) {
    if (len[i] > 1e-7) {
      const a = acc[i], v0 = vin[i], v1 = vin[i + 1], pk = Math.min(vmax[i], Math.sqrt((2 * a * len[i] + v0 * v0 + v1 * v1) / 2));
      const d = (2 * pk * pk - v0 * v0 - v1 * v1) / (2 * a);
      t += (2 * pk - v0 - v1) / a + Math.max(0, len[i] - d) / pk;
    }
    T[i] = t;
  }
  return { T, total: t + (mv.wait || 0) };
}
