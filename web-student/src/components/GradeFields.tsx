import { useState } from 'react';
import { allClasses, classesOfGrade, systems } from '../../seo/arabic-catalog.mjs';

const GRADES = [...new Map(allClasses.map((c) => [c.grade, c.label])).entries()];
const fieldCls =
  'mt-1 w-full min-h-11 rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-2.5 py-2 text-sm outline-none focus:border-[#1D4ED8]';
const labelCls = 'text-xs font-bold text-slate-600 dark:text-slate-300';

/**
 * The student's grade; the second and third secondary years also have a system and a branch or a track. All of it is one saved
 * text ("تانية ثانوي (بكالوريا - الأعمال)"), empty while the track is still missing.
 */
export function GradeFields({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [state, setState] = useState(() => {
    const found = classesOfGrade(value);
    const first = found[0] ?? allClasses.find((c) => c.grade === 'sec-3')!;
    return { grade: first.grade, system: first.system ?? '', classId: found.length === 1 ? first.id : '' };
  });
  const inGrade = allClasses.filter((c) => c.grade === state.grade);
  const hasSystems = inGrade.length > 1;

  function set(next: typeof state) {
    setState(next);
    const chosen = allClasses.find((c) => c.id === next.classId);
    // without a branch the general system is saved as the bare grade, the way it always was
    onChange(chosen?.value ?? (next.system === 'bac' ? '' : allClasses.find((c) => c.grade === next.grade)!.label));
  }
  return (
    <>
      <div className={hasSystems ? 'col-span-2' : ''}>
        <label htmlFor="auth-gradeLevel" className={labelCls}>الصف الدراسي *</label>
        <select
          id="auth-gradeLevel"
          value={state.grade}
          onChange={(e) => {
            const of = allClasses.filter((c) => c.grade === e.target.value);
            set({ grade: e.target.value, system: of.length > 1 ? 'general' : '', classId: of.length === 1 ? of[0].id : '' });
          }}
          className={fieldCls}
        >
          {GRADES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      {hasSystems ? (
        <>
          <div>
            <label htmlFor="auth-system" className={labelCls}>النظام *</label>
            <select id="auth-system" value={state.system} onChange={(e) => set({ grade: state.grade, system: e.target.value, classId: '' })} className={fieldCls}>
              {systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="auth-branch" className={labelCls}>{state.system === 'bac' ? 'المسار *' : 'الشعبة'}</label>
            <select id="auth-branch" required={state.system === 'bac'} value={state.classId} onChange={(e) => set({ ...state, classId: e.target.value })} className={fieldCls}>
              <option value="">{state.system === 'bac' ? 'اختار المسار' : 'لسه ماحددتش'}</option>
              {inGrade.filter((c) => c.system === state.system).map((c) => <option key={c.id} value={c.id}>{c.branch}</option>)}
            </select>
          </div>
        </>
      ) : null}
    </>
  );
}
