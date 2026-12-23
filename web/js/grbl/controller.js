// GRBL 1.1 sender (also grblHAL, FluidNC, ESP32 ports): character-counting streaming, status, jogging, jobs.
export const ERRORS = {
  1: 'Bad command letter', 2: 'Bad number', 3: 'Unknown $ command', 4: 'Negative value not allowed', 5: 'Homing is not enabled',
  6: 'Step pulse too short', 7: 'Settings could not be read', 8: 'Only possible while idle', 9: 'Locked: home or unlock the machine first',
  10: 'Soft limits need homing', 11: 'Line too long', 12: 'Step rate too high', 13: 'Safety door is open', 14: 'Line too long',
  15: 'That move would leave the work area', 16: 'Bad jog command', 17: 'Laser mode needs PWM', 20: 'Unsupported command',
  21: 'Conflicting commands', 22: 'No feed rate set', 23: 'Whole number expected', 24: 'Conflicting axis commands', 25: 'Repeated word',
  26: 'Axis words missing', 27: 'Bad line number', 28: 'Value missing', 29: 'Unsupported work offset', 30: 'G53 needs G0 or G1',
  31: 'Unused axis words', 32: 'Arc needs X or Y', 33: 'Bad arc target', 34: 'Bad arc radius', 35: 'Arc needs I or J', 36: 'Unused words',
  37: 'Bad tool length offset', 38: 'Tool number too high',
};
export const ALARMS = {
  1: 'A limit switch was hit. Position is lost: home again.', 2: 'That move would leave the work area.',
  3: 'Stopped while moving. Position may be lost: home or set zero again.', 4: 'The probe was already touching.',
  5: 'The probe did not touch anything.', 6: 'Homing was interrupted.', 7: 'The door opened during homing.',
  8: 'Homing failed: the switch did not release.', 9: 'Homing failed: the switch was not found.', 10: 'Homing failed: second switch not found.',
};
export const RT = {
  status: '?', hold: '!', resume: '~', reset: '\x18', jogCancel: '\x85', feedReset: '\x90', feedUp: '\x91', feedDown: '\x92',
  rapid100: '\x95', rapid50: '\x96', rapid25: '\x97', spinReset: '\x99', spinUp: '\x9a', spinDown: '\x9b',
};
/** The state GRBL starts in: mm, absolute, first work offset. */
const NORMAL = 'G17G21G54G90G94';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const EEPROM = /^(\$\d+=|\$[INR]|G10|G28\.1|G30\.1)/i;
const word = (p) => ['X', 'Y', 'Z'].map((k, i) => (p[i] === null || p[i] === undefined ? '' : k + +p[i].toFixed(3))).join('');

/** Highest work Z a program moves to, in mm: the height it travels at. */
function travelHeight(lines) {
  let k = 1, rel = false, top = -Infinity;
  for (const { s } of lines) {
    if (/G20(?!\d)/.test(s)) k = 25.4; else if (/G21(?!\d)/.test(s)) k = 1;
    if (/G91(?![\d.])/.test(s)) rel = true; else if (/G90(?![\d.])/.test(s)) rel = false;
    if (rel || /G(53|28|30|10|92)(?!\d)/.test(s)) continue; // not work positions
    const z = /Z([-+]?[\d.]+)/.exec(s);
    if (z) top = Math.max(top, z[1] * k);
  }
  return Math.max(top, 5); // a program that never travels above zero still gets a clear lift
}

export class Grbl {
  constructor() { this.on = {}; this.port = null; this.reset(); }
  reset() {
    this.state = 'off'; this.sub = 0;
    this.mpos = [0, 0, 0]; this.wco = [0, 0, 0]; this.feed = 0; this.rpm = 0; this.ov = [100, 100, 100]; this.pins = '';
    this.settings = {}; this.version = ''; this.rx = 128;
    this.queue = []; this.sent = []; this.used = 0; this.job = null; this.buf = '';
    this.idle = 0; this.stillFor = null; this.homed = false; this.probed = null; this.gotStatus = false;
  }
  emit(e, ...a) { (this.on[e] || []).forEach((f) => f(...a)); }
  listen(e, f) { (this.on[e] = this.on[e] || []).push(f); return this; }
  get wpos() { return this.mpos.map((v, i) => v - this.wco[i]); }
  get connected() { return this.state !== 'off' && this.state !== 'connecting'; }

