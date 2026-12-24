const { parseRichBlocks } = require('./questionImport.service');
const { hasMeaningfulBlock } = require('../utils/richContent');
const { getBoardShortName } = require('./boardTag.service');

const boardAliases = {
  all: ['all', 'all boards', 'সকল'],
  dhaka: ['dhaka', 'ঢাকা'],
  chattogram: ['chattogram', 'chittagong', 'চট্টগ্রাম'],
  cumilla: ['cumilla', 'comilla', 'কুমিল্লা'],
  rajshahi: ['rajshahi', 'রাজশাহী'],
  jashore: ['jashore', 'jessore', 'যশোর'],
  barishal: ['barishal', 'barisal', 'বরিশাল'],
  sylhet: ['sylhet', 'সিলেট'],
  dinajpur: ['dinajpur', 'দিনাজপুর'],
  mymensingh: ['mymensingh', 'ময়মনসিংহ'],
  madrasah: ['madrasah', 'madrasa', 'মাদ্রাসা'],
};

const boardCodes = {
  all: getBoardShortName('all'),
  dhaka: 'DB',
  chattogram: 'Ctg.B',
  rajshahi: 'RB',
  cumilla: 'Co.B',
  jashore: 'JB',
  barishal: 'BB',
  sylhet: 'SB',
  dinajpur: 'Din.B',
  mymensingh: 'MB',
  madrasah: 'MadB',
};
const boardsByCode = new Map(
  Object.entries(boardCodes).map(([board, code]) => [code.toLowerCase(), board])
);
boardsByCode.set('all', 'all');
const directQuestionStatuses = ['draft', 'published', 'archived'];

function boardYearTag(board, year) {
  return boardCodes[board] + "'" + String(year).slice(-2);
}

function readBoardYearTag(value) {
  if (typeof value !== 'string') return null;
  const match = /^([a-z.]+|all b)'(\d{2})$/i.exec(value.trim().replace(/[’‘]/g, "'"));
  const board = match && boardsByCode.get(match[1].toLowerCase());
  if (!board) return null;
  const year = 2000 + Number(match[2]);
  return { board, year, tag: boardYearTag(board, year) };
}

function normalizeTags(value, primaryTag, field) {
  const tags = new Set([primaryTag]);
  const list = !value ? [] : String(value).split(',');
  for (const entry of list) {
    if (!entry.trim()) continue;
    const tag = readBoardYearTag(entry);
    if (!tag) throw new Error(field + " Tags must use a board code and two-digit year (DB'25).");
    tags.add(tag.tag);
  }
  return [...tags];
}

function normalizeStatus(value, field) {
  const status =
    String(value || '')
      .trim()
      .toLowerCase() || 'published';
  if (!directQuestionStatuses.includes(status)) {
    throw new Error(field + ' Status must be draft, published, or archived.');
  }
  return status;
}

function normalizeBoard(value) {
  if (typeof value !== 'string') return undefined;
  const key = value
    .normalize()
    .trim()
    .toLowerCase()
    .replace(/\s+(?:board|বোর্ড)$/u, '');
  return (
    boardsByCode.get(key) ||
    Object.keys(boardAliases).find((board) =>
      boardAliases[board].some((alias) => alias.normalize() === key)
    )
  );
}

