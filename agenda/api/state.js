import { load, view, send, role, deny } from '../lib/http.js';
export default async function handler(req, res) {
  try { const state = await load(), who = role(state, req); if (!who) return deny(res); send(res, 200, view(state, req, who)); } catch (e) { console.error(e); send(res, 500, { error: String(e.message || e) }); }
}
