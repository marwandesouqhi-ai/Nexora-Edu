import { useState } from 'react';
import { replySupportTicket } from '../lib/firestoreApi';
import type { SupportTicket } from '../types/models';
import { Field, Modal, ghostBtn, inputCls, primaryBtn } from './ui';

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

  const submit = async () => {
    setBusy(true);
    try {
      await replySupportTicket(ticket.id, status, text);
      onDone();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`الرد على: ${ticket.subject}`} onClose={onClose}>
      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{ticket.description}</p>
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
      <div className="flex justify-end gap-2">
        <button className={ghostBtn} onClick={onClose}>إلغاء</button>
        <button className={primaryBtn} disabled={busy} onClick={submit}>{busy ? 'جارٍ الحفظ...' : 'حفظ الرد'}</button>
      </div>
    </Modal>
  );
}
