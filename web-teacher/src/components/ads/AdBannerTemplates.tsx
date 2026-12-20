import { useEffect, useState } from 'react';
import {
  Armchair,
  BookOpen,
  Code2,
  CreditCard,
  ExternalLink,
  Flame,
  Laptop,
  Megaphone,
  MonitorPlay,
  Palette,
  PenTool,
  Printer,
  Truck,
} from 'lucide-react';
import type { AdAccentTheme, AdPlacement, PlatformAd } from '../../types/models';

export interface AdTemplatePreset {
  id: string;
  categoryLabel: string;
  title: string;
  sponsorName: string;
  headline: string;
  subheadline: string;
  ctaText: string;
  accentTheme: AdAccentTheme;
  defaultPlacement: AdPlacement;
  icon: typeof Printer;
}

export const AD_TEMPLATES: AdTemplatePreset[] = [
  {
    id: 'print_booklets_20',
    categoryLabel: 'مطبعة مذكرات',
    title: 'خصم 20% على طباعة المذكرات',
    sponsorName: 'مطبعة النخبة التعليمية',
    headline: 'طباعة المذكرات والملخصات بخصم 20% للمدرسين',
    subheadline: 'ورق 80 جرام عالي الجودة • تغليف حراري وسلك بأسرع تسليم',
    ctaText: 'اطلب عرض سعر',
    accentTheme: 'emerald',
    defaultPlacement: 'teacher_starter',
    icon: Printer,
  },
  {
    id: 'qr_nfc_cards',
    categoryLabel: 'طباعة كروت الطلاب',
    title: 'طباعة كروت QR و NFC للطلاب',
    sponsorName: 'كارد بلس للطباعة الذكية',
    headline: 'طباعة كروت الطلاب الذكية QR و NFC بأعلى جودة',
    subheadline: 'تصميم مجاني باسم السنتر والمدرس • شحن لجميع المحافظات',
    ctaText: 'احجز كميتك الآن',
    accentTheme: 'cyan',
    defaultPlacement: 'teacher_starter',
    icon: CreditCard,
  },
  {
    id: 'external_books',
    categoryLabel: 'دور النشر والكتب الخارجية',
    title: 'أقوى الكتب الخارجية والمراجعات',
    sponsorName: 'دار المعرفة للنشر',
    headline: 'أقوى الكتب الخارجية والمراجعات النهائية',
    subheadline: 'متوفرة الآن لطلاب الثانوية والإعدادية بأسعار مخفضة',
    ctaText: 'اطلب نسختك الآن',
    accentTheme: 'amber',
    defaultPlacement: 'student_portal',
    icon: BookOpen,
  },
  {
    id: 'smart_boards',
    categoryLabel: 'السبورات الذكية وتجهيز القاعات',
    title: 'تجهيز السبورات الذكية والشاشات',
    sponsorName: 'سمارت كلاس تكنولوجي',
    headline: 'جهّز سنترك بأحدث السبورات الذكية والشاشات التفاعلية',
    subheadline: 'توريد وتركيب وضمان 3 سنوات مع أنظمة تقسيط مرنة',
    ctaText: 'اطلب عرض تقسيط',
    accentTheme: 'gradient',
    defaultPlacement: 'teacher_starter',
    icon: MonitorPlay,
  },
  {
    id: 'design_montage',
    categoryLabel: 'تصميم أغلفة ومونتاج',
    title: 'تصميم أغلفة المذكرات ومونتاج الحصص',
    sponsorName: 'ستوديو إبداع التعليمي',
    headline: 'تصميم أغلفة المذكرات ومونتاج الحصص الأونلاين',
    subheadline: 'باقات شهرية للمدرسين تشمل الأغلفة والريلز التعليمية',
    ctaText: 'ابدأ الآن',
    accentTheme: 'cyan',
    defaultPlacement: 'teacher_starter',
    icon: Palette,
  },
  {
    id: 'final_revisions',
    categoryLabel: 'مراجعات ليلة الامتحان',
    title: 'معسكرات ومراجعات ليلة الامتحان',
    sponsorName: 'أكاديمية التفوق',
    headline: 'مراجعات ليلة الامتحان مع نخبة المدرسين',
    subheadline: 'حل نماذج الوزارة المتوقعة وبنوك أسئلة شاملة لكل المواد',
    ctaText: 'احجز مقعدك',
    accentTheme: 'amber',
    defaultPlacement: 'student_portal',
    icon: Flame,
  },
  {
    id: 'stationery_offers',
    categoryLabel: 'المكتبات والأدوات المكتبية',
    title: 'عروض العودة للمدارس والمكتبات',
    sponsorName: 'مكتبة الأوائل',
    headline: 'خصومات العودة للمدارس على الأدوات المكتبية والشنط',
    subheadline: 'خصم إضافي 15% لطلاب NexoraEDU على كافة المستلزمات',
    ctaText: 'تسوق العرض',
    accentTheme: 'emerald',
    defaultPlacement: 'student_portal',
    icon: PenTool,
  },
  {
    id: 'student_tablets',
    categoryLabel: 'أجهزة التابلت واللاب توب',
    title: 'أجهزة تابلت ولاب توب للطلبة',
    sponsorName: 'تيك ستور مصر',
    headline: 'أجهزة التابلت واللاب توب بأقل مقدم للطلبة',
    subheadline: 'أجهزة مناسبة للمذاكرة والأونلاين بضمان معتمد',
    ctaText: 'اعرف التفاصيل',
    accentTheme: 'gradient',
    defaultPlacement: 'student_portal',
    icon: Laptop,
  },
  {
    id: 'coding_languages',
    categoryLabel: 'كورسات البرمجة واللغات',
    title: 'منح وكورسات البرمجة واللغات',
    sponsorName: 'أكاديمية المستقبل',
    headline: 'طور مهاراتك في البرمجة واللغات بشهادات معتمدة',
    subheadline: 'مسارات تفاعلية للمبتدئين وطلاب المدارس والجامعات',
    ctaText: 'سجّل مجاناً',
    accentTheme: 'cyan',
    defaultPlacement: 'student_portal',
    icon: Code2,
  },
  {
    id: 'booklet_shipping',
    categoryLabel: 'شحن وتوصيل المذكرات',
    title: 'شحن المذكرات لجميع المحافظات',
    sponsorName: 'سريع إكسبرس للشحن',
    headline: 'شحن وتوصيل المذكرات لجميع محافظات مصر',
    subheadline: 'تحصيل عند الاستلام وتقارير تسليم فورية للمدرسين',
    ctaText: 'اطلب مندوبك',
    accentTheme: 'emerald',
    defaultPlacement: 'teacher_starter',
    icon: Truck,
  },
  {
    id: 'center_furniture',
    categoryLabel: 'تجهيز السناتر وكراسي المحاضرات',
    title: 'تجهيز قاعات السناتر والمقاعد',
    sponsorName: 'مودرن فرنيتشر للسناتر',
    headline: 'تجهيز قاعات السناتر بأحدث المقاعد وأنظمة الصوت',
    subheadline: 'كراسي محاضرات متينة بأسعار المصنع مباشرة',
    ctaText: 'تواصل معنا',
    accentTheme: 'amber',
    defaultPlacement: 'teacher_starter',
    icon: Armchair,
  },
  {
    id: 'advertise_here',
    categoryLabel: 'إعلان داخلي للمنصة',
    title: 'أعلن معنا على NexoraEDU',
    sponsorName: 'NexoraEDU Ads',
    headline: 'أعلن هنا ووّصل منتجك لآلاف المدرسين والطلبة يومياً',
    subheadline: 'استهداف مباشر لمجتمع التعليم في مصر • باقات إعلانية مرنة',
    ctaText: 'احجز مساحتك الإعلانية',
    accentTheme: 'gradient',
    defaultPlacement: 'both',
    icon: Megaphone,
  },
];

