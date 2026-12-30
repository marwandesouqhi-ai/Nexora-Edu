import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, Users, UserPlus, Wallet, X } from 'lucide-react';
import { fetchPaymentSettings } from '../lib/directPaymentsApi';
import { countActiveStudents, fetchStudentGroupNames } from '../lib/firestoreApi';
import { greeting } from '../lib/welcome';

/** Shown to a new teacher until they close it: three first steps, ticked from what the workspace really has. */
export function TeacherWelcome({
  teacherId,
  name,
  email,
  onPaymentMethods,
  onNewGroup,
  onNewStudent,
  onClose,
}: {
  teacherId: string;
  name: string;
  email: string;
  onPaymentMethods: () => void;
  onNewGroup: () => void;
  onNewStudent: () => void;
  onClose: () => void;
}) {
  const fresh = { staleTime: 15_000, refetchOnMount: 'always' as const, retry: false };
  const pay = useQuery({ queryKey: ['welcome-pay', teacherId], queryFn: () => fetchPaymentSettings(teacherId), ...fresh });
  const groups = useQuery({ queryKey: ['ws-groups', teacherId], queryFn: () => fetchStudentGroupNames(teacherId).catch(() => []), ...fresh });
  const students = useQuery({ queryKey: ['ws-count', teacherId], queryFn: () => countActiveStudents(teacherId), ...fresh });

  const steps = [
    { icon: Wallet, title: 'ضيف طرق استلام الدفع', text: 'رقم InstaPay أو المحفظة اللي الطلاب هيحوّلوا عليها.', go: onPaymentMethods, label: 'ضيف طريقة', done: Boolean(pay.data?.instapay || pay.data?.wallets?.length) },
    { icon: Users, title: 'اعمل أول مجموعة', text: 'المجموعة بتتعمل مع أول طالب فيها.', go: onNewGroup, label: 'مجموعة جديدة', done: Boolean(groups.data?.length) },
    { icon: UserPlus, title: 'ضيف أول طالب', text: 'واحد واحد، أو من ملف إكسل مرة واحدة.', go: onNewStudent, label: 'ضيف طالب', done: Boolean(students.data) },
  ];
  const done = steps.filter((s) => s.done).length;
  /** Until all three reads answer, "0 من 3" would be a lie: the workspace may already have everything. */
  const checking = pay.isLoading || groups.isLoading || students.isLoading;

  return (
    <section aria-label="الترحيب" className="rounded-[26px] glass-card p-5 space-y-4 border border-[var(--accent-border)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-black text-lg text-[var(--text-main)] break-words">{greeting(name, email)}</h2>
          <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
            تلات خطوات وتبدأ شغلك. أول 15 يوم مجانًا، وفلوس الطلاب بتوصلك إنت مباشرة.{' '}
            <a href="/for-teachers" target="_blank" rel="noopener" className="font-bold text-[var(--accent)] hover:underline">اعرف أكتر عن المنصة</a>
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="إغلاق الترحيب" className="w-11 h-11 shrink-0 flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--glass-bg-soft)] cursor-pointer">
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex items-center gap-3 text-xs font-bold">
        <div role="progressbar" aria-label="تقدم البداية" aria-valuemin={0} aria-valuemax={3} aria-valuenow={done} className="flex-1 h-2 rounded-full bg-[var(--glass-bg-soft)] overflow-hidden">
          <div className="h-full rounded-full bg-[var(--accent)] transition-all" style={{ width: `${(done / 3) * 100}%` }} />
        </div>
        <span className="tabular-nums">{checking ? 'جارٍ التحقق…' : `${done} من 3`}</span>
      </div>

      <ol className="grid gap-2.5 md:grid-cols-3">
        {steps.map((s) => (
          <li key={s.title} className="rounded-2xl bg-[var(--glass-bg-soft)] p-3.5 flex flex-col gap-2.5">
            <div className="flex items-start gap-2.5">
              <span className={`w-9 h-9 rounded-xl shrink-0 flex items-center justify-center ${s.done ? 'bg-emerald-600 text-white' : 'bg-[var(--accent-soft)] text-[var(--accent)]'}`}>
                {s.done ? <Check className="w-5 h-5" aria-hidden="true" /> : <s.icon className="w-5 h-5" aria-hidden="true" />}
              </span>
              <div className="min-w-0">
                <div className="font-black text-sm">{s.title}</div>
                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">{s.text}</p>
              </div>
            </div>
            {checking ? (
              <span className="mt-auto min-h-11 flex items-center justify-center text-xs font-bold text-[var(--text-muted)]" aria-busy="true">…</span>
            ) : s.done ? (
              <span className="mt-auto min-h-11 flex items-center justify-center text-xs font-black text-emerald-700 dark:text-emerald-300">تمت</span>
            ) : (
              <button type="button" onClick={s.go} className="mt-auto min-h-11 px-4 rounded-xl accent-btn text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer">
                {s.label}
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ol>
      {!checking && done === 3 ? (
        <button type="button" onClick={onClose} className="w-full min-h-11 rounded-xl accent-btn text-sm font-black cursor-pointer">كله تمام، ابدأ الشغل</button>
      ) : null}
    </section>
  );
}
