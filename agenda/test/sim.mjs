// Prova locale del motore e del chatbot (senza AI): node test/sim.mjs
process.env.LASHLAB_AGG_MS ??= '0';   // nelle prove l'attesa di aggregazione è azzerata, salvo dove è lei l'oggetto della prova
import * as C from '../lib/core.js';
import { handle, onTaken, sendReminder, startOpMove } from '../lib/bot.js';
import * as B from '../lib/bot.js';
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  ✗ FALLITO:', m); } else console.log('  ✓', m); };
const last = (s, p) => s.chats[p].filter(x => x.who === 'bot').slice(-1)[0].text;
const talk = async (s, p, msgs, show = true) => { for (const m of msgs) { await handle(s, p, m, null); if (show) console.log(`   cliente: ${m}\n   bot: ${last(s, p).replace(/\n/g, '\n        ')}`); } };
const fresh = () => C.seed('2026-12-07');
const convo0 = (s, p) => s.convo[p].data;   // lunedì 7 dicembre 2026, ore 9
const P = { paola: '+393330000004', chiara: '+393330000001', anna: '+393330000002', silvia: '+393330000003', nuova: '+393471112222' };

console.log('\n1) Cliente abituale prenota un refill con indicazioni in testo libero');
let s = fresh(); await talk(s, P.chiara, ['Ciao, vorrei prenotare un refill volume giovedì pomeriggio', '1']);
let a = s.appts.filter(x => x.phone === P.chiara && x.status !== 'cancelled');
ok(a.length === 2 && a[1].date === '2026-12-10' && a[1].start >= 14 * 60 && a[1].op === 'jona', 'prenotato giovedì 10 pomeriggio con Jona');

console.log('\n2) Trattamento da completare a domande');
s = fresh(); await talk(s, P.silvia, ['vorrei fare le extension', 'prima applicazione', 'volume', 'sabato mattina', 'la seconda']);
a = s.appts.filter(x => x.phone === P.silvia).slice(-1)[0];
ok(a.service === 'pa-vol' && a.date === '2026-12-12' && a.op === 'erodita' && a.min === 90, 'prima applicazione volume sabato 12 con Erodita, 90 minuti');

console.log('\n3) Cliente nuova: richiesta alle operatrici, poi presa in carico');
s = fresh(); await talk(s, P.nuova, ['Buongiorno vorrei fare le extension, è la prima volta', 'one to one', 'Federica', 'venerdì dopo le 15']);
ok(s.requests.length === 1 && s.requests[0].status === 'open' && !s.clients[P.nuova], 'richiesta aperta, cliente non ancora assegnata');
ok(s.appts.every(x => x.phone !== P.nuova), 'nessun appuntamento creato prima della decisione delle operatrici');
onTaken(s, C.takeRequest(s, s.requests[0].id, 'erodita')); console.log('   [Erodita la prende]\n   bot: ' + last(s, P.nuova).replace(/\n/g, '\n        '));
await talk(s, P.nuova, ['1']);
a = s.appts.find(x => x.phone === P.nuova);
ok(a && a.op === 'erodita' && a.date === '2026-12-11' && a.start >= 15 * 60 && s.clients[P.nuova].op === 'erodita', 'prenotata venerdì 11 dopo le 15 con Erodita');

console.log('\n4) Spostamento chiesto dalla cliente, con rifiuto delle prime opzioni');
s = fresh(); const before = { ...C.nextAppt(s, P.chiara) };
await talk(s, P.chiara, ['devo spostare l\'appuntamento', 'mercoledì mattina', 'nessuno di questi', 'va bene alle 15']);
a = C.nextAppt(s, P.chiara);
ok(s.appts.filter(x => x.phone === P.chiara && x.status !== 'cancelled').length === 1, 'resta un solo appuntamento');
ok(a.date !== before.date || a.start !== before.start, `spostato da ${C.fmtWhen(before.date, before.start)} a ${C.fmtWhen(a.date, a.start)}`);

console.log('\n5) Promemoria del giorno prima e conferma');
s = fresh(); C.remindersDue(s).forEach(x => sendReminder(s, x)); console.log('   bot: ' + last(s, P.chiara).replace(/\n/g, '\n        '));
await talk(s, P.chiara, ['sì confermo']);
ok(C.nextAppt(s, P.chiara).status === 'confirmed', 'appuntamento confermato');
ok(s.chats[P.paola] === undefined, 'nessun promemoria a chi non ha appuntamenti domani');

