const test = require('node:test');
const assert = require('node:assert/strict');
const Subtopic = require('../models/Subtopic');
const { reorderSubtopics } = require('./subtopicOrder.service');

const a = '000000000000000000000001';
const b = '000000000000000000000002';
const c = '000000000000000000000003';
const items = [
  { id: b, order: 1 },
  { id: a, order: 2 },
];
const duplicate = () => Object.assign(new Error('duplicate order'), { code: 11000 });

function store(t, records) {
  t.mock.method(Subtopic, 'find', (filter) => {
    const cursor = {
      sort: () => cursor,
      lean: async () =>
        records
          .filter(
            (row) =>
              (!filter._id || filter._id.$in.includes(row._id)) &&
              (!filter.topicId || filter.topicId === row.topicId) &&
              (filter.isActive === undefined || row.isActive === filter.isActive)
          )
          .map((row) => ({ ...row }))
          .sort((left, right) => left.order - right.order),
    };
    return cursor;
  });
  const write = async (operations) => {
    for (const { updateOne: operation } of operations) {
      const row = records.find((record) => record._id === operation.filter._id);
      const next = operation.update.$set.order;
      if (
        records.some(
          (record) => record !== row && record.topicId === row.topicId && record.order === next
        )
      ) {
        throw duplicate();
      }
      row.order = next;
    }
  };
  return { bulk: t.mock.method(Subtopic, 'bulkWrite', write), write };
}

test('reorders leftover negative positions without colliding with archived siblings', async (t) => {
  const records = [
    { _id: a, topicId: 'topic', order: -1, isActive: true },
    { _id: b, topicId: 'topic', order: -2, isActive: true },
    { _id: c, topicId: 'topic', order: 10, isActive: false },
  ];
  store(t, records);
  const result = await reorderSubtopics(items);
  assert.deepEqual(
    result.map((row) => [row._id, row.order]),
    [
      [b, 11],
      [a, 12],
    ]
  );
  assert.equal(records[2].order, 10);
  const again = await reorderSubtopics([
    { id: a, order: 1 },
    { id: b, order: 2 },
  ]);
  assert.deepEqual(
    again.map((row) => row._id),
    [a, b]
  );
});

test('retries from fresh occupied keys after a partial write and concurrent collision', async (t) => {
  const records = [
    { _id: a, topicId: 'topic', order: 1, isActive: true },
    { _id: b, topicId: 'topic', order: 2, isActive: true },
  ];
  const { bulk, write } = store(t, records);
  bulk.mock.mockImplementationOnce(async (operations) => {
    await write(operations.slice(0, 1));
    records.push({ _id: c, topicId: 'topic', order: 4, isActive: false });
    await write(operations.slice(1));
  });
  assert.deepEqual(
    (await reorderSubtopics(items)).map((row) => [row._id, row.order]),
    [
      [b, 5],
      [a, 6],
    ]
  );
  assert.equal(bulk.mock.callCount(), 2);
});

test('rejects invalid payloads before database access', async () => {
  for (const value of [
    null,
    {},
    [],
    [null],
    [{ id: 'invalid', order: 1 }],
    [
      { id: a, order: 1 },
      { id: a, order: 2 },
    ],
    [
      { id: a, order: 1 },
      { id: b, order: 1 },
    ],
    [{ id: a, order: 2 }],
  ]) {
    await assert.rejects(reorderSubtopics(value), { statusCode: 400 });
  }
});

test('rejects mixed parents, archived selections, and incomplete active lists', async (t) => {
  const records = [
    { _id: a, topicId: 'topic', order: 1, isActive: true },
    { _id: b, topicId: 'other', order: 2, isActive: true },
  ];
  const { bulk } = store(t, records);
  await assert.rejects(reorderSubtopics(items), { statusCode: 400 });
  records[1].topicId = 'topic';
  records[1].isActive = false;
  await assert.rejects(reorderSubtopics(items), { statusCode: 400 });
  records[1].isActive = true;
  await assert.rejects(reorderSubtopics([{ id: a, order: 1 }]), { statusCode: 409 });
  assert.equal(bulk.mock.callCount(), 0);
});

test('bounds collision retries and propagates unrelated failures', async (t) => {
  const { bulk } = store(t, [
    { _id: a, topicId: 'topic', order: 1, isActive: true },
    { _id: b, topicId: 'topic', order: 2, isActive: true },
  ]);
  bulk.mock.mockImplementation(async () => {
    throw duplicate();
  });
  await assert.rejects(reorderSubtopics(items), { statusCode: 409 });
  assert.equal(bulk.mock.callCount(), 5);
  const error = new Error('connection failed');
  bulk.mock.mockImplementation(async () => {
    throw error;
  });
  await assert.rejects(reorderSubtopics(items), (caught) => caught === error);
});

test('reorder route returns validation and stale-list errors with the intended HTTP status', async (t) => {
  const router = require('../routes/subtopic.routes');
  const route = router.stack.find((layer) => layer.route?.path === '/reorder');
  const handler = route.route.stack.at(-1).handle;
  const response = {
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
  const next = (error) => {
    throw error;
  };
  await handler({ body: { items: [] } }, response, next);
  assert.equal(response.statusCode, 400);
  store(t, [
    { _id: a, topicId: 'topic', order: 1, isActive: true },
    { _id: b, topicId: 'topic', order: 2, isActive: true },
  ]);
  await handler({ body: { items: [{ id: a, order: 1 }] } }, response, next);
  assert.equal(response.statusCode, 409);
});
