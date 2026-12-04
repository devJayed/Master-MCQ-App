const assert = require('node:assert/strict');
const test = require('node:test');
const XLSX = require('xlsx');
const DirectQuestionPaper = require('../models/DirectQuestionPaper');
const { protect } = require('../middleware/auth');
const { normalizeDirectPaper } = require('../services/directQuestionImport.service');
const {
  buildDirectQuestionWorkbook,
  readDirectQuestionWorkbook,
} = require('../services/directQuestionWorkbook.service');
const router = require('./directQuestion.routes');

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
  const readRoutes = [getRoute('/', 'get'), getRoute('/filter', 'get'), getRoute('/:id', 'get')];
  for (const stack of [
    ...readRoutes,
    getRoute('/import/template', 'get'),
    previewRoute,
    importRoute,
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
  XLSX.utils.sheet_add_aoa(sheet, [["DB'25, rb'25, ctg.b’23, RB'25", 'Draft']], { origin: 'P2' });
  const { tags, status } = readDirectQuestionWorkbook(write()).questions[0];
  assert.deepEqual(tags, ["DB'25", "RB'25", "Ctg.B'23"]);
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
    lean: async () => [source, older, { _id: 'incomplete', year: 2023, board: 'dhaka' }],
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
  assert.equal((await get('/filter', { query: { year: 'no', board: 'dhaka' } })).statusCode, 400);

  const detail = await get('/:id', { params: { id: 'a'.repeat(24) } });
  assert.deepEqual(
    detail.body.paper.questions.map(({ number }) => number),
    [2]
  );
  assert.deepEqual(detail.body.paper.stimuli, [{ id: 'visible' }]);
});
