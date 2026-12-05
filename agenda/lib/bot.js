// Conversazione: riceve un messaggio, capisce la richiesta e risponde usando il motore.
import * as C from './core.js';
import { parseRules, parseAI, hasInfo, asName, aiLast } from './nlu.js';

const ADDRESS = 'Via Bruno Corti 13, Villanuova sul Clisi (BS)';
const say = (state, phone, text, who = 'bot') => { (state.chats[phone] = state.chats[phone] || []).push({ who, text, at: state.clock || new Date().toISOString() }); };
const convo = (state, phone) => (state.convo[phone] = state.convo[phone] || { step: 'idle', data: {}, fails: 0 });
const reset = (state, phone) => { state.convo[phone] = { step: 'idle', data: {}, fails: 0 }; };
const prefOf = r => { const p = {}; for (const k of ['date', 'dateFrom', 'band', 'from', 'to', 'time']) if (r[k] != null) p[k] = r[k]; return p; };
const hasPref = r => Object.keys(prefOf(r)).length > 0;
const ANY = /indifferen|qualsiasi|quando (volete|vuoi|c e posto|avete)|non ho preferenz|va bene tutto|prima possibile|appena possibile/;
const who = (state, phone) => state.clients[phone];
const opName = (state, id) => C.op(state, id).name;
const sName = (state, id) => C.svc(state, id).name;

// ---------- comprensione ----------
async function understand(state, phone, text, auth) {
  const n = C.now(state), c = convo(state, phone), r = parseRules(text, n.date);
  const expectsChoice = c.step === 'pick' && !r.choice && r.time == null && !r.date && !r.dateFrom && !r.band && r.from == null && !['none', 'no', 'cancel', 'yes'].includes(r.intent);
  const expectsName = ['n_name'].includes(c.step);
  const weak = !hasInfo(r) || expectsChoice || (r.intent === 'unknown' && c.step === 'idle');
  const st = state.aiStatus;
  // Con l'AI attiva le regole decidono da sole solo i messaggi brevi e chiari ("la 2", "sì", "giovedì alle 15").
  const short = text.trim().split(/\s+/).length <= 4;
  if (!auth || expectsName || (short && !weak) || (st && st.s === 'card' && Date.now() - st.at < 10 * 60000)) return r;
  const nx = C.nextAppt(state, phone);
  const a = await parseAI(text, { today: n.date, weekday: C.fmtDate(n.date).split(' ')[0], step: describe(c), appt: nx ? `${sName(state, nx.service)} ${C.fmtWhen(nx.date, nx.start)}` : null,
    services: state.services.map(s => `${s.id} = ${s.name}`).join('; '), serviceIds: state.services.map(s => s.id),
    options: (c.data.options || []).map((o, i) => `${i + 1}) ${C.fmtWhen(o.date, o.start)}`).join(' ') }, auth);
  state.aiStatus = { s: aiLast, at: Date.now() };
  if (!a) return r;
  for (const k of Object.keys(a)) if (k === 'intent' ? a.intent !== 'unknown' : a[k] != null) r[k] = a[k];
  return r;
}
const describe = c => ({ idle: 'nessuna richiesta in corso', pick: 'il sistema ha proposto degli orari e attende la scelta', svc: 'il sistema ha chiesto quale trattamento', n_svc: 'il sistema ha chiesto quale trattamento', pref: 'il sistema ha chiesto giorno e fascia oraria', n_pref: 'il sistema ha chiesto giorno e fascia oraria', n_name: 'il sistema ha chiesto il nome', 'cancel?': 'il sistema ha chiesto conferma dell\'annullamento', reminder: 'il sistema ha inviato il promemoria e chiesto conferma', n_wait: 'richiesta in attesa delle operatrici' }[c.step] || c.step);

