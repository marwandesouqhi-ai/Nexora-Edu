import { useState } from 'react';
import { DialogGuard } from './DialogGuard';
import { useQuery } from '@tanstack/react-query';
import { Link2, Search, UserPlus, Users, X } from 'lucide-react';
import type { Student } from '../types/models';
import { rosterQuery } from '../lib/rosterCache';
import { groupsLabel } from '../lib/groups';
import { normalizeArabicName } from '../lib/utils';

/** Three ways to add a student, so nobody ends up with two files for one person. */
export function AddStudentChooser({ teacherId, cryptoKey, onNew, onExisting, onPlatform, onClose }: {
  teacherId: string;
  cryptoKey: CryptoKey | null;
  onNew: () => void;
  /** Opens the groups of a student who is already here. */
  onExisting: (s: Student) => void;
  /** A record with an invitation: the student opens it with the account they already have. */
  onPlatform: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<'choose' | 'existing' | 'platform'>('choose');
  const [text, setText] = useState('');
  const roster = useQuery({ ...rosterQuery(teacherId, cryptoKey), enabled: step === 'existing' });
  const fold = (v: string) => normalizeArabicName(v).toLowerCase();
  const digits = text.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/\D/g, '');
  const found =
    text.trim().length < 2
      ? []
      : (roster.data ?? [])
          .filter((s) => fold(s.fullName).includes(fold(text)) || (digits.length >= 3 && [s.phone, s.guardianPhone].some((p) => (p ?? '').replace(/\D/g, '').includes(digits))))
          .slice(0, 20);
  const option = 'w-full text-start p-4 rounded-2xl glass-card flex items-start gap-3 cursor-pointer hover:border-[var(--accent-border)]';
  const icon = 'w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="إضافة طالب" onClick={(e) => e.stopPropagation()} className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto bg-[var(--bg-base)] border border-[var(--glass-border)] rounded-t-3xl sm:rounded-3xl p-5 space-y-3">
        <DialogGuard onClose={onClose} />
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-black text-base">{step === 'choose' ? 'هتضيف مين؟' : step === 'existing' ? 'طالب موجود عندي' : 'طالب موجود على المنصة'}</h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="min-w-10 min-h-10 flex items-center justify-center rounded-xl bg-[var(--glass-bg-soft)] cursor-pointer"><X className="w-4 h-4" /></button>
        </div>

        {step === 'choose' ? (
          <>
            <button type="button" className={option} onClick={onNew}>
              <span className={icon}><UserPlus className="w-5 h-5" /></span>
              <span><b className="block text-sm">طالب جديد</b><span className="text-xs text-slate-500 dark:text-slate-400">أول مرة يتسجل عندك. بطاقته بتطلع على طول.</span></span>
            </button>
            <button type="button" className={option} onClick={() => setStep('existing')}>
              <span className={icon}><Users className="w-5 h-5" /></span>
              <span><b className="block text-sm">طالب موجود عندي</b><span className="text-xs text-slate-500 dark:text-slate-400">تضيفه لمجموعة تانية. نفس الملف ونفس الاشتراك، من غير رسوم زيادة.</span></span>
            </button>
            <button type="button" className={option} onClick={() => setStep('platform')}>
              <span className={icon}><Link2 className="w-5 h-5" /></span>
              <span><b className="block text-sm">طالب موجود على المنصة</b><span className="text-xs text-slate-500 dark:text-slate-400">مع مدرس تاني وعنده حساب. بيفضل بنفس البطاقة.</span></span>
            </button>
          </>
        ) : null}

        {step === 'existing' ? (
          <>
            <label className="relative block">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input autoFocus type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="اسم الطالب أو رقم الموبايل" aria-label="بحث عن طالب عندك" className="w-full min-h-11 ps-9 pe-3 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-sm outline-none focus:border-[var(--accent-border)]" />
            </label>
            {roster.isError ? <p role="alert" className="text-xs font-bold text-red-600">تعذر تحميل الطلاب. حاول تاني.</p> : null}
            {roster.isLoading ? <p className="text-xs text-slate-500" aria-busy="true">جارٍ تحميل طلابك...</p> : null}
            {text.trim().length >= 2 && roster.data && !found.length ? <p className="text-xs text-slate-500">مفيش طالب عندك بالاسم أو الرقم ده.</p> : null}
            <ul className="space-y-2">
              {found.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => onExisting(s)} className="w-full text-start p-3 rounded-xl glass-card flex items-center justify-between gap-3 text-xs cursor-pointer">
                    <span className="min-w-0"><b dir="auto" className="block text-sm truncate">{s.fullName}</b><span className="text-slate-500 dark:text-slate-400">{groupsLabel(s)} · {s.gradeLevel}</span></span>
                    <span className="shrink-0 font-bold text-[var(--accent)]">{s.status === 'INACTIVE' ? 'موقوف' : 'المجموعات'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {step === 'platform' ? (
          <div className="space-y-3 text-sm leading-relaxed">
            <ol className="list-decimal ps-5 space-y-1.5 text-xs">
              <li>سجّل بياناته عندك (الاسم والمجموعة والاشتراك بتوعك).</li>
              <li>ابعتله «دعوة الطالب» من الشاشة اللي بعدها.</li>
              <li>يفتحها ويدخل بنفس حسابه. ساعتها بطاقته الحالية تشتغل عندك على طول.</li>
            </ol>
            <p className="text-xs text-slate-500 dark:text-slate-400">أو يبعتلك طلب اشتراك من صفحتك في دليل المدرسين، وأول ما تقبله يتضاف بنفس البطاقة. مش بنربط حد بالاسم أو الرقم بس، عشان ما يحصلش خلط بين اتنين.</p>
            <button type="button" onClick={onPlatform} className="w-full min-h-11 rounded-xl accent-btn font-bold text-sm cursor-pointer">سجّل بياناته وابعت الدعوة</button>
          </div>
        ) : null}

        {step !== 'choose' ? <button type="button" onClick={() => setStep('choose')} className="w-full min-h-11 rounded-xl border border-[var(--glass-border)] text-sm font-bold cursor-pointer">رجوع</button> : null}
      </div>
    </div>
  );
}
