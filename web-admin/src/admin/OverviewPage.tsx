import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useQuery } from '@tanstack/react-query';
import { collection, getDocs, limit, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { Coins, Download, LifeBuoy, TrendingUp, UserCheck, Users } from 'lucide-react';
import { db } from '../lib/firebase';
import { exportXlsx } from '../lib/utils';
import { tsToDate } from '../lib/firestoreApi';
import { fmtDate, fmtNum, lastKeys, monthKeyOf, monthLabel, paymentDate, planState, revenueByMonth } from './derive';
import { METHOD_LABEL } from './modals';
import type { PageProps } from './pageTypes';
import { exportTeachersXlsx } from './TeachersPage';
import { Badge, Empty, StatCard, cardCls, ghostBtn, primaryBtn } from './ui';

export function exportPaymentsXlsx(payments: PageProps['data']['payments']) {
  exportXlsx(
    `nexora-platform-revenue-${monthKeyOf(new Date())}.xlsx`,
    ['رقم الفاتورة', 'التاريخ', 'المدرس', 'الباقة', 'المبلغ', 'طريقة الدفع', 'بداية الاشتراك', 'نهاية الاشتراك'],
    payments.map((p) => [
      p.invoiceNo,
      fmtDate(paymentDate(p)),
      p.teacherName,
      p.planName,
      p.amount,
      METHOD_LABEL[p.method] ?? p.method,
      fmtDate(tsToDate(p.periodStart)),
      fmtDate(tsToDate(p.periodEnd)),
    ])
  );
}

export function OverviewPage({ data, isDark, go, openPayment, openInvoice, inspect, canExport }: PageProps) {
  const { workspaces, payments, tickets, overview, studentCounts, teacherContacts } = data;

  // Per-student commissions collected this month (the platform's per-student fee model).
  const commissionsQ = useQuery({
    queryKey: ['overview', 'commissions', monthKeyOf(new Date())],
    staleTime: 2 * 60 * 1000,
    queryFn: async () => {
      const start = new Date();
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      const snap = await getDocs(
        query(collection(db, 'transactions'), where('paidAt', '>=', Timestamp.fromDate(start)), orderBy('paidAt', 'desc'), limit(1000))
      );
      let total = 0;
      let count = 0;
      snap.docs.forEach((d) => {
        const t = d.data();
        if (t.status === 'paid') {
          total += Number(t.platformFee || 0);
          count += 1;
        }
      });
      return { total, count, capped: snap.size >= 1000 };
    },
  });
  const keys = lastKeys(6);
  const platformByMonth = revenueByMonth(payments);
  const thisKey = keys[keys.length - 1];
  const prevKey = keys[keys.length - 2];
  const thisRev = platformByMonth[thisKey] || 0;
  const prevRev = platformByMonth[prevKey] || 0;
  const delta = prevRev > 0 ? ((thisRev - prevRev) / prevRev) * 100 : null;

  const states = workspaces.map((w) => ({ w, s: planState(w) }));
  const activeSubscribed = states.filter((x) => x.s.tone === 'ok' || x.s.tone === 'warn');
  const byPlan = new Map<string, number>();
  activeSubscribed.forEach(({ w }) => byPlan.set(w.planName ?? '—', (byPlan.get(w.planName ?? '—') || 0) + 1));
  const openTickets = tickets.filter((t) => t.status !== 'RESOLVED').length;

  const chart = keys.map((k) => ({
    month: monthLabel(k),
    platform: platformByMonth[k] || 0,
    students: overview?.studentCollectedByMonth[k] || 0,
  }));

  const recentTeachers = [...workspaces]
    .sort((a, b) => (tsToDate(b.createdAt)?.getTime() ?? 0) - (tsToDate(a.createdAt)?.getTime() ?? 0))
    .slice(0, 5);

  const primaryStroke = isDark ? '#3B82F6' : '#1D4ED8';
  const secondaryStroke = isDark ? '#D4D4D8' : '#52525B';
  const gridStroke = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(24,24,27,0.06)';
  const tickStyle = { fontSize: 11, fill: isDark ? '#CBD5E1' : '#5C5C62' };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-main)]">
            لوحة تحكم مالك النظام
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1 tabular-nums">
            {monthLabel(thisKey)} {thisKey.split('-')[0]}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canExport ? (
            <>
              <button
                className={ghostBtn}
                disabled={workspaces.length === 0}
                onClick={() => exportTeachersXlsx(workspaces, teacherContacts, studentCounts)}
              >
                <Download className="w-4 h-4 inline me-1.5" />
                تصدير شيت المدرسين
              </button>
              <button className={primaryBtn} onClick={() => exportPaymentsXlsx(payments)}>
                <Download className="w-4 h-4" />
                <span>تصدير تقرير الأرباح</span>
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* 4 Glass KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <StatCard
          title="عمولات هذا الشهر"
          value={commissionsQ.isLoading ? '…' : commissionsQ.data ? `${fmtNum(commissionsQ.data.total)} ج.م` : '—'}
          icon={<Coins className="w-5 h-5" />}
          iconCls="bg-[var(--mint-soft)] text-[var(--mint)]"
          footer={
            commissionsQ.data
              ? `عن ${fmtNum(commissionsQ.data.count)} طالب مسدد${commissionsQ.data.capped ? ' (أول 1000 معاملة)' : ''}`
              : commissionsQ.isError
                ? 'تعذر تحميل العمولات'
                : 'جارٍ التحميل...'
          }
        />
        <StatCard
          title="إيرادات الباقات هذا الشهر"
          value={`${fmtNum(thisRev)} ج.م`}
          icon={<TrendingUp className="w-5 h-5" />}
          iconCls="bg-[var(--accent-soft)] text-[var(--accent)]"
          footer={
            delta === null ? (
              'لا توجد مدفوعات في الشهر السابق للمقارنة'
            ) : (
              <span className={`font-bold tabular-nums ${delta >= 0 ? 'text-[var(--mint)]' : 'text-rose-500'}`}>
                {delta >= 0 ? '+' : ''}
                {delta.toFixed(1)}% عن الشهر السابق
              </span>
            )
          }
        />
        <StatCard
          title="إجمالي الطلاب بالمنصة"
          value={`${fmtNum(overview?.totalStudents ?? 0)} طالب`}
          icon={<Users className="w-5 h-5" />}
          iconCls="bg-[var(--mint-soft)] text-[var(--mint)]"
          footer={`عبر ${fmtNum(workspaces.filter((w) => w.ownerUid).length)} مساحة مفعّلة`}
        />
        <StatCard
          title="المدرسين والسناتر"
          value={`${fmtNum(activeSubscribed.length)} مشترك`}
          icon={<UserCheck className="w-5 h-5" />}
          iconCls="bg-[var(--accent-soft)] text-[var(--accent)]"
          footer={
            byPlan.size === 0 ? (
              `من إجمالي ${fmtNum(workspaces.length)} مساحة`
            ) : (
              <div className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                {[...byPlan.entries()].map(([name, n]) => (
                  <span key={name}>
                    {fmtNum(n)} {name}
                  </span>
                ))}
              </div>
            )
          }
        />
        <StatCard
          title="تذاكر الدعم المفتوحة"
          value={fmtNum(openTickets)}
          icon={<LifeBuoy className="w-5 h-5" />}
          iconCls="bg-rose-500/12 text-rose-500 dark:text-rose-300"
          footer={`من إجمالي ${fmtNum(tickets.length)} تذكرة`}
        />
      </div>

      {/* Dual Area Chart: نمو الإيرادات الشهرية */}
      <div className={`${cardCls} p-5 sm:p-6`}>
        <h2 className="font-bold text-base text-[var(--text-main)] mb-4">نمو الإيرادات الشهرية</h2>
        <div className="h-72" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chart} margin={{ top: 8, right: 10, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="gp-coral" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={primaryStroke} stopOpacity={isDark ? 0.22 : 0.18} />
                  <stop offset="100%" stopColor={primaryStroke} stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gp-neutral" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={secondaryStroke} stopOpacity={0.10} />
                  <stop offset="100%" stopColor={secondaryStroke} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
              <XAxis dataKey="month" tick={tickStyle} axisLine={false} tickLine={false} />
              <YAxis tick={tickStyle} axisLine={false} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: isDark ? 'rgba(28,25,25,0.92)' : 'rgba(255,255,255,0.95)',
                  borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(24,24,27,0.10)',
                  borderRadius: '16px',
                  color: isDark ? '#F4F4F5' : '#18181B',
                  fontSize: '12px',
                  direction: 'rtl',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Area
                type="monotone"
                dataKey="platform"
                name="إيرادات المنصة"
                stroke={primaryStroke}
                fill="url(#gp-coral)"
                strokeWidth={2.5}
              />
              <Area
                type="monotone"
                dataKey="students"
                name="تحصيل الطلاب لدى المعلمين"
                stroke={secondaryStroke}
                fill="url(#gp-neutral)"
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Bottom Grid: Recent Teachers Table + Recent Payments List */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className={`${cardCls} p-5 sm:p-6 xl:col-span-7`}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-base text-[var(--text-main)]">أحدث المدرسين المنضمين</h2>
            <button
              type="button"
              className="text-xs font-bold text-[var(--accent)] hover:underline cursor-pointer"
              onClick={() => go('teachers')}
            >
              عرض الكل
            </button>
          </div>
          {recentTeachers.length === 0 ? (
            <Empty>لا يوجد مدرسين بعد. أضف أول مدرس من قسم المدرسين.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[var(--text-subtle)] text-right">
                    <th className="py-2.5 font-semibold">المدرس / السنتر</th>
                    <th className="font-semibold">الباقة</th>
                    <th className="font-semibold">ينتهي في</th>
                    <th className="font-semibold">الحالة</th>
                    <th className="font-semibold">الطلاب</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {recentTeachers.map((w) => {
                    const s = planState(w);
                    return (
                      <tr key={w.id} className="border-t border-[var(--glass-border)]">
                        <td className="py-3.5">
                          <div className="font-bold text-[var(--text-main)]">{w.teacherName}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">{w.subject}</div>
                        </td>
                        <td className="text-[var(--text-muted)]">{w.planName ?? '—'}</td>
                        <td className="tabular-nums text-[var(--text-muted)]">{fmtDate(s.expiresAt)}</td>
                        <td><Badge tone={s.tone}>{s.label}</Badge></td>
                        <td className="tabular-nums font-bold text-[var(--text-main)]">
                          {w.ownerUid ? fmtNum(studentCounts[w.ownerUid] ?? 0) : '—'}
                        </td>
                        <td className="text-left space-x-1.5 space-x-reverse whitespace-nowrap">
                          <button type="button" className={ghostBtn} onClick={() => openPayment(w.workspaceCode)}>
                            اشتراك
                          </button>
                          {w.ownerUid ? (
                            <button type="button" className={ghostBtn} onClick={() => inspect(w)}>
                              إدارة
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className={`${cardCls} p-5 sm:p-6 xl:col-span-5`}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-base text-[var(--text-main)]">أحدث عمليات الدفع والتحصيل</h2>
            <button
              type="button"
              className="text-xs font-bold text-[var(--accent)] hover:underline cursor-pointer"
              onClick={() => go('transactions')}
            >
              عرض الكل
            </button>
          </div>
          {payments.length === 0 ? (
            <Empty>لا توجد مدفوعات مسجّلة بعد.</Empty>
          ) : (
            <div className="divide-y divide-[var(--glass-border)]">
              {payments.slice(0, 5).map((p) => (
                <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-[var(--text-main)] truncate">
                      {p.teacherName} — {p.planName}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] tabular-nums truncate">
                      {fmtDate(paymentDate(p))} · {METHOD_LABEL[p.method]} · {p.invoiceNo}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-bold text-xs sm:text-sm tabular-nums text-[var(--text-main)]">
                      {fmtNum(p.amount)} {p.currency}
                    </span>
                    <button type="button" className={ghostBtn} onClick={() => openInvoice(p)}>
                      فاتورة
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
