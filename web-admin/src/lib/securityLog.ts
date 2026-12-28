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

const SENSITIVE_RESOURCES = new Set([
  'users',
  'teacher_workspaces',
  'staff_access',
  'assistant_codes',
  'platform_plans',
  'platform_ads',
  'platform_payments',
  'platform_settings',
  'security_logs',
]);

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
    if (!currentUser) {
      // a failed sign-in has no account to write with: the server words and stores the entry (functions/authFailures.js)
      if (input.eventType === 'LOGIN_FAILED' || input.eventType === 'LOGIN_RATE_LIMITED') {
        await httpsCallable(functions, 'reportLoginFailure')({
          portal: PORTAL === 'admin' ? 'admin' : 'teacher',
          email: trimOrNull(input.actorEmail, 120),
          code: input.errorCode ?? null,
        });
      }
      return;
    }
    // the server adds who this is, decides how serious it is and stores the entry (functions/securityEvents.js)
    const sent = httpsCallable(functions, 'reportSecurityEvent')({
      eventType: input.eventType,
      portal: input.portal ?? (PORTAL === 'admin' ? 'admin' : 'teacher'),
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

export interface AuditContext {
  action: string;
  targetResource: string;
  actorRole?: string;
  extraDetails?: string;
}

/** Classifies Firestore failures (detecting permission-denied / privilege escalation) and logs them. */
export function logFirestoreFailure(err: unknown, ctx: AuditContext): void {
  const code = (err as { code?: string } | null)?.code ?? null;
  const msg = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const isDenied = code === 'permission-denied';
  const isSensitive = SENSITIVE_RESOURCES.has(ctx.targetResource);

  const eventType: SecurityLogEventType = isDenied
    ? isSensitive
      ? 'PRIVILEGE_ESCALATION_ATTEMPT'
      : 'PERMISSION_DENIED'
    : 'OPERATION_FAILED';

  // A denied *read* is usually a stale/over-broad query, not an attack: keep it low so real alerts stand out.
  const isRead = ctx.action.includes('قراءة') || ctx.action.includes('جلب') || ctx.action.includes('تحميل');
  const severity: SecurityLogSeverity = isDenied
    ? isRead
      ? 'LOW'
      : isSensitive
        ? 'CRITICAL'
        : 'HIGH'
    : 'MEDIUM';
  const detailsParts = [
    ctx.extraDetails ? ctx.extraDetails : null,
    `المورد: ${ctx.targetResource}`,
    `الخطأ: ${msg}`,
  ].filter(Boolean);

  void logSecurityEvent({
    eventType,
    severity,
    targetResource: ctx.targetResource,
    actorRole: ctx.actorRole ?? null,
    action: ctx.action,
    details: detailsParts.join(' — '),
    errorCode: code,
  });
}

/** Runs an async Firestore operation and logs any failure/permission error before rethrowing. */
export async function withAudit<T>(ctx: AuditContext, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    logFirestoreFailure(err, ctx);
    throw err;
  }
}
