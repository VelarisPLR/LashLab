// Serve solo per le notifiche: nessuna copia locale delle pagine, così il pannello è sempre aggiornato.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
// Numero sull'icona: il pannello aperto scrive il conteggio esatto; a pannello chiuso ogni notifica lo aumenta di uno.
const BADGE = '/__badge';
async function bump() {
  try { const c = await caches.open('ll-badge'), r = await c.match(BADGE), n = (r ? +(await r.text()) || 0 : 0) + 1;
    await c.put(BADGE, new Response(String(n))); if (self.navigator.setAppBadge) await self.navigator.setAppBadge(n); } catch (x) {}
}
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) {}
  e.waitUntil(Promise.all([bump(), self.registration.showNotification(d.title || 'LashLab', { body: d.body || 'C’è un nuovo avviso per te. Tocca per aprirlo.', icon: '/icon-192.png', badge: '/icon-192.png', tag: 'lashlab-avviso', renotify: true, data: { url: '/?s=av' } })]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) { c.postMessage({ go: 'av' }); return c.focus(); }
    return self.clients.openWindow('/?s=av');
  }));
});
