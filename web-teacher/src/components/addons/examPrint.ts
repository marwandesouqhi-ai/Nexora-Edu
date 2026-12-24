import type { GeneratedExam, QuestionItem } from '../../types/models';

export const escapeExamHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const isStorageImage = (u?: string | null): u is string =>
  typeof u === 'string' && /^https:\/\/firebasestorage\.googleapis\.com\/[A-Za-z0-9_./?=&%-]+$/.test(u);
export const isSafeLogoDataUrl = (u?: string | null): u is string =>
  typeof u === 'string' && /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(u);

const LETTERS =['أ', 'ب', 'ج', 'د', 'هـ', 'و'];

/** Opens a clean RTL print window (student copy, or answer key with explanations). */
export function printExam(p: {
  exam: GeneratedExam;
  questions: QuestionItem[];
  withAnswers: boolean;
  teacherName: string;
  centerName?: string | null;
  centerLogo?: string | null;
}): void {
  const { exam, questions, withAnswers } = p;
  const logo =
    isSafeLogoDataUrl(p.centerLogo)
      ? `<img src="${escapeExamHtml(p.centerLogo)}" alt="" style="height:56px;object-fit:contain" />`
      : '';
  const body = questions
    .map((q, i) => {
      let opts = '';
      if (q.type === 'mcq') {
        opts = `<ol style="list-style:none;padding:0;margin:6px 0">${(q.options ?? [])
          .map((o, k) => {
            const ok = withAnswers && o === q.correctAnswer;
            return `<li style="margin:3px 0;${ok ? 'font-weight:800;color:#047857' : ''}">${LETTERS[k] ?? k + 1}) ${escapeExamHtml(o)}${ok ? ' ✓' : ''}</li>`;
          })
          .join('')}</ol>`;
      } else if (q.type === 'tf') {
        opts = '<div style="margin:6px 0">( ) صح &nbsp;&nbsp;&nbsp; ( ) خطأ</div>';
      } else if (q.type === 'short_answer') {
        opts = withAnswers ? '' : '<div style="margin:6px 0">الإجابة: ........................................................</div>';
      } else {
        opts = withAnswers ? '' : '<div style="height:70px;border-bottom:1px dotted #999;margin:6px 0"></div>';
      }
      const alt =
        withAnswers && q.type === 'short_answer' && q.acceptedAnswers?.length
          ? `<br/><b>إجابات مقبولة أيضاً:</b> ${q.acceptedAnswers.map(escapeExamHtml).join(' · ')}`
          : '';
      const ans = withAnswers
        ? `<div style="margin-top:4px;padding:6px 8px;background:#ecfdf5;border-radius:6px;font-size:13px"><b>الإجابة:</b> ${escapeExamHtml(q.correctAnswer || '—')}${alt}${
            q.explanation ? `<br/><b>الشرح:</b> ${escapeExamHtml(q.explanation)}` : ''
          }</div>`
        : '';
      const img = isStorageImage(q.imageUrl)
        ? `<div style="margin:6px 0"><img src="${escapeExamHtml(q.imageUrl)}" alt="" style="max-width:100%;max-height:260px;object-fit:contain"/></div>`
        : '';
      return `<div style="break-inside:avoid;margin:0 0 14px"><div><b>${i + 1}.</b> ${escapeExamHtml(q.prompt).replace(/\n/g, '<br/>')} <span style="color:#666;font-size:12px">(${q.points} درجة)</span></div>${img}${opts}${ans}</div>`;
    })
    .join('');

  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/><title>${escapeExamHtml(exam.title)}</title>
<style>body{font-family:Tahoma,Arial,sans-serif;margin:24px;color:#111;line-height:1.7}
.hd{display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:2px solid #10B981;padding-bottom:8px;margin-bottom:12px}
.meta{display:flex;justify-content:space-between;font-size:13px;margin-bottom:14px}
@media print{body{margin:10mm}}</style></head><body>
<div class="hd"><div><div style="font-size:20px;font-weight:800">${escapeExamHtml(p.centerName?.trim() || 'Nexora EDU')}</div><div style="font-size:13px">${escapeExamHtml(exam.title)}${withAnswers ? ' — نموذج الإجابة' : ''}</div></div>${logo}</div>
<div class="meta"><span>الأستاذ: ${escapeExamHtml(p.teacherName)}</span><span>المادة: ${escapeExamHtml(exam.subject)}</span><span>الدرجة: ${exam.totalPoints}</span>${exam.durationMinutes ? `<span>الزمن: ${exam.durationMinutes} دقيقة</span>` : ''}</div>
${withAnswers ? '' : '<div class="meta"><span>الاسم: ................................</span><span>المجموعة: ....................</span></div>'}
${body}</body></html>`;

  const w = window.open('', '_blank');
  if (!w) {
    window.alert('اسمح بالنوافذ المنبثقة لطباعة الامتحان');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}
