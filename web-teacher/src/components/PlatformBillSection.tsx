import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { DialogGuard } from './DialogGuard';
import {
  REASON_LABEL, fetchActiveCount, fetchActiveStudents, fetchInvoiceDetail, fetchInvoices, fetchOldCommission, openDispute,
  type CountedStudent, type Dispute, type Invoice,
} from '../lib/directPaymentsApi';
import { STUDENT_ORIGIN } from '../lib/hosts';
import { currentMonthKey } from '../lib/utils';
import { userMessage } from '../lib/userMessage';

export const PRICE = 10;
const STATUS: Record<Invoice['status'], string> = { FREE: 'فترة مجانية', OPEN: 'مطلوبة', PAID: 'مدفوعة' };
const DISPUTE: Record<Dispute['status'], string> = { OPEN: 'اعتراض قيد المراجعة', ACCEPTED: 'اعتراض مقبول - اتشال من الفاتورة', REJECTED: 'اعتراض مرفوض' };
const reasons = (list: string[]) => list.map((r) => REASON_LABEL[r] ?? r).join('، ');

export const activeCountQuery = (teacherId: string) => ({
  queryKey: ['ws-active-count', teacherId, currentMonthKey()],
  queryFn: () => fetchActiveCount(teacherId, currentMonthKey()),
  staleTime: 10 * 60 * 1000,
});

/** The live number on the dashboard. */
export function ActiveStudentsCard({ teacherId, onOpen }: { teacherId: string; onOpen: () => void }) {
  const q = useQuery(activeCountQuery(teacherId));
  return (
    <div className="glass-card rounded-[26px] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
      <div className="text-xs">
        <span className="font-bold">الطلاب النشطين الشهر ده: </span>
        <span className="text-xl font-black tabular-nums align-middle">{q.data ?? '...'}</span>
        <div className="text-[11px] text-[var(--text-muted)] mt-0.5">رسوم المنصة بتتحسب على الطلاب النشطين بس.</div>
      </div>
      <button type="button" onClick={onOpen} className="glass-pill-btn rounded-xl px-4 min-h-10 text-xs font-bold cursor-pointer">التفاصيل</button>
    </div>
  );
}

function StudentRows({ students, disputes, canDispute, onDispute }: { students: CountedStudent[]; disputes: Dispute[]; canDispute: boolean; onDispute?: (s: CountedStudent) => void }) {
  return (
    <ul className="divide-y divide-[var(--glass-border)]">
      {students.map((s) => {
        const d = disputes.find((x) => x.studentId === s.studentId);
        return (
          <li key={s.studentId} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div dir="auto" className="font-bold text-start">{s.studentName}</div>
              <div className="text-[11px] text-[var(--text-muted)]">{reasons(s.reasons)}</div>
              {d ? <div className="text-[11px] font-bold">{DISPUTE[d.status]}{d.resolutionNote ? `: ${d.resolutionNote}` : ''}</div> : null}
            </div>
            {canDispute && !d ? <button type="button" onClick={() => onDispute?.(s)} className="min-h-10 px-3 text-[11px] font-bold text-[var(--accent)] hover:underline cursor-pointer">اعتراض</button> : null}
          </li>
        );
      })}
    </ul>
  );
}

