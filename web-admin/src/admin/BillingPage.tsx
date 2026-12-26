import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  REASON_LABEL, fetchBillingMonth, fetchCounted, fetchOpenItems, fetchTeacherBilling, markAlertSeen, markInvoicePaid, resolveDispute,
  type BillingAlert, type Dispute, type Invoice,
} from '../lib/billingApi';
import type { TeacherWorkspace } from '../types/models';
import { userMessage } from '../lib/userMessage';
import { fmtNum, isDemoWorkspace } from './derive';
import type { PageProps } from './pageTypes';
import { Badge, cardCls, ConfirmModal, Empty, Field, ghostBtn, inputCls, Modal, primaryBtn } from './ui';

/** Price per active student per month, in EGP. MUST match functions/billing.js. */
const PRICE_PER_STUDENT = 10;
const FREE_DAYS = 30;

const ALERT: Record<BillingAlert['kind'], string> = {
  ACTIVITY_OVER_PAYMENTS: 'النشاط أعلى بكتير من المدفوعات',
  MASS_REMOVAL: 'حذف طلاب كتير آخر الشهر',
  NO_PAYMENT_SETTINGS: 'نشاط من غير طرق استلام دفع',
};
const EVENT: Record<string, string> = { ISSUED: 'صدرت الفاتورة', DISPUTE_OPENED: 'اعتراض من المدرس', DISPUTE_ACCEPTED: 'اعتراض مقبول', DISPUTE_REJECTED: 'اعتراض مرفوض', PAID: 'اتدفعت' };
const DISPUTE: Record<Dispute['status'], string> = { OPEN: 'مفتوح', ACCEPTED: 'مقبول', REJECTED: 'مرفوض' };
const reasonsOf = (list: string[]) => list.map((r) => REASON_LABEL[r] ?? r).join('، ');

/** The month starts within the first 30 days of the workspace. MUST match isFreeMonth() in functions/billing.js. */
function isFreeMonth(ws: TeacherWorkspace, month: string): boolean {
  const created = (ws as { createdAt?: { toDate?: () => Date } }).createdAt?.toDate?.();
  return Boolean(created) && new Date(`${month}-01T00:00:00`).getTime() < created!.getTime() + FREE_DAYS * 86_400_000;
}
const currentMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }).slice(0, 7);

function InvoiceState({ invoice }: { invoice?: Invoice }) {
  if (!invoice) return <span className="text-[var(--text-muted)]">لسه ما صدرتش</span>;
  if (invoice.status === 'PAID') return <Badge tone="ok">مدفوعة</Badge>;
  if (invoice.status === 'FREE') return <Badge tone="muted">فترة مجانية</Badge>;
  return <Badge tone={invoice.openDisputes ? 'bad' : 'warn'}>{invoice.openDisputes ? `${invoice.openDisputes} اعتراض مفتوح` : 'مطلوبة'}</Badge>;
}

function PayModal({ invoice, onClose, onDone }: { invoice: Invoice; onClose: () => void; onDone: (method: 'CASH' | 'WALLET' | 'TRANSFER', note: string) => Promise<void> }) {
  const [method, setMethod] = useState<'CASH' | 'WALLET' | 'TRANSFER'>('TRANSFER');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`تسجيل دفع فاتورة ${invoice.teacherName}`} onClose={busy ? () => undefined : onClose}>
      <p className="text-xs text-[var(--text-muted)]">{invoice.monthLabel}: {fmtNum(invoice.amount)} {invoice.currency} عن {fmtNum(invoice.billedCount)} طالب.</p>
      <Field label="طريقة الدفع">
        <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
          <option value="TRANSFER">تحويل</option>
          <option value="WALLET">محفظة</option>
          <option value="CASH">نقدًا</option>
        </select>
      </Field>
      <Field label="ملاحظة (اختياري)"><input className={inputCls} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></Field>
      <div className="flex justify-end gap-2">
        <button type="button" className={ghostBtn} disabled={busy} onClick={onClose}>رجوع</button>
        <button type="button" className={primaryBtn} disabled={busy} onClick={async () => { setBusy(true); await onDone(method, note); setBusy(false); }}>{busy ? 'جارٍ التسجيل...' : 'اتدفعت'}</button>
      </div>
    </Modal>
  );
}

