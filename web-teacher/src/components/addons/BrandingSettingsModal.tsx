import { useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import type { WorkspaceBranding } from '../../types/models';
import { compressImage, compressionNote } from '../../lib/imageCompressor';
import { updateWorkspaceBranding } from '../../lib/firestoreApi';
import { userMessage } from '../../lib/userMessage';
import { AddonModal, addonGhostBtn, addonInput, addonPrimaryBtn } from './AddonModal';

/** Owner-only editor for the centre name / logo shown across the portal, printouts and QR cards. */
export function BrandingSettingsModal({
  workspaceCode,
  current,
  readOnly,
  onSaved,
  onClose,
}: {
  workspaceCode: string | null;
  current: WorkspaceBranding | null;
  /** Assistants only see what is applied. */
  readOnly: boolean;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [centerName, setCenterName] = useState(current?.centerName ?? '');
  const [tagline, setTagline] = useState(current?.tagline ?? '');
  const [logo, setLogo] = useState<string | null>(current?.logoDataUrl ?? null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setErr(null);
    try {
      const r = await compressImage(file, 'logo');
      setLogo(r.dataUrl);
      setNote(compressionNote(r));
    } catch (e) {
      setErr(userMessage(e, 'تعذر معالجة الصورة'));
    }
  };

  const save = async (clear: boolean) => {
    if (!workspaceCode) {
      setErr('تعذر تحديد مساحة العمل، أعد تحميل الصفحة.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const nothing = !centerName.trim() && !tagline.trim() && !logo;
      await updateWorkspaceBranding(
        workspaceCode,
        clear || nothing ? null : { centerName, tagline, logoDataUrl: logo }
      );
      onSaved();
      onClose();
    } catch (e) {
      setErr(userMessage(e, 'تعذر حفظ هوية السنتر'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AddonModal title="هوية السنتر وشعاره" onClose={onClose}>
      {readOnly ? (
        <p className="text-xs text-amber-600 dark:text-amber-300 font-bold">
          التعديل متاح لصاحب الحساب فقط، وده الشكل المطبّق حالياً.
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <div className="w-20 h-20 rounded-2xl border border-dashed border-slate-300 dark:border-[#243447] bg-slate-50 dark:bg-[#0D1318] flex items-center justify-center overflow-hidden shrink-0">
          {logo ? (
            <img src={logo} alt="شعار السنتر" className="w-full h-full object-contain" />
          ) : (
            <ImagePlus className="w-7 h-7 text-slate-400" />
          )}
        </div>
        {!readOnly ? (
          <div className="space-y-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              aria-label="اختيار شعار السنتر"
              onChange={(e) => {
                void pick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <div className="flex gap-2 flex-wrap">
              <button type="button" className={addonGhostBtn} onClick={() => fileRef.current?.click()}>
                <ImagePlus className="w-4 h-4" />
                <span>{logo ? 'تغيير الشعار' : 'رفع شعار'}</span>
              </button>
              {logo ? (
                <button
                  type="button"
                  aria-label="حذف الشعار"
                  className={`${addonGhostBtn} text-red-600 dark:text-red-400`}
                  onClick={() => {
                    setLogo(null);
                    setNote(null);
                  }}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              ) : null}
            </div>
            {note ? <p className="text-[11px] text-slate-500 dark:text-slate-400">{note}</p> : null}
          </div>
        ) : null}
      </div>

      <label className="block space-y-1">
        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">اسم السنتر</span>
        <input
          className={addonInput}
          value={centerName}
          maxLength={80}
          disabled={readOnly}
          onChange={(e) => setCenterName(e.target.value)}
          placeholder="مثال: سنتر النور التعليمي"
        />
      </label>
      <label className="block space-y-1">
        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">وصف مختصر (اختياري)</span>
        <input
          className={addonInput}
          value={tagline}
          maxLength={100}
          disabled={readOnly}
          onChange={(e) => setTagline(e.target.value)}
          placeholder="مثال: ثانوية عامة · رياضيات"
        />
      </label>

      {err ? <p className="text-xs text-red-600 dark:text-red-400 font-bold">{err}</p> : null}

      {!readOnly ? (
        <div className="flex gap-2 justify-end flex-wrap">
          {current ? (
            <button type="button" className={addonGhostBtn} disabled={busy} onClick={() => void save(true)}>
              رجوع للشكل الافتراضي
            </button>
          ) : null}
          <button type="button" className={addonPrimaryBtn} disabled={busy} onClick={() => void save(false)}>
            {busy ? 'جارٍ الحفظ...' : 'حفظ'}
          </button>
        </div>
      ) : null}
    </AddonModal>
  );
}
