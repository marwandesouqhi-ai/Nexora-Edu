import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { Bell, BellRing, CheckCheck, ExternalLink, X } from 'lucide-react';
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
  return new Date(ms).toLocaleString('ar-EG', {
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
  planId,
  onNotifyToast,
}: {
  uid: string;
  role: 'TEACHER' | 'ASSISTANT';
  ownerUid: string;
  planId: string;
  onNotifyToast?: (msg: string) => void;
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
      `plan:${planId || 'starter'}`,
    ];
    return Array.from(new Set(keys));
  }, [role, ownerUid, planId]);

  const { data: messages = [], isFetching } = useQuery<BroadcastMessage[]>({
    queryKey: ['ws-inbox', uid, audienceKeys],
    enabled: Boolean(uid && ownerUid),
    staleTime: 60 * 1000,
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

  useEffect(() => {
    toastCbRef.current = onNotifyToast;
  });

  useEffect(() => {
    return subscribeForegroundPush((p) => {
      void qc.invalidateQueries({ queryKey: ['ws-inbox', uid] });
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
        className="relative min-w-10 min-h-10 flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#243447] text-slate-600 dark:text-slate-300 hover:text-[#10B981] hover:border-[#10B981] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 ? (
          <span className="absolute -top-1 -end-1 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="الإشعارات الواردة من الإدارة"
          className="fixed sm:absolute inset-x-3 sm:inset-x-auto sm:end-0 top-18 sm:top-12 z-50 sm:w-96 max-h-[75dvh] flex flex-col rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] shadow-2xl overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-200 dark:border-[#243447] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#10B981]" />
              <span className="font-black text-sm text-slate-900 dark:text-white">إشعارات الإدارة</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={markAllRead}
                title="تحديد الكل كمقروء"
                aria-label="تحديد الكل كمقروء"
                className="min-w-8 min-h-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-[#10B981] hover:bg-slate-100 dark:hover:bg-[#1B2836] cursor-pointer"
              >
                <CheckCheck className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="إغلاق الإشعارات"
                className="min-w-8 min-h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#1B2836] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {showEnablePushBtn ? (
            <div className="px-4 py-2.5 bg-[#06B6D4]/10 border-b border-[#06B6D4]/20 flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                فعّل إشعارات الخلفية لتصلك الرسائل حتى عند إغلاق الموقع
              </span>
              <button
                type="button"
                disabled={enablingPush}
                onClick={() => void handleEnablePush()}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-[#10B981] hover:bg-[#059669] text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
              >
                {enablingPush ? 'جارٍ التفعيل...' : 'تفعيل'}
              </button>
            </div>
          ) : null}

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-[#243447]">
            {isFetching && messages.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                جارٍ تحميل الإشعارات...
              </div>
            ) : messages.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <Bell className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  لا توجد إشعارات جديدة من إدارة المنصة.
                </p>
              </div>
            ) : (
              messages.map((m) => {
                const href = safeHref(m.url);
                return (
                  <div key={m.id} className="p-4 space-y-1.5 hover:bg-slate-50/70 dark:hover:bg-[#1B2836]/60">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-xs text-slate-900 dark:text-white leading-snug">
                        {m.title}
                      </div>
                      <span className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                        {formatArabicDate(m.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {m.body}
                    </p>
                    {href ? (
                      <a
                        href={href}
                        target={href.startsWith('https://') ? '_blank' : undefined}
                        rel={href.startsWith('https://') ? 'noopener noreferrer' : undefined}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[#10B981] hover:underline pt-0.5"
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
