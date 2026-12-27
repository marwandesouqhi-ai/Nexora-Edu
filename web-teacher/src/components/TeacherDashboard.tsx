import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpLeft,
  BarChart3,
  Bell,
  CalendarClock,
  Download,
  FileText,
  MessageCircle,
  Percent,
  Plus,
  QrCode,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { fetchAttendanceSession, fetchExams, tsToDate } from '../lib/firestoreApi';
import { SHARED_STALE_MS, monthSubsQuery, rosterQuery } from '../lib/rosterCache';
import { currentMonthKey, exportXlsx, formatCurrency, todayDateKey, withTitle } from '../lib/utils';
import type { AttendanceSessionDoc, Student, Subscription } from '../types/models';
import { attendanceSlot, groupRows, type GroupRow } from '../lib/groups';
import { chargesOf } from '../lib/enrollmentApi';
import { groupsLabel } from '../lib/groups';
import { sessionsOn } from '../lib/sessions';
import { dayPaymentsQuery, schedulesQuery, sessionChangesQuery } from '../lib/workspaceApi';

export type DashboardTarget = 'students' | 'attendance' | 'subscriptions' | 'academics';

const glassCard = 'min-w-0 glass-card rounded-[26px] p-5 sm:p-6';
const muted = 'text-[var(--text-muted)]';
const subtle = 'text-[var(--text-subtle)]';
const WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const HISTORY_DAYS = 14;

function recentKeys(today: string): string[] {
  const base = new Date(`${today}T12:00:00Z`).getTime();
  return Array.from({ length: HISTORY_DAYS }, (_, i) =>
    new Date(base - (HISTORY_DAYS - 1 - i) * 86400000).toISOString().slice(0, 10)
  );
}

const isPresent = (s?: string) => s === 'PRESENT' || s === 'LATE';
const pctOf = (part: number, whole: number) => (whole > 0 ? Math.round((part * 1000) / whole) / 10 : 0);
const num = (n: number) => n.toLocaleString('en-US');

const Empty = ({ children }: { children: ReactNode }) => (
  <p className={`text-xs text-center py-8 ${muted}`}>{children}</p>
);

