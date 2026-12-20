import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  AlertTriangle, BarChart3, Bell, CalendarClock, CreditCard, Download, FileText, MessageCircle, Percent,
  TrendingUp, Users, Wallet,
} from 'lucide-react';
import {
  fetchAllStudents, fetchAttendanceSession, fetchExams, fetchMonthSubscriptions, fetchWorkspaceSummary, tsToDate,
} from '../lib/firestoreApi';
import { currentMonthKey, exportXlsx, formatCurrency, todayDateKey } from '../lib/utils';
import type { AttendanceSessionDoc, Student } from '../types/models';

export type DashboardTarget = 'students' | 'attendance' | 'subscriptions' | 'academics';

const card =
  'min-w-0 rounded-2xl glass-card shadow-sm p-4 sm:p-5';
const muted = 'text-slate-500 dark:text-slate-400';
const chip =
  'min-h-10 px-3 rounded-full border border-[var(--glass-border)] text-xs font-bold flex items-center gap-1.5 hover:border-[var(--accent-border)] cursor-pointer';
const WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

// long enough for a group that meets twice a week to show three sessions
const HISTORY_DAYS = 28;

/** The date keys ending with `today`, oldest first. */
function recentKeys(today: string): string[] {
  const base = new Date(`${today}T12:00:00Z`).getTime();
  return Array.from({ length: HISTORY_DAYS }, (_, i) =>
    new Date(base - (HISTORY_DAYS - 1 - i) * 86400000).toISOString().slice(0, 10)
  );
}

const isPresent = (s?: string) => s === 'PRESENT' || s === 'LATE';
const pctOf = (part: number, whole: number) => (whole > 0 ? Math.round((part * 1000) / whole) / 10 : 0);
const num = (n: number) => n.toLocaleString('en-US');

function Spark({ values, bars }: { values: number[]; bars?: boolean }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const x = (i: number) => (i * 100) / (values.length - 1);
  const y = (v: number) => 38 - (v / max) * 34;
  const line = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return (
    <svg viewBox="-2 0 104 40" className="w-20 sm:w-24 h-10 shrink-0 text-[var(--accent)]" aria-hidden="true">
      {bars ? (
        values.map((v, i) => (
          <rect key={i} x={(i * 100) / values.length} y={y(v)} width={70 / values.length} height={40 - y(v)} rx="2" fill="currentColor" />
        ))
      ) : (
        <>
          <polygon points={`0,40 ${line} 100,40`} fill="currentColor" opacity="0.12" />
          <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2.5" />
        </>
      )}
    </svg>
  );
}

function Kpi({ title, icon, value, sub, side, footer, onClick }: {
  title: string; icon: ReactNode; value: ReactNode; sub?: ReactNode; side?: ReactNode; footer?: ReactNode; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className={`${card} text-start flex flex-col gap-2 cursor-pointer hover:border-[var(--accent-border)]/60`}>
      <div className="flex items-center justify-between gap-2 w-full">
        <span className="text-sm font-black">{title}</span>
        <span className="text-[var(--accent)] shrink-0">{icon}</span>
      </div>
      <div className="flex items-end justify-between gap-2 w-full">
        <div className="min-w-0">
          <div className="text-2xl sm:text-3xl font-black break-words">{value}</div>
          {sub ? <div className={`text-xs mt-0.5 ${muted}`}>{sub}</div> : null}
        </div>
        {side}
      </div>
      {footer ? <div className={`w-full mt-auto pt-2 border-t border-[var(--glass-border)] text-[11px] ${muted}`}>{footer}</div> : null}
    </button>
  );
}

function CardTitle({ icon, children, sub }: { icon: ReactNode; children: ReactNode; sub?: string }) {
  return (
    <div>
      <h2 className="font-black text-sm sm:text-base flex items-center gap-2">
        <span className="text-[var(--accent)]">{icon}</span>
        {children}
      </h2>
      {sub ? <p className={`text-[11px] ${muted}`}>{sub}</p> : null}
    </div>
  );
}

const Empty = ({ children }: { children: ReactNode }) => (
  <p className={`text-xs text-center py-8 ${muted}`}>{children}</p>
);

