import { useCallback, useEffect, useMemo, useState } from 'react';
import { signOutAccount } from '../lib/accountPush';
import { Bell, BookOpen, CalendarDays, CheckCircle2, ClipboardList, CreditCard, LogOut, Printer, RefreshCw } from 'lucide-react';
import { cardOf, fetchAgenda, fetchPeople, type Agenda, type DashCharge, type Person, type TeacherRecord } from '../lib/accountApi';
import { METHOD_LABEL, printReceipt } from '../lib/receipt';
import { addDays, dayName, minutesOf, sessionsBetween } from '../lib/sessions';
import { currencyLabel, formatDateDMY, withTitle } from '../lib/utils';
import { AccountAuthForm, useAccount } from '../components/AccountAuthForm';
import { AccountShell, accountCard } from '../components/AccountShell';
import { StudentRequestsSection } from '../marketplace/StudentRequestsSection';
import { AttendanceQr } from './AttendanceQr';
import { TeacherMessages } from './TeacherMessages';
import { StudentExams } from './StudentExams';
import { StudentLessons } from './StudentLessons';
import { PayTeacherDialog, type PayTarget } from './PayTeacherDialog';
import { ShowWelcomeAgain, StudentWelcome, useStudentWelcome } from './StudentWelcome';
import { StudentSupportSection } from './StudentSupportSection';
import { ChangePasswordCard } from '../components/ChangePasswordCard';

type Section = 'home' | 'attendance' | 'grades' | 'homework' | 'money' | 'support' | 'security';
const SECTIONS: [Section, string][] = [
  ['home', 'الرئيسية'],
  ['attendance', 'الحضور'],
  ['grades', 'الدرجات'],
  ['homework', 'الواجبات'],
  ['money', 'الاشتراكات'],
  ['support', 'الدعم الفني'],
  ['security', 'الأمان'],
];
const ATT: Record<string, [string, string]> = {
  PRESENT: ['حاضر', 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'],
  LATE: ['متأخر', 'bg-amber-500/15 text-amber-700 dark:text-amber-300'],
  ABSENT: ['غائب', 'bg-red-500/15 text-red-700 dark:text-red-300'],
  EXCUSED: ['بعذر', 'bg-sky-500/15 text-sky-700 dark:text-sky-300'],
};
const MATERIAL: Record<string, string> = { HOMEWORK: 'واجب', NOTE: 'مذكرة', EXAM_MODEL: 'نموذج امتحان', VIDEO: 'فيديو' };
const pill = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0';
const muted = 'text-xs text-slate-500 dark:text-slate-400';
const money = (n: number, currency?: string) => `${Number(n || 0).toLocaleString('en-US')} ${currencyLabel(currency)}`;
const cairoToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

const chargesOf = (r: TeacherRecord) => Object.values(r.charges ?? {}).filter((c) => c.amount > 0).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
/** A receipt under review is not owed: the student already sent the money. */
const inReview = (c: DashCharge) => c.status === 'UNPAID' && (c.review?.status === 'pending_review' || c.review?.status === 'waiting');
const owed = (r: TeacherRecord) => chargesOf(r).filter((c) => c.status === 'UNPAID' && !inReview(c));
const teacherTitle = (r: TeacherRecord) => `${withTitle(r.teacherName)}${r.subject ? ` - ${r.subject}` : ''}`;

/** The classes of the coming week with all teachers, soonest first; what already ended today is left out. */
function upcoming(records: TeacherRecord[], agendas: Record<string, Agenda>) {
  const today = cairoToday();
  const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
  const now = h * 60 + m;
  return records
    .flatMap((r) => sessionsBetween(today, 8, agendas[r.studentId]?.schedule ?? [], agendas[r.studentId]?.changes ?? []).map((s) => ({ ...s, r })))
    .filter((s) => s.dateKey !== today || (s.endTime ? minutesOf(s.endTime) : minutesOf(s.startTime) + 60) >= now)
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || minutesOf(a.startTime) - minutesOf(b.startTime));
}

