// Azioni delle operatrici e comandi del simulatore.
// Ogni azione non valida risponde con un errore coerente (4xx): 200 solo se la modifica è stata davvero applicata.
import { load, save, view, send, body, role, deny, fail, setCode, setOpCode, codeInUse } from '../lib/http.js';
import * as C from '../lib/core.js';
import { randomBytes } from 'node:crypto';
import * as P from '../lib/push.js';
import { onTaken, sendReminder, sendSecondReminder, startOpMove, opCancel, opBooked, opMoved } from '../lib/bot.js';
const OP_ACTIONS = ['take', 'half', 'block', 'free', 'cancel', 'noshow', 'client', 'import', 'addappt', 'moveappt', 'calkey', 'pushsub', 'pushoff'];
export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Solo POST' });
    const a = await body(req); if (!a || typeof a !== 'object' || typeof a.type !== 'string') return send(res, 400, { error: 'Richiesta non valida' });
    let state = await load();
    const bad = (code, error, extra) => send(res, code, { error, ...extra });
    if (a.type === 'setcode') { if (state.auth) return bad(409, 'Il codice è già stato impostato'); if (String(a.code || '').length < 6) return bad(400, 'Il codice deve avere almeno 6 caratteri'); setCode(state, a.code); await save(state); return send(res, 200, view(state, req, 'admin')); }
    const who = role(state, req); if (!who) return deny(res);
    if (a.phone != null) a.phone = C.normPhone(a.phone) || String(a.phone);
    if (who !== 'admin') {   // un'operatrice agisce solo sulla propria agenda e sulle proprie clienti
      if (!OP_ACTIONS.includes(a.type)) return bad(403, 'Azione riservata a chi amministra il sistema');
      a.op = who;
      if (a.appt && !state.appts.some(x => x.id === a.appt && x.op === who)) return bad(403, 'Appuntamento di un’altra operatrice');
      if (a.type === 'client' && (state.clients[a.phone] || {}).op !== who) return bad(403, 'Cliente di un’altra operatrice');
    }
    const isOp = id => state.ops.some(o => o.id === id);
    if (a.type === 'setopcode') {
      if (!state.auth) return bad(400, 'Imposta prima il codice principale'); if (!isOp(a.op) || String(a.code || '').length < 6) return bad(400, 'Il codice deve avere almeno 6 caratteri');
      if (codeInUse(state, a.code, a.op)) return bad(409, 'Questo codice è già usato per un altro accesso: scegline uno diverso');
      setOpCode(state, a.op, a.code); await save(state); return send(res, 200, view(state, req, who));
    }
    if (['take', 'half', 'block', 'addappt', 'import', 'calkey', 'pushsub', 'pushoff'].includes(a.type) && !isOp(a.op)) return bad(400, 'Operatrice non valida');
    const snap = P.snapshot(state); P.keys(state);
    const name = ph => (state.clients[ph] || {}).name || ph;
    switch (a.type) {
      case 'take': {
        const r0 = state.requests.find(x => x.id === a.req); if (!r0) return bad(404, 'Richiesta non trovata'); if (r0.status !== 'open') return bad(409, 'Questa richiesta è già stata presa in carico');
        if (!C.op(state, a.op).services.includes(r0.service)) return bad(403, 'Questo trattamento non è tra quelli che svolgi');
        onTaken(state, C.takeRequest(state, a.req, a.op)); break; }
      case 'half': { const moved = C.toggleHalf(state, a.op, a.date, a.half, !!a.on); if (!moved) return bad(400, 'Giorno o fascia non validi'); moved.forEach(x => startOpMove(state, x)); break; }
      case 'block': { const r = C.toggleBlock(state, a.op, a.date, a.start); if (!r) return bad(400, 'Orario non valido oppure già occupato da un appuntamento'); break; }
      case 'free': { const x = C.freeAppt(state, a.appt); if (!x) return bad(409, 'Appuntamento non trovato, non più attivo o già in attesa della cliente'); startOpMove(state, x); break; }
      case 'cancel': { const x = state.appts.find(y => y.id === a.appt); if (!x) return bad(404, 'Appuntamento non trovato'); if (!C.isActive(x)) return bad(409, 'Appuntamento già annullato o segnato come mancato'); opCancel(state, x); break; }
      case 'noshow': {
        const x0 = state.appts.find(y => y.id === a.appt); if (!x0) return bad(404, 'Appuntamento non trovato');
        const x = C.markNoShow(state, a.appt); if (!x) return bad(409, C.isActive(x0) ? 'La mancata presenza si può segnare solo dopo l’orario dell’appuntamento' : 'Appuntamento già annullato o segnato come mancato');
        C.notice(state, x.op, `${name(x.phone)} segnata come non presentata: d’ora in poi riceve due promemoria.`); break; }
      case 'addappt': {
        const r = C.manualBook(state, { opId: a.op, phone: a.phone, name: a.name, service: a.service, date: a.date, start: a.start, allowOutside: a.allowOutside === true });
        if (r.error) return bad(r.code === 'overlap' || r.code === 'blocked' || r.code === 'outside' ? 409 : 400, r.error, { code: r.code });
        if (r.outside) C.notice(state, a.op, `Eccezione: appuntamento di ${name(r.appt.phone)} fissato fuori orario di servizio, ${C.fmtWhen(r.appt.date, r.appt.start)}.`);
        opBooked(state, r.appt); break; }
      case 'moveappt': {
        const r = C.manualMove(state, a.appt, a.date, a.start, a.allowOutside === true);
        if (r.error) return bad(r.code === 'gone' ? 404 : r.code === 'overlap' || r.code === 'blocked' || r.code === 'outside' ? 409 : 400, r.error, { code: r.code });
        if (r.outside) C.notice(state, r.appt.op, `Eccezione: appuntamento di ${name(r.appt.phone)} spostato fuori orario di servizio, ${C.fmtWhen(r.appt.date, r.appt.start)}.`);
        opMoved(state, r.appt, r.old); break; }
      case 'pushsub': { if (!P.subscribe(state, a.op, a.sub)) return bad(400, 'Questo telefono non può ricevere notifiche'); break; }
      case 'pushoff': { P.unsubscribe(state, String((a.sub || {}).endpoint || a.endpoint || ''), a.op); break; }   // disattivare ciò che non è attivo non è un errore
      case 'calkey': { (state.cal = state.cal || {})[a.op] = randomBytes(24).toString('base64url'); break; }
      case 'client': { if (!state.clients[a.phone]) return bad(404, 'Cliente non trovata'); C.patchClient(state, a.phone, a.patch || {}); break; }
      case 'import': { if (!Array.isArray(a.rows) || !a.rows.length) return bad(400, 'Elenco vuoto o non valido'); const n = C.importClients(state, a.op, a.rows); if (!n) return bad(400, 'Nessuna riga valida: servono nome e numero di telefono'); C.notice(state, a.op, `Elenco caricato: ${n} clienti aggiunte o aggiornate su ${a.rows.length} righe.`); break; }
      case 'reminders': { C.remindersDue(state).forEach(x => sendReminder(state, x)); C.secondReminders(state).forEach(x => sendSecondReminder(state, x)); break; }
      case 'tick': { const mins = Number(a.minutes); if (!Number.isFinite(mins)) return bad(400, 'Minuti non validi'); const n = C.now(state), m = n.min + mins, d = Math.floor(m / 1440); C.setClock(state, C.addDays(n.date, d), ((m % 1440) + 1440) % 1440); break; }
      case 'realtime': { state.clock = null; break; }
      case 'reset': { if (process.env.LASHLAB_DEMO !== '1' && process.env.BLOB_READ_WRITE_TOKEN) return bad(403, 'L’azzeramento è disponibile solo nell’ambiente dimostrativo'); const keep = { auth: state.auth, opAuth: state.opAuth, cal: state.cal, vapid: state.vapid, push: state.push }; state = C.seed(); Object.assign(state, keep); break; }
      default: return bad(400, 'Azione sconosciuta');
    }
    if (a.type !== 'reset') await P.flush(state, snap, P.siteOf(req), who === 'admin' ? null : who);
    await save(state); send(res, 200, view(state, req, who));
  } catch (e) { fail(res, e); }
}
