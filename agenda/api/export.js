// Esportazione completa dei dati, riservata a chi amministra. Esclude codici, chiavi e destinazioni delle notifiche.
import { load, role, send, fail } from '../lib/http.js';
export default async function handler(req, res) {
  try {
    const state = await load(), who = role(state, req);
    if (who !== 'admin') return send(res, who ? 403 : 401, { error: 'Riservato a chi amministra il sistema' });
    const { auth, opAuth, vapid, push, cal, idem, convo, aiStatus, ...data } = state;
    res.statusCode = 200; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `attachment; filename="lashlab-dati-${new Date().toISOString().slice(0, 10)}.json"`);
    res.end(JSON.stringify({ exportedAt: new Date().toISOString(), ...data }, null, 1));
  } catch (e) { fail(res, e); }
}
