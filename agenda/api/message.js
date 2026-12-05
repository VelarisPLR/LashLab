// Messaggio in arrivo da una cliente. Oggi lo chiama il simulatore; domani lo chiamerà WhatsApp.
// Due tempi: 1) il messaggio viene messo in coda nell'archivio; 2) dopo una breve attesa chi ha portato l'ultimo
// messaggio di quella cliente elabora tutta la sua coda in ordine. Nessuna risposta parte prima del salvataggio.
import { load, transact, view, send, body, aiAuth, role, fail } from '../lib/http.js';
import { normPhone } from '../lib/core.js';
import * as Q from '../lib/inbox.js';
import * as P from '../lib/push.js';
const sleep = ms => new Promise(r => setTimeout(r, ms));
export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Solo POST' });
    const { phone, text, sel, flow, mid, ts } = (await body(req)) || {};   // mid e ts: identificativo e ora d'invio forniti da WhatsApp
    // un messaggio è testo libero, oppure la selezione di un pulsante/riga (sel), oppure un modulo compilato (flow)
    const kinds = [text != null, sel != null, flow != null].filter(Boolean).length;
    if (!phone || kinds !== 1) return send(res, 400, { error: 'Servono numero e un solo contenuto: testo, selezione o modulo' });
    if (text != null && (!String(text).trim() || String(text).length > 600)) return send(res, 400, { error: 'Servono numero e testo (max 600 caratteri)' });
    if (sel != null && (typeof sel !== 'string' || !/^[\w-]{8,80}$/.test(sel))) return send(res, 400, { error: 'Selezione non valida' });
    if (flow != null && (typeof flow !== 'object' || typeof flow.id !== 'string' || !/^[\w-]{8,80}$/.test(flow.id) || JSON.stringify(flow).length > 1500)) return send(res, 400, { error: 'Modulo non valido' });
    const payload = text != null ? { text: String(text) } : sel != null ? { sel } : { flow: { id: flow.id, data: flow.data } };
    const e164 = normPhone(phone); if (!e164) return send(res, 400, { error: 'Numero di telefono non valido' });
    const key = typeof mid === 'string' && mid.length >= 8 && mid.length <= 120 ? mid : null;
    // 1) in coda
    const first = await transact(async state => {
      const who = role(state, req); if (!who) return { save: false, status: 401, payload: { needCode: true, error: 'Serve il codice di accesso' } };
      if (who !== 'admin') return { save: false, status: 403, payload: { error: 'Il simulatore è riservato a chi amministra il sistema' } };
      const it = Q.enqueue(state, e164, payload, key, Number(ts));
      if (it === 'dup') return { save: false, status: 200, payload: { ...view(state, req), replayed: true } };
      if (it === 'full') return { save: false, status: 429, payload: { error: 'Troppi messaggi in attesa per questo numero', code: 'backlog' } };
      return { status: 200, seq: it.seq };
    });
    if (first.payload) return send(res, first.status, first.payload);
    // 2) attesa di aggregazione, poi elaborazione ordinata
    const wait = payload.text != null ? Q.aggMs() : 0; if (wait) await sleep(wait);   // l'attesa di aggregazione serve solo al testo libero
    const out = await transact(async state => {
      const mine = Q.isLast(state, e164, first.seq), old = Q.stale(state, e164);
      if (!mine && !old.length) return { save: false, status: 200, view: () => ({ ...view(state, req), queued: !!(state.inbox || {})[e164], merged: !(state.inbox || {})[e164] }) };
      const snap = P.snapshot(state); let done = 0, late = 0;
      for (const p of mine ? [e164, ...old] : old) { const r = await Q.drain(state, p, aiAuth(req)); done += r.n; late += r.late; }
      P.enqueue(state, snap, null);
      return { status: 200, view: () => ({ ...view(state, req), processed: done, late, queued: !mine }), after: () => P.deliver(P.siteOf(req), { load, transact }) };
    });
    if (out.after) await out.after();
    send(res, out.status, out.view ? out.view() : out.payload);
  } catch (e) { fail(res, e); }
}
