// The Windows and Linux app: a window around the same web app, with access to USB machines.
const { app, BrowserWindow, Menu, dialog, protocol, session, shell } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path');

const WEB = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..', 'web'), HOME = 'app://millfly/index.html', smoke = process.env.MILLFLY_SMOKE;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png' };
let win = null, asked = 0;

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.commandLine.appendSwitch('enable-unsafe-swiftshader'); // 3D without a graphics card; only our own pages run here
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());

async function serve(req) {
  const u = new URL(req.url), file = path.normalize(path.join(WEB, decodeURIComponent(u.pathname)));
  if (u.host !== 'millfly' || !file.startsWith(WEB + path.sep)) return new Response('', { status: 403 });
  try { return new Response(await fs.readFile(file), { headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' } }); } catch (e) { return new Response('', { status: 404 }); }
}

/** Which port is the machine: the only USB one, or the one the person picks. */
async function choosePort(list) {
  asked++; if (smoke) return '';
  const usb = list.filter((p) => p.vendorId), l = usb.length || process.platform === 'linux' ? usb : list;
  if (!l.length) { await dialog.showMessageBox(win, { type: 'info', message: 'No USB machine found', detail: 'Check the cable and that the machine is switched on. On Windows, some machines also need the CH340 driver.', buttons: ['OK'] }); return ''; }
  if (l.length === 1 && usb.length) return l[0].portId;
  const names = l.slice(0, 8).map((p) => (p.displayName && p.displayName !== p.portName ? `${p.displayName} (${p.portName})` : p.portName));
  const { response } = await dialog.showMessageBox(win, { type: 'question', message: 'Which one is your machine?', buttons: [...names, 'Cancel'], cancelId: names.length, defaultId: 0, noLink: false });
  return response < names.length ? l[response].portId : '';
}

app.whenReady().then(async () => {
  const s = session.defaultSession, ours = (url) => String(url || '').startsWith('app://millfly'), allowed = ['serial', 'notifications', 'screen-wake-lock', 'fullscreen', 'clipboard-sanitized-write'];
  s.protocol.handle('app', serve);
  s.setPermissionCheckHandler((w, p, origin) => ours(origin) && allowed.includes(p));
  s.setPermissionRequestHandler((w, p, done) => done(ours(w.getURL()) && allowed.includes(p)));
  s.on('select-serial-port', (e, list, w, done) => { e.preventDefault(); choosePort(list).then(done, () => done('')); });
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({ width: 1360, height: 880, minWidth: 760, minHeight: 560, show: false, backgroundColor: '#fbfbfa', title: 'Millfly', icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } }); // a job keeps its pace when the window is hidden
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });
  const out = (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); };
  win.webContents.setWindowOpenHandler(({ url }) => { out(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!ours(url)) { e.preventDefault(); out(url); } });
  win.webContents.on('will-prevent-unload', (e) => { // only while a job is running
    const r = dialog.showMessageBoxSync(win, { type: 'warning', message: 'A job is running', detail: 'If you close Millfly, the machine finishes the few moves it already has and then waits with the spindle on.', buttons: ['Keep cutting', 'Close anyway'], defaultId: 0, cancelId: 0 });
    if (r === 1) e.preventDefault();
  });
  await win.loadURL(HOME);
  if (smoke) await check();
}).catch((e) => { console.error(e); app.exit(1); });

/** Used by the build: does the packaged app really work? Writes a report and a picture. */
async function check() {
  const run = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true); let r;
  try {
    r = await Promise.race([run(`
      const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); await wait(1500); document.querySelectorAll('.veil').forEach((e) => e.remove());
      const G = await import('/js/core/gallery.js'), Z = await import('/js/state.js'); await Z.latest();
      const r = { designs: G.TEMPLATES.length, programs: Z.S.result.programs.length, serial: 'serial' in navigator, webgl: !millfly.view.failed, secure: isSecureContext };
      document.getElementById('conn').click(); await wait(200); r.popup = !!document.querySelector('.choice.main'); document.querySelector('.choice.main').click(); await wait(1500);
      await millfly.openPractice(); r.state = millfly.grbl.state; document.querySelectorAll('.veil').forEach((e) => e.remove()); millfly.tab('machine'); await wait(1500); return r;`),
    new Promise((ok, no) => setTimeout(() => no(new Error('It took too long')), 60000))]);
    r.asked = asked; r.ok = r.designs > 1000 && r.programs > 0 && r.serial && r.webgl && r.popup && r.asked > 0 && r.state === 'Idle';
    await fs.writeFile(smoke + '.png', (await win.webContents.capturePage()).toPNG());
  } catch (e) { r = { ok: false, error: String(e && e.stack) }; }
  await fs.writeFile(smoke, JSON.stringify(r)); app.exit(r.ok ? 0 : 1);
}
