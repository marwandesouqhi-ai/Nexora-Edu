import { useState } from 'react';
import { DialogGuard } from './DialogGuard';
import { X } from 'lucide-react';
import type { Student } from '../types/models';
import { setMonthlyFee } from '../lib/enrollmentApi';
import { groupsLabel } from '../lib/groups';
import { formatCurrency } from '../lib/utils';
import { userMessage } from '../lib/userMessage';

/** Changes what one student pays this teacher each month. Groups never do that. */
export function FeeModal({
  student,
  onChanged,
  onClose,
}: {
  student: Student;
  onChanged: (monthlyFee: number, message: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(String(student.monthlyFee));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fee = Number(value);
  const bad = value.trim() === '' || !(fee >= 0 && fee <= 100000);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bad) return setErr('أدخل قيمة اشتراك صحيحة (من 0 إلى 100000).');
    setBusy(true);
    setErr('');
    try {
      const r = await setMonthlyFee(student.id, fee);
      onChanged(
        r.monthlyFee,
        r.monthPaid ? 'تم تغيير الاشتراك. الشهر الحالي مدفوع، فالقيمة الجديدة من الشهر الجاي' : 'تم تغيير الاشتراك، والمطلوب عن الشهر الحالي اتحدّث'
      );
    } catch (x) {
      setErr(userMessage(x, 'تعذر تغيير قيمة الاشتراك'));
      setBusy(false);
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => (busy ? undefined : onClose())}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label="تغيير قيمة الاشتراك"
        onSubmit={(e) => void save(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm glass-card rounded-3xl p-5 space-y-4"
      >
        <DialogGuard onClose={onClose} locked={busy} />
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-black text-base">تغيير قيمة الاشتراك</h3>
            <p dir="auto" className="text-xs text-slate-500 dark:text-slate-400">
              {student.fullName} • {groupsLabel(student)}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق" className="min-w-10 min-h-10 flex items-center justify-center rounded-xl hover:bg-[var(--glass-bg-soft)] cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div>
          <label htmlFor="fee-value" className="block text-xs font-bold mb-1">الاشتراك الشهري (ج.م)</label>
          <input
            id="fee-value"
            type="number"
            min={0}
            max={100000}
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-sm outline-none focus:border-[var(--accent-border)]"
          />
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
            الحالي {formatCurrency(student.monthlyFee)}. القيمة واحدة لكل مجموعات الطالب، والشهر المدفوع مش بيتغير.
          </p>
        </div>
        {err ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{err}</p> : null}
        <button type="submit" disabled={busy || bad || fee === student.monthlyFee} className="w-full min-h-11 rounded-xl accent-btn font-bold text-sm cursor-pointer disabled:opacity-60">
          {busy ? 'جارٍ الحفظ...' : 'حفظ القيمة الجديدة'}
        </button>
      </form>
    </div>
  );
}
