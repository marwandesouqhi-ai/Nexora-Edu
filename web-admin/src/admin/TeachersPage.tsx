import { useState } from 'react';
import { Check, Copy, Download, Eye, Link2, SlidersHorizontal } from 'lucide-react';
import { toggleWorkspaceStatus, tsToDate, type TeacherContactInfo } from '../lib/firestoreApi';
import { exportXlsx } from '../lib/utils';
import type { TeacherWorkspace } from '../types/models';
import { fmtDate, fmtNum, monthKeyOf, planState } from './derive';
import { TeacherFeaturesModal } from './modals';
import type { PageProps } from './pageTypes';
import { Badge, ConfirmModal, Empty, cardCls, ghostBtn, primaryBtn } from './ui';
import { userMessage } from '../lib/userMessage';

const TEACHER_SIGNUP_URL = 'https://nexora-edu-app.web.app';

export function exportTeachersXlsx(
  workspaces: TeacherWorkspace[],
  teacherContacts: Record<string, TeacherContactInfo>,
  studentCounts: Record<string, number>
) {
  exportXlsx(
    `nexora-teachers-${monthKeyOf(new Date())}.xlsx`,
    [
      'اسم المدرس / السنتر',
      'البريد الإلكتروني',
      'رقم الموبايل / واتساب',
      'المادة الدراسية',
      'المرحلة الدراسية',
      'كود المساحة',
      'الباقة الحالية',
      'حالة الاشتراك',
      'عدد الطلاب',
      'عدد المساعدين',
      'تاريخ التسجيل',
      'ينتهي في',
    ],
    workspaces.map((w) => {
      const contact = w.ownerUid ? teacherContacts[w.ownerUid] : undefined;
      const s = planState(w);
      return [
        w.teacherName,
        contact?.email || '—',
        w.teacherPhone || contact?.phone || '—',
        w.subject || '—',
        w.educationalStage || contact?.educationalStage || '—',
        w.workspaceCode,
        w.planName ?? '—',
        s.label,
        w.ownerUid ? (studentCounts[w.ownerUid] ?? w.studentsCount ?? 0) : 0,
        w.assistantsCount ?? 0,
        fmtDate(tsToDate(w.createdAt)),
        fmtDate(s.expiresAt),
      ];
    })
  );
}

