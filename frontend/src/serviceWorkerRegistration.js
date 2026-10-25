/**
 * Service Worker Registration Utility.
 * 
 * Safely registers the production service worker for app-shell offline caching.
 * Prevents active caching during development mode (import.meta.env.DEV) to avoid stale HMR state.
 * Gracefully handles unsupported environments and registration errors without impacting the app.
 */

export function registerServiceWorker() {
  if (typeof window === 'undefined') {
    return;
  }

  // Avoid registration in development mode to prevent stale module caching
  if (import.meta.env.DEV) {
    if ('serviceWorker' in navigator) {
      // If a dev worker was previously registered, unregister it
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const registration of registrations) {
          registration.unregister().catch(() => {});
        }
      });
    }
    return;
  }

  if ('serviceWorker' in navigator) {
    const register = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((registration) => {
          console.log('[SW] ServiceWorker registered with scope:', registration.scope);
        })
        .catch((error) => {
          console.warn('[SW] ServiceWorker registration failed:', error);
        });
    };

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register);
    }
  } else {
    console.info('[SW] Service workers are not supported by this browser.');
  }
}

export default registerServiceWorker;
