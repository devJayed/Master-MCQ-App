const test = require('node:test');
const assert = require('node:assert/strict');
const router = require('./question.routes');
const { protect } = require('../middleware/auth');

test('question image uploads authenticate and authorize staff before parsing files', async () => {
  const route = router.stack.find((layer) => layer.route?.path === '/images');
  assert.equal(route.route.stack[0].handle, protect);
  const permission = route.route.stack[1].handle;
  for (const role of ['teacher', 'moderator', 'student']) {
    let status,
      permitted = false;
    permission(
      { user: { role } },
      {
        status(code) {
          status = code;
          return this;
        },
        json() {},
      },
      () => {
        permitted = true;
      }
    );
    assert.equal(permitted, role !== 'student');
    if (role === 'student') assert.equal(status, 403);
  }
  let status;
  await protect(
    { headers: {} },
    {
      status(code) {
        status = code;
        return this;
      },
      json() {},
    },
    () => assert.fail('Anonymous upload accepted')
  );
  assert.equal(status, 401);
});
