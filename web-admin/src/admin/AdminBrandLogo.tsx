interface MarkProps {
  size?: number;
  className?: string;
  /** Draw the rounded dark tile behind the N (omit on dark surfaces that already provide one). */
  tile?: boolean;
}

/** "Command Pulse" N-monogram: emerald + white N crossed by a cyan pulse wave and control node. */
export function AdminBrandMark({ size = 40, className, tile = true }: MarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      role="img"
      aria-label="NexoraEDU Control"
      className={className}
    >
      {tile ? <rect width="64" height="64" rx="14" fill="#0D1318" /> : null}
      <path d="M19 47V17l20 30" stroke="#10B981" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M45 17v30" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
      <path d="M7 32h14l5-8 7 16 5-8h9" stroke="#06B6D4" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="55" cy="32" r="3.5" fill="#06B6D4" />
    </svg>
  );
}

export function AdminControlBadge({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-black tracking-wide text-white bg-gradient-to-l from-[#10B981] to-[#06B6D4] ${className}`}
    >
      CONTROL • لوحة المالك
    </span>
  );
}

interface LogoProps {
  markSize?: number;
  /** "dark" = light text for dark surfaces; "auto" follows the dark class. */
  tone?: 'dark' | 'auto';
  stacked?: boolean;
}

export function AdminBrandLogo({ markSize = 40, tone = 'dark', stacked = false }: LogoProps) {
  const text = tone === 'dark' ? 'text-white' : 'text-slate-900 dark:text-white';
  return (
    <div className={`flex ${stacked ? 'flex-col items-center text-center' : 'items-center'} gap-3`}>
      <AdminBrandMark size={markSize} className="shrink-0 drop-shadow-md" />
      <div className={stacked ? 'space-y-1.5' : 'space-y-1'}>
        <div className={`font-black leading-none ${stacked ? 'text-2xl' : 'text-base'} ${text}`}>NexoraEDU</div>
        <AdminControlBadge />
      </div>
    </div>
  );
}
