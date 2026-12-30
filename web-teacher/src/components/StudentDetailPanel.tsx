import { useState, type ReactNode } from 'react';
import { DialogGuard } from './DialogGuard';
import { useQuery } from '@tanstack/react-query';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { Printer, X } from 'lucide-react';
import { METHOD_LABEL } from '../lib/receipt';
import { db } from '../lib/firebase';
import type { Student, Subscription } from '../types/models';
import { countsForStudent, fetchStudentPayments, toCharge } from '../lib/enrollmentApi';
import { groupsLabel, namesOf } from '../lib/groups';
import { formatCurrency, formatDateDMY, formatMonthYearAr } from '../lib/utils';

interface AttRow { id: string; dateKey: string; status: string; group: string }
interface ExamRow { title: string; score: number; max: number; date: string; group: string }

interface Overview {
  subs: Subscription[] | null;
  attendance: AttRow[] | null;
  exams: ExamRow[] | null;
}

/** Every section is optional: staff without a permission simply get `null` for it. */
async function fetchOverview(student: Student): Promise<Overview> {
  const tid = student.teacherId;
  const [subs, att, exams] = await Promise.all([
    getDocs(
      query(collection(db, 'subscriptions'), where('teacherId', '==', tid), where('studentId', '==', student.id), orderBy('monthKey', 'desc'), limit(8))
    ).catch(() => null),
    getDocs(
      query(collection(db, 'attendance'), where('teacherId', '==', tid), where('studentId', '==', student.id), orderBy('dateKey', 'desc'), limit(30))
    ).catch(() => null),
    getDocs(
      query(collection(db, 'exam_results'), where('teacherId', '==', tid), where('studentId', '==', student.id), orderBy('createdAt', 'desc'), limit(10))
    ).catch(() => null),
  ]);
  return {
    subs: subs ? subs.docs.map((d) => toCharge(d.id, d.data())).filter(countsForStudent) : null,
    attendance: att ? att.docs.map((d) => ({ id: d.id, dateKey: String(d.data().dateKey), status: String(d.data().status), group: String(d.data().groupName ?? '') })) : null,
    exams: exams
      ? exams.docs.map((d) => {
          const e = d.data();
          return { title: String(e.examTitle ?? ''), score: Number(e.score) || 0, max: Number(e.maxScore) || 0, date: String(e.examDateLabel ?? ''), group: String(e.groupName ?? '') };
        })
      : null,
  };
}

