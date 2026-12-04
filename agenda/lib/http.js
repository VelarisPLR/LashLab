// Parti comuni alle funzioni: lettura del corpo, stato, token per il servizio AI.
import { load, save, storage } from './store.js';
import { now, fmtDate, fmtTime } from './core.js';
export const aiAuth = req => process.env.AI_GATEWAY_API_KEY || req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN || null;
export async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  let raw = ''; for await (const ch of req) raw += ch; return raw ? JSON.parse(raw) : {};
}
export function view(state, req) {
  const n = now(state);
  return { ...state, convo: undefined, now: { ...n, label: `${fmtDate(n.date)}, ${fmtTime(n.min)}`, simulated: !!state.clock }, storage: storage(), ai: !aiAuth(req) ? 'off' : (state.aiStatus ? state.aiStatus.s : 'ready') };
}
export function send(res, code, obj) { res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); }
export { load, save };
