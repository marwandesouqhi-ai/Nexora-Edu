import { CheckCircle2, CreditCard, Link2, MessageCircle, UserPlus, X } from 'lucide-react';
import { DialogGuard } from './DialogGuard';
import type { Student } from '../types/models';

/** Shown right after a new student is saved: the account, codes and QR are ready, now send them on WhatsApp. */
export function StudentReadySheet({
  student,
  sent,
  onSend,
  onOpenCard,
  onCopyLink,
  onInviteStudent,
  onInviteGuardian,
  onAddAnother,
  onClose,
}: {
  student: Student;
  sent: { guardian: boolean; student: boolean };
  onSend: (forGuardian: boolean) => void;
  onOpenCard: () => void;
  onCopyLink: () => void;
  onInviteStudent: () => void;
  onInviteGuardian: () => void;
  onAddAnother: () => void;
  onClose: () => void;
}) {
  const hasStudentPhone = Boolean(student.phone);
  const hasGuardianPhone = Boolean(student.guardianPhone);
  const btn = 'min-h-11 px-4 py-2.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="تم إنشاء حساب الطالب"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md glass-card rounded-3xl shadow-2xl p-5 space-y-4"
      >
        <DialogGuard onClose={onClose} />
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-6 h-6 text-[var(--accent)] shrink-0" />
            <div>
              <h3 className="font-black text-base">تم إنشاء حساب الطالب</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">{student.fullName}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-slate-500 hover:bg-[var(--glass-bg-soft)]">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-[var(--glass-bg-soft)] p-3">
            <div className="text-slate-500 dark:text-slate-400">كود الطالب</div>
            <div dir="ltr" className="font-black text-sm select-all text-right">{student.joinCode}</div>
          </div>
          <div className="rounded-xl bg-[var(--glass-bg-soft)] p-3">
            <div className="text-slate-500 dark:text-slate-400">كود ولي الأمر</div>
            <div dir="ltr" className="font-black text-sm select-all text-right">{student.guardianCode || '-'}</div>
          </div>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          بطاقة QR جاهزة وبيانات الدخول متفعّلة. ابعت الرابط على واتساب، والطالب أو ولي الأمر يفتحه ويكتب رقمه ويلاقي بطاقته وبياناته.
        </p>

        <div className="space-y-2">
          {hasGuardianPhone ? (
            <button type="button" onClick={() => onSend(true)} className={`${btn} w-full bg-[#15803D] text-white`}>
              <MessageCircle className="w-4 h-4" />
              <span>{sent.guardian ? 'أعد الإرسال لولي الأمر ✓' : 'إرسال لولي الأمر على واتساب'}</span>
            </button>
          ) : null}
          {hasStudentPhone ? (
            <button type="button" onClick={() => onSend(false)} className={`${btn} w-full ${hasGuardianPhone ? 'bg-[#15803D]' : 'bg-[#15803D]'} text-white`}>
              <MessageCircle className="w-4 h-4" />
              <span>{sent.student ? 'أعد الإرسال للطالب ✓' : 'إرسال للطالب على واتساب'}</span>
            </button>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={onOpenCard} className={`${btn} bg-[var(--glass-bg-soft)]`}>
              <CreditCard className="w-4 h-4" />
              <span>بطاقة الحضور</span>
            </button>
            <button type="button" onClick={onCopyLink} className={`${btn} bg-[var(--accent)]/15 text-[var(--accent)]`}>
              <Link2 className="w-4 h-4" />
              <span>نسخ الرابط</span>
            </button>
          </div>
        </div>

        <div className="space-y-2 pt-3 border-t border-[var(--glass-border)]">
          <p className="text-xs font-bold">حساب على المنصة يتابع منه كل مدرسينه (اختياري)</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={onInviteStudent} className={`${btn} bg-blue-600/15 text-blue-700 dark:text-blue-300`}>
              إرسال دعوة للطالب
            </button>
            <button type="button" onClick={onInviteGuardian} className={`${btn} bg-amber-500/15 text-amber-700 dark:text-amber-300`}>
              دعوة ولي الأمر
            </button>
          </div>
        </div>

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onAddAnother} className={`${btn} flex-1 border border-[var(--accent-border)] text-[var(--accent)] dark:text-[var(--accent)]`}>
            <UserPlus className="w-4 h-4" />
            <span>إضافة طالب آخر</span>
          </button>
          <button type="button" onClick={onClose} className={`${btn} flex-1 border border-[var(--glass-border)]`}>
            تم
          </button>
        </div>
      </div>
    </div>
  );
}
