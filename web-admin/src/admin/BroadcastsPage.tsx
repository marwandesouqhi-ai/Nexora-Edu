import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BellRing, RefreshCw, Send, Trash2 } from 'lucide-react';
import {
  createBroadcastMessage,
  deleteBroadcastMessage,
  fetchBroadcastMessages,
  tsToDate,
} from '../lib/firestoreApi';
import type { BroadcastAudience, BroadcastMessage, BroadcastStatus } from '../types/models';
import { fmtDate, fmtNum } from './derive';
import type { PageProps } from './pageTypes';
import { Badge, cardCls, ConfirmModal, Empty, Field, ghostBtn, inputCls, primaryBtn } from './ui';
import { userMessage } from '../lib/userMessage';

type AudienceKind = BroadcastAudience['type'];

const STATUS_UI: Record<BroadcastStatus, { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted' }> = {
  PENDING: { label: 'في الانتظار', tone: 'warn' },
  SENDING: { label: 'جارٍ الإرسال', tone: 'warn' },
  SENT: { label: 'تم الإرسال', tone: 'ok' },
  NO_RECIPIENTS: { label: 'لا توجد أجهزة مفعّلة', tone: 'muted' },
  FAILED: { label: 'فشل الإرسال', tone: 'bad' },
};

export function BroadcastsPage({ data, ownerUid, notify }: PageProps) {
  const [audienceType, setAudienceType] = useState<AudienceKind>('all');
  const [teacherUid, setTeacherUid] = useState('');
  const [planId, setPlanId] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BroadcastMessage | null>(null);
  const [err, setErr] = useState('');

  const { data: broadcasts = [], isFetching, refetch } = useQuery({
    queryKey: ['owner', 'broadcasts'],
    queryFn: fetchBroadcastMessages,
    staleTime: 15 * 1000,
  });

  const activeTeachers = useMemo(
    () => data.workspaces.filter((w) => Boolean(w.ownerUid)),
    [data.workspaces]
  );

  const selectedAudience = useMemo<{ audience: BroadcastAudience; label: string } | null>(() => {
    switch (audienceType) {
      case 'all':
        return { audience: { type: 'all' }, label: 'الجميع (المدرسون والمساعدون)' };
      case 'teachers':
        return { audience: { type: 'teachers' }, label: 'جميع المدرسين' };
      case 'assistants':
        return { audience: { type: 'assistants' }, label: 'جميع المساعدين' };
      case 'teacher': {
        if (!teacherUid) return null;
        const ws = activeTeachers.find((w) => w.ownerUid === teacherUid);
        return {
          audience: { type: 'teacher', teacherUid },
          label: ws ? `مدرس: ${ws.teacherName}` : 'مدرس محدد',
        };
      }
      case 'plan': {
        if (!planId) return null;
        const pl = data.plans.find((p) => p.id === planId);
        return {
          audience: { type: 'plan', planId },
          label: pl ? `باقة: ${pl.name}` : `باقة: ${planId}`,
        };
      }
    }
  }, [audienceType, teacherUid, planId, activeTeachers, data.plans]);

  const validateForm = (): string | null => {
    if (!title.trim()) return 'يرجى إدخال عنوان الإشعار.';
    if (title.trim().length > 80) return 'عنوان الإشعار يجب ألا يتجاوز 80 حرفاً.';
    if (!body.trim()) return 'يرجى إدخال نص الرسالة.';
    if (body.trim().length > 300) return 'نص الرسالة يجب ألا يتجاوز 300 حرف.';
    if (!selectedAudience) return 'يرجى اختيار الجمهور المستهدف.';
    const cleanUrl = url.trim();
    if (cleanUrl && !(cleanUrl.startsWith('/') && !cleanUrl.startsWith('//')) && !/^https:\/\/[^\s]+$/.test(cleanUrl)) {
      return 'الرابط يجب أن يبدأ بـ https:// أو بمسار داخلي يبدأ بـ /.';
    }
    return null;
  };

  const openConfirm = () => {
    const v = validateForm();
    if (v) {
      setErr(v);
      return;
    }
    setErr('');
    setConfirmSend(true);
  };

  const handleSend = async () => {
    if (!selectedAudience) return;
    setBusy(true);
    setErr('');
    try {
      await createBroadcastMessage({
        ownerUid,
        title,
        body,
        url,
        audience: selectedAudience.audience,
        audienceLabel: selectedAudience.label,
      });
      setConfirmSend(false);
      setTitle('');
      setBody('');
      setUrl('');
      notify('تم إرسال الرسالة إلى طابور الإشعارات الفورية وصندوق الوارد');
      await refetch();
    } catch (e) {
      const msg = userMessage(e, 'تعذر إرسال الإشعار');
      setErr(msg);
      notify(msg, 'err');
      setConfirmSend(false);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteBroadcastMessage(deleteTarget.id);
      notify('تم حذف سجل الرسالة');
      setDeleteTarget(null);
      await refetch();
    } catch (e) {
      notify(userMessage(e, 'فشل الحذف'), 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <BellRing className="w-5 h-5 text-[#10B981]" />
            <span>إرسال الإشعارات والرسائل للمستخدمين</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            تصل الإشعارات فوراً عبر Web Push حتى لو كان المتصفح مغلقاً، وتُحفظ في صندوق الإشعارات داخل بوابة المعلم.
          </p>
        </div>
        <button type="button" onClick={() => void refetch()} className={ghostBtn}>
          <RefreshCw className={`w-3.5 h-3.5 inline me-1.5 ${isFetching ? 'animate-spin' : ''}`} />
          <span>تحديث السجل</span>
        </button>
      </div>

      {err ? (
        <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-[#3D161E] border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-200 text-xs font-bold">
          {err}
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className={`${cardCls} lg:col-span-7 p-5 space-y-4`}>
          <h2 className="font-black text-sm text-slate-900 dark:text-white">إنشاء رسالة جديدة</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="الجمهور المستهدف">
              <select
                value={audienceType}
                onChange={(e) => setAudienceType(e.target.value as AudienceKind)}
                className={inputCls}
              >
                <option value="all">الجميع (المدرسون والمساعدون)</option>
                <option value="teachers">جميع المدرسين فقط</option>
                <option value="assistants">جميع المساعدين فقط</option>
                <option value="plan">مشتركو باقة محددة</option>
                <option value="teacher">مدرس / سنتر محدد</option>
              </select>
            </Field>

            {audienceType === 'teacher' ? (
              <Field label="اختر المدرس">
                <select
                  value={teacherUid}
                  onChange={(e) => setTeacherUid(e.target.value)}
                  className={inputCls}
                >
                  <option value="">-- اختر مدرساً مفعّلاً --</option>
                  {activeTeachers.map((ws) => (
                    <option key={ws.workspaceCode} value={ws.ownerUid || ''}>
                      {ws.teacherName} ({ws.workspaceCode})
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}

            {audienceType === 'plan' ? (
              <Field label="اختر الباقة">
                <select value={planId} onChange={(e) => setPlanId(e.target.value)} className={inputCls}>
                  <option value="">-- اختر الباقة --</option>
                  {data.plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
          </div>

          <Field label={`عنوان الإشعار (${title.trim().length}/80)`}>
            <input
              type="text"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثال: تحديث جديد في نظام الحضور أو تذكير هام"
              className={inputCls}
            />
          </Field>

          <Field label={`نص الرسالة (${body.trim().length}/300)`}>
            <textarea
              rows={4}
              maxLength={300}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="اكتب محتوى الرسالة الواضح للمدرسين أو المساعدين..."
              className={inputCls}
            />
          </Field>

          <Field label="رابط عند الضغط على الإشعار (اختياري)">
            <input
              type="text"
              dir="ltr"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://nexora-edu-app.web.app"
              className={`${inputCls} text-right`}
            />
          </Field>

          <div className="flex justify-end pt-1">
            <button type="button" onClick={openConfirm} disabled={busy} className={primaryBtn}>
              <Send className="w-4 h-4" />
              <span>إرسال الإشعار الآن</span>
            </button>
          </div>
        </div>

        {/* Live Push Notification Preview */}
        <div className={`${cardCls} lg:col-span-5 p-5 space-y-4 flex flex-col justify-between`}>
          <div className="space-y-3">
            <h2 className="font-black text-sm text-slate-900 dark:text-white">معاينة الإشعار على الجهاز</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              هكذا سيظهر التنبيه على هاتف المدرس أو الكمبيوتر حتى أثناء إغلاق المنصة:
            </p>
            <div className="p-4 rounded-2xl bg-[#0B1424] text-white border border-white/10 shadow-lg space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                <span className="flex items-center gap-1.5 font-bold text-[#10B981]">
                  <span className="w-2 h-2 rounded-full bg-[#10B981]" />
                  <span>NexoraEDU</span>
                </span>
                <span>الآن</span>
              </div>
              <div className="font-black text-sm leading-snug">
                {title.trim() || 'عنوان الإشعار يظهر هنا'}
              </div>
              <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                {body.trim() || 'محتوى الرسالة المختصر يظهر هنا للمستلم...'}
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#1B2836] text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
            <div className="font-bold text-slate-800 dark:text-white">ملاحظة التسليم:</div>
            <p>
              يصل تنبيه الخلفية (Push) للأجهزة التي فعّل أصحابها إذن الإشعارات، بينما تصل الرسالة دائماً في صندوق الإشعارات داخل بوابة المعلم لجميع الفئة المستهدفة.
            </p>
          </div>
        </div>
      </div>

      {/* History Table */}
      <div className={`${cardCls} p-5 overflow-x-auto space-y-3`}>
        <h2 className="font-black text-sm text-slate-900 dark:text-white">سجل الرسائل المرسلة</h2>
        {broadcasts.length === 0 ? (
          <Empty>لم يتم إرسال أي إشعارات جماعية بعد.</Empty>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400 text-right border-b border-slate-200 dark:border-[#243447]">
                <th className="py-2.5 ps-2 font-bold">العنوان والمحتوى</th>
                <th className="py-2.5 px-2 font-bold">الجمهور</th>
                <th className="py-2.5 px-2 font-bold">الحالة</th>
                <th className="py-2.5 px-2 font-bold">الأجهزة المستلمة</th>
                <th className="py-2.5 px-2 font-bold">التاريخ</th>
                <th className="py-2.5 pe-2 font-bold text-end">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#243447]">
              {broadcasts.map((b) => {
                const st = STATUS_UI[b.status] ?? STATUS_UI.PENDING;
                return (
                  <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-[#1B2836]/40">
                    <td className="py-3 ps-2 max-w-xs">
                      <div className="font-bold text-slate-900 dark:text-white">{b.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                        {b.body}
                      </div>
                    </td>
                    <td className="py-3 px-2 font-bold text-slate-700 dark:text-slate-300">
                      {b.audienceLabel || b.audience.type}
                    </td>
                    <td className="py-3 px-2">
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </td>
                    <td className="py-3 px-2 font-bold">
                      {typeof b.recipientsCount === 'number'
                        ? `${fmtNum(b.sentCount ?? 0)} / ${fmtNum(b.recipientsCount)}`
                        : '—'}
                    </td>
                    <td className="py-3 px-2 text-slate-500 dark:text-slate-400">
                      {fmtDate(tsToDate(b.createdAt))}
                    </td>
                    <td className="py-3 pe-2 text-end">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(b)}
                        aria-label="حذف الرسالة"
                        className="min-w-9 min-h-9 inline-flex items-center justify-center rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-[#3D161E] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {confirmSend && selectedAudience ? (
        <ConfirmModal
          title="تأكيد إرسال الإشعار"
          message={`سيتم إرسال الإشعار "${title.trim()}" فوراً إلى: ${selectedAudience.label}. هل تريد المتابعة؟`}
          confirmLabel="إرسال الآن"
          busy={busy}
          onConfirm={handleSend}
          onClose={() => setConfirmSend(false)}
        />
      ) : null}

      {deleteTarget ? (
        <ConfirmModal
          title="حذف سجل الرسالة"
          message={`سيتم حذف الرسالة "${deleteTarget.title}" من السجل ومن صندوق الوارد لدى المستخدمين.`}
          confirmLabel="حذف"
          tone="danger"
          busy={busy}
          onConfirm={handleDelete}
          onClose={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}
