import test from 'node:test';
import assert from 'node:assert/strict';
import { Grbl } from '../web/js/grbl/controller.js';
import { VirtualPort } from '../web/js/grbl/ports.js';
import { SelfTest, IDS, review } from '../web/js/grbl/selftest.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 9000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout: ' + f); await sleep(10); } };
const setup = async (o) => { const g = new Grbl(), p = new VirtualPort({ speed: 20, ...o }), t = new SelfTest(g), sent = []; g.listen('log', (l, d) => { if (d === 'out') sent.push(l); }); await g.connect(p); return { g, p, t, sent }; };
const near = (a, b, e = 0.02) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < e, `${a} want ${b}`));

test('machine test: connection, settings, motors, fast moves and homing', { concurrency: true }, async () => {
  const { g, p, t } = await setup(); const start = p.m.slice();
  await t.run('link'); assert.equal(t.results.link.s, 'ok', t.results.link.t);
  await t.run('settings'); assert.equal(t.results.settings.s, 'ok', JSON.stringify(t.review));
  let far = 0; const w = setInterval(() => { far = Math.max(far, p.m[2] - start[2]); }, 5);
  await t.run('z'); clearInterval(w); assert.ok(far > 4.9 && far < 5.01, 'Z travels ' + far); assert.equal(t.ask.id, 'z'); assert.ok(!t.results.z, 'waits for the answer');
  near(p.m, start); t.set('z', 'ok', 'fine'); assert.equal(t.ask, null);
  await t.run('fast'); assert.equal(t.ask.id, 'fast'); near(p.m, start);
  await t.run('home'); assert.equal(t.results.home.s, 'ok'); assert.ok(g.homed);
  assert.equal(t.room(0, 10), -1, 'homed at the end: only the way back is free'); assert.equal(t.room(2, 200), 0);
  await t.run('x'); assert.equal(t.ask.dir, -1); near(p.m, [-1, -1, -1]);
  await g.disconnect();
});
test('machine test: pause is checked by position', { concurrency: true }, async () => {
  const { g, p, t } = await setup({ speed: 2 }); const start = p.m.slice();
  await t.run('pause'); assert.equal(t.results.pause.s, 'ok', t.results.pause.t); near(p.m, start); assert.ok(p.abs, 'back to absolute moves');
  p.write = ((w) => (s) => w.call(p, s.replace('!', '')))(p.write); // a machine that ignores pause
  await t.run('pause'); assert.equal(t.results.pause.s, 'bad');
  await g.disconnect();
});
test('machine test: Stop halts the axes and the spindle', { concurrency: true }, async () => {
  const { g, p, t, sent } = await setup({ speed: 1 });
  let r = t.run('x'); await until(() => g.state === 'Jog'); await t.stop(); await r;
  assert.equal(t.results.x.s, 'stop'); const at = p.m.slice(); await sleep(700); near(p.m, at, 1e-6);
  await until(() => g.state === 'Idle'); assert.equal(t.busy, false);
  r = t.run('spindle', { min: 0, max: 10000 }); await until(() => p.rpm === 4000);
  assert.deepEqual(sent.slice(-5), ['M3S4000', 'G4P4', 'M3S10000', 'G4P4', 'M5'], 'the machine already knows when to switch off');
  const s = t.stop(); assert.equal(p.rpm, 0, 'at once'); await s; await r; await sleep(300); assert.equal(p.rpm, 0); assert.equal(t.results.spindle.s, 'stop');
  await g.disconnect();
});
test('machine test: spindle runs in two steps and stops', { concurrency: true }, async () => {
  const { g, p, t } = await setup(), seen = new Set(); const w = setInterval(() => seen.add(p.rpm), 5);
  await t.run('spindle', { min: 6000, max: 12000 }); clearInterval(w);
  assert.ok(seen.has(6000) && seen.has(12000)); assert.equal(p.rpm, 0); assert.equal(t.ask.id, 'spindle');
  await g.disconnect();
});
test('machine test: measured distance gives better steps per mm', { concurrency: true }, async () => {
  const { g, p, t } = await setup(); const start = p.m.slice(); let lost = 0; t.moved = () => { lost++; };
  await t.run('dist', 0); near(p.m, [start[0] + 100, start[1], start[2]]);
  const r = await t.measured(98); near(p.m, start);
  assert.ok(Math.abs(r.off + 2) < 1e-9); assert.equal(r.now, 800); assert.equal(r.next, 816.327); assert.equal(t.results.dist.s, 'warn');
  await t.setSteps(0, r.next); assert.equal(p.set[100], 816.327); assert.ok(!t.results.dist && lost, 'has to be measured and zeroed again');
  for (const [i, mm] of [[0, 100], [1, 100.2], [2, 20]]) { await t.run('dist', i); await t.measured(mm); }
  assert.equal(t.results.dist.s, 'ok', t.results.dist.t);
  await t.reverse(1); assert.equal(p.set[3], 2); await t.reverse(1); assert.equal(p.set[3], 0);
  await g.disconnect();
});
test('machine test: switches, touch plate and emergency stop', { concurrency: true }, async () => {
  const { g, p, t } = await setup();
  let r = t.run('switches'); await until(() => t.pins); p.press('X'); await until(() => t.pins.ask === 1);
  await sleep(300); assert.equal(t.pins.wrong, '', 'the same press is not counted twice');
  await sleep(700); p.press('Z'); await until(() => t.pins.wrong === 'Z'); t.next('swap'); await sleep(1000); p.press('Z'); await r;
  assert.equal(t.results.switches.s, 'bad'); assert.match(t.results.switches.t, /swapped: Y/);
  r = t.run('switches'); await until(() => t.pins.ask === 0); p.st = 'Alarm'; p.say('ALARM:1'); // hard limits on
  await until(() => t.pins.locked); await t.free(); assert.equal(t.pins.ask, 1); t.next('none'); t.next('none'); await r; assert.equal(t.results.switches.s, 'warn');
  await until(() => g.state === 'Idle');
  r = t.run('probe'); await sleep(250); p.press('P'); await r; assert.equal(t.results.probe.s, 'ok');
  r = t.run('estop'); await sleep(50); p.press('E'); await r; assert.equal(t.results.estop.s, 'ok');
  r = t.run('estop'); await sleep(50); p.onClose(); await r; assert.equal(t.results.estop.s, 'ok'); assert.equal(g.connected, false);
  await t.run('link'); assert.equal(t.results.link, undefined, 'nothing runs without a machine');
  assert.match(t.report(Object.fromEntries(IDS.map((i) => [i, i])), 'Test'), /estop: OK/);
});
test('machine test: reports trouble', { concurrency: true }, async () => {
  const { g, p, t } = await setup({ speed: 2 });
  const r = t.run('x'); await until(() => g.state === 'Jog'); p.q = []; p.st = 'Alarm'; p.say('ALARM:1'); await r;
  assert.equal(t.results.x.s, 'bad'); assert.match(t.results.x.t, /limit switch/); await t.run('y'); assert.match(t.results.y.t, /locked/);
  const bad = review({ ...g.settings, 32: 1, 20: 1, 22: 0, 101: 0, 30: 255 }); assert.deepEqual(bad.filter((q) => q.fix).map((q) => q.fix), [[32, 0], [20, 0]]); assert.equal(bad.length, 4);
  assert.equal(review({})[0].level, 'warn');
  await g.disconnect();
});
test('positions reported in inches are understood', { concurrency: true }, async () => {
  const g = new Grbl(); g.settings = {}; g.state = 'Idle';
  g.line('<Idle|MPos:1.000,0.000,0.000|FS:0,0|WCO:0.500,0.000,0.000>'); g.line('$13=1');
  near(g.wpos, [12.7, 0, 0]); g.line('<Idle|MPos:2.000,0.000,0.000|FS:10,0>'); near(g.wpos, [38.1, 0, 0]); assert.equal(g.feed, 254);
});
test('machine test: a stopped test never comes back', { concurrency: true }, async () => {
  await Promise.all([['dist', 0], ['fast'], ['pause'], ['x']].map(async ([id, arg]) => {
    const { g, t } = await setup({ speed: 1 }); const r = t.run(id, arg); await sleep(700); await t.stop(); await r; await sleep(1200);
    assert.equal(t.results[id].s, 'stop', id); assert.equal(t.ask, null, id); await g.disconnect();
  }));
});
