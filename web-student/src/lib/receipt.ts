import { formatCurrency, formatDateDMY, formatMonthYearAr } from './utils';

export interface ReceiptData {
  receiptNumber: string;
  studentName: string;
  teacherName: string;
  subject?: string | null;
  groupName?: string | null;
  monthKey: string;
  originalAmount: number;
  discount: number;
  amount: number;
  method: string | null;
  paidDate: string | null;
}

export const METHOD_LABEL: Record<string, string> = { CASH: 'نقداً', WALLET: 'محفظة إلكترونية', TRANSFER: 'تحويل بنكي / إنستاباي' };

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export function receiptHtml(r: ReceiptData): string {
  const rows: [string, string][] = [
    ['الطالب', r.studentName],
    ['المدرس', [r.teacherName, r.subject].filter(Boolean).join(' - ')],
    ['المجموعة', r.groupName || '-'],
    ['الشهر', formatMonthYearAr(r.monthKey)],
    ['قيمة الاشتراك', formatCurrency(r.originalAmount)],
    ...(r.discount > 0 ? ([['الخصم', formatCurrency(r.discount)]] as [string, string][]) : []),
    ['طريقة الدفع', METHOD_LABEL[r.method ?? ''] ?? '-'],
    ['تاريخ الدفع', r.paidDate ? formatDateDMY(r.paidDate) : '-'],
  ];
  return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>إيصال ${esc(r.receiptNumber)}</title><style>
  @page { size: A5; margin: 12mm; }
  body { font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif; color: #0f172a; margin: 0; }
  h1 { font-size: 18px; margin: 0; } .no { direction: ltr; text-align: right; color: #475569; font-size: 12px; margin: 4px 0 14px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; } td { padding: 8px 4px; border-bottom: 1px solid #e2e8f0; } td:first-child { color: #475569; width: 38%; }
  .total { display: flex; justify-content: space-between; margin-top: 16px; padding: 12px; border: 2px solid #0f172a; font-weight: 800; font-size: 16px; }
</style></head><body><h1>إيصال سداد اشتراك</h1><div class="no">${esc(r.receiptNumber)}</div>
<table>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
<div class="total"><span>المدفوع بالكامل</span><span>${esc(formatCurrency(r.amount))}</span></div></body></html>`;
}

/** Prints through a hidden frame, so no pop-up window is needed. */
export function printReceipt(r: ReceiptData): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.title = `إيصال ${r.receiptNumber}`;
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  frame.srcdoc = receiptHtml(r);
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 60_000);
  };
  document.body.appendChild(frame);
}
