import { withTitle } from './utils';
import { portalLink } from './portalApi';

/** Arabic WhatsApp templates sent from the teacher / assistant portals via wa.me. */

const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function monthKeyLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Date(y, m - 1, 1).toLocaleDateString('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' });
}

export function dateKeyLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function absenceMessage(p: { studentName: string; dateKey: string; subject?: string | null; teacherName: string; code: string }): string {
  return `السلام عليكم ولي أمر الطالب ${p.studentName}، نحيطكم علماً بغياب الطالب اليوم ${dateKeyLabel(p.dateKey)} في مادة ${p.subject || 'الدرس'} مع ${withTitle(p.teacherName)}. لمتابعة التقرير الكامل: ${portalLink(p.code)}`;
}

export function paymentReceiptMessage(p: { studentName: string; monthKey: string; code: string; amount?: number; receiptNumber?: string | null }): string {
  return `السلام عليكم، تم تسجيل اشتراك شهر ${monthKeyLabel(p.monthKey)} للطالب ${p.studentName} بنجاح${p.amount != null ? ` بقيمة ${fmtNum(p.amount)} ج.م` : ''}${p.receiptNumber ? ` (إيصال رقم ${p.receiptNumber})` : ''}. التفاصيل: ${portalLink(p.code)}`;
}

export function paymentReminderMessage(p: { studentName: string; monthKey: string; amount: number; code: string }): string {
  return `السلام عليكم، تذكير بموعد تجديد اشتراك شهر ${monthKeyLabel(p.monthKey)} للطالب ${p.studentName} بقيمة ${fmtNum(p.amount)} ج.م. التفاصيل: ${portalLink(p.code)}`;
}

export function examMessage(p: { studentName: string; score: number; maxScore: number; examTitle: string; code: string }): string {
  return `السلام عليكم، حصل الطالب ${p.studentName} على ${fmtNum(p.score)}/${fmtNum(p.maxScore)} في امتحان ${p.examTitle}. باقي التفاصيل: ${portalLink(p.code)}`;
}

export type DigestAttendance = 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED' | null;

const DIGEST_ATTENDANCE_LABEL: Record<Exclude<DigestAttendance, null>, string> = {
  PRESENT: 'حاضر ✅',
  LATE: 'حاضر متأخر ⏰',
  ABSENT: 'غائب ❌',
  EXCUSED: 'غياب بعذر',
};

export function digestAttendanceLabel(a: DigestAttendance): string {
  return a ? DIGEST_ATTENDANCE_LABEL[a] : 'لم يُسجَّل بعد';
}

/** Daily parent summary: attendance, exam scores recorded that day, current-month fee status and the portal link. */
export function dailyDigestMessage(p: {
  centerName?: string | null;
  teacherName: string;
  studentName: string;
  dateKey: string;
  attendance: DigestAttendance;
  exams: { title: string; score: number; maxScore: number }[];
  monthKey: string;
  subscription: 'PAID' | 'UNPAID' | null;
  code: string;
}): string {
  const subLabel =
    p.subscription === 'PAID' ? 'مسدّد ✅' : p.subscription === 'UNPAID' ? 'غير مسدّد' : 'غير مسجَّل';
  const lines = [
    `السلام عليكم ولي أمر الطالب ${p.studentName}`,
    `ملخص يوم ${dateKeyLabel(p.dateKey)} — ${p.centerName?.trim() || withTitle(p.teacherName)}`,
    `• الحضور: ${digestAttendanceLabel(p.attendance)}`,
  ];
  if (p.exams.length) {
    lines.push(...p.exams.map((e) => `• ${e.title}: ${fmtNum(e.score)}/${fmtNum(e.maxScore)}`));
  } else {
    lines.push('• الامتحانات: لا توجد درجات اليوم');
  }
  lines.push(`• اشتراك ${monthKeyLabel(p.monthKey)}: ${subLabel}`, `التفاصيل الكاملة: ${portalLink(p.code)}`);
  return lines.join('\n');
}

export function welcomeMessage(p: { studentName: string; teacherName: string; code: string; guardianCode?: string | null; forGuardian: boolean }): string {
  const lines = [
    `أهلاً بك في Nexora EDU مع ${withTitle(p.teacherName)}`,
    `الطالب: ${p.studentName}`,
    `كود الطالب: ${p.code}`,
  ];
  if (p.forGuardian && p.guardianCode) lines.push(`كود ولي الأمر: ${p.guardianCode}`);
  lines.push(
    `رابط المتابعة: ${portalLink(p.code)}`,
    'افتح الرابط واكتب رقم الهاتف المسجّل لدينا لتدخل البوابة (رقم الطالب أو ولي الأمر)، وهتلاقي بطاقة الحضور QR وبياناتك جواها. لا تشارك الأكواد مع أحد.'
  );
  return lines.join('\n');
}