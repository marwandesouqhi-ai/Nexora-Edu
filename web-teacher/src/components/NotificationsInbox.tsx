import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { Bell, BellRing, CheckCheck, Download, ExternalLink, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { hasVapidKey, registerPushToken, subscribeForegroundPush } from '../lib/pushNotifications';
import type { BroadcastMessage } from '../types/models';

function tsMillis(v: unknown): number {
  if (!v) return 0;
  if (typeof (v as { toMillis?: () => number }).toMillis === 'function') {
    return (v as { toMillis: () => number }).toMillis();
  }
  if (typeof (v as { toDate?: () => Date }).toDate === 'function') {
    return (v as { toDate: () => Date }).toDate().getTime();
  }
  return 0;
}

function safeHref(raw?: string | null): string | null {
  const v = (raw ?? '').trim();
  if (!v) return null;
  if (v.startsWith('/') && !v.startsWith('//')) return v;
  return /^https:\/\/[^\s]+$/.test(v) ? v : null;
}

function formatArabicDate(v: unknown): string {
  const ms = tsMillis(v);
  if (!ms) return 'الآن';
  return new Date(ms).toLocaleString('ar-EG-u-nu-latn', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function NotificationsInbox({
  uid,
  role,
  ownerUid,
  canReviewPayments,
  onNotifyToast,
  onOpenInstallGuide,
}: {
  uid: string;
  role: 'TEACHER' | 'ASSISTANT';
  ownerUid: string;
  canReviewPayments: boolean;
  onNotifyToast?: (msg: string) => void;
  onOpenInstallGuide?: () => void;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [perm, setPerm] = useState<NotificationPermission>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'denied'
  );
  const [enablingPush, setEnablingPush] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const toastCbRef = useRef(onNotifyToast);

  const storageKey = `nexora_inbox_last_read_${uid}`;
  const [lastReadMs, setLastReadMs] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? Number(raw) || 0 : 0;
    } catch {
      return 0;
    }
  });

  const audienceKeys = useMemo(() => {
    const keys = [
      'all',
      role === 'ASSISTANT' ? 'assistants' : 'teachers',
      `teacher:${ownerUid}`,
    ];
    return Array.from(new Set(keys));
  }, [role, ownerUid]);

  const { data: broadcasts = [], isFetching } = useQuery<BroadcastMessage[]>({
    queryKey: ['ws-inbox', uid, audienceKeys],
    enabled: Boolean(uid && ownerUid),
    // a foreground push invalidates it, so polling-like short staleness only costs reads
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const col = collection(db, 'broadcast_messages');
      try {
        const snap = await getDocs(
          query(
            col,
            where('audienceKeys', 'array-contains-any', audienceKeys),
            orderBy('createdAt', 'desc'),
            limit(20)
          )
        );
        return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BroadcastMessage, 'id'>) }));
      } catch {
        // Fallback if composite index is still building
        const snap = await getDocs(
          query(col, where('audienceKeys', 'array-contains-any', audienceKeys), limit(20))
        );
        return snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<BroadcastMessage, 'id'>) }))
          .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
      }
    },
  });

  // Receipts to review and the platform's bill (functions/staffNotifications.js)
  const { data: notes = [] } = useQuery<BroadcastMessage[]>({
    queryKey: ['ws-inbox', uid, 'notes', ownerUid],
    enabled: Boolean(uid && ownerUid && canReviewPayments),
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const snap = await getDocs(
        query(
          collection(db, 'staff_notifications'),
          where('teacherId', '==', ownerUid),
          ...(role === 'ASSISTANT' ? [where('audience', '==', 'REVIEWERS')] : []),
          orderBy('createdAt', 'desc'),
          limit(15)
        )
      );
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BroadcastMessage, 'id'>) }));
    },
  });
  const messages = useMemo(() => [...notes, ...broadcasts].sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt)), [notes, broadcasts]);

  useEffect(() => {
    toastCbRef.current = onNotifyToast;
  });

  useEffect(() => {
    return subscribeForegroundPush((p) => {
      for (const key of [['ws-inbox', uid], ['ws-receipts'], ['ws-receipts-count']]) void qc.invalidateQueries({ queryKey: key });
      toastCbRef.current?.(`${p.title}${p.body ? `: ${p.body}` : ''}`);
    });
  }, [uid, qc]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const unreadCount = useMemo(
    () => messages.filter((m) => tsMillis(m.createdAt) > lastReadMs).length,
    [messages, lastReadMs]
  );

  const markAllRead = () => {
    const newest = Math.max(Date.now(), ...messages.map((m) => tsMillis(m.createdAt)));
    setLastReadMs(newest);
    try {
      localStorage.setItem(storageKey, String(newest));
    } catch {
      /* ignore */
    }
  };

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next) markAllRead();
  };

  const handleEnablePush = async () => {
    if (!('Notification' in window)) return;
    setEnablingPush(true);
    try {
      const result = await Notification.requestPermission();
      setPerm(result);
      if (result === 'granted') {
        const res = await registerPushToken({ uid, role, ownerUid });
        onNotifyToast?.(
          res.ok
            ? 'تم تفعيل إشعارات الخلفية بنجاح!'
            : 'تم منح إذن الإشعارات، سيتم تفعيل الجهاز عند توفر مفتاح Web Push.'
        );
      } else if (result === 'denied') {
        onNotifyToast?.('تم حظر الإشعارات من المتصفح — يمكنك تفعيلها من إعدادات الموقع.');
      }
    } finally {
      setEnablingPush(false);
    }
  };

  const showEnablePushBtn =
    typeof window !== 'undefined' && 'Notification' in window && perm !== 'granted' && hasVapidKey();

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={toggleOpen}
        title="صندوق الإشعارات والرسائل"
        aria-label="صندوق الإشعارات والرسائل"
        aria-expanded={open}
        className="relative glass-pill-btn w-10 h-10 flex items-center justify-center rounded-full transition cursor-pointer"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 ? (
          <span className="absolute -top-0.5 -end-0.5 min-w-4 h-4 px-1 rounded-full accent-btn text-[10px] font-bold flex items-center justify-center tabular-nums">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="الإشعارات"
          className="fixed sm:absolute inset-x-3 sm:inset-x-auto sm:end-0 top-20 sm:top-13 z-50 sm:w-96 max-h-[75dvh] flex flex-col rounded-[26px] bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-2xl border border-slate-200 dark:border-[#1F2937] shadow-2xl overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-[var(--glass-border)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[var(--accent)]" />
              <span className="font-bold text-sm text-[var(--text-main)]">الإشعارات</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={markAllRead}
                title="تحديد الكل كمقروء"
                aria-label="تحديد الكل كمقروء"
                className="min-w-8 min-h-8 flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
              >
                <CheckCheck className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="إغلاق الإشعارات"
                className="min-w-8 min-h-8 flex items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--accent-soft)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {(showEnablePushBtn || onOpenInstallGuide) ? (
            <div className="px-4 py-3 bg-[var(--accent-soft)] border-b border-[var(--glass-border)] space-y-2">
              {showEnablePushBtn ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[var(--text-main)]">
                    فعّل إشعارات الخلفية لتصلك التنبيهات فوراً
                  </span>
                  <button
                    type="button"
                    disabled={enablingPush}
                    onClick={() => void handleEnablePush()}
                    className="shrink-0 px-3 py-1.5 rounded-full accent-btn text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                  >
                    {enablingPush ? 'جارٍ التفعيل...' : 'تفعيل'}
                  </button>
                </div>
              ) : null}
              {onOpenInstallGuide ? (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenInstallGuide();
                  }}
                  className="w-full py-2 px-3 rounded-full glass-pill-btn text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>تثبيت التطبيق وإعدادات الإشعارات</span>
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--glass-border)]">
            {isFetching && messages.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                جارٍ تحميل الإشعارات...
              </div>
            ) : messages.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <Bell className="w-8 h-8 mx-auto text-[var(--text-subtle)]" />
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  لا توجد إشعارات جديدة.
                </p>
              </div>
            ) : (
              messages.map((m) => {
                const href = safeHref(m.url);
                return (
                  <div key={m.id} className="p-4 space-y-1.5 hover:bg-[var(--glass-bg-soft)] transition">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-xs text-[var(--text-main)] leading-snug">
                        {m.title}
                      </div>
                      <span className="shrink-0 text-[10px] text-[var(--text-subtle)] tabular-nums">
                        {formatArabicDate(m.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed whitespace-pre-line">
                      {m.body}
                    </p>
                    {href ? (
                      <a
                        href={href}
                        target={href.startsWith('https://') ? '_blank' : undefined}
                        rel={href.startsWith('https://') ? 'noopener noreferrer' : undefined}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--accent)] hover:underline pt-0.5"
                      >
                        <span>فتح الرابط</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
