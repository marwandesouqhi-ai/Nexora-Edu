import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { ArrowRight, CheckCheck, Mail, MailOpen, Paperclip, RotateCcw, Search, Send } from 'lucide-react';
import { db, functions } from '../lib/firebase';
import { userMessage } from '../lib/userMessage';
import type { PageProps } from './pageTypes';
import { Badge, cardCls, Empty, ghostBtn, inputCls, primaryBtn } from './ui';

interface Thread {
  id: string;
  subject: string;
  contactEmail: string;
  contactName?: string;
  lastMessageAt?: Timestamp | null;
  lastMessagePreview?: string;
  lastDirection?: 'in' | 'out';
  messageCount?: number;
  unread?: boolean;
  status: 'open' | 'closed';
}

interface InboxMessage {
  id: string;
  direction: 'in' | 'out';
  fromEmail: string;
  fromName?: string;
  to?: string[];
  subject: string;
  text: string;
  html: string;
  attachments?: { name: string; type: string; size: number }[];
  date?: Timestamp | null;
  sentBy?: { uid: string; name: string };
  deliveryState?: 'QUEUED' | 'SUCCESS' | 'ERROR';
  deliveryError?: string | null;
}

interface SyncState {
  lastSyncAt?: Timestamp | null;
  lastError?: string | null;
  lastErrorAt?: Timestamp | null;
}

type Filter = 'all' | 'unread' | 'open' | 'closed';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'الكل' },
  { id: 'unread', label: 'غير مقروء' },
  { id: 'open', label: 'مفتوح' },
  { id: 'closed', label: 'مغلق' },
];

const toDate = (v?: Timestamp | null): Date | null => (v && typeof v.toDate === 'function' ? v.toDate() : null);

function shortWhen(v?: Timestamp | null): string {
  const d = toDate(v);
  if (!d) return '';
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short' });
}

const fullWhen = (v?: Timestamp | null) =>
  toDate(v)?.toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }) ?? '';

