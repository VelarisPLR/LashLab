// Coda dei messaggi in ingresso (Rev.02D). Sta nell'archivio, quindi sopravvive a riavvii ed errori.
// Clienti diverse procedono in parallelo; i messaggi della stessa cliente sono elaborati in ordine, uno alla volta,
// e quelli ravvicinati vengono capiti insieme (una sola risposta).
import { handle, select, flowSubmit } from './bot.js';
const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
export const aggMs = () => num(process.env.LASHLAB_AGG_MS, 4000, 0, 10000);            // attesa di aggregazione (3–5 s consigliati)
export const staleMs = () => num(process.env.LASHLAB_STALE_MS, 30000, 1000, 600000);    // oltre questo tempo una coda è "rimasta indietro"
export const maxQueue = () => num(process.env.LASHLAB_MAX_QUEUE, 20, 1, 200);           // messaggi in attesa per cliente
export const maxSweep = () => num(process.env.LASHLAB_MAX_SWEEP, 3, 0, 50);             // code arretrate recuperate per chiamata

// Mette in coda. Ritorna 'dup' (già visto), 'full' (troppi in attesa) oppure la voce inserita.
// payload: { text } per il testo libero, { sel } per un pulsante o una riga di lista, { flow } per un modulo.
export function enqueue(state, phone, payload, mid, ts) {
  const inbox = state.inbox = state.inbox || {}, q = inbox[phone] = inbox[phone] || [], now = Date.now();
  if (mid && (q.some(x => x.mid === mid) || (state.idem && state.idem['msg:' + mid]))) return 'dup';
  if (q.length >= maxQueue()) return 'full';
  const seq = state.inboxSeq = (state.inboxSeq || 0) + 1;
  const item = { seq, mid: mid || null, ...payload, ts: Number.isFinite(ts) && ts > 0 ? ts : now, at: now };
  q.push(item); return item;
}
// Elabora tutta la coda di una cliente, in ordine di invio. Ritorna quanti messaggi ha elaborato e quanti erano in ritardo.
export async function drain(state, phone, auth) {
  const q = (state.inbox || {})[phone]; if (!q || !q.length) return { n: 0, late: 0 };
  q.sort((a, b) => a.ts - b.ts || a.seq - b.seq);
  const last = state.inboxLast = state.inboxLast || {}, late = q.filter(x => x.ts < (last[phone] || 0)).length;
  // i testi ravvicinati si capiscono insieme; selezioni e moduli sono elaborati uno per uno, nell'ordine, senza AI
  const groups = []; for (const x of q) { if (x.sel || x.flow) groups.push(x); else { const g = groups[groups.length - 1]; if (g && g.texts) g.texts.push(x.text); else groups.push({ texts: [x.text] }); } }
  for (const g of groups) { if (g.texts) await handle(state, phone, g.texts.join(' '), auth, g.texts); else if (g.sel) select(state, phone, g.sel); else flowSubmit(state, phone, g.flow); }
  const idem = state.idem = state.idem || {}, t = Date.now();
  for (const x of q) if (x.mid) idem['msg:' + x.mid] = t;
  for (const k of Object.keys(idem)) if (t - idem[k] > 86400000) delete idem[k];
  last[phone] = Math.max(last[phone] || 0, q[q.length - 1].ts);
  const keys = Object.keys(last); if (keys.length > 500) keys.sort((a, b) => last[a] - last[b]).slice(0, keys.length - 500).forEach(k => delete last[k]);
  delete state.inbox[phone]; return { n: q.length, late };
}
// È il turno di chi ha messo in coda l'ultimo messaggio; gli altri lasciano fare a lui.
export const isLast = (state, phone, seq) => { const q = (state.inbox || {})[phone]; return !!q && q.length > 0 && Math.max(...q.map(x => x.seq)) === seq; };
// Code rimaste indietro (chi doveva elaborarle si è interrotto): si recuperano alla prima occasione.
export const stale = (state, except) => Object.entries(state.inbox || {}).filter(([p, q]) => p !== except && q.length && Date.now() - Math.max(...q.map(x => x.at)) > staleMs()).map(([p]) => p).slice(0, maxSweep());
export const backlog = state => Object.values(state.inbox || {}).reduce((n, q) => n + q.length, 0);
