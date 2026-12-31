// The Windows and Linux app: a window around the same web app, with access to USB machines.
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), net = require('node:net'), crypto = require('node:crypto');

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

// ---------- AI apps ----------
// An AI app starts mcp.cjs with this program as plain Node. It passes each tool call to the open window through a local socket.
let door = null;
const DOOR = path.join(app.getPath('userData'), 'ai');
async function openDoor() {
  if (door) return;
  const token = crypto.randomBytes(24).toString('hex'), at = process.platform === 'win32' ? `\\\\.\\pipe\\millfly-${crypto.randomBytes(12).toString('hex')}` : path.join(DOOR, 'ai.sock');
  await fs.mkdir(DOOR, { recursive: true, mode: 0o700 });
  // copies, because the files of an AppImage have another path on every start
  for (const [from, to] of [[path.join(__dirname, 'mcp.cjs'), 'mcp.cjs'], [path.join(WEB, 'mcp', 'server.cjs'), 'server.cjs'], [path.join(WEB, 'mcp', 'tools.json'), 'tools.json']]) await fs.writeFile(path.join(DOOR, to), await fs.readFile(from));
  if (process.platform !== 'win32') await fs.rm(at, { force: true });
  const s = net.createServer({ allowHalfOpen: true }, (c) => serveCall(c, token));
  await new Promise((ok, no) => { s.once('error', no); s.listen(at, ok); });
  if (process.platform !== 'win32') await fs.chmod(at, 0o600);
  await fs.writeFile(path.join(DOOR, 'link.json'), JSON.stringify({ at, token, version: app.getVersion() }), { mode: 0o600 });
  door = s;
}
function closeDoor() { if (door) door.close(); door = null; return fs.rm(path.join(DOOR, 'link.json'), { force: true }); }
function serveCall(c, token) {
  let s = ''; c.setEncoding('utf8'); c.on('error', () => {}); c.setTimeout(10000, () => c.destroy());
  c.on('data', async (d) => {
    s += d; if (s.length > 8e6) { c.destroy(); return; } const end = s.indexOf('\n'); if (end < 0) return;
    c.pause(); c.setTimeout(0); let m, r;
    try { m = JSON.parse(s.slice(0, end)); } catch (e) { c.destroy(); return; }
    if (!m || m.token !== token || typeof m.name !== 'string' || !win) { c.destroy(); return; }
    try { r = await win.webContents.executeJavaScript(`window.millfly && millfly.assistant ? millfly.assistant(${JSON.stringify(m.name)}, ${JSON.stringify(m.args || {})}) : null`); } catch (e) { r = null; }
    c.end((typeof r === 'string' ? r : JSON.stringify({ error: true, text: 'Millfly could not do this. Try again in a moment.' })) + '\n');
  });
}
/** What an AI app has to start. */
const doorInfo = () => ({ command: process.env.APPIMAGE || process.execPath, args: [path.join(DOOR, 'mcp.cjs')], env: { ELECTRON_RUN_AS_NODE: '1' } });
ipcMain.handle('assistant', async (e, on) => {
  if (!e.senderFrame || !e.senderFrame.url.startsWith('app://millfly/')) throw new Error('Not allowed');
  if (on) await openDoor(); else await closeDoor();
  return doorInfo();
});
app.on('will-quit', () => { if (door) { try { require('node:fs').rmSync(path.join(DOOR, 'link.json'), { force: true }); } catch (e) { /* it is made again at the next start */ } } });

app.whenReady().then(async () => {
  const s = session.defaultSession, ours = (url) => String(url || '').startsWith('app://millfly'), allowed = ['serial', 'notifications', 'screen-wake-lock', 'fullscreen', 'clipboard-sanitized-write'];
  s.protocol.handle('app', serve);
  s.setPermissionCheckHandler((w, p, origin) => ours(origin) && allowed.includes(p));
  s.setPermissionRequestHandler((w, p, done) => done(ours(w.getURL()) && allowed.includes(p)));
  s.on('select-serial-port', (e, list, w, done) => { e.preventDefault(); choosePort(list).then(done, () => done('')); });
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({ width: 1360, height: 880, minWidth: 760, minHeight: 560, show: false, backgroundColor: '#fbfbfa', title: 'Millfly', icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } }); // a job keeps its pace when the window is hidden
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

/** Start the MCP server the way an AI app does, and make a job with it. */
function tryAssistant({ command, args, env }) {
  return new Promise((ok) => {
    const p = require('node:child_process').spawn(command, args, { env: { ...process.env, ...env, MILLFLY_SMOKE: '' } }), say = (id, method, params) => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); let s = '', err = '';
    const end = (t) => { clearTimeout(late); p.kill(); ok(t); }, late = setTimeout(() => end('no answer: ' + s.slice(0, 500) + err.slice(0, 1500)), 40000);
    p.on('error', (e) => end(String(e))); p.stderr.on('data', (d) => { err += d; });
    p.stdout.on('data', (d) => { s += d; const l = s.split('\n').filter(Boolean); if (!s.endsWith('\n') || l.length < 4) return; try { const m = l.map((q) => JSON.parse(q)), by = (id) => m.find((q) => q.id === id).result; end(by(1).serverInfo.name === 'millfly' && !by(2).isError && JSON.parse(by(3).content[0].text).ok && by(4).content[1].data.length > 1000 ? 'ok' : s.slice(0, 1500)); } catch (e) { end(e + s.slice(0, 1500)); } });
    say(1, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'check', version: '1' } });
    say(2, 'tools/call', { name: 'create_job', arguments: { job: 'pocket', width: 60, height: 40, depth: 4, sheet: { thickness: 12 } } }); say(3, 'tools/call', { name: 'check_project', arguments: {} }); say(4, 'tools/call', { name: 'preview_image', arguments: {} });
  });
}
/** Used by the build: does the packaged app really work? Writes a report and a picture. */
async function check() {
  const run = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true); let r;
  try {
    r = await Promise.race([run(`
      const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); await wait(1500); document.querySelectorAll('.veil').forEach((e) => e.remove());
      const G = await import('/js/core/gallery.js'), Z = await import('/js/state.js'); await Z.latest();
      const r = { designs: G.TEMPLATES.length, programs: Z.S.result.programs.length, serial: 'serial' in navigator, webgl: !millfly.view.failed, secure: isSecureContext };
      document.getElementById('conn').click(); await wait(200); r.popup = !!document.querySelector('.choice.main'); document.querySelector('.choice.main').click(); await wait(1500);
      await millfly.openPractice(); r.state = millfly.grbl.state; document.querySelectorAll('.veil').forEach((e) => e.remove()); millfly.tab('machine'); await wait(1500);
      millfly.disconnect(); await wait(300); millfly.tab('design'); (await import('/js/state.js')).settings.assistant = true; r.door = await millflyDesktop.assistant(true); return r;`),
    new Promise((ok, no) => setTimeout(() => no(new Error('It took too long')), 60000))]);
    r.ai = await tryAssistant(r.door);
    r.asked = asked; r.ok = r.ai === 'ok' && r.designs > 1000 && r.programs > 0 && r.serial && r.webgl && r.popup && r.asked > 0 && r.state === 'Idle';
    await fs.writeFile(smoke + '.png', (await win.webContents.capturePage()).toPNG());
  } catch (e) { r = { ok: false, error: String(e && e.stack) }; }
  await fs.writeFile(smoke, JSON.stringify(r)); app.exit(r.ok ? 0 : 1);
}
