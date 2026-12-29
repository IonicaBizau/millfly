// The clipart library: one list of everything, as flat outlines (2D) and as carved height maps (3D).
import { union, diff, offset, area, bounds } from '../core/geom.js';
import { readPNG16 } from '../io/heightmap.js';
import { PICTURES } from './pictures.js';
import { ORNAMENTS } from './ornaments.js';
import { SURFACES } from './surfaces.js';
import { PICTURES2 } from './pictures2.js';
import { ORNAMENTS2 } from './ornaments2.js';
import { SURFACES2 } from './surfaces2.js';
import { MODELS } from './models.js';
import { carve, carveFormula } from './carve.js';

const FLAT_ONLY = new Set(['Frames and plaques', 'Borders and corners', 'Zodiac', 'Arrows', 'Snowflakes', 'Swirls and flourishes']); // as a relief these are only a raised line
export const CLIPS = [], CLIP = new Map();
const put = (group, name, o) => { const c = { id: `${group}/${name}`, group, name, ...o }; CLIPS.push(c); CLIP.set(c.id, c); };
for (const src of [PICTURES, PICTURES2, ORNAMENTS, ORNAMENTS2]) for (const g in src) for (const n in src[g]) put(g, n, { draw: src[g][n], flat: true, solid: !FLAT_ONLY.has(g) });
for (const g in MODELS) for (const [file, n, w, h, d] of MODELS[g]) put(g, n, { file, size: [w, h, d], solid: true });
for (const src of [SURFACES, SURFACES2]) for (const g in src) for (const n in src[g]) put(g, n, { formula: src[g][n], solid: true });
export const FLAT = CLIPS.filter((c) => c.flat), SOLID = CLIPS.filter((c) => c.solid);

const big = (ps) => { let a = 0; for (const p of ps) a = Math.max(a, Math.abs(area(p))); return ps.filter((p) => Math.abs(area(p)) > Math.min(1.2, a * 0.02)); }, shapes = new Map();
/**
 * Flat polygons, about 100 units across. how: 'lines' keeps a thin gap where one part lies over another, 'plain' joins the parts, 'outline' leaves out all openings.
 */
export function outline(id, how = 'lines') {
  const k = `${id}|${how}`; if (shapes.has(k)) return shapes.get(k);
  const { p, c = [] } = CLIP.get(id).draw(); let r = [];
  if (how === 'lines') for (const q of p) r = union(r.length ? [...diff(r, offset(q, 1)), ...union(q, true)] : q, true); else r = union(p.flat(), true);
  if (how === 'outline') r = r.filter((q) => area(q) > 0); else if (c.length) r = diff(r, union(c.flat(), true));
  r = big(r); shapes.set(k, r); return r;
}
/** Where the picture files are; other programs than the browser put their own reader here. */
export const files = { read: async (f) => { const r = await fetch(new URL(`../../art/${f}.png`, import.meta.url)); if (!r.ok) throw new Error('This model could not be loaded'); return r.arrayBuffer(); } };
const maps = new Map();
/** Height map of a clip, with its size w, h. res: pixels on the long side (files have their own). */
export async function solid(id, res = 200) {
  const c = CLIP.get(id), k = c.file ? id : `${id}|${res}`; if (maps.has(k)) return maps.get(k);
  let m; if (c.file) { const im = await readPNG16(await files.read(c.file)); if (!im) throw new Error('This model needs a newer browser or macOS version'); const data = new Uint16Array(im.w * im.h); let top = 0; for (const v of im.L) if (v > top) top = v; for (let i = 0; i < data.length; i++) data[i] = Math.round((im.L[i] / top) * 65535); m = { kind: 'height', gw: im.w, gh: im.h, data, masked: true, w: c.size[0], h: c.size[1] }; } else m = c.formula ? carveFormula(c.formula, res) : carve(c.draw(), res);
  maps.set(k, m); if (maps.size > 400) maps.delete(maps.keys().next().value); return m;
}
/** Width divided by height, without building the map. */
export function ratio(id) { const c = CLIP.get(id); if (c.file) return c.size[0] / c.size[1]; if (c.formula) return 1; if (!c.ratio) { const b = bounds(c.draw().p.flat()); c.ratio = b.w / b.h; } return c.ratio; }
export const assetId = (id) => `clip:${id}`;
/** Only the part of a map that is stored in a project. */
export const asAsset = ({ kind, gw, gh, data, masked }) => ({ kind, gw, gh, data, masked });
