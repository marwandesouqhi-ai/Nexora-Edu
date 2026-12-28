import { httpsCallable } from 'firebase/functions';
import { auth, functions, PORTAL } from './firebase';
import type { SecurityLogEventType, SecurityLogPortal, SecurityLogSeverity } from '../types/models';

export interface LogSecurityEventInput {
  eventType: SecurityLogEventType;
  severity: SecurityLogSeverity;
  portal?: SecurityLogPortal;
  actorEmail?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  targetResource?: string | null;
  action: string;
  details: string;
  errorCode?: string | null;
  path?: string | null;
}

const recentTimestamps: number[] = [];
const recentDedupe = new Map<string, number>();

function trimOrNull(value: string | null | undefined, max: number): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function shouldThrottle(dedupeKey: string): boolean {
  const now = Date.now();
  while (recentTimestamps.length > 0 && now - recentTimestamps[0] > 60_000) {
    recentTimestamps.shift();
  }
  if (recentTimestamps.length >= 15) return true;

  const lastSame = recentDedupe.get(dedupeKey);
  if (lastSame && now - lastSame < 10_000) return true;

  recentTimestamps.push(now);
  recentDedupe.set(dedupeKey, now);
  return false;
}

/**
 * Reports a security event to the server, which stores it.
 * Never throws so security logging cannot break user-facing flows.
 */
export async function logSecurityEvent(input: LogSecurityEventInput): Promise<void> {
  try {
    const action = (input.action || 'عملية غير مصرح بها').trim().slice(0, 120) || 'عملية غير مصرح بها';
    const details = (input.details || action).trim().slice(0, 600) || action;
    const dedupeKey = `${input.eventType}|${action}|${input.targetResource ?? ''}`;
    if (shouldThrottle(dedupeKey)) return;

    const currentUser = auth.currentUser;
    if (!currentUser) return;
    // the server adds who this is, decides how serious it is and stores the entry (functions/securityEvents.js)
    const sent = httpsCallable(functions, 'reportSecurityEvent')({
      eventType: input.eventType,
      portal: input.portal ?? PORTAL,
      targetResource: trimOrNull(input.targetResource, 120),
      action,
      details,
      errorCode: trimOrNull(input.errorCode, 80),
      path: trimOrNull(input.path !== undefined ? input.path : window.location.pathname, 160),
      userAgent: trimOrNull(navigator.userAgent, 200),
    });
    // some callers sign out after this: give it time to leave, but never hold the screen
    await Promise.race([sent, new Promise((done) => setTimeout(done, 3000))]);
  } catch {
    /* silent */
  }
}
