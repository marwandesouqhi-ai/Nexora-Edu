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
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('nexora_web_dark', isDark ? '1' : '0');
    } catch {
      /* ignore private mode */
    }
  }, [isDark]);

  return [isDark, () => setIsDark((d) => !d)];
}
