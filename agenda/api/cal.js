// Calendario in abbonamento: l'iPhone dell'operatrice legge da qui i suoi appuntamenti (sola lettura).
// Non usa il codice di accesso: l'indirizzo contiene una chiave personale, che si può rigenerare dal pannello.
import { timingSafeEqual } from 'node:crypto';
import { load } from '../lib/http.js';
import { now, addDays, svc } from '../lib/core.js';
const esc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = l => { const out = []; let b = Buffer.from(l, 'utf8'); while (b.length > 73) { let n = 73; while ((b[n] & 0xc0) === 0x80) n--; out.push(b.subarray(0, n).toString('utf8')); b = b.subarray(n); } out.push(b.toString('utf8')); return out.join('\r\n '); };
const local = (date, min) => `${date.replace(/-/g, '')}T${String(Math.floor(min / 60)).padStart(2, '0')}${String(min % 60).padStart(2, '0')}00`;
export function ics(state, opId) {
  const o = state.ops.find(x => x.id === opId), from = addDays(now(state).date, -30), stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LashLab//Agenda//IT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:LashLab · ${o.name}`, 'X-WR-TIMEZONE:Europe/Rome', 'REFRESH-INTERVAL;VALUE=DURATION:PT15M', 'X-PUBLISHED-TTL:PT15M',
    'BEGIN:VTIMEZONE', 'TZID:Europe/Rome', 'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
    'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD', 'END:VTIMEZONE'];
  for (const a of state.appts) {
    if (a.op !== opId || a.status === 'cancelled' || a.status === 'noshow' || a.date < from) continue;
    const c = state.clients[a.phone], end = a.start + a.min, endDate = end >= 1440 ? addDays(a.date, 1) : a.date;
    const st = a.status === 'confirmed' ? 'Confermato' : a.status === 'move' ? 'Da spostare: in attesa della cliente' : a.status === 'hold' ? 'In attesa della tua approvazione' : 'Da confermare';
    L.push('BEGIN:VEVENT', `UID:${a.id}@lashlab-agenda`, `DTSTAMP:${stamp}`, `DTSTART;TZID=Europe/Rome:${local(a.date, a.start)}`, `DTEND;TZID=Europe/Rome:${local(endDate, end % 1440)}`,
      `SUMMARY:${esc(`${a.status === 'move' ? '(da spostare) ' : a.status === 'hold' ? '(da approvare) ' : ''}${c ? c.name : 'Cliente'} · ${svc(state, a.service).name}`)}`, `DESCRIPTION:${esc(`${st}. Per modifiche usa il pannello LashLab.`)}`,
      `STATUS:${a.status === 'confirmed' ? 'CONFIRMED' : 'TENTATIVE'}`, 'TRANSP:OPAQUE', 'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
export default async function handler(req, res) {
  try {
    const u = new URL(req.url, 'http://x'), opId = u.searchParams.get('op') || '', k = u.searchParams.get('k') || '';
    const state = await load(), want = (state.cal || {})[opId], a = Buffer.from(k), b = Buffer.from(want || '');
    if (!want || a.length !== b.length || !timingSafeEqual(a, b)) { res.statusCode = 404; res.setHeader('Cache-Control', 'no-store'); return res.end('Calendario non trovato'); }
    res.statusCode = 200; res.setHeader('Content-Type', 'text/calendar; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex');
    res.end(ics(state, opId));
  } catch (e) { console.error(e); res.statusCode = e && e.name === 'StorageError' ? 503 : 500; res.end('Calendario non disponibile'); }
}
