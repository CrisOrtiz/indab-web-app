// INDAB's push notifications (Firebase Cloud Messaging), apart from the app's own worker
// (ngsw-worker.js): it only shows what the Cloud Functions push and opens the page it points to.
// Registered by PushService with the scope /push/, so it never serves the site's pages.

/** A page of the site, never another site. */
function sitePath(url) {
  return typeof url === 'string' && /^\/(?![/\\])/.test(url) && url.length <= 300 ? url : '/';
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const data = payload.data || {};
  const shown = payload.notification || {};
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : undefined;
  event.waitUntil(
    self.registration.showNotification(String(data.title || shown.title || 'INDAB').slice(0, 120), {
      body: String(data.body || shown.body || '').slice(0, 300),
      icon: '/icon-192.png',
      badge: '/favicon-32.png',
      tag,
      renotify: !!tag,
      data: { url: sitePath(data.url) },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = sitePath(event.notification.data && event.notification.data.url);
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const page = open.find((c) => new URL(c.url).origin === self.location.origin);
      if (page) {
        // The open app moves to the page itself (PushService.listenForTaps).
        page.postMessage({ type: 'indab-push-open', url: path });
        if ('focus' in page) await page.focus();
        return;
      }
      await self.clients.openWindow(path);
    })(),
  );
});
