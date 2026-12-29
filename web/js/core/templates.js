// Built-in designs. Each one is drawn from a few sizes, so it still fits after changing them.
import { union, diff, offset, thicken } from './geom.js';
import { fitText, pathObject, polyContours } from './shapes.js';

export const rect = (name, x, y, w, h, r = 0) => ({ type: 'rect', name, x, y, w, h, r });
export const disc = (name, x, y, w, h = w) => ({ type: 'ellipse', name, x, y, w, h });
/** Text as large as fits in a box. */
export function text(name, str, font, x, y, maxW, maxH, o = {}) {
  const t = fitText({ type: 'text', name, text: String(str || ' '), font, size: 1, align: 'center', x, y, rot: 0, ...o });
  t.size = Math.round(Math.min(maxW / t.w, maxH / t.h) * 100) / 100;
  return fitText(t);
}
export const poly = (polys, name) => pathObject(polyContours(polys), name);
export const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const HEART = [{ closed: true, n: [[50, 16, 50, -4, 50, 32], [26, 42, 41, 42, 12, 42], [0, 26, 3, 36, -3, 36], [-26, 42, -12, 42, -41, 42], [-50, 16, -50, 32, -50, -4], [0, -48, -18, -30, 18, -30]] }];
const heart = (name, x, y, w) => { const o = pathObject(HEART, name), k = w / o.w; return { ...o, x, y, w, h: o.h * k }; };
export const M = 20; // room around the part
export const T = (d = 12, min = 2) => ['Thickness', 'len', d, min, 60];

/**
 * Open box with finger joints. Every block where two walls meet belongs to exactly one of them, so the parts always fit.
 * W, D, H are outside sizes; gap is the play in the joints.
 */
export function boxParts(W, D, H, t, gap = 0.1) {
  const count = (L) => { const n = Math.max(3, Math.round(L / Math.max(3 * t, 12))); return n % 2 ? n : n + 1; };
  const nz = count(H), nx = count(W), ny = count(D), seg = (v, L, n) => Math.min(n - 1, Math.max(0, Math.floor((v / L) * n)));
  // who owns a point of the shell: front/back, side or bottom
  const owner = (x, y, z) => {
    const f = y < t || y > D - t, s = x < t || x > W - t, b = z < t;
    if (f && s) return b || seg(z, H, nz) % 2 === 0 ? 'f' : 's';
    if (f && b) return seg(x, W, nx) % 2 ? 'b' : 'f';
    if (s && b) return seg(y, D, ny) % 2 ? 'b' : 's';
    return f ? 'f' : s ? 's' : b ? 'b' : null;
  };
  const build = (who, L, K, at, nu, nv) => {
    const cuts = (S, n) => [...new Set([0, t, S - t, S, ...Array.from({ length: n - 1 }, (_, i) => ((i + 1) * S) / n)])].sort((a, b) => a - b), U = cuts(L, nu), V = cuts(K, nv), cells = [];
    for (let i = 0; i + 1 < U.length; i++) for (let j = 0; j + 1 < V.length; j++) if (U[i + 1] - U[i] > 1e-6 && V[j + 1] - V[j] > 1e-6 && owner(...at((U[i] + U[i + 1]) / 2, (V[j] + V[j + 1]) / 2)) === who) cells.push(box(U[i], V[j], U[i + 1], V[j + 1]));
    return cells.reduce((a, c) => union(a.concat([c]), true), []);
  };
  const e = t / 2, shrink = (p) => (gap ? offset(p, -gap / 2, 'miter') : p);
  return { owner, front: shrink(build('f', W, H, (u, v) => [u, e, v], nx, nz)), side: shrink(build('s', D, H, (u, v) => [e, u, v], ny, nz)), bottom: shrink(build('b', W, D, (u, v) => [u, v, e], nx, ny)) };
}

