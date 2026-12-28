import { useState } from 'react';
import { compressImage, compressionNote } from '../lib/imageCompressor';
import {
  Eye,
  Image as ImageIcon,
  LayoutTemplate,
  Monitor,
  MousePointerClick,
  Pause,
  Pencil,
  Play,
  Plus,
  Smartphone,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import {
  deletePlatformAd,
  savePlatformAd,
  togglePlatformAdActive,
  tsToDate,
} from '../lib/firestoreApi';
import type {
  AdAccentTheme,
  AdBannerMode,
  AdPlacement,
  PlatformAd,
} from '../types/models';
import {
  AD_TEMPLATES,
  AdBannerVisual,
  type AdTemplatePreset,
} from '../components/ads/AdBannerTemplates';
import { fmtDate, fmtNum } from './derive';
import type { PageProps } from './pageTypes';
import { Badge, ConfirmModal, Empty, Field, Modal, cardCls, ghostBtn, inputCls, primaryBtn } from './ui';
import { userMessage } from '../lib/userMessage';
import { cairoDateKey, cairoInstant } from '../lib/utils';

const PLACEMENT_LABEL: Record<AdPlacement, string> = {
  student_portal: 'بوابة الطالب',
  teacher_starter: 'بوابة المدرس',
  both: 'الكل (الطالب + المدرس)',
};

function toInputDate(v: unknown): string {
  const d = tsToDate(v);
  if (!d) return '';
  return cairoDateKey(d);
}

interface AdFormInitial {
  ad?: PlatformAd;
  preset?: AdTemplatePreset;
}

function AdEditorModal({
  initial,
  onClose,
  onDone,
}: {
  initial: AdFormInitial;
  onClose: () => void;
  onDone: () => void;
}) {
  const existing = initial.ad;
  const preset = initial.preset;

  const [bannerMode, setBannerMode] = useState<AdBannerMode>(
    existing?.bannerMode ?? (preset ? 'template' : 'template')
  );
  const [templateId, setTemplateId] = useState<string>(
    existing?.templateId ?? preset?.id ?? AD_TEMPLATES[0].id
  );
  const [title, setTitle] = useState(existing?.title ?? preset?.title ?? '');
  const [sponsorName, setSponsorName] = useState(
    existing?.sponsorName ?? preset?.sponsorName ?? ''
  );
  const [headline, setHeadline] = useState(existing?.headline ?? preset?.headline ?? '');
  const [subheadline, setSubheadline] = useState(
    existing?.subheadline ?? preset?.subheadline ?? ''
  );
  const [ctaText, setCtaText] = useState(existing?.ctaText ?? preset?.ctaText ?? 'اعرف المزيد');
  const [accentTheme, setAccentTheme] = useState<AdAccentTheme>(
    existing?.accentTheme ?? preset?.accentTheme ?? 'emerald'
  );
  const [imageUrl, setImageUrl] = useState(existing?.imageUrl ?? '');
  const [imgNote, setImgNote] = useState('');
  const [targetUrl, setTargetUrl] = useState(existing?.targetUrl ?? 'https://wa.me/201006836041');
  const [placement, setPlacement] = useState<AdPlacement>(
    existing?.placement ?? preset?.defaultPlacement ?? 'both'
  );
  const [isActive, setIsActive] = useState(existing?.isActive ?? true);
  const [startsAt, setStartsAt] = useState(toInputDate(existing?.startsAt));
  const [endsAt, setEndsAt] = useState(toInputDate(existing?.endsAt));
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const applyPreset = (p: AdTemplatePreset) => {
    setTemplateId(p.id);
    if (!existing) {
      setTitle(p.title);
      setSponsorName(p.sponsorName);
      setHeadline(p.headline);
      setSubheadline(p.subheadline);
      setCtaText(p.ctaText);
      setAccentTheme(p.accentTheme);
      setPlacement(p.defaultPlacement);
    }
  };

  const submit = async () => {
    if (!title.trim() || !sponsorName.trim() || !headline.trim() || !targetUrl.trim()) {
      setErr('يرجى إدخال عنوان الحملة، اسم المعلن، العنوان الرئيسي، ورابط الوجهة.');
      return;
    }
    if (!/^https:\/\/\S+$/i.test(targetUrl.trim())) {
      setErr('رابط الوجهة يجب أن يبدأ بـ https://');
      return;
    }
    if (bannerMode === 'image') {
      const trimmedImg = imageUrl.trim();
      if (!trimmedImg) {
        setErr('يرجى رفع صورة البانر أو إدخال رابط الصورة.');
        return;
      }
      if (
        !/^https:\/\/\S+$/i.test(trimmedImg) &&
        !/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(trimmedImg)
      ) {
        setErr('صيغة الصورة غير صالحة. استخدم رابط https:// أو ارفع صورة JPG/PNG/WebP.');
        return;
      }
    }
    setBusy(true);
    setErr(null);
    try {
      await savePlatformAd({
        id: existing?.id,
        title,
        sponsorName,
        bannerMode,
        templateId: bannerMode === 'template' ? templateId : null,
        headline,
        subheadline,
        ctaText: ctaText || 'اعرف المزيد',
        accentTheme,
        imageUrl: bannerMode === 'image' ? imageUrl : null,
        targetUrl,
        placement,
        isActive,
        startsAt: startsAt ? cairoInstant(startsAt) : null,
        endsAt: endsAt ? cairoInstant(endsAt, '23:59:59') : null,
      });
      onDone();
      onClose();
    } catch (e) {
      setErr(userMessage(e, 'تعذر حفظ الإعلان'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={existing ? `تعديل إعلان: ${existing.title}` : 'إنشاء حملة إعلانية جديدة'} onClose={onClose}>
      <div className="space-y-4 max-h-[75vh] overflow-y-auto pe-1">
        {/* Mode switcher */}
        <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100 dark:bg-[#0D1318] border border-slate-200 dark:border-[#243447]">
          <button
            type="button"
            onClick={() => setBannerMode('template')}
            className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
              bannerMode === 'template'
                ? 'bg-white dark:bg-[#131D27] text-[#10B981] shadow-sm'
                : 'text-slate-500'
            }`}
          >
            <LayoutTemplate className="w-3.5 h-3.5" />
            <span>اختيار قالب جاهز (12 تصميم)</span>
          </button>
          <button
            type="button"
            onClick={() => setBannerMode('image')}
            className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
              bannerMode === 'image'
                ? 'bg-white dark:bg-[#131D27] text-[#10B981] shadow-sm'
                : 'text-slate-500'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>رفع صورة بانر مخصصة</span>
          </button>
        </div>

        {/* Live RTL Preview */}
        <div className="p-3 rounded-2xl bg-slate-100 dark:bg-[#0D1318] border border-slate-200 dark:border-[#243447] space-y-2">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
            <span>معاينة مباشرة</span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setPreviewDevice('desktop')}
                className={`p-1 rounded ${previewDevice === 'desktop' ? 'bg-[#10B981] text-white' : ''}`}
                title="كمبيوتر"
              >
                <Monitor className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice('mobile')}
                className={`p-1 rounded ${previewDevice === 'mobile' ? 'bg-[#10B981] text-white' : ''}`}
                title="موبايل"
              >
                <Smartphone className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className={previewDevice === 'mobile' ? 'max-w-[360px] mx-auto w-full' : 'w-full'}>
            <AdBannerVisual
              ad={{
                bannerMode,
                templateId,
                headline: headline || 'العنوان الرئيسي للإعلان',
                subheadline,
                ctaText: ctaText || 'اطلب الآن',
                sponsorName: sponsorName || 'اسم المعلن',
                accentTheme,
                imageUrl,
              }}
            />
          </div>
        </div>

        {bannerMode === 'template' ? (
          <Field label="القالب المختار">
            <select
              className={inputCls}
              value={templateId}
              onChange={(e) => {
                const p = AD_TEMPLATES.find((t) => t.id === e.target.value);
                if (p) applyPreset(p);
              }}
            >
              {AD_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.categoryLabel} — {t.title}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <div className="space-y-2">
            <Field label="رابط الصورة (URL) أو رفع من الجهاز (< 300KB)">
              <input
                className={inputCls}
                dir="ltr"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://..."
              />
            </Field>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0891B2] cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>رفع وضغط صورة بانر تلقائياً</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    const r = await compressImage(f, 'adBanner');
                    setImageUrl(r.dataUrl);
                    setImgNote(compressionNote(r));
                    setErr(null);
                  } catch (error) {
                    setErr(userMessage(error, 'تعذر قراءة الصورة'));
                  }
                }}
              />
            </label>
            {imgNote ? <div className="text-[11px] text-slate-500">{imgNote}</div> : null}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="اسم الحملة (داخلي)">
            <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="اسم المعلن / الجهة">
            <input className={inputCls} value={sponsorName} onChange={(e) => setSponsorName(e.target.value)} />
          </Field>
        </div>

        <Field label="العنوان الرئيسي للإعلان">
          <input className={inputCls} value={headline} onChange={(e) => setHeadline(e.target.value)} />
        </Field>

        <Field label="النص الفرعي / العرض (اختياري)">
          <input className={inputCls} value={subheadline} onChange={(e) => setSubheadline(e.target.value)} />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="نص زر الإجراء (CTA)">
            <input className={inputCls} value={ctaText} onChange={(e) => setCtaText(e.target.value)} />
          </Field>
          <Field label="لون القالب">
            <select
              className={inputCls}
              value={accentTheme}
              onChange={(e) => setAccentTheme(e.target.value as AdAccentTheme)}
            >
              <option value="emerald">زمردي (Emerald)</option>
              <option value="cyan">سماوي (Cyan)</option>
              <option value="amber">ذهبي (Amber)</option>
              <option value="gradient">متدرج Nexora</option>
            </select>
          </Field>
          <Field label="مكان الظهور">
            <select
              className={inputCls}
              value={placement}
              onChange={(e) => setPlacement(e.target.value as AdPlacement)}
            >
              <option value="student_portal">بوابة الطالب فقط</option>
              <option value="teacher_starter">المدرسين (Starter فقط)</option>
              <option value="both">الاثنان معاً</option>
            </select>
            {placement !== 'teacher_starter' && /للمدرسين|المدرس/.test(`${headline} ${subheadline}`) ? (
              <p className="mt-1 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                تنبيه: نص الإعلان موجّه للمدرسين لكنه سيظهر أيضاً للطلاب. اختر «المدرسين» لو الجمهور المقصود هو المدرس فقط.
              </p>
            ) : null}
          </Field>
        </div>

        <Field label="رابط الوجهة (واتساب / موقع المعلن)">
          <input
            className={inputCls}
            dir="ltr"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://wa.me/201..."
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="تاريخ البدء (اختياري)">
            <input type="date" className={inputCls} value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
          </Field>
          <Field label="تاريخ الانتهاء (اختياري)">
            <input type="date" className={inputCls} value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
          </Field>
        </div>

        <label className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          <span>حملة نشطة الآن</span>
        </label>

        {err ? <p className="text-xs text-red-600 dark:text-red-400 font-bold">{err}</p> : null}

        <div className="flex justify-end gap-2 pt-2">
          <button className={ghostBtn} onClick={onClose}>إلغاء</button>
          <button className={primaryBtn} disabled={busy} onClick={submit}>
            {busy ? 'جارٍ الحفظ...' : existing ? 'حفظ التعديلات' : 'نشر الإعلان الآن'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function AdsPage({ data, notify, search }: PageProps) {
  const [editor, setEditor] = useState<AdFormInitial | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);

  const ads = data.ads ?? [];
  const activeAdsCount = ads.filter((a) => a.isActive).length;
  const totalImpressions = ads.reduce((sum, a) => sum + (a.impressionsCount || 0), 0);
  const totalClicks = ads.reduce((sum, a) => sum + (a.clicksCount || 0), 0);
  const avgCtr = totalImpressions > 0 ? ((totalClicks * 100) / totalImpressions).toFixed(1) : '0.0';

  const q = search.trim().toLowerCase();
  const filteredAds = ads.filter(
    (a) =>
      !q ||
      a.title.toLowerCase().includes(q) ||
      a.sponsorName.toLowerCase().includes(q) ||
      a.headline.toLowerCase().includes(q)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-white">
            إدارة الإعلانات الداخلية (Ad Manager)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            تظهر الإعلانات في بوابة الطالب وبوابة المدرس حسب مكان الظهور المحدد لكل إعلان
          </p>
        </div>
        <button className={primaryBtn} onClick={() => setEditor({})}>
          <Plus className="w-4 h-4" /> إنشاء إعلان جديد
        </button>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`${cardCls} p-4`}>
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>إجمالي الإعلانات النشطة</span>
            <Sparkles className="w-4 h-4 text-[#10B981]" />
          </div>
          <div className="text-2xl font-black mt-1">{fmtNum(activeAdsCount)}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">من أصل {fmtNum(ads.length)} حملة</div>
        </div>
        <div className={`${cardCls} p-4`}>
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>إجمالي المشاهدات</span>
            <Eye className="w-4 h-4 text-[#06B6D4]" />
          </div>
          <div className="text-2xl font-black mt-1">{fmtNum(totalImpressions)}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">ظهور فعلي في الشاشة</div>
        </div>
        <div className={`${cardCls} p-4`}>
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>إجمالي النقرات</span>
            <MousePointerClick className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-black mt-1">{fmtNum(totalClicks)}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">تحويل مباشر للمعلن</div>
        </div>
        <div className={`${cardCls} p-4`}>
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>متوسط نسبة النقر (CTR)</span>
            <TrendingUp className="w-4 h-4 text-[#10B981]" />
          </div>
          <div className="text-2xl font-black mt-1 text-[#10B981]">{avgCtr}%</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">معدل التفاعل الكلي</div>
        </div>
      </div>

      {/* Campaigns Table */}
      <div className={`${cardCls} p-5 overflow-x-auto`}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="font-black text-base text-slate-900 dark:text-white">
            الحملات الإعلانية ({fmtNum(filteredAds.length)})
          </h2>
          <button type="button" className={ghostBtn} onClick={() => setShowTemplates((v) => !v)}>
            {showTemplates ? 'إخفاء القوالب' : 'إنشاء من قالب'}
          </button>
        </div>
        {filteredAds.length === 0 ? (
          <Empty>لا توجد حملات مسجلة بعد — اختر أحد القوالب الجاهزة بالأسفل للبدء.</Empty>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400 text-right">
                <th className="py-2 font-bold">المعاينة</th>
                <th className="font-bold">الحملة والمعلن</th>
                <th className="font-bold">الاستهداف</th>
                <th className="font-bold">الحالة</th>
                <th className="font-bold">المشاهدات</th>
                <th className="font-bold">النقرات</th>
                <th className="font-bold">CTR %</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filteredAds.map((ad) => {
                const imp = ad.impressionsCount || 0;
                const clk = ad.clicksCount || 0;
                const ctr = imp > 0 ? ((clk * 100) / imp).toFixed(1) : '0.0';
                const endDate = tsToDate(ad.endsAt);
                const expired = Boolean(endDate && endDate.getTime() < Date.now());
                return (
                  <tr key={ad.id} className="border-t border-slate-100 dark:border-[#243447]">
                    <td className="py-3 pe-3">
                      <AdBannerVisual ad={ad} compact />
                    </td>
                    <td>
                      <div className="font-bold text-slate-900 dark:text-white">{ad.title}</div>
                      <div className="text-[11px] text-slate-500">{ad.sponsorName}</div>
                      {endDate ? (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">ينتهي: {fmtDate(endDate)}</div>
                      ) : null}
                    </td>
                    <td>
                      <Badge tone="muted">{PLACEMENT_LABEL[ad.placement]}</Badge>
                    </td>
                    <td>
                      {expired ? (
                        <Badge tone="bad">منتهي</Badge>
                      ) : ad.isActive ? (
                        <Badge tone="ok">نشط</Badge>
                      ) : (
                        <Badge tone="warn">متوقف</Badge>
                      )}
                    </td>
                    <td className="font-bold">{fmtNum(imp)}</td>
                    <td className="font-bold">{fmtNum(clk)}</td>
                    <td className="font-black text-[#10B981]">{ctr}%</td>
                    <td className="text-left whitespace-nowrap space-x-1.5 space-x-reverse">
                      <button
                        type="button"
                        className="min-w-9 min-h-9 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#10B981] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
                        disabled={busyId === ad.id}
                        aria-label={ad.isActive ? `إيقاف الحملة ${ad.title} مؤقتاً` : `تفعيل الحملة ${ad.title}`}
                        title={ad.isActive ? 'إيقاف مؤقت' : 'تفعيل'}
                        onClick={async () => {
                          setBusyId(ad.id);
                          try {
                            await togglePlatformAdActive(ad.id, !ad.isActive);
                            await data.refresh();
                          } catch (e) {
                            notify(userMessage(e, ad.isActive ? 'تعذر إيقاف الإعلان. حاول مرة أخرى.' : 'تعذر تشغيل الإعلان. حاول مرة أخرى.'), 'err');
                          } finally {
                            setBusyId(null);
                          }
                        }}
                      >
                        {ad.isActive ? <Pause className="w-3.5 h-3.5 inline" /> : <Play className="w-3.5 h-3.5 inline" />}
                      </button>
                      <button
                        type="button"
                        className="min-w-9 min-h-9 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#10B981] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
                        onClick={() => setEditor({ ad })}
                        aria-label={`تعديل الحملة ${ad.title}`}
                        title="تعديل"
                      >
                        <Pencil className="w-3.5 h-3.5 inline" />
                      </button>
                      <button
                        type="button"
                        className="min-w-9 min-h-9 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold text-red-500 hover:border-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
                        disabled={busyId === ad.id}
                        aria-label={`حذف الحملة ${ad.title}`}
                        title="حذف"
                        onClick={() => setDeleteTarget({ id: ad.id, title: ad.title })}
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Quick 12-Template Gallery */}
      {showTemplates || ads.length === 0 ? (
      <div className={`${cardCls} p-5 space-y-4`}>
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-black text-base text-slate-900 dark:text-white">
              قوالب جاهزة بضغطة زر (12 تصميم تعليمي)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              اختر أي قالب وعدّل العنوان ورابط الواتساب وانشره فوراً بدون مصمم جرافيك
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {AD_TEMPLATES.map((preset) => (
            <div
              key={preset.id}
              className="rounded-2xl border border-slate-200 dark:border-[#243447] p-3 space-y-2.5 bg-slate-50/50 dark:bg-[#0D1318]/40"
            >
              <AdBannerVisual
                ad={{
                  bannerMode: 'template',
                  templateId: preset.id,
                  headline: preset.headline,
                  subheadline: preset.subheadline,
                  ctaText: preset.ctaText,
                  sponsorName: preset.sponsorName,
                  accentTheme: preset.accentTheme,
                  imageUrl: null,
                }}
              />
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[11px] font-bold text-slate-500">
                  الاستهداف: {PLACEMENT_LABEL[preset.defaultPlacement]}
                </span>
                <button
                  type="button"
                  onClick={() => setEditor({ preset })}
                  className="px-3 py-1.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-bold cursor-pointer"
                >
                  استخدام هذا القالب
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
      ) : null}

      {editor ? (
        <AdEditorModal
          initial={editor}
          onClose={() => setEditor(null)}
          onDone={() => {
            void data.refresh();
          }}
        />
      ) : null}
      {deleteTarget ? (
        <ConfirmModal
          title="تأكيد حذف الحملة الإعلانية"
          message={`هل تريد حذف الحملة الإعلانية "${deleteTarget.title}" نهائياً؟`}
          confirmLabel="حذف الحملة"
          tone="danger"
          busy={busyId === deleteTarget.id}
          onConfirm={async () => {
            const target = deleteTarget;
            setBusyId(target.id);
            try {
              await deletePlatformAd(target.id);
              await data.refresh();
              notify(`تم حذف الحملة "${target.title}"`);
              setDeleteTarget(null);
            } catch (e) {
              notify(userMessage(e, 'تعذر حذف الحملة'), 'err');
            } finally {
              setBusyId(null);
            }
          }}
          onClose={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}
