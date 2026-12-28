import { useEffect, useMemo, useRef, useState } from 'react';
import { withTitle } from '../lib/utils';
import { AttendanceQr } from './AttendanceQr';
import {
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  GraduationCap,
  Loader2,
  LogOut,
  MessageSquare,
  Plus,
  Printer,
  RefreshCw,
} from 'lucide-react';
import {
  fetchPortalCard,
  normalizePhone,
  resolveParentMagicLink,
  type PortalCard,
} from '../lib/portalApi';
import { callErrorMessage } from '../lib/callErrors';
import { METHOD_LABEL, printReceipt } from '../lib/receipt';
import { PayTeacherDialog, type PayTarget } from './PayTeacherDialog';
import { logSecurityEvent } from '../lib/securityLog';
import { stopCodeAlerts } from '../lib/accountPush';
import { InstallAndNotifyBanner } from '../components/InstallAndNotifyBanner';
import { currencyLabel, formatDateDMY, formatCairoDateTime } from '../lib/utils';
import { HelpCircle } from 'lucide-react';
import { StudentExams } from './StudentExams';
import { StudentRequestsSection } from '../marketplace/StudentRequestsSection';
import { StudentLessons } from './StudentLessons';
import { MessageList } from './TeacherMessages';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { AccountAuthForm, useAccount } from '../components/AccountAuthForm';
import { SiteHeader } from '../components/SiteHeader';
import { SiteFooter } from '../components/SiteFooter';

interface SavedProfile {
  id: string;
  code: string;
  name: string;
}

/** The open login by code, kept for this tab only: a reload or another page of the site does not ask for the code again. */
interface OpenLogin {
  code: string;
  phone: string;
  card: PortalCard;
  at: number;
}
const OPEN_KEY = 'nexora_portal_open';
const OPEN_FRESH_MS = 10 * 60_000;
function saveOpen(login: OpenLogin | null) {
  try {
    if (login) sessionStorage.setItem(OPEN_KEY, JSON.stringify(login));
    else sessionStorage.removeItem(OPEN_KEY);
  } catch {
    // storage is off: the code is asked again
  }
}
function readOpen(): OpenLogin | null {
  const q = new URLSearchParams(window.location.search);
  if (q.has('parent') || q.has('c')) {
    saveOpen(null); // the link is about someone else
    return null;
  }
  if (q.get('tab') === 'account') return null;
  try {
    const login = JSON.parse(sessionStorage.getItem(OPEN_KEY) || 'null');
    return login?.card && login.code && login.phone ? login : null;
  } catch {
    return null;
  }
}

const monthKeyNow = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }).slice(0, 7);
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = (k: string) => `${AR_MONTHS[Number(k.split('-')[1]) - 1] ?? k} ${k.split('-')[0]}`;
const fmt = (n: number) => Number(n || 0).toLocaleString('en-US');

const ATT_LABEL: Record<string, { text: string; cls: string }> = {
  PRESENT: { text: 'حاضر', cls: 'bg-emerald-100 text-emerald-700 dark:bg-[var(--accent-soft)] dark:text-emerald-300' },
  LATE: { text: 'متأخر', cls: 'bg-amber-100 text-amber-700 dark:bg-[#3B2B0C] dark:text-amber-300' },
  ABSENT: { text: 'غائب', cls: 'bg-red-100 text-red-700 dark:bg-[#3D161E] dark:text-red-300' },
  EXCUSED: { text: 'بعذر', cls: 'bg-sky-100 text-sky-700 dark:bg-[#0E2A3A] dark:text-sky-300' },
};

const cardCls = 'rounded-2xl glass-card p-5';

