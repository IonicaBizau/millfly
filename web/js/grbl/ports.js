// Ways to reach a controller: Web Serial (Chrome, Edge), the Mac app's USB bridge, and a virtual machine.
import { parse } from '../core/gcode.js';

const bytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
export const native = (typeof window !== 'undefined' && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.millfly) || null;
export const hasSerial = () => !!native || (typeof navigator !== 'undefined' && 'serial' in navigator);

// ---------- Mac app bridge ----------
const calls = new Map(), subs = new Set();
let seq = 0;
if (native) {
  window.__native = (m) => {
    if (!m.id) { subs.forEach((f) => f(m)); return; }
    const c = calls.get(m.id);
    calls.delete(m.id);
    if (c) { if (m.error) c[1](new Error(m.error)); else c[0](m.result); }
  };
}
export const callNative = (cmd, args = {}) => new Promise((ok, no) => {
  const id = ++seq;
  calls.set(id, [ok, no]);
  native.postMessage({ id, cmd, ...args });
});
export const onNative = (f) => { subs.add(f); return () => subs.delete(f); };

export class NativePort {
  constructor(path, baud) { this.path = path; this.baud = baud; }
  async open() {
    this.off = onNative((m) => {
      if (m.path !== this.path) return;
      if (m.event === 'data' && this.onData) this.onData(atob(m.data));
      if (m.event === 'closed' && this.onClose) this.onClose();
    });
    try { await callNative('open', { path: this.path, baud: this.baud }); } catch (e) { this.off(); throw e; }
  }
  write(s) { callNative('write', { path: this.path, data: btoa(s) }).catch(() => {}); }
  async close() { if (this.off) this.off(); await callNative('close', { path: this.path }); }
}

export class WebPort {
  constructor(port, baud) { this.port = port; this.baud = baud; }
  async open() {
    try { await this.port.open({ baudRate: this.baud, bufferSize: 4096 }); } catch (e) {
      throw new Error(/already open/i.test(e.message) ? 'This port is already open in another tab.'
        : 'The port could not be opened. Close any other program that uses the machine and try again.' + (/Linux/.test(navigator.userAgent) ? ' On Linux, your user also has to be in the dialout group: run “sudo usermod -aG dialout $USER”, then log out and in again.' : ''));
    }
    this.live = true;
    this.w = this.port.writable.getWriter();
    this.loop = this.read();
    this.gone = (e) => { if (e.target === this.port || e.port === this.port) this.drop(); };
    navigator.serial.addEventListener('disconnect', this.gone);
  }
  async read() {
    while (this.live && this.port.readable) {
      this.r = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.r.read();
          if (done) break;
          let s = '';
          for (let i = 0; i < value.length; i++) s += String.fromCharCode(value[i]);
          if (this.onData) this.onData(s);
        }
      } catch (e) { // framing and overrun errors are recoverable, a missing device is not
        if (/lost|disconnect/i.test(e.message + e.name)) { this.drop(); break; }
      } finally { try { this.r.releaseLock(); } catch (e) { /* already free */ } }
    }
  }
  drop() { if (this.live) { this.live = false; if (this.onClose) this.onClose(); } }
  write(s) { if (this.live) this.w.write(bytes(s)).catch(() => this.drop()); }
  async close() {
    this.live = false;
    navigator.serial.removeEventListener('disconnect', this.gone);
    try { await this.r.cancel(); } catch (e) { /* gone */ }
    try { await this.loop; } catch (e) { /* gone */ }
    try { this.w.releaseLock(); } catch (e) { /* gone */ }
    await this.port.close();
  }
}

