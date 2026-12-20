import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CheckCheck, Inbox, LifeBuoy, ShieldAlert, X } from 'lucide-react';
import { tsToDate } from '../lib/firestoreApi';
import type { AdminPermissions } from '../types/models';
import type { AdminPage } from './pageTypes';
import type { OwnerData } from './useOwnerData';

interface AdminAlertItem {
  id: string;
  kind: 'request' | 'ticket' | 'security';
  title: string;
  detail: string;
  targetPage: AdminPage;
  createdAtMs: number;
  badgeText: string;
  badgeCls: string;
}

export function AdminNotificationsBell({
  uid,
  data,
  isSuperAdmin,
  permissions,
  onNavigate,
}: {
  uid: string;
  data: OwnerData;
  isSuperAdmin: boolean;
  permissions?: AdminPermissions | null;
  onNavigate: (page: AdminPage) => void;
}) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const storageKey = `nexora_admin_notif_read_${uid}`;
  const [lastReadMs, setLastReadMs] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? Number(raw) || 0 : 0;
    } catch {
      return 0;
    }
  });

  const canBilling = isSuperAdmin || Boolean(permissions?.canManageBilling);
  const canSupport = isSuperAdmin || Boolean(permissions?.canManageSupport);
  const canSecurity = isSuperAdmin || Boolean(permissions?.canViewSecurity);

  const items = useMemo<AdminAlertItem[]>(() => {
    const out: AdminAlertItem[] = [];

    if (canBilling) {
      for (const r of data.planRequests) {
        if (r.status !== 'PENDING') continue;
        out.push({
          id: `req_${r.id}`,
          kind: 'request',
          title: `طلب ترقية: ${r.teacherName}`,
          detail: `${r.planName} • ${r.amount} ${r.currency}`,
          targetPage: 'requests',
          createdAtMs: tsToDate(r.createdAt)?.getTime() ?? 0,
          badgeText: 'ترقية',
          badgeCls: 'bg-amber-500/20 text-amber-300',
        });
      }
    }

    if (canSupport) {
      for (const t of data.tickets) {
        if (t.status === 'RESOLVED') continue;
        out.push({
          id: `tkt_${t.id}`,
          kind: 'ticket',
          title: `تذكرة دعم: ${t.subject}`,
          detail: `${t.reporterName} (${t.reporterEmail})`,
          targetPage: 'support',
          createdAtMs: tsToDate(t.createdAt)?.getTime() ?? 0,
          badgeText: t.status === 'OPEN' ? 'جديدة' : 'جارية',
          badgeCls: 'bg-[#06B6D4]/20 text-[#22D3EE]',
        });
      }
    }

    if (canSecurity) {
      for (const l of data.securityLogs) {
        if (l.resolved || (l.severity !== 'CRITICAL' && l.severity !== 'HIGH')) continue;
        out.push({
          id: `sec_${l.id}`,
          kind: 'security',
          title: l.action,
          detail: l.actorEmail || l.details,
          targetPage: 'security',
          createdAtMs: tsToDate(l.createdAt)?.getTime() ?? 0,
          badgeText: l.severity === 'CRITICAL' ? 'حرج' : 'عالي',
          badgeCls: 'bg-red-500/20 text-red-300',
        });
      }
    }

    return out.sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 20);
  }, [canBilling, canSupport, canSecurity, data.planRequests, data.tickets, data.securityLogs]);

  const unreadCount = useMemo(
    () => items.filter((item) => item.createdAtMs === 0 || item.createdAtMs > lastReadMs).length,
    [items, lastReadMs]
  );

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

  const markAllRead = () => {
    const newest = Math.max(Date.now(), ...items.map((i) => i.createdAtMs));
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

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        title="الإشعارات والتنبيهات"
        aria-label="الإشعارات والتنبيهات"
        aria-expanded={open}
        onClick={toggleOpen}
        className="glass-pill-btn w-10 h-10 flex items-center justify-center rounded-full relative cursor-pointer transition"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 ? (
          <span className="absolute -top-0.5 -end-0.5 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="إشعارات لوحة الإدارة"
          className="fixed sm:absolute inset-x-3 sm:inset-x-auto sm:end-0 top-20 sm:top-13 z-50 sm:w-96 max-h-[75dvh] flex flex-col rounded-[26px] glass-strong overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-[var(--glass-border)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[var(--accent)]" />
              <span className="font-bold text-sm text-[var(--text-main)] tabular-nums">الإشعارات ({items.length})</span>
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

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--glass-border)]">
            {items.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <Bell className="w-8 h-8 mx-auto text-[var(--text-subtle)]" />
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  لا توجد إشعارات أو طلبات معلّقة حالياً.
                </p>
              </div>
            ) : (
              items.map((item) => {
                const Icon =
                  item.kind === 'request' ? Inbox : item.kind === 'ticket' ? LifeBuoy : ShieldAlert;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onNavigate(item.targetPage);
                    }}
                    className="w-full p-3.5 text-right flex items-start gap-3 hover:bg-[var(--glass-bg-soft)] transition cursor-pointer"
                  >
                    <Icon className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs text-[var(--text-main)] truncate">{item.title}</span>
                        <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${item.badgeCls}`}>
                          {item.badgeText}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] line-clamp-2">{item.detail}</p>
                      {item.createdAtMs > 0 ? (
                        <div className="text-[10px] text-[var(--text-subtle)] tabular-nums">
                          {new Date(item.createdAtMs).toLocaleString('ar-EG', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      ) : null}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
