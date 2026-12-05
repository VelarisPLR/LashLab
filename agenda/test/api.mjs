// Prove delle API e delle regole Rev.02: node test/api.mjs
// Chiamano direttamente le funzioni (senza rete) sull'archivio in memoria, con dati sintetici.
process.env.LASHLAB_AGG_MS ??= '0';   // nelle prove l'attesa di aggregazione è azzerata, salvo dove è lei l'oggetto della prova
import action from '../api/action.js'; import stateApi from '../api/state.js'; import message from '../api/message.js';
import * as C from '../lib/core.js'; import * as P from '../lib/push.js';
let pass = 0, fail = 0;
const ok = (cond, name, got) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${cond ? '' : ' | ottenuto ' + JSON.stringify(got)}`); };
async function call(fn, body, code) { const r = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(s) { try { this.json = JSON.parse(s); } catch { this.text = s; } } }; await fn({ method: body ? 'POST' : 'GET', url: '/', headers: code ? { 'x-access': code } : {}, body }, r); return r; }
const A = 'admin-prova-1', J = 'jona-prova-1', E = 'erodita-prova-1';
const act = (b, code = J) => call(action, b, code), st = async (code = A) => (await call(stateApi, null, code)).json;

await act({ type: 'setcode', code: A }, null); await act({ type: 'setopcode', op: 'jona', code: J }, A); await act({ type: 'setopcode', op: 'erodita', code: E }, A);
let s = await st(); const today = s.now.date, day = n => C.addDays(today, n);
// un giorno feriale futuro in cui Jona lavora e non ha appuntamenti
const free = (() => { for (let i = 8; i < 40; i++) { const d = day(i); if ((s.avail.jona[d] || []).length === 2 && !s.appts.some(a => a.date === d)) return d; } })();
const sunday = (() => { for (let i = 8; i < 20; i++) if (C.weekday(day(i)) === 0) return day(i); })();
const chiara = '+393330000001', silvia = '+393330000003';

console.log('\n== Codici di risposta: nessun falso successo ==');
let r = await act({ type: 'boh' }, A); ok(r.statusCode === 400, 'azione sconosciuta (amministratore) → 400', r.statusCode);
r = await act({ type: 'boh' }); ok(r.statusCode === 403, 'azione sconosciuta (operatrice) → 403', r.statusCode);
r = await act('non un oggetto', A); ok(r.statusCode === 400, 'corpo della richiesta non valido → 400', r.statusCode);
r = await act({ type: 'take', req: 'inesistente' }); ok(r.statusCode === 404, 'richiesta inesistente → 404', r.statusCode);
r = await act({ type: 'half', date: 'bad', half: 'am', on: true }); ok(r.statusCode === 400, 'fascia su data non valida → 400', r.statusCode);
r = await act({ type: 'half', date: '2026-02-31', half: 'am', on: true }); ok(r.statusCode === 400, 'fascia su 31 febbraio → 400', r.statusCode);
r = await act({ type: 'block', date: free, start: 601 }); ok(r.statusCode === 400, 'blocco su orario non allineato → 400', r.statusCode);
r = await act({ type: 'cancel', appt: 'inesistente' }); ok(r.statusCode === 403 || r.statusCode === 404, 'annullamento di appuntamento inesistente → errore', r.statusCode);
r = await act({ type: 'client', phone: '+393339999999', patch: { flex: 5 } }); ok(r.statusCode === 403 || r.statusCode === 404, 'scheda di cliente inesistente → errore', r.statusCode);
r = await act({ type: 'import', rows: [] }); ok(r.statusCode === 400, 'elenco vuoto → 400', r.statusCode);
r = await act({ type: 'import', rows: [{ name: 'Senza Numero', phone: 'abc' }] }); ok(r.statusCode === 400, 'elenco senza righe valide → 400', r.statusCode);

console.log('\n== Date, orari, orizzonte ==');
const add = (o, code = J) => act({ type: 'addappt', phone: chiara, service: 're-vol', date: free, start: 600, ...o }, code);
r = await add({ date: '2026-12-99' }); ok(r.statusCode === 400 && r.json.code === 'invalid', 'data inesistente → 400', [r.statusCode, r.json]);
r = await add({ date: '2027-02-30' }); ok(r.statusCode === 400, '30 febbraio → 400', r.statusCode);
r = await add({ date: day(-1) }); ok(r.statusCode === 400 && r.json.code === 'past', 'giorno passato → 400', [r.statusCode, r.json.code]);
r = await add({ date: day(61) }); ok(r.statusCode === 400 && r.json.code === 'horizon', 'oltre 60 giorni → 400', [r.statusCode, r.json.code]);
r = await add({ start: 1430 }); ok(r.statusCode === 400, 'oltre la mezzanotte → 400', r.statusCode);
r = await add({ start: '600' }); ok(r.statusCode === 400, 'orario come testo → 400', r.statusCode);

console.log('\n== Eccezioni esplicite e tracciate ==');
r = await add({ date: sunday }); ok(r.statusCode === 409 && r.json.code === 'outside', 'fuori orario senza conferma → 409 outside', [r.statusCode, r.json.code]);
r = await add({ date: sunday, allowOutside: true }); ok(r.statusCode === 200 && r.json.notices.some(n => /Eccezione/.test(n.text)), 'fuori orario con conferma → 200 e annotazione negli avvisi', r.statusCode);
r = await act({ type: 'block', date: free, start: 600 }); ok(r.statusCode === 200, 'blocco di una mezz’ora libera → 200', r.statusCode);
r = await add({}); ok(r.statusCode === 409 && r.json.code === 'blocked', 'appuntamento sopra un blocco → 409 blocked', [r.statusCode, r.json.code]);
r = await add({ allowOutside: true }); ok(r.statusCode === 409 && r.json.code === 'blocked', 'il blocco non si scavalca con l’eccezione del fuori orario', [r.statusCode, r.json.code]);
r = await act({ type: 'block', date: free, start: 600 }); r = await add({}); ok(r.statusCode === 200, 'tolto il blocco, lo stesso appuntamento → 200', r.statusCode);
r = await add({}); ok(r.statusCode === 409 && r.json.code === 'overlap', 'stesso orario una seconda volta → 409 overlap', [r.statusCode, r.json.code]);
r = await act({ type: 'block', date: free, start: 600 }); ok(r.statusCode === 400, 'blocco sopra un appuntamento → 400', r.statusCode);

console.log('\n== Telefoni E.164 e anagrafiche ==');
s = await st(J); const nBefore = Object.keys(s.clients).length;
for (const f of ['+39 333 000 0001', '0039 333 000 0001', '333 000 0001', '3330000001', '+39-333-000-0001']) { r = await add({ phone: f, start: 660 + 60 * ['+39 333 000 0001', '0039 333 000 0001', '333 000 0001', '3330000001', '+39-333-000-0001'].indexOf(f) }); }
s = await st(J); ok(Object.keys(s.clients).length === nBefore, 'cinque scritture dello stesso numero → nessuna nuova anagrafica', [nBefore, Object.keys(s.clients).length]);
r = await add({ phone: '12', name: 'Corta', start: 540 }); ok(r.statusCode === 400 && r.json.code === 'phone', 'numero troppo corto → 400', [r.statusCode, r.json.code]);
r = await add({ phone: '+39 333 abc', name: 'Lettere', start: 540 }); ok(r.statusCode === 400, 'numero con lettere → 400', r.statusCode);
s = await st(J); ok(!Object.values(s.clients).some(c => c.name === 'Corta' || c.name === 'Lettere'), 'un appuntamento rifiutato non lascia una cliente nuova nell’elenco', null);
r = await add({ phone: '340 555 6677', name: 'Lucia', start: 540 }); s = await st(J); ok(r.statusCode === 200 && s.clients['+393405556677'] && s.clients['+393405556677'].name === 'Lucia', 'cliente nuova salvata in formato +39…', r.statusCode);
r = await call(message, { phone: 'non-un-numero', text: 'ciao' }, A); ok(r.statusCode === 400, 'messaggio da un numero non valido → 400', r.statusCode);

console.log('\n== Abilitazioni e titolarità ==');
s = await st();
await call(message, { phone: '+39 347 111 0001', text: 'Buongiorno, vorrei il microneedling, mi chiamo Dora' }, A);
await call(message, { phone: '+39 347 111 0001', text: 'giovedì mattina' }, A);
s = await st(); let rq = s.requests.find(x => x.service === 'micro' && x.status === 'open');
ok(!!rq, 'richiesta di microneedling da un numero nuovo creata', s.requests.map(x => [x.service, x.status]));
if (rq) { r = await act({ type: 'take', req: rq.id }, E); ok(r.statusCode === 403, 'Erodita (non abilitata) prende il microneedling → 403', r.statusCode);
  r = await act({ type: 'take', req: rq.id }, J); ok(r.statusCode === 200, 'Jona (abilitata) lo prende → 200', r.statusCode);
  r = await act({ type: 'take', req: rq.id }, J); ok(r.statusCode === 409, 'presa in carico una seconda volta → 409', r.statusCode); }
r = await act({ type: 'addappt', phone: silvia, service: 're-oto', date: free, start: 900 }); ok(r.statusCode === 400 && r.json.code === 'owner', 'Jona fissa a mano una cliente di Erodita → 400', [r.statusCode, r.json.code]);
r = await act({ type: 'addappt', phone: chiara, service: 'micro', date: free, start: 900 }, E); ok(r.statusCode === 400, 'Erodita fissa un trattamento che non svolge → 400', r.statusCode);
r = await act({ type: 'setopcode', op: 'jona', code: A }, A); ok(r.statusCode === 409, 'codice operatrice uguale al codice principale → 409', r.statusCode);
r = await act({ type: 'setopcode', op: 'jona', code: E }, A); ok(r.statusCode === 409, 'codice operatrice uguale a quello di un’altra → 409', r.statusCode);

console.log('\n== Stati dell’appuntamento ==');
s = await st(J); const fut = s.appts.find(a => a.date === free && a.start === 600);
r = await act({ type: 'noshow', appt: fut.id }); ok(r.statusCode === 409, 'mancata presenza prima dell’orario → 409', r.statusCode);
r = await act({ type: 'cancel', appt: fut.id }); ok(r.statusCode === 200, 'annullamento → 200', r.statusCode);
r = await act({ type: 'cancel', appt: fut.id }); ok(r.statusCode === 409, 'annullamento ripetuto → 409', r.statusCode);
r = await act({ type: 'moveappt', appt: fut.id, date: free, start: 960 }); ok(r.statusCode === 404, 'spostamento di un appuntamento annullato → 404', r.statusCode);
r = await act({ type: 'free', appt: fut.id }); ok(r.statusCode === 409, 'richiesta di ricollocazione di un annullato → 409', r.statusCode);
r = await act({ type: 'noshow', appt: fut.id }); ok(r.statusCode === 409, 'mancata presenza su un annullato → 409', r.statusCode);

console.log('\n== Amministratore: agisce su tutte le agende senza indicare l’operatrice ==');
s = await st(); const ea = s.appts.find(a => a.op === 'erodita' && a.status !== 'cancelled');
r = await act({ type: 'moveappt', appt: ea.id, date: ea.date, start: ea.start + 60 }, A); ok(r.statusCode === 200, 'amministratore sposta un appuntamento di Erodita → 200', [r.statusCode, r.json.error]);
r = await act({ type: 'client', phone: silvia, patch: { flex: 5 } }, A); s = await st(); ok(r.statusCode === 200 && s.clients[silvia].flex === 5, 'amministratore corregge una scheda → 200', r.statusCode);

console.log('\n== Livelli operativi e gestione umana ==');
r = await act({ type: 'mode', scope: 'studio', mode: 'manual' }); ok(r.statusCode === 403, 'un’operatrice sospende tutto lo studio → 403', r.statusCode);
r = await act({ type: 'mode', mode: 'pausa' }); ok(r.statusCode === 400, 'livello non valido → 400', r.statusCode);
r = await act({ type: 'mode', mode: 'manual', reason: 'prova' }); s = await st(J); ok(r.statusCode === 200 && s.modes.jona === 'manual', 'Jona sospende il proprio assistente → 200', [r.statusCode, s.modes]);
s = await st(E); ok(s.modes.erodita === 'auto', 'Erodita resta in automatico', s.modes);
r = await act({ type: 'mode', mode: 'auto' }); ok(r.statusCode === 409 && r.json.code === 'reconcile', 'riattivazione diretta senza controllo → 409', [r.statusCode, r.json.code]);
r = await act({ type: 'resume' }); ok(r.statusCode === 200 && r.json.reconcile && Array.isArray(r.json.reconcile.jona.next), 'richiesta di riattivazione: restituisce l’elenco da controllare, senza riattivare', r.statusCode);
s = await st(J); ok(s.modes.jona === 'manual', 'dopo la sola richiesta l’assistente è ancora sospeso', s.modes.jona);
r = await act({ type: 'resume', confirm: true }, E); s = await st(J); ok(s.modes.jona === 'manual', 'Erodita non può riattivare l’assistente di Jona', s.modes.jona);
r = await act({ type: 'resume', confirm: true }); s = await st(J); ok(r.statusCode === 200 && s.modes.jona === 'auto', 'conferma dell’allineamento da parte di Jona → assistente riattivato', [r.statusCode, s.modes.jona]);
r = await act({ type: 'takeover', phone: silvia }); ok(r.statusCode === 403, 'Jona prende la conversazione di una cliente di Erodita → 403', r.statusCode);
r = await act({ type: 'takeover', phone: chiara }); s = await st(J); ok(r.statusCode === 200 && !!s.takeover[chiara], 'Jona prende in carico la conversazione di una sua cliente → 200', r.statusCode);
r = await act({ type: 'release', phone: chiara }); r = await act({ type: 'release', phone: chiara }); ok(r.statusCode === 409, 'restituire due volte la stessa conversazione → 409', r.statusCode);
s = await st(J); r = await act({ type: 'approve', appt: s.appts.find(x => x.status !== 'hold').id }); ok(r.statusCode === 409, 'approvare un appuntamento che non è in attesa → 409', r.statusCode);
r = await act({ type: 'mode', scope: 'studio', mode: 'manual' }, A); s = await st(E); ok(r.statusCode === 200 && s.modes.erodita === 'manual' && s.modes.jona === 'manual', 'l’amministratore sospende tutto lo studio → entrambe in gestione manuale', s.modes);
r = await act({ type: 'resume', scope: 'studio', confirm: true }, A); s = await st(E); ok(r.statusCode === 200 && s.modes.erodita === 'auto', 'riattivazione dello studio da parte dell’amministratore', [r.statusCode, s.modes]);

console.log('\n== Notifiche: ognuna gestisce solo le proprie ==');
await act({ type: 'pushsub', sub: { endpoint: 'https://fcm.googleapis.com/fittizio-erodita' } }, E);
r = await act({ type: 'pushoff', sub: { endpoint: 'https://fcm.googleapis.com/fittizio-erodita' } }, J); s = await st();
ok(s.pushCount.erodita === 1, 'Jona non può disattivare le notifiche di Erodita', s.pushCount);
r = await act({ type: 'pushsub', sub: { endpoint: 'https://esempio.it/x' } }, E); ok(r.statusCode === 400, 'destinazione di notifica non riconosciuta → 400', r.statusCode);

console.log('\n== Identificativi e migrazione ==');
const ids = new Set(); const t0 = C.seed('2026-12-07'); for (let i = 0; i < 5000; i++) ids.add(C.book(t0, { opId: 'jona', phone: chiara, service: 're-vol', date: '2026-12-09', start: 600 }).id);
ok(ids.size === 5000 && /^a_[0-9a-f-]{36}$/.test([...ids][0]), '5.000 identificativi generati: tutti diversi, formato UUID', ids.size);
const old = { v: 4, services: t0.services, ops: t0.ops, avail: {}, blocks: [], notices: [], clients: { '+39 333 000 0001': { name: 'Chiara', op: 'jona' }, '340 5556677': { name: 'Lucia', op: 'jona' } }, appts: [{ id: 'x1', phone: '+39 333 000 0001' }, { id: 'x2', phone: '340 5556677' }], requests: [{ id: 'r1', phone: '340 5556677' }], chats: { '+39 333 000 0001': [{ who: 'cli', text: 'ciao' }] }, convo: {}, auth: { salt: 's', hash: 'h' } };
const up = C.migrate(JSON.parse(JSON.stringify(old)));
ok(up.v === 5 && Object.keys(up.clients).join() === '+393330000001,+393405556677' && up.appts.length === 2 && up.appts[1].phone === '+393405556677' && up.requests[0].phone === '+393405556677' && up.chats['+393330000001'].length === 1 && up.auth.hash === 'h', 'migrazione v4 → v5: tutti i record conservati, numeri convertiti, accesso intatto', up.clients);

console.log(`\n${pass} superati, ${fail} falliti`); process.exit(fail ? 1 : 0);
