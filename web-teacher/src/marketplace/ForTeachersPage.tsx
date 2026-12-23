import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  GraduationCap,
  MessageCircle,
  Moon,
  Play,
  QrCode,
  Radio,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useDarkMode } from '../hooks/useDarkMode';
import { studentOrigin } from '../lib/hosts';
import { EducationBackground } from '../backgrounds/EducationBackground';

/**
 * Add real success partners (centers, payment gateways, etc.) here later.
 * The section renders automatically once at least one verified partner is listed.
 */
interface SuccessPartner {
  name: string;
  role: string;
  logoUrl?: string;
  active?: boolean;
}
const DEFAULT_SUCCESS_PARTNERS: SuccessPartner[] = [];

/**
 * Tutorial videos & success partners are managed dynamically from Admin Web (`platform_settings/landing_content`).
 * Each section renders automatically once at least one active item is configured.
 */
interface TutorialVideo {
  title: string;
  facebookUrl: string;
  duration?: string;
  thumbnailUrl?: string;
  tag?: string;
  active?: boolean;
}
const DEFAULT_TUTORIAL_VIDEOS: TutorialVideo[] = [];

const FEATURE_GROUPS: { title: string; blurb: string; items: string[] }[] = [
  {
    title: 'الطلاب والمجموعات',
    blurb: 'ابدأ منظّم من أول يوم',
    items: [
      'إضافة الطلاب يدوياً أو استيراد قائمة كاملة من ملف',
      'مجموعات بمواعيد وأسعار مستقلة لكل مجموعة',
      'ملف كامل لكل طالب: بياناته وحضوره ودرجاته ومدفوعاته في شاشة واحدة',
      'كارت طالب جاهز للطباعة والمشاركة',
      'رابط دعوة لمرة واحدة ينضم به الطالب بنفسه',
    ],
  },
  {
    title: 'الحضور والغياب',
    blurb: 'تسجيل في ثانية بدل الورقة',
    items: [
      'مسح كارت QR موحّد بالكاميرا لتسجيل الحضور فوراً',
      'كشف حضور سريع للمجموعة كلها بضغطة',
      'كارت واحد للطالب عند كل مدرسيه، وكل مدرس يرى بياناته فقط',
      'رابط متابعة لولي الأمر بدون تسجيل دخول',
    ],
  },
  {
    title: 'الاشتراكات والتحصيل',
    blurb: 'اعرف مين دفع ومين متأخر',
    items: [
      'متابعة اشتراك كل طالب وحالة الدفع',
      'تسجيل التحصيل يدوياً مع نسبة التحصيل لكل مجموعة',
      'دفع إلكتروني للطلاب عبر بوابة دفع آمنة مع إيصالات محفوظة',
      'سجل مدفوعات كامل يظهر للطالب أيضاً',
    ],
  },
  {
    title: 'الحصص الأونلاين',
    blurb: 'لايف ومسجّلة بحماية',
    items: [
      'حصص مباشرة داخل المنصة أو عبر يوتيوب',
      'علامة مائية باسم وكود الطالب على المحتوى',
      'تسجيل حضور تلقائي للطلاب المنضمين',
      'المحتوى يظهر للمشتركين فقط',
    ],
  },
  {
    title: 'الامتحانات وبنك الأسئلة',
    blurb: 'من الاختبار للنتيجة',
    items: [
      'بنك أسئلة تبني منه الامتحانات بسرعة',
      'امتحانات أونلاين بتصحيح تلقائي',
      'تصحيح جماعي ورصد الدرجات',
      'جدول للامتحانات والمواعيد',
      'إرسال النتائج لولي الأمر',
    ],
  },
  {
    title: 'الماليات والأرباح',
    blurb: 'صورة واضحة لفلوسك',
    items: [
      'تسجيل المصروفات وحساب صافي الربح',
      'تقارير مالية ورسوم بيانية',
      'محفظة بإجمالي المبيعات وعمولة المنصة والرصيد القابل للسحب',
      'طلب سحب وتسويات شفافة لأرباح الدليل',
    ],
  },
  {
    title: 'التواصل مع الطلاب وأولياء الأمور',
    blurb: 'الكل على نفس الصفحة',
    items: [
      'رسائل جماعية لمجموعة كاملة',
      'إشعارات داخل المنصة وعلى الموبايل',
      'تقرير جاهز لولي الأمر على واتساب',
      'مركز دعم فني للمدرس',
    ],
  },
  {
    title: 'الفريق والمساعدين',
    blurb: 'وزّع الشغل بأمان',
    items: [
      'أضف مساعدين بحسابات منفصلة',
      'تحكم دقيق في صلاحيات كل مساعد',
      'حجب المصروفات والأرباح عن المساعدين',
    ],
  },
  {
    title: 'صفحتك العامة ودليل المدرسين',
    blurb: 'طلاب جدد يوصلولك',
    items: [
      'صفحة عامة باسمك وصورتك ومجموعاتك',
      'ظهور في دليل المدرسين مع ميزة «الأقرب ليا»',
      'تقديم الطلاب على مجموعاتك أونلاين',
      'تقييمات موثّقة من الطلاب المشتركين فقط',
      'دعوة زميل واكسبوا الاتنين',
    ],
  },
  {
    title: 'بوابة الطالب',
    blurb: 'تجربة كاملة للطالب',
    items: [
      'دخول الطالب ومتابعة اشتراكاته',
      'حضور الحصص والامتحانات من نفس البوابة',
      'سجل المدفوعات والإيصالات',
      'تثبيت التطبيق على الموبايل بدون متجر',
    ],
  },
  {
    title: 'الأمان والخصوصية',
    blurb: 'بياناتك ملكك',
    items: [
      'مساحة عمل معزولة لكل مدرس',
      'تشفير الهواتف والملاحظات',
      'مراجعة الحساب قبل الظهور للطلاب',
      'مظهر فاتح وداكن وتجربة تعمل على أي جهاز',
    ],
  },
];

