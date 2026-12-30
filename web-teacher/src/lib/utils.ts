import { parseCardId } from './studentCard';
import type { Student } from '../types/models';

export function todayDateKey(): string {
  // the server counts Cairo days, whatever the clock of this device says
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
}

export function currentMonthKey(): string {
  return todayDateKey().slice(0, 7);
}

export function formatCurrency(amount: number, currency = 'ج.م'): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const label = currency === 'EGP' ? 'ج.م' : currency;
  return `${num.toLocaleString('en-US', { maximumFractionDigits: 0 })} ${label}`;
}

export function formatDateDMY(input?: string | Date | null): string {
  if (!input) return '—';
  const d = input instanceof Date ? input : new Date(/^\d{4}-\d{2}-\d{2}$/.test(input) ? `${input}T12:00:00Z` : input);
  if (Number.isNaN(d.getTime())) return String(input);
  // the day in Cairo, whatever the time zone of the phone: 26 ديسمبر 2026
  return d.toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' });
}

const AR_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export function formatMonthYearAr(monthKey?: string | null): string {
  if (!monthKey) return '';
  const m = String(monthKey).match(/^(\d{4})-(\d{2})$/);
  if (!m) return String(monthKey);
  const idx = Number(m[2]) - 1;
  if (idx < 0 || idx > 11) return String(monthKey);
  return `${AR_MONTHS[idx]} ${m[1]}`;
}

