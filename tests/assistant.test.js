import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { S, settings, undo, latest } from '../web/js/state.js';
import { FONTS, addFont } from '../web/js/core/shapes.js';
import { assistant } from '../web/js/assistant.js';

const { millflyServer } = createRequire(import.meta.url)('../web/mcp/server.cjs'), info = JSON.parse(readFileSync(new URL('../web/mcp/tools.json', import.meta.url)));
for (const [id] of FONTS) { const b = readFileSync(new URL(`../web/fonts/${id}.ttf`, import.meta.url)); addFont(id, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
let locked = '';
const call = assistant({ importSVG: () => ({ items: [] }), picture: (sim, labels) => `${sim.nx}|${labels}`, free: () => { if (locked) throw new Error(locked); }, changed: () => {} });
const good = async (name, args) => { const r = await call(name, args); assert.ok(!r.error, r.text); return JSON.parse(r.text); }, bad = async (name, args, re) => { const was = JSON.stringify(S.doc), r = await call(name, args); assert.ok(r.error, 'should be refused'); assert.match(r.text, re); assert.equal(JSON.stringify(S.doc), was, 'nothing changed'); };
/** Everything the server answers to these messages. */
const talk = (messages, reply = { text: 'hi' }) => { const out = [], take = millflyServer(info, '1.2.3', (n, a, done) => done(reply), (s) => { assert.ok(!s.includes('\n')); out.push(JSON.parse(s)); }); for (const m of messages) take(typeof m === 'string' ? m : JSON.stringify({ jsonrpc: '2.0', ...m })); return out; };

test('MCP: the handshake of older apps', () => {
  const [a, b, c, d] = talk([{ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { method: 'notifications/initialized' }, { id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, { id: 'x', method: 'tools/list' }, { id: 0, method: 'ping' }]);
  assert.equal(a.result.protocolVersion, '2025-06-18'); assert.equal(a.result.serverInfo.version, '1.2.3'); assert.equal(b.result.protocolVersion, '2025-11-25');
  assert.equal(c.id, 'x'); assert.equal(c.result.tools.length, info.tools.length); assert.ok(!('resultType' in c.result)); assert.deepEqual(d, { jsonrpc: '2.0', id: 0, result: {} });
});
test('MCP: requests that carry their version', () => {
  const meta = (v = '2026-07-28') => ({ _meta: { 'io.modelcontextprotocol/protocolVersion': v, 'io.modelcontextprotocol/clientCapabilities': {} } });
  const [a, b, c, d] = talk([{ id: 1, method: 'server/discover', params: meta() }, { id: 2, method: 'tools/list', params: meta() }, { id: 3, method: 'tools/call', params: { name: 'get_project', ...meta() } }, { id: 4, method: 'tools/list', params: meta('1900-01-01') }]);
  assert.ok(a.result.supportedVersions.includes('2026-07-28') && a.result.ttlMs && a.result.cacheScope); assert.equal(b.result.resultType, 'complete'); assert.ok(b.result.ttlMs); assert.equal(c.result.resultType, 'complete');
  assert.equal(d.error.code, -32022); assert.equal(d.error.data.requested, '1900-01-01');
});
test('MCP: mistakes, pictures and a closed Millfly', () => {
  assert.deepEqual(talk(['{oops', '[]', { id: 1, method: 'nope' }, { id: 2, method: 'tools/call', params: { name: 'start_machine' } }]).map((m) => m.error.code), [-32700, -32600, -32601, -32602]);
  const use = { id: 1, method: 'tools/call', params: { name: 'preview_image' } }, [a] = talk([use], { text: 't', image: 'AAAA' }), [b] = talk([use], null);
  assert.deepEqual(a.result.content[1], { type: 'image', data: 'AAAA', mimeType: 'image/png' }); assert.equal(a.result.isError, false); assert.ok(b.result.isError); assert.match(b.result.content[0].text, /open Millfly/);
});
test('AI apps have no tool that reaches the machine or the disk', () => {
  assert.deepEqual(info.tools.map((t) => t.name), ['search_designs', 'search_clipart', 'list_bits_and_materials', 'create_from_design', 'create_job', 'get_project', 'edit_project', 'check_project', 'preview_image']);
  assert.ok(info.tools.every((t) => t.inputSchema.type === 'object' && t.annotations.openWorldHint === false));
  assert.ok(!/grbl|callNative|fetch\(/.test(readFileSync(new URL('../web/js/assistant.js', import.meta.url), 'utf8')));
});
test('AI: every listed tool works', async () => { await good('create_job', { job: 'pocket', width: 50, height: 30, depth: 3, sheet: { thickness: 10 } }); for (const t of info.tools) if (t.annotations.readOnlyHint) { const r = await call(t.name, {}); assert.ok(!r.error, `${t.name}: ${r.text}`); } });
test('AI: a sign from a design, checked, and undone', async () => {
  const before = JSON.stringify(S.doc), f = await good('search_designs', { query: 'sign' }); assert.ok(f.found > 1 && f.designs[0].values);
  const r = await good('create_from_design', { design: 'sign', values: { a: 'Hello', w: 300, t: 16 }, material: 'oak' });
  assert.equal(r.project.sheet.thickness, 16); assert.equal(r.project.material, 'oak'); assert.ok(r.project.shapes.some((o) => o.text === 'Hello'));
  const c = await good('check_project'); assert.ok(c.ok, JSON.stringify(c.problems)); assert.ok(c.bits_in_order.length);
  assert.match((await call('preview_image', { labels: true })).image, /\|true$/);
  undo(); assert.equal(JSON.stringify(S.doc), before);
  await bad('create_from_design', { design: 'sign', values: { w: 1e6 } }, /from 120 to 560/); await bad('create_from_design', { design: 'sign', values: { nope: 1 } }, /no value "nope"/); await bad('create_from_design', { design: 'x' }, /no design/);
});
test('AI: simple jobs are clean in the simulation', async () => {
  for (const a of [{ job: 'part', width: 80, height: 50, corner_radius: 8 }, { job: 'part', shape: 'circle', width: 60 }, { job: 'opening', width: 40, height: 40 }, { job: 'pocket', width: 60, height: 40, depth: 4 }, { job: 'holes', hole: 8, columns: 3, rows: 2, spacing_x: 20, spacing_y: 20 }, { job: 'flatten', width: 120, height: 80, depth: 0.5 }]) {
    await good('create_job', { ...a, sheet: { thickness: 12 }, material: 'ply' }); const c = await good('check_project'); assert.ok(c.ok, a.job + JSON.stringify(c.problems));
  }
  await bad('create_job', { job: 'pocket', width: 60, height: 40, depth: 20, sheet: { thickness: 12 } }, /depth must be from/); await bad('create_job', { job: 'part', width: 60, height: 40, sheet: {} }, /thickness/); await bad('create_job', { job: 'opening', width: 2, height: 2, sheet: { thickness: 5 } }, /does not fit/);
});
test('AI: editing is one undo step, and all or nothing', async () => {
  await good('create_job', { job: 'part', width: 160, height: 100, sheet: { thickness: 12 } }); const was = JSON.stringify(S.doc), part = S.doc.objects[0].id;
  const r = await good('edit_project', { name: 'Tag', add_shapes: [{ type: 'text', ref: 't', text: 'Tools', font: 'Lobster', max_width: 100, max_height: 40 }, { type: 'clipart', ref: 'c', clip: 'Animals/Fox', width: 20, y: 30 }, { type: 'ellipse', ref: 'h', x: 40, y: 100, width: 5 }],
    add_toolpaths: [{ type: 'vcarve', shapes: ['t', 'c'], depth: 3 }, { type: 'drill', shapes: ['h'], through: true }], change_shapes: [{ id: part, corner_radius: 10 }] });
  const t = S.doc.objects.find((o) => o.id === r.new_shapes.t); assert.ok(t.w <= 100.5 && t.h <= 40.5 && Math.max(t.w / 100, t.h / 40) > 0.98); assert.equal(S.doc.objects[0].r, 10); assert.ok(Math.abs(S.doc.objects.find((o) => o.id === r.new_shapes.c).w - 20) < 0.01);
  assert.equal(S.doc.ops.at(-1).type, 'profile', 'cutting out stays last'); const c = await good('check_project'); assert.ok(c.ok, JSON.stringify(c.problems));
  undo(); assert.equal(JSON.stringify(S.doc), was);
  await bad('edit_project', { name: 'x', add_shapes: [{ type: 'rect', width: 10, height: 10 }], add_toolpaths: [{ type: 'pocket', shapes: ['gone'] }] }, /no shape "gone"/);
  await bad('edit_project', { add_toolpaths: [{ type: 'vcarve', shapes: [part], bit: 't6' }] }, /cannot be used/); await bad('edit_project', { sheet: { thickness: 'thin' } }, /must be a number/); await bad('edit_project', { add_shapes: [{ type: 'clipart', clip: 'No/Such' }] }, /search_clipart/);
});
test('AI: the check finds what is wrong, and speeds saved with the bits stay as they are', async () => {
  const bits = JSON.stringify(settings.tools); await good('create_job', { job: 'pocket', width: 40, height: 40, depth: 9, bit: 't2', sheet: { thickness: 12 } });
  assert.match(JSON.stringify((await good('check_project')).problems), /cutting length/); const id = S.doc.objects[0].id;
  await good('edit_project', { change_shapes: [{ id, x: 5 }], change_toolpaths: [{ id: S.doc.ops[0].id, bit: 't6' }] }); const c = await good('check_project'); assert.match(JSON.stringify(c.problems), /past the edge/); assert.ok(!/cutting length/.test(JSON.stringify(c.problems)));
  await good('edit_project', { material: 'alu', sheet: { width: 1500 } }); assert.equal(S.doc.stock.w, 1500); assert.equal(JSON.stringify(settings.tools), bits); await latest();
});
test('AI: a relief is added and carved', async () => {
  await good('create_job', { job: 'part', width: 100, height: 100, sheet: { thickness: 16 } });
  await good('edit_project', { add_shapes: [{ type: 'relief', ref: 'r', clip: 'Animals/Fox', width: 50, relief_height: 6 }], add_toolpaths: [{ type: 'rough3d', shapes: ['r'] }, { type: 'finish3d', shapes: ['r'] }] });
  const c = await good('check_project'); assert.ok(c.ok, JSON.stringify(c.problems)); assert.deepEqual(S.doc.ops.map((o) => o.type), ['rough3d', 'finish3d', 'profile']);
});
test('AI: nothing changes while the machine is in use', async () => { locked = 'A job is running'; try { for (const [n, a] of [['create_job', { job: 'part', width: 50, height: 50, sheet: { thickness: 6 } }], ['create_from_design', { design: 'sign' }], ['edit_project', { name: 'x' }]]) await bad(n, a, /job is running/); } finally { locked = ''; } });
