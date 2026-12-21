import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  ArrowLeft,
  BadgeCheck,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  GraduationCap,
  Lock,
  MapPin,
  MessageCircle,
  Moon,
  Play,
  QrCode,
  Radio,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Users,
  Wallet,
  XCircle,
  Gift,
  Link2,
} from 'lucide-react';
import { useDarkMode } from '../hooks/useDarkMode';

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
    q: 'هل التسجيل وتجربة المنصة مجاني للمدرسين؟',
    a: 'نعم! سجّل حسابك مجاناً، أضف طلابك ومجموعاتك ومساعديك، وكل الميزات متاحة بالكامل — عمولة المنصة تُحسب فقط على الاشتراكات المدفوعة من طلاب الدليل.',
  },
  {
    q: 'هل المنصة تنفع للمدرسين الأونلاين والحضوري (السنتر) معاً؟',
    a: 'بالتأكيد. تقدر تدير مجموعات السنتر بمسح كروت الـ QR، وفي نفس الوقت تشغّل حصص أونلاين لايف أو مسجلة مع تسجيل حضور تلقائي وعلامة مائية باسم وكود كل طالب.',
  },
  {
    q: 'هل بيانات طلابي وأرقام أولياء الأمور محمية؟',
    a: 'كل مدرس له مساحة عمل معزولة تماماً (teacherId) ومفتاح تشفير AES-256-GCM مستقل لتشفير الهواتف والملاحظات. ولا يظهر حسابك للطلاب إلا بعد مراجعة الإدارة.',
  },
  {
    q: 'لو الطالب مشترك عند أكثر من مدرس، هل يحتاج كارت QR جديد لكل مدرس؟',
    a: 'لأ — الطالب له كارت QR موحّد ذكي. لما يتعمله مسح عند مدرس (أ) تظهر بياناته الخاصة بمدرس (أ) فقط، وعند مدرس (ب) تظهر بيانات مدرس (ب) فقط.',
  },
];

