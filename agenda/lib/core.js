// Motore delle prenotazioni: funzioni pure su un unico oggetto di stato.
// Date come 'YYYY-MM-DD', orari come minuti dalla mezzanotte, fuso Europe/Rome.

export const STEP = 30;            // granularità degli orari proposti (minuti)
export const HORIZON = 28;         // giorni in avanti in cui si cercano orari
const WD = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

export const pad = n => String(n).padStart(2, '0');
export const fmtTime = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const toUTC = d => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd)); };
const fromUTC = t => `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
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

let seq = 0;
const uid = p => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;
export const op = (state, id) => state.ops.find(o => o.id === id);
export const svc = (state, id) => state.services.find(s => s.id === id);
export const opsFor = (state, serviceId) => state.ops.filter(o => o.services.includes(serviceId));
export const activeAppts = state => state.appts.filter(a => a.status !== 'cancelled');
export function nextAppt(state, phone) {
  const n = now(state);
  return activeAppts(state).filter(a => a.phone === phone && (a.date > n.date || (a.date === n.date && a.start >= n.min)))
    .sort((a, b) => a.date === b.date ? a.start - b.start : a.date.localeCompare(b.date))[0] || null;
}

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
export function moveAppt(state, a, date, start, blockOld) {
  if (blockOld) state.blocks.push({ id: uid('b'), op: a.op, date: a.date, start: a.start, min: a.min });
  a.date = date; a.start = start; a.status = 'confirmed'; a.reminded = false; delete a.blockAfter; return a;
}
export function cancelAppt(state, a) { a.status = 'cancelled'; }

// --- azioni dell'operatrice ---
// Imposta gli intervalli di servizio di un giorno; gli appuntamenti rimasti fuori vanno spostati.
export function setAvail(state, opId, date, intervals) {
  state.avail[opId] = state.avail[opId] || {}; state.avail[opId][date] = intervals;
  const out = [];
  for (const a of activeAppts(state)) if (a.op === opId && a.date === date && a.status !== 'move' && !intervals.some(([f, t]) => a.start >= f && a.start + a.min <= t)) { a.status = 'move'; out.push(a); }
  return out;
}
export function toggleHalf(state, opId, date, half, on) {
  const cur = availOf(state, opId, date), [lo, hi] = half === 'am' ? [0, 13 * 60] : [13 * 60, 24 * 60];
  const keep = cur.filter(([f]) => !(f >= lo && f < hi));
  const def = half === 'am' ? [9 * 60, 13 * 60] : [14 * 60, 18 * 60];
  return setAvail(state, opId, date, on ? [...keep, def].sort((a, b) => a[0] - b[0]) : keep);
}
export function toggleBlock(state, opId, date, start) {
  const i = state.blocks.findIndex(b => b.op === opId && b.date === date && start >= b.start && start < b.start + b.min);
  if (i >= 0) state.blocks.splice(i, 1); else state.blocks.push({ id: uid('b'), op: opId, date, start, min: STEP });
}
export function freeAppt(state, apptId) { const a = state.appts.find(x => x.id === apptId); if (!a || a.status === 'cancelled') return null; a.status = 'move'; a.blockAfter = true; return a; }

// --- richieste delle nuove clienti ---
export function addRequest(state, { phone, name, service, pref }) { const r = { id: uid('r'), phone, name, service, pref, status: 'open', op: null }; state.requests.unshift(r); return r; }
export function takeRequest(state, reqId, opId) {
  const r = state.requests.find(x => x.id === reqId); if (!r || r.status !== 'open') return null;
  r.status = 'taken'; r.op = opId; if (!state.clients[r.phone]) state.clients[r.phone] = { name: r.name, op: opId }; return r;
}
export function remindersDue(state) { const t = addDays(now(state).date, 1); return activeAppts(state).filter(a => a.date === t && !a.reminded && a.status !== 'move'); }

// --- dati iniziali ---
export function seed(clockDate) {
  const services = [
    { id: 'pa-oto', name: 'Prima applicazione One to One', cat: 'ext', min: 120, price: 70 },
    { id: 'pa-vol', name: 'Prima applicazione Volume', cat: 'ext', min: 150, price: 80 },
    { id: 'pa-spe', name: 'Prima applicazione Special', cat: 'ext', min: 150, price: 90 },
    { id: 're-oto', name: 'Refill One to One', cat: 'ext', min: 60, price: 35 },
    { id: 're-vol', name: 'Refill Volume', cat: 'ext', min: 75, price: 45 },
    { id: 're-spe', name: 'Refill Special', cat: 'ext', min: 75, price: 50 },
    { id: 'lam-sop', name: 'Laminazione sopracciglia', cat: 'brow', min: 60, price: 45 },
    { id: 'henne', name: 'Progettazione sopracciglia + henné', cat: 'brow', min: 60, price: 60 },
    { id: 're-henne', name: 'Refill henné', cat: 'brow', min: 30, price: 40 },
    { id: 'micro', name: 'Microneedling', cat: 'viso', min: 60, price: null },
  ];
  const lash = ['pa-oto', 'pa-vol', 'pa-spe', 're-oto', 're-vol', 're-spe'], brow = ['lam-sop', 'henne', 're-henne'];
  const state = { v: 1, clock: null, services, ops: [
    { id: 'jona', name: 'Jona', services: [...lash, ...brow, 'micro'] },
    { id: 'erodita', name: 'Erodita', services: [...lash, ...brow] }],
  avail: { jona: {}, erodita: {} }, clients: {}, appts: [], blocks: [], requests: [], convo: {}, chats: {}, notices: [] };
  if (clockDate) setClock(state, clockDate, 9 * 60);
  const today = now(state).date;
  for (let i = 0; i < 35; i++) {
    const d = addDays(today, i), w = weekday(d);
    if (w >= 1 && w <= 5) state.avail.jona[d] = [[9 * 60, 13 * 60], [14 * 60, 18 * 60]]; else if (w === 6) state.avail.jona[d] = [[9 * 60, 13 * 60]];
    if (w >= 2 && w <= 6) state.avail.erodita[d] = [[9 * 60 + 30, 13 * 60], [14 * 60, 19 * 60]];
  }
  // clienti e appuntamenti di esempio
  const firstDay = (opId, from) => { for (let i = from; i < 20; i++) { const d = addDays(today, i); if (availOf(state, opId, d).length) return d; } };
  const mk = (phone, name, opId, service, dayFrom, start, status) => { state.clients[phone] = { name, op: opId }; book(state, { opId, phone, service, date: firstDay(opId, dayFrom), start, status }); };
  mk('+39 333 000 0001', 'Chiara', 'jona', 're-vol', 1, 10 * 60, 'booked');
  mk('+39 333 000 0002', 'Anna', 'jona', 'pa-oto', 1, 14 * 60, 'confirmed');
  mk('+39 333 000 0003', 'Silvia', 'erodita', 'henne', 1, 10 * 60, 'booked');
  mk('+39 333 000 0004', 'Paola', 'erodita', 're-oto', 3, 15 * 60, 'confirmed');
  return state;
}
