import { parseCardId } from './studentCard';
import type { Student } from '../types/models';

export function todayDateKey(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function currentMonthKey(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}`;
}

export function formatCurrency(amount: number, currency = 'ج.م'): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return `${num.toLocaleString('ar-EG-u-nu-latn', { maximumFractionDigits: 0 })} ${currency}`;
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
    return cardId ? { studentId: null, teacherId: null, studentUid: null, joinCode: '', cardId } : null;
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

/** The calendar day in Cairo, `YYYY-MM-DD`, whatever the clock of this device says. */
export const cairoDateKey = (d: Date = new Date()): string => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

/** The instant a Cairo day reaches `time` (HH:MM:SS). Egypt is UTC+2 in winter and UTC+3 in summer. */
export function cairoInstant(dateKey: string, time = '00:00:00'): Date {
  const summer = new Date(`${dateKey}T${time}+03:00`);
  const local = summer.toLocaleString('sv-SE', { timeZone: 'Africa/Cairo' });
  return local === `${dateKey} ${time}` ? summer : new Date(`${dateKey}T${time}+02:00`);
}
