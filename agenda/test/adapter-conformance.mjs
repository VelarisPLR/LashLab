// Prove di conformità dello Storage Adapter: valgono per qualsiasi adapter (memoria, Vercel Blob, in futuro PostgreSQL).
// Uso: node test/adapter-conformance.mjs            → adapter in memoria e adapter Blob sull'archivio simulato
//      import { conformance } e passare il proprio adapter per provarne uno nuovo.
process.env.LASHLAB_AGG_MS ??= '0';   // nelle prove l'attesa di aggregazione è azzerata, salvo dove è lei l'oggetto della prova
import { ConflictError } from '../lib/storage/errors.js';
export async function conformance(make, label) {
  let pass = 0, fail = 0; const ok = (c, n, g) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} | [${label}] ${n}${c ? '' : ' | ' + JSON.stringify(g)}`); };
  const a = await make(), P = 'conformita/prova-' + Math.random().toString(16).slice(2) + '.json';
  const throwsConflict = async f => { try { await f(); return false; } catch (e) { return e instanceof ConflictError; } };
  ok((await a.read(P)) === null, 'percorso inesistente → null');
  const e1 = await a.write(P, '{"n":1}', { create: true }); ok(typeof e1 === 'string' && e1.length > 0, 'creazione → restituisce un ETag', e1);
  ok(await throwsConflict(() => a.write(P, '{"n":9}', { create: true })), 'creazione di un percorso esistente → conflitto');
  let r = await a.read(P); ok(r && r.raw === '{"n":1}' && r.etag === e1, 'lettura subito dopo la scrittura: contenuto ed ETag della scrittura', r);
  const e2 = await a.write(P, '{"n":2}', { ifMatch: e1 }); ok(e2 && e2 !== e1, 'scrittura condizionale con ETag corrente → riesce e cambia ETag', [e1, e2]);
  r = await a.read(P); ok(r.raw === '{"n":2}' && r.etag === e2, 'lettura immediata dopo la sovrascrittura: ultima versione, non una copia vecchia', r);
  ok(await throwsConflict(() => a.write(P, '{"n":3}', { ifMatch: e1 })), 'scrittura condizionale con ETag superato → conflitto');
  r = await a.read(P); ok(r.raw === '{"n":2}', 'dopo il conflitto il contenuto è invariato', r.raw);
  let threw = false; try { await a.write(P, '{"n":4}', {}); } catch (e) { threw = true; } ok(threw, 'scrittura senza condizione sull’archivio → rifiutata');
  // venti scrittori concorrenti sulla stessa versione: uno solo vince
  const res = await Promise.all(Array.from({ length: 20 }, (_, i) => a.write(P, `{"w":${i}}`, { ifMatch: e2 }).then(() => 'ok', e => e instanceof ConflictError ? 'conflitto' : 'errore')));
  ok(res.filter(x => x === 'ok').length === 1 && res.filter(x => x === 'conflitto').length === 19, 'venti scritture concorrenti sulla stessa versione: una riesce, diciannove in conflitto', res.reduce((m, x) => (m[x] = (m[x] || 0) + 1, m), {}));
  await a.write(P.replace('prova', 'copia'), 'x', { overwrite: true }); const l = await a.list('conformita/');
  ok(l.some(x => x.path === P) && l.some(x => x.path === P.replace('prova', 'copia')), 'elenco per prefisso', l.map(x => x.path));
  await a.remove([P, P.replace('prova', 'copia')]); ok((await a.read(P)) === null, 'eliminazione');
  return { pass, fail };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const { memoryAdapter } = await import('../lib/storage/memory.js'); const { blobAdapter } = await import('../lib/storage/blob.js');
  const fake = await import('@vercel/blob'); if (!fake.fault) { console.error('Serve l’archivio simulato: bash test/prepara-prove.sh'); process.exit(2); }
  const a = await conformance(() => memoryAdapter(), 'memoria'), b = await conformance(() => blobAdapter(), 'blob simulato');
  console.log(`\n${a.pass + b.pass} superati, ${a.fail + b.fail} falliti`); process.exit(a.fail + b.fail ? 1 : 0);
}
