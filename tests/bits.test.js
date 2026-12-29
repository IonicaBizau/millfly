import test from 'node:test';
import assert from 'node:assert/strict';
import { settings, saveSettings, speeds, setBit, toolById, blank, withDoc, deserialize } from '../web/js/state.js';
import { SETS, bitName, sizeName, nameBits, cleanBit, bitShape } from '../web/js/core/bits.js';

test('bit names follow the units, typed names stay', () => {
  assert.equal(toolById('t3175').name, '3.175 mm end mill');
  toolById('t6').auto = false; toolById('t6').name = 'Blue one'; settings.units = 'in'; saveSettings();
  assert.equal(toolById('t3175').name, '1/8" end mill'); assert.equal(toolById('t2').name, '2 mm end mill'); assert.equal(toolById('t6').name, 'Blue one');
  settings.units = 'mm'; toolById('t6').auto = true; saveSettings(); assert.equal(toolById('t6').name, '6 mm end mill');
  assert.equal(sizeName(31.75, 'in'), '1 1/4"'); assert.equal(sizeName(25.4, 'in'), '1"'); assert.equal(bitName({ kind: 'end', d: 25 }, 'mm'), '25 mm surfacing bit');
});
test('ready-made sets are usable bits with different names', () => {
  for (const [u, [, bits]] of Object.entries(SETS)) { const l = bits.map((b, i) => ({ id: 'x' + i, auto: true, ...b })); nameBits(l, u); assert.equal(new Set(l.map((t) => t.name)).size, l.length); for (const t of l) assert.deepEqual(cleanBit(t), t); }
});
test('speeds: toolpath first, then the bit for this material, then the bit for all, then the suggestion', () => {
  const t = toolById('t6'), doc = blank(), op = { type: 'pocket', tool: 't6', stepover: 0.45 }, get = (o = op) => withDoc(doc, () => speeds(o)), auto = get();
  t.cuts = { '*': { feed: 1111, rpm: 9000, step: 0.3 }, pine: { feed: 2222, doc: 3 } };
  assert.equal(get().feed, 2222); assert.equal(get().rpm, 9000); assert.equal(get().doc, 3); assert.equal(get().plunge, auto.plunge); assert.equal(get({ ...op, feed: 700 }).feed, 700);
  doc.stock.mat = 'oak'; assert.equal(get().feed, 1111); doc.stock.mat = 'pine';
  assert.ok(get({ type: 'surface', tool: 't6' }).doc <= 0.5, 'flattening stays thin'); assert.equal(withDoc(doc, () => setBit({ ...op }, 't6')).stepover, 0.3); delete t.cuts;
});
test('bits from a file are checked', () => {
  for (const bad of [null, {}, { id: 'a', name: 'x', kind: 'toString', d: 3 }, { id: 'a', name: 'x', kind: 'end', d: -1 }, { id: 'a', name: 'x', kind: 'end', d: '3' }]) assert.equal(cleanBit(bad), null);
  const c = cleanBit({ id: 'a', name: 'x', kind: 'end', d: 3, evil: 1, cuts: { pine: { feed: 'fast', rpm: 1e9, doc: 1 }, oak: null } }); assert.ok(!('evil' in c)); assert.deepEqual(c.cuts, { pine: { doc: 1 } });
  const n = settings.tools.length; deserialize(JSON.stringify({ app: 'millfly', objects: [], ops: [], bits: [{ id: 'new1', name: 'Mine', kind: 'end', d: 7 }, { id: 'new2', name: 'Bad', kind: 'end', d: 0 }] })); assert.equal(settings.tools.length, n + 1);
});
test('full length: kept when it makes sense, and the drawing follows the sizes', () => {
  const b = { id: 'a', name: 'x', kind: 'end', d: 6, flute: 22, flutes: 2 };
  assert.equal(cleanBit({ ...b, len: 50 }).len, 50); for (const len of [10, '50', 1e9, null]) assert.ok(!('len' in cleanBit({ ...b, len })));
  assert.equal(bitShape({ ...b, len: 60 }).len, 60); assert.ok(bitShape(b).len > 22);
  for (const [, bits] of Object.values(SETS)) for (const t of [...bits, { ...bits[0], len: bits[0].flute }]) { const s = bitShape(t); assert.ok(s.p.every(([z, r], i) => isFinite(z) && isFinite(r) && r >= 0 && (!i || z >= s.p[i - 1][0] - 1e-9)), JSON.stringify(t)); assert.ok(Math.abs(Math.max(...s.p.filter((q) => q[0] <= s.cut).map((q) => q[1])) - t.d / 2) < 1e-9); }
});
