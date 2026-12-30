import { useState, type FormEvent } from 'react';
import { ArrowLeft, ClipboardCheck, QrCode, ScanLine, ShieldCheck, Wallet } from 'lucide-react';
import { teacherOrigin } from '../lib/hosts';

/** The four things the platform does, in one line each, right under the product screen. */
const PILLARS = [
  { icon: QrCode, label: 'حضور بالـQR في ثانية' },
  { icon: ClipboardCheck, label: 'امتحانات بتتصحح لوحدها' },
  { icon: ShieldCheck, label: 'ولي الأمر يتابع بكود' },
  { icon: Wallet, label: 'اشتراكات ومتابعة للمدرس' },
];

/**
 * The first screen of the student site: one promise, the product itself, and the way in.
 * The screen is a real capture of the teacher portal (exams with grades), shipped as a static
 * image so the hero never waits on a live session.
 */
export function LandingHero() {
  const [code, setCode] = useState('');

  const openPortal = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = code.trim().toUpperCase();
    window.location.assign(typed ? `/portal?c=${encodeURIComponent(typed)}` : '/portal?tab=code');
  };

  return (
    <section aria-labelledby="hero-title" className="pt-8 sm:pt-12 lg:pt-14 text-center">
      <span className="glass-soft inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[12.5px] font-bold text-[var(--text-main)]">
        <span className="w-2 h-2 rounded-full bg-[var(--accent)]" aria-hidden="true" />
        منصة الدروس الخصوصية المصرية
      </span>

      <h1
        id="hero-title"
        className="mx-auto mt-5 max-w-[19ch] text-[34px] sm:text-[44px] lg:text-[52px] font-black leading-[1.18] tracking-[-0.02em]"
      >
        مجموعتك، حضورك، وامتحاناتك{' '}
        <span className="bg-gradient-to-l from-[var(--accent-from)] to-[var(--accent-to)] bg-clip-text text-transparent">
          بتتصحح لوحدها
        </span>
      </h1>

      <p className="mx-auto mt-4 max-w-[620px] text-[15px] lg:text-[17px] leading-[1.75] text-slate-600 dark:text-slate-300">
        NexoraEdu منصة واحدة لإدارة الدروس الخصوصية: الطلاب والمجموعات، الحضور بالـQR، الامتحانات
        والدرجات، والاشتراكات. وولي الأمر يتابع بكود الطالب.
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <a
          href={`${teacherOrigin()}/for-teachers`}
          className="accent-btn inline-flex min-h-12 items-center justify-center rounded-2xl px-6 text-sm font-black"
        >
          ابدأ ١٥ يوم مجانًا
        </a>
        <a
          href="/explore"
          className="glass-pill-btn inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-6 text-sm font-black"
        >
          دليل المدرسين
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </a>
      </div>

      <form onSubmit={openPortal} className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <label htmlFor="hero-code" className="text-[13px] text-slate-600 dark:text-slate-300">
          معاك كود من مدرسك؟
        </label>
        <div className="glass-input flex items-center gap-1 rounded-xl p-0.5">
          <input
            id="hero-code"
            name="code"
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="كود الطالب"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="w-[104px] lg:w-[132px] bg-transparent px-2 py-1.5 text-[13px] text-[var(--text-main)] outline-none"
          />
          <button
            type="submit"
            className="rounded-lg bg-[var(--accent-soft)] px-2.5 py-1.5 text-xs font-bold text-[var(--accent)] hover:bg-[var(--accent-border)] transition"
          >
            دخول
          </button>
        </div>
      </form>

      <div className="relative mx-auto mt-10 lg:mt-12 max-w-[1080px]">
        <div className="glass-card rounded-[26px] lg:rounded-[30px] p-2 lg:p-2.5">
          <img
            src="/landing/portal-exams.webp"
            srcSet="/landing/portal-exams-1200.webp 1200w, /landing/portal-exams.webp 1600w"
            sizes="(max-width: 768px) 92vw, 1080px"
            width={1600}
            height={813}
            alt="شاشة بوابة المدرس: امتحانات الطلاب ودرجاتهم"
            className="block w-full rounded-[20px] lg:rounded-[24px] border border-[var(--glass-border)] dark:hidden"
            loading="eager"
            decoding="async"
          />
          <img
            src="/landing/portal-exams-dark.webp"
            srcSet="/landing/portal-exams-dark-1200.webp 1200w, /landing/portal-exams-dark.webp 1600w"
            sizes="(max-width: 768px) 92vw, 1080px"
            width={1600}
            height={813}
            alt="شاشة بوابة المدرس في الوضع الداكن: امتحانات الطلاب ودرجاتهم"
            className="hidden w-full rounded-[20px] lg:rounded-[24px] border border-[var(--glass-border)] dark:block"
            loading="eager"
            decoding="async"
          />
        </div>

        <div className="glass-strong absolute -top-4 start-3 lg:-top-5 lg:start-8 flex items-center gap-2.5 rounded-2xl px-3 py-2 lg:px-4 lg:py-2.5 shadow-lg">
          <span className="w-9 h-9 lg:w-10 lg:h-10 grid place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
            <ScanLine className="w-4 h-4 lg:w-5 lg:h-5" aria-hidden="true" />
          </span>
          <span className="text-start">
            <span className="block text-[12.5px] lg:text-[13px] font-black">امتحان اتصحح</span>
            <span className="block text-[11px] lg:text-[11.5px] text-slate-600 dark:text-slate-300">الدرجة ظهرت لوحدها</span>
          </span>
          <span className="text-[15px] lg:text-[17px] font-black text-[var(--accent)]">5/5</span>
        </div>
      </div>

      <ul className="mx-auto mt-4 grid max-w-[1080px] grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
        {PILLARS.map(({ icon: Icon, label }) => (
          <li
            key={label}
            className="glass-card flex items-center gap-2.5 rounded-2xl px-3 py-3 lg:px-4 lg:py-3.5 text-start"
          >
            <span className="w-8 h-8 shrink-0 grid place-items-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Icon className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="text-[12.5px] lg:text-[13px] font-bold leading-snug">{label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
