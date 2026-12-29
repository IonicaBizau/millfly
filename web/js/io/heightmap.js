// Height maps: read 16-bit PNG, PGM and ESRI ASCII grids at full depth, turn pictures into heights, write 16-bit PNG.
import { blur } from './image.js';
import { clamp } from '../core/geom.js';

const inflate = async (u8, how) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(how)).arrayBuffer());
const BIG = 60e6;
/** Grey PNG with all its bits. Returns null for a kind the browser reads just as well (8-bit colour, palettes, interlaced). */
export async function readPNG16(buf) {
  const u = new Uint8Array(buf), dv = new DataView(buf); if (u.length < 33 || dv.getUint32(0) !== 0x89504e47) return null;
  const w = dv.getUint32(16), h = dv.getUint32(20), bits = u[24], type = u[25]; if (bits !== 16 || typeof DecompressionStream === 'undefined' || u[28] || ![0, 2, 4, 6].includes(type) || !w || !h || w * h > BIG) return null;
  const parts = []; for (let o = 8; o + 12 <= u.length;) { const n = dv.getUint32(o), t = dv.getUint32(o + 4); if (t === 0x49444154) parts.push(u.subarray(o + 8, o + 8 + n)); o += 12 + n; }
  const all = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
  const d = await inflate(all, new DecompressionStream('deflate')), ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[type], bpp = ch * 2, row = w * bpp; if (d.length < (row + 1) * h) throw new Error('This PNG is damaged');
  let prev = new Uint8Array(row); const L = new Float32Array(w * h), A = new Float32Array(w * h).fill(1);
  for (let y = 0; y < h; y++) {
    const f = d[y * (row + 1)], cur = d.subarray(y * (row + 1) + 1, (y + 1) * (row + 1));
    for (let i = 0; i < row; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0; let p = 0;
      if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1; else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = (cur[i] + p) & 255;
    }
    const v = (x, k) => ((cur[x * bpp + k * 2] << 8) | cur[x * bpp + k * 2 + 1]) / 65535;
    for (let x = 0; x < w; x++) { L[y * w + x] = ch < 3 ? v(x, 0) : 0.2126 * v(x, 0) + 0.7152 * v(x, 1) + 0.0722 * v(x, 2); if (ch === 2 || ch === 4) A[y * w + x] = v(x, ch - 1); }
    prev = cur;
  }
  return { w, h, L, A, bits: 16 };
}
/** PGM (P2 text, P5 binary), 8 or 16 bits. */
export function readPGM(buf) {
  const u = new Uint8Array(buf); let o = 2; const text = u[1] === 0x32;
  if (u[0] !== 0x50 || (!text && u[1] !== 0x35)) throw new Error('This is not a grey PGM file');
  const word = () => { for (;;) { while (o < u.length && u[o] <= 32) o++; if (u[o] !== 35) break; while (o < u.length && u[o] !== 10) o++; } let s = ''; while (o < u.length && u[o] > 32) s += String.fromCharCode(u[o++]); return +s; };
  const w = word(), h = word(), m = word(); if (!(w > 1 && h > 1 && m > 0 && w * h <= BIG)) throw new Error('This PGM file is damaged');
  const L = new Float32Array(w * h), wide = m > 255; o += text ? 0 : 1; if (!text && u.length - o < w * h * (wide ? 2 : 1)) throw new Error('This PGM file is not complete');
  for (let i = 0; i < L.length; i++) { const v = text ? word() : wide ? (u[o++] << 8) | u[o++] : u[o++]; if (!(v >= 0)) throw new Error('This PGM file is not complete'); L[i] = v / m; }
  return { w, h, L, A: new Float32Array(w * h).fill(1), bits: wide ? 16 : 8 };
}
/** ESRI ASCII grid, the usual form of free terrain data. real: size and height difference in the file's own units. */
export function readASC(s) {
  const head = {}, re = /^\s*([a-z_]+)\s+([-+.\deE]+)\s*$/i; let o = 0;
  for (;;) { const e = s.indexOf('\n', o), l = s.slice(o, e < 0 ? s.length : e), m = re.exec(l); if (!m) break; head[m[1].toLowerCase()] = +m[2]; if (e < 0) break; o = e + 1; }
  const w = head.ncols, h = head.nrows, none = head.nodata_value === undefined ? -9999 : head.nodata_value; if (!(w > 1 && h > 1 && w * h <= BIG)) throw new Error('This grid has no size');
  const v = s.slice(o).trim().split(/\s+/); if (v.length < w * h) throw new Error('This grid is not complete');
  const L = new Float32Array(w * h), A = new Float32Array(w * h); let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < L.length; i++) { const q = +v[i]; if (!isFinite(q) || q === none) continue; A[i] = 1; L[i] = q; if (q < lo) lo = q; if (q > hi) hi = q; }
  if (hi < lo) throw new Error('This grid is empty'); for (let i = 0; i < L.length; i++) L[i] = A[i] ? (L[i] - lo) / (hi - lo || 1) : 0;
  return { w, h, L, A, bits: 16, real: { w: w * (head.cellsize || 1), h: h * (head.cellsize || 1), d: hi - lo } };
}
/** Average down to at most `max` pixels on the long side. */
export function shrink(im, max = 1200) {
  const k = Math.ceil(Math.max(im.w, im.h) / max); if (k <= 1) return im;
  const w = Math.floor(im.w / k), h = Math.floor(im.h / k), L = new Float32Array(w * h), A = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, a = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const q = (y * k + j) * im.w + x * k + i; s += im.L[q] * im.A[q]; a += im.A[q]; } A[y * w + x] = a / (k * k); L[y * w + x] = a ? s / a : 0; }
  return { ...im, w, h, L, A };
}

