import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  GraduationCap,
  MessageCircle,
  Moon,
  QrCode,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useDarkMode } from '../hooks/useDarkMode';

export function ForTeachersPage() {
  const [isDark, toggleDark] = useDarkMode();

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8FAFC] dark:bg-[#0A0F1C] text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#111827]/90 backdrop-blur border-b border-slate-200 dark:border-[#1F2937]">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center gap-3">
          <a href="/" className="flex items-center gap-2.5">
            <img src="/icon-192.png" alt="NexoraEDU" className="w-9 h-9 rounded-xl shadow-sm" />
            <div>
              <div className="font-black text-base text-[#1D4ED8] dark:text-[#60A5FA] leading-tight">NexoraEDU</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">للمدرسين والسناتر التعليمية</div>
            </div>
          </a>

          <div className="flex-1" />

          <a
            href="/explore"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-[#1F2937] px-3 py-2 text-xs font-bold hover:border-[#1D4ED8]"
          >
            <GraduationCap className="w-4 h-4 text-[#1D4ED8]" />
            <span>دليل المدرسين</span>
          </a>

          <a
            href="/signup"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-4 py-2 text-xs font-bold transition"
          >
            <span>ابدأ مجاناً</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </a>

          <button
            type="button"
            onClick={toggleDark}
            aria-label="تبديل المظهر"
            className="p-2 rounded-xl border border-slate-200 dark:border-[#1F2937] text-slate-600 dark:text-slate-300"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-12 sm:py-16 space-y-14">
        {/* Hero — Understand the entire value in 10 seconds */}
        <section className="text-center max-w-3xl mx-auto space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 px-4 py-1.5 text-xs font-black">
            <Sparkles className="w-3.5 h-3.5" />
            <span>في 10 ثواني — هتكسب إيه مع NexoraEDU؟</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-black leading-tight text-slate-900 dark:text-white">
            نظّم حصتك، تابع فلوسك، وطمّن ولي الأمر — <span className="text-[#1D4ED8] dark:text-[#3B82F6]">كل ده في مكان واحد</span>
          </h1>

          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
            بدون دفاتر ورق، بدون لخبطة في الاشتراكات، وبدون رسايل يدوية لكل طالب.
            سجّل حسابك مجاناً، جهّز مجموعاتك، وابدأ تستقبل طلاب أونلاين وحضوري فوراً.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <a
              href="/signup"
              className="inline-flex items-center gap-2 rounded-2xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-7 py-3.5 text-sm font-black shadow-lg shadow-blue-500/20 transition"
            >
              <span>سجّل كمدرس مجاناً الآن</span>
              <ArrowLeft className="w-4 h-4" />
            </a>
            <a
              href="/"
              className="inline-flex items-center gap-2 rounded-2xl border border-slate-300 dark:border-[#1F2937] bg-white dark:bg-[#111827] px-6 py-3.5 text-sm font-bold hover:border-[#1D4ED8] transition"
            >
              <span>عندي حساب بالفعل</span>
            </a>
          </div>
        </section>

        {/* 3 Core Gains Grid */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <article className="rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-6 space-y-3 shadow-sm hover:border-[#1D4ED8] transition">
            <div className="w-12 h-12 rounded-2xl bg-[#1D4ED8]/10 text-[#1D4ED8] dark:text-[#60A5FA] flex items-center justify-center">
              <QrCode className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-black text-slate-900 dark:text-white">حضور بالـ QR في ثانية</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              كل طالب له كارت QR خاص بيه. امسحه بكاميرا موبايلك أو جهازك ويتسجل حضوره وانصرافه تلقائياً — أو من الحصص الأونلاين بضغطة دخول.
            </p>
            <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 pt-1">
              <CheckCircle2 className="w-4 h-4" />
              <span>وفّر 15 دقيقة من كل حصة</span>
            </div>
          </article>

          <article className="rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-6 space-y-3 shadow-sm hover:border-[#D97706] transition">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 text-[#D97706] dark:text-[#FBBF24] flex items-center justify-center">
              <CreditCard className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-black text-slate-900 dark:text-white">متابعة الفلوس والمحفظة</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              شوف في لحظة مين دفع ومين متأخر، صافي ربحك بعد المصروفات، وتفاصيل محفظتك والعمولات بدون أي حسابات يدوية.
            </p>
            <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 pt-1">
              <CheckCircle2 className="w-4 h-4" />
              <span>صفر اشتراكات ضايعة أو منسية</span>
            </div>
          </article>

          <article className="rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-6 space-y-3 shadow-sm hover:border-emerald-500 transition">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <MessageCircle className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-black text-slate-900 dark:text-white">تقرير جاهز لولي الأمر</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              ابعت لولي الأمر على واتساب بضغطة واحدة: حالة الحضور، درجات الامتحانات، وموقف الاشتراك الشهري + لينك يتابع بيه ابنه بنفسه.
            </p>
            <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 pt-1">
              <CheckCircle2 className="w-4 h-4" />
              <span>ثقة أعلى من أولياء الأمور</span>
            </div>
          </article>
        </section>

        {/* Bottom Trust Strip */}
        <section className="rounded-3xl bg-gradient-to-l from-[#0F172A] to-[#1E3A8A] text-white p-8 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-2 text-center md:text-right">
            <div className="inline-flex items-center gap-2 text-amber-300 text-xs font-bold">
              <ShieldCheck className="w-4 h-4" />
              <span>بيانات طلابك مشفّرة بالكامل (AES-256) ومراجعة سريعة لتفعيل حسابك</span>
            </div>
            <h3 className="text-xl sm:text-2xl font-black">جاهز تجرّب المنصة مع أول مجموعة؟</h3>
          </div>
          <a
            href="/signup"
            className="shrink-0 inline-flex items-center gap-2 rounded-2xl bg-[#F59E0B] hover:bg-[#D97706] text-slate-950 px-7 py-3.5 text-sm font-black transition"
          >
            <span>ابدأ حسابك المجاني</span>
            <ArrowLeft className="w-4 h-4" />
          </a>
        </section>
      </main>
    </div>
  );
}
