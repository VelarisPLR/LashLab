// Messaggio in arrivo da una cliente. Oggi lo chiama il simulatore; domani lo chiamerà WhatsApp.
import { transact, view, send, body, aiAuth, role, fail } from '../lib/http.js';
import { normPhone } from '../lib/core.js';
import { handle } from '../lib/bot.js';
import * as P from '../lib/push.js';
export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Solo POST' });
    const { phone, text } = (await body(req)) || {};
    if (!phone || !text || String(text).length > 600) return send(res, 400, { error: 'Servono numero e testo (max 600 caratteri)' });
    const e164 = normPhone(phone); if (!e164) return send(res, 400, { error: 'Numero di telefono non valido' });
    const out = await transact(async state => {
      const who = role(state, req); if (!who) return { save: false, status: 401, payload: { needCode: true, error: 'Serve il codice di accesso' } };
      if (who !== 'admin') return { save: false, status: 403, payload: { error: 'Il simulatore è riservato a chi amministra il sistema' } };
      const snap = P.snapshot(state);
      await handle(state, e164, String(text), aiAuth(req));
      return { status: 200, view: () => view(state, req), after: () => P.flush(state, snap, P.siteOf(req)) };
    });
    if (out.after) await out.after();
    send(res, out.status, out.view ? out.view() : out.payload);
  } catch (e) { fail(res, e); }
}
