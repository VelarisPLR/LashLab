// Parti comuni alle funzioni: lettura del corpo, stato, token per il servizio AI.
import { load, save, transact, storage, StorageError } from './store.js';
import { now, fmtDate, fmtTime, isActive, apptVer, modeOf } from './core.js';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { kpi as kpiOf } from './bot.js';

// Codice di accesso: lo sceglie chi apre il sistema per primo; qui si conserva solo la sua impronta.
const digest = (salt, code) => createHash('sha256').update(salt + ':' + code).digest();
export function setCode(state, code) { const salt = randomBytes(12).toString('hex'); state.auth = { salt, hash: digest(salt, String(code)).toString('hex') }; }
export function setOpCode(state, opId, code) { const salt = randomBytes(12).toString('hex'); (state.opAuth = state.opAuth || {})[opId] = { salt, hash: digest(salt, String(code)).toString('hex') }; }
const match = (rec, code) => { const a = digest(rec.salt, code), b = Buffer.from(rec.hash, 'hex'); return a.length === b.length && timingSafeEqual(a, b); };
// Un codice non può valere per due accessi: altrimenti non si saprebbe chi entra.
export function codeInUse(state, code, exceptOp) { code = String(code); if (state.auth && exceptOp !== 'admin' && match(state.auth, code)) return true; return Object.entries(state.opAuth || {}).some(([id, rec]) => id !== exceptOp && match(rec, code)); }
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
  // un corpo che non è JSON valido non è un errore del server: chi chiama riceve 400
  try {
    if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
    let raw = ''; for await (const ch of req) { raw += ch; if (raw.length > 200000) return null; } return raw ? JSON.parse(raw) : {};
  } catch { return null; }
}
export function view(state, req, who = 'admin') {
  const n = now(state);
  if (who !== 'admin') {   // un'operatrice riceve solo la propria agenda, le proprie clienti e i propri avvisi
    const clients = Object.fromEntries(Object.entries(state.clients).filter(([, c]) => c.op === who));
    // cliente di un'altra operatrice con un appuntamento in questa agenda: solo il nome, non la scheda
    for (const a of state.appts) if (a.op === who && isActive(a) && state.clients[a.phone] && !clients[a.phone]) clients[a.phone] = { name: state.clients[a.phone].name, op: state.clients[a.phone].op, guest: true };
    state = { ...state, clients, appts: state.appts.filter(a => a.op === who), blocks: state.blocks.filter(b => b.op === who), notices: state.notices.filter(x => x.op === who),
      avail: { [who]: state.avail[who] || {} }, chats: {}, muted: undefined, push: undefined, takeover: Object.fromEntries(Object.entries(state.takeover || {}).filter(([ph]) => (state.clients[ph] || {}).op === who)), cal: { [who]: (state.cal || {})[who] }, requests: state.requests.filter(r => r.status === 'open' || r.op === who) };
  }
  state = { ...state, appts: state.appts.map(a => ({ ...a, ver: apptVer(a) })) };
  const sys = who === 'admin' ? { backupAt: (state.meta || {}).backupAt || null, backupError: (state.meta || {}).backupError || null, lastBackup: (state.meta || {}).lastBackup || null, outboxPending: (state.outbox || []).length, pushLost: (state.meta || {}).pushLost || 0 } : undefined;
  const modes = Object.fromEntries(state.ops.map(o => [o.id, modeOf(state, o.id)]));
  return { ...state, modes, studioPhone: '351 758 1911', idem: undefined, inbox: undefined, inboxLast: undefined, journeys: undefined, uiDone: undefined, lastIn: undefined, _turn: undefined, kpi: who === 'admin' ? kpiOf(state) : undefined, meta: undefined, outbox: undefined, sys, convo: undefined, auth: undefined, opAuth: undefined, aiStatus: undefined, vapid: undefined, pushKey: state.vapid ? state.vapid.pub : null, push: undefined, pushCount: Object.fromEntries(Object.entries(state.push || {}).filter(([k]) => who === 'admin' || k === who).map(([k, v]) => [k, v.length])), locked: !!state.auth, role: who, opCodes: who === 'admin' ? Object.fromEntries(state.ops.map(o => [o.id, !!(state.opAuth || {})[o.id]])) : undefined, now: { ...n, label: `${fmtDate(n.date)}, ${fmtTime(n.min)}`, simulated: !!state.clock }, storage: storage(), ai: !aiAuth(req) ? 'off' : (state.aiStatus ? state.aiStatus.s : 'ready') };
}
export function send(res, code, obj) { res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); }
// Errore dell'archivio: risposta 503 senza dati; ogni altro errore imprevisto: 500.
export function fail(res, e) { console.error(e); if (e instanceof StorageError) return send(res, 503, { error: e.message, storage: true }); send(res, 500, { error: 'Errore interno' }); }
export { load, save, transact };
