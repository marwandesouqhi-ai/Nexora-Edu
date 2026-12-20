import { useEffect, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Loader2,
  Play,
  Plus,
  Save,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import { db } from '../lib/firebase';
import type { PageProps } from './pageTypes';

export interface TutorialVideoItem {
  id: string;
  title: string;
  facebookUrl: string;
  duration?: string;
  tag?: string;
  thumbnailUrl?: string;
  active: boolean;
}

export interface SuccessPartnerItem {
  id: string;
  name: string;
  role: string;
  logoUrl?: string;
  active: boolean;
}

const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export function LandingContentPage(_props: PageProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [videos, setVideos] = useState<TutorialVideoItem[]>([]);
  const [partners, setPartners] = useState<SuccessPartnerItem[]>([]);

  useEffect(() => {
    let alive = true;
    getDoc(doc(db, 'platform_settings', 'landing_content'))
      .then((snap) => {
        if (!alive || !snap.exists()) return;
        const d = snap.data() || {};
        if (Array.isArray(d.tutorialVideos)) setVideos(d.tutorialVideos);
        if (Array.isArray(d.successPartners)) setPartners(d.successPartners);
      })
      .catch(() => {
        if (alive) setNotice({ ok: false, text: 'تعذر تحميل المحتوى الحالي' });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, []);

  const addVideo = () => {
    setVideos((prev) => [
      ...prev,
      { id: uid(), title: '', facebookUrl: '', duration: '', tag: 'شرح سريع', thumbnailUrl: '', active: true },
    ]);
  };

  const updateVideo = (id: string, patch: Partial<TutorialVideoItem>) => {
    setVideos((prev) => prev.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  };

  const removeVideo = (id: string) => {
    setVideos((prev) => prev.filter((v) => v.id !== id));
  };

  const moveVideo = (idx: number, dir: -1 | 1) => {
    setVideos((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const addPartner = () => {
    setPartners((prev) => [...prev, { id: uid(), name: '', role: '', logoUrl: '', active: true }]);
  };

  const updatePartner = (id: string, patch: Partial<SuccessPartnerItem>) => {
    setPartners((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const removePartner = (id: string) => {
    setPartners((prev) => prev.filter((p) => p.id !== id));
  };

  const handleSave = async () => {
    setNotice(null);
    const cleanVideos = videos
      .map((v) => ({
        id: v.id || uid(),
        title: v.title.trim(),
        facebookUrl: v.facebookUrl.trim(),
        duration: (v.duration || '').trim(),
        tag: (v.tag || '').trim(),
        thumbnailUrl: (v.thumbnailUrl || '').trim(),
        active: v.active !== false,
      }))
      .filter((v) => v.title && v.facebookUrl);

    for (const v of cleanVideos) {
      if (!/^https:\/\/.+/.test(v.facebookUrl)) {
        setNotice({ ok: false, text: `الرابط "${v.title}" يجب أن يبدأ بـ https://` });
        return;
      }
      if (v.thumbnailUrl && !/^https:\/\/.+/.test(v.thumbnailUrl)) {
        setNotice({ ok: false, text: `رابط الصورة المصغّرة لـ "${v.title}" يجب أن يبدأ بـ https://` });
        return;
      }
    }

    const cleanPartners = partners
      .map((p) => ({
        id: p.id || uid(),
        name: p.name.trim(),
        role: p.role.trim(),
        logoUrl: (p.logoUrl || '').trim(),
        active: p.active !== false,
      }))
      .filter((p) => p.name);

    setSaving(true);
    try {
      await setDoc(doc(db, 'platform_settings', 'landing_content'), {
        tutorialVideos: cleanVideos,
        successPartners: cleanPartners,
        updatedAt: serverTimestamp(),
      });
      setVideos(cleanVideos);
      setPartners(cleanPartners);
      setNotice({ ok: true, text: 'تم حفظ التعديلات وتحديث صفحة الشرح (/for-teachers) مباشرة!' });
    } catch {
      setNotice({ ok: false, text: 'تعذر الحفظ — تأكد من صلاحيات المالك' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-500 gap-2 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-[#1D4ED8]" />
        <span>جاري تحميل محتوى صفحة الشرح...</span>
      </div>
    );
  }

  return (
    <div dir="rtl" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white">محتوى صفحة الشرح والفيديوهات</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            تحكم بالكامل في فيديوهات شرح فيسبوك وشركاء النجاح في صفحة <code dir="ltr">/for-teachers</code> بدون إعادة نشر.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="https://nexora-edu-app.web.app/for-teachers"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-[#334155] px-3 py-2 text-xs font-bold hover:border-[#1D4ED8]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>معاينة الصفحة</span>
          </a>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-4 py-2 text-xs font-bold disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>حفظ ونشر فوراً</span>
          </button>
        </div>
      </div>

      {notice ? (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs font-bold border ${
            notice.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/50 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800/50 text-red-700 dark:text-red-300'
          }`}
        >
          {notice.text}
        </div>
      ) : null}

      {/* Tutorial Videos Manager */}
      <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Video className="w-5 h-5 text-[#1D4ED8]" />
            <h2 className="font-black text-base">فيديوهات شرح المنصة (روابط فيسبوك)</h2>
            <span className="rounded-full bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-[#60A5FA] px-2 py-0.5 text-[11px] font-bold">
              {videos.length}
            </span>
          </div>
          <button
            type="button"
            onClick={addVideo}
            className="inline-flex items-center gap-1 rounded-xl bg-[#1D4ED8] text-white px-3 py-1.5 text-xs font-bold hover:bg-[#1E40AF]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>إضافة فيديو</span>
          </button>
        </div>

        {videos.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-[#334155] p-6 text-center text-xs text-slate-500">
            لا توجد فيديوهات بعد. اضغط «إضافة فيديو» والصق رابط فيديو أو Reel من بيدج الفيسبوك.
          </div>
        ) : (
          <div className="space-y-3">
            {videos.map((v, idx) => (
              <div
                key={v.id}
                className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50/60 dark:bg-[#0A0F1C]/40 p-4 space-y-3"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={v.title}
                    onChange={(e) => updateVideo(v.id, { title: e.target.value })}
                    placeholder="عنوان الفيديو (مثال: إزاي تضيف طلابك في دقيقة)"
                    className="rounded-xl border border-slate-300 dark:border-[#334155] bg-white dark:bg-[#111827] px-3 py-2 text-xs"
                  />
                  <input
                    type="url"
                    dir="ltr"
                    value={v.facebookUrl}
                    onChange={(e) => updateVideo(v.id, { facebookUrl: e.target.value })}
                    placeholder="https://www.facebook.com/.../videos/..."
                    className="rounded-xl border border-slate-300 dark:border-[#334155] bg-white dark:bg-[#111827] px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={v.tag || ''}
                    onChange={(e) => updateVideo(v.id, { tag: e.target.value })}
                    placeholder="تصنيف (اختياري: شرح سريع / بث مباشر)"
                    className="rounded-xl border border-slate-300 dark:border-[#334155] bg-white dark:bg-[#111827] px-3 py-2 text-xs"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={v.duration || ''}
                      onChange={(e) => updateVideo(v.id, { duration: e.target.value })}
                      placeholder="المدة (مثال: 01:30)"
                      className="w-28 rounded-xl border border-slate-300 dark:border-[#334155] bg-white dark:bg-[#111827] px-3 py-2 text-xs"
                    />
                    <input
                      type="url"
                      dir="ltr"
                      value={v.thumbnailUrl || ''}
                      onChange={(e) => updateVideo(v.id, { thumbnailUrl: e.target.value })}
                      placeholder="رابط صورة مصغرة https://... (اختياري)"
                      className="flex-1 rounded-xl border border-slate-300 dark:border-[#334155] bg-white dark:bg-[#111827] px-3 py-2 text-xs"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={v.active !== false}
                      onChange={(e) => updateVideo(v.id, { active: e.target.checked })}
                      className="rounded"
                    />
                    <span>ظاهر في صفحة الشرح</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    {v.facebookUrl && /^https:\/\/.+/.test(v.facebookUrl) ? (
                      <a
                        href={v.facebookUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-[#334155] px-2 py-1 text-[11px] font-bold"
                      >
                        <Play className="w-3 h-3" /> تجربة الرابط
                      </a>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => moveVideo(idx, -1)}
                      disabled={idx === 0}
                      className="p-1.5 rounded-lg border border-slate-300 dark:border-[#334155] disabled:opacity-40"
                      title="لأعلى"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveVideo(idx, 1)}
                      disabled={idx === videos.length - 1}
                      className="p-1.5 rounded-lg border border-slate-300 dark:border-[#334155] disabled:opacity-40"
                      title="لأسفل"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeVideo(v.id)}
                      className="p-1.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400"
                      title="حذف"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Success Partners Manager */}
      <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-amber-600" />
            <h2 className="font-black text-base">شركاء النجاح</h2>
            <span className="rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[11px] font-bold">
              {partners.length}
            </span>
          </div>
          <button
            type="button"
            onClick={addPartner}
            className="inline-flex items-center gap-1 rounded-xl border border-amber-500 text-amber-700 dark:text-amber-300 px-3 py-1.5 text-xs font-bold hover:bg-amber-50 dark:hover:bg-amber-950/30"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>إضافة شريك</span>
          </button>
        </div>

        {partners.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-[#334155] p-6 text-center text-xs text-slate-500">
            لا يوجد شركاء مضافون حالياً — القسم مخفي تلقائياً من صفحة الشرح حتى تضيف أول شريك.
          </div>
        ) : (
          <div className="space-y-3">
            {partners.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50/60 dark:bg-[#0A0F1C]/40 p-3 grid grid-cols-1 md:grid-cols-[1fr_1fr_1.2fr_auto] gap-2 items-center"
              >
                <input
                  type="text"
                  value={p.name}
                  onChange={(e) => updatePartner(p.id, { name: e.target.value })}
                  placeholder="اسم الشريك / السنتر"
                  className="rounded-xl border border-slate-300 dark:border-[#334155] bg-white dark:bg-[#111827] px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={p.role}
                  onChange={(e) => updatePartner(p.id, { role: e.target.value })}
                  placeholder="الدور (مثال: شريك تعليمي / بوابة دفع)"
                  className="rounded-xl border border-slate-300 dark:border-[#334155] bg-white dark:bg-[#111827] px-3 py-2 text-xs"
                />
                <input
                  type="url"
                  dir="ltr"
                  value={p.logoUrl || ''}
                  onChange={(e) => updatePartner(p.id, { logoUrl: e.target.value })}
                  placeholder="رابط اللوجو https://... (اختياري)"
                  className="rounded-xl border border-slate-300 dark:border-[#334155] bg-white dark:bg-[#111827] px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={() => removePartner(p.id)}
                  className="p-2 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 justify-self-end"
                  title="حذف"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
