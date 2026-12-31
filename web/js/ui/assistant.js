// AI apps: the dialog to connect one, and the picture it gets to see.
import { S, settings, saveSettings, material } from '../state.js';
import { worldContours, boxOf } from '../core/shapes.js';
import { path2D } from './editor2d.js';
import { h, btn, seg, toggle, dialog, toast } from './dom.js';

/** The simulated material from above as a PNG in base64: the light falls from the upper left, deeper is darker, black is cut through. */
export function picture(sim, labels) {
  const st = S.doc.stock, W = Math.max(60, Math.round(st.w >= st.h ? 1000 : (1000 * st.w) / st.h)), H = Math.max(60, Math.round(st.w >= st.h ? (1000 * st.h) / st.w : 1000)), cv = h('canvas', { width: sim.nx, height: sim.ny }), g = cv.getContext('2d'), im = g.createImageData(sim.nx, sim.ny), face = material().rgb[0];
  const z = (i, j) => Math.max(-sim.t, sim.H[(Math.min(sim.ny - 1, Math.max(0, j)) + 1) * sim.stride + Math.min(sim.nx - 1, Math.max(0, i)) + 1]);
  for (let j = 0; j < sim.ny; j++) for (let i = 0; i < sim.nx; i++) {
    const v = z(i, j), o = ((sim.ny - 1 - j) * sim.nx + i) * 4; im.data[o + 3] = 255; if (v <= -sim.t + 0.02) continue;
    const nx = (z(i - 1, j) - z(i + 1, j)) / (2 * sim.cx), ny = (z(i, j - 1) - z(i, j + 1)) / (2 * sim.cy), lit = Math.max(0, (-0.5 * nx + 0.55 * ny + 0.67) / Math.hypot(nx, ny, 1)), k = (0.3 + 1.04 * lit) * (1 + (0.45 * v) / sim.t);
    for (let c = 0; c < 3; c++) im.data[o + c] = Math.min(255, face[c] * k * 255);
  }
  g.putImageData(im, 0, 0);
  const out = h('canvas', { width: W, height: H }), q = out.getContext('2d'), k = W / st.w; q.imageSmoothingQuality = 'high'; q.drawImage(cv, 0, 0, W, H);
  if (labels) {
    q.save(); q.setTransform(k, 0, 0, -k, 0, H); q.strokeStyle = '#0a58ff'; q.lineWidth = 1.5 / k; for (const o of S.doc.objects) q.stroke(path2D(worldContours(o))); q.restore();
    q.font = '600 14px system-ui, sans-serif'; q.textBaseline = 'top'; for (const o of S.doc.objects) { const b = boxOf(o), x = Math.min(W - 60, Math.max(2, b.x0 * k)), y = Math.min(H - 18, Math.max(2, H - b.y1 * k)); q.fillStyle = '#fff'; q.fillRect(x, y, q.measureText(o.id).width + 6, 18); q.fillStyle = '#0a58ff'; q.fillText(o.id, x + 3, y + 2); }
  }
  return out.toDataURL('image/png').split(',')[1];
}

const note = (t, c) => h('p.note', { class: c }, t), steps = (l) => h('ol.steps-list', null, l.map((t) => h('li', null, t)));
const copy = (label, text) => h('div.copy', null, h('small', null, label), h('code', null, text), btn('Copy', 'copy', async () => { await navigator.clipboard.writeText(text); toast('Copied', 'good'); }));
/** link(on): opens or closes the door for AI apps, and gives { command, args, env, moved }. */
export function assistantDialog(link) {
  const box = h('div'); let which = 'chatgpt', info = null;
  const how = () => {
    const env = Object.entries(info.env || {}), json = JSON.stringify({ mcpServers: { millfly: { command: info.command, args: info.args, ...(env.length && { env: info.env }) } } }, null, 2);
    if (which === 'chatgpt') return [steps(['In the ChatGPT desktop app, open Settings, then MCP servers.', 'Add a server named millfly and choose STDIO.', 'Copy these values into it, save, and restart it.']), copy('Command', info.command), ...info.args.map((a) => copy('Argument', a)), ...env.map(([k, v]) => copy('Environment variable', `${k}=${v}`))];
    if (which === 'claude') return [steps(['In the Claude desktop app, open Settings, then Developer, then Edit Config.', 'Put this into the file. If it already lists servers, add only the millfly part to them.', 'Quit Claude completely and open it again.']), copy('Configuration', json)];
    return [note('Any app that can start a local MCP server (stdio) works. Most of them take this configuration.'), copy('Configuration', json)];
  };
  const draw = () => box.replaceChildren(...[
    note('Let an AI app on this computer, such as ChatGPT or Claude, prepare jobs in the open project: choose a design, set the sizes, add toolpaths, check them in the simulation and correct them.'),
    toggle('Let AI apps work in Millfly', !!settings.assistant, async (on) => { try { info = await link(on); settings.assistant = on; saveSettings(); } catch (e) { toast(e.message, 'bad'); } draw(); }),
    settings.assistant && info && (info.moved ? note('macOS runs Millfly from a temporary place now. Quit it, move Millfly to the Applications folder, open it from there, and come back here.', 'warn') : h('div', null, h('h3', null, 'Connect your app'), seg([['chatgpt', 'ChatGPT'], ['claude', 'Claude'], ['other', 'Other']], which, (v) => { which = v; draw(); }, { label: 'App' }), how(), note('Keep Millfly open while you work with the AI. Then ask, for example: “Make a 300 × 120 mm oak sign that says Workshop.”'))),
    note('An AI app can change the project, and Undo takes it back. It cannot connect to, move or start the machine. What it reads, such as names, sizes and pictures of the project, goes to the company behind the AI app. AI makes mistakes: watch the simulation before you cut.'),
  ].filter(Boolean));
  draw(); dialog('AI apps', box, [['Done', null, 'primary']]).el.dataset.assistant = '1';
  if (settings.assistant) link(true).then((r) => { info = r; draw(); }, (e) => toast(e.message, 'bad'));
}
