// Nexora Edu transactional email templates: one shared layout + the content of each template.
// The templates are stored in Firestore (`email_templates/<name>`) and rendered by the
// "Trigger Email from Firestore" extension (Handlebars: {{variable}}).
//
//   node email-templates/build.mjs preview   -> writes email-templates/preview/*.html (sample data)
//   node email-templates/build.mjs publish   -> backs up the current docs, then updates `html` in Firestore
//
// `publish` needs Application Default Credentials (gcloud auth application-default login).
// Only the `html` and `updatedAt` fields are changed; `subject` and `text` are left as they are.

import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT_ID = 'gen-lang-client-0125290990';
const DATABASE_ID = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';

const C = {
  teal: '#00A896', tealDark: '#00897B', tealText: '#0F766E',
  mint: '#E6F7F5', mintLine: '#BFE7E1',
  bg: '#F4F7F9', card: '#FFFFFF', line: '#E2E8F0',
  ink: '#0F172A', body: '#334155', muted: '#64748B',
  warnBg: '#FFFBEB', warnLine: '#FCD9A0', warnText: '#92400E',
};
const FONT = "'Cairo','Segoe UI',Tahoma,Arial,sans-serif";
const LOGO_URL = 'https://nexoraedu.app/icon-192.png'; // = web-teacher/public/icon-192.png
const APP_URL = 'https://teachers.nexoraedu.app'; // teacher CRM host (students live on https://nexoraedu.app)
const SUPPORT_EMAIL = 'nexoraedu.support@gmail.com';

const row = (label, value, ltr = false, last = false) => `
              <tr>
                <td align="right" style="padding:11px 0;${last ? '' : `border-bottom:1px solid ${C.mintLine};`}font-family:${FONT};font-size:14px;color:${C.tealText};">${label}</td>
                <td align="left" style="padding:11px 0;${last ? '' : `border-bottom:1px solid ${C.mintLine};`}font-family:${FONT};font-size:15px;font-weight:700;color:${C.ink};"${ltr ? ' dir="ltr"' : ''}>${value}</td>
              </tr>`;

const infoCard = (rows) => `
          <tr>
            <td style="padding:8px 32px 4px 32px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${C.mint}" style="background-color:${C.mint};border:1px solid ${C.mintLine};border-radius:14px;">
                <tr><td style="padding:6px 20px;">
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${rows.map((r, i) => row(r[0], r[1], r[2], i === rows.length - 1)).join('')}
                  </table>
                </td></tr>
              </table>
            </td>
          </tr>`;

const paragraph = (html, extra = '') => `<p style="margin:0 0 14px 0;font-family:${FONT};font-size:16px;line-height:1.95;color:${C.body};${extra}">${html}</p>`;

const button = (href, label) => `
          <tr>
            <td align="center" style="padding:26px 32px 8px 32px;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center">
                <tr>
                  <td align="center" bgcolor="${C.teal}" style="background-color:${C.teal};border-radius:12px;">
                    <a href="${href}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:15px 40px;font-family:${FONT};font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;">${label}</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>`;

const fallbackLink = (href, intro) => `
          <tr>
            <td style="padding:14px 32px 0 32px;font-family:${FONT};font-size:13px;line-height:1.8;color:${C.muted};">
              ${intro}<br />
              <a href="${href}" target="_blank" rel="noopener noreferrer" dir="ltr" style="color:${C.tealDark};word-break:break-all;text-decoration:underline;">${href}</a>
            </td>
          </tr>`;

const notice = (html) => `
          <tr>
            <td style="padding:20px 32px 0 32px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${C.warnBg}" style="background-color:${C.warnBg};border:1px solid ${C.warnLine};border-radius:12px;">
                <tr><td style="padding:14px 18px;font-family:${FONT};font-size:14px;line-height:1.85;color:${C.warnText};">${html}</td></tr>
              </table>
            </td>
          </tr>`;

