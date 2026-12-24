import { CheckCircle2, Printer } from 'lucide-react';
import { paymentMethodLabel, toJsDate, type ReceiptRecord } from '../../lib/easykashApi';
import { currencyLabel, formatCairoDateTime } from '../../lib/utils';

interface PaymentReceiptProps {
  receipt: ReceiptRecord;
  showPrintButton?: boolean;
}

const fmtAmount = (n: number) =>
  Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Official printable A4 RTL payment receipt for Nexora EDU.
 * Uses `@media print` CSS so `window.print()` outputs only this clean receipt card centered on A4.
 */
export function PaymentReceipt({ receipt, showPrintButton = true }: PaymentReceiptProps) {
  const paidDate = toJsDate(receipt.paidAt || receipt.createdAt);

  return (
    <div dir="rtl" className="w-full">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .nexora-printable-receipt, .nexora-printable-receipt * { visibility: visible !important; }
          .nexora-printable-receipt {
            position: fixed !important;
            inset: 0 !important;
            margin: 0 auto !important;
            padding: 24px !important;
            width: 100% !important;
            max-width: 720px !important;
            background: #ffffff !important;
            color: #0f172a !important;
            border: 1px solid #cbd5e1 !important;
            box-shadow: none !important;
            border-radius: 12px !important;
          }
          .nexora-no-print { display: none !important; }
        }
      `}</style>

      <article className="nexora-printable-receipt rounded-3xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] shadow-lg p-6 sm:p-8 space-y-6 text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-[#1F2937]">
          <div className="flex items-center gap-3">
            <img src="/icon-192.png" alt="Nexora EDU" className="w-12 h-12 rounded-2xl object-cover ring-1 ring-slate-200 dark:ring-slate-700" />
            <div>
              <h2 className="text-xl font-black tracking-tight">Nexora EDU</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">إيصال دفع إلكتروني رسمي</p>
            </div>
          </div>
          <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-xs font-black">
            <CheckCircle2 className="w-4 h-4" />
            <span>مدفوع - PAID</span>
          </div>
        </div>

        {/* Reference & Date */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/60 p-3.5 border border-slate-100 dark:border-[#1F2937]">
            <div className="text-slate-500 dark:text-slate-400 mb-0.5">رقم الإيصال</div>
            <div dir="ltr" className="font-mono font-black text-sm text-end sm:text-start">
              {receipt.receiptNumber}
            </div>
          </div>
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/60 p-3.5 border border-slate-100 dark:border-[#1F2937]">
            <div className="text-slate-500 dark:text-slate-400 mb-0.5">تاريخ ووقت الدفع</div>
            <div className="font-bold text-sm">
              {paidDate ? formatCairoDateTime(paidDate) : '—'}
            </div>
          </div>
        </div>

        {/* Details */}
        <dl className="divide-y divide-slate-100 dark:divide-[#1F2937] text-sm">
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">اسم الطالب</dt>
            <dd dir="auto" className="font-bold">{receipt.studentName}</dd>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">رقم الهاتف</dt>
            <dd dir="ltr" className="font-mono font-semibold">{receipt.maskedPhone}</dd>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">المعلم</dt>
            <dd dir="auto" className="font-bold">{receipt.teacherName}</dd>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">المجموعة</dt>
            <dd dir="auto" className="font-bold">{receipt.groupName}</dd>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">طريقة الدفع</dt>
            <dd className="font-semibold">{paymentMethodLabel(receipt.paymentMethod)}</dd>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">مرجع العملية</dt>
            <dd dir="ltr" className="font-mono text-xs">{receipt.paymentId}</dd>
          </div>
        </dl>

        {/* Price breakdown */}
        <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-[#1F2937] p-4 space-y-2 text-sm">
          {receipt.fees > 0 ? ( // only payments from before fees were dropped
            <>
          <div className="flex items-center justify-between">
            <span className="text-slate-600 dark:text-slate-300">السعر الأساسي</span>
            <span className="font-bold tabular-nums">{fmtAmount(receipt.amount)} {currencyLabel(receipt.currency)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-600 dark:text-slate-300">رسوم الدفع الإلكتروني</span>
            <span className="font-bold tabular-nums">{fmtAmount(receipt.fees)} {currencyLabel(receipt.currency)}</span>
          </div>
            </>
          ) : null}
          <div className="pt-2 border-t border-slate-200 dark:border-[#1F2937] flex items-center justify-between text-base">
            <span className="font-black">الإجمالي النهائي</span>
            <span className="font-black text-[#1D4ED8] dark:text-[#60A5FA] tabular-nums">
              {fmtAmount(receipt.totalAmount)} {currencyLabel(receipt.currency)}
            </span>
          </div>
        </div>

        <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
          هذا الإيصال مستند رقمي معتمد من منصة Nexora EDU ومحفوظ بشكل غير قابل للتعديل في سجل الطالب.
        </p>

        {showPrintButton ? (
          <div className="nexora-no-print pt-2 flex justify-center">
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-11 px-6 rounded-2xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة الإيصال / حفظ PDF</span>
            </button>
          </div>
        ) : null}
      </article>
    </div>
  );
}
