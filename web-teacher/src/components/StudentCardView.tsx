import { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { cardNumber, downloadCardSide, drawCardBack, drawCardFront, printCards, type CardBrand, type StudentCardData } from '../lib/studentCard';

/** Both faces of the card with download and real-size printing. The same file is in web-teacher and web-student. */
export function StudentCardView({ student, brand }: { student: StudentCardData; brand?: CardBrand | null }) {
  const [faces, setFaces] = useState<{ front: string; back: string; number: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const { id, teacherId, fullName, gradeLevel, cardId, studentUid } = student;
  const centerName = brand?.centerName;
  const logoDataUrl = brand?.logoDataUrl;

  useEffect(() => {
    let live = true;
    const s = { id, teacherId, fullName, gradeLevel, cardId, studentUid };
    Promise.all([drawCardFront(s, { centerName, logoDataUrl }), drawCardBack(), cardNumber(s)])
      .then(([f, b, number]) => {
        if (!live) return;
        setFaces({ front: f.toDataURL('image/png'), back: b.toDataURL('image/png'), number });
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [id, teacherId, fullName, gradeLevel, cardId, studentUid, centerName, logoDataUrl]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const btn = 'min-h-11 px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50';
  const plain = `${btn} bg-[var(--glass-bg-soft)] border border-[var(--glass-border)]`;
  const face = 'w-full aspect-[1011/638] rounded-xl border border-[var(--glass-border)]';

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {faces ? (
          <>
            <img src={faces.front} alt={`وجه بطاقة الطالب ${fullName}`} className={face} />
            <img src={faces.back} alt="ظهر البطاقة" className={face} />
          </>
        ) : (
          <>
            <div className={`${face} animate-pulse bg-[var(--glass-bg-soft)]`} />
            <div className={`${face} animate-pulse bg-[var(--glass-bg-soft)]`} />
          </>
        )}
      </div>
      {failed ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">تعذر تجهيز البطاقة. حدّث الصفحة وجرّب تاني.</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={busy || !faces} onClick={() => void run(() => downloadCardSide(student, 'Front', brand))} className={plain}>
          <Download className="w-4 h-4" /> تنزيل الوجه
        </button>
        <button type="button" disabled={busy || !faces} onClick={() => void run(() => downloadCardSide(student, 'Back'))} className={plain}>
          <Download className="w-4 h-4" /> تنزيل الظهر
        </button>
        <button type="button" disabled={busy || !faces} onClick={() => void run(() => printCards([student], 'A4', brand))} className={`${btn} accent-btn`}>
          <Printer className="w-4 h-4" /> طباعة على ورق A4
        </button>
        <button type="button" disabled={busy || !faces} onClick={() => void run(() => printCards([student], 'CR80', brand))} className={plain}>
          <Printer className="w-4 h-4" /> طابعة كروت
        </button>
      </div>
      <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
        المقاس الحقيقي 85.6 × 54 مم. في شاشة الطباعة اختار الحجم 100% (Actual size) ومن غير هوامش إضافية.
      </p>
    </div>
  );
}
