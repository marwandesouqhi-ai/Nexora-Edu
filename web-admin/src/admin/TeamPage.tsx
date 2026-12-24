import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, KeyRound, MessageCircle, RefreshCw, Shield, Sparkles, Trash2, UserCog, UserPlus } from 'lucide-react';
import {
  createAdminTeamMember,
  deleteAdminTeamMember,
  fetchAdminTeam,
  tsToDate,
  updateAdminTeamMember,
} from '../lib/firestoreApi';
import type { AdminPermissionKey, AdminPermissions, AdminTeamMember } from '../types/models';
import { fmtDate } from './derive';
import type { PageProps } from './pageTypes';
import { Badge, cardCls, ConfirmModal, Empty, Field, ghostBtn, inputCls, Modal, primaryBtn } from './ui';
import { userMessage } from '../lib/userMessage';

const EMPTY_PERMS: AdminPermissions = {
  canViewOverview: true,
  canManageTeachers: false,
  canManageBilling: false,
  canViewStudents: false,
  canManageAds: false,
  canSendBroadcasts: false,
  canManageSupport: false,
  canViewInbox: false,
  canReplyInbox: false,
  canViewSecurity: false,
  canViewStatus: false,
  canViewReports: false,
  canInspectWorkspaces: false,
  canManageAutomations: false,
  canExportData: false,
};

const PERM_LABELS: { key: AdminPermissionKey; label: string; hint: string }[] = [
  { key: 'canViewOverview', label: 'لوحة التحكم الرئيسية', hint: 'عرض الإحصائيات والملخص العام للمنصة' },
  { key: 'canManageTeachers', label: 'إدارة المدرسين والسناتر', hint: 'عرض بيانات المدرسين، تصدير شيت Excel، تفعيل/إيقاف، واعتماد الحسابات' },
  { key: 'canManageBilling', label: 'المدفوعات والتسويات والماليات', hint: 'مراجعة العمليات المالية، تسويات المدرسين، وإعدادات العمولة' },
  { key: 'canViewStudents', label: 'قاعدة الطلاب الإجمالية', hint: 'استعراض قائمة الطلاب المجمّعة عبر المنصة' },
  { key: 'canManageAds', label: 'إدارة الإعلانات', hint: 'إنشاء وتعديل وإيقاف إعلانات المنصة' },
  { key: 'canSendBroadcasts', label: 'إرسال الإشعارات', hint: 'إرسال إشعارات Web Push وصندوق الوارد للمدرسين والمساعدين' },
  { key: 'canManageSupport', label: 'الدعم الفني', hint: 'الرد على تذاكر الدعم وإدارة حالة مساعدي السناتر' },
  { key: 'canViewInbox', label: 'صندوق بريد الدعم (قراءة)', hint: 'قراءة الإيميلات الواردة على بريد الدعم دون إمكانية الرد. تكشف مراسلات العملاء.' },
  { key: 'canReplyInbox', label: 'صندوق بريد الدعم (قراءة + رد)', hint: 'الرد على إيميلات الدعم من لوحة الإدارة باسم بريد الدعم، وإغلاق المحادثات. تشمل القراءة.' },
  { key: 'canViewSecurity', label: 'سجل الأمان والمحاولات', hint: 'مراقبة محاولات الاختراق وتحديد التنبيهات كمراجعة' },
  { key: 'canViewStatus', label: 'حالة النظام والاستهلاك', hint: 'متابعة صحة الخوادم وفاتورة واستهلاك Firebase' },
  { key: 'canViewReports', label: 'التقارير المالية والأرباح', hint: 'عرض تقارير الإيرادات والرسوم البيانية المالية' },
  { key: 'canInspectWorkspaces', label: 'معاينة مساحة المدرس (للقراءة فقط)', hint: 'فتح مساحة عمل أي مدرس لمشاهدة الطلاب والحضور والمالية دون أي تعديل. تكشف بيانات الطلاب، وتحتاج مع «إدارة المدرسين» لاختيار المدرس.' },
  { key: 'canManageAutomations', label: 'الأوتوميشن', hint: 'تشغيل وإيقاف الأوتوميشن (المراقبة، النسخ الاحتياطي، التنبيهات) وتشغيلها يدوياً' },
  { key: 'canExportData', label: 'تصدير البيانات (Excel / طباعة)', hint: 'زر تصدير شيت المدرسين والطلاب والتقارير. إخفاء الزر فقط، أما العرض فيتحكم فيه باقي الصلاحيات.' },
];

