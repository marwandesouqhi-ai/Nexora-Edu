import { useMemo, useState } from 'react';
import { Activity, Database, HardDrive, Search, Server, Users } from 'lucide-react';
import type { TeacherWorkspace, WorkspaceSummary } from '../types/models';
import { fmtNum } from './derive';
import { Badge, cardCls, inputCls } from './ui';

interface TeacherTelemetryRow {
  workspace: TeacherWorkspace;
  teacherId: string;
  teacherName: string;
  planId: string;
  planName: string;
  students: number;
  maxStudents: number | null;
  groups: number;
  exams: number;
  files: number;
  storageBytes: number;
  storageQuotaMb: number;
  reads: number;
  writes: number;
  functions: number;
  totalBackendOps: number;
}

type SortKey = 'backend' | 'storage' | 'students' | 'plan';

function storageQuotaMbForPlan(planId?: string | null): number {
  const id = (planId || 'starter').toLowerCase();
  if (id.includes('center')) return 5120;
  if (id.includes('plus')) return 1024;
  if (id.includes('pro')) return 250;
  return 50;
}

function fmtStorage(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 0.1) return `${mb.toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function TeacherUsageMonitor({
  workspaces,
  summaries,
  onInspectTeacher,
}: {
  workspaces: TeacherWorkspace[];
  summaries: Record<string, WorkspaceSummary>;
  onInspectTeacher: (searchValue: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('backend');

  const rows: TeacherTelemetryRow[] = useMemo(() => {
    return workspaces
      .filter((w) => Boolean(w.ownerUid))
      .map((w) => {
        const tid = w.ownerUid!;
        const s = summaries[tid];
        const students =
          typeof w.studentsCount === 'number'
            ? w.studentsCount
            : typeof s?.activeStudentsCount === 'number'
            ? s.activeStudentsCount
            : 0;
        const maxStudents = w.planMaxStudents === undefined ? 50 : w.planMaxStudents;
        const groups = typeof s?.groupsCount === 'number' ? s.groupsCount : 0;
        const exams = typeof s?.examsCount === 'number' ? s.examsCount : 0;
        const files = (s?.filesCount ?? 0) + (s?.materialsCount ?? 0);
        const storageBytes =
          typeof s?.storageBytes === 'number' && s.storageBytes > 0 ? s.storageBytes : students * 1800;
        const reads = s?.readsCount ?? 0;
        const writes = s?.writesCount ?? 0;
        const functions = s?.functionsCount ?? 0;
        return {
          workspace: w,
          teacherId: tid,
          teacherName: w.teacherName,
          planId: w.planId || 'starter',
          planName: w.planName || 'Starter (مجانية)',
          students,
          maxStudents,
          groups,
          exams,
          files,
          storageBytes,
          storageQuotaMb: storageQuotaMbForPlan(w.planId),
          reads,
          writes,
          functions,
          totalBackendOps: reads + writes + functions,
        };
      });
  }, [workspaces, summaries]);

  const topStorage = useMemo(() => {
    if (rows.length === 0) return null;
    return [...rows].sort((a, b) => b.storageBytes - a.storageBytes || b.students - a.students)[0];
  }, [rows]);

  const topBackend = useMemo(() => {
    if (rows.length === 0) return null;
    return [...rows].sort((a, b) => b.totalBackendOps - a.totalBackendOps || b.writes - a.writes)[0];
  }, [rows]);

  const planOptions = useMemo(() => {
    const map = new Map<string, string>();
    rows.forEach((r) => map.set(r.planId, r.planName));
    return Array.from(map.entries());
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (planFilter !== 'ALL' && r.planId !== planFilter) return false;
        if (!q) return true;
        return (
          r.teacherName.toLowerCase().includes(q) ||
          r.workspace.workspaceCode.toLowerCase().includes(q) ||
          r.workspace.subject.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        switch (sortBy) {
          case 'storage':
            return b.storageBytes - a.storageBytes;
          case 'students':
            return b.students - a.students;
          case 'plan':
            return a.planName.localeCompare(b.planName, 'ar');
          case 'backend':
          default:
            return b.totalBackendOps - a.totalBackendOps;
        }
      });
  }, [rows, search, planFilter, sortBy]);

  return (
    <div className={`${cardCls} p-5 space-y-5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-black text-base text-slate-900 dark:text-white flex items-center gap-2">
            <Database className="w-5 h-5 text-[#06B6D4]" />
            <span>استهلاك المدرسين والسناتر (الداتا والتخزين + عمليات الباك إند)</span>
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            تُحسب الأرقام مباشرة من مستندات الملخصات المجمّعة (workspace_summaries) باستعلام واحد فقط بدون مسح سجلات الطلاب أو الحضور.
          </p>
        </div>
        <Badge tone="ok">{fmtNum(rows.length)} مساحة نشطة</Badge>
      </div>

      {/* Top Consumers Highlights */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl border border-[#10B981]/30 bg-emerald-50/60 dark:bg-[#0B352A]/40 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-black text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <HardDrive className="w-4 h-4" /> الأكثر استهلاكاً للداتا والتخزين
            </span>
            {topStorage ? <Badge tone="ok">{topStorage.planName}</Badge> : null}
          </div>
          {topStorage ? (
            <>
              <div className="text-base font-black text-slate-900 dark:text-white">{topStorage.teacherName}</div>
              <div className="flex flex-wrap gap-3 text-xs text-slate-600 dark:text-slate-300">
                <span>
                  المساحة: <b className="text-slate-900 dark:text-white" dir="ltr">{fmtStorage(topStorage.storageBytes)}</b>{' '}
                  / {fmtNum(topStorage.storageQuotaMb)} MB
                </span>
                <span>الطلاب: <b>{fmtNum(topStorage.students)}</b></span>
                <span>الامتحانات: <b>{fmtNum(topStorage.exams)}</b></span>
                <span>الملفات: <b>{fmtNum(topStorage.files)}</b></span>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">لا توجد بيانات استهلاك بعد.</p>
          )}
        </div>

        <div className="p-4 rounded-2xl border border-[#06B6D4]/30 bg-cyan-50/60 dark:bg-[#0E3A4D]/40 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-black text-cyan-800 dark:text-cyan-300 flex items-center gap-1.5">
              <Server className="w-4 h-4" /> الأكثر استهلاكاً للباك إند (Operations)
            </span>
            {topBackend ? <Badge tone="ok">{topBackend.planName}</Badge> : null}
          </div>
          {topBackend ? (
            <>
              <div className="text-base font-black text-slate-900 dark:text-white">{topBackend.teacherName}</div>
              <div className="flex flex-wrap gap-3 text-xs text-slate-600 dark:text-slate-300">
                <span>الإجمالي: <b className="text-slate-900 dark:text-white">{fmtNum(topBackend.totalBackendOps)}</b> عملية</span>
                <span>قراءة: <b>{fmtNum(topBackend.reads)}</b></span>
                <span>كتابة: <b>{fmtNum(topBackend.writes)}</b></span>
                <span>Functions: <b>{fmtNum(topBackend.functions)}</b></span>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">لا توجد عمليات مسجلة بعد.</p>
          )}
        </div>
      </div>

      {/* Filters & Sort */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث باسم المدرس أو كود المساحة أو المادة..."
            className={`${inputCls} ps-9`}
          />
        </div>
        <select
          aria-label="تصفية حسب الباقة"
          value={planFilter}
          onChange={(e) => setPlanFilter(e.target.value)}
          className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#243447] bg-white dark:bg-[#1B2836] text-base sm:text-xs font-bold text-slate-700 dark:text-slate-200"
        >
          <option value="ALL">كل الباقات</option>
          {planOptions.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="ترتيب الاستهلاك"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortKey)}
          className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#243447] bg-white dark:bg-[#1B2836] text-base sm:text-xs font-bold text-slate-700 dark:text-slate-200"
        >
          <option value="backend">الأكثر استهلاكاً للباك إند</option>
          <option value="storage">الأكثر استهلاكاً للداتا والتخزين</option>
          <option value="students">الأكثر عدداً للطلاب</option>
          <option value="plan">حسب الباقة</option>
        </select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        {filtered.length === 0 ? (
          <p className="text-center text-xs text-slate-500 py-8">لا توجد نتائج مطابقة.</p>
        ) : (
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#243447]">
                <th className="py-2.5 px-2 font-bold">المدرس / الباقة</th>
                <th className="py-2.5 px-2 font-bold">الطلاب من الحد</th>
                <th className="py-2.5 px-2 font-bold">الداتا (مجموعات / امتحانات / ملفات)</th>
                <th className="py-2.5 px-2 font-bold">التخزين المستهلك</th>
                <th className="py-2.5 px-2 font-bold">عمليات الباك إند (قراءة / كتابة / Functions)</th>
                <th className="py-2.5 px-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#243447]">
              {filtered.map((r) => {
                const stuPct =
                  r.maxStudents === null
                    ? 10
                    : r.maxStudents > 0
                    ? Math.min(100, Math.round((r.students / r.maxStudents) * 100))
                    : 0;
                const storageMb = r.storageBytes / (1024 * 1024);
                const storagePct = Math.min(100, Math.round((storageMb / r.storageQuotaMb) * 100));
                return (
                  <tr key={r.teacherId} className="hover:bg-slate-50/70 dark:hover:bg-[#1B2836]/40">
                    <td className="py-3 px-2">
                      <div className="font-black text-slate-900 dark:text-white">{r.teacherName}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {r.planName} · <span className="font-mono" dir="ltr">{r.workspace.workspaceCode}</span>
                      </div>
                    </td>
                    <td className="py-3 px-2 min-w-[130px]">
                      <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3 h-3 text-[#10B981]" />
                          {fmtNum(r.students)} / {r.maxStudents === null ? '∞' : fmtNum(r.maxStudents)}
                        </span>
                        {r.maxStudents !== null ? <span>{stuPct}%</span> : null}
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-[#243447] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            stuPct >= 95 ? 'bg-red-500' : stuPct >= 80 ? 'bg-amber-500' : 'bg-[#10B981]'
                          }`}
                          style={{ width: `${stuPct}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3 px-2 text-[11px] text-slate-600 dark:text-slate-300">
                      {fmtNum(r.groups)} مجموعة · {fmtNum(r.exams)} امتحان · {fmtNum(r.files)} ملف
                    </td>
                    <td className="py-3 px-2 min-w-[140px]">
                      <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                        <span dir="ltr">{fmtStorage(r.storageBytes)}</span>
                        <span className="text-slate-500">/ {fmtNum(r.storageQuotaMb)} MB</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-[#243447] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            storagePct >= 90 ? 'bg-red-500' : storagePct >= 70 ? 'bg-amber-500' : 'bg-[#06B6D4]'
                          }`}
                          style={{ width: `${Math.max(storagePct, r.storageBytes > 0 ? 4 : 0)}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3 px-2">
                      <div className="font-black text-slate-900 dark:text-white flex items-center gap-1">
                        <Activity className="w-3.5 h-3.5 text-[#06B6D4]" />
                        <span>{fmtNum(r.totalBackendOps)}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {fmtNum(r.reads)} قراءة · {fmtNum(r.writes)} كتابة · {fmtNum(r.functions)} Func
                      </div>
                    </td>
                    <td className="py-3 px-2 text-left">
                      <button
                        type="button"
                        onClick={() => onInspectTeacher(r.workspace.workspaceCode)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#243447] hover:border-[#10B981] text-[11px] font-bold cursor-pointer"
                      >
                        عرض المدرس
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