/** A practice machine that behaves like GRBL 1.1: small receive buffer, planner queue, real-time commands. */
export class VirtualPort {
  constructor(o = {}) {
    this.o = { speed: 1, w: 400, h: 500, z: 80, maxX: 3000, maxY: 3000, maxZ: 1000, accel: 200, accelZ: 100, rpmMax: 12000, ...o };
  }
  async open() {
    const o = this.o;
    this.set = { 0: 10, 1: 25, 10: 1, 11: 0.01, 12: 0.002, 13: 0, 20: 0, 21: 0, 22: 1, 23: 3, 30: o.rpmMax, 31: 0, 32: 0, 100: 800, 101: 800, 102: 800,
      110: o.maxX, 111: o.maxY, 112: o.maxZ, 120: o.accel, 121: o.accel, 122: o.accelZ, 130: o.w, 131: o.h, 132: o.z };
    this.m = [-o.w + 30, -o.h + 30, -10]; this.wco = this.m.slice(); this.planned = this.m.slice();
    this.pins = ''; this.dwell = null; this.rx = []; this.rxBytes = 0; this.maxRx = 0; this.overflow = false;
    this.q = []; this.st = 'Idle'; this.ov = [100, 100, 100]; this.rpm = 0; this.f = 0; this.g = 0; this.abs = true; this.line = '';
    this.t = Date.now(); this.live = true;
    this.timer = setInterval(() => this.tick(), 12);
    setTimeout(() => this.hello(), 30);
  }
  /** A hand on a switch: X, Y or Z, P for the touch plate, E for the emergency stop. */
  press(p) { if (p === 'E') { this.restart(); return; } this.pins = p; clearTimeout(this.let); this.let = setTimeout(() => { this.pins = ''; }, 700); }
  hello() { this.say('Grbl 1.1h [\'$\' for help]'); }
  async close() { this.live = false; clearInterval(this.timer); }
  say(s) { setTimeout(() => { if (this.live && this.onData) this.onData(s + '\r\n'); }, 1); }
  write(s) {
    for (const c of s) {
      const k = c.charCodeAt(0);
      if (c === '?') this.report();
      else if (c === '!') {
        if (this.st === 'Jog') { this.dropJogs(); this.st = 'Idle'; } else if (this.st === 'Run' || this.st === 'Idle') this.st = 'Hold';
      } else if (c === '~') { if (this.st === 'Hold') this.st = 'Idle'; }
      else if (k === 0x18) this.restart();
      else if (k === 0x85) { if (this.st === 'Jog') { this.dropJogs(); this.st = 'Idle'; } }
      else if (k >= 0x90 && k <= 0x9d) this.over(k);
      else {
        this.rxBytes++;
        this.maxRx = Math.max(this.maxRx, this.rxBytes);
        if (this.rxBytes > 128) this.overflow = true;
        if (c === '\n') { this.rx.push(this.line.replace(/\r/g, '')); this.line = ''; } else this.line += c;
      }
    }
    this.eat();
  }
  restart() {
    this.dwell = null; this.q = []; this.rx = []; this.rxBytes = 0; this.line = ''; this.planned = this.m.slice();
    if (this.st === 'Run') { this.st = 'Alarm'; this.say('ALARM:3'); } else if (this.st !== 'Alarm') this.st = 'Idle';
    this.rpm = 0; this.f = 0; this.abs = true; this.ov = [100, 100, 100];
    this.hello();
  }
  dropJogs() { this.q = this.q.filter((b) => !b.jog); this.planned = this.m.slice(); }
  over(k) {
    const o = this.ov, c = (v) => Math.max(10, Math.min(200, v));
    if (k === 0x90) o[0] = 100; else if (k === 0x91) o[0] = c(o[0] + 10); else if (k === 0x92) o[0] = c(o[0] - 10);
    else if (k >= 0x95 && k <= 0x97) o[1] = [100, 50, 25][k - 0x95];
    else if (k === 0x99) o[2] = 100; else if (k === 0x9a) o[2] = c(o[2] + 10); else if (k === 0x9b) o[2] = c(o[2] - 10);
  }
  report() {
    const v = (a) => a.map((q) => q.toFixed(3)).join(','), b = this.q[0], go = (this.st === 'Run' || this.st === 'Jog') && b;
    this.say(`<${this.st === 'Hold' ? 'Hold:0' : this.st}|MPos:${v(this.m)}|FS:${go ? Math.round((b.v * 60 * this.ov[0]) / 100) : 0},${Math.round((this.rpm * this.ov[2]) / 100)}|WCO:${v(this.wco)}|Ov:${this.ov.join(',')}${this.pins ? '|Pn:' + this.pins : ''}>`);
  }
  eat() { // takes lines while the planner has room, like the real main loop
    if (this.st === 'Home' || this.dwell) return;
    while (this.rx.length && this.q.length < 15) {
      const l = this.rx[0];
      if (/^(\$\d+=|G10|\$[IHX$]|M|G4)/.test(l) && this.q.length) return; // these wait for motion to end
      this.rx.shift(); this.rxBytes -= l.length + 1;
      const r = this.exec(l);
      if (r === 'later') return;
      this.say(r);
    }
  }
  exec(l) {
    let m;
    if (!l) return 'ok';
    if (l === '$I') { this.say('[VER:1.1h.20190830:Practice]'); this.say('[OPT:V,15,128]'); return 'ok'; }
    if (l === '$$') { for (const k in this.set) this.say(`$${k}=${this.set[k]}`); return 'ok'; }
    if (l === '$X') { if (this.st === 'Alarm') { this.st = 'Idle'; this.say('[MSG:Caution: Unlocked]'); } return 'ok'; }
    if (l === '$H') {
      this.st = 'Home';
      setTimeout(() => { this.m = [-1, -1, -1]; this.planned = this.m.slice(); this.st = 'Idle'; this.say('ok'); this.eat(); }, 900 / this.o.speed);
      return 'later';
    }
    if ((m = /^\$(\d+)=([-\d.]+)/.exec(l))) { this.set[m[1]] = +m[2]; return 'ok'; }
    if (this.st === 'Alarm') return 'error:9';
    const jog = l.startsWith('$J=');
    if (l[0] === '$' && !jog) return 'error:3';
    if (jog) l = l.slice(3);
    const w = {}, has = (g) => new RegExp(`G0?${g}(?![\\d.])`).test(l);
    for (const q of l.matchAll(/([A-Z])([-+.\d]+)/g)) if (q[1] !== 'G' && q[1] !== 'M') w[q[1]] = +q[2];
    if (/M(5|2|30)(?!\d)/.test(l)) this.rpm = 0;
    if (/M[34](?!\d)/.test(l)) this.rpm = w.S || this.rpm || 0;
    if (has(4)) {
      if (!(w.P > 0)) return 'ok';
      const d = (this.dwell = {}); setTimeout(() => { if (this.dwell === d) { this.dwell = null; this.say('ok'); this.eat(); } }, (w.P * 1000) / this.o.speed);
      return 'later';
    }
    const ax = ['X', 'Y', 'Z'];
    if (has(10)) { ax.forEach((a, i) => { if (w[a] !== undefined) this.wco[i] = this.m[i] - w[a] * (this.inch && !has(21) ? 25.4 : 1); }); return 'ok'; }
    let abs = this.abs;
    if (has(90)) abs = true;
    if (has(91)) abs = false;
    if (!jog) this.abs = abs;
    if (!jog && has(20)) this.inch = true;
    if (!jog && has(21)) this.inch = false;
    if (/G38\.2/.test(l)) { // the stock surface is pretended to be 6 mm below the start
      if (this.probeAt === undefined || this.planned[2] < this.probeAt - 0.01) this.probeAt = this.planned[2] - 6;
      const p = [this.planned[0], this.planned[1], this.probeAt];
      this.push([p], (w.F || 100) / 60, false);
      this.say(`[PRB:${p.join(',')}:1]`);
      return 'ok';
    }
    if (!jog) { for (const g of [0, 1, 2, 3]) if (has(g)) this.g = g; if (w.F) this.f = w.F; }
    if (!ax.some((a) => w[a] !== undefined) && w.I === undefined && w.J === undefined) return 'ok';
    const g = jog ? 1 : this.g, f = (jog ? w.F : this.f) * ((jog ? has(20) : this.inch) ? 25.4 : 1);
    if (g && !f) return 'error:22';
    const inch = jog ? has(20) : this.inch, from = this.planned.map((v, i) => v - this.wco[i]);
    const mv = parse(`G${inch ? 20 : 21}G${abs ? 90 : 91}\nG${g}F${f || 1}${l.replace(/[GMFS][-+.\d]+/g, '')}`, from), pts = [];
    for (let i = 1; i <= mv.n; i++) pts.push([0, 1, 2].map((k) => mv.P[i * 3 + k] + this.wco[k]));
    if (jog && this.set[20] && pts.some((p) => p.some((v, i) => v > 0 || v < -this.set[130 + i]))) return 'error:15';
    this.push(pts, (g ? f : this.o.maxX) / 60, jog, !g);
    return 'ok';
  }
  push(pts, v, jog, rapid) {
    if (!pts.length) return;
    this.planned = pts[pts.length - 1].slice();
    this.q.push({ pts, i: 0, v, jog, rapid });
    if (this.st === 'Idle') this.st = jog ? 'Jog' : 'Run';
  }
  tick() {
    const now = Date.now();
    let dt = Math.min(0.2, (now - this.t) / 1000) * this.o.speed;
    this.t = now;
    if (this.st === 'Idle' && this.q.length) this.st = this.q[0].jog ? 'Jog' : 'Run';
    if (this.st !== 'Run' && this.st !== 'Jog') return;
    while (dt > 0 && this.q.length) {
      const b = this.q[0], p = b.pts[b.i], d = Math.hypot(p[0] - this.m[0], p[1] - this.m[1], p[2] - this.m[2]);
      const v = (b.v * (b.rapid ? this.ov[1] : this.ov[0])) / 100, s = v * dt;
      if (s >= d) {
        this.m = p.slice(); dt -= d / v;
        if (++b.i >= b.pts.length) { this.q.shift(); this.eat(); }
      } else { for (let k = 0; k < 3; k++) this.m[k] += ((p[k] - this.m[k]) * s) / d; dt = 0; }
    }
    if (!this.q.length) { this.st = 'Idle'; this.eat(); }
  }
}
