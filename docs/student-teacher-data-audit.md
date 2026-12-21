# جرد: أين يلمس الطالب بيانات CRM المدرس؟ (المرحلة ٠)

> جرد للقراءة فقط، بدون تغيير أي كود. المصدر: `firestore.rules`، وكود `web-teacher/src`، و`functions/`، وتطبيق الأندرويد `app/`.
> التاريخ: 2026-12-21.

## الخلاصة
- **الفصل متحقق جزئيًا بالفعل** على الويب: بوابة الطالب لا تقرأ `students` ولا `subscriptions` ولا `attendance` مباشرة. هي تمر عبر `portal_cards` (نسخة معروضة لا يقرأها أي عميل، `allow read: if false`) وCloud Functions.
- **الثغرتان الفعليتان:**
  1. قواعد Firestore ما زالت تسمح للطالب وولي الأمر بقراءة مستندات CRM مباشرة (فروع `studentUid` و`guardianUid`).
  2. **تطبيق الأندرويد `app/` هو العميل الوحيد الذي يستخدم تلك الفروع فعلًا**، فلو شددنا القواعد قبل تعديله ينكسر وضع الطالب فيه.
- المستند `students/{id}` يخزّن في نفس المكان: بيانات المدرس الخاصة (ملاحظات، أرقام مشفّرة، رسوم) + ربط حساب الطالب (`studentUid`) + ربط ولي الأمر (`guardianUid`).

## ١. الطبقة الموجودة بالفعل: `portal_cards`
- يكتبها **متصفح المدرس** (`publishPortalCard` و`patchPortalCard` في `web-teacher/src/lib/portalApi.ts`)، مفتاح المستند = hash من (كود الطالب + رقم الهاتف).
- القواعد: `allow read: if false`، والإنشاء والتعديل يتحققان من أن الكارت لطالب حي عند نفس المدرس ويطابق `student_codes`.
- القراءة تتم فقط عبر الدالة `lookupStudentPortal` (`functions/portal.js`) بالكود + الهاتف، وتحذف `studentUid` قبل الإرجاع. نفس الشيء في `resolveParentMagicLink` (`functions/magicLinks.js`).
- **ضعف:** الكتابة من المتصفح، فلو أغلق المدرس الصفحة قبل المزامنة (أو فشلت كتابة المساعد على حقل) يتأخر عرض الطالب. لا توجد إعادة محاولة من الخادم.

## ٢. مسارات الويب (كلها آمنة الآن)

| الملف | ما يلمسه | الطريقة |
|---|---|---|
| `portal/StudentPortal.tsx` | بطاقة الطالب | `fetchPortalCard` ← `lookupStudentPortal` |
| `portal/StudentLessons.tsx` | الحصص | callables: `listStudentLessons`, `getLessonAccess` |
| `portal/StudentExams.tsx` + `lib/examApi.ts` | الامتحانات | callables (`approveExamAttempt` وغيرها) |
| `portal/CheckoutPage.tsx` | `public_teachers`, `public_offerings`, `groups`, `platform_settings`, `users` | قراءة مباشرة لبيانات عامة |
| `marketplace/*` | `public_*`, `enrollment_requests` (طلبات الطالب نفسه), `enrollments`, `teachers/*/reviews` | قراءة مباشرة بقيد `studentUid` |
| `lib/portalApi.ts` | `subscriptions`, `exam_results`, `attendance`, `class_schedules` | **جهة المدرس فقط** (تبني الكارت) |

لا يوجد في كود بوابة الطالب على الويب أي استعلام على `students` أو `subscriptions` أو `attendance` أو `exam_results`.

## ٣. الدوال (Admin SDK) التي تعتمد على `students.studentUid`
تتخطى القواعد، لكنها تربط الهوية بمستند CRM:
- `onlineExam.js`: تحدد الطالب بـ `students.where('studentUid','==',uid)`.
- `magicLinks.js`: `redeemStudentInviteLink` يكتب `studentUid` على مستند `students`.
- `portal.js` و`lessons.js`: يضمّنان `studentUid` عند بناء الكارت/الإشعارات.
- `marketplace.js`: `enrollment_requests.studentUid` (مستند خاص بالتسجيل، منفصل عن CRM — جيد).
- `reviews.js`: `enrollments` ← مراجعات.

## ٤. تطبيق الأندرويد (العميل الوحيد الذي يقرأ CRM مباشرة)
`app/src/main/java/com/nexora/edu/data/FaslyRepository.kt` (دوال `fetchLinkedStudents` وغيرها حوالي السطر ٦٥٨–٧٠٦):
- `students` ← `whereEqualTo("studentUid", uid)`
- `subscriptions` ← `whereEqualTo("studentUid", uid)`
- `attendance` ← `whereEqualTo("studentUid", uid)`
- ويستخدم `studentUid` أيضًا ملفات: `AcademicRepository`, `WorkspaceExtensionRepository`, `MainActivity`, `QrAttendanceScreens`, `QrCodeHelper`, `FaslyViewModel`, `Models`.

> ✅ قرار صاحب المنصة (2026-12-21): العمل على تطبيق الأندرويد **متوقف**، فلا يُعتبر قيدًا على تشديد القواعد. يُعاد النظر لو استؤنف التطبيق.

## ٥. قواعد Firestore التي تفتح CRM للطالب أو ولي الأمر (حوالي ٥٦ موضع)
أهم المجموعات (أرقام الأسطر في `firestore.rules`):
- `students` (~٩٨٢): get/list بـ `studentUid` أو `guardianUid`، وتحديث ذاتي لربط الحساب.
- `subscriptions` (~١١٣٢)، `attendance` (~١١٨٥)، `exam_results` (~١٣١٩)، `group_announcements`، `study_materials`، `homework_submissions`، `class_schedules`: قراءة بشرط `studentUid`.
- `student_codes` و`guardian_codes`: أكواد الانضمام (غير حساسة بحسب التعليق).

## ٦. ما لم أفحصه بعد
- هل يوجد عميل ثالث يقرأ مباشرة (تطبيق Telegram bot في `.claude/worktrees` نسخة قديمة، ومجلد `telegram-bot` الفعلي غير موجود بالجذر).
- بيانات الإنتاج: كم طالب عنده `studentUid` أو `guardianUid` فعليًا، وكم كارت `portal_cards` متأخر عن الأصل.
- اختبارات القواعد في `tests/firestore-rules` و`firestore.test.js` (ستحتاج تحديثًا مع أي تشديد).

## ٧. أثر ذلك على الخطة
1. **المرحلة ١ أخف مما كنت أتوقع:** طبقة العرض موجودة (`portal_cards`). المطلوب نقل بنائها من متصفح المدرس إلى **Cloud Function/Trigger** بدل كتابة العميل، وإضافة مستند علاقة `links`.
2. **المرحلة ٣ (تشديد القواعد) لم تعد محجوزة:** الأندرويد متوقف، فيمكن إغلاق فروع `studentUid` و`guardianUid` بعد التحقق من بيانات الإنتاج وتحديث اختبارات القواعد.
3. **الترتيب المقترح:** (أ) نقل بناء `portal_cards` للخادم، (ب) إضافة `links`، (ج) تحديث الدوال المعتمدة على `students.studentUid` (`onlineExam.js`, `magicLinks.js`) لتقرأ من `links`، (د) إغلاق الفروع في القواعد.