const PRESETS: { label: string; roleTitle: string; apply: () => AdminPermissions }[] = [
  {
    label: 'دعم فني',
    roleTitle: 'مسؤول دعم فني',
    apply: () => ({ ...EMPTY_PERMS, canViewOverview: true, canManageSupport: true, canReplyInbox: true }),
  },
  {
    label: 'محاسب ومالية',
    roleTitle: 'محاسب مالي',
    apply: () => ({ ...EMPTY_PERMS, canViewOverview: true, canManageBilling: true, canViewReports: true }),
  },
  {
    label: 'مشرف عمليات',
    roleTitle: 'مشرف عمليات',
    apply: () => ({
      ...EMPTY_PERMS,
      canViewOverview: true,
      canManageTeachers: true,
      canViewStudents: true,
      canManageAds: true,
      canSendBroadcasts: true,
      canManageSupport: true,
      canReplyInbox: true,
      canViewStatus: true,
      canExportData: true,
    }),
  },
  {
    label: 'مراقب أمان',
    roleTitle: 'مراقب أمان',
    apply: () => ({ ...EMPTY_PERMS, canViewOverview: true, canViewSecurity: true, canViewStatus: true }),
  },
  {
    label: 'كامل الصلاحيات',
    roleTitle: 'مدير تشغيل',
    apply: () => ({
      canViewOverview: true,
      canManageTeachers: true,
      canManageBilling: true,
      canViewStudents: true,
      canManageAds: true,
      canSendBroadcasts: true,
      canManageSupport: true,
      canViewInbox: true,
      canReplyInbox: true,
      canViewSecurity: true,
      canViewStatus: true,
      canViewReports: true,
      canInspectWorkspaces: true,
      canManageAutomations: true,
      canExportData: true,
    }),
  },
];

function toWaNumber(raw: string): string {
  let d = raw.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = `20${d.slice(1)}`;
  else if (/^1[0125]\d{8}$/.test(d)) d = `20${d}`;
  return d;
}

type CreatedCard = { displayName: string; email: string; tempPassword: string; phone: string };

function credentialsText(card: CreatedCard): string {
  return `مرحباً ${card.displayName}، تم إنشاء حسابك في لوحة إدارة Nexora EDU:\nالرابط: https://nexora-edu-admin.web.app\nالبريد: ${card.email}\nكلمة المرور المؤقتة: ${card.tempPassword}\n(سيُطلب منك تغيير كلمة المرور عند أول دخول)`;
}

