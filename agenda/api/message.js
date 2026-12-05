// Messaggio in arrivo da una cliente. Oggi lo chiama il simulatore; domani lo chiamerà WhatsApp.
import { load, save, view, send, body, aiAuth, role, deny, fail } from '../lib/http.js';
import { normPhone } from '../lib/core.js';
import { handle } from '../lib/bot.js';
import * as P from '../lib/push.js';
export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Solo POST' });
    const { phone, text } = (await body(req)) || {};
    if (!phone || !text || String(text).length > 600) return send(res, 400, { error: 'Servono numero e testo (max 600 caratteri)' });
    const e164 = normPhone(phone); if (!e164) return send(res, 400, { error: 'Numero di telefono non valido' });
    const state = await load(), who = role(state, req); if (!who) return deny(res);
    if (who !== 'admin') return send(res, 403, { error: 'Il simulatore è riservato a chi amministra il sistema' });
    const snap = P.snapshot(state);
    await handle(state, e164, String(text), aiAuth(req));
    await P.flush(state, snap, P.siteOf(req));
    await save(state); send(res, 200, view(state, req));
  } catch (e) { fail(res, e); }
}
