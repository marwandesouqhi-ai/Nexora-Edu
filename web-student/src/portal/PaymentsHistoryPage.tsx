import { useEffect, useState } from 'react';
import { DialogGuard } from '../components/DialogGuard';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ArrowRight, CheckCircle2, Loader2, Moon, Printer, ReceiptText, Sun, X } from 'lucide-react';
import { auth } from '../lib/firebase';
import { fetchStudentReceipts, toJsDate, type ReceiptRecord } from '../lib/easykashApi';
import { fetchPeople, type DashCharge, type TeacherRecord } from '../lib/accountApi';
import { receiptPictureUrl } from '../lib/directPayApi';
import { METHOD_LABEL, printReceipt } from '../lib/receipt';
import { currencyLabel, formatCairoDateTime, formatDateDMY, withTitle } from '../lib/utils';
import { useDarkMode } from '../hooks/useDarkMode';
import { PaymentReceipt } from '../components/payments/PaymentReceipt';
import { StudentAuthModal } from '../marketplace/StudentAuthModal';
import { EducationBackground } from '../backgrounds/EducationBackground';

const fmt = (n: number) =>
  Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The months of every teacher record this account sees, the student's own and the children's: the same entries the teacher has. */
interface Row {
  key: string;
  record: TeacherRecord;
  charge: DashCharge;
}
const PICTURE_KEPT_MS = 30 * 86_400_000;

async function loadRows(uid: string): Promise<Row[]> {
  const people = await fetchPeople(uid);
  return people
    .flatMap((p) => p.records)
    .flatMap((record) => Object.entries(record.charges ?? {}).map(([id, charge]) => ({ key: `${record.studentId}_${id}`, record, charge })))
    .filter((x) => x.charge.amount > 0)
    .sort((a, b) => b.charge.monthKey.localeCompare(a.charge.monthKey) || String(b.charge.paidDate).localeCompare(String(a.charge.paidDate)));
}

const fmtInt = (n: number) => Number(n || 0).toLocaleString('en-US');

