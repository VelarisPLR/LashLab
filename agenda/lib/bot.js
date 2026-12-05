// Conversazione: riceve un messaggio, capisce la richiesta e risponde usando il motore.
import * as C from './core.js';
import { parseRules, parseAI, hasInfo, asName, aiLast } from './nlu.js';

const ADDRESS = 'Via Bruno Corti 13, Villanuova sul Clisi (BS)';
const H24 = 24 * 3600000;
const say = (state, phone, text, who = 'bot', ui) => {
  const m = { who, text, at: state.clock || new Date().toISOString() }, li = state.lastIn = state.lastIn || {}, now = Date.now();
  if (who === 'cli') li[phone] = now;
  else if (!li[phone] || now - li[phone] > H24) m.tpl = true;   // fuori dalla finestra di 24 ore WhatsApp accetta solo un modello approvato
  if (ui) m.ui = ui;
  const j = (state.journeys || {})[phone]; if (j) j.m++;
  (state.chats[phone] = state.chats[phone] || []).push(m);
};
// ---------- interazioni strutturate (Rev.02E): pulsanti, liste e moduli con identificativi opachi ----------
// Il significato di ogni identificativo resta sul server (nella conversazione), con una scadenza: dal telefono arriva solo l'identificativo.
const cut = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
const PROPOSAL_MS = () => (Number(process.env.LASHLAB_PROPOSAL_MIN) || 120) * 60000;
function mkUI(state, phone, type, opts, { button = 'Scegli', ttl = H24 } = {}) {
  const c = convo(state, phone), acts = {};
  const items = opts.map(o => { const id = C.uid('u'); acts[id] = { r: o.r || {}, text: o.text || o.title }; return { id, title: cut(o.title, type === 'list' ? 24 : 20), ...(o.desc ? { desc: cut(o.desc, 72) } : {}) }; });
  c.ui = { exp: Date.now() + ttl, acts };
  return type === 'list' ? { type, button, items } : { type, items };
}
function mkFlow(state, phone) {
  const c = convo(state, phone), id = C.uid('f'); c.ui = { exp: Date.now() + H24, acts: { [id]: { flow: 'reg' } } };
  return { type: 'flow', id, cta: 'Compila il modulo', title: 'Nuova cliente', fields: [
    { k: 'name', label: 'Nome e cognome', type: 'text' },
    { k: 'service', label: 'Trattamento', type: 'select', options: state.services.map(x => ({ v: x.id, label: x.name })) },
    { k: 'band', label: 'Quando preferisci', type: 'select', options: [{ v: 'am', label: 'Mattina' }, { v: 'pm', label: 'Pomeriggio' }, { v: 'any', label: 'Indifferente' }] }] };
}
const HUMAN = { title: 'Contatta operatrice', r: { intent: 'human' } };
const BANDS = [{ title: 'Mattina', r: { band: 'am' } }, { title: 'Pomeriggio', r: { band: 'pm' } }, { title: 'Indifferente', r: {}, text: 'indifferente' }];
const WD3 = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'], MO3 = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const shortWhen = (date, start) => { const t = new Date(date + 'T00:00:00Z'); return `${WD3[t.getUTCDay()]} ${t.getUTCDate()} ${MO3[t.getUTCMonth()]} · ${C.fmtTime(start)}`; };
const detail = (state, service, op) => { const v = C.svc(state, service); return `${v.name} · ${v.min} min${v.price ? ` · ${v.price} €` : ''} · ${opName(state, op)}`; };
// ---------- misure (KPI): un "percorso" va dalla richiesta di prenotazione al suo esito ----------
const K = state => (state.kpi = state.kpi || { started: 0, done: 0, human: 0, abandoned: 0, requests: 0, msgs: 0, ai: 0, ms: 0, sel: 0, expired: 0, invalid: 0 });
function jStart(state, phone) {
  const js = state.journeys = state.journeys || {}, k = K(state), now = Date.now(), t = state._turn || {};
  for (const p of Object.keys(js)) if (now - js[p].t0 > 6 * 3600000) { delete js[p]; k.abandoned++; }
  if (js[phone]) return; js[phone] = { t0: now, m: t.phone === phone ? t.in || 0 : 0, ai: t.phone === phone ? t.ai || 0 : 0 }; k.started++;
}
function jEnd(state, phone, how) {
  const j = (state.journeys || {})[phone]; if (!j) return; const k = K(state); delete state.journeys[phone];
  if (how === 'done') { k.done++; k.msgs += j.m; k.ai += j.ai; k.ms += Date.now() - j.t0; } else k[how]++;
}
export function kpi(state) {
  const k = K(state), d = k.done || 0, r1 = x => Math.round(x * 10) / 10, pc = x => (k.started ? Math.round(1000 * x / k.started) / 10 : null);
  const ai = Number(process.env.LASHLAB_AI_COST_EUR), open = Object.keys(state.journeys || {}).length;
  return { percorsi_avviati: k.started, prenotazioni_completate: d, in_corso: open, richieste_nuove_clienti: k.requests, messaggi_medi: d ? r1(k.msgs / d) : null, chiamate_ai_medie: d ? r1(k.ai / d) : null, secondi_medi: d ? r1(k.ms / d / 1000) : null,
    completate_pct: pc(d), intervento_umano_pct: pc(k.human), abbandono_pct: pc(k.abandoned), selezioni: k.sel, proposte_scadute: k.expired, selezioni_non_valide: k.invalid,
    costo_medio_eur: d && Number.isFinite(ai) ? Math.round(1000 * ai * k.ai / d) / 1000 : null };
}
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
  if (state._turn) state._turn.ai = (state._turn.ai || 0) + 1;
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
    if (!d.kind) return { text: 'Per le extension ciglia: è una prima applicazione o un refill?', type: 'buttons', opts: [{ title: 'Prima applicazione', r: { cat: 'ext', kind: 'pa' } }, { title: 'Refill', r: { cat: 'ext', kind: 're' } }] };
    return { text: 'Che effetto: One to One, Volume o Special?', type: 'buttons', opts: [{ title: 'One to One', r: { cat: 'ext', type: 'oto' } }, { title: 'Volume', r: { cat: 'ext', type: 'vol' } }, { title: 'Special', r: { cat: 'ext', type: 'spe' } }] };
  }
  const row = id => { const v = C.svc(state, id); return { title: v.name, desc: `${v.min} min${v.price ? ` · ${v.price} €` : ''}`, r: { service: id, intent: 'book' } }; };
  if (d.cat === 'brow') return { text: 'Per le sopracciglia: laminazione, progettazione con henné o refill henné?', type: 'list', opts: allowed.filter(id => C.svc(state, id).cat === 'brow').map(row) };
  const names = [...new Set(allowed.map(id => C.svc(state, id)).map(s => s.cat === 'ext' ? 'extension ciglia (prima applicazione o refill)' : s.name.toLowerCase()))];
  const opts = []; if (allowed.some(id => C.svc(state, id).cat === 'ext')) opts.push({ title: 'Extension ciglia', desc: 'Prima applicazione o refill', r: { cat: 'ext', intent: 'book' } });
  allowed.filter(id => C.svc(state, id).cat !== 'ext').forEach(id => opts.push(row(id)));
  return { text: `Che trattamento desideri? Qui puoi prenotare: ${names.join(', ')}.`, type: 'list', opts: [...opts, HUMAN] };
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
  const ui = mkUI(state, phone, 'list', [...part.map((o, i) => ({ title: shortWhen(o.date, o.start), desc: detail(state, d.service, d.op), r: { choice: i + 1 }, text: C.fmtWhen(o.date, o.start) })), { title: 'Mostrami altri orari', r: { intent: 'none' } }, HUMAN], { button: 'Scegli orario', ttl: PROPOSAL_MS() });
  // gli orari restano leggibili nel testo (si vedono senza aprire la lista e valgono come risposta scritta: “la 2”)
  say(state, phone, `${intro}\n${part.map((o, i) => `${i + 1}) ${C.fmtWhen(o.date, o.start)}`).join('\n')}\nScegli dalla lista, oppure scrivimi un altro giorno o orario.`, 'bot', ui);
}
function giveUp(state, phone) {
  const d = convo(state, phone).data, o = opName(state, d.op), cl = who(state, phone);
  const tail = d.kind === 'move' ? ' Intanto il tuo appuntamento resta confermato.' : d.kind === 'opmove' ? ' L’appuntamento resta in sospeso finché non ne confermi uno.' : '';
  say(state, phone, `Non ho altri orari liberi nelle prossime settimane. Avviso ${o}: ti propone lei nuove date.${tail}`);
  C.notice(state, d.op, `${cl ? cl.name : phone}: nessun orario accettato per ${sName(state, d.service)}. Va ricontattata.`);
  if (d.kind === 'opmove') C.bumpFlex(state, phone, -1);
  jEnd(state, phone, 'human'); reset(state, phone);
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
    jEnd(state, phone, 'done'); return reset(state, phone);
  }
  if (d.kind === 'book') {
    C.book(state, { opId: d.op, phone, service: d.service, date: o.date, start: o.start }); C.learnBooking(state, phone, d.service, o.start);
    { const v = C.svc(state, d.service); say(state, phone, `Prenotato: ${v.name}\n${C.fmtWhen(o.date, o.start)} con ${on}, in ${ADDRESS}.\nDurata ${v.min} minuti${v.price ? `, ${v.price} €` : ''}. Ti scrivo il giorno prima per ricordartelo.`); }
    jEnd(state, phone, 'done');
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
  jStart(state, phone);
  const ask = resolveService(state, r, d, mine, cl);
  d.pref = { ...(d.pref || {}), ...prefOf(r) };
  if (ask) { c.step = 'svc'; c.data = d; return say(state, phone, ask.text, 'bot', mkUI(state, phone, ask.type, ask.opts)); }
  if (!mine.includes(d.service)) {              // il trattamento lo fa un'altra operatrice: decide chi lo prende
    C.addRequest(state, { phone, name: cl.name, service: d.service, pref: d.pref });
    say(state, phone, `${sName(state, d.service)} non è tra i trattamenti di ${opName(state, cl.op)}. Passo la richiesta alle operatrici e ti riscrivo appena una di loro la prende in carico.`);
    c.step = 'n_wait'; c.data = {}; jEnd(state, phone, 'requests'); return;
  }
  d.op = cl.op; d.min = C.svc(state, d.service).min; d.kind = 'book';
  if (!Object.keys(d.pref).length && !d.asked) { d.asked = true; c.step = 'pref'; c.data = d; return say(state, phone, `${sName(state, d.service)} con ${opName(state, cl.op)}. Quando preferisci? Dimmi giorno e fascia, ad esempio “giovedì pomeriggio” o “sabato dopo le 10”.`, 'bot', mkUI(state, phone, 'buttons', BANDS)); }
  propose(state, phone, d);
}
function startMove(state, phone, r) {
  const a = C.nextAppt(state, phone), c = convo(state, phone);
  if (!a) return say(state, phone, 'Non trovo appuntamenti a tuo nome nei prossimi giorni. Vuoi prenotarne uno?');
  const d = { kind: a.status === 'move' ? 'opmove' : 'move', op: a.op, service: a.service, min: a.min, apptId: a.id, pref: prefOf(r) };
  if (!Object.keys(d.pref).length) { c.step = 'pref'; c.data = d; return say(state, phone, `Hai ${sName(state, a.service)} ${C.fmtWhen(a.date, a.start)} con ${opName(state, a.op)}. A quando lo spostiamo? Dimmi giorno e fascia.`, 'bot', mkUI(state, phone, 'buttons', BANDS)); }
  propose(state, phone, d);
}
function startCancel(state, phone) {
  const a = C.nextAppt(state, phone), c = convo(state, phone);
  if (!a) return say(state, phone, 'Non trovo appuntamenti a tuo nome nei prossimi giorni.');
  c.step = 'cancel?'; c.data = { apptId: a.id };
  say(state, phone, `Vuoi annullare ${sName(state, a.service)} di ${C.fmtWhen(a.date, a.start)} con ${opName(state, a.op)}? Rispondi sì o no.`, 'bot', mkUI(state, phone, 'buttons', [{ title: 'Sì, annulla', r: { intent: 'yes' } }, { title: 'No, lo tengo', r: { intent: 'keep' } }, { title: 'Spostalo', r: { intent: 'move' } }]));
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
  if (first) jStart(state, phone);
  const ask = resolveService(state, r, d, state.services.map(s => s.id));
  const hello = first ? 'Ciao, benvenuta da LashLab! Sono l’assistente del centro. ' : '';
  if (ask) { c.step = 'n_svc'; return say(state, phone, hello + ask.text, 'bot', mkFlow(state, phone)); }
  if (!d.name) { c.step = 'n_name'; return say(state, phone, hello + 'Come ti chiami?', 'bot', mkFlow(state, phone)); }
  if (!Object.keys(d.pref).length && !d.anyTime) { c.step = 'n_pref'; return say(state, phone, `${hello}Piacere ${d.name}! Quando preferiresti venire? Dimmi giorno e fascia, oppure “indifferente”.`, 'bot', mkUI(state, phone, 'buttons', BANDS)); }
  C.addRequest(state, { phone, name: d.name, service: d.service, pref: d.pref });
  say(state, phone, `${hello}Grazie ${d.name}. Ho passato la richiesta alle operatrici per ${sName(state, d.service)}: ti scrivo appena una di loro ti prende in carico.`);
  c.step = 'n_wait'; c.data = {}; jEnd(state, phone, 'requests');
}

