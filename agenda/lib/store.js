// Persistenza dello stato, indipendente dal motore. Usa uno Storage Adapter (lib/storage): Vercel Private Blob in
// produzione, memoria in locale. Regole:
//  1. si legge l'ultima versione insieme al suo ETag; 2. si applica e si valida la modifica in memoria;
//  3. si scrive solo se nessun altro ha scritto nel frattempo; 4. in caso di conflitto si rilegge e si rivaluta tutto;
//  5. tentativi limitati, con attesa crescente e casuale; 6. si conferma solo a scrittura riuscita.
// Un errore dell'archivio non crea dati dimostrativi, non cancella nulla e non toglie la protezione di accesso.
import { createHash } from 'node:crypto';
import { seed, migrate, validate, VERSION } from './core.js';
import { StorageError, ConflictError } from './storage/errors.js';
import { blobAdapter } from './storage/blob.js';
import { memoryAdapter } from './storage/memory.js';
export { StorageError, ConflictError };
const PATH = 'lashlab/state.json', BK = 'lashlab/backup/', DAY = 86400000;
const keepDays = () => Math.max(7, Math.min(365, Number(process.env.LASHLAB_BACKUP_DAYS) || 30));
const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
let adapter = null, adapterKind = null;
export function getAdapter() { const kind = useBlob() ? 'blob' : 'memoria'; if (!adapter || adapterKind !== kind) { adapter = kind === 'blob' ? blobAdapter() : memoryAdapter(); adapterKind = kind; } return adapter; }
export function setAdapter(a) { adapter = a; adapterKind = useBlob() ? 'blob' : 'memoria'; }   // per le prove e per adapter futuri
const tags = new WeakMap();                      // stato caricato → ETag della stessa lettura
const sha = raw => createHash('sha256').update(raw).digest('hex');
const stamp = () => new Date().toISOString().slice(0, 19).replace(/:/g, '-');

// ---------- copie di sicurezza: nome con data, motivo e impronta SHA-256 del contenuto ----------
async function putBackup(label, raw) { const name = `${stamp()}_${label}_${sha(raw).slice(0, 16)}.json`; await getAdapter().write(BK + name, raw, { overwrite: true }); return name; }
export async function listBackups() { return (await getAdapter().list(BK)).map(b => ({ name: b.path.slice(BK.length), size: b.size })).sort((a, b) => b.name.localeCompare(a.name)); }
export async function readBackup(name) {
  if (!/^[\w.\-]+\.json$/.test(name || '')) return null;
  const f = await getAdapter().read(BK + name); if (!f) return null;
  const m = name.match(/_([0-9a-f]{16})\.json$/); if (m && sha(f.raw).slice(0, 16) !== m[1]) throw new StorageError('Copia di sicurezza alterata: l’impronta non corrisponde');
  return f.raw;
}
async function prune() {                         // conservazione configurabile; restano comunque le 5 copie più recenti
  const all = await listBackups(), limit = new Date(Date.now() - keepDays() * DAY).toISOString().slice(0, 10), old = all.slice(5).filter(b => /^\d{4}-/.test(b.name) && b.name.slice(0, 10) < limit);
  if (old.length) await getAdapter().remove(old.map(b => BK + b.name));
}

