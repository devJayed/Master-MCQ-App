const assert = require('node:assert/strict');
const test = require('node:test');
const { EventEmitter, once } = require('node:events');
const { PassThrough } = require('node:stream');
const express = require('express');
const { v2: cloudinary } = require('cloudinary');
const XLSX = require('xlsx');
const DirectQuestionPaper = require('../models/DirectQuestionPaper');
const WrittenQuestionPaper = require('../models/WrittenQuestionPaper');
const { protect } = require('../middleware/auth');
const { normalizeDirectPaper } = require('../services/directQuestionImport.service');
const {
  buildDirectQuestionWorkbook,
  readDirectQuestionWorkbook,
} = require('../services/directQuestionWorkbook.service');
const {
  buildWrittenQuestionWorkbook,
  readWrittenQuestionWorkbook,
} = require('../services/writtenQuestionWorkbook.service');
const router = require('./directQuestion.routes');
const {
  parseWrittenQuestionWorkbook,
} = require('../services/isolatedWrittenQuestionWorkbook.service');

test('CQ import allows worker startup to exceed the workbook read deadline', async (t) => {
  const workbook = buildWrittenQuestionWorkbook();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = parseWrittenQuestionWorkbook(workbook, {});
  // Advance the parent clock before it can receive the worker's ready message.
  t.mock.timers.tick(6000);
  assert.equal((await pending).questionCount, 1);
});

const getRoute = (path, method) =>
  router.stack.find((layer) => layer.route?.path === path && layer.route.methods[method]).route
    .stack;

const importRoute = getRoute('/import', 'post');
const previewRoute = getRoute('/import/validate', 'post');
const paper = {
  year: 2025,
  board: 'ঢাকা বোর্ড',
  stimuli: [{ id: 'table', content: [{ type: 'table', rows: [['ID'], ['S01']] }] }],
  questions: [
    {
      number: 2,
      stimulusId: 'table',
      question: 'কোনটি সঠিক?',
      options: ['প্রথম', 'দ্বিতীয়', 'তৃতীয়', 'চতুর্থ'],
      correctOption: 0,
      explanation: [{ type: 'code', text: 'SELECT * FROM Student;', language: 'sql' }],
    },
  ],
};

function response() {
  return {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    end() {
      return this;
    },
  };
}

async function submit(buffer, route = importRoute, imageMap) {
  const res = response();
  const req = { file: { buffer }, body: { imageMap }, user: { _id: 'teacher' } };
  let parsed = false;
  route.at(-2).handle(req, res, () => {
    parsed = true;
  });
  if (!parsed) return res;
  await route.at(-1).handle(req, res, (error) => {
    throw error;
  });
  return res;
}

test('board paper reads and imports enforce the intended roles', async () => {
  const roles = ['student', 'teacher', 'moderator'];
  const readRoutes = [
    getRoute('/', 'get'),
    getRoute('/filter', 'get'),
    getRoute('/written', 'get'),
    getRoute('/:id', 'get'),
  ];
  for (const stack of [
    ...readRoutes,
    getRoute('/import/template', 'get'),
    previewRoute,
    importRoute,
    getRoute('/written/import', 'post'),
    getRoute('/written/import/excel', 'post'),
    getRoute('/written/import/template', 'get'),
    getRoute('/written/analyze', 'post'),
    getRoute('/written/manage', 'get'),
    getRoute('/written/:id/transcript', 'patch'),
    getRoute('/written/:id', 'delete'),
  ]) {
    assert.equal(stack[0].handle, protect);
    const unauthenticated = response();
    await stack[0].handle({ headers: {} }, unauthenticated, assert.fail);
    assert.equal(unauthenticated.statusCode, 401);

    for (const role of roles) {
      const res = response();
      let allowed = false;
      stack[1].handle({ user: { role } }, res, () => {
        allowed = true;
      });
      assert.equal(allowed, readRoutes.includes(stack) || role !== 'student');
      assert.equal(res.statusCode, allowed ? 200 : 403);
    }
  }
});

function writtenWorkbook(metadata, questions, options = {}) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(metadata), 'Paper');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(questions), 'CQ');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx', ...options });
}

const writtenHeaders = ['number', 'stimulus', 'ka', 'kha', 'ga', 'gha'];

