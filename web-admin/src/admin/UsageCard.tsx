import { useCallback, useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { RefreshCw } from 'lucide-react';
import { functions } from '../lib/firebase';
import { fmtNum } from './derive';
import { cardCls, ghostBtn } from './ui';

interface Daily { day: string; reads: number; writes: number; deletes: number }
interface Billing {
  available: boolean;
  reason?: string;
  message?: string;
  month?: string;
  currency?: string;
  total?: number;
  byService?: { service: string; net: number; currency: string }[];
}
interface Usage {
  generatedAt: string;
  today: { reads: number; writes: number; deletes: number };
  last24h: { reads: number; writes: number; deletes: number };
  month: { reads: number; writes: number; deletes: number };
  daily: Daily[];
  storageBytes: number | null;
  free: { readsPerDay: number; writesPerDay: number; deletesPerDay: number; storageGiB: number };
  estimate: {
    currency: string;
    monthToDate: { reads: number; writes: number; deletes: number; storage: number; total: number };
    projectedMonth: number;
  };
  billing: Billing;
  errors: string[];
}

const REFRESH_MS = 60_000; // Refresh every minute for near-live Cloud Monitoring metrics
const usd = (n: number) => `$${n.toFixed(n < 1 ? 4 : 2)}`;
const GIB = 1024 ** 3;

function Meter({ label, used, free, unit = '' }: { label: string; used: number; free: number; unit?: string }) {
  const pct = free > 0 ? Math.min(100, (used / free) * 100) : 0;
  const over = used > free;
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs">
        <span className="font-bold text-slate-700 dark:text-slate-200">{label}</span>
        <span className="text-slate-500" dir="ltr">
          {fmtNum(used)}{unit} / {fmtNum(free)}{unit} <span className="opacity-70">(الحصة المجانية)</span>
        </span>
      </div>
      <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
        <div
          className={`h-full rounded-full ${over ? 'bg-red-500' : pct > 80 ? 'bg-amber-500' : 'bg-emerald-500'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function friendly(err: unknown): string {
  const e = err as { code?: string; message?: string };
  const code = e?.code ?? '';
  if (code.includes('not-found') || code.includes('unavailable'))
    return 'الدالة platformUsage غير منشورة بعد. انشرها بالأمر: firebase deploy --only functions:platformUsage --project gen-lang-client-0125290990';
  if (code.includes('permission-denied'))
    return `صلاحيات ناقصة: امنح حساب خدمة Functions (980653542081-compute@developer.gserviceaccount.com) الدور "Monitoring Viewer" وفعّل Cloud Monitoring API. (${e?.message ?? ''})`;
  return e?.message || 'تعذر جلب بيانات الاستهلاك.';
}

export default function UsageCard() {
  const [data, setData] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await httpsCallable<unknown, Usage>(functions, 'platformUsage')({});
      setData(res.data);
      setError(null);
    } catch (e) {
      setError(friendly(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const b = data?.billing;
  const max = Math.max(1, ...(data?.daily ?? []).map((d) => d.reads + d.writes + d.deletes));

  return (
    <div className={`${cardCls} p-5 space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-black text-sm text-slate-900 dark:text-white">الاستهلاك اللحظي والفاتورة (Firebase)</h2>
          {data?.generatedAt ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              تحديث تلقائي كل دقيقة · آخر قراءة: {new Date(data.generatedAt).toLocaleTimeString('ar-EG-u-nu-latn')}
            </p>
          ) : null}
        </div>
        <button onClick={() => void load()} disabled={loading} className={ghostBtn} aria-label="تحديث">
          <RefreshCw className={`w-3 h-3 inline ${loading ? 'animate-spin' : ''}`} /> تحديث
        </button>
      </div>

      {error && <p className="text-xs text-amber-600 dark:text-amber-400 leading-relaxed">{error}</p>}
      {!data && !error && <p className="text-xs text-slate-500">جارٍ التحميل…</p>}

      {data && (
        <>
          <div className="space-y-3">
            <Meter label="القراءات اليوم" used={data.today.reads} free={data.free.readsPerDay} />
            <Meter label="الكتابات اليوم" used={data.today.writes} free={data.free.writesPerDay} />
            <Meter label="الحذف اليوم" used={data.today.deletes} free={data.free.deletesPerDay} />
            {data.storageBytes != null ? (
              <Meter
                label="حجم قاعدة البيانات"
                used={Math.round((data.storageBytes / GIB) * 1000) / 1000}
                free={data.free.storageGiB}
                unit=" GB"
              />
            ) : (
              <p className="text-xs text-slate-500">حجم قاعدة البيانات غير متاح من Monitoring حالياً.</p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            {([
              ['قراءات الشهر', data.month.reads],
              ['كتابات الشهر', data.month.writes],
              ['حذف الشهر', data.month.deletes],
            ] as const).map(([l, v]) => (
              <div key={l} className="rounded-xl bg-slate-100 dark:bg-slate-800 p-2">
                <div className="text-base font-black text-slate-900 dark:text-white">{fmtNum(v)}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{l}</div>
              </div>
            ))}
          </div>

          {data.daily.length > 0 && (
            <div>
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                آخر {data.daily.length} يوم (إجمالي العمليات)
              </div>
              <div className="flex items-end gap-1 h-14" dir="ltr">
                {data.daily.map((d) => (
                  <div
                    key={d.day}
                    title={`${d.day}: ${fmtNum(d.reads)} قراءة / ${fmtNum(d.writes)} كتابة / ${fmtNum(d.deletes)} حذف`}
                    className="flex-1 rounded-t bg-emerald-500/70"
                    style={{ height: `${Math.max(4, ((d.reads + d.writes + d.deletes) / max) * 100)}%` }}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-1 text-xs">
            <div className="font-black text-slate-900 dark:text-white">الفاتورة</div>
            {b?.available ? (
              <>
                <div className="text-lg font-black text-emerald-600" dir="ltr">
                  {b.currency} {b.total?.toFixed(2)}{' '}
                  <span className="text-xs font-normal text-slate-500">(فعلية — {b.month})</span>
                </div>
                {b.byService?.map((s) => (
                  <div key={s.service} className="flex justify-between text-slate-500">
                    <span>{s.service}</span>
                    <span dir="ltr">{s.net.toFixed(2)}</span>
                  </div>
                ))}
              </>
            ) : (
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                الفاتورة الفعلية من Google Cloud غير مربوطة بعد{b?.reason === 'ERROR' ? ` (${b.message})` : ''}. المعروض أدناه هو{' '}
                <b>التقدير اللحظي لتكلفة Firestore</b>؛ ولعرض الفاتورة الإجمالية الفعلية فعّل تصدير الفوترة إلى BigQuery واضبط متغير{' '}
                <code dir="ltr">BILLING_EXPORT_TABLE</code>.
              </p>
            )}
            <div className="flex justify-between pt-1">
              <span>تقدير الشهر حتى الآن (Firestore)</span>
              <b dir="ltr">{usd(data.estimate.monthToDate.total)}</b>
            </div>
            <div className="flex justify-between">
              <span>المتوقع نهاية الشهر</span>
              <b dir="ltr">{usd(data.estimate.projectedMonth)}</b>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              تقدير بأسعار Firestore القياسية بعد خصم الحصة المجانية اليومية؛ أسعار منطقة europe-west2 قد تختلف قليلاً. بيانات
              Monitoring قد تتأخر بضع دقائق.
            </p>
          </div>

          {data.errors.length > 0 && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400" dir="ltr">{data.errors.join(' | ')}</p>
          )}
        </>
      )}
    </div>
  );
}
