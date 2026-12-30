// The bit collection: names in the units in use, ready-made sets, checking imported bits, saved cutting data.
import { KIND_NAMES } from './library.js';

const IN = 25.4, trim = (v, d) => String(+v.toFixed(d));
/** 3.175 -> 1/8, 31.75 -> 1 1/4; null when it is not a common fraction of an inch. */
export function fraction(mm) {
  let n = Math.round((mm / IN) * 64), q = 64; if (!n || Math.abs((n / 64) * IN - mm) > 0.005) return null;
  while (n % 2 === 0 && q > 1) { n /= 2; q /= 2; }
  const w = Math.floor(n / q), r = n % q; return r ? `${w ? w + ' ' : ''}${r}/${q}` : String(w);
}
export function sizeName(mm, units) {
  if (units !== 'in') return `${trim(mm, 3)} mm`;
  const f = fraction(mm); if (f) return `${f}"`;
  return Math.abs(mm * 2 - Math.round(mm * 2)) < 1e-6 ? `${trim(mm, 1)} mm` : `${trim(mm / IN, 3)}"`; // metric bits keep their real size
}
/** The name a bit gets as long as nobody types another one. */
export function bitName(t, units) {
  if (t.kind === 'v') return `${trim(t.angle || 60, 1)}° ${t.tip > 0 ? 'engraver' : 'V-bit'}`;
  return `${sizeName(t.d, units)} ${t.kind === 'end' && t.d >= 16 ? 'surfacing bit' : KIND_NAMES[t.kind].toLowerCase()}`;
}
/** Rename every bit that has no name of its own. Bits that would get the same name also show their diameter or length. */
export function nameBits(tools, units) {
  const seen = new Map(); for (const t of tools) if (t.auto) { t.name = bitName(t, units); seen.set(t.name, (seen.get(t.name) || 0) + 1); }
  for (const t of tools) if (t.auto && seen.get(t.name) > 1) t.name += t.kind === 'v' ? `, ${sizeName(t.d, units)}` : `, ${sizeName(t.flute || 0, units)} cut`;
}

/** Radius drawn for the shank: common shanks are 1/8" to 1/4", drills keep their own size. */
export const shankR = (t) => (t.kind === 'drill' ? t.d / 2 : Math.max(1.6, Math.min(t.d / 2, 3.175)));
/** The length drawn while the full length is not known. */
export const usualLen = (t) => Math.max(shankR(t) > 2 ? 50 : 38, Math.ceil((t.flute || 0) + Math.max(20, t.d)));
/** Side view: [distance from the tip, radius] along the bit, the end of the cutting part and the full length. */
export function bitShape(t) {
  const r = t.d / 2, p = [], tan = t.kind === 'v' ? Math.tan(((t.angle || 60) * Math.PI) / 360) : 0, tip = Math.min(r, (t.tip || 0) / 2);
  if (t.kind === 'v') p.push([0, 0], [0, tip], [(r - tip) / tan, r]);
  else if (t.kind === 'ball') for (let i = 0; i <= 16; i++) { const a = (i / 32) * Math.PI; p.push([r * (1 - Math.cos(a)), r * Math.sin(a)]); }
  else if (t.kind === 'drill') p.push([0, 0], [r * 0.6, r]); // 118 degree point
  else p.push([0, 0], [0, r]);
  const cut = Math.max(t.flute || 0, p[p.length - 1][0]), s = shankR(t), len = Math.max(t.len || usualLen(t), cut), neck = Math.min(len, cut + Math.abs(s - r) * 0.6);
  p.push([cut, r]); if (len > cut) p.push([neck, s], [len, s]);
  return { p, cut, len };
}