export const RELIEF = { invert: false, low: 0, high: 1, gamma: 1, smooth: 1, detail: 0.5, round: 0, edge: 0, cut: false };
/**
 * Picture to heights.
 * low/high: levels; gamma: lifts or lowers the middle; smooth: pixels; detail: how much fine structure stays on top of the
 * smoothed shape; round: 0 = brightness only, 1 = a rounded body from the outline; edge: soft fall-off at the border; cut: leave out the background.
 */
export function pictureToMap(im, o = {}) {
  const { invert, low, high, gamma, smooth, detail, round, edge, cut } = { ...RELIEF, ...o }, { w, h } = im, n = w * h, v = new Float32Array(n), solid = new Uint8Array(n);
  const span = Math.max(0.01, high - low), clear = im.A.some((a) => a < 0.5);
  for (let i = 0; i < n; i++) { const q = clamp(((invert ? 1 - im.L[i] : im.L[i]) - low) / span, 0, 1); solid[i] = im.A[i] >= 0.5 && (clear || q > 0.02) ? 1 : 0; v[i] = q ** gamma * im.A[i]; }
  const body = smooth >= 1 ? blur(v, w, h, Math.round(smooth)) : v, fine = smooth >= 1 ? blur(v, w, h, Math.max(1, Math.round(smooth / 6))) : v, out = new Float32Array(n);
  let puff = null; if (round > 0) puff = puffUp(solid, w, h);
  let lo = Infinity, hi = -Infinity; const e = edge * Math.min(w, h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    let z = body[i] + (fine[i] - body[i]) * detail; if (puff) z = z * (1 - round * 0.75) + puff[i] * round;
    if (e > 0) { const d = Math.min(1, (Math.min(x, y, w - 1 - x, h - 1 - y) + 0.5) / e); z *= d * d * (3 - 2 * d); }
    out[i] = z; if (!cut || solid[i]) { if (z < lo) lo = z; if (z > hi) hi = z; }
  }
  const data = new Uint16Array(n), k = hi - lo > 1e-6 ? 1 / (hi - lo) : 0;
  for (let i = 0; i < n; i++) data[i] = cut ? (solid[i] ? 1 + Math.round(clamp((out[i] - lo) * k, 0, 1) * 65534) : 0) : Math.round(clamp((out[i] - lo) * k, 0, 1) * 65535);
  return { kind: 'height', gw: w, gh: h, data, masked: !!cut };
}
/** Balloon over a mask: solves for a soap film under pressure, so there are no ridges. Result 0..1. */
export function puffUp(mask, w, h, big = 160) {
  const k = Math.max(1, Math.ceil(Math.max(w, h) / big)), W = Math.ceil(w / k) + 2, H = Math.ceil(h / k) + 2, m = new Uint8Array(W * H), u = new Float32Array(W * H);
  for (let y = 0; y < H - 2; y++) for (let x = 0; x < W - 2; x++) m[(y + 1) * W + x + 1] = mask[Math.min(h - 1, y * k + (k >> 1)) * w + Math.min(w - 1, x * k + (k >> 1))];
  const om = 2 / (1 + Math.PI / Math.max(W, H)), its = Math.max(W, H) * 2;
  for (let t = 0; t < its; t++) for (let y = 1; y < H - 1; y++) for (let i = y * W + 1, e = i + W - 2; i < e; i++) if (m[i]) u[i] += om * ((u[i - 1] + u[i + 1] + u[i - W] + u[i + W] + 1) / 4 - u[i]);
  let top = 0; for (let i = 0; i < u.length; i++) if (u[i] > top) top = u[i];
  const out = new Float32Array(w * h); if (!top) return out;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!mask[y * w + x]) continue;
    const X = clamp((x - (k >> 1)) / k + 1, 0, W - 1.001), Y = clamp((y - (k >> 1)) / k + 1, 0, H - 1.001), i = X | 0, j = Y | 0, s = X - i, r = Y - j, a = j * W + i;
    out[y * w + x] = Math.sqrt(Math.max(0, (u[a] * (1 - s) + u[a + 1] * s) * (1 - r) + (u[a + W] * (1 - s) + u[a + W + 1] * s) * r) / top);
  }
  return out;
}

