// Tests a machine one function at a time. Knows nothing about the screen: it moves, watches, and keeps results.
import { RT } from './controller.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms)), AX = ['X', 'Y', 'Z'];
export const IDS = ['link', 'settings', 'switches', 'probe', 'x', 'y', 'z', 'home', 'pause', 'fast', 'dist', 'spindle', 'estop'];
/** Travel used by the tests, in mm. */
export const REACH = { x: 10, y: 10, z: 5, pause: 40, fast: 50, distX: 100, distY: 100, distZ: 20 };

/** Settings that would get in the way of milling. fix: [number, value] when one change solves it. */
export function review(s) {
  const out = [], add = (level, text, fix) => out.push({ level, text, fix });
  if (s[100] === undefined && s[110] === undefined) { add('warn', 'The settings could not be read, so they were not checked.'); return out; }
  AX.forEach((a, i) => {
    if (!(s[100 + i] > 0)) add('bad', `${a} has no steps per mm ($${100 + i}).`);
    if (!(s[110 + i] > 0)) add('bad', `${a} has no top speed ($${110 + i}).`);
    if (s[120 + i] < 10) add('warn', `${a} speeds up very slowly ($${120 + i}=${s[120 + i]}).`);
    if (!(s[130 + i] > 0)) add('warn', `${a} has no travel length ($${130 + i}).`);
  });
  if (s[32] === 1) add('bad', 'Laser mode is on. The spindle would stop during quick moves.', [32, 0]);
  if (s[20] === 1 && !s[22]) add('bad', 'Soft limits are on without homing, so moves may be refused.', [20, 0]);
  if (s[30] !== undefined && s[30] < 1000) add('warn', `The top spindle speed is set to ${s[30]} rpm ($30). Every speed in a job would mean full speed.`);
  return out;
}

export class SelfTest {
  constructor(g) {
    this.g = g; this.results = {}; this.running = null; this.halting = false; this.ask = null; this.pins = null;
    this.changed = () => {}; // something to redraw
    this.moved = () => {}; // the zero point can no longer be trusted
    let why = '';
    g.listen('message', (t, k) => { if (k === 'bad') why = t; })
      .listen('state', () => {
        if (this.on === 'estop' && (g.state === 'off' || g.state === 'Alarm')) this.pressed(g.state === 'off' ? 'It cut the connection' : 'It locked the machine');
        else if (this.on === 'switches' && g.state === 'Alarm') this.tripped();
        else if (!g.connected) this.fail(new Error('The machine was disconnected'));
        else if (g.state === 'Alarm') this.fail(new Error(why || 'The machine locked itself'));
      })
      .listen('log', (l, dir) => { if (this.on === 'estop' && dir === 'in' && /^(Grbl|FluidNC)/i.test(l)) this.pressed('It restarted the controller'); })
      .listen('status', () => this.watch());
  }
  get on() { return this.running && this.running.id; }
  get busy() { return !!this.running || this.halting; }
  set(id, s, t) { this.results[id] = { s, t }; if (this.ask && this.ask.id === id) this.ask = null; this.changed(); }
  clear(...ids) { for (const i of ids) delete this.results[i]; this.changed(); }
  fail(e) { if (this.running) this.running.no(e); }

  /** Which way there is room for a move: +1, -1, or 0. Unknown positions count as free. */
  room(i, d) {
    const g = this.g, T = g.settings[130 + i], p = g.mpos[i];
    if (!g.homed || !T) return 1;
    // GRBL counts down from the switches, or up from zero
    const up = p > 0.5 || (Math.abs(p) <= 0.5 && ((g.settings[23] || 0) >> i) & 1), lo = up ? 0 : -T, hi = up ? T : 0;
    return p + d <= hi ? 1 : p - d >= lo ? -1 : 0;
  }
  way(i, d) { const w = this.room(i, d); if (!w) throw new Error(`There is no room to move ${AX[i]} by ${d} mm. Move it to the middle first.`); return w; }

