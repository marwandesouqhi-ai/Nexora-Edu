import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { renderStudentCardPng, withTitle } from '../lib/utils';
import {
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Download,
  GraduationCap,
  Loader2,
  LogOut,
  Moon,
  MoreVertical,
  Plus,
  RefreshCw,
  Sun,
  UserRound,
} from 'lucide-react';
import {
  fetchPortalCard,
  normalizePhone,
  redeemStudentInviteLink,
  resolveParentMagicLink,
  type PortalCard,
  type RedeemInviteResult,
} from '../lib/portalApi';
import { auth } from '../lib/firebase';
import { isEmailNotVerifiedError } from '../lib/emailVerificationApi';
import { logSecurityEvent } from '../lib/securityLog';
import { useDarkMode } from '../hooks/useDarkMode';
import { InstallAndNotifyBanner } from '../components/InstallAndNotifyBanner';
import { formatDateDMY, formatCairoDateTime } from '../lib/utils';
import { HelpCircle } from 'lucide-react';
import { StudentExams } from './StudentExams';
import { StudentRequestsSection } from '../marketplace/StudentRequestsSection';
import { StudentLessons } from './StudentLessons';
import { EducationBackground } from '../backgrounds/EducationBackground';

const StudentAuthModal = lazy(() =>
  import('../marketplace/StudentAuthModal').then((m) => ({ default: m.StudentAuthModal }))
);

interface SavedProfile {
  id: string;
  code: string;
  name: string;
}

const monthKeyNow = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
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

