import QRCode from 'qrcode';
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

/** Uniform Western Arabic digits (0-9) for SaaS/financial clarity across the entire app. */
export function formatNumber(value: number, maxFractionDigits = 0): string {
  const num = Number.isFinite(value) ? value : 0;
  return num.toLocaleString('en-US', { maximumFractionDigits: maxFractionDigits });
}

export function formatCurrency(amount: number, currency = 'ج.م'): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const label = currency === 'EGP' ? 'ج.م' : currency;
  return `${num.toLocaleString('en-US', { maximumFractionDigits: 0 })} ${label}`;
}

export function formatDateDMY(input?: string | Date | null): string {
  if (!input) return '—';
  const d = input instanceof Date ? input : new Date(typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input) ? `${input}T12:00:00` : input);
  if (Number.isNaN(d.getTime())) return String(input);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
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

/**
 * Internal ids only: a phone camera learns nothing usable, and only a signed-in workspace can resolve them.
 *
 * v2 carries just the student's account id, so one card works with every teacher the student studies with:
 * each teacher looks the student up inside their own workspace. A student with no account yet has no such id
 * and gets the per-teacher v1 payload (record id + teacher id), which only opens in that teacher's workspace.
 */
export function buildStudentQrPayload(
  student: Pick<Student, 'id' | 'teacherId'> & { studentUid?: string | null }
): string {
  const uid = student.studentUid?.trim();
  if (uid) return `FASLY_QR|v2|uid=${uid}`;
  return `FASLY_QR|v1|sid=${student.id}|tid=${student.teacherId}`;
}

export interface ParsedFaslyQr {
  /** v1 only: the student's record id in one specific teacher's workspace. */
  studentId: string | null;
  /** v1 only: that teacher. null for v2, which is valid in any workspace the student belongs to. */
  teacherId: string | null;
  studentUid: string | null;
  joinCode: string;
}

export function parseFaslyQrPayload(raw: string): ParsedFaslyQr | null {
  const trimmed = raw.trim();
  const version = trimmed.startsWith('FASLY_QR|v2|') ? 2 : trimmed.startsWith('FASLY_QR|v1|') ? 1 : 0;
  if (!version) return null;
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

/** What the card needs. It never shows teacher, subject, group or join code: those belong to one teacher only. */
export type StudentCardData = Pick<Student, 'id' | 'teacherId' | 'joinCode' | 'fullName' | 'gradeLevel'> & {
  studentUid?: string | null;
};

/** The printable / downloadable student card, as a PNG data URL. */
export interface CardBrand {
  centerName?: string | null;
  logoDataUrl?: string | null;
}

export async function renderStudentCardPng(student: StudentCardData, brand?: CardBrand | null): Promise<string> {
  // The logo is optional: a broken data URL must never block the card.
  let logoImg: HTMLImageElement | null = null;
  if (brand?.logoDataUrl && /^data:image\/(webp|jpeg|png);base64,/.test(brand.logoDataUrl)) {
    const l = new Image();
    logoImg = await new Promise<HTMLImageElement | null>((resolve) => {
      l.onload = () => resolve(l);
      l.onerror = () => resolve(null);
      l.src = brand.logoDataUrl as string;
    });
  }
  const qrDataUrl = await QRCode.toDataURL(buildStudentQrPayload(student), {
    width: 560,
    margin: 1,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });
  await document.fonts?.ready;
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('qr'));
    img.src = qrDataUrl;
  });

  const W = 720;
  const H = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  const box = (x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  };
  const text = (value: string, y: number, size: number, color: string, weight = 700) => {
    ctx.fillStyle = color;
    ctx.font = `${weight} ${size}px Cairo, sans-serif`;
    ctx.fillText(value, W / 2, y, W - 100);
  };

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  box(0, 0, W, H, 0, '#F1F5F9');
  box(24, 24, W - 48, H - 48, 40, '#FFFFFF');
  const grad = ctx.createLinearGradient(24, 24, W - 24, 250);
  grad.addColorStop(0, '#10B981');
  grad.addColorStop(1, '#06B6D4');
  box(24, 24, W - 48, 230, 40, grad);
  // No teacher or subject on the card: one student can be with several teachers and uses the same card for all.
  if (logoImg) {
    const s = 84;
    const k = Math.min(s / logoImg.width, s / logoImg.height);
    ctx.save();
    box(W - 24 - 20 - s, 44, s, s, 18, '#FFFFFF');
    ctx.drawImage(logoImg, W - 24 - 20 - s + (s - logoImg.width * k) / 2, 44 + (s - logoImg.height * k) / 2, logoImg.width * k, logoImg.height * k);
    ctx.restore();
  }
  const title = brand?.centerName?.trim();
  text(title || 'NexoraEDU', 128, title && title.length > 18 ? 42 : 54, '#FFFFFF', 900);
  text('بطاقة حضور الطالب', 190, 28, '#ECFDF5');

  text(student.fullName, 335, 44, '#0F172A', 900);
  if (student.gradeLevel) text(student.gradeLevel, 388, 27, '#059669');

  box(130, 425, 460, 460, 28, '#10B981');
  box(136, 431, 448, 448, 24, '#FFFFFF');
  ctx.drawImage(img, 160, 455, 400, 400);

  text('اعرض الرمز للمدرس أو المساعد في الحصة', 965, 26, '#64748B');
  return canvas.toDataURL('image/png');
}

export async function downloadStudentQrCardPng(student: StudentCardData, brand?: CardBrand | null): Promise<void> {
  const link = document.createElement('a');
  link.download = `NexoraEDU_QR_${student.joinCode}.png`;
  link.href = await renderStudentCardPng(student, brand);
  link.click();
}
