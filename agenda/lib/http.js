// Parti comuni alle funzioni: lettura del corpo, stato, token per il servizio AI.
import { load, save, storage } from './store.js';
import { now, fmtDate, fmtTime } from './core.js';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// Codice di accesso: lo sceglie chi apre il sistema per primo; qui si conserva solo la sua impronta.
const digest = (salt, code) => createHash('sha256').update(salt + ':' + code).digest();
export function setCode(state, code) { const salt = randomBytes(12).toString('hex'); state.auth = { salt, hash: digest(salt, String(code)).toString('hex') }; }
export function setOpCode(state, opId, code) { const salt = randomBytes(12).toString('hex'); (state.opAuth = state.opAuth || {})[opId] = { salt, hash: digest(salt, String(code)).toString('hex') }; }
const match = (rec, code) => { const a = digest(rec.salt, code), b = Buffer.from(rec.hash, 'hex'); return a.length === b.length && timingSafeEqual(a, b); };
// Chi sta chiamando: 'admin' (vede tutto e usa il simulatore), l'id di un'operatrice (vede solo la sua parte) oppure null.
export function role(state, req) {
  if (!state.auth) return 'admin';
  let code = req.headers['x-access']; if (!code || typeof code !== 'string') return null;
  try { code = decodeURIComponent(code); } catch { return null; }
  if (match(state.auth, code)) return 'admin';
  for (const [id, rec] of Object.entries(state.opAuth || {})) if (match(rec, code)) return id;
  return null;
}
export const deny = res => send(res, 401, { needCode: true, error: 'Serve il codice di accesso' });
export const aiAuth = req => process.env.AI_GATEWAY_API_KEY || req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN || null;
export async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  let raw = ''; for await (const ch of req) raw += ch; return raw ? JSON.parse(raw) : {};
}
export function view(state, req, who = 'admin') {
  const n = now(state);
  if (who !== 'admin') {   // un'operatrice riceve solo la propria agenda, le proprie clienti e i propri avvisi
    const clients = Object.fromEntries(Object.entries(state.clients).filter(([, c]) => c.op === who));
    state = { ...state, clients, appts: state.appts.filter(a => a.op === who), blocks: state.blocks.filter(b => b.op === who), notices: state.notices.filter(x => x.op === who),
      avail: { [who]: state.avail[who] || {} }, chats: {}, muted: undefined, push: undefined, cal: { [who]: (state.cal || {})[who] }, requests: state.requests.filter(r => r.status === 'open' || r.op === who) };
  }
  return { ...state, convo: undefined, auth: undefined, opAuth: undefined, aiStatus: undefined, vapid: undefined, pushKey: state.vapid ? state.vapid.pub : null, push: undefined, pushCount: Object.fromEntries(Object.entries(state.push || {}).filter(([k]) => who === 'admin' || k === who).map(([k, v]) => [k, v.length])), locked: !!state.auth, role: who, opCodes: who === 'admin' ? Object.fromEntries(state.ops.map(o => [o.id, !!(state.opAuth || {})[o.id]])) : undefined, now: { ...n, label: `${fmtDate(n.date)}, ${fmtTime(n.min)}`, simulated: !!state.clock }, storage: storage(), ai: !aiAuth(req) ? 'off' : (state.aiStatus ? state.aiStatus.s : 'ready') };
}
export function send(res, code, obj) { res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); }
export { load, save };
