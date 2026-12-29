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
