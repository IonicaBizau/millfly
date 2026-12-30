// The board at the top of the page: one real job, cut by the app's own simulator and drawn in 3D.
// Drag turns it. The G-code in carve/job.json is what the app writes for this design.
import { parse, estimate } from './app/js/core/gcode.js';
import { Sim } from './app/js/core/sim.js';
import { bitShape } from './app/js/core/bits.js';

const COMMON = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D H; uniform vec3 S; uniform vec2 N; uniform mat4 M; uniform vec3 eye; uniform vec4 tool;
const vec3 L = vec3(-.6583, .4672, .5903);
float hN(vec2 xy) { return texelFetch(H, ivec2(clamp(xy / S.xy * (N - 1.) + .5, vec2(0), N - 1.)) + 1, 0).r; }
float hL(vec2 xy) { vec2 q = clamp(xy / S.xy * (N - 1.), vec2(0), N - 1.); ivec2 i = ivec2(floor(q)) + 1; vec2 f = fract(q);
  return mix(mix(texelFetch(H, i, 0).r, texelFetch(H, i + ivec2(1, 0), 0).r, f.x), mix(texelFetch(H, i + ivec2(0, 1), 0).r, texelFetch(H, i + ivec2(1, 1), 0).r, f.x), f.y); }
vec3 tone(vec3 x) { x = x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14); return pow(clamp(x, 0., 1.), vec3(1. / 2.2)); }
`;
const VS_TOP = COMMON + `layout(location=0) in vec2 a; out vec3 P; out vec3 Nv;
void main() { P = vec3(a * S.xy, hL(a * S.xy)); Nv = vec3(0); gl_Position = M * vec4(P, 1.); }`;
const VS_FLAT = COMMON + `layout(location=0) in vec3 a; layout(location=1) in vec3 b; out vec3 P; out vec3 Nv;
void main() { P = a; Nv = b; gl_Position = M * vec4(P, 1.); }`;
const FS_WOOD = COMMON + `in vec3 P; in vec3 Nv; out vec4 o;
float hash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float fbm(vec3 p) { return .5 * noise(p) + .25 * noise(p * 2.1) + .125 * noise(p * 4.3) + .0625 * noise(p * 8.7); }
vec3 wood(vec3 p) { vec3 q = p; q.y += 6. * fbm(vec3(p.x * .012, p.y * .03, p.z * .03)) + 1.4 * noise(vec3(p.x * .03, p.y * .12, 3.));
  float rr = length(vec2(q.y - 250., q.z + 95.)) * .105 + .8 * fbm(vec3(q.x * .01, q.y * .05, q.z * .05)), f = fract(rr), ring = smoothstep(0., .75, f) * (1. - smoothstep(.86, 1., f));
  float fib = fbm(vec3(p.x * .12, p.y * 3.4, p.z * 3.4)), pore = smoothstep(.62, .8, noise(vec3(p.x * .25, p.y * 5.5, p.z * 5.5)));
  vec3 c = mix(vec3(.50, .245, .098), vec3(.27, .105, .038), ring * .62); c *= .84 + .36 * fib; c *= 1. - .22 * pore; return c * (.93 + .14 * noise(vec3(p.xy * .02, 1.))); }