  /** Run one test. Ends when it is done, fails, or is stopped; never rejects. */
  async run(id, arg) {
    const g = this.g;
    if (this.busy || g.job || !g.connected) return;
    if (!['estop', 'link', 'settings'].includes(id) && g.state !== 'Idle') { this.set(id, 'bad', g.state === 'Alarm' ? 'The machine is locked. Home or unlock it first.' : 'Wait until the machine stands still.'); return; }
    this.ask = null; delete this.results[id];
    try { await this.guard(id, () => this['do_' + id](arg)); } catch (e) { this.set(id, e.stopped ? 'stop' : 'bad', e.message); }
  }
  /** Do something that ends early when the machine locks, disconnects or is stopped. */
  async guard(id, f) {
    const r = (this.running = { id }), off = new Promise((_, no) => { r.no = no; });
    this.changed();
    try { await Promise.race([f(), off]); } finally { if (this.running === r) this.running = null; this.changed(); }
  }
  /** Wait for the person; `running.ok()` ends it. */
  hold() { return new Promise((ok) => { this.running.ok = ok; }); }
  /** Stop whatever is moving. The spindle is cut at once; axes slow down first so the position is kept. */
  async stop() {
    const id = this.on; if (!id) return;
    this.halting = true;
    this.fail(Object.assign(new Error('Stopped'), { stopped: true }));
    if (id === 'spindle' || id === 'home') { this.g.emergency(); await wait(700); } else if (!['switches', 'probe', 'estop'].includes(id)) await this.g.stop(true);
    this.halting = false; this.changed();
  }
  async go(d, feed) { await this.g.jog(d, feed); await this.still(); }
  /** Wait until nothing moves. Throws when this test was stopped meanwhile, so nothing after it runs. */
  async still() { const r = this.running; await this.g.still(); if (!r || this.running !== r) throw new Error('Stopped'); }
  speed(i, want) { return Math.min(want, this.g.settings[110 + i] || want); }

  // ---------- automatic ----------
  async do_link() {
    const g = this.g, t = []; let late = false;
    for (let i = 0; i < 20 && !late; i++) { const a = Date.now(); await Promise.race([g.send('G4P0'), wait(3000).then(() => { late = Date.now() - a >= 2900; })]); t.push(Date.now() - a); }
    if (late) { this.set('link', 'bad', 'An answer was missing. Try another USB cable or port, and keep the cable away from the spindle.'); return; }
    const avg = Math.round(t.reduce((a, b) => a + b, 0) / t.length), top = Math.max(...t);
    this.set('link', top > 700 ? 'warn' : 'ok', `${g.version || 'GRBL'}: 20 of 20 commands answered, ${avg} ms on average${top > 700 ? `, but one took ${top} ms` : ''}`);
  }
  async do_settings() {
    const g = this.g; await g.send('$$');
    const l = (this.review = review(g.settings));
    this.set('settings', l.some((q) => q.level === 'bad') ? 'bad' : l.length ? 'warn' : 'ok', l.length ? `${l.length} thing${l.length > 1 ? 's' : ''} to look at` : 'Nothing in the way of milling');
  }
  async do_home() {
    const g = this.g;
    if (!g.settings[22]) { this.set('home', 'skip', 'Homing is not set up on this machine'); return; }
    this.moved(); await g.home(); await this.still();
    this.set('home', 'ok', 'All end switches were found');
  }
  /** Hold in the middle of a slow move, check that nothing moves, go on, check the end position. */
  async do_pause() {
    const g = this.g, d = REACH.pause, w = this.way(0, d), from = g.mpos[0], r = this.running, gone = () => Math.abs(g.mpos[0] - from);
    const until = async (f, ms, why) => { const t = Date.now(); while (!f()) { if (this.running !== r) throw new Error('Stopped'); if (Date.now() - t > ms) throw new Error(why); await wait(20); } };
    g.send(`G21G91G1X${w * d}F${this.speed(0, 600)}`).catch(() => {}); g.send('G90').catch(() => {});
    await until(() => gone() > 3, 8000, 'The machine did not start to move.');
    g.raw(RT.hold);
    await until(() => g.state === 'Hold' && g.sub === 0, 4000, 'The machine did not pause.');
    await wait(300); const at = gone(); await wait(700);
    if (this.running !== r) return; // stopped meanwhile: never resume
    const still = Math.abs(gone() - at) <= 0.01;
    g.raw(RT.resume); await this.still();
    if (!still) throw new Error('The machine kept moving while paused.');
    if (at > d - 0.5) throw new Error('The pause came too late to tell. Run it again.');
    if (Math.abs(gone() - d) > 0.05) throw new Error(`It stopped ${Math.abs(gone() - d).toFixed(2)} mm away from its target.`);
    await this.go([-w * d, 0, 0], this.speed(0, 1500));
    this.set('pause', 'ok', 'It paused, stood still, and finished the move');
  }

