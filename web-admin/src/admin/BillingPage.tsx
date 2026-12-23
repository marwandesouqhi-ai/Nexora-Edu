import { useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { TeacherWorkspace } from '../types/models';
import { fmtNum, isDemoWorkspace } from './derive';
import type { PageProps } from './pageTypes';
import { cardCls, Empty } from './ui';

/** Price per active student per month, in EGP. */
const PRICE_PER_STUDENT = 10;
const FREE_DAYS = 30;

type MonthResult = { at: number; active: Record<string, number> };

const cacheKey = (month: string) => `nexora_billing_${month}`;

function readCache(month: string): MonthResult | null {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(month)) || 'null') as MonthResult | null;
  } catch {
    return null;
  }
}

/** Students who attended or paid in the month, counted once each. */
async function countActive(teacherId: string, month: string): Promise<number> {
  const [attendance, payments] = await Promise.all([
    getDocs(
      query(
        collection(db, 'attendance'),
        where('teacherId', '==', teacherId),
        where('dateKey', '>=', `${month}-01`),
        where('dateKey', '<=', `${month}-31`)
      )
    ),
    getDocs(query(collection(db, 'subscriptions'), where('teacherId', '==', teacherId), where('monthKey', '==', month))),
  ]);
  const ids = new Set<string>();
  attendance.forEach((d) => {
    const { status, studentId } = d.data();
    if (status === 'PRESENT' || status === 'LATE') ids.add(String(studentId));
  });
  payments.forEach((d) => {
    const { paidAmount, studentId } = d.data();
    if (Number(paidAmount) > 0) ids.add(String(studentId));
  });
  return ids.size;
}

/** The month is free when it starts within the first 30 days of the workspace. */
function isFreeMonth(ws: TeacherWorkspace, month: string): boolean {
  const created = (ws as { createdAt?: { toDate?: () => Date } }).createdAt?.toDate?.();
  if (!created) return false;
  return new Date(`${month}-01T00:00:00`).getTime() < created.getTime() + FREE_DAYS * 86_400_000;
}

const amountDue = (active: number, free: boolean) =>
  free ? 0 : active * PRICE_PER_STUDENT;

const currentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

export function BillingPage({ data, notify }: PageProps) {
  const [month, setMonth] = useState(currentMonth);
  const [result, setResult] = useState<MonthResult | null>(() => readCache(currentMonth()));
  const [busy, setBusy] = useState(false);
  const teachers = data.workspaces.filter((w) => w.ownerUid && !isDemoWorkspace(w));

  const pickMonth = (value: string) => {
    if (!value) return;
    setMonth(value);
    setResult(readCache(value));
  };

  // Runs only on request: it reads every attendance and payment record of the month.
  const calculate = async () => {
    setBusy(true);
    try {
      const entries = await Promise.all(
        teachers.map(async (w) => [w.ownerUid as string, await countActive(w.ownerUid as string, month)] as const)
      );
      const next = { at: Date.now(), active: Object.fromEntries(entries) };
      localStorage.setItem(cacheKey(month), JSON.stringify(next));
      setResult(next);
    } catch {
      notify('تعذّر حساب الطلاب النشطين. حاول مرة أخرى.', 'err');
    } finally {
      setBusy(false);
    }
  };

  const rows = teachers
    .map((w) => {
      const active = result?.active[w.ownerUid as string];
      const free = isFreeMonth(w, month);
      return { w, active, free, due: active === undefined ? undefined : amountDue(active, free) };
    })
    .sort((a, b) => (b.active ?? -1) - (a.active ?? -1));
  const total = rows.reduce((sum, r) => sum + (r.due ?? 0), 0);

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-black text-slate-900 dark:text-white">مستحقات المدرسين</h1>
      <div className={`${cardCls} p-5 space-y-3`}>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          {PRICE_PER_STUDENT} ج.م لكل طالب نشط (حضر أو دفع في الشهر). أول {FREE_DAYS} يوماً من
          التسجيل مجانية. المساحات التجريبية خارج الحساب. التحصيل يدوي.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="month"
            aria-label="الشهر"
            value={month}
            max={currentMonth()}
            onChange={(e) => pickMonth(e.target.value)}
            className="glass-input rounded-xl px-3 py-2 text-xs"
          />
          <button
            type="button"
            onClick={() => void calculate()}
            disabled={busy || teachers.length === 0}
            className="accent-btn rounded-xl px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            {busy ? 'جاري الحساب...' : result ? 'إعادة الحساب' : 'احسب'}
          </button>
          {result ? (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              آخر حساب: {new Date(result.at).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' })}
            </span>
          ) : null}
        </div>
      </div>
      <div className={`${cardCls} p-5 overflow-x-auto`}>
        {rows.length === 0 ? (
          <Empty>لا توجد مساحات مفعّلة بعد.</Empty>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400 text-right">
                <th className="py-2 font-bold">المدرس / السنتر</th>
                <th className="py-2 font-bold">طلاب نشطين</th>
                <th className="py-2 font-bold">المستحق</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ w, active, free, due }) => (
                <tr key={w.id} className="border-t border-slate-100 dark:border-[#1F2937]">
                  <td className="py-2 font-bold">{w.teacherName}</td>
                  <td className="py-2 tabular-nums">{active === undefined ? '—' : fmtNum(active)}</td>
                  <td className="py-2 tabular-nums font-bold">
                    {due === undefined ? '—' : `${fmtNum(due)} ج.م`}
                    {free ? <span className="ms-2 text-[10px] text-emerald-600 dark:text-emerald-400">فترة مجانية</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
            {result ? (
              <tfoot>
                <tr className="border-t border-slate-200 dark:border-[#1F2937] font-black">
                  <td className="py-2" colSpan={2}>الإجمالي</td>
                  <td className="py-2 tabular-nums">{fmtNum(total)} ج.م</td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        )}
      </div>
    </div>
  );
}
