// Prove dell'archivio (Rev.02): concorrenza, idempotenza, errori, migrazione, conflitti tra dispositivi, copie e ripristino.
// Prima: bash test/prepara-prove.sh   Poi: node test/store.mjs
// Le funzioni delle API sono chiamate direttamente, sull'archivio simulato con letture e scritture indipendenti.
process.env.LASHLAB_AGG_MS ??= '0';   // nelle prove l'attesa di aggregazione è azzerata, salvo dove è lei l'oggetto della prova
process.env.BLOB_READ_WRITE_TOKEN = 'solo-per-le-prove'; process.env.LASHLAB_DEMO = '1';
const fake = await import('@vercel/blob');
if (!fake.fault) { console.error('Serve l’archivio simulato: bash test/prepara-prove.sh'); process.exit(2); }
const { default: action } = await import('../api/action.js'); const { default: message } = await import('../api/message.js'); const store = await import('../lib/store.js'); const { default: stateApi } = await import('../api/state.js'); const { default: exportApi } = await import('../api/export.js');
const C = await import('../lib/core.js'); const { setCode, setOpCode } = await import('../lib/http.js');
let pass = 0, fail = 0;
const ok = (cond, name, got) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'} | ${name} | ${JSON.stringify(got)}`); };
async function call(fn, body, code) { const r = { h: {}, setHeader(k, v) { this.h[k] = v; }, end(s) { try { this.json = JSON.parse(s); } catch { this.text = s; } } }; await fn({ method: body ? 'POST' : 'GET', url: '/', headers: code ? { 'x-access': code } : {}, body }, r); return r; }
const A = 'admin-prova-1', J = 'jona-prova-1', E = 'erodita-prova-1', PATH = 'lashlab/state.json';
const stored = () => JSON.parse(fake.store.get(PATH).body);
const fresh = (mut) => { fake.reset(); const s = C.seed('2026-12-07'); setCode(s, A); setOpCode(s, 'jona', J); setOpCode(s, 'erodita', E); if (mut) mut(s); fake.store.set(PATH, { body: JSON.stringify(s), etag: '"iniziale"', at: new Date() }); return s; };
const add = (o, code = J) => call(action, { type: 'addappt', phone: '+393330000001', service: 're-vol', date: '2026-12-16', start: 600, ...o }, code);
const count = arr => arr.reduce((m, x) => (m[x] = (m[x] || 0) + 1, m), {});

console.log('== 1. Cinquanta richieste concorrenti sullo stesso orario ==');
let s0 = fresh();
let rs = await Promise.all(Array.from({ length: 50 }, (_, i) => add({ phone: '+39347000' + String(1000 + i), name: 'Cliente ' + i })));
let st = stored(), same = st.appts.filter(a => a.date === '2026-12-16' && a.start === 600);
ok(count(rs.map(r => r.statusCode))[200] === 1 && count(rs.map(r => r.statusCode))[409] === 49, 'una sola risposta positiva, 49 rifiuti', count(rs.map(r => r.statusCode)));
ok(same.length === 1, 'un solo appuntamento salvato in quell’orario', same.length);
ok(rs.filter(r => r.statusCode === 409).every(r => r.json.code === 'overlap'), 'i rifiuti dicono che l’orario è occupato', count(rs.map(r => r.json.code || 'ok')));
ok(Object.keys(st.clients).length === Object.keys(s0.clients).length + 1, 'solo la cliente riuscita è stata aggiunta', Object.keys(st.clients).length - Object.keys(s0.clients).length);
console.log('   conflitti di scrittura rilevati e ripetuti:', fake.stats.conflicts);

