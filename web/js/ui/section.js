// Words and a side view for the depth of a toolpath.
import { h, fmt, unit } from './dom.js';
import { COLORS } from './editor2d.js';

const mm = (v) => `${fmt(v)} ${unit()}`;
export const depthShort = (c) => (c.depth === null ? 'Depth follows the shape' : c.through ? 'All the way through' : `${c.byShape ? 'Up to ' : ''}${mm(c.depth)} deep`);
export function depthText(c) {
  if (c.depth === null) return 'The depth follows from the shape. It is shown here once the toolpath is calculated.';
  if (!c.depth) return 'The depth is zero, so nothing is cut.';
  const a = c.through ? `Cuts through all ${mm(c.t)} of material${c.over > 1e-6 ? ` and ${mm(c.over)} into the board below` : ''}` : `Goes ${c.byShape ? 'up to ' : ''}${mm(c.depth)} deep and leaves ${mm(c.left)} of material below`;
  const n = c.passes, b = !n ? '' : c.type === 'drill' ? (n > 1 ? `, in ${n} steps of ${mm(c.per)}` : ', in one go') : n > 1 ? `, in ${n} passes of ${mm(c.per)}` : ', in a single pass';
  return `${a}${b}.${c.tabs ? ` ${c.tabs.min < c.tabs.count ? `${c.tabs.min} to ` : ''}${c.tabs.count} tab${c.tabs.count === 1 ? '' : 's'}${c.tabs.min < c.tabs.count ? ' per outline' : ''}, ${mm(c.tabs.h)} high, ${c.tabs.count === 1 ? 'keeps' : 'keep'} the piece attached.` : ''}`;
}
function s(tag, attrs, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  el.append(...kids.flat().filter(Boolean)); return el;
}
/** Side view: the material, what is removed, every pass, tabs, and what stays below. Heights are to scale, widths are not. */
export function sideView(c) {
  const L = 74, R = 216, top = 16, H = 70, k = H / c.t, floor = top + H, d = c.depth || 0, y = (z) => (z > c.t ? floor + Math.min(9, Math.max(3, (z - c.t) * k)) : top + (z > 0 ? Math.max(2, z * k) : 0)), bot = y(d), col = COLORS[c.type];
  const mid = (L + R) / 2, wide = c.type === 'surface', half = wide ? (R - L) / 2 : /3d$/.test(c.type) ? 52 : c.type === 'pocket' ? 40 : c.type === 'drill' ? 8 : 15, a = mid - half, b = mid + half;
  const shape = /3d$/.test(c.type) ? `M${a} ${top}Q${mid} ${2 * bot - top} ${b} ${top}Z` : c.kind === 'v' ? `M${a} ${top}L${mid} ${bot}L${b} ${top}Z` : `M${a} ${top}V${bot}H${b}V${top}Z`;
  const text = (x, Y, t, at = {}) => s('text', { x, y: Y, 'dominant-baseline': 'middle', ...at }, t), arrow = (x, y0, y1) => s('path', { class: 'dim', d: `M${x - 4} ${y0}H${x + 4}M${x - 4} ${y1}H${x + 4}M${x} ${y0}V${y1}` });
  const el = s('svg', { class: 'side', viewBox: '0 0 290 106', role: 'img', 'aria-label': `Side view. ${depthText(c)}` },
    s('rect', { class: 'bed', x: L - 8, y: floor, width: R - L + 16, height: 12 }), s('rect', { class: 'wood', x: L, y: top, width: R - L, height: H }),
    d ? s('path', { d: shape, class: 'gone' }) : null, d ? s('path', { d: shape, fill: col, 'fill-opacity': 0.3, stroke: col, 'stroke-width': 1.5 }) : null,
    d && c.passes > 1 && c.passes <= 20 && c.kind !== 'v' ? Array.from({ length: c.passes - 1 }, (_, i) => top + Math.min(c.t, c.per * (i + 1)) * k).map((Y) => s('path', { d: `M${a} ${Y}H${b}`, stroke: col, 'stroke-width': 1, 'stroke-dasharray': '3 2' })) : null,
    c.tabs ? s('rect', { class: 'wood tab', x: a, y: top + c.tabs.top * k, width: b - a, height: Math.max(2, Math.min(floor, bot) - top - c.tabs.top * k) }) : null,
    c.tabs ? text(b + 6, (top + c.tabs.top * k + Math.min(floor, bot)) / 2, 'tab', { class: 'onwood' }) : null,
    d ? arrow(L - 14, top, bot) : null, d ? text(L - 22, (top + bot) / 2, mm(d), { 'text-anchor': 'end', class: 'key' }) : null,
    arrow(R + 14, top, floor), text(R + 22, top + H / 2, mm(c.t)),
    d && !c.through && floor - bot > 15 ? text(mid, (bot + floor) / 2, `${mm(c.left)} left`, { 'text-anchor': 'middle', class: 'onwood' }) : null);
  return el;
}
/** Small gauge for a list row: how much of the thickness is cut. */
export const gauge = (c) => h('i.gauge', { 'aria-hidden': 'true' }, h('i', { style: `height:${c.depth ? Math.min(100, Math.max(8, (c.depth / c.t) * 100)) : 0}%` }));
