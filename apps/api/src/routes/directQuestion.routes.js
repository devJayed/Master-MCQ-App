const { Router } = require('express');
const { isObjectIdOrHexString } = require('mongoose');
const multer = require('multer');
const { protect, allow } = require('../middleware/auth');
const DirectQuestionPaper = require('../models/DirectQuestionPaper');
const { parseImportImageMap } = require('../services/questionImage.service');
const {
  boardYearTag,
  normalizeBoard,
  readBoardYearTag,
} = require('../services/directQuestionImport.service');
const {
  buildDirectQuestionWorkbook,
  readDirectQuestionWorkbook,
} = require('../services/directQuestionWorkbook.service');

const router = Router();
const allowReaders = allow('student', 'teacher', 'moderator');
const allowImporters = allow('teacher', 'moderator');
const duplicateMessage = 'A paper for this year and board already exists.';
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 1 },
  fileFilter: (_, file, callback) => {
    if (!/\.(xlsx|xls)$/i.test(file.originalname || '')) {
      return callback(new Error('Only .xlsx and .xls files are accepted.'));
    }
    callback(null, true);
  },
}).single('file');

function receiveWorkbook(req, res, next) {
  upload(req, res, (error) => {
    if (error?.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ message: 'The Excel workbook must be 10 MB or smaller.' });
    }
    if (error) return res.status(400).json({ message: error.message });
    if (!req.file) return res.status(400).json({ message: 'Upload an Excel workbook first.' });
    next();
  });
}

function parseWorkbook(req, res, next) {
  try {
    const imageMap = parseImportImageMap(req.body?.imageMap);
    req.directPaper = readDirectQuestionWorkbook(req.file.buffer, imageMap);
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
  next();
}

function publishedQuestions(paper) {
  if (!Array.isArray(paper.questions)) return [];
  return paper.questions.filter(
    (question) => question && (question.status === undefined || question.status === 'published')
  );
}

function withVisibleQuestions(paper, questions) {
  const visibleStimuli = new Set(questions.map(({ stimulusId }) => stimulusId));
  return {
    ...paper,
    questions: questions.map((question) => ({
      ...question,
      status: 'published',
      tags: [...new Set([boardYearTag(paper.board, paper.year), ...(question.tags || [])])],
    })),
    stimuli: paper.stimuli.filter(({ id }) => visibleStimuli.has(id)),
  };
}

router.get('/import/template', protect, allowImporters, (req, res, next) => {
  try {
    const buffer = buildDirectQuestionWorkbook();
    res.attachment('direct-board-question-import-template.xlsx');
    res.send(buffer);
  } catch (error) {
    next(error);
  }
});

router.get('/', protect, allowReaders, async (req, res, next) => {
  try {
    const papers = await DirectQuestionPaper.find()
      .select('year board questions.status questions.tags')
      .sort({ year: -1, board: 1 })
      .lean();
    const filters = new Map();
    const visiblePapers = [];
    function addFilter(year, board) {
      filters.set(year + ':' + board, { year, board });
    }
    for (const paper of papers) {
      const { _id, year, board } = paper;
      const visible = publishedQuestions(paper);
      if (!visible.length) continue;
      visiblePapers.push({ _id, year, board });
      addFilter(year, board);
      for (const question of visible) {
        for (const tag of Array.isArray(question.tags) ? question.tags : []) {
          const target = readBoardYearTag(tag);
          if (target && tag !== boardYearTag(board, year)) addFilter(target.year, target.board);
        }
      }
    }
    res.json({
      papers: visiblePapers,
      filters: [...filters.values()].sort(
        (first, second) => second.year - first.year || first.board.localeCompare(second.board)
      ),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/filter', protect, allowReaders, async (req, res, next) => {
  const yearInput = req.query.year;
  const board = normalizeBoard(req.query.board);
  if (typeof yearInput !== 'string' || !/^[1-9]\d{3}$/.test(yearInput) || !board) {
    return res.status(400).json({ message: 'Provide a valid year and education board.' });
  }
  const year = Number(yearInput);
  const tag = boardYearTag(board, year);
  const crossReferenceYear = year >= 2000 && year <= 2099;
  const source = { year, board };
  const query = crossReferenceYear ? { $or: [source, { 'questions.tags': tag }] } : source;
  try {
    const candidates = await DirectQuestionPaper.find(query)
      .select('year board stimuli questions')
      .sort({ year: -1, board: 1 })
      .lean();
    const matches = [];
    for (const paper of candidates) {
      const isSource = paper.year === year && paper.board === board;
      const questions = publishedQuestions(paper).filter(
        (item) =>
          isSource ||
          (crossReferenceYear &&
            tag !== boardYearTag(paper.board, paper.year) &&
            item.tags?.includes(tag))
      );
      if (!questions.length) continue;
      const visible = withVisibleQuestions(paper, questions);
      if (isSource) matches.unshift(visible);
      else matches.push(visible);
    }
    res.json({ papers: matches });
  } catch (error) {
    next(error);
  }
});

router.get('/:id', protect, allowReaders, async (req, res, next) => {
  try {
    if (!isObjectIdOrHexString(req.params.id)) {
      return res.status(404).json({ message: 'Board paper not found.' });
    }
    const paper = await DirectQuestionPaper.findById(req.params.id)
      .select('year board stimuli questions')
      .lean();
    if (!paper) return res.status(404).json({ message: 'Board paper not found.' });
    const questions = publishedQuestions(paper);
    if (!questions.length) return res.status(404).json({ message: 'Board paper not found.' });
    res.json({ paper: withVisibleQuestions(paper, questions) });
  } catch (error) {
    next(error);
  }
});

router.post(
  '/import/validate',
  protect,
  allowImporters,
  receiveWorkbook,
  parseWorkbook,
  async (req, res, next) => {
    const paper = req.directPaper;
    try {
      if (await DirectQuestionPaper.exists({ year: paper.year, board: paper.board })) {
        return res.status(409).json({ message: duplicateMessage });
      }
      return res.json({ paper });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/import',
  protect,
  allowImporters,
  receiveWorkbook,
  parseWorkbook,
  async (req, res, next) => {
    const paper = req.directPaper;
    try {
      // Wait for the unique index before allowing concurrent imports.
      await DirectQuestionPaper.init();
      const saved = await DirectQuestionPaper.create({ ...paper, createdBy: req.user._id });
      res.status(201).json({ paper: { _id: saved._id, ...paper } });
    } catch (error) {
      if (error.code === 11000) return res.status(409).json({ message: duplicateMessage });
      next(error);
    }
  }
);

module.exports = router;
