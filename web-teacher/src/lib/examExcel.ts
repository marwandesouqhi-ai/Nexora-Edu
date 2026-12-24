import type { QuestionType } from '../types/models';
import { inspectZip } from './studentImport';

/**
 * Excel (.xlsx) template + importer for the question bank. exceljs is loaded on demand (it is large), CSV is never read or written.
 * The importer is pure (File in -> rows out): the preview modal decides what to save.
 */

export const EXAM_HEADERS = [
  'رقم السؤال',
  'نوع السؤال',
  'نص السؤال',
  'اختيار أ',
  'اختيار ب',
  'اختيار ج',
  'اختيار د',
  'الإجابة الصحيحة',
  'إجابات بديلة مقبولة (لأكمل)',
  'الدرجة',
  'شرح الإجابة (اختياري)',
] as const;

const TYPE_NAMES = ['اختيار من متعدد', 'صح أو غلط', 'أكمل', 'مقالي'] as const;
const TYPE_BY_NAME: Record<string, QuestionType> = {
  'اختيار من متعدد': 'mcq',
  'صح أو غلط': 'tf',
  'صح او غلط': 'tf',
  'صح / خطأ': 'tf',
  أكمل: 'short_answer',
  اكمل: 'short_answer',
  مقالي: 'essay',
  mcq: 'mcq',
  tf: 'tf',
  short_answer: 'short_answer',
  essay: 'essay',
};
/** Marks the untouched example rows of the template: the importer skips every row whose first cell starts with this. */
export const EXAMPLE_MARK = 'مثال';

export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

/** Light Arabic folding for matching typed labels (types, letters, صح/غلط). */
function fold(s: string): string {
  return s
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// ---------- template ----------

export async function downloadExamTemplateXlsx(): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Nexora EDU';

  const ws = wb.addWorksheet('الأسئلة', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  ws.columns = EXAM_HEADERS.map((h, i) => ({
    header: h,
    key: `c${i}`,
    width: [12, 18, 46, 20, 20, 20, 20, 22, 30, 10, 36][i],
  }));
  const head = ws.getRow(1);
  head.height = 34;
  head.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 12 };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
  });

  const examples: (string | number)[][] = [
    [`${EXAMPLE_MARK} 1`, 'اختيار من متعدد', 'ما عاصمة مصر؟', 'القاهرة', 'الإسكندرية', 'أسوان', 'الأقصر', 'أ', '', 1, 'القاهرة هي العاصمة'],
    [`${EXAMPLE_MARK} 2`, 'صح أو غلط', 'الشمس تدور حول الأرض', '', '', '', '', 'غلط', '', 1, 'الأرض هي التي تدور حول الشمس'],
    [`${EXAMPLE_MARK} 3`, 'أكمل', 'عاصمة فرنسا هي ......', '', '', '', '', 'باريس', 'Paris|باريس', 2, ''],
  ];
  examples.forEach((r) => {
    const row = ws.addRow(r);
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
      cell.alignment = { vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
    });
  });

  for (let r = 2; r <= 500; r++) {
    ws.getCell(r, 2).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`"${TYPE_NAMES.join(',')}"`],
      showErrorMessage: true,
      errorTitle: 'نوع غير معروف',
      error: 'اختر نوع السؤال من القائمة',
    };
    ws.getCell(r, 8).dataValidation = {
      type: 'textLength',
      operator: 'lessThanOrEqual',
      allowBlank: true,
      formulae: [2000],
      showInputMessage: true,
      promptTitle: 'الإجابة الصحيحة',
      prompt: 'أ / ب / ج / د أو صح / غلط أو النص',
    };
  }

  const guide = wb.addWorksheet('التعليمات', { views: [{ rightToLeft: true }] });
  guide.columns = [{ width: 110 }];
  const lines = [
    'تعليمات ملء ملف الأسئلة',
    `الصفوف الصفراء التي يبدأ رقمها بكلمة "${EXAMPLE_MARK}" أمثلة فقط ويتجاهلها النظام، احذفها أو اتركها.`,
    'اختيار من متعدد: اكتب نص السؤال والاختيارات في الأعمدة أ/ب/ج/د (اختيارين على الأقل)، وفي "الإجابة الصحيحة" اكتب الحرف أ أو ب أو ج أو د (أو نص الاختيار نفسه).',
    'صح أو غلط: في "الإجابة الصحيحة" اكتب صح أو غلط (يُقبل أيضاً صواب / خطأ).',
    'أكمل: اكتب الإجابة الصحيحة في "الإجابة الصحيحة"، وأي صيغ أخرى مقبولة في "إجابات بديلة مقبولة" مفصولة بـ , أو | أو ، مثل: مصر|جمهورية مصر العربية',
    'التصحيح في "أكمل" يتجاهل التشكيل والهمزات (أ إ آ = ا) والتاء المربوطة (ة = ه) والألف المقصورة (ى = ي) وحالة الحروف الإنجليزية.',
    'مقالي: "الإجابة الصحيحة" اختيارية وتُستخدم كإجابة نموذجية للمدرس، ويصحح المدرس هذا النوع يدوياً.',
    'الدرجة: رقم أكبر من صفر. إن تُركت فارغة تُعتبر 1.',
    'الحد الأقصى 500 سؤال في الملف الواحد، وملف بصيغة .xlsx فقط.',
  ];
  lines.forEach((t, i) => {
    const row = guide.addRow([t]);
    row.getCell(1).alignment = { wrapText: true, vertical: 'middle', readingOrder: 'rtl' };
    if (i === 0) row.getCell(1).font = { bold: true, size: 14 };
  });

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Nexora_Exam_Template.xlsx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------- importer ----------

