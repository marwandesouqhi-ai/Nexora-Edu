import { useState } from 'react';
import { Printer } from 'lucide-react';
import {
  recordPlatformPayment,
  replySupportTicket,
  resolvePlanFeatures,
  savePlan,
  tsToDate,
  updateWorkspaceCustomFeatures,
} from '../lib/firestoreApi';
import { FEATURE_REGISTRY, isFeatureEnabled } from '../lib/featureFlags';
import type {
  PaymentMethod,
  PlanFeatures,
  PlanTier,
  PlatformPayment,
  PlatformPlan,
  SupportTicket,
  TeacherWorkspace,
} from '../types/models';
import { fmtDate } from './derive';
import { Field, Modal, ghostBtn, inputCls, primaryBtn } from './ui';
import { userMessage } from '../lib/userMessage';

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: 'نقدي',
  WALLET: 'محفظة إلكترونية',
  TRANSFER: 'تحويل بنكي',
};

export function PaymentModal({
  ownerUid,
  workspaces,
  plans,
  preselected,
  onClose,
  onDone,
}: {
  ownerUid: string;
  workspaces: TeacherWorkspace[];
  plans: PlatformPlan[];
  preselected?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const activePlans = plans.filter((p) => p.active);
  const [wsCode, setWsCode] = useState(preselected ?? workspaces[0]?.workspaceCode ?? '');
  const [planId, setPlanId] = useState(activePlans[0]?.id ?? '');
  const [amount, setAmount] = useState<string>(activePlans[0] ? String(activePlans[0].price) : '');
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const ws = workspaces.find((w) => w.workspaceCode === wsCode);
  const plan = activePlans.find((p) => p.id === planId);
  const currentEnd = ws ? tsToDate(ws.planExpiresAt) : null;
  const startsFrom = currentEnd && currentEnd > new Date() ? currentEnd : new Date();

  const submit = async () => {
    if (!ws || !plan) return;
    setBusy(true);
    setErr(null);
    try {
      await recordPlatformPayment({
        ownerUid,
        workspace: ws,
        plan,
        amount: Number(amount) || 0,
        method,
        notes,
      });
      onDone();
      onClose();
    } catch (e) {
      setErr(userMessage(e, 'تعذر تسجيل الدفعة'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="تسجيل دفعة اشتراك / تجديد" onClose={onClose}>
      {activePlans.length === 0 ? (
        <p className="text-xs text-amber-700 dark:text-amber-300">أضف باقة فعّالة أولاً من صفحة "باقات الاشتراكات".</p>
      ) : (
        <>
          <Field label="المدرس / السنتر">
            <select className={inputCls} value={wsCode} onChange={(e) => setWsCode(e.target.value)}>
              {workspaces.map((w) => (
                <option key={w.id} value={w.workspaceCode}>
                  {w.teacherName} — {w.subject}
                </option>
              ))}
            </select>
          </Field>
          <Field label="الباقة">
            <select
              className={inputCls}
              value={planId}
              onChange={(e) => {
                setPlanId(e.target.value);
                const p = activePlans.find((x) => x.id === e.target.value);
                if (p) setAmount(String(p.price));
              }}
            >
              {activePlans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.price} {p.currency} / {p.durationDays} يوم
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="المبلغ المدفوع">
              <input className={inputCls} type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field label="طريقة الدفع">
              <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>{METHOD_LABEL[m]}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="ملاحظات (اختياري)">
            <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {plan ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              تبدأ الفترة من {fmtDate(startsFrom)} وتنتهي في{' '}
              {fmtDate(new Date(startsFrom.getTime() + plan.durationDays * 86_400_000))}.
            </p>
          ) : null}
          {err ? <p className="text-xs text-red-600 dark:text-red-400 font-bold">{err}</p> : null}
          <div className="flex justify-end gap-2 pt-1">
            <button className={ghostBtn} onClick={onClose}>إلغاء</button>
            <button className={primaryBtn} disabled={busy || !ws || !plan || amount === ''} onClick={submit}>
              {busy ? 'جارٍ الحفظ...' : 'تسجيل الدفعة وتفعيل الباقة'}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

export function PlanModal({
  plan,
  onClose,
  onDone,
}: {
  plan?: PlatformPlan;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(plan?.name ?? '');
  const [tier, setTier] = useState<PlanTier>(plan?.tier ?? 'PREMIUM');
  const [price, setPrice] = useState(String(plan?.price ?? ''));
  const [originalPrice, setOriginalPrice] = useState(plan?.originalPrice != null ? String(plan.originalPrice) : '');
  const [offerLabel, setOfferLabel] = useState(plan?.offerLabel ?? '');
  const [days, setDays] = useState(String(plan?.durationDays ?? 30));
  const [maxStudents, setMaxStudents] = useState(plan?.maxStudents != null ? String(plan.maxStudents) : '');
  const [maxAssistants, setMaxAssistants] = useState(plan?.maxAssistants != null ? String(plan.maxAssistants) : '');
  const [description, setDescription] = useState(plan?.description ?? '');
  const isTrialPlan = plan?.id === 'starter';
  const [daily, setDaily] = useState(() => ({
    students: String(plan?.dailyLimits?.students ?? 10),
    attendance: String(plan?.dailyLimits?.attendance ?? 60),
    payments: String(plan?.dailyLimits?.payments ?? 30),
    examResults: String(plan?.dailyLimits?.examResults ?? 60),
  }));
  const [features, setFeatures] = useState<PlanFeatures>(() => resolvePlanFeatures(plan));
  const [active, setActive] = useState(plan?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const priceNum = Number(price) || 0;
  const origNum = originalPrice.trim() === '' ? null : Number(originalPrice);
  const previewDiscountPct =
    origNum !== null && Number.isFinite(origNum) && origNum > priceNum
      ? Math.round(((origNum - priceNum) / origNum) * 100)
      : 0;
  const previewSaved = origNum !== null && Number.isFinite(origNum) && origNum > priceNum ? origNum - priceNum : 0;

  const submit = async () => {
    if (origNum !== null && (!Number.isFinite(origNum) || origNum <= priceNum)) {
      setErr('السعر قبل الخصم يجب أن يكون أكبر من السعر الحالي');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await savePlan({
        id: plan?.id,
        name,
        tier,
        price: priceNum,
        originalPrice: origNum,
        offerLabel: offerLabel.trim() || null,
        durationDays: Number(days) || 30,
        maxStudents: maxStudents === '' ? null : Number(maxStudents),
        maxAssistants: maxAssistants === '' ? null : Number(maxAssistants),
        features,
        dailyLimits: isTrialPlan
          ? {
              students: Math.max(0, Math.round(Number(daily.students) || 0)),
              attendance: Math.max(0, Math.round(Number(daily.attendance) || 0)),
              payments: Math.max(0, Math.round(Number(daily.payments) || 0)),
              examResults: Math.max(0, Math.round(Number(daily.examResults) || 0)),
            }
          : undefined,
        description,
        active,
      });
      onDone();
      onClose();
    } catch (e) {
      setErr(userMessage(e, 'تعذر الحفظ'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={plan ? 'تعديل الباقة' : 'باقة جديدة'} onClose={onClose}>
      <Field label="اسم الباقة">
        <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="باقة بريميوم" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="السعر الحالي / بعد الخصم (ج.م)">
          <input className={inputCls} type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label="السعر قبل الخصم (اختياري — ج.م)">
          <input
            className={inputCls}
            type="number"
            min={0}
            value={originalPrice}
            onChange={(e) => setOriginalPrice(e.target.value)}
            placeholder="مثلاً 650 (يظهر مشطوباً)"
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="شارة العرض التسويقية (اختياري)">
          <input
            className={inputCls}
            maxLength={40}
            value={offerLabel}
            onChange={(e) => setOfferLabel(e.target.value)}
            placeholder="مثلاً: عرض الإطلاق أو الأكثر طلباً"
          />
        </Field>
        <Field label="المدة (يوم)">
          <input className={inputCls} type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} />
        </Field>
      </div>
      {previewSaved > 0 ? (
        <div className="rounded-xl bg-[#ECFDF5] dark:bg-[#0B352A] border border-[#10B981]/30 px-3 py-2 text-xs font-bold text-[#047857] dark:text-[#34D399]">
          معاينة العرض: {priceNum.toLocaleString('ar-EG')} ج.م{' '}
          <span className="line-through opacity-75 mx-1">بدلاً من {origNum!.toLocaleString('ar-EG')} ج.م</span>
          (خصم {previewDiscountPct}% — توفير {previewSaved.toLocaleString('ar-EG')} ج.م)
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="أقصى عدد طلاب">
          <input className={inputCls} type="number" min={0} value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} placeholder="بلا حد" />
        </Field>
        <Field label="أقصى عدد مساعدين">
          <input className={inputCls} type="number" min={0} value={maxAssistants} onChange={(e) => setMaxAssistants(e.target.value)} placeholder="بلا حد" />
        </Field>
      </div>
      {isTrialPlan ? (
        <div className="grid grid-cols-2 gap-3">
          {(
            [
              ['students', 'طلاب جدد / يوم'],
              ['attendance', 'تسجيلات حضور / يوم'],
              ['payments', 'دفعات / يوم'],
              ['examResults', 'درجات امتحان / يوم'],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={label}>
              <input className={inputCls} type="number" min={0} value={daily[key]} onChange={(e) => setDaily((prev) => ({ ...prev, [key]: e.target.value }))} />
            </Field>
          ))}
        </div>
      ) : null}
      <Field label="النوع">
        <select className={inputCls} value={tier} onChange={(e) => setTier(e.target.value as PlanTier)}>
          <option value="TRIAL">تجريبية</option>
          <option value="PREMIUM">بريميوم</option>
          <option value="ANNUAL">سنوية</option>
          <option value="CUSTOM">مخصصة</option>
        </select>
      </Field>
      <Field label="وصف (اختياري)">
        <input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="space-y-1.5">
        <div className="text-xs font-bold text-slate-600 dark:text-slate-300">ميزات الباقة المفعّلة</div>
        <div className="grid grid-cols-2 gap-2 text-xs text-slate-700 dark:text-slate-200">
          {(
            [
              ['qrAttendance', 'حضور بالكاميرا QR'],
              ['whatsappAlerts', 'تنبيهات واتساب'],
              ['financialReports', 'التقارير المالية والمصروفات'],
              ['examsModule', 'الامتحانات والدرجات'],
              ['nfcAttendance', 'بطاقات NFC'],
              ['multiTeacher', 'إدارة عدة مدرسين'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={features[key]}
                onChange={(e) => setFeatures((prev) => ({ ...prev, [key]: e.target.checked }))}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>
      <label className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        باقة فعّالة (تظهر عند تسجيل الدفعات)
      </label>
      {err ? <p className="text-xs text-red-600 dark:text-red-400 font-bold">{err}</p> : null}
      <div className="flex justify-end gap-2 pt-1">
        <button className={ghostBtn} onClick={onClose}>إلغاء</button>
        <button className={primaryBtn} disabled={busy || !name.trim() || price === ''} onClick={submit}>
          {busy ? 'جارٍ الحفظ...' : 'حفظ'}
        </button>
      </div>
    </Modal>
  );
}

function printInvoiceHtml(title: string, rows: [string, string][]) {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: 'IBM Plex Sans Arabic', Arial, sans-serif; direction: rtl; color: #0f172a; margin: 0; }
  .head { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #1d4ed8; padding-bottom: 14px; margin-bottom: 20px; }
  .brand { display: flex; align-items: center; gap: 10px; }
  .brand img { width: 42px; height: 42px; border-radius: 10px; }
  .brand h1 { margin: 0; font-size: 20px; color: #1d4ed8; }
  .brand p { margin: 2px 0 0; font-size: 12px; color: #64748b; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  td { padding: 12px 14px; border-bottom: 1px solid #e2e8f0; font-size: 13px; }
  td.k { color: #64748b; width: 35%; font-weight: 600; }
  td.v { color: #0f172a; font-weight: 800; }
  .foot { margin-top: 28px; font-size: 11px; color: #64748b; text-align: center; }
</style></head><body>
<div class="head">
  <div class="brand">
    <img src="${window.location.origin}/icon-192.png" alt="NexoraEDU" />
    <div><h1>NexoraEDU</h1><p>${esc(title)}</p></div>
  </div>
  <div style="font-size:12px;color:#475569">${new Date().toLocaleDateString('ar-EG')}</div>
</div>
<table>${rows.map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td class="v">${esc(v)}</td></tr>`).join('')}</table>
<div class="foot">مستند صادر من لوحة إدارة منصة NexoraEDU</div>
<script>window.onload=function(){window.focus();window.print();};</script>
</body></html>`;
  const w = window.open('', '_blank', 'width=820,height=720');
  if (!w) {
    window.print();
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}

export function InvoiceModal({ payment, onClose }: { payment: PlatformPayment; onClose: () => void }) {
  const rows: [string, string][] = [
    ['رقم الفاتورة', payment.invoiceNo],
    ['التاريخ', fmtDate(tsToDate(payment.createdAt))],
    ['المدرس / السنتر', payment.teacherName],
    ['كود المساحة', payment.workspaceCode],
    ['الفترة', `${fmtDate(tsToDate(payment.periodStart))} → ${fmtDate(tsToDate(payment.periodEnd))}`],
    ['طريقة الدفع', METHOD_LABEL[payment.method] ?? payment.method],
    ['المبلغ', `${payment.amount.toLocaleString('en-US')} ${payment.currency}`],
  ];
  if (payment.notes) rows.push(['ملاحظات', payment.notes]);

  return (
    <Modal title="فاتورة" onClose={onClose}>
      <div className="rounded-2xl border border-slate-200 dark:border-[#243447] divide-y divide-slate-100 dark:divide-[#243447]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-start justify-between gap-4 px-4 py-2.5 text-xs">
            <span className="text-slate-500 dark:text-slate-400">{k}</span>
            <span className="font-bold text-slate-900 dark:text-white text-left">{v}</span>
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-2 no-print">
        <button className={ghostBtn} onClick={onClose}>إغلاق</button>
        <button className={primaryBtn} onClick={() => printInvoiceHtml(`فاتورة رقم ${payment.invoiceNo}`, rows)}>
          <Printer className="w-4 h-4" /> طباعة
        </button>
      </div>
    </Modal>
  );
}

export function ReplyModal({
  ticket,
  onClose,
  onDone,
}: {
  ticket: SupportTicket;
  onClose: () => void;
  onDone: () => void;
}) {
  const [status, setStatus] = useState<SupportTicket['status']>(ticket.status);
  const [text, setText] = useState(ticket.ownerReply ?? '');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await replySupportTicket(ticket.id, status, text);
      onDone();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`الرد على: ${ticket.subject}`} onClose={onClose}>
      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{ticket.description}</p>
      <Field label="الحالة">
        <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as SupportTicket['status'])}>
          <option value="OPEN">مفتوحة</option>
          <option value="IN_PROGRESS">قيد المعالجة</option>
          <option value="RESOLVED">تم الحل</option>
        </select>
      </Field>
      <Field label="الرد">
        <textarea className={inputCls} rows={4} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <div className="flex justify-end gap-2">
        <button className={ghostBtn} onClick={onClose}>إلغاء</button>
        <button className={primaryBtn} disabled={busy} onClick={submit}>{busy ? 'جارٍ الحفظ...' : 'حفظ الرد'}</button>
      </div>
    </Modal>
  );
}

export function TeacherFeaturesModal({
  workspace,
  onClose,
  onDone,
}: {
  workspace: TeacherWorkspace;
  onClose: () => void;
  onDone: () => void;
}) {
  const planFeatures = resolvePlanFeatures(workspace);
  const [overrides, setOverrides] = useState<Record<string, boolean>>(
    () => ({ ...(workspace.customFeatureOverrides ?? {}) })
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const toggle = (key: string) => {
    const currentlyEnabled = isFeatureEnabled(
      { planFeatures, customFeatureOverrides: overrides },
      key as keyof typeof FEATURE_REGISTRY
    );
    setOverrides((prev) => ({ ...prev, [key]: !currentlyEnabled }));
  };

  const resetKey = (key: string) => {
    setOverrides((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await updateWorkspaceCustomFeatures(workspace.workspaceCode, overrides);
      onDone();
      onClose();
    } catch (e) {
      setErr(userMessage(e, 'تعذر حفظ الميزات'));
    } finally {
      setBusy(false);
    }
  };

  const items = Object.values(FEATURE_REGISTRY);

  return (
    <Modal title={`الميزات والإضافات الخاصة — ${workspace.teacherName}`} onClose={onClose}>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        تحكم مخصص في ميزات المعلم (تجاوز فوري فوق الباقة الحالية: {workspace.planName || 'Starter'}).
      </p>
      <div className="space-y-2.5 max-h-[55vh] overflow-y-auto ps-1">
        {items.map((item) => {
          const isOverridden = typeof overrides[item.key] === 'boolean';
          const enabled = isFeatureEnabled(
            { planFeatures, customFeatureOverrides: overrides },
            item.key
          );
          return (
            <div
              key={item.key}
              className="p-3 rounded-2xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-xs text-slate-900 dark:text-white">
                    {item.title}
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                      item.category === 'addon'
                        ? 'bg-[#06B6D4]/15 text-[#0891B2] dark:text-[#22D3EE]'
                        : 'bg-slate-200 dark:bg-[#243447] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {item.category === 'addon' ? 'إضافة خاصة' : 'ميزة باقة'}
                  </span>
                  {item.status === 'coming_soon' ? (
                    <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-500/15 text-amber-600 dark:text-amber-300">
                      قريباً
                    </span>
                  ) : null}
                  {isOverridden ? (
                    <button
                      type="button"
                      onClick={() => resetKey(item.key)}
                      className="text-[10px] text-amber-600 dark:text-amber-300 underline"
                    >
                      إعادة للباقة
                    </button>
                  ) : null}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {item.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => toggle(item.key)}
                disabled={item.status === 'coming_soon' && !enabled}
                title={item.status === 'coming_soon' && !enabled ? 'الميزة لسه مالهاش واجهة — قريباً' : undefined}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  enabled
                    ? 'bg-[#10B981] text-white'
                    : 'bg-slate-200 dark:bg-[#243447] text-slate-600 dark:text-slate-300'
                }`}
              >
                {enabled ? 'مفعّلة' : 'معطّلة'}
              </button>
            </div>
          );
        })}
      </div>
      {err ? <p className="text-xs text-red-600 dark:text-red-400 font-bold">{err}</p> : null}
      <div className="flex justify-end gap-2 pt-1">
        <button className={ghostBtn} onClick={onClose}>إلغاء</button>
        <button className={primaryBtn} disabled={busy} onClick={submit}>
          {busy ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
        </button>
      </div>
    </Modal>
  );
}
