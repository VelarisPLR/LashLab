// Notifiche sul telefono dell'operatrice (Web Push). Il messaggio parte senza contenuto: sul telefono
// compare un avviso generico e i dettagli si leggono nel pannello, dopo l'accesso.
import { generateKeyPairSync, createPrivateKey, sign, randomUUID } from 'node:crypto';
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
// Toglie un telefono solo dall'elenco dell'operatrice indicata: nessuna può disattivare le notifiche di un'altra.
export function unsubscribe(state, endpoint, opId) { const l = (state.push || {})[opId]; if (!l) return false; const n = l.length; state.push[opId] = l.filter(s => s.endpoint !== endpoint); return state.push[opId].length < n; }
// Fotografia prima dell'azione, per capire dopo quali avvisi e quali richieste sono nuovi.
export const snapshot = state => ({ n: new Set(state.notices.map(x => x.id)), r: new Set(state.requests.map(x => x.id)) });
// Outbox: le notifiche da inviare vengono registrate nello stato, nella stessa scrittura della modifica che le genera.
// L'invio avviene dopo il salvataggio; se fallisce, la voce resta in coda e viene ritentata alle richieste successive.
export function enqueue(state, snap, skipOp) {
  const ops = new Set();
  for (const x of state.notices) if (!snap.n.has(x.id)) ops.add(x.op);
  if (state.requests.some(x => !snap.r.has(x.id) && x.status === 'open')) state.ops.forEach(o => ops.add(o.id));
  if (skipOp) ops.delete(skipOp);
  const box = state.outbox = state.outbox || [];
  for (const opId of ops) if (!box.some(e => e.kind === 'push' && e.op === opId)) box.push({ id: randomUUID(), kind: 'push', op: opId, at: Date.now(), tries: 0 });
  return ops.size;
}
const MAX_TRIES = 5, MAX_AGE = 86400000;
export async function deliver(site, { load, transact }) {
  let state; try { state = await load(); } catch { return { sent: 0, pending: -1 }; }
  const pending = (state.outbox || []).filter(e => e.kind === 'push'); if (!pending.length) return { sent: 0, pending: 0 };
  const done = new Set(), failed = new Set(), dead = [];
  for (const e of pending) {
    const subs = (state.push || {})[e.op] || []; let okAll = true;
    for (const s of subs) {
      try { const r = await fetch(s.endpoint, { method: 'POST', signal: AbortSignal.timeout(4000), headers: { TTL: '86400', Urgency: 'high', Authorization: auth(state, s.endpoint, site) } });
        if (r.status === 404 || r.status === 410) dead.push([e.op, s.endpoint]); else if (!r.ok) { okAll = false; console.warn('push', r.status); } }
      catch (err) { okAll = false; console.warn('push error', String(err).slice(0, 120)); }
    }
    (okAll ? done : failed).add(e.id);
  }
  try {
    await transact(async st => {   // esito dell'invio registrato con la stessa regola di scrittura sicura
      const t = Date.now(); let lost = 0;
      st.outbox = (st.outbox || []).filter(e => { if (done.has(e.id)) return false; if (failed.has(e.id)) { e.tries = (e.tries || 0) + 1; e.lastTry = t; if (e.tries >= MAX_TRIES || t - e.at > MAX_AGE) { lost++; return false; } } return true; });
      if (lost) { st.meta = st.meta || {}; st.meta.pushLost = (st.meta.pushLost || 0) + lost; console.error('notifiche: ' + lost + ' non consegnate dopo i tentativi previsti'); }
      for (const [opId, ep] of dead) unsubscribe(st, ep, opId);
      return {};
    });
  } catch (e) { console.warn('outbox: esito non registrato', String(e).slice(0, 120)); }
  return { sent: done.size, failed: failed.size };
}
export const siteOf = req => 'https://' + (process.env.VERCEL_PROJECT_PRODUCTION_URL || req.headers.host || 'lashlab-agenda-velaris11.vercel.app');
