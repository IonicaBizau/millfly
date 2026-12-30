// The installed app used to start at this address: send it on to where the app is now.
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) location.replace('app/');

// The board at the top is one real job, cut by the app's own simulator and drawn in 3D (hero3d.js). You can turn it.
// Until that has loaded, and where there is no WebGL, a picture of the finished piece stands in.
const $ = (id) => document.getElementById(id), scrub = $('scrub'), play = $('play'), last = $('board'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let hero = null, raf = 0, touched = false;

function show(p, moving) {
  if (!hero) return;
  hero.seek(p, moving);
  const s = p * hero.total, step = p >= 1 ? 'Finished' : hero.steps.filter((q) => q.at <= s).pop().name, min = (v) => Math.round(v / 60);
  $('step').textContent = step; $('time').textContent = `${min(s)} min / ${min(hero.total)} min`;
  scrub.style.setProperty('--p', p * 100 + '%'); scrub.setAttribute('aria-valuetext', `${min(s)} minutes, ${step}`);
}
function stop() { cancelAnimationFrame(raf); raf = 0; play.classList.remove('on'); play.setAttribute('aria-label', 'Play'); }
function start() {
  let p = +scrub.value >= 1 ? 0 : +scrub.value, t = 0; play.classList.add('on'); play.setAttribute('aria-label', 'Pause');
  const go = (now) => { p = Math.min(1, p + (t ? Math.min(100, now - t) / 9000 : 0)); t = now; scrub.value = p; show(p, true); if (p < 1) raf = requestAnimationFrame(go); else stop(); };
  raf = requestAnimationFrame(go);
}
play.addEventListener('click', () => { touched = true; if (raf) stop(); else start(); });
scrub.addEventListener('input', () => { touched = true; stop(); show(+scrub.value); });
async function live() {
  const cv = document.createElement('canvas'), hint = $('hint'), small = Math.min(screen.width, screen.height) < 700 || (navigator.deviceMemory || 8) < 4;
  cv.width = 2; cv.height = 2; cv.tabIndex = 0; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', last.alt + '. Drag it, or use the arrow keys, to turn it.');
  cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;opacity:0'; last.parentNode.append(cv); // sized like the picture, and unseen until it shows the same thing
  try {
    const { hero3d } = await import('./hero3d.js');
    hero = await hero3d(cv, 'carve/job.json', { cells: small ? 380000 : 900000, calm, onturn: () => hint.classList.add('gone') });
  } catch (e) { cv.remove(); document.querySelector('.bar').hidden = true; return; } // the picture stays
  cv.style.cssText = ''; last.replaceWith(cv); hint.hidden = false;
  document.querySelector('.segs').replaceChildren(...hero.steps.map((q, i, l) => { const b = document.createElement('i'); b.style.cssText = `flex:${Math.round(((l[i + 1] || { at: hero.total }).at - q.at))};background:${['#7a5be0', '#2b8a3e', '#e8590c'][i % 3]}`; return b; }));
  play.disabled = scrub.disabled = false; show(1);
  if (!calm && !touched && scrollY < innerHeight / 2) start();
}
if (document.readyState === 'complete') live(); else addEventListener('load', live);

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