export async function load() {
  const a = getAdapter(), cur = await a.read(PATH);
  if (!cur) {                                     // prima installazione: vuota. Dati dimostrativi solo in locale o se richiesti esplicitamente
    const s = seed(undefined, !useBlob() || process.env.LASHLAB_DEMO === '1');
    try { tags.set(s, await a.write(PATH, JSON.stringify(s), { create: true })); return s; } catch (e) { if (e instanceof ConflictError) return load(); throw e; }
  }
  let st;
  try { st = JSON.parse(cur.raw); } catch (e) { console.error('archivio: contenuto illeggibile'); throw new StorageError('Archivio illeggibile: operazioni sospese'); }
  if (!st || typeof st !== 'object' || typeof st.v !== 'number' || !Array.isArray(st.appts) || typeof st.clients !== 'object') throw new StorageError('Archivio illeggibile: operazioni sospese');
  if (st.v > VERSION) throw new StorageError('Archivio di una versione più recente del programma');
  if (st.v < VERSION) {                           // migrazione: prima una copia di com'era, poi la conversione che conserva i record
    await putBackup(`prima-della-migrazione-v${st.v}`, cur.raw);
    st = migrate(st); if (st.v !== VERSION) throw new StorageError('Migrazione dei dati non disponibile');
    try { tags.set(st, await a.write(PATH, JSON.stringify(st), { ifMatch: cur.etag })); return st; } catch (e) { if (e instanceof ConflictError) return load(); throw e; }
  }
  tags.set(st, cur.etag); Object.defineProperty(st, '__raw', { value: cur.raw, enumerable: false });
  return st;
}
export async function save(state) {
  const etag = tags.get(state); if (etag === undefined) throw new StorageError('Stato non caricato dall’archivio');
  const problems = validate(state);               // integrità dello stato risultante, prima di scrivere
  if (problems.length) { console.error('archivio: stato non valido, scrittura rifiutata', problems.slice(0, 5)); throw new StorageError('Operazione interrotta: i dati risultanti non sono coerenti'); }
  const meta = state.meta = state.meta || {};
  const due = !meta.backupAt || Date.now() - meta.backupAt > DAY;
  if (due) {                                      // copia giornaliera dello stato precedente; se fallisce resta un allarme visibile
    try { if (state.__raw) meta.lastBackup = await putBackup('giornaliera', state.__raw); meta.backupAt = Date.now(); delete meta.backupError; }
    catch (e) { console.error('copie: copia giornaliera non riuscita', String(e).slice(0, 160)); meta.backupError = { at: Date.now(), msg: 'Copia di sicurezza giornaliera non riuscita' }; }
  }
  tags.set(state, await getAdapter().write(PATH, JSON.stringify(state), { ifMatch: etag }));
  if (due && !meta.backupError) { try { await prune(); } catch (e) { console.warn('copie: pulizia non riuscita', String(e).slice(0, 120)); } }
}
// Modifica sicura: legge, applica, salva; se un'altra operazione ha scritto nel frattempo, riparte dai dati nuovi.
// fn restituisce un oggetto; con { save: false } non si scrive nulla (lettura o richiesta rifiutata).
export async function transact(fn, { tries = Number(process.env.LASHLAB_RETRIES) || 60, budgetMs = 20000 } = {}) {
  const t0 = Date.now();
  for (let i = 0; i < tries; i++) {
    const state = await load(), out = await fn(state);
    if (out && out.save === false) return out;
    try { await save(state); return out; }
    catch (e) { if (!(e instanceof ConflictError)) throw e; if (Date.now() - t0 > budgetMs) break; await new Promise(r => setTimeout(r, 5 + Math.random() * Math.min(250, 15 * (i + 1)))); }   // attesa crescente e casuale
  }
  throw new StorageError('Sistema occupato: riprova tra qualche secondo');
}
export async function backupNow(label = 'manuale') { const cur = await getAdapter().read(PATH); if (!cur) throw new StorageError('Niente da copiare'); return putBackup(label, cur.raw); }
// Ripristino: salva prima una copia dello stato attuale, poi sostituisce l'archivio con la copia scelta (convertita se più vecchia).
export async function restore(name) {
  const raw = await readBackup(name); if (!raw) return { error: 'Copia non trovata' };
  let st; try { st = JSON.parse(raw); } catch { return { error: 'Copia illeggibile' }; }
  if (!st || typeof st.v !== 'number' || st.v > VERSION) return { error: 'Copia non compatibile con questa versione' };
  st = migrate(st); if (st.v !== VERSION) return { error: 'Copia non convertibile' };
  const bad = validate(st); if (bad.length) return { error: 'La copia contiene dati non coerenti: ' + bad[0] };
  const a = getAdapter(), cur = await a.read(PATH); if (cur) await putBackup('prima-del-ripristino', cur.raw);
  st.meta = { ...(st.meta || {}), restoredFrom: name, restoredAt: Date.now(), backupAt: Date.now() };
  try { await a.write(PATH, JSON.stringify(st), cur ? { ifMatch: cur.etag } : { create: true }); } catch (e) { if (e instanceof ConflictError) return { error: 'Archivio modificato durante il ripristino: riprova' }; throw e; }
  return { ok: true, clients: Object.keys(st.clients || {}).length, appts: (st.appts || []).length };
}
export const storage = () => getAdapter().name;
