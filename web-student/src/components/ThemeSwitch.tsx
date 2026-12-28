import { Moon, Sun } from 'lucide-react';

/** Fixed Sunset Coral ambient background orbs shared across all screens. */
export function AmbientBg() {
  return (
    <div aria-hidden="true" className="ambient-bg">
      <div className="ambient-orb ambient-orb-a" />
      <div className="ambient-orb ambient-orb-b" />
      <div className="ambient-orb ambient-orb-c" />
    </div>
  );
}

/** Unified segmented pill switch for dark/light mode. */
export function ThemeSwitch({
  isDark,
  onToggle,
  compact = false,
}: {
  isDark: boolean;
  onToggle: () => void;
  compact?: boolean;
}) {
  const setMode = (wantDark: boolean) => {
    if (wantDark !== isDark) onToggle();
  };

  return (
    <div
      role="group"
      aria-label="اختيار المظهر"
      className="glass-soft inline-flex items-center p-0.5 rounded-full shrink-0"
    >
      <button
        type="button"
        onClick={() => setMode(true)}
        aria-pressed={isDark}
        aria-label="الوضع الداكن"
        className={`min-w-11 min-h-11 flex items-center justify-center gap-1 rounded-full font-semibold transition cursor-pointer ${
          compact ? 'px-2 py-1.5 text-[11px]' : 'px-2.5 py-1.5 text-xs'
        } ${
          isDark
            ? 'accent-btn'
            : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
        }`}
      >
        <Moon className="w-3.5 h-3.5" />
        <span className={compact ? 'hidden sm:inline' : ''}>داكن</span>
      </button>
      <button
        type="button"
        onClick={() => setMode(false)}
        aria-pressed={!isDark}
        aria-label="الوضع الفاتح"
        className={`min-w-11 min-h-11 flex items-center justify-center gap-1 rounded-full font-semibold transition cursor-pointer ${
          compact ? 'px-2 py-1.5 text-[11px]' : 'px-2.5 py-1.5 text-xs'
        } ${
          !isDark
            ? 'accent-btn'
            : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
        }`}
      >
        <Sun className="w-3.5 h-3.5" />
        <span className={compact ? 'hidden sm:inline' : ''}>فاتح</span>
      </button>
    </div>
  );
}
