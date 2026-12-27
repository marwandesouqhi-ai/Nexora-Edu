import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { seoPlugin } from './seo/site.mjs';

function nexoraPwaPrecachePlugin(): Plugin {
  return {
    name: 'nexora-pwa-precache',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const assetsDir = path.join(distDir, 'assets');
      const hashedAssets: string[] = [];

      if (fs.existsSync(assetsDir)) {
        // Precache only what index.html needs to boot; route chunks are cached on first use (runtime cache-first).
        const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
        const entry = new Set(indexHtml.match(/\/assets\/[^"']+\.(?:js|css)/g) ?? []);
        for (const file of fs.readdirSync(assetsDir)) {
          if (entry.has(`/assets/${file}`)) hashedAssets.push(`/assets/${file}`);
        }
      }

      const shellUrls = [
        '/',
        '/index.html',
        '/manifest.webmanifest',
        '/student-icon-192.png',
        '/student-icon-512.png',
        '/icon-192.png',
        '/icon-512.png',
        '/icon-maskable-512.png',
        '/apple-touch-icon.png',
      ];
      const precacheUrls = Array.from(new Set([...shellUrls, ...hashedAssets]));
      const cacheVersion = `nexoraedu-pwa-${Date.now()}`;

      const swSource = `const CACHE_NAME = ${JSON.stringify(cacheVersion)};
const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)};

const NEVER_CACHE_PATTERNS = [
  'firebaseio.com',
  'googleapis.com',
  'firebaseapp.com/__/auth',
  'identitytoolkit',
  'securetoken',
  'firestore',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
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

  const url = request.url;
  if (NEVER_CACHE_PATTERNS.some((p) => url.includes(p))) {
    return;
  }

  const parsed = new URL(url);
  // /__/ holds Firebase's own sign-in pages: they are not part of the app and must not replace its offline shell
  if (parsed.origin !== self.location.origin || parsed.pathname.startsWith('/__/')) {
    return;
  }

  // Navigation requests: network-first with cached app shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          // the static catalog pages are not the app: they must not replace its offline shell
          if (res && res.status === 200 && !/^\\/(subjects|stages|locations)\\//.test(parsed.pathname)) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put('/index.html', clone)).catch(() => undefined);
          }
          return res;
        })
        .catch(() =>
          caches.match('/index.html').then((cached) => cached || caches.match('/')).then((r) => r || Response.error())
        )
    );
    return;
  }

  // Hashed build assets & precached static files: cache-first
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((res) => {
        if (res && res.status === 200 && parsed.pathname.startsWith('/assets/')) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(request, clone)).catch(() => undefined);
        }
        return res;
      }).catch(() => Response.error());
    })
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      try {
        payload = { data: { body: event.data.text() } };
      } catch {
        payload = {};
      }
    }
  }
  const data = payload.data || payload.notification || {};
  const title = data.title || 'Nexora Edu';
  const body = data.body || '';
  const url = data.url || '/';
  const tag = data.messageId || data.tag || 'nexora-broadcast';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      dir: 'rtl',
      lang: 'ar',
      tag,
      renotify: true, // a newer alert about the same lesson rings again
      data: { url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || '/';
  let targetUrl = '/';
  try {
    if (typeof rawUrl === 'string' && rawUrl.startsWith('/') && !rawUrl.startsWith('//')) {
      targetUrl = new URL(rawUrl, self.location.origin).href;
    } else if (typeof rawUrl === 'string' && /^https:\\/\\/[^\\s]+$/.test(rawUrl)) {
      targetUrl = rawUrl;
    }
  } catch {
    targetUrl = self.location.origin + '/';
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        // only a page already at that address: another one may be in the middle of an exam
        const at = new URL(client.url);
        const target = new URL(targetUrl);
        if ('focus' in client && at.origin === target.origin && at.pathname === target.pathname) {
          client.postMessage({ type: 'nexora-alert-opened' });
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
`;

      fs.writeFileSync(path.join(distDir, 'sw.js'), swSource, 'utf8');
    },
  };
}

// Student web app (nexoraedu.app): landing, teacher directory, student/parent portal, checkout — standalone app, builds to dist/.
export default defineConfig({
  plugins: [react(), tailwindcss(), nexoraPwaPrecachePlugin(), seoPlugin(__dirname)],
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore'],
          react: ['react', 'react-dom'],
        },
      },
    },
  },
  server: { port: 5175, host: true, allowedHosts: ['.nip.io', 'nexora-edu.web.com'] },
});
