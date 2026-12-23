// "Test the machine": one step per function, with the result kept beside it.
import { settings, saveSettings } from '../state.js';
import { SelfTest, IDS, REACH } from '../grbl/selftest.js';
import { VirtualPort } from '../grbl/ports.js';
import { h, icon, btn, num, fmt, unit, dialog, toast } from './dom.js';

const AX = ['X', 'Y', 'Z'], note = (t, c = '') => h('p.note', { class: c }, t), len = (v) => `${fmt(v)} ${unit()}`, does = (...k) => h('div.gbtn', null, ...k);
export const NAMES = { link: 'Connection', settings: 'Settings', switches: 'End switches', probe: 'Touch plate', x: 'X motor', y: 'Y motor', z: 'Z motor', home: 'Homing', pause: 'Pause', fast: 'Fast moves', dist: 'Distances', spindle: 'Spindle', estop: 'Emergency stop' };
const MARK = { ok: 'Works', warn: 'Check', bad: 'Problem', skip: 'Skipped', stop: 'Stopped', part: 'Partly done' };
const WAY = [['right', 'left'], ['back', 'front'], ['up', 'down']];
let app, T, open = 'link', fix = null, got = 0, kind = '';
const isPractice = () => app.grbl.port instanceof VirtualPort;

export function initTest(a, redraw, lost) {
  app = a; T = app.test = new SelfTest(app.grbl);
  T.changed = () => {
    if (kind === 'real' && Object.keys(T.results).length) { settings.tested = { machine: settings.machine.id, at: Date.now(), results: T.results }; saveSettings(); }
    redraw();
  };
  T.moved = lost;
  app.grbl.listen('state', () => {
    if (app.grbl.state !== 'connecting') return;
    const k = isPractice() ? 'practice' : 'real';
    if (k !== kind) { kind = k; reset(); } // a real emergency stop drops the connection: keep its results
    T.ask = null; fix = null;
  });
}
const reset = () => { T.results = {}; T.dist = T.ask = T.review = null; fix = null; open = 'link'; };
/** Open the next step that has no result yet. */
function forward(id) { const i = IDS.indexOf(id); open = IDS.slice(i + 1).concat(IDS.slice(0, i)).find((k) => !T.results[k]) || null; T.changed(); }
async function run(id, arg) { fix = null; await T.run(id, arg); const r = T.results[id]; if (r && ['ok', 'skip'].includes(r.s) && open === id) forward(id); }
const answer = (id, s, t) => () => { T.set(id, s, t); if (s === 'ok' || s === 'skip') forward(id); };
const go = (label, f, o = {}) => btn(label, o.icon || 'play', f, { class: o.class === undefined ? 'primary' : o.class, disabled: T.busy || !app.grbl.connected || o.off });
const skip = (id, label = 'Skip') => btn(label, null, answer(id, 'skip', 'Skipped'), { class: 'quiet', disabled: T.busy });
const ask = (id, q, yes, ...others) => [h('strong.q', null, q), does(btn('Yes', 'check', answer(id, 'ok', yes), { class: 'go' }), ...others.map(([l, t, s = 'bad']) => btn(l, null, answer(id, s, t))))];
const asked = (id) => (T.ask && T.ask.id === id ? T.ask : null);
const practice = (label, pin) => (isPractice() ? btn(label, 'target', () => app.grbl.port.press(pin)) : null);
const lamps = (l) => h('div.lamps', null, l.map(([k, name]) => h('span', { 'data-pin': k }, h('i'), name)));

