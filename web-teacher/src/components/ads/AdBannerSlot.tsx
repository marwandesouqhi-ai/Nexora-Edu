import { useEffect, useRef, useState } from 'react';
import {
  fetchActivePlatformAds,
  trackAdClick,
  trackAdImpression,
} from '../../lib/firestoreApi';
import type { PlatformAd } from '../../types/models';
import { safeHttpsUrl } from '../../lib/utils';
import { AdBannerVisual, HOUSE_AD_FALLBACK } from './AdBannerTemplates';

export function AdBannerSlot({
  placement,
}: {
  placement: 'student_portal' | 'teacher_starter';
}) {
  const [ads, setAds] = useState<PlatformAd[]>([]);
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchActivePlatformAds(placement)
      .then((res) => {
        if (!cancelled) {
          setAds(res);
          setIndex(0);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAds([]);
          setLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [placement]);

  // Rotate if multiple active ads exist
  useEffect(() => {
    if (ads.length <= 1) return;
    const id = setInterval(() => {
      setIndex((i) => (i + 1) % ads.length);
    }, 12000);
    return () => clearInterval(id);
  }, [ads.length]);

  const activeAd: PlatformAd | null = loaded ? (ads[index] ?? HOUSE_AD_FALLBACK) : null;

  // Count impression only when visible in viewport (deduplicated per session)
  useEffect(() => {
    if (!activeAd || !containerRef.current) return;
    const el = containerRef.current;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void trackAdImpression(activeAd.id);
          observer.disconnect();
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeAd?.id]);

  if (!activeAd) return null;

  const handleOpen = () => {
    void trackAdClick(activeAd.id);
    const safeTarget = safeHttpsUrl(activeAd.targetUrl);
    if (safeTarget) {
      window.open(safeTarget, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div ref={containerRef} dir="rtl" className="no-print space-y-1.5">
      <div className="flex items-center justify-between px-1">
        <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500">
          إعلان ممول
        </span>
        {ads.length > 1 ? (
          <div className="flex items-center gap-1">
            {ads.map((a, i) => (
              <button
                key={a.id}
                type="button"
                aria-label={`إعلان ${i + 1}`}
                onClick={() => setIndex(i)}
                className={`h-1.5 rounded-full transition-all ${
                  i === index ? 'w-4 bg-[#10B981]' : 'w-1.5 bg-slate-300 dark:bg-slate-600'
                }`}
              />
            ))}
          </div>
        ) : null}
      </div>

      <button
        type="button"
        onClick={handleOpen}
        className="w-full text-right block cursor-pointer focus:outline-none"
      >
        <AdBannerVisual ad={activeAd} />
      </button>
    </div>
  );
}
