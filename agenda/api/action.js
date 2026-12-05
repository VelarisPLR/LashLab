// Azioni delle operatrici e comandi del simulatore.
import { load, save, view, send, body, role, deny, setCode, setOpCode } from '../lib/http.js';
import * as C from '../lib/core.js';
import { randomBytes } from 'node:crypto';
import * as P from '../lib/push.js';
import { onTaken, sendReminder, sendSecondReminder, startOpMove, opCancel, opBooked, opMoved } from '../lib/bot.js';
export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Solo POST' });
    const a = await body(req); let state = await load();
    if (a.type === 'setcode') { if (state.auth) return send(res, 409, { error: 'Il codice è già stato impostato' }); if (String(a.code || '').length < 6) return send(res, 400, { error: 'Il codice deve avere almeno 6 caratteri' }); setCode(state, a.code); await save(state); return send(res, 200, view(state, req, 'admin')); }
    const who = role(state, req); if (!who) return deny(res);
    if (who !== 'admin') {   // un'operatrice agisce solo sulla propria agenda e sulle proprie clienti
      if (!['take', 'half', 'block', 'free', 'cancel', 'noshow', 'client', 'import', 'addappt', 'moveappt', 'calkey', 'pushsub', 'pushoff', 'pushtest'].includes(a.type)) return send(res, 403, { error: 'Azione riservata a chi amministra il sistema' });
      a.op = who;
      if (a.appt && !state.appts.some(x => x.id === a.appt && x.op === who)) return send(res, 403, { error: 'Appuntamento di un’altra operatrice' });
      if (a.type === 'client' && (state.clients[String(a.phone || '')] || {}).op !== who) return send(res, 403, { error: 'Cliente di un’altra operatrice' });
    }
    if (a.type === 'setopcode') { if (!state.auth) return send(res, 400, { error: 'Imposta prima il codice principale' }); if (!state.ops.some(o => o.id === a.op) || String(a.code || '').length < 6) return send(res, 400, { error: 'Il codice deve avere almeno 6 caratteri' }); setOpCode(state, a.op, a.code); await save(state); return send(res, 200, view(state, req, who)); }
    const snap = P.snapshot(state); P.keys(state);
    const isOp = id => state.ops.some(o => o.id === id), isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
    switch (a.type) {
      case 'take': { if (!isOp(a.op)) break; const r = C.takeRequest(state, a.req, a.op); if (r) onTaken(state, r); break; }
      case 'half': { if (!isOp(a.op) || !isDate(a.date) || !['am', 'pm'].includes(a.half)) break; C.toggleHalf(state, a.op, a.date, a.half, !!a.on).forEach(x => startOpMove(state, x)); break; }
      case 'block': { if (!isOp(a.op) || !isDate(a.date) || !Number.isFinite(a.start)) break; C.toggleBlock(state, a.op, a.date, a.start); break; }
      case 'free': { const x = C.freeAppt(state, a.appt); if (x) startOpMove(state, x); break; }
      case 'cancel': { const x = state.appts.find(y => y.id === a.appt && y.status !== 'cancelled'); if (x) opCancel(state, x); break; }
      case 'reminders': { C.remindersDue(state).forEach(x => sendReminder(state, x)); C.secondReminders(state).forEach(x => sendSecondReminder(state, x)); break; }
      case 'addappt': { if (!isOp(a.op)) break; const r = C.manualBook(state, { opId: a.op, phone: a.phone, name: a.name, service: a.service, date: a.date, start: a.start }); if (r.error) return send(res, 400, { error: r.error }); opBooked(state, r.appt); break; }
      case 'moveappt': { const r = C.manualMove(state, a.appt, a.date, a.start); if (r.error) return send(res, 400, { error: r.error }); opMoved(state, r.appt, r.old); break; }
      case 'pushsub': { if (!isOp(a.op) || !P.subscribe(state, a.op, a.sub)) return send(res, 400, { error: 'Questo telefono non può ricevere notifiche' }); break; }
      case 'pushtest': { if (!isOp(a.op)) break; const r = await P.test(state, a.op, P.siteOf(req)); await save(state); return send(res, 200, { ...view(state, req, who), pushTest: r }); }
      case 'pushoff': { P.unsubscribe(state, String((a.sub || {}).endpoint || a.endpoint || '')); break; }
      case 'calkey': { if (!isOp(a.op)) break; (state.cal = state.cal || {})[a.op] = randomBytes(24).toString('base64url'); break; }
      case 'noshow': { const x = C.markNoShow(state, a.appt); if (x) C.notice(state, x.op, `${(state.clients[x.phone] || {}).name || x.phone} segnata come non presentata: d’ora in poi riceve due promemoria.`); break; }
      case 'client': { C.patchClient(state, String(a.phone || ''), a.patch || {}); break; }
      case 'import': { if (!isOp(a.op) || !Array.isArray(a.rows)) break; const n = C.importClients(state, a.op, a.rows); C.notice(state, a.op, `Elenco caricato: ${n} clienti aggiunte o aggiornate.`); break; }
      case 'tick': { const n = C.now(state), m = n.min + (Number(a.minutes) || 0), d = Math.floor(m / 1440); C.setClock(state, C.addDays(n.date, d), ((m % 1440) + 1440) % 1440); break; }
      case 'realtime': { state.clock = null; break; }
      case 'reset': { const keep = { auth: state.auth, opAuth: state.opAuth, cal: state.cal, vapid: state.vapid, push: state.push }; state = C.seed(); Object.assign(state, keep); break; }
      default: return send(res, 400, { error: 'Azione sconosciuta' });
    }
    if (a.type !== 'reset') await P.flush(state, snap, P.siteOf(req), who === 'admin' ? null : who);
    await save(state); send(res, 200, view(state, req, who));
  } catch (e) { console.error(e); send(res, 500, { error: String(e.message || e) }); }
}
