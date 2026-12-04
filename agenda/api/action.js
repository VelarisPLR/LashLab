// Azioni delle operatrici e comandi del simulatore.
import { load, save, view, send, body } from '../lib/http.js';
import * as C from '../lib/core.js';
import { onTaken, sendReminder, startOpMove, opCancel } from '../lib/bot.js';
export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Solo POST' });
    const a = await body(req); let state = await load();
    const isOp = id => state.ops.some(o => o.id === id), isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
    switch (a.type) {
      case 'take': { if (!isOp(a.op)) break; const r = C.takeRequest(state, a.req, a.op); if (r) onTaken(state, r); break; }
      case 'half': { if (!isOp(a.op) || !isDate(a.date) || !['am', 'pm'].includes(a.half)) break; C.toggleHalf(state, a.op, a.date, a.half, !!a.on).forEach(x => startOpMove(state, x)); break; }
      case 'block': { if (!isOp(a.op) || !isDate(a.date) || !Number.isFinite(a.start)) break; C.toggleBlock(state, a.op, a.date, a.start); break; }
      case 'free': { const x = C.freeAppt(state, a.appt); if (x) startOpMove(state, x); break; }
      case 'cancel': { const x = state.appts.find(y => y.id === a.appt && y.status !== 'cancelled'); if (x) opCancel(state, x); break; }
      case 'reminders': { C.remindersDue(state).forEach(x => sendReminder(state, x)); break; }
      case 'tick': { const n = C.now(state), m = n.min + (Number(a.minutes) || 0), d = Math.floor(m / 1440); C.setClock(state, C.addDays(n.date, d), ((m % 1440) + 1440) % 1440); break; }
      case 'realtime': { state.clock = null; break; }
      case 'reset': { state = C.seed(); break; }
      default: return send(res, 400, { error: 'Azione sconosciuta' });
    }
    await save(state); send(res, 200, view(state, req));
  } catch (e) { console.error(e); send(res, 500, { error: String(e.message || e) }); }
}