function layout({ title, preheader, badge, intro, middle = '' }) {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light only" />
  <meta name="supported-color-schemes" content="light only" />
  <title>${title}</title>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet" />
</head>
<body style="margin:0;padding:0;background-color:${C.bg};direction:rtl;font-family:${FONT};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${preheader}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${C.bg}" style="background-color:${C.bg};">
    <tr>
      <td align="center" style="padding:28px 12px;">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" dir="rtl" bgcolor="${C.card}" style="width:100%;max-width:600px;background-color:${C.card};border:1px solid ${C.line};border-radius:18px;overflow:hidden;">
          <tr>
            <td height="6" bgcolor="${C.teal}" style="height:6px;line-height:6px;font-size:0;background-color:${C.teal};background-image:linear-gradient(90deg,#0EB5D3,#00A896,#1DB98A);">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:24px 32px 8px 32px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="right" valign="middle">
                    <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                      <tr>
                        <td valign="middle" style="padding-left:12px;"><img src="${LOGO_URL}" width="46" height="46" alt="" style="display:block;border:0;border-radius:12px;" /></td>
                        <td valign="middle" style="font-family:${FONT};font-size:24px;font-weight:800;line-height:1;color:${C.ink};">Nexora<span style="color:${C.teal};">EDU</span></td>
                      </tr>
                    </table>
                  </td>
                  <td align="left" valign="middle">
                    <span style="display:inline-block;background-color:${C.mint};color:${C.tealText};border:1px solid ${C.mintLine};font-family:${FONT};font-size:12px;font-weight:700;padding:6px 14px;border-radius:999px;">${badge}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px 6px 32px;">
              <h1 style="margin:0;font-family:${FONT};font-size:24px;font-weight:800;line-height:1.55;color:${C.ink};">${title}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:6px 32px 8px 32px;">${intro}</td>
          </tr>${middle}
          <tr>
            <td style="padding:30px 32px 26px 32px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top:1px solid ${C.line};">
                <tr>
                  <td style="padding-top:18px;font-family:${FONT};font-size:12px;line-height:1.9;color:${C.muted};">
                    <strong style="color:${C.tealDark};">Nexora Edu</strong> &mdash; نظام متكامل لإدارة الحضور والاشتراكات وبوابة ولي الأمر.<br />
                    محتاج مساعدة؟ راسلنا على <a href="mailto:${SUPPORT_EMAIL}" dir="ltr" style="color:${C.tealDark};text-decoration:underline;">${SUPPORT_EMAIL}</a><br />
                    يمكنك الرد على هذه الرسالة مباشرة وسيصل ردك إلى فريق الدعم.
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;
}

export const TEMPLATES = {
  teacher_welcome: {
    sample: { teacherName: 'محمد أحمد', planName: 'الباقة التجريبية', maxStudents: '50', portalUrl: `${APP_URL}` },
    html: () => layout({
      title: 'أهلاً بك يا أ/ {{teacherName}} في Nexora Edu 🎉',
      preheader: 'تم تفعيل مساحة العمل الخاصة بك في Nexora Edu بنجاح.',
      badge: 'حساب جديد',
      intro: paragraph('سعداء بانضمامك إلى منصة <strong>Nexora Edu</strong> لإدارة الدروس والطلبة والمجموعات باحترافية وسهولة. تم تفعيل مساحة العمل الخاصة بك، وهذه تفاصيل باقتك:'),
      middle: infoCard([['الباقة الحالية', '{{planName}}'], ['الحد الأقصى للطلبة', '{{maxStudents}} طالب']])
        + `\n          <tr><td style="padding:18px 32px 0 32px;">${paragraph('يمكنك الآن إضافة طلابك، وتقسيمهم إلى مجموعات، ومتابعة الحضور والاشتراكات من لوحة التحكم مباشرة.', 'margin:0;')}</td></tr>`
        + button('{{portalUrl}}', 'الدخول إلى بوابة المدرس')
        + fallbackLink('{{portalUrl}}', 'إذا لم يعمل الزر، افتح الرابط التالي مباشرة:'),
    }),
  },

  plan_upgraded: {
    sample: { teacherName: 'محمد أحمد', planName: 'الباقة الاحترافية', expiryDate: '2027-12-18', maxStudents: '300', maxAssistants: '5' },
    html: () => layout({
      title: 'مبارك يا أ/ {{teacherName}}، تم تفعيل باقة {{planName}} ✅',
      preheader: 'تمت مراجعة إيصال الدفع وتفعيل باقة {{planName}} لحسابك.',
      badge: 'تمت الترقية',
      intro: paragraph('تمت مراجعة طلب الترقية وإيصال التحويل بنجاح، وتم تفعيل كل مزايا باقتك الجديدة فورًا على حسابك:'),
      middle: infoCard([
        ['الباقة المفعّلة', '{{planName}}'],
        ['تاريخ الانتهاء', '{{expiryDate}}'],
        ['الحد الأقصى للطلبة', '{{maxStudents}} طالب'],
        ['الحد الأقصى للمساعدين', '{{maxAssistants}} مساعد'],
      ])
        + `\n          <tr><td style="padding:18px 32px 0 32px;">${paragraph('كل الصلاحيات الجديدة متاحة الآن دون الحاجة لإعادة التسجيل.', 'margin:0;')}</td></tr>`
        + button(APP_URL, 'افتح لوحة التحكم الآن'),
    }),
  },

  assistant_invite: {
    sample: { assistantName: 'سارة علي', teacherName: 'محمد أحمد', email: 'sara@example.com', loginUrl: `${APP_URL}` },
    html: () => layout({
      title: 'مرحبًا {{assistantName}}، لديك دعوة للانضمام كمساعد 👋',
      preheader: 'دعاك أ/ {{teacherName}} للانضمام كمساعد على منصة Nexora Edu.',
      badge: 'دعوة مساعد',
      intro: paragraph('قام <strong>أ/ {{teacherName}}</strong> بإنشاء حساب مساعد لك لإدارة المهام المصرّح بها على منصة <strong>Nexora Edu</strong>.'),
      middle: infoCard([['اسم المدرس / السنتر', 'أ/ {{teacherName}}'], ['البريد الإلكتروني للدخول', '{{email}}', true]])
        + `\n          <tr><td style="padding:18px 32px 0 32px;">${paragraph('سجّل الدخول بالبريد الإلكتروني وكلمة المرور المؤقتة التي زوّدك بها المدرس، وسيُطلب منك تعيين كلمة مرور جديدة عند أول دخول.', 'margin:0;')}</td></tr>`
        + button('{{loginUrl}}', 'تسجيل الدخول كمساعد')
        + fallbackLink('{{loginUrl}}', 'رابط بوابة الدخول:'),
    }),
  },

  password_reset: {
    sample: { userName: 'محمد أحمد', resetLink: `${APP_URL}/reset?token=EXAMPLE`, expiryMinutes: '60' },
    html: () => layout({
      title: 'طلب إعادة تعيين كلمة المرور يا {{userName}}',
      preheader: 'طلب إعادة تعيين كلمة المرور لحسابك في Nexora Edu.',
      badge: 'أمان الحساب',
      intro: paragraph('تلقّينا طلبًا لإعادة تعيين كلمة المرور الخاصة بحسابك في منصة <strong>Nexora Edu</strong>.')
        + paragraph('اضغط على الزر التالي لاختيار كلمة مرور جديدة:', 'margin:0;'),
      middle: button('{{resetLink}}', 'إعادة تعيين كلمة المرور')
        + fallbackLink('{{resetLink}}', 'إذا واجهت مشكلة في الزر، انسخ الرابط التالي والصقه في المتصفح:')
        + notice('<strong>تنبيه أمني:</strong> هذا الرابط صالح لمدة <strong>{{expiryMinutes}} دقيقة</strong> فقط. إذا لم تطلب تغيير كلمة المرور، تجاهل هذه الرسالة بأمان ولن يتم أي تغيير على حسابك.'),
    }),
  },
};

