import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { userMessage } from '../../lib/userMessage';
import { fetchWhatsAppStatus } from '../../lib/whatsappApi';
import { Badge, Empty, cardCls, ghostBtn } from '../ui';

export const WHATSAPP_STATUS_KEY = ['whatsapp', 'status'];
export const useWhatsAppStatus = () =>
  useQuery({ queryKey: WHATSAPP_STATUS_KEY, queryFn: () => fetchWhatsAppStatus(), staleTime: 5 * 60_000, retry: false });

const when = (ms: number | null) =>
  ms ? new Date(ms).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

const QUALITY: Record<string, string> = { GREEN: 'عالية', YELLOW: 'متوسطة', RED: 'منخفضة' };
const CATEGORY: Record<string, string> = { MARKETING: 'تسويق', UTILITY: 'خدمة', AUTHENTICATION: 'تحقق' };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-3 border-b border-[var(--glass-border)] last:border-0">
      <dt className="text-xs font-semibold text-[var(--text-muted)]">{label}</dt>
      <dd className="text-sm font-bold text-[var(--text-main)]">{children}</dd>
    </div>
  );
}

/** Read-only: nothing here can be edited, and the server never sends a token or secret. */
export function WhatsAppSettings() {
  const qc = useQueryClient();
  const { data, error, isLoading } = useWhatsAppStatus();
  const [busy, setBusy] = useState(false);
  const [refreshError, setRefreshError] = useState('');

  const refresh = async () => {
    setBusy(true);
    setRefreshError('');
    try {
      qc.setQueryData(WHATSAPP_STATUS_KEY, await fetchWhatsAppStatus(true));
    } catch (e) {
      setRefreshError(userMessage(e, 'تعذر تحديث الحالة.'));
    } finally {
      setBusy(false);
    }
  };

  const problem = refreshError || (error ? userMessage(error, 'تعذر تحميل حالة واتساب. تأكد إن الدوال منشورة.') : '');

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <section className={`${cardCls} p-5 xl:col-span-5`}>
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="font-black text-sm text-slate-900 dark:text-white">حالة الاتصال</h2>
          <button type="button" disabled={busy || isLoading} onClick={() => void refresh()} className={`${ghostBtn} inline-flex items-center gap-1.5 disabled:opacity-50`}>
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> تحديث
          </button>
        </div>
        {problem ? <p role="alert" className="text-xs font-bold text-rose-600 dark:text-rose-300 py-2">{problem}</p> : null}
        {isLoading ? (
          <Empty>جارٍ التحميل…</Empty>
        ) : data ? (
          <>
            <dl>
              <Row label="رقم الهاتف">{data.phone ? <span dir="ltr">{data.phone}</span> : '—'}</Row>
              <Row label="اسم العرض">{data.displayName ?? '—'}</Row>
              <Row label="جودة الرقم">{data.quality ? (QUALITY[data.quality] ?? 'غير محددة') : '—'}</Row>
              <Row label="الويب هوك">
                {data.lastWebhookAt ? (
                  <Badge tone="ok">متصل</Badge>
                ) : data.webhookVerifiedAt ? (
                  <Badge tone="warn">تم التحقق، ولسه مفيش رسائل</Badge>
                ) : (
                  <Badge tone="bad">غير متصل</Badge>
                )}
              </Row>
              <Row label="آخر إشعار وصل من واتساب">{when(data.lastWebhookAt)}</Row>
              <Row label="إصدار Graph API"><span dir="ltr">{data.graphVersion}</span></Row>
            </dl>
            {data.phoneError ? <p className="text-xs font-bold text-rose-600 dark:text-rose-300 pt-3">{data.phoneError}</p> : null}
          </>
        ) : null}
      </section>

      <section className={`${cardCls} p-5 xl:col-span-7 space-y-3`}>
        <h2 className="font-black text-sm text-slate-900 dark:text-white">القوالب المعتمدة{data ? ` (${data.templates.length})` : ''}</h2>
        {isLoading ? (
          <Empty>جارٍ التحميل…</Empty>
        ) : data?.templatesError ? (
          <p className="text-xs font-bold text-rose-600 dark:text-rose-300">{data.templatesError}</p>
        ) : !data?.templates.length ? (
          <Empty>لا توجد قوالب معتمدة. أنشئ القوالب من WhatsApp Manager.</Empty>
        ) : (
          data.templates.map((t) => (
            <article key={`${t.name}:${t.language}`} className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span dir="ltr" className="font-mono text-xs font-bold text-[var(--text-main)]">{t.name}</span>
                <Badge tone="muted">{t.language}</Badge>
                <Badge tone="muted">{CATEGORY[t.category] ?? t.category}</Badge>
                {t.supported ? null : <Badge tone="warn">لا يُرسل من هنا</Badge>}
              </div>
              <p dir="auto" className="text-xs leading-relaxed whitespace-pre-wrap text-[var(--text-muted)]">
                {[t.header, t.body, t.footer].filter(Boolean).join('\n')}
              </p>
            </article>
          ))
        )}
      </section>
    </div>
  );
}