  // ---------- the person watches ----------
  async axis(id, i) {
    const d = REACH[id], w = this.way(i, d), v = [0, 0, 0], f = this.speed(i, i === 2 ? 300 : 600), r = this.running;
    v[i] = w * d; await this.go(v, f); await wait(400);
    if (this.running !== r) return; // stopped: do not start the way back
    v[i] = -w * d; await this.go(v, f);
    this.ask = { id, dir: w };
  }
  do_x() { return this.axis('x', 0); }
  do_y() { return this.axis('y', 1); }
  do_z() { return this.axis('z', 2); }
  async do_fast() {
    const d = REACH.fast, x = this.way(0, d) * d, y = this.way(1, d) * d, g = this.g, l = [];
    for (let k = 0; k < 2; k++) l.push(`X${x}`, `Y${y}`, `X${-x}`, `Y${-y}`, `X${x}Y${y}`, `X${-x}Y${-y}`);
    for (let k = 0; k < 4; k++) l.push(`X${x / 2}`, `X${-x / 2}`, `Y${y / 2}`, `Y${-y / 2}`);
    const all = l.map((s) => g.send('G21G91G0' + s)); all.push(g.send('G90'));
    await Promise.all(all); await this.still();
    this.ask = { id: 'fast' };
  }
  async do_spindle(rpm) {
    const g = this.g, hi = rpm.max, lo = Math.min(Math.max(rpm.min || 0, hi * 0.4), hi);
    // all sent at once: the controller switches the spindle off by itself, even if this computer goes away
    await Promise.all([`M3S${Math.round(lo)}`, 'G4P4', `M3S${Math.round(hi)}`, 'G4P4', 'M5'].map((s) => g.send(s)));
    this.ask = { id: 'spindle' };
  }
  /** Move a known distance and wait there for a measurement. */
  async do_dist(i) {
    const d = REACH['dist' + AX[i]], w = this.way(i, d), v = [0, 0, 0]; v[i] = w * d;
    await this.go(v, this.speed(i, i === 2 ? 400 : 1500));
    this.ask = { id: 'dist', axis: i, dir: w, want: d };
  }
  /** Go back, then compare. Returns { axis, off (percent), now, next } with the better steps per mm. */
  async measured(mm) {
    const q = this.ask, g = this.g; if (!q || q.id !== 'dist' || this.busy || !(mm > 0)) return null;
    const v = [0, 0, 0], a = AX[q.axis]; v[q.axis] = -q.dir * q.want; this.ask = null;
    try { await this.guard('dist', () => this.go(v, this.speed(q.axis, q.axis === 2 ? 400 : 1500))); } catch (e) { this.set('dist', e.stopped ? 'stop' : 'bad', e.message); return null; }
    const off = (mm / q.want - 1) * 100, now = g.settings[100 + q.axis], D = (this.dist = { ...(this.dist || {}), [a]: off });
    this.set('dist', Object.values(D).some((k) => Math.abs(k) > 0.5) ? 'warn' : AX.some((k) => D[k] === undefined) ? 'part' : 'ok', Object.keys(D).map((k) => `${k} ${Math.abs(D[k]) < 0.05 ? 'exact' : `${D[k] > 0 ? '+' : ''}${D[k].toFixed(1)}%`}`).join(', '));
    return { axis: q.axis, off, now, next: now ? Math.round(((now * q.want) / mm) * 1000) / 1000 : null };
  }
  async setSteps(i, value) { const g = this.g; await g.send(`$${100 + i}=${value}`); g.settings[100 + i] = value; g.homed = false; if (this.dist) delete this.dist[AX[i]]; this.moved(); this.clear('dist'); }
  /** Turn one motor's direction around. Homing goes the other way too, so it has to be tested again. */
  async reverse(i) { const g = this.g, v = (g.settings[3] || 0) ^ (1 << i); await g.send(`$3=${v}`); g.settings[3] = v; g.homed = false; this.moved(); this.clear('xyz'[i], 'home'); }

