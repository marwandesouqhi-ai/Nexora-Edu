import { useEffect, useState } from 'react';

/** Faint, slowly drifting overlay (name · id · time) to discourage photographing the screen. */
export function ExamWatermark({ studentName, studentRef }: { studentName: string; studentRef: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  const label = `${studentName} · ${studentRef} · ${now.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' })}`;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[60] overflow-hidden select-none">
      <style>{`@keyframes exam-wm-drift{0%{transform:translate(0,0) rotate(-24deg)}50%{transform:translate(-18px,12px) rotate(-24deg)}100%{transform:translate(0,0) rotate(-24deg)}}`}</style>
      <div
        className="absolute -inset-1/2 flex flex-wrap content-start gap-x-16 gap-y-14 opacity-[0.07] text-slate-900 dark:text-white font-bold text-lg"
        style={{ animation: 'exam-wm-drift 9s ease-in-out infinite' }}
      >
        {Array.from({ length: 80 }, (_, i) => (
          <span key={i} className="whitespace-nowrap">
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
