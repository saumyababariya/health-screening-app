/**
 * App-Shell Service Worker for ASHA Healthcare Screening PWA.
 * 
 * Provides offline application shell resilience:
 * - Caches entry HTML, core bundle assets, stylesheets, and local icons.
 * - Stales/revalidates or cache-first for immutable static assets.
 * - Network-first with offline app-shell fallback for navigation requests.
 * - Strictly avoids caching API calls (/api, /screenings, /auth, etc.) or sensitive data.
 * - Safely clears obsolete versioned caches on activation without deleting unrelated caches.
 */

const CACHE_VERSION = 'v1';
const CACHE_NAME = `asha-appshell-${CACHE_VERSION}`;

// Core application shell assets cached on install
// Automatically populated with Vite build output during production build
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/favicon.svg',
  '/icons.svg',
  /* __BUILD_ASSETS__ */
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[SW] Pre-caching app shell assets:', PRECACHE_URLS);
      return cache.addAll(PRECACHE_URLS);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name.startsWith('asha-appshell-') && name !== CACHE_NAME)
          .map((obsoleteName) => {
            console.log('[SW] Deleting obsolete cache:', obsoleteName);
            return caches.delete(obsoleteName);
          })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // 1. Never handle or cache non-GET requests
  if (request.method !== 'GET') {
    return;
  }

  // 2. Strict Privacy Rule: Never cache API endpoints, authentication, or patient data
  if (
    url.pathname.startsWith('/api') ||
    url.pathname.startsWith('/auth') ||
    url.pathname.startsWith('/screenings') ||
    url.pathname.startsWith('/patients') ||
    url.pathname.startsWith('/predictions') ||
    url.pathname.startsWith('/dashboard') && url.pathname.includes('/metrics')
  ) {
    return;
  }

  // 3. Navigation requests (HTML / SPA route transitions)
  // Use Network-First strategy with fallback to cached index.html / app shell
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, responseClone);
            });
          }
          return networkResponse;
        })
        .catch(async () => {
          // If network is offline, return cached route or fallback to /index.html
          const cachedResponse = await caches.match(request);
          if (cachedResponse) return cachedResponse;
          const htmlFallback =
            (await caches.match('/index.html')) ||
            (await caches.match('/'));
          return htmlFallback;
        })
    );
    return;
  }

  // 4. Static assets (JS, CSS, SVGs, fonts in same origin or Vite /assets/ chunk URLs)
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/assets/') ||
     url.pathname.endsWith('.js') ||
     url.pathname.endsWith('.css') ||
     url.pathname.endsWith('.svg') ||
     url.pathname.endsWith('.png') ||
     url.pathname.endsWith('.woff2') ||
     url.pathname.endsWith('.ico') ||
     url.pathname.endsWith('.html') ||
     url.pathname === '/')
  ) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        if (cachedResponse) {
          // Fetch update in background for assets if not hash-versioned
          fetch(request).then((networkResponse) => {
            if (networkResponse && networkResponse.ok) {
              caches.open(CACHE_NAME).then((cache) => cache.put(request, networkResponse));
            }
          }).catch(() => {/* offline, ignore */});
          return cachedResponse;
        }

        return fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, responseClone);
            });
          }
          return networkResponse;
        }).catch(async () => {
          // Offline fallback attempt: match by pathname or ignore search queries
          const fallback =
            (await caches.match(request, { ignoreSearch: true })) ||
            (await caches.match(url.pathname));
          if (fallback) return fallback;
          return new Response('Asset unavailable offline', {
            status: 503,
            statusText: 'Service Unavailable',
            headers: { 'Content-Type': 'text/plain' }
          });
        });
      })
    );
  }
});
