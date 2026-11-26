const router = require('express').Router();
const { isObjectIdOrHexString, Types } = require('mongoose');
const { protect, allow } = require('../middleware/auth');
const { MCQ_TYPE_FILTER } = require('../constants/questionTypes');
const Chapter = require('../models/Chapter');
const Topic = require('../models/Topic');
const Subtopic = require('../models/Subtopic');
const Question = require('../models/Question');
const PracticeSession = require('../models/PracticeSession');
const PracticeBookmark = require('../models/PracticeBookmark');

const optionKeys = ['A', 'B', 'C', 'D'];
const eligible = {
  status: 'published',
  isDeleted: false,
  correctAnswer: { $in: optionKeys },
  'options.key': { $all: optionKeys },
  'options.4': { $exists: false },
  ...MCQ_TYPE_FILTER,
};
const promptFields = { _id: 1, question: 1, questionContent: 1 };
const displayFields = {
  ...promptFields,
  stimulus: 1,
  options: 1,
  optionContent: 1,
  updatedAt: 1,
};
const emptyState = {
  id: null,
  position: 0,
  total: 0,
  question: null,
  feedback: null,
  bookmarked: false,
  summary: null,
};

const validId = (id) => typeof id === 'string' && isObjectIdOrHexString(id);
const sameId = (stored, input) => String(stored) === input.toLowerCase();
const error = (res, status, message) => res.status(status).json({ message });

router.use(
  (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  },
  protect,
  allow('student')
);

const handler = (operation) => async (req, res, next) => {
  try {
    await operation(req, res);
  } catch (err) {
    next(err);
  }
};

const sessionScope = (session) => ({ _id: session._id, studentId: session.studentId });
const currentQuestion = (session, fields) =>
  Question.findOne({
    ...eligible,
    _id: session.questionIds[session.position],
    subtopicId: session.subtopicId,
  })
    .select(fields)
    .lean();

const summarize = ({ results }) => {
  const summary = { correct: 0, incorrect: 0, skipped: 0 };
  for (const result of results) summary[result.status]++;
  const attempted = summary.correct + summary.incorrect;
  return { ...summary, accuracy: attempted ? Math.round((100 * summary.correct) / attempted) : 0 };
};

async function advance(session, missingResult) {
  const position = session.position + 1;
  const update = { $set: { position, active: position < session.questionIds.length } };
  if (missingResult) update.$push = { results: missingResult };
  return (
    (await PracticeSession.findOneAndUpdate(
      {
        ...sessionScope(session),
        position: session.position,
        active: true,
        [`results.${session.position}`]: { $exists: !missingResult },
      },
      update,
      { new: true }
    ).lean()) || (await PracticeSession.findOne(sessionScope(session)).lean())
  );
}

async function stateFor(session) {
  while (session.active) {
    const saved = session.results[session.position];
    const question = await currentQuestion(session, {
      ...displayFields,
      ...(saved && { explanation: 1, explanationContent: 1 }),
    });
    // Preserve scores for previously graded questions that were edited or removed.
    if (
      !question ||
      (saved && saved.questionUpdatedAt?.getTime() !== question.updatedAt?.getTime())
    ) {
      session = await advance(
        session,
        saved ? undefined : { questionId: session.questionIds[session.position], status: 'skipped' }
      );
      continue;
    }

    const { _id, question: prompt, questionContent, stimulus, options, optionContent } = question;
    return {
      ...emptyState,
      id: session._id,
      position: session.position,
      total: session.questionIds.length,
      question: {
        _id,
        question: prompt,
        questionContent,
        stimulus,
        options: options.map(({ key, text }) => ({ key, text })),
        optionContent: optionContent?.map(({ key, content }) => ({ key, content })),
        version: question.updatedAt?.toISOString() ?? null,
      },
      feedback: saved
        ? {
            selectedAnswer: saved.selectedAnswer,
            correctAnswer: saved.correctAnswer,
            status: saved.status,
            explanation: question.explanation,
            explanationContent: question.explanationContent,
          }
        : null,
      bookmarked: Boolean(
        await PracticeBookmark.exists({ studentId: session.studentId, questionId: _id })
      ),
    };
  }

  return {
    ...emptyState,
    id: session._id,
    position: session.position,
    total: session.questionIds.length,
    summary: summarize(session),
  };
}

