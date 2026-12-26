import { useEffect, useState } from 'react';
import { fetchEmailDays, type EmailDay } from '../lib/devicesApi';
import { cardCls, Empty, ghostBtn } from './ui';

const th = 'px-3 py-2.5 font-bold whitespace-nowrap';
const td = 'px-3 py-2.5 tabular-nums';

/** How many of the two Firebase emails were asked for each day. */
export function EmailVolume() {
  const [days, setDays] = useState<EmailDay[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    fetchEmailDays().then(setDays, () => setFailed(true));
  };
  useEffect(load, []);
  const sum = (k: 'verify' | 'reset') => (days ?? []).reduce((n, d) => n + d[k], 0);

  return (
    <section className={`${cardCls} p-5 space-y-4`} aria-label="رسايل الحسابات">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-xs text-[var(--text-muted)] leading-relaxed max-w-2xl">
          المنصة بتبعت نوعين بس، وFirebase هو اللي بيبعتهم: تفعيل الإيميل بعد حساب جديد، ورابط «نسيت الباسورد». أقصى حد 5 في الساعة للإيميل الواحد. الأرقام دي عدد طلبات الإرسال، آخر 30 يوم فيهم إرسال.
        </p>
        <button type="button" className={ghostBtn} onClick={load}>تحديث</button>
      </div>
      {failed ? <p role="alert" className="text-xs font-bold text-rose-600 dark:text-rose-300">تعذر تحميل البيانات. حاول مرة أخرى.</p> : null}
      {!days && !failed ? <div className="h-16 animate-pulse rounded-2xl bg-[var(--glass-bg-soft)]" aria-busy="true" /> : null}
      {days?.length === 0 ? <Empty>مفيش رسايل اتبعتت لسه.</Empty> : null}
      {days?.length ? (
        <div className="overflow-x-auto rounded-2xl border border-[var(--glass-border)]" tabIndex={0} role="region" aria-label="جدول الرسايل">
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="bg-[var(--glass-bg-soft)] text-[var(--text-muted)]">
                {['اليوم', 'تفعيل الإيميل', 'نسيت الباسورد', 'الإجمالي'].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.day} className="border-t border-[var(--glass-border)]">
                  <td className={td}><span dir="ltr">{d.day}</span></td>
                  <td className={td}>{d.verify}</td>
                  <td className={td}>{d.reset}</td>
                  <td className={`${td} font-bold`}>{d.verify + d.reset}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-[var(--glass-border)] font-black">
                <td className={td}>المجموع</td>
                <td className={td}>{sum('verify')}</td>
                <td className={td}>{sum('reset')}</td>
                <td className={td}>{sum('verify') + sum('reset')}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : null}
    </section>
  );
}
