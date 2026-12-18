import { useEffect, useMemo, useRef, useState } from 'react';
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
  Plus,
  RefreshCw,
  Sun,
  UserRound,
} from 'lucide-react';
import { fetchPortalCard, proofId, type PortalCard } from '../lib/portalApi';
import { logSecurityEvent } from '../lib/securityLog';
import { useDarkMode } from '../hooks/useDarkMode';
import { InstallAndNotifyBanner } from '../components/InstallAndNotifyBanner';
import { AdBannerSlot } from '../components/ads/AdBannerSlot';
import { HelpCircle } from 'lucide-react';
import { StudentExams } from './StudentExams';

interface SavedProfile {
  id: string; // proof id (hash) — the phone number itself is never stored
  code: string;
  name: string;
}

const PROFILES_KEY = 'nexora_portal_profiles';
const ACTIVE_KEY = 'nexora_portal_active';

function loadProfiles(): SavedProfile[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PROFILES_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}
function saveProfiles(list: SavedProfile[]) {
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(list));
  } catch {
    /* private mode */
  }
}

const monthKeyNow = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = (k: string) => `${AR_MONTHS[Number(k.split('-')[1]) - 1] ?? k} ${k.split('-')[0]}`;
const fmt = (n: number) => n.toLocaleString('ar-EG');

const ATT_LABEL: Record<string, { text: string; cls: string }> = {
  PRESENT: { text: 'حاضر', cls: 'bg-emerald-100 text-emerald-700 dark:bg-[#0B352A] dark:text-emerald-300' },
  LATE: { text: 'متأخر', cls: 'bg-amber-100 text-amber-700 dark:bg-[#3B2B0C] dark:text-amber-300' },
  ABSENT: { text: 'غائب', cls: 'bg-red-100 text-red-700 dark:bg-[#3D161E] dark:text-red-300' },
  EXCUSED: { text: 'بعذر', cls: 'bg-sky-100 text-sky-700 dark:bg-[#0E2A3A] dark:text-sky-300' },
};

const cardCls = 'rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] p-5';