export function ForTeachersPage() {
  const [isDark, toggleDark] = useDarkMode();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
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
      {/* Sticky Navbar */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#0A0F1C]/90 backdrop-blur-xl border-b border-slate-200 dark:border-[#1F2937]">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center gap-3">
          <a href="/" className="flex items-center gap-2.5">
            <img src="/icon-192.png" alt="NexoraEDU" className="w-9 h-9 rounded-xl shadow-sm" />
            <div>
              <div className="font-black text-base text-[#1D4ED8] dark:text-[#60A5FA] leading-tight">NexoraEDU</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">منصة المدرسين والسناتر الذكية</div>
            </div>
          </a>

          <nav className="hidden md:flex items-center gap-5 me-6 text-xs font-bold text-slate-600 dark:text-slate-300">
            <a href="#features" className="hover:text-[#1D4ED8] transition">المميزات</a>
            <a href="#all-features" className="hover:text-[#1D4ED8] transition">كل الخدمات</a>
            <a href="#compare" className="hover:text-[#1D4ED8] transition">قبل وبعد</a>
            <a href="#guide" className="hover:text-[#1D4ED8] transition">دليل البث السريع</a>
            <a href="#faq" className="hover:text-[#1D4ED8] transition">أسئلة شائعة</a>
          </nav>

          <div className="flex-1" />

          <a
            href="/explore"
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
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-4 py-2 text-xs font-bold shadow-sm transition"
          >
            <span>ابدأ مجاناً</span>
            <ArrowLeft className="w-3.5 h-3.5" />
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

      <main className="max-w-6xl mx-auto px-4 py-12 sm:py-16 space-y-20">
        {/* Hero Section */}
        <section className="relative grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6 text-center lg:text-start">
            <div className="inline-flex items-center gap-2 rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 px-4 py-1.5 text-xs font-black">
              <Sparkles className="w-3.5 h-3.5" />
              <span>في 10 ثواني — هتكسب إيه مع NexoraEDU؟</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-black leading-[1.2] text-slate-900 dark:text-white">
              نظّم حصتك، تابع فلوسك، وطمّن ولي الأمر —{' '}
              <span className="text-[#1D4ED8] dark:text-[#3B82F6]">كل ده في منصة واحدة</span>
            </h1>

            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl mx-auto lg:mx-0">
              منصة تعليمية متكاملة للمدرس والسنتر: كروت حضور <strong>QR موحّدة</strong>، إدارة اشتراكات ومحفظة واضحة،
              حصص أونلاين محمية بعلامة مائية، وتقارير جاهزة لولي الأمر على واتساب.
            </p>

            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3 pt-1">
              <a
                href="/signup"
                className="inline-flex items-center gap-2 rounded-2xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-7 py-3.5 text-sm font-black shadow-lg shadow-blue-500/25 transition"
              >
                <span>سجّل كمدرس مجاناً الآن</span>
                <ArrowLeft className="w-4 h-4" />
              </a>
              <a
                href="/?login=1"
                className="inline-flex items-center gap-2 rounded-2xl border border-slate-300 dark:border-[#1F2937] bg-white dark:bg-[#111827] px-6 py-3.5 text-sm font-bold hover:border-[#1D4ED8] transition"
              >
                <span>عندي حساب بالفعل</span>
              </a>
            </div>

            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 text-xs font-bold text-slate-500 dark:text-slate-400 pt-2">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                تشفير معزول AES-256-GCM
              </span>
              <span className="inline-flex items-center gap-1.5">
                <BadgeCheck className="w-4 h-4 text-[#1D4ED8]" />
                اعتماد ومراجعة قبل النشر
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#D97706]" />
                أونلاين وحضوري معاً
              </span>
            </div>
          </div>

          {/* Illustrative Live Dashboard Preview Card */}
          <div className="lg:col-span-5">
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
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-bold mt-0.5">مدفوع / جزئي / متأخر</div>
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
          </div>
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

        {/* Full Feature Suite */}
        <section id="features" className="space-y-6">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
              كل أدوات المدرس المحترف في مكان واحد
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              مصمّمة مخصوص للمدرسين والسناتر في مصر علشان تركز في الشرح وتسيب التنظيم علينا
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              { icon: MapPin, title: 'ظهور في دليل المدرسين', desc: 'طلاب منطقتك يلاقوك عبر ميزة «الأقرب ليا» باللوكيشن مع ظهور كل مدرسين الأونلاين دائماً.' },
              { icon: Radio, title: 'حصص لايف ومسجلة محمية', desc: 'بث مدمج (Jitsi / YouTube) مع علامة مائية باسم وكود كل طالب، حضور تلقائي، وإشعارات للمشتركين فقط.' },
              { icon: BookOpenCheck, title: 'امتحانات وبنك أسئلة ذكي', desc: 'امتحانات أونلاين بتصحيح تلقائي، رصد درجات، وإرسال النتائج لولي الأمر بسهولة.' },
              { icon: Users, title: 'مساعدين بصلاحيات محددة', desc: 'أضف فريقك وحدد لكل مساعد صلاحياته بدقة (مسح QR، طلاب، اشتراكات) مع حجب المصروفات عنهم.' },
              { icon: Star, title: 'تقييمات موثّقة من طلابك', desc: 'فقط الطالب المشترك فعلياً يقدر يقيّمك — مصداقية كاملة تجذب طلاب جدد لمجموعاتك.' },
              { icon: Wallet, title: 'محفظة وتسويات شفافة', desc: 'لوحة مالية دقيقة تعرض إجمالي المبيعات، عمولة المنصة، وصافي رصيدك القابل للتسوية.' },
            ].map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-5 space-y-2 hover:border-[#1D4ED8]/60 transition"
              >
                <div className="w-10 h-10 rounded-xl bg-[#1D4ED8]/10 text-[#1D4ED8] dark:text-[#60A5FA] flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="font-black text-sm text-slate-900 dark:text-white">{title}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Every service, grouped */}
        <section id="all-features" className="space-y-6">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
              كل الخدمات اللي هتلاقيها في NexoraEDU
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              من أول إضافة الطالب لحد تسوية أرباحك — كل خطوة ليها أداة جاهزة
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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
        </section>

        {/* Before vs After Comparison */}
        <section id="compare" className="rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-6 sm:p-8 space-y-5">
          <div className="text-center space-y-1">
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">الفرق اللي هتحسه من أول أسبوع</h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">الإدارة بالورق والدفاتر مقارنةً بـ NexoraEDU</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm">
            <div className="rounded-2xl bg-red-50/70 dark:bg-red-500/5 border border-red-200/70 dark:border-red-500/20 p-5 space-y-2.5">
              <div className="font-black text-red-700 dark:text-red-300">الطريقة التقليدية (دفاتر ورسايل يدوية)</div>
              {[
                'تضييع وقت أول الحصة في النداء على الأسماء',
                'لخبطة في مين دفع الشهر ومين متأخر',
                'إرسال روابط الحصص على جروبات مفتوحة وسهلة التسريب',
                'مجهود يومي للرد على أسئلة أولياء الأمور',
              ].map((txt) => (
                <div key={txt} className="flex items-start gap-2 text-slate-700 dark:text-slate-300">
                  <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                  <span>{txt}</span>
                </div>
              ))}
            </div>
            <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-500/5 border border-emerald-200/70 dark:border-emerald-500/20 p-5 space-y-2.5">
              <div className="font-black text-emerald-700 dark:text-emerald-300">مع منصة NexoraEDU</div>
              {[
                'مسح QR في ثانية أو حضور تلقائي من الحصة الأونلاين',
                'كشف متأخرات فوري ومحفظة وصافي ربح تلقائي',
                'بوابة دخول محمية + علامة مائية باسم وكود كل طالب',
                'بوابة جاهزة للطالب وولي الأمر وتقرير واتساب بضغطة زر',
              ].map((txt) => (
                <div key={txt} className="flex items-start gap-2 text-slate-700 dark:text-slate-300">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{txt}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Simple 3-Step Live & Security Guide for Teachers */}
        <section id="guide" className="rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-6 sm:p-8 space-y-5">
          <div className="space-y-1">
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
              إزاي تشغّل وتأمّن حصتك الأونلاين في 3 خطوات بسيطة؟
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              بدون أي خبرة تقنية — كل طالب بيشوف حصتك جوه المنصة بعلامة مائية باسمه وكوده
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs sm:text-sm">
            <div className="rounded-2xl bg-[#F8FAFC] dark:bg-[#0A0F1C] border border-slate-200 dark:border-[#1F2937] p-5 space-y-1.5">
              <div className="font-black text-[#1D4ED8] dark:text-[#60A5FA]">1. أضف الحصة بضغطة واحدة</div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                للمجموعات الصغيرة (حتى 30 طالب): اضغط <strong>«+ إنشاء غرفة بث مجانية فورية (Jitsi)»</strong>. للأعداد الكبيرة أو المسجل: الصق رابط <strong>YouTube (غير مدرج / Unlisted)</strong>.
              </p>
            </div>
            <div className="rounded-2xl bg-[#F8FAFC] dark:bg-[#0A0F1C] border border-slate-200 dark:border-[#1F2937] p-5 space-y-1.5">
              <div className="font-black text-[#D97706] dark:text-[#FBBF24]">2. امنع دخول الغرباء</div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                لو استخدمت <strong>Jitsi</strong>: افتح زر الأمان جوه الغرفة وفعّل <strong>Lobby</strong> (أو كلمة مرور) علشان مايدخلش غير طلاب مجموعتك اللي توافق عليهم.
              </p>
            </div>
            <div className="rounded-2xl bg-[#F8FAFC] dark:bg-[#0A0F1C] border border-slate-200 dark:border-[#1F2937] p-5 space-y-1.5">
              <div className="font-black text-emerald-600 dark:text-emerald-400">3. المنصة بتعمل الباقي</div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                تبعت إشعار البث للمشتركين فقط، تمنع غير المشتركين من الدخول، تسجّل الحضور تلقائياً، وتحط <strong>علامة مائية</strong> باسم وكود كل طالب على الفيديو.
              </p>
            </div>
          </div>
        </section>

        {/* Growth & Zero-Friction Access Section */}
        <section className="space-y-5">
          <div className="text-center space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 px-3 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-300">
              <Sparkles className="w-3.5 h-3.5" /> جديد — سهولة قصوى للطالب وولي الأمر ونمو أسرع للمدرس
            </div>
            <h2 className="text-2xl font-black text-slate-900 dark:text-white">
              زوّد طلابك وسهّل دخولهم بضغطة واحدة
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 max-w-2xl mx-auto">
              بدون تعقيد الأكواد أو كلمات المرور — أدوات عملية مصممة للسوق المصري عشان طلابك وأولياء أمورهم يستخدموا المنصة فوراً.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-5 flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
                <Link2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-black text-sm text-slate-900 dark:text-white">رابط دعوة لمرة واحدة للطالب</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  ابعت للطالب رابط تفعيل على الواتساب من صفه — يفتحه ويسجّل بحساب <b>Google</b> مرة واحدة فقط فيتربط بملفه وحضوره ودرجاته واشتراكه القديم تلقائياً.
                </p>
              </div>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-5 flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <MessageCircle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-black text-sm text-slate-900 dark:text-white">رابط متابعة ولي الأمر (بدون تسجيل دخول)</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  بضغطة واحدة ابعت رابط <b>للقراءة فقط</b> على رقم ولي الأمر بالواتساب — يتابع حضور وغياب ودرجات واشتراك ابنه مباشرة بدون باسورد أو كود، وتقدر توقفه أو تجدده أي وقت.
                </p>
              </div>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-5 flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                <Share2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-black text-sm text-slate-900 dark:text-white">صفحة حجز عامة + اقتراحك لطلاب نفس الصف</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  شارك رابط صفحتك العامة على فيسبوك وتليجرام وواتساب عشان الطلاب تشوف مواعيدك وتقييماتك وتحجز فوراً — وكمان المنصة تقترحك تلقائياً لطلاب نفس الصف المشتركين في مواد تانية.
                </p>
              </div>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-5 flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300 flex items-center justify-center shrink-0">
                <Gift className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-black text-sm text-slate-900 dark:text-white">ادعُ زميلك المدرس واكسبوا الاتنين</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  كل مدرس له رابط دعوة خاص داخل لوحة التحكم. لما زميلك يسجّل من رابطك، تاخدوا الاتنين <b>إعفاء من عمولة المنصة لأول 10 طلاب</b>!
                </p>
              </div>
            </div>
          </div>
        </section>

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

        {/* Free 10-Min Excel Onboarding Banner */}
        <section className="rounded-3xl bg-gradient-to-l from-[#1D4ED8] to-[#0EA5E9] text-white p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4 shadow-lg">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-[11px] font-bold">
              ⚡ تفعيل مجاني وسريع للمدرسين والسناتر
            </div>
            <h2 className="text-xl sm:text-2xl font-black">
              عندك شيت Excel بطلابك؟ ارفعه بضغطة واحدة!
            </h2>
            <p className="text-sm text-blue-50 leading-relaxed">
              تقدر تستورد جميع طلابك ومجموعاتهم وأرقام أولياء الأمور من ملف Excel في ثوانٍ — أو ابعت الشيت لفريقنا وهنجهّز حسابك بالكامل <b>مجاناً في 10 دقايق</b>، وتكسب كمان إعفاء عمولة على أول 10 طلاب لما تدعو زميلك.
            </p>
          </div>
          <a
            href="/signup"
            className="shrink-0 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-900 font-black text-sm px-6 py-3 shadow transition"
          >
            ابدأ الآن مجاناً ←
          </a>
        </section>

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

        {/* Bottom CTA Strip */}
        <section className="rounded-3xl bg-gradient-to-l from-[#0F172A] to-[#1E3A8A] text-white p-8 sm:p-10 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-2 text-center md:text-start">
            <div className="inline-flex items-center gap-2 text-amber-300 text-xs font-bold">
              <Lock className="w-4 h-4" />
              <span>بيانات طلابك مشفّرة بالكامل (AES-256-GCM) ومراجعة سريعة لتفعيل حسابك</span>
            </div>
            <h3 className="text-2xl sm:text-3xl font-black">جاهز تجرّب المنصة مع أول مجموعة؟</h3>
          </div>
          <a
            href="/signup"
            className="shrink-0 inline-flex items-center gap-2 rounded-2xl bg-[#F59E0B] hover:bg-[#D97706] text-slate-950 px-8 py-4 text-sm font-black shadow-lg transition"
          >
            <span>ابدأ حسابك المجاني</span>
            <ArrowLeft className="w-4 h-4" />
          </a>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-[#1F2937] py-8 mt-10">
        <div className="max-w-6xl mx-auto px-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="font-bold text-slate-700 dark:text-slate-300">NexoraEDU — منصة إدارة التعليم الذكي</div>
          <div className="flex flex-wrap items-center gap-4">
            <a href="/explore" className="hover:text-[#1D4ED8]">دليل المدرسين</a>
            <a href="/portal" className="hover:text-[#1D4ED8]">بوابة الطالب</a>
            <a href="/privacy" className="hover:text-[#1D4ED8]">سياسة الخصوصية</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
