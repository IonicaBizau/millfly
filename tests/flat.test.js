import test from 'node:test';
import assert from 'node:assert/strict';
import { CLIP, FLAT } from '../web/js/art/index.js';
import { LOOSE } from '../web/js/art/loose.js';
import { TEMPLATES, design } from '../web/js/core/gallery.js';
import { pieces } from '../web/js/core/templates4.js';

const three = TEMPLATES.filter((t) => t.clips), flat = TEMPLATES.filter((t) => t.choices && !t.clips);

test('pictures that fall apart when cut out are the listed ones, and are not offered for cutting', () => {
  const not = ['Borders and corners', 'Frames and plaques', 'Arrows', 'Zodiac'];
  for (const c of FLAT) if (!not.includes(c.group)) assert.equal(pieces(c.id) > 1, LOOSE.has(c.id), c.id);
  for (const id of LOOSE) assert.ok(CLIP.has(id), id);
  for (const t of three.concat(flat)) assert.ok(t.choices(CLIP.get(t.fields.clip[2])), `${t.id} offers its own picture`);
});
test('flat designs never carve through the part, also when it is thin', () => {
  for (const t of flat.filter((q) => !q.fonts.length)) for (const k of [2, 3]) {
    const r = design(t, Object.fromEntries(Object.entries(t.fields).map(([n, f]) => [n, f[k]])));
    for (const [type, on, o = {}] of r.ops) { assert.ok(on.every((i) => r.objects[i]), `${t.id}: ${type}`); if (type === 'vcarve') assert.ok(o.depth > 0 && o.depth <= r.stock.t * 0.5, `${t.id} ${o.depth} in ${r.stock.t}`); if (type === 'pocket' && !o.through) assert.ok(o.depth < r.stock.t, t.id); }
  }
});
