import { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import type { PaymentMethod, Student, Subscription } from '../types/models';
import { DailyLimitError } from '../lib/dailyLimits';
import { userMessage } from '../lib/userMessage';

const fieldCls =
  'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-sm outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50';

export function StudentFormModal({
  initialStudent,
  onSave,
  onClose,
}: {
  initialStudent: Student | null;
  onSave: (data: {
    fullName: string;
    gradeLevel: string;
    groupName: string;
    phone: string;
    guardianPhone: string;
    monthlyFee: number;
    notes: string;
  }) => Promise<void>;
  onClose: () => void;
}) {
  const [fullName, setFullName] = useState(initialStudent?.fullName || '');
  const [gradeLevel, setGradeLevel] = useState(initialStudent?.gradeLevel || '');
  const [groupName, setGroupName] = useState(initialStudent?.groupName || '');
  const [phone, setPhone] = useState(initialStudent?.phone || '');
  const [guardianPhone, setGuardianPhone] = useState(initialStudent?.guardianPhone || '');
  const [monthlyFee, setMonthlyFee] = useState(String(initialStudent?.monthlyFee ?? 300));
  const [notes, setNotes] = useState(initialStudent?.notes || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fee = Number(monthlyFee);
    if (!fullName.trim() || !gradeLevel.trim() || !groupName.trim() || Number.isNaN(fee) || fee < 0) {
      setErr('يرجى إدخال اسم الطالب والصف والمجموعة وقيمة الاشتراك بشكل صحيح');
      return;
    }
    if (!initialStudent && !phone.trim() && !guardianPhone.trim()) {
      setErr('اكتب رقم الطالب أو رقم ولي الأمر (واحد على الأقل) عشان يوصله الكود والرابط على واتساب');
      return;
    }
    setBusy(true);
    try {
      await onSave({
        fullName,
        gradeLevel,
        groupName,
        phone,
        guardianPhone,
        monthlyFee: fee,
        notes,
      });
      onClose();
    } catch (e) {
      setErr(userMessage(e, 'تعذر حفظ الطالب'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => { if (!busy) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-white dark:bg-[#131D27] rounded-3xl border border-slate-200 dark:border-[#243447] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-[#243447]">
          <div>
            <h3 className="font-black text-base">
              {initialStudent ? 'تعديل بيانات الطالب' : 'إضافة طالب جديد'}
            </h3>
            <p className="text-[11px] text-[#10B981] dark:text-[#34D399]">
              {initialStudent
                ? `كود الطالب: ${initialStudent.joinCode}`
                : 'توليد تلقائي لأكواد الطالب وولي الأمر + بطاقة QR + تشفير AES-256'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1B2836] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-3.5 max-h-[80vh] overflow-y-auto">
          <div>
            <label className="block text-xs font-bold mb-1">اسم الطالب بالكامل</label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="مثال: أحمد خالد عبد الرحمن"
              className={fieldCls}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">رقم الهاتف / واتساب</label>
              <input
                type="tel"
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="010XXXXXXXX"
                className={`${fieldCls} text-right`}
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">رقم ولي الأمر</label>
              <input
                type="tel"
                dir="ltr"
                value={guardianPhone}
                onChange={(e) => setGuardianPhone(e.target.value)}
                placeholder="011XXXXXXXX"
                className={`${fieldCls} text-right`}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">الصف الدراسي</label>
              <input
                type="text"
                value={gradeLevel}
                onChange={(e) => setGradeLevel(e.target.value)}
                placeholder="الصف الثالث الثانوي"
                className={fieldCls}
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">المجموعة الدراسية</label>
              <input
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="جروب 1 - السبت 4م"
                className={fieldCls}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">الاشتراك الشهري (ج.م)</label>
            <input
              type="number"
              value={monthlyFee}
              onChange={(e) => setMonthlyFee(e.target.value)}
              className={fieldCls}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">ملاحظات (مشفرة)</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={fieldCls}
            />
          </div>

          {err ? <div className="text-xs text-red-600 dark:text-red-400 font-bold">{err}</div> : null}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-11 py-3 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{busy ? 'جارٍ الحفظ...' : initialStudent ? 'حفظ التعديلات' : 'حفظ وإضافة الطالب'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}

export function PaymentModal({
  student,
  existing,
  monthKey,
  onSave,
  onClose,
}: {
  student: Student;
  existing: Subscription | null;
  monthKey: string;
  onSave: (paidAmount: number, method: PaymentMethod, notes: string) => Promise<void>;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(String(existing?.paidAmount ?? student.monthlyFee));
  const [method, setMethod] = useState<PaymentMethod>(existing?.paymentMethod || 'CASH');
  const [notes, setNotes] = useState(existing?.notes || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (Number.isNaN(num) || num < 0) return;
    setBusy(true);
    setErr('');
    try {
      await onSave(num, method, notes);
      onClose();
    } catch (e) {
      setErr(e instanceof DailyLimitError ? e.message : 'تعذر حفظ الدفع');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => { if (!busy) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-[#131D27] rounded-3xl border border-slate-200 dark:border-[#243447] p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-black text-base">تسجيل دفع اشتراك</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {student.fullName} • شهر {monthKey}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1B2836] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-bold mb-1">
              المبلغ المدفوع (المطلوب: {student.monthlyFee} ج.م)
            </label>
            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={fieldCls}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">طريقة الدفع</label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className={fieldCls}
            >
              <option value="CASH">نقداً (كاش)</option>
              <option value="WALLET">محفظة إلكترونية</option>
              <option value="TRANSFER">تحويل بنكي / إنستاباي</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">ملاحظات</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={fieldCls}
            />
          </div>
          {err ? <p role="alert" className="text-xs text-red-600 dark:text-red-400 font-bold">{err}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-11 py-3 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-bold text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
          >
            {busy ? 'جارٍ الحفظ...' : 'تأكيد وحفظ الدفع'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'تأكيد',
  cancelLabel = 'إلغاء',
  tone = 'danger',
  busy = false,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => { if (!busy) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        dir="rtl"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-[#131D27] rounded-3xl border border-slate-200 dark:border-[#243447] p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-black text-base text-slate-900 dark:text-white">{title}</h3>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1B2836] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{message}</p>
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-10 px-4 py-2 rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#10B981] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className={`min-h-10 px-4 py-2 rounded-xl text-white text-xs font-bold disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer ${
              tone === 'danger'
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-[#10B981] hover:bg-[#059669]'
            }`}
          >
            {busy ? 'جارٍ التنفيذ...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
