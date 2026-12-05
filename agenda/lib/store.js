// Archivio dello stato: Vercel Blob (privato) in produzione, memoria in locale.
// Regole:
//  - ogni salvataggio dichiara la versione che aveva letto (ETag): se nel frattempo qualcun altro ha scritto,
//    viene rifiutato e l'operazione riparte dai dati aggiornati. Nessuna modifica viene sovrascritta in silenzio;
//  - un errore dell'archivio non crea dati dimostrativi, non cancella nulla e non toglie la protezione di accesso;
//  - copia di sicurezza quotidiana e prima di ogni migrazione o ripristino, conservata 30 giorni.
import { seed, migrate, VERSION } from './core.js';
const PATH = 'lashlab/state.json', BK = 'lashlab/backup/', KEEP_DAYS = 30, DAY = 86400000;
const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
export class StorageError extends Error { constructor(m) { super(m); this.name = 'StorageError'; } }
export class ConflictError extends Error { constructor() { super('Archivio modificato da un’altra operazione'); this.name = 'ConflictError'; } }
const tags = new WeakMap();                      // stato caricato → versione letta
const mem = { json: null, ver: 0, backups: new Map() };   // archivio in memoria (sviluppo e prove), con le stesse regole
const sdk = () => import('@vercel/blob');
const OPT = { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 0 };
const isPre = e => e && (e.name === 'BlobPreconditionFailedError' || /precondition/i.test(String(e.message || e)));
const text = async f => new Response(f.stream).text();

async function readRaw() {
  if (!useBlob()) return mem.json == null ? null : { raw: mem.json, etag: String(mem.ver) };
  const { get } = await sdk();
  let f;
  try { f = await get(PATH, { access: 'private', useCache: false }); }   // sempre l'ultima versione scritta
  catch (e) { if (/not.?found|404/i.test(String(e))) return null; console.error('archivio: lettura fallita', String(e).slice(0, 200)); throw new StorageError('Archivio non raggiungibile'); }
  if (!f || !f.stream) return null;
  try { return { raw: await text(f), etag: f.blob && f.blob.etag }; } catch (e) { throw new StorageError('Archivio non raggiungibile'); }
}
async function writeRaw(raw, etag) {             // etag assente = prima creazione: non deve esistere già
  if (!useBlob()) { if ((etag == null && mem.json != null) || (etag != null && etag !== String(mem.ver))) throw new ConflictError(); mem.json = raw; mem.ver++; return String(mem.ver); }
  const { put } = await sdk();
  try { const r = await put(PATH, raw, etag == null ? { ...OPT, allowOverwrite: false } : { ...OPT, allowOverwrite: true, ifMatch: etag }); return r.etag; }
  catch (e) { if (isPre(e) || (etag == null && /exist|overwrite/i.test(String(e.message || e)))) throw new ConflictError(); console.error('archivio: scrittura fallita', String(e).slice(0, 200)); throw new StorageError('Salvataggio non riuscito: riprova'); }
}
const stamp = () => new Date().toISOString().slice(0, 19).replace(/:/g, '-');
async function putBackup(name, raw) {
  if (!useBlob()) { mem.backups.set(name, raw); return; }
  const { put } = await sdk(); await put(BK + name, raw, { ...OPT, allowOverwrite: true });
}
export async function listBackups() {
  if (!useBlob()) return [...mem.backups.entries()].map(([name, raw]) => ({ name, size: raw.length })).sort((a, b) => b.name.localeCompare(a.name));
  const { list } = await sdk(); const r = await list({ prefix: BK, limit: 1000 });
  return r.blobs.map(b => ({ name: b.pathname.slice(BK.length), size: b.size, at: b.uploadedAt })).sort((a, b) => b.name.localeCompare(a.name));
}
async function prune() {                         // tiene 30 giorni, e comunque le 5 copie più recenti
  try {
    const all = await listBackups(), limit = new Date(Date.now() - KEEP_DAYS * DAY).toISOString().slice(0, 10), old = all.slice(5).filter(b => b.name.slice(0, 10) < limit && /^\d{4}-/.test(b.name));
    if (!old.length) return; if (!useBlob()) { old.forEach(b => mem.backups.delete(b.name)); return; }
    const { del } = await sdk(); await del(old.map(b => BK + b.name));
  } catch (e) { console.warn('copie: pulizia non riuscita', String(e).slice(0, 120)); }
}

