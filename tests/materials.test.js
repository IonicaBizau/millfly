import test from 'node:test';
import assert from 'node:assert/strict';
import { S, settings, setDoc, blank, add, addOp, setBit, speeds, commit, undo, redo, tune, setMaterial, forget, saveMaterial, deleteMaterial, material, materialItems, toolById, serialize, deserialize, opById, resetHistory } from '../web/js/state.js';
import { cleanMaterial } from '../web/js/core/library.js';

const open = (type = 'pocket', tool = 't6') => { for (const t of settings.tools) delete t.cuts; const d = blank(); d.objects = [{ id: 'a', type: 'rect', x: 50, y: 50, w: 40, h: 40, rot: 0, name: 'A' }]; setDoc(d); const o = setBit(addOp(type, ['a']), tool); commit(); resetHistory(); return o; };
const edit = (o, k, v) => { tune(o, k, v); commit(); }, cuts = (t = 't6') => toolById(t).cuts, next = (type, tool = 't6') => setBit(addOp(type, ['a']), tool);

test('what is changed in a toolpath is used by the next one with the same bit and material', () => {
  const o = open(), auto = speeds(o); edit(o, 'feed', 1234); edit(o, 'doc', 1.7); edit(o, 'stepover', 0.33);
  assert.deepEqual(cuts(), { pine: { feed: 1234, doc: 1.7, step: 0.33 } });
  const p = next('pocket'); assert.equal(p.feed, null); assert.equal(speeds(p).feed, 1234); assert.equal(speeds(p).doc, 1.7); assert.equal(p.stepover, 0.33); assert.equal(speeds(p).rpm, auto.rpm);
  assert.notEqual(speeds(next('pocket', 't3175')).feed, 1234);
});
test('each material keeps its own values, and they come back', () => {
  const o = open(); edit(o, 'feed', 1234); edit(o, 'doc', 3); edit(o, 'stepover', 0.33);
  assert.equal(setMaterial('alu'), true); assert.equal(o.doc, null); assert.ok(speeds(o).doc < 0.6, 'the softwood depth is not used in aluminium'); assert.equal(o.stepover, 0.45);
  edit(o, 'feed', 400); setMaterial('pine'); assert.equal(speeds(o).feed, 1234); assert.equal(speeds(o).doc, 3); assert.equal(o.stepover, 0.33); setMaterial('alu'); assert.equal(speeds(o).feed, 400);
});
test('values from an older project are kept when the material changes', () => { const o = open(); o.feed = 777; commit(); setMaterial('oak'); setMaterial('pine'); assert.equal(speeds(o).feed, 777); });
test('undo and redo also change what is remembered', () => {
  const id = open().id, get = () => (cuts() || {}).pine; edit(opById(id), 'feed', 1000); edit(opById(id), 'feed', 1100);
  undo(); assert.equal(opById(id).feed, 1000); assert.deepEqual(get(), { feed: 1000 }); undo(); assert.equal(opById(id).feed, null); assert.equal(get(), undefined);
  redo(); assert.deepEqual(get(), { feed: 1000 }); redo(); assert.deepEqual(get(), { feed: 1100 }); undo(); undo(); assert.equal(get(), undefined);
  for (const v of [900, 950, 1000]) { tune(opById(id), 'feed', v); commit('feed'); } undo(); assert.equal(opById(id).feed, null); assert.equal(get(), undefined, 'arrow keys are one step');
});
test('flattening and fine passes do not change pockets', () => {
  const s = open('surface'); edit(s, 'doc', 1); edit(s, 'stepover', 0.8); const p = next('pocket'); assert.equal(p.stepover, 0.45); assert.notEqual(speeds(p).doc, 1);
  const q = next('surface'); assert.equal(speeds(q).doc, 1); assert.equal(q.stepover, 0.8);
  const f = open('finish3d', 'b3'); edit(f, 'stepover', 0.07); assert.equal(next('rough3d', 'b3').stepover, 0.45); assert.equal(next('finish3d', 'b3').stepover, 0.07);
});
test('emptying a field or going back to the suggestions forgets', () => {
  const o = open(), auto = speeds(o).feed; edit(o, 'feed', 1234); edit(o, 'feed', null); assert.equal(cuts(), undefined); assert.equal(speeds(o).feed, auto);
  edit(o, 'feed', 1234); edit(o, 'stepover', 0.2); forget(o); assert.equal(cuts(), undefined); assert.equal(speeds(o).feed, auto); assert.equal(o.stepover, 0.45);
});
test('own materials: speeds of the one they cut like, then their own', () => {
  const o = open(), id = saveMaterial({ name: 'Beech', like: 'oak', color: '#aa7744' }); setMaterial('oak'); const oak = speeds(o); setMaterial(id); assert.equal(material().name, 'Beech'); assert.deepEqual(speeds(o), oak);
  assert.equal(materialItems()[0].items[0][1], 'Beech'); edit(o, 'feed', 640); assert.deepEqual(cuts()[id], { feed: 640 });
  const file = serialize(); deleteMaterial(id); assert.equal(S.doc.stock.mat, 'oak'); assert.equal(cuts(), undefined); undo(); assert.equal(material().id, 'oak', 'undo does not bring a deleted material back');
  deserialize(file); assert.equal(material().name, 'Beech'); assert.equal(S.doc.materials, undefined); assert.equal(settings.materials.length, 1); deserialize(file); assert.equal(settings.materials.length, 1);
});
test('materials from a file are checked', () => {
  const ok = { id: 'abc1', name: 'Beech', like: 'oak', color: '#aa7744' }; assert.deepEqual(cleanMaterial({ ...ok, evil: 1 }), ok);
  for (const bad of [null, {}, { ...ok, id: 'pine' }, { ...ok, id: '__proto__' }, { ...ok, name: ' ' }, { ...ok, name: 5 }]) assert.equal(cleanMaterial(bad), null);
  assert.deepEqual(cleanMaterial({ ...ok, like: 'x', color: 'red;' }), { ...ok, like: 'pine', color: '#c9a26b' });
  deserialize(JSON.stringify({ app: 'millfly', objects: [], stock: { mat: 'unknown9' } })); assert.equal(S.doc.stock.mat, 'pine');
});

test('a ball nose gets a finer step in a pocket, and a flat bit the usual one again', () => {
  const o = open('pocket', 't6'); setBit(o, 'b3'); assert.equal(o.stepover, 0.15); setBit(o, 't6'); assert.equal(o.stepover, 0.45);
  setBit(o, 'b3'); edit(o, 'stepover', 0.1); forget(o); assert.equal(o.stepover, 0.15);
});
