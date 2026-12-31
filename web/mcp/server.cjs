// The MCP server an AI app starts to work with Millfly. It only speaks the protocol: every tool call goes to the open Millfly window.
// A classic script without any imports, because the Mac app runs it in JavaScriptCore and the Windows and Linux app in Node.
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'], CURRENT = '2026-07-28', META = 'io.modelcontextprotocol/';

/**
 * info: tools.json. ask(name, args, done): passes a call to Millfly; done({ text, error, image }), or done(null) when Millfly does not answer.
 * send(text): one line of output. Returns the function that takes one line of input.
 */
function millflyServer(info, version, ask, send) {
  const server = { name: 'millfly', title: 'Millfly', version }, out = (m) => send(JSON.stringify({ jsonrpc: '2.0', ...m }));
  const list = { ttlMs: 3600000, cacheScope: 'public' };
  return (line) => {
    if (!line.trim()) return;
    let m; try { m = JSON.parse(line); } catch (e) { out({ id: null, error: { code: -32700, message: 'Parse error' } }); return; }
    if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.method !== 'string') { if (m && m.id !== undefined && ('result' in m || 'error' in m)) return; out({ id: null, error: { code: -32600, message: 'Invalid request' } }); return; }
    const { id, method } = m, p = m.params || {}; if (id === undefined || id === null) return; // notifications need no answer
    const ok = (result) => out({ id, result }), fail = (code, message, data) => out({ id, error: { code, message, ...(data && { data }) } });
    const asked = (p._meta || {})[META + 'protocolVersion'], modern = asked !== undefined; // newer apps name the version in every request, older ones only in initialize
    if (modern && asked !== CURRENT) { fail(-32022, 'Unsupported protocol version', { supported: [CURRENT, ...LEGACY], requested: asked }); return; }
    const done = modern ? (r) => ok({ resultType: 'complete', ...r }) : ok;
    if (method === 'initialize') ok({ protocolVersion: LEGACY.includes(p.protocolVersion) ? p.protocolVersion : LEGACY[0], capabilities: { tools: {} }, serverInfo: server, instructions: info.instructions });
    else if (method === 'server/discover') ok({ resultType: 'complete', supportedVersions: [CURRENT, ...LEGACY], capabilities: { tools: {} }, _meta: { [META + 'serverInfo']: server }, instructions: info.instructions, ...list });
    else if (method === 'ping') done({});
    else if (method === 'tools/list') done({ tools: info.tools, ...(modern && list) });
    else if (method === 'tools/call') {
      if (!info.tools.some((t) => t.name === p.name)) { fail(-32602, `Unknown tool: ${p.name}`); return; }
      ask(p.name, p.arguments || {}, (r) => {
        const a = r || { error: true, text: 'Millfly did not answer. Ask the person to open Millfly on this computer and to turn on "Let AI apps work in Millfly" in its menu, under AI apps. Then try again.' };
        done({ content: [{ type: 'text', text: String(a.text) }, ...(a.image ? [{ type: 'image', data: a.image, mimeType: 'image/png' }] : [])], isError: !!a.error });
      });
    } else fail(-32601, 'Method not found');
  };
}
if (typeof module !== 'undefined') module.exports = { millflyServer };