let table = null;
const crc = (u, a, b) => { if (!table) table = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }); let c = 0xffffffff; for (let i = a; i < b; i++) c = table[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** 16-bit grey PNG of a height map, for other programs or to edit by hand. */
export async function writePNG16({ gw, gh, data }) {
  const raw = new Uint8Array((gw * 2 + 1) * gh); let o = 0; for (let y = 0; y < gh; y++) { raw[o++] = 0; for (let x = 0; x < gw; x++) { const v = data[y * gw + x]; raw[o++] = v >> 8; raw[o++] = v & 255; } }
  const z = await inflate(raw, new CompressionStream('deflate')), out = new Uint8Array(8 + 25 + 12 + z.length + 12), dv = new DataView(out.buffer); out.set([137, 80, 78, 71, 13, 10, 26, 10]); let p = 8;
  const chunk = (name, body) => { dv.setUint32(p, body.length); for (let i = 0; i < 4; i++) out[p + 4 + i] = name.charCodeAt(i); out.set(body, p + 8); dv.setUint32(p + 8 + body.length, crc(out, p + 4, p + 8 + body.length)); p += 12 + body.length; };
  const ih = new Uint8Array(13), hd = new DataView(ih.buffer); hd.setUint32(0, gw); hd.setUint32(4, gh); ih[8] = 16; chunk('IHDR', ih); chunk('IDAT', z); chunk('IEND', new Uint8Array(0));
  return out;
}

/**
 * Photo as V-carved lines: each line swells where the picture is dark. Returns closed outlines in pixels, Y up.
 * lines: how many across the picture; angle in degrees; thick: widest groove as a part of the line distance; min: thinnest groove, same unit.
 */
export function photoLines(im, { lines = 60, angle = 45, thick = 0.9, min = 0.08, gamma = 1, invert = false, smooth = 1 }) {
  const { w, h } = im, D = new Float32Array(w * h); for (let i = 0; i < D.length; i++) { const l = im.L[i] * im.A[i] + 1 - im.A[i]; D[i] = invert ? l : 1 - l; }
  const f = blur(D, w, h, Math.max(1, Math.round(smooth))), a = (angle * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a), vx = -uy, vy = ux, gap = Math.max(w, h) / lines, R = Math.hypot(w, h) / 2, step = Math.max(1, gap / 3), out = [];
  const dark = (x, y) => { const X = clamp(x, 0, w - 1.001), Y = clamp(h - 1 - y, 0, h - 1.001), i = X | 0, j = Y | 0, s = X - i, t = Y - j, k = j * w + i; return (f[k] * (1 - s) + f[k + 1] * s) * (1 - t) + (f[k + w] * (1 - s) + f[k + w + 1] * s) * t; };
  for (let q = -Math.floor(R / gap); q * gap <= R; q++) {
    let run = [];
    const flush = () => { if (run.length > 2) { const n = run.length, L = [], B = []; run.forEach(([x, y, r], i) => { const e = i === 0 || i === n - 1 ? 0 : r; L.push([x + vx * e, y + vy * e]); if (e) B.push([x - vx * e, y - vy * e]); }); out.push([...L, ...B.reverse()].reverse()); } run = []; };
    for (let s = -R; s <= R; s += step) {
      const x = w / 2 + ux * s + vx * q * gap, y = h / 2 + uy * s + vy * q * gap; if (x < 0 || y < 0 || x > w || y > h) { flush(); continue; }
      const r = (clamp(dark(x, y), 0, 1) ** gamma * thick * gap) / 2; if (r * 2 < min * gap) flush(); else run.push([x, y, r]);
    }
    flush();
  }
  return out;
}
