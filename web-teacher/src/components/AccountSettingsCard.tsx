import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { doc, getDoc } from 'firebase/firestore';
import { sendPasswordResetEmail } from 'firebase/auth';
import { KeyRound, UserRound } from 'lucide-react';
import { auth, db } from '../lib/firebase';
import type { UserProfile } from '../types/models';
import { userMessage } from '../lib/userMessage';

const row = 'flex items-center justify-between gap-3 py-2 text-xs';

/** "My account": who I am, how to change my password, and how the platform fee works. */
export function AccountSettingsCard({
  profile,
  email,
  showPlatformFee,
  notify,
}: {
  profile: UserProfile;
  email: string;
  showPlatformFee: boolean;
  notify: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);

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

  const resetPassword = async () => {
    if (!email) return;
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, email);
      notify('أرسلنا رابط تغيير كلمة المرور إلى بريدك الإلكتروني');
    } catch (e) {
      notify(userMessage(e, 'تعذر إرسال رابط تغيير كلمة المرور'));
    } finally {
      setBusy(false);
    }
  };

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

      {email ? (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-[var(--text-muted)]">لتغيير كلمة المرور سنرسل لك رابطاً على بريدك.</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void resetPassword()}
            className="min-h-10 px-4 rounded-full glass-pill-btn text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{busy ? 'جارٍ الإرسال...' : 'تغيير كلمة المرور'}</span>
          </button>
        </div>
      ) : null}

      {showPlatformFee ? (
        <div className="rounded-2xl bg-[var(--glass-bg-soft)] p-3.5 text-xs leading-6">
          <div className="font-black mb-1">نسبة المنصة</div>
          {feeQ.isLoading ? (
            <span className="text-[var(--text-muted)]">جارٍ التحميل...</span>
          ) : feeQ.data != null ? (
            <span>
              تحصّل المنصة <b>{feeQ.data} ج.م</b> عن كل طالب مشترك عبر دليل المنصة.
            </span>
          ) : (
            <span className="text-[var(--text-muted)]">تُحدَّد عمولة المنصة من الإدارة عن كل طالب مشترك عبر الدليل.</span>
          )}
        </div>
      ) : null}
    </div>
  );
}
