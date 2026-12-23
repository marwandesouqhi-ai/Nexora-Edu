import { Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import {
  BUSINESS_ADDRESS,
  BUSINESS_EMAIL,
  BUSINESS_NAME,
  BUSINESS_PHONE,
  BUSINESS_PHONE_INTL,
  BUSINESS_WHATSAPP_URL,
} from '../lib/contact';
import { teacherOrigin } from '../lib/hosts';

const POLICY_LINKS = [
  { href: '/pricing', label: 'الأسعار' },
  { href: '/terms', label: 'الشروط والأحكام' },
  { href: '/refund', label: 'سياسة الاسترجاع' },
  { href: '/contact', label: 'تواصل معنا' },
  { href: '/privacy', label: 'سياسة الخصوصية' },
];

const linkCls = 'w-fit inline-flex items-center gap-1.5 py-0.5 hover:text-[var(--accent)] transition';
const headingCls = 'font-black text-xs text-[var(--accent)] pb-0.5';

/** Shared footer of every page that opens without signing in. */
export function PublicFooter() {
  return (
    <footer
      dir="rtl"
      className="mt-6 border-t border-[var(--glass-border)] bg-[var(--glass-bg-strong)] text-[var(--text-muted)]"
    >
      <div className="max-w-6xl mx-auto px-4 py-5 grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-4 text-[11px] font-bold">
        <div className="col-span-2 flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <img src="/icon-192.png" alt="" className="w-7 h-7 rounded-lg" />
            <span className="font-black text-sm text-[var(--text-main)]">{BUSINESS_NAME}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5 py-0.5">
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              {BUSINESS_ADDRESS}
            </span>
            <a href={`tel:${BUSINESS_PHONE_INTL}`} className={linkCls}>
              <Phone className="w-3.5 h-3.5 shrink-0" />
              <span dir="ltr">{BUSINESS_PHONE}</span>
            </a>
            <a href={BUSINESS_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span>
                واتساب <span dir="ltr">{BUSINESS_PHONE_INTL}</span>
              </span>
            </a>
            <a href={`mailto:${BUSINESS_EMAIL}`} className={linkCls}>
              <Mail className="w-3.5 h-3.5 shrink-0" />
              <span dir="ltr">{BUSINESS_EMAIL}</span>
            </a>
          </div>
        </div>
        <nav aria-label="السياسات" className="flex flex-col gap-0.5">
          <div className={headingCls}>معلومات وسياسات</div>
          {POLICY_LINKS.map((l) => (
            <a key={l.href} href={l.href} className={linkCls}>
              {l.label}
            </a>
          ))}
        </nav>
        <nav aria-label="تصفّح" className="flex flex-col gap-0.5">
          <div className={headingCls}>تصفّح</div>
          <a href="/explore" className={linkCls}>دليل المدرسين</a>
          <a href="/subjects/" className={linkCls}>دليل المواد الدراسية</a>
          <a href="/stages/" className={linkCls}>المراحل الدراسية</a>
          <a href="/portal" className={linkCls}>بوابة الطالب</a>
          <a href={`${teacherOrigin()}/for-teachers`} className={linkCls}>أنت مدرس؟ ادخل من هنا</a>
        </nav>
      </div>
    </footer>
  );
}
