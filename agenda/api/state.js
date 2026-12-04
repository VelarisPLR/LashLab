import { load, view, send } from '../lib/http.js';
export default async function handler(req, res) {
  try { send(res, 200, view(await load(), req)); } catch (e) { console.error(e); send(res, 500, { error: String(e.message || e) }); }
}