void main() {
  bool top = dot(Nv, Nv) < .5;
  if (top && P.z < -S.z + .08) discard; // cut right through: the table shows
  float e = S.x / (N.x - 1.), sh = 1., ao = 1.;
  vec3 n = top ? normalize(vec3(hL(P.xy - vec2(e, 0)) - hL(P.xy + vec2(e, 0)), hL(P.xy - vec2(0, e)) - hL(P.xy + vec2(0, e)), 2. * e)) : normalize(Nv), V = normalize(eye - P);
  if (top) {
    vec3 s = P + n * .12; float t = .5; // the light's way out over the carving
    for (int i = 0; i < 20; i++) { vec3 q = s + L * t; if (q.z > 0. || q.x < 0. || q.y < 0. || q.x > S.x || q.y > S.y) break; sh = min(sh, clamp(.5 + 5. * (q.z - hN(q.xy)) / t, 0., 1.)); t *= 1.24; }
    float k = 0.; // corners and grooves get less of the sky
    for (int i = 0; i < 8; i++) { float a = float(i) * .7854 + .3; vec2 d = vec2(cos(a), sin(a)); k += .6 * clamp((hN(P.xy + d * 1.1) - P.z) / 1.1, 0., 1.) + .4 * clamp((hN(P.xy + d * 3.6) - P.z) / 3.6, 0., 1.); }
    ao = 1. - .7 * k / 8.;
  } else ao = .72 + .28 * smoothstep(-S.z, -S.z + 7., P.z);
  if (tool.w > 0.) { float a = dot(tool.xy - P.xy, L.xy) / dot(L.xy, L.xy); if (a > 0. && P.z + L.z * a > tool.z - tool.w) sh *= .25 + .75 * smoothstep(tool.w * .6, tool.w * 1.7, length(P.xy + L.xy * a - tool.xy)); }
  vec3 w = wood(P), sky = mix(vec3(.40, .37, .36), vec3(.74, .79, .88), n.z * .5 + .5);
  vec3 c = w * (vec3(2.15, 1.98, 1.74) * max(dot(n, L), 0.) * sh + sky * ao * .82) + vec3(1., .95, .88) * pow(max(dot(n, normalize(L + V)), 0.), 38.) * .14 * sh;
  o = vec4(tone(c * .98), 1.);
}`;
const FS_BIT = COMMON + `in vec3 P; in vec3 Nv; out vec4 o;
void main() { vec3 n = normalize(Nv), V = normalize(eye - P), R = reflect(-V, n);
  vec3 env = mix(vec3(.10, .10, .11), vec3(.98, .99, 1.), smoothstep(-.3, .85, R.z)) * (.55 + .45 * pow(max(dot(n, V), 0.), .7)); // darker towards the edges, like a polished rod
  o = vec4(tone(vec3(.82, .84, .88) * env + pow(max(dot(R, L), 0.), 18.) * 1.1), 1.); }`;
const VS_GROUND = COMMON + `layout(location=0) in vec2 a; out vec3 P; void main() { P = vec3(a, -S.z); gl_Position = M * vec4(P, 1.); }`;
const FS_GROUND = COMMON + `in vec3 P; out vec4 o; uniform float strength; uniform vec2 px;
float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.)) + min(max(d.x, d.y), 0.); }
void main() { vec2 q = P.xy - S.xy * .5, off = -L.xy / L.z * S.z; // where the top edge throws its shadow
  float a = .5 * (1. - smoothstep(-1., 7., box(q, S.xy * .5))), b = .34 * (1. - smoothstep(-8., 13., box(q - off * .5, S.xy * .5 + abs(off) * .5)));
  vec2 edge = min(gl_FragCoord.xy, px - gl_FragCoord.xy); // never a hard line where the picture ends
  o = vec4(0, 0, 0, max(a, b) * strength * smoothstep(0., 36., min(edge.x, edge.y))); }`;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
/** The camera looking at `at` from the given direction, as far away as it takes to keep the box `size` in the picture. */
const SUN = [-0.6583, 0.4672, 0.5903];
function camera(back, at, size, tanX, aspect) {
  const z = unit(back), x = unit(cross([0, 0, 1], z)), y = cross(z, x), n = 20, f = 6000, ty = tanX / aspect;
  let D = 2.4 * Math.max(size[0], size[1]), eye; const shade = [(-SUN[0] / SUN[2]) * size[2] + 8, (-SUN[1] / SUN[2]) * size[2] - 8];
  for (let pass = 0; pass < 3; pass++) { // perspective makes this inexact: a few rounds settle it
    eye = at.map((v, i) => v + z[i] * D); let fill = 0;
    const see = (p) => { const v = sub(p, eye), deep = -dot(v, z); fill = Math.max(fill, Math.abs(dot(v, x)) / (deep * tanX), Math.abs(dot(v, y)) / (deep * ty)); };
    for (let c = 0; c < 8; c++) see([c & 1 ? size[0] : 0, c & 2 ? size[1] : 0, c & 4 ? -size[2] : 0]);
    for (let c = 0; c < 4; c++) see([c & 1 ? size[0] + shade[0] : -8, c & 2 ? size[1] + 8 : shade[1], -size[2]]); // and its shadow on the table
    D *= fill / 0.9;
  }
  eye = at.map((v, i) => v + z[i] * D);
  const V = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1], Pm = [1 / tanX, 0, 0, 0, 0, 1 / ty, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0], M = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += Pm[k * 4 + r] * V[c * 4 + k]; M[c * 4 + r] = s; }
  return { M, eye };
}

/** Start the view in `canvas`. Resolves to { total, steps, seek(p), settled } once the job is loaded and the first picture is drawn. */
export async function hero3d(canvas, url, { cells = 900000, calm = false, onturn = () => {} } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true }); if (!gl) throw new Error('no WebGL 2');
  const job = await (await fetch(url)).json(), st = job.stock;
  // ---- the job: every move of every bit on one clock
  const progs = []; let total = 0;
  for (const p of job.programs) { const mv = parse(p.gcode, progs.length ? progs[progs.length - 1].end : [0, 0, 5]), e = estimate(mv, job.machine); progs.push({ ...p, mv, T: e.T, at: total, end: [...mv.P.slice(mv.n * 3, mv.n * 3 + 3)] }); total += e.total; }
  const sim = new Sim(st.w, st.h, st.t, cells), keep = []; // keep: the board as it was at ten moments, so going back is quick
  let k = 0, i = 0, done = 0, tip = null, bit = -1; // done: the time the board is cut up to
  const reset = (s) => { if (s) { sim.H.set(s.H); k = s.k; i = s.i; done = s.t; } else { sim.reset(); k = i = done = 0; } sim.setTool(progs[k].tool); };
  reset();
  /** Cut on towards time t for a few milliseconds. True when the board is there. */
  function cutTo(t, ms) {
    if (t < done - 1e-6) reset(keep.filter((s) => s.t <= t).pop());
    const until = performance.now() + ms; let n = 0;
    for (;;) {
      const p = progs[k], P = p.mv.P;
      if (i >= p.mv.n) { if (k + 1 >= progs.length) { done = total; return true; } k++; i = 0; sim.setTool(progs[k].tool); continue; }
      const t0 = p.at + (i ? p.T[i - 1] : 0), t1 = p.at + p.T[i], j = i * 3;
      if (t1 > t) { const f = t1 > t0 ? Math.max(0, (t - t0) / (t1 - t0)) : 0; sim.cut(P[j], P[j + 1], P[j + 2], P[j] + (P[j + 3] - P[j]) * f, P[j + 1] + (P[j + 4] - P[j + 1]) * f, P[j + 2] + (P[j + 5] - P[j + 2]) * f); done = t; return true; } // part of a move: the rest is cut when its time comes
      sim.cut(P[j], P[j + 1], P[j + 2], P[j + 3], P[j + 4], P[j + 5]); i++; done = t1;
      const mark = (keep.length + 1) * total / 10; if (done >= mark && keep.length < 9) keep.push({ t: done, k, i, H: sim.H.slice() });
      if (++n % 400 === 0 && performance.now() > until) return false;
    }
  }
  /** Where the bit is at time t, and which bit. */
  function bitAt(t) {
    let q = progs.length - 1; while (q > 0 && progs[q].at > t) q--;
    const p = progs[q], T = p.T, s = t - p.at; let a = 0, b = p.mv.n - 1;
    while (a < b) { const m = (a + b) >> 1; if (T[m] < s) a = m + 1; else b = m; }
    const t0 = a ? T[a - 1] : 0, f = T[a] > t0 ? Math.min(1, Math.max(0, (s - t0) / (T[a] - t0))) : 1, P = p.mv.P, j = a * 3;
    return { q, pos: [P[j] + (P[j + 3] - P[j]) * f, P[j + 1] + (P[j + 4] - P[j + 1]) * f, P[j + 2] + (P[j + 5] - P[j + 2]) * f] };
  }

  // ---- drawing
  const make = (vs, fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const q = gl.createShader(t); gl.shaderSource(q, s); gl.compileShader(q); if (!gl.getShaderParameter(q, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(q)); gl.attachShader(p, q); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; };
  const top = make(VS_TOP, FS_WOOD), flat = make(VS_FLAT, FS_WOOD), metal = make(VS_FLAT, FS_BIT), ground = make(VS_GROUND, FS_GROUND);
  const buffer = (data, sizes, index) => { const v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); const stride = sizes.reduce((a, b) => a + b, 0) * 4; let o = 0; sizes.forEach((n, l) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, stride, o); o += n * 4; }); if (index) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); } gl.bindVertexArray(null); return { v, n: index ? index.length : data.length / (stride / 4) }; };
  const G = Math.min(sim.nx - 1, cells > 500000 ? 520 : 320), gv = new Float32Array((G + 1) * (G + 1) * 2), gi = new Uint32Array(G * G * 6); // the top: a sheet that takes its height from the simulator
  for (let y = 0, o = 0; y <= G; y++) for (let x = 0; x <= G; x++) { gv[o++] = x / G; gv[o++] = y / G; }
  for (let y = 0, o = 0; y < G; y++) for (let x = 0; x < G; x++) { const a = y * (G + 1) + x; gi[o++] = a; gi[o++] = a + 1; gi[o++] = a + G + 2; gi[o++] = a; gi[o++] = a + G + 2; gi[o++] = a + G + 1; }
  const sheet = buffer(gv, [2], gi), w = st.w, h = st.h, d = -st.t;
  const wall = (a, b, n) => [...a, 0, ...n, ...b, 0, ...n, ...b, d, ...n, ...a, 0, ...n, ...b, d, ...n, ...a, d, ...n];
  const sides = buffer(new Float32Array([...wall([0, 0], [w, 0], [0, -1, 0]), ...wall([w, 0], [w, h], [1, 0, 0]), ...wall([w, h], [0, h], [0, 1, 0]), ...wall([0, h], [0, 0], [-1, 0, 0])]), [3, 3]);
  const far = Math.max(w, h), floor = buffer(new Float32Array([-far, -far, w + far, -far, w + far, h + far, -far, -far, w + far, h + far, -far, h + far]), [2]);
  const bits = progs.map((p) => { // each bit: its side view turned round its axis
    const { p: pr, len } = bitShape({ flutes: 2, ...p.tool }), o = [], R = 28, pts = pr.filter((q) => q[0] <= len);
    for (let s = 1; s < pts.length; s++) { const [z0, r0] = pts[s - 1], [z1, r1] = pts[s], l = Math.hypot(z1 - z0, r1 - r0) || 1, nr = (z1 - z0) / l, nz = -(r1 - r0) / l;
      for (let u = 0; u < R; u++) { const a = (u / R) * 6.28319, b = ((u + 1) / R) * 6.28319, v = (z, r, an) => [Math.cos(an) * r, Math.sin(an) * r, z, Math.cos(an) * nr, Math.sin(an) * nr, nz]; o.push(...v(z0, r0, a), ...v(z0, r0, b), ...v(z1, r1, b), ...v(z0, r0, a), ...v(z1, r1, b), ...v(z1, r1, a)); } }
    return buffer(new Float32Array(o), [3, 3]);
  });
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, sim.stride, sim.ny + 2, 0, gl.RED, gl.FLOAT, sim.H); sim.dirty = false;

  const HOME = { yaw: -0.42, pitch: 0.88 }, view = { ...HOME }; let want = total, shown = -1, raf = 0, lost = false, sway = 0;
  function draw() {
    const r = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2), W = Math.max(2, Math.round(r.width * dpr)), Hh = Math.max(2, Math.round(r.height * dpr));
    if (canvas.width !== W || canvas.height !== Hh) { canvas.width = W; canvas.height = Hh; }
    if (sim.dirty) { gl.bindTexture(gl.TEXTURE_2D, tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sim.stride, sim.ny + 2, gl.RED, gl.FLOAT, sim.H); sim.dirty = false; }
    const yaw = view.yaw + sway, cp = Math.cos(view.pitch), { M, eye } = camera([Math.sin(yaw) * cp, -Math.cos(yaw) * cp, Math.sin(view.pitch)], [w / 2, h / 2, d / 2], [w, h, st.t], Math.tan(0.3), W / Hh);
    const b = want > 0 && want < total ? bitAt(want) : null;
    gl.viewport(0, 0, W, Hh); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const use = (p) => { gl.useProgram(p); const u = (n) => gl.getUniformLocation(p, n); gl.uniform1i(u('H'), 0); gl.uniform3f(u('S'), w, h, st.t); gl.uniform2f(u('N'), sim.nx, sim.ny); gl.uniformMatrix4fv(u('M'), false, M); gl.uniform3fv(u('eye'), eye); gl.uniform4f(u('tool'), ...(b ? b.pos : [0, 0, 0]), b ? progs[b.q].tool.d / 2 : 0); return u; };
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    { const u = use(ground); gl.uniform1f(u('strength'), matchMedia('(prefers-color-scheme: dark)').matches ? 1.1 : 1); gl.uniform2f(u('px'), W, Hh); } gl.bindVertexArray(floor.v); gl.drawArrays(gl.TRIANGLES, 0, floor.n);
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);
    use(top); gl.bindVertexArray(sheet.v); gl.drawElements(gl.TRIANGLES, sheet.n, gl.UNSIGNED_INT, 0);
    use(flat); gl.bindVertexArray(sides.v); gl.drawArrays(gl.TRIANGLES, 0, sides.n);
    if (b) { const m = new Float32Array(M), [x, y, z] = b.pos; for (let c = 0; c < 4; c++) m[12 + c] += M[c] * x + M[4 + c] * y + M[8 + c] * z; // the bit's own place
      const u = use(metal); gl.uniformMatrix4fv(u('M'), false, m); gl.uniform3f(u('eye'), eye[0] - x, eye[1] - y, eye[2] - z); gl.bindVertexArray(bits[b.q].v); gl.drawArrays(gl.TRIANGLES, 0, bits[b.q].n); }
    gl.bindVertexArray(null); shown = want;
  }
  const frame = () => { raf = 0; if (lost) return; const there = cutTo(want, 11); draw(); if (!there) ask(); else if (settle) { const f = settle; settle = null; f(); } };
  const ask = () => { if (!raf) raf = requestAnimationFrame(frame); };
  let settle = null;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });

  // ---- turning it
  let grab = null, turned = false;
  const turn = (dy, dp) => { view.yaw += dy; view.pitch = Math.min(1.5, Math.max(0.3, view.pitch + dp)); sway = 0; if (!turned) { turned = true; onturn(); } ask(); };
  canvas.addEventListener('pointerdown', (e) => { if (e.button) return; grab = { x: e.clientX, y: e.clientY }; try { canvas.setPointerCapture(e.pointerId); } catch (q) { /* gone already */ } canvas.classList.add('held'); });
  canvas.addEventListener('pointermove', (e) => { if (!grab) return; turn((e.clientX - grab.x) * 0.008, (e.clientY - grab.y) * 0.006); grab = { x: e.clientX, y: e.clientY }; });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(n, () => { grab = null; canvas.classList.remove('held'); });
  canvas.addEventListener('dblclick', () => { Object.assign(view, HOME); sway = 0; ask(); });
  canvas.addEventListener('keydown', (e) => { const a = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key]; if (a) { e.preventDefault(); turn(...a); } });
  new ResizeObserver(ask).observe(canvas); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', ask);

  await new Promise((ok) => { settle = ok; ask(); }); // the finished piece first: the same picture the page starts with
  return {
    total, steps: progs.map((p) => ({ at: p.at, name: `${p.name}, ${p.tool.name}` })),
    /** Show the job at p (0 to 1). `moving`: it is playing, so the view may drift a little until someone turns it. */
    seek(p, moving) { want = Math.min(1, Math.max(0, p)) * total; if (moving && !turned && !calm) sway = 0.1 * Math.sin(performance.now() / 2600); ask(); },
  };
}