// ---------- trattamento ----------
// Completa il trattamento con quello che la cliente ha detto finora; se manca qualcosa restituisce la domanda da fare.
function resolveService(state, r, d, allowed, cl) {
  if (r.service) d.service = r.service;
  else if (r.usual && cl && cl.usual) d.service = cl.usual;
  for (const k of ['cat', 'kind', 'type']) if (r[k]) d[k] = r[k];
  if (!d.service && d.cat === 'ext' && d.kind && d.type) d.service = `${d.kind}-${d.type}`;
  if (!d.service && d.cat === 'ext' && d.kind === 're' && cl && cl.usual && cl.usual.startsWith('re-')) d.service = cl.usual;   // “un refill” = il suo solito
  if (d.service) return null;
  if (d.cat === 'ext') {
    if (!d.kind) return 'Per le extension ciglia: è una prima applicazione o un refill?';
    return 'Che effetto: One to One, Volume o Special?';
  }
  if (d.cat === 'brow') return 'Per le sopracciglia: laminazione, progettazione con henné o refill henné?';
  const names = [...new Set(allowed.map(id => C.svc(state, id)).map(s => s.cat === 'ext' ? 'extension ciglia (prima applicazione o refill)' : s.name.toLowerCase()))];
  return `Che trattamento desideri? Qui puoi prenotare: ${names.join(', ')}.`;
}