console.log('\n6) Variazione dell\'operatrice: toglie la mattina, la cliente viene ricollocata');
s = fresh(); a = C.nextAppt(s, P.chiara); const oldDate = a.date, oldStart = a.start;
C.toggleHalf(s, 'jona', a.date, 'am', false).forEach(x => startOpMove(s, x)); console.log('   bot: ' + last(s, P.chiara).replace(/\n/g, '\n        '));
ok(a.status === 'move', 'appuntamento segnato da spostare');
await talk(s, P.chiara, ['nessuno', '2']);
ok(a.status === 'confirmed' && (a.date !== oldDate || a.start !== oldStart), `ricollocata a ${C.fmtWhen(a.date, a.start)}`);
ok(!C.freeStarts(s, 'jona', oldDate, 60).some(x => x < 13 * 60), 'la mattina tolta non è più prenotabile');

console.log('\n7) Annullamento, prezzi, indirizzo, messaggio non capito');
s = fresh(); await talk(s, P.anna, ['quanto costa il refill?', 'dove siete?', 'devo annullare', 'sì'], false);
ok(!C.nextAppt(s, P.anna), 'appuntamento annullato'); ok(s.notices.some(n => n.op === 'jona' && /annullato/.test(n.text)), 'Jona riceve l\'avviso');
await talk(s, P.anna, ['asdf qwerty', 'boh lallero'], false);
ok(/assistente automatico.*ho avvisato/.test(last(s, P.anna)), 'dopo due messaggi non capiti passa all\'operatrice');

console.log('\n8) Nessuna sovrapposizione e rispetto delle disponibilità');
s = fresh(); for (const p of [P.chiara, P.anna, P.silvia]) await talk(s, p, ['vorrei un refill one to one martedì mattina', '1'], false);
const act = C.activeAppts(s); let clash = false, out = false;
for (const x of act) { for (const y of act) if (x !== y && x.op === y.op && x.date === y.date && x.start < y.start + y.min && y.start < x.start + x.min) clash = true;
  if (!C.availOf(s, x.op, x.date).some(([f, t]) => x.start >= f && x.start + x.min <= t)) out = true; }
ok(!clash, 'nessun appuntamento sovrapposto'); ok(!out, 'tutti gli appuntamenti dentro gli orari di servizio');
ok(!C.availOf(s, 'erodita', '2026-12-07').length && !act.some(x => x.op === 'erodita' && x.date === '2026-12-07'), 'nessuna prenotazione quando l\'operatrice non è in servizio');

console.log('\n7b) Fuori tema insistito: un solo avviso, poi silenzio, poi ripresa');
s = fresh(); await talk(s, P.silvia, ['che tempo fa oggi?', 'sai la ricetta della carbonara?'], false);
{ const n0 = s.notices.length, m0 = s.chats[P.silvia].filter(x => x.who === 'bot').length;
  await talk(s, P.silvia, ['raccontami una barzelletta', 'ma sei un robot?', 'uffa'], false);
  ok(s.notices.length === n0 && s.chats[P.silvia].filter(x => x.who === 'bot').length === m0, 'dopo il passaggio all’operatrice: nessun altro avviso e nessuna risposta');
  await talk(s, P.silvia, ['vorrei spostare il mio appuntamento'], false);
  ok(s.chats[P.silvia].filter(x => x.who === 'bot').length === m0 && s.takeover[P.silvia].msgs >= 1, 'finché la conversazione è in mano all’operatrice l’assistente non interviene, nemmeno sugli appuntamenti');
  C.release(s, P.silvia); await talk(s, P.silvia, ['vorrei spostare il mio appuntamento'], false);
  ok(s.chats[P.silvia].filter(x => x.who === 'bot').length === m0 + 1 && !s.takeover[P.silvia], 'quando l’operatrice la restituisce, l’assistente riprende'); }

