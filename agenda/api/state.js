// Lettura dello stato, filtrato secondo chi chiama.
import { load, transact, view, send, role, deny, fail } from '../lib/http.js';
import { keys } from '../lib/push.js';
export default async function handler(req, res) {
  try {
    let state = await load(); const who = role(state, req); if (!who) return deny(res);
    if (!state.vapid) await transact(async s => { state = s; if (s.vapid) return { save: false }; keys(s); return {}; });   // chiave delle notifiche: creata una volta sola
    send(res, 200, view(state, req, who));
  } catch (e) { fail(res, e); }
}