export const HOUSE_AD_FALLBACK: PlatformAd = {
  id: 'house_advertise_here',
  title: 'أعلن هنا على NexoraEDU',
  sponsorName: 'NexoraEDU Ads',
  bannerMode: 'template',
  templateId: 'advertise_here',
  headline: 'أعلن هنا ووّصل منتجك لآلاف المدرسين والطلبة يومياً',
  subheadline: 'استهداف مباشر للمطابع ودور النشر والسناتر • احجز مساحتك الآن',
  ctaText: 'احجز مساحتك الإعلانية',
  accentTheme: 'gradient',
  imageUrl: null,
  targetUrl:
    'https://wa.me/201060723106?text=' +
    encodeURIComponent('مرحباً، أرغب في حجز مساحة إعلانية على منصة NexoraEDU.'),
  placement: 'both',
  isActive: true,
  impressionsCount: 0,
  clicksCount: 0,
};

const THEME_STYLES: Record<
  AdAccentTheme,
  { bg: string; badge: string; cta: string; iconBg: string }
> = {
  emerald: {
    bg: 'bg-gradient-to-l from-[#0D1318] via-[#0B2922] to-[#0D1318] border-[var(--accent-border)]/40',
    badge: 'bg-[var(--accent)]/20 text-[#34D399] border border-[var(--accent-border)]/30',
    cta: 'accent-btn',
    iconBg: 'bg-[var(--accent)]/20 text-[#34D399] border border-[var(--accent-border)]/30',
  },
  cyan: {
    bg: 'bg-gradient-to-l from-[#0D1318] via-[#0A2936] to-[#0D1318] border-[var(--accent-border)]/40',
    badge: 'bg-[var(--accent)]/20 text-[#22D3EE] border border-[var(--accent-border)]/30',
    cta: 'bg-[var(--accent)] hover:bg-[#0891B2] text-white',
    iconBg: 'bg-[var(--accent)]/20 text-[#22D3EE] border border-[var(--accent-border)]/30',
  },
  amber: {
    bg: 'bg-gradient-to-l from-[#0D1318] via-[#2C1E0B] to-[#0D1318] border-amber-500/40',
    badge: 'bg-amber-500/20 text-amber-300 border border-amber-500/30',
    cta: 'bg-amber-500 hover:bg-amber-600 text-slate-950',
    iconBg: 'bg-amber-500/20 text-amber-300 border border-amber-500/30',
  },
  gradient: {
    bg: 'bg-gradient-to-l from-[#0D1318] via-[#0B2E2B] to-[#0A2838] border-[var(--accent-border)]/50',
    badge: 'bg-gradient-to-l from-[var(--accent-from)]/25 to-[var(--accent-to)]/25 text-[#2DD4BF] border border-[var(--accent-border)]/35',
    cta: 'bg-gradient-to-l from-[var(--accent-from)] to-[var(--accent-to)] hover:opacity-95 text-white',
    iconBg: 'bg-gradient-to-br from-[var(--accent-from)]/25 to-[var(--accent-to)]/25 text-[#2DD4BF] border border-[var(--accent-border)]/35',
  },
};

