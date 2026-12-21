import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, GraduationCap, Users } from 'lucide-react';
import { exportXlsx } from '../lib/utils';
import { setStaffActive } from '../lib/firestoreApi';
import { fmtDate, fmtNum, lastKeys, monthLabel, planState, revenueByMonth } from './derive';
import { exportPaymentsXlsx } from './OverviewPage';
import { CommissionsReport } from './CommissionsReport';
import type { PageProps } from './pageTypes';
import { Badge, ConfirmModal, Empty, StatCard, cardCls, ghostBtn } from './ui';
import { userMessage } from '../lib/userMessage';

export function StudentsPage({ data }: PageProps) {
  const total = data.overview?.totalStudents ?? 0;
  const rows = data.workspaces
    .filter((w) => w.ownerUid)
    .map((w) => ({ w, n: data.studentCounts[w.ownerUid as string] ?? 0 }))
    .sort((a, b) => b.n - a.n);

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-black text-slate-900 dark:text-white">
        قاعدة الطلاب الإجمالية ({fmtNum(total)})
      </h1>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard title="إجمالي الطلاب" value={fmtNum(total)} icon={<GraduationCap className="w-5 h-5" />} />
        <StatCard title="حسابات المعلمين" value={fmtNum(data.overview?.teacherAccounts ?? 0)} icon={<Users className="w-5 h-5" />} iconCls="bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-300" />
        <StatCard title="حسابات المساعدين" value={fmtNum(data.overview?.assistantAccounts ?? 0)} icon={<Users className="w-5 h-5" />} iconCls="bg-sky-50 text-sky-600 dark:bg-sky-900/30 dark:text-sky-300" />
      </div>
      <div className={`${cardCls} p-5 overflow-x-auto`}>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3">
          بيانات الطلاب الشخصية مشفّرة لكل معلم؛ تُعرض هنا الأعداد فقط.
        </p>
        {rows.length === 0 ? (
          <Empty>لا توجد مساحات مفعّلة بعد.</Empty>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400 text-right">
                <th className="py-2 font-bold">المدرس / السنتر</th>
                <th className="font-bold">عدد الطلاب</th>
                <th className="font-bold w-1/2">النسبة من الإجمالي</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ w, n }) => {
                const pct = total > 0 ? (n / total) * 100 : 0;
                return (
                  <tr key={w.id} className="border-t border-slate-100 dark:border-[#243447]">
                    <td className="py-3 font-bold text-slate-900 dark:text-white">{w.teacherName} <span className="text-slate-500 dark:text-slate-400 font-normal">· {w.subject}</span></td>
                    <td>{fmtNum(n)}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-[#1B2836]">
                          <div className="h-2 rounded-full bg-[#10B981]" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="w-12 text-left">{pct.toFixed(1)}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

const CAT_LABEL: Record<string, string> = {
  TECHNICAL: 'تقني', ACCOUNT: 'حساب', ATTENDANCE_QR: 'حضور QR', SUBSCRIPTION: 'اشتراكات', OTHER: 'أخرى',
};
const STATUS_LABEL = { OPEN: 'مفتوحة', IN_PROGRESS: 'قيد المعالجة', RESOLVED: 'تم الحل' } as const;

export function AssistantsPanel({ data, notify }: PageProps) {
  const [toggleTarget, setToggleTarget] = useState<{ uid: string; name: string; active: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const confirmToggleStaff = async () => {
    if (!toggleTarget) return;
    setBusy(true);
    try {
      await setStaffActive(toggleTarget.uid, !toggleTarget.active);
      await data.refresh();
      notify(toggleTarget.active ? `تم إيقاف حساب المساعد ${toggleTarget.name}` : `تم تفعيل حساب المساعد ${toggleTarget.name}`);
      setToggleTarget(null);
    } catch (e) {
      notify(userMessage(e, 'تعذر تحديث حالة المساعد'), 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className={`${cardCls} p-5 overflow-x-auto`}>
        <h2 className="font-black text-sm mb-3 text-slate-900 dark:text-white">مساعدو المدرسين وصلاحياتهم (في السناتر)</h2>
        {data.staff.length === 0 ? (
          <Empty>لا يوجد مساعدون مفعّلون.</Empty>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400 text-right">
                <th className="py-2 font-bold">المساعد</th>
                <th className="font-bold">المدرس</th>
                <th className="font-bold">الصلاحيات</th>
                <th className="font-bold">الحالة</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.staff.map((s) => {
                const perms = [
                  s.canScanQr && 'مسح QR',
                  s.canManageStudents && 'الطلاب',
                  s.canManageSubscriptions && 'الاشتراكات',
                  s.canSendGroupMessages && 'الرسائل',
                ].filter(Boolean) as string[];
                return (
                  <tr key={s.assistantUid} className="border-t border-slate-100 dark:border-[#243447]">
                    <td className="py-3 font-bold text-slate-900 dark:text-white">{s.assistantName}</td>
                    <td>{s.teacherName}</td>
                    <td>{perms.join(' · ') || '—'}</td>
                    <td><Badge tone={s.active ? 'ok' : 'bad'}>{s.active ? 'نشط' : 'موقوف'}</Badge></td>
                    <td className="text-left">
                      <button
                        className={ghostBtn}
                        onClick={() => setToggleTarget({ uid: s.assistantUid, name: s.assistantName, active: s.active })}
                      >
                        {s.active ? 'إيقاف' : 'تفعيل'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {toggleTarget ? (
        <ConfirmModal
          title={toggleTarget.active ? 'تأكيد إيقاف المساعد' : 'تأكيد تفعيل المساعد'}
          message={
            toggleTarget.active
              ? `هل تريد إيقاف وصول المساعد "${toggleTarget.name}" إلى لوحة العمل؟`
              : `هل تريد إعادة تفعيل حساب المساعد "${toggleTarget.name}"؟`
          }
          confirmLabel={toggleTarget.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}
          tone={toggleTarget.active ? 'danger' : 'primary'}
          busy={busy}
          onConfirm={confirmToggleStaff}
          onClose={() => setToggleTarget(null)}
        />
      ) : null}
    </div>
  );
}

export function SupportPage({ data, notify, openReply }: PageProps) {
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-black text-slate-900 dark:text-white">الدعم الفني</h1>

      <div className={`${cardCls} p-5`}>
        <h2 className="font-black text-sm mb-3 text-slate-900 dark:text-white">تذاكر الدعم الفني</h2>
        {data.tickets.length === 0 ? (
          <Empty>لا توجد تذاكر.</Empty>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-[#243447]">
            {data.tickets.map((t) => (
              <div key={t.id} className="py-3 flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-900 dark:text-white">{t.subject}</span>
                    <Badge tone={t.status === 'RESOLVED' ? 'ok' : t.status === 'OPEN' ? 'warn' : 'muted'}>{STATUS_LABEL[t.status]}</Badge>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t.description}</p>
                  <p className="text-[11px] text-slate-400">
                    {t.reporterName} ({t.reporterEmail}) · {CAT_LABEL[t.category] ?? t.category}
                    {t.affiliatedTeacherName ? ` · ${t.affiliatedTeacherName}` : ''}
                  </p>
                  {t.ownerReply ? <p className="text-xs text-emerald-700 dark:text-emerald-300">ردّك: {t.ownerReply}</p> : null}
                </div>
                <button className={ghostBtn} onClick={() => openReply(t)}>رد وتحديث الحالة</button>
              </div>
            ))}
          </div>
        )}
      </div>

    </div>
  );
}

export function ReportsPage({ data, isDark, canExport }: PageProps) {
  const { payments, workspaces } = data;
  const keys = lastKeys(12);
  const byMonth = revenueByMonth(payments);
  const chart = keys.map((k) => ({ month: monthLabel(k), revenue: byMonth[k] || 0 }));
  const total = payments.reduce((s, p) => s + p.amount, 0);

  const byPlan = new Map<string, { n: number; sum: number }>();
  const byTeacher = new Map<string, number>();
  payments.forEach((p) => {
    const a = byPlan.get(p.planName) ?? { n: 0, sum: 0 };
    byPlan.set(p.planName, { n: a.n + 1, sum: a.sum + p.amount });
    byTeacher.set(p.teacherName, (byTeacher.get(p.teacherName) || 0) + p.amount);
  });
  const topTeachers = [...byTeacher.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);

  const expiring = workspaces
    .map((w) => ({ w, s: planState(w) }))
    .filter((x) => x.s.tone === 'warn' || (x.s.tone === 'bad' && x.s.daysLeft !== null))
    .sort((a, b) => (a.s.daysLeft ?? 0) - (b.s.daysLeft ?? 0));

  const exportSummary = () =>
    exportXlsx(
      'nexora-monthly-revenue.xlsx',
      ['الشهر', 'إيرادات المنصة'],
      keys.map((k) => [k, byMonth[k] || 0])
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-black text-slate-900 dark:text-white">تقارير إيرادات الباقات</h1>
        <div className="flex flex-wrap gap-2">
          {canExport ? (<>
          <button className={ghostBtn} onClick={exportSummary}><Download className="w-4 h-4 inline me-1.5" />ملخص شهري</button>
          <button className={ghostBtn} onClick={() => exportPaymentsXlsx(payments)}><Download className="w-4 h-4 inline me-1.5" />كل العمليات</button>
          </>) : null}
        </div>
      </div>

      <CommissionsReport isDark={isDark} canExport={Boolean(canExport)} />

      <h2 className="text-lg font-black text-slate-900 dark:text-white">إيرادات الباقات</h2>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard title="إجمالي إيرادات الباقات" value={`${fmtNum(total)} ج.م`} icon={<Download className="w-5 h-5" />} />
        <StatCard title="عدد العمليات" value={fmtNum(payments.length)} icon={<Users className="w-5 h-5" />} iconCls="bg-sky-50 text-sky-600 dark:bg-sky-900/30 dark:text-sky-300" />
        <StatCard title="متوسط العملية" value={`${fmtNum(payments.length ? total / payments.length : 0)} ج.م`} icon={<GraduationCap className="w-5 h-5" />} iconCls="bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-300" />
      </div>

      <div className={`${cardCls} p-5`}>
        <h2 className="font-black text-sm mb-3 text-slate-900 dark:text-white">إيرادات الباقات خلال آخر 12 شهراً</h2>
        <div className="h-64" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart}>
              <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#243447' : '#E2E8F0'} />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }} />
              <YAxis tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#64748B' }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: isDark ? '#131D27' : '#FFFFFF',
                  borderColor: isDark ? '#243447' : '#E2E8F0',
                  borderRadius: '12px',
                  color: isDark ? '#F8FAFC' : '#0F172A',
                  fontSize: '12px',
                }}
                labelStyle={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: 700 }}
                itemStyle={{ color: isDark ? '#E2E8F0' : '#334155' }}
              />
              <Bar dataKey="revenue" name="إيرادات المنصة" fill="#10B981" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={`${cardCls} p-5`}>
          <h2 className="font-black text-sm mb-3 text-slate-900 dark:text-white">الإيرادات حسب الباقة</h2>
          {byPlan.size === 0 ? <Empty>لا بيانات.</Empty> : (
            <div className="space-y-2 text-xs">
              {[...byPlan.entries()].sort((a, b) => b[1].sum - a[1].sum).map(([name, v]) => (
                <div key={name} className="flex justify-between"><span>{name} ({fmtNum(v.n)} عملية)</span><b>{fmtNum(v.sum)} ج.م</b></div>
              ))}
            </div>
          )}
        </div>
        <div className={`${cardCls} p-5`}>
          <h2 className="font-black text-sm mb-3 text-slate-900 dark:text-white">أعلى المدرسين دفعاً</h2>
          {topTeachers.length === 0 ? <Empty>لا بيانات.</Empty> : (
            <div className="space-y-2 text-xs">
              {topTeachers.map(([name, sum]) => (
                <div key={name} className="flex justify-between"><span>{name}</span><b>{fmtNum(sum)} ج.م</b></div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className={`${cardCls} p-5`}>
        <h2 className="font-black text-sm mb-3 text-slate-900 dark:text-white">اشتراكات تحتاج تجديد (تنتهي خلال 14 يوماً أو منتهية)</h2>
        {expiring.length === 0 ? <Empty>لا توجد اشتراكات تحتاج تجديد.</Empty> : (
          <div className="divide-y divide-slate-100 dark:divide-[#243447] text-xs">
            {expiring.map(({ w, s }) => (
              <div key={w.id} className="py-2.5 flex items-center justify-between">
                <span className="font-bold text-slate-900 dark:text-white">{w.teacherName} · {w.planName}</span>
                <span className="flex items-center gap-2">
                  {fmtDate(s.expiresAt)} <Badge tone={s.tone}>{s.label}</Badge>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