test('written Excel workbook round-trips editable CQ parts, headings, marks, and safe content', (t) => {
  const templateBytes = buildWrittenQuestionWorkbook();
  const template = readWrittenQuestionWorkbook(templateBytes);
  assert.equal(template.questionCount, 1);
  assert.match(template.paper.transcript, /^<section data-cq-number="১">/);
  const templateSheets = XLSX.read(templateBytes, { type: 'buffer' }).Sheets;
  assert.deepEqual(XLSX.utils.sheet_to_json(templateSheets.Paper, { header: 1 })[0], [
    'board',
    'year',
  ]);
  assert.deepEqual(XLSX.utils.sheet_to_json(templateSheets.CQ, { header: 1 })[0], [
    'number',
    ...writtenHeaders.slice(1).flatMap((key) => [key, `${key} Rich Content`]),
  ]);
  const current = process.env.CLOUDINARY_CLOUD_NAME;
  process.env.CLOUDINARY_CLOUD_NAME = 'written-fixture';
  t.after(() => {
    if (current === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
    else process.env.CLOUDINARY_CLOUD_NAME = current;
  });
  const url =
    'https://res.cloudinary.com/written-fixture/image/upload/v1/mcq-master/question-images/diagram.png';
  const workbook = writtenWorkbook(
    [
      ['board', 'year', 'heading'],
      ['Rajshahi Board', '২০২৫', 'শিরোনাম\nদ্বিতীয় লাইন'],
    ],
    [
      [...writtenHeaders, 'ka_marks'],
      [
        '২',
        'x < y\nবাংলা',
        'html:<table><tr><td colspan="2">A</td></tr></table><script>alert(1)</script>',
        'html:<span data-latex="x^2">x²</span>',
        'html:<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="3"/></svg>',
        'html:<img alt="চিত্র" src="Diagram.PNG" onerror="unsafe()">',
        '১',
      ],
      [1, '', 'ক অংশ', 'খ অংশ', 'গ অংশ', 'ঘ অংশ'],
    ]
  );
  const { paper, questionCount } = readWrittenQuestionWorkbook(workbook, { 'diagram.png': url });
  assert.equal(questionCount, 2);
  assert.equal(paper.board, 'rajshahi');
  assert.equal(paper.year, 2025);
  assert.equal(paper.format, 'html');
  assert.deepEqual(
    [...paper.transcript.matchAll(/data-cq-number="([^"]+)"/g)].map((match) => match[1]),
    ['২', '1']
  );
  assert.match(paper.transcript, /<header>শিরোনাম<br>দ্বিতীয় লাইন<\/header>/);
  assert.match(paper.transcript, /x &lt; y<br>বাংলা/);
  assert.match(paper.transcript, /<td colspan="2">A<\/td>/);
  assert.match(paper.transcript, /<span data-cq-marks="true">১<\/span>/);
  assert.match(paper.transcript, /data-latex="x\^2"/);
  assert.match(paper.transcript, /<svg viewBox="0 0 10 10">/);
  assert.ok(paper.transcript.includes(url));
  assert.doesNotMatch(paper.transcript, /onerror|script/);
  assert.throws(
    () => readWrittenQuestionWorkbook(workbook),
    (error) => {
      assert.equal(error.errors[0].row, 2);
      assert.match(error.errors[0].message, /Diagram\.PNG/);
      return true;
    }
  );
});

test('written Excel workbook reports row-specific invalid parts, duplicate labels, and formulas', () => {
  const workbook = writtenWorkbook(
    [
      ['board', 'year'],
      ['dhaka', 2026],
    ],
    [
      writtenHeaders,
      [1, '', 'a', 'b', 'c', 'd'],
      [],
      ['১', '', 'a', 'b', 'c', 'd'],
      [2, '', 'a', '', 'c', 'd'],
      [3, '', { f: '1+1', v: 2, t: 'n' }, 'b', 'c', 'd'],
    ]
  );
  assert.throws(
    () => readWrittenQuestionWorkbook(workbook),
    (error) => {
      assert.deepEqual(
        error.errors.map(({ row }) => row),
        [4, 5, 6]
      );
      assert.match(error.errors[0].message, /duplicated/);
      assert.match(error.errors[1].message, /"kha" is required/);
      assert.match(error.errors[2].message, /formula/);
      return true;
    }
  );
});

test('written Excel uses companion rich columns and ignores pre-numbered empty rows', () => {
  const workbook = writtenWorkbook(
    [
      ['board', 'year'],
      ['dhaka', 2026],
    ],
    [
      [
        'number',
        'stimulus',
        'stimulus Rich Content',
        'ka',
        'ka Rich Content',
        'kha Rich Content',
        'ga',
        'ga Rich Content',
        'gha',
        'gha Rich Content',
      ],
      [
        { t: 'n', v: 1, z: '$0' },
        'Read the table',
        '<div data-cq-layout="row"><table><tr><td>42</td></tr></table><table><tr><td>43</td></tr></table><table><tr><td>44</td></tr></table></div>',
        'একই লেখা',
        '<strong>একই লেখা</strong>',
        '<span data-latex="x^2">x²</span>',
        'x < y',
        '<svg viewBox="0 0 12 12"><circle cx="5" cy="5" r="3"/></svg>',
        'শেষ প্রশ্ন',
        'শেষ প্রশ্ন',
      ],
      [2],
    ]
  );
  const { paper, questionCount } = readWrittenQuestionWorkbook(workbook);
  assert.equal(questionCount, 1);
  assert.match(paper.transcript, /Read the table<br><div data-cq-layout="row"><table>/);
  assert.equal(paper.transcript.match(/<table>/g).length, 3);
  assert.match(paper.transcript, /<strong>একই লেখা<\/strong>/);
  assert.equal(paper.transcript.match(/একই লেখা/g).length, 1);
  assert.equal(paper.transcript.match(/শেষ প্রশ্ন/g).length, 1);
  assert.match(paper.transcript, /data-latex="x\^2"/);
  assert.match(paper.transcript, /x &lt; y<br><svg/);
});

test('written Excel preserves programming snippets and distinguishes HTML code from rich HTML', () => {
  const fence = '\x60'.repeat(3);
  const fenced = (language, source) => `${fence}${language}\n${source}\n${fence}`;
  const c = '#include<stdio.h>\nint main() {\n    scanf("%d", &n);\n}';
  const python = 'def compare(x, y):\n    return x < y';
  const html = '<table><tr><td>Example</td></tr></table>';
  const sql = 'SELECT name\nFROM students;';
  const workbook = writtenWorkbook(
    [
      ['board', 'year'],
      ['dhaka', 2026],
    ],
    [
      writtenHeaders,
      [1, fenced('c', c), fenced('python', python), fenced('html', html), fenced('sql', sql), html],
      [2, c, python, sql, 'x < y', 'শেষ'],
    ]
  );
  const { paper } = readWrittenQuestionWorkbook(workbook);
  assert.equal(paper.transcript.match(/data-language="c"/g).length, 2);
  assert.equal(paper.transcript.match(/data-language="python"/g).length, 2);
  assert.equal(paper.transcript.match(/data-language="sql"/g).length, 2);
  assert.match(
    paper.transcript,
    /#include&lt;stdio.h&gt;\nint main\(\) \{\n    scanf\("%d", &amp;n\);/
  );
  assert.match(paper.transcript, /def compare\(x, y\):\n    return x &lt; y/);
  assert.match(paper.transcript, /data-language="html">&lt;table&gt;/);
  assert.match(paper.transcript, /<table><tr><td>Example<\/td><\/tr><\/table>/);
  assert.ok(!paper.transcript.includes(fence));
});

test('written Excel retains supported native rich text runs', () => {
  const original = writtenWorkbook(
    [
      ['board', 'year'],
      ['dhaka', 2026],
    ],
    [writtenHeaders, [1, 'Native stimulus', 'a', 'b', 'c', 'd']],
    { bookSST: true }
  );
  const archive = XLSX.CFB.read(original, { type: 'buffer' });
  const strings = XLSX.CFB.find(archive, 'sharedStrings.xml');
  strings.content = Buffer.from(
    Buffer.from(strings.content)
      .toString()
      .replace('<t>Native stimulus</t>', '<r><rPr><b/></rPr><t>Native stimulus</t></r>')
  );
  strings.size = strings.content.length;
  const workbook = XLSX.CFB.write(archive, { type: 'buffer', fileType: 'zip' });
  const { paper } = readWrittenQuestionWorkbook(workbook);
  assert.match(paper.transcript, /<b>Native stimulus<\/b>/);
});

test('written Excel preview has no writes and publish stores one transcript-only paper', async (t) => {
  const route = getRoute('/written/import/excel', 'post');
  const app = express();
  const creator = new WrittenQuestionPaper()._id;
  app.post(
    '/',
    (req, res, next) => {
      req.user = { _id: creator };
      next();
    },
    ...route.slice(-2).map(({ handle }) => handle)
  );
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const exists = t.mock.method(WrittenQuestionPaper, 'exists', async () => null);
  const init = t.mock.method(WrittenQuestionPaper, 'init', async () => {});
  const create = t.mock.method(WrittenQuestionPaper, 'create', async (paper) => {
    assert.equal(init.mock.callCount(), 1);
    assert.equal(paper.createdBy, creator);
    await new WrittenQuestionPaper(paper).validate();
  });
  const submit = async (
    mode,
    buffer = buildWrittenQuestionWorkbook(),
    filename = 'written.xlsx'
  ) => {
    const body = new FormData();
    body.set('mode', mode);
    body.set('file', new Blob([buffer]), filename);
    const res = await fetch(`http://127.0.0.1:${server.address().port}/`, { method: 'POST', body });
    return { status: res.status, ...(await res.json()) };
  };

  assert.equal((await submit('unknown')).status, 400);
  assert.equal((await submit('publish', Buffer.from('invalid'))).status, 400);
  const metadata = [
    ['board', 'year'],
    ['dhaka', 2026],
  ];
  const invalidRows = writtenWorkbook(metadata, [writtenHeaders, [1, '', 'a', '', 'c', 'd']]);
  const invalidResult = await submit('preview', invalidRows);
  assert.equal(invalidResult.status, 400);
  assert.deepEqual(invalidResult.errors, [{ row: 2, message: '"kha" is required.' }]);

  const compressed = writtenWorkbook(metadata, [writtenHeaders, [1, '', 'a', 'b', 'c', 'd']], {
    compression: true,
  });
  const compressedPreview = await submit('preview', compressed);
  assert.equal(compressedPreview.status, 200);
  assert.equal(compressedPreview.questionCount, 1);
  const legacy = writtenWorkbook(metadata, [writtenHeaders, [1, '', 'a', 'b', 'c', 'd']], {
    bookType: 'biff8',
  });
  assert.equal((await submit('preview', legacy, 'written.xls')).status, 200);

  // The first file member is deflated. Forge matching local/central size fields
  // without changing its compressed payload, to exercise actual inflation checks.
  const central = compressed.readUInt32LE(compressed.length - 6);
  const local = compressed.readUInt32LE(central + 42);
  assert.equal(compressed.readUInt16LE(local + 8), 8);
  const forged = Buffer.from(compressed);
  forged.writeUInt32LE(1, local + 22);
  forged.writeUInt32LE(1, central + 24);
  assert.match((await submit('preview', forged)).message, /supported Excel archive/);
  const oversized = Buffer.from(compressed);
  oversized.writeUInt32LE(9 * 1024 * 1024, local + 22);
  oversized.writeUInt32LE(9 * 1024 * 1024, central + 24);
  assert.match((await submit('preview', oversized)).message, /archive size limit/);

  const richColumns = writtenHeaders.slice(1).flatMap((key) => [key, `${key} Rich Content`]);
  const updatedWorkbook = writtenWorkbook(metadata, [
    ['number', ...richColumns],
    [
      '১',
      '',
      '<table><tr><td colspan="2">উদ্দীপক</td></tr></table>',
      'ক প্রশ্ন',
      '',
      '',
      '<span data-latex="x^2">x²</span>',
      'গ প্রশ্ন',
      '<svg viewBox="0 0 10 10"><path d="M0 0L10 10"/></svg>',
      'ঘ প্রশ্ন',
      '',
    ],
    ['২'],
  ]);
  const preview = await submit('preview', updatedWorkbook);
  assert.equal(preview.status, 200);
  assert.equal(preview.questionCount, 1);
  assert.equal(preview.paper.format, 'html');
  assert.match(preview.paper.transcript, /<td colspan="2">উদ্দীপক<\/td>/);
  assert.match(preview.paper.transcript, /data-latex="x\^2"/);
  assert.match(preview.paper.transcript, /<svg viewBox="0 0 10 10">/);
  assert.equal(exists.mock.callCount(), 0);
  assert.equal(create.mock.callCount(), 0);
  const saved = await submit('publish', updatedWorkbook);
  assert.equal(saved.status, 201);
  assert.equal(saved.questionCount, preview.questionCount);
  assert.equal(saved.paper.transcript, preview.paper.transcript);
  assert.deepEqual(saved.paper.pages, []);
  assert.equal(saved.paper.sourceHidden, true);
  assert.equal(saved.paper.createdBy, undefined);
  assert.equal(create.mock.callCount(), 1);
  exists.mock.mockImplementation(async () => ({ _id: saved.paper._id }));
  assert.equal((await submit('publish', updatedWorkbook)).status, 409);
  assert.equal(create.mock.callCount(), 1);
  const reserved = writtenWorkbook(
    [
      ['board', 'year'],
      ['all', 2026],
    ],
    [writtenHeaders, [1, '', 'a', 'b', 'c', 'd']]
  );
  exists.mock.mockImplementation(async () => null);
  assert.equal((await submit('publish', reserved)).status, 409);
  assert.equal(create.mock.callCount(), 1);
});

test('written questions reader returns the ordered page catalog without creator metadata', async (t) => {
  const papers = [
    {
      _id: 'paper',
      year: 2026,
      board: 'dhaka',
      pages: [{ url: 'https://res.cloudinary.com/photo.png', width: 100, height: 200 }],
      transcript: '১। উদ্দীপক\nক. প্রশ্ন?',
    },
  ];
  const [original] = papers;
  const hiddenWithTranscript = { ...original, _id: 'edited', sourceHidden: true };
  const hiddenWithoutTranscript = { ...original, _id: 'cleared', sourceHidden: true };
  delete hiddenWithoutTranscript.transcript;
  papers.push(hiddenWithTranscript, hiddenWithoutTranscript);
  const query = {
    select(fields) {
      assert.equal(fields, 'year board pages transcript format sourceHidden');
      return query;
    },
    sort(sortBy) {
      assert.deepEqual(sortBy, { year: -1, board: 1 });
      return query;
    },
    lean: async () => papers,
  };
  t.mock.method(WrittenQuestionPaper, 'find', () => query);
  const res = response();
  await getRoute('/written', 'get').at(-1).handle({}, res, assert.fail);
  assert.deepEqual(res.body, {
    papers: [
      original,
      {
        _id: 'edited',
        year: original.year,
        board: original.board,
        transcript: original.transcript,
        sourceHidden: true,
      },
    ],
  });
  const management = response();
  await getRoute('/written/manage', 'get')
    .at(-1)
    .handle({ user: { role: 'moderator' } }, management, assert.fail);
  assert.deepEqual(management.body, { papers });
});

test('written transcript editing is scoped to teachers as owners and all moderators', async (t) => {
  const teacher = { role: 'teacher', _id: 'teacher' };
  const moderator = { role: 'moderator', _id: 'moderator' };
  const id = 'a'.repeat(24);
  const transcript = ' ১। প্রশ্নের উদ্দীপক\n\nক. উপপ্রশ্ন?\n';
  const paper = { _id: id, year: 2026, board: 'dhaka', pages: [], transcript };
  const query = { select: () => query, sort: () => query, lean: async () => [paper] };
  const find = t.mock.method(WrittenQuestionPaper, 'find', () => query);
  const manage = getRoute('/written/manage', 'get').at(-1).handle;
  const patch = getRoute('/written/:id/transcript', 'patch').at(-1).handle;

  for (const user of [teacher, moderator]) {
    const res = response();
    await manage({ user }, res, assert.fail);
    assert.deepEqual(res.body, { papers: [paper] });
  }
  assert.deepEqual(
    find.mock.calls.map(({ arguments: args }) => args[0]),
    [{ createdBy: teacher._id }, {}]
  );

  const update = t.mock.method(WrittenQuestionPaper, 'findOneAndUpdate', (filter) => ({
    select(fields) {
      assert.equal(fields, 'year board pages transcript format sourceHidden');
      return this;
    },
    lean: async () =>
      filter.createdBy || (filter.transcript !== undefined && filter.transcript !== transcript)
        ? null
        : paper,
  }));
  const submit = async (text, user = teacher, paperId = id, options = {}) => {
    const res = response();
    await patch(
      { params: { id: paperId }, body: { transcript: text, ...options }, user },
      res,
      assert.fail
    );
    return res;
  };
  assert.equal((await submit(transcript, teacher, 'invalid-id')).statusCode, 404);
  assert.equal((await submit(' ')).statusCode, 400);
  assert.equal((await submit({ text: transcript })).statusCode, 400);
  assert.equal((await submit('<p>প্রশ্ন?</p>', moderator, id, { format: 'html' })).statusCode, 400);
  assert.equal((await submit('ক'.repeat(22000))).statusCode, 413);
  assert.equal(update.mock.callCount(), 0);
  assert.equal((await submit(transcript)).statusCode, 404);
  assert.deepEqual((await submit(transcript, moderator)).body, { paper });
  assert.deepEqual(
    update.mock.calls.map(({ arguments: args }) => args),
    [
      [
        { _id: id, createdBy: teacher._id },
        { $set: { transcript }, $unset: { format: 1 } },
        { new: true, runValidators: true },
      ],
      [
        { _id: id },
        { $set: { transcript }, $unset: { format: 1 } },
        { new: true, runValidators: true },
      ],
    ]
  );
  const rich = await submit('<p>প্রশ্ন?</p><script>unsafe()</script>', moderator, id, {
    format: 'html',
    reviewed: true,
  });
  assert.equal(rich.statusCode, 200);
  assert.deepEqual(update.mock.calls.at(-1).arguments[1], {
    $set: { transcript: '<p>প্রশ্ন?</p>', format: 'html' },
  });
  const exists = t.mock.method(WrittenQuestionPaper, 'exists', async (filter) =>
    filter.createdBy ? null : { _id: id }
  );
  const edit =
    '<section data-cq-number="1"><div data-cq-part="2">Updated <img src="https://res.cloudinary.com/example/image/upload/v1/mcq-master/question-images/diagram.png" onerror="unsafe()"></div></section>';
  const options = { format: 'html', reviewed: true, expectedTranscript: transcript };
  assert.equal((await submit(edit, moderator, id, options)).statusCode, 200);
  const [filter, change] = update.mock.calls.at(-1).arguments;
  assert.deepEqual(filter, { _id: id, transcript });
  assert.match(
    change.$set.transcript,
    /data-cq-part="2".*<img src="https:\/\/res\.cloudinary\.com/
  );
  assert.doesNotMatch(change.$set.transcript, /onerror/);
  assert.equal(
    (await submit(edit, moderator, id, { ...options, expectedTranscript: 'stale' })).statusCode,
    409
  );
  assert.equal((await submit(edit, teacher, id, options)).statusCode, 404);
  assert.deepEqual(exists.mock.calls.at(-1).arguments[0], { _id: id, createdBy: teacher._id });

  assert.equal(
    (await submit('', moderator, id, { format: 'html', reviewed: true })).statusCode,
    400
  );
  assert.equal((await submit('', moderator, id, { ...options, reviewed: false })).statusCode, 400);
  assert.equal(
    (await submit('', moderator, id, { ...options, expectedTranscript: 'stale' })).statusCode,
    409
  );
  assert.equal((await submit('', teacher, id, options)).statusCode, 404);
  assert.equal((await submit('', moderator, id, options)).statusCode, 200);
  assert.deepEqual(update.mock.calls.at(-1).arguments.slice(0, 2), [
    { _id: id, transcript },
    { $unset: { transcript: 1, format: 1 } },
  ]);
  assert.equal(
    (await submit(edit, moderator, id, { ...options, expectedTranscript: null })).statusCode,
    409
  );
  assert.deepEqual(update.mock.calls.at(-1).arguments[0], { _id: id, transcript: null });
  assert.equal(
    (await submit(edit, moderator, id, { ...options, hideSource: 'true' })).statusCode,
    400
  );
  assert.equal(
    (await submit(edit, moderator, id, { format: 'html', reviewed: true, hideSource: true }))
      .statusCode,
    400
  );
  assert.equal(
    (await submit(edit, moderator, id, { ...options, hideSource: false })).statusCode,
    200
  );
  assert.equal('sourceHidden' in update.mock.calls.at(-1).arguments[1].$set, false);
  assert.equal(
    (await submit(edit, moderator, id, { ...options, hideSource: true })).statusCode,
    200
  );
  assert.equal(update.mock.calls.at(-1).arguments[1].$set.sourceHidden, true);
  assert.equal((await submit('', moderator, id, { ...options, hideSource: true })).statusCode, 200);
  assert.deepEqual(update.mock.calls.at(-1).arguments[1], {
    $set: { sourceHidden: true },
    $unset: { transcript: 1, format: 1 },
  });
});

test('written paper deletion is scoped to the owner or a moderator', async (t) => {
  const owner = { role: 'teacher', _id: 'owner' };
  const otherTeacher = { role: 'teacher', _id: 'other-teacher' };
  const moderator = { role: 'moderator', _id: 'moderator' };
  const ownedId = 'a'.repeat(24);
  const otherId = 'b'.repeat(24);
  const records = new Map([
    [ownedId, owner._id],
    [otherId, otherTeacher._id],
  ]);
  const remove = t.mock.method(WrittenQuestionPaper, 'deleteOne', async ({ _id, createdBy }) => {
    const creator = records.get(_id);
    const matches = creator && (createdBy === undefined || creator === createdBy);
    return { deletedCount: matches && records.delete(_id) ? 1 : 0 };
  });
  const handler = getRoute('/written/:id', 'delete').at(-1).handle;
  const submit = async (id, user) => {
    const res = response();
    await handler({ params: { id }, user }, res, assert.fail);
    return res;
  };

  assert.equal((await submit('invalid-id', moderator)).statusCode, 404);
  assert.equal(remove.mock.callCount(), 0);
  assert.equal((await submit(ownedId, otherTeacher)).statusCode, 404);
  assert.equal((await submit(ownedId, owner)).statusCode, 204);
  assert.equal((await submit(ownedId, owner)).statusCode, 404);
  assert.equal((await submit(otherId, moderator)).statusCode, 204);
  assert.deepEqual(
    remove.mock.calls.map(({ arguments: [filter] }) => filter),
    [
      { _id: ownedId, createdBy: otherTeacher._id },
      { _id: ownedId, createdBy: owner._id },
      { _id: ownedId, createdBy: owner._id },
      { _id: otherId },
    ]
  );
});

test('written analysis compares the draft to ordered source images and returns only sanitized content', async (t) => {
  const previousProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = 'openai';
  t.after(() => {
    if (previousProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = previousProvider;
  });
  const previous = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  });
  const analyze = getRoute('/written/analyze', 'post').at(-1).handle;
  const pages = ['ff d8 ff 01', 'ff d8 ff 02'].map((hex) => ({
    mimetype: 'image/jpeg',
    buffer: Buffer.from(hex.replaceAll(' ', ''), 'hex'),
  }));
  const run = async () => {
    const res = Object.assign(new EventEmitter(), response());
    await analyze({ files: pages }, res, assert.fail);
    return res;
  };
  assert.equal((await run()).statusCode, 503);
  process.env.OPENAI_API_KEY = 'test-vision-key';
  const draft = '<p>draft</p>';
  const verified = '<p>১। [অপাঠ্য]</p>';
  let incomplete = false;
  let providerError;
  const provider = t.mock.method(globalThis, 'fetch', async () => {
    if (providerError) return Response.json({ error: providerError }, { status: 429 });
    const transcript =
      provider.mock.callCount() === 0 ? draft : verified + '<script>unsafe()</script>';
    return Response.json({
      status: incomplete ? 'incomplete' : 'completed',
      output: [
        {
          type: 'message',
          content: [{ type: 'output_text', text: JSON.stringify({ transcript }) }],
        },
      ],
    });
  });
  assert.deepEqual((await run()).body, { transcript: verified });
  assert.equal(provider.mock.callCount(), 2);
  const [first, second] = provider.mock.calls.map(({ arguments: [url, options] }) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    return JSON.parse(options.body);
  });
  assert.equal(first.store, false);
  assert.deepEqual(
    first.input[0].content.map(({ image_url }) => image_url),
    pages.map(({ buffer }) => `data:image/jpeg;base64,${buffer.toString('base64')}`)
  );
  assert.deepEqual(second.input[0].content.slice(0, 2), first.input[0].content);
  assert.ok(second.input[0].content[2].text.includes(draft));
  incomplete = true;
  const failure = await run();
  assert.equal(failure.statusCode, 502);
  assert.equal(failure.body.transcript, undefined);
  assert.equal(provider.mock.callCount(), 3);

  providerError = {
    type: 'insufficient_quota',
    code: 'credit_balance_exhausted',
    message: 'Private provider details',
  };
  const quota = await run();
  assert.equal(quota.statusCode, 503);
  assert.match(quota.body.message, /no available quota/);
  assert.doesNotMatch(quota.body.message, /Private provider details/);

  providerError = { code: 'rate_limit_exceeded' };
  const rateLimit = await run();
  assert.equal(rateLimit.statusCode, 503);
  assert.match(rateLimit.body.message, /rate or quota limit/);
});

