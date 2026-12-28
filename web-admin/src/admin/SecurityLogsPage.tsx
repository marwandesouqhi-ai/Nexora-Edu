import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  KeyRound,
  Lock,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserX,
} from 'lucide-react';
import { deleteSecurityLog, tsToDate, updateSecurityLogResolution } from '../lib/firestoreApi';
import type {
  SecurityLog,
  SecurityLogEventType,
  SecurityLogPortal,
  SecurityLogSeverity,
} from '../types/models';
import { fmtNum, type PlanTone } from './derive';
import type { PageProps } from './pageTypes';
import { Badge, ConfirmModal, Empty, Field, Modal, StatCard, cardCls, ghostBtn, inputCls, primaryBtn } from './ui';
import { userMessage } from '../lib/userMessage';

const SEVERITY_META: Record<SecurityLogSeverity, { label: string; tone: PlanTone }> = {
  CRITICAL: { label: 'حرج', tone: 'bad' },
  HIGH: { label: 'عالي', tone: 'warn' },
  MEDIUM: { label: 'متوسط', tone: 'warn' },
  LOW: { label: 'منخفض', tone: 'muted' },
};

const EVENT_LABELS: Record<SecurityLogEventType, string> = {
  PRIVILEGE_ESCALATION_ATTEMPT: 'محاولة تغيير صلاحيات',
  UNAUTHORIZED_ADMIN_ACCESS: 'دخول غير مصرح للأدمن',
  PERMISSION_DENIED: 'رفض وصول لبيانات',
  ROLE_PORTAL_MISMATCH: 'دخول من بوابة غير مخصصة',
  LOGIN_RATE_LIMITED: 'تجاوز حد محاولات الدخول',
  LOGIN_FAILED: 'فشل تسجيل الدخول',
  ASSISTANT_ACTIVATION_FAILED: 'فشل تفعيل مساعد',
  PORTAL_LOOKUP_FAILED: 'فشل استعلام بوابة الطالب',
  SUSPICIOUS_ROUTE: 'مسار مشبوه / محظور',
  PLAN_QUOTA_BLOCKED: 'تجاوز حد الباقة',
  OPERATION_FAILED: 'فشل عملية في النظام',
};

const PORTAL_LABELS: Record<SecurityLogPortal, string> = {
  teacher: 'بوابة المدرس',
  admin: 'لوحة الأدمن',
  student_portal: 'بوابة الطالب',
};

