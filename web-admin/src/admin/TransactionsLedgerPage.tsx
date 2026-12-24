import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  count,
  getAggregateFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  sum,
  Timestamp,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { CheckCircle2, Loader2, ReceiptText, Search, XCircle } from 'lucide-react';
import { db } from '../lib/firebase';
import { cairoDateKey, cairoInstant } from '../lib/utils';
import type { PageProps } from './pageTypes';

interface LedgerTransaction {
  id: string;
  transactionId: string;
  enrollmentId: string;
  studentId?: string | null;
  studentName: string;
  teacherId?: string | null;
  teacherName: string;
  groupId: string;
  subscriptionAmount: number;
  gatewayFee: number;
  totalPaid: number;
  platformFee: number;
  teacherNetAmount: number;
  gatewayName: 'EasyKash' | 'Kashier' | string;
  referenceId: string;
  status: 'paid' | 'failed' | string;
  payoutStatus: 'unpaid' | 'settled' | string;
  paidAt?: Timestamp | Date | null;
}

function toDate(v: unknown): Date | null {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'object' && v !== null && 'toDate' in v && typeof (v as { toDate: () => Date }).toDate === 'function') {
    const d = (v as { toDate: () => Date }).toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(v as string | number);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDateTime(v: unknown): string {
  const d = toDate(v);
  if (!d) return '—';
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(d);
}

const PAGE_SIZE = 25;
const SCAN_LIMIT = 2000;

/** The instants a Cairo day starts and ends. */
function dayRange(dateKey: string): QueryConstraint[] {
  if (!dateKey) return [];
  const next = cairoDateKey(new Date(Date.parse(`${dateKey}T12:00:00Z`) + 86_400_000));
  return [where('paidAt', '>=', Timestamp.fromDate(cairoInstant(dateKey))), where('paidAt', '<', Timestamp.fromDate(cairoInstant(next)))];
}

interface Totals {
  gross: number;
  fees: number;
  platform: number;
  teacherNet: number;
  paidCount: number;
  /** More payments than one scan reads: the numbers are a minimum. */
  capped?: boolean;
}

/** Totals of every paid transaction under the filters, not of the rows on screen. The server adds them up (about one read). */
async function fetchTotals(teacherId: string, gateway: string, dateKey: string): Promise<Totals> {
  const col = collection(db, 'transactions');
  const range = dateKey ? dayRange(dateKey) : [where('paidAt', '>=', Timestamp.fromMillis(0))];
  try {
    const agg = await getAggregateFromServer(
      query(
        col,
        where('status', '==', 'paid'),
        ...(teacherId === 'ALL' ? [] : [where('teacherId', '==', teacherId)]),
        ...(gateway === 'ALL' ? [] : [where('gatewayName', '==', gateway)]),
        ...range
      ),
      { gross: sum('totalPaid'), fees: sum('gatewayFee'), platform: sum('platformFee'), teacherNet: sum('teacherNetAmount'), paidCount: count() }
    );
    return agg.data();
  } catch {
    // the composite index is not ready yet: add the rows up here
    const snap = await getDocs(query(col, ...range, orderBy('paidAt', 'desc'), limit(SCAN_LIMIT)));
    const acc: Totals = { gross: 0, fees: 0, platform: 0, teacherNet: 0, paidCount: 0, capped: snap.size === SCAN_LIMIT };
    snap.docs.forEach((d) => {
      const r = d.data() as LedgerTransaction;
      if (r.status !== 'paid' || (teacherId !== 'ALL' && r.teacherId !== teacherId) || (gateway !== 'ALL' && r.gatewayName !== gateway)) return;
      acc.gross += Number(r.totalPaid || 0);
      acc.fees += Number(r.gatewayFee || 0);
      acc.platform += Number(r.platformFee || 0);
      acc.teacherNet += Number(r.teacherNetAmount || 0);
      acc.paidCount += 1;
    });
    return acc;
  }
}

const money = (n: number) => String(Math.round(n * 100) / 100);

export function TransactionsLedgerPage({ search: globalSearch }: PageProps) {
  const [rows, setRows] = useState<LedgerTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot | null>(null);
  const [err, setErr] = useState('');
  const [localSearch, setLocalSearch] = useState('');
  const [teacherFilter, setTeacherFilter] = useState('ALL');
  const [gatewayFilter, setGatewayFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErr('');
    const q = query(collection(db, 'transactions'), ...dayRange(dateFilter), orderBy('paidAt', 'desc'), limit(PAGE_SIZE));
    getDocs(q)
      .then((snap) => {
        if (!active) return;
        setRows(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerTransaction, 'id'>) })));
        setLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
        setHasMore(snap.docs.length === PAGE_SIZE);
      })
      .catch(() => {
        if (active) setErr('تعذر تحميل سجل المعاملات المالية. تأكد من صلاحية إدارة الفواتير.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dateFilter]);

  const [totals, setTotals] = useState<Totals | null>(null);
  const [totalsFailed, setTotalsFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setTotals(null);
    setTotalsFailed(false);
    fetchTotals(teacherFilter, gatewayFilter, dateFilter).then(
      (t) => active && setTotals(t),
      () => active && setTotalsFailed(true)
    );
    return () => {
      active = false;
    };
  }, [teacherFilter, gatewayFilter, dateFilter]);
  const show = (value: (t: Totals) => string | number) => (totalsFailed ? '—' : totals ? value(totals) : '…');

  async function handleLoadMore() {
    if (!lastDoc || loadingMore) return;
    setLoadingMore(true);
    try {
      const q = query(
        collection(db, 'transactions'),
        ...dayRange(dateFilter),
        orderBy('paidAt', 'desc'),
        startAfter(lastDoc),
        limit(PAGE_SIZE)
      );
      const snap = await getDocs(q);
      const next = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerTransaction, 'id'>) }));
      setRows((prev) => [...prev, ...next]);
      setLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
      setHasMore(snap.docs.length === PAGE_SIZE);
    } catch {
      setErr('تعذر تحميل المزيد من المعاملات حالياً.');
    } finally {
      setLoadingMore(false);
    }
  }

  const teachers = useMemo(() => {
    const m = new Map<string, string>();
    rows.forEach((r) => {
      if (r.teacherId) m.set(r.teacherId, r.teacherName || 'بدون اسم');
    });
    return Array.from(m).sort((a, b) => a[1].localeCompare(b[1], 'ar'));
  }, [rows]);

  const filtered = useMemo(() => {
    const q = (localSearch || globalSearch || '').trim().toLowerCase();
    return rows.filter((r) => {
      if (teacherFilter !== 'ALL' && r.teacherId !== teacherFilter) return false;
      if (gatewayFilter !== 'ALL' && r.gatewayName !== gatewayFilter) return false;
      if (!q) return true;
      return (
        (r.studentName || '').toLowerCase().includes(q) ||
        (r.teacherName || '').toLowerCase().includes(q) ||
        (r.referenceId || '').toLowerCase().includes(q) ||
        (r.groupId || '').toLowerCase().includes(q)
      );
    });
  }, [rows, localSearch, globalSearch, teacherFilter, gatewayFilter]);

  return (
    <div className="space-y-5" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <ReceiptText className="w-5 h-5 text-[#1D4ED8] dark:text-[#3B82F6]" />
            <span>سجل المعاملات والاشتراكات</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            سجل مالي ثابت (Immutable) لجميع عمليات الدفع الإلكتروني عبر EasyKash و Kashier مرتب من الأحدث للأقدم
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">عمليات مدفوعة</div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">{show((t) => t.paidCount)}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">إجمالي المحصّل</div>
          <div className="text-2xl font-black text-[#1D4ED8] dark:text-[#3B82F6] mt-1">{show((t) => `${money(t.gross)} ج.م`)}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">رسوم البوابة / عمولة المنصة</div>
          <div className="text-xl font-black text-[#D97706] dark:text-[#FBBF24] mt-1">
            {show((t) => `${money(t.fees)} / ${money(t.platform)} ج.م`)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">صافي مستحقات المدرسين</div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">{show((t) => `${money(t.teacherNet)} ج.م`)}</div>
        </div>
      </div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400" role={totalsFailed ? 'alert' : undefined}>
        {totalsFailed
          ? 'تعذر حساب الإجماليات. حدّث الصفحة وحاول تاني.'
          : `الإجماليات لكل المعاملات حسب المدرس والبوابة والتاريخ (بتوقيت القاهرة)، مش للصفوف المعروضة بس. البحث بالاسم مش بيغيرها.${totals?.capped ? ` محسوبة على أحدث ${SCAN_LIMIT} معاملة.` : ''}`}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            placeholder="بحث باسم الطالب، المدرس، أو رقم المرجع referenceId..."
            className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0B1120] pr-9 pl-3 py-2 text-xs text-slate-900 dark:text-white"
          />
        </div>
        <select
          value={teacherFilter}
          onChange={(e) => setTeacherFilter(e.target.value)}
          className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100"
        >
          <option value="ALL">كل المدرسين</option>
          {teachers.map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </select>
        <select
          value={gatewayFilter}
          onChange={(e) => setGatewayFilter(e.target.value)}
          className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100"
        >
          <option value="ALL">كل البوابات</option>
          <option value="Kashier">Kashier</option>
          <option value="EasyKash">EasyKash</option>
        </select>
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100"
        />
        {dateFilter ? (
          <button
            type="button"
            onClick={() => setDateFilter('')}
            className="text-xs font-bold text-red-600 hover:underline px-2"
          >
            مسح التاريخ
          </button>
        ) : null}
      </div>

      {err ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-bold text-red-700 dark:text-red-300">
          {err}
        </div>
      ) : null}

      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#1D4ED8] dark:text-[#3B82F6]" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-[#1F2937] p-10 text-center text-xs text-slate-500 dark:text-slate-400">
          لا توجد معاملات مطابقة لخيارات البحث الحالية.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0F172A]">
          <table className="w-full text-xs text-right whitespace-nowrap">
            <thead className="bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F2937]">
              <tr>
                <th className="py-3 px-3 font-bold">التاريخ والساعة</th>
                <th className="py-3 px-3 font-bold">الطالب</th>
                <th className="py-3 px-3 font-bold">المدرس</th>
                <th className="py-3 px-3 font-bold">المجموعة</th>
                <th className="py-3 px-3 font-bold">الاشتراك</th>
                <th className="py-3 px-3 font-bold">رسوم البوابة</th>
                <th className="py-3 px-3 font-bold">الإجمالي</th>
                <th className="py-3 px-3 font-bold">العمولة / صافي المدرس</th>
                <th className="py-3 px-3 font-bold">البوابة</th>
                <th className="py-3 px-3 font-bold">الرقم المرجعي</th>
                <th className="py-3 px-3 font-bold">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1F2937]">
              {filtered.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-[#1B253A]/40">
                  <td className="py-3 px-3 text-slate-600 dark:text-slate-300">{formatDateTime(r.paidAt)}</td>
                  <td className="py-3 px-3 font-bold text-slate-900 dark:text-white">{r.studentName}</td>
                  <td className="py-3 px-3 text-slate-700 dark:text-slate-200">{r.teacherName}</td>
                  <td className="py-3 px-3 text-slate-500 dark:text-slate-400" title={r.groupId}>
                    {/^[a-z0-9_-]+$/i.test(r.groupId || '') ? '—' : r.groupId}
                  </td>
                  <td className="py-3 px-3 font-bold">{Number(r.subscriptionAmount || 0)} ج.م</td>
                  <td className="py-3 px-3 text-[#D97706] dark:text-[#FBBF24] font-bold">{Number(r.gatewayFee || 0)} ج.م</td>
                  <td className="py-3 px-3 font-black text-[#1D4ED8] dark:text-[#3B82F6]">{Number(r.totalPaid || 0)} ج.م</td>
                  <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                    {Number(r.platformFee || 0)} / <span className="font-bold text-emerald-600 dark:text-emerald-400">{Number(r.teacherNetAmount || 0)}</span>
                  </td>
                  <td className="py-3 px-3 font-bold">{r.gatewayName}</td>
                  <td className="py-3 px-3 font-mono text-[11px]" dir="ltr">{r.referenceId}</td>
                  <td className="py-3 px-3">
                    {r.status === 'paid' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>مدفوع</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 text-red-700 dark:text-red-300 px-2 py-0.5 text-[10px] font-bold">
                        <XCircle className="w-3 h-3" />
                        <span>فشل</span>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hasMore && !loading ? (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void handleLoadMore()}
            className="inline-flex items-center gap-2 rounded-xl border border-[#1D4ED8]/40 text-[#1D4ED8] dark:text-[#60A5FA] hover:bg-[#1D4ED8]/10 px-5 py-2 text-xs font-bold transition disabled:opacity-60"
          >
            {loadingMore ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            <span>تحميل المزيد ({PAGE_SIZE} معاملة)</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