function motor(id, i, first) {
  const q = asked(id), w = T.room(i, REACH[id]), r = T.results[id], dir = WAY[i][(q ? q.dir : w || 1) > 0 ? 0 : 1];
  if (q) return [h('strong.q', null, `Did it move ${dir} first, then return?`), does(btn('Yes', 'check', answer(id, 'ok', 'Moves the right way'), { class: 'go' }), btn('Wrong way', null, () => { T.results[id] = { s: 'bad', t: 'It moved the wrong way', turned: true }; T.ask = null; T.changed(); }), btn('It did not move', null, answer(id, 'bad', 'The motor did not move')))];
  return [note(first),
    r && r.turned && h('div.find', null, note(`Millfly can turn ${AX[i]} around in the machine's settings ($3). Homing turns around with it, so test this again before homing.`, 'warn'), btn(`Turn ${AX[i]} around`, 'flipx', () => app.act(T.reverse(i).then(() => toast(`${AX[i]} is turned around. Test it again.`, 'good'))), { disabled: T.busy || app.grbl.state !== 'Idle' })),
    r && r.s === 'bad' && !r.turned && note('If it did not move at all, switch the power off and check the plug at the motor and at the board. If it hums or shakes, one wire has a bad contact.', 'warn'),
    !w && note('There is no room. Move it towards the middle first.', 'warn'),
    does(go(`Move ${len(REACH[id])} ${dir}`, () => run(id), { off: !w }), skip(id))];
}
function switches() {
  const p = T.pins;
  if (T.on !== 'switches' || !p) return [note('You press each switch by hand, and Millfly shows which one it sees. The spindle must be off.'), does(go('Start', () => run('switches')), skip('switches', 'It has none'))];
  if (p.locked) return [note('The switch works: the machine locked itself, as it should.'), does(btn('Unlock and go on', 'lock', () => T.free(), { class: 'primary' }))];
  const a = AX[p.ask]; if (!a) return null;
  return [h('strong.q', null, `Press the ${a} switch and hold it for a second`), lamps(AX.map((k) => [k, k])),
    p.stuck.length > 0 && note(`${p.stuck.join(', ')} already shows as pressed. Either the machine rests on it, or its setting is inverted ($5).`, 'warn'),
    p.wrong && note(`${p.wrong} answered instead of ${a}. If you did press ${a}, the wires are swapped.`, 'warn'),
    does(practice('Press it', a), p.wrong && btn('Wires are swapped', null, () => T.next('swap')), btn('No answer, or no switch', null, () => T.next('none'), { class: 'quiet' }))];
}
function probe() {
  if (T.on !== 'probe') return [note('Checks that the machine feels the plate. Nothing moves.'), does(go('Start', () => run('probe')), skip('probe', 'I have none'))];
  return [h('strong.q', null, T.touch ? 'Clip the wire to the bit and touch the plate to it' : 'It already shows as touching. Take the plate away.'), lamps([['P', 'Touch']]),
    !T.touch && note('If it stays on with nothing touching, its setting is inverted ($6) or the wires are shorted.', 'warn'),
    does(practice('Touch it', 'P'), btn('No answer', null, () => T.fail(new Error('The touch was not seen. Check the wire and the clip')), { class: 'quiet' }))];
}
function home() {
  if (app.grbl.connected && !app.grbl.settings[22]) return [note('Homing is not set up on this machine, so there is nothing to test.'), does(btn('Next', null, answer('home', 'skip', 'Homing is not set up on this machine'), { class: 'primary', disabled: T.busy }))];
  const wrong = ['x', 'y', 'z'].filter((k) => T.results[k] && T.results[k].s === 'bad'), sw = T.results.switches;
  return [note('Drives to the end switches. If it runs away from them, or does not stop at one, press Stop.'),
    wrong.length > 0 && note(`${wrong.join(', ').toUpperCase()} had a problem. Solve that first.`, 'warn'),
    !(sw && sw.s === 'ok') && note('The end switches have not all passed their test. If one does not work, the machine runs into its end.', 'warn'),
    does(go('Home the machine', () => run('home'), { icon: 'home', off: wrong.length > 0 }), skip('home'))];
}
function fast() {
  if (asked('fast')) return ask('fast', 'Did it run evenly and end exactly where it started?', 'Runs evenly at full speed', ['It buzzed or got stuck', 'It got stuck at full speed. Check that the axes slide freely, then try a lower top speed ($110, $111)'], ['It ended elsewhere', 'It lost steps on the way. Check the couplings and belts, then try a lower acceleration ($120, $121)']);
  return [note(`Runs a ${len(REACH.fast)} square and short hops at full speed, in the air. First mark the spot under the bit, for example with tape and a pencil.`), does(go('Run at full speed', () => run('fast')), skip('fast'))];
}
function dist() {
  const q = asked('dist'), D = T.dist || {};
  if (q) {
    if (!got) got = q.want;
    const done = async () => {
      if (document.activeElement) document.activeElement.blur(); // take the number being typed
      const mm = got; got = 0; const r = await T.measured(mm);
      fix = r && Math.abs(r.off) > 0.5 && r.next ? r : null;
      if (r && T.results.dist.s === 'ok') forward('dist'); else T.changed();
    };
    return [h('strong.q', null, `${AX[q.axis]} moved ${len(q.want)}. What do you measure?`), num('Measured', 'len', () => got, (v) => { got = v; }, { min: 0.1, max: 1000 }), does(btn('Done, move back', 'check', done, { class: 'go', disabled: T.busy }))];
  }
  const correct = (f) => dialog(`Correct ${AX[f.axis]}?`, [note(`This writes a new value into the machine: steps per mm ($${100 + f.axis}) from ${f.now} to ${f.next}. Note the old one in case you want it back.`), note('Set your zero point again afterwards.')], [['Cancel', null], ['Write it', async () => { await T.setSteps(f.axis, f.next); fix = null; T.changed(); toast('Saved in the machine. Measure again to be sure.', 'good'); }, 'primary']]);
  return [note(`Moves ${len(REACH.distX)} (Z: ${len(REACH.distZ)}) and waits while you measure. Lay a ruler along the axis and note where the bit starts.`),
    fix && h('div.find', null, note(`${AX[fix.axis]} is off by ${Math.abs(fix.off).toFixed(1)}%. ${Math.abs(fix.off) > 20 ? 'That is a lot: measure once more before changing anything.' : 'If you measured twice, Millfly can correct it.'}`, 'warn'), btn(`Correct ${AX[fix.axis]}`, 'check', () => correct(fix), { disabled: T.busy })),
    does(AX.map((a, i) => go(D[a] === undefined ? a : `${a} again`, () => { got = 0; run('dist', i); }, { class: D[a] === undefined ? 'primary' : '', off: !T.room(i, REACH['dist' + a]) })), skip('dist'))];
}
function spindle() {
  const m = settings.machine;
  if (asked('spindle')) return ask('spindle', 'Did it start, get faster, then stop?', 'Starts, changes speed and stops', ['Always the same speed', 'Starts and stops, but the speed does not follow. That is normal for a spindle with its own dial: set the speed there', 'warn'], ['It did not start', 'Did not start. If it has its own switch, use that. Otherwise check its cable and power supply']);
  return [note('Take the bit out, or make sure it is tight. Wear eye protection and keep your hands away.', 'warn'), note(`Runs 4 seconds slowly and 4 seconds at ${m.rpmMax} rpm, then stops by itself.`), does(go('Start the spindle', () => run('spindle', { min: m.rpmMin, max: m.rpmMax }), { class: 'go' }), skip('spindle', 'I switch it by hand'))];
}
function estop() {
  if (T.on !== 'estop') return [note('The most important one. Nothing moves while you test it. The connection may drop, and that is right.'), does(go('Start', () => run('estop')), skip('estop', 'It has none'))];
  return [h('strong.q', null, 'Press the red button on the machine now'), note('Millfly watches for the machine to go silent, lock or restart. Release the button afterwards and connect again if needed.'),
    does(practice('Press it', 'E'), btn('Nothing happened', null, () => T.fail(new Error('Do not cut before this is solved: the button must stop the machine'))))];
}
const BODY = {
  link: () => [note('Sends 20 commands and times the answers. Nothing moves.'), does(go('Test the connection', () => run('link')))],
  settings: () => [note('Reads the machine\'s own settings and looks for ones that cause trouble. Nothing is changed.'),
    T.results.settings && (T.review || []).map((q) => h('div.find', null, note(q.text, 'warn'), q.fix && btn(`Change $${q.fix[0]} to ${q.fix[1]}`, null, () => app.act(app.grbl.send(`$${q.fix[0]}=${q.fix[1]}`).then(() => run('settings'))), { disabled: T.busy || app.grbl.state !== 'Idle' }))),
    does(go('Check the settings', () => run('settings')))],
  switches, probe,
  x: () => motor('x', 0, 'Stand in front of the machine. The bit must hang free, with space around it. If the bed moves instead of the bit, judge by where the bit is over the bed.'),
  y: () => motor('y', 1, 'Back means away from you. The bit must hang free, with space around it.'),
  z: () => motor('z', 2, 'Moves the bit a little and brings it back. There must be room for it.'),
  home,
  pause: () => [note(`Moves ${len(REACH.pause)} slowly along X, pauses on the way, and goes on. Millfly checks that it really stood still. The bit must hang free.`), does(go('Test pause', () => run('pause')), skip('pause'))],
  fast, dist, spindle, estop,
};

