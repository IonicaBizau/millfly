// The popup to connect a machine: by USB, or the practice machine.
import { settings, on } from '../state.js';
import { h, icon, btn, dialog, fmt, unit } from './dom.js';

let redraw = null; on('settings', () => { if (redraw) redraw(); });
const note = (t, c) => h('p.note', { class: c }, t);

/** app: ports() lists the ports where the app has to ask itself (Mac), openUsb(port) connects, openPractice() connects the practice machine. */
export function connectDialog(app) {
  let busy = '', wrong = '', ports = null, open = true; const box = h('div.wiz'), g = app.grbl;
  const refocus = () => { const e = box.querySelector('.list button') || box.querySelector('.choice'); if (e && open) e.focus(); };
  const go = async (what, f) => {
    if (busy) return; busy = what; wrong = ''; draw();
    try { const r = await f(); busy = ''; if (r === false) { draw(); refocus(); return; } if (open) d.close(); app.tab('machine'); } catch (e) { busy = ''; wrong = e.message; draw(); refocus(); }
  };
  const usb = () => go('usb', async () => {
    if (!app.ports) return app.openUsb();
    const all = await app.ports(), l = all.some((p) => p.usb) ? all.filter((p) => p.usb) : all; ports = null;
    if (!l.length) throw new Error('No USB machine found. Check the cable and that the machine is switched on.');
    if (l.length === 1 && l[0].usb) return app.openUsb(l[0]);
    ports = l; return false;
  });
  const choice = (ic, name, text, f, c) => h('button.choice', { type: 'button', onclick: f, disabled: !!busy, class: c }, icon(ic, 26), h('span', null, h('strong', null, name), text));
  const draw = () => {
    const m = settings.machine;
    box.replaceChildren(h('div.row', { style: 'align-items:center' }, h('div.grow', null, h('strong', null, m.name), note(`${fmt(m.w, 0)} × ${fmt(m.h, 0)} × ${fmt(m.z, 0)} ${unit()} work area${m.read ? ', read from the machine' : ''}`)), h('div', null, btn('Change', 'settings', () => app.machineSettings(), { disabled: !!busy }))),
      h('div.choices', null,
        app.canSerial ? choice('usb', busy === 'usb' ? 'Connecting…' : 'Connect by USB', 'Plug the machine in and switch it on first', usb, 'main') : note('This browser cannot use USB devices. Open this page in Chrome or Edge on a computer, or use the Millfly app.', 'warn'),
        ports && h('div.list', null, h('div.lh', null, 'Which one is your machine?'), ports.map((p) => h('button.li', { type: 'button', disabled: !!busy, onclick: () => go('usb', () => app.openUsb(p)) }, icon('usb', 18), h('span', null, p.name, h('small', null, p.path.replace('/dev/', '')))))),
        choice('play', busy === 'practice' ? 'Connecting…' : 'Use the practice machine', 'Behaves like a real one, so you can try everything safely', () => go('practice', app.openPractice))),
      wrong && h('p.note.warn', { role: 'alert' }, wrong));
  };
  draw(); redraw = draw;
  const d = dialog('Connect your machine', box, null, { closed: () => { open = false; redraw = null; } });
  const first = box.querySelector('.choice'); if (first && !g.connected) first.focus();
}
