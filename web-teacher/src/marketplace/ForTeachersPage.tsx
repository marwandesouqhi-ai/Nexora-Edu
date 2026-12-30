import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  ArrowLeft,
  BarChart3,
  CalendarCheck,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  GraduationCap,
  Headset,
  MapPinned,
  MessageCircle,
  Play,
  QrCode,
  Radio,
  ShieldCheck,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { SiteHeader } from '../components/SiteHeader';
import { SiteFooter } from '../components/SiteFooter';
import { BUSINESS_WHATSAPP_URL } from '../lib/contact';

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

/** What a teacher pays per registered student each month. Same value as PRICE_PER_STUDENT in web-admin BillingPage. */
const FEE_EGP = 10;

const whatsapp = (text: string) => `${BUSINESS_WHATSAPP_URL}?text=${encodeURIComponent(text)}`;
const EXCEL_WHATSAPP = whatsapp('أهلاً، أنا مدرس وعندي شيت Excel بطلابي، وعايز أجهّز حسابي على NexoraEdu.');
const ASK_WHATSAPP = whatsapp('أهلاً، أنا مدرس وعايز أعرف تفاصيل أكتر عن NexoraEdu.');

/** Three cards in every tab, so the row is always full. */
const FEATURE_TABS: { label: string; cards: { icon: LucideIcon; title: string; desc: string }[] }[] = [
  {
    label: 'السنتر والـ QR',
    cards: [
      { icon: Users, title: 'الطلاب والمجموعات', desc: 'ملف كامل لكل طالب، ومجموعات بمواعيدها. ضيفهم واحد واحد أو من شيت Excel.' },
      { icon: QrCode, title: 'الحضور والغياب', desc: 'امسح كارت الـ QR بكاميرا موبايلك، أو سجّل المجموعة كلها من كشف واحد.' },
      { icon: CreditCard, title: 'الاشتراكات والتحصيل', desc: 'مين دفع ومين لسه، وإيصال لكل دفعة، ونسبة التحصيل لكل مجموعة.' },
    ],
  },
  {
    label: 'الأونلاين والامتحانات',
    cards: [
      { icon: Radio, title: 'الحصص الأونلاين', desc: 'لايف أو مسجّلة للمشتركين بس، بعلامة مائية باسم الطالب وكوده.' },
      { icon: ClipboardList, title: 'الامتحانات وبنك الأسئلة', desc: 'كوّن الامتحان من بنك أسئلتك، والتصحيح تلقائي والنتيجة توصل لولي الأمر.' },
      { icon: GraduationCap, title: 'بوابة الطالب', desc: 'الطالب يشوف حضوره ودرجاته واشتراكاته، ويدخل حصصه وامتحاناته.' },
    ],
  },
  {
    label: 'المدفوعات والمساعدين',
    cards: [
      { icon: BarChart3, title: 'الماليات والأرباح', desc: 'سجّل مصروفاتك واعرف صافي ربحك بتقارير ورسوم بيانية واضحة.' },
      { icon: UserCog, title: 'الفريق والمساعدين', desc: 'حساب لكل مساعد بصلاحيات بتحددها أنت، ومن غير ما يشوف أرباحك.' },
      { icon: Headset, title: 'الدعم الفني والتقارير', desc: 'فريق دعم على واتساب ومن جوه حسابك، وتقارير تنزّلها Excel.' },
    ],
  },
  {
    label: 'الدليل والأمان',
    cards: [
      { icon: MapPinned, title: 'صفحتك العامة ودليل المدرسين', desc: 'صفحة باسمك ومجموعاتك، وطلاب جداد يقدّموا عليها أونلاين.' },
      { icon: MessageCircle, title: 'التواصل مع ولي الأمر', desc: 'تقرير جاهز على واتساب، ورابط متابعة يفتح من غير تسجيل دخول.' },
      { icon: ShieldCheck, title: 'الأمان والخصوصية', desc: 'مساحة منفصلة لكل مدرس، وأرقام الموبايلات والملاحظات مشفّرة.' },
    ],
  },
];

