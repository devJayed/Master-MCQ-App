const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('events');
const { createImageUpload, MAX_IMAGE_BYTES } = require('./imageUpload');
const imageUpload = createImageUpload('image');

const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');

test('multipart photo validation accepts one file and rejects invalid, oversized, or extra data', async (t) => {
  const app = express();
  app.patch('/', imageUpload, (req, res) => res.json({ size: req.file.size }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = `http://127.0.0.1:${server.address().port}/`;
  const cases = [
    { name: 'single PNG', status: 200 },
    { name: 'forged image MIME', bytes: Buffer.from('not an image'), status: 400 },
    { name: 'SVG', type: 'image/svg+xml', status: 400 },
    {
      name: 'oversized image',
      bytes: Buffer.concat([png, Buffer.alloc(MAX_IMAGE_BYTES)]),
      status: 413,
    },
    { name: 'unexpected field', extra: true, status: 400 },
    { name: 'wrong file field', field: 'avatar', status: 400 },
    { name: 'multiple files', multiple: true, status: 400 },
    { name: 'missing file', missing: true, status: 400 },
  ];
  for (const item of cases) {
    await t.test(item.name, async () => {
      const body = new FormData();
      if (!item.missing)
        body.append(
          item.field || 'image',
          new Blob([item.bytes || png], { type: item.type || 'image/png' }),
          'photo.png'
        );
      if (item.extra) body.append('role', 'teacher');
      if (item.multiple) body.append('image', new Blob([png], { type: 'image/png' }), 'other.png');
      const response = await fetch(url, { method: 'PATCH', body });
      assert.equal(response.status, item.status);
      if (item.status === 200) assert.deepEqual(await response.json(), { size: png.length });
    });
  }
});
