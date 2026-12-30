import { useState } from 'react';
import {
  BookOpenCheck,
  ChevronDown,
  ClipboardCheck,
  CreditCard,
  KeyRound,
  MapPin,
  MessageCircle,
  Radio,
  Star,
  Users,
} from 'lucide-react';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { SiteFooter } from '../components/SiteFooter';
import { SiteHeader } from '../components/SiteHeader';
import { teacherOrigin } from '../lib/hosts';
import { LandingHero } from './LandingHero';

const FEATURES = [
  {
    icon: MapPin,
    title: 'ابحث عن مدرسك',
    desc: 'بالمادة والمرحلة، أو الأقرب لمنطقتك، أو أونلاين.',
  },
  {
    icon: Users,
    title: 'احجز مجموعتك',
    desc: 'قدّم من صفحة المدرس، وتابع طلبك لحد ما يوافق.',
  },
  {
    icon: CreditCard,
    title: 'ادفع بالطريقة اللي تناسبك',
    desc: 'كاش في السنتر، أو تحويل محفظة، أو InstaPay.',
  },
  {
    icon: BookOpenCheck,
    title: 'حضور ودرجات وامتحانات',
    desc: 'شوف حضورك ودرجاتك، وادخل امتحاناتك أونلاين.',
  },
  {
    icon: Radio,
    title: 'حصص لايف ومسجّلة',
    desc: 'ادخل الحصة المباشرة، وراجع المسجّل وقت ما تحب.',
  },
  {
    icon: Star,
    title: 'تقييمات حقيقية',
    desc: 'التقييم بيكتبه الطلاب المشتركين فعلاً، علشان تختار بثقة.',
  },
];

const STEPS = [
  { n: '1', title: 'اختر مدرسك', desc: 'من الدليل بالمادة والمرحلة والمنطقة.' },
  { n: '2', title: 'قدّم على المجموعة', desc: 'وانتظر موافقة المدرس.' },
  { n: '3', title: 'ادفع وابدأ', desc: 'كاش أو تحويل لمدرسك، وتابع حصصك من بوابتك.' },
];

const PARENT_STEPS = [
  {
    icon: KeyRound,
    title: 'خد الكود أو الرابط من المدرس',
    desc: 'كود ولي الأمر أو رابط متابعة يفتح على طول.',
  },
  {
    icon: ClipboardCheck,
    title: 'تابع كل حاجة في صفحة واحدة',
    desc: 'الحضور والدرجات والاشتراك، لكل ولادك.',
  },
  {
    icon: MessageCircle,
    title: 'التقرير يوصلك على واتساب',
    desc: 'تعرف مستوى ابنك من غير ما تسأل.',
  },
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

/** What the student sees in the portal. Sample data, desktop only. */
export function StudentLandingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      <EducationBackground screen="home" />
      <SiteHeader />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 lg:py-20 space-y-14 lg:space-y-20">
        <LandingHero />

        <section id="features" className="space-y-6">
          <h2 className="text-2xl sm:text-3xl font-black text-center">كل اللي محتاجه كطالب</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURES.map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-4 sm:p-5 flex sm:flex-col gap-3 hover:border-[#1D4ED8]/60 transition"
              >
                <div className="w-10 h-10 shrink-0 rounded-xl bg-[#1D4ED8]/10 text-[#1D4ED8] dark:text-[#60A5FA] flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-black text-sm">{title}</h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-3xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-6 sm:p-8 space-y-6">
          <h2 className="text-xl sm:text-2xl font-black text-center">إزاي تبدأ؟</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {STEPS.map((s) => (
              <div key={s.n} className="text-center space-y-2">
                <div className="mx-auto w-11 h-11 rounded-full bg-[#1D4ED8] text-white font-black flex items-center justify-center">
                  {s.n}
                </div>
                <div className="font-black text-sm">{s.title}</div>
                <p className="text-sm text-slate-600 dark:text-slate-300">{s.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="parents" aria-labelledby="parents-title" className="scroll-mt-20 rounded-3xl bg-[#EEF2FF] dark:bg-[#0F172A] border border-blue-100 dark:border-[#1F2937] p-6 sm:p-8 space-y-6">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <h2 id="parents-title" className="text-xl sm:text-2xl font-black">لولي الأمر</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              اطمّن على ابنك أو بنتك من موبايلك في 3 خطوات.
            </p>
          </div>
          <ol className="grid grid-cols-1 md:grid-cols-3 gap-3 lg:gap-4">
            {PARENT_STEPS.map(({ icon: Icon, title, desc }, i) => (
              <li key={title} className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-[#1F2937] p-4 lg:p-5 space-y-1.5">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </span>
                  <h3 className="font-black text-sm">{i + 1}. {title}</h3>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{desc}</p>
              </li>
            ))}
          </ol>
          <div className="text-center">
            <a href="/portal?tab=code" className="inline-flex items-center min-h-11 text-sm font-black text-[#1D4ED8] dark:text-[#60A5FA] hover:underline">
              معاك كود ولي الأمر؟ ادخل بيه من هنا
            </a>
          </div>
        </section>

        <section id="faq" className="max-w-3xl mx-auto space-y-4">
          <h2 className="text-2xl font-black text-center">أسئلة شائعة</h2>
          <div className="space-y-2">
            {FAQS.map((f, i) => {
              const open = openFaq === i;
              return (
                <div key={f.q} className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937]">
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
                    <p className="px-5 pb-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{f.a}</p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="closing-title" className="glass-card rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row items-center justify-between gap-5">
          <div className="text-center sm:text-start space-y-1">
            <h2 id="closing-title" className="text-lg sm:text-xl font-black">ابدأ ١٥ يوم مجانًا</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              من غير بطاقة بنكية. سجّل، اعمل مجموعتك، وابدأ الحضور والامتحانات.
            </p>
          </div>
          <a
            href={`${teacherOrigin()}/for-teachers`}
            className="accent-btn inline-flex min-h-12 w-full sm:w-auto shrink-0 items-center justify-center rounded-2xl px-6 text-sm font-black"
          >
            سجّل كمدرس
          </a>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
