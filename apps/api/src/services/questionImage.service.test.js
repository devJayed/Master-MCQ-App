const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('stream');
const { v2: cloudinary } = require('cloudinary');
const { uploadQuestionImage, parseImportImageMap } = require('./questionImage.service');

function environment(t) {
  for (const key of ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']) {
    const previous = process.env[key];
    process.env[key] = 'test-cloud';
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
}

test('question upload preserves diagram resolution and returns Cloudinary URL and asset ID', async (t) => {
  environment(t);
  t.mock.method(cloudinary, 'config', () => ({}));
  let options;
  t.mock.method(cloudinary.uploader, 'upload_stream', (config, callback) => {
    options = config;
    const stream = new PassThrough();
    stream.resume();
    stream.on('finish', () =>
      callback(null, {
        public_id: config.public_id,
        secure_url: `https://res.cloudinary.com/test-cloud/image/upload/v123/${config.public_id}.png`,
      })
    );
    return stream;
  });
  const result = await uploadQuestionImage(Buffer.from('test'));
  assert.equal(result.publicId, options.public_id);
  assert.match(result.url, /question-images/);
  assert.deepEqual(options.transformation, [{ width: 4096, height: 4096, crop: 'limit' }]);
  assert.equal(options.timeout, 30000);
});

test('provider errors and cleanup errors are sanitized', async (t) => {
  environment(t);
  t.mock.method(cloudinary, 'config', () => ({}));
  t.mock.method(console, 'warn', (value) => assert.equal(value.includes('private-secret'), false));
  let removed;
  t.mock.method(cloudinary.uploader, 'destroy', async (id) => {
    removed = id;
    throw new Error('private-secret');
  });
  t.mock.method(cloudinary.uploader, 'upload_stream', (_, callback) => {
    const stream = new PassThrough();
    stream.resume();
    stream.on('finish', () => callback(new Error('private-secret')));
    return stream;
  });
  await assert.rejects(uploadQuestionImage(Buffer.from('test')), {
    status: 502,
    message: 'Could not upload the image. Please try another image or try again later.',
  });
  assert.match(removed, /^mcq-master\/question-images\//);
});

test('rejected Cloudinary credentials return a sanitized configuration error', async (t) => {
  environment(t);
  t.mock.method(cloudinary, 'config', () => ({}));
  const destroy = t.mock.method(cloudinary.uploader, 'destroy', async () => assert.fail());
  t.mock.method(cloudinary.uploader, 'upload_stream', (_, callback) => {
    const stream = new PassThrough();
    stream.resume();
    stream.on('finish', () => callback({ http_code: 401, message: 'private-secret' }));
    return stream;
  });
  await assert.rejects(uploadQuestionImage(Buffer.from('test')), {
    status: 503,
    message: 'Cloudinary rejected the API credentials. Ask an administrator to update them.',
  });
  assert.equal(destroy.mock.callCount(), 0);
});

test('missing configuration fails safely before upload', async (t) => {
  environment(t);
  delete process.env.CLOUDINARY_API_SECRET;
  const upload = t.mock.method(cloudinary.uploader, 'upload_stream', () => assert.fail());
  await assert.rejects(uploadQuestionImage(Buffer.from('test')), {
    status: 503,
    message: 'Image uploads require Cloudinary credentials in the API environment.',
  });
  assert.equal(upload.mock.callCount(), 0);
});

test('import image map accepts only bounded unique filenames and this cloud question folder', (t) => {
  environment(t);
  const url =
    'https://res.cloudinary.com/test-cloud/image/upload/v123/mcq-master/question-images/id.png';
  assert.equal(parseImportImageMap(JSON.stringify({ 'diagram.png': url }))['diagram.png'], url);
  for (const value of [
    '{bad',
    '[]',
    JSON.stringify({ '../diagram.png': url }),
    JSON.stringify({ 'diagram.png': 'https://example.com/a.png' }),
    JSON.stringify({ 'diagram.png': url, 'DIAGRAM.PNG': url }),
    JSON.stringify({ 'diagram.png': url.replace('test-cloud', 'other-cloud') }),
    JSON.stringify(Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`${i}.png`, url]))),
  ]) {
    assert.throws(() => parseImportImageMap(value));
  }
});
