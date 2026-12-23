import { StudentCardView } from '../components/StudentCardView';
import type { StudentCardData } from '../lib/studentCard';

/** The student's one attendance card, the same for every teacher. Shown only when there is a real enrolment. */
export function AttendanceQr({ card, teachers = 1 }: { card: StudentCardData; teachers?: number }) {
  return (
    <section className="rounded-2xl glass-card p-5 space-y-3" aria-label="بطاقة حضور الطالب">
      <div>
        <h3 className="font-black text-sm">بطاقة حضور الطالب</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {teachers > 1 ? `بطاقة واحدة لكل المدرسين (${teachers})` : 'نفس البطاقة تنفع مع أي مدرس تاني على المنصة'}
        </p>
      </div>
      <StudentCardView student={card} />
    </section>
  );
}
