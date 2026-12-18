# بوت تليجرام لطلاب NexoraEDU (لأجهزة iOS والطلاب بدون هاتف)

سيرفر بوت تليجرام جاهز للنشر ومتصل مباشرةً بقاعدة بيانات **NexoraEDU Firestore** المسماة (`ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633`).

## المميزات المدمجة
- **ربط آمن لمرة واحدة بكود الطالب (`STU-XXXXXX`)** مع حماية من التخمين (`Rate Limiting`) ومنع انتحال الشخصية.
- **تعدد المدرسين والمواد:** يمكن للطالب ربط أكثر من مدرس داخل نفس حساب تليجرام ويحصل على **بطاقة QR واحدة** تصلح مع كل مدرسيه، متطابقة مع ماسح التطبيق: `FASLY_QR|v2|uid=<حساب الطالب>`، ولا تذكر مدرساً ولا مادة. الطالب الذي لم يربط حسابه بعد يحصل على بطاقة خاصة بمدرس واحد بالصيغة القديمة `FASLY_QR|v1|...` وتذكر اسم المدرس.
- **عرض كامل التفاصيل لكل مادة:** صورة QR عالية الدقة + حالة اشتراك الشهر الحالي + سجل الحضور والغياب + درجات الامتحانات + مواعيد الحصص الأسبوعية.
- **استهلاك شبه صفري لقراءات Firestore:** مستند واحد `telegram_links/{telegramUserId}` + كاش 60 ثانية + استعلامات مقيدة بـ `limit`.

---

## خطوات التشغيل والنشر (3 خطوات)

### 1) إنشاء البوت من تليجرام
1. افتح `@BotFather` على تليجرام وأرسل `/newbot`.
2. احصل على `TELEGRAM_BOT_TOKEN` واحتفظ بـ **اسم مستخدم البوت** (مثل `NexoraEduBot`).
3. افتح تطبيق **NexoraEDU للأندرويد** ← **إعدادات الحساب** ← اكتب اسم مستخدم البوت فقط (`NexoraEduBot`) واضغط **حفظ** (لا تضع التوكن السري في التطبيق أبداً!).

### 2) النشر على Firebase Cloud Functions (الموصى به)
```bash
cd telegram-bot
npm install
firebase functions:secrets:set TELEGRAM_BOT_TOKEN
firebase functions:secrets:set TELEGRAM_WEBHOOK_SECRET
firebase deploy --only functions:telegramWebhook
```

*(أو النشر كسيرفر Node.js مستقل على Render / Cloud Run / Railway عبر `npm start` مع ضبط المتغيرات الموضحة في `.env.example`، أو للتجربة المحلية الفورية عبر `npm run dev:polling`)*

### 3) تفعيل الـ Webhook مع سر التحقق
استبدل القيم التالية ونفّذ الطلب مرة واحدة:
```bash
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://<YOUR_DEPLOYED_FUNCTION_URL>/webhook",
    "secret_token": "<TELEGRAM_WEBHOOK_SECRET>"
  }'
```
