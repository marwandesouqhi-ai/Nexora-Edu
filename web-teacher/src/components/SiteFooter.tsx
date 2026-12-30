import type { ReactNode } from 'react';
import { Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import {
  BUSINESS_ADDRESS,
  BUSINESS_EMAIL,
  BUSINESS_FACEBOOK_URL,
  BUSINESS_PHONE,
  BUSINESS_PHONE_INTL,
  BUSINESS_WHATSAPP_URL,
} from '../lib/contact';
import { studentOrigin } from '../lib/hosts';
import { Brand } from './Brand';

const linkCls = 'w-fit min-w-11 inline-flex items-center gap-1.5 min-h-11 lg:min-h-0 py-0.5 hover:text-[var(--accent)] transition';
const icon = 'w-3.5 h-3.5 shrink-0';

const Column = ({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) => (
  <nav aria-label={title} className={`flex flex-col gap-0.5 ${className}`}>
    <div className="font-black text-sm text-[var(--accent)] pb-0.5">{title}</div>
    {children}
  </nav>
);

/** Shared footer of every page that opens without signing in. */
export function SiteFooter() {
  const main = studentOrigin();
  return (
    <footer dir="rtl" className="relative border-t border-[var(--glass-border)] bg-[var(--glass-bg-strong)] text-[var(--text-muted)]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10 grid grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1.3fr] gap-x-6 gap-y-6 text-xs font-bold">
        <div className="col-span-2 lg:col-span-1 space-y-1.5">
          <Brand subtitle="للمدرسين" />
          <p className="max-w-xs leading-relaxed">حضور واشتراكات وامتحانات ومتابعة ولي الأمر للمدرسين والسناتر.</p>
          <p>© 2026 <span dir="ltr">NexoraEdu</span></p>
        </div>
        <Column title="تصفّح">
          <a href="/for-teachers#features" className={linkCls}>المميزات</a>
          <a href="/for-teachers#pricing" className={linkCls}>الأسعار والحاسبة</a>
          <a href="/signup" className={linkCls}>جرّب 15 يوم مجاناً</a>
          <a href="/?login=1" className={linkCls}>دخول المدرسين</a>
          <a href={main} className={linkCls}>الموقع الرئيسي</a>
        </Column>
        <Column title="معلومات وسياسات">
          <a href={`${main}/pricing`} className={linkCls}>الأسعار</a>
          <a href={`${main}/terms`} className={linkCls}>الشروط والأحكام</a>
          <a href={`${main}/refund`} className={linkCls}>سياسة الاسترجاع</a>
          <a href={`${main}/privacy`} className={linkCls}>سياسة الخصوصية</a>
          <a href={`${main}/contact`} className={linkCls}>تواصل معنا</a>
        </Column>
        <Column title="التواصل" className="max-lg:col-span-2 max-lg:grid max-lg:grid-cols-2 max-lg:gap-x-6 max-lg:[&>div]:col-span-2">
          <a href={`tel:${BUSINESS_PHONE_INTL}`} className={linkCls}>
            <Phone className={icon} />
            <span dir="ltr">{BUSINESS_PHONE}</span>
          </a>
          <a href={BUSINESS_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
            <MessageCircle className={icon} />
            <span>
              واتساب <span dir="ltr">{BUSINESS_PHONE}</span>
            </span>
          </a>
          <a href={`mailto:${BUSINESS_EMAIL}`} className={linkCls}>
            <Mail className={icon} />
            <span dir="ltr">{BUSINESS_EMAIL}</span>
          </a>
          <a href={BUSINESS_FACEBOOK_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
            <svg viewBox="0 0 24 24" aria-hidden="true" className={icon} fill="currentColor">
              <path d="M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12Z" />
            </svg>
            <span>صفحتنا على فيسبوك</span>
          </a>
          <span className="inline-flex items-center gap-1.5 min-h-11 lg:min-h-0 py-0.5">
            <MapPin className={icon} />
            {BUSINESS_ADDRESS}
          </span>
        </Column>
      </div>
    </footer>
  );
}
