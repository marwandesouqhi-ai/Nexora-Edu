import { useInfiniteQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import { fetchActivity } from '../lib/workspaceApi';

const LABEL: Record<string, string> = {
  STUDENT_ADDED: 'إضافة طالب',
  STUDENT_REMOVED: 'حذف سجل طالب',
  STUDENT_STOPPED: 'إيقاف طالب',
  STUDENT_RESUMED: 'رجوع طالب',
  GROUP_ADDED: 'إضافة لمجموعة',
  GROUP_LEFT: 'خروج من مجموعة',
  GROUP_MOVED: 'نقل بين المجموعات',
  FEE_CHANGED: 'تغيير قيمة الاشتراك',
  PAYMENT: 'تسجيل دفعة',
  PAYMENT_CANCELLED: 'إلغاء دفعة',
  ATTENDANCE: 'كشف حضور',
  ATTENDANCE_CORRECTED: 'تصحيح حضور',
  RESULT_PUBLISHED: 'نشر نتيجة',
  PAYMENT_SETTINGS: 'تعديل طرق استلام الدفع',
  RECEIPT_REJECTED: 'رفض إيصال دفع',
  LESSON_ATTENDANCE_SET: 'تعديل حضور حصة أونلاين',
  SESSION_CANCELLED: 'إلغاء حصة',
  SESSION_RESTORED: 'رجوع حصة ملغية',
  SESSION_ADDED: 'حصة تعويضية',
  SESSION_REMOVED: 'إلغاء حصة تعويضية',
};
const WHO: Record<string, string> = { TEACHER: 'المدرس', ASSISTANT: 'مساعد', OWNER: 'إدارة المنصة', PLATFORM_OWNER: 'إدارة المنصة' };

/** Who did what in the workspace. Written by the server only, so it cannot be edited. */
export function ActivityLogSection({ teacherId }: { teacherId: string }) {
  const q = useInfiniteQuery({
    queryKey: ['ws-activity', teacherId],
    queryFn: ({ pageParam }) => fetchActivity(teacherId, pageParam),
    initialPageParam: null as QueryDocumentSnapshot | null,
    getNextPageParam: (page) => page.last,
    staleTime: 60 * 1000,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-black flex items-center gap-2"><History className="w-5 h-5 text-[var(--accent)]" /> سجل النشاط</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">كل العمليات المهمة على الطلاب والحضور والمدفوعات والحصص. السجل للعرض بس وما بيتعدلش.</p>
      </div>
      {q.isError ? <p role="alert" className="text-xs font-bold text-red-600">تعذر تحميل السجل. حاول مرة أخرى.</p> : null}
      {q.isLoading ? <div className="h-40 rounded-2xl glass-card animate-pulse" aria-busy="true" /> : null}
      {q.isSuccess && !items.length ? <p className="p-8 text-center rounded-2xl glass-card text-xs text-slate-500">لسه مفيش عمليات متسجلة. السجل بيبدأ من أول عملية بعد تشغيله.</p> : null}
      {items.length ? (
        <ol className="rounded-2xl glass-card divide-y divide-[var(--glass-border)]">
          {items.map((e) => (
            <li key={e.id} className="p-3.5 flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-xs">
              <div className="min-w-0">
                <div className="font-bold text-sm">{LABEL[e.type] ?? e.type}{e.studentName ? <span dir="auto"> - {e.studentName}</span> : null}</div>
                {e.details ? <div dir="auto" className="text-slate-500 dark:text-slate-400 break-words">{e.details}</div> : null}
              </div>
              <div className="text-slate-500 dark:text-slate-400 shrink-0">
                {e.actorRole ? `${WHO[e.actorRole] ?? e.actorRole} • ` : ''}
                {e.at?.toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }) ?? ''}
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      {q.hasNextPage ? (
        <button type="button" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} className="w-full min-h-11 rounded-xl glass-card text-xs font-bold text-[var(--accent)] cursor-pointer">تحميل المزيد</button>
      ) : null}
    </section>
  );
}
