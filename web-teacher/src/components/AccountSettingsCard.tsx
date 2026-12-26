import { useQuery } from '@tanstack/react-query';
import { doc, getDoc } from 'firebase/firestore';
import { UserRound } from 'lucide-react';
import { db } from '../lib/firebase';
import { ChangePasswordCard } from './ChangePasswordCard';
import type { UserProfile } from '../types/models';

const row = 'flex items-center justify-between gap-3 py-2 text-xs';

/** "My account": who I am, how to change my password, and how the platform fee works. */
export function AccountSettingsCard({
  profile,
  email,
  showPlatformFee,
  notify,
  onShowWelcome,
}: {
  profile: UserProfile;
  email: string;
  showPlatformFee: boolean;
  notify: (msg: string) => void;
  onShowWelcome?: () => void;
}) {
  const feeQ = useQuery({
    queryKey: ['platform-fee'],
    enabled: showPlatformFee,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const snap = await getDoc(doc(db, 'platform_settings', 'marketplace')).catch(() => null);
      const v = Number(snap?.data()?.platformFeePerStudent ?? snap?.data()?.feeAmount);
      return Number.isFinite(v) && v >= 0 ? v : null;
    },
  });

  return (
    <div className="p-5 rounded-[26px] glass-card space-y-3">
      <div className="flex items-center gap-3">
        <span className="w-11 h-11 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)] flex items-center justify-center shrink-0">
          <UserRound className="w-5 h-5" />
        </span>
        <div className="font-black text-sm text-[var(--text-main)]">بياناتي</div>
      </div>

      <div className="divide-y divide-[var(--glass-border)]">
        <div className={row}>
          <span className="text-[var(--text-muted)]">الاسم</span>
          <span dir="auto" className="font-bold">{profile.displayName || '—'}</span>
        </div>
        {profile.subject ? (
          <div className={row}>
            <span className="text-[var(--text-muted)]">المادة</span>
            <span dir="auto" className="font-bold">{profile.subject}</span>
          </div>
        ) : null}
        <div className={row}>
          <span className="text-[var(--text-muted)]">البريد الإلكتروني</span>
          <span dir="ltr" className="font-mono font-bold">{email || '—'}</span>
        </div>
        {profile.phone ? (
          <div className={row}>
            <span className="text-[var(--text-muted)]">الموبايل</span>
            <span dir="ltr" className="font-mono font-bold">{profile.phone}</span>
          </div>
        ) : null}
      </div>

      <ChangePasswordCard onSuccess={(msg) => notify(msg)} />

      {onShowWelcome ? (
        <button type="button" onClick={onShowWelcome} className="min-h-11 px-4 rounded-xl border border-[var(--glass-border)] text-xs font-bold text-[var(--accent)] hover:border-[var(--accent-border)] cursor-pointer">
          عرض الترحيب تاني
        </button>
      ) : null}

      {showPlatformFee ? (
        <div className="rounded-2xl bg-[var(--glass-bg-soft)] p-3.5 text-xs leading-6">
          <div className="font-black mb-1">رسوم المنصة</div>
          {feeQ.isLoading ? (
            <span className="text-[var(--text-muted)]">جارٍ التحميل...</span>
          ) : feeQ.data ? (
            // a directory commission, only while the admin panel sets one
            <span>
              تحصّل المنصة <b>{feeQ.data} ج.م</b> عن كل طالب مشترك عبر دليل المنصة.
            </span>
          ) : (
            <span className="text-[var(--text-muted)]">10 ج.م لكل طالب نشط شهرياً، ومن غير عمولة على طلبات الدليل.</span>
          )}
        </div>
      ) : null}
    </div>
  );
}
