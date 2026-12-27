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

export function paymentReceiptMessage(p: { studentName: string; monthKey: string; code: string }): string {
  return `السلام عليكم، تم تسجيل اشتراك شهر ${monthKeyLabel(p.monthKey)} للطالب ${p.studentName} بنجاح. التفاصيل: ${portalLink(p.code)}`;
}

export function paymentReminderMessage(p: { studentName: string; monthKey: string; amount: number; code: string }): string {
  return `السلام عليكم، تذكير بموعد تجديد اشتراك شهر ${monthKeyLabel(p.monthKey)} للطالب ${p.studentName} بقيمة ${fmtNum(p.amount)} ج.م. التفاصيل: ${portalLink(p.code)}`;
}

export function examMessage(p: { studentName: string; score: number; maxScore: number; examTitle: string; code: string }): string {
  return `السلام عليكم، حصل الطالب ${p.studentName} على ${fmtNum(p.score)}/${fmtNum(p.maxScore)} في امتحان ${p.examTitle}. باقي التفاصيل: ${portalLink(p.code)}`;
}

export function welcomeMessage(p: { studentName: string; teacherName: string; code: string; guardianCode?: string | null; forGuardian: boolean }): string {
  const lines = [
    `أهلاً بك في Nexora Edu مع ${withTitle(p.teacherName)}`,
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