# بيانات وحسابات نسخة الديمو المحلية (NexoraEDU Local Demo)

> بيئة الديمو معزولة بالكامل عن الإنتاج (Firebase Emulators داخل Docker)، وتُعاد تهيئة بياناتها تلقائيًا عند كل تشغيل عبر `scripts/seed-demo.mjs`.

## 1. الروابط المحلية

| الخدمة | الرابط |
|---|---|
| موقع المعلم | http://localhost:5173 |
| موقع الطالب / ولي الأمر (بوابة الطالب) | http://localhost:5175/portal |
| لوحة الإدارة (المالك) | http://localhost:5174 |
| لوحة Firebase Emulators | http://localhost:4000 |

---

## 2. حسابات الموظفين والمعلمين والمساعدين

**كلمة السر الموحدة لجميع الحسابات:** `Demo@123456`

| الدور | الاسم | البريد الإلكتروني | الرابط | كود المساحة / التفاصيل |
|---|---|---|---|---|
| مالك المنصة (`PLATFORM_OWNER`) | مالك المنصة | `owner@demo.test` | http://localhost:5174 | صلاحيات كاملة |
| موظف إدارة (`ADMIN_STAFF`) | موظف الدعم | `support@demo.test` | http://localhost:5174 | دعم فني، عرض النظرة العامة والطلاب والأمان والتقارير |
| معلم (`Pro` + كل الإضافات) | أ. محمد عبد الله | `teacher@demo.test` | http://localhost:5173 | `TCH-DEMO0001` · رياضيات · الثانوية · 30 طالب · `01001110001` |
| معلم (`Starter` تجريبية) | أ. هبة سمير | `teacher2@demo.test` | http://localhost:5173 | `TCH-DEMO0002` · لغة إنجليزية · الإعدادية · 8 طلاب · `01001110002` |
| معلم (`Center`) | أ. خالد منصور | `teacher3@demo.test` | http://localhost:5173 | `TCH-DEMO0003` · فيزياء · الثانوية · 14 طالب · `01001110003` |
| مساعد معلم (`ASSISTANT`) | منى (مساعد) | `assistant@demo.test` | http://localhost:5173 | تابعة للأستاذ محمد عبد الله · `AST-DEMO01` · `mona` |

---

## 3. حسابات الطلاب وأولياء الأمور

الرابط: http://localhost:5175/portal

### طلاب أ. محمد عبد الله (`TCH-DEMO0001` — الصف الثالث الثانوي)
- نطاق الأكواد: `STU-1001` إلى `STU-1030` (أولياء الأمور: `PAR-1001` إلى `PAR-1030`)
- المجموعات: `مجموعة السبت` · `مجموعة الثلاثاء` · `مجموعة VIP`

| # | كود الطالب | كود ولي الأمر | رقم هاتف الطالب | رقم ولي الأمر |
|---|---|---|---|---|
| 1 | `STU-1001` | `PAR-1001` | `01000001001` | `01110001001` |
| 2 | `STU-1002` | `PAR-1002` | `01000001002` | `01110001002` |
| 3 | `STU-1003` | `PAR-1003` | `01000001003` | `01110001003` |
| 4 | `STU-1004` | `PAR-1004` | `01000001004` | `01110001004` |
| 5 | `STU-1005` | `PAR-1005` | `01000001005` | `01110001005` |

### طلاب أ. هبة سمير (`TCH-DEMO0002` — الصف الثالث الإعدادي)
- نطاق الأكواد: `STU-2001` إلى `STU-2008` (أولياء الأمور: `PAR-2001` إلى `PAR-2008`)
- الهاتف: `01000002001` إلى `01000002008` (هاتف ولي الأمر: `01110002001` إلى `01110002008`)
- المجموعة: `مجموعة الأحد`

### طلاب أ. خالد منصور (`TCH-DEMO0003` — الصف الثاني الثانوي)
- نطاق الأكواد: `STU-3001` إلى `STU-3014` (أولياء الأمور: `PAR-3001` إلى `PAR-3014`)
- الهاتف: `01000003001` إلى `01000003014` (هاتف ولي الأمر: `01110003001` إلى `01110003014`)
- المجموعات: `مجموعة الاثنين` · `مجموعة الخميس`

