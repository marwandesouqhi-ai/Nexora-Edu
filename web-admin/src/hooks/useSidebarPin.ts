import { useCallback, useState } from 'react';

const STORAGE_KEY = 'nexora_sidebar_pinned_v1';

/** Persisted desktop sidebar pin state (true = always expanded). */
export function useSidebarPin(): [boolean, () => void] {
  const [pinned, setPinned] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  const toggle = useCallback(() => {
    setPinned((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  return [pinned, toggle];
}