function InvoiceCard({ teacherId, invoice, readOnly, onToast }: { teacherId: string; invoice: Invoice; readOnly: boolean; onToast: (m: string) => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<CountedStudent | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['ws-invoice', invoice.id], queryFn: () => fetchInvoiceDetail(teacherId, invoice), enabled: open, staleTime: 5 * 60 * 1000 });
  const canDispute = !readOnly && invoice.status === 'OPEN' && invoice.disputeUntil.toMillis() > Date.now();
  return (
    <li className="glass-card rounded-2xl p-4 text-xs space-y-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="w-full flex flex-wrap items-center justify-between gap-2 text-start cursor-pointer">
        <span>
          <span className="font-black text-sm">{invoice.monthLabel}</span>
          <span className="block text-[11px] text-[var(--text-muted)]"><bdi>{invoice.invoiceNo}</bdi> • {invoice.billedCount} طالب × {invoice.pricePerStudent} ج.م</span>
        </span>
        <span className="flex items-center gap-3">
          <span className="text-end"><span className="block font-black text-sm tabular-nums">{invoice.amount} {invoice.currency}</span><span className="text-[11px] text-[var(--text-muted)]">{STATUS[invoice.status]}</span></span>
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open ? (
        <div>
          {canDispute ? <p className="text-[11px] text-[var(--text-muted)] mb-1">تقدر تعترض على أي طالب لحد {invoice.disputeUntil.toDate().toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' })}.</p> : null}
          {q.isLoading ? <p>جارٍ التحميل...</p> : q.isError ? <p role="alert" className="text-red-600 dark:text-red-300">تعذر تحميل الكشف.</p> : <StudentRows students={q.data?.students ?? []} disputes={q.data?.disputes ?? []} canDispute={canDispute} onDispute={(s) => { setTarget(s); setReason(''); }} />}
        </div>
      ) : null}
      {target ? (
        <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => !busy && setTarget(null)}>
          <form
            dir="rtl"
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await openDispute(invoice.monthKey, target.studentId, reason);
                onToast('تم إرسال الاعتراض');
                setTarget(null);
                void qc.invalidateQueries({ queryKey: ['ws-invoice', invoice.id] });
              } catch (err) {
                onToast(userMessage(err, 'تعذر إرسال الاعتراض'));
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-md glass-card rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <DialogGuard onClose={() => setTarget(null)} locked={busy} />
            <h3 className="text-base font-black">اعتراض على احتساب {target.studentName}</h3>
            <p className="text-[var(--text-muted)]">اتحسب لأنه: {reasons(target.reasons)}</p>
            <label className="block font-bold space-y-1.5"><span>سبب الاعتراض</span><textarea required minLength={5} maxLength={400} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className="glass-input w-full rounded-xl px-3 py-2 text-sm" /></label>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setTarget(null)} className="glass-pill-btn rounded-xl px-4 min-h-11 font-bold cursor-pointer">رجوع</button>
              <button type="submit" disabled={busy || reason.trim().length < 5} className="accent-btn rounded-xl px-5 min-h-11 font-bold disabled:opacity-50 cursor-pointer">{busy ? 'جارٍ الإرسال...' : 'إرسال الاعتراض'}</button>
            </div>
          </form>
        </div>
      ) : null}
    </li>
  );
}

