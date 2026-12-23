
export type PlanTone = 'ok' | 'warn' | 'bad' | 'muted';

/** Seeded demo/pilot workspaces: flagged by the seed scripts, or named with the «تجريبي» tag. */
export function isDemoWorkspace(w: { isDemo?: boolean; teacherName?: string }): boolean {
  return w.isDemo === true || Boolean(w.teacherName?.includes('تجريبي'));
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
  return d.toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function fmtNum(n: number): string {
  return (Number.isFinite(n) ? n : 0).toLocaleString('ar-EG-u-nu-latn', { maximumFractionDigits: 0 });
}

export function lastKeys(n: number): string[] {
  const out: string[] = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    out.push(monthKeyOf(new Date(now.getFullYear(), now.getMonth() - i, 1)));
  }
  return out;
}
