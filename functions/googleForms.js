'use strict';
/**
 * Imports questions from a Google Form (via Google Forms API v1) into the Nexora EDU Question Bank / Exam engine.
 * The teacher supplies a short-lived OAuth access token scoped to `forms.body.readonly`.
 * Access tokens are NEVER logged or stored.
 */

class GoogleFormError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // maps 1:1 to HttpsError codes
  }
}

const TF_TRUE = new Set(['صح', 'صواب', 'true', 'yes', 'صحيح', 't']);
const TF_FALSE = new Set(['خطأ', 'خطا', 'غلط', 'false', 'no', 'f']);

function normalizeLabel(v) {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');
}

/**
 * Extracts the Google Form document ID from an edit URL or raw ID.
 * Responder links (`/forms/d/e/...`) cannot be read via the Forms API and are rejected with a clear Arabic error.
 */
function extractGoogleFormId(raw) {
  const input = String(raw ?? '').trim();
  if (!input) {
    throw new GoogleFormError('invalid-argument', 'أدخل رابط أو معرّف Google Form.');
  }
  if (/\/forms\/d\/e\//i.test(input)) {
    throw new GoogleFormError(
      'invalid-argument',
      'هذا رابط مشاركة للطلاب (/d/e/...). يرجى نسخ رابط التعديل (Edit) من Google Forms الذي يحتوي على /forms/d/<ID>/edit.'
    );
  }
  const urlMatch = input.match(/\/forms\/d\/([A-Za-z0-9_-]{15,128})(?:\/|$|\?|#)/i);
  if (urlMatch) return urlMatch[1];

  if (/^[A-Za-z0-9_-]{15,128}$/.test(input)) return input;

  throw new GoogleFormError(
    'invalid-argument',
    'رابط Google Form غير صالح. انسخ رابط التعديل (https://docs.google.com/forms/d/.../edit).'
  );
}

/**
 * Converts a Google Forms API v1 JSON payload into normalized Nexora EDU question drafts.
 */
function parseGoogleFormPayload(formJson) {
  const title = String(formJson?.info?.title ?? '').trim().slice(0, 120);
  const description = String(formJson?.info?.description ?? '').trim().slice(0, 500);
  const items = Array.isArray(formJson?.items) ? formJson.items : [];

  const questions = [];
  let skipped = 0;

  for (const item of items) {
    const qItem = item?.questionItem;
    const q = qItem?.question;
    if (!q) {
      // Section header / page break / image / video / questionGroupItem (matrix)
      if (item?.questionGroupItem) skipped += 1;
      continue;
    }

    const prompt = String(item?.title ?? '').trim().slice(0, 2000);
    if (!prompt) {
      skipped += 1;
      continue;
    }

    const grading = q.grading || {};
    const points = Math.max(1, Math.min(100, Number(grading.pointValue) || 1));
    const answerValues = (Array.isArray(grading.correctAnswers?.answers) ? grading.correctAnswers.answers : [])
      .map((a) => String(a?.value ?? '').trim())
      .filter(Boolean);
    const explanation = String(grading.generalFeedback?.text ?? grading.whenWrong?.text ?? '').trim().slice(0, 1000) || null;

    if (q.choiceQuestion) {
      const cType = String(q.choiceQuestion.type || '').toUpperCase();
      if (cType !== 'RADIO' && cType !== 'DROP_DOWN') {
        skipped += 1;
        continue;
      }
      const options = Array.from(
        new Set(
          (Array.isArray(q.choiceQuestion.options) ? q.choiceQuestion.options : [])
            .map((o) => String(o?.value ?? '').trim())
            .filter(Boolean)
        )
      ).slice(0, 6);

      if (options.length < 2) {
        skipped += 1;
        continue;
      }

      // Detect True / False
      const n0 = normalizeLabel(options[0]);
      const n1 = normalizeLabel(options[1]);
      const isTf =
        options.length === 2 &&
        ((TF_TRUE.has(n0) && TF_FALSE.has(n1)) || (TF_FALSE.has(n0) && TF_TRUE.has(n1)));

      if (isTf) {
        let correctAnswer = '';
        if (answerValues[0]) {
          const na = normalizeLabel(answerValues[0]);
          if (TF_TRUE.has(na)) correctAnswer = 'صح';
          else if (TF_FALSE.has(na)) correctAnswer = 'خطأ';
        }
        const errors = correctAnswer ? [] : ['اختر الإجابة الصحيحة (صح / خطأ)'];
        questions.push({
          type: 'tf',
          prompt,
          options: null,
          correctAnswer,
          acceptedAnswers: null,
          explanation,
          points,
          errors,
        });
      } else {
        const matched = answerValues.find((v) => options.includes(v)) || '';
        const errors = matched ? [] : ['اختر الإجابة الصحيحة'];
        questions.push({
          type: 'mcq',
          prompt,
          options,
          correctAnswer: matched,
          acceptedAnswers: null,
          explanation,
          points,
          errors,
        });
      }
      continue;
    }

    if (q.textQuestion) {
      if (q.textQuestion.paragraph === true) {
        questions.push({
          type: 'essay',
          prompt,
          options: null,
          correctAnswer: answerValues[0] || '',
          acceptedAnswers: null,
          explanation,
          points,
          errors: [],
        });
      } else {
        const primary = answerValues[0] || '';
        const accepted = answerValues.slice(1, 20);
        questions.push({
          type: 'short_answer',
          prompt,
          options: null,
          correctAnswer: primary,
          acceptedAnswers: accepted.length ? accepted : null,
          explanation,
          points,
          errors: primary ? [] : ['أضف الإجابة النموذجية (أو احذف السؤال)'],
        });
      }
      continue;
    }

    skipped += 1;
  }

  return { title, description, questions, skipped };
}

async function assertAuthorizedStaff(db, uid) {
  if (!uid) throw new GoogleFormError('unauthenticated', 'سجّل الدخول أولاً.');
  const userSnap = await db.collection('users').doc(uid).get();
  if (userSnap.exists && userSnap.data()?.accountMode === 'TEACHER') return true;
  const staffSnap = await db.collection('staff_access').doc(uid).get();
  if (staffSnap.exists && staffSnap.data()?.active === true) return true;
  const wsSnap = await db.collection('teacher_workspaces').where('ownerUid', '==', uid).limit(1).get();
  if (!wsSnap.empty) return true;
  throw new GoogleFormError('permission-denied', 'هذه الميزة متاحة لحسابات المعلمين والمساعدين النشطين فقط.');
}

async function importGoogleFormQuestions(db, uid, data = {}, fetchImpl = globalThis.fetch) {
  await assertAuthorizedStaff(db, uid);
  const formId = extractGoogleFormId(data.formUrlOrId);
  const accessToken = String(data.accessToken ?? '').trim();
  if (!accessToken || accessToken.length < 20) {
    throw new GoogleFormError('unauthenticated', 'انتهت جلسة ربط Google. أعد ربط حسابك للمتابعة.');
  }

  let res;
  try {
    res = await fetchImpl(`https://forms.googleapis.com/v1/forms/${encodeURIComponent(formId)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });
  } catch {
    throw new GoogleFormError('unavailable', 'تعذر الاتصال بخدمة Google Forms حالياً.');
  }

  if (res.status === 401) {
    throw new GoogleFormError('unauthenticated', 'انتهت صلاحية إذن Google. اضغط «ربط حساب Google وسحب الأسئلة» مرة أخرى.');
  }
  if (res.status === 403) {
    throw new GoogleFormError(
      'permission-denied',
      'لا يملك حساب Google هذا صلاحية قراءة النموذج، أو أن Google Forms API غير مفعّلة في المشروع.'
    );
  }
  if (res.status === 404) {
    throw new GoogleFormError('not-found', 'النموذج غير موجود. تأكد من صحة رابط التعديل.');
  }
  if (!res.ok) {
    throw new GoogleFormError('internal', 'تعذر قراءة النموذج من Google Forms.');
  }

  const formJson = await res.json();
  const parsed = parseGoogleFormPayload(formJson);
  return { formId, ...parsed };
}

/**
 * Lists the teacher's recent Google Forms using Drive API metadata-only read scope.
 * Requires `https://www.googleapis.com/auth/drive.metadata.readonly`.
 * Access tokens are NEVER logged or stored.
 */
async function listGoogleForms(db, uid, data = {}, fetchImpl = globalThis.fetch) {
  await assertAuthorizedStaff(db, uid);
  const accessToken = String(data.accessToken ?? '').trim();
  if (!accessToken || accessToken.length < 20) {
    throw new GoogleFormError('unauthenticated', 'انتهت جلسة ربط Google. أعد ربط حسابك للمتابعة.');
  }

  const q = "mimeType='application/vnd.google-apps.form' and trashed=false";
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime%20desc&pageSize=30&fields=files(id,name,modifiedTime)`;
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });
  } catch {
    throw new GoogleFormError('unavailable', 'تعذر الاتصال بخدمة Google Drive حالياً.');
  }

  if (res.status === 401) {
    throw new GoogleFormError('unauthenticated', 'انتهت صلاحية إذن Google. اضغط «عرض نماذجي بحساب Google» مرة أخرى.');
  }
  if (res.status === 403) {
    throw new GoogleFormError(
      'permission-denied',
      'تعذر قراءة قائمة النماذج. تأكد من تفعيل Google Drive API في Google Cloud Console ومنح إذن القراءة.'
    );
  }
  if (!res.ok) {
    throw new GoogleFormError('internal', 'تعذر جلب قائمة النماذج من Google.');
  }

  const json = await res.json();
  const files = Array.isArray(json?.files) ? json.files : [];
  return {
    forms: files
      .filter((f) => f && typeof f.id === 'string' && f.id.length > 0)
      .map((f) => ({
        id: f.id,
        name: String(f.name || 'نموذج بدون عنوان').slice(0, 120),
        modifiedTime: typeof f.modifiedTime === 'string' ? f.modifiedTime : null,
      })),
  };
}

module.exports = {
  GoogleFormError,
  extractGoogleFormId,
  parseGoogleFormPayload,
  importGoogleFormQuestions,
  listGoogleForms,
};
