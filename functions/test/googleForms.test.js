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

test('listGoogleForms enforces auth, returns recent forms, and maps 403 errors', async () => {
  const fakeDb = (accountMode) => ({
    collection: (col) => ({
      doc: () => ({
        get: async () => (col === 'users' && accountMode ? { exists: true, data: () => ({ accountMode }) } : { exists: false }),
      }),
      where: () => ({ limit: () => ({ get: async () => ({ empty: true }) }) }),
    }),
  });

  await assert.rejects(
    () => GF.listGoogleForms(fakeDb('STUDENT'), 's1', { accessToken: 'tok_'.repeat(10) }, async () => ({ ok: true })),
    (err) => err.code === 'permission-denied'
  );

  const ok = await GF.listGoogleForms(
    fakeDb('TEACHER'),
    't1',
    { accessToken: 'tok_'.repeat(10) },
    async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        files: [
          { id: 'form_123456789012345', name: 'امتحان الفيزياء', modifiedTime: '2026-12-20T10:00:00Z' },
        ],
      }),
    })
  );
  assert.equal(ok.forms.length, 1);
  assert.equal(ok.forms[0].id, 'form_123456789012345');
  assert.equal(ok.forms[0].name, 'امتحان الفيزياء');

  await assert.rejects(
    () => GF.listGoogleForms(fakeDb('TEACHER'), 't1', { accessToken: 'tok_'.repeat(10) }, async () => ({ ok: false, status: 403 })),
    (err) => err.code === 'permission-denied'
  );
});