const FAQS = [
  {
    q: 'الاشتراك بكام؟',
    a: '10 ج.م في الشهر لكل طالب نشط (حضر أو دفع في الشهر)، من غير باقات ثابتة. أول 30 يوم مجاناً، وكل المميزات متاحة.',
  },
  {
    q: 'هل المنصة تنفع للمدرسين الأونلاين والحضوري (السنتر) معاً؟',
    a: 'بالتأكيد. تقدر تدير مجموعات السنتر بمسح كروت الـ QR، وفي نفس الوقت تشغّل حصص أونلاين لايف أو مسجلة مع تسجيل حضور تلقائي وعلامة مائية باسم وكود كل طالب.',
  },
  {
    q: 'هل بيانات طلابي وأرقام أولياء الأمور محمية؟',
    a: 'أيوه. كل مدرس له مساحة منفصلة، وأرقام التليفونات والملاحظات مشفّرة. ولا يظهر حسابك للطلاب إلا بعد مراجعة الإدارة.',
  },
  {
    q: 'لو الطالب مشترك عند أكثر من مدرس، هل يحتاج كارت QR جديد لكل مدرس؟',
    a: 'لأ — الطالب له كارت QR موحّد ذكي. لما يتعمله مسح عند مدرس (أ) تظهر بياناته الخاصة بمدرس (أ) فقط، وعند مدرس (ب) تظهر بيانات مدرس (ب) فقط.',
  },
];

