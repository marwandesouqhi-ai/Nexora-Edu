import { useCallback, useSyncExternalStore } from 'react';

export type ThemeMode = 'light' | 'dark';

/** The only theme key. index.html (and the static SEO pages) read it before the first paint. */
const THEME_KEY = 'nexora_theme';
/** Older builds wrote these on every visit, even when nobody chose a theme, so they are not a choice to respect. */
const OLD_KEYS = ['nexora_web_theme_mode', 'nexora_web_dark'];

const listeners = new Set<() => void>();

function readSaved(): ThemeMode {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light'; // private mode
  }
}

let current: ThemeMode = 'light';

function apply(mode: ThemeMode) {
  current = mode;
  const dark = mode === 'dark';
  const root = document.documentElement;
  if (root.classList.contains('dark') !== dark) {
    // Disable transitions for one frame so the theme flips instantly (no grey flash).
    root.classList.add('theme-switching');
    root.classList.toggle('dark', dark);
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
  }
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = dark ? '#0B1120' : '#F8FAFC';
  listeners.forEach((notify) => notify());
}

if (typeof window !== 'undefined') {
  apply(readSaved());
  try {
    OLD_KEYS.forEach((key) => localStorage.removeItem(key));
  } catch {
    /* private mode */
  }
  window.addEventListener('storage', (e) => {
    if (e.key === THEME_KEY) apply(readSaved());
  });
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

/** Light unless the visitor chose dark here. The device setting is ignored on purpose. */
export function useDarkMode(): [boolean, () => void] {
  const mode = useSyncExternalStore(subscribe, () => current);

  const setMode = useCallback((next: ThemeMode) => {
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* private mode: the choice lasts for this page only */
    }
    apply(next);
  }, []);

  const toggle = useCallback(() => setMode(current === 'dark' ? 'light' : 'dark'), [setMode]);

  return [mode === 'dark', toggle];
}
