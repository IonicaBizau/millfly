// STL and OBJ meshes to a 16-bit height map (0 = nothing there).
export function parseMesh(buf, name) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  if (/\.obj$/i.test(name)) {
    const v = [], t = [];
    for (const l of new TextDecoder().decode(u8).split('\n')) {
      if (l.startsWith('v ')) v.push(l.trim().split(/\s+/).slice(1, 4).map(Number));
      else if (l.startsWith('f ')) { const f = l.trim().split(/\s+/).slice(1).map((s) => { const i = parseInt(s, 10); return i < 0 ? v.length + i : i - 1; }); for (let i = 2; i < f.length; i++) for (const k of [f[0], f[i - 1], f[i]]) if (v[k]) t.push(...v[k]); }
    }
    return check(Float32Array.from(t));
  }
  const n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  if (n && 84 + n * 50 <= buf.byteLength && 84 + n * 50 >= buf.byteLength - 512) {
    const t = new Float32Array(n * 9);
    for (let i = 0, o = 96; i < n; i++, o += 50) for (let k = 0; k < 9; k++) t[i * 9 + k] = dv.getFloat32(o + k * 4, true);
    return check(t);
  }
  const t = [], re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g, s = new TextDecoder().decode(u8);
  let m;
  while ((m = re.exec(s))) t.push(+m[1], +m[2], +m[3]);
  return check(Float32Array.from(t));
}
function check(t) {
  const n = t.length - (t.length % 9);
  if (!n) throw new Error('No triangles found in this file');
  for (let i = 0; i < n; i++) if (!isFinite(t[i])) throw new Error('This mesh is damaged');
  return t.subarray(0, n);
}
/** View along an axis: 'z+' looks at the top of the model as drawn. */
const AXES = { 'z+': (x, y, z) => [x, y, z], 'z-': (x, y, z) => [-x, y, -z], 'y+': (x, y, z) => [x, -z, y], 'y-': (x, y, z) => [x, z, -y], 'x+': (x, y, z) => [y, z, x], 'x-': (x, y, z) => [-y, z, -x] };
export function meshToMap(tri, axis, res = 700) {
  const f = AXES[axis] || AXES['z+'], T = new Float32Array(tri.length), lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30];
  for (let i = 0; i < tri.length; i += 3) { const p = f(tri[i], tri[i + 1], tri[i + 2]); for (let k = 0; k < 3; k++) { T[i + k] = p[k]; if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; } }
  const w = hi[0] - lo[0] || 1, h = hi[1] - lo[1] || 1, d = hi[2] - lo[2] || 1, s = res / Math.max(w, h), gw = Math.max(2, Math.round(w * s)), gh = Math.max(2, Math.round(h * s)), Z = new Float32Array(gw * gh).fill(-1);
  const X = (v) => ((v - lo[0]) / w) * gw - 0.5, Y = (v) => ((hi[1] - v) / h) * gh - 0.5;
  for (let i = 0; i < T.length; i += 9) {
    const ax = X(T[i]), ay = Y(T[i + 1]), az = T[i + 2] - lo[2], bx = X(T[i + 3]), by = Y(T[i + 4]), bz = T[i + 5] - lo[2], cx = X(T[i + 6]), cy = Y(T[i + 7]), cz = T[i + 8] - lo[2];
    const D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(D) < 1e-9) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), x1 = Math.min(gw - 1, Math.floor(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))), y1 = Math.min(gh - 1, Math.floor(Math.max(ay, by, cy)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const u = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / D, v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / D;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const z = az + u * (bz - az) + v * (cz - az), k = y * gw + x;
      if (z > Z[k]) Z[k] = z;
    }
  }
  const data = new Uint16Array(gw * gh);
  for (let i = 0; i < data.length; i++) data[i] = Z[i] < 0 ? 0 : 1 + Math.round(Math.min(1, Z[i] / d) * 65534);
  return { kind: 'height', gw, gh, data, masked: true, w, h, d };
}
