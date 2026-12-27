import { useMemo, useState } from 'react';
import { DialogGuard } from '../components/DialogGuard';
import {
  ChevronDown,
  ChevronUp,
  GraduationCap,
  Image as ImageIcon,
  MessageSquareText,
  Phone,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import { setStaffActive } from '../lib/firestoreApi';
import {
  buildTicketWhatsAppMessage,
  displayWhatsAppPhone,
  formatEgyptianWhatsAppPhone,
  getTicketSenderRole,
  openWhatsAppChat,
  shortTicketId,
} from '../lib/whatsappHelper';
import type { SupportTicket } from '../types/models';
import { fmtNum } from './derive';
import { CommissionsReport } from './CommissionsReport';
import type { PageProps } from './pageTypes';
import { Badge, ConfirmModal, Empty, StatCard, cardCls, ghostBtn } from './ui';
import { userMessage } from '../lib/userMessage';

export function StudentsPage({ data }: PageProps) {
  const rows = data.workspaces
    .filter((w) => w.ownerUid)
    .map((w) => ({ w, n: data.studentCounts[w.ownerUid as string] ?? 0 }))
    .sort((a, b) => b.n - a.n);
  const counted = rows.reduce((sum, r) => sum + r.n, 0);
  // The platform total needs the overview permission; without it the total is the sum of the table.
  const total = data.overview?.totalStudents ?? counted;
  // Students in the total whose teacher has no workspace in the table: shown, so the column adds up.
  const countsReady = Object.keys(data.studentCounts).length > 0;
  const unassigned = countsReady && data.overview ? Math.max(0, total - counted) : 0;

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-black text-slate-900 dark:text-white">
        قاعدة الطلاب الإجمالية ({fmtNum(total)})
      </h1>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard title="إجمالي الطلاب" value={fmtNum(total)} icon={<GraduationCap className="w-5 h-5" />} />
        {data.overview ? <>
        <StatCard title="حسابات المدرسين" value={fmtNum(data.overview.teacherAccounts)} icon={<Users className="w-5 h-5" />} iconCls="bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-300" />
        <StatCard title="حسابات المساعدين" value={fmtNum(data.overview.assistantAccounts)} icon={<Users className="w-5 h-5" />} iconCls="bg-sky-50 text-sky-600 dark:bg-sky-900/30 dark:text-sky-300" />
        </> : null}
      </div>
      <div className={`${cardCls} p-5 overflow-x-auto`}>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3">
          بيانات الطلاب الشخصية مشفّرة لكل مدرس؛ تُعرض هنا الأعداد فقط.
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

export function AssistantsPanel({ data, notify, canToggle }: PageProps & { canToggle: boolean }) {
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
                      {canToggle ? (
                        <button
                          className={ghostBtn}
                          onClick={() => setToggleTarget({ uid: s.assistantUid, name: s.assistantName, active: s.active })}
                        >
                          {s.active ? 'إيقاف' : 'تفعيل'}
                        </button>
                      ) : null}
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

function WhatsAppBtnIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.82 14.01c-.24.68-1.42 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.66-.61-2.92-1.26-4.82-4.2-4.97-4.4-.14-.2-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.58-.36.78-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.15.07.14.12.31.02.5-.09.2-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.75 1.24 1.61 2.01 1.11.99 2.04 1.29 2.33 1.44.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.19-.29.39-.24.65-.14.27.1 1.69.8 1.98.94.29.14.48.22.55.34.07.12.07.7-.17 1.38z" />
    </svg>
  );
}

type TicketSenderFilter = 'all' | 'teacher' | 'student';

export function SupportPage({ data, notify, openReply, openWhatsApp }: PageProps) {
  const [senderFilter, setSenderFilter] = useState<TicketSenderFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  const counts = useMemo(() => {
    let teacher = 0;
    let student = 0;
    for (const t of data.tickets) {
      if (getTicketSenderRole(t) === 'student') student += 1;
      else teacher += 1;
    }
    return { all: data.tickets.length, teacher, student };
  }, [data.tickets]);

  const filteredTickets = useMemo(() => {
    if (senderFilter === 'all') return data.tickets;
    return data.tickets.filter((t) => getTicketSenderRole(t) === senderFilter);
  }, [data.tickets, senderFilter]);

  /** Resolves the best available WhatsApp phone for a ticket (ticket fields, then teacher workspace/contacts). */
  const resolveTicketPhone = (t: SupportTicket): string | null => {
    const direct = t.whatsappPhone || t.phone;
    if (formatEgyptianWhatsAppPhone(direct)) return direct as string;
    const teacherUid = t.teacherId || t.affiliatedTeacherId || (getTicketSenderRole(t) === 'teacher' ? t.reporterUid : null);
    if (teacherUid && getTicketSenderRole(t) === 'teacher') {
      const contact = data.teacherContacts[teacherUid]?.phone;
      if (formatEgyptianWhatsAppPhone(contact)) return contact as string;
      const wsPhone = data.workspaces.find((w) => w.ownerUid === teacherUid || w.id === teacherUid)?.teacherPhone;
      if (formatEgyptianWhatsAppPhone(wsPhone)) return wsPhone as string;
    }
    return null;
  };

  const handleWhatsApp = (t: SupportTicket, forParent = false) => {
    const rawPhone = forParent ? t.parentPhone : resolveTicketPhone(t);
    const msg = buildTicketWhatsAppMessage(t, { forParent });
    const ok = openWhatsAppChat(rawPhone, msg);
    if (!ok) {
      notify(forParent ? 'رقم ولي الأمر غير مسجل أو غير صحيح.' : 'لا يوجد رقم واتساب مسجل.', 'err');
    } else {
      notify(
        forParent
          ? `تم فتح محادثة ولي الأمر (${displayWhatsAppPhone(rawPhone)}) في نافذة واتساب.`
          : `تم فتح محادثة ${t.senderName || t.reporterName} في نافذة واتساب.`
      );
    }
  };

  const filterTabs: { id: TicketSenderFilter; label: string; count: number }[] = [
    { id: 'all', label: 'الكل', count: counts.all },
    { id: 'teacher', label: 'تذاكر المدرسين', count: counts.teacher },
    { id: 'student', label: 'تذاكر الطلاب', count: counts.student },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-black text-slate-900 dark:text-white">الدعم الفني</h1>
        {/* Quick Filter Chips */}
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="تصفية التذاكر حسب نوع المرسل">
          {filterTabs.map((tab) => {
            const active = senderFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSenderFilter(tab.id)}
                className={`px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-2 transition cursor-pointer ${
                  active
                    ? 'accent-btn'
                    : 'glass-pill-btn text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-black tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-[var(--glass-bg-soft)] text-[var(--text-subtle)]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className={`${cardCls} p-5`}>
        <h2 className="font-black text-sm mb-3 text-slate-900 dark:text-white">
          تذاكر الدعم الفني ({filteredTickets.length})
        </h2>
        {filteredTickets.length === 0 ? (
          <Empty>
            {senderFilter === 'all'
              ? 'لا توجد تذاكر.'
              : senderFilter === 'student'
                ? 'لا توجد تذاكر طلاب حالياً.'
                : 'لا توجد تذاكر مدرسين حالياً.'}
          </Empty>
        ) : (
          <div className="space-y-3">
            {filteredTickets.map((t) => {
              const role = getTicketSenderRole(t);
              const isStudent = role === 'student';
              const senderName = t.senderName || t.reporterName;
              const senderId = t.studentCode || t.studentUid || t.senderId || t.reporterUid;
              const teacherName = t.teacherName || t.affiliatedTeacherName;
              const resolvedPhone = resolveTicketPhone(t);
              const hasPhone = Boolean(resolvedPhone);
              const hasParentPhone = Boolean(formatEgyptianWhatsAppPhone(t.parentPhone));
              const isExpanded = expandedId === t.id;

              return (
                <article
                  key={t.id}
                  className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] p-4 space-y-3 transition"
                >
                  {/* Top row */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          dir="ltr"
                          className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-black/5 dark:bg-white/10 text-[var(--text-muted)]"
                        >
                          #{shortTicketId(t.id)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            isStudent
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25'
                              : 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25'
                          }`}
                        >
                          {isStudent ? <User className="w-3 h-3" /> : <GraduationCap className="w-3 h-3" />}
                          {isStudent ? 'طالب' : 'مدرس'}
                        </span>
                        <span className="font-black text-sm text-slate-900 dark:text-white">{t.subject}</span>
                        <Badge tone={t.status === 'RESOLVED' ? 'ok' : t.status === 'OPEN' ? 'warn' : 'muted'}>
                          {STATUS_LABEL[t.status]}
                        </Badge>
                      </div>

                      <p dir="auto" className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                        {t.description}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                        <span className="font-bold text-slate-700 dark:text-slate-200">{senderName}</span>
                        <span>· {CAT_LABEL[t.category] ?? t.category}</span>
                        {teacherName ? <span>· {teacherName}</span> : null}
                        {t.attachmentDataUrl ? (
                          <span className="inline-flex items-center gap-1 text-[var(--accent)] font-bold">
                            <ImageIcon className="w-3 h-3" /> مرفق صورة
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {/* Action buttons */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={!hasPhone}
                        onClick={() => handleWhatsApp(t, false)}
                        title={
                          hasPhone
                            ? `مراسلة عبر واتساب (${displayWhatsAppPhone(resolvedPhone)})`
                            : 'لا يوجد رقم واتساب مسجل'
                        }
                        className={`px-3.5 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition ${
                          hasPhone
                            ? 'bg-[#25D366]/15 hover:bg-[#25D366] text-[#15803D] dark:text-[#4ADE80] hover:text-white border border-[#25D366]/35 cursor-pointer'
                            : 'bg-slate-200/60 dark:bg-white/5 text-slate-400 border border-[var(--glass-border)] cursor-not-allowed opacity-65'
                        }`}
                      >
                        <WhatsAppBtnIcon className="w-3.5 h-3.5" />
                        <span>مراسلة عبر واتساب</span>
                      </button>

                      <button
                        type="button"
                        disabled={!hasPhone}
                        onClick={() => openWhatsApp({ phone: resolvedPhone as string, name: senderName, role, ticketId: t.id })}
                        title={hasPhone ? `فتح المحادثة داخل المنصة (${displayWhatsAppPhone(resolvedPhone)})` : 'لا يوجد رقم واتساب مسجل'}
                        className={`${ghostBtn} inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed`}
                      >
                        <WhatsAppBtnIcon className="w-3.5 h-3.5" />
                        <span>فتح محادثة واتساب</span>
                      </button>

                      {isStudent && hasParentPhone ? (
                        <button
                          type="button"
                          onClick={() => handleWhatsApp(t, true)}
                          title={`مراسلة ولي الأمر (${displayWhatsAppPhone(t.parentPhone)})`}
                          className="px-3 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 transition cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>ولي الأمر</span>
                        </button>
                      ) : null}

                      <button
                        type="button"
                        className={`${ghostBtn} inline-flex items-center gap-1.5`}
                        onClick={() => openReply(t)}
                      >
                        <MessageSquareText className="w-3.5 h-3.5" />
                        <span>رد وتحديث الحالة</span>
                      </button>

                      <button
                        type="button"
                        className="min-w-8 min-h-8 rounded-full glass-pill-btn inline-flex items-center justify-center text-[var(--text-muted)] cursor-pointer"
                        onClick={() => setExpandedId(isExpanded ? null : t.id)}
                        aria-expanded={isExpanded}
                        aria-label={isExpanded ? 'إخفاء تفاصيل المرسل' : 'عرض تفاصيل المرسل'}
                        title={isExpanded ? 'إخفاء بيانات المرسل' : 'عرض بيانات المرسل'}
                      >
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Admin reply preview */}
                  {t.ownerReply ? (
                    <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                      <span className="font-black">ردّك: </span>
                      <span dir="auto" className="whitespace-pre-wrap">{t.ownerReply}</span>
                    </div>
                  ) : null}

                  {/* Expanded Sender Details Card + Attachment */}
                  {isExpanded ? (
                    <div className="pt-2 border-t border-[var(--glass-border)] grid grid-cols-1 md:grid-cols-12 gap-4">
                      <div className="md:col-span-8 rounded-2xl border border-[var(--glass-border)] bg-[var(--bg-base)]/60 p-4 space-y-2.5">
                        <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
                          {isStudent ? (
                            <User className="w-4 h-4 text-sky-400" />
                          ) : (
                            <GraduationCap className="w-4 h-4 text-violet-400" />
                          )}
                          <span>بطاقة بيانات المرسل</span>
                        </div>
                        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
                          <div>
                            <dt className="text-[10px] text-[var(--text-subtle)]">الاسم</dt>
                            <dd className="font-bold text-slate-900 dark:text-white">{senderName}</dd>
                          </div>
                          <div>
                            <dt className="text-[10px] text-[var(--text-subtle)]">الدور</dt>
                            <dd className="font-bold">{isStudent ? 'طالب' : 'مدرس'}</dd>
                          </div>
                          <div>
                            <dt className="text-[10px] text-[var(--text-subtle)]">المعرف / الكود</dt>
                            <dd dir="ltr" className="font-mono text-[11px] text-right truncate">
                              {senderId}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[10px] text-[var(--text-subtle)]">البريد الإلكتروني</dt>
                            <dd dir="ltr" className="text-[11px] text-right truncate">
                              {t.reporterEmail || '—'}
                            </dd>
                          </div>
                          {isStudent ? (
                            <div>
                              <dt className="text-[10px] text-[var(--text-subtle)]">المدرس التابع له</dt>
                              <dd className="font-bold">
                                {teacherName || 'غير مرتبط بمدرس'}
                                {t.affiliatedGroupName ? ` (${t.affiliatedGroupName})` : ''}
                              </dd>
                            </div>
                          ) : null}
                          <div>
                            <dt className="text-[10px] text-[var(--text-subtle)] flex items-center gap-1">
                              <Phone className="w-3 h-3" /> رقم الواتساب
                            </dt>
                            <dd dir="ltr" className="font-mono text-right font-bold text-[#25D366]">
                              {resolvedPhone ? displayWhatsAppPhone(resolvedPhone) : 'لا يوجد رقم واتساب مسجل'}
                            </dd>
                          </div>
                          {t.parentPhone ? (
                            <div>
                              <dt className="text-[10px] text-[var(--text-subtle)]">رقم ولي الأمر</dt>
                              <dd dir="ltr" className="font-mono text-right font-bold text-emerald-500">
                                {displayWhatsAppPhone(t.parentPhone)}
                              </dd>
                            </div>
                          ) : null}
                        </dl>
                      </div>

                      {t.attachmentDataUrl ? (
                        <div className="md:col-span-4 rounded-2xl border border-[var(--glass-border)] bg-[var(--bg-base)]/60 p-3 space-y-2">
                          <div className="text-[11px] font-bold text-[var(--text-muted)]">الصورة المرفقة</div>
                          <button
                            type="button"
                            onClick={() => setPreviewImg(t.attachmentDataUrl ?? null)}
                            className="w-full cursor-pointer"
                          >
                            <img
                              src={t.attachmentDataUrl}
                              alt={t.attachmentName || 'مرفق التذكرة'}
                              className="w-full max-h-40 object-cover rounded-xl border border-[var(--glass-border)] hover:opacity-90 transition"
                            />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
        {data.hasMoreTickets ? (
          <button
            type="button"
            disabled={data.loadingMoreTickets}
            onClick={() => void data.loadMoreTickets()}
            className={`w-full mt-4 ${ghostBtn}`}
          >
            {data.loadingMoreTickets ? 'جارٍ التحميل...' : 'تحميل تذاكر أقدم'}
          </button>
        ) : null}
      </div>

      {previewImg ? (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <DialogGuard onClose={() => setPreviewImg(null)} label="معاينة مرفق التذكرة" />
          <img src={previewImg} alt="معاينة مرفق التذكرة" className="max-h-[90vh] max-w-full rounded-2xl shadow-2xl" />
        </div>
      ) : null}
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
