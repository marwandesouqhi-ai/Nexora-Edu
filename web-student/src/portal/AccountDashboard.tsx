import { useCallback, useEffect, useMemo, useState } from 'react';
import { signOut } from 'firebase/auth';
import { BookOpen, CalendarDays, CheckCircle2, ClipboardList, CreditCard, LogOut, Printer, RefreshCw } from 'lucide-react';
import { auth } from '../lib/firebase';
import { fetchAgenda, fetchPeople, type Agenda, type DashCharge, type Person, type TeacherRecord } from '../lib/accountApi';
import { METHOD_LABEL, printReceipt } from '../lib/receipt';
import { formatDateDMY, withTitle } from '../lib/utils';
import { AccountAuthForm, useAccount } from '../components/AccountAuthForm';
import { AccountShell, accountCard } from '../components/AccountShell';
import { StudentRequestsSection } from '../marketplace/StudentRequestsSection';
import { AttendanceQr } from './AttendanceQr';
import { StudentExams } from './StudentExams';
import { StudentLessons } from './StudentLessons';

type Section = 'home' | 'attendance' | 'grades' | 'homework' | 'money';
const SECTIONS: [Section, string][] = [
  ['home', 'الرئيسية'],
  ['attendance', 'الحضور'],
  ['grades', 'الدرجات'],
  ['homework', 'الواجبات'],
  ['money', 'الاشتراكات'],
];
const ATT: Record<string, [string, string]> = {
  PRESENT: ['حاضر', 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'],
  LATE: ['متأخر', 'bg-amber-500/15 text-amber-700 dark:text-amber-300'],
  ABSENT: ['غائب', 'bg-red-500/15 text-red-700 dark:text-red-300'],
  EXCUSED: ['بعذر', 'bg-sky-500/15 text-sky-700 dark:text-sky-300'],
};
const MATERIAL: Record<string, string> = { HOMEWORK: 'واجب', NOTE: 'مذكرة', EXAM_MODEL: 'نموذج امتحان', VIDEO: 'فيديو' };
const DAYS: Record<string, [number, string]> = {
  SUN: [0, 'الأحد'], MON: [1, 'الاثنين'], TUE: [2, 'الثلاثاء'], WED: [3, 'الأربعاء'], THU: [4, 'الخميس'], FRI: [5, 'الجمعة'], SAT: [6, 'السبت'],
};
const pill = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0';
const muted = 'text-xs text-slate-500 dark:text-slate-400';
const money = (n: number, currency = 'ج.م') => `${Number(n || 0).toLocaleString('en-US')} ${currency}`;
const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

const chargesOf = (r: TeacherRecord) => Object.values(r.charges ?? {}).filter((c) => c.amount > 0).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
const owed = (r: TeacherRecord) => chargesOf(r).filter((c) => c.status === 'UNPAID');
const teacherTitle = (r: TeacherRecord) => `${withTitle(r.teacherName)}${r.subject ? ` - ${r.subject}` : ''}`;

/** Minutes of "5:30 م" or "17:30". */
function minutes(t: string): number {
  const m = t.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).match(/(\d{1,2})(?::(\d{2}))?\s*(ص|م)?/);
  if (!m) return 0;
  const h = Number(m[1]);
  return ((m[3] === 'م' && h < 12 ? h + 12 : m[3] === 'ص' && h === 12 ? 0 : h) * 60) + Number(m[2] ?? 0);
}

/** The next weekly occurrences, soonest first. */
function upcoming(records: TeacherRecord[], agendas: Record<string, Agenda>) {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Cairo' }));
  const nowMin = now.getHours() * 60 + now.getMinutes();
  return records
    .flatMap((r) => (agendas[r.studentId]?.schedule ?? []).map((s) => ({ ...s, r })))
    .filter((s) => DAYS[s.dayOfWeek])
    .map((s) => {
      const start = minutes(s.startTime);
      let days = (DAYS[s.dayOfWeek][0] - now.getDay() + 7) % 7;
      if (days === 0 && (s.endTime ? minutes(s.endTime) : start + 60) < nowMin) days = 7;
      return { ...s, days, order: days * 1440 + start };
    })
    .sort((a, b) => a.order - b.order);
}

