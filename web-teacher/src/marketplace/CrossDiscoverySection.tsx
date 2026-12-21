import { useEffect, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { BadgeCheck, Compass, Laptop, MapPin, Star } from 'lucide-react';
import { db } from '../lib/firebase';
import type { PublicTeacher } from '../types/marketplace';

interface CrossDiscoverySectionProps {
  excludeTeacherId: string;
  gradeLevel?: string;
  currentSubject?: string;
}

export function CrossDiscoverySection({ excludeTeacherId, gradeLevel, currentSubject }: CrossDiscoverySectionProps) {
  const [teachers, setTeachers] = useState<PublicTeacher[]>([]);

  useEffect(() => {
    let alive = true;
    const q = query(
      collection(db, 'public_teachers'),
      where('approvalStatus', '==', 'approved'),
      where('isPubliclyVisible', '==', true),
      limit(12)
    );
    getDocs(q)
      .then((snap) => {
        if (!alive) return;
        const all = snap.docs
          .map((d) => ({ teacherId: d.id, ...(d.data() as Omit<PublicTeacher, 'teacherId'>) }))
          .filter((t) => t.teacherId !== excludeTeacherId && t.commissionSuspended !== true);

        const g = String(gradeLevel || '').trim();
        const s = String(currentSubject || '').trim();

        const ranked = all.sort((a, b) => {
          const aSameGrade = g && (a.gradeLevels || []).includes(g) ? 1 : 0;
          const bSameGrade = g && (b.gradeLevels || []).includes(g) ? 1 : 0;
          if (bSameGrade !== aSameGrade) return bSameGrade - aSameGrade;
          const aOtherSubj = s && !(a.subjects || []).includes(s) ? 1 : 0;
          const bOtherSubj = s && !(b.subjects || []).includes(s) ? 1 : 0;
          if (bOtherSubj !== aOtherSubj) return bOtherSubj - aOtherSubj;
          return Number(b.averageRating || 0) - Number(a.averageRating || 0);
        });

        setTeachers(ranked.slice(0, 4));
      })
      .catch(() => { /* keep hidden */ });
    return () => { alive = false; };
  }, [excludeTeacherId, gradeLevel, currentSubject]);

  if (teachers.length === 0) return null;

  return (
    <section className="rounded-2xl glass-card p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA]" />
          <h3 className="font-black text-sm">
            مدرّسون آخرون {gradeLevel ? `في ${gradeLevel}` : 'قد يعجبونك'}
          </h3>
        </div>
        <a href="/explore" className="text-xs font-bold text-[#1D4ED8] dark:text-[#60A5FA] hover:underline">
          تصفح الكل ←
        </a>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {teachers.map((t) => (
          <a
            key={t.teacherId}
            href={`/teacher/${encodeURIComponent(t.teacherId)}`}
            className="rounded-xl border border-[var(--glass-border)] bg-white/70 dark:bg-[#0A0F1C]/40 p-3 hover:border-[#1D4ED8] transition flex items-start gap-3"
          >
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#1D4ED8] to-[#0EA5E9] text-white font-black flex items-center justify-center shrink-0">
              {(t.displayName || 'م').trim().charAt(0)}
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1">
                <span className="font-bold text-xs truncate">{t.displayName}</span>
                {t.verified ? <BadgeCheck className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" /> : null}
              </div>
              <div className="text-[11px] font-bold text-[#1D4ED8] dark:text-[#60A5FA] truncate">
                {(t.subjects || []).slice(0, 2).join(' • ') || 'مدرس معتمد'}
              </div>
              <div className="flex items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                {t.ratingsCount ? (
                  <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-bold">
                    <Star className="w-3 h-3 fill-current" />
                    {Number(t.averageRating || 0).toFixed(1)}
                  </span>
                ) : null}
                {t.serviceModes?.includes('ONLINE') ? (
                  <span className="inline-flex items-center gap-0.5">
                    <Laptop className="w-3 h-3" /> أونلاين
                  </span>
                ) : t.governorate ? (
                  <span className="inline-flex items-center gap-0.5 truncate">
                    <MapPin className="w-3 h-3" /> {t.governorate}
                  </span>
                ) : null}
              </div>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}