// ---------- proposta degli orari ----------
function propose(state, phone, d, intro) {
  const c = convo(state, phone), cl = who(state, phone), p = d.pref = d.pref || {};
  if (d.kind === 'book' && !Object.keys(p).length && cl && C.bandOf(cl)) p.band = C.bandOf(cl);      // nessuna indicazione: parte dalla fascia che sceglie di solito
  if (p.date && p.time != null && d.kind !== 'opmove') {                                            // ha chiesto un giorno e un'ora precisi
    const on = opName(state, d.op);
    if (C.freeStarts(state, d.op, p.date, d.min, d.apptId).includes(p.time)) { c.data = { ...d, options: [] }; return choose(state, phone, { op: d.op, date: p.date, start: p.time, min: d.min }); }
    intro = `${C.fmtWhen(p.date, p.time)} non c’è disponibilità con ${on}. Gli orari più vicini sono:`;
  }
  const res = C.search(state, d.op, d.min, p, d.apptId);
  if (p.date && p.time != null) { res.fit = [...res.fit, ...res.rest].slice(0, 12); res.rest = []; }
  const cur = d.apptId && state.appts.find(x => x.id === d.apptId), same = x => !(cur && x.date === cur.date && x.start === cur.start);   // mai riproporre l'orario attuale
  res.fit = res.fit.filter(same); res.rest = res.rest.filter(same);
  c.step = 'pick'; c.fails = 0;
  c.data = { ...d, fit: res.fit.slice(0, 12), rest: res.rest.slice(0, 12), phase: res.fit.length ? 'fit' : 'rest', pos: 0, options: [] };
  page(state, phone, intro || (res.fit.length ? `Ecco gli orari liberi di ${opName(state, d.op)}:` : (Object.keys(d.pref || {}).length && d.kind !== 'opmove' ? 'In quel momento non c’è posto. Gli orari più vicini sono:' : `Ecco i primi orari liberi di ${opName(state, d.op)}:`)));
}
function page(state, phone, intro) {
  const c = convo(state, phone), d = c.data;
  let part = d[d.phase].slice(d.pos, d.pos + 3);
  if (!part.length && d.phase === 'fit') { d.phase = 'rest'; d.pos = 0; part = d.rest.slice(0, 3); intro = d.kind === 'opmove' ? 'Ecco altri orari:' : 'In quella fascia non c’è altro. Gli orari più vicini sono:'; }
  if (!part.length) return giveUp(state, phone);
  d.pos += 3; d.options = part;
  say(state, phone, `${intro}\n${part.map((o, i) => `${i + 1}) ${C.fmtWhen(o.date, o.start)}`).join('\n')}\nRispondi con il numero, oppure dimmi un altro giorno o orario.`);
}
function giveUp(state, phone) {
  const d = convo(state, phone).data, o = opName(state, d.op), cl = who(state, phone);
  const tail = d.kind === 'move' ? ' Intanto il tuo appuntamento resta confermato.' : d.kind === 'opmove' ? ' L’appuntamento resta in sospeso finché non ne confermi uno.' : '';
  say(state, phone, `Non ho altri orari liberi nelle prossime settimane. Avviso ${o}: ti propone lei nuove date.${tail}`);
  C.notice(state, d.op, `${cl ? cl.name : phone}: nessun orario accettato per ${sName(state, d.service)}. Va ricontattata.`);
  if (d.kind === 'opmove') C.bumpFlex(state, phone, -1);
  reset(state, phone);
}
function choose(state, phone, o) {
  const c0 = convo(state, phone), d = c0.data, cl = who(state, phone), on = opName(state, d.op);
  if (!C.freeStarts(state, o.op, o.date, o.min, d.apptId).includes(o.start)) return propose(state, phone, d, 'Quell’orario è appena stato occupato. Ecco gli altri:');
  if (C.modeOf(state, d.op) === 'approve') {   // L2: l'assistente propone, l'operatrice decide
    if (d.kind === 'book') {
      C.book(state, { opId: d.op, phone, service: d.service, date: o.date, start: o.start, status: 'hold' });
      C.notice(state, d.op, `Da approvare: ${cl.name}, ${sName(state, d.service)}, ${C.fmtWhen(o.date, o.start)}.`);
      say(state, phone, `Ho chiesto conferma a ${on} per ${C.fmtWhen(o.date, o.start)} (${sName(state, d.service)}). L’orario è tenuto per te, ma l’appuntamento è confermato solo quando te lo scrive lei.`);
    } else {
      C.takeover(state, phone, 'system', 'spostamento da approvare'); C.notice(state, d.op, `${cl.name} chiede di spostare ${sName(state, d.service)} a ${C.fmtWhen(o.date, o.start)}. Decidi tu: l’assistente non ha modificato nulla.`);
      say(state, phone, `Ho passato a ${on} la tua richiesta di spostare l’appuntamento a ${C.fmtWhen(o.date, o.start)}. Per ora resta com’era: ti risponde lei.`);
    }
    return reset(state, phone);
  }
  if (d.kind === 'book') {
    C.book(state, { opId: d.op, phone, service: d.service, date: o.date, start: o.start }); C.learnBooking(state, phone, d.service, o.start);
    say(state, phone, `Prenotato: ${sName(state, d.service)}\n${C.fmtWhen(o.date, o.start)} con ${on}, in ${ADDRESS}.\nTi scrivo il giorno prima per ricordartelo.`);
    C.notice(state, d.op, `Nuovo appuntamento: ${cl.name}, ${sName(state, d.service)}, ${C.fmtWhen(o.date, o.start)}.`);
  } else {
    const a = state.appts.find(x => x.id === d.apptId);
    if (!C.isActive(a)) { reset(state, phone); return say(state, phone, 'Quell’appuntamento non è più in agenda, quindi non posso spostarlo. Se vuoi prenotarne uno nuovo, scrivimelo.'); }   // annullato o mancato nel frattempo
    const old = C.fmtWhen(a.date, a.start);
    C.moveAppt(state, a, o.date, o.start, d.kind === 'opmove' && a.blockAfter);
    if (d.kind === 'opmove' && (d.pos || 0) <= 3 && !d.refused) C.bumpFlex(state, phone, 1);      // ha accettato subito un cambio chiesto da noi
    say(state, phone, `Fatto: ${sName(state, a.service)} spostato a ${C.fmtWhen(o.date, o.start)} con ${on}.${d.kind === 'opmove' ? ' Grazie della disponibilità!' : ''}`);
    C.notice(state, d.op, `${cl.name} ha spostato ${sName(state, a.service)} da ${old} a ${C.fmtWhen(o.date, o.start)}.`);
  }
  reset(state, phone);
}