/** The student's own page, or the parent's: the same read-only view, one block per teacher. */
export function AccountDashboard() {
  const { user, verified, markVerified } = useAccount();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [personId, setPersonId] = useState('');
  const [section, setSection] = useState<Section>('home');
  const [agendas, setAgendas] = useState<Record<string, Agenda>>({});
  const [agendaError, setAgendaError] = useState(false);
  const [error, setError] = useState('');
  const uid = user && verified ? user.uid : null;

  const load = useCallback(async (id: string) => {
    setError('');
    try {
      setPeople(await fetchPeople(id));
    } catch {
      setError('تعذر تحميل بياناتك. راجع الإنترنت وجرّب تاني.');
    }
  }, []);
  useEffect(() => {
    setPeople(null);
    if (uid) void load(uid);
  }, [uid, load]);

  const person = people?.find((p) => p.id === personId) ?? people?.[0];
  const records = useMemo(() => person?.records ?? [], [person]);

  const loadAgendas = useCallback(async (list: TeacherRecord[], fresh = false) => {
    const results = await Promise.allSettled(list.map((r) => fetchAgenda(r.studentId, fresh)));
    setAgendaError(results.some((r) => r.status === 'rejected'));
    setAgendas((prev) => ({
      ...prev,
      ...Object.fromEntries(results.flatMap((r, i) => (r.status === 'fulfilled' ? [[list[i].studentId, r.value]] : []))),
    }));
  }, []);
  useEffect(() => {
    if (records.length && (section === 'home' || section === 'homework')) void loadAgendas(records);
  }, [records, section, loadAgendas]);

  const refresh = () => {
    if (!uid) return;
    void load(uid);
    void loadAgendas(records, true);
  };

  if (user === undefined) return <AccountShell subtitle="حسابي">{null}</AccountShell>;
  if (!uid) {
    return (
      <AccountShell subtitle="حساب الطالب وولي الأمر">
        <section className={`${accountCard} space-y-4`}>
          <div className="text-center space-y-1">
            <h1 className="font-black text-lg">ادخل على حسابك</h1>
            <p className={muted}>حساب واحد لكل المدرسين، وولي الأمر يتابع منه كل أولاده.</p>
          </div>
          <AccountAuthForm user={user} startWith="signin" onVerified={markVerified} />
          <a href="/portal" className="block text-center text-xs font-bold text-[var(--accent)]">
            الدخول بكود الطالب ورقم الهاتف
          </a>
        </section>
      </AccountShell>
    );
  }

  const total = records.reduce((sum, r) => sum + owed(r).reduce((a, c) => a + c.amount, 0), 0);
  const thisMonth = cairoToday().slice(0, 7);
  const block = (r: TeacherRecord, body: React.ReactNode) => (
    <section key={r.studentId} className={`${accountCard} space-y-3`} aria-label={teacherTitle(r)}>
      <h2 dir="auto" className="font-black text-sm">{teacherTitle(r)}</h2>
      {body}
    </section>
  );
  const none = (text: string) => <p className={muted}>{text}</p>;

  const chargeRow = (r: TeacherRecord, c: DashCharge) => (
    <li key={`${c.monthKey}-${c.extraGroup ? c.groupName : ''}`} className="py-3 flex items-center justify-between gap-3 text-xs">
      <div className="min-w-0 space-y-0.5">
        <div className="font-bold text-sm">
          {c.monthLabel}
          {c.extraGroup ? ` - رسوم مجموعة قديمة (${c.groupName})` : ''}
        </div>
        <div className={muted}>
          {money(c.amount, r.currency)}
          {c.discount ? ` بعد خصم ${money(c.discount, r.currency)}` : ''}
          {c.status === 'PAID' ? ` • ${METHOD_LABEL[c.method ?? ''] ?? ''} ${c.paidDate ? formatDateDMY(c.paidDate) : ''}` : ''}
        </div>
        {c.receiptNumber ? <div dir="ltr" className={`${muted} text-right`}>{c.receiptNumber}</div> : null}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className={`${pill} ${c.status === 'PAID' ? ATT.PRESENT[1] : ATT.ABSENT[1]}`}>
          {c.status === 'PAID' ? 'مدفوع' : c.monthKey < thisMonth ? 'متأخر' : 'غير مدفوع'}
        </span>
        {c.receiptNumber ? (
          <button
            type="button"
            aria-label={`طباعة إيصال ${c.monthLabel}`}
            title="طباعة الإيصال"
            onClick={() =>
              printReceipt({
                receiptNumber: c.receiptNumber as string,
                studentName: r.studentName,
                teacherName: r.teacherName,
                subject: r.subject,
                groupName: c.groupName,
                monthKey: c.monthKey,
                originalAmount: c.originalAmount,
                discount: c.discount,
                amount: c.amount,
                method: c.method,
                paidDate: c.paidDate,
              })
            }
            className="w-10 h-10 rounded-xl bg-[var(--glass-bg-soft)] flex items-center justify-center cursor-pointer"
          >
            <Printer className="w-4 h-4" />
          </button>
        ) : null}
      </div>
    </li>
  );

  const next = section === 'home' ? upcoming(records, agendas).slice(0, 6) : [];

  return (
    <AccountShell
      subtitle={person ? (person.self ? 'حساب الطالب' : 'متابعة ولي الأمر') : 'حسابي'}
      actions={
        <>
          <button type="button" onClick={refresh} aria-label="تحديث البيانات" className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-[var(--glass-bg-soft)] cursor-pointer">
            <RefreshCw className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => void signOut(auth)} aria-label="تسجيل الخروج" className="w-10 h-10 flex items-center justify-center rounded-full text-red-500 hover:bg-[var(--glass-bg-soft)] cursor-pointer">
            <LogOut className="w-4 h-4" />
          </button>
        </>
      }
    >
      {error ? (
        <div role="alert" className={`${accountCard} text-center space-y-3`}>
          <p className="text-sm font-bold text-red-600 dark:text-red-400">{error}</p>
          <button type="button" onClick={refresh} className="min-h-11 px-5 rounded-xl accent-btn text-sm font-bold cursor-pointer">إعادة المحاولة</button>
        </div>
      ) : people === null ? (
        <div className={`${accountCard} h-40 animate-pulse`} aria-busy="true" />
      ) : !person ? (
        <>
          <section className={`${accountCard} text-center space-y-3`}>
            <h1 className="font-black text-lg">حسابك جاهز، ولسه مش مربوط بمدرس</h1>
            <p className={muted}>اطلب من المدرس يبعتلك رابط الدعوة وافتحه وانت داخل بالحساب ده، أو دوّر على مدرس وابعت طلب اشتراك.</p>
            <a href="/explore" className="min-h-11 px-5 inline-flex items-center rounded-xl accent-btn text-sm font-bold">دليل المدرسين</a>
          </section>
          <StudentRequestsSection />
        </>
      ) : (
        <>
          {people.length > 1 ? (
            <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="اختيار الابن">
              {people.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={p.id === person.id}
                  onClick={() => setPersonId(p.id)}
                  className={`min-h-11 px-4 rounded-full text-sm font-bold whitespace-nowrap cursor-pointer ${p.id === person.id ? 'accent-btn' : 'glass-card'}`}
                >
                  {p.self ? 'حسابي' : p.name}
                </button>
              ))}
            </div>
          ) : null}

          <section className="rounded-2xl p-5 text-white bg-gradient-to-br from-[var(--accent-from)] to-[var(--accent-to)] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 dir="auto" className="font-black text-lg truncate">{person.name}</h1>
              <p className="text-xs text-white/85">
                {records.length === 1 ? 'مدرس واحد' : records.length === 2 ? 'مدرسين اتنين' : `${records.length} مدرسين`}
                {records[0]?.gradeLevel ? ` • ${records[0].gradeLevel}` : ''}
              </p>
            </div>
            <div className="text-end shrink-0">
              <div className="text-[11px] text-white/85">المطلوب سداده</div>
              <div className="font-black text-lg tabular-nums">{total ? money(total, records[0]?.currency) : 'لا يوجد'}</div>
            </div>
          </section>

          <nav className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="أقسام الحساب">
            {SECTIONS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={section === id}
                onClick={() => setSection(id)}
                className={`min-h-11 px-4 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${section === id ? 'accent-btn' : 'glass-card'}`}
              >
                {label}
              </button>
            ))}
          </nav>

          {agendaError && (section === 'home' || section === 'homework') ? (
            <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">تعذر تحميل المواعيد والواجبات. اضغط تحديث.</p>
          ) : null}

          {section === 'home' ? (
            <>
              <section className={`${accountCard} space-y-3`} aria-label="الحصص الجاية">
                <h2 className="font-black text-sm flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-[var(--accent)]" /> الحصص الجاية
                </h2>
                {next.length ? (
                  <ul className="divide-y divide-[var(--glass-border)]">
                    {next.map((s) => (
                      <li key={`${s.r.studentId}-${s.id}`} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div dir="auto" className="font-bold text-sm">{s.groupName}</div>
                          <div className={muted}>
                            {teacherTitle(s.r)}
                            {s.location ? ` • ${s.location}` : ''}
                          </div>
                        </div>
                        <div className="text-end shrink-0 font-bold">
                          <div>{s.days === 0 ? 'النهارده' : s.days === 1 ? 'بكرة' : DAYS[s.dayOfWeek][1]}</div>
                          <div className={muted}>{s.startTime}{s.endTime ? ` - ${s.endTime}` : ''}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  none('المدرس لسه ما ضافش مواعيد.')
                )}
              </section>
              {records.map((r) =>
                block(
                  r,
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      {r.groups.length
                        ? r.groups.map((g) => (
                            <span key={g.id} dir="auto" className="px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-bold">{g.name}</span>
                          ))
                        : none('مش في مجموعة حالياً.')}
                    </div>
                    <p className={muted}>
                      {r.monthlyFee > 0 ? `الاشتراك الشهري ${money(r.monthlyFee, r.currency)} • ` : ''}
                      {owed(r).length ? `عليه ${money(owed(r).reduce((a, c) => a + c.amount, 0), r.currency)}` : 'لا توجد مبالغ مطلوبة'}
                    </p>
                    {person.self ? <StudentLessons identity={{ useSession: true, code: r.studentCode, studentId: r.studentId, teacherId: r.teacherId }} /> : null}
                  </>
                )
              )}
              {person.self && records[0] ? (
                <AttendanceQr studentId={records[0].studentId} teacherId={records[0].teacherId} code={records[0].studentCode} name={person.name} gradeLevel={records[0].gradeLevel} studentUid={records[0].studentUid} />
              ) : null}
              {person.self ? <StudentRequestsSection /> : null}
            </>
          ) : null}

          {section === 'attendance'
            ? records.map((r) => {
                const list = Object.values(r.attendance ?? {}).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
                const came = list.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length;
                return block(
                  r,
                  list.length ? (
                    <>
                      <p className={`${muted} flex items-center gap-1.5`}>
                        <CheckCircle2 className="w-4 h-4 text-[var(--accent)]" /> حضر {came} من {list.length} حصة
                      </p>
                      <ul className="divide-y divide-[var(--glass-border)]">
                        {list.slice(0, 40).map((a) => (
                          <li key={`${a.dateKey}-${a.groupName}`} className="py-2 flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold">{formatDateDMY(a.dateKey)}</span>
                            <span dir="auto" className={muted}>{a.groupName}{a.checkIn ? ` • ${a.checkIn}` : ''}</span>
                            <span className={`${pill} ${ATT[a.status]?.[1] ?? ''}`}>{ATT[a.status]?.[0] ?? a.status}</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    none('لا يوجد حضور مسجّل بعد.')
                  )
                );
              })
            : null}

          {section === 'grades'
            ? records.map((r) => {
                const list = Object.entries(r.exams ?? {}).sort((a, b) => b[1].date.localeCompare(a[1].date));
                return block(
                  r,
                  <>
                    {list.length ? (
                      <ul className="divide-y divide-[var(--glass-border)]">
                        {list.map(([id, e]) => (
                          <li key={id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <div dir="auto" className="font-bold text-sm">{e.title}</div>
                              <div dir="auto" className={muted}>{e.groupName} • {formatDateDMY(e.date)}{e.notes ? ` • ${e.notes}` : ''}</div>
                            </div>
                            <span className="font-black tabular-nums shrink-0">{e.score} / {e.max}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className={`${muted} flex items-center gap-1.5`}>
                        <ClipboardList className="w-4 h-4" /> لا توجد درجات مسجّلة بعد.
                      </p>
                    )}
                    {person.self ? <StudentExams card={{ studentId: r.studentId, teacherId: r.teacherId, studentCode: r.studentCode, studentName: r.studentName }} /> : null}
                  </>
                );
              })
            : null}

          {section === 'homework'
            ? records.map((r) => {
                const a = agendas[r.studentId];
                return block(
                  r,
                  !a ? (
                    <div className="h-12 rounded-xl bg-[var(--glass-bg-soft)] animate-pulse" aria-busy="true" />
                  ) : a.materials.length ? (
                    <ul className="divide-y divide-[var(--glass-border)]">
                      {a.materials.map((m) => (
                        <li key={m.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                          <div className="min-w-0 space-y-0.5">
                            <div dir="auto" className="font-bold text-sm">{m.title}</div>
                            <div dir="auto" className={muted}>
                              {MATERIAL[m.type] ?? 'مذكرة'} • {m.groupName}
                              {m.dueDate ? ` • التسليم ${formatDateDMY(m.dueDate)}` : ''}
                            </div>
                            {m.description ? <p dir="auto" className="leading-relaxed whitespace-pre-line">{m.description}</p> : null}
                          </div>
                          {m.url && /^https:\/\//.test(m.url) ? (
                            <a href={m.url} target="_blank" rel="noopener noreferrer" className="min-h-10 px-3 rounded-xl accent-btn font-bold inline-flex items-center gap-1.5 shrink-0">
                              <BookOpen className="w-4 h-4" /> فتح
                            </a>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    none('لا توجد واجبات أو مذكرات.')
                  )
                );
              })
            : null}

          {section === 'money'
            ? records.map((r) =>
                block(
                  r,
                  chargesOf(r).length ? (
                    <>
                      <p className={`${muted} flex items-center gap-1.5`}>
                        <CreditCard className="w-4 h-4 text-[var(--accent)]" />
                        {owed(r).length ? `المطلوب ${money(owed(r).reduce((a, c) => a + c.amount, 0), r.currency)}` : 'كل الاشتراكات مدفوعة'}
                      </p>
                      <ul className="divide-y divide-[var(--glass-border)]">{chargesOf(r).map((c) => chargeRow(r, c))}</ul>
                    </>
                  ) : (
                    none('لا توجد اشتراكات مسجّلة بعد.')
                  )
                )
              )
            : null}
        </>
      )}
    </AccountShell>
  );
}
