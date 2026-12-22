import { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import type { PaymentMethod, Student, Subscription } from '../types/models';
import { DailyLimitError } from '../lib/dailyLimits';
import { userMessage } from '../lib/userMessage';

const fieldCls =
  'w-full px-3.5 py-2.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-sm outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50';

export function StudentFormModal({
  initialStudent,
  existingGroups = [],
  startNewGroup = false,
  onSave,
  onClose,
}: {
  initialStudent: Student | null;
  existingGroups?: string[];
  /** Opened from "new group": the group name starts empty and is typed in. */
  startNewGroup?: boolean;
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
  const cleanGroups = existingGroups.filter((g) => g && g !== 'الكل');
  const initialIsCustom = Boolean(initialStudent?.groupName && !cleanGroups.includes(initialStudent.groupName));
  const [fullName, setFullName] = useState(initialStudent?.fullName || '');
  const [gradeLevel, setGradeLevel] = useState(initialStudent?.gradeLevel || '');
  const [groupName, setGroupName] = useState(initialStudent?.groupName || (startNewGroup ? '' : cleanGroups[0] || ''));
  const [customGroupMode, setCustomGroupMode] = useState(startNewGroup || cleanGroups.length === 0 || initialIsCustom);
  const [phone, setPhone] = useState(initialStudent?.phone || '');
  const [guardianPhone, setGuardianPhone] = useState(initialStudent?.guardianPhone || '');
  const [monthlyFee, setMonthlyFee] = useState(String(initialStudent?.monthlyFee ?? 300));
  const [notes, setNotes] = useState(initialStudent?.notes || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const normalizePhone = (v: string) =>
    v
      .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
      .replace(/\D/g, '');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const fee = Number(monthlyFee);
    const pDigits = normalizePhone(phone);
    const gDigits = normalizePhone(guardianPhone);

    if (!fullName.trim() || fullName.trim().length < 2) {
      errs.fullName = 'أدخل اسم الطالب بالكامل (حرفين على الأقل).';
    }
    if (!gradeLevel.trim()) {
      errs.gradeLevel = 'أدخل الصف الدراسي.';
    }
    if (!groupName.trim()) {
      errs.groupName = 'اختر المجموعة الدراسية أو اكتب اسماً لمجموعة جديدة.';
    }
    if (monthlyFee === '' || Number.isNaN(fee) || fee < 0 || fee > 100000) {
      errs.monthlyFee = 'أدخل قيمة اشتراك صحيحة (من 0 إلى 100000).';
    }
    if (!initialStudent && !pDigits && !gDigits) {
      errs.phone = 'أدخل رقم هاتف الطالب أو ولي الأمر (واحد على الأقل).';
    } else {
      if (pDigits && !/^01[0125]\d{8}$/.test(pDigits)) {
        errs.phone = 'رقم هاتف غير صحيح (مثال: 010XXXXXXXX).';
      }
      if (gDigits && !/^01[0125]\d{8}$/.test(gDigits)) {
        errs.guardianPhone = 'رقم ولي الأمر غير صحيح (مثال: 011XXXXXXXX).';
      }
    }

    setFieldErrors(errs);
    const firstKey = Object.keys(errs)[0];
    if (firstKey) {
      setErr('يرجى مراجعة الحقول المطلوبة المظللة باللون الأحمر.');
      const el = document.getElementById(`stu-field-${firstKey}`);
      el?.focus();
      return;
    }

    setErr(null);
    setBusy(true);
    try {
      await onSave({
        fullName: fullName.trim(),
        gradeLevel: gradeLevel.trim(),
        groupName: groupName.trim(),
        phone: phone.trim(),
        guardianPhone: guardianPhone.trim(),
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

  const errRing = 'border-red-500 dark:border-red-400 focus:border-red-500 focus-visible:ring-red-500/30';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => { if (!busy) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg glass-card rounded-3xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--glass-border)]">
          <div>
            <h3 className="font-black text-base">
              {initialStudent ? 'تعديل بيانات الطالب' : startNewGroup ? 'مجموعة جديدة — أضف أول طالب' : 'إضافة طالب جديد'}
            </h3>
            <p className="text-[11px] text-[var(--accent)]">
              {initialStudent
                ? `كود الطالب: ${initialStudent.joinCode}`
                : 'توليد تلقائي لأكواد الطالب وولي الأمر + بطاقة QR + تشفير AES-256'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-[var(--glass-bg-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form noValidate onSubmit={handleSubmit} className="p-6 space-y-3.5 max-h-[80vh] overflow-y-auto">
          <div>
            <label htmlFor="stu-field-fullName" className="block text-xs font-bold mb-1">
              اسم الطالب بالكامل <span className="text-red-500">*</span>
            </label>
            <input
              id="stu-field-fullName"
              required
              type="text"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                if (fieldErrors.fullName) setFieldErrors((p) => ({ ...p, fullName: '' }));
              }}
              placeholder="مثال: أحمد خالد عبد الرحمن"
              className={`${fieldCls} ${fieldErrors.fullName ? errRing : ''}`}
            />
            {fieldErrors.fullName ? <p className="text-[11px] text-red-600 dark:text-red-400 mt-1 font-bold">{fieldErrors.fullName}</p> : null}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="stu-field-phone" className="block text-xs font-bold mb-1">
                رقم الهاتف / واتساب {!initialStudent ? <span className="text-red-500">*</span> : null}
              </label>
              <input
                id="stu-field-phone"
                type="tel"
                dir="ltr"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: '' }));
                }}
                placeholder="010XXXXXXXX"
                className={`${fieldCls} text-right ${fieldErrors.phone ? errRing : ''}`}
              />
              {fieldErrors.phone ? <p className="text-[11px] text-red-600 dark:text-red-400 mt-1 font-bold">{fieldErrors.phone}</p> : null}
            </div>
            <div>
              <label htmlFor="stu-field-guardianPhone" className="block text-xs font-bold mb-1">
                رقم ولي الأمر
              </label>
              <input
                id="stu-field-guardianPhone"
                type="tel"
                dir="ltr"
                value={guardianPhone}
                onChange={(e) => {
                  setGuardianPhone(e.target.value);
                  if (fieldErrors.guardianPhone) setFieldErrors((p) => ({ ...p, guardianPhone: '' }));
                }}
                placeholder="011XXXXXXXX"
                className={`${fieldCls} text-right ${fieldErrors.guardianPhone ? errRing : ''}`}
              />
              {fieldErrors.guardianPhone ? <p className="text-[11px] text-red-600 dark:text-red-400 mt-1 font-bold">{fieldErrors.guardianPhone}</p> : null}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="stu-field-gradeLevel" className="block text-xs font-bold mb-1">
                الصف الدراسي <span className="text-red-500">*</span>
              </label>
              <input
                id="stu-field-gradeLevel"
                required
                type="text"
                value={gradeLevel}
                onChange={(e) => {
                  setGradeLevel(e.target.value);
                  if (fieldErrors.gradeLevel) setFieldErrors((p) => ({ ...p, gradeLevel: '' }));
                }}
                placeholder="الصف الثالث الثانوي"
                className={`${fieldCls} ${fieldErrors.gradeLevel ? errRing : ''}`}
              />
              {fieldErrors.gradeLevel ? <p className="text-[11px] text-red-600 dark:text-red-400 mt-1 font-bold">{fieldErrors.gradeLevel}</p> : null}
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="stu-field-groupName" className="block text-xs font-bold">
                  المجموعة الدراسية <span className="text-red-500">*</span>
                </label>
                {cleanGroups.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      const nextCustom = !customGroupMode;
                      setCustomGroupMode(nextCustom);
                      if (!nextCustom) setGroupName(cleanGroups[0] || '');
                      else setGroupName('');
                    }}
                    className="text-[10px] font-bold text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {customGroupMode ? 'اختر من المجموعات' : '+ مجموعة جديدة'}
                  </button>
                ) : null}
              </div>
              {cleanGroups.length > 0 && !customGroupMode ? (
                <select
                  id="stu-field-groupName"
                  required
                  value={groupName}
                  onChange={(e) => {
                    if (e.target.value === '__NEW__') {
                      setCustomGroupMode(true);
                      setGroupName('');
                    } else {
                      setGroupName(e.target.value);
                    }
                    if (fieldErrors.groupName) setFieldErrors((p) => ({ ...p, groupName: '' }));
                  }}
                  className={`${fieldCls} ${fieldErrors.groupName ? errRing : ''}`}
                >
                  <option value="">اختر المجموعة...</option>
                  {cleanGroups.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                  <option value="__NEW__">+ إضافة مجموعة جديدة...</option>
                </select>
              ) : (
                <input
                  id="stu-field-groupName"
                  required
                  type="text"
                  value={groupName}
                  onChange={(e) => {
                    setGroupName(e.target.value);
                    if (fieldErrors.groupName) setFieldErrors((p) => ({ ...p, groupName: '' }));
                  }}
                  placeholder="جروب 1 - السبت 4م"
                  className={`${fieldCls} ${fieldErrors.groupName ? errRing : ''}`}
                />
              )}
              {fieldErrors.groupName ? <p className="text-[11px] text-red-600 dark:text-red-400 mt-1 font-bold">{fieldErrors.groupName}</p> : null}
            </div>
          </div>
          <div>
            <label htmlFor="stu-field-monthlyFee" className="block text-xs font-bold mb-1">
              الاشتراك الشهري (ج.م) <span className="text-red-500">*</span>
            </label>
            <input
              id="stu-field-monthlyFee"
              required
              min={0}
              max={100000}
              type="number"
              value={monthlyFee}
              onChange={(e) => {
                setMonthlyFee(e.target.value);
                if (fieldErrors.monthlyFee) setFieldErrors((p) => ({ ...p, monthlyFee: '' }));
              }}
              className={`${fieldCls} ${fieldErrors.monthlyFee ? errRing : ''}`}
            />
            {fieldErrors.monthlyFee ? <p className="text-[11px] text-red-600 dark:text-red-400 mt-1 font-bold">{fieldErrors.monthlyFee}</p> : null}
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
            className="w-full min-h-11 py-3 rounded-xl accent-btn font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 cursor-pointer"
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
        className="w-full max-w-md glass-card rounded-3xl p-6 space-y-4"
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
            className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-[var(--glass-bg-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 cursor-pointer"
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
            className="w-full min-h-11 py-3 rounded-xl accent-btn font-bold text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 cursor-pointer"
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
        className="w-full max-w-md glass-card rounded-3xl p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-black text-base text-slate-900 dark:text-white">{title}</h3>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-[var(--glass-bg-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 cursor-pointer"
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
            className="min-h-10 px-4 py-2 rounded-xl border border-[var(--glass-border)] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[var(--accent-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className={`min-h-10 px-4 py-2 rounded-xl text-white text-xs font-bold disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 cursor-pointer ${
              tone === 'danger'
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-[var(--accent)] hover:bg-[var(--accent)]'
            }`}
          >
            {busy ? 'جارٍ التنفيذ...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
