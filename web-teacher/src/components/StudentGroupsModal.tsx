import { useState } from 'react';
import { DialogGuard } from './DialogGuard';
import { X } from 'lucide-react';
import type { Student } from '../types/models';
import { addStudentToGroup, removeStudentFromGroup, transferStudentGroup, type GroupState } from '../lib/enrollmentApi';
import { cleanGroupName, groupsOf, namesOf } from '../lib/groups';
import { formatCurrency } from '../lib/utils';
import { userMessage } from '../lib/userMessage';

const field =
  'w-full px-3 py-2.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-sm outline-none focus:border-[var(--accent-border)]';
const small = 'min-h-10 px-3 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60';

/** The groups of one student: join another one, move between two, or leave one. Old attendance and grades stay where they were. */
export function StudentGroupsModal({
  student,
  groups,
  onChanged,
  onClose,
}: {
  student: Student;
  groups: string[];
  onChanged: (next: GroupState, message: string) => void;
  onClose: () => void;
}) {
  const [target, setTarget] = useState('');
  const [moving, setMoving] = useState<string | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const mine = groupsOf(student);
  const others = groups.filter((g) => !namesOf(student).includes(g));

  const run = async (work: () => Promise<GroupState>, message: string) => {
    setBusy(true);
    setErr('');
    try {
      onChanged(await work(), message);
      setTarget('');
      setMoving(null);
      setMoveTo('');
      setRemoving(null);
    } catch (e) {
      setErr(userMessage(e, 'تعذر تعديل المجموعات'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => (busy ? undefined : onClose())}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`مجموعات ${student.fullName}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[92vh] overflow-y-auto glass-card rounded-3xl p-5 space-y-4"
      >
        <DialogGuard onClose={onClose} locked={busy} />
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-black text-base">مجموعات الطالب</h3>
            <p dir="auto" className="text-xs text-slate-500 dark:text-slate-400">
              {student.fullName}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق" className="min-w-10 min-h-10 flex items-center justify-center rounded-xl hover:bg-[var(--glass-bg-soft)] cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs rounded-xl bg-[var(--accent-soft)] px-3 py-2">
          الاشتراك الشهري <b>{formatCurrency(student.monthlyFee)}</b>، وثابت مهما كان عدد المجموعات.
        </p>

        <ul className="space-y-2">
          {mine.length === 0 ? <li className="text-xs text-slate-500">الطالب مش في أي مجموعة.</li> : null}
          {mine.map((g) => (
            <li key={g.id} className="rounded-2xl bg-[var(--glass-bg-soft)] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span dir="auto" className="font-bold text-sm">{g.name}</span>
                <div className="flex gap-1.5">
                  <button type="button" disabled={busy} onClick={() => { setMoving(moving === g.id ? null : g.id); setRemoving(null); }} className={`${small} border border-[var(--accent-border)] text-[var(--accent)]`}>
                    نقل
                  </button>
                  <button type="button" disabled={busy} onClick={() => { setRemoving(removing === g.id ? null : g.id); setMoving(null); }} className={`${small} border border-red-500/30 text-red-600 dark:text-red-400`}>
                    إزالة
                  </button>
                </div>
              </div>
              {moving === g.id ? (
                <div className="flex gap-2">
                  <input value={moveTo} onChange={(e) => setMoveTo(e.target.value)} list="student-other-groups" placeholder="المجموعة الجديدة" aria-label="النقل إلى مجموعة" className={field} />
                  <button
                    type="button"
                    disabled={busy || !cleanGroupName(moveTo)}
                    onClick={() => void run(() => transferStudentGroup(student.id, g.id, cleanGroupName(moveTo)), 'تم نقل الطالب، وحضوره ودرجاته القديمة محفوظة في مجموعتها')}
                    className={`${small} accent-btn shrink-0`}
                  >
                    تأكيد النقل
                  </button>
                </div>
              ) : null}
              {removing === g.id ? (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span>هيخرج من المجموعة، وسجله القديم محفوظ.</span>
                  <button type="button" disabled={busy} onClick={() => void run(() => removeStudentFromGroup(student.id, g.id), 'تمت إزالة الطالب من المجموعة')} className={`${small} bg-red-600 text-white shrink-0`}>
                    تأكيد الإزالة
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>

        <div className="space-y-2 pt-3 border-t border-[var(--glass-border)]">
          <h4 className="font-bold text-sm">إضافة لمجموعة تانية</h4>
          <input value={target} onChange={(e) => setTarget(e.target.value)} list="student-other-groups" placeholder="اختار مجموعة أو اكتب اسم جديد" aria-label="المجموعة المضافة" className={field} />
          <button
            type="button"
            disabled={busy || !cleanGroupName(target)}
            onClick={() => void run(() => addStudentToGroup(student.id, cleanGroupName(target)), 'تمت إضافة الطالب للمجموعة')}
            className="w-full min-h-11 rounded-xl accent-btn font-bold text-sm cursor-pointer disabled:opacity-60"
          >
            {busy ? 'جارٍ الحفظ...' : 'إضافة للمجموعة'}
          </button>
          <datalist id="student-other-groups">
            {others.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </div>
        {err ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{err}</p> : null}
      </div>
    </div>
  );
}