/** What changed lately with any teacher, built from what the page already loaded. */
function news(records: TeacherRecord[], agendas: Record<string, Agenda>) {
  const since = addDays(cairoToday(), -7);
  return records
    .flatMap((r) => {
      const who = teacherTitle(r);
      return [
        ...Object.values(r.attendance ?? {}).filter((a) => a.status === 'ABSENT' && a.dateKey >= since).map((a) => ({ at: a.dateKey, text: `غياب من حصة ${a.groupName}`, who })),
        ...Object.values(r.exams ?? {}).filter((e) => e.date >= since).map((e) => ({ at: e.date, text: `نتيجة ${e.title}: ${e.score} من ${e.max}`, who })),
        ...Object.values(r.charges ?? {}).filter((c) => c.status === 'PAID' && (c.paidDate ?? '') >= since).map((c) => ({ at: c.paidDate as string, text: `اتسجل دفع ${c.monthLabel}`, who })),
        ...(agendas[r.studentId]?.changes ?? []).map((c) => ({ at: c.dateKey, text: `${c.kind === 'CANCELLED' ? 'اتلغت حصة' : 'حصة تعويضية:'} ${c.groupName} يوم ${dayName(c.dateKey)}${c.kind === 'EXTRA' ? ` ${c.startTime}` : ''}${c.note ? ` (${c.note})` : ''}`, who })),
      ];
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}
const attendanceLine = (r: TeacherRecord) => {
  const list = Object.values(r.attendance ?? {});
  return list.length ? `حضر ${list.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length} من ${list.length} حصة • ` : '';
};
const NEWS_OFF = 'nexora_news_off';

/** The student's own page, or the parent's: the same read-only view, one block per teacher. */
export function AccountDashboard() {
  const { user, verified, markVerified } = useAccount();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [personId, setPersonId] = useState('');
  const [section, setSection] = useState<Section>('home');
  const [agendas, setAgendas] = useState<Record<string, Agenda>>({});
  const [agendaError, setAgendaError] = useState(false);
  const [error, setError] = useState('');
  const [handedIn, setHandedIn] = useState<Record<string, { id: string; title: string }[]>>({});
  const [paying, setPaying] = useState<PayTarget | null>(null);
  const [newsOff, setNewsOff] = useState(() => {
    try {
      return localStorage.getItem(NEWS_OFF) === '1';
    } catch {
      return false;
    }
  });
  const uid = user && verified ? user.uid : null;
  const welcome = useStudentWelcome(uid ? user : null, people);
  const toggleNews = () => {
    try {
      localStorage.setItem(NEWS_OFF, newsOff ? '0' : '1');
    } catch {
      // the choice just is not remembered
    }
    setNewsOff(!newsOff);
  };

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

  // an alert was tapped while this page was open: show the message it is about
  useEffect(() => {
    const opened = (e: MessageEvent) => {
      if (e.data?.type === 'nexora-alert-opened') void loadAgendas(records, true);
    };
    navigator.serviceWorker?.addEventListener('message', opened);
    return () => navigator.serviceWorker?.removeEventListener('message', opened);
  }, [records, loadAgendas]);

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
        {c.review?.status === 'auto_confirmed' && c.status === 'PAID' ? <div className={muted}>اتأكدت تلقائيًا بعد انتهاء مدة المراجعة</div> : null}
        {c.review?.status === 'rejected' && c.status !== 'PAID' ? <div className="font-bold text-red-700 dark:text-red-300">الإيصال مرفوض: {c.review.reason}</div> : null}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className={`${pill} ${c.status === 'PAID' ? ATT.PRESENT[1] : inReview(c) ? ATT.LATE[1] : ATT.ABSENT[1]}`}>
          {c.status === 'PAID' ? 'مدفوع' : inReview(c) ? 'قيد المراجعة' : c.monthKey < thisMonth ? 'متأخر' : 'غير مدفوع'}
        </span>
        {person?.self && r.active !== false && c.status === 'UNPAID' && !c.extraGroup && !inReview(c) ? (
          <button
            type="button"
            onClick={() => setPaying({ teacherId: r.teacherId, studentId: r.studentId, title: teacherTitle(r), groups: r.groups.map((g) => g.name).join('، '), monthKey: c.monthKey, monthLabel: c.monthLabel, amount: c.amount, currency: currencyLabel(r.currency) })}
            className="accent-btn min-h-11 px-4 rounded-xl text-xs font-bold cursor-pointer"
          >
            {c.review?.status === 'rejected' ? 'إيصال جديد' : 'ادفع'}
          </button>
        ) : null}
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

  const coming = section === 'home' ? upcoming(records, agendas) : [];
  const todayKey = cairoToday();
  const updates = section === 'home' ? news(records, agendas).slice(0, 5) : [];
  const messages = section === 'home'
    ? records.flatMap((r) => (agendas[r.studentId]?.messages ?? []).map((m) => ({ ...m, who: teacherTitle(r) }))).sort((a, b) => b.at - a.at)
    : [];
  const homework = section === 'home'
    ? records
        .flatMap((r) => (agendas[r.studentId]?.materials ?? []).filter((m) => m.type === 'HOMEWORK' && /^\d{4}-\d{2}-\d{2}$/.test(m.dueDate ?? '') && (m.dueDate as string) >= todayKey).map((m) => ({ ...m, r })))
        .sort((a, b) => (a.dueDate as string).localeCompare(b.dueDate as string))
        .slice(0, 5)
    : [];
  const results = section === 'home'
    ? records.flatMap((r) => Object.entries(r.exams ?? {}).map(([id, e]) => ({ id, ...e, r }))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3)
    : [];
  const weekFrom = addDays(todayKey, -7);
  const week = records.flatMap((r) => Object.values(r.attendance ?? {})).filter((a) => a.dateKey > weekFrom);
  const sessionRow = (s: (typeof coming)[number], showDay: boolean) => (
    <li key={`${s.r.studentId}-${s.key}`} className="py-2.5 flex items-center justify-between gap-3 text-xs">
      <div className="min-w-0">
        <div dir="auto" className={`font-bold text-sm ${s.cancelled ? 'line-through text-slate-500' : ''}`}>{s.groupName}</div>
        <div className={muted}>
          {teacherTitle(s.r)}
          {s.location ? ` • ${s.location}` : ''}
          {s.note ? ` • ${s.note}` : ''}
        </div>
      </div>
      <div className="text-end shrink-0 font-bold space-y-1">
        {showDay ? <div>{s.dateKey === addDays(todayKey, 1) ? 'بكرة' : dayName(s.dateKey)}</div> : null}
        <div className={muted}>{s.startTime}{s.endTime ? ` - ${s.endTime}` : ''}</div>
        {s.cancelled ? <span className={`${pill} ${ATT.ABSENT[1]}`}>اتلغت</span> : s.extra ? <span className={`${pill} ${ATT.EXCUSED[1]}`}>تعويضية</span> : null}
      </div>
    </li>
  );

  return (
    <AccountShell
      subtitle={person ? (person.self ? 'حساب الطالب' : 'متابعة ولي الأمر') : 'حسابي'}
      actions={
        <>
          <button type="button" onClick={refresh} aria-label="تحديث البيانات" className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-[var(--glass-bg-soft)] cursor-pointer">
            <RefreshCw className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => void signOutAccount()} aria-label="تسجيل الخروج" className="w-10 h-10 flex items-center justify-center rounded-full text-red-500 hover:bg-[var(--glass-bg-soft)] cursor-pointer">
            <LogOut className="w-4 h-4" />
          </button>
        </>
      }
    >
      {welcome.open && user ? <StudentWelcome user={user} onClose={welcome.close} /> : null}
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
          <StudentSupportSection user={user!} person={null} />
          <ChangePasswordCard user={user!} />
          <ShowWelcomeAgain onShow={welcome.show} />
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

          {records.some((r) => chargesOf(r).some(inReview)) ? (
            <section role="status" className="rounded-2xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-100 p-4 text-xs space-y-1">
              <div className="font-black text-sm">دفعتك قيد المراجعة</div>
              {records.flatMap((r) => chargesOf(r).filter(inReview).map((c) => (
                <div key={`${r.studentId}-${c.monthKey}`}>
                  {teacherTitle(r)} • {c.monthLabel}: {c.review?.status === 'waiting' ? 'الدخول هيتفتح بعد ما المدرس يقبل الإيصال.' : 'تقدر تدخل حصصك عادي لحد ما المدرس يراجع.'}
                </div>
              )))}
            </section>
          ) : null}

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
              <section className={`${accountCard} space-y-3`} aria-label="حصص النهارده">
                <h2 className="font-black text-sm flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-[var(--accent)]" /> حصص النهارده
                </h2>
                {coming.some((s) => s.dateKey === todayKey) ? (
                  <ul className="divide-y divide-[var(--glass-border)]">{coming.filter((s) => s.dateKey === todayKey).map((s) => sessionRow(s, false))}</ul>
                ) : (
                  none('مفيش حصص تانية النهارده.')
                )}
              </section>
              <section className={`${accountCard} space-y-3`} aria-label="الحصص الجاية">
                <h2 className="font-black text-sm">الحصص الجاية</h2>
                {coming.some((s) => s.dateKey > todayKey) ? (
                  <ul className="divide-y divide-[var(--glass-border)]">{coming.filter((s) => s.dateKey > todayKey).slice(0, 6).map((s) => sessionRow(s, true))}</ul>
                ) : (
                  none('المدرس لسه ما ضافش مواعيد.')
                )}
              </section>
              <TeacherMessages uid={uid} recordIds={(people ?? []).flatMap((p) => p.records.map((r) => r.studentId))} items={messages} className={accountCard} />
              <section className={`${accountCard} space-y-2`} aria-label="آخر الأخبار">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-black text-sm flex items-center gap-2"><Bell className="w-4 h-4 text-[var(--accent)]" /> آخر الأخبار</h2>
                  <button type="button" onClick={toggleNews} className="min-h-9 px-3 rounded-lg text-[11px] font-bold bg-[var(--glass-bg-soft)] cursor-pointer">{newsOff ? 'إظهار' : 'إخفاء'}</button>
                </div>
                {newsOff ? null : updates.length ? (
                  <ul className="space-y-1.5 text-xs">
                    {updates.map((n, i) => (
                      <li key={i} className="flex items-start justify-between gap-3">
                        <span dir="auto" className="min-w-0"><b className="block">{n.text}</b><span className={muted}>{n.who}</span></span>
                        <span className={`${muted} shrink-0`}>{formatDateDMY(n.at)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  none('مفيش جديد آخر أسبوع.')
                )}
                {newsOff || !week.length ? null : (
                  <p className={`${muted} pt-1`}>ملخص آخر 7 أيام: حضر {week.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length}، وغاب {week.filter((a) => a.status === 'ABSENT').length}.</p>
                )}
              </section>
              {person.self && cardOf(records) ? <AttendanceQr key={person.id} card={cardOf(records)!} teachers={records.length} /> : null}
              {homework.length ? (
                <section className={`${accountCard} space-y-2`} aria-label="واجبات قريبة">
                  <h2 className="font-black text-sm flex items-center gap-2"><BookOpen className="w-4 h-4 text-[var(--accent)]" /> واجبات قريبة</h2>
                  <ul className="divide-y divide-[var(--glass-border)] text-xs">
                    {homework.map((m) => (
                      <li key={m.id} className="py-2 flex items-center justify-between gap-3">
                        <span className="min-w-0"><b dir="auto" className="block">{m.title}</b><span className={muted}>{teacherTitle(m.r)}</span></span>
                        <span className="shrink-0 font-bold">{m.dueDate === todayKey ? 'النهارده' : formatDateDMY(m.dueDate as string)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {results.length ? (
                <section className={`${accountCard} space-y-2`} aria-label="آخر النتائج">
                  <h2 className="font-black text-sm flex items-center gap-2"><ClipboardList className="w-4 h-4 text-[var(--accent)]" /> آخر النتائج</h2>
                  <ul className="divide-y divide-[var(--glass-border)] text-xs">
                    {results.map((e) => (
                      <li key={`${e.r.studentId}-${e.id}`} className="py-2 flex items-center justify-between gap-3">
                        <span className="min-w-0"><b dir="auto" className="block">{e.title}</b><span className={muted}>{teacherTitle(e.r)}</span></span>
                        <span dir="ltr" className="shrink-0 font-black tabular-nums">{e.score} / {e.max}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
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
                    {r.active === false ? <p className="text-xs font-bold text-amber-700 dark:text-amber-300">متوقف مع المدرس ده. الحضور والدرجات والإيصالات القديمة محفوظة.</p> : null}
                    <p className={muted}>
                      {attendanceLine(r)}
                      {r.monthlyFee > 0 ? `الاشتراك الشهري ${money(r.monthlyFee, r.currency)} • ` : ''}
                      {owed(r).length ? `عليه ${money(owed(r).reduce((a, c) => a + c.amount, 0), r.currency)}` : 'لا توجد مبالغ مطلوبة'}
                    </p>
                    {person.self ? <StudentLessons identity={{ useSession: true, code: r.studentCode, studentId: r.studentId, teacherId: r.teacherId }} /> : null}
                  </>
                )
              )}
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
                const waiting = new Map(Object.entries(r.submitted ?? {}).map(([id, day]) => [id, `امتحان أونلاين يوم ${formatDateDMY(day)}`]));
                (handedIn[r.studentId] ?? []).forEach((x) => waiting.set(x.id, x.title));
                list.forEach(([id]) => waiting.delete(id));
                return block(
                  r,
                  <>
                    {Array.from(waiting, ([id, title]) => (
                      <div key={id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <span dir="auto" className="font-bold text-sm min-w-0">{title}</span>
                        <span className={`${muted} shrink-0`}>اتسلّم، والدرجة لسه ما اتعلنتش</span>
                      </div>
                    ))}
                    {list.length ? (
                      <ul className="divide-y divide-[var(--glass-border)]">
                        {list.map(([id, e]) => (
                          <li key={id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <div dir="auto" className="font-bold text-sm">{e.title}</div>
                              <div dir="auto" className={muted}>{e.groupName} • {formatDateDMY(e.date)}{e.notes ? ` • ${e.notes}` : ''}</div>
                            </div>
                            <span dir="ltr" className="font-black tabular-nums shrink-0">{e.score} / {e.max}</span>
                          </li>
                        ))}
                      </ul>
                    ) : waiting.size ? null : (
                      <p className={`${muted} flex items-center gap-1.5`}>
                        <ClipboardList className="w-4 h-4" /> مفيش درجات مسجّلة لسه.
                      </p>
                    )}
                    {person.self ? <StudentExams card={{ studentId: r.studentId, teacherId: r.teacherId, studentCode: r.studentCode, studentName: r.studentName }} onHandedIn={(items) => setHandedIn((prev) => ({ ...prev, [r.studentId]: items }))} /> : null}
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
                        {owed(r).length ? `المطلوب ${money(owed(r).reduce((a, c) => a + c.amount, 0), r.currency)}` : chargesOf(r).some(inReview) ? 'مفيش مبلغ مطلوب دلوقتي' : 'كل الاشتراكات مدفوعة'}
                      </p>
                      <ul className="divide-y divide-[var(--glass-border)]">{chargesOf(r).map((c) => chargeRow(r, c))}</ul>
                    </>
                  ) : (
                    none('لا توجد اشتراكات مسجّلة بعد.')
                  )
                )
              )
            : null}

          {section === 'support' ? <StudentSupportSection user={user!} person={person} studentCode={person?.self ? records[0]?.studentCode || agendas[records[0]?.studentId]?.studentCode : ''} /> : null}
          {paying ? (
            <PayTeacherDialog
              target={paying}
              onClose={() => setPaying(null)}
              // the page's own copy is written a moment after the receipt is stored
              onSent={() => window.setTimeout(refresh, 2500)}
            />
          ) : null}

          {section === 'security' ? (
            <>
              <ChangePasswordCard user={user!} />
              <ShowWelcomeAgain onShow={() => { welcome.show(); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
            </>
          ) : null}
        </>
      )}
    </AccountShell>
  );
}
