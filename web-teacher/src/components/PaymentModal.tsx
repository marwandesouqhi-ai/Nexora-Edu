import { useEffect, useState } from 'react';
import { DialogGuard } from './DialogGuard';
import { MessageCircle, Printer, X } from 'lucide-react';
import type { PaymentMethod, Student, Subscription } from '../types/models';
import { METHOD_LABEL } from '../lib/receipt';
import { PRIOR_REASON } from '../lib/enrollmentApi';
import { formatCurrency, formatDateDMY, formatMonthYearAr, todayDateKey } from '../lib/utils';
import { userMessage } from '../lib/userMessage';

const field =
  'w-full px-3.5 py-2.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-sm outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50';
const primary = 'w-full min-h-11 py-3 rounded-xl accent-btn font-bold text-sm cursor-pointer disabled:opacity-60';
const ghost =
  'min-h-11 px-4 rounded-xl border border-[var(--glass-border)] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60';

export interface PayInput {
  amount: number;
  method: PaymentMethod;
  paidDate: string;
  discount: number;
  discountReason: string;
  notes: string;
}

const num = (v: string) => Number(v.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).trim() || '0');

/** One charge: agree a discount, take the whole final amount, print its receipt, or cancel a wrong payment. */
export function PaymentModal({
  student,
  charge,
  onPay,
  onSaveDiscount,
  onCancelPayment,
  onPrint,
  onWhatsApp,
  onClose,
}: {
  student: Student;
  charge: Subscription;
  onPay: (input: PayInput) => Promise<void>;
  onSaveDiscount: (discount: number, reason: string) => Promise<void>;
  onCancelPayment: (reason: string) => Promise<void>;
  onPrint: () => void;
  onWhatsApp: () => void;
  onClose: () => void;
}) {
  const original = charge.originalAmount ?? charge.amount;
  // Paid earlier in the month, before full payment became the rule. It stays off the fee whatever discount is typed.
  const prior = Math.min(charge.priorPaid ?? 0, original);
  const agreed = Math.max(0, Math.round(((charge.discount ?? 0) - prior) * 100) / 100);
  const [discountText, setDiscountText] = useState(agreed ? String(agreed) : '');
  const [reason, setReason] = useState((charge.discountReason ?? '').split(' + ').filter((r) => r && !(prior && r === PRIOR_REASON)).join(' + '));
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [paidDate, setPaidDate] = useState(todayDateKey());
  const [notes, setNotes] = useState(charge.notes ?? '');
  const [cancelling, setCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const discount = num(discountText);
  const askable = Math.round((original - prior) * 100) / 100;
  const discountBad = !(discount >= 0 && discount <= askable);
  const final = discountBad ? askable : Math.round((askable - discount) * 100) / 100;
  const discountChanged = discount !== agreed;
  const off = Math.round((discount + prior) * 100) / 100;
  const offReason = [discount > 0 ? reason.trim() : '', prior ? PRIOR_REASON : ''].filter(Boolean).join(' + ');
  const paid = charge.status === 'PAID';

  const run = async (work: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setErr('');
    try {
      await work();
    } catch (e) {
      setErr(userMessage(e, fallback));
    } finally {
      setBusy(false);
    }
  };
  const checkDiscount = () => {
    if (discountBad) setErr('الخصم لازم يكون بين صفر والمبلغ المطلوب.');
    else if (discount > 0 && !reason.trim()) setErr('اكتب سبب الخصم.');
    else return true;
    return false;
  };

  const line = (label: string, value: string) => (
    <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <span className="text-slate-500 dark:text-slate-400">{label}</span>
      <span className="font-bold tabular-nums">{value}</span>
    </div>
  );

  return (
    <div className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => (busy ? undefined : onClose())}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={paid ? 'إيصال الدفع' : 'تسجيل دفع اشتراك'}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[92vh] overflow-y-auto glass-card rounded-3xl p-6 space-y-4"
      >
        <DialogGuard onClose={onClose} locked={busy} />
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-black text-base">{paid ? 'اشتراك مدفوع بالكامل' : 'تسجيل دفع اشتراك'}</h3>
            <p dir="auto" className="text-xs text-slate-500 dark:text-slate-400">
              {student.fullName} • {formatMonthYearAr(charge.monthKey)}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق النافذة" className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-slate-500 hover:bg-[var(--glass-bg-soft)] cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {paid ? (
          <>
            <div className="rounded-2xl bg-[var(--glass-bg-soft)] px-4 py-2 divide-y divide-[var(--glass-border)]">
              {line('رقم الإيصال', charge.receiptNumber || '-')}
              {line('قيمة الاشتراك', formatCurrency(original))}
              {charge.discount ? line(`الخصم${charge.discountReason ? ` (${charge.discountReason})` : ''}`, formatCurrency(charge.discount)) : null}
              {line('المدفوع', formatCurrency(charge.paidAmount))}
              {line('طريقة الدفع', METHOD_LABEL[charge.paymentMethod ?? ''] ?? '-')}
              {line('التاريخ', charge.paidDateLabel ? formatDateDMY(charge.paidDateLabel) : '-')}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={onPrint} className={ghost}>
                <Printer className="w-4 h-4" />
                <span>طباعة الإيصال</span>
              </button>
              <button type="button" onClick={onWhatsApp} className={`${ghost} bg-[#15803D] text-white border-transparent`}>
                <MessageCircle className="w-4 h-4" />
                <span>إيصال واتساب</span>
              </button>
            </div>
            {charge.paymentId ? (
              cancelling ? (
                <div className="space-y-2 rounded-2xl border border-red-500/30 p-3">
                  <label className="block text-xs font-bold" htmlFor="pay-cancel-reason">
                    سبب إلغاء الدفعة (هيرجع الاشتراك غير مدفوع)
                  </label>
                  <input id="pay-cancel-reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} maxLength={200} className={field} />
                  <button
                    type="button"
                    disabled={busy || cancelReason.trim().length < 3}
                    onClick={() => void run(() => onCancelPayment(cancelReason.trim()), 'تعذر إلغاء الدفعة')}
                    className="w-full min-h-11 rounded-xl bg-red-600 text-white font-bold text-sm cursor-pointer disabled:opacity-60"
                  >
                    {busy ? 'جارٍ الإلغاء...' : 'تأكيد إلغاء الدفعة'}
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setCancelling(true)} className="w-full min-h-11 text-xs font-bold text-red-600 dark:text-red-400 cursor-pointer">
                  الدفعة اتسجلت بالغلط؟ إلغاء الدفعة
                </button>
              )
            ) : null}
          </>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!checkDiscount()) return;
              void run(() => onPay({ amount: final, method, paidDate, discount: off, discountReason: offReason, notes: notes.trim() }), 'تعذر تسجيل الدفع');
            }}
          >
            {line('قيمة الاشتراك', formatCurrency(original))}
            {prior ? line('مدفوع قبل كده', formatCurrency(prior)) : null}
            <div className="grid grid-cols-3 gap-2">
              <label className="text-xs font-bold space-y-1">
                <span>الخصم</span>
                <input id="pay-discount" value={discountText} onChange={(e) => setDiscountText(e.target.value)} inputMode="decimal" placeholder="0" className={field} />
              </label>
              <label className="col-span-2 text-xs font-bold space-y-1">
                <span>سبب الخصم</span>
                <input id="pay-discount-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="مثال: خصم الأخوات" className={field} />
              </label>
            </div>
            <div className="flex items-center justify-between rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] px-4 py-3">
              <span className="text-sm font-bold">المطلوب بالكامل</span>
              <span className="text-xl font-black tabular-nums">{formatCurrency(final)}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-bold space-y-1">
                <span>طريقة الدفع</span>
                <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} className={field}>
                  {Object.entries(METHOD_LABEL).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-bold space-y-1">
                <span>تاريخ الدفع</span>
                <input type="date" required value={paidDate} max={todayDateKey()} onChange={(e) => setPaidDate(e.target.value)} className={field} />
              </label>
            </div>
            <label className="block text-xs font-bold space-y-1">
              <span>ملاحظات</span>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} className={field} />
            </label>
            <button type="submit" disabled={busy || final <= 0} className={primary}>
              {busy ? 'جارٍ الحفظ...' : `تأكيد استلام ${formatCurrency(final)} بالكامل`}
            </button>
            {discountChanged ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => checkDiscount() && void run(() => onSaveDiscount(off, offReason), 'تعذر حفظ الخصم')}
                className={`${ghost} w-full`}
              >
                حفظ الخصم بس، والدفع بعدين
              </button>
            ) : null}
          </form>
        )}
        {err ? <p role="alert" className="text-xs text-red-600 dark:text-red-400 font-bold">{err}</p> : null}
      </div>
    </div>
  );
}