const TABS = [
  { id: 'code', label: 'دخول بالكود', hint: 'بالكود ورقم الموبايل المسجّل عند المدرس، من غير كلمة مرور.' },
  { id: 'account', label: 'دخول بحسابي', hint: 'بالإيميل أو جوجل: كل مدرسينك وطلباتك في صفحة واحدة.' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function StudentPortal() {
  useEffect(() => {
    try {
      localStorage.removeItem('nexora_portal_profiles');
      localStorage.removeItem('nexora_portal_active');
    } catch {
      // Ignore storage restrictions; the portal no longer reads or writes these values.
    }
  }, []);
  const [open] = useState(readOpen);
  const [sessionProfiles, setSessionProfiles] = useState<SavedProfile[]>(open ? [{ id: open.code, code: open.code, name: open.card.studentName }] : []);
  const [activeId, setActiveId] = useState<string | null>(open?.code ?? null);
  const [activePhone, setActivePhone] = useState<string>(open?.phone ?? '');
  const [card, setCard] = useState<PortalCard | null>(open?.card ?? null);
  const [adding, setAdding] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const urlCode = useMemo(() => new URLSearchParams(window.location.search).get('c')?.toUpperCase() ?? '', []);
  const urlParent = useMemo(() => new URLSearchParams(window.location.search).get('parent')?.trim() ?? '', []);

  const [parentLoading, setParentLoading] = useState(Boolean(urlParent));
  const [parentError, setParentError] = useState('');

  // Auto-open view-only Parent Dashboard when arriving via ?parent=TOKEN
  useEffect(() => {
    if (!urlParent) return;
    let alive = true;
    setParentLoading(true);
    setParentError('');
    resolveParentMagicLink(urlParent)
      .then((c) => {
        if (!alive) return;
        if (!c) {
          setParentError('رابط المتابعة غير صالح أو تم إيقافه من المدرس.');
          return;
        }
        setCard(c);
        setActiveId(null);
        setAdding(false);
      })
      .catch(async (e) => {
        const text = await callErrorMessage(e);
        if (alive) setParentError(text);
      })
      .finally(() => {
        if (alive) setParentLoading(false);
      });
    return () => { alive = false; };
  }, [urlParent]);

  const onLoggedIn = (code: string, c: PortalCard, phone: string) => {
    const id = code.trim().toUpperCase();
    setSessionProfiles((prev) => [...prev.filter((p) => p.id !== id), { id, code: id, name: c.studentName }]);
    setCard(c);
    setActiveId(id);
    setActivePhone(phone);
    setAdding(false);
    saveOpen({ code: id, phone, card: c, at: Date.now() });
    if (urlCode) window.history.replaceState(window.history.state, '', '/portal'); // the link did its job
  };

  const logout = () => {
    setSessionProfiles([]);
    setAdding(false);
    setCard(null);
    setActiveId(null);
    setActivePhone('');
    saveOpen(null);
    stopCodeAlerts();
  };

  // a login kept for a while is shown at once, then brought up to date
  useEffect(() => {
    // a receipt waiting for the teacher is the one thing a reload is made to check
    const waiting = Object.values(open?.card.subs ?? {}).some((x) => x.review === 'pending_review' || x.review === 'waiting');
    if (!open || (!waiting && Date.now() - open.at < OPEN_FRESH_MS)) return;
    let alive = true;
    fetchPortalCard(open.code, open.phone)
      .then((c) => {
        if (!alive || readOpen()?.at !== open.at) return; // signed out or changed meanwhile
        if (c) onLoggedIn(open.code, c, open.phone);
        else logout();
      })
      .catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** A receipt was sent: the card is written a moment later. */
  const reload = () => {
    if (!activeId || !activePhone) return;
    window.setTimeout(() => {
      fetchPortalCard(activeId, activePhone)
        .then((c) => {
          if (c && readOpen()?.code === activeId) onLoggedIn(activeId, c, activePhone);
        })
        .catch(() => undefined);
    }, 2500);
  };

  const showLogin = !card || adding;
  const account = useAccount();
  const [tab, setTab] = useState<TabId>(() =>
    !urlCode && new URLSearchParams(window.location.search).get('tab') === 'account' ? 'account' : 'code'
  );
  const pickTab = (id: TabId) => {
    setTab(id);
    window.history.replaceState(window.history.state, '', `/portal?tab=${id}`);
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[var(--bg-base)] text-[var(--text-main)]">
      <EducationBackground screen="portal-card" />
      <SiteHeader />

      <main className={`${showLogin ? 'max-w-md py-8 sm:py-14' : 'max-w-2xl py-5'} mx-auto px-4 space-y-4 min-h-[60vh]`}>
        <div className="flex flex-wrap items-center gap-1">
          <h1 className="flex-1 font-black text-lg whitespace-nowrap">بوابة الطالب وولي الأمر</h1>
          {card && !adding && !urlParent ? (
            <button type="button" onClick={() => setAdding(true)} className="min-h-11 px-3 flex items-center gap-1.5 rounded-xl hover:bg-[var(--glass-bg-soft)] cursor-pointer text-xs font-bold text-[var(--text-muted)]">
              <RefreshCw className="w-4 h-4" />
              <span>تحديث</span>
            </button>
          ) : null}
          <button type="button" onClick={() => setGuideOpen(true)} className="min-h-11 px-3 flex items-center gap-1.5 rounded-xl hover:bg-[var(--glass-bg-soft)] cursor-pointer text-xs font-bold text-[var(--accent)]">
            <HelpCircle className="w-4 h-4" />
            <span>مساعدة</span>
          </button>
          {card ? (
            <button type="button" onClick={logout} className="min-h-11 px-3 flex items-center gap-1.5 rounded-xl hover:bg-[var(--glass-bg-soft)] cursor-pointer text-xs font-bold text-red-600 dark:text-red-400">
              <LogOut className="w-4 h-4" />
              <span>خروج</span>
            </button>
          ) : null}
        </div>
        <InstallAndNotifyBanner
          externalGuideOpen={guideOpen}
          onCloseExternalGuide={() => setGuideOpen(false)}
        />
        {parentLoading ? (
          <div className={`${cardCls} flex flex-col items-center justify-center py-10 gap-3 text-slate-600 dark:text-slate-300`}>
            <Loader2 className="w-7 h-7 animate-spin text-[var(--accent)]" />
            <p className="text-sm font-bold">جاري فتح لوحة متابعة ولي الأمر...</p>
          </div>
        ) : null}
        {parentError ? (
          <div role="alert" className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-4 text-sm text-red-700 dark:text-red-300 font-bold text-center">
            {parentError}
          </div>
        ) : null}
        {card?.readOnly && card?.role === 'PARENT' ? (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 px-3.5 py-2 text-xs font-bold text-amber-800 dark:text-amber-300 text-center">
            متابعة ولي الأمر: الحضور والدرجات والمدفوعات والرسايل، للقراءة فقط.
          </div>
        ) : null}
        {showLogin && !urlParent && !adding ? (
          <div className="space-y-2">
            <div role="tablist" aria-label="طريقة الدخول" className="grid grid-cols-2 gap-1 p-1 rounded-2xl glass-card">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`portal-tab-${t.id}`}
                  aria-selected={tab === t.id}
                  aria-controls="portal-login"
                  onClick={() => pickTab(t.id)}
                  className={`min-h-11 rounded-xl text-sm font-black cursor-pointer transition ${tab === t.id ? 'accent-btn' : 'text-[var(--text-muted)] hover:text-[var(--accent)]'}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <p className="text-center text-xs text-[var(--text-muted)]">{TABS.find((t) => t.id === tab)?.hint}</p>
          </div>
        ) : null}
        {showLogin && !urlParent && !adding && tab === 'account' ? (
          <div id="portal-login" role="tabpanel" aria-labelledby="portal-tab-account">
            <AccountTab account={account} />
          </div>
        ) : showLogin ? (
          <LoginForm
            initialCode={urlCode || sessionProfiles.find((p) => p.id === activeId)?.code || ''}
            initialPhone=""
            canCancel={Boolean(card)}
            onCancel={() => setAdding(false)}
            onLoggedIn={onLoggedIn}
          />
        ) : (
          <>
            {card && !adding ? (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="min-h-11 px-4 py-2 rounded-full text-xs font-bold border border-dashed border-[var(--glass-border)] text-slate-500 dark:text-slate-300 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> طالب آخر
              </button>
            ) : null}
            {card ? (
              <>
                <Dashboard card={card} phone={activePhone} onPaid={reload} />
                {activeId && activePhone && activeId.startsWith('STU-') ? (
                  <StudentLessons identity={{ code: activeId, phone: activePhone }} />
                ) : null}
              </>
            ) : null}
          </>
        )}
        {account.user ? <StudentRequestsSection /> : null}
        <a
          href="/account"
          className={`${cardCls} flex items-center justify-between gap-3 hover:border-[var(--accent-border)] transition`}
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5" />
            </span>
            <span className="min-w-0">
              <span className="block font-black text-sm">الدعم الفني / تقديم شكوى</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">افتح حسابك لإرسال تذكرة دعم ومتابعة رد فريق الإدارة</span>
            </span>
          </span>
          <span className="min-h-9 px-3.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-bold inline-flex items-center shrink-0">
            تقديم طلب
          </span>
        </a>
        <p className="text-center text-[11px] pb-4 flex items-center justify-center gap-3">
          <button type="button" onClick={() => setGuideOpen(true)} className="min-h-11 text-[var(--accent)] font-bold hover:underline">
            طريقة تثبيت التطبيق والإشعارات
          </button>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}

/** Sign-in with an account; whoever signs in here continues on the account page. */
function AccountTab({ account: { user, verified } }: { account: ReturnType<typeof useAccount> }) {
  const signingIn = useRef(false);
  const ready = Boolean(user && verified);
  useEffect(() => {
    if (user === undefined) return;
    if (!ready) signingIn.current = true;
    else if (signingIn.current) window.location.assign('/account');
  }, [user, ready]);

  if (user === undefined) {
    return (
      <div className={`${cardCls} py-10 flex justify-center`}>
        <Loader2 role="status" aria-label="جارٍ التحميل" className="w-6 h-6 animate-spin text-[var(--accent)]" />
      </div>
    );
  }
  if (user && ready) {
    return (
      <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3`}>
        <span className="min-w-0">
          <span className="block font-black text-sm">أنت داخل بحسابك</span>
          <span dir="ltr" className="block text-xs text-[var(--text-muted)] truncate">{user.email}</span>
        </span>
        <a href="/account" className="min-h-11 px-5 rounded-xl accent-btn text-xs font-bold inline-flex items-center shrink-0">افتح حسابي</a>
      </div>
    );
  }
  return (
    <div className={cardCls}>
      <AccountAuthForm user={user} startWith="signin" onVerified={() => window.location.assign('/account')} />
    </div>
  );
}

function LoginForm({
  initialCode,
  initialPhone,
  canCancel,
  onCancel,
  onLoggedIn,
}: {
  initialCode: string;
  initialPhone: string;
  canCancel: boolean;
  onCancel: () => void;
  onLoggedIn: (id: string, card: PortalCard, phone: string) => void;
}) {
  const [code, setCode] = useState(initialCode);
  const [phone, setPhone] = useState(initialPhone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const failCountRef = useRef(0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const typed = code.trim().toUpperCase();
    if (!typed || !normalizePhone(phone)) {
      setError('أدخل كود الطالب أو ولي الأمر ورقم هاتف صحيح (10 أرقام على الأقل).');
      return;
    }
    setBusy(true);
    try {
      const c = await fetchPortalCard(typed, phone);
      const verified = c;
      if (!verified) {
        failCountRef.current += 1;
        void logSecurityEvent({
          eventType: 'PORTAL_LOOKUP_FAILED',
          severity: failCountRef.current >= 3 ? 'HIGH' : 'LOW',
          portal: 'student_portal',
          targetResource: 'portal_cards',
          action: 'فشل الاستعلام في بوابة الطالب',
          details: `كود الطالب: ${code.trim().toUpperCase()} — عدد المحاولات الفاشلة بالجلسة: ${failCountRef.current}`,
        });
        setError('الكود أو رقم الموبايل مش مطابق للمسجّل عند المدرس. راجعهم، أو اطلب من المدرس يبعتلك الرابط.');
      } else {
        failCountRef.current = 0;
        onLoggedIn(typed, verified, phone);
      }
    } catch (e) {
      setError(await callErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const input =
    'w-full px-4 py-3 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-sm outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50';

  return (
    <form id="portal-login" role={canCancel ? undefined : 'tabpanel'} aria-labelledby={canCancel ? undefined : 'portal-tab-code'} onSubmit={submit} className={`${cardCls} space-y-4`}>
      <label className="block space-y-1.5">
        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">كود الطالب أو ولي الأمر</span>
        <input
          dir="ltr"
          className={`${input} text-left tracking-wider`}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="STU-XXXXX"
          autoCapitalize="characters"
          autoComplete="off"
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">رقم هاتف الطالب أو ولي الأمر</span>
        <input
          dir="ltr"
          type="tel"
          inputMode="tel"
          className={`${input} text-left`}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="01XXXXXXXXX"
          autoComplete="tel"
        />
      </label>
      {error ? (
        <div role="alert" className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs leading-relaxed">{error}</div>
      ) : null}
      <div className="flex gap-2">
        <button
          disabled={busy}
          className="flex-1 py-3 rounded-xl accent-btn text-sm font-black flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          عرض بيانات الطالب
        </button>
        {canCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-3 rounded-xl border border-[var(--glass-border)] text-xs font-bold text-slate-600 dark:text-slate-300"
          >
            رجوع
          </button>
        ) : null}
      </div>
    </form>
  );
}

function Dashboard({ card, phone, onPaid }: { card: PortalCard; phone?: string; onPaid: () => void }) {
  const parent = card.role === 'PARENT';
  const [paying, setPaying] = useState<PayTarget | null>(null);
  const [handedIn, setHandedIn] = useState<{ id: string; title: string }[]>([]);
  const currency = currencyLabel(card.currency);
  const now = monthKeyNow();

  // ---- subscription ----
  // One subscription a month whatever the groups, paid in full or not at all. `group` marks a paid group charge of the
  // earlier design, kept for its receipt.
  const subs = Object.entries(card.subs ?? {}).map(([key, s]) => ({ key, month: key.slice(0, 7), ...s }));
  // a receipt under review is not owed, and a stopped student gets no new month
  const reviewing = subs.filter((s) => s.status !== 'PAID' && (s.review === 'pending_review' || s.review === 'waiting'));
  const unpaid = subs.filter((s) => s.status !== 'PAID' && s.amount > 0 && !reviewing.includes(s));
  const overdue = unpaid.filter((s) => s.month < now).sort((a, b) => a.month.localeCompare(b.month));
  const issued = subs.some((s) => s.month === now && !s.group);
  const currentDue = unpaid.filter((s) => s.month === now).reduce((sum, s) => sum + s.amount, 0) + (issued || card.active === false ? 0 : card.monthlyFee ?? 0);
  const totalDue = overdue.reduce((sum, s) => sum + s.amount, 0) + currentDue;
  const stopped = card.active === false && !issued;
  const state = overdue.length > 0 ? 'late' : currentDue > 0 ? 'due' : reviewing.length > 0 ? 'review' : stopped ? 'stopped' : 'paid';
  const paid = subs.filter((s) => s.status === 'PAID' && s.amount > 0).sort((a, b) => String(b.paidDate).localeCompare(String(a.paidDate)));
  const lastPayment = paid.find((s) => s.paidDate);
  const rejected = unpaid.filter((s) => s.review === 'rejected');
  // months to pay for from here; the current one can be asked for before its charge is written
  const login = !parent && phone && card.studentCode ? { code: card.studentCode, phone } : null;
  const toPay = !login || card.active === false ? [] : [
    ...overdue.filter((s) => !s.group),
    ...unpaid.filter((s) => s.month === now && !s.group),
    ...(!issued && (card.monthlyFee ?? 0) > 0 ? [{ key: now, month: now, amount: card.monthlyFee ?? 0, review: null }] : []),
  ];
  const pay = (month: string, amount: number) => login && setPaying({
    teacherId: card.teacherId, studentId: card.studentId, title: withTitle(card.teacherName), groups: (card.groupNames?.length ? card.groupNames : [card.groupName ?? '']).join('، '),
    monthKey: month, monthLabel: monthName(month), amount, currency, login,
  });

  // ---- attendance ----
  const att = Object.entries(card.attendance ?? {}).sort((a, b) => b[0].localeCompare(a[0]));
  const present = att.filter(([, a]) => a.status === 'PRESENT' || a.status === 'LATE').length;
  const absent = att.filter(([, a]) => a.status === 'ABSENT').length;
  const excused = att.filter(([, a]) => a.status === 'EXCUSED').length;
  const pct = att.length ? Math.round((present / att.length) * 100) : null;

  // ---- exams ----
  const exams = Object.entries(card.exams ?? {})
    .map(([id, e]) => ({ id, ...e }))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  // handed in and not published: from the card, and from the exam list once it is opened
  const waiting = new Map<string, string>(Object.entries(card.submitted ?? {}).map(([id, day]) => [id, `امتحان أونلاين يوم ${formatDateDMY(day)}`]));
  handedIn.forEach((x) => waiting.set(x.id, x.title));
  exams.forEach((e) => waiting.delete(e.id));

  const updated = card.updatedAt?._seconds;

  const stateUi = {
    paid: { text: 'مدفوع', cls: 'accent-btn' },
    late: { text: 'متأخر', cls: 'bg-red-500 text-white' },
    due: { text: 'غير مدفوع', cls: 'bg-amber-500 text-white' },
    review: { text: 'قيد المراجعة', cls: 'bg-amber-500 text-white' },
    stopped: { text: 'متوقف', cls: 'bg-slate-500 text-white' },
  }[state];

  return (
    <div className="space-y-4">
      {/* Header */}
      <section className="rounded-2xl p-5 text-white bg-gradient-to-br from-[var(--accent-from)] to-[var(--accent-to)] space-y-3">
        <div className="flex items-start gap-3">
          <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
            <GraduationCap className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h2 className="font-black text-lg leading-tight">{card.studentName}</h2>
            {card.studentCode ? <div dir="ltr" className="text-[11px] text-white/80 text-right font-mono tracking-wider">{card.studentCode}</div> : null}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-white/15 px-3 py-2">
            <div className="text-white/70 text-[10px]">المدرس</div>
            <div className="font-bold">{withTitle(card.teacherName)}{card.subject ? ` — ${card.subject}` : ''}</div>
          </div>
          <div className="rounded-xl bg-white/15 px-3 py-2">
            <div className="text-white/70 text-[10px]">المجموعة</div>
            <div className="font-bold">{card.groupNames?.length ? card.groupNames.join('، ') : card.groupName}{card.gradeLevel ? ` · ${card.gradeLevel}` : ''}</div>
          </div>
        </div>
        {card.schedule && card.schedule.length > 0 ? (
          <div className="flex items-start gap-2 text-xs rounded-xl bg-white/15 px-3 py-2">
            <CalendarDays className="w-4 h-4 mt-0.5 shrink-0" />
            <div className="space-y-0.5">
              {card.schedule.map((s) => (
                <div key={s} className="font-bold">{s}</div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {parent ? null : <AttendanceQr card={{ id: card.studentId, teacherId: card.teacherId, fullName: card.studentName, gradeLevel: card.gradeLevel, cardId: card.cardId, studentUid: card.studentUid }} />}

      {/* Subscription */}
      <section className={`${cardCls} space-y-3`}>
        <div className="flex items-center justify-between">
          <h3 className="font-black text-sm flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[var(--accent)]" /> حالة الاشتراك
          </h3>
          <span className={`px-3 py-1 rounded-full text-xs font-black ${stateUi.cls}`}>{stateUi.text}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-[var(--glass-bg-soft)] px-3 py-3">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">المبلغ المستحق</div>
            <div className={`text-xl font-black ${totalDue > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {fmt(totalDue)} <span className="text-xs font-bold">{currency}</span>
            </div>
            {state === 'paid' ? (
              <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                مدفوع بالكامل
              </span>
            ) : null}
          </div>
          <div className="rounded-xl bg-[var(--glass-bg-soft)] px-3 py-3">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">آخر دفعة</div>
            <div className="text-sm font-black">{lastPayment?.paidDate ? formatDateDMY(lastPayment.paidDate) : '—'}</div>
            {lastPayment ? (
              <div className="text-[10px] text-slate-500 dark:text-slate-400">{monthName(lastPayment.month)} · {fmt(lastPayment.amount)} {currency}</div>
            ) : null}
          </div>
        </div>
        {overdue.length > 0 ? (
          <div className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-[#3D161E] rounded-xl p-3 space-y-1">
            <div className="font-bold">أشهر متأخرة</div>
            {overdue.map((o) => (
              <div key={o.key} className="flex justify-between">
                <span>{monthName(o.month)}</span>
                <span className="font-bold">{fmt(o.amount)} {currency}</span>
              </div>
            ))}
          </div>
        ) : null}
        {reviewing.length > 0 ? (
          <div className="text-xs font-bold text-amber-800 dark:text-amber-300">
            إيصال {reviewing.map((s) => monthName(s.month)).join('، ')} وصل للمدرس ومستني مراجعته. مش محتاج تدفع تاني.
          </div>
        ) : null}
        {card.active === false ? (
          <div className="text-xs font-bold text-amber-800 dark:text-amber-300">الطالب متوقف مع المدرس ده، ومفيش اشتراك جديد عليه.</div>
        ) : null}
        {stopped || (currentDue === 0 && reviewing.some((s) => s.month === now)) ? null : (
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            اشتراك {monthName(now)}: {currentDue === 0 ? 'مدفوع' : `غير مدفوع (${fmt(currentDue)} ${currency})`}
          </div>
        )}
        {rejected.map((s) => (
          <div key={s.key} className="text-xs font-bold text-red-700 dark:text-red-300">إيصال {monthName(s.month)} مرفوض{s.reason ? `: ${s.reason}` : ''}</div>
        ))}
        {toPay.map((s) => (
          <button key={s.key} type="button" onClick={() => pay(s.month, s.amount)} className="w-full min-h-11 rounded-xl accent-btn text-sm font-black cursor-pointer">
            {s.review === 'rejected' ? 'ارفع إيصال جديد عن' : 'ادفع وارفع إيصال'} {monthName(s.month)}
          </button>
        ))}
      </section>
      {paying ? <PayTeacherDialog target={paying} onClose={() => setPaying(null)} onSent={onPaid} /> : null}

      {/* Payments the teacher recorded */}
      <section className={`${cardCls} space-y-2`} aria-label="سجل المدفوعات">
        <h3 className="font-black text-sm flex items-center gap-2">
          <Printer className="w-4 h-4 text-[var(--accent)]" /> سجل المدفوعات
        </h3>
        {paid.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">مفيش مدفوعات مسجّلة لسه.</p>
        ) : (
          <ul className="divide-y divide-[var(--glass-border)]">
            {paid.map((s) => (
              <li key={s.key} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-bold">{monthName(s.month)} · {fmt(s.amount)} {currency}</div>
                  <div className="text-slate-500 dark:text-slate-400">{[METHOD_LABEL[s.method ?? ''], s.paidDate ? formatDateDMY(s.paidDate) : ''].filter(Boolean).join(' · ')}</div>
                  {s.receipt ? <div className="text-slate-500 dark:text-slate-400">رقم الإيصال: <bdi dir="ltr">{s.receipt}</bdi></div> : null}
                </div>
                {s.receipt ? (
                  <button
                    type="button"
                    aria-label={`طباعة إيصال ${monthName(s.month)}`}
                    onClick={() =>
                      printReceipt({
                        receiptNumber: s.receipt as string, studentName: card.studentName, teacherName: card.teacherName ?? '', subject: card.subject,
                        groupName: s.group ?? card.groupName, monthKey: s.month, originalAmount: s.original ?? s.amount, discount: s.discount ?? 0,
                        amount: s.amount, method: s.method ?? null, paidDate: s.paidDate ?? null,
                      })
                    }
                    className="w-11 h-11 shrink-0 rounded-xl bg-[var(--glass-bg-soft)] flex items-center justify-center cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Messages from the teacher */}
      {card.messages?.length ? (
        <section className={`${cardCls} space-y-2`} aria-label="رسايل المدرس">
          <h3 className="font-black text-sm flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[var(--accent)]" /> رسايل المدرس
          </h3>
          <MessageList items={card.messages} />
        </section>
      ) : null}

      {/* Attendance */}
      <section className={`${cardCls} space-y-3`}>
        <div className="flex items-center justify-between">
          <h3 className="font-black text-sm flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[var(--accent)]" /> سجل الحضور
          </h3>
          {pct !== null ? <span className="text-sm font-black text-[var(--accent)]">{fmt(pct)}%</span> : null}
        </div>
        {att.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد سجلات حضور بعد.</p>
        ) : (
          <>
            <div className="h-2 rounded-full bg-slate-200 dark:bg-[var(--glass-bg)] overflow-hidden">
              <div className="h-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              حاضر {fmt(present)} · غائب {fmt(absent)} · بعذر {fmt(excused)} (من {fmt(att.length)} حصة)
            </div>
            <div className="divide-y divide-[var(--glass-border)]">
              {att.slice(0, 12).map(([key, a]) => {
                const ui = ATT_LABEL[a.status] ?? {
                  text: a.status,
                  cls: 'bg-slate-100 text-slate-700 dark:bg-[var(--glass-bg-soft)] dark:text-slate-300',
                };
                return (
                  <div key={key} className="py-2 flex items-center justify-between text-xs">
                    <span>{formatDateDMY(key.slice(0, 10))}</span>
                    <span className="text-slate-500 dark:text-slate-400">{(card.groupNames?.length ?? 0) > 1 && a.group ? `${a.group} ` : ''}{a.checkIn ? `دخول ${a.checkIn}` : ''}</span>
                    <span className={`px-2.5 py-0.5 rounded-full font-bold ${ui.cls}`}>{ui.text}</span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Exams */}
      <section className={`${cardCls} space-y-3`}>
        <h3 className="font-black text-sm flex items-center gap-2">
          <ClipboardList className="w-4 h-4 text-[var(--accent)]" /> درجات الامتحانات
        </h3>
        {Array.from(waiting, ([id, title]) => (
          <div key={id} className="rounded-xl bg-[var(--glass-bg-soft)] px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
            <span dir="auto" className="font-bold">{title}</span>
            <span className="shrink-0 text-slate-500 dark:text-slate-400">اتسلّم، والدرجة لسه ما اتعلنتش</span>
          </div>
        ))}
        {exams.length === 0 ? (
          waiting.size ? null : <p className="text-xs text-slate-500 dark:text-slate-400">مفيش درجات مسجّلة لسه.</p>
        ) : (
          <div className="space-y-2">
            {exams.slice(0, 15).map((e) => {
              const p = e.max > 0 ? Math.round((e.score / e.max) * 100) : 0;
              return (
                <div key={e.id} className="rounded-xl bg-[var(--glass-bg-soft)] px-3 py-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span dir="auto" className="font-bold">{e.title}</span>
                    <span dir="ltr" className="font-black">{fmt(e.score)} / {fmt(e.max)}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-slate-200 dark:bg-[var(--glass-bg)] overflow-hidden">
                    <div className={`h-full ${p >= 50 ? 'bg-[var(--accent)]' : 'bg-red-500'}`} style={{ width: `${Math.min(100, p)}%` }} />
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">{formatDateDMY(e.date)}</div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <StudentExams card={card} phone={phone} onHandedIn={setHandedIn} />

      {updated ? <p className="text-center text-[10px] text-slate-600 dark:text-slate-400 pb-6">آخر تحديث: {formatCairoDateTime(updated * 1000)}</p> : null}
    </div>
  );
}
