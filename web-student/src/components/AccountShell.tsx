import type { ReactNode } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useDarkMode } from '../hooks/useDarkMode';
import { EducationBackground } from '../backgrounds/EducationBackground';

/** Header and background shared by the invitation page and the account page. */
export function AccountShell({ subtitle, actions, children }: { subtitle: string; actions?: ReactNode; children: ReactNode }) {
  const [isDark, toggleDark] = useDarkMode();
  return (
    <div dir="rtl" className="min-h-screen bg-[var(--bg-base)] text-[var(--text-main)]">
      <EducationBackground screen="portal-card" />
      <header className="sticky top-0 z-20 bg-white/90 dark:bg-[var(--glass-bg)]/90 backdrop-blur border-b border-[var(--glass-border)]">
        <div className="max-w-2xl mx-auto px-4 h-14 flex items-center gap-2">
          <a href="/" className="flex-1 min-w-0 flex items-center gap-2">
            <img src="/student-icon-192.png" alt="" className="w-8 h-8 rounded-lg shrink-0" />
            <span className="min-w-0">
              <span className="block font-black text-sm text-[var(--accent)] leading-tight">NexoraEDU</span>
              <span className="block text-[10px] text-slate-500 dark:text-slate-400 truncate">{subtitle}</span>
            </span>
          </a>
          {actions}
          <button type="button" onClick={toggleDark} aria-label="تبديل المظهر" className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-[var(--glass-bg-soft)] cursor-pointer">
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>
      <main className="max-w-2xl mx-auto px-4 py-5 space-y-4">{children}</main>
    </div>
  );
}

export const accountCard = 'rounded-2xl glass-card p-5';