export function TeacherDashboard({
  teacherId, todaySession, isDark, canAttendance, canFinance, canExams, showRevenueHistory, allowExport, onNavigate,
}: {
  teacherId: string;
  todaySession: AttendanceSessionDoc;
  isDark: boolean;
  canAttendance: boolean;
  canFinance: boolean;
  canExams: boolean;
  showRevenueHistory: boolean;
  /** Plan gate of the subscriptions export; shows the upgrade prompt when it refuses. */
  allowExport: () => boolean;
  onNavigate: (tab: DashboardTarget, group?: string) => void;
}) {
  // always the real today and month, whatever the other tabs have picked
  const today = todayDateKey();
  const monthKey = currentMonthKey();
  const [mode, setMode] = useState<'groups' | 'days'>('groups');
  const fresh = { staleTime: 60 * 1000 };
  const studentsQ = useQuery({ queryKey: ['dash-students', teacherId], queryFn: () => fetchAllStudents(teacherId, null), ...fresh });
  const keys = useMemo(() => recentKeys(today), [today]);
  const weekQ = useQuery({
    queryKey: ['dash-week', teacherId, today],
    queryFn: () => Promise.all(keys.map((k) => fetchAttendanceSession(teacherId, k))),
    enabled: canAttendance,
    ...fresh,
    refetchOnMount: 'always',
  });
  const subsQ = useQuery({
    queryKey: ['dash-subs', teacherId, monthKey],
    queryFn: () => fetchMonthSubscriptions(teacherId, monthKey),
    enabled: canFinance,
    ...fresh,
    refetchOnMount: 'always',
  });
  const summaryQ = useQuery({
    queryKey: ['ws-summary', teacherId],
    queryFn: () => fetchWorkspaceSummary(teacherId),
    enabled: canFinance && showRevenueHistory,
    ...fresh,
  });
  const examsQ = useQuery({ queryKey: ['dash-exams', teacherId], queryFn: () => fetchExams(teacherId), enabled: canExams, ...fresh, refetchOnMount: 'always' });

  const students = useMemo(
    () => (studentsQ.data ?? []).filter((s) => !s.isDeleted && s.status !== 'INACTIVE'),
    [studentsQ.data]
  );
  // the live listener wins for today, so a scan shows up at once
  const week = useMemo(
    () => keys.map((k, i) => (k === today && todaySession.dateKey === today ? todaySession : weekQ.data?.[i])),
    [keys, today, todaySession, weekQ.data]
  );

  const attendance = useMemo(() => {
    const tally = (members: Student[], sessions: (AttendanceSessionDoc | undefined)[]) => {
      let present = 0;
      let absent = 0;
      for (const session of sessions) {
        for (const s of members) {
          const st = session?.entries[s.id]?.status;
          if (isPresent(st)) present++;
          else if (st === 'ABSENT') absent++;
        }
      }
      return { present, absent, pct: pctOf(present, present + absent) };
    };
    const names = Array.from(new Set(students.map((s) => s.groupName).filter(Boolean)));
    const last7 = week.slice(-7);
    return {
      todayTotals: tally(students, last7.slice(-1)),
      groups: names.map((name) => {
        const members = students.filter((s) => s.groupName === name);
        return { name, ...tally(members, last7) };
      }),
      days: keys.slice(-7).map((k, i) => ({
        name: WEEKDAYS[new Date(`${k}T12:00:00Z`).getUTCDay()],
        ...tally(students, [last7[i]]),
      })),
      // absent in each of the last 3 sheets that mention the student
      absentStreak: students.filter((s) => {
        const marks = week.map((w) => w?.entries[s.id]?.status).filter(Boolean);
        return marks.length >= 3 && marks.slice(-3).every((m) => m === 'ABSENT');
      }),
    };
  }, [students, week, keys]);

  const growth = useMemo(() => {
    const created = students.map((s) => tsToDate((s as { createdAt?: unknown }).createdAt)?.getTime() ?? 0);
    const now = Date.now();
    return {
      points: Array.from({ length: 8 }, (_, i) => created.filter((t) => t <= now - (7 - i) * 7 * 86400000).length),
      recent: created.filter((t) => t > now - 30 * 86400000).length,
    };
  }, [students]);

  // one list of rows drives the cards, the donut, the alert and the export, so they always agree
  const money = useMemo(() => {
    const subs = (subsQ.data ?? []).filter((s) => !s.isDeleted);
    const byStudent = new Map(subs.map((s) => [s.studentId, s]));
    const rows = students
      .map((s) => {
        const sub = byStudent.get(s.id);
        return {
          name: s.fullName, group: s.groupName, status: sub?.status,
          due: sub?.amount ?? s.monthlyFee, paid: sub?.paidAmount ?? 0,
        };
      })
      .filter((r) => r.due > 0);
    const listed = new Set(students.map((s) => s.id));
    // money already taken from students who left is still this month's income
    const former = subs.filter((s) => !listed.has(s.studentId) && s.paidAmount > 0);
    const paid = rows.filter((r) => r.status === 'PAID').length;
    const partial = rows.filter((r) => r.status === 'PARTIAL').length;
    const remaining = rows.reduce((a, r) => a + (r.status === 'PAID' ? 0 : Math.max(0, r.due - r.paid)), 0);
    const collectedListed = rows.reduce((a, r) => a + r.paid, 0);
    return {
      rows, former, paid, partial, unpaid: rows.length - paid - partial, billable: rows.length,
      collected: collectedListed + former.reduce((a, s) => a + s.paidAmount, 0),
      remaining,
      pct: pctOf(collectedListed, collectedListed + remaining),
    };
  }, [subsQ.data, students]);
  const moneyReady = canFinance && subsQ.isSuccess;

  const revenue = useMemo(
    () => Object.entries(summaryQ.data?.paidByMonth ?? {}).sort(([a], [b]) => a.localeCompare(b)).slice(-8).map(([, v]) => v),
    [summaryQ.data]
  );

  const exams = useMemo(() => {
    const map = new Map<string, { title: string; group: string; total: number; max: number; n: number; passed: number }>();
    for (const e of examsQ.data ?? []) {
      if (!(e.maxScore > 0)) continue;
      const key = `${e.examTitle}|${e.groupName}`;
      const x = map.get(key) ?? { title: e.examTitle, group: e.groupName, total: 0, max: e.maxScore, n: 0, passed: 0 };
      x.total += e.score / e.maxScore;
      x.n++;
      if (e.score * 2 >= e.maxScore) x.passed++;
      map.set(key, x);
    }
    const list = Array.from(map.values());
    const n = list.reduce((a, x) => a + x.n, 0);
    return {
      list,
      avg: pctOf(list.reduce((a, x) => a + x.total, 0), n),
      pass: pctOf(list.reduce((a, x) => a + x.passed, 0), n),
    };
  }, [examsQ.data]);

  const queries = [studentsQ, weekQ, subsQ, summaryQ, examsQ];
  if (studentsQ.isLoading || weekQ.isLoading || subsQ.isLoading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 animate-pulse" aria-busy="true">
        {[0, 1, 2, 3].map((i) => <div key={i} className={`${card} h-40`} />)}
      </div>
    );
  }

  const ranked = attendance.groups.filter((g) => g.present + g.absent > 0).sort((a, b) => b.pct - a.pct);
  const chartData = mode === 'groups' ? attendance.groups.filter((g) => g.present + g.absent > 0) : attendance.days;
  const t = attendance.todayTotals;
  const recorded = t.present + t.absent > 0;
  const overdue = moneyReady ? money.unpaid + money.partial : 0;
  const axis = { fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' };
  const donut = [
    { name: 'تم السداد', value: money.paid, color: isDark ? '#FB923C' : '#EA580C' },
    { name: 'سداد جزئي', value: money.partial, color: '#F59E0B' },
    { name: 'غير مسدد', value: money.unpaid, color: '#EF4444' },
  ];
  const alerts: { tone: 'red' | 'amber'; icon: ReactNode; text: string; to: DashboardTarget }[] = [];
  if (attendance.absentStreak.length) {
    alerts.push({ tone: 'red', icon: <AlertTriangle className="w-4 h-4 shrink-0" />, text: `${attendance.absentStreak.length} طالب غائب 3 حصص متتالية`, to: 'attendance' });
  }
  if (overdue) alerts.push({ tone: 'amber', icon: <Wallet className="w-4 h-4 shrink-0" />, text: `${overdue} طالب لم يكمل سداد الشهر`, to: 'subscriptions' });
  if (canAttendance && students.length && !recorded && weekQ.isSuccess) alerts.push({ tone: 'amber', icon: <CalendarClock className="w-4 h-4 shrink-0" />, text: 'لم يُسجَّل حضور اليوم بعد', to: 'attendance' });
  if (!students.length && !studentsQ.isError) alerts.push({ tone: 'amber', icon: <Users className="w-4 h-4 shrink-0" />, text: 'أضف طلابك لتظهر الإحصائيات', to: 'students' });

  const exportSubs = () => {
    if (!allowExport()) return;
    const state = (status?: string) => (status === 'PAID' ? 'تم السداد' : status === 'PARTIAL' ? 'سداد جزئي' : 'غير مسدد');
    void exportXlsx(
      `subscriptions_${monthKey}.xlsx`,
      ['الطالب', 'المجموعة', 'المطلوب', 'المدفوع', 'الحالة'],
      [
        ...money.rows.map((r) => [r.name, r.group, r.due, r.paid, state(r.status)]),
        ...money.former.map((s) => [s.studentName, s.groupName, s.amount, s.paidAmount, state(s.status)]),
      ]
    );
  };

  return (
    <div className="space-y-4">
      {queries.some((q) => q.isError) ? (
        <div role="alert" className="p-3 rounded-2xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs font-bold flex flex-wrap items-center justify-between gap-2">
          <span>تعذر تحميل بعض بيانات اللوحة.</span>
          <button type="button" onClick={() => queries.forEach((q) => q.isError && void q.refetch())} className="min-h-10 px-4 rounded-xl bg-red-600 text-white cursor-pointer">إعادة المحاولة</button>
        </div>
      ) : null}

      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${['', 'xl:grid-cols-2', 'xl:grid-cols-3', 'xl:grid-cols-4'][1 + Number(canAttendance) + Number(canFinance)]}`}>
        <Kpi title="إجمالي الطلاب النشطين" icon={<Users className="w-5 h-5" />} onClick={() => onNavigate('students')}
          value={`${num(students.length)} طالب`}
          sub={growth.recent ? `+${growth.recent} خلال آخر 30 يوم` : 'لا إضافات خلال آخر 30 يوم'}
          side={<Spark values={growth.points} />}
          footer={`${attendance.groups.length} مجموعة`} />
        {canAttendance ? (
          <Kpi title="حضور اليوم - الحصص" icon={<TrendingUp className="w-5 h-5" />} onClick={() => onNavigate('attendance')}
            value={recorded ? `${t.pct}%` : '—'}
            sub={`${num(t.present)} حاضر / ${num(t.absent)} غائب`}
            side={
              <svg viewBox="0 0 36 36" className="w-12 h-12 shrink-0 -rotate-90" aria-hidden="true">
                <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" className="stroke-black/10 dark:stroke-white/10" />
                <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" stroke={isDark ? '#FB923C' : '#EA580C'} strokeDasharray={`${(t.pct * 94.25) / 100} 94.25`} />
              </svg>
            }
            footer={recorded ? `سُجِّل ${num(t.present + t.absent)} من ${num(students.length)} طالب` : 'لم يُسجَّل حضور اليوم بعد'} />
        ) : null}
        {canFinance ? (
          <Kpi title="الإيرادات والتحصيل المالي" icon={<Wallet className="w-5 h-5" />} onClick={() => onNavigate('subscriptions')}
            value={moneyReady ? formatCurrency(money.collected) : '—'}
            sub={moneyReady ? `تم تحصيل ${money.pct}%` : 'تعذر تحميل الاشتراكات'}
            side={<Spark values={revenue} bars />}
            footer={
              <>
                <span className="block h-1.5 rounded-full bg-[var(--glass-bg-soft)] mb-1.5">
                  <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${money.pct}%` }} />
                </span>
                المتبقي: {moneyReady ? formatCurrency(money.remaining) : '—'}
              </>
            } />
        ) : null}
        <Kpi title="مؤشر أداء الامتحانات" icon={<BarChart3 className="w-5 h-5" />} onClick={() => onNavigate('academics')}
          value={exams.list.length ? `${exams.avg}%` : '—'}
          sub={exams.list.length ? `نسبة النجاح: ${exams.pass}%` : canExams ? 'لا توجد نتائج بعد' : 'متاح في باقة أعلى'}
          side={<Spark values={exams.list.slice().reverse().map((x) => (x.total / x.n) * 100)} />}
          footer="من أحدث 25 نتيجة" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {canAttendance ? (
          <section className={`${card} ${canFinance ? 'xl:col-span-8' : 'xl:col-span-12'} space-y-3`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <CardTitle icon={<BarChart3 className="w-4 h-4" />} sub="آخر 7 أيام">تحليل الحضور والتفاعل الأسبوعي حسب المجموعات</CardTitle>
              <div className="flex p-1 rounded-xl bg-[var(--glass-bg-soft)] text-xs font-bold">
                {([['groups', 'المجموعات'], ['days', 'الأيام']] as const).map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}
                    className={`min-h-9 px-3 rounded-lg cursor-pointer ${mode === id ? 'bg-white dark:bg-[var(--glass-bg)] shadow-sm' : muted}`}>{label}</button>
                ))}
              </div>
            </div>
            {chartData.some((d) => d.present + d.absent > 0) ? (
              <div className="overflow-x-auto" dir="ltr">
                <div className="h-64 sm:h-72" style={{ minWidth: chartData.length * 56 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ top: 8, right: 0, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="4 4" vertical={false} stroke={isDark ? 'rgba(255,255,255,0.06)' : 'rgba(24,24,27,0.08)'} />
                    <XAxis dataKey="name" tick={axis} tickFormatter={(v: string) => (v.length > 12 ? `${v.slice(0, 11)}…` : v)} />
                    <YAxis yAxisId="n" tick={axis} allowDecimals={false} />
                    <YAxis yAxisId="p" orientation="right" domain={[0, 100]} tick={axis} width={34} />
                    <Tooltip contentStyle={{ backgroundColor: isDark ? 'rgba(28, 25, 25, 0.92)' : 'rgba(255, 255, 255, 0.92)', borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(24,24,27,0.12)', borderRadius: 14, fontSize: 12, direction: 'rtl' }} />
                    <Bar yAxisId="n" dataKey="present" name="حاضر" fill={isDark ? '#FB923C' : '#EA580C'} radius={[6, 6, 0, 0]} maxBarSize={36} />
                    <Bar yAxisId="n" dataKey="absent" name="غائب" fill={isDark ? '#FB7185' : '#E11D48'} radius={[6, 6, 0, 0]} maxBarSize={36} />
                    <Line yAxisId="p" type="monotone" dataKey="pct" name="نسبة الحضور %" stroke={isDark ? '#FDBA74' : '#F97316'} strokeWidth={2.5} />
                  </ComposedChart>
                </ResponsiveContainer>
                </div>
              </div>
            ) : (
              <Empty>لا يوجد حضور مسجَّل خلال آخر 7 أيام.</Empty>
            )}
          </section>
        ) : null}

        {canFinance ? (
          <section className={`${card} ${canAttendance ? 'xl:col-span-4' : 'xl:col-span-12'} space-y-3`}>
            <CardTitle icon={<CreditCard className="w-4 h-4" />} sub="اشتراكات الشهر الحالي">توزيع الاشتراكات والتدفق المالي</CardTitle>
            {!moneyReady ? (
              <Empty>تعذر تحميل اشتراكات الشهر.</Empty>
            ) : money.billable ? (
              <div className="flex flex-wrap items-center justify-center gap-4">
                <div className="relative w-40 h-40">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={donut} dataKey="value" innerRadius={52} outerRadius={74} stroke="none">
                        {donut.map((d) => <Cell key={d.name} fill={d.color} />)}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-2xl font-black">{pctOf(money.paid, money.billable)}%</span>
                    <span className={`text-[11px] ${muted}`}>أتموا السداد</span>
                  </div>
                </div>
                <ul className="text-xs space-y-2">
                  {donut.map((d) => (
                    <li key={d.name} className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ background: d.color }} />
                      {d.name}: <b>{num(d.value)}</b> ({pctOf(d.value, money.billable)}%)
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <Empty>لا يوجد طلاب بمصروفات شهرية.</Empty>
            )}
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className={`${chip} disabled:opacity-50 disabled:cursor-not-allowed`} disabled={!moneyReady} onClick={exportSubs}><Download className="w-3.5 h-3.5" /> تصدير Excel</button>
              <button type="button" className={chip} onClick={() => onNavigate('subscriptions')}><Percent className="w-3.5 h-3.5" /> كشف المتأخرات</button>
              <button type="button" className={chip} onClick={() => onNavigate('subscriptions')}><MessageCircle className="w-3.5 h-3.5" /> تذكير WhatsApp</button>
            </div>
          </section>
        ) : null}
      </div>

      <div className={`grid grid-cols-1 gap-4 ${canAttendance ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
        {canAttendance ? (
          <section className={`${card} space-y-3`}>
            <CardTitle icon={<TrendingUp className="w-4 h-4" />}>ترتيب المجموعات حسب التفاعل والحضور</CardTitle>
            {ranked.length ? ranked.slice(0, 4).map((g) => (
              <button key={g.name} type="button" onClick={() => onNavigate('attendance', g.name)}
                aria-label={`تحضير مجموعة ${g.name}`} className="block w-full min-h-11 text-start space-y-1 cursor-pointer">
                <div className="flex justify-between gap-2 text-xs font-bold">
                  <span className="truncate">{g.name}</span>
                  <span>{g.pct}%</span>
                </div>
                <div className="h-2 rounded-full bg-[var(--glass-bg-soft)]">
                  <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${g.pct}%` }} />
                </div>
              </button>
            )) : <Empty>يظهر الترتيب بعد تسجيل الحضور.</Empty>}
          </section>
        ) : null}

        <section className={`${card} space-y-3`}>
          <CardTitle icon={<FileText className="w-4 h-4" />}>أحدث الامتحانات والتقييمات</CardTitle>
          {exams.list.length ? exams.list.slice(0, 3).map((x) => (
            <div key={`${x.title}|${x.group}`} className="p-3 rounded-xl border border-[var(--glass-border)] space-y-1">
              <div className="text-xs font-black break-words">{x.title} ({x.group})</div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 font-bold">{pctOf(x.passed, x.n)}% نجاح</span>
                <span className={muted}>المتوسط {Math.round((x.total / x.n) * x.max * 10) / 10} / {x.max}</span>
                <button type="button" className="min-h-9 text-[var(--accent)] font-bold cursor-pointer" onClick={() => onNavigate('academics')}>تفاصيل النتائج</button>
              </div>
            </div>
          )) : <Empty>{canExams ? 'لم تُسجَّل نتائج امتحانات بعد.' : 'موديول الامتحانات غير مفعّل في باقتك.'}</Empty>}
        </section>

        <section className={`${card} space-y-2`}>
          <CardTitle icon={<Bell className="w-4 h-4" />}>تنبيهات وإجراءات ذكية</CardTitle>
          {alerts.map((a) => (
            <button key={a.text} type="button" onClick={() => onNavigate(a.to)}
              className={`w-full min-h-11 px-3 py-2 rounded-xl border text-xs font-bold text-start flex items-center gap-2 cursor-pointer ${
                a.tone === 'red'
                  ? 'bg-red-50 border-red-200 text-red-700 dark:bg-red-900/20 dark:border-red-800 dark:text-red-300'
                  : 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-900/20 dark:border-amber-800 dark:text-amber-300'
              }`}>
              {a.icon}<span>{a.text}</span>
            </button>
          ))}
          {alerts.length ? null : <Empty>لا توجد تنبيهات حالياً.</Empty>}
        </section>
      </div>
    </div>
  );
}
