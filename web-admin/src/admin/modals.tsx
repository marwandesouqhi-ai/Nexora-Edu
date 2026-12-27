import { useState } from 'react';
import { replySupportTicket } from '../lib/firestoreApi';
import {
  buildTicketWhatsAppMessage,
  displayWhatsAppPhone,
  formatEgyptianWhatsAppPhone,
  getTicketSenderRole,
  openWhatsAppChat,
  shortTicketId,
} from '../lib/whatsappHelper';
import type { SupportTicket } from '../types/models';
import { userMessage } from '../lib/userMessage';
import { Field, Modal, ghostBtn, inputCls, primaryBtn } from './ui';

function WhatsAppSvg({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.82 14.01c-.24.68-1.42 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.66-.61-2.92-1.26-4.82-4.2-4.97-4.4-.14-.2-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.58-.36.78-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.15.07.14.12.31.02.5-.09.2-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.75 1.24 1.61 2.01 1.11.99 2.04 1.29 2.33 1.44.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.19-.29.39-.24.65-.14.27.1 1.69.8 1.98.94.29.14.48.22.55.34.07.12.07.7-.17 1.38z" />
    </svg>
  );
}

export function ReplyModal({
  ticket,
  onClose,
  onDone,
}: {
  ticket: SupportTicket;
  onClose: () => void;
  onDone: () => void;
}) {
  const [status, setStatus] = useState<SupportTicket['status']>(ticket.status);
  const [text, setText] = useState(ticket.ownerReply ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const isStudent = getTicketSenderRole(ticket) === 'student';
  const senderName = ticket.senderName || ticket.reporterName;
  const senderPhone = ticket.whatsappPhone || ticket.phone;
  const hasPhone = Boolean(formatEgyptianWhatsAppPhone(senderPhone));
  const hasParentPhone = Boolean(formatEgyptianWhatsAppPhone(ticket.parentPhone));

  const submit = async () => {
    setBusy(true);
    setErr('');
    try {
      await replySupportTicket(ticket.id, status, text);
      onDone();
      onClose();
    } catch (e) {
      setErr(userMessage(e, 'تعذر حفظ الرد. حاول مرة أخرى.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`الرد على: ${ticket.subject} (#${shortTicketId(ticket.id)})`} onClose={onClose} wide>
      {/* Sender info card */}
      <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] p-3.5 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                isStudent
                  ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                  : 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
              }`}
            >
              {isStudent ? 'طالب' : 'مدرس'}
            </span>
            <span className="font-black text-slate-900 dark:text-white">{senderName}</span>
          </div>
          <span dir="ltr" className="font-mono text-[10px] text-[var(--text-subtle)]">
            {ticket.studentCode || ticket.studentUid || ticket.senderId || ticket.reporterUid}
          </span>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)]">
          {ticket.teacherName || ticket.affiliatedTeacherName ? (
            <span>المدرس: <strong className="text-[var(--text-main)]">{ticket.teacherName || ticket.affiliatedTeacherName}</strong></span>
          ) : null}
          {senderPhone ? (
            <span dir="ltr" className="font-mono text-[#25D366] font-bold">
              {displayWhatsAppPhone(senderPhone)}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={!hasPhone}
            onClick={() => openWhatsAppChat(senderPhone, buildTicketWhatsAppMessage(ticket))}
            title={hasPhone ? 'فتح محادثة واتساب' : 'لا يوجد رقم واتساب مسجل'}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5 transition ${
              hasPhone
                ? 'bg-[#15803D] hover:bg-[#166534] text-white cursor-pointer'
                : 'bg-slate-200/60 dark:bg-white/5 text-slate-400 cursor-not-allowed opacity-65'
            }`}
          >
            <WhatsAppSvg className="w-3.5 h-3.5" />
            <span>مراسلة عبر واتساب</span>
          </button>

          {isStudent && hasParentPhone ? (
            <button
              type="button"
              onClick={() => openWhatsAppChat(ticket.parentPhone, buildTicketWhatsAppMessage(ticket, { forParent: true }))}
              className="px-3 py-1.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 cursor-pointer"
            >
              <WhatsAppSvg className="w-3.5 h-3.5" />
              <span>مراسلة ولي الأمر ({displayWhatsAppPhone(ticket.parentPhone)})</span>
            </button>
          ) : null}
        </div>
      </div>

      <p dir="auto" className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed whitespace-pre-wrap">
        {ticket.description}
      </p>

      {ticket.attachmentDataUrl ? (
        <img
          src={ticket.attachmentDataUrl}
          alt={ticket.attachmentName || 'مرفق التذكرة'}
          className="max-h-96 max-w-full rounded-xl border border-[var(--glass-border)] object-contain"
        />
      ) : null}

      <Field label="الحالة">
        <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as SupportTicket['status'])}>
          <option value="OPEN">مفتوحة</option>
          <option value="IN_PROGRESS">قيد المعالجة</option>
          <option value="RESOLVED">تم الحل</option>
        </select>
      </Field>
      <Field label="الرد">
        <textarea className={inputCls} rows={4} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      {err ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{err}</p> : null}
      <div className="flex justify-end gap-2">
        <button className={ghostBtn} onClick={onClose}>إلغاء</button>
        <button className={primaryBtn} disabled={busy} onClick={submit}>{busy ? 'جارٍ الحفظ...' : 'حفظ الرد'}</button>
      </div>
    </Modal>
  );
}