// ---------- messaggi avviati dal sistema ----------
export function onTaken(state, req) {
  const cl = who(state, req.phone); reset(state, req.phone);
  say(state, req.phone, `Ciao ${cl.name}, ti seguirà ${opName(state, req.op)}.`); jStart(state, req.phone);
  propose(state, req.phone, { kind: 'book', op: req.op, service: req.service, min: C.svc(state, req.service).min, pref: req.pref || {} });
}
// Se la cliente è a metà di un'altra richiesta (sta scegliendo un orario, per esempio) il promemoria aspetta il giro successivo.
const busyTalking = c => c.step !== 'idle' && c.step !== 'reminder';
export function sendReminder(state, a) {
  const cl = who(state, a.phone), c = convo(state, a.phone);
  if (busyTalking(c) || C.isTaken(state, a.phone) || C.modeOf(state, a.op) === 'manual') return false;   // nessun messaggio automatico se la conversazione o l'operatrice sono in gestione manuale
  a.reminded = true; c.step = 'reminder'; c.data = { apptId: a.id };
  say(state, a.phone, `Ciao ${cl.name}, ti ricordo l’appuntamento di domani, ${C.fmtWhen(a.date, a.start)}, con ${opName(state, a.op)} (${sName(state, a.service)}).\nConfermi? Puoi anche chiedermi di spostarlo o annullarlo.`, 'bot', mkUI(state, a.phone, 'buttons', [{ title: 'Confermo', r: { intent: 'yes' } }, { title: 'Sposta', r: { intent: 'move' } }, { title: 'Annulla', r: { intent: 'cancel' } }]));
}
export function sendSecondReminder(state, a) {
  const cl = who(state, a.phone), c = convo(state, a.phone);
  if (busyTalking(c)) return false;
  a.reminded2 = true; c.step = 'reminder'; c.data = { apptId: a.id, today: true };
  say(state, a.phone, `Ciao ${cl.name}, ti aspettiamo oggi alle ${C.fmtTime(a.start)} con ${opName(state, a.op)} (${sName(state, a.service)}). Mi confermi che ci sei?`, 'bot', mkUI(state, a.phone, 'buttons', [{ title: 'Ci sono', r: { intent: 'yes' } }, { title: 'Sposta', r: { intent: 'move' } }, { title: 'Annulla', r: { intent: 'cancel' } }]));
}
export function startOpMove(state, a) {
  const cl = who(state, a.phone);
  say(state, a.phone, `Ciao ${cl.name}, ${opName(state, a.op)} ha dovuto modificare i suoi orari: l’appuntamento di ${C.fmtWhen(a.date, a.start)} (${sName(state, a.service)}) va spostato. Ci scusiamo per il disagio.`);
  propose(state, a.phone, { kind: 'opmove', op: a.op, service: a.service, min: a.min, apptId: a.id, pref: { date: a.date, time: a.start } }, 'Gli orari liberi più vicini sono:');
}
export function opBooked(state, a) {
  const cl = who(state, a.phone); reset(state, a.phone);
  say(state, a.phone, `Ciao ${cl.name}, ${opName(state, a.op)} ha fissato per te un appuntamento: ${C.fmtWhen(a.date, a.start)} (${sName(state, a.service)}). Se non va bene, scrivimi qui e lo spostiamo.`, 'bot', mkUI(state, a.phone, 'buttons', [{ title: 'Va bene', r: { intent: 'keep' } }, { title: 'Sposta', r: { intent: 'move' } }]));
}
export function opMoved(state, a, old) {
  const cl = who(state, a.phone); reset(state, a.phone);
  say(state, a.phone, `Ciao ${cl.name}, ${opName(state, a.op)} ha spostato il tuo appuntamento (${sName(state, a.service)}) da ${C.fmtWhen(old.date, old.start)} a ${C.fmtWhen(a.date, a.start)}. Se non va bene, scrivimi qui e troviamo un altro orario.`, 'bot', mkUI(state, a.phone, 'buttons', [{ title: 'Va bene', r: { intent: 'keep' } }, { title: 'Sposta', r: { intent: 'move' } }]));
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
  const list = parts && parts.length ? parts : [text];
  state._turn = { phone, in: list.length, ai: 0 };
  try {
    // più messaggi ravvicinati della stessa cliente: restano distinti nella chat, ma si capiscono e si rispondono insieme
    list.forEach(p => say(state, phone, p, 'cli'));
    const had = (state.journeys || {})[phone], r = await understand(state, phone, text, auth);
    if (had) had.ai += state._turn.ai;
    return route(state, phone, r, text);
  } finally { delete state._turn; }
}
// Selezione di un pulsante o di una riga di lista: nessuna chiamata AI. Dal telefono arriva solo l'identificativo;
// cliente, stato della conversazione, scadenza e disponibilità si verificano qui.
export function select(state, phone, id) {
  phone = C.normPhone(phone) || String(phone); id = String(id);
  const done = (state.uiDone = state.uiDone || {}), mine = done[phone] = done[phone] || [], k = K(state);
  if (mine.includes(id)) return { replayed: true };                       // stesso tocco ripetuto: già eseguito, non si rifà nulla
  const c = convo(state, phone), ui = c.ui, act = ui && Object.prototype.hasOwnProperty.call(ui.acts, id) ? ui.acts[id] : null;
  if (!act || act.flow) { k.invalid++; say(state, phone, 'Quella scelta non è più valida. Scrivimi pure cosa ti serve.'); return { invalid: true }; }
  if (Date.now() > ui.exp) {
    k.expired++; delete c.ui;
    if (c.step === 'pick') { propose(state, phone, c.data, 'La proposta era scaduta. Ecco gli orari aggiornati:'); return { expired: true }; }
    reset(state, phone); say(state, phone, 'Quella richiesta è scaduta. Scrivimi pure cosa ti serve.'); return { expired: true };
  }
  mine.push(id); if (mine.length > 20) mine.shift(); delete c.ui; k.sel++;
  state._turn = { phone, in: 1, ai: 0 };
  try { say(state, phone, act.text, 'cli'); route(state, phone, { ...parseRules('', C.now(state).date), ...act.r }, act.text); } finally { delete state._turn; }
  return { ok: true };
}
// Modulo (WhatsApp Flow) della nuova cliente: i dati sono verificati qui, non ci si fida di ciò che arriva dal telefono.
export function flowSubmit(state, phone, f) {
  phone = C.normPhone(phone) || String(phone); f = f && typeof f === 'object' ? f : {};
  const done = (state.uiDone = state.uiDone || {}), mine = done[phone] = done[phone] || [], k = K(state), id = String(f.id || '');
  if (mine.includes(id)) return { replayed: true };
  const c = convo(state, phone), ui = c.ui, act = ui && Object.prototype.hasOwnProperty.call(ui.acts, id) ? ui.acts[id] : null;
  if (!act || !act.flow || Date.now() > ui.exp || who(state, phone)) { k.invalid++; say(state, phone, 'Quel modulo non è più valido. Scrivimi pure cosa ti serve.'); return { invalid: true }; }
  const d = f.data && typeof f.data === 'object' ? f.data : {}, name = asName(String(d.name || '').slice(0, 60)), svc = state.services.find(x => x.id === d.service), band = ['am', 'pm', 'any'].includes(d.band) ? d.band : null;
  if (!name || !svc || !band) { k.invalid++; say(state, phone, 'Nel modulo manca qualcosa: servono nome, trattamento e preferenza.', 'bot', mkFlow(state, phone)); return { invalid: true }; }
  mine.push(id); if (mine.length > 20) mine.shift(); delete c.ui; k.sel++;
  say(state, phone, `Modulo inviato: ${name}, ${svc.name}, ${band === 'am' ? 'mattina' : band === 'pm' ? 'pomeriggio' : 'indifferente'}`, 'cli');
  if (C.isTaken(state, phone)) { C.takeover(state, phone); return { ok: true }; }
  C.addRequest(state, { phone, name, service: svc.id, pref: band === 'any' ? {} : { band } });
  say(state, phone, `Grazie ${name}. Ho passato la richiesta alle operatrici per ${svc.name}: ti scrivo appena una di loro ti prende in carico.`);
  c.step = 'n_wait'; c.data = {}; jEnd(state, phone, 'requests');
  return { ok: true };
}
function route(state, phone, r, text) {
  const c = convo(state, phone), cl = who(state, phone);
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
    C.takeover(state, phone, 'client', 'richiesta della cliente'); jEnd(state, phone, 'human'); reset(state, phone);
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
    if (++c.fails >= 2) { C.notice(state, d.op, `${cl.name} non riesce a scegliere un orario per ${sName(state, d.service)}: va ricontattata.`); jEnd(state, phone, 'human'); reset(state, phone); return say(state, phone, `Ti faccio rispondere direttamente da ${opName(state, d.op)}.`); }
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
