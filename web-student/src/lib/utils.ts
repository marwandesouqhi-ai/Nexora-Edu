import type { Student } from '../types/models';

export function formatDateDMY(input?: string | Date | null): string {
  if (!input) return '—';
  const d = input instanceof Date ? input : new Date(/^\d{4}-\d{2}-\d{2}$/.test(input) ? `${input}T12:00:00Z` : input);
  if (Number.isNaN(d.getTime())) return String(input);
  // the day in Cairo, whatever the time zone of the phone: 26 ديسمبر 2026
  return d.toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' });
}

/** Formats time in Africa/Cairo timezone using Western digits (0-9). */
export function formatCairoTime(input?: string | Date | number | null): string {
  if (input == null || input === '') return '';
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return String(input);
  return d.toLocaleTimeString('ar-EG-u-nu-latn', {
    timeZone: 'Africa/Cairo',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Formats date + time in Africa/Cairo timezone using DD/MM/YYYY and Western digits. */
export function formatCairoDateTime(input?: Date | number | null): string {
  if (input == null) return '';
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  return `${formatDateDMY(d)} · ${formatCairoTime(d)}`;
}

/** Text for comparing and searching: without vowel marks, and one shape for the letters people type in different ways. */
export const foldArabic = (s: string): string =>
  s.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim().toLowerCase();

/** "أ. <name>", unless the name already carries its own title. */
export function withTitle(name?: string | null): string {
  const clean = (name || '').trim();
  return /^(?:[أا]\s*[./]|[دم]\s*[./]|مستر|مس\s|ميس\s|الأستاذ|الاستاذ|سنتر|مركز|(?:mr|mrs|ms|dr)\b)/i.test(clean)
    ? clean
    : `أ. ${clean}`;
}

/** Amounts are shown in one way everywhere: 100 ج.م */
export const currencyLabel = (currency?: string | null) => (!currency || currency === 'EGP' ? 'ج.م' : currency);

export const formatCurrency = (n: number) => `${Number(n || 0).toLocaleString('en-US')} ج.م`;

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
/** "2026-12" → "ديسمبر 2026". */
export function formatMonthYearAr(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  return `${MONTHS_AR[Number(m) - 1] ?? m} ${y}`;
}
