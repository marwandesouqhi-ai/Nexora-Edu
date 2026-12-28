import { CheckCircle2, Link2, Printer, X } from 'lucide-react';
import { DialogGuard } from './DialogGuard';
import type { Student } from '../types/models';
import { printCards, type CardBrand } from '../lib/studentCard';
import { guardianUidsOf } from '../lib/utils';
import { StudentCardView } from './StudentCardView';

const shell = 'no-print fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4';
const panel = 'w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto bg-[var(--bg-base)] border border-[var(--glass-border)] rounded-t-3xl sm:rounded-3xl p-5 space-y-4';

function Close({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" onClick={onClose} aria-label="إغلاق" className="min-w-10 min-h-10 flex items-center justify-center rounded-xl bg-[var(--glass-bg-soft)] cursor-pointer shrink-0">
      <X className="w-4 h-4" />
    </button>
  );
}

export function StudentCardModal({ student, brand, onInvite, onClose }: { student: Student; brand?: CardBrand | null; onInvite?: () => void; onClose: () => void }) {
  const linked = Boolean(student.studentUid || guardianUidsOf(student).length);
  return (
    <div className={shell} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`بطاقة ${student.fullName}`} className={panel} onClick={(e) => e.stopPropagation()}>
        <DialogGuard onClose={onClose} />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-black text-lg">بطاقة حضور الطالب</h2>
            <p dir="auto" className="text-xs text-slate-500 dark:text-slate-400 truncate">{student.fullName}</p>
          </div>
          <Close onClose={onClose} />
        </div>
        <StudentCardView student={student} brand={brand} />
        {linked ? (
          <p className="rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 p-3 text-xs font-bold flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> الطالب مربوط بحساب، فنفس البطاقة شغالة عند كل مدرسينه على المنصة.
          </p>
        ) : (
          <div className="rounded-xl bg-amber-500/10 text-amber-800 dark:text-amber-200 p-3 text-xs space-y-2">
            <p className="font-bold">البطاقة شغالة عندك من دلوقتي. لسه مش مربوطة بحساب.</p>
            <p>لو الطالب مع مدرس تاني على المنصة، ابعتله دعوة ويدخل بنفس حسابه، فتبقى بطاقة واحدة للكل. واللي مطبوعة هتفضل شغالة.</p>
            {onInvite ? (
              <button type="button" onClick={onInvite} className="min-h-10 px-3 rounded-xl bg-amber-500 text-slate-950 font-bold inline-flex items-center gap-1.5 cursor-pointer">
                <Link2 className="w-4 h-4" /> إرسال دعوة ربط
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

/** The cards of the students just imported: all on A4, or one by one. */
export function StudentCardsList({ students, brand, onOpen }: { students: Student[]; brand?: CardBrand | null; onOpen: (s: Student) => void }) {
  return (
    <div className="space-y-2">
      <button type="button" onClick={() => void printCards(students, 'A4', brand)} className="w-full min-h-11 rounded-xl accent-btn font-bold text-xs flex items-center justify-center gap-2 cursor-pointer">
        <Printer className="w-4 h-4" /> طباعة بطاقاتهم كلها على A4 ({students.length})
      </button>
      <ul className="max-h-48 overflow-y-auto rounded-xl border border-[var(--glass-border)] divide-y divide-[var(--glass-border)] text-xs">
        {students.map((s) => (
          <li key={s.id} className="px-3 py-1.5 flex items-center justify-between gap-2">
            <span dir="auto" className="font-bold min-w-0 truncate">{s.fullName}</span>
            <button type="button" onClick={() => onOpen(s)} className="min-h-9 px-3 rounded-lg bg-[var(--glass-bg-soft)] font-bold cursor-pointer shrink-0">البطاقة</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