export function PaymentsHistoryPage() {
  const [isDark, toggleDark] = useDarkMode();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [pictureError, setPictureError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ReceiptRecord | null>(null);

  useEffect(() => {
    document.title = 'سجل المدفوعات والإيصالات | Nexora Edu';
  }, []);

  const [failed, setFailed] = useState(false);

  async function load(uid: string) {
    setLoading(true);
    setFailed(false);
    try {
      const [own, old] = await Promise.all([loadRows(uid), fetchStudentReceipts(uid).catch(() => [])]);
      setRows(own);
      setReceipts(old);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    return onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAuthReady(true);
      if (u) {
        await load(u.uid);
      } else {
        setReceipts([]);
        setRows([]);
        setLoading(false);
      }
    });
  }, []);

  const paid = rows.filter((x) => x.charge.status === 'PAID');
  const sum = (list: Row[]) => list.reduce((n, x) => n + x.charge.amount, 0);
  const currency = currencyLabel(rows[0]?.record.currency);
  const openPicture = async (x: Row) => {
    setPictureError('');
    const tab = window.open('', '_blank'); // opened by the click itself, or the browser blocks it
    try {
      const url = await receiptPictureUrl(x.record.teacherId, user?.uid ?? '', x.charge.review?.id ?? '');
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch {
      tab?.close();
      setPictureError('صورة التحويل مش متاحة. الصور بتتمسح بعد شهر من التحويل، والإيصال نفسه بيفضل موجود.');
    }
  };
  const statusOf = ({ status, review, monthKey }: DashCharge) =>
    status === 'PAID' ? 'مدفوع'
      : review?.status === 'pending_review' || review?.status === 'waiting' ? 'قيد المراجعة'
      : review?.status === 'rejected' ? 'الإيصال مرفوض'
      : monthKey < new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }).slice(0, 7) ? 'متأخر' : 'غير مدفوع';

  return (
    <div dir="rtl" className="min-h-screen bg-[var(--bg-base)] text-[var(--text-main)]">
      <EducationBackground screen="exams" />
      <header className="nexora-no-print sticky top-0 z-20 bg-white/90 dark:bg-[#0F172A]/90 backdrop-blur border-b border-slate-200 dark:border-[#1F2937]">
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
          <a href="/portal" className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#1D4ED8]">
            <ArrowRight className="w-4 h-4" />
            <span>بوابة الطالب</span>
          </a>
          <span className="text-xs font-black">سجل المدفوعات والإيصالات</span>
          <button
            type="button"
            onClick={toggleDark}
            aria-label={isDark ? 'الوضع الفاتح' : 'الوضع الداكن'}
            className="w-11 h-11 rounded-full border border-slate-200 dark:border-[#1F2937] flex items-center justify-center cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 sm:py-8 space-y-5">
        <div className="nexora-no-print">
          <h1 className="text-xl font-black">سجل المدفوعات والإيصالات</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            كل اللي سجّله المدرس ليك: المبلغ والطريقة ورقم الإيصال والتاريخ.
          </p>
        </div>

        {!authReady || loading ? (
          <div className="py-20 flex justify-center">
            <Loader2 className="w-7 h-7 animate-spin text-[#1D4ED8] dark:text-[#60A5FA]" />
          </div>
        ) : !user ? (
          <div className="p-8 rounded-3xl glass-card text-center space-y-4">
            <ReceiptText className="w-10 h-10 text-[#1D4ED8] dark:text-[#60A5FA] mx-auto" />
            <p className="text-sm font-bold">سجّل دخولك عشان تشوف مدفوعاتك.</p>
            <p className="text-xs text-[var(--text-muted)]">بتدخل بالكود؟ سجل مدفوعاتك موجود في <a href="/portal" className="font-bold text-[var(--accent)] underline">بوابة الطالب</a>.</p>
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="min-h-11 px-6 rounded-2xl accent-btn text-xs font-bold cursor-pointer"
            >
              تسجيل الدخول
            </button>
          </div>
        ) : failed ? (
          <div role="alert" className="p-8 rounded-3xl glass-card text-center space-y-4">
            <p className="text-sm font-bold">تعذر تحميل إيصالاتك. تأكد من الاتصال وحاول مرة أخرى.</p>
            <button type="button" onClick={() => void load(user.uid)} className="min-h-11 px-6 rounded-2xl accent-btn text-xs font-bold cursor-pointer">
              إعادة المحاولة
            </button>
          </div>
        ) : receipts.length === 0 && rows.length === 0 ? (
          <div className="p-8 rounded-3xl glass-card text-center space-y-3">
            <ReceiptText className="w-10 h-10 text-slate-500 dark:text-slate-400 mx-auto" />
            <p className="text-sm font-bold">مفيش مدفوعات مسجّلة لسه.</p>
            <a href="/explore" className="inline-flex min-h-11 px-5 rounded-xl border border-slate-200 dark:border-[#1F2937] text-xs font-bold items-center">
              تصفح المدرسين
            </a>
          </div>
        ) : (
          <div className="nexora-no-print space-y-3">
            {rows.length ? (
              <p className="p-4 rounded-2xl glass-card text-sm font-bold">
                المدفوع {fmtInt(sum(paid))} من {fmtInt(sum(rows))} {currency} <span className="text-[var(--text-muted)]">({Math.round((sum(paid) / sum(rows)) * 100)}%)</span>
              </p>
            ) : null}
            {pictureError ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{pictureError}</p> : null}
            {rows.map((x) => {
              const { record: r, charge: c } = x;
              const picture = c.review?.id && c.review.status !== 'rejected' && r.studentUid === user.uid && (!c.paidDate || Date.now() - Date.parse(c.paidDate) < PICTURE_KEPT_MS);
              return (
                <div key={x.key} className="p-4 rounded-2xl glass-card flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="text-sm font-bold">
                      {c.monthLabel} · {fmtInt(c.amount)} {currencyLabel(r.currency)}
                      <span className={`ms-2 px-2 py-0.5 rounded-full text-[10px] font-bold ${c.status === 'PAID' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'}`}>{statusOf(c)}</span>
                    </div>
                    <div dir="auto" className="text-xs text-[var(--text-muted)]">{r.studentName} · {withTitle(r.teacherName)}</div>
                    {c.status === 'PAID' ? <div className="text-xs text-[var(--text-muted)]">{[METHOD_LABEL[c.method ?? ''], c.paidDate ? formatDateDMY(c.paidDate) : ''].filter(Boolean).join(' · ')}</div> : null}
                    {c.receiptNumber ? <div className="text-xs">رقم الإيصال: <bdi dir="ltr" className="font-mono font-bold">{c.receiptNumber}</bdi></div> : null}
                  </div>
                  <div className="flex gap-2">
                    {picture ? (
                      <button type="button" onClick={() => void openPicture(x)} className="min-h-11 px-4 rounded-xl border border-[var(--glass-border)] text-xs font-bold cursor-pointer">صورة التحويل</button>
                    ) : null}
                    {c.receiptNumber ? (
                      <button
                        type="button"
                        onClick={() =>
                          printReceipt({
                            receiptNumber: c.receiptNumber as string, studentName: r.studentName, teacherName: r.teacherName, subject: r.subject, groupName: c.groupName,
                            monthKey: c.monthKey, originalAmount: c.originalAmount, discount: c.discount, amount: c.amount, method: c.method, paidDate: c.paidDate,
                          })
                        }
                        className="min-h-11 px-4 rounded-xl accent-btn text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" /> طباعة الإيصال
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
            {receipts.map((r) => {
              const dt = toJsDate(r.paidAt || r.createdAt);
              return (
                <div
                  key={r.receiptNumber}
                  className="p-4 rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span dir="ltr" className="font-mono text-xs font-black text-[#1D4ED8] dark:text-[#60A5FA]">
                        {r.receiptNumber}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" />
                        مدفوع
                      </span>
                    </div>
                    <div dir="auto" className="text-sm font-bold truncate">
                      {r.groupName} — {r.teacherName}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {dt ? formatCairoDateTime(dt) : '—'}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-base font-black tabular-nums">
                      {fmt(r.totalAmount)} {currencyLabel(r.currency)}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelected(r)}
                      className="min-h-11 px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>عرض وطباعة</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {selected ? (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
            <div className="w-full max-w-2xl space-y-3 my-auto">
              <DialogGuard onClose={() => setSelected(null)} label="إيصال الدفع" />
              <div className="nexora-no-print flex justify-end">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label="إغلاق الإيصال"
                  className="w-11 h-11 rounded-full bg-white dark:bg-[#0F172A] flex items-center justify-center shadow cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <PaymentReceipt receipt={selected} showPrintButton />
            </div>
          </div>
        ) : null}
      </main>

      <StudentAuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        title="سجّل دخولك لعرض سجل المدفوعات"
        onAuthenticated={() => setAuthOpen(false)}
      />
    </div>
  );
}