const sendState = async (res, session) => res.json({ data: await stateFor(session) });

router.post(
  '/sessions',
  handler(async (req, res) => {
    const { subtopicId, restart, retrySessionId } = req.body || {};
    if (
      !validId(subtopicId) ||
      (restart !== undefined && typeof restart !== 'boolean') ||
      (retrySessionId !== undefined && !validId(retrySessionId)) ||
      (restart && retrySessionId)
    ) {
      return error(res, 400, 'Choose a valid practice subtopic and start option.');
    }
    const studentId = req.user._id;
    const scope = { studentId, subtopicId };
    let retry;
    if (retrySessionId) {
      retry = await PracticeSession.findOne({
        ...scope,
        _id: retrySessionId,
        active: false,
      }).lean();
      if (!retry) return error(res, 404, 'Completed practice session not found.');
    }
    const activeScope = { ...scope, active: true };
    const active = await PracticeSession.findOne(activeScope).lean();
    if (active) return sendState(res, active);
    if (!restart && !retry) {
      const completed = await PracticeSession.findOne({ ...scope, active: false })
        .sort({ updatedAt: -1, _id: -1 })
        .lean();
      if (completed) return sendState(res, completed);
    }

    const subtopic = await Subtopic.findOne({ _id: subtopicId, isActive: true })
      .select('chapterId topicId')
      .lean();
    if (!subtopic) return error(res, 404, 'Practice subtopic not found.');
    const { chapterId, topicId } = subtopic;
    const [chapter, topic] = await Promise.all([
      Chapter.exists({ _id: chapterId, isActive: true }),
      Topic.exists({ _id: topicId, chapterId, isActive: true }),
    ]);
    if (!chapter || !topic) return error(res, 404, 'Practice subtopic not found.');

    const retryIds = retry?.results
      .filter((result) => result.status === 'incorrect')
      .map((result) => result.questionId);
    const questions = await Question.find({
      ...eligible,
      subtopicId,
      chapterId,
      topicId,
      ...(retryIds && { _id: { $in: retryIds } }),
    })
      .select('_id')
      .sort({ _id: 1 })
      .lean();
    if (!questions.length) return res.json({ data: emptyState });

    let session;
    try {
      // Mongoose caches init(), which waits for the uniqueness index on a fresh database.
      await PracticeSession.init();
      session = await PracticeSession.create({
        ...scope,
        questionIds: questions.map(({ _id }) => _id),
      });
    } catch (err) {
      if (err.code !== 11000) throw err;
      session = await PracticeSession.findOne(scope).sort({ active: -1, updatedAt: -1 }).lean();
      if (!session) throw err;
    }
    return sendState(res, session);
  })
);

const withSession = (operation, requireQuestion = true) =>
  handler(async (req, res) => {
    const { id } = req.params;
    const questionId = req.body?.questionId;
    if (!validId(id) || (requireQuestion && !validId(questionId))) {
      return error(res, 400, 'Invalid practice session or question.');
    }
    const session = await PracticeSession.findOne({ _id: id, studentId: req.user._id }).lean();
    if (!session) return error(res, 404, 'Practice session not found.');
    if (requireQuestion && !sameId(session.questionIds[session.position], questionId)) {
      // Retrying a request already applied in another tab returns the authoritative state.
      if (session.results.some((result) => sameId(result.questionId, questionId))) {
        return sendState(res, session);
      }
      return error(res, 409, 'This question is not current in your practice session.');
    }
    return operation(req, res, session);
  });

router.get(
  '/sessions/:id',
  withSession((req, res, session) => sendState(res, session), false)
);

