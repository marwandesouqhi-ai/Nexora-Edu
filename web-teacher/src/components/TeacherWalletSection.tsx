import { useEffect, useState } from 'react';
import { DialogGuard } from './DialogGuard';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  Timestamp,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  ArrowDownLeft,
  BadgeDollarSign,
  CheckCircle2,
  Clock3,
  Loader2,
  MinusCircle,
  Wallet,
  X,
} from 'lucide-react';
import { db, functions } from '../lib/firebase';
import { formatDateTimeAr } from '../lib/hostedPaymentsApi';
import { STUDENT_ORIGIN } from '../lib/hosts';

interface WalletDoc {
  grossRevenue?: number;
  totalPlatformFee?: number;
  walletBalance?: number;
  totalPaidOut?: number;
  paidStudentsCount?: number;
}

interface LedgerRow {
  id: string;
  studentName: string;
  groupId?: string;
  subscriptionAmount: number;
  platformFee: number;
  teacherNetAmount: number;
  paidAt?: unknown;
  payoutStatus?: 'unpaid' | 'requested' | 'settled' | string;
}

type DatePreset = 'ALL' | 'TODAY' | 'WEEK' | 'MONTH' | 'CUSTOM';

const PAGE_SIZE = 25;

function getRangeBounds(preset: DatePreset, fromStr: string, toStr: string): { from?: Date; to?: Date } {
  const now = new Date();
  if (preset === 'TODAY') {
    const f = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
    return { from: f, to: now };
  }
  if (preset === 'WEEK') {
    const f = new Date(now.getTime() - 7 * 86_400_000);
    return { from: f, to: now };
  }
  if (preset === 'MONTH') {
    const f = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
    return { from: f, to: now };
  }
  if (preset === 'CUSTOM') {
    const from = fromStr ? new Date(`${fromStr}T00:00:00`) : undefined;
    const to = toStr ? new Date(`${toStr}T23:59:59`) : undefined;
    return { from, to };
  }
  return {};
}

function payoutBadge(status?: string) {
  if (status === 'settled') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 text-[10px] font-bold">
        <CheckCircle2 className="w-3 h-3" />
        <span>تم التحويل</span>
      </span>
    );
  }
  if (status === 'requested') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2.5 py-0.5 text-[10px] font-bold">
        <Clock3 className="w-3 h-3" />
        <span>قيد التسوية</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#1D4ED8]/15 text-[#1D4ED8] dark:text-[#60A5FA] px-2.5 py-0.5 text-[10px] font-bold">
      <Wallet className="w-3 h-3" />
      <span>في المحفظة</span>
    </span>
  );
}