// ---------- percorsi ----------
function startBook(state, phone, r, d = {}) {
  const cl = who(state, phone), c = convo(state, phone), mine = C.op(state, cl.op).services;
  const ask = resolveService(state, r, d, mine, cl);
  d.pref = { ...(d.pref || {}), ...prefOf(r) };
  if (ask) { c.step = 'svc'; c.data = d; return say(state, phone, ask); }
  if (!mine.includes(d.service)) {              // il trattamento lo fa un'altra operatrice: decide chi lo prende
    C.addRequest(state, { phone, name: cl.name, service: d.service, pref: d.pref });
    say(state, phone, `${sName(state, d.service)} non è tra i trattamenti di ${opName(state, cl.op)}. Passo la richiesta alle operatrici e ti riscrivo appena una di loro la prende in carico.`);
    c.step = 'n_wait'; c.data = {}; return;
  }
  d.op = cl.op; d.min = C.svc(state, d.service).min; d.kind = 'book';
  if (!Object.keys(d.pref).length && !d.asked) { d.asked = true; c.step = 'pref'; c.data = d; return say(state, phone, `${sName(state, d.service)} con ${opName(state, cl.op)}. Quando preferisci? Dimmi giorno e fascia, ad esempio “giovedì pomeriggio” o “sabato dopo le 10”.`); }
  propose(state, phone, d);
}
function startMove(state, phone, r) {
  const a = C.nextAppt(state, phone), c = convo(state, phone);
  if (!a) return say(state, phone, 'Non trovo appuntamenti a tuo nome nei prossimi giorni. Vuoi prenotarne uno?');
  const d = { kind: a.status === 'move' ? 'opmove' : 'move', op: a.op, service: a.service, min: a.min, apptId: a.id, pref: prefOf(r) };
  if (!Object.keys(d.pref).length) { c.step = 'pref'; c.data = d; return say(state, phone, `Hai ${sName(state, a.service)} ${C.fmtWhen(a.date, a.start)} con ${opName(state, a.op)}. A quando lo spostiamo? Dimmi giorno e fascia.`); }
  propose(state, phone, d);
}
function startCancel(state, phone) {
  const a = C.nextAppt(state, phone), c = convo(state, phone);
  if (!a) return say(state, phone, 'Non trovo appuntamenti a tuo nome nei prossimi giorni.');
  c.step = 'cancel?'; c.data = { apptId: a.id };
  say(state, phone, `Vuoi annullare ${sName(state, a.service)} di ${C.fmtWhen(a.date, a.start)} con ${opName(state, a.op)}? Rispondi sì o no.`);
}
function doCancel(state, phone, apptId) {
  const a = state.appts.find(x => x.id === apptId), cl = who(state, phone);
  C.cancelAppt(state, a);
  say(state, phone, 'Appuntamento annullato. Quando vuoi riprenotare, scrivimi qui.');
  C.notice(state, a.op, `${cl.name} ha annullato ${sName(state, a.service)} di ${C.fmtWhen(a.date, a.start)}: l’orario è di nuovo libero.`);
  reset(state, phone);
}

// ---------- cliente nuova ----------
function newClient(state, phone, r, text) {
  const c = convo(state, phone), d = c.data, first = c.step === 'idle';
  if (c.step === 'n_wait') return say(state, phone, 'La tua richiesta è già alle operatrici: ti scrivo appena una di loro la prende in carico.');
  if (r.name) d.name = r.name; else if (c.step === 'n_name') d.name = asName(text) || d.name;
  d.pref = { ...(d.pref || {}), ...prefOf(r) };
  if (c.step === 'n_pref' && !hasPref(r) && ANY.test(text.toLowerCase())) d.anyTime = true;
  const ask = resolveService(state, r, d, state.services.map(s => s.id));
  const hello = first ? 'Ciao, benvenuta da LashLab! Sono l’assistente del centro. ' : '';
  if (ask) { c.step = 'n_svc'; return say(state, phone, hello + ask); }
  if (!d.name) { c.step = 'n_name'; return say(state, phone, hello + 'Come ti chiami?'); }
  if (!Object.keys(d.pref).length && !d.anyTime) { c.step = 'n_pref'; return say(state, phone, `${hello}Piacere ${d.name}! Quando preferiresti venire? Dimmi giorno e fascia, oppure “indifferente”.`); }
  C.addRequest(state, { phone, name: d.name, service: d.service, pref: d.pref });
  say(state, phone, `${hello}Grazie ${d.name}. Ho passato la richiesta alle operatrici per ${sName(state, d.service)}: ti scrivo appena una di loro ti prende in carico.`);
  c.step = 'n_wait'; c.data = {};
}

