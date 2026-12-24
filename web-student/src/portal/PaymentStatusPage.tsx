import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock3, Loader2, Moon, Sun, XCircle } from 'lucide-react';
import {
  fetchReceiptByNumber,
  isValidPaymentRef,
  watchPayment,
  type PaymentRecord,
  type ReceiptRecord,
} from '../lib/easykashApi';
import { useDarkMode } from '../hooks/useDarkMode';
import { PaymentReceipt } from '../components/payments/PaymentReceipt';
import { EducationBackground } from '../backgrounds/EducationBackground';

export function PaymentStatusPage() {
  const [isDark, toggleDark] = useDarkMode();
  const rawRef = new URLSearchParams(window.location.search).get('ref') || '';
  const paymentRef = rawRef.trim();
  const validRef = isValidPaymentRef(paymentRef);

  const [payment, setPayment] = useState<PaymentRecord | null>(null);
  const [receipt, setReceipt] = useState<ReceiptRecord | null>(null);
  const [loading, setLoading] = useState(validRef);
  const [error, setError] = useState<string | null>(validRef ? null : 'رقم المرجع غير صالح.');

  useEffect(() => {
    document.title = 'حالة الدفع والإيصال | Nexora EDU';
  }, []);

  useEffect(() => {
    if (!validRef) return;
    return watchPayment(
      paymentRef,
      (p) => {
        setPayment(p);
        setLoading(false);
        if (!p) {
          setError('لم يتم العثور على عملية الدفع أو لا تملك صلاحية عرضها.');
        } else {
          setError(null);
          if (p.status === 'paid' && p.receiptNumber) {
            void fetchReceiptByNumber(p.receiptNumber).then((r) => {
              if (r) setReceipt(r);
            });
          }
        }
      },
      () => {
        setLoading(false);
        setError('تعذر قراءة حالة العملية. تأكد من تسجيل الدخول بنفس حساب الطالب.');
      }
    );
  }, [paymentRef, validRef]);

  return (
    <div dir="rtl" className="min-h-screen bg-[var(--bg-base)] text-[var(--text-main)]">
      <EducationBackground screen="exams" />
      <header className="nexora-no-print sticky top-0 z-20 bg-white/90 dark:bg-[#0F172A]/90 backdrop-blur border-b border-slate-200 dark:border-[#1F2937]">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
          <a href="/portal" className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#1D4ED8]">
            <ArrowRight className="w-4 h-4" />
            <span>بوابة الطالب</span>
          </a>
          <span className="text-xs font-black">حالة الدفع</span>
          <button
            type="button"
            onClick={toggleDark}
            aria-label={isDark ? 'الوضع الفاتح' : 'الوضع الداكن'}
            className="w-9 h-9 rounded-full border border-slate-200 dark:border-[#1F2937] flex items-center justify-center cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-8 space-y-6">
        {loading ? (
          <div className="py-20 flex flex-col items-center gap-3 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-8 h-8 animate-spin text-[#1D4ED8] dark:text-[#60A5FA]" />
            <span className="text-xs font-bold">جارٍ التحقق من حالة الدفع...</span>
          </div>
        ) : error ? (
          <div className="max-w-md mx-auto p-6 rounded-3xl glass-card text-center space-y-4">
            <XCircle className="w-10 h-10 text-red-500 mx-auto" />
            <p className="text-sm font-bold">{error}</p>
            <a href="/explore" className="inline-flex min-h-11 px-6 rounded-2xl accent-btn text-xs font-bold items-center">
              العودة لدليل المدرسين
            </a>
          </div>
        ) : payment?.status === 'paid' ? (
          <div className="space-y-5">
            <div className="nexora-no-print rounded-3xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/50 p-5 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-700 dark:text-emerald-400 mx-auto" />
              <h1 className="text-xl font-black text-emerald-900 dark:text-emerald-200">تم الدفع وتفعيل اشتراكك بنجاح</h1>
              <p className="text-xs text-emerald-800 dark:text-emerald-300">
                يمكنك طباعة الإيصال أو حفظه كـ PDF في أي وقت من سجل المدفوعات.
              </p>
            </div>

            {receipt ? (
              <PaymentReceipt receipt={receipt} showPrintButton />
            ) : (
              <PaymentReceipt
                receipt={{
                  receiptNumber: payment.receiptNumber || payment.paymentId,
                  paymentId: payment.paymentId,
                  studentId: payment.studentId,
                  studentName: payment.studentName,
                  maskedPhone: payment.maskedPhone,
                  teacherId: payment.teacherId,
                  teacherName: payment.teacherName,
                  groupId: payment.groupId,
                  groupName: payment.groupName,
                  amount: payment.amount,
                  fees: payment.fees,
                  totalAmount: payment.totalAmount,
                  currency: payment.currency || 'EGP',
                  paymentMethod: payment.paymentMethod,
                  gateway: payment.gateway,
                  paidAt: payment.paidAt,
                  status: 'paid',
                }}
                showPrintButton
              />
            )}

            <div className="nexora-no-print flex flex-wrap justify-center gap-3">
              <a href="/portal" className="min-h-11 px-6 rounded-2xl accent-btn text-xs font-bold inline-flex items-center">
                الانتقال إلى المجموعة
              </a>
              <a href="/payments-history" className="min-h-11 px-6 rounded-2xl border border-slate-300 dark:border-[#1F2937] text-xs font-bold inline-flex items-center">
                سجل المدفوعات والإيصالات
              </a>
            </div>
          </div>
        ) : payment?.status === 'pending' ? (
          <div className="max-w-md mx-auto p-6 rounded-3xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] text-center space-y-4">
            <Clock3 className="w-10 h-10 text-amber-500 mx-auto" />
            <h1 className="text-lg font-black">جاري تأكيد عملية الدفع</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              يتم تحديث هذه الصفحة تلقائياً فور وصول تأكيد البوابة.
            </p>
            {payment.referenceCode ? (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-dashed border-amber-400">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">كود الدفع عبر فوري</div>
                <div dir="ltr" className="text-2xl font-black font-mono text-[#1D4ED8] dark:text-[#60A5FA]">
                  {payment.referenceCode}
                </div>
              </div>
            ) : null}
            <div className="flex items-center justify-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-300">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>بانتظار التأكيد...</span>
            </div>
          </div>
        ) : (
          <div className="max-w-md mx-auto p-6 rounded-3xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] text-center space-y-4">
            <XCircle className="w-10 h-10 text-red-500 mx-auto" />
            <h1 className="text-lg font-black">
              {payment?.status === 'expired' ? 'انتهت صلاحية طلب الدفع' : 'لم تكتمل عملية الدفع'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              لم يتم خصم أو تفعيل الاشتراك. يمكنك إعادة المحاولة مرة أخرى بأمان.
            </p>
            <a
              href={
                payment
                  ? `/checkout?teacherId=${encodeURIComponent(payment.teacherId)}&groupId=${encodeURIComponent(payment.groupId)}${payment.deliveryMode ? `&mode=${payment.deliveryMode}` : ''}`
                  : '/explore'
              }
              className="inline-flex min-h-11 px-6 rounded-2xl accent-btn text-xs font-bold items-center"
            >
              إعادة المحاولة
            </a>
          </div>
        )}
      </main>
    </div>
  );
}
