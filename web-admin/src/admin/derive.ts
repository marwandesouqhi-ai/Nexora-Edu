import { tsToDate } from '../lib/firestoreApi';
import type { PlatformPayment, TeacherWorkspace } from '../types/models';

export type PlanTone = 'ok' | 'warn' | 'bad' | 'muted';

export interface PlanState {
  label: string;
  tone: PlanTone;
  daysLeft: number | null;
  expiresAt: Date | null;
}

/** Subscription state of a teacher workspace, derived from its plan period. */
export function planState(ws: TeacherWorkspace): PlanState {
  if (ws.status === 'SUSPENDED') {
    return { label: 'موقوف', tone: 'bad', daysLeft: null, expiresAt: tsToDate(ws.planExpiresAt) };
  }
  const expiresAt = tsToDate(ws.planExpiresAt);
  if (ws.planId && !expiresAt) {
    return { label: 'باقة مجانية', tone: 'muted', daysLeft: null, expiresAt: null };
  }
  if (!ws.planId || !expiresAt) {
    return { label: 'بدون باقة', tone: 'muted', daysLeft: null, expiresAt: null };
  }
  const daysLeft = Math.ceil((expiresAt.getTime() - Date.now()) / 86_400_000);
  if (daysLeft < 0) return { label: 'منتهي', tone: 'bad', daysLeft, expiresAt };
  if (daysLeft <= 14) return { label: 'ينتهي قريباً', tone: 'warn', daysLeft, expiresAt };
  return { label: 'نشط', tone: 'ok', daysLeft, expiresAt };
}

export function monthKeyOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const AR_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export function monthLabel(key: string): string {
  const m = Number(key.split('-')[1]);
  return AR_MONTHS[m - 1] ?? key;
}

export function fmtDate(d: Date | null | undefined): string {
  if (!d) return '—';
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function fmtNum(n: number): string {
  return (Number.isFinite(n) ? n : 0).toLocaleString('ar-EG', { maximumFractionDigits: 0 });
}

export function paymentDate(p: PlatformPayment): Date | null {
  return tsToDate(p.createdAt);
}

export function revenueByMonth(payments: PlatformPayment[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of payments) {
    const d = paymentDate(p);
    if (!d) continue;
    const k = monthKeyOf(d);
    out[k] = (out[k] || 0) + (p.amount || 0);
  }
  return out;
}

export function lastKeys(n: number): string[] {
  const out: string[] = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    out.push(monthKeyOf(new Date(now.getFullYear(), now.getMonth() - i, 1)));
  }
  return out;
}
