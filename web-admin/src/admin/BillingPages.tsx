import { useState } from 'react';
import { Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { deletePlan, deletePlatformPayment, seedDefaultPlans } from '../lib/firestoreApi';
import { fmtDate, fmtNum, lastKeys, monthLabel, paymentDate } from './derive';
import { METHOD_LABEL } from './modals';
import { exportPaymentsXlsx } from './OverviewPage';
import type { PageProps } from './pageTypes';
import { Badge, ConfirmModal, Empty, cardCls, ghostBtn, primaryBtn } from './ui';
import { userMessage } from '../lib/userMessage';

const TIER_LABEL = { TRIAL: 'تجريبية', PREMIUM: 'بريميوم', ANNUAL: 'سنوية', CUSTOM: 'مخصصة' } as const;

export function PlansPage({ data, notify, openPlan }: PageProps) {
  const subscribersOf = (id: string) => data.workspaces.filter((w) => w.planId === id).length;
  const [dialog, setDialog] = useState<{ kind: 'seed' } | { kind: 'delete'; id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const handleConfirm = async () => {
    if (!dialog) return;
    setBusy(true);
    try {
      if (dialog.kind === 'seed') {
        await seedDefaultPlans();
        notify('تم تحميل وتحديث باقات NexoraEDU الرسمية');
      } else {
        await deletePlan(dialog.id);
        notify(`تم حذف الباقة "${dialog.name}"`);
      }
      await data.refresh();
      setDialog(null);
    } catch (e) {
      notify(userMessage(e, 'تعذر تنفيذ العملية'), 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-black text-slate-900 dark:text-white">باقات الاشتراكات والخطط</h1>
        <div className="flex flex-wrap gap-2">
          <button
            className={ghostBtn}
            onClick={() => setDialog({ kind: 'seed' })}
          >
            تحميل باقات NexoraEDU الرسمية
          </button>
          <button className={primaryBtn} onClick={() => openPlan()}>
            <Plus className="w-4 h-4" /> باقة جديدة
          </button>
        </div>
      </div>
      {data.plans.length === 0 ? (
        <div className={cardCls}><Empty>لا توجد باقات. أنشئ باقة (مثلاً: تجريبية 14 يوم، بريميوم شهري، سنوية).</Empty></div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {data.plans.map((p) => {
            const hasDiscount = Boolean(p.originalPrice && p.originalPrice > p.price);
            const discountPct = hasDiscount
              ? Math.round(((p.originalPrice! - p.price) / p.originalPrice!) * 100)
              : 0;
            return (
              <div key={p.id} className={`${cardCls} p-5 space-y-3`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-black text-slate-900 dark:text-white">{p.name}</h3>
                  <Badge tone={p.active ? 'ok' : 'muted'}>{p.active ? 'فعّالة' : 'متوقفة'}</Badge>
                </div>
                {hasDiscount || p.offerLabel ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {p.offerLabel ? <Badge tone="warn">{p.offerLabel}</Badge> : null}
                    {hasDiscount ? <Badge tone="ok">خصم {fmtNum(discountPct)}%</Badge> : null}
                  </div>
                ) : null}
                <div className="flex flex-wrap items-baseline gap-2">
                  <div className="text-3xl font-black text-slate-900 dark:text-white">
                    {fmtNum(p.price)} <span className="text-sm font-bold text-slate-500 dark:text-slate-400">{p.currency}</span>
                  </div>
                  {hasDiscount ? (
                    <span className="text-sm font-bold text-slate-400 dark:text-slate-500 line-through">
                      بدلاً من {fmtNum(p.originalPrice!)} {p.currency}
                    </span>
                  ) : null}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
                  <div>النوع: {TIER_LABEL[p.tier] ?? p.tier} · المدة: {fmtNum(p.durationDays)} يوم</div>
                  <div>
                    الطلاب: {p.maxStudents != null ? fmtNum(p.maxStudents) : 'بلا حد'} · المساعدون:{' '}
                    {p.maxAssistants != null ? fmtNum(p.maxAssistants) : 'بلا حد'}
                  </div>
                  {p.description ? <div>{p.description}</div> : null}
                  <div className="font-bold text-slate-700 dark:text-slate-200">{fmtNum(subscribersOf(p.id))} مشترك حالياً</div>
                </div>
                <div className="flex gap-2 pt-1">
                  <button className={ghostBtn} onClick={() => openPlan(p)}>
                    <Pencil className="w-3.5 h-3.5 inline me-1" />تعديل
                  </button>
                  <button className={ghostBtn} onClick={() => setDialog({ kind: 'delete', id: p.id, name: p.name })}>
                    <Trash2 className="w-3.5 h-3.5 inline me-1" />حذف
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {dialog ? (
        <ConfirmModal
          title={dialog.kind === 'seed' ? 'تحميل الباقات الرسمية' : 'تأكيد حذف الباقة'}
          message={
            dialog.kind === 'seed'
              ? 'هل تريد إضافة أو تحديث باقات NexoraEDU الرسمية (Starter / Pro / Plus / Center)؟'
              : `هل تريد حذف الباقة "${dialog.name}"؟ لن يتأثر المشتركون الحاليون.`
          }
          confirmLabel={dialog.kind === 'seed' ? 'تحميل الباقات' : 'حذف الباقة'}
          tone={dialog.kind === 'seed' ? 'primary' : 'danger'}
          busy={busy}
          onConfirm={handleConfirm}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}

export function PaymentsPage({ data, notify, search, openPayment, openInvoice, canExport }: PageProps) {
  const [month, setMonth] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; no: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const q = search.trim().toLowerCase();
  const rows = data.payments.filter((p) => {
    const d = paymentDate(p);
    const mk = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : '';
    return (
      (!month || mk === month) &&
      (!q ||
        p.teacherName.toLowerCase().includes(q) ||
        p.invoiceNo.toLowerCase().includes(q) ||
        p.planName.toLowerCase().includes(q))
    );
  });
  const total = rows.reduce((s, p) => s + p.amount, 0);

  const confirmDeletePayment = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deletePlatformPayment(deleteTarget.id);
      await data.refresh();
      notify(`تمت أرشفة الدفعة ${deleteTarget.no}`);
      setDeleteTarget(null);
    } catch (e) {
      notify(userMessage(e, 'تعذر حذف الدفعة'), 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-black text-slate-900 dark:text-white">المدفوعات والفواتير</h1>
        <div className="flex flex-wrap gap-2">
          <select
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            aria-label="تصفية حسب الشهر"
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-white dark:bg-[#1B2836] text-base sm:text-xs font-bold text-slate-700 dark:text-slate-200"
          >
            <option value="">كل الشهور</option>
            {lastKeys(12).reverse().map((k) => (
              <option key={k} value={k}>
                {monthLabel(k)} {k.split('-')[0]}
              </option>
            ))}
          </select>
          {canExport ? (
          <button className={ghostBtn} onClick={() => exportPaymentsXlsx(rows)}>
            <Download className="w-4 h-4 inline me-1.5" />تصدير Excel
          </button>
          ) : null}
          <button className={primaryBtn} onClick={() => openPayment()}>
            <Plus className="w-4 h-4" /> تسجيل دفعة
          </button>
        </div>
      </div>
      <div className={`${cardCls} p-5 overflow-x-auto`}>
        <div className="text-xs text-slate-500 dark:text-slate-400 mb-3">
          {fmtNum(rows.length)} عملية · الإجمالي <b className="text-slate-900 dark:text-white">{fmtNum(total)} ج.م</b>
        </div>
        {rows.length === 0 ? (
          <Empty>لا توجد مدفوعات.</Empty>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400 text-right">
                <th className="py-2 font-bold">الفاتورة</th>
                <th className="font-bold">المدرس</th>
                <th className="font-bold">الباقة</th>
                <th className="font-bold">التاريخ</th>
                <th className="font-bold">الطريقة</th>
                <th className="font-bold">المبلغ</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="border-t border-slate-100 dark:border-[#243447]">
                  <td className="py-3 font-mono text-[11px]">{p.invoiceNo}</td>
                  <td className="font-bold text-slate-900 dark:text-white">{p.teacherName}</td>
                  <td>{p.planName}</td>
                  <td>{fmtDate(paymentDate(p))}</td>
                  <td>{METHOD_LABEL[p.method]}</td>
                  <td className="font-black">{fmtNum(p.amount)} {p.currency}</td>
                  <td className="text-left whitespace-nowrap space-x-2 space-x-reverse">
                    <button className={ghostBtn} onClick={() => openInvoice(p)}>فاتورة</button>
                    <button
                      type="button"
                      aria-label={`حذف الدفعة ${p.invoiceNo}`}
                      title={`حذف الدفعة ${p.invoiceNo}`}
                      className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold text-red-600 dark:text-red-400 hover:border-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
                      onClick={() => setDeleteTarget({ id: p.id, no: p.invoiceNo })}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {deleteTarget ? (
        <ConfirmModal
          title="تأكيد حذف الدفعة"
          message={`هل تريد حذف الدفعة ${deleteTarget.no}؟ لن تتغير باقة المدرس تلقائياً.`}
          confirmLabel="حذف الدفعة"
          tone="danger"
          busy={busy}
          onConfirm={confirmDeletePayment}
          onClose={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}