// ---------- messaggi avviati dal sistema ----------
export function onTaken(state, req) {
  const cl = who(state, req.phone); reset(state, req.phone);
  say(state, req.phone, `Ciao ${cl.name}, ti seguirà ${opName(state, req.op)}.`);
  propose(state, req.phone, { kind: 'book', op: req.op, service: req.service, min: C.svc(state, req.service).min, pref: req.pref || {} });
}
// Se la cliente è a metà di un'altra richiesta (sta scegliendo un orario, per esempio) il promemoria aspetta il giro successivo.
const busyTalking = c => c.step !== 'idle' && c.step !== 'reminder';
export function sendReminder(state, a) {
  const cl = who(state, a.phone), c = convo(state, a.phone);
  if (busyTalking(c) || C.isTaken(state, a.phone) || C.modeOf(state, a.op) === 'manual') return false;   // nessun messaggio automatico se la conversazione o l'operatrice sono in gestione manuale
  a.reminded = true; c.step = 'reminder'; c.data = { apptId: a.id };
  say(state, a.phone, `Ciao ${cl.name}, ti ricordo l’appuntamento di domani, ${C.fmtWhen(a.date, a.start)}, con ${opName(state, a.op)} (${sName(state, a.service)}).\nConfermi? Puoi anche chiedermi di spostarlo o annullarlo.`);
}
export function sendSecondReminder(state, a) {
  const cl = who(state, a.phone), c = convo(state, a.phone);
  if (busyTalking(c)) return false;
  a.reminded2 = true; c.step = 'reminder'; c.data = { apptId: a.id, today: true };
  say(state, a.phone, `Ciao ${cl.name}, ti aspettiamo oggi alle ${C.fmtTime(a.start)} con ${opName(state, a.op)} (${sName(state, a.service)}). Mi confermi che ci sei?`);
}
export function startOpMove(state, a) {
  const cl = who(state, a.phone);
  say(state, a.phone, `Ciao ${cl.name}, ${opName(state, a.op)} ha dovuto modificare i suoi orari: l’appuntamento di ${C.fmtWhen(a.date, a.start)} (${sName(state, a.service)}) va spostato. Ci scusiamo per il disagio.`);
  propose(state, a.phone, { kind: 'opmove', op: a.op, service: a.service, min: a.min, apptId: a.id, pref: { date: a.date, time: a.start } }, 'Gli orari liberi più vicini sono:');
}
export function opBooked(state, a) {
  const cl = who(state, a.phone); reset(state, a.phone);
  say(state, a.phone, `Ciao ${cl.name}, ${opName(state, a.op)} ha fissato per te un appuntamento: ${C.fmtWhen(a.date, a.start)} (${sName(state, a.service)}). Se non va bene, scrivimi qui e lo spostiamo.`);
}
export function opMoved(state, a, old) {
  const cl = who(state, a.phone); reset(state, a.phone);
  say(state, a.phone, `Ciao ${cl.name}, ${opName(state, a.op)} ha spostato il tuo appuntamento (${sName(state, a.service)}) da ${C.fmtWhen(old.date, old.start)} a ${C.fmtWhen(a.date, a.start)}. Se non va bene, scrivimi qui e troviamo un altro orario.`);
}
// L2: esito dell'approvazione dell'operatrice
export function opApprove(state, a) { const cl = who(state, a.phone); a.status = 'booked'; C.learnBooking(state, a.phone, a.service, a.start); reset(state, a.phone);
  say(state, a.phone, `Confermato da ${opName(state, a.op)}: ${sName(state, a.service)}\n${C.fmtWhen(a.date, a.start)}, in ${ADDRESS}.\nTi scrivo il giorno prima per ricordartelo.`); }
export function opReject(state, a) { const cl = who(state, a.phone); C.cancelAppt(state, a); reset(state, a.phone); C.takeover(state, a.phone, 'operator', 'richiesta non approvata');
  say(state, a.phone, `${opName(state, a.op)} non può confermare ${C.fmtWhen(a.date, a.start)}. Ti scrive lei per trovare un altro orario.`); }
export function opCancel(state, a) {
  const cl = who(state, a.phone); C.cancelAppt(state, a); reset(state, a.phone);
  say(state, a.phone, `Ciao ${cl.name}, purtroppo ${opName(state, a.op)} ha dovuto annullare l’appuntamento di ${C.fmtWhen(a.date, a.start)} (${sName(state, a.service)}). Ci scusiamo: scrivimi quando vuoi per fissarne un altro.`);
}