function generateTempPassword(len = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export function TeamPage({ ownerUid, notify }: PageProps) {
  const { data: members = [], isFetching, refetch } = useQuery({
    queryKey: ['owner', 'adminTeam'],
    queryFn: fetchAdminTeam,
    staleTime: 30 * 1000,
  });

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [roleTitle, setRoleTitle] = useState('مسؤول دعم فني');
  const [tempPassword, setTempPassword] = useState(() => generateTempPassword());
  const [permissions, setPermissions] = useState<AdminPermissions>(() => PRESETS[0].apply());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [createdCard, setCreatedCard] = useState<CreatedCard | null>(null);
  const [editing, setEditing] = useState<AdminTeamMember | null>(null);
  const [editRoleTitle, setEditRoleTitle] = useState('');
  const [editPerms, setEditPerms] = useState<AdminPermissions>(EMPTY_PERMS);
  const [toggleTarget, setToggleTarget] = useState<AdminTeamMember | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminTeamMember | null>(null);

  const togglePerm = (k: AdminPermissionKey) =>
    setPermissions((prev) => ({ ...prev, [k]: !prev[k] }));

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!Object.values(permissions).some(Boolean)) {
      setErr('اختر صلاحية واحدة على الأقل لعضو الفريق.');
      return;
    }
    setBusy(true);
    try {
      const res = await createAdminTeamMember({
        ownerUid,
        displayName,
        email,
        tempPassword,
        roleTitle,
        phone,
        permissions,
      });
      setCreatedCard({ displayName: res.displayName, email: res.email, tempPassword, phone });
      setDisplayName('');
      setEmail('');
      setPhone('');
      setTempPassword(generateTempPassword());
      notify(`تم إنشاء حساب ${res.displayName} بنجاح`);
      await refetch();
    } catch (e2) {
      const msg = userMessage(e2, 'تعذر إنشاء الحساب');
      setErr(msg);
      notify(msg, 'err');
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (m: AdminTeamMember) => {
    setEditing(m);
    setEditRoleTitle(m.roleTitle);
    setEditPerms({ ...EMPTY_PERMS, ...m.permissions });
  };

  const saveEdit = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      await updateAdminTeamMember(editing.uid, {
        roleTitle: editRoleTitle,
        permissions: editPerms,
      });
      notify(`تم تحديث صلاحيات ${editing.displayName}`);
      setEditing(null);
      await refetch();
    } catch (e) {
      notify(userMessage(e, 'فشل التحديث'), 'err');
    } finally {
      setBusy(false);
    }
  };

  const confirmToggle = async () => {
    if (!toggleTarget) return;
    setBusy(true);
    try {
      await updateAdminTeamMember(toggleTarget.uid, { active: !toggleTarget.active });
      notify(toggleTarget.active ? `تم إيقاف ${toggleTarget.displayName}` : `تم تفعيل ${toggleTarget.displayName}`);
      setToggleTarget(null);
      await refetch();
    } catch (e) {
      notify(userMessage(e, 'فشل تغيير الحالة'), 'err');
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteAdminTeamMember(deleteTarget.uid);
      notify(`تم حذف حساب ${deleteTarget.displayName} وسحب وصوله بالكامل`);
      setDeleteTarget(null);
      await refetch();
    } catch (e) {
      notify(userMessage(e, 'فشل الحذف'), 'err');
    } finally {
      setBusy(false);
    }
  };

  const sendWhatsApp = (card: CreatedCard) => {
    const num = toWaNumber(card.phone);
    if (num.length < 10) {
      notify('رقم التليفون غير صالح', 'err');
      return;
    }
    window.open(`https://wa.me/${num}?text=${encodeURIComponent(credentialsText(card))}`, '_blank', 'noopener');
  };

  const copyCredentials = async (card: CreatedCard) => {
    const txt = credentialsText(card);
    await navigator.clipboard.writeText(txt).catch(() => undefined);
    notify('تم نسخ بيانات الدخول بنجاح');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <UserCog className="w-5 h-5 text-[#10B981]" />
            <span>فريق الإدارة والصلاحيات</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            أنشئ حسابات للموظفين العاملين معك على لوحة الإدارة وحدد لكل شخص الصفحات والصلاحيات المسموحة له بدقة.
          </p>
        </div>
        <button type="button" onClick={() => void refetch()} className={ghostBtn}>
          <RefreshCw className={`w-3.5 h-3.5 inline me-1.5 ${isFetching ? 'animate-spin' : ''}`} />
          <span>تحديث القائمة</span>
        </button>
      </div>

      {err ? (
        <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-[#3D161E] border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-200 text-xs font-bold">
          {err}
        </div>
      ) : null}

      {createdCard ? (
        <div className="p-5 rounded-2xl bg-[#ECFDF5] dark:bg-[#10B981]/10 border border-[#10B981]/40 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-black text-sm text-[#047857] dark:text-[#34D399]">
              تم إنشاء حساب: {createdCard.displayName}
            </div>
            <div className="flex flex-wrap gap-2">
              {createdCard.phone ? (
                <button type="button" onClick={() => sendWhatsApp(createdCard)} className={primaryBtn}>
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>إرسال البيانات عبر واتساب</span>
                </button>
              ) : null}
              <button type="button" onClick={() => void copyCredentials(createdCard)} className={createdCard.phone ? ghostBtn : primaryBtn}>
                <Copy className="w-3.5 h-3.5" />
                <span>نسخ بيانات الدخول</span>
              </button>
            </div>
          </div>
          <div className="text-xs text-slate-700 dark:text-slate-200 space-y-1">
            <div>البريد: <span dir="ltr" className="font-mono font-bold">{createdCard.email}</span></div>
            <div>كلمة المرور المؤقتة: <span dir="ltr" className="font-mono font-bold">{createdCard.tempPassword}</span></div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              عند تسجيل الدخول لأول مرة سيُطلب منه تعيين كلمة مرور شخصية جديدة تلقائياً.
            </p>
          </div>
        </div>
      ) : null}

      <form onSubmit={handleCreate} className={`${cardCls} p-5 space-y-5`}>
        <h2 className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-[#10B981]" />
          <span>إضافة عضو جديد لفريق الإدارة</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Field label="الاسم الكامل">
            <input
              type="text"
              autoComplete="off"
              name="team-member-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="مثال: أحمد محمود"
              className={inputCls}
            />
          </Field>
          <Field label="البريد الإلكتروني">
            <input
              type="email"
              dir="ltr"
              autoComplete="off"
              name="team-member-email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@nexora-edu.com"
              className={`${inputCls} text-right`}
            />
          </Field>
          <Field label="رقم التليفون (واتساب)">
            <input
              type="tel"
              dir="ltr"
              autoComplete="off"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="01012345678"
              className={`${inputCls} text-right`}
            />
          </Field>
          <Field label="المسمى الوظيفي">
            <input
              type="text"
              autoComplete="off"
              name="team-member-role"
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              placeholder="مسؤول دعم فني / محاسب"
              className={inputCls}
            />
          </Field>
          <Field label="كلمة المرور المؤقتة">
            <div className="flex gap-2">
              <input
                type="text"
                dir="ltr"
                autoComplete="new-password"
                name="team-member-temp-password"
                value={tempPassword}
                onChange={(e) => setTempPassword(e.target.value)}
                className={`${inputCls} font-mono text-xs`}
              />
              <button
                type="button"
                title="توليد كلمة مرور عشوائية"
                aria-label="توليد كلمة مرور عشوائية"
                onClick={() => setTempPassword(generateTempPassword())}
                className={ghostBtn}
              >
                <KeyRound className="w-4 h-4" />
              </button>
            </div>
          </Field>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-[#06B6D4]" />
              <span>تحديد الصلاحيات المسموحة</span>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setRoleTitle(p.roleTitle);
                    setPermissions(p.apply());
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#1B2836] hover:bg-[#10B981]/15 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3 text-[#10B981]" />
                  <span>{p.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {PERM_LABELS.map((item) => (
              <label
                key={item.key}
                className={`flex items-start gap-3 p-3 rounded-2xl border transition cursor-pointer ${
                  permissions[item.key]
                    ? 'border-[#10B981] bg-[#ECFDF5]/60 dark:bg-[#10B981]/10'
                    : 'border-slate-200 dark:border-[#243447] hover:bg-slate-50 dark:hover:bg-[#1B2836]/40'
                }`}
              >
                <input
                  type="checkbox"
                  checked={permissions[item.key]}
                  onChange={() => togglePerm(item.key)}
                  className="mt-0.5 w-4 h-4 accent-[#10B981] rounded cursor-pointer"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">{item.label}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.hint}</div>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={busy} className={primaryBtn}>
            <UserPlus className="w-4 h-4" />
            <span>{busy ? 'جارٍ الإنشاء...' : 'إنشاء حساب عضو الفريق'}</span>
          </button>
        </div>
      </form>

      <div className={`${cardCls} p-5 overflow-x-auto space-y-3`}>
        <h2 className="font-black text-sm text-slate-900 dark:text-white">أعضاء فريق الإدارة ({members.length})</h2>
        {members.length === 0 ? (
          <Empty>لا يوجد أعضاء فريق مضافون بعد — المالك فقط يدخل حالياً.</Empty>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400 text-right border-b border-slate-200 dark:border-[#243447]">
                <th className="py-2.5 ps-2 font-bold">العضو والمسمى</th>
                <th className="py-2.5 px-2 font-bold">البريد</th>
                <th className="py-2.5 px-2 font-bold">التليفون</th>
                <th className="py-2.5 px-2 font-bold">الصلاحيات المفعّلة</th>
                <th className="py-2.5 px-2 font-bold">الحالة</th>
                <th className="py-2.5 px-2 font-bold">تاريخ الإضافة</th>
                <th className="py-2.5 pe-2 font-bold text-end">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#243447]">
              {members.map((m) => {
                const activePerms = PERM_LABELS.filter((p) => m.permissions?.[p.key]).map((p) => p.label);
                return (
                  <tr key={m.uid} className="hover:bg-slate-50/70 dark:hover:bg-[#1B2836]/40">
                    <td className="py-3 ps-2">
                      <div className="font-bold text-slate-900 dark:text-white">{m.displayName}</div>
                      <div className="text-[11px] text-[#06B6D4] font-bold">{m.roleTitle}</div>
                    </td>
                    <td className="py-3 px-2 font-mono text-[11px] text-slate-600 dark:text-slate-300" dir="ltr">
                      {m.email}
                    </td>
                    <td className="py-3 px-2 font-mono text-[11px] text-slate-600 dark:text-slate-300" dir="ltr">
                      {m.phone || '—'}
                    </td>
                    <td className="py-3 px-2 max-w-md">
                      <div className="flex flex-wrap gap-1">
                        {activePerms.length === 0 ? (
                          <span className="text-slate-400">بدون صلاحيات</span>
                        ) : (
                          activePerms.map((lbl) => (
                            <span
                              key={lbl}
                              className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#1B2836] text-[10px] font-bold text-slate-700 dark:text-slate-200"
                            >
                              {lbl}
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-2">
                      <Badge tone={m.active ? 'ok' : 'bad'}>{m.active ? 'نشط' : 'موقوف'}</Badge>
                    </td>
                    <td className="py-3 px-2 text-slate-500 dark:text-slate-400">{fmtDate(tsToDate(m.createdAt))}</td>
                    <td className="py-3 pe-2 text-end">
                      <div className="inline-flex items-center gap-1.5">
                        <button type="button" onClick={() => openEdit(m)} className={ghostBtn}>
                          تعديل الصلاحيات
                        </button>
                        <button type="button" onClick={() => setToggleTarget(m)} className={ghostBtn}>
                          {m.active ? 'إيقاف' : 'تفعيل'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(m)}
                          aria-label="حذف العضو"
                          className="min-w-9 min-h-9 inline-flex items-center justify-center rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-[#3D161E] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {editing ? (
        <Modal title={`تعديل صلاحيات: ${editing.displayName}`} onClose={() => (busy ? undefined : setEditing(null))}>
          <div className="space-y-4">
            <Field label="المسمى الوظيفي">
              <input
                type="text"
                value={editRoleTitle}
                onChange={(e) => setEditRoleTitle(e.target.value)}
                className={inputCls}
              />
            </Field>
            <div className="space-y-2 max-h-72 overflow-y-auto pe-1">
              {PERM_LABELS.map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-slate-200 dark:border-[#243447] cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">{item.label}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">{item.hint}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(editPerms[item.key])}
                    onChange={() => setEditPerms((p) => ({ ...p, [item.key]: !p[item.key] }))}
                    className="w-4 h-4 accent-[#10B981] shrink-0"
                  />
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className={ghostBtn} disabled={busy} onClick={() => setEditing(null)}>
                إلغاء
              </button>
              <button type="button" className={primaryBtn} disabled={busy} onClick={() => void saveEdit()}>
                حفظ التعديلات
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {toggleTarget ? (
        <ConfirmModal
          title={toggleTarget.active ? 'تأكيد إيقاف عضو الفريق' : 'تأكيد تفعيل عضو الفريق'}
          message={
            toggleTarget.active
              ? `سيتم منع "${toggleTarget.displayName}" من الدخول للوحة الإدارة فوراً.`
              : `سيُسمح لـ "${toggleTarget.displayName}" بالدخول للوحة الإدارة وفق صلاحياته.`
          }
          confirmLabel={toggleTarget.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}
          tone={toggleTarget.active ? 'danger' : 'primary'}
          busy={busy}
          onConfirm={confirmToggle}
          onClose={() => setToggleTarget(null)}
        />
      ) : null}

      {deleteTarget ? (
        <ConfirmModal
          title="حذف عضو فريق الإدارة"
          message={`هل تريد حذف "${deleteTarget.displayName}" نهائياً وسحب صلاحية دخوله؟`}
          confirmLabel="حذف نهائي"
          tone="danger"
          busy={busy}
          onConfirm={confirmDelete}
          onClose={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}
