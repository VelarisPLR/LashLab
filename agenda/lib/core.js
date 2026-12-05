// Motore delle prenotazioni: funzioni pure su un unico oggetto di stato.
import { randomUUID } from 'node:crypto';
// Date come 'YYYY-MM-DD', orari come minuti dalla mezzanotte, fuso Europe/Rome.

export const VERSION = 5;           // cambia quando cambia la forma dei dati salvati
export const STEP = 30;            // granularità degli orari proposti (minuti)
export const HORIZON = 60;         // giorni in avanti in cui si cercano orari
const WD = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

export const pad = n => String(n).padStart(2, '0');
export const fmtTime = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const toUTC = d => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd)); };
const fromUTC = t => `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
// Una data è valida solo se esiste davvero nel calendario (il 31 febbraio no).
export const validDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && fromUTC(toUTC(d)) === d;
// Numeri di telefono in formato E.164 (+393331234567). Senza prefisso internazionale si assume l'Italia.
export function normPhone(p) {
  let s = String(p == null ? '' : p).trim().replace(/[\s().\-\/]/g, '');
  if (!/^\+?\d+$/.test(s)) return null;
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (!s.startsWith('+')) s = (/^39\d{9,10}$/.test(s) ? '+' : '+39') + s;
  return /^\+[1-9]\d{6,14}$/.test(s) ? s : null;
}
export const addDays = (d, n) => { const t = toUTC(d); t.setUTCDate(t.getUTCDate() + n); return fromUTC(t); };
export const weekday = d => toUTC(d).getUTCDay();
export const fmtDate = d => { const t = toUTC(d); return `${WD[t.getUTCDay()]} ${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}`; };
export const fmtWhen = (d, m) => `${fmtDate(d)} alle ${fmtTime(m)}`;

export function now(state) {
  if (state.clock) { const [d, t] = state.clock.split('T'); const [h, mi] = t.split(':').map(Number); return { date: d, min: h * 60 + mi }; }
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}
export const setClock = (state, date, min) => { state.clock = `${date}T${fmtTime(min)}`; };

export const uid = p => `${p}_${randomUUID()}`;   // identificativi non prevedibili e senza collisioni tra istanze
export const op = (state, id) => state.ops.find(o => o.id === id);
export const svc = (state, id) => state.services.find(s => s.id === id);
export const opsFor = (state, serviceId) => state.ops.filter(o => o.services.includes(serviceId));
// Versione di un appuntamento: cambia quando cambiano giorno, orario o stato. Serve a rilevare i conflitti tra dispositivi.
// ---------- Livelli operativi e passaggio alla gestione umana ----------
// L'operatrice è l'autorità finale: l'assistente opera su delega e si può sospendere per conversazione, per operatrice o per tutto lo studio.
//   auto    = L0/L1: l'assistente prenota da solo (L0 con AI, L1 solo regole se l'AI non risponde)
//   approve = L2: l'assistente propone, l'operatrice approva
//   manual  = L3: l'assistente non risponde; l'operatrice gestisce dal pannello
// L4 (gestionale non raggiungibile) è coperto dalla copia locale sul telefono e dal calendario in abbonamento.
export const STUDIO_PHONE = '351 758 1911';
const RANK = { auto: 0, approve: 1, manual: 2 };
export function modeOf(state, opId) { const a = state.auto || {}, s = (a.studio || {}).mode || 'auto', o = ((a.ops || {})[opId] || {}).mode || 'auto'; return RANK[s] >= RANK[o] ? s : o; }
export function setMode(state, scope, mode, by, reason) {
  if (!(mode in RANK) || (scope !== 'studio' && !op(state, scope))) return null;
  const a = state.auto = state.auto || {}; a.ops = a.ops || {};
  const prev = scope === 'studio' ? (a.studio || {}).mode || 'auto' : (a.ops[scope] || {}).mode || 'auto';
  const rec = { mode, by, reason: String(reason || '').slice(0, 120), at: Date.now() };
  if (prev !== 'auto' && mode === 'auto') rec.resumedAt = Date.now(); else if (mode !== 'auto' && prev === 'auto') rec.pausedAt = Date.now(); else rec.pausedAt = ((scope === 'studio' ? a.studio : a.ops[scope]) || {}).pausedAt;
  if (scope === 'studio') a.studio = rec; else a.ops[scope] = rec;
  return rec;
}
// Conversazione presa in carico da una persona: l'assistente non risponde finché non viene restituita (o, se l'ha sospesa il sistema, fino alla scadenza).
export function takeover(state, phone, by, reason, hours) {
  const t = state.takeover = state.takeover || {}; if (t[phone]) { t[phone].msgs = (t[phone].msgs || 0) + 1; return t[phone]; }
  return (t[phone] = { by, reason: String(reason || '').slice(0, 160), at: Date.now(), until: hours ? Date.now() + hours * 3600000 : null, msgs: 0 });
}
export function isTaken(state, phone) { const x = (state.takeover || {})[phone]; if (!x) return false; if (x.until && Date.now() > x.until) { delete state.takeover[phone]; return false; } return true; }
export function release(state, phone) { if (!(state.takeover || {})[phone]) return false; delete state.takeover[phone]; return true; }
// Riconciliazione prima di riattivare l'automazione: cosa l'operatrice deve controllare.
export function reconcile(state, opId) {
  const n = now(state), mine = activeAppts(state).filter(a => a.op === opId && a.date >= n.date).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start), issues = [];
  for (const a of mine) {
    const nm = (state.clients[a.phone] || {}).name || a.phone, when = fmtWhen(a.date, a.start);
    if (a.status === 'hold') issues.push({ appt: a.id, kind: 'hold', text: `${nm}, ${when}: in attesa della tua approvazione` });
    else if (a.status === 'move') issues.push({ appt: a.id, kind: 'move', text: `${nm}, ${when}: da spostare, la cliente non ha ancora scelto` });
    if (state.blocks.some(b => b.op === opId && b.date === a.date && overlaps(a.start, a.start + a.min, b.start, b.start + b.min))) issues.push({ appt: a.id, kind: 'blocked', text: `${nm}, ${when}: cade su un orario che hai bloccato` });
    else if (a.status !== 'move' && !availOf(state, opId, a.date).some(([f, t]) => a.start >= f && a.start + a.min <= t)) issues.push({ appt: a.id, kind: 'outside', text: `${nm}, ${when}: fuori dal tuo orario di servizio` });
  }
  const backlog = Object.entries(state.takeover || {}).filter(([ph]) => (state.clients[ph] || {}).op === opId).map(([ph, t]) => ({ phone: ph, name: (state.clients[ph] || {}).name || ph, msgs: t.msgs || 0, reason: t.reason, at: t.at }));
  const requests = (state.requests || []).filter(r => r.status === 'open' && op(state, opId).services.includes(r.service)).length;
  return { upcoming: mine.length, next: mine.slice(0, 40).map(a => ({ id: a.id, name: (state.clients[a.phone] || {}).name || a.phone, date: a.date, start: a.start, status: a.status })), issues, backlog, requests };
}
export const apptVer = a => `${a.date}.${a.start}.${a.status}`;
export const isActive = a => !!a && a.status !== 'cancelled' && a.status !== 'noshow';
export const activeAppts = state => state.appts.filter(a => a.status !== 'cancelled' && a.status !== 'noshow');
export function nextAppt(state, phone) {
  const n = now(state);
  return activeAppts(state).filter(a => a.phone === phone && (a.date > n.date || (a.date === n.date && a.start >= n.min)))
    .sort((a, b) => a.date === b.date ? a.start - b.start : a.date.localeCompare(b.date))[0] || null;
}

// --- scheda cliente: cinque caratteristiche, aggiornate dal sistema e dalle operatrici ---
// storica (sì/no), flex (1-5: disponibilità ai cambi), noShow (quante volte non si è presentata),
// fascia preferita (dalle prenotazioni: contatori am/pm), usual (trattamento abituale)
export function newClient(name, opId, extra = {}) { return { name, op: opId, storica: false, flex: 3, noShow: 0, am: 0, pm: 0, usual: null, ...extra }; }
export const bandOf = cl => (cl.am + cl.pm < 2 || cl.am === cl.pm) ? null : cl.am > cl.pm ? 'am' : 'pm';
export const visits = (state, phone) => { const n = now(state); return state.appts.filter(a => a.phone === phone && a.date < n.date && a.status !== 'cancelled' && a.status !== 'noshow' && a.status !== 'move').length; };
export function learnBooking(state, phone, service, start) { const cl = state.clients[phone]; if (!cl) return; { const rf = service.replace(/^pa-/, 're-'); cl.usual = state.services.some(x => x.id === rf) ? rf : service; } cl[start < 13 * 60 ? 'am' : 'pm']++; if (!cl.storica && visits(state, phone) >= 3) cl.storica = true; }
export function bumpFlex(state, phone, delta) { const cl = state.clients[phone]; if (cl) cl.flex = Math.max(1, Math.min(5, cl.flex + delta)); }
export function markNoShow(state, apptId) { const a = state.appts.find(x => x.id === apptId), n = now(state); if (!isActive(a) || a.date > n.date || (a.date === n.date && n.min < a.start)) return null; a.status = 'noshow'; const cl = state.clients[a.phone]; if (cl) cl.noShow++; return a; }
export function patchClient(state, phone, p) { const cl = state.clients[normPhone(phone)]; if (!cl) return null; if (typeof p.storica === 'boolean') cl.storica = p.storica; if (Number.isInteger(p.flex)) cl.flex = Math.max(1, Math.min(5, p.flex)); if (Number.isInteger(p.noShow)) cl.noShow = Math.max(0, Math.min(99, p.noShow)); return cl; }
export function importClients(state, opId, rows) { let n = 0; for (const r of rows.slice(0, 500)) { const name = String(r.name || '').trim().slice(0, 40), phone = normPhone(r.phone); if (!name || !phone) continue; if (state.clients[phone] && state.clients[phone].op !== opId) continue; if (state.clients[phone]) { state.clients[phone].name = name; if (typeof r.storica === 'boolean') state.clients[phone].storica = r.storica; } else state.clients[phone] = newClient(name, opId, { storica: r.storica !== false }); n++; } return n; }

// --- disponibilità e orari liberi ---
const overlaps = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;
export const availOf = (state, opId, date) => (state.avail[opId] && state.avail[opId][date]) || [];
function busy(state, opId, date, exceptId) {
  return [...activeAppts(state).filter(a => a.op === opId && a.date === date && a.id !== exceptId).map(a => [a.start, a.start + a.min]),
    ...state.blocks.filter(b => b.op === opId && b.date === date).map(b => [b.start, b.start + b.min])];
}
export function freeStarts(state, opId, date, min, exceptId) {
  const n = now(state), b = busy(state, opId, date, exceptId), out = [];
  for (const [from, to] of availOf(state, opId, date))
    for (let s = Math.ceil(from / STEP) * STEP; s + min <= to; s += STEP) {
      if (date < n.date || (date === n.date && s < n.min + 60)) continue;
      if (!b.some(([x, y]) => overlaps(s, s + min, x, y))) out.push(s);
    }
  return out;
}
// pref: {date, band:'am'|'pm', from, to, time}. Restituisce prima gli orari che rispettano le indicazioni, poi i più vicini.
export function search(state, opId, min, pref = {}, exceptId) {
  const n = now(state), fit = [], rest = [];
  for (let i = 0; i <= HORIZON; i++) {
    const date = addDays(n.date, i);
    for (const s of freeStarts(state, opId, date, min, exceptId)) {
      const okDate = (!pref.date || pref.date === date) && (!pref.dateFrom || date >= pref.dateFrom);
      const okBand = !pref.band || (pref.band === 'am') === (s < 13 * 60);
      const okFrom = pref.from == null || s >= pref.from, okTo = pref.to == null || s + min <= pref.to || s <= pref.to - 30;
      const item = { op: opId, date, start: s, min, d: okDate ? 1 : 0 };
      (okDate && okBand && okFrom && okTo ? fit : rest).push(item);
    }
  }
  const target = pref.time != null ? pref.time : pref.from != null ? pref.from : pref.band === 'pm' ? 15 * 60 : pref.band === 'am' ? 10 * 60 : null;
  const dist = x => (pref.date ? Math.abs((toUTC(x.date) - toUTC(pref.date)) / 864e5) * 1440 : 0) + (target != null ? Math.abs(x.start - target) : 0);
  if (pref.time != null) fit.sort((a, b) => dist(a) - dist(b));
  if (pref.date || pref.dateFrom || target != null) rest.sort((a, b) => (b.d - a.d) || dist(a) - dist(b));   // prima chi rispetta il giorno chiesto
  // un orario al massimo ogni ora nello stesso giorno, per non proporre 9:00, 9:30, 10:00
  const thin = list => { const seen = new Set(), out = []; for (const x of list) { const k = x.date + '|' + Math.floor(x.start / 60); if (!seen.has(k)) { seen.add(k); out.push(x); } } return out; };
  return { fit: pref.time != null ? fit : thin(fit), rest: thin(rest) };
}

// --- appuntamenti ---
export function notice(state, opId, text) { state.notices.unshift({ id: uid('n'), op: opId, text, at: state.clock || new Date().toISOString() }); state.notices = state.notices.slice(0, 40); }
export function book(state, { opId, phone, service, date, start, status = 'booked' }) {
  const s = svc(state, service), a = { id: uid('a'), op: opId, phone, service, date, start, min: s.min, status, reminded: false };
  state.appts.push(a); return a;
}
// --- interventi a mano dell'operatrice: può andare oltre i propri orari, mai sopra un altro appuntamento ---
// Eccezione ammessa, e solo se richiesta in modo esplicito: fuori dall'orario di servizio (allowOutside).
// Mai: date inesistenti, passato, oltre l'orizzonte dell'agenda, sopra un blocco o un altro appuntamento.
function manualCheck(state, opId, date, start, min, exceptId, allowOutside) {
  const n = now(state);
  if (!validDate(date) || !Number.isInteger(start) || start < 0 || start + min > 1440 || start % 5) return { code: 'invalid', error: 'Giorno o orario non valido' };
  if (date < n.date) return { code: 'past', error: 'Il giorno scelto è già passato' };
  if (date === n.date && start < n.min) return { code: 'past', error: 'L’orario scelto è già passato' };
  if (date > addDays(n.date, HORIZON - 1)) return { code: 'horizon', error: `Si può fissare al massimo entro ${HORIZON} giorni` };
  const hit = activeAppts(state).find(x => x.op === opId && x.date === date && x.id !== exceptId && overlaps(start, start + min, x.start, x.start + x.min));
  if (hit) return { code: 'overlap', error: `In quell’orario c’è già ${(state.clients[hit.phone] || {}).name || 'un’altra cliente'} (${fmtTime(hit.start)}–${fmtTime(hit.start + hit.min)})` };
  const blk = state.blocks.find(b => b.op === opId && b.date === date && overlaps(start, start + min, b.start, b.start + b.min));
  if (blk) return { code: 'blocked', error: `Hai bloccato ${fmtTime(blk.start)}–${fmtTime(blk.start + blk.min)}: sbloccalo prima di fissare qui` };
  if (!allowOutside && !availOf(state, opId, date).some(([f, t]) => start >= f && start + min <= t)) return { code: 'outside', error: 'È fuori dal tuo orario di servizio' };
  return null;
}
export function manualBook(state, { opId, phone, name, service, date, start, allowOutside }) {
  const o = op(state, opId), s = svc(state, service);
  if (!o || !s || !o.services.includes(service)) return { code: 'service', error: 'Trattamento non valido per questa operatrice' };
  const e164 = normPhone(phone); if (!e164) return { code: 'phone', error: 'Numero di telefono non valido' };
  const known = state.clients[e164];
  if (known && known.op !== opId) return { code: 'owner', error: `Questa cliente è seguita da ${op(state, known.op).name}` };
  name = String(name || '').trim().slice(0, 40); if (!known && !name) return { code: 'name', error: 'Per una cliente nuova servono nome e telefono' };
  const err = manualCheck(state, opId, date, start, s.min, null, allowOutside === true); if (err) return err;   // la cliente nuova si crea solo se l'appuntamento è valido
  if (!known) state.clients[e164] = newClient(name, opId);
  const a = book(state, { opId, phone: e164, service, date, start }); learnBooking(state, e164, service, start); return { appt: a, outside: !availOf(state, opId, date).some(([f, t]) => start >= f && start + s.min <= t) };
}
export function manualMove(state, apptId, date, start, allowOutside) {
  const a = activeAppts(state).find(x => x.id === apptId); if (!a) return { code: 'gone', error: 'Appuntamento non trovato o non più attivo' };
  if (a.date === date && a.start === start) return { code: 'same', error: 'È già in quell’orario' };
  const err = manualCheck(state, a.op, date, start, a.min, a.id, allowOutside === true); if (err) return err;
  const old = { date: a.date, start: a.start }; a.date = date; a.start = start; a.status = 'booked'; a.reminded = false; delete a.reminded2; delete a.blockAfter;
  return { appt: a, old, outside: !availOf(state, a.op, date).some(([f, t]) => start >= f && start + a.min <= t) };
}
export function moveAppt(state, a, date, start, blockOld) {
  if (!isActive(a)) return null;   // un appuntamento annullato o mancato non si rianima
  if (blockOld) state.blocks.push({ id: uid('b'), op: a.op, date: a.date, start: a.start, min: a.min });
  a.date = date; a.start = start; a.status = 'confirmed'; a.reminded = false; delete a.blockAfter; return a;
}
export function cancelAppt(state, a) { if (!isActive(a)) return false; a.status = 'cancelled'; return true; }

// --- azioni dell'operatrice ---
// Imposta gli intervalli di servizio di un giorno; gli appuntamenti rimasti fuori vanno spostati.
export function setAvail(state, opId, date, intervals) {
  if (!op(state, opId) || !validDate(date)) return null;
  state.avail[opId] = state.avail[opId] || {}; state.avail[opId][date] = intervals;
  const out = [];
  for (const a of activeAppts(state)) if (a.op === opId && a.date === date && a.status !== 'move' && !intervals.some(([f, t]) => a.start >= f && a.start + a.min <= t)) { a.status = 'move'; out.push(a); }
  return out;
}
export function toggleHalf(state, opId, date, half, on) {
  if (!op(state, opId) || !validDate(date) || !['am', 'pm'].includes(half)) return null;
  const cur = availOf(state, opId, date), [lo, hi] = half === 'am' ? [0, 13 * 60] : [13 * 60, 24 * 60];
  const keep = cur.filter(([f]) => !(f >= lo && f < hi));
  const def = half === 'am' ? [9 * 60, 13 * 60] : [14 * 60, 18 * 60];
  return setAvail(state, opId, date, on ? [...keep, def].sort((a, b) => a[0] - b[0]) : keep);
}
export function toggleBlock(state, opId, date, start) {
  if (!op(state, opId) || !validDate(date) || !Number.isInteger(start) || start < 0 || start >= 1440 || start % STEP) return null;
  const i = state.blocks.findIndex(b => b.op === opId && b.date === date && start >= b.start && start < b.start + b.min);
  if (i >= 0) { state.blocks.splice(i, 1); return 'off'; }
  if (activeAppts(state).some(a => a.op === opId && a.date === date && overlaps(start, start + STEP, a.start, a.start + a.min))) return null;   // non si blocca sopra un appuntamento
  state.blocks.push({ id: uid('b'), op: opId, date, start, min: STEP }); return 'on';
}
export function freeAppt(state, apptId) { const a = state.appts.find(x => x.id === apptId); if (!isActive(a) || a.status === 'move') return null; a.status = 'move'; a.blockAfter = true; return a; }

// --- richieste delle nuove clienti ---
export function addRequest(state, { phone, name, service, pref }) { const r = { id: uid('r'), phone, name, service, pref, status: 'open', op: null }; state.requests.unshift(r); return r; }
export function takeRequest(state, reqId, opId) {
  const r = state.requests.find(x => x.id === reqId), o = op(state, opId); if (!r || r.status !== 'open' || !o || !o.services.includes(r.service)) return null;   // solo chi fa quel trattamento
  r.status = 'taken'; r.op = opId;
  if (!state.clients[r.phone]) state.clients[r.phone] = newClient(r.name, opId); else if (state.clients[r.phone].op !== opId) r.guest = true;   // resta cliente della sua operatrice: ospite per questo trattamento
  return r;
}
export function remindersDue(state) { const t = addDays(now(state).date, 1); return activeAppts(state).filter(a => a.date === t && !a.reminded && a.status !== 'move' && a.status !== 'hold' && modeOf(state, a.op) !== 'manual'); }
// secondo promemoria, il giorno stesso, solo per chi ha già saltato un appuntamento
export function secondReminders(state) { const n = now(state); return activeAppts(state).filter(a => a.date === n.date && a.start > n.min && !a.reminded2 && a.status !== 'move' && a.status !== 'hold' && modeOf(state, a.op) !== 'manual' && (state.clients[a.phone] || {}).noShow > 0); }

// --- dati iniziali ---
export function seed(clockDate, demo = true) {
  const services = [
    { id: 'pa-oto', name: 'Prima applicazione One to One', cat: 'ext', min: 90, price: 70 },
    { id: 'pa-vol', name: 'Prima applicazione Volume', cat: 'ext', min: 90, price: 80 },
    { id: 'pa-spe', name: 'Prima applicazione Special', cat: 'ext', min: 90, price: 90 },
    { id: 're-oto', name: 'Refill One to One', cat: 'ext', min: 60, price: 35 },
    { id: 're-vol', name: 'Refill Volume', cat: 'ext', min: 60, price: 45 },
    { id: 're-spe', name: 'Refill Special', cat: 'ext', min: 60, price: 50 },
    { id: 'lam-sop', name: 'Laminazione sopracciglia', cat: 'brow', min: 60, price: 45 },
    { id: 'henne', name: 'Progettazione sopracciglia + henné', cat: 'brow', min: 60, price: 60 },
    { id: 're-henne', name: 'Refill henné', cat: 'brow', min: 30, price: 40 },
    { id: 'micro', name: 'Microneedling', cat: 'viso', min: 60, price: null },
  ];
  const lash = ['pa-oto', 'pa-vol', 'pa-spe', 're-oto', 're-vol', 're-spe'], brow = ['lam-sop', 'henne', 're-henne'];
  const state = { v: VERSION, clock: null, services, ops: [
    { id: 'jona', name: 'Jona', services: [...lash, ...brow, 'micro'] },
    { id: 'erodita', name: 'Erodita', services: [...lash, ...brow] }],
  avail: { jona: {}, erodita: {} }, clients: {}, appts: [], blocks: [], requests: [], convo: {}, chats: {}, notices: [] };
  if (clockDate) setClock(state, clockDate, 9 * 60);
  const today = now(state).date;
  for (let i = 0; i < 75; i++) {
    const d = addDays(today, i), w = weekday(d);
    if (w >= 1 && w <= 5) state.avail.jona[d] = [[9 * 60, 13 * 60], [14 * 60, 18 * 60]]; else if (w === 6) state.avail.jona[d] = [[9 * 60, 13 * 60]];
    if (w >= 2 && w <= 6) state.avail.erodita[d] = [[9 * 60 + 30, 13 * 60], [14 * 60, 19 * 60]];
  }
  if (!demo) { state.avail = { jona: {}, erodita: {} }; return state; }
  // clienti e appuntamenti di esempio
  const firstDay = (opId, from) => { for (let i = from; i < 20; i++) { const d = addDays(today, i); if (availOf(state, opId, d).length) return d; } };
  const mk = (phone, name, opId, service, dayFrom, start, status, extra) => { state.clients[phone] = newClient(name, opId, { usual: service, ...extra }); book(state, { opId, phone, service, date: firstDay(opId, dayFrom), start, status }); };
  mk('+393330000001', 'Chiara', 'jona', 're-vol', 1, 10 * 60, 'booked', { storica: true, flex: 4, am: 5, pm: 1 });
  mk('+393330000002', 'Anna', 'jona', 'pa-oto', 1, 14 * 60, 'confirmed');
  mk('+393330000003', 'Silvia', 'erodita', 'henne', 1, 10 * 60, 'booked', { storica: true, noShow: 1, flex: 2, am: 1, pm: 4 });
  mk('+393330000004', 'Paola', 'erodita', 're-oto', 3, 15 * 60, 'confirmed', { storica: true, pm: 6 });
  return state;
}

// Migrazioni: portano un archivio di una versione precedente a quella attuale senza perdere record.
export function migrate(state) {
  if (state.v === 4) {   // v5: numeri di telefono in formato E.164
    const map = {}, key = p => (map[p] = map[p] || normPhone(p) || p);
    const rekey = o => { const out = {}; for (const [k, v] of Object.entries(o || {})) { const nk = key(k); if (!(nk in out)) out[nk] = v; } return out; };
    state.clients = rekey(state.clients); state.chats = rekey(state.chats); state.convo = rekey(state.convo); state.muted = rekey(state.muted);
    for (const a of state.appts || []) a.phone = key(a.phone);
    for (const r of state.requests || []) r.phone = key(r.phone);
    state.v = 5;
  }
  return state;
}

// Integrità dello stato: controlli da superare prima di ogni scrittura. Restituisce l'elenco dei problemi (vuoto = coerente).
export function validate(state) {
  const bad = [], ops = new Set((state.ops || []).map(o => o.id)), svcs = new Map((state.services || []).map(s => [s.id, s]));
  if (state.v !== VERSION) bad.push('versione dello schema');
  for (const [ph, c] of Object.entries(state.clients || {})) { if (normPhone(ph) !== ph) bad.push('telefono non E.164: ' + ph); if (!c || !ops.has(c.op)) bad.push('cliente senza operatrice valida: ' + ph); if (!c || !String(c.name || '').trim()) bad.push('cliente senza nome: ' + ph); }
  const ids = new Set(), byOp = {};
  for (const a of state.appts || []) {
    if (!a.id || ids.has(a.id)) bad.push('identificativo duplicato o mancante: ' + a.id); ids.add(a.id);
    const o = (state.ops || []).find(x => x.id === a.op);
    if (!o) bad.push('appuntamento senza operatrice valida: ' + a.id);
    if (!svcs.has(a.service) || (o && !o.services.includes(a.service))) bad.push('trattamento non svolto dall’operatrice: ' + a.id);
    if (!state.clients[a.phone]) bad.push('appuntamento senza cliente: ' + a.id);
    if (!validDate(a.date) || !Number.isInteger(a.start) || a.start < 0 || !Number.isInteger(a.min) || a.min <= 0 || a.start + a.min > 1440) bad.push('giorno o orario non valido: ' + a.id);
    if (!['booked', 'confirmed', 'move', 'hold', 'cancelled', 'noshow'].includes(a.status)) bad.push('stato non valido: ' + a.id);
    if (isActive(a)) (byOp[a.op + '|' + a.date] = byOp[a.op + '|' + a.date] || []).push(a);
  }
  for (const list of Object.values(byOp)) { list.sort((x, y) => x.start - y.start); for (let i = 1; i < list.length; i++) if (list[i].start < list[i - 1].start + list[i - 1].min) bad.push(`sovrapposizione: ${list[i - 1].id} e ${list[i].id}`); }
  for (const b of state.blocks || []) if (!ops.has(b.op) || !validDate(b.date)) bad.push('blocco non valido: ' + b.id);
  for (const r of state.requests || []) if (!svcs.has(r.service) || normPhone(r.phone) !== r.phone) bad.push('richiesta non valida: ' + r.id);
  return bad;
}
