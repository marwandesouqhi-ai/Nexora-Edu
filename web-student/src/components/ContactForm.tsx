import { useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2, MessageCircle, Send } from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../lib/firebase';
import { BUSINESS_WHATSAPP_URL } from '../lib/contact';

const ROLES = [
  { id: 'student', label: 'طالب' },
  { id: 'parent', label: 'ولي أمر' },
  { id: 'teacher', label: 'مدرس' },
] as const;
type Role = (typeof ROLES)[number]['id'];
type Field = 'name' | 'phone' | 'role' | 'message';

/** 01XXXXXXXXX, or '' when it is not an Egyptian mobile. The server checks again (functions/contact.js). */
function egyptMobile(raw: string): string {
  const digits = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/\D/g, '')
    .replace(/^00/, '')
    .replace(/^20(?=1)/, '0');
  return /^01[0125]\d{8}$/.test(digits) ? digits : '';
}

const field =
  'w-full px-4 py-3 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-sm outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 aria-[invalid=true]:border-red-500';
const label = 'block text-xs font-bold mb-1.5';

/** Message to the support team, filed as a support ticket; WhatsApp is offered when sending fails. */
export function ContactForm() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Role | ''>('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState('');
  const [failed, setFailed] = useState('');

  const whatsappUrl = `${BUSINESS_WHATSAPP_URL}?text=${encodeURIComponent(
    `مرحباً، أنا ${name.trim()} (${ROLES.find((r) => r.id === role)?.label ?? ''})\nالهاتف: ${phone.trim()}\n\n${message.trim()}`
  )}`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found: Partial<Record<Field, string>> = {};
    if (name.trim().length < 2) found.name = 'اكتب اسمك.';
    if (!egyptMobile(phone)) found.phone = 'اكتب رقم موبايل مصري صحيح من 11 رقماً.';
    if (!role) found.role = 'اختر صفتك.';
    if (message.trim().length < 10) found.message = 'اكتب رسالتك في 10 أحرف على الأقل.';
    setErrors(found);
    setFailed('');
    setSent('');
    const first = (['name', 'phone', 'role', 'message'] as const).find((k) => found[k]);
    if (first) {
      document.getElementById(`contact-${first}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const send = httpsCallable<object, { reference: string }>(functions, 'submitContactMessage');
      const { data } = await send({ name: name.trim(), phone: egyptMobile(phone), role, message: message.trim() });
      setSent(data.reference);
      setMessage('');
    } catch (err) {
      const { code, message: text } = err as { code?: string; message?: string };
      const explained = code === 'functions/invalid-argument' || code === 'functions/resource-exhausted';
      setFailed(explained && text ? text : 'تعذر إرسال الرسالة الآن.');
    } finally {
      setBusy(false);
    }
  }

  const invalid = (k: Field) => ({ 'aria-invalid': Boolean(errors[k]), 'aria-describedby': errors[k] ? `contact-${k}-error` : undefined });
  const problem = (k: Field) =>
    errors[k] ? (
      <p id={`contact-${k}-error`} className="mt-1 text-xs font-bold text-red-600 dark:text-red-400">
        {errors[k]}
      </p>
    ) : null;

  return (
    <form onSubmit={submit} noValidate aria-labelledby="contact-title" className="p-5 rounded-2xl glass-card space-y-4">
      <h2 id="contact-title" className="font-black text-base text-[var(--accent)]">أرسل رسالتك</h2>
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="contact-name" className={label}>الاسم</label>
          <input id="contact-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" className={field} {...invalid('name')} />
          {problem('name')}
        </div>
        <div>
          <label htmlFor="contact-phone" className={label}>الهاتف / واتساب</label>
          <input id="contact-phone" type="tel" inputMode="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} placeholder="01XXXXXXXXX" autoComplete="tel" className={field} {...invalid('phone')} />
          {problem('phone')}
        </div>
      </div>
      <div>
        <label htmlFor="contact-role" className={label}>أنا</label>
        <select id="contact-role" value={role} onChange={(e) => setRole(e.target.value as Role | '')} className={field} {...invalid('role')}>
          <option value="">اختر صفتك</option>
          {ROLES.map((r) => (
            <option key={r.id} value={r.id}>{r.label}</option>
          ))}
        </select>
        {problem('role')}
      </div>
      <div>
        <label htmlFor="contact-message" className={label}>الرسالة</label>
        <textarea id="contact-message" rows={5} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1500} className={field} {...invalid('message')} />
        {problem('message')}
      </div>
      <button disabled={busy} className="min-h-12 px-6 rounded-xl accent-btn text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 max-sm:w-full">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        {busy ? 'جارٍ الإرسال...' : 'إرسال الرسالة'}
      </button>
      {failed ? (
        <div role="alert" className="rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 p-4 text-sm font-bold space-y-3">
          <p>{failed} يمكنك إرسال الرسالة نفسها عبر واتساب.</p>
          <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 min-h-11 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black">
            <MessageCircle className="w-4 h-4" />
            إرسال عبر واتساب
          </a>
        </div>
      ) : null}
      {sent ? (
        <div role="status" className="fixed bottom-4 inset-x-4 z-50 mx-auto max-w-md rounded-2xl bg-emerald-700 text-white p-4 shadow-2xl flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          <p className="flex-1 text-sm font-bold">
            وصلتنا رسالتك، وسنرد عليك على واتساب أو الهاتف. رقم الرسالة: <span dir="ltr">{sent}</span>
          </p>
          <button type="button" onClick={() => setSent('')} className="min-w-11 min-h-11 -my-2 text-xs font-black cursor-pointer">إغلاق</button>
        </div>
      ) : null}
    </form>
  );
}
