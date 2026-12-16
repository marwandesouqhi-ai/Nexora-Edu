import { useEffect, useMemo, useState } from 'react';
import { compressImage, compressionNote } from '../lib/imageCompress';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { doc, getDoc } from 'firebase/firestore';
import { CheckCircle2, Clock, Rocket, Upload, XCircle } from 'lucide-react';
import { db } from '../lib/firebase';
import {
  createPlanRequest,
  fetchActivePlans,
  fetchPaymentSettings,
  fetchPlanRequests,
  resolvePlanFeatures,
  tsToDate,
  type PlanUsage,
} from '../lib/firestoreApi';
import type { PlanRequest, PlanRequestMethod, PlatformPlan } from '../types/models';
import { safeHttpsUrl } from '../lib/utils';

const card = 'p-5 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447]';
const input =
  'w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-sm outline-none focus:border-[#10B981]';

const STATUS = {
  PENDING: { label: 'قيد المراجعة', cls: 'text-amber-600', icon: Clock },
  APPROVED: { label: 'تمت الموافقة', cls: 'text-emerald-600', icon: CheckCircle2 },
  REJECTED: { label: 'مرفوض', cls: 'text-red-600', icon: XCircle },
} as const;

export function MyPlanSection({
  teacherId,
  teacherName,
  workspaceCode,
  usage,
  onSubmitted,
}: {
  teacherId: string;
  teacherName: string;
  workspaceCode: string;
  usage: PlanUsage | null;
  onSubmitted: () => void;
}) {
  const qc = useQueryClient();
  const [expires, setExpires] = useState<Date | null>(null);
  const [annual, setAnnual] = useState(false);
  const [proofNote, setProofNote] = useState('');
  const [selected, setSelected] = useState<PlatformPlan | null>(null);
  const [method, setMethod] = useState<PlanRequestMethod>('INSTAPAY');
  const [reference, setReference] = useState('');
  const [proof, setProof] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const plans = useQuery({ queryKey: ['active-plans'], queryFn: fetchActivePlans, staleTime: 5 * 60_000 });
  const settings = useQuery({ queryKey: ['payment-settings'], queryFn: fetchPaymentSettings, staleTime: 5 * 60_000 });
  const requests = useQuery({ queryKey: ['my-plan-requests', teacherId], queryFn: () => fetchPlanRequests(teacherId) });

  useEffect(() => {
    if (!workspaceCode) return;
    getDoc(doc(db, 'teacher_workspaces', workspaceCode))
      .then((s) => setExpires(tsToDate(s.data()?.planExpiresAt)))
      .catch(() => undefined);
  }, [workspaceCode]);

  const visible = useMemo(
    () => (plans.data ?? []).filter((p) => (annual ? p.durationDays >= 300 : p.durationDays < 300)),
    [plans.data, annual]
  );
  const pending = (requests.data ?? []).some((r) => r.status === 'PENDING');
  const activeExpiry = usage?.expiresAt ?? expires;
  const daysLeft = activeExpiry ? Math.ceil((activeExpiry.getTime() - Date.now()) / 86_400_000) : null;
  // Temporary default payment number until a payment gateway exists; owner settings override it.
  const DEFAULT_PAY = '01060723106';
  const s = {
    ...(settings.data ?? {}),
    instapay: settings.data?.instapay || DEFAULT_PAY,
    vodafoneCash: settings.data?.vodafoneCash || DEFAULT_PAY,
  };

  const submit = async () => {
    if (!selected) return setError('اختر الباقة أولاً.');
    if (!reference.trim() && !proof) return setError('أدخل رقم العملية أو ارفع صورة التحويل.');
    setBusy(true);
    setError('');
    try {
      await createPlanRequest({ teacherId, workspaceCode, teacherName, plan: selected, method, reference, proofImage: proof });
      setSelected(null);
      setReference('');
      setProof(null);
      await qc.invalidateQueries({ queryKey: ['my-plan-requests', teacherId] });
      onSubmitted();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر إرسال الطلب');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5" dir="rtl">
      <div className={`${card} flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex items-center gap-3">
          <Rocket className="w-6 h-6 text-[#10B981]" />
          <div>
            <div className="font-black">{usage?.planName || 'Starter (مجانية)'}</div>
            <div className="text-xs text-slate-500">
              {usage
                ? `الطلاب ${usage.students} / ${Number.isFinite(usage.maxStudents) ? usage.maxStudents : '∞'}`
                : '—'}
              {daysLeft !== null ? ` • ${daysLeft > 0 ? `متبقي ${daysLeft} يوم` : 'انتهت صلاحية الباقة'}` : ''}
            </div>
          </div>
        </div>
        {pending ? <span className="text-xs font-bold text-amber-600">لديك طلب ترقية قيد المراجعة</span> : null}
      </div>

      <div className={`${card} space-y-4`}>
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm">اختر الباقة</h3>
          <div className="flex rounded-xl overflow-hidden border border-slate-200 dark:border-[#243447] text-xs font-bold">
            {([false, true] as const).map((a) => (
              <button
                key={String(a)}
                onClick={() => { setAnnual(a); setSelected(null); }}
                className={`px-4 py-1.5 ${annual === a ? 'bg-[#10B981] text-white' : ''}`}
              >
                {a ? 'سنوي' : 'شهري'}
              </button>
            ))}
          </div>
        </div>
        {plans.isLoading ? <div className="text-xs text-slate-400">جارٍ التحميل...</div> : null}
        {!plans.isLoading && visible.length === 0 ? (
          <div className="text-xs text-slate-400">لا توجد باقات متاحة حالياً. تواصل مع الدعم.</div>
        ) : null}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {visible.map((p) => {
            const pf = resolvePlanFeatures(p);
            const hasDiscount = Boolean(p.originalPrice && p.originalPrice > p.price);
            const discountPct = hasDiscount
              ? Math.round(((p.originalPrice! - p.price) / p.originalPrice!) * 100)
              : 0;
            const savedAmount = hasDiscount ? p.originalPrice! - p.price : 0;
            const badges = [
              pf.qrAttendance ? 'حضور QR' : null,
              pf.whatsappAlerts ? 'تنبيهات واتساب' : null,
              pf.financialReports ? 'تقارير مالية' : null,
              pf.examsModule ? 'الامتحانات' : null,
              pf.nfcAttendance ? 'NFC' : null,
              pf.multiTeacher ? 'تعدد المدرسين' : null,
            ].filter(Boolean) as string[];
            return (
              <button
                key={p.id}
                onClick={() => setSelected(p)}
                className={`text-right p-4 rounded-2xl border-2 transition space-y-2 ${
                  selected?.id === p.id ? 'border-[#10B981] bg-[#10B981]/5' : 'border-slate-200 dark:border-[#243447]'
                }`}
              >
                {hasDiscount || p.offerLabel ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2.5 py-0.5 rounded-full bg-gradient-to-l from-amber-500 to-orange-500 text-white text-[10px] font-black shadow-xs">
                      🔥 {p.offerLabel || `خصم ${discountPct.toLocaleString('ar-EG')}%`}
                    </span>
                    {p.offerLabel && hasDiscount ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] dark:bg-[#0B352A] text-[#047857] dark:text-[#34D399] text-[10px] font-black">
                        وفر {discountPct.toLocaleString('ar-EG')}%
                      </span>
                    ) : null}
                  </div>
                ) : null}
                <div className="font-black text-sm">{p.name}</div>
                <div className="flex flex-wrap items-baseline gap-2">
                  <div className="text-2xl font-black text-[#10B981]">
                    {p.price.toLocaleString('ar-EG')} <span className="text-xs text-slate-500">{p.currency}</span>
                  </div>
                  {hasDiscount ? (
                    <span className="text-xs font-bold text-slate-400 dark:text-slate-500 line-through">
                      بدلاً من {p.originalPrice!.toLocaleString('ar-EG')} {p.currency}
                    </span>
                  ) : null}
                </div>
                {savedAmount > 0 ? (
                  <div className="inline-block px-2 py-0.5 rounded-lg bg-[#ECFDF5] dark:bg-[#0B352A] text-[#047857] dark:text-[#34D399] text-[10px] font-extrabold">
                    توفير {savedAmount.toLocaleString('ar-EG')} {p.currency}
                  </div>
                ) : null}
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  الطلاب: {p.maxStudents != null ? p.maxStudents.toLocaleString('ar-EG') : 'بلا حد'} • المساعدون:{' '}
                  {p.maxAssistants != null ? p.maxAssistants.toLocaleString('ar-EG') : 'بلا حد'}
                </div>
                {p.description ? <div className="text-[11px] text-slate-500">{p.description}</div> : null}
                {badges.length > 0 ? (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {badges.map((b) => (
                      <span
                        key={b}
                        className="px-2 py-0.5 rounded-full bg-[#ECFDF5] dark:bg-[#10B981]/15 text-[#10B981] dark:text-[#34D399] text-[10px] font-bold"
                      >
                        {b}
                      </span>
                    ))}
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {selected ? (
        <div className={`${card} space-y-4`}>
          <h3 className="font-bold text-sm flex flex-wrap items-center gap-2">
            <span>
              الدفع: {selected.name} — {selected.price.toLocaleString('ar-EG')} {selected.currency}
            </span>
            {selected.originalPrice && selected.originalPrice > selected.price ? (
              <span className="text-xs text-slate-400 dark:text-slate-500 line-through font-bold">
                بدلاً من {selected.originalPrice.toLocaleString('ar-EG')} {selected.currency}
              </span>
            ) : null}
          </h3>
          <div className="grid md:grid-cols-2 gap-3 text-xs">
            {s.instapay ? (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2836]">
                إنستا باي: <b className="font-mono" dir="ltr">{s.instapay}</b>
              </div>
            ) : null}
            {s.vodafoneCash ? (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2836]">
                فودافون كاش: <b className="font-mono" dir="ltr">{s.vodafoneCash}</b>
              </div>
            ) : null}
          </div>
          {s.instructions ? <p className="text-xs text-slate-500 whitespace-pre-line">{s.instructions}</p> : null}
          {(() => {
            const safeGatewayUrl = safeHttpsUrl(s.gatewayUrl);
            return safeGatewayUrl ? (
              <a
                href={safeGatewayUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMethod('GATEWAY')}
                className="inline-block px-4 py-2 rounded-xl bg-[#06B6D4] text-white text-xs font-bold"
              >
                الدفع عبر البوابة الإلكترونية
              </a>
            ) : null;
          })()}
          {!s.instapay && !s.vodafoneCash && !safeHttpsUrl(s.gatewayUrl) ? (
            <p className="text-xs text-amber-600">لم تُضف المنصة بيانات الدفع بعد، تواصل مع الدعم الفني.</p>
          ) : null}

          <div className="grid md:grid-cols-2 gap-3">
            <select className={input} value={method} onChange={(e) => setMethod(e.target.value as PlanRequestMethod)}>
              <option value="INSTAPAY">إنستا باي</option>
              <option value="VODAFONE_CASH">فودافون كاش</option>
              <option value="GATEWAY">بوابة دفع</option>
              <option value="OTHER">أخرى</option>
            </select>
            <input className={input} placeholder="رقم العملية / المرجع" value={reference} onChange={(e) => setReference(e.target.value)} dir="ltr" maxLength={120} />
          </div>
          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer text-[#0891B2]">
            <Upload className="w-4 h-4" />
            {proof ? 'تم إرفاق الصورة — اضغط للتغيير' : 'رفع صورة التحويل (اختياري)'}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const r = await compressImage(f, { maxChars: 380_000, maxSide: 1280 });
                  setProof(r.dataUrl);
                  setProofNote(compressionNote(r));
                  setError('');
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'تعذر قراءة الصورة');
                }
              }}
            />
          </label>
          {proofNote ? <div className="text-[11px] text-slate-500">{proofNote}</div> : null}
          {proof ? <img src={proof} alt="" className="max-h-40 rounded-xl border border-slate-200 dark:border-[#243447]" /> : null}
          {error ? <div className="text-xs text-red-600">{error}</div> : null}
          <button
            disabled={busy || pending}
            onClick={submit}
            className="px-5 py-2.5 rounded-xl bg-[#10B981] text-white text-xs font-bold disabled:opacity-50"
          >
            {pending ? 'لديك طلب قيد المراجعة' : busy ? 'جارٍ الإرسال...' : 'إرسال طلب الترقية'}
          </button>
        </div>
      ) : null}

      {(requests.data ?? []).length ? (
        <div className={`${card} space-y-2`}>
          <h3 className="font-bold text-sm">طلباتي</h3>
          {(requests.data as PlanRequest[]).map((r) => {
            const st = STATUS[r.status];
            const Icon = st.icon;
            return (
              <div key={r.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B2836] text-xs flex items-center justify-between">
                <div>
                  <div className="font-bold">{r.planName}</div>
                  <div className="text-slate-400">{tsToDate(r.createdAt)?.toLocaleDateString('ar-EG') ?? ''}{r.reviewNote ? ` • ${r.reviewNote}` : ''}</div>
                </div>
                <span className={`flex items-center gap-1 font-bold ${st.cls}`}>
                  <Icon className="w-4 h-4" /> {st.label}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