test('written analysis defaults to Gemini and retries a transient provider error', async (t) => {
  for (const [key, value] of Object.entries({
    AI_PROVIDER: undefined,
    GEMINI_API_KEY: 'test-gemini-key',
    GEMINI_QUESTION_PAPER_MODEL: undefined,
  })) {
    const previous = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }

  const pages = ['first page', 'second page'].map((page) => ({
    mimetype: 'image/png',
    buffer: Buffer.from(page),
  }));
  const draft = '<p>১। draft</p>';
  const verified = '<table><tr><td>অপশন A</td></tr></table>';
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const request = new Request(input, options);
    assert.match(
      request.url,
      /generativelanguage\.googleapis\.com\/.*models\/gemini-3\.5-flash-lite:generateContent/
    );
    assert.equal(request.headers.get('x-goog-api-key'), 'test-gemini-key');
    requests.push(await request.json());
    if (requests.length === 1) {
      return Response.json({ error: { status: 'UNAVAILABLE' } }, { status: 503 });
    }
    const transcript = requests.length === 2 ? draft : verified;
    return Response.json({
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            role: 'model',
            parts: [{ text: JSON.stringify({ transcript }) }],
          },
        },
      ],
    });
  });
  const analyze = getRoute('/written/analyze', 'post').at(-1).handle;
  const res = Object.assign(new EventEmitter(), response());
  await analyze({ files: pages }, res, assert.fail);
  assert.deepEqual(res.body, { transcript: verified });
  assert.equal(requests.length, 3);
  assert.equal(requests[0].generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(requests[0].generationConfig.responseJsonSchema.required, ['transcript']);
  assert.deepEqual(
    requests[0].contents[0].parts,
    pages.map(({ buffer, mimetype }) => ({
      inlineData: { mimeType: mimetype, data: buffer.toString('base64') },
    }))
  );
  assert.deepEqual(requests[1].contents, requests[0].contents);
  assert.match(requests[2].contents[0].parts.at(-1).text, /draft/);
});

