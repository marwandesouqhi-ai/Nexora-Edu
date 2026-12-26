import type { User } from 'firebase/auth';
import { auth } from './firebase';

/**
 * Re-reads the account from Auth and, once the address is confirmed, refreshes the ID token so Firestore rules and
 * callable functions see email_verified = true. Resolves false while the address is still unconfirmed.
 */
export async function refreshVerifiedState(user: User): Promise<boolean> {
  await user.reload();
  if (!user.emailVerified) return false;
  await user.getIdToken(true);
  return true;
}

/** True when a callable refused the request because the caller has not confirmed their email address yet. */
export function isEmailNotVerifiedError(err: unknown): boolean {
  const e = err as { code?: string; details?: { reason?: string } } | null;
  return Boolean(e && e.code === 'functions/failed-precondition' && e.details?.reason === 'email-not-verified');
}

/**
 * Runs a student action that needs a confirmed address. When the server says it is not confirmed, the account may
 * simply have been verified in another tab (the token in this tab is stale): refresh once and try again.
 */
export async function withVerifiedEmailRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (!isEmailNotVerifiedError(err)) throw err;
    const current = auth.currentUser;
    const nowVerified = current ? await refreshVerifiedState(current).catch(() => false) : false;
    if (!nowVerified) throw err;
    return run();
  }
}
