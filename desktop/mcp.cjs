// Started by an AI app: speaks MCP on stdin and stdout, and passes each tool call to the open Millfly.
const fs = require('node:fs'), net = require('node:net'), path = require('node:path');
const { millflyServer } = require('./server.cjs');
const here = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8'));

let open = 0, ended = false; const leave = () => { if (ended && !open) process.exit(0); };
function ask(name, args, done) {
  let link, s = '', over = false; const end = (r) => { if (over) return; over = true; done(r); open--; leave(); }; open++;
  try { link = here('link.json'); } catch (e) { end(null); return; } // read each time: it changes when Millfly starts
  const c = net.connect(link.at, () => c.write(JSON.stringify({ token: link.token, name, args }) + '\n')); c.setEncoding('utf8');
  c.on('data', (d) => { s += d; }); c.on('error', () => end(null)); c.on('close', () => { try { end(JSON.parse(s)); } catch (e) { end(null); } });
}
let version = ''; try { version = here('link.json').version; } catch (e) { /* Millfly is closed */ }
const take = millflyServer(here('tools.json'), version || '0', ask, (t) => process.stdout.write(t + '\n'));
process.stdout.on('error', () => process.exit(0));
let rest = ''; process.stdin.setEncoding('utf8'); // split by hand: readline also breaks lines at characters that JSON may contain
process.stdin.on('data', (d) => { const l = (rest + d).split('\n'); rest = l.pop(); l.forEach(take); }).on('end', () => { ended = true; leave(); });
