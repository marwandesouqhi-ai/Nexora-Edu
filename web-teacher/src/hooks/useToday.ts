import { useEffect, useState } from 'react';
import { todayDateKey } from '../lib/utils';

/** Today in Cairo, also when the page stays open past midnight or the device wakes up the next morning. */
export function useToday(): string {
  const [today, setToday] = useState(todayDateKey);
  useEffect(() => {
    const check = () => setToday(todayDateKey());
    const t = setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, []);
  return today;
}