/** fields: [key, [label, kind, default, min, max]]; make(v) returns { stock, objects, ops: [type, object indexes, settings] }. */
const FIRST = [
  { id: 'sign', group: 'Signs', name: 'Workshop sign', about: 'V-carved lettering, two hanging holes', fonts: ['Lobster', 'Poppins'], mat: 'pine',
    fields: { a: ['Main text', 'text', 'Workshop'], b: ['Small text', 'text', 'PLEASE KNOCK LOUDLY'], w: ['Width', 'len', 260, 120, 560], t: T() },
    make: ({ a, b, w, t }) => { const h = w * 0.58, X = w / 2 + M, Y = h / 2 + M, d = Math.max(4, w * 0.03); return { stock: { w: w + 2 * M, h: h + 2 * M, t }, objects: [rect('Plate', X, Y, w, h, w * 0.09), text('Text', a, 'Lobster', X, Y + h * 0.1, w * 0.8, h * 0.4), text('Small text', b, 'Poppins', X, Y - h * 0.24, w * 0.6, h * 0.08, { spacing: 0.08 }), disc('Left hole', M + w * 0.085, M + h * 0.85, d), disc('Right hole', M + w * 0.915, M + h * 0.85, d)], ops: [['vcarve', [1, 2]], ['pocket', [3, 4], { through: true, name: 'Hanging holes' }], ['profile', [0]]] }; } },
  { id: 'number', group: 'Signs', name: 'House number', about: 'Deep pocketed digits', fonts: ['BebasNeue'], mat: 'oak',
    fields: { a: ['Number', 'text', '42'], w: ['Width', 'len', 200, 100, 500], t: T(15) },
    make: ({ a, w, t }) => { const h = w * 0.7, X = w / 2 + M, Y = h / 2 + M, d = Math.max(4, w * 0.025); return { stock: { w: w + 2 * M, h: h + 2 * M, t }, objects: [rect('Plate', X, Y, w, h, w * 0.06), text('Number', a, 'BebasNeue', X, Y, w * 0.72, h * 0.68), disc('Left hole', M + w * 0.07, Y, d), disc('Right hole', M + w * 0.93, Y, d)], ops: [['pocket', [1], { depth: Math.min(4, t * 0.4), name: 'Digits' }], ['pocket', [2, 3], { through: true, name: 'Screw holes' }], ['profile', [0]]] }; } },
  { id: 'welcome', group: 'Signs', name: 'Round welcome sign', about: 'Script lettering inside a ring', fonts: ['Pacifico', 'Cinzel'], mat: 'pine',
    fields: { a: ['Main text', 'text', 'Welcome'], b: ['Small text', 'text', 'TO OUR HOME'], w: ['Diameter', 'len', 280, 120, 460], t: T() },
    make: ({ a, b, w, t }) => { const C = w / 2 + M; return { stock: { w: w + 2 * M, h: w + 2 * M, t }, objects: [disc('Plate', C, C, w), disc('Ring', C, C, w * 0.92), text('Text', a, 'Pacifico', C, C + w * 0.05, w * 0.74, w * 0.3), text('Small text', b, 'Cinzel', C, C - w * 0.2, w * 0.48, w * 0.05)], ops: [['engrave', [1], { tool: 'v60', depth: 1.2, name: 'Ring' }], ['vcarve', [2, 3]], ['profile', [0]]] }; } },
  { id: 'door', group: 'Signs', name: 'Door hanger', about: 'Hooks over a door handle', fonts: ['BebasNeue'], mat: 'ply',
    fields: { a: ['Text', 'text', 'DO NOT\nDISTURB', 'area'], h: ['Length', 'len', 230, 180, 400], t: T(6) },
    make: ({ a, h, t }) => { const w = 90, X = w / 2 + M, cy = M + h - 45, r = 30, hole = Array.from({ length: 96 }, (_, i) => [X + r * Math.cos((i * Math.PI) / 48), cy + r * Math.sin((i * Math.PI) / 48)]), plate = [offset([box(M + 10, M + 10, M + w - 10, M + h - 10)], 10)].flat(), slot = [[X + 2, cy + 8], [X + 60, cy + 44], [X + 60, cy + 58], [X - 14, cy + 14]]; return { stock: { w: w + 2 * M, h: h + 2 * M, t }, objects: [poly(diff(plate, union([hole, slot], true)), 'Hanger'), text('Text', a, 'BebasNeue', X, M + (h - 85) / 2, w * 0.76, (h - 110) * 0.7)], ops: [['vcarve', [1]], ['profile', [0]]] }; } },
  { id: 'coasters', group: 'Home', name: 'Coasters', about: 'Four, with a recess for the cup', fonts: [], mat: 'walnut',
    fields: { w: ['Size', 'len', 95, 60, 140], r: ['Corner radius', 'len', 14, 0, 70], t: T(9) },
    make: ({ w, r, t }) => { const g = 14, p = [0, 1].flatMap((i) => [0, 1].map((j) => [M + w / 2 + i * (w + g), M + w / 2 + j * (w + g)])); return { stock: { w: 2 * w + g + 2 * M, h: 2 * w + g + 2 * M, t }, objects: [...p.map(([x, y], i) => rect('Coaster ' + (i + 1), x, y, w, w, r)), ...p.map(([x, y], i) => disc('Recess ' + (i + 1), x, y, w * 0.84))], ops: [['pocket', [4, 5, 6, 7], { depth: Math.min(3, t * 0.4), tool: 't6', name: 'Recesses' }], ['profile', [0, 1, 2, 3]]] }; } },
  { id: 'tray', group: 'Home', name: 'Serving tray', about: 'Pocketed inside, two handles', fonts: [], mat: 'oak',
    fields: { w: ['Width', 'len', 340, 200, 560], h: ['Depth', 'len', 220, 140, 440], t: T(18) },
    make: ({ w, h, t }) => { const X = w / 2 + M, Y = h / 2 + M, e = 42; return { stock: { w: w + 2 * M, h: h + 2 * M, t }, objects: [rect('Tray', X, Y, w, h, 24), rect('Inside', X, Y, w - 2 * e, h - 28, 14), rect('Left handle', M + e / 2, Y, 20, Math.min(90, h * 0.5), 10), rect('Right handle', M + w - e / 2, Y, 20, Math.min(90, h * 0.5), 10)], ops: [['pocket', [1], { depth: t * 0.6, tool: 't6', name: 'Inside' }], ['profile', [2, 3], { side: 'inside', tabCount: 2, tool: 't6', name: 'Handles' }], ['profile', [0], { tool: 't6' }]] }; } },
  { id: 'board', group: 'Home', name: 'Cutting board', about: 'Juice groove and a handle', fonts: [], mat: 'walnut',
    fields: { w: ['Width', 'len', 320, 180, 560], h: ['Depth', 'len', 210, 130, 440], t: T(18) },
    make: ({ w, h, t }) => { const X = w / 2 + M, Y = h / 2 + M, k = 44; return { stock: { w: w + 2 * M, h: h + 2 * M, t }, objects: [rect('Board', X, Y, w, h, 20), rect('Groove', X + k / 2 - 6, Y, w - k - 28, h - 32, 14), rect('Handle', M + 22, Y, 20, Math.min(90, h * 0.5), 10)], ops: [['profile', [1], { side: 'on', tool: 'b6', through: false, depth: Math.min(4, t * 0.4), tabs: false, name: 'Juice groove' }], ['profile', [2], { side: 'inside', tabCount: 2, tool: 't6', name: 'Handle' }], ['profile', [0], { tool: 't6' }]] }; } },
  { id: 'heart', group: 'Gifts', name: 'Heart ornament', about: 'A name and a hole for a ribbon', fonts: ['GreatVibes'], mat: 'ply',
    fields: { a: ['Name', 'text', 'Ana'], w: ['Width', 'len', 110, 60, 300], t: T(5) },
    make: ({ a, w, t }) => { const X = w / 2 + M, H = heart('Heart', X, 0, w), Y = H.h / 2 + M; H.y = Y; return { stock: { w: w + 2 * M, h: H.h + 2 * M, t }, objects: [H, text('Name', a, 'GreatVibes', X, Y + H.h * 0.02, w * 0.62, H.h * 0.34), disc('Ribbon hole', X, Y + H.h * 0.2 + w * 0.02, Math.max(3.6, w * 0.035))], ops: [['vcarve', [1]], ['pocket', [2], { through: true, tool: 't2', name: 'Ribbon hole' }], ['profile', [0]]] }; } },
  { id: 'snow', group: 'Gifts', name: 'Snowflake', about: 'Six-armed ornament in one outline', fonts: [], mat: 'ply',
    fields: { w: ['Size', 'len', 120, 80, 300], t: T(5) },
    make: ({ w, t }) => { const C = w / 2 + M, R = w / 2 - w * 0.03, lines = []; for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3, at = (r, b = 0) => [C + r * Math.cos(a + b), C + r * Math.sin(a + b)]; lines.push([at(0), at(R)]); for (const [r, l] of [[0.45, 0.24], [0.72, 0.2]]) for (const s of [-1, 1]) { const p = at(R * r); lines.push([p, [p[0] + R * l * Math.cos(a + (s * Math.PI) / 3), p[1] + R * l * Math.sin(a + (s * Math.PI) / 3)]]); } } return { stock: { w: w + 2 * M, h: w + 2 * M, t }, objects: [poly(thicken(lines, w * 0.026), 'Snowflake'), disc('Ribbon hole', C, C, Math.max(2.4, w * 0.024))], ops: [['pocket', [1], { through: true, tool: 't2', name: 'Hole' }], ['profile', [0], { tool: 't2', tabCount: 6, tabWidth: 4, tabHeight: 1.5 }]] }; } },
  { id: 'box', group: 'Workshop', name: 'Finger-joint box', about: 'Five parts that slot together', fonts: [], mat: 'ply',
    fields: { w: ['Width', 'len', 140, 60, 400], d: ['Depth', 'len', 100, 60, 400], h: ['Height', 'len', 60, 30, 250], t: ['Sheet thickness', 'len', 6, 3, 18], gap: ['Play in the joints', 'len', 0.1, 0, 0.6] },
    make: ({ w, d, h, t, gap }) => { const p = boxParts(w, d, h, t, gap), g = 14, at = (q, x, y, n) => poly(q.map((r) => r.map(([a, b]) => [a + x, b + y])), n), x2 = M + w + g; return { stock: { w: w + g + Math.max(w, d) + 2 * M, h: Math.max(d, h * 2 + g) + h + g + 2 * M, t }, objects: [at(p.bottom, M, M, 'Bottom'), at(p.side, x2, M, 'Left side'), at(p.side, x2, M + h + g, 'Right side'), at(p.front, M, M + Math.max(d, h * 2 + g) + g, 'Front'), at(p.front, x2, M + Math.max(d, h * 2 + g) + g, 'Back')], ops: [['profile', [0, 1, 2, 3, 4], { dogbones: true, tool: t < 8 ? 't2' : 't3175', tabWidth: 5, tabHeight: Math.min(2, t / 2) }]] }; } },
  { id: 'bits', group: 'Workshop', name: 'Bit holder', about: 'A block with a hole for every bit', fonts: [], mat: 'pine',
    fields: { nx: ['Holes across', '', 8, 1, 30], ny: ['Rows', '', 3, 1, 15], d: ['Hole diameter', 'len', 6.3, 3.4, 20], s: ['Spacing', 'len', 18, 8, 60], t: T(28) },
    make: ({ nx, ny, d, s, t }) => { nx = Math.round(nx); ny = Math.round(ny); s = Math.max(s, d + 3); const w = (nx + 0.4) * s, h = (ny + 0.4) * s, o = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) o.push(disc('Hole', M + s * (0.7 + i), M + s * (0.7 + j), d)); return { stock: { w: w + 2 * M, h: h + 2 * M, t }, objects: o, ops: [['pocket', o.map((_, i) => i), { depth: Math.min(16, t * 0.6), name: 'Holes' }]] }; } },
  { id: 'grid', group: 'Workshop', name: 'Spoilboard hole grid', about: 'Evenly spaced holes for clamps or dowels', fonts: [], mat: 'mdf',
    fields: { w: ['Width', 'len', 500, 100, 1500], h: ['Depth', 'len', 400, 100, 1500], s: ['Spacing', 'len', 75, 20, 300], d: ['Hole diameter', 'len', 8, 4, 30], t: T() },
    make: ({ w, h, s, d, t }) => { const nx = Math.max(1, Math.floor((w - 20) / s)), ny = Math.max(1, Math.floor((h - 20) / s)), o = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) o.push(disc('Hole', w / 2 + (i - (nx - 1) / 2) * s, h / 2 + (j - (ny - 1) / 2) * s, d)); return { stock: { w, h, t }, objects: o, ops: [['pocket', o.map((_, i) => i), { depth: t * 0.8, name: 'Holes' }]] }; } },
  { id: 'test', group: 'Workshop', name: 'Accuracy test', about: 'Measure it to check your machine', fonts: ['Poppins'], mat: 'mdf',
    fields: { t: T(6) },
    make: ({ t }) => ({ stock: { w: 140, h: 100, t }, objects: [rect('100 x 60 mm', 70, 50, 100, 60), rect('20 mm square', 42, 50, 20, 20), disc('20 mm circle', 72, 50, 20), disc('10 mm hole', 96, 50, 10), text('Label', '100 x 60', 'Poppins', 70, 27, 40, 5)], ops: [['pocket', [1, 2], { depth: 2 }], ['pocket', [3], { through: true, name: 'Hole' }], ['engrave', [4], { depth: 0.3 }], ['profile', [0]]] }) },
  { id: 'dish', group: '3D', name: 'Star in a dish', about: '3D relief, roughed then finished', fonts: [], mat: 'walnut',
    fields: { w: ['Diameter', 'len', 130, 70, 300], t: T(18, 12) },
    make: ({ w, t }) => { const C = w / 2 + 15, D = Math.min(t - 4, w * 0.085); return { stock: { w: w + 30, h: w + 30, t }, objects: [{ ...disc('Dish', C, C, w), body: { profile: 'flat', height: 1, base: D, combine: 'max' } }, { type: 'star', name: 'Star', points: 5, inner: 0.45, x: C, y: C + w * 0.015, w: w * 0.77, h: w * 0.73, body: { profile: 'dome', height: D * 0.9, base: D * 0.92, angle: 45, combine: 'max' } }], ops: [['rough3d', [0, 1]], ['finish3d', [0, 1]]] }; } },
  { id: 'heart3d', group: '3D', name: 'Raised heart', about: 'A rounded heart on a flat plaque', fonts: [], mat: 'oak',
    fields: { w: ['Size', 'len', 120, 70, 300], t: T(20, 12) },
    make: ({ w, t }) => { const C = w / 2 + M, D = Math.min(t - 6, w * 0.09); return { stock: { w: w + 2 * M, h: w + 2 * M, t }, objects: [rect('Plaque', C, C, w, w, w * 0.12), { ...rect('Background', C, C, w * 0.9, w * 0.9, w * 0.08), body: { profile: 'flat', height: 1, base: D, combine: 'max' } }, { ...heart('Heart', C, C, w * 0.7), body: { profile: 'dome', height: D * 0.9, base: D * 0.92, angle: 45, combine: 'max' } }], ops: [['rough3d', [1, 2]], ['finish3d', [1, 2]], ['profile', [0], { tool: 't6' }]] }; } },
];
export const GROUPS = ['Signs', 'Home', 'Gifts', 'Art', 'Workshop', '3D'];
/** Every design, in gallery order.  Filled by gallery.js. */
export const TEMPLATES = [];
export function register(more) { GROUPS.push(...new Set(more.map((t) => t.group).filter((g) => !GROUPS.includes(g)))); TEMPLATES.push(...GROUPS.flatMap((g) => FIRST.concat(more).filter((t) => t.group === g))); }
export const defaults = (tpl) => Object.fromEntries(Object.entries(tpl.fields).map(([k, f]) => [k, f[2]]));
/** Project and toolpath list for a template. Its fonts must be loaded. */
export function design(tpl, v) {
  const r = tpl.make({ ...defaults(tpl), ...v }), n = (q) => Math.round(q * 100) / 100;
  return { ...r, name: tpl.name, stock: { w: n(r.stock.w), h: n(r.stock.h), t: r.stock.t, mat: tpl.mat } };
}
