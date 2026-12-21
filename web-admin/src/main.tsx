import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import AdminApp from './App';
import './index.css';

// Recover seamlessly if a new deploy replaced hashed JS chunks while an admin tab was still open.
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

// The old Firebase address only forwards to the custom admin domain (path, query and hash are kept).
const ADMIN_ORIGIN = 'https://platform-admin.nexoraedu.app';
if (window.location.hostname === 'nexora-edu-admin.web.app') {
  window.location.replace(`${ADMIN_ORIGIN}${window.location.pathname}${window.location.search}${window.location.hash}`);
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AdminApp />
    </StrictMode>
  );
}
