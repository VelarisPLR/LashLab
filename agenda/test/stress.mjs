// Stress test delle conversazioni contemporanee (Rev.02D) — archivio simulato, dati sintetici, senza AI (solo regole).
// Prima: bash test/prepara-prove.sh   Poi: node test/stress.mjs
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
fresh(6); let rs = await Promise.all([0, 2, 4].map(i => call(message, { phone: ph(i), text: 'vorrei un refill volume giovedì 10 dicembre alle 15:00', mid: 'wamid.same-' + i }, A)));
let st = stored(); report('3 clienti, stesso appuntamento', rs, { prenotazioni_salvate: st.appts.length, conferme_inviate: [0, 2, 4].filter(i => /Prenotato/.test(st.chats[ph(i)].at(-1).text)).length, avvisate_non_disponibile: [0, 2, 4].filter(i => /non c’è disponibilità/.test(st.chats[ph(i)].at(-1).text)).length });
// 3: una cliente invia cinque messaggi consecutivi (arrivano insieme)
fresh(2); const five = ['ciao', 'vorrei un refill volume', 'giovedì 10 dicembre', 'di pomeriggio', 'verso le 15']; rs = await Promise.all(five.map((t, i) => call(message, { phone: ph(0), text: t, mid: 'wamid.five-' + i }, A)));
st = stored(); const order = st.chats[ph(0)].filter(m => m.who === 'cli').map(m => five.indexOf(m.text)); report('1 cliente, 5 messaggi consecutivi', rs, { messaggi_registrati: order.length, ordine_rispettato: order.join() === '0,1,2,3,4', risposte_dell_assistente: st.chats[ph(0)].filter(m => m.who === 'bot').length, prenotazioni: st.appts.length });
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