// Minimal Handlebars-style substitution, only for the local preview.
const fill = (html, data) => html.replace(/\{\{(\w+)\}\}/g, (_, k) => (k in data ? data[k] : `{{${k}}}`));

const mode = process.argv[2];

if (mode === 'preview') {
  const dir = join(HERE, 'preview');
  mkdirSync(dir, { recursive: true });
  for (const [name, t] of Object.entries(TEMPLATES)) {
    // The preview pane may block the network, so show the local copy of the logo there.
    const logo = 'data:image/png;base64,' + readFileSync(join(HERE, '..', 'web-teacher', 'public', 'icon-192.png')).toString('base64');
    const local = fill(t.html(), t.sample).replace(LOGO_URL, logo);
    writeFileSync(join(dir, `${name}.html`), local, 'utf8');
    console.log('wrote', `email-templates/preview/${name}.html`);
  }
} else if (mode === 'send-preview') {
  // Queues one real email per template (sample data, new design) to the given address, WITHOUT
  // touching the stored templates. Uses the extension's inline `message.html`.
  const to = process.argv[3];
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error('usage: node email-templates/build.mjs send-preview you@example.com');
  const require = createRequire(join(HERE, '..', 'functions', 'package.json'));
  const { initializeApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const db = getFirestore(initializeApp({ projectId: PROJECT_ID }), DATABASE_ID);
  for (const [name, t] of Object.entries(TEMPLATES)) {
    const current = (await db.collection('email_templates').doc(name).get()).data() || {};
    const ref = await db.collection('mail').add({
      to: [to],
      message: {
        subject: '[معاينة] ' + fill(current.subject || name, t.sample),
        html: fill(t.html(), t.sample),
        text: fill(current.text || '', t.sample),
      },
    });
    console.log('queued', name, '->', ref.id);
  }
} else if (mode === 'publish') {
  const require = createRequire(join(HERE, '..', 'functions', 'package.json'));
  const { initializeApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const db = getFirestore(initializeApp({ projectId: PROJECT_ID }), DATABASE_ID);

  const backup = {};
  for (const name of Object.keys(TEMPLATES)) {
    const snap = await db.collection('email_templates').doc(name).get();
    if (!snap.exists) throw new Error(`email_templates/${name} does not exist; refusing to create it implicitly.`);
    backup[name] = snap.data();
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = join(HERE, `backup-${stamp}.json`);
  writeFileSync(backupPath, JSON.stringify(backup, null, 2), 'utf8');
  console.log('backup written:', backupPath);

  for (const [name, t] of Object.entries(TEMPLATES)) {
    await db.collection('email_templates').doc(name).update({ html: t.html(), updatedAt: new Date() });
    console.log('updated email_templates/' + name);
  }
} else {
  console.error('usage: node email-templates/build.mjs preview|publish');
  process.exit(1);
}
