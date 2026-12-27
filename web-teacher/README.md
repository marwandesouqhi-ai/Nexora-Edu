# Nexora Edu Web Portal (React + Vite + TypeScript)

منصة الويب **PWA** الرسمية لنظام **Nexora Edu (فصلي)**، مبنية بـ React 19 + TypeScript + Tailwind CSS + Recharts + TanStack React Query، ومربوطة بنفس مشروع Firebase وقاعدة بيانات Firestore المسماة (`ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633`).

## التشغيل المحلي
```bash
cd web
cp .env.example .env
npm install
npm run dev
```

> **ملاحظة Firebase Auth:** تأكد من إضافة `localhost` (أو دومين النشر) في **Firebase Console → Authentication → Settings → Authorized domains**، وضبط `VITE_FIREBASE_APP_ID` في ملف `.env` إذا أضفت تطبيق Web في Firebase Console.
