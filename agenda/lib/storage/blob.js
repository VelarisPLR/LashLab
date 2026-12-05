// Adapter per Vercel Private Blob. Letture sempre senza cache; scritture sull'archivio operativo sempre condizionali.
import { StorageError, ConflictError } from './errors.js';
const OPT = { access: 'private', addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 0 };
const sdk = () => import('@vercel/blob');
const isPre = e => e && (e.name === 'BlobPreconditionFailedError' || /precondition/i.test(String(e.message || e)));
const isMissing = e => e && (e.name === 'BlobNotFoundError' || /not.?found|404/i.test(String(e.message || e)));
export function blobAdapter() {
  return {
    name: 'blob',
    async read(path) {
      const { get } = await sdk(); let f;
      try { f = await get(path, { access: 'private', useCache: false }); }
      catch (e) { if (isMissing(e)) return null; console.error('archivio: lettura fallita', String(e).slice(0, 200)); throw new StorageError('Archivio non raggiungibile'); }
      if (!f || !f.stream) return null;
      // in lettura Vercel Blob restituisce l'ETag in forma debole (W/"…"), che ifMatch non accetta: si usa la forma forte, identica a quella restituita dalla scrittura
      const etag = f.blob && f.blob.etag && String(f.blob.etag).replace(/^W\//, ''); if (!etag) throw new StorageError('Archivio senza versione: lettura non utilizzabile');
      try { return { raw: await new Response(f.stream).text(), etag }; } catch (e) { throw new StorageError('Archivio non raggiungibile'); }
    },
    async write(path, raw, { ifMatch, create, overwrite } = {}) {
      const { put } = await sdk();
      if (!create && ifMatch == null && !overwrite) throw new Error('scrittura incondizionata non ammessa');
      try { const r = await put(path, raw, create ? { ...OPT, allowOverwrite: false } : ifMatch != null ? { ...OPT, allowOverwrite: true, ifMatch } : { ...OPT, allowOverwrite: true }); return r.etag; }
      catch (e) { if (isPre(e) || (create && /exist|overwrite/i.test(String(e.message || e)))) throw new ConflictError(); console.error('archivio: scrittura fallita', String(e).slice(0, 200)); throw new StorageError('Salvataggio non riuscito: riprova'); }
    },
    async list(prefix) { const { list } = await sdk(); const out = []; let cursor; do { const r = await list({ prefix, limit: 1000, cursor }); out.push(...r.blobs.map(b => ({ path: b.pathname, size: b.size }))); cursor = r.hasMore ? r.cursor : null; } while (cursor); return out; },
    async remove(paths) { const { del } = await sdk(); const a = [].concat(paths); if (a.length) await del(a); },
  };
}
