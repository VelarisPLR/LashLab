// Server locale di prova: node test/dev.mjs  →  http://localhost:8787
import http from 'node:http'; import { readFile } from 'node:fs/promises';
const api = { state: (await import('../api/state.js')).default, message: (await import('../api/message.js')).default, action: (await import('../api/action.js')).default, cal: (await import('../api/cal.js')).default, export: (await import('../api/export.js')).default };
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); const m = u.pathname.match(/^\/api\/(\w+)$/);
  if (m && api[m[1]]) return api[m[1]](req, res);
  const st = { '/sw.js': 'text/javascript', '/manifest.webmanifest': 'application/manifest+json', '/icon-192.png': 'image/png', '/icon-512.png': 'image/png', '/icon-180.png': 'image/png', '/icon-maskable.png': 'image/png' }[u.pathname];
  if (st) { res.setHeader('Content-Type', st); return res.end(await readFile(new URL('../public' + u.pathname, import.meta.url))); }
  try { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(await readFile(new URL('../public/index.html', import.meta.url))); } catch { res.statusCode = 404; res.end('no'); }
}).listen(8787);
