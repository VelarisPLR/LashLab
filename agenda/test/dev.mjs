// Server locale di prova: node test/dev.mjs  →  http://localhost:8787
import http from 'node:http'; import { readFile } from 'node:fs/promises';
const api = { state: (await import('../api/state.js')).default, message: (await import('../api/message.js')).default, action: (await import('../api/action.js')).default, cal: (await import('../api/cal.js')).default };
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); const m = u.pathname.match(/^\/api\/(\w+)$/);
  if (m && api[m[1]]) return api[m[1]](req, res);
  try { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(await readFile(new URL('../public/index.html', import.meta.url))); } catch { res.statusCode = 404; res.end('no'); }
}).listen(8787);