const PRICING_RULES = [
  'الرسوم على المدرس بس: الطالب وولي الأمر يدفعوا سعرك زي ما هو.',
  'الطالب النشط هو اللي حضر أو دخل حصة أو شاف حصة مسجّلة أو امتحن أو بعت إيصال أو دخل حسابه في الشهر. بيتحسب مرة واحدة، حتى لو في أكتر من مجموعة.',
  'الرسوم بتدفعها بكشف شهري فيه عدد طلابك النشطين وأساميهم.',
  'أول 15 يوم مجاناً من يوم فتح حسابك، بكل المميزات ومن غير بطاقة بنكية.',
];

const FAQS = [
  {
    q: 'الاشتراك بكام؟',
    a: '10 ج.م لكل طالب نشط شهرياً، سواء معاك أوفلاين من الأول أو اشترك من الدليل. من غير باقات ثابتة، وأول 15 يوم مجاناً بكل المميزات. الرسوم عليك أنت بس، والطالب بيدفع سعرك زي ما هو.',
  },
  {
    q: 'المنصة تنفع للأونلاين والسنتر مع بعض؟',
    a: 'أيوه. مجموعات السنتر بكروت الـ QR، والأونلاين حصص لايف أو مسجّلة بتظهر للمشتركين بس، وعليها علامة مائية باسم الطالب وكوده لحماية الفيديو.',
  },
  {
    q: 'بيانات طلابي وأرقام أولياء الأمور محمية؟',
    a: 'أيوه. كل مدرس له مساحة منفصلة، وأرقام الموبايلات والملاحظات مشفّرة، ومفيش مدرس تاني يقدر يشوف بياناتك.',
  },
  {
    q: 'لو الطالب عند أكتر من مدرس، يحتاج كارت QR لكل واحد؟',
    a: 'لأ، كارت واحد يكفي. كل مدرس بيمسحه وتظهر له بيانات الطالب عنده هو بس.',
  },
  {
    q: 'المساعد (الأسستنت) يقدر يشوف إيه؟',
    a: 'اللي تسمح له بيه بس: الحضور، الطلاب، الاشتراكات، الامتحانات أو الحصص. الأرباح والمصروفات وتصدير بيانات الطلاب Excel للمدرس بس.',
  },
  {
    q: 'ولي الأمر محتاج ينزّل تطبيق أو يعمل حساب؟',
    a: 'لأ. بتبعت له رابط مباشر على واتساب، يفتحه ويشوف حضور ابنه ودرجاته واشتراكه من غير تطبيق ولا تسجيل دخول.',
  },
  {
    q: 'كروت الـ QR بتتطبع إزاي؟',
    a: 'تصميم الكارت جاهز بمجرد ما تضيف الطالب. اطبع كارت لوحده، أو كل الكروت مرة واحدة على ورق A4، أو ابعته للطالب على موبايله.',
  },
  {
    q: 'بعد الفترة التجريبية بدفع إزاي؟ وبياناتي بيحصل فيها إيه؟',
    a: 'أول كل شهر بيظهر في حسابك كشف شهري بعدد طلابك النشطين وأساميهم في الشهر اللي فات، وبتدفع رسوم المنصة على أساسه. ولو قررت متكمّلش، بياناتك بتفضل محفوظة وتقدر تنزّل كشوف الاشتراكات والحضور Excel.',
  },
];

const card = 'rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937]';
const primaryBtn =
  'inline-flex items-center justify-center gap-2 min-h-12 rounded-2xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-7 text-sm font-black shadow-lg shadow-blue-500/25 transition';
const h2Cls = 'text-2xl sm:text-3xl font-black text-slate-900 dark:text-white';
const mutedCls = 'text-slate-600 dark:text-slate-300';

