const XLSX = require('xlsx');
const sanitizeHtml = require('sanitize-html');
const { MAX_TRANSCRIPT_BYTES } = require('../models/WrittenQuestionPaper');
const { normalizeBoard } = require('./directQuestionImport.service');
const { isQuestionImageUrl } = require('./questionImage.service');
const { sanitizeWrittenPaperHtml } = require('./writtenPaperHtml.service');

const maxRows = 1000;
const maxColumns = 24;
const banglaDigits = '০১২৩৪৫৬৭৮৯';
const partKeys = ['ka', 'kha', 'ga', 'gha'];
const partLabels = ['ক', 'খ', 'গ', 'ঘ'];
const paperHeaders = ['board', 'year'];
const contentKeys = ['stimulus', ...partKeys];
const richKey = (key) => `${key} rich content`;
const richHeaders = contentKeys.map(richKey);
const markHeaders = partKeys.map((key) => `${key}_marks`);
const htmlStart =
  /^<(?:article|section|header|footer|h[1-4]|div|p|span|br|hr|strong|b|em|i|u|s|sup|sub|ol|ul|li|pre|code|figure|figcaption|img|table|svg)\b/i;
const numericText = (text) => text.trim().replace(/[০-৯]/g, (digit) => banglaDigits.indexOf(digit));
const escapeText = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const contentText = (text) => escapeText(text).replace(/\r\n?|\n/g, '<br>');
const codeBlock = (language, code) =>
  `<pre><code data-language="${language}">${escapeText(code)}</code></pre>`;

function formatProgramming(value) {
  const source = value.replace(/\r\n?/g, '\n');
  const blocks = source.matchAll(
    /^ {0,3}(\x60{3,})[ \t]*(c|python|py|html|sql)[ \t]*\n([\s\S]*?)^ {0,3}\1\x60*[ \t]*(?=\n|$)/gim
  );
  let html = '';
  let end = 0;
  for (const block of blocks) {
    html += contentText(source.slice(end, block.index));
    const language = block[2].toLowerCase();
    html += codeBlock(language === 'py' ? 'python' : language, block[3]);
    end = block.index + block[0].length;
  }
  if (end) return html + contentText(source.slice(end));
  const firstLine = source.trimStart().split('\n', 1)[0];
  if (
    /^#[ \t]*include[ \t]*(?:<[^>]+>|"[^"]+")/.test(firstLine) &&
    /\n[\s\S]*\{[\s\S]*\}[ \t\n]*$/.test(source)
  ) {
    return codeBlock('c', source);
  }
  if (
    /^(?:(?:async\s+)?def\s+\w+\(.*\).*:|(?:import\s+[\w.]+|from\s+[\w.]+\s+import\s+\w+))/.test(
      firstLine
    ) &&
    /\n[ \t]+\S/.test(source)
  )
    return codeBlock('python', source);
  if (
    /^(?:SELECT\s+[\s\S]+\s+FROM\s|INSERT\s+INTO\s|UPDATE\s+\S+\s+SET\s|DELETE\s+FROM\s|CREATE\s+TABLE\s)/i.test(
      source.trimStart()
    ) &&
    /;\s*$/.test(source)
  )
    return codeBlock('sql', source);
  return undefined;
}
const visibleText = (html) =>
  sanitizeHtml(html.replace(/<br\s*\/?>/gi, '\n'), {
    allowedTags: [],
    allowedAttributes: {},
  }).trim();

function sheetRows(workbook, name, required, optional = []) {
  const sheet = workbook.Sheets[name];
  if (!sheet) throw new Error(`Missing worksheet "${name}".`);
  const reference = sheet['!fullref'] || sheet['!ref'];
  if (!reference) throw new Error(`Worksheet "${name}" is empty.`);
  const range = XLSX.utils.decode_range(reference);
  if (range.e.r >= maxRows || range.e.c >= maxColumns) {
    throw new Error(`Worksheet "${name}" exceeds ${maxRows} rows or ${maxColumns} columns.`);
  }
  const getCell = (r, c) => sheet[XLSX.utils.encode_cell({ r, c })];
  const headers = new Map();
  for (let column = 0; column <= range.e.c; column++) {
    const cell = getCell(0, column);
    const header = String(cell?.v ?? '')
      .trim()
      .toLowerCase();
    if (!header) continue;
    if (
      cell.f ||
      (!required.includes(header) && !optional.includes(header)) ||
      headers.has(header)
    ) {
      throw new Error(
        `Worksheet "${name}" has an invalid or duplicate header "${header.slice(0, 80)}".`
      );
    }
    headers.set(header, column);
  }
  const missing = required.filter((header) => !headers.has(header));
  if (missing.length) {
    throw new Error(`Worksheet "${name}" is missing columns: ${missing.join(', ')}.`);
  }
  const rows = [];
  for (let index = 1; index <= range.e.r; index++) {
    const cells = Object.fromEntries(
      [...headers].map(([key, column]) => [key, getCell(index, column)])
    );
    if (
      Object.values(cells).some((cell) => cell && (cell.f || cell.F || String(cell.v ?? '').trim()))
    ) {
      rows.push({ row: index + 1, cells });
    }
  }
  return rows;
}

