const { Router } = require('express');
const { Types, isObjectIdOrHexString } = require('mongoose');
const multer = require('multer');
const { protect, allow } = require('../middleware/auth');
const rateLimit = require('../middleware/authRateLimit');
const { isValidImage } = require('../middleware/imageUpload');
const DirectQuestionPaper = require('../models/DirectQuestionPaper');
const WrittenQuestionPaper = require('../models/WrittenQuestionPaper');
const { removeImage } = require('../services/cloudinaryImage.service');
const { parseImportImageMap, uploadQuestionImage } = require('../services/questionImage.service');
const { analyzeWrittenPaper } = require('../services/writtenPaperAnalysis.service');
const { sanitizeWrittenPaperHtml } = require('../services/writtenPaperHtml.service');
const { buildWrittenQuestionWorkbook } = require('../services/writtenQuestionWorkbook.service');
const {
  parseWrittenQuestionWorkbook,
} = require('../services/isolatedWrittenQuestionWorkbook.service');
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
const writtenNotFound = 'Written question paper not found.';
const maxPhotoBytes = 4 * 1024 * 1024;
const maxPhotos = WrittenQuestionPaper.MAX_PAGES;
const maxTranscriptBytes = WrittenQuestionPaper.MAX_TRANSCRIPT_BYTES;
const transcriptSizeMessage = 'The transcript must be 64 KiB or smaller.';
const writtenPaperFields = 'year board pages transcript format sourceHidden';
const writtenPhotoBytes = Symbol('writtenPhotoBytes');
const writtenPhotos = multer({
  storage: {
    _handleFile(req, file, callback) {
      const chunks = [];
      let size = 0;
      file.stream.on('data', (chunk) => {
        req[writtenPhotoBytes] += chunk.length;
        if (req[writtenPhotoBytes] > maxPhotoBytes) {
          chunks.length = 0;
          return;
        }
        size += chunk.length;
        chunks.push(chunk);
      });
      file.stream.once('end', () => {
        if (req[writtenPhotoBytes] > maxPhotoBytes) {
          return callback(new multer.MulterError('LIMIT_FILE_SIZE', file.fieldname));
        }
        callback(null, { buffer: Buffer.concat(chunks, size), size });
      });
    },
    _removeFile(req, file, callback) {
      delete file.buffer;
      callback(null);
    },
  },
  limits: {
    fileSize: maxPhotoBytes + 1,
    files: maxPhotos,
    fields: 5,
    fieldSize: maxTranscriptBytes + 1,
    parts: maxPhotos + 6,
  },
}).array('images', maxPhotos);

function receiveWrittenPhotos(req, res, next) {
  const sizeMessage = 'The combined image size must be 4 MiB or smaller.';
  // Reserve space for multipart headers and fields beyond the image-byte allowance.
  if (Number(req.headers['content-length']) > maxPhotoBytes + maxTranscriptBytes + 64 * 1024) {
    return res.status(413).json({ message: sizeMessage });
  }
  req[writtenPhotoBytes] = 0;
  writtenPhotos(req, res, (error) => {
    if (error?.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ message: sizeMessage });
    }
    if (error?.code === 'LIMIT_FIELD_VALUE') {
      return res.status(413).json({ message: transcriptSizeMessage });
    }
    if (error || !req.files?.length) {
      return res.status(400).json({ message: 'Choose 1 to 8 images for one board and year.' });
    }
    if (!req.files.every(isValidImage)) {
      return res.status(400).json({ message: 'Choose valid JPEG, PNG, or WebP images.' });
    }
    next();
  });
}

function prepareTranscript(
  { transcript, format, reviewed } = {},
  { optional = false, allowClear = false } = {}
) {
  if (format !== undefined && format !== 'html') {
    return { issue: { status: 400, message: 'Choose a supported transcript format.' } };
  }
  if (optional && format === undefined && transcript === undefined) return {};
  const clearing = allowClear && format === 'html' && transcript === '';
  if (
    typeof transcript !== 'string' ||
    (!clearing && (!optional || format) && !transcript.trim())
  ) {
    return { issue: { status: 400, message: 'Provide the written questions.' } };
  }
  if (Buffer.byteLength(transcript, 'utf8') > maxTranscriptBytes) {
    return { issue: { status: 413, message: transcriptSizeMessage } };
  }
  if (!format) return { transcript };
  if (reviewed !== true && reviewed !== 'true') {
    return {
      issue: {
        status: 400,
        message: 'Confirm that you reviewed the reconstruction against the source pages.',
      },
    };
  }
  if (clearing) return { clearing };
  const sanitized = sanitizeWrittenPaperHtml(transcript);
  if (!sanitized.trim()) {
    return { issue: { status: 400, message: 'Provide usable HTML for the written questions.' } };
  }
  if (Buffer.byteLength(sanitized, 'utf8') > maxTranscriptBytes) {
    return { issue: { status: 413, message: transcriptSizeMessage } };
  }
  return { transcript: sanitized, format };
}

