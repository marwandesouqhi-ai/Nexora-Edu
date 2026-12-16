<div dir="rtl">

# تقرير مراجعة NexoraEDU

التاريخ: 2026-12-16 · لم يُعدَّل أي ملف من ملفات المشروع. المضاف فقط مجلد `audit/`.

## 1. الملخص ومصفوفة المخاطر

الأساس جيد: TypeScript نظيف في التطبيقين، ولا يوجد `dangerouslySetInnerHTML`، ولا أسرار في الكود، والتصدير إلى Excel لا يسمح بحقن المعادلات، وأدوار المالك والأدمن محمية.

المشاكل الأساسية ثلاث:
1. **سلامة الاشتراكات:** معلّم على الباقة المجانية يقدر يفعّل مزايا مدفوعة ويتخطى حدود العدد.
2. **صحة البيانات:** الويب يعامل أول 25 طالبًا و50 اشتراكًا كأنها كل البيانات، والبوت والبوابة يعرضان أقدم حضور.
3. **أكواد قصيرة** (5 خانات) يمكن تخمينها والمطالبة بها.

| المسار | CRITICAL | HIGH | MEDIUM | LOW |
|---|---|---|---|---|
| UI/UX | 0 | 5 | 9 | 2 |
| Frontend | 0 | 5 | 7 | 5 |
| Backend | 0 | 2 | 8 | 6 |
| Cybersecurity | 0 | 5 | 6 | 9 |
| **الإجمالي** | **0** | **17** | **30** | **22** |

**ما تم التحقق منه فعليًا**
- `tsc --noEmit` ناجح في التطبيقين.
- اختبارات الـ Functions على المحاكي: 17/17.
- ثغرات S1 و S3 و S5 وجزء "استعارة المساحة" من S2: أُعيد إنتاجها على القواعد الحالية، وتُمنع بعد الـ patch. واختبارات القواعد الثلاثون تنجح معه (بعد تحديث بيانات الاختبار في نسخ مؤقتة).
- **تنبيه:** 9 من اختبارات القواعد تفشل في المشروع حاليًا لأن بياناتها قديمة (لا تنشئ `platform_owners` ولا ملف المعلّم ولا الباقة). وCI يشغّل `security-audit.test.js` فقط.
- باقي النتائج من قراءة الكود، دون تشغيل الواجهة على جهاز.

**غير موجود في كود الويب** (فلم تتم مراجعته): مشغّل امتحانات أونلاين ومضاد الغش، وقائمة إرسال واتساب جماعية (الإرسال فردي فقط).

---

## 2. UI/UX

### HIGH
**U1. حذف مصروف بلمسة واحدة** — `web-teacher/src/components/TeacherPortal.tsx:2852`

```tsx
const [delExpense, setDelExpense] = useState<{ id: string; title: string } | null>(null);
// زر السلة
onClick={() => setDelExpense(ex)}
// آخر القسم
{delExpense ? (
  <ConfirmDialog title="تأكيد حذف المصروف" message={`هل تريد حذف "${delExpense.title}"؟`} confirmLabel="حذف" tone="danger"
    onConfirm={async () => { await deleteTeacherExpense(delExpense.id); onRefresh(); setDelExpense(null); }}
    onClose={() => setDelExpense(null)} />
) : null}
```

**U2. حذف سجل أمان بنقرة** — `web-admin/src/admin/SecurityLogsPage.tsx:384` (استورد `ConfirmModal` من `./ui`)

```tsx
const [delLog, setDelLog] = useState<SecurityLog | null>(null);
onClick={() => setDelLog(log)}
{delLog ? (
  <ConfirmModal title="تأكيد حذف السجل" message="سيُحذف السجل نهائيًا." confirmLabel="حذف" tone="danger"
    onConfirm={async () => { await handleDelete(delLog); setDelLog(null); }}
    onClose={() => setDelLog(null)} />
) : null}
```

**U3. هيدر المعلّم أعرض من شاشة الموبايل (~434px)** — `TeacherPortal.tsx:757`

```tsx
// header: استبدل الارتفاع الثابت وأضف
className="... min-h-16 py-2 flex flex-wrap sm:flex-nowrap ..."
// حاوية البحث
className="relative order-last basis-full sm:order-none sm:basis-auto flex-1 max-w-md"
```