function normalizeContent(value, field) {
  const input = typeof value === 'string' ? [{ type: 'text', text: value }] : value;
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error(field + ' requires text or rich content blocks.');
  }

  const blocks = parseRichBlocks(input, field).map((block, index) => {
    const label = field + ' block ' + (index + 1);
    if (block.type === 'table') {
      if (
        !block.rows.every(
          (row) =>
            Array.isArray(row) &&
            row.length &&
            row.every(
              (cell) =>
                typeof cell === 'string' || typeof cell === 'boolean' || Number.isFinite(cell)
            )
        )
      ) {
        throw new Error(label + ' requires rows containing text, number, or boolean cells.');
      }
      return { type: block.type, rows: block.rows.map((row) => row.map(String)) };
    }
    if (block.type === 'image') {
      const url = typeof block.url === 'string' && URL.canParse(block.url) && block.url.trim();
      if (!url) throw new Error(label + ' requires a valid HTTP or HTTPS image URL.');
      if (
        ['alt', 'caption'].some((key) => block[key] !== undefined && typeof block[key] !== 'string')
      ) {
        throw new Error(label + ' requires text alt and caption fields if supplied.');
      }
      return {
        type: block.type,
        url,
        ...(block.alt !== undefined ? { alt: block.alt } : {}),
        ...(block.caption !== undefined ? { caption: block.caption } : {}),
      };
    }
    if (typeof block.text !== 'string') throw new Error(label + ' requires text.');
    if (block.type === 'code') {
      if (block.language !== undefined && typeof block.language !== 'string') {
        throw new Error(label + ' requires a text code language if supplied.');
      }
      return {
        type: block.type,
        text: block.text,
        ...(block.language !== undefined ? { language: block.language } : {}),
      };
    }
    if (block.type === 'math') {
      if (block.display !== undefined && typeof block.display !== 'boolean') {
        throw new Error(label + ' requires a boolean display setting if supplied.');
      }
      return {
        type: block.type,
        text: block.text,
        ...(block.display !== undefined ? { display: block.display } : {}),
      };
    }
    return { type: block.type, text: block.text };
  });
  if (!blocks.some(hasMeaningfulBlock)) throw new Error(field + ' requires meaningful content.');
  return blocks;
}

function normalizeStimulusId(id) {
  return typeof id === 'string' ? id.trim() : '';
}

function normalizeDirectPaper(payload) {
  const { year, stimuli: rawStimuli = [], questions: rawQuestions } = payload ?? {};
  const board = normalizeBoard(payload?.board);
  if (!Number.isInteger(year) || year < 2000 || year > 2099) {
    throw new Error('Year must be between 2000 and 2099.');
  }
  if (!board) throw new Error('Select a recognized HSC education board.');
  if (!Array.isArray(rawQuestions) || !rawQuestions.length) {
    throw new Error('Provide at least one MCQ.');
  }
  if (!Array.isArray(rawStimuli)) throw new Error('Stimuli must be an array.');

  const stimulusIds = new Set();
  const stimuli = rawStimuli.map((item, index) => {
    const id = normalizeStimulusId(item?.id);
    if (!id || id.length > 100) {
      throw new Error('Stimulus ' + (index + 1) + ' requires an ID of up to 100 characters.');
    }
    if (stimulusIds.has(id)) throw new Error('Duplicate stimulus ID ' + id + '.');
    stimulusIds.add(id);
    return { id, content: normalizeContent(item.content, 'Stimulus ' + (index + 1)) };
  });

  const questionNumbers = new Set();
  const primaryTag = boardYearTag(board, year);
  const questions = rawQuestions
    .map((item, index) => {
      const { number, options, correctOption } = item ?? {};
      if (!Number.isSafeInteger(number) || number < 1) {
        throw new Error('Question entry ' + (index + 1) + ' requires a positive question number.');
      }
      const field = 'Question ' + number;
      if (questionNumbers.has(number)) throw new Error(field + ' is repeated.');
      questionNumbers.add(number);
      if (!Array.isArray(options) || options.length !== 4) {
        throw new Error(field + ' requires four options.');
      }
      if (!Number.isInteger(correctOption) || correctOption < 0 || correctOption > 3) {
        throw new Error(field + ' requires a correctOption from 0 to 3.');
      }
      const stimulusId = normalizeStimulusId(item.stimulusId);
      if (item.stimulusId !== undefined && !stimulusIds.has(stimulusId)) {
        throw new Error(field + ' refers to an unknown stimulus.');
      }

      return {
        number,
        question: normalizeContent(item.question, field),
        options: options.map((option, index) =>
          normalizeContent(option, field + ' option ' + 'ABCD'[index])
        ),
        correctOption,
        explanation: normalizeContent(item.explanation, field + ' explanation'),
        tags: normalizeTags(item.tags, primaryTag, field),
        status: normalizeStatus(item.status, field),
        ...(stimulusId ? { stimulusId } : {}),
      };
    })
    .sort((first, second) => first.number - second.number);

  return { year, board, stimuli, questions };
}

module.exports = {
  normalizeDirectPaper,
  normalizeBoard,
  boardYearTag,
  readBoardYearTag,
  directQuestionStatuses,
};