test('written photo import validates a single board and publishes ordered pages', async (t) => {
  const route = getRoute('/written/import', 'post');
  const app = express();
  app.post(
    '/',
    (req, res, next) => {
      req.user = { _id: 'teacher' };
      next();
    },
    ...route.slice(-2).map(({ handle }) => handle)
  );
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });

  for (const key of ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']) {
    const previous = process.env[key];
    process.env[key] = 'test-cloud';
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  t.mock.method(cloudinary, 'config', () => ({}));
  const destroy = t.mock.method(cloudinary.uploader, 'destroy', async () => ({}));
  const upload = t.mock.method(cloudinary.uploader, 'upload_stream', ({ public_id }, callback) => {
    const stream = new PassThrough();
    let page;
    stream.on('data', (bytes) => {
      page = bytes[8];
    });
    stream.on('finish', () => {
      if (page === 3) return callback(new Error('Provider error'));
      const image = {
        public_id,
        secure_url: `https://res.cloudinary.com/test-cloud/image/upload/${public_id}.png`,
        width: 100,
        height: 200 + page,
      };
      if (page === 1) setImmediate(() => callback(null, image));
      else callback(null, image);
    });
    return stream;
  });
  const exists = t.mock.method(WrittenQuestionPaper, 'exists', async () => null);
  const init = t.mock.method(WrittenQuestionPaper, 'init', async () => {});
  const create = t.mock.method(WrittenQuestionPaper, 'create', async (document) => {
    assert.ok(init.mock.callCount() > 0);
    assert.equal(document.createdBy, 'teacher');
    return { _id: 'written-paper' };
  });
  assert.ok(
    WrittenQuestionPaper.schema
      .indexes()
      .some(([{ year, board }, { unique }]) => year === -1 && board === 1 && unique)
  );

  const png = (page) =>
    Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from([page])]);
  const submit = async (
    photos,
    { board = 'Dhaka Board', year = '2026', chunked = false, transcript, format, reviewed } = {}
  ) => {
    const body = new FormData();
    body.set('year', year);
    body.set('board', board);
    if (transcript !== undefined) body.set('transcript', transcript);
    if (format !== undefined) body.set('format', format);
    if (reviewed !== undefined) body.set('reviewed', reviewed);
    for (const photo of photos)
      body.append('images', new Blob([photo], { type: 'image/png' }), 'page.png');
    const url = `http://127.0.0.1:${server.address().port}/`;
    const request = new Request(url, { method: 'POST', body });
    // Forward the stream directly so fetch generates a chunked request without Content-Length.
    const response = chunked
      ? await fetch(url, {
          method: 'POST',
          headers: request.headers,
          body: request.body,
          duplex: 'half',
        })
      : await fetch(request);
    return { status: response.status, ...(await response.json()) };
  };

  assert.equal((await submit([png(1)], { year: 'invalid' })).status, 400);
  assert.equal((await submit([png(1)], { board: 'all' })).status, 409);
  assert.equal((await submit([])).status, 400);
  assert.equal((await submit([Buffer.from('forged PNG MIME')])).status, 400);
  assert.equal((await submit(Array(9).fill(png(1)))).status, 400);
  assert.equal((await submit(Array(2).fill(Buffer.alloc(2 * 1024 * 1024 + 1)))).status, 413);
  assert.equal(
    (await submit(Array(2).fill(Buffer.alloc(2 * 1024 * 1024 + 1)), { chunked: true })).status,
    413
  );
  assert.equal(upload.mock.callCount(), 0);
  assert.equal((await submit([png(1)], { transcript: 'ক'.repeat(22000) })).status, 413);
  const rich = { transcript: '<p>প্রশ্ন?</p><script>unsafe()</script>', format: 'html' };
  assert.equal((await submit([png(1)], rich)).status, 400);

  const transcript = '১। উদ্দীপক\r\n\r\nক. প্রশ্ন?\r\n';
  const published = await submit([png(1), png(2)], { transcript });
  assert.equal(published.status, 201);
  assert.equal(published.paper.board, 'dhaka');
  assert.equal(published.paper.year, 2026);
  assert.deepEqual(
    published.paper.pages.map(({ height }) => height),
    [201, 202]
  );
  assert.deepEqual(Object.keys(published.paper.pages[0]), ['url', 'width', 'height']);
  assert.equal(published.paper.createdBy, undefined);
  assert.equal(published.paper.transcript, transcript);
  assert.equal(create.mock.calls[0].arguments[0].transcript, transcript);

  const richPaper = await submit([png(1)], { ...rich, reviewed: 'true' });
  assert.equal(richPaper.status, 201);
  assert.equal(richPaper.paper.format, 'html');
  assert.equal(richPaper.paper.transcript, '<p>প্রশ্ন?</p>');
  assert.equal(create.mock.calls[1].arguments[0].format, 'html');

  assert.equal((await submit([png(1), png(3)])).status, 502);
  assert.equal(destroy.mock.callCount(), 2);
  assert.equal(create.mock.callCount(), 2);

  create.mock.mockImplementation(async () => {
    throw Object.assign(new Error('Duplicate board and year'), { code: 11000 });
  });
  assert.equal((await submit([png(1), png(2)])).status, 409);
  assert.equal(destroy.mock.callCount(), 4);

  let committedId;
  create.mock.mockImplementation(async (document) => {
    committedId = document._id;
    throw new Error('Write acknowledgment lost');
  });
  exists.mock.mockImplementation(async ({ _id }) =>
    _id && _id.equals(committedId) ? { _id } : null
  );
  const confirmed = await submit([png(1)]);
  assert.equal(confirmed.status, 201);
  assert.equal(confirmed.paper._id, committedId.toHexString());
  assert.equal(confirmed.paper.transcript, undefined);
  assert.equal(destroy.mock.callCount(), 4);

  exists.mock.mockImplementation(async ({ _id }) => {
    if (_id) throw new Error('Read unavailable');
    return null;
  });
  assert.equal((await submit([png(1)])).status, 500);
  assert.equal(destroy.mock.callCount(), 4);
});

