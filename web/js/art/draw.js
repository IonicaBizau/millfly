// Pencil and scissors for the clipart: every shape is a list of polygons in a box of about 100 x 100, middle at 0,0, Y up.
import { union, unite, diff, intersect, offset, thicken, bounds, area } from '../core/geom.js';
export { union, unite, diff, intersect, offset, thicken, bounds };

export const PI = Math.PI, TAU = PI * 2, { sin, cos, min, max, abs, sqrt, hypot } = Math, rad = (d) => (d * PI) / 180;
export const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const at = (r, a, x = 0, y = 0) => [x + r * cos(rad(a)), y + r * sin(rad(a))];
/** Move, turn (degrees), scale. */
export const T = (ps, x = 0, y = 0, rot = 0, sx = 1, sy = sx) => { const c = cos(rad(rot)), s = sin(rad(rot)), q = ps.map((p) => p.map(([a, b]) => [x + a * sx * c - b * sy * s, y + a * sx * s + b * sy * c])); return sx * sy < 0 ? q.map((p) => p.reverse()) : q; };
export const mir = (ps) => T(ps, 0, 0, 0, -1, 1);
export const U = (...a) => union(a.flat(), true), D = (a, ...b) => diff(U(a), U(...b)), I = (a, b) => intersect(U(a), U(b));
export const both = (ps) => U(ps, mir(ps)); // left and right half
export const E = (x, y, a, b = a, rot = 0, n = 72) => T([list(n, (i) => at(1, (i * 360) / n))], x, y, rot, a, b);
/** Counter-clockwise, so that overlapping parts add up instead of cancelling out. */
export const ccw = (ps) => ps.map((p) => (area(p) < 0 ? [...p].reverse() : p));
export const P = (...pts) => ccw([pts]);
export const R = (x, y, w, h, r = 0, rot = 0) => { r = min(r, w / 2, h / 2); const a = w / 2 - r, b = h / 2 - r; return T([r > 0.01 ? [[a, b, 0], [-a, b, 90], [-a, -b, 180], [a, -b, 270]].flatMap(([X, Y, s]) => list(9, (i) => at(r, s + i * 11.25, X, Y))) : [[-a, -b], [a, -b], [a, b], [-a, b]]], x, y, rot); };
const spline = (p, closed) => { const n = p.length, o = [], g = (i) => (closed ? p[(i + n) % n] : p[max(0, min(n - 1, i))]); for (let i = 0; i < (closed ? n : n - 1); i++) { const [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)]; for (let k = 0; k < 10; k++) { const t = k / 10, t2 = t * t, t3 = t2 * t; o.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3))); } } if (!closed) o.push(p[n - 1]); return o; };
/** Smooth closed shape through points. */
export const S = (...p) => U(ccw([spline(p, true)]));
/** Line of a given width, straight or smooth. */
export const L = (w, ...p) => thicken([p], w / 2), LS = (w, ...p) => thicken([spline(p, false)], w / 2);
export const curve = (...p) => spline(p, false);
export const arc = (r, a, b, x = 0, y = 0, n = 40) => list(n + 1, (i) => at(r, a + ((b - a) * i) / n, x, y));
/** Smooth line that gets thinner towards its end (or towards both). */
export const taper = (w, pts, two) => { const q = spline(pts, false), n = q.length, l = [], r = []; q.forEach((p, i) => { const a = q[max(0, i - 1)], b = q[min(n - 1, i + 1)], d = hypot(b[0] - a[0], b[1] - a[1]) || 1, f = i / (n - 1), h = (w / 2) * (two ? sin(PI * f) : sqrt(max(0, 1 - f))) + 0.15, u = -(b[1] - a[1]) / d, v = (b[0] - a[0]) / d; l.push([p[0] + u * h, p[1] + v * h]); r.push([p[0] - u * h, p[1] - v * h]); }); return U(ccw([l.concat(r.reverse())]), two ? [] : E(q[0][0], q[0][1], w / 2)); };
export const ring = (r, w, x = 0, y = 0) => diff(E(x, y, r, r, 0, 120), E(x, y, r - w, r - w, 0, 120));
export const spin = (n, f, start = 90) => list(n, (i) => T(typeof f === 'function' ? f(i) : f, 0, 0, start + (i * 360) / n)).flat(); // drawn along +X
export const star = (n, r1, r2, start = 90) => [list(n * 2, (i) => at(i % 2 ? r2 : r1, start + (i * 180) / n))];
export const gon = (n, r, start = 90) => [list(n, (i) => at(r, start + (i * 360) / n))];
export const soft = (ps, r) => offset(offset(ps, -r), r), softIn = (ps, r) => offset(offset(ps, r), -r);
/** Leaf from the origin along +X. bend moves the widest spot: below 1 towards the stem. */
export const leaf = (l, w, bend = 0.8) => { const n = 24, a = list(n, (i) => [(l * i) / n, w * 0.5 * sin(PI * (i / n) ** bend)]); return ccw([[...a.map(([x, y]) => [x, -y]), [l, 0], ...a.slice(1).reverse()]]); };
/** Seeded numbers, always the same for the same seed. */
export const dice = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const HEART = (k = 1) => T(ccw([[...spline([[0, 26], [10, 39], [26, 42], [42, 34], [47, 16], [38, -6], [20, -26], [0, -44]], false), ...spline([[0, -44], [-20, -26], [-38, -6], [-47, 16], [-42, 34], [-26, 42], [-10, 39], [0, 26]], false).slice(1, -1)]]), 0, 0, 0, k);
