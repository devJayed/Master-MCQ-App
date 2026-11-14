import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyUploadedImage,
  MAX_IMAGE_BYTES,
  uploadImportImages,
  validateImportImages,
  validateQuestionImage,
} from './question-images.mjs';

const image = (name, extra = {}) => ({ name, type: 'image/png', size: 100, ...extra });

test('upload completion follows block identity and preserves current captions and other blocks', () => {
  const text = { bn: { type: 'text', text: 'Edited while uploading' } };
  const target = { bn: { type: 'image', url: '', alt: 'Updated alt', caption: 'Updated caption' } };
  const state = { ids: ['text', 'image'], blocks: [text, target] };
  const result = applyUploadedImage(state, 'image', 'bn', '', 'https://example.com/a.png');
  assert.equal(result[0], text);
  assert.deepEqual(result[1].bn, { ...target.bn, url: 'https://example.com/a.png' });
  assert.equal(applyUploadedImage(state, 'deleted', 'bn', '', 'url'), null);
  assert.equal(applyUploadedImage(state, 'image', 'bn', 'superseded-url', 'url'), null);
});

test('validates image types and exact size limit before uploading', () => {
  validateQuestionImage(image('a.png', { size: MAX_IMAGE_BYTES }));
  for (const file of [
    image('a.png', { size: MAX_IMAGE_BYTES + 1 }),
    image('a.png', { size: 0 }),
    image('a.svg', { type: 'image/svg+xml' }),
  ]) {
    assert.throws(() => validateQuestionImage(file), /JPEG, PNG or WebP/);
  }
});

test('attachment names reject ambiguous names and unsafe paths', () => {
  for (const files of [
    [image('Diagram.png'), image('diagram.png')],
    [image('café.png'), image('cafe\u0301.png')],
    [image('../diagram.png')],
    [image('diagram.png ')],
    [image('diagram.gif')],
    Array.from({ length: 31 }, (_, index) => image(`${index}.png`)),
  ])
    assert.throws(() => validateImportImages(files));
});

test('retries retain uploaded attachments and do not upload invalid batches', async () => {
  const files = [image('first.png'), image('second.png')];
  const cache = new WeakMap();
  const calls = [];
  let fail = true;
  const upload = async (file) => {
    calls.push(file.name);
    if (file.name === 'second.png' && fail) throw new Error('Network error');
    return `https://example.com/${file.name}`;
  };
  await assert.rejects(uploadImportImages(files, upload, cache), /Network/);
  fail = false;
  const result = await uploadImportImages(files, upload, cache);
  assert.deepEqual(calls, ['first.png', 'second.png', 'second.png']);
  assert.equal(result['first.png'], 'https://example.com/first.png');
  await assert.rejects(uploadImportImages([files[0], image('FIRST.png')], upload, cache));
  assert.equal(calls.length, 3);
});
