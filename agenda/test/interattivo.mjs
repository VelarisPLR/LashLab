// Rev.02E — interazioni strutturate (pulsanti, liste, modulo): prove con archivio simulato e dati sintetici, senza AI.
// Prima: bash test/prepara-prove.sh   Poi: node test/interattivo.mjs
process.env.LASHLAB_AGG_MS ??= '0'; process.env.BLOB_READ_WRITE_TOKEN = 'solo-per-le-prove'; process.env.LASHLAB_DEMO = '1';
const fake = await import('@vercel/blob'); if (!fake.fault) { console.error('Serve l’archivio simulato: bash test/prepara-prove.sh'); process.exit(2); }
const { default: message } = await import('../api/message.js'); const { default: action } = await import('../api/action.js');
const C = await import('../lib/core.js'); const B = await import('../lib/bot.js'); const { setCode, setOpCode } = await import('../lib/http.js');
const A = 'admin-prova-1', J = 'jona-prova-1', PATH = 'lashlab/state.json', P1 = '+393330000001', P2 = '+393330000002', NEW = '+393471112233';
const stored = () => JSON.parse(fake.store.get(PATH).body), put = s => fake.store.set(PATH, { body: JSON.stringify(s), etag: '"' + Math.random() + '"', at: new Date() });
function fresh() { fake.reset(); const s = C.seed('2026-12-07'); s.appts = []; setCode(s, A); setOpCode(s, 'jona', J); put(s); }
async function call(fn, body, code = A) { const r = { setHeader() {}, end(s) { try { this.json = JSON.parse(s); } catch { this.text = s; } } }; await fn({ method: 'POST', url: '/', headers: { 'x-access': code }, body }, r); return r; }
let n = 0; const msg = (phone, x) => call(message, { phone, mid: 'wamid.int-' + (++n) + '-xxxx', ...(typeof x === 'string' ? { text: x } : x) });
const last = p => stored().chats[p].at(-1), ui = p => last(p).ui, item = (p, re) => ui(p).items.find(i => re.test(i.title));
let pass = 0, fail = 0; const ok = (c, name, got) => { c ? pass++ : fail++; console.log((c ? 'PASS' : 'FAIL') + ' | ' + name + (c || got === undefined ? '' : ' → ' + JSON.stringify(got).slice(0, 300))); };