type Detail = Awaited<ReturnType<typeof fetchTeacherBilling>>;

/** One teacher: active students by month, the live number, disputes and invoices. */
function TeacherDetail({ teacherId, name, startMonth, version, onClose, onPay, onResolve }: {
  teacherId: string;
  name: string;
  startMonth: string;
  /** Changes after an action, to read again. */
  version: number;
  onClose: () => void;
  onPay: (i: Invoice) => void;
  onResolve: (d: Dispute, accept: boolean) => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [month, setMonth] = useState(startMonth);
  const [counted, setCounted] = useState<Awaited<ReturnType<typeof fetchCounted>> | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    fetchTeacherBilling(teacherId).then(setDetail).catch(() => setError(true));
  }, [teacherId, version]);
  useEffect(() => {
    let alive = true;
    setCounted(null);
    fetchCounted(teacherId, month).then((v) => alive && setCounted(v)).catch(() => alive && setError(true));
    return () => { alive = false; };
  }, [teacherId, month, version]);
  const live = detail?.counts.find((c) => c.monthKey === currentMonth())?.activeCount ?? 0;
  const invoice = detail?.invoices.find((i) => i.monthKey === month);
  return (
    <Modal title={name || 'مدرس'} onClose={onClose} wide>
      {error ? <p role="alert" className="text-xs font-bold text-rose-600 dark:text-rose-300">تعذر تحميل بيانات المدرس.</p> : null}
      <p className="text-xs">طلاب نشطين الشهر ده لحد دلوقتي: <b className="text-base tabular-nums">{detail ? fmtNum(live) : '...'}</b></p>
      <table className="w-full text-xs">
        <thead><tr className="text-[var(--text-muted)] text-right"><th className="py-2">الشهر</th><th>نشطين</th><th>المستحق</th><th>الفاتورة</th></tr></thead>
        <tbody>
          {(detail?.counts ?? []).map((c) => {
            const inv = detail?.invoices.find((i) => i.monthKey === c.monthKey);
            return (
              <tr key={c.monthKey} className={`border-t border-[var(--glass-border)] ${c.monthKey === month ? 'bg-[var(--accent-soft)]' : ''}`}>
                <td className="py-1"><button type="button" aria-pressed={c.monthKey === month} onClick={() => setMonth(c.monthKey)} className="min-h-10 px-2 font-bold text-[var(--accent)] hover:underline cursor-pointer">{c.monthKey}</button></td>
                <td className="tabular-nums">{fmtNum(c.activeCount)}</td>
                <td className="tabular-nums">{inv ? `${fmtNum(inv.amount)} ${inv.currency}` : '-'}</td>
                <td><InvoiceState invoice={inv} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {detail && !detail.counts.length ? <Empty>مفيش نشاط متسجل للمدرس ده.</Empty> : null}
      {invoice?.status === 'OPEN' && !invoice.openDisputes ? <button type="button" className={primaryBtn} onClick={() => onPay(invoice)}>تسجيل دفع {invoice.monthLabel}</button> : null}
      {detail?.disputes.length ? (
        <section className="space-y-2">
          <h4 className="text-sm font-bold">الاعتراضات</h4>
          <ul className="space-y-2">{detail.disputes.map((d) => <DisputeRow key={d.id} d={d} onResolve={onResolve} />)}</ul>
        </section>
      ) : null}
      <section className="space-y-2">
        <h4 className="text-sm font-bold">الطلاب المحسوبين في {month}</h4>
        {!counted ? <p className="text-xs">جارٍ التحميل...</p> : (
          <ul className="max-h-64 overflow-y-auto divide-y divide-[var(--glass-border)] text-xs">
            {counted.students.map((s) => <li key={s.studentId} className="py-2"><b dir="auto">{s.studentName}</b><div className="text-[11px] text-[var(--text-muted)]">{reasonsOf(s.reasons)}</div></li>)}
          </ul>
        )}
        {counted?.events.length ? (
          <ol className="text-[11px] text-[var(--text-muted)] space-y-1">
            {counted.events.map((e) => <li key={e.id}>{e.at?.toDate().toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' })} - {EVENT[e.type] ?? e.type}{e.reason ? `: ${e.reason}` : ''}</li>)}
          </ol>
        ) : null}
      </section>
    </Modal>
  );
}

function DisputeRow({ d, onResolve, onOpen }: { d: Dispute; onResolve: (d: Dispute, accept: boolean) => void; onOpen?: () => void }) {
  return (
    <li className="text-xs flex flex-wrap items-center justify-between gap-2 py-2">
      <div className="min-w-0">
        {onOpen ? <button type="button" onClick={onOpen} className="font-bold text-[var(--accent)] hover:underline cursor-pointer">{d.teacherName}</button> : null}
        <div><b dir="auto">{d.studentName}</b> • {d.monthKey} • {DISPUTE[d.status]}</div>
        <div>{d.reason}</div>
        <div className="text-[11px] text-[var(--text-muted)]">اتحسب لأنه: {reasonsOf(d.reasons)}{d.resolutionNote ? ` • القرار: ${d.resolutionNote}` : ''}</div>
      </div>
      {d.status === 'OPEN' ? (
        <div className="flex gap-2">
          <button type="button" className={primaryBtn} onClick={() => onResolve(d, true)}>قبول</button>
          <button type="button" className={ghostBtn} onClick={() => onResolve(d, false)}>رفض</button>
        </div>
      ) : null}
    </li>
  );
}

export function BillingPage({ data, notify }: PageProps) {
  const [month, setMonth] = useState(currentMonth);
  const [bill, setBill] = useState<Awaited<ReturnType<typeof fetchBillingMonth>> | null>(null);
  const [open, setOpen] = useState<Awaited<ReturnType<typeof fetchOpenItems>> | null>(null);
  const [error, setError] = useState(false);
  const [version, setVersion] = useState(0);
  const [detail, setDetail] = useState<{ teacherId: string; name: string; month: string } | null>(null);
  const [paying, setPaying] = useState<Invoice | null>(null);
  const [resolving, setResolving] = useState<{ d: Dispute; accept: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (key: string) => {
    setError(false);
    try {
      const [b, o] = await Promise.all([fetchBillingMonth(key), fetchOpenItems()]);
      setBill(b);
      setOpen(o);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    setBill(null);
    void load(month);
  }, [month, load]);

  const act = async (work: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await work();
      notify(done);
      setPaying(null);
      setResolving(null);
    } catch (e) {
      notify(userMessage(e, 'تعذر تنفيذ الإجراء. حاول مرة أخرى.'), 'err');
    } finally {
      setBusy(false);
      setVersion((v) => v + 1);
      void load(month);
    }
  };

  const rows = data.workspaces
    .filter((w) => w.ownerUid && !isDemoWorkspace(w))
    .map((w) => {
      const teacherId = w.ownerUid as string;
      const invoice = bill?.invoices.find((i) => i.teacherId === teacherId);
      const count = invoice?.activeCount ?? bill?.counts.find((c) => c.teacherId === teacherId)?.activeCount ?? 0;
      const free = invoice ? invoice.status === 'FREE' : isFreeMonth(w, month);
      return { w, teacherId, invoice, count, free, due: invoice?.amount ?? (free ? 0 : count * PRICE_PER_STUDENT) };
    })
    .sort((a, b) => b.count - a.count);
  const openTeacher = (teacherId: string, name: string, monthKey: string) => setDetail({ teacherId, name, month: monthKey });

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-black text-slate-900 dark:text-white">مستحقات المدرسين</h1>
      <div className={`${cardCls} p-5 space-y-3`}>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          {PRICE_PER_STUDENT} ج.م لكل طالب نشط في الشهر، وأول {FREE_DAYS} يوم مجانية. النشط هو اللي حضر أو دخل حصة أو شاف حصة مسجلة أو امتحن أو بعت إيصال أو دخل حسابه.
          الفواتير بتصدر لوحدها يوم 1 في الشهر، والتحصيل يدوي. المساحات التجريبية خارج الحساب.
        </p>
        <input type="month" aria-label="الشهر" value={month} max={currentMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} className="glass-input rounded-xl px-3 py-2 text-xs" />
      </div>

      {error ? <p role="alert" className="text-xs font-bold text-rose-600 dark:text-rose-300">تعذر تحميل المستحقات. حدّث الصفحة.</p> : null}

      {open?.alerts.length ? (
        <section aria-label="تنبيهات" className={`${cardCls} p-5 space-y-2`}>
          <h2 className="font-black text-sm flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-600" /> تنبيهات محتاجة مراجعة</h2>
          <ul className="divide-y divide-[var(--glass-border)] text-xs">
            {open.alerts.map((a) => (
              <li key={a.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <button type="button" onClick={() => openTeacher(a.teacherId, a.teacherName, a.monthKey)} className="font-bold text-[var(--accent)] hover:underline cursor-pointer">{a.teacherName}</button>
                  <div><b>{ALERT[a.kind]}</b> • {a.monthKey}</div>
                  <div className="text-[var(--text-muted)]">{a.details}</div>
                </div>
                <button type="button" disabled={busy} className={ghostBtn} onClick={() => void act(() => markAlertSeen(a.id), 'تمت مراجعة التنبيه')}>راجعته</button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {open?.disputes.length ? (
        <section aria-label="اعتراضات" className={`${cardCls} p-5 space-y-2`}>
          <h2 className="font-black text-sm">اعتراضات مفتوحة</h2>
          <ul className="divide-y divide-[var(--glass-border)]">
            {open.disputes.map((d) => <DisputeRow key={d.id} d={d} onOpen={() => openTeacher(d.teacherId, d.teacherName, d.monthKey)} onResolve={(x, accept) => setResolving({ d: x, accept })} />)}
          </ul>
        </section>
      ) : null}

      <div className={`${cardCls} p-5 overflow-x-auto`}>
        {!bill && !error ? <div className="h-32 animate-pulse" aria-busy="true" /> : rows.length === 0 ? (
          <Empty>لا توجد مساحات مفعّلة بعد.</Empty>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[var(--text-muted)] text-right">
                <th className="py-2 font-bold">المدرس / السنتر</th>
                <th className="py-2 font-bold">طلاب نشطين</th>
                <th className="py-2 font-bold">{month === currentMonth() ? 'المتوقع' : 'المستحق'}</th>
                <th className="py-2 font-bold">الفاتورة</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ w, teacherId, invoice, count, free, due }) => (
                <tr key={w.id} className="border-t border-slate-100 dark:border-[#1F2937]">
                  <td className="py-1"><button type="button" onClick={() => openTeacher(teacherId, w.teacherName ?? '', month)} className="min-h-10 font-bold text-[var(--accent)] hover:underline cursor-pointer">{w.teacherName}</button></td>
                  <td className="tabular-nums">{fmtNum(count)}</td>
                  <td className="tabular-nums font-bold">{fmtNum(due)} ج.م{free && !invoice ? <span className="ms-2 text-[10px] text-emerald-600 dark:text-emerald-400">فترة مجانية</span> : null}</td>
                  <td><InvoiceState invoice={invoice} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 dark:border-[#1F2937] font-black">
                <td className="py-2" colSpan={2}>الإجمالي</td>
                <td className="py-2 tabular-nums" colSpan={2}>{fmtNum(rows.reduce((sum, r) => sum + r.due, 0))} ج.م</td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>

      {detail ? (
        <TeacherDetail key={`${detail.teacherId}-${detail.month}`} teacherId={detail.teacherId} name={detail.name} startMonth={detail.month} version={version} onClose={() => setDetail(null)} onPay={setPaying} onResolve={(d, accept) => setResolving({ d, accept })} />
      ) : null}
      {paying ? <PayModal invoice={paying} onClose={() => setPaying(null)} onDone={(method, note) => act(() => markInvoicePaid(paying.id, method, note), 'اتسجل دفع الفاتورة')} /> : null}
      {resolving ? (
        <ConfirmModal
          title={resolving.accept ? 'قبول الاعتراض' : 'رفض الاعتراض'}
          message={resolving.accept ? `${resolving.d.studentName} هيتشال من فاتورة ${resolving.d.monthKey} والمبلغ هيقل.` : `الفاتورة هتفضل زي ما هي، والمدرس هيشوف السبب.`}
          confirmLabel={resolving.accept ? 'قبول' : 'رفض'}
          tone={resolving.accept ? 'primary' : 'danger'}
          withInput={{ label: 'سبب القرار', required: true }}
          busy={busy}
          onConfirm={(note) => act(() => resolveDispute(resolving.d.id, resolving.accept, note), 'اتسجل القرار')}
          onClose={() => setResolving(null)}
        />
      ) : null}
    </div>
  );
}