console.log('\n7c) Interventi a mano dell’operatrice, con messaggio alla cliente');
s = fresh();
{ let r = C.manualBook(s, { opId: 'jona', phone: P.chiara, service: 're-vol', date: '2026-12-08', start: 630 }); ok(/c’è già Chiara/.test(r.error || ''), 'aggiunta sopra un altro appuntamento: rifiutata con il nome di chi occupa l’orario');
  r = C.manualBook(s, { opId: 'jona', phone: P.chiara, service: 're-vol', date: '2026-12-20', start: 600 }); ok(r.code === 'outside', 'aggiunta di domenica, fuori dagli orari di servizio: rifiutata senza conferma esplicita');
  r = C.manualBook(s, { opId: 'jona', phone: P.chiara, service: 're-vol', date: '2026-12-20', start: 600, allowOutside: true }); ok(r.appt && r.appt.min === 60 && r.outside, 'la stessa aggiunta con eccezione esplicita: consentita e segnalata');
  B.opBooked(s, r.appt); ok(/Jona ha fissato per te.*domenica 20 dicembre alle 10:00/.test(last(s, P.chiara)), 'la cliente riceve il messaggio con giorno e orario');
  r = C.manualBook(s, { opId: 'jona', phone: '340 5556677', name: 'Lucia', service: 'pa-oto', date: '2026-12-09', start: 900 }); ok(r.appt && s.clients['+393405556677'].op === 'jona', 'cliente nuova creata e assegnata a chi la inserisce');
  ok(/seguita da Erodita/.test(C.manualBook(s, { opId: 'jona', phone: P.silvia, service: 're-oto', date: '2026-12-09', start: 600 }).error || ''), 'non si prenota a mano la cliente di un’altra operatrice');
  const a0 = C.nextAppt(s, P.silvia); r = C.manualMove(s, a0.id, '2026-12-10', 930); ok(/c’è già Paola/.test(r.error || ''), 'spostamento sopra un altro appuntamento: rifiutato');
  r = C.manualMove(s, a0.id, '2026-12-09', 690); if (r.error) console.log(r); B.opMoved(s, r.appt, r.old); ok(a0.date === '2026-12-09' && a0.start === 690 && /ha spostato il tuo appuntamento.*da martedì 8 dicembre alle 10:00 a mercoledì 9 dicembre alle 11:30/.test(last(s, P.silvia)), 'spostamento a mano: fatto e comunicato con vecchio e nuovo orario'); }

console.log('\n7d) Livelli operativi e gestione umana (Rev.02C)');
s = fresh(); C.setMode(s, 'jona', 'manual', 'jona', 'preferisco gestire io');
{ const n0 = s.notices.length, a0 = s.appts.length; await talk(s, P.chiara, ['vorrei prenotare un refill volume giovedì pomeriggio'], false);
  ok(/seguiti direttamente da Jona/.test(last(s, P.chiara)) && /351 758 1911/.test(last(s, P.chiara)) && s.notices.length === n0 + 1 && s.appts.length === a0, 'assistente sospeso per Jona: la cliente è informata, Jona avvisata con il testo, nessuna prenotazione automatica');
  const m0 = s.chats[P.chiara].filter(x => x.who === 'bot').length; await talk(s, P.chiara, ['ci sei?', 'giovedì alle 15'], false);
  ok(s.chats[P.chiara].filter(x => x.who === 'bot').length === m0 && s.appts.length === a0, 'messaggi successivi: nessuna risposta automatica, nessuna interferenza');
  await talk(s, P.silvia, ['Quanto costa?'], false); ok(/Listino/.test(last(s, P.silvia)), 'la sospensione di Jona non tocca le clienti di Erodita');
  const ap = C.nextAppt(s, P.chiara); C.setClock(s, C.addDays(ap.date, -1), 600); ok(C.remindersDue(s).every(x => x.op !== 'jona') && B.sendReminder(s, ap) === false, 'nessun promemoria automatico per l’operatrice in gestione manuale');
  const rec = C.reconcile(s, 'jona'); ok(rec.upcoming >= 2 && rec.backlog.length === 1 && rec.backlog[0].msgs === 2, 'riconciliazione: elenca gli appuntamenti e i messaggi arrivati durante la sospensione', rec.backlog);
  C.setMode(s, 'jona', 'auto', 'jona', 'agenda verificata'); await talk(s, P.chiara, ['giovedì alle 15'], false);
  ok(s.chats[P.chiara].filter(x => x.who === 'bot').length === m0, 'riattivato l’assistente, i messaggi arretrati non vengono elaborati: la conversazione resta all’operatrice finché non la restituisce'); }
s = fresh(); C.setMode(s, 'studio', 'manual', 'admin', 'guasto');
await talk(s, P.nuova, ['Buongiorno, vorrei fare le extension'], false);
ok(/seguiti direttamente dalle operatrici/.test(last(s, P.nuova)) && s.requests.length === 0 && s.notices.length === 2, 'sospensione per tutto lo studio: anche un numero nuovo viene passato alle operatrici, senza creare richieste automatiche');
s = fresh(); C.setMode(s, 'jona', 'approve', 'jona', '');
{ await talk(s, P.chiara, ['vorrei un refill volume giovedì alle 15'], false); const h = s.appts.find(x => x.phone === P.chiara && x.status === 'hold');
  ok(!!h && /confermato solo quando te lo scrive lei/.test(last(s, P.chiara)) && !/Prenotato/.test(last(s, P.chiara)), 'con approvazione: orario tenuto, ma alla cliente non si dice che è confermato');
  ok(C.freeStarts(s, 'jona', h.date, 60).indexOf(h.start) < 0, 'l’orario in attesa non viene proposto ad altre');
  B.opApprove(s, h); ok(h.status === 'booked' && /Confermato da Jona/.test(last(s, P.chiara)), 'approvazione dell’operatrice: appuntamento attivo e cliente informata');
  await talk(s, P.anna, ['vorrei un refill one to one venerdì alle 10'], false); const h2 = s.appts.find(x => x.phone === P.anna && x.status === 'hold'); B.opReject(s, h2);
  ok(h2.status === 'cancelled' && /non può confermare/.test(last(s, P.anna)) && !!s.takeover[P.anna], 'rifiuto: orario liberato, cliente informata, conversazione all’operatrice'); }
