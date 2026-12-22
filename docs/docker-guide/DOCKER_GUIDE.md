# دليل بيئة الاختبار المحلية (Docker + Firebase Emulators)

## إيه اللي بيعمله Docker هنا؟
1. Docker بيشغّل **نسخة وهمية من Firebase** (تسجيل الدخول، قاعدة البيانات، التخزين، والـ Functions) على جهازك بس، جوه حاوية معزولة.
2. كل اللي بتجربه (طلاب، دفعات، امتحانات) بيتحفظ في فولدر `.emulator-data` محلي، **ومفيش أي حاجة بتلمس الـ Production**.
3. مواقع الـ Vite (`web-teacher` و `web-student` و `web-admin`) بتفضل شغالة على ويندوز مباشرة (أسرع في الـ HMR)، وبتتوصّل بالـ Emulators على `127.0.0.1`.

> أول مرة: لازم Docker Desktop يكون شغّال (الأيقونة خضرا). أول تشغيل بياخد وقت لأنه بينزّل الصورة وملفات الـ Emulators، وبعد كده بيتخزنوا في Volume ومبيتنزّلوش تاني.

## الأوامر اليومية (PowerShell من فولدر المشروع)

**1) تشغيل الـ Emulators**
```powershell
docker compose up -d --build emulators
```

**2) إضافة بيانات الاختبار (Seed)**
```powershell
$env:FIRESTORE_EMULATOR_HOST='127.0.0.1:8086'; $env:FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099'; node scripts/seed-emulator.mjs
```

**3) تشغيل web-teacher على الـ Emulators** (http://localhost:5173)
```powershell
npm --prefix web-teacher run dev:emu
```

**4) تشغيل web-admin على الـ Emulators** (http://localhost:5174)
```powershell
npm --prefix web-admin run dev:emu
```

**4-ب) تشغيل web-student (موقع الطلاب) على الـ Emulators** (http://localhost:5175)
```powershell
npm --prefix web-student run dev:emu
```

**5) تشغيل الاختبارات الآلية**
```powershell
docker compose --profile test run --rm tests
```

**6) متابعة اللوج**
```powershell
docker compose logs -f emulators
```

**7) إيقاف الـ Emulators** (بيحفظ البيانات تلقائيًا في `.emulator-data`)
```powershell
docker compose stop emulators
```

**8) تصفير كل البيانات والبدء من جديد**
```powershell
docker compose down; Remove-Item -Recurse -Force .emulator-data; docker compose up -d emulators
```
بعدها شغّل أمر الـ Seed (رقم 2) تاني.

## حسابات الاختبار

| الدور | البريد / الكود | كلمة السر / الهاتف | أين يدخل |
|---|---|---|---|
| مالك المنصة | `owner@local.test` | `Test@123456` | http://localhost:5174 |
| معلم | `teacher@local.test` | `Test@123456` | http://localhost:5173 |
| طالب 1 | `STU-1001` | هاتف `01000000001` | http://localhost:5175/portal |
| طالب 2 | `STU-1002` | هاتف `01000000002` | http://localhost:5175/portal |
| طالب 3 | `STU-1003` | هاتف `01000000003` | http://localhost:5175/portal |

أكواد أولياء الأمور: `PAR-1001` و `PAR-1002` و `PAR-1003` (مع رقم هاتف الطالب).
لوحة الـ Emulators: http://localhost:4000

## مشاكل شائعة وحلولها

| المشكلة | الحل |
|---|---|
| `error during connect` أو Docker مش بيرد | افتح **Docker Desktop** وانتظر لحد ما يبقى Running، وجرّب `docker info`. |
| `port is already allocated` | في برنامج تاني بيستخدم البورت. شوفه بـ `netstat -ano \| findstr :8086` وأوقفه، أو أوقف الـ emulator القديم بـ `docker compose down`. |
| الموقع لسه بيتوصل بالـ Production أو بيطلب App Check | لازم تشغّل بـ `dev:emu` (مش `dev`). وامسح الـ Service Worker: DevTools ← Application ← Service Workers ← Unregister، ثم Ctrl+Shift+R. |
| الـ Seed بيقول ABORT | ده حماية: لازم تضبط متغيّرات `FIRESTORE_EMULATOR_HOST` و `FIREBASE_AUTH_EMULATOR_HOST` قبله (الأمر رقم 2). |
| الـ Functions مش بتشتغل | اتأكد من لوج `docker compose logs emulators`. أول مرة بينزّل المكتبات جوه Volume. |

## نسخة الديمو الكاملة (كل شيء على Docker بأمر واحد)

بتشغّل الـ Emulators + داتا ديمو كاملة (3 معلمين، 52 طالب، حضور، اشتراكات، امتحانات أونلاين، بنك أسئلة، إضافات، وبيانات لوحة المالك) + موقع المعلم + لوحة الإدارة، كله جوه Docker. البيانات بتتبني من جديد في كل تشغيل.

```powershell
docker compose stop emulators
docker compose -f docker-compose.demo.yml up -d --build
```
(أول مرة بياخد وقت لتنزيل المكتبات.) للإيقاف: `docker compose -f docker-compose.demo.yml down`

كلمة السر لكل الحسابات: `Demo@123456`

| الدور | الحساب | الرابط |
|---|---|---|
| مالك المنصة | `owner@demo.test` | http://localhost:5174 |
| موظف إدارة | `support@demo.test` | http://localhost:5174 |
| معلم (كل الإضافات) | `teacher@demo.test` | http://localhost:5173 |
| معلم Starter | `teacher2@demo.test` | http://localhost:5173 |
| معلم Center | `teacher3@demo.test` | http://localhost:5173 |
| مساعد | `assistant@demo.test` | http://localhost:5173 |
| طالب | `STU-1001` + هاتف `01000001001` (أو 1002..1005) | http://localhost:5175/portal |
| ولي أمر | `PAR-1001` + نفس الهاتف | http://localhost:5175/portal |