export function AdBannerVisual({
  ad,
  compact = false,
}: {
  ad: Pick<
    PlatformAd,
    | 'bannerMode'
    | 'templateId'
    | 'headline'
    | 'subheadline'
    | 'ctaText'
    | 'sponsorName'
    | 'accentTheme'
    | 'imageUrl'
  >;
  compact?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [ad.imageUrl]);

  if (ad.bannerMode === 'image' && ad.imageUrl && !imgFailed) {
    if (compact) {
      return (
        <div
          dir="rtl"
          className="relative h-14 w-28 shrink-0 overflow-hidden rounded-xl border border-[var(--glass-border)] bg-[#0D1318]"
        >
          <img
            src={ad.imageUrl}
            alt={ad.headline}
            loading="lazy"
            decoding="async"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        </div>
      );
    }

    return (
      <div className="@container w-full max-w-full min-w-0">
        <div
          dir="rtl"
          className="relative w-full overflow-hidden rounded-2xl border border-[var(--glass-border)] bg-[#0D1318] shadow-md isolate [transform:translateZ(0)]"
        >
          <div className="relative w-full h-[144px] @sm:h-[168px] @lg:h-[196px] overflow-hidden bg-[#0D1318] flex items-center justify-center">
            <img
              src={ad.imageUrl}
              alt=""
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-45"
            />
            <img
              src={ad.imageUrl}
              alt={ad.headline}
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
              className="relative z-10 w-full h-full object-contain"
            />
          </div>
          <div className="relative z-10 border-t border-white/10 bg-[#0D1318]/95 px-3.5 py-2.5 @md:px-4 @md:py-3 flex flex-col @md:flex-row @md:items-center justify-between gap-2.5 min-w-0">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-[10px] text-emerald-300 font-bold truncate">{ad.sponsorName}</div>
              <div className="text-xs @md:text-sm font-black text-white leading-snug line-clamp-2 @md:line-clamp-1 break-words [overflow-wrap:anywhere]">
                {ad.headline}
              </div>
            </div>
            <span className="w-full @md:w-auto justify-center shrink-0 min-h-[36px] px-3.5 py-1.5 rounded-xl accent-btn text-xs font-black inline-flex items-center gap-1.5 shadow-sm">
              <span>{ad.ctaText}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </span>
          </div>
        </div>
      </div>
    );
  }

  const preset = AD_TEMPLATES.find((t) => t.id === ad.templateId) ?? AD_TEMPLATES[11];
  const Icon = preset.icon;
  const theme = THEME_STYLES[ad.accentTheme] ?? THEME_STYLES.emerald;

  if (compact) {
    return (
      <div
        dir="rtl"
        className={`h-14 w-28 shrink-0 rounded-xl border ${theme.bg} p-2 flex flex-col justify-between overflow-hidden`}
      >
        <div className="flex items-center justify-between gap-1 min-w-0">
          <Icon className="w-3.5 h-3.5 shrink-0 text-[#2DD4BF]" />
          <span className="text-[8px] text-slate-300 truncate min-w-0">{preset.categoryLabel}</span>
        </div>
        <div className="text-[9px] font-bold text-white truncate">{ad.headline}</div>
      </div>
    );
  }

  return (
    <div className="@container w-full max-w-full min-w-0">
      <div
        dir="rtl"
        className={`relative w-full overflow-hidden rounded-2xl border ${theme.bg} p-3.5 @md:p-5 shadow-md isolate [transform:translateZ(0)]`}
      >
        {/* Decorative subtle vector glow */}
        <div className="pointer-events-none absolute -end-10 -top-10 w-36 h-36 rounded-full bg-[var(--accent)]/15 blur-2xl" />
        <div className="pointer-events-none absolute -start-8 -bottom-10 w-32 h-32 rounded-full bg-[var(--accent)]/15 blur-2xl" />

        <div className="relative flex flex-col @md:flex-row @md:items-center justify-between gap-3 @md:gap-4 min-w-0">
          <div className="flex items-start @md:items-center gap-3 @md:gap-3.5 min-w-0 flex-1">
            <div className={`w-10 h-10 @md:w-12 @md:h-12 rounded-xl @md:rounded-2xl flex items-center justify-center shrink-0 ${theme.iconBg}`}>
              <Icon className="w-5 h-5 @md:w-6 @md:h-6" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${theme.badge}`}>
                  {preset.categoryLabel}
                </span>
                <span className="text-[11px] text-slate-300 font-semibold break-words">{ad.sponsorName}</span>
              </div>
              <div className="font-black text-sm @md:text-base text-white leading-snug break-words [overflow-wrap:anywhere] line-clamp-2">
                {ad.headline}
              </div>
              {ad.subheadline ? (
                <div className="text-[11px] @md:text-xs text-slate-300 leading-relaxed break-words [overflow-wrap:anywhere] line-clamp-2">
                  {ad.subheadline}
                </div>
              ) : null}
            </div>
          </div>

          <div className="shrink-0 w-full @md:w-auto flex items-center justify-end">
            <span
              className={`w-full @md:w-auto justify-center min-h-[40px] px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 shadow-sm transition ${theme.cta}`}
            >
              <span>{ad.ctaText}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
