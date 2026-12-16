import { useEffect, useState } from 'react';

export function useDarkMode(): [boolean, () => void] {
  const [isDark, setIsDark] = useState<boolean>(() => {
    return localStorage.getItem('nexora_web_dark') === '1';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem('nexora_web_dark', isDark ? '1' : '0');
  }, [isDark]);

  return [isDark, () => setIsDark((d) => !d)];
}
