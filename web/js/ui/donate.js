// Asks for a donation after something useful is done: G-code saved or a job finished. Never while the machine is running.
// After a finished cut it asks every time; that can be switched off under Machine, in the settings.
import { settings, saveSettings } from '../state.js';
import { h, dialog } from './dom.js';

export const PAY = 'https://paypal.me/ionicabizau', DAY = 864e5;
/** After saving G-code: once a day at most, and a rest after opening PayPal or saying you donated. */
export const due = (g, now) => !g || (!g.done && now >= (g.next || 0));
/** After a cut: every time, unless it is switched off, or resting after someone gave or said they did. */
export const dueAfterCut = (g, now) => !g || (!g.off && now >= (g.rest || 0));
const later = (days, more) => { settings.give = { ...settings.give, next: Date.now() + days * DAY, ...more }; saveSettings(); };

export function donate(title = 'Support Millfly') {
  let d = null; const link = (t, path, c) => h('a.btn', { href: PAY + path, target: '_blank', rel: 'noopener', class: c, onclick: () => { later(60, { rest: Date.now() + 60 * DAY }); setTimeout(() => d.close(), 0); } }, t);
  later(1);
  d = dialog(title, h('div.giving', null, h('p', null, 'Millfly is free, and I make it in my own time. If it just saved you some work, please give something back.'),
    h('div.sums', null, link('$5', '/5USD'), link('$10', '/10USD', 'primary'), link('$25', '/25USD')), link('Another amount', '', 'wide'), h('p.note', null, 'Opens PayPal in your browser.')),
  [['I already donated', () => later(30, { rest: Date.now() + 30 * DAY }), 'quiet'], ['Not now', null]]);
  d.el.querySelector('.sums .primary').focus();
}
/** Ask if it is time, `ok` still holds and nothing else is open. */
export function ask(title, wait = 900, ok = () => true, cut = false) { if ((cut ? dueAfterCut : due)(settings.give, Date.now())) setTimeout(() => { if (ok() && !document.querySelector('.veil')) donate(title); }, wait); }