const ATT_LABEL: Record<string, { label: string; cls: string }> = {
  PRESENT: { label: 'حاضر', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  LATE: { label: 'متأخر', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  ABSENT: { label: 'غائب', cls: 'bg-red-500/15 text-red-700 dark:text-red-300' },
  EXCUSED: { label: 'بعذر', cls: 'bg-slate-500/15 text-slate-700 dark:text-slate-300' },
};
const SUB_LABEL: Record<string, { label: string; cls: string }> = {
  PAID: { label: 'مسدد', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  UNPAID: { label: 'غير مدفوع', cls: 'bg-red-500/15 text-red-700 dark:text-red-300' },
};

const sectionCls = 'p-4 rounded-2xl glass-card space-y-3';
const pill = 'px-2 py-0.5 rounded-lg text-[11px] font-bold';
const empty = <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد بيانات بعد.</p>;

export function StudentDetailPanel({
  student,
  actions,
  onPrint,
  onClose,
}: {
  student: Student;
  /** Full set of action buttons (links, WhatsApp, edit, delete) built by the portal. */
  actions: ReactNode;
  /** Prints the receipt of a paid month. */
  onPrint: (charge: Subscription) => void;
  onClose: () => void;
}) {
  const q = useQuery({
    queryKey: ['student-overview', student.teacherId, student.id],
    queryFn: () => fetchOverview(student),
    staleTime: 60 * 1000,
  });
  // the whole receipts log, cancelled ones included, is read only when it is opened
  const [showLog, setShowLog] = useState(false);
  const log = useQuery({
    queryKey: ['student-overview', student.teacherId, student.id, 'receipts'],
    queryFn: () => fetchStudentPayments(student.teacherId, student.id, 50),
    enabled: showLog,
    staleTime: 60 * 1000,
  });
  const data = q.data;
  const attendance = data?.attendance ?? [];
  const attended = attendance.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length;

  return (
    <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`بيانات الطالب ${student.fullName}`}
        className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto bg-[var(--bg-base)] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 border border-[var(--glass-border)]"
        onClick={(e) => e.stopPropagation()}
      >
        <DialogGuard onClose={onClose} />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 dir="auto" className="font-black text-lg truncate">{student.fullName}</h2>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {student.status === 'INACTIVE' ? 'موقوف · ' : ''}{groupsLabel(student)} · {student.gradeLevel}{student.namesOnly ? '' : ` · ${formatCurrency(student.monthlyFee)} شهرياً`}
            </div>
            <div dir="ltr" className="text-xs text-slate-500 dark:text-slate-400 text-end mt-0.5">
              {student.namesOnly ? '' : student.guardianPhone || student.phone || 'بدون هاتف'}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-w-10 min-h-10 flex items-center justify-center rounded-xl bg-[var(--glass-bg-soft)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <section className={sectionCls}>
          <h3 className="font-bold text-sm">أكواد الدخول</h3>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] font-bold">
              كود الطالب: <span dir="ltr" className="font-mono">{student.joinCode}</span>
            </span>
            {(student.cardId || student.cardIds?.[0]) ? (
              <span className="px-3 py-1.5 rounded-xl bg-[var(--glass-bg-soft)] font-bold">
                رقم البطاقة: <span dir="ltr" className="font-mono">{student.cardId || student.cardIds?.[0]}</span>
              </span>
            ) : null}
            {student.guardianCode ? (
              <span className="px-3 py-1.5 rounded-xl bg-[var(--glass-bg-soft)] font-bold">
                كود ولي الأمر: <span dir="ltr" className="font-mono">{student.guardianCode}</span>
              </span>
            ) : null}
          </div>
        </section>

        <section className={sectionCls}>
          <h3 className="font-bold text-sm">الإجراءات والروابط</h3>
          <div className="flex flex-wrap gap-2 text-xs">{actions}</div>
        </section>

        {q.isLoading ? (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400" aria-busy="true">جارٍ تحميل بيانات الطالب...</div>
        ) : (
          <>
            <section className={sectionCls}>
              <h3 className="font-bold text-sm">الاشتراكات والإيصالات</h3>
              {data?.subs === null ? (
                <p className="text-xs text-slate-500">لا تملك صلاحية عرض المدفوعات.</p>
              ) : data?.subs.length ? (
                <ul className="divide-y divide-[var(--glass-border)] text-xs">
                  {data.subs.map((s) => (
                    <li key={s.id} className="py-2 flex items-center justify-between gap-2">
                      <span className="font-bold">
                        {formatMonthYearAr(s.monthKey)}
                        {s.kind === 'EXTRA_GROUP' ? ` - رسوم مجموعة قديمة (${s.groupName})` : ''}
                        {s.receiptNumber ? <span dir="ltr" className="block font-normal text-[11px] text-slate-500 text-right">{s.receiptNumber}</span> : null}
                      </span>
                      <span className="tabular-nums">
                        {formatCurrency(s.amount)}
                        {s.discount ? <span className="text-slate-500"> (بعد خصم {formatCurrency(s.discount)})</span> : null}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className={`${pill} ${SUB_LABEL[s.status]?.cls ?? ''}`}>{SUB_LABEL[s.status]?.label ?? s.status}</span>
                        {s.status === 'PAID' && s.receiptNumber ? (
                          <button type="button" onClick={() => onPrint(s)} aria-label={`طباعة إيصال ${formatMonthYearAr(s.monthKey)}`} className="w-9 h-9 rounded-lg bg-[var(--glass-bg-soft)] flex items-center justify-center cursor-pointer">
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                empty
              )}
              {data?.subs === null ? null : !showLog ? (
                <button type="button" onClick={() => setShowLog(true)} className="min-h-10 px-3 rounded-xl border border-[var(--glass-border)] text-xs font-bold cursor-pointer">سجل الإيصالات كله</button>
              ) : log.isError ? (
                <p role="alert" className="text-xs font-bold text-red-600">تعذر تحميل السجل.</p>
              ) : !log.data ? (
                <p className="text-xs text-slate-500" aria-busy="true">جارٍ التحميل...</p>
              ) : log.data.length ? (
                <ul className="rounded-xl border border-[var(--glass-border)] divide-y divide-[var(--glass-border)] text-xs" aria-label="سجل الإيصالات">
                  {log.data.map((x) => (
                    <li key={x.id} className="p-2.5 flex items-start justify-between gap-2">
                      <span>
                        <b dir="ltr">{x.receiptNumber}</b>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">{formatMonthYearAr(x.monthKey)} · {METHOD_LABEL[x.method] ?? x.method} · {formatDateDMY(x.paidDate)}</span>
                        {x.status === 'CANCELLED' ? <span className="block text-[11px] font-bold text-red-600 dark:text-red-300">ملغية: {x.cancelReason || 'بدون سبب'}</span> : null}
                      </span>
                      <span className={`font-bold tabular-nums ${x.status === 'CANCELLED' ? 'line-through text-slate-500' : ''}`}>{formatCurrency(x.amount)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">لا توجد إيصالات.</p>
              )}
            </section>

            <section className={sectionCls}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-sm">الحضور (آخر 30 حصة مسجّلة)</h3>
                {attendance.length ? (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    حضر {attended} من {attendance.length}
                  </span>
                ) : null}
              </div>
              {data?.attendance === null ? (
                <p className="text-xs text-slate-500">لا تملك صلاحية عرض الحضور.</p>
              ) : attendance.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {attendance.map((a) => (
                    <span key={a.id} className={`${pill} ${ATT_LABEL[a.status]?.cls ?? ''}`}>
                      {formatDateDMY(a.dateKey)} · {namesOf(student).length > 1 && a.group ? `${a.group} · ` : ''}{ATT_LABEL[a.status]?.label ?? a.status}
                    </span>
                  ))}
                </div>
              ) : (
                empty
              )}
            </section>

            <section className={sectionCls}>
              <h3 className="font-bold text-sm">الدرجات</h3>
              {data?.exams === null ? (
                <p className="text-xs text-slate-500">لا تملك صلاحية عرض الدرجات.</p>
              ) : data?.exams.length ? (
                <ul className="divide-y divide-[var(--glass-border)] text-xs">
                  {data.exams.map((e, i) => (
                    <li key={`${e.title}-${i}`} className="py-2 flex items-center justify-between gap-2">
                      <span dir="auto" className="font-bold truncate">{e.title}</span>
                      <span className="text-slate-500 dark:text-slate-400 shrink-0">{namesOf(student).length > 1 && e.group ? `${e.group} · ` : ''}{e.date}</span>
                      <span dir="ltr" className="tabular-nums font-bold shrink-0">{e.score} / {e.max}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                empty
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
