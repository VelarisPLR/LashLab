// Adapter in memoria: sviluppo locale e prove. Stesse regole dell'adapter reale (versioni, scritture condizionali).
import { ConflictError } from './errors.js';
export function memoryAdapter() {
  const m = new Map(); let n = 0;
  return {
    name: 'memoria',
    async read(path) { const o = m.get(path); return o ? { raw: o.raw, etag: o.etag } : null; },
    async write(path, raw, { ifMatch, create, overwrite } = {}) {
      const cur = m.get(path);
      if (create && cur) throw new ConflictError();
      if (ifMatch != null && (!cur || cur.etag !== ifMatch)) throw new ConflictError();
      if (!create && ifMatch == null && !overwrite) throw new Error('scrittura incondizionata non ammessa');
      const etag = 'm' + (++n); m.set(path, { raw: String(raw), etag }); return etag;
    },
    async list(prefix) { return [...m.entries()].filter(([k]) => k.startsWith(prefix)).map(([path, o]) => ({ path, size: o.raw.length })); },
    async remove(paths) { for (const p of [].concat(paths)) m.delete(p); },
    _clear() { m.clear(); },
  };
}
