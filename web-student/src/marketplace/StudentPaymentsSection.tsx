import { useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, CreditCard, Loader2, ShieldCheck } from 'lucide-react';
import { fetchMarketplaceSettings } from '../lib/marketplaceApi';
import {
  fetchStudentEnrollments,
  formatDateAr,
  formatDateTimeAr,
  startHostedPaymentSession,
  type HostedGatewayName,
  type MonthlyEnrollment,
} from '../lib/hostedPaymentsApi';

const STATUS_META: Record<MonthlyEnrollment['status'], { label: string; cls: string }> = {
  pending_approval: {
    label: 'بانتظار موافقة المدرس',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30',
  },
  approved_awaiting_payment: {
    label: 'تمت الموافقة — جاهز للدفع',
    cls: 'bg-[#1D4ED8]/15 text-[#1D4ED8] dark:text-[#60A5FA] border border-[#1D4ED8]/30',
  },
  paid: {
    label: 'مدفوع ومفعّل',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30',
  },
  expired: {
    label: 'منتهي — يحتاج تجديد',
    cls: 'bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30',
  },
  rejected: {
    label: 'مرفوض',
    cls: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border border-slate-500/30',
  },
};

const awaitsPayment = (e: MonthlyEnrollment) => e.status === 'approved_awaiting_payment' || e.status === 'expired';

export function StudentPaymentsSection({ studentId }: { studentId: string }) {
  const [items, setItems] = useState<MonthlyEnrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [gateway, setGateway] = useState<HostedGatewayName>('Kashier');
  const [payingId, setPayingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  /** Paying here works only while the platform's payment gateway is switched on. */
  const [online, setOnline] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchStudentEnrollments(studentId)
      .then((list) => {
        if (active) setItems(list);
        if (list.some(awaitsPayment)) return fetchMarketplaceSettings().then((s) => { if (active) setOnline(Boolean(s.gatewayEnabled)); }).catch(() => undefined);
      })
      .catch(() => {
        if (active) setErrorMsg('تعذر تحميل الاشتراكات الشهرية حالياً');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [studentId]);

  async function handlePay(enrollmentId: string) {
    setPayingId(enrollmentId);
    setErrorMsg('');
    try {
      const session = await startHostedPaymentSession({
        enrollmentId,
        gatewayName: gateway,
        returnUrl: `${window.location.origin}/portal`,
      });
      if (session.checkoutUrl) {
        window.location.assign(session.checkoutUrl);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'تعذر بدء عملية الدفع الإلكتروني';
      setErrorMsg(msg);
    } finally {
      setPayingId(null);
    }
  }

  if (loading) {
    return (
      <div className="py-4 flex justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-[#1D4ED8] dark:text-[#3B82F6]" />
      </div>
    );
  }

  if (items.length === 0 && !errorMsg) return null;

  return (
    <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-[#1F2937]" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-[#1D4ED8] dark:text-[#3B82F6]" />
          <h3 className="font-black text-sm text-slate-900 dark:text-white">الاشتراكات الشهرية</h3>
        </div>
        {online ? <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
          <span>دفع آمن عبر</span>
          <select
            value={gateway}
            onChange={(e) => setGateway(e.target.value as HostedGatewayName)}
            className="rounded-lg border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0B1120] px-2 py-0.5 text-[11px] font-bold text-slate-800 dark:text-slate-100"
          >
            <option value="Kashier">Kashier</option>
            <option value="EasyKash">EasyKash</option>
          </select>
        </div> : null}
      </div>

      {errorMsg ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-bold text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      ) : null}

      <div className="space-y-2.5">
        {items.map((enr) => {
          const meta = STATUS_META[enr.status] || STATUS_META.pending_approval;
          const sub = Number(enr.subscriptionAmount || 0);
          const total = enr.status === 'paid' ? Number(enr.totalPaid || sub) : sub;
          const canPay = awaitsPayment(enr);

          return (
            <div
              key={enr.id}
              className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white/80 dark:bg-[#0F172A] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-sm text-slate-900 dark:text-white">
                    {enr.teacherName} — {enr.groupName}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    اشتراك شهري {enr.referenceId ? `• مرجع: ${enr.referenceId}` : ''}
                  </div>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${meta.cls}`}>{meta.label}</span>
              </div>

              <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] p-3 text-center text-xs">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">{enr.status === 'paid' ? 'المدفوع' : 'قيمة الاشتراك'}</div>
                <div className="font-black text-[#1D4ED8] dark:text-[#3B82F6]">{total} ج.م</div>
              </div>

              {enr.status === 'paid' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
                  <div className="inline-flex items-center gap-1.5 font-bold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>تاريخ الدفع: {formatDateTimeAr(enr.paidAt)}</span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 font-bold">
                    <CalendarClock className="w-4 h-4" />
                    <span>ينتهي الاشتراك: {formatDateAr(enr.endDate)}</span>
                  </div>
                </div>
              ) : null}

              {canPay && !online ? (
                <p className="text-xs font-bold text-slate-600 dark:text-slate-300">الدفع كاش أو تحويل للمدرس مباشرة، وهو بيسجّله عنده.</p>
              ) : null}

              {canPay && online ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    سيتم تحويلك إلى صفحة الدفع الآمنة ({gateway}) لسداد <strong>{total} ج.م</strong>
                  </div>
                  <button
                    type="button"
                    disabled={payingId === enr.id}
                    onClick={() => void handlePay(enr.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#3B82F6] dark:hover:bg-[#2563EB] text-white text-xs font-bold px-4 py-2 transition disabled:opacity-60"
                  >
                    {payingId === enr.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CreditCard className="w-4 h-4" />
                    )}
                    <span>{enr.status === 'expired' ? 'تجديد الاشتراك الآن' : 'ادفع الآن'}</span>
                  </button>
                </div>
              ) : null}

              {enr.status === 'rejected' && enr.rejectionReason ? (
                <div className="text-xs text-red-600 dark:text-red-300">سبب الرفض: {enr.rejectionReason}</div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
