import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  Atom, BookOpenText, Brain, Briefcase, Calculator, ChartColumn, Code, Dna, Earth, FlaskConical, Landmark, Languages, Lightbulb,
  Map as MapIcon, Microscope, Receipt, Search, TrendingUp, type LucideIcon,
} from 'lucide-react';
import {
  allClasses, classesOf, classesOfGrade, classOfPath, classPath, classSections, classTeachersPath, searchSubjects, stages, subjectLabel, systems,
  type StageClass, type Subject,
} from '../../seo/arabic-catalog.mjs';
import { subjectsMeta } from '../../seo/page-meta.mjs';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { SiteFooter } from '../components/SiteFooter';
import { SiteHeader } from '../components/SiteHeader';
import { auth, db } from '../lib/firebase';

const ICONS: Record<string, LucideIcon> = {
  arabic: BookOpenText, english: Languages, french: Languages, german: Languages, italian: Languages, spanish: Languages,
  math: Calculator, 'general-math': Calculator, statistics: ChartColumn, science: FlaskConical, 'integrated-science': Microscope,
  physics: Atom, chemistry: FlaskConical, biology: Dna, 'social-studies': Earth, history: Landmark, geography: MapIcon,
  'political-geography': Earth, philosophy: Lightbulb, psychology: Brain, 'programming-ai': Code, accounting: Receipt,
  'business-administration': Briefcase, economics: TrendingUp,
};

/** What the visitor chose so far. Each step empties the ones after it. */
interface Choice { stage?: string; grade?: string; system?: string; classId?: string }

const STORAGE_KEY = 'nexora_subjects_choice';
const ORDINALS = ['الأول', 'التاني', 'التالت'];

