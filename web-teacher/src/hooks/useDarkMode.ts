import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'dark' | 'light' | 'system';

const MODE_KEY = 'nexora_web_theme_mode';
const LEGACY_KEY = 'nexora_web_dark';

function readSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function readInitialMode(): ThemeMode {
  try {
    const savedMode = localStorage.getItem(MODE_KEY);
    if (savedMode === 'dark' || savedMode === 'light' || savedMode === 'system') return savedMode;
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy === '0') return 'light';
    if (legacy === '1') return 'dark';
  } catch {
    /* ignore private mode */
  }
  return 'dark';
}

export function useDarkMode(): [boolean, () => void, ThemeMode, (mode: ThemeMode) => void] {
  const [themeMode, setThemeModeState] = useState<ThemeMode>(readInitialMode);
  const [systemDark, setSystemDark] = useState<boolean>(readSystemDark);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isDark = themeMode === 'system' ? systemDark : themeMode === 'dark';

  useEffect(() => {
    const root = document.documentElement;
    if (root.classList.contains('dark') !== isDark) {
      // Disable transitions for one frame so the theme flips instantly (no grey flash).
      root.classList.add('theme-switching');
      root.classList.toggle('dark', isDark);
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
    }
    try {
      localStorage.setItem(MODE_KEY, themeMode);
      localStorage.setItem(LEGACY_KEY, isDark ? '1' : '0');
    } catch {
      /* ignore private mode */
    }
  }, [isDark, themeMode]);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    setThemeModeState(mode);
  }, []);

  const toggleDark = useCallback(() => {
    setThemeModeState((prev) => {
      const currentDark = prev === 'system' ? readSystemDark() : prev === 'dark';
      return currentDark ? 'light' : 'dark';
    });
  }, []);

  return [isDark, toggleDark, themeMode, setThemeMode];
}