test('preview normalizes board, rich blocks and question order without writing', async (t) => {
  const exists = t.mock.method(DirectQuestionPaper, 'exists', async () => null);
  t.mock.method(DirectQuestionPaper, 'create', () =>
    assert.fail('Preview must not write a paper.')
  );
  const workbook = XLSX.read(buildDirectQuestionWorkbook());
  assert.deepEqual(workbook.SheetNames, ['Questions']);
  const questions = XLSX.utils.sheet_to_json(workbook.Sheets.Questions, { header: 1 });
  assert.ok(!questions[0].includes('Year') && !questions[0].includes('Board'));
  const second = [...questions[1]];
  second[0] = 2;
  second[15] = "Ctg.B'23";
  second[18] = '';
  XLSX.utils.sheet_add_aoa(workbook.Sheets.Questions, [questions[1], second], { origin: 'A2' });
  const res = await submit(XLSX.write(workbook, { type: 'buffer' }), previewRoute);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(exists.mock.calls[0].arguments, [{ year: 2025, board: 'dhaka' }]);
  assert.deepEqual(
    res.body.paper.questions.map(({ number }) => number),
    [1, 2]
  );
  assert.equal(res.body.paper.questions[0].correctOption, 1);
  assert.deepEqual(res.body.paper.questions[0].options[0], [{ type: 'text', text: '১০০' }]);
  assert.equal(res.body.paper.stimuli[0].id, res.body.paper.questions[0].stimulusId);
  assert.equal(res.body.paper.stimuli[0].id, res.body.paper.questions[1].stimulusId);
  assert.equal(res.body.paper.stimuli.length, 1);

  assert.deepEqual(res.body.paper.questions[1].tags, ["DB'25", "Ctg.B'23"]);

  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Extra']]), 'Extra');
  const multipleSheets = await submit(XLSX.write(workbook, { type: 'buffer' }), previewRoute);
  assert.equal(multipleSheets.statusCode, 400);
  assert.match(multipleSheets.body.message, /single Questions worksheet/);
});

