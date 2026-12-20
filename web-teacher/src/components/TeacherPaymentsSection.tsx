import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Loader2, Search, Users, Wallet } from 'lucide-react';
import {
  fetchTeacherPaidEnrollments,
  formatDateAr,
  formatDateTimeAr,
  type MonthlyEnrollment,
} from '../lib/hostedPaymentsApi';

export function TeacherPaymentsSection({ teacherId }: { teacherId: string }) {
  const [items, setItems] = useState<MonthlyEnrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('ALL');
  const [err, setErr] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErr('');
    fetchTeacherPaidEnrollments(teacherId)
      .then((list) => {
        if (active) setItems(list);
      })
      .catch(() => {
        if (active) setErr('تعذر تحميل بيانات المدفوعات والمشتركين حالياً');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [teacherId]);

  const groups = useMemo(() => {
    const set = new Set<string>();
    items.forEach((i) => {
      if (i.groupName) set.add(i.groupName);
    });
    return Array.from(set);
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (groupFilter !== 'ALL' && i.groupName !== groupFilter) return false;
      if (!q) return true;
      return (
        i.studentName.toLowerCase().includes(q) ||
        i.groupName.toLowerCase().includes(q) ||
        (i.referenceId || '').toLowerCase().includes(q)
      );
    });
  }, [items, search, groupFilter]);

  const totalSubscription = useMemo(
    () => filtered.reduce((acc, i) => acc + Number(i.subscriptionAmount || 0), 0),
    [filtered]
  );

  return (
    <div className="space-y-4" dir="rtl">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#111827] p-4 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#1D4ED8]/10 text-[#1D4ED8] dark:text-[#3B82F6] flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي المشتركين الدافعين</div>
            <div className="text-2xl font-black text-slate-900 dark:text-white">{filtered.length}</div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#111827] p-4 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-amber-500/15 text-[#D97706] dark:text-[#FBBF24] flex items-center justify-center">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي قيمة الاشتراكات الأصلية</div>
            <div className="text-2xl font-black text-slate-900 dark:text-white">{totalSubscription} ج.م</div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم الطالب أو المجموعة أو رقم المرجع..."
            className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0A0F1C] pr-9 pl-3 py-2 text-xs text-slate-900 dark:text-white"
          />
        </div>
        <select
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
          className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0A0F1C] px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100"
        >
          <option value="ALL">كل المجموعات</option>
          {groups.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
      </div>

      {err ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-bold text-red-700 dark:text-red-300">
          {err}
        </div>
      ) : null}

      {loading ? (
        <div className="py-10 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#1D4ED8] dark:text-[#3B82F6]" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-[#1F2937] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          لا توجد اشتراكات إلكترونية مدفوعة حتى الآن.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#111827]">
          <table className="w-full text-xs text-right">
            <thead className="bg-[#F8FAFC] dark:bg-[#0A0F1C] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F2937]">
              <tr>
                <th className="py-3 px-4 font-bold">اسم الطالب</th>
                <th className="py-3 px-4 font-bold">المجموعة</th>
                <th className="py-3 px-4 font-bold">قيمة الاشتراك</th>
                <th className="py-3 px-4 font-bold">وقت الدفع</th>
                <th className="py-3 px-4 font-bold">بداية ونهاية الاشتراك</th>
                <th className="py-3 px-4 font-bold">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1F2937]">
              {filtered.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-[#1B253A]/40">
                  <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">{row.studentName}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{row.groupName}</td>
                  <td className="py-3 px-4 font-black text-[#1D4ED8] dark:text-[#3B82F6]">
                    {Number(row.subscriptionAmount || 0)} ج.م
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {formatDateTimeAr(row.paidAt)}
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <CalendarClock className="w-3.5 h-3.5 text-[#D97706] dark:text-[#FBBF24]" />
                      <span>
                        {formatDateAr(row.startDate)} ← {formatDateAr(row.endDate)}
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 text-[10px] font-bold">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>مدفوع</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
