import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// Recover seamlessly if a new deploy replaced hashed JS chunks while a user's tab was still open.
window.addEventListener('vite:preloadError', (event) => {
  try {
    const key = 'nexora_chunk_reload_at';
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last > 15_000) {
      sessionStorage.setItem(key, String(Date.now()));
      event.preventDefault();
      window.location.reload();
    }
  } catch {
    // ignore storage restrictions
  }
});

if ('serviceWorker' in navigator && import.meta.env.DEV) {
  // dev: a stale sw.js from an earlier production visit must not intercept Vite's modules on localhost
  navigator.serviceWorker
    .getRegistrations()
    .then((rs) => rs.forEach((r) => void r.unregister()))
    .catch(() => {});
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      if ((window as { __nexoraUserConfirmedUpdate?: boolean }).__nexoraUserConfirmedUpdate) {
        refreshing = true;
        window.location.reload();
      }
    });

    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        const notifyUpdate = () => {
          (window as { __nexoraWaitingReg?: ServiceWorkerRegistration }).__nexoraWaitingReg = reg;
          window.dispatchEvent(new CustomEvent('nexora-sw-update', { detail: reg }));
        };
        if (reg.waiting && navigator.serviceWorker.controller) {
          notifyUpdate();
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notifyUpdate();
            }
          });
        });
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {});
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