test('invalid options, answers, image URLs and stimulus references do not normalize', () => {
  const question = paper.questions[0];
  for (const change of [
    { options: ['only one'] },
    { correctOption: 4 },
    { question: [{ type: 'image', url: 'javascript:alert(1)' }] },
    { question: [{ type: 'image', url: 'https://' }] },
    { stimulusId: 'missing' },
    { explanation: [{ type: 'table', rows: [[' ']] }] },
  ]) {
    assert.throws(
      () => normalizeDirectPaper({ ...paper, questions: [{ ...question, ...change }] }),
      /Question 2/
    );
  }
});

test('Excel resolves attached rich images and rejects mixed plain and rich cells', async () => {
  const workbook = XLSX.read(buildDirectQuestionWorkbook());
  const sheet = workbook.Sheets.Questions;
  XLSX.utils.sheet_add_aoa(sheet, [['', '[{"type":"image","url":"circuit.png"}]']], {
    origin: 'C2',
  });
  const buffer = XLSX.write(workbook, { type: 'buffer' });
  const url = 'https://example.com/circuit.png';
  assert.equal(
    readDirectQuestionWorkbook(buffer, { 'circuit.png': url }).questions[0].question[0].url,
    url
  );
  assert.match((await submit(buffer)).body.message, /attach the image file/);

  XLSX.utils.sheet_add_aoa(sheet, [['চিত্রটি দেখুন।']], { origin: 'C2' });
  const mixed = await submit(XLSX.write(workbook, { type: 'buffer' }), previewRoute);
  assert.equal(mixed.statusCode, 400);
  assert.match(mixed.body.message, /Questions row 2/);
  assert.equal((await submit(Buffer.from('not Excel'))).statusCode, 400);
});

