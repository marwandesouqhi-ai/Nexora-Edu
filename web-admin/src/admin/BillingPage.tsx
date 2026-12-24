import { useState } from 'react';
import { collection, getDocs, query, where, type Timestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { TeacherWorkspace } from '../types/models';
import { fmtNum, isDemoWorkspace } from './derive';
import type { PageProps } from './pageTypes';
import { cardCls, Empty } from './ui';

/** Price per registered student per month, in EGP. */
const PRICE_PER_STUDENT = 10;
const FREE_DAYS = 30;

type MonthResult = { at: number; registered: Record<string, number> };

const cacheKey = (month: string) => `nexora_billing_registered_${month}`;

function readCache(month: string): MonthResult | null {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(month)) || 'null') as MonthResult | null;
  } catch {
    return null;
  }
}

/**
 * Every student on the teacher's list in the month, once each, whatever they joined through (center, Excel or directory).
 * Left out: deleted students, those added after the month, and those stopped before it began.
 */
async function countRegistered(teacherId: string, month: string): Promise<number> {
  const [year, m] = month.split('-').map(Number);
  const start = new Date(year, m - 1, 1).getTime();
  const end = new Date(year, m, 1).getTime();
  const snap = await getDocs(query(collection(db, 'students'), where('teacherId', '==', teacherId)));
  return snap.docs.filter((d) => {
    const s = d.data() as { isDeleted?: boolean; status?: string; createdAt?: Timestamp; statusChangedAt?: Timestamp };
    if (s.isDeleted === true || (s.createdAt?.toMillis?.() ?? 0) >= end) return false;
    return s.status !== 'INACTIVE' || (s.statusChangedAt?.toMillis?.() ?? 0) >= start;
  }).length;
}

/** The month is free when it starts within the first 30 days of the workspace. */
function isFreeMonth(ws: TeacherWorkspace, month: string): boolean {
  const created = (ws as { createdAt?: { toDate?: () => Date } }).createdAt?.toDate?.();
  if (!created) return false;
  return new Date(`${month}-01T00:00:00`).getTime() < created.getTime() + FREE_DAYS * 86_400_000;
}

const amountDue = (count: number, free: boolean) =>
  free ? 0 : count * PRICE_PER_STUDENT;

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

  // Runs only on request: it reads every student record.
  const calculate = async () => {
    setBusy(true);
    try {
      const entries = await Promise.all(
        teachers.map(async (w) => [w.ownerUid as string, await countRegistered(w.ownerUid as string, month)] as const)
      );
      const next = { at: Date.now(), registered: Object.fromEntries(entries) };
      localStorage.setItem(cacheKey(month), JSON.stringify(next));
      setResult(next);
    } catch {
      notify('تعذّر حساب الطلاب المسجّلين. حاول مرة أخرى.', 'err');
    } finally {
      setBusy(false);
    }
  };

  const rows = teachers
    .map((w) => {
      const count = result?.registered[w.ownerUid as string];
      const free = isFreeMonth(w, month);
      return { w, count, free, due: count === undefined ? undefined : amountDue(count, free) };
    })
    .sort((a, b) => (b.count ?? -1) - (a.count ?? -1));
  const total = rows.reduce((sum, r) => sum + (r.due ?? 0), 0);

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-black text-slate-900 dark:text-white">مستحقات المدرسين</h1>
      <div className={`${cardCls} p-5 space-y-3`}>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          {PRICE_PER_STUDENT} ج.م لكل طالب مسجّل شهرياً، من السنتر أو من الدليل. الطالب المحذوف أو الموقوف قبل بداية الشهر لا يُحتسب. أول {FREE_DAYS} يوماً من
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
                <th className="py-2 font-bold">طلاب مسجّلين</th>
                <th className="py-2 font-bold">المستحق</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ w, count, free, due }) => (
                <tr key={w.id} className="border-t border-slate-100 dark:border-[#1F2937]">
                  <td className="py-2 font-bold">{w.teacherName}</td>
                  <td className="py-2 tabular-nums">{count === undefined ? '—' : fmtNum(count)}</td>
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
