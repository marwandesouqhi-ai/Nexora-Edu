import { UserRound } from 'lucide-react';
import { ChangePasswordCard } from './ChangePasswordCard';
import { PRICE } from './PlatformBillSection';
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
          <span className="text-[var(--text-muted)]">{PRICE} ج.م عن كل طالب نشط في الشهر، وأول 30 يوم مجانًا.</span>
        </div>
      ) : null}
    </div>
  );
}
