import { AmbientBg } from './ThemeSwitch';

/** Admin-console-shaped Liquid Glass skeleton shown while booting, checking the session, or lazy-loading pages. */
export function AdminShellSkeleton({ label = 'جارٍ تجهيز لوحة الإدارة...' }: { label?: string }) {
  return (
    <div
      dir="rtl"
      aria-busy="true"
      aria-label={label}
      className="h-dvh overflow-hidden flex bg-[var(--bg-base)] text-[var(--text-main)] relative"
    >
      <AmbientBg />

      {/* Desktop floating glass sidebar */}
      <aside className="hidden lg:flex fixed top-3 bottom-3 start-3 z-20 w-68 flex-col justify-between rounded-[28px] glass-strong p-3.5">
        <div className="space-y-4">
          <div className="flex items-center gap-2.5 px-1 py-1.5">
            <div className="w-10 h-10 rounded-xl nx-skel shrink-0" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3.5 w-24 rounded-full nx-skel" />
              <div className="h-2.5 w-20 rounded-full nx-skel opacity-70" />
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="h-10 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-border)]" />
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="h-10 rounded-full nx-skel" />
            ))}
          </div>
        </div>
        <div className="space-y-2 pt-3 border-t border-[var(--glass-border)]">
          <div className="h-10 rounded-full nx-skel opacity-75" />
          <div className="h-10 rounded-full nx-skel opacity-60" />
        </div>
      </aside>

      {/* Main column */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col overflow-hidden lg:ms-[292px]">
        {/* Top pill bar */}
        <div className="pt-3 px-3 sm:px-5 lg:px-6">
          <div className="glass-strong rounded-full px-3 sm:px-4 h-14 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="lg:hidden w-10 h-10 rounded-full nx-skel" />
              <div className="h-4 w-36 rounded-full nx-skel" />
            </div>
            <div className="flex items-center gap-2">
              <div className="hidden sm:block h-10 w-40 rounded-full nx-skel" />
              <div className="h-10 w-20 rounded-full nx-skel" />
              <div className="h-10 w-10 rounded-full nx-skel" />
            </div>
          </div>
        </div>

        {/* Overview content */}
        <main className="p-3 sm:p-5 lg:p-6 flex-1 space-y-5">
          <div className="space-y-2">
            <div className="h-7 w-56 sm:w-72 rounded-full nx-skel" />
            <div className="h-3.5 w-44 rounded-full nx-skel opacity-70" />
          </div>

          {/* KPI cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="glass-card rounded-[26px] p-5 h-28 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <div className="h-3.5 w-20 rounded-full nx-skel" />
                  <div className="w-9 h-9 rounded-xl nx-skel" />
                </div>
                <div className="h-7 w-24 rounded-full nx-skel" />
              </div>
            ))}
          </div>

          {/* Chart + side list */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="glass-card rounded-[26px] p-5 sm:p-6 lg:col-span-8 h-72 flex flex-col">
              <div className="flex items-center justify-between">
                <div className="h-4 w-36 rounded-full nx-skel" />
                <div className="h-8 w-28 rounded-full nx-skel" />
              </div>
              <div className="flex-1 mt-5 rounded-2xl nx-skel opacity-65" />
            </div>
            <div className="glass-card rounded-[26px] p-5 lg:col-span-4 h-72 space-y-3">
              <div className="h-4 w-28 rounded-full nx-skel" />
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="h-11 rounded-xl nx-skel opacity-70" />
              ))}
            </div>
          </div>

          {/* Table */}
          <div className="glass-card rounded-[26px] p-5 space-y-3">
            <div className="h-4 w-40 rounded-full nx-skel" />
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="h-12 rounded-xl nx-skel opacity-60" />
            ))}
          </div>
        </main>
      </div>

      <span className="sr-only">{label}</span>
    </div>
  );
}
