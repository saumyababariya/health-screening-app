/**
 * App-Shell Service Worker for ASHA Healthcare Screening PWA.
 * 
 * Provides offline application shell resilience:
 * - Version: v2 (purges prior tainted development module entries).
 * - Caches entry HTML, core bundle assets, stylesheets, and local icons in production.
 * - Strictly bypasses Vite development modules (/@vite/, /src/, /node_modules/.vite/, HMR).
 * - Strictly avoids caching API calls (/api, /screenings, /auth, etc.) or sensitive patient data.
 * - Safely clears obsolete versioned caches on activation without deleting unrelated caches.
 * - Provides visible, informative offline fallback in development mode when network is unavailable.
 */

const CACHE_VERSION = 'v2';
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

const OFFLINE_FALLBACK_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ASHA HealthScreen - Offline</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 32px; max-width: 520px; text-align: center; box-shadow: 0 10px 25px rgba(0,0,0,0.4); }
    h1 { font-size: 1.5rem; margin-top: 0; color: #38bdf8; }
    p { color: #94a3b8; line-height: 1.6; }
    .badge { display: inline-block; background: #0284c7; color: white; padding: 4px 12px; border-radius: 9999px; font-size: 0.85rem; font-weight: 600; margin-bottom: 16px; }
    .note { background: #0f172a; border-left: 4px solid #f59e0b; padding: 14px; text-align: left; font-size: 0.85rem; color: #cbd5e1; border-radius: 4px; margin-top: 20px; line-height: 1.5; }
    .note code { background: #1e293b; padding: 2px 6px; border-radius: 4px; color: #38bdf8; }
    button { background: #0284c7; color: white; border: none; padding: 10px 22px; border-radius: 8px; font-weight: 600; cursor: pointer; margin-top: 22px; }
    button:hover { background: #0369a1; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">Offline Mode (Development)</div>
    <h1>ASHA HealthScreen Offline</h1>
    <p>Network connection is currently unavailable. Any previously submitted offline screenings are safely preserved in your local IndexedDB storage.</p>
    <div class="note">
      <strong>Development Mode Architecture:</strong><br />
      Vite development modules (<code>/src/</code>, <code>/@vite/</code>, and HMR traffic) are strictly excluded from the service-worker cache to guarantee live code changes and fast refresh remain functional.<br /><br />
      For a complete offline reload with bundled production assets, test on the production preview: <code>npm run build && npm run preview</code> (port 4173).
    </div>
    <button onclick="window.location.reload()">Retry Connection</button>
  </div>
</body>
</html>`;

/**
 * Checks whether a given URL is a Vite development asset, HMR connection, or sensitive API route.
 * These requests must strictly bypass caching.
 */
function isDevOrApiUrl(url, request = null) {
  if (request && request.method !== 'GET') return true;
  if (request && request.headers.get('Upgrade') === 'websocket') return true;

  const p = url.pathname;
  if (
    p.startsWith('/@') ||
    p.startsWith('/src/') ||
    p.includes('/node_modules/') ||
    p.includes('.vite/') ||
    p.endsWith('.jsx') ||
    p.endsWith('.tsx') ||
    p.endsWith('.ts') ||
    url.searchParams.has('t') ||
    url.searchParams.has('v') ||
    url.searchParams.has('import')
  ) {
    return true;
  }

  if (
    p.startsWith('/api') ||
    p.startsWith('/auth') ||
    p.startsWith('/screenings') ||
    p.startsWith('/patients') ||
    p.startsWith('/predictions') ||
    (p.startsWith('/dashboard') && p.includes('/metrics'))
  ) {
    return true;
  }

  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      console.log('[SW] Pre-caching app shell assets:', PRECACHE_URLS);
      const cachePromises = PRECACHE_URLS
        .filter((url) => typeof url === 'string' && !url.includes('/*'))
        .map(async (url) => {
          try {
            const response = await fetch(url);
            if (response && response.ok) {
              const contentType = response.headers.get('content-type') || '';
              if (contentType.includes('text/html')) {
                const cloned = response.clone();
                const text = await cloned.text();
                const isDevHtml = text.includes('/src/main.jsx') || text.includes('/@vite/client') || !text.includes('/assets/index-');
                if (isDevHtml) {
                  console.log(`[SW] Precache skipped development HTML for: ${url}`);
                  return;
                }
              }
              await cache.put(url, response);
            } else {
              console.warn(`[SW] Precache skipped non-200 asset: ${url} (status: ${response?.status})`);
            }
          } catch (err) {
            console.warn(`[SW] Precache fetch failed for asset: ${url}`, err);
          }
        });
      await Promise.all(cachePromises);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (cacheNames) => {
      // 1. Delete all obsolete versioned caches (e.g., asha-appshell-v1)
      for (const name of cacheNames) {
        if (name.startsWith('asha-appshell-') && name !== CACHE_NAME) {
          console.log('[SW] Deleting obsolete cache:', name);
          await caches.delete(name);
        }
      }

      // 2. Clean out any unsafe dev modules, API entries, or dev HTML from CACHE_NAME
      const currentCache = await caches.open(CACHE_NAME);
      const cachedRequests = await currentCache.keys();
      for (const req of cachedRequests) {
        const u = new URL(req.url);
        let shouldPurge = isDevOrApiUrl(u, req);
        if (!shouldPurge && (u.pathname === '/' || u.pathname === '/index.html')) {
          try {
            const res = await currentCache.match(req);
            if (res) {
              const text = await res.clone().text();
              if (text.includes('/src/main.jsx') || text.includes('/@vite/client') || !text.includes('/assets/index-')) {
                shouldPurge = true;
              }
            }
          } catch {
            // Ignore clone / read error
          }
        }
        if (shouldPurge) {
          console.log('[SW] Purging unsafe entry from cache:', req.url);
          await currentCache.delete(req);
        }
      }
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // 1. Never intercept or cache development modules, HMR, or API requests
  if (isDevOrApiUrl(url, request)) {
    return;
  }

  // 2. Navigation requests (HTML / SPA route transitions)
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async (networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            // Only cache production app shells that reference bundled /assets/
            // Never cache development index.html referencing unbundled /src/main.jsx
            try {
              const cloned = networkResponse.clone();
              const html = await cloned.text();
              const isDevHtml = html.includes('/src/main.jsx') || html.includes('/@vite/client') || !html.includes('/assets/index-');
              if (!isDevHtml) {
                const cache = await caches.open(CACHE_NAME);
                await cache.put(request, new Response(html, {
                  status: networkResponse.status,
                  statusText: networkResponse.statusText,
                  headers: networkResponse.headers
                }));
              }
            } catch {
              // Ignore cloning error
            }
          }
          return networkResponse;
        })
        .catch(async () => {
          // Network failed (offline):
          // If we have a cached production bundle app-shell, serve it
          const cachedResponse = await caches.match(request);
          if (cachedResponse) {
            try {
              const cloned = cachedResponse.clone();
              const html = await cloned.text();
              if (html.includes('/assets/index-') && !html.includes('/src/main.jsx')) {
                return cachedResponse;
              }
            } catch {
              // Ignore response read error
            }
          }

          const htmlFallback = (await caches.match('/index.html')) || (await caches.match('/'));
          if (htmlFallback) {
            try {
              const cloned = htmlFallback.clone();
              const html = await cloned.text();
              if (html.includes('/assets/index-') && !html.includes('/src/main.jsx')) {
                return htmlFallback;
              }
            } catch {
              // Ignore fallback read error
            }
          }

          // Otherwise return the visible development-safe offline fallback page
          return new Response(OFFLINE_FALLBACK_PAGE, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
          });
        })
    );
    return;
  }

  // 3. Static assets: ONLY cache production bundled assets under /assets/ and static images/icons
  // NEVER cache arbitrary loose .js or .css files outside /assets/ (which are dev modules in Vite)
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/assets/') ||
     url.pathname.endsWith('.svg') ||
     url.pathname.endsWith('.png') ||
     url.pathname.endsWith('.ico') ||
     url.pathname.endsWith('.woff2'))
  ) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        if (cachedResponse) {
          fetch(request).then((networkResponse) => {
            if (networkResponse && networkResponse.ok) {
              caches.open(CACHE_NAME).then((cache) => cache.put(request, networkResponse));
            }
          }).catch(() => {});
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
