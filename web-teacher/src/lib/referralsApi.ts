import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

const REF_STORAGE_KEY = 'nexora_teacher_ref_code';

export interface ReferralSummary {
  referralCode: string;
  shareUrl: string;
  referredCount: number;
  freeStudentCredits: number;
  creditsPerReferral: number;
}

export function captureReferralFromUrl(): string | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('ref')?.trim().toUpperCase();
    if (raw && /^REF-[A-Z0-9]{4,12}$/.test(raw)) {
      sessionStorage.setItem(REF_STORAGE_KEY, raw);
      return raw;
    }
    const stored = sessionStorage.getItem(REF_STORAGE_KEY);
    return stored && /^REF-[A-Z0-9]{4,12}$/.test(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function clearStoredReferral(): void {
  try {
    sessionStorage.removeItem(REF_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function fetchMyReferralSummary(): Promise<ReferralSummary> {
  const fn = httpsCallable<Record<string, never>, ReferralSummary>(functions, 'getMyReferralSummary');
  return (await fn({})).data;
}

export async function claimReferralCode(referralCode: string): Promise<{ ok: boolean; alreadyClaimed?: boolean; creditsAwarded: number }> {
  const fn = httpsCallable<{ referralCode: string }, { ok: boolean; alreadyClaimed?: boolean; creditsAwarded: number }>(
    functions,
    'claimTeacherReferral'
  );
  const res = (await fn({ referralCode })).data;
  clearStoredReferral();
  return res;
}
