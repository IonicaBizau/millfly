import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { readPNG16, writePNG16, readPGM, readASC, pictureToMap, photoLines, puffUp, shrink } from '../web/js/io/heightmap.js';
import { trace, autoThreshold } from '../web/js/io/image.js';
import { worldPolys } from '../web/js/core/shapes.js';
import { G, run, V, stock } from './lib/helpers.js';

const pic = (w, h, f) => { const L = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) L[y * w + x] = f(x, y); return { w, h, L, A: new Float32Array(w * h).fill(1) }; };
const ring = pic(120, 120, (x, y) => { const r = Math.hypot(x - 60, y - 60); return r < 40 && r > 15 ? 0.2 : 0.8; });

test('16-bit PNG keeps every level, written by us or with each row filter', async () => {
  const w = 37, h = 25, data = Uint16Array.from({ length: w * h }, (_, i) => (i * 7919) % 65536), png = await writePNG16({ gw: w, gh: h, data }), im = await readPNG16(png.buffer);
  assert.equal(im.w, w); for (let i = 0; i < data.length; i++) assert.equal(Math.round(im.L[i] * 65535), data[i]);
  const raw = Buffer.alloc((w * 2 + 1) * h), px = (x, y) => (x < 0 || y < 0 ? 0 : x & 1 ? data[y * w + (x >> 1)] & 255 : data[y * w + (x >> 1)] >> 8);
  for (let y = 0; y < h; y++) { const f = y % 5; raw[y * (w * 2 + 1)] = f; for (let x = 0; x < w * 2; x++) { const a = px(x - 2, y), b = px(x, y - 1), c = x > 1 ? px(x - 2, y - 1) : 0, q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); raw[y * (w * 2 + 1) + 1 + x] = px(x, y) - [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]; } }
  const z = deflateSync(raw), chunk = (t, b) => { const o = Buffer.alloc(12 + b.length); o.writeUInt32BE(b.length); o.write(t, 4); b.copy(o, 8); return o; }, file = Buffer.concat([Buffer.from(png.slice(0, 33)), chunk('IDAT', z.subarray(0, 100)), chunk('IDAT', z.subarray(100)), chunk('IEND', Buffer.alloc(0))]), two = await readPNG16(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  for (let i = 0; i < data.length; i++) assert.equal(Math.round(two.L[i] * 65535), data[i], 'pixel ' + i);
});
test('PGM and terrain grids', () => {
  const b = Buffer.concat([Buffer.from('P5\n# hi\n3 2\n65535\n'), Buffer.from([0, 0, 128, 0, 255, 255, 0, 1, 0, 2, 0, 3])]), p = readPGM(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); assert.deepEqual([...p.L].map((v) => Math.round(v * 65535)), [0, 32768, 65535, 1, 2, 3]);
  const t = Buffer.from('P2 2 2 255 0 255 51 102'); assert.equal(Math.round(readPGM(t.buffer.slice(t.byteOffset, t.byteOffset + t.length)).L[2] * 5), 1);
  const a = readASC('ncols 3\nnrows 2\nxllcorner 0\nyllcorner 0\ncellsize 30\nNODATA_value -9999\n100 150 200\n-9999 100 125\n'); assert.deepEqual([...a.L], [0, 0.5, 1, 0, 0, 0.25]); assert.equal(a.A[3], 0); assert.equal(a.real.d, 100);
  assert.throws(() => readASC('ncols 3\nnrows 2\n1 2')); assert.equal(shrink(pic(100, 50, () => 1), 30).w, 25);
});
test('height map from a picture: levels, rounding and background', () => {
  const m = pictureToMap(ring, { invert: true, smooth: 0 }); assert.equal(m.data[60 * 120 + 30], 65535); assert.equal(m.data[0], 0);
  const p = pictureToMap(ring, { invert: true, low: 0.5, cut: true, round: 1, smooth: 0 }), at = (x) => p.data[60 * 120 + x]; assert.equal(at(5), 0); assert.ok(p.masked && at(32) > at(22) && at(22) > at(20.99 | 0), 'swells to the middle of the band');
  const u = puffUp(new Uint8Array(60 * 60).fill(1), 60, 60); assert.ok(u[30 * 60 + 30] > 0.98 && u[0] < 0.3);
});
test('tracing finds the split by itself and keeps the hole', () => {
  const t = autoThreshold(ring); assert.ok(t > 0.21 && t < 0.79);
  const cs = trace(ring, { threshold: t, smooth: 1 }), A = (c) => Math.abs(cs.length && G.area(G.flatten(c, 0.1))); assert.equal(cs.length, 2);
  const a = cs.map(A).sort((x, y) => y - x); assert.ok(Math.abs(a[0] - Math.PI * 1600) < 60 && Math.abs(a[1] - Math.PI * 225) < 40, a.join());
  assert.equal(trace(ring, { threshold: t, smooth: 1, holes: false }).length, 1); assert.equal(trace(ring, { threshold: t, smooth: 1, specks: 1000 }).length, 1);
});
test('photo lines swell with the darkness and can be V-carved', () => {
  const ps = photoLines(pic(200, 100, (x) => 1 - x / 200), { lines: 20, angle: 0 }), w = (p, x) => { const y = p.filter((q) => Math.abs(q[0] - x) < 2.6).map((q) => q[1]); return Math.max(...y) - Math.min(...y); };
  assert.ok(ps.length >= 9 && ps.length <= 11); assert.ok(w(ps[4], 180) > w(ps[4], 60) * 2); for (const p of ps) assert.ok(G.area(p) > 0);
  const r = run({ type: 'vcarve', tool: V, depth: 0, doc: 2 }, ps.map((p) => p.map((q) => [q[0] * 0.5 + 10, q[1] * 0.5 + 10]))); assert.ok(r.sections[0].cuts.length > 5); assert.ok(worldPolys && stock.w);
});
