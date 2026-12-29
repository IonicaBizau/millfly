// 3D view on plain WebGL 1, so it runs on old Intel graphics. Draws only when something changed.
import { shankR } from '../core/bits.js';
import { S, settings, material, on, toolById } from '../state.js';
import { Sim } from '../core/sim.js';
import { profileAt } from '../core/toolpaths.js';
import { clamp } from '../core/geom.js';
import { wheel } from './editor2d.js';

const VS = `attribute vec2 p;attribute float zd,zl,zc,zr,zu;uniform mat4 m;uniform vec2 cell;varying vec3 w;varying vec3 n;
void main(){w=vec3(p,zc);n=normalize(vec3((zl-zr)/(2.*cell.x),(zd-zu)/(2.*cell.y),1.));gl_Position=m*vec4(w,1.);}`;
const WOOD = `uniform vec3 ca,cb;uniform float grain,thick;
float hs(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453);}
float ns(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}
vec3 stuff(vec3 w){
 if(grain<.5){float s=ns(w.xy*1.7)*.5+ns(w.xy*5.)*.5;return mix(ca,cb,s*.7);}
 if(grain>2.5){float s=ns(vec2(w.x*.15,w.y*9.));return mix(ca,cb,s);}
 float warp=ns(w.xy*vec2(.006,.03))*9.+ns(w.xy*vec2(.02,.12))*1.6;
 float r=sin((w.y*.32+w.z*.55+warp)*1.9);float ring=smoothstep(-.2,1.,r);
 float fine=ns(vec2(w.x*.22,w.y*7.+w.z*7.))*.5;
 vec3 c=mix(ca,cb,clamp(ring*.3+fine*.34,0.,1.));
 if(grain>1.5&&w.z<-.05){float l=floor(-w.z/1.4);c=mix(c,mod(l,2.)<1.?cb*.92:ca,.55);}
 return c;}`;
const FS = `precision highp float;varying vec3 w;varying vec3 n;uniform vec3 eye;uniform float shiny;${WOOD}
void main(){if(w.z<=-thick+.02)discard;vec3 N=normalize(n);vec3 L=normalize(vec3(-.45,.55,.85));vec3 V=normalize(eye-w);
 float d=max(dot(N,L),0.)*.72+max(dot(N,normalize(vec3(.7,-.4,.5))),0.)*.16;float s=pow(max(dot(N,normalize(L+V)),0.),40.)*shiny;
 float cut=smoothstep(-.02,-.2,w.z);vec3 c=stuff(w);c=mix(c,c*1.06+.015,cut);
 float ao=mix(1.,.88,cut*(1.-N.z*.6));gl_FragColor=vec4(c*(d+.36)*ao+s,1.);}`;
const VC = `attribute vec3 p;attribute vec3 c;uniform mat4 m;uniform vec3 o;varying vec3 k;varying vec3 w;void main(){k=c;w=p+o;gl_Position=m*vec4(w,1.);}`;
const FC = `precision mediump float;varying vec3 k;uniform float a;void main(){gl_FragColor=vec4(k*a,a);}`;
const FSIDE = `precision highp float;varying vec3 k;varying vec3 w;${WOOD}
void main(){float l=dot(normalize(k),normalize(vec3(-.45,.55,.85)));gl_FragColor=vec4(stuff(w)*(.62+.28*l),1.);}`;
const VT = `attribute vec3 p;attribute vec3 c;uniform mat4 m;uniform vec3 o;varying vec3 k;varying float s;void main(){k=c;s=p.z;gl_Position=m*vec4(p+o,1.);}`;
const FT = `precision mediump float;varying vec3 k;varying float s;uniform float flute;void main(){vec3 N=normalize(k);float l=max(dot(N,normalize(vec3(-.45,.55,.85))),0.);vec3 b=s<flute?vec3(.80,.66,.36):vec3(.70,.73,.77);gl_FragColor=vec4(b*(.45+.6*l)+pow(l,12.)*.25,1.);}`;

