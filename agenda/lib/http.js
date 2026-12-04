// Parti comuni alle funzioni: lettura del corpo, stato, token per il servizio AI.
import { load, save, storage } from './store.js';
import { now, fmtDate, fmtTime } from './core.js';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// Codice di accesso: lo sceglie chi apre il sistema per primo; qui si conserva solo la sua impronta.
const digest = (salt, code) => createHash('sha256').update(salt + ':' + code).digest();
export function setCode(state, code) { const salt = randomBytes(12).toString('hex'); state.auth = { salt, hash: digest(salt, String(code)).toString('hex') }; }
export function allowed(state, req) {
  if (!state.auth) return true;
  const code = req.headers['x-access']; if (!code || typeof code !== 'string') return false;
  const a = digest(state.auth.salt, decodeURIComponent(code)), b = Buffer.from(state.auth.hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
export const deny = res => send(res, 401, { needCode: true, error: 'Serve il codice di accesso' });
export const aiAuth = req => process.env.AI_GATEWAY_API_KEY || req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN || null;
export async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  let raw = ''; for await (const ch of req) raw += ch; return raw ? JSON.parse(raw) : {};
}
export function view(state, req) {
  const n = now(state);
  return { ...state, convo: undefined, auth: undefined, aiStatus: undefined, locked: !!state.auth, now: { ...n, label: `${fmtDate(n.date)}, ${fmtTime(n.min)}`, simulated: !!state.clock }, storage: storage(), ai: !aiAuth(req) ? 'off' : (state.aiStatus ? state.aiStatus.s : 'ready') };
}
export function send(res, code, obj) { res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); }
export { load, save };
