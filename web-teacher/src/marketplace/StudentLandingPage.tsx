import { useState } from 'react';
import {
  ArrowLeft,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  GraduationCap,
  MapPin,
  Moon,
  Radio,
  ShieldCheck,
  Star,
  Sun,
  Users,
} from 'lucide-react';
import { useDarkMode } from '../hooks/useDarkMode';
import { teacherOrigin } from '../lib/hosts';

const FEATURES = [
  {
    icon: MapPin,
    title: 'ابحث عن مدرسك',
    desc: 'دليل مدرسين بالمادة والمرحلة، وميزة «الأقرب ليا» تظهر لك مدرسين منطقتك، مع كل مدرسي الأونلاين.',
  },
  {
    icon: Users,
    title: 'احجز مجموعتك',
    desc: 'قدّم على المجموعة من صفحة المدرس، وتتابع حالة طلبك لحد ما المدرس يوافق.',
  },
  {
    icon: CreditCard,
    title: 'ادفع بأمان أونلاين',
    desc: 'بطاقة أو فوري أو محفظة إلكترونية، ويوصلك إيصال محفوظ وسجل بكل مدفوعاتك.',
  },
  {
    icon: BookOpenCheck,
    title: 'حضور ودرجات وامتحانات',
    desc: 'تابع حضورك ودرجاتك وجدول مجموعتك، وادخل امتحاناتك أونلاين وشوف النتيجة.',
  },
  {
    icon: Radio,
    title: 'حصص لايف ومسجّلة',
    desc: 'ادخل حصص مدرسك المباشرة من نفس المنصة، وراجع الحصص المسجّلة وقت ما تحب.',
  },
  {
    icon: Star,
    title: 'تقييمات حقيقية',
    desc: 'التقييم بيكتبه الطلاب المشتركين فعلاً، علشان تختار بثقة.',
  },
];

const STEPS = [
  { n: '١', title: 'اختر مدرسك', desc: 'من الدليل بالمادة والمرحلة والمنطقة.' },
  { n: '٢', title: 'قدّم على المجموعة', desc: 'وانتظر موافقة المدرس.' },
  { n: '٣', title: 'ادفع وابدأ', desc: 'ادفع أونلاين وتابع حصصك من بوابتك.' },
];

const FAQS = [
  {
    q: 'هل التسجيل للطلاب مجاني؟',
    a: 'نعم، تصفح الدليل والتقديم مجانيين. الدفع بيكون لاشتراك المجموعة نفسها.',
  },
  {
    q: 'معايا كود انضمام من مدرسي، أعمل إيه؟',
    a: 'ادخل «بوابة الطالب» وسجّل بالكود ورقم الهاتف المسجّل عند المدرس، وهتلاقي حضورك ودرجاتك.',
  },
  {
    q: 'ولي الأمر يقدر يتابع؟',
    a: 'أيوه، المدرس بيبعت لولي الأمر رابط متابعة من غير تسجيل دخول.',
  },
  {
    q: 'بياناتي محمية؟',
    a: 'بيانات كل مدرس معزولة ومشفّرة، ولا يشوف بياناتك غير مدرسك.',
  },
];

