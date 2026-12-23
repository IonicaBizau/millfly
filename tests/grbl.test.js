import test from 'node:test';
import assert from 'node:assert/strict';
import { Grbl } from '../web/js/grbl/controller.js';
import { VirtualPort } from '../web/js/grbl/ports.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 8000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout: ' + f); await sleep(10); } };
const setup = async (o) => { const g = new Grbl(), p = new VirtualPort({ speed: 60, ...o }); await g.connect(p); return { g, p }; };
const lines = (n) => 'G21G90\nG0Z5\nM3S9000\n' + Array.from({ length: n }, (_, i) => `G1X${(i % 40) * 0.25}Y${i % 7}F2000`).join('\n') + '\nG0Z5\nM5\nM2\n';

test('streams a long job without overflowing the buffer', { concurrency: true }, async () => {
  const { g, p } = await setup();
  assert.equal(g.settings[130], 400); assert.equal(g.rx, 128);
  let end; g.listen('end', (w) => { end = w; });
  g.start([{ gcode: lines(1500) }]);
  await until(() => end, 20000);
  assert.equal(end, 'done'); assert.equal(p.overflow, false);
  assert.ok(p.maxRx > 90, 'buffer kept full: ' + p.maxRx);
  assert.ok(Math.abs(g.wpos[2] - 5) < 0.01);
  await g.disconnect();
});
test('waits between bits and continues', async () => {
  const { g } = await setup();
  let end, change; g.listen('end', (w) => { end = w; }).listen('toolchange', (t) => { change = t; });
  g.start([{ gcode: lines(20) }, { gcode: lines(20), tool: 'b' }]);
  await until(() => change); assert.equal(change.tool, 'b'); assert.ok(!end);
  await g.zero('Z'); g.continueJob();
  await until(() => end); assert.equal(end, 'done');
  await g.disconnect();
});
test('bit change: lifts, moves to the front, tells, then returns high up', async () => {
  const { g, p } = await setup({ speed: 20 });
  let end, told = 0, at, low = 99; g.listen('end', (w) => { end = w; }).listen('toolchange', () => { told++; at = g.wpos; });
  const prog = (x) => ({ gcode: `G21G90\nG0Z5\nM3S9000\nX${x}Y60\nG1Z-2F600\nX${x + 10}F2000\nG0Z5\nM5\n` });
  g.start([prog(10), prog(80)], { park: { x: 50, y: 2, z: 30, min: 4.9, feed: 3000 } });
  await until(() => told); assert.equal(g.state, 'Idle');
  [50, 2, 30].forEach((v, i) => assert.ok(Math.abs(at[i] - v) < 0.02, String(at)));
  await g.jogTo([null, null, 1], 800); await g.still(); await g.zero('Z'); // a longer bit
  const t = setInterval(() => { const w = p.m.map((v, i) => v - p.wco[i]); if (w[1] > 4 && w[1] < 58) low = Math.min(low, w[2]); }, 5);
  g.continueJob(); g.continueJob(); await until(() => end); clearInterval(t);
  assert.equal(end, 'done'); assert.equal(told, 1); assert.ok(low > 29.9 && low < 99, 'crossed at ' + low);
  await g.disconnect();
});
test('stop works while moving to the bit change', async () => {
  const { g } = await setup({ speed: 2 });
  let end, told = 0; g.listen('end', (w) => { end = w; }).listen('toolchange', () => { told++; });
  g.start([{ gcode: 'G21G90\nG0Z5\nX5\n' }, { gcode: 'G0X9\n' }], { park: { x: 200, y: 0, z: 30, min: 4.9, feed: 1500 } });
  await until(() => g.job && g.job.moving && g.state === 'Jog'); await g.stop(); assert.equal(end, 'stopped'); await sleep(700);
  assert.equal(told, 0); assert.equal(g.state, 'Idle'); assert.ok(g.wpos[0] < 199);
  await g.disconnect();
});
test('pause holds; stop keeps the position and lifts the bit', async () => {
  const { g } = await setup({ speed: 4 });
  let end; g.listen('end', (w) => { end = w; });
  g.start([{ gcode: 'G21G90\nG1X100Z-2F1500\nX0\nX100\nX0\nX100\nX0' }]);
  await until(() => g.state === 'Run'); g.pause(); await until(() => g.state === 'Hold');
  await sleep(250); const x = g.wpos[0]; await sleep(400); assert.equal(g.wpos[0], x);
  g.resume(); await until(() => g.state === 'Run');
  await g.stop(); await until(() => end); assert.equal(end, 'stopped');
  await until(() => g.state === 'Idle' && g.wpos[2] > 2);
  await g.disconnect();
});
test('stop lifts the bit clear of the surface from any depth', async () => {
  for (const [head, feed, z, top] of [['G21G90\nG0Z5', 'F1500', -11, 5], ['G20G90\nG0Z0.2', 'F60', -0.4, 5.08]]) {
    const { g } = await setup({ speed: 8 });
    let end; g.listen('end', (w) => { end = w; });
    g.start([{ gcode: `${head}\nG1Z${z}${feed}\n` + 'X4\nX0\n'.repeat(40) }]);
    await until(() => g.wpos[2] < -9.9); await g.stop(); assert.equal(end, 'stopped');
    await until(() => g.state === 'Idle' && Math.abs(g.wpos[2] - top) < 0.02);
    await g.disconnect();
  }
});
test('a refused line stops the job', async () => {
  const { g } = await setup();
  let end, msg; g.listen('end', (w) => { end = w; }).listen('message', (m) => { msg = m; });
  g.start([{ gcode: 'G21G90\nG1X5' }]);
  await until(() => end); assert.equal(end, 'stopped'); assert.match(msg, /line 2 .*feed/);
  await g.disconnect();
});
test('a held jog stops when released', async () => {
  const { g, p } = await setup({ speed: 1 });
  g.startJog([1, 0, 0], 1500); await until(() => g.state === 'Jog'); await sleep(500);
  const at = p.m[0]; g.stopJog(); await until(() => g.state === 'Idle'); await sleep(250);
  const x = g.wpos[0]; assert.ok(p.m[0] - at < 0.5, 'ran on ' + (p.m[0] - at)); assert.ok(at - p.wco[0] > 8, 'reaches full speed');
  await sleep(400); assert.equal(g.wpos[0], x);
  await g.disconnect();
});
test('probing sets Z to the plate thickness', async () => {
  const { g } = await setup({ speed: 20 });
  const z = g.mpos[2]; await g.probeZ(12); await until(() => g.state === 'Idle'); await sleep(300);
  assert.ok(Math.abs(g.wpos[2] - 17) < 0.02, String(g.wpos[2])); assert.ok(Math.abs(g.mpos[2] - (z - 6 + 5)) < 0.02);
  await g.disconnect();
});
test('starts every job in absolute millimetres, whatever happened before', { concurrency: true }, async () => {
  const { g, p } = await setup(); let end; g.listen('end', (w) => { end = w; });
  g.send('G20G91').catch(() => {}); await sleep(100); p.st = 'Alarm'; p.say('ALARM:5'); await until(() => g.state === 'Alarm'); await g.unlock(); assert.ok(p.abs && !p.inch, 'unlock');
  await g.send('G20G91'); g.start([{ gcode: 'G0X5\nG0X5\nG0X5\n' }]); await until(() => end); assert.ok(Math.abs(p.m[0] - p.wco[0] - 5) < 0.01, String(p.m[0] - p.wco[0]));
  await g.disconnect();
});
test('a pause inside the program can be continued', { concurrency: true }, async () => {
  const { g, p } = await setup({ speed: 2 }); let end; g.listen('end', (w) => { end = w; });
  g.start([{ gcode: 'G0Z5\nG1X20F600\nX0\n' }]); await until(() => g.state === 'Run'); p.write('!'); await until(() => g.job.paused);
  g.resume(); await sleep(500); assert.equal(g.job && g.job.paused, false, 'does not pause again'); await until(() => end); assert.equal(end, 'done');
  await g.disconnect();
});
