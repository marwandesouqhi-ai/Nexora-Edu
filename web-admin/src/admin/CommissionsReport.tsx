import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useQuery } from '@tanstack/react-query';
import { collection, getDocs, limit, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { Coins, Download } from 'lucide-react';
import { db } from '../lib/firebase';
import { exportXlsx } from '../lib/utils';
import { tsToDate } from '../lib/firestoreApi';
import { fmtNum, lastKeys, monthKeyOf, monthLabel } from './derive';
import { Empty, StatCard, cardCls, ghostBtn } from './ui';

const MAX_ROWS = 3000;

interface CommissionData {
  byMonth: Record<string, { fee: number; count: number }>;
  byTeacher: Map<string, number>;
  total: number;
  count: number;
  capped: boolean;
}

/** Platform commission report built on per-student `transactions` (the platform's fee model). */
export function CommissionsReport({ isDark, canExport }: { isDark: boolean; canExport: boolean }) {
  const keys = lastKeys(12);
  const q = useQuery({
    queryKey: ['reports', 'commissions', keys[0]],
    staleTime: 2 * 60 * 1000,
    queryFn: async (): Promise<CommissionData> => {
      const [y, m] = keys[0].split('-').map(Number);
      const start = new Date(y, m - 1, 1);
      const snap = await getDocs(
        query(collection(db, 'transactions'), where('paidAt', '>=', Timestamp.fromDate(start)), orderBy('paidAt', 'desc'), limit(MAX_ROWS))
      );
      const byMonth: CommissionData['byMonth'] = {};
      const byTeacher = new Map<string, number>();
      let total = 0;
      let count = 0;
      snap.docs.forEach((d) => {
        const t = d.data();
        if (t.status !== 'paid') return;
        const fee = Number(t.platformFee || 0);
        const when = tsToDate(t.paidAt);
        if (!when) return;
        const k = monthKeyOf(when);
        const cur = byMonth[k] ?? { fee: 0, count: 0 };
        byMonth[k] = { fee: cur.fee + fee, count: cur.count + 1 };
        const name = String(t.teacherName || 'غير معروف');
        byTeacher.set(name, (byTeacher.get(name) || 0) + fee);
        total += fee;
        count += 1;
      });
      return { byMonth, byTeacher, total, count, capped: snap.size >= MAX_ROWS };
    },
  });

  const data = q.data;
  const chart = keys.map((k) => ({ month: monthLabel(k), fee: data?.byMonth[k]?.fee ?? 0 }));
  const top = data ? [...data.byTeacher.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5) : [];
  const thisKey = keys[keys.length - 1];
  const prevKey = keys[keys.length - 2];
  const thisFee = data?.byMonth[thisKey]?.fee ?? 0;
  const prevFee = data?.byMonth[prevKey]?.fee ?? 0;
  const delta = prevFee > 0 ? ((thisFee - prevFee) / prevFee) * 100 : null;

  const exportMonthly = () =>
    exportXlsx(
      'nexora-monthly-commissions.xlsx',
      ['الشهر', 'عمولة المنصة', 'عدد العمليات'],
      keys.map((k) => [k, data?.byMonth[k]?.fee ?? 0, data?.byMonth[k]?.count ?? 0])
    );

  return (
    <section className="space-y-4" aria-label="تقارير العمولات">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-black text-slate-900 dark:text-white">عمولات المنصة (لكل طالب)</h2>
        {canExport && data ? (
          <button className={ghostBtn} onClick={exportMonthly}>
            <Download className="w-4 h-4 inline me-1.5" />
            العمولات شهريًا
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          title="عمولات آخر 12 شهرًا"
          value={q.isLoading ? '…' : data ? `${fmtNum(data.total)} ج.م` : '—'}
          icon={<Coins className="w-5 h-5" />}
          iconCls="bg-[var(--mint-soft)] text-[var(--mint)]"
          footer={data ? `عن ${fmtNum(data.count)} عملية مسددة${data.capped ? ` (أحدث ${fmtNum(MAX_ROWS)} معاملة فقط)` : ''}` : q.isError ? 'تعذر تحميل العمولات' : 'جارٍ التحميل...'}
        />
        <StatCard
          title="عمولات هذا الشهر"
          value={q.isLoading ? '…' : `${fmtNum(thisFee)} ج.م`}
          icon={<Coins className="w-5 h-5" />}
          iconCls="bg-[var(--accent-soft)] text-[var(--accent)]"
          footer={
            delta === null ? (
              'لا توجد عمولات في الشهر السابق للمقارنة'
            ) : (
              <span className={`font-bold tabular-nums ${delta >= 0 ? 'text-[var(--mint)]' : 'text-rose-500'}`}>
                {delta >= 0 ? '+' : ''}
                {delta.toFixed(1)}% عن الشهر السابق
              </span>
            )
          }
        />
        <StatCard
          title="متوسط العمولة للعملية"
          value={q.isLoading ? '…' : `${fmtNum(data && data.count ? data.total / data.count : 0)} ج.م`}
          icon={<Coins className="w-5 h-5" />}
          iconCls="bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-300"
        />
      </div>

      <div className={`${cardCls} p-5`}>
        <h3 className="font-black text-sm mb-3 text-slate-900 dark:text-white">العمولات الشهرية</h3>
        <div className="h-64" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart}>
              <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#243447' : '#E2E8F0'} />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }} />
              <YAxis tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: isDark ? '#131D27' : '#FFFFFF',
                  borderColor: isDark ? '#243447' : '#E2E8F0',
                  borderRadius: '12px',
                  color: isDark ? '#F8FAFC' : '#0F172A',
                  fontSize: '12px',
                }}
                formatter={(v) => [`${fmtNum(Number(v))} ج.م`, 'العمولة']}
              />
              <Bar dataKey="fee" fill="#10B981" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className={`${cardCls} p-5`}>
        <h3 className="font-black text-sm mb-3 text-slate-900 dark:text-white">أعلى المدرسين عمولةً</h3>
        {top.length === 0 ? (
          <Empty>{q.isLoading ? 'جارٍ التحميل...' : 'لا توجد عمولات مسددة بعد.'}</Empty>
        ) : (
          <ul className="space-y-2 text-xs">
            {top.map(([name, fee]) => (
              <li key={name} className="flex items-center justify-between">
                <span className="font-bold text-slate-900 dark:text-white">{name}</span>
                <span className="tabular-nums">{fmtNum(fee)} ج.م</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