export function normalizeArabicName(input: string): string {
  return input
    .trim()
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip tashkeel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

/** "أ. <name>", unless the name already carries its own title. */
export function withTitle(name?: string | null): string {
  const clean = (name || '').trim();
  return /^(?:[أا]\s*[./]|[دم]\s*[./]|مستر|مس\s|ميس\s|الأستاذ|الاستاذ|سنتر|مركز|(?:mr|mrs|ms|dr)\b)/i.test(clean)
    ? clean
    : `أ. ${clean}`;
}

export function generateCode(prefix: 'TCH' | 'AST' | 'STU' | 'PAR'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  // 32 symbols, so a byte maps onto them without bias
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const out = Array.from(bytes, (b) => chars[b % chars.length]).join('');
  return `${prefix}-${out}`;
}

export interface ParsedFaslyQr {
  /** v1 only: the student's record id in one specific teacher's workspace. */
  studentId: string | null;
  /** v1 only: that teacher. null for v2, which is valid in any workspace the student belongs to. */
  teacherId: string | null;
  studentUid: string | null;
  joinCode: string;
  /** The permanent card number (lib/studentCard.ts), on every card printed since 2026-12. */
  cardId?: string | null;
}

export function parseFaslyQrPayload(raw: string): ParsedFaslyQr | null {
  const trimmed = raw.trim();
  const version = trimmed.startsWith('FASLY_QR|v2|') ? 2 : trimmed.startsWith('FASLY_QR|v1|') ? 1 : 0;
  if (!version) {
    const cardId = parseCardId(trimmed);
    if (cardId) return { studentId: null, teacherId: null, studentUid: null, joinCode: '', cardId };
    // the code printed under the student's name (STU-…) typed by hand when the camera is not available
    const code = trimmed.toUpperCase().replace(/\s+/g, '');
    if (/^STU-[A-Z0-9]{6,16}$/.test(code)) {
      return { studentId: null, teacherId: null, studentUid: null, joinCode: code, cardId: null };
    }
    return null;
  }
  const parts = trimmed.split('|').slice(2);
  const map: Record<string, string> = {};
  for (const p of parts) {
    const eqIdx = p.indexOf('=');
    if (eqIdx > 0) {
      map[p.slice(0, eqIdx)] = p.slice(eqIdx + 1);
    }
  }
  const uid = map.uid && map.uid !== 'PENDING' ? map.uid : null;
  if (version === 2) {
    if (!uid) return null;
    return { studentId: null, teacherId: null, studentUid: uid, joinCode: '' };
  }
  if (!map.sid || !map.tid) return null;
  return {
    studentId: map.sid,
    teacherId: map.tid,
    studentUid: uid,
    joinCode: map.code || '',
  };
}

/** An Egyptian mobile written with the country code (+20, 0020 or 20) as 01xxxxxxxxx; anything else stays as it is. */
export const localMobile = (v: string) => v.replace(/^\s*(?:\+|00)?20[\s-]*(?=1[0125](?:[\s-]*\d){8}\s*$)/, '0');

export function openWhatsApp(phone: string | null | undefined, message: string): void {
  let digits = (phone || '')
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^01\d{9}$/.test(digits)) digits = `2${digits}`;
  else if (/^1[0125]\d{8}$/.test(digits)) digits = `20${digits}`;
  // no phone on file: WhatsApp lets the teacher pick the contact
  if ((phone || '').trim() && digits.length < 11) {
    window.alert('رقم الهاتف غير صالح');
    return;
  }
  window.open(`https://wa.me/${digits}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
}

export function safeHttpsUrl(raw: string | null | undefined): string | null {
  try {
    const u = new URL((raw || '').trim());
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Prevents Excel/CSV formula injection when cells start with =, +, -, @, tab, or CR. */
export function sanitizeSpreadsheetCell(value: string | number | null | undefined): string | number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const str = String(value ?? '');
  if (/^[\t\r\n ]*[=+\-@]/.test(str)) return `'${str}`;
  return str;
}

const escapeHtml = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/**
 * Prints a data table (not the on-screen page). Renders an RTL report in a hidden iframe and opens
 * the print dialog, so the PDF/printout holds every row regardless of scrolling or layout.
 */
export function printTable(title: string, headers: string[], rows: (string | number)[][], subtitle = ''): void {
  const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif; color: #0f172a; margin: 0; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  p { margin: 0 0 12px; color: #475569; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: right; }
  th { background: #10B981; color: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  tr { page-break-inside: avoid; }
  thead { display: table-header-group; }
  tbody tr:nth-child(even) td { background: #f1f5f9; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
</style></head><body>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(subtitle)}${subtitle ? ' — ' : ''}عدد الصفوف: ${rows.length}</p>
<table><thead><tr><th>#</th>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
<tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>
</body></html>`;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const doc = frame.contentWindow?.document;
  if (!doc || !frame.contentWindow) {
    frame.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  const win = frame.contentWindow;
  const cleanup = () => window.setTimeout(() => frame.remove(), 1000);
  win.addEventListener('afterprint', cleanup);
  window.setTimeout(() => {
    win.focus();
    win.print();
    // Safari does not always fire afterprint; remove the frame later regardless
    window.setTimeout(() => frame.remove(), 60_000);
  }, 250);
}

export async function exportXlsx(
  filename: string,
  headers: string[],
  rows: (string | number)[][],
  sheetName = 'Sheet1'
): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName.slice(0, 31), { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  ws.addRow(headers.map(sanitizeSpreadsheetCell));
  rows.forEach((r) => ws.addRow(r.map(sanitizeSpreadsheetCell)));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF10B981' } };
  head.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.columns.forEach((col, i) => {
    const longest = Math.max(
      String(headers[i] ?? '').length,
      ...rows.map((r) => String(r[i] ?? '').length)
    );
    col.width = Math.min(Math.max(longest + 4, 12), 50);
  });
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}



/** Every parent account linked to a student. */
export function guardianUidsOf(s: { guardianUid?: string | null; guardianUids?: string[] }): string[] {
  return Array.from(new Set([...(s.guardianUids ?? []), s.guardianUid].filter((u): u is string => Boolean(u))));
}

/** Common spelling slip in subject names: الانجليزية -> الإنجليزية. Same rule as web-student/seo/public-text.mjs. */
export const tidyArabic = (value: string): string => value.replace(/انجليزي/g, 'إنجليزي').replace(/\s+/g, ' ').trim();
