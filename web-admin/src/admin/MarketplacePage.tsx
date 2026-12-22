import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { BadgeCheck, Check, EyeOff, Loader2, MessageCircle, Save, Star, X } from 'lucide-react';
import { db, functions } from '../lib/firebase';
import type { PageProps } from './pageTypes';

interface TeacherListingRow {
  teacherId: string;
  displayName: string;
  phone?: string;
  email?: string;
  subjects?: string[];
  gradeLevels?: string[];
  serviceModes?: string[];
  governorate?: string;
  city?: string;
  minMonthlyFee?: number;
  currency?: string;
  verified?: boolean;
  featured?: boolean;
  totalActiveOfferings?: number;
  approvalStatus?: 'draft' | 'pending' | 'approved' | 'rejected';
  isPubliclyVisible?: boolean;
  rejectionReason?: string | null;
  submittedForReviewAt?: unknown;
  reviewedAt?: unknown;
  listingStatus: 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED' | 'HIDDEN' | 'REJECTED';
  reviewNote?: string;
}

function normalizeEgPhoneForWa(raw?: string): string {
  let digits = String(raw || '')
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/\D/g, '');
  if (digits.startsWith('0020')) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith('20') && digits.length === 12) digits = `0${digits.slice(2)}`;
  else if (/^1[0125]\d{8}$/.test(digits)) digits = `0${digits}`;
  return digits;
}

interface EnrollmentRow {
  id: string;
  studentName: string;
  teacherId: string;
  teacherName: string;
  offeringTitle: string;
  deliveryMode: string;
  paymentMethod?: string;
  paymentStatus?: string;
  teacherPrice: number;
  teacherNetAmount?: number;
  platformFee: number;
  totalAmount: number;
  currency: string;
  status: string;
  commissionStatus: 'UNPAID' | 'COLLECTED' | 'WAIVED';
}

interface PayoutRow {
  id: string;
  teacherId: string;
  teacherName: string;
  amount: number;
  currency: string;
  method: string;
  destination: string;
  note?: string;
  status: 'PENDING' | 'PAID' | 'REJECTED';
  transferRef?: string;
  adminNote?: string;
}

interface MarketplaceSettingsDoc {
  platformFeePerStudent: number;
  feeType: 'FIXED' | 'PERCENT';
  platformFeePercent: number;
  currency: 'EGP' | 'SAR' | 'USD';
  feeMode: 'ADD_TO_PRICE' | 'DEDUCT_FROM_TEACHER';
  defaultPaymentMode: 'MANUAL' | 'GATEWAY';
  manualPaymentInstructions: string;
  instapay: string;
  vodafoneCash: string;
  gatewayEnabled: boolean;
  gatewayProvider: 'NONE' | 'PAYMOB' | 'FAWRY' | 'KASHIER';
  offlineCommissionLimit: number;
}

