import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight, Check, CheckCheck, CircleAlert, Clock, Download, ExternalLink, FileText, GraduationCap, LifeBuoy, MapPin,
  MessageCircle, Search, Send, User,
} from 'lucide-react';
import { userMessage } from '../../lib/userMessage';
import {
  markConversationRead, sendWhatsAppMessage, watchConversation, watchConversations, watchMessages, whatsAppMediaUrl,
  type SendWhatsAppInput, type WhatsAppConversation, type WhatsAppFilter, type WhatsAppMessage, type WhatsAppStatus,
} from '../../lib/whatsappApi';
import { displayWhatsAppPhone, formatEgyptianWhatsAppPhone } from '../../lib/whatsappHelper';
import type { PageProps, WhatsAppTarget } from '../pageTypes';
import { Badge, Empty, cardCls, ghostBtn, inputCls, primaryBtn } from '../ui';
import { useWhatsAppStatus } from './WhatsAppSettings';

const FILTERS: { id: WhatsAppFilter; label: string }[] = [
  { id: 'all', label: 'الكل' },
  { id: 'unread', label: 'غير مقروء' },
  { id: 'student', label: 'طلاب' },
  { id: 'teacher', label: 'مدرسون' },
  { id: 'unknown', label: 'غير معروف' },
];
const DAY_MS = 24 * 60 * 60 * 1000;
const LIST_PAGE = 50;
const CHAT_PAGE = 50;
const LOCALE = 'ar-EG-u-nu-latn';

const showPhone = (id: string) => (/^\d+$/.test(id) ? displayWhatsAppPhone(id) : 'رقم مخفي');
const nameOf = (c: WhatsAppConversation | null, id: string, fallback = '') => c?.senderName || c?.waProfileName || fallback || showPhone(id);
const roleOf = (c: Pick<WhatsAppConversation, 'senderRole' | 'senderRelation'> | null) =>
  c?.senderRole === 'teacher' ? 'مدرس' : c?.senderRole === 'student' ? (c.senderRelation === 'guardian' ? 'ولي أمر طالب' : 'طالب') : 'غير معروف';

function shortWhen(d?: Date) {
  if (!d) return '';
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' });
}

const STATUS_LABEL: Record<string, string> = { sending: 'جارٍ الإرسال', sent: 'أُرسلت', delivered: 'وصلت', read: 'قُرئت', failed: 'فشل الإرسال', unknown: 'غير مؤكد' };
function Ticks({ status }: { status: WhatsAppMessage['status'] }) {
  const cls = 'w-3.5 h-3.5';
  const icon =
    status === 'sending' ? <Clock className={cls} /> :
    status === 'sent' ? <Check className={cls} /> :
    status === 'delivered' ? <CheckCheck className={cls} /> :
    status === 'read' ? <CheckCheck className={`${cls} text-sky-500`} /> :
    status === 'unknown' ? <CircleAlert className={`${cls} text-amber-500`} /> :
    status === 'failed' ? <CircleAlert className={`${cls} text-rose-500`} /> : null;
  return icon ? <span role="img" aria-label={STATUS_LABEL[status]} title={STATUS_LABEL[status]}>{icon}</span> : null;
}

/** `ready`: the server has confirmed this account may open received files. */
function Media({ m, ready }: { m: WhatsAppMessage; ready: boolean }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!m.mediaPath || !ready) return undefined;
    let alive = true;
    setFailed(false);
    whatsAppMediaUrl(m.mediaPath).then((u) => alive && setUrl(u), () => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [m.mediaPath, ready]);

  if (m.mediaStatus === 'deleted') return <p className="text-xs text-[var(--text-muted)]">الملف اتمسح في تنظيف التخزين.</p>;
  if (m.mediaStatus === 'failed') return <p className="text-xs text-rose-500 font-bold">تعذر تحميل الملف من واتساب.</p>;
  if (failed) return <p className="text-xs text-rose-500 font-bold">تعذر فتح الملف.</p>;
  if (!url) return <div className="h-24 w-48 rounded-xl nx-skel opacity-60" role="status" aria-label="جارٍ تحميل الملف" />;
  if (m.type === 'image' || m.type === 'sticker') {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" aria-label="فتح الصورة بالحجم الكامل">
        <img src={url} alt={m.text || 'صورة من المحادثة'} className={`rounded-xl object-contain ${m.type === 'sticker' ? 'max-h-32' : 'max-h-72 max-w-full'}`} />
      </a>
    );
  }
  if (m.type === 'audio') return <audio controls preload="none" src={url} className="max-w-full w-64" />;
  if (m.type === 'video') return <video controls preload="metadata" src={url} className="rounded-xl max-h-72 max-w-full" />;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] px-3 py-2.5 text-xs font-bold">
      <FileText className="w-5 h-5 shrink-0" />
      <span dir="auto" className="truncate max-w-52">{m.fileName || 'ملف'}</span>
      <Download className="w-4 h-4 shrink-0 opacity-70" />
    </a>
  );
}

