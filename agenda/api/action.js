// Azioni delle operatrici e comandi del simulatore.
// Ogni azione non valida risponde con un errore coerente (4xx): 200 solo se la modifica è stata davvero salvata.
// La modifica passa da transact(): se un'altra operazione ha scritto nel frattempo, riparte dai dati aggiornati.
import { load, transact, view, send, body, role, fail, setCode, setOpCode, codeInUse } from '../lib/http.js';
import { listBackups, backupNow, restore } from '../lib/store.js';
const STORE = { load, transact };
import * as C from '../lib/core.js';
import { randomBytes } from 'node:crypto';
import * as P from '../lib/push.js';
import { onTaken, sendReminder, sendSecondReminder, startOpMove, opCancel, opBooked, opMoved, opApprove, opReject } from '../lib/bot.js';
const OP_ACTIONS = ['take', 'half', 'block', 'free', 'cancel', 'noshow', 'client', 'import', 'addappt', 'moveappt', 'calkey', 'pushsub', 'pushoff', 'mode', 'resume', 'takeover', 'release', 'approve', 'reject'];
const ADMIN_STORE = ['backups', 'backupnow', 'restore'];
export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Solo POST' });
    const a = await body(req); if (!a || typeof a !== 'object' || typeof a.type !== 'string') return send(res, 400, { error: 'Richiesta non valida' });
    // copie di sicurezza: solo amministratore, fuori dalla normale modifica dei dati
    if (ADMIN_STORE.includes(a.type)) {
      const st = await load(); if (role(st, req) !== 'admin') return send(res, role(st, req) ? 403 : 401, { error: 'Riservato a chi amministra il sistema' });
      if (a.type === 'backupnow') await backupNow('manuale');
      if (a.type === 'restore') { const r = await restore(String(a.name || '')); if (r.error) return send(res, 400, { error: r.error }); return send(res, 200, { ...view(await load(), req, 'admin'), restored: r, backups: await listBackups() }); }
      return send(res, 200, { backups: await listBackups() });
    }
    const out = await transact(async state => {
    const reply = (status, payload) => ({ save: false, status, payload });
    const bad = (code, error, extra) => reply(code, { error, ...extra });
    let snap = null;
    const done = w => ({ status: 200, view: () => view(state, req, w), after: () => P.deliver(P.siteOf(req), STORE) });
    if (a.type === 'setcode') { if (state.auth) return bad(409, 'Il codice è già stato impostato'); if (String(a.code || '').length < 6) return bad(400, 'Il codice deve avere almeno 6 caratteri'); setCode(state, a.code); return done('admin'); }
    const who = role(state, req); if (!who) return reply(401, { needCode: true, error: 'Serve il codice di accesso' });
    if (a.phone != null) a.phone = C.normPhone(a.phone) || String(a.phone);
    if (who !== 'admin') {   // un'operatrice agisce solo sulla propria agenda e sulle proprie clienti
      if (!OP_ACTIONS.includes(a.type)) return bad(403, 'Azione riservata a chi amministra il sistema');
      a.op = who;
      if (a.appt && !state.appts.some(x => x.id === a.appt && x.op === who)) return bad(403, 'Appuntamento di un’altra operatrice');
      if (a.type === 'client' && (state.clients[a.phone] || {}).op !== who) return bad(403, 'Cliente di un’altra operatrice');
    }
    const isOp = id => state.ops.some(o => o.id === id);
    // stessa chiave già eseguita (doppio tocco, rete che ripete): non si riesegue, si restituisce lo stato attuale
    const idemKey = typeof a.idem === 'string' && a.idem.length >= 8 && a.idem.length <= 100 ? who + ':' + a.idem : null;
    if (idemKey && state.idem && state.idem[idemKey]) return reply(200, { ...view(state, req, who), replayed: true });
    // l'appuntamento è cambiato su un altro dispositivo dopo che questo l'ha letto: nessuna sovrascrittura
    if (a.appt && a.ver != null) { const x = state.appts.find(y => y.id === a.appt); if (x && C.apptVer(x) !== String(a.ver)) return bad(409, 'Questo appuntamento è stato modificato da un altro dispositivo. Ho aggiornato i dati: controlla e riprova.', { code: 'conflict', fresh: view(state, req, who) }); }
    if (a.type === 'setopcode') {
      if (!state.auth) return bad(400, 'Imposta prima il codice principale'); if (!isOp(a.op) || String(a.code || '').length < 6) return bad(400, 'Il codice deve avere almeno 6 caratteri');
      if (codeInUse(state, a.code, a.op)) return bad(409, 'Questo codice è già usato per un altro accesso: scegline uno diverso');
      setOpCode(state, a.op, a.code); return done(who);
    }
    if (['take', 'half', 'block', 'addappt', 'import', 'calkey', 'pushsub', 'pushoff', 'resume'].includes(a.type) && !isOp(a.op) && a.scope !== 'studio') return bad(400, 'Operatrice non valida');
    snap = P.snapshot(state); P.keys(state);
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
      // ---- livelli operativi e gestione umana ----
      case 'mode': {   // sospende o limita l'assistente: per una operatrice (lei stessa o l'amministratore) o per tutto lo studio (solo amministratore)
        const scope = a.scope === 'studio' ? 'studio' : a.op; if (scope === 'studio' && who !== 'admin') return bad(403, 'Solo chi amministra può sospendere l’assistente per tutto lo studio');
        if (scope !== 'studio' && !isOp(scope)) return bad(400, 'Operatrice non valida'); if (!['auto', 'approve', 'manual'].includes(a.mode)) return bad(400, 'Livello non valido');
        const cur = scope === 'studio' ? ((state.auto || {}).studio || {}).mode || 'auto' : (((state.auto || {}).ops || {})[scope] || {}).mode || 'auto';
        if (a.mode === 'auto' && cur !== 'auto') return bad(409, 'Per riattivare l’assistente serve prima il controllo dell’agenda', { code: 'reconcile' });
        C.setMode(state, scope, a.mode, who, a.reason); (scope === 'studio' ? state.ops.map(o => o.id) : [scope]).forEach(id => { if (id !== who) C.notice(state, id, a.mode === 'manual' ? 'L’assistente automatico è stato sospeso: i messaggi delle clienti arrivano a te.' : 'L’assistente ora propone gli appuntamenti e attende la tua approvazione.'); }); break; }
      case 'resume': {   // riattivazione dopo una sospensione: prima il controllo, poi la conferma esplicita dell'operatrice
        const scope = a.scope === 'studio' ? 'studio' : a.op; if (scope === 'studio' && who !== 'admin') return bad(403, 'Solo chi amministra può riattivare l’assistente per tutto lo studio');
        const ids = scope === 'studio' ? state.ops.map(o => o.id) : [scope], rec = Object.fromEntries(ids.map(id => [id, C.reconcile(state, id)]));
        if (a.confirm !== true) return reply(200, { reconcile: rec });
        const open = ids.filter(id => rec[id].issues.some(x => x.kind === 'blocked' || x.kind === 'hold')); if (open.length) return bad(409, 'Ci sono appuntamenti da sistemare prima di riattivare l’assistente', { code: 'issues', reconcile: rec });
        C.setMode(state, scope, 'auto', who, 'agenda verificata'); break; }
      case 'takeover': { if (!state.clients[a.phone] && who !== 'admin') return bad(404, 'Cliente non trovata'); if (who !== 'admin' && state.clients[a.phone].op !== who) return bad(403, 'Cliente di un’altra operatrice'); C.takeover(state, a.phone, 'operator', 'presa in carico dall’operatrice'); break; }
      case 'release': { if (who !== 'admin' && (state.clients[a.phone] || {}).op !== who) return bad(403, 'Cliente di un’altra operatrice'); if (!C.release(state, a.phone)) return bad(409, 'Questa conversazione è già seguita dall’assistente'); break; }
      case 'approve': case 'reject': {
        const x = state.appts.find(y => y.id === a.appt); if (!x) return bad(404, 'Appuntamento non trovato'); if (x.status !== 'hold') return bad(409, 'Questo appuntamento non è in attesa di approvazione');
        a.type === 'approve' ? opApprove(state, x) : opReject(state, x); break; }
      case 'pushsub': { if (!P.subscribe(state, a.op, a.sub)) return bad(400, 'Questo telefono non può ricevere notifiche'); break; }
      case 'pushoff': { P.unsubscribe(state, String((a.sub || {}).endpoint || a.endpoint || ''), a.op); break; }   // disattivare ciò che non è attivo non è un errore
      case 'calkey': { (state.cal = state.cal || {})[a.op] = randomBytes(24).toString('base64url'); break; }
      case 'client': { if (!state.clients[a.phone]) return bad(404, 'Cliente non trovata'); C.patchClient(state, a.phone, a.patch || {}); break; }
      case 'import': { if (!Array.isArray(a.rows) || !a.rows.length) return bad(400, 'Elenco vuoto o non valido'); const n = C.importClients(state, a.op, a.rows); if (!n) return bad(400, 'Nessuna riga valida: servono nome e numero di telefono'); C.notice(state, a.op, `Elenco caricato: ${n} clienti aggiunte o aggiornate su ${a.rows.length} righe.`); break; }
      case 'reminders': { C.remindersDue(state).forEach(x => sendReminder(state, x)); C.secondReminders(state).forEach(x => sendSecondReminder(state, x)); break; }
      case 'tick': { const mins = Number(a.minutes); if (!Number.isFinite(mins)) return bad(400, 'Minuti non validi'); const n = C.now(state), m = n.min + mins, d = Math.floor(m / 1440); C.setClock(state, C.addDays(n.date, d), ((m % 1440) + 1440) % 1440); break; }
      case 'realtime': { state.clock = null; break; }
      case 'reset': { if (process.env.LASHLAB_DEMO !== '1' && process.env.BLOB_READ_WRITE_TOKEN) return bad(403, 'L’azzeramento è disponibile solo nell’ambiente dimostrativo'); const keep = { auth: state.auth, opAuth: state.opAuth, cal: state.cal, vapid: state.vapid, push: state.push, meta: state.meta }, fresh = C.seed(); Object.keys(state).forEach(k => delete state[k]); Object.assign(state, fresh, keep); break; }
      default: return bad(400, 'Azione sconosciuta');
    }
    if (snap && a.type !== 'reset') P.enqueue(state, snap, who === 'admin' ? null : who);   // notifiche in coda nella stessa scrittura
    if (idemKey) { const idem = state.idem = state.idem || {}, t = Date.now(); idem[idemKey] = t; for (const k of Object.keys(idem)) if (t - idem[k] > 86400000) delete idem[k]; }
    return done(who);
    });
    if (out.after) await out.after();   // notifiche solo dopo che la modifica è stata salvata
    send(res, out.status, out.view ? out.view() : out.payload);
  } catch (e) { fail(res, e); }
}
