// Archivio simulato per le prove: riproduce il comportamento documentato di @vercel/blob
// (ETag, scritture condizionali ifMatch, allowOverwrite, get che restituisce null se manca). NON è la dipendenza reale.
// Ogni lettura e scrittura è indipendente e ha un piccolo ritardo casuale, come in rete.
import { createHash } from 'node:crypto';
export const store = new Map();              // pathname → { body, etag, at }. In lettura l'ETag è restituito in forma debole (W/"…"), come fa il vero Vercel Blob; ifMatch accetta solo la forma forte.
export const fault = { read: false, write: false, delay: [1, 8], lostAck: 0, forceConflicts: 0 };   // lostAck: N scritture riescono ma la risposta va persa; forceConflicts: N scritture condizionali falliscono
export const stats = { reads: 0, writes: 0, conflicts: 0 };
// Compatibilità con i test del revisore (setup, stored): stessa interfaccia del suo modulo simulato.
const MAIN = 'lashlab/state.json';
export let stored = null;
export function setup(x, failRead = false) { reset(); stored = JSON.stringify(x); store.set(MAIN, { body: stored, etag: tag(stored), at: new Date() }); fault.read = failRead; }
export function reset() { store.clear(); fault.read = fault.write = false; fault.lostAck = fault.forceConflicts = 0; stats.reads = stats.writes = stats.conflicts = 0; }
const wait = () => new Promise(r => setTimeout(r, fault.delay[0] + Math.random() * (fault.delay[1] - fault.delay[0])));
const tag = body => '"' + createHash('md5').update(body + Math.random()).digest('hex') + '"';
class BlobPreconditionFailedError extends Error { constructor() { super('Vercel Blob: Precondition failed: ETag mismatch.'); this.name = 'BlobPreconditionFailedError'; } }
export { BlobPreconditionFailedError };
export async function get(pathname) {
  await wait(); if (fault.read) throw new Error('503 simulated'); stats.reads++;
  const o = store.get(pathname); if (!o) return null;
  return { statusCode: 200, stream: new Response(o.body).body, headers: new Headers(), blob: { pathname, etag: 'W/' + o.etag, size: o.body.length, uploadedAt: o.at } };
}
export async function put(pathname, body, opt = {}) {
  await wait(); if (fault.write) throw new Error('503 simulated');
  const cur = store.get(pathname);
  if (opt.ifMatch != null && pathname === MAIN && fault.forceConflicts > 0) { fault.forceConflicts--; stats.conflicts++; throw new BlobPreconditionFailedError(); }
  if (opt.ifMatch != null && (!cur || cur.etag !== opt.ifMatch)) { stats.conflicts++; throw new BlobPreconditionFailedError(); }
  if (cur && !opt.allowOverwrite) throw new Error('Vercel Blob: This blob already exists, use `allowOverwrite: true` if you want to overwrite it.');
  const o = { body: String(body), etag: tag(String(body)), at: new Date() }; store.set(pathname, o); stats.writes++; if (pathname === MAIN) stored = o.body;
  if (pathname === MAIN && fault.lostAck > 0) { fault.lostAck--; throw new Error('timeout simulated: esito incerto'); }
  return { pathname, etag: o.etag, url: 'https://fake/' + pathname };
}
export async function list({ prefix = '' } = {}) { await wait(); return { blobs: [...store.entries()].filter(([k]) => k.startsWith(prefix)).map(([pathname, o]) => ({ pathname, size: o.body.length, uploadedAt: o.at, etag: o.etag })), hasMore: false }; }
export async function del(paths) { await wait(); for (const p of [].concat(paths)) store.delete(p); }
