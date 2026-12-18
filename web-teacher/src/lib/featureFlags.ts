import type { PlanFeatures } from '../types/models';

export type CustomAddonKey =
  | 'customBranding'
  | 'aiQuestionBank'
  | 'parentDailyDigest'
  | 'biometricGate'
  | 'multiBranchReports'
  | 'hideAds';

export type FeatureKey = keyof PlanFeatures | CustomAddonKey;

export interface FeatureRegistryItem {
  key: FeatureKey;
  title: string;
  description: string;
  category: 'addon' | 'plan';
  /** live = has real UI behind it; coming_soon = registered but not built yet. */
  status: 'live' | 'coming_soon';
}

/**
 * Central Feature Registry (السجل المركزي للميزات).
 * To add any future custom add-on for specific teachers:
 * 1) Add the key to CustomAddonKey above.
 * 2) Register its Arabic title & description here.
 * 3) Gate its UI/route with `isFeatureEnabled(source, 'yourKey')`.
 */
export const FEATURE_REGISTRY: Record<FeatureKey, FeatureRegistryItem> = {
  // Custom Add-on Flags (hidden unless enabled via customFeatureOverrides)
  customBranding: {
    key: 'customBranding',
    title: 'تخصيص شعار وهوية السنتر',
    description: 'عرض اسم وشعار السنتر الخاص في الواجهة وتقارير الطباعة وبطاقات الطلاب.',
    category: 'addon',
    status: 'live',
  },
  aiQuestionBank: {
    key: 'aiQuestionBank',
    title: 'بنك الأسئلة والامتحانات الذكي',
    description: 'إنشاء بنوك أسئلة واختبارات إلكترونية مخصصة للمجموعات.',
    category: 'addon',
    status: 'live',
  },
  parentDailyDigest: {
    key: 'parentDailyDigest',
    title: 'ملخص واتساب يومي لولي الأمر',
    description: 'إرسال تقرير يومي مختصر بحالة حضور ومستوى الطالب لولي الأمر.',
    category: 'addon',
    status: 'live',
  },
  biometricGate: {
    key: 'biometricGate',
    title: 'ربط بوابات الدخول والـ NFC المتقدم',
    description: 'دعم قارئات الكروت الذكية وبوابات الحضور السريع للسناتر الكبيرة.',
    category: 'addon',
    status: 'coming_soon',
  },
  multiBranchReports: {
    key: 'multiBranchReports',
    title: 'تقارير الفروع المتعددة',
    description: 'مقارنة الإيرادات والحضور عبر عدة فروع أو قاعات تدريس.',
    category: 'addon',
    status: 'coming_soon',
  },
  hideAds: {
    key: 'hideAds',
    title: 'إخفاء الإعلانات الداخلية',
    description: 'إخفاء مساحة الإعلانات الداخلية حتى على الباقة المجانية (Starter).',
    category: 'addon',
    status: 'live',
  },

  // Base Plan Features (can also be overridden per teacher by Super Admin)
  whatsappAlerts: {
    key: 'whatsappAlerts',
    title: 'تنبيهات ورسائل واتساب',
    description: 'إرسال تذكيرات السداد وتنبيهات الغياب ودرجات الامتحانات عبر واتساب.',
    category: 'plan',
    status: 'live',
  },
  qrAttendance: {
    key: 'qrAttendance',
    title: 'الحضور بالكاميرا QR',
    description: 'توليد بطاقات QR للطلاب ومسحها بالكاميرا لتسجيل الحضور والانصراف.',
    category: 'plan',
    status: 'live',
  },
  nfcAttendance: {
    key: 'nfcAttendance',
    title: 'بطاقات الحضور NFC',
    description: 'تسجيل الحضور ببطاقات NFC الذكية.',
    category: 'plan',
    status: 'live',
  },
  examsModule: {
    key: 'examsModule',
    title: 'الامتحانات ورصد الدرجات',
    description: 'إنشاء الامتحانات ورصد درجات الطلاب ومشاركتها مع أولياء الأمور.',
    category: 'plan',
    status: 'live',
  },
  financialReports: {
    key: 'financialReports',
    title: 'التقارير المالية والمصروفات',
    description: 'إدارة مصروفات المعلم وحساب صافي الربح وتصدير تقارير Excel وPDF.',
    category: 'plan',
    status: 'live',
  },
  multiTeacher: {
    key: 'multiTeacher',
    title: 'إدارة عدة مدرسين ومواد',
    description: 'تخصيص صلاحيات وإدارة أكثر من مدرس ومادة داخل السنتر.',
    category: 'plan',
    status: 'live',
  },
};

export interface FeatureFlagSource {
  planFeatures?: Partial<PlanFeatures> | null;
  customFeatureOverrides?: Record<string, boolean> | null;
}

/**
 * Evaluates whether a feature is active for a teacher workspace:
 * 1) Explicit boolean in `customFeatureOverrides[key]` always wins.
 * 2) Otherwise falls back to `planFeatures[key] ?? false`.
 */
export function isFeatureEnabled(
  source: FeatureFlagSource | null | undefined,
  featureKey: FeatureKey
): boolean {
  if (!source) return false;
  const override = source.customFeatureOverrides?.[featureKey];
  if (typeof override === 'boolean') return override;
  const planVal = (source.planFeatures as Record<string, boolean | undefined> | null | undefined)?.[
    featureKey
  ];
  return Boolean(planVal);
}