function writtenEditorScope(user) {
  return user.role === 'moderator' ? {} : { createdBy: user._id };
}

function listWrittenPapers(filter) {
  return WrittenQuestionPaper.find(filter)
    .select(writtenPaperFields)
    .sort({ year: -1, board: 1 })
    .lean();
}

function workbookReceiver(fields, maxMB) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxMB * 1024 * 1024, files: 1, fields },
    fileFilter: (_, file, callback) => {
      if (!/\.(xlsx|xls)$/i.test(file.originalname || '')) {
        return callback(new Error('Only .xlsx and .xls files are accepted.'));
      }
      callback(null, true);
    },
  }).single('file');
  return (req, res, next) => {
    upload(req, res, (error) => {
      if (error?.code === 'LIMIT_FILE_SIZE') {
        return res
          .status(413)
          .json({ message: `The Excel workbook must be ${maxMB} MB or smaller.` });
      }
      if (error) return res.status(400).json({ message: error.message });
      if (!req.file) return res.status(400).json({ message: 'Upload an Excel workbook first.' });
      next();
    });
  };
}

const receiveWorkbook = workbookReceiver(1, 10);
const receiveWrittenWorkbook = workbookReceiver(2, 4);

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

router.get('/written', protect, allowReaders, async (req, res, next) => {
  try {
    const papers = await listWrittenPapers({});
    res.json({
      papers: papers.flatMap((paper) => {
        if (!paper.sourceHidden) return [paper];
        if (!paper.transcript) return [];
        const { pages, ...visible } = paper;
        return [visible];
      }),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/written/manage', protect, allowImporters, async (req, res, next) => {
  try {
    const papers = await listWrittenPapers(writtenEditorScope(req.user));
    res.json({ papers });
  } catch (error) {
    next(error);
  }
});

router.get('/written/import/template', protect, allowImporters, (req, res, next) => {
  try {
    const buffer = buildWrittenQuestionWorkbook();
    res.attachment('written-question-import-template.xlsx');
    res.send(buffer);
  } catch (error) {
    next(error);
  }
});

router.post(
  '/written/import/excel',
  protect,
  allowImporters,
  rateLimit({ name: 'written-paper-excel', windowMs: 15 * 60 * 1000, max: 24 }),
  receiveWrittenWorkbook,
  async (req, res, next) => {
    const mode = req.body?.mode;
    if (mode !== 'preview' && mode !== 'publish') {
      return res.status(400).json({ message: 'Choose Excel preview or publish mode.' });
    }
    let result;
    try {
      result = await parseWrittenQuestionWorkbook(
        req.file.buffer,
        parseImportImageMap(req.body?.imageMap)
      );
    } catch (error) {
      return res.status(error.status || 400).json({ message: error.message, errors: error.errors });
    }
    if (mode === 'preview') return res.json(result);

    const { board, year } = result.paper;
    try {
      if (
        (year === 2026 && board === 'all') ||
        (await WrittenQuestionPaper.exists({ board, year }))
      ) {
        return res.status(409).json({ message: duplicateMessage });
      }
      await WrittenQuestionPaper.init();
      const paper = { _id: new Types.ObjectId(), ...result.paper, pages: [], sourceHidden: true };
      await WrittenQuestionPaper.create({ ...paper, createdBy: req.user._id });
      return res.status(201).json({ ...result, paper });
    } catch (error) {
      if (error.code === 11000) return res.status(409).json({ message: duplicateMessage });
      next(error);
    }
  }
);

router.post(
  '/written/analyze',
  protect,
  allowImporters,
  rateLimit({ name: 'written-paper-analysis', windowMs: 15 * 60 * 1000, max: 8 }),
  receiveWrittenPhotos,
  async (req, res, next) => {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    res.once('close', cancel);
    try {
      const transcript = await analyzeWrittenPaper(req.files, { signal: controller.signal });
      if (!controller.signal.aborted) return res.json({ transcript });
    } catch (error) {
      if (controller.signal.aborted) return;
      if ([422, 502, 503, 504].includes(error.status)) {
        return res.status(error.status).json({ message: error.message });
      }
      next(error);
    } finally {
      res.off('close', cancel);
    }
  }
);

router.patch('/written/:id/transcript', protect, allowImporters, async (req, res, next) => {
  const { id } = req.params;
  if (!isObjectIdOrHexString(id)) return res.status(404).json({ message: writtenNotFound });

  try {
    const { expectedTranscript: expected, hideSource } = req.body ?? {};
    if (
      expected !== undefined &&
      expected !== null &&
      (typeof expected !== 'string' || Buffer.byteLength(expected) > maxTranscriptBytes)
    ) {
      return res.status(400).json({ message: 'Invalid original question paper.' });
    }
    if (hideSource !== undefined && (typeof hideSource !== 'boolean' || expected === undefined)) {
      return res.status(400).json({ message: 'Source visibility requires a versioned edit.' });
    }
    const { transcript, format, clearing, issue } = prepareTranscript(req.body, {
      allowClear: expected !== undefined,
    });
    if (issue) return res.status(issue.status).json({ message: issue.message });
    const scope = { _id: id, ...writtenEditorScope(req.user) };
    const filter = expected === undefined ? scope : { ...scope, transcript: expected };
    let update = { $set: { transcript }, $unset: { format: 1 } };
    if (format) update = { $set: { transcript, format } };
    if (clearing) update = { $unset: { transcript: 1, format: 1 } };
    if (hideSource) update.$set = { ...update.$set, sourceHidden: true };
    const paper = await WrittenQuestionPaper.findOneAndUpdate(filter, update, {
      new: true,
      runValidators: true,
    })
      .select(writtenPaperFields)
      .lean();
    if (!paper) {
      if (expected !== undefined && (await WrittenQuestionPaper.exists(scope))) {
        return res
          .status(409)
          .json({ message: 'The paper changed. Reload it before editing again.' });
      }
      return res.status(404).json({ message: writtenNotFound });
    }
    return res.json({ paper });
  } catch (error) {
    next(error);
  }
});

router.delete('/written/:id', protect, allowImporters, async (req, res, next) => {
  const { id } = req.params;
  if (!isObjectIdOrHexString(id)) return res.status(404).json({ message: writtenNotFound });

  try {
    const result = await WrittenQuestionPaper.deleteOne({
      _id: id,
      ...writtenEditorScope(req.user),
    });
    if (!result.deletedCount) return res.status(404).json({ message: writtenNotFound });
    return res.status(204).end();
  } catch (error) {
    next(error);
  }
});

router.post(
  '/written/import',
  protect,
  allowImporters,
  rateLimit({ name: 'written-paper-import', windowMs: 15 * 60 * 1000, max: 12 }),
  receiveWrittenPhotos,
  async (req, res, next) => {
    const yearInput = req.body?.year;
    const board = normalizeBoard(req.body?.board);
    if (typeof yearInput !== 'string' || !/^[1-9]\d{3}$/.test(yearInput) || !board) {
      return res.status(400).json({ message: 'Provide a valid year and education board.' });
    }
    const year = Number(yearInput);
    const identity = { year, board };
    let images = [];
    let paper;
    try {
      const { transcript, format, issue } = prepareTranscript(req.body, { optional: true });
      if (issue) return res.status(issue.status).json({ message: issue.message });
      if ((year === 2026 && board === 'all') || (await WrittenQuestionPaper.exists(identity))) {
        return res.status(409).json({ message: duplicateMessage });
      }
      await WrittenQuestionPaper.init();
      // Wait for all in-flight uploads before cleanup, and preserve upload order.
      const uploads = await Promise.allSettled(
        req.files.map(({ buffer }) => uploadQuestionImage(buffer, { includeDimensions: true }))
      );
      images = uploads.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
      const failed = uploads.find((result) => result.status === 'rejected');
      if (failed) throw failed.reason;

      const pages = images.map(({ url, width, height }) => ({ url, width, height }));
      paper = { _id: new Types.ObjectId(), ...identity, pages };
      if (transcript?.trim()) paper.transcript = transcript;
      if (format) paper.format = format;
      await WrittenQuestionPaper.create({ ...paper, createdBy: req.user._id });
    } catch (error) {
      if (paper && error.code !== 11000 && error.code !== 121 && error.name !== 'ValidationError') {
        // A lost write acknowledgment can leave a published paper referencing these images.
        const saved = await WrittenQuestionPaper.exists({ _id: paper._id }).catch(() => null);
        if (saved) return res.status(201).json({ paper });
        return res.status(500).json({
          message:
            'Could not confirm publication. Check the written question list before retrying.',
        });
      }
      await Promise.all(images.map(({ publicId }) => removeImage(publicId)));
      if (error.code === 11000) return res.status(409).json({ message: duplicateMessage });
      if (error.status === 502 || error.status === 503) {
        return res.status(error.status).json({ message: error.message });
      }
      return next(error);
    }
    return res.status(201).json({ paper });
  }
);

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
