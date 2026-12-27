import type { Student } from '../types/models';
import { namesOf } from './groups';
import { localMobile, normalizeArabicName } from './utils';

/**
 * Excel (.xlsx) student import. The file is untrusted input: everything is size-capped and
 * validated here, and firestore.rules re-checks every write on the server.
 */
export interface ImportRow {
  fullName: string;
  gradeLevel: string;
  groupName: string;
  phone: string;
  guardianPhone: string;
  monthlyFee: number;
  notes: string;
}

/**
 * What saving a row will do:
 *   NEW    a new file and a card
 *   GROUP  already here (same name and phone): joins the group, no second file and no second charge
 *   SAME   already in that group: nothing to do
 *   STOPPED  stopped with this teacher: brought back from their own page, not by a file
 *   MAYBE  same name, another phone: the teacher decides
 */
export type ImportKind = 'NEW' | 'GROUP' | 'SAME' | 'STOPPED' | 'MAYBE';
export interface PlannedRow {
  row: ImportRow;
  kind: ImportKind;
  /** The existing record; null when the first file row of this student creates it. */
  existing: Student | null;
  /** The record of an earlier row in the same file. */
  sameAs?: number;
}

const tail = (v?: string | null) => (v ?? '').replace(/\D/g, '').slice(-10);

export function planImport(rows: ImportRow[], roster: Student[]): PlannedRow[] {
  const plan: PlannedRow[] = [];
  const fold = (v: string) => normalizeArabicName(v).toLowerCase();
  for (const row of rows) {
    const name = fold(row.fullName);
    const phones = [tail(row.phone), tail(row.guardianPhone)].filter(Boolean);
    const samePerson = (p: { fullName: string; phone?: string | null; guardianPhone?: string | null }) =>
      fold(p.fullName) === name && phones.some((x) => x === tail(p.phone) || x === tail(p.guardianPhone));
    const existing = roster.find(samePerson) ?? null;
    if (existing) {
      const known = namesOf(existing).includes(row.groupName) || plan.some((p) => p.existing?.id === existing.id && p.row.groupName === row.groupName);
      plan.push({ row, existing, kind: existing.status === 'INACTIVE' ? 'STOPPED' : known ? 'SAME' : 'GROUP' });
      continue;
    }
    const first = plan.findIndex((p) => !p.existing && p.sameAs === undefined && samePerson(p.row));
    if (first >= 0) {
      const known = plan.some((p, i) => (i === first || p.sameAs === first) && p.row.groupName === row.groupName);
      plan.push({ row, existing: null, sameAs: first, kind: known ? 'SAME' : 'GROUP' });
      continue;
    }
    const maybe = roster.find((s) => fold(s.fullName) === name) ?? null;
    const inFile = plan.some((p) => fold(p.row.fullName) === name);
    plan.push({ row, existing: null, kind: maybe || inFile ? 'MAYBE' : 'NEW' });
  }
  return plan;
}

export const IMPORT_MAX_BYTES = 1024 * 1024;
export const IMPORT_MAX_ROWS = 300;
const MAX_UNZIPPED_BYTES = 15 * 1024 * 1024;
const SHEET = 'الطلاب';
const HEADERS = ['اسم الطالب', 'الصف', 'المجموعة', 'هاتف الطالب', 'هاتف ولي الأمر', 'المصروفات الشهرية', 'ملاحظات'];

export async function downloadImportTemplate(): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(SHEET, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  ws.addRow(HEADERS);
  [28, 20, 20, 18, 18, 20, 36].forEach((width, i) => (ws.getColumn(i + 1).width = width));
  // text format keeps the leading zero of phone numbers
  ws.getColumn(4).numFmt = '@';
  ws.getColumn(5).numFmt = '@';
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF10B981' } };
  const help = wb.addWorksheet('تعليمات', { views: [{ rightToLeft: true }] });
  help.getColumn(1).width = 90;
  [
    `اكتب بيانات الطلاب في ورقة "${SHEET}" بداية من الصف الثاني، طالب في كل صف.`,
    'الإلزامي: اسم الطالب، الصف، المجموعة، وهاتف واحد على الأقل (الطالب أو ولي الأمر). باقي الأعمدة اختيارية.',
    `الحد الأقصى ${IMPORT_MAX_ROWS} طالب في الملف، وحجمه لا يزيد عن 1 ميجابايت.`,
    'اكتب قيماً فقط: المعادلات والروابط مرفوضة. لا تغيّر عناوين الأعمدة.',
  ].forEach((line) => help.addRow([line]));
  const blob = new Blob([await wb.xlsx.writeBuffer()], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'Nexora_Edu_students_template.xlsx';
  link.click();
  URL.revokeObjectURL(link.href);
}

/** Reads the zip directory before anything is inflated: rejects non-zips, zip bombs and macros. */
export function inspectZip(buf: ArrayBuffer): void {
  const bad = () => new Error('الملف ليس ملف Excel (.xlsx) سليم.');
  const v = new DataView(buf);
  if (buf.byteLength < 22 || v.getUint32(0, true) !== 0x04034b50) throw bad();
  let end = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw bad();
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  if (count > 200) throw bad();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.byteLength || v.getUint32(at, true) !== 0x02014b50) throw bad();
    total += v.getUint32(at + 24, true);
    const nameLen = v.getUint16(at + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, at + 46, Math.min(nameLen, buf.byteLength - at - 46)));
    if (/vbaProject|\.bin$/i.test(name) && /vba|macro/i.test(name)) throw new Error('الملف يحتوي على ماكرو وتم رفضه.');
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  if (total > MAX_UNZIPPED_BYTES) throw new Error('الملف كبير بشكل غير طبيعي بعد فك الضغط وتم رفضه.');
}