function readCell(cell, label, { rawNumber = false } = {}) {
  if (!cell) return '';
  if (cell.f || cell.F || cell.t === 'e') {
    throw new Error(`"${label}" must contain a value instead of a formula or an Excel error.`);
  }
  if (cell.v === undefined || cell.v === null) return '';
  return String(typeof cell.v === 'string' || rawNumber ? cell.v : (cell.w ?? cell.v));
}

function readContent(value, label, resolveImage, { detectHtml = false, excelHtml } = {}) {
  const trimmed = value.trimStart();
  if (!trimmed) return '';
  const explicitHtml = trimmed.startsWith('html:');
  if (detectHtml && !explicitHtml) {
    const code = formatProgramming(value);
    if (code !== undefined) return code;
  }
  const rich = explicitHtml
    ? trimmed.slice(5)
    : detectHtml && htmlStart.test(trimmed)
      ? trimmed
      : excelHtml;
  if (rich === undefined) return contentText(value);
  const html = sanitizeWrittenPaperHtml(rich, {
    resolveImage,
    allowCqMarkers: false,
  });
  if (!html.replace(/<[^>]*>|&nbsp;|&#160;/g, '').trim() && !/<(?:img|svg)\b/.test(html)) {
    throw new Error(`"${label}" does not contain usable HTML.`);
  }
  return html;
}

function readQuestionContent(cells, key, resolveImage, required = false) {
  const companion = richKey(key);
  const base = readCell(cells[key], key);
  const addition = readCell(cells[companion], companion);
  const read = (value, label) => {
    const cell = cells[label];
    const excelHtml =
      /<(?:\w+:)?r(?:\s|>)/i.test(cell?.r ?? '') &&
      typeof cell.h === 'string' &&
      visibleText(cell.h) === visibleText(contentText(value))
        ? cell.h
        : undefined;
    return readContent(value, label, resolveImage, { detectHtml: true, excelHtml });
  };
  const baseHtml = read(base, key);
  const extraHtml = read(addition, companion);
  if (!baseHtml && !extraHtml && required) throw new Error(`"${key}" is required.`);
  if (!baseHtml || baseHtml === extraHtml) return extraHtml;
  // If the same text was copied to its companion column with formatting, prefer the rich copy.
  if (extraHtml && visibleText(baseHtml) && visibleText(baseHtml) === visibleText(extraHtml)) {
    return extraHtml;
  }
  return extraHtml ? `${baseHtml}<br>${extraHtml}` : baseHtml;
}

function hasCellContent(cell) {
  return Boolean(cell && (cell.f || cell.F || cell.t === 'e' || String(cell.v ?? '').trim()));
}

function rowErrors(errors) {
  return Object.assign(new Error('Correct the highlighted workbook rows.'), { errors });
}

function readWrittenQuestionWorkbook(buffer, imageMap = {}) {
  const signature = buffer.subarray(0, 4).toString('hex');
  if (signature !== '504b0304' && signature !== 'd0cf11e0') {
    throw new Error('Upload a valid Excel workbook (.xlsx or .xls).');
  }
  let workbook;
  try {
    workbook = XLSX.read(buffer, {
      type: 'buffer',
      sheets: ['Paper', 'CQ'],
      sheetRows: maxRows + 1,
      cellHTML: true,
    });
  } catch {
    throw new Error('The Excel workbook could not be read.');
  }
  if (
    workbook.SheetNames.length !== 2 ||
    !['Paper', 'CQ'].every((name) => workbook.SheetNames.includes(name))
  ) {
    throw new Error('Use the Excel template with one Paper worksheet and one CQ worksheet.');
  }
  const names = new Map(
    Object.entries(imageMap).map(([name, url]) => [name.normalize('NFC').toLowerCase(), url])
  );
  const resolveImage = (source) => {
    if (!source) throw new Error('An HTML image is missing its src filename.');
    const url = names.get(source.normalize('NFC').toLowerCase()) ?? source;
    if (!isQuestionImageUrl(url)) {
      throw new Error(`Attach the image referenced by "${source.slice(0, 255)}".`);
    }
    return url;
  };
  const metadata = sheetRows(workbook, 'Paper', paperHeaders, ['heading']);
  if (metadata.length !== 1)
    throw new Error('The Paper worksheet must contain one board and year row.');
  const { cells: paperCells, row: paperRow } = metadata[0];
  let board;
  let year;
  let header = '';
  try {
    board = normalizeBoard(readCell(paperCells.board, 'board'));
    const yearText = numericText(readCell(paperCells.year, 'year', { rawNumber: true }));
    if (!board || !/^[1-9]\d{3}$/.test(yearText)) {
      throw new Error('Enter a valid education board and a four-digit year.');
    }
    year = Number(yearText);
    const heading = readContent(readCell(paperCells.heading, 'heading'), 'heading', resolveImage);
    if (heading) header = `<header>${heading}</header>`;
  } catch (error) {
    throw rowErrors([{ row: paperRow, message: `Paper: ${error.message}` }]);
  }

  const rows = sheetRows(
    workbook,
    'CQ',
    ['number'],
    [...contentKeys, ...richHeaders, ...markHeaders]
  ).filter(
    ({ cells }) =>
      cells.number?.f ||
      cells.number?.F ||
      cells.number?.t === 'e' ||
      Object.entries(cells).some(([key, cell]) => key !== 'number' && hasCellContent(cell))
  );
  if (!rows.length) throw new Error('The CQ worksheet must contain at least one question.');
  if (rows.length > 99) throw new Error('The CQ worksheet can contain at most 99 questions.');
  const numbers = new Set();
  const errors = [];
  const sections = [];
  let transcriptBytes = Buffer.byteLength(header, 'utf8');
  for (const { row, cells } of rows) {
    try {
      const label = readCell(cells.number, 'number', { rawNumber: true }).trim();
      const numberText = numericText(label);
      if (!/^[০-৯0-9]{1,2}$/.test(label) || !/^[1-9]\d?$/.test(numberText)) {
        throw new Error('Enter a question number from 1 to 99.');
      }
      const number = Number(numberText);
      if (numbers.has(number)) throw new Error(`Question number ${label} is duplicated.`);
      numbers.add(number);
      const stimulus = readQuestionContent(cells, 'stimulus', resolveImage);
      const parts = partKeys.map((key, index) => {
        const content = readQuestionContent(cells, key, resolveImage, true);
        const marksKey = markHeaders[index];
        const marks = readCell(cells[marksKey], marksKey);
        const marksHtml = marks.trim()
          ? `<span data-cq-marks="true">${contentText(marks)}</span>`
          : '';
        return `<div data-cq-part="${index + 1}"><span>(${partLabels[index]}) </span>${content}${marksHtml}</div>`;
      });
      const section = `<section data-cq-number="${label}"><div data-cq-part="0"><p>${label}।</p>${stimulus}</div>${parts.join('')}</section>`;
      transcriptBytes += Buffer.byteLength(section, 'utf8');
      if (transcriptBytes > MAX_TRANSCRIPT_BYTES) {
        throw new Error('The reconstructed paper exceeds 64 KiB.');
      }
      sections.push(section);
    } catch (error) {
      errors.push({ row, message: error.message });
    }
  }
  if (errors.length) throw rowErrors(errors);
  return {
    paper: { board, year, transcript: header + sections.join(''), format: 'html' },
    questionCount: sections.length,
  };
}

function buildWrittenQuestionWorkbook() {
  const workbook = XLSX.utils.book_new();
  const metadata = XLSX.utils.aoa_to_sheet([paperHeaders, ['dhaka', 2026]]);
  const questions = XLSX.utils.aoa_to_sheet([
    ['number', ...contentKeys.flatMap((key) => [key, `${key} Rich Content`])],
    [
      '১',
      'উদ্দীপকের লেখা এখানে লিখুন।',
      '',
      'ক অংশের প্রশ্ন লিখুন।',
      '',
      'খ অংশের প্রশ্ন লিখুন।',
      '',
      'গ অংশের প্রশ্ন লিখুন।',
      '',
      'ঘ অংশের প্রশ্ন লিখুন।',
      '',
    ],
  ]);
  metadata['!cols'] = [{ wch: 20 }, { wch: 10 }];
  questions['!cols'] = [{ wch: 10 }, ...Array(10).fill({ wch: 32 })];
  XLSX.utils.book_append_sheet(workbook, metadata, 'Paper');
  XLSX.utils.book_append_sheet(workbook, questions, 'CQ');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { buildWrittenQuestionWorkbook, readWrittenQuestionWorkbook };