const ofClass = (c: StageClass): Choice => ({
  stage: stages.find((s) => s.classes.includes(c))?.id, grade: c.grade, system: c.system, classId: c.id,
});
/** A choice that still makes sense: a stored one may be from before the list of classes changed. */
function checked(raw: Choice | null): Choice {
  const c = allClasses.find((x) => x.id === raw?.classId);
  if (c) return ofClass(c);
  const stage = stages.find((s) => s.id === raw?.stage);
  if (!stage) return {};
  const inGrade = stage.classes.filter((x) => x.grade === raw?.grade);
  if (!inGrade.length) return { stage: stage.id };
  return { stage: stage.id, grade: inGrade[0].grade, system: inGrade.find((x) => x.system && x.system === raw?.system)?.system };
}
function stored(): Choice {
  try {
    return checked(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'));
  } catch {
    return {};
  }
}
/** The grade saved in a student's account as a choice; an old one without a system is the general one with no branch yet. */
function ofGrade(value: unknown): Choice | null {
  const found = classesOfGrade(value);
  if (!found.length) return null;
  const { classId, ...rest } = ofClass(found[0]);
  return found.length === 1 ? { ...rest, classId } : rest;
}

function Step({ title, wide, children }: { title: string; wide?: boolean; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-sm font-bold mb-2">{title}</legend>
      <div className={`grid gap-2 ${wide ? 'grid-cols-2 lg:grid-cols-4' : 'grid-flow-col auto-cols-fr max-w-xl'}`}>{children}</div>
    </fieldset>
  );
}

function Option({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-12 min-w-0 px-2 py-2 rounded-xl border text-sm font-bold leading-snug text-center transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-base)] ${
        on
          ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white'
          : 'bg-white dark:bg-[#0F172A] border-slate-200 dark:border-[#1F2937] text-[var(--text-main)] hover:border-[#1D4ED8]'
      }`}
    >
      {children}
    </button>
  );
}

function SubjectLink({ subject, of }: { subject: Subject; of: StageClass }) {
  const Icon = ICONS[subject.id] ?? BookOpenText;
  return (
    <li className="min-w-0">
      <a
        href={classTeachersPath(subject, of)}
        className="flex items-center gap-2.5 h-full min-h-16 p-3 rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] hover:border-[#1D4ED8] text-sm font-bold leading-snug transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <span className="w-9 h-9 shrink-0 rounded-xl flex items-center justify-center bg-[var(--accent-soft)] text-[#1D4ED8] dark:text-[#60A5FA]">
          <Icon className="w-5 h-5" aria-hidden="true" />
        </span>
        <span className="min-w-0">{subjectLabel(subject, of)}</span>
      </a>
    </li>
  );
}

/** "دليل المواد الدراسية": the student picks a class step by step and sees only its subjects; each one opens the teachers of it. */
export function SubjectsPage() {
  const [choice, setChoice] = useState<Choice>(() => {
    const c = classOfPath(window.location.pathname);
    return c ? ofClass(c) : stored();
  });
  const [query, setQuery] = useState('');
  /** An address of a class, or a click, wins over the grade of the account. */
  const decided = useRef(Boolean(classOfPath(window.location.pathname)));

  const stage = stages.find((s) => s.id === choice.stage);
  const inGrade = stage?.classes.filter((c) => c.grade === choice.grade) ?? [];
  const branches = inGrade.filter((c) => c.system && c.system === choice.system);
  const current = allClasses.find((c) => c.id === choice.classId);

  function choose(next: Choice) {
    decided.current = true;
    setChoice(next);
  }
  function chooseGrade(grade: string) {
    const only = stage?.classes.filter((c) => c.grade === grade) ?? [];
    choose(only.length === 1 ? ofClass(only[0]) : { stage: choice.stage, grade });
  }

  // the address and the title follow the choice, so it can be shared and "back" returns to it
  useEffect(() => {
    const path = current ? classPath(current) : '/subjects/';
    if (window.location.pathname !== path) window.history.replaceState(null, '', path);
    document.title = subjectsMeta(current).title;
    document.querySelector('meta[name="description"]')?.setAttribute('content', subjectsMeta(current).description);
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', 'https://nexoraedu.app' + path);
    if (!choice.stage) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
    } catch {
      // storage is closed (private browsing): the page works without it
    }
  }, [choice, current]);

  useEffect(() => {
    if (decided.current) return;
    let alive = true;
    const stop = onAuthStateChanged(auth, async (user) => {
      stop();
      if (!user || decided.current) return;
      const mine = await getDoc(doc(db, 'users', user.uid)).then((s) => ofGrade(s.data()?.gradeLevel), () => null);
      if (!alive || !mine || decided.current) return;
      // the account may say only "تالتة ثانوي": the branch chosen here last time completes it
      setChoice((prev) => (!mine.classId && prev.grade === mine.grade && prev.system === mine.system ? prev : mine));
    });
    return () => {
      alive = false;
      stop();
    };
  }, []);

  const results = useMemo(() => searchSubjects(query), [query]);
  const searching = query.trim().length >= 2;
  const next = !stage ? 'اختار المرحلة الأول.'
    : !choice.grade ? 'اختار الصف عشان نعرض مواده.'
    : !choice.system ? 'اختار النظام: ثانوية عامة ولا بكالوريا.'
    : choice.system === 'bac' ? 'اختار المسار عشان نعرض مواده.' : 'اختار الشعبة عشان نعرض موادها.';

  return (
    <div dir="rtl" className="min-h-screen text-[var(--text-main)]">
      <EducationBackground screen="students" />
      <SiteHeader />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black">دليل المواد الدراسية</h1>
          <p className="text-sm text-[var(--text-muted)] mt-2">اختار صفك، وشوف موادك ومدرسين كل مادة.</p>
        </div>

        <div className="relative max-w-xl">
          <Search className="w-5 h-5 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="ابحث عن مادة"
            placeholder="عارف مادتك؟ اكتب اسمها"
            className="w-full min-h-12 ps-10 pe-3 rounded-xl border border-slate-300 dark:border-[#1F2937] bg-white dark:bg-[#0F172A] text-base outline-none focus:border-[#1D4ED8] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          />
        </div>

        {searching ? (
          <section aria-label="نتائج البحث" className="space-y-3">
            <p role="status" className={results.length ? 'sr-only' : 'text-sm font-bold'}>
              {results.length ? `${results.length} نتيجة` : 'المادة دي مش في الدليل. جرّب اسم تاني، أو امسح البحث واختار صفك.'}
            </p>
            {results.map((s) => (
              <div key={s.id} className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-4">
                <h2 className="font-black">{s.name}</h2>
                <p className="text-xs text-[var(--text-muted)] mt-1 mb-3">اختار صفك عشان تشوف مدرسين المادة:</p>
                <ul className="flex flex-wrap gap-2">
                  {classesOf(s).map((c) => (
                    <li key={c.id} className="min-w-0">
                      <a
                        href={classTeachersPath(s, c)}
                        className="inline-flex items-center min-h-11 px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] text-[#1D4ED8] dark:text-[#93C5FD] text-sm font-bold leading-snug hover:underline"
                      >
                        {c.short}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ) : (
          <>
            <div className="space-y-5">
              <Step title="المرحلة">
                {stages.map((s) => (
                  <Option key={s.id} on={s.id === choice.stage} onClick={() => choose({ stage: s.id })}>{s.short}</Option>
                ))}
              </Step>
              {stage ? (
                <Step title="الصف">
                  {[...new Set(stage.classes.map((c) => c.grade))].map((g, i) => (
                    <Option key={g} on={g === choice.grade} onClick={() => chooseGrade(g)}>{ORDINALS[i]}</Option>
                  ))}
                </Step>
              ) : null}
              {inGrade.length > 1 ? (
                <Step title="النظام">
                  {systems.map((s) => (
                    <Option key={s.id} on={s.id === choice.system} onClick={() => choose({ stage: choice.stage, grade: choice.grade, system: s.id })}>{s.name}</Option>
                  ))}
                </Step>
              ) : null}
              {branches.length ? (
                <Step title={choice.system === 'bac' ? 'المسار' : 'الشعبة'} wide={choice.system === 'bac'}>
                  {branches.map((c) => (
                    <Option key={c.id} on={c.id === choice.classId} onClick={() => choose(ofClass(c))}>{c.branch}</Option>
                  ))}
                </Step>
              ) : null}
            </div>

            {current ? (
              <section aria-labelledby="class-subjects" className="space-y-4">
                <h2 id="class-subjects" className="text-xl font-black">مواد {current.value}</h2>
                {classSections(current).map((part) => (
                  <div key={part.title}>
                    {part.title ? <h3 className="text-sm font-bold text-[var(--text-muted)] mb-2">{part.title}</h3> : null}
                    <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                      {part.subjects.map((s) => <SubjectLink key={s.id} subject={s} of={current} />)}
                    </ul>
                  </div>
                ))}
              </section>
            ) : (
              <p role="status" className="text-sm font-bold text-[var(--text-muted)]">{next}</p>
            )}
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