function step(id, i) {
  const r = T.results[id], now = open === id, running = T.on === id;
  return h('li', { class: (r ? r.s : '') + (now ? ' now' : ''), 'data-test': id },
    h('span.num1', { 'aria-hidden': 'true' }, r && r.s === 'ok' ? icon('check', 14) : r && (r.s === 'bad' || r.s === 'warn') ? icon('warn', 14) : String(i + 1)),
    h('div', null,
      h('button.trow', { type: 'button', 'aria-expanded': String(now), disabled: T.busy && !running, onclick: () => { if (running) return; open = now ? null : id; T.changed(); } }, h('strong', null, NAMES[id], h('small', null, running ? 'Testing…' : r ? MARK[r.s] : ''))),
      r ? h('p.res', null, r.t) : null,
      now ? [BODY[id]()].flat(3).filter(Boolean) : null));
}
/** The whole test as cards for the Machine panel. */
export function testCards() {
  const R = T.results, of = (...s) => IDS.filter((i) => R[i] && s.includes(R[i].s)).length, done = IDS.filter((i) => R[i]).length, bad = of('bad', 'stop'), look = of('warn', 'part'), last = settings.tested;
  const head = done < IDS.length ? (done ? `${done} of ${IDS.length} tested` : 'Test the machine') : bad ? `${bad} problem${bad > 1 ? 's' : ''} found` : look ? 'Works, with something to check' : of('ok') === done ? 'Everything works' : 'Everything tested works';
  const old = !done && last && last.machine === settings.machine.id && last.results && Object.keys(last.results).length ? Object.values(last.results).filter((r) => r.s === 'bad').length : -1;
  return [h('section.card.guide.tests', null, h('h3', null, head), h('div.meter', { 'aria-hidden': 'true' }, IDS.map((i) => h('i', { class: R[i] ? R[i].s : '' }))),
    old >= 0 ? note(`Last tested on ${new Date(last.at).toLocaleDateString()}, ${old ? `${old} problem${old > 1 ? 's' : ''}` : 'no problems'}.`) : null,
    h('ol', null, IDS.map(step)),
    done ? does(btn('Save report', 'download', () => app.saveReport(T.report(NAMES, settings.machine.name)), { disabled: T.busy }), btn('Start over', null, () => { reset(); T.changed(); }, { class: 'quiet', disabled: T.busy })) : null)];
}
/** Live lights, on every status report. */
export function testLive() { for (const el of document.querySelectorAll('[data-pin]')) el.classList.toggle('on', app.grbl.pins.includes(el.dataset.pin)); }
export const testName = () => (T && T.running ? NAMES[T.on] : '');