const sizeLabel = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Received HTML was cleaned on the server; it is still shown in a sandbox with no scripts and no network. */
function HtmlBody({ html }: { html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(160);
  const srcDoc =
    `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">` +
    `<base target="_blank"><style>body{margin:0;font:14px/1.7 Cairo,'Segoe UI',Tahoma,Arial,sans-serif;color:#0f172a;word-break:break-word}img{max-width:100%;height:auto}blockquote{margin:8px 0;padding-inline-start:10px;border-inline-start:3px solid #cbd5e1;color:#475569}table{max-width:100%}</style>` +
    `<body>${html}</body>`;
  return (
    <iframe
      ref={ref}
      title="محتوى الرسالة"
      sandbox="allow-same-origin"
      referrerPolicy="no-referrer"
      srcDoc={srcDoc}
      style={{ height }}
      className="w-full rounded-xl bg-white border border-slate-200 dark:border-[#243447]"
      onLoad={() => {
        const h = ref.current?.contentDocument?.body?.scrollHeight;
        if (h) setHeight(Math.min(Math.max(h + 16, 80), 1200));
      }}
    />
  );
}

function MessageCard({ m }: { m: InboxMessage }) {
  const [formatted, setFormatted] = useState(false);
  const out = m.direction === 'out';
  const showFrame = Boolean(m.html) && (formatted || !m.text.trim());
  const delivery =
    m.deliveryState === 'SUCCESS' ? (
      <Badge tone="ok">تم الإرسال</Badge>
    ) : m.deliveryState === 'ERROR' ? (
      <Badge tone="bad">فشل الإرسال</Badge>
    ) : m.deliveryState === 'QUEUED' ? (
      <Badge tone="muted">قيد الإرسال</Badge>
    ) : null;
  return (
    <article
      className={`rounded-2xl border p-4 space-y-3 ${
        out
          ? 'bg-emerald-50/60 dark:bg-emerald-900/10 border-emerald-200 dark:border-emerald-900/40'
          : 'bg-white dark:bg-[#131D27] border-slate-200 dark:border-[#243447]'
      }`}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-black text-sm text-slate-900 dark:text-white truncate">
            {out ? m.sentBy?.name || m.fromName || 'فريق الدعم' : m.fromName || m.fromEmail}
          </div>
          <div dir="ltr" className="text-[11px] text-slate-500 dark:text-slate-400 text-right truncate">
            {out ? `إلى ${m.to?.join(', ') ?? ''}` : m.fromEmail}
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          {delivery}
          <span>{fullWhen(m.date)}</span>
        </div>
      </header>
      {m.deliveryState === 'ERROR' && m.deliveryError ? (
        <p dir="ltr" className="text-[11px] text-red-600 dark:text-red-300 text-right">{m.deliveryError}</p>
      ) : null}
      {showFrame ? (
        <HtmlBody html={m.html} />
      ) : (
        <div dir="auto" className="whitespace-pre-wrap break-words text-sm leading-7 text-slate-800 dark:text-slate-100">
          {m.text || '(رسالة فارغة)'}
        </div>
      )}
      {m.html && m.text.trim() ? (
        <button type="button" className="text-[11px] font-bold text-[#047857] dark:text-[#34D399]" onClick={() => setFormatted((v) => !v)}>
          {formatted ? 'عرض كنص عادي' : 'عرض بالتنسيق الأصلي'}
        </button>
      ) : null}
      {m.attachments && m.attachments.length > 0 ? (
        <div className="flex flex-wrap gap-2 pt-1">
          {m.attachments.map((a, i) => (
            <span key={i} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#1B2836] text-[11px] text-slate-600 dark:text-slate-300">
              <Paperclip className="w-3 h-3" />
              {a.name} · {sizeLabel(a.size)}
            </span>
          ))}
          <span className="text-[11px] text-slate-400 self-center">المرفقات لا تُحفظ هنا، افتحها من Gmail.</span>
        </div>
      ) : null}
    </article>
  );
}

export function InboxPage({ notify, canReplyInbox }: PageProps) {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [sync, setSync] = useState<SyncState | null>(null);
  const [syncLoaded, setSyncLoaded] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [body, setBody] = useState('');
  const [closeAfter, setCloseAfter] = useState(false);
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'inbox_threads'), orderBy('lastMessageAt', 'desc'), limit(150)),
        (snap) => {
          setLoadError('');
          setThreads(snap.docs.map((d) => ({ ...(d.data() as Omit<Thread, 'id'>), id: d.id })));
        },
        (e) => {
          setThreads([]);
          setLoadError(userMessage(e, 'تعذر تحميل صندوق البريد'));
        }
      ),
    []
  );

  useEffect(
    () =>
      onSnapshot(
        doc(db, 'inbox_state', 'imap'),
        (snap) => {
          setSync(snap.exists() ? (snap.data() as SyncState) : null);
          setSyncLoaded(true);
        },
        () => {
          setSync(null);
          setSyncLoaded(true);
        }
      ),
    []
  );

  const selected = useMemo(() => threads?.find((t) => t.id === selectedId) ?? null, [threads, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return undefined;
    }
    return onSnapshot(
      query(collection(db, 'inbox_threads', selectedId, 'messages'), orderBy('date', 'asc'), limit(200)),
      (snap) => setMessages(snap.docs.map((d) => ({ ...(d.data() as Omit<InboxMessage, 'id'>), id: d.id }))),
      (e) => notify(userMessage(e, 'تعذر تحميل الرسائل'), 'err')
    );
    // notify identity changes every render of the shell; the subscription only depends on the thread
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, selectedId]);

  // opening a conversation marks it read
  useEffect(() => {
    if (!selected?.unread) return;
    void updateDoc(doc(db, 'inbox_threads', selected.id), { unread: false, updatedAt: serverTimestamp() }).catch(() => {});
  }, [selected?.id, selected?.unread]);

  const unreadCount = threads?.filter((t) => t.unread).length ?? 0;

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (threads ?? []).filter((t) => {
      if (filter === 'unread' && !t.unread) return false;
      if (filter === 'open' && t.status !== 'open') return false;
      if (filter === 'closed' && t.status !== 'closed') return false;
      if (!needle) return true;
      return [t.subject, t.contactEmail, t.contactName, t.lastMessagePreview].some((v) => (v ?? '').toLowerCase().includes(needle));
    });
  }, [threads, filter, q]);

  const setThreadState = async (t: Thread, patch: { status?: 'open' | 'closed'; unread?: boolean }) => {
    try {
      await updateDoc(doc(db, 'inbox_threads', t.id), {
        status: patch.status ?? t.status,
        unread: patch.unread ?? Boolean(t.unread),
        updatedAt: serverTimestamp(),
      });
    } catch (e) {
      notify(userMessage(e, 'تعذر تحديث المحادثة'), 'err');
    }
  };

  const send = async () => {
    if (!selected || !body.trim() || busy) return;
    setBusy(true);
    try {
      await httpsCallable<{ threadId: string; body: string; closeAfter: boolean }, { mailDocId: string }>(
        functions,
        'inboxReply'
      )({ threadId: selected.id, body: body.trim(), closeAfter });
      setBody('');
      setCloseAfter(false);
      notify('تم إرسال الرد.');
    } catch (e) {
      notify(userMessage(e, 'تعذر إرسال الرد'), 'err');
    } finally {
      setBusy(false);
    }
  };

  const syncAt = toDate(sync?.lastSyncAt);
  // the server checks every 10 minutes, and records a check that found nothing about once an hour
  const syncStale = syncAt ? Date.now() - syncAt.getTime() > 90 * 60_000 : false;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
          بريد الدعم
          {unreadCount > 0 ? <Badge tone="warn">{unreadCount} غير مقروء</Badge> : null}
        </h1>
        <p dir="ltr" className="text-[11px] text-slate-500 dark:text-slate-400">
          nexoraedu.support@gmail.com
        </p>
      </div>

      {sync?.lastError ? (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 dark:bg-red-900/20 dark:border-red-900/50 p-3 text-xs text-red-700 dark:text-red-300">
          تعذرت آخر مزامنة للبريد: <span dir="ltr">{sync.lastError}</span>
        </div>
      ) : !syncLoaded ? (
        <div className="h-4 w-40 rounded bg-slate-200/70 dark:bg-white/10 animate-pulse" aria-hidden="true" />
      ) : !sync ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-900/50 p-3 text-xs text-amber-800 dark:text-amber-300">
          لم تبدأ مزامنة البريد بعد. ستظهر الرسائل هنا بعد ضبط كلمة مرور التطبيق ونشر دالة المزامنة.
        </div>
      ) : (
        <p className={`text-[11px] ${syncStale ? 'text-amber-600' : 'text-slate-500 dark:text-slate-400'}`}>
          البريد بيتفحص كل 10 دقايق. آخر تحديث مسجّل: {fullWhen(sync.lastSyncAt)}
          {syncStale ? ' — متأخرة، تحقق من الدالة.' : ''}
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(280px,360px)_1fr] gap-4 items-start">
        {/* conversation list */}
        <section className={`${cardCls} overflow-hidden ${selectedId ? 'hidden md:block' : ''}`}>
          <div className="p-3 space-y-2 border-b border-slate-100 dark:border-[#243447]">
            <div className="relative">
              <Search className="w-4 h-4 absolute top-1/2 -translate-y-1/2 start-3 text-slate-400" />
              <input
                className={`${inputCls} ps-9`}
                placeholder="بحث بالعنوان أو المرسل"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="بحث في البريد"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer ${
                    filter === f.id
                      ? 'bg-[#10B981] text-white'
                      : 'bg-slate-100 dark:bg-[#1B2836] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="max-h-[70vh] overflow-y-auto divide-y divide-slate-100 dark:divide-[#243447]">
            {threads === null ? (
              <Empty>جارٍ التحميل…</Empty>
            ) : loadError ? (
              <Empty>{loadError}</Empty>
            ) : visible.length === 0 ? (
              <Empty>{threads.length === 0 ? 'لا توجد رسائل واردة بعد.' : 'لا توجد نتائج.'}</Empty>
            ) : (
              visible.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`w-full text-right p-3 space-y-1 cursor-pointer hover:bg-slate-50 dark:hover:bg-[#1B2836] ${
                    t.id === selectedId ? 'bg-emerald-50 dark:bg-emerald-900/15' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-sm truncate ${t.unread ? 'font-black text-slate-900 dark:text-white' : 'font-bold text-slate-700 dark:text-slate-200'}`}>
                      {t.contactName || t.contactEmail}
                    </span>
                    <span className="text-[11px] text-slate-400 shrink-0">{shortWhen(t.lastMessageAt)}</span>
                  </div>
                  <div className={`text-xs truncate ${t.unread ? 'font-bold text-slate-800 dark:text-slate-100' : 'text-slate-600 dark:text-slate-300'}`}>
                    {t.unread ? <span aria-label="غير مقروء" className="inline-block w-2 h-2 rounded-full bg-[#10B981] me-1.5" /> : null}
                    {t.subject}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate flex-1">
                      {t.lastDirection === 'out' ? 'أنت: ' : ''}
                      {t.lastMessagePreview}
                    </span>
                    {t.status === 'closed' ? <Badge tone="muted">مغلق</Badge> : null}
                  </div>
                </button>
              ))
            )}
          </div>
        </section>

        {/* open conversation */}
        <section className={`${cardCls} ${selectedId ? '' : 'hidden md:block'}`}>
          {!selected ? (
            <div className="py-20 text-center text-xs text-slate-500 dark:text-slate-400 space-y-3">
              <Mail className="w-10 h-10 mx-auto opacity-30" />
              <p>اختر محادثة لعرضها.</p>
            </div>
          ) : (
            <div className="flex flex-col">
              <div className="p-4 border-b border-slate-100 dark:border-[#243447] space-y-2">
                <button type="button" onClick={() => setSelectedId(null)} className="md:hidden inline-flex items-center gap-1 text-xs font-bold text-slate-500">
                  <ArrowRight className="w-4 h-4" /> رجوع
                </button>
                <h2 className="font-black text-base text-slate-900 dark:text-white break-words">{selected.subject}</h2>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span dir="ltr" className="text-xs text-slate-500 dark:text-slate-400">
                    {selected.contactName ? `${selected.contactName} <${selected.contactEmail}>` : selected.contactEmail}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={`${ghostBtn} flex items-center gap-1.5`} onClick={() => void setThreadState(selected, { unread: true })}>
                      <MailOpen className="w-3.5 h-3.5" /> غير مقروء
                    </button>
                    {canReplyInbox ? (
                      selected.status === 'open' ? (
                        <button type="button" className={`${ghostBtn} flex items-center gap-1.5`} onClick={() => void setThreadState(selected, { status: 'closed' })}>
                          <CheckCheck className="w-3.5 h-3.5" /> إغلاق المحادثة
                        </button>
                      ) : (
                        <button type="button" className={`${ghostBtn} flex items-center gap-1.5`} onClick={() => void setThreadState(selected, { status: 'open' })}>
                          <RotateCcw className="w-3.5 h-3.5" /> إعادة فتح
                        </button>
                      )
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="p-4 space-y-3 max-h-[52vh] overflow-y-auto">
                {messages.map((m) => (
                  <MessageCard key={m.id} m={m} />
                ))}
                <div ref={bottomRef} />
              </div>

              <div className="p-4 border-t border-slate-100 dark:border-[#243447] space-y-3">
                {canReplyInbox ? (
                  <>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                        الرد على <span dir="ltr">{selected.contactEmail}</span>
                      </span>
                      <textarea
                        className={`${inputCls} min-h-[120px] resize-y`}
                        dir="auto"
                        value={body}
                        maxLength={10000}
                        onChange={(e) => setBody(e.target.value)}
                        placeholder="اكتب ردك هنا. يُضاف توقيع فريق الدعم تلقائياً."
                      />
                    </label>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                        <input type="checkbox" checked={closeAfter} onChange={(e) => setCloseAfter(e.target.checked)} />
                        إغلاق المحادثة بعد الرد
                      </label>
                      <button type="button" className={primaryBtn} disabled={busy || !body.trim()} onClick={() => void send()}>
                        <Send className="w-4 h-4" />
                        {busy ? 'جارٍ الإرسال…' : 'إرسال الرد'}
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    صلاحيتك تسمح بالقراءة فقط. للرد اطلب صلاحية «صندوق بريد الدعم (قراءة + رد)» من المالك.
                  </p>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
