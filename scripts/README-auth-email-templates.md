# قوالب إيميلات Firebase Authentication

المنصة بتبعت نوعين بس من الإيميلات، وFirebase هو اللي بيبعتهم: تفعيل الإيميل بعد حساب جديد، ورابط «نسيت الباسورد».
السكربت `set-auth-email-templates.sh` بيحط عليهم اسم Nexora Edu ونص عربي، وبيحط كمان قالب «إيميلك اتغيّر» اللي Firebase بيبعته لو إيميل حساب اتغيّر.

**السكربت ما اتشغّلش. إنت اللي بتشغّله.**

## التشغيل

1. ثبّت [Google Cloud CLI](https://cloud.google.com/sdk/docs/install) وادخل بحساب مالك المشروع: `gcloud auth login`
2. شوف اللي هيتبعت من غير أي تغيير (من Git Bash):

   ```bash
   bash scripts/set-auth-email-templates.sh
   ```

3. لو تمام، حط إيميل الرد ونفّذ:

   ```bash
   SUPPORT_EMAIL=اكتب_ايميل_الدعم bash scripts/set-auth-email-templates.sh --apply
   ```

قبل ما يغيّر أي حاجة بيحفظ القوالب الحالية في `scripts/auth-email-templates-backup-*.json` (مش بيترفع على GitHub).

**انشر موقع الطلاب الأول**: اللينكات هتفتح `https://nexoraedu.app/auth/action`، والصفحة دي لازم تكون موجودة قبل التنفيذ.

## اللي اتراجع على مستندات جوجل

راجعت كل حقل على وصف الـ API الرسمي (`identitytoolkit.googleapis.com/$discovery/rest?version=v2`) يوم 2026-12-25.

| الحقل | الحالة |
|---|---|
| `notification.sendEmail.callbackUri` | موجود |
| `verifyEmailTemplate`، `resetPasswordTemplate`، `changeEmailTemplate` | موجودين |
| `subject`، `body`، `bodyFormat: HTML`، `replyTo`، `senderDisplayName` | موجودين |
| `%LINK%`، `%EMAIL%`، `%NEW_EMAIL%`، `%APP_NAME%`، `%DISPLAY_NAME%` | مكتوبين في وصف القالب |
| `notification.defaultLocale` | موجود |

اللي **ما قدرتش أتأكد منه**:

- **قالب لكل لغة:** الـ API فيه قالب واحد لكل نوع، ومفيش مكان لنسخة «ar» ونسخة تانية افتراضية. فالنص العربي هيبقى لكل اللغات، والسكربت بيخلي اللغة الافتراضية `ar`.
- **`%DISPLAY_NAME%` لو الحساب من غير اسم:** المستندات ما بتقولش هيظهر إيه. مواقعنا بتطلب الاسم وقت التسجيل.
- **الـ HTML:** المستندات ما بتقولش أنهي وسوم أو تنسيقات بتتشال. ابعت لنفسك رسالة وشوفها بعد التنفيذ.

## لو جوجل رفضت

في محاولة سابقة على المشروع ده جوجل رفضت تغيير النص والعنوان وصفحة اللينك (`EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED`). لو حصل تاني، السكربت بيغيّر اسم المرسل وإيميل الرد بس وبيقولك.
ساعتها الرسايل بتوصل بنص Firebase العربي، واللينك بيفتح صفحة Firebase، وزرار «المتابعة» فيها بيرجّع على صفحتنا. التسجيل وتغيير الباسورد شغالين عادي.
جرّب بعد ربط الدومين تحت، أو اطلب من [دعم Firebase](https://firebase.google.com/support) يفتح التعديل.

## الإرسال من nexoraedu.app

من [صفحة Firebase](https://firebase.google.com/docs/auth/email-custom-domain):

1. افتح Firebase Console، وبعدين **Security > Authentication > Templates**.
2. دوس على القلم جنب أي قالب، وبعدين **customize domain**.
3. اكتب `nexoraedu.app` وكمّل.
4. هيظهر جدول سجلات. ضيفهم زي ما هما عند الشركة اللي عندها DNS بتاع الدومين:

   | السجل | بيعمل إيه | ملحوظة |
   |---|---|---|
   | TXT فيه `v=spf1 ...` | SPF: بيسمح لـ Firebase يبعت باسم الدومين | الدومين ليه سجل SPF **واحد** بس. لو عندك واحد، ادمج الجزء الجديد فيه وما تضيفش تاني |
   | TXT فيه `firebase=...` | إثبات إن الدومين بتاعك | |
   | اتنين CNAME فيهم `_domainkey` | DKIM: توقيع الرسايل | لو على Cloudflare خليهم **DNS only** |

   القيم بالظبط بتظهر في الـ Console بس، وشكل الأسماء في الجدول ده من الاستخدام المعروف مش من صفحة جوجل، فامشي على اللي يظهرلك.
5. استنى التحقق، ممكن ياخد لحد 24 ساعة. لما يظهر **Verification complete** دوس **Apply Custom Domain**.
6. كرّر الخطوة لباقي القوالب.

لو كنت ضايف سجلات Resend على نفس الدومين، ما تمسحهاش غير بعد ما توقف إضافة Trigger Email وتتأكد إن مفيش حاجة تانية بتستخدمها.
