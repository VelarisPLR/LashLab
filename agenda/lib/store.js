// Salvataggio dello stato: Vercel Blob (privato) in produzione, memoria in locale.
// Regola: un errore dell'archivio non crea mai dati dimostrativi, non cancella nulla e non toglie la protezione di accesso.
import { seed, migrate, VERSION } from './core.js';
const PATH = 'lashlab/state.json';
let mem = null;
const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
export class StorageError extends Error { constructor(m) { super(m); this.name = 'StorageError'; } }

export async function load() {
  if (!useBlob()) return (mem = mem || seed());
  const { get } = await import('@vercel/blob');
  let f;
  try { f = await get(PATH, { access: 'private', useCache: false }); }   // legge sempre l'ultima versione scritta
  catch (e) { if (/not.?found|404/i.test(String(e))) f = null; else { console.error('archivio: lettura fallita', String(e).slice(0, 200)); throw new StorageError('Archivio non raggiungibile'); } }
  if (!f || !f.stream) { const s = seed(undefined, process.env.LASHLAB_DEMO === '1'); await save(s); return s; }   // prima installazione: vuota, salvo ambiente dimostrativo
  let cur;
  try { cur = JSON.parse(await new Response(f.stream).text()); } catch (e) { throw new StorageError('Archivio illeggibile'); }
  if (!cur || typeof cur.v !== 'number') throw new StorageError('Archivio illeggibile');
  if (cur.v === VERSION) return cur;
  if (cur.v > VERSION) throw new StorageError('Archivio di una versione più recente del programma');
  const up = migrate(cur); if (up.v !== VERSION) throw new StorageError('Migrazione dei dati non disponibile'); await save(up); return up;
}
export async function save(state) {
  if (!useBlob()) { mem = state; return; }
  const { put } = await import('@vercel/blob');
  try { await put(PATH, JSON.stringify(state), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 0 }); }
  catch (e) { console.error('archivio: scrittura fallita', String(e).slice(0, 200)); throw new StorageError('Salvataggio non riuscito: riprova'); }
}
export const storage = () => (useBlob() ? 'blob' : 'memoria');