export function ForTeachersPage() {
  const [isDark, toggleDark] = useDarkMode();
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [tutorialVideos, setTutorialVideos] = useState<TutorialVideo[]>(DEFAULT_TUTORIAL_VIDEOS);
  const [successPartners, setSuccessPartners] = useState<SuccessPartner[]>(DEFAULT_SUCCESS_PARTNERS);

  useEffect(() => {
    let alive = true;
    getDoc(doc(db, 'platform_settings', 'landing_content'))
      .then((snap) => {
        if (!alive || !snap.exists()) return;
        const d = snap.data() || {};
        if (Array.isArray(d.tutorialVideos)) {
          setTutorialVideos(
            d.tutorialVideos.filter((v: TutorialVideo) => v && v.active !== false && v.title && /^https:\/\/.+/.test(String(v.facebookUrl || '')))
          );
        }
        if (Array.isArray(d.successPartners)) {
          setSuccessPartners(
            d.successPartners.filter((p: SuccessPartner) => p && p.active !== false && p.name)
          );
        }
      })
      .catch(() => { /* keep defaults silently */ });
    return () => { alive = false; };
  }, []);

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8FAFC] dark:bg-[#0A0F1C] text-slate-900 dark:text-slate-100">
      <EducationBackground screen="home" />
      {/* Sticky Navbar */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#0A0F1C]/90 backdrop-blur-xl border-b border-slate-200 dark:border-[#1F2937]">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center gap-3">
          <a href="/" className="flex items-center gap-2.5">
            <img src="/icon-192.png" alt="NexoraEDU" className="w-9 h-9 rounded-xl shadow-sm" />
            <div>
              <div className="font-black text-base text-[#1D4ED8] dark:text-[#60A5FA] leading-tight">NexoraEDU</div>
              <div className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400">منصة المدرسين والسناتر الذكية</div>
            </div>
          </a>


          <div className="flex-1" />

          <a
            href={`${studentOrigin()}/explore`}
            className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-[#1F2937] px-3 py-2 text-xs font-bold hover:border-[#1D4ED8] transition"
          >
            <GraduationCap className="w-4 h-4 text-[#1D4ED8]" />
            <span>دليل المدرسين</span>
          </a>

          <a
            href="/?login=1"
            className="inline-flex items-center rounded-xl border border-slate-200 dark:border-[#1F2937] px-3 py-2 text-xs font-bold hover:border-[#1D4ED8] transition"
          >
            دخول
          </a>


          <a
            href="/signup"
            className="inline-flex items-center whitespace-nowrap rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-3 py-2 text-xs font-black transition"
          >
            <span className="sm:hidden">جرّب مجاناً</span>
            <span className="hidden sm:inline">جرّب شهر مجاناً</span>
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

      <main className="max-w-6xl mx-auto px-4 py-12 sm:py-16 space-y-14">
        {/* Hero Section */}
        <section className="max-w-3xl mx-auto text-center space-y-6">
          <h1 className="text-3xl sm:text-5xl font-black leading-[1.2] text-slate-900 dark:text-white">
            نظّم حصتك، تابع فلوسك، وطمّن ولي الأمر —{' '}
            <span className="text-[#1D4ED8] dark:text-[#3B82F6]">كل ده في منصة واحدة</span>
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
            حضور بالـ QR، اشتراكات واضحة، وتقرير لولي الأمر على واتساب.
            <span className="block mt-2 font-bold">10 ج.م للطالب النشط في الشهر، من غير باقات ثابتة.</span>
          </p>
          <a
            href="/signup"
            className="inline-flex items-center gap-2 rounded-2xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-7 py-3.5 text-sm font-black shadow-lg shadow-blue-500/25 transition"
          >
            <span>جرّب شهر مجاناً</span>
            <ArrowLeft className="w-4 h-4" />
          </a>
        </section>

        {/* 3 Core Gains Strip */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <article className="rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-6 space-y-3 shadow-sm hover:border-[#1D4ED8] transition">
            <div className="w-12 h-12 rounded-2xl bg-[#1D4ED8]/10 text-[#1D4ED8] dark:text-[#60A5FA] flex items-center justify-center">
              <QrCode className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-black text-slate-900 dark:text-white">حضور بالـ QR في ثانية</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              كارت واحد ذكي لكل طالب يشتغل عند كل المدرسين بشكل معزول تماماً. امسحه بكاميرا موبايلك ويتسجل الحضور والانصراف تلقائياً.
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
              اعرف في لحظة مين دفع ومين متأخر، صافي ربحك بعد المصروفات التشغيلية، وتفاصيل محفظتك والعمولات بدون أي حسابات يدوية.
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

        {/* Illustrative dashboard preview */}
        <section className="max-w-md mx-auto">
          <div className="rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] shadow-2xl shadow-blue-900/10 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#1F2937] pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#1D4ED8] text-white flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-black">لمحة من لوحة تحكمك</div>
                  <div className="text-[10px] text-slate-400">معاينة توضيحية</div>
                </div>
              </div>
              <span className="rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 text-[10px] font-bold">
                متصل الآن
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-2xl bg-[#F8FAFC] dark:bg-[#0A0F1C] border border-slate-200 dark:border-[#1F2937] p-3.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">حضور QR اليوم</div>
                <div className="text-2xl font-black text-[#1D4ED8] dark:text-[#60A5FA] mt-1">94%</div>
                <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold mt-0.5">تسجيل فوري تلقائي</div>
              </div>
              <div className="rounded-2xl bg-[#F8FAFC] dark:bg-[#0A0F1C] border border-slate-200 dark:border-[#1F2937] p-3.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">متابعة الاشتراكات</div>
                <div className="text-2xl font-black text-[#D97706] dark:text-[#FBBF24] mt-1">واضحة</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-bold mt-0.5">مدفوع / غير مدفوع / متأخر</div>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3.5 py-2.5 flex items-center justify-between">
                <span className="inline-flex items-center gap-2 font-bold text-emerald-800 dark:text-emerald-200">
                  <QrCode className="w-4 h-4" />
                  <span>تم تسجيل حضور الطالب بالـ QR</span>
                </span>
                <span className="text-[10px] opacity-75">ثانية واحدة</span>
              </div>
              <div className="rounded-xl bg-blue-500/10 border border-blue-500/20 px-3.5 py-2.5 flex items-center justify-between">
                <span className="inline-flex items-center gap-2 font-bold text-[#1D4ED8] dark:text-[#93C5FD]">
                  <MessageCircle className="w-4 h-4" />
                  <span>تقرير واتساب جاهز لولي الأمر</span>
                </span>
                <span className="text-[10px] opacity-75">ضغطة واحدة</span>
              </div>
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-3.5 py-2.5 flex items-center justify-between">
                <span className="inline-flex items-center gap-2 font-bold text-amber-800 dark:text-amber-200">
                  <Radio className="w-4 h-4" />
                  <span>تنبيه بث مباشر للمشتركين فقط</span>
                </span>
                <span className="text-[10px] opacity-75">معزول 100%</span>
              </div>
            </div>
          </div>
        </section>

        {/* Excel onboarding */}
        <section className="rounded-3xl bg-gradient-to-l from-[#1D4ED8] to-[#0EA5E9] text-white p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4 shadow-lg">
          <div className="space-y-1.5 max-w-2xl">
            <h2 className="text-xl sm:text-2xl font-black">عندك شيت Excel بطلابك؟</h2>
            <p className="text-sm text-blue-50 leading-relaxed">
              ارفعه وطلابك ومجموعاتهم يدخلوا في ثوانٍ، أو ابعته لفريقنا ونجهّز حسابك <b>مجاناً</b>.
            </p>
          </div>
          <a href="/signup" className="rounded-2xl bg-white text-[#1D4ED8] px-6 py-3 text-sm font-black">
            ابدأ دلوقتي
          </a>
        </section>

        {/* Every service, closed until asked for */}
        <details id="features" className="group scroll-mt-20">
          <summary className="mx-auto w-fit list-none [&::-webkit-details-marker]:hidden inline-flex items-center gap-2 rounded-2xl border border-slate-300 dark:border-[#1F2937] bg-white dark:bg-[#111827] px-6 py-3 text-sm font-bold cursor-pointer hover:border-[#1D4ED8] transition !flex">
            <span>شوف كل المميزات</span>
            <ChevronDown className="w-4 h-4 text-[#1D4ED8] transition-transform group-open:rotate-180" />
          </summary>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-6">
            {FEATURE_GROUPS.map((g) => (
              <article
                key={g.title}
                className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-5 space-y-3"
              >
                <div>
                  <h3 className="font-black text-base text-slate-900 dark:text-white">{g.title}</h3>
                  <p className="text-[11px] font-bold text-[#1D4ED8] dark:text-[#60A5FA]">{g.blurb}</p>
                </div>
                <ul className="space-y-1.5">
                  {g.items.map((it) => (
                    <li key={it} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 text-emerald-500 shrink-0" />
                      <span>{it}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </details>

        {/* Future Facebook Tutorial Videos Slot — auto-renders once videos are added in Admin Web */}
        {tutorialVideos.length > 0 ? (
          <section id="tutorials" className="space-y-4">
            <div className="text-center space-y-1">
              <h2 className="text-2xl font-black text-slate-900 dark:text-white">فيديوهات شرح المنصة</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                اضغط على أي فيديو لمشاهدته مباشرة على صفحتنا في فيسبوك
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {tutorialVideos.map((v) => (
                <a
                  key={v.facebookUrl}
                  href={v.facebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] overflow-hidden hover:border-[#1D4ED8] transition flex flex-col"
                >
                  <div className="relative aspect-video bg-gradient-to-br from-[#1D4ED8] to-[#0A0F1C] flex items-center justify-center overflow-hidden">
                    {v.thumbnailUrl ? (
                      <img src={v.thumbnailUrl} alt={v.title} className="w-full h-full object-cover opacity-85 group-hover:scale-105 transition" />
                    ) : null}
                    <div className="absolute inset-0 bg-black/25 group-hover:bg-black/15 transition flex items-center justify-center">
                      <div className="w-12 h-12 rounded-full bg-white/95 text-[#1D4ED8] flex items-center justify-center shadow-lg group-hover:scale-110 transition">
                        <Play className="w-5 h-5 fill-current mr-0.5" />
                      </div>
                    </div>
                    {v.duration ? (
                      <span className="absolute bottom-2 left-2 rounded-lg bg-black/75 text-white text-[10px] font-bold px-2 py-0.5">
                        {v.duration}
                      </span>
                    ) : null}
                  </div>
                  <div className="p-3.5 space-y-1">
                    {v.tag ? (
                      <span className="inline-block rounded-full bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-[#60A5FA] text-[10px] font-bold px-2 py-0.5">
                        {v.tag}
                      </span>
                    ) : null}
                    <div className="font-bold text-sm text-slate-900 dark:text-white leading-snug">{v.title}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">مشاهدة على فيسبوك ↗</div>
                  </div>
                </a>
              ))}
            </div>
          </section>
        ) : null}

        {/* Future Success Partners Slot — auto-renders once real partners are added in Admin Web */}
        {successPartners.length > 0 ? (
          <section className="space-y-4 text-center">
            <h2 className="text-xl font-black text-slate-900 dark:text-white">شركاء النجاح</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {successPartners.map((p) => (
                <div
                  key={p.name}
                  className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-4 flex flex-col items-center justify-center gap-2"
                >
                  {p.logoUrl ? <img src={p.logoUrl} alt={p.name} className="h-10 object-contain" /> : null}
                  <div className="font-bold text-xs text-slate-900 dark:text-white">{p.name}</div>
                  <div className="text-[10px] text-slate-500">{p.role}</div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* FAQ Accordion */}
        <section id="faq" className="max-w-3xl mx-auto space-y-4">
          <h2 className="text-2xl font-black text-center text-slate-900 dark:text-white">أسئلة شائعة</h2>
          <div className="space-y-2.5">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={item.q}
                  className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] overflow-hidden"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-3 text-start font-bold text-sm cursor-pointer"
                  >
                    <span>{item.q}</span>
                    <ChevronDown className={`w-4 h-4 shrink-0 text-[#1D4ED8] transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isOpen ? (
                    <div className="px-5 pb-4 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-100 dark:border-[#1F2937] pt-3">
                      {item.a}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative mt-10 bg-[#0B1220] text-slate-300 border-t-4 border-[#1D4ED8]">
        <div className="max-w-6xl mx-auto px-4 py-10 grid grid-cols-2 md:grid-cols-4 gap-8 text-sm">
          <div className="col-span-2 space-y-3">
            <div className="flex items-center gap-2.5">
              <img src="/icon-192.png" alt="" className="w-10 h-10 rounded-xl" />
              <span className="font-black text-lg text-white">NexoraEDU</span>
            </div>
            <p className="max-w-sm text-xs leading-relaxed text-slate-400">
              منصة للمدرسين والسناتر: حضور بالـ QR، متابعة الاشتراكات، وتقارير لولي الأمر.
            </p>
          </div>
          <nav aria-label="تصفّح" className="flex flex-col gap-3">
            <h2 className="font-black text-base text-[#60A5FA]">تصفّح</h2>
            <a href="#features" className="w-fit hover:text-white transition">المميزات</a>
            <a href={`${studentOrigin()}/explore`} className="w-fit hover:text-white transition">دليل المدرسين</a>
            <a href="#faq" className="w-fit hover:text-white transition">الأسئلة الشائعة</a>
          </nav>
          <nav aria-label="حسابك وتواصل معنا" className="flex flex-col gap-3">
            <h2 className="font-black text-base text-[#60A5FA]">حسابك</h2>
            <a href="/?login=1" className="w-fit hover:text-white transition">تسجيل الدخول</a>
            <a href="/signup" className="w-fit hover:text-white transition">إنشاء حساب</a>
            <a href="https://wa.me/201006836041" target="_blank" rel="noopener noreferrer" className="w-fit hover:text-white transition">تواصل معنا واتساب</a>
            <a href="mailto:support@nexoraedu.app" className="w-fit hover:text-white transition">راسلنا بالإيميل</a>
            <a href={`${studentOrigin()}/portal`} className="w-fit hover:text-white transition">بوابة الطالب</a>
            <a href="/privacy" className="w-fit hover:text-white transition">سياسة الخصوصية</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
