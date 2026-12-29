// Adding a picture: V-carve it, trace it, or turn it into a height map.
import { S, settings, saveSettings } from '../state.js';
import { trace, autoThreshold } from '../io/image.js';
import { RELIEF, pictureToMap, photoLines, writePNG16 } from '../io/heightmap.js';
import { MATERIALS } from '../core/library.js';
import { path2D } from './editor2d.js';
import { bilinear, clamp } from '../core/geom.js';
import { polyContours } from '../core/shapes.js';
import { h, btn, num, pick, toggle, seg, dialog, toast, fmt, unit } from './dom.js';

const note = (t, c) => h('p.note', { class: c }, t);
/** Height map lit from the upper left. */
export function shade(cv, m) {
  const g = cv.getContext('2d'), s = Math.min(cv.width / m.gw, cv.height / m.gh), w = Math.max(1, Math.floor(m.gw * s)), hh = Math.max(1, Math.floor(m.gh * s)), im = g.createImageData(w, hh), at = (x, y) => bilinear(m.data, m.gw, m.gh, clamp(x / s, 0, m.gw - 1), clamp(y / s, 0, m.gh - 1));
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const v = at(x, y), l = clamp(0.62 + (v / 65535 - 0.5) * 0.3 + ((at(x + 1, y) - at(x - 1, y) + at(x, y + 1) - at(x, y - 1)) * w) / 5e6, 0.12, 1.08), i = (y * w + x) * 4; im.data[i] = 225 * l; im.data[i + 1] = 190 * l; im.data[i + 2] = 150 * l; im.data[i + 3] = m.masked && !v ? 0 : 255; }
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.putImageData(im, (cv.width - w) / 2, (cv.height - hh) / 2);
}
/**
 * im: { w, h, L, A, bits, real }. o: { mode, vcarve(contours, name), trace(contours, name), relief(map, w, h, height, name), saveFile }
 */
