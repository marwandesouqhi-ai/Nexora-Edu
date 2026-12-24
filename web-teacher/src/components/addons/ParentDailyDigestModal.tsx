import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Eye, EyeOff, MessageCircle } from 'lucide-react';
import type { Student, Subscription } from '../../types/models';
import { fetchAttendanceSession, fetchExams } from '../../lib/firestoreApi';
import { monthSubsQuery, rosterQuery } from '../../lib/rosterCache';
import { fetchDailyDigestLog, markDigestSent } from '../../lib/addonsApi';
import { dailyDigestMessage, digestAttendanceLabel, type DigestAttendance } from '../../lib/whatsappTemplates';
import { openWhatsApp, todayDateKey } from '../../lib/utils';
import { userMessage } from '../../lib/userMessage';
import { attendanceSlot, groupRows, inGroup, namesOf } from '../../lib/groups';
import { AddonModal, addonGhostBtn, addonInput } from './AddonModal';

type SentFilter = 'all' | 'unsent' | 'sent';

/** Per-student daily WhatsApp summary for guardians. Data is read only when this dialog is opened. */
export function ParentDailyDigestModal({
  teacherId,
  teacherName,
  centerName,
  cryptoKey,
  canSend,
  onClose,
  onToast,
}: {
  teacherId: string;
  teacherName: string;
  centerName?: string | null;
  cryptoKey: CryptoKey | null;
  /** false when the viewer (assistant) may not send group messages. */
  canSend: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const qc = useQueryClient();
  const [dateKey, setDateKey] = useState(todayDateKey());
  const monthKey = dateKey.slice(0, 7);
  const [group, setGroup] = useState('الكل');
  const [filter, setFilter] = useState<SentFilter>('all');
  const [preview, setPreview] = useState<string | null>(null);

  const studentsQ = useQuery(rosterQuery(teacherId, cryptoKey));
  const sessionQ = useQuery({
    queryKey: ['digest-attendance', teacherId, dateKey],
    queryFn: () => fetchAttendanceSession(teacherId, dateKey),
    staleTime: 60 * 1000,
  });
  const subsQ = useQuery(monthSubsQuery(teacherId, monthKey));
  const examsQ = useQuery({
    queryKey: ['dash-exams', teacherId],
    queryFn: () => fetchExams(teacherId),
    staleTime: 60 * 1000,
  });
  const sentQ = useQuery({
    queryKey: ['digest-log', teacherId, dateKey],
    queryFn: () => fetchDailyDigestLog(teacherId, dateKey),
    staleTime: 30 * 1000,
  });

  const students = useMemo(() => (studentsQ.data ?? []).filter((s) => !s.isDeleted && s.status !== 'INACTIVE'), [studentsQ.data]);
  const groups = useMemo(() => ['الكل', ...Array.from(new Set(students.flatMap(namesOf))).sort()], [students]);
  const sentSet = useMemo(() => new Set(sentQ.data ?? []), [sentQ.data]);
  const subByStudent = useMemo(() => {
    const m = new Map<string, Subscription>();
    // one unpaid charge is enough to say the month is not settled
    (subsQ.data ?? []).forEach((s) => (s.status === 'UNPAID' || !m.has(s.studentId)) && m.set(s.studentId, s));
    return m;
  }, [subsQ.data]);

  const rows = useMemo(() => {
    return students
      .filter((s) => inGroup(s, group))
      .map((s) => {
        const marks = groupRows([s], group).map((r) => attendanceSlot(sessionQ.data, r).entry?.status);
        // of two classes in one day the parent is told about the missed one
        const attendance = (['ABSENT', 'LATE', 'PRESENT', 'EXCUSED'].find((m) => marks.includes(m as never)) ?? null) as DigestAttendance;
        const exams = (examsQ.data ?? [])
          .filter((e) => e.studentId === s.id && e.examDateLabel === dateKey)
          .map((e) => ({ title: e.examTitle, score: e.score, maxScore: e.maxScore }));
        const subscription = subByStudent.get(s.id)?.status ?? null;
        const message = dailyDigestMessage({
          centerName,
          teacherName,
          studentName: s.fullName,
          dateKey,
          attendance,
          exams,
          monthKey,
          subscription,
          code: s.joinCode,
        });
        return { s, attendance, exams, subscription, message, sent: sentSet.has(s.id) };
      })
      .filter((r) => (filter === 'all' ? true : filter === 'sent' ? r.sent : !r.sent));
  }, [students, group, sessionQ.data, examsQ.data, subByStudent, dateKey, monthKey, centerName, teacherName, sentSet, filter]);

  const withGuardian = students.filter((s) => s.guardianPhone).length;
  const sentToday = students.filter((s) => sentSet.has(s.id)).length;
  const loading = studentsQ.isLoading || sessionQ.isLoading || subsQ.isLoading || examsQ.isLoading;

  const send = async (s: Student, message: string) => {
    openWhatsApp(s.guardianPhone, message);
    try {
      await markDigestSent(teacherId, dateKey, s.id);
      await qc.invalidateQueries({ queryKey: ['digest-log', teacherId, dateKey] });
    } catch (e) {
      onToast(userMessage(e, 'تم فتح واتساب لكن تعذر تسجيل الإرسال'));
    }
  };

  const copy = async (message: string) => {
    try {
      await navigator.clipboard.writeText(message);
      onToast('تم نسخ الرسالة');
    } catch {
      onToast('تعذر النسخ، افتح المعاينة وانسخ يدوياً');
    }
  };

  const subLabel = (v: Subscription['status'] | null) =>
    v === 'PAID' ? 'مسدّد' : v === 'UNPAID' ? 'غير مسدّد' : 'غير مسجّل';

  return (
    <AddonModal title="ملخص واتساب يومي لولي الأمر" onClose={onClose} wide>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="space-y-1">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">التاريخ</span>
          <input type="date" className={addonInput} value={dateKey} max={todayDateKey()} onChange={(e) => e.target.value && setDateKey(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">المجموعة</span>
          <select className={addonInput} value={group} onChange={(e) => setGroup(e.target.value)}>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">الحالة</span>
          <select className={addonInput} value={filter} onChange={(e) => setFilter(e.target.value as SentFilter)}>
            <option value="all">الكل</option>
            <option value="unsent">لم يُرسل</option>
            <option value="sent">تم الإرسال</option>
          </select>
        </label>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        {[
          ['إجمالي الطلاب', students.length],
          ['لديه رقم ولي أمر', withGuardian],
          ['تم الإرسال اليوم', sentToday],
        ].map(([label, n]) => (
          <div key={label as string} className="rounded-xl bg-[var(--glass-bg-soft)] p-2.5">
            <div className="font-black text-lg text-[var(--accent)]">{n}</div>
            <div className="text-slate-500 dark:text-slate-400">{label}</div>
          </div>
        ))}
      </div>

      {loading ? <p className="text-xs text-slate-500">جارٍ تحميل بيانات اليوم...</p> : null}
      {studentsQ.isError ? <p className="text-xs text-red-600 font-bold">تعذر تحميل الطلاب</p> : null}
      {!loading && rows.length === 0 ? <p className="text-xs text-slate-500">لا يوجد طلاب مطابقون.</p> : null}

      <div className="space-y-2">
        {rows.map(({ s, attendance, exams, subscription, message, sent }) => (
          <div key={s.id} className="rounded-2xl border border-[var(--glass-border)] bg-slate-50 dark:bg-[var(--bg-base)] p-3 space-y-2">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div className="min-w-0">
                <div className="font-bold text-sm text-slate-900 dark:text-white truncate">{s.fullName}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{s.groupName}</div>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                <span className="px-2 py-0.5 rounded-full bg-[var(--accent)]/10 text-[var(--accent)]">{digestAttendanceLabel(attendance)}</span>
                {exams.length ? (
                  <span className="px-2 py-0.5 rounded-full bg-[var(--accent)]/10 text-[var(--accent)]">
                    {exams.map((e) => `${e.score}/${e.maxScore}`).join(' · ')}
                  </span>
                ) : null}
                <span className="px-2 py-0.5 rounded-full bg-slate-200 dark:bg-[var(--glass-bg)] text-slate-700 dark:text-slate-200">اشتراك: {subLabel(subscription)}</span>
                {sent ? <span className="px-2 py-0.5 rounded-full bg-[#22C55E]/15 text-[#16A34A]">تم الإرسال ✓</span> : null}
              </div>
            </div>

            {preview === s.id ? (
              <pre dir="rtl" className="whitespace-pre-wrap text-xs leading-relaxed rounded-xl bg-[var(--glass-bg)] backdrop-blur-xl p-3 border border-[var(--glass-border)]">
                {message}
              </pre>
            ) : null}

            {s.guardianPhone ? (
              <div className="flex gap-2 flex-wrap">
                <button type="button" aria-label={`معاينة رسالة ${s.fullName}`} className={addonGhostBtn} onClick={() => setPreview(preview === s.id ? null : s.id)}>
                  {preview === s.id ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  <span>معاينة</span>
                </button>
                <button type="button" aria-label={`نسخ رسالة ${s.fullName}`} className={addonGhostBtn} onClick={() => void copy(message)}>
                  <Copy className="w-4 h-4" />
                  <span>نسخ</span>
                </button>
                <button
                  type="button"
                  aria-label={`إرسال واتساب لولي أمر ${s.fullName}`}
                  disabled={!canSend}
                  className="min-h-11 px-4 py-2.5 rounded-xl font-bold text-sm bg-[#15803D] text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                  onClick={() => void send(s, message)}
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{sent ? 'إعادة الإرسال' : 'إرسال واتساب'}</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-amber-600 dark:text-amber-300">لا يوجد رقم ولي أمر</span>
                <button type="button" disabled className={`${addonGhostBtn} opacity-50 cursor-not-allowed`}>
                  إرسال واتساب
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        يتم الإرسال عبر واتساب المعلم مباشرةً (wa.me) مجاناً بدون رسوم رسائل خارجية.
      </p>
    </AddonModal>
  );
}
