/**
 * Service Worker Registration Utility.
 * 
 * Safely registers the service worker for app-shell offline caching across both
 * development (localhost:5173) and production preview (localhost:4173 / 127.0.0.1:4173).
 * In development, Vite HMR and /src/ traffic are safely bypassed by sw.js to prevent stale module caching.
 * Gracefully handles unsupported environments and registration errors without impacting the app.
 */

/**
 * Purges any known unsafe development module or API cache entries from Cache Storage.
 * Strictly preserves IndexedDB, auth tokens, and production assets.
 */
export async function cleanUnsafeDevCacheEntries() {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cacheNames = await window.caches.keys();
    for (const name of cacheNames) {
      if (name.startsWith('asha-appshell-')) {
        const cache = await window.caches.open(name);
        const requests = await cache.keys();
        for (const req of requests) {
          const u = new URL(req.url);
          const p = u.pathname;
          let isUnsafe =
            p.startsWith('/src/') ||
            p.startsWith('/@') ||
            p.includes('/node_modules/') ||
            p.includes('.vite/') ||
            p.endsWith('.jsx') ||
            p.endsWith('.tsx') ||
            u.searchParams.has('t') ||
            u.searchParams.has('v') ||
            u.searchParams.has('import') ||
            p.startsWith('/api') ||
            p.startsWith('/auth') ||
            p.startsWith('/screenings') ||
            p.startsWith('/patients') ||
            p.startsWith('/predictions');

          if (!isUnsafe && (p === '/' || p === '/index.html')) {
            try {
              const res = await cache.match(req);
              if (res) {
                const text = await res.clone().text();
                if (text.includes('/src/main.jsx') || text.includes('/@vite/client') || !text.includes('/assets/index-')) {
                  isUnsafe = true;
                }
              }
            } catch {
              // Ignore inspect error
            }
          }

          if (isUnsafe) {
            console.log('[SW-Client] Purging unsafe dev entry from cache:', req.url);
            await cache.delete(req);
          }
        }
      }
    }
  } catch {
    // Non-fatal cleanup warning
  }
}

export function registerServiceWorker() {
  if (typeof window === 'undefined') {
    return;
  }

  // Purge any legacy or tainted dev module cache entries from previous sessions
  cleanUnsafeDevCacheEntries();

  if ('serviceWorker' in navigator) {
    const register = () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' })
        .then((registration) => {
          if (import.meta.env.DEV) {
            console.log('[SW] ServiceWorker registered in development mode on', window.location.origin, 'with scope:', registration.scope);
            console.info('[SW] Dev notice: Vite HMR modules, source files (/src/), and API calls strictly bypass service worker cache.');
          } else {
            console.log('[SW] ServiceWorker registered successfully with scope:', registration.scope);
          }
        })
        .catch((error) => {
          console.error('[SW] ServiceWorker registration failed:', error.message || error);
        });
    };

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register);
    }
  } else {
    console.info('[SW] Service workers are not supported by this browser environment.');
  }
}

export default registerServiceWorker;