function fmtDateTime(v: unknown): string {
  const d = tsToDate(v);
  if (!d) return '—';
  return d.toLocaleString('ar-EG-u-nu-latn', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SecurityLogsPage({ data, canDelete }: PageProps & { canDelete: boolean }) {
  const [query, setQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | SecurityLogSeverity>('ALL');
  const [eventFilter, setEventFilter] = useState<'ALL' | SecurityLogEventType>('ALL');
  const [portalFilter, setPortalFilter] = useState<'ALL' | SecurityLogPortal>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'RESOLVED'>('ALL');
  const [selected, setSelected] = useState<SecurityLog | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const logs = data.securityLogs;

  const stats = useMemo(() => {
    const unresolvedCriticalHigh = logs.filter(
      (l) => !l.resolved && (l.severity === 'CRITICAL' || l.severity === 'HIGH')
    ).length;
    const failedAuthCount = logs.filter(
      (l) =>
        l.eventType === 'LOGIN_FAILED' ||
        l.eventType === 'LOGIN_RATE_LIMITED' ||
        l.eventType === 'UNAUTHORIZED_ADMIN_ACCESS' ||
        l.eventType === 'PORTAL_LOOKUP_FAILED'
    ).length;
    const escalationCount = logs.filter(
      (l) =>
        l.eventType === 'PRIVILEGE_ESCALATION_ATTEMPT' ||
        l.eventType === 'PERMISSION_DENIED' ||
        l.eventType === 'ROLE_PORTAL_MISMATCH'
    ).length;
    return {
      total: logs.length,
      unresolvedCriticalHigh,
      failedAuthCount,
      escalationCount,
    };
  }, [logs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((l) => {
      if (severityFilter !== 'ALL' && l.severity !== severityFilter) return false;
      if (eventFilter !== 'ALL' && l.eventType !== eventFilter) return false;
      if (portalFilter !== 'ALL' && l.portal !== portalFilter) return false;
      if (statusFilter === 'OPEN' && l.resolved) return false;
      if (statusFilter === 'RESOLVED' && !l.resolved) return false;
      if (!q) return true;
      return (
        (l.actorEmail ?? '').toLowerCase().includes(q) ||
        (l.actorName ?? '').toLowerCase().includes(q) ||
        (l.actorUid ?? '').toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q) ||
        (l.targetResource ?? '').toLowerCase().includes(q) ||
        (l.errorCode ?? '').toLowerCase().includes(q)
      );
    });
  }, [logs, query, severityFilter, eventFilter, portalFilter, statusFilter]);

  const openDetails = (log: SecurityLog) => {
    setSelected(log);
    setNoteInput(log.resolvedNote ?? '');
    setActionError(null);
  };

  const handleResolveToggle = async (log: SecurityLog, nextResolved: boolean, note?: string) => {
    setBusyId(log.id);
    setActionError(null);
    try {
      await updateSecurityLogResolution(log.id, nextResolved, note);
      await data.refresh();
      if (selected?.id === log.id) {
        setSelected(null);
      }
    } catch (err) {
      setActionError(userMessage(err, 'تعذر تحديث حالة التنبيه'));
    } finally {
      setBusyId(null);
    }
  };

  const [delLog, setDelLog] = useState<SecurityLog | null>(null);

  const handleDelete = async (log: SecurityLog) => {
    setBusyId(log.id);
    setActionError(null);
    try {
      await deleteSecurityLog(log.id);
      await data.refresh();
      if (selected?.id === log.id) setSelected(null);
    } catch (err) {
      setActionError(userMessage(err, 'تعذر حذف السجل'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black">سجل الأمان والمحاولات المشبوهة</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            مراقبة العمليات الفاشلة، محاولات تسجيل الدخول المتكررة، ومحاولات تغيير الصلاحيات أو تجاوز القواعد
          </p>
        </div>
        <button onClick={() => void data.refresh()} className={ghostBtn}>
          تحديث السجل
        </button>
      </div>

      {actionError ? (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs">
          {actionError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title="إجمالي الأحداث المسجّلة"
          value={fmtNum(stats.total)}
          icon={<ShieldAlert className="w-5 h-5" />}
          iconCls="bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
          footer="آخر 200 حدث أمني في المنصة"
        />
        <StatCard
          title="تنبيهات حرجة وعالية غير مراجعة"
          value={fmtNum(stats.unresolvedCriticalHigh)}
          icon={<Lock className="w-5 h-5" />}
          iconCls="bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-300"
          footer={stats.unresolvedCriticalHigh > 0 ? 'تتطلب مراجعة من الإدارة' : 'لا توجد تنبيهات حرجة معلقة'}
        />
        <StatCard
          title="محاولات دخول مشبوهة / فاشلة"
          value={fmtNum(stats.failedAuthCount)}
          icon={<KeyRound className="w-5 h-5" />}
          iconCls="bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300"
          footer="كلمات مرور خاطئة أو دخول غير مصرح"
        />
        <StatCard
          title="محاولات تغيير صلاحيات / رفض وصول"
          value={fmtNum(stats.escalationCount)}
          icon={<UserX className="w-5 h-5" />}
          iconCls="bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300"
          footer="permission-denied أو عدم تطابق الدور"
        />
      </div>

      <div className={`${cardCls} p-4 space-y-3`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث بالبريد، المعرّف، العملية، المورد، أو كود الخطأ..."
              className={`${inputCls} ps-9`}
            />
          </div>
          <select
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value as 'ALL' | SecurityLogEventType)}
            className={`${inputCls} w-auto min-w-[180px]`}
          >
            <option value="ALL">كل أنواع الأحداث</option>
            {(Object.keys(EVENT_LABELS) as SecurityLogEventType[]).map((k) => (
              <option key={k} value={k}>
                {EVENT_LABELS[k]}
              </option>
            ))}
          </select>
          <select
            value={portalFilter}
            onChange={(e) => setPortalFilter(e.target.value as 'ALL' | SecurityLogPortal)}
            className={`${inputCls} w-auto min-w-[150px]`}
          >
            <option value="ALL">كل البوابات</option>
            <option value="teacher">بوابة المدرس</option>
            <option value="admin">لوحة الأدمن</option>
            <option value="student_portal">بوابة الطالب</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'OPEN' | 'RESOLVED')}
            className={`${inputCls} w-auto min-w-[150px]`}
          >
            <option value="ALL">كل الحالات</option>
            <option value="OPEN">غير مراجع</option>
            <option value="RESOLVED">تمت المراجعة</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((sev) => {
            const active = severityFilter === sev;
            const label = sev === 'ALL' ? 'كل المستويات' : SEVERITY_META[sev].label;
            return (
              <button
                key={sev}
                onClick={() => setSeverityFilter(sev)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  active
                    ? 'bg-[#10B981] text-white'
                    : 'bg-slate-100 dark:bg-[#1B2836] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#243447]'
                }`}
              >
                {label}
              </button>
            );
          })}
          <span className="text-[11px] text-slate-500 dark:text-slate-400 ms-auto">
            النتائج: {fmtNum(filtered.length)} من {fmtNum(logs.length)}
          </span>
        </div>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        {filtered.length === 0 ? (
          <Empty>لا توجد أحداث أمنية مطابقة للفلاتر الحالية.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 dark:bg-[#1B2836] text-slate-500 dark:text-slate-300 border-b border-slate-200 dark:border-[#243447]">
                <tr>
                  <th className="py-3.5 px-4 font-bold">التوقيت</th>
                  <th className="py-3.5 px-4 font-bold">الخطورة</th>
                  <th className="py-3.5 px-4 font-bold">نوع الحدث والبوابة</th>
                  <th className="py-3.5 px-4 font-bold">المستخدم / المصدر</th>
                  <th className="py-3.5 px-4 font-bold">العملية والتفاصيل</th>
                  <th className="py-3.5 px-4 font-bold">الحالة</th>
                  <th className="py-3.5 px-4 font-bold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#243447]">
                {filtered.map((log) => {
                  const sev = SEVERITY_META[log.severity] ?? SEVERITY_META.MEDIUM;
                  const eventLabel = EVENT_LABELS[log.eventType] ?? log.eventType;
                  const portalLabel = PORTAL_LABELS[log.portal] ?? log.portal;
                  const isBusy = busyId === log.id;
                  return (
                    <tr
                      key={log.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-[#1B2836]/50 transition align-top"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap text-slate-500 dark:text-slate-400">
                        {fmtDateTime(log.createdAt)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <Badge tone={sev.tone}>{sev.label}</Badge>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{eventLabel}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{portalLabel}</div>
                      </td>
                      <td className="py-3.5 px-4 max-w-[200px]">
                        <div className="font-bold truncate">
                          {log.actorName || log.actorEmail || 'مستخدم غير مسجّل'}
                        </div>
                        {log.actorEmail && log.actorName ? (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate" dir="ltr">
                            {log.actorEmail}
                          </div>
                        ) : null}
                        {log.actorRole ? (
                          <div className="text-[10px] text-[#06B6D4] font-bold mt-0.5">{log.actorRole}</div>
                        ) : null}
                      </td>
                      <td className="py-3.5 px-4 max-w-[300px]">
                        <div className="font-bold text-slate-800 dark:text-slate-100">{log.action}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                          {log.details}
                        </div>
                        {log.errorCode || log.targetResource ? (
                          <div className="mt-1 flex flex-wrap gap-1.5" dir="ltr">
                            {log.targetResource ? (
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#1B2836] text-[10px] font-mono text-slate-600 dark:text-slate-300">
                                {log.targetResource}
                              </span>
                            ) : null}
                            {log.errorCode ? (
                              <span className="px-2 py-0.5 rounded-md bg-red-50 dark:bg-[#3D161E] text-[10px] font-mono text-red-600 dark:text-red-300">
                                {log.errorCode}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {log.resolved ? (
                          <Badge tone="ok">تمت المراجعة</Badge>
                        ) : (
                          <Badge tone="warn">غير مراجع</Badge>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <button
                            title="عرض التفاصيل"
                            onClick={() => openDetails(log)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-[#243447] hover:border-[#10B981] text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title={log.resolved ? 'إعادة فتح' : 'تحديد كمراجع'}
                            disabled={isBusy}
                            onClick={() => void handleResolveToggle(log, !log.resolved, log.resolvedNote ?? undefined)}
                            className={`p-1.5 rounded-lg border border-slate-200 dark:border-[#243447] cursor-pointer disabled:opacity-50 ${
                              log.resolved
                                ? 'text-amber-600 hover:border-amber-500'
                                : 'text-emerald-600 hover:border-emerald-500'
                            }`}
                          >
                            {log.resolved ? (
                              <RotateCcw className="w-3.5 h-3.5" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {canDelete ? (
                            <button
                              title="حذف السجل"
                              disabled={isBusy}
                              onClick={() => setDelLog(log)}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-[#243447] text-red-500 hover:border-red-500 cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data.hasMoreSecurityLogs ? (
          <div className="p-4 border-t border-slate-100 dark:border-[#243447]">
            <button
              type="button"
              onClick={() => void data.loadMoreSecurityLogs()}
              className={`w-full ${ghostBtn}`}
            >
              تحميل المزيد من السجلات
            </button>
          </div>
        ) : null}
      </div>

      {selected ? (
        <Modal title="تفاصيل الحدث الأمني" onClose={() => setSelected(null)} wide>
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={SEVERITY_META[selected.severity]?.tone ?? 'warn'}>
                {SEVERITY_META[selected.severity]?.label ?? selected.severity}
              </Badge>
              <Badge tone={selected.resolved ? 'ok' : 'warn'}>
                {selected.resolved ? 'تمت المراجعة' : 'بانتظار المراجعة'}
              </Badge>
              <span className="text-slate-500 dark:text-slate-400 ms-auto">{fmtDateTime(selected.createdAt)}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-[#1B2836] border border-slate-200 dark:border-[#243447]">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">نوع الحدث</div>
                <div className="font-bold mt-0.5">
                  {EVENT_LABELS[selected.eventType] ?? selected.eventType}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">البوابة</div>
                <div className="font-bold mt-0.5">
                  {PORTAL_LABELS[selected.portal] ?? selected.portal}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">الاسم / الدور</div>
                <div className="font-bold mt-0.5">
                  {selected.actorName || '—'} {selected.actorRole ? `(${selected.actorRole})` : ''}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">البريد الإلكتروني</div>
                <div className="font-bold mt-0.5 font-mono" dir="ltr">
                  {selected.actorEmail || '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">UID</div>
                <div className="font-mono text-[11px] mt-0.5 break-all" dir="ltr">
                  {selected.actorUid || '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">المورد المستهدف / الكود</div>
                <div className="font-mono text-[11px] mt-0.5" dir="ltr">
                  {selected.targetResource || '—'} {selected.errorCode ? `• ${selected.errorCode}` : ''}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">المسار (Path)</div>
                <div className="font-mono text-[11px] mt-0.5" dir="ltr">
                  {selected.path || '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">المتصفح / الجهاز</div>
                <div className="font-mono text-[10px] mt-0.5 break-all text-slate-500" dir="ltr">
                  {selected.userAgent || '—'}
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#1B2836] border border-slate-200 dark:border-[#243447] space-y-1">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">العملية والتفاصيل</div>
              <div className="font-bold text-sm">{selected.action}</div>
              <div className="text-slate-600 dark:text-slate-300 leading-relaxed">{selected.details}</div>
            </div>

            <Field label="ملاحظة المراجعة الإدارية (اختياري)">
              <textarea
                rows={2}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="أضف ملاحظة حول سبب المشكلة أو الإجراء المتخذ..."
                className={inputCls}
              />
            </Field>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button onClick={() => setSelected(null)} className={ghostBtn}>
                إغلاق
              </button>
              <button
                disabled={busyId === selected.id}
                onClick={() => void handleResolveToggle(selected, !selected.resolved, noteInput)}
                className={primaryBtn}
              >
                <ShieldCheck className="w-4 h-4" />
                {selected.resolved ? 'إعادة فتح التنبيه' : 'حفظ وتحديد كمراجع'}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
      {delLog ? (
        <ConfirmModal
          title="تأكيد حذف السجل"
          message="سيُحذف السجل نهائيًا."
          confirmLabel="حذف"
          tone="danger"
          onConfirm={async () => {
            await handleDelete(delLog);
            setDelLog(null);
          }}
          onClose={() => setDelLog(null)}
        />
      ) : null}
    </div>
  );
}
