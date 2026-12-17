import { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { approvePlanRequest, fetchPaymentSettings, rejectPlanRequest, savePaymentSettings, tsToDate } from '../lib/firestoreApi';
import type { PaymentSettings, PlanRequest } from '../types/models';
import { fmtDate, fmtNum } from './derive';
import type { PageProps } from './pageTypes';
import { Badge, ConfirmModal, Empty, cardCls, ghostBtn, inputCls, primaryBtn } from './ui';
import { userMessage } from '../lib/userMessage';

const METHOD: Record<PlanRequest['method'], string> = {
  INSTAPAY: 'إنستا باي',
  VODAFONE_CASH: 'فودافون كاش',
  GATEWAY: 'بوابة دفع',
  OTHER: 'أخرى',
};
const TONE = { PENDING: 'warn', APPROVED: 'ok', REJECTED: 'bad' } as const;
const LABEL = { PENDING: 'قيد المراجعة', APPROVED: 'تمت الموافقة', REJECTED: 'مرفوض' } as const;

function PaymentSettingsCard() {
  const [s, setS] = useState<PaymentSettings>({});
  const [msg, setMsg] = useState('');
  useEffect(() => {
    fetchPaymentSettings().then(setS).catch(() => undefined);
  }, []);
  const set = (k: keyof PaymentSettings) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setS((p) => ({ ...p, [k]: e.target.value }));
  return (
    <div className={`${cardCls} p-5 space-y-3`}>
      <h2 className="font-black text-sm text-slate-900 dark:text-white">بيانات استلام المدفوعات (تظهر للمدرسين)</h2>
      <div className="grid md:grid-cols-3 gap-3">
        <input className={inputCls} placeholder="عنوان إنستا باي" value={s.instapay ?? ''} onChange={set('instapay')} dir="ltr" />
        <input className={inputCls} placeholder="رقم فودافون كاش" value={s.vodafoneCash ?? ''} onChange={set('vodafoneCash')} dir="ltr" />
        <input className={inputCls} placeholder="رابط بوابة الدفع (اختياري)" value={s.gatewayUrl ?? ''} onChange={set('gatewayUrl')} dir="ltr" />
      </div>
      <textarea className={inputCls} rows={2} placeholder="تعليمات إضافية للدفع" value={s.instructions ?? ''} onChange={set('instructions')} />
      <div className="flex items-center gap-3">
        <button
          className={primaryBtn}
          onClick={async () => {
            try {
              await savePaymentSettings(s);
              setMsg('تم الحفظ');
            } catch (e) {
              setMsg(userMessage(e, 'تعذر الحفظ'));
            }
          }}
        >
          حفظ
        </button>
        {msg ? <span className="text-xs text-slate-500 dark:text-slate-400">{msg}</span> : null}
      </div>
    </div>
  );
}

export function RequestsPage({ data, ownerUid, notify }: PageProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [proof, setProof] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    { kind: 'approve'; req: PlanRequest } | { kind: 'reject'; req: PlanRequest } | null
  >(null);

  const approve = (r: PlanRequest) => {
    const workspace = data.workspaces.find((w) => w.workspaceCode === r.workspaceCode);
    const plan = data.plans.find((p) => p.id === r.planId);
    if (!workspace || !plan) {
      setErr('تعذر العثور على المدرس أو الباقة (قد تكون حُذفت).');
      return;
    }
    setErr('');
    setDialog({ kind: 'approve', req: r });
  };

  const handleConfirm = async (note: string) => {
    if (!dialog) return;
    const r = dialog.req;
    setBusy(r.id);
    setErr('');
    try {
      if (dialog.kind === 'approve') {
        const workspace = data.workspaces.find((w) => w.workspaceCode === r.workspaceCode);
        const plan = data.plans.find((p) => p.id === r.planId);
        if (!workspace || !plan) throw new Error('تعذر العثور على المدرس أو الباقة.');
        await approvePlanRequest({ ownerUid, request: r, workspace, plan });
        notify(`تمت الموافقة وتفعيل باقة ${r.planName} للمعلم ${r.teacherName}`);
      } else {
        await rejectPlanRequest(r.id, note, ownerUid);
        notify(`تم رفض طلب ترقية ${r.teacherName}`);
      }
      await data.refresh();
      setDialog(null);
    } catch (e) {
      const msg = userMessage(e, 'فشل تنفيذ العملية');
      setErr(msg);
      notify(msg, 'err');
    } finally {
      setBusy(null);
    }
  };

  const pending = data.planRequests.filter((r) => r.status === 'PENDING').length;

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-black text-slate-900 dark:text-white">
        طلبات الترقية {pending ? <Badge tone="warn">{fmtNum(pending)} جديد</Badge> : null}
      </h1>
      <PaymentSettingsCard />
      {err ? (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-200 text-xs font-bold">
          {err}
        </div>
      ) : null}
      <div className={`${cardCls} p-5 overflow-x-auto`}>
        {data.planRequests.length === 0 ? (
          <Empty>لا توجد طلبات ترقية.</Empty>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400 text-right">
                <th className="py-2 font-bold">المدرس</th>
                <th className="font-bold">الباقة</th>
                <th className="font-bold">المبلغ</th>
                <th className="font-bold">الطريقة / المرجع</th>
                <th className="font-bold">التاريخ</th>
                <th className="font-bold">الحالة</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.planRequests.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 dark:border-[#243447]">
                  <td className="py-3 font-bold text-slate-900 dark:text-white">{r.teacherName}</td>
                  <td>{r.planName}</td>
                  <td className="font-black">{fmtNum(r.amount)} {r.currency}</td>
                  <td>
                    {METHOD[r.method]}
                    {r.reference ? <span className="block font-mono text-[11px] text-slate-500 dark:text-slate-400" dir="ltr">{r.reference}</span> : null}
                    {r.proofImage ? (
                      <button className="text-[#06B6D4] font-bold" onClick={() => setProof(r.proofImage ?? null)}>عرض الإيصال</button>
                    ) : null}
                  </td>
                  <td>{fmtDate(tsToDate(r.reviewedAt ?? r.createdAt))}</td>
                  <td>
                    <Badge tone={TONE[r.status]}>{LABEL[r.status]}</Badge>
                    {r.reviewNote ? <span className="block text-[11px] text-slate-500 dark:text-slate-400">{r.reviewNote}</span> : null}
                  </td>
                  <td className="text-left whitespace-nowrap space-x-2 space-x-reverse">
                    {r.status === 'PENDING' ? (
                      <>
                        <button className={primaryBtn + ' inline-flex'} disabled={busy === r.id} onClick={() => approve(r)}>
                          <Check className="w-3.5 h-3.5" /> موافقة وتفعيل الباقة
                        </button>
                        <button className={ghostBtn} disabled={busy === r.id} onClick={() => setDialog({ kind: 'reject', req: r })}>
                          <X className="w-3.5 h-3.5 inline" /> رفض
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data.hasMoreRequests ? (
          <div className="pt-4">
            <button
              type="button"
              onClick={() => void data.loadMoreRequests()}
              className={`w-full ${ghostBtn}`}
            >
              تحميل المزيد من طلبات الترقية
            </button>
          </div>
        ) : null}
      </div>
      {proof ? (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setProof(null)}>
          <img src={proof} alt="إيصال التحويل" className="max-h-[90vh] max-w-full rounded-2xl" />
        </div>
      ) : null}
      {dialog ? (
        <ConfirmModal
          title={dialog.kind === 'approve' ? 'تأكيد الموافقة وتفعيل الباقة' : 'رفض طلب الترقية'}
          message={
            dialog.kind === 'approve'
              ? `هل تريد الموافقة على ترقية ${dialog.req.teacherName} إلى باقة ${dialog.req.planName}؟ سيتم تسجيل الفاتورة وتحديث حدود الباقة فوراً.`
              : `أدخل سبب رفض طلب الترقية المقدم من ${dialog.req.teacherName}.`
          }
          confirmLabel={dialog.kind === 'approve' ? 'موافقة وتفعيل الباقة' : 'تأكيد الرفض'}
          tone={dialog.kind === 'approve' ? 'primary' : 'danger'}
          withInput={
            dialog.kind === 'reject'
              ? { label: 'سبب الرفض (يظهر للمدرس)', placeholder: 'مثال: صورة إيصال التحويل غير واضحة' }
              : undefined
          }
          busy={busy === dialog.req.id}
          onConfirm={handleConfirm}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}
