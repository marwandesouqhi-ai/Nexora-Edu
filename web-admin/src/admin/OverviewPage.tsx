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
import { Coins, Download, LifeBuoy, UserCheck, Users } from 'lucide-react';
import { db } from '../lib/firebase';
import { tsToDate } from '../lib/firestoreApi';
import { fmtNum, isDemoWorkspace, lastKeys, monthKeyOf, monthLabel } from './derive';
import type { PageProps } from './pageTypes';
import { exportTeachersXlsx } from './TeachersPage';
import { Badge, Empty, StatCard, cardCls, ghostBtn } from './ui';

export function OverviewPage({ data, isDark, go, inspect, canExport }: PageProps) {
  const { workspaces, tickets, overview, studentCounts, teacherContacts } = data;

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
  const thisKey = keys[keys.length - 1];
  const realWorkspaces = workspaces.filter((w) => !isDemoWorkspace(w));
  const demoCount = workspaces.length - realWorkspaces.length;
  const suspendedCount = realWorkspaces.filter((w) => w.status === 'SUSPENDED').length;
  const openTickets = tickets.filter((t) => t.status !== 'RESOLVED').length;

  const chart = keys.map((k) => ({
    month: monthLabel(k),
    students: overview?.studentCollectedByMonth[k] || 0,
  }));

  const recentTeachers = [...workspaces]
    .sort((a, b) => (tsToDate(b.createdAt)?.getTime() ?? 0) - (tsToDate(a.createdAt)?.getTime() ?? 0))
    .slice(0, 5);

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
            <button
              className={ghostBtn}
              disabled={workspaces.length === 0}
              onClick={() => exportTeachersXlsx(workspaces, teacherContacts, studentCounts)}
            >
              <Download className="w-4 h-4 inline me-1.5" />
              تصدير شيت المدرسين
            </button>
          ) : null}
        </div>
      </div>

      {/* 4 Glass KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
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
          title="إجمالي الطلاب بالمنصة"
          value={`${fmtNum(overview?.totalStudents ?? 0)} طالب`}
          icon={<Users className="w-5 h-5" />}
          iconCls="bg-[var(--mint-soft)] text-[var(--mint)]"
          footer={`عبر ${fmtNum(workspaces.filter((w) => w.ownerUid).length)} مساحة مفعّلة`}
        />
        <StatCard
          title="المدرسين والسناتر"
          value={`${fmtNum(realWorkspaces.length - suspendedCount)} مساحة`}
          icon={<UserCheck className="w-5 h-5" />}
          iconCls="bg-[var(--accent-soft)] text-[var(--accent)]"
          footer={[
            suspendedCount > 0 ? `${fmtNum(suspendedCount)} مساحة موقوفة` : 'كل المساحات الحقيقية نشطة',
            demoCount > 0 ? `${fmtNum(demoCount)} تجريبية خارج العدد` : '',
          ].filter(Boolean).join(' · ')}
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
        <h2 className="font-bold text-base text-[var(--text-main)] mb-4">التحصيل الشهري للطلاب لدى المعلمين</h2>
        <div className="h-72" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chart} margin={{ top: 8, right: 10, left: -12, bottom: 0 }}>
              <defs>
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

      {/* Recent teachers */}
      <div className="grid grid-cols-1 gap-4">
        <div className={`${cardCls} p-5 sm:p-6`}>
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
                    <th className="font-semibold">الحالة</th>
                    <th className="font-semibold">الطلاب</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {recentTeachers.map((w) => {
                    const suspended = w.status === 'SUSPENDED';
                    return (
                      <tr key={w.id} className="border-t border-[var(--glass-border)]">
                        <td className="py-3.5">
                          <div className="font-bold text-[var(--text-main)]">{w.teacherName}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">{w.subject}</div>
                        </td>
                        <td><Badge tone={suspended ? 'bad' : 'ok'}>{suspended ? 'موقوف' : 'نشط'}</Badge></td>
                        <td className="tabular-nums font-bold text-[var(--text-main)]">
                          {w.ownerUid ? fmtNum(studentCounts[w.ownerUid] ?? 0) : '—'}
                        </td>
                        <td className="text-left space-x-1.5 space-x-reverse whitespace-nowrap">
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
      </div>
    </div>
  );
}