function Bubble({ m, mediaReady }: { m: WhatsAppMessage; mediaReady: boolean }) {
  const out = m.direction === 'out';
  const l = m.location;
  return (
    <div className={`flex ${out ? 'justify-end' : 'justify-start'}`}>
      <article
        className={`max-w-[85%] sm:max-w-[70%] min-w-0 rounded-2xl px-3.5 py-2.5 space-y-1.5 border text-[var(--text-main)] ${
          out ? 'bg-[#25D366]/15 border-[#25D366]/30 rounded-ee-md' : 'bg-[var(--glass-bg-soft)] border-[var(--glass-border)] rounded-es-md'
        }`}
      >
        {m.templateName ? <div dir="ltr" className="text-[10px] font-mono text-[var(--text-subtle)] text-end">{m.templateName}</div> : null}
        {m.mediaStatus ? <Media m={m} ready={mediaReady} /> : null}
        {l ? (
          <a href={`https://www.google.com/maps?q=${l.latitude},${l.longitude}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-xs font-bold underline">
            <MapPin className="w-4 h-4 shrink-0" /> فتح الموقع على الخريطة
          </a>
        ) : null}
        {m.text ? (
          <p dir="auto" className="text-sm leading-relaxed whitespace-pre-wrap break-words">{m.text}</p>
        ) : !m.mediaStatus && !l ? (
          <p className="text-xs italic text-[var(--text-muted)]">{m.type === 'external' ? 'رسالة أُرسلت من خارج المنصة' : 'نوع رسالة غير مدعوم هنا'}</p>
        ) : null}
        {m.status === 'failed' ? (
          <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">{m.errorText || 'فشل الإرسال.'}{m.errorCode ? ` (كود ${m.errorCode})` : ''}</p>
        ) : null}
        {m.status === 'unknown' ? (
          <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">غير مؤكد إن الرسالة وصلت. الحالة هتتحدث لوحدها لو واتساب استلمها.</p>
        ) : null}
        <div className="flex items-center justify-end gap-1 text-[10px] text-[var(--text-subtle)]">
          <time title={m.timestamp?.toDate().toLocaleString(LOCALE)}>{shortWhen(m.timestamp?.toDate())}</time>
          {out ? <Ticks status={m.status} /> : null}
        </div>
      </article>
    </div>
  );
}

function TemplateForm({ status, loading, busy, onSend }: {
  status?: WhatsAppStatus;
  loading: boolean;
  busy: boolean;
  onSend: (input: Pick<SendWhatsAppInput, 'templateName' | 'language' | 'params'>) => Promise<boolean>;
}) {
  const [key, setKey] = useState('');
  const [values, setValues] = useState<string[]>([]);
  const usable = (status?.templates ?? []).filter((t) => t.supported);
  const t = usable.find((x) => `${x.name}:${x.language}` === key);
  const params = t ? [...t.headerParams, ...t.bodyParams] : [];
  const fill = (text: string, keys: string[], from: number) =>
    text.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (all, k: string) => values[from + keys.indexOf(k)]?.trim() || all);

  if (loading) return <p className="text-xs text-[var(--text-muted)]">جارٍ تحميل القوالب…</p>;
  if (!usable.length) {
    return <p className="text-xs font-bold text-[var(--text-muted)]">{status?.templatesError || (status ? 'لا توجد قوالب معتمدة يمكن إرسالها من هنا.' : 'تعذر تحميل القوالب.')}</p>;
  }
  return (
    <div className="space-y-2.5">
      <select
        aria-label="اختر قالبًا معتمدًا"
        className={inputCls}
        value={key}
        onChange={(e) => {
          setKey(e.target.value);
          setValues([]);
        }}
      >
        <option value="">اختر قالبًا معتمدًا…</option>
        {usable.map((x) => (
          <option key={`${x.name}:${x.language}`} value={`${x.name}:${x.language}`}>{x.name} ({x.language})</option>
        ))}
      </select>
      {t ? (
        <>
          {params.length ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {params.map((p, i) => (
                <input
                  key={`${t.name}-${i}`}
                  dir="auto"
                  className={inputCls}
                  maxLength={1000}
                  aria-label={`المتغير ${p}`}
                  placeholder={`المتغير ${p}`}
                  value={values[i] ?? ''}
                  onChange={(e) => setValues((v) => params.map((_, j) => (j === i ? e.target.value : v[j] ?? '')))}
                />
              ))}
            </div>
          ) : null}
          <p dir="auto" className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] p-3 text-xs leading-relaxed whitespace-pre-wrap max-h-32 overflow-y-auto">
            {[fill(t.header, t.headerParams, 0), fill(t.body, t.bodyParams, t.headerParams.length), t.footer].filter(Boolean).join('\n\n')}
          </p>
          <div className="flex justify-end">
            <button
              type="button"
              className={primaryBtn}
              disabled={busy || params.some((_, i) => !values[i]?.trim())}
              onClick={() =>
                void onSend({ templateName: t.name, language: t.language, params: params.map((_, i) => values[i].trim()) }).then((ok) => {
                  if (ok) {
                    setKey('');
                    setValues([]);
                  }
                })
              }
            >
              <Send className="w-4 h-4" /> {busy ? 'جارٍ الإرسال…' : 'إرسال القالب'}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

function Chat({ id, target, status, statusLoading, canOpenTeachers, notify, go, onBack }: Pick<PageProps, 'notify' | 'go'> & {
  id: string;
  canOpenTeachers: boolean;
  target: WhatsAppTarget | null;
  status?: WhatsAppStatus;
  statusLoading: boolean;
  onBack: () => void;
}) {
  const [conv, setConv] = useState<WhatsAppConversation | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [max, setMax] = useState(CHAT_PAGE);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [useTemplate, setUseTemplate] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const bottomRef = useRef<HTMLDivElement>(null);
  const fail = (e: Error) => setError(userMessage(e, 'تعذر تحميل المحادثة.'));

  useEffect(
    () =>
      watchConversation(
        id,
        (c) => {
          setConv(c);
          setLoaded(true);
          setNow(Date.now());
        },
        fail
      ),
    [id]
  );
  useEffect(() => watchMessages(id, max, setMessages, fail), [id, max]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  // an open conversation is a read one
  const unread = conv?.unreadCount ?? 0;
  useEffect(() => {
    if (unread > 0) void markConversationRead(id).catch(() => undefined);
  }, [id, unread]);

  const lastId = messages[messages.length - 1]?.id;
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'nearest' });
  }, [lastId]);

  const inboundAt = conv?.lastInboundAt?.toMillis() ?? 0;
  const windowOpen = inboundAt > 0 && now - inboundAt < DAY_MS;
  const role = conv?.senderRole ?? target?.role ?? 'unknown';
  const ticketId = target?.ticketId || conv?.ticketId || null;

  const send = async (input: Omit<SendWhatsAppInput, 'phone'>) => {
    setBusy(true);
    try {
      await sendWhatsAppMessage({ phone: id, ...(target?.ticketId ? { ticketId: target.ticketId } : {}), ...input });
      return true;
    } catch (e) {
      notify(userMessage(e, 'تعذر إرسال الرسالة.'), 'err');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const sendText = async () => {
    const value = text.trim();
    if (!value || busy) return;
    if (await send({ text: value })) setText('');
  };

  return (
    <>
      <header className="p-4 border-b border-[var(--glass-border)] flex flex-wrap items-center gap-3">
        <button type="button" onClick={onBack} aria-label="رجوع للمحادثات" className="md:hidden glass-pill-btn w-10 h-10 rounded-full flex items-center justify-center cursor-pointer">
          <ArrowRight className="w-4 h-4" />
        </button>
        <span className="w-11 h-11 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
          {role === 'teacher' ? <GraduationCap className="w-5 h-5" /> : <User className="w-5 h-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-black text-sm text-[var(--text-main)] truncate"><bdi>{nameOf(conv, id, target?.name)}</bdi></h2>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
            <Badge tone={role === 'teacher' ? 'ok' : role === 'student' ? 'warn' : 'muted'}>{roleOf(conv ?? { senderRole: role })}</Badge>
            <span dir="ltr" className="whitespace-nowrap">{showPhone(id)}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 basis-full sm:basis-auto empty:hidden">
          {canOpenTeachers && conv?.linkedTeacherName ? (
            <button type="button" className={`${ghostBtn} inline-flex items-center gap-1.5`} onClick={() => go('teachers', conv.linkedTeacherName ?? '')}>
              <ExternalLink className="w-3.5 h-3.5" />
              {conv.senderRole === 'teacher' ? 'ملف المدرس' : `مدرس الطالب: ${conv.linkedTeacherName}`}
            </button>
          ) : null}
          {ticketId ? (
            <button type="button" className={`${ghostBtn} inline-flex items-center gap-1.5`} onClick={() => go('support', '')}>
              <LifeBuoy className="w-3.5 h-3.5" /> تذكرة <span dir="ltr">#{ticketId.slice(0, 8).toUpperCase()}</span>
            </button>
          ) : null}
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5" role="log" aria-label="الرسائل">
        {error ? <p role="alert" className="text-xs font-bold text-rose-500 text-center">{error}</p> : null}
        {messages.length >= max ? (
          <div className="text-center">
            <button type="button" className={ghostBtn} onClick={() => setMax((n) => n + CHAT_PAGE)}>عرض رسائل أقدم</button>
          </div>
        ) : null}
        {loaded && !messages.length && !error ? <Empty>لا توجد رسائل مع هذا الرقم بعد.</Empty> : null}
        {messages.map((m) => (
          <Bubble key={m.id} m={m} mediaReady={!statusLoading} />
        ))}
        <div ref={bottomRef} />
      </div>

      {loaded ? (
        <footer className="p-4 border-t border-[var(--glass-border)] space-y-3">
          {!windowOpen ? (
            <div role="status" className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs font-bold text-amber-800 dark:text-amber-200">
              {inboundAt ? 'فات أكتر من 24 ساعة على آخر رسالة من العميل.' : 'العميل لسه مبعتش رسالة.'} تقدر تبعت قالب معتمد فقط.
            </div>
          ) : null}
          {!windowOpen || useTemplate ? (
            <TemplateForm status={status} loading={statusLoading} busy={busy} onSend={send} />
          ) : (
            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                dir={text ? 'auto' : 'rtl'}
                aria-label="اكتب ردك"
                placeholder="اكتب ردك…"
                maxLength={4096}
                className={`${inputCls} resize-none max-h-40`}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void sendText();
                  }
                }}
              />
              <button type="button" className={`${primaryBtn} shrink-0 min-h-11`} disabled={busy || !text.trim()} onClick={() => void sendText()}>
                <Send className="w-4 h-4" /> {busy ? 'جارٍ الإرسال…' : 'إرسال'}
              </button>
            </div>
          )}
          {windowOpen ? (
            <button type="button" className="text-[11px] font-bold text-[var(--accent)] cursor-pointer" onClick={() => setUseTemplate((v) => !v)}>
              {useTemplate ? 'الرجوع للرد الحر' : 'إرسال قالب بدل الرد الحر'}
            </button>
          ) : null}
        </footer>
      ) : null}
    </>
  );
}

export function WhatsAppInbox({ notify, go, target, canOpenTeachers }: PageProps & { target: WhatsAppTarget | null; canOpenTeachers: boolean }) {
  const [rows, setRows] = useState<WhatsAppConversation[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<WhatsAppFilter>('all');
  const [max, setMax] = useState(LIST_PAGE);
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(() => formatEgyptianWhatsAppPhone(target?.phone));
  const { data: status, isLoading: statusLoading } = useWhatsAppStatus();

  useEffect(() => {
    if (target) setSelected(formatEgyptianWhatsAppPhone(target.phone));
  }, [target]);

  useEffect(() => {
    setError('');
    return watchConversations(filter, max, setRows, (e) => {
      setRows([]);
      setError(userMessage(e, 'تعذر تحميل المحادثات.'));
    });
  }, [filter, max]);

  const needle = q.trim().toLowerCase();
  const typedPhone = formatEgyptianWhatsAppPhone(q);
  const visible = useMemo(() => {
    if (!needle) return rows ?? [];
    const digits = needle
      .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
      .replace(/[^\d]/g, '')
      .replace(/^0+/, '');
    return (rows ?? []).filter(
      (c) =>
        [c.senderName, c.waProfileName].some((v) => (v ?? '').toLowerCase().includes(needle)) ||
        (digits.length >= 3 && c.id.includes(digits)) ||
        c.id === typedPhone
    );
  }, [rows, needle, typedPhone]);
  const activeTarget = target && formatEgyptianWhatsAppPhone(target.phone) === selected ? target : null;

  return (
    <div className="grid grid-cols-1 md:grid-cols-[minmax(270px,340px)_1fr] gap-4 h-[calc(100dvh-190px)] min-h-[520px]">
      <section aria-label="قائمة المحادثات" className={`${cardCls} min-h-0 overflow-hidden flex-col ${selected ? 'hidden md:flex' : 'flex'}`}>
        <div className="p-3 space-y-2.5 border-b border-[var(--glass-border)]">
          <div className="relative">
            <Search className="w-4 h-4 absolute top-1/2 -translate-y-1/2 start-3 text-[var(--text-subtle)] pointer-events-none" />
            <input className={`${inputCls} ps-9`} placeholder="بحث بالاسم أو رقم الهاتف" aria-label="بحث في محادثات واتساب" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="تصفية المحادثات">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => {
                  if (f.id === filter) return;
                  setRows(null);
                  setMax(LIST_PAGE);
                  setFilter(f.id);
                }}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer ${filter === f.id ? 'accent-btn' : 'glass-pill-btn text-[var(--text-muted)]'}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--glass-border)]">
          {typedPhone && !visible.some((c) => c.id === typedPhone) ? (
            <button type="button" onClick={() => setSelected(typedPhone)} className="w-full p-3 text-start text-xs font-bold text-[var(--accent)] cursor-pointer">
              فتح محادثة مع <span dir="ltr">{displayWhatsAppPhone(typedPhone)}</span>
            </button>
          ) : null}
          {rows === null ? (
            <Empty>جارٍ التحميل…</Empty>
          ) : error ? (
            <Empty>{error}</Empty>
          ) : !visible.length ? (
            <Empty>{needle ? 'لا توجد نتائج في المحادثات المعروضة.' : 'لا توجد محادثات هنا.'}</Empty>
          ) : (
            visible.map((c) => {
              const unread = c.unreadCount ?? 0;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelected(c.id)}
                  aria-current={c.id === selected ? 'true' : undefined}
                  className={`w-full p-3 space-y-1 text-start cursor-pointer transition ${c.id === selected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--glass-bg-soft)]'}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className={`text-sm truncate text-[var(--text-main)] ${unread ? 'font-black' : 'font-bold'}`}><bdi>{nameOf(c, c.id)}</bdi></span>
                    <span className="text-[10px] shrink-0 text-[var(--text-subtle)]">{shortWhen(c.lastTimestamp?.toDate())}</span>
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <span className={`text-xs truncate ${unread ? 'font-bold text-[var(--text-main)]' : 'text-[var(--text-muted)]'}`}>
                      {c.lastDirection === 'out' ? 'أنت: ' : ''}<bdi>{c.lastMessage}</bdi>
                    </span>
                    {unread ? (
                      <span aria-label={`${unread} رسائل غير مقروءة`} className="min-w-5 h-5 px-1.5 rounded-full bg-[#25D366] text-white text-[10px] font-black inline-flex items-center justify-center shrink-0">{unread}</span>
                    ) : null}
                  </span>
                  <span className="flex items-center gap-2 text-[10px] text-[var(--text-subtle)]">
                    <span>{roleOf(c)}</span>
                    <span dir="ltr">{showPhone(c.id)}</span>
                  </span>
                </button>
              );
            })
          )}
          {rows && rows.length >= max ? (
            <div className="p-3 text-center">
              <button type="button" className={ghostBtn} onClick={() => setMax((n) => n + LIST_PAGE)}>عرض محادثات أكثر</button>
            </div>
          ) : null}
        </div>
      </section>

      <section aria-label="المحادثة" className={`${cardCls} min-h-0 min-w-0 overflow-hidden flex-col ${selected ? 'flex' : 'hidden md:flex'}`}>
        {selected ? (
          <Chat key={selected} id={selected} target={activeTarget} status={status} statusLoading={statusLoading} canOpenTeachers={canOpenTeachers} notify={notify} go={go} onBack={() => setSelected(null)} />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-xs text-[var(--text-muted)]">
            <MessageCircle className="w-10 h-10 opacity-30" />
            <p>اختر محادثة لعرضها.</p>
          </div>
        )}
      </section>
    </div>
  );
}