export interface ParsedExamRow {
  /** Spreadsheet row number (for the error messages). */
  rowNumber: number;
  type: QuestionType | null;
  prompt: string;
  options: string[];
  correctAnswer: string;
  acceptedAnswers: string[];
  points: number;
  explanation: string;
  errors: string[];
}

export interface ParsedExamFile {
  rows: ParsedExamRow[];
  skippedExamples: number;
}

export class ExamExcelError extends Error {}

type CellVal = unknown;

function stripUnsafeChars(s: string): string {
  return s
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ')
    .trim();
}

function cellText(v: CellVal): string {
  if (v == null) return '';
  if (typeof v === 'string') return stripUnsafeChars(v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString();
  const o = v as {
    richText?: { text: string }[];
    text?: unknown;
    result?: unknown;
    formula?: unknown;
    sharedFormula?: unknown;
    hyperlink?: unknown;
  };
  if ('formula' in o || 'sharedFormula' in o || 'hyperlink' in o) return '';
  if (Array.isArray(o.richText)) return stripUnsafeChars(o.richText.map((t) => t.text).join(''));
  if (o.result != null) return cellText(o.result);
  if (o.text != null) return cellText(o.text);
  return '';
}

const LETTER_INDEX: Record<string, number> = { ا: 0, ب: 1, ج: 2, د: 3, a: 0, b: 1, c: 2, d: 3 };
const TRUE_WORDS = ['صح', 'صواب', 'صحيح', 'true', 'نعم', 't'];
const FALSE_WORDS = ['غلط', 'خطا', 'خاطئ', 'خاطىء', 'false', 'لا', 'f'];

export async function parseExamExcel(file: File): Promise<ParsedExamFile> {
  if (!/\.xlsx$/i.test(file.name)) throw new ExamExcelError('اختر ملف Excel بصيغة .xlsx (لا يُقبل CSV أو صيغ أخرى).');
  if (file.size > MAX_IMPORT_BYTES) throw new ExamExcelError('الملف كبير جداً (الحد الأقصى 5 ميجابايت).');

  const buf = await file.arrayBuffer();
  try {
    inspectZip(buf);
  } catch (e) {
    throw new ExamExcelError(e instanceof Error ? e.message : 'الملف غير سليم أو غير آمن.');
  }

  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf);
  } catch {
    throw new ExamExcelError('تعذر قراءة الملف. تأكد أنه ملف .xlsx سليم، أو نزّل القالب وأعد المحاولة.');
  }
  const ws = wb.getWorksheet('الأسئلة') ?? wb.worksheets[0];
  if (!ws) throw new ExamExcelError('الملف لا يحتوي على أي ورقة.');

  // columns are found by header text, so reordering the sheet does not break the import
  const col: Partial<Record<(typeof EXAM_HEADERS)[number], number>> = {};
  ws.getRow(1).eachCell({ includeEmpty: false }, (cell, c) => {
    const text = fold(cellText(cell.value));
    const h = EXAM_HEADERS.find((x) => fold(x) === text);
    if (h && col[h] == null) col[h] = c;
  });
  const required = ['نوع السؤال', 'نص السؤال', 'الإجابة الصحيحة'] as const;
  const missing = required.filter((h) => col[h] == null);
  if (missing.length) {
    throw new ExamExcelError(`هذا ليس قالب الأسئلة: الأعمدة الناقصة: ${missing.join('، ')}. نزّل القالب واستخدمه كما هو.`);
  }
  const get = (row: { getCell: (i: number) => { value: CellVal } }, h: (typeof EXAM_HEADERS)[number]) =>
    col[h] != null ? cellText(row.getCell(col[h] as number).value) : '';

  const rows: ParsedExamRow[] = [];
  let skippedExamples = 0;
  const last = Math.min(ws.rowCount, MAX_IMPORT_ROWS + 1 + 50);
  for (let r = 2; r <= last; r++) {
    const row = ws.getRow(r);
    const number = get(row, 'رقم السؤال');
    const typeRaw = get(row, 'نوع السؤال');
    const prompt = get(row, 'نص السؤال');
    const optionCells = (['اختيار أ', 'اختيار ب', 'اختيار ج', 'اختيار د'] as const).map((h) => get(row, h));
    const correctRaw = get(row, 'الإجابة الصحيحة');
    const altRaw = get(row, 'إجابات بديلة مقبولة (لأكمل)');
    const pointsRaw = get(row, 'الدرجة');
    const explanation = get(row, 'شرح الإجابة (اختياري)');

    const blank = !typeRaw && !prompt && !correctRaw && optionCells.every((o) => !o) && !altRaw && !explanation;
    if (blank) continue;
    if (fold(number).startsWith(fold(EXAMPLE_MARK))) {
      skippedExamples++;
      continue;
    }
    if (rows.length >= MAX_IMPORT_ROWS) throw new ExamExcelError(`الحد الأقصى ${MAX_IMPORT_ROWS} سؤال في الملف.`);

    const errors: string[] = [];
    const type = TYPE_BY_NAME[typeRaw] ?? TYPE_BY_NAME[fold(typeRaw)] ?? null;
    if (!typeRaw) errors.push('نوع السؤال فارغ');
    else if (!type) errors.push(`نوع السؤال غير معروف: "${typeRaw}"`);
    if (!prompt) errors.push('نص السؤال فارغ');
    else if (prompt.length > 2000) errors.push('نص السؤال أطول من 2000 حرف');

    let points = 1;
    if (pointsRaw !== '') {
      const n = Number(pointsRaw.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace('٫', '.'));
      if (!Number.isFinite(n) || n <= 0 || n > 1000) errors.push(`الدرجة غير صحيحة: "${pointsRaw}"`);
      else points = n;
    }

    let options: string[] = [];
    let correctAnswer = correctRaw;
    let acceptedAnswers: string[] = [];

    if (type === 'mcq') {
      options = optionCells.filter(Boolean);
      if (options.length < 2) errors.push('اختيار من متعدد يحتاج اختيارين على الأقل');
      if (new Set(options.map(fold)).size !== options.length) errors.push('يوجد اختياران متشابهان');
      const letter = LETTER_INDEX[fold(correctRaw)];
      let resolved = '';
      if (correctRaw === '') errors.push('الإجابة الصحيحة فارغة');
      else if (letter != null) {
        resolved = optionCells[letter] ?? '';
        if (!resolved) errors.push(`الإجابة "${correctRaw}" تشير إلى اختيار فارغ`);
      } else {
        resolved = options.find((o) => fold(o) === fold(correctRaw)) ?? '';
        if (!resolved) errors.push('الإجابة الصحيحة لا تطابق أي اختيار (اكتب أ/ب/ج/د)');
      }
      correctAnswer = resolved;
    } else if (type === 'tf') {
      const f = fold(correctRaw);
      if (TRUE_WORDS.map(fold).includes(f)) correctAnswer = 'صح';
      else if (FALSE_WORDS.map(fold).includes(f)) correctAnswer = 'خطأ';
      else {
        correctAnswer = '';
        errors.push(correctRaw ? `الإجابة "${correctRaw}" ليست صح أو غلط` : 'الإجابة الصحيحة فارغة');
      }
    } else if (type === 'short_answer') {
      if (!correctRaw) errors.push('الإجابة الصحيحة فارغة');
      if (correctRaw.length > 200) errors.push('الإجابة أطول من 200 حرف');
      acceptedAnswers = [...new Set(altRaw.split(/[,|،]/).map((a) => a.trim()).filter(Boolean))];
      if (acceptedAnswers.some((a) => a.length > 200)) errors.push('إحدى الإجابات البديلة أطول من 200 حرف');
      if (acceptedAnswers.length > 20) errors.push('الحد الأقصى 20 إجابة بديلة');
    }
    if (explanation.length > 2000) errors.push('الشرح أطول من 2000 حرف');

    rows.push({ rowNumber: r, type, prompt, options, correctAnswer, acceptedAnswers, points, explanation, errors });
  }
  if (rows.length === 0 && skippedExamples === 0) throw new ExamExcelError('لا توجد أسئلة في الملف.');
  return { rows, skippedExamples };
}