const toLatinDigits = (s: string) =>
  s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0));

/** Plain text of a cell; formulas, hyperlinks, errors and other objects are refused. */
function cellText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  const rich = (value as { richText?: { text: string }[] }).richText;
  if (Array.isArray(rich)) return rich.map((r) => r.text).join('');
  throw new Error('يحتوي على معادلة أو رابط أو تنسيق غير مسموح');
}

function cleanText(raw: unknown, label: string, max: number, required: boolean): string {
  const text = cellText(raw)
    .normalize('NFC')
    // control characters, zero-width and bidi overrides
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) {
    if (required) throw new Error(`${label} مطلوب`);
    return '';
  }
  if (/^[=+\-@]/.test(text) || /[<>]/.test(text)) throw new Error(`${label} يحتوي على رموز غير مسموحة`);
  if (text.length > max) throw new Error(`${label} أطول من ${max} حرف`);
  return text;
}

function cleanPhone(raw: unknown, label: string): string {
  let text = toLatinDigits(cellText(raw)).replace(/[\s().\-\u200E\u200F]/g, '');
  if (!text) return '';
  if (/^1[0125]\d{8}$/.test(text)) text = `0${text}`; // Excel dropped the leading zero
  if (!/^\+?\d{10,15}$/.test(text)) throw new Error(`${label} غير صالح`);
  return localMobile(text);
}

export function parseImportRow(cells: unknown[]): ImportRow {
  const feeText = toLatinDigits(cellText(cells[5])).trim();
  const monthlyFee = feeText ? Number(feeText) : 0;
  if (!Number.isFinite(monthlyFee) || monthlyFee < 0 || monthlyFee > 100000) throw new Error('المصروفات غير صالحة');
  const phone = cleanPhone(cells[3], 'هاتف الطالب');
  const guardianPhone = cleanPhone(cells[4], 'هاتف ولي الأمر');
  if (!phone && !guardianPhone) throw new Error('اكتب هاتف الطالب أو ولي الأمر (واحد على الأقل) عشان يوصله الكود');
  return {
    fullName: cleanText(cells[0], 'اسم الطالب', 100, true),
    gradeLevel: cleanText(cells[1], 'الصف', 60, true),
    groupName: cleanText(cells[2], 'المجموعة', 60, true),
    phone,
    guardianPhone,
    monthlyFee,
    notes: cleanText(cells[6], 'ملاحظات', 300, false),
  };
}

export async function parseImportFile(file: File): Promise<{ rows: ImportRow[]; errors: string[] }> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('ارفع ملف Excel بصيغة .xlsx فقط (حمّل القالب).');
  if (file.size > IMPORT_MAX_BYTES) throw new Error('الملف أكبر من 1 ميجابايت.');
  const buf = await file.arrayBuffer();
  inspectZip(buf);
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet(SHEET);
  if (!ws || HEADERS.some((h, i) => String(ws.getRow(1).getCell(i + 1).value ?? '').trim() !== h)) {
    throw new Error('الملف لا يطابق القالب. حمّل القالب واملأه بدون تغيير العناوين.');
  }
  if (ws.rowCount > IMPORT_MAX_ROWS + 200) throw new Error(`الحد الأقصى ${IMPORT_MAX_ROWS} طالب في الملف.`);
  const rows: ImportRow[] = [];
  const errors: string[] = [];
  for (let n = 2; n <= ws.rowCount; n++) {
    const cells = HEADERS.map((_, i) => ws.getRow(n).getCell(i + 1).value);
    if (cells.every((c) => c == null || String(c).trim() === '')) continue;
    try {
      rows.push(parseImportRow(cells));
    } catch (e) {
      errors.push(`صف ${n}: ${e instanceof Error ? e.message : 'بيانات غير صالحة'}`);
    }
  }
  if (rows.length > IMPORT_MAX_ROWS) throw new Error(`الحد الأقصى ${IMPORT_MAX_ROWS} طالب في الملف.`);
  return { rows, errors };
}