/** Two everyday moments of the app: a scanned card and the report the parent gets. Sample data. */
function HeroPreview() {
  return (
    <div role="img" aria-label="معاينة توضيحية: تسجيل حضور طالب بالـ QR وتقرير ولي الأمر على واتساب" className="w-full max-w-md mx-auto space-y-3">
      <div className={`${card} p-4 flex items-center gap-4 shadow-xl shadow-blue-900/10`}>
        <span className="w-16 h-16 rounded-2xl bg-[#1D4ED8] text-white flex items-center justify-center shrink-0">
          <QrCode className="w-9 h-9" />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1.5 text-sm font-black text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4" /> تم تسجيل الحضور
          </div>
          <div className="font-bold text-sm">أحمد محمد</div>
          <div className={`text-xs ${mutedCls}`}>مجموعة السبت 4:00 م</div>
        </div>
        <CalendarCheck className="w-5 h-5 text-slate-400 shrink-0" />
      </div>
      <div className={`${card} p-4 space-y-3 shadow-xl shadow-blue-900/10 lg:ms-8`}>
        <div className="flex items-center gap-2 text-sm font-black">
          <span className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center">
            <MessageCircle className="w-4 h-4" />
          </span>
          تقرير ولي الأمر على واتساب
        </div>
        <div className="rounded-2xl rounded-ss-sm bg-emerald-50 dark:bg-emerald-500/10 p-3.5 text-sm leading-7 text-slate-800 dark:text-slate-100">
          <div className="font-bold">تقرير أحمد عن الشهر</div>
          <div>الحضور: 7 من 8 حصص</div>
          <div>آخر امتحان: 18 من 20</div>
          <div>الاشتراك: مدفوع</div>
        </div>
      </div>
      <p className="text-center text-[11px] text-slate-500 dark:text-slate-400">معاينة توضيحية</p>
    </div>
  );
}

