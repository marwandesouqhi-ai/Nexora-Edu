'use strict';
/**
 * The public "contact us" form. The sender has no account, so the browser cannot write support_tickets itself under
 * firestore.rules: this checks the fields and files an ordinary ticket, which the admin panel lists and alerts about.
 */
const { FieldValue } = require('firebase-admin/firestore');

/** Marks a ticket whose sender is not an account: nothing may be linked to this id. */
const CONTACT_UID = 'contact-form';
const ROLES = {
  student: { reporterRole: 'STUDENT', senderRole: 'student', label: 'طالب' },
  parent: { reporterRole: 'GUARDIAN', senderRole: 'student', label: 'ولي أمر' },
  teacher: { reporterRole: 'TEACHER', senderRole: 'teacher', label: 'مدرس' },
};

const fail = (message) => Object.assign(new Error(message), { code: 'invalid-argument' });
const clean = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim() : '');

/** Egyptian mobile as 01XXXXXXXXX, or null. Arabic digits, spaces and the country code are accepted. */
function egyptMobile(raw) {
  const digits = clean(raw).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/\D/g, '').replace(/^00/, '').replace(/^20(?=1)/, '0');
  return /^01[0125]\d{8}$/.test(digits) ? digits : null;
}

async function createContactTicket(db, data = {}) {
  const name = clean(data.name).replace(/\s+/g, ' ');
  const phone = egyptMobile(data.phone);
  const role = Object.hasOwn(ROLES, data.role) ? ROLES[data.role] : null;
  const message = clean(data.message);
  if (name.length < 2 || name.length > 80) throw fail('اكتب اسمك (من حرفين إلى 80 حرفاً).');
  if (!phone) throw fail('اكتب رقم موبايل مصري صحيح من 11 رقماً.');
  if (!role) throw fail('اختر صفتك: طالب أو ولي أمر أو مدرس.');
  if (message.length < 10 || message.length > 1500) throw fail('اكتب رسالتك (من 10 أحرف إلى 1500 حرف).');
  const ref = await db.collection('support_tickets').add({
    reporterUid: CONTACT_UID,
    reporterName: name,
    reporterEmail: '',
    reporterRole: role.reporterRole,
    senderRole: role.senderRole,
    senderName: name,
    phone,
    whatsappPhone: phone,
    category: 'OTHER',
    subject: `رسالة من صفحة تواصل معنا (${role.label})`,
    description: `${message}\n\nالمرسل ليس له حساب مسجّل، والرد يكون على واتساب أو الهاتف: ${phone}`,
    status: 'OPEN',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { ok: true, reference: ref.id.slice(0, 8).toUpperCase() };
}

module.exports = { createContactTicket, egyptMobile, CONTACT_UID };
