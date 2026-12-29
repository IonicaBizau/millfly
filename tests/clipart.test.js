import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CLIPS, CLIP, FLAT, SOLID, outline, solid, ratio, files, assetId } from '../web/js/art/index.js';
import { TEMPLATES, design } from '../web/js/core/gallery.js';
import { rough3d, finish3d } from '../web/js/core/relief.js';
import { mat, bounds, area } from '../web/js/core/geom.js';
import { TOOLS } from '../web/js/core/library.js';

files.read = async (f) => { const b = await readFile(new URL(`../web/art/${f}.png`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const three = TEMPLATES.filter((t) => t.clips), flat = TEMPLATES.filter((t) => t.choices && !t.clips);

test('hundreds of outlines, reliefs and 3D designs, all with their own name', () => {
  assert.ok(FLAT.length > 800 && SOLID.length > 800 && three.length > 450 && flat.length > 500, [FLAT.length, SOLID.length, three.length, flat.length].join());
  assert.equal(CLIP.size, CLIPS.length); assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length); assert.equal(new Set(TEMPLATES.map((t) => t.name)).size, TEMPLATES.length);
});
test('every outline is clean: right size, no stray numbers, no specks', () => {
  for (const c of FLAT) for (const how of ['lines', 'plain', 'outline']) {
    const p = outline(c.id, how), b = bounds(p); assert.ok(p.length && p.every((q) => q.length > 2 && q.every((v) => isFinite(v[0]) && isFinite(v[1])))); assert.ok(Math.max(b.w, b.h) > 55 && Math.max(b.w, b.h) < 135, `${c.id} ${b.w} ${b.h}`);
    if (how === 'outline') assert.ok(p.every((q) => area(q) > 0), c.id); else assert.ok(p.some((q) => area(q) > 0), c.id);
  }
});
test('every relief has a shape and uses the whole height', async () => {
  for (const c of SOLID) { const m = await solid(c.id, 90); let top = 0, n = 0, low = 65536; for (const v of m.data) if (v) { n++; if (v > top) top = v; if (v < low) low = v; } assert.ok(n > m.data.length * 0.04, c.id); assert.ok(top > 65000 && (c.file || low < 50000), // a plain gear is a flat plate
      `${c.id} ${low}..${top}`); const e = c.draw ? 4 : 0; assert.ok(Math.abs((m.gw - e) / (m.gh - e) / ratio(c.id) - 1) < 0.12, c.id); } // drawings have a two pixel border
});
test('one 3D design of each kind can be cut without leaving the board', async () => {
  const kinds = new Map(three.map((t) => [t.id.split('-')[0], t])); assert.ok(kinds.size >= 9);
  for (const t of kinds.values()) {
    const v = Object.fromEntries(Object.entries(t.fields).filter(([k]) => k === 'w').map(([k, f]) => [k, f[3]])), r = design(t, v), maps = {}; for (const id of t.clips({})) maps[assetId(id)] = await solid(id, 160);
    const models = r.objects.filter((o) => o.body).map((o) => { const b = { height: o.body.height, base: o.body.base, combine: o.body.combine, bounds: { x0: o.x - o.w / 2, y0: o.y - o.h / 2, x1: o.x + o.w / 2, y1: o.y + o.h / 2 } }; if (o.type === 'relief') return { ...b, ...maps[o.asset], w: o.w, h: o.h, height: o.body.height, kind: 'map', inv: mat.inv([1, 0, 0, 1, o.x, o.y]) }; return { ...b, kind: 'body', profile: o.body.profile, angle: 45, polys: [[[b.bounds.x0, b.bounds.y0], [b.bounds.x1, b.bounds.y0], [b.bounds.x1, b.bounds.y1], [b.bounds.x0, b.bounds.y1]]] }; });
    for (const [f, tool, step] of [[rough3d, 't6', 0.45], [finish3d, 'b3', 0.3]]) {
      const out = f({ tool: TOOLS.find((q) => q.id === tool), doc: 3, stepover: step, ramp: 4, climb: true, allowance: f === rough3d ? 0.4 : 0, area: 'model', dir: 'x', stock: r.stock }, models); assert.deepEqual(out.warnings, [], t.id);
      let low = 0, n = 0; for (const c of out.sections[0].cuts) for (const p of c.pts || c.path || c) { if (p[2] < low) low = p[2]; n++; } if (f === rough3d && !n) continue; /* grooves narrower than the roughing bit are left to finishing */ assert.ok(n > 50, `${t.id} ${n}`); assert.ok(low < -1 && low > -r.stock.t + 1, `${t.id} goes down to ${low} in ${r.stock.t}`);
    }
  }
});