> ملاحظة: آخر طالب في كل مجموعة يكون بحالة `INACTIVE` لتجربة الفلترة والحالات المختلفة.

---

## 4. الباقات المتوفرة في الديمو

| الباقة | المعرّف | السعر | المدة | الحد الأقصى للطلاب | المساعدون |
|---|---|---|---|---|---|
| Starter (مجانية) | `starter` | 0 ج.م | 15 يوم | 100 | 1 |
| Pro — شهري | `pro-monthly` | 275 ج.م | 30 يوم | 300 | 2 |
| Pro — سنوي | `pro-yearly` | 2750 ج.م | 365 يوم | 300 | 2 |
| Plus — شهري | `plus-monthly` | 550 ج.م | 30 يوم | 1000 | 5 |
| Plus — سنوي | `plus-yearly` | 5500 ج.م | 365 يوم | 1000 | 5 |
| Center — شهري | `center-monthly` | 1500 ج.م | 30 يوم | 5000 | 15 |

---

## 5. أوامر التشغيل والإيقاف (PowerShell)

```powershell
# تشغيل نسخة الديمو
docker compose -f docker-compose.demo.yml up -d

# إعادة البناء بعد تعديلات جديدة
docker compose -f docker-compose.demo.yml up -d --build

# متابعة حالة الحاويات
docker compose -f docker-compose.demo.yml ps

# متابعة اللوج
docker compose -f docker-compose.demo.yml logs -f

# إيقاف نسخة الديمو
docker compose -f docker-compose.demo.yml down
```

---

## 6. هل التعديلات في الكود بتظهر تلقائيًا على الديمو؟

**لا، مش تلقائي** في نسخة الديمو (`docker-compose.demo.yml`) لأنها بتعمل **`vite build` + `vite preview`** مرة واحدة عند تشغيل الحاوية (لتكون سريعة وثابتة للديمو والاختبارات).

### الطريقة الأولى: تحديث نسخة الديمو الحالية (بدون مسح البيانات)
أعد تشغيل حاوية الواجهة التي عدّلت عليها فقط — ستعيد البناء تلقائيًا لأن الكود مربوط داخل الحاوية:

```powershell
# بعد تعديل web-teacher
docker compose -f docker-compose.demo.yml restart web-teacher

# بعد تعديل web-student (موقع الطلاب، المنفذ 5175)
docker compose -f docker-compose.demo.yml restart web-student

# بعد تعديل web-admin
docker compose -f docker-compose.demo.yml restart web-admin
```

### الطريقة الثانية: التعديل المباشر مع تحديث لحظي (Hot Reload)
لو شغال على تعديلات واجهة وعايز تشوف التغيير فورًا بدون انتظار إعادة البناء، أوقف حاويات الواجهة وسيب الـ `emulators` شغّالة، ثم شغّل Vite على ويندوز مباشرة:

```powershell
docker compose -f docker-compose.demo.yml stop web-teacher web-student web-admin
npm --prefix web-teacher run dev:emu
npm --prefix web-student run dev:emu
npm --prefix web-admin run dev:emu
```

### تعديلات الباك إند والقواعد والبيانات
- عند تعديل `functions/` أو `firestore.rules` أو `storage.rules`:
  ```powershell
  docker compose -f docker-compose.demo.yml restart emulators
  ```
- عند تعديل `scripts/seed-demo.mjs` أو الرغبة في تصفير بيانات الديمو بالكامل:
  ```powershell
  docker compose -f docker-compose.demo.yml down
  docker compose -f docker-compose.demo.yml up -d
  ```

---

## 7. ملاحظات سريعة عند التشغيل
- في أول تشغيل، يحتاج `web-teacher` و`web-student` و`web-admin` حوالي **دقيقة إلى دقيقة ونصف** لإكمال `vite build` داخل Docker قبل أن تستجيب الروابط `:5173` و`:5175` و`:5174`.
- إذا أظهر المتصفح خطأ اتصال أو نسخة قديمة بعد التشغيل، اضغط **`Ctrl + Shift + R`** أو افتح الرابط في نافذة **Incognito** (أو جرّب `http://127.0.0.1:5173` و`http://127.0.0.1:5174`).