const DEFAULT_SETTINGS: MarketplaceSettingsDoc = {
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

const LISTING_LABEL: Record<string, string> = {
  DRAFT: 'مسودة',
  PENDING_REVIEW: 'بانتظار المراجعة',
  PUBLISHED: 'منشور',
  HIDDEN: 'مخفي',
  REJECTED: 'مرفوض',
};

const SERVICE_MODE_LABEL: Record<string, string> = { ONLINE: 'أونلاين', OFFLINE: 'سنتر', HYBRID: 'أونلاين وسنتر' };

const COMMISSION_LABEL: Record<string, string> = { UNPAID: 'غير محصّلة', COLLECTED: 'تم التحصيل', WAIVED: 'معفاة' };

const ENROLLMENT_LABEL: Record<string, string> = {
  PENDING: 'قيد الانتظار',
  APPROVED: 'مقبول',
  REJECTED: 'مرفوض',
  CANCELLED: 'ملغي',
  PAID: 'مدفوع',
};

const currencyLabel = (c?: string) => (!c || c === 'EGP' ? 'ج.م' : c === 'SAR' ? 'ر.س' : c === 'USD' ? 'دولار' : c);

const LISTING_BADGE: Record<string, string> = {
  DRAFT: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
  PENDING_REVIEW: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  PUBLISHED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  HIDDEN: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
  REJECTED: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300',
};

export function MarketplacePage({ notify }: PageProps) {
  const [tab, setTab] = useState<'teachers' | 'commissions' | 'settings'>('teachers');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [teacherQuery, setTeacherQuery] = useState('');
  const [teacherStatus, setTeacherStatus] = useState<'ALL' | TeacherListingRow['listingStatus']>('ALL');

  const [teachers, setTeachers] = useState<TeacherListingRow[]>([]);
  const [enrollments, setEnrollments] = useState<EnrollmentRow[]>([]);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [settings, setSettings] = useState<MarketplaceSettingsDoc>(DEFAULT_SETTINGS);
  const [rejectTarget, setRejectTarget] = useState<TeacherListingRow | null>(null);
  const [rejectNote, setRejectNote] = useState('يرجى استكمال النبذة وأسعار المجموعات');
  const [payoutModal, setPayoutModal] = useState<{ row: PayoutRow; action: 'PAID' | 'REJECTED' } | null>(null);
  const [payoutRef, setPayoutRef] = useState('');
  const [payoutNote, setPayoutNote] = useState('');

  async function loadAll() {
    setLoading(true);
    try {
      const [tSnap, eSnap, pSnap, sSnap] = await Promise.all([
        getDocs(query(collection(db, 'public_teachers'), limit(100))),
        getDocs(query(collection(db, 'enrollment_requests'), orderBy('createdAt', 'desc'), limit(50))).catch(() =>
          getDocs(query(collection(db, 'enrollment_requests'), limit(50)))
        ),
        getDocs(query(collection(db, 'payout_requests'), limit(50))).catch(() => null),
        getDoc(doc(db, 'platform_settings', 'marketplace')),
      ]);
      setTeachers(tSnap.docs.map((d) => ({ teacherId: d.id, ...(d.data() as Omit<TeacherListingRow, 'teacherId'>) })));
      setEnrollments(eSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EnrollmentRow, 'id'>) })));
      setPayouts(pSnap ? pSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PayoutRow, 'id'>) })) : []);
      if (sSnap.exists()) setSettings({ ...DEFAULT_SETTINGS, ...(sSnap.data() as Partial<MarketplaceSettingsDoc>) });
    } catch {
      notify('تعذر تحميل بيانات دليل المنصة', 'err');
    } finally {
      setLoading(false);
    }
  }

  async function handleProcessPayout() {
    if (!payoutModal) return;
    setBusy(true);
    try {
      const fn = httpsCallable<
        { payoutId: string; status: 'PAID' | 'REJECTED'; transferRef?: string; adminNote?: string },
        { ok: boolean }
      >(functions, 'processTeacherPayout');
      await fn({
        payoutId: payoutModal.row.id,
        status: payoutModal.action,
        transferRef: payoutRef,
        adminNote: payoutNote,
      });
      setPayoutModal(null);
      notify(payoutModal.action === 'PAID' ? 'تم تأكيد التحويل للمدرس' : 'تم رفض طلب السحب', 'ok');
      await loadAll();
    } catch {
      notify('تعذر معالجة طلب السحب', 'err');
    } finally {
      setBusy(false);
    }
  }

  const settlementRows = useMemo(() => {
    const map = new Map<
      string,
      {
        teacherId: string;
        teacherName: string;
        approvedCount: number;
        grossSales: number;
        onlinePayable: number;
        paidOut: number;
        pendingPayout: number;
        offlineCommissionDue: number;
      }
    >();
    const ensure = (id: string, name: string) => {
      let row = map.get(id);
      if (!row) {
        row = { teacherId: id, teacherName: name || id, approvedCount: 0, grossSales: 0, onlinePayable: 0, paidOut: 0, pendingPayout: 0, offlineCommissionDue: 0 };
        map.set(id, row);
      }
      return row;
    };
    for (const r of enrollments) {
      if (r.status !== 'APPROVED') continue;
      const row = ensure(r.teacherId, r.teacherName);
      row.approvedCount += 1;
      row.grossSales += Number(r.teacherPrice || 0);
      const isOnline = ['INSTAPAY', 'WALLET_TRANSFER', 'ONLINE_GATEWAY'].includes(String(r.paymentMethod || '').toUpperCase());
      if (isOnline && r.paymentStatus === 'PAID') row.onlinePayable += Number(r.teacherNetAmount ?? r.teacherPrice ?? 0);
      else if (!isOnline && r.commissionStatus === 'UNPAID') row.offlineCommissionDue += Number(r.platformFee || 0);
    }
    for (const p of payouts) {
      const row = ensure(p.teacherId, p.teacherName);
      if (p.status === 'PAID') row.paidOut += Number(p.amount || 0);
      else if (p.status === 'PENDING') row.pendingPayout += Number(p.amount || 0);
    }
    return Array.from(map.values());
  }, [enrollments, payouts]);

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visibleTeachers = useMemo(() => {
    const q = teacherQuery.trim().toLowerCase();
    return teachers.filter((t) => {
      if (teacherStatus !== 'ALL' && t.listingStatus !== teacherStatus) return false;
      if (!q) return true;
      return [t.displayName, (t.subjects || []).join(' '), t.governorate, t.city, t.phone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [teachers, teacherQuery, teacherStatus]);

  const stats = useMemo(() => {
    const pendingTeachers = teachers.filter((t) => t.listingStatus === 'PENDING_REVIEW').length;
    const publishedTeachers = teachers.filter((t) => t.listingStatus === 'PUBLISHED').length;
    const approvedEnrollments = enrollments.filter((e) => e.status === 'APPROVED');
    const collectedCommission = approvedEnrollments
      .filter((e) => e.commissionStatus === 'COLLECTED')
      .reduce((acc, e) => acc + Number(e.platformFee || 0), 0);
    const pendingCommission = approvedEnrollments
      .filter((e) => e.commissionStatus === 'UNPAID')
      .reduce((acc, e) => acc + Number(e.platformFee || 0), 0);
    return { pendingTeachers, publishedTeachers, approvedCount: approvedEnrollments.length, collectedCommission, pendingCommission };
  }, [teachers, enrollments]);

  async function updateTeacherListing(
    t: TeacherListingRow,
    patch: Partial<
      Pick<
        TeacherListingRow,
        | 'listingStatus'
        | 'verified'
        | 'featured'
        | 'reviewNote'
        | 'approvalStatus'
        | 'isPubliclyVisible'
        | 'rejectionReason'
      >
    > & { reviewedAt?: unknown }
  ) {
    setBusy(true);
    try {
      await updateDoc(doc(db, 'public_teachers', t.teacherId), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      notify('تم تحديث حالة المدرس في الدليل', 'ok');
      await loadAll();
    } catch {
      notify('تعذر تحديث حالة المدرس', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await setDoc(
        doc(db, 'platform_settings', 'marketplace'),
        {
          platformFeePerStudent: Math.max(0, Number(settings.platformFeePerStudent) || 0),
          feeType: settings.feeType,
          platformFeePercent: Math.min(100, Math.max(0, Number(settings.platformFeePercent) || 0)),
          currency: settings.currency,
          feeMode: settings.feeMode,
          defaultPaymentMode: settings.defaultPaymentMode,
          manualPaymentInstructions: settings.manualPaymentInstructions.trim(),
          instapay: settings.instapay.trim(),
          vodafoneCash: settings.vodafoneCash.trim(),
          gatewayEnabled: settings.gatewayEnabled,
          gatewayProvider: settings.gatewayProvider,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      notify('تم حفظ إعدادات العمولة وبوابة الدفع', 'ok');
    } catch {
      notify('تعذر حفظ الإعدادات — تحقق من صلاحيات الحساب', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function setCommissionStatus(requestId: string, status: 'UNPAID' | 'COLLECTED' | 'WAIVED') {
    setBusy(true);
    try {
      const fn = httpsCallable<{ requestId: string; status: string }, { ok: boolean }>(
        functions,
        'updateEnrollmentCommission'
      );
      await fn({ requestId, status });
      notify('تم تحديث حالة العمولة', 'ok');
      await loadAll();
    } catch {
      notify('تعذر تحديث حالة العمولة', 'err');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="py-16 flex justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#1D4ED8]" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-black text-slate-900 dark:text-white">دليل المدرسين والعمولات</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          مراجعة وتوثيق المدرسين قبل نشرهم للطلاب، وإدارة عمولة المنصة لكل طالب وبوابة الدفع
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-4">
          <div className="text-xs text-slate-500">بانتظار الموافقة</div>
          <div className="text-2xl font-black text-amber-600 mt-1">{stats.pendingTeachers}</div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-4">
          <div className="text-xs text-slate-500">مدرسون منشورون</div>
          <div className="text-2xl font-black text-[#1D4ED8] mt-1">{stats.publishedTeachers}</div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-4">
          <div className="text-xs text-slate-500">عمولات محصلة</div>
          <div className="text-2xl font-black text-emerald-600 mt-1">
            {stats.collectedCommission} {currencyLabel(settings.currency)}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-4">
          <div className="text-xs text-slate-500">عمولات معلقة (طلبات مقبولة)</div>
          <div className="text-2xl font-black text-rose-600 mt-1">
            {stats.pendingCommission} {currencyLabel(settings.currency)}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-[#1F2937] pb-2">
        <button
          type="button"
          onClick={() => setTab('teachers')}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'teachers' ? 'bg-[#1D4ED8] text-white' : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937]'
          }`}
        >
          مراجعة المدرسين ({teachers.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('commissions')}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'commissions' ? 'bg-[#1D4ED8] text-white' : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937]'
          }`}
        >
          الطلبات والعمولات ({enrollments.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('settings')}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'settings' ? 'bg-[#1D4ED8] text-white' : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937]'
          }`}
        >
          إعدادات العمولة وبوابة الدفع
        </button>
      </div>

      {tab === 'teachers' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={teacherQuery}
              onChange={(e) => setTeacherQuery(e.target.value)}
              placeholder="ابحث باسم المدرس أو المادة أو المحافظة أو الموبايل..."
              aria-label="بحث في المدرسين"
              className="flex-1 min-w-[220px] rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 text-xs outline-none focus:border-[#1D4ED8]"
            />
            <select
              value={teacherStatus}
              onChange={(e) => setTeacherStatus(e.target.value as typeof teacherStatus)}
              aria-label="فلتر الحالة"
              className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 text-xs outline-none"
            >
              <option value="ALL">كل الحالات</option>
              {Object.entries(LISTING_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
          {teachers.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-8 text-center text-xs text-slate-500">
              لا توجد طلبات نشر مدرسين بعد.
            </div>
          ) : visibleTeachers.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-8 text-center text-xs text-slate-500">
              لا توجد نتائج مطابقة للبحث.
            </div>
          ) : (
            visibleTeachers.map((t) => (
              <div
                key={t.teacherId}
                className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-black text-sm text-slate-900 dark:text-white">{t.displayName}</span>
                    {t.verified ? <BadgeCheck className="w-4 h-4 text-[#1D4ED8]" /> : null}
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${LISTING_BADGE[t.listingStatus] || ''}`}>
                      {LISTING_LABEL[t.listingStatus] || t.listingStatus}
                    </span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    {(t.subjects || []).join(' • ')} | {(t.serviceModes || []).map((m) => SERVICE_MODE_LABEL[String(m).toUpperCase()] || m).join(' + ')} | {t.governorate || '—'}
                    {t.phone ? <span dir="ltr" className="mx-2 font-mono text-slate-700 dark:text-slate-200">{t.phone}</span> : null}
                  </div>
                  {t.rejectionReason || t.reviewNote ? (
                    <div className="text-amber-700 dark:text-amber-300">
                      ملاحظة: {t.rejectionReason || t.reviewNote}
                    </div>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {t.phone ? (
                    <a
                      href={`https://wa.me/2${normalizeEgPhoneForWa(t.phone)}?text=${encodeURIComponent(
                        `أهلاً بحضرتك يا أستاذ ${t.displayName}، معاك فريق إدارة منصة Nexora EDU. وصلنا طلب حضرتك لنشر حسابك ومجموعاتك للطلاب، حابين نؤكد بيانات حضرتك ونفعل الحساب فوراً.`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-white px-3 py-1.5 font-bold"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>تواصل واتساب</span>
                    </a>
                  ) : null}
                  {t.approvalStatus !== 'approved' || !t.isPubliclyVisible ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void updateTeacherListing(t, {
                          approvalStatus: 'approved',
                          isPubliclyVisible: true,
                          listingStatus: 'PUBLISHED',
                          verified: true,
                          rejectionReason: null,
                          reviewNote: '',
                          reviewedAt: serverTimestamp(),
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 font-bold disabled:opacity-60"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>موافقة ونشر</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setRejectNote('يرجى استكمال النبذة وأسعار المجموعات');
                      setRejectTarget(t);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 px-3 py-1.5 font-bold disabled:opacity-60"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{t.listingStatus === 'PUBLISHED' ? 'إرجاع للتعديل' : 'رفض / طلب تعديل'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void updateTeacherListing(t, { featured: !t.featured })}
                    className="inline-flex items-center gap-1 rounded-xl border border-amber-400 text-amber-700 dark:text-amber-300 px-3 py-1.5 font-bold disabled:opacity-60"
                  >
                    <Star className="w-3.5 h-3.5" />
                    <span>{t.featured ? 'إلغاء التمييز' : 'تمييز'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void updateTeacherListing(t, { listingStatus: 'HIDDEN' })}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-[#1F2937] px-3 py-1.5 font-bold disabled:opacity-60"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>إخفاء</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}

      {tab === 'commissions' ? (
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-50 dark:bg-[#1B253A] text-slate-500">
              <tr>
                <th className="p-3">الطالب</th>
                <th className="p-3">المدرس / المجموعة</th>
                <th className="p-3">الحالة</th>
                <th className="p-3">سعر المدرس</th>
                <th className="p-3">عمولة المنصة</th>
                <th className="p-3">حالة العمولة</th>
                <th className="p-3">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1F2937]">
              {enrollments.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 font-bold">{r.studentName}</td>
                  <td className="p-3">
                    {r.teacherName} — {r.offeringTitle}
                  </td>
                  <td className="p-3">{ENROLLMENT_LABEL[r.status] || r.status}</td>
                  <td className="p-3">
                    {r.teacherPrice} {currencyLabel(r.currency)}
                  </td>
                  <td className="p-3 font-bold text-[#1D4ED8]">
                    {r.platformFee} {currencyLabel(r.currency)}
                  </td>
                  <td className="p-3">{COMMISSION_LABEL[r.commissionStatus] || r.commissionStatus}</td>
                  <td className="p-3">
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        disabled={busy || r.commissionStatus === 'COLLECTED'}
                        onClick={() => void setCommissionStatus(r.id, 'COLLECTED')}
                        className="rounded-lg bg-emerald-600 text-white px-2.5 py-1 font-bold disabled:opacity-40"
                      >
                        تحصيل
                      </button>
                      <button
                        type="button"
                        disabled={busy || r.commissionStatus === 'WAIVED'}
                        onClick={() => void setCommissionStatus(r.id, 'WAIVED')}
                        className="rounded-lg border border-slate-300 dark:border-[#1F2937] px-2.5 py-1 font-bold disabled:opacity-40"
                      >
                        إعفاء
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {enrollments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    لا توجد طلبات اشتراك مسجلة بعد.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'settings' ? (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-5 space-y-4 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="font-bold block mb-1">نوع عمولة المنصة</label>
              <select
                value={settings.feeType}
                onChange={(e) => setSettings({ ...settings, feeType: e.target.value as 'FIXED' | 'PERCENT' })}
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 outline-none"
              >
                <option value="PERCENT">نسبة مئوية من سعر اشتراك الطالب</option>
                <option value="FIXED">مبلغ ثابت لكل طالب</option>
              </select>
              {settings.feeType === 'PERCENT' ? (
                <div className="mt-2">
                  <label className="font-bold block mb-1">النسبة (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={settings.platformFeePercent}
                    onChange={(e) => setSettings({ ...settings, platformFeePercent: Number(e.target.value) })}
                    className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 outline-none"
                  />
                </div>
              ) : (
                <div className="mt-2">
                  <label className="font-bold block mb-1">المبلغ لكل طالب ({settings.currency})</label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={settings.platformFeePerStudent}
                    onChange={(e) => setSettings({ ...settings, platformFeePerStudent: Number(e.target.value) })}
                    className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 outline-none"
                  />
                </div>
              )}
            </div>
            <div>
              <label className="font-bold block mb-1">العملة</label>
              <select
                value={settings.currency}
                onChange={(e) => setSettings({ ...settings, currency: e.target.value as 'EGP' | 'SAR' | 'USD' })}
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 outline-none"
              >
                <option value="EGP">EGP (جنيه مصري)</option>
                <option value="SAR">SAR (ريال سعودي)</option>
                <option value="USD">USD</option>
              </select>
            </div>
            <div>
              <label className="font-bold block mb-1">طريقة احتساب العمولة</label>
              <select
                value={settings.feeMode}
                onChange={(e) => setSettings({ ...settings, feeMode: e.target.value as 'ADD_TO_PRICE' | 'DEDUCT_FROM_TEACHER' })}
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 outline-none"
              >
                <option value="ADD_TO_PRICE">تُضاف فوق سعر المدرس (يدفعها الطالب)</option>
                <option value="DEDUCT_FROM_TEACHER">تُخصم من سعر المدرس</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-bold block mb-1">رقم محفظة الاستلام (Vodafone Cash)</label>
              <input
                dir="ltr"
                value={settings.vodafoneCash}
                onChange={(e) => setSettings({ ...settings, vodafoneCash: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 outline-none"
              />
            </div>
            <div>
              <label className="font-bold block mb-1">حساب InstaPay</label>
              <input
                dir="ltr"
                value={settings.instapay}
                onChange={(e) => setSettings({ ...settings, instapay: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 outline-none"
              />
            </div>
          </div>

            <div>
              <label className="font-bold block mb-1">الحد الأقصى لمديونية عمولات الكاش (0 لإلغاء الحد)</label>
              <input
                type="number"
                min={0}
                value={settings.offlineCommissionLimit}
                onChange={(e) => setSettings({ ...settings, offlineCommissionLimit: Math.max(0, Number(e.target.value) || 0) })}
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 outline-none"
              />
            </div>
            <div>
              <label className="font-bold block mb-1">تعليمات الدفع اليدوي للطالب</label>
            <textarea
              rows={2}
              value={settings.manualPaymentInstructions}
              onChange={(e) => setSettings({ ...settings, manualPaymentInstructions: e.target.value })}
              className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 outline-none"
            />
          </div>

          <div className="rounded-xl border border-dashed border-[#1D4ED8]/50 bg-blue-50/40 dark:bg-blue-500/5 p-4 space-y-3">
            <div className="font-black text-[#1D4ED8]">بوابة الدفع الإلكتروني (جاهزة للربط)</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center gap-2 font-bold">
                <input
                  type="checkbox"
                  checked={settings.gatewayEnabled}
                  onChange={(e) => setSettings({ ...settings, gatewayEnabled: e.target.checked })}
                />
                <span>تفعيل الدفع الإلكتروني عند اكتمال ربط المفاتيح</span>
              </label>
              <select
                value={settings.gatewayProvider}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    gatewayProvider: e.target.value as 'NONE' | 'PAYMOB' | 'FAWRY' | 'KASHIER',
                  })
                }
                className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#1B253A] px-3 py-2 outline-none"
              >
                <option value="NONE">بدون بوابة (دفع يدوي فقط)</option>
                <option value="PAYMOB">Paymob (مجهّز للربط)</option>
                <option value="FAWRY">Fawry (مجهّز للربط)</option>
                <option value="KASHIER">Kashier (مجهّز للربط)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-5 py-2.5 font-bold disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>حفظ الإعدادات</span>
            </button>
          </div>
        </form>
      ) : null}

      {rejectTarget ? (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setRejectTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] shadow-2xl p-5 space-y-4 text-xs"
          >
            <h3 className="text-base font-black text-slate-900 dark:text-white">
              رفض نشر المدرس: {rejectTarget.displayName}
            </h3>
            <div>
              <label className="font-bold block mb-1 text-slate-700 dark:text-slate-300">
                سبب الرفض / التعديل المطلوب
              </label>
              <textarea
                rows={3}
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-[#1F2937]">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-xl border border-slate-300 dark:border-[#1F2937] px-4 py-2 font-bold"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const target = rejectTarget;
                  setRejectTarget(null);
                  void updateTeacherListing(target, {
                    approvalStatus: 'rejected',
                    isPubliclyVisible: false,
                    listingStatus: 'REJECTED',
                    rejectionReason: rejectNote.trim() || 'يرجى استكمال البيانات وإعادة إرسال الطلب',
                    reviewNote: rejectNote.trim(),
                    reviewedAt: serverTimestamp(),
                  });
                }}
                className="rounded-xl bg-red-600 hover:bg-red-700 text-white px-4 py-2 font-bold disabled:opacity-60"
              >
                تأكيد الرفض
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {payoutModal ? (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPayoutModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] shadow-2xl p-5 space-y-3 text-xs"
          >
            <h3 className="text-base font-black text-slate-900 dark:text-white">
              {payoutModal.action === 'PAID'
                ? `تأكيد تحويل ${payoutModal.row.amount} ${currencyLabel(payoutModal.row.currency)}`
                : 'رفض طلب سحب الأرباح'}
            </h3>
            <div className="text-slate-500">
              {payoutModal.row.teacherName} • {payoutModal.row.method} • <span dir="ltr">{payoutModal.row.destination}</span>
            </div>
            {payoutModal.action === 'PAID' ? (
              <div>
                <label className="font-bold block mb-1">رقم مرجع التحويل (اختياري)</label>
                <input
                  value={payoutRef}
                  onChange={(e) => setPayoutRef(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                />
              </div>
            ) : null}
            <div>
              <label className="font-bold block mb-1">ملاحظة للمدرس</label>
              <textarea
                rows={2}
                value={payoutNote}
                onChange={(e) => setPayoutNote(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-[#1F2937]">
              <button
                type="button"
                onClick={() => setPayoutModal(null)}
                className="rounded-xl border border-slate-300 dark:border-[#1F2937] px-4 py-2 font-bold"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleProcessPayout()}
                className={`rounded-xl px-4 py-2 text-white font-bold disabled:opacity-60 ${
                  payoutModal.action === 'PAID' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {busy ? 'جارٍ الحفظ...' : payoutModal.action === 'PAID' ? 'تأكيد التحويل' : 'تأكيد الرفض'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
