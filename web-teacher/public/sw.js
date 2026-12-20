const CACHE_NAME = 'nexoraedu-pwa-v5';
const PRECACHE_URLS = [
  '/',
  '/manifest.webmanifest',
  '/manifest-student.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/student-icon-192.png',
  '/student-icon-512.png',
  '/apple-touch-icon.png',
];

const BYPASS_HOSTS = [
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebaseinstallations.googleapis.com',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS).catch(() => undefined))
  );
  // Prompt strategy: wait for user confirmation via SKIP_WAITING message before taking control
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (
    BYPASS_HOSTS.some((h) => url.hostname.includes(h)) ||
    url.href.includes('googleapis.com/google.firestore')
  ) {
    return;
  }

  // Document navigation: network-first with cache fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(request, clone)).catch(() => undefined);
          return res;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('/')))
    );
    return;
  }

  // Static assets & fonts: stale-while-revalidate
  const dest = request.destination;
  if (
    dest === 'script' ||
    dest === 'style' ||
    dest === 'font' ||
    dest === 'image' ||
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com'
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((res) => {
            if (res && res.status === 200) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(request, clone)).catch(() => undefined);
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});

// Web Push notifications (works even when the app tab is closed)
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const payload = data.data && typeof data.data === 'object' ? data.data : data;
  const title = payload.title || 'NexoraEDU';
  const body = payload.body || 'يوجد إشعار جديد لك';
  const url = typeof payload.url === 'string' && payload.url.startsWith('/') ? payload.url : '/portal';
  const tag = payload.tag || payload.messageId || 'nexora-notification';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/student-icon-192.png',
      badge: '/student-icon-192.png',
      tag,
      renotify: true,
      dir: 'rtl',
      lang: 'ar',
      data: { url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/portal';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client && client.url.includes(targetUrl.split('?')[0])) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
