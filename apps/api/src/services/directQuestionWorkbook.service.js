const XLSX = require('xlsx');
const { readBoardYearTag, normalizeDirectPaper } = require('./directQuestionImport.service');
const { parseRichBlocks } = require('./questionImport.service');

const maxSheetRows = 1000;
const maxSheetColumns = 64;
const optionKeys = ['A', 'B', 'C', 'D'];
const questionHeaders = [
  'Question Number',
  'Stimulus ID',
  'Question BN',
  'Question Rich BN',
  ...optionKeys.flatMap((key) => [`Option ${key} BN`, `Option ${key} Rich BN`]),
  'Correct Option',
  'Explanation BN',
  'Explanation Rich BN',
  'Tags',
  'Status',
  'Stimulus BN',
  'Stimulus Rich BN',
];

const cellText = (value) => String(value ?? '').trim();

function readNumber(value) {
  const text = cellText(value).replace(/[০-৯]/g, (digit) => '০১২৩৪৫৬৭৮৯'.indexOf(digit));
  return /^\d+$/.test(text) ? Number(text) : NaN;
}

function readContent(row, label, imageMap) {
  const plain = cellText(row[`${label} BN`]);
  const rich = cellText(row[`${label} Rich BN`]);
  if (plain && rich) throw new Error(`Use either ${label} BN or ${label} Rich BN.`);
  return rich ? parseRichBlocks(rich, `${label} Rich BN`, imageMap) : plain;
}

function readRows(workbook, name, mapRow) {
  const sheet = workbook.Sheets[name];
  if (!sheet) throw new Error(`Missing worksheet "${name}".`);
  const reference = sheet['!fullref'] || sheet['!ref'];
  if (!reference) return [];
  const range = XLSX.utils.decode_range(reference);
  if (range.e.r >= maxSheetRows || range.e.c >= maxSheetColumns) {
    throw new Error(
      `Worksheet "${name}" exceeds ${maxSheetRows} rows or ${maxSheetColumns} columns.`
    );
  }
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', blankrows: false });
  return rows
    .filter((row) => Object.values(row).some((value) => cellText(value)))
    .map((row) => {
      try {
        return mapRow(row);
      } catch (error) {
        throw new Error(`${name} row ${row.__rowNum__ + 1}: ${error.message}`);
      }
    });
}

function readDirectQuestionWorkbook(buffer, imageMap = {}) {
  const fileType = buffer.subarray(0, 4).toString('hex');
  if (fileType !== '504b0304' && fileType !== 'd0cf11e0') {
    throw new Error('Upload a valid Excel workbook (.xlsx or .xls).');
  }
  let workbook;
  try {
    workbook = XLSX.read(buffer, {
      type: 'buffer',
      sheets: ['Questions'],
      sheetRows: maxSheetRows + 1,
    });
  } catch {
    throw new Error('The Excel workbook could not be read.');
  }

  if (workbook.SheetNames.length !== 1 || workbook.SheetNames[0] !== 'Questions') {
    throw new Error('Use the Excel template with a single Questions worksheet.');
  }
  let metadata;
  const stimuli = new Map();
  const questions = readRows(workbook, 'Questions', (row) => {
    const tags = cellText(row.Tags);
    if (!metadata) {
      metadata = readBoardYearTag(tags.split(',')[0]);
      if (!metadata) {
        throw new Error(
          "The first question row must start its Tags cell with the paper tag, such as DB'25 or All'26."
        );
      }
    }
    const stimulusId = cellText(row['Stimulus ID']);
    const stimulus = readContent(row, 'Stimulus', imageMap);
    if (stimulus) {
      if (!stimulusId) throw new Error('Enter a Stimulus ID for the stimulus content.');
      if (stimuli.has(stimulusId)) {
        throw new Error('Enter stimulus content once per Stimulus ID.');
      }
      stimuli.set(stimulusId, { id: stimulusId, content: stimulus });
    }
    return {
      number: readNumber(row['Question Number']),
      question: readContent(row, 'Question', imageMap),
      options: optionKeys.map((key) => readContent(row, `Option ${key}`, imageMap)),
      correctOption: optionKeys.indexOf(cellText(row['Correct Option']).toUpperCase()),
      explanation: readContent(row, 'Explanation', imageMap),
      tags,
      status: cellText(row.Status),
      ...(stimulusId ? { stimulusId } : {}),
    };
  });

  return normalizeDirectPaper({ ...metadata, stimuli: [...stimuli.values()], questions });
}

function buildDirectQuestionWorkbook() {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    questionHeaders,
    [
      1,
      'student-table',
      'টেবিলে শিক্ষার্থীর আইডি কোনটি?',
      '',
      '১০০',
      '',
      '১০১',
      '',
      '১০২',
      '',
      '১০৩',
      '',
      'B',
      'মিতার আইডি ১০১।',
      '',
      "DB'25",
      'published',
      '',
      JSON.stringify([
        {
          type: 'table',
          rows: [
            ['আইডি', 'নাম'],
            ['১০১', 'মিতা'],
          ],
        },
      ]),
    ],
  ]);
  sheet['!cols'] = [18, 22, 40, 30, 18, 22, 18, 22, 18, 22, 18, 22, 17, 38, 30, 24, 16, 35, 65].map(
    (wch) => ({ wch })
  );
  XLSX.utils.book_append_sheet(workbook, sheet, 'Questions');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { buildDirectQuestionWorkbook, readDirectQuestionWorkbook };
