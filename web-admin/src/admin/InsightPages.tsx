import { useState } from 'react';
import { GraduationCap, Users } from 'lucide-react';
import { setStaffActive } from '../lib/firestoreApi';
import { fmtNum } from './derive';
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
  // Students in the total whose teacher has no workspace in the table: shown, so the column adds up.
  const countsReady = Object.keys(data.studentCounts).length > 0;
  const unassigned = countsReady && data.overview ? Math.max(0, total - rows.reduce((sum, r) => sum + r.n, 0)) : 0;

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
              {unassigned > 0 ? (
                <tr className="border-t border-slate-100 dark:border-[#243447]">
                  <td className="py-3 font-bold text-amber-700 dark:text-amber-300">طلاب غير تابعين لأي مساحة</td>
                  <td>{fmtNum(unassigned)}</td>
                  <td />
                </tr>
              ) : null}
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

export function ReportsPage({ isDark, canExport }: PageProps) {
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-black text-slate-900 dark:text-white">التقارير المالية</h1>
      <CommissionsReport isDark={isDark} canExport={Boolean(canExport)} />
    </div>
  );
}
