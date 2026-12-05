// Solo ambiente di prova: verifica sul VERO Vercel Blob il contratto dello Storage Adapter e la concorrenza.
import { blobAdapter } from '../lib/storage/blob.js';
import { ConflictError } from '../lib/storage/errors.js';
export default async function handler(req, res) {
  const out = { env: process.env.LASHLAB_ENV || null, at: new Date().toISOString(), checks: [] };
  const ok = (c, n, g) => out.checks.push({ ok: !!c, name: n, got: c ? undefined : g });
  res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  if (process.env.LASHLAB_ENV !== 'staging') { res.statusCode = 403; return res.end(JSON.stringify({ error: 'solo ambiente di prova' })); }
  try {
    const a = blobAdapter(), run = Date.now().toString(36), P = `selftest/${run}/stato.json`, conflict = async f => { try { await f(); return false; } catch (e) { return e instanceof ConflictError; } };
    ok((await a.read(P)) === null, 'percorso inesistente: null');
    const e1 = await a.write(P, '{"n":1}', { create: true }); ok(typeof e1 === 'string' && e1.length > 0, 'creazione: restituisce ETag', e1);
    ok(await conflict(() => a.write(P, '{"n":9}', { create: true })), 'creazione su percorso esistente: conflitto');
    let r = await a.read(P); ok(r && r.raw === '{"n":1}' && r.etag === e1, 'lettura dopo la scrittura: stesso contenuto e stesso ETag', r);
    const e2 = await a.write(P, '{"n":2}', { ifMatch: e1 }); ok(e2 && e2 !== e1, 'scrittura condizionale con ETag corrente: riesce', [e1, e2]);
    r = await a.read(P); ok(r.raw === '{"n":2}' && r.etag === e2, 'lettura immediata dopo la sovrascrittura: ultima versione', r);
    ok(await conflict(() => a.write(P, '{"n":3}', { ifMatch: e1 })), 'scrittura con ETag superato: conflitto');
    r = await a.read(P); ok(r.raw === '{"n":2}', 'dopo il conflitto il contenuto e invariato', r.raw);
    // letture immediatamente successive alle scritture, 15 volte di seguito
    let stale = 0, tag = e2; for (let i = 0; i < 15; i++) { tag = await a.write(P, JSON.stringify({ i }), { ifMatch: tag }); const x = await a.read(P); if (x.raw !== JSON.stringify({ i }) || x.etag !== tag) stale++; }
    ok(stale === 0, '15 scritture ognuna riletta subito: mai una versione vecchia', { stale });
    // 20 scrittori concorrenti sulla stessa versione: uno solo vince
    const res20 = await Promise.all(Array.from({ length: 20 }, (_, i) => a.write(P, `{"w":${i}}`, { ifMatch: tag }).then(() => 'ok', e => e instanceof ConflictError ? 'conflitto' : 'errore:' + String(e.message).slice(0, 60))));
    const c20 = res20.reduce((m, x) => (m[x] = (m[x] || 0) + 1, m), {}); ok(c20.ok === 1 && c20.conflitto === 19, '20 scritture concorrenti sulla stessa versione: 1 riesce, 19 in conflitto', c20);
    // contatore con 50 incrementi concorrenti, ognuno con lettura-modifica-scrittura condizionale e ripetizione: nessun incremento perso
    const C = `selftest/${run}/contatore.json`; await a.write(C, '{"n":0,"ids":[]}', { create: true }); let conflicts = 0;
    const inc = async id => { for (let t = 0; t < 200; t++) { const cur = await a.read(C), s = JSON.parse(cur.raw); s.n++; s.ids.push(id); try { await a.write(C, JSON.stringify(s), { ifMatch: cur.etag }); return true; } catch (e) { if (!(e instanceof ConflictError)) throw e; conflicts++; await new Promise(z => setTimeout(z, 5 + Math.random() * Math.min(250, 15 * (t + 1)))); } } return false; };
    const t0 = Date.now(), done = await Promise.all(Array.from({ length: 50 }, (_, i) => inc(i))); const fin = JSON.parse((await a.read(C)).raw);
    ok(done.every(Boolean) && fin.n === 50 && new Set(fin.ids).size === 50, '50 modifiche concorrenti con ripetizione: tutte conservate, nessuna persa', { n: fin.n, distinti: new Set(fin.ids).size });
    out.concurrency = { conflittiRilevati: conflicts, millisecondi: Date.now() - t0 };
    const l = await a.list(`selftest/${run}/`); ok(l.length === 2, 'elenco per prefisso', l.map(x => x.path));
    await a.remove(l.map(x => x.path)); ok((await a.read(P)) === null && (await a.list(`selftest/${run}/`)).length === 0, 'eliminazione');
  } catch (e) { out.error = String(e && e.stack || e).slice(0, 600); }
  out.pass = out.checks.filter(c => c.ok).length; out.fail = out.checks.filter(c => !c.ok).length;
  res.statusCode = out.error || out.fail ? 500 : 200; res.end(JSON.stringify(out, null, 1));
}