export async function load() {
  const cur = await readRaw();
  if (!cur) {                                     // prima installazione: vuota, salvo ambiente dimostrativo o locale
    const s = seed(undefined, !useBlob() || process.env.LASHLAB_DEMO === '1');
    try { tags.set(s, await writeRaw(JSON.stringify(s), null)); return s; } catch (e) { if (e instanceof ConflictError) return load(); throw e; }
  }
  let st;
  try { st = JSON.parse(cur.raw); } catch (e) { throw new StorageError('Archivio illeggibile'); }
  if (!st || typeof st.v !== 'number') throw new StorageError('Archivio illeggibile');
  if (st.v > VERSION) throw new StorageError('Archivio di una versione più recente del programma');
  if (st.v < VERSION) {                           // migrazione: prima una copia di com'era, poi la conversione che conserva i record
    const from = st.v; await putBackup(`${stamp()}_prima-della-migrazione-v${from}.json`, cur.raw);
    st = migrate(st); if (st.v !== VERSION) throw new StorageError('Migrazione dei dati non disponibile');
    try { tags.set(st, await writeRaw(JSON.stringify(st), cur.etag)); return st; } catch (e) { if (e instanceof ConflictError) return load(); throw e; }
  }
  tags.set(st, cur.etag); Object.defineProperty(st, '__raw', { value: cur.raw, enumerable: false });
  return st;
}
export async function save(state) {
  const etag = tags.get(state); if (etag === undefined) throw new StorageError('Stato non caricato dall’archivio');
  state.meta = state.meta || {};
  const due = !state.meta.backupAt || Date.now() - state.meta.backupAt > DAY;
  if (due && state.__raw) { try { await putBackup(`${stamp()}_giornaliera.json`, state.__raw); state.meta.backupAt = Date.now(); } catch (e) { console.error('copie: copia giornaliera non riuscita', String(e).slice(0, 160)); } }
  else if (due) state.meta.backupAt = Date.now();
  const raw = JSON.stringify(state);
  tags.set(state, await writeRaw(raw, etag));
  if (due) await prune();
}
// Esegue una modifica in modo sicuro: legge, applica, salva; se un'altra operazione ha scritto nel frattempo, riparte dai dati nuovi.
// fn restituisce un oggetto; con { save: false } non si scrive nulla (lettura o richiesta rifiutata).
export async function transact(fn, { tries = 60, budgetMs = 20000 } = {}) {
  const t0 = Date.now();
  for (let i = 0; i < tries; i++) {
    const state = await load(), out = await fn(state);
    if (out && out.save === false) return out;
    try { await save(state); return out; }
    catch (e) { if (!(e instanceof ConflictError)) throw e; if (Date.now() - t0 > budgetMs) break; await new Promise(r => setTimeout(r, 5 + Math.random() * Math.min(200, 15 * (i + 1)))); }
  }
  throw new StorageError('Sistema occupato: riprova tra qualche secondo');
}
export async function backupNow(label = 'manuale') { const cur = await readRaw(); if (!cur) throw new StorageError('Niente da copiare'); const name = `${stamp()}_${label}.json`; await putBackup(name, cur.raw); return name; }
export async function readBackup(name) {
  if (!/^[\w.\-]+\.json$/.test(name || '')) return null;
  if (!useBlob()) return mem.backups.get(name) || null;
  const { get } = await sdk(); const f = await get(BK + name, { access: 'private', useCache: false }); return f && f.stream ? text(f) : null;
}
// Ripristino: salva prima una copia dello stato attuale, poi sostituisce l'archivio con la copia scelta (convertita se più vecchia).
export async function restore(name) {
  const raw = await readBackup(name); if (!raw) return { error: 'Copia non trovata' };
  let st; try { st = JSON.parse(raw); } catch { return { error: 'Copia illeggibile' }; }
  if (!st || typeof st.v !== 'number' || st.v > VERSION) return { error: 'Copia non compatibile con questa versione' };
  st = migrate(st); if (st.v !== VERSION) return { error: 'Copia non convertibile' };
  const cur = await readRaw(); if (cur) await putBackup(`${stamp()}_prima-del-ripristino.json`, cur.raw);
  st.meta = { ...(st.meta || {}), restoredFrom: name, restoredAt: Date.now() };
  try { await writeRaw(JSON.stringify(st), cur ? cur.etag : null); } catch (e) { if (e instanceof ConflictError) return { error: 'Archivio modificato durante il ripristino: riprova' }; throw e; }
  return { ok: true, clients: Object.keys(st.clients || {}).length, appts: (st.appts || []).length };
}
export const storage = () => (useBlob() ? 'blob' : 'memoria');
export const _resetMemory = () => { mem.json = null; mem.ver = 0; mem.backups.clear(); };   // solo per le prove
