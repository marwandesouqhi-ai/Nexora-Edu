'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const GF = require('../googleForms');

test('extractGoogleFormId parses edit/viewform URLs and raw IDs, rejects /d/e/ responder links', () => {
  assert.equal(
    GF.extractGoogleFormId('https://docs.google.com/forms/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit?usp=sharing'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.equal(
    GF.extractGoogleFormId('https://docs.google.com/forms/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/viewform'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.equal(
    GF.extractGoogleFormId('1AbCdEfGhIjKlMnOpQrStUvWxYz'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.throws(
    () => GF.extractGoogleFormId('https://docs.google.com/forms/d/e/1FAIpQLScExample/viewform'),
    (err) => err.code === 'invalid-argument'
  );
  assert.throws(() => GF.extractGoogleFormId('not-a-form'), (err) => err.code === 'invalid-argument');
});

test('parseGoogleFormPayload converts mcq, tf, short_answer, essay and counts skipped items', () => {
  const parsed = GF.parseGoogleFormPayload({
    info: { title: 'امتحان الفصل الأول', description: 'فيزياء' },
    items: [
      {
        title: 'وحدة قياس القوة؟',
        questionItem: {
          question: {
            grading: { pointValue: 2, correctAnswers: { answers: [{ value: 'نيوتن' }] }, generalFeedback: { text: 'F = ma' } },
            choiceQuestion: {
              type: 'RADIO',
              options: [{ value: 'نيوتن' }, { value: 'جول' }, { value: 'وات' }],
            },
          },
        },
      },
      {
        title: 'السرعة كمية متجهة',
        questionItem: {
          question: {
            grading: { pointValue: 1, correctAnswers: { answers: [{ value: 'True' }] } },
            choiceQuestion: {
              type: 'RADIO',
              options: [{ value: 'True' }, { value: 'False' }],
            },
          },
        },
      },
      {
        title: 'اختيار بدون مفتاح إجابة',
        questionItem: {
          question: {
            choiceQuestion: {
              type: 'DROP_DOWN',
              options: [{ value: 'أ' }, { value: 'ب' }],
            },
          },
        },
      },
      {
        title: 'أكمل: عاصمة مصر',
        questionItem: {
          question: {
            grading: { pointValue: 1, correctAnswers: { answers: [{ value: 'القاهرة' }, { value: 'قاهرة' }] } },
            textQuestion: { paragraph: false },
          },
        },
      },
      {
        title: 'اشرح قانون أوم',
        questionItem: {
          question: {
            grading: { pointValue: 5 },
            textQuestion: { paragraph: true },
          },
        },
      },
      {
        title: 'سؤال مربعات اختيار غير مدعوم',
        questionItem: {
          question: {
            choiceQuestion: { type: 'CHECKBOX', options: [{ value: '1' }, { value: '2' }] },
          },
        },
      },
    ],
  });

  assert.equal(parsed.title, 'امتحان الفصل الأول');
  assert.equal(parsed.questions.length, 5);
  assert.equal(parsed.skipped, 1);

  assert.equal(parsed.questions[0].type, 'mcq');
  assert.equal(parsed.questions[0].correctAnswer, 'نيوتن');
  assert.equal(parsed.questions[0].points, 2);
  assert.equal(parsed.questions[0].explanation, 'F = ma');
  assert.equal(parsed.questions[0].errors.length, 0);

  assert.equal(parsed.questions[1].type, 'tf');
  assert.equal(parsed.questions[1].correctAnswer, 'صح');

  assert.equal(parsed.questions[2].type, 'mcq');
  assert.equal(parsed.questions[2].correctAnswer, '');
  assert.equal(parsed.questions[2].errors.length, 1);

  assert.equal(parsed.questions[3].type, 'short_answer');
  assert.equal(parsed.questions[3].correctAnswer, 'القاهرة');
  assert.deepEqual(parsed.questions[3].acceptedAnswers, ['قاهرة']);

  assert.equal(parsed.questions[4].type, 'essay');
  assert.equal(parsed.questions[4].points, 5);
});

test('importGoogleFormQuestions checks teacher auth and maps Google API errors', async () => {
  const fakeDb = (accountMode) => ({
    collection: (col) => ({
      doc: () => ({
        get: async () => (col === 'users' && accountMode ? { exists: true, data: () => ({ accountMode }) } : { exists: false }),
      }),
      where: () => ({ limit: () => ({ get: async () => ({ empty: true }) }) }),
    }),
  });

  await assert.rejects(
    () => GF.importGoogleFormQuestions(fakeDb('STUDENT'), 'u1', { formUrlOrId: '1AbCdEfGhIjKlMnOpQrSt', accessToken: 'tok_'.repeat(10) }, async () => ({ ok: true })),
    (err) => err.code === 'permission-denied'
  );

  const ok = await GF.importGoogleFormQuestions(
    fakeDb('TEACHER'),
    't1',
    { formUrlOrId: 'https://docs.google.com/forms/d/1AbCdEfGhIjKlMnOpQrSt/edit', accessToken: 'tok_'.repeat(10) },
    async () => ({
      ok: true,
      status: 200,
      json: async () => ({ info: { title: 'Quiz' }, items: [] }),
    })
  );
  assert.equal(ok.formId, '1AbCdEfGhIjKlMnOpQrSt');
  assert.equal(ok.title, 'Quiz');

  await assert.rejects(
    () => GF.importGoogleFormQuestions(
      fakeDb('TEACHER'),
      't1',
      { formUrlOrId: '1AbCdEfGhIjKlMnOpQrSt', accessToken: 'tok_'.repeat(10) },
      async () => ({ ok: false, status: 403 })
    ),
    (err) => err.code === 'permission-denied'
  );
});

test('what the question bank cannot take is reported, and the correct option is never cut', () => {
  const q = (title, options, correct, extra = {}, item = {}) => ({
    title,
    ...item,
    questionItem: { ...extra, question: { choiceQuestion: { type: 'RADIO', options: options.map((o) => (typeof o === 'string' ? { value: o } : o)) }, grading: { correctAnswers: { answers: [{ value: correct }] } } } },
  });
  const r = GF.parseGoogleFormPayload({
    items: [
      { title: 'اقرأ القطعة', description: 'نص', textItem: {} },
      { title: 'قسم', pageBreakItem: {} },
      { title: 'خريطة', imageItem: {} },
      q('بصورة', ['أ', 'ب'], 'أ', { image: { contentUri: 'x' } }, { description: 'وصف' }),
      q('ثمانية', ['1', '2', '3', '4', '5', '6', '7', '8'], '8'),
      q('عادي', ['أ', 'ب'], 'ب'),
      q('بغير ذلك', ['أ', 'ب', { isOther: true }], 'أ'),
    ],
  });
  assert.equal(r.notices.length, 2);
  assert.equal(r.questions[0].warnings.length, 2);
  assert.deepEqual(r.questions[1].options, ['1', '2', '3', '4', '5', '8']);
  assert.equal(r.questions[1].correctAnswer, '8');
  assert.equal(r.questions[1].warnings.length, 1);
  assert.deepEqual(r.questions[2].warnings, []);
  assert.equal(r.questions[3].warnings.length, 1);
  assert.deepEqual(GF.parseGoogleFormPayload({ items: [] }).notices, []);
});