/** Old directory commissions still unpaid. Shown only to a teacher who owes some: at the limit new requests stop, and this says why. */
function OldCommissionAlert({ teacherId }: { teacherId: string }) {
  const { data: d } = useQuery({ queryKey: ['ws-old-commission', teacherId], queryFn: () => fetchOldCommission(teacherId), staleTime: 10 * 60 * 1000 });
  if (!d) return null;
  const cur = !d.currency || d.currency === 'EGP' ? 'ج.م' : d.currency;
  return (
    <div
      role="alert"
      className={`rounded-2xl border p-4 text-xs leading-relaxed space-y-1.5 ${
        d.stopped
          ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-200'
          : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/50 text-amber-900 dark:text-amber-200'
      }`}
    >
      <div className="font-black text-sm">{d.stopped ? 'استقبال الطلبات الجديدة واقف بسبب عمولات قديمة' : 'عليك عمولات قديمة من طلبات الدليل'}</div>
      <p>
        المطلوب: <strong>{d.due} {cur}</strong>{d.limit > 0 ? ` من حد ${d.limit} ${cur}` : ''}. ده غير الفواتير الشهرية اللي تحت. حوّل المبلغ وكلّم الدعم الفني علشان يتسجل{d.stopped ? ' وترجع تستقبل طلبات' : ''}.
      </p>
      {d.instapay || d.vodafoneCash ? (
        <div className="flex flex-wrap gap-3 pt-1 font-bold">
          {d.instapay ? <span dir="ltr">InstaPay: {d.instapay}</span> : null}
          {d.vodafoneCash ? <span dir="ltr">Vodafone Cash: {d.vodafoneCash}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/** What the platform charges the teacher, with the students behind each number. */
export function PlatformBillSection({ teacherId, readOnly, onToast }: { teacherId: string; readOnly: boolean; onToast: (m: string) => void }) {
  const [showLive, setShowLive] = useState(false);
  const count = useQuery(activeCountQuery(teacherId));
  const live = useQuery({ queryKey: ['ws-active-list', teacherId, currentMonthKey()], queryFn: () => fetchActiveStudents(teacherId, currentMonthKey()), enabled: showLive, staleTime: 10 * 60 * 1000 });
  const invoices = useQuery({ queryKey: ['ws-invoices', teacherId], queryFn: () => fetchInvoices(teacherId), staleTime: 10 * 60 * 1000 });
  return (
    <section className="space-y-4 max-w-3xl">
      <div>
        <h2 className="text-lg font-black">رسوم المنصة</h2>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          {PRICE} ج.م عن كل طالب نشط في الشهر، وأول 30 يوم مجانًا. النشط هو اللي حضر أو دخل حصة أو شاف حصة مسجلة أو امتحن أو بعت إيصال أو دخل حسابه. الطالب بيتحسب مرة واحدة، ولو اتحذف في نص الشهر بيفضل محسوب.
        </p>
      </div>
      <OldCommissionAlert teacherId={teacherId} />
      <div className="glass-card rounded-2xl p-4 text-xs space-y-3">
        <button type="button" aria-expanded={showLive} onClick={() => setShowLive(!showLive)} className="w-full flex items-center justify-between gap-2 text-start cursor-pointer">
          <span className="font-bold">الشهر الحالي لحد دلوقتي</span>
          <span className="flex items-center gap-3"><span className="font-black text-lg tabular-nums">{count.data ?? '...'} طالب</span><ChevronDown className={`w-4 h-4 transition-transform ${showLive ? 'rotate-180' : ''}`} /></span>
        </button>
        {showLive ? (live.isLoading ? <p>جارٍ التحميل...</p> : live.isError ? <p role="alert" className="text-red-600 dark:text-red-300">تعذر تحميل القايمة.</p> : <StudentRows students={live.data ?? []} disputes={[]} canDispute={false} />) : null}
      </div>
      <h3 className="text-sm font-black">الفواتير</h3>
      {invoices.isError ? <p role="alert" className="text-xs text-red-600 dark:text-red-300">تعذر تحميل الفواتير.</p> : null}
      {invoices.isSuccess && !invoices.data.length ? <p className="p-8 text-center rounded-2xl glass-card text-xs text-[var(--text-muted)]">لسه مفيش فواتير. أول كشف بيطلع يوم 1 في الشهر الجاي.</p> : null}
      <ul className="space-y-3">{(invoices.data ?? []).map((i) => <InvoiceCard key={i.id} teacherId={teacherId} invoice={i} readOnly={readOnly} onToast={onToast} />)}</ul>
      <nav aria-label="سياسات المنصة" className="flex flex-wrap gap-x-5 gap-y-1 text-xs font-bold">
        {[['/pricing', 'الأسعار ورسوم المنصة'], ['/terms', 'الشروط والأحكام'], ['/refund', 'سياسة الاسترجاع']].map(([path, label]) => (
          <a key={path} href={`${STUDENT_ORIGIN}${path}`} target="_blank" rel="noopener noreferrer" className="min-h-10 inline-flex items-center text-[var(--accent)] hover:underline">{label}</a>
        ))}
      </nav>
    </section>
  );
}
