import { useEffect, useRef, useState } from 'react';
import { DialogGuard } from './DialogGuard';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { formatDateDMY, parseFaslyQrPayload, type ParsedFaslyQr } from '../lib/utils';
import { userMessage } from '../lib/userMessage';

interface QrScannerModalProps {
  onScanSuccess: (parsed: ParsedFaslyQr) => Promise<string>;
  onClose: () => void;
  /** The day the cards are recorded on. */
  dateKey: string;
  isToday: boolean;
}

export function QrScannerModal({
  onScanSuccess,
  onClose,
  dateKey,
  isToday,
}: QrScannerModalProps) {
  const [manualInput, setManualInput] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastCodeRef = useRef<string>('');

  const handleDecoded = async (rawText: string) => {
    if (busy || rawText === lastCodeRef.current) return;
    lastCodeRef.current = rawText;
    setTimeout(() => {
      lastCodeRef.current = '';
    }, 2500);

    const parsed = parseFaslyQrPayload(rawText);
    if (!parsed) {
      setStatusMsg({
        type: 'err',
        text: 'صيغة غير صالحة. اكتب كود الطالب اللي بيبدأ بـ STU- أو رقم البطاقة.',
      });
      return;
    }
    // Every card is looked up among this workspace's own students, also the old ones printed by another teacher.
    setBusy(true);
    try {
      const msg = await onScanSuccess(parsed);
      setStatusMsg({ type: 'ok', text: msg });
    } catch (e) {
      setStatusMsg({
        type: 'err',
        text: userMessage(e, 'تعذر تسجيل الحضور'),
      });
    } finally {
      setBusy(false);
    }
  };

  // the camera callback is registered once, so it must reach the latest handler through a ref
  const decodeRef = useRef(handleDecoded);
  decodeRef.current = handleDecoded;

  useEffect(() => {
    let cancelled = false;
    let started = false;
    const scanner = new Html5Qrcode('nexora-qr-reader');
    scannerRef.current = scanner;

    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          void decodeRef.current(decodedText);
        },
        () => {}
      )
      .then(() => {
        started = true;
        if (cancelled) {
          scanner
            .stop()
            .then(() => scanner.clear())
            .catch(() => {});
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCameraOff(true);
          // the camera can be refused after a pasted code was already handled: keep that result on screen
          setStatusMsg((shown) => shown ?? { type: 'err', text: 'تعذر فتح الكاميرا — يمكنك لصق كود QR يدوياً بالأسفل.' });
        }
      });

    return () => {
      cancelled = true;
      if (started && scanner.isScanning) {
        scanner
          .stop()
          .then(() => scanner.clear())
          .catch(() => {});
      }
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md glass-card rounded-3xl overflow-hidden shadow-2xl">
        <DialogGuard onClose={onClose} label="ماسح QR للحضور والانصراف" />
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--glass-border)]">
          <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
            <Camera className="w-5 h-5 text-[var(--accent)]" />
            <span>ماسح QR للحضور والانصراف</span>
          </div>
          <button
            onClick={onClose}
            aria-label="إغلاق الماسح"
            className="p-1.5 rounded-lg hover:bg-[var(--glass-bg-soft)] text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p
            className={`px-3 py-2 rounded-xl text-xs font-bold ${
              isToday ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'bg-amber-500/15 text-amber-800 dark:text-amber-200'
            }`}
          >
            {isToday ? 'الحضور بيتسجل على النهارده' : 'انتبه: الحضور بيتسجل على كشف يوم'} <span>{formatDateDMY(dateKey)}</span>
          </p>
          <div
            id="nexora-qr-reader"
            className={`w-full rounded-2xl overflow-hidden bg-slate-900 transition-all ${
              cameraOff ? 'hidden' : 'min-h-[240px]'
            }`}
          />

          {statusMsg ? (
            <div
              className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                statusMsg.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-[var(--accent-soft)] text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-300'
              }`}
            >
              {statusMsg.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{statusMsg.text}</span>
            </div>
          ) : null}

          <div className="flex gap-2">
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="اكتب كود الطالب STU-… أو رقم البطاقة"
              aria-label="كود الطالب أو رقم البطاقة"
              className="flex-1 px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-xs text-slate-900 dark:text-white"
            />
            <button
              onClick={() => handleDecoded(manualInput)}
              disabled={!manualInput.trim() || busy}
              className="px-4 py-2 rounded-xl accent-btn text-xs font-bold disabled:opacity-50"
            >
              تحقق
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
