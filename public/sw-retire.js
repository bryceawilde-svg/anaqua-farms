// Served as /sw.js on the old fancy-heliotrope-5cae85.netlify.app address only
// (see netlify.toml). Phones that used that address before the move to
// boomlog.app still run an old service worker there, which keeps serving an old
// build from cache, so Netlify's redirect never gets a chance to fire. This
// replaces that worker: it clears its caches, unregisters itself and reloads the
// page, and the reload then hits the redirect to boomlog.app.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map(k => caches.delete(k)));
    await self.registration.unregister();
    const wins = await self.clients.matchAll({ type: 'window' });
    wins.forEach(w => w.navigate(w.url));
  })());
});
