import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  BadgeCheck,
  GraduationCap,
  Laptop,
  Loader2,
  MapPin,
  Moon,
  Search,
  Sun,
  UserRound,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { fetchMarketplaceSettings, fetchPublishedTeachers } from '../lib/marketplaceApi';
import { useDarkMode } from '../hooks/useDarkMode';
import {
  computeDisplayPrice,
  DEFAULT_MARKETPLACE_SETTINGS,
  EGYPT_GOVERNORATES,
  GRADE_LEVELS,
  type MarketplaceSettings,
  type PublicTeacher,
} from '../types/marketplace';
import { StudentAuthModal } from './StudentAuthModal';

export function ExplorePage() {
  const [isDark, toggleDark] = useDarkMode();
  const [teachers, setTeachers] = useState<PublicTeacher[]>([]);
  const [settings, setSettings] = useState<MarketplaceSettings>(DEFAULT_MARKETPLACE_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [authOpen, setAuthOpen] = useState(false);

  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState<'ALL' | 'ONLINE' | 'OFFLINE'>('ALL');
  const [govFilter, setGovFilter] = useState('ALL');

  useEffect(() => onAuthStateChanged(auth, (u) => setUser(u)), []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [list, cfg] = await Promise.all([fetchPublishedTeachers(), fetchMarketplaceSettings()]);
        if (!alive) return;
        list.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
        setTeachers(list);
        setSettings(cfg);
      } catch {
        if (alive) setError('تعذر تحميل دليل المدرسين الآن. تأكد من الاتصال وحاول مرة أخرى.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const allSubjects = useMemo(() => {
    const s = new Set<string>();
    teachers.forEach((t) => t.subjects?.forEach((sub) => s.add(sub)));
    return Array.from(s);
  }, [teachers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return teachers.filter((t) => {
      if (subjectFilter !== 'ALL' && !t.subjects?.includes(subjectFilter)) return false;
      if (gradeFilter !== 'ALL' && !t.gradeLevels?.includes(gradeFilter)) return false;
      if (modeFilter !== 'ALL' && !t.serviceModes?.includes(modeFilter)) return false;
      if (govFilter !== 'ALL' && t.governorate !== govFilter) return false;
      if (q) {
        const hay = `${t.displayName} ${t.bio} ${(t.subjects || []).join(' ')} ${t.city} ${t.centerName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [teachers, search, subjectFilter, gradeFilter, modeFilter, govFilter]);

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8FAFC] dark:bg-[#0A0F1C] text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#111827]/90 backdrop-blur border-b border-slate-200 dark:border-[#1F2937]">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center gap-3">
          <a href="/explore" className="flex items-center gap-2.5">
            <img src="/student-icon-192.png" alt="NexoraEDU" className="w-9 h-9 rounded-xl shadow-sm" />
            <div>
              <div className="font-black text-base text-[#1D4ED8] dark:text-[#60A5FA] leading-tight">NexoraEDU</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">دليل المدرسين (أونلاين وأوفلاين)</div>
            </div>
          </a>

          <div className="flex-1" />

          <a
            href="/portal"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-[#1F2937] px-3 py-2 text-xs font-bold hover:border-[#1D4ED8] transition"
          >
            <GraduationCap className="w-4 h-4 text-[#1D4ED8]" />
            <span>بوابة الطالب / طلباتي</span>
          </a>

          {user ? (
            <a
              href="/portal"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] text-white px-3 py-2 text-xs font-bold"
            >
              <UserRound className="w-4 h-4" />
              <span>حسابي</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-3.5 py-2 text-xs font-bold transition"
            >
              <UserRound className="w-4 h-4" />
              <span>تسجيل الدخول</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleDark}
            className="p-2 rounded-xl border border-slate-200 dark:border-[#1F2937] text-slate-600 dark:text-slate-300"
            title="تبديل المظهر"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-8 space-y-6">
        <section className="rounded-3xl bg-gradient-to-l from-[#0F172A] to-[#1E3A8A] text-white p-6 sm:p-8 shadow-lg">
          <h1 className="text-2xl sm:text-3xl font-black">ابحث عن أفضل المدرسين واطلب اشتراكك الآن</h1>
          <p className="text-sm text-blue-100 mt-2 max-w-2xl">
            تصفح المدرسين المعتمدين على منصة NexoraEDU سواء لحصص الأونلاين أو المجموعات الحضورية بالسنتر، وقارن المواعيد والأسعار وأرسل طلب الاشتراك مباشرة.
          </p>
          {settings.platformFeePerStudent > 0 && settings.feeMode === 'ADD_TO_PRICE' ? (
            <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs text-blue-50">
              <span>رسوم خدمة المنصة:</span>
              <span className="font-black">
                {settings.platformFeePerStudent} {settings.currency}
              </span>
              <span>لكل طالب (تُضاف تلقائياً بوضوح قبل تأكيد الطلب)</span>
            </div>
          ) : null}
        </section>

        <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 right-3" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث باسم المدرس، المادة، السنتر أو المنطقة..."
              className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] pr-9 pl-3 py-2.5 text-sm outline-none focus:border-[#1D4ED8]"
            />
          </div>
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as 'ALL' | 'ONLINE' | 'OFFLINE')}
            className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2.5 text-sm outline-none focus:border-[#1D4ED8]"
          >
            <option value="ALL">كل الأنظمة (أونلاين وأوفلاين)</option>
            <option value="ONLINE">أونلاين فقط</option>
            <option value="OFFLINE">حضوري / سنتر فقط</option>
          </select>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2.5 text-sm outline-none focus:border-[#1D4ED8]"
          >
            <option value="ALL">كل المواد</option>
            {allSubjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-2 py-2.5 text-xs outline-none focus:border-[#1D4ED8]"
            >
              <option value="ALL">كل الصفوف</option>
              {GRADE_LEVELS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <select
              value={govFilter}
              onChange={(e) => setGovFilter(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-2 py-2.5 text-xs outline-none focus:border-[#1D4ED8]"
            >
              <option value="ALL">كل المحافظات</option>
              {EGYPT_GOVERNORATES.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
        </section>

        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-500">
            <Loader2 className="w-8 h-8 animate-spin text-[#1D4ED8]" />
            <span className="text-sm font-bold">جارٍ تحميل المدرسين المعتمدين...</span>
          </div>
        ) : error ? (
          <div className="rounded-2xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 p-6 text-center text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-12 text-center">
            <GraduationCap className="w-12 h-12 mx-auto text-slate-300 dark:text-slate-600 mb-3" />
            <h3 className="font-bold text-slate-800 dark:text-white">لا توجد نتائج مطابقة حالياً</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              جرّب تغيير الفلاتر أو البحث بكلمة أخرى، أو تابع إضافة المدرسين المعتمدين قريباً.
            </p>
          </div>
        ) : (
          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((t) => {
              const priceInfo = computeDisplayPrice(t.minMonthlyFee || 0, settings);
              return (
                <article
                  key={t.teacherId}
                  className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] hover:border-[#1D4ED8] transition p-5 flex flex-col gap-3 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h2 className="font-black text-base text-slate-900 dark:text-white">{t.displayName}</h2>
                        {t.verified ? (
                          <span title="مدرس موثّق">
                            <BadgeCheck className="w-4 h-4 text-[#1D4ED8]" />
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {(t.subjects || []).join(' • ') || 'مواد متنوعة'}
                      </div>
                    </div>
                    {t.featured ? (
                      <span className="shrink-0 rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[10px] font-bold px-2.5 py-1">
                        مميز
                      </span>
                    ) : null}
                  </div>

                  {t.bio ? <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">{t.bio}</p> : null}

                  <div className="flex flex-wrap gap-1.5">
                    {t.serviceModes?.includes('ONLINE') ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 px-2.5 py-1 text-[11px] font-bold">
                        <Laptop className="w-3 h-3" />
                        أونلاين
                      </span>
                    ) : null}
                    {t.serviceModes?.includes('OFFLINE') ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 text-[11px] font-bold">
                        <MapPin className="w-3 h-3" />
                        حضوري {t.governorate ? `— ${t.governorate}` : ''}
                      </span>
                    ) : null}
                  </div>

                  {(t.gradeLevels || []).length > 0 ? (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      الصفوف: {t.gradeLevels.slice(0, 3).join('، ')}
                      {t.gradeLevels.length > 3 ? '...' : ''}
                    </div>
                  ) : null}

                  <div className="mt-auto pt-3 border-t border-slate-100 dark:border-[#1F2937] flex items-center justify-between gap-2">
                    <div className="text-xs">
                      {t.minMonthlyFee > 0 ? (
                        <>
                          <span className="text-slate-400">يبدأ من </span>
                          <span className="font-black text-[#1D4ED8] dark:text-[#60A5FA]">
                            {priceInfo.totalAmount} {settings.currency}
                          </span>
                        </>
                      ) : (
                        <span className="text-slate-400">اطلع على الأسعار</span>
                      )}
                    </div>
                    <a
                      href={`/teacher/${encodeURIComponent(t.teacherId)}`}
                      className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold px-3.5 py-2 transition"
                    >
                      عرض المجموعات والاشتراك
                    </a>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>

      <StudentAuthModal open={authOpen} onClose={() => setAuthOpen(false)} onAuthenticated={() => setAuthOpen(false)} />
    </div>
  );
}
