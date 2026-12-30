import { useEffect, useState } from 'react';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { useDarkMode } from '../hooks/useDarkMode';
import { studentOrigin } from '../lib/hosts';
import { Brand } from './Brand';
import { DialogGuard } from './DialogGuard';

/** Header of every public page. Its look is mirrored in web-student (SiteHeader.tsx there). */
export function SiteHeader() {
  const [isDark, toggleDark] = useDarkMode();
  const [open, setOpen] = useState(false);
  const here = window.location.pathname.replace(/\/+$/, '') || '/';
  const main = studentOrigin();
  const links = [
    { href: main, label: 'الموقع الرئيسي' },
    { href: `${main}/explore`, label: 'دليل المدرسين' },
    { href: `${main}/pricing`, label: 'الأسعار' },
    { href: `${main}/contact`, label: 'تواصل معنا' },
  ];

  // the page behind the menu stays still
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = '';
    };
  }, [open]);

  const linkCls = (href: string) =>
    `inline-flex items-center min-h-11 px-3 rounded-xl text-sm font-bold transition hover:text-[var(--accent)] hover:bg-[var(--accent-soft)] ${
      href === here ? 'text-[var(--accent)]' : 'text-[var(--text-main)]'
    }`;
  const primaryCls =
    'inline-flex items-center justify-center min-h-11 px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-black whitespace-nowrap transition';
  const iconCls =
    'w-11 h-11 shrink-0 flex items-center justify-center rounded-xl border border-[var(--glass-border)] text-[var(--text-main)] hover:border-[#1D4ED8] cursor-pointer transition';

  return (
    <header dir="rtl" className="sticky top-0 z-30 bg-[var(--glass-bg-strong)] backdrop-blur-xl border-b border-[var(--glass-border)] text-[var(--text-main)]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center gap-2">
        <Brand subtitle="للمدرسين" />
        <nav aria-label="التنقل الرئيسي" className="hidden lg:flex items-center gap-1 ms-4">
          {links.map((l) => (
            <a key={l.href} href={l.href} aria-current={l.href === here ? 'page' : undefined} className={linkCls(l.href)}>
              {l.label}
            </a>
          ))}
        </nav>
        <div className="flex-1" />
        <button type="button" onClick={toggleDark} aria-label={isDark ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'} title="تبديل المظهر" className={iconCls}>
          {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
        </button>
        <a href="/?login=1" className={`${linkCls('/?login=1')} max-lg:hidden`}>
          دخول
        </a>
        <a href="/signup" className={`${primaryCls} max-lg:hidden`}>
          جرّب 15 يوم مجاناً
        </a>
        <button type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="site-menu" aria-label="فتح القائمة" className={`${iconCls} lg:hidden`}>
          <Menu className="w-5 h-5" />
        </button>
      </div>
      {open ? (
        <>
          {/* absolute, not fixed: the header's blur frames anything fixed inside it, and the header is always at the top of the screen */}
          <div aria-hidden="true" onClick={() => setOpen(false)} className="lg:hidden absolute inset-x-0 top-0 h-dvh bg-slate-950/50" />
          <div id="site-menu" aria-label="قائمة الموقع" className="lg:hidden absolute top-0 end-0 h-dvh w-72 max-w-[85vw] overflow-y-auto bg-[var(--bg-base)] shadow-2xl px-4 pb-6">
            <DialogGuard onClose={() => setOpen(false)} />
            <div className="h-16 flex items-center justify-between">
              <span className="font-black text-sm">القائمة</span>
              <button type="button" onClick={() => setOpen(false)} aria-label="إغلاق القائمة" className={iconCls}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="قائمة الموبايل" onClick={() => setOpen(false)} className="flex flex-col gap-1">
            {links.map((l) => (
              <a key={l.href} href={l.href} aria-current={l.href === here ? 'page' : undefined} className={linkCls(l.href)}>
                {l.label}
              </a>
            ))}
            <a href="/?login=1" className={linkCls('/?login=1')}>
              دخول
            </a>
            <a href="/signup" className={`${primaryCls} mt-1`}>
              جرّب 15 يوم مجاناً
            </a>
            </nav>
          </div>
        </>
      ) : null}
    </header>
  );
}
