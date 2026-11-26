const test = require('node:test');
const assert = require('node:assert/strict');
const Question = require('../models/Question');
const PracticeSession = require('../models/PracticeSession');
const PracticeBookmark = require('../models/PracticeBookmark');
const Subtopic = require('../models/Subtopic');
const Chapter = require('../models/Chapter');
const Topic = require('../models/Topic');
const router = require('./practice.routes');

const id = '100000000000000000000000';
const studentId = '200000000000000000000000';
const anotherStudentId = '300000000000000000000000';
const subtopicId = '400000000000000000000000';
const questionId = '500000000000000000000000';
const nextQuestionId = '600000000000000000000000';
const updatedAt = new Date('2026-01-01T00:00:00Z');

function fixture() {
  return {
    _id: id,
    studentId,
    subtopicId,
    questionIds: [questionId, nextQuestionId],
    position: 0,
    active: true,
    results: [],
  };
}

const cursor = (value) => ({
  sort() {
    return this;
  },
  select() {
    return this;
  },
  async lean() {
    return structuredClone(value);
  },
});

async function call(method, routePath, input = {}) {
  const { route } = router.stack.find(
    (layer) => layer.route?.path === routePath && layer.route.methods[method]
  );
  let status = 200;
  let body;
  await route.stack[0].handle(
    { user: { _id: studentId }, params: { id }, query: {}, ...input },
    {
      status(value) {
        status = value;
        return this;
      },
      json(value) {
        body = value;
      },
    },
    (err) => {
      throw err;
    }
  );
  return { status, ...body };
}

function sessionStore(t, session = fixture()) {
  const projections = [];
  const persisted = structuredClone(session);
  const matchesOwner = (scope) =>
    scope._id === persisted._id && scope.studentId === persisted.studentId;
  t.mock.method(PracticeSession, 'findOne', (scope) =>
    cursor(matchesOwner(scope) ? persisted : null)
  );
  t.mock.method(PracticeSession, 'findOneAndUpdate', (scope, update) => {
    assert.equal(scope.studentId, studentId);
    const resultExists = scope[`results.${scope.position}`].$exists;
    if (
      !matchesOwner(scope) ||
      !persisted.active ||
      scope.position !== persisted.position ||
      resultExists !== Boolean(persisted.results[scope.position])
    ) {
      return cursor(null);
    }
    if (update.$push) persisted.results.push(update.$push.results);
    Object.assign(persisted, update.$set);
    return cursor(persisted);
  });
  t.mock.method(Question, 'findOne', (scope) => {
    assert.equal(scope.subtopicId, subtopicId);
    assert.equal(scope.status, 'published');
    assert.equal(scope.isDeleted, false);
    const question = {
      _id: scope._id,
      question: { bn: 'প্রশ্ন', en: 'Question' },
      options: ['A', 'B', 'C', 'D'].map((key) => ({ key, text: { bn: key, en: key } })),
      correctAnswer: 'B',
      explanation: { bn: 'ব্যাখ্যা', en: 'Explanation' },
      updatedAt,
      createdBy: anotherStudentId,
    };
    // Return the full fixture so the response allowlist is exercised independently of projection.
    return {
      select(fields) {
        projections.push(fields);
        return cursor(question);
      },
    };
  });
  t.mock.method(PracticeBookmark, 'exists', async (scope) => {
    assert.equal(scope.studentId, studentId);
    return null;
  });
  return { persisted, projections };
}

test('practice reveals feedback only after an answer and locks the first concurrent submission', async (t) => {
  const { persisted, projections } = sessionStore(t);
  const { data: first } = await call('get', '/sessions/:id');
  assert.equal(first.question._id, questionId);
  assert.equal(first.question.version, updatedAt.toISOString());
  assert.equal(first.feedback, null);
  assert.equal(first.question.correctAnswer, undefined);
  assert.equal(first.question.explanation, undefined);
  assert.equal(first.question.createdBy, undefined);
  assert.equal(projections[0].correctAnswer, undefined);
  assert.equal(projections[0].explanation, undefined);
  assert.equal((await call('post', '/sessions/:id/next', { body: { questionId } })).status, 409);

  const invalid = await call('post', '/sessions/:id/answer', {
    body: { questionId, selectedAnswer: { $ne: null } },
  });
  assert.equal(invalid.status, 400);
  const stale = await call('post', '/sessions/:id/answer', {
    body: { questionId, questionVersion: null, selectedAnswer: 'A' },
  });
  assert.equal(stale.data.feedback, null);

  const submit = (selectedAnswer) =>
    call('post', '/sessions/:id/answer', { body: { questionId, selectedAnswer } });
  const [firstAnswer, duplicate] = await Promise.all([submit('A'), submit('B')]);
  assert.deepEqual(duplicate.data.feedback, firstAnswer.data.feedback);
  assert.equal(firstAnswer.data.feedback.selectedAnswer, 'A');
  assert.equal(firstAnswer.data.feedback.correctAnswer, 'B');
  assert.equal(firstAnswer.data.feedback.status, 'incorrect');
  assert.equal(firstAnswer.data.feedback.explanation.en, 'Explanation');
  assert.equal(persisted.results.length, 1);

  const next = await call('post', '/sessions/:id/next', { body: { questionId } });
  assert.equal(next.data.position, 1);
  assert.equal(next.data.question._id, nextQuestionId);
  assert.equal(next.data.feedback, null);
  assert.deepEqual(await call('post', '/sessions/:id/next', { body: { questionId } }), next);
  const skip = await call('post', '/sessions/:id/answer', {
    body: { questionId: nextQuestionId, selectedAnswer: null },
  });
  assert.equal(skip.data.feedback.status, 'skipped');
  const final = await call('post', '/sessions/:id/next', { body: { questionId: nextQuestionId } });
  assert.deepEqual(final.data.summary, { correct: 0, incorrect: 1, skipped: 1, accuracy: 0 });
  assert.equal(final.data.question, null);
  assert.equal(persisted.active, false);
});

