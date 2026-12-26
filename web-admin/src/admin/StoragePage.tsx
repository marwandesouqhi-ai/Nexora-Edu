import { useCallback, useEffect, useState } from 'react';
import { HardDrive, RefreshCw, Trash2 } from 'lucide-react';
import { AGES, cleanStorage, fetchStorageReport, type Age, type CleanKind, type Size, type StorageReport } from '../lib/storageApi';
import { userMessage } from '../lib/userMessage';
import type { PageProps } from './pageTypes';
import { cardCls, ConfirmModal, Empty, ghostBtn, inputCls } from './ui';

const CLEAN: Record<CleanKind, { label: string; hint: string; after: string }> = {
  receipts: {
    label: 'صور إيصالات الطلاب',
    hint: 'بتتمسح لوحدها بعد 30 يوم من التحويل. الإيصال اللي مستني مراجعة المدرس مش بيتمسح.',
    after: 'بيانات الدفع ورقم العملية هيفضلوا محفوظين.',
  },
  whatsapp: {
    label: 'ملفات واتساب',
    hint: 'الصور والملفات اللي العملاء بعتوها في المحادثات.',
    after: 'المحادثات هتفضل زي ما هي من غير الملفات.',
  },
};
const KEPT: { id: 'materials' | 'exam_files' | 'avatars' | 'ads' | 'other'; label: string }[] = [
  { id: 'materials', label: 'مواد المدرسين وصور الأسئلة' },
  { id: 'exam_files', label: 'أوراق الامتحانات' },
  { id: 'avatars', label: 'الصور الشخصية' },
  { id: 'ads', label: 'صور الإعلانات' },
  { id: 'other', label: 'ملفات تانية' },
];

const number = new Intl.NumberFormat('ar-EG-u-nu-latn', { maximumFractionDigits: 1 });
function size(bytes: number) {
  if (bytes >= 1024 ** 3) return `${number.format(bytes / 1024 ** 3)} جيجا`;
  if (bytes >= 1024 ** 2) return `${number.format(bytes / 1024 ** 2)} ميجا`;
  return `${number.format(bytes / 1024)} كيلو`;
}
const files = (s: Size) => `${number.format(s.files)} ملف - ${size(s.bytes)}`;
const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }) : '-');
const age = (days: number) => (days <= 10 ? `${days} أيام` : `${days} يوم`);

const th = 'py-3 px-3 font-bold';
const td = 'py-3 px-3';