test('Excel accepts Bangla numbers and rejects oversized worksheet ranges', () => {
  const workbook = XLSX.read(buildDirectQuestionWorkbook());
  const sheet = workbook.Sheets.Questions;
  XLSX.utils.sheet_add_aoa(sheet, [['১']], { origin: 'A2' });
  const xls = XLSX.write(workbook, { type: 'buffer', bookType: 'biff8' });
  const paper = readDirectQuestionWorkbook(xls);
  assert.equal(paper.year, 2025);
  assert.equal(paper.questions[0].number, 1);

  sheet['!ref'] = 'A1:O65536';
  assert.throws(
    () => readDirectQuestionWorkbook(XLSX.write(workbook, { type: 'buffer' })),
    /Worksheet "Questions" exceeds/
  );
});

test('publication inserts one document and rejects duplicate board papers', async (t) => {
  assert.equal(DirectQuestionPaper.collection.name, 'direct_questions');
  assert.ok(
    DirectQuestionPaper.schema
      .indexes()
      .some(([{ year, board }, { unique }]) => year === -1 && board === 1 && unique)
  );
  const init = t.mock.method(DirectQuestionPaper, 'init', async () => {});
  t.mock.method(DirectQuestionPaper, 'create', async (document) => {
    assert.equal(init.mock.callCount(), 1);
    assert.equal(document.createdBy, 'teacher');
    assert.equal(document.board, 'dhaka');
    assert.equal(document.stimuli[0].id, document.questions[0].stimulusId);
    return { _id: 'paper' };
  });
  const workbook = buildDirectQuestionWorkbook();
  const created = await submit(workbook);
  assert.equal(created.statusCode, 201);
  assert.equal(created.body.paper._id, 'paper');
  assert.equal(created.body.paper.createdBy, undefined);

  t.mock.method(DirectQuestionPaper, 'create', async () => {
    throw Object.assign(new Error('Duplicate key'), { code: 11000 });
  });
  assert.equal((await submit(workbook)).statusCode, 409);

  t.mock.method(DirectQuestionPaper, 'exists', async () => ({ _id: 'paper' }));
  assert.equal((await submit(workbook, previewRoute)).statusCode, 409);
});