export function pictureDialog(im, name, o) {
  const st = S.doc.stock, W0 = im.real ? Math.min(st.w * 0.9, (st.h * 0.9 * im.w) / im.h) : Math.min(st.w * 0.7, (st.h * 0.7 * im.w) / im.h);
  const v = { mode: o.mode || 'vcarve', style: 'shapes', w: W0, height: Math.min(5, st.t * 0.6), threshold: autoThreshold(im), invert: false, smooth: 1, specks: 12, tol: 0.45, corners: 0.5, holes: true, bw: false, lines: 60, angle: 45, thick: 0.9, gamma: 1, ...{ r: { ...RELIEF, smooth: im.bits === 16 ? 0 : 2, detail: im.bits === 16 ? 1 : 0.5 } } };
  const cv = h('canvas', { width: 960, height: 660, role: 'img', 'aria-label': 'Preview' }), src = h('canvas', { width: 240, height: 165, role: 'img', 'aria-label': 'The picture' }), opts = h('div.form'), size = h('p.note', { role: 'status' }); let t = 0;
  { const g = src.getContext('2d'), s = Math.min(240 / im.w, 165 / im.h), w = Math.max(1, Math.floor(im.w * s)), hh = Math.max(1, Math.floor(im.h * s)), d = g.createImageData(w, hh); for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const q = Math.min(im.h - 1, Math.floor(y / s)) * im.w + Math.min(im.w - 1, Math.floor(x / s)), i = (y * w + x) * 4; d.data[i] = d.data[i + 1] = d.data[i + 2] = im.L[q] * 255; d.data[i + 3] = im.A[q] * 255; } g.putImageData(d, (240 - w) / 2, (165 - hh) / 2); }
  const outlines = () => (v.mode === 'vcarve' && v.style === 'lines' ? polyContours(photoLines(im, v)) : trace(im, v)), map = () => pictureToMap(im, v.r);
  const wood = (MATERIALS.find((m) => m.id === st.mat) || MATERIALS[0]).rgb.map((c) => `rgb(${c.map((q) => Math.round(q * 255)).join()})`);
  const draw = () => { clearTimeout(t); t = setTimeout(() => {
    size.textContent = `${fmt(v.w, 1)} × ${fmt((v.w * im.h) / im.w, 1)} ${unit()}${v.mode === 'relief' ? `, up to ${fmt(v.height)} ${unit()} high` : ''}`;
    if (v.mode === 'relief') { shade(cv, map()); return; }
    const cs = outlines(), g = cv.getContext('2d'), s = Math.min(cv.width / im.w, cv.height / im.h); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.setTransform(s, 0, 0, -s, (cv.width - im.w * s) / 2, (cv.height + im.h * s) / 2);
    g.fillStyle = v.mode === 'vcarve' ? wood[0] : '#fff'; g.fillRect(0, 0, im.w, im.h); g.fillStyle = v.mode === 'vcarve' ? '#3b2616' : '#1f2329'; if (v.bw && v.style !== 'lines') { // the picture in plain black and white, with the outlines over it
      const d = g.createImageData(im.w, im.h), c2 = document.createElement('canvas'); c2.width = im.w; c2.height = im.h; for (let i = 0; i < im.L.length; i++) { const q = im.L[i] * im.A[i] + 1 - im.A[i] < v.threshold ? 70 : 255; d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = q; d.data[i * 4 + 3] = 255; } c2.getContext('2d').putImageData(d, 0, 0);
      g.save(); g.scale(1, -1); g.drawImage(c2, 0, -im.h); g.restore(); g.strokeStyle = '#e8590c'; g.lineWidth = 2 / s; g.stroke(path2D(cs));
    } else g.fill(path2D(cs), 'evenodd');
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (!cs.length) size.textContent = 'Nothing to cut with these settings. Move the sliders.'; else if (v.mode === 'vcarve' && v.style === 'lines') size.textContent += `, lines ${fmt((v.w * Math.max(im.w, im.h)) / im.w / v.lines, 2)} ${unit()} apart`;
  }, 40); };
  const range = (l, k, a, b, step, q = v, title) => { const out = h('output', null), show = () => { out.textContent = String(+(+q[k]).toFixed(2)); }, i = h('input', { type: 'range', min: a, max: b, step, value: q[k], 'aria-label': l, oninput: () => { q[k] = +i.value; show(); draw(); } }); show(); return h('label.range', { title }, h('span', null, l), i, out); };
  const flip = (l, k, q = v) => toggle(l, q[k], (x) => { q[k] = x; draw(); });
  const ui = () => {
    const r = v.r, adv = settings.advanced; add.textContent = { vcarve: 'Add and V-carve', trace: 'Add as vectors', relief: 'Add height map' }[v.mode];
    opts.replaceChildren(seg([['vcarve', 'V-carve'], ['relief', 'Height map'], ['trace', 'Vectorise']], v.mode, (m) => { v.mode = m; ui(); }, { label: 'What to make of it' }),
      ...(v.mode === 'relief' ? [note(im.bits === 16 ? 'A 16-bit height map: light is high. All its detail is used.' : 'Light becomes high. A depth map gives the best result. For a photo or a logo, raise Roundness and Smoothing.'),
        range('Smoothing', 'smooth', 0, 24, 1, r), range('Roundness', 'round', 0, 1, 0.05, r, 'Swells the shape like a cushion, from its outline'), ...(adv ? [range('Fine detail', 'detail', 0, 1.5, 0.05, r, 'How much fine structure stays on the smoothed shape'), range('Darkest', 'low', 0, 0.9, 0.01, r, 'Everything darker becomes the lowest point'), range('Lightest', 'high', 0.1, 1, 0.01, r, 'Everything lighter becomes the highest point'), range('Middle', 'gamma', 0.3, 3, 0.05, r, 'Below 1 lifts the middle tones, above 1 lowers them'), range('Soft border', 'edge', 0, 0.4, 0.01, r)] : []),
        flip('Dark is high', 'invert', r), flip('Leave out the background', 'cut', r)]
        : [v.mode === 'vcarve' && seg([['shapes', 'Dark shapes'], ['lines', 'Photo in lines']], v.style, (m) => { v.style = m; ui(); }, { label: 'Style' }),
          ...(v.mode === 'vcarve' && v.style === 'lines' ? [note('Grooves that swell where the photo is dark. Best on a light wood with a painted or stained face.'), range('Lines', 'lines', 20, 160, 1), range('Angle', 'angle', 0, 180, 5), range('Widest groove', 'thick', 0.3, 0.95, 0.05), range('Contrast', 'gamma', 0.4, 3, 0.05), range('Smoothing', 'smooth', 1, 8, 1), flip('Carve the light areas', 'invert')]
            : [note(v.mode === 'vcarve' ? 'Good for logos, lettering and line drawings. The bit goes deeper where a shape is wider.' : 'Turns the picture into black and white, then into outlines you can edit and cut in any way.'), h('div.row', null, range('Black / white', 'threshold', 0.05, 0.95, 0.01, v, 'Everything darker than this counts as black'), btn('Auto', null, () => { v.threshold = autoThreshold(im); ui(); }, { title: 'Find the best split' })), range('Smoothing', 'smooth', 1, 8, 1), range('Skip specks', 'specks', 0, 400, 4, v, 'Leaves out spots smaller than this many pixels'), ...(adv ? [range('Fewer points', 'tol', 0.1, 4, 0.05, v, 'Lets the curve stray this many pixels from the picture'), range('Keep corners', 'corners', 0, 1, 0.05)] : []), flip('Use the light areas', 'invert'), ...(adv ? [flip('Keep the holes', 'holes')] : []), flip('Show over the black and white picture', 'bw')])].filter(Boolean)),
      h('div.g2', null, num('Width', 'len', () => v.w, (x) => { v.w = x; draw(); }, { min: 1, max: 3000 }), v.mode === 'relief' && num('Height of the relief', 'len', () => v.height, (x) => { v.height = x; draw(); }, { min: 0.1, max: 200 })),
      h('button.link', { type: 'button', onclick: () => { settings.advanced = !adv; saveSettings(); ui(); } }, adv ? 'Hide advanced settings' : 'Show advanced settings'),
      ...(v.mode === 'relief' ? [btn('Save the height map as PNG', 'download', async () => o.saveFile(`${name} height map.png`, await writePNG16(map()), 'image/png'))] : []));
    draw();
  };
  const add = h('button.btn.go', { type: 'button', onclick: () => {
    if (document.activeElement) document.activeElement.blur();
    if (v.mode === 'relief') { d.close(); o.relief(map(), v.w, (v.w * im.h) / im.w, v.height, name); return; }
    const cs = outlines(); if (!cs.length) { toast('Nothing to cut with these settings. Move the sliders.', 'bad'); return; }
    d.close(); o[v.mode](cs, v.w / im.w, name);
  } }, 'Add');
  const d = dialog('Add picture', h('div.det', null, h('div.see', null, cv, h('div.srcrow', null, src, size)), h('div.wiz', null, opts, h('div.wizfoot', null, h('span.sp'), add))), null, { class: 'xl' });
  ui();
}
