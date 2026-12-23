// Calls for attention: a chime, a system notification and the page title.
import { settings } from './state.js';
import { native, callNative } from './grbl/ports.js';

let ctx = null, timer = 0, title = '';
const A = window.AudioContext || window.webkitAudioContext;
function chime() {
  if (!ctx || !settings.change.sound) return;
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  const t = ctx.currentTime + 0.05;
  [[880, 0], [1175, 0.18], [880, 0.5], [1175, 0.68]].forEach(([f, d]) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
    g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.5, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.45);
    o.start(t + d); o.stop(t + d + 0.5);
  });
}
/** Call from a click: browsers allow sound and ask about notifications only then. */
export function allowAlerts() {
  if (A && settings.change.sound) { ctx = ctx || new A(); ctx.resume().catch(() => {}); }
  if (!settings.change.notify) return;
  if (native) callNative('allowNotify').catch(() => {});
  else if (window.Notification && Notification.permission === 'default') Promise.resolve(Notification.requestPermission()).catch(() => {});
}
/** repeat: chime again every 15 s until someone touches the app. */
export function callOut(head, body, repeat) {
  hush(); chime();
  if (repeat) { title = document.title; document.title = '\u25cf ' + head; timer = setInterval(chime, 15000); }
  if (!settings.change.notify) return;
  if (native) callNative('notify', { title: head, body }).catch(() => {});
  else if (window.Notification && Notification.permission === 'granted' && (document.hidden || !document.hasFocus())) {
    try { const n = new Notification(head, { body, tag: 'millfly', icon: 'icon.svg' }); n.onclick = () => { window.focus(); n.close(); }; } catch (e) { /* not available here */ }
  }
}
export function hush() { if (timer) { clearInterval(timer); timer = 0; document.title = title; } }
for (const e of ['pointerdown', 'keydown']) addEventListener(e, hush, true);
