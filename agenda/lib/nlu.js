// Comprensione dei messaggi: prima regole in italiano (gratis e immediate),
// poi, se serve, un modello AI che restituisce gli stessi campi.
import { addDays, weekday, pad } from './core.js';

const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
const WD = { domenica: 0, lunedi: 1, martedi: 2, mercoledi: 3, giovedi: 4, venerdi: 5, sabato: 6 };
const MO = { gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6, luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12 };
const hm = (h, m) => Number(h) * 60 + Number(m || 0);

export function empty() { return { intent: 'unknown', service: null, cat: null, kind: null, type: null, date: null, dateFrom: null, band: null, from: null, to: null, time: null, choice: null, name: null, usual: false }; }

export function parseRules(text, today) {
  const t = norm(text), r = empty();
  // sì / no / nessuno
  const yes = /^(si|ok|okay|va bene|va benissimo|confermo|confermato|perfetto|certo|certamente|esatto|d accordo|ci saro|ci sono)\b/.test(t);
  const no = /^(no|non)\b/.test(t);
  // intenzione
  if (/\b(annull|disdi|disdett|cancell)|non (posso|riesco) (piu )?(venire|esserci)/.test(t)) r.intent = 'cancel';
  // "non voglio annullare", "non devo disdire": la negazione ribalta la richiesta
  if (/\bnon (voglio|vorrei|devo|intendo|ho intenzione di|posso|la voglio|lo voglio)( piu| mica| proprio)? (annull|disdi|cancell)|\bnon annull|\bnon disdi|\bnon cancell/.test(t)) r.intent = 'keep';
  else if (/\b(spost|cambi(o|are|amo)|anticip|posticip|rimand|rinvi)|altro giorno|altra data|altro orario|imprevisto|non (ce la faccio|riesco) (per|a venire)/.test(t)) r.intent = 'move';
  else if (/nessun[oa]?\b|altri orari|altre date|altro orario|non mi va(nno)? bene|non riesco in quest/.test(t)) r.intent = 'none';
  else if (/quanto cost|prezz|listino|quanto viene|costo/.test(t)) r.intent = 'price';
  else if (/\bdove\b|indirizzo|come arriv|dove siete|posizione/.test(t)) r.intent = 'where';
  else if (/parlare con|una persona|operatrice|richiam|chiamatemi/.test(t)) r.intent = 'human';
  else if (/prenot|appuntament|vorrei|volevo|mi serve|avrei bisogno|posto|disponibil|refill|ritocco|fare (le|il|la|un)/.test(t)) r.intent = 'book';
  else if (yes) r.intent = 'yes';
  else if (no) r.intent = 'no';
  else if (/^(ciao|buongiorno|buonasera|salve|hey|ehi)\b/.test(t)) r.intent = 'greet';

  // trattamento
  const refill = /refill|ritocco|riempimento/.test(t), first = /prima (applicazione|volta)|mai fatt|nuova applicazione|applicazione/.test(t);
  const type = /one to one|one2one|classic|\b1 ?[:a] ?1\b|\boto\b/.test(t) ? 'oto' : /volume/.test(t) ? 'vol' : /special|mega/.test(t) ? 'spe' : null;
  if (/microneedling|micro needling|needling/.test(t)) r.service = 'micro';
  else if (/henne|hennè/.test(t)) r.service = refill ? 're-henne' : 'henne';
  else if (/laminazione|laminare/.test(t)) r.service = 'lam-sop';
  else if (/extension|extention|ciglia|lash/.test(t) || type || refill || first) {
    r.cat = 'ext'; r.kind = refill ? 're' : first ? 'pa' : null; r.type = type;
    if (r.kind && r.type) r.service = `${r.kind}-${r.type}`;
  } else if (/sopraccigli/.test(t)) r.cat = 'brow';
  if ((r.service || r.cat) && ['unknown', 'greet', 'yes'].includes(r.intent)) r.intent = 'book';

  if (/\b(il |al )?solito\b|come sempre|come l altra volta|come l ultima volta/.test(t)) { r.usual = true; if (['unknown', 'greet', 'yes'].includes(r.intent)) r.intent = 'book'; }
  // giorno
  let m;
  if (/\boggi\b/.test(t)) r.date = today;
  else if (/dopodomani|dopo domani/.test(t)) r.date = addDays(today, 2);
  else if (/\bdomani\b/.test(t)) r.date = addDays(today, 1);
  // una data scritta per esteso vince sul nome del giorno ("martedì 15 dicembre" è il 15, non il primo martedì)
  else if ((m = t.match(/\b(\d{1,2}) (gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\b/))) r.date = ymd(today, MO[m[2]], Number(m[1]));
  else if ((m = t.match(/\b(\d{1,2})[\/\-](\d{1,2})\b/))) r.date = ymd(today, Number(m[2]), Number(m[1]));
  else if ((m = t.match(/\b(lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica)\b/))) { let d = (WD[m[1]] - weekday(today) + 7) % 7; if (d === 0) d = 7; if (/prossim[oa]|settimana prossima/.test(t) && d < 7 - weekday(today)) d += 7; r.date = addDays(today, d); }
  else if ((m = t.match(/\bil (\d{1,2})\b(?! ?[:.]\d)/))) { const d = Number(m[1]); let [y, mo] = today.split('-').map(Number); if (d < Number(today.slice(8))) mo++; r.date = ymd(today, mo > 12 ? 1 : mo, d); }

  if (!r.date && /settimana prossima|prossima settimana/.test(t)) r.dateFrom = addDays(today, ((8 - weekday(today)) % 7) || 7);
  else if (!r.date && /questa settimana|in settimana/.test(t)) r.dateFrom = today;
  // orario
  if ((m = t.match(/(dopo le|dalle|non prima delle) (\d{1,2})(?:[:.](\d{2}))?/))) r.from = hm(m[2], m[3]);
  if ((m = t.match(/(prima delle|entro le|fino alle|non oltre le) (\d{1,2})(?:[:.](\d{2}))?/))) r.to = hm(m[2], m[3]);
  if (r.from == null && r.to == null && (m = t.match(/(?:alle|per le|verso le|ore|h) (\d{1,2})(?:[:.](\d{2}))?|\b(\d{1,2})[:.](\d{2})\b/))) r.time = m[1] != null ? hm(m[1], m[2]) : hm(m[3], m[4]);
  for (const k of ['from', 'to', 'time']) if (r[k] != null && r[k] < 8 * 60) r[k] += 12 * 60;      // "alle 3" = 15:00
  if (/mattin/.test(t)) r.band = 'am'; else if (/pomeriggio|dopo pranzo/.test(t)) r.band = 'pm'; else if (/\bsera\b|tardi|dopo il lavoro/.test(t)) { r.band = 'pm'; if (r.from == null) r.from = 17 * 60; }

  // scelta tra le opzioni proposte
  if ((m = t.match(/^(?:la |il |l |opzione |numero )?(1|2|3|uno|due|tre)\b/) || t.match(/\b(?:la|il|l|opzione|numero) (1|2|3|prim[ao]|second[ao]|terz[ao])\b/) || t.match(/^(prim[ao]|second[ao]|terz[ao])\b/))) r.choice = { 1: 1, 2: 2, 3: 3, prima: 1, primo: 1, seconda: 2, secondo: 2, terza: 3, terzo: 3, uno: 1, due: 2, tre: 3 }[m[1]];
  // nome
  if ((m = text.trim().match(/(?:mi chiamo|sono|il mio nome [eè])\s+([A-Za-zÀ-ÿ]+(?:\s+[A-Za-zÀ-ÿ]+)?)/i))) r.name = cap(m[1]);
  return r;
}
const cap = s => s.split(/\s+/).map(w => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');
function ymd(today, mo, d) { let y = Number(today.slice(0, 4)); const c = `${y}-${pad(mo)}-${pad(d)}`; return c < today ? `${y + 1}-${pad(mo)}-${pad(d)}` : c; }
export const asName = text => { const w = text.trim().replace(/[^A-Za-zÀ-ÿ\s]/g, '').split(/\s+/).filter(Boolean).slice(0, 2); return w.length ? cap(w.join(' ')) : null; };
export const hasInfo = r => r.intent !== 'unknown' || r.service || r.cat || r.date || r.dateFrom || r.band || r.from != null || r.to != null || r.time != null || r.choice || r.name || r.usual;

// --- modello AI (opzionale): stessi campi, restituiti come JSON ---
export let aiLast = null;   // esito dell'ultima chiamata: 'ok', 'card' (manca il metodo di pagamento), 'error'
export async function parseAI(text, ctx, auth) {
  if (!auth) return null;
  const sys = `Sei l'analizzatore dei messaggi WhatsApp di un centro estetico italiano. Oggi è ${ctx.today} (${ctx.weekday}). Restituisci SOLO un oggetto JSON con i campi:
intent: uno tra book, move, cancel, yes, no, none, price, where, human, greet, unknown ("none" = rifiuta le opzioni proposte o ne chiede altre)
service: id del trattamento o null. Trattamenti: ${ctx.services}
cat: "ext" se parla di extension ciglia senza che il trattamento sia determinabile, "brow" per sopracciglia generiche, altrimenti null
kind: "pa" prima applicazione, "re" refill, o null; type: "oto", "vol", "spe" o null
date: giorno preciso richiesto in formato YYYY-MM-DD o null; dateFrom: primo giorno utile YYYY-MM-DD se indica un periodo (es. "la settimana prossima" = il lunedì successivo) o null; band: "am", "pm" o null
from, to, time: minuti dalla mezzanotte (es. 15:30 = 930) per "dopo le", "prima delle", "alle", o null
choice: 1, 2 o 3 se sceglie una delle opzioni numerate, altrimenti null
name: nome proprio della cliente se lo dice, altrimenti null
Prossimo appuntamento della cliente: ${ctx.appt || 'nessuno'}. Se ha un appuntamento e dice che non riesce, ha un imprevisto o chiede un altro momento, intent = move; i campi di data e orario descrivono allora il NUOVO momento desiderato, non quello da lasciare.
Contesto della conversazione: ${ctx.step}${ctx.options ? '. Opzioni proposte: ' + ctx.options : ''}`;
  try {
    const res = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', { method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: process.env.AI_MODEL || 'anthropic/claude-haiku-5.5', temperature: 0, max_tokens: 2000, messages: [{ role: 'system', content: sys }, { role: 'user', content: text }] }) });
    if (!res.ok) { const msg = (await res.text()).slice(0, 200); aiLast = /credit card|customer_verification/.test(msg) ? 'card' : 'error'; console.warn('AI gateway', res.status, msg); return null; }
    aiLast = 'ok';
    const raw = await res.json(), mc = raw.choices?.[0]?.message?.content, out = Array.isArray(mc) ? mc.map(p => p.text || '').join('') : String(mc || '');
    if (!out.includes('{')) { aiLast = 'error'; console.warn('AI gateway risposta senza JSON', JSON.stringify(raw).slice(0, 600)); return null; }
    const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
    const r = empty(), ok = new Set(ctx.serviceIds);
    if (['book', 'move', 'cancel', 'yes', 'no', 'none', 'price', 'where', 'human', 'greet', 'unknown'].includes(j.intent)) r.intent = j.intent;
    if (ok.has(j.service)) r.service = j.service;
    if (['ext', 'brow'].includes(j.cat)) r.cat = j.cat; if (['pa', 're'].includes(j.kind)) r.kind = j.kind; if (['oto', 'vol', 'spe'].includes(j.type)) r.type = j.type;
    if (/^\d{4}-\d{2}-\d{2}$/.test(j.date || '') && j.date >= ctx.today) r.date = j.date;
    if (/^\d{4}-\d{2}-\d{2}$/.test(j.dateFrom || '') && j.dateFrom >= ctx.today) r.dateFrom = j.dateFrom;
    if (['am', 'pm'].includes(j.band)) r.band = j.band;
    for (const k of ['from', 'to', 'time']) if (Number.isFinite(j[k]) && j[k] >= 0 && j[k] < 1440) r[k] = Math.round(j[k]);
    if ([1, 2, 3].includes(j.choice)) r.choice = j.choice;
    if (typeof j.name === 'string' && j.name.length < 40) r.name = asName(j.name);
    return r;
  } catch (e) { aiLast = 'error'; console.warn('AI gateway error', String(e).slice(0, 200)); return null; }
}
