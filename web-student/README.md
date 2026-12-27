# Nexora Edu للطلاب (web-student)

موقع الطلاب وأولياء الأمور على **nexoraedu.app**: الصفحة الرئيسية، دليل المدرسين، صفحة المدرس العامة، بوابة الطالب، الدفع والاشتراك، وجلسات الامتحانات أونلاين.
تطبيق **PWA** مستقل (React 19 + TypeScript + Tailwind CSS 4 + Vite)، مربوط بنفس مشروع Firebase وقاعدة Firestore المسماة، لكنه مبني ويُنشر لوحده. أي تعديل هنا لا يلمس موقع المدرسين (`web-teacher`) ولا لوحة الإدارة (`web-admin`).

## التشغيل المحلي
```bash
cd web-student
npm install
npm run dev        # http://localhost:5175
npm run dev:emu    # نفس الشيء لكن على الـ Emulators (ملف .env.emulators)
```
ملف `.env.local` (غير مرفوع على Git) بنفس متغيرات `.env.example`.

> **Firebase Auth:** لازم `localhost` و`nexoraedu.app` يكونوا في **Authentication → Settings → Authorized domains**.

## البناء والنشر
```bash
npm run build      # tsc -b ثم vite build، الناتج في dist/ (ويشمل sw.js)
```
النشر يتم على موقع الاستضافة `nexora-edu-app` (الدومين `nexoraedu.app`) من `web-student/dist`، حسب `firebase.json` في جذر المشروع.

## ما الذي يخص الطلاب فقط
- الصفحات: `/` و`/explore` و`/teacher/:id` و`/portal` و`/checkout` و`/payment-status` و`/payments-history` و`/privacy` و`/reset` و`/reset/confirm` و`/verify-email`.
- روابط صفحات المدرسين (`/for-teachers`، `/dashboard`، …) تتحول تلقائياً إلى `teachers.nexoraedu.app`، والعنوان القديم `nexora-edu-app.web.app` يتحول إلى `nexoraedu.app`.
- الملفات المشتركة مع `web-teacher` (`src/lib/firebase.ts`، `portalApi.ts`، `types/*`، …) نسخ مستقلة في كل تطبيق، تماماً مثل `web-admin`. لو عدّلت منطقاً مشتركاً (مثل شكل بيانات أو دالة callable) افتح نفس التعديل في التطبيقين.