// thin, wide: depth and step when flattening; fine: step of 3D finishing and V-carving. They differ too much from pockets to share a value.
export const CUT = ['feed', 'plunge', 'rpm', 'doc', 'step', 'thin', 'wide', 'fine'];
const between = (v, lo, hi) => (typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : null), LIMIT = { feed: [1, 20000], plunge: [1, 20000], rpm: [1, 60000], doc: [0.02, 100], step: [0.01, 0.9], thin: [0.02, 100], wide: [0.01, 0.9], fine: [0.001, 0.9] };
/** A safe copy of a bit from a file, or null when it is not a usable bit. */
export function cleanBit(t) {
  if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id || typeof t.name !== 'string' || !Object.hasOwn(KIND_NAMES, t.kind) || !between(t.d, 0.01, 200)) return null;
  const o = { id: t.id.slice(0, 40), name: t.name.slice(0, 60), auto: !!t.auto, kind: t.kind, d: t.d, flutes: between(t.flutes, 1, 12) || 2, flute: between(t.flute, 0.1, 300) || Math.max(3, t.d * 3) };
  const len = between(t.len, o.flute, 400); if (len) o.len = len;
  if (t.kind === 'v') { o.angle = between(t.angle, 5, 170) || 60; o.tip = between(t.tip, 0, t.d) || 0; }
  if (typeof t.note === 'string' && t.note) o.note = t.note.slice(0, 500);
  if (t.cuts && typeof t.cuts === 'object') for (const m of Object.keys(t.cuts).slice(0, 300)) { const c = {}; for (const k of CUT) { const v = between((t.cuts[m] || {})[k], ...LIMIT[k]); if (v !== null) c[k] = v; } if (/^([a-z0-9]{1,20}|\*)$/.test(m) && Object.keys(c).length) (o.cuts = o.cuts || {})[m] = c; }
  return o;
}
/** Values saved with the bit: those for this material first, then those for every material. */
export const savedCut = (t, mat) => ({ ...((t.cuts || {})['*'] || {}), ...((t.cuts || {})[mat] || {}) });
/** Where a setting of a toolpath is saved with its bit. */
export const cutKey = (type, k) => (k === 'doc' ? (type === 'surface' ? 'thin' : 'doc') : k === 'stepover' ? (type === 'surface' ? 'wide' : type === 'pocket' || type === 'rough3d' ? 'step' : 'fine') : k);
export const sameBit = (a, b) => a.kind === b.kind && Math.abs(a.d - b.d) < 0.01 && (a.kind !== 'v' || (a.angle === b.angle && (a.tip || 0) === (b.tip || 0)));

const end = (d, flute, flutes = 2) => ({ kind: 'end', d, flute, flutes }), ball = (d, flute) => ({ kind: 'ball', d, flute, flutes: 2 }), v = (angle, d, tip = 0) => ({ kind: 'v', angle, d, tip, flutes: tip ? 1 : 2, flute: Math.round((d / 2 / Math.tan((angle * Math.PI) / 360)) * 10) / 10 }), drill = (d) => ({ kind: 'drill', d, flute: Math.round(d * 8), flutes: 2 });
export const SETS = {
  mm: ['Metric bits', [end(1, 4), end(1.5, 6), end(2, 8), end(3, 15), end(4, 17), end(5, 20), end(6, 22), end(8, 25), end(25, 10, 3), ball(2, 8), ball(3, 15), ball(4, 17), ball(6, 22), v(30, 6), v(60, 6), v(90, 12), v(20, 3, 0.1), drill(2), drill(3), drill(4), drill(5), drill(6)]],
  in: ['Inch bits', [end(IN / 32, 3), end(IN / 16, 6), end(IN / 8, 17), end((IN * 3) / 16, 19), end(IN / 4, 25), end((IN * 3) / 8, 25), end(IN / 2, 25), end(IN, 10, 3), ball(IN / 16, 6), ball(IN / 8, 15), ball(IN / 4, 25), v(30, IN / 4), v(60, IN / 4), v(60, IN / 2), v(90, IN / 2), drill(IN / 16), drill(IN / 8), drill((IN * 3) / 16), drill(IN / 4)]],
};
