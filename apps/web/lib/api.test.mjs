import assert from 'node:assert/strict';
import test from 'node:test';
import { api } from './api.js';

test('multipart uploads let fetch generate the boundary and retain credentials', async (t) => {
  const body = new FormData();
  body.append('image', new Blob(['image'], { type: 'image/png' }), 'diagram.png');
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.body, body);
    assert.equal(options.headers.has('Content-Type'), false);
    assert.equal(options.headers.get('X-Test'), 'retained');
    assert.equal(options.credentials, 'include');
    return Response.json({ data: { url: 'https://example.com/diagram.png', publicId: 'diagram' } });
  });
  await api('/questions/images', {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/json', 'X-Test': 'retained' },
  });
});

test('JSON requests keep their content type and surface server messages', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.headers.get('Content-Type'), 'application/json');
    return Response.json({ message: 'Unsupported image.' }, { status: 400 });
  });
  await assert.rejects(api('/questions', { method: 'POST', body: '{}' }), /Unsupported image/);
});

test('HTML gateway failures produce a readable error', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('<html>Too large</html>', { status: 413 })
  );
  await assert.rejects(api('/questions/images', { method: 'POST' }), /The request failed/);
});
