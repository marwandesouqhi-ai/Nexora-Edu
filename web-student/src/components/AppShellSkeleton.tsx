import { AmbientBg } from './ThemeSwitch';

/** Full app-shaped Liquid Glass skeleton shown while booting, checking auth, or lazy-loading routes. */
export function AppShellSkeleton({ label = 'جارٍ تجهيز لوحة التحكم...' }: { label?: string }) {
  return (
    <div
      dir="rtl"
      aria-busy="true"
      aria-label={label}
      className="h-dvh overflow-hidden flex bg-[var(--bg-base)] text-[var(--text-main)] relative"
    >
      <AmbientBg />

      {/* Desktop floating glass sidebar skeleton */}
      <aside className="no-print hidden lg:flex relative z-10 shrink-0 w-[264px] flex-col justify-between m-3 me-0 rounded-[28px] glass-strong p-3.5">
        <div className="space-y-4">
          <div className="flex items-center gap-2.5 px-1 py-1.5">
            <div className="w-10 h-10 rounded-xl nx-skel shrink-0" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3.5 w-24 rounded-full nx-skel" />
              <div className="h-2.5 w-28 rounded-full nx-skel opacity-70" />
            </div>
            <div className="w-8 h-8 rounded-full nx-skel shrink-0" />
          </div>

          <div className="space-y-1.5">
            <div className="h-10 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-border)]" />
            <div className="h-10 rounded-full nx-skel" />
            <div className="h-10 rounded-full nx-skel" />
            <div className="h-10 rounded-full nx-skel" />
            <div className="h-10 rounded-full nx-skel" />
          </div>

          <div className="pt-3 border-t border-[var(--glass-border)] space-y-1.5">
            <div className="h-7 w-20 rounded-full nx-skel opacity-70" />
            <div className="h-10 rounded-full nx-skel" />
            <div className="h-10 rounded-full nx-skel" />
            <div className="h-10 rounded-full nx-skel" />
          </div>
        </div>

        <div className="space-y-2 pt-3 border-t border-[var(--glass-border)]">
          <div className="h-20 rounded-2xl nx-skel" />
          <div className="h-9 rounded-full nx-skel opacity-75" />
          <div className="h-10 rounded-full nx-skel opacity-60" />
        </div>
      </aside>

      {/* Main area skeleton */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Desktop top-end utility controls */}
        <div className="hidden lg:flex max-w-7xl w-full mx-auto px-5 pt-4 items-center justify-end gap-2">
          <div className="h-10 w-32 rounded-full glass-strong nx-skel" />
          <div className="h-10 w-10 rounded-full glass-strong nx-skel" />
        </div>

        {/* Mobile / tablet top navbar */}
        <div className="lg:hidden px-3 sm:px-5 pt-3">
          <div className="glass-strong rounded-full px-3 h-14 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl nx-skel" />
              <div className="h-3.5 w-24 rounded-full nx-skel" />
            </div>
            <div className="flex items-center gap-2">
              <div className="h-10 w-10 sm:w-20 rounded-full nx-skel" />
              <div className="h-10 w-10 rounded-full nx-skel" />
            </div>
          </div>
        </div>

        {/* Dashboard bento grid skeleton */}
        <main className="max-w-7xl w-full mx-auto px-3 sm:px-5 pt-5 pb-28 lg:pb-8 space-y-5">
          {/* Greeting header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-2">
              <div className="h-7 w-56 sm:w-72 rounded-full nx-skel" />
              <div className="h-3.5 w-44 rounded-full nx-skel opacity-70" />
            </div>
            <div className="flex gap-2">
              <div className="h-10 w-28 rounded-full nx-skel" />
              <div className="h-10 w-28 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-border)]" />
            </div>
          </div>

          {/* Top bento row */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="glass-card rounded-[26px] p-5 sm:p-6 lg:col-span-6 h-60 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <div className="h-4 w-32 rounded-full nx-skel" />
                <div className="h-7 w-24 rounded-full nx-skel" />
              </div>
              <div className="flex-1 mt-5 rounded-2xl nx-skel opacity-65" />
            </div>

            <div className="lg:col-span-6 grid grid-cols-2 gap-4">
              <div className="glass-card rounded-[26px] p-5 h-28 flex flex-col justify-between">
                <div className="h-3.5 w-20 rounded-full nx-skel" />
                <div className="h-8 w-24 rounded-full nx-skel" />
              </div>
              <div className="glass-card rounded-[26px] p-5 h-28 flex flex-col justify-between">
                <div className="h-3.5 w-24 rounded-full nx-skel" />
                <div className="h-8 w-20 rounded-full nx-skel" />
              </div>
              <div className="glass-card rounded-[26px] p-5 col-span-2 h-28 flex items-center justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-36 rounded-full nx-skel" />
                  <div className="h-3 w-52 max-w-full rounded-full nx-skel opacity-70" />
                </div>
                <div className="h-11 w-28 rounded-full nx-skel shrink-0" />
              </div>
            </div>
          </div>

          {/* Secondary cards row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="glass-card rounded-[26px] p-5 h-44 space-y-3">
              <div className="h-4 w-28 rounded-full nx-skel" />
              <div className="h-10 rounded-xl nx-skel opacity-70" />
              <div className="h-10 rounded-xl nx-skel opacity-55" />
            </div>
            <div className="glass-card rounded-[26px] p-5 h-44 space-y-3">
              <div className="h-4 w-24 rounded-full nx-skel" />
              <div className="h-10 rounded-xl nx-skel opacity-70" />
              <div className="h-10 rounded-xl nx-skel opacity-55" />
            </div>
            <div className="glass-card rounded-[26px] p-5 h-44 space-y-3">
              <div className="h-4 w-32 rounded-full nx-skel" />
              <div className="h-10 rounded-xl nx-skel opacity-70" />
              <div className="h-10 rounded-xl nx-skel opacity-55" />
            </div>
          </div>
        </main>

        {/* Mobile / tablet bottom navbar skeleton */}
        <div className="lg:hidden fixed bottom-3 inset-x-3 h-14 rounded-full glass-strong px-3 flex items-center justify-around gap-2">
          <div className="h-9 flex-1 rounded-full bg-[var(--accent-soft)]" />
          <div className="h-9 flex-1 rounded-full nx-skel" />
          <div className="h-11 w-11 rounded-full nx-skel shrink-0" />
          <div className="h-9 flex-1 rounded-full nx-skel" />
          <div className="h-9 flex-1 rounded-full nx-skel" />
        </div>
      </div>

      <span className="sr-only">{label}</span>
    </div>
  );
}