console.log('== 2. Cinquanta richieste concorrenti su orari distinti ==');
s0 = fresh(); const slots = [];
for (const d of ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-22']) for (const h of [600, 660, 720, 840, 900]) for (const o of ['jona', 'erodita']) slots.push({ d, h, o });
rs = await Promise.all(slots.map((x, i) => add({ phone: '+39348000' + String(1000 + i), name: 'Distinta ' + i, date: x.d, start: x.h }, x.o === 'jona' ? J : E)));
st = stored();
ok(slots.length === 50 && rs.every(r => r.statusCode === 200), '50 risposte positive', count(rs.map(r => r.statusCode)));
ok(st.appts.length === s0.appts.length + 50, '50 appuntamenti salvati: nessuna modifica persa', st.appts.length - s0.appts.length);
ok(new Set(st.appts.map(a => a.id)).size === st.appts.length, 'identificativi tutti diversi', st.appts.length);
console.log('   conflitti di scrittura rilevati e ripetuti:', fake.stats.conflicts);

console.log('== 2b. Due operatrici modificano cose diverse nello stesso istante ==');
s0 = fresh();
rs = await Promise.all([add({ date: '2026-12-16', start: 540 }, J), add({ phone: '+393330000003', date: '2026-12-16', start: 660 }, E), call(action, { type: 'block', date: '2026-12-17', start: 600 }, J), call(action, { type: 'client', phone: '+393330000004', patch: { flex: 5 } }, E)]);
st = stored();
ok(rs.every(r => r.statusCode === 200) && st.appts.length === s0.appts.length + 2 && st.blocks.length === 1 && st.clients['+393330000004'].flex === 5, 'quattro modifiche contemporanee: tutte conservate', [rs.map(r => r.statusCode), st.appts.length - s0.appts.length, st.blocks.length, st.clients['+393330000004'].flex]);

console.log('== 3. Stessa chiave di idempotenza ==');
s0 = fresh();
rs = await Promise.all(Array.from({ length: 10 }, () => add({ idem: 'chiave-prova-0001' })));
let r2 = await add({ idem: 'chiave-prova-0001' }); st = stored();
ok(st.appts.length === s0.appts.length + 1, 'undici invii con la stessa chiave: un solo appuntamento', st.appts.length - s0.appts.length);
ok(rs.every(r => r.statusCode === 200) && r2.statusCode === 200 && r2.json.replayed === true, 'tutte le risposte positive; le ripetizioni sono segnalate', [count(rs.map(r => r.statusCode)), r2.json.replayed]);
ok((await add({ idem: 'chiave-prova-0002' })).statusCode === 409, 'chiave diversa sullo stesso orario: rifiutata come sovrapposizione', null);
ok(st.chats['+393330000001'].filter(m => /ha fissato per te/.test(m.text)).length === 1, 'un solo messaggio alla cliente', st.chats['+393330000001'].length);

console.log('== 4. Archivio non disponibile in lettura ==');
s0 = fresh(); const before = fake.store.get(PATH).body; fake.fault.read = true;
let r = await call(stateApi, null, null); ok(r.statusCode === 503 && !r.json.role, 'senza codice: 503, nessun accesso concesso', [r.statusCode, r.json.role]);
r = await call(stateApi, null, A); ok(r.statusCode === 503, 'con codice valido: 503', r.statusCode);
r = await add({}); ok(r.statusCode === 503, 'una modifica: 503', r.statusCode);
fake.fault.read = false;
ok(fake.store.get(PATH).body === before && !!stored().auth && stored().appts.length === s0.appts.length, 'dati e protezione di accesso intatti', { uguale: fake.store.get(PATH).body === before });
r = await call(stateApi, null, null); ok(r.statusCode === 401, 'tornato disponibile: senza codice resta 401', r.statusCode);

console.log('== 5. Archivio non disponibile in scrittura ==');
s0 = fresh(); const before5 = fake.store.get(PATH).body; fake.fault.write = true;
r = await add({}); fake.fault.write = false;
ok(r.statusCode === 503 && !r.json.appts, 'la modifica risponde 503, non un falso successo', [r.statusCode, r.json.error]);
ok(fake.store.get(PATH).body === before5, 'archivio invariato', null);
r = await add({}); ok(r.statusCode === 200 && stored().appts.length === s0.appts.length + 1, 'ripetendo dopo il ripristino del servizio: salvata una volta', r.statusCode);

console.log('== 6. Migrazione con conservazione dei record ==');
fake.reset(); const v4 = C.seed('2026-12-07'); v4.v = 4; setCode(v4, A);
v4.clients = { '+39 333 000 0001': { ...v4.clients['+393330000001'] }, '340 5556677': C.newClient('Lucia', 'jona') }; v4.appts.forEach(a => { a.phone = '+39 333 000 0001'; }); v4.chats = { '340 5556677': [{ who: 'cli', text: 'ciao' }] };
fake.store.set(PATH, { body: JSON.stringify(v4), etag: '"v4"', at: new Date() });
r = await call(stateApi, null, A); st = stored(); const bk = [...fake.store.keys()].filter(k => /prima-della-migrazione-v4/.test(k));
ok(r.statusCode === 200 && st.v === C.VERSION, 'archivio portato alla versione attuale', [r.statusCode, st.v]);
ok(Object.keys(st.clients).sort().join() === '+393330000001,+393405556677' && st.appts.length === v4.appts.length && st.appts.every(a => a.phone === '+393330000001') && st.chats['+393405556677'].length === 1 && !!st.auth, 'tutti i record conservati, numeri convertiti, accesso intatto', Object.keys(st.clients));
ok(bk.length === 1 && JSON.parse(fake.store.get(bk[0]).body).v === 4, 'copia dell’archivio com’era prima della migrazione', bk);

console.log('== 11. Conflitti tra dispositivi ==');
fresh(); const devA = (await call(stateApi, null, J)).json, devB = (await call(stateApi, null, J)).json; const ap = devA.appts[0];
r = await call(action, { type: 'moveappt', appt: ap.id, ver: ap.ver, date: '2026-12-16', start: 900 }, J); ok(r.statusCode === 200, 'dispositivo A sposta l’appuntamento', r.statusCode);
r = await call(action, { type: 'moveappt', appt: ap.id, ver: devB.appts[0].ver, date: '2026-12-17', start: 600 }, J);
ok(r.statusCode === 409 && r.json.code === 'conflict' && !!r.json.fresh, 'dispositivo B, con i dati vecchi: conflitto segnalato, con i dati aggiornati', [r.statusCode, r.json.code]);
r = await call(action, { type: 'cancel', appt: ap.id, ver: devB.appts[0].ver }, J); ok(r.statusCode === 409 && r.json.code === 'conflict', 'dispositivo B annulla con i dati vecchi: conflitto', [r.statusCode, r.json.code]);
st = stored(); const cur = st.appts.find(x => x.id === ap.id); ok(cur.date === '2026-12-16' && cur.start === 900 && cur.status === 'booked', 'l’appuntamento è rimasto come l’ha lasciato A', [cur.date, cur.start, cur.status]);
r = await call(action, { type: 'cancel', appt: ap.id, ver: r.json.fresh.appts.find(x => x.id === ap.id).ver }, J); ok(r.statusCode === 200, 'B, con i dati aggiornati: annullamento riuscito', r.statusCode);

console.log('== Copie di sicurezza, ripristino, esportazione ==');
fresh(); await add({});                                   // prima modifica del giorno: copia giornaliera di com’era
let names = [...fake.store.keys()].filter(k => k.startsWith('lashlab/backup/'));
ok(names.length === 1 && /giornaliera/.test(names[0]) && JSON.parse(fake.store.get(names[0]).body).appts.length === stored().appts.length - 1, 'copia giornaliera creata alla prima modifica, con lo stato precedente', names);
await add({ start: 660 }); ok([...fake.store.keys()].filter(k => /giornaliera/.test(k)).length === 1, 'nessuna seconda copia nello stesso giorno', null);
r = await call(action, { type: 'backups' }, J); ok(r.statusCode === 403, 'elenco delle copie chiesto da un’operatrice → 403', r.statusCode);
r = await call(action, { type: 'restore', name: 'x.json' }, null); ok(r.statusCode === 401, 'ripristino senza codice → 401', r.statusCode);
r = await call(action, { type: 'backups' }, A); const bname = r.json.backups.find(b => /giornaliera/.test(b.name)).name; const nNow = stored().appts.length;
r = await call(action, { type: 'restore', name: bname }, A); st = stored();
ok(r.statusCode === 200 && st.appts.length === nNow - 2 && !!st.auth, 'ripristino della copia: archivio tornato allo stato precedente, accesso intatto', [r.statusCode, nNow, st.appts.length]);
ok([...fake.store.keys()].some(k => /prima-del-ripristino/.test(k)), 'prima del ripristino è stata salvata una copia dello stato corrente', null);
r = await call(action, { type: 'restore', name: '../state.json' }, A); ok(r.statusCode === 400, 'nome di copia non valido → 400', r.statusCode);
for (let i = 0; i < 8; i++) fake.store.set(`lashlab/backup/2026-0${i + 1}-01T00-00-00_giornaliera.json`, { body: '{}', etag: '"x"', at: new Date() });
const sx = stored(); sx.meta.backupAt = 0; fake.store.set(PATH, { body: JSON.stringify(sx), etag: '"y"', at: new Date() }); await add({ start: 720 });
const left = [...fake.store.keys()].filter(k => /2026-0\d-01/.test(k)).length;
const tot = [...fake.store.keys()].filter(k => k.startsWith('lashlab/backup/')).length;
ok(tot === 5 && left < 8, 'pulizia: le copie oltre i 30 giorni vengono eliminate, tenendo comunque le 5 più recenti', { vecchieRimaste: left, totale: tot });
r = await call(exportApi, null, J); ok(r.statusCode === 403, 'esportazione chiesta da un’operatrice → 403', r.statusCode);
r = await call(exportApi, null, A); const ex = r.json || JSON.parse(r.text);
ok(r.statusCode === 200 && ex.clients && ex.appts && !('auth' in ex) && !('opAuth' in ex) && !('vapid' in ex) && !('push' in ex) && !('cal' in ex), 'esportazione completa per l’amministratore, senza codici né chiavi', Object.keys(ex));

console.log('== Letture immediatamente successive alle scritture ==');
fresh(); let stale = 0;
for (let i = 0; i < 20; i++) { const q = await call(action, { type: 'client', phone: '+393330000001', patch: { flex: 1 + (i % 5) } }, J); const seen = (await call(stateApi, null, J)).json.clients['+393330000001'].flex; if (q.statusCode !== 200 || seen !== 1 + (i % 5)) stale++; }
ok(stale === 0, 'venti modifiche, ognuna riletta subito: sempre l’ultimo valore', { nonAggiornate: stale });

console.log('== Conflitti ETag ripetuti ed esaurimento dei tentativi ==');
s0 = fresh(); fake.fault.forceConflicts = 7; r = await add({});
ok(r.statusCode === 200 && fake.stats.conflicts === 7 && stored().appts.length === s0.appts.length + 1, 'sette conflitti di fila, poi la scrittura riesce: una sola prenotazione', [r.statusCode, fake.stats.conflicts]);
s0 = fresh(); process.env.LASHLAB_RETRIES = '5'; fake.fault.forceConflicts = 1000; const bef = fake.store.get(PATH).body; r = await add({}); fake.fault.forceConflicts = 0; delete process.env.LASHLAB_RETRIES;
ok(r.statusCode === 503 && !r.json.appts && fake.store.get(PATH).body === bef, 'tentativi esauriti: 503, nessun falso successo, archivio invariato', [r.statusCode, r.json.error]);

console.log('== Timeout con esito della scrittura incerto ==');
s0 = fresh(); fake.fault.lostAck = 1; r = await add({ idem: 'incerto-0001' });
ok(r.statusCode === 503, 'la scrittura riesce ma la risposta si perde: il programma non conferma (503)', r.statusCode);
ok(stored().appts.length === s0.appts.length + 1, 'nell’archivio la prenotazione c’è (esito incerto per chi ha chiamato)', stored().appts.length - s0.appts.length);
r = await add({ idem: 'incerto-0001' }); st = stored();
ok(r.statusCode === 200 && r.json.replayed === true && st.appts.length === s0.appts.length + 1 && st.chats['+393330000001'].filter(m => /ha fissato per te/.test(m.text)).length === 1, 'la stessa richiesta ripetuta: riconosciuta come già eseguita, nessun doppione, un solo messaggio', [r.statusCode, r.json.replayed, st.appts.length - s0.appts.length]);

console.log('== Messaggi in ingresso ripetuti ==');
s0 = fresh(); const msg = { phone: '+39 333 000 0001', text: 'Quanto costa?', mid: 'wamid.PROVA-0001' };
await call(message, msg, A); r = await call(message, msg, A); st = stored();
ok(r.statusCode === 200 && r.json.replayed === true && st.chats['+393330000001'].filter(m => m.who === 'cli').length === 1, 'lo stesso messaggio consegnato due volte: elaborato una volta', st.chats['+393330000001'].length);

console.log('== Corruzione dell’archivio ==');
for (const [nome, body] of [['testo troncato', '{"v":5,"appts":[{"id":'], ['non JSON', 'ciao'], ['struttura sbagliata', '{"v":5}'], ['versione futura', JSON.stringify({ ...C.seed('2026-12-07'), v: 99 })]]) {
  fake.reset(); fake.store.set(PATH, { body, etag: '"c"', at: new Date() });
  const r1 = await call(stateApi, null, null), r3 = await add({});
  ok(r1.statusCode === 503 && r3.statusCode === 503 && fake.store.get(PATH).body === body && fake.store.size === 1, `${nome}: operazioni sospese (503), nessun accesso, nessuna riscrittura, nessun dato dimostrativo`, [r1.statusCode, r3.statusCode, fake.store.size]);
}

console.log('== Stato risultante non coerente ==');
s0 = fresh(); const b6 = fake.store.get(PATH).body;
let thrown = null; try { await store.transact(async s => { s.appts.push({ ...s.appts[0], id: 'doppio-orario' }); return {}; }); } catch (e) { thrown = e.name; }
ok(thrown === 'StorageError' && fake.store.get(PATH).body === b6, 'una modifica che produrrebbe due appuntamenti sovrapposti viene fermata prima di scrivere', thrown);
thrown = null; try { await store.transact(async s => { s.clients['333 123'] = C.newClient('Formato Vecchio', 'jona'); return {}; }); } catch (e) { thrown = e.name; }
ok(thrown === 'StorageError' && fake.store.get(PATH).body === b6, 'idem per un numero non in formato +39…', thrown);

console.log('== Invio delle notifiche fallito dopo il salvataggio ==');
fresh(s => { s.push = { erodita: [{ endpoint: 'https://fcm.googleapis.com/fittizio-erodita', at: 1 }], jona: [{ endpoint: 'https://fcm.googleapis.com/fittizio-jona', at: 1 }] }; });
const realFetch = globalThis.fetch; let pushCalls = 0, pushOk = false; globalThis.fetch = async (u, o) => { if (String(u).startsWith('https://fcm.googleapis.com/')) { pushCalls++; if (!pushOk) throw new Error('rete assente'); return new Response('', { status: 201 }); } return realFetch(u, o); };
r = await call(message, { phone: '+39 347 222 0001', text: 'Buongiorno, vorrei fare le extension one to one, è la prima volta, mi chiamo Dora, sabato mattina', mid: 'wamid.PROVA-0002' }, A); st = stored();
ok(r.statusCode === 200 && st.requests.length === 1, 'la richiesta della nuova cliente è salvata anche se la notifica non parte', [r.statusCode, st.requests.length]);
ok(pushCalls === 2 && st.outbox.length === 2 && st.outbox.every(e => e.tries === 1), 'le due notifiche restano in coda, con il tentativo fallito annotato', [pushCalls, st.outbox.map(e => e.tries)]);
pushOk = true; await call(action, { type: 'client', phone: '+393330000001', patch: { flex: 2 } }, A); st = stored();
ok(st.outbox.length === 0 && pushCalls === 4, 'alla richiesta successiva vengono ritentate e consegnate: coda vuota', [st.outbox.length, pushCalls]);
globalThis.fetch = realFetch;

console.log('== Copie: impronta e allarme ==');
fresh(); await add({}); const bkn = [...fake.store.keys()].find(k => /giornaliera_[0-9a-f]{16}\.json$/.test(k));
ok(!!bkn, 'il nome della copia contiene l’impronta SHA-256 del contenuto', bkn);
fake.store.get(bkn).body = fake.store.get(bkn).body.replace('Chiara', 'Chiaro'); r = await call(action, { type: 'restore', name: bkn.slice('lashlab/backup/'.length) }, A);
ok(r.statusCode === 503 && /impronta/.test(r.json.error), 'una copia alterata non viene ripristinata', [r.statusCode, r.json.error]);
fresh(); const realPut = fake.put; fake.fault.write = false;
const sB = stored(); fake.store.set(PATH, { body: JSON.stringify(sB), etag: '"z"', at: new Date() });
store.setAdapter({ ...(await import('../lib/storage/blob.js')).blobAdapter(), write: async function (path, raw, o) { if (path.startsWith('lashlab/backup/')) throw new Error('spazio esaurito'); return (await import('../lib/storage/blob.js')).blobAdapter().write(path, raw, o); } });
r = await add({}); const sys = (await call(stateApi, null, A)).json.sys; store.setAdapter(null);
ok(r.statusCode === 200 && sys.backupError && /non riuscita/.test(sys.backupError.msg), 'copia giornaliera fallita: la modifica viene salvata e resta un allarme per l’amministratore', sys && sys.backupError);

console.log(`\n${pass} superati, ${fail} falliti`); process.exit(fail ? 1 : 0);