export function TeachersPage({ data, notify, search, openPayment, inspect, canExport, canInspect }: PageProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [featuresTarget, setFeaturesTarget] = useState<TeacherWorkspace | null>(null);
  const [toggleTarget, setToggleTarget] = useState<TeacherWorkspace | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const rows = data.workspaces.filter((w) => {
    if (!q) return true;
    const contact = w.ownerUid ? data.teacherContacts[w.ownerUid] : undefined;
    const phone = (w.teacherPhone || contact?.phone || '').toLowerCase();
    const email = (contact?.email || '').toLowerCase();
    const stage = (w.educationalStage || contact?.educationalStage || '').toLowerCase();
    return (
      w.teacherName.toLowerCase().includes(q) ||
      w.subject.toLowerCase().includes(q) ||
      w.workspaceCode.toLowerCase().includes(q) ||
      email.includes(q) ||
      phone.includes(q) ||
      stage.includes(q)
    );
  });

  const copyText = async (text: string, label: string, codeKey?: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      if (codeKey) {
        setCopiedCode(codeKey);
        window.setTimeout(() => setCopiedCode((prev) => (prev === codeKey ? null : prev)), 2000);
      }
      notify(label);
    } catch {
      notify('تعذر النسخ إلى الحافظة', 'err');
    }
  };

  const confirmToggle = async () => {
    if (!toggleTarget) return;
    const code = toggleTarget.workspaceCode;
    const nextStatus = toggleTarget.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setBusy(code);
    try {
      await toggleWorkspaceStatus(code, nextStatus);
      await data.refresh();
      notify(
        nextStatus === 'SUSPENDED'
          ? `تم إيقاف مساحة ${toggleTarget.teacherName}`
          : `تم تفعيل مساحة ${toggleTarget.teacherName}`
      );
      setToggleTarget(null);
    } catch (e) {
      notify(userMessage(e, 'تعذر تحديث حالة المساحة'), 'err');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-black text-slate-900 dark:text-white">
          إدارة المدرسين والسناتر ({fmtNum(data.workspaces.length)})
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <button
            className={ghostBtn}
            onClick={() => void copyText(TEACHER_SIGNUP_URL, 'تم نسخ رابط تسجيل المدرسين')}
          >
            <Link2 className="w-4 h-4 inline me-1.5" />
            نسخ رابط تسجيل المدرسين
          </button>
          {canExport ? (
          <button
            className={primaryBtn}
            disabled={rows.length === 0}
            onClick={() => exportTeachersXlsx(rows, data.teacherContacts, data.studentCounts)}
          >
            <Download className="w-4 h-4" />
            تصدير شيت المدرسين (Excel)
          </button>
          ) : null}
        </div>
      </div>

      <div className={`${cardCls} p-5 overflow-x-auto`}>
        {rows.length === 0 ? (
          <Empty>{q ? 'لا نتائج مطابقة للبحث.' : 'لا يوجد مدرسين مسجلين بعد.'}</Empty>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400 text-right">
                <th className="py-2 font-bold">المدرس / السنتر</th>
                <th className="font-bold">بيانات التواصل</th>
                <th className="font-bold">كود المساحة</th>
                <th className="font-bold">الباقة</th>
                <th className="font-bold">ينتهي في</th>
                <th className="font-bold">الحالة</th>
                <th className="font-bold">الطلاب</th>
                <th className="font-bold">الحساب</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((w) => {
                const s = planState(w);
                const contact = w.ownerUid ? data.teacherContacts[w.ownerUid] : undefined;
                const phone = w.teacherPhone || contact?.phone || '';
                const email = contact?.email || '';
                const stage = w.educationalStage || contact?.educationalStage || '';
                return (
                  <tr key={w.id} className="border-t border-slate-100 dark:border-[#243447]">
                    <td className="py-3">
                      <div className="font-bold text-slate-900 dark:text-white">{w.teacherName}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {w.subject}
                        {stage ? ` · ${stage}` : ''}
                      </div>
                    </td>
                    <td className="py-3 max-w-[200px]">
                      <div dir="ltr" className="text-[11px] text-slate-700 dark:text-slate-200 truncate text-right">
                        {email || '—'}
                      </div>
                      <div dir="ltr" className="text-[11px] text-slate-500 dark:text-slate-400 text-right font-mono">
                        {phone || '—'}
                      </div>
                    </td>
                    <td>
                      <button
                        className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-700 dark:text-slate-200 hover:text-[#10B981] cursor-pointer"
                        onClick={() =>
                          void copyText(w.workspaceCode, `تم نسخ كود المساحة: ${w.workspaceCode}`, w.workspaceCode)
                        }
                        title="نسخ الكود"
                      >
                        {w.workspaceCode}{' '}
                        {copiedCode === w.workspaceCode ? (
                          <Check className="w-3 h-3 text-[#10B981]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </td>
                    <td>{w.planName ?? '—'}</td>
                    <td>
                      {fmtDate(s.expiresAt)}
                      {s.daysLeft !== null && s.daysLeft >= 0 ? (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">متبقي {fmtNum(s.daysLeft)} يوم</div>
                      ) : null}
                    </td>
                    <td><Badge tone={s.tone}>{s.label}</Badge></td>
                    <td>{w.ownerUid ? fmtNum(data.studentCounts[w.ownerUid] ?? 0) : '—'}</td>
                    <td>
                      <Badge tone={w.ownerUid ? 'ok' : 'muted'}>{w.ownerUid ? 'تم التفعيل' : 'لم يُفعّل بعد'}</Badge>
                    </td>
                    <td className="text-left whitespace-nowrap space-x-2 space-x-reverse">
                      <button className={ghostBtn} onClick={() => setFeaturesTarget(w)}>
                        <SlidersHorizontal className="w-3.5 h-3.5 inline me-1" />الميزات الخاصة
                      </button>
                      <button className={ghostBtn} onClick={() => openPayment(w.workspaceCode)}>اشتراك / تجديد</button>
                      {w.ownerUid && canInspect ? (
                        <button className={ghostBtn} onClick={() => inspect(w)}>
                          <Eye className="w-3.5 h-3.5 inline me-1" />معاينة
                        </button>
                      ) : null}
                      <button className={ghostBtn} disabled={busy === w.workspaceCode} onClick={() => setToggleTarget(w)}>
                        {w.status === 'ACTIVE' ? 'إيقاف' : 'تفعيل'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {featuresTarget ? (
        <TeacherFeaturesModal
          workspace={featuresTarget}
          onClose={() => setFeaturesTarget(null)}
          onDone={() => {
            void data.refresh();
          }}
        />
      ) : null}
      {toggleTarget ? (
        <ConfirmModal
          title={toggleTarget.status === 'ACTIVE' ? 'تأكيد إيقاف المساحة' : 'تأكيد تفعيل المساحة'}
          message={
            toggleTarget.status === 'ACTIVE'
              ? `هل تريد إيقاف مساحة المعلم "${toggleTarget.teacherName}" (${toggleTarget.workspaceCode})؟`
              : `هل تريد إعادة تفعيل مساحة المعلم "${toggleTarget.teacherName}"؟`
          }
          confirmLabel={toggleTarget.status === 'ACTIVE' ? 'إيقاف المساحة' : 'تفعيل المساحة'}
          tone={toggleTarget.status === 'ACTIVE' ? 'danger' : 'primary'}
          busy={busy === toggleTarget.workspaceCode}
          onConfirm={confirmToggle}
          onClose={() => setToggleTarget(null)}
        />
      ) : null}
    </div>
  );
}
