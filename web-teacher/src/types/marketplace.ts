export type DeliveryMode = 'ONLINE' | 'OFFLINE' | 'HYBRID';
export type BillingCycle = 'MONTHLY' | 'TERM' | 'PER_SESSION' | 'COURSE';
export type ListingStatus = 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED' | 'HIDDEN' | 'REJECTED';
export type TeacherApprovalStatus = 'draft' | 'pending' | 'approved' | 'rejected';
export type EnrollmentStatus = 'PENDING' | 'AWAITING_PAYMENT' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type PaymentMethod = 'NONE' | 'CASH_AT_CENTER' | 'WALLET_TRANSFER' | 'INSTAPAY' | 'ONLINE_GATEWAY';
export type FeeMode = 'ADD_TO_PRICE' | 'DEDUCT_FROM_TEACHER';
export type CommissionStatus = 'UNPAID' | 'COLLECTED' | 'WAIVED';

export interface MarketplaceSettings {
  platformFeePerStudent: number;
  feeType?: 'FIXED' | 'PERCENT';
  platformFeePercent?: number;
  currency: string;
  feeMode: FeeMode;
  defaultPaymentMode: 'MANUAL' | 'GATEWAY';
  manualPaymentInstructions: string;
  instapay: string;
  vodafoneCash: string;
  gatewayEnabled: boolean;
  gatewayProvider: 'NONE' | 'PAYMOB' | 'FAWRY' | 'KASHIER';
  offlineCommissionLimit?: number;
}

export const DEFAULT_MARKETPLACE_SETTINGS: MarketplaceSettings = {
  platformFeePerStudent: 15,
  feeType: 'FIXED',
  platformFeePercent: 10,
  currency: 'EGP',
  feeMode: 'DEDUCT_FROM_TEACHER',
  defaultPaymentMode: 'MANUAL',
  manualPaymentInstructions: '',
  instapay: '',
  vodafoneCash: '',
  gatewayEnabled: false,
  gatewayProvider: 'NONE',
  offlineCommissionLimit: 300,
};

export interface PublicTeacher {
  teacherId: string;
  displayName: string;
  avatarUrl?: string;
  bio: string;
  subjects: string[];
  gradeLevels: string[];
  serviceModes: Array<'ONLINE' | 'OFFLINE'>;
  governorate: string;
  city: string;
  area: string;
  centerName: string;
  addressHint: string;
  locationLat?: number | null;
  locationLng?: number | null;
  onlinePlatform: string;
  sampleVideoUrl?: string;
  minMonthlyFee: number;
  onlineMonthlyFee?: number | null;
  offlineMonthlyFee?: number | null;
  currency: string;
  verified: boolean;
  featured?: boolean;
  phone?: string;
  approvalStatus?: TeacherApprovalStatus;
  isPubliclyVisible?: boolean;
  rejectionReason?: string | null;
  submittedForReviewAt?: unknown;
  reviewedAt?: unknown;
  averageRating?: number;
  ratingsCount?: number;
  ratingsSum?: number;
  listingStatus: ListingStatus;
  commissionSuspended?: boolean;
  reviewNote?: string;
  totalActiveOfferings?: number;
  updatedAt?: unknown;
}