  async connect(port) {
    if (this.port) await this.disconnect();
    this.reset(); this.port = port; this.state = 'connecting'; this.emit('state');
    port.onData = (s) => this.data(s);
    port.onClose = (why) => this.lost(why);
    try {
      await port.open();
      const seen = () => this.version || this.gotStatus;
      for (let i = 0; i < 20 && !this.version; i++) await wait(100); // boards that restart on connect
      for (let i = 0; i < 25 && !seen(); i++) { if (i % 8 === 0) this.raw(RT.status); await wait(100); }
      if (!seen()) { this.raw('\r\n'); await wait(300); this.raw(RT.status); await wait(500); }
      if (!seen()) throw new Error('No answer from the machine. Check that it is switched on, that no other program is using it, and that this is the right port.');
    } catch (e) { await this.disconnect(); throw e; }
    for (let i = 0; i < 10 && !this.gotStatus; i++) { this.raw(RT.status); await wait(60); } // know the position before offering controls
    if (this.state === 'connecting') this.state = 'Idle';
    this.stopPoll = (this.ticker || ((f) => { const t = setInterval(f, 200); return () => clearInterval(t); }))(() => this.raw(RT.status));
    this.emit('state');
    await this.send('$I').catch(() => {});
    await this.send('$$').catch(() => {});
    this.emit('settings');
  }
  async disconnect() {
    if (this.stopPoll) { this.stopPoll(); this.stopPoll = null; }
    this.stopJog();
    const p = this.port;
    this.port = null;
    this.failAll(new Error('Disconnected'));
    if (this.job) this.endJob('lost');
    this.reset(); this.emit('state');
    if (p) { p.onData = p.onClose = null; await p.close().catch(() => {}); }
  }
  lost(why) {
    if (!this.port) return;
    const cutting = !!this.job;
    this.disconnect();
    this.emit('message', cutting
      ? 'Connection lost while cutting. The machine finishes the few moves it already has. Use its power switch if needed.'
      : why || 'The machine was disconnected.', 'bad');
  }
  raw(s) { if (this.port) this.port.write(s); }

  // ---------- queue ----------
  /** Queue one line; resolves on ok. Lines that write settings go alone, because GRBL can drop bytes while storing them. */
  send(line) {
    if (!this.port) return Promise.reject(new Error('Not connected'));
    line = line.trim();
    return new Promise((ok, no) => { this.queue.push({ line, ok, no, alone: EEPROM.test(line) }); this.pump(); });
  }
  pump() {
    for (;;) {
      if (this.sent.length && this.sent[this.sent.length - 1].alone) return;
      let it = this.queue[0], j = null;
      if (!it) {
        j = this.job;
        if (!j || j.paused || j.halted || j.waiting || j.next >= j.lines.length) return;
        const s = j.lines[j.next].s;
        it = { line: s, job: j, n: j.next, alone: EEPROM.test(s) };
      }
      const size = it.line.length + 1;
      if (this.sent.length && (it.alone || this.used + size > this.rx - 1)) return;
      if (j) j.next++; else this.queue.shift();
      it.size = size; this.used += size; this.sent.push(it);
      this.raw(it.line + '\n');
      if (!it.job) this.emit('log', it.line, 'out');
    }
  }
  failAll(e) {
    const all = this.sent.concat(this.queue);
    this.sent = []; this.queue = []; this.used = 0;
    for (const it of all) if (it.no) it.no(e);
  }

