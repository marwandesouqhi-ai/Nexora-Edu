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
  const [paused, setPaused] = useState(false);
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

  // Rotate if multiple active ads exist (pauses on hover/focus)
  useEffect(() => {
    if (ads.length <= 1 || paused) return;
    const id = setInterval(() => {
      setIndex((i) => (i + 1) % ads.length);
    }, 12000);
    return () => clearInterval(id);
  }, [ads.length, paused]);

  const activeAd: PlatformAd | null = loaded ? (ads[index] ?? HOUSE_AD_FALLBACK) : null;

  // Count impression only when visible in viewport (deduplicated per session)
  useEffect(() => {
    if (!activeAd || !containerRef.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      void trackAdImpression(activeAd.id);
      return;
    }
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

  if (!loaded) {
    return (
      <div dir="rtl" className="no-print w-full max-w-full space-y-1.5" aria-hidden="true">
        <div className="h-3.5 w-16 rounded bg-[var(--glass-bg)] animate-pulse" />
        <div className="h-[116px] sm:h-[108px] w-full rounded-2xl bg-slate-200/70 dark:bg-[var(--glass-bg)] border border-[var(--glass-border)] animate-pulse" />
      </div>
    );
  }

  if (!activeAd) return null;

  const safeTarget = safeHttpsUrl(activeAd.targetUrl);

  return (
    <div
      ref={containerRef}
      dir="rtl"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="no-print w-full max-w-full min-w-0 space-y-1.5"
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500">
          إعلان ممول
        </span>
        {ads.length > 1 ? (
          <div className="flex items-center gap-0.5">
            {ads.map((a, i) => (
              <button
                key={a.id}
                type="button"
                aria-label={`إعلان ${i + 1}`}
                aria-current={i === index ? 'true' : undefined}
                onClick={() => setIndex(i)}
                className="p-1.5 flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <span
                  className={`h-1.5 rounded-full transition-all ${
                    i === index ? 'w-4 bg-[var(--accent)]' : 'w-1.5 bg-slate-300 dark:bg-slate-600'
                  }`}
                />
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {safeTarget ? (
        <a
          href={safeTarget}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => void trackAdClick(activeAd.id)}
          className="block w-full max-w-full min-w-0 text-start rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0D1318]"
        >
          <AdBannerVisual ad={activeAd} />
        </a>
      ) : (
        <div className="w-full max-w-full min-w-0">
          <AdBannerVisual ad={activeAd} />
        </div>
      )}
    </div>
  );
}
