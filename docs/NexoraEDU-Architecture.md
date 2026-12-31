# NexoraEDU — Architecture & Data Contract (for building the mobile app in Android Studio)

> **بالعربي:** ده ملف المعمارية. حطه في جذر مشروع Android Studio الجديد وقول للمساعد: "اقرأ الملف ده كله والتزم بيه". التطبيق لازم يستخدم **نفس مشروع Firebase ونفس قاعدة البيانات** بتاعة الويب.

## Instructions for the coding assistant
Build a NEW mobile app (teacher, assistant, student, parent) that shares the backend and data with the existing web apps.
1. Never create a new database, collection, field name or ID format. Use exactly what is written here.
2. Never move money, enrolment, exam grading or attendance-for-online-lessons logic to the client: call the Cloud Functions.
3. The source code in the appendices is the contract. When a summary and the code disagree, the code wins; `firestore.rules` wins for permissions.
4. Port the TypeScript write paths field for field (same batch, same side writes: `workspace_summaries`, `daily_usage`, `portal_cards`).
5. UI is Arabic RTL, currency ج.م, timezone Africa/Cairo.

## 1. System architecture

```
 web-teacher (React)      web-student (React)      web-admin (React)      NEW mobile app
 teachers.nexoraedu.app   nexoraedu.app            (out of scope)
          \                     |                       |                    /
           +---------- Firebase project: gen-lang-client-0125290990 --------+
           |  Auth (Email/Password, Google)                                  |
           |  Firestore NAMED database  ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633
           |  Storage   gen-lang-client-0125290990.firebasestorage.app       |
           |  Cloud Functions (callable, region europe-west2) + triggers     |
           |  FCM                                                            |
           +-----------------------------------------------------------------+
```

- There is no other server and no REST API. Clients use the Firebase SDKs.
- Two kinds of writes: **direct Firestore writes** guarded by security rules (students, attendance, exam results, schedules, materials, ...) and **callable functions** (money, groups, linking, exams, lessons, enrolment).
- Server triggers keep read models up to date (`student_dashboards`, staff claims, card numbers, activity counters). Do not write them from the client.

## 2. Android setup
- In Firebase Console add a new Android app with your package name, add its SHA-1/SHA-256 (needed for Google sign-in), and download `google-services.json`. For iOS add an iOS app too.
- **Firestore:** always open the named database: `FirebaseFirestore.getInstance(FirebaseApp.getInstance(), "ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633")`. Plain `getInstance()` reads an empty `(default)` database.
- **Functions:** `FirebaseFunctions.getInstance("europe-west2")`.
- Enable Firestore offline persistence. App Check is currently off.
- Suggested layers: UI → ViewModel → Repository (one per domain) → Firestore / Functions / Storage data sources.

## 3. Identity and roles
- `users/{uid}.accountMode`: `TEACHER`, `ASSISTANT`, `STUDENT`, `GUARDIAN` (`PLATFORM_OWNER`, `ADMIN_STAFF` belong to the admin site).
- Teacher workspace id (`teacherId` everywhere) = the teacher's auth uid. An assistant uses `staff_access/{uid}.teacherId` and its `can*` flags; `active=false` blocks the app.
- A student or parent account reads `student_dashboards` (`studentUid == uid`, or `guardianUids array-contains uid`) and `guardian_students` (`guardianUid == uid`). A `users` document may be absent for an account that only came through an invite, so do not treat "no users doc" as an error before querying these.
- A teacher who signs up with email must verify it first; the form waits in `pending_teacher_signups/{uid}` (see `useAuthPortal.ts`).
- `webPortalAllowed` and `web_portal_sessions` gate the web teacher portal only.

## 4. IDs and formats

| Item | Format |
|---|---|
| Teacher workspace | `teacher_workspaces/TCH-XXXXX` |
| Student code / parent code | `student_codes/STU-XXXXX` / `guardian_codes/PAR-XXXXX` |
| Attendance | `attendance/{studentId}_{yyyy-MM-dd}[_{groupId}]` |
| Day sheet | `attendance_sessions/{teacherId}_{yyyy-MM-dd}` with map `entries` |
| Month charge | `subscriptions/{studentId}_{yyyy-MM}` (server only) |
| Homework submission | `homework_submissions/{materialId}_{studentId}` |
| Push token | `push_tokens/{uid}_{deviceId}` |
| Card QR | `NX-XXXXX-XXXXX` (legacy `FASLY_QR|v1|sid=..|tid=..|uid=..|code=..` and `FASLY_QR|v2|uid=..` must still scan) |
| Encrypted field | `enc:v1:<base64 iv(12)>:<base64 ciphertext+tag(16)>`, AES-256-GCM, key `workspace_keys/{teacherId}.keyMaterial` |

Encrypted: `students.phone`, `guardianPhone`, `notes`. If decryption fails, never save the placeholder back over the stored value.

## 5. Callable functions (region europe-west2)

Input = the request `data` object. Output shapes and error messages: see the appendix code that calls them, or `functions/` in the web repository (not included here).

| Function | Input |
|---|---|
| `createGroup` | teacherId, name |
| `addStudentToGroup` | studentId, groupName |
| `removeStudentFromGroup` | studentId, groupId |
| `transferStudentGroup` | studentId, fromGroupId, toGroupName |
| `setStudentStatus` | studentId, active |
| `removeStudent` | studentId |
| `setMonthlyFee` | studentId, monthlyFee |
| `setChargeDiscount` | studentId, monthKey, discount, reason |
| `payCharge` | studentId, monthKey, amount, method (CASH/WALLET/TRANSFER), paidDate, discount, discountReason, notes |
| `cancelPayment` | paymentId, reason |
| `cancelSession` | teacherId, scheduleId, dateKey, note |
| `addExtraSession` | teacherId, groupName, dateKey, startTime, endTime, location, note |
| `undoSessionChange` | id |
| `createStudentInviteLink / createGuardianInviteLink / createParentMagicLink / revokeParentMagicLink` | studentId |
| `previewInvite / redeemStudentInviteLink / resolveParentMagicLink` | token |
| `redeemGuardianInviteLink` | token, childId? |
| `unlinkStudentAccount` | studentId, kind (STUDENT/GUARDIAN) |
| `lookupStudentPortal` | code, phone |
| `getStudentAgenda` | studentId |
| `startExamAttempt / publishExamResults` | examId |
| `saveExamAnswers` | examId, answers |
| `submitExamAttempt` | examId, reason, answers |
| `logExamViolation` | examId, type, answers |
| `approveExamAttempt` | attemptId, essayScore |
| `getLessonAccess / generateLessonCode` | lessonId |
| `submitLessonCode` | lessonId, studentId, ticket, code (4 digits) |
| `overrideLessonAttendance` | lessonId, studentId, status |
| `submitEnrollmentRequest` | offeringId, studentName, studentPhone, guardianPhone, gradeLevel, studentNote, paymentMethod, paymentRef, selectedMode, studentEmail |
| `requestTeacherPayout` | amount, method, destination, note, currency |
| `claimTeacherReferral` | referralCode |
| `createMeetLesson` | teacherId, title, startsAtMs, durationMinutes, groupId, type, notes, requiresActiveSubscription, isPublished |
| `savePaymentSettings / submitManualPayment / reviewManualPayment` | see directPayApi / directPaymentsApi in the appendices |

Other callables used by the web: `listStudentExams`, `listStudentLessons`, `lessonHeartbeat` (every minute while a lesson is open), `notifyLessonLive`, `lessonRoomPermission`, `getTeacherLessonRoom`, `meetStatus`, `attachMeetLink`, `approveEnrollmentRequest`, `rejectEnrollmentRequest`, `cancelEnrollmentRequest`, `submitTeacherReview`, `attendanceRoster`, `portalPaymentMethods`, `submitPortalReceipt`, `registerAccountPush`, `registerStudentPushToken`, `getMyReferralSummary`, `claimAuthEmail`, `confirmPasswordChanged`, `refreshStaffClaims` (call after an assistant signs in, before Storage access), `openBillingDispute`, `requestWalletPayout`, `createPaymentSession`, `createEasyKashPayment`, `importGoogleFormQuestions`, `trackDeviceSession`, `reportLoginFailure`, `reportSecurityEvent`, `submitContactMessage`.

Inputs above were extracted from the function code by search; confirm each against the calling code before relying on it.

---

# Part 2 — Features by role (Arabic)

### 1) المنصة في سطرين

منصة لإدارة الدروس الخصوصية والسناتر: طلاب ومجموعات، حضور بـ QR، اشتراكات شهرية وإيصالات، امتحانات أونلاين، حصص أونلاين، متابعة ولي الأمر، ودليل مدرسين عام بطلبات اشتراك.

| الموقع | العنوان | لمين |
|---|---|---|
| الطلاب وأولياء الأمور | `nexoraedu.app` | زوار، طلاب، أولياء أمور |
| المدرسين | `teachers.nexoraedu.app` | مدرس، مساعد |

العملة: ج.م. التوقيت: القاهرة. اللغة: عربي RTL (لهجة مصرية). وضع فاتح وداكن.

#### الأدوار

| الدور | الكود | يشوف إيه |
|---|---|---|
| مدرس / سنتر | `TEACHER` | مساحته بس (معزولة) |
| مساعد | `ASSISTANT` | مساحة مدرسه حسب صلاحياته |
| طالب | `STUDENT` | سجلاته عند كل مدرسينه (قراءة، وتسليم امتحان وإيصال) |
| ولي أمر | `GUARDIAN` | أولاده (متابعة) |

---

### 2) التسجيل والدخول

#### المدرس
- إنشاء حساب: اسم المدرس أو السنتر، المادة، المرحلة، موبايل مصري 11 رقم، إيميل وكلمة مرور **أو** جوجل.
- تسجيل الإيميل لازم يتأكد (verify) قبل ما المساحة تتعمل.
- نسيت كلمة المرور، وتغيير كلمة المرور.

#### المساعد
- المدرس بيعمل له حساب (اسم، إيميل، كلمة مرور مؤقتة، موبايل، صلاحيات).
- أول دخول لازم يغيّر الكلمة (`mustChangePassword`).
- لو موقوف (`staff_access.active = false`) تظهر شاشة "حساب المساعد غير مفعّل".

#### الطالب وولي الأمر: 4 طرق
1. **حساب** (إيميل أو جوجل): كل المدرسين والأولاد في صفحة واحدة.
2. **رابط دعوة** من المدرس (`/invite?token=`): يربط السجل بالحساب. ولي الأمر يأكد "ده ابني/بنتي" أو "ابن تاني".
3. **بالكود + الموبايل** المسجل عند المدرس، من غير كلمة مرور. كود الطالب `STU-…` وكود ولي الأمر `PAR-…`.
4. **رابط متابعة ولي الأمر** (`/portal?parent=TOKEN`): قراءة فقط، والمدرس يقدر يلغيه.

ولي الأمر **مش بيشوف** كود الطالب ولا بطاقة الحضور.

> ربط سجلين إنهم لنفس الشخص بيتم بموافقة بس (نفس الحساب أو تأكيد ولي الأمر)، **ومش بالاسم أو الموبايل أبداً**.

---

### 3) تطبيق المدرس والمساعد

#### 3.1 الرئيسية
- خطوات البداية (أضف مجموعة، أضف طلاب، سجّل أول حضور).
- حصص اليوم (ومنها الملغية) وزر "سجّل الحضور".
- غياب اليوم وزر "بلّغ أولياء الأمور".
- تحصيل اليوم، وحضور اليوم المباشر ونسبته.
- اختصارات: إضافة طالب، مسح QR، رصد درجات.
- عدد الطلاب النشطين (للمدرس) ويفتح رسوم المنصة.

#### 3.2 الطلاب والمجموعات
- قائمة وبحث (اسم، مجموعة، كود، موبايل) وفلتر مجموعة وعرض الموقوفين.
- إضافة طالب بـ 3 حالات: جديد، موجود عندي (مجموعة تانية من غير رسوم زيادة)، موجود على المنصة.
- بعد الإضافة: كود الطالب، كود ولي الأمر، إرسال واتساب لكل واحد، بطاقة الحضور، نسخ رابط الدعوة.
- ملف الطالب: البيانات، الأكواد، الاشتراكات والإيصالات، آخر 30 حصة حضور، الدرجات.
- إدارة مجموعات الطالب: إضافة، نقل، إزالة (السجل القديم بيفضل).
- تعديل الاشتراك الشهري، إيقاف وإرجاع طالب، حذف.
- ربط وفك ربط حساب الطالب أو ولي الأمر.
- استيراد من Excel (قالب، مراجعة، كشف التكرار).
- بطاقة الطالب: صورة PNG للمشاركة أو الطباعة، بشعار السنتر.
- إنشاء المجموعات.

#### 3.3 الحضور
- **ماسح QR بالكاميرا** + إدخال يدوي لكود `STU-…` أو رقم البطاقة.
- أول مسح = حضور. تاني مسح = انصراف (مع مهلة تمنع الانصراف الفوري بالغلط).
- الطالب الموقوف مرفوض. بطاقة مدرس تاني مش بتفتح حاجة.
- كشف يدوي لكل مجموعة ويوم: حاضر، متأخر، غائب، بعذر، وتسجيل الكل حاضر.
- جدول أسبوعي للمجموعات، و**الحصص الجاية (أسبوعين)**: إلغاء حصة بسبب يظهر للطلاب، أو حصة تعويضية، وتراجع.
- ملخص واتساب يومي لولي الأمر (إضافة اختيارية).

#### 3.4 المدفوعات
- **التحصيل:** شهر المحاسبة، فلاتر (الكل، غير مدفوع، المدفوعون، متأخرات شهور فاتت، تحصيل اليوم، دفعات ملغية)، ونسبة التحصيل.
- تسجيل دفع: المبلغ، الخصم وسببه، الطريقة (كاش، محفظة، تحويل)، التاريخ، ملاحظات.
- إيصال برقم، طباعة، إرسال واتساب، تذكير واتساب، إلغاء دفعة بسبب.
- **الاشتراك الشهري يا `مدفوع` يا `غير مدفوع`**، مفيش دفع جزئي.
- تصدير Excel وPDF.
- **طرق استلام الدفع:** InstaPay، لحد 3 محافظ (باسم صاحبها)، سعر الاشتراك، مدة المراجعة من 12 إلى 72 ساعة.
- **مراجعة المدفوعات:** صور إيصالات الطلاب، قبول أو رفض بسبب، تنبيه لو نفس الصورة اتبعتت قبل كده. لو المدرس ما ردش في المدة، الإيصال **يتأكد تلقائياً** ويقدر يرفضه بعدها.
- **المصروفات والربح:** (إيجار، طباعة، مرتب مساعد، أدوات، أخرى). للمدرس بس.
- **رسوم المنصة:** عدد الطلاب النشطين، الفواتير، اعتراض على طالب (3 أيام).
- **المحفظة:** رصيد المبيعات الأونلاين وطلب تسوية (محفظة أو بنك).

#### 3.5 الامتحانات والدرجات
- رصد درجات يدوي وجماعي.
- **بنك الأسئلة:** اختيار من متعدد، صح/خطأ، أكمل، مقالي. صعوبة وموضوع ومجموعة وصورة للسؤال.
- استيراد من Excel أو Google Forms.
- امتحان PDF أو صور + Bubble Sheet.
- **النشر:** المجموعة، وقت البداية والنهاية، حماية من الغش، أقصى مخالفات (الافتراضي 3)، خلط الأسئلة والاختيارات، إظهار الدرجة (فوراً، بعد الإغلاق، مخفية)، إظهار الإجابات.
- متابعة المحاولات، تصحيح المقالي، اعتماد ونشر الدرجات.
- المذكرات والواجبات: ملخص، PDF، فيديو، واجب، نموذج امتحان (رابط أو ملف). الويب بيعرضها بس، **ومفيهوش تسليم واجبات من الطالب**.

#### 3.6 الحصص الأونلاين
- أنواع: YouTube (مدمج بعلامة مائية)، Jitsi (مدمج)، Zoom، Google Meet، رابط خارجي.
- مباشر أو مسجلة، لمجموعة أو للكل، منشورة أو مخفية.
- بدء البث، كتم الجميع وقفل الغرفة وكلمة سر وإخراج مشارك (Jitsi).
- إشعار فوري للمشتركين، **كود حضور 4 أرقام**، وتعديل حضور طالب يدوياً.

#### 3.7 الرسائل
- رسالة أو إعلان لمجموعة أو للكل، توصل للطلاب وأولياء الأمور.
- قوالب واتساب جاهزة (غياب، إيصال، تذكير، نتيجة). الإرسال بفتح واتساب على الجهاز.

#### 3.8 الصفحة العامة وطلبات الاشتراك
- ملف المدرس في الدليل: نبذة، مادة، مراحل، محافظة ومكان، أونلاين أو حضوري.
- عروض ومجموعات بأسعار وعدد أماكن.
- حالة الملف: مسودة، قيد المراجعة، منشور، مطلوب تعديل، مرفوض، مخفي.
- رابط الصفحة، مشاركة واتساب، QR للتحميل.
- الطلبات: قبول (بيضيف الطالب تلقائياً ويدي كود) أو رفض.

#### 3.9 أخرى
إدارة المساعدين · سجل النشاط · صندوق الإشعارات · الدعم الفني (تذاكر) · الإعدادات (بيانات، مظهر، شعار السنتر) · دعوة مدرسين (Referral).

#### 3.10 صلاحيات المساعد (8)

| الصلاحية | الحقل | تفتح |
|---|---|---|
| مسح QR والحضور | `canScanQr` | الماسح وكشف الحضور |
| إدارة الطلاب | `canManageStudents` | إضافة وتعديل واستيراد |
| تحصيل الاشتراكات | `canManageSubscriptions` | المدفوعات |
| رسائل المجموعات | `canSendGroupMessages` | الرسائل |
| الامتحانات والدرجات | `canManageExams` | الامتحانات والجدول |
| الحصص الأونلاين | `canManageLessons` | الحصص |
| طلبات الاشتراك | `canManageRequests` | الصفحة العامة والطلبات |
| مراجعة المدفوعات | `canReviewPayments` | إيصالات الطلاب |

**ممنوع على المساعد دايماً:** المساعدين، المصروفات والأرباح، طرق استلام الدفع، رسوم المنصة، سجل النشاط، التصدير من الرئيسية.

---

### 4) تطبيق الطالب

أقسام الحساب: **الرئيسية · الحضور · الدرجات · الواجبات · الاشتراكات · الدعم الفني · الأمان**

- **الرئيسية:** حصص النهارده والجاية (والملغية والتعويضية)، آخر الأخبار، ملخص 7 أيام، واجبات قريبة، آخر النتائج، المطلوب سداده، رسائل المدرس.
- **بطاقة الحضور:** QR واحد لكل المدرسين. يتعرض على الشاشة من غير طباعة.
- **الحضور:** السجل بالدخول والانصراف.
- **الدرجات:** الدرجات المعلنة، و"اتسلّم ولسه ما اتعلنتش".
- **الواجبات والمذكرات:** العنوان، النوع، ميعاد التسليم، فتح الرابط.
- **الاشتراكات:** حالة كل شهر، المتأخرات، سجل الإيصالات وطباعتها.
- **الدفع للمدرس:** يحوّل (InstaPay أو محفظة)، يكتب رقم العملية ووقتها، يرفع صورة الإيصال (لحد 10 ميجا). يدخل حصصه أثناء المراجعة، ولو اترفض يشوف السبب.
- **الحصص الأونلاين:** مباشر، قريباً، انتهى، مسجلة. الحصة مقفولة لو الشهر غير مدفوع. بتفتح قبل الميعاد بـ 15 دقيقة.
- **الامتحانات:** قائمة، بدء، متابعة، مراجعة الإجابات.
- **الدعم:** تذكرة (مشكلة تقنية، حساب، حضور، مدفوعات، أخرى) مع صورة، ومتابعة الرد.
- **دليل المدرسين وطلباتي** (القسم 6).

### 5) تطبيق ولي الأمر

- اختيار الابن (لو أكتر من واحد) وكل مدرسينه.
- الحضور والانصراف، الدرجات، الواجبات، المواعيد، رسائل المدرس.
- الاشتراكات: المطلوب، المتأخرات، الإيصالات، ورفع إيصال دفع.
- إشعارات.
- **من غير:** دخول امتحان أو حصة، ولا كود الطالب، ولا بطاقته.

### 6) الدليل العام (بدون حساب)

- صفحة رئيسية، ودليل مواد.
- بحث وفلترة: المرحلة، المادة، أونلاين أو حضوري، المحافظة، الأقرب ليّا (5/10/25 كم).
- صفحة المدرس: المجموعات والأسعار والأماكن المتبقية، التقييمات، المشاركة.
- طلب اشتراك (يحتاج حساب): نظام الدراسة، طريقة الدفع، ملاحظة. ثم متابعة الطلب أو إلغاؤه.
- بيانات تواصل المدرس تظهر بعد تأكيد الطلب.
- الأسعار، الشروط، الاسترجاع، الخصوصية، تواصل معنا.

---

### 7) قواعد البزنس (لازم التطبيق يلتزم بيها)

| القاعدة | التفاصيل |
|---|---|
| رسوم المنصة | **10 ج.م لكل طالب نشط شهرياً**، على المدرس بس |
| الطالب النشط | حضر، دخل أو شاهد حصة، امتحن، بعت إيصال، أو دخل حسابه في الشهر |
| الفترة المجانية | صفحة الأسعار بتقول **15 يوم**، وكود الفوترة (`FREE_DAYS = 30`) بيعفي أي شهر يبدأ خلال 30 يوم. راجعها |
| عمولة الدليل | ملغاة (صفر) افتراضياً. الطالب بيدفع سعر المدرس من غير زيادة |
| حضور الحصة المباشرة | "جزئي" عند الدخول، "حاضر" بعد **70%** من الوقت أو بكود الحضور |
| الامتحان | الوقت من السيرفر. ملء الشاشة، ممنوع الخروج والنسخ والتصوير. تسليم تلقائي عند انتهاء الوقت أو تجاوز المخالفات |
| بطاقة QR | محتواها رقم البطاقة بس `NX-XXXXX-XXXXX`. ولازم الماسح يقرا كمان القديم `FASLY_QR\|…` |
| تشفير الموبايلات | `phone` و`guardianPhone` و`notes` مشفرة AES-256-GCM بصيغة `enc:v1:<iv>:<ct+tag>` بمفتاح `workspace_keys/{teacherId}`. لو فك التشفير فشل **متحفظش** النص المخفي مكان الرقم |

---


---

# Appendices — source code (the contract)

## A. Data models (document shapes)

### `web-teacher/src/types/models.ts`

````ts
import type { Timestamp } from 'firebase/firestore';

export type AccountMode =
  | 'PLATFORM_OWNER'
  | 'ADMIN_STAFF'
  | 'TEACHER'
  | 'ASSISTANT'
  | 'STUDENT'
  | 'GUARDIAN';

export interface PlanFeatures {
  whatsappAlerts: boolean;
  qrAttendance: boolean;
  nfcAttendance: boolean;
  examsModule: boolean;
  financialReports: boolean;
  multiTeacher: boolean;
}

export interface UserProfile {
  userId: string;
  displayName: string;
  email?: string | null;
  accountMode: AccountMode;
  webPortalAllowed?: boolean;
  subject?: string | null;
  educationalStage?: string | null;
  phone?: string | null;
  workspaceCode?: string | null;
  assignedTeacherId?: string | null;
  assignedTeacherName?: string | null;
  assistantCode?: string | null;
  username?: string | null;
  mustChangePassword?: boolean;
  /** When the welcome inside the app was closed. */
  welcomeSeenAt?: Timestamp | null;
  createdAt?: Timestamp | null;
}

export interface WorkspaceBranding {
  centerName?: string | null;
  logoDataUrl?: string | null;
  accentColor?: string | null;
  tagline?: string | null;
}

export interface TeacherWorkspace {
  id: string;
  createdByUid: string;
  teacherName: string;
  subject: string;
  teacherPhone?: string | null;
  educationalStage?: string | null;
  workspaceCode: string;
  status: 'ACTIVE' | 'SUSPENDED';
  ownerUid?: string | null;
  planId?: string | null;
  planName?: string | null;
  planStartedAt?: unknown;
  planExpiresAt?: unknown;
  subscriptionExpiresAt?: unknown;
  subscriptionStatus?: 'active_free' | 'active' | 'expired' | 'suspended';
  /** Denormalised from the plan. undefined = legacy (Starter defaults), null = unlimited. */
  planMaxStudents?: number | null;
  planMaxAssistants?: number | null;
  planFeatures?: PlanFeatures | null;
  customFeatureOverrides?: Record<string, boolean> | null;
  branding?: WorkspaceBranding | null;
  studentsCount?: number;
  assistantsCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffAccess {
  assistantUid: string;
  teacherId: string;
  teacherName: string;
  assistantName: string;
  assistantEmail?: string | null;
  assistantUsername?: string | null;
  assistantPhone?: string | null;
  assistantCode: string;
  active: boolean;
  canScanQr: boolean;
  canManageStudents: boolean;
  canManageSubscriptions: boolean;
  canSendGroupMessages: boolean;
  canManageExams?: boolean;
  canManageLessons?: boolean;
  canManageRequests?: boolean;
  canReviewPayments?: boolean;
}

export interface AssistantInviteCode {
  id: string;
  teacherId: string;
  teacherName: string;
  assistantName: string;
  assistantPhone?: string | null;
  assistantCode: string;
  canScanQr: boolean;
  canManageStudents: boolean;
  canManageSubscriptions: boolean;
  canSendGroupMessages: boolean;
  canManageExams?: boolean;
  canManageLessons?: boolean;
  canManageRequests?: boolean;
  canReviewPayments?: boolean;
  claimedByUid?: string | null;
}

export interface Student {
  id: string;
  teacherId: string;
  teacherName: string;
  subject?: string;
  fullName: string;
  normalizedFullName?: string;
  gradeLevel: string;
  /** The main group; every group of the student is in `groupNames` (see lib/groups.ts). */
  groupName: string;
  groupIds?: string[];
  groupNames?: string[];
  phone?: string | null;
  guardianPhone?: string | null;
  monthlyFee: number;
  currency: string;
  joinCode: string;
  guardianCode?: string;
  status: 'ACTIVE' | 'INACTIVE';
  notes?: string | null;
  encrypted?: boolean;
  studentUid?: string | null;
  guardianUid?: string | null;
  /** Every linked parent account; `guardianUid` is the first one. */
  guardianUids?: string[];
  isDeleted?: boolean;
  deletedAt?: unknown;
  /** Permanent card number, written by the server only (functions/cards.js). */
  cardId?: string | null;
  /** Every number that opens this record, old cards included. */
  cardIds?: string[];
  /** The assistant looking at it only takes attendance: phones, fee, notes and codes were not sent. */
  namesOnly?: boolean;
}

export type AttendanceStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';

export interface AttendanceSessionEntry {
  studentId: string;
  studentName: string;
  groupId?: string | null;
  groupName: string;
  status: AttendanceStatus;
  checkInMillis?: number | null;
  checkOutMillis?: number | null;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  recordedViaQr?: boolean;
  recordedByUid?: string;
  recordedByRole?: string;
  /** Set when a saved status was changed later. */
  prevStatus?: AttendanceStatus | null;
  correctedAtMillis?: number | null;
}

export interface AttendanceSessionDoc {
  teacherId: string;
  dateKey: string;
  /** Keyed by `{studentId}_{groupId}`; days recorded by older versions by `{studentId}`. */
  entries: Record<string, AttendanceSessionEntry>;
}

/** A charge is paid in full or not at all. */
export type SubscriptionStatus = 'PAID' | 'UNPAID';
export type PaymentMethod = 'CASH' | 'WALLET' | 'TRANSFER';

/** The one charge of a student for a month with this teacher, whatever the groups. Written by the server only (functions/enrollment.js). */
export interface Subscription {
  id: string;
  /** EXTRA_GROUP: retired per-group charge of an earlier design. Never issued any more. */
  kind?: 'MONTHLY' | 'EXTRA_GROUP';
  groupId?: string | null;
  /** Before the discount; `amount` is what must be paid. */
  originalAmount?: number;
  discount?: number;
  discountReason?: string | null;
  paymentId?: string | null;
  receiptNumber?: string | null;
  teacherId: string;
  studentId: string;
  studentName: string;
  groupName: string;
  monthKey: string;
  amount: number;
  /** `priorPaid` (usually 0), plus `amount` once paid. */
  paidAmount: number;
  /** Taken in part before full payment became the rule; already off `amount` as a discount. */
  priorPaid?: number;
  currency: string;
  status: SubscriptionStatus;
  paymentMethod?: PaymentMethod | null;
  paidDateLabel?: string | null;
  notes?: string | null;
  studentUid?: string | null;
  guardianUid?: string | null;
  isDeleted?: boolean;
  deletedAt?: unknown;
}

export interface TuitionPayment {
  id: string;
  studentId: string;
  chargeId: string;
  monthKey: string;
  groupName: string;
  amount: number;
  method: PaymentMethod;
  paidDate: string;
  receiptNumber: string;
  status: 'ACTIVE' | 'CANCELLED';
  cancelReason?: string | null;
}

export interface WorkspaceSummary {
  teacherId: string;
  activeStudentsCount?: number;
  totalExpectedMonthlyFee?: number;
  currentMonthKey?: string;
  monthlyCollectedRevenue?: number;
  paidByMonth?: Record<string, number>;
  attendancePresentByDate?: Record<string, number>;
  groupsCount?: number;
  examsCount?: number;
  materialsCount?: number;
  filesCount?: number;
  storageBytes?: number;
  readsCount?: number;
  writesCount?: number;
  functionsCount?: number;
  updatedAt?: unknown;
}

export interface GroupAnnouncement {
  id: string;
  teacherId: string;
  senderUid: string;
  senderName: string;
  senderRole: 'TEACHER' | 'ASSISTANT' | 'PLATFORM_OWNER';
  groupName: string;
  gradeLevel?: string;
  title: string;
  body: string;
  recipientUids: string[];
  createdAt?: unknown;
}

export interface ExamResult {
  id: string;
  teacherId: string;
  studentId: string;
  studentName: string;
  groupName: string;
  studentUid?: string | null;
  guardianUid?: string | null;
  examTitle: string;
  score: number;
  maxScore: number;
  examDateLabel: string;
  notes?: string | null;
}

// --- aiQuestionBank add-on ---
export type QuestionType = 'mcq' | 'tf' | 'short_answer' | 'essay';
export type QuestionDifficulty = 'easy' | 'medium' | 'hard';

export interface QuestionItem {
  id: string;
  teacherId: string;
  subject: string;
  topic: string;
  group?: string | null;
  type: QuestionType;
  difficulty: QuestionDifficulty;
  prompt: string;
  options?: string[] | null;
  correctAnswer: string;
  explanation?: string | null;
  /** short_answer: extra accepted spellings/synonyms (compared after Arabic/English normalization). */
  acceptedAnswers?: string[] | null;
  /** Question picture, stored in Firebase Storage (never as an inline data URL). */
  imageUrl?: string | null;
  imagePath?: string | null;
  points: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ShowResultsMode = 'immediate' | 'after_close' | 'hidden';
export type ExamMode = 'bank' | 'sheet';

export interface SheetFile {
  url: string;
  path: string;
  name: string;
  mime: string;
}

export interface SheetItem {
  id: string;
  number: number;
  type: 'mcq' | 'tf';
  options: string[];
  correctAnswer: string;
  points: number;
}

export interface GeneratedExam {
  id: string;
  teacherId: string;
  title: string;
  subject: string;
  group?: string | null;
  questionIds: string[];
  totalPoints: number;
  durationMinutes?: number | null;
  /** Online exam settings (student web portal). */
  published?: boolean;
  startsAt?: unknown;
  endsAt?: unknown;
  maxViolations?: number;
  antiCheatEnabled?: boolean;
  shuffleQuestions?: boolean;
  shuffleOptions?: boolean;
  showResultsMode?: ShowResultsMode;
  showCorrectAnswers?: boolean;
  /** 'sheet' = PDF / page images + bubble answer sheet (default 'bank'). */
  mode?: ExamMode;
  sheetFiles?: SheetFile[];
  sheetItems?: SheetItem[];
  createdAt?: unknown;
}

export type AttemptStatus = 'in_progress' | 'submitted';
export type AttemptSubmitReason = 'manual' | 'auto_timeout' | 'auto_violations';

export interface ExamAttempt {
  id: string;
  teacherId: string;
  examId: string;
  examTitle: string;
  studentId: string;
  studentName: string;
  groupName?: string;
  status: AttemptStatus;
  submitReason?: AttemptSubmitReason | null;
  flagged?: boolean;
  violationsCount?: number;
  violations?: { type: string; at: number; counted?: boolean }[];
  score?: number | null;
  maxScore?: number | null;
  essayMax?: number | null;
  pendingManualGrading?: boolean;
  essayScore?: number | null;
  /** Essay questions with what the student wrote, for manual grading. */
  essays?: { id: string; prompt: string; points: number; answer: string; modelAnswer: string; imageUrl: string | null }[];
  startedAt?: unknown;
  submittedAt?: unknown;
}

export type DayOfWeek = 'SAT' | 'SUN' | 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI';

export interface ClassSchedule {
  id: string;
  teacherId: string;
  teacherName: string;
  groupName: string;
  dayOfWeek: DayOfWeek;
  startTime: string;
  endTime?: string | null;
  location?: string | null;
  notes?: string | null;
  recipientUids: string[];
}

export type MaterialType = 'NOTES_PDF' | 'HOMEWORK' | 'VIDEO' | 'SUMMARY' | 'EXAM_MODEL';

export interface StudyMaterial {
  id: string;
  teacherId: string;
  teacherName: string;
  groupName: string;
  materialType: MaterialType;
  title: string;
  description?: string | null;
  resourceUrl?: string | null;
  dueDateLabel?: string | null;
  recipientUids: string[];
}

export type ExpenseCategory = 'HALL_RENT' | 'PRINTING' | 'ASSISTANT_SALARY' | 'EQUIPMENT' | 'OTHER';

export interface TeacherExpense {
  id: string;
  teacherId: string;
  monthKey: string;
  category: ExpenseCategory;
  title: string;
  amount: number;
  currency: string;
  expenseDateLabel: string;
  notes?: string | null;
  isDeleted?: boolean;
  deletedAt?: unknown;
}

export interface SupportTicket {
  id: string;
  reporterUid: string;
  reporterName: string;
  reporterEmail: string;
  reporterRole: AccountMode;
  senderRole?: 'student' | 'teacher' | null;
  senderId?: string | null;
  studentUid?: string | null;
  senderName?: string | null;
  whatsappPhone?: string | null;
  phone?: string | null;
  parentPhone?: string | null;
  teacherId?: string | null;
  teacherName?: string | null;
  studentCode?: string | null;
  attachmentDataUrl?: string | null;
  attachmentName?: string | null;
  affiliatedTeacherId?: string | null;
  affiliatedTeacherName?: string | null;
  affiliatedStudentName?: string | null;
  affiliatedGroupName?: string | null;
  category: 'TECHNICAL' | 'ACCOUNT' | 'ATTENDANCE_QR' | 'SUBSCRIPTION' | 'OTHER';
  subject: string;
  description: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  ownerReply?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SecurityLogSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type SecurityLogPortal = 'teacher' | 'admin' | 'student_portal';

export type SecurityLogEventType =
  | 'LOGIN_FAILED'
  | 'LOGIN_RATE_LIMITED'
  | 'UNAUTHORIZED_ADMIN_ACCESS'
  | 'ROLE_PORTAL_MISMATCH'
  | 'PRIVILEGE_ESCALATION_ATTEMPT'
  | 'PERMISSION_DENIED'
  | 'PLAN_QUOTA_BLOCKED'
  | 'ASSISTANT_ACTIVATION_FAILED'
  | 'PORTAL_LOOKUP_FAILED'
  | 'SUSPICIOUS_ROUTE'
  | 'OPERATION_FAILED';

export type BroadcastAudience =
  | { type: 'all' }
  | { type: 'teachers' }
  | { type: 'assistants' }
  | { type: 'teacher'; teacherUid: string }
  | { type: 'plan'; planId: string };

export type BroadcastStatus = 'PENDING' | 'SENDING' | 'SENT' | 'NO_RECIPIENTS' | 'FAILED';

export interface BroadcastMessage {
  id: string;
  title: string;
  body: string;
  url?: string | null;
  audience: BroadcastAudience;
  audienceKeys: string[];
  audienceLabel?: string;
  status: BroadcastStatus;
  recipientsCount?: number;
  sentCount?: number;
  failedCount?: number;
  prunedTokens?: number;
  createdBy: string;
  createdAt?: unknown;
  sentAt?: unknown;
}
````

### `web-teacher/src/types/marketplace.ts`

````ts
export type DeliveryMode = 'ONLINE' | 'OFFLINE' | 'HYBRID';
export type BillingCycle = 'MONTHLY' | 'TERM' | 'PER_SESSION' | 'COURSE';
export type ListingStatus = 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED' | 'HIDDEN' | 'REJECTED';
export type TeacherApprovalStatus = 'draft' | 'pending' | 'approved' | 'rejected';
export type EnrollmentStatus = 'PENDING' | 'AWAITING_PAYMENT' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type PaymentMethod = 'NONE' | 'CASH_AT_CENTER' | 'WALLET_TRANSFER' | 'INSTAPAY' | 'ONLINE_GATEWAY';
export type FeeMode = 'ADD_TO_PRICE' | 'DEDUCT_FROM_TEACHER';
export type CommissionStatus = 'UNPAID' | 'COLLECTED' | 'WAIVED';

export interface MarketplaceSettings {
  platformFeePerStudent: number;
  feeType?: 'FIXED' | 'PERCENT';
  platformFeePercent?: number;
  currency: string;
  feeMode: FeeMode;
  defaultPaymentMode: 'MANUAL' | 'GATEWAY';
  manualPaymentInstructions: string;
  instapay: string;
  vodafoneCash: string;
  gatewayEnabled: boolean;
  gatewayProvider: 'NONE' | 'PAYMOB' | 'FAWRY' | 'KASHIER';
  offlineCommissionLimit?: number;
}

export const DEFAULT_MARKETPLACE_SETTINGS: MarketplaceSettings = {
  platformFeePerStudent: 0,
  feeType: 'FIXED',
  platformFeePercent: 10,
  currency: 'EGP',
  feeMode: 'DEDUCT_FROM_TEACHER',
  defaultPaymentMode: 'MANUAL',
  manualPaymentInstructions: '',
  instapay: '',
  vodafoneCash: '',
  gatewayEnabled: false,
  gatewayProvider: 'NONE',
  offlineCommissionLimit: 300,
};

export interface PublicTeacher {
  teacherId: string;
  displayName: string;
  avatarUrl?: string;
  bio: string;
  subjects: string[];
  gradeLevels: string[];
  serviceModes: Array<'ONLINE' | 'OFFLINE'>;
  governorate: string;
  city: string;
  area: string;
  centerName: string;
  addressHint: string;
  locationLat?: number | null;
  locationLng?: number | null;
  onlinePlatform: string;
  sampleVideoUrl?: string;
  minMonthlyFee: number;
  onlineMonthlyFee?: number | null;
  offlineMonthlyFee?: number | null;
  currency: string;
  verified: boolean;
  featured?: boolean;
  phone?: string;
  approvalStatus?: TeacherApprovalStatus;
  isPubliclyVisible?: boolean;
  rejectionReason?: string | null;
  submittedForReviewAt?: unknown;
  reviewedAt?: unknown;
  averageRating?: number;
  ratingsCount?: number;
  ratingsSum?: number;
  listingStatus: ListingStatus;
  commissionSuspended?: boolean;
  reviewNote?: string;
  totalActiveOfferings?: number;
  updatedAt?: unknown;
}

export interface PublicOffering {
  id: string;
  teacherId: string;
  teacherName: string;
  teacherPublished: boolean;
  subject: string;
  gradeLevel: string;
  title: string;
  description?: string;
  deliveryMode: DeliveryMode;
  billingCycle: BillingCycle;
  price: number;
  onlinePrice?: number | null;
  offlinePrice?: number | null;
  currency: string;
  seatsTotal: number;
  seatsTaken: number;
  isOpenForEnrollment: boolean;
  scheduleSummary: string;
  locationLabel: string;
  linkedGroupName: string;
  requiresPaymentProof?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EnrollmentRequest {
  id: string;
  requestId: string;
  studentUid: string;
  studentEmail?: string;
  studentName: string;
  studentPhone: string;
  guardianPhone?: string;
  gradeLevel: string;
  teacherId: string;
  teacherName: string;
  offeringId: string;
  offeringTitle: string;
  subject: string;
  linkedGroupName: string;
  deliveryMode: DeliveryMode;
  billingCycle: BillingCycle;
  teacherPrice: number;
  platformFee: number;
  totalAmount: number;
  teacherNetAmount: number;
  feeMode: FeeMode;
  currency: string;
  paymentMethod: PaymentMethod;
  paymentRef?: string;
  paymentProvider: string;
  paymentStatus: string;
  commissionStatus: CommissionStatus;
  /** One more group for a student the teacher already has: no price, no commission. */
  forExistingStudent?: boolean;
  status: EnrollmentStatus;
  studentNote?: string;
  teacherReply?: string;
  createdStudentId?: string | null;
  createdJoinCode?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const EGYPT_GOVERNORATES = [
  'القاهرة',
  'الجيزة',
  'الإسكندرية',
  'القليوبية',
  'الدقهلية',
  'الشرقية',
  'الغربية',
  'المنوفية',
  'البحيرة',
  'كفر الشيخ',
  'دمياط',
  'بورسعيد',
  'الإسماعيلية',
  'السويس',
  'الفيوم',
  'بني سويف',
  'المنيا',
  'أسيوط',
  'سوهاج',
  'قنا',
  'الأقصر',
  'أسوان',
  'البحر الأحمر',
  'مطروح',
  'الوادي الجديد',
  'شمال سيناء',
  'جنوب سيناء',
] as const;

export const GRADE_LEVELS = [
  'أولى إعدادي',
  'تانية إعدادي',
  'تالتة إعدادي',
  'أولى ثانوي',
  'تانية ثانوي',
  'تالتة ثانوي',
] as const;

export const BILLING_CYCLE_LABEL: Record<BillingCycle, string> = {
  MONTHLY: 'شهري',
  TERM: 'ترم كامل',
  PER_SESSION: 'بالحصة',
  COURSE: 'كورس كامل',
};

export const DELIVERY_MODE_LABEL: Record<DeliveryMode, string> = {
  ONLINE: 'أونلاين',
  OFFLINE: 'حضوري (سنتر)',
  HYBRID: 'أونلاين وحضوري',
};

export const ENROLLMENT_STATUS_LABEL: Record<EnrollmentStatus, { text: string; cls: string }> = {
  PENDING: { text: 'قيد المراجعة', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  AWAITING_PAYMENT: { text: 'بانتظار الدفع', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300' },
  APPROVED: { text: 'مقبول', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  REJECTED: { text: 'مرفوض', cls: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300' },
  CANCELLED: { text: 'ملغي', cls: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300' },
};

export const LISTING_STATUS_LABEL: Record<ListingStatus, { text: string; cls: string }> = {
  DRAFT: { text: 'مسودة', cls: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200' },
  PENDING_REVIEW: { text: 'بانتظار موافقة الإدارة', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  PUBLISHED: { text: 'منشور في الدليل', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  HIDDEN: { text: 'مخفي', cls: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300' },
  REJECTED: { text: 'مرفوض — يحتاج تعديل', cls: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300' },
};

export type PayoutMethod = 'INSTAPAY' | 'WALLET' | 'BANK_TRANSFER';
export type PayoutStatus = 'PENDING' | 'PAID' | 'REJECTED';

export interface PayoutRequest {
  id: string;
  payoutId: string;
  teacherId: string;
  teacherName: string;
  amount: number;
  currency: string;
  method: PayoutMethod;
  destination: string;
  note?: string;
  status: PayoutStatus;
  transferRef?: string;
  adminNote?: string;
  createdAt?: unknown;
  processedAt?: unknown;
}

export const PAYOUT_METHOD_LABEL: Record<PayoutMethod, string> = {
  INSTAPAY: 'InstaPay',
  WALLET: 'محفظة إلكترونية',
  BANK_TRANSFER: 'تحويل بنكي',
};

export const PAYOUT_STATUS_LABEL: Record<PayoutStatus, { text: string; cls: string }> = {
  PENDING: { text: 'قيد المراجعة', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  PAID: { text: 'تم التحويل', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  REJECTED: { text: 'مرفوض', cls: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300' },
};
````

### `web-student/src/types/models.ts`

````ts
export interface Student {
  id: string;
  teacherId: string;
  teacherName: string;
  subject?: string;
  fullName: string;
  normalizedFullName?: string;
  gradeLevel: string;
  groupName: string;
  phone?: string | null;
  guardianPhone?: string | null;
  monthlyFee: number;
  currency: string;
  joinCode: string;
  guardianCode?: string;
  status: 'ACTIVE' | 'INACTIVE';
  notes?: string | null;
  encrypted?: boolean;
  studentUid?: string | null;
  guardianUid?: string | null;
  isDeleted?: boolean;
  deletedAt?: unknown;
}

/** A charge is paid in full or not at all. */
export type SubscriptionStatus = 'PAID' | 'UNPAID';
export type PaymentMethod = 'CASH' | 'WALLET' | 'TRANSFER';

export interface Subscription {
  id: string;
  teacherId: string;
  studentId: string;
  studentName: string;
  groupName: string;
  monthKey: string;
  amount: number;
  paidAmount: number;
  currency: string;
  status: SubscriptionStatus;
  paymentMethod?: PaymentMethod;
  paidDateLabel?: string | null;
  notes?: string | null;
  studentUid?: string | null;
  guardianUid?: string | null;
  isDeleted?: boolean;
  deletedAt?: unknown;
}

export type SecurityLogSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type SecurityLogPortal = 'teacher' | 'admin' | 'student_portal';

export type SecurityLogEventType =
  | 'LOGIN_FAILED'
  | 'LOGIN_RATE_LIMITED'
  | 'UNAUTHORIZED_ADMIN_ACCESS'
  | 'ROLE_PORTAL_MISMATCH'
  | 'PRIVILEGE_ESCALATION_ATTEMPT'
  | 'PERMISSION_DENIED'
  | 'PLAN_QUOTA_BLOCKED'
  | 'ASSISTANT_ACTIVATION_FAILED'
  | 'PORTAL_LOOKUP_FAILED'
  | 'SUSPICIOUS_ROUTE'
  | 'OPERATION_FAILED';
````

## B. Teacher app data layer (Firestore reads/writes and calls)

### `web-teacher/src/hooks/useAuthPortal.ts`

````ts
import { signOutHere } from '../lib/deviceSession';
import { useEffect, useRef, useState } from 'react';
import { normalizeEgyptPhone } from '../lib/marketplaceApi';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, PORTAL } from '../lib/firebase';
import { STARTER_FEATURES } from '../lib/firestoreApi';
import { logFirestoreFailure, logSecurityEvent } from '../lib/securityLog';
import { generateCode } from '../lib/utils';
import type { StaffAccess, UserProfile } from '../types/models';
import { teacherOrigin } from '../lib/hosts';
import { refreshVerifiedState } from '../lib/emailVerificationApi';
import { requestVerificationEmail } from '../lib/authEmail';
import { authErrorMessage } from '../lib/authErrors';
import { googleErrorMessage, linkWaitingGoogle, signInWithGoogle } from '../lib/googleSignIn';
import { claimReferralCode } from '../lib/referralsApi';

export interface TeacherSignupInput {
  fullName: string;
  subject: string;
  educationalStage: string;
  phone: string;
  email: string;
  password: string;
  /** Invite code captured from the sign-up link; claimed once the account is complete. */
  referralCode?: string | null;
}

/** What the sign-up form saves (in /pending_teacher_signups/{uid}) while the teacher confirms the email address. */
interface ParkedTeacherSignup {
  displayName: string;
  email?: string;
  subject: string;
  educationalStage?: string;
  phone?: string;
  referralCode?: string;
}

/** The "check your inbox" screen shown until the teacher's email address is confirmed. */
export interface VerifyGateState {
  email: string;
  /** True when the message was sent a moment ago (a new sign-up), false when the teacher came back later. */
  justSent: boolean;
}

/** A new Google account: the workspace needs a few details Google does not have. */
export interface GoogleSetupState {
  name: string;
  email: string;
}
export type GoogleSetupInput = Pick<TeacherSignupInput, 'fullName' | 'subject' | 'educationalStage' | 'phone' | 'referralCode'>;

type ResumeOutcome = 'none' | 'gate' | 'finished';

export interface AuthPortalState {
  initializing: boolean;
  loading: boolean;
  user: User | null;
  profile: UserProfile | null;
  staffAccess: StaffAccess | null;
  blockedReason: string | null;
  authError: string | null;
  verifyGate: VerifyGateState | null;
  googleSetup: GoogleSetupState | null;
  signInGoogle: () => Promise<void>;
  /** Creates the workspace of a new Google account. */
  finishGoogleSetup: (input: GoogleSetupInput) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerTeacher: (input: TeacherSignupInput) => Promise<void>;
  /** Re-checks the address; once confirmed the account is completed. Resolves true when the gate can close. */
  checkVerification: (manual?: boolean) => Promise<boolean>;
  /** Signs out of an unconfirmed sign-up, keeping the account so it can be resumed. */
  cancelVerification: () => Promise<void>;
  logout: () => Promise<void>;
}

const OWNER_ON_TEACHER_PORTAL =
  'حساب مالك المنصة لا يدخل من بوابة المدرسين.';
const NOT_OWNER_ON_ADMIN_PORTAL = 'هذه اللوحة مخصصة لمالك المنصة فقط.';
const INCOMPLETE_ACCOUNT_MESSAGE =
  'حسابك غير مكتمل. اختر تبويب "إنشاء حساب جديد" وأدخل نفس البريد وكلمة المرور لاستكمال إنشاء مساحة العمل.';

function describeSetupError(err: unknown): string {
  const code = (err as { code?: string })?.code;
  if (code === 'permission-denied') {
    return 'تعذر إنشاء مساحة العمل (رفض الصلاحية). تأكد من تفعيل بريدك الإلكتروني ثم أعد المحاولة، أو تواصل مع الدعم.';
  }
  if (code === 'unavailable' || code === 'auth/network-request-failed') {
    return 'تعذر الاتصال بالخادم. تأكد من الإنترنت وحاول مرة أخرى.';
  }
  return `تعذر استكمال إنشاء الحساب. حاول مرة أخرى.${code ? ` (${code})` : ''}`;
}

/**
 * Writes /users + /teacher_workspaces for a teacher whose email address is confirmed, drops the parked form,
 * then claims the invite code. The Firestore rules refuse this batch for an unconfirmed address.
 */
async function finishTeacherSetup(fbUser: User, parked: ParkedTeacherSignup): Promise<void> {
  const uid = fbUser.uid;
  const displayName = parked.displayName.trim();
  const subject = parked.subject.trim();
  const educationalStage = (parked.educationalStage ?? '').trim();
  const phone = normalizeEgyptPhone(parked.phone) || (parked.phone ?? '').trim();
  const normalizedEmail = (fbUser.email || parked.email || '').trim().toLowerCase();
  await updateProfile(fbUser, { displayName }).catch(() => undefined);

  // No plans: a free, unlimited workspace with every feature that never expires.
  // The platform earns a commission per enrolled student instead.
  const workspaceCode = generateCode('TCH');
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid), {
    userId: uid,
    displayName,
    email: normalizedEmail,
    accountMode: 'TEACHER',
    webPortalAllowed: true,
    subject,
    educationalStage,
    phone,
    workspaceCode,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'teacher_workspaces', workspaceCode), {
    createdByUid: uid,
    ownerUid: uid,
    teacherName: displayName,
    subject,
    educationalStage,
    teacherPhone: phone,
    workspaceCode,
    status: 'ACTIVE',
    planId: 'free',
    planName: 'مجاني',
    planMaxStudents: null,
    planMaxAssistants: null,
    planFeatures: STARTER_FEATURES,
    subscriptionStatus: 'active',
    studentsCount: 0,
    assistantsCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.delete(doc(db, 'pending_teacher_signups', uid));
  await batch.commit();

  if (parked.referralCode) {
    claimReferralCode(parked.referralCode).catch(() => {
      /* best effort: an invite code must never block a new account */
    });
  }
}

export function useAuthPortal(): AuthPortalState {
  const [initializing, setInitializing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [staffAccess, setStaffAccess] = useState<StaffAccess | null>(null);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [verifyGate, setVerifyGate] = useState<VerifyGateState | null>(null);
  const [googleSetup, setGoogleSetup] = useState<GoogleSetupState | null>(null);
  // While self-signup is writing /users + /teacher_workspaces the profile doc legitimately does not exist yet.
  const registeringRef = useRef(false);
  // After a failed attempt to finish the account the background re-checks stop, so a persistent failure cannot loop.
  const finishFailedRef = useRef(false);
  // Set while "change email" removes the unconfirmed sign-up, so a background check cannot mistake that for a broken account.
  const cancellingRef = useRef(false);

  /**
   * A teacher who signed up but has not finished (email not confirmed yet, or setup interrupted) picks up here:
   * 'gate' = waiting for the address to be confirmed, 'finished' = the workspace was created, 'none' = nothing parked.
   */
  const resumeParkedSignup = async (fbUser: User, justSent = false): Promise<ResumeOutcome> => {
    let parked: ParkedTeacherSignup | null = null;
    try {
      const snap = await getDoc(doc(db, 'pending_teacher_signups', fbUser.uid));
      parked = snap.exists() ? (snap.data() as ParkedTeacherSignup) : null;
    } catch {
      return 'none';
    }
    if (!parked) return 'none';

    const email = parked.email || fbUser.email || '';
    const verified = await refreshVerifiedState(fbUser).catch(() => false);
    if (cancellingRef.current) return 'none';
    if (!verified) {
      setVerifyGate((prev) => prev ?? { email, justSent });
      setLoading(false);
      return 'gate';
    }

    setVerifyGate(null);
    setLoading(true);
    try {
      await finishTeacherSetup(fbUser, parked);
      finishFailedRef.current = false;
      return 'finished';
    } catch (err) {
      finishFailedRef.current = true;
      setAuthError(describeSetupError(err));
      setVerifyGate({ email, justSent: false });
      setLoading(false);
      return 'gate';
    }
  };

  useEffect(() => {
    let unsubUserDoc: (() => void) | null = null;
    let unsubStaffDoc: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      unsubUserDoc?.();
      unsubStaffDoc?.();
      unsubUserDoc = null;
      unsubStaffDoc = null;

      if (!firebaseUser) {
        setGoogleSetup(null);
        setUser(null);
        setProfile(null);
        setStaffAccess(null);
        setLoading(false);
        setInitializing(false);
        return;
      }

      setUser(firebaseUser);
      setLoading(true);

      // Single-doc real-time listener on /users/{uid} (allowed by spec)
      unsubUserDoc = onSnapshot(
        doc(db, 'users', firebaseUser.uid),
        async (snap) => {
          if (!snap.exists()) {
            if (registeringRef.current || cancellingRef.current) return;

            if (PORTAL !== 'admin') {
              // A teacher who signed up but has not confirmed the email (or whose setup was interrupted) continues here.
              registeringRef.current = true;
              let outcome: ResumeOutcome = 'none';
              try {
                outcome = await resumeParkedSignup(firebaseUser);
              } finally {
                registeringRef.current = false;
              }
              if (outcome !== 'none') {
                setInitializing(false);
                return;
              }
              // signed up with Google: confirmed already, so no email. Only the details of the workspace are missing.
              if (firebaseUser.emailVerified && firebaseUser.providerData.some((p) => p.providerId === 'google.com')) {
                setProfile(null);
                setGoogleSetup({ name: firebaseUser.displayName ?? '', email: firebaseUser.email ?? '' });
                setLoading(false);
                setInitializing(false);
                return;
              }
            }

            setProfile(null);
            setBlockedReason(PORTAL === 'admin' ? NOT_OWNER_ON_ADMIN_PORTAL : INCOMPLETE_ACCOUNT_MESSAGE);
            await signOut(auth);
            setLoading(false);
            setInitializing(false);
            return;
          }

          const data = snap.data() as UserProfile;

          // Keep the two web apps strictly separate by role.
          const isOwner = data.accountMode === 'PLATFORM_OWNER' || data.accountMode === 'ADMIN_STAFF';
          if (PORTAL === 'admin' ? !isOwner : isOwner) {
            await logSecurityEvent({
              eventType: 'ROLE_PORTAL_MISMATCH',
              severity: 'MEDIUM',
              actorEmail: firebaseUser.email ?? null,
              actorName: data.displayName,
              actorRole: data.accountMode,
              targetResource: PORTAL === 'admin' ? 'web-admin' : 'web-teacher',
              action: 'محاولة دخول مالك المنصة لبوابة المدرسين',
              details: `تم حظر دخول الحساب (${firebaseUser.email || firebaseUser.uid}) لأن دوره ${data.accountMode} غير مخصص لهذه البوابة`,
            });
            setBlockedReason(PORTAL === 'admin' ? NOT_OWNER_ON_ADMIN_PORTAL : OWNER_ON_TEACHER_PORTAL);
            setProfile(null);
            await signOut(auth);
            setLoading(false);
            setInitializing(false);
            return;
          }
          const isBlockedRole =
            data.accountMode === 'STUDENT' ||
            data.accountMode === 'GUARDIAN' ||
            data.webPortalAllowed === false;

          if (isBlockedRole) {
            await logSecurityEvent({
              eventType: 'ROLE_PORTAL_MISMATCH',
              severity: 'HIGH',
              actorEmail: firebaseUser.email ?? null,
              actorName: data.displayName,
              actorRole: data.accountMode,
              targetResource: 'web-teacher',
              action: 'محاولة دخول حساب غير مصرح لبوابة المدرسين',
              details: `تم منع دخول حساب (${data.accountMode}) إلى بوابة المدرس (${firebaseUser.email || firebaseUser.uid})`,
            });
            setBlockedReason(
              data.accountMode === 'STUDENT'
                ? 'حسابات الطلاب تدخل من بوابة الطالب (/portal) بكود الطالب ورقم الهاتف، وليس من هنا.'
                : 'حسابات أولياء الأمور تدخل من بوابة الطالب (/portal) بكود الطالب ورقم الهاتف، وليس من هنا.'
            );
            setProfile(null);
            await signOut(auth);
            setLoading(false);
            setInitializing(false);
            return;
          }

          setBlockedReason(null);
          setVerifyGate(null);
          setGoogleSetup(null);
          setProfile(data);

          // Record web portal session verification in /web_portal_sessions/{uid}
          setDoc(
            doc(db, 'web_portal_sessions', firebaseUser.uid),
            {
              uid: firebaseUser.uid,
              email: firebaseUser.email || '',
              accountMode: data.accountMode,
              lastVerifiedAt: serverTimestamp(),
            },
            { merge: true }
          ).catch(() => {});

          if (data.accountMode === 'ASSISTANT') {
            unsubStaffDoc?.();
            unsubStaffDoc = onSnapshot(
              doc(db, 'staff_access', firebaseUser.uid),
              (staffSnap) => {
                if (staffSnap.exists()) {
                  setStaffAccess({
                    ...(staffSnap.data() as StaffAccess),
                    assistantUid: staffSnap.id,
                  });
                } else {
                  setStaffAccess(null);
                }
                setLoading(false);
                setInitializing(false);
              },
              () => {
                setStaffAccess(null);
                setLoading(false);
                setInitializing(false);
              }
            );
          } else {
            setStaffAccess(null);
            setLoading(false);
            setInitializing(false);
          }
        },
        (err) => {
          logFirestoreFailure(err, { action: 'قراءة ملف المستخدم', targetResource: 'users' });
          setAuthError('تعذر تحميل بيانات الحساب. حاول مرة أخرى لاحقاً.');
          // sign out so the next "login" click re-triggers onAuthStateChanged instead of staying silently signed in
          void signOut(auth);
          setLoading(false);
          setInitializing(false);
        }
      );
    });

    return () => {
      unsubAuth();
      unsubUserDoc?.();
      unsubStaffDoc?.();
    };
  }, []);

  const signInWithEmail = async (email: string, password: string) => {
    setAuthError(null);
    setBlockedReason(null);
    setLoading(true);
    try {
      await linkWaitingGoogle((await signInWithEmailAndPassword(auth, email.trim(), password)).user);
    } catch (err) {
      setLoading(false);
      const code = (err as { code?: string })?.code;
      if (code === 'auth/too-many-requests') {
        void logSecurityEvent({
          eventType: 'LOGIN_RATE_LIMITED',
          severity: 'HIGH',
          actorEmail: email.trim(),
          targetResource: 'auth',
          action: 'تجاوز حد محاولات تسجيل الدخول',
          details: `تم حظر تسجيل الدخول مؤقتاً لكثرة المحاولات الفاشلة (${email.trim()})`,
          errorCode: code,
        });
        setAuthError(authErrorMessage(err));
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found' ||
        code === 'auth/invalid-email'
      ) {
        void logSecurityEvent({
          eventType: 'LOGIN_FAILED',
          severity: 'MEDIUM',
          actorEmail: email.trim(),
          targetResource: 'auth',
          action: 'محاولة تسجيل دخول فاشلة',
          details: `فشل تسجيل الدخول بالبريد (${email.trim()})`,
          errorCode: code,
        });
        setAuthError(authErrorMessage(err));
      } else {
        void logSecurityEvent({
          eventType: 'LOGIN_FAILED',
          severity: 'MEDIUM',
          actorEmail: email.trim(),
          targetResource: 'auth',
          action: 'خطأ أثناء تسجيل الدخول',
          details: err instanceof Error ? err.message : 'تعذر تسجيل الدخول',
          errorCode: code ?? null,
        });
        setAuthError(authErrorMessage(err, 'تعذر تسجيل الدخول. راجع البيانات وجرّب تاني.'));
      }
    }
  };

  /**
   * Public Teacher Self-Signup: creates the Auth user and emails a verification link. The profile (/users/{uid}) and the
   * free workspace (/teacher_workspaces/{code}) are created once the address is confirmed (see finishTeacherSetup).
   */
  const registerTeacher = async (input: TeacherSignupInput) => {
    setAuthError(null);
    setBlockedReason(null);
    setLoading(true);
    registeringRef.current = true;
    try {
      let cred;
      try {
        cred = await createUserWithEmailAndPassword(auth, input.email.trim(), input.password);
      } catch (e) {
        if ((e as { code?: string })?.code !== 'auth/email-already-in-use') throw e;
        // Orphan account (Auth user exists but setup never finished): resume with the same password.
        cred = await signInWithEmailAndPassword(auth, input.email.trim(), input.password);
        const existing = await getDoc(doc(db, 'users', cred.user.uid));
        if (existing.exists()) {
          registeringRef.current = false;
          setLoading(false);
          return; // already a complete account: the auth listener signs the user in
        }
      }
      const fbUser = cred.user;
      const displayName = input.fullName.trim();
      const normalizedEmail = input.email.trim().toLowerCase();
      await updateProfile(fbUser, { displayName }).catch(() => undefined);

      // The form is parked until the address is confirmed: the Firestore rules only let a teacher with a confirmed
      // email create the profile and the workspace, so nobody can open a workspace on an address they do not own.
      const parked: ParkedTeacherSignup = {
        displayName,
        email: normalizedEmail,
        subject: input.subject.trim(),
        educationalStage: input.educationalStage.trim(),
        phone: input.phone.trim(),
        ...(input.referralCode ? { referralCode: input.referralCode } : {}),
      };
      await setDoc(doc(db, 'pending_teacher_signups', fbUser.uid), {
        userId: fbUser.uid,
        ...parked,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // An account that was confirmed on an earlier attempt goes straight through.
      const alreadyConfirmed = await refreshVerifiedState(fbUser).catch(() => false);
      if (alreadyConfirmed) {
        await finishTeacherSetup(fbUser, parked);
        return;
      }

      const sent = await requestVerificationEmail('teacher');
      if (!sent.ok) setAuthError(sent.message);
      setVerifyGate({ email: normalizedEmail, justSent: sent.ok });
      setLoading(false);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'permission-denied') {
        await logSecurityEvent({
          eventType: 'PRIVILEGE_ESCALATION_ATTEMPT',
          severity: 'CRITICAL',
          actorEmail: input.email.trim(),
          actorName: input.fullName.trim(),
          targetResource: 'teacher_workspaces',
          action: 'رفض صلاحية أثناء إنشاء حساب مدرس',
          details: `محاولة إنشاء مساحة عمل مدرس مرفوضة من قواعد الحماية (${input.email.trim()})`,
          errorCode: 'permission-denied',
        });
      } else if (
        code !== 'auth/email-already-in-use' &&
        code !== 'auth/invalid-credential' &&
        code !== 'auth/wrong-password'
      ) {
        await logSecurityEvent({
          eventType: 'OPERATION_FAILED',
          severity: 'MEDIUM',
          actorEmail: input.email.trim(),
          targetResource: 'teacher_workspaces',
          action: 'فشل إنشاء حساب مدرس جديد',
          details: err instanceof Error ? err.message : 'تعذر إنشاء الحساب',
          errorCode: code ?? null,
        });
      }
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setAuthError('هذا البريد مسجّل بالفعل بكلمة مرور مختلفة. سجّل الدخول أو دوس «نسيت الباسورد».');
      } else if (code === 'unavailable') {
        setAuthError('تعذر الاتصال بالخادم. تأكد من الإنترنت وحاول مرة أخرى.');
      } else if (code === 'permission-denied') {
        setAuthError('تعذر إنشاء مساحة العمل (رفض الصلاحية). تواصل مع الدعم.');
      } else if (!code && err instanceof Error && /[\u0600-\u06FF]/.test(err.message)) {
        // Deliberate, user-facing Arabic errors thrown above (e.g. the Starter plan is unavailable).
        setAuthError(err.message);
      } else {
        setAuthError(authErrorMessage(err, `تعذر إنشاء الحساب. راجع البيانات وجرّب تاني.${code ? ` (${code})` : ''}`));
      }
      if (auth.currentUser) await signOut(auth).catch(() => undefined);
      setLoading(false);
    } finally {
      registeringRef.current = false;
    }
  };

  /** Google sends no email: the address is confirmed already. The listener above opens the workspace or asks for the missing details. */
  const signInGoogle = async () => {
    setAuthError(null);
    setBlockedReason(null);
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(googleErrorMessage(err));
      setLoading(false);
    }
  };

  const finishGoogleSetup = async (input: GoogleSetupInput) => {
    const fbUser = auth.currentUser;
    if (!fbUser) return;
    setAuthError(null);
    setLoading(true);
    registeringRef.current = true;
    try {
      await finishTeacherSetup(fbUser, {
        displayName: input.fullName,
        subject: input.subject,
        educationalStage: input.educationalStage,
        phone: input.phone,
        ...(input.referralCode ? { referralCode: input.referralCode } : {}),
      });
      setGoogleSetup(null);
    } catch (err) {
      setAuthError(describeSetupError(err));
      setLoading(false);
    } finally {
      registeringRef.current = false;
    }
  };

  /**
   * Called by the "check your inbox" screen: on the button (manual) and quietly in the background.
   * Resolves true once the account is complete (or already was), false while the address is still unconfirmed.
   */
  const checkVerification = async (manual = true): Promise<boolean> => {
    const fbUser = auth.currentUser;
    if (!fbUser || registeringRef.current || cancellingRef.current) return false;
    if (!manual && finishFailedRef.current) return false;
    if (manual) {
      finishFailedRef.current = false;
      setAuthError(null);
    }

    registeringRef.current = true;
    try {
      const outcome = await resumeParkedSignup(fbUser);
      if (cancellingRef.current) return false;
      if (outcome !== 'none') return outcome === 'finished';

      // The parked form is gone: either the account was completed from another tab (the listener shows it) or it must be redone.
      const done = await getDoc(doc(db, 'users', fbUser.uid)).catch(() => null);
      if (done?.exists()) return true;
      if (cancellingRef.current) return false;
      setVerifyGate(null);
      setBlockedReason(INCOMPLETE_ACCOUNT_MESSAGE);
      await signOut(auth).catch(() => undefined);
      setLoading(false);
      return true;
    } finally {
      registeringRef.current = false;
    }
  };

  /**
   * "Back": leaves the check-your-inbox screen. The unconfirmed account is kept, so signing in later with the same
   * password returns here (deleting it made that sign-in fail as "wrong email or password").
   */
  const cancelVerification = async (): Promise<void> => {
    cancellingRef.current = true;
    registeringRef.current = true;
    try {
      setVerifyGate(null);
      setGoogleSetup(null);
      setAuthError(null);
      setBlockedReason(null);
      finishFailedRef.current = false;
      await signOut(auth).catch(() => undefined);
    } finally {
      cancellingRef.current = false;
      registeringRef.current = false;
      setLoading(false);
    }
  };

  const logout = async () => {
    await signOutHere();
  };

  return {
    initializing,
    loading,
    user,
    profile,
    staffAccess,
    blockedReason,
    authError,
    verifyGate,
    googleSetup,
    signInGoogle,
    finishGoogleSetup,
    signInWithEmail,
    registerTeacher,
    checkVerification,
    cancelVerification,
    logout,
  };
}
````

### `web-teacher/src/lib/firestoreApi.ts`

````ts
import { dropStalePortalCards, patchPortalCard, publishPortalCard, removePortalCards } from './portalApi';
import { attendanceDocId, attendanceSlot, inGroup, NO_GROUP, withGroups, type GroupRow } from './groups';
import { toCharge } from './enrollmentApi';
import { guardianUidsOf } from './utils';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  deleteUser,
  inMemoryPersistence,
  initializeAuth,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import type { QueryConstraint } from 'firebase/firestore';
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getCountFromServer,
  getAggregateFromServer,
  getDoc,
  getDocs,
  getDocsFromCache,
  increment,
  initializeFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  sum,
  updateDoc,
  deleteDoc,
  where,
  writeBatch,
  Timestamp,
  type DocumentSnapshot,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions, storage, firebaseConfig, FIRESTORE_DATABASE_ID, attachAppCheck } from './firebase';
import { getDownloadURL, ref as storageRef } from 'firebase/storage';
import { compressImage } from './imageCompressor';
import { sanitizeFileName, validateSafePdf } from './fileSecurity';
import { uploadToWorkspace } from './staffUpload';
import { addDailyUsage } from './dailyLimits';
import { logFirestoreFailure, withAudit } from './securityLog';
import { trackWorkspaceReads } from './telemetryTracker';
import {
  decryptIfEncrypted,
  encryptOrPlain,
  generateWorkspaceKeyBase64,
  importWorkspaceKey,
  isMasked,
} from './crypto';
import { generateCode, normalizeArabicName, todayDateKey } from './utils';
import type {
  AssistantInviteCode,
  AttendanceSessionDoc,
  AttendanceStatus,
  ClassSchedule,
  ExamResult,
  GroupAnnouncement,
  PaymentMethod,
  PlanFeatures,
  StaffAccess,
  Student,
  StudyMaterial,
  Subscription,
  SupportTicket,
  TeacherExpense,
  TeacherWorkspace,
  WorkspaceBranding,
  WorkspaceSummary,
  AttendanceSessionEntry,
} from '../types/models';
import { teacherOrigin } from './hosts';
import { WEAK_PASSWORD, isWeakPasswordCode } from './passwordRule';

/** Without a connection the device answers an unknown list with "empty". That is a failure to load, not an empty list. */
const getDocsOnline: typeof getDocs = async (q) => {
  const snap = await getDocs(q);
  if (snap.empty && snap.metadata.fromCache) throw new Error('offline: the list is not on this device');
  return snap;
};

export async function getOrCreateWorkspaceCryptoKey(teacherId: string): Promise<CryptoKey | null> {
  const keyRef = doc(db, 'workspace_keys', teacherId);
  const snap = await getDoc(keyRef);
  if (snap.exists()) {
    const keyMaterial = snap.data().keyMaterial as string | undefined;
    if (keyMaterial) return importWorkspaceKey(keyMaterial);
  }
  const newKeyB64 = await generateWorkspaceKeyBase64();
  await setDoc(keyRef, {
    teacherId,
    keyMaterial: newKeyB64,
    algorithm: 'AES-256-GCM',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return importWorkspaceKey(newKeyB64);
}

async function findTeacherWorkspaceDoc(teacherId: string): Promise<{
  workspaceCode: string;
  studentsCount: number;
  assistantsCount: number;
  planId: string | null;
} | null> {
  const snap = await getDocs(
    query(collection(db, 'teacher_workspaces'), where('ownerUid', '==', teacherId), limit(1))
  );
  if (snap.empty) return null;
  const d = snap.docs[0];
  const data = d.data();
  return {
    workspaceCode: d.id,
    planId: typeof data.planId === 'string' ? data.planId : null,
    studentsCount:
      typeof data.studentsCount === 'number' && data.studentsCount >= 0 ? data.studentsCount : 0,
    assistantsCount:
      typeof data.assistantsCount === 'number' && data.assistantsCount >= 0
        ? data.assistantsCount
        : 0,
  };
}

type WorkspaceRef = { workspaceCode: string; planId: string | null };
const workspaceRefCache = new Map<string, { at: number; ws: WorkspaceRef }>();

/** The workspace's code and plan, without its counters: read once in five minutes, not once per student or grade. */
async function workspaceRef(teacherId: string): Promise<WorkspaceRef | null> {
  const hit = workspaceRefCache.get(teacherId);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.ws;
  const ws = await findTeacherWorkspaceDoc(teacherId);
  if (!ws) return null;
  workspaceRefCache.set(teacherId, { at: Date.now(), ws: { workspaceCode: ws.workspaceCode, planId: ws.planId } });
  return ws;
}
const workspacePlanId = async (teacherId: string) => (await workspaceRef(teacherId))?.planId ?? null;

export async function fetchWorkspaceSummary(teacherId: string): Promise<WorkspaceSummary | null> {
  const snap = await getDoc(doc(db, 'workspace_summaries', teacherId));
  if (!snap.exists()) return null;
  return snap.data() as WorkspaceSummary;
}

/** Students of a workspace, excluding soft-deleted ones (older docs have no isDeleted field). */
export async function countActiveStudents(teacherId: string): Promise<number> {
  const mine = where('teacherId', '==', teacherId);
  const gone = where('isDeleted', '==', true);
  const stopped = where('status', '==', 'INACTIVE');
  // a deleted record is stopped too, so the last count puts back what the other two take away twice
  const [all, deleted, inactive, both] = await Promise.all(
    [[mine], [mine, gone], [mine, stopped], [mine, gone, stopped]].map((w) => getCountFromServer(query(collection(db, 'students'), ...w)))
  );
  return Math.max(0, all.data().count - deleted.data().count - inactive.data().count + both.data().count);
}

export async function fetchWorkspaceAggregates(teacherId: string, monthKey: string) {
  const [activeCount, aggSnap] = await Promise.all([
    countActiveStudents(teacherId),
    getAggregateFromServer(
      query(
        collection(db, 'subscriptions'),
        where('teacherId', '==', teacherId),
        where('monthKey', '==', monthKey)
      ),
      { totalPaid: sum('paidAmount') }
    ),
  ]);
  return {
    totalStudentsCount: activeCount,
    monthlyCollectedSum: Number(aggSnap.data().totalPaid || 0),
  };
}

export async function fetchStudentsPage(
  teacherId: string,
  cryptoKey: CryptoKey | null,
  lastDoc: DocumentSnapshot | null = null,
  pageSize = 25
): Promise<{ students: Student[]; lastVisible: DocumentSnapshot | null; hasMore: boolean }> {
  const baseQ = lastDoc
    ? query(
        collection(db, 'students'),
        where('teacherId', '==', teacherId),
        orderBy('fullName'),
        startAfter(lastDoc),
        limit(pageSize)
      )
    : query(
        collection(db, 'students'),
        where('teacherId', '==', teacherId),
        orderBy('fullName'),
        limit(pageSize)
      );

  const snap = await getDocs(baseQ);
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  const students = await toStudents(snap.docs, cryptoKey);
  const lastVisible = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
  return { students, lastVisible, hasMore: snap.docs.length === pageSize };
}

async function toStudents(docs: DocumentSnapshot[], cryptoKey: CryptoKey | null): Promise<Student[]> {
  return (
    await Promise.all(
      docs.map(async (d) => {
        const data = d.data() as Omit<Student, 'id'>;
        if (data.isDeleted === true) return null;
        const [phone, guardianPhone, notes] = await Promise.all([
          decryptIfEncrypted(data.phone, cryptoKey),
          decryptIfEncrypted(data.guardianPhone, cryptoKey),
          decryptIfEncrypted(data.notes, cryptoKey),
        ]);
        return {
          ...(await withGroups(data)),
          id: d.id,
          phone,
          guardianPhone,
          notes,
        } as Student;
      })
    )
  ).filter((s): s is Student => s !== null);
}

/**
 * The student of this workspace that belongs to a given student account (v2 QR cards). The same account can be
 * a student of several teachers, so the lookup is always scoped to one workspace. Phones stay encrypted, which
 * attendance does not use.
 */
export async function fetchStudentByUid(teacherId: string, studentUid: string): Promise<Student | null> {
  const snap = await getDocs(
    query(
      collection(db, 'students'),
      where('teacherId', '==', teacherId),
      where('studentUid', '==', studentUid),
      limit(5)
    )
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  const live = snap.docs.find((d) => d.data().isDeleted !== true);
  return live ? ({ ...(await withGroups(live.data() as Omit<Student, 'id'>)), id: live.id } as Student) : null;
}

/** One record by its id, so a single change does not download the whole roster again. */
export async function fetchStudentById(teacherId: string, studentId: string, cryptoKey: CryptoKey | null): Promise<Student | null> {
  const snap = await getDoc(doc(db, 'students', studentId));
  trackWorkspaceReads(teacherId, 1);
  const data = snap.data() as Omit<Student, 'id'> | undefined;
  if (!data || data.teacherId !== teacherId || data.isDeleted === true) return null;
  return {
    ...(await withGroups(data)),
    id: snap.id,
    phone: await decryptIfEncrypted(data.phone, cryptoKey),
    guardianPhone: await decryptIfEncrypted(data.guardianPhone, cryptoKey),
    notes: await decryptIfEncrypted(data.notes, cryptoKey),
  } as Student;
}

/** Every active student, for actions that must not stop at the first page. */
export async function fetchAllStudents(teacherId: string, cryptoKey: CryptoKey | null, onPart?: (soFar: Student[]) => void): Promise<Student[]> {
  const all: Student[] = [];
  let last: DocumentSnapshot | null = null;
  let answered = false;
  if (onPart) {
    // what this device already keeps, shown until the server answers; it costs no reads
    void getDocsFromCache(query(collection(db, 'students'), where('teacherId', '==', teacherId), orderBy('fullName'), limit(500)))
      .then((snap) => toStudents(snap.docs, cryptoKey))
      .then((kept) => { if (!answered && kept.length) onPart(kept); })
      .catch(() => undefined);
  }
  for (;;) {
    const page = await fetchStudentsPage(teacherId, cryptoKey, last, last ? 200 : FIRST_PART);
    answered = true;
    all.push(...page.students);
    if (!page.hasMore) return all;
    onPart?.([...all]);
    last = page.lastVisible;
  }
}
/** A small first page, so a sheet can be worked on while the rest is on its way. */
const FIRST_PART = 40;

/** The names of a workspace's groups, one read per group; the roster itself is never downloaded. */
export async function fetchStudentGroupNames(teacherId: string): Promise<string[]> {
  const snap = await getDocs(query(collection(db, 'groups'), where('teacherId', '==', teacherId), limit(200)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  const active = snap.docs.filter((d) => d.data().status === 'ACTIVE').map((d) => String(d.data().name));
  const known = snap.docs.map((d) => String(d.data().name));
  // an assistant who cannot read students still gets the groups that have their own record
  const older = await olderGroupNames(teacherId, known).catch(() => []);
  return [...active, ...older];
}

/**
 * Groups of students saved before groups had their own records. The names between two known ones are looked up directly,
 * about one read each. Every student write now records its groups, so once nothing is missing this device stops looking.
 */
async function olderGroupNames(teacherId: string, known: string[]): Promise<string[]> {
  const doneKey = `nx-groups-complete:${teacherId}`;
  try {
    if (localStorage.getItem(doneKey)) return [];
  } catch {
    // no storage: look again
  }
  const students = collection(db, 'students');
  const mine = where('teacherId', '==', teacherId);
  const find = async (...range: QueryConstraint[]) => {
    const snap = await getDocs(query(students, mine, ...range));
    trackWorkspaceReads(teacherId, Math.max(1, snap.size));
    return snap;
  };
  const found: string[] = [];
  const names = Array.from(new Set(known)).sort((a, b) => (a < b ? -1 : 1));
  await Promise.all(
    ['', ...names].map(async (from, i) => {
      const until = names[i];
      for (let after = from; found.length < 200; ) {
        const snap = await find(where('groupName', '>', after), ...(until ? [where('groupName', '<', until)] : []), orderBy('groupName'), limit(1));
        if (snap.empty) return;
        const name = String(snap.docs[0].data().groupName);
        after = name;
        if (name === NO_GROUP) continue;
        const live = (d: DocumentSnapshot) => d.data()?.isDeleted !== true;
        if (!live(snap.docs[0])) {
          const some = await find(where('groupName', '==', name), limit(10));
          if (some.size < 10 && !some.docs.some(live)) continue;
        }
        found.push(name);
      }
    })
  );
  if (!found.length) {
    try {
      localStorage.setItem(doneKey, '1');
    } catch {
      // looked up again next time
    }
  }
  return found;
}

/** The students of one group only, so filtering by a group does not download the whole roster. */
export async function fetchStudentsByGroup(
  teacherId: string,
  groupName: string,
  cryptoKey: CryptoKey | null
): Promise<Student[]> {
  const mine = where('teacherId', '==', teacherId);
  let snap = await getDocs(query(collection(db, 'students'), mine, where('groupNames', 'array-contains', groupName)));
  // records saved before groups had their own list
  if (snap.empty) snap = await getDocs(query(collection(db, 'students'), mine, where('groupName', '==', groupName)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  const students = await Promise.all(
    snap.docs.map(async (d) => {
      const data = d.data() as Omit<Student, 'id'>;
      if (data.isDeleted === true) return null;
      return {
        ...(await withGroups(data)),
        id: d.id,
        phone: await decryptIfEncrypted(data.phone, cryptoKey),
        guardianPhone: await decryptIfEncrypted(data.guardianPhone, cryptoKey),
        notes: await decryptIfEncrypted(data.notes, cryptoKey),
      } as Student;
    })
  );
  return students
    .filter((s): s is Student => s !== null)
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ar'));
}

export async function searchStudentsPrefix(
  teacherId: string,
  prefix: string,
  cryptoKey: CryptoKey | null
): Promise<Student[]> {
  const clean = prefix.trim();
  if (clean.length < 2) return [];
  const byPrefix = (field: 'fullName' | 'normalizedFullName', value: string) =>
    getDocs(
      query(
        collection(db, 'students'),
        where('teacherId', '==', teacherId),
        orderBy(field),
        where(field, '>=', value),
        where(field, '<=', `${value}\uf8ff`),
        limit(25)
      )
    );
  const [exact, folded] = await Promise.all([
    byPrefix('fullName', clean),
    // needs its own composite index; fall back to the exact match until it is deployed
    byPrefix('normalizedFullName', normalizeArabicName(clean)).catch(() => null),
  ]);
  const docs = new Map([...exact.docs, ...(folded?.docs ?? [])].map((d) => [d.id, d]));
  return (
    await Promise.all(
      [...docs.values()].map(async (d) => {
        const data = d.data() as Omit<Student, 'id'>;
        if (data.isDeleted === true) return null;
        return {
          ...(await withGroups(data)),
          id: d.id,
          phone: await decryptIfEncrypted(data.phone, cryptoKey),
          guardianPhone: await decryptIfEncrypted(data.guardianPhone, cryptoKey),
          notes: await decryptIfEncrypted(data.notes, cryptoKey),
        } as Student;
      })
    )
  ).filter((s): s is Student => s !== null);
}

export async function createOrUpdateStudent(params: {
  teacherId: string;
  teacherName: string;
  subject?: string;
  cryptoKey: CryptoKey | null;
  existing?: Student | null;
  fullName: string;
  gradeLevel: string;
  groupName: string;
  phone?: string;
  guardianPhone?: string;
  monthlyFee: number;
  notes?: string;
  nextGroupsCount?: number;
  /** Called once a NEW student is saved (with the generated codes), after the portal card is published. */
  onCreated?: (student: Student) => void;
}): Promise<boolean> {
  const {
    teacherId,
    teacherName,
    subject = 'المادة الدراسية',
    cryptoKey,
    existing,
    fullName,
    gradeLevel,
    groupName,
    phone,
    guardianPhone,
    monthlyFee,
    notes,
    nextGroupsCount,
    onCreated,
  } = params;

  // A value that never opened on this device stays exactly as it is stored, unless a new one was typed over it.
  const locked = (next: string | undefined, prev: string | null | undefined) => isMasked(prev) && (!next?.trim() || isMasked(next));
  const keepPhone = locked(phone, existing?.phone);
  const keepGuardianPhone = locked(guardianPhone, existing?.guardianPhone);
  const keepNotes = locked(notes, existing?.notes);

  // Dirty check on edit: skip write when nothing actually changed
  if (existing) {
    const unchanged =
      fullName.trim() === existing.fullName &&
      gradeLevel.trim() === existing.gradeLevel &&
      groupName.trim() === existing.groupName &&
      (keepPhone || (phone?.trim() || '') === (existing.phone || '')) &&
      (keepGuardianPhone || (guardianPhone?.trim() || '') === (existing.guardianPhone || '')) &&
      (keepNotes || (notes?.trim() || '') === (existing.notes || ''));
    if (unchanged) return false;
  }

  const needsEncryption = Boolean((!keepPhone && phone?.trim()) || (!keepGuardianPhone && guardianPhone?.trim()) || (!keepNotes && notes?.trim()));
  const effectiveKey =
    cryptoKey ??
    (needsEncryption ? await getOrCreateWorkspaceCryptoKey(teacherId).catch(() => null) : null);

  const [encPhone, encGuardianPhone, encNotes] = await Promise.all([
    keepPhone ? null : encryptOrPlain(phone, effectiveKey),
    keepGuardianPhone ? null : encryptOrPlain(guardianPhone, effectiveKey),
    keepNotes ? null : encryptOrPlain(notes, effectiveKey),
  ]);

  const normalized = normalizeArabicName(fullName);
  const ws = existing ? null : await workspaceRef(teacherId);
  const batch = writeBatch(db);
  let createdStudent: Student | null = null;

  if (existing) {
    const ref = doc(db, 'students', existing.id);
    batch.update(ref, {
      fullName: fullName.trim(),
      normalizedFullName: normalized,
      gradeLevel: gradeLevel.trim(),
      groupName: groupName.trim(),
      ...(keepPhone ? {} : { phone: encPhone }),
      ...(keepGuardianPhone ? {} : { guardianPhone: encGuardianPhone }),
      ...(keepNotes ? {} : { notes: encNotes }),
      ...(effectiveKey ? { encrypted: true } : {}),
      updatedAt: serverTimestamp(),
    }); // the fee is not here: setMonthlyFee() is the only way to change it
    batch.set(
      doc(db, 'workspace_summaries', teacherId),
      {
        teacherId,
        writesCount: increment(2),
        ...(typeof nextGroupsCount === 'number' ? { groupsCount: nextGroupsCount } : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } else {
    const stuRef = doc(collection(db, 'students'));
    const joinCode = generateCode('STU');
    const guardianCode = generateCode('PAR');

    await addDailyUsage(batch, { teacherId, planId: ws?.planId, kind: 'students', id: stuRef.id });

    batch.set(stuRef, {
      teacherId,
      teacherName,
      subject,
      fullName: fullName.trim(),
      normalizedFullName: normalized,
      gradeLevel: gradeLevel.trim(),
      groupName: groupName.trim(),
      phone: encPhone,
      guardianPhone: encGuardianPhone,
      monthlyFee,
      currency: 'ج.م',
      joinCode,
      guardianCode,
      status: 'ACTIVE',
      notes: encNotes,
      encrypted: Boolean(effectiveKey),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // NOTE: firestore.rules only accept these exact keys on invite codes (non-PII, no claimedByUid on create).
    batch.set(doc(db, 'student_codes', joinCode), {
      studentId: stuRef.id,
      teacherId,
      teacherName,
      subject,
      groupName: groupName.trim(),
      gradeLevel: gradeLevel.trim(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'guardian_codes', guardianCode), {
      studentId: stuRef.id,
      teacherId,
      teacherName,
      groupName: groupName.trim(),
      gradeLevel: gradeLevel.trim(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(
      doc(db, 'workspace_summaries', teacherId),
      {
        teacherId,
        activeStudentsCount: increment(1),
        totalExpectedMonthlyFee: increment(monthlyFee),
        writesCount: increment(5),
        storageBytes: increment(1800),
        ...(typeof nextGroupsCount === 'number' ? { groupsCount: nextGroupsCount } : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    if (ws) {
      batch.update(doc(db, 'teacher_workspaces', ws.workspaceCode), {
        studentsCount: increment(1),
        lastCounterEventId: stuRef.id,
        updatedAt: serverTimestamp(),
      });
    }

    createdStudent = await withGroups({
      id: stuRef.id,
      teacherId,
      teacherName,
      subject,
      fullName: fullName.trim(),
      gradeLevel: gradeLevel.trim(),
      groupName: groupName.trim(),
      phone: phone?.trim() || null,
      guardianPhone: guardianPhone?.trim() || null,
      monthlyFee,
      currency: 'ج.م',
      joinCode,
      guardianCode,
      status: 'ACTIVE' as const,
    });
  }

  await withAudit(
    {
      action: existing ? 'تعديل بيانات طالب' : 'إضافة طالب جديد',
      targetResource: 'students',
      extraDetails: `الطالب: ${fullName.trim()}`,
    },
    () => batch.commit()
  );

  // Keep the student/parent portal card in sync (best-effort, never blocks the save)
  if (existing) {
    await dropStalePortalCards(existing, { joinCode: existing.joinCode, guardianCode: existing.guardianCode, phone, guardianPhone });
    await patchPortalCard(
      { joinCode: existing.joinCode, guardianCode: existing.guardianCode, phone, guardianPhone },
      {
        studentName: fullName.trim(),
        groupName: groupName.trim(),
        gradeLevel: gradeLevel.trim(),
        monthlyFee,
        teacherName,
        subject,
      }
    );
  } else if (createdStudent && (createdStudent.phone || createdStudent.guardianPhone)) {
    await publishPortalCard(createdStudent).catch(() => undefined);
  }
  if (!existing && createdStudent) onCreated?.(createdStudent);
  return true;
}

/** Goes through the server, which records who deleted the student (functions/enrollment.js removeStudent). */
export async function deleteStudentRecord(student: Student): Promise<void> {
  await withAudit(
    {
      action: 'حذف / أرشفة سجل طالب',
      targetResource: 'students',
      extraDetails: `الطالب: ${student.fullName}`,
    },
    () => httpsCallable(functions, 'removeStudent')({ studentId: student.id })
  );
  await removePortalCards(student);
}

export async function fetchAttendanceSession(
  teacherId: string,
  dateKey: string
): Promise<AttendanceSessionDoc> {
  const snap = await getDoc(doc(db, 'attendance_sessions', `${teacherId}_${dateKey}`));
  if (!snap.exists()) {
    return { teacherId, dateKey, entries: {} };
  }
  const data = snap.data();
  return {
    teacherId,
    dateKey,
    entries: (data.entries as AttendanceSessionDoc['entries']) || {},
  };
}

/** What the sheet said before the last correction, shown next to the student. The full trace is in the activity log. */
function correctionOf(prev: AttendanceSessionEntry | undefined, next: AttendanceStatus, now: Date) {
  if (!prev) return {};
  if (prev.status !== next) return { prevStatus: prev.status, correctedAtMillis: now.getTime() };
  return prev.prevStatus ? { prevStatus: prev.prevStatus, correctedAtMillis: prev.correctedAtMillis ?? null } : {};
}

export async function recordAttendanceEntry(params: {
  teacherId: string;
  /** The record, with the `groupId` / `groupName` of the class being recorded. */
  student: Student & { groupId?: string | null };
  dateKey: string;
  status: AttendanceStatus;
  recordedByUid: string;
  recordedByRole: 'TEACHER' | 'ASSISTANT' | 'PLATFORM_OWNER';
  recordedViaQr?: boolean;
  isCheckOut?: boolean;
  existingSession: AttendanceSessionDoc;
}): Promise<boolean> {
  const {
    teacherId,
    student,
    dateKey,
    status,
    recordedByUid,
    recordedByRole,
    recordedViaQr = false,
    isCheckOut = false,
    existingSession,
  } = params;

  const now = new Date();
  // a sheet filled in later has no real arrival time
  const live = dateKey === todayDateKey();
  const timeLabel = now.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
  const { key: entryKey, groupId, entry: prevEntry } = attendanceSlot(existingSession, student);

  // Dirty check: skip redundant write if status already matches and not checking out
  if (!isCheckOut && prevEntry && prevEntry.status === status) {
    return false;
  }

  const nextEntry = {
    studentId: student.id,
    studentName: student.fullName,
    ...(groupId ? { groupId } : {}),
    groupName: student.groupName,
    status: isCheckOut ? prevEntry?.status || 'PRESENT' : status,
    checkInMillis: prevEntry?.checkInMillis ?? (live && (status === 'PRESENT' || status === 'LATE') ? now.getTime() : null),
    checkOutMillis: isCheckOut ? now.getTime() : prevEntry?.checkOutMillis ?? null,
    checkInTime: prevEntry?.checkInTime ?? (live && (status === 'PRESENT' || status === 'LATE') ? timeLabel : null),
    checkOutTime: isCheckOut ? timeLabel : prevEntry?.checkOutTime ?? null,
    recordedViaQr: recordedViaQr || prevEntry?.recordedViaQr || false,
    recordedByUid,
    recordedByRole,
    ...correctionOf(prevEntry, isCheckOut ? prevEntry?.status || 'PRESENT' : status, now),
  };

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'attendance_sessions', `${teacherId}_${dateKey}`),
    {
      teacherId,
      dateKey,
      entries: {
        [entryKey]: nextEntry,
      },
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // Per-student attendance doc for linked student/guardian apps.
  // firestore.rules: on CREATE `recordedBy` + `createdAt` are required; on UPDATE they must not change.
  const attRef = doc(db, 'attendance', attendanceDocId(student.id, dateKey, groupId));
  let attExists = Boolean(prevEntry);
  if (!prevEntry) {
    try {
      attExists = (await getDoc(attRef)).exists();
    } catch {
      /* treat as new */
    }
  }
  if (!attExists || !prevEntry) {
    await addDailyUsage(batch, {
      teacherId,
      planId: await workspacePlanId(teacherId),
      kind: 'attendance',
      id: entryKey,
      dateKey,
    });
  }
  batch.set(
    attRef,
    {
      teacherId,
      studentId: student.id,
      studentName: student.fullName,
      ...(groupId ? { groupId } : {}),
      groupName: student.groupName,
      dateKey,
      status: nextEntry.status,
      checkInTime: nextEntry.checkInTime,
      checkOutTime: nextEntry.checkOutTime,
      studentUid: student.studentUid || null,
      guardianUid: student.guardianUid || null,
      updatedAt: serverTimestamp(),
      ...(attExists
        ? {}
        : {
            recordedBy: recordedByRole === 'ASSISTANT' ? 'ASSISTANT' : 'TEACHER',
            createdAt: serverTimestamp(),
          }),
    },
    { merge: true }
  );

  // Telemetry only written by Teacher (QR-only assistants cannot write workspace_summaries).
  if (recordedByRole === 'TEACHER') {
    batch.set(
      doc(db, 'workspace_summaries', teacherId),
      {
        teacherId,
        writesCount: increment(2),
        ...(attExists ? {} : { storageBytes: increment(600) }),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  await withAudit(
    {
      action: 'تسجيل حضور / غياب طالب',
      targetResource: 'attendance_sessions',
      actorRole: recordedByRole,
      extraDetails: `الطالب: ${student.fullName} — التاريخ: ${dateKey}`,
    },
    () => batch.commit()
  );

  await patchPortalCard(student, {
    [`attendance.${dateKey}${groupId ? `_${groupId}` : ''}`]: {
      group: student.groupName,
      status: nextEntry.status,
      checkIn: nextEntry.checkInTime ?? null,
      checkOut: nextEntry.checkOutTime ?? null,
    },
  });
  return true;
}

/** Bulk attendance in writeBatch chunks: skips unchanged rows, bundles session + student docs + telemetry. */
export async function recordBulkAttendanceBatch(params: {
  teacherId: string;
  students: GroupRow[];
  dateKey: string;
  status: AttendanceStatus;
  recordedByUid: string;
  recordedByRole: 'TEACHER' | 'ASSISTANT' | 'PLATFORM_OWNER';
  existingSession: AttendanceSessionDoc;
}): Promise<{ updated: number; skipped: number; failed: number; error?: unknown }> {
  const { teacherId, students, dateKey, status, recordedByUid, recordedByRole, existingSession } = params;
  const slots = new Map(students.map((s) => [s.rowKey, attendanceSlot(existingSession, s)]));
  const slotOf = (s: GroupRow) => slots.get(s.rowKey)!;
  const targets = students.filter((s) => slotOf(s).entry?.status !== status);
  if (targets.length === 0) return { updated: 0, skipped: students.length, failed: 0 };

  const now = new Date();
  // a sheet filled in later has no real arrival time
  const live = dateKey === todayDateKey();
  const timeLabel = now.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
  const entriesPatch: Record<string, Record<string, unknown>> = {};
  let newStorageBytes = 0;

  targets.forEach((stu) => {
    const { key, groupId, entry: prevEntry } = slotOf(stu);
    if (!prevEntry) newStorageBytes += 600;
    entriesPatch[key] = {
      studentId: stu.id,
      studentName: stu.fullName,
      ...(groupId ? { groupId } : {}),
      groupName: stu.groupName,
      status,
      checkInMillis: prevEntry?.checkInMillis ?? (live && (status === 'PRESENT' || status === 'LATE') ? now.getTime() : null),
      checkOutMillis: prevEntry?.checkOutMillis ?? null,
      checkInTime: prevEntry?.checkInTime ?? (live && (status === 'PRESENT' || status === 'LATE') ? timeLabel : null),
      checkOutTime: prevEntry?.checkOutTime ?? null,
      recordedViaQr: prevEntry?.recordedViaQr || false,
      recordedByUid,
      recordedByRole,
      ...correctionOf(prevEntry, status, now),
    };
  });

  // Security rules read each student doc, and one batch allows only 20 such reads.
  const CHUNK = 10;
  const planId = await workspacePlanId(teacherId);
  // All or nothing for the trial quota: check the whole class before the first chunk is saved.
  const unrecorded = targets.filter((s) => !slotOf(s).entry).map((s) => slotOf(s).key);
  await addDailyUsage(writeBatch(db), { teacherId, planId, kind: 'attendance', id: unrecorded, dateKey });
  let saved = 0;
  let error: unknown;
  for (let i = 0; i < targets.length; i += CHUNK) {
    const slice = targets.slice(i, i + CHUNK);
    try {
      const batch = writeBatch(db);
      await addDailyUsage(batch, {
        teacherId,
        planId,
        kind: 'attendance',
        id: slice.filter((stu) => !slotOf(stu).entry).map((stu) => slotOf(stu).key),
        dateKey,
      });
      batch.set(
        doc(db, 'attendance_sessions', `${teacherId}_${dateKey}`),
        {
          teacherId,
          dateKey,
          entries: Object.fromEntries(slice.map((stu) => [slotOf(stu).key, entriesPatch[slotOf(stu).key]])),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      if (i === 0) {
        if (recordedByRole === 'TEACHER') {
          batch.set(
            doc(db, 'workspace_summaries', teacherId),
            {
              teacherId,
              writesCount: increment(targets.length + 1),
              ...(newStorageBytes > 0 ? { storageBytes: increment(newStorageBytes) } : {}),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
      }
      slice.forEach((stu) => {
        const { key, groupId, entry: prevEntry } = slotOf(stu);
        const next = entriesPatch[key];
        batch.set(
          doc(db, 'attendance', attendanceDocId(stu.id, dateKey, groupId)),
          {
            teacherId,
            studentId: stu.id,
            studentName: stu.fullName,
            ...(groupId ? { groupId } : {}),
            groupName: stu.groupName,
            dateKey,
            status,
            checkInTime: next.checkInTime,
            checkOutTime: next.checkOutTime,
            studentUid: stu.studentUid || null,
            guardianUid: stu.guardianUid || null,
            updatedAt: serverTimestamp(),
            ...(prevEntry
              ? {}
              : {
                  recordedBy: recordedByRole === 'ASSISTANT' ? 'ASSISTANT' : 'TEACHER',
                  createdAt: serverTimestamp(),
                }),
          },
          { merge: true }
        );
      });
      await withAudit(
        {
          action: 'تسجيل حضور جماعي',
          targetResource: 'attendance_sessions',
          actorRole: recordedByRole,
          extraDetails: `${slice.length} طالب — التاريخ: ${dateKey}`,
        },
        () => batch.commit()
      );
      saved += slice.length;
    } catch (e) {
      // what was saved stays saved; the caller says how many are left, and pressing again continues from there
      error = e;
      break;
    }
  }

  void Promise.allSettled(
    targets.slice(0, Math.min(50, saved)).map((stu) => {
      const { key, groupId } = slotOf(stu);
      const next = entriesPatch[key];
      return patchPortalCard(stu, {
        [`attendance.${dateKey}${groupId ? `_${groupId}` : ''}`]: {
          group: stu.groupName,
          status,
          checkIn: (next.checkInTime as string | null) ?? null,
          checkOut: (next.checkOutTime as string | null) ?? null,
        },
      });
    })
  );

  return { updated: saved, skipped: students.length - targets.length, failed: targets.length - saved, error };
}

export async function fetchMonthSubscriptionsPage(
  teacherId: string,
  monthKey: string,
  lastDoc: DocumentSnapshot | null = null,
  pageSize = 25
): Promise<{ items: Subscription[]; lastVisible: DocumentSnapshot | null; hasMore: boolean }> {
  const makeQ = (withOrder: boolean) => {
    const parts = [
      where('teacherId', '==', teacherId),
      where('monthKey', '==', monthKey),
      ...(withOrder ? [orderBy('studentName')] : []),
      ...(withOrder && lastDoc ? [startAfter(lastDoc)] : []),
      limit(pageSize),
    ];
    return query(collection(db, 'subscriptions'), ...parts);
  };
  const snap = await getDocs(makeQ(true)).catch(() => getDocs(makeQ(false)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs.map((d) => toCharge(d.id, d.data())),
    lastVisible: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function fetchMonthSubscriptions(
  teacherId: string,
  monthKey: string
): Promise<Subscription[]> {
  const q = query(
    collection(db, 'subscriptions'),
    where('teacherId', '==', teacherId),
    where('monthKey', '==', monthKey)
  );
  const snap = await getDocs(q);
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => toCharge(d.id, d.data()));
}

export async function fetchAnnouncementsPage(
  teacherId: string,
  lastDoc: DocumentSnapshot | null = null,
  pageSize = 25
): Promise<{ items: GroupAnnouncement[]; lastVisible: DocumentSnapshot | null; hasMore: boolean }> {
  const makeQ = (withOrder: boolean) =>
    query(
      collection(db, 'group_announcements'),
      where('teacherId', '==', teacherId),
      ...(withOrder ? [orderBy('createdAt', 'desc')] : []),
      ...(withOrder && lastDoc ? [startAfter(lastDoc)] : []),
      limit(pageSize)
    );
  const snap = await getDocsOnline(makeQ(true)).catch(() => getDocsOnline(makeQ(false)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GroupAnnouncement, 'id'>) })),
    lastVisible: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function sendGroupAnnouncement(params: {
  teacherId: string;
  senderUid: string;
  senderName: string;
  senderRole: 'TEACHER' | 'ASSISTANT' | 'PLATFORM_OWNER';
  groupName: string;
  title: string;
  body: string;
  /** The whole roster when it is already cached, otherwise null. */
  roster: Student[] | null;
}): Promise<void> {
  const { teacherId, senderUid, senderName, senderRole, groupName, title, body, roster } = params;
  // Recipients must be complete: the cached roster, or else only the targeted group (the whole roster for 'الكل').
  const everyone =
    roster ??
    (groupName === 'الكل'
      ? await fetchAllStudents(teacherId, null)
      : await fetchStudentsByGroup(teacherId, groupName, null));
  const targetStudents = everyone.filter((s) => s.status !== 'INACTIVE' && (groupName === 'الكل' || inGroup(s, groupName)));
  const recipientSet = new Set<string>();
  targetStudents.forEach((s) => {
    if (s.studentUid) recipientSet.add(s.studentUid);
    guardianUidsOf(s).forEach((uid) => recipientSet.add(uid));
  });

  const batch = writeBatch(db);
  batch.set(doc(collection(db, 'group_announcements')), {
    teacherId,
    senderUid,
    senderName,
    senderRole,
    groupName,
    title: title.trim(),
    body: body.trim(),
    // the rules refuse a longer list; delivery goes by group on the server and does not read it
    recipientUids: Array.from(recipientSet).slice(0, 500),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (senderRole === 'TEACHER') {
    batch.set(
      doc(db, 'workspace_summaries', teacherId),
      { teacherId, writesCount: increment(1), storageBytes: increment(500), updatedAt: serverTimestamp() },
      { merge: true }
    );
  }

  await withAudit(
    {
      action: 'إرسال إشعار / رسالة جماعية',
      targetResource: 'group_announcements',
      actorRole: senderRole,
      extraDetails: `المجموعة: ${groupName}`,
    },
    () => batch.commit()
  );
}

export async function fetchAssistantsAndInvites(teacherId: string): Promise<{
  staff: StaffAccess[];
  invites: AssistantInviteCode[];
}> {
  const [staffSnap, invitesSnap] = await Promise.all([
    getDocsOnline(query(collection(db, 'staff_access'), where('teacherId', '==', teacherId), limit(50))),
    getDocsOnline(query(collection(db, 'assistant_codes'), where('teacherId', '==', teacherId), limit(50))),
  ]);
  return {
    staff: staffSnap.docs.map((d) => ({
      ...(d.data() as StaffAccess),
      assistantUid: d.id,
    })),
    invites: invitesSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<AssistantInviteCode, 'id'>),
    })),
  };
}

export async function createAssistantInvite(params: {
  teacherId: string;
  teacherName: string;
  assistantName: string;
  assistantPhone?: string;
  canScanQr: boolean;
  canManageStudents: boolean;
  canManageSubscriptions: boolean;
  canSendGroupMessages: boolean;
  canManageExams?: boolean;
  canManageLessons?: boolean;
  canManageRequests?: boolean;
  canReviewPayments?: boolean;
}): Promise<string> {
  const assistantCode = generateCode('AST');
  const ws = await findTeacherWorkspaceDoc(params.teacherId);
  const batch = writeBatch(db);
  batch.set(doc(db, 'assistant_codes', assistantCode), {
    teacherId: params.teacherId,
    teacherName: params.teacherName,
    assistantName: params.assistantName.trim(),
    assistantPhone: params.assistantPhone?.trim() || null,
    assistantCode,
    canScanQr: params.canScanQr,
    canManageStudents: params.canManageStudents,
    canManageSubscriptions: params.canManageSubscriptions,
    canSendGroupMessages: params.canSendGroupMessages,
    canManageExams: Boolean(params.canManageExams),
    canManageLessons: Boolean(params.canManageLessons),
    canManageRequests: Boolean(params.canManageRequests),
    canReviewPayments: Boolean(params.canReviewPayments),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (ws) {
    batch.update(doc(db, 'teacher_workspaces', ws.workspaceCode), {
      assistantsCount: increment(1),
      lastCounterEventId: assistantCode,
      updatedAt: serverTimestamp(),
    });
  }
  await withAudit(
    {
      action: 'إنشاء كود دعوة مساعد',
      targetResource: 'assistant_codes',
      extraDetails: `المساعد: ${params.assistantName.trim()}`,
    },
    () => batch.commit()
  );
  return assistantCode;
}

export async function createAssistantAccount(params: {
  teacherId: string;
  teacherName: string;
  assistantUsername: string;
  assistantEmail: string;
  tempPassword: string;
  assistantPhone?: string;
  canScanQr: boolean;
  canManageStudents: boolean;
  canManageSubscriptions: boolean;
  canSendGroupMessages: boolean;
  canManageExams?: boolean;
  canManageLessons?: boolean;
  canManageRequests?: boolean;
  canReviewPayments?: boolean;
}): Promise<{ assistantUid: string; assistantCode: string; email: string; username: string }> {
  const username = params.assistantUsername.trim();
  const email = params.assistantEmail.trim().toLowerCase();
  const phone = params.assistantPhone?.trim() || null;

  if (!username) throw new Error('يرجى إدخال اسم المستخدم للمساعد.');
  if (!email) throw new Error('يرجى إدخال البريد الإلكتروني للمساعد.');
  if (params.tempPassword.length < 10) {
    throw new Error('كلمة المرور المؤقتة يجب أن تكون 10 أحرف على الأقل.');
  }

  const assistantCode = await createAssistantInvite({
    teacherId: params.teacherId,
    teacherName: params.teacherName,
    assistantName: username,
    assistantPhone: phone ?? undefined,
    canScanQr: params.canScanQr,
    canManageStudents: params.canManageStudents,
    canManageSubscriptions: params.canManageSubscriptions,
    canSendGroupMessages: params.canSendGroupMessages,
    canManageExams: Boolean(params.canManageExams),
    canManageLessons: Boolean(params.canManageLessons),
    canManageRequests: Boolean(params.canManageRequests),
    canReviewPayments: Boolean(params.canReviewPayments),
  });

  const secondaryApp = initializeApp(
    firebaseConfig,
    `assistant-prov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );
  attachAppCheck(secondaryApp);
  const secondaryAuth = initializeAuth(secondaryApp, { persistence: inMemoryPersistence });
  const secondaryDb = initializeFirestore(secondaryApp, {}, FIRESTORE_DATABASE_ID);
  if (import.meta.env.VITE_USE_EMULATORS === 'true') {
    connectAuthEmulator(secondaryAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(secondaryDb, '127.0.0.1', Number(import.meta.env.VITE_FIRESTORE_EMULATOR_PORT || 8086));
  }

  let createdUser: User | null = null;
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, params.tempPassword);
    createdUser = cred.user;
    const uid = cred.user.uid;
    await updateProfile(cred.user, { displayName: username }).catch(() => undefined);

    const staffPayload: Record<string, unknown> = {
      assistantUid: uid,
      teacherId: params.teacherId,
      teacherName: params.teacherName,
      assistantName: username,
      assistantUsername: username,
      assistantEmail: email,
      assistantCode,
      active: true,
      canScanQr: params.canScanQr,
      canManageStudents: params.canManageStudents,
      canManageSubscriptions: params.canManageSubscriptions,
      canSendGroupMessages: params.canSendGroupMessages,
      canManageExams: Boolean(params.canManageExams),
      canManageLessons: Boolean(params.canManageLessons),
      canManageRequests: Boolean(params.canManageRequests),
    canReviewPayments: Boolean(params.canReviewPayments),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (phone) staffPayload.assistantPhone = phone;

    const userPayload: Record<string, unknown> = {
      userId: uid,
      displayName: username,
      username,
      accountMode: 'ASSISTANT',
      webPortalAllowed: true,
      mustChangePassword: true,
      assignedTeacherId: params.teacherId,
      assignedTeacherName: params.teacherName,
      assistantCode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (phone) userPayload.phone = phone;

    const batch = writeBatch(secondaryDb);
    batch.update(doc(secondaryDb, 'assistant_codes', assistantCode), {
      claimedByUid: uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(secondaryDb, 'staff_access', uid), staffPayload);
    batch.set(doc(secondaryDb, 'users', uid), userPayload);
    await batch.commit();

    // Assistant welcome/invite emails disabled to conserve Sender Quota; credentials shown in-app.
    return { assistantUid: uid, assistantCode, email, username };
  } catch (err) {
    if (createdUser) {
      await deleteUser(createdUser).catch(() => undefined);
    }
    try {
      const ws = await findTeacherWorkspaceDoc(params.teacherId);
      const rbBatch = writeBatch(db);
      rbBatch.delete(doc(db, 'assistant_codes', assistantCode));
      if (ws && ws.assistantsCount > 0) {
        rbBatch.update(doc(db, 'teacher_workspaces', ws.workspaceCode), {
          assistantsCount: increment(-1),
          lastCounterEventId: assistantCode,
          updatedAt: serverTimestamp(),
        });
      }
      await rbBatch.commit();
    } catch (rollbackErr) {
      await deleteDoc(doc(db, 'assistant_codes', assistantCode)).catch(() => undefined);
      logFirestoreFailure(rollbackErr, {
        action: 'فشل التراجع عن عدّاد المساعدين بعد خطأ في إنشاء الحساب',
        targetResource: 'teacher_workspaces',
        extraDetails: `كود المساعد: ${assistantCode} — قد تكون خانة مساعد محجوزة بدون استخدام`,
      });
    }

    logFirestoreFailure(err, {
      action: 'إنشاء حساب مساعد مباشر',
      targetResource: 'staff_access',
      extraDetails: `البريد: ${email} — اسم المستخدم: ${username}`,
    });

    const code = (err as { code?: string })?.code;
    if (code === 'auth/email-already-in-use') {
      throw new Error('هذا البريد الإلكتروني مسجّل بالفعل. استخدم بريداً آخر للمساعد.');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('يرجى إدخال بريد إلكتروني صحيح.');
    }
    if (isWeakPasswordCode(code)) {
      throw new Error(WEAK_PASSWORD);
    }
    throw err;
  } finally {
    await signOut(secondaryAuth).catch(() => undefined);
    await deleteApp(secondaryApp).catch(() => undefined);
  }
}

export async function updateStaffPermissions(
  assistantUid: string,
  updates: Partial<
    Pick<
      StaffAccess,
      'active' | 'canScanQr' | 'canManageStudents' | 'canManageSubscriptions' | 'canSendGroupMessages' | 'canManageExams' | 'canManageLessons' | 'canManageRequests' | 'canReviewPayments'
    >
  >
): Promise<void> {
  const runUpdate = async () => {
    const staffRef = doc(db, 'staff_access', assistantUid);
    const staffSnap = await getDoc(staffRef);
    if (staffSnap.exists()) {
      const prev = staffSnap.data();
      // Dirty check: skip write when no permission or active state changed
      const changed = (Object.keys(updates) as Array<keyof typeof updates>).some(
        (k) => prev[k] !== updates[k]
      );
      if (!changed) return;

      if (typeof updates.active === 'boolean') {
        const prevActive = Boolean(prev.active);
        const teacherId = prev.teacherId as string;
        if (updates.active !== prevActive) {
          const ws = await findTeacherWorkspaceDoc(teacherId);
          const batch = writeBatch(db);
          batch.update(staffRef, {
            ...updates,
            updatedAt: serverTimestamp(),
          });
          if (ws) {
            if (updates.active === true) {
              batch.update(doc(db, 'teacher_workspaces', ws.workspaceCode), {
                assistantsCount: increment(1),
                lastCounterEventId: assistantUid,
                updatedAt: serverTimestamp(),
              });
            } else if (ws.assistantsCount > 0) {
              batch.update(doc(db, 'teacher_workspaces', ws.workspaceCode), {
                assistantsCount: increment(-1),
                lastCounterEventId: assistantUid,
                updatedAt: serverTimestamp(),
              });
            }
          }
          await batch.commit();
          return;
        }
      }
    }
    await updateDoc(staffRef, {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  };

  await withAudit(
    {
      action: 'تعديل صلاحيات مساعد',
      targetResource: 'staff_access',
      extraDetails: `معرّف المساعد: ${assistantUid}`,
    },
    runUpdate
  );
}

export async function fetchExamsPage(
  teacherId: string,
  lastDoc: DocumentSnapshot | null = null,
  pageSize = 25
): Promise<{ items: ExamResult[]; lastVisible: DocumentSnapshot | null; hasMore: boolean }> {
  const makeQ = (withOrder: boolean) =>
    query(
      collection(db, 'exam_results'),
      where('teacherId', '==', teacherId),
      ...(withOrder ? [orderBy('createdAt', 'desc')] : []),
      ...(withOrder && lastDoc ? [startAfter(lastDoc)] : []),
      limit(pageSize)
    );
  const snap = await getDocsOnline(makeQ(true)).catch(() => getDocsOnline(makeQ(false)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamResult, 'id'>) })),
    lastVisible: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function fetchExams(teacherId: string): Promise<ExamResult[]> {
  return (await fetchExamsPage(teacherId, null, 25)).items;
}

/** Every grade of one day: two equality filters, so no composite index is needed. */
export async function fetchExamsOfDay(teacherId: string, dateKey: string): Promise<ExamResult[]> {
  const snap = await getDocs(query(collection(db, 'exam_results'), where('teacherId', '==', teacherId), where('examDateLabel', '==', dateKey)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamResult, 'id'>) }));
}

export async function createExamResult(params: {
  teacherId: string;
  /** The record, with the `groupId` / `groupName` of the group the exam was given to. */
  student: Student & { groupId?: string | null };
  examTitle: string;
  score: number;
  maxScore: number;
  examDateLabel: string;
  notes?: string;
}): Promise<void> {
  const examRef = doc(collection(db, 'exam_results'));
  const batch = writeBatch(db);
  await addDailyUsage(batch, {
    teacherId: params.teacherId,
    planId: await workspacePlanId(params.teacherId),
    kind: 'exams',
    id: examRef.id,
  });
  batch.set(examRef, {
    teacherId: params.teacherId,
    studentId: params.student.id,
    studentName: params.student.fullName,
    ...(params.student.groupId ? { groupId: params.student.groupId } : {}),
    groupName: params.student.groupName,
    studentUid: params.student.studentUid || null,
    guardianUid: params.student.guardianUid || null,
    examTitle: params.examTitle.trim(),
    score: params.score,
    maxScore: params.maxScore,
    examDateLabel: params.examDateLabel,
    notes: params.notes?.trim() || null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'workspace_summaries', params.teacherId),
    {
      teacherId: params.teacherId,
      examsCount: increment(1),
      writesCount: increment(1),
      storageBytes: increment(800),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await withAudit(
    {
      action: 'تسجيل درجة امتحان',
      targetResource: 'exam_results',
      extraDetails: `الطالب: ${params.student.fullName} — الامتحان: ${params.examTitle.trim()}`,
    },
    () => batch.commit()
  );
  await patchPortalCard(params.student, {
    [`exams.${examRef.id}`]: {
      title: params.examTitle.trim(),
      score: params.score,
      max: params.maxScore,
      date: params.examDateLabel,
    },
  });
}

export async function fetchSchedules(teacherId: string): Promise<ClassSchedule[]> {
  const snap = await getDocsOnline(
    query(collection(db, 'class_schedules'), where('teacherId', '==', teacherId), limit(50))
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClassSchedule, 'id'>) }));
}

export async function createClassSchedule(params: {
  teacherId: string;
  teacherName: string;
  groupName: string;
  dayOfWeek: ClassSchedule['dayOfWeek'];
  startTime: string;
  endTime?: string | null;
  location?: string | null;
  notes?: string | null;
  recipientUids: string[];
}): Promise<string> {
  const ref = doc(collection(db, 'class_schedules'));
  const uids = Array.from(new Set(params.recipientUids.filter((u) => typeof u === 'string' && u.length > 0))).slice(0, 500);
  await setDoc(ref, {
    teacherId: params.teacherId,
    teacherName: params.teacherName.trim().slice(0, 80) || 'المدرس',
    groupName: params.groupName.trim().slice(0, 60),
    dayOfWeek: params.dayOfWeek,
    startTime: params.startTime.trim().slice(0, 20),
    endTime: params.endTime?.trim() ? params.endTime.trim().slice(0, 20) : null,
    location: params.location?.trim() ? params.location.trim().slice(0, 120) : null,
    notes: params.notes?.trim() ? params.notes.trim().slice(0, 400) : null,
    recipientUids: uids,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

/** `recipientUids` is left out when the group did not change. */
export async function updateClassSchedule(
  scheduleId: string,
  params: Pick<ClassSchedule, 'groupName' | 'dayOfWeek' | 'startTime'> & { endTime: string | null; location: string | null; recipientUids?: string[] }
): Promise<void> {
  await updateDoc(doc(db, 'class_schedules', scheduleId), {
    groupName: params.groupName.trim().slice(0, 60),
    dayOfWeek: params.dayOfWeek,
    startTime: params.startTime.trim().slice(0, 20),
    endTime: params.endTime?.trim().slice(0, 20) || null,
    location: params.location?.trim().slice(0, 120) || null,
    ...(params.recipientUids ? { recipientUids: params.recipientUids.slice(0, 500) } : {}),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteClassSchedule(scheduleId: string): Promise<void> {
  await deleteDoc(doc(db, 'class_schedules', scheduleId));
}

export async function fetchStudyMaterials(teacherId: string): Promise<StudyMaterial[]> {
  const snap = await getDocsOnline(
    query(collection(db, 'study_materials'), where('teacherId', '==', teacherId), orderBy('createdAt', 'desc'), limit(50))
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudyMaterial, 'id'>) }));
}

export async function uploadStudyMaterialFile(teacherId: string, file: File): Promise<string> {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const isImage = /^image\/(jpeg|png|webp|gif|heic|heif|bmp|avif)$/.test(file.type);

  if (isPdf) {
    await validateSafePdf(file, 10 * 1024 * 1024, file.name);
    const base = sanitizeFileName(file.name.replace(/\.pdf$/i, ''), 72);
    const safeName = `${base}.pdf`;
    const fileRef = storageRef(storage, `materials/${teacherId}/${Date.now()}_${safeName}`);
    await uploadToWorkspace(fileRef, file, {
      contentType: 'application/pdf',
      contentDisposition: `inline; filename="${safeName}"`,
    });
    return getDownloadURL(fileRef);
  }

  if (isImage) {
    const compressed = await compressImage(file, 'studyMaterial');
    const ext = compressed.mime === 'image/webp' ? 'webp' : 'jpg';
    const base = sanitizeFileName(file.name.replace(/\.[^.]+$/, ''), 72);
    const safeName = `${base}.${ext}`;
    const fileRef = storageRef(storage, `materials/${teacherId}/${Date.now()}_${safeName}`);
    await uploadToWorkspace(fileRef, compressed.blob, {
      contentType: compressed.mime,
      contentDisposition: `inline; filename="${safeName}"`,
    });
    return getDownloadURL(fileRef);
  }

  throw new Error('يُسمح فقط بملفات PDF الآمنة أو صور (PNG / JPG / WEBP).');
}

export async function createStudyMaterial(params: {
  teacherId: string;
  teacherName: string;
  groupName: string;
  materialType: StudyMaterial['materialType'];
  title: string;
  description?: string | null;
  resourceUrl?: string | null;
  dueDateLabel?: string | null;
  recipientUids: string[];
}): Promise<string> {
  const ref = doc(collection(db, 'study_materials'));
  const uids = Array.from(new Set(params.recipientUids.filter((u) => typeof u === 'string' && u.length > 0))).slice(0, 500);
  const rawUrl = params.resourceUrl?.trim() || '';
  const validUrl = rawUrl && /^https:\/\/.+/.test(rawUrl) ? rawUrl.slice(0, 600) : null;
  await setDoc(ref, {
    teacherId: params.teacherId,
    teacherName: params.teacherName.trim().slice(0, 80) || 'المدرس',
    groupName: params.groupName.trim().slice(0, 60),
    materialType: params.materialType,
    title: params.title.trim().slice(0, 120),
    description: params.description?.trim() ? params.description.trim().slice(0, 1000) : null,
    resourceUrl: validUrl,
    dueDateLabel: params.dueDateLabel?.trim() ? params.dueDateLabel.trim().slice(0, 40) : null,
    recipientUids: uids,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

/** `recipientUids` is left out when the group did not change. */
export async function updateStudyMaterial(
  materialId: string,
  params: Pick<StudyMaterial, 'groupName' | 'materialType' | 'title'> & {
    description: string | null;
    resourceUrl: string | null;
    dueDateLabel: string | null;
    recipientUids?: string[];
  }
): Promise<void> {
  await updateDoc(doc(db, 'study_materials', materialId), {
    groupName: params.groupName.trim().slice(0, 60),
    materialType: params.materialType,
    title: params.title.trim().slice(0, 120),
    description: params.description?.trim().slice(0, 1000) || null,
    resourceUrl: params.resourceUrl?.trim().slice(0, 600) || null,
    dueDateLabel: params.dueDateLabel?.trim().slice(0, 40) || null,
    ...(params.recipientUids ? { recipientUids: params.recipientUids.slice(0, 500) } : {}),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteStudyMaterial(materialId: string): Promise<void> {
  await deleteDoc(doc(db, 'study_materials', materialId));
}

export async function fetchTeacherExpensesPage(
  teacherId: string,
  monthKey: string,
  lastDoc: DocumentSnapshot | null = null,
  pageSize = 25
): Promise<{ items: TeacherExpense[]; lastVisible: DocumentSnapshot | null; hasMore: boolean }> {
  const makeQ = (withOrder: boolean) =>
    query(
      collection(db, 'teacher_expenses'),
      where('teacherId', '==', teacherId),
      where('monthKey', '==', monthKey),
      ...(withOrder ? [orderBy('createdAt', 'desc')] : []),
      ...(withOrder && lastDoc ? [startAfter(lastDoc)] : []),
      limit(pageSize)
    );
  const snap = await getDocsOnline(makeQ(true)).catch(() => getDocsOnline(makeQ(false)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<TeacherExpense, 'id'>) }))
      .filter((e) => e.isDeleted !== true),
    lastVisible: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function createTeacherExpense(params: {
  teacherId: string;
  monthKey: string;
  category: TeacherExpense['category'];
  title: string;
  amount: number;
  expenseDateLabel: string;
  notes?: string;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(collection(db, 'teacher_expenses')), {
    teacherId: params.teacherId,
    monthKey: params.monthKey,
    category: params.category,
    title: params.title.trim(),
    amount: params.amount,
    currency: 'ج.م',
    expenseDateLabel: params.expenseDateLabel,
    notes: params.notes?.trim() || null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'workspace_summaries', params.teacherId),
    { teacherId: params.teacherId, writesCount: increment(1), storageBytes: increment(600), updatedAt: serverTimestamp() },
    { merge: true }
  );
  await withAudit(
    {
      action: 'إضافة مصروف للمدرس',
      targetResource: 'teacher_expenses',
      extraDetails: `البند: ${params.title.trim()}`,
    },
    () => batch.commit()
  );
}

export async function deleteTeacherExpense(expenseId: string): Promise<void> {
  await withAudit(
    {
      action: 'حذف / أرشفة مصروف',
      targetResource: 'teacher_expenses',
      extraDetails: `معرّف المصروف: ${expenseId}`,
    },
    () =>
      updateDoc(doc(db, 'teacher_expenses', expenseId), {
        isDeleted: true,
        deletedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
  );
}

// --- PLATFORM OWNER ---

export async function fetchSupportTickets(reporterUid?: string): Promise<SupportTicket[]> {
  const q = reporterUid
    ? query(
        collection(db, 'support_tickets'),
        where('reporterUid', '==', reporterUid),
        limit(50)
      )
    : query(collection(db, 'support_tickets'), limit(50));
  const snap = await getDocsOnline(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportTicket, 'id'>) }));
}

export async function createSupportTicket(params: {
  reporterUid: string;
  reporterName: string;
  reporterEmail: string;
  reporterRole: SupportTicket['reporterRole'];
  affiliatedTeacherId?: string | null;
  affiliatedTeacherName?: string | null;
  whatsappPhone?: string | null;
  phone?: string | null;
  category: SupportTicket['category'];
  subject: string;
  description: string;
}): Promise<void> {
  const isStudent = params.reporterRole === 'STUDENT' || params.reporterRole === 'GUARDIAN';
  await setDoc(doc(collection(db, 'support_tickets')), {
    reporterUid: params.reporterUid,
    reporterName: params.reporterName,
    reporterEmail: params.reporterEmail,
    reporterRole: params.reporterRole,
    senderRole: isStudent ? 'student' : 'teacher',
    senderId: params.reporterUid,
    senderName: params.reporterName,
    whatsappPhone: params.whatsappPhone || params.phone || null,
    phone: params.phone || params.whatsappPhone || null,
    teacherId: params.affiliatedTeacherId || null,
    teacherName: params.affiliatedTeacherName || null,
    affiliatedTeacherId: params.affiliatedTeacherId || null,
    affiliatedTeacherName: params.affiliatedTeacherName || null,
    category: params.category,
    subject: params.subject.trim(),
    description: params.description.trim(),
    status: 'OPEN',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

// --- PLATFORM OWNER: ANALYTICS & BILLING (real data) ---

export function tsToDate(v: unknown): Date | null {
  if (!v) return null;
  if (v instanceof Timestamp) return v.toDate();
  if (v instanceof Date) return v;
  return null;
}

/** Every feature is on for every workspace; this is what a new workspace document is created with. */
export const STARTER_FEATURES: PlanFeatures = {
  whatsappAlerts: true,
  qrAttendance: true,
  nfcAttendance: true,
  examsModule: true,
  financialReports: true,
  multiTeacher: true,
};

// --- WORKSPACE INFO ---

/** What the portal needs from the teacher's workspace document: centre identity and the suspended flag. */
export interface PlanUsage {
  /** Centre identity (customBranding add-on); null when unset or suspended. */
  branding: WorkspaceBranding | null;
  workspaceCode: string | null;
  /** 'active' or 'suspended' (an admin action). There are no plans, limits or expiry. */
  subscriptionStatus: string;
}

export function planUsageFromWorkspace(ws: Partial<TeacherWorkspace> | null): PlanUsage {
  const suspended = ws?.status === 'SUSPENDED';
  return {
    branding: suspended ? null : ws?.branding ?? null,
    workspaceCode: ws?.workspaceCode ?? null,
    subscriptionStatus: suspended ? 'suspended' : 'active',
  };
}

export async function fetchPlanUsage(teacherId: string): Promise<PlanUsage> {
  const wsSnap = await getDocs(
    query(collection(db, 'teacher_workspaces'), where('ownerUid', '==', teacherId), limit(1))
  ).catch(() => null);
  trackWorkspaceReads(teacherId, 1);
  const ws = wsSnap && !wsSnap.empty ? (wsSnap.docs[0].data() as Partial<TeacherWorkspace>) : null;
  return planUsageFromWorkspace(ws);
}

/** Owner-only (enforced by firestore.rules); the live workspace listener pushes it to every open session. */
export async function updateWorkspaceBranding(
  workspaceCode: string,
  branding: WorkspaceBranding | null
): Promise<void> {
  const clean: WorkspaceBranding | null = branding
    ? {
        centerName: branding.centerName?.trim() || null,
        tagline: branding.tagline?.trim() || null,
        logoDataUrl: branding.logoDataUrl || null,
        accentColor: branding.accentColor || null,
      }
    : null;
  await updateDoc(doc(db, 'teacher_workspaces', workspaceCode), {
    branding: clean,
    updatedAt: serverTimestamp(),
  });
}
````

### `web-teacher/src/lib/enrollmentApi.ts`

````ts
import { httpsCallable } from 'firebase/functions';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db, functions } from './firebase';
import { trackWorkspaceReads } from './telemetryTracker';
import type { PaymentMethod, Student, Subscription, TuitionPayment } from '../types/models';

/** Groups, charges, payments and linked accounts. Every change goes through a Cloud Function (functions/enrollment.js). */
async function run<T>(name: string, data: Record<string, unknown>): Promise<T> {
  return (await httpsCallable<Record<string, unknown>, T>(functions, name)(data)).data;
}

export type CancelledPayment = TuitionPayment & { studentName: string; cancelledAt: Date | null };

export type GroupState = Pick<Student, 'groupName' | 'monthlyFee'> & { groupIds: string[]; groupNames: string[] };

export const createGroup = (teacherId: string, name: string) => run<{ groupId: string; name: string }>('createGroup', { teacherId, name });
export const addStudentToGroup = (studentId: string, groupName: string) =>
  run<GroupState & { already: boolean }>('addStudentToGroup', { studentId, groupName });
export const removeStudentFromGroup = (studentId: string, groupId: string) => run<GroupState>('removeStudentFromGroup', { studentId, groupId });
export const transferStudentGroup = (studentId: string, fromGroupId: string, toGroupName: string) =>
  run<GroupState>('transferStudentGroup', { studentId, fromGroupId, toGroupName });

/** What the student pays this teacher each month, whatever the number of groups. */
export const setMonthlyFee = (studentId: string, monthlyFee: number) =>
  run<{ monthlyFee: number; previousFee: number; monthPaid: boolean }>('setMonthlyFee', { studentId, monthlyFee });

export interface PaidCharge {
  chargeId: string;
  paymentId: string;
  receiptNumber: string;
  originalAmount: number;
  discount: number;
  discountReason: string | null;
  amount: number;
  method: PaymentMethod;
  paidDate: string;
}
/** A subscription is addressed by its student and month: there is one a month. */
const target = (c: Subscription) => ({ studentId: c.studentId, monthKey: c.monthKey });

/** Old per-group charges are never owed; the paid ones stay visible with their receipts. MUST match functions/enrollment.js. */
export const countsForStudent = (c: Pick<Subscription, 'kind' | 'status'>) => c.kind !== 'EXTRA_GROUP' || c.status === 'PAID';

const round2 = (n: number) => Math.round(n * 100) / 100;
/** Added to the reason of a charge that was paid in part before. */
export const PRIOR_REASON = 'مدفوع قبل كده';

/** A stored charge as the app shows it: one part-paid before full payment became the rule asks only for the rest, and keeps a discount agreed earlier. MUST match functions/enrollment.js. */
export function toCharge(id: string, data: unknown): Subscription {
  const c = { ...(data as Omit<Subscription, 'id'>), id };
  if ((c.status as string) !== 'PARTIAL') return c;
  const original = c.originalAmount ?? c.amount;
  const agreed = Math.min(c.discount || 0, original);
  const priorPaid = Math.min(c.paidAmount, round2(original - agreed));
  const discount = round2(agreed + priorPaid);
  const discountReason = [agreed > 0 ? c.discountReason : '', PRIOR_REASON].filter(Boolean).join(' + ');
  return { ...c, originalAmount: original, discount, discountReason, amount: round2(original - discount), priorPaid, status: 'UNPAID' };
}

export const payCharge = (
  charge: Subscription,
  input: { amount: number; method: PaymentMethod; paidDate: string; discount: number; discountReason: string; notes: string }
) => run<PaidCharge>('payCharge', { ...target(charge), ...input });
export const setChargeDiscount = (charge: Subscription, discount: number, reason: string) =>
  run<{ chargeId: string; originalAmount: number; discount: number; discountReason: string | null; amount: number }>('setChargeDiscount', {
    ...target(charge),
    discount,
    reason,
  });
export const cancelPayment = (paymentId: string, reason: string) => run<{ chargeId: string; receiptNumber: string }>('cancelPayment', { paymentId, reason });

/** Unpaid charges of the months before `monthKey`: the overdue balances. Read only when that list is opened. */
/** Cancelled payments of one month, newest first. Equality filters only, so no extra index. */
export async function fetchCancelledPayments(teacherId: string, monthKey: string): Promise<CancelledPayment[]> {
  const snap = await getDocs(
    query(
      collection(db, 'tuition_payments'),
      where('teacherId', '==', teacherId),
      where('status', '==', 'CANCELLED'),
      where('monthKey', '==', monthKey),
      limit(200)
    )
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs
    .map((d) => {
      const { cancelledAt, ...rest } = d.data() as Omit<CancelledPayment, 'id' | 'cancelledAt'> & { cancelledAt?: { toDate?: () => Date } };
      return { ...rest, id: d.id, cancelledAt: cancelledAt?.toDate?.() ?? null };
    })
    .sort((a, b) => (b.cancelledAt?.getTime() ?? 0) - (a.cancelledAt?.getTime() ?? 0));
}

export async function fetchOverdueCharges(teacherId: string, monthKey: string): Promise<Subscription[]> {
  const snap = await getDocs(
    query(
      collection(db, 'subscriptions'),
      where('teacherId', '==', teacherId),
      where('status', 'in', ['UNPAID', 'PARTIAL']),
      where('monthKey', '<', monthKey),
      orderBy('monthKey', 'desc'),
      limit(500)
    )
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => toCharge(d.id, d.data())).filter((c) => c.amount > 0 && countsForStudent(c));
}

/** One student's stored charge for a month, read fresh before taking a payment. */
export async function fetchStudentCharges(teacherId: string, studentId: string, monthKey: string): Promise<Subscription[]> {
  const snap = await getDocs(
    query(collection(db, 'subscriptions'), where('teacherId', '==', teacherId), where('studentId', '==', studentId), where('monthKey', '==', monthKey))
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => toCharge(d.id, d.data()));
}

export async function fetchStudentPayments(teacherId: string, studentId: string, max = 12): Promise<TuitionPayment[]> {
  const snap = await getDocs(
    query(collection(db, 'tuition_payments'), where('teacherId', '==', teacherId), where('studentId', '==', studentId), orderBy('createdAt', 'desc'), limit(max))
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<TuitionPayment, 'id'>), id: d.id }));
}

/** The one charge of a student for a month: the stored one, or what will be issued. A free or stopped student gets no new one. */
export function chargesOf(student: Student, monthKey: string, stored: Subscription[] | undefined): Subscription[] {
  const monthly = stored?.find((c) => c.kind !== 'EXTRA_GROUP');
  if (monthly) return [monthly];
  if (!(student.monthlyFee > 0) || student.status === 'INACTIVE') return [];
  return [
    {
      id: `${student.id}_${monthKey}`,
      teacherId: student.teacherId,
      studentId: student.id,
      studentName: student.fullName,
      groupName: student.groupName,
      monthKey,
      originalAmount: student.monthlyFee,
      discount: 0,
      amount: student.monthlyFee,
      paidAmount: 0,
      currency: student.currency || 'ج.م',
      status: 'UNPAID',
    },
  ];
}

export const createGuardianInviteLink = (studentId: string) => run<{ token: string; expiresAt: string }>('createGuardianInviteLink', { studentId });
export const unlinkStudentAccount = (studentId: string, kind: 'STUDENT' | 'GUARDIAN') => run<{ changed: boolean }>('unlinkStudentAccount', { studentId, kind });
````

### `web-teacher/src/lib/workspaceApi.ts`

````ts
import { httpsCallable } from 'firebase/functions';
import { collection, doc, getDoc, getDocs, limit, orderBy, query, startAfter, where, type QueryDocumentSnapshot } from 'firebase/firestore';
import { db, functions } from './firebase';
import { cardIdFor } from './studentCard';
import { withGroups } from './groups';
import { fetchSchedules } from './firestoreApi';
import { addDays, type SessionChange } from './sessions';
import { trackWorkspaceReads } from './telemetryTracker';
import type { PaymentMethod, Student } from '../types/models';
import { todayDateKey, type ParsedFaslyQr } from './utils';

/** Stopping students, single classes, the day's collection, the activity log and card lookup. */
async function run<T>(name: string, data: Record<string, unknown>): Promise<T> {
  return (await httpsCallable<Record<string, unknown>, T>(functions, name)(data)).data;
}

/** Stops a student with this teacher only, or brings them back. Nothing is deleted (functions/enrollment.js). */
export const setStudentStatus = (studentId: string, active: boolean) =>
  run<{ changed: boolean; status: Student['status'] }>('setStudentStatus', { studentId, active });

// ---------- one class ----------
export const cancelSession = (teacherId: string, scheduleId: string, dateKey: string, note: string) =>
  run<{ id: string }>('cancelSession', { teacherId, scheduleId, dateKey, note });
export const addExtraSession = (teacherId: string, s: { groupName: string; dateKey: string; startTime: string; endTime: string | null; location: string; note: string }) =>
  run<{ id: string }>('addExtraSession', { teacherId, ...s });
export const undoSessionChange = (id: string) => run<{ ok: boolean }>('undoSessionChange', { id });

export async function fetchSessionChanges(teacherId: string, from: string): Promise<SessionChange[]> {
  const snap = await getDocs(
    query(collection(db, 'session_changes'), where('teacherId', '==', teacherId), where('dateKey', '>=', from), orderBy('dateKey'), limit(100))
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<SessionChange, 'id'>), id: d.id }));
}

// ---------- the day's collection ----------
export interface DayPayment {
  id: string;
  studentId: string;
  studentName: string;
  groupName: string;
  monthKey: string;
  amount: number;
  method: PaymentMethod;
  receiptNumber: string;
}
/** Payments received on one day. Equality filters only, so no extra index. */
export async function fetchDayPayments(teacherId: string, dateKey: string): Promise<DayPayment[]> {
  const snap = await getDocs(
    query(
      collection(db, 'tuition_payments'),
      where('teacherId', '==', teacherId),
      where('paidDate', '==', dateKey),
      where('status', '==', 'ACTIVE'),
      limit(500)
    )
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs
    .map((d) => ({ ...(d.data() as Omit<DayPayment, 'id'>), id: d.id }))
    .sort((a, b) => b.receiptNumber.localeCompare(a.receiptNumber));
}

// ---------- activity log ----------
export interface ActivityEntry {
  id: string;
  type: string;
  studentId: string | null;
  studentName: string | null;
  details: string;
  actorUid: string | null;
  actorRole: string | null;
  at: Date | null;
}
export async function fetchActivity(teacherId: string, after: QueryDocumentSnapshot | null) {
  const size = 30;
  const snap = await getDocs(
    query(
      collection(db, 'activity_log'),
      where('teacherId', '==', teacherId),
      orderBy('createdAt', 'desc'),
      ...(after ? [startAfter(after)] : []),
      limit(size)
    )
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs.map((d): ActivityEntry => {
      const { createdAt, ...rest } = d.data();
      return { ...(rest as Omit<ActivityEntry, 'id' | 'at'>), id: d.id, at: createdAt?.toDate?.() ?? null };
    }),
    last: snap.size === size ? snap.docs[snap.size - 1] : null,
  };
}

// ---------- the list for an assistant who only takes attendance ----------
/** Names, groups and card numbers only; the rules keep the full records closed to them (functions/attendanceRoster.js). */
export async function fetchAttendanceRoster(card?: { cardId: string | null; studentUid?: string | null; studentId?: string | null }): Promise<Student[]> {
  const { students } = await run<{ students: Student[] }>('attendanceRoster', card ? { card } : {});
  return Promise.all(
    students.map(async (s) => ({ ...(await withGroups(s)), id: s.id, teacherName: '', currency: '', joinCode: '', monthlyFee: 0, namesOnly: true }) as Student)
  );
}

// ---------- cards ----------
export type CardLookup = { student: Student } | { problem: 'NOT_FOUND' | 'AMBIGUOUS' };

/** The one student of this teacher a card belongs to. The loaded list answers first, so most scans read nothing. */
export async function findByCard(teacherId: string, card: ParsedFaslyQr, loaded: Student[], namesOnly = false): Promise<CardLookup> {
  const cardId = card.cardId ?? (card.studentId ? await cardIdFor(card.studentId) : null);
  const pick = (list: Student[]): CardLookup | null => {
    if (!list.length) return null;
    const live = list.filter((s) => s.status !== 'INACTIVE');
    const best = live.length ? live : list;
    return best.length > 1 ? { problem: 'AMBIGUOUS' } : { student: best[0] };
  };
  const typedCode = (card.joinCode || '').trim().toUpperCase();
  const opens = async (s: Student) => {
    if (typedCode) return (s.joinCode || '').trim().toUpperCase() === typedCode;
    if (card.studentUid) return s.studentUid === card.studentUid;
    return (
      s.id === card.studentId ||
      s.cardId === cardId ||
      Boolean(s.cardIds?.includes(cardId ?? '')) ||
      (!s.cardId && (await cardIdFor(s.id)) === cardId)
    );
  };
  const flags = await Promise.all(loaded.map(opens));
  const local = pick(loaded.filter((_, i) => flags[i]));
  if (local) return local;
  if (namesOnly && !typedCode) return pick(await fetchAttendanceRoster({ cardId, studentUid: card.studentUid, studentId: card.studentId })) ?? { problem: 'NOT_FOUND' };

  const mine = collection(db, 'students');
  const read = async (q: Parameters<typeof getDocs>[0]) => {
    const snap = await getDocs(q);
    trackWorkspaceReads(teacherId, Math.max(1, snap.size));
    return Promise.all(
      snap.docs.filter((d) => (d.data() as Student).isDeleted !== true).map(async (d) => ({ ...(await withGroups(d.data() as Student)), id: d.id }) as Student)
    );
  };
  if (typedCode) {
    const byCode = await read(query(mine, where('teacherId', '==', teacherId), where('joinCode', '==', typedCode)));
    return pick(byCode) ?? { problem: 'NOT_FOUND' };
  }
  if (card.studentUid) return pick(await read(query(mine, where('teacherId', '==', teacherId), where('studentUid', '==', card.studentUid)))) ?? { problem: 'NOT_FOUND' };
  const stored = pick(await read(query(mine, where('teacherId', '==', teacherId), where('cardIds', 'array-contains', cardId))));
  if (stored) return stored;
  // an old card of this teacher whose record has no stored number yet
  if (card.studentId && card.teacherId === teacherId) {
    const snap = await getDoc(doc(db, 'students', card.studentId));
    const d = snap.data() as Student | undefined;
    if (d && d.teacherId === teacherId && d.isDeleted !== true) return { student: { ...(await withGroups(d)), id: snap.id } };
  }
  return { problem: 'NOT_FOUND' };
}

// ---------- shared queries: the dashboard, the attendance sheet and the timetable read these once ----------
const TEN_MINUTES = 10 * 60 * 1000;
export const schedulesQuery = (teacherId: string) => ({
  queryKey: ['ws-schedules', teacherId],
  queryFn: () => fetchSchedules(teacherId),
  staleTime: TEN_MINUTES,
});
export const sessionChangesQuery = (teacherId: string) => ({
  queryKey: ['ws-session-changes', teacherId],
  queryFn: () => fetchSessionChanges(teacherId, addDays(todayDateKey(), -7)),
  staleTime: TEN_MINUTES,
});
export const dayPaymentsQuery = (teacherId: string, dateKey: string) => ({
  queryKey: ['ws-day-payments', teacherId, dateKey],
  queryFn: () => fetchDayPayments(teacherId, dateKey),
  staleTime: TEN_MINUTES,
});
````

### `web-teacher/src/lib/portalApi.ts`

````ts
import { toCharge } from './enrollmentApi';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  orderBy,
} from 'firebase/firestore';
import { db, functions } from './firebase';
import { httpsCallable } from 'firebase/functions';
import { withVerifiedEmailRetry } from './emailVerificationApi';
import type { Student } from '../types/models';
import { studentOrigin } from './hosts';
import { inGroup, namesOf } from './groups';

/**
 * Student / parent portal read-model.
 *
 * Existing student data requires an authenticated teacher/assistant (and phones are AES-encrypted),
 * so the portal cannot query `students` directly. Instead the teacher client publishes a small,
 * PII-free snapshot to `portal_cards/{proofId}` where
 *   proofId = SHA-256("nexora-portal:" + studentCode + ":" + last10DigitsOfPhone).
 * Rules allow only a single `get` on that id (never `list`), so a card can only be opened by someone
 * who knows BOTH the student code and a registered phone number.
 */

/**
 * The portal card is written by the server (functions/portal.js). This client publish is only an immediate
 * refresh, so a failure must not break the main write; it is reported to the page instead of disappearing.
 */
type PortalSyncReporter = (error: unknown) => void;
let reportSyncError: PortalSyncReporter | null = null;
export function onPortalSyncError(fn: PortalSyncReporter | null): void {
  reportSyncError = fn;
}
const reportSync = (error: unknown): void => {
  try {
    reportSyncError?.(error);
  } catch {
    /* the reporter must never throw */
  }
};

export interface PortalSub {
  amount: number;
  original?: number;
  discount?: number;
  status: 'PAID' | 'UNPAID';
  paidDate?: string | null;
  receipt?: string | null;
  group?: string | null;
}
export interface PortalAttendance {
  group?: string | null;
  status: string;
  checkIn?: string | null;
  checkOut?: string | null;
}
export interface PortalExam {
  title: string;
  score: number;
  max: number;
  date: string;
}
export interface PortalCard {
  teacherId: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  teacherName?: string;
  subject?: string;
  groupName?: string;
  gradeLevel?: string;
  /** The student's account id; drives the attendance QR that works with every teacher. */
  studentUid?: string | null;
  monthlyFee?: number;
  currency?: string;
  schedule?: string[];
  subs?: Record<string, PortalSub>;
  attendance?: Record<string, PortalAttendance>;
  exams?: Record<string, PortalExam>;
  role?: 'STUDENT' | 'PARENT';
  readOnly?: boolean;
  updatedAt?: { toDate?: () => Date } | null;
}

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Digits only, Arabic/Persian digits folded, last 10 digits (drops +20 / 0). null if too short. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : null;
}

export async function proofId(code: string, phone: string): Promise<string | null> {
  const p = normalizePhone(phone);
  if (!p) return null;
  const data = new TextEncoder().encode(`nexora-portal:${code.trim().toUpperCase()}:${p}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

type PortalIdentity = Pick<Student, 'joinCode' | 'phone' | 'guardianPhone'> & { guardianCode?: string | null };

/** A card is reachable under the student code AND the guardian code, each with either registered phone. */
async function proofIdsFor(student: PortalIdentity): Promise<string[]> {
  const codes = [student.joinCode, student.guardianCode].filter((c): c is string => Boolean(c));
  const ids = await Promise.all(
    codes.flatMap((code) =>
      [student.phone, student.guardianPhone].map((p) => (p ? proofId(code, p) : Promise.resolve(null)))
    )
  );
  return Array.from(new Set(ids.filter((x): x is string => Boolean(x))));
}

export function portalLink(code: string): string {
  return `${studentOrigin()}/portal?c=${encodeURIComponent(code)}`;
}

function appOrigin(): string {
  return studentOrigin();
}

export function buildStudentInviteUrl(token: string): string {
  return `${appOrigin()}/invite?token=${encodeURIComponent(token)}`;
}

/** The same page serves students and parents; the invitation itself says which one it is. */
export const buildGuardianInviteUrl = buildStudentInviteUrl;

export function buildParentMagicUrl(token: string): string {
  return `${appOrigin()}/portal?parent=${encodeURIComponent(token)}`;
}

export async function createStudentInviteLink(studentId: string): Promise<{ token: string; expiresAt: string }> {
  const fn = httpsCallable<{ studentId: string }, { token: string; expiresAt: string }>(functions, 'createStudentInviteLink');
  return (await fn({ studentId })).data;
}

export interface RedeemInviteResult {
  ok: boolean;
  teacherId: string;
  teacherName: string;
  studentId: string;
  studentName: string;
  studentCode: string;
  groupName: string;
}

export async function redeemStudentInviteLink(token: string): Promise<RedeemInviteResult> {
  const fn = httpsCallable<{ token: string }, RedeemInviteResult>(functions, 'redeemStudentInviteLink');
  return (await withVerifiedEmailRetry(() => fn({ token }))).data;
}

export async function createParentMagicLink(studentId: string): Promise<{ token: string; expiresAt: string }> {
  const fn = httpsCallable<{ studentId: string }, { token: string; expiresAt: string }>(functions, 'createParentMagicLink');
  return (await fn({ studentId })).data;
}

export async function revokeParentMagicLink(studentId: string): Promise<{ ok: boolean; revoked: boolean }> {
  const fn = httpsCallable<{ studentId: string }, { ok: boolean; revoked: boolean }>(functions, 'revokeParentMagicLink');
  return (await fn({ studentId })).data;
}

export async function resolveParentMagicLink(token: string): Promise<PortalCard | null> {
  const fn = httpsCallable<{ token: string }, PortalCard>(functions, 'resolveParentMagicLink');
  try {
    return (await fn({ token })).data;
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'functions/not-found' || code === 'functions/invalid-argument') return null;
    throw error;
  }
}

const DAY_AR: Record<string, string> = {
  SAT: 'السبت',
  SUN: 'الأحد',
  MON: 'الاثنين',
  TUE: 'الثلاثاء',
  WED: 'الأربعاء',
  THU: 'الخميس',
  FRI: 'الجمعة',
};

/**
 * Build (or refresh) the student's portal card(s). Returns how many cards were written
 * (0 = the student has no usable phone number, so no link can be issued).
 * Sections the caller may not read are left untouched (merge write).
 */
export async function publishPortalCard(student: Student): Promise<number> {
  const ids = await proofIdsFor(student);
  if (ids.length === 0) return 0;
  const tid = student.teacherId;

  const [subsSnap, examsSnap, attSnap, schedSnap] = await Promise.all([
    getDocs(
      query(collection(db, 'subscriptions'), where('teacherId', '==', tid), where('studentId', '==', student.id), orderBy('monthKey', 'desc'), limit(24))
    ).catch(() => null),
    getDocs(
      query(collection(db, 'exam_results'), where('teacherId', '==', tid), where('studentId', '==', student.id), orderBy('createdAt', 'desc'), limit(50))
    ).catch(() => null),
    getDocs(
      query(collection(db, 'attendance'), where('teacherId', '==', tid), where('studentId', '==', student.id), orderBy('dateKey', 'desc'), limit(120))
    ).catch(() => null),
    getDocs(query(collection(db, 'class_schedules'), where('teacherId', '==', tid), limit(50))).catch(() => null),
  ]);

  const data: Record<string, unknown> = {
    teacherId: tid,
    studentId: student.id,
    studentCode: student.joinCode,
    studentName: student.fullName,
    teacherName: student.teacherName,
    subject: student.subject ?? '',
    groupName: student.groupName,
    groupNames: namesOf(student),
    gradeLevel: student.gradeLevel,
    studentUid: student.studentUid || null,
    monthlyFee: student.monthlyFee,
    currency: student.currency || 'ج.م',
    updatedAt: serverTimestamp(),
  };

  if (schedSnap) {
    data.schedule = schedSnap.docs
      .map((d) => d.data())
      .filter((s) => inGroup(student, String(s.groupName)))
      .map((s) => `${namesOf(student).length > 1 ? `${s.groupName}: ` : ''}${DAY_AR[s.dayOfWeek as string] ?? s.dayOfWeek} ${s.startTime}${s.location ? ` — ${s.location}` : ''}`);
  }
  if (subsSnap) {
    const subs: Record<string, PortalSub> = {};
    subsSnap.docs.forEach((d) => {
      const s = toCharge(d.id, d.data());
      const extra = s.kind === 'EXTRA_GROUP' && s.groupId; // retired: only the paid ones stay, for their receipts
      if (extra && s.status !== 'PAID') return;
      subs[extra ? `${s.monthKey}_${s.groupId}` : (s.monthKey as string)] = {
        amount: Number(s.amount) || 0,
        original: Number(s.originalAmount ?? s.amount) || 0,
        discount: Number(s.discount) || 0,
        status: s.status === 'PAID' ? 'PAID' : 'UNPAID',
        paidDate: s.paidDateLabel ?? null,
        receipt: s.receiptNumber ?? null,
        group: extra ? s.groupName : null,
      };
    });
    data.subs = subs;
  }
  if (attSnap) {
    const attendance: Record<string, PortalAttendance> = {};
    attSnap.docs.forEach((d) => {
      const a = d.data();
      attendance[a.groupId ? `${a.dateKey}_${a.groupId}` : (a.dateKey as string)] = {
        group: a.groupName ?? null,
        status: a.status,
        checkIn: a.checkInTime ?? null,
        checkOut: a.checkOutTime ?? null,
      };
    });
    data.attendance = attendance;
  }
  if (examsSnap) {
    const exams: Record<string, PortalExam> = {};
    examsSnap.docs.forEach((d) => {
      const e = d.data();
      exams[d.id] = {
        title: e.examTitle,
        score: Number(e.score) || 0,
        max: Number(e.maxScore) || 100,
        date: e.examDateLabel ?? '',
      };
    });
    data.exams = exams;
  }

  // An assistant may not be allowed to write attendance / fees: fall back to the identity fields.
  const { subs: _subs, attendance: _attendance, ...basic } = data;
  await Promise.all(
    ids.map((id) => {
      const ref = doc(db, 'portal_cards', id);
      return setDoc(ref, data, { merge: true }).catch((e) =>
        setDoc(ref, basic, { merge: true }).catch((e2) => {
          reportSync(e || e2);
        })
      );
    })
  );
  return ids.length;
}

/** Incremental best-effort update (dot-paths) of existing cards. Never throws. */
export async function patchPortalCard(
  student: PortalIdentity,
  patch: Record<string, unknown>
): Promise<void> {
  try {
    const ids = await proofIdsFor(student);
    await Promise.all(
      ids.map((id) =>
        updateDoc(doc(db, 'portal_cards', id), { ...patch, updatedAt: serverTimestamp() }).catch((e) => reportSync(e))
      )
    );
  } catch (e) {
    /* portal sync must never break the main write */
    reportSync(e);
  }
}

/** Remove cards that were issued under phone numbers the student no longer has. */
export async function dropStalePortalCards(
  before: PortalIdentity,
  after: PortalIdentity
): Promise<void> {
  try {
    const [oldIds, newIds] = await Promise.all([proofIdsFor(before), proofIdsFor(after)]);
    await Promise.all(
      oldIds.filter((id) => !newIds.includes(id)).map((id) => deleteDoc(doc(db, 'portal_cards', id)).catch(() => undefined))
    );
  } catch {
    /* ignore */
  }
}

export async function removePortalCards(student: PortalIdentity): Promise<void> {
  try {
    const ids = await proofIdsFor(student);
    await Promise.all(ids.map((id) => deleteDoc(doc(db, 'portal_cards', id)).catch(() => undefined)));
  } catch {
    /* ignore */
  }
}
````

### `web-teacher/src/lib/addonsApi.ts`

````ts
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  writeBatch,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref as storageRef } from 'firebase/storage';
import { db, storage } from './firebase';
import { sanitizeFileName, validateSafePdf } from './fileSecurity';
import { uploadToWorkspace } from './staffUpload';
import type { ExamAttempt, GeneratedExam, QuestionItem, SheetFile, SheetItem, ShowResultsMode } from '../types/models';

/** Firestore + rules for the custom add-ons (daily digest, question bank). Loaded lazily by their views only. */

// --- parentDailyDigest: one doc per teacher per day ---

export const digestLogId = (teacherId: string, dateKey: string) => `${teacherId}_${dateKey}`;

export async function fetchDailyDigestLog(teacherId: string, dateKey: string): Promise<string[]> {
  const snap = await getDoc(doc(db, 'digest_logs', digestLogId(teacherId, dateKey)));
  const ids = snap.exists() ? snap.data().sentStudentIds : [];
  return Array.isArray(ids) ? (ids as string[]) : [];
}

export async function markDigestSent(teacherId: string, dateKey: string, studentId: string): Promise<void> {
  await setDoc(
    doc(db, 'digest_logs', digestLogId(teacherId, dateKey)),
    { teacherId, dateKey, sentStudentIds: arrayUnion(studentId), updatedAt: serverTimestamp() },
    { merge: true }
  );
}

// --- aiQuestionBank ---

type QuestionInput = Omit<QuestionItem, 'id' | 'teacherId' | 'createdAt' | 'updatedAt'>;

export async function fetchQuestionBank(teacherId: string): Promise<QuestionItem[]> {
  const snap = await getDocs(query(collection(db, 'question_bank'), where('teacherId', '==', teacherId), limit(1000)));
  return snap.docs
    .map((d) => ({ ...(d.data() as Omit<QuestionItem, 'id'>), id: d.id }))
    .sort((a, b) => (tsMillis(b.createdAt) - tsMillis(a.createdAt)) || a.prompt.localeCompare(b.prompt, 'ar'));
}

/** short_answer alternatives + the picture (Storage URL, never an inline data URL). */
function questionExtras(item: Pick<QuestionItem, 'type' | 'acceptedAnswers' | 'imageUrl' | 'imagePath'>) {
  const accepted =
    item.type === 'short_answer'
      ? [...new Set((item.acceptedAnswers ?? []).map((a) => a.trim().slice(0, 200)).filter(Boolean))].slice(0, 20)
      : null;
  return {
    acceptedAnswers: accepted && accepted.length ? accepted : null,
    imageUrl: item.imageUrl || null,
    imagePath: item.imageUrl ? item.imagePath || null : null,
  };
}

export async function saveQuestion(
  teacherId: string,
  item: QuestionInput & { id?: string; createdAt?: unknown }
): Promise<string> {
  const ref = item.id ? doc(db, 'question_bank', item.id) : doc(collection(db, 'question_bank'));
  const payload: Record<string, unknown> = {
    teacherId,
    subject: item.subject,
    topic: item.topic.trim(),
    group: item.group || null,
    type: item.type,
    difficulty: item.difficulty,
    prompt: item.prompt.trim(),
    options: item.type === 'mcq' ? (item.options ?? []).map((o) => o.trim()).filter(Boolean) : null,
    correctAnswer: item.correctAnswer.trim(),
    explanation: item.explanation?.trim() || null,
    ...questionExtras(item),
    points: item.points,
    createdAt: item.id && item.createdAt ? item.createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(ref, payload);
  return ref.id;
}

export async function deleteQuestion(questionId: string, imagePath?: string | null): Promise<void> {
  await deleteDoc(doc(db, 'question_bank', questionId));
  if (imagePath) await removeStorageFile(imagePath);
}

// --- Firebase Storage (question pictures + exam sheet files) ---

const rand6 = () => Math.random().toString(36).slice(2, 8);

/** Best-effort delete; a missing file or lost permission never blocks the Firestore change. */
export async function removeStorageFile(path: string): Promise<void> {
  try {
    await deleteObject(storageRef(storage, path));
  } catch {
    /* already gone */
  }
}

/** Question picture: the compressed blob from compressImage(file, 'examQuestion'). Rules: /materials/{teacherId}, image/*, < 1 MB. */
export async function uploadQuestionImage(teacherId: string, blob: Blob): Promise<{ url: string; path: string }> {
  const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
  const path = `materials/${teacherId}/q_${Date.now()}_${rand6()}.${ext}`;
  const r = storageRef(storage, path);
  await uploadToWorkspace(r, blob, {
    contentType: blob.type,
    contentDisposition: `inline; filename="q.${ext}"`,
  });
  return { url: await getDownloadURL(r), path };
}

/** Exam sheet page (PDF <= 15 MB or compressed image <= 2 MB) under /exam_files/{teacherId}/{examId}. */
export async function uploadExamSheetFile(teacherId: string, examId: string, blob: Blob, name: string, index: number): Promise<SheetFile> {
  if (blob.type === 'application/pdf') {
    await validateSafePdf(blob, 15 * 1024 * 1024, name);
  }
  const ext = blob.type === 'application/pdf' ? 'pdf' : blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
  const path = `exam_files/${teacherId}/${examId}/p${String(index + 1).padStart(2, '0')}_${rand6()}.${ext}`;
  const safeBase = sanitizeFileName((name || 'sheet').replace(/\.[^.]+$/, ''), 64);
  const r = storageRef(storage, path);
  await uploadToWorkspace(r, blob, {
    contentType: blob.type,
    contentDisposition: `inline; filename="${safeBase}.${ext}"`,
  });
  return { url: await getDownloadURL(r), path, name: sanitizeFileName(name || `sheet.${ext}`, 120), mime: blob.type };
}

export async function fetchGeneratedExams(teacherId: string): Promise<GeneratedExam[]> {
  const snap = await getDocs(query(collection(db, 'generated_exams'), where('teacherId', '==', teacherId), limit(200)));
  return snap.docs
    .map((d) => ({ ...(d.data() as Omit<GeneratedExam, 'id'>), id: d.id }))
    .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
}

/** Pre-allocated id so sheet files can be uploaded under /exam_files/{teacherId}/{examId} before the doc exists. */
export function newExamId(): string {
  return doc(collection(db, 'generated_exams')).id;
}

export async function saveGeneratedExam(
  teacherId: string,
  exam: Omit<GeneratedExam, 'id' | 'teacherId' | 'createdAt'>,
  presetId?: string
): Promise<string> {
  const ref = presetId ? doc(db, 'generated_exams', presetId) : doc(collection(db, 'generated_exams'));
  const payload: Record<string, unknown> = {
    teacherId,
    title: exam.title.trim(),
    subject: exam.subject,
    group: exam.group || null,
    questionIds: exam.questionIds,
    totalPoints: exam.totalPoints,
    durationMinutes: exam.durationMinutes ?? null,
    createdAt: serverTimestamp(),
  };
  if (exam.mode === 'sheet') {
    payload.mode = 'sheet';
    payload.sheetFiles = exam.sheetFiles ?? [];
    payload.sheetItems = exam.sheetItems ?? [];
    // numbering must match the printed pages
    payload.shuffleQuestions = false;
    payload.shuffleOptions = false;
  }
  await setDoc(ref, payload);
  return ref.id;
}

/**
 * Bulk import (Excel): writes questions, and optionally the exam that uses them, in batches of <= 400 writes.
 * The exam is committed last, so a failed batch never leaves an exam pointing at missing questions.
 */
export async function importQuestionsBatch(
  teacherId: string,
  items: (QuestionInput & { id?: string })[],
  exam?: { title: string; subject: string; group: string | null; durationMinutes: number | null }
): Promise<{ questionIds: string[]; examId: string | null }> {
  const refs = items.map(() => doc(collection(db, 'question_bank')));
  const CHUNK = 400;
  for (let i = 0; i < items.length; i += CHUNK) {
    const batch = writeBatch(db);
    items.slice(i, i + CHUNK).forEach((item, k) => {
      batch.set(refs[i + k], {
        teacherId,
        subject: item.subject,
        topic: item.topic.trim(),
        group: item.group || null,
        type: item.type,
        difficulty: item.difficulty,
        prompt: item.prompt.trim(),
        options: item.type === 'mcq' ? (item.options ?? []).map((o) => o.trim()).filter(Boolean) : null,
        correctAnswer: item.correctAnswer.trim(),
        explanation: item.explanation?.trim() || null,
        ...questionExtras(item),
        points: item.points,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  }
  let examId: string | null = null;
  if (exam) {
    const eref = doc(collection(db, 'generated_exams'));
    await setDoc(eref, {
      teacherId,
      title: exam.title.trim(),
      subject: exam.subject,
      group: exam.group || null,
      questionIds: refs.map((r) => r.id).slice(0, 200),
      totalPoints: items.slice(0, 200).reduce<number>((s, q) => s + q.points, 0),
      durationMinutes: exam.durationMinutes,
      createdAt: serverTimestamp(),
    });
    examId = eref.id;
  }
  return { questionIds: refs.map((r) => r.id), examId };
}

export interface ExamPublishSettings {
  /** Who sees the exam (null = every group). Left out when it does not change; refused while the exam is published. */
  group?: string | null;
  published: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  maxViolations: number;
  antiCheatEnabled: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showResultsMode: ShowResultsMode;
  showCorrectAnswers: boolean;
}

/** Publish / stop and tune an online exam. firestore.rules allow only these fields to change. */
export async function updateExamPublishing(examId: string, s: ExamPublishSettings): Promise<void> {
  await updateDoc(doc(db, 'generated_exams', examId), {
    showResultsMode: s.showResultsMode,
    showCorrectAnswers: s.showCorrectAnswers,
    published: s.published,
    ...(s.group === undefined ? {} : { group: s.group }),
    startsAt: s.startsAt ? Timestamp.fromDate(s.startsAt) : null,
    endsAt: s.endsAt ? Timestamp.fromDate(s.endsAt) : null,
    maxViolations: s.maxViolations,
    antiCheatEnabled: s.antiCheatEnabled,
    shuffleQuestions: s.shuffleQuestions,
    shuffleOptions: s.shuffleOptions,
  });
}

/** Attempts for one exam (written only by Cloud Functions). Loaded when the teacher opens the list. */
export async function fetchExamAttempts(teacherId: string, examId: string): Promise<ExamAttempt[]> {
  const PAGE = 300;
  const docs: QueryDocumentSnapshot[] = [];
  for (;;) {
    const after: QueryConstraint[] = docs.length ? [startAfter(docs[docs.length - 1])] : [];
    const snap = await getDocs(query(collection(db, 'exam_attempts'), where('teacherId', '==', teacherId), where('examId', '==', examId), ...after, limit(PAGE)));
    docs.push(...snap.docs);
    if (snap.docs.length < PAGE) break;
  }
  return docs.map((d) => {
    const { questions, answers, graded: _g, ...rest } = d.data() as Record<string, unknown>;
    void _g;
    const given = (answers ?? {}) as Record<string, unknown>;
    const essays = (Array.isArray(questions) ? (questions as Record<string, unknown>[]) : [])
      .filter((q) => q.type === 'essay')
      .map((q) => ({
        id: String(q.id),
        prompt: String(q.prompt ?? ''),
        points: Number(q.points) || 0,
        answer: String(given[String(q.id)] ?? '').trim(),
        modelAnswer: String(q.correctAnswer ?? '').trim(),
        imageUrl: typeof q.imageUrl === 'string' ? q.imageUrl : null,
      }));
    return { ...(rest as Omit<ExamAttempt, 'id'>), essays, id: d.id };
  });
}

export async function deleteGeneratedExam(examId: string, sheetFiles?: SheetFile[] | null): Promise<void> {
  await deleteDoc(doc(db, 'generated_exams', examId));
  // sheet exams own their PDF / page images: remove them too (best effort)
  for (const f of sheetFiles ?? []) await removeStorageFile(f.path);
}

export type { SheetItem };

function tsMillis(v: unknown): number {
  const t = v as { toMillis?: () => number } | null | undefined;
  return t && typeof t.toMillis === 'function' ? t.toMillis() : 0;
}
````

### `web-teacher/src/lib/examApi.ts`

````ts
import { httpsCallable } from 'firebase/functions';
import { functions as fns } from './firebase';

/**
 * Student-side online exam calls.
 * Primary identity: signed-in Firebase Auth session (Google/Email) verified server-side against `student.studentUid`.
 * Fallback identity: legacy STUDENT code (`STU-...`) + phone. The server owns time, shuffling and grading.
 */

const call = <I, O>(name: string) => httpsCallable<I, O>(fns, name);

export interface ExamIdentity {
  code?: string;
  phone?: string;
  /** When true, the server identifies the student from `request.auth.uid` (no phone required). */
  useSession?: boolean;
  studentId?: string;
  teacherId?: string;
}

export type ExamAttemptStatus = 'not_started' | 'in_progress' | 'submitted';

export interface ExamResultView {
  status: string;
  submitReason: 'manual' | 'auto_timeout' | 'auto_violations' | null;
  flagged: boolean;
  pendingManualGrading: boolean;
  score: number | null;
  maxScore: number | null;
  /** The teacher hides scores (or until the exam closes). */
  resultHidden?: boolean;
  resultsAvailableAt?: number | null;
  /** Present only when the teacher enabled showCorrectAnswers and the results are visible. */
  review?: ExamReviewItem[] | null;
}

export interface ExamReviewItem {
  id: string;
  type: ExamQuestionType;
  prompt: string;
  number: number | null;
  options: string[] | null;
  imageUrl: string | null;
  given: string;
  correctAnswer: string | null;
  explanation: string | null;
  correct: boolean | null;
  /** null: an essay whose grade is only known as part of all the essays together */
  earned: number | null;
  points: number;
}

export type ExamQuestionType = 'mcq' | 'tf' | 'short_answer' | 'essay';

export interface StudentExamItem {
  examId: string;
  title: string;
  subject: string;
  durationMinutes: number;
  questionCount: number;
  mode?: 'bank' | 'sheet';
  startsAt: number | null;
  endsAt: number | null;
  window: 'not_started' | 'open' | 'ended';
  antiCheatEnabled: boolean;
  maxViolations: number;
  status: ExamAttemptStatus;
  expiresAt: number | null;
  result: ExamResultView | null;
}

export interface ExamQuestion {
  id: string;
  type: ExamQuestionType;
  points: number;
  prompt: string;
  options: string[] | null;
  /** Sheet exams: the printed question number. */
  number?: number;
  imageUrl?: string | null;
}

export interface ExamSheetFile {
  url: string;
  mime: string;
  name: string;
}

export interface StartedExam {
  serverNow: number;
  examId: string;
  title: string;
  mode?: 'bank' | 'sheet';
  sheetFiles?: ExamSheetFile[];
  expiresAt: number;
  startedAt: number;
  antiCheatEnabled: boolean;
  maxViolations: number;
  violationsCount: number;
  answers: Record<string, string>;
  studentName: string;
  questions: ExamQuestion[];
}

export interface ViolationReply {
  serverNow: number;
  violationsCount: number;
  maxViolations: number;
  flagged: boolean;
  finalized: boolean;
  result: ExamResultView | null;
}

export async function listStudentExams(id: ExamIdentity) {
  const r = await call<ExamIdentity, { serverNow: number; exams: StudentExamItem[]; featureDisabled?: boolean }>('listStudentExams')(id);
  return r.data;
}

export async function startExamAttempt(id: ExamIdentity, examId: string) {
  const r = await call<ExamIdentity & { examId: string }, StartedExam>('startExamAttempt')({ ...id, examId });
  return r.data;
}

export async function logExamViolation(id: ExamIdentity, examId: string, type: string, answers: Record<string, string>) {
  const r = await call<ExamIdentity & { examId: string; type: string; answers: Record<string, string> }, ViolationReply>(
    'logExamViolation'
  )({ ...id, examId, type, answers });
  return r.data;
}

export async function submitExamAttempt(
  id: ExamIdentity,
  examId: string,
  answers: Record<string, string>,
  reason?: 'timeout'
) {
  const r = await call<
    ExamIdentity & { examId: string; answers: Record<string, string>; reason?: string },
    ExamResultView & { serverNow: number }
  >('submitExamAttempt')({ ...id, examId, answers, reason });
  return r.data;
}

/** Teacher / assistant (signed in): approve an attempt that had essay questions. */
export async function approveExamAttempt(attemptId: string, essayScore: number) {
  const r = await call<{ attemptId: string; essayScore: number }, { score: number; maxScore: number; published?: boolean }>('approveExamAttempt')({
    attemptId,
    essayScore,
  });
  return r.data;
}

/** Teacher / assistant: release scores of a hidden / after-close exam to exam_results. */
export async function publishExamResults(examId: string) {
  const r = await call<{ examId: string }, { published: number }>('publishExamResults')({ examId });
  return r.data;
}

export interface ImportedGoogleFormQuestion {
  type: ExamQuestionType;
  prompt: string;
  options: string[] | null;
  correctAnswer: string;
  acceptedAnswers: string[] | null;
  explanation: string | null;
  points: number;
  errors: string[];
  /** What could not be brought over (pictures, extra options): shown before saving. */
  warnings?: string[];
}

export interface ImportedGoogleFormResult {
  formId: string;
  title: string;
  description: string;
  questions: ImportedGoogleFormQuestion[];
  skipped: number;
  notices?: string[];
}

/** Teacher / assistant: pull questions from a Google Form they picked in Google's picker, using a short-lived `drive.file` token. */
export async function importGoogleFormQuestionsApi(formUrlOrId: string, accessToken: string) {
  const r = await call<{ formUrlOrId: string; accessToken: string }, ImportedGoogleFormResult>('importGoogleFormQuestions')({
    formUrlOrId,
    accessToken,
  });
  return r.data;
}

export function examErrorMessage(e: unknown): string {
  const m = (e as { message?: string } | null)?.message;
  // callable errors arrive as "internal"/"permission-denied" with the Arabic server message when we threw it
  return m && /[\u0600-\u06FF]/.test(m) ? m : 'تعذر الاتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى.';
}
````

### `web-teacher/src/lib/marketplaceApi.ts`

````ts
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase';
import {
  DEFAULT_MARKETPLACE_SETTINGS,
  type EnrollmentRequest,
  type ListingStatus,
  type MarketplaceSettings,
  type PayoutMethod,
  type PayoutRequest,
  type PublicOffering,
  type PublicTeacher,
} from '../types/marketplace';

export async function fetchMarketplaceSettings(): Promise<MarketplaceSettings> {
  const snap = await getDoc(doc(db, 'platform_settings', 'marketplace'));
  if (!snap.exists()) return { ...DEFAULT_MARKETPLACE_SETTINGS };
  return { ...DEFAULT_MARKETPLACE_SETTINGS, ...(snap.data() as Partial<MarketplaceSettings>) };
}

/** Normalize Egyptian mobile phone to `01xxxxxxxxx` (no spaces/symbols). */
export function normalizeEgyptPhone(raw?: string | null): string {
  let digits = String(raw || '')
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '');
  if (digits.startsWith('0020')) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith('20') && digits.length === 12) digits = `0${digits.slice(2)}`;
  else if (/^1[0125]\d{8}$/.test(digits)) digits = `0${digits}`;
  return digits.slice(0, 11);
}

export async function fetchPublicTeacherById(teacherId: string): Promise<PublicTeacher | null> {
  const snap = await getDoc(doc(db, 'public_teachers', teacherId));
  if (!snap.exists()) return null;
  return { teacherId: snap.id, ...(snap.data() as Omit<PublicTeacher, 'teacherId'>) };
}

export async function saveTeacherPublicProfile(
  teacherId: string,
  payload: Partial<Omit<PublicTeacher, 'teacherId' | 'verified' | 'featured' | 'reviewNote'>>,
  targetStatus: ListingStatus
): Promise<void> {
  const ref = doc(db, 'public_teachers', teacherId);
  const existing = await getDoc(ref);
  const alreadyPublished = existing.exists() && existing.data()?.listingStatus === 'PUBLISHED';
  // Admin approval is required only the first time; already-PUBLISHED teachers stay PUBLISHED when editing.
  const allowedStatus: ListingStatus =
    targetStatus === 'PUBLISHED' && alreadyPublished
      ? 'PUBLISHED'
      : ['DRAFT', 'PENDING_REVIEW', 'HIDDEN'].includes(targetStatus)
      ? targetStatus
      : 'PENDING_REVIEW';

  const cleanData = {
    displayName: String(payload.displayName || '').trim().slice(0, 120),
    bio: String(payload.bio || '').trim().slice(0, 1000),
    subjects: (payload.subjects || []).map((s) => s.trim()).filter(Boolean).slice(0, 20),
    gradeLevels: (payload.gradeLevels || []).map((s) => s.trim()).filter(Boolean).slice(0, 20),
    serviceModes: payload.serviceModes?.length ? payload.serviceModes : (['OFFLINE'] as Array<'ONLINE' | 'OFFLINE'>),
    governorate: String(payload.governorate || '').trim().slice(0, 60),
    city: String(payload.city || '').trim().slice(0, 60),
    area: String(payload.area || '').trim().slice(0, 80),
    centerName: String(payload.centerName || '').trim().slice(0, 120),
    addressHint: String(payload.addressHint || '').trim().slice(0, 200),
    phone: normalizeEgyptPhone(payload.phone),
    onlinePlatform: String(payload.onlinePlatform || '').trim().slice(0, 120),
    sampleVideoUrl: String(payload.sampleVideoUrl || '').trim().slice(0, 300),
    minMonthlyFee: Math.max(0, Number(payload.minMonthlyFee) || 0),
    onlineMonthlyFee:
      payload.onlineMonthlyFee === null || payload.onlineMonthlyFee === undefined
        ? null
        : Math.max(0, Number(payload.onlineMonthlyFee) || 0),
    offlineMonthlyFee:
      payload.offlineMonthlyFee === null || payload.offlineMonthlyFee === undefined
        ? null
        : Math.max(0, Number(payload.offlineMonthlyFee) || 0),
    currency: payload.currency || 'EGP',
    locationLat:
      typeof payload.locationLat === 'number' && Number.isFinite(payload.locationLat) && payload.locationLat >= -90 && payload.locationLat <= 90
        ? Math.round(payload.locationLat * 10000) / 10000
        : null,
    locationLng:
      typeof payload.locationLng === 'number' && Number.isFinite(payload.locationLng) && payload.locationLng >= -180 && payload.locationLng <= 180
        ? Math.round(payload.locationLng * 10000) / 10000
        : null,
    listingStatus: allowedStatus,
    updatedAt: serverTimestamp(),
  };

  if (!existing.exists()) {
    await setDoc(ref, {
      teacherId,
      verified: false,
      featured: false,
      approvalStatus: targetStatus === 'PENDING_REVIEW' ? 'pending' : 'draft',
      isPubliclyVisible: false,
      rejectionReason: null,
      submittedForReviewAt: targetStatus === 'PENDING_REVIEW' ? serverTimestamp() : null,
      reviewedAt: null,
      totalActiveOfferings: 0,
      ...cleanData,
      createdAt: serverTimestamp(),
    });
  } else {
    const prevApproval = existing.data()?.approvalStatus || 'draft';
    const nextApproval =
      targetStatus === 'PENDING_REVIEW' && (prevApproval === 'draft' || prevApproval === 'rejected')
        ? 'pending'
        : prevApproval;
    await updateDoc(ref, {
      ...cleanData,
      approvalStatus: nextApproval,
      ...(nextApproval === 'pending' && prevApproval !== 'pending'
        ? { submittedForReviewAt: serverTimestamp() }
        : {}),
    });
  }
}

export async function submitTeacherForReview(teacherId: string, approvedBefore = false): Promise<void> {
  await updateDoc(doc(db, 'public_teachers', teacherId), {
    // the rules let a teacher move only from draft / rejected to pending
    ...(approvedBefore ? {} : { approvalStatus: 'pending' }),
    listingStatus: 'PENDING_REVIEW',
    submittedForReviewAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function fetchTeacherOfferings(teacherId: string, onlyOpenPublic = false): Promise<PublicOffering[]> {
  const q = onlyOpenPublic
    ? query(
        collection(db, 'public_offerings'),
        where('teacherId', '==', teacherId),
        where('teacherPublished', '==', true),
        where('isOpenForEnrollment', '==', true),
        limit(50)
      )
    : query(collection(db, 'public_offerings'), where('teacherId', '==', teacherId), limit(50));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PublicOffering, 'id'>) }));
}

export async function savePublicOffering(
  teacherId: string,
  teacherName: string,
  teacherPublished: boolean,
  offering: Omit<PublicOffering, 'id' | 'teacherId' | 'teacherName' | 'teacherPublished' | 'seatsTaken' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  // Always verify the live listingStatus so teacherPublished never drifts out of sync with firestore.rules.
  let livePublished = teacherPublished;
  try {
    const tSnap = await getDoc(doc(db, 'public_teachers', teacherId));
    livePublished = tSnap.exists() && tSnap.data()?.listingStatus === 'PUBLISHED';
  } catch {
    // Keep passed flag if read fails
  }

  const data = {
    teacherId,
    teacherName: String(teacherName || '').trim().slice(0, 120),
    teacherPublished: livePublished,
    subject: String(offering.subject || '').trim().slice(0, 80),
    gradeLevel: String(offering.gradeLevel || '').trim().slice(0, 80),
    title: String(offering.title || '').trim().slice(0, 120),
    description: String(offering.description || '').trim().slice(0, 500),
    deliveryMode: offering.deliveryMode,
    billingCycle: offering.billingCycle,
    price: Math.max(0, Number(offering.price) || 0),
    onlinePrice:
      offering.deliveryMode === 'HYBRID' && offering.onlinePrice !== null && offering.onlinePrice !== undefined
        ? Math.max(0, Number(offering.onlinePrice) || 0)
        : null,
    offlinePrice:
      offering.deliveryMode === 'HYBRID' && offering.offlinePrice !== null && offering.offlinePrice !== undefined
        ? Math.max(0, Number(offering.offlinePrice) || 0)
        : null,
    currency: offering.currency || 'EGP',
    seatsTotal: Math.max(0, Math.floor(Number(offering.seatsTotal) || 0)),
    isOpenForEnrollment: offering.isOpenForEnrollment,
    scheduleSummary: String(offering.scheduleSummary || '').trim().slice(0, 200),
    locationLabel: String(offering.locationLabel || '').trim().slice(0, 160),
    linkedGroupName: String(offering.linkedGroupName || offering.title || 'عام').trim().slice(0, 120),
    requiresPaymentProof: Boolean(offering.requiresPaymentProof),
    updatedAt: serverTimestamp(),
  };

  if (existingId) {
    await updateDoc(doc(db, 'public_offerings', existingId), data);
    return existingId;
  }
  const ref = await addDoc(collection(db, 'public_offerings'), {
    ...data,
    seatsTaken: 0,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function deletePublicOffering(offeringId: string): Promise<void> {
  await deleteDoc(doc(db, 'public_offerings', offeringId));
}

export async function fetchTeacherEnrollmentRequests(teacherId: string): Promise<EnrollmentRequest[]> {
  const q = query(
    collection(db, 'enrollment_requests'),
    where('teacherId', '==', teacherId),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EnrollmentRequest, 'id'>) }));
}

export async function approveEnrollmentRequestApi(input: {
  requestId: string;
  teacherReply?: string;
  markPaidNow?: boolean;
  /** A record the teacher says is this same student. */
  linkStudentId?: string;
}) {
  const fn = httpsCallable<typeof input, {
    ok: boolean;
    alreadyApproved?: boolean;
    studentId?: string;
    joinCode?: string | null;
    guardianCode?: string | null;
    reusedRecord?: boolean;
    alreadyInGroup?: boolean;
    receiptNumber?: string | null;
    paymentNotRecorded?: boolean;
  }>(functions, 'approveEnrollmentRequest');
  const res = await fn(input);
  return res.data;
}

export async function rejectEnrollmentRequestApi(input: { requestId: string; reason?: string }) {
  const fn = httpsCallable<typeof input, { ok: boolean }>(functions, 'rejectEnrollmentRequest');
  const res = await fn(input);
  return res.data;
}

export async function fetchTeacherPayouts(teacherId: string): Promise<PayoutRequest[]> {
  const q = query(collection(db, 'payout_requests'), where('teacherId', '==', teacherId), limit(30));
  const snap = await getDocs(q);
  // the online-payments wallet keeps its requests in the same collection and shows them on its own screen
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<PayoutRequest, 'id'>) }))
    .filter((p) => ['PENDING', 'PAID', 'REJECTED'].includes(p.status));
}

export async function requestTeacherPayoutApi(input: {
  amount: number;
  method: PayoutMethod;
  destination: string;
  currency?: string;
  note?: string;
}) {
  const fn = httpsCallable<
    typeof input,
    { ok: boolean; payoutId: string; amount: number; status: string; remainingAvailable: number }
  >(functions, 'requestTeacherPayout');
  const res = await fn(input);
  return res.data;
}
````

### `web-teacher/src/lib/directPaymentsApi.ts`

````ts
import { httpsCallable } from 'firebase/functions';
import {
  collection, doc, getCountFromServer, getDoc, getDocs, limit, orderBy, query, startAfter, where,
  type QueryDocumentSnapshot, type Timestamp,
} from 'firebase/firestore';
import { getDownloadURL, ref } from 'firebase/storage';
import { db, functions, storage } from './firebase';
import { fetchMarketplaceSettings } from './marketplaceApi';
import { trackWorkspaceReads } from './telemetryTracker';

/** Receipts students send for money paid straight to the teacher, and the platform's monthly bill. Written by functions/manualPayments.js and billing.js. */
async function run<T>(name: string, data: Record<string, unknown>): Promise<T> {
  return (await httpsCallable<Record<string, unknown>, T>(functions, name)(data)).data;
}

// ---------- where the teacher receives money ----------
/** MUST match WALLETS in functions/manualPayments.js. */
export const WALLETS = { VODAFONE_CASH: 'فودافون كاش', ORANGE_CASH: 'أورنج كاش', ETISALAT_CASH: 'اتصالات كاش', WE_PAY: 'WE Pay' } as const;
export type WalletProvider = keyof typeof WALLETS;
export const methodLabel = (m: string) => (m === 'INSTAPAY' ? 'InstaPay' : WALLETS[m as WalletProvider] ?? m);

export interface PaymentSettings {
  instapay: string | null;
  wallets: { provider: WalletProvider; number: string; holder: string }[];
  monthlyPrice: number;
  reviewWindowHours: number;
}

export async function fetchPaymentSettings(teacherId: string): Promise<PaymentSettings | null> {
  const snap = await getDoc(doc(db, 'teacher_payment_settings', teacherId));
  return snap.exists() ? (snap.data() as PaymentSettings) : null;
}
export const savePaymentSettings = (s: PaymentSettings) => run<PaymentSettings>('savePaymentSettings', { ...s });

// ---------- review ----------
export type ReceiptStatus = 'pending_review' | 'confirmed' | 'auto_confirmed' | 'rejected';
export interface ManualPayment {
  id: string;
  studentName: string;
  groupNames: string[];
  monthLabel: string;
  amount: number;
  currency: string;
  method: string;
  reference: string;
  transferredAt: Timestamp;
  createdAt: Timestamp;
  reviewDueAt: Timestamp;
  /** null once the picture is deleted, a month after the transfer; the payment itself stays */
  receiptPath: string | null;
  imageReused: boolean;
  afterRejection: boolean;
  status: ReceiptStatus;
  needsReview: boolean;
  rejectReason: string | null;
}
export type ReceiptFilter = 'TODO' | 'ALL' | ReceiptStatus;
export const REJECT_REASONS = [
  ['NOT_RECEIVED', 'المبلغ لم يصل'],
  ['WRONG_AMOUNT', 'المبلغ غير مطابق'],
  ['UNCLEAR', 'صورة الإيصال غير واضحة'],
  ['WRONG_REFERENCE', 'رقم العملية غير صحيح'],
  ['OLD_RECEIPT', 'إيصال قديم أو مستخدم من قبل'],
  ['OTHER', 'سبب آخر'],
] as const;

const PAGE = 25;
export async function fetchReceipts(teacherId: string, filter: ReceiptFilter, after: QueryDocumentSnapshot | null) {
  const snap = await getDocs(
    query(
      collection(db, 'manual_payments'),
      where('teacherId', '==', teacherId),
      ...(filter === 'TODO' ? [where('needsReview', '==', true)] : filter === 'ALL' ? [] : [where('status', '==', filter)]),
      orderBy('createdAt', 'desc'),
      ...(after ? [startAfter(after)] : []),
      limit(PAGE)
    )
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs.map((d) => ({ ...(d.data() as Omit<ManualPayment, 'id'>), id: d.id })),
    last: snap.size === PAGE ? snap.docs[snap.size - 1] : null,
  };
}

/** The number on the menu: one read, however many are waiting. */
export async function countToReview(teacherId: string): Promise<number> {
  const snap = await getCountFromServer(query(collection(db, 'manual_payments'), where('teacherId', '==', teacherId), where('needsReview', '==', true)));
  return snap.data().count;
}

export const receiptUrl = (path: string) => getDownloadURL(ref(storage, path));

export interface ReceiptHistory {
  events: { id: string; from: ReceiptStatus | null; to: ReceiptStatus; reason: string | null; actorRole: string; at: Date | null }[];
  /** Other receipts with the same picture. */
  same: { paymentId: string; studentName: string; monthKey: string }[];
  otherTeachers: boolean;
}
export async function fetchReceiptHistory(p: ManualPayment): Promise<ReceiptHistory> {
  const [events, fraud] = await Promise.all([
    getDocs(query(collection(db, 'manual_payments', p.id, 'events'), orderBy('at'))),
    p.imageReused ? getDoc(doc(db, 'manual_payments', p.id, 'private', 'fraud')) : null,
  ]);
  return {
    events: events.docs.map((d) => ({ ...(d.data() as Omit<ReceiptHistory['events'][number], 'id' | 'at'>), id: d.id, at: d.data().at?.toDate?.() ?? null })),
    same: fraud?.data()?.sameTeacher ?? [],
    otherTeachers: fraud?.data()?.otherTeachers ?? false,
  };
}

export const reviewReceipt = (paymentId: string, action: 'CONFIRM' | 'REJECT' | 'ACKNOWLEDGE', reject?: { reasonCode: string; note: string }) =>
  run<{ status: ReceiptStatus }>('reviewManualPayment', { paymentId, action, ...reject });

// ---------- active students and the platform's bill ----------
export const REASON_LABEL: Record<string, string> = {
  ATTENDANCE: 'حضر في السنتر',
  ONLINE_JOIN: 'دخل حصة أونلاين',
  LESSON_VIEW: 'شاف حصة مسجلة',
  EXAM: 'امتحن أو اترصدت له درجة',
  PAYMENT: 'بعت إيصال دفع',
  LOGIN: 'دخل حسابه',
};
export interface Invoice {
  id: string;
  monthKey: string;
  monthLabel: string;
  invoiceNo: string;
  activeCount: number;
  billedCount: number;
  pricePerStudent: number;
  amount: number;
  currency: string;
  status: 'FREE' | 'OPEN' | 'PAID';
  openDisputes: number;
  disputeUntil: Timestamp;
}
export interface Dispute {
  id: string;
  studentId: string;
  reason: string;
  status: 'OPEN' | 'ACCEPTED' | 'REJECTED';
  resolutionNote: string | null;
}
export interface CountedStudent {
  studentId: string;
  studentName: string;
  reasons: string[];
}

export async function fetchActiveCount(teacherId: string, monthKey: string): Promise<number> {
  const snap = await getDocs(query(collection(db, 'active_counts'), where('teacherId', '==', teacherId), where('monthKey', '==', monthKey), limit(1)));
  return snap.docs[0]?.data().activeCount ?? 0;
}
export async function fetchActiveStudents(teacherId: string, monthKey: string): Promise<CountedStudent[]> {
  const snap = await getDocs(query(collection(db, 'student_activity'), where('teacherId', '==', teacherId), where('monthKey', '==', monthKey)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs
    .map((d) => ({ studentId: d.data().studentId, studentName: d.data().studentName, reasons: Object.keys(d.data().reasons ?? {}) }))
    .sort((a, b) => a.studentName.localeCompare(b.studentName, 'ar'));
}
export async function fetchInvoices(teacherId: string): Promise<Invoice[]> {
  const snap = await getDocs(query(collection(db, 'billing_invoices'), where('teacherId', '==', teacherId)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Invoice, 'id'>), id: d.id })).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
}
export async function fetchInvoiceDetail(teacherId: string, invoice: Invoice): Promise<{ students: CountedStudent[]; disputes: Dispute[] }> {
  const [snap, disputes] = await Promise.all([
    getDoc(doc(db, 'billing_snapshots', invoice.id)),
    getDocs(query(collection(db, 'billing_disputes'), where('teacherId', '==', teacherId), where('monthKey', '==', invoice.monthKey))),
  ]);
  return { students: snap.data()?.students ?? [], disputes: disputes.docs.map((d) => ({ ...(d.data() as Omit<Dispute, 'id'>), id: d.id })) };
}
export const openDispute = (monthKey: string, studentId: string, reason: string) => run<{ ok: true }>('openBillingDispute', { monthKey, studentId, reason });

// ---------- online lessons ----------
export const generateLessonCode = (lessonId: string) => run<{ code: string; expiresMs: number }>('generateLessonCode', { lessonId });
export const overrideLessonAttendance = (lessonId: string, studentId: string, status: 'PRESENT' | 'ABSENT') =>
  run<{ presence: 'PRESENT' | 'ABSENT' }>('overrideLessonAttendance', { lessonId, studentId, status });

// ---------- old directory commissions ----------
export interface OldCommission { due: number; limit: number; stopped: boolean; currency: string; instapay: string; vodafoneCash: string }
/** Commissions from before the monthly bill that are still unpaid. At the limit the server stops new requests. Null when nothing is due. */
export async function fetchOldCommission(teacherId: string): Promise<OldCommission | null> {
  const snap = await getDocs(query(collection(db, 'enrollment_requests'), where('teacherId', '==', teacherId), where('status', '==', 'APPROVED'), where('commissionStatus', '==', 'UNPAID')));
  // MUST match isUnpaidOfflineCommission() in functions/marketplace.js
  const due = snap.docs
    .map((d) => d.data())
    .filter((r) => !['INSTAPAY', 'WALLET_TRANSFER', 'ONLINE_GATEWAY'].includes(String(r.paymentMethod || '').toUpperCase()))
    .reduce((sum, r) => sum + Number(r.platformFee || 0), 0);
  if (due <= 0) return null;
  const s = await fetchMarketplaceSettings();
  const limit = Math.max(0, Number(s.offlineCommissionLimit ?? 300) || 0);
  return { due, limit, stopped: limit > 0 && due >= limit, currency: s.currency, instapay: s.instapay || '', vodafoneCash: s.vodafoneCash || '' };
}
````

### `web-teacher/src/lib/referralsApi.ts`

````ts
import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

const REF_STORAGE_KEY = 'nexora_teacher_ref_code';

export interface ReferralSummary {
  referralCode: string;
  shareUrl: string;
  referredCount: number;
  freeStudentCredits: number;
  creditsPerReferral: number;
}

export function captureReferralFromUrl(): string | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('ref')?.trim().toUpperCase();
    if (raw && /^REF-[A-Z0-9]{4,12}$/.test(raw)) {
      sessionStorage.setItem(REF_STORAGE_KEY, raw);
      return raw;
    }
    const stored = sessionStorage.getItem(REF_STORAGE_KEY);
    return stored && /^REF-[A-Z0-9]{4,12}$/.test(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function clearStoredReferral(): void {
  try {
    sessionStorage.removeItem(REF_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function fetchMyReferralSummary(): Promise<ReferralSummary> {
  const fn = httpsCallable<Record<string, never>, ReferralSummary>(functions, 'getMyReferralSummary');
  return (await fn({})).data;
}

export async function claimReferralCode(referralCode: string): Promise<{ ok: boolean; alreadyClaimed?: boolean; creditsAwarded: number }> {
  const fn = httpsCallable<{ referralCode: string }, { ok: boolean; alreadyClaimed?: boolean; creditsAwarded: number }>(
    functions,
    'claimTeacherReferral'
  );
  const res = (await fn({ referralCode })).data;
  clearStoredReferral();
  return res;
}
````

### `web-teacher/src/lib/meetApi.ts`

````ts
import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

/** What the server says about the platform's Google account. No secret is ever returned. */
export interface MeetStatus {
  available: boolean;
  configured: boolean;
  connected: boolean;
  /** Only the platform owner gets the address; teachers get an empty string. */
  accountEmail: string;
  connectedAtMs: number | null;
  lastCheckedMs: number | null;
  lastError: string;
  linkSource: string;
}

export interface CreateMeetLessonInput {
  teacherId?: string;
  title: string;
  groupId: string;
  type: 'LIVE' | 'RECORDED';
  startsAtMs: number | null;
  durationMinutes: number;
  notes?: string;
  requiresActiveSubscription: boolean;
  isPublished: boolean;
}

export interface MeetLesson {
  lessonId: string;
  url: string;
  meetingCode?: string;
  source?: string;
}

const call = <I, O>(name: string) => httpsCallable<I, O>(functions, name);

/** Is Google Meet switched on for the platform right now? */
export const getMeetStatus = async (): Promise<MeetStatus> => (await call<void, MeetStatus>('meetStatus')()).data;

/** Makes the room and the lesson together, so a lesson never exists without its link. */
export const createMeetLesson = async (input: CreateMeetLessonInput): Promise<MeetLesson> =>
  (await call<CreateMeetLessonInput, MeetLesson>('createMeetLesson')(input)).data;

/** Gives an existing lesson a room (or a fresh one when force is true). */
export const attachMeetLink = async (lessonId: string, force = false): Promise<MeetLesson> =>
  (await call<{ lessonId: string; force: boolean }, MeetLesson>('attachMeetLink')({ lessonId, force })).data;
````

### `web-teacher/src/lib/crypto.ts`

````ts
const ENC_PREFIX = 'enc:v1:';
/** Shown in place of a value that could not be opened. It must never be saved over the real one. */
export const MASKED = '•••••• (مشفر)';
export const isMasked = (v: string | null | undefined): boolean => Boolean(v && v.includes('••••'));

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export async function importWorkspaceKey(base64Key: string): Promise<CryptoKey | null> {
  try {
    const raw = base64ToBytes(base64Key.trim());
    if (raw.byteLength !== 32) return null;
    return await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, [
      'encrypt',
      'decrypt',
    ]);
  } catch {
    return null;
  }
}

export async function generateWorkspaceKeyBase64(): Promise<string> {
  const keyBytes = new Uint8Array(32);
  crypto.getRandomValues(keyBytes);
  return bytesToBase64(keyBytes);
}

export async function encryptOrPlain(
  plaintext: string | null | undefined,
  key: CryptoKey | null
): Promise<string | null> {
  const clean = plaintext?.trim();
  if (!clean) return null;
  if (isMasked(clean)) {
    throw new Error('الرقم أو الملاحظات المشفرة لم تُفتح على هذا الجهاز، فلم يتم حفظها. أعد تحميل الصفحة ثم حاول مرة أخرى.');
  }
  if (!key) {
    throw new Error(
      'تعذر تشفير البيانات الحساسة لأن مفتاح تشفير مساحة العمل غير متاح. أعد تحميل الصفحة ثم حاول مرة أخرى.'
    );
  }
  if (clean.startsWith(ENC_PREFIX)) return clean;

  try {
    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const encoded = new TextEncoder().encode(clean);
    const cipherBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, tagLength: 128 },
      key,
      encoded
    );
    const ivB64 = bytesToBase64(iv);
    const ctB64 = bytesToBase64(new Uint8Array(cipherBuf));
    return `${ENC_PREFIX}${ivB64}:${ctB64}`;
  } catch (err) {
    throw new Error(
      `فشل تشفير البيانات الحساسة وتم إلغاء الحفظ لحماية الخصوصية: ${
        err instanceof Error ? err.message : 'خطأ غير متوقع'
      }`
    );
  }
}

export async function decryptIfEncrypted(
  value: string | null | undefined,
  key: CryptoKey | null
): Promise<string | null> {
  if (!value) return value ?? null;
  if (!value.startsWith(ENC_PREFIX)) return value;
  if (!key) return MASKED;

  try {
    const payload = value.slice(ENC_PREFIX.length);
    const parts = payload.split(':');
    if (parts.length !== 2) return MASKED;
    const iv = base64ToBytes(parts[0]);
    const ciphertext = base64ToBytes(parts[1]);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, tagLength: 128 },
      key,
      ciphertext
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return MASKED;
  }
}
````

### `web-teacher/src/lib/studentCard.ts`

````ts
/**
 * The student attendance card: one permanent number, one QR, one design for every student. The card carries the
 * platform's own mark only: no centre name, no centre logo, no teacher name, whichever teacher printed it.
 *
 * This file and components/StudentCardView.tsx are the same in web-teacher and web-student: change both together.
 * The number is explained in functions/cards.js, which is the only place that stores it.
 */
import QRCode from 'qrcode';

export interface StudentCardData {
  /** The record id with one teacher. Only used while the server has not stored a number yet. */
  id: string;
  teacherId: string;
  fullName: string;
  gradeLevel?: string | null;
  cardId?: string | null;
  studentUid?: string | null;
}

/** Kept so callers keep compiling; the card itself is platform-branded only and ignores this. */
export interface CardBrand {
  centerName?: string | null;
  logoDataUrl?: string | null;
}

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** MUST match cardIdFor() in functions/cards.js. */
export async function cardIdFor(studentId: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`nexora-card:${studentId}`)));
  const s = Array.from(bytes.subarray(0, 10), (b) => ALPHABET[b & 31]).join('');
  return `NX-${s.slice(0, 5)}-${s.slice(5)}`;
}

/** A card number as scanned or typed by hand; null when it is something else. */
export function parseCardId(raw: string): string | null {
  const s = raw.trim().toUpperCase().replace(/[\s\-_]/g, '');
  if (!s.startsWith('NX')) return null;
  const tail = s.slice(2).replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(tail) ? `NX-${tail.slice(0, 5)}-${tail.slice(5)}` : null;
}

export const cardNumber = async (s: StudentCardData) => s.cardId || (await cardIdFor(s.id));

/**
 * What the QR holds: the card number and nothing else. A linked student saved before cards had numbers keeps the earlier
 * account code until the server stores the number, so the card already works with all their teachers.
 */
export async function cardQrPayload(s: StudentCardData): Promise<string> {
  if (!s.cardId && s.studentUid) return `FASLY_QR|v2|uid=${s.studentUid}`;
  return cardNumber(s);
}

// ---------- drawing ----------

/** CR80 at 300 dpi is 1011 x 638. Everything is laid out in those units and drawn at twice that (600 dpi). */
export const CARD_W = 1011;
export const CARD_H = 638;
export const CARD_SCALE = 2;
export const CARD_MM = { w: 85.6, h: 54 };
const C = { navy: '#0F172A', royal: '#1D4ED8', blue: '#2563EB', emerald: '#10B981', white: '#FFFFFF' };
const FONT = "'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif";
export const CARD_SITE = 'nexoraedu.app';
export const CARD_EMAIL = 'support@nexoraedu.app';

const loaded = new Map<string, Promise<HTMLImageElement>>();
/** The official logo files, used as they are. `box` only selects which part of the file is shown. */
function logo(file: string, box: string, w: number, h: number): Promise<HTMLImageElement> {
  const key = `${file}|${box}`;
  let job = loaded.get(key);
  if (!job) {
    job = fetch(`/${file}`)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error('logo'))))
      .then((svg) => {
        const sized = svg.replace(/viewBox="[^"]*"/, `viewBox="${box}" width="${w}" height="${h}"`);
        const img = new Image();
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
        return img.decode().then(() => img);
      });
    loaded.set(key, job);
    job.catch(() => loaded.delete(key));
  }
  return job;
}

function newCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W * CARD_SCALE;
  canvas.height = CARD_H * CARD_SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.scale(CARD_SCALE, CARD_SCALE);
  ctx.textBaseline = 'middle';
  return [canvas, ctx];
}

async function fontsReady() {
  const sample = 'بطاقة حضور Nexora 0123';
  await Promise.all(['500', '600', '700'].map((w) => document.fonts?.load(`${w} 40px 'IBM Plex Sans Arabic'`, sample))).catch(() => undefined);
}

function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient, stroke?: string, line = 0) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (!stroke) return;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = line;
  ctx.stroke();
}

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, o: { size: number; color: string; weight?: number; align?: CanvasTextAlign; dir?: CanvasDirection; max?: number }) {
  ctx.direction = o.dir ?? 'rtl';
  ctx.textAlign = o.align ?? 'right';
  ctx.fillStyle = o.color;
  let size = o.size;
  const font = () => (ctx.font = `${o.weight ?? 700} ${size}px ${FONT}`);
  font();
  while (o.max && size > 14 && ctx.measureText(value).width > o.max) {
    size -= 1;
    font();
  }
  ctx.fillText(value, x, y);
}

/** One line while it is still large, otherwise two balanced lines; it never leaves its area. */
function nameLines(
  ctx: CanvasRenderingContext2D,
  name: string,
  max: number,
  sizes = { one: 62, least: 44, two: 50 }
): { lines: string[]; size: number } {
  const clean = name.replace(/\s+/g, ' ').trim() || 'طالب';
  const fit = (lines: string[], from: number) => {
    let size = from;
    for (; size > 16; size -= 1) {
      ctx.font = `700 ${size}px ${FONT}`;
      if (lines.every((l) => ctx.measureText(l).width <= max)) break;
    }
    return size;
  };
  const one = fit([clean], sizes.one);
  if (one >= sizes.least) return { lines: [clean], size: one };
  const words = clean.split(' ');
  let best = { lines: [clean], size: one };
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const size = fit(lines, sizes.two);
    if (size > best.size) best = { lines, size };
  }
  return best;
}

function drawQr(ctx: CanvasRenderingContext2D, payload: string, frame: { x: number; y: number; size: number }) {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'Q' });
  const n = qr.modules.size;
  const quiet = 4;
  // whole pixels only: a blurred module edge is what makes a printed code hard to read
  const cell = Math.floor((frame.size * CARD_SCALE) / (n + quiet * 2)) / CARD_SCALE;
  const side = cell * n;
  const x0 = Math.round((frame.x + (frame.size - side) / 2) * CARD_SCALE) / CARD_SCALE;
  const y0 = Math.round((frame.y + (frame.size - side) / 2) * CARD_SCALE) / CARD_SCALE;
  ctx.fillStyle = C.navy;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.modules.get(r, c)) ctx.fillRect(x0 + c * cell, y0 + r * cell, cell, cell);
  }
}

export async function drawCardFront(s: StudentCardData, brand?: CardBrand | null): Promise<HTMLCanvasElement> {
  const [number, payload, mark] = await Promise.all([
    cardNumber(s),
    cardQrPayload(s),
    logo('nexora-logo.svg', '0 0 1000 260', 1000, 260),
    fontsReady(),
  ]);
  const [canvas, ctx] = newCanvas();

  const bg = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  bg.addColorStop(0, C.white);
  bg.addColorStop(1, '#EFF5FF');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.lineWidth = 1.5;
  for (const [x, y, rs] of [
    [0, 0, [90, 120, 150, 180]],
    [CARD_W, 0, [70, 100, 130]],
    [CARD_W, 470, [90, 120, 150]],
  ] as [number, number, number[]][]) {
    for (const r of rs) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(37,99,235,0.13)';
      ctx.stroke();
    }
  }

  // bottom band: a light curve, a blue curve, then the band itself
  const wave = (dy: number, fill: string | CanvasGradient) => {
    ctx.beginPath();
    ctx.moveTo(0, 510 + dy);
    ctx.bezierCurveTo(250, 590 + dy, 640, 560 + dy, CARD_W, 488 + dy);
    ctx.lineTo(CARD_W, CARD_H);
    ctx.lineTo(0, CARD_H);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  wave(-22, '#DBEAFE');
  wave(-9, C.emerald);
  const band = ctx.createLinearGradient(0, 0, CARD_W, 0);
  band.addColorStop(0, C.blue);
  band.addColorStop(0.45, C.royal);
  band.addColorStop(1, C.navy);
  wave(0, band);
  text(ctx, 'اعرض الرمز لتسجيل الحضور في الحصة', CARD_W / 2, 597, { size: 33, color: C.white, weight: 600, align: 'center', max: 900 });

  const frame = { x: 56, y: 82, size: 366 };
  box(ctx, frame.x, frame.y, frame.size, frame.size, 26, C.white, C.emerald, 6);
  drawQr(ctx, payload, { x: frame.x + 6, y: frame.y + 6, size: frame.size - 12 });

  const right = 957;
  const width = right - 468;
  // platform mark only: the card never carries a centre name, a centre logo or a teacher name
  ctx.drawImage(mark, right - 372, 40, 385, 100);
  const pill = 'بطاقة حضور الطالب';
  ctx.font = `600 27px ${FONT}`;
  const pillW = ctx.measureText(pill).width + 52;
  box(ctx, right - pillW, 150, pillW, 50, 25, C.emerald);
  text(ctx, pill, right - pillW / 2, 176, { size: 27, color: C.white, weight: 600, align: 'center' });

  const { lines, size } = nameLines(ctx, s.fullName, width);
  const step = size * 1.3;
  const mid = s.gradeLevel ? 275 : 300;
  lines.forEach((l, i) => text(ctx, l, right, mid + (i - (lines.length - 1) / 2) * step, { size, color: C.navy }));
  if (s.gradeLevel) text(ctx, s.gradeLevel, right, 366, { size: 32, color: '#059669', weight: 600, max: width });

  const id = `ID: ${number}`;
  ctx.font = `700 29px ${FONT}`;
  const idW = ctx.measureText(id).width + 48;
  box(ctx, right - idW, 402, idW, 52, 16, '#DBEAFE');
  text(ctx, id, right - idW / 2, 429, { size: 29, color: C.navy, align: 'center', dir: 'ltr' });
  return canvas;
}

export async function drawCardBack(): Promise<HTMLCanvasElement> {
  const [symbol, wordmark] = await Promise.all([
    logo('nexora-symbol.svg', '120 170 800 700', 800, 700),
    logo('nexora-logo-dark.svg', '305 80 665 92', 665, 92),
    fontsReady(),
  ]);
  const [canvas, ctx] = newCanvas();
  const bg = ctx.createLinearGradient(0, CARD_H, CARD_W, 0);
  bg.addColorStop(0, C.navy);
  bg.addColorStop(0.55, '#132450');
  bg.addColorStop(1, '#1E3A8A');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.strokeStyle = 'rgba(147,197,253,0.13)';
  ctx.lineWidth = 1.5;
  for (const m of [1, -1]) {
    for (let i = 0; i < 5; i++) {
      const x = m === 1 ? 0 : CARD_W;
      ctx.beginPath();
      ctx.moveTo(x, 60 + i * 34);
      ctx.lineTo(x + m * (110 - i * 14), 60 + i * 34);
      ctx.lineTo(x + m * (190 - i * 14), 140 + i * 34);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + m * (190 - i * 14), 140 + i * 34, 3, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const strip = ctx.createLinearGradient(0, 0, CARD_W, 0);
  strip.addColorStop(0, '#059669');
  strip.addColorStop(0.5, C.emerald);
  strip.addColorStop(1, '#059669');
  ctx.fillStyle = strip;
  ctx.fillRect(0, 0, CARD_W, 12);

  box(ctx, CARD_W / 2 - 66, 44, 132, 122, 26, C.white);
  ctx.drawImage(symbol, CARD_W / 2 - 48, 63, 96, 84);
  ctx.drawImage(wordmark, CARD_W / 2 - 145, 186, 290, 40);

  box(ctx, 78, 254, CARD_W - 156, 264, 26, 'rgba(255,255,255,0.09)', 'rgba(255,255,255,0.2)', 1.5);
  [
    ['بطاقة شخصية مخصصة لتسجيل الحضور فقط'],
    ['يُرجى الحفاظ على رمز QR واضحًا وغير تالف'],
    ['في حالة الفقد يُرجى التواصل مع الدعم الفني'],
  ].forEach(([line], i) => {
    const y = 312 + i * 74;
    ctx.fillStyle = C.emerald;
    ctx.beginPath();
    ctx.arc(888, y, 8, 0, Math.PI * 2);
    ctx.fill();
    text(ctx, line, 862, y, { size: 32, color: C.white, weight: 500, max: 740 });
  });

  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 556, CARD_W, CARD_H - 556);
  ctx.fillStyle = C.emerald;
  ctx.fillRect(0, 552, CARD_W, 4);
  text(ctx, CARD_SITE, 62, 598, { size: 28, color: C.white, weight: 600, align: 'left', dir: 'ltr' });
  text(ctx, CARD_EMAIL, CARD_W - 62, 598, { size: 28, color: C.white, weight: 600, align: 'right', dir: 'ltr' });
  return canvas;
}

// ---------- files and paper ----------

function crc32(bytes: Uint8Array): number {
  let c = ~0;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** A PNG that knows its physical size, so Word, a printer driver or a print shop opens it at 85.6 x 54 mm. */
export async function cardPng(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('png'))), 'image/png'));
  const png = new Uint8Array(await blob.arrayBuffer());
  const chunk = new Uint8Array(21);
  const v = new DataView(chunk.buffer);
  v.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // pHYs
  v.setUint32(8, Math.round((canvas.width * 1000) / CARD_MM.w));
  v.setUint32(12, Math.round((canvas.height * 1000) / CARD_MM.h));
  chunk[16] = 1;
  v.setUint32(17, crc32(chunk.subarray(4, 17)));
  const at = 33; // right after the PNG signature and IHDR
  return new Blob([png.subarray(0, at), chunk, png.subarray(at)], { type: 'image/png' });
}

export async function cardFileName(s: StudentCardData, side: 'Front' | 'Back'): Promise<string> {
  const name = s.fullName.trim().replace(/[\\/:*?"<>|.]+/g, '').replace(/\s+/g, '_').slice(0, 50);
  return `Nexora_Edu_Card_${side}_${name}_${await cardNumber(s)}.png`;
}

export async function downloadCardSide(s: StudentCardData, side: 'Front' | 'Back', brand?: CardBrand | null): Promise<void> {
  const blob = await cardPng(side === 'Front' ? await drawCardFront(s, brand) : await drawCardBack());
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = await cardFileName(s, side);
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/**
 * The pages to print, sized in millimetres so nothing is scaled.
 *   A4    front and back side by side, five students a page, with cut lines
 *   CR80  one card face per page, for a card printer
 */
export async function cardPrintHtml(students: StudentCardData[], paper: 'A4' | 'CR80', brand?: CardBrand | null): Promise<string> {
  const back = (await drawCardBack()).toDataURL('image/png');
  const fronts: string[] = [];
  for (const s of students) fronts.push((await drawCardFront(s, brand)).toDataURL('image/png'));
  const size = `width:${CARD_MM.w}mm;height:${CARD_MM.h}mm;`;
  const face = (src: string) => `<img class="face" src="${src}" alt="">`;
  const pages: string[] = [];
  if (paper === 'CR80') fronts.forEach((f) => pages.push(`<section>${face(f)}</section>`, `<section>${face(back)}</section>`));
  else {
    for (let i = 0; i < fronts.length; i += 5) {
      pages.push(`<section>${fronts.slice(i, i + 5).map((f) => `<div class="pair">${face(f)}${face(back)}</div>`).join('')}</section>`);
    }
  }
  return `<!doctype html><html lang="ar"><head><meta charset="utf-8"><title>NexoraEdu Student Card</title><style>
  @page { size: ${paper === 'A4' ? 'A4 portrait' : `${CARD_MM.w}mm ${CARD_MM.h}mm`}; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; }
  section { break-after: page; ${paper === 'A4' ? 'padding: 10mm 19.4mm 0;' : `${size}overflow:hidden;`} }
  section:last-child { break-after: auto; }
  .face { display: block; ${size} }
  .pair { display: flex; width: ${CARD_MM.w * 2}mm; margin-bottom: 1.5mm; outline: 0.1mm dashed #94a3b8; }
</style></head><body>${pages.join('')}</body></html>`;
}

export async function printCards(students: StudentCardData[], paper: 'A4' | 'CR80' = 'A4', brand?: CardBrand | null): Promise<void> {
  const html = await cardPrintHtml(students, paper, brand);
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  if (!win) {
    frame.remove();
    throw new Error('print');
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  await Promise.all(Array.from(win.document.images, (i) => i.decode().catch(() => undefined)));
  win.addEventListener('afterprint', () => window.setTimeout(() => frame.remove(), 1000));
  win.focus();
  win.print();
  window.setTimeout(() => frame.remove(), 60_000);
}
````

### `web-teacher/src/lib/groups.ts`

````ts
import type { AttendanceSessionDoc, AttendanceSessionEntry, Student } from '../types/models';

/**
 * One student record can be in several groups. `groupIds` / `groupNames` are parallel lists, the first one is the main
 * group and equals `groupName`. Inside a class screen a student appears once per group: such a row is the same record
 * with `groupId` and `groupName` of that group (`GroupRow`).
 */
export const NO_GROUP = 'بدون مجموعة';
export const ALL_GROUPS = 'الكل';

export interface GroupRef {
  id: string;
  name: string;
}
export type GroupRow = Student & { groupId: string | null; rowKey: string };

export const cleanGroupName = (v: string) => v.trim().replace(/\s+/g, ' ').slice(0, 60);

const ids = new Map<string, Promise<string>>();
/** Same id as `groupIdFor` in functions/enrollment.js. */
export function groupIdFor(teacherId: string, name: string): Promise<string> {
  const key = `${teacherId}:${cleanGroupName(name)}`;
  let id = ids.get(key);
  if (!id) {
    id = crypto.subtle
      .digest('SHA-256', new TextEncoder().encode(key))
      .then((buf) => `g${Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 20)}`);
    ids.set(key, id);
  }
  return id;
}

/** Fills the group lists of a record the server has not completed yet (just created, or saved by an older app). */
export async function withGroups<T extends { teacherId: string; groupName: string; groupIds?: string[]; groupNames?: string[] }>(s: T): Promise<T> {
  if (Array.isArray(s.groupIds) && Array.isArray(s.groupNames) && s.groupIds.length === s.groupNames.length) return s;
  const names = s.groupName && s.groupName !== NO_GROUP ? [s.groupName] : [];
  return { ...s, groupNames: names, groupIds: await Promise.all(names.map((n) => groupIdFor(s.teacherId, n))) };
}

export function groupsOf(s: Partial<Pick<Student, 'groupIds' | 'groupNames'>>): GroupRef[] {
  return (s.groupNames ?? []).map((name, i) => ({ name, id: s.groupIds?.[i] ?? '' }));
}

export function namesOf(s: Pick<Student, 'groupName' | 'groupNames'>): string[] {
  return s.groupNames ?? (s.groupName ? [s.groupName] : []);
}

export const inGroup = (s: Pick<Student, 'groupName' | 'groupNames'>, group: string) => group === ALL_GROUPS || namesOf(s).includes(group);

export const groupsLabel = (s: Pick<Student, 'groupName' | 'groupNames'>) => namesOf(s).join('، ') || NO_GROUP;

export function rowFor(s: Student, group: GroupRef | null): GroupRow {
  return { ...s, groupId: group?.id || null, groupName: group?.name ?? s.groupName, rowKey: `${s.id}_${group?.id ?? ''}` };
}

/** One row per student and group; with a group chosen, only that group's rows. */
export function groupRows(students: Student[], group: string = ALL_GROUPS): GroupRow[] {
  return students.flatMap((s) => {
    const mine = groupsOf(s).filter((g) => group === ALL_GROUPS || g.name === group);
    if (mine.length) return mine.map((g) => rowFor(s, g));
    return group === ALL_GROUPS ? [rowFor(s, null)] : [];
  });
}

/**
 * Where the attendance of a row is stored. Days recorded before groups had their own entry keep their old key (the
 * student id alone), so an old day is still read and corrected in place.
 */
export function attendanceSlot(
  session: Pick<AttendanceSessionDoc, 'entries'> | null | undefined,
  row: { id: string; groupId?: string | null; groupName: string }
): { key: string; groupId: string | null; entry: AttendanceSessionEntry | undefined } {
  const old = session?.entries[row.id];
  if (old && !old.groupId && (!row.groupId || old.groupName === row.groupName)) return { key: row.id, groupId: null, entry: old };
  const key = row.groupId ? `${row.id}_${row.groupId}` : row.id;
  return { key, groupId: row.groupId || null, entry: session?.entries[key] };
}

export const attendanceDocId = (studentId: string, dateKey: string, groupId: string | null) =>
  `${studentId}_${dateKey}${groupId ? `_${groupId}` : ''}`;
````

### `web-teacher/src/lib/dailyLimits.ts`

````ts
import { arrayUnion, doc, getDoc, serverTimestamp, type WriteBatch } from 'firebase/firestore';
import { db } from './firebase';

/**
 * Daily usage limits of the free trial. firestore.rules rejects a limited write unless the
 * same batch lists it in daily_usage/{teacherId} for today (Cairo); this adds that entry and
 * turns a full quota into a readable message before the rules refuse the batch.
 */
export interface DailyLimits {
  students: number;
  attendance: number;
  payments: number;
  examResults: number;
}

export const DEFAULT_DAILY_LIMITS: DailyLimits = {
  students: 10,
  attendance: 60,
  payments: 30,
  examResults: 60,
};

export type DailyUsageKind = 'students' | 'attendance' | 'payments' | 'exams';

const KINDS: Record<DailyUsageKind, { limit: keyof DailyLimits; label: string }> = {
  students: { limit: 'students', label: 'طلاب جدد' },
  attendance: { limit: 'attendance', label: 'تسجيلات حضور' },
  payments: { limit: 'payments', label: 'دفعات' },
  exams: { limit: 'examResults', label: 'درجات امتحانات' },
};

/** Attendance can be recorded for this many different dates within one day. */
const MAX_ATTENDANCE_DATES = 4;

export class DailyLimitError extends Error {}

export function cairoDayKey(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** No-op for paid plans. `dateKey` is the attendance date (attendance only). */
export async function addDailyUsage(
  batch: WriteBatch,
  params: {
    teacherId: string;
    planId?: string | null;
    kind: DailyUsageKind;
    /** One id, or several for a bulk write. */
    id: string | string[];
    dateKey?: string;
  }
): Promise<void> {
  const { teacherId, planId, kind, id, dateKey } = params;
  if (planId !== 'starter') return;
  const ids = Array.isArray(id) ? id : [id];
  if (ids.length === 0) return;

  const day = cairoDayKey();
  const ref = doc(db, 'daily_usage', teacherId);
  const [usageSnap, planSnap] = await Promise.all([
    getDoc(ref).catch(() => null),
    getDoc(doc(db, 'platform_plans', 'starter')).catch(() => null),
  ]);
  // yesterday's lists are dropped by overwriting the document
  const sameDay = usageSnap?.data()?.day === day;
  const usage = sameDay ? usageSnap!.data()! : {};
  const limit: number =
    planSnap?.data()?.dailyLimits?.[KINDS[kind].limit] ?? DEFAULT_DAILY_LIMITS[KINDS[kind].limit];

  const byDate: Record<string, string[]> = usage.attendance ?? {};
  const listed: string[] = kind === 'attendance' ? byDate[dateKey!] ?? [] : usage[kind] ?? [];
  const fresh = ids.filter((x) => !listed.includes(x));
  if (fresh.length === 0) {
    // already counted today
  } else {
    const used = kind === 'attendance' ? Object.values(byDate).flat().length : listed.length;
    if (used + fresh.length > limit) {
      throw new DailyLimitError(
        `وصلت للحد اليومي في الباقة التجريبية: ${limit} ${KINDS[kind].label} في اليوم. حاول بكرة أو رقّي الباقة.`
      );
    }
    if (kind === 'attendance' && !byDate[dateKey!] && Object.keys(byDate).length >= MAX_ATTENDANCE_DATES) {
      throw new DailyLimitError(
        `الباقة التجريبية تسمح بتسجيل حضور ${MAX_ATTENDANCE_DATES} تواريخ مختلفة فقط في اليوم. حاول بكرة أو رقّي الباقة.`
      );
    }
  }

  batch.set(
    ref,
    {
      teacherId,
      day,
      [kind]: kind === 'attendance' ? { [dateKey!]: arrayUnion(...ids) } : arrayUnion(...ids),
      updatedAt: serverTimestamp(),
    },
    { merge: sameDay }
  );
}
````

### `web-teacher/src/lib/pushNotifications.ts`

````ts
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { app, db } from './firebase';

export interface PushContext {
  uid: string;
  role: 'TEACHER' | 'ASSISTANT';
  ownerUid: string;
}

const DEFAULT_VAPID_KEY =
  'BMgsEcJAejXT0VMd6bzaABaE3vQYNlBvGFM9AkGdq462csZNCwkk1RBDlEh0PCLgMKTLOdPwA9l5Xqfm60m6K10';

export const VAPID_KEY = (
  (import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined) || DEFAULT_VAPID_KEY
).trim();

const DEVICE_ID_STORAGE_KEY = 'nexora_push_device_id';

export function hasVapidKey(): boolean {
  return VAPID_KEY.length > 0;
}

function getOrCreateDeviceId(): string {
  const randomAlnum = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]
    ).join('');

  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[A-Za-z0-9]{8,24}$/.test(existing)) return existing;
    const fresh = randomAlnum();
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return randomAlnum();
  }
}

export async function registerPushToken(
  ctx: PushContext
): Promise<{ ok: boolean; reason?: string }> {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return { ok: false, reason: 'unsupported' };
  }
  if (Notification.permission !== 'granted') {
    return { ok: false, reason: 'permission-not-granted' };
  }
  if (!VAPID_KEY) {
    return { ok: false, reason: 'missing-vapid' };
  }
  const supported = await isSupported().catch(() => false);
  if (!supported) {
    return { ok: false, reason: 'messaging-unsupported' };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: reg,
    });
    if (!token) {
      return { ok: false, reason: 'empty-token' };
    }

    const deviceId = getOrCreateDeviceId();
    const tokenDocId = `${ctx.uid}_${deviceId}`;
    await setDoc(doc(db, 'push_tokens', tokenDocId), {
      uid: ctx.uid,
      token,
      role: ctx.role,
      ownerUid: ctx.ownerUid,
      userAgent: navigator.userAgent.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'token-error',
    };
  }
}

export function subscribeForegroundPush(
  onReceive: (payload: { title: string; body: string; url?: string }) => void
): () => void {
  let active = true;
  let unsub: (() => void) | null = null;

  void isSupported()
    .then((ok) => {
      if (!ok || !active) return;
      const messaging = getMessaging(app);
      unsub = onMessage(messaging, (msg) => {
        const title = msg.data?.title || msg.notification?.title || 'NexoraEdu';
        const body = msg.data?.body || msg.notification?.body || '';
        const url = msg.data?.url;
        if (title || body) {
          onReceive({ title, body, url });
        }
      });
    })
    .catch(() => undefined);

  return () => {
    active = false;
    if (unsub) unsub();
  };
}
````

### `web-teacher/src/lib/utils.ts`

````ts
import { parseCardId } from './studentCard';
import type { Student } from '../types/models';

export function todayDateKey(): string {
  // the server counts Cairo days, whatever the clock of this device says
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
}

export function currentMonthKey(): string {
  return todayDateKey().slice(0, 7);
}

export function formatCurrency(amount: number, currency = 'ج.م'): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const label = currency === 'EGP' ? 'ج.م' : currency;
  return `${num.toLocaleString('en-US', { maximumFractionDigits: 0 })} ${label}`;
}

export function formatDateDMY(input?: string | Date | null): string {
  if (!input) return '—';
  const d = input instanceof Date ? input : new Date(/^\d{4}-\d{2}-\d{2}$/.test(input) ? `${input}T12:00:00Z` : input);
  if (Number.isNaN(d.getTime())) return String(input);
  // the day in Cairo, whatever the time zone of the phone: 26 ديسمبر 2026
  return d.toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' });
}

const AR_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export function formatMonthYearAr(monthKey?: string | null): string {
  if (!monthKey) return '';
  const m = String(monthKey).match(/^(\d{4})-(\d{2})$/);
  if (!m) return String(monthKey);
  const idx = Number(m[2]) - 1;
  if (idx < 0 || idx > 11) return String(monthKey);
  return `${AR_MONTHS[idx]} ${m[1]}`;
}

export function normalizeArabicName(input: string): string {
  return input
    .trim()
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip tashkeel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

/** "أ. <name>", unless the name already carries its own title. */
export function withTitle(name?: string | null): string {
  const clean = (name || '').trim();
  return /^(?:[أا]\s*[./]|[دم]\s*[./]|مستر|مس\s|ميس\s|الأستاذ|الاستاذ|سنتر|مركز|(?:mr|mrs|ms|dr)\b)/i.test(clean)
    ? clean
    : `أ. ${clean}`;
}

export function generateCode(prefix: 'TCH' | 'AST' | 'STU' | 'PAR'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  // 32 symbols, so a byte maps onto them without bias
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const out = Array.from(bytes, (b) => chars[b % chars.length]).join('');
  return `${prefix}-${out}`;
}

export interface ParsedFaslyQr {
  /** v1 only: the student's record id in one specific teacher's workspace. */
  studentId: string | null;
  /** v1 only: that teacher. null for v2, which is valid in any workspace the student belongs to. */
  teacherId: string | null;
  studentUid: string | null;
  joinCode: string;
  /** The permanent card number (lib/studentCard.ts), on every card printed since 2026-12. */
  cardId?: string | null;
}

export function parseFaslyQrPayload(raw: string): ParsedFaslyQr | null {
  const trimmed = raw.trim();
  const version = trimmed.startsWith('FASLY_QR|v2|') ? 2 : trimmed.startsWith('FASLY_QR|v1|') ? 1 : 0;
  if (!version) {
    const cardId = parseCardId(trimmed);
    if (cardId) return { studentId: null, teacherId: null, studentUid: null, joinCode: '', cardId };
    // the code printed under the student's name (STU-…) typed by hand when the camera is not available
    const code = trimmed.toUpperCase().replace(/\s+/g, '');
    if (/^STU-[A-Z0-9]{6,16}$/.test(code)) {
      return { studentId: null, teacherId: null, studentUid: null, joinCode: code, cardId: null };
    }
    return null;
  }
  const parts = trimmed.split('|').slice(2);
  const map: Record<string, string> = {};
  for (const p of parts) {
    const eqIdx = p.indexOf('=');
    if (eqIdx > 0) {
      map[p.slice(0, eqIdx)] = p.slice(eqIdx + 1);
    }
  }
  const uid = map.uid && map.uid !== 'PENDING' ? map.uid : null;
  if (version === 2) {
    if (!uid) return null;
    return { studentId: null, teacherId: null, studentUid: uid, joinCode: '' };
  }
  if (!map.sid || !map.tid) return null;
  return {
    studentId: map.sid,
    teacherId: map.tid,
    studentUid: uid,
    joinCode: map.code || '',
  };
}

/** An Egyptian mobile written with the country code (+20, 0020 or 20) as 01xxxxxxxxx; anything else stays as it is. */
export const localMobile = (v: string) => v.replace(/^\s*(?:\+|00)?20[\s-]*(?=1[0125](?:[\s-]*\d){8}\s*$)/, '0');

export function openWhatsApp(phone: string | null | undefined, message: string): void {
  let digits = (phone || '')
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^01\d{9}$/.test(digits)) digits = `2${digits}`;
  else if (/^1[0125]\d{8}$/.test(digits)) digits = `20${digits}`;
  // no phone on file: WhatsApp lets the teacher pick the contact
  if ((phone || '').trim() && digits.length < 11) {
    window.alert('رقم الهاتف غير صالح');
    return;
  }
  window.open(`https://wa.me/${digits}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
}

export function safeHttpsUrl(raw: string | null | undefined): string | null {
  try {
    const u = new URL((raw || '').trim());
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Prevents Excel/CSV formula injection when cells start with =, +, -, @, tab, or CR. */
export function sanitizeSpreadsheetCell(value: string | number | null | undefined): string | number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const str = String(value ?? '');
  if (/^[\t\r\n ]*[=+\-@]/.test(str)) return `'${str}`;
  return str;
}

const escapeHtml = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/**
 * Prints a data table (not the on-screen page). Renders an RTL report in a hidden iframe and opens
 * the print dialog, so the PDF/printout holds every row regardless of scrolling or layout.
 */
export function printTable(title: string, headers: string[], rows: (string | number)[][], subtitle = ''): void {
  const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif; color: #0f172a; margin: 0; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  p { margin: 0 0 12px; color: #475569; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: right; }
  th { background: #10B981; color: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  tr { page-break-inside: avoid; }
  thead { display: table-header-group; }
  tbody tr:nth-child(even) td { background: #f1f5f9; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
</style></head><body>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(subtitle)}${subtitle ? ' — ' : ''}عدد الصفوف: ${rows.length}</p>
<table><thead><tr><th>#</th>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
<tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>
</body></html>`;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const doc = frame.contentWindow?.document;
  if (!doc || !frame.contentWindow) {
    frame.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  const win = frame.contentWindow;
  const cleanup = () => window.setTimeout(() => frame.remove(), 1000);
  win.addEventListener('afterprint', cleanup);
  window.setTimeout(() => {
    win.focus();
    win.print();
    // Safari does not always fire afterprint; remove the frame later regardless
    window.setTimeout(() => frame.remove(), 60_000);
  }, 250);
}

export async function exportXlsx(
  filename: string,
  headers: string[],
  rows: (string | number)[][],
  sheetName = 'Sheet1'
): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName.slice(0, 31), { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  ws.addRow(headers.map(sanitizeSpreadsheetCell));
  rows.forEach((r) => ws.addRow(r.map(sanitizeSpreadsheetCell)));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF10B981' } };
  head.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.columns.forEach((col, i) => {
    const longest = Math.max(
      String(headers[i] ?? '').length,
      ...rows.map((r) => String(r[i] ?? '').length)
    );
    col.width = Math.min(Math.max(longest + 4, 12), 50);
  });
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}



/** Every parent account linked to a student. */
export function guardianUidsOf(s: { guardianUid?: string | null; guardianUids?: string[] }): string[] {
  return Array.from(new Set([...(s.guardianUids ?? []), s.guardianUid].filter((u): u is string => Boolean(u))));
}

/** Common spelling slip in subject names: الانجليزية -> الإنجليزية. Same rule as web-student/seo/public-text.mjs. */
export const tidyArabic = (value: string): string => value.replace(/انجليزي/g, 'إنجليزي').replace(/\s+/g, ' ').trim();
````

## C. Student / parent data layer

### `web-student/src/lib/accountApi.ts`

````ts
import type { SessionChange } from './sessions';
import { httpsCallable } from 'firebase/functions';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db, functions } from './firebase';
import type { ReviewStatus } from './directPayApi';
import { withVerifiedEmailRetry } from './emailVerificationApi';

/**
 * The signed-in student / parent account. One `student_dashboards` document per teacher record (written by the server,
 * see functions/dashboards.js), so opening the page costs one read per teacher. Everything here is read-only.
 */
export interface DashCharge {
  monthKey: string;
  monthLabel: string;
  groupName: string;
  /** A paid group charge of the earlier design, kept for its receipt. */
  extraGroup: boolean;
  originalAmount: number;
  discount: number;
  amount: number;
  status: 'PAID' | 'UNPAID';
  method: string | null;
  paidDate: string | null;
  receiptNumber: string | null;
  /** The receipt the student sent for this month, if any. */
  review?: { id: string; status: ReviewStatus; reason: string | null };
}
export interface DashAttendance {
  dateKey: string;
  groupName: string;
  status: string;
  checkIn: string | null;
  checkOut: string | null;
}
export interface DashExam {
  title: string;
  score: number;
  max: number;
  date: string;
  groupName: string;
  notes: string | null;
}
export interface TeacherRecord {
  studentId: string;
  teacherId: string;
  studentUid: string | null;
  studentName: string;
  /** Empty when a parent is linked, because they read the same record. The student gets it with the agenda. */
  studentCode: string;
  /** The permanent card number; the same on every record of one student. */
  cardId?: string | null;
  /** false when this teacher stopped the student. The history stays. */
  active?: boolean;
  teacherName: string;
  subject: string;
  gradeLevel: string;
  groups: { id: string; name: string }[];
  monthlyFee: number;
  currency: string;
  charges?: Record<string, DashCharge>;
  attendance?: Record<string, DashAttendance>;
  exams?: Record<string, DashExam>;
  /** Online exams handed in whose grade is not published yet: the day of each. */
  submitted?: Record<string, string>;
}
export interface Person {
  /** 'self' for the student's own account, otherwise the child id the parent confirmed. */
  id: string;
  name: string;
  self: boolean;
  records: TeacherRecord[];
}
interface ChildLink {
  studentId: string;
  childId: string;
  studentName: string;
}

async function childLinks(uid: string): Promise<ChildLink[]> {
  const snap = await getDocs(query(collection(db, 'guardian_students'), where('guardianUid', '==', uid)));
  return snap.docs.map((d) => d.data() as ChildLink & { status: string }).filter((l) => l.status === 'ACTIVE');
}

/** Children this parent already follows, one entry per child. */
export async function fetchChildren(uid: string): Promise<{ id: string; name: string }[]> {
  const byId = new Map<string, string>();
  (await childLinks(uid)).forEach((l) => byId.has(l.childId) || byId.set(l.childId, l.studentName));
  return Array.from(byId, ([id, name]) => ({ id, name }));
}

/** One card per person, whatever the number of teachers; null without a real enrolment. */
export function cardOf(records: TeacherRecord[]) {
  const r = records.find((x) => x.cardId) ?? records[0];
  if (!r) return null;
  const live = records.find((x) => x.active !== false) ?? r;
  return { id: r.studentId, teacherId: r.teacherId, fullName: live.studentName, gradeLevel: live.gradeLevel, cardId: r.cardId, studentUid: r.studentUid };
}

export async function fetchPeople(uid: string): Promise<Person[]> {
  const dash = collection(db, 'student_dashboards');
  const [own, followed, links] = await Promise.all([
    getDocs(query(dash, where('studentUid', '==', uid))),
    getDocs(query(dash, where('guardianUids', 'array-contains', uid))),
    childLinks(uid),
  ]);
  const people = new Map<string, Person>();
  const add = (id: string, self: boolean, r: TeacherRecord) => {
    const p = people.get(id) ?? { id, self, name: r.studentName, records: [] };
    p.records.push(r);
    people.set(id, p);
  };
  own.docs.forEach((d) => add('self', true, d.data() as TeacherRecord));
  const childOf = new Map(links.map((l) => [l.studentId, l.childId]));
  followed.docs.forEach((d) => {
    const r = d.data() as TeacherRecord;
    add(childOf.get(r.studentId) ?? r.studentId, false, r);
  });
  return Array.from(people.values());
}

/** A message from a teacher to one group or to all students. */
export interface TeacherMessage {
  id: string;
  title: string;
  body: string;
  groupName: string;
  sender: string;
  at: number;
}
export interface Agenda {
  /** The student's own code; empty for a parent. */
  studentCode?: string;
  schedule: { id: string; groupName: string; dayOfWeek: string; startTime: string; endTime: string | null; location: string | null; notes: string | null }[];
  materials: { id: string; groupName: string; type: string; title: string; description: string | null; url: string | null; dueDate: string | null }[];
  /** Classes cancelled or added on one day, from today on. */
  changes?: SessionChange[];
  messages?: TeacherMessage[];
}
const AGENDA_TTL_MS = 10 * 60 * 1000;
const agendas = new Map<string, { at: number; data: Promise<Agenda> }>();
/** Schedule and homework of one teacher record, kept for ten minutes so moving between sections reads nothing. */
export function fetchAgenda(studentId: string, fresh = false): Promise<Agenda> {
  const kept = agendas.get(studentId);
  if (!fresh && kept && Date.now() - kept.at < AGENDA_TTL_MS) return kept.data;
  const data = httpsCallable<{ studentId: string }, Agenda>(functions, 'getStudentAgenda')({ studentId }).then((r) => r.data);
  agendas.set(studentId, { at: Date.now(), data });
  data.catch(() => agendas.delete(studentId));
  return data;
}

export interface InvitePreview {
  kind: 'STUDENT' | 'GUARDIAN';
  studentName: string;
  teacherName: string;
  subject: string;
  groups: string[];
  alreadyLinked: boolean;
}
export const previewInvite = async (token: string) =>
  (await httpsCallable<{ token: string }, InvitePreview>(functions, 'previewInvite')({ token })).data;

export async function redeemInvite(kind: InvitePreview['kind'], token: string, childId?: string): Promise<void> {
  const name = kind === 'STUDENT' ? 'redeemStudentInviteLink' : 'redeemGuardianInviteLink';
  const fn = httpsCallable<{ token: string; childId?: string }, { ok: boolean }>(functions, name);
  await withVerifiedEmailRetry(() => fn({ token, ...(childId ? { childId } : {}) }));
}

/** The invitation being opened, so confirming the email address in another tab leads back to it. */
const PENDING_KEY = 'nexora_pending_invite';
export const pendingInvite = {
  get: () => {
    try {
      return localStorage.getItem(PENDING_KEY) ?? '';
    } catch {
      return '';
    }
  },
  set: (token: string) => {
    try {
      if (token) localStorage.setItem(PENDING_KEY, token);
      else localStorage.removeItem(PENDING_KEY);
    } catch {
      // storage is off: the link in WhatsApp still works
    }
  },
};
export const inviteHref = (token: string) => `/invite?token=${encodeURIComponent(token)}`;
````

### `web-student/src/lib/portalApi.ts`

````ts
import { functions } from './firebase';
import { httpsCallable } from 'firebase/functions';
import type { TeacherMessage } from './accountApi';
import { errorCode, withRetry } from './callErrors';

/**
 * Student / parent portal read-model.
 *
 * Existing student data requires an authenticated teacher/assistant (and phones are AES-encrypted),
 * so the portal cannot query `students` directly. Instead the teacher client publishes a small,
 * PII-free snapshot to `portal_cards/{proofId}` where
 *   proofId = SHA-256("nexora-portal:" + studentCode + ":" + last10DigitsOfPhone).
 * Rules allow only a single `get` on that id (never `list`), so a card can only be opened by someone
 * who knows BOTH the student code and a registered phone number.
 */

export interface PortalSub {
  amount: number;
  original?: number;
  discount?: number;
  status: 'PAID' | 'UNPAID';
  paidDate?: string | null;
  receipt?: string | null;
  /** The receipt the student sent for this month, while the teacher has not confirmed it. */
  review?: string | null;
  /** Why the teacher refused it. */
  reason?: string | null;
  method?: string | null;
  /** Set only on a paid group charge of the earlier design, kept for its receipt. */
  group?: string | null;
}
export interface PortalAttendance {
  group?: string | null;
  status: string;
  checkIn?: string | null;
  checkOut?: string | null;
}
export interface PortalExam {
  title: string;
  score: number;
  max: number;
  date: string;
}
export interface PortalCard {
  teacherId: string;
  studentId: string;
  /** Empty for a parent: it is the student's own login. */
  studentCode: string;
  studentName: string;
  teacherName?: string;
  subject?: string;
  groupName?: string;
  groupNames?: string[];
  gradeLevel?: string;
  /** The student's account id; drives the attendance QR that works with every teacher. */
  studentUid?: string | null;
  /** The permanent number on the attendance card. */
  cardId?: string | null;
  monthlyFee?: number;
  currency?: string;
  schedule?: string[];
  subs?: Record<string, PortalSub>;
  attendance?: Record<string, PortalAttendance>;
  exams?: Record<string, PortalExam>;
  /** Online exams handed in whose grade is not published yet: the day of each. */
  submitted?: Record<string, string>;
  messages?: TeacherMessage[];
  role?: 'STUDENT' | 'PARENT';
  readOnly?: boolean;
  /** false when the teacher stopped the student. */
  active?: boolean;
  updatedAt?: { _seconds?: number } | null;
}

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Digits only, Arabic/Persian digits folded, last 10 digits (drops +20 / 0). null if too short. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : null;
}

export async function resolveParentMagicLink(token: string): Promise<PortalCard | null> {
  const fn = httpsCallable<{ token: string }, PortalCard>(functions, 'resolveParentMagicLink');
  try {
    return (await withRetry(() => fn({ token }))).data;
  } catch (error) {
    if (['not-found', 'invalid-argument'].includes(errorCode(error))) return null;
    throw error;
  }
}

export async function fetchPortalCard(code: string, phone: string): Promise<PortalCard | null> {
  const lookup = httpsCallable<{ code: string; phone: string; retryOf?: string }, PortalCard>(functions, 'lookupStudentPortal');
  try {
    const result = await withRetry((retryOf) => lookup({ code, phone, ...(retryOf ? { retryOf } : {}) }));
    return result.data;
  } catch (error) {
    if (['not-found', 'invalid-argument'].includes(errorCode(error))) return null;
    throw error;
  }
}
````

### `web-student/src/lib/examApi.ts`

````ts
import { httpsCallable } from 'firebase/functions';
import { functions as fns } from './firebase';

/**
 * Student-side online exam calls.
 * Primary identity: signed-in Firebase Auth session (Google/Email) verified server-side against `student.studentUid`.
 * Fallback identity: legacy STUDENT code (`STU-...`) + phone. The server owns time, shuffling and grading.
 */

const call = <I, O>(name: string) => httpsCallable<I, O>(fns, name);

export interface ExamIdentity {
  code?: string;
  phone?: string;
  /** When true, the server identifies the student from `request.auth.uid` (no phone required). */
  useSession?: boolean;
  studentId?: string;
  teacherId?: string;
}

export type ExamAttemptStatus = 'not_started' | 'in_progress' | 'submitted';

export interface ExamResultView {
  status: string;
  submitReason: 'manual' | 'auto_timeout' | 'auto_violations' | null;
  flagged: boolean;
  pendingManualGrading: boolean;
  score: number | null;
  maxScore: number | null;
  /** The teacher hides scores (or until the exam closes). */
  resultHidden?: boolean;
  resultsAvailableAt?: number | null;
  /** Present only when the teacher enabled showCorrectAnswers and the results are visible. */
  review?: ExamReviewItem[] | null;
}

export interface ExamReviewItem {
  id: string;
  type: ExamQuestionType;
  prompt: string;
  number: number | null;
  options: string[] | null;
  imageUrl: string | null;
  given: string;
  correctAnswer: string | null;
  explanation: string | null;
  correct: boolean | null;
  /** null: an essay whose grade is only known as part of all the essays together */
  earned: number | null;
  points: number;
}

export type ExamQuestionType = 'mcq' | 'tf' | 'short_answer' | 'essay';

export interface StudentExamItem {
  examId: string;
  title: string;
  subject: string;
  durationMinutes: number;
  questionCount: number;
  mode?: 'bank' | 'sheet';
  startsAt: number | null;
  endsAt: number | null;
  window: 'not_started' | 'open' | 'ended';
  antiCheatEnabled: boolean;
  maxViolations: number;
  status: ExamAttemptStatus;
  expiresAt: number | null;
  result: ExamResultView | null;
}

export interface ExamQuestion {
  id: string;
  type: ExamQuestionType;
  points: number;
  prompt: string;
  options: string[] | null;
  /** Sheet exams: the printed question number. */
  number?: number;
  imageUrl?: string | null;
}

export interface ExamSheetFile {
  url: string;
  mime: string;
  name: string;
}

export interface StartedExam {
  serverNow: number;
  examId: string;
  /** The record sitting the exam: brothers and sisters can share one device and one account. */
  studentId?: string;
  title: string;
  mode?: 'bank' | 'sheet';
  sheetFiles?: ExamSheetFile[];
  expiresAt: number;
  startedAt: number;
  antiCheatEnabled: boolean;
  maxViolations: number;
  violationsCount: number;
  answers: Record<string, string>;
  studentName: string;
  questions: ExamQuestion[];
}

export interface ViolationReply {
  serverNow: number;
  violationsCount: number;
  maxViolations: number;
  flagged: boolean;
  finalized: boolean;
  result: ExamResultView | null;
}

export async function listStudentExams(id: ExamIdentity) {
  const r = await call<ExamIdentity, { serverNow: number; exams: StudentExamItem[]; featureDisabled?: boolean }>('listStudentExams')(id);
  return r.data;
}

export async function startExamAttempt(id: ExamIdentity, examId: string) {
  const r = await call<ExamIdentity & { examId: string }, StartedExam>('startExamAttempt')({ ...id, examId });
  return r.data;
}

export async function logExamViolation(id: ExamIdentity, examId: string, type: string, answers: Record<string, string>) {
  const r = await call<ExamIdentity & { examId: string; type: string; answers: Record<string, string> }, ViolationReply>(
    'logExamViolation'
  )({ ...id, examId, type, answers });
  return r.data;
}

/** Keeps the answers on the server while the student is still writing. */
export async function saveExamAnswers(id: ExamIdentity, examId: string, answers: Record<string, string>) {
  const r = await call<ExamIdentity & { examId: string; answers: Record<string, string> }, { saved: boolean; serverNow: number }>(
    'saveExamAnswers'
  )({ ...id, examId, answers });
  return r.data;
}

export async function submitExamAttempt(
  id: ExamIdentity,
  examId: string,
  answers: Record<string, string>,
  reason?: 'timeout' | 'violations'
) {
  const r = await call<
    ExamIdentity & { examId: string; answers: Record<string, string>; reason?: string },
    ExamResultView & { serverNow: number }
  >('submitExamAttempt')({ ...id, examId, answers, reason });
  return r.data;
}

/** Teacher / assistant (signed in): approve an attempt that had essay questions. */
export async function approveExamAttempt(attemptId: string, essayScore: number) {
  const r = await call<{ attemptId: string; essayScore: number }, { score: number; maxScore: number; published?: boolean }>('approveExamAttempt')({
    attemptId,
    essayScore,
  });
  return r.data;
}

/** Teacher / assistant: release scores of a hidden / after-close exam to exam_results. */
export async function publishExamResults(examId: string) {
  const r = await call<{ examId: string }, { published: number }>('publishExamResults')({ examId });
  return r.data;
}

export function examErrorMessage(e: unknown): string {
  const m = (e as { message?: string } | null)?.message;
  // callable errors arrive as "internal"/"permission-denied" with the Arabic server message when we threw it
  return m && /[\u0600-\u06FF]/.test(m) ? m : navigator.onLine === false ? 'مفيش اتصال بالإنترنت. راجع الشبكة وجرّب تاني.' : 'السيرفر ما ردّش دلوقتي. استنى دقيقة وجرّب تاني.';
}
````

### `web-student/src/lib/marketplaceApi.ts`

````ts
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase';
import { welcomeSeenHere } from './welcome';
import { withVerifiedEmailRetry } from './emailVerificationApi';
import { publicOnly, type OfferingSummary } from './offerings';
import { tidyArabic } from '../../seo/public-text.mjs';
import {
  DEFAULT_MARKETPLACE_SETTINGS,
  type EnrollmentRequest,
  type MarketplaceSettings,
  type PaymentMethod,
  type PublicOffering,
  type PublicTeacher,
} from '../types/marketplace';

const FRESH_MS = 5 * 60_000;

/** Keeps a public answer for a few minutes, so moving between pages neither waits nor reads it again. A failure is not kept. */
function remember<T>(load: () => Promise<T>): () => Promise<T> {
  let kept: { at: number; value: Promise<T> } | null = null;
  return () => {
    if (!kept || Date.now() - kept.at > FRESH_MS) {
      const entry = { at: Date.now(), value: load() };
      kept = entry;
      entry.value.catch(() => {
        if (kept === entry) kept = null;
      });
    }
    return kept.value;
  };
}

export const fetchMarketplaceSettings = remember(async (): Promise<MarketplaceSettings> => {
  const snap = await getDoc(doc(db, 'platform_settings', 'marketplace'));
  if (!snap.exists()) return { ...DEFAULT_MARKETPLACE_SETTINGS };
  return { ...DEFAULT_MARKETPLACE_SETTINGS, ...(snap.data() as Partial<MarketplaceSettings>) };
});

const DIRECTORY_PAGE = 60;
type DirectoryPage = { teachers: PublicTeacher[]; next: QueryDocumentSnapshot | null };

/** Corrects common spelling slips in the subjects a teacher typed. */
const tidyTeacher = (t: PublicTeacher): PublicTeacher => ({ ...t, subjects: Array.from(new Set((t.subjects || []).map(tidyArabic))) });

/** One page of the directory; `next` starts the following one and is null after the last. */
async function loadTeachers(after?: QueryDocumentSnapshot): Promise<DirectoryPage> {
  const q = query(
    collection(db, 'public_teachers'),
    where('approvalStatus', '==', 'approved'),
    where('isPubliclyVisible', '==', true),
    // a teacher who hides the page only changes listingStatus
    where('listingStatus', '==', 'PUBLISHED'),
    ...(after ? [startAfter(after)] : []),
    limit(DIRECTORY_PAGE)
  );
  const snap = await getDocs(q);
  return {
    teachers: publicOnly(snap.docs.map((d) => tidyTeacher({ teacherId: d.id, ...(d.data() as Omit<PublicTeacher, 'teacherId'>) }))),
    next: snap.docs.length === DIRECTORY_PAGE ? snap.docs[snap.docs.length - 1] : null,
  };
}
const firstTeachers = remember(() => loadTeachers());
export const fetchPublishedTeachers = (after?: QueryDocumentSnapshot | null) => (after ? loadTeachers(after) : firstTeachers());

const OFFERINGS_KEY = 'nexora_open_groups';
type SavedOfferings = Record<string, { at: number; rows: OfferingSummary[] }>;
function savedOfferings(): SavedOfferings {
  try {
    return JSON.parse(sessionStorage.getItem(OFFERINGS_KEY) || '{}') as SavedOfferings;
  } catch {
    return {};
  }
}

/**
 * The open groups of the listed teachers, for "starts from" prices. One read per open group; the answer is kept
 * for a few minutes in this tab. The query matches what a visitor may list under firestore.rules.
 */
export async function fetchOpenOfferings(teacherIds: string[]): Promise<Record<string, OfferingSummary[]>> {
  const saved = savedOfferings();
  const missing = teacherIds.filter((id) => !saved[id] || Date.now() - saved[id].at > FRESH_MS);
  const chunks: string[][] = [];
  for (let i = 0; i < missing.length; i += 30) chunks.push(missing.slice(i, i + 30));
  const snaps = await Promise.all(
    chunks.map((ids) =>
      getDocs(
        query(
          collection(db, 'public_offerings'),
          where('teacherId', 'in', ids),
          where('teacherPublished', '==', true),
          where('isOpenForEnrollment', '==', true)
        )
      )
    )
  );
  for (const id of missing) saved[id] = { at: Date.now(), rows: [] };
  for (const o of publicOnly(snaps.flatMap((snap) => snap.docs.map((d) => d.data() as PublicOffering)))) {
    saved[o.teacherId]?.rows.push({
      teacherId: o.teacherId,
      deliveryMode: o.deliveryMode,
      billingCycle: o.billingCycle,
      price: o.price,
      onlinePrice: o.onlinePrice ?? null,
      offlinePrice: o.offlinePrice ?? null,
      locationLabel: o.locationLabel,
    });
  }
  try {
    sessionStorage.setItem(OFFERINGS_KEY, JSON.stringify(saved));
  } catch {
    // ignore storage restrictions
  }
  return Object.fromEntries(teacherIds.map((id) => [id, saved[id].rows]));
}

export async function fetchPublicTeacherById(teacherId: string): Promise<PublicTeacher | null> {
  // the rules refuse a hidden page: for a visitor it is the same as a page that does not exist
  const snap = await getDoc(doc(db, 'public_teachers', teacherId)).catch((e: { code?: string }) => {
    if (e?.code === 'permission-denied') return null;
    throw e;
  });
  if (!snap?.exists()) return null;
  return tidyTeacher({ teacherId: snap.id, ...(snap.data() as Omit<PublicTeacher, 'teacherId'>) });
}

export async function fetchTeacherOfferings(teacherId: string, onlyOpenPublic = false): Promise<PublicOffering[]> {
  const q = onlyOpenPublic
    ? query(
        collection(db, 'public_offerings'),
        where('teacherId', '==', teacherId),
        where('teacherPublished', '==', true),
        where('isOpenForEnrollment', '==', true),
        limit(50)
      )
    : query(collection(db, 'public_offerings'), where('teacherId', '==', teacherId), limit(50));
  const snap = await getDocs(q);
  const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PublicOffering, 'id'>) }));
  return onlyOpenPublic ? publicOnly(rows).map((o) => ({ ...o, subject: tidyArabic(o.subject), title: tidyArabic(o.title) })) : rows;
}

export async function fetchMyEnrollmentRequests(studentUid: string): Promise<EnrollmentRequest[]> {
  const q = query(
    collection(db, 'enrollment_requests'),
    where('studentUid', '==', studentUid),
    orderBy('createdAt', 'desc'),
    limit(30)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EnrollmentRequest, 'id'>) }));
}

/** This account's record with one teacher (one read), or null for a new student. */
export async function fetchOwnRecord(uid: string, teacherId: string): Promise<{ monthlyFee: number } | null> {
  const snap = await getDocs(query(collection(db, 'student_dashboards'), where('studentUid', '==', uid), where('teacherId', '==', teacherId), limit(1)));
  return snap.empty ? null : { monthlyFee: Number(snap.docs[0].data().monthlyFee) || 0 };
}

export async function submitEnrollmentRequestApi(input: {
  offeringId: string;
  studentName: string;
  studentPhone: string;
  guardianPhone?: string;
  gradeLevel?: string;
  selectedMode?: 'ONLINE' | 'OFFLINE';
  paymentMethod: PaymentMethod;
  paymentRef?: string;
  studentNote?: string;
}) {
  const fn = httpsCallable<typeof input, {
    requestId: string;
    status: string;
    totalAmount: number;
    platformFee: number;
    teacherPrice: number;
    currency: string;
    paymentStatus: string;
    checkoutUrl: string | null;
    forExistingStudent: boolean;
  }>(functions, 'submitEnrollmentRequest');
  const res = await withVerifiedEmailRetry(() => fn(input));
  return res.data;
}

export async function cancelEnrollmentRequestApi(requestId: string) {
  const fn = httpsCallable<{ requestId: string }, { ok: boolean }>(functions, 'cancelEnrollmentRequest');
  const res = await fn({ requestId });
  return res.data;
}

export async function saveStudentProfile(
  uid: string,
  profile: {
    displayName: string;
    email?: string;
    gradeLevel: string;
    phone: string;
    guardianPhone?: string;
    governorate: string;
    city?: string;
  }
) {
  const ref = doc(db, 'users', uid);
  const existing = await getDoc(ref);
  const base = {
    displayName: profile.displayName.trim().slice(0, 120),
    email: (profile.email || '').trim().slice(0, 160),
    gradeLevel: profile.gradeLevel.trim().slice(0, 80),
    phone: profile.phone.trim().slice(0, 30),
    guardianPhone: (profile.guardianPhone || '').trim().slice(0, 30),
    governorate: profile.governorate.trim().slice(0, 60),
    city: (profile.city || '').trim().slice(0, 60),
    updatedAt: serverTimestamp(),
  };
  if (!existing.exists()) {
    await setDoc(ref, {
      userId: uid,
      accountMode: 'STUDENT',
      // Student accounts never open the teacher portal; firestore.rules require false here (isValidUserProfile).
      webPortalAllowed: false,
      ...base,
      ...(welcomeSeenHere(uid) ? { welcomeSeenAt: serverTimestamp() } : {}),
      createdAt: serverTimestamp(),
    });
  } else {
    await updateDoc(ref, base);
  }
}
````

### `web-student/src/lib/directPayApi.ts`

````ts
import { httpsCallable } from 'firebase/functions';
import { doc, getDoc } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { withRetry } from './callErrors';
import { auth, db, functions, storage } from './firebase';

/** Paying the teacher directly: where to send the money, and the receipt for it. See functions/manualPayments.js. */
export const METHOD = { INSTAPAY: 'InstaPay', VODAFONE_CASH: 'فودافون كاش', ORANGE_CASH: 'أورنج كاش', ETISALAT_CASH: 'اتصالات كاش', WE_PAY: 'WE Pay' } as const;
export type PayMethod = keyof typeof METHOD;
export type ReviewStatus = 'pending_review' | 'confirmed' | 'auto_confirmed' | 'rejected' | 'waiting';

export interface PayTo {
  method: PayMethod;
  value: string;
  holder: string | null;
}
export interface TeacherMethods {
  methods: PayTo[];
  reviewWindowHours: number;
}

/** The code and phone of a student who has no account open: the server checks them on every call. */
export interface CodeLogin {
  code: string;
  phone: string;
}
interface PaySettings {
  instapay: string | null;
  wallets?: { provider: PayMethod; number: string; holder: string }[];
  reviewWindowHours: number;
}
async function readSettings(teacherId: string, login?: CodeLogin): Promise<PaySettings | null> {
  if (login) return (await withRetry(() => httpsCallable<CodeLogin, { settings: PaySettings | null }>(functions, 'portalPaymentMethods')(login))).data.settings;
  const snap = await getDoc(doc(db, 'teacher_payment_settings', teacherId));
  return snap.exists() ? (snap.data() as PaySettings) : null;
}

/** null: the teacher has not added any way to pay. */
export async function fetchTeacherMethods(teacherId: string, login?: CodeLogin): Promise<TeacherMethods | null> {
  const s = await readSettings(teacherId, login);
  if (!s) return null;
  const methods: PayTo[] = [
    ...(s.instapay ? [{ method: 'INSTAPAY' as const, value: s.instapay, holder: null }] : []),
    ...(s.wallets ?? []).map((w) => ({ method: w.provider, value: w.number, holder: w.holder })),
  ];
  return methods.length ? { methods, reviewWindowHours: s.reviewWindowHours } : null;
}

export interface ReceiptInput {
  teacherId: string;
  studentId: string;
  monthKey: string;
  method: PayMethod;
  amount: number;
  reference: string;
  transferredAt: number;
  image: Blob;
  login?: CodeLogin;
}
interface SentReceipt {
  status: ReviewStatus;
  access?: boolean;
  reviewWindowHours?: number;
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

const base64 = (blob: Blob) =>
  new Promise<string>((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => failed(reader.error);
    reader.readAsDataURL(blob);
  });

/** The student opens the picture of a receipt sent from their account. It is deleted a month after the transfer. */
export const receiptPictureUrl = (teacherId: string, uid: string, paymentId: string) => getDownloadURL(ref(storage, `receipts/${teacherId}/${uid}/${paymentId}.webp`));

export async function sendReceipt({ image, teacherId, login, ...input }: ReceiptInput): Promise<SentReceipt> {
  if (login) {
    // the same id on every try, so a receipt that arrived before the answer was lost is not stored twice
    const body = { ...input, ...login, paymentId: newId(), image: await base64(image) };
    return (await withRetry(() => httpsCallable<Record<string, unknown>, SentReceipt>(functions, 'submitPortalReceipt')(body))).data;
  }
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('سجّل الدخول أولاً');
  const paymentId = newId();
  await uploadBytes(ref(storage, `receipts/${teacherId}/${uid}/${paymentId}.webp`), image, { contentType: 'image/webp' });
  const fn = httpsCallable<Record<string, unknown>, SentReceipt>(functions, 'submitManualPayment');
  return (await fn({ ...input, paymentId })).data;
}
````

### `web-student/src/lib/accountPush.ts`

````ts
import { onAuthStateChanged } from 'firebase/auth';
import { getMessaging, getToken, isSupported } from 'firebase/messaging';
import { httpsCallable } from 'firebase/functions';
import { app, auth, functions } from './firebase';
import { VAPID_KEY } from './pushNotifications';
import { signOutHere } from './deviceSession';

/**
 * Alerts on this device for a student or parent: group messages (functions/groupMessages.js) and live lessons.
 * The service worker shows them, so they arrive when no page is open.
 */
/** Exists only on a device where alerts were turned on. */
const DEVICE_KEY = 'nexora_stu_push_did';
/** Set while alerts are on here: the account, its records and the token the server was last told about. */
const STATE_KEY = 'nexora_account_push';
/** The account whose alerts come here; empty for a login by code. firebase.ts looks for it when a page opens. */
const OWNER_KEY = 'nexora_push_owner';

const read = (key: string) => {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};
const write = (key: string, value: string) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // storage is off: the alerts still work, they are only registered again next time
  }
};

export function pushDeviceId(): string {
  const saved = read(DEVICE_KEY);
  if (saved) return saved;
  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, '0')).join('');
  write(DEVICE_KEY, fresh);
  return fresh;
}

export const pushPossible = () => typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;

/** The push address of this browser. Throws a message for the user when it cannot be had. */
export async function browserPushToken(): Promise<string> {
  if (!pushPossible() || !VAPID_KEY || !(await isSupported().catch(() => false))) throw new Error('الإشعارات مش مدعومة على المتصفح ده. على الآيفون ثبّت الموقع على الشاشة الرئيسية الأول.');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('الإشعارات مقفولة. اسمح بيها من إعدادات المتصفح وجرّب تاني.');
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 10_000))]);
  if (!reg) throw new Error('تعذر تفعيل الإشعارات دلوقتي. حدّث الصفحة وجرّب تاني.');
  const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
  if (!token) throw new Error('تعذر تفعيل الإشعارات دلوقتي. جرّب تاني.');
  return token;
}

const register = httpsCallable<{ deviceId: string; token?: string; off?: boolean }, { ok: boolean; records: number }>(functions, 'registerAccountPush', { timeout: 20_000 });
const stateOf = (uid: string, recordIds: string[], token: string) => JSON.stringify([uid, [...recordIds].sort(), token]);

export function accountPushOn(uid: string): boolean {
  return pushPossible() && Notification.permission === 'granted' && read(STATE_KEY).startsWith(JSON.stringify([uid]).slice(0, -1));
}
export async function enableAccountPush(uid: string, recordIds: string[]): Promise<void> {
  const token = await browserPushToken();
  const state = stateOf(uid, recordIds, token);
  if (read(STATE_KEY) === state) return; // nothing new to tell the server
  await register({ deviceId: pushDeviceId(), token });
  write(STATE_KEY, state);
  write(OWNER_KEY, uid);
}
export async function disableAccountPush(): Promise<void> {
  await register({ deviceId: pushDeviceId(), off: true });
  write(STATE_KEY, '');
  write(OWNER_KEY, '');
}
/** The live-lesson button (StudentLessons) turned alerts on: they belong to whoever is signed in now. */
export const lessonPushOn = () => write(OWNER_KEY, auth.currentUser?.uid ?? '');

function pushOwner(): string {
  const owner = read(OWNER_KEY);
  if (owner) return owner;
  try {
    return JSON.parse(read(STATE_KEY) || '[]')[0] ?? ''; // turned on before the owner was kept
  } catch {
    return '';
  }
}

/** Ends the push address of this browser, so nothing sent to it arrives, even when our server cannot be reached. */
async function dropPushAddress(): Promise<void> {
  write(STATE_KEY, '');
  write(OWNER_KEY, '');
  write(DEVICE_KEY, '');
  if (!pushPossible()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
}

// the sign-in ended without the button below (stopped by the admin, expired) or another account came in
onAuthStateChanged(auth, (user) => {
  const owner = pushOwner();
  if (owner && owner !== user?.uid) void dropPushAddress().catch(() => undefined);
});

/** "خروج" of a login by code. The alerts of a signed-in account stay. */
export function stopCodeAlerts(): void {
  if (read(DEVICE_KEY) && !auth.currentUser && !pushOwner()) void dropPushAddress().catch(() => undefined);
}

/** Signing out by hand also stops the alerts here: the next person on this device must not get them. */
export async function signOutAccount(): Promise<void> {
  let stopped: Promise<unknown> = Promise.resolve();
  if (read(STATE_KEY) || read(DEVICE_KEY)) {
    const off = register({ deviceId: pushDeviceId(), off: true });
    stopped = Promise.race([Promise.allSettled([off, dropPushAddress()]), new Promise((r) => setTimeout(r, 2500))]);
  }
  await signOutHere(); // at the same time, so both together stay within its 2.5 seconds
  await stopped;
}
````

### `web-student/src/portal/StudentWelcome.tsx`

````tsx
import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { PartyPopper, Search, Wallet, X } from 'lucide-react';
import { accountCard } from '../components/AccountShell';
import type { Person } from '../lib/accountApi';
import { db } from '../lib/firebase';
import { greeting, isNewAccount, rememberWelcomeHere, saveWelcomeSeen, welcomeSeenHere } from '../lib/welcome';

/** The welcome of a new account: shown once, and again only when it is asked for. */
export function useStudentWelcome(user: User | null | undefined, people: Person[] | null) {
  const [open, setOpen] = useState(false);
  const hasProfile = useRef(false);
  const uid = user?.uid;

  useEffect(() => {
    setOpen(false);
    if (!user || welcomeSeenHere(user.uid) || !isNewAccount(Date.parse(user.metadata.creationTime ?? ''))) return;
    let left = false;
    getDoc(doc(db, 'users', user.uid))
      .then((snap) => {
        if (left) return;
        hasProfile.current = snap.exists();
        // seen on another device, or a teacher who has a welcome on the teacher site
        if (snap.data()?.welcomeSeenAt || snap.data()?.accountMode === 'TEACHER') rememberWelcomeHere(user.uid);
        else setOpen(true);
      })
      .catch(() => undefined);
    return () => {
      left = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const close = () => {
    setOpen(false);
    if (!user || welcomeSeenHere(user.uid)) return;
    if (hasProfile.current) return saveWelcomeSeen(user.uid);
    rememberWelcomeHere(user.uid);
    // A profile fixes what kind of account this is, so one is written only for a student a teacher has linked already.
    const me = people?.find((p) => p.self);
    if (!me) return;
    void setDoc(doc(db, 'users', user.uid), {
      userId: user.uid,
      displayName: (user.displayName || me.name).slice(0, 80),
      email: (user.email ?? '').slice(0, 160),
      accountMode: 'STUDENT',
      webPortalAllowed: false,
      welcomeSeenAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
  };
  return { open, show: () => setOpen(true), close };
}

export function StudentWelcome({ user, onClose }: { user: User; onClose: () => void }) {
  return (
    <section aria-label="الترحيب" className={`${accountCard} border border-[var(--accent-border)] space-y-4`}>
      <div className="flex items-start gap-3">
        <span className="w-11 h-11 shrink-0 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
          <PartyPopper className="w-5 h-5" aria-hidden="true" />
        </span>
        <div className="flex-1 min-w-0">
          <h2 className="font-black text-base break-words">{greeting(user.displayName, user.email)}</h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mt-1">حسابك جاهز. من هنا تتابع حصصك ودرجاتك وواجباتك مع كل مدرسينك.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="إغلاق الترحيب" className="w-11 h-11 shrink-0 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-[var(--glass-bg-soft)] cursor-pointer">
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
      <p className="rounded-xl bg-[var(--glass-bg-soft)] p-3 text-xs flex items-start gap-2 leading-relaxed">
        <Wallet className="w-4 h-4 shrink-0 mt-0.5 text-[var(--accent)]" aria-hidden="true" />
        <span>الدفع لمدرسك مباشرة: حوّل بـ InstaPay أو محفظة، وابعت صورة الإيصال من حسابك هنا.</span>
      </p>
      <div className="flex flex-wrap gap-2">
        <a href="/explore" className="flex-1 min-h-11 px-4 rounded-xl accent-btn text-sm font-bold inline-flex items-center justify-center gap-2">
          <Search className="w-4 h-4" aria-hidden="true" />
          دوّر على مدرسك أو مجموعتك
        </a>
        <button type="button" onClick={onClose} className="min-h-11 px-5 rounded-xl border border-[var(--glass-border)] text-sm font-bold cursor-pointer">تمام</button>
      </div>
    </section>
  );
}

export function ShowWelcomeAgain({ onShow }: { onShow: () => void }) {
  return (
    <button type="button" onClick={onShow} className="w-full min-h-11 text-xs font-bold text-[var(--accent)] hover:underline cursor-pointer">
      عرض الترحيب تاني
    </button>
  );
}
````

### `web-student/src/marketplace/StudentAuthModal.tsx`

````tsx
import { useEffect, useState } from 'react';
import { DialogGuard } from '../components/DialogGuard';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { Loader2, X } from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { authErrorMessage } from '../lib/authErrors';
import { requestVerificationEmail } from '../lib/authEmail';
import { googleErrorMessage, linkWaitingGoogle, signInWithGoogle } from '../lib/googleSignIn';
import { saveStudentProfile } from '../lib/marketplaceApi';
import { refreshVerifiedState } from '../lib/emailVerificationApi';
import { GoogleButton } from '../components/GoogleButton';
import { PasswordInput } from '../components/PasswordInput';
import { PasswordRules } from '../components/PasswordRules';
import { VerifyEmailPanel } from '../components/VerifyEmailPanel';
import { GradeFields } from '../components/GradeFields';
import { EGYPT_GOVERNORATES } from '../types/marketplace';
import { WEAK_PASSWORD, isStrongPassword } from '../lib/passwordRule';

interface StudentAuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: User, profile: StudentProfileDraft) => void;
  title?: string;
}

export interface StudentProfileDraft {
  displayName: string;
  email: string;
  gradeLevel: string;
  phone: string;
  guardianPhone: string;
  governorate: string;
  city: string;
}

export function StudentAuthModal({ open, onClose, onAuthenticated, title = 'سجّل دخولك كطالب' }: StudentAuthModalProps) {
  const [step, setStep] = useState<'auth' | 'verify' | 'profile' | 'loading' | 'failed'>('auth');
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pendingUser, setPendingUser] = useState<User | null>(null);
  // "Check your inbox" step: whether the first message has just been sent, or why it could not be.
  const [verifyJustSent, setVerifyJustSent] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [draft, setDraft] = useState<StudentProfileDraft>({
    displayName: '',
    email: '',
    gradeLevel: 'تالتة ثانوي',
    phone: '',
    guardianPhone: '',
    governorate: 'القاهرة',
    city: '',
  });

  // Someone who is already signed in is never asked to sign in again: an unconfirmed address (for example after the
  // enrollment was refused) opens the "check your inbox" step, a confirmed one opens what is missing from the profile.
  useEffect(() => {
    if (!open) return;
    setError('');
    const current = auth.currentUser;
    if (!current) {
      setStep('auth');
    } else if (current.emailVerified) {
      loadProfile(current);
    } else {
      setPendingUser(current);
      setVerifyJustSent(false);
      setVerifyError(null);
      setStep('verify');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  /** Not the form on a failed read: an empty form would write over the saved profile. */
  function loadProfile(u: User) {
    setStep('loading');
    afterAuth(u).catch(() => setStep('failed'));
  }

  async function afterAuth(u: User, justCreated = false) {
    // Email + password accounts must confirm the address first (Google accounts arrive confirmed).
    if (!u.emailVerified) {
      setPendingUser(u);
      let justSent = false;
      let sendError: string | null = null;
      if (justCreated) {
        // Send the first message before the step opens, so it can say so.
        const sent = await requestVerificationEmail('student');
        justSent = sent.ok;
        sendError = sent.ok ? null : sent.message;
      }
      setVerifyJustSent(justSent);
      setVerifyError(sendError);
      setStep('verify');
      return;
    }
    const snap = await getDoc(doc(db, 'users', u.uid));
    if (snap.exists()) {
      const d = snap.data();
      if (d.displayName && d.phone && d.gradeLevel) {
        onAuthenticated(u, {
          displayName: d.displayName || u.displayName || '',
          email: d.email || u.email || '',
          gradeLevel: d.gradeLevel || 'تالتة ثانوي',
          phone: d.phone || '',
          guardianPhone: d.guardianPhone || '',
          governorate: d.governorate || 'القاهرة',
          city: d.city || '',
        });
        onClose();
        return;
      }
      setDraft({
        displayName: d.displayName || u.displayName || '',
        email: d.email || u.email || '',
        gradeLevel: d.gradeLevel || 'تالتة ثانوي',
        phone: d.phone || '',
        guardianPhone: d.guardianPhone || '',
        governorate: d.governorate || 'القاهرة',
        city: d.city || '',
      });
    } else {
      setDraft((prev) => ({
        ...prev,
        displayName: u.displayName || prev.displayName,
        email: u.email || prev.email,
      }));
    }
    setPendingUser(u);
    setStep('profile');
  }

  async function handleGoogle() {
    setBusy(true);
    setError('');
    try {
      const res = await signInWithGoogle();
      // signed in: from here a failure is about loading the profile, not about Google
      if (res) await afterAuth(res.user).catch(() => setStep('failed'));
    } catch (e: unknown) {
      setError(googleErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleEmailAuth(e: React.FormEvent) {
    e.preventDefault();
    if (mode === 'signup' && !isStrongPassword(password)) {
      setError(WEAK_PASSWORD);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res =
        mode === 'signup'
          ? await createUserWithEmailAndPassword(auth, email.trim(), password)
          : await signInWithEmailAndPassword(auth, email.trim(), password);
      if (mode === 'signup') await updateProfile(res.user, { displayName: name.trim() }).catch(() => undefined);
      else await linkWaitingGoogle(res.user);
      await afterAuth(res.user, mode === 'signup');
    } catch (err: unknown) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  /** Called by the "check your inbox" step. Resolves true once the address is confirmed and the dialog moved on. */
  async function checkVerified(): Promise<boolean> {
    const u = pendingUser ?? auth.currentUser;
    if (!u) return false;
    const confirmed = await refreshVerifiedState(u);
    if (!confirmed) return false;
    await afterAuth(u);
    return true;
  }

  async function backFromVerify() {
    await signOut(auth).catch(() => undefined);
    setPendingUser(null);
    setVerifyJustSent(false);
    setVerifyError(null);
    setError('');
    setMode('signin');
    setStep('auth');
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingUser) return;
    if (draft.displayName.trim().length < 2) {
      setError('اكتب اسمك الكامل');
      return;
    }
    if (draft.phone.trim().length < 8) {
      setError('اكتب رقم هاتف صحيح');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await saveStudentProfile(pendingUser.uid, {
        ...draft,
        email: pendingUser.email || draft.email,
      });
      onAuthenticated(pendingUser, draft);
      onClose();
    } catch {
      setError('تعذر حفظ بيانات حسابك، حاول مرة أخرى');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div dir="rtl" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] shadow-2xl p-6 relative">
        <DialogGuard onClose={onClose} />
        <button
          type="button"
          onClick={onClose}
          className="absolute top-2 left-2 w-11 h-11 flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-white"
          aria-label="إغلاق"
        >
          <X className="w-5 h-5" />
        </button>

        {step === 'loading' ? (
          <div className="py-12 flex justify-center" aria-busy="true">
            <Loader2 className="w-6 h-6 animate-spin text-[#1D4ED8] dark:text-[#60A5FA]" />
          </div>
        ) : step === 'failed' ? (
          <div role="alert" className="py-6 text-center space-y-4">
            <h2 className="text-base font-black text-slate-900 dark:text-white">تعذر تحميل بيانات حسابك</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">تأكد من الاتصال بالإنترنت وحاول مرة أخرى.</p>
            <button
              type="button"
              onClick={() => (auth.currentUser ? loadProfile(auth.currentUser) : setStep('auth'))}
              className="min-h-11 px-6 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-bold cursor-pointer"
            >
              إعادة المحاولة
            </button>
          </div>
        ) : step === 'auth' ? (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-black text-slate-900 dark:text-white">{title}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                أنشئ حساب طالب واحد لمتابعة طلبات الاشتراك وكل مدرسينك (أونلاين وأوفلاين)
              </p>
            </div>

            {error && (
              <div className="text-xs rounded-xl bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-500/30 px-3 py-2">
                {error}
              </div>
            )}

            <GoogleButton signup={mode === 'signup'} busy={busy} onClick={() => void handleGoogle()} />

            {!showEmailForm ? (
              <button
                type="button"
                onClick={() => setShowEmailForm(true)}
                className="w-full text-center text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-[#1D4ED8] py-1.5 cursor-pointer"
              >
                أو استخدم البريد الإلكتروني وكلمة المرور
              </button>
            ) : (
              <>
                <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <div className="flex-1 h-px bg-slate-200 dark:bg-[#1F2937]" />
                  <span>أو بالبريد الإلكتروني</span>
                  <div className="flex-1 h-px bg-slate-200 dark:bg-[#1F2937]" />
                </div>

                <form onSubmit={handleEmailAuth} className="space-y-3">
                  {mode === 'signup' ? (
                    <input
                      required
                      minLength={2}
                      maxLength={80}
                      name="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      aria-label="الاسم"
                      autoComplete="name"
                      placeholder="الاسم"
                      className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2.5 text-sm outline-none focus:border-[#1D4ED8]"
                    />
                  ) : null}
                  <input
                    type="email"
                    required
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    name="email"
                    aria-label="البريد الإلكتروني"
                    autoComplete={mode === 'signup' ? 'email' : 'username'}
                    placeholder="name@example.com"
                    className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2.5 text-sm outline-none focus:border-[#1D4ED8]"
                  />
                  <PasswordInput
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-label="كلمة المرور"
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    name="password"
                    placeholder="كلمة المرور"
                    className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] ps-3 py-2.5 text-sm outline-none focus:border-[#1D4ED8]"
                  />
                  {mode === 'signup' ? <PasswordRules password={password} /> : null}
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold py-2.5 text-sm transition disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? 'جارٍ التنفيذ...' : mode === 'signup' ? 'إنشاء حساب جديد' : 'تسجيل الدخول'}
                  </button>
                </form>

                {mode === 'signin' ? (
                  <a href="/reset" className="min-h-11 flex items-center justify-center text-xs font-bold text-[#1D4ED8] dark:text-[#60A5FA] hover:underline">
                    نسيت الباسورد؟
                  </a>
                ) : null}

                <div className="text-center text-xs text-slate-500 dark:text-slate-400">
                  {mode === 'signin' ? (
                    <>
                      معندكش حساب؟{' '}
                      <button type="button" onClick={() => setMode('signup')} className="min-h-11 px-1 font-bold text-[#1D4ED8] dark:text-[#60A5FA] hover:underline cursor-pointer">
                        إنشاء حساب طالب
                      </button>
                    </>
                  ) : (
                    <>
                      عندك حساب بالفعل؟{' '}
                      <button type="button" onClick={() => setMode('signin')} className="min-h-11 px-1 font-bold text-[#1D4ED8] dark:text-[#60A5FA] hover:underline cursor-pointer">
                        تسجيل الدخول
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        ) : step === 'verify' ? (
          <VerifyEmailPanel
            email={pendingUser?.email || email}
            audience="student"
            justSent={verifyJustSent}
            initialError={verifyError}
            onCheck={() => checkVerified()}
            onBack={backFromVerify}
          />
        ) : (
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <div>
              <h2 className="text-lg font-black text-slate-900 dark:text-white">استكمل بيانات الطالب</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">خطوة واحدة فقط لتسهيل قبول اشتراكاتك لدى المدرسين</p>
            </div>

            {error && (
              <div className="text-xs rounded-xl bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-500/30 px-3 py-2">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="auth-displayName" className="text-xs font-bold text-slate-600 dark:text-slate-300">الاسم الكامل *</label>
              <input
                required
                id="auth-displayName"
                value={draft.displayName}
                onChange={(e) => setDraft({ ...draft, displayName: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 text-sm outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <GradeFields value={draft.gradeLevel} onChange={(gradeLevel) => setDraft((prev) => ({ ...prev, gradeLevel }))} />
              <div>
                <label htmlFor="auth-governorate" className="text-xs font-bold text-slate-600 dark:text-slate-300">المحافظة *</label>
                <select
                  id="auth-governorate"
                value={draft.governorate}
                  onChange={(e) => setDraft({ ...draft, governorate: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-2.5 py-2 text-sm outline-none focus:border-[#1D4ED8]"
                >
                  {EGYPT_GOVERNORATES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="auth-phone" className="text-xs font-bold text-slate-600 dark:text-slate-300">رقم الهاتف / واتساب *</label>
              <input
                required
                dir="ltr"
                id="auth-phone"
                value={draft.phone}
                onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                placeholder="01xxxxxxxxx"
                className="mt-1 w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 text-sm outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="auth-guardianPhone" className="text-xs font-bold text-slate-600 dark:text-slate-300">هاتف ولي الأمر (اختياري)</label>
                <input
                  dir="ltr"
                  id="auth-guardianPhone"
                value={draft.guardianPhone}
                  onChange={(e) => setDraft({ ...draft, guardianPhone: e.target.value })}
                  placeholder="01xxxxxxxxx"
                  className="mt-1 w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 text-sm outline-none focus:border-[#1D4ED8]"
                />
              </div>
              <div>
                <label htmlFor="auth-city" className="text-xs font-bold text-slate-600 dark:text-slate-300">المدينة / المنطقة</label>
                <input
                  id="auth-city"
                value={draft.city}
                  onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                  placeholder="مثال: مدينة نصر"
                  className="mt-1 w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 text-sm outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold py-2.5 text-sm transition disabled:opacity-60"
            >
              {busy ? 'جارٍ الحفظ...' : 'حفظ البيانات والمتابعة'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
````

## D. Security rules and indexes

### `firestore.rules`

````
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // Default deny safety net
    match /{document=**} {
      allow read, write: if false;
    }

    // --- GLOBAL HARDENED HELPERS ---
    function isSignedIn() {
      return request.auth != null;
    }

    function incoming() {
      return request.resource.data;
    }

    function existing() {
      return resource.data;
    }

    function isValidId(id) {
      return id is string && id.size() >= 1 && id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\-]+$');
    }

    function isValidTimestamp(ts) {
      return ts is timestamp && ts <= request.time;
    }

    // Platform Owner verified via Console/Admin-managed /platform_owners/{uid} OR existing verified PLATFORM_OWNER user doc
    function isPlatformOwner() {
      let uPath = /databases/$(database)/documents/users/$(request.auth.uid);
      return isSignedIn() &&
             (exists(/databases/$(database)/documents/platform_owners/$(request.auth.uid)) ||
              (request.auth.token.email_verified == true &&
               exists(uPath) &&
               get(uPath).data.accountMode == 'PLATFORM_OWNER'));
    }

    function isActiveAdminMember(uid) {
      let path = /databases/$(database)/documents/admin_team/$(uid);
      return isSignedIn() &&
             exists(path) &&
             get(path).data.active == true;
    }

    function _adminTeamHasPerm(d, perm) {
      return d.active == true &&
             d.permissions is map &&
             perm in d.permissions &&
             d.permissions[perm] == true;
    }

    function _adminTeamHas2(d, p1, p2) {
      return d.active == true &&
             d.permissions is map &&
             ((p1 in d.permissions && d.permissions[p1] == true) ||
              (p2 in d.permissions && d.permissions[p2] == true));
    }

    function adminHasPerm(perm) {
      return isSignedIn() &&
             exists(/databases/$(database)/documents/admin_team/$(request.auth.uid)) &&
             _adminTeamHasPerm(get(/databases/$(database)/documents/admin_team/$(request.auth.uid)).data, perm);
    }

    function isOwnerOrPerm(perm) {
      return isPlatformOwner() || adminHasPerm(perm);
    }

    // Read-only preview of a teacher workspace: the owner, or a team member granted canInspectWorkspaces.
    function canInspectWs() {
      return isOwnerOrPerm('canInspectWorkspaces');
    }

    function adminCanManageTeacherOrBilling() {
      let p = /databases/$(database)/documents/admin_team/$(request.auth.uid);
      return isSignedIn() &&
             exists(p) &&
             _adminTeamHas2(
               get(p).data,
               'canManageTeachers',
               'canManageBilling'
             );
    }

    function adminCanReadWorkspaces() {
      let path = /databases/$(database)/documents/admin_team/$(request.auth.uid);
      return isSignedIn() &&
             exists(path) &&
             get(path).data.active == true &&
             get(path).data.permissions is map &&
             (get(path).data.permissions.get('canManageTeachers', false) == true ||
              get(path).data.permissions.get('canManageBilling', false) == true ||
              get(path).data.permissions.get('canViewOverview', false) == true ||
              get(path).data.permissions.get('canViewReports', false) == true ||
              get(path).data.permissions.get('canViewStatus', false) == true ||
              get(path).data.permissions.get('canSendBroadcasts', false) == true ||
              get(path).data.permissions.get('canManageSupport', false) == true ||
              get(path).data.permissions.get('canViewStudents', false) == true);
    }

    // Active Assistant RBAC helpers (path uses ONLY request.auth.uid, safe for list & get)
    function hasStaffDoc() {
      return isSignedIn() &&
             exists(/databases/$(database)/documents/staff_access/$(request.auth.uid));
    }

    function staffData() {
      return get(/databases/$(database)/documents/staff_access/$(request.auth.uid)).data;
    }

    function isActiveAssistantOf(tId) {
      return hasStaffDoc() &&
             staffData().active == true &&
             staffData().teacherId == tId;
    }

    function assistantCanScanQr(tId) {
      return isActiveAssistantOf(tId) && staffData().canScanQr == true;
    }

    function _staffHasPerm(s, tId, perm) {
      return s.active == true && s.teacherId == tId && s[perm] == true;
    }

    function assistantCanManageStudents(tId) {
      let p = /databases/$(database)/documents/staff_access/$(request.auth.uid);
      return isSignedIn() && exists(p) && _staffHasPerm(get(p).data, tId, 'canManageStudents');
    }

    // Student records hold phones, fees and notes: only for assistants whose work needs them. An assistant who only
    // records attendance gets names and cards from the attendanceRoster function instead.
    function _staffWorksWithStudents(s, tId) {
      return s.active == true && s.teacherId == tId &&
             (s.get('canManageStudents', false) == true || s.get('canManageSubscriptions', false) == true || s.get('canSendGroupMessages', false) == true ||
              s.get('canManageExams', false) == true || s.get('canManageRequests', false) == true);
    }

    function assistantCanReadStudents(tId) {
      return hasStaffDoc() && _staffWorksWithStudents(staffData(), tId);
    }

    function _staffWorksWithGrades(s, tId) {
      return s.active == true && s.teacherId == tId &&
             (s.get('canManageStudents', false) == true || s.get('canManageExams', false) == true);
    }

    function assistantCanReadGrades(tId) {
      return hasStaffDoc() && _staffWorksWithGrades(staffData(), tId);
    }

    function assistantCanReadHomework(tId) {
      return assistantCanReadGrades(tId) || assistantCanSendGroupMessages(tId);
    }

    // Linking an account with a printed code (older Android app). The code alone is not enough: the caller needs a
    // verified email AND the teacher must have an invitation open for this record right now.
    function teacherInviteOpen(tokenHash, studentId) {
      let link = get(/databases/$(database)/documents/portal_magic_links/$(tokenHash)).data;
      return link.studentId == studentId && link.usedAt == null && link.revokedAt == null && link.expiresAt > request.time;
    }

    function mayLinkByCode(student, hashField, studentId) {
      return request.auth.token.get('email_verified', false) == true &&
             student.get(hashField, null) is string &&
             teacherInviteOpen(student[hashField], studentId);
    }

    function assistantCanManageSubscriptions(tId) {
      return isActiveAssistantOf(tId) && staffData().canManageSubscriptions == true;
    }

    function assistantCanSendGroupMessages(tId) {
      return isActiveAssistantOf(tId) && staffData().canSendGroupMessages == true;
    }

    function assistantCanManageExams(tId) {
      return isActiveAssistantOf(tId) && staffData().get('canManageExams', false) == true;
    }

    // Accounts older than these two switches follow the permissions that covered them before, as the teacher site does.
    function assistantCanManageLessons(tId) {
      return isActiveAssistantOf(tId) &&
             staffData().get('canManageLessons', staffData().get('canManageStudents', false) == true || staffData().get('canSendGroupMessages', false) == true) == true;
    }

    function assistantCanManageRequests(tId) {
      return isActiveAssistantOf(tId) && staffData().get('canManageRequests', staffData().get('canManageStudents', false) == true) == true;
    }

    // Receipts students send for money paid straight to the teacher (functions/manualPayments.js)
    function reviewsPaymentsOf(tId) {
      return tId == request.auth.uid || (isActiveAssistantOf(tId) && staffData().get('canReviewPayments', false) == true);
    }

    // Teacher Workspace Plan, Feature Flags & Quota Helpers
    function ownsWorkspace(code, tId) {
      return code is string &&
             exists(/databases/$(database)/documents/teacher_workspaces/$(code)) &&
             get(/databases/$(database)/documents/teacher_workspaces/$(code)).data.get('ownerUid', null) == tId;
    }

    function hasTeacherWorkspace(tId) {
      let userPath = /databases/$(database)/documents/users/$(tId);
      return exists(userPath) && ownsWorkspace(get(userPath).data.get('workspaceCode', null), tId);
    }

    function teacherWorkspaceCode(tId) {
      return get(/databases/$(database)/documents/users/$(tId)).data.workspaceCode;
    }

    function teacherWs(tId) {
      return get(/databases/$(database)/documents/teacher_workspaces/$(teacherWorkspaceCode(tId))).data;
    }

    function teacherWsAfter(tId) {
      return getAfter(/databases/$(database)/documents/teacher_workspaces/$(teacherWorkspaceCode(tId))).data;
    }

    function wsCount(ws, field) {
      return (field in ws && ws[field] is number && ws[field] >= 0) ? ws[field] : 0;
    }

    // The free trial has every feature; daily usage limits are what restrict it.
    function isTrialFeatures(f) {
      let keys = ['whatsappAlerts','qrAttendance','nfcAttendance','examsModule','financialReports','multiTeacher'];
      return f is map && f.keys().hasAll(keys) && f.keys().hasOnly(keys) && f.values().hasOnly([true]);
    }

    function isWorkspacePlanActive(ws) {
      return ws.status == 'ACTIVE' &&
             (!('subscriptionStatus' in ws) || ws.subscriptionStatus in ['active', 'active_free']) &&
             (!('planExpiresAt' in ws) || ws.planExpiresAt == null || ws.planExpiresAt > request.time) &&
             (!('subscriptionExpiresAt' in ws) || ws.subscriptionExpiresAt == null || ws.subscriptionExpiresAt > request.time);
    }

    // A free trial that ran out turns the workspace read-only for its teacher and assistants.
    function isTrialExpired(tId) {
      return hasTeacherWorkspace(tId) &&
             teacherWs(tId).get('planId', null) == 'starter' &&
             teacherWs(tId).get('planExpiresAt', null) != null &&
             teacherWs(tId).planExpiresAt <= request.time;
    }

    function trialAllowsWrite(tId) {
      return !isTrialExpired(tId) || isPlatformOwner();
    }

    // --- FREE TRIAL DAILY LIMITS ---
    // Days are Cairo days. Egypt is UTC+2, and UTC+3 from the last Friday of April
    // to the last Thursday of October.
    function isCairoSummer() {
      let t = request.time + duration.value(2, 'h');
      let m = t.month();
      let lastFri = t.day() - ((t.dayOfWeek() + 2) % 7);
      let daysSinceThu = (t.dayOfWeek() + 3) % 7;
      let prevThu = t.day() - (daysSinceThu == 0 ? 7 : daysSinceThu);
      return (m > 4 && m < 10) ||
             (m == 4 && lastFri >= 24) ||
             (m == 10 && prevThu < 25);
    }

    function pad2(n) {
      return n < 10 ? '0' + string(n) : string(n);
    }

    function cairoDay() {
      let t = request.time + duration.value(isCairoSummer() ? 3 : 2, 'h');
      return string(t.year()) + '-' + pad2(t.month()) + '-' + pad2(t.day());
    }

    function isDailyLimited(tId) {
      return hasTeacherWorkspace(tId) &&
             teacherWs(tId).get('planId', null) == 'starter' &&
             !isPlatformOwner();
    }

    function usageAfter(tId) {
      return getAfter(/databases/$(database)/documents/daily_usage/$(tId)).data;
    }

    // A limited write is allowed only if the teacher's usage document lists it after this batch.
    // Listing something new needs a usage write, which only accepts today and stays within the limits.
    function isCounted(tId, kind, id) {
      return !isDailyLimited(tId) || id in usageAfter(tId).get(kind, []);
    }

    // Plan state, student cap and daily limit in one function: the rules engine allows
    // only 1000 expressions per write, so the workspace is read once here.
    function canAddStudent(tId, studentId) {
      let ws = teacherWs(tId);
      let after = teacherWsAfter(tId);
      return hasTeacherWorkspace(tId) &&
             isWorkspacePlanActive(ws) &&
             after.studentsCount == wsCount(ws, 'studentsCount') + 1 &&
             after.get('lastCounterEventId', null) == studentId &&
             (!('planMaxStudents' in ws)
               ? after.studentsCount <= 100
               : (ws.planMaxStudents == null || after.studentsCount <= ws.planMaxStudents)) &&
             (ws.get('planId', null) != 'starter' || studentId in usageAfter(tId).get('students', []));
    }

    // One entry per student and group: a student of two groups can attend both on the same day.
    function attendanceEntryKey(data) {
      return data.get('groupId', null) == null ? data.studentId : data.studentId + '_' + data.groupId;
    }

    function canRecordAttendance(tId, entryKey, dateKey) {
      return !hasTeacherWorkspace(tId) || workspaceAllowsAttendance(teacherWs(tId), tId, entryKey, dateKey);
    }

    function workspaceAllowsAttendance(ws, tId, entryKey, dateKey) {
      let trial = ws.get('planId', null) == 'starter';
      return ws.status != 'SUSPENDED' &&
             (!trial ||
              ((ws.get('planExpiresAt', null) == null || ws.planExpiresAt > request.time) &&
               entryKey in usageAfter(tId).get('attendance', {}).get(dateKey, [])));
    }

    function workspaceHasFeature(ws, featureKey) {
      return isWorkspacePlanActive(ws) &&
             (('customFeatureOverrides' in ws &&
               ws.customFeatureOverrides is map &&
               featureKey in ws.customFeatureOverrides &&
               ws.customFeatureOverrides[featureKey] is bool)
               ? ws.customFeatureOverrides[featureKey]
               : true); // no plans: every active workspace has every feature unless overridden
    }

    function isValidDailyLimits(l) {
      return l == null ||
             (l is map &&
              l.keys().hasOnly(['students', 'attendance', 'payments', 'examResults']) &&
              (!('students' in l) || (l.students is int && l.students >= 0)) &&
              (!('attendance' in l) || (l.attendance is int && l.attendance >= 0)) &&
              (!('payments' in l) || (l.payments is int && l.payments >= 0)) &&
              (!('examResults' in l) || (l.examResults is int && l.examResults >= 0)));
    }

    // Admin suspension freezes the teacher's (and their assistants') day-to-day writes.
    function isTeacherNotSuspended(tId) {
      return !hasTeacherWorkspace(tId) || teacherWs(tId).status != 'SUSPENDED';
    }

    // A student of this teacher that is not soft-deleted (deleted students free quota).
    function isLiveStudentOf(studentId, tId) {
      // get() only: a missing doc errors (= deny), and each student costs one access call in bulk writes.
      let s = get(/databases/$(database)/documents/students/$(studentId)).data;
      return s.teacherId == tId && s.get('isDeleted', false) != true;
    }

    // --- ENTITY VALIDATION BLUEPRINTS ---
    function isValidUserProfile(data) {
      return data.userId is string && data.userId.size() >= 1 && data.userId.size() <= 128 &&
             data.displayName is string && data.displayName.size() >= 1 && data.displayName.size() <= 80 &&
             (data.accountMode in ['TEACHER', 'ASSISTANT', 'STUDENT', 'GUARDIAN'] ||
              (data.accountMode == 'PLATFORM_OWNER' && isPlatformOwner()) ||
              (data.accountMode == 'ADMIN_STAFF' && (isPlatformOwner() || isActiveAdminMember(data.userId)))) &&
             // Strict Web Portal Policy: STUDENT & GUARDIAN MUST have webPortalAllowed == false
             (!('webPortalAllowed' in data) ||
              (data.webPortalAllowed is bool &&
               ((data.accountMode in ['STUDENT', 'GUARDIAN'] && data.webPortalAllowed == false) ||
                (data.accountMode in ['PLATFORM_OWNER', 'ADMIN_STAFF', 'TEACHER', 'ASSISTANT'] && data.webPortalAllowed == true)))) &&
             (!('subject' in data) || data.subject == null || (data.subject is string && data.subject.size() <= 80)) &&
             (!('email' in data) || data.email == null || (data.email is string && data.email.size() <= 160)) &&
             (!('educationalStage' in data) || data.educationalStage == null || (data.educationalStage is string && data.educationalStage.size() <= 80)) &&
             (!('phone' in data) || data.phone == null || (data.phone is string && data.phone.size() <= 30)) &&
             (!('gradeLevel' in data) || data.gradeLevel == null || (data.gradeLevel is string && data.gradeLevel.size() <= 80)) &&
             (!('guardianPhone' in data) || data.guardianPhone == null || (data.guardianPhone is string && data.guardianPhone.size() <= 30)) &&
             (!('governorate' in data) || data.governorate == null || (data.governorate is string && data.governorate.size() <= 60)) &&
             (!('city' in data) || data.city == null || (data.city is string && data.city.size() <= 60)) &&
             (!('workspaceCode' in data) || data.workspaceCode == null || (data.workspaceCode is string && data.workspaceCode.size() <= 24)) &&
             (!('assignedTeacherId' in data) || data.assignedTeacherId == null || (data.assignedTeacherId is string && data.assignedTeacherId.size() <= 128)) &&
             (!('assignedTeacherName' in data) || data.assignedTeacherName == null || (data.assignedTeacherName is string && data.assignedTeacherName.size() <= 80)) &&
             (!('assistantCode' in data) || data.assistantCode == null || (data.assistantCode is string && data.assistantCode.size() <= 24)) &&
             (!('mustChangePassword' in data) || data.mustChangePassword == null || data.mustChangePassword is bool) &&
             (!('welcomeSeenAt' in data) || data.welcomeSeenAt == null || isValidTimestamp(data.welcomeSeenAt)) &&
             (!('username' in data) || data.username == null || (data.username is string && data.username.size() <= 60)) &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidTeacherWorkspace(data) {
      return data.createdByUid is string && data.createdByUid.size() >= 1 && data.createdByUid.size() <= 128 &&
             data.teacherName is string && data.teacherName.size() >= 1 && data.teacherName.size() <= 80 &&
             data.subject is string && data.subject.size() >= 1 && data.subject.size() <= 80 &&
             (!('educationalStage' in data) || data.educationalStage == null || (data.educationalStage is string && data.educationalStage.size() <= 80)) &&
             (!('teacherPhone' in data) || data.teacherPhone == null || (data.teacherPhone is string && data.teacherPhone.size() <= 30)) &&
             data.workspaceCode is string && data.workspaceCode.size() >= 4 && data.workspaceCode.size() <= 20 && data.workspaceCode.matches('^[A-Z0-9\\-]+$') &&
             data.status in ['ACTIVE', 'SUSPENDED'] &&
             (!('ownerUid' in data) || data.ownerUid == null || (data.ownerUid is string && data.ownerUid.size() >= 1 && data.ownerUid.size() <= 128)) &&
             (!('studentsCount' in data) || (data.studentsCount is int && data.studentsCount >= 0 && data.studentsCount <= 1000000)) &&
             (!('assistantsCount' in data) || (data.assistantsCount is int && data.assistantsCount >= 0 && data.assistantsCount <= 10000)) &&
             (!('lastCounterEventId' in data) || data.lastCounterEventId == null || (data.lastCounterEventId is string && data.lastCounterEventId.size() <= 128)) &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidWorkspaceKey(data) {
      return data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             data.keyMaterial is string && data.keyMaterial.size() >= 32 && data.keyMaterial.size() <= 128 &&
             data.algorithm == 'AES-256-GCM' &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidAssistantCode(data) {
      return data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             data.teacherName is string && data.teacherName.size() >= 1 && data.teacherName.size() <= 80 &&
             data.assistantName is string && data.assistantName.size() >= 1 && data.assistantName.size() <= 80 &&
             (!('assistantPhone' in data) || data.assistantPhone == null || (data.assistantPhone is string && data.assistantPhone.size() <= 30)) &&
             (!('assistantEmail' in data) || data.assistantEmail == null || (data.assistantEmail is string && data.assistantEmail.size() <= 120)) &&
             (!('assistantUsername' in data) || data.assistantUsername == null || (data.assistantUsername is string && data.assistantUsername.size() <= 60)) &&
             data.assistantCode is string && data.assistantCode.size() >= 4 && data.assistantCode.size() <= 20 && data.assistantCode.matches('^[A-Z0-9\\-]+$') &&
             data.canScanQr is bool &&
             data.canManageStudents is bool &&
             data.canManageSubscriptions is bool &&
             data.canSendGroupMessages is bool &&
             (!('canManageExams' in data) || data.canManageExams is bool) &&
             (!('canManageLessons' in data) || data.canManageLessons is bool) &&
             (!('canManageRequests' in data) || data.canManageRequests is bool) &&
             (!('canReviewPayments' in data) || data.canReviewPayments is bool) &&
             (!('claimedByUid' in data) || data.claimedByUid == null || (data.claimedByUid is string && data.claimedByUid.size() >= 1 && data.claimedByUid.size() <= 128)) &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidStaffAccess(data) {
      return data.assistantUid is string && data.assistantUid.size() >= 1 && data.assistantUid.size() <= 128 &&
             data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             data.teacherName is string && data.teacherName.size() >= 1 && data.teacherName.size() <= 80 &&
             data.assistantName is string && data.assistantName.size() >= 1 && data.assistantName.size() <= 80 &&
             (!('assistantPhone' in data) || data.assistantPhone == null || (data.assistantPhone is string && data.assistantPhone.size() <= 30)) &&
             (!('assistantEmail' in data) || data.assistantEmail == null || (data.assistantEmail is string && data.assistantEmail.size() <= 120)) &&
             (!('assistantUsername' in data) || data.assistantUsername == null || (data.assistantUsername is string && data.assistantUsername.size() <= 60)) &&
             data.assistantCode is string && data.assistantCode.size() >= 4 && data.assistantCode.size() <= 20 && data.assistantCode.matches('^[A-Z0-9\\-]+$') &&
             data.active is bool &&
             data.canScanQr is bool &&
             data.canManageStudents is bool &&
             data.canManageSubscriptions is bool &&
             data.canSendGroupMessages is bool &&
             (!('canManageExams' in data) || data.canManageExams is bool) &&
             (!('canManageLessons' in data) || data.canManageLessons is bool) &&
             (!('canManageRequests' in data) || data.canManageRequests is bool) &&
             (!('canReviewPayments' in data) || data.canReviewPayments is bool) &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidStudent(data) {
      return data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             data.teacherName is string && data.teacherName.size() >= 1 && data.teacherName.size() <= 80 &&
             (!('subject' in data) || data.subject == null || (data.subject is string && data.subject.size() <= 80)) &&
             (!('email' in data) || data.email == null || (data.email is string && data.email.size() <= 160)) &&
             data.fullName is string && data.fullName.size() >= 1 && data.fullName.size() <= 100 &&
             (!('normalizedFullName' in data) || data.normalizedFullName == null || (data.normalizedFullName is string && data.normalizedFullName.size() <= 120)) &&
             data.gradeLevel is string && data.gradeLevel.size() >= 1 && data.gradeLevel.size() <= 60 &&
             data.groupName is string && data.groupName.size() >= 1 && data.groupName.size() <= 60 &&
             (!('phone' in data) || data.phone == null || (data.phone is string && data.phone.size() <= 300)) &&
             (!('guardianPhone' in data) || data.guardianPhone == null || (data.guardianPhone is string && data.guardianPhone.size() <= 300)) &&
             data.monthlyFee is number && data.monthlyFee >= 0 && data.monthlyFee <= 1000000 &&
             data.currency is string && data.currency.size() >= 1 && data.currency.size() <= 10 &&
             data.joinCode is string && data.joinCode.size() >= 4 && data.joinCode.size() <= 20 && data.joinCode.matches('^[A-Z0-9\\-]+$') &&
             (!('guardianCode' in data) || data.guardianCode == null || (data.guardianCode is string && data.guardianCode.size() >= 4 && data.guardianCode.size() <= 20 && data.guardianCode.matches('^[A-Z0-9\\-]+$'))) &&
             data.status in ['ACTIVE', 'INACTIVE'] &&
             (!('notes' in data) || data.notes == null || (data.notes is string && data.notes.size() <= 1200)) &&
             (!('encrypted' in data) || data.encrypted == null || data.encrypted is bool) &&
             (!('studentUid' in data) || data.studentUid == null || (data.studentUid is string && data.studentUid.size() >= 1 && data.studentUid.size() <= 128)) &&
             (!('guardianUid' in data) || data.guardianUid == null || (data.guardianUid is string && data.guardianUid.size() >= 1 && data.guardianUid.size() <= 128)) &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidInviteCode(data) {
      return data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             data.teacherName is string && data.teacherName.size() >= 1 && data.teacherName.size() <= 80 &&
             (!('subject' in data) || data.subject == null || (data.subject is string && data.subject.size() <= 80)) &&
             (!('email' in data) || data.email == null || (data.email is string && data.email.size() <= 160)) &&
             data.studentId is string && isValidId(data.studentId) &&
             data.gradeLevel is string && data.gradeLevel.size() >= 1 && data.gradeLevel.size() <= 60 &&
             data.groupName is string && data.groupName.size() >= 1 && data.groupName.size() <= 60 &&
             (!('claimedByUid' in data) || data.claimedByUid == null || (data.claimedByUid is string && data.claimedByUid.size() >= 1 && data.claimedByUid.size() <= 128)) &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidAttendance(data) {
      return data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             data.studentId is string && isValidId(data.studentId) &&
             data.studentName is string && data.studentName.size() >= 1 && data.studentName.size() <= 100 &&
             data.groupName is string && data.groupName.size() >= 1 && data.groupName.size() <= 60 &&
             (!('groupId' in data) || data.groupId == null || (data.groupId is string && data.groupId.matches('^g[0-9a-f]{20}$'))) &&
             (!('studentUid' in data) || data.studentUid == null || (data.studentUid is string && data.studentUid.size() >= 1 && data.studentUid.size() <= 128)) &&
             (!('guardianUid' in data) || data.guardianUid == null || (data.guardianUid is string && data.guardianUid.size() >= 1 && data.guardianUid.size() <= 128)) &&
             data.dateKey is string && data.dateKey.size() == 10 && data.dateKey.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$') &&
             data.status in ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'] &&
             (!('checkInTime' in data) || data.checkInTime == null || (data.checkInTime is string && data.checkInTime.size() <= 20)) &&
             (!('checkOutTime' in data) || data.checkOutTime == null || (data.checkOutTime is string && data.checkOutTime.size() <= 20)) &&
             data.recordedBy in ['TEACHER', 'ASSISTANT', 'STUDENT'] &&
             (!('notes' in data) || data.notes == null || (data.notes is string && data.notes.size() <= 300)) &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidGroupAnnouncement(data) {
      return data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             data.senderUid is string && data.senderUid.size() >= 1 && data.senderUid.size() <= 128 &&
             data.senderName is string && data.senderName.size() >= 1 && data.senderName.size() <= 80 &&
             data.senderRole in ['TEACHER', 'ASSISTANT', 'PLATFORM_OWNER'] &&
             data.groupName is string && data.groupName.size() >= 1 && data.groupName.size() <= 60 &&
             (!('gradeLevel' in data) || data.gradeLevel == null || (data.gradeLevel is string && data.gradeLevel.size() <= 60)) &&
             data.title is string && data.title.size() >= 1 && data.title.size() <= 120 &&
             data.body is string && data.body.size() >= 1 && data.body.size() <= 2000 &&
             data.recipientUids is list && data.recipientUids.size() <= 500 &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidSupportTicket(data) {
      return data.reporterUid is string && data.reporterUid.size() >= 1 && data.reporterUid.size() <= 128 &&
             data.reporterName is string && data.reporterName.size() >= 1 && data.reporterName.size() <= 80 &&
             data.reporterEmail is string && data.reporterEmail.size() <= 120 &&
             data.reporterRole in ['PLATFORM_OWNER', 'TEACHER', 'ASSISTANT', 'STUDENT', 'GUARDIAN'] &&
             (!('affiliatedTeacherId' in data) || data.affiliatedTeacherId == null || (data.affiliatedTeacherId is string && data.affiliatedTeacherId.size() <= 128)) &&
             (!('affiliatedTeacherName' in data) || data.affiliatedTeacherName == null || (data.affiliatedTeacherName is string && data.affiliatedTeacherName.size() <= 80)) &&
             (!('affiliatedStudentName' in data) || data.affiliatedStudentName == null || (data.affiliatedStudentName is string && data.affiliatedStudentName.size() <= 100)) &&
             (!('affiliatedGroupName' in data) || data.affiliatedGroupName == null || (data.affiliatedGroupName is string && data.affiliatedGroupName.size() <= 60)) &&
             (!('senderRole' in data) || data.senderRole == null || data.senderRole in ['student', 'teacher']) &&
             (!('senderId' in data) || data.senderId == null || (data.senderId is string && data.senderId.size() <= 128)) &&
             (!('studentUid' in data) || data.studentUid == null || (data.studentUid is string && data.studentUid.size() <= 128)) &&
             (!('senderName' in data) || data.senderName == null || (data.senderName is string && data.senderName.size() <= 120)) &&
             (!('whatsappPhone' in data) || data.whatsappPhone == null || (data.whatsappPhone is string && data.whatsappPhone.size() <= 30)) &&
             (!('phone' in data) || data.phone == null || (data.phone is string && data.phone.size() <= 30)) &&
             (!('parentPhone' in data) || data.parentPhone == null || (data.parentPhone is string && data.parentPhone.size() <= 30)) &&
             (!('teacherId' in data) || data.teacherId == null || (data.teacherId is string && data.teacherId.size() <= 128)) &&
             (!('teacherName' in data) || data.teacherName == null || (data.teacherName is string && data.teacherName.size() <= 100)) &&
             (!('studentCode' in data) || data.studentCode == null || (data.studentCode is string && data.studentCode.size() <= 40)) &&
             (!('attachmentDataUrl' in data) || data.attachmentDataUrl == null ||
              (data.attachmentDataUrl is string &&
               data.attachmentDataUrl.size() <= 250000 &&
               data.attachmentDataUrl.matches('^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$'))) &&
             (!('attachmentName' in data) || data.attachmentName == null || (data.attachmentName is string && data.attachmentName.size() <= 120)) &&
             data.category in ['TECHNICAL', 'ACCOUNT', 'ATTENDANCE_QR', 'SUBSCRIPTION', 'OTHER'] &&
             data.subject is string && data.subject.size() >= 1 && data.subject.size() <= 120 &&
             data.description is string && data.description.size() >= 1 && data.description.size() <= 2000 &&
             data.status in ['OPEN', 'IN_PROGRESS', 'RESOLVED'] &&
             (!('ownerReply' in data) || data.ownerReply == null || (data.ownerReply is string && data.ownerReply.size() <= 2000)) &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidExamResult(data) {
      return data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             data.studentId is string && data.studentId.size() >= 1 && data.studentId.size() <= 128 &&
             data.studentName is string && data.studentName.size() >= 1 && data.studentName.size() <= 100 &&
             data.groupName is string && data.groupName.size() >= 1 && data.groupName.size() <= 60 &&
             (!('groupId' in data) || data.groupId == null || (data.groupId is string && data.groupId.matches('^g[0-9a-f]{20}$'))) &&
             (!('studentUid' in data) || data.studentUid == null || (data.studentUid is string && data.studentUid.size() <= 128)) &&
             (!('guardianUid' in data) || data.guardianUid == null || (data.guardianUid is string && data.guardianUid.size() <= 128)) &&
             data.examTitle is string && data.examTitle.size() >= 1 && data.examTitle.size() <= 120 &&
             data.score is number && data.score >= 0 &&
             data.maxScore is number && data.maxScore > 0 && data.maxScore <= 10000 &&
             data.score <= data.maxScore &&
             data.examDateLabel is string && data.examDateLabel.size() >= 1 && data.examDateLabel.size() <= 40 &&
             (!('notes' in data) || data.notes == null || (data.notes is string && data.notes.size() <= 500)) &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidClassSchedule(data) {
      return data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             data.teacherName is string && data.teacherName.size() >= 1 && data.teacherName.size() <= 80 &&
             data.groupName is string && data.groupName.size() >= 1 && data.groupName.size() <= 60 &&
             data.dayOfWeek in ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI'] &&
             data.startTime is string && data.startTime.size() >= 1 && data.startTime.size() <= 20 &&
             (!('endTime' in data) || data.endTime == null || (data.endTime is string && data.endTime.size() <= 20)) &&
             (!('location' in data) || data.location == null || (data.location is string && data.location.size() <= 120)) &&
             (!('notes' in data) || data.notes == null || (data.notes is string && data.notes.size() <= 400)) &&
             data.recipientUids is list && data.recipientUids.size() <= 500 &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidStudyMaterial(data) {
      return data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             data.teacherName is string && data.teacherName.size() >= 1 && data.teacherName.size() <= 80 &&
             data.groupName is string && data.groupName.size() >= 1 && data.groupName.size() <= 60 &&
             data.materialType in ['NOTES_PDF', 'HOMEWORK', 'VIDEO', 'SUMMARY', 'EXAM_MODEL'] &&
             data.title is string && data.title.size() >= 1 && data.title.size() <= 120 &&
             (!('description' in data) || data.description == null || (data.description is string && data.description.size() <= 1000)) &&
             (!('resourceUrl' in data) || data.resourceUrl == null || (data.resourceUrl is string && data.resourceUrl.size() <= 600 && data.resourceUrl.matches('^https?://.+'))) &&
             (!('dueDateLabel' in data) || data.dueDateLabel == null || (data.dueDateLabel is string && data.dueDateLabel.size() <= 40)) &&
             data.recipientUids is list && data.recipientUids.size() <= 500 &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidHomeworkSubmission(data) {
      return data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             data.materialId is string && data.materialId.size() >= 1 && data.materialId.size() <= 128 &&
             data.materialTitle is string && data.materialTitle.size() >= 1 && data.materialTitle.size() <= 120 &&
             data.studentId is string && data.studentId.size() >= 1 && data.studentId.size() <= 128 &&
             data.studentName is string && data.studentName.size() >= 1 && data.studentName.size() <= 100 &&
             data.groupName is string && data.groupName.size() >= 1 && data.groupName.size() <= 60 &&
             data.studentUid is string && data.studentUid.size() >= 1 && data.studentUid.size() <= 128 &&
             (!('guardianUid' in data) || data.guardianUid == null || (data.guardianUid is string && data.guardianUid.size() <= 128)) &&
             data.status in ['SUBMITTED', 'COMPLETED', 'NEEDS_REVISION'] &&
             (!('submissionNote' in data) || data.submissionNote == null || (data.submissionNote is string && data.submissionNote.size() <= 1000)) &&
             (!('submissionUrl' in data) || data.submissionUrl == null || (data.submissionUrl is string && data.submissionUrl.size() <= 600 && data.submissionUrl.matches('^https?://.+'))) &&
             (!('teacherFeedback' in data) || data.teacherFeedback == null || (data.teacherFeedback is string && data.teacherFeedback.size() <= 1000)) &&
             (!('score' in data) || data.score == null || (data.score is number && data.score >= 0 && data.score <= 100)) &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidTeacherExpense(data) {
      return data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             data.monthKey is string && data.monthKey.matches('^20[0-9]{2}-[0-9]{2}$') &&
             data.category in ['HALL_RENT', 'PRINTING', 'ASSISTANT_SALARY', 'EQUIPMENT', 'OTHER'] &&
             data.title is string && data.title.size() >= 1 && data.title.size() <= 120 &&
             data.amount is number && data.amount > 0 && data.amount <= 10000000 &&
             data.currency is string && data.currency.size() >= 1 && data.currency.size() <= 12 &&
             data.expenseDateLabel is string && data.expenseDateLabel.size() >= 1 && data.expenseDateLabel.size() <= 40 &&
             (!('notes' in data) || data.notes == null || (data.notes is string && data.notes.size() <= 500)) &&
             isValidTimestamp(data.createdAt) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidWorkspaceSummary(data) {
      return data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             (!('totalStudents' in data) || (data.totalStudents is number && data.totalStudents >= -100000 && data.totalStudents <= 1000000)) &&
             (!('activeStudents' in data) || (data.activeStudents is number && data.activeStudents >= -100000 && data.activeStudents <= 1000000)) &&
             (!('activeStudentsCount' in data) || (data.activeStudentsCount is number && data.activeStudentsCount >= -100000 && data.activeStudentsCount <= 1000000)) &&
             (!('totalExpectedMonthlyFee' in data) || (data.totalExpectedMonthlyFee is number && data.totalExpectedMonthlyFee >= -100000000 && data.totalExpectedMonthlyFee <= 1000000000)) &&
             (!('currentMonthKey' in data) || data.currentMonthKey == null || (data.currentMonthKey is string && data.currentMonthKey.matches('^20[0-9]{2}-[0-9]{2}$'))) &&
             (!('monthlyCollectedRevenue' in data) || (data.monthlyCollectedRevenue is number && data.monthlyCollectedRevenue >= -100000000 && data.monthlyCollectedRevenue <= 1000000000)) &&
             (!('lastAttendanceDateKey' in data) || data.lastAttendanceDateKey == null || (data.lastAttendanceDateKey is string && data.lastAttendanceDateKey.matches('^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'))) &&
             (!('todayPresentCount' in data) || (data.todayPresentCount is number && data.todayPresentCount >= -100000 && data.todayPresentCount <= 1000000)) &&
             (!('todayAbsentCount' in data) || (data.todayAbsentCount is number && data.todayAbsentCount >= -100000 && data.todayAbsentCount <= 1000000)) &&
             (!('groupsCount' in data) || (data.groupsCount is number && data.groupsCount >= 0 && data.groupsCount <= 10000)) &&
             (!('examsCount' in data) || (data.examsCount is number && data.examsCount >= 0 && data.examsCount <= 1000000)) &&
             (!('materialsCount' in data) || (data.materialsCount is number && data.materialsCount >= 0 && data.materialsCount <= 1000000)) &&
             (!('filesCount' in data) || (data.filesCount is number && data.filesCount >= 0 && data.filesCount <= 1000000)) &&
             (!('storageBytes' in data) || (data.storageBytes is number && data.storageBytes >= 0 && data.storageBytes <= 100000000000)) &&
             (!('readsCount' in data) || (data.readsCount is number && data.readsCount >= 0 && data.readsCount <= 1000000000)) &&
             (!('writesCount' in data) || (data.writesCount is number && data.writesCount >= 0 && data.writesCount <= 1000000000)) &&
             (!('functionsCount' in data) || (data.functionsCount is number && data.functionsCount >= 0 && data.functionsCount <= 1000000000)) &&
             (!('createdAt' in data) || data.createdAt == null || isValidTimestamp(data.createdAt)) &&
             isValidTimestamp(data.updatedAt);
    }

    function isValidAttendanceSession(data) {
      return data.teacherId is string && data.teacherId.size() >= 1 && data.teacherId.size() <= 128 &&
             data.dateKey is string && data.dateKey.matches('^20[0-9]{2}-[0-9]{2}-[0-9]{2}$') &&
             data.entries is map && data.entries.size() <= 2000 &&
             (!('presentCount' in data) || (data.presentCount is number && data.presentCount >= 0 && data.presentCount <= 10000)) &&
             (!('lateCount' in data) || (data.lateCount is number && data.lateCount >= 0 && data.lateCount <= 10000)) &&
             (!('absentCount' in data) || (data.absentCount is number && data.absentCount >= 0 && data.absentCount <= 10000)) &&
             (!('excusedCount' in data) || (data.excusedCount is number && data.excusedCount >= 0 && data.excusedCount <= 10000)) &&
             (!('createdAt' in data) || data.createdAt == null || isValidTimestamp(data.createdAt)) &&
             isValidTimestamp(data.updatedAt);
    }

    // --- 0. PLATFORM OWNERS & ADMIN TEAM REGISTRY ---
    match /platform_owners/{uid} {
      allow get: if isSignedIn() && isValidId(uid) && request.auth.uid == uid;
      allow list, create, update, delete: if false;
    }

    match /admin_team/{uid} {
      allow get: if isSignedIn() && isValidId(uid) && (request.auth.uid == uid || isPlatformOwner());
      allow list, delete: if isPlatformOwner();
      allow create, update: if isPlatformOwner() &&
                               isValidId(uid) &&
                               incoming().uid == uid &&
                               incoming().displayName is string && incoming().displayName.size() >= 1 && incoming().displayName.size() <= 80 &&
                               incoming().email is string && incoming().email.size() >= 5 && incoming().email.size() <= 160 &&
                               incoming().roleTitle is string && incoming().roleTitle.size() >= 1 && incoming().roleTitle.size() <= 60 &&
                               incoming().active is bool &&
                               incoming().permissions is map &&
                               incoming().createdBy == request.auth.uid &&
                               incoming().keys().hasAll(['uid', 'displayName', 'email', 'roleTitle', 'active', 'permissions', 'createdBy', 'createdAt', 'updatedAt']) &&
                               incoming().keys().hasOnly(['uid', 'displayName', 'email', 'roleTitle', 'active', 'permissions', 'createdBy', 'createdAt', 'updatedAt', 'phone']) &&
                               (!('phone' in incoming()) || (incoming().phone is string && incoming().phone.size() <= 20)) &&
                               isValidTimestamp(incoming().createdAt) &&
                               isValidTimestamp(incoming().updatedAt);
    }

    // --- 1. USERS COLLECTION ---
    match /users/{userId} {
      allow get: if isSignedIn() && isValidId(userId) &&
                    (request.auth.uid == userId ||
                     isPlatformOwner() ||
                     adminHasPerm('canManageBilling') ||
                     adminHasPerm('canManageTeachers') ||
                     adminHasPerm('canViewOverview') ||
                     adminHasPerm('canViewReports'));
      allow list: if isPlatformOwner() || adminHasPerm('canViewOverview') || adminHasPerm('canViewReports');

      allow create: if isSignedIn() &&
                       isValidId(userId) &&
                       ((request.auth.uid == userId && incoming().userId == request.auth.uid) ||
                        (isPlatformOwner() && incoming().accountMode == 'ADMIN_STAFF' && incoming().userId == userId)) &&
                       incoming().keys().hasAll(['userId', 'displayName', 'accountMode', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['userId', 'displayName', 'email', 'accountMode', 'webPortalAllowed', 'subject', 'educationalStage', 'phone', 'gradeLevel', 'guardianPhone', 'governorate', 'city', 'workspaceCode', 'assignedTeacherId', 'assignedTeacherName', 'assistantCode', 'mustChangePassword', 'username', 'welcomeSeenAt', 'createdAt', 'updatedAt']) &&
                       (incoming().get('workspaceCode', null) == null || isPlatformOwner() ||
                        getAfter(/databases/$(database)/documents/teacher_workspaces/$(incoming().workspaceCode)).data.get('ownerUid', null) == request.auth.uid) &&
                       // Teachers sign up with email + password: the address must be confirmed first.
                       (incoming().accountMode != 'TEACHER' || request.auth.token.email_verified == true) &&
                       isValidUserProfile(incoming());

      // mustChangePassword is cleared by functions/passwordChange.js only, after the password really changed
      allow update: if isSignedIn() &&
                       isValidId(userId) &&
                       isValidUserProfile(incoming()) &&
                       (request.auth.uid == userId || isPlatformOwner()) &&
                       (isPlatformOwner() ||
                        (incoming().accountMode == existing().accountMode &&
                         (!('webPortalAllowed' in existing()) || incoming().webPortalAllowed == existing().webPortalAllowed))) &&
                       incoming().userId == existing().userId &&
                       incoming().createdAt == existing().createdAt &&
                       (incoming().get('workspaceCode', null) == existing().get('workspaceCode', null) || isPlatformOwner() ||
                        (incoming().get('workspaceCode', null) is string &&
                         get(/databases/$(database)/documents/teacher_workspaces/$(incoming().workspaceCode)).data.get('ownerUid', null) == request.auth.uid &&
                         (existing().get('workspaceCode', null) == null ||
                          get(/databases/$(database)/documents/teacher_workspaces/$(incoming().workspaceCode)).data.get('createdByUid', null) != request.auth.uid))) &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['displayName', 'email', 'accountMode', 'webPortalAllowed', 'subject', 'educationalStage', 'phone', 'gradeLevel', 'guardianPhone', 'governorate', 'city', 'workspaceCode', 'assignedTeacherId', 'assignedTeacherName', 'assistantCode', 'username', 'welcomeSeenAt', 'updatedAt']);

      allow delete: if isPlatformOwner();
    }

    // --- 1B. WEB PORTAL ACCESS GATE (BLOCKS STUDENT & GUARDIAN UIDS FROM WEB) ---
    match /web_portal_sessions/{uid} {
      allow get, create, update: if isSignedIn() &&
                                    isValidId(uid) &&
                                    request.auth.uid == uid &&
                                    exists(/databases/$(database)/documents/users/$(uid)) &&
                                    get(/databases/$(database)/documents/users/$(uid)).data.accountMode in ['PLATFORM_OWNER', 'ADMIN_STAFF', 'TEACHER', 'ASSISTANT'] &&
                                    get(/databases/$(database)/documents/users/$(uid)).data.webPortalAllowed == true;
      allow list, delete: if false;
    }

    // --- 1C. TEACHER SIGN-UP WAITING FOR EMAIL VERIFICATION ---
    // The sign-up form is parked here until the signer confirms their address. Only then can /users and
    // /teacher_workspaces be written (both rules require email_verified). Private to the signer.
    match /pending_teacher_signups/{uid} {
      allow get: if isSignedIn() && isValidId(uid) && request.auth.uid == uid;
      allow list: if false;

      allow create, update: if isSignedIn() &&
                               isValidId(uid) &&
                               request.auth.uid == uid &&
                               incoming().userId == uid &&
                               incoming().keys().hasAll(['userId', 'displayName', 'subject', 'createdAt', 'updatedAt']) &&
                               incoming().keys().hasOnly(['userId', 'displayName', 'email', 'subject', 'educationalStage', 'phone', 'referralCode', 'createdAt', 'updatedAt']) &&
                               incoming().displayName is string && incoming().displayName.size() >= 1 && incoming().displayName.size() <= 80 &&
                               incoming().subject is string && incoming().subject.size() >= 1 && incoming().subject.size() <= 80 &&
                               (!('email' in incoming()) || (incoming().email is string && incoming().email.size() <= 160)) &&
                               (!('educationalStage' in incoming()) || (incoming().educationalStage is string && incoming().educationalStage.size() <= 80)) &&
                               (!('phone' in incoming()) || (incoming().phone is string && incoming().phone.size() <= 30)) &&
                               (!('referralCode' in incoming()) || (incoming().referralCode is string && incoming().referralCode.matches('^REF-[A-Z0-9]{4,12}$'))) &&
                               isValidTimestamp(incoming().createdAt) &&
                               isValidTimestamp(incoming().updatedAt);

      allow delete: if isSignedIn() && isValidId(uid) && request.auth.uid == uid;
    }

    // --- 2. PLATFORM OWNER -> TEACHER WORKSPACES ---
    function _validSoftDeleteStu(stu, owner, stuPath) {
      return stu.teacherId == owner &&
             stu.get('isDeleted', false) != true &&
             getAfter(stuPath).data.isDeleted == true;
    }

    function isStudentSoftDeleteEvent(owner, eventId) {
      let stuPath = /databases/$(database)/documents/students/$(eventId);
      return exists(stuPath) && _validSoftDeleteStu(get(stuPath).data, owner, stuPath);
    }

    function _validStaffRelease(s, owner, staffPath) {
      return s.teacherId == owner &&
             s.active == true &&
             getAfter(staffPath).data.active == false;
    }

    function isAssistantReleaseEvent(owner, eventId) {
      let codePath = /databases/$(database)/documents/assistant_codes/$(eventId);
      let staffPath = /databases/$(database)/documents/staff_access/$(eventId);
      return (exists(codePath) &&
              get(codePath).data.teacherId == owner &&
              get(codePath).data.get('claimedByUid', null) == null &&
              !existsAfter(codePath)) ||
             (exists(staffPath) &&
              _validStaffRelease(get(staffPath).data, owner, staffPath));
    }

    function isValidWsCounter(inc, ext, changed) {
      let isStu = 'studentsCount' in changed;
      let field = isStu ? 'studentsCount' : 'assistantsCount';
      let maxVal = isStu ? 1000000 : 10000;
      let next = inc[field];
      let raw = ext.get(field, 0);
      let prev = (raw is number && raw >= 0) ? raw : 0;
      let owner = ext.get('ownerUid', null);
      return field in changed &&
             field in inc &&
             changed.hasOnly([field, 'lastCounterEventId', 'updatedAt']) &&
             owner != null &&
             next is int && next >= 0 && next <= maxVal &&
             (owner == request.auth.uid || (isStu && assistantCanManageStudents(owner))) &&
             ((next == prev + 1 && inc.get('lastCounterEventId', null) is string) ||
              // The id may already be there (releasing what was just added), so it need not change.
              // "Once per release" comes from the event check: the record must flip in this batch.
              ('lastCounterEventId' in inc &&
               'updatedAt' in changed &&
               next == prev - 1 &&
               isValidId(inc.lastCounterEventId) &&
               (isStu
                 ? isStudentSoftDeleteEvent(owner, inc.lastCounterEventId)
                 : isAssistantReleaseEvent(owner, inc.lastCounterEventId))));
    }

    function isValidWsAdmin(inc) {
      return inc.teacherName is string && inc.teacherName.size() >= 1 && inc.teacherName.size() <= 80 &&
             inc.subject is string && inc.subject.size() >= 1 && inc.subject.size() <= 80 &&
             inc.status in ['ACTIVE', 'SUSPENDED'] &&
             (!('educationalStage' in inc) || inc.educationalStage == null || (inc.educationalStage is string && inc.educationalStage.size() <= 80)) &&
             (!('teacherPhone' in inc) || inc.teacherPhone == null || (inc.teacherPhone is string && inc.teacherPhone.size() <= 30)) &&
             (!('studentsCount' in inc) || (inc.studentsCount is int && inc.studentsCount >= 0 && inc.studentsCount <= 1000000)) &&
             (!('assistantsCount' in inc) || (inc.assistantsCount is int && inc.assistantsCount >= 0 && inc.assistantsCount <= 10000)) &&
             (!('lastCounterEventId' in inc) || inc.lastCounterEventId == null || (inc.lastCounterEventId is string && inc.lastCounterEventId.size() <= 128)) &&
             (!('branding' in inc) || isValidWorkspaceBranding(inc.branding));
    }

    function isValidWorkspaceBranding(b) {
      return b == null ||
             (b is map &&
              b.keys().hasOnly(['centerName', 'logoDataUrl', 'accentColor', 'tagline']) &&
              (!('centerName' in b) || b.centerName == null || (b.centerName is string && b.centerName.size() <= 80)) &&
              (!('tagline' in b) || b.tagline == null || (b.tagline is string && b.tagline.size() <= 100)) &&
              (!('logoDataUrl' in b) || b.logoDataUrl == null ||
               (b.logoDataUrl is string && b.logoDataUrl.size() <= 120000 &&
                b.logoDataUrl.matches('^data:image/(webp|jpeg|png);base64,.*'))) &&
              (!('accentColor' in b) || b.accentColor == null ||
               (b.accentColor is string && b.accentColor.matches('^#[0-9A-Fa-f]{6}$'))));
    }

    function canUpdateTeacherWorkspace(workspaceCode) {
      let inc = request.resource.data;
      let ext = resource.data;
      let changed = inc.diff(ext).affectedKeys();
      return isSignedIn() &&
             isValidId(workspaceCode) &&
             isValidTimestamp(inc.updatedAt) &&
             ((changed.hasOnly(['ownerUid', 'updatedAt']) &&
               ext.status == 'ACTIVE' &&
               !('ownerUid' in ext) &&
               'ownerUid' in inc &&
               inc.ownerUid == request.auth.uid &&
               inc.ownerUid.size() >= 1 &&
               inc.ownerUid.size() <= 128) ||
              isValidWsCounter(inc, ext, changed) ||
              (changed.hasOnly(['branding', 'updatedAt']) &&
               'branding' in changed &&
               'ownerUid' in ext && ext.ownerUid == request.auth.uid &&
               workspaceHasFeature(ext, 'customBranding') &&
               isValidWorkspaceBranding(inc.get('branding', null))) ||
              (changed.hasOnly(['teacherName', 'subject', 'educationalStage', 'teacherPhone', 'status', 'planId', 'planName', 'planStartedAt', 'planExpiresAt', 'subscriptionExpiresAt', 'planMaxStudents', 'planMaxAssistants', 'planFeatures', 'customFeatureOverrides', 'subscriptionStatus', 'studentsCount', 'assistantsCount', 'lastCounterEventId', 'branding', 'updatedAt']) &&
               (isPlatformOwner() || adminCanManageTeacherOrBilling()) &&
               isValidWsAdmin(inc)));
    }

    match /teacher_workspaces/{workspaceCode} {
      // Unclaimed (admin-created) workspaces stay readable so their teacher can claim them.
      allow get: if isSignedIn() && isValidId(workspaceCode) &&
                    (resource == null || !('ownerUid' in existing()) || existing().ownerUid == request.auth.uid ||
                     isActiveAssistantOf(existing().ownerUid) || isPlatformOwner() || adminCanReadWorkspaces());
      allow list: if isPlatformOwner() ||
                     adminCanReadWorkspaces() ||
                     (isSignedIn() && 'ownerUid' in existing() &&
                      (existing().ownerUid == request.auth.uid ||
                       (existing().ownerUid != null && isActiveAssistantOf(existing().ownerUid))));

      allow create: if (isOwnerOrPerm('canManageTeachers') &&
                       isValidId(workspaceCode) &&
                       incoming().createdByUid == request.auth.uid &&
                       incoming().workspaceCode == workspaceCode &&
                       !('ownerUid' in incoming()) &&
                       incoming().keys().hasAll(['createdByUid', 'teacherName', 'subject', 'workspaceCode', 'status', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['createdByUid', 'teacherName', 'subject', 'educationalStage', 'teacherPhone', 'workspaceCode', 'status', 'planId', 'planName', 'planMaxStudents', 'planMaxAssistants', 'planFeatures', 'subscriptionStatus', 'studentsCount', 'assistantsCount', 'createdAt', 'updatedAt']) &&
                       (!('studentsCount' in incoming()) || incoming().studentsCount == 0) &&
                       (!('assistantsCount' in incoming()) || incoming().assistantsCount == 0) &&
                       isValidTeacherWorkspace(incoming())) ||
                      (isSignedIn() &&
                       // A teacher can only open a workspace after confirming the sign-up email address.
                       request.auth.token.email_verified == true &&
                       isValidId(workspaceCode) &&
                       incoming().createdByUid == request.auth.uid &&
                       incoming().ownerUid == request.auth.uid &&
                       incoming().workspaceCode == workspaceCode &&
                       incoming().status == 'ACTIVE' &&
                       // No plans: every new teacher gets a free, unlimited, non-expiring workspace.
                       // The platform earns a commission per enrolled student instead (platform_settings/marketplace).
                       incoming().planId == 'free' &&
                       incoming().planMaxStudents == null &&
                       incoming().planMaxAssistants == null &&
                       incoming().subscriptionStatus == 'active' &&
                       isTrialFeatures(incoming().planFeatures) &&
                       incoming().keys().hasAll(['createdByUid', 'ownerUid', 'teacherName', 'subject', 'workspaceCode', 'status', 'planId', 'planName', 'planMaxStudents', 'planMaxAssistants', 'planFeatures', 'subscriptionStatus', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['createdByUid', 'ownerUid', 'teacherName', 'subject', 'educationalStage', 'teacherPhone', 'workspaceCode', 'status', 'planId', 'planName', 'planMaxStudents', 'planMaxAssistants', 'planFeatures', 'subscriptionStatus', 'studentsCount', 'assistantsCount', 'createdAt', 'updatedAt']) &&
                       (!('studentsCount' in incoming()) || incoming().studentsCount == 0) &&
                       (!('assistantsCount' in incoming()) || incoming().assistantsCount == 0) &&
                       isValidTeacherWorkspace(incoming()));

      allow update: if canUpdateTeacherWorkspace(workspaceCode);

      allow delete: if isPlatformOwner() && isValidId(workspaceCode);
    }

    // --- 3. PER-TEACHER AES-256-GCM KEY VAULT ---
    match /workspace_keys/{teacherId} {
      allow get: if isSignedIn() &&
                    isValidId(teacherId) &&
                    (request.auth.uid == teacherId ||
                     assistantCanManageStudents(teacherId) ||
                     canInspectWs());
      allow list: if false;

      allow create: if isSignedIn() &&
                       isValidId(teacherId) &&
                       request.auth.uid == teacherId &&
                       incoming().teacherId == request.auth.uid &&
                       incoming().keys().hasAll(['teacherId', 'keyMaterial', 'algorithm', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'keyMaterial', 'algorithm', 'createdAt', 'updatedAt']) &&
                       isValidWorkspaceKey(incoming());

      allow update, delete: if false;
    }

    // --- 3B. ASSISTANT INVITE CODES ---
    match /assistant_codes/{assistantCode} {
      // Unclaimed codes are readable so they can be redeemed; used ones only by their claimer and staff.
      allow get: if isSignedIn() && isValidId(assistantCode) &&
                    (resource == null || !('claimedByUid' in existing()) || existing().claimedByUid == request.auth.uid ||
                     existing().teacherId == request.auth.uid || isActiveAssistantOf(existing().teacherId) || canInspectWs());
      allow list: if canInspectWs() || (isSignedIn() && existing().teacherId == request.auth.uid);

      allow create: if isSignedIn() &&
                       isValidId(assistantCode) &&
                       (incoming().teacherId == request.auth.uid || isPlatformOwner()) &&
                       incoming().assistantCode == assistantCode &&
                       !('claimedByUid' in incoming()) &&
                       incoming().keys().hasAll(['teacherId', 'teacherName', 'assistantName', 'assistantCode', 'canScanQr', 'canManageStudents', 'canManageSubscriptions', 'canSendGroupMessages', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'teacherName', 'assistantName', 'assistantPhone', 'assistantCode', 'canScanQr', 'canManageStudents', 'canManageSubscriptions', 'canSendGroupMessages', 'canManageExams', 'canManageLessons', 'canManageRequests', 'canReviewPayments', 'createdAt', 'updatedAt']) &&
                       isValidAssistantCode(incoming()) &&
                       (isPlatformOwner() ||
                        (hasTeacherWorkspace(incoming().teacherId) &&
                         isWorkspacePlanActive(teacherWs(incoming().teacherId)) &&
                         teacherWsAfter(incoming().teacherId).assistantsCount == wsCount(teacherWs(incoming().teacherId), 'assistantsCount') + 1 &&
                         teacherWsAfter(incoming().teacherId).get('lastCounterEventId', null) == assistantCode &&
                         ('planMaxAssistants' in teacherWs(incoming().teacherId)) &&
                         (teacherWs(incoming().teacherId).planMaxAssistants == null ||
                          teacherWsAfter(incoming().teacherId).assistantsCount <= teacherWs(incoming().teacherId).planMaxAssistants)));

      allow update: if isSignedIn() &&
                       isValidId(assistantCode) &&
                       isValidAssistantCode(incoming()) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().assistantCode == existing().assistantCode &&
                       incoming().createdAt == existing().createdAt &&
                       (
                         (!('claimedByUid' in existing()) &&
                          'claimedByUid' in incoming() &&
                          incoming().claimedByUid == request.auth.uid &&
                          incoming().diff(existing()).affectedKeys().hasOnly(['claimedByUid', 'updatedAt'])) ||
                         ((existing().teacherId == request.auth.uid || isPlatformOwner()) &&
                          trialAllowsWrite(existing().teacherId) &&
                          incoming().diff(existing()).affectedKeys().hasOnly(['assistantName', 'assistantPhone', 'canScanQr', 'canManageStudents', 'canManageSubscriptions', 'canSendGroupMessages', 'canManageExams', 'canManageLessons', 'canManageRequests', 'canReviewPayments', 'updatedAt']))
                       );

      allow delete: if isSignedIn() && isValidId(assistantCode) && (existing().teacherId == request.auth.uid || isPlatformOwner());
    }

    // --- 3C. ACTIVE ASSISTANT RBAC ACCESS (KEYED BY ASSISTANT UID) ---
    match /staff_access/{assistantUid} {
      allow get: if isSignedIn() &&
                    isValidId(assistantUid) &&
                    (canInspectWs() ||
                     adminHasPerm('canManageSupport') ||
                     adminHasPerm('canManageTeachers') ||
                     adminHasPerm('canViewOverview') ||
                     request.auth.uid == assistantUid ||
                     existing().teacherId == request.auth.uid);

      allow list: if canInspectWs() ||
                     adminHasPerm('canManageSupport') ||
                     adminHasPerm('canManageTeachers') ||
                     adminHasPerm('canViewOverview') ||
                     (isSignedIn() && existing().teacherId == request.auth.uid);

      // Assistant claims invite atomically; permissions MUST match the teacher's /assistant_codes/{code}
      allow create: if isSignedIn() &&
                       isValidId(assistantUid) &&
                       trialAllowsWrite(incoming().teacherId) &&
                       request.auth.uid == assistantUid &&
                       incoming().assistantUid == request.auth.uid &&
                       incoming().active == true &&
                       incoming().keys().hasAll(['assistantUid', 'teacherId', 'teacherName', 'assistantName', 'assistantCode', 'active', 'canScanQr', 'canManageStudents', 'canManageSubscriptions', 'canSendGroupMessages', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['assistantUid', 'teacherId', 'teacherName', 'assistantName', 'assistantEmail', 'assistantUsername', 'assistantPhone', 'assistantCode', 'active', 'canScanQr', 'canManageStudents', 'canManageSubscriptions', 'canSendGroupMessages', 'canManageExams', 'canManageLessons', 'canManageRequests', 'canReviewPayments', 'createdAt', 'updatedAt']) &&
                       isValidStaffAccess(incoming()) &&
                       exists(/databases/$(database)/documents/assistant_codes/$(incoming().assistantCode)) &&
                       !('claimedByUid' in get(/databases/$(database)/documents/assistant_codes/$(incoming().assistantCode)).data) &&
                       getAfter(/databases/$(database)/documents/assistant_codes/$(incoming().assistantCode)).data.claimedByUid == request.auth.uid &&
                       get(/databases/$(database)/documents/assistant_codes/$(incoming().assistantCode)).data.teacherId == incoming().teacherId &&
                       get(/databases/$(database)/documents/assistant_codes/$(incoming().assistantCode)).data.canScanQr == incoming().canScanQr &&
                       get(/databases/$(database)/documents/assistant_codes/$(incoming().assistantCode)).data.canManageStudents == incoming().canManageStudents &&
                       get(/databases/$(database)/documents/assistant_codes/$(incoming().assistantCode)).data.canManageSubscriptions == incoming().canManageSubscriptions &&
                       get(/databases/$(database)/documents/assistant_codes/$(incoming().assistantCode)).data.canSendGroupMessages == incoming().canSendGroupMessages &&
                       incoming().get('canManageExams', false) == get(/databases/$(database)/documents/assistant_codes/$(incoming().assistantCode)).data.get('canManageExams', false) &&
                       incoming().get('canManageLessons', false) == get(/databases/$(database)/documents/assistant_codes/$(incoming().assistantCode)).data.get('canManageLessons', false) &&
                       incoming().get('canManageRequests', false) == get(/databases/$(database)/documents/assistant_codes/$(incoming().assistantCode)).data.get('canManageRequests', false) &&
                       incoming().get('canReviewPayments', false) == get(/databases/$(database)/documents/assistant_codes/$(incoming().assistantCode)).data.get('canReviewPayments', false);

      allow update: if isSignedIn() &&
                       isValidId(assistantUid) &&
                       isValidStaffAccess(incoming()) &&
                       (existing().teacherId == request.auth.uid || isPlatformOwner() ||
                        // support staff may stop or restart an assistant; what the assistant may do is the teacher's decision
                        (adminHasPerm('canManageSupport') &&
                         incoming().diff(existing()).affectedKeys().hasOnly(['active', 'updatedAt']))) &&
                       incoming().assistantUid == existing().assistantUid &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().assistantCode == existing().assistantCode &&
                       incoming().createdAt == existing().createdAt &&
                       // Revoking an assistant stays possible after the trial ends.
                       (incoming().active == false || trialAllowsWrite(existing().teacherId)) &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['assistantName', 'assistantUsername', 'assistantPhone', 'active', 'canScanQr', 'canManageStudents', 'canManageSubscriptions', 'canSendGroupMessages', 'canManageExams', 'canManageLessons', 'canManageRequests', 'canReviewPayments', 'updatedAt']) &&
                       (isOwnerOrPerm('canManageSupport') ||
                        existing().active == true ||
                        incoming().active == false ||
                        (hasTeacherWorkspace(existing().teacherId) &&
                         isWorkspacePlanActive(teacherWs(existing().teacherId)) &&
                         teacherWsAfter(existing().teacherId).assistantsCount == wsCount(teacherWs(existing().teacherId), 'assistantsCount') + 1 &&
                         teacherWsAfter(existing().teacherId).get('lastCounterEventId', null) == assistantUid &&
                         ('planMaxAssistants' in teacherWs(existing().teacherId)) &&
                         (teacherWs(existing().teacherId).planMaxAssistants == null ||
                          teacherWsAfter(existing().teacherId).assistantsCount <= teacherWs(existing().teacherId).planMaxAssistants)));

      allow delete: if isSignedIn() && isValidId(assistantUid) && (existing().teacherId == request.auth.uid || isPlatformOwner());
    }

    // --- 4. STUDENTS COLLECTION (MULTI-TENANT ISOLATION + RBAC ASSISTANTS + OWNER SUPPORT) ---
    match /students/{studentId} {
      // Teacher side and admins only. Students and parents read student_dashboards: this record holds the teacher's private notes and phones.
      allow get: if isSignedIn() &&
                    isValidId(studentId) &&
                    (canInspectWs() ||
                     adminHasPerm('canViewStudents') ||
                     adminHasPerm('canManageTeachers') ||
                     adminHasPerm('canViewOverview') ||
                     adminHasPerm('canViewReports') ||
                     existing().teacherId == request.auth.uid ||
                     assistantCanReadStudents(existing().teacherId));

      allow list: if isSignedIn() &&
                     (canInspectWs() ||
                      adminHasPerm('canViewStudents') ||
                      adminHasPerm('canManageTeachers') ||
                      adminHasPerm('canViewOverview') ||
                      adminHasPerm('canViewReports') ||
                      existing().teacherId == request.auth.uid ||
                      assistantCanReadStudents(existing().teacherId));

      allow create: if isSignedIn() &&
                       isValidId(studentId) &&
                       (incoming().teacherId == request.auth.uid ||
                        assistantCanManageStudents(incoming().teacherId) ||
                        isPlatformOwner()) &&
                       !('studentUid' in incoming()) &&
                       !('guardianUid' in incoming()) &&
                       incoming().keys().hasAll(['teacherId', 'teacherName', 'fullName', 'gradeLevel', 'groupName', 'monthlyFee', 'currency', 'joinCode', 'status', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'teacherName', 'subject', 'fullName', 'normalizedFullName', 'gradeLevel', 'groupName', 'phone', 'guardianPhone', 'monthlyFee', 'currency', 'joinCode', 'guardianCode', 'status', 'notes', 'encrypted', 'createdAt', 'updatedAt']) &&
                       isValidStudent(incoming()) &&
                       (isPlatformOwner() || canAddStudent(incoming().teacherId, studentId));

      allow update: if isSignedIn() &&
                       isValidId(studentId) &&
                       isValidStudent(incoming()) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().joinCode == existing().joinCode &&
                       incoming().createdAt == existing().createdAt &&
                       (existing().get('isDeleted', false) != true || incoming().get('isDeleted', false) == true || isPlatformOwner()) &&
                       (
                         ((isPlatformOwner() ||
                           ((existing().teacherId == request.auth.uid || assistantCanManageStudents(existing().teacherId)) &&
                            isTeacherNotSuspended(existing().teacherId))) &&
                          trialAllowsWrite(existing().teacherId) &&
                          // what a student pays is a money decision: an assistant needs the subscriptions permission too
                          (incoming().monthlyFee == existing().monthlyFee || existing().teacherId == request.auth.uid ||
                           isPlatformOwner() || assistantCanManageSubscriptions(existing().teacherId)) &&
                          incoming().diff(existing()).affectedKeys().hasOnly(['teacherName', 'subject', 'fullName', 'normalizedFullName', 'gradeLevel', 'groupName', 'phone', 'guardianPhone', 'monthlyFee', 'currency', 'guardianCode', 'status', 'notes', 'encrypted', 'isDeleted', 'deletedAt', 'updatedAt'])) ||
                         (!('studentUid' in existing()) &&
                          'studentUid' in incoming() &&
                          incoming().studentUid == request.auth.uid &&
                          mayLinkByCode(existing(), 'studentInviteHash', studentId) &&
                          incoming().diff(existing()).affectedKeys().hasOnly(['studentUid', 'updatedAt']) &&
                          getAfter(/databases/$(database)/documents/student_codes/$(existing().joinCode)).data.claimedByUid == request.auth.uid &&
                          getAfter(/databases/$(database)/documents/student_codes/$(existing().joinCode)).data.studentId == studentId) ||
                         ('guardianCode' in existing() &&
                          !('guardianUid' in existing()) &&
                          'guardianUid' in incoming() &&
                          incoming().guardianUid == request.auth.uid &&
                          mayLinkByCode(existing(), 'guardianInviteHash', studentId) &&
                          incoming().diff(existing()).affectedKeys().hasOnly(['guardianUid', 'updatedAt']) &&
                          getAfter(/databases/$(database)/documents/guardian_codes/$(existing().guardianCode)).data.claimedByUid == request.auth.uid &&
                          getAfter(/databases/$(database)/documents/guardian_codes/$(existing().guardianCode)).data.studentId == studentId)
                       );

      allow delete: if isSignedIn() && isValidId(studentId) && (existing().teacherId == request.auth.uid || isPlatformOwner()) && trialAllowsWrite(existing().teacherId);
    }

    // --- 5. STUDENT JOIN CODES (NON-PII) ---
    match /student_codes/{joinCode} {
      // Unclaimed codes are readable so they can be redeemed; used ones only by their claimer and staff.
      allow get: if isSignedIn() && isValidId(joinCode) &&
                    (resource == null || !('claimedByUid' in existing()) || existing().claimedByUid == request.auth.uid ||
                     existing().teacherId == request.auth.uid || assistantCanManageStudents(existing().teacherId) || canInspectWs());
      allow list: if canInspectWs() || (isSignedIn() && existing().teacherId == request.auth.uid);

      allow create: if isSignedIn() &&
                       isValidId(joinCode) &&
                       trialAllowsWrite(incoming().teacherId) &&
                       (incoming().teacherId == request.auth.uid ||
                        assistantCanManageStudents(incoming().teacherId) ||
                        isPlatformOwner()) &&
                       !('claimedByUid' in incoming()) &&
                       incoming().keys().hasAll(['teacherId', 'teacherName', 'studentId', 'gradeLevel', 'groupName', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'teacherName', 'subject', 'studentId', 'gradeLevel', 'groupName', 'createdAt', 'updatedAt']) &&
                       isValidInviteCode(incoming()) &&
                       getAfter(/databases/$(database)/documents/students/$(incoming().studentId)).data.teacherId == incoming().teacherId;

      allow update: if isSignedIn() &&
                       isValidId(joinCode) &&
                       isValidInviteCode(incoming()) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().studentId == existing().studentId &&
                       incoming().createdAt == existing().createdAt &&
                       (
                         (!('claimedByUid' in existing()) &&
                          'claimedByUid' in incoming() &&
                          incoming().claimedByUid == request.auth.uid &&
                          incoming().diff(existing()).affectedKeys().hasOnly(['claimedByUid', 'updatedAt']) &&
                          // only together with linking the record itself, which the students rules check
                          !('studentUid' in get(/databases/$(database)/documents/students/$(existing().studentId)).data) &&
                          getAfter(/databases/$(database)/documents/students/$(existing().studentId)).data.get('studentUid', null) == request.auth.uid) ||
                         ((existing().teacherId == request.auth.uid ||
                           assistantCanManageStudents(existing().teacherId) ||
                           isPlatformOwner()) &&
                          trialAllowsWrite(existing().teacherId) &&
                          incoming().diff(existing()).affectedKeys().hasOnly(['teacherName', 'subject', 'gradeLevel', 'groupName', 'updatedAt']))
                       );

      allow delete: if isSignedIn() && isValidId(joinCode) && (existing().teacherId == request.auth.uid || isPlatformOwner()) && trialAllowsWrite(existing().teacherId);
    }

    // --- 6. GUARDIAN / PARENT JOIN CODES (NON-PII) ---
    match /guardian_codes/{guardianCode} {
      // Unclaimed codes are readable so they can be redeemed; used ones only by their claimer and staff.
      allow get: if isSignedIn() && isValidId(guardianCode) &&
                    (resource == null || !('claimedByUid' in existing()) || existing().claimedByUid == request.auth.uid ||
                     existing().teacherId == request.auth.uid || assistantCanManageStudents(existing().teacherId) || canInspectWs());
      allow list: if canInspectWs() || (isSignedIn() && existing().teacherId == request.auth.uid);

      allow create: if isSignedIn() &&
                       isValidId(guardianCode) &&
                       trialAllowsWrite(incoming().teacherId) &&
                       (incoming().teacherId == request.auth.uid ||
                        assistantCanManageStudents(incoming().teacherId) ||
                        isPlatformOwner()) &&
                       !('claimedByUid' in incoming()) &&
                       incoming().keys().hasAll(['teacherId', 'teacherName', 'studentId', 'gradeLevel', 'groupName', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'teacherName', 'subject', 'studentId', 'gradeLevel', 'groupName', 'createdAt', 'updatedAt']) &&
                       isValidInviteCode(incoming()) &&
                       getAfter(/databases/$(database)/documents/students/$(incoming().studentId)).data.teacherId == incoming().teacherId;

      allow update: if isSignedIn() &&
                       isValidId(guardianCode) &&
                       isValidInviteCode(incoming()) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().studentId == existing().studentId &&
                       incoming().createdAt == existing().createdAt &&
                       (
                         (!('claimedByUid' in existing()) &&
                          'claimedByUid' in incoming() &&
                          incoming().claimedByUid == request.auth.uid &&
                          incoming().diff(existing()).affectedKeys().hasOnly(['claimedByUid', 'updatedAt']) &&
                          // only together with linking the record itself, which the students rules check
                          !('guardianUid' in get(/databases/$(database)/documents/students/$(existing().studentId)).data) &&
                          getAfter(/databases/$(database)/documents/students/$(existing().studentId)).data.get('guardianUid', null) == request.auth.uid) ||
                         ((existing().teacherId == request.auth.uid ||
                           assistantCanManageStudents(existing().teacherId) ||
                           isPlatformOwner()) &&
                          trialAllowsWrite(existing().teacherId) &&
                          incoming().diff(existing()).affectedKeys().hasOnly(['teacherName', 'gradeLevel', 'groupName', 'updatedAt']))
                       );

      allow delete: if isSignedIn() && isValidId(guardianCode) && (existing().teacherId == request.auth.uid || isPlatformOwner()) && trialAllowsWrite(existing().teacherId);
    }

    // --- 7. SUBSCRIPTIONS COLLECTION ---
    match /subscriptions/{subscriptionId} {
      // Students and parents read their copy in student_dashboards, never this record.
      allow get: if isSignedIn() &&
                    isValidId(subscriptionId) &&
                    (canInspectWs() ||
                     adminHasPerm('canViewOverview') ||
                     adminHasPerm('canViewReports') ||
                     existing().teacherId == request.auth.uid ||
                     assistantCanManageSubscriptions(existing().teacherId));

      allow list: if isSignedIn() &&
                     (canInspectWs() ||
                      adminHasPerm('canViewOverview') ||
                      adminHasPerm('canViewReports') ||
                      existing().teacherId == request.auth.uid ||
                      assistantCanManageSubscriptions(existing().teacherId));

      // A monthly charge is UNPAID or PAID and changes only with its payment and receipt: server functions only.
      allow create, update, delete: if false;
    }

    // --- 8. ATTENDANCE & QR DEPARTURE COLLECTION ---
    match /attendance/{attendanceId} {
      // Students and parents read their copy in student_dashboards, never this record.
      allow get: if isSignedIn() &&
                    isValidId(attendanceId) &&
                    (canInspectWs() ||
                     (resource == null &&
                      attendanceId.matches('^[^_]+_[0-9]{4}-[0-9]{2}-[0-9]{2}(_g[0-9a-f]{20})?$') &&
                      exists(/databases/$(database)/documents/students/$(attendanceId.split('_')[0])) &&
                      (get(/databases/$(database)/documents/students/$(attendanceId.split('_')[0])).data.teacherId == request.auth.uid ||
                       assistantCanScanQr(get(/databases/$(database)/documents/students/$(attendanceId.split('_')[0])).data.teacherId))) ||
                     (resource != null &&
                      (existing().teacherId == request.auth.uid ||
                       assistantCanScanQr(existing().teacherId))));

      allow list: if isSignedIn() &&
                     (canInspectWs() ||
                      existing().teacherId == request.auth.uid ||
                      assistantCanScanQr(existing().teacherId));

      allow create: if isSignedIn() &&
                       isValidId(attendanceId) &&
                       incoming().keys().hasAll(['teacherId', 'studentId', 'studentName', 'groupName', 'dateKey', 'status', 'recordedBy', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'studentId', 'studentName', 'groupId', 'groupName', 'studentUid', 'guardianUid', 'dateKey', 'status', 'checkInTime', 'checkOutTime', 'recordedBy', 'notes', 'createdAt', 'updatedAt']) &&
                       isValidAttendance(incoming()) &&
                       isLiveStudentOf(incoming().studentId, incoming().teacherId) &&
                       (incoming().get('groupId', null) == null || attendanceId == incoming().studentId + '_' + incoming().dateKey + '_' + incoming().groupId) &&
                       (canRecordAttendance(incoming().teacherId, attendanceEntryKey(incoming()), incoming().dateKey) || isPlatformOwner()) &&
                       (
                         ((incoming().teacherId == request.auth.uid || isPlatformOwner()) &&
                          incoming().recordedBy == 'TEACHER') ||
                         (assistantCanScanQr(incoming().teacherId) &&
                          incoming().recordedBy == 'ASSISTANT')
                       );

      allow update: if isSignedIn() &&
                       isValidId(attendanceId) &&
                       trialAllowsWrite(existing().teacherId) &&
                       isValidAttendance(incoming()) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().studentId == existing().studentId &&
                       incoming().dateKey == existing().dateKey &&
                       incoming().recordedBy == existing().recordedBy &&
                       incoming().createdAt == existing().createdAt &&
                       (isPlatformOwner() ||
                        ((existing().teacherId == request.auth.uid || assistantCanScanQr(existing().teacherId)) &&
                         isTeacherNotSuspended(existing().teacherId))) &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['studentName', 'groupName', 'studentUid', 'guardianUid', 'status', 'checkInTime', 'checkOutTime', 'notes', 'updatedAt']);

      allow delete: if isSignedIn() && isValidId(attendanceId) && (existing().teacherId == request.auth.uid || isPlatformOwner()) && trialAllowsWrite(existing().teacherId);
    }

    // --- 9. GROUP ANNOUNCEMENTS / BROADCAST MESSAGES ---
    match /group_announcements/{announcementId} {
      allow get: if isSignedIn() &&
                    isValidId(announcementId) &&
                    (canInspectWs() ||
                     existing().teacherId == request.auth.uid ||
                     isActiveAssistantOf(existing().teacherId) ||
                     ('recipientUids' in existing() && request.auth.uid in existing().recipientUids));

      allow list: if isSignedIn() &&
                     (canInspectWs() ||
                      existing().teacherId == request.auth.uid ||
                      isActiveAssistantOf(existing().teacherId) ||
                      ('recipientUids' in existing() && request.auth.uid in existing().recipientUids));

      allow create: if isSignedIn() &&
                       isValidId(announcementId) &&
                       trialAllowsWrite(incoming().teacherId) &&
                       incoming().senderUid == request.auth.uid &&
                       incoming().keys().hasAll(['teacherId', 'senderUid', 'senderName', 'senderRole', 'groupName', 'title', 'body', 'recipientUids', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'senderUid', 'senderName', 'senderRole', 'groupName', 'gradeLevel', 'title', 'body', 'recipientUids', 'createdAt', 'updatedAt']) &&
                       (isPlatformOwner() || isTeacherNotSuspended(incoming().teacherId)) &&
                       isValidGroupAnnouncement(incoming()) &&
                       (
                         (incoming().teacherId == request.auth.uid && incoming().senderRole == 'TEACHER') ||
                         (assistantCanSendGroupMessages(incoming().teacherId) && incoming().senderRole == 'ASSISTANT') ||
                         (isPlatformOwner() && incoming().senderRole == 'PLATFORM_OWNER')
                       );

      allow update: if isSignedIn() &&
                       isValidId(announcementId) &&
                       trialAllowsWrite(existing().teacherId) &&
                       isValidGroupAnnouncement(incoming()) &&
                       (existing().teacherId == request.auth.uid ||
                        assistantCanSendGroupMessages(existing().teacherId) ||
                        isPlatformOwner()) &&
                       (isPlatformOwner() || isTeacherNotSuspended(existing().teacherId)) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().senderUid == existing().senderUid &&
                       incoming().createdAt == existing().createdAt &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['title', 'body', 'recipientUids', 'updatedAt']);

      allow delete: if isSignedIn() && isValidId(announcementId) && (existing().teacherId == request.auth.uid || isPlatformOwner()) && trialAllowsWrite(existing().teacherId);
    }

    // --- 10. TECHNICAL SUPPORT TICKETS (ROUTED TO PLATFORM OWNER) ---
    match /support_tickets/{ticketId} {
      allow get: if isSignedIn() &&
                    isValidId(ticketId) &&
                    (isPlatformOwner() ||
                     adminHasPerm('canManageSupport') ||
                     adminHasPerm('canViewOverview') ||
                     adminHasPerm('canViewStatus') ||
                     existing().reporterUid == request.auth.uid ||
                     ('studentUid' in existing() && existing().studentUid == request.auth.uid));

      allow list: if isPlatformOwner() ||
                     adminHasPerm('canManageSupport') ||
                     adminHasPerm('canViewOverview') ||
                     adminHasPerm('canViewStatus') ||
                     (isSignedIn() &&
                      (existing().reporterUid == request.auth.uid ||
                       ('studentUid' in existing() && existing().studentUid == request.auth.uid)));

      allow create: if isSignedIn() &&
                       isValidId(ticketId) &&
                       incoming().reporterUid == request.auth.uid &&
                       (!('studentUid' in incoming()) || incoming().studentUid == null || incoming().studentUid == request.auth.uid) &&
                       (!('senderId' in incoming()) || incoming().senderId == null || incoming().senderId == request.auth.uid) &&
                       incoming().status == 'OPEN' &&
                       !('ownerReply' in incoming()) &&
                       incoming().keys().hasAll(['reporterUid', 'reporterName', 'reporterEmail', 'reporterRole', 'category', 'subject', 'description', 'status', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly([
                         'reporterUid', 'reporterName', 'reporterEmail', 'reporterRole',
                         'affiliatedTeacherId', 'affiliatedTeacherName', 'affiliatedStudentName', 'affiliatedGroupName',
                         'senderRole', 'senderId', 'studentUid', 'senderName',
                         'whatsappPhone', 'phone', 'parentPhone',
                         'teacherId', 'teacherName', 'studentCode',
                         'attachmentDataUrl', 'attachmentName',
                         'category', 'subject', 'description', 'status', 'createdAt', 'updatedAt'
                       ]) &&
                       isValidSupportTicket(incoming());

      allow update: if isOwnerOrPerm('canManageSupport') &&
                       isValidId(ticketId) &&
                       isValidSupportTicket(incoming()) &&
                       incoming().reporterUid == existing().reporterUid &&
                       incoming().createdAt == existing().createdAt &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['status', 'ownerReply', 'updatedAt']);

      allow delete: if isPlatformOwner() && isValidId(ticketId);
    }

    // --- 11. EXAM RESULTS & GRADES ---
    match /exam_results/{resultId} {
      // Students and parents read their copy in student_dashboards, never this record.
      allow get: if isSignedIn() &&
                    isValidId(resultId) &&
                    (canInspectWs() ||
                     existing().teacherId == request.auth.uid ||
                     assistantCanReadGrades(existing().teacherId));

      allow list: if isSignedIn() &&
                     (canInspectWs() ||
                      existing().teacherId == request.auth.uid ||
                      assistantCanReadGrades(existing().teacherId));

      allow create: if isSignedIn() &&
                       isValidId(resultId) &&
                       trialAllowsWrite(incoming().teacherId) &&
                       (incoming().teacherId == request.auth.uid ||
                        assistantCanManageStudents(incoming().teacherId) ||
                        assistantCanManageExams(incoming().teacherId) ||
                        isPlatformOwner()) &&
                       incoming().keys().hasAll(['teacherId', 'studentId', 'studentName', 'groupName', 'examTitle', 'score', 'maxScore', 'examDateLabel', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'studentId', 'studentName', 'groupId', 'groupName', 'studentUid', 'guardianUid', 'examTitle', 'score', 'maxScore', 'examDateLabel', 'notes', 'createdAt', 'updatedAt']) &&
                       isValidExamResult(incoming()) &&
                       isCounted(incoming().teacherId, 'exams', resultId) &&
                       isLiveStudentOf(incoming().studentId, incoming().teacherId) &&
                       (isPlatformOwner() ||
                        (hasTeacherWorkspace(incoming().teacherId) &&
                         workspaceHasFeature(teacherWs(incoming().teacherId), 'examsModule')));

      allow update: if isSignedIn() &&
                       isValidId(resultId) &&
                       trialAllowsWrite(existing().teacherId) &&
                       isValidExamResult(incoming()) &&
                       (existing().teacherId == request.auth.uid ||
                        assistantCanManageStudents(existing().teacherId) ||
                        assistantCanManageExams(existing().teacherId) ||
                        isPlatformOwner()) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().studentId == existing().studentId &&
                       incoming().createdAt == existing().createdAt &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['studentName', 'groupName', 'studentUid', 'guardianUid', 'examTitle', 'score', 'maxScore', 'examDateLabel', 'notes', 'updatedAt']) &&
                       (isPlatformOwner() ||
                        (hasTeacherWorkspace(existing().teacherId) &&
                         workspaceHasFeature(teacherWs(existing().teacherId), 'examsModule')));

      allow delete: if isSignedIn() && isValidId(resultId) && (existing().teacherId == request.auth.uid || isPlatformOwner()) && trialAllowsWrite(existing().teacherId);
    }

    // --- 12. WEEKLY CLASS SCHEDULES ---
    match /class_schedules/{scheduleId} {
      allow get: if isSignedIn() &&
                    isValidId(scheduleId) &&
                    (canInspectWs() ||
                     existing().teacherId == request.auth.uid ||
                     isActiveAssistantOf(existing().teacherId) ||
                     ('recipientUids' in existing() && request.auth.uid in existing().recipientUids));

      allow list: if isSignedIn() &&
                     (canInspectWs() ||
                      existing().teacherId == request.auth.uid ||
                      isActiveAssistantOf(existing().teacherId) ||
                      ('recipientUids' in existing() && request.auth.uid in existing().recipientUids));

      allow create: if isSignedIn() &&
                       isValidId(scheduleId) &&
                       trialAllowsWrite(incoming().teacherId) &&
                       (incoming().teacherId == request.auth.uid ||
                        assistantCanManageStudents(incoming().teacherId) ||
                        assistantCanManageExams(incoming().teacherId) ||
                        isPlatformOwner()) &&
                       incoming().keys().hasAll(['teacherId', 'teacherName', 'groupName', 'dayOfWeek', 'startTime', 'recipientUids', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'teacherName', 'groupName', 'dayOfWeek', 'startTime', 'endTime', 'location', 'notes', 'recipientUids', 'createdAt', 'updatedAt']) &&
                       (isPlatformOwner() || isTeacherNotSuspended(incoming().teacherId)) &&
                       isValidClassSchedule(incoming());

      allow update: if isSignedIn() &&
                       isValidId(scheduleId) &&
                       trialAllowsWrite(existing().teacherId) &&
                       isValidClassSchedule(incoming()) &&
                       (existing().teacherId == request.auth.uid ||
                        assistantCanManageStudents(existing().teacherId) ||
                        assistantCanManageExams(existing().teacherId) ||
                        isPlatformOwner()) &&
                       (isPlatformOwner() || isTeacherNotSuspended(existing().teacherId)) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().createdAt == existing().createdAt &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['groupName', 'dayOfWeek', 'startTime', 'endTime', 'location', 'notes', 'recipientUids', 'updatedAt']);

      allow delete: if isSignedIn() && isValidId(scheduleId) && (existing().teacherId == request.auth.uid || isPlatformOwner()) && trialAllowsWrite(existing().teacherId);
    }

    // --- 13. GROUP STUDY MATERIALS & HOMEWORK ---
    // --- CUSTOM ADD-ONS: parentDailyDigest + aiQuestionBank (gated by workspaceHasFeature) ---
    function addonReadable(tId, feature) {
      return isSignedIn() && isValidId(tId) && hasTeacherWorkspace(tId) &&
             (tId == request.auth.uid || isActiveAssistantOf(tId)) &&
             workspaceHasFeature(teacherWs(tId), feature);
    }

    function addonWritable(tId, feature) {
      return addonReadable(tId, feature) && isTeacherNotSuspended(tId) && trialAllowsWrite(tId) &&
             (tId == request.auth.uid || assistantCanManageStudents(tId) || assistantCanSendGroupMessages(tId) || assistantCanManageExams(tId));
    }

    function isValidDigestLog(d, tId, logId) {
      return d.keys().hasOnly(['teacherId', 'dateKey', 'sentStudentIds', 'updatedAt']) &&
             d.keys().hasAll(['teacherId', 'dateKey', 'sentStudentIds', 'updatedAt']) &&
             d.teacherId == tId &&
             d.dateKey is string && d.dateKey.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$') &&
             logId == tId + '_' + d.dateKey &&
             d.sentStudentIds is list && d.sentStudentIds.size() <= 2000 &&
             isValidTimestamp(d.updatedAt);
    }

    match /digest_logs/{logId} {
      allow get: if addonReadable(existing().teacherId, 'parentDailyDigest');
      allow list: if false;
      allow create, update: if addonWritable(incoming().teacherId, 'parentDailyDigest') &&
                               isValidDigestLog(incoming(), incoming().teacherId, logId);
      allow delete: if addonWritable(existing().teacherId, 'parentDailyDigest');
    }

    // Questions, answer keys, exams and submissions: the teacher, or an assistant with the exams permission only.
    function examsReadable(tId) {
      return addonReadable(tId, 'aiQuestionBank') &&
             (tId == request.auth.uid || assistantCanManageExams(tId));
    }

    function examsWritable(tId) {
      return examsReadable(tId) && isTeacherNotSuspended(tId) && trialAllowsWrite(tId);
    }

    function isValidQuestionItem(q) {
      return q.teacherId is string &&
             q.subject is string && q.subject.size() <= 80 &&
             q.topic is string && q.topic.size() >= 1 && q.topic.size() <= 80 &&
             (!('group' in q) || q.group == null || (q.group is string && q.group.size() <= 80)) &&
             q.type in ['mcq', 'tf', 'short_answer', 'essay'] &&
             q.difficulty in ['easy', 'medium', 'hard'] &&
             q.prompt is string && q.prompt.size() >= 1 && q.prompt.size() <= 2000 &&
             (!('options' in q) || q.options == null || (q.options is list && q.options.size() <= 6)) &&
             q.correctAnswer is string && q.correctAnswer.size() <= 2000 &&
             (!('explanation' in q) || q.explanation == null || (q.explanation is string && q.explanation.size() <= 2000)) &&
             (!('acceptedAnswers' in q) || q.acceptedAnswers == null || (q.acceptedAnswers is list && q.acceptedAnswers.size() <= 20 && q.acceptedAnswers.join('|').size() <= 4200)) &&
             (!('imageUrl' in q) || q.imageUrl == null || (q.imageUrl is string && q.imageUrl.size() <= 1000 && q.imageUrl.matches('^https://.*'))) &&
             (!('imagePath' in q) || q.imagePath == null || (q.imagePath is string && q.imagePath.size() <= 300)) &&
             q.points is number && q.points > 0 && q.points <= 1000 &&
             isValidTimestamp(q.createdAt) && isValidTimestamp(q.updatedAt);
    }

    match /question_bank/{questionId} {
      allow get: if isValidId(questionId) && examsReadable(existing().teacherId);
      allow list: if isSignedIn() && examsReadable(existing().teacherId);
      allow create: if isValidId(questionId) && examsWritable(incoming().teacherId) &&
                       incoming().keys().hasOnly(['teacherId', 'subject', 'topic', 'group', 'type', 'difficulty', 'prompt', 'options', 'correctAnswer', 'explanation', 'acceptedAnswers', 'imageUrl', 'imagePath', 'points', 'createdAt', 'updatedAt']) &&
                       isValidQuestionItem(incoming());
      allow update: if isValidId(questionId) && examsWritable(existing().teacherId) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().createdAt == existing().createdAt &&
                       incoming().keys().hasOnly(['teacherId', 'subject', 'topic', 'group', 'type', 'difficulty', 'prompt', 'options', 'correctAnswer', 'explanation', 'acceptedAnswers', 'imageUrl', 'imagePath', 'points', 'createdAt', 'updatedAt']) &&
                       isValidQuestionItem(incoming());
      allow delete: if isValidId(questionId) && examsWritable(existing().teacherId);
    }

    function isValidExamSettings(e) {
      return (!('published' in e) || e.published is bool) &&
             (!('startsAt' in e) || e.startsAt == null || e.startsAt is timestamp) &&
             (!('endsAt' in e) || e.endsAt == null || e.endsAt is timestamp) &&
             (!('maxViolations' in e) || (e.maxViolations is int && e.maxViolations >= 1 && e.maxViolations <= 20)) &&
             (!('antiCheatEnabled' in e) || e.antiCheatEnabled is bool) &&
             (!('shuffleQuestions' in e) || e.shuffleQuestions is bool) &&
             (!('shuffleOptions' in e) || e.shuffleOptions is bool) &&
             (!('showResultsMode' in e) || e.showResultsMode in ['immediate', 'after_close', 'hidden']) &&
             (!('showCorrectAnswers' in e) || e.showCorrectAnswers is bool) &&
             (!('mode' in e) || e.mode in ['bank', 'sheet']) &&
             // sheet exams keep the printed numbering: no shuffling
             (!('mode' in e) || e.mode != 'sheet' ||
              ((!('shuffleQuestions' in e) || e.shuffleQuestions == false) && (!('shuffleOptions' in e) || e.shuffleOptions == false)));
    }

    function isSheetExam(e) {
      return 'mode' in e && e.mode == 'sheet';
    }

    function isValidSheetExam(e) {
      return e.sheetFiles is list && e.sheetFiles.size() >= 1 && e.sheetFiles.size() <= 20 &&
             e.sheetItems is list && e.sheetItems.size() >= 1 && e.sheetItems.size() <= 200;
    }

    // Online exam attempts are written only by Cloud Functions (Admin SDK); teachers read them.
    match /exam_attempts/{attemptKey} {
      allow get: if isValidId(attemptKey) && examsReadable(existing().teacherId);
      allow list: if isSignedIn() && examsReadable(existing().teacherId);
      allow create, update, delete: if false;
    }

    match /generated_exams/{examId} {
      allow get: if isValidId(examId) && examsReadable(existing().teacherId);
      allow list: if isSignedIn() && examsReadable(existing().teacherId);
      allow create: if isValidId(examId) && examsWritable(incoming().teacherId) &&
                       incoming().keys().hasOnly(['teacherId', 'title', 'subject', 'group', 'questionIds', 'totalPoints', 'durationMinutes', 'createdAt', 'published', 'startsAt', 'endsAt', 'maxViolations', 'antiCheatEnabled', 'shuffleQuestions', 'shuffleOptions', 'showResultsMode', 'showCorrectAnswers', 'mode', 'sheetFiles', 'sheetItems']) &&
                       isValidExamSettings(incoming()) &&
                       (!isSheetExam(incoming()) || isValidSheetExam(incoming())) &&
                       incoming().title is string && incoming().title.size() >= 1 && incoming().title.size() <= 120 &&
                       incoming().subject is string && incoming().subject.size() <= 80 &&
                       (!('group' in incoming()) || incoming().group == null || (incoming().group is string && incoming().group.size() <= 80)) &&
                       incoming().questionIds is list && incoming().questionIds.size() <= 200 &&
                       (isSheetExam(incoming()) || incoming().questionIds.size() >= 1) &&
                       incoming().totalPoints is number && incoming().totalPoints >= 0 && incoming().totalPoints <= 100000 &&
                       (!('durationMinutes' in incoming()) || incoming().durationMinutes == null || (incoming().durationMinutes is int && incoming().durationMinutes >= 1 && incoming().durationMinutes <= 600)) &&
                       isValidTimestamp(incoming().createdAt);
      // only the online-exam settings can change after generation (publish / stop, window, anti-cheat options)
      // and the group, as long as students cannot see the exam yet
      allow update: if isValidId(examId) && examsWritable(existing().teacherId) &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['published', 'startsAt', 'endsAt', 'maxViolations', 'antiCheatEnabled', 'shuffleQuestions', 'shuffleOptions', 'showResultsMode', 'showCorrectAnswers', 'group']) &&
                       (!incoming().diff(existing()).affectedKeys().hasAny(['group']) ||
                        (!('published' in existing() && existing().published == true) &&
                         'group' in incoming() && (incoming().group == null || (incoming().group is string && incoming().group.size() <= 80)))) &&
                       isValidExamSettings(incoming());
      allow delete: if isValidId(examId) && examsWritable(existing().teacherId);
    }

    match /study_materials/{materialId} {
      allow get: if isSignedIn() &&
                    isValidId(materialId) &&
                    (canInspectWs() ||
                     existing().teacherId == request.auth.uid ||
                     isActiveAssistantOf(existing().teacherId) ||
                     ('recipientUids' in existing() && request.auth.uid in existing().recipientUids));

      allow list: if isSignedIn() &&
                     (canInspectWs() ||
                      existing().teacherId == request.auth.uid ||
                      isActiveAssistantOf(existing().teacherId) ||
                      ('recipientUids' in existing() && request.auth.uid in existing().recipientUids));

      allow create: if isSignedIn() &&
                       isValidId(materialId) &&
                       trialAllowsWrite(incoming().teacherId) &&
                       (incoming().teacherId == request.auth.uid ||
                        assistantCanManageStudents(incoming().teacherId) ||
                        assistantCanSendGroupMessages(incoming().teacherId) ||
                        isPlatformOwner()) &&
                       incoming().keys().hasAll(['teacherId', 'teacherName', 'groupName', 'materialType', 'title', 'recipientUids', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'teacherName', 'groupName', 'materialType', 'title', 'description', 'resourceUrl', 'dueDateLabel', 'recipientUids', 'createdAt', 'updatedAt']) &&
                       (isPlatformOwner() || isTeacherNotSuspended(incoming().teacherId)) &&
                       isValidStudyMaterial(incoming());

      allow update: if isSignedIn() &&
                       isValidId(materialId) &&
                       trialAllowsWrite(existing().teacherId) &&
                       isValidStudyMaterial(incoming()) &&
                       (existing().teacherId == request.auth.uid ||
                        assistantCanManageStudents(existing().teacherId) ||
                        assistantCanSendGroupMessages(existing().teacherId) ||
                        isPlatformOwner()) &&
                       (isPlatformOwner() || isTeacherNotSuspended(existing().teacherId)) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().createdAt == existing().createdAt &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['groupName', 'materialType', 'title', 'description', 'resourceUrl', 'dueDateLabel', 'recipientUids', 'updatedAt']);

      allow delete: if isSignedIn() && isValidId(materialId) && (existing().teacherId == request.auth.uid || isPlatformOwner()) && trialAllowsWrite(existing().teacherId);
    }

    // --- 14. HOMEWORK SUBMISSIONS & GRADING ---
    match /homework_submissions/{submissionId} {
      allow get: if isSignedIn() &&
                    isValidId(submissionId) &&
                    (canInspectWs() ||
                     existing().teacherId == request.auth.uid ||
                     assistantCanReadHomework(existing().teacherId) ||
                     existing().studentUid == request.auth.uid ||
                     ('guardianUid' in existing() && existing().guardianUid == request.auth.uid));

      allow list: if isSignedIn() &&
                     (canInspectWs() ||
                      existing().teacherId == request.auth.uid ||
                      assistantCanReadHomework(existing().teacherId) ||
                      existing().studentUid == request.auth.uid ||
                      ('guardianUid' in existing() && existing().guardianUid == request.auth.uid));

      allow create: if isSignedIn() &&
                       isValidId(submissionId) &&
                       trialAllowsWrite(incoming().teacherId) &&
                       incoming().keys().hasAll(['teacherId', 'materialId', 'materialTitle', 'studentId', 'studentName', 'groupName', 'studentUid', 'status', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'materialId', 'materialTitle', 'studentId', 'studentName', 'groupName', 'studentUid', 'guardianUid', 'status', 'submissionNote', 'submissionUrl', 'teacherFeedback', 'score', 'createdAt', 'updatedAt']) &&
                       isValidHomeworkSubmission(incoming()) &&
                       exists(/databases/$(database)/documents/students/$(incoming().studentId)) &&
                       get(/databases/$(database)/documents/students/$(incoming().studentId)).data.teacherId == incoming().teacherId &&
                       (
                         (incoming().studentUid == request.auth.uid &&
                          incoming().status == 'SUBMITTED' &&
                          !('score' in incoming()) &&
                          !('teacherFeedback' in incoming()) &&
                          get(/databases/$(database)/documents/students/$(incoming().studentId)).data.studentUid == request.auth.uid) ||
                         (incoming().teacherId == request.auth.uid ||
                          assistantCanManageStudents(incoming().teacherId) ||
                          assistantCanSendGroupMessages(incoming().teacherId) ||
                          isPlatformOwner())
                       );

      allow update: if isSignedIn() &&
                       isValidId(submissionId) &&
                       trialAllowsWrite(existing().teacherId) &&
                       isValidHomeworkSubmission(incoming()) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().materialId == existing().materialId &&
                       incoming().studentId == existing().studentId &&
                       incoming().studentUid == existing().studentUid &&
                       incoming().createdAt == existing().createdAt &&
                       (
                         (existing().studentUid == request.auth.uid &&
                          incoming().status == 'SUBMITTED' &&
                          incoming().diff(existing()).affectedKeys().hasOnly(['submissionNote', 'submissionUrl', 'status', 'updatedAt'])) ||
                         ((existing().teacherId == request.auth.uid ||
                           assistantCanManageStudents(existing().teacherId) ||
                           assistantCanSendGroupMessages(existing().teacherId) ||
                           isPlatformOwner()) &&
                          incoming().diff(existing()).affectedKeys().hasOnly(['status', 'teacherFeedback', 'score', 'guardianUid', 'updatedAt']))
                       );

      allow delete: if isSignedIn() && isValidId(submissionId) && (existing().teacherId == request.auth.uid || isPlatformOwner()) && trialAllowsWrite(existing().teacherId);
    }

    // --- 15. TEACHER PRIVATE EXPENSES & NET PROFIT LEDGER (STRICTLY TEACHER + OWNER ONLY) ---
    match /teacher_expenses/{expenseId} {
      allow get: if isSignedIn() &&
                    isValidId(expenseId) &&
                    (canInspectWs() || existing().teacherId == request.auth.uid);

      allow list: if isSignedIn() &&
                     (canInspectWs() || existing().teacherId == request.auth.uid);

      allow create: if isSignedIn() &&
                       isValidId(expenseId) &&
                       trialAllowsWrite(incoming().teacherId) &&
                       (incoming().teacherId == request.auth.uid || isPlatformOwner()) &&
                       incoming().keys().hasAll(['teacherId', 'monthKey', 'category', 'title', 'amount', 'currency', 'expenseDateLabel', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'monthKey', 'category', 'title', 'amount', 'currency', 'expenseDateLabel', 'notes', 'createdAt', 'updatedAt']) &&
                       isValidTeacherExpense(incoming()) &&
                       (isPlatformOwner() ||
                        (hasTeacherWorkspace(incoming().teacherId) &&
                         workspaceHasFeature(teacherWs(incoming().teacherId), 'financialReports')));

      allow update: if isSignedIn() &&
                       isValidId(expenseId) &&
                       trialAllowsWrite(existing().teacherId) &&
                       isValidTeacherExpense(incoming()) &&
                       (existing().teacherId == request.auth.uid || isPlatformOwner()) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().createdAt == existing().createdAt &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['monthKey', 'category', 'title', 'amount', 'currency', 'expenseDateLabel', 'notes', 'isDeleted', 'deletedAt', 'updatedAt']) &&
                       (isPlatformOwner() ||
                        (hasTeacherWorkspace(existing().teacherId) &&
                         workspaceHasFeature(teacherWs(existing().teacherId), 'financialReports')));

      allow delete: if isSignedIn() && isValidId(expenseId) && (existing().teacherId == request.auth.uid || isPlatformOwner()) && trialAllowsWrite(existing().teacherId);
    }

    // --- 16. DENORMALIZED WORKSPACE SUMMARY COUNTERS (1-READ DASHBOARD KPIS + TELEMETRY) ---
    match /workspace_summaries/{teacherId} {
      allow get: if isSignedIn() &&
                    isValidId(teacherId) &&
                    (canInspectWs() ||
                     adminHasPerm('canViewStatus') ||
                     adminHasPerm('canViewOverview') ||
                     teacherId == request.auth.uid ||
                     isActiveAssistantOf(teacherId));

      allow list: if canInspectWs() ||
                     adminHasPerm('canViewStatus') ||
                     adminHasPerm('canViewOverview');

      allow create: if isSignedIn() &&
                       isValidId(teacherId) &&
                       trialAllowsWrite(teacherId) &&
                       (isPlatformOwner() ||
                        teacherId == request.auth.uid ||
                        assistantCanManageSubscriptions(teacherId) ||
                        (assistantCanManageStudents(teacherId) &&
                         incoming().keys().hasOnly(['teacherId', 'totalStudents', 'activeStudents', 'activeStudentsCount', 'totalExpectedMonthlyFee', 'groupsCount', 'examsCount', 'storageBytes', 'writesCount', 'createdAt', 'updatedAt'])) ||
                        (assistantCanManageExams(teacherId) &&
                         incoming().keys().hasOnly(['teacherId', 'examsCount', 'storageBytes', 'writesCount', 'updatedAt']))) &&
                       incoming().teacherId == teacherId &&
                       incoming().keys().hasAll(['teacherId', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'totalStudents', 'activeStudents', 'totalExpectedMonthlyFee', 'currentMonthKey', 'monthlyCollectedRevenue', 'lastAttendanceDateKey', 'todayPresentCount', 'todayAbsentCount', 'activeStudentsCount', 'paidByMonth', 'attendancePresentByDate', 'groupsCount', 'examsCount', 'materialsCount', 'filesCount', 'storageBytes', 'readsCount', 'writesCount', 'functionsCount', 'createdAt', 'updatedAt']) &&
                       isValidWorkspaceSummary(incoming());

      allow update: if isSignedIn() &&
                       isValidId(teacherId) &&
                       trialAllowsWrite(teacherId) &&
                       (isPlatformOwner() ||
                        teacherId == request.auth.uid ||
                        assistantCanManageSubscriptions(teacherId) ||
                        (assistantCanManageStudents(teacherId) &&
                         incoming().diff(existing()).affectedKeys().hasOnly(['teacherId', 'totalStudents', 'activeStudents', 'activeStudentsCount', 'totalExpectedMonthlyFee', 'groupsCount', 'examsCount', 'storageBytes', 'writesCount', 'updatedAt'])) ||
                        (assistantCanManageExams(teacherId) &&
                         incoming().diff(existing()).affectedKeys().hasOnly(['examsCount', 'storageBytes', 'writesCount', 'updatedAt']))) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().teacherId == teacherId &&
                       incoming().keys().hasOnly(['teacherId', 'totalStudents', 'activeStudents', 'totalExpectedMonthlyFee', 'currentMonthKey', 'monthlyCollectedRevenue', 'lastAttendanceDateKey', 'todayPresentCount', 'todayAbsentCount', 'activeStudentsCount', 'paidByMonth', 'attendancePresentByDate', 'groupsCount', 'examsCount', 'materialsCount', 'filesCount', 'storageBytes', 'readsCount', 'writesCount', 'functionsCount', 'createdAt', 'updatedAt']) &&
                       isValidWorkspaceSummary(incoming());

      allow delete: if isSignedIn() && isValidId(teacherId) && (teacherId == request.auth.uid || isPlatformOwner()) && trialAllowsWrite(teacherId);
    }

    // --- 17. GROUPED DAILY ATTENDANCE SESSIONS (1-READ CLASS ATTENDANCE SHEET — STAFF ONLY) ---
    match /attendance_sessions/{sessionId} {
      allow get: if isSignedIn() &&
                    isValidId(sessionId) &&
                    (canInspectWs() ||
                     (resource == null &&
                      (sessionId.matches('^' + request.auth.uid + '_[0-9]{4}-[0-9]{2}-[0-9]{2}$') ||
                       (hasStaffDoc() &&
                        staffData().active == true &&
                        staffData().canScanQr == true &&
                        sessionId.matches('^' + staffData().teacherId + '_[0-9]{4}-[0-9]{2}-[0-9]{2}$')))) ||
                     (resource != null &&
                      (existing().teacherId == request.auth.uid ||
                       assistantCanScanQr(existing().teacherId))));

      allow list: if isSignedIn() &&
                     (canInspectWs() ||
                      existing().teacherId == request.auth.uid ||
                      assistantCanScanQr(existing().teacherId));

      allow create: if isSignedIn() &&
                       isValidId(sessionId) &&
                       trialAllowsWrite(incoming().teacherId) &&
                       (isPlatformOwner() ||
                        incoming().teacherId == request.auth.uid ||
                        assistantCanScanQr(incoming().teacherId)) &&
                       sessionId == (incoming().teacherId + '_' + incoming().dateKey) &&
                       (isPlatformOwner() || isTeacherNotSuspended(incoming().teacherId)) &&
                       incoming().keys().hasAll(['teacherId', 'dateKey', 'entries', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'dateKey', 'entries', 'presentCount', 'lateCount', 'absentCount', 'excusedCount', 'createdAt', 'updatedAt']) &&
                       isValidAttendanceSession(incoming()) &&
                       (!isDailyLimited(incoming().teacherId) ||
                        incoming().entries.keys().hasOnly(
                          usageAfter(incoming().teacherId).get('attendance', {}).get(incoming().dateKey, [])));

      allow update: if isSignedIn() &&
                       isValidId(sessionId) &&
                       trialAllowsWrite(existing().teacherId) &&
                       (isPlatformOwner() ||
                        existing().teacherId == request.auth.uid ||
                        assistantCanScanQr(existing().teacherId)) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().dateKey == existing().dateKey &&
                       (isPlatformOwner() || isTeacherNotSuspended(existing().teacherId)) &&
                       incoming().keys().hasOnly(['teacherId', 'dateKey', 'entries', 'presentCount', 'lateCount', 'absentCount', 'excusedCount', 'createdAt', 'updatedAt']) &&
                       isValidAttendanceSession(incoming()) &&
                       (incoming().entries.diff(existing().entries).addedKeys().size() == 0 ||
                        !isDailyLimited(existing().teacherId) ||
                        incoming().entries.diff(existing().entries).addedKeys().hasOnly(
                          usageAfter(existing().teacherId).get('attendance', {}).get(existing().dateKey, []).toSet()));

      allow delete: if isSignedIn() && isValidId(sessionId) && (existing().teacherId == request.auth.uid || isPlatformOwner()) && trialAllowsWrite(existing().teacherId);
    }

    // --- 18. TELEGRAM BOT STUDENT LINKS (STRICTLY SERVER-ONLY VIA FIREBASE ADMIN SDK) ---
    match /telegram_links/{telegramUserId} {
      allow read, write: if false;
    }

    // --- 18B. PORTAL MAGIC LINKS (STRICTLY SERVER-ONLY VIA FIREBASE ADMIN SDK) ---
    match /portal_magic_links/{tokenHash} {
      allow read, write: if false;
    }

    // --- 18C. TEACHER REFERRAL PROGRAM ---
    match /teacher_referrals/{teacherId} {
      allow read: if request.auth != null && (request.auth.uid == teacherId || isPlatformOwner());
      allow write: if false;
    }

    match /referral_claims/{referredUid} {
      allow read, write: if false;
    }

    match /referral_codes/{code} {
      allow read, write: if false;
    }

    // --- STUDENT / PARENT PORTAL READ-MODEL (PII-FREE SNAPSHOT) ---
    // Portal cards are server-only for reads. Student/guardian access is mediated by the
    // rate-limited lookupStudentPortal callable after code + registered phone verification.
    // Only the owning teacher / their assistants / the owner may write.
    match /portal_cards/{proofId} {
      function isCardOwner(tId) {
        return isSignedIn() && (tId == request.auth.uid || isPlatformOwner());
      }
      // A card may only describe a live student of that teacher, under that student's own code.
      function isCardForOwnStudent(d) {
        return isLiveStudentOf(d.studentId, d.teacherId) &&
               get(/databases/$(database)/documents/student_codes/$(d.studentCode)).data.teacherId == d.teacherId &&
               get(/databases/$(database)/documents/student_codes/$(d.studentCode)).data.studentId == d.studentId;
      }
      function canWritePortalCard(tId, keys) {
        return isPlatformOwner() ||
               (isTeacherNotSuspended(tId) && trialAllowsWrite(tId) && canWriteCardFields(tId, keys));
      }
      function canWriteCardFields(tId, keys) {
        return isCardOwner(tId) ||
               (isActiveAssistantOf(tId) &&
                (!keys.hasAny(['attendance']) || staffData().canScanQr == true) &&
                (!keys.hasAny(['subs']) || staffData().canManageSubscriptions == true) &&
                (!keys.hasAny(['exams', 'schedule']) || staffData().get('canManageStudents', false) == true || staffData().get('canManageExams', false) == true) &&
                (keys.hasOnly(['attendance', 'subs', 'exams', 'schedule', 'updatedAt']) || staffData().get('canManageStudents', false) == true));
      }
      function isValidPortalCard(d) {
        return d.keys().hasAll(['teacherId', 'studentId', 'studentCode', 'studentName', 'updatedAt']) &&
               d.keys().hasOnly(['teacherId', 'studentId', 'studentCode', 'studentName', 'teacherName', 'subject', 'groupName', 'groupNames', 'gradeLevel', 'monthlyFee', 'currency', 'schedule', 'subs', 'attendance', 'exams', 'studentUid', 'cardId', 'updatedAt']) &&
               d.teacherId is string && d.teacherId.size() >= 1 && d.teacherId.size() <= 128 &&
               d.studentId is string && isValidId(d.studentId) &&
               (!('studentUid' in d) || d.studentUid == null || (d.studentUid is string && d.studentUid.size() >= 1 && d.studentUid.size() <= 128)) &&
               d.studentCode is string && d.studentCode.size() >= 4 && d.studentCode.size() <= 20 &&
               d.studentName is string && d.studentName.size() >= 1 && d.studentName.size() <= 100 &&
               (!('schedule' in d) || (d.schedule is list && d.schedule.size() <= 20)) &&
               (!('subs' in d) || (d.subs is map && d.subs.size() <= 60)) &&
               (!('attendance' in d) || (d.attendance is map && d.attendance.size() <= 800)) &&
               (!('exams' in d) || (d.exams is map && d.exams.size() <= 200)) &&
               isValidTimestamp(d.updatedAt);
      }

      allow read: if false;

      allow create: if proofId.matches('^[a-f0-9]{64}$') &&
                       canWritePortalCard(incoming().teacherId, incoming().keys()) &&
                       isValidPortalCard(incoming()) &&
                       isCardForOwnStudent(incoming());

      allow update: if proofId.matches('^[a-f0-9]{64}$') &&
                       canWritePortalCard(existing().teacherId, incoming().diff(existing()).affectedKeys()) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().studentId == existing().studentId &&
                       incoming().studentCode == existing().studentCode &&
                       isValidPortalCard(incoming()) &&
                       isCardForOwnStudent(incoming());

      allow delete: if (isCardOwner(existing().teacherId) || assistantCanManageStudents(existing().teacherId)) &&
                        trialAllowsWrite(existing().teacherId);
    }

    // --- FREE TRIAL DAILY USAGE (one document per teacher, holding one Cairo day) ---
    // Every write is stamped with today. Within a day the lists only grow and cannot
    // pass the Starter plan's limits; they start over only when the day changes.
    match /daily_usage/{usageId} {
      function canUseTrial(tId) {
        return isSignedIn() && (tId == request.auth.uid || isActiveAssistantOf(tId) || isPlatformOwner());
      }
      function dailyLimit(key, fallback) {
        return get(/databases/$(database)/documents/platform_plans/starter).data.get('dailyLimits', {}).get(key, fallback);
      }
      function grewWithin(next, prev, max) {
        return next is list && next.hasAll(prev) && (next.size() == prev.size() || next.size() <= max);
      }
      // Attendance is listed per attendance date; at most 4 dates can be recorded in one day.
      function datedSize(m, i) {
        return m.size() > i ? m.values()[i].size() : 0;
      }
      function datedTotal(m) {
        return datedSize(m, 0) + datedSize(m, 1) + datedSize(m, 2) + datedSize(m, 3);
      }
      function keptDate(next, prev, i) {
        return prev.size() <= i || next.get(prev.keys()[i], []).hasAll(prev.values()[i]);
      }
      function isValidUsage(d, old) {
        let prev = old.get('day', '') == d.day ? old : {};
        let att = d.get('attendance', {});
        let prevAtt = prev.get('attendance', {});
        return d.keys().hasOnly(['teacherId', 'day', 'students', 'attendance', 'payments', 'exams', 'updatedAt']) &&
               d.day == cairoDay() &&
               usageId == d.teacherId &&
               grewWithin(d.get('students', []), prev.get('students', []), dailyLimit('students', 10)) &&
               grewWithin(d.get('payments', []), prev.get('payments', []), dailyLimit('payments', 30)) &&
               grewWithin(d.get('exams', []), prev.get('exams', []), dailyLimit('examResults', 60)) &&
               att is map && att.size() <= 4 &&
               keptDate(att, prevAtt, 0) && keptDate(att, prevAtt, 1) &&
               keptDate(att, prevAtt, 2) && keptDate(att, prevAtt, 3) &&
               (datedTotal(att) == datedTotal(prevAtt) || datedTotal(att) <= dailyLimit('attendance', 60)) &&
               isValidTimestamp(d.updatedAt);
      }

      allow get: if isValidId(usageId) && canUseTrial(usageId);
      allow list: if false;
      allow create: if isValidId(usageId) && canUseTrial(incoming().teacherId) &&
                       trialAllowsWrite(incoming().teacherId) && isValidUsage(incoming(), {});
      allow update: if isValidId(usageId) && canUseTrial(existing().teacherId) &&
                       trialAllowsWrite(existing().teacherId) &&
                       incoming().teacherId == existing().teacherId &&
                       isValidUsage(incoming(), existing());
      allow delete: if isPlatformOwner();
    }

    // --- OWNER AUTOMATIONS: switches and settings only; run results are written by Cloud Functions ---
    match /platform_automations/{autoId} {
      allow read: if isOwnerOrPerm('canManageAutomations');
      allow create: if isOwnerOrPerm('canManageAutomations') &&
                       autoId in ['security', 'backup', 'monitoring', 'digest', 'planAlerts', 'supportAlerts', 'marketplaceAlerts', 'planExpiry', 'examAutoFinalize'] &&
                       incoming().keys().hasOnly(['enabled', 'intervalHours', 'config']) &&
                       incoming().keys().hasAll(['enabled', 'intervalHours', 'config']) &&
                       incoming().enabled is bool &&
                       incoming().intervalHours is int && incoming().intervalHours >= 1 && incoming().intervalHours <= 720 &&
                       incoming().config is map && incoming().config.size() <= 6;
      allow update: if isOwnerOrPerm('canManageAutomations') &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['enabled', 'intervalHours', 'config']) &&
                       incoming().enabled is bool &&
                       incoming().intervalHours is int && incoming().intervalHours >= 1 && incoming().intervalHours <= 720 &&
                       incoming().config is map && incoming().config.size() <= 6;
      allow delete: if false;
    }

    // --- PLATFORM OWNER BILLING: SUBSCRIPTION PLANS (OWNER ONLY) ---
    match /platform_plans/{planId} {
      // Signed-in teachers may read ACTIVE plans (pricing catalogue for upgrade requests).
      allow read: if isPlatformOwner() ||
                     adminHasPerm('canManageBilling') ||
                     adminHasPerm('canViewOverview') ||
                     adminHasPerm('canViewReports') ||
                     adminHasPerm('canSendBroadcasts') ||
                     (isSignedIn() && existing().active == true);
      allow create, update: if isOwnerOrPerm('canManageBilling') &&
                               isValidId(planId) &&
                               incoming().name is string && incoming().name.size() >= 1 && incoming().name.size() <= 80 &&
                               incoming().price is number && incoming().price >= 0 &&
                               (!('originalPrice' in incoming()) || incoming().originalPrice == null || (incoming().originalPrice is number && incoming().originalPrice >= incoming().price)) &&
                               (!('offerLabel' in incoming()) || incoming().offerLabel == null || (incoming().offerLabel is string && incoming().offerLabel.size() <= 40)) &&
                               incoming().durationDays is int && incoming().durationDays >= 1 && incoming().durationDays <= 3650 &&
                               incoming().active is bool &&
                               incoming().keys().hasOnly(['name', 'tier', 'price', 'originalPrice', 'offerLabel', 'currency', 'durationDays', 'maxStudents', 'maxAssistants', 'features', 'description', 'active', 'dailyLimits', 'createdAt', 'updatedAt']) &&
                               isValidDailyLimits(incoming().get('dailyLimits', null));
      allow delete: if isOwnerOrPerm('canManageBilling') && isValidId(planId);
    }

    // --- PLATFORM PAYMENT INSTRUCTIONS (owner writes, any signed-in user reads) ---
    // --- MARKETPLACE SETTINGS (owner writes, public get for /explore pre-login) ---
    // --- LANDING CONTENT SETTINGS (platform owner writes, public get for /for-teachers pre-login) ---
    match /platform_settings/{docId} {
      // google_meet: which platform account is connected (metadata only, no token). The owner reads it; the
      // server alone writes it through the Admin SDK, so `create, update` below never covers it.
      allow get: if (isSignedIn() && docId == 'payment') || docId == 'marketplace' || docId == 'landing_content' ||
                    (docId == 'google_meet' && isPlatformOwner());
      allow list: if false;
      allow create, update: if (isOwnerOrPerm('canManageBilling') && docId == 'payment' &&
                                incoming().keys().hasOnly(['instapay', 'vodafoneCash', 'gatewayUrl', 'instructions', 'updatedAt']) &&
                                (!('instapay' in incoming()) || (incoming().instapay is string && incoming().instapay.size() <= 120)) &&
                                (!('vodafoneCash' in incoming()) || (incoming().vodafoneCash is string && incoming().vodafoneCash.size() <= 40)) &&
                                (!('gatewayUrl' in incoming()) || (incoming().gatewayUrl is string && incoming().gatewayUrl.size() <= 300 && (incoming().gatewayUrl == '' || incoming().gatewayUrl.matches('^https://.+')))) &&
                                (!('instructions' in incoming()) || (incoming().instructions is string && incoming().instructions.size() <= 1000))) ||
                               (isOwnerOrPerm('canManageBilling') && docId == 'marketplace' &&
                                incoming().keys().hasOnly(['platformFeePerStudent', 'feeType', 'platformFeePercent', 'currency', 'feeMode', 'defaultPaymentMode', 'manualPaymentInstructions', 'instapay', 'vodafoneCash', 'gatewayEnabled', 'gatewayProvider', 'updatedAt']) &&
                                incoming().platformFeePerStudent is number &&
                                incoming().platformFeePerStudent >= 0 &&
                                incoming().platformFeePerStudent <= 5000 &&
                                (!('feeType' in incoming()) || incoming().feeType in ['FIXED', 'PERCENT']) &&
                                (!('platformFeePercent' in incoming()) || (incoming().platformFeePercent is number && incoming().platformFeePercent >= 0 && incoming().platformFeePercent <= 100)) &&
                                incoming().currency is string &&
                                incoming().currency in ['EGP', 'SAR', 'USD'] &&
                                incoming().feeMode in ['ADD_TO_PRICE', 'DEDUCT_FROM_TEACHER'] &&
                                incoming().defaultPaymentMode in ['MANUAL', 'GATEWAY'] &&
                                (!('manualPaymentInstructions' in incoming()) || (incoming().manualPaymentInstructions is string && incoming().manualPaymentInstructions.size() <= 1000)) &&
                                (!('instapay' in incoming()) || (incoming().instapay is string && incoming().instapay.size() <= 120)) &&
                                (!('vodafoneCash' in incoming()) || (incoming().vodafoneCash is string && incoming().vodafoneCash.size() <= 40)) &&
                                (!('gatewayEnabled' in incoming()) || incoming().gatewayEnabled is bool) &&
                                (!('gatewayProvider' in incoming()) || incoming().gatewayProvider in ['NONE', 'PAYMOB', 'FAWRY', 'KASHIER']) &&
                                (!('updatedAt' in incoming()) || isValidTimestamp(incoming().updatedAt))) ||
                               (isPlatformOwner() && docId == 'landing_content' &&
                                incoming().keys().hasOnly(['tutorialVideos', 'successPartners', 'updatedAt']) &&
                                (!('tutorialVideos' in incoming()) || (incoming().tutorialVideos is list && incoming().tutorialVideos.size() <= 50)) &&
                                (!('successPartners' in incoming()) || (incoming().successPartners is list && incoming().successPartners.size() <= 50)));
      allow delete: if false;
    }

    // --- TEACHER PLAN UPGRADE REQUESTS (teacher creates, owner reviews) ---
    match /plan_requests/{requestId} {
      allow get: if isSignedIn() && isValidId(requestId) &&
                    (isPlatformOwner() ||
                     adminHasPerm('canManageBilling') ||
                     adminHasPerm('canViewOverview') ||
                     adminHasPerm('canViewStatus') ||
                     existing().teacherId == request.auth.uid);
      allow list: if isPlatformOwner() ||
                     adminHasPerm('canManageBilling') ||
                     adminHasPerm('canViewOverview') ||
                     adminHasPerm('canViewStatus') ||
                     (isSignedIn() && existing().teacherId == request.auth.uid);
      allow create: if isSignedIn() &&
                       isValidId(requestId) &&
                       incoming().teacherId == request.auth.uid &&
                       incoming().status == 'PENDING' &&
                       incoming().workspaceCode is string && incoming().workspaceCode.size() >= 1 && incoming().workspaceCode.size() <= 128 &&
                       get(/databases/$(database)/documents/teacher_workspaces/$(incoming().workspaceCode)).data.get('ownerUid', null) == request.auth.uid &&
                       incoming().teacherName is string && incoming().teacherName.size() <= 80 &&
                       (!('teacherEmail' in incoming()) || incoming().teacherEmail == null || (incoming().teacherEmail is string && incoming().teacherEmail.size() <= 160)) &&
                       incoming().planId is string && incoming().planId.size() >= 1 && incoming().planId.size() <= 128 &&
                       exists(/databases/$(database)/documents/platform_plans/$(incoming().planId)) &&
                       get(/databases/$(database)/documents/platform_plans/$(incoming().planId)).data.active == true &&
                       incoming().planName is string && incoming().planName.size() <= 120 &&
                       incoming().planName == get(/databases/$(database)/documents/platform_plans/$(incoming().planId)).data.name &&
                       incoming().amount is number && incoming().amount >= 0 &&
                       incoming().amount == get(/databases/$(database)/documents/platform_plans/$(incoming().planId)).data.price &&
                       incoming().method in ['INSTAPAY', 'VODAFONE_CASH', 'GATEWAY', 'OTHER'] &&
                       incoming().reference is string && incoming().reference.size() <= 120 &&
                       (!('proofImage' in incoming()) || incoming().proofImage == null ||
                        (incoming().proofImage is string &&
                         incoming().proofImage.size() <= 400000 &&
                         incoming().proofImage.matches('^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$'))) &&
                       incoming().keys().hasAll(['teacherId', 'workspaceCode', 'teacherName', 'planId', 'planName', 'amount', 'currency', 'method', 'reference', 'status', 'createdAt', 'updatedAt']) &&
                       incoming().keys().hasOnly(['teacherId', 'teacherEmail', 'workspaceCode', 'teacherName', 'planId', 'planName', 'amount', 'currency', 'method', 'reference', 'proofImage', 'status', 'createdAt', 'updatedAt']);
      allow update: if isOwnerOrPerm('canManageBilling') && isValidId(requestId) &&
                       incoming().status in ['APPROVED', 'REJECTED'] &&
                       existing().status == 'PENDING' &&
                       (!('reviewNote' in incoming()) || (incoming().reviewNote is string && incoming().reviewNote.size() <= 500)) &&
                       (!('reviewedBy' in incoming()) || incoming().reviewedBy == request.auth.uid) &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['status', 'reviewNote', 'reviewedBy', 'reviewedAt', 'updatedAt']);
      allow delete: if isOwnerOrPerm('canManageBilling') && isValidId(requestId);
    }

    // --- PLATFORM OWNER BILLING: PAYMENTS / INVOICES (OWNER OR BILLING ADMIN) ---
    match /platform_payments/{paymentId} {
      allow read: if isPlatformOwner() || adminHasPerm('canManageBilling') || adminHasPerm('canViewOverview') || adminHasPerm('canViewReports');
      allow create: if isOwnerOrPerm('canManageBilling') &&
                       isValidId(paymentId) &&
                       incoming().workspaceCode is string && incoming().teacherName is string &&
                       incoming().amount is number && incoming().amount >= 0 &&
                       incoming().method in ['CASH', 'WALLET', 'TRANSFER'] &&
                       incoming().keys().hasOnly(['invoiceNo', 'workspaceCode', 'teacherName', 'planId', 'planName', 'amount', 'currency', 'method', 'periodStart', 'periodEnd', 'notes', 'recordedByUid', 'createdAt']);
      allow update: if isOwnerOrPerm('canManageBilling') &&
                       isValidId(paymentId) &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['isDeleted', 'deletedAt']) &&
                       incoming().isDeleted == true;
      allow delete: if isOwnerOrPerm('canManageBilling') && isValidId(paymentId);
    }

    // --- INTERNAL AD MANAGER (Super Admin or Ads Admin writes) ---
    match /platform_ads/{adId} {
      allow get, list: if isPlatformOwner() || adminHasPerm('canManageAds') || adminHasPerm('canViewOverview') || existing().isActive == true;

      allow create: if isOwnerOrPerm('canManageAds') &&
                       isValidId(adId) &&
                       incoming().title is string && incoming().title.size() >= 1 && incoming().title.size() <= 120 &&
                       incoming().sponsorName is string && incoming().sponsorName.size() >= 1 && incoming().sponsorName.size() <= 100 &&
                       incoming().bannerMode in ['image', 'template'] &&
                       incoming().placement in ['student_portal', 'teacher_starter', 'both'] &&
                       incoming().isActive is bool &&
                       incoming().impressionsCount is number && incoming().impressionsCount >= 0 &&
                       incoming().clicksCount is number && incoming().clicksCount >= 0 &&
                       incoming().targetUrl is string && incoming().targetUrl.size() <= 500 && incoming().targetUrl.matches('^https://.+') &&
                       (!('imageUrl' in incoming()) || incoming().imageUrl == null || incoming().imageUrl == '' ||
                        (incoming().imageUrl is string &&
                         incoming().imageUrl.size() <= 350000 &&
                         (incoming().imageUrl.matches('^https://.+') ||
                          incoming().imageUrl.matches('^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$'))));

      // No site shows these adverts to visitors now. If one does again, count views in a function, once per account and day.
      allow update: if (isOwnerOrPerm('canManageAds') &&
                        isValidId(adId) &&
                        incoming().targetUrl is string && incoming().targetUrl.size() <= 500 && incoming().targetUrl.matches('^https://.+') &&
                        (!('imageUrl' in incoming()) || incoming().imageUrl == null || incoming().imageUrl == '' ||
                         (incoming().imageUrl is string &&
                          incoming().imageUrl.size() <= 350000 &&
                          (incoming().imageUrl.matches('^https://.+') ||
                           incoming().imageUrl.matches('^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$')))));

      allow delete: if isOwnerOrPerm('canManageAds') && isValidId(adId);
    }

    // --- SIGNED-IN DEVICES AND THE SIGN-IN LOG (written by functions/deviceSessions.js only) ---
    match /device_sessions/{sessionId} {
      // a browser listens to its own session, to sign out when it is stopped
      allow get: if isOwnerOrPerm('canViewSecurity') || (isSignedIn() && resource != null && existing().uid == request.auth.uid);
      allow list: if isOwnerOrPerm('canViewSecurity');
      allow write: if false;
    }
    match /login_events/{eventId} {
      allow read: if isOwnerOrPerm('canViewSecurity');
      allow write: if false;
    }

    // --- SECURITY & AUDIT LOGS (written by the server; owner or security-admin read/manage) ---
    match /security_logs/{logId} {
      allow get, list: if isOwnerOrPerm('canViewSecurity');

      // written by functions/securityEvents.js, authFailures.js and the other server code only
      allow create: if false;

      allow update: if isOwnerOrPerm('canViewSecurity') &&
                       isValidId(logId) &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['resolved', 'resolvedNote', 'resolvedAt']) &&
                       incoming().resolved is bool &&
                       (!('resolvedNote' in incoming()) || incoming().resolvedNote == null || (incoming().resolvedNote is string && incoming().resolvedNote.size() <= 400));

      allow delete: if isPlatformOwner() && isValidId(logId);
    }

    // --- 22. WEB PUSH: DEVICE TOKENS + OWNER BROADCASTS (FCM) ---
    match /push_tokens/{tokenId} {
      allow get, delete: if isSignedIn() && isValidId(tokenId) && existing().uid == request.auth.uid;
      allow list: if false;

      allow create, update: if isSignedIn() &&
                               isValidId(tokenId) &&
                               tokenId.matches(request.auth.uid + '_[A-Za-z0-9]+') &&
                               incoming().keys().hasAll(['uid', 'token', 'role', 'ownerUid', 'updatedAt']) &&
                               incoming().keys().hasOnly(['uid', 'token', 'role', 'ownerUid', 'userAgent', 'updatedAt']) &&
                               incoming().uid == request.auth.uid &&
                               incoming().token is string && incoming().token.size() >= 20 && incoming().token.size() <= 1024 &&
                               incoming().role in ['TEACHER', 'ASSISTANT'] &&
                               incoming().ownerUid is string &&
                               ((incoming().role == 'TEACHER' && incoming().ownerUid == request.auth.uid) ||
                                (incoming().role == 'ASSISTANT' && isActiveAssistantOf(incoming().ownerUid))) &&
                               (!('userAgent' in incoming()) || (incoming().userAgent is string && incoming().userAgent.size() <= 200)) &&
                               isValidTimestamp(incoming().updatedAt);
    }

    // Platform messages to teachers and assistants. Students and parents are never part of an audience.
    function isTeacherWithWorkspace() {
      return hasTeacherWorkspace(request.auth.uid);
    }

    function isActiveStaff() {
      return hasStaffDoc() && staffData().active == true;
    }

    function inBroadcastAudience(keys) {
      return ('all' in keys && (isTeacherWithWorkspace() || isActiveStaff())) ||
             ('teachers' in keys && isTeacherWithWorkspace()) ||
             ('assistants' in keys && isActiveStaff()) ||
             ('teacher:' + request.auth.uid) in keys ||
             (isTeacherWithWorkspace() && ('plan:' + teacherWs(request.auth.uid).planId) in keys) ||
             (isActiveStaff() &&
              (('teacher:' + staffData().teacherId) in keys ||
               (hasTeacherWorkspace(staffData().teacherId) && ('plan:' + teacherWs(staffData().teacherId).planId) in keys)));
    }

    match /broadcast_messages/{messageId} {
      allow get, list: if isOwnerOrPerm('canSendBroadcasts') || (isSignedIn() && inBroadcastAudience(existing().audienceKeys));
      allow create: if isOwnerOrPerm('canSendBroadcasts') &&
                       isValidId(messageId) &&
                       incoming().keys().hasAll(['title', 'body', 'audience', 'audienceKeys', 'status', 'createdBy', 'createdAt']) &&
                       incoming().keys().hasOnly(['title', 'body', 'url', 'audience', 'audienceKeys', 'audienceLabel', 'status', 'createdBy', 'createdAt']) &&
                       incoming().title is string && incoming().title.size() >= 1 && incoming().title.size() <= 80 &&
                       incoming().body is string && incoming().body.size() >= 1 && incoming().body.size() <= 300 &&
                       (!('url' in incoming()) || incoming().url == null || incoming().url == '' ||
                        (incoming().url is string && incoming().url.size() <= 300 && incoming().url.matches('^(https://[^ ]+|/[^/ ][^ ]*|/)$'))) &&
                       incoming().audience is map &&
                       incoming().audience.type in ['all', 'teachers', 'assistants', 'teacher', 'plan'] &&
                       incoming().audienceKeys is list && incoming().audienceKeys.size() >= 1 && incoming().audienceKeys.size() <= 3 &&
                       (!('audienceLabel' in incoming()) || (incoming().audienceLabel is string && incoming().audienceLabel.size() <= 120)) &&
                       incoming().status == 'PENDING' &&
                       incoming().createdBy == request.auth.uid &&
                       isValidTimestamp(incoming().createdAt);
      allow update, delete: if isOwnerOrPerm('canSendBroadcasts') && isValidId(messageId);
    }

    // --- 21. TRIGGER EMAIL TEMPLATES & MAIL QUEUE (Firebase Trigger Email Extension) ---
    match /email_templates/{templateId} {
      allow get, list: if isPlatformOwner();
      allow write: if false;
    }

    // --- SUPPORT INBOX (mail received at the support address; filled by Cloud Functions only) ---
    // Reading needs canViewInbox or canReplyInbox. Replies are written in a mail program, not here.
    // From the client a member may only mark a conversation read, and
    // close / reopen it when they can reply.
    match /inbox_threads/{threadId} {
      function canReadInbox() {
        return isPlatformOwner() || adminHasPerm('canViewInbox') || adminHasPerm('canReplyInbox');
      }
      allow get, list: if canReadInbox();
      allow create, delete: if false;
      allow update: if canReadInbox() &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['unread', 'status', 'updatedAt']) &&
                       incoming().unread is bool &&
                       incoming().status in ['open', 'closed'] &&
                       (incoming().status == existing().status || isPlatformOwner() || adminHasPerm('canReplyInbox')) &&
                       isValidTimestamp(incoming().updatedAt);

      match /messages/{messageId} {
        allow get, list: if isPlatformOwner() || adminHasPerm('canViewInbox') || adminHasPerm('canReplyInbox');
        allow write: if false;
      }
    }
    match /inbox_state/{docId} {
      allow get: if isPlatformOwner() || adminHasPerm('canViewInbox') || adminHasPerm('canReplyInbox');
      allow list, write: if false;
    }
    match /inbox_message_ids/{docId} {
      allow read, write: if false;
    }

    // --- WHATSAPP INBOX (admin platform; filled by Cloud Functions only) ---
    // The owner and team members with canManageSupport read it. Messages are sent through sendWhatsappMessage,
    // which checks the same permission. From the client only the unread counter may change.
    match /whatsapp_conversations/{phone} {
      allow get, list: if isOwnerOrPerm('canManageSupport');
      allow create, delete: if false;
      allow update: if isOwnerOrPerm('canManageSupport') &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['unreadCount']) &&
                       incoming().unreadCount is int &&
                       incoming().unreadCount >= 0 && incoming().unreadCount <= 9999;

      match /messages/{messageId} {
        allow get, list: if isOwnerOrPerm('canManageSupport');
        allow write: if false;
      }
    }
    match /whatsapp_state/{docId} {
      allow read, write: if false;
    }

    // The old queue of emails. Nothing writes to it any more: Firebase Authentication sends the only two emails.
    match /mail/{mailId} {
      allow get, list: if isPlatformOwner();
      allow create, update, delete: if false;
    }
    // --- THE TWO FIREBASE EMAILS (functions/authEmails.js): turns, log and daily count. Server writes only. ---
    match /auth_email_daily/{day} {
      allow read: if isOwnerOrPerm('canViewSecurity');
      allow write: if false;
    }
    match /auth_email_log/{id} {
      allow read: if isOwnerOrPerm('canViewSecurity');
      allow write: if false;
    }
    match /auth_email_limits/{id} {
      allow read, write: if false;
    }

    // --- 23. WEB-FIRST MARKETPLACE: PUBLIC TEACHERS, OFFERINGS & ENROLLMENT REQUESTS ---
    function isTeacherAccount(uid) {
      let u = /databases/$(database)/documents/users/$(uid);
      return exists(u) && get(u).data.accountMode == 'TEACHER';
    }

    match /public_teachers/{teacherId} {
      // An edit checks only the fields its writer may change: checking the whole page every time came close to the
      // 1000 expressions the rules engine allows for one write.
      function validTeacherFields(data) {
        return (!('displayName' in data) || (data.displayName is string && data.displayName.size() <= 120)) &&
               (!('bio' in data) || (data.bio is string && data.bio.size() <= 1000)) &&
               (!('phone' in data) || data.phone == null || (data.phone is string && data.phone.size() <= 20)) &&
               (!('subjects' in data) || (data.subjects is list && data.subjects.size() <= 20)) &&
               (!('gradeLevels' in data) || (data.gradeLevels is list && data.gradeLevels.size() <= 20)) &&
               (!('serviceModes' in data) || (data.serviceModes is list && data.serviceModes.size() <= 3)) &&
               (!('governorate' in data) || (data.governorate is string && data.governorate.size() <= 60)) &&
               (!('city' in data) || (data.city is string && data.city.size() <= 60)) &&
               (!('area' in data) || (data.area is string && data.area.size() <= 80)) &&
               (!('centerName' in data) || (data.centerName is string && data.centerName.size() <= 120)) &&
               (!('addressHint' in data) || (data.addressHint is string && data.addressHint.size() <= 200)) &&
               (!('onlinePlatform' in data) || (data.onlinePlatform is string && data.onlinePlatform.size() <= 120)) &&
               (!('sampleVideoUrl' in data) || (data.sampleVideoUrl is string && data.sampleVideoUrl.size() <= 300)) &&
               (!('locationLat' in data) || data.locationLat == null || (data.locationLat is number && data.locationLat >= -90 && data.locationLat <= 90)) &&
               (!('locationLng' in data) || data.locationLng == null || (data.locationLng is number && data.locationLng >= -180 && data.locationLng <= 180)) &&
               (!('minMonthlyFee' in data) || (data.minMonthlyFee is number && data.minMonthlyFee >= 0 && data.minMonthlyFee <= 100000)) &&
               (!('onlineMonthlyFee' in data) || data.onlineMonthlyFee == null || (data.onlineMonthlyFee is number && data.onlineMonthlyFee >= 0 && data.onlineMonthlyFee <= 100000)) &&
               (!('offlineMonthlyFee' in data) || data.offlineMonthlyFee == null || (data.offlineMonthlyFee is number && data.offlineMonthlyFee >= 0 && data.offlineMonthlyFee <= 100000)) &&
               (!('currency' in data) || (data.currency is string && data.currency.size() <= 12)) &&
               (!('submittedForReviewAt' in data) || data.submittedForReviewAt == null || data.submittedForReviewAt is timestamp);
      }

      function validReviewFields(data) {
        return (!('verified' in data) || data.verified is bool) &&
               (!('featured' in data) || data.featured is bool) &&
               (!('reviewNote' in data) || data.reviewNote == null || (data.reviewNote is string && data.reviewNote.size() <= 500)) &&
               (!('isPubliclyVisible' in data) || data.isPubliclyVisible is bool) &&
               (!('rejectionReason' in data) || data.rejectionReason == null || (data.rejectionReason is string && data.rejectionReason.size() <= 500)) &&
               (!('reviewedAt' in data) || data.reviewedAt == null || data.reviewedAt is timestamp);
      }

      function validSharedFields(data) {
        return data.listingStatus in ['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'HIDDEN', 'REJECTED'] &&
               (!('approvalStatus' in data) || data.approvalStatus in ['draft', 'pending', 'approved', 'rejected']) &&
               (!('updatedAt' in data) || isValidTimestamp(data.updatedAt));
      }

      function isValidPublicTeacher(data) {
        return data.keys().hasOnly([
                 'teacherId', 'displayName', 'bio', 'phone', 'subjects', 'gradeLevels',
                 'serviceModes', 'governorate', 'city', 'area', 'centerName',
                 'addressHint', 'onlinePlatform', 'sampleVideoUrl',
                 'locationLat', 'locationLng',
                 'minMonthlyFee', 'onlineMonthlyFee', 'offlineMonthlyFee', 'currency', 'listingStatus', 'verified',
                 'featured', 'totalActiveOfferings', 'reviewNote',
                 'approvalStatus', 'isPubliclyVisible', 'rejectionReason',
                 'submittedForReviewAt', 'reviewedAt', 'commissionSuspended',
                 // written by the server after a review (functions/reviews.js)
                 'averageRating', 'ratingsCount', 'ratingsSum',
                 'createdAt', 'updatedAt'
               ]) &&
               data.teacherId is string && isValidId(data.teacherId) &&
               validSharedFields(data) && validTeacherFields(data) && validReviewFields(data) &&
               (!('totalActiveOfferings' in data) || (data.totalActiveOfferings is int && data.totalActiveOfferings >= 0 && data.totalActiveOfferings <= 1000)) &&
               (!('commissionSuspended' in data) || data.commissionSuspended is bool) &&
               (!('createdAt' in data) || isValidTimestamp(data.createdAt));
      }

      allow get, list: if (existing().get('approvalStatus', '') == 'approved' && existing().get('isPubliclyVisible', false) == true &&
                            existing().get('listingStatus', '') == 'PUBLISHED') ||
                           (isSignedIn() &&
                            (request.auth.uid == teacherId ||
                             isOwnerOrPerm('canManageTeachers') ||
                             adminHasPerm('canManageBilling') ||
                             adminHasPerm('canViewOverview')));

      allow create: if isSignedIn() &&
                       isValidId(teacherId) &&
                       (isTeacherAccount(request.auth.uid) || isPlatformOwner()) &&
                       request.auth.uid == teacherId &&
                       incoming().teacherId == request.auth.uid &&
                       incoming().listingStatus in ['DRAFT', 'PENDING_REVIEW', 'HIDDEN'] &&
                       incoming().get('verified', false) == false &&
                       incoming().get('featured', false) == false &&
                       incoming().get('approvalStatus', 'draft') in ['draft', 'pending'] &&
                       incoming().get('isPubliclyVisible', false) == false &&
                       incoming().get('rejectionReason', null) == null &&
                       incoming().get('reviewedAt', null) == null &&
                       !incoming().keys().hasAny(['averageRating', 'ratingsCount', 'ratingsSum']) &&
                       isValidPublicTeacher(incoming());

      allow update: if isSignedIn() &&
                       isValidId(teacherId) &&
                       validSharedFields(incoming()) &&
                       ((incoming().diff(existing()).affectedKeys().hasOnly([
                           'listingStatus', 'verified', 'reviewNote', 'featured',
                           'approvalStatus', 'isPubliclyVisible', 'rejectionReason', 'reviewedAt',
                           'updatedAt'
                         ]) &&
                         isOwnerOrPerm('canManageTeachers') &&
                         validReviewFields(incoming())) ||
                        (request.auth.uid == teacherId &&
                         incoming().diff(existing()).affectedKeys().hasOnly([
                           'displayName', 'bio', 'phone', 'subjects', 'gradeLevels',
                           'serviceModes', 'governorate', 'city', 'area',
                           'centerName', 'addressHint', 'onlinePlatform',
                           'sampleVideoUrl', 'locationLat', 'locationLng',
                           'minMonthlyFee', 'onlineMonthlyFee', 'offlineMonthlyFee', 'currency',
                           'listingStatus', 'approvalStatus', 'submittedForReviewAt', 'updatedAt'
                         ]) &&
                         (incoming().listingStatus in ['DRAFT', 'PENDING_REVIEW', 'HIDDEN'] ||
                          incoming().listingStatus == existing().listingStatus) &&
                         (incoming().get('approvalStatus', existing().get('approvalStatus', 'draft')) == existing().get('approvalStatus', 'draft') ||
                          (existing().get('approvalStatus', 'draft') in ['draft', 'rejected'] &&
                           incoming().get('approvalStatus', 'draft') == 'pending')) &&
                         validTeacherFields(incoming())));

      allow delete: if isPlatformOwner();
    }

    match /public_offerings/{offeringId} {
      function isTeacherPublished(tId) {
        let p = /databases/$(database)/documents/public_teachers/$(tId);
        return exists(p) && get(p).data.listingStatus == 'PUBLISHED';
      }

      function isValidPublicOffering(data) {
        return data.keys().hasOnly([
                 'teacherId', 'teacherName', 'teacherPublished', 'subject',
                 'gradeLevel', 'title', 'description', 'deliveryMode',
                 'billingCycle', 'price', 'onlinePrice', 'offlinePrice', 'currency', 'seatsTotal',
                 'seatsTaken', 'isOpenForEnrollment', 'scheduleSummary',
                 'locationLabel', 'linkedGroupName', 'requiresPaymentProof',
                 'createdAt', 'updatedAt'
               ]) &&
               data.teacherId is string && isValidId(data.teacherId) &&
               (!('teacherName' in data) || (data.teacherName is string && data.teacherName.size() <= 120)) &&
               (!('subject' in data) || (data.subject is string && data.subject.size() <= 80)) &&
               (!('gradeLevel' in data) || (data.gradeLevel is string && data.gradeLevel.size() <= 80)) &&
               (!('title' in data) || (data.title is string && data.title.size() <= 120)) &&
               (!('description' in data) || (data.description is string && data.description.size() <= 500)) &&
               data.price is number && data.price >= 0 && data.price <= 100000 &&
               (!('onlinePrice' in data) || data.onlinePrice == null || (data.onlinePrice is number && data.onlinePrice >= 0 && data.onlinePrice <= 100000)) &&
               (!('offlinePrice' in data) || data.offlinePrice == null || (data.offlinePrice is number && data.offlinePrice >= 0 && data.offlinePrice <= 100000)) &&
               (!('currency' in data) || (data.currency is string && data.currency.size() <= 12)) &&
               (!('seatsTotal' in data) || (data.seatsTotal is number && data.seatsTotal >= 0 && data.seatsTotal <= 10000)) &&
               data.deliveryMode in ['ONLINE', 'OFFLINE', 'HYBRID'] &&
               data.billingCycle in ['MONTHLY', 'TERM', 'PER_SESSION', 'COURSE'] &&
               (!('isOpenForEnrollment' in data) || data.isOpenForEnrollment is bool) &&
               (!('teacherPublished' in data) || data.teacherPublished is bool) &&
               (!('seatsTaken' in data) || (data.seatsTaken is number && data.seatsTaken >= 0 && data.seatsTaken <= 10000)) &&
               (!('scheduleSummary' in data) || (data.scheduleSummary is string && data.scheduleSummary.size() <= 200)) &&
               (!('locationLabel' in data) || (data.locationLabel is string && data.locationLabel.size() <= 160)) &&
               (!('linkedGroupName' in data) || (data.linkedGroupName is string && data.linkedGroupName.size() <= 120)) &&
               (!('requiresPaymentProof' in data) || data.requiresPaymentProof is bool) &&
               (!('createdAt' in data) || isValidTimestamp(data.createdAt)) &&
               (!('updatedAt' in data) || isValidTimestamp(data.updatedAt));
      }

      allow get, list: if (existing().isOpenForEnrollment == true && existing().teacherPublished == true) ||
                           (isSignedIn() &&
                            (existing().teacherId == request.auth.uid ||
                             isOwnerOrPerm('canManageTeachers') ||
                             adminHasPerm('canViewOverview')));

      allow create: if isSignedIn() &&
                       isValidId(offeringId) &&
                       (isTeacherAccount(request.auth.uid) || isPlatformOwner()) &&
                       incoming().teacherId == request.auth.uid &&
                       incoming().get('seatsTaken', 0) == 0 &&
                       isValidPublicOffering(incoming()) &&
                       incoming().get('teacherPublished', false) == isTeacherPublished(request.auth.uid);

      allow update: if isSignedIn() &&
                       isValidId(offeringId) &&
                       isValidPublicOffering(incoming()) &&
                       ((existing().teacherId == request.auth.uid &&
                         incoming().teacherId == existing().teacherId &&
                         incoming().get('seatsTaken', 0) == existing().get('seatsTaken', 0) &&
                         !incoming().diff(existing()).affectedKeys().hasAny(['teacherId', 'seatsTaken']) &&
                         incoming().diff(existing()).affectedKeys().hasOnly([
                           'teacherName', 'teacherPublished', 'subject',
                           'gradeLevel', 'title', 'description', 'deliveryMode',
                           'billingCycle', 'price', 'onlinePrice', 'offlinePrice', 'currency', 'seatsTotal',
                           'isOpenForEnrollment', 'scheduleSummary',
                           'locationLabel', 'linkedGroupName',
                           'requiresPaymentProof', 'updatedAt'
                         ]) &&
                         incoming().get('teacherPublished', false) == isTeacherPublished(existing().teacherId)) ||
                        (isOwnerOrPerm('canManageTeachers') &&
                         incoming().diff(existing()).affectedKeys().hasOnly(['teacherPublished', 'isOpenForEnrollment', 'updatedAt'])));

      allow delete: if isSignedIn() &&
                       (existing().teacherId == request.auth.uid || isOwnerOrPerm('canManageTeachers'));
    }

    match /enrollment_requests/{requestId} {
      allow get, list: if isSignedIn() &&
                          (existing().studentUid == request.auth.uid ||
                           existing().teacherId == request.auth.uid ||
                           assistantCanManageRequests(existing().teacherId) ||
                           isOwnerOrPerm('canManageTeachers') ||
                           adminHasPerm('canManageBilling') ||
                           adminHasPerm('canViewOverview'));
      // All mutations go through Admin SDK Cloud Functions (submitEnrollmentRequest,
      // cancelEnrollmentRequest, approveEnrollmentRequest, rejectEnrollmentRequest,
      // markEnrollmentCommissionPaid, paymentWebhook).
      allow create, update, delete: if false;
    }

    match /payout_requests/{payoutId} {
      allow get, list: if isSignedIn() &&
                          (existing().teacherId == request.auth.uid ||
                           isOwnerOrPerm('canManageBilling') ||
                           adminHasPerm('canViewOverview'));
      // All mutations go through Admin SDK Cloud Functions (requestTeacherPayout, processTeacherPayout)
      allow create, update, delete: if false;
    }

    match /payment_transactions/{txId} {
      // Immutable payment audit ledger — readable only by Platform Owner / billing admins.
      allow get, list: if isOwnerOrPerm('canManageBilling');
      allow create, update, delete: if false;
    }

    match /online_lessons/{lessonId} {
      function isValidLesson(data) {
        return data.keys().hasOnly([
                 'teacherId', 'title', 'groupId', 'type', 'provider', 'url',
                 'startsAt', 'durationMinutes', 'notes',
                 'requiresActiveSubscription', 'isPublished',
                 'attendanceCount', 'createdAt', 'updatedAt',
                 'liveNotifiedAt' // written by the server when the group was told
               ]) &&
               data.teacherId is string && isValidId(data.teacherId) &&
               data.title is string && data.title.size() >= 1 && data.title.size() <= 140 &&
               data.groupId is string && data.groupId.size() >= 1 && data.groupId.size() <= 120 &&
               data.type in ['LIVE', 'RECORDED'] &&
               data.provider in ['YOUTUBE', 'JITSI', 'ZOOM', 'GOOGLE_MEET', 'EXTERNAL'] &&
               data.url is string && data.url.size() >= 8 && data.url.size() <= 500 && data.url.matches('^https://.+') &&
               (!('startsAt' in data) || data.startsAt == null || data.startsAt is timestamp) &&
               (!('durationMinutes' in data) || (data.durationMinutes is number && data.durationMinutes >= 5 && data.durationMinutes <= 360)) &&
               (!('notes' in data) || data.notes == null || (data.notes is string && data.notes.size() <= 1000)) &&
               data.requiresActiveSubscription is bool &&
               data.isPublished is bool &&
               (!('attendanceCount' in data) || (data.attendanceCount is number && data.attendanceCount >= 0)) &&
               (!('createdAt' in data) || isValidTimestamp(data.createdAt)) &&
               (!('updatedAt' in data) || isValidTimestamp(data.updatedAt));
      }

      // NEVER readable by students/guardians/public so `url` cannot leak.
      allow get, list: if isSignedIn() &&
                          (existing().teacherId == request.auth.uid ||
                           assistantCanManageLessons(existing().teacherId) ||
                           isPlatformOwner() ||
                           canInspectWs());

      allow create: if isSignedIn() &&
                       isValidId(lessonId) &&
                       incoming().get('attendanceCount', 0) == 0 &&
                       !('liveNotifiedAt' in incoming()) &&
                       (incoming().teacherId == request.auth.uid ||
                        assistantCanManageLessons(incoming().teacherId) ||
                        isPlatformOwner()) &&
                       isValidLesson(incoming());

      allow update: if isSignedIn() &&
                       isValidId(lessonId) &&
                       incoming().teacherId == existing().teacherId &&
                       incoming().get('attendanceCount', 0) == existing().get('attendanceCount', 0) &&
                       (existing().teacherId == request.auth.uid ||
                        assistantCanManageLessons(existing().teacherId) ||
                        isPlatformOwner()) &&
                       incoming().diff(existing()).affectedKeys().hasOnly([
                         'title', 'groupId', 'type', 'provider', 'url',
                         'startsAt', 'durationMinutes', 'notes',
                         'requiresActiveSubscription', 'isPublished', 'updatedAt'
                       ]) &&
                       isValidLesson(incoming());

      allow delete: if isSignedIn() &&
                       (existing().teacherId == request.auth.uid ||
                        isPlatformOwner());
    }

    match /lesson_attendance_logs/{logId} {
      allow get, list: if isSignedIn() &&
                          (existing().teacherId == request.auth.uid ||
                           assistantCanManageLessons(existing().teacherId) ||
                           isPlatformOwner() ||
                           canInspectWs());
      // Written exclusively by Cloud Function `getLessonAccess` via Admin SDK.
      allow create, update, delete: if false;
    }

    // Recorded lessons: how many times a student opened one and the minutes watched.
    match /lesson_views/{viewId} {
      allow get, list: if isSignedIn() &&
                          (existing().teacherId == request.auth.uid ||
                           assistantCanManageLessons(existing().teacherId) ||
                           isPlatformOwner() ||
                           canInspectWs());
      // Written exclusively by Cloud Function `getLessonAccess` and `lessonHeartbeat` via Admin SDK.
      allow create, update, delete: if false;
    }

    match /enrollments/{enrollmentId} {
      function isValidEnrollment(data) {
        return data.keys().hasOnly([
                 'studentId', 'studentName', 'teacherId', 'teacherName',
                 'groupId', 'groupName', 'status', 'subscriptionAmount',
                 'gatewayFee', 'totalPaid', 'durationType', 'paidAt',
                 'startDate', 'endDate', 'nextRenewalDate', 'referenceId',
                 'gatewayName', 'rejectionReason', 'createdAt', 'updatedAt'
               ]) &&
               data.studentId is string && isValidId(data.studentId) &&
               (!('studentName' in data) || data.studentName == null || (data.studentName is string && data.studentName.size() <= 120)) &&
               data.teacherId is string && isValidId(data.teacherId) &&
               (!('teacherName' in data) || data.teacherName == null || (data.teacherName is string && data.teacherName.size() <= 120)) &&
               (!('groupId' in data) || data.groupId == null || (data.groupId is string && data.groupId.size() <= 128)) &&
               (!('groupName' in data) || data.groupName == null || (data.groupName is string && data.groupName.size() <= 120)) &&
               data.status in ['pending_approval', 'approved_awaiting_payment', 'paid', 'expired', 'rejected'] &&
               data.subscriptionAmount is number && data.subscriptionAmount >= 0 && data.subscriptionAmount <= 1000000 &&
               data.gatewayFee is number && data.gatewayFee >= 0 && data.gatewayFee <= 1000000 &&
               data.totalPaid is number && data.totalPaid >= 0 && data.totalPaid <= 1000000 &&
               data.durationType == 'monthly' &&
               (!('paidAt' in data) || data.paidAt == null || data.paidAt is timestamp) &&
               (!('startDate' in data) || data.startDate == null || data.startDate is timestamp) &&
               (!('endDate' in data) || data.endDate == null || data.endDate is timestamp) &&
               (!('nextRenewalDate' in data) || data.nextRenewalDate == null || data.nextRenewalDate is timestamp) &&
               (!('referenceId' in data) || data.referenceId == null || (data.referenceId is string && data.referenceId.size() <= 160)) &&
               (!('gatewayName' in data) || data.gatewayName == null || (data.gatewayName is string && data.gatewayName.size() <= 60)) &&
               (!('rejectionReason' in data) || data.rejectionReason == null || (data.rejectionReason is string && data.rejectionReason.size() <= 500)) &&
               (!('createdAt' in data) || isValidTimestamp(data.createdAt)) &&
               (!('updatedAt' in data) || isValidTimestamp(data.updatedAt));
      }

      allow get, list: if isSignedIn() &&
                          (existing().teacherId == request.auth.uid ||
                           existing().studentId == request.auth.uid ||
                           isOwnerOrPerm('canManageBilling') ||
                           isOwnerOrPerm('canManageTeachers') ||
                           adminHasPerm('canViewOverview'));

      allow create: if isSignedIn() &&
                       isValidId(enrollmentId) &&
                       incoming().studentId == request.auth.uid &&
                       incoming().status == 'pending_approval' &&
                       !('paidAt' in incoming()) &&
                       !('startDate' in incoming()) &&
                       !('endDate' in incoming()) &&
                       !('nextRenewalDate' in incoming()) &&
                       !('referenceId' in incoming()) &&
                       incoming().durationType == 'monthly' &&
                       incoming().subscriptionAmount is number && incoming().subscriptionAmount >= 0 &&
                       incoming().gatewayFee is number && incoming().gatewayFee >= 0 &&
                       incoming().totalPaid is number &&
                       isValidEnrollment(incoming()) &&
                       isValidTimestamp(incoming().createdAt) &&
                       isValidTimestamp(incoming().updatedAt);

      allow update: if isSignedIn() &&
                       isValidId(enrollmentId) &&
                       existing().teacherId == request.auth.uid &&
                       existing().status == 'pending_approval' &&
                       incoming().status in ['approved_awaiting_payment', 'rejected'] &&
                       incoming().diff(existing()).affectedKeys().hasOnly(['status', 'rejectionReason', 'updatedAt']) &&
                       isValidEnrollment(incoming()) &&
                       isValidTimestamp(incoming().updatedAt);

      allow delete: if false;
    }

    match /transactions/{transactionId} {
      // Immutable payment audit ledger — readable by billing admins OR the owning teacher only.
      allow get, list: if isOwnerOrPerm('canManageBilling') ||
                          (isSignedIn() && existing().teacherId == request.auth.uid);
      allow create, update, delete: if false;
    }

    match /teacher_wallets/{teacherId} {
      // Atomic wallet counters — readable only by the owning teacher or billing admins.
      allow get: if isSignedIn() &&
                    (request.auth.uid == teacherId || isOwnerOrPerm('canManageBilling'));
      allow list: if isOwnerOrPerm('canManageBilling');
      allow create, update, delete: if false;
    }

    match /payments/{paymentId} {
      // Written exclusively by Cloud Functions (EasyKash checkout & webhook) via Admin SDK.
      // Readable only by the owning student or billing admins / platform owner.
      allow read: if isSignedIn() &&
                     (existing().studentId == request.auth.uid ||
                      isOwnerOrPerm('canManageBilling'));
      allow create, update, delete: if false;
    }

    match /receipts/{receiptNumber} {
      // Immutable frozen receipt snapshots — written exclusively by Cloud Functions via Admin SDK.
      // Readable only by the owning student or billing admins / platform owner.
      allow read: if isSignedIn() &&
                     (existing().studentId == request.auth.uid ||
                      isOwnerOrPerm('canManageBilling'));
      allow create, update, delete: if false;
    }

    // --- GROUPS, MEMBERSHIPS, TUITION PAYMENTS AND LINKED ACCOUNTS ---
    // All written by Cloud Functions only (functions/enrollment.js, magicLinks.js, dashboards.js).
    match /groups/{groupId} {
      allow read: if isSignedIn() &&
                     (existing().teacherId == request.auth.uid || isActiveAssistantOf(existing().teacherId) || canInspectWs());
      allow write: if false;
    }

    match /group_memberships/{membershipId} {
      allow read: if isSignedIn() &&
                     (existing().teacherId == request.auth.uid || isActiveAssistantOf(existing().teacherId) || canInspectWs());
      allow write: if false;
    }

    // One class cancelled or added on one day. Changed only through functions/sessions.js.
    match /session_changes/{changeId} {
      allow read: if isSignedIn() &&
                     (existing().teacherId == request.auth.uid || isActiveAssistantOf(existing().teacherId) || canInspectWs());
      allow write: if false;
    }

    // What happened in a workspace. It includes payments, so only the teacher (and the platform owner) reads it.
    match /activity_log/{entryId} {
      allow read: if isSignedIn() && (existing().teacherId == request.auth.uid || canInspectWs());
      allow write: if false;
    }

    // ---- Direct payments to the teacher. Every write goes through functions/manualPayments.js. ----
    match /teacher_payment_settings/{teacherId} {
      // shown to a student who is about to pay
      allow get: if isSignedIn() && isValidId(teacherId);
      allow list: if false;
      allow write: if false;
    }

    match /manual_payments/{paymentId} {
      allow read: if isSignedIn() &&
                     (existing().studentUid == request.auth.uid || reviewsPaymentsOf(existing().teacherId) || canInspectWs());
      allow write: if false;

      function paymentTeacher() {
        return get(/databases/$(database)/documents/manual_payments/$(paymentId)).data.teacherId;
      }
      // who changed the status and why, and where else the same picture was sent: never for the student
      match /events/{eventId} {
        allow read: if isSignedIn() && (reviewsPaymentsOf(paymentTeacher()) || canInspectWs());
        allow write: if false;
      }
      match /private/{docId} {
        allow read: if isSignedIn() && (reviewsPaymentsOf(paymentTeacher()) || canInspectWs());
        allow write: if false;
      }
    }

    match /staff_notifications/{noteId} {
      allow read: if isSignedIn() &&
                     (existing().teacherId == request.auth.uid ||
                      (existing().audience == 'REVIEWERS' && reviewsPaymentsOf(existing().teacherId)));
      allow write: if false;
    }

    // Server bookkeeping: used transfer numbers, picture fingerprints, daily limits, mail pacing, lesson check codes.
    match /payment_references/{id} { allow read, write: if false; }
    match /receipt_images/{id} { allow read, write: if false; }
    match /payment_day_limits/{id} { allow read, write: if false; }
    match /notification_state/{id} { allow read, write: if false; }
    match /lesson_codes/{id} { allow read, write: if false; }

    // ---- Active students and the platform's monthly invoice (functions/activeStudents.js, billing.js). Server-written. ----
    function readsBillingOf(tId) {
      return isSignedIn() && (tId == request.auth.uid || isOwnerOrPerm('canManageBilling'));
    }
    match /student_activity/{id} {
      allow read: if readsBillingOf(existing().teacherId);
      allow write: if false;
    }
    match /active_counts/{id} {
      allow read: if readsBillingOf(existing().teacherId);
      allow write: if false;
    }
    match /billing_snapshots/{id} {
      allow read: if readsBillingOf(existing().teacherId);
      allow write: if false;
    }
    match /billing_invoices/{id} {
      allow read: if readsBillingOf(existing().teacherId);
      allow write: if false;
      match /events/{eventId} {
        allow read: if isOwnerOrPerm('canManageBilling');
        allow write: if false;
      }
    }
    match /billing_disputes/{id} {
      allow read: if readsBillingOf(existing().teacherId);
      allow write: if false;
    }
    match /billing_alerts/{id} {
      allow read: if isOwnerOrPerm('canManageBilling');
      allow write: if false;
    }

    match /tuition_payments/{paymentId} {
      allow read: if isSignedIn() &&
                     (existing().teacherId == request.auth.uid || assistantCanManageSubscriptions(existing().teacherId) || canInspectWs());
      allow write: if false;
    }

    match /tuition_receipts/{receiptNumber} {
      allow read: if isSignedIn() &&
                     (existing().teacherId == request.auth.uid || assistantCanManageSubscriptions(existing().teacherId) || canInspectWs());
      allow write: if false;
    }

    match /receipt_counters/{teacherId} {
      allow read, write: if false;
    }

    // A parent's confirmed relationship to one teacher record.
    match /guardian_students/{linkId} {
      allow read: if isSignedIn() &&
                     (existing().guardianUid == request.auth.uid || existing().teacherId == request.auth.uid);
      allow write: if false;
    }

    // What the linked student and parents see. Read-only for them, one document per teacher record.
    match /student_dashboards/{studentId} {
      allow get: if isSignedIn() &&
                    (existing().studentUid == request.auth.uid || request.auth.uid in existing().guardianUids);
      allow list: if isSignedIn() &&
                     (existing().studentUid == request.auth.uid || request.auth.uid in existing().guardianUids);
      allow write: if false;
    }

    match /student_push_tokens/{tokenId} {
      // Strictly server-side only (written by registerStudentPushToken, read by lesson push dispatcher via Admin SDK).
      allow read, write: if false;
    }

    match /teachers/{teacherId} {
      // Public rating aggregates (`averageRating`, `ratingsCount`, `ratingsSum`) — written exclusively by Cloud Function `onReviewWritten`.
      allow get: if isValidId(teacherId);
      allow list: if false;
      allow create, update, delete: if false;

      match /reviews/{studentId} {
        // Publicly readable reviews for teacher profile page; written exclusively by `submitTeacherReview` after enrollment verification.
        allow get, list: if isValidId(teacherId);
        allow create, update, delete: if false;
      }
    }
  }
}
````

### `storage.rules`

````
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    // Default deny safety net
    match /{allPaths=**} {
      allow read, write: if false;
    }

    // The owner and the admin team carry their file rights in the sign-in token (functions/adminClaims.js), because
    // these rules can only read the project's (default) Firestore database and the platform uses a named one.
    function isOwner() {
      return request.auth != null && request.auth.token.get('adminOwner', false) == true;
    }
    // Looks inside a teacher's files without changing them: the owner, or a member with canInspectWorkspaces.
    function inspectsFiles() {
      return isOwner() || (request.auth != null && request.auth.token.get('adminInspect', false) == true);
    }
    function managesAds() {
      return isOwner() || (request.auth != null && request.auth.token.get('adminAds', false) == true);
    }

    // Assistants carry their permissions in the sign-in token (functions/staffClaims.js), because these
    // rules can only read the project's (default) Firestore database and the platform uses a named one.
    function isExamAssistantOf(teacherId) {
      return request.auth != null &&
             request.auth.token.get('staffOf', '') == teacherId &&
             request.auth.token.get('staffExams', false) == true;
    }

    // Question pictures (exams) and study materials (students / group messages) share one folder.
    function isMaterialsAssistantOf(teacherId) {
      return isExamAssistantOf(teacherId) ||
             (request.auth != null &&
              request.auth.token.get('staffOf', '') == teacherId &&
              request.auth.token.get('staffMaterials', false) == true);
    }

    // File extension must match the declared image type (client contentType alone is not trusted).
    function hasImageExtension() {
      return request.resource.name.matches('(?i).*\\.(webp|jpe?g|png)$');
    }

    function isCompressedImage() {
      return request.resource != null &&
             request.resource.size > 0 &&
             request.resource.size < 1 * 1024 * 1024 &&
             request.resource.contentType.matches('image/(webp|jpeg|png)') &&
             hasImageExtension();
    }

    // Payment transfer receipts: strictly owner teacher or admin only
    match /receipts/{teacherId}/{fileName} {
      // Receipts are financial audit evidence: teachers can read/upload but never delete. Listing stays closed: a
      // listing of this folder would also show the students' receipts below it.
      allow get: if request.auth != null && (request.auth.uid == teacherId || inspectsFiles());
      allow delete: if isOwner();
      allow create, update: if request.auth != null && request.auth.uid == teacherId && isCompressedImage();
    }

    // Receipts students send for money paid straight to the teacher. The path holds the student's account id, a receipt
    // is stored once and never replaced. functions/manualPayments.js removes it after 30 days; the owner may do it sooner. No listing.
    function isPaymentsAssistantOf(teacherId) {
      return request.auth != null &&
             request.auth.token.get('staffOf', '') == teacherId &&
             request.auth.token.get('staffPayments', false) == true;
    }
    match /receipts/{teacherId}/{studentUid}/{fileName} {
      allow get: if request.auth != null &&
                    (request.auth.uid == studentUid || request.auth.uid == teacherId || isPaymentsAssistantOf(teacherId) || inspectsFiles());
      allow list: if false;
      allow create: if request.auth != null &&
                       request.auth.uid == studentUid &&
                       resource == null &&
                       request.resource.contentType == 'image/webp' &&
                       request.resource.size > 0 &&
                       request.resource.size <= 500 * 1024 &&
                       fileName.matches('^[A-Za-z0-9]{16,40}\\.webp$');
      allow update: if false;
      allow delete: if isOwner();
    }

    // Profile avatars / center logos: strictly owner user or admin only
    match /avatars/{userId}/{fileName} {
      allow read: if request.auth != null && (request.auth.uid == userId || inspectsFiles());
      allow delete: if request.auth != null && (request.auth.uid == userId || isOwner());
      allow create, update: if request.auth != null && request.auth.uid == userId && isCompressedImage();
    }

    function isSafePdf(maxBytes) {
      return request.resource != null &&
             request.resource.size > 0 &&
             request.resource.size <= maxBytes &&
             request.resource.contentType == 'application/pdf' &&
             request.resource.name.matches('(?i).*\\.pdf$');
    }

    // Exam question images & compressed study attachments: strictly owner teacher or admin only
    match /materials/{teacherId}/{fileName} {
      allow read: if request.auth != null && (request.auth.uid == teacherId || inspectsFiles() || isMaterialsAssistantOf(teacherId));
      allow delete: if request.auth != null && (request.auth.uid == teacherId || isOwner());
      allow create, update: if request.auth != null && (request.auth.uid == teacherId || isMaterialsAssistantOf(teacherId)) && (isCompressedImage() || isSafePdf(10 * 1024 * 1024));
    }

    function isExamSheetFile() {
      return isSafePdf(15 * 1024 * 1024) ||
             (request.resource != null &&
              request.resource.size > 0 &&
              request.resource.size <= 2 * 1024 * 1024 &&
              request.resource.contentType.matches('image/(webp|jpeg|png)') &&
              hasImageExtension());
    }

    // Online exam sheets (PDF / page images): owner teacher or admin only. Students have no Firebase Auth:
    // they only ever get the tokenized download URL, returned by the startExamAttempt Cloud Function.
    match /exam_files/{teacherId}/{examId}/{fileName} {
      allow read: if request.auth != null && (request.auth.uid == teacherId || inspectsFiles() || isExamAssistantOf(teacherId));
      allow delete: if request.auth != null && (request.auth.uid == teacherId || isOwner());
      allow create, update: if request.auth != null && (request.auth.uid == teacherId || isOwner() || isExamAssistantOf(teacherId)) && isExamSheetFile();
    }

    // Files customers sent on WhatsApp: written by whatsappMediaOnCreated only, removed by the owner. The owner and support team carry
    // `waInbox` in their sign-in token (functions/whatsapp.js), because these rules cannot read our named database.
    match /whatsapp_media/{phone}/{fileName} {
      allow read: if request.auth != null && request.auth.token.get('waInbox', false) == true;
      allow create, update: if false;
      allow delete: if isOwner();
    }

    // Platform internal ad banners: public read, admin-only write/delete
    match /ads/{adId}/{fileName} {
      allow read: if true;
      allow create, update: if managesAds() && isCompressedImage();
      allow delete: if managesAds();
    }
  }
}
````

### `firestore.indexes.json`

````json
{
  "indexes": [
    {
      "collectionGroup": "students",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "groupName",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "students",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "fullName",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "students",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "normalizedFullName",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "subscriptions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "monthKey",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "attendance_sessions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "dateKey",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "attendance",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "dateKey",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "teacher_expenses",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "monthKey",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "exam_results",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "studentId",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "homework_submissions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "studentId",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "attendance",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "studentId",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "class_schedules",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "groupName",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "broadcast_messages",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "audienceKeys",
          "arrayConfig": "CONTAINS"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "attendance",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "studentId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "dateKey",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "subscriptions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "studentId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "monthKey",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "exam_results",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "studentId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "subscriptions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "monthKey",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "studentName",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "study_materials",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "groupName",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "study_materials",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "group_announcements",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "groupName",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "group_announcements",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "exam_results",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "teacher_expenses",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "monthKey",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "plan_requests",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "public_teachers",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "listingStatus",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "updatedAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "public_teachers",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "listingStatus",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "governorate",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "updatedAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "public_offerings",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "public_offerings",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherPublished",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "isOpenForEnrollment",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "enrollment_requests",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "enrollment_requests",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "enrollment_requests",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "studentUid",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "enrollment_requests",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "studentUid",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "offeringId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "enrollments",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "paidAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "enrollments",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "endDate",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "enrollments",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "studentId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "public_teachers",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "approvalStatus",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "isPubliclyVisible",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "exam_attempts",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "examId",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "payout_requests",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "transactions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "payoutStatus",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "transactions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "students",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "isDeleted",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "students",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "studentUid",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "staff_access",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "active",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "students",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "groupNames",
          "arrayConfig": "CONTAINS"
        }
      ]
    },
    {
      "collectionGroup": "subscriptions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "monthKey",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "tuition_payments",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "studentId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "students",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "cardIds",
          "arrayConfig": "CONTAINS"
        }
      ]
    },
    {
      "collectionGroup": "session_changes",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "dateKey",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "activity_log",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "whatsapp_conversations",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "senderRole",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "lastTimestamp",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "transactions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "paidAt",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "gatewayFee",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "platformFee",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "teacherNetAmount",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "totalPaid",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "transactions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "paidAt",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "gatewayFee",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "platformFee",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "teacherNetAmount",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "totalPaid",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "transactions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "gatewayName",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "paidAt",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "gatewayFee",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "platformFee",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "teacherNetAmount",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "totalPaid",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "transactions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "gatewayName",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "paidAt",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "gatewayFee",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "platformFee",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "teacherNetAmount",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "totalPaid",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "manual_payments",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "reviewDueAt",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "manual_payments",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "nextReminderAt",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "manual_payments",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "manual_payments",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "status",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "manual_payments",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "needsReview",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "staff_notifications",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "audience",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "staff_notifications",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "teacherId",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "activity_log",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "type",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "createdAt",
          "order": "ASCENDING"
        }
      ]
    },
    {
      "collectionGroup": "device_sessions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "active",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "lastAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "device_sessions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "active",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "portal",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "lastAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "login_events",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "portal",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "at",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "device_sessions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "active",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "ip",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "lastAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "login_events",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "ip",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "at",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "device_sessions",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "active",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "email",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "lastAt",
          "order": "DESCENDING"
        }
      ]
    },
    {
      "collectionGroup": "login_events",
      "queryScope": "COLLECTION",
      "fields": [
        {
          "fieldPath": "email",
          "order": "ASCENDING"
        },
        {
          "fieldPath": "at",
          "order": "DESCENDING"
        }
      ]
    }
  ],
  "fieldOverrides": [
    {
      "collectionGroup": "mail",
      "fieldPath": "expireAt",
      "ttl": true,
      "indexes": []
    },
    {
      "collectionGroup": "rate_limits",
      "fieldPath": "expireAt",
      "ttl": true,
      "indexes": []
    },
    {
      "collectionGroup": "password_reset_throttle",
      "fieldPath": "expireAt",
      "ttl": true,
      "indexes": []
    },
    {
      "collectionGroup": "staff_notifications",
      "fieldPath": "expireAt",
      "ttl": true,
      "indexes": []
    },
    {
      "collectionGroup": "payment_day_limits",
      "fieldPath": "expireAt",
      "ttl": true,
      "indexes": []
    },
    {
      "collectionGroup": "device_sessions",
      "fieldPath": "expireAt",
      "ttl": true,
      "indexes": []
    },
    {
      "collectionGroup": "login_events",
      "fieldPath": "expireAt",
      "ttl": true,
      "indexes": []
    },
    {
      "collectionGroup": "auth_email_log",
      "fieldPath": "expireAt",
      "ttl": true,
      "indexes": []
    },
    {
      "collectionGroup": "auth_email_daily",
      "fieldPath": "expireAt",
      "ttl": true,
      "indexes": []
    },
    {
      "collectionGroup": "auth_email_limits",
      "fieldPath": "expireAt",
      "ttl": true,
      "indexes": []
    }
  ]
}
````
