import { useEffect, useState } from 'react';

export function useDarkMode(): [boolean, () => void] {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('nexora_web_dark');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (root.classList.contains('dark') !== isDark) {
      // Disable transitions for one frame so the theme flips instantly (no grey flash).
      root.classList.add('theme-switching');
      root.classList.toggle('dark', isDark);
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
    }
    try {
      localStorage.setItem('nexora_web_dark', isDark ? '1' : '0');
    } catch {
      /* ignore private mode */
    }
  }, [isDark]);

  return [isDark, () => setIsDark((d) => !d)];
}