export interface PublicOffering {
  id: string;
  teacherId: string;
  teacherName: string;
  teacherPublished: boolean;
  subject: string;
  gradeLevel: string;
  title: string;
  description?: string;
  deliveryMode: DeliveryMode;
  billingCycle: BillingCycle;
  price: number;
  onlinePrice?: number | null;
  offlinePrice?: number | null;
  currency: string;
  seatsTotal: number;
  seatsTaken: number;
  isOpenForEnrollment: boolean;
  scheduleSummary: string;
  locationLabel: string;
  linkedGroupName: string;
  requiresPaymentProof?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EnrollmentRequest {
  id: string;
  requestId: string;
  studentUid: string;
  studentEmail?: string;
  studentName: string;
  studentPhone: string;
  guardianPhone?: string;
  gradeLevel: string;
  teacherId: string;
  teacherName: string;
  offeringId: string;
  offeringTitle: string;
  subject: string;
  linkedGroupName: string;
  deliveryMode: DeliveryMode;
  billingCycle: BillingCycle;
  teacherPrice: number;
  platformFee: number;
  totalAmount: number;
  teacherNetAmount: number;
  feeMode: FeeMode;
  currency: string;
  paymentMethod: PaymentMethod;
  paymentRef?: string;
  paymentProvider: string;
  paymentStatus: string;
  commissionStatus: CommissionStatus;
  status: EnrollmentStatus;
  studentNote?: string;
  teacherReply?: string;
  createdStudentId?: string | null;
  createdJoinCode?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const EGYPT_GOVERNORATES = [
  'القاهرة',
  'الجيزة',
  'الإسكندرية',
  'القليوبية',
  'الدقهلية',
  'الشرقية',
  'الغربية',
  'المنوفية',
  'البحيرة',
  'كفر الشيخ',
  'دمياط',
  'بورسعيد',
  'الإسماعيلية',
  'السويس',
  'الفيوم',
  'بني سويف',
  'المنيا',
  'أسيوط',
  'سوهاج',
  'قنا',
  'الأقصر',
  'أسوان',
  'البحر الأحمر',
  'مطروح',
  'الوادي الجديد',
  'شمال سيناء',
  'جنوب سيناء',
] as const;

export const GRADE_LEVELS = [
  'أولى إعدادي',
  'تانية إعدادي',
  'تالتة إعدادي',
  'أولى ثانوي',
  'تانية ثانوي',
  'تالتة ثانوي',
] as const;

export const BILLING_CYCLE_LABEL: Record<BillingCycle, string> = {
  MONTHLY: 'شهري',
  TERM: 'ترم كامل',
  PER_SESSION: 'بالحصة',
  COURSE: 'كورس كامل',
};

export const DELIVERY_MODE_LABEL: Record<DeliveryMode, string> = {
  ONLINE: 'أونلاين',
  OFFLINE: 'حضوري (سنتر)',
  HYBRID: 'أونلاين وحضوري',
};

export const ENROLLMENT_STATUS_LABEL: Record<EnrollmentStatus, { text: string; cls: string }> = {
  PENDING: { text: 'قيد المراجعة', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  AWAITING_PAYMENT: { text: 'بانتظار الدفع', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300' },
  APPROVED: { text: 'مقبول', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  REJECTED: { text: 'مرفوض', cls: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300' },
  CANCELLED: { text: 'ملغي', cls: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300' },
};

export const LISTING_STATUS_LABEL: Record<ListingStatus, { text: string; cls: string }> = {
  DRAFT: { text: 'مسودة', cls: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200' },
  PENDING_REVIEW: { text: 'بانتظار موافقة الإدارة', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  PUBLISHED: { text: 'منشور في الدليل', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  HIDDEN: { text: 'مخفي', cls: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300' },
  REJECTED: { text: 'مرفوض — يحتاج تعديل', cls: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300' },
};

export type PayoutMethod = 'INSTAPAY' | 'WALLET' | 'BANK_TRANSFER';
export type PayoutStatus = 'PENDING' | 'PAID' | 'REJECTED';

export interface PayoutRequest {
  id: string;
  payoutId: string;
  teacherId: string;
  teacherName: string;
  amount: number;
  currency: string;
  method: PayoutMethod;
  destination: string;
  note?: string;
  status: PayoutStatus;
  transferRef?: string;
  adminNote?: string;
  createdAt?: unknown;
  processedAt?: unknown;
}

export const PAYOUT_METHOD_LABEL: Record<PayoutMethod, string> = {
  INSTAPAY: 'InstaPay',
  WALLET: 'محفظة إلكترونية',
  BANK_TRANSFER: 'تحويل بنكي',
};

export const PAYOUT_STATUS_LABEL: Record<PayoutStatus, { text: string; cls: string }> = {
  PENDING: { text: 'قيد المراجعة', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  PAID: { text: 'تم التحويل', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  REJECTED: { text: 'مرفوض', cls: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300' },
};

export function computeDisplayPrice(teacherPrice: number, settings: MarketplaceSettings) {
  const base = Math.max(0, Number(teacherPrice) || 0);
  const pct = Math.min(100, Math.max(0, Number(settings.platformFeePercent) || 0));
  const fee =
    settings.feeType === 'PERCENT'
      ? Math.round(base * pct) / 100
      : Math.max(0, Number(settings.platformFeePerStudent) || 0);
  if (settings.feeMode === 'DEDUCT_FROM_TEACHER') {
    return { totalAmount: base, platformFee: fee, teacherNet: Math.max(0, base - fee) };
  }
  return { totalAmount: base + fee, platformFee: fee, teacherNet: base };
}
