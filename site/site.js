// The installed app used to start at this address: send it on to where the app is now.
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) location.replace('app/');

// The board at the top: pictures of one real simulated job, moved through with the same bar as in the app.
const N = 28, TOTAL = 2329, STEPS = [[0, '3D roughing, 6 mm end mill'], [463, '3D finishing, 3.175 mm ball nose'], [2249, 'Cut out, 6 mm end mill']];
const $ = (id) => document.getElementById(id), scrub = $('scrub'), play = $('play'), last = $('board'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const cv = document.createElement('canvas'), g = cv.getContext('2d'), pics = []; let raf = 0, drawn = -1, touched = false;
cv.width = +last.getAttribute('width'); cv.height = +last.getAttribute('height'); // full size, not the size on screen
 cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', last.alt);

function show(p) {
  let i = Math.round(p * N); while (i < N && !pics[i]) i++; // a picture that is still loading
  if (pics[i] && i !== drawn) { drawn = i; g.clearRect(0, 0, cv.width, cv.height); g.drawImage(pics[i], 0, 0, cv.width, cv.height); if (last.isConnected) last.replaceWith(cv); }
  const s = p * TOTAL, step = p >= 1 ? 'Finished' : STEPS.filter((q) => q[0] <= s).pop()[1];
  $('step').textContent = step; $('time').textContent = `${Math.round(s / 60)} min / ${Math.round(TOTAL / 60)} min`;
  scrub.style.setProperty('--p', p * 100 + '%'); scrub.setAttribute('aria-valuetext', `${Math.round(s / 60)} minutes, ${step}`);
}
function stop() { cancelAnimationFrame(raf); raf = 0; play.classList.remove('on'); play.setAttribute('aria-label', 'Play'); }
function start() {
  let p = +scrub.value >= 1 ? 0 : +scrub.value, t = 0; play.classList.add('on'); play.setAttribute('aria-label', 'Pause');
  const go = (now) => { p = Math.min(1, p + (t ? Math.min(100, now - t) / 7000 : 0)); t = now; scrub.value = p; show(p); if (p < 1) raf = requestAnimationFrame(go); else stop(); };
  raf = requestAnimationFrame(go);
}
play.addEventListener('click', () => { touched = true; if (raf) stop(); else start(); });
scrub.addEventListener('input', () => { touched = true; stop(); show(+scrub.value); });
const load = (i) => new Promise((ok) => { const m = new Image(); m.onload = () => { pics[i] = m; ok(); }; m.onerror = ok; m.src = `img/carve/${String(i).padStart(2, '0')}.webp`; });
const all = () => Promise.all(Array.from({ length: N + 1 }, (_, i) => load(i))).then(() => { if (!calm && !touched && scrollY < innerHeight / 2) start(); });
if (document.readyState === 'complete') all(); else addEventListener('load', all);

// The first download button is for the computer this page is open on.
const os = /Windows/.test(navigator.userAgent) ? 'Windows' : /Android|iPhone|iPad|CrOS/.test(navigator.userAgent) || navigator.maxTouchPoints > 1 ? '' : /Mac OS/.test(navigator.userAgent) ? 'Mac' : /Linux/.test(navigator.userAgent) ? 'Linux' : '';
const mine = os && document.querySelector(`[data-os="${os}"]`); if (mine) { $('down').href = mine.href; $('down').textContent = 'Download for ' + os; $('down').dataset.tip = mine.dataset.tip; }

// Ask for a donation once the download is on its way.
const thanks = $('thanks');
for (const a of document.querySelectorAll('a[href*="/releases/latest/download/"]')) a.addEventListener('click', () => { $('tip').textContent = a.dataset.tip; setTimeout(() => { if (!thanks.open) thanks.showModal(); }, 700); });
thanks.addEventListener('click', (e) => { if (e.target === thanks) thanks.close(); });

// Glass panes catch the light where the pointer is.
addEventListener('pointermove', (e) => { const g = e.target.closest && e.target.closest('.glass'); if (!g) return; const r = g.getBoundingClientRect(); g.style.setProperty('--mx', e.clientX - r.left + 'px'); g.style.setProperty('--my', e.clientY - r.top + 'px'); }, { passive: true });

// Sections come up as they are scrolled to.
if (!calm && 'IntersectionObserver' in window) {
  const seen = new IntersectionObserver((l) => { for (const e of l) if (e.isIntersecting) { e.target.classList.add('seen'); seen.unobserve(e.target); } }, { rootMargin: '0px 0px -8% 0px' });
  document.documentElement.classList.add('anim'); for (const e of document.querySelectorAll('.rise')) seen.observe(e);
}

// The screenshots open in a viewer. Each picture grows out of its place in the gallery and goes back there.
const lb = $('lb'), big = $('lb-img'), shots = [...document.querySelectorAll('.shot')], EASE = 'cubic-bezier(.2,.8,.2,1)';
let cur = 0, busy = false;
const thumb = (i) => shots[i].querySelector('img');
/** Where the small picture is on screen, or null when it is scrolled out of sight. */
const place = (i) => { const r = thumb(i).getBoundingClientRect(); return r.bottom < 0 || r.top > innerHeight ? null : r; };
function put(i) {
  for (const s of shots) s.querySelector('img').style.opacity = '';
  cur = (i + shots.length) % shots.length; const a = shots[cur], t = thumb(cur);
  big.src = t.currentSrc || t.src; big.alt = t.alt; // the small one is there at once; the sharp one replaces it when it has arrived
  const full = new Image(); full.onload = () => { if (shots[cur] === a && lb.open) big.src = full.src; }; full.src = a.href;
  for (const d of [1, -1]) new Image().src = shots[(cur + d + shots.length) % shots.length].href;
  $('lb-t').textContent = a.querySelector('span').textContent; $('lb-d').textContent = t.alt; $('lb-n').textContent = `${cur + 1} / ${shots.length}`;
  t.style.opacity = 0;
}
/** The move between the small picture's place and the large one, as a transform of the large one. */
const from = (r) => { const b = big.getBoundingClientRect(); return `translate(${r.left - b.left}px,${r.top - b.top}px) scale(${r.width / b.width},${r.height / b.height})`; };
function open(i) {
  document.documentElement.classList.add('lock'); put(i); lb.showModal();
  const r = !calm && place(cur);
  if (r) big.animate([{ transform: from(r), borderRadius: '12px' }, { transform: 'none' }], { duration: 420, easing: EASE });
  requestAnimationFrame(() => lb.classList.add('on'));
}
function shut() {
  if (!lb.open || busy) return; busy = true;
  const r = !calm && place(cur), end = () => { lb.close(); thumb(cur).style.opacity = ''; document.documentElement.classList.remove('lock'); busy = false; };
  lb.classList.remove('on');
  if (calm) end(); else if (r) big.animate([{ transform: 'none' }, { transform: from(r), borderRadius: '12px' }], { duration: 320, easing: EASE }).finished.then(end, end); else setTimeout(end, 300);
}
function turn(d) {
  if (busy || shots.length < 2) return;
  if (calm) { put(cur + d); return; }
  busy = true;
  big.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-d * 48}px)` }], { duration: 150, easing: 'ease-in', fill: 'forwards' }).finished.then((a) => {
    put(cur + d); a.cancel(); busy = false;
    big.animate([{ opacity: 0, transform: `translateX(${d * 48}px)` }, { opacity: 1, transform: 'none' }], { duration: 300, easing: EASE });
  });
}
shots.forEach((a, i) => a.addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || !lb.showModal) return; e.preventDefault(); open(i); }));
$('lb-prev').addEventListener('click', () => turn(-1)); $('lb-next').addEventListener('click', () => turn(1)); $('lb-x').addEventListener('click', shut);
lb.addEventListener('cancel', (e) => { e.preventDefault(); shut(); }); // Esc
lb.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') turn(1); else if (e.key === 'ArrowLeft') turn(-1); });
lb.addEventListener('click', (e) => { if (e.target === lb || e.target === big || e.target.tagName === 'FIGURE') shut(); });
let downX = null; // a swipe turns the page
big.addEventListener('pointerdown', (e) => { downX = e.clientX; }); lb.addEventListener('pointerup', (e) => { if (downX !== null && Math.abs(e.clientX - downX) > 50) { e.stopPropagation(); turn(e.clientX < downX ? 1 : -1); lb.addEventListener('click', (q) => q.stopPropagation(), { capture: true, once: true }); } downX = null; });
