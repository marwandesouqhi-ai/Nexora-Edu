import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { renderStudentCardPng } from '../lib/utils';

/** The student's attendance card as one image they can show in class or save to the device. */
export function AttendanceQr({ studentId, teacherId, code, name, gradeLevel, studentUid }: {
  studentId: string;
  teacherId: string;
  code: string;
  name: string;
  gradeLevel?: string;
  studentUid?: string | null;
}) {
  const [src, setSrc] = useState('');

  useEffect(() => {
    let live = true;
    renderStudentCardPng({ id: studentId, teacherId, joinCode: code, fullName: name, gradeLevel: gradeLevel ?? '', studentUid })
      .then((url) => live && setSrc(url))
      .catch(() => live && setSrc(''));
    return () => {
      live = false;
    };
  }, [studentId, teacherId, code, name, gradeLevel, studentUid]);

  if (!src) return null;
  return (
    <section className="rounded-2xl glass-card p-5 flex flex-col items-center gap-3">
      <img src={src} alt={`بطاقة QR للطالب ${name}`} className="w-full max-w-xs rounded-2xl" />
      <a
        href={src}
        download={`NexoraEDU_QR_${code}.png`}
        className="w-full max-w-xs py-3 rounded-xl accent-btn text-sm font-black flex items-center justify-center gap-2"
      >
        <Download className="w-4 h-4" /> تحميل الكارت على جهازك
      </a>
    </section>
  );
}
