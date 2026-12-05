// SOLO ambiente di collaudo (LASHLAB_ENV=staging): stress test delle conversazioni contemporanee sul vero Vercel Blob.
// Azzera l'archivio di collaudo e usa soltanto dati sintetici. In produzione risponde 404.
import message from './message.js';
import * as C from '../lib/core.js';
import { transact, load } from '../lib/store.js';
const ph = i => '+39350' + String(1000000 + i);
const days = ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-22', '2026-12-23', '2026-12-29', '2026-12-30'], hours = ['10:00', '11:00', '12:00', '14:00', '15:00', '16:00'];
const dn = d => { const t = new Date(d + 'T00:00:00Z'); return ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'][t.getUTCDay()] + ' ' + t.getUTCDate() + ' dicembre'; };
const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
let HDR = {};
async function call(body) { const r = { setHeader() {}, end(s) { try { this.json = JSON.parse(s); } catch { this.text = s; } } }, t = Date.now(); await message({ method: 'POST', url: '/', headers: HDR, body }, r); r.ms = Date.now() - t; return r; }
async function fresh(n) { await transact(async s => { for (const k of Object.keys(s)) delete s[k]; const f = C.seed('2026-12-07'); f.appts = []; for (let i = 0; i < n; i++) f.clients[ph(i)] = C.newClient('Cliente ' + i, i % 2 ? 'erodita' : 'jona', { storica: true }); Object.assign(s, f); return { status: 200 }; }); }
export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  if (process.env.LASHLAB_ENV !== 'staging' || process.env.LASHLAB_DEMO !== '1') { res.statusCode = 404; return res.end('{"error":"non disponibile"}'); }
  try {
    const q = new URL(req.url, 'http://x').searchParams, s = q.get('s') || 'n', run = Date.now().toString(36), t0 = Date.now(); let rs, extra;
    if (s === 'etag') {   // diagnosi: l'ETag letto coincide con quello restituito dalla scrittura, anche per contenuti grandi?
      const { put, get, head } = await import('@vercel/blob'), O = { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 0 }, out = [];
      for (const kb of [1, 8, 40, 200]) {
        const P = `selftest/etag-${run}-${kb}.json`, raw = JSON.stringify({ pad: 'abcdefghij'.repeat(kb * 100) });
        const w = await put(P, raw, { ...O, allowOverwrite: false }), g = await get(P, { access: 'private', useCache: false }), h = await head(P).catch(e => ({ err: String(e.message).slice(0, 80) }));
        const txt = await new Response(g.stream).text(); const tryW = async tag => put(P, raw, { ...O, allowOverwrite: true, ifMatch: tag }).then(r => 'ok ' + r.etag, e => 'KO ' + e.name);
        const row = { kb, scritto: w.etag, letto: g.blob && g.blob.etag, head: h.etag || h.err, uguale: txt === raw }; row.ifMatch_letto = await tryW(row.letto); out.push(row);
      }
      const cur = await get('lashlab/state.json', { access: 'private', useCache: false }); const hs = await head('lashlab/state.json').catch(e => ({ err: String(e.message).slice(0, 80) }));
      return res.end(JSON.stringify({ prove: out, stato: cur ? { letto: cur.blob.etag, head: hs.etag || hs.err, size: cur.blob.size } : null }));
    }
    if (s === 'ai') {   // prenotazione standard con l'AI vera: testo libero → lista → tocco → conferma
      const { kpi } = await import('../lib/bot.js'); HDR = { 'x-vercel-oidc-token': req.headers['x-vercel-oidc-token'] || '' };
      const frasi = ['vorrei un refill volume giovedì pomeriggio', 'ciao! riusciamo a fare il refill volume venerdì dopo pranzo?', 'buongiorno, avrei bisogno del refill volume la settimana prossima, meglio di mattina'], esiti = [];
      await fresh(6); rs = [];
      for (let i = 0; i < frasi.length; i++) {
        const p = ph(i * 2), t = Date.now(); rs.push(await call({ phone: p, text: frasi[i], mid: `wamid.${run}-a${i}` }));
        let st = await load(), last = st.chats[p].at(-1), u = last.ui;
        if (u && u.type === 'list') { rs.push(await call({ phone: p, sel: u.items[0].id, mid: `wamid.${run}-b${i}` })); st = await load(); }
        const a = st.appts.find(x => x.phone === p);
        esiti.push({ frase: frasi[i], lista: !!(u && u.type === 'list'), prima_riga: u && u.items[0].title, prenotato: a ? a.date + ' ' + C.fmtTime(a.start) : null, messaggi: st.chats[p].length, ultimo: st.chats[p].at(-1).text.slice(0, 90), ms: Date.now() - t });
      }
      const st = await load(); HDR = {};
      return res.end(JSON.stringify({ archivio: 'Vercel Blob (collaudo)', ai: st.aiStatus || null, attesa_ms: Number(process.env.LASHLAB_AGG_MS ?? 4000), esiti, misure: kpi(st) }));
    }
    if (s === 'cinque') {
      const five = ['ciao', 'vorrei un refill volume', 'giovedì 10 dicembre', 'di pomeriggio', 'verso le 15']; await fresh(2); const T = Date.now();
      rs = await Promise.all(five.map((t, i) => call({ phone: ph(0), text: t, mid: `wamid.${run}-${i}`, ts: T + i })));
      const st = await load(), order = (st.chats[ph(0)] || []).filter(m => m.who === 'cli').map(m => five.indexOf(m.text));
      extra = { prova: '1 cliente, 5 messaggi consecutivi', attesa_ms: Number(process.env.LASHLAB_AGG_MS ?? 4000), messaggi_registrati: order.length, ordine_rispettato: order.join() === '0,1,2,3,4', risposte_dell_assistente: (st.chats[ph(0)] || []).filter(m => m.who === 'bot').length, prenotazioni: st.appts.map(a => a.date + ' ' + C.fmtTime(a.start)), rimasti_in_coda: Object.values(st.inbox || {}).flat().length };
    } else if (s === 'stesso') {
      await fresh(6); rs = await Promise.all([0, 2, 4].map(i => call({ phone: ph(i), text: 'vorrei un refill volume giovedì 10 dicembre alle 15:00', mid: `wamid.${run}-${i}` })));
      const st = await load(); extra = { prova: '3 clienti, stesso appuntamento', prenotazioni_salvate: st.appts.length, conferme_inviate: [0, 2, 4].filter(i => /Prenotato/.test(st.chats[ph(i)].at(-1).text)).length, avvisate_non_disponibile: [0, 2, 4].filter(i => /non c’è disponibilità/.test(st.chats[ph(i)].at(-1).text)).length };
    } else {
      const n = Math.min(100, Math.max(1, Number(q.get('n')) || 3)); await fresh(n);
      const want = Array.from({ length: n }, (_, i) => ({ d: days[Math.floor(i / 2 / hours.length) % days.length], h: hours[Math.floor(i / 2) % hours.length] }));
      rs = await Promise.all(want.map((w, i) => call({ phone: ph(i), text: `vorrei un refill volume ${dn(w.d)} alle ${w.h}`, mid: `wamid.${run}-${i}` })));
      const st = await load(), booked = st.appts.filter(a => a.status === 'booked');
      extra = { prova: `${n} conversazioni contemporanee, richieste diverse`, prenotazioni_salvate: booked.length, giuste_per_cliente: want.filter((w, i) => booked.some(a => a.phone === ph(i) && a.date === w.d && C.fmtTime(a.start) === w.h)).length,
        messaggi_persi: n - Object.values(st.chats).filter(m => m.some(x => x.who === 'cli')).length - Object.keys(st.inbox || {}).length, rimasti_in_coda: Object.values(st.inbox || {}).flat().length,
        conferme_senza_prenotazione: Object.entries(st.chats).filter(([p, m]) => m.some(x => x.who === 'bot' && /Prenotato/.test(x.text)) && !booked.some(a => a.phone === p)).length, sovrapposizioni: C.validate(st).filter(x => /sovrapp/.test(x)).length };
    }
    const ms = rs.map(r => r.ms);
    res.end(JSON.stringify({ archivio: 'Vercel Blob (collaudo)', ...extra, ricevuti: rs.length, elaborati: rs.filter(r => r.statusCode === 200).length, respinti: rs.filter(r => r.statusCode >= 400 && r.statusCode < 500).length, errori503: rs.filter(r => r.statusCode === 503).length, mediana_ms: pct(ms, 0.5), p95_ms: pct(ms, 0.95), max_ms: Math.max(...ms), durata_totale_ms: Date.now() - t0 }));
  } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: String(e && e.message || e) })); }
}