export function TeacherWalletSection({ teacherId }: { teacherId: string }) {
  const [wallet, setWallet] = useState<WalletDoc>({
    grossRevenue: 0,
    totalPlatformFee: 0,
    walletBalance: 0,
    totalPaidOut: 0,
    paidStudentsCount: 0,
  });
  const [platformFee, setPlatformFee] = useState(0);
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot | null>(null);
  const [preset, setPreset] = useState<DatePreset>('ALL');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  // Payout modal
  const [modalOpen, setModalOpen] = useState(false);
  const [method, setMethod] = useState<'INSTAPAY' | 'WALLET' | 'BANK_TRANSFER'>('INSTAPAY');
  const [destination, setDestination] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function loadWalletSummary() {
    try {
      // Single atomic counter read + settings read
      const [snap, sSnap] = await Promise.all([
        getDoc(doc(db, 'teacher_wallets', teacherId)),
        getDoc(doc(db, 'platform_settings', 'marketplace')).catch(() => null),
      ]);
      if (snap.exists()) {
        setWallet(snap.data() as WalletDoc);
      }
      if (sSnap?.exists()) {
        const feeVal = Number(sSnap.data()?.platformFeePerStudent ?? sSnap.data()?.feeAmount ?? 0);
        if (Number.isFinite(feeVal) && feeVal >= 0) setPlatformFee(feeVal);
      }
    } catch {
      // Keep default zeros if wallet doc doesn't exist yet
    }
  }

  function buildQuery(cursor: QueryDocumentSnapshot | null) {
    const constraints = [
      where('teacherId', '==', teacherId),
      where('status', '==', 'paid'),
    ];
    const { from, to } = getRangeBounds(preset, customFrom, customTo);
    if (from) constraints.push(where('paidAt', '>=', Timestamp.fromDate(from)));
    if (to) constraints.push(where('paidAt', '<=', Timestamp.fromDate(to)));

    const parts = [...constraints, orderBy('paidAt', 'desc')];
    if (cursor) {
      return query(collection(db, 'transactions'), ...parts, startAfter(cursor), limit(PAGE_SIZE));
    }
    return query(collection(db, 'transactions'), ...parts, limit(PAGE_SIZE));
  }

  async function loadLedger(reset = true) {
    if (reset) setLoading(true);
    else setLoadingMore(true);
    try {
      const q = buildQuery(reset ? null : lastDoc);
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerRow, 'id'>) }));
      setRows((prev) => (reset ? list : [...prev, ...list]));
      setLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
      setHasMore(snap.docs.length === PAGE_SIZE);
    } catch {
      if (reset) setRows([]);
      setHasMore(false);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    void loadWalletSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teacherId]);

  useEffect(() => {
    void loadLedger(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teacherId, preset, customFrom, customTo]);

  async function handleRequestPayout(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setToast(null);
    try {
      const fn = httpsCallable<
        { method: string; destination: string; note: string },
        { ok: boolean; amount: number; payoutId: string }
      >(functions, 'requestWalletPayout');
      const res = await fn({ method, destination, note });
      setModalOpen(false);
      setDestination('');
      setNote('');
      setToast({
        ok: true,
        text: `تم إرسال طلب تسوية الأرباح بقيمة ${res.data.amount} ج.م لإدارة المنصة بنجاح`,
      });
      await Promise.all([loadWalletSummary(), loadLedger(true)]);
    } catch (err) {
      setToast({
        ok: false,
        text: err instanceof Error ? err.message : 'تعذر إرسال طلب التسوية حالياً',
      });
    } finally {
      setSubmitting(false);
    }
  }

  const gross = Number(wallet.grossRevenue || 0);
  const fee = Number(wallet.totalPlatformFee || 0);
  const net = Number(wallet.walletBalance || 0);
  const paidCount = Number(wallet.paidStudentsCount || 0);

  if (loading) {
    return (
      <div className="space-y-5" dir="rtl" aria-busy="true">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0F172A] p-4 space-y-2.5">
              <div className="h-3.5 w-28 rounded bg-slate-200 dark:bg-slate-800/70 animate-pulse" />
              <div className="h-7 w-24 rounded bg-slate-200 dark:bg-slate-800/70 animate-pulse" />
              <div className="h-3 w-36 rounded bg-slate-200 dark:bg-slate-800/70 animate-pulse" />
            </div>
          ))}
        </div>
        <div className="h-16 rounded-2xl bg-slate-200/70 dark:bg-slate-800/50 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5" dir="rtl">
      {toast ? (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-bold border ${
            toast.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
          }`}
        >
          {toast.text}
        </div>
      ) : null}

      {/* 1. Atomic KPI Cards (single Firestore read) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0F172A] p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <BadgeDollarSign className="w-4 h-4 text-[#1D4ED8] dark:text-[#3B82F6]" />
            <span>إجمالي المبيعات</span>
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white">{gross} ج.م</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">من {paidCount} طالب دافع</div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0F172A] p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <MinusCircle className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24]" />
            <span>{platformFee > 0 ? `خصم المنصة (${platformFee} ج.م / طالب)` : 'خصم المنصة'}</span>
          </div>
          <div className="text-2xl font-black text-[#D97706] dark:text-[#FBBF24]">- {fee} ج.م</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">{platformFee > 0 ? 'عمولة ثابتة لكل اشتراك مدفوع' : 'من غير عمولة على الاشتراكات الجديدة'}</div>
        </div>

        <div className="rounded-2xl border border-[#1D4ED8]/30 bg-gradient-to-l from-[#1D4ED8]/10 to-white dark:from-[#1D4ED8]/20 dark:to-[#0F172A] p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 font-bold">
            <Wallet className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA]" />
            <span>صافي الرصيد المتاح للسحب</span>
          </div>
          <div className="text-2xl font-black text-[#1D4ED8] dark:text-[#60A5FA]">{net} ج.م</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            تم تحويله سابقاً: {Number(wallet.totalPaidOut || 0)} ج.م
          </div>
        </div>
      </div>

      {/* 4. Payout Action Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0F172A] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-black text-sm text-slate-900 dark:text-white">تسوية الرصيد وتحويل الأرباح</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            صافي المبلغ المتاح للتحويل الفوري: <strong className="text-[#1D4ED8] dark:text-[#60A5FA]">{net} ج.م</strong>
          </div>
        </div>
        <button
          type="button"
          disabled={net <= 0}
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white px-4 py-2.5 text-xs font-bold transition"
        >
          <ArrowDownLeft className="w-4 h-4" />
          <span>طلب تسوية الأرباح</span>
        </button>
      </div>

      {/* Public policy pages live on the main domain only */}
      <nav aria-label="سياسات المنصة" className="flex flex-wrap gap-x-5 gap-y-1 px-1 text-xs font-bold">
        {[
          { path: '/pricing', label: 'الأسعار ورسوم المنصة' },
          { path: '/terms', label: 'الشروط والأحكام' },
          { path: '/refund', label: 'سياسة الاسترجاع' },
        ].map((l) => (
          <a
            key={l.path}
            href={`${STUDENT_ORIGIN}${l.path}`}
            target="_blank"
            rel="noopener noreferrer"
            className="py-1.5 text-[#1D4ED8] dark:text-[#60A5FA] hover:underline"
          >
            {l.label}
          </a>
        ))}
      </nav>

      {/* 3. Date Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'ALL', label: 'الكل' },
            { id: 'TODAY', label: 'اليوم' },
            { id: 'WEEK', label: 'هذا الأسبوع' },
            { id: 'MONTH', label: 'هذا الشهر' },
            { id: 'CUSTOM', label: 'تاريخ محدد' },
          ] as Array<{ id: DatePreset; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setPreset(item.id)}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-bold border transition ${
              preset === item.id
                ? 'bg-[#1D4ED8] text-white border-transparent'
                : 'bg-white dark:bg-[#0F172A] border-slate-200 dark:border-[#1F2937] text-slate-600 dark:text-slate-300'
            }`}
          >
            {item.label}
          </button>
        ))}

        {preset === 'CUSTOM' ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0B1120] px-3 py-1.5"
            />
            <span className="text-slate-500 dark:text-slate-400">إلى</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0B1120] px-3 py-1.5"
            />
          </div>
        ) : null}
      </div>

      {/* 2. Student Ledger Table */}
      {loading ? (
        <div className="py-10 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#1D4ED8]" />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-[#1F2937] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          لا توجد حركات مالية في الفترة المحددة بعد.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0F172A]">
          <table className="w-full text-xs text-right whitespace-nowrap">
            <thead className="bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F2937]">
              <tr>
                <th className="py-3 px-4 font-bold">اسم الطالب</th>
                <th className="py-3 px-4 font-bold">الاشتراك الأصلي</th>
                <th className="py-3 px-4 font-bold">عمولة المنصة</th>
                <th className="py-3 px-4 font-bold">صافي نصيب المدرس</th>
                <th className="py-3 px-4 font-bold">تاريخ الدفع</th>
                <th className="py-3 px-4 font-bold">حالة التسديد</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1F2937]">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-[#1B253A]/40">
                  <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">{r.studentName}</td>
                  <td className="py-3 px-4 font-bold">{Number(r.subscriptionAmount || 0)} ج.م</td>
                  <td className="py-3 px-4 font-bold text-[#D97706] dark:text-[#FBBF24]">
                    - {Number(r.platformFee ?? platformFee)} ج.م
                  </td>
                  <td className="py-3 px-4 font-black text-emerald-600 dark:text-emerald-400">
                    {Number(r.teacherNetAmount || 0)} ج.م
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{formatDateTimeAr(r.paidAt)}</td>
                  <td className="py-3 px-4">{payoutBadge(r.payoutStatus)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hasMore && !loading ? (
        <div className="flex justify-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadLedger(false)}
            className="inline-flex items-center gap-2 rounded-xl border border-[#1D4ED8]/40 text-[#1D4ED8] dark:text-[#60A5FA] hover:bg-[#1D4ED8]/10 px-5 py-2 text-xs font-bold"
          >
            {loadingMore ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            <span>تحميل المزيد ({PAGE_SIZE} حركة)</span>
          </button>
        </div>
      ) : null}

      {/* Request Payout Modal */}
      {modalOpen ? (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleRequestPayout}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] shadow-2xl p-5 space-y-3 text-xs"
          >
            <DialogGuard onClose={() => setModalOpen(false)} />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900 dark:text-white">طلب تسوية الأرباح</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-[#1B253A]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] p-3 text-xs">
              المبلغ المطلوب تسويته: <strong className="text-[#1D4ED8] dark:text-[#60A5FA]">{net} ج.م</strong>
            </div>
            <div>
              <label className="font-bold block mb-1">طريقة الاستلام</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as 'INSTAPAY' | 'WALLET' | 'BANK_TRANSFER')}
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2"
              >
                <option value="INSTAPAY">InstaPay</option>
                <option value="WALLET">محفظة إلكترونية (Vodafone Cash وغيرها)</option>
                <option value="BANK_TRANSFER">تحويل بنكي</option>
              </select>
            </div>
            <div>
              <label className="font-bold block mb-1">حساب InstaPay / رقم المحفظة / رقم الحساب *</label>
              <input
                required
                dir="ltr"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="name@instapay أو 010..."
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2"
              />
            </div>
            <div>
              <label className="font-bold block mb-1">ملاحظة إضافية (اختياري)</label>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl border border-slate-300 dark:border-[#1F2937] px-4 py-2 font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-4 py-2 font-bold disabled:opacity-60"
              >
                {submitting ? 'جارٍ الإرسال...' : 'تأكيد طلب التسوية'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