export function StudentLandingPage() {
  const [isDark, toggleDark] = useDarkMode();
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8FAFC] dark:bg-[#0A0F1C] text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#0A0F1C]/90 backdrop-blur-xl border-b border-slate-200 dark:border-[#1F2937]">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center gap-3">
          <a href="/" className="flex items-center gap-2.5">
            <img src="/icon-192.png" alt="NexoraEDU" className="w-9 h-9 rounded-xl shadow-sm" />
            <div>
              <div className="font-black text-base text-[#1D4ED8] dark:text-[#60A5FA] leading-tight">NexoraEDU</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">منصة الطلاب والمدرسين</div>
            </div>
          </a>
          <div className="flex-1" />
          <a
            href="/portal"
            className="inline-flex items-center rounded-xl border border-slate-200 dark:border-[#1F2937] px-3 py-2 text-xs font-bold hover:border-[#1D4ED8] transition"
          >
            بوابة الطالب
          </a>
          <button
            type="button"
            onClick={toggleDark}
            aria-label="تبديل المظهر"
            title="تبديل المظهر"
            className="min-w-11 min-h-11 flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#1F2937] text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-10 sm:py-14 space-y-16">
        <section className="text-center max-w-3xl mx-auto space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full bg-blue-100 dark:bg-blue-500/15 text-blue-800 dark:text-blue-300 px-4 py-1.5 text-xs font-black">
            <GraduationCap className="w-3.5 h-3.5" />
            <span>نيكسورا إديوكيشن — للطلاب</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-black leading-[1.25]">
            لاقي مدرسك، احجز مجموعتك،{' '}
            <span className="text-[#1D4ED8] dark:text-[#3B82F6]">وتابع مستواك في مكان واحد</span>
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
            دليل مدرسين بالمادة والمرحلة والمنطقة، تقديم ودفع أونلاين، وبوابة تتابع منها الحضور والدرجات
            والامتحانات والحصص.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <a
              href="/explore"
              className="inline-flex items-center gap-2 rounded-2xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-7 py-3.5 text-sm font-black shadow-lg shadow-blue-500/25 transition"
            >
              <span>ابحث عن مدرس</span>
              <ArrowLeft className="w-4 h-4" />
            </a>
            <a
              href="/portal"
              className="inline-flex items-center gap-2 rounded-2xl border border-slate-300 dark:border-[#1F2937] bg-white dark:bg-[#111827] px-6 py-3.5 text-sm font-bold hover:border-[#1D4ED8] transition"
            >
              معايا كود انضمام
            </a>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-bold text-slate-500 dark:text-slate-400 pt-1">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              دفع آمن وإيصالات محفوظة
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[#1D4ED8]" />
              مجاني للطالب
            </span>
          </div>
        </section>

        <section id="features" className="space-y-6">
          <h2 className="text-2xl sm:text-3xl font-black text-center">كل اللي محتاجه كطالب</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURES.map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-5 space-y-2 hover:border-[#1D4ED8]/60 transition"
              >
                <div className="w-10 h-10 rounded-xl bg-[#1D4ED8]/10 text-[#1D4ED8] dark:text-[#60A5FA] flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="font-black text-sm">{title}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-6 sm:p-8 space-y-6">
          <h2 className="text-xl sm:text-2xl font-black text-center">إزاي تبدأ؟</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {STEPS.map((s) => (
              <div key={s.n} className="text-center space-y-2">
                <div className="mx-auto w-11 h-11 rounded-full bg-[#1D4ED8] text-white font-black flex items-center justify-center">
                  {s.n}
                </div>
                <div className="font-black text-sm">{s.title}</div>
                <p className="text-xs text-slate-600 dark:text-slate-300">{s.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="faq" className="max-w-3xl mx-auto space-y-4">
          <h2 className="text-2xl font-black text-center">أسئلة شائعة</h2>
          <div className="space-y-2">
            {FAQS.map((f, i) => {
              const open = openFaq === i;
              return (
                <div key={f.q} className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937]">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(open ? null : i)}
                    className="w-full flex items-center justify-between gap-3 px-5 py-4 text-start text-sm font-black cursor-pointer"
                    aria-expanded={open}
                  >
                    <span>{f.q}</span>
                    <ChevronDown className={`w-4 h-4 shrink-0 transition ${open ? 'rotate-180' : ''}`} />
                  </button>
                  {open ? (
                    <p className="px-5 pb-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{f.a}</p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-[#1F2937] py-8 mt-6">
        <div className="max-w-6xl mx-auto px-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="font-bold text-slate-700 dark:text-slate-300">نيكسورا إديوكيشن — NexoraEDU</div>
          <div className="flex flex-wrap items-center gap-4 font-bold">
            <a href="/explore" className="hover:text-[#1D4ED8]">دليل المدرسين</a>
            <a href="/portal" className="hover:text-[#1D4ED8]">بوابة الطالب</a>
            <a href="/privacy" className="hover:text-[#1D4ED8]">سياسة الخصوصية</a>
            <a href={`${teacherOrigin()}/for-teachers`} className="hover:text-[#1D4ED8]">أنت مدرس؟ ادخل من هنا</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