export function StudentPortal() {
  const [isDark, toggleDark] = useDarkMode();
  useEffect(() => {
    try {
      localStorage.removeItem('nexora_portal_profiles');
      localStorage.removeItem('nexora_portal_active');
    } catch {
      // Ignore storage restrictions; the portal no longer reads or writes these values.
    }
  }, []);
  const [sessionProfiles, setSessionProfiles] = useState<SavedProfile[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activePhone, setActivePhone] = useState<string>('');
  const [card, setCard] = useState<PortalCard | null>(null);
  const [adding, setAdding] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);

  const urlCode = useMemo(() => new URLSearchParams(window.location.search).get('c')?.toUpperCase() ?? '', []);
  const urlInvite = useMemo(() => new URLSearchParams(window.location.search).get('invite')?.trim() ?? '', []);
  const urlParent = useMemo(() => new URLSearchParams(window.location.search).get('parent')?.trim() ?? '', []);

  const [parentLoading, setParentLoading] = useState(Boolean(urlParent));
  const [parentError, setParentError] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [inviteDone, setInviteDone] = useState<RedeemInviteResult | null>(null);
  const [inviteDismissed, setInviteDismissed] = useState(false);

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
        setActiveId(c.studentCode || null);
        setAdding(false);
      })
      .catch(() => {
        if (!alive) return;
        setParentError('تعذر تحميل بيانات المتابعة — تحقق من الاتصال وحاول مرة أخرى.');
      })
      .finally(() => {
        if (alive) setParentLoading(false);
      });
    return () => { alive = false; };
  }, [urlParent]);

  const finishInviteRedeem = async () => {
    if (!urlInvite) return;
    setInviteBusy(true);
    setInviteError('');
    try {
      const res = await redeemStudentInviteLink(urlInvite);
      setInviteDone(res);
      setInviteOpen(false);
      try {
        const clean = new URL(window.location.href);
        clean.searchParams.delete('invite');
        window.history.replaceState({}, '', clean.toString());
      } catch {
        // Ignore history restriction
      }
    } catch (e) {
      // An unconfirmed email address: reopen the dialog on its "check your inbox" step.
      if (isEmailNotVerifiedError(e)) setInviteOpen(true);
      const msg = (e as { message?: string })?.message || 'تعذر تفعيل رابط الدعوة — اطلب رابطاً جديداً من مدرسك.';
      setInviteError(msg);
    } finally {
      setInviteBusy(false);
    }
  };

  const handleStartInvite = () => {
    if (auth.currentUser) {
      void finishInviteRedeem();
    } else {
      setInviteOpen(true);
    }
  };

  const onLoggedIn = (code: string, c: PortalCard, phone: string) => {
    const id = code.trim().toUpperCase();
    setSessionProfiles((prev) => [...prev.filter((p) => p.id !== id), { id, code: id, name: c.studentName }]);
    setCard(c);
    setActiveId(id);
    setActivePhone(phone);
    setAdding(false);
  };

  const logout = () => {
    setSessionProfiles([]);
    setAdding(false);
    setCard(null);
    setActiveId(null);
  };

  const showLogin = !card || adding;

  return (
    <div dir="rtl" className="min-h-screen bg-[var(--bg-base)] text-[var(--text-main)]">
      <EducationBackground screen="portal-card" />
      <header className="sticky top-0 z-20 bg-white/90 dark:bg-[var(--glass-bg)]/90 backdrop-blur border-b border-[var(--glass-border)]">
        <div className="max-w-2xl mx-auto px-4 h-14 flex items-center gap-2 sm:gap-3">
          <img src="/student-icon-192.png" alt="NexoraEDU" className="w-8 h-8 rounded-lg shadow-sm shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="font-black text-sm text-[var(--accent)] leading-tight truncate">NexoraEDU</div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">بوابة الطالب وولي الأمر</div>
          </div>

          {/* Desktop actions with clear Arabic labels */}
          <div className="hidden sm:flex items-center gap-1">
            {card && !adding ? (
              <button type="button" onClick={() => setAdding(true)} className="min-h-10 px-2.5 flex items-center gap-1 rounded-lg text-slate-500 dark:text-slate-300 hover:bg-[var(--glass-bg-soft)] cursor-pointer text-[11px] font-bold">
                <RefreshCw className="w-4 h-4" />
                <span>تحديث</span>
              </button>
            ) : null}
            <button type="button" onClick={() => setGuideOpen(true)} className="min-h-10 px-2.5 flex items-center gap-1 rounded-lg text-[var(--accent)] hover:bg-[var(--glass-bg-soft)] cursor-pointer text-[11px] font-bold">
              <HelpCircle className="w-4 h-4" />
              <span>مساعدة</span>
            </button>
            <button type="button" onClick={toggleDark} className="min-h-10 px-2.5 flex items-center gap-1 rounded-lg text-slate-500 dark:text-slate-300 hover:bg-[var(--glass-bg-soft)] cursor-pointer text-[11px] font-bold">
              {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
              <span>{isDark ? 'فاتح' : 'داكن'}</span>
            </button>
            {card ? (
              <button type="button" onClick={logout} className="min-h-10 px-2.5 flex items-center gap-1 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer text-[11px] font-bold">
                <LogOut className="w-4 h-4" />
                <span>خروج</span>
              </button>
            ) : null}
          </div>

          {/* Mobile compact header: Theme + single ⋯ menu */}
          <div className="sm:hidden flex items-center gap-1 relative">
            <button type="button" onClick={toggleDark} className="w-10 h-10 flex items-center justify-center rounded-full text-slate-600 dark:text-slate-300 hover:bg-[var(--glass-bg-soft)] cursor-pointer" title="تبديل المظهر" aria-label="تبديل المظهر">
              {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setHeaderMenuOpen((v) => !v)}
              aria-expanded={headerMenuOpen}
              aria-label="المزيد من الخيارات"
              className="w-10 h-10 flex items-center justify-center rounded-full text-slate-600 dark:text-slate-300 hover:bg-[var(--glass-bg-soft)] cursor-pointer"
            >
              <MoreVertical className="w-5 h-5" />
            </button>
            {headerMenuOpen ? (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setHeaderMenuOpen(false)} aria-hidden="true" />
                <div className="absolute end-0 top-12 z-40 w-48 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] shadow-xl p-1.5 space-y-1 text-xs font-bold">
                  {card && !adding ? (
                    <button
                      type="button"
                      onClick={() => { setHeaderMenuOpen(false); setAdding(true); }}
                      className="w-full min-h-10 px-3 rounded-xl flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>تحديث البيانات</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => { setHeaderMenuOpen(false); setGuideOpen(true); }}
                    className="w-full min-h-10 px-3 rounded-xl flex items-center gap-2 text-[var(--accent)] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <HelpCircle className="w-4 h-4" />
                    <span>تثبيت التطبيق والمساعدة</span>
                  </button>
                  {card ? (
                    <button
                      type="button"
                      onClick={() => { setHeaderMenuOpen(false); logout(); }}
                      className="w-full min-h-10 px-3 rounded-xl flex items-center gap-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>تسجيل الخروج</span>
                    </button>
                  ) : null}
                </div>
              </>
            ) : null}
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-5 space-y-4">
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
        {inviteDone ? (
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 p-5 space-y-2 text-center">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
            <h2 className="font-black text-base text-emerald-800 dark:text-emerald-200">تم ربط حسابك بنجاح 🎉</h2>
            <p className="text-sm text-emerald-700 dark:text-emerald-300">
              أهلاً يا <b>{inviteDone.studentName}</b> — حسابك الآن مربوط بملفك عند <b>{inviteDone.teacherName || 'مدرسك'}</b>
              {inviteDone.groupName ? ` (${inviteDone.groupName})` : ''}.
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              كودك الاحتياطي: <span dir="ltr" className="font-mono font-bold">{inviteDone.studentCode}</span>
            </p>
          </div>
        ) : null}
        {urlInvite && !inviteDone && !inviteDismissed ? (
          <div className={`${cardCls} border-2 border-[var(--accent)]/40 space-y-3 text-center`}>
            <div className="w-12 h-12 rounded-2xl bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center mx-auto">
              <GraduationCap className="w-6 h-6" />
            </div>
            <h2 className="font-black text-lg">تفعيل حساب الطالب</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              سجّل بحساب <b>Google</b> مرة واحدة فقط لربط ملفك وحصصك ودرجاتك واشتراكك عند مدرسك تلقائياً.
            </p>
            {inviteError ? (
              <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 rounded-xl p-2.5">{inviteError}</p>
            ) : null}
            <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
              <button
                type="button"
                onClick={handleStartInvite}
                disabled={inviteBusy}
                className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white font-bold text-sm flex items-center gap-2 disabled:opacity-60"
              >
                {inviteBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                <span>المتابعة وربط الحساب</span>
              </button>
              <button
                type="button"
                onClick={() => setInviteDismissed(true)}
                className="px-4 py-2.5 rounded-xl border border-[var(--glass-border)] text-sm font-bold text-slate-600 dark:text-slate-300"
              >
                الدخول بالكود بدلاً من ذلك
              </button>
            </div>
          </div>
        ) : null}
        {card?.readOnly && card?.role === 'PARENT' ? (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 px-3.5 py-2 text-xs font-bold text-amber-800 dark:text-amber-300 text-center">
            وضع متابعة ولي الأمر (للقراءة فقط) — بدون الحاجة لكلمة مرور أو كود
          </div>
        ) : null}
        {showLogin ? (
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
                <Dashboard card={card} phone={activePhone} />
                {activeId && activePhone && activeId.startsWith('STU-') ? (
                  <StudentLessons code={activeId} phone={activePhone} />
                ) : null}
              </>
            ) : null}
          </>
        )}
        <StudentRequestsSection />
        {inviteOpen ? (
          <Suspense fallback={null}>
            <StudentAuthModal
              open={inviteOpen}
              onClose={() => setInviteOpen(false)}
              title="سجّل دخولك لربط حسابك بمدرسك"
              onAuthenticated={() => {
                void finishInviteRedeem();
              }}
            />
          </Suspense>
        ) : null}
        <p className="text-center text-[11px] pb-4 flex items-center justify-center gap-3">
          <button type="button" onClick={() => setGuideOpen(true)} className="text-[var(--accent)] font-bold hover:underline">
            طريقة تثبيت التطبيق والإشعارات
          </button>
          <span className="text-slate-300">•</span>
          <a href="/privacy" className="text-slate-600 dark:text-slate-400 hover:text-[var(--accent)] hover:underline">سياسة الخصوصية</a>
        </p>
      </main>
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
        setError('البيانات غير مطابقة، أو لم يتم تفعيل البوابة لهذا الطالب بعد. تأكد من الكود والرقم أو اطلب من المدرس إرسال الرابط.');
      } else {
        failCountRef.current = 0;
        onLoggedIn(typed, verified, phone);
      }
    } catch {
      setError('تعذر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  const input =
    'w-full px-4 py-3 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-sm outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50';

  return (
    <form onSubmit={submit} className={`${cardCls} space-y-4 mt-6`}>
      <div className="text-center space-y-1">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center">
          <UserRound className="w-6 h-6" />
        </div>
        <h1 className="font-black text-lg">متابعة الطالب</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">بدون كلمة مرور — أدخل كود الطالب أو كود ولي الأمر مع رقم الهاتف المسجّل</p>
      </div>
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

/** The student's attendance card as one image they can show in class or save to the device. */
function AttendanceQr({ card }: { card: PortalCard }) {
  const [src, setSrc] = useState('');

  useEffect(() => {
    let live = true;
    renderStudentCardPng({
      id: card.studentId,
      teacherId: card.teacherId,
      joinCode: card.studentCode,
      fullName: card.studentName,
      gradeLevel: card.gradeLevel ?? '',
      studentUid: card.studentUid,
    })
      .then((url) => live && setSrc(url))
      .catch(() => live && setSrc(''));
    return () => {
      live = false;
    };
  }, [card]);

  if (!src) return null;
  return (
    <section className={`${cardCls} flex flex-col items-center gap-3`}>
      <img src={src} alt={`بطاقة QR للطالب ${card.studentName}`} className="w-full max-w-xs rounded-2xl" />
      <a
        href={src}
        download={`NexoraEDU_QR_${card.studentCode}.png`}
        className="w-full max-w-xs py-3 rounded-xl accent-btn text-sm font-black flex items-center justify-center gap-2"
      >
        <Download className="w-4 h-4" /> تحميل الكارت على جهازك
      </a>
    </section>
  );
}

function Dashboard({ card, phone }: { card: PortalCard; phone?: string }) {
  const currency = card.currency || 'ج.م';
  const now = monthKeyNow();

  // ---- subscription ----
  const subs = card.subs ?? {};
  const overdue = Object.entries(subs)
    .filter(([k, s]) => k < now && s.status !== 'PAID')
    .map(([k, s]) => ({ key: k, due: Math.max(0, s.amount - s.paid) }))
    .filter((x) => x.due > 0)
    .sort((a, b) => a.key.localeCompare(b.key));
  const current = subs[now];
  const currentDue = current ? Math.max(0, current.amount - current.paid) : card.monthlyFee ?? 0;
  const currentPaid = current?.status === 'PAID';
  const overdueTotal = overdue.reduce((s, x) => s + x.due, 0);
  const totalDue = overdueTotal + (currentPaid ? 0 : currentDue);
  const state: 'paid' | 'late' | 'due' = overdue.length > 0 ? 'late' : currentPaid ? 'paid' : 'due';
  const lastPayment = Object.entries(subs)
    .filter(([, s]) => s.paid > 0 && s.paidDate)
    .sort((a, b) => String(b[1].paidDate).localeCompare(String(a[1].paidDate)))[0];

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

  const updated = card.updatedAt?.toDate?.();

  const stateUi = {
    paid: { text: 'مدفوع', cls: 'accent-btn' },
    late: { text: 'متأخر', cls: 'bg-red-500 text-white' },
    due: { text: 'مستحق', cls: 'bg-amber-500 text-white' },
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
            <div dir="ltr" className="text-[11px] text-white/80 text-right font-mono tracking-wider">{card.studentCode}</div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-white/15 px-3 py-2">
            <div className="text-white/70 text-[10px]">المدرس</div>
            <div className="font-bold">{withTitle(card.teacherName)}{card.subject ? ` — ${card.subject}` : ''}</div>
          </div>
          <div className="rounded-xl bg-white/15 px-3 py-2">
            <div className="text-white/70 text-[10px]">المجموعة</div>
            <div className="font-bold">{card.groupName}{card.gradeLevel ? ` · ${card.gradeLevel}` : ''}</div>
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

      <AttendanceQr card={card} />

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
            {totalDue === 0 ? (
              <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                مدفوع بالكامل
              </span>
            ) : null}
          </div>
          <div className="rounded-xl bg-[var(--glass-bg-soft)] px-3 py-3">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">آخر دفعة</div>
            <div className="text-sm font-black">{lastPayment ? lastPayment[1].paidDate : '—'}</div>
            {lastPayment ? (
              <div className="text-[10px] text-slate-500 dark:text-slate-400">{monthName(lastPayment[0])} · {fmt(lastPayment[1].paid)} {currency}</div>
            ) : null}
          </div>
        </div>
        {overdue.length > 0 ? (
          <div className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-[#3D161E] rounded-xl p-3 space-y-1">
            <div className="font-bold">أشهر متأخرة</div>
            {overdue.map((o) => (
              <div key={o.key} className="flex justify-between">
                <span>{monthName(o.key)}</span>
                <span className="font-bold">{fmt(o.due)} {currency}</span>
              </div>
            ))}
          </div>
        ) : null}
        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          اشتراك {monthName(now)}: {currentPaid ? 'تم السداد بالكامل' : current?.status === 'PARTIAL' ? `مدفوع جزئياً — المتبقي ${fmt(currentDue)} ${currency}` : `لم يُسدد بعد (${fmt(currentDue)} ${currency})`}
        </div>
        <div className="pt-2 border-t border-[var(--glass-border)]">
          <a
            href="/payments-history"
            className="text-xs font-bold text-[#1D4ED8] dark:text-[#60A5FA] hover:underline inline-flex items-center gap-1.5"
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>سجل المدفوعات والإيصالات</span>
          </a>
        </div>
      </section>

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
              {att.slice(0, 12).map(([date, a]) => {
                const ui = ATT_LABEL[a.status] ?? {
                  text: a.status,
                  cls: 'bg-slate-100 text-slate-700 dark:bg-[var(--glass-bg-soft)] dark:text-slate-300',
                };
                return (
                  <div key={date} className="py-2 flex items-center justify-between text-xs">
                    <span dir="ltr" className="font-mono">{formatDateDMY(date)}</span>
                    <span className="text-slate-500 dark:text-slate-400">{a.checkIn ? `دخول ${a.checkIn}` : ''}</span>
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
        {exams.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد درجات مسجلة بعد.</p>
        ) : (
          <div className="space-y-2">
            {exams.slice(0, 15).map((e) => {
              const p = e.max > 0 ? Math.round((e.score / e.max) * 100) : 0;
              return (
                <div key={e.id} className="rounded-xl bg-[var(--glass-bg-soft)] px-3 py-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span dir="auto" className="font-bold">{e.title}</span>
                    <span className="font-black">{fmt(e.score)} / {fmt(e.max)}</span>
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

      <StudentExams card={card} phone={phone} />

      <p className="text-center text-[10px] text-slate-600 dark:text-slate-400 pb-6">
        {updated ? `آخر تحديث: ${formatCairoDateTime(updated)}` : 'بيانات للعرض فقط'}
      </p>
    </div>
  );
}