**U4. فشل التحميل يظهر كأنه "لا توجد بيانات"** — `TeacherPortal.tsx:310, 381, 1013`

```tsx
const { data: firstPageData, isFetching: loadingStudents, isError: studentsError, refetch: refetchStudents } = useQuery({ /* كما هو */ });
// قبل فرع الحالة الفارغة
) : studentsError ? (
  <div role="alert" className="p-8 text-center rounded-2xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 font-bold space-y-3">
    <p>تعذر تحميل الطلاب. تحقق من الاتصال.</p>
    <button type="button" onClick={() => void refetchStudents()} className="min-h-11 px-5 rounded-xl bg-red-600 text-white">إعادة المحاولة</button>
  </div>
```
وفي دالة خطأ `onSnapshot` للحضور: لا تصفّر الجلسة، اعرض `showToast('تعذر تحميل كشف الحضور')`.

**U5. أعلى النوافذ الطويلة مقصوص في الأدمن** — `web-admin/src/admin/ui.tsx:53-59`: احذف `items-center` من الخلفية، وأضف `my-auto h-fit` للنافذة.

### MEDIUM
| # | المكان | المشكلة | الإصلاح |
|---|---|---|---|
| U6 | `QrScannerModal`, `InstallGuideModal`, `TeacherModals`, `ui.tsx` | لا إدارة للتركيز، وبعضها بلا Escape | hook موحّد للتركيز و Escape وقفل التمرير، مع `role="dialog" aria-modal="true"` |
| U7 | `web-teacher/index.html:8` | الهيدر قد يقع تحت شريط الحالة في iOS (يحتاج تجربة على جهاز) | `content="default"` بدل `black-translucent` |
| U8 | `TeacherPortal.tsx:2394-2440` | شارة "نشط" توقف المساعد بلمسة، والفشل صامت | تأكيد قبل الإيقاف + `try/catch` + toast |
| U9 | `TeacherPortal.tsx:728`, `AdminShell.tsx:288` | الشريط الجانبي لا يتمدد بالكيبورد | `onFocus` / `onBlur` بجانب الـ hover |
| U10 | `TeacherPortal.tsx:715`, `AdminShell.tsx:275` | الـ drawer لا يغلق بـ Escape | مستمع `keydown` أثناء الفتح |
| U11 | `index.css` (التطبيقين) | قوائم النظام فاتحة في الوضع الداكن | `html{color-scheme:light} html.dark{color-scheme:dark}` |
| U12 | `TeacherPortal.tsx:793, 1083, 1884, 2391` | تباين ضعيف (~2.5:1) | أزرار `#047857`، ونص رمادي `slate-500` / `dark:slate-400` |
| U13 | `AdminShell.tsx:303-330` | البحث ضيق جدًا على الموبايل | `min-h-[72px] flex-wrap` و `order-last basis-full` للبحث |
| U14 | `TeacherPortal.tsx:~769` | البحث يعد بالمجموعة والكود لكنه يبحث بالاسم فقط على السيرفر | غيّر الـ placeholder إلى "ابحث باسم الطالب" |

### LOW
- U15: أزرار لمس أقل من 44px (حضور، هيدر البوابة): `min-h-11 min-w-11` مع `aria-label`.
- U16: إيقاف/تشغيل الإعلان يفشل بصمت (`AdsPage.tsx:553`): `catch { notify('تعذر تغيير حالة الإعلان','err') }`.

---

## 3. Frontend

> نسخة `web-admin` من `TeacherPortal` و `QrScannerModal` و `firestoreApi` مستخدمة فعلًا (وضع المعاينة). طبّق الإصلاح في النسختين.

### HIGH
**F1. كاميرا QR تستخدم بيانات أول فتح** — `components/QrScannerModal.tsx:60-99`. المسح الثاني لا يسجّل انصرافًا ويكتب فوق وقت الحضور.

```tsx
const decodeRef = useRef(handleDecoded);
decodeRef.current = handleDecoded;
// داخل scanner.start
(decodedText) => { void decodeRef.current(decodedText); },
```

**F2. أول 25 طالبًا = كل الفصل** — `TeacherPortal.tsx:310, 504, 1312, 1691`. المسح يرفض طالبًا خارج الصفحة، والإعلانات والتصدير ناقصة.

