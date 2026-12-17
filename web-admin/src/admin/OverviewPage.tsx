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
import { Download, LifeBuoy, TrendingUp, UserCheck, Users } from 'lucide-react';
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white">لوحة تحكم مالك النظام</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {monthLabel(thisKey)} {thisKey.split('-')[0]}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canExport ? (<>
          <button className={ghostBtn} onClick={() => exportPaymentsXlsx(payments)}>
            <Download className="w-4 h-4 inline me-1.5" />
            تصدير تقرير الأرباح
          </button>
          <button
            className={primaryBtn}
            disabled={workspaces.length === 0}
            onClick={() => exportTeachersXlsx(workspaces, teacherContacts, studentCounts)}
          >
            <Download className="w-4 h-4" /> تصدير شيت المدرسين (Excel)
          </button>
          </>) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title="إيرادات المنصة هذا الشهر"
          value={`${fmtNum(thisRev)} ج.م`}
          icon={<TrendingUp className="w-5 h-5" />}
          footer={
            delta === null ? (
              'لا توجد مدفوعات في الشهر السابق للمقارنة'
            ) : (
              <span className={delta >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-red-600 dark:text-red-400 font-bold'}>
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
          iconCls="bg-sky-50 text-sky-600 dark:bg-sky-900/30 dark:text-sky-300"
          footer={`عبر ${fmtNum(workspaces.filter((w) => w.ownerUid).length)} مساحة مفعّلة`}
        />
        <StatCard
          title="المدرسين والسناتر المشتركين"
          value={`${fmtNum(activeSubscribed.length)} مشترك`}
          icon={<UserCheck className="w-5 h-5" />}
          iconCls="bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-300"
          footer={
            byPlan.size === 0 ? (
              `من إجمالي ${fmtNum(workspaces.length)} مساحة`
            ) : (
              <div className="flex flex-wrap gap-x-3 gap-y-1">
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
          iconCls="bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300"
          footer={`من إجمالي ${fmtNum(tickets.length)} تذكرة`}
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div className={`${cardCls} p-5 xl:col-span-2`}>
          <h2 className="font-black text-sm text-slate-900 dark:text-white mb-3">نمو الإيرادات الشهرية</h2>
          <div className="h-64" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chart}>
                <defs>
                  <linearGradient id="gp" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10B981" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#10B981" stopOpacity={0} />
                  </linearGradient>
                </defs>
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
                  labelStyle={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: 700 }}
                  itemStyle={{ color: isDark ? '#E2E8F0' : '#334155' }}
                />
                <Legend />
                <Area type="monotone" dataKey="platform" name="إيرادات المنصة" stroke="#10B981" fill="url(#gp)" strokeWidth={2.5} />
                <Area type="monotone" dataKey="students" name="تحصيل الطلاب لدى المعلمين" stroke="#4F6BED" fill="#4F6BED22" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className={`${cardCls} p-5 xl:col-span-3`}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-black text-sm text-slate-900 dark:text-white">أحدث المدرسين المنضمين</h2>
            <button className="text-xs font-bold text-[#10B981]" onClick={() => go('teachers')}>عرض الكل</button>
          </div>
          {recentTeachers.length === 0 ? (
            <Empty>لا يوجد مدرسين بعد. أضف أول مدرس من الزر بالأعلى.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-500 dark:text-slate-400 text-right">
                    <th className="py-2 font-bold">المدرس / السنتر</th>
                    <th className="font-bold">الباقة</th>
                    <th className="font-bold">ينتهي في</th>
                    <th className="font-bold">الحالة</th>
                    <th className="font-bold">الطلاب</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {recentTeachers.map((w) => {
                    const s = planState(w);
                    return (
                      <tr key={w.id} className="border-t border-slate-100 dark:border-[#243447]">
                        <td className="py-3">
                          <div className="font-bold text-slate-900 dark:text-white">{w.teacherName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{w.subject}</div>
                        </td>
                        <td>{w.planName ?? '—'}</td>
                        <td>{fmtDate(s.expiresAt)}</td>
                        <td><Badge tone={s.tone}>{s.label}</Badge></td>
                        <td>{w.ownerUid ? fmtNum(studentCounts[w.ownerUid] ?? 0) : '—'}</td>
                        <td className="text-left space-x-2 space-x-reverse whitespace-nowrap">
                          <button className={ghostBtn} onClick={() => openPayment(w.workspaceCode)}>اشتراك</button>
                          {w.ownerUid ? (
                            <button className={ghostBtn} onClick={() => inspect(w)}>إدارة</button>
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
      </div>

      <div className={`${cardCls} p-5`}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-black text-sm text-slate-900 dark:text-white">أحدث عمليات الدفع والتحصيل</h2>
          <button className="text-xs font-bold text-[#10B981]" onClick={() => go('payments')}>عرض الكل</button>
        </div>
        {payments.length === 0 ? (
          <Empty>لا توجد مدفوعات مسجّلة بعد.</Empty>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-[#243447]">
            {payments.slice(0, 5).map((p) => (
              <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {p.teacherName} — {p.planName}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {fmtDate(paymentDate(p))} · {METHOD_LABEL[p.method]} · {p.invoiceNo}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-black text-sm">{fmtNum(p.amount)} {p.currency}</span>
                  <button className={ghostBtn} onClick={() => openInvoice(p)}>فاتورة</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