export class View3D {
  constructor(canvas) {
    this.c = canvas; this.visible = false; this.cam = { yaw: -0.5, pitch: 0.95, d: 500, t: [150, 100, 0] }; this.opt = { paths: false, stock: true }; this.at = null; this.mv = [];
    const gl = this.gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'low-power' });
    if (!gl) { this.failed = true; return; }
    this.setup();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.setup(); if (this.sim) this.mesh(); this.setMoves(this.mv.map((m) => m.src)); this.draw(); });
    new ResizeObserver(() => this.draw()).observe(canvas);
    this.input();
    on('change', () => { const s = S.doc.stock, k = `${s.w}|${s.h}|${s.t}`; if (k !== this.stockKey) { this.stockKey = k; this.home(); } this.draw(); });
  }
  setup() {
    const gl = this.gl;
    gl.getExtension('OES_element_index_uint');
    const mk = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const q = gl.createShader(t); gl.shaderSource(q, s); gl.compileShader(q); if (!gl.getShaderParameter(q, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(q)); gl.attachShader(p, q); } gl.linkProgram(p); const u = {}, a = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); } for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) { const n = gl.getActiveAttrib(p, i).name; a[n] = gl.getAttribLocation(p, n); } return { p, u, a }; };
    this.pTop = mk(VS, FS); this.pLine = mk(VC, FC); this.pSide = mk(VC, FSIDE); this.pTool = mk(VT, FT);
    this.b = {}; for (const k of ['pos', 'z', 'idx', 'side', 'tool', 'bed', 'axes']) this.b[k] = gl.createBuffer();
    this.meshKey = ''; this.toolKey = ''; this.bedKey = '';
  }
  home(top) { const s = S.doc.stock, bit = Math.max(0, ...S.doc.ops.filter((o) => o.on).map((o) => toolById(o.tool).d)); this.cam = { yaw: top ? 0 : -0.32, pitch: top ? 1.5695 : 0.92, d: Math.hypot(s.w, s.h) * 1.3 + 40 + Math.max(0, bit - 6) * 2.5, t: [s.w / 2, s.h / 2, -s.t / 2] }; this.draw(); }
  draw() { if (!this.raf && this.visible && !this.failed) this.raf = requestAnimationFrame(() => { this.raf = 0; if (!this.lost) this.paint(); }); }
  /** Fresh block of material. */
  newSim() {
    const s = S.doc.stock, cores = navigator.hardwareConcurrency || 4, q = settings.quality === 'high' ? 700000 : settings.quality === 'low' ? 90000 : cores <= 4 ? 170000 : 420000;
    const key = [s.w, s.h, s.t, q].join();
    if (this.sim && this.simKey === key) this.sim.reset(); else { this.sim = new Sim(s.w, s.h, s.t, q); this.simKey = key; this.mesh(); }
    return this.sim;
  }
  mesh() {
    const { gl, sim, b } = this, st = sim.stride, pos = new Float32Array(st * sim.ny * 2 + 4), n = (sim.nx - 1) * (sim.ny - 1) * 6, I = new Uint32Array(n);
    for (let j = 0; j < sim.ny; j++) for (let i = 0; i <= sim.nx + 1; i++) { const v = (j * st + i) * 2; pos[v] = clamp(i - 1, 0, sim.nx - 1) * sim.cx; pos[v + 1] = j * sim.cy; }
    let o = 0;
    for (let j = 0; j < sim.ny - 1; j++) for (let i = 1; i < sim.nx; i++) { const v = j * st + i; I[o++] = v; I[o++] = v + 1; I[o++] = v + st; I[o++] = v + 1; I[o++] = v + st + 1; I[o++] = v + st; }
    gl.bindBuffer(gl.ARRAY_BUFFER, b.pos); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, I, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.z); gl.bufferData(gl.ARRAY_BUFFER, sim.H.byteLength, gl.DYNAMIC_DRAW);
    this.nIdx = n; sim.dirty = true;
  }
  upload() {
    const { gl, sim, b } = this, { H, stride: st, nx, ny } = sim;
    for (let j = 1; j <= ny; j++) { H[j * st] = H[j * st + 1]; H[j * st + nx + 1] = H[j * st + nx]; }
    for (let i = 0; i < st; i++) { H[i] = H[st + i]; H[(ny + 1) * st + i] = H[ny * st + i]; }
    gl.bindBuffer(gl.ARRAY_BUFFER, b.z); gl.bufferSubData(gl.ARRAY_BUFFER, 0, H);
    const bot = -sim.t, V = [], q = (x0, y0, z0, x1, y1, z1, a, c) => { V.push(x0, y0, bot, a, c, 0, x1, y1, bot, a, c, 0, x0, y0, z0, a, c, 0, x1, y1, bot, a, c, 0, x1, y1, z1, a, c, 0, x0, y0, z0, a, c, 0); }, Z = (i, j) => Math.max(bot, H[(j + 1) * st + i + 1]);
    for (let i = 0; i < nx - 1; i++) { const a = i * sim.cx, c = a + sim.cx; q(a, 0, Z(i, 0), c, 0, Z(i + 1, 0), 0, -1); q(a, sim.h, Z(i, ny - 1), c, sim.h, Z(i + 1, ny - 1), 0, 1); }
    for (let j = 0; j < ny - 1; j++) { const a = j * sim.cy, c = a + sim.cy; q(0, a, Z(0, j), 0, c, Z(0, j + 1), -1, 0); q(sim.w, a, Z(nx - 1, j), sim.w, c, Z(nx - 1, j + 1), 1, 0); }
    gl.bindBuffer(gl.ARRAY_BUFFER, b.side); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.DYNAMIC_DRAW); this.nSide = V.length / 6;
    sim.dirty = false;
  }
  setMoves(list) {
    const gl = this.gl;
    if (this.failed) return;
    for (const m of this.mv) { gl.deleteBuffer(m.p); gl.deleteBuffer(m.c); }
    this.mv = list.map((src) => {
      const p = gl.createBuffer(), c = gl.createBuffer(), C = new Uint8Array((src.n + 1) * 3);
      for (let i = 0; i <= src.n; i++) { const k = src.K[Math.max(0, i - 1)]; C[i * 3] = k ? 232 : 130; C[i * 3 + 1] = k ? 89 : 142; C[i * 3 + 2] = k ? 12 : 160; }
      gl.bindBuffer(gl.ARRAY_BUFFER, p); gl.bufferData(gl.ARRAY_BUFFER, src.P, gl.STATIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, c); gl.bufferData(gl.ARRAY_BUFFER, C, gl.STATIC_DRAW);
      return { src, p, c, n: src.n + 1 };
    });
    this.draw();
  }
  toolMesh(t) {
    const key = JSON.stringify(t);
    if (key === this.toolKey) return;
    this.toolKey = key;
    const r = t.d / 2, V = [], prof = [[0, 0]], fl = Math.max(t.flute || 0, r * 2), sh = shankR(t), N = 28;
    if (t.kind === 'end' || t.kind === 'drill') prof.push([r, 0]); else for (let i = 1; i <= 10; i++) { const q = t.kind === 'v' ? r * (i === 1 && t.tip ? t.tip / 2 / r : i / 10) : r * Math.sin((i / 10) * Math.PI / 2); prof.push([q, profileAt(t, Math.min(q, r))]); }
    const zt = prof[prof.length - 1][1], fz = Math.max(fl, zt + 1); prof.push([r, fz], [sh, fz + 1.5], [sh, Math.max(fz + 3, t.len || fz + 24)]);
    for (let i = 0; i < prof.length - 1; i++) { const [a, z0] = prof[i], [c, z1] = prof[i + 1], nr = z1 - z0, nz = a - c, L = Math.hypot(nr, nz) || 1; for (let k = 0; k < N; k++) { const A = (k / N) * 6.28319, B = ((k + 1) / N) * 6.28319, q = (R, z, T) => V.push(R * Math.cos(T), R * Math.sin(T), z, (Math.cos(T) * nr) / L, (Math.sin(T) * nr) / L, nz / L); q(a, z0, A); q(c, z1, A); q(c, z1, B); q(a, z0, A); q(c, z1, B); q(a, z0, B); } }
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.b.tool); this.gl.bufferData(this.gl.ARRAY_BUFFER, new Float32Array(V), this.gl.STATIC_DRAW); this.nTool = V.length / 6; this.flute = fz;
  }
  bed() {
    const m = settings.machine, s = S.doc.stock, dark = document.documentElement.dataset.dark === '1', key = [m.w, m.h, s.w, s.h, s.t, dark].join();
    if (key === this.bedKey) return;
    this.bedKey = key;
    const w = Math.max(m.w, s.w), hh = Math.max(m.h, s.h), z = -s.t - 0.15, c = dark ? [0.2, 0.215, 0.235] : [0.8, 0.82, 0.845], l = dark ? [0.27, 0.285, 0.31] : [0.71, 0.735, 0.765], V = [], q = (x0, y0, x1, y1, zz, k) => { for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y0], [x1, y1], [x0, y1]]) V.push(x, y, zz, ...k); };
    q(0, 0, w, hh, z, c); for (let x = 0; x <= w; x += 50) q(x - 0.35, 0, x + 0.35, hh, z + 0.06, l); for (let y = 0; y <= hh; y += 50) q(0, y - 0.35, w, y + 0.35, z + 0.06, l);
    const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.b.bed); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STATIC_DRAW); this.nBed = V.length / 6;
  }
  matrix(W, H) {
    const c = this.cam, cp = Math.cos(c.pitch), sp = Math.sin(c.pitch), sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), f = [-sy * cp * -1, -cy * cp, sp];
    const back = [sy * cp, -cy * cp, sp], right = [cy, sy, 0], up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]], e = c.t.map((v, i) => v + back[i] * c.d);
    this.eye = e; this.right = right; this.up = up; void f;
    const n = Math.max(0.5, c.d * 0.02), fr = c.d * 6 + 2000, t = 1 / Math.tan(0.36), a = W / H, dot = (u) => -(u[0] * e[0] + u[1] * e[1] + u[2] * e[2]), A = (fr + n) / (n - fr), B = (2 * fr * n) / (n - fr);
    const R = [t / a, t], z = [back[0], back[1], back[2], dot(back)], m = new Float32Array(16), rows = [[...right, dot(right)].map((v) => v * R[0]), [...up, dot(up)].map((v) => v * R[1]), z.map((v, i) => v * A + (i === 3 ? B : 0)), z.map((v) => -v)];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) m[j * 4 + i] = rows[i][j];
    return m;
  }
  paint() {
    const { gl, b, c } = this, r = c.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2), W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (!W || !H) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const dark = document.documentElement.dataset.dark === '1', bg = dark ? [0.13, 0.14, 0.155] : [0.885, 0.902, 0.92];
    gl.viewport(0, 0, W, H); gl.clearColor(...bg, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    const M = this.matrix(W, H), mt = material(), st = S.doc.stock;
    if (!this.sim) this.newSim();
    if (this.sim.dirty) this.upload();
    const use = (p) => { gl.useProgram(p.p); for (let i = 0; i < 6; i++) gl.disableVertexAttribArray(i); gl.uniformMatrix4fv(p.u.m, false, M); }, at = (p, n, size, str, off, type = gl.FLOAT, nm = false) => { const l = p.a[n]; if (l === undefined || l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, type, nm, str, off); };
    const wood = (p) => { gl.uniform3fv(p.u.ca, mt.rgb[0]); gl.uniform3fv(p.u.cb, mt.rgb[1]); gl.uniform1f(p.u.grain, mt.grain); if (p.u.thick) gl.uniform1f(p.u.thick, st.t); };
    this.bed(); let p = this.pLine; use(p); gl.uniform3f(p.u.o, 0, 0, 0); gl.uniform1f(p.u.a, 1); gl.bindBuffer(gl.ARRAY_BUFFER, b.bed); at(p, 'p', 3, 24, 0); at(p, 'c', 3, 24, 12); gl.drawArrays(gl.TRIANGLES, 0, this.nBed);
    if (this.opt.stock) {
      p = this.pTop; use(p); wood(p); gl.uniform2f(p.u.cell, this.sim.cx, this.sim.cy); gl.uniform3fv(p.u.eye, this.eye); gl.uniform1f(p.u.shiny, mt.grain === 3 ? 0.5 : mt.id === 'acrylic' ? 0.35 : 0.06);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.pos); at(p, 'p', 2, 0, 0); gl.bindBuffer(gl.ARRAY_BUFFER, b.z); const s = this.sim.stride * 4;
      at(p, 'zd', 1, 0, 0); at(p, 'zl', 1, 0, s - 4); at(p, 'zc', 1, 0, s); at(p, 'zr', 1, 0, s + 4); at(p, 'zu', 1, 0, 2 * s);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.idx); gl.drawElements(gl.TRIANGLES, this.nIdx, gl.UNSIGNED_INT, 0);
      p = this.pSide; use(p); wood(p); gl.uniform3f(p.u.o, 0, 0, 0); gl.bindBuffer(gl.ARRAY_BUFFER, b.side); at(p, 'p', 3, 24, 0); at(p, 'c', 3, 24, 12); gl.drawArrays(gl.TRIANGLES, 0, this.nSide);
    }
    const o = this.off || [0, 0, 0];
    if ((this.opt.paths || S.tab !== 'preview') && this.mv.length) {
      p = this.pLine; use(p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.uniform3f(p.u.o, o[0], o[1], o[2] + 0.04); gl.depthMask(false);
      for (const pass of [0, 1]) { if (pass) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST); gl.uniform1f(p.u.a, pass ? 0.75 : 0.1); for (const m of this.mv) { gl.bindBuffer(gl.ARRAY_BUFFER, m.p); at(p, 'p', 3, 0, 0); gl.bindBuffer(gl.ARRAY_BUFFER, m.c); at(p, 'c', 3, 0, 0, gl.UNSIGNED_BYTE, true); gl.drawArrays(gl.LINE_STRIP, 0, m.n); } }
      gl.depthMask(true); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);
    }
    // work zero
    const z = S.doc.zero.xy === 'c' ? [st.w / 2, st.h / 2] : [0, 0], zz = S.doc.zero.z === 'bottom' ? -st.t : 0, L = Math.min(Math.max(14, this.cam.d * 0.05), Math.max(3, Math.max(st.w, st.h) * 0.4)), A = []; for (const [i, k] of [[0, [0.88, 0.19, 0.19]], [1, [0.18, 0.62, 0.27]], [2, [0.1, 0.44, 0.76]]]) { const e = [0, 0, 0]; e[i] = L; A.push(0, 0, 0, ...k, ...e, ...k); }
    p = this.pLine; use(p); gl.uniform3f(p.u.o, z[0], z[1], zz + 0.2); gl.uniform1f(p.u.a, 1); gl.bindBuffer(gl.ARRAY_BUFFER, b.axes); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(A), gl.DYNAMIC_DRAW); at(p, 'p', 3, 24, 0); at(p, 'c', 3, 24, 12); gl.disable(gl.DEPTH_TEST); gl.drawArrays(gl.LINES, 0, 6); gl.enable(gl.DEPTH_TEST);
    if (this.at && this.tool) { this.toolMesh(this.tool); p = this.pTool; use(p); gl.uniform3f(p.u.o, this.at[0], this.at[1], this.at[2]); gl.uniform1f(p.u.flute, this.flute); gl.bindBuffer(gl.ARRAY_BUFFER, b.tool); at(p, 'p', 3, 24, 0); at(p, 'c', 3, 24, 12); gl.drawArrays(gl.TRIANGLES, 0, this.nTool); }
  }
  input() {
    const c = this.c, pts = new Map(); let last = null;
    const pan = (dx, dy) => { const k = (this.cam.d * 0.75) / c.clientHeight; for (let i = 0; i < 3; i++) this.cam.t[i] += (-dx * this.right[i] + dy * this.up[i]) * k; this.draw(); }, zoom = (f) => { this.cam.d = clamp(this.cam.d / f, 8, 6000); this.draw(); };
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); last = null; });
    c.addEventListener('pointermove', (e) => {
      const q = pts.get(e.pointerId); if (!q || !this.right) return;
      const dx = e.clientX - q[0], dy = e.clientY - q[1]; pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (last) zoom(d / last); last = d; pan(dx / 2, dy / 2); } else if (e.shiftKey || e.buttons & 6) pan(dx, dy); else { this.cam.yaw -= dx * 0.008; this.cam.pitch = clamp(this.cam.pitch + dy * 0.008, 0.08, 1.5695); this.draw(); }
    });
    const up = (e) => { pts.delete(e.pointerId); last = null; }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('dblclick', () => this.home());
    wheel(c, (dx, dy) => { if (this.right) { if (Math.abs(dx) < 1 && Math.abs(dy) >= 60 && dy === Math.round(dy)) zoom(Math.exp(-dy * 0.0016)); else pan(-dx, -dy); } }, (f) => zoom(f));
  }
}