```ts
// handleQrScan (أضف getDoc إلى استيراد firebase/firestore)
let stu = allLoadedStudents.find((s) => s.id === parsed.studentId);
if (!stu) {
  const snap = await getDoc(doc(db, 'students', parsed.studentId));
  const d = snap.data();
  if (d && d.teacherId === workspaceTeacherId && d.isDeleted !== true) stu = { ...d, id: snap.id } as Student;
}
if (!stu) throw new Error('لم يتم العثور على الطالب');
```
الهاتف يبقى مشفّرًا في هذا الكائن، فاستخدمه للحضور فقط. **الإعلانات والتصدير يحتاجان جلب كل الصفحات** (استعلام كامل داخل `sendGroupAnnouncement` وقبل التصدير).

**F3. حد 50 اشتراكًا يؤدي لتسجيل الدفع مرتين** — `lib/firestoreApi.ts:559-571`. الطالب رقم 51 يظهر "غير مدفوع"، وإعادة التسجيل تضاعف الإيراد.

```ts
const q = query(
  collection(db, 'subscriptions'),
  where('teacherId', '==', teacherId),
  where('monthKey', '==', monthKey)
); // احذف limit(50)، واحذف استيراد limit إن لم يعد مستخدمًا
```

**F4. أرقام الهاتف تُرسل أكواد الطلاب لرقم خاطئ** — `lib/utils.ts:75-85`. الأرقام العربية تُحذف، و`10xxxxxxxx` يصبح رقمًا أمريكيًا.

```ts
export function openWhatsApp(phone: string | null | undefined, message: string): void {
  let d = (phone || '')
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (/^01\d{9}$/.test(d)) d = `2${d}`;
  else if (/^1[0125]\d{8}$/.test(d)) d = `20${d}`;
  if (d.length < 11) { window.alert('رقم الهاتف غير صالح'); return; }
  window.open(`https://wa.me/${d}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
}
```

**F5. وضع المعاينة للمالك يكتب دون سجل تدقيق** — `web-admin/src/lib/firestoreApi.ts` (لا يوجد `withAudit` إطلاقًا)، `components/TeacherPortal.tsx:182, 202`. الإصلاح السريع: اجعل المعاينة للقراءة فقط بإضافة `&& !isOwnerInspecting` إلى `canManageStudents` و `canManageSubscriptions` و `canScanQr` و `canSendGroupMessages`. الإصلاح الجذري: حزمة مشتركة للتطبيقين.

### MEDIUM
| # | المكان | المشكلة | الإصلاح |
|---|---|---|---|
| F6 | `firestoreApi.ts:1537` | فشل قراءة واحدة يقفل كل المزايا المدفوعة | `.catch` على `getCountFromServer`، ولا تفترض `starter` عند فشل قراءة المساحة (ارمِ خطأ) |
| F7 | `TeacherPortal.tsx:156`, `utils.ts:4-17` | التاريخ يتجمد عند فتح الصفحة ويعتمد على ساعة الجهاز | مفتاح اليوم بتوقيت `Africa/Cairo` ويتحدث كل دقيقة |
| F9 | `TeacherPortal.tsx:1346-1399` | فشل الحضور صامت، ولا تأكيد أثناء انقطاع النت | `try/catch` + "سيتم المزامنة" دون انتظار `commit` |
| F10 | `TeacherPortal.tsx:310-321` | "تحميل المزيد" يختفي عند القراءة من الكاش | `useInfiniteQuery` |
| F11 | `TeacherPortal.tsx:2600-2620` | نموذج الدرجات: إرسال مزدوج أو لا شيء، دون رسالة خطأ | حالة `busy` + `studentId \|\| students[0]?.id` + `try/catch` |
| F12 | `utils.ts:1`, `TeacherPortal.tsx:97` | `qrcode` في الحزمة الرئيسية، والماسح في `TeacherPortal` (893KB) | `await import('qrcode')` و `lazy` للماسح |
| F13 | `vite.config.ts:152-178` | الضغط على الإشعار لا يفتح الرابط إن كان التطبيق مفتوحًا | `client.navigate(targetUrl).then(c => (c \|\| client).focus())` |

(F8، تسجيل الخروج، مدمج في B5.)

### LOW
- F14: تنزيل Excel قد يُلغى في Safari: أضف الرابط للصفحة وأخّر `revokeObjectURL`. وترجم `PRESENT/ABSENT` للعربية.
- F15: المصروفات تُجلب رغم قفل الباقة: `&& hasFeature('financialReports')` في `enabled`.
- F16: صندوق الإشعارات يحمّل `plan:starter` قبل معرفة الباقة.
- F17: `public/sw.js` يختلف عن الـ SW المبني، فلا يمكن اختبار الـ push في التطوير.
- F18: كود ميت (`PwaInstallBanner.tsx`، وأجزاء الباقة في الأدمن).

---

## 4. Backend و Firestore

### HIGH
**B1. البوت والبوابة يعرضان أقدم السجلات** — `telegram-bot/botLogic.js:431, 480`، `functions/portal.js:72-74`، و`lib/portalApi.ts:128-134`. بدون `orderBy` يرتّب Firestore بمعرّف المستند، فيتجمد "آخر الحصص" بعد 20 حصة.

```js
// attendance
.orderBy('dateKey', 'desc').limit(20)      // portal: limit(120)
// subscriptions
.orderBy('monthKey', 'desc').limit(24)
// exam_results
.orderBy('createdAt', 'desc').limit(12)    // portal: limit(50)
```
أضف إلى `firestore.indexes.json` داخل `indexes` (وانشرها **قبل** الكود):

```json
{ "collectionGroup": "attendance", "queryScope": "COLLECTION", "fields": [
  { "fieldPath": "teacherId", "order": "ASCENDING" }, { "fieldPath": "studentId", "order": "ASCENDING" }, { "fieldPath": "dateKey", "order": "DESCENDING" } ] },
{ "collectionGroup": "subscriptions", "queryScope": "COLLECTION", "fields": [
  { "fieldPath": "teacherId", "order": "ASCENDING" }, { "fieldPath": "studentId", "order": "ASCENDING" }, { "fieldPath": "monthKey", "order": "DESCENDING" } ] },
{ "collectionGroup": "exam_results", "queryScope": "COLLECTION", "fields": [
  { "fieldPath": "teacherId", "order": "ASCENDING" }, { "fieldPath": "studentId", "order": "ASCENDING" }, { "fieldPath": "createdAt", "order": "DESCENDING" } ] }