console.log('== Prenotazione standard di una cliente abituale ==');
fresh(); await msg(P1, 'vorrei il solito giovedì pomeriggio');
let u = ui(P1); ok(u && u.type === 'list' && u.items.length === 5, 'la disponibilità arriva come lista: 3 orari + “Mostrami altri orari” + “Contatta operatrice”', u);
ok(u.items.slice(0, 3).every(i => /Refill Volume · 60 min · 45 € · Jona/.test(i.desc)), 'ogni orario mostra trattamento, durata, prezzo e operatrice', u.items[0]);
ok(u.items.every(i => /^u_[0-9a-f-]{36}$/.test(i.id)) && new Set(u.items.map(i => i.id)).size === 5, 'identificativi opachi e univoci (nessuna data o ora al loro interno)', u.items.map(i => i.id));
ok(u.items.every(i => i.title.length <= 24 && (!i.desc || i.desc.length <= 72)), 'titoli e descrizioni entro i limiti di WhatsApp (24 e 72 caratteri)');
ok(stored().appts.length === 0, 'mostrare le alternative non occupa alcun orario', stored().appts.length);
const firstId = u.items[0].id; await msg(P1, { sel: firstId });
let st = stored(); ok(st.appts.length === 1 && st.appts[0].status === 'booked' && /^Prenotato: Refill Volume/.test(last(P1).text) && /60 minuti, 45 €/.test(last(P1).text), 'la selezione prenota subito, senza seconda conferma; la conferma riporta trattamento, operatrice, durata e prezzo', last(P1).text);
ok(st.chats[P1].length === 4, 'quattro messaggi in tutto (richiesta, lista, selezione, conferma)', st.chats[P1].length);
ok(st.kpi.done === 1 && st.kpi.msgs === 4 && st.kpi.ai === 0, 'misure registrate: 1 prenotazione, 4 messaggi, 0 chiamate AI', st.kpi);
console.log('== Integrità delle selezioni ==');
await msg(P1, { sel: firstId }); st = stored(); ok(st.appts.length === 1 && st.chats[P1].length === 4, 'stessa selezione ripetuta: nessun effetto, nessun doppione', [st.appts.length, st.chats[P1].length]);
fresh(); await msg(P1, 'vorrei il solito giovedì pomeriggio'); const idP1 = ui(P1).items[0].id;
await msg(P2, { sel: idP1 }); st = stored(); ok(st.appts.length === 0 && /non è più valida/.test(last(P2).text), 'identificativo di un’altra cliente: rifiutato, nessuna prenotazione', last(P2).text);
await msg(P1, { sel: 'u_00000000-0000-4000-8000-000000000000' }); ok(stored().appts.length === 0 && /non è più valida/.test(last(P1).text), 'identificativo inventato: rifiutato');
let r = await call(message, { phone: P1, sel: '2026-12-10T15:00' }); ok(r.statusCode === 400, 'selezione con un valore in chiaro al posto dell’identificativo: respinta (400)', r.statusCode);
fresh(); await msg(P1, 'vorrei il solito giovedì pomeriggio'); { const s = stored(); s.convo[P1].ui.exp = Date.now() - 1000; put(s); }
const oldId = ui(P1).items[0].id; await msg(P1, { sel: oldId }); st = stored();
ok(st.appts.length === 0 && /scaduta/.test(last(P1).text) && ui(P1).type === 'list' && ui(P1).items[0].id !== oldId, 'proposta scaduta: nessuna prenotazione, arriva una lista aggiornata', last(P1).text);
fresh(); await msg(P1, 'vorrei il solito giovedì pomeriggio'); { const s = stored(), o = s.convo[P1].data.options[0]; C.book(s, { opId: 'jona', phone: P2, service: 're-vol', date: o.date, start: o.start }); put(s); }
await msg(P1, { sel: ui(P1).items[0].id }); st = stored();
ok(st.appts.filter(a => a.phone === P1).length === 0 && /appena stato occupato/.test(last(P1).text) && ui(P1).type === 'list' && C.validate(st).length === 0, 'orario occupato nel frattempo: nessuna doppia prenotazione, nuova lista', last(P1).text);
console.log('== Alternative, testo libero, intervento umano ==');
fresh(); await msg(P1, 'vorrei il solito giovedì pomeriggio'); const t1 = ui(P1).items.slice(0, 3).map(i => i.title);
await msg(P1, { sel: item(P1, /altri orari/).id }); const t2 = ui(P1).items.filter(i => / · \d\d:\d\d$/.test(i.title)).map(i => i.title);
ok(ui(P1).type === 'list' && t2.length > 0 && !t2.some(t => t1.includes(t)), '“Mostrami altri orari”: una nuova lista con orari diversi', [t1, t2]);
await msg(P1, 'la 1'); ok(stored().appts.length === 1 && /^Prenotato/.test(last(P1).text), 'il testo libero resta sempre utilizzabile (“la 1”)', last(P1).text);
fresh(); await msg(P1, 'vorrei il solito giovedì pomeriggio'); await msg(P1, { sel: item(P1, /operatrice/).id }); st = stored();
ok(C.isTaken(st, P1) && st.appts.length === 0 && st.notices.some(x => /chiede di parlare/.test(x.text)), '“Contatta operatrice”: conversazione passata all’operatrice, assistente fermo');
const cnt = st.chats[P1].length; await msg(P1, 'ci sei?'); ok(stored().chats[P1].filter(m => m.who === 'bot').length === st.chats[P1].filter(m => m.who === 'bot').length, 'dopo il passaggio l’assistente non risponde più', cnt);
console.log('== Trattamento, fascia, promemoria, annullamento ==');
fresh(); await msg(P1, 'vorrei prenotare'); await msg(P1, 'extension');
ok(ui(P1).type === 'buttons' && ui(P1).items.length <= 3, 'scelta del trattamento con pulsanti', ui(P1));
await msg(P1, { sel: item(P1, /Refill/).id }); if (ui(P1) && ui(P1).type === 'buttons' && item(P1, /Volume/)) await msg(P1, { sel: item(P1, /Volume/).id });
ok(ui(P1) && ui(P1).type === 'buttons' && !!item(P1, /Mattina/) && !!item(P1, /Pomeriggio/), 'preferenza mattina o pomeriggio con pulsanti', last(P1));
await msg(P1, { sel: item(P1, /Pomeriggio/).id }); ok(ui(P1).type === 'list' && stored().convo[P1].data.options.every(o => o.start >= 13 * 60), 'dopo “Pomeriggio” arrivano solo orari del pomeriggio', stored().convo[P1].data.options);
fresh(); { const s = stored(); const a = C.book(s, { opId: 'jona', phone: P1, service: 're-vol', date: '2026-12-08', start: 600 }); B.sendReminder(s, a); put(s); }
ok(ui(P1).type === 'buttons' && ui(P1).items.map(i => i.title).join() === 'Confermo,Sposta,Annulla' && last(P1).tpl === true, 'promemoria con pulsanti; fuori dalla finestra di 24 ore è segnato come modello approvato', last(P1));
await msg(P1, { sel: item(P1, /Confermo/).id }); ok(stored().appts[0].status === 'confirmed', '“Confermo”: appuntamento confermato', stored().appts[0].status);
fresh(); { const s = stored(); const a = C.book(s, { opId: 'jona', phone: P1, service: 're-vol', date: '2026-12-08', start: 600 }); B.sendReminder(s, a); put(s); }
await msg(P1, { sel: item(P1, /Annulla/).id }); ok(C.isActive(stored().appts[0]) && ui(P1).type === 'buttons' && !!item(P1, /Sì, annulla/), '“Annulla”: chiede conferma esplicita, l’appuntamento resta', last(P1).text);
await msg(P1, { sel: item(P1, /Sì, annulla/).id }); ok(!C.isActive(stored().appts[0]), '“Sì, annulla”: appuntamento annullato', stored().appts[0].status);
fresh(); { const s = stored(); const a = C.book(s, { opId: 'jona', phone: P1, service: 're-vol', date: '2026-12-08', start: 600 }); B.startOpMove(s, a); put(s); }
ok(ui(P1).type === 'list', 'spostamento proposto dall’operatrice: gli orari arrivano come lista', ui(P1));
await msg(P1, { sel: ui(P1).items[0].id }); st = stored(); ok(/^Fatto:/.test(last(P1).text) && st.appts.length === 1 && C.isActive(st.appts[0]), 'accettazione dello spostamento con un tocco', last(P1).text);
console.log('== Nuova cliente: modulo ==');
fresh(); await msg(NEW, 'buongiorno, vorrei informazioni'); const f = ui(NEW);
ok(f && f.type === 'flow' && f.fields.length === 3 && /^f_/.test(f.id), 'alla nuova cliente arriva il modulo di registrazione', f);
await msg(NEW, { flow: { id: f.id, data: { name: 'Federica Bianchi', service: 'inventato', band: 'am' } } }); st = stored();
ok(st.requests.length === 0 && ui(NEW).type === 'flow', 'modulo con trattamento inesistente: rifiutato e riproposto', last(NEW).text);
const f2 = ui(NEW); await msg(NEW, { flow: { id: f2.id, data: { name: 'Federica Bianchi', service: 'pa-oto', band: 'am' } } }); st = stored();
ok(st.requests.length === 1 && st.requests[0].name === 'Federica Bianchi' && st.requests[0].service === 'pa-oto' && st.requests[0].pref.band === 'am', 'modulo valido: richiesta alle operatrici con nome, trattamento e preferenza', st.requests[0]);
await msg(NEW, { flow: { id: f2.id, data: { name: 'Federica Bianchi', service: 'pa-oto', band: 'am' } } }); ok(stored().requests.length === 1, 'modulo inviato due volte: una sola richiesta');
await msg(P1, { flow: { id: f2.id, data: { name: 'X Y', service: 'pa-oto', band: 'am' } } }); ok(stored().requests.length === 1, 'modulo usato da un altro numero: rifiutato');
console.log('== Senza AI ==');
ok(Object.values(stored().chats).flat().length > 0 && stored().kpi.ai === 0 && !stored().aiStatus, 'nessuna selezione ha generato chiamate AI', stored().kpi);
console.log(`\n${pass} superati, ${fail} falliti`); process.exit(fail ? 1 : 0);
