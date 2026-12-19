import { useState } from 'react';
import { Download, Loader2, Upload, X } from 'lucide-react';
import { downloadImportTemplate, parseImportFile, type ImportRow } from '../lib/studentImport';
import { userMessage } from '../lib/userMessage';

export function StudentImportModal({
  onImport,
  onClose,
}: {
  /** Saves the rows; resolves with a summary line, throws with a readable reason. */
  onImport: (rows: ImportRow[], progress: (done: number) => void) => Promise<string>;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [done, setDone] = useState<number | null>(null);
  const busy = done !== null;

  const pick = async (file: File) => {
    setRows([]);
    setErrors([]);
    setMessage('');
    try {
      const res = await parseImportFile(file);
      setRows(res.rows);
      setErrors(res.errors);
      if (!res.rows.length && !res.errors.length) setMessage('الملف لا يحتوي على طلاب.');
    } catch (e) {
      setMessage(userMessage(e, 'تعذر قراءة الملف.'));
    }
  };

  const run = async () => {
    setDone(0);
    setMessage('');
    try {
      setMessage(await onImport(rows, setDone));
    } catch (e) {
      setMessage(userMessage(e, 'تعذر الاستيراد.'));
    } finally {
      setRows([]);
      setDone(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl">
      <div role="dialog" aria-modal="true" aria-label="استيراد الطلاب من Excel" className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-[var(--glass-bg)] backdrop-blur-xl p-5 space-y-3 text-sm">
        <div className="flex items-center justify-between">
          <h3 className="font-black">استيراد الطلاب من Excel</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق" className="p-2 text-slate-500 disabled:opacity-40">
            <X className="w-4 h-4" />
          </button>
        </div>
        <button type="button" onClick={() => void downloadImportTemplate()} className="w-full py-2.5 rounded-xl border border-[var(--glass-border)] font-bold flex items-center justify-center gap-2">
          <Download className="w-4 h-4" /> ١. حمّل القالب واملأه
        </button>
        <label className="w-full py-2.5 rounded-xl border border-dashed border-[#10B981] font-bold flex items-center justify-center gap-2 cursor-pointer">
          <Upload className="w-4 h-4" /> ٢. ارفع الملف (.xlsx)
          <input
            type="file"
            accept=".xlsx"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void pick(f);
            }}
          />
        </label>
        {errors.length ? (
          <ul className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs space-y-1 max-h-40 overflow-y-auto">
            {errors.map((e) => <li key={e}>{e}</li>)}
          </ul>
        ) : null}
        {rows.length ? (
          <button type="button" onClick={() => void run()} disabled={busy || errors.length > 0} className="w-full py-3 rounded-xl bg-[#10B981] text-white font-black flex items-center justify-center gap-2 disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            {busy ? `جاري الإضافة ${done} من ${rows.length}` : errors.length ? 'صحّح الأخطاء وارفع الملف من جديد' : `إضافة ${rows.length} طالب`}
          </button>
        ) : null}
        {message ? <p role="status" className="text-xs font-bold leading-relaxed">{message}</p> : null}
      </div>
    </div>
  );
}
