// Prova locale del motore e del chatbot (senza AI): node test/sim.mjs
import * as C from '../lib/core.js';
import { handle, onTaken, sendReminder, startOpMove } from '../lib/bot.js';
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  ✗ FALLITO:', m); } else console.log('  ✓', m); };
const last = (s, p) => s.chats[p].filter(x => x.who === 'bot').slice(-1)[0].text;
const talk = async (s, p, msgs, show = true) => { for (const m of msgs) { await handle(s, p, m, null); if (show) console.log(`   cliente: ${m}\n   bot: ${last(s, p).replace(/\n/g, '\n        ')}`); } };
const fresh = () => C.seed('2026-12-07');   // lunedì 7 dicembre 2026, ore 9
const P = { paola: '+39 333 000 0004', chiara: '+39 333 000 0001', anna: '+39 333 000 0002', silvia: '+39 333 000 0003', nuova: '+39 347 111 2222' };

console.log('\n1) Cliente abituale prenota un refill con indicazioni in testo libero');
let s = fresh(); await talk(s, P.chiara, ['Ciao, vorrei prenotare un refill volume giovedì pomeriggio', '1']);
let a = s.appts.filter(x => x.phone === P.chiara && x.status !== 'cancelled');
ok(a.length === 2 && a[1].date === '2026-12-10' && a[1].start >= 14 * 60 && a[1].op === 'jona', 'prenotato giovedì 10 pomeriggio con Jona');

console.log('\n2) Trattamento da completare a domande');
s = fresh(); await talk(s, P.silvia, ['vorrei fare le extension', 'prima applicazione', 'volume', 'sabato mattina', 'la seconda']);
a = s.appts.filter(x => x.phone === P.silvia).slice(-1)[0];
ok(a.service === 'pa-vol' && a.date === '2026-12-12' && a.op === 'erodita' && a.min === 150, 'prima applicazione volume sabato 12 con Erodita, 150 minuti');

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
ok(/ti faccio rispondere/.test(last(s, P.anna)), 'dopo due messaggi non capiti passa all\'operatrice');

console.log('\n8) Nessuna sovrapposizione e rispetto delle disponibilità');
s = fresh(); for (const p of [P.chiara, P.anna, P.silvia]) await talk(s, p, ['vorrei un refill one to one martedì mattina', '1'], false);
const act = C.activeAppts(s); let clash = false, out = false;
for (const x of act) { for (const y of act) if (x !== y && x.op === y.op && x.date === y.date && x.start < y.start + y.min && y.start < x.start + x.min) clash = true;
  if (!C.availOf(s, x.op, x.date).some(([f, t]) => x.start >= f && x.start + x.min <= t)) out = true; }
ok(!clash, 'nessun appuntamento sovrapposto'); ok(!out, 'tutti gli appuntamenti dentro gli orari di servizio');
ok(!C.availOf(s, 'erodita', '2026-12-07').length && !act.some(x => x.op === 'erodita' && x.date === '2026-12-07'), 'nessuna prenotazione quando l\'operatrice non è in servizio');

console.log('\n8b) Frasi libere gestite dalle regole');
s = fresh(); await talk(s, P.chiara, ['ho un imprevisto col lavoro, riusciamo a fare un altro giorno? anche di mattina', 'facciamo il secondo dai'], false);
a = C.nextAppt(s, P.chiara); ok(s.appts.filter(x => x.phone === P.chiara && x.status !== 'cancelled').length === 1 && a.start < 13 * 60 && !(a.date === '2026-12-08' && a.start === 600), `spostato a ${C.fmtWhen(a.date, a.start)}`);

console.log('\n9) Periodo generico: settimana prossima sul tardi');
s = fresh(); await talk(s, P.chiara, ['mi serve un refill volume la settimana prossima, meglio se sul tardi', '1']);
a = s.appts.filter(x => x.phone === P.chiara).slice(-1)[0];
ok(a.date >= '2026-12-14' && a.start >= 16 * 60, `prenotato ${C.fmtWhen(a.date, a.start)}`);

console.log(fails ? `\n${fails} controlli FALLITI` : '\nTutti i controlli superati'); process.exit(fails ? 1 : 0);
