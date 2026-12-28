import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import {
  BadgeCheck,
  GraduationCap,
  Laptop,
  Loader2,
  LocateFixed,
  MapPin,
  Navigation,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { fetchMarketplaceSettings, fetchOpenOfferings, fetchPublishedTeachers } from '../lib/marketplaceApi';
import { startingPrice, type OfferingSummary, type StudyMode } from '../lib/offerings';
import { currencyLabel, foldArabic } from '../lib/utils';
import {
  buildDirectionsUrl,
  formatDistanceAr,
  haversineDistanceKm,
  isValidGeoPoint,
  type GeoPoint,
} from '../lib/geo';
import {
  BILLING_CYCLE_LABEL,
  DEFAULT_MARKETPLACE_SETTINGS,
  EGYPT_GOVERNORATES,
  type MarketplaceSettings,
  type PublicTeacher,
} from '../types/marketplace';
import { StudentAuthModal } from './StudentAuthModal';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { SiteFooter } from '../components/SiteFooter';
import { SiteHeader } from '../components/SiteHeader';
import { allClasses, classPath, gradeOptions, gradesOverlap, matchesStage, matchesSubject, stages, subjectLabel, subjects } from '../../seo/arabic-catalog.mjs';

/** The price line of a teacher card. */
function CardPrice({ groups, settings, mode }: { groups?: OfferingSummary[] | null; settings: MarketplaceSettings; mode: 'ALL' | StudyMode }) {
  const muted = 'text-slate-500 dark:text-slate-400';
  if (groups === undefined) return <span className={muted}>جارٍ تحميل السعر...</span>;
  if (groups === null) return <span className={muted}>شوف الأسعار في صفحة المدرس</span>;
  if (!groups.length) return <span className={muted}>لا توجد مجموعات متاحة حالياً</span>;
  const from = startingPrice(groups, mode === 'ALL' ? undefined : mode);
  if (!from) return <span className={muted}>شوف المجموعات في صفحة المدرس</span>;
  const online = startingPrice(groups, 'ONLINE');
  const center = startingPrice(groups, 'OFFLINE');
  const money = (n: number) => `${n.toLocaleString('en-US')} ${currencyLabel(settings.currency)}`;
  return (
    <>
      <div>
        <span className={muted}>يبدأ من </span>
        <span className="font-black text-[#1D4ED8] dark:text-[#60A5FA]">{money(from.amount)}</span>
        <span className={muted}> / {BILLING_CYCLE_LABEL[from.cycle]}</span>
      </div>
      {mode === 'ALL' && online && center && online.amount !== center.amount ? (
        <div className={`text-[11px] ${muted}`}>
          أونلاين {money(online.amount)} · سنتر {money(center.amount)}
        </div>
      ) : null}
    </>
  );
}

export function ExplorePage() {
  const [teachers, setTeachers] = useState<PublicTeacher[]>([]);
  const [settings, setSettings] = useState<MarketplaceSettings>(DEFAULT_MARKETPLACE_SETTINGS);
  const [nextPage, setNextPage] = useState<QueryDocumentSnapshot | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  /** Open groups by teacher; null marks a teacher whose groups could not be loaded. */
  const [groups, setGroups] = useState<Record<string, OfferingSummary[] | null>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [authOpen, setAuthOpen] = useState(false);

  const [search, setSearch] = useState('');
  const [catalogFilter, setCatalogFilter] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      topic: subjects.find(s => s.id === params.get('topic'))?.id || '',
      stage: stages.find(s => s.id === params.get('stage'))?.id || '',
      classId: allClasses.find(c => c.id === params.get('class'))?.id || '',
    };
  });
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState<'ALL' | 'ONLINE' | 'OFFLINE'>(() =>
    EGYPT_GOVERNORATES.some(g => g === new URLSearchParams(window.location.search).get('gov')) ? 'OFFLINE' : 'ALL');
  const [govFilter, setGovFilter] = useState(() => {
    const gov = new URLSearchParams(window.location.search).get('gov') || '';
    return EGYPT_GOVERNORATES.some(g => g === gov) ? gov : 'ALL';
  });
  const [userLoc, setUserLoc] = useState<GeoPoint | null>(() => {
    try {
      const raw = sessionStorage.getItem('nexora_student_geo');
      if (!raw) return null;
      const p = JSON.parse(raw) as Partial<GeoPoint>;
      return isValidGeoPoint(p.lat, p.lng) ? { lat: p.lat as number, lng: p.lng as number } : null;
    } catch {
      return null;
    }
  });
  const [radiusKm, setRadiusKm] = useState<number | null>(null); // null = all distances
  const [locLoading, setLocLoading] = useState(false);
  const [locMessage, setLocMessage] = useState('');

  function requestUserLocation() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocMessage('المتصفح لا يدعم تحديد الموقع. يمكنك اختيار المحافظة يدوياً.');
      return;
    }
    setLocLoading(true);
    setLocMessage('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const pt: GeoPoint = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserLoc(pt);
        setLocMessage('تم تحديد موقعك محلياً — المدرسين الحضوري مرتبين من الأقرب ليك، وكل مدرسين الأونلاين ظاهرين دائماً.');
        try {
          sessionStorage.setItem('nexora_student_geo', JSON.stringify(pt));
        } catch {
          // ignore storage errors
        }
        setLocLoading(false);
      },
      () => {
        setLocMessage('لم يتم السماح بالوصول للموقع. يمكنك البحث واختيار المحافظة يدوياً.');
        setLocLoading(false);
      },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  }

  function clearUserLocation() {
    setUserLoc(null);
    setRadiusKm(null);
    setLocMessage('');
    try {
      sessionStorage.removeItem('nexora_student_geo');
    } catch {
      // ignore
    }
  }

  useEffect(() => onAuthStateChanged(auth, (u) => setUser(u)), []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [{ teachers: list, next }, cfg] = await Promise.all([fetchPublishedTeachers(), fetchMarketplaceSettings()]);
        if (!alive) return;
        setTeachers(list);
        setNextPage(next);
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

  // "Starts from" is the lowest price among the teacher's open groups, the same groups the teacher's page lists.
  useEffect(() => {
    const ids = teachers.map((t) => t.teacherId).filter((id) => !(id in groups));
    if (!ids.length) return;
    let alive = true;
    fetchOpenOfferings(ids)
      .catch(() => Object.fromEntries(ids.map((id) => [id, null])))
      .then((found) => alive && setGroups((prev) => ({ ...prev, ...found })));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teachers]);

  async function loadMore() {
    if (!nextPage || loadingMore) return;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const page = await fetchPublishedTeachers(nextPage);
      setTeachers((prev) => [...prev, ...page.teachers]);
      setNextPage(page.next);
    } catch {
      setMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }
  // A search or a filter must look at every teacher, so the rest of the directory is loaded first.
  const narrowed =
    Boolean(search.trim() || userLoc || catalogFilter.topic || catalogFilter.stage || catalogFilter.classId) ||
    [subjectFilter, gradeFilter, modeFilter, govFilter].some((f) => f !== 'ALL');
  useEffect(() => {
    if (narrowed && nextPage && !loadingMore && !moreFailed) void loadMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [narrowed, nextPage, loadingMore, moreFailed]);

  const allSubjects = useMemo(() => {
    const s = new Set<string>();
    teachers.forEach((t) => t.subjects?.forEach((sub) => s.add(sub)));
    return Array.from(s);
  }, [teachers]);

  const catalogClass = allClasses.find((c) => c.id === catalogFilter.classId);
  const catalogSubject = subjects.find((s) => s.id === catalogFilter.topic);
  const filtered = useMemo(() => {
    const q = foldArabic(search);
    const rows = teachers
      .map((t) => {
        const hasCoords = isValidGeoPoint(t.locationLat, t.locationLng);
        const distanceKm =
          userLoc && hasCoords
            ? haversineDistanceKm(userLoc, { lat: t.locationLat as number, lng: t.locationLng as number })
            : null;
        return { teacher: t, distanceKm };
      })
      .filter(({ teacher: t, distanceKm }) => {
        if (t.commissionSuspended === true) return false;
        if (catalogFilter.topic && !t.subjects?.some(s => matchesSubject(s, catalogFilter.topic))) return false;
        if (catalogFilter.stage && !t.gradeLevels?.some(g => matchesStage(g, catalogFilter.stage))) return false;
        if (catalogClass && !t.gradeLevels?.some(g => gradesOverlap(g, catalogClass.value))) return false;
        if (subjectFilter !== 'ALL' && !t.subjects?.includes(subjectFilter)) return false;
        if (gradeFilter !== 'ALL' && !t.gradeLevels?.some(g => gradesOverlap(g, gradeFilter))) return false;
        if (modeFilter !== 'ALL' && !t.serviceModes?.includes(modeFilter)) return false;
        if (govFilter !== 'ALL' && t.governorate !== govFilter) {
          // Online teachers stay visible in every governorate, unless the student asked for in-person only
          if (modeFilter === 'OFFLINE' || !t.serviceModes?.includes('ONLINE')) return false;
        }
        if (userLoc && radiusKm !== null) {
          const isOnline = modeFilter !== 'OFFLINE' && Boolean(t.serviceModes?.includes('ONLINE'));
          // STRICT user requirement: ALL online teachers stay visible even when filtering by distance!
          if (!isOnline && (distanceKm === null || distanceKm > radiusKm)) return false;
        }
        if (q) {
          const hay = foldArabic(`${t.displayName} ${t.bio} ${(t.subjects || []).join(' ')} ${t.city} ${t.centerName}`);
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    rows.sort((a, b) => {
      if (userLoc) {
        const aHas = a.distanceKm !== null;
        const bHas = b.distanceKm !== null;
        if (aHas && bHas && a.distanceKm !== b.distanceKm) {
          return (a.distanceKm as number) - (b.distanceKm as number);
        }
        if (aHas !== bHas) return aHas ? -1 : 1;
      }
      return Number(Boolean(b.teacher.featured)) - Number(Boolean(a.teacher.featured));
    });
    return rows;
  }, [teachers, search, subjectFilter, gradeFilter, modeFilter, govFilter, userLoc, radiusKm, catalogFilter, catalogClass]);

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      <EducationBackground screen="students" />
      <SiteHeader />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 lg:py-14 space-y-6">
        {catalogSubject && catalogClass ? (
          // from the subject guide: the student already chose, so the result comes first
          <div>
            <h1 className="text-2xl sm:text-3xl font-black">مدرسين {subjectLabel(catalogSubject, catalogClass)}</h1>
            <p className="text-sm font-bold text-slate-600 dark:text-slate-300 mt-1">{catalogClass.value}</p>
          </div>
        ) : (
        <section className="rounded-3xl bg-gradient-to-l from-[#0F172A] to-[#1E3A8A] text-white p-6 sm:p-8 shadow-lg">
          <h1 className="text-2xl sm:text-3xl font-black">لاقي مدرسك واحجز مكانك</h1>
          <p className="text-sm text-blue-100 mt-2 max-w-2xl">
            شوف المدرسين المعتمدين على Nexora Edu، أونلاين أو في السنتر، وقارن المواعيد والأسعار وابعت طلب اشتراكك على طول.
          </p>
          <div className="mt-4">
            {user ? (
              <a href="/account" className="inline-flex items-center gap-1.5 min-h-11 rounded-xl bg-white text-[#1D4ED8] px-4 text-xs font-black hover:bg-blue-50 transition">
                <UserRound className="w-4 h-4" />
                <span>حسابي وطلباتي</span>
              </a>
            ) : (
              <button type="button" onClick={() => setAuthOpen(true)} className="inline-flex items-center gap-1.5 min-h-11 rounded-xl bg-white text-[#1D4ED8] px-4 text-xs font-black hover:bg-blue-50 transition cursor-pointer">
                <UserRound className="w-4 h-4" />
                <span>تسجيل الدخول</span>
              </button>
            )}
          </div>
        </section>
        )}

        <section className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-4 space-y-3">
          {(catalogSubject || catalogFilter.stage || catalogClass) && (
            <div className="flex flex-wrap items-center gap-3 text-sm font-bold">
              <span>من دليل المواد</span>
              {catalogSubject && !catalogClass && <span>{catalogSubject.name}</span>}
              {catalogClass && !catalogSubject && <span>{catalogClass.value}</span>}
              <a href={catalogClass ? classPath(catalogClass) : '/subjects/'} className="inline-flex items-center min-h-11 underline text-blue-600 dark:text-blue-300">رجوع للمواد</a>
              {catalogFilter.stage && <span>{stages.find(s => s.id === catalogFilter.stage)?.name}</span>}
              <button type="button" className="min-h-11 underline text-blue-600 dark:text-blue-300" onClick={() => {
                setCatalogFilter({ topic: '', stage: '', classId: '' });
                const params = new URLSearchParams(window.location.search);
                params.delete('topic');
                params.delete('stage');
                params.delete('class');
                window.history.replaceState(null, '', '/explore' + (params.size ? '?' + params : ''));
              }}>إزالة فلتر الدليل</button>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="ابحث باسم المدرس أو المادة أو السنتر أو المنطقة"
                placeholder="ابحث باسم المدرس، المادة، السنتر أو المنطقة..."
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] ps-9 pe-3 py-2.5 text-sm outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="sr-only">المرحلة الدراسية</label>
              <select
                value={gradeFilter}
                onChange={(e) => setGradeFilter(e.target.value)}
                aria-label="المرحلة الدراسية"
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2.5 text-sm font-bold outline-none focus:border-[#1D4ED8]"
              >
                <option value="ALL">كل المراحل الدراسية</option>
                {gradeOptions.map((group) => {
                  const options = group.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>);
                  return group.title ? <optgroup key={group.title} label={group.title}>{options}</optgroup> : options;
                })}
              </select>
            </div>
            <div>
              <label className="sr-only">المادة</label>
              <select
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                aria-label="المادة"
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2.5 text-sm font-bold outline-none focus:border-[#1D4ED8]"
              >
                <option value="ALL">كل المواد</option>
                {allSubjects.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2 lg:col-span-2">
              <select
                value={modeFilter}
                onChange={(e) => setModeFilter(e.target.value as 'ALL' | 'ONLINE' | 'OFFLINE')}
                aria-label="نظام الدراسة"
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-2.5 py-2.5 text-xs font-bold whitespace-nowrap truncate outline-none focus:border-[#1D4ED8]"
              >
                <option value="ALL">الكل (أونلاين/حضوري)</option>
                <option value="ONLINE">أونلاين فقط</option>
                <option value="OFFLINE">حضوري فقط</option>
              </select>
              <select
                value={govFilter}
                onChange={(e) => setGovFilter(e.target.value)}
                aria-label="المحافظة"
                className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-2 py-2.5 text-xs font-bold outline-none focus:border-[#1D4ED8]"
              >
                <option value="ALL">كل المحافظات</option>
                {EGYPT_GOVERNORATES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-[#1F2937]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={locLoading}
                onClick={userLoc ? clearUserLocation : requestUserLocation}
                className={`inline-flex items-center gap-1.5 rounded-xl min-h-11 px-3.5 py-1.5 text-xs font-bold transition ${
                  userLoc
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                    : 'bg-[#1D4ED8] hover:bg-[#1E40AF] text-white'
                }`}
              >
                {locLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : userLoc ? (
                  <X className="w-3.5 h-3.5" />
                ) : (
                  <LocateFixed className="w-3.5 h-3.5" />
                )}
                <span>{userLoc ? 'إلغاء فلتر الموقع' : 'الأقرب ليا'}</span>
              </button>

              {userLoc ? (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                  {[
                    { label: 'الكل', val: null },
                    { label: '5 كم', val: 5 },
                    { label: '10 كم', val: 10 },
                    { label: '25 كم', val: 25 },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setRadiusKm(opt.val)}
                      className={`rounded-full min-h-11 min-w-11 px-3 py-1 border transition ${
                        radiusKm === opt.val
                          ? 'bg-[#B45309] text-white border-transparent'
                          : 'border-slate-200 dark:border-[#1F2937] text-slate-600 dark:text-slate-300 hover:border-[#1D4ED8]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {locMessage ? (
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{locMessage}</span>
            ) : (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                كل مدرسين الأونلاين يظهرون دائماً مع أقرب المدرسين الحضوريين ليك
              </span>
            )}
          </div>
        </section>

        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-8 h-8 animate-spin text-[#1D4ED8] dark:text-[#60A5FA]" />
            <span className="text-sm font-bold">جارٍ تحميل المدرسين المعتمدين...</span>
          </div>
        ) : error ? (
          <div className="rounded-2xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 p-6 text-center text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        ) : filtered.length === 0 && !loadingMore && !moreFailed ? (
          <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-12 text-center">
            <GraduationCap className="w-12 h-12 mx-auto text-slate-300 dark:text-slate-600 mb-3" />
            {catalogSubject && catalogClass ? (
              <>
                <h3 className="font-bold text-slate-800 dark:text-white">
                  لسه مفيش مدرسين {subjectLabel(catalogSubject, catalogClass)} في {catalogClass.value}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">بنضيف مدرسين جداد باستمرار. جرّب مادة تانية أو ارجع قريب.</p>
                <a href={classPath(catalogClass)} className="mt-4 inline-flex items-center justify-center min-h-11 px-5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-bold transition">
                  رجوع للمواد
                </a>
              </>
            ) : (
              <>
                <h3 className="font-bold text-slate-800 dark:text-white">لا توجد نتائج مطابقة حالياً</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  جرّب تغيير الفلاتر أو البحث بكلمة أخرى، أو تابع إضافة المدرسين المعتمدين قريباً.
                </p>
              </>
            )}
          </div>
        ) : (
          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map(({ teacher: t, distanceKm }) => {
              const hasCoords = isValidGeoPoint(t.locationLat, t.locationLng);
              return (
                <article
                  key={t.teacherId}
                  className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] hover:border-[#1D4ED8] transition p-5 flex flex-col gap-3 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h2 className="font-black text-base text-slate-900 dark:text-white">{t.displayName}</h2>
                        {t.verified ? (
                          <span title="مدرس موثّق">
                            <BadgeCheck className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA]" />
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {(t.subjects || []).join(' • ') || 'مواد متنوعة'}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {t.featured ? (
                        <span className="rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[10px] font-bold px-2.5 py-0.5">
                          مميز
                        </span>
                      ) : null}
                      {Number(t.ratingsCount || 0) > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] font-black px-2 py-0.5">
                          <span>★</span>
                          <span>{Number(t.averageRating || 0).toFixed(1)}</span>
                          <span className="text-slate-500 dark:text-slate-400 font-bold">({t.ratingsCount})</span>
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-100 dark:bg-[#1B253A] text-slate-500 dark:text-slate-400 text-[10px] font-bold px-2 py-0.5">
                          جديد
                        </span>
                      )}
                    </div>
                  </div>

                  {t.bio ? <p dir="auto" className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">{t.bio}</p> : null}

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
                    {distanceKm !== null ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 px-2.5 py-1 text-[11px] font-bold">
                        <Navigation className="w-3 h-3" />
                        {formatDistanceAr(distanceKm)}
                      </span>
                    ) : null}
                    {hasCoords ? (
                      <a
                        href={buildDirectionsUrl(t.locationLat as number, t.locationLng as number)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-[#1F2937] text-[#1D4ED8] dark:text-[#60A5FA] hover:border-[#1D4ED8] min-h-11 sm:min-h-0 px-2.5 py-1 text-[11px] font-bold"
                      >
                        الخريطة
                      </a>
                    ) : null}
                  </div>

                  {(t.gradeLevels || []).length > 0 ? (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      الصفوف: {t.gradeLevels.slice(0, 3).join('، ')}
                      {t.gradeLevels.length > 3 ? '...' : ''}
                    </div>
                  ) : null}

                  <div className="mt-auto pt-3 border-t border-slate-100 dark:border-[#1F2937] flex items-center justify-between gap-2">
                    <div className="text-xs space-y-0.5">
                      <CardPrice groups={groups[t.teacherId]} settings={settings} mode={modeFilter} />
                    </div>
                    <a
                      href={`/teacher/${encodeURIComponent(t.teacherId)}`}
                      className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold inline-flex items-center min-h-11 px-3.5 py-2 transition"
                    >
                      عرض المجموعات والاشتراك
                    </a>
                  </div>
                </article>
              );
            })}
          </section>
        )}
        {!loading && !error && nextPage ? (
          <div className="flex flex-col items-center gap-2">
            {moreFailed ? <p role="alert" className="text-sm font-bold text-red-700 dark:text-red-300">تعذر تحميل باقي المدرسين. حاول تاني.</p> : null}
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadMore()}
              className="min-h-11 inline-flex items-center gap-2 rounded-xl border border-[#1D4ED8]/40 text-[#1D4ED8] dark:text-[#60A5FA] hover:bg-[#1D4ED8]/10 px-6 text-sm font-bold disabled:opacity-60"
            >
              {loadingMore ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>{loadingMore ? 'جارٍ تحميل باقي المدرسين...' : 'عرض مدرسين أكتر'}</span>
            </button>
          </div>
        ) : null}
      </main>
      <SiteFooter />

      <StudentAuthModal open={authOpen} onClose={() => setAuthOpen(false)} onAuthenticated={() => setAuthOpen(false)} />
    </div>
  );
}
