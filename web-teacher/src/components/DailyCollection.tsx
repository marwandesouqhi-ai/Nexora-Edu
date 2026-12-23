import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { dayPaymentsQuery } from '../lib/workspaceApi';
import { METHOD_LABEL } from '../lib/receipt';
import { formatCurrency, formatDateDMY, formatMonthYearAr, printTable, todayDateKey } from '../lib/utils';

/** What was collected on one day, with a total for each payment method. */
export function DailyCollection({ teacherId }: { teacherId: string }) {
  const [day, setDay] = useState(todayDateKey());
  const q = useQuery({ ...dayPaymentsQuery(teacherId, day), staleTime: 60 * 1000 });
  const list = q.data ?? [];
  const total = list.reduce((a, p) => a + p.amount, 0);
  const methods = Object.entries(METHOD_LABEL).map(([id, label]) => ({ id, label, sum: list.filter((p) => p.method === id).reduce((a, p) => a + p.amount, 0) }));
  return (
    <section className="space-y-3" aria-label="كشف تحصيل اليوم">
      <div className="p-4 rounded-2xl glass-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-black text-sm">كشف التحصيل اليومي</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">الدفعات الملغية مش محسوبة.</p>
          </div>
          <div className="flex gap-2">
            <input type="date" value={day} max={todayDateKey()} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="يوم التحصيل" className="px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-xs font-bold" />
            <button
              type="button"
              disabled={!list.length}
              onClick={() =>
                printTable(
                  'كشف التحصيل اليومي',
                  ['الطالب', 'المجموعة', 'الشهر', 'المبلغ', 'الطريقة', 'رقم الإيصال'],
                  list.map((p) => [p.studentName, p.groupName, formatMonthYearAr(p.monthKey), p.amount, METHOD_LABEL[p.method] ?? p.method, p.receiptNumber]),
                  `${formatDateDMY(day)} - الإجمالي ${formatCurrency(total)}`
                )
              }
              className="px-3 rounded-xl border border-[var(--glass-border)] text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <Printer className="w-4 h-4" /> طباعة
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {[{ id: 'ALL', label: `الإجمالي (${list.length} إيصال)`, sum: total }, ...methods].map((m) => (
            <div key={m.id} className="p-3 rounded-xl bg-[var(--glass-bg-soft)]">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.label}</div>
              <div className={`font-black tabular-nums ${m.id === 'ALL' ? 'text-lg text-[var(--accent)]' : 'text-base'}`}>{formatCurrency(m.sum)}</div>
            </div>
          ))}
        </div>
      </div>
      {q.isError ? (
        <p role="alert" className="text-xs font-bold text-red-600 text-center py-6">تعذر تحميل التحصيل. حاول مرة أخرى.</p>
      ) : q.isLoading ? (
        <p className="text-xs text-slate-500 text-center py-6" aria-busy="true">جارٍ التحميل...</p>
      ) : !list.length ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">مفيش تحصيل متسجل في اليوم ده.</p>
      ) : null}
      {list.map((p) => (
        <div key={p.id} className="p-3 rounded-2xl glass-card flex items-center justify-between gap-3 text-xs">
          <div className="min-w-0">
            <div dir="auto" className="font-bold text-sm truncate">{p.studentName}</div>
            <div className="text-slate-500 dark:text-slate-400">{formatMonthYearAr(p.monthKey)} • {METHOD_LABEL[p.method] ?? p.method} • <span dir="ltr">{p.receiptNumber}</span></div>
          </div>
          <span className="font-black tabular-nums shrink-0">{formatCurrency(p.amount)}</span>
        </div>
      ))}
    </section>
  );
}