export function StoragePage({ notify }: PageProps) {
  const [report, setReport] = useState<StorageReport | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [days, setDays] = useState<Record<CleanKind, Age>>({ receipts: 30, whatsapp: 90 });
  const [asking, setAsking] = useState<CleanKind | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  const load = useCallback(async () => {
    setState('loading');
    try {
      setReport(await fetchStorageReport());
      setState('ready');
    } catch {
      setState('error');
    }
  }, []);
  useEffect(() => void load(), [load]);

  const clean = async (kind: CleanKind) => {
    setProgress(0);
    try {
      const r = await cleanStorage(kind, days[kind], setProgress);
      notify(
        r.failed ? `اتمسح ${files({ files: r.deleted, bytes: r.bytes })}. فيه ${r.failed} ملف حصلت معاهم مشكلة، جرّب تاني.` : `اتمسح ${files({ files: r.deleted, bytes: r.bytes })}`,
        r.failed ? 'err' : 'ok'
      );
    } catch (e) {
      notify(userMessage(e, 'التنظيف وقف قبل ما يخلص. اللي اتمسح مكتوب في السجل، وتقدر تبدأ تاني.'), 'err');
    } finally {
      setProgress(null);
      setAsking(null);
      void load();
    }
  };

  const total = report ? Object.values(report.kinds).reduce<Size>((a, k) => ({ files: a.files + k.files, bytes: a.bytes + k.bytes }), { files: 0, bytes: 0 }) : null;
  const target = asking && report ? report.kinds[asking].older[days[asking]] : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-black">تنظيف التخزين</h1>
          <p className="text-xs text-[var(--text-muted)]">مساحة الملفات المرفوعة على المنصة. المسح بيقلل تكلفة التخزين، ومش بيأثر على سرعة الموقع.</p>
        </div>
        <button type="button" className={`${ghostBtn} min-h-11`} disabled={state === 'loading'} onClick={() => void load()}>
          <RefreshCw className={`w-4 h-4 inline ${state === 'loading' ? 'animate-spin' : ''}`} /> تحديث
        </button>
      </div>

      {state === 'error' ? <p role="alert" className="text-xs font-bold text-rose-600 dark:text-rose-300">تعذر حساب المساحة. حاول مرة أخرى.</p> : null}
      {!report && state === 'loading' ? <div className={`${cardCls} h-72 animate-pulse`} aria-busy="true" aria-label="جارٍ حساب المساحة" /> : null}

      {report && total ? (
        <>
          <section className={`${cardCls} p-5 flex items-center gap-4`} aria-label="المساحة المستخدمة">
            <span className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center bg-[var(--accent-soft)] text-[var(--accent)]"><HardDrive className="w-5 h-5" /></span>
            <div>
              <div className="text-2xl font-black tabular-nums">{size(total.bytes)}</div>
              <div className="text-xs text-[var(--text-muted)]">في {number.format(total.files)} ملف{report.partial ? '. العدد كبير، فالأرقام دي لأول جزء بس' : ''}</div>
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            {(Object.keys(CLEAN) as CleanKind[]).map((kind) => {
              const k = report.kinds[kind];
              const old = k.older[days[kind]];
              return (
                <section key={kind} className={`${cardCls} p-5 flex flex-col gap-4`} aria-labelledby={`clean-${kind}`}>
                  <div className="space-y-1">
                    <h2 id={`clean-${kind}`} className="text-sm font-black">{CLEAN[kind].label}</h2>
                    <p className="text-sm font-bold tabular-nums">{files(k)}</p>
                    <p className="text-xs text-[var(--text-muted)]">{CLEAN[kind].hint}</p>
                    {kind === 'receipts' && report.kinds.receipts.waiting ? <p className="text-xs font-bold text-[var(--accent)]">{number.format(report.kinds.receipts.waiting)} مستني مراجعة ومش هيتمسح</p> : null}
                  </div>
                  <div className="mt-auto flex flex-wrap items-end gap-3">
                    <label className="space-y-1.5">
                      <span className="block text-xs font-semibold text-[var(--text-muted)]">امسح الأقدم من</span>
                      <select value={days[kind]} onChange={(e) => setDays({ ...days, [kind]: Number(e.target.value) as Age })} className={`${inputCls} min-w-32`}>
                        {AGES.map((a) => <option key={a} value={a}>{age(a)}</option>)}
                      </select>
                    </label>
                    <button type="button" disabled={!old.files || state === 'loading'} onClick={() => setAsking(kind)}
                      className="min-h-11 rounded-full border border-rose-300 px-4 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center gap-2">
                      <Trash2 className="w-4 h-4" /> {old.files ? `مسح ${files(old)}` : 'مفيش ملفات بالعمر ده'}
                    </button>
                  </div>
                </section>
              );
            })}
          </div>

          <section className={`${cardCls} p-5 space-y-3`} aria-labelledby="kept-title">
            <div>
              <h2 id="kept-title" className="text-sm font-black">ملفات للعرض بس</h2>
              <p className="text-xs text-[var(--text-muted)]">الحصص والامتحانات والحسابات بتستخدمها، فمسحها من هنا هيكسرها.</p>
            </div>
            <dl className="text-xs divide-y divide-[var(--glass-border)]">
              {KEPT.map(({ id, label }) => (
                <div key={id} className="flex justify-between gap-3 py-2.5">
                  <dt>{label}</dt>
                  <dd className="font-bold tabular-nums">{files(report.kinds[id])}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className={`${cardCls} p-5 space-y-3`} aria-labelledby="runs-title">
            <h2 id="runs-title" className="text-sm font-black">آخر عمليات التنظيف</h2>
            {report.runs.length ? (
              <div className="overflow-x-auto rounded-2xl border border-[var(--glass-border)]" tabIndex={0} role="region" aria-label="جدول عمليات التنظيف">
                <table className="w-full text-xs text-right whitespace-nowrap">
                  <thead><tr className="bg-[var(--glass-bg-soft)] text-[var(--text-muted)]">{['الوقت', 'بواسطة', 'النوع', 'الأقدم من', 'اتمسح'].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}</tr></thead>
                  <tbody>
                    {report.runs.map((r) => (
                      <tr key={r.id} className="border-t border-[var(--glass-border)]">
                        <td className={td}>{when(r.at)}</td>
                        <td className={td} dir="auto">{r.byName || 'مالك المنصة'}</td>
                        <td className={td}>{CLEAN[r.kind].label}</td>
                        <td className={td}>{age(r.days)}</td>
                        <td className={`${td} font-bold tabular-nums`}>{files({ files: r.deleted, bytes: r.bytes })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty>مفيش عمليات تنظيف لسه.</Empty>}
          </section>
        </>
      ) : null}

      {asking && target ? (
        <ConfirmModal
          title={`مسح ${CLEAN[asking].label}`}
          message={progress === null
            ? `هيتمسح ${files(target)} أقدم من ${age(days[asking])}. ${CLEAN[asking].after} المسح نهائي ومفيهوش رجوع.`
            : `اتمسح ${number.format(progress)} من ${number.format(target.files)}. سيب الصفحة مفتوحة لحد ما يخلص.`}
          confirmLabel="مسح نهائي"
          tone="danger"
          busy={progress !== null}
          onConfirm={() => clean(asking)}
          onClose={() => setAsking(null)}
        />
      ) : null}
    </div>
  );
}
