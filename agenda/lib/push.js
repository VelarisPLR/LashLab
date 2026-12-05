// Notifiche sul telefono dell'operatrice (Web Push). Il messaggio parte senza contenuto: sul telefono
// compare un avviso generico e i dettagli si leggono nel pannello, dopo l'accesso.
import { generateKeyPairSync, createPrivateKey, sign } from 'node:crypto';
const b64 = b => Buffer.from(b).toString('base64url');
const HOSTS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.notify\.windows\.com$/, /^updates\.push\.services\.mozilla\.com$/];
export function validEndpoint(u) { try { const x = new URL(u); return x.protocol === 'https:' && HOSTS.some(r => r.test(x.hostname)); } catch { return false; } }
export function keys(state) {
  if (!state.vapid) { const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }), j = privateKey.export({ format: 'jwk' });
    state.vapid = { jwk: j, pub: b64(Buffer.concat([Buffer.from([4]), Buffer.from(j.x, 'base64url'), Buffer.from(j.y, 'base64url')])) }; }
  return state.vapid;
}
export function auth(state, endpoint, site) {
  const v = keys(state), head = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' })), body = b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: site }));
  const sig = sign('sha256', Buffer.from(head + '.' + body), { key: createPrivateKey({ key: v.jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64(sig)}, k=${v.pub}`;
}
export function subscribe(state, opId, sub) {
  if (!sub || !validEndpoint(sub.endpoint)) return false;
  const list = ((state.push = state.push || {})[opId] = (state.push[opId] || []).filter(s => s.endpoint !== sub.endpoint));
  list.push({ endpoint: String(sub.endpoint).slice(0, 600), at: Date.now() }); state.push[opId] = list.slice(-6); return true;
}
export function unsubscribe(state, endpoint) { for (const k of Object.keys(state.push || {})) state.push[k] = state.push[k].filter(s => s.endpoint !== endpoint); }
// Fotografia prima dell'azione, per capire dopo quali avvisi e quali richieste sono nuovi.
export const snapshot = state => ({ n: new Set(state.notices.map(x => x.id)), r: new Set(state.requests.map(x => x.id)) });
export async function flush(state, snap, site, skipOp) {
  const ops = new Set();
  for (const x of state.notices) if (!snap.n.has(x.id)) ops.add(x.op);
  if (state.requests.some(x => !snap.r.has(x.id) && x.status === 'open')) state.ops.forEach(o => ops.add(o.id));
  if (skipOp) ops.delete(skipOp);
  const jobs = [];
  for (const opId of ops) for (const s of (state.push || {})[opId] || []) jobs.push((async () => {
    try { const r = await fetch(s.endpoint, { method: 'POST', signal: AbortSignal.timeout(4000), headers: { TTL: '86400', Urgency: 'high', Authorization: auth(state, s.endpoint, site) } });
      if (r.status === 404 || r.status === 410) unsubscribe(state, s.endpoint); else if (!r.ok) console.warn('push', r.status, (await r.text()).slice(0, 160)); }
    catch (e) { console.warn('push error', String(e).slice(0, 120)); }
  })());
  await Promise.allSettled(jobs); return jobs.length;
}
// Notifica di prova verso i telefoni di un'operatrice: restituisce l'esito di ogni invio.
export async function test(state, opId, site) {
  const out = [];
  for (const s of [...((state.push || {})[opId] || [])]) {
    try { const r = await fetch(s.endpoint, { method: 'POST', signal: AbortSignal.timeout(6000), headers: { TTL: '600', Urgency: 'high', Authorization: auth(state, s.endpoint, site) } });
      const t = r.ok ? '' : (await r.text()).slice(0, 140); if (r.status === 404 || r.status === 410) unsubscribe(state, s.endpoint);
      if (!r.ok) console.warn('push test', r.status, t); out.push({ host: new URL(s.endpoint).hostname, status: r.status, detail: t }); }
    catch (e) { out.push({ host: new URL(s.endpoint).hostname, status: 0, detail: String(e).slice(0, 140) }); }
  }
  return out;
}
export const siteOf = req => 'https://' + (process.env.VERCEL_PROJECT_PRODUCTION_URL || req.headers.host || 'lashlab-agenda-velaris11.vercel.app');
