interface MarkProps {
  size?: number;
  className?: string;
  tile?: boolean;
}

/** Nexora Edu Control glass icon (graduation cap + open book + gear badge). */
export function AdminBrandMark({ size = 40, className = '' }: MarkProps) {
  const radius = Math.max(8, Math.round(size * 0.27));
  return (
    <img
      src="/icon-192.png"
      alt="Nexora Edu Control"
      width={size}
      height={size}
      style={{ width: size, height: size, borderRadius: radius }}
      className={`object-cover ring-1 ring-white/15 shadow-md select-none ${className}`}
    />
  );
}

export function AdminControlBadge({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-wide bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)] ${className}`}
    >
      CONTROL • لوحة المالك
    </span>
  );
}

interface LogoProps {
  markSize?: number;
  tone?: 'dark' | 'auto';
  stacked?: boolean;
}

export function AdminBrandLogo({ markSize = 40, stacked = false }: LogoProps) {
  return (
    <div className={`flex ${stacked ? 'flex-col items-center text-center' : 'items-center'} gap-3`}>
      <AdminBrandMark size={markSize} className="shrink-0" />
      <div className={stacked ? 'space-y-1.5' : 'space-y-1'}>
        <div className={`font-bold leading-none ${stacked ? 'text-2xl' : 'text-base'} text-[var(--text-main)]`}>
          Nexora Edu
        </div>
        <AdminControlBadge />
      </div>
    </div>
  );
}
