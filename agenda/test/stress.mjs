// Stress test delle conversazioni contemporanee (Rev.02D) — archivio simulato, dati sintetici, senza AI (solo regole).
// Prima: bash test/prepara-prove.sh   Poi: node test/stress.mjs
process.env.LASHLAB_AGG_MS ??= '0';   // nelle prove l'attesa di aggregazione è azzerata, salvo dove è lei l'oggetto della prova
process.env.BLOB_READ_WRITE_TOKEN = 'solo-per-le-prove'; process.env.LASHLAB_DEMO = '1';
const fake = await import('@vercel/blob'); if (!fake.fault) { console.error('Serve l’archivio simulato: bash test/prepara-prove.sh'); process.exit(2); }
const { default: message } = await import('../api/message.js'); const { default: action } = await import('../api/action.js');
const C = await import('../lib/core.js'); const { setCode, setOpCode } = await import('../lib/http.js');
const A = 'admin-prova-1', J = 'jona-prova-1', PATH = 'lashlab/state.json', stored = () => JSON.parse(fake.store.get(PATH).body);
async function call(fn, body, code) { const r = { setHeader() {}, end(s) { try { this.json = JSON.parse(s); } catch { this.text = s; } } }, t = Date.now(); await fn({ method: 'POST', url: '/', headers: { 'x-access': code }, body }, r); r.ms = Date.now() - t; return r; }
const ph = i => '+39350' + String(1000000 + i);
// N clienti già note a Jona/Erodita, agenda vuota, orari ampi
function fresh(n) { fake.reset(); const s = C.seed('2026-12-07'); s.appts = []; setCode(s, A); setOpCode(s, 'jona', J); for (let i = 0; i < n; i++) s.clients[ph(i)] = C.newClient('Cliente ' + i, i % 2 ? 'erodita' : 'jona', { storica: true }); fake.store.set(PATH, { body: JSON.stringify(s), etag: '"0"', at: new Date() }); return s; }
const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
const rows = [];
function report(name, rs, extra) { const ms = rs.map(r => r.ms), ok = rs.filter(r => r.statusCode === 200).length; const row = { prova: name, ricevuti: rs.length, elaborati: ok, respinti: rs.filter(r => r.statusCode >= 400 && r.statusCode < 500).length, errori503: rs.filter(r => r.statusCode === 503).length, mediana_ms: pct(ms, 0.5), p95_ms: pct(ms, 0.95), max_ms: Math.max(...ms), conflitti: fake.stats.conflicts, ...extra }; rows.push(row); console.log(JSON.stringify(row)); return row; }
const days = ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-22', '2026-12-23', '2026-12-29', '2026-12-30'], hours = ['10:00', '11:00', '12:00', '14:00', '15:00', '16:00'];
const dn = d => { const t = new Date(d + 'T00:00:00Z'); return ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'][t.getUTCDay()] + ' ' + t.getUTCDate() + ' dicembre'; };

// 1, 5, 12: N clienti chiedono nello stesso momento N appuntamenti diversi (giorno e ora precisi → prenotazione diretta)
for (const n of [3, 10, 25, 50, 100]) {
  fresh(n); const want = Array.from({ length: n }, (_, i) => ({ d: days[Math.floor(i / 2 / hours.length) % days.length], h: hours[Math.floor(i / 2) % hours.length] }));
  const rs = await Promise.all(want.map((w, i) => call(message, { phone: ph(i), text: `vorrei un refill volume ${dn(w.d)} alle ${w.h}`, mid: `wamid.S${n}-${i}` }, A)));
  const st = stored(), booked = st.appts.filter(a => a.status === 'booked'), right = want.filter((w, i) => booked.some(a => a.phone === ph(i) && a.date === w.d && C.fmtTime(a.start) === w.h)).length;
  const mixed = Object.entries(st.chats).filter(([p, m]) => m.some(x => x.who === 'bot' && /Prenotato/.test(x.text)) && !booked.some(a => a.phone === p)).length;
  report(`${n} conversazioni contemporanee, richieste diverse`, rs, { prenotazioni_salvate: booked.length, giuste_per_cliente: right, messaggi_persi: n - Object.values(st.chats).filter(m => m.some(x => x.who === 'cli')).length, conferme_senza_prenotazione: mixed, sovrapposizioni: C.validate(st).filter(x => /sovrapp/.test(x)).length });
}
// 2: tre clienti (della stessa operatrice) chiedono lo stesso appuntamento
fresh(6); let rs; rs = await Promise.all([0, 2, 4].map(i => call(message, { phone: ph(i), text: 'vorrei un refill volume giovedì 10 dicembre alle 15:00', mid: 'wamid.same-' + i }, A)));
let st; st = stored(); report('3 clienti, stesso appuntamento', rs, { prenotazioni_salvate: st.appts.length, conferme_inviate: [0, 2, 4].filter(i => /Prenotato/.test(st.chats[ph(i)].at(-1).text)).length, avvisate_non_disponibile: [0, 2, 4].filter(i => /non c’è disponibilità/.test(st.chats[ph(i)].at(-1).text)).length });
// 3: una cliente invia cinque messaggi consecutivi (arrivano insieme, attesa di aggregazione 400 ms)
process.env.LASHLAB_AGG_MS = '400';
const five = ['ciao', 'vorrei un refill volume', 'giovedì 10 dicembre', 'di pomeriggio', 'verso le 15'], T0 = Date.now();
const fiveRow = (name, rs) => { const st = stored(), order = st.chats[ph(0)].filter(m => m.who === 'cli').map(m => five.indexOf(m.text)); return report(name, rs, { messaggi_registrati: order.length, ordine_rispettato: order.join() === '0,1,2,3,4', risposte_dell_assistente: st.chats[ph(0)].filter(m => m.who === 'bot').length, prenotazioni: st.appts.length, giorno_e_ora: st.appts.map(a => a.date + ' ' + C.fmtTime(a.start)).join(), rimasti_in_coda: Object.values(st.inbox || {}).flat().length }); };
fresh(2); rs = await Promise.all(five.map((t, i) => call(message, { phone: ph(0), text: t, mid: 'wamid.five-' + i, ts: T0 + i }, A)));
fiveRow('1 cliente, 5 messaggi consecutivi (aggregati)', rs);
// 3b: gli stessi cinque messaggi consegnati in ordine inverso (l'ora d'invio di WhatsApp decide l'ordine)
fresh(2); rs = []; { const ps = []; for (let i = 4; i >= 0; i--) { ps.push(call(message, { phone: ph(0), text: five[i], mid: 'wamid.rev-' + i, ts: T0 + i }, A)); await new Promise(r => setTimeout(r, 30)); } rs = await Promise.all(ps); }
fiveRow('1 cliente, 5 messaggi consegnati in ordine inverso', rs);
// 3c: l'elaborazione si interrompe dopo la messa in coda: il messaggio resta nell'archivio e viene recuperato alla prima occasione
process.env.LASHLAB_AGG_MS = '0'; process.env.LASHLAB_STALE_MS = '1000';
fresh(4); { const s0 = stored(); s0.inbox = { [ph(0)]: [{ seq: 1, mid: 'wamid.orfano-1', text: 'vorrei un refill volume giovedì 10 dicembre alle 15:00', ts: Date.now() - 5000, at: Date.now() - 5000 }] }; s0.inboxSeq = 1; fake.store.set(PATH, { body: JSON.stringify(s0), etag: '"0"', at: new Date() }); }
rs = [await call(message, { phone: ph(2), text: 'vorrei un refill volume venerdì 11 dicembre alle 10:00', mid: 'wamid.altra-1' }, A)];
st = stored(); report('messaggio rimasto in coda dopo un’interruzione', rs, { recuperato: st.appts.some(a => a.phone === ph(0)), prenotazioni: st.appts.length, rimasti_in_coda: Object.values(st.inbox || {}).flat().length });
// 3d: troppi messaggi in attesa per lo stesso numero (limite 20): gli eccedenti sono respinti in modo esplicito, non persi in silenzio
fresh(2); { const s0 = stored(); s0.inbox = { [ph(0)]: Array.from({ length: 20 }, (_, i) => ({ seq: i + 1, mid: 'wamid.pieno-' + i, text: 'ciao', ts: Date.now(), at: Date.now() })) }; s0.inboxSeq = 20; fake.store.set(PATH, { body: JSON.stringify(s0), etag: '"0"', at: new Date() }); }
rs = [await call(message, { phone: ph(0), text: 'ciao', mid: 'wamid.pieno-extra' }, A)];
report('coda piena per un numero', rs, { risposta: rs[0].statusCode, codice: (rs[0].json || {}).code });
// 6: l'operatrice blocca l'orario mentre l'assistente lo sta prenotando
fresh(2); rs = await Promise.all([call(message, { phone: ph(0), text: 'vorrei un refill volume giovedì 10 dicembre alle 15:00', mid: 'wamid.race-1' }, A), call(action, { type: 'block', date: '2026-12-10', start: 900 }, J)]);
st = stored(); report('operatrice blocca mentre l’assistente prenota', rs, { prenotazioni: st.appts.length, blocchi: st.blocks.length, coerente: C.validate(st).length === 0 && !(st.appts.length && st.blocks.length) });
// 8: WhatsApp consegna due volte lo stesso messaggio, nello stesso istante
fresh(2); rs = await Promise.all([1, 2].map(() => call(message, { phone: ph(0), text: 'vorrei un refill volume giovedì 10 dicembre alle 15:00', mid: 'wamid.dup-1' }, A)));
st = stored(); report('stesso messaggio consegnato due volte', rs, { prenotazioni: st.appts.length, messaggi_cliente_registrati: st.chats[ph(0)].filter(m => m.who === 'cli').length, conferme: st.chats[ph(0)].filter(m => /Prenotato/.test(m.text)).length });
// 10: l'operatrice prende in carico una conversazione mentre le altre proseguono
fresh(10); await call(action, { type: 'takeover', phone: ph(0) }, J); rs = await Promise.all(Array.from({ length: 10 }, (_, i) => call(message, { phone: ph(i), text: `vorrei un refill volume ${dn(days[i])} alle 10:00`, mid: 'wamid.tk-' + i }, A)));
st = stored(); report('1 conversazione in mano all’operatrice, 9 automatiche', rs, { prenotazioni: st.appts.length, risposte_alla_cliente_presa_in_carico: (st.chats[ph(0)] || []).filter(m => m.who === 'bot').length, suo_messaggio_conservato: (st.chats[ph(0)] || []).filter(m => m.who === 'cli').length });
// 11: interruzione dell'archivio durante l'elaborazione di 20 conversazioni
fresh(20); const p11 = Promise.all(Array.from({ length: 20 }, (_, i) => call(message, { phone: ph(i), text: `vorrei un refill volume ${dn(days[i % days.length])} alle ${hours[i % hours.length]}`, mid: 'wamid.out-' + i }, A)));
setTimeout(() => { fake.fault.read = true; fake.fault.write = true; }, 25); setTimeout(() => { fake.fault.read = false; fake.fault.write = false; }, 400); rs = await p11; st = stored();
const okPh = rs.map((r, i) => r.statusCode === 200 ? ph(i) : null).filter(Boolean), saved = st.appts.map(a => a.phone);
report('archivio interrotto durante 20 conversazioni', rs, { prenotazioni_salvate: st.appts.length, confermate_ma_non_salvate: okPh.filter(p => !saved.includes(p)).length, salvate_ma_risposto_errore: saved.filter(p => !okPh.includes(p)).length, coerente: C.validate(st).length === 0 });
console.log('\nrighe: ' + rows.length);