```

**B2. بطاقة الطالب المحذوف تعود للظهور** — `functions/portal.js:112-149`

```js
async function syncStudent(db, studentId, before, after) {
  const live = after && after.isDeleted !== true ? after : null; // الحذف الناعم = حذف
  if (before && live && sameStudent(before, live)) return { skipped: true };
  const oldIds = before ? await proofIdsFor(db, before) : [];
  const newIds = live ? await proofIdsFor(db, live) : [];
  const stale = oldIds.filter((id) => !newIds.includes(id));
  await Promise.all(stale.map((id) => db.collection('portal_cards').doc(id).delete()));
  if (live && newIds.length) {
    const card = await buildCard(db, studentId, live);
    await Promise.all(newIds.map((id) => db.collection('portal_cards').doc(id).set(card)));
  }
  return { written: newIds.length, deleted: stale.length };
}
// في patchStudentCards
if (!snap.exists || snap.data().isDeleted === true) return { written: 0 };
```

### MEDIUM
**B3. الإشعار قد يُرسل مرتين أو يعلق في `SENDING`** — `functions/broadcast.js:96-108`. الفحص يقرأ لقطة الحدث لا المستند الحالي.

```js
// بدل: await snap.ref.update({ status: 'SENDING' });
const claimed = await db.runTransaction(async (tx) => {
  const cur = await tx.get(snap.ref);
  if (!cur.exists || cur.get('status') !== 'PENDING') return false;
  tx.update(snap.ref, { status: 'SENDING' });
  return true;
});
if (!claimed) return { status: 'IGNORED' };
```
ثم لفّ الإرسال بـ `try/catch` يكتب `status: 'FAILED'`.

| # | المكان | المشكلة | الإصلاح |
|---|---|---|---|
| B4 | `UsageCard.tsx:88`, `usage.js:142-175` | استعلام BigQuery كامل كل دقيقة لكل تبويب مفتوح | كل 10 دقائق، تخطَّ عند `document.hidden`، كاش في السيرفر وفلتر partition |
| B5 | `useAuthPortal.ts:407`, `pushNotifications.ts` | بعد الخروج يستمر وصول إشعارات الحساب السابق، ويبقى الكاش ومفتاح التشفير | احذف `push_tokens/{uid}_{deviceId}` و`deleteToken`، ثم `queryClient.clear()` و`signOut` و`terminate` و`clearIndexedDbPersistence` |
| B6 | `broadcast.js:19` | `messaging/invalid-argument` يحذف كل التوكنات عند خطأ في الرسالة | أزله من `DEAD_TOKEN_CODES` |
| B7 | `broadcast.js:14, 66-72` | قصّ صامت عند 5000 مستلم | pagination بـ `startAfter` |
| B8 | `botLogic.js:326-355, 699` | فك الربط بالفهرس قد يزيل معلّمًا خطأ | `studentId` في `callback_data` + transaction |
| B9 | `functions/index.js:39-66` | كتابة مكررة للبطاقات من السيرفر والعميل | تخطَّ غير المتغير، ثم أزل نشر البطاقات من العميل |
| B10 | `functions/index.js:21` | لا retry، والأحداث قد تصل بغير ترتيب | `retry: true` واقرأ المستند الحالي |

(M2 في تقرير الـ Backend، ربط تيليجرام بالكود، مدمج في S6.)

### LOW
- B11: الشهر في البوت بتوقيت UTC: استخدم `Africa/Cairo`.
- B12: مساحة بلا `planId` ترى الرسالة ولا يصلها push.
- B13: البوت في `europe-west1` وقاعدة البيانات في `europe-west2`.
- B14: `StatusPage.tsx:13` يجدد التوكن كل 15 ثانية.
- B15: `firebase.json` لا يعرّف codebase للبوت، فأمر نشر `telegramWebhook` في الـ README لن يجد الدالة.
- B16: `npm test` يفشل خارج المحاكي، وCI لا يشغّل اختبارات الـ Functions.

---

## 5. الأمن السيبراني

### HIGH
| # | الثغرة | الإصلاح | الحالة |
|---|---|---|---|
| S1 | التسجيل الذاتي المجاني يقبل `planFeatures` مدفوعة | في الـ patch | مؤكدة ومُصلَحة |
| S2 | `users.workspaceCode` يتغير لأي مساحة (استعارة مزايا، وتخطي حد الطلاب بمساحات متعددة) | الـ patch يمنع الاستعارة فقط. الباقي أدناه | جزئيًا |
| S3 | حذف ناعم ثم استرجاع ينقص عدّاد الطلاب | في الـ patch | مؤكدة ومُصلَحة |
| S4 | أكواد 5 خانات بـ `Math.random`، وأي مسجَّل يقرأها ويطالب بها (طالب، مساعد، مساحة) | أدناه | من قراءة الكود |
| S5 | حذف كود مساعد مستخدَم يحرر مقعدًا والمساعد باقٍ | في الـ patch | مؤكدة ومُصلَحة |

الـ patch الجاهز: [firestore-rules-hardening.patch](firestore-rules-hardening.patch)

**قبل نشره:** تأكد أن كل مساحة معلّم فعلية فيها `ownerUid` يساوي UID المعلّم. أي مساحة قديمة بدونه ستفقد المزايا المرتبطة بالمساحة. ويجعل الـ patch حذف `users` للمالك فقط.

**باقي S2 (لم يُختبر):** في `users` create/update لا تسمح بـ `workspaceCode` إلا لمساحة `ownerUid` فيها هو المستخدم، وامنع إنشاء مساحة ذاتية ثانية إذا كان للمستخدم `workspaceCode`. راجع أولًا ترتيب الكتابة في `FaslyRepository.saveInitialProfile`.

**S4** — `lib/utils.ts:34-41` (التطبيقين)، وفي Kotlin غيّر `(1..5)` إلى `(1..10)`:

```ts
export function generateCode(prefix: 'TCH' | 'AST' | 'STU' | 'PAR'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `${prefix}-${Array.from(bytes, (b) => chars[b % chars.length]).join('')}`;
}
```
ثم فعّل **App Check**. تأكد أن حقول إدخال الكود في Android والويب لا تقيّد الطول بخمس خانات. الأكواد القديمة تظل قصيرة.

### MEDIUM
- **S6.** البوت يعطي QR الحضور والدرجات والمدفوعات بمجرد كود `STU-` المطبوع داخل الـ QR (`botLogic.js:269-359`): اطلب رقم الهاتف وطابقه مع `portal_cards`، وانقل الـ rate limit إلى Firestore.
- **S7.** أي معلّم مسجَّل ذاتيًا يرسل بريدًا من المنصة بأي رابط (`firestore.rules:1676`): قيّد مفاتيح `template.data`، و`email == to`، و`loginUrl` لنطاقاتك فقط.
- **S8.** الطالب يسجل حضوره لأي تاريخ (`firestore.rules:1008-1014`): اربط المعرّف بـ `studentId_dateKey`، واقصر التاريخ على اليوم.
- **S9.** `.gitignore` سيرفع `node_modules` و`dist`. أضف:

```gitignore
node_modules/
dist/
.firebase/
.env.*
!.env.example
functions/.env*
*.jks
*.keystore
*-firebase-adminsdk-*.json
service-account*.json
firebase-debug*.log
.omc/
```
- **S10.** لا CSP ولا App Check. ابدأ بـ `Content-Security-Policy-Report-Only` في `firebase.json` وراقب قبل الفرض.
- **S11.** الطلاب يقرؤون كل رسائل البث (`firestore.rules:1628`): اقصر القراءة على `TEACHER` و`ASSISTANT` ومن له `canSendBroadcasts`. راجع تطبيق Android قبل ذلك.

### LOW
- S12: عدادات الإعلانات تُكتب دون تسجيل دخول.
- S13: لا تدوير لمفتاح تشفير المساحة، فالمساعد المُزال يحتفظ به.
- S14: المستخدم يعيد `mustChangePassword` إلى false بنفسه، ويعيد إنشاء ملفه بدور آخر.
- S15: `plan_requests.workspaceCode` غير مربوط بصاحب الطلب.
- S16: `functions/index.js:79` لا يشترط `email_verified` للمالك.
- S17: سجلات الأمان يمكن تزويرها وإغراقها.
- S18: المعلّم يستهدف أي `uid` في المستلمين.
- S19: `npm audit` فيه 6 تحذيرات High (`exceljs`, `firebase`)، وغير قابلة للاستغلال بالاستخدام الحالي.
- S20: وثائق المساحات (ومنها هاتف المعلّم) مقروءة لأي مسجَّل.

---

## 6. خطة التحقق والنشر

نفّذ من جذر المشروع.

**1. إصلاح `.gitignore` (S9) ثم أول commit**، ليكون لك نقطة رجوع. تأكد أولًا من القائمة:

```powershell
git status --short -uall
```

**2. تطبيق قواعد الحماية:**

```powershell
git apply audit/firestore-rules-hardening.patch
```

**3. تطبيق إصلاحات الكود** بهذا الترتيب: F1 و F2 و F3 و F4، ثم B1 و B2 و B3، ثم F5 و S4 و U1 و U2.

**4. تحديث بيانات الاختبار:** أضف `platform_owners/OWN` في الاختبارات، وفي `phase3.test.js` أضف `users/T1` ومساحة `ownerUid: 'T1'` وباقة `pro` بعد كل `clearFirestore()`. ثم:

```powershell
firebase emulators:exec --only firestore --project gen-lang-client-0125290990 "node --test --test-concurrency=1 tests/firestore-rules/ads.test.js tests/firestore-rules/isolation.test.js tests/firestore-rules/phase3.test.js tests/firestore-rules/security-audit.test.js"
```

```powershell
firebase emulators:exec --only firestore --project gen-lang-client-0125290990 "node --test --test-concurrency=1 functions/test/broadcast.test.js functions/test/portal.test.js functions/test/usage.test.js"
```

**5. البناء:**

```powershell
npm --prefix web-teacher run build
```

```powershell
npm --prefix web-admin run build
```

**6. تجربة يدوية على الموبايل:** مسح QR مرتين لنفس الطالب، وطالب ترتيبه بعد 25، ورقم هاتف بأرقام عربية، والوضع الداكن.

**7. النشر بالترتيب** (انتظر اكتمال الفهارس بعد الأمر الأول):

```powershell
firebase deploy --only firestore:indexes --project gen-lang-client-0125290990
```

```powershell
firebase deploy --only functions --project gen-lang-client-0125290990
```

```powershell
firebase deploy --only firestore:rules --project gen-lang-client-0125290990
```

```powershell
firebase deploy --only hosting --project gen-lang-client-0125290990
```

**8. بعد النشر:** راقب سجلات الـ Functions، وأخطاء `permission-denied` في الواجهة.

</div>