test('Excel preserves explicit board-year tags and status and defaults empty cells', () => {
  const workbook = XLSX.read(buildDirectQuestionWorkbook());
  const sheet = workbook.Sheets.Questions;
  const write = () => XLSX.write(workbook, { type: 'buffer' });
  XLSX.utils.sheet_add_aoa(sheet, [["DB'25, rb'25, ctg.b’23, RB'25, all’26, All B'26", 'Draft']], {
    origin: 'P2',
  });
  const { tags, status } = readDirectQuestionWorkbook(write()).questions[0];
  assert.deepEqual(tags, ["DB'25", "RB'25", "Ctg.B'23", "All B'26"]);
  assert.equal(status, 'draft');

  XLSX.utils.sheet_add_aoa(sheet, [['not a tag', 'published']], { origin: 'P2' });
  assert.throws(() => readDirectQuestionWorkbook(write()), /first question row.*Tags/);
  XLSX.utils.sheet_add_aoa(sheet, [['', 'published']], { origin: 'P2' });
  assert.throws(() => readDirectQuestionWorkbook(write()), /first question row.*Tags/);
  XLSX.utils.sheet_add_aoa(sheet, [["MadB'25", 'invalid']], { origin: 'P2' });
  assert.throws(() => readDirectQuestionWorkbook(write()), /Question 1 Status/);

  XLSX.utils.sheet_add_aoa(sheet, [["MadB'26", '']], { origin: 'P2' });
  const old = readDirectQuestionWorkbook(write());
  assert.equal(old.board, 'madrasah');
  assert.equal(old.year, 2026);
  assert.deepEqual(old.questions[0].tags, ["MadB'26"]);
  assert.equal(old.questions[0].status, 'published');
});

test('student filtering includes cross-paper tags and hides draft and archived data', async (t) => {
  const workbook = XLSX.read(buildDirectQuestionWorkbook());
  XLSX.utils.sheet_add_aoa(workbook.Sheets.Questions, [["All'26"]], { origin: 'P2' });
  const shared = {
    _id: 'all',
    ...readDirectQuestionWorkbook(XLSX.write(workbook, { type: 'buffer' })),
  };
  assert.equal(shared.board, 'all');
  assert.equal(shared.year, 2026);
  assert.deepEqual(shared.questions[0].tags, ["All B'26"]);
  const source = {
    _id: 'rajshahi',
    board: 'rajshahi',
    year: 2025,
    stimuli: [{ id: 'visible' }, { id: 'hidden' }],
    questions: [
      { number: 2, status: 'published', tags: ["RB'25", "DB'24", null], stimulusId: 'visible' },
      { number: 3, status: 'draft', tags: ["DB'24", "MadB'22"], stimulusId: 'hidden' },
      { number: 4, status: 'archived', tags: ["DB'24"] },
    ],
  };
  const older = {
    _id: 'dhaka',
    board: 'dhaka',
    year: 2024,
    stimuli: [],
    questions: [{ number: 2 }],
  };
  const query = {
    select: () => query,
    sort: () => query,
    lean: async () => [shared, source, older, { _id: 'incomplete', year: 2023, board: 'dhaka' }],
  };
  const find = t.mock.method(DirectQuestionPaper, 'find', () => query);
  const detailQuery = { select: () => detailQuery, lean: async () => source };
  t.mock.method(DirectQuestionPaper, 'findById', () => detailQuery);
  const get = async (path, request) => {
    const res = response();
    await getRoute(path, 'get')
      .at(-1)
      .handle(request, res, (error) => {
        throw error;
      });
    return res;
  };

  const catalog = await get('/', {});
  assert.deepEqual(catalog.body.filters, [
    { board: 'all', year: 2026 },
    { board: 'rajshahi', year: 2025 },
    { board: 'dhaka', year: 2024 },
  ]);
  const filtered = await get('/filter', { query: { year: '2024', board: 'dhaka' } });
  assert.deepEqual(find.mock.calls[1].arguments, [
    { $or: [{ year: 2024, board: 'dhaka' }, { 'questions.tags': "DB'24" }] },
  ]);
  assert.deepEqual(
    filtered.body.papers.map((item) => [item._id, item.questions.map(({ number }) => number)]),
    [
      ['dhaka', [2]],
      ['rajshahi', [2]],
    ]
  );
  assert.deepEqual(filtered.body.papers[0].questions[0].tags, ["DB'24"]);
  assert.deepEqual(filtered.body.papers[1].stimuli, [{ id: 'visible' }]);
  const sharedFilter = await get('/filter', { query: { year: '2026', board: 'সকল বোর্ড' } });
  assert.deepEqual(
    sharedFilter.body.papers.map(({ board }) => board),
    ['all']
  );
  assert.equal((await get('/filter', { query: { year: 'no', board: 'dhaka' } })).statusCode, 400);

  const detail = await get('/:id', { params: { id: 'a'.repeat(24) } });
  assert.deepEqual(
    detail.body.paper.questions.map(({ number }) => number),
    [2]
  );
  assert.deepEqual(detail.body.paper.stimuli, [{ id: 'visible' }]);
});