function FeatureTabs() {
  const [tab, setTab] = useState(0);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0; // right to left
    if (!step) return;
    e.preventDefault();
    const next = (tab + step + FEATURE_TABS.length) % FEATURE_TABS.length;
    setTab(next);
    document.getElementById(`feature-tab-${next}`)?.focus();
  };
  return (
    <section id="features" aria-labelledby="features-title" className="scroll-mt-16 py-10 sm:py-14 lg:py-20 space-y-6">
      <h2 id="features-title" className={`${h2Cls} text-center`}>كل شغلك في مكان واحد</h2>
      <div className="-mx-4 sm:mx-0 overflow-x-auto [scrollbar-width:none]">
        <div role="tablist" aria-label="مميزات المنصة" onKeyDown={onKey} className="flex w-max mx-auto gap-2 px-4 sm:px-0 py-1">
          {FEATURE_TABS.map((t, i) => (
            <button
              key={t.label}
              type="button"
              role="tab"
              id={`feature-tab-${i}`}
              aria-selected={tab === i}
              aria-controls="feature-panel"
              tabIndex={tab === i ? 0 : -1}
              onClick={(e) => {
                setTab(i);
                e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center' });
              }}
              className={`min-h-11 px-5 rounded-full text-sm font-bold whitespace-nowrap cursor-pointer transition border ${
                tab === i
                  ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white'
                  : 'bg-white dark:bg-[#0F172A] border-slate-200 dark:border-[#1F2937] hover:border-[#1D4ED8]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div id="feature-panel" role="tabpanel" aria-labelledby={`feature-tab-${tab}`} className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 lg:gap-5">
        {FEATURE_TABS[tab].cards.map(({ icon: Icon, title, desc }) => (
          <article key={title} className={`${card} p-4 md:p-5 lg:p-6 flex md:flex-col gap-4 hover:border-[#1D4ED8]/60 transition`}>
            <span className="w-11 h-11 rounded-xl bg-[#1D4ED8]/10 text-[#1D4ED8] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
              <Icon className="w-5 h-5" />
            </span>
            <div className="space-y-1">
              <h3 className="font-black text-base">{title}</h3>
              <p className={`text-sm leading-relaxed ${mutedCls}`}>{desc}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

const MAX_STUDENTS = 5000;

function Pricing() {
  const [count, setCount] = useState('50');
  const students = Math.min(MAX_STUDENTS, Math.max(0, Math.floor(Number(count) || 0)));
  return (
    <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-20 pb-10 sm:pb-14 lg:pb-20">
      <div className={`${card} overflow-hidden grid lg:grid-cols-2`}>
        <div className="p-5 sm:p-8 lg:p-10 space-y-4">
          <h2 id="pricing-title" className={h2Cls}>سعر واحد واضح</h2>
          <p className="text-base sm:text-lg font-bold leading-relaxed">
            <span className="text-[#1D4ED8] dark:text-[#60A5FA]">{FEE_EGP} ج.م لكل طالب نشط شهرياً</span>، سواء معاك أوفلاين أو اشترك من الدليل.
          </p>
          <ul className="space-y-2.5">
            {PRICING_RULES.map((r) => (
              <li key={r} className={`flex items-start gap-2 text-sm leading-relaxed ${mutedCls}`}>
                <CheckCircle2 className="w-4 h-4 mt-1 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{r}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="p-5 sm:p-8 lg:p-10 bg-[#EEF2FF] dark:bg-[#111C33] flex flex-col justify-center gap-5">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="student-count" className="font-black text-base">عدد طلابك النشطين</label>
            <input
              id="student-count"
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_STUDENTS}
              value={count}
              onChange={(e) => setCount(e.target.value)}
              onBlur={() => setCount(String(students))}
              className="w-24 min-h-11 rounded-xl border border-slate-300 dark:border-[#334155] bg-white dark:bg-[#0B1120] px-3 text-center text-base sm:text-sm font-black tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            />
          </div>
          <input
            type="range"
            aria-label="عدد طلابك النشطين"
            min={0}
            max={500}
            step={5}
            value={Math.min(500, students)}
            onChange={(e) => setCount(e.target.value)}
            className="w-full h-11 accent-[#1D4ED8] cursor-pointer"
          />
          <output htmlFor="student-count" className="block text-center">
            <span className={`block text-sm ${mutedCls}`}>
              {students.toLocaleString('en-US')} طالب × {FEE_EGP} ج.م
            </span>
            <span className="block text-3xl sm:text-4xl font-black text-[#1D4ED8] dark:text-[#60A5FA] tabular-nums">
              {(students * FEE_EGP).toLocaleString('en-US')} ج.م <span className="text-base">شهرياً</span>
            </span>
          </output>
          <a href="/signup" className={`${primaryBtn} w-full`}>جرّب 15 يوم مجاناً</a>
        </div>
      </div>
    </section>
  );
}

function ExcelImport() {
  const [failed, setFailed] = useState(false);
  const download = () => {
    setFailed(false);
    import('../lib/studentImport').then((m) => m.downloadImportTemplate()).catch(() => setFailed(true));
  };
  return (
    <section aria-labelledby="excel-title" className="rounded-3xl bg-gradient-to-l from-[#1D4ED8] to-[#1E40AF] text-white p-5 sm:p-8 lg:p-10 grid lg:grid-cols-[1fr_auto] items-center gap-5 lg:gap-10">
      <div className="space-y-2 max-w-2xl">
        <h2 id="excel-title" className="text-2xl sm:text-3xl font-black">عندك شيت Excel بطلابك؟</h2>
        <p className="text-sm sm:text-base text-blue-50 leading-relaxed">
          ارفعه من حسابك وطلابك ومجموعاتهم يدخلوا في ثواني، أو ابعته لفريقنا ونجهّز حسابك <b>مجاناً</b>.
        </p>
        <p className="flex items-center gap-1.5 text-xs text-blue-100">
          <ShieldCheck className="w-4 h-4 shrink-0" /> بنستخدم الشيت لتجهيز حسابك بس، ومش بنشاركه مع حد.
        </p>
      </div>
      <div className="flex flex-col sm:flex-row gap-3">
        <a href={EXCEL_WHATSAPP} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-2 min-h-12 rounded-2xl bg-white hover:bg-blue-50 text-[#1D4ED8] px-6 text-sm font-black whitespace-nowrap transition">
          <MessageCircle className="w-4 h-4" /> ابعت الشيت على واتساب
        </a>
        <button type="button" onClick={download} className="inline-flex items-center justify-center gap-2 min-h-12 rounded-2xl border border-white/50 hover:bg-white/10 px-6 text-sm font-bold whitespace-nowrap cursor-pointer transition">
          <FileSpreadsheet className="w-4 h-4" /> نزّل نموذج Excel
        </button>
      </div>
      {failed ? <p role="alert" className="text-sm font-bold lg:col-span-2">تعذّر تنزيل النموذج. جرّب تاني، أو اطلبه مننا على واتساب.</p> : null}
    </section>
  );
}

/** Phones only: the sign-up button follows the page while neither the hero's own button nor the footer is on screen. */
function StickyCta({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <div data-sticky-cta className="md:hidden fixed inset-x-0 bottom-0 z-20 flex gap-2 px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur border-t border-slate-200 dark:border-[#1F2937]">
      <a href="/signup" className="flex-1 inline-flex items-center justify-center min-h-11 rounded-xl bg-[#1D4ED8] text-white text-sm font-black">
        جرّب 15 يوم مجاناً
      </a>
      <a href={ASK_WHATSAPP} target="_blank" rel="noopener noreferrer" aria-label="كلّمنا على واتساب" className="w-11 h-11 inline-flex items-center justify-center rounded-xl bg-emerald-700 text-white">
        <MessageCircle className="w-5 h-5" />
      </a>
    </div>
  );
}

export function ForTeachersPage() {
  useEffect(() => {
    document.title = 'للمدرسين: إدارة الحضور والاشتراكات والامتحانات | NexoraEdu';
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', 'https://teachers.nexoraedu.app/for-teachers');
  }, []);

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

  // the page is loaded after the browser has already looked for the #section in the address
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);

  const heroCta = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const [sticky, setSticky] = useState(false);
  useEffect(() => {
    const targets = [heroCta.current, footer.current].filter((el) => el !== null);
    const onScreen = new Set<Element>(targets);
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) onScreen.add(e.target);
        else onScreen.delete(e.target);
      }
      setSticky(onScreen.size === 0);
    });
    targets.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <div dir="rtl" className="smooth-anchors min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      <EducationBackground screen="home" />
      <SiteHeader />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 sm:pb-14 lg:pb-20">
        <section className="py-10 sm:py-14 lg:py-20 grid lg:grid-cols-[1.15fr_1fr] items-center gap-10 lg:gap-14">
          <div className="space-y-5 text-center lg:text-start">
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black leading-[1.25] text-slate-900 dark:text-white">
              نظّم حصتك، تابع فلوسك،{' '}
              <span className="text-[#1D4ED8] dark:text-[#60A5FA]">وطمّن ولي الأمر</span>
            </h1>
            <p className={`text-base sm:text-lg leading-relaxed ${mutedCls}`}>حضور بالـ QR، اشتراكات واضحة، وتقرير لولي الأمر على واتساب.</p>
            <div ref={heroCta} className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center lg:justify-start gap-2 sm:gap-3">
              <a href="/signup" className={primaryBtn}>
                <span>جرّب 15 يوم مجاناً</span>
                <ArrowLeft className="w-4 h-4" />
              </a>
              <a href="/?login=1" className="inline-flex items-center justify-center min-h-12 px-5 rounded-2xl text-sm font-bold text-[#1D4ED8] dark:text-[#60A5FA] hover:underline">
                دخول
              </a>
            </div>
            <div className="space-y-1 text-xs sm:text-sm">
              <p className={mutedCls}>بدون بطاقة بنكية • إلغاء في أي وقت</p>
              <p className="font-bold">{FEE_EGP} ج.م لكل طالب نشط شهرياً • بدون باقات ثابتة</p>
            </div>
          </div>
          <div className="max-lg:hidden">
            <HeroPreview />
          </div>
        </section>

        <FeatureTabs />
        <Pricing />
        <ExcelImport />

        {/* Future Facebook Tutorial Videos Slot — auto-renders once videos are added in Admin Web */}
        {tutorialVideos.length > 0 ? (
          <section id="tutorials" className="pt-10 sm:pt-14 lg:pt-20 space-y-4">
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
                  className="group rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] overflow-hidden hover:border-[#1D4ED8] transition flex flex-col"
                >
                  <div className="relative aspect-video bg-gradient-to-br from-[#1D4ED8] to-[#0B1120] flex items-center justify-center overflow-hidden">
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
          <section className="pt-10 sm:pt-14 lg:pt-20 space-y-4 text-center">
            <h2 className="text-xl font-black text-slate-900 dark:text-white">شركاء النجاح</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {successPartners.map((p) => (
                <div
                  key={p.name}
                  className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-4 flex flex-col items-center justify-center gap-2"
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
        <section id="faq" className="scroll-mt-16 pt-10 sm:pt-14 lg:pt-20 max-w-3xl mx-auto space-y-5">
          <h2 className={`${h2Cls} text-center`}>أسئلة شائعة</h2>
          <div className="space-y-2.5">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={item.q}
                  className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] overflow-hidden"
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
                    <div className="px-5 pb-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-100 dark:border-[#1F2937] pt-3">
                      {item.a}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <div ref={footer}>
        <SiteFooter />
      </div>
      <StickyCta visible={sticky} />
    </div>
  );
}