s = fresh(); await talk(s, P.chiara, ['vorrei parlare con una persona'], false);
{ const m0 = s.chats[P.chiara].filter(x => x.who === 'bot').length; ok(s.takeover[P.chiara].by === 'client' && /non interviene più/.test(last(s, P.chiara)), 'la cliente chiede una persona: conversazione passata, cliente informata');
  await talk(s, P.chiara, ['vorrei prenotare un refill'], false); ok(s.chats[P.chiara].filter(x => x.who === 'bot').length === m0, 'dopo il passaggio l’assistente tace'); }

console.log('\n8a) Orario preciso: libero si prenota subito, occupato lo dice');
s = fresh(); await talk(s, P.anna, ['vorrei un refill one to one martedì alle 10']);
ok(/non c’è disponibilità/.test(last(s, P.anna)) && /martedì 8 dicembre alle 10:00/.test(last(s, P.anna)), 'martedì alle 10 è di Chiara: risponde che non c’è disponibilità e propone i più vicini');
await talk(s, P.anna, ['allora martedì alle 11:30']);
a = s.appts.filter(x => x.phone === P.anna).slice(-1)[0]; ok(a.date === '2026-12-08' && a.start === 690 && a.min === 60, 'martedì 11:30 è libero: prenotato subito, 60 minuti');

console.log('\n8c) Scheda cliente: mancata presenza, doppio promemoria, abitudini');
s = fresh(); ok(s.clients[P.silvia].noShow === 1 && s.clients[P.chiara].noShow === 0, 'Silvia ha una mancata presenza, Chiara nessuna');
C.setClock(s, '2026-12-08', 8 * 60); ok(C.secondReminders(s).map(x => x.phone).join() === P.silvia, 'il giorno stesso il secondo promemoria va solo a Silvia');
a = C.nextAppt(s, P.chiara); C.setClock(s, a.date, 12 * 60); C.markNoShow(s, a.id); ok(s.clients[P.chiara].noShow === 1 && a.status === 'noshow' && C.freeStarts(s, 'jona', a.date, 60).length >= 0, 'segnalazione dell’operatrice: Chiara passa a 1');
s = fresh(); await talk(s, P.chiara, ['vorrei prenotare il solito'], false); ok(/Refill Volume/.test(last(s, P.chiara)), '“il solito” = il suo trattamento abituale');
await talk(s, P.chiara, ['indifferente'], false); ok(convo0(s, P.chiara).options.every(o => o.start < 13 * 60), 'senza indicazioni propone la fascia che sceglie di solito (mattina)');
ok(C.importClients(s, 'erodita', [{ name: 'Maria Rossi', phone: '333 1234567', storica: true }, { name: '', phone: 'x' }]) === 1 && s.clients['+393331234567'].op === 'erodita', 'caricamento elenco: una riga valida, una scartata');

console.log('\n8b) Frasi libere gestite dalle regole');
s = fresh(); await talk(s, P.chiara, ['ho un imprevisto col lavoro, riusciamo a fare un altro giorno? anche di mattina', 'facciamo il secondo dai'], false);
a = C.nextAppt(s, P.chiara); ok(s.appts.filter(x => x.phone === P.chiara && x.status !== 'cancelled').length === 1 && a.start < 13 * 60 && !(a.date === '2026-12-08' && a.start === 600), `spostato a ${C.fmtWhen(a.date, a.start)}`);

console.log('\n9) Periodo generico: settimana prossima sul tardi');
s = fresh(); await talk(s, P.chiara, ['mi serve un refill volume la settimana prossima, meglio se sul tardi', '1']);
a = s.appts.filter(x => x.phone === P.chiara).slice(-1)[0];
ok(a.date >= '2026-12-14' && a.start >= 16 * 60, `prenotato ${C.fmtWhen(a.date, a.start)}`);

console.log(fails ? `\n${fails} controlli FALLITI` : '\nTutti i controlli superati'); process.exit(fails ? 1 : 0);
