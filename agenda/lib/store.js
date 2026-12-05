// Salvataggio dello stato: Vercel Blob (privato) in produzione, memoria in locale.
import { seed, VERSION } from './core.js';
const PATH = 'lashlab/state.json';
let mem = null;
const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;

export async function load() {
  if (!useBlob()) return (mem = mem || seed());
  const { get } = await import('@vercel/blob');
  try {
    const f = await get(PATH, { access: 'private', useCache: false });   // legge sempre l'ultima versione scritta
    if (f && f.stream) { const cur = JSON.parse(await new Response(f.stream).text()); if (cur.v === VERSION) return cur; const fresh = seed(); fresh.auth = cur.auth; fresh.opAuth = cur.opAuth; fresh.cal = cur.cal; fresh.vapid = cur.vapid; fresh.push = cur.push; await save(fresh); return fresh; }
  } catch (e) { if (!/not.?found|404/i.test(String(e))) console.warn('blob get', String(e).slice(0, 200)); }
  const s = seed(); await save(s); return s;
}
export async function save(state) {
  if (!useBlob()) { mem = state; return; }
  const { put } = await import('@vercel/blob');
  await put(PATH, JSON.stringify(state), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 0 });
}
export const storage = () => (useBlob() ? 'blob' : 'memoria');