// ---------- ingresso ----------
export async function handle(state, phone, text, auth, parts) {
  phone = C.normPhone(phone) || String(phone);
  // più messaggi ravvicinati della stessa cliente: restano distinti nella chat, ma si capiscono e si rispondono insieme
  (parts && parts.length ? parts : [text]).forEach(p => say(state, phone, p, 'cli'));
  const r = await understand(state, phone, text, auth), c = convo(state, phone), cl = who(state, phone);
  // Dopo il passaggio all'operatrice il chatbot tace su questa chat finché la cliente non torna a parlare di appuntamenti.
  const S_TEL = C.STUDIO_PHONE;
  // Conversazione gestita da una persona: l'assistente non interviene, il messaggio resta a disposizione dell'operatrice.
  if (C.isTaken(state, phone)) { C.takeover(state, phone); return; }
  // Automazione sospesa (L3) per l'operatrice della cliente o per tutto lo studio: si avvisa l'operatrice e si informa la cliente, una volta sola.
  const paused = cl ? C.modeOf(state, cl.op) === 'manual' : ((state.auto || {}).studio || {}).mode === 'manual';
  if (paused) {
    C.takeover(state, phone, 'system', 'automazione sospesa');
    if (cl) C.notice(state, cl.op, `${cl.name} ha scritto mentre l’assistente è sospeso: “${text.slice(0, 120)}”. Rispondile tu.`);
    else state.ops.forEach(o => C.notice(state, o.id, `Il numero ${phone} ha scritto mentre l’assistente è sospeso: “${text.slice(0, 120)}”.`));
    return say(state, phone, `In questo momento gli appuntamenti sono seguiti direttamente ${cl ? 'da ' + opName(state, cl.op) : 'dalle operatrici'}, non dall’assistente automatico. Ho consegnato il tuo messaggio: ti rispondono appena possibile. Per urgenze puoi chiamare lo studio al ${S_TEL}.`);
  }
  if (r.intent === 'price') return say(state, phone, 'Listino:\n' + state.services.filter(s => s.price).map(s => `${s.name}: ${s.price} €`).join('\n') + '\nPer gli altri trattamenti il prezzo viene indicato in consulenza.');
  if (r.intent === 'where') return say(state, phone, `Siamo in ${ADDRESS}. Riceviamo su appuntamento.`);
  if (r.intent === 'human') {   // la cliente chiede una persona: la conversazione passa all'operatrice e l'assistente si ferma
    C.takeover(state, phone, 'client', 'richiesta della cliente'); reset(state, phone);
    if (cl) C.notice(state, cl.op, `${cl.name} chiede di parlare con te: “${text.slice(0, 120)}”. L’assistente è sospeso su questa conversazione.`); else state.ops.forEach(o => C.notice(state, o.id, `Il numero ${phone} chiede di parlare con un’operatrice: “${text.slice(0, 120)}”.`));
    return say(state, phone, `Va bene: ho avvisato ${cl ? opName(state, cl.op) : 'le operatrici'}, che ti risponde di persona appena possibile. Da ora l’assistente automatico non interviene più in questa conversazione. Per urgenze: ${S_TEL}.`);
  }
  if (!cl) return newClient(state, phone, r, text);
  if (r.intent === 'keep') {   // "non voglio annullare": l'appuntamento resta com'è
    const a = C.nextAppt(state, phone); if (c.step === 'cancel?' || c.step === 'reminder') reset(state, phone);
    return say(state, phone, a ? `Nessun problema: il tuo appuntamento di ${C.fmtWhen(a.date, a.start)} con ${opName(state, a.op)} resta in agenda.` : 'Nessun problema. Se ti serve prenotare, spostare o annullare un appuntamento, scrivimelo qui.');
  }

  if (c.step === 'pick') {
    const d = c.data, o = d.options;
    if (r.intent === 'cancel') return startCancel(state, phone);
    if (r.choice && o[r.choice - 1]) return choose(state, phone, o[r.choice - 1]);
    if (r.time != null || r.date) { const m = o.filter(x => (r.time == null || x.start === r.time) && (!r.date || x.date === r.date)); if (m.length === 1) return choose(state, phone, m[0]); }
    if (hasPref(r)) return propose(state, phone, { ...d, pref: r.time != null && !r.date && o.length && o.every(x => x.date === o[0].date) ? { ...prefOf(r), date: o[0].date } : prefOf(r) });
    if (r.intent === 'none' || r.intent === 'no') { d.refused = true; return page(state, phone, 'Ecco altri orari:'); }
    if (r.intent === 'yes' && o.length === 1) return choose(state, phone, o[0]);
    if (++c.fails >= 2) { C.notice(state, d.op, `${cl.name} non riesce a scegliere un orario per ${sName(state, d.service)}: va ricontattata.`); reset(state, phone); return say(state, phone, `Ti faccio rispondere direttamente da ${opName(state, d.op)}.`); }
    return say(state, phone, 'Non ho capito quale orario preferisci. Rispondi con 1, 2 o 3, scrivi “nessuno” per vederne altri, oppure dimmi giorno e ora.');
  }
  if (c.step === 'cancel?') {
    if (r.intent === 'yes' || r.intent === 'cancel') return doCancel(state, phone, c.data.apptId);
    if (r.intent === 'move') return startMove(state, phone, r);
    reset(state, phone); return say(state, phone, 'Va bene, l’appuntamento resta confermato.');
  }
  if (c.step === 'reminder') {
    const a = state.appts.find(x => x.id === c.data.apptId);
    if (r.intent === 'move') return startMove(state, phone, r);
    if (r.intent === 'cancel' || r.intent === 'no') return startCancel(state, phone);
    if (r.intent === 'yes') { a.status = 'confirmed'; C.notice(state, a.op, `${cl.name} ha confermato l’appuntamento di ${C.fmtWhen(a.date, a.start)}.`); const today = c.data.today; reset(state, phone); return say(state, phone, today ? 'Perfetto, a più tardi!' : 'Perfetto, a domani!'); }
    return say(state, phone, 'Mi confermi l’appuntamento? Rispondi sì, oppure dimmi se vuoi spostarlo o annullarlo.');
  }
  if (c.step === 'svc') return startBook(state, phone, r, c.data);
  if (c.step === 'pref') {
    if (!hasPref(r) && !ANY.test(text.toLowerCase())) {
      if (r.intent === 'cancel') return startCancel(state, phone);
      if (++c.fails >= 2) return propose(state, phone, c.data);
      return say(state, phone, 'Dimmi un giorno o una fascia, ad esempio “martedì mattina”, oppure scrivi “indifferente”.');
    }
    return propose(state, phone, { ...c.data, pref: prefOf(r) });
  }
  if (c.step === 'n_wait' && r.intent !== 'book' && r.intent !== 'move' && r.intent !== 'cancel') return say(state, phone, 'La tua richiesta è alle operatrici: ti scrivo appena una di loro la prende in carico.');

  // nessuna richiesta in corso
  if (r.intent === 'book') return startBook(state, phone, r);
  if (r.intent === 'move') return startMove(state, phone, r);
  if (r.intent === 'cancel') return startCancel(state, phone);
  const a = C.nextAppt(state, phone);
  if (r.intent === 'greet' || r.intent === 'yes') return say(state, phone, `Ciao ${cl.name}! ${a ? `Il tuo prossimo appuntamento è ${C.fmtWhen(a.date, a.start)} con ${opName(state, a.op)} (${sName(state, a.service)}). ` : ''}Posso prenotare, spostare o annullare un appuntamento: dimmi pure.`);
  if (++c.fails >= 2) { c.fails = 0; C.takeover(state, phone, 'system', 'richiesta non gestibile', 12); C.notice(state, cl.op, `${cl.name} ha scritto messaggi che l’assistente non sa gestire: “${text.slice(0, 80)}”. L’assistente è sospeso su questa conversazione per 12 ore, o finché non la restituisci.`); return say(state, phone, `Sono un assistente automatico e gestisco solo gli appuntamenti: per il resto ho avvisato ${opName(state, cl.op)}, che ti risponde appena può. Se ti serve prenotare, spostare o annullare, scrivimelo qui.`); }
  say(state, phone, 'Sono l’assistente automatico di LashLab: posso solo prenotare, spostare o annullare un appuntamento, e darti prezzi e indirizzo. Cosa ti serve?');
}