test('practice denies other students and rejects questions ahead of the active position', async (t) => {
  sessionStore(t);
  const foreign = await call('get', '/sessions/:id', { user: { _id: anotherStudentId } });
  assert.equal(foreign.status, 404);
  const future = await call('post', '/sessions/:id/answer', {
    body: { questionId: nextQuestionId, selectedAnswer: 'B' },
  });
  assert.equal(future.status, 409);
});

test('a removed question is counted as skipped and accuracy excludes skips', async (t) => {
  const { persisted } = sessionStore(t, {
    ...fixture(),
    position: 1,
    results: [{ status: 'correct', questionId }],
  });
  Question.findOne.mock.mockImplementation(() => cursor(null));
  const { data } = await call('get', '/sessions/:id');
  assert.deepEqual(data.summary, { correct: 1, incorrect: 0, skipped: 1, accuracy: 100 });
  assert.equal(persisted.position, 2);
});

test('retry creates a session from only owned incorrect questions still in the active hierarchy', async (t) => {
  const retry = {
    ...fixture(),
    active: false,
    results: [
      { status: 'incorrect', questionId },
      { status: 'skipped', questionId: nextQuestionId },
    ],
  };
  const { projections } = sessionStore(t);
  PracticeSession.findOne.mock.mockImplementation((scope) => {
    assert.equal(scope.studentId, studentId);
    assert.equal(scope.subtopicId, subtopicId);
    return cursor(scope._id === id && scope.active === false ? retry : null);
  });
  t.mock.method(Subtopic, 'findOne', () => cursor({ chapterId: 'ch', topicId: 'top' }));
  t.mock.method(Chapter, 'exists', async () => true);
  t.mock.method(Topic, 'exists', async () => true);
  t.mock.method(Question, 'find', (filter) => {
    assert.deepEqual(filter._id, { $in: [questionId] });
    assert.equal(filter.chapterId, 'ch');
    assert.equal(filter.topicId, 'top');
    return cursor([{ _id: questionId }]);
  });
  t.mock.method(PracticeSession, 'create', async (created) => {
    assert.deepEqual(created.questionIds, [questionId]);
    return { ...fixture(), ...created };
  });
  t.mock.method(PracticeSession, 'init', async () => {});
  const { data } = await call('post', '/sessions', { body: { subtopicId, retrySessionId: id } });
  assert.equal(data.total, 1);
  assert.equal(data.feedback, null);
  assert.equal(projections[0].explanation, undefined);
});

test('bookmarks are owned, idempotently saved and removable, and list only safe prompt fields', async (t) => {
  t.mock.method(Question, 'exists', async ({ _id }) => _id === questionId);
  t.mock.method(PracticeBookmark, 'init', async () => {});
  const scope = { studentId, questionId };
  t.mock.method(PracticeBookmark, 'updateOne', async (filter, update, options) => {
    assert.deepEqual(filter, scope);
    assert.deepEqual(update, { $setOnInsert: scope });
    assert.deepEqual(options, { upsert: true });
  });
  t.mock.method(PracticeBookmark, 'deleteOne', async (filter) => assert.deepEqual(filter, scope));
  t.mock.method(Question, 'aggregate', async (pipeline) => {
    assert.deepEqual(pipeline[2].$lookup.pipeline[0], { $match: { studentId } });
    assert.deepEqual(pipeline.at(-1), {
      $project: { _id: 1, question: 1, questionContent: 1 },
    });
    return [{ _id: questionId, question: { en: 'Question' } }];
  });
  const params = { questionId };
  assert.equal(
    (await call('put', '/bookmarks/:questionId', { params, body: { bookmarked: true } })).data
      .bookmarked,
    true
  );
  const listed = await call('get', '/bookmarks', { query: { subtopicId } });
  assert.equal(listed.data[0]._id, questionId);
  assert.deepEqual(listed.pagination, { page: 1, hasMore: false });
  assert.equal(
    (await call('put', '/bookmarks/:questionId', { params, body: { bookmarked: false } })).data
      .bookmarked,
    false
  );
});
