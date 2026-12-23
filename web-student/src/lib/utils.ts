import QRCode from 'qrcode';
import type { Student } from '../types/models';

export function formatDateDMY(input?: string | Date | null): string {
  if (!input) return '—';
  const d = input instanceof Date ? input : new Date(typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input) ? `${input}T12:00:00` : input);
  if (Number.isNaN(d.getTime())) return String(input);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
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

/** "أ. <name>", unless the name already carries its own title. */
export function withTitle(name?: string | null): string {
  const clean = (name || '').trim();
  return /^(?:[أا]\s*[./]|[دم]\s*[./]|مستر|مس\s|ميس\s|الأستاذ|الاستاذ|سنتر|مركز|(?:mr|mrs|ms|dr)\b)/i.test(clean)
    ? clean
    : `أ. ${clean}`;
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

export const formatCurrency = (n: number) => `${Number(n || 0).toLocaleString('en-US')} ج.م`;

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
/** "2026-12" → "ديسمبر 2026". */
export function formatMonthYearAr(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  return `${MONTHS_AR[Number(m) - 1] ?? m} ${y}`;
}
