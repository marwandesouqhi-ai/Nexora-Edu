import { useEffect, useState } from 'react';
import { Check, Copy, Gift, Loader2, Share2, Users } from 'lucide-react';
import { fetchMyReferralSummary, type ReferralSummary } from '../lib/referralsApi';
import { openWhatsApp } from '../lib/utils';

export function TeacherReferralCard() {
  const [data, setData] = useState<ReferralSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchMyReferralSummary()
      .then((res) => { if (alive) setData(res); })
      .catch(() => { /* keep hidden on error */ })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  if (loading) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-4 flex items-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin text-[#1D4ED8]" />
        <span>جاري تحميل برنامج دعوة المدرسين...</span>
      </div>
    );
  }
  if (!data) return null;

  const shareMessage = [
    'السلام عليكم، أرشّح لك منصة Nexora Edu لإدارة المجموعات والحضور بالـ QR والامتحانات الأونلاين ومتابعة أولياء الأمور والمدفوعات بكل سهولة.',
    `يمكنك التسجيل من رابط الدعوة التالي لتحصل معنا على إعفاء من العمولة لأول ${data.creditsPerReferral} طلاب مجاناً:`,
    data.shareUrl,
  ].join('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(data.shareUrl);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = data.shareUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="rounded-2xl bg-gradient-to-l from-amber-50 to-blue-50/70 dark:from-amber-950/25 dark:to-blue-950/30 border border-amber-200/80 dark:border-amber-800/40 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
            <Gift className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-black text-sm text-slate-900 dark:text-white">
              ادعُ زميلك المدرس — واكسبوا الاتنين إعفاء من العمولة!
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              لكل مدرس يسجّل من رابطك، تحصل أنت وهو على إعفاء من عمولة المنصة لأول{' '}
              <b>{data.creditsPerReferral} طلاب</b>.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="rounded-xl bg-white/80 dark:bg-[#0B1120]/60 border border-slate-200 dark:border-[#1F2937] px-3 py-1.5 text-center">
            <div className="text-[10px] text-slate-500 flex items-center gap-1 justify-center">
              <Users className="w-3 h-3" /> دعوات
            </div>
            <div className="text-sm font-black text-[#1D4ED8] dark:text-[#60A5FA]">{data.referredCount}</div>
          </div>
          <div className="rounded-xl bg-white/80 dark:bg-[#0B1120]/60 border border-slate-200 dark:border-[#1F2937] px-3 py-1.5 text-center">
            <div className="text-[10px] text-slate-500">رصيد مجاني</div>
            <div className="text-sm font-black text-amber-600 dark:text-amber-400">{data.freeStudentCredits} طالب</div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <code
          dir="ltr"
          className="flex-1 min-w-[200px] rounded-xl bg-white/90 dark:bg-[#0B1120]/80 border border-slate-200 dark:border-[#1F2937] px-3 py-2 text-xs font-mono text-slate-700 dark:text-slate-200 truncate"
        >
          {data.shareUrl}
        </code>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-[#334155] bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-bold hover:border-[#1D4ED8]"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'تم النسخ' : 'نسخ الرابط'}</span>
        </button>
        <button
          type="button"
          onClick={() => openWhatsApp('', shareMessage)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-xs font-bold"
        >
          <Share2 className="w-3.5 h-3.5" />
          <span>مشاركة لمدرس واتساب</span>
        </button>
      </div>
    </div>
  );
}
