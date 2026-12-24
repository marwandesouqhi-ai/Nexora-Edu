import { PRODUCT_NAME } from '../lib/brand';

/** The one logo of the site: mark + "Nexora EDU" wordmark. */
export function Brand({ href = '/', subtitle }: { href?: string; subtitle?: string }) {
  return (
    <a href={href} aria-label={`${PRODUCT_NAME} - الصفحة الرئيسية`} className="flex items-center gap-2.5 min-w-0 min-h-11">
      <img src="/icon-192.png" alt="" width={36} height={36} className="w-9 h-9 rounded-xl shadow-sm shrink-0" />
      <span className="min-w-0 leading-tight">
        <span dir="ltr" className="block w-fit font-black text-base text-[#1D4ED8] dark:text-[#60A5FA] whitespace-nowrap">{PRODUCT_NAME}</span>
        {subtitle ? <span className="block text-[11px] text-[var(--text-muted)] truncate">{subtitle}</span> : null}
      </span>
    </a>
  );
}
