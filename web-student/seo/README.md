# دليل صفحات البحث العربية

الملفات دي بتجهز صفحات HTML ثابتة أثناء بناء تطبيق الطلاب. مفيش نشر تلقائي.

- `arabic-catalog.mjs` فيه المواد والمراحل وأسماء البحث الشائعة ونصائح اختيار المدرس. القائمة قابلة للتوسيع حسب التخصصات والمناهج المتاحة.
- `site.mjs` بيولد صفحات المواد والمراحل وروابطها وملف sitemap.xml، وبيخدم نفس الصفحات أثناء التطوير.
- `search-intents.mjs` بيطلع CSV لعبارات بحث متوقعة والصفحة الأساسية المناسبة ليها. العبارات للتخطيط، ومش بيتعمل لكل صيغة صفحة منفصلة.

من فولدر `web-student` شغّل

```powershell
node --test seo/site.test.mjs
npm.cmd run build
node seo/search-intents.mjs | Out-File -Encoding utf8 search-intents.csv
```

## المدرسين والمحافظات

الصفحات العامة للمواد والمراحل بتتولد من الكتالوج. صفحات ملفات المدرسين والمحافظات بتحتاج نسخة JSON من البيانات العامة المنشورة، ويتم تحديدها وقت البناء باستخدام متغير البيئة `NEXORA_PUBLIC_TEACHERS_FILE`. من غير النسخة دي مش هتتولد صفحات مدرسين أو محافظات فارغة.

النسخة عبارة عن مصفوفة ملفات عامة. الحقول المستخدمة هي `teacherId` و`displayName` و`bio` و`subjects` و`gradeLevels` و`governorate` و`serviceModes` و`approvalStatus` و`isPubliclyVisible` و`listingStatus` و`commissionSuspended`. لازم تكون حالة الموافقة approved وحالة العرض PUBLISHED والظهور true. مثال توضيحي موجود في `fixtures/public-teachers.json` للاختبارات فقط.

```powershell
$env:NEXORA_PUBLIC_TEACHERS_FILE = 'seo/public-teachers.json'
npm.cmd run build
Remove-Item Env:NEXORA_PUBLIC_TEACHERS_FILE
```

النسخة لازم تتحدث قبل كل بناء عشان الصفحات تعكس آخر ملفات منشورة. الربط التلقائي بمصدر البيانات مش متضمن حاليًا. متستخدمش بيانات الاختبارات في بناء الإنتاج، ومتضيفش بيانات شخصية غير مخصصة للعرض العام.

نتائج البحث وترتيبها ووقت ظهورها بقرار محرك البحث. بعد النشر المعتمد، راجع الصفحات في Google Search Console وأرسل رابط sitemap.xml.