router.post(
  '/sessions/:id/answer',
  withSession(async (req, res, session) => {
    const { selectedAnswer, questionVersion } = req.body;
    if (selectedAnswer !== null && !optionKeys.includes(selectedAnswer)) {
      return error(res, 400, 'Choose A, B, C, D, or skip the question.');
    }
    if (questionVersion != null && typeof questionVersion !== 'string') {
      return error(res, 400, 'Invalid practice question version.');
    }
    if (session.results[session.position]) return sendState(res, session);

    const question = await currentQuestion(session, 'correctAnswer updatedAt');
    if (
      !question ||
      (questionVersion !== undefined &&
        questionVersion !== (question.updatedAt?.toISOString() ?? null))
    ) {
      return sendState(res, session);
    }
    const { correctAnswer } = question;
    const status =
      selectedAnswer === null
        ? 'skipped'
        : selectedAnswer === correctAnswer
          ? 'correct'
          : 'incorrect';
    const saved = await PracticeSession.findOneAndUpdate(
      {
        ...sessionScope(session),
        active: true,
        position: session.position,
        [`results.${session.position}`]: { $exists: false },
      },
      {
        $push: {
          results: {
            questionId: question._id,
            selectedAnswer,
            correctAnswer,
            status,
            questionUpdatedAt: question.updatedAt,
          },
        },
      },
      { new: true }
    ).lean();
    return sendState(res, saved || (await PracticeSession.findOne(sessionScope(session)).lean()));
  })
);

router.post(
  '/sessions/:id/next',
  withSession(async (req, res, session) => {
    if (!session.results[session.position]) {
      return error(res, 409, 'Answer or skip the current question before continuing.');
    }
    return sendState(res, await advance(session));
  })
);

router.get(
  '/bookmarks',
  handler(async (req, res) => {
    const { subtopicId, page = '1' } = req.query;
    const pageSize = 20;
    if (
      !validId(subtopicId) ||
      typeof page !== 'string' ||
      !/^[1-9]\d*$/.test(page) ||
      !Number.isSafeInteger(Number(page) * pageSize)
    ) {
      return error(res, 400, 'Invalid bookmark subtopic or page.');
    }
    const currentPage = Number(page);
    const rows = await Question.aggregate([
      { $match: { ...eligible, subtopicId: new Types.ObjectId(subtopicId) } },
      { $sort: { _id: 1 } },
      {
        $lookup: {
          from: PracticeBookmark.collection.name,
          localField: '_id',
          foreignField: 'questionId',
          pipeline: [{ $match: { studentId: req.user._id } }, { $project: { _id: 1 } }],
          as: 'bookmarks',
        },
      },
      { $match: { 'bookmarks.0': { $exists: true } } },
      { $skip: (currentPage - 1) * pageSize },
      { $limit: pageSize + 1 },
      { $project: promptFields },
    ]);
    return res.json({
      data: rows.slice(0, pageSize),
      pagination: { page: currentPage, hasMore: rows.length > pageSize },
    });
  })
);

router.put(
  '/bookmarks/:questionId',
  handler(async (req, res) => {
    const { questionId } = req.params;
    const bookmarked = req.body?.bookmarked;
    if (!validId(questionId) || typeof bookmarked !== 'boolean') {
      return error(res, 400, 'Invalid bookmark request.');
    }
    const scope = { studentId: req.user._id, questionId };
    if (bookmarked) {
      const question = await Question.exists({ ...eligible, _id: questionId });
      if (!question) return error(res, 404, 'Practice question not found.');
      try {
        await PracticeBookmark.init();
        await PracticeBookmark.updateOne(scope, { $setOnInsert: scope }, { upsert: true });
      } catch (err) {
        if (err.code !== 11000) throw err;
      }
    } else {
      await PracticeBookmark.deleteOne(scope);
    }
    return res.json({ data: { bookmarked } });
  })
);

module.exports = router;