export function StudentPortal() {
  const [isDark, toggleDark] = useDarkMode();
  const [profiles, setProfiles] = useState<SavedProfile[]>(loadProfiles);
  const [activeId, setActiveId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_KEY);
    } catch {
      return null;
    }
  });
  const [card, setCard] = useState<PortalCard | null>(null);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [lastPhone, setLastPhone] = useState('');

  const urlCode = useMemo(() => new URLSearchParams(window.location.search).get('c')?.toUpperCase() ?? '', []);

  const open = async (id: string) => {
    setLoading(true);
    try {
      const found = await fetchPortalCard(id);
      const code = profiles.find((p) => p.id === id)?.code;
      const c = found && (!code || String(found.studentCode).toUpperCase() === code.toUpperCase()) ? found : null;
      if (c) {
        setCard(c);
        setActiveId(id);
        try {
          localStorage.setItem(ACTIVE_KEY, id);
        } catch {
          /* ignore */
        }
      } else {
        // card removed / phone changed → forget this profile
        setProfiles((prev) => {
          const next = prev.filter((p) => p.id !== id);
          saveProfiles(next);
          return next;
        });
        setCard(null);
        setActiveId(null);
      }
    } catch {
      /* offline: keep whatever is shown */
    } finally {
      setLoading(false);
    }
  };

  // Auto-open: the profile matching ?c= if saved, otherwise the last active one.
  useEffect(() => {
    const match = urlCode ? profiles.find((p) => p.code === urlCode) : null;
    const target = match?.id ?? (urlCode ? null : activeId);
    if (target) void open(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onLoggedIn = (id: string, c: PortalCard, phone: string) => {
    const next = [...profiles.filter((p) => p.id !== id), { id, code: c.studentCode, name: c.studentName }];
    setProfiles(next);
    saveProfiles(next);
    setCard(c);
    setActiveId(id);
    setLastPhone(phone);
    setAdding(false);
    try {
      localStorage.setItem(ACTIVE_KEY, id);
    } catch {
      /* ignore */
    }
  };

  const logout = () => {
    setProfiles([]);
    saveProfiles([]);
    setCard(null);
    setActiveId(null);
    try {
      localStorage.removeItem(ACTIVE_KEY);
    } catch {
      /* ignore */
    }
  };

  const showLogin = !card || adding;

  return (
    <div dir="rtl" className="min-h-screen bg-[#F4F7F9] dark:bg-[#0D1318] text-slate-900 dark:text-[#F8FAFC]">
      <header className="sticky top-0 z-20 bg-white/90 dark:bg-[#131D27]/90 backdrop-blur border-b border-slate-200 dark:border-[#243447]">
        <div className="max-w-2xl mx-auto px-4 h-14 flex items-center gap-3">
          <img src="/icon-192.png" alt="NexoraEDU" className="w-8 h-8 rounded-lg" />
          <div className="flex-1 min-w-0">
            <div className="font-black text-sm text-[#047857] dark:text-[#34D399] leading-tight">NexoraEDU</div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">بوابة الطالب وولي الأمر</div>
          </div>
          {card && !adding ? (
            <button onClick={() => activeId && open(activeId)} className="p-2 rounded-lg text-slate-500" title="تحديث">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          ) : null}
          <button onClick={() => setGuideOpen(true)} className="p-2 rounded-lg text-[#06B6D4]" title="تثبيت التطبيق والإشعارات">
            <HelpCircle className="w-4 h-4" />
          </button>
          <button onClick={toggleDark} className="p-2 rounded-lg text-slate-500" title="تبديل المظهر">
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>
          {profiles.length > 0 ? (
            <button onClick={logout} className="p-2 rounded-lg text-red-500" title="خروج">
              <LogOut className="w-4 h-4" />
            </button>
          ) : null}
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-5 space-y-4">
        <InstallAndNotifyBanner
          externalGuideOpen={guideOpen}
          onCloseExternalGuide={() => setGuideOpen(false)}
        />
        {showLogin ? (
          <LoginForm
            initialCode={urlCode}
            initialPhone={lastPhone}
            canCancel={Boolean(card)}
            onCancel={() => setAdding(false)}
            onLoggedIn={onLoggedIn}
          />
        ) : (
          <>
            {profiles.length > 1 || profiles.length === 1 ? (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {profiles.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => open(p.id)}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold border ${
                      p.id === activeId
                        ? 'bg-[#10B981] border-[#10B981] text-white'
                        : 'bg-white dark:bg-[#131D27] border-slate-200 dark:border-[#243447] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {p.name}
                  </button>
                ))}
                <button
                  onClick={() => setAdding(true)}
                  className="shrink-0 px-3 py-1.5 rounded-full text-xs font-bold border border-dashed border-slate-300 dark:border-[#243447] text-slate-500 flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> طالب آخر
                </button>
              </div>
            ) : null}
            {card ? (
              <>
                <Dashboard card={card} />
                <AdBannerSlot placement="student_portal" />
              </>
            ) : null}
          </>
        )}
        <p className="text-center text-[11px] pb-4 flex items-center justify-center gap-3">
          <button type="button" onClick={() => setGuideOpen(true)} className="text-[#06B6D4] font-bold hover:underline">
            طريقة تثبيت التطبيق والإشعارات
          </button>
          <span className="text-slate-300">•</span>
          <a href="/privacy" className="text-slate-600 dark:text-slate-400 hover:text-[#10B981] hover:underline">سياسة الخصوصية</a>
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
    const id = await proofId(code, phone);
    if (!code.trim() || !id) {
      setError('أدخل كود الطالب أو ولي الأمر ورقم هاتف صحيح (10 أرقام على الأقل).');
      return;
    }
    setBusy(true);
    try {
      const found = await fetchPortalCard(id);
      // The card id already proves the typed code + phone. A student code (STU-) must also match the card;
      // a guardian code (PAR-) opens the card of the student it was issued for.
      const typed = code.trim().toUpperCase();
      const c = found && (typed.startsWith('PAR-') || String(found.studentCode).toUpperCase() === typed) ? found : null;
      if (!c) {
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
        onLoggedIn(id, c, phone);
      }
    } catch {
      setError('تعذر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  const input =
    'w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-sm outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/50';

  return (
    <form onSubmit={submit} className={`${cardCls} space-y-4 mt-6`}>
      <div className="text-center space-y-1">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center">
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
        <div className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs leading-relaxed">{error}</div>
      ) : null}
      <div className="flex gap-2">
        <button
          disabled={busy}
          className="flex-1 py-3 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-sm font-black flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          عرض بيانات الطالب
        </button>
        {canCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-3 rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold text-slate-600 dark:text-slate-300"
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
        className="w-full max-w-xs py-3 rounded-xl bg-[#10B981] text-white text-sm font-black flex items-center justify-center gap-2"
      >
        <Download className="w-4 h-4" /> تحميل الكارت على جهازك
      </a>
    </section>
  );
}

function Dashboard({ card }: { card: PortalCard }) {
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
    paid: { text: 'مدفوع', cls: 'bg-[#10B981] text-white' },
    late: { text: 'متأخر', cls: 'bg-red-500 text-white' },
    due: { text: 'مستحق', cls: 'bg-amber-500 text-white' },
  }[state];

  return (
    <div className="space-y-4">
      {/* Header */}
      <section className="rounded-2xl p-5 text-white bg-gradient-to-br from-[#10B981] to-[#06B6D4] space-y-3">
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
            <CreditCard className="w-4 h-4 text-[#10B981]" /> حالة الاشتراك
          </h3>
          <span className={`px-3 py-1 rounded-full text-xs font-black ${stateUi.cls}`}>{stateUi.text}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-slate-50 dark:bg-[#1B2836] px-3 py-3">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">المبلغ المستحق</div>
            <div className={`text-xl font-black ${totalDue > 0 ? 'text-red-600 dark:text-red-400' : 'text-[#10B981]'}`}>
              {fmt(totalDue)} <span className="text-xs font-bold">{currency}</span>
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-[#1B2836] px-3 py-3">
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
      </section>

      {/* Attendance */}
      <section className={`${cardCls} space-y-3`}>
        <div className="flex items-center justify-between">
          <h3 className="font-black text-sm flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#10B981]" /> سجل الحضور
          </h3>
          {pct !== null ? <span className="text-sm font-black text-[#10B981]">{fmt(pct)}%</span> : null}
        </div>
        {att.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد سجلات حضور بعد.</p>
        ) : (
          <>
            <div className="h-2 rounded-full bg-slate-200 dark:bg-[#243447] overflow-hidden">
              <div className="h-full bg-[#10B981]" style={{ width: `${pct}%` }} />
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              حاضر {fmt(present)} · غائب {fmt(absent)} · بعذر {fmt(excused)} (من {fmt(att.length)} حصة)
            </div>
            <div className="divide-y divide-slate-100 dark:divide-[#243447]">
              {att.slice(0, 12).map(([date, a]) => {
                const ui = ATT_LABEL[a.status] ?? {
                  text: a.status,
                  cls: 'bg-slate-100 text-slate-700 dark:bg-[#1B2836] dark:text-slate-300',
                };
                return (
                  <div key={date} className="py-2 flex items-center justify-between text-xs">
                    <span dir="ltr" className="font-mono">{date}</span>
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
          <ClipboardList className="w-4 h-4 text-[#10B981]" /> درجات الامتحانات
        </h3>
        {exams.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد درجات مسجلة بعد.</p>
        ) : (
          <div className="space-y-2">
            {exams.slice(0, 15).map((e) => {
              const p = e.max > 0 ? Math.round((e.score / e.max) * 100) : 0;
              return (
                <div key={e.id} className="rounded-xl bg-slate-50 dark:bg-[#1B2836] px-3 py-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold">{e.title}</span>
                    <span className="font-black">{fmt(e.score)} / {fmt(e.max)}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-slate-200 dark:bg-[#243447] overflow-hidden">
                    <div className={`h-full ${p >= 50 ? 'bg-[#10B981]' : 'bg-red-500'}`} style={{ width: `${Math.min(100, p)}%` }} />
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">{e.date}</div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <StudentExams card={card} />

      <p className="text-center text-[10px] text-slate-600 dark:text-slate-400 pb-6">
        {updated ? `آخر تحديث للبيانات: ${updated.toLocaleString('ar-EG')}` : 'بيانات للعرض فقط'} · للعرض فقط
      </p>
    </div>
  );
}