  // ---------- the person presses something ----------
  /** Asks for one switch after another, so a swapped wire shows. */
  async do_switches() {
    const p = (this.pins = { ask: 0, got: {}, stuck: AX.filter((a) => this.g.pins.includes(a)), hold: '', wrong: '', locked: false }); this.changed();
    await this.hold();
    const by = (k) => AX.filter((a) => p.got[a] === k), swap = by('swap'), none = by('none');
    this.set('switches', swap.length ? 'bad' : none.length === 3 ? 'skip' : none.length || p.stuck.length ? 'warn' : 'ok', swap.length ? `The wires look swapped: ${swap.join(', ')}` : none.length === 3 ? 'No switches on this machine' : `${by('ok').join(', ')} answered${none.length ? `, ${none.join(', ')} did not` : ''}`);
  }
  next(what) {
    const p = this.pins; if (this.on !== 'switches' || p.ask > 2) return;
    p.got[AX[p.ask++]] = what; p.hold = this.g.pins; p.wrong = '';
    if (p.ask > 2 && !p.locked) this.running.ok(); else this.changed();
  }
  watch() {
    const p = this.pins, now = this.g.pins;
    if (this.on === 'probe') {
      if (!now.includes('P')) { if (!this.touch) { this.touch = true; this.changed(); } } else if (this.touch) this.running.ok();
    }
    if (this.on !== 'switches' || p.locked || p.ask > 2) return;
    const a = AX[p.ask], on = AX.filter((q) => now.includes(q) && !p.stuck.includes(q));
    if (p.hold) { if (on.length) return; p.hold = ''; } // let go of the last one first
    if (on.includes(a)) this.next('ok'); else if (on.length && p.wrong !== on[0]) { p.wrong = on[0]; this.changed(); }
  }
  /** With hard limits on, pressing a switch locks the machine. That proves the switch works. */
  tripped() { const p = this.pins; if (p.locked) return; p.locked = true; this.next('ok'); this.changed(); }
  async free() {
    const g = this.g, p = this.pins; if (this.on !== 'switches' || !p.locked) return;
    g.raw(RT.reset); await wait(900); await g.unlock().catch(() => {}); g.homed = false; p.hold = 'wait'; p.locked = false; this.moved();
    if (p.ask > 2 && this.on === 'switches') this.running.ok(); else this.changed();
  }
  async do_probe() {
    this.touch = !this.g.pins.includes('P'); this.changed();
    await this.hold();
    this.set('probe', 'ok', 'The touch was seen');
  }
  do_estop() { return this.hold(); }
  pressed(t) { this.g.homed = false; this.moved(); this.set('estop', 'ok', t); this.running.ok(); }

  /** Plain text for a note, a forum or the maker of the machine. */
  report(names, machine) {
    const W = { ok: 'OK', warn: 'Check', bad: 'Problem', skip: 'Skipped', stop: 'Stopped', part: 'Partly done' }, s = this.g.settings, keys = Object.keys(s);
    return [`Millfly machine test: ${machine}`, new Date().toLocaleString(), ...(this.g.version ? ['Controller: ' + this.g.version] : []), '',
      ...IDS.map((i) => { const r = this.results[i]; return `${names[i]}: ${r ? `${W[r.s]}. ${r.t}` : 'Not tested'}`; }),
      ...(keys.length ? ['', 'Settings', ...keys.map((k) => `$${k}=${s[k]}`)] : [])].join('\n') + '\n';
  }
}