  // ---------- incoming ----------
  data(s) {
    this.buf += s;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const l = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (l) this.line(l);
    }
  }
  line(l) {
    if (l[0] === '<') return this.status(l);
    const err = /^error:\s*(\d+)?(.*)/i.exec(l);
    if (l === 'ok' || err) return this.ack(l, err);
    let m;
    if ((m = /^\$(\d+)=([-\d.]+)/.exec(l))) {
      if (m[1] === '13' && +m[2] === 1 && this.settings[13] !== 1) { this.wco = this.wco.map((v) => v * 25.4); this.mpos = this.mpos.map((v) => v * 25.4); } // it reports in inches
      this.settings[m[1]] = +m[2];
    }
    else if ((m = /^\[OPT:([^,\]]*),(\d+),(\d+)/.exec(l))) this.rx = Math.min(1024, Math.max(64, +m[3]));
    else if ((m = /^\[PRB:([-\d.,]+):(\d)/.exec(l))) this.probed = { pos: m[1].split(',').map(Number), ok: m[2] === '1' };
    else if (/^(Grbl|FluidNC)/i.test(l)) { // greeting: the controller (re)started
      const again = !!this.version;
      this.version = l.replace(/\s*\[.*$/, '');
      if (again) {
        this.failAll(new Error('The machine was reset'));
        if (this.job && !this.job.halted) this.endJob('reset');
      }
      if (this.state !== 'connecting') this.state = 'Idle';
    } else if ((m = /^ALARM:(\d+)/i.exec(l))) {
      const text = ALARMS[m[1]] || l;
      this.state = 'Alarm';
      this.failAll(new Error(text));
      if (this.job) this.endJob('alarm');
      if (![2, 4, 5].includes(+m[1])) this.homed = false;
      this.emit('message', text, 'bad'); this.emit('state');
    }
    this.emit('log', l, 'in');
  }
  ack(l, err) {
    const it = this.sent.shift();
    if (!it) return;
    this.used -= it.size;
    if (it.job) {
      if (!err) { it.job.done = it.n + 1; this.finishCheck(); }
      else {
        this.emit('log', `${it.line}  ->  ${l}`, 'bad');
        if (this.job === it.job && !it.job.halted) {
          this.emit('message', `The machine refused line ${it.job.lines[it.n].n + 1} (${ERRORS[err[1]] || l}). The job was stopped.`, 'bad');
          this.stop(true);
        }
      }
    } else if (err) {
      const text = ERRORS[err[1]] || l;
      this.emit('log', `${l}  ${text}`, 'bad');
      it.no(new Error(text));
    } else it.ok();
    this.pump();
  }
  status(l) {
    this.gotStatus = true;
    const p = l.replace(/[<>]/g, '').split('|'), [st, sub] = p[0].split(':'), k1 = this.settings[13] === 1 ? 25.4 : 1, v3 = (s) => s.split(',').slice(0, 3).map((q) => q * k1);
    let w = null;
    this.pins = '';
    for (const f of p.slice(1)) {
      const i = f.indexOf(':'), k = f.slice(0, i), v = f.slice(i + 1);
      if (k === 'WCO') this.wco = v3(v);
      else if (k === 'MPos') this.mpos = v3(v);
      else if (k === 'WPos') w = v3(v);
      else if (k === 'FS') { [this.feed, this.rpm] = v.split(',').map(Number); this.feed *= k1; }
      else if (k === 'F') this.feed = +v * k1;
      else if (k === 'Ov') this.ov = v.split(',').map(Number);
      else if (k === 'Pn') this.pins = v;
    }
    if (w) this.mpos = w.map((v, i) => v + this.wco[i]);
    if (this.state !== 'connecting') { this.state = st; this.sub = +(sub || 0); }
    this.selfPause();
    this.emit('status');
    if (this.state !== 'Idle') this.idle = 0; else if (++this.idle >= 3 && this.stillFor) { const f = this.stillFor; this.stillFor = null; f.forEach((q) => q()); }
    this.finishCheck();
  }

  // ---------- actions ----------
  async home() { this.state = 'Home'; this.emit('state'); await this.send('$H'); this.homed = true; await this.send(NORMAL); }
  async unlock() { await this.send('$X'); await this.send(NORMAL); } // an alarm can leave relative moves switched on
  async zero(axes) { await this.send('G10L20P1' + axes.split('').map((a) => a + '0').join('')); this.emit('zero', axes); }
  jog(d, feed) { const a = word(d.map((v) => v || null)); return a ? this.send(`$J=G91G21${a}F${Math.round(feed)}`) : Promise.resolve(); }
  jogTo(p, feed) { return this.send(`$J=G90G21${word(p)}F${Math.round(feed)}`); }
  /**
   * Move while held. GRBL answers "ok" when a move is planned, not when it is done, so segments are paced by the
   * clock: about 0.3 s of motion is queued and one line at most is unanswered. Letting go stops at once.
   */
  startJog(dir, feed) {
    this.stopJog();
    const held = (this.held = { on: true }), v = feed / 60, dt = 0.1, seg = Math.max(0.02, v * dt), L = Math.hypot(...dir) || 1, d = dir.map((q) => (q / L) * seg);
    let until = 0;
    const next = () => {
      if (!held.on) return;
      const now = Date.now();
      if (until - now > 250) { setTimeout(next, 30); return; }
      until = Math.max(now, until) + (seg / v) * 1000;
      this.jog(d, feed).then(next, (e) => { if (held.on) this.emit('message', e.message, 'bad'); held.on = false; });
    };
    next();
  }
  stopJog() {
    if (!this.held) return;
    this.held.on = false; this.held = null;
    this.queue = this.queue.filter((q) => { if (!q.line.startsWith('$J=')) return true; q.ok(); return false; });
    this.raw(RT.jogCancel);
    setTimeout(() => { if (!this.held && !this.job && this.state === 'Jog') this.raw(RT.jogCancel); }, 80); // catch a segment that was still in transit
  }
  /** Touch plate: quick touch, back off, slow touch, set zero, lift. */
  async probeZ(plate, travel = 25) {
    await this.send('G21G91');
    try {
      await this.send(`G38.2Z-${travel}F100`);
      await this.send('G0Z1.5');
      await this.send('G38.2Z-3F25');
      await this.send('G4P0.1');
      await this.send(`G10L20P1Z${plate}`);
      await this.send('G0Z5');
    } finally { if (this.port) await this.send('G90').catch(() => {}); }
    this.emit('zero', 'Z');
  }
  async trace(b, safeZ, feed) {
    await this.jogTo([null, null, safeZ], Math.min(feed, 800));
    for (const p of [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1], [b.x0, b.y0]]) await this.jogTo([p[0], p[1], null], feed);
  }

  // ---------- jobs ----------
  /** programs: [{ gcode, tool }]. Waits for continueJob() between bits. */
  start(programs, meta = {}) {
    if (this.job || !this.connected) return;
    const progs = programs.map((p) => p.gcode.split('\n')
      .map((s, n) => ({ s: s.replace(/\([^)]*\)|;.*$/g, '').replace(/\s+/g, '').toUpperCase(), n }))
      .filter((l) => l.s && l.s !== '%'));
    this.job = { progs, programs, meta, index: 0, lines: progs[0], next: 0, done: 0, paused: false, halted: false, waiting: false, started: Date.now(), pausedMs: 0, pauseAt: 0 };
    this.send(NORMAL).catch(() => {}); // ahead of the first line, for files that rely on it
    this.emit('job'); this.pump();
  }
  finishCheck() {
    const j = this.job;
    if (!j || j.waiting || j.halted || j.done < j.lines.length || this.state !== 'Idle') return;
    if (!j.settle) { j.settle = Date.now(); return; }
    if (Date.now() - j.settle < 300) return; // a report sent before the last move started may still say Idle
    j.settle = 0;
    if (j.index + 1 < j.progs.length) {
      j.waiting = true; j.pauseAt = Date.now();
      const tell = () => { if (this.job !== j || j.halted) return; j.moving = false; this.emit('job'); this.emit('toolchange', j.programs[j.index + 1]); };
      const p = j.meta.park;
      if (p) { j.moving = true; this.emit('job'); this.travel(j, p.x, p.y).then(tell, tell); } else tell(); // announce only when nothing moves any more
    } else this.endJob('done');
  }
  /** Between bits: up to the change height first, then across, and wait until it stands still. Stays put where it cannot go up. */
  async travel(j, x, y) {
    const p = j.meta.park;
    await this.still(); // a zero set a moment ago shows in the next report
    if (this.job !== j || j.halted) return;
    if (await this.lift(p.z)) { await this.still(); if (this.job === j && !j.halted && this.wpos[2] > p.min) await this.jogTo([x, y, null], p.feed); }
    await this.still();
  }
  /** Resolves when three status reports in a row say Idle. */
  still() { this.idle = 0; return new Promise((ok) => { (this.stillFor = this.stillFor || []).push(ok); }); }
  async continueJob() {
    const j = this.job;
    if (!j || !j.waiting || j.moving) return;
    if (j.meta.park) { // cross the work high up, so the next bit comes down where it will cut
      const at = [null, null];
      for (const { s } of j.progs[j.index + 1]) { ['X', 'Y'].forEach((a, i) => { const m = new RegExp(a + '([-+.\\d]+)').exec(s); if (m && at[i] === null) at[i] = +m[1]; }); if (at[0] !== null && at[1] !== null) break; }
      j.moving = true; this.emit('job');
      try { await this.travel(j, ...at); } catch (e) { /* out of reach: the program travels by itself */ }
      if (this.job !== j || j.halted) return;
      j.moving = false;
    }
    j.index++; j.lines = j.progs[j.index]; j.next = j.done = 0; j.waiting = false;
    j.pausedMs += Date.now() - j.pauseAt; j.pauseAt = 0;
    this.emit('job'); this.pump();
  }
  pause() {
    const j = this.job;
    if (!j || j.waiting || j.paused || j.halted) return;
    this.raw(RT.hold); j.paused = true; j.pauseAt = Date.now(); this.emit('job');
  }
  /** The program (M0) or a button on the machine paused it: offer Continue. */
  selfPause() {
    const j = this.job;
    if (!j || j.paused || j.halted || j.waiting || this.state !== 'Hold' || this.sub || Date.now() - (j.resumed || 0) < 800) { if (j) j.holds = 0; return; }
    if (++j.holds < 2) return;
    j.paused = true; j.pauseAt = Date.now(); this.emit('job'); this.emit('message', 'The machine paused. Press Continue when it is ready.');
  }
  resume() {
    const j = this.job;
    if (!j || !j.paused || j.halted) return;
    this.raw(RT.resume); j.paused = false; j.resumed = Date.now(); j.holds = 0; j.pausedMs += Date.now() - j.pauseAt; j.pauseAt = 0;
    this.emit('job'); this.pump();
  }
  /** Slow to a stop first so the position is kept, then clear the machine's buffer and lift the bit. */
  async stop(told) { // told: the reason was already shown
    const j = this.job;
    if (j) { if (j.halted) return; j.halted = true; }
    this.stopJog();
    this.raw(RT.hold); this.emit('job');
    for (let i = 0; i < 80 && this.port; i++) {
      await wait(75);
      if ((this.state === 'Hold' && this.sub === 0 && i > 3) || (this.state === 'Idle' && i > 6) || this.state === 'Alarm') break;
    }
    this.raw(RT.reset);
    await wait(700);
    this.failAll(new Error('Stopped'));
    if (j && this.job === j) this.endJob('stopped');
    if (!j || !this.port) return;
    if (this.state === 'Alarm') { this.emit('message', 'Stopped, but the machine reports an alarm. The bit was not lifted.', 'bad'); return; }
    if (await this.lift(travelHeight(j.lines))) told || this.emit('message', 'Stopped. The bit is lifting, and the zero point is kept.');
    else this.emit('message', 'Stopped. The bit could not be lifted: raise it with the Z buttons.', 'bad');
  }
  /** Raise the bit to `top` (work Z), however deep it is now; at the machine's limit, as far as it goes. */
  async lift(top) {
    const need = top - this.wpos[2], room = -this.mpos[2] - 0.5;
    if (need <= 0.01) return true;
    for (const d of [need, Math.min(need, room)]) if (d > 0) { try { await this.jog([0, 0, d], 600); return true; } catch (e) { /* past the end of travel: try less */ } }
    return false;
  }
  /** Immediate reset. Motion ends abruptly, so the position has to be set again. */
  emergency() {
    this.stopJog(); this.raw(RT.reset);
    if (this.job) { this.job.halted = true; this.endJob('reset'); }
    this.failAll(new Error('Stopped'));
  }
  endJob(why) {
    const j = this.job;
    if (!j) return;
    this.job = null;
    this.emit('job'); this.emit('end', why, Date.now() - j.started - j.pausedMs, j);
  }
}