export function TeacherDashboard({
  canExport,
  teacherId,
  cryptoKey,
  keyReady,
  teacherName,
  todaySession,
  isDark,
  canAttendance,
  canFinance,
  canManageStudents,
  canExams,
  canGrades,
  namesOnly,
  onAddStudent,
  onScanQr,
  onNavigate,
  addonChips,
}: {
  teacherId: string;
  /** Same key as the other screens, so the roster is downloaded once and shared with them. */
  cryptoKey: CryptoKey | null;
  keyReady: boolean;
  teacherName?: string;
  todaySession: AttendanceSessionDoc;
  isDark: boolean;
  canAttendance: boolean;
  canFinance: boolean;
  showRevenueHistory: boolean;
  canExport: boolean;
  canManageStudents?: boolean;
  canExams?: boolean;
  /** Grades are open to the teacher and to assistants for students or exams. */
  canGrades: boolean;
  /** An assistant who only takes attendance: names come from the server, the full records stay closed. */
  namesOnly: boolean;
  onAddStudent?: () => void;
  onScanQr?: () => void;
  onNavigate: (tab: DashboardTarget, group?: string) => void;
  addonChips?: ReactNode;
}) {
  const today = todayDateKey();
  const monthKey = currentMonthKey();
  const [mode, setMode] = useState<'days' | 'groups'>('days');
  // past days and exam averages rarely change; today's sheet is live through `todaySession`
  const fresh = { staleTime: SHARED_STALE_MS, gcTime: 3 * SHARED_STALE_MS };

  const studentsQ = useQuery({ ...rosterQuery(teacherId, cryptoKey, namesOnly), enabled: keyReady && (!namesOnly || canAttendance) });
  const keys = useMemo(() => recentKeys(today), [today]);
  const weekQ = useQuery({
    queryKey: ['dash-week', teacherId, today],
    queryFn: () => Promise.all(keys.map((k) => fetchAttendanceSession(teacherId, k))),
    enabled: canAttendance,
    ...fresh,
  });
  const subsQ = useQuery({ ...monthSubsQuery(teacherId, monthKey), enabled: canFinance });
  const slotsQ = useQuery(schedulesQuery(teacherId));
  const changesQ = useQuery(sessionChangesQuery(teacherId));
  const paidTodayQ = useQuery({ ...dayPaymentsQuery(teacherId, today), enabled: canFinance });
  const sessions = useMemo(() => sessionsOn(today, slotsQ.data ?? [], changesQ.data ?? []), [today, slotsQ.data, changesQ.data]);
  const examsQ = useQuery({
    queryKey: ['dash-exams', teacherId],
    queryFn: () => fetchExams(teacherId),
    enabled: canGrades,
    ...fresh,
  });

  const students = useMemo(
    () => (studentsQ.data ?? []).filter((s) => !s.isDeleted && s.status !== 'INACTIVE'),
    [studentsQ.data]
  );

  const week = useMemo(
    () => keys.map((k, i) => (k === today && todaySession.dateKey === today ? todaySession : weekQ.data?.[i])),
    [keys, today, todaySession, weekQ.data]
  );

  const attendance = useMemo(() => {
    const tally = (members: GroupRow[], sessions: (AttendanceSessionDoc | undefined)[]) => {
      let present = 0;
      let absent = 0;
      for (const session of sessions) {
        for (const s of members) {
          const st = attendanceSlot(session, s).entry?.status;
          if (isPresent(st)) present++;
          else if (st === 'ABSENT') absent++;
        }
      }
      return { present, absent, pct: pctOf(present, present + absent) };
    };
    const rows = groupRows(students);
    const names = Array.from(new Set(rows.map((s) => s.groupName).filter(Boolean)));
    const last7 = week.slice(-7);
    return {
      todayTotals: tally(rows, last7.slice(-1)),
      absentToday: rows.filter((s) => attendanceSlot(last7[last7.length - 1], s).entry?.status === 'ABSENT'),
      recordedToday: new Set(rows.filter((s) => attendanceSlot(last7[last7.length - 1], s).entry).map((s) => s.groupName)),
      groups: names.map((name) => {
        const members = rows.filter((s) => s.groupName === name);
        return { name, ...tally(members, last7) };
      }),
      days: keys.slice(-7).map((k, i) => ({
        name: WEEKDAYS[new Date(`${k}T12:00:00Z`).getUTCDay()],
        ...tally(rows, [last7[i]]),
      })),
      // three classes in a row, whichever group they were in
      absentStreak: students.filter((s) => {
        const marks = week.flatMap((w) => groupRows([s]).map((r) => attendanceSlot(w, r).entry?.status)).filter(Boolean);
        return marks.length >= 3 && marks.slice(-3).every((m) => m === 'ABSENT');
      }),
    };
  }, [students, week, keys]);

  const growth = useMemo(() => {
    const created = students.map((s) => tsToDate((s as { createdAt?: unknown }).createdAt)?.getTime() ?? 0);
    const now = Date.now();
    return {
      recent: created.filter((t) => t > now - 30 * 86400000).length,
    };
  }, [students]);

  const money = useMemo(() => {
    const subs = (subsQ.data ?? []).filter((s) => !s.isDeleted);
    const byStudent = new Map<string, Subscription[]>();
    subs.forEach((s) => byStudent.set(s.studentId, [...(byStudent.get(s.studentId) ?? []), s]));
    // one row per student: one charge a month whatever the groups, paid in full or not at all
    const rows = students
      .flatMap((s) =>
        chargesOf(s, monthKey, byStudent.get(s.id)).map((c) => ({ id: c.id, studentId: s.id, name: s.fullName, group: groupsLabel(s), status: c.status, due: c.amount, paid: c.paidAmount }))
      )
      .filter((r) => r.due > 0);
    const billable = new Set(rows.map((r) => r.studentId));
    const owing = new Set(rows.filter((r) => r.status !== 'PAID').map((r) => r.studentId));
    // money received this month outside the rows: students who left, and group charges paid under the earlier design
    const shown = new Set(rows.map((r) => r.id));
    const former = subs.filter((s) => !shown.has(s.id) && s.paidAmount > 0);
    const remaining = rows.reduce((a, r) => a + (r.status === 'PAID' ? 0 : r.due), 0);
    const collectedListed = rows.reduce((a, r) => a + r.paid, 0);
    return {
      rows,
      former,
      paid: billable.size - owing.size,
      unpaid: owing.size,
      billable: billable.size,
      collected: collectedListed + former.reduce((a, s) => a + s.paidAmount, 0),
      remaining,
      pct: pctOf(collectedListed, collectedListed + remaining),
    };
  }, [subsQ.data, students, monthKey]);
  const moneyReady = canFinance && subsQ.isSuccess;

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

  const queries = [studentsQ, weekQ, subsQ, examsQ, slotsQ, changesQ, paidTodayQ];
  const goMoney = (filter: 'today' | 'unpaid') => {
    try {
      window.history.replaceState(null, '', `/subscriptions?filter=${filter}`);
    } catch {
      // ignore
    }
    onNavigate('subscriptions');
  };
  if (studentsQ.isPending) {
    return (
      <div className="space-y-5 animate-pulse" aria-busy="true">
        <div className="h-12 w-64 rounded-full glass-card" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className={`${glassCard} lg:col-span-6 h-56`} />
          <div className="lg:col-span-6 grid grid-cols-2 gap-4">
            <div className={`${glassCard} h-28`} />
            <div className={`${glassCard} h-28`} />
            <div className={`${glassCard} col-span-2 h-24`} />
          </div>
        </div>
      </div>
    );
  }

  const chartData = mode === 'groups' ? attendance.groups.filter((g) => g.present + g.absent > 0) : attendance.days;
  const t = attendance.todayTotals;
  const recorded = t.present + t.absent > 0 || attendance.recordedToday.size > 0;
  const overdue = moneyReady ? money.unpaid : 0;
  const chartColor = isDark ? '#3B82F6' : '#1D4ED8';
  const gridColor = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(24,24,27,0.06)';
  const axisTick = { fontSize: 11, fill: isDark ? '#CBD5E1' : '#5C5C62' };

  const alerts: { tone: 'red' | 'amber'; icon: ReactNode; text: string; to: DashboardTarget }[] = [];
  if (attendance.absentStreak.length) {
    alerts.push({
      tone: 'red',
      icon: <AlertTriangle className="w-4 h-4 shrink-0" />,
      text: `${num(attendance.absentStreak.length)} طالب غائب 3 حصص متتالية`,
      to: 'attendance',
    });
  }
  if (overdue) {
    alerts.push({
      tone: 'amber',
      icon: <Wallet className="w-4 h-4 shrink-0" />,
      text: `${num(overdue)} طالب اشتراكهم غير مدفوع الشهر ده`,
      to: 'subscriptions',
    });
  }
  if (canAttendance && students.length && !recorded && weekQ.isSuccess) {
    alerts.push({
      tone: 'amber',
      icon: <CalendarClock className="w-4 h-4 shrink-0" />,
      text: 'لم يُسجَّل حضور اليوم بعد',
      to: 'attendance',
    });
  }
  if (!students.length && !studentsQ.isError) {
    alerts.push({
      tone: 'amber',
      icon: <Users className="w-4 h-4 shrink-0" />,
      text: 'أضف طلابك لتظهر الإحصائيات',
      to: 'students',
    });
  }

  const exportSubs = () => {
    const state = (status?: string) => (status === 'PAID' ? 'مدفوع' : 'غير مدفوع');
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
    <div className="space-y-5">
      {/* Calm welcome header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-main)] truncate">
            أهلاً، {teacherName ? withTitle(teacherName) : 'أستاذنا'}
          </h1>
          <p className={`text-xs sm:text-sm mt-1 ${muted}`}>
            ملخص مباشر للحضور، الطلاب، والتحصيل المالي اليوم
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageStudents && onAddStudent ? (
            <button
              type="button"
              onClick={onAddStudent}
              className="glass-pill-btn min-h-11 px-4 py-2 rounded-full text-xs sm:text-sm font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[var(--accent)]" />
              <span>إضافة طالب</span>
            </button>
          ) : null}
          {canAttendance && onScanQr ? (
            <button
              type="button"
              onClick={onScanQr}
              className="accent-btn min-h-11 px-5 py-2 rounded-full text-xs sm:text-sm font-bold flex items-center gap-2 transition cursor-pointer"
            >
              <QrCode className="w-4 h-4" />
              <span>مسح QR</span>
            </button>
          ) : null}
          {canExams ? (
            <button type="button" onClick={() => onNavigate('academics')} className="glass-pill-btn min-h-11 px-4 py-2 rounded-full text-xs sm:text-sm font-bold flex items-center gap-1.5 cursor-pointer">
              <FileText className="w-4 h-4 text-[var(--accent)]" />
              <span>رصد درجات</span>
            </button>
          ) : null}
        </div>
      </div>

      {queries.some((q) => q.isError) ? (
        <div
          role="alert"
          className="glass-card rounded-2xl p-3.5 border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-200 text-xs font-bold flex flex-wrap items-center justify-between gap-2"
        >
          <span>تعذر تحميل بعض بيانات اللوحة.</span>
          <button
            type="button"
            onClick={() => queries.forEach((q) => q.isError && void q.refetch())}
            className="min-h-9 px-4 rounded-full bg-red-600 text-white cursor-pointer"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : null}

      {/* Getting-started checklist for brand-new teachers */}
      {(() => {
        if (studentsQ.isError || (canAttendance && !weekQ.isSuccess)) return null;
        const hasGroups = students.some((st) => st.groupName);
        const weekHasAttendance = week.some((d) => d && Object.keys(d.entries ?? {}).length > 0);
        const steps = [
          { done: hasGroups, label: 'أضف مجموعة', to: 'students' as DashboardTarget },
          { done: students.length > 0, label: 'أضف طلابك', to: 'students' as DashboardTarget },
          { done: weekHasAttendance, label: 'سجّل أول حضور', to: 'attendance' as DashboardTarget },
        ];
        const doneCount = steps.filter((x) => x.done).length;
        if (doneCount === steps.length || students.length > 15) return null;
        return (
          <section className={`${glassCard} space-y-3`} aria-label="خطوات البداية">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-sm text-[var(--text-main)]">ابدأ في 3 خطوات</h2>
              <span className={`text-[11px] ${muted}`}>{num(doneCount)} من {num(steps.length)}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {steps.map((st, i) => (
                <button
                  key={st.label}
                  type="button"
                  onClick={() => onNavigate(st.to)}
                  disabled={st.done}
                  className={`min-h-11 px-4 py-2 rounded-full text-xs font-bold flex items-center gap-2 transition ${
                    st.done
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 cursor-default'
                      : 'glass-pill-btn cursor-pointer'
                  }`}
                >
                  <span className="tabular-nums">{st.done ? '✓' : num(i + 1)}</span>
                  <span>{st.label}</span>
                </button>
              ))}
            </div>
          </section>
        );
      })()}

      {/* What needs doing today */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <section className={`${glassCard} space-y-2.5`} aria-label="حصص اليوم">
          <h2 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2"><CalendarClock className="w-4 h-4 text-[var(--accent)]" /> حصص اليوم ({num(sessions.filter((s) => !s.cancelled).length)})</h2>
          {sessions.length ? (
            <ul className="space-y-1.5 max-h-44 overflow-y-auto">
              {sessions.map((s) => (
                <li key={s.key}>
                  <button type="button" disabled={s.cancelled || !canAttendance} onClick={() => onNavigate('attendance', s.groupName)} className="w-full min-h-11 px-3 rounded-2xl glass-soft text-xs flex items-center justify-between gap-2 text-start cursor-pointer disabled:cursor-default">
                    <span className="min-w-0"><b dir="auto" className={`block truncate ${s.cancelled ? 'line-through' : ''}`}>{s.groupName}</b><span className={muted}>{s.startTime}</span></span>
                    <span className={`shrink-0 font-bold ${s.cancelled ? 'text-rose-500' : attendance.recordedToday.has(s.groupName) ? 'text-[var(--mint)]' : 'text-[var(--accent)]'}`}>{s.cancelled ? 'اتلغت' : attendance.recordedToday.has(s.groupName) ? 'اتسجلت' : 'سجّل الحضور'}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={`text-xs ${muted}`}>مفيش حصص في الجدول النهارده.</p>
          )}
        </section>
        <section className={`${glassCard} space-y-2.5`} aria-label="غياب اليوم">
          <h2 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2"><Users className="w-4 h-4 text-rose-500" /> غياب اليوم ({num(attendance.absentToday.length)})</h2>
          {attendance.absentToday.length ? (
            <>
              <ul className="text-xs space-y-1 max-h-28 overflow-y-auto">
                {attendance.absentToday.map((s) => <li key={s.rowKey} className="flex justify-between gap-2"><b dir="auto" className="truncate">{s.fullName}</b><span className={`${muted} shrink-0`}>{s.groupName}</span></li>)}
              </ul>
              <button type="button" onClick={() => onNavigate('attendance')} className="w-full min-h-10 rounded-full glass-pill-btn text-xs font-bold cursor-pointer">بلّغ أولياء الأمور</button>
            </>
          ) : (
            <p className={`text-xs ${muted}`}>{recorded ? 'مفيش غياب متسجل النهارده.' : 'لسه ما اتسجلش حضور النهارده.'}</p>
          )}
        </section>
        {canFinance ? (
          <section className={`${glassCard} flex flex-col gap-2.5`} aria-label="تحصيل اليوم">
            <h2 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2"><Wallet className="w-4 h-4 text-[var(--mint)]" /> تحصيل اليوم</h2>
            <div className="text-2xl font-bold tabular-nums">{paidTodayQ.data ? formatCurrency(paidTodayQ.data.reduce((a, x) => a + x.amount, 0)) : '—'}</div>
            <p className={`text-xs ${muted}`}>{paidTodayQ.data ? `${num(paidTodayQ.data.length)} إيصال • ` : ''}لسه عليهم فلوس: {moneyReady ? num(money.unpaid) : '—'} طالب</p>
            <div className="flex gap-2 mt-auto">
              <button type="button" onClick={() => goMoney('today')} className="flex-1 min-h-10 rounded-full glass-pill-btn text-xs font-bold cursor-pointer">كشف اليوم</button>
              <button type="button" onClick={() => goMoney('unpaid')} className="flex-1 min-h-10 rounded-full glass-pill-btn text-xs font-bold cursor-pointer">حصّل دلوقتي</button>
            </div>
          </section>
        ) : null}
      </div>

      {/* Top Row: 12-column Bento Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Live Today Attendance Card (6 cols) */}
        <section className={`${glassCard} lg:col-span-6 flex flex-col justify-between gap-5`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)] text-[11px] font-bold mb-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] animate-pulse" />
                <span>حضور اليوم المباشر</span>
              </div>
              <div className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-[var(--text-main)]">
                {canAttendance
                  ? recorded
                    ? `اتسجل ${num(t.present + t.absent)} من ${num(students.length)}`
                    : 'لم يُسجَّل بعد'
                  : '—'}
              </div>
              <p className={`text-xs mt-1 ${muted}`}>
                {canAttendance
                  ? recorded
                    ? `نسبة الحضور بين المسجلين: ${t.pct}%`
                    : 'اضغط «تحضير سريع الآن» لبدء تسجيل حضور اليوم'
                  : 'عرض الحضور غير متاح لصلاحيتك'}
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl glass-soft flex items-center justify-center shrink-0 text-[var(--accent)]">
              <UserCheck className="w-6 h-6" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="glass-soft rounded-2xl p-3 text-center">
              <div className={`text-[11px] font-medium ${muted}`}>حاضر</div>
              <div className="text-xl font-bold tabular-nums text-[var(--mint)] mt-0.5">{num(t.present)}</div>
            </div>
            <div className="glass-soft rounded-2xl p-3 text-center">
              <div className={`text-[11px] font-medium ${muted}`}>غائب</div>
              <div className="text-xl font-bold tabular-nums text-rose-500 dark:text-rose-400 mt-0.5">{num(t.absent)}</div>
            </div>
            <div className="glass-soft rounded-2xl p-3 text-center">
              <div className={`text-[11px] font-medium ${muted}`}>مجموعة</div>
              <div className="text-xl font-bold tabular-nums text-[var(--text-main)] mt-0.5">{num(attendance.groups.length)}</div>
            </div>
          </div>

          {canAttendance ? (
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="w-full min-h-11 rounded-full glass-pill-btn text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <span>تحضير سريع الآن</span>
              <ArrowUpLeft className="w-4 h-4 text-[var(--accent)]" />
            </button>
          ) : null}
        </section>

        {/* Right 6 cols: 2 KPI Cards + Wide Revenue Progress Card */}
        <div className="lg:col-span-6 grid grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className={`${glassCard} text-start flex flex-col justify-between gap-3 cursor-pointer transition hover:border-[var(--accent-border)]`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span className={`text-xs font-semibold ${muted}`}>الطلاب النشطون</span>
              <span className="w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </span>
            </div>
            <div>
              <div className="text-3xl font-bold tabular-nums text-[var(--text-main)]">{num(students.length)}</div>
              <div className={`text-[11px] mt-1 ${muted}`}>
                {growth.recent ? `+${num(growth.recent)} آخر 30 يوم` : 'إجمالي المسجلين'}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('academics')}
            className={`${glassCard} text-start flex flex-col justify-between gap-3 cursor-pointer transition hover:border-[var(--accent-border)]`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span className={`text-xs font-semibold ${muted}`}>مؤشر الامتحانات</span>
              <span className="w-9 h-9 rounded-full bg-[var(--mint-soft)] text-[var(--mint)] flex items-center justify-center shrink-0">
                <BarChart3 className="w-4 h-4" />
              </span>
            </div>
            <div>
              <div className="text-3xl font-bold tabular-nums text-[var(--text-main)]">
                {exams.list.length ? `${exams.avg}%` : '—'}
              </div>
              <div className={`text-[11px] mt-1 ${muted}`}>
                {exams.list.length ? `متوسط الدرجات • نسبة النجاح ${exams.pass}%` : 'لا توجد نتائج بعد'}
              </div>
            </div>
          </button>

          {/* Wide Revenue & Collection Card — Horizontal Gradient Progress Bar (replaces pie chart) */}
          <button
            type="button"
            onClick={() => onNavigate('subscriptions')}
            className={`${glassCard} col-span-2 text-start flex flex-col gap-3 cursor-pointer transition hover:border-[var(--accent-border)]`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <div className="flex items-center gap-2">
                <span className="w-9 h-9 rounded-full bg-[var(--mint-soft)] text-[var(--mint)] flex items-center justify-center shrink-0">
                  <Wallet className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-sm font-bold text-[var(--text-main)]">الإيرادات والتحصيل المالي</div>
                  <div className={`text-[11px] ${muted}`}>اشتراكات الشهر الحالي</div>
                </div>
              </div>
              <div className="text-end">
                <div className="text-2xl font-bold tabular-nums text-[var(--text-main)]">
                  {moneyReady ? formatCurrency(money.collected) : '—'}
                </div>
                {moneyReady ? (
                    <span className="inline-block text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-full bg-[var(--mint-soft)] text-[var(--mint)]">
                    تحصيل {Math.round(money.pct)}%
                  </span>
                ) : null}
              </div>
            </div>

            {canFinance ? (
              <div className="space-y-2 w-full">
                <div className="h-2.5 w-full rounded-full overflow-hidden glass-soft">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.min(100, Math.max(0, moneyReady ? money.pct : 0))}%`,
                      background: money.pct >= 100 ? 'var(--mint)' : 'linear-gradient(90deg, var(--accent), var(--mint))',
                    }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                  <span className="text-[var(--mint)] font-semibold">مسدّد: {num(money.paid)}</span>
                  <span className={muted}>غير مسدّد: {num(money.unpaid)}</span>
                  <span className={muted}>متبقي: {moneyReady ? formatCurrency(money.remaining) : '—'}</span>
                </div>
              </div>
            ) : (
              <div className={`text-xs ${muted}`}>عرض التحصيل المالي متاح للمدرس والمساعد المخوّل.</div>
            )}
          </button>
        </div>
      </div>

      {/* Bottom Row: Smooth Area Chart (8 cols) + Quick Actions & Active Add-on Chips (4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {canAttendance ? (
          <section className={`${glassCard} xl:col-span-8 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-base flex items-center gap-2 text-[var(--text-main)]">
                  <TrendingUp className="w-4 h-4 text-[var(--accent)]" />
                  <span>حضور آخر 7 أيام</span>
                </h2>
                <p className={`text-xs mt-0.5 ${muted}`}>إجمالي سجلات الحضور حسب الأيام أو المجموعات</p>
              </div>
              <div className="glass-soft inline-flex p-1 rounded-full text-xs font-semibold">
                {([['days', 'الأيام'], ['groups', 'المجموعات']] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={mode === id}
                    onClick={() => setMode(id)}
                    className={`min-h-8 px-3.5 rounded-full transition cursor-pointer ${
                      mode === id ? 'accent-btn' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {chartData.some((d) => d.present + d.absent > 0) ? (
              <div className="h-64 sm:h-72 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 10, right: 20, left: -8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="teacher-att-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={chartColor} stopOpacity={isDark ? 0.22 : 0.18} />
                        <stop offset="100%" stopColor={chartColor} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
                    <XAxis
                      dataKey="name"
                      tick={axisTick}
                      axisLine={false}
                      tickLine={false}
                      interval={0}
                      padding={{ left: 16, right: 16 }}
                      tickFormatter={(v: string) => (v.length > 22 ? `${v.slice(0, 21)}…` : v)}
                    />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? 'rgba(28,25,25,0.92)' : 'rgba(255,255,255,0.95)',
                        borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(24,24,27,0.1)',
                        borderRadius: 16,
                        fontSize: 12,
                        color: isDark ? '#F4F4F5' : '#18181B',
                        direction: 'rtl',
                        backdropFilter: 'blur(16px)',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="present"
                      name="حاضر"
                      stroke={chartColor}
                      strokeWidth={2.5}
                      fill="url(#teacher-att-grad)"
                      isAnimationActive={false}
                      dot={{ r: 4, fill: chartColor, strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: chartColor }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <Empty>لا يوجد حضور مسجَّل خلال آخر 7 أيام.</Empty>
            )}
          </section>
        ) : null}

        {/* Side Column: Quick Actions + Enabled Features Chips */}
        <div className={`${canAttendance ? 'xl:col-span-4' : 'xl:col-span-12'} flex flex-col gap-4`}>
          <section className={`${glassCard} space-y-3`}>
            <h2 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--accent)]" />
              <span>الإجراءات السريعة</span>
            </h2>
            <div className="space-y-2">
              {canExport ? (
              <button
                type="button"
                disabled={!moneyReady}
                onClick={exportSubs}
                className="w-full min-h-11 px-4 rounded-full glass-pill-btn text-xs font-bold flex items-center justify-between transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Download className="w-4 h-4 text-[var(--accent)]" />
                  <span>تصدير Excel</span>
                </span>
                <ArrowUpLeft className="w-3.5 h-3.5 text-[var(--text-subtle)]" />
              </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  try {
                    window.history.replaceState(null, '', '/subscriptions?filter=unpaid');
                  } catch {
                    // ignore
                  }
                  onNavigate('subscriptions');
                }}
                className="w-full min-h-11 px-4 rounded-full glass-pill-btn text-xs font-bold flex items-center justify-between transition cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Percent className="w-4 h-4 text-[var(--accent)]" />
                  <span>كشف المتأخرات</span>
                </span>
                <ArrowUpLeft className="w-3.5 h-3.5 text-[var(--text-subtle)]" />
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    window.history.replaceState(null, '', '/subscriptions?filter=unpaid');
                  } catch {
                    // ignore
                  }
                  onNavigate('subscriptions');
                }}
                className="w-full min-h-11 px-4 rounded-full glass-pill-btn text-xs font-bold flex items-center justify-between transition cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-[var(--mint)]" />
                  <span>تذكير WhatsApp</span>
                </span>
                <ArrowUpLeft className="w-3.5 h-3.5 text-[var(--text-subtle)]" />
              </button>
            </div>
          </section>

          {alerts.length ? (
            <section className={`${glassCard} space-y-2`}>
              <h2 className="font-bold text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>تنبيهات</span>
              </h2>
              {alerts.slice(0, 3).map((a) => (
                <button
                  key={a.text}
                  type="button"
                  onClick={() => onNavigate(a.to)}
                  className={`w-full min-h-10 px-3.5 py-2 rounded-2xl border text-xs font-semibold text-start flex items-center gap-2 cursor-pointer transition ${
                    a.tone === 'red'
                      ? 'bg-rose-500/10 border-rose-500/25 text-rose-600 dark:text-rose-300'
                      : 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                  }`}
                >
                  {a.icon}
                  <span>{a.text}</span>
                </button>
              ))}
            </section>
          ) : null}

          {exams.list.length ? (
            <section className={`${glassCard} space-y-2.5`}>
              <h2 className="font-bold text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>أحدث امتحان</span>
              </h2>
              {exams.list.slice(0, 1).map((x) => (
                <div key={`${x.title}|${x.group}`} className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-[var(--text-main)] truncate">{x.title}</div>
                    <div className={`text-[11px] tabular-nums ${subtle}`}>
                      المتوسط <bdi dir="ltr">{Math.round((x.total / x.n) * x.max * 10) / 10} / {x.max}</bdi>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('academics')}
                    className="shrink-0 px-3 py-1.5 rounded-full bg-[var(--mint-soft)] text-[var(--mint)] font-bold tabular-nums cursor-pointer"
                  >
                    {pctOf(x.passed, x.n)}% نجاح
                  </button>
                </div>
              ))}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
